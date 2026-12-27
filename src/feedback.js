/**
 * Apprentice feedback loop.
 *
 * Captures raw author feedback and edit evidence (before/after, comment,
 * rating, accept/reject), distinguishes author edits from AI revisions and
 * fact corrections from long-term preferences, and lets the author turn an
 * accepted entry into an editable work-specific or general technique card.
 * Rejected entries are never used as positive examples. Nothing here retrains
 * a model or re-analyses the whole book.
 */
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { WorkshopError, errorText } from './errors.js'
import { evidencePairs, diffParagraphs } from './diff.js'
import { KeyedMutex, nowIso, randomShortId, readJson, writeJsonAtomic } from './util.js'
import { dimensionLabel } from './craft.js'

export const FEEDBACK_SOURCES = Object.freeze(['explicit', 'manual-edit', 'rating', 'accept', 'reject', 'ai-revision', 'trial-feedback'])
export const FEEDBACK_CLASSIFICATIONS = Object.freeze(['fact-correction', 'preference', 'unclassified'])
export const FEEDBACK_DIMENSIONS = Object.freeze(['人物', '对白', '情节', '因果', '节奏', '描写', '文风', '结构', '设定', '其他'])

function sha(value) {
  return createHash('sha256').update(String(value || '')).digest('hex')
}

function clip(value, max) {
  const text = String(value ?? '').trim()
  return text.length > max ? text.slice(0, max) : text
}

function cleanClassification(value) {
  if (['fact-correction', 'fact'].includes(value)) return 'fact-correction'
  if (['preference', 'prefer'].includes(value)) return 'preference'
  return 'unclassified'
}

function cleanDecision(value) {
  return ['accepted', 'rejected', 'pending', 'neutral'].includes(value) ? value : 'neutral'
}

function cleanRating(value) {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  if (!Number.isFinite(number)) return null
  return Math.max(1, Math.min(5, Math.round(number)))
}

function evidenceFromTexts(before, after, limit = 6) {
  const beforeText = String(before || '')
  const afterText = String(after || '')
  if (!beforeText.trim() && !afterText.trim()) return { pairs: [], stats: { added: 0, removed: 0, unchanged: 0, changed: 0 }, beforeHash: '', afterHash: '' }
  const diff = diffParagraphs(beforeText, afterText)
  return {
    pairs: evidencePairs(beforeText, afterText, limit),
    stats: diff.stats,
    beforeHash: beforeText ? sha(beforeText) : '',
    afterHash: afterText ? sha(afterText) : '',
  }
}

export function createFeedbackService({ dataRoot, store, knowledge }) {
  const locks = new KeyedMutex()
  const file = workId => join(store.workDir(workId), 'feedback.json')

  async function readDoc(workId) {
    const raw = await readJson(file(workId), null)
    return raw && Array.isArray(raw.entries) ? { schemaVersion: 1, updatedAt: raw.updatedAt || null, entries: raw.entries } : { schemaVersion: 1, updatedAt: null, entries: [] }
  }

  async function writeDoc(workId, doc) {
    await writeJsonAtomic(file(workId), { schemaVersion: 1, updatedAt: nowIso(), entries: doc.entries.slice(-400) })
  }

  async function chapterContext(workId, chapterId) {
    const opened = await store.getWork(workId)
    const chapter = opened.chapters.find(item => item.id === chapterId)
    if (!chapter) return {}
    let outlineSummary = ''
    try {
      const state = await blueprintOutlineSummary(workId, chapterId)
      outlineSummary = state
    } catch {}
    return { chapterTitle: chapter.title || '', chapterGoal: chapter.goal || '', outlineSummary }
  }

  async function blueprintOutlineSummary(workId, chapterId) {
    // Lazy import is unnecessary here: read the canonical blueprint file via
    // the store in a future extension. For now the chapter goal is the main
    // scene context; keep this hook small and safe.
    return ''
  }

  async function record(workId, input = {}) {
    return locks.run(workId, async () => {
      await store.getWork(workId)
      const doc = await readDoc(workId)
      const chapterId = typeof input.chapterId === 'string' ? input.chapterId.trim() : ''
      const source = FEEDBACK_SOURCES.includes(input.source) ? input.source : 'explicit'
      const actor = input.actor === 'ai' || (input.actor !== 'author' && source === 'ai-revision') ? 'ai' : 'author'
      const classification = cleanClassification(input.classification ?? input.kind)
      const labels = Array.isArray(input.labels) ? input.labels.filter(item => typeof item === 'string').slice(0, 12) : []
      const before = typeof input.beforeText === 'string' ? input.beforeText : ''
      const after = typeof input.afterText === 'string' ? input.afterText : ''
      const evidence = evidenceFromTexts(before, after)
      const context = { ...(await chapterContext(workId, chapterId)), ...(input.context && typeof input.context === 'object' ? input.context : {}) }
      const entry = {
        id: `fb_${Date.now().toString(36)}_${randomShortId(3)}`,
        workId,
        chapterId,
        createdAt: nowIso(),
        source,
        actor,
        decision: cleanDecision(input.decision ?? (source === 'ai-revision' ? 'pending' : source === 'reject' ? 'rejected' : 'accepted')),
        classification,
        labels,
        comment: clip(input.comment ?? input.feedback ?? input.note ?? '', 3000),
        rating: cleanRating(input.rating),
        beforeVersionId: typeof input.beforeVersionId === 'string' ? input.beforeVersionId : '',
        afterVersionId: typeof input.afterVersionId === 'string' ? input.afterVersionId : '',
        beforeKind: typeof input.beforeKind === 'string' ? input.beforeKind : '',
        afterKind: typeof input.afterKind === 'string' ? input.afterKind : '',
        beforeText: clip(before, 60000),
        afterText: clip(after, 60000),
        evidence: evidence.pairs,
        diffStats: evidence.stats,
        beforeHash: evidence.beforeHash,
        afterHash: evidence.afterHash,
        context,
        derivedKnowledgeIds: [],
        status: 'open',
      }
      doc.entries.push(entry)
      await writeDoc(workId, doc)
      return entry
    })
  }

  /** Automatically record an author's manual save as raw edit evidence. */
  async function recordManualEdit(workId, chapterId, beforeRead, saved, meta = {}) {
    const beforeText = String(beforeRead?.text || '')
    const afterText = String(saved?.text || '')
    if (!beforeText.trim() || beforeText === afterText) return null
    return record(workId, {
      chapterId,
      source: 'manual-edit',
      actor: 'author',
      decision: 'accepted',
      classification: meta.classification,
      labels: meta.labels,
      comment: meta.comment,
      rating: meta.rating,
      beforeVersionId: beforeRead?.versionId || beforeRead?.version?.id || (beforeRead?.source === 'original' ? 'original' : ''),
      afterVersionId: saved?.version?.id || saved?.versionId || '',
      beforeKind: beforeRead?.version?.kind || beforeRead?.source || '',
      afterKind: saved?.version?.kind || saved?.kind || 'manual',
      beforeText,
      afterText,
    })
  }

  async function recordAiRevision(workId, chapterId, beforeRead, saved, meta = {}) {
    return record(workId, {
      chapterId,
      source: 'ai-revision',
      actor: 'ai',
      decision: 'pending',
      comment: meta.comment || meta.note || '',
      beforeVersionId: beforeRead?.versionId || '',
      afterVersionId: saved?.version?.id || saved?.versionId || '',
      beforeKind: beforeRead?.version?.kind || 'candidate',
      afterKind: saved?.version?.kind || 'reviewed',
      beforeText: String(beforeRead?.text || ''),
      afterText: String(saved?.text || ''),
      context: meta.context || {},
    })
  }

  async function decide(workId, feedbackId, input = {}) {
    return locks.run(workId, async () => {
      const doc = await readDoc(workId)
      const entry = doc.entries.find(item => item.id === feedbackId)
      if (!entry) throw new WorkshopError('feedback-not-found', `找不到反馈记录：${feedbackId}`)
      const decision = cleanDecision(input.decision)
      if (decision === 'pending') throw new WorkshopError('invalid-input', 'decision 只能是 accepted / rejected / neutral。')
      entry.decision = decision
      if (typeof input.comment === 'string' && input.comment.trim()) entry.comment = `${entry.comment ? `${entry.comment}\n` : ''}${clip(input.comment, 1500)}`
      entry.resolvedAt = nowIso()
      if (input.classification !== undefined) entry.classification = cleanClassification(input.classification)
      if (decision === 'rejected') {
        // Rejected entries must not stay in the active/positive retrieval pool.
        for (const knowledgeId of entry.derivedKnowledgeIds || []) {
          try { await knowledge.save({ id: knowledgeId, status: 'disabled' }) } catch {}
        }
      }
      await writeDoc(workId, doc)
      return entry
    })
  }

  function defaultLessonName(entry) {
    const where = entry.context?.chapterTitle || entry.chapterTitle || entry.chapterId || '本章'
    const kind = entry.classification === 'fact-correction' ? '事实修正' : entry.classification === 'preference' ? '长期偏好' : '改稿经验'
    return `${entry.actor === 'author' ? '作者亲改' : 'AI改稿'}·${kind}（${where}）`.slice(0, 90)
  }

  function defaultLessonPractice(entry) {
    const lines = []
    if (entry.comment) lines.push(`作者意见：${entry.comment}`)
    const pairs = (entry.evidence || []).slice(0, 4)
    if (pairs.length > 0) {
      lines.push('改动证据（请按作者的意图把它归纳成可复用做法，而不是死记原句）：')
      pairs.forEach((pair, index) => {
        const before = clip(pair.before, 180) || '（无）'
        const after = clip(pair.after, 180) || '（删除）'
        lines.push(`${index + 1}. 原：${before}\n   改：${after}`)
      })
    }
    if (lines.length === 0) lines.push('请作者补充这次反馈希望后续写作遵循的具体做法。')
    return clip(lines.join('\n'), 4000)
  }

  function defaultDimension(entry) {
    if (entry.labels?.includes('对白')) return '对白'
    if (entry.labels?.includes('人物')) return '人物'
    if (entry.labels?.includes('节奏')) return '节奏'
    if (entry.labels?.includes('描写')) return '描写'
    if (entry.labels?.includes('情节')) return '情节'
    if (entry.classification === 'fact-correction') return '设定'
    if (entry.classification === 'preference') return '文风'
    return '其他'
  }

  /**
   * Turn an accepted feedback entry into an editable candidate (or active)
   * knowledge card. The raw feedback stays untouched and links to the card.
   */
  async function derive(workId, feedbackId, input = {}) {
    return locks.run(workId, async () => {
      const doc = await readDoc(workId)
      const entry = doc.entries.find(item => item.id === feedbackId)
      if (!entry) throw new WorkshopError('feedback-not-found', `找不到反馈记录：${feedbackId}`)
      if (entry.decision === 'rejected') throw new WorkshopError('feedback-rejected', '这条反馈已退回，不能作为正面示例提炼技法；请先把它改判为接受，或另记一条明确意见。')
      if (!knowledge) throw new WorkshopError('not-ready', '学徒知识服务未加载。')
      const opened = await store.getWork(workId)
      const scope = input.scope === 'general' ? 'general' : 'work'
      const dimension = FEEDBACK_DIMENSIONS.includes(input.dimension) ? input.dimension : defaultDimension(entry)
      const evidenceQuote = clip(entry.evidence?.[0]?.after || entry.evidence?.[0]?.before || entry.comment || '', 500)
      const saved = await knowledge.save({
        scope,
        workId: scope === 'work' ? workId : undefined,
        workTitle: opened.work.title,
        ...(scope === 'general' ? { keepWorkContext: true } : {}),
        name: clip(input.name || defaultLessonName(entry), 120),
        dimension,
        practice: clip(input.practice || defaultLessonPractice(entry), 4000),
        whenToUse: clip(input.whenToUse || entry.context?.chapterGoal || entry.context?.outlineSummary || `${opened.work.title} 的相近场景`, 2000),
        effect: clip(input.effect || '', 2000),
        exceptions: clip(input.exceptions || '仅来自本次作品/反馈的经验；若本次作者要求不同，以本次要求为准。', 2000),
        authorNote: clip(input.authorNote || entry.comment || '', 4000),
        status: input.status === 'active' ? 'active' : 'candidate',
        origin: 'apprentice-feedback',
        feedbackId: entry.id,
        feedbackIds: [entry.id],
        actor: entry.actor,
        source: {
          workId,
          workTitle: opened.work.title,
          chapterId: entry.chapterId,
          chapterTitle: entry.context?.chapterTitle || '',
          quote: evidenceQuote,
          note: `来自作者反馈 ${entry.id}（${entry.source === 'manual-edit' ? '作者亲改' : entry.actor === 'author' ? '作者反馈' : 'AI改稿后作者处理'}${entry.classification !== 'unclassified' ? `，${dimensionLabel(entry.classification === 'fact-correction' ? 'fact' : 'preference')}` : ''}）`,
        },
      })
      entry.derivedKnowledgeIds = [...new Set([...(entry.derivedKnowledgeIds || []), saved.id])]
      entry.status = 'learned'
      await writeDoc(workId, doc)
      return { feedback: entry, knowledge: saved }
    })
  }

  async function revoke(workId, feedbackId) {
    return locks.run(workId, async () => {
      const doc = await readDoc(workId)
      const entry = doc.entries.find(item => item.id === feedbackId)
      if (!entry) throw new WorkshopError('feedback-not-found', `找不到反馈记录：${feedbackId}`)
      const removed = []
      for (const knowledgeId of entry.derivedKnowledgeIds || []) {
        try { await knowledge.remove(knowledgeId); removed.push(knowledgeId) } catch {}
      }
      entry.derivedKnowledgeIds = []
      entry.status = 'revoked'
      await writeDoc(workId, doc)
      return { feedback: entry, removedKnowledgeIds: removed }
    })
  }

  async function dismiss(workId, feedbackId) {
    return locks.run(workId, async () => {
      const doc = await readDoc(workId)
      const entry = doc.entries.find(item => item.id === feedbackId)
      if (!entry) throw new WorkshopError('feedback-not-found', `找不到反馈记录：${feedbackId}`)
      entry.status = 'dismissed'
      for (const knowledgeId of entry.derivedKnowledgeIds || []) {
        try { await knowledge.save({ id: knowledgeId, status: 'disabled' }) } catch {}
      }
      await writeDoc(workId, doc)
      return entry
    })
  }

  async function list(workId, filters = {}) {
    const doc = await readDoc(workId)
    let entries = doc.entries.slice().reverse()
    if (filters.chapterId && filters.chapterId !== 'all') entries = entries.filter(entry => entry.chapterId === filters.chapterId)
    if (filters.actor) entries = entries.filter(entry => entry.actor === filters.actor)
    if (filters.decision) entries = entries.filter(entry => entry.decision === filters.decision)
    if (filters.status) entries = entries.filter(entry => entry.status === filters.status)
    if (filters.source) entries = entries.filter(entry => entry.source === filters.source)
    if (filters.classification) entries = entries.filter(entry => entry.classification === filters.classification)
    const limit = Math.max(1, Math.min(200, Number(filters.limit) || 60))
    return { workId, total: doc.entries.length, entries: entries.slice(0, limit).map(publicEntry) }
  }

  function publicEntry(entry) {
    return {
      ...entry,
      beforeText: undefined,
      afterText: undefined,
      // Keep raw texts retrievable through version history; the feedback list
      // only carries bounded evidence quotes to stay light in tool output.
      evidence: (entry.evidence || []).slice(0, 6),
    }
  }

  async function get(workId, feedbackId, options = {}) {
    const doc = await readDoc(workId)
    const entry = doc.entries.find(item => item.id === feedbackId)
    if (!entry) throw new WorkshopError('feedback-not-found', `找不到反馈记录：${feedbackId}`)
    return options.raw === true ? entry : publicEntry(entry)
  }

  async function summarize(workId) {
    const doc = await readDoc(workId)
    const summary = { total: doc.entries.length, accepted: 0, rejected: 0, pending: 0, learned: 0, authorEdits: 0, aiRevisions: 0, factCorrections: 0, preferences: 0, unclassified: 0 }
    for (const entry of doc.entries) {
      if (entry.decision === 'accepted') summary.accepted += 1
      else if (entry.decision === 'rejected') summary.rejected += 1
      else if (entry.decision === 'pending') summary.pending += 1
      if (entry.status === 'learned') summary.learned += 1
      if (entry.actor === 'author') summary.authorEdits += 1
      else summary.aiRevisions += 1
      if (entry.classification === 'fact-correction') summary.factCorrections += 1
      else if (entry.classification === 'preference') summary.preferences += 1
      else summary.unclassified += 1
    }
    return { workId, ...summary }
  }

  return { record, recordManualEdit, recordAiRevision, decide, derive, revoke, dismiss, list, get, summarize, readDoc, _file: file }
}
