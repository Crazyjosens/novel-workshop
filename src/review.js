/**
 * Manual review and bounded, cancellable revision jobs.
 *
 * - action 'review': evidence-based issues only, never edits text.
 * - action 'revise': up to 5 author-chosen model rounds; every revised text is
 *   saved as a NEW immutable version; the pre-revision draft is always kept.
 * - can revise only selected paragraphs (JSON revisedParagraphs is applied
 *   locally, untouched paragraphs stay byte-identical) and can require literal
 *   passages to be preserved; a revision that drops preserved text is rejected.
 * - failures/cancellation keep all saved versions; reading and writing continue.
 */
import { WorkshopError, errorInfo, errorText } from './errors.js'
import { callStageModel, parseJsonObject } from './llm-call.js'
import { normalizeModelOverride } from './models.js'
import { KeyedMutex, clampInteger, normalizeText, nowIso, randomShortId, readJson, writeJsonAtomic } from './util.js'
import { formatReviewEvidence } from './review-evidence.js'
import {
  REVIEW_TEXT_LIMIT as MAX_REVIEW_TEXT, applyParagraphRevisions, applyScopedParagraphRevisions,
  buildReviewScope, countOrdinalChars, findOffsetInScope,
  formatReviewScope, normalizeReviewParagraphs, ordinalEntries,
  squeeze,
} from './review-scope.js'

export {
  REVIEW_TEXT_LIMIT, applyParagraphRevisions, applyScopedParagraphRevisions,
  buildReviewScope, countOrdinalChars, findOffsetInScope,
  formatReviewScope, normalizeReviewParagraphs, splitParagraphOrdinals,
} from './review-scope.js'

const REVIEW_DIMENSIONS = ['人物', '对白', '情节', '因果', '设定', '读感', '节奏', '重复', '其他']
const ACTIVE = new Set(['queued', 'running'])

export const DEEP_REVIEW_DIMENSIONS = Object.freeze([
  Object.freeze({ id: 'character-motivation', label: '人物动机' }),
  Object.freeze({ id: 'plot-causality', label: '情节因果' }),
  Object.freeze({ id: 'dialogue-distinction', label: '对白辨识度' }),
  Object.freeze({ id: 'setting-knowledge', label: '设定与认知' }),
  Object.freeze({ id: 'ai-overexplain', label: 'AI 腔和过度解释' }),
  Object.freeze({ id: 'pacing-expectation', label: '节奏与期待' }),
  Object.freeze({ id: 'original-features', label: '原作特点' }),
  Object.freeze({ id: 'foreshadow-impact', label: '伏笔与后文影响' }),
  Object.freeze({ id: 'typos-repetition', label: '错字病句重复' }),
  Object.freeze({ id: 'reader-experience', label: '读者体验' }),
  Object.freeze({ id: 'custom', label: '自定义' }),
])

export const REVIEW_PERSPECTIVES = Object.freeze([
  Object.freeze({ id: 'general-reader', label: '普通读者' }),
  Object.freeze({ id: 'returning-reader', label: '原作老读者' }),
  Object.freeze({ id: 'plot-reader', label: '剧情读者' }),
  Object.freeze({ id: 'character-reader', label: '人物与感情戏读者' }),
  Object.freeze({ id: 'editor', label: '编辑' }),
  Object.freeze({ id: 'custom', label: '自定义视角' }),
])

export const REVIEW_SCOPE_TYPES = Object.freeze([
  Object.freeze({ id: 'chapter', label: '单章' }),
  Object.freeze({ id: 'range', label: '范围' }),
  Object.freeze({ id: 'volume', label: '每卷' }),
  Object.freeze({ id: 'book', label: '全书' }),
  Object.freeze({ id: 'interval', label: '自定间隔' }),
])

export const ANNOTATION_KINDS = Object.freeze([
  Object.freeze({ id: 'tone', label: '改口吻' }),
  Object.freeze({ id: 'less-explanation', label: '减少过度解释' }),
  Object.freeze({ id: 'rewrite', label: '局部改写' }),
  Object.freeze({ id: 'annotate', label: '只批注' }),
])

const DEEP_DIMENSION_BY_ID = new Map(DEEP_REVIEW_DIMENSIONS.map(item => [item.id, item]))
const DEEP_DIMENSION_BY_LABEL = new Map(DEEP_REVIEW_DIMENSIONS.map(item => [item.label, item.id]))
const PERSPECTIVE_BY_ID = new Map(REVIEW_PERSPECTIVES.map(item => [item.id, item]))
const SCOPE_TYPE_BY_ID = new Map(REVIEW_SCOPE_TYPES.map(item => [item.id, item]))
const ANNOTATION_KIND_IDS = new Set(ANNOTATION_KINDS.map(item => item.id))

const DIMENSION_HINTS = {
  'character-motivation': '人物动机：行动是否有可理解的欲望、恐惧或理由；人物是否主动，而非被作者推着走。',
  'plot-causality': '情节因果：事件之间是否有因果链，选择是否有后果，转折是否有铺垫。',
  'dialogue-distinction': '对白辨识度：遮住姓名能否分清谁在说话；对白是否符合人物身份、口吻与当下目的。',
  'setting-knowledge': '设定与认知：世界规则、时间线、人物所知与读者所知是否一致；角色是否知道了不该知道的事。',
  'ai-overexplain': 'AI 腔和过度解释：是否把情绪、动机、寓意反复说透，缺少留白；是否有机械排比、套话与均匀句式。',
  'pacing-expectation': '节奏与期待：场景是否拖沓或跳步；读者的期待、悬念和回报是否成立。',
  'original-features': '原作特点：续写/改编是否保留原作的叙述口吻、人物关系、题材特色与独有手法。',
  'foreshadow-impact': '伏笔与后文影响：伏笔是否可回收、是否被遗忘；当前改动对后文连续性、人物状态与主线的影响。',
  'typos-repetition': '错字病句重复：错别字、病句、标点误用、口头禅与词语/句式反复、段落开头雷同。',
  'reader-experience': '读者体验：读到这里是否清楚、投入、有画面感；哪里出戏、困惑或想跳过。',
  custom: '自定义维度：按作者补充要求审读，仍须引用原文并给出可执行建议。',
}

const READER_SYSTEM = [
  '你是中文小说工作室的“模拟读者”，只根据本次提供的、截止到指定阅读位置的正文作出读者反应推测。',
  '这是模拟推测，不是真实读者反馈，也不是 AI 率、追读率、商业成绩或签约预测；不得输出这类分数或断言。',
  '你只能使用本次【已读正文】里出现的信息：不得引用或假定截止位置之后的剧情，不得假装看过章纲、作者计划、人物设定表、前章摘要、编辑证据或全章摘要。',
  '只列出有原文依据的具体问题与读者反应；每条 issue 的 quote 必须逐字摘自本次已读正文。没有依据就少说或留空。',
  '只输出一个 JSON 对象，不要 Markdown 代码围栏，不要解释。',
].join('\n')

const READER_DISCLAIMER = '这是模拟读者基于截至所选阅读位置的正文作出的推测，不是真实读者反馈，不是 AI 率、追读率、商业成绩或签约预测；未提供的内容不应当作该读者已知。'

const ANNOTATE_SYSTEM = [
  '你是中文小说工作室的逐条旁批编辑。只围绕本次给定的选段/所选段落/引句给出可定位、可单独采纳的局部意见。',
  '每条意见必须引用原文中真实存在的片段 quote，并给出 problem 与 suggestion；不要编造原文没有的内容。',
  'replacementText 只是本次可改范围内的修订文字：不得改写或删除范围外的内容，不得改主线、设定、视角或人物关系。',
  '个人风格偏好只能作为建议，不当成硬错；不要输出 AI 检测分数、等级或“AI 率”。',
  '只输出一个 JSON 对象，不要 Markdown 代码围栏，不要解释。',
].join('\n')

const DEEP_EDITOR_SYSTEM = [
  '你是中文小说工作室的深度审读编辑。只做有原文证据的审读，不改写正文、不改主线、不添加新设定。',
  '只按本次指定的审稿维度审读，不要越界输出未选维度；问题必须引用原文片段，建议要能落到具体句段。',
  '个人风格偏好只能作为建议，不当成硬错；不要输出 AI 率、质量评分、等级或签约预测。没有证据就少说或不说。',
  '只输出一个 JSON 对象，不要 Markdown 代码围栏，不要解释。',
].join('\n')

const ANNOTATION_KIND_GUIDES = {
  tone: '改口吻：只调整这一处的语气、措辞与说话方式，信息、事实和动作结果保持不变。',
  'less-explanation': '减少过度解释：删去把情绪、动机或寓意说透的重复说明，保留必要信息与留白。',
  rewrite: '局部改写：让这一处的表达更自然、准确、有画面感，不改变情节走向与人物关系。',
  annotate: '只批注：只给问题与建议，不提供替换正文；replacementText 必须为空字符串。',
}

function toOptionList(items) {
  return items.map(item => ({ id: item.id, label: item.label }))
}

export function getReviewOptions() {
  return {
    dimensions: toOptionList(DEEP_REVIEW_DIMENSIONS),
    perspectives: toOptionList(REVIEW_PERSPECTIVES),
    scopeTypes: toOptionList(REVIEW_SCOPE_TYPES),
    annotationKinds: toOptionList(ANNOTATION_KINDS),
  }
}

function defaultReviewSettings() {
  return {
    periodicEnabled: false,
    dimensions: [],
    perspective: 'editor',
    customPerspective: '',
    scopeType: 'chapter',
    volumeId: '',
    startChapterId: '',
    endChapterId: '',
    chapterStep: 1,
    readingPosition: null,
    updatedAt: null,
  }
}

function cleanReviewSettings(raw) {
  const base = defaultReviewSettings()
  if (!raw || typeof raw !== 'object') return base
  const dimensions = Array.isArray(raw.dimensions)
    ? [...new Set(raw.dimensions.map(item => normalizeDeepDimensionId(item)).filter(Boolean))]
    : []
  const perspective = PERSPECTIVE_BY_ID.has(raw.perspective) ? raw.perspective : base.perspective
  const scopeType = SCOPE_TYPE_BY_ID.has(raw.scopeType) ? raw.scopeType : base.scopeType
  const chapterStep = Number.isFinite(Number(raw.chapterStep)) && Number(raw.chapterStep) >= 1
    ? Math.min(100, Math.floor(Number(raw.chapterStep)))
    : base.chapterStep
  let readingPosition = null
  if (raw.readingPosition && typeof raw.readingPosition === 'object' && !Array.isArray(raw.readingPosition)) {
    readingPosition = { ...raw.readingPosition }
  }
  return {
    periodicEnabled: raw.periodicEnabled === true,
    dimensions,
    perspective,
    customPerspective: typeof raw.customPerspective === 'string' ? raw.customPerspective.slice(0, 400) : '',
    scopeType,
    volumeId: typeof raw.volumeId === 'string' ? raw.volumeId.slice(0, 100) : '',
    startChapterId: typeof raw.startChapterId === 'string' ? raw.startChapterId.slice(0, 100) : '',
    endChapterId: typeof raw.endChapterId === 'string' ? raw.endChapterId.slice(0, 100) : '',
    chapterStep,
    readingPosition,
    updatedAt: raw.updatedAt || null,
  }
}

function normalizeDeepDimensionId(value) {
  if (typeof value !== 'string') return ''
  const text = value.trim()
  if (!text) return ''
  if (DEEP_DIMENSION_BY_ID.has(text)) return text
  if (DEEP_DIMENSION_BY_LABEL.has(text)) return DEEP_DIMENSION_BY_LABEL.get(text)
  return ''
}

function perspectiveLabelOf(id) {
  return PERSPECTIVE_BY_ID.get(id)?.label || id
}

function allIndexes(text, needle) {
  const out = []
  if (!needle) return out
  let from = 0
  while (from <= text.length - needle.length) {
    const index = text.indexOf(needle, from)
    if (index < 0) break
    out.push(index)
    from = index + Math.max(1, needle.length)
  }
  return out
}

function selectionKeyFromChapter(chapter) {
  if (!chapter) return 'empty'
  if (chapter.selectedVersionId) return `version:${chapter.selectedVersionId}`
  if (chapter.original) return 'original'
  return 'empty'
}

/** Resolve explicit review intent consistently across new and legacy entries. */
export function resolveReviewAction(input = {}, allowRewrite = false) {
  const { action, revise } = input
  if (revise !== undefined && typeof revise !== 'boolean') {
    throw new WorkshopError('invalid-input', 'revise 必须是布尔值。')
  }
  if (action !== undefined && !['review', 'revise', 'rewrite', 'annotate'].includes(action)) {
    throw new WorkshopError('invalid-input', 'action 必须是 review、revise、rewrite 或 annotate。')
  }
  if (action !== undefined && revise !== undefined && action !== (revise ? 'revise' : 'review')) {
    throw new WorkshopError('invalid-input', 'action 与 revise 冲突；请只指定 action，或传入一致的旧版布尔参数。')
  }
  if (action === 'rewrite' && !allowRewrite) {
    throw new WorkshopError('invalid-input', '此审稿入口不支持整章重写，请使用已有的重写入口。')
  }
  return action ?? (revise === true ? 'revise' : 'review')
}

const REVIEW_SYSTEM = [
  '你是中文小说工作室的审稿/改稿编辑。只做有原文证据的有限审读与可选局部修订；不重写故事、不改主线、不添加新设定。',
  '审读时分开看：人物动机与口吻（旁白与人物对白不同）、情节因果与选择的后果、设定/时间/人物知情一致性、读者信息释放与读感、节奏、重复与机械表达。',
  '个人风格偏好只能作为建议，不能当成硬错；不要输出 AI 检测分数、等级或“AI 率”。问题必须引用原文片段；没有证据就少说或不說。',
  '修订时保留原叙述视角、人物口吻、本书文风与作者批准的关键约束；只改必要的地方，保留原文的优点与章内重要情节。',
  '只输出一个 JSON 对象，不要 Markdown 代码围栏，不要解释。',
].join('\n')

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

function compact(value, max) {
  const text = String(value ?? '')
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function locateReaderQuote(segments, quote) {
  if (!quote) return null
  for (const segment of segments) {
    const start = segment.text.indexOf(quote)
    if (start >= 0) return { segment, quote, start, end: start + quote.length }
  }
  // Recover a unique continuous range when the model only omits paragraph breaks.
  const breaks = /[^\S\n]*\n\s*/g
  const needle = quote.replace(breaks, '')
  if (!needle) return null
  let match = null
  for (const segment of segments) {
    const removed = []
    let removedLength = 0
    const flat = segment.text.replace(breaks, (gap, offset) => {
      removed.push({ offset: offset - removedLength, length: gap.length })
      removedLength += gap.length
      return ''
    })
    if (!removed.length) continue
    const index = flat.indexOf(needle)
    if (index < 0) continue
    if (match || flat.indexOf(needle, index + 1) >= 0) return null
    const originalOffset = position => position + removed.reduce((sum, gap) =>
      sum + (gap.offset <= position ? gap.length : 0), 0)
    const start = originalOffset(index)
    const end = originalOffset(index + needle.length - 1) + 1
    match = { segment, quote: segment.text.slice(start, end), start, end }
  }
  return match?.quote.includes('\n') ? match : null
}

function clampText(value, max) {
  const text = normalizeText(value ?? '').trim()
  return text.length > max ? text.slice(0, max) : text
}

/**
 * Normalize an author selection against the exact bound text.
 * Accepts {start,end,quote?} (preferred), [start,end], a quote string, or
 * {quote}/{text} alone (must occur exactly once). Offsets are zero-based,
 * half-open character offsets in the normalized text.
 */
export function normalizeAnnotationSelection(raw, text) {
  if (raw === undefined || raw === null || raw === '') return null
  const source = normalizeText(text || '')
  let start
  let end
  let quote = ''
  if (typeof raw === 'string') {
    quote = normalizeText(raw).trim()
  } else if (Array.isArray(raw) && raw.length >= 2) {
    start = Number(raw[0])
    end = Number(raw[1])
  } else if (typeof raw === 'object') {
    const rawQuote = raw.quote ?? raw.text
    quote = typeof rawQuote === 'string' ? normalizeText(rawQuote) : ''
    if (raw.start !== undefined && raw.start !== null) start = Number(raw.start)
    if (raw.end !== undefined && raw.end !== null) end = Number(raw.end)
  } else {
    throw new WorkshopError('invalid-input', 'selection 必须是 {start,end,quote?} 对象、[start,end] 或引句字符串。')
  }
  if (start !== undefined || end !== undefined) {
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > source.length || end <= start) {
      throw new WorkshopError('invalid-input', `选区范围不合法（start=${start}，end=${end}，当前正文 ${source.length} 字）；未创建旁批。`)
    }
    const slice = source.slice(start, end)
    if (quote) {
      if (slice === quote || slice.trim() === quote.trim()) {
        quote = slice
      } else {
        const inner = allIndexes(slice, quote)
        if (inner.length === 1) {
          start += inner[0]
          end = start + quote.length
        } else {
          throw new WorkshopError('invalid-input', 'selection 的 quote 与绑定正文的 start/end 不一致，无法确认选段；未创建旁批。')
        }
      }
    } else {
      quote = slice
    }
  } else {
    quote = quote.trim()
    if (!quote) throw new WorkshopError('invalid-input', 'selection 为空或缺少可定位的引句。')
    if (quote.length > 2000) throw new WorkshopError('invalid-input', 'selection 引句过长，请提供 start/end。')
    const hits = allIndexes(source, quote)
    if (hits.length !== 1) {
      throw new WorkshopError('invalid-input', hits.length === 0
        ? 'selection 引句在绑定正文中找不到；未创建旁批。'
        : `selection 引句在绑定正文中出现 ${hits.length} 次，无法确定选区；请提供 start/end。`)
    }
    start = hits[0]
    end = start + quote.length
  }
  return { start, end, quote: source.slice(start, end), chars: end - start }
}

function resolveAnnotationAnchorMode(input, selection, targetParagraphs) {
  const explicit = typeof input?.anchorMode === 'string' ? input.anchorMode.trim() : ''
  if (explicit && !['selection', 'paragraph', 'chapter'].includes(explicit)) {
    throw new WorkshopError('invalid-input', 'anchorMode 只能是 selection、paragraph 或 chapter。')
  }
  if (explicit === 'selection' && !selection) throw new WorkshopError('invalid-input', 'anchorMode=selection 需要同时提供 selection。')
  if (explicit === 'paragraph' && (!Array.isArray(targetParagraphs) || targetParagraphs.length === 0)) {
    throw new WorkshopError('invalid-input', 'anchorMode=paragraph 需要同时提供 targetParagraphs。')
  }
  if (explicit) return explicit
  if (selection) return 'selection'
  if (Array.isArray(targetParagraphs) && targetParagraphs.length > 0) return 'paragraph'
  return 'chapter'
}

/**
 * Locate one annotation quote inside the bound text and compute:
 * - offset/start/end: the quote location in the source text
 * - anchorStart/anchorEnd: the exact range accept/edit-accept will replace
 *   (the selected range, the anchored paragraph, or the unique quote).
 * Never guesses when a whole-chapter or paragraph anchor is ambiguous.
 */
export function locateAnnotationAnchor(text, rawQuote, options = {}) {
  const source = normalizeText(text || '')
  const quote = clampText(rawQuote, 240)
  const mode = ['selection', 'paragraph', 'chapter'].includes(options.anchorMode) ? options.anchorMode : 'chapter'
  const result = {
    quote, offset: -1, start: null, end: null,
    anchorStart: null, anchorEnd: null, paragraph: null,
    quoteVerified: false, ambiguous: false, anchorNote: '',
  }
  if (!quote) {
    result.anchorNote = '没有可定位的原文引句。'
    return result
  }
  if (mode === 'selection') {
    const selection = options.selection
    if (!selection || !Number.isInteger(selection.start) || !Number.isInteger(selection.end)) {
      result.anchorNote = '缺少可用的选区范围。'
      return result
    }
    const a = Math.max(0, selection.start)
    const b = Math.min(source.length, selection.end)
    result.anchorStart = a
    result.anchorEnd = b
    const slice = source.slice(a, b)
    const hits = allIndexes(slice, quote)
    if (hits.length === 0) {
      result.anchorNote = '引句未出现在绑定的选区内。'
      return result
    }
    const offset = a + hits[0]
    result.offset = offset
    result.start = offset
    result.end = offset + quote.length
    result.quoteVerified = true
    return result
  }
  const entries = ordinalEntries(source)
  if (mode === 'paragraph') {
    const allowed = new Set((options.paragraphOrdinals || []).map(Number).filter(Number.isInteger))
    if (allowed.size === 0) {
      result.anchorNote = '缺少可用的目标段落。'
      return result
    }
    const hint = Number(options.parsedParagraph)
    const candidates = []
    for (const entry of entries) {
      if (!allowed.has(entry.ordinal)) continue
      if (!entry.text.includes(quote)) continue
      candidates.push(entry)
    }
    let chosen = null
    if (Number.isInteger(hint) && candidates.some(entry => entry.ordinal === hint)) {
      chosen = candidates.find(entry => entry.ordinal === hint)
    } else if (candidates.length === 1) {
      chosen = candidates[0]
    } else if (candidates.length > 1) {
      result.ambiguous = true
      result.anchorNote = `引句在所选段落中出现于 ${candidates.map(entry => entry.ordinal).join('、')} 段，无法确定要改的段落；请重新定位到显式范围。`
      return result
    }
    if (!chosen) {
      result.anchorNote = '引句未出现在所选段落中。'
      return result
    }
    const inner = chosen.text.indexOf(quote)
    const offset = chosen.start + inner
    result.offset = offset
    result.start = offset
    result.end = offset + quote.length
    result.anchorStart = chosen.start
    result.anchorEnd = chosen.end
    result.paragraph = chosen.ordinal
    result.quoteVerified = true
    return result
  }
  const hits = allIndexes(source, quote)
  if (hits.length === 0) {
    result.anchorNote = '引句在当前正文中找不到（可能正文已改动）。'
    return result
  }
  if (hits.length > 1) {
    result.ambiguous = true
    result.anchorNote = `引句在当前正文中出现 ${hits.length} 处，无法确定要改哪一处；请重新定位到显式范围或更长的唯一引句。`
    return result
  }
  result.offset = hits[0]
  result.start = hits[0]
  result.end = hits[0] + quote.length
  result.anchorStart = result.start
  result.anchorEnd = result.end
  result.quoteVerified = true
  return result
}

function normalizeAnnotationDimension(value, fallback = 'custom') {
  if (typeof value !== 'string') return fallback
  const text = value.trim()
  if (DEEP_DIMENSION_BY_ID.has(text)) return text
  if (DEEP_DIMENSION_BY_LABEL.has(text)) return DEEP_DIMENSION_BY_LABEL.get(text)
  if (REVIEW_DIMENSIONS.includes(text)) return text
  return fallback
}

function dimensionBrief(id) {
  const item = DEEP_DIMENSION_BY_ID.get(id)
  return item ? item.label : id
}

function compactDimensionList(dimensions) {
  return dimensions.map(id => `${dimensionBrief(id)}（${id}）：${DIMENSION_HINTS[id] || ''}`).join('\n')
}

export function createReviewService({ store, models, blueprint, feedback, runner, reviewEvidence = null }) {
  const locks = new KeyedMutex()
  const active = new Map()
  const activeByWork = new Map()
  const waiters = new Map()
  const jobsFile = workId => `${store.workDir(workId)}/reviews/jobs.json`
  const settingsFile = workId => `${store.workDir(workId)}/reviews/settings.json`

  function getOptions() {
    return getReviewOptions()
  }

  async function getReviewSettings(workId) {
    return cleanReviewSettings(await readJson(settingsFile(workId), null))
  }

  /**
   * Save the author's explicit deep-review settings only. No timer, interval
   * runner or model call is created here: periodic review stays off unless the
   * author explicitly saves periodicEnabled=true, and even then it only runs
   * when the author (or UI) starts it.
   */
  async function saveReviewSettings(workId, input = {}) {
    await store.getWork(workId)
    const current = await getReviewSettings(workId)
    const allowed = ['periodicEnabled', 'dimensions', 'perspective', 'customPerspective', 'scopeType', 'volumeId', 'startChapterId', 'endChapterId', 'chapterStep', 'readingPosition']
    const merged = { ...current }
    for (const key of allowed) {
      if (input && Object.prototype.hasOwnProperty.call(input, key)) merged[key] = input[key]
    }
    const next = cleanReviewSettings({ ...merged, updatedAt: nowIso() })
    if (next.perspective === 'custom' && !next.customPerspective.trim()) {
      throw new WorkshopError('invalid-input', 'perspective=custom 需要同时提供 customPerspective 说明。')
    }
    await writeJsonAtomic(settingsFile(workId), next)
    return next
  }

  function notifyWaiters(jobId) {
    const set = waiters.get(jobId)
    if (!set || set.size === 0) return
    waiters.delete(jobId)
    for (const wake of [...set]) wake()
  }

  function registerWake(jobId, ms) {
    let timer = null
    let wake
    const promise = new Promise(resolve => {
      let settled = false
      wake = () => {
        if (settled) return
        settled = true
        if (timer) clearTimeout(timer)
        const set = waiters.get(jobId)
        if (set) {
          set.delete(wake)
          if (set.size === 0) waiters.delete(jobId)
        }
        resolve()
      }
      timer = setTimeout(wake, Math.max(1, ms))
      timer.unref?.()
      let set = waiters.get(jobId)
      if (!set) { set = new Set(); waiters.set(jobId, set) }
      set.add(wake)
    })
    return { promise, cancel: () => wake() }
  }

  async function readJobs(workId) {
    const raw = await readJson(jobsFile(workId), null)
    return raw && Array.isArray(raw.jobs) ? raw.jobs : []
  }

  async function writeJobs(workId, jobs) {
    await writeJsonAtomic(jobsFile(workId), { schemaVersion: 1, updatedAt: nowIso(), jobs: jobs.slice(-60) })
  }

  async function persist(job) {
    await locks.run(`review-jobs:${job.workId}`, async () => {
      const jobs = await readJobs(job.workId)
      const index = jobs.findIndex(item => item.jobId === job.jobId)
      job.updatedAt = nowIso()
      if (index >= 0) jobs[index] = job
      else jobs.push(job)
      await writeJobs(job.workId, jobs)
    })
  }

  function publicJob(job) {
    if (!job) return null
    return JSON.parse(JSON.stringify(job))
  }

  async function outlineBlock(workId, chapterId) {
    try {
      const state = await blueprint.getState(workId, { includeTrialText: false, proposalLimit: 1, trialLimit: 1 })
      const outline = state?.blueprint?.chapterOutlines?.[chapterId] || null
      const approval = (state?.approvals || []).find(item => (item.chapterIds || []).includes(chapterId)) || null
      const outlineText = outline
        ? [['本章概要', outline.summary], ['本章目标', outline.goal], ['人物行动', outline.action], ['行动动机', outline.motivation],
          ['冲突', outline.conflict], ['因果', outline.causality], ['关系', outline.relationships], ['读者已知', outline.readerKnown],
          ['暂缓揭晓', outline.deferredReveal], ['必要承接', outline.continuity], ['章内约束', outline.constraints]]
          .filter(([, value]) => typeof value === 'string' && value.trim()).map(([label, value]) => `${label}：${value.trim()}`).join('\n')
        : '（本章暂无正式章纲）'
      return `${outlineText}${approval?.constraints ? `\n作者批准约束：${approval.constraints}` : ''}`
    } catch {
      return '（章纲读取失败；请按已有正文与作者要求审读，不假设未提供的设定）'
    }
  }

  function resolveDeepScope(opened, input, chapterId) {
    const ordered = (opened.chapters || []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.id).localeCompare(String(b.id)))
    if (ordered.length === 0) throw new WorkshopError('chapter-not-found', '这部作品还没有章节，无法审稿。')
    const indexOf = id => ordered.findIndex(item => item.id === id)
    const scopeType = input.scopeType === undefined || input.scopeType === null || input.scopeType === '' ? 'chapter' : String(input.scopeType).trim()
    if (!SCOPE_TYPE_BY_ID.has(scopeType)) {
      throw new WorkshopError('invalid-input', 'scopeType 只能是 chapter、range、volume、book 或 interval。')
    }
    let chapterStep = null
    let targets = []
    if (scopeType === 'chapter') {
      const id = input.startChapterId || chapterId
      if (!ordered.some(item => item.id === id)) throw new WorkshopError('chapter-not-found', `找不到章节：${id}`)
      targets = ordered.filter(item => item.id === id)
    } else if (scopeType === 'range') {
      const startId = input.startChapterId || chapterId
      const endId = input.endChapterId || startId
      const startIndex = indexOf(startId)
      const endIndex = indexOf(endId)
      if (startIndex < 0) throw new WorkshopError('chapter-not-found', `找不到范围起始章节：${startId}`)
      if (endIndex < 0) throw new WorkshopError('chapter-not-found', `找不到范围结束章节：${endId}`)
      if (startIndex > endIndex) throw new WorkshopError('invalid-input', '审稿范围的起始章节应在结束章节之前。')
      targets = ordered.slice(startIndex, endIndex + 1)
    } else if (scopeType === 'volume') {
      const current = ordered.find(item => item.id === chapterId) || null
      const volumeId = typeof input.volumeId === 'string' && input.volumeId.trim()
        ? input.volumeId.trim()
        : (current?.volumeId || current?.volume?.id || '')
      if (!volumeId) throw new WorkshopError('invalid-input', 'scopeType=volume 需要 volumeId（或当前章节属于某一卷）。')
      const known = (opened.volumes || []).some(volume => volume.id === volumeId) || ordered.some(item => (item.volumeId || item.volume?.id) === volumeId)
      targets = ordered.filter(item => (item.volumeId || item.volume?.id) === volumeId)
      if (!known) throw new WorkshopError('volume-not-found', `找不到卷：${volumeId}`)
      if (targets.length === 0) throw new WorkshopError('invalid-input', `卷 ${volumeId} 下没有章节，无法审稿。`)
    } else if (scopeType === 'book') {
      targets = ordered.slice()
    } else if (scopeType === 'interval') {
      const rawStep = input.chapterStep === undefined || input.chapterStep === null || input.chapterStep === '' ? 1 : Number(input.chapterStep)
      if (!Number.isInteger(rawStep) || rawStep < 1) throw new WorkshopError('invalid-input', 'chapterStep 必须是大于等于 1 的整数。')
      chapterStep = Math.min(rawStep, 200)
      const startIndex = input.startChapterId ? indexOf(input.startChapterId) : 0
      const endIndex = input.endChapterId ? indexOf(input.endChapterId) : ordered.length - 1
      if (startIndex < 0) throw new WorkshopError('chapter-not-found', `找不到间隔起始章节：${input.startChapterId}`)
      if (endIndex < 0) throw new WorkshopError('chapter-not-found', `找不到间隔结束章节：${input.endChapterId}`)
      if (startIndex > endIndex) throw new WorkshopError('invalid-input', '间隔审稿的起始章节应在结束章节之前。')
      for (let index = startIndex; index <= endIndex; index += chapterStep) targets.push(ordered[index])
    }
    if (targets.length === 0) throw new WorkshopError('invalid-input', '本次审稿范围没有章节。')
    return {
      scopeType,
      chapterStep,
      targets: targets.map(item => ({
        chapterId: item.id,
        title: item.title || item.id,
        order: item.order ?? null,
      })),
    }
  }

  async function normalizeReadingPosition(raw, targets, workId, singleChapterId, singleVersionId) {
    if (raw === undefined || raw === null) return null
    let chapterId = ''
    let paragraphRaw
    if (typeof raw === 'number' || (typeof raw === 'string' && /^\d+$/.test(raw.trim()))) {
      chapterId = targets[targets.length - 1].chapterId
      paragraphRaw = Number(raw)
    } else if (typeof raw === 'object' && !Array.isArray(raw)) {
      chapterId = typeof raw.chapterId === 'string' && raw.chapterId.trim() ? raw.chapterId.trim() : targets[targets.length - 1].chapterId
      paragraphRaw = raw.paragraphEnd ?? raw.paragraph ?? raw.endParagraph
    } else {
      throw new WorkshopError('invalid-input', 'readingPosition 必须是 {chapterId, paragraphEnd}。')
    }
    const target = targets.find(item => item.chapterId === chapterId)
    if (!target) {
      throw new WorkshopError('invalid-input', `readingPosition.chapterId 必须在本次审稿范围内（${targets.map(item => item.chapterId).join('、')}）。`)
    }
    let read
    try {
      read = await store.readChapterText(workId, chapterId, singleVersionId && chapterId === singleChapterId ? { versionId: singleVersionId } : {})
    } catch (error) {
      throw new WorkshopError('review-source-missing', `无法读取阅读位置所在章节「${target.title}」：${errorText(error)}`)
    }
    const text = normalizeText(read.text || '')
    const entries = ordinalEntries(text)
    if (entries.length === 0) throw new WorkshopError('review-empty-text', `阅读位置所在章节「${target.title}」没有正文。`)
    let requested = null
    let paragraphEnd
    if (paragraphRaw === undefined || paragraphRaw === null || paragraphRaw === '') {
      paragraphEnd = entries.length
    } else {
      const number = Number(paragraphRaw)
      if (!Number.isInteger(number) || number < 1) {
        throw new WorkshopError('invalid-input', 'readingPosition.paragraphEnd 必须是从 1 开始的段落序号。')
      }
      requested = number
      paragraphEnd = Math.min(number, entries.length)
    }
    const cutoff = entries[paragraphEnd - 1]
    return {
      chapterId,
      chapterTitle: target.title,
      paragraphEnd,
      totalParagraphs: entries.length,
      cutoffOffset: cutoff.end,
      clamped: requested !== null && requested > entries.length,
      requestedParagraphEnd: requested ?? entries.length,
    }
  }

  async function buildDeepConfig(input, opened, chapterId, singleRead, singleText, singleVersionKey) {
    const scope = resolveDeepScope(opened, input, chapterId)
    const rawPerspective = input.perspective === undefined || input.perspective === null || input.perspective === ''
      ? 'editor' : String(input.perspective).trim()
    if (!PERSPECTIVE_BY_ID.has(rawPerspective)) {
      throw new WorkshopError('invalid-input', 'perspective 只能是 general-reader、returning-reader、plot-reader、character-reader、editor 或 custom。')
    }
    const customPerspective = clampText(input.customPerspective || '', 400)
    if (rawPerspective === 'custom' && !customPerspective) {
      throw new WorkshopError('invalid-input', 'perspective=custom 需要同时提供 customPerspective 说明。')
    }
    let dimensions
    if (input.dimensions === undefined || input.dimensions === null) {
      dimensions = DEEP_REVIEW_DIMENSIONS.map(item => item.id)
    } else {
      if (!Array.isArray(input.dimensions)) throw new WorkshopError('invalid-input', 'dimensions 必须是维度 id 数组。')
      dimensions = []
      for (const raw of input.dimensions) {
        const id = normalizeDeepDimensionId(raw)
        if (!id) throw new WorkshopError('invalid-input', `未知深审维度：${typeof raw === 'string' ? raw : JSON.stringify(raw)}。可用维度见 getReviewOptions()。`)
        if (!dimensions.includes(id)) dimensions.push(id)
      }
      if (dimensions.length === 0) throw new WorkshopError('invalid-input', '至少选择一个深审维度。')
    }
    const targetIds = scope.targets.map(item => item.chapterId)
    const focusChapterId = input.chapterId && targetIds.includes(input.chapterId) ? input.chapterId : targetIds[0]
    let focusText = ''
    if (focusChapterId === chapterId && typeof singleText === 'string') focusText = singleText
    if (!focusText) {
      try {
        const read = await store.readChapterText(opened.work.id, focusChapterId, scope.targets.length === 1 && singleVersionKey ? { versionId: singleVersionKey } : {})
        focusText = normalizeText(read.text || '')
      } catch (error) {
        throw new WorkshopError('review-source-missing', `无法读取审稿范围章节「${focusChapterId}」：${errorText(error)}`)
      }
    }
    const selection = normalizeAnnotationSelection(input.selection, focusText)
    const rawParagraphs = Array.isArray(input.targetParagraphs) ? input.targetParagraphs : []
    const targetParagraphs = normalizeReviewParagraphs(rawParagraphs, focusText)
    if (rawParagraphs.length > 0 && targetParagraphs.length === 0) {
      throw new WorkshopError('invalid-input', 'targetParagraphs 在焦点章节中找不到有效段落。')
    }
    const readingPosition = await normalizeReadingPosition(
      input.readingPosition, scope.targets, opened.work.id,
      scope.targets.length === 1 ? scope.targets[0].chapterId : '', singleVersionKey || '',
    )
    return {
      scopeType: scope.scopeType,
      chapterStep: scope.chapterStep,
      targets: scope.targets,
      targetChapterIds: targetIds,
      focusChapterId,
      selection,
      targetParagraphs,
      dimensions,
      perspective: rawPerspective,
      perspectiveLabel: perspectiveLabelOf(rawPerspective),
      customPerspective,
      role: rawPerspective === 'editor' ? 'editor' : 'reader',
      readingPosition,
    }
  }

  async function buildPrompt(job, text, round, range, evidenceBlock = '') {
    const opened = await store.getWork(job.workId)
    const chapter = opened.chapters.find(item => item.id === job.chapterId)
    const outline = await outlineBlock(job.workId, job.chapterId)
    const revise = job.action === 'revise'
    const scope = range.scope
    const scopeNote = formatReviewScope(scope)
    const replaceMode = range.replacementMode
    const canReplace = replaceMode && range.allowedOrdinals.length > 0
    const paragraphsMode = revise && canReplace
    const issuesSchema = [{ dimension: '人物/对白/情节/因果/设定/读感/节奏/重复/其他', quote: '原文片段（≤80字，须能在本次提供的原文找到）', problem: '具体问题', suggestion: '局部修改建议' }]
    const schema = !revise || (replaceMode && !canReplace)
      ? { verdict: 'issues 或 pass', issues: issuesSchema }
      : (paragraphsMode
        ? { verdict: 'issues 或 pass', issues: issuesSchema, revisedParagraphs: [{ index: '全局段落序号（从 1 开始，只能修改本次可改段落）', text: '该段修订后的完整文字（不含段号标记）' }] }
        : { verdict: 'issues 或 pass', issues: [{ dimension: '同上维度之一', quote: '原文片段（≤80字，须能在本次提供的原文找到）', problem: '具体问题', suggestion: '局部修改建议' }], revisedText: '在保留原文优点与章内重要情节前提下完成必要局部修订后的完整正文；若无需修订留空字符串' })
    const rangeInstruction = paragraphsMode
      ? `【改稿范围：只用 revisedParagraphs 替换原文的指定段落】\n${range.explicitSelection
        ? `作者选中的段落：${job.targetParagraphs.join('、')}；本次可改段落：${range.allowedOrdinals.join('、')}。相邻段是必要邻文，仅供理解，不得修改。`
        : `正文超过单次处理上限（${MAX_REVIEW_TEXT} 字），${scopeNote}。本次可改段落：${range.allowedOrdinals.join('、')}；未提供的段落不得修改。`}${scope.omittedSelectedParagraphs?.length ? `\n本次未能提供作者选中的段落：${scope.omittedSelectedParagraphs.join('、')}（超出单次上限），不得修改。` : ''}\n其余段落必须原样保留；请返回 [{ index: 全局段号（按非空行从 1 起计）, text: 该段修订后的完整文字 }]，不要返回整章 revisedText，不要包含段号标记。`
      : (replaceMode && !canReplace
        ? `【改稿范围】正文单段超过本次可处理上限（${MAX_REVIEW_TEXT} 字），无法可靠定位改稿，本次只审不改；当前稿保留，请改用选段或拆分段落。`
        : '')
    const taskLine = '【任务】按维度检查并只列出有原文依据的具体问题，最多 6 条；每条给局部建议。不要把个人风格偏好当成硬错，不要编造原文没有的问题。' + (!revise
      ? ''
      : (paragraphsMode
        ? ' 然后只对可改段落给出必要的段落级修订，没有必要时 revisedParagraphs 留空数组；不要重写未提供的段落。'
        : (replaceMode ? ' 本次无法安全改稿，只报告问题。' : ' 然后在保留优点与重要情节的前提下给出必要修订；没有必要时把修订内容留空。')))
    const lines = [
      `【作品】《${opened.work.title}》`,
      `【章节】${chapter?.title || job.chapterId}（${job.chapterId}），起始绑定 ${job.startVersionId || '未知'}，本轮来源 ${range.sourceVersionId}，共 ${text.length} 字（本次提供 ${scope.providedChars} 字），第 ${round}/${job.rounds} 轮，任务：${revise ? '审读并按以下方式改稿' : '只审不改'}`,
      `【本次实际审读范围】${scopeNote}${scope.complete ? '' : '。未提供的正文不在本次审读范围，不得假定已审、引用或改动。'}`,
      `【本章章纲与约束】\n${outline}`,
      evidenceBlock || '',
      job.instructions ? `【作者本次审稿/改稿补充要求】\n${compact(job.instructions, 3000)}` : '',
      rangeInstruction,
      Array.isArray(job.preserveQuotes) && job.preserveQuotes.length > 0
        ? `【必须逐字保留的原文片段（不得改写、删除或移动得太远）】\n${job.preserveQuotes.map((quote, index) => `${index + 1}. ${compact(quote, 400)}`).join('\n')}`
        : '',
      `【待审正文】\n${scope.complete && scope.mode === 'full' ? '' : `【范围提示】${scopeNote}${scope.mode === 'selection' ? '；[段N·可改]/[段N·邻文勿改] 是范围标记，不属于正文' : '；[段N] 是段号标记，不属于正文'}。未提供的正文不得引用或改动。\n`}${range.promptText}`,
      taskLine,
      `【输出 JSON】\n${JSON.stringify(schema, null, 2)}`,
    ]
    return lines.filter(Boolean).join('\n\n')
  }

  function validateIssues(parsed, text, scope = null) {
    const issues = (Array.isArray(parsed?.issues) ? parsed.issues : []).slice(0, 6).map(item => {
      const quote = compact(String(item?.quote || '').trim(), 160)
      const offset = findOffsetInScope(text, quote, scope)
      return {
        dimension: REVIEW_DIMENSIONS.includes(item?.dimension) ? item.dimension : '其他',
        quote,
        problem: compact(String(item?.problem || '').trim(), 600),
        suggestion: compact(String(item?.suggestion || '').trim(), 600),
        quoteVerified: offset >= 0,
        ...(offset >= 0 ? { offset } : {}),
      }
    }).filter(item => item.problem || item.suggestion)
    const verdict = issues.length === 0 && (parsed?.verdict === 'pass' || issues.length === 0) ? 'pass' : 'issues'
    return { issues, verdict }
  }

  async function callReviewModel(job, controller, { system, prompt, maxTokens, round, kind = 'review' }) {
    job.callSeq = (Number(job.callSeq) || 0) + 1
    const seq = job.callSeq
    const requestId = `${job.jobId}:${seq}`
    const record = (result, error) => {
      const call = result?.call || error?.details?.call || null
      const requested = call?.requested || (result?.route ? { provider: result.route.provider, model: result.route.model, source: result.route.source || '' } : call?.route || null)
      const provider = requested?.provider || call?.provider || ''
      const model = requested?.model || call?.model || ''
      const usage = result?.usage || call?.usage || null
      const usageKnown = call?.usageKnown !== undefined
        ? call.usageKnown === true
        : Boolean(usage && Number.isFinite(usage.inputTokens) && Number.isFinite(usage.outputTokens))
      return {
        at: nowIso(), workId: job.workId, chapterId: job.chapterId, jobId: job.jobId,
        attempt: seq, requestId, stage: 'review', role: 'primary', round, kind,
        provider, model, source: requested?.source || call?.source || '',
        requested: requested ? { provider, model, source: requested.source || call?.source || '' } : undefined,
        hostConfirmed: false, hostActualModel: null,
        status: error ? (error.code === 'generation-cancelled' ? 'cancelled' : 'failed') : 'done',
        finishKind: result?.finishKind || call?.finishKind || null,
        usage, usageKnown,
        error: error ? errorInfo(error) : null,
      }
    }
    try {
      const result = await callStageModel({
        models, stage: 'review', recordStage: 'review', system, prompt, maxTokens,
        signal: controller.signal, modelOverride: job.modelOverride || undefined,
      })
      await store.appendUsageRecord(record(result, null)).catch(() => {})
      return result
    } catch (error) {
      await store.appendUsageRecord(record(null, error)).catch(() => {})
      throw error
    }
  }

  // ---------------------------------------------------------------------------
  // B7-11: version-bound inline annotations (逐条旁批)
  // ---------------------------------------------------------------------------

  function buildAnnotationPrompt(job, text, chapterTitle) {
    const selection = job.selection
    const mode = job.anchorMode
    const kind = job.annotationKind
    let editable
    let rangeInstruction
    let markedText
    if (mode === 'selection') {
      const a = selection.start
      const b = selection.end
      editable = text.slice(a, b)
      const contextBefore = text.slice(Math.max(0, a - 600), a)
      const contextAfter = text.slice(b, Math.min(text.length, b + 600))
      markedText = [
        contextBefore ? `（选段前文，仅供理解，勿改）\n${contextBefore}\n` : '',
        `【选段开始｜只改这里｜字符 ${a}–${b}】\n${editable}\n【选段结束】`,
        contextAfter ? `\n（选段后文，仅供理解，勿改）\n${contextAfter}` : '',
      ].join('')
      rangeInstruction = [
        `【本次锚定范围：作者选段】字符 ${a}–${b}（共 ${b - a} 字）。`,
        `每条 issue 的 quote 必须逐字来自【选段开始】与【选段结束】之间的原文。`,
        job.annotationKind === 'annotate'
          ? '只给批注：replacementText 必须为空字符串。'
          : 'replacementText 必须是替换整个选段的完整文字（只写替换后的选段本身，不含选段前后文与标记）；没有必要时留空字符串。多条意见时每条意见都针对同一个选段给出一个可选替换稿。',
      ].join('\n')
    } else if (mode === 'paragraph') {
      const built = buildReviewScope(text, { targetParagraphs: job.targetParagraphs, maxChars: MAX_REVIEW_TEXT })
      editable = built.text
      markedText = built.text
      rangeInstruction = [
        `【本次锚定范围：指定段落】作者选中段落：${job.targetParagraphs.join('、')}；[段N·可改] 为可改段落，[段N·邻文勿改] 与未提供的段落仅供理解，不得改动。`,
        '每条 issue 的 quote 必须逐字来自某个 [段N·可改] 段落。',
        job.annotationKind === 'annotate'
          ? '只给批注：replacementText 必须为空字符串。'
          : 'replacementText 必须是该 issue 所针对的那个可改段落的完整修订段（不含 [段N] 标记与段号，不含其他段落）；没有必要时留空字符串。请同时返回 paragraph（从 1 开始的全局非空段落序号，仅限可改段落）。',
      ].join('\n')
    } else {
      const built = buildReviewScope(text, { maxChars: MAX_REVIEW_TEXT })
      editable = built.text
      markedText = built.text
      rangeInstruction = [
        `【本次锚定范围：整章定位，逐条仅替换引句】正文${built.scope.complete ? '完整提供' : `超过单次上限，只提供 ${formatReviewScope(built.scope)}`}。`,
        '每条 issue 的 quote 必须逐字出现在本次提供的正文里，且只应指向一个唯一位置（避免在正文中重复出现的短句；必要时多引几个字）。',
        job.annotationKind === 'annotate'
          ? '只给批注：replacementText 必须为空字符串。'
          : 'replacementText 只写替换该条 quote 那一小段引句的局部文字（不是整章、不是整段）；没有必要时留空字符串。',
      ].join('\n')
    }
    const schema = {
      verdict: 'issues 或 pass',
      issues: [{
        dimension: `以下维度 id 之一：${DEEP_REVIEW_DIMENSIONS.map(item => item.id).join(' / ')}`,
        quote: '原文片段（逐字摘自锚定范围，≤80字）',
        problem: '具体问题',
        suggestion: '局部修改建议',
        replacementText: job.annotationKind === 'annotate' ? '必须为空字符串' : '仅本次锚定范围的修订文字；无必要时为空字符串',
        ...(mode === 'paragraph' ? { paragraph: '该条对应的全局非空段落序号（仅限可改段落）' } : {}),
      }],
    }
    return [
      `【作品】《${(job.workTitle || '').trim() || '未命名'}》`,
      `【章节】${chapterTitle}（${job.chapterId}），绑定版本 ${job.startVersionId}，共 ${text.length} 字（本次提供 ${editable.length} 字），只生成旁批，不改稿。`,
      `【旁批意图】${ANNOTATION_KIND_GUIDES[kind] || ANNOTATION_KIND_GUIDES.annotate}`,
      rangeInstruction,
      job.instructions ? `【作者补充要求】\n${compact(job.instructions, 3000)}` : '',
      Array.isArray(job.preserveQuotes) && job.preserveQuotes.length > 0
        ? `【必须逐字保留的原文片段（修订文字不得改写、删除或移动）】\n${job.preserveQuotes.map((quote, index) => `${index + 1}. ${compact(quote, 400)}`).join('\n')}`
        : '',
      '【任务】只列出有原文依据、可单独定位和采纳的具体问题，最多 6 条；每条给局部建议。没有必要时 verdict 用 pass 且 issues 为空数组。',
      `【待审正文】\n${markedText}`,
      `【输出 JSON】\n${JSON.stringify(schema, null, 2)}`,
    ].filter(Boolean).join('\n\n')
  }

  function validateAnnotationIssues(parsed, job, text) {
    const rawIssues = (Array.isArray(parsed?.issues) ? parsed.issues : []).slice(0, 6)
    const issues = []
    for (const item of rawIssues) {
      const located = locateAnnotationAnchor(text, item?.quote, {
        anchorMode: job.anchorMode,
        selection: job.selection,
        paragraphOrdinals: job.targetParagraphs,
        parsedParagraph: item?.paragraph ?? item?.paragraphIndex ?? item?.index,
      })
      const problem = compact(String(item?.problem || '').trim(), 600)
      const suggestion = compact(String(item?.suggestion || '').trim(), 600)
      if (!problem && !suggestion) continue
      const rawReplacement = typeof item?.replacementText === 'string' ? normalizeText(item.replacementText).trim() : ''
      const replacementText = job.annotationKind === 'annotate' ? '' : (rawReplacement.length > 4000 ? rawReplacement.slice(0, 4000) : rawReplacement)
      const id = `an_${String(issues.length + 1).padStart(2, '0')}_${randomShortId(3)}`
      const anchorText = located.anchorStart !== null && located.anchorEnd !== null && located.anchorStart >= 0
        ? text.slice(located.anchorStart, located.anchorEnd)
        : ''
      issues.push({
        id,
        annotationId: id,
        dimension: normalizeAnnotationDimension(item?.dimension, 'custom'),
        quote: located.quote,
        offset: located.offset,
        start: located.start,
        end: located.end,
        anchorStart: located.anchorStart,
        anchorEnd: located.anchorEnd,
        anchorText,
        ...(located.paragraph !== null ? { paragraph: located.paragraph } : {}),
        quoteVerified: located.quoteVerified,
        ambiguous: located.ambiguous === true,
        anchorNote: located.anchorNote || '',
        sourceVersionId: job.startVersionId,
        problem,
        suggestion,
        replacementText,
        disposition: 'pending',
        stale: false,
        needsRelocation: located.quoteVerified !== true,
        annotationKind: job.annotationKind,
        anchorMode: job.anchorMode,
        createdAt: nowIso(),
      })
    }
    const verdict = issues.length === 0 ? 'pass' : 'issues'
    return { issues, verdict }
  }

  async function finishReview(job, controller, cancelledMessage, execute) {
    try {
      await execute()
      job.status = 'done'
      job.finishedAt = nowIso()
      await persist(job)
    } catch (error) {
      const info = errorInfo(error)
      if (controller.signal.aborted || info.code === 'generation-cancelled') {
        job.status = 'cancelled'
        job.error = { code: 'cancelled', message: cancelledMessage }
      } else {
        job.status = 'failed'
        job.error = { code: info.code, message: info.message || errorText(error) }
      }
      job.finishedAt = nowIso()
      await persist(job).catch(() => {})
    } finally {
      active.delete(job.jobId)
      if (activeByWork.get(job.workId) === job.jobId) activeByWork.delete(job.workId)
      notifyWaiters(job.jobId)
    }
  }

  async function runAnnotateJob(job, controller) {
    return finishReview(job, controller, '旁批已停止；已生成的残稿与旧稿都保留。', async () => {
      job.status = 'running'
      job.currentRound = 1
      job.updatedAt = nowIso()
      await persist(job)
      const read = await store.readChapterText(job.workId, job.chapterId, { versionId: job.startVersionId })
      const text = normalizeText(read.text || '')
      if (!text.trim()) throw new WorkshopError('review-empty-text', '章节没有正文，无法生成旁批。')
      const actualSource = versionKeyOf(read)
      if (actualSource !== job.startVersionId) {
        throw new WorkshopError('review-source-missing', `无法确认旁批绑定的版本（期望 ${job.startVersionId}，实际 ${actualSource || '未知'}），当前稿保留。`)
      }
      job.reviewedVersionId = actualSource
      job.reviewedSource = read.source || 'version'
      job.resultVersionId = actualSource
      const prompt = buildAnnotationPrompt(job, text, read.chapter?.title || job.chapterId)
      const result = await callReviewModel(job, controller, {
        system: ANNOTATE_SYSTEM, prompt, maxTokens: 6000, round: 1, kind: 'annotation',
      })
      let parsed
      try {
        parsed = parseJsonObject(result.text, 'review-format')
      } catch (error) {
        job.roundsHistory.push({
          round: 1, at: nowIso(), status: 'failed', error: errorInfo(error), route: result.route, usage: result.usage || null,
          sourceVersionId: actualSource, source: read.source || 'version', kind: 'annotation',
        })
        throw error
      }
      const { issues, verdict } = validateAnnotationIssues(parsed, job, text)
      job.issues = issues
      job.verdict = verdict
      job.roundsHistory.push({
        round: 1, at: nowIso(), status: 'review-only', verdict, issues, route: result.route, usage: result.usage || null,
        sourceVersionId: actualSource, source: read.source || 'version', kind: 'annotation',
        revised: false, savedVersionId: null, rejectedReason: '', changedOrdinals: [],
        selection: job.selection, annotationKind: job.annotationKind, anchorMode: job.anchorMode,
      })
    })
  }

  // ---------------------------------------------------------------------------
  // B7-12: on-demand deep review and simulated readers (review-only)
  // ---------------------------------------------------------------------------

  function deepChapterScope(job, item) {
    const text = item.text
    const entries = ordinalEntries(text)
    const focus = job.focusChapterId === item.chapterId
    if (focus && job.selection) {
      const a = Math.max(0, job.selection.start)
      const b = Math.min(text.length, job.selection.end)
      const overlapping = entries.filter(entry => entry.end > a && entry.start < b)
      const paragraphStart = overlapping[0]?.ordinal || 1
      const paragraphEnd = overlapping[overlapping.length - 1]?.ordinal || paragraphStart
      const scope = {
        mode: 'selection',
        focus: 'selection',
        complete: true,
        totalChars: text.length,
        totalParagraphs: entries.length,
        providedChars: b - a,
        ranges: [{ start: a, end: b, paragraphStart, paragraphEnd }],
        paragraphs: overlapping.map(entry => entry.ordinal),
        completeParagraphs: overlapping.filter(entry => entry.start >= a && entry.end <= b).map(entry => entry.ordinal),
        requestedParagraphs: [],
        omittedSelectedParagraphs: [],
      }
      return {
        scope,
        promptText: text.slice(a, b),
        paragraphStart,
        paragraphEnd,
        omittedParagraphs: [],
        displayLabel: `作者选区 字符 ${a}–${b}（第 ${paragraphStart}–${paragraphEnd} 段）`,
      }
    }
    if (focus && job.targetParagraphs.length > 0) {
      const built = buildReviewScope(text, { targetParagraphs: job.targetParagraphs, maxChars: MAX_REVIEW_TEXT })
      const scope = built.scope
      const included = new Set(scope.paragraphs || [])
      const omitted = job.targetParagraphs.filter(ordinal => !included.has(ordinal))
      const sorted = (scope.paragraphs || []).slice().sort((left, right) => left - right)
      return {
        scope,
        promptText: built.text,
        paragraphStart: sorted[0] || 1,
        paragraphEnd: sorted[sorted.length - 1] || 1,
        omittedParagraphs: omitted,
        displayLabel: `指定段落 ${job.targetParagraphs.join('、')}；实际提供段落 ${sorted.join('、') || '无'}（含邻文上下文）；${formatReviewScope(scope)}`,
      }
    }
    const built = buildReviewScope(text, { maxChars: MAX_REVIEW_TEXT })
    const included = new Set(built.scope.paragraphs || [])
    const omitted = entries.filter(entry => !included.has(entry.ordinal)).map(entry => entry.ordinal)
    const sorted = (built.scope.paragraphs || []).slice().sort((left, right) => left - right)
    return {
      scope: built.scope,
      promptText: built.text,
      paragraphStart: sorted[0] || 1,
      paragraphEnd: sorted[sorted.length - 1] || 1,
      omittedParagraphs: omitted,
      displayLabel: formatReviewScope(built.scope),
    }
  }

  function validateDeepIssues(parsed, { text, scope, chapterId, chapterTitle, sourceVersionId, job, limit = 8 }) {
    const selected = new Set(job.dimensions)
    const out = []
    const rawList = Array.isArray(parsed?.issues) ? parsed.issues : []
    for (const item of rawList.slice(0, limit)) {
      const rawDimension = typeof item?.dimension === 'string' ? item.dimension.trim() : ''
      let dimension = rawDimension ? normalizeDeepDimensionId(rawDimension) : job.dimensions[0]
      if (!dimension) continue
      if (!selected.has(dimension)) continue
      const quote = clampText(item?.quote, 240)
      const problem = compact(String(item?.problem || '').trim(), 600)
      const suggestion = compact(String(item?.suggestion || '').trim(), 600)
      if (!problem && !suggestion) continue
      const offset = quote ? findOffsetInScope(text, quote, scope) : -1
      const id = `di_${String(out.length + 1).padStart(2, '0')}_${randomShortId(3)}`
      out.push({
        id,
        dimension,
        dimensionLabel: dimensionBrief(dimension),
        quote,
        offset,
        start: offset >= 0 ? offset : null,
        end: offset >= 0 ? offset + quote.length : null,
        quoteVerified: offset >= 0,
        problem,
        suggestion,
        chapterId,
        chapterTitle,
        sourceVersionId,
      })
    }
    return out
  }

  function buildDeepEditorPrompt(job, item, scopeInfo, outline, evidenceBlock) {
    const schema = {
      verdict: 'issues 或 pass',
      issues: [{
        dimension: `以下维度 id 之一（只选作者所选维度）：${job.dimensions.join(' / ')}`,
        quote: '原文片段（≤80字，须能在本次提供的原文逐字找到）',
        problem: '具体问题（说明依据）',
        suggestion: '可执行的局部修改建议',
      }],
    }
    const scopeNote = scopeInfo.scope.complete
      ? ''
      : ' 未提供的正文不在本次审读范围，不得假定已审、引用或给出已审结论；请在问题中只针对已提供部分。'
    const lines = [
      '【任务】深度审读（编辑视角，只审不改）：只报告问题，不创建、不选中、不改写任何正文版本。',
      `【作品】《${job.workTitle || ''}》`,
      `【范围】scopeType=${job.scopeType}；计划审读 ${job.targetChapterIds.length} 章：${job.targetChapters.map(target => `${target.title}（${target.chapterId}）`).join('、')}；本次处理「${item.title}」（${item.chapterId}），来源版本 ${item.versionId}。`,
      `【本次实际审读范围】${scopeInfo.displayLabel}。${scopeNote}`,
      `【只审以下维度（作者只选了这些；不得输出未选维度）】\n${compactDimensionList(job.dimensions)}`,
      '【审稿视角】编辑（证据式深审：可参考本章章纲与前章证据核对承接、人物所知与因果；不能把未提供的后文当成已发生事实）',
      `【本章章纲与约束】\n${outline}`,
      evidenceBlock || '',
      job.instructions ? `【作者补充要求】\n${compact(job.instructions, 3000)}` : '',
      `【本章待审正文】\n${scopeInfo.scope.mode === 'selection' && scopeInfo.scope.focus === 'selection'
        ? `（仅审作者选区，字符 ${job.selection.start}–${job.selection.end}；范围外正文未提供）\n`
        : ''}${scopeInfo.promptText}`,
      '【任务】只按所选维度列出有原文依据的具体问题，最多 8 条；每条给可执行建议。个人风格偏好只能作为建议，不当成硬错；不要编造原文没有的问题；没有证据就少说或留空。',
      `【输出 JSON】\n${JSON.stringify(schema, null, 2)}`,
    ]
    return lines.filter(Boolean).join('\n\n')
  }

  function stringList(value, max = 6, maxLength = 400) {
    const source = Array.isArray(value) ? value : (typeof value === 'string' && value.trim() ? [value] : [])
    const out = []
    for (const item of source) {
      let text = ''
      if (typeof item === 'string') text = item
      else if (item && typeof item === 'object') {
        text = item.text ?? item.note ?? item.item ?? item.description ?? item.quote ?? item.value ?? ''
      }
      text = clampText(text, maxLength)
      if (!text || out.includes(text)) continue
      out.push(text)
      if (out.length >= max) break
    }
    return out
  }

  function normalizeReaderReport(parsed, job, readSegments, readText, cutoff) {
    const raw = parsed?.readerReport && typeof parsed.readerReport === 'object'
      ? parsed.readerReport
      : (parsed?.report && typeof parsed.report === 'object' ? parsed.report : {})
    const basis = []
    const rawBasis = Array.isArray(raw.basis) ? raw.basis : (Array.isArray(raw.bases) ? raw.bases : [])
    for (const item of rawBasis.slice(0, 8)) {
      let text = ''
      let quote = ''
      if (typeof item === 'string') {
        text = clampText(item, 400)
      } else if (item && typeof item === 'object') {
        text = clampText(item.text ?? item.note ?? item.reason ?? item.basis ?? '', 400)
        quote = clampText(item.quote ?? '', 200)
      }
      if (!text && quote) text = `依据原文：“${quote}”`
      if (!text) continue
      const located = locateReaderQuote(readSegments, quote)
      basis.push({ text, quote: located?.quote ?? quote, quoteVerified: Boolean(located) })
      if (basis.length >= 8) break
    }
    const report = {
      perspective: job.perspective,
      perspectiveLabel: job.perspectiveLabel,
      customPerspective: job.customPerspective || '',
      simulated: true,
      readingPosition: job.readingPosition
        ? { chapterId: job.readingPosition.chapterId, paragraphEnd: job.readingPosition.paragraphEnd }
        : null,
      cutoff: {
        chapterId: cutoff.chapterId,
        chapterTitle: cutoff.chapterTitle,
        paragraphStart: 1,
        paragraphEnd: cutoff.paragraphEnd,
        offset: cutoff.offset,
        chars: readText.length,
        partial: cutoff.partial === true,
        reduced: cutoff.reduced === true,
        description: `读至「${cutoff.chapterTitle}」第 ${cutoff.paragraphEnd} 段末（共提供 ${readSegments.length} 章 / ${readText.length} 字）`,
      },
      basedOnChapters: readSegments.map(segment => ({
        chapterId: segment.chapterId, chapterTitle: segment.title, versionId: segment.versionId,
        paragraphStart: 1, paragraphEnd: segment.paragraphEnd,
      })),
      basis,
      priorExpectation: stringList(raw.priorExpectation ?? raw.prior_expectation ?? raw.expectationBefore),
      afterSurprise: stringList(raw.afterSurprise ?? raw.after_surprise ?? raw.surprise),
      missingClues: stringList(raw.missingClues ?? raw.missing_clues),
      expectations: stringList(raw.expectations ?? raw.expectation),
      nextWant: stringList(raw.nextWant ?? raw.next_want ?? raw.wantNext),
      confusion: stringList(raw.confusion ?? raw.confusions),
      disclaimer: READER_DISCLAIMER,
    }
    return report
  }

  function buildReaderPrompt(job, readSegments, cutoff, readText) {
    const schema = {
      verdict: 'issues 或 pass',
      issues: [{
        dimension: `以下维度 id 之一（只选作者所选维度）：${job.dimensions.join(' / ')}`,
        quote: '逐字摘自【已读正文】的原文片段（≤80字，优先取同一段；跨段保留原换行）',
        problem: '读者读到这里的具体感受或问题',
        suggestion: '可选的修改建议',
      }],
      readerReport: {
        basis: [{ quote: '支撑判断的单段已读原文片段，跨段保留原换行', note: '依据说明：读到这里知道了什么、为什么会这样判断' }],
        priorExpectation: ['读到这里之前对剧情/人物的期待（事前期待）'],
        afterSurprise: ['看到新信息后感到意外的地方（事后意外）'],
        expectations: ['读到这里形成的期待'],
        nextWant: ['接下来最想知道什么'],
        confusion: ['读到这里仍看不懂、困惑的地方'],
        missingClues: ['缺少哪些理解当前情节所必需的线索（若没有则留空）'],
      },
    }
    const perspectiveNote = job.perspective === 'custom'
      ? `自定义模拟读者视角：${job.customPerspective}`
      : ({
          'general-reader': '普通读者：第一次读这本书，没有前作知识，只凭目前读到的正文理解人物与情节。',
          'returning-reader': '原作老读者：熟悉已读前文的人物与设定，但对本次阅读截止点之后的内容一无所知；不得假定未提供的前情细节。',
          'plot-reader': '剧情读者：最关注悬念、因果、反转与接下来会发生什么。',
          'character-reader': '人物与感情戏读者：最关注人物动机、情绪、关系变化与感情戏的推进。',
        }[job.perspective] || '模拟读者')
    const chapterBlocks = readSegments.map((segment, index) => {
      const label = segment.paragraphEnd < segment.totalParagraphs || segment.partialWithinParagraph
        ? `（已读至第 ${segment.paragraphEnd} 段末${segment.partialWithinParagraph ? '，该段仅部分提供' : ''}）`
        : ''
      return `=== 第 ${index + 1} 段已读内容：${segment.title}（${segment.chapterId}）${label} ===\n${segment.text}`
    }).join('\n\n')
    return [
      `【角色】你是中文小说工作室的“${job.perspectiveLabel}”（模拟读者，perspective=${job.perspective}）。${perspectiveNote}`,
      `【模拟声明】${READER_DISCLAIMER} 你只能使用下面【已读正文】中截至阅读位置的信息；截止点之后的剧情、章纲、作者计划、人物设定表、前章摘要、编辑证据和全章摘要都没有提供给你，也不得假设或提及。`,
      `【作品】《${job.workTitle || ''}》`,
      `【阅读截止位置】${cutoff.description}。只提供截止点之前的正文；不得引用或猜测截止点之后的内容。`,
      `【只看的维度（只取作者所选）】\n${compactDimensionList(job.dimensions)}`,
      `【已读正文（仅此截止点之前）】\n${chapterBlocks}`,
      job.instructions ? `【作者补充要求】\n${compact(job.instructions, 3000)}` : '',
      '【任务】以该模拟读者的视角，说明读到这里有什么原文依据、事前期待是什么、看到新信息后哪里意外、现在接下来想知道什么、还有哪里看不懂或缺少必要线索。区分“事前期待 / 事后意外 / 缺少线索”，不要把它们混成一句。最多列出 8 条有原文依据的 issues（quote 必须逐字来自【已读正文】）。',
      `【输出 JSON】\n${JSON.stringify(schema, null, 2)}`,
    ].filter(Boolean).join('\n\n')
  }

  async function runEditorDeep(job, chapterData, coverage, controller) {
    const evidenceMap = {}
    let firstError = null
    let successes = 0
    let roundSeq = 0
    for (const item of chapterData) {
      if (controller.signal.aborted) throw new WorkshopError('generation-cancelled', '深审已停止。', { reason: 'author-cancel' })
      const base = { chapterId: item.chapterId, title: item.title }
      if (item.error) {
        coverage.failedRanges.push({ ...base, error: item.error })
        coverage.uncoveredChapters.push({ ...base, reason: '章节读取失败' })
        if (!firstError) firstError = item.error
        continue
      }
      if (!item.text.trim()) {
        coverage.uncoveredChapters.push({ ...base, versionId: item.versionId, reason: '章节没有正文' })
        continue
      }
      if (item.source !== 'original' && !item.complete) {
        coverage.uncoveredChapters.push({ ...base, versionId: item.versionId, reason: '当前选中稿是残稿或不完整版本' })
        continue
      }
      let scopeInfo
      try {
        scopeInfo = deepChapterScope(job, item)
      } catch (error) {
        const info = errorInfo(error)
        coverage.failedRanges.push({ ...base, versionId: item.versionId, error: info })
        if (!firstError) firstError = info
        continue
      }
      let packet = null
      if (reviewEvidence && typeof reviewEvidence.collect === 'function') {
        try {
          packet = await reviewEvidence.collect(job.workId, item.chapterId, {
            text: item.text,
            visibleText: scopeInfo.promptText,
          })
        } catch {}
      }
      if (packet) evidenceMap[item.chapterId] = packet
      const outline = await outlineBlock(job.workId, item.chapterId)
      const prompt = buildDeepEditorPrompt(job, item, scopeInfo, outline, formatReviewEvidence(packet))
      roundSeq += 1
      let result
      let parsed
      try {
        result = await callReviewModel(job, controller, {
          system: DEEP_EDITOR_SYSTEM, prompt, maxTokens: 6000, round: roundSeq, kind: 'editor',
        })
        parsed = parseJsonObject(result.text, 'review-format')
      } catch (error) {
        const info = errorInfo(error)
        if (controller.signal.aborted || info.code === 'generation-cancelled') throw error
        coverage.failedRanges.push({ ...base, versionId: item.versionId, error: info })
        job.roundsHistory.push({
          round: roundSeq, at: nowIso(), status: 'failed', kind: 'editor', perspective: job.perspective,
          chapterId: item.chapterId, chapterTitle: item.title, sourceVersionId: item.versionId, error: info,
        })
        if (!firstError) firstError = info
        continue
      }
      const issues = validateDeepIssues(parsed, {
        text: item.text, scope: scopeInfo.scope, chapterId: item.chapterId, chapterTitle: item.title,
        sourceVersionId: item.versionId, job, limit: 8,
      })
      job.issues.push(...issues)
      job.roundsHistory.push({
        round: roundSeq, at: nowIso(), status: 'review-only', kind: 'editor', perspective: job.perspective,
        sourceVersionId: item.versionId, source: item.source, chapterId: item.chapterId, chapterTitle: item.title,
        reviewScope: scopeInfo.scope, issues, evidenceContext: packet, route: result.route, usage: result.usage || null,
        revised: false, savedVersionId: null, rejectedReason: '', changedOrdinals: [],
      })
      coverage.coveredChapters.push({
        ...base, versionId: item.versionId, paragraphsFrom: scopeInfo.paragraphStart, paragraphsTo: scopeInfo.paragraphEnd,
        complete: scopeInfo.omittedParagraphs.length === 0 && (scopeInfo.scope.complete === true || scopeInfo.scope.focus === 'selection'),
        chars: scopeInfo.scope.providedChars,
        ...(scopeInfo.omittedParagraphs.length > 0 ? { omittedParagraphs: scopeInfo.omittedParagraphs } : {}),
      })
      successes += 1
    }
    job.evidenceContext = { chapters: evidenceMap }
    if (successes === 0) {
      if (firstError?.code || firstError?.message) {
        throw new WorkshopError(firstError.code || 'review-failed', firstError.message || '深审失败，未得到可用结果。')
      }
      throw new WorkshopError('review-empty-text', '所选范围内没有可供审读的完整正文；当前稿保留。')
    }
  }

  async function runReaderDeep(job, chapterData, coverage, controller) {
    const requestedChapterId = job.readingPosition?.chapterId || chapterData[chapterData.length - 1]?.chapterId
    const cutoffIndex = chapterData.findIndex(item => item.chapterId === requestedChapterId)
    if (cutoffIndex < 0) throw new WorkshopError('invalid-input', 'readingPosition.chapterId 不在本次模拟阅读的章节中。')
    const cutoffChapter = chapterData[cutoffIndex]
    if (cutoffChapter.error) {
      coverage.failedRanges.push({ chapterId: cutoffChapter.chapterId, title: cutoffChapter.title, error: cutoffChapter.error })
      coverage.uncoveredChapters.push({ chapterId: cutoffChapter.chapterId, title: cutoffChapter.title, reason: '截止点所在章节读取失败，未进行模拟阅读' })
      coverage.coveredCount = 0
      throw new WorkshopError(cutoffChapter.error.code || 'review-failed', cutoffChapter.error.message || '阅读位置所在章节读取失败。')
    }
    if (!cutoffChapter.text.trim()) {
      coverage.uncoveredChapters.push({ chapterId: cutoffChapter.chapterId, title: cutoffChapter.title, reason: '截止点所在章节没有正文' })
      throw new WorkshopError('review-empty-text', '阅读位置所在章节没有正文，无法模拟阅读。')
    }
    const requestedParagraph = job.readingPosition?.paragraphEnd ?? cutoffChapter.entries.length
    const requestedCutoff = {
      chapterId: cutoffChapter.chapterId,
      chapterTitle: cutoffChapter.title,
      paragraphEnd: Math.min(requestedParagraph, cutoffChapter.entries.length),
    }
    requestedCutoff.reduced = requestedParagraph > cutoffChapter.entries.length
    if (requestedCutoff.reduced) {
      coverage.uncoveredChapters.push({
        chapterId: cutoffChapter.chapterId, title: cutoffChapter.title,
        reason: `readingPosition 第 ${requestedParagraph} 段超出本章实际 ${cutoffChapter.entries.length} 段，已按第 ${cutoffChapter.entries.length} 段末截止`,
      })
    }

    const readSegments = []
    let remaining = MAX_REVIEW_TEXT
    let actualCutoff = null
    let broken = false
    for (let index = 0; index < chapterData.length; index += 1) {
      const item = chapterData[index]
      const base = { chapterId: item.chapterId, title: item.title }
      if (broken) {
        coverage.uncoveredChapters.push({ ...base, reason: '前序章节未完整提供，未纳入本次模拟阅读' })
        continue
      }
      if (item.error) {
        coverage.failedRanges.push({ ...base, error: item.error })
        coverage.uncoveredChapters.push({ ...base, reason: '章节读取失败，模拟阅读停在此前' })
        broken = true
        continue
      }
      if (!item.text.trim()) {
        coverage.uncoveredChapters.push({ ...base, reason: '章节没有正文，模拟阅读停在此前' })
        broken = true
        continue
      }
      if (item.source !== 'original' && !item.complete) {
        coverage.uncoveredChapters.push({ ...base, versionId: item.versionId, reason: '当前选中稿是残稿或不完整版本，未纳入模拟阅读' })
        broken = true
        continue
      }
      if (remaining <= 0) {
        coverage.uncoveredChapters.push({ ...base, reason: '超出单次模拟阅读输入上限，未提供' })
        continue
      }
      const entries = item.entries
      const isCutoffChapter = item.chapterId === requestedCutoff.chapterId
      const allowedParagraphs = isCutoffChapter ? requestedCutoff.paragraphEnd : entries.length
      const allowedEnd = entries[allowedParagraphs - 1].end
      const allowedText = item.text.slice(0, allowedEnd)
      let includedText = ''
      let includedParagraphs = 0
      let partialWithinParagraph = false
      let partial = false
      if (allowedText.length <= remaining) {
        includedText = allowedText
        includedParagraphs = allowedParagraphs
        remaining -= allowedText.length
      } else {
        partial = true
        let fit = allowedParagraphs
        while (fit > 0 && entries[fit - 1].end > remaining) fit -= 1
        if (fit > 0) {
          includedText = item.text.slice(0, entries[fit - 1].end)
          includedParagraphs = fit
          remaining -= includedText.length
        } else if (remaining >= 20) {
          includedText = item.text.slice(0, remaining)
          includedParagraphs = 1
          partialWithinParagraph = true
          remaining = 0
        }
      }
      if (!includedText) {
        coverage.uncoveredChapters.push({ ...base, versionId: item.versionId, reason: '超出单次输入上限，正文未提供' })
        broken = true
        continue
      }
      readSegments.push({
        chapterId: item.chapterId, title: item.title, versionId: item.versionId,
        text: includedText, paragraphEnd: includedParagraphs, totalParagraphs: entries.length,
        partialWithinParagraph, isCutoffChapter,
      })
      const coveredInChapter = isCutoffChapter
        ? (partialWithinParagraph ? false : includedParagraphs >= requestedCutoff.paragraphEnd)
        : (includedParagraphs === entries.length)
      coverage.coveredChapters.push({
        ...base, versionId: item.versionId, paragraphsFrom: 1, paragraphsTo: includedParagraphs,
        complete: coveredInChapter,
        ...(coveredInChapter ? {} : { reason: partial ? '单次输入上限内只提供了部分正文' : '未读完本章' }),
        chars: includedText.length,
      })
      actualCutoff = {
        chapterId: item.chapterId, chapterTitle: item.title, paragraphEnd: includedParagraphs,
        offset: includedText.length, offsetInChapter: includedText.length,
        partial: partial || partialWithinParagraph,
        partialWithinParagraph,
        reduced: partial || requestedCutoff.reduced || item.chapterId !== requestedCutoff.chapterId || includedParagraphs < requestedCutoff.paragraphEnd,
      }
      if (partial) {
        broken = true
      }
    }
    // Targets after the cutoff chapter are never read into the reader prompt.
    for (const target of job.targetChapters) {
      if (!chapterData.some(item => item.chapterId === target.chapterId)) {
        coverage.uncoveredChapters.push({ chapterId: target.chapterId, title: target.title, reason: '位于阅读截止点之后，未纳入模拟读者范围' })
      }
    }
    if (readSegments.length === 0) {
      throw new WorkshopError('review-empty-text', '阅读截止点之前没有可提供的正文，无法进行模拟阅读。')
    }
    const readText = readSegments.map(segment => segment.text).join('\n\n')
    const cutoff = { ...actualCutoff, chars: readText.length }
    const prompt = buildReaderPrompt(job, readSegments, cutoff, readText)
    let result
    let parsed
    try {
      result = await callReviewModel(job, controller, {
        system: READER_SYSTEM, prompt, maxTokens: 6000, round: 1, kind: 'reader',
      })
      parsed = parseJsonObject(result.text, 'review-format')
    } catch (error) {
      const info = errorInfo(error)
      if (controller.signal.aborted || info.code === 'generation-cancelled') throw error
      coverage.failedRanges.push({ chapterId: cutoff.chapterId, title: cutoff.chapterTitle, error: info })
      job.roundsHistory.push({
        round: 1, at: nowIso(), status: 'failed', kind: 'reader', perspective: job.perspective,
        chapterId: cutoff.chapterId, sourceVersionId: cutoffChapter.versionId || '', error: info,
      })
      throw error
    }
    const issues = []
    const selected = new Set(job.dimensions)
    for (const rawItem of (Array.isArray(parsed?.issues) ? parsed.issues : []).slice(0, 8)) {
      const rawDimension = typeof rawItem?.dimension === 'string' ? rawItem.dimension.trim() : ''
      const dimension = rawDimension ? normalizeDeepDimensionId(rawDimension) : job.dimensions[0]
      if (!dimension || !selected.has(dimension)) continue
      const quote = clampText(rawItem?.quote, 240)
      const problem = compact(String(rawItem?.problem || '').trim(), 600)
      const suggestion = compact(String(rawItem?.suggestion || '').trim(), 600)
      if (!problem && !suggestion) continue
      const located = locateReaderQuote(readSegments, quote)
      const locatedIn = located?.segment
      const id = `ri_${String(issues.length + 1).padStart(2, '0')}_${randomShortId(3)}`
      issues.push({
        id, dimension, dimensionLabel: dimensionBrief(dimension), quote: located?.quote ?? quote,
        offset: located?.start ?? -1, start: located?.start ?? null, end: located?.end ?? null,
        quoteVerified: Boolean(located),
        problem, suggestion,
        chapterId: locatedIn?.chapterId || cutoff.chapterId,
        chapterTitle: locatedIn?.title || cutoff.chapterTitle,
        sourceVersionId: locatedIn?.versionId || cutoffChapter.versionId || '',
        readingPosition: { chapterId: job.readingPosition?.chapterId || cutoff.chapterId, paragraphEnd: requestedCutoff.paragraphEnd },
      })
    }
    const report = normalizeReaderReport(parsed, job, readSegments, readText, cutoff)
    job.readerReport = report
    job.readerReports = [report]
    job.cutoff = report.cutoff
    job.issues = issues
    job.roundsHistory.push({
      round: 1, at: nowIso(), status: 'review-only', kind: 'reader', perspective: job.perspective,
      perspectiveLabel: job.perspectiveLabel, sourceVersionId: cutoffChapter.versionId || '',
      source: cutoffChapter.source || 'version', chapterId: cutoff.chapterId, chapterTitle: cutoff.chapterTitle,
      reviewScope: { mode: 'reader-cutoff', cutoff: report.cutoff, chapters: readSegments.map(segment => ({ chapterId: segment.chapterId, title: segment.title, paragraphEnd: segment.paragraphEnd, chars: segment.text.length })) },
      issues, readerReport: report, route: result.route, usage: result.usage || null,
      revised: false, savedVersionId: null, rejectedReason: '', changedOrdinals: [],
      blindBoundary: { includesOutline: false, includesEvidence: false, includesFullSummary: false, includesAfterCutoff: false },
    })
  }

  async function runDeepReviewJob(job, controller) {
    return finishReview(job, controller, '深审已停止；已保存的结果与旧稿保留。', async () => {
      job.status = 'running'
      job.currentRound = 1
      job.updatedAt = nowIso()
      await persist(job)
      const opened = await store.getWork(job.workId)
      const chapterMeta = new Map((opened.chapters || []).map(chapter => [chapter.id, chapter]))
      let targetList = job.targetChapters.slice()
      if (job.perspectiveRole === 'reader') {
        const cutoffChapterId = job.readingPosition?.chapterId || targetList[targetList.length - 1].chapterId
        const cutIndex = targetList.findIndex(target => target.chapterId === cutoffChapterId)
        if (cutIndex < 0) throw new WorkshopError('invalid-input', 'readingPosition.chapterId 不在本次审稿范围内。')
        targetList = targetList.slice(0, cutIndex + 1)
      }
      const coverage = {
        scopeType: job.scopeType,
        perspective: job.perspective,
        perspectiveLabel: job.perspectiveLabel,
        customPerspective: job.customPerspective || '',
        requestedChapters: job.targetChapters.map(target => ({ chapterId: target.chapterId, title: target.title })),
        coveredChapters: [],
        uncoveredChapters: [],
        failedRanges: [],
        requestedCount: job.targetChapters.length,
        coveredCount: 0,
        complete: false,
        note: '',
      }
      job.coverage = coverage
      const chapterData = []
      for (const target of targetList) {
        const meta = chapterMeta.get(target.chapterId)
        if (!meta) {
          chapterData.push({ chapterId: target.chapterId, title: target.title, error: { code: 'chapter-not-found', message: `找不到章节：${target.chapterId}` }, text: '', entries: [] })
          continue
        }
        try {
          const single = job.targetChapters.length === 1 && job.startVersionId
          const read = await store.readChapterText(job.workId, target.chapterId, single ? { versionId: job.startVersionId } : {})
          const text = normalizeText(read.text || '')
          chapterData.push({
            chapterId: target.chapterId, title: meta.title || target.title || target.chapterId,
            read, text, versionId: versionKeyOf(read), source: read.source || 'version',
            complete: read.source === 'original' || isCompleteRead(read), entries: ordinalEntries(text),
          })
        } catch (error) {
          chapterData.push({ chapterId: target.chapterId, title: meta.title || target.title || target.chapterId, error: errorInfo(error), text: '', entries: [] })
        }
      }
      if (job.perspectiveRole === 'reader') await runReaderDeep(job, chapterData, coverage, controller)
      else await runEditorDeep(job, chapterData, coverage, controller)
      coverage.coveredCount = coverage.coveredChapters.length
      coverage.complete = coverage.uncoveredChapters.length === 0
        && coverage.failedRanges.length === 0
        && coverage.coveredCount === coverage.requestedCount
        && coverage.coveredChapters.every(item => item.complete !== false)
      coverage.note = coverage.complete
        ? `已覆盖所选 ${coverage.requestedCount} 章及所选范围；只审不改，未创建或修改任何版本。`
        : `已覆盖 ${coverage.coveredCount}/${coverage.requestedCount} 章；未覆盖 ${coverage.uncoveredChapters.length} 项、失败 ${coverage.failedRanges.length} 项；未覆盖与失败范围不参与本次结论。`
      job.coverage = coverage
      job.reviewedVersionId = job.startVersionId || job.roundsHistory.find(record => record.route)?.sourceVersionId || null
      job.resultVersionId = job.reviewedVersionId
    })
  }

  async function runJob(job, controller) {
    return finishReview(job, controller, '改稿已停止；已保存的新版本与初稿都保留。', async () => {
      // Round 1 is bound to the exact source resolved at start(); later rounds
      // only ever follow versions actually saved by this job (or keep reading
      // the same bound source when a round produced no new version). The
      // author's current selection is never re-read here.
      let sourceKey = job.startVersionId || ''
      if (!sourceKey) throw new WorkshopError('review-source-missing', '审稿任务没有绑定具体版本，无法继续；当前稿保留。')
      for (let round = 1; round <= job.rounds; round += 1) {
        if (controller.signal.aborted) throw new WorkshopError('generation-cancelled', '改稿已停止。已保存的版本保留。', { reason: 'author-cancel' })
        job.status = 'running'
        job.currentRound = round
        job.updatedAt = nowIso()
        await persist(job)
        const read = await store.readChapterText(job.workId, job.chapterId, { versionId: sourceKey })
        const currentText = normalizeText(read.text || '')
        if (!currentText.trim()) throw new WorkshopError('review-empty-text', '章节没有正文，无法审稿或改稿。')
        const actualSource = versionKeyOf(read)
        if (!actualSource) throw new WorkshopError('review-source-missing', '无法确认本轮的正文来源，当前稿保留。')
        job.reviewedVersionId = actualSource
        job.reviewedSource = read.source || 'version'
        job.resultVersionId = actualSource
        const explicitSelection = Array.isArray(job.targetParagraphs) && job.targetParagraphs.length > 0
        const { scope, text: promptText } = buildReviewScope(currentText, {
          targetParagraphs: explicitSelection ? job.targetParagraphs : [],
          maxChars: MAX_REVIEW_TEXT,
        })
        const replacementMode = job.action === 'revise' && (explicitSelection || !scope.complete)
        const allowedOrdinals = explicitSelection
          ? job.targetParagraphs.filter(ordinal => scope.completeParagraphs.includes(ordinal))
          : scope.completeParagraphs
        const paragraphsMode = job.action === 'revise' && replacementMode && allowedOrdinals.length > 0
        let evidenceContext = job.evidenceContext || null
        if (reviewEvidence && typeof reviewEvidence.collect === 'function') {
          try {
            evidenceContext = await reviewEvidence.collect(job.workId, job.chapterId, {
              text: currentText,
              visibleText: promptText,
            })
            job.evidenceContext = evidenceContext
          } catch {}
        }
        const prompt = await buildPrompt(job, currentText, round, {
          scope, promptText, replacementMode, allowedOrdinals, explicitSelection, sourceVersionId: actualSource,
        }, formatReviewEvidence(evidenceContext))
        const replacementBudget = paragraphsMode ? countOrdinalChars(currentText, allowedOrdinals) : currentText.length
        // Review output is JSON that includes original quotes and suggestions;
        // reasoning-capable providers may also spend part of the same budget
        // before emitting it. A too-small fixed cap caused real truncated
        // reviews in stage 05 verification, so keep generous headroom (without
        // exceeding the 12000-token stage budget used by batch review).
        const maxTokens = job.action === 'review' || (replacementMode && !paragraphsMode)
          ? 6000
          : clampInteger(Math.ceil(replacementBudget * 2.5) + 3500, 6000, 12000, 7000)
        const result = await callReviewModel(job, controller, {
          system: REVIEW_SYSTEM, prompt, maxTokens, round, kind: 'review',
        })
        let parsed
        try {
          parsed = parseJsonObject(result.text, 'review-format')
        } catch (error) {
          job.roundsHistory.push({
            round, at: nowIso(), status: 'failed', error: errorInfo(error), route: result.route, usage: result.usage || null,
            sourceVersionId: actualSource, source: read.source || 'version', reviewScope: scope,
            evidenceContext,
          })
          throw error
        }
        const { issues, verdict } = validateIssues(parsed, currentText, scope)
        const roundRecord = {
          round, at: nowIso(), status: 'done', verdict, issues, route: result.route, usage: result.usage || null,
          sourceVersionId: actualSource, source: read.source || 'version', reviewScope: scope,
          revised: false, savedVersionId: null, rejectedReason: '', changedOrdinals: [],
          evidenceContext,
        }
        job.issues = issues
        job.reviewScope = scope
        job.roundsHistory.push(roundRecord)
        if (job.action !== 'revise') {
          roundRecord.status = 'review-only'
          continue
        }
        let revisedText = ''
        let changedOrdinals = []
        if (replacementMode) {
          if (!paragraphsMode) {
            roundRecord.rejectedReason = `正文单段超过本次可处理上限（${MAX_REVIEW_TEXT} 字），无法可靠定位改稿，本次修订未采用，当前稿保留；请改用选段或拆分段落。`
          } else {
            const applied = applyScopedParagraphRevisions(currentText, parsed.revisedParagraphs, allowedOrdinals)
            revisedText = applied.text
            changedOrdinals = applied.changedOrdinals || []
            if (applied.rejectedReason) roundRecord.rejectedReason = applied.rejectedReason
          }
        } else {
          revisedText = typeof parsed.revisedText === 'string' ? normalizeText(parsed.revisedText).trim() : ''
        }
        const originalTrimmed = currentText.trim()
        if (!roundRecord.rejectedReason) {
          if (!revisedText || revisedText.trim() === originalTrimmed) {
            roundRecord.status = 'no-change'
            await persist(job)
            if (issues.length === 0) break
            continue
          }
          if (Array.isArray(job.preserveQuotes) && job.preserveQuotes.length > 0) {
            const missing = job.preserveQuotes.filter(quote => !squeeze(revisedText).includes(squeeze(quote)))
            if (missing.length > 0) {
              roundRecord.rejectedReason = `修订稿没有保留作者指定保留的内容（${missing.map(item => `「${compact(item, 30)}」`).join('、')}），本次修订未采用，原正文保留。`
            }
          }
          if (!roundRecord.rejectedReason && !replacementMode && revisedText.length < Math.max(80, Math.floor(originalTrimmed.length * 0.55))) {
            roundRecord.rejectedReason = '修订稿明显短于原文，疑似截断，已保留原正文。'
          } else if (!roundRecord.rejectedReason && !replacementMode && revisedText.length > Math.ceil(originalTrimmed.length * 2.5) + 800) {
            roundRecord.rejectedReason = '修订稿长度异常膨胀，已保留原正文。'
          }
        }
        if (roundRecord.rejectedReason) {
          roundRecord.status = 'rejected'
          job.lastRejectedReason = roundRecord.rejectedReason
          await persist(job)
          if (job.preserveQuotes?.length && roundRecord.rejectedReason.startsWith('修订稿没有保留')) break
          continue
        }
        const saved = await store.saveVersion(job.workId, job.chapterId, revisedText, {
          kind: 'reviewed',
          source: replacementMode ? 'paragraph-revision' : 'review-revision',
          complete: true,
          route: result.route,
          usage: result.usage || undefined,
          note: `${replacementMode
            ? `按段落改稿（第 ${changedOrdinals.join('、')} 段${scope.complete ? '' : `；本次范围：${formatReviewScope(scope)}`}）`
            : `第 ${round} 轮审稿改稿`}：${issues.length ? issues.slice(0, 3).map(item => item.problem || item.suggestion).filter(Boolean).join('；') : '未列出问题'}（基于 ${actualSource}；原版本保留）`.slice(0, 500),
        })
        roundRecord.revised = true
        roundRecord.savedVersionId = saved.version.id
        roundRecord.changedOrdinals = changedOrdinals
        job.savedVersionIds.push(saved.version.id)
        job.latestVersionId = saved.version.id
        job.resultVersionId = saved.version.id
        sourceKey = saved.version.id
        if (feedback) {
          try {
            await feedback.recordAiRevision(job.workId, job.chapterId, { ...read, versionId: actualSource }, { version: saved.version, text: revisedText }, {
              note: `第 ${round} 轮审稿改稿（原版本 ${actualSource} 保留${scope.complete ? '' : `；本次范围：${formatReviewScope(scope)}`}）`,
              comment: job.instructions || '',
              context: { sourceVersionId: actualSource, source: read.source || 'version', reviewScope: scope, changedOrdinals },
            })
          } catch {}
        }
        await persist(job)
      }
    })
  }

  async function launchReview(job, run) {
    const controller = new AbortController()
    active.set(job.jobId, { controller, job })
    activeByWork.set(job.workId, job.jobId)
    await persist(job)
    run(job, controller).catch(() => {})
    return publicJob(job)
  }

  async function start(input = {}) {
    const action = resolveReviewAction(input)
    const workId = String(input.workId || '')
    const opened = await store.getWork(workId)
    const chapterId = String(input.chapterId || opened.work.selectedChapterId || opened.chapters[0]?.id || '')
    const chapter = opened.chapters.find(item => item.id === chapterId)
    if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
    if (activeByWork.has(workId)) {
      const busy = activeByWork.get(workId)
      throw new WorkshopError('work-busy', `这部作品正在进行审稿/改稿（${busy}）。请等待完成、停止，或稍后重试。`, { jobId: busy })
    }
    const read = input.versionId ? await store.readChapterText(workId, chapterId, { versionId: input.versionId }) : await store.readChapterText(workId, chapterId)
    const text = normalizeText(read.text || '')
    const wantsDeep = action === 'review' && (
      input.dimensions !== undefined || input.perspective !== undefined || input.customPerspective !== undefined
      || input.scopeType !== undefined || input.volumeId !== undefined || input.startChapterId !== undefined
      || input.endChapterId !== undefined || input.chapterStep !== undefined || input.readingPosition !== undefined
      || input.selection !== undefined
    )
    if (!wantsDeep) {
      if (!text.trim()) throw new WorkshopError('review-empty-text', '章节没有正文，无法审稿或改稿。')
      if (read.source !== 'original' && !isCompleteRead(read)) throw new WorkshopError('review-incomplete-text', '当前稿是残稿或不完整版本；请先选择/编辑成完整稿，或明确选择要审的版本。')
    }
    const rounds = action === 'revise' ? clampInteger(input.rounds ?? 1, 1, 5, 1) : 1
    const instructions = compact(typeof input.instructions === 'string' ? input.instructions.trim() : '', 3000)
    const preserveQuotes = (Array.isArray(input.preserveQuotes) ? input.preserveQuotes : [])
      .filter(item => typeof item === 'string' && item.trim().length >= 2)
      .map(item => compact(item.trim(), 1000)).slice(0, 12)
    const targetParagraphs = normalizeReviewParagraphs(input.targetParagraphs, text)
    if (Array.isArray(input.targetParagraphs) && input.targetParagraphs.length > 0 && targetParagraphs.length === 0) {
      throw new WorkshopError('invalid-input', '指定的段落序号在本文中不存在，无法定位改稿；当前稿保留，请改用选段或核对段落序号。')
    }
    const boundSource = versionKeyOf(read)
    if (!boundSource && !wantsDeep) throw new WorkshopError('review-source-missing', '无法确认要审的正文来源，请重新选择版本。')
    const startKey = boundSource || 'empty'
    const jobId = `rv_${Date.now().toString(36)}_${randomShortId(3)}`
    const modelOverride = normalizeModelOverride(input.modelOverride ?? input.override)
    const baseJob = {
      schemaVersion: 1,
      jobId,
      workId, chapterId, action, rounds,
      ...(modelOverride ? { modelOverride } : {}),
      instructions,
      preserveQuotes,
      targetParagraphs,
      startVersionId: startKey,
      startSource: read.source || 'version',
      startChars: text.length,
      status: 'queued',
      currentRound: 0,
      issues: [],
      roundsHistory: [],
      savedVersionIds: [],
      latestVersionId: null,
      reviewedVersionId: null,
      reviewedSource: null,
      resultVersionId: null,
      reviewScope: null,
      evidenceContext: null,
      lastRejectedReason: '',
      error: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      finishedAt: null,
    }
    if (action === 'annotate') {
      const rawKind = typeof input.annotationKind === 'string' && input.annotationKind.trim() ? input.annotationKind.trim() : 'annotate'
      if (!ANNOTATION_KIND_IDS.has(rawKind)) {
        throw new WorkshopError('invalid-input', 'annotationKind 只能是 tone、less-explanation、rewrite 或 annotate。')
      }
      const selection = normalizeAnnotationSelection(input.selection, text)
      const anchorMode = resolveAnnotationAnchorMode(input, selection, targetParagraphs)
      const job = {
        ...baseJob,
        rounds: 1,
        reviewKind: 'annotation',
        workTitle: opened.work.title || '',
        annotationKind: rawKind,
        anchorMode,
        selection,
        verdict: null,
        preserveQuotes,
        targetParagraphs,
        dimensions: [],
        perspective: null,
        customPerspective: '',
        scopeType: null,
        targetChapters: [{ chapterId, title: chapter.title || chapterId, order: chapter.order ?? null }],
        coverage: null,
        readingPosition: null,
        readerReport: null,
      }
      return launchReview(job, runAnnotateJob)
    }
    if (wantsDeep) {
      const deep = await buildDeepConfig(input, opened, chapterId, read, text, startKey)
      const singleTarget = deep.targets.length === 1 ? deep.targets[0] : null
      const primaryChapterId = singleTarget ? singleTarget.chapterId : chapterId
      const boundHere = Boolean(boundSource && singleTarget && singleTarget.chapterId === chapterId)
      const job = {
        ...baseJob,
        chapterId: primaryChapterId,
        rounds: 1,
        reviewKind: 'deep',
        workTitle: opened.work.title || '',
        startVersionId: boundHere ? startKey : '',
        startChars: boundHere ? text.length : 0,
        dimensions: deep.dimensions,
        perspective: deep.perspective,
        perspectiveLabel: deep.perspectiveLabel,
        customPerspective: deep.customPerspective,
        perspectiveRole: deep.role,
        scopeType: deep.scopeType,
        volumeId: typeof input.volumeId === 'string' ? input.volumeId.trim() : '',
        startChapterId: typeof input.startChapterId === 'string' && input.startChapterId.trim() ? input.startChapterId.trim() : (deep.targets[0]?.chapterId || ''),
        endChapterId: typeof input.endChapterId === 'string' && input.endChapterId.trim() ? input.endChapterId.trim() : (deep.targets[deep.targets.length - 1]?.chapterId || ''),
        chapterStep: deep.chapterStep ?? (Number.isFinite(Number(input.chapterStep)) ? Math.floor(Number(input.chapterStep)) : null),
        targetChapters: deep.targets,
        targetChapterIds: deep.targetChapterIds,
        focusChapterId: deep.focusChapterId,
        selection: deep.selection,
        targetParagraphs: deep.targetParagraphs,
        readingPosition: deep.readingPosition,
        coverage: null,
        readerReport: null,
        readerReports: [],
        cutoff: null,
        verdict: null,
        annotationKind: null,
      }
      return launchReview(job, runDeepReviewJob)
    }
    return launchReview(baseJob, runJob)
  }

  async function getJob(workId, jobId) {
    if (jobId) {
      const live = active.get(jobId)
      if (live?.job && live.job.workId === workId) return publicJob(live.job)
    }
    const jobs = await readJobs(workId)
    if (jobId) {
      const found = jobs.find(item => item.jobId === jobId)
      if (!found) throw new WorkshopError('review-job-not-found', `找不到审稿/改稿任务：${jobId}`)
      return publicJob(found)
    }
    return null
  }

  async function listJobs(workId, chapterId) {
    const jobs = await readJobs(workId)
    return jobs.filter(job => !chapterId || job.chapterId === chapterId).slice().reverse().map(publicJob)
  }

  async function waitFor(workId, jobId, options = {}) {
    const timeoutMs = Math.max(1000, Number(options.timeoutMs) || 300000)
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const remaining = deadline - Date.now()
      if (remaining <= 0) return getJob(workId, jobId)
      // Register before reading the state so a completion that lands between
      // the read and the wait cannot be missed. The timer is only a fallback
      // for a persisted queued/running record with no live runner.
      const wake = registerWake(jobId, Math.min(remaining, 1000))
      let job
      try {
        job = await getJob(workId, jobId)
      } catch (error) {
        wake.cancel()
        throw error
      }
      if (!ACTIVE.has(job.status) || Date.now() >= deadline) {
        wake.cancel()
        return job
      }
      await wake.promise
    }
  }

  async function stop(workId, jobId) {
    let id = jobId
    if (!id) {
      const jobs = await readJobs(workId)
      const current = jobs.slice().reverse().find(job => ACTIVE.has(job.status))
      id = current?.jobId || activeByWork.get(workId)
    }
    if (id && active.get(id)?.job?.workId === workId) {
      active.get(id).controller.abort()
      // Wait briefly for runJob to persist its terminal state.
      const deadline = Date.now() + 4000
      while (active.has(id) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50))
    }
    if (!id) {
      const jobs = await readJobs(workId)
      const current = jobs.slice().reverse().find(job => ACTIVE.has(job.status))
      if (!current) throw new WorkshopError('review-job-not-found', '没有正在运行的审稿/改稿任务。')
      current.status = 'cancelled'
      current.error = { code: 'cancelled', message: '已标记停止；已保存的版本保留。' }
      current.finishedAt = nowIso()
      await persist(current)
      notifyWaiters(current.jobId)
      return publicJob(current)
    }
    return getJob(workId, id)
  }

  /**
   * Dispose one version-bound annotation:
   * - accept / edit-accept: replace ONLY the anchored selection / selected
   *   paragraph / unique quote in the currently selected draft, keep all
   *   preserveQuotes literal, save a new immutable version and keep old ones.
   * - reject / misjudged: never touch the draft; record the reason.
   * - relocate: move the anchor on the current draft by explicit range or a
   *   unique quote; ambiguity keeps the old location and explains why.
   * A node is applied only while the currently selected draft still equals the
   * bound version (and expectedSelectionKey, when supplied). Otherwise nothing
   * is replaced; the annotation stays pending and is marked stale/needsRelocation.
   */
  async function disposeAnnotation(workId, chapterId, input = {}) {
    const action = typeof input?.action === 'string' ? input.action.trim() : ''
    if (!['accept', 'edit-accept', 'reject', 'misjudged', 'relocate'].includes(action)) {
      throw new WorkshopError('invalid-input', '处置动作只能是 accept、edit-accept、reject、misjudged 或 relocate。')
    }
    const jobId = typeof input?.jobId === 'string' ? input.jobId.trim() : ''
    const annotationId = typeof input?.annotationId === 'string' ? input.annotationId.trim() : ''
    if (!jobId) throw new WorkshopError('invalid-input', '处置旁批需要 jobId。')
    if (!annotationId) throw new WorkshopError('invalid-input', '处置旁批需要 annotationId。')
    return locks.run(`review-dispose:${workId}`, async () => {
      const jobs = await readJobs(workId)
      const job = jobs.find(item => item.jobId === jobId)
      if (!job) throw new WorkshopError('review-job-not-found', `找不到旁批任务：${jobId}`)
      if (job.action !== 'annotate') {
        throw new WorkshopError('invalid-input', '只有逐条旁批任务（action=annotate）可以逐条处置；整章审稿/改稿请使用审稿任务入口。')
      }
      if (job.chapterId !== chapterId) throw new WorkshopError('chapter-mismatch', `该旁批任务属于章节 ${job.chapterId}，不是 ${chapterId}。`)
      const live = active.get(jobId)
      if (live?.job && ACTIVE.has(live.job.status)) {
        throw new WorkshopError('review-busy', '旁批任务仍在生成中，请等待完成后再逐条处置。')
      }
      const annotation = (Array.isArray(job.issues) ? job.issues : [])
        .find(item => item.annotationId === annotationId || item.id === annotationId)
      if (!annotation) throw new WorkshopError('annotation-not-found', `找不到旁批：${annotationId}`)
      if (annotation.disposition && annotation.disposition !== 'pending') {
        throw new WorkshopError('annotation-processed', `这条旁批已经处置过（${annotation.disposition}），未重复应用；请刷新查看。`)
      }
      let currentRead
      try {
        currentRead = await store.readChapterText(workId, chapterId)
      } catch (error) {
        throw new WorkshopError('chapter-not-found', `无法读取章节当前选中稿：${errorText(error)}`)
      }
      const currentText = normalizeText(currentRead.text || '')
      if (!currentText.trim()) throw new WorkshopError('review-empty-text', '章节当前没有正文，无法处置旁批。')
      const currentVersionKey = versionKeyOf(currentRead) || ''
      const currentSelectionKey = currentRead.source === 'original'
        ? 'original'
        : (currentVersionKey ? `version:${currentVersionKey}` : selectionKeyFromChapter(currentRead.chapter))
      const expectedSelectionKey = typeof input.expectedSelectionKey === 'string' && input.expectedSelectionKey
        ? input.expectedSelectionKey.trim() : ''
      const boundVersionMatches = Boolean(annotation.sourceVersionId) && annotation.sourceVersionId === currentVersionKey
      const expectedMatches = !expectedSelectionKey || expectedSelectionKey === currentSelectionKey
      const isStale = !boundVersionMatches || !expectedMatches
      const staleReason = !expectedMatches
        ? `当前选中稿键为 ${currentSelectionKey}，与预期 ${expectedSelectionKey} 不一致`
        : `旁批绑定版本 ${annotation.sourceVersionId || '未知'}，当前选中稿版本 ${currentVersionKey || '未知'}`
      const mode = ['selection', 'paragraph', 'chapter'].includes(annotation.anchorMode)
        ? annotation.anchorMode : (job.anchorMode || 'chapter')
      const reasonInput = typeof input.reason === 'string' ? input.reason.trim().slice(0, 1000) : ''

      async function callFeedback(fbAction, extra = {}) {
        if (!feedback || typeof feedback.recordReviewDisposition !== 'function') {
          return { feedback: null, feedbackSkipped: true, feedbackRecorded: false }
        }
        try {
          const entry = await feedback.recordReviewDisposition(workId, chapterId, {
            jobId: job.jobId,
            annotationId: annotation.annotationId || annotation.id,
            action: fbAction,
            sourceVersionId: extra.sourceVersionId ?? annotation.sourceVersionId,
            ...(extra.afterVersionId ? { afterVersionId: extra.afterVersionId } : {}),
            quote: annotation.quote || '',
            beforeText: extra.beforeText ?? (annotation.quote || ''),
            ...(extra.afterText !== undefined ? { afterText: extra.afterText } : {}),
            reason: reasonInput,
            dimension: annotation.dimension || '',
            reviewKind: job.action,
            context: {
              annotationKind: job.annotationKind || annotation.annotationKind || '',
              anchorMode: mode,
              dimensionLabel: dimensionBrief(annotation.dimension),
              jobId: job.jobId,
              annotationId: annotation.annotationId || annotation.id,
              ...(extra.context || {}),
            },
          })
          return { feedback: entry || null, feedbackSkipped: false, feedbackRecorded: Boolean(entry) }
        } catch (error) {
          return { feedback: null, feedbackSkipped: false, feedbackRecorded: false, feedbackError: errorText(error) }
        }
      }

      async function persistJob() {
        job.updatedAt = nowIso()
        await persist(job)
      }

      function markOtherPending(liveVersionKey) {
        for (const item of job.issues || []) {
          if (item === annotation || item.disposition !== 'pending') continue
          if (item.sourceVersionId !== liveVersionKey) {
            item.stale = true
            item.needsRelocation = true
          }
        }
      }

      // ---- relocate (never edits the draft) --------------------------------
      if (action === 'relocate') {
        const previous = {
          quote: annotation.quote, offset: annotation.offset, start: annotation.start, end: annotation.end,
          anchorStart: annotation.anchorStart, anchorEnd: annotation.anchorEnd,
          paragraph: annotation.paragraph ?? null, anchorText: annotation.anchorText || '',
          sourceVersionId: annotation.sourceVersionId,
        }
        const hasStart = input.start !== undefined && input.start !== null
        const hasEnd = input.end !== undefined && input.end !== null
        const quoteInput = typeof input.quote === 'string' && input.quote.trim() ? normalizeText(input.quote).trim() : ''
        let relocated = null
        let failReason = ''
        if (hasStart || hasEnd) {
          const s = Number(input.start)
          const e = Number(input.end)
          if (!hasStart || !hasEnd || !Number.isInteger(s) || !Number.isInteger(e) || s < 0 || e > currentText.length || e <= s) {
            failReason = `显式范围不合法（start=${input.start}，end=${input.end}，当前正文 ${currentText.length} 字），未重定位，保留原定位。`
          } else {
            const slice = currentText.slice(s, e)
            const candidate = quoteInput || annotation.quote || ''
            const inner = candidate ? allIndexes(slice, candidate) : []
            if (!slice) {
              failReason = '显式范围内容为空，未重定位，保留原定位。'
            } else if (slice === candidate) {
              relocated = { quote: candidate, qStart: s, qEnd: e, rangeStart: s, rangeEnd: e, explicit: true }
            } else if (inner.length >= 1) {
              // The explicit range still contains the old/model quote: keep the
              // whole range as the selection anchor but locate the quote inside it.
              relocated = { quote: candidate, qStart: s + inner[0], qEnd: s + inner[0] + candidate.length, rangeStart: s, rangeEnd: e, explicit: true }
            } else if (!quoteInput) {
              // Author explicitly re-selected new text to relocate this node.
              relocated = { quote: slice, qStart: s, qEnd: e, rangeStart: s, rangeEnd: e, explicit: true }
            } else {
              failReason = '显式范围与引句不匹配（范围内找不到该引句），未重定位，保留原定位。'
            }
          }
        } else {
          const quote = quoteInput || annotation.quote || ''
          const hits = allIndexes(currentText, quote)
          if (hits.length === 1) {
            relocated = { quote, qStart: hits[0], qEnd: hits[0] + quote.length, rangeStart: hits[0], rangeEnd: hits[0] + quote.length, explicit: false }
          } else if (hits.length === 0) {
            failReason = `当前稿找不到引句「${compact(quote, 40)}」，未重定位，保留原定位。`
          } else {
            failReason = `引句「${compact(quote, 40)}」在当前稿出现 ${hits.length} 处，无法唯一重定位；保留原定位。请给出显式 start/end 或更长的唯一引句。`
          }
        }
        let next = null
        if (relocated) {
          if (mode === 'paragraph') {
            const entries = ordinalEntries(currentText)
            const entry = entries.find(item => item.start <= relocated.rangeStart && relocated.rangeEnd <= item.end)
            if (!entry) {
              failReason = '重定位范围跨越多个段落（或不在任何段落内），无法作为段落锚点，保留原定位。'
            } else {
              next = {
                quote: relocated.quote, offset: relocated.qStart, start: relocated.qStart, end: relocated.qEnd,
                anchorStart: entry.start, anchorEnd: entry.end, anchorText: entry.text, paragraph: entry.ordinal,
              }
            }
          } else if (mode === 'selection') {
            next = {
              quote: relocated.quote, offset: relocated.qStart, start: relocated.qStart, end: relocated.qEnd,
              anchorStart: relocated.rangeStart, anchorEnd: relocated.rangeEnd,
              anchorText: currentText.slice(relocated.rangeStart, relocated.rangeEnd),
              paragraph: null,
            }
          } else {
            next = {
              quote: relocated.quote, offset: relocated.qStart, start: relocated.qStart, end: relocated.qEnd,
              anchorStart: relocated.qStart, anchorEnd: relocated.qEnd, anchorText: currentText.slice(relocated.qStart, relocated.qEnd),
              paragraph: null, explicitAnchor: relocated.explicit === true,
            }
          }
        }
        if (!next) {
          annotation.stale = isStale
          annotation.needsRelocation = true
          annotation.reason = failReason || '无法在当前稿重定位，保留原定位。'
          await persistJob()
          return {
            job: publicJob(job), annotation: { ...annotation }, applied: false, relocated: false,
            stale: annotation.stale, needsRelocation: true, version: null, feedback: null, feedbackSkipped: false,
            reason: failReason || '无法在当前稿重定位，保留原定位。',
          }
        }
        Object.assign(annotation, next)
        annotation.sourceVersionId = currentVersionKey
        annotation.quoteVerified = true
        annotation.ambiguous = false
        annotation.anchorNote = ''
        annotation.stale = false
        annotation.needsRelocation = false
        annotation.reason = ''
        annotation.relocatedAt = nowIso()
        annotation.relocationCount = (Number(annotation.relocationCount) || 0) + 1
        annotation.relocationHistory = Array.isArray(annotation.relocationHistory) ? annotation.relocationHistory : []
        annotation.relocationHistory.push({ at: annotation.relocatedAt, previous, next: { ...next } })
        if (annotation.relocationHistory.length > 10) annotation.relocationHistory = annotation.relocationHistory.slice(-10)
        await persistJob()
        return {
          job: publicJob(job), annotation: { ...annotation }, applied: false, relocated: true,
          stale: false, needsRelocation: false, version: null, feedback: null, feedbackSkipped: false,
          reason: '已按当前稿重新定位（未改动正文）；现在可以逐条采纳、编辑后采纳、拒绝或标误判。',
        }
      }

      // ---- reject / misjudged (never edits the draft) ----------------------
      if (action === 'reject' || action === 'misjudged') {
        const fb = await callFeedback(action, {
          beforeText: annotation.quote || '',
          context: {
            anchorStart: annotation.anchorStart,
            anchorEnd: annotation.anchorEnd,
            paragraph: annotation.paragraph ?? null,
            currentVersionId: currentVersionKey,
            staleAtDisposition: isStale,
          },
        })
        annotation.disposition = action === 'misjudged' ? 'misjudged' : 'rejected'
        annotation.dispositionAction = action
        annotation.reason = reasonInput || (action === 'misjudged' ? '作者标为审稿误判。' : '')
        annotation.disposedAt = nowIso()
        annotation.stale = isStale
        annotation.needsRelocation = false
        annotation.appliedVersionId = null
        annotation.feedbackId = fb.feedback?.id || null
        await persistJob()
        return {
          job: publicJob(job), annotation: { ...annotation }, applied: false, disposed: true,
          stale: isStale, needsRelocation: false, version: null, ...fb,
          reason: action === 'misjudged'
            ? '已标为误判并记录原因；不改稿，不作为写作偏好或正面经验。'
            : '已拒绝该条建议；不改稿。',
        }
      }

      // ---- accept / edit-accept -------------------------------------------
      let replacement
      if (action === 'edit-accept') {
        if (typeof input.editedText !== 'string') {
          throw new WorkshopError('invalid-input', 'edit-accept 需要 editedText（作者编辑后的替换文字）。')
        }
        replacement = normalizeText(input.editedText).trim()
      } else {
        replacement = typeof annotation.replacementText === 'string'
          ? normalizeText(annotation.replacementText).trim() : ''
      }
      async function notApplied(reason, options = {}) {
        if (options.stale) {
          annotation.stale = true
          annotation.needsRelocation = true
        }
        annotation.reason = reason
        if (options.persist !== false) await persistJob()
        return {
          job: publicJob(job), annotation: { ...annotation }, applied: false, disposed: false,
          stale: annotation.stale === true, needsRelocation: annotation.needsRelocation === true,
          version: options.version || null, feedback: null, feedbackSkipped: false, reason,
        }
      }
      if (isStale) return notApplied(`${staleReason}；未替换，旁批保留，请先重新定位（relocate）后再处理。`, { stale: true })
      if (!annotation.quoteVerified) {
        return notApplied('这条旁批的引句未能在绑定版本中核实定位；未替换，旁批保留，请先重新定位（relocate）。', { stale: true })
      }
      if (action === 'accept' && !replacement) {
        return notApplied('模型没有为该条旁批返回可用的 replacementText，本次未应用；旁批保留，可编辑后采纳或重新审稿。')
      }
      let a
      let b
      let targetBefore = ''
      let finalText = ''
      if (mode === 'selection') {
        a = annotation.anchorStart
        b = annotation.anchorEnd
        if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b > currentText.length || b <= a) {
          return notApplied('选区锚点在当前稿中已失效；未替换，旁批保留，请先重新定位（relocate）。', { stale: true })
        }
        targetBefore = currentText.slice(a, b)
        if (annotation.anchorText && targetBefore !== annotation.anchorText) {
          return notApplied('选区内容与绑定时不一致；未替换，旁批保留，请先重新定位（relocate）。', { stale: true })
        }
        if (annotation.quote && !targetBefore.includes(annotation.quote)) {
          return notApplied('旁批引句已不在选区内；未替换，旁批保留，请先重新定位（relocate）。', { stale: true })
        }
        if (replacement === targetBefore) {
          return notApplied('修订文字与原选段相同，未产生变化；未保存新版本。')
        }
        finalText = `${currentText.slice(0, a)}${replacement}${currentText.slice(b)}`
      } else if (mode === 'paragraph') {
        const entries = ordinalEntries(currentText)
        const ordinal = Number(annotation.paragraph)
        const entry = entries.find(item => item.ordinal === ordinal)
        if (!entry) {
          return notApplied('目标段落在当前稿中不存在；未替换，旁批保留，请先重新定位（relocate）。', { stale: true })
        }
        a = entry.start
        b = entry.end
        targetBefore = entry.text
        if (annotation.anchorText && targetBefore !== annotation.anchorText) {
          return notApplied('目标段落内容与绑定时不一致；未替换，旁批保留，请先重新定位（relocate）。', { stale: true })
        }
        if (!annotation.quote || !targetBefore.includes(annotation.quote)) {
          return notApplied('旁批引句已不在目标段落内；未替换，旁批保留，请先重新定位（relocate）。', { stale: true })
        }
        if (!replacement) {
          return notApplied('段落修订文字为空，本次未应用；旁批保留。')
        }
        if (replacement === targetBefore) {
          return notApplied('修订文字与原段落相同，未产生变化；未保存新版本。')
        }
        const applied = applyParagraphRevisions(currentText, [{ index: ordinal, text: replacement }], [ordinal])
        if (!applied.changedOrdinals.includes(ordinal) || applied.text === currentText) {
          return notApplied('段落修订未能定位应用，本次未改动正文；旁批保留。')
        }
        finalText = applied.text
      } else {
        const anchored = annotation.explicitAnchor === true
          && Number.isInteger(annotation.anchorStart) && Number.isInteger(annotation.anchorEnd)
          && annotation.anchorStart >= 0 && annotation.anchorEnd <= currentText.length && annotation.anchorEnd > annotation.anchorStart
        if (anchored && (!annotation.anchorText || currentText.slice(annotation.anchorStart, annotation.anchorEnd) === annotation.anchorText)) {
          a = annotation.anchorStart
          b = annotation.anchorEnd
        } else {
          const hits = allIndexes(currentText, annotation.quote || '')
          if (hits.length !== 1) {
            return notApplied(hits.length === 0
              ? '当前稿找不到该引句；未替换，旁批保留，请先重新定位（relocate）。'
              : `引句在当前稿出现 ${hits.length} 处，无法确定要改哪一处；未替换，旁批保留，请用 relocate 指定显式范围。`, { stale: true })
          }
          a = hits[0]
          b = hits[0] + annotation.quote.length
          if (Number.isInteger(annotation.start) && annotation.start !== a) {
            return notApplied('引句位置与绑定记录不一致；未替换，旁批保留，请先重新定位（relocate）。', { stale: true })
          }
        }
        targetBefore = currentText.slice(a, b)
        if (replacement === targetBefore) {
          return notApplied('修订文字与原引句相同，未产生变化；未保存新版本。')
        }
        finalText = `${currentText.slice(0, a)}${replacement}${currentText.slice(b)}`
      }
      if (!finalText.trim()) {
        return notApplied('修订后正文为空，本次未应用；旁批保留，原稿未变。')
      }
      if (Array.isArray(job.preserveQuotes) && job.preserveQuotes.length > 0) {
        const missing = job.preserveQuotes.filter(quote => !squeeze(finalText).includes(squeeze(quote)))
        if (missing.length > 0) {
          return notApplied(`修订后没有逐字保留作者指定保留的内容（${missing.map(item => `「${compact(item, 30)}」`).join('、')}），本次未应用，原正文保留。`)
        }
      }
      let saved
      try {
        saved = await store.saveVersion(workId, chapterId, finalText, {
          kind: 'annotation',
          source: action === 'edit-accept' ? 'annotation-edit-accept' : 'annotation-accept',
          complete: true,
          expectedSelectionKey: currentSelectionKey,
          note: `逐条${action === 'edit-accept' ? '编辑后采纳' : '采纳'}旁批（${job.annotationKind || 'annotate'}）：${compact(annotation.problem || annotation.suggestion || '', 60)}；引句「${compact(annotation.quote, 40)}」；基于 ${annotation.sourceVersionId}；旧版本保留`.slice(0, 500),
        })
      } catch (error) {
        throw new WorkshopError(error?.code || 'save-failed', `保存采纳后的新版本失败：${errorText(error)}；旁批保留，当前稿未变。`)
      }
      if (!saved?.selected) {
        annotation.stale = true
        annotation.needsRelocation = true
        await persistJob()
        return {
          job: publicJob(job), annotation: { ...annotation }, applied: false, disposed: false,
          stale: true, needsRelocation: true, version: saved?.version || null, feedback: null, feedbackSkipped: false,
          reason: '保存时当前选中稿已变化，新版本未自动选中；旁批保留，请重新定位后再处理。',
        }
      }
      const newVersionId = saved.version.id
      const appliedFrom = annotation.sourceVersionId
      annotation.disposition = action === 'edit-accept' ? 'edit-accepted' : 'accepted'
      annotation.dispositionAction = action
      annotation.appliedVersionId = newVersionId
      annotation.appliedAt = nowIso()
      annotation.disposedAt = annotation.appliedAt
      annotation.appliedText = replacement
      annotation.appliedRange = { start: a, end: b }
      annotation.appliedFromVersionId = appliedFrom
      annotation.reason = reasonInput
      annotation.stale = false
      annotation.needsRelocation = false
      job.savedVersionIds = Array.isArray(job.savedVersionIds) ? job.savedVersionIds : []
      job.savedVersionIds.push(newVersionId)
      job.latestVersionId = newVersionId
      job.resultVersionId = newVersionId
      job.reviewedVersionId = appliedFrom
      markOtherPending(newVersionId)
      await persistJob()
      const fb = await callFeedback(action, {
        sourceVersionId: appliedFrom,
        afterVersionId: newVersionId,
        beforeText: targetBefore,
        afterText: replacement,
        context: {
          appliedVersionId: newVersionId,
          replacedRange: { start: a, end: b },
          paragraph: mode === 'paragraph' ? annotation.paragraph : null,
          anchorMode: mode,
        },
      })
      annotation.feedbackId = fb.feedback?.id || null
      await persistJob()
      return {
        job: publicJob(job), annotation: { ...annotation }, applied: true, disposed: true,
        stale: false, needsRelocation: false, version: saved.version, ...fb,
        reason: action === 'edit-accept'
          ? '已按编辑后的文字采纳这条旁批，另存为新版本；旧稿保留。'
          : '已采纳这条旁批，另存为新版本；旧稿保留。',
      }
    })
  }

  /** Whole-chapter rewrite through the normal writing runner (old versions kept). */
  async function rewrite(workId, chapterId, input = {}) {
    if (!runner) throw new WorkshopError('not-ready', '写作任务服务未加载，无法整章重写。')
    const instruction = [
      '整章重写：沿用已确认的章纲、人物设定和主线，重新组织并写出这一章；不要沿用当前底稿的措辞和句式，但仍要遵守已确认的设定与连续性。',
      typeof input.instructions === 'string' && input.instructions.trim() ? `作者补充要求：${input.instructions.trim().slice(0, 2000)}` : '',
    ].filter(Boolean).join('\n')
    const job = await runner.start({
      workId, chapterId, mode: 'chapter',
      targetChars: Number.isFinite(input.targetChars) ? input.targetChars : undefined,
      instruction,
      ...(input.modelOverride ? { modelOverride: input.modelOverride } : {}),
    })
    return { action: 'rewrite', jobId: job.jobId, generateJob: job }
  }

  async function recoverInterrupted() {
    let recovered = 0
    let works = []
    try { works = await store.listWorks() } catch {}
    for (const summary of works) {
      try {
        const jobs = await readJobs(summary.id)
        let changed = false
        for (const job of jobs) {
          if (!ACTIVE.has(job.status)) continue
          job.status = 'cancelled'
          job.error = { code: 'interrupted', message: '插件重启时任务被中断；已保存的版本保留，可重新开始审稿/改稿。' }
          job.finishedAt = nowIso()
          job.updatedAt = nowIso()
          recovered += 1
          changed = true
        }
        if (changed) await writeJobs(summary.id, jobs)
      } catch {}
    }
    return recovered
  }

  function dispose() {
    for (const entry of active.values()) {
      try { entry.controller.abort() } catch {}
    }
  }

  return {
    start, getJob, listJobs, waitFor, stop, rewrite, recoverInterrupted, dispose,
    disposeAnnotation, getOptions, getReviewSettings, saveReviewSettings,
    REVIEW_DIMENSIONS,
  }
}
