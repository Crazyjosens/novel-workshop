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
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { WorkshopError, errorText } from './errors.js'
import { evidencePairs, diffParagraphs, diffInline } from './diff.js'
import { KeyedMutex, nowIso, randomShortId, readJson, writeJsonAtomic } from './util.js'
import { dimensionLabel } from './craft.js'

export const FEEDBACK_SOURCES = Object.freeze([
  'explicit', 'manual-edit', 'rating', 'accept', 'reject', 'ai-revision', 'trial-feedback',
  'review-accept', 'review-edit-accept', 'review-reject', 'review-misjudgment', 'candidate-composition',
])
export const FEEDBACK_CLASSIFICATIONS = Object.freeze(['fact-correction', 'preference', 'unclassified'])
export const FEEDBACK_DIMENSIONS = Object.freeze(['人物', '对白', '情节', '因果', '节奏', '描写', '文风', '结构', '设定', '其他'])
const COUNTER_EVIDENCE_WARNING = '这个条件可能不够具体：关联了反例，请收窄适用条件或修订。'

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

function uniqueIds(list) {
  const out = []
  const seen = new Set()
  for (const value of list || []) {
    if (typeof value !== 'string') continue
    const text = value.trim()
    if (!text || seen.has(text)) continue
    seen.add(text)
    out.push(text)
  }
  return out
}

function cleanLinks(value) {
  if (!Array.isArray(value)) return []
  const byId = new Map()
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const feedbackId = typeof raw.feedbackId === 'string' ? raw.feedbackId.trim().slice(0, 120) : ''
    if (!feedbackId) continue
    const link = {
      feedbackId,
      relation: raw.relation === 'counter' ? 'counter' : 'support',
      addedAt: typeof raw.addedAt === 'string' ? raw.addedAt : '',
    }
    if (typeof raw.updatedAt === 'string' && raw.updatedAt) link.updatedAt = raw.updatedAt
    byId.delete(feedbackId)
    byId.set(feedbackId, link)
  }
  return [...byId.values()].slice(-100)
}

function cardIsLinked(card, feedbackId) {
  const links = Array.isArray(card?.evidenceLinks) ? card.evidenceLinks : []
  if (links.some(link => link && link.feedbackId === feedbackId)) return true
  if (card?.feedbackId === feedbackId) return true
  return Array.isArray(card?.feedbackIds) && card.feedbackIds.includes(feedbackId)
}

function versionIdOf(...values) {
  for (const value of values) {
    if (value === undefined || value === null) continue
    const text = String(value).trim()
    if (text) return text
  }
  return ''
}

const SAMPLE_WORK_ID_RE = /^w_[a-z0-9_]+$/
const SAMPLE_CANDIDATE_FIELDS = ['candidateSetId', 'candidateIndex', 'candidateCount', 'adoptionStatus', 'baseVersionId', 'scope', 'provenance']

function sampleCandidateOf(version) {
  if (!version || typeof version !== 'object') return null
  if (!SAMPLE_CANDIDATE_FIELDS.some(field => version[field] !== undefined && version[field] !== null && version[field] !== '')) return null
  const candidate = {}
  for (const field of SAMPLE_CANDIDATE_FIELDS) candidate[field] = version[field] === undefined ? null : version[field]
  return candidate
}

function assertAcceptedEvidence(entry) {
  if (entry.status === 'revoked' || entry.status === 'dismissed') {
    throw new WorkshopError('feedback-revoked', '这条反馈已撤销或停用，不能直接作为证据关联；如需使用请先重新处理该反馈。')
  }
  if (entry.decision === 'rejected') {
    throw new WorkshopError('feedback-rejected', '这条反馈已退回，不能作为正面示例或反例证据关联；请先把它改判为接受。')
  }
  if (entry.decision !== 'accepted') {
    throw new WorkshopError('feedback-not-accepted', entry.decision === 'pending'
      ? '这条模型改稿反馈仍待确认（pending），作者接受前不能关联为证据。'
      : '只有已接受（accepted）的反馈才能关联为证据。')
  }
}

/**
 * 从卡片上移除某条反馈的证据关系并重算条件警告。
 * 仍有其它证据时保留卡片与原有启停状态；没有其它证据时停用（不删除）。
 */
function evidenceStateWithout(card, feedbackId) {
  const links = cleanLinks(card.evidenceLinks)
  const nextLinks = links.filter(link => link.feedbackId !== feedbackId)
  let nextIds
  if (links.length > 0) {
    const represented = new Set(links.map(link => link.feedbackId))
    const legacyExtras = (Array.isArray(card.feedbackIds) ? card.feedbackIds : [])
      .filter(id => typeof id === 'string' && id && id !== feedbackId && !represented.has(id))
    nextIds = uniqueIds([...nextLinks.map(link => link.feedbackId), ...legacyExtras])
  } else {
    nextIds = uniqueIds([...(Array.isArray(card.feedbackIds) ? card.feedbackIds : []), card.feedbackId]
      .filter(id => typeof id === 'string' && id && id !== feedbackId))
  }
  const hasRemaining = nextLinks.length > 0 || nextIds.length > 0
  const hasCounter = nextLinks.some(link => link.relation === 'counter')
  const patch = {
    id: card.id,
    evidenceLinks: nextLinks,
    feedbackIds: nextIds,
    needsNarrowing: hasCounter,
    conditionWarning: hasCounter ? COUNTER_EVIDENCE_WARNING : '',
  }
  if (card.feedbackId === feedbackId) patch.feedbackId = nextIds[0] || ''
  if (!hasRemaining) {
    patch.status = 'disabled'
    patch.feedbackId = ''
  }
  return { patch, hasRemaining, hasCounter, nextLinks, nextIds }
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

  async function buildEntry(workId, input = {}) {
    const chapterId = typeof input.chapterId === 'string' ? input.chapterId.trim() : ''
    const source = FEEDBACK_SOURCES.includes(input.source) ? input.source : 'explicit'
    const actor = input.actor === 'ai' || (input.actor !== 'author' && source === 'ai-revision') ? 'ai' : 'author'
    const classification = cleanClassification(input.classification ?? input.kind)
    const labels = Array.isArray(input.labels) ? input.labels.filter(item => typeof item === 'string').slice(0, 12) : []
    const before = typeof input.beforeText === 'string' ? input.beforeText : ''
    const after = typeof input.afterText === 'string' ? input.afterText : ''
    const evidence = evidenceFromTexts(before, after)
    const context = { ...(await chapterContext(workId, chapterId)), ...(input.context && typeof input.context === 'object' ? input.context : {}) }
    return {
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
  }

  async function record(workId, input = {}) {
    return locks.run(workId, async () => {
      await store.getWork(workId)
      const doc = await readDoc(workId)
      const entry = await buildEntry(workId, input)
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

  /**
   * Record one author disposition on a review annotation. Each action is kept
   * distinct: accept / edit-then-accept carry the actual kept diff, reject and
   * misjudgment stay rejected, and a misjudgment is explicitly marked so it can
   * never be turned into a positive writing preference.
   */
  async function recordReviewDisposition(workId, chapterId, input = {}) {
    return locks.run(workId, async () => {
      await store.getWork(workId)
      const action = ['accept', 'edit-accept', 'reject', 'misjudged'].includes(input.action) ? input.action : ''
      if (!action) throw new WorkshopError('invalid-input', '审稿处置只能是 accept、edit-accept、reject 或 misjudged。')
      const jobId = clip(input.jobId, 100)
      const annotationId = clip(input.annotationId, 120)
      const doc = await readDoc(workId)
      const existing = doc.entries.find(entry => entry.context?.jobId === jobId
        && entry.context?.annotationId === annotationId
        && entry.context?.reviewDisposition)
      if (existing) {
        if (existing.context.reviewDisposition === action) return existing
        throw new WorkshopError('review-annotation-processed', `这条旁批已经处置过（${existing.context.reviewDisposition}），请刷新后查看。`)
      }
      const accepted = action === 'accept' || action === 'edit-accept'
      const source = action === 'accept'
        ? 'review-accept'
        : action === 'edit-accept'
          ? 'review-edit-accept'
          : action === 'misjudged'
            ? 'review-misjudgment'
            : 'review-reject'
      const reason = clip(input.reason ?? input.comment ?? '', 1000)
      const beforeText = String(input.beforeText ?? '')
      const afterText = accepted ? String(input.afterText ?? '') : ''
      const context = {
        ...(input.context && typeof input.context === 'object' ? input.context : {}),
        reviewDisposition: action,
        jobId,
        annotationId,
        sourceVersionId: clip(input.sourceVersionId, 100),
        quote: clip(input.quote, 400),
        dimension: clip(input.dimension, 80),
        reviewKind: clip(input.reviewKind, 40),
        ...(input.afterVersionId ? { afterVersionId: clip(input.afterVersionId, 100) } : {}),
        ...(input.perspective ? { perspective: clip(input.perspective, 80) } : {}),
        ...(reason ? { reason } : {}),
        ...(action === 'misjudged' ? { misjudgment: true } : {}),
        ...(accepted ? { inlineDiff: diffInline(beforeText, afterText, { maxChars: 1200 }) } : {}),
      }
      const entry = await buildEntry(workId, {
        chapterId,
        source,
        actor: 'author',
        decision: accepted ? 'accepted' : 'rejected',
        classification: action === 'misjudged' ? 'unclassified' : input.classification,
        labels: Array.isArray(input.labels) ? input.labels : [],
        comment: reason || (action === 'misjudged'
          ? '作者标为审稿误判，不作为写作偏好。'
          : action === 'reject'
            ? '作者拒绝这条审稿建议。'
            : action === 'edit-accept'
              ? '作者编辑建议文字后采纳。'
              : '作者采纳这条审稿建议。'),
        beforeVersionId: clip(input.sourceVersionId, 100),
        afterVersionId: accepted ? clip(input.afterVersionId, 100) : '',
        beforeKind: clip(input.beforeKind, 40) || 'review-source',
        afterKind: accepted ? (clip(input.afterKind, 40) || 'review-annotation') : '',
        beforeText,
        afterText,
        context,
      })
      doc.entries.push(entry)
      await writeDoc(workId, doc)
      return entry
    })
  }

  /**
   * Record the author's explicit fragment composition as one accepted edit
   * with provenance. Unselected candidates are not recorded as rejections.
   */
  async function recordComposition(workId, chapterId, input = {}) {
    return locks.run(workId, async () => {
      await store.getWork(workId)
      const beforeText = String(input.beforeText ?? '')
      const afterText = String(input.afterText ?? '')
      if (!afterText.trim()) throw new WorkshopError('empty-version', '组合稿为空，不能记录改稿反馈。')
      if (beforeText.trim() && beforeText === afterText) return null
      const doc = await readDoc(workId)
      const entry = await buildEntry(workId, {
        chapterId,
        source: 'candidate-composition',
        actor: 'author',
        decision: 'accepted',
        classification: input.classification,
        labels: Array.isArray(input.labels) ? input.labels : [],
        comment: clip(input.comment ?? input.note ?? '作者从多个候选稿选取片段，按指定顺序组合成新稿。', 3000),
        beforeVersionId: clip(input.beforeVersionId, 100),
        afterVersionId: clip(input.afterVersionId, 100),
        beforeKind: clip(input.beforeKind, 40),
        afterKind: clip(input.afterKind, 40) || 'composed',
        beforeText,
        afterText,
        context: {
          ...(input.context && typeof input.context === 'object' ? input.context : {}),
          composition: input.composition && typeof input.composition === 'object' ? input.composition : {},
        },
      })
      doc.entries.push(entry)
      await writeDoc(workId, doc)
      return entry
    })
  }

  async function readVersionSide(workId, chapterId, versionId, label) {
    try {
      const read = await store.readChapterText(workId, chapterId, { versionId })
      if (!read || typeof read.text !== 'string') {
        throw new WorkshopError('version-not-found', `${label}版本不存在或无法读取：${versionId}`)
      }
      return read
    } catch (error) {
      if (error instanceof WorkshopError) {
        if (error.code === 'chapter-not-found') throw error
        throw new WorkshopError(error.code || 'version-not-found', `${label}版本读取失败（${versionId}）：${errorText(error)}`)
      }
      throw new WorkshopError('version-not-found', `${label}版本读取失败（${versionId}）：${errorText(error)}`)
    }
  }

  /**
   * 从版本对比记录一次作者亲改经验：读取两稿，要求都存在、非空且文本不同。
   * 锁不可重入，因此直接在本锁内构建并写入反馈，不调用 record()。
   */
  async function recordVersionEdit(workId, chapterId, input = {}) {
    return locks.run(workId, async () => {
      await store.getWork(workId)
      const cid = typeof chapterId === 'string' ? chapterId.trim() : ''
      if (!cid) throw new WorkshopError('invalid-input', '缺少章节 ID，无法记录改稿经验。')
      const fromId = versionIdOf(input.from, input.beforeVersionId)
      const toId = versionIdOf(input.to, input.afterVersionId)
      if (!fromId || !toId) {
        throw new WorkshopError('invalid-input', '需要修改前和修改后的版本：from/to（或 beforeVersionId/afterVersionId）。')
      }
      const before = await readVersionSide(workId, cid, fromId, '修改前')
      const after = await readVersionSide(workId, cid, toId, '修改后')
      const beforeText = String(before.text || '')
      const afterText = String(after.text || '')
      if (!beforeText.trim()) throw new WorkshopError('empty-version', `修改前版本没有正文，不能作为改稿经验：${fromId}`)
      if (!afterText.trim()) throw new WorkshopError('empty-version', `修改后版本没有正文，不能作为改稿经验：${toId}`)
      if (beforeText === afterText) throw new WorkshopError('invalid-input', '修改前后正文相同，无法记录为改稿经验。')
      const comment = input.comment ?? input.reason ?? input.feedback ?? input.note ?? ''
      const authorReason = clip(comment, 1000)
      const context = {
        ...(input.context && typeof input.context === 'object' ? input.context : {}),
        ...(authorReason ? { authorReason } : {}),
      }
      const doc = await readDoc(workId)
      const entry = await buildEntry(workId, {
        chapterId: cid,
        source: 'manual-edit',
        actor: 'author',
        decision: 'accepted',
        classification: input.classification,
        labels: input.labels,
        rating: input.rating,
        comment,
        beforeVersionId: fromId,
        afterVersionId: toId,
        beforeKind: before.version?.kind || before.source || '',
        afterKind: after.version?.kind || after.kind || after.source || '',
        beforeText,
        afterText,
        context,
      })
      doc.entries.push(entry)
      await writeDoc(workId, doc)
      return entry
    })
  }

  async function collectLinkedCards(workId, entry, feedbackId) {
    const cards = new Map()
    if (typeof knowledge.list === 'function') {
      let listed = []
      try { listed = await knowledge.list({ workId, includeDisabled: true }) } catch { listed = [] }
      for (const card of listed) {
        if (card?.id && cardIsLinked(card, feedbackId)) cards.set(card.id, card)
      }
    }
    for (const id of entry.derivedKnowledgeIds || []) {
      if (cards.has(id)) continue
      try {
        const card = await knowledge.get(id)
        if (card?.id && cardIsLinked(card, feedbackId)) cards.set(card.id, card)
      } catch {}
    }
    return [...cards.values()]
  }

  /**
   * 收回某条反馈在所有关联卡片上的证据关系并重算：
   * 仍有其它有效证据的卡片保留（不改变启停状态）。
   * 没有其它证据时：revoke 可移除仅由该反馈派生的卡（options.deleteSoleDerived），
   * 其余情况（以及非反馈来源的卡）停用但保留。
   */
  async function detachFeedbackFromCards(workId, entry, feedbackId, options = {}) {
    const result = { updatedKnowledgeIds: [], keptKnowledgeIds: [], disabledKnowledgeIds: [], removedKnowledgeIds: [] }
    if (!knowledge) return result
    const cards = await collectLinkedCards(workId, entry, feedbackId)
    const touched = new Set()
    for (const card of cards) {
      touched.add(card.id)
      const { patch, hasRemaining } = evidenceStateWithout(card, feedbackId)
      if (hasRemaining) {
        const saved = await knowledge.save(patch)
        result.updatedKnowledgeIds.push(saved.id)
        result.keptKnowledgeIds.push(saved.id)
      } else if (options.deleteSoleDerived === true && card.origin === 'apprentice-feedback') {
        await knowledge.remove(card.id)
        result.removedKnowledgeIds.push(card.id)
      } else {
        const saved = await knowledge.save(patch)
        result.disabledKnowledgeIds.push(saved.id)
      }
    }
    entry.derivedKnowledgeIds = (entry.derivedKnowledgeIds || []).filter(id => !touched.has(id))
    return result
  }

  async function decide(workId, feedbackId, input = {}) {
    return locks.run(workId, async () => {
      const doc = await readDoc(workId)
      const entry = doc.entries.find(item => item.id === feedbackId)
      if (!entry) throw new WorkshopError('feedback-not-found', `找不到反馈记录：${feedbackId}`)
      const decision = cleanDecision(input.decision)
      if (decision === 'pending') throw new WorkshopError('invalid-input', 'decision 只能是 accepted / rejected / neutral。')
      if (decision === 'accepted' && entry.context?.misjudgment === true) {
        throw new WorkshopError('feedback-misjudgment', '这条审稿意见已被作者标为误判，不能改作正面示例或长期偏好。')
      }
      entry.decision = decision
      if (typeof input.comment === 'string' && input.comment.trim()) entry.comment = `${entry.comment ? `${entry.comment}\n` : ''}${clip(input.comment, 1500)}`
      entry.resolvedAt = nowIso()
      if (input.classification !== undefined) entry.classification = cleanClassification(input.classification)
      if (decision === 'rejected') {
        // Rejected entries must not stay in the active/positive retrieval pool.
        // Only disable cards that have no other valid evidence; keep other sources intact.
        if (knowledge) await detachFeedbackFromCards(workId, entry, feedbackId)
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
      if (entry.context?.misjudgment === true) {
        throw new WorkshopError('feedback-misjudgment', '这条审稿意见已被作者标为误判，不能提炼为正面经验。')
      }
      if (entry.decision === 'rejected') throw new WorkshopError('feedback-rejected', '这条反馈已退回，不能作为正面示例提炼技法；请先把它改判为接受，或另记一条明确意见。')
      if (entry.decision !== 'accepted') {
        throw new WorkshopError('feedback-not-accepted', entry.decision === 'pending'
          ? '这条模型改稿反馈仍待确认（pending），不能提炼为经验；请先由作者接受后再提炼。'
          : '只有作者已接受（accepted）的反馈才能提炼为经验。')
      }
      if (!knowledge) throw new WorkshopError('not-ready', '学徒知识服务未加载。')
      const opened = await store.getWork(workId)
      const classification = cleanClassification(entry.classification)
      // 事实修正只适用于本书本次事实，不泛化为通用写法，即使调用方选择 general。
      const scope = classification === 'fact-correction' ? 'work' : (input.scope === 'general' ? 'general' : 'work')
      const dimension = FEEDBACK_DIMENSIONS.includes(input.dimension) ? input.dimension : defaultDimension(entry)
      const evidenceQuote = clip(entry.evidence?.[0]?.after || entry.evidence?.[0]?.before || entry.comment || '', 500)
      const saved = await knowledge.save({
        scope,
        workId: scope === 'work' ? workId : undefined,
        workTitle: opened.work.title,
        ...(scope === 'general' ? { keepWorkContext: true } : {}),
        ...(input.genres !== undefined ? { genres: input.genres } : {}),
        ...(input.conflictGroup !== undefined ? { conflictGroup: input.conflictGroup } : {}),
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
        feedbackDecision: entry.decision,
        evidence: Array.isArray(entry.evidence) ? entry.evidence.slice(0, 12) : [],
        evidenceLinks: [{ feedbackId: entry.id, relation: 'support', addedAt: nowIso() }],
        needsNarrowing: false,
        conditionWarning: '',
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

  async function linkEvidence(workId, knowledgeId, input = {}) {
    const relation = input?.relation === 'support' || input?.relation === 'counter' ? input.relation : ''
    if (!relation) throw new WorkshopError('invalid-input', 'relation 只能是 support 或 counter。')
    const feedbackId = typeof input?.feedbackId === 'string' ? input.feedbackId.trim() : ''
    if (!feedbackId) throw new WorkshopError('invalid-input', '缺少 feedbackId。')
    return locks.run(workId, async () => {
      if (!knowledge) throw new WorkshopError('not-ready', '学徒知识服务未加载。')
      const card = await knowledge.get(knowledgeId)
      if (card.scope === 'work' && card.workId && card.workId !== workId) {
        throw new WorkshopError('knowledge-scope', `知识条目「${card.name}」属于其他作品，不能关联本作品的反馈。`)
      }
      const doc = await readDoc(workId)
      const entry = doc.entries.find(item => item.id === feedbackId)
      if (!entry) throw new WorkshopError('feedback-not-found', `找不到反馈记录：${feedbackId}`)
      assertAcceptedEvidence(entry)
      const links = cleanLinks(card.evidenceLinks)
      const now = nowIso()
      const existing = links.find(link => link.feedbackId === entry.id)
      if (existing) {
        existing.relation = relation
        existing.updatedAt = now
        if (!existing.addedAt) existing.addedAt = now
      } else {
        links.push({ feedbackId: entry.id, relation, addedAt: now })
      }
      const represented = new Set(links.map(link => link.feedbackId))
      const legacyExtras = (Array.isArray(card.feedbackIds) ? card.feedbackIds : [])
        .filter(id => typeof id === 'string' && id && !represented.has(id))
      const feedbackIds = uniqueIds([...links.map(link => link.feedbackId), ...legacyExtras])
      const hasCounter = links.some(link => link.relation === 'counter')
      const saved = await knowledge.save({
        id: card.id,
        evidenceLinks: links,
        feedbackIds,
        needsNarrowing: hasCounter,
        conditionWarning: hasCounter ? COUNTER_EVIDENCE_WARNING : '',
      })
      return { feedback: entry, knowledge: saved }
    })
  }

  async function unlinkEvidence(workId, knowledgeId, feedbackId) {
    const fid = typeof feedbackId === 'string' ? feedbackId.trim() : ''
    if (!fid) throw new WorkshopError('invalid-input', '缺少 feedbackId。')
    return locks.run(workId, async () => {
      if (!knowledge) throw new WorkshopError('not-ready', '学徒知识服务未加载。')
      const card = await knowledge.get(knowledgeId)
      const doc = await readDoc(workId)
      const entry = doc.entries.find(item => item.id === fid)
      if (!entry) throw new WorkshopError('feedback-not-found', `找不到反馈记录：${fid}`)
      if (!cardIsLinked(card, fid)) {
        return { feedback: entry, knowledge: card, removed: false, disabled: card.status === 'disabled', message: '该知识条目没有关联这条反馈证据，未改动。' }
      }
      const { patch, hasRemaining } = evidenceStateWithout(card, fid)
      const saved = await knowledge.save(patch)
      const beforeIds = Array.isArray(entry.derivedKnowledgeIds) ? entry.derivedKnowledgeIds : []
      if (beforeIds.includes(card.id)) {
        entry.derivedKnowledgeIds = beforeIds.filter(id => id !== card.id)
        await writeDoc(workId, doc)
      }
      return {
        feedback: entry,
        knowledge: saved,
        removed: true,
        disabled: saved.status === 'disabled',
        message: hasRemaining
          ? `已移除该证据并重算其余证据关系；知识条目保留（状态 ${saved.status}）。`
          : '已移除最后一条证据并停用该知识条目（未删除）；原始反馈仍保留。',
      }
    })
  }

  async function revoke(workId, feedbackId) {
    return locks.run(workId, async () => {
      const doc = await readDoc(workId)
      const entry = doc.entries.find(item => item.id === feedbackId)
      if (!entry) throw new WorkshopError('feedback-not-found', `找不到反馈记录：${feedbackId}`)
      entry.status = 'revoked'
      const result = await detachFeedbackFromCards(workId, entry, feedbackId, { deleteSoleDerived: true })
      await writeDoc(workId, doc)
      const total = result.disabledKnowledgeIds.length + result.keptKnowledgeIds.length + result.removedKnowledgeIds.length
      return {
        feedback: entry,
        removedKnowledgeIds: result.removedKnowledgeIds,
        updatedKnowledgeIds: result.updatedKnowledgeIds,
        keptKnowledgeIds: result.keptKnowledgeIds,
        disabledKnowledgeIds: result.disabledKnowledgeIds,
        message: total === 0
          ? '已撤销这条反馈（原始反馈保留并标记 revoked）；它没有关联的知识卡片。'
          : `已撤销这条反馈（原始反馈保留并标记 revoked）：移除 ${result.removedKnowledgeIds.length} 张仅由它派生的卡，停用 ${result.disabledKnowledgeIds.length} 张无其它证据的卡，保留 ${result.keptKnowledgeIds.length} 张仍有其它证据的卡。`,
      }
    })
  }

  async function dismiss(workId, feedbackId) {
    return locks.run(workId, async () => {
      const doc = await readDoc(workId)
      const entry = doc.entries.find(item => item.id === feedbackId)
      if (!entry) throw new WorkshopError('feedback-not-found', `找不到反馈记录：${feedbackId}`)
      entry.status = 'dismissed'
      if (knowledge) await detachFeedbackFromCards(workId, entry, feedbackId)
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
    const summary = { total: doc.entries.length, accepted: 0, rejected: 0, pending: 0, neutral: 0, learned: 0, revoked: 0, authorEdits: 0, aiRevisions: 0, factCorrections: 0, preferences: 0, unclassified: 0 }
    for (const entry of doc.entries) {
      if (entry.decision === 'accepted') summary.accepted += 1
      else if (entry.decision === 'rejected') summary.rejected += 1
      else if (entry.decision === 'pending') summary.pending += 1
      else summary.neutral += 1
      if (entry.status === 'learned') summary.learned += 1
      if (entry.status === 'revoked') summary.revoked += 1
      if (entry.actor === 'author') summary.authorEdits += 1
      else summary.aiRevisions += 1
      if (entry.classification === 'fact-correction') summary.factCorrections += 1
      else if (entry.classification === 'preference') summary.preferences += 1
      else summary.unclassified += 1
    }
    return { workId, ...summary }
  }

  // ---------- sourced creative-sample preview / JSONL export (B8-15) ----------

  function normalizeSampleFilters(opened, raw) {
    const input = raw && typeof raw === 'object' ? raw : {}
    const pick = value => (typeof value === 'string' ? value.trim() : '')
    const pickEnum = (label, value, allowed) => {
      const text = pick(value)
      if (!text || text === 'all') return 'all'
      if (!allowed.includes(text)) throw new WorkshopError('invalid-input', `${label} 只能是 all / ${allowed.join(' / ')}。`)
      return text
    }
    const decision = pickEnum('decision', input.decision, ['accepted', 'rejected', 'pending', 'neutral'])
    const actor = pickEnum('actor', input.actor, ['author', 'ai'])
    const source = pickEnum('source', input.source, FEEDBACK_SOURCES)
    const status = pickEnum('status', input.status, ['open', 'learned', 'revoked', 'dismissed'])
    const chapters = opened.chapters.slice().sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
    const indexById = new Map(chapters.map((chapter, index) => [chapter.id, index]))
    const checkChapter = (id, label) => {
      if (!id) return
      if (!indexById.has(id)) throw new WorkshopError('chapter-not-found', `找不到章节（${label}）：${id}`)
    }
    const pickedIds = []
    if (Array.isArray(input.chapterIds)) {
      for (const value of input.chapterIds) {
        const id = pick(value)
        if (!id) continue
        checkChapter(id, 'chapterIds')
        if (!pickedIds.includes(id)) pickedIds.push(id)
      }
    }
    const chapterIds = chapters.filter(chapter => pickedIds.includes(chapter.id)).map(chapter => chapter.id)
    const wantedScope = pick(input.chapterScope)
    if (wantedScope && !['all', 'chapter', 'range'].includes(wantedScope)) {
      throw new WorkshopError('invalid-input', 'chapterScope 只能是 all / chapter / range。')
    }
    const rawChapterId = pick(input.chapterId)
    const rawFrom = pick(input.fromChapterId)
    const rawTo = pick(input.toChapterId)
    const chapterScope = wantedScope || (rawChapterId ? 'chapter' : (rawFrom || rawTo ? 'range' : 'all'))
    let chapterId = null
    let fromChapterId = null
    let toChapterId = null
    let allowed = new Set(chapters.map(chapter => chapter.id))
    if (chapterScope === 'chapter') {
      if (!rawChapterId) throw new WorkshopError('invalid-input', '按单章筛选需要 chapterId。')
      checkChapter(rawChapterId, 'chapterId')
      chapterId = rawChapterId
      allowed = new Set([chapterId])
    } else if (chapterScope === 'range') {
      if (rawFrom) checkChapter(rawFrom, 'fromChapterId')
      if (rawTo) checkChapter(rawTo, 'toChapterId')
      if (chapters.length === 0) {
        allowed = new Set()
      } else {
        fromChapterId = rawFrom || chapters[0].id
        toChapterId = rawTo || chapters[chapters.length - 1].id
        const fromIndex = indexById.get(fromChapterId)
        const toIndex = indexById.get(toChapterId)
        if (fromIndex > toIndex) throw new WorkshopError('invalid-input', '章节区间起点晚于终点，请调换 fromChapterId 和 toChapterId。')
        allowed = new Set(chapters.slice(fromIndex, toIndex + 1).map(chapter => chapter.id))
      }
    }
    if (chapterIds.length > 0) allowed = new Set([...allowed].filter(id => chapterIds.includes(id)))
    return {
      filters: { chapterScope, chapterId, fromChapterId, toChapterId, chapterIds, decision, actor, source, status },
      allowedChapterIds: allowed,
    }
  }

  function sampleActorOf(entry) {
    return entry.actor === 'ai' ? 'ai' : 'author'
  }

  function sampleMatches(entry, workId, normalized, allowedChapterIds) {
    if (!entry || entry.workId !== workId) return false
    if (!allowedChapterIds.has(entry.chapterId)) return false
    if (normalized.decision !== 'all' && cleanDecision(entry.decision) !== normalized.decision) return false
    if (normalized.actor !== 'all' && sampleActorOf(entry) !== normalized.actor) return false
    if (normalized.source !== 'all' && entry.source !== normalized.source) return false
    if (normalized.status !== 'all' && (entry.status || 'open') !== normalized.status) return false
    return true
  }

  async function verifySampleVersion(workId, chapter, versionId, cache) {
    if (!chapter) return { exists: false, reason: 'chapter-not-found', text: '', version: null }
    const key = `${chapter.id}\u0000${versionId}`
    if (!cache.has(key)) {
      try {
        const read = await store.readChapterText(workId, chapter.id, { versionId })
        if (read && typeof read.text === 'string') {
          const version = versionId === 'original' ? null : (chapter.versions || []).find(item => item.id === versionId) || null
          cache.set(key, { exists: true, reason: '', text: read.text, version })
        } else {
          cache.set(key, { exists: false, reason: 'version-not-found', text: '', version: null })
        }
      } catch (error) {
        cache.set(key, { exists: false, reason: (error && error.code) || 'version-not-found', text: '', version: null })
      }
    }
    return cache.get(key)
  }

  async function buildSampleSides(entry, opened, cache) {
    const workId = opened.work.id
    const chapter = opened.chapters.find(item => item.id === entry.chapterId) || null
    const missing = []
    const sides = {}
    for (const role of ['before', 'after']) {
      const rawVersionId = typeof entry[`${role}VersionId`] === 'string' ? entry[`${role}VersionId`].trim() : ''
      const versionId = rawVersionId || null
      const recordedKind = typeof entry[`${role}Kind`] === 'string' ? entry[`${role}Kind`].trim() : ''
      const recordedText = typeof entry[`${role}Text`] === 'string' ? entry[`${role}Text`] : ''
      const checked = versionId
        ? await verifySampleVersion(workId, chapter, versionId, cache)
        : { exists: false, reason: 'no-version-id', text: '', version: null }
      const exists = checked.exists === true
      const version = checked.version || null
      const kind = (version && version.kind) || (versionId === 'original' && exists ? 'original' : '') || recordedKind || null
      const selected = exists && Boolean(chapter) && (versionId === 'original'
        ? (!chapter.selectedVersionId && Boolean(chapter.original))
        : chapter.selectedVersionId === versionId)
      const candidate = exists ? sampleCandidateOf(version) : null
      let text = null
      let textSource = null
      if (recordedText.trim().length > 0) {
        text = recordedText
        textSource = 'feedback'
      } else if (exists && checked.text.trim().length > 0) {
        text = checked.text
        textSource = 'version'
      }
      const side = {
        role,
        versionId,
        kind,
        exists,
        selected,
        text,
        sha256: text === null ? null : sha(text),
        textSource,
      }
      if (candidate) side.candidate = candidate
      sides[role] = side
      if (versionId && !exists) {
        missing.push({ feedbackId: entry.id, field: `${role}.version`, versionId, reason: checked.reason || 'version-not-found' })
      }
      if (text === null) {
        const reason = exists ? 'version-empty' : (versionId ? 'version-unreadable' : 'no-feedback-text')
        missing.push({ feedbackId: entry.id, field: `${role}.text`, versionId, reason })
      }
    }
    return { sides, missing }
  }

  async function sampleKnowledgeLinks(workId, entry, cache) {
    const byId = new Map()
    const addLink = (id, patch) => {
      const current = byId.get(id) || { id }
      byId.set(id, { ...current, ...patch, id })
    }
    if (knowledge && typeof knowledge.list === 'function') {
      if (!cache.listed) {
        try { cache.listed = await knowledge.list({ workId, includeDisabled: true }) } catch { cache.listed = [] }
      }
      for (const card of Array.isArray(cache.listed) ? cache.listed : []) {
        if (!card || !card.id || !cardIsLinked(card, entry.id)) continue
        const link = { id: card.id }
        if (typeof card.name === 'string' && card.name) link.name = card.name
        if (typeof card.scope === 'string' && card.scope) link.scope = card.scope
        if (typeof card.status === 'string' && card.status) link.status = card.status
        const evidenceLink = Array.isArray(card.evidenceLinks) ? card.evidenceLinks.find(item => item && item.feedbackId === entry.id) : null
        if (evidenceLink && (evidenceLink.relation === 'support' || evidenceLink.relation === 'counter')) link.relation = evidenceLink.relation
        addLink(card.id, link)
      }
    }
    for (const id of Array.isArray(entry.derivedKnowledgeIds) ? entry.derivedKnowledgeIds : []) {
      if (typeof id !== 'string' || !id || byId.has(id)) continue
      const link = { id }
      if (knowledge && typeof knowledge.get === 'function') {
        cache.gets = cache.gets || new Map()
        if (!cache.gets.has(id)) {
          try { cache.gets.set(id, await knowledge.get(id)) } catch { cache.gets.set(id, null) }
        }
        const card = cache.gets.get(id)
        if (card && card.id === id) {
          if (typeof card.name === 'string' && card.name) link.name = card.name
          if (typeof card.scope === 'string' && card.scope) link.scope = card.scope
          if (typeof card.status === 'string' && card.status) link.status = card.status
          const evidenceLink = Array.isArray(card.evidenceLinks) ? card.evidenceLinks.find(item => item && item.feedbackId === entry.id) : null
          if (evidenceLink && (evidenceLink.relation === 'support' || evidenceLink.relation === 'counter')) link.relation = evidenceLink.relation
        }
      }
      if (!link.relation) link.relation = 'derived'
      byId.set(id, link)
    }
    return [...byId.values()]
  }

  async function loadSampleSet(workId, filters) {
    const opened = await store.getWork(workId)
    const doc = await readDoc(workId)
    const { filters: normalized, allowedChapterIds } = normalizeSampleFilters(opened, filters)
    const own = doc.entries.filter(entry => entry && entry.workId === workId)
    const matched = own.filter(entry => sampleMatches(entry, workId, normalized, allowedChapterIds)).reverse()
    return { opened, normalized, own, matched }
  }

  function sampleSummary(entry, opened, sample) {
    const chapter = opened.chapters.find(item => item.id === entry.chapterId) || null
    return {
      feedbackId: entry.id,
      chapterId: entry.chapterId || '',
      chapterTitle: chapter?.title || entry.context?.chapterTitle || '',
      source: entry.source || '',
      actor: sampleActorOf(entry),
      decision: cleanDecision(entry.decision),
      classification: entry.classification || 'unclassified',
      comment: entry.comment || '',
      rating: entry.rating ?? null,
      createdAt: entry.createdAt || null,
      beforeVersionId: sample.sides.before.versionId,
      afterVersionId: sample.sides.after.versionId,
      missing: sample.missing.map(item => item.field),
    }
  }

  async function previewSamples(workId, filters = {}) {
    const { opened, normalized, own, matched } = await loadSampleSet(workId, filters)
    const cache = new Map()
    const counts = { accepted: 0, rejected: 0, pending: 0, neutral: 0, author: 0, ai: 0, missingVersionCount: 0 }
    const entries = []
    const missing = []
    for (const entry of matched) {
      const sample = await buildSampleSides(entry, opened, cache)
      const summary = sampleSummary(entry, opened, sample)
      counts[summary.decision] += 1
      counts[summary.actor] += 1
      if (sample.missing.length > 0) {
        counts.missingVersionCount += 1
        missing.push(...sample.missing)
      }
      entries.push(summary)
    }
    return {
      workId,
      workTitle: opened.work.title || '',
      filters: normalized,
      totalBeforeFilter: own.length,
      matchedCount: entries.length,
      counts,
      entries,
      missing,
    }
  }

  async function exportSamples(workId, filters = {}) {
    if (typeof workId !== 'string' || !SAMPLE_WORK_ID_RE.test(workId)) throw new WorkshopError('invalid-work-id', '作品 ID 无效。')
    const { opened, normalized, matched } = await loadSampleSet(workId, filters)
    const generatedAt = nowIso()
    const stamp = generatedAt.replace(/[:.]/g, '-') + '_' + Math.random().toString(36).slice(2, 6)
    const fileName = `samples-${stamp}.jsonl`
    const dir = join(dataRoot, 'exports', workId)
    const file = join(dir, fileName)
    const versionCache = new Map()
    const knowledgeCache = {}
    const lines = []
    const sampleIds = []
    let missingCount = 0
    for (const entry of matched) {
      const sample = await buildSampleSides(entry, opened, versionCache)
      const chapter = opened.chapters.find(item => item.id === entry.chapterId) || null
      const knowledgeLinks = await sampleKnowledgeLinks(workId, entry, knowledgeCache)
      const record = {
        schemaVersion: 1,
        kind: 'novel-workshop.feedback-sample',
        sampleId: `sample_${entry.id}`,
        exportedAt: generatedAt,
        source: {
          workId,
          workTitle: opened.work.title || '',
          chapterId: entry.chapterId || '',
          chapterTitle: chapter?.title || entry.context?.chapterTitle || '',
          feedbackId: entry.id,
          feedbackSource: entry.source || '',
          actor: sampleActorOf(entry),
          decision: cleanDecision(entry.decision),
          classification: entry.classification || 'unclassified',
          labels: Array.isArray(entry.labels) ? entry.labels : [],
          status: entry.status || 'open',
          rating: entry.rating ?? null,
          createdAt: entry.createdAt || null,
          resolvedAt: entry.resolvedAt || null,
          reason: entry.comment || '',
          before: sample.sides.before,
          after: sample.sides.after,
          evidence: (Array.isArray(entry.evidence) ? entry.evidence : []).map(pair => ({
            before: typeof pair?.before === 'string' ? pair.before : '',
            after: typeof pair?.after === 'string' ? pair.after : '',
          })),
          context: entry.context && typeof entry.context === 'object' ? entry.context : {},
          knowledgeLinks,
        },
        missing: sample.missing,
      }
      lines.push(JSON.stringify(record))
      sampleIds.push(record.sampleId)
      if (sample.missing.length > 0) missingCount += 1
    }
    const body = lines.length > 0 ? `${lines.join('\n')}\n` : ''
    await mkdir(dir, { recursive: true })
    await writeFile(file, body, 'utf8')
    return {
      workId,
      workTitle: opened.work.title || '',
      file,
      relative: `exports/${workId}/${fileName}`,
      bytes: Buffer.byteLength(body, 'utf8'),
      count: lines.length,
      missingCount,
      generatedAt,
      filters: normalized,
      sampleIds,
    }
  }

  return {
    record, recordManualEdit, recordAiRevision, recordVersionEdit, recordReviewDisposition, recordComposition,
    linkEvidence, unlinkEvidence, decide, derive, revoke, dismiss, list, get, summarize, previewSamples, exportSamples, readDoc, _file: file,
  }
}
