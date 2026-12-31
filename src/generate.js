import { streamOptions, createStreamReader } from './llm-stream.js'
import { WorkshopError, errorInfo, errorText } from './errors.js'
import { normalizeReferenceRequests } from './notes.js'
import { normalizeModelOverride } from './models.js'
import { clampInteger, cleanTechniqueIds, normalizeText, nowIso, randomShortId } from './util.js'
import { SYSTEM_PROMPT, buildWritingPrompt, writingTaskInput } from './writing-prompt.js'

export { SYSTEM_PROMPT, buildWritingPrompt, renderWritingContextBlock, writingTaskInput } from './writing-prompt.js'

const USAGE_FIELDS = ['inputTokens', 'outputTokens', 'totalTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens']

function serializeJob(job) {
  return JSON.parse(JSON.stringify(job))
}

function expireReferenceInput(job) {
  if (job?.request && Object.prototype.hasOwnProperty.call(job.request, 'references')) delete job.request.references
}

function baseFromRead(read, text) {
  const source = read?.source === 'version' || read?.source === 'original'
    ? read.source
    : (read?.versionId || read?.version?.id ? 'version' : (read?.source === 'empty' || !String(text || '').trim() ? 'empty' : (read?.source || 'empty')))
  const versionId = source === 'version' ? (read?.versionId || read?.version?.id || null) : null
  const versionKey = source === 'version' && versionId
    ? `version:${versionId}`
    : source === 'original' ? 'original' : 'empty'
  return {
    source,
    versionId,
    versionKey,
    chars: String(text || '').length,
    complete: source === 'version' ? read?.version?.complete !== false : true,
  }
}

function trialVersionId(chapter, trialId) {
  if (!trialId) return null
  const versions = Array.isArray(chapter?.versions) ? chapter.versions : []
  for (let index = versions.length - 1; index >= 0; index -= 1) {
    const version = versions[index]
    if (version?.source === `confirmed-trial:${trialId}` && version.id) return version.id
  }
  return null
}

export function normalizeUsage(raw) {
  if (!raw || typeof raw !== 'object') return null
  const usage = {}
  let any = false
  for (const field of USAGE_FIELDS) {
    if (Number.isFinite(raw[field])) {
      usage[field] = raw[field]
      any = true
    }
  }
  return any ? usage : null
}

export function usageKnown(usage) {
  return Boolean(usage && Number.isFinite(usage.inputTokens) && Number.isFinite(usage.outputTokens))
}

export function aggregateUsage(list) {
  const usages = (Array.isArray(list) ? list : []).filter(item => item && typeof item === 'object')
  if (usages.length === 0) return null
  const out = {}
  let any = false
  for (const field of USAGE_FIELDS) {
    let sum = 0
    let seen = false
    let missing = false
    for (const usage of usages) {
      if (Number.isFinite(usage[field])) {
        sum += usage[field]
        seen = true
      } else {
        missing = true
      }
    }
    if (seen) {
      out[field] = sum
      any = true
      if (missing) out.partial = true
    }
  }
  return any ? out : null
}

function failureFields(errorOrFailure) {
  const source = errorOrFailure?.failure && typeof errorOrFailure.failure === 'object'
    ? errorOrFailure.failure
    : (errorOrFailure && typeof errorOrFailure === 'object' ? errorOrFailure : {})
  return source
}

function isAbortLike(errorOrFailure) {
  const failure = failureFields(errorOrFailure)
  const code = String(failure?.code ?? errorOrFailure?.code ?? errorOrFailure?.name ?? '').toUpperCase()
  const message = String(failure?.message ?? errorOrFailure?.message ?? '')
  return code.includes('ABORT') || errorOrFailure?.name === 'AbortError' || /aborted|aborterror/i.test(message)
}

function cancelledError() {
  return new WorkshopError('generation-cancelled', '已停止生成。此前已输出的内容会作为残稿保留。', { reason: 'author-cancel' })
}

function modelError(errorOrFailure) {
  if (errorOrFailure instanceof WorkshopError) return errorOrFailure
  if (isAbortLike(errorOrFailure)) return cancelledError()
  const failure = failureFields(errorOrFailure)
  const llmCode = String(failure?.code ?? errorOrFailure?.code ?? errorOrFailure?.name ?? 'LLM_ERROR')
  const status = Number.isFinite(failure?.status) ? failure.status : (Number.isFinite(errorOrFailure?.status) ? errorOrFailure.status : null)
  const message = String(failure?.message ?? errorOrFailure?.message ?? errorOrFailure ?? '模型调用失败。')
  const details = {
    llmCode,
    ...(status !== null ? { status } : {}),
    ...(Number.isFinite(failure?.providerRetryAfterMs) ? { providerRetryAfterMs: failure.providerRetryAfterMs } : {}),
  }
  return new WorkshopError('model-call-failed', message, details)
}

function attemptError(error) {
  const info = errorInfo(error)
  const details = error instanceof WorkshopError ? error.details : {}
  return {
    ...info,
    ...(details.llmCode ? { llmCode: details.llmCode } : {}),
    ...(Number.isFinite(details.status) ? { status: details.status } : {}),
  }
}

/**
 * Only provider/model availability-style failures are eligible for the single
 * configured fallback attempt, and only before any prose was received.
 */
export function isFallbackEligible(error) {
  if (!(error instanceof WorkshopError)) return false
  if ([
    'generation-cancelled', 'output-incomplete', 'empty-output',
    'incomplete-stream', 'save-failed', 'invalid-input',
  ].includes(error.code)) return false
  if (error.code !== 'model-call-failed') return false
  const raw = String(error.details?.llmCode ?? '').toUpperCase()
  if (!raw) return false
  if (/(MODEL|PROVIDER|ADAPTER|SERVICE|ENDPOINT).*(NOT.?FOUND|UNAVAIL|MISSING|UNSUPPORTED|DISABLED|UNKNOWN|NOT.?SUPPORTED)|(?:NO|UNKNOWN).*(ADAPTER|MODEL|PROVIDER)|UNSUPPORTED.*(MODEL|PROVIDER)|NOT.?FOUND.*(MODEL|PROVIDER)|QUOTA|RATE.?LIMIT|OVERLOAD|RESOURCE.?EXHAUSTED|SERVICE.?UNAVAILABLE|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN/i.test(raw)) {
    return true
  }
  const status = Number(error.details?.status)
  return [404, 408, 425, 429, 500, 502, 503, 504].includes(status)
}

// ---------- multi-draft candidates ----------

function paragraphEntries(text) {
  const lines = normalizeText(text).split('\n')
  const entries = []
  let offset = 0
  let ordinal = 0
  for (const line of lines) {
    const start = offset
    const end = start + line.length
    if (line.trim()) {
      ordinal += 1
      entries.push({ ordinal, start, end, text: line })
    }
    offset = end + 1
  }
  return entries
}

function normalizeCandidateScope(raw) {
  if (raw === undefined || raw === null) return { type: 'chapter' }
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new WorkshopError('invalid-input', 'scope 必须是对象。')
  const type = raw.type === undefined || raw.type === null || raw.type === '' ? 'chapter' : raw.type
  if (!['chapter', 'scene', 'dialogue'].includes(type)) {
    throw new WorkshopError('invalid-input', 'scope.type 只能是 chapter、scene 或 dialogue。')
  }
  const scope = { type }
  if (raw.start !== undefined && raw.start !== null) scope.start = raw.start
  if (raw.end !== undefined && raw.end !== null) scope.end = raw.end
  if (typeof raw.quote === 'string' && raw.quote.trim()) scope.quote = normalizeText(raw.quote)
  if (raw.targetParagraphs !== undefined && raw.targetParagraphs !== null) {
    if (!Array.isArray(raw.targetParagraphs)) throw new WorkshopError('invalid-input', 'targetParagraphs 必须是段落序号数组。')
    if (raw.targetParagraphs.length > 0) scope.targetParagraphs = raw.targetParagraphs.slice()
  }
  return scope
}

function scopeHasLocator(scope) {
  return scope.start !== undefined || scope.end !== undefined || scope.quote !== undefined || scope.targetParagraphs !== undefined
}

/**
 * Resolve an author selection against the bound base draft. Never guesses:
 * ambiguous/missing quotes, out-of-bounds paragraphs or mixed locators fail.
 * Character offsets are zero-based, half-open [start, end) in normalized text;
 * paragraph ordinals count non-empty lines from 1.
 */
function resolveCandidateSelection(baseText, scope) {
  const locators = []
  if (scope.start !== undefined || scope.end !== undefined) locators.push('offset')
  if (scope.quote !== undefined) locators.push('quote')
  if (scope.targetParagraphs !== undefined) locators.push('paragraphs')
  if (locators.length === 0) {
    if (scope.type !== 'chapter') {
      throw new WorkshopError('scope-locator-required', `scope.type=${scope.type} 的多稿改写需要明确选区（start/end、quote 或 targetParagraphs）；未指定选区时不会猜测改写范围。`)
    }
    return { type: 'chapter', mode: 'full', locator: null, ranges: [], selectedChars: 0, totalChars: baseText.length }
  }
  if (locators.length > 1) {
    throw new WorkshopError('scope-ambiguous-locator', '选区定位只能使用 start/end、quote 或 targetParagraphs 中的一种；同时给出多种定位时不会猜测。')
  }
  if (!baseText.trim()) throw new WorkshopError('empty-base-text', '当前底稿为空，无法定位选区。')
  const totalChars = baseText.length
  if (locators[0] === 'offset') {
    const { start, end } = scope
    if (!Number.isInteger(start) || !Number.isInteger(end)) {
      throw new WorkshopError('scope-invalid-range', '选区的 start/end 必须同时提供且为整数偏移。')
    }
    if (start < 0 || end > totalChars || end <= start) {
      throw new WorkshopError('scope-invalid-range', `选区偏移不合法（需 0 ≤ start < end ≤ ${totalChars}）。`)
    }
    return {
      type: scope.type, mode: 'single', locator: 'offset',
      ranges: [{ start, end }], selectedChars: end - start, totalChars,
    }
  }
  if (locators[0] === 'quote') {
    const quote = scope.quote
    const first = baseText.indexOf(quote)
    if (first < 0) throw new WorkshopError('scope-not-located', '选区引文未在绑定底稿中逐字找到；不会猜测改写位置。')
    if (baseText.indexOf(quote, first + 1) >= 0) {
      throw new WorkshopError('scope-ambiguous-quote', '选区引文在绑定底稿中出现多次，无法确定要改哪一处；请改用起止位置或段落范围。')
    }
    return {
      type: scope.type, mode: 'single', locator: 'quote', quote,
      ranges: [{ start: first, end: first + quote.length }], selectedChars: quote.length, totalChars,
    }
  }
  const entries = paragraphEntries(baseText)
  const ordinals = []
  for (const item of scope.targetParagraphs) {
    if (!Number.isInteger(item)) {
      throw new WorkshopError('scope-invalid-range', 'targetParagraphs 只能包含非空段落的整数序号（从 1 开始）。')
    }
    if (item < 1 || item > entries.length) {
      throw new WorkshopError('scope-not-located', `段落 ${item} 不存在（当前底稿共 ${entries.length} 个非空段落）；不会猜测改写范围。`)
    }
    if (!ordinals.includes(item)) ordinals.push(item)
  }
  ordinals.sort((left, right) => left - right)
  const ranges = []
  for (const ordinal of ordinals) {
    const entry = entries[ordinal - 1]
    const last = ranges[ranges.length - 1]
    if (last && entry.ordinal === last.paragraphEnd + 1) {
      last.end = entry.end
      last.paragraphEnd = entry.ordinal
    } else {
      ranges.push({ start: entry.start, end: entry.end, paragraphStart: entry.ordinal, paragraphEnd: entry.ordinal })
    }
  }
  return {
    type: scope.type, mode: ranges.length === 1 ? 'single' : 'multi', locator: 'paragraphs',
    ranges, targetParagraphs: ordinals, selectedChars: ranges.reduce((sum, range) => sum + (range.end - range.start), 0),
    totalChars,
  }
}

function candidateScopeSnapshot(selection, rawScope) {
  const snapshot = { type: selection.type, mode: selection.mode }
  if (selection.locator) snapshot.locator = selection.locator
  if (selection.quote) snapshot.quote = selection.quote
  if (selection.ranges?.length) snapshot.ranges = selection.ranges.map(range => ({ ...range }))
  if (selection.selectedChars) snapshot.selectedChars = selection.selectedChars
  if (selection.totalChars !== undefined) snapshot.totalChars = selection.totalChars
  if (selection.targetParagraphs) snapshot.targetParagraphs = selection.targetParagraphs.slice()
  if (rawScope.start !== undefined) snapshot.start = rawScope.start
  if (rawScope.end !== undefined) snapshot.end = rawScope.end
  return snapshot
}

function stripOuterNewlines(value) {
  return normalizeText(value ?? '').replace(/^\n+/, '').replace(/\n+$/, '')
}

function parseMarkedSelection(rawText, ranges) {
  const text = normalizeText(rawText ?? '')
  const labels = ranges.map(range => range.paragraphStart)
  const found = [...text.matchAll(/【段(\d+)】/g)].map(match => ({
    label: Number(match[1]), index: match.index, end: match.index + match[0].length,
  }))
  const expected = labels.map(label => `【段${label}】`).join('')
  if (found.length !== labels.length || found.some((item, i) => item.label !== labels[i])) {
    throw new WorkshopError('scope-replacement-unlocatable', `模型返回的选段标记与所选段落不一致（应依次为 ${expected}），无法可靠拼回；本次候选未保存。`)
  }
  if (text.slice(0, found[0].index).trim()) {
    throw new WorkshopError('scope-replacement-unlocatable', '模型在选段标记之前返回了额外正文，无法可靠拼回；本次候选未保存。')
  }
  const replacements = []
  for (let i = 0; i < found.length; i += 1) {
    const block = text.slice(found[i].end, i + 1 < found.length ? found[i + 1].index : text.length)
    const body = stripOuterNewlines(block)
    if (!body.trim()) {
      throw new WorkshopError('scope-replacement-unlocatable', `模型返回的【段${labels[i]}】没有改写正文，无法可靠拼回；本次候选未保存。`)
    }
    replacements.push(body)
  }
  return replacements
}

const CANDIDATE_REFERENCE_MAX_ITEMS = 12
const CANDIDATE_REFERENCE_MAX_CHARS = 6000
const CANDIDATE_REFERENCE_SECTIONS = Object.freeze({
  requirement: {
    title: '作者从讨论带回的本次要求（仅本次）',
    header: '以下内容由作者从讨论带回，仅用于本次候选生成。不会写入正式设定或长期记忆，也不覆盖作者本次写作补充要求；若与作者本次写作补充要求同时出现，以后者为准。',
  },
  reference: {
    title: '本次灵感/素材引用（仅本次任务，不是正式设定）',
    header: '以下内容为作者本次选入的灵感/素材引用，仅供本次候选生成参考，不是正式设定。不会写入正式设定或长期记忆，也不覆盖作者本次要求。',
  },
})

const CANDIDATE_SOURCE_TYPE_LABELS = Object.freeze({
  manual: '手记', selection: '选段', discussion: '讨论', external: '外部资料', note: '灵感便笺', import: '导入',
})

function candidateReferenceSourceLine(source, sourceWorkId) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return '未注明'
  const parts = [CANDIDATE_SOURCE_TYPE_LABELS[source.type] || source.type || '手记']
  if (source.label) parts.push(`出处：${source.label}`)
  if (source.workTitle) parts.push(`作品：${source.workTitle}`)
  else if (source.workId || sourceWorkId) parts.push(`作品 ID：${source.workId || sourceWorkId}`)
  if (source.chapterTitle) parts.push(`章节：${source.chapterTitle}`)
  if (source.url) parts.push(`链接：${source.url}`)
  return parts.filter(Boolean).join('；')
}

function formatCandidateReferenceItem(item, index) {
  const title = item.title || (item.kind === 'excerpt' ? '未命名摘录' : '未命名便笺')
  const kindLabel = item.kind === 'excerpt' ? '摘录' : '便笺'
  const typeLabel = item.materialType ? `${kindLabel}（${item.materialType}）` : kindLabel
  return [
    `[${index}] 标题：${title}`,
    `类型：${typeLabel}`,
    `来源：${candidateReferenceSourceLine(item.source, item.sourceWorkId)}`,
    '正文：',
    item.text || '',
  ].join('\n')
}

function fallbackCandidateReferenceItem(reference, index, reason) {
  const role = reference?.role === 'requirement' ? 'requirement' : 'reference'
  if (reference?.kind === 'note') {
    return {
      id: `note:${reference.workId || ''}:${reference.noteId || ''}`, kind: 'note', role,
      noteId: reference.noteId || '', sourceWorkId: reference.workId || '', title: '',
      status: 'not-included', chars: 0, reason,
    }
  }
  if (reference?.kind === 'excerpt') {
    return {
      id: reference.id || `excerpt_${index + 1}`, kind: 'excerpt', role, title: reference.title || '',
      status: 'not-included', chars: 0, reason,
    }
  }
  return {
    id: reference?.id || `invalid_${index + 1}`, kind: reference?.kind || 'invalid', role, title: '',
    status: 'invalid', chars: 0, reason: reference?.reason || '引用请求无效。',
  }
}

/**
 * Resolve task-only references for candidate generation without persisting
 * note/excerpt text: included items become transient prompt blocks; the job
 * keeps only a text-free summary. Without a notes service (or on resolver
 * failure) references safely degrade and say so instead of failing the run.
 */
async function resolveCandidateReferences(workId, references, notes) {
  const requested = Array.isArray(references) ? references : []
  const baseSummary = {
    requested: requested.length, included: 0, omitted: 0, promptChars: 0, totalChars: 0,
    maxItems: CANDIDATE_REFERENCE_MAX_ITEMS, maxChars: CANDIDATE_REFERENCE_MAX_CHARS,
    warnings: [], items: [],
  }
  if (requested.length === 0) {
    return { blocks: [], summary: { status: 'none', reason: '', ...baseSummary } }
  }
  let items = []
  let degraded = false
  let degradeReason = ''
  const degradeWarnings = []
  if (notes && typeof notes.resolveReferences === 'function') {
    try {
      const result = await notes.resolveReferences(workId, requested, {
        maxItems: CANDIDATE_REFERENCE_MAX_ITEMS, maxChars: CANDIDATE_REFERENCE_MAX_CHARS,
      })
      if (!result || !Array.isArray(result.items)) throw new Error('引用服务返回结果缺少 items。')
      items = result.items.map(item => ({ ...item }))
    } catch (error) {
      degraded = true
      degradeReason = 'resolve-failed'
      degradeWarnings.push(`本次引用未能解析，未纳入候选提示：${errorText(error)}`)
      items = requested.map((reference, index) => fallbackCandidateReferenceItem(reference, index, '引用服务未能解析该项，未纳入候选提示。'))
    }
  } else {
    degraded = true
    degradeReason = 'notes-unavailable'
    degradeWarnings.push('便笺引用服务未加载，本次引用未纳入候选提示。')
    items = requested.map((reference, index) => fallbackCandidateReferenceItem(reference, index, '便笺引用服务未加载，未纳入候选提示。'))
  }

  const blocks = []
  let included = 0
  let promptChars = 0
  for (const role of ['requirement', 'reference']) {
    const entries = []
    const candidates = items.filter(item => item.status === 'included' && item.role === role && typeof item.text === 'string' && item.text.trim())
    for (const item of candidates) {
      if (included >= CANDIDATE_REFERENCE_MAX_ITEMS) {
        item.status = 'not-included'
        item.reason = `超过本次最多 ${CANDIDATE_REFERENCE_MAX_ITEMS} 条引用，未纳入候选提示。`
        continue
      }
      const entry = formatCandidateReferenceItem(item, entries.length + 1)
      if (promptChars + entry.length > CANDIDATE_REFERENCE_MAX_CHARS) {
        item.status = 'trimmed-budget'
        item.reason = `超过本次引用总字数上限（${CANDIDATE_REFERENCE_MAX_CHARS} 字），未纳入候选提示。`
        continue
      }
      entries.push(entry)
      promptChars += entry.length
      included += 1
    }
    if (entries.length > 0) {
      const section = CANDIDATE_REFERENCE_SECTIONS[role]
      blocks.push(`【${section.title}】\n${section.header}\n\n${entries.join('\n\n')}`)
    }
  }

  const warnings = [...degradeWarnings]
  for (const item of items) {
    const label = item.title || item.noteId || item.id || '引用'
    if (item.status === 'missing') warnings.push(`引用缺失：「${label}」未纳入本次候选提示：${item.reason || '未找到内容。'}`)
    else if (item.status === 'invalid') warnings.push(`引用请求无效：${item.reason || '引用请求无效。'}`)
    else if (item.status === 'trimmed-budget') warnings.push(`引用「${label}」因预算裁切未纳入本次候选提示：${item.reason || '超过引用字数上限。'}`)
    else if (item.status === 'not-included') warnings.push(`引用「${label}」未纳入本次候选提示：${item.reason || '未纳入。'}`)
    else if (item.status !== 'included') warnings.push(`引用「${label}」未纳入本次候选提示：${item.reason || '状态未知。'}`)
  }
  const summaryItems = items.map(item => ({
    id: item.id || '',
    kind: item.kind || '',
    role: item.role || 'reference',
    ...(item.noteId ? { noteId: item.noteId } : {}),
    ...(item.sourceWorkId ? { sourceWorkId: item.sourceWorkId } : {}),
    title: item.title || '',
    status: item.status || 'not-included',
    ...(Number.isFinite(item.chars) ? { chars: item.chars } : {}),
    ...(item.reason ? { reason: item.reason } : {}),
    includedInPrompt: item.status === 'included',
  }))
  return {
    blocks,
    summary: {
      status: degraded ? 'degraded' : 'resolved',
      ...(degraded ? { reason: degradeReason } : {}),
      requested: requested.length,
      included,
      omitted: summaryItems.length - included,
      promptChars,
      totalChars: items.filter(item => item.status === 'included').reduce((sum, item) => sum + (Number(item.chars) || 0), 0),
      maxItems: CANDIDATE_REFERENCE_MAX_ITEMS,
      maxChars: CANDIDATE_REFERENCE_MAX_CHARS,
      warnings,
      items: summaryItems,
    },
  }
}

function buildCandidatePrompt({ work, chapter, planning, baseText, base, selection, scope, targetChars, instruction, index, count, referenceBlocks = [] }) {
  const candidateNote = `这是多稿候选中的第 ${index}/${count} 稿。请写成与其它候选有合理差异的一版（切入细节、叙述节奏或描写侧重可以不同），但都必须遵守已确认的设定、人物所知与本章目标；不要提及“候选”“第几稿”等元信息。`
  const combinedInstruction = [instruction, candidateNote].filter(Boolean).join('\n')
  const blocks = Array.isArray(referenceBlocks) ? referenceBlocks.filter(block => typeof block === 'string' && block.trim()) : []
  if (!selection.ranges.length) {
    return buildWritingPrompt({
      work, chapter, baseText, mode: 'chapter', targetChars, instruction: combinedInstruction, planning,
      extraBlocks: blocks,
    })
  }
  const total = baseText.length
  const ranges = selection.ranges
  const firstStart = ranges[0].start
  const lastEnd = ranges[ranges.length - 1].end
  const before = baseText.slice(Math.max(0, firstStart - 600), firstStart)
  const after = baseText.slice(lastEnd, Math.min(total, lastEnd + 600))
  const baseLabel = base.versionId || base.versionKey
  if (selection.mode === 'single') {
    const range = ranges[0]
    const selected = baseText.slice(range.start, range.end)
    const extraBlocks = [
      `【绑定底稿】版本 ${baseLabel}，共 ${total} 字。系统只在本地替换下面标出的选区，范围外的正文逐字保留；不需要也不允许输出整章。`,
      ...(before ? [`【选区前文（只供衔接，不要输出或改写）】\n${before}`] : []),
      `【待改写原文（选区，共 ${selected.length} 字；只输出这一选区的改写结果）】\n${selected}`,
      ...(after ? [`【选区后文（只供衔接，不要输出或改写）】\n${after}`] : []),
      ...blocks,
    ]
    const taskText = `把【待改写原文】改写成第 ${index}/${count} 个候选版本，约 ${targetChars} 字：保持原有事实、人物所知与情节衔接，只改这一选区；在措辞、节奏或细节侧重上体现出与其他候选不同的合理选择。只输出改写后的选区正文本身，保留自然分段，不要输出标题、【待改写原文】标记、解释或选区外的内容，也不要提及“候选”“第几稿”。`
    return buildWritingPrompt({
      work, chapter, baseText: '', mode: 'chapter', targetChars, instruction: combinedInstruction, planning, extraBlocks, taskText,
    })
  }
  const labels = ranges.map(range => `【段${range.paragraphStart}】`).join('')
  const extraBlocks = [
    `【绑定底稿】版本 ${baseLabel}，共 ${total} 字。系统只替换下面标出的选段，其余正文逐字保留；不要输出未选中的正文。`,
    ...(before ? [`【选区前文（只供衔接，不要输出或改写）】\n${before}`] : []),
    ...ranges.map((range, i) => `【选段 ${i + 1}｜段${range.paragraphStart}${range.paragraphEnd !== range.paragraphStart ? `–${range.paragraphEnd}` : ''}】\n${baseText.slice(range.start, range.end)}`),
    ...(after ? [`【选区后文（只供衔接，不要输出或改写）】\n${after}`] : []),
    ...blocks,
  ]
  const taskText = `逐段改写上面 ${ranges.length} 个选段，写成第 ${index}/${count} 个候选版本，约 ${targetChars} 字：保持原有事实与情节衔接，只改这些选段。输出时必须按原顺序为每个选段各写一行标记（${labels}），标记的下一行起是该选段的完整改写结果；不要输出标记之外的选段、整章、解释或“候选”等元信息。`
  return buildWritingPrompt({
    work, chapter, baseText: '', mode: 'chapter', targetChars, instruction: combinedInstruction, planning, extraBlocks, taskText,
  })
}

/**
 * Create and run streaming generation jobs. A job is persisted; successful
 * text becomes an immutable version before the job is marked done. Failures
 * and cancellations preserve any streamed text as an incomplete version.
 */
export function createJobRunner({ store, models, blueprint, context, memory, notes }) {
  const active = new Map()
  const activeByWork = new Map()
  const lastPersistAt = new Map()

  async function persist(job, force = false) {
    const now = Date.now()
    const last = lastPersistAt.get(job.jobId) ?? 0
    if (!force && now - last < 300) return
    lastPersistAt.set(job.jobId, now)
    job.updatedAt = new Date(now).toISOString()
    await store.writeJobRecord(job)
  }

  function activeJobForWork(workId) {
    const jobId = activeByWork.get(workId)
    if (!jobId) return null
    return active.get(jobId)?.job.jobId || null
  }

  function hasActive(jobId) {
    return active.has(jobId)
  }

  async function start(input = {}) {
    const workId = String(input.workId || '')
    const { work, chapters } = await store.getWork(workId)
    const chapterId = String(input.chapterId || work.selectedChapterId || chapters[0]?.id || '')
    const chapter = chapters.find(item => item.id === chapterId)
    if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
    const { mode, unit, amount, targetChars, instruction } = writingTaskInput(input)
    if (mode === 'trial' && !blueprint) {
      throw new WorkshopError('trial-unavailable', '试写功能尚未接入作品蓝图。')
    }
    const references = normalizeReferenceRequests(input.references, { wholeItems: true })
    const knowledgeIds = cleanTechniqueIds(input.knowledgeIds, 16)
    const excludedKnowledgeIds = cleanTechniqueIds(input.excludedKnowledgeIds || [], 100)
    const overrideExceptionIds = cleanTechniqueIds(input.overrideExceptionIds || [], 100)
    const modelOverride = normalizeModelOverride(input.modelOverride ?? input.override)
    const continueFromTrialId = mode === 'chapter' && typeof input.continueFromTrialId === 'string'
      ? input.continueFromTrialId.trim()
      : ''
    const continuation = input.continuation === true && mode === 'chapter' && !continueFromTrialId
    const batchId = typeof input.batchId === 'string' ? input.batchId.trim() : ''
    if (activeByWork.has(workId)) {
      const busyId = activeByWork.get(workId)
      throw new WorkshopError('work-busy', `这部作品正在生成中（${busyId}）。请等待完成、停止，或稍后重试。`, { jobId: busyId })
    }
    const jobId = `job_${Date.now().toString(36)}_${randomShortId(3)}`
    const job = {
      schemaVersion: 1,
      jobId,
      workId,
      chapterId,
      mode,
      request: {
        workId, chapterId, mode, targetChars, instruction,
        ...(mode === 'trial' ? { unit, amount } : {}),
        ...(knowledgeIds.length ? { knowledgeIds } : {}),
        ...(excludedKnowledgeIds.length ? { excludedKnowledgeIds } : {}),
        ...(overrideExceptionIds.length ? { overrideExceptionIds } : {}),
        ...(modelOverride ? { modelOverride } : {}),
        ...(continueFromTrialId ? { continueFromTrialId } : {}),
        ...(continuation ? { continuation: true } : {}),
        ...(batchId ? { batchId } : {}),
        ...(references.length ? { references } : {}),
      },
      status: 'queued',
      stage: 'queued',
      text: '',
      chars: 0,
      newChars: 0,
      anchorChars: 0,
      complete: false,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      startedAt: null,
      finishedAt: null,
      attempts: [],
      actual: null,
      usage: null,
      error: null,
      versionId: null,
      trialId: null,
      continueFromTrialId: continueFromTrialId || null,
      batchId: batchId || null,
      partialSaved: false,
      savedVersionId: null,
      selected: false,
      selectedVersionId: null,
      selectionReason: null,
      selectionSkipped: false,
      base: null,
      baseVersionId: null,
      baseVersionKey: null,
      baseSource: null,
      baseChars: 0,
      baseAppended: false,
    }
    return launch(job, run)
  }

  async function launch(job, runner, blocks) {
    const { jobId, workId } = job
    const controller = new AbortController()
    const entry = { job, controller, done: null }
    active.set(jobId, entry)
    activeByWork.set(workId, jobId)
    await store.writeJobRecord(job)
    async function execute() {
      job.status = 'running'
      job.stage = 'resolving'
      job.startedAt = nowIso()
      job.updatedAt = job.startedAt
      await persist(job, true)
      return runner(job, controller, blocks)
    }
    entry.done = execute().catch(async error => {
      const cancelled = controller.signal.aborted
      const code = job.candidates ? 'candidate-runner-error' : 'generation-runner-error'
      const wrapped = error instanceof WorkshopError ? error : new WorkshopError(code, errorText(error))
      const info = errorInfo(job.candidates && cancelled ? cancelledError() : wrapped)
      job.status = cancelled ? 'cancelled' : 'failed'
      job.stage = job.status
      job.error = info
      job.complete = false
      if (job.candidates) {
        for (const candidate of job.candidates) {
          if (candidate.status === 'pending' || candidate.status === 'running') {
            candidate.status = cancelled ? 'cancelled' : 'failed'
            candidate.complete = false
            candidate.error = info
            candidate.finishedAt = candidate.finishedAt || nowIso()
          }
        }
        if (!Array.isArray(job.errors) || job.errors.length === 0) {
          job.errors = job.candidates.filter(candidate => candidate.status === 'failed' || candidate.status === 'cancelled')
            .map(candidate => ({ index: candidate.index, versionId: candidate.versionId || null, error: candidate.error }))
        }
        job.currentIndex = 0
        job.text = ''
        job.chars = 0
      }
      job.finishedAt = nowIso()
      job.updatedAt = job.finishedAt
      expireReferenceInput(job)
      await persist(job, true).catch(() => {})
      return job
    }).finally(() => {
      active.delete(jobId)
      if (activeByWork.get(workId) === jobId) activeByWork.delete(workId)
      lastPersistAt.delete(jobId)
    })
    return serializeJob(job)
  }

  // ---------- multi-draft candidate sets ----------

  async function startCandidates(input = {}) {
    const workId = String(input.workId || '')
    const { work, chapters } = await store.getWork(workId)
    const chapterId = String(input.chapterId || work.selectedChapterId || chapters[0]?.id || '')
    const chapter = chapters.find(item => item.id === chapterId)
    if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
    const count = clampInteger(input.count, 2, 6, 2)
    const scope = normalizeCandidateScope(input.scope)
    const hasSelection = scopeHasLocator(scope)
    const instruction = normalizeText(input.instruction ?? '').trim().slice(0, 2500)
    const references = normalizeReferenceRequests(input.references)
    const knowledgeIds = cleanTechniqueIds(input.knowledgeIds, 16)
    const excludedKnowledgeIds = cleanTechniqueIds(input.excludedKnowledgeIds || [], 100)
    const overrideExceptionIds = cleanTechniqueIds(input.overrideExceptionIds || [], 100)
    const modelOverride = normalizeModelOverride(input.modelOverride ?? input.override)
    const baseVersionId = typeof input.baseVersionId === 'string' && input.baseVersionId.trim() ? input.baseVersionId.trim() : null
    const hasTarget = input.targetChars !== undefined && input.targetChars !== null && Number.isFinite(Number(input.targetChars))
    const requestedTargetChars = hasTarget
      ? clampInteger(input.targetChars, hasSelection ? 80 : 100, 6000, hasSelection ? 600 : 1500)
      : null
    const referenceState = await resolveCandidateReferences(workId, references, notes)
    if (activeByWork.has(workId)) {
      const busyId = activeByWork.get(workId)
      throw new WorkshopError('work-busy', `这部作品正在生成中（${busyId}）。请等待完成、停止，或稍后重试。`, { jobId: busyId })
    }
    const jobId = `cs_${Date.now().toString(36)}_${randomShortId(3)}`
    const job = {
      schemaVersion: 1,
      jobId,
      workId,
      chapterId,
      mode: 'candidates',
      request: {
        workId, chapterId, count, scope,
        ...(baseVersionId ? { baseVersionId } : {}),
        targetChars: requestedTargetChars,
        instruction,
        ...(knowledgeIds.length ? { knowledgeIds } : {}),
        ...(excludedKnowledgeIds.length ? { excludedKnowledgeIds } : {}),
        ...(overrideExceptionIds.length ? { overrideExceptionIds } : {}),
        ...(modelOverride ? { modelOverride } : {}),
        ...(references.length ? { references } : {}),
      },
      status: 'queued',
      stage: 'queued',
      count,
      scope: hasSelection ? { type: scope.type, mode: 'pending' } : { type: scope.type, mode: 'full' },
      candidates: Array.from({ length: count }, (_, position) => ({
        index: position + 1,
        versionId: null,
        status: 'pending',
        complete: false,
        error: null,
        route: null,
        usage: null,
        chars: 0,
        finishReason: null,
        partialSaved: false,
        startedAt: null,
        finishedAt: null,
      })),
      currentIndex: 0,
      text: '',
      chars: 0,
      complete: false,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      startedAt: null,
      finishedAt: null,
      attempts: [],
      actual: null,
      usage: null,
      error: null,
      errors: [],
      references: referenceState.summary,
      selected: false,
      selectedVersionId: null,
      selectionReason: 'select-disabled',
      memory: { status: 'skipped', reason: 'candidates-unselected' },
      versionId: null,
      savedVersionId: null,
      partialSaved: false,
      base: null,
      baseVersionId: baseVersionId || null,
      baseVersionKey: null,
      baseSource: null,
      baseChars: 0,
    }
    return launch(job, runCandidates, referenceState.blocks)
  }

  async function streamWriting(job, controller, { prompt, maxTokens, candidate, built, save }) {
    const attempts = candidate ? [] : job.attempts
    const anchor = candidate ? 0 : job.anchorChars
    let routes
    try {
      routes = await models.resolveGenerationRoutes({ modelOverride: job.request?.modelOverride || null })
    } catch (error) {
      const wrapped = error instanceof WorkshopError ? error : new WorkshopError('model-route-unavailable', errorText(error))
      if (!candidate) throw wrapped
      return { ok: false, cancelled: false, text: '', error: wrapped, route: null, usage: null, finishKind: null }
    }
    const routesToTry = [routes.primary, ...(routes.fallback ? [routes.fallback] : [])]
    let attemptContext = built
    let terminalError = null
    let lastAttempt = null
    let pendingFallback = null

    for (let index = 0; index < routesToTry.length; index += 1) {
      const route = routesToTry[index]
      if (controller.signal.aborted) {
        terminalError = cancelledError()
        break
      }
      const attempt = {
        index: index + 1,
        role: index === 0 ? 'primary' : 'fallback',
        stage: 'write',
        provider: route.provider,
        model: route.model,
        source: route.source,
        requested: { provider: route.provider, model: route.model, source: route.source },
        ...(route.reasoningEffort ? { reasoningEffort: route.reasoningEffort } : {}),
        hostConfirmed: false,
        hostActualModel: null,
        fallback: index > 0,
        ...(pendingFallback ? { fallbackFrom: pendingFallback.from, fallbackReason: pendingFallback.reason } : {}),
        status: 'running',
        startedAt: nowIso(),
        finishedAt: null,
        chars: 0,
        usage: null,
        usageKnown: false,
        finishKind: null,
        error: null,
      }
      pendingFallback = null
      lastAttempt = attempt
      attempts.push(attempt)
      if (candidate) {
        candidate.route = { provider: route.provider, model: route.model }
        job.actual = candidate.route
      } else {
        job.actual = { provider: route.provider, model: route.model, source: route.source, hostConfirmed: false, hostActualModel: null }
      }
      job.stage = 'streaming'
      await persist(job, true)
      let reader
      let requested = false
      let modelSucceeded = false
      const recordContext = async (phase, details = {}) => {
        if (!attemptContext?.summary || !context?.recordDelivery) return
        await context.recordDelivery(attemptContext.summary, job.workId, job.jobId, {
          attempt: attempt.index, provider: route.provider, model: route.model, phase, ...details,
        })
        job.context = attemptContext.summary
      }

      async function recordAttempt(status, usage) {
        attempt.status = status
        attempt.finishKind = reader?.finish?.kind ?? null
        attempt.finishedAt = nowIso()
        attempt.usage = usage
        attempt.usageKnown = usageKnown(usage)
        attempt.requestId = candidate ? `${job.jobId}:${candidate.index}:${attempt.index}` : `${job.jobId}:${attempt.index}`
        if (reader) attempt.streamStats = reader.stats
        const aggregate = aggregateUsage(attempts.map(item => item.usage))
        if (!candidate) {
          job.usage = aggregate
          if (status === 'done') {
            job.stage = 'saving'
            await persist(job, true)
          }
        }
        await store.appendUsageRecord({
          at: nowIso(), workId: job.workId, chapterId: job.chapterId, jobId: job.jobId,
          ...(candidate ? { candidateIndex: candidate.index } : {}),
          attempt: attempt.index, requestId: attempt.requestId,
          stage: 'write', role: attempt.role, provider: route.provider, model: route.model,
          source: route.source, requested: attempt.requested, hostConfirmed: false, hostActualModel: null,
          fallback: attempt.fallback,
          ...(attempt.fallbackFrom ? { fallbackFrom: attempt.fallbackFrom, fallbackReason: attempt.fallbackReason } : {}),
          ...(attempt.error ? { error: attempt.error } : {}),
          status, finishKind: attempt.finishKind, usage, usageKnown: attempt.usageKnown,
        }).catch(() => {})
        return aggregate
      }

      try {
        const previousSummary = attemptContext?.summary
        const sizedFor = previousSummary?.budget?.model
        if (built?.repack && (sizedFor?.provider !== route.provider || sizedFor?.model !== route.model)) {
          attemptContext = await built.repack(route)
          const history = previousSummary.delivery.attempts.map(entry => entry.context ? entry : {
            ...entry, context: {
              budget: previousSummary.budget, manifest: previousSummary.manifest,
              warnings: previousSummary.warnings, promptChars: previousSummary.promptChars, promptDigest: previousSummary.promptDigest,
            },
          })
          attemptContext.summary.delivery.attempts = history
          job.context = attemptContext.summary
        }
        if (attemptContext?.summary?.budget?.blocked) {
          throw new WorkshopError('context-budget-conflict', attemptContext.summary.budget.conflicts.join('；'))
        }
        if (controller.signal.aborted) throw cancelledError()
        const llm = models.getLlm()
        if (!llm || typeof llm.stream !== 'function') {
          throw new WorkshopError('model-call-failed', '当前 DSH 没有可用的 ctx.llm.stream。', { llmCode: 'LLM_UNAVAILABLE' })
        }
        const options = streamOptions(route, SYSTEM_PROMPT, attemptContext?.prompt || prompt, maxTokens, controller.signal)
        let stream
        try {
          requested = true
          stream = llm.stream(options)
        } finally {
          await recordContext('requested')
        }
        reader = createStreamReader()
        for await (const chunk of stream) {
          if (controller.signal.aborted) throw cancelledError()
          const delta = reader.read(chunk)
          if (delta === undefined) continue
          job.text += delta
          job.chars = job.text.length
          attempt.chars = job.chars - anchor
          if (candidate) candidate.chars = attempt.chars
          else job.newChars = attempt.chars
          job.stage = 'streaming'
          await persist(job)
        }
        const { finish, stats, rawUsage } = reader
        const attemptText = job.text.slice(anchor)
        if (controller.signal.aborted) throw cancelledError()
        if (!finish) throw new WorkshopError('incomplete-stream', '模型流没有返回结束信号，无法确认候选完整。')
        if (finish.kind === 'error') throw modelError(finish.failure || finish)
        if (finish.kind === 'aborted') {
          if (controller.signal.aborted) throw cancelledError()
          throw modelError(finish.failure || { code: 'ABORTED', message: '模型调用被中止。' })
        }
        if (finish.kind === 'max-tokens') {
          const message = attemptText.trim()
            ? '模型输出达到上限，候选可能未写完。'
            : stats.reasoningDeltas > 0 || stats.reasoningBlocks > 0
              ? '模型在输出上限内只返回了推理内容，没有写出正文；可重试、增大目标字数或换用其他模型。'
              : '模型输出达到上限，尚未返回正文。'
          throw new WorkshopError('output-incomplete', message, { finishKind: 'max-tokens', streamStats: stats })
        }
        if (finish.kind !== 'stop') {
          throw new WorkshopError('output-incomplete', `模型未正常结束（${finish.kind ?? 'unknown'}）。`, { finishKind: finish.kind ?? 'unknown' })
        }
        if (!attemptText.trim()) throw new WorkshopError('empty-output', '模型没有返回正文。', { finishKind: 'stop' })

        const usage = normalizeUsage(rawUsage)
        modelSucceeded = true
        await recordContext('succeeded', { usage })
        const aggregate = await recordAttempt('done', usage)
        if (!candidate) {
          await save(route, finish)
          return { ok: true }
        }
        return { ok: true, cancelled: false, text: attemptText, route: candidate.route, usage: aggregate, finishKind: finish.kind, error: null }
      } catch (error) {
        const cancelled = controller.signal.aborted || isAbortLike(error) ||
          (error instanceof WorkshopError && error.code === 'generation-cancelled')
        const wrapped = cancelled ? cancelledError() : (error instanceof WorkshopError ? error : modelError(error))
        attempt.error = attemptError(wrapped)
        const usage = normalizeUsage(reader?.rawUsage)
        if (!modelSucceeded) {
          const phase = requested ? (cancelled ? 'cancelled' : 'failed')
            : (wrapped.code === 'context-budget-conflict' ? 'blocked' : 'not-requested')
          await recordContext(phase, { usage, error: attempt.error })
        }
        await recordAttempt(cancelled ? 'cancelled' : 'failed', usage)
        terminalError = wrapped
        const canFallback = !cancelled &&
          index < routesToTry.length - 1 &&
          !job.text.slice(anchor).trim() &&
          isFallbackEligible(wrapped)
        if (canFallback) {
          // The primary produced no prose at all; discard only whitespace
          // before making the single explicit fallback attempt.
          job.text = job.text.slice(0, anchor)
          job.chars = anchor
          job.stage = 'fallback'
          if (candidate) candidate.chars = 0
          else {
            job.newChars = 0
            job.actual = null
            job.usage = null
            attempt.fallbackUsed = true
          }
          pendingFallback = {
            from: { provider: route.provider, model: route.model },
            reason: {
              code: attempt.error?.code || '', message: attempt.error?.message || '',
              ...(attempt.error?.status !== undefined ? { status: attempt.error.status } : {}),
              ...(attempt.error?.llmCode ? { llmCode: attempt.error.llmCode } : {}),
            },
          }
          await persist(job, true).catch(() => {})
          continue
        }
        break
      }
    }

    if (!terminalError) terminalError = new WorkshopError('generation-failed', '模型没有生成候选正文。')
    if (!candidate) return { ok: false, terminalError, lastAttempt }
    return {
      ok: false, cancelled: terminalError.code === 'generation-cancelled', text: job.text,
      error: terminalError, route: candidate.route || null, usage: aggregateUsage(attempts.map(item => item.usage)),
      finishKind: lastAttempt?.finishKind || null,
    }
  }

  async function spliceScopedCandidate(job, base, baseText, selection, rawText) {
    let freshRead
    if (base.versionId) freshRead = await store.readChapterText(job.workId, job.chapterId, { versionId: base.versionId })
    else if (base.source === 'original') freshRead = await store.readChapterText(job.workId, job.chapterId, { versionId: 'original' })
    else throw new WorkshopError('empty-base-text', '绑定底稿为空，无法拼回选区改写。')
    const freshText = normalizeText(freshRead.text || '')
    let verified
    try {
      verified = resolveCandidateSelection(freshText, job.request.scope)
    } catch (error) {
      throw error instanceof WorkshopError ? error : new WorkshopError('scope-reverify-failed', errorText(error))
    }
    const sameRanges = verified.ranges.length === selection.ranges.length && verified.ranges.every((range, i) => (
      range.start === selection.ranges[i].start &&
      range.end === selection.ranges[i].end &&
      freshText.slice(range.start, range.end) === baseText.slice(selection.ranges[i].start, selection.ranges[i].end)
    ))
    if (!sameRanges) {
      throw new WorkshopError('scope-reverify-failed', '绑定底稿的原选段核对不一致（底稿或选区在生成期间变化），未拼回候选。')
    }
    const ranges = verified.ranges
    if (verified.mode === 'single') {
      const replacement = stripOuterNewlines(rawText)
      if (!replacement.trim()) throw new WorkshopError('empty-output', '模型没有返回可用的改写正文，未拼回候选。')
      return freshText.slice(0, ranges[0].start) + replacement + freshText.slice(ranges[0].end)
    }
    const replacements = parseMarkedSelection(rawText, ranges)
    let composed = freshText
    for (let i = ranges.length - 1; i >= 0; i -= 1) {
      composed = composed.slice(0, ranges[i].start) + replacements[i] + composed.slice(ranges[i].end)
    }
    return composed
  }

  async function runCandidates(job, controller, referenceBlocks = []) {
    let work
    let chapter
    let baseText = ''
    let base = null
    let selection = null
    try {
      const opened = await store.getWork(job.workId)
      work = opened.work
      chapter = opened.chapters.find(item => item.id === job.chapterId)
      if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${job.chapterId}`)
      let baseRead
      if (job.request.baseVersionId) {
        baseRead = await store.readChapterText(job.workId, job.chapterId, { versionId: job.request.baseVersionId })
        if (baseRead.source === 'version' && (baseRead.version?.complete === false || baseRead.version?.kind === 'generated-partial')) {
          throw new WorkshopError('base-version-incomplete', `绑定底稿 ${job.request.baseVersionId} 是不完整版本，不能作为多稿底稿。`)
        }
      } else {
        baseRead = await store.readChapterText(job.workId, job.chapterId)
      }
      baseText = normalizeText(baseRead.text || '')
      base = baseFromRead(baseRead, baseText)
      job.base = {
        source: base.source,
        versionId: base.versionId || null,
        versionKey: base.versionKey,
        chars: base.chars,
        complete: base.complete !== false,
      }
      job.baseVersionId = base.versionId || null
      job.baseVersionKey = base.versionKey
      job.baseSource = base.source
      job.baseChars = base.chars
      selection = resolveCandidateSelection(baseText, job.request.scope)
      if (selection.ranges.length && base.complete === false) {
        throw new WorkshopError('base-version-incomplete', '绑定底稿是不完整版本，无法按选区改写；请先选择完整底稿。')
      }
      job.scope = candidateScopeSnapshot(selection, job.request.scope)
      job.resolution = {
        mode: selection.mode,
        locator: selection.locator || null,
        ranges: selection.ranges.map(range => ({ ...range })),
        selectedChars: selection.selectedChars,
        totalChars: selection.totalChars,
        ...(selection.targetParagraphs ? { targetParagraphs: selection.targetParagraphs.slice() } : {}),
      }
      if (job.request.targetChars === null || job.request.targetChars === undefined) {
        job.request.targetChars = selection.ranges.length
          ? clampInteger(selection.selectedChars, 80, 6000, 600)
          : 1500
      }
    } catch (error) {
      const wrapped = error instanceof WorkshopError ? error : new WorkshopError('scope-resolution-failed', errorText(error))
      const info = errorInfo(controller.signal.aborted ? cancelledError() : wrapped)
      for (const candidate of job.candidates) {
        candidate.status = controller.signal.aborted ? 'cancelled' : 'failed'
        candidate.complete = false
        candidate.error = info
        candidate.finishedAt = nowIso()
      }
      job.status = controller.signal.aborted ? 'cancelled' : 'failed'
      job.stage = job.status
      job.complete = false
      job.error = info
      job.errors = job.candidates.map(candidate => ({ index: candidate.index, versionId: null, error: candidate.error }))
      job.finishedAt = nowIso()
      job.updatedAt = job.finishedAt
      expireReferenceInput(job)
      await persist(job, true).catch(() => {})
      return job
    }

    let planning = null
    if (blueprint) {
      try {
        planning = await blueprint.getWritingInputs(job.workId, {
          chapterId: job.chapterId,
          knowledgeIds: job.request.knowledgeIds || [],
          excludedKnowledgeIds: job.request.excludedKnowledgeIds || [],
          overrideExceptionIds: job.request.overrideExceptionIds || [],
          continueFromTrialId: '',
        })
      } catch (error) {
        throw error instanceof WorkshopError ? error : new WorkshopError('planning-context-unreadable', errorText(error))
      }
    }

    let stopRequested = false
    for (const candidate of job.candidates) {
      if (controller.signal.aborted) {
        stopRequested = true
        break
      }
      job.currentIndex = candidate.index
      job.text = ''
      job.chars = 0
      job.stage = 'streaming'
      candidate.status = 'running'
      candidate.complete = false
      candidate.startedAt = nowIso()
      candidate.finishedAt = null
      await persist(job, true)

      const targetChars = job.request.targetChars
      const prompt = buildCandidatePrompt({
        work, chapter, planning, baseText, base, selection, scope: job.scope,
        targetChars, instruction: job.request.instruction || '', index: candidate.index, count: job.count,
        referenceBlocks,
      })
      const maxTokens = Math.max(1024, Math.min(12000, Math.ceil(targetChars * 2.8) + 512))
      let result
      try {
        result = await streamWriting(job, controller, { candidate, prompt, maxTokens })
      } catch (error) {
        result = {
          ok: false, cancelled: controller.signal.aborted || isAbortLike(error), text: job.text || '',
          error: error instanceof WorkshopError ? error : modelError(error),
          route: candidate.route || null, usage: candidate.usage || null, finishKind: null,
        }
      }

      let candidateText = ''
      if (result.ok) {
        try {
          candidateText = selection.ranges.length
            ? await spliceScopedCandidate(job, base, baseText, selection, result.text)
            : normalizeText(result.text || '')
          if (!candidateText.trim()) throw new WorkshopError('empty-output', '模型没有生成候选正文。')
        } catch (error) {
          result = {
            ...result, ok: false, cancelled: false,
            error: error instanceof WorkshopError ? error : new WorkshopError('candidate-splice-failed', errorText(error)),
          }
        }
      }

      let saved = null
      let saveError = null
      if (result.ok) {
        try {
          saved = await store.saveVersion(job.workId, job.chapterId, candidateText, {
            kind: 'candidate',
            source: `nw_candidates:${job.scope.type}${selection.locator ? `:${selection.locator}` : ':chapter'}`,
            complete: true,
            select: false,
            jobId: job.jobId,
            candidateSetId: job.jobId,
            candidateIndex: candidate.index,
            candidateCount: job.count,
            baseVersionId: job.baseVersionId,
            baseVersionKey: job.baseVersionKey,
            scope: job.scope,
            adoptionStatus: 'unselected',
            route: result.route || undefined,
            usage: result.usage || undefined,
            finishReason: result.finishKind || 'stop',
            note: `多稿候选 ${candidate.index}/${job.count}（未选中）`,
          })
        } catch (error) {
          saveError = new WorkshopError('save-failed', `模型已生成候选，但保存失败：${errorText(error)}`)
        }
      }

      if (saved) {
        candidate.status = 'done'
        candidate.complete = true
        candidate.versionId = saved.version.id
        candidate.error = null
        candidate.route = result.route || candidate.route || null
        candidate.usage = result.usage || null
        candidate.finishReason = result.finishKind || 'stop'
        candidate.chars = candidateText.length
        candidate.partialSaved = false
        candidate.finishedAt = nowIso()
      } else {
        const error = saveError || result.error || new WorkshopError('generation-failed', '模型没有生成候选正文。')
        const cancelled = controller.signal.aborted || result.cancelled === true || error.code === 'generation-cancelled'
        candidate.status = cancelled ? 'cancelled' : 'failed'
        candidate.complete = false
        candidate.error = errorInfo(cancelled ? cancelledError() : error)
        candidate.route = result.route || candidate.route || null
        candidate.usage = result.usage || candidate.usage || null
        candidate.finishReason = result.finishKind || null
        candidate.finishedAt = nowIso()
        const partialRaw = normalizeText(typeof result.text === 'string' ? result.text : (job.text || ''))
        if (!saveError && partialRaw.trim()) {
          try {
            const partialSaved = await store.saveVersion(job.workId, job.chapterId, partialRaw, {
              kind: 'generated-partial',
              source: `nw_candidates:${job.scope.type}:partial`,
              complete: false,
              select: false,
              jobId: job.jobId,
              candidateSetId: job.jobId,
              candidateIndex: candidate.index,
              candidateCount: job.count,
              baseVersionId: job.baseVersionId,
              baseVersionKey: job.baseVersionKey,
              scope: job.scope,
              adoptionStatus: 'unselected',
              route: candidate.route || undefined,
              usage: candidate.usage || undefined,
              finishReason: candidate.finishReason || null,
              error: candidate.error,
              note: `多稿候选 ${candidate.index}/${job.count} 的残稿（未完成、未选中${selection.ranges.length ? '；仅保存模型已写选区文本，未拼回底稿' : ''}）`,
            })
            candidate.versionId = partialSaved.version.id
            candidate.partialSaved = true
            candidate.chars = partialRaw.length
          } catch (partialError) {
            candidate.saveError = errorText(partialError)
            candidate.error = { ...candidate.error, message: `${candidate.error.message}；保存残稿也失败：${candidate.saveError}` }
          }
        }
        job.errors.push({ index: candidate.index, versionId: candidate.versionId || null, error: candidate.error })
        if (cancelled) stopRequested = true
      }
      job.usage = aggregateUsage(job.candidates.map(item => item.usage).filter(Boolean))
      job.text = ''
      job.chars = 0
      job.currentIndex = 0
      await persist(job, true)
      if (stopRequested) break
    }

    const now = nowIso()
    for (const candidate of job.candidates) {
      if (candidate.status === 'pending' || candidate.status === 'running') {
        candidate.status = 'cancelled'
        candidate.complete = false
        candidate.error = errorInfo(cancelledError())
        candidate.finishedAt = now
      }
    }
    const cancelled = controller.signal.aborted || job.candidates.some(candidate => candidate.status === 'cancelled')
    const allDone = job.candidates.every(candidate => candidate.status === 'done' && candidate.complete === true)
    if (cancelled) {
      job.status = 'cancelled'
      job.stage = 'cancelled'
      job.error = errorInfo(cancelledError())
    } else if (allDone) {
      job.status = 'done'
      job.stage = 'done'
      job.error = null
    } else {
      job.status = 'failed'
      job.stage = 'failed'
      job.error = job.errors[0]?.error || errorInfo(new WorkshopError('generation-failed', '部分或全部候选未成功生成。'))
    }
    job.complete = job.status === 'done'
    job.partialSaved = job.candidates.some(candidate => candidate.partialSaved === true)
    job.currentIndex = 0
    job.text = ''
    job.chars = 0
    job.finishedAt = now
    job.updatedAt = now
    expireReferenceInput(job)
    await persist(job, true).catch(() => {})
    return job
  }

  async function getCandidateSet(workId, setId) {
    const id = String(setId || '').trim()
    if (!id) throw new WorkshopError('candidate-set-not-found', '缺少候选集 ID。')
    const entry = active.get(id)
    let job
    if (entry && entry.job.workId === workId) job = serializeJob(entry.job)
    else {
      try { job = await store.readJob(workId, id) } catch { job = null }
    }
    if (!job || job.workId !== workId || job.mode !== 'candidates') {
      throw new WorkshopError('candidate-set-not-found', `找不到候选集：${id}`)
    }
    return job
  }

  async function run(job, controller) {
    let opened = null
    let chapter
    try {
      opened = await store.getWork(job.workId)
      chapter = opened.chapters.find(item => item.id === job.chapterId)
      if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${job.chapterId}`)
    } catch (error) {
      throw error instanceof WorkshopError ? error : new WorkshopError('context-unreadable', errorText(error))
    }
    let planning = null
    let built = null
    let baseRead = null
    if (context) {
      try {
        built = await context.build({
          workId: job.workId,
          chapterId: job.chapterId,
          knowledgeIds: job.request.knowledgeIds || [],
          excludedKnowledgeIds: job.request.excludedKnowledgeIds || [],
          overrideExceptionIds: job.request.overrideExceptionIds || [],
          continueFromTrialId: job.request.continueFromTrialId || '',
          instruction: job.request.instruction || '',
          references: job.request.references || [],
          batchId: job.request.batchId || '',
          mode: job.mode,
          continuation: job.request?.continuation === true,
          targetChars: job.request.targetChars,
          unit: job.request.unit,
          amount: job.request.amount,
          jobId: job.jobId,
          modelOverride: job.request.modelOverride || null,
          persist: true,
        })
        planning = built.planning
        job.context = built.summary
        baseRead = built.read || null
        if (built.chapter) chapter = built.chapter
      } catch (error) {
        throw error instanceof WorkshopError ? error : new WorkshopError('planning-context-unreadable', errorText(error))
      }
      if (job.mode === 'trial') {
        const co = planning?.chapterOutline
        const hasContent = co && ['summary', 'action', 'motivation', 'conflict', 'causality', 'readerKnown', 'deferredReveal', 'continuity']
          .some(key => typeof co[key] === 'string' && co[key].trim())
        if (!hasContent) {
          throw new WorkshopError('chapter-outline-missing', `章节 ${job.chapterId} 还没有已确认的章纲，不能试写。请先在对话中讨论并确认本章章纲。`)
        }
      }
    } else if (blueprint) {
      try {
        planning = await blueprint.getWritingInputs(job.workId, {
          chapterId: job.chapterId,
          knowledgeIds: job.request.knowledgeIds || [],
          excludedKnowledgeIds: job.request.excludedKnowledgeIds || [],
          continueFromTrialId: job.request.continueFromTrialId || '',
        })
      } catch (error) {
        throw error instanceof WorkshopError ? error : new WorkshopError('planning-context-unreadable', errorText(error))
      }
      if (job.mode === 'trial') {
        const co = planning.chapterOutline
        const hasContent = co && ['summary', 'action', 'motivation', 'conflict', 'causality', 'readerKnown', 'deferredReveal', 'continuity']
          .some(key => typeof co[key] === 'string' && co[key].trim())
        if (!hasContent) {
          throw new WorkshopError('chapter-outline-missing', `章节 ${job.chapterId} 还没有已确认的章纲，不能试写。请先在对话中讨论并确认本章章纲。`)
        }
      }
    }
    if (!baseRead) {
      try {
        baseRead = await store.readChapterText(job.workId, job.chapterId)
      } catch (error) {
        throw error instanceof WorkshopError ? error : new WorkshopError('context-unreadable', errorText(error))
      }
    }
    if (baseRead?.chapter) chapter = baseRead.chapter
    const fullBaseText = normalizeText(built && built.baseText !== undefined ? built.baseText : (baseRead?.text || ''))
    const readBase = baseFromRead(baseRead, fullBaseText)
    const anchorText = normalizeText(planning?.anchorText || '')
    const continuation = job.request?.continuation === true
    let base = { ...readBase, appended: false, trialId: '' }
    let expectedSelectionKey = readBase.versionKey
    if (job.mode !== 'trial' && anchorText) {
      const trialId = planning?.anchorTrialId || job.request?.continueFromTrialId || ''
      const confirmedVersionId = trialVersionId(baseRead?.chapter || chapter, trialId)
      if (confirmedVersionId) {
        base = {
          source: 'version', versionId: confirmedVersionId, versionKey: `version:${confirmedVersionId}`,
          chars: anchorText.length, complete: true, appended: true, trialId,
        }
        expectedSelectionKey = `version:${confirmedVersionId}`
      } else if (readBase.versionKey !== 'empty' && fullBaseText === anchorText) {
        base = { ...readBase, chars: anchorText.length, appended: true, trialId }
        expectedSelectionKey = readBase.versionKey
      } else {
        base = {
          source: 'trial', versionId: null, versionKey: `trial:${trialId || 'confirmed'}`,
          chars: anchorText.length, complete: true, appended: true, trialId,
        }
        expectedSelectionKey = readBase.versionKey
      }
    } else if (continuation) {
      base = { ...readBase, appended: true }
      expectedSelectionKey = readBase.versionKey
    }
    job.base = {
      source: base.source,
      versionId: base.versionId || null,
      versionKey: base.versionKey,
      chars: base.chars,
      complete: base.complete !== false,
      appended: base.appended === true,
      ...(base.trialId ? { trialId: base.trialId } : {}),
    }
    job.baseVersionId = job.base.versionId
    job.baseVersionKey = job.base.versionKey
    job.baseSource = job.base.source
    job.baseChars = job.base.chars
    job.baseAppended = job.base.appended
    if (continuation && !fullBaseText.trim()) {
      throw new WorkshopError('empty-base-text', '当前章节还没有可续写的已保存底稿；请先存一稿，或改用“整章”生成初稿。')
    }
    const prefixText = job.mode !== 'trial' ? (anchorText || (continuation ? fullBaseText : '')) : ''
    if (prefixText) {
      job.text = prefixText
      job.chars = prefixText.length
      job.anchorChars = prefixText.length
    } else {
      job.text = ''
      job.chars = 0
      job.anchorChars = 0
    }
    job.newChars = 0
    const prompt = built?.prompt || buildWritingPrompt({
      work: baseRead?.work || opened.work,
      chapter,
      baseText: fullBaseText,
      mode: job.mode,
      targetChars: job.request.targetChars,
      instruction: job.request.instruction,
      unit: job.request.unit,
      amount: job.request.amount,
      planning,
      anchorText,
      continuation,
    })
    // Generous headroom for reasoning-capable models; writing still targets
    // the author-selected length. No small fixed review-style cap is used.
    const maxTokens = Math.max(1024, Math.min(12000, Math.ceil(job.request.targetChars * 2.8) + 512))

    async function saveTrial(status, route, finishReason) {
      const trial = await blueprint.createTrial(job.workId, {
        chapterId: job.chapterId,
        text: job.text,
        unit: job.request.unit,
        amount: job.request.amount,
        targetChars: job.request.targetChars,
        instruction: job.request.instruction,
        knowledgeIds: job.request.knowledgeIds || [],
        status,
        jobId: job.jobId,
        route,
        usage: job.usage,
        finishReason,
        ...(status === 'partial' ? { error: job.error } : {}),
      })
      job.trialId = trial.id
    }

    function applySavedVersion(saved) {
      job.versionId = saved.version.id
      job.savedVersionId = saved.version.id
      job.selected = saved.selected === true
      job.selectedVersionId = saved.selectedVersionId || null
      job.selectionReason = saved.selectionReason || null
      job.selectionSkipped = saved.selectionReason === 'selection-changed'
    }

    async function save(route, finish) {
      job.newChars = Math.max(0, job.text.length - job.anchorChars)
      if (job.mode === 'trial') {
        try {
          await saveTrial('draft', { provider: route.provider, model: route.model }, finish.kind)
          job.complete = true
        } catch (saveError) {
          throw new WorkshopError('save-failed', `模型已生成试写，但保存试写版本失败：${errorText(saveError)}`)
        }
      } else {
        let saved
        try {
          saved = await store.saveVersion(job.workId, job.chapterId, job.text, {
            kind: job.request.continueFromTrialId ? 'trial-continued' : 'generated',
            source: job.request.continueFromTrialId
              ? `nw_generate_candidate:chapter:continue:${job.request.continueFromTrialId}`
              : continuation
                ? 'nw_generate_candidate:chapter:continuation'
                : `nw_generate_candidate:${job.mode}`,
            complete: true,
            jobId: job.jobId,
            route: { provider: route.provider, model: route.model },
            usage: job.usage,
            finishReason: finish.kind,
            expectedSelectionKey,
            ...(job.request.continueFromTrialId ? { note: `续写自已确认试写 ${job.request.continueFromTrialId}，保留其正文开头` } : {}),
            ...(continuation ? { note: `续写已保存底稿 ${base.versionId || base.versionKey}，保留原有开头与分段` } : {}),
          })
        } catch (saveError) {
          throw new WorkshopError('save-failed', `模型已生成正文，但保存新版本失败：${errorText(saveError)}`)
        }
        applySavedVersion(saved)
        job.complete = true
      }
      if (job.mode !== 'trial') {
        if (job.request.batchId) {
          job.memory = { status: 'deferred', reason: 'batch-working-memory' }
        } else if (job.selected !== true) {
          job.memory = { status: 'skipped', reason: 'selection-changed' }
        } else if (!memory) {
          job.memory = { status: 'skipped', reason: 'memory-unavailable' }
        } else if (job.mode !== 'chapter') {
          job.memory = { status: 'skipped', reason: 'snippet' }
        } else {
          job.memory = { status: 'running', stage: 'memory' }
          await persist(job, true)
          try {
            const outcome = await memory.maintainAfterSave({
              workId: job.workId,
              chapterId: job.chapterId,
              versionId: job.versionId,
              kind: job.request.continueFromTrialId ? 'trial-continued' : 'generated',
            })
            job.memory = {
              status: outcome.status === 'done' ? 'done' : outcome.status,
              ...(outcome.error ? { error: outcome.error } : {}),
              ...(outcome.record?.versionId ? { recordVersion: outcome.record.versionId } : {}),
              ...(outcome.downstreamMarked ? { downstreamMarked: outcome.downstreamMarked } : {}),
            }
          } catch (memoryError) {
            job.memory = { status: 'failed', error: attemptError(memoryError) }
          }
        }
        job.memoryIncomplete = job.memory?.status === 'failed'
      }
      job.partialSaved = false
      job.status = 'done'
      job.stage = 'done'
      job.error = null
      job.finishedAt = nowIso()
      expireReferenceInput(job)
      await persist(job, true).catch(() => {})
    }

    const result = await streamWriting(job, controller, { prompt, maxTokens, built, save })
    if (result.ok) return job
    const { terminalError, lastAttempt } = result
    const cancelled = terminalError.code === 'generation-cancelled'
    job.status = cancelled ? 'cancelled' : 'failed'
    job.stage = 'saving-partial'
    job.error = errorInfo(terminalError)
    job.complete = false
    job.updatedAt = nowIso()

    // Preserve any streamed text as an incomplete version before surfacing
    // the error. A version that was already saved above is never duplicated.
    const newlyWritten = job.text.slice(job.anchorChars).trim()
    job.newChars = Math.max(0, job.text.length - job.anchorChars)
    if (job.mode === 'trial' && job.text.trim() && !job.trialId) {
      try {
        const route = job.actual || (lastAttempt ? { provider: lastAttempt.provider, model: lastAttempt.model } : null)
        await saveTrial('partial', route, lastAttempt?.finishKind || null)
        job.complete = false
        job.partialSaved = true
      } catch (saveError) {
        job.saveError = errorText(saveError)
        job.error.message = `${job.error.message}；保存试写残稿也失败：${job.saveError}`
      }
    } else if (job.mode !== 'trial' && newlyWritten && !job.versionId) {
      try {
        const allowSelectEmpty = base.versionKey === 'empty' && base.appended !== true
        const saved = await store.saveVersion(job.workId, job.chapterId, job.text, {
          kind: 'generated-partial',
          source: `nw_generate_candidate:${job.mode}:partial`,
          complete: false,
          jobId: job.jobId,
          select: allowSelectEmpty,
          ...(allowSelectEmpty ? { expectedSelectionKey: 'empty' } : {}),
          route: job.actual || (lastAttempt ? { provider: lastAttempt.provider, model: lastAttempt.model } : undefined),
          usage: job.usage,
          finishReason: lastAttempt?.finishKind || null,
          error: job.error,
        })
        applySavedVersion(saved)
        job.complete = false
        job.partialSaved = true
      } catch (saveError) {
        job.saveError = errorText(saveError)
        job.error.message = `${job.error.message}；保存残稿也失败：${job.saveError}`
      }
    }
    job.stage = job.status
    job.finishedAt = nowIso()
    job.updatedAt = job.finishedAt
    expireReferenceInput(job)
    await persist(job, true).catch(() => {})
    return job
  }

  async function wait(jobId, signal) {
    const entry = active.get(jobId)
    if (!entry) return null
    if (signal) {
      if (signal.aborted) {
        entry.controller.abort()
      } else {
        const onAbort = () => entry.controller.abort()
        signal.addEventListener('abort', onAbort, { once: true })
        try {
          return await entry.done
        } finally {
          signal.removeEventListener('abort', onAbort)
        }
      }
    }
    return await entry.done
  }

  async function cancel(jobId) {
    const entry = active.get(jobId)
    if (!entry) return null
    entry.controller.abort()
    return await entry.done
  }

  async function getJob(workId, jobId) {
    const entry = active.get(jobId)
    if (entry && entry.job.workId === workId) return serializeJob(entry.job)
    return await store.readJob(workId, jobId)
  }

  async function retry(workId, jobId) {
    const old = active.get(jobId) ? serializeJob(active.get(jobId).job) : await store.readJob(workId, jobId)
    if (!old.request) throw new WorkshopError('retry-unavailable', '这个任务没有可重试的请求参数。')
    if (old.mode === 'candidates') {
      return await startCandidates({ ...old.request, workId, chapterId: old.chapterId })
    }
    return await start({ ...old.request, workId, chapterId: old.chapterId })
  }

  function dispose() {
    for (const entry of active.values()) {
      try { entry.controller.abort() } catch {}
    }
  }

  return {
    start,
    startCandidates,
    getCandidateSet,
    wait,
    cancel,
    getJob,
    retry,
    activeJobForWork,
    hasActive,
    dispose,
  }
}
