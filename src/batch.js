import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { WorkshopError, errorInfo, errorText } from './errors.js'
import { callStageModel, parseJsonObject } from './llm-call.js'
import { normalizeModelOverride } from './models.js'
import {
  resolveReviewAction, normalizeReviewParagraphs, buildReviewScope, formatReviewScope,
  findOffsetInScope, applyScopedParagraphRevisions, countOrdinalChars,
} from './review.js'
import { KeyedMutex, clampInteger, cleanTechniqueIds, normalizeText, nowIso, randomShortId, readJson, writeJsonAtomic } from './util.js'
import { formatReviewEvidence } from './review-evidence.js'
import { normalizeReferenceRequests } from './notes.js'

const OUTLINE_FIELDS = ['summary', 'action', 'motivation', 'conflict', 'causality', 'readerKnown', 'deferredReveal', 'continuity']
const BATCH_ID_RE = /^batch_[a-z0-9_]+$/
const MAX_BATCH_CHAPTERS = 60
const BATCH_REVIEW_TEXT_LIMIT = 16000

const REVIEW_SYSTEM = [
  '你是中文小说工作室的审稿员。只做有证据的局部审读与可选修订，不重写故事、不改主线、不添加新设定。',
  '保留原叙述视角、人物口吻、本书文风与作者已批准的关键约束；不要删掉章内重要情节。',
  '只输出一个 JSON 对象，不要 Markdown 代码围栏，不要解释。',
].join('\n')

function expireTaskReferences(batch) {
  if (batch?.settings && Object.prototype.hasOwnProperty.call(batch.settings, 'references')) delete batch.settings.references
}

function isCompleteRead(read) {
  if (!read || !String(read.text || '').trim()) return false
  if (read.source === 'original') return true
  const version = read.version
  if (!version) return false
  return version.complete !== false && version.kind !== 'generated-partial'
}

function versionKeyOf(read) {
  return read?.versionId || (read?.source === 'original' ? 'original' : '')
}

function outlineHasContent(outline) {
  return Boolean(outline) && OUTLINE_FIELDS.some(key => typeof outline[key] === 'string' && outline[key].trim())
}

function reviewJsonSummary(issues) {
  return issues.slice(0, 3).map(item => item.problem || item.suggestion || '').filter(Boolean).join('；').slice(0, 300)
}

function compactContext(summary) {
  if (!summary) return null
  const { promptPreview, ...rest } = summary
  return {
    ...rest,
    retrievedMemory: (rest.retrievedMemory || []).slice(0, 6),
    retrievedKnowledge: (rest.retrievedKnowledge || []).slice(0, 4),
    manifest: (rest.manifest || []).slice(0, 24),
  }
}

function squeezeText(value) {
  return String(value || '').replace(/\s+/g, '')
}

/**
 * Optional single-chapter review (also used by batch). When revise=true a
 * revision is saved as a NEW immutable version; the pre-review version stays
 * selected until then and always remains readable.
 */
export async function reviewChapter({ store, models, blueprint, reviewEvidence = null }, workId, chapterId, options = {}) {
  const revise = resolveReviewAction(options) === 'revise'
  const opened = await store.getWork(workId)
  const chapter = opened.chapters.find(item => item.id === chapterId)
  if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
  const read = options.versionId
    ? await store.readChapterText(workId, chapterId, { versionId: options.versionId })
    : await store.readChapterText(workId, chapterId)
  const original = normalizeText(read.text || '')
  if (!original.trim()) throw new WorkshopError('review-empty-text', '章节没有正文，无法审稿。')
  const sourceVersionId = read.versionId || (read.source === 'original' ? 'original' : '')
  if (!sourceVersionId) throw new WorkshopError('review-source-missing', '无法确认要审的正文来源，当前稿保留。')
  const targetParagraphs = normalizeReviewParagraphs(options.targetParagraphs, original)
  if (Array.isArray(options.targetParagraphs) && options.targetParagraphs.length > 0 && targetParagraphs.length === 0) {
    throw new WorkshopError('invalid-input', '指定的段落序号在本文中不存在，无法定位改稿；当前稿保留，请改用选段或核对段落序号。')
  }
  const preserveQuotes = (Array.isArray(options.preserveQuotes) ? options.preserveQuotes : [])
    .filter(item => typeof item === 'string' && item.trim().length >= 2)
    .map(item => item.trim().slice(0, 1000)).slice(0, 12)
  const explicitSelection = targetParagraphs.length > 0
  const { scope, text: promptText } = buildReviewScope(original, {
    targetParagraphs,
    maxChars: BATCH_REVIEW_TEXT_LIMIT,
  })
  const replacementMode = revise && (explicitSelection || !scope.complete)
  const allowedOrdinals = explicitSelection
    ? targetParagraphs.filter(ordinal => scope.completeParagraphs.includes(ordinal))
    : scope.completeParagraphs
  const paragraphsMode = revise && replacementMode && allowedOrdinals.length > 0
  const scopeNote = formatReviewScope(scope)
  let outline = null
  let approval = null
  try {
    const state = await blueprint.getState(workId, { includeTrialText: false, proposalLimit: 1, trialLimit: 1 })
    outline = state?.blueprint?.chapterOutlines?.[chapterId] || null
    approval = (state?.approvals || []).find(item => (item.chapterIds || []).includes(chapterId)) || null
  } catch {}
  const outlineText = outline
    ? [['本章概要', outline.summary], ['本章目标', outline.goal], ['人物行动', outline.action], ['冲突', outline.conflict],
      ['因果', outline.causality], ['读者已知', outline.readerKnown], ['暂缓揭晓', outline.deferredReveal], ['章内约束', outline.constraints]]
      .filter(([, value]) => typeof value === 'string' && value.trim()).map(([label, value]) => `${label}：${value.trim()}`).join('\n')
    : '（本章暂无正式章纲）'
  let evidenceContext = null
  if (reviewEvidence && typeof reviewEvidence.collect === 'function') {
    // Match evidence relevance to the text actually visible to this review
    // call; the evidence module still filters every item to prior chapters.
    try { evidenceContext = await reviewEvidence.collect(workId, chapterId, { text: original, visibleText: promptText }) } catch {}
  }
  const evidenceBlock = formatReviewEvidence(evidenceContext)
  const issuesSchema = [{ quote: '原文片段（≤80字，须能在本次提供的原文找到）', problem: '具体问题', suggestion: '局部修改建议' }]
  const schema = paragraphsMode
    ? {
      verdict: 'issues 或 pass', issues: issuesSchema,
      revisedParagraphs: [{ index: '全局段落序号（从 1 开始，只能修改本次可改段落）', text: '该段修订后的完整文字（不含段号标记）' }],
    }
    : {
      verdict: 'issues 或 pass', issues: issuesSchema,
      revisedText: !revise
        ? '（本次只审不改，留空字符串）'
        : (replacementMode
          ? '（本次无法安全定位改稿，留空字符串）'
          : '在保留原文优点与章内重要情节前提下完成必要局部修订后的完整正文；若无需修订留空字符串'),
    }
  const rangeInstruction = paragraphsMode
    ? `【改稿范围：只用 revisedParagraphs 替换原文的指定段落】\n${explicitSelection
      ? `作者选中的段落：${targetParagraphs.join('、')}；本次可改段落：${allowedOrdinals.join('、')}。相邻段是必要邻文，仅供理解，不得修改。`
      : `正文超过单次处理上限（${BATCH_REVIEW_TEXT_LIMIT} 字），${scopeNote}。本次可改段落：${allowedOrdinals.join('、')}；未提供的段落不得修改。`}${scope.omittedSelectedParagraphs?.length ? `\n本次未能提供作者选中的段落：${scope.omittedSelectedParagraphs.join('、')}（超出单次上限），不得修改。` : ''}\n其余段落必须原样保留；请返回 [{ index: 全局段号（按非空行从 1 起计）, text: 该段修订后的完整文字 }]，不要返回整章 revisedText，不要包含段号标记。`
    : (replacementMode && !paragraphsMode
      ? `【改稿范围】正文单段超过本次可处理上限（${BATCH_REVIEW_TEXT_LIMIT} 字），无法可靠定位改稿，本次只审不改；当前稿保留，请改用选段或拆分段落。`
      : '')
  const prompt = [
    `【作品】《${opened.work.title}》`,
    `【章节】${chapter.title}（${chapterId}），来源版本 ${sourceVersionId}，共 ${original.length} 字（本次提供 ${scope.providedChars} 字）`,
    `【本次实际审读范围】${scopeNote}${scope.complete ? '' : '。未提供的正文不在本次审读范围，不得假定已审、引用或改动。'}`,
    `【本章章纲与约束】\n${outlineText}${approval?.constraints ? `\n作者批准约束：${approval.constraints}` : ''}`,
    evidenceBlock,
    options.instructions ? `【本次审稿/修订补充要求】\n${String(options.instructions).slice(0, 2000)}` : '',
    rangeInstruction,
    preserveQuotes.length > 0
      ? `【必须逐字保留的原文片段（不得改写、删除或移动得太远）】\n${preserveQuotes.map((quote, index) => `${index + 1}. ${quote.slice(0, 400)}`).join('\n')}`
      : '',
    `【待审正文】\n${scope.mode === 'full' ? '' : `【范围提示】${scopeNote}${scope.mode === 'selection' ? '；[段N·可改]/[段N·邻文勿改] 是范围标记，不属于正文' : '；[段N] 是段号标记，不属于正文'}。未提供的正文不得引用或改动。\n`}${promptText}`,
    '【任务】检查人物动机与口吻、情节因果、设定/时间/知情一致性、重复或机械表达，并指出具体原文问题。' + (paragraphsMode
      ? ' 然后只对可改段落给出必要的段落级修订，没有必要时 revisedParagraphs 留空数组；不要重写未提供的段落。'
      : ''),
    `【输出 JSON】\n${JSON.stringify(schema, null, 2)}`,
    '最多 6 条 issues；每条问题必须有原文依据。不要把个人风格偏好当成硬错。',
  ].filter(Boolean).join('\n\n')
  const replacementBudget = paragraphsMode ? countOrdinalChars(original, allowedOrdinals) : original.length
  const maxTokens = !revise || (replacementMode && !paragraphsMode)
    ? 3200
    : clampInteger(Math.ceil(replacementBudget * 2.5) + 2500, 4500, 12000, 5500)
  const modelOverride = normalizeModelOverride(options.modelOverride ?? options.override)
  const result = await callStageModel({
    models, stage: 'review', recordStage: 'review', system: REVIEW_SYSTEM, prompt, maxTokens,
    signal: options.signal, modelOverride: modelOverride || undefined,
  })
  try {
    await store.appendUsageRecord({
      at: nowIso(), workId, chapterId, jobId: '', attempt: 1,
      requestId: `batch-review:${workId}:${chapterId}:${Date.now().toString(36)}:${randomShortId(3)}`,
      stage: 'review', role: 'primary',
      provider: result.route.provider, model: result.route.model,
      source: result.call?.source || result.route.source || '',
      requested: result.call?.requested || { provider: result.route.provider, model: result.route.model, source: result.call?.source || result.route.source || '' },
      hostConfirmed: false, hostActualModel: null,
      usageKnown: result.call?.usageKnown === true,
      status: 'done', finishKind: result.finishKind || 'stop', usage: result.usage,
    })
  } catch {}
  const parsed = parseJsonObject(result.text, 'review-format')
  const issues = (Array.isArray(parsed.issues) ? parsed.issues : []).slice(0, 6).map(item => {
    const quote = String(item?.quote || '').trim().slice(0, 160)
    const offset = findOffsetInScope(original, quote, scope)
    return {
      quote,
      problem: String(item?.problem || '').trim().slice(0, 500),
      suggestion: String(item?.suggestion || '').trim().slice(0, 500),
      quoteVerified: offset >= 0,
      ...(offset >= 0 ? { offset } : {}),
    }
  }).filter(item => item.problem || item.suggestion)
  const verdict = parsed.verdict === 'pass' && issues.length === 0 ? 'pass' : 'issues'
  let candidate = ''
  let changedOrdinals = []
  let revisedRejected = ''
  const originalTrimmed = original.trim()
  let savedVersionId = null
  if (revise) {
    if (replacementMode) {
      if (!paragraphsMode) {
        revisedRejected = `正文单段超过本次可处理上限（${BATCH_REVIEW_TEXT_LIMIT} 字），无法可靠定位改稿，已保留当前稿；请改用选段或拆分段落。`
      } else {
        const applied = applyScopedParagraphRevisions(original, parsed.revisedParagraphs, allowedOrdinals)
        if (applied.rejectedReason) revisedRejected = applied.rejectedReason
        else {
          candidate = applied.text
          changedOrdinals = applied.changedOrdinals || []
        }
      }
    } else {
      candidate = typeof parsed.revisedText === 'string' ? normalizeText(parsed.revisedText).trim() : ''
    }
  }
  if (revise && !revisedRejected && candidate && candidate.trim() !== originalTrimmed) {
    if (preserveQuotes.length > 0) {
      const missing = preserveQuotes.filter(quote => !squeezeText(candidate).includes(squeezeText(quote)))
      if (missing.length > 0) {
        revisedRejected = `修订稿没有保留作者指定保留的内容（${missing.map(item => `「${item.slice(0, 30)}」`).join('、')}），本次修订未采用，原正文保留。`
      }
    }
    if (!revisedRejected && !replacementMode && candidate.length < Math.max(80, Math.floor(originalTrimmed.length * 0.55))) {
      revisedRejected = '修订稿明显短于原文，疑似截断，已保留原正文。'
    } else if (!replacementMode && candidate.length > Math.ceil(originalTrimmed.length * 2.5) + 800) {
      revisedRejected = '修订稿长度异常膨胀，已保留原正文。'
    }
    if (!revisedRejected) {
      const saved = await store.saveVersion(workId, chapterId, candidate, {
        kind: 'reviewed',
        source: replacementMode ? 'paragraph-revision' : 'optional-review-revision',
        complete: true,
        note: `${replacementMode
          ? `审稿段落修订（第 ${changedOrdinals.join('、')} 段${scope.complete ? '' : `；本次范围：${scopeNote}`}）`
          : `审稿修订：${issues.length ? reviewJsonSummary(issues) : '未列出问题'}`}（原版本 ${sourceVersionId} 保留）`.slice(0, 500),
      })
      savedVersionId = saved.version.id
    }
  }
  return {
    workId, chapterId,
    originalVersionId: sourceVersionId,
    versionId: savedVersionId || sourceVersionId,
    savedVersionId,
    revised: Boolean(savedVersionId),
    verdict,
    issues,
    reviewScope: scope,
    evidenceContext,
    ...(changedOrdinals.length > 0 ? { changedOrdinals } : {}),
    ...(revisedRejected ? { revisedRejected } : {}),
    usage: result.usage || null,
    route: { provider: result.route.provider, model: result.route.model },
  }
}

function emptyChapter(chapter) {
  return {
    chapterId: chapter.id,
    title: chapter.title,
    order: chapter.order,
    status: 'pending',
    writeStatus: 'pending',
    reviewStatus: 'pending',
    memoryStatus: 'pending',
    versionId: null,
    finalVersionId: null,
    jobId: null,
    error: null,
    context: null,
    initialComplete: false,
    updatedAt: nowIso(),
  }
}

export function createBatchService({ store, runner, models, memory, blueprint, reviewEvidence = null }) {
  const activeByWork = new Map()
  const locks = new KeyedMutex()
  const batchesDir = workId => join(store.workDir(workId), 'batches')
  const batchFile = (workId, batchId) => join(batchesDir(workId), `${batchId}.json`)

  function checkBatchId(batchId) {
    if (typeof batchId !== 'string' || !BATCH_ID_RE.test(batchId)) throw new WorkshopError('invalid-batch-id', '批次 ID 无效。')
    return batchId
  }

  async function readBatch(workId, batchId) {
    const batch = await readJson(batchFile(workId, checkBatchId(batchId)), null)
    if (!batch) throw new WorkshopError('batch-not-found', `找不到批次：${batchId}`)
    batch.workingMemory = batch.workingMemory && typeof batch.workingMemory === 'object'
      ? batch.workingMemory
      : { updatedAt: null, chapters: {} }
    batch.workingMemory.chapters = batch.workingMemory.chapters && typeof batch.workingMemory.chapters === 'object' ? batch.workingMemory.chapters : {}
    batch.chapters = batch.chapters && typeof batch.chapters === 'object' ? batch.chapters : {}
    batch.events = Array.isArray(batch.events) ? batch.events : []
    return batch
  }

  async function persist(batch) {
    batch.updatedAt = nowIso()
    batch.workingMemory.updatedAt = batch.workingMemory.updatedAt || null
    await writeJsonAtomic(batchFile(batch.workId, batch.batchId), batch)
  }

  function addEvent(batch, type, extra = {}) {
    batch.events.push({ at: nowIso(), type, ...extra })
    if (batch.events.length > 80) batch.events = batch.events.slice(-80)
  }

  async function latestBatch(workId) {
    let entries = []
    try { entries = await readdir(batchesDir(workId)) } catch { return null }
    const ids = entries.filter(name => name.endsWith('.json')).map(name => name.slice(0, -5)).filter(id => BATCH_ID_RE.test(id))
    let latest = null
    for (const id of ids) {
      const batch = await readJson(batchFile(workId, id), null)
      if (!batch) continue
      if (!latest || String(batch.createdAt || '').localeCompare(String(latest.createdAt || '')) > 0) latest = batch
    }
    return latest
  }

  function publicBatch(batch, options = {}) {
    if (!batch) return null
    const chapters = (batch.range?.chapterIds || []).map(id => {
      const chapter = batch.chapters[id] || {}
      const wrec = batch.workingMemory?.chapters?.[id]
      return {
        chapterId: id,
        title: chapter.title || '',
        order: chapter.order || 0,
        status: chapter.status || 'pending',
        writeStatus: chapter.writeStatus || 'pending',
        reviewStatus: chapter.reviewStatus || 'pending',
        memoryStatus: chapter.memoryStatus || 'pending',
        versionId: chapter.versionId || null,
        finalVersionId: chapter.finalVersionId || null,
        jobId: chapter.jobId || null,
        error: chapter.error || null,
        note: chapter.note || '',
        review: chapter.review || null,
        context: chapter.context || null,
        workingSummary: wrec?.summary ? String(wrec.summary).slice(0, 400) : '',
        workingMemoryStatus: wrec?.status || null,
        workingNeedsRecheck: wrec?.needsRecheck === true,
        updatedAt: chapter.updatedAt || null,
      }
    })
    const done = chapters.filter(item => item.status === 'done').length
    const skipped = chapters.filter(item => item.status === 'skipped').length
    const failed = chapters.filter(item => item.status === 'failed').length
    const working = {}
    if (options.includeWorkingMemory !== false) {
      for (const [id, record] of Object.entries(batch.workingMemory?.chapters || {})) {
        working[id] = {
          chapterId: id, title: record.title || '', order: record.order || 0,
          status: record.status, versionId: record.versionId || '', summary: record.summary || '',
          needsRecheck: record.needsRecheck === true, staleReason: record.staleReason || '',
          authorEdited: record.authorEdited === true,
          counts: Object.fromEntries(['events', 'characters', 'timeline', 'worldFacts', 'foreshadowing', 'reveals', 'unresolved', 'canonSignals'].map(key => [key, (record[key] || []).length])),
        }
      }
    }
    return {
      batchId: batch.batchId, workId: batch.workId, status: batch.status,
      createdAt: batch.createdAt, updatedAt: batch.updatedAt, startedAt: batch.startedAt || null,
      finishedAt: batch.finishedAt || null,
      range: batch.range, settings: batch.settings,
      cursor: batch.cursor || null, pauseReason: batch.pauseReason || null, error: batch.error || null,
      progress: { total: chapters.length, done, skipped, failed, remaining: chapters.length - done - skipped },
      chapters,
      workingMemory: options.includeWorkingMemory === false ? null : {
        updatedAt: batch.workingMemory?.updatedAt || null,
        chapters: options.fullWorkingMemory === true ? (batch.workingMemory?.chapters || {}) : working,
      },
      workingMemoryEntries: options.fullWorkingMemory === true ? (batch.workingMemory?.chapters || {}) : undefined,
      acceptedAt: batch.acceptedAt || null,
      acceptance: batch.acceptance || null,
      events: (batch.events || []).slice(-30),
    }
  }

  async function state(workId, batchId, options = {}) {
    const batch = batchId
      ? await readBatch(workId, batchId)
      : await latestBatch(workId)
    return {
      workId,
      batch: publicBatch(batch, options),
      activeBatchId: activeByWork.get(workId)?.batchId || null,
    }
  }

  async function listBatches(workId, limit = 10) {
    let entries = []
    try { entries = await readdir(batchesDir(workId)) } catch { return [] }
    const out = []
    for (const name of entries.filter(item => item.endsWith('.json'))) {
      const batch = await readJson(join(batchesDir(workId), name), null)
      if (!batch?.batchId) continue
      out.push({
        batchId: batch.batchId, status: batch.status, createdAt: batch.createdAt,
        range: batch.range?.chapterIds || [], progress: publicBatch(batch, { includeWorkingMemory: false }).progress,
      })
    }
    out.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    return out.slice(0, limit)
  }

  function resolveRange(opened, batchState, input) {
    const ordered = opened.chapters.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    const byId = new Map(ordered.map((chapter, index) => [chapter.id, { chapter, index }]))
    let ids = []
    if (Array.isArray(input.chapterIds) && input.chapterIds.length > 0) {
      ids = [...new Set(input.chapterIds.map(id => String(id)))].sort((a, b) => (byId.get(a)?.index ?? 1e9) - (byId.get(b)?.index ?? 1e9))
    } else if (input.startChapterId || input.endChapterId) {
      const start = byId.get(String(input.startChapterId || ordered[0]?.id || ''))
      if (!start) throw new WorkshopError('chapter-not-found', `找不到起始章节：${input.startChapterId}`)
      const end = input.endChapterId ? byId.get(String(input.endChapterId)) : null
      if (input.endChapterId && !end) throw new WorkshopError('chapter-not-found', `找不到结束章节：${input.endChapterId}`)
      const endIndex = end ? end.index : (Number.isFinite(Number(input.count)) ? Math.min(ordered.length - 1, start.index + Math.max(1, Math.round(Number(input.count))) - 1) : start.index)
      if (endIndex < start.index) throw new WorkshopError('invalid-input', '结束章节不能早于起始章节。')
      ids = ordered.slice(start.index, endIndex + 1).map(item => item.id)
    } else {
      const approved = new Set(batchState.approvedChapterIds || [])
      // Default range: every currently approved chapter. Chapters that already
      // have a complete version are adopted (not rewritten) by the batch loop,
      // so including them keeps the range contiguous and never duplicates prose.
      ids = ordered.filter(chapter => approved.has(chapter.id)).map(chapter => chapter.id)
    }
    if (ids.length === 0) throw new WorkshopError('batch-range-empty', '没有可批量创作的章节。请明确指定已批准的连续章节范围。')
    if (ids.length > MAX_BATCH_CHAPTERS) throw new WorkshopError('batch-range-too-large', `一个批次最多 ${MAX_BATCH_CHAPTERS} 章；请缩小范围后分成多个批次。`)
    for (const id of ids) {
      if (!byId.has(id)) throw new WorkshopError('chapter-not-found', `找不到章节：${id}`)
    }
    ids.sort((a, b) => byId.get(a).index - byId.get(b).index)
    for (let index = 1; index < ids.length; index += 1) {
      if (byId.get(ids[index]).index !== byId.get(ids[index - 1]).index + 1) {
        throw new WorkshopError('batch-range-not-contiguous', '批量范围必须是连续章节；请把范围拆成连续段。')
      }
    }
    return { ids, ordered, byId }
  }

  async function create(workId, input = {}) {
    if (activeByWork.has(workId)) {
      throw new WorkshopError('work-busy', `这部作品已有进行中的批次（${activeByWork.get(workId).batchId}）。请先暂停、结束或等待完成。`, { batchId: activeByWork.get(workId).batchId })
    }
    const opened = await store.getWork(workId)
    let batchState
    try { batchState = await blueprint.getState(workId, { includeTrialText: false, proposalLimit: 1, trialLimit: 1 }) } catch (error) {
      throw new WorkshopError('blueprint-unreadable', `无法读取正式蓝图与批准范围：${errorText(error)}`)
    }
    const { ids, byId } = resolveRange(opened, batchState, input)
    const outlines = batchState.blueprint?.chapterOutlines || {}
    const approvals = batchState.approvals || []
    const missingOutline = ids.filter(id => !outlineHasContent(outlines[id]))
    if (missingOutline.length > 0) {
      throw new WorkshopError('batch-outline-missing', `以下章节还没有正式章纲：${missingOutline.join('、')}。请先讨论并用提议确认章纲。`, { chapterIds: missingOutline })
    }
    const approvalIds = []
    const missingApproval = []
    for (const id of ids) {
      const approval = approvals.find(item => (item.chapterIds || []).includes(id))
      if (!approval) missingApproval.push(id)
      else if (!approvalIds.includes(approval.id)) approvalIds.push(approval.id)
    }
    if (missingApproval.length > 0) {
      throw new WorkshopError('batch-not-approved', `以下章节不在作者已批准范围内：${missingApproval.join('、')}。批量只会写到批准范围的上限；请先用 nw_approve_chapters 确认范围与关键约束。`, { chapterIds: missingApproval })
    }
    const constraints = approvalIds.map(id => approvals.find(item => item.id === id)).filter(Boolean)
      .map(item => item.constraints).filter(Boolean).join('\n').slice(0, 8000)
    const settings = {
      targetChars: clampInteger(input.targetChars, 300, 6000, 1500),
      instruction: String(input.instruction || '').trim(),
      autoReview: input.autoReview === true,
      reviewInstructions: String(input.reviewInstructions || '').trim().slice(0, 2000),
      knowledgeIds: cleanTechniqueIds(input.knowledgeIds, 16),
      excludedKnowledgeIds: cleanTechniqueIds(input.excludedKnowledgeIds, 100),
      overrideExceptionIds: cleanTechniqueIds(input.overrideExceptionIds, 100),
      ...(normalizeModelOverride(input.modelOverride ?? input.override) ? { modelOverride: normalizeModelOverride(input.modelOverride ?? input.override) } : {}),
      references: normalizeReferenceRequests(input.references, { wholeItems: true }),
    }
    const now = nowIso()
    const batchId = `batch_${Date.now().toString(36)}_${randomShortId(3)}`
    const chapters = {}
    for (const id of ids) {
      const meta = opened.chapters.find(item => item.id === id)
      let read
      try { read = await store.readChapterText(workId, id) } catch { read = null }
      const complete = isCompleteRead(read)
      const entry = emptyChapter(meta)
      entry.reviewStatus = settings.autoReview && !complete ? 'pending' : 'not-needed'
      entry.initialComplete = complete
      if (complete) {
        entry.writeStatus = 'done'
        entry.versionId = versionKeyOf(read)
        entry.finalVersionId = versionKeyOf(read)
      }
      chapters[id] = entry
    }
    const batch = {
      schemaVersion: 1,
      batchId, workId,
      createdAt: now, updatedAt: now, startedAt: null, finishedAt: null,
      status: 'queued',
      range: {
        chapterIds: ids, startChapterId: ids[0], endChapterId: ids[ids.length - 1],
        approvalIds, constraints,
        approvalSnapshots: approvalIds.map(id => {
          const item = approvals.find(entry => entry.id === id)
          return { approvalId: id, chapterIds: item.chapterIds, constraints: item.constraints || '', note: item.note || '', approvedAt: item.approvedAt || null }
        }),
      },
      settings,
      cursor: null, pauseReason: null, error: null,
      chapters,
      workingMemory: { updatedAt: null, chapters: {} },
      acceptedAt: null, acceptedBy: null, acceptance: null,
      events: [{ at: now, type: 'created', message: `作者确认的批量范围：${ids[0]}–${ids[ids.length - 1]}（共 ${ids.length} 章）` }],
    }
    await persist(batch)
    launch(batch)
    return await state(workId, batchId, input)
  }

  function markDownstreamWorking(batch, order, chapterId) {
    for (const [id, record] of Object.entries(batch.workingMemory.chapters || {})) {
      if (!record || id === chapterId) continue
      if ((Number(record.order) || 0) <= (Number(order) || 0)) continue
      record.needsRecheck = true
      record.staleReason = `前章 ${chapterId} 已改动或重新生成，后续章节的承接可能受影响；正文未删除，可复核/局部修改。`
    }
  }

  function launch(batch) {
    const controller = new AbortController()
    const entry = { batchId: batch.batchId, controller, pauseRequested: false, endRequested: false, done: null }
    activeByWork.set(batch.workId, entry)
    entry.done = execute(batch, entry).catch(async error => {
      try {
        const fresh = await readBatch(batch.workId, batch.batchId)
        fresh.status = 'awaiting-choice'
        fresh.error = { ...errorInfo(error instanceof WorkshopError ? error : new WorkshopError('batch-runner-error', errorText(error))), step: fresh.cursor?.step || 'unknown', chapterId: fresh.cursor?.chapterId || null }
        fresh.pauseReason = { kind: 'error', chapterId: fresh.cursor?.chapterId || null, step: fresh.cursor?.step || 'unknown', message: fresh.error.message }
        await persist(fresh)
      } catch {}
    }).finally(() => {
      if (activeByWork.get(batch.workId) === entry) activeByWork.delete(batch.workId)
    })
    return entry.done
  }

  async function finish(batch, status, pauseReason = null, error = null) {
    batch.status = status
    batch.pauseReason = pauseReason
    batch.error = error
    if (status === 'done' || status === 'cancelled') batch.finishedAt = nowIso()
    else if (status === 'running') batch.finishedAt = null
    if (status === 'done' || status === 'cancelled') expireTaskReferences(batch)
    await persist(batch)
  }

  async function execute(batch, entry) {
    const workId = batch.workId
    let guard = 0
    try {
      batch.status = 'running'
      batch.startedAt = batch.startedAt || nowIso()
      batch.finishedAt = null
      batch.error = null
      batch.pauseReason = null
      await persist(batch)
      for (const chapterId of batch.range.chapterIds) {
        guard += 1
        if (guard > 200) throw new WorkshopError('batch-loop-guard', '批次处理步数过多，已停止以避免无限循环。')
        const chapter = batch.chapters[chapterId]
        if (!chapter) continue
        if (entry.endRequested) { await finish(batch, 'cancelled'); return }
        if (entry.pauseRequested) { await finish(batch, 'paused', { kind: 'author', chapterId: batch.cursor?.chapterId || chapterId, step: batch.cursor?.step || '', message: '作者暂停了连续生成。' }); return }
        const working = batch.workingMemory.chapters[chapterId]
        if (chapter.status === 'done' || chapter.status === 'skipped') {
          if (!(working?.needsRecheck && chapter.memoryStatus === 'done')) continue
          chapter.memoryStatus = 'pending'
          chapter.status = 'pending'
          delete batch.workingMemory.chapters[chapterId]
          await persist(batch)
        }
        let opened = await store.getWork(workId)
        let meta = opened.chapters.find(item => item.id === chapterId)
        if (!meta) {
          chapter.status = 'skipped'; chapter.writeStatus = 'skipped'; chapter.memoryStatus = 'skipped'
          chapter.note = '章节已不存在，已跳过。'
          await persist(batch)
          continue
        }
        for (let inner = 0; inner < 10; inner += 1) {
          guard += 1
          if (guard > 400) throw new WorkshopError('batch-loop-guard', '批次处理步数过多，已停止以避免无限循环。')
          if (entry.endRequested) { await finish(batch, 'cancelled'); return }
          if (entry.pauseRequested) { await finish(batch, 'paused', { kind: 'author', chapterId, step: batch.cursor?.step || '', message: '作者暂停了连续生成。' }); return }
          const currentOpened = await store.getWork(workId)
          meta = currentOpened.chapters.find(item => item.id === chapterId) || meta
          const read = await store.readChapterText(workId, chapterId)
          let effective = versionKeyOf(read)

          // Author changed the effective version of this chapter while the
          // batch was paused or afterwards: follow the new selection instead
          // of blindly keeping old review/memory results.
          if (chapter.writeStatus === 'done' && chapter.finalVersionId && effective && effective !== chapter.finalVersionId) {
            const previousFinal = chapter.finalVersionId
            chapter.versionId = effective
            chapter.finalVersionId = effective
            chapter.memoryStatus = 'pending'
            if (batch.settings.autoReview) chapter.reviewStatus = 'pending'
            delete batch.workingMemory.chapters[chapterId]
            markDownstreamWorking(batch, meta.order, chapterId)
            addEvent(batch, 'author-version-changed', { chapterId, message: `检测到作者选中的正文版本改为 ${effective}（原 ${previousFinal}）；将按新版本重新审稿/记忆，不重写已完成正文。` })
            await persist(batch)
            continue
          }

          if (chapter.writeStatus !== 'done' && chapter.writeStatus !== 'skipped') {
            if (isCompleteRead(read) && effective) {
              chapter.writeStatus = 'done'
              chapter.versionId = effective
              chapter.finalVersionId = effective
              chapter.status = 'pending'
              chapter.error = null
              if (chapter.initialComplete) chapter.reviewStatus = 'not-needed'
              chapter.updatedAt = nowIso()
              addEvent(batch, 'adopt-existing', { chapterId, message: `采用已有完整正文 ${effective}，不重复生成。` })
              await persist(batch)
              continue
            }
            const stopped = await writeStep(batch, entry, chapter, meta, chapterId)
            if (stopped) return
            continue
          }

          if (batch.settings.autoReview && !['done', 'not-needed', 'skipped'].includes(chapter.reviewStatus)) {
            const stopped = await reviewStep(batch, entry, chapter, meta, chapterId)
            if (stopped) return
            continue
          }

          if (!['done', 'skipped'].includes(chapter.memoryStatus)) {
            const stopped = await memoryStep(batch, entry, chapter, meta, chapterId, currentOpened, read)
            if (stopped) return
            continue
          }

          chapter.status = chapter.writeStatus === 'skipped' || chapter.writeStatus === 'pending' ? 'skipped' : 'done'
          chapter.updatedAt = nowIso()
          await persist(batch)
          break
        }
      }
      if (entry.endRequested) { await finish(batch, 'cancelled'); return }
      if (entry.pauseRequested) { await finish(batch, 'paused', { kind: 'author', chapterId: batch.cursor?.chapterId || null, step: batch.cursor?.step || '', message: '作者暂停了连续生成。' }); return }
      batch.cursor = null
      await finish(batch, 'done')
    } catch (error) {
      if (entry.endRequested) { await finish(batch, 'cancelled'); return }
      if (entry.pauseRequested || entry.controller.signal.aborted) {
        await finish(batch, 'paused', { kind: 'author', chapterId: batch.cursor?.chapterId || null, step: batch.cursor?.step || '', message: '作者暂停了连续生成；已生成章节与残稿均已保留。' })
        return
      }
      const info = errorInfo(error instanceof WorkshopError ? error : new WorkshopError('batch-runner-error', errorText(error)))
      await finish(batch, 'awaiting-choice', { kind: 'error', chapterId: batch.cursor?.chapterId || null, step: batch.cursor?.step || 'unknown', message: info.message }, { ...info, chapterId: batch.cursor?.chapterId || null, step: batch.cursor?.step || 'unknown' })
    }
  }

  function stoppedByAuthor(entry) {
    return entry.endRequested || entry.pauseRequested || entry.controller.signal.aborted
  }

  async function stopForAuthor(batch, entry, chapter, step) {
    if (chapter) {
      if (step === 'write') chapter.writeStatus = 'pending'
      else if (step === 'review') chapter.reviewStatus = 'pending'
      else if (step === 'memory') chapter.memoryStatus = 'pending'
      if (chapter.status !== 'done' && chapter.status !== 'skipped') chapter.status = 'pending'
      chapter.updatedAt = nowIso()
    }
    if (entry.endRequested) {
      addEvent(batch, 'ended', { chapterId: chapter?.chapterId, message: '作者结束了本批次；已生成章节与残稿保留。' })
      await finish(batch, 'cancelled')
    } else {
      addEvent(batch, 'paused', { chapterId: chapter?.chapterId, step, message: `作者暂停在 ${chapter?.chapterId || ''} 的 ${step} 步骤；已生成内容保留，恢复时不会重写已完成章节。` })
      await finish(batch, 'paused', { kind: 'author', chapterId: chapter?.chapterId || null, step, message: '作者暂停了连续生成；恢复时继续当前步骤，已完成章节不会重写。' })
    }
  }

  function failStep(batch, chapter, step, error, extra = {}) {
    const info = errorInfo(error instanceof WorkshopError ? error : new WorkshopError(`${step}-failed`, errorText(error)))
    const wrapped = {
      step, code: info.code, message: info.message,
      ...(info.details && Object.keys(info.details).length ? { details: info.details } : {}),
      ...extra,
      chapterId: chapter.chapterId,
      at: nowIso(),
    }
    chapter.status = 'failed'
    chapter.error = wrapped
    chapter.updatedAt = nowIso()
    if (step === 'write') chapter.writeStatus = 'failed'
    else if (step === 'review') chapter.reviewStatus = 'failed'
    else if (step === 'memory') chapter.memoryStatus = 'failed'
    batch.error = wrapped
    batch.pauseReason = { kind: 'error', chapterId: chapter.chapterId, step, message: `${stepLabel(step)}失败：${info.message}。正文已保留；请重试当前步骤、重试本章、编辑残稿、明确跳过或结束批次。` }
    addEvent(batch, 'failed', { chapterId: chapter.chapterId, step, message: info.message })
    return finish(batch, 'awaiting-choice', batch.pauseReason, wrapped)
  }

  function stepLabel(step) {
    return step === 'write' ? '正文生成' : step === 'review' ? '审稿修订' : step === 'memory' ? '记忆维护' : step
  }

  async function writeStep(batch, entry, chapter, meta, chapterId) {
    chapter.status = 'writing'
    batch.cursor = { chapterId, step: 'write' }
    chapter.error = null
    chapter.updatedAt = nowIso()
    addEvent(batch, 'write-start', { chapterId, message: `开始生成 ${chapter.title || chapterId}（约 ${batch.settings.targetChars} 字）` })
    await persist(batch)
    let started
    try {
      started = await runner.start({
        workId: batch.workId, chapterId, mode: 'chapter',
        targetChars: batch.settings.targetChars,
        instruction: batch.settings.instruction,
        batchId: batch.batchId,
        knowledgeIds: batch.settings.knowledgeIds || [],
        excludedKnowledgeIds: batch.settings.excludedKnowledgeIds || [],
        overrideExceptionIds: batch.settings.overrideExceptionIds || [],
        ...(batch.settings.modelOverride ? { modelOverride: batch.settings.modelOverride } : {}),
        references: batch.settings.references || [],
      })
    } catch (error) {
      if (stoppedByAuthor(entry)) { await stopForAuthor(batch, entry, chapter, 'write'); return true }
      await failStep(batch, chapter, 'write', error)
      return true
    }
    chapter.jobId = started.jobId
    await persist(batch)
    const final = await runner.wait(started.jobId, entry.controller.signal)
    if (stoppedByAuthor(entry)) {
      if (final?.versionId) chapter.partialVersionId = final.versionId
      await stopForAuthor(batch, entry, chapter, 'write')
      return true
    }
    if (final && final.status === 'done' && final.versionId) {
      chapter.writeStatus = 'done'
      chapter.versionId = final.versionId
      chapter.finalVersionId = final.versionId
      chapter.partialVersionId = null
      chapter.status = 'pending'
      chapter.error = null
      chapter.context = compactContext(final.context) || chapter.context
      chapter.updatedAt = nowIso()
      addEvent(batch, 'write-done', { chapterId, versionId: final.versionId, message: `已保存为 ${final.versionId}（${final.chars || 0} 字）；旧稿保留。` })
      await persist(batch)
      return false
    }
    const error = new WorkshopError(final?.error?.code || 'generation-failed', final?.error?.message || '正文生成失败，没有返回可用的完整正文。', final?.error?.details || {})
    await failStep(batch, chapter, 'write', error, {
      ...(final?.versionId ? { partialVersionId: final.versionId, messageSuffix: '已输出内容已保存为不完整候选，仍可在正文创作页阅读/编辑。' } : {}),
    })
    return true
  }

  async function reviewStep(batch, entry, chapter, meta, chapterId) {
    chapter.status = 'reviewing'
    batch.cursor = { chapterId, step: 'review' }
    chapter.updatedAt = nowIso()
    addEvent(batch, 'review-start', { chapterId, message: '按批次设置进行可选审稿/修订。' })
    await persist(batch)
    try {
    const result = await reviewChapter({ store, models, blueprint, reviewEvidence }, batch.workId, chapterId, {
        versionId: chapter.finalVersionId || undefined,
        revise: true,
        instructions: batch.settings.reviewInstructions,
        signal: entry.controller.signal,
        ...(batch.settings.modelOverride ? { modelOverride: batch.settings.modelOverride } : {}),
      })
      if (stoppedByAuthor(entry)) { await stopForAuthor(batch, entry, chapter, 'review'); return true }
      chapter.reviewStatus = 'done'
      chapter.review = {
        verdict: result.verdict, issues: result.issues, revised: result.revised,
        originalVersionId: result.originalVersionId, savedVersionId: result.savedVersionId,
        reviewScope: result.reviewScope, changedOrdinals: result.changedOrdinals || [],
        route: result.route, usage: result.usage,
        ...(result.revisedRejected ? { revisedRejected: result.revisedRejected } : {}),
      }
      if (result.savedVersionId) {
        chapter.versionId = result.savedVersionId
        chapter.finalVersionId = result.savedVersionId
        chapter.memoryStatus = 'pending'
        delete batch.workingMemory.chapters[chapterId]
        addEvent(batch, 'review-revised', { chapterId, versionId: result.savedVersionId, message: `审稿修订已保存为新版本 ${result.savedVersionId}；审稿前的版本保留。` })
      } else {
        addEvent(batch, 'review-done', { chapterId, message: result.revisedRejected ? `审稿完成但修订稿未采用：${result.revisedRejected}` : '审稿完成，未保存修订版本（无需修改或未返回可用修订稿）。' })
      }
      chapter.status = 'pending'
      chapter.error = null
      chapter.updatedAt = nowIso()
      await persist(batch)
      return false
    } catch (error) {
      if (stoppedByAuthor(entry)) { await stopForAuthor(batch, entry, chapter, 'review'); return true }
      await failStep(batch, chapter, 'review', error)
      return true
    }
  }

  async function memoryStep(batch, entry, chapter, meta, chapterId, opened = null, preRead = null) {
    chapter.status = 'remembering'
    batch.cursor = { chapterId, step: 'memory' }
    chapter.updatedAt = nowIso()
    addEvent(batch, 'memory-start', { chapterId, message: '维护本批次工作记忆（未验收，不改正式记忆）。' })
    await persist(batch)
    try {
      const read = preRead || await store.readChapterText(batch.workId, chapterId)
      const effective = versionKeyOf(read)
      if (!isCompleteRead(read) || !effective) throw new WorkshopError('memory-empty-text', '章节没有完整正文，无法维护记忆。')
      if (chapter.finalVersionId && effective !== chapter.finalVersionId) {
        // Selection changed after review but before memory; reset and let the
        // inner loop re-evaluate instead of extracting the wrong version.
        chapter.memoryStatus = 'pending'
        chapter.reviewStatus = batch.settings.autoReview ? 'pending' : chapter.reviewStatus
        chapter.status = 'pending'
        chapter.finalVersionId = effective
        chapter.versionId = effective
        await persist(batch)
        return false
      }
      chapter.finalVersionId = effective
      const body = normalizeText(read.text || '')
      const workOpened = opened || await store.getWork(batch.workId)
      const formalDoc = await memory.readMemory(batch.workId)
      const formal = formalDoc.chapters[chapterId]
      let record = null
      let source = 'extracted'
      if (formal && formal.status === 'done' && formal.versionId === effective && formal.textHash === memory.hashText(body)) {
        record = {
          ...formal,
          chapterId, title: meta.title, order: meta.order,
          needsRecheck: false, staleReason: '',
        }
        source = 'formal-copy'
      }
      if (!record) {
        record = await memory.rememberInBatch({
          workId: batch.workId, batchId: batch.batchId, chapterId,
          chapterTitle: meta.title, order: meta.order,
          text: body, versionId: effective,
          versionKind: read.version?.kind || read.source || '',
          priorRecords: await memory.priorRecordsFor(batch.workId, chapterId, {
            batchId: batch.batchId, opened: workOpened, memoryDoc: formalDoc, batchDoc: batch,
          }),
          opened: workOpened,
        })
      }
      if (stoppedByAuthor(entry)) { await stopForAuthor(batch, entry, chapter, 'memory'); return true }
      record.title = meta.title
      record.order = meta.order
      batch.workingMemory.chapters[chapterId] = record
      batch.workingMemory.updatedAt = nowIso()
      chapter.memoryStatus = 'done'
      chapter.status = 'pending'
      chapter.error = null
      chapter.memorySource = source
      chapter.updatedAt = nowIso()
      addEvent(batch, 'memory-done', { chapterId, message: source === 'formal-copy' ? '沿用与当前版本一致的正式记忆并纳入本批工作记忆。' : `已写入本批工作记忆（${record.summary.slice(0, 40)}…）。` })
      await persist(batch)
      return false
    } catch (error) {
      if (stoppedByAuthor(entry)) { await stopForAuthor(batch, entry, chapter, 'memory'); return true }
      await failStep(batch, chapter, 'memory', error)
      return true
    }
  }

  async function requireBatch(workId, batchId) {
    const batch = batchId ? await readBatch(workId, batchId) : await latestBatch(workId)
    if (!batch) throw new WorkshopError('batch-not-found', '这部作品还没有批量创作记录。')
    return batch
  }

  async function waitActive(workId) {
    const entry = activeByWork.get(workId)
    if (entry) await entry.done
  }

  async function pause(workId, batchId) {
    const batch = await requireBatch(workId, batchId)
    const entry = activeByWork.get(workId)
    if (entry && entry.batchId === batch.batchId) {
      entry.pauseRequested = true
      entry.controller.abort()
      await entry.done
    } else {
      const fresh = await readBatch(workId, batch.batchId)
      if (fresh.status === 'running' || fresh.status === 'queued') {
        await finish(fresh, 'paused', { kind: 'author', chapterId: fresh.cursor?.chapterId || null, step: fresh.cursor?.step || '', message: '作者暂停了连续生成。' })
      }
    }
    return await state(workId, batch.batchId)
  }

  async function end(workId, batchId) {
    const batch = await requireBatch(workId, batchId)
    const entry = activeByWork.get(workId)
    if (entry && entry.batchId === batch.batchId) {
      entry.endRequested = true
      entry.controller.abort()
      await entry.done
    } else {
      const fresh = await readBatch(workId, batch.batchId)
      if (!['accepted'].includes(fresh.status)) {
        fresh.status = 'cancelled'
        fresh.finishedAt = nowIso()
        fresh.pauseReason = null
        fresh.cursor = null
        expireTaskReferences(fresh)
        addEvent(fresh, 'ended', { message: '作者结束了本批次；已生成章节与残稿保留。' })
        await persist(fresh)
      }
    }
    return await state(workId, batch.batchId)
  }

  async function resume(workId, batchId) {
    const batch = await requireBatch(workId, batchId)
    if (activeByWork.has(workId)) throw new WorkshopError('work-busy', `已有批次正在运行（${activeByWork.get(workId).batchId}）。`)
    if (batch.status === 'accepted') throw new WorkshopError('batch-accepted', '这个批次已被作者验收，不需要恢复生成；如需重写某章请用单章生成或开始新批次。')
    if (batch.status === 'running' || batch.status === 'queued') return await state(workId, batch.batchId)
    if (batch.status === 'awaiting-choice') {
      throw new WorkshopError('batch-awaiting-choice', '批次停在失败的步骤，等待作者选择：重试当前步骤、重试当前章、编辑后继续、跳过或结束。')
    }
    batch.status = 'queued'
    batch.pauseReason = null
    batch.error = null
    batch.finishedAt = null
    addEvent(batch, 'resumed', { message: '作者恢复连续生成；已完成章节不会重写。' })
    await persist(batch)
    launch(batch)
    return await state(workId, batch.batchId)
  }

  async function retry(workId, batchId, input = {}) {
    const batch = await requireBatch(workId, batchId)
    if (activeByWork.has(workId)) throw new WorkshopError('work-busy', '批次正在运行，请先暂停。')
    if (batch.status === 'accepted') throw new WorkshopError('batch-accepted', '批次已验收，不能重试旧步骤；请重新生成指定章。')
    const chapterId = input.chapterId && batch.chapters[input.chapterId] ? input.chapterId : (batch.cursor?.chapterId || batch.error?.chapterId)
    const chapter = chapterId ? batch.chapters[chapterId] : null
    if (!chapter) throw new WorkshopError('invalid-input', '没有可重试的章节。请指定 chapterId。')
    const step = ['write', 'review', 'memory'].includes(input.step) ? input.step : (chapter.error?.step || batch.cursor?.step || 'write')
    chapter.note = ''
    chapter.error = null
    chapter.status = 'pending'
    if (step === 'write') {
      chapter.writeStatus = 'pending'
      chapter.reviewStatus = batch.settings.autoReview ? 'pending' : 'not-needed'
      chapter.memoryStatus = 'pending'
      delete batch.workingMemory.chapters[chapterId]
    } else if (step === 'review') {
      chapter.reviewStatus = 'pending'
      chapter.memoryStatus = 'pending'
      delete batch.workingMemory.chapters[chapterId]
    } else {
      chapter.memoryStatus = 'pending'
      delete batch.workingMemory.chapters[chapterId]
    }
    chapter.updatedAt = nowIso()
    batch.error = null
    batch.pauseReason = null
    batch.cursor = { chapterId, step }
    batch.status = 'queued'
    batch.finishedAt = null
    addEvent(batch, 'retry', { chapterId, step, message: `作者选择重试 ${chapterId} 的${stepLabel(step)}步骤。` })
    await persist(batch)
    launch(batch)
    return await state(workId, batch.batchId)
  }

  async function skipStep(workId, batchId, input = {}, mode = 'skip-step') {
    const batch = await requireBatch(workId, batchId)
    if (activeByWork.has(workId)) throw new WorkshopError('work-busy', '批次正在运行，请先暂停。')
    if (batch.status === 'accepted') throw new WorkshopError('batch-accepted', '批次已验收，不能跳过步骤。')
    const chapterId = input.chapterId && batch.chapters[input.chapterId] ? input.chapterId : (batch.cursor?.chapterId || batch.error?.chapterId)
    const chapter = chapterId ? batch.chapters[chapterId] : null
    if (!chapter) throw new WorkshopError('invalid-input', '没有可跳过的章节。请指定 chapterId。')
    const step = ['write', 'review', 'memory'].includes(input.step) ? input.step : (chapter.error?.step || batch.cursor?.step || 'write')
    let nextPending = false
    if (mode === 'skip-chapter' || step === 'write') {
      // Continue after a failed write only if the author has since saved or
      // selected a COMPLETE version (for example by editing the残稿).
      const read = await store.readChapterText(workId, chapterId)
      if (mode === 'continue' && step === 'write' && isCompleteRead(read) && versionKeyOf(read)) {
        chapter.writeStatus = 'done'
        chapter.versionId = versionKeyOf(read)
        chapter.finalVersionId = versionKeyOf(read)
        chapter.reviewStatus = batch.settings.autoReview && !chapter.initialComplete ? 'pending' : chapter.reviewStatus
        chapter.memoryStatus = 'pending'
        chapter.note = `作者选择继续：采用当前选中的完整稿 ${versionKeyOf(read)}。`
        addEvent(batch, 'continue', { chapterId, step, message: `作者编辑/选择完整稿 ${versionKeyOf(read)} 后选择继续 ${chapterId}。` })
        nextPending = true
      } else {
        if (mode === 'continue') {
          throw new WorkshopError('no-complete-version', `${chapterId} 当前仍没有完整正文（只有残稿或空白）。请重试生成、先在正文区编辑并保存完整新版本，或明确跳过本章。`)
        }
        chapter.writeStatus = 'skipped'
        chapter.reviewStatus = 'skipped'
        chapter.memoryStatus = 'skipped'
        chapter.status = 'skipped'
        chapter.note = input.note || '作者明确跳过本章。'
        delete batch.workingMemory.chapters[chapterId]
        addEvent(batch, 'skipped', { chapterId, message: chapter.note })
      }
    } else {
      if (step === 'review') chapter.reviewStatus = 'skipped'
      if (step === 'memory') chapter.memoryStatus = 'skipped'
      chapter.status = 'pending'
      chapter.note = input.note || `作者明确跳过 ${stepLabel(step)}步骤，保留正文。`
      addEvent(batch, 'skipped-step', { chapterId, step, message: chapter.note })
      nextPending = true
    }
    chapter.error = null
    chapter.updatedAt = nowIso()
    batch.error = null
    batch.pauseReason = null
    batch.status = 'queued'
    batch.finishedAt = null
    await persist(batch)
    if (nextPending) launch(batch)
    else {
      // Continue from the next chapter if this chapter was fully skipped.
      launch(batch)
    }
    return await state(workId, batch.batchId)
  }

  async function regenerate(workId, batchId, input = {}) {
    const batch = await requireBatch(workId, batchId)
    if (activeByWork.has(workId)) throw new WorkshopError('work-busy', '批次正在运行，请先暂停。')
    if (batch.status === 'accepted') throw new WorkshopError('batch-accepted', '批次已验收；请用单章 nw_generate_candidate 重新生成指定章，正式记忆会按作者选中的新版本更新。')
    const chapterId = input.chapterId && batch.chapters[input.chapterId] ? input.chapterId : null
    if (!chapterId) throw new WorkshopError('invalid-input', 'regenerate 需要指定批次范围内的 chapterId。')
    const chapter = batch.chapters[chapterId]
    const order = chapter.order || 0
    chapter.writeStatus = 'pending'
    chapter.reviewStatus = batch.settings.autoReview ? 'pending' : 'not-needed'
    chapter.memoryStatus = 'pending'
    chapter.status = 'pending'
    chapter.error = null
    chapter.note = '作者指定重新生成本章；旧版本保留。'
    chapter.initialComplete = false
    chapter.versionId = null
    chapter.finalVersionId = null
    delete batch.workingMemory.chapters[chapterId]
    markDownstreamWorking(batch, order, chapterId)
    batch.error = null
    batch.pauseReason = null
    batch.cursor = { chapterId, step: 'write' }
    batch.status = 'queued'
    batch.finishedAt = null
    addEvent(batch, 'regenerate', { chapterId, message: `作者指定重新生成 ${chapterId}；旧版本保留，后续章节的记忆待复核，正文不删除。` })
    await persist(batch)
    launch(batch)
    return await state(workId, batch.batchId)
  }

  async function accept(workId, batchId, input = {}) {
    const batch = await requireBatch(workId, batchId)
    if (activeByWork.has(workId)) throw new WorkshopError('work-busy', '批次正在运行，请先暂停或等待完成后再验收。')
    if (batch.status === 'accepted') return await state(workId, batch.batchId)
    const results = []
    const reminders = []
    let copied = 0, extracted = 0, failed = 0, current = 0
    for (const chapterId of batch.range.chapterIds) {
      const chapter = batch.chapters[chapterId]
      if (chapter?.status === 'skipped') { results.push({ chapterId, memory: 'skipped' }); continue }
      let read
      try { read = await store.readChapterText(workId, chapterId) } catch { read = null }
      if (!isCompleteRead(read) || !versionKeyOf(read)) { results.push({ chapterId, memory: 'no-complete-version' }); continue }
      const effective = versionKeyOf(read)
      const working = batch.workingMemory.chapters[chapterId]
      let outcome
      if (working && working.status === 'done') {
        outcome = await memory.promoteWorkingRecord({ workId, chapterId, record: working, read })
      } else outcome = { status: 'mismatch' }
      if (outcome.status === 'copied') {
        copied += 1
        results.push({ chapterId, memory: 'copied', versionId: effective, downstreamMarked: outcome.downstreamMarked || 0 })
      } else if (outcome.status === 'empty') {
        results.push({ chapterId, memory: 'empty' })
      } else {
        const formal = await memory.maintainAfterSave({ workId, chapterId, versionId: effective, read })
        if (formal.status === 'done') { extracted += 1; results.push({ chapterId, memory: 'extracted', versionId: formal.record?.versionId || effective }) }
        else if (formal.status === 'current' || formal.status === 'current-author-edited') { current += 1; results.push({ chapterId, memory: 'current', versionId: formal.record?.versionId || effective }) }
        else if (formal.status === 'failed') { failed += 1; results.push({ chapterId, memory: 'failed', error: formal.error }) }
        else results.push({ chapterId, memory: formal.status })
      }
    }
    try {
      const memoryState = await memory.getState(workId, {})
      reminders.push(...memoryState.reminders.slice(0, 20))
    } catch {}
    batch.status = 'accepted'
    batch.acceptedAt = nowIso()
    batch.acceptedBy = 'author'
    batch.acceptance = {
      note: String(input.note || '').slice(0, 2000),
      message: '作者最终验收本批次；正式记忆已按各章当前选中的正文版本更新（未验收工作记忆保留供追溯）。',
      copied, extracted, current, failed,
      chapters: results,
    }
    batch.pauseReason = null
    batch.error = null
    addEvent(batch, 'accepted', { message: `作者最终验收批次：正式记忆复制 ${copied} 章、更新 ${extracted} 章、已一致 ${current} 章${failed ? `、失败 ${failed} 章（待手动补充/重试）` : ''}。` })
    expireTaskReferences(batch)
    await persist(batch)
    return { ...(await state(workId, batch.batchId)), acceptanceResults: results, reminders }
  }

  async function recoverInterrupted() {
    let recovered = 0
    let works = []
    try { works = await readdir(store.worksDir, { withFileTypes: true }) } catch { works = [] }
    if (works.length === 0 && typeof store.listWorks === 'function') {
      try { works = (await store.listWorks()).map(item => ({ name: item.id, isDirectory: () => true })) } catch {}
    }
    for (const entry of works) {
      if (!entry?.isDirectory || !entry.isDirectory() || typeof entry.name !== 'string') continue
      let files = []
      try { files = await readdir(batchesDir(entry.name)) } catch { continue }
      for (const file of files.filter(name => name.endsWith('.json'))) {
        const batch = await readJson(join(batchesDir(entry.name), file), null)
        if (!batch || !['running', 'queued'].includes(batch.status)) continue
        batch.status = 'paused'
        batch.pauseReason = {
          kind: 'restart', chapterId: batch.cursor?.chapterId || null, step: batch.cursor?.step || '',
          message: '插件重启/重载中断了本次连续生成。已保存正文与已完成章节都在；恢复将从当前章的当前步骤继续。',
        }
        batch.error = null
        batch.updatedAt = nowIso()
        const chapter = batch.cursor?.chapterId ? batch.chapters?.[batch.cursor.chapterId] : null
        if (chapter && ['writing', 'reviewing', 'remembering'].includes(chapter.status)) {
          chapter.status = 'pending'
          if (batch.cursor.step === 'write') chapter.writeStatus = 'pending'
          else if (batch.cursor.step === 'review') chapter.reviewStatus = 'pending'
          else if (batch.cursor.step === 'memory') chapter.memoryStatus = 'pending'
          chapter.updatedAt = nowIso()
        }
        batch.events = Array.isArray(batch.events) ? batch.events : []
        batch.events.push({ at: nowIso(), type: 'restart-paused', message: '检测到未完成批次，已置为暂停，等待作者恢复。' })
        await writeJsonAtomic(join(batchesDir(entry.name), file), batch)
        recovered += 1
      }
    }
    return recovered
  }

  function dispose() {
    for (const entry of activeByWork.values()) {
      try { entry.endRequested = true; entry.controller.abort() } catch {}
    }
  }

  async function wait(workId, batchId) {
    const entry = activeByWork.get(workId)
    if (entry && (!batchId || entry.batchId === batchId)) await entry.done
    return await state(workId, batchId)
  }

  async function review(workId, chapterId, input = {}) {
    const result = await reviewChapter({ store, models, blueprint, reviewEvidence }, workId, chapterId, {
      revise: resolveReviewAction(input) === 'revise',
      instructions: String(input.instructions || '').slice(0, 2000),
      versionId: input.versionId || undefined,
      targetParagraphs: Array.isArray(input.targetParagraphs) ? input.targetParagraphs : [],
      preserveQuotes: Array.isArray(input.preserveQuotes) ? input.preserveQuotes : [],
      ...(input.modelOverride ? { modelOverride: input.modelOverride } : {}),
    })
    let memoryUpdate = null
    if (result.savedVersionId) {
      memoryUpdate = await memory.maintainAfterSave({ workId, chapterId, versionId: result.savedVersionId, kind: 'reviewed' })
    }
    return { review: result, memoryUpdate, ...(await memory.getState(workId, { chapterId })) }
  }

  return {
    create,
    start: create,
    state,
    getState: state,
    listBatches,
    latestBatch,
    readBatch,
    pause,
    resume,
    retry,
    skipStep,
    skipChapter: (workId, batchId, input = {}) => skipStep(workId, batchId, input, 'skip-chapter'),
    continueAfterFailure: (workId, batchId, input = {}) => skipStep(workId, batchId, input, 'continue'),
    end,
    regenerate,
    accept,
    review,
    wait,
    recoverInterrupted,
    dispose,
  }
}

export { isCompleteRead, outlineHasContent }
