import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { WorkshopError } from './errors.js'
import { KeyedMutex, cleanOptionalText, nowIso, randomShortId, readJson, writeJsonAtomic } from './util.js'

export const KNOWLEDGE_DIMENSIONS = Object.freeze([
  '情节', '结构', '人物', '关系', '对白', '叙事', '节奏', '描写', '文风', '伏笔', '世界观', '其他',
])
export const KNOWLEDGE_STATUSES = Object.freeze(['candidate', 'active', 'disabled'])
export const KNOWLEDGE_SCOPES = Object.freeze(['work', 'general'])
export const COUNTER_EVIDENCE_WARNING = '这个条件可能不够具体：关联了反例，请收窄适用条件或修订。'

const GENRES_MAX_ITEMS = 20
const GENRE_MAX_LEN = 30
const CONFLICT_GROUP_MAX = 80
const COMPARISON_UNKNOWN = '未知（现有档案未覆盖）'
const COMPARISON_SOURCE_NOTE = '来自多书比较；原句仅保留在出处供回查，不进入通用写法'
const COMPARISON_FIELDS = Object.freeze(['name', 'practice', 'whenToUse', 'effect', 'exceptions'])
const COMPARISON_VERDICTS = new Set(['worth', 'conditional', 'normal', 'defect', 'not_applicable', 'unsure'])
const COMPARISON_POSITIVE_VERDICTS = new Set(['worth', 'conditional'])
const COMPARISON_STOP_TOKENS = new Set([
  '人物', '角色', '如何', '怎么', '怎样', '什么', '为什么', '是否', '可以', '一个', '一种',
  '这个', '那个', '我们', '他们', '她们', '你们', '因为', '所以', '但是', '然后', '如果',
  '只是', '不是', '没有', '已经', '自己', '时候', '以及', '并且', '或者', '还是', '进行',
  '通过', '关于', '对于', '这种', '那种', '怎样', '的人物',
])
const COMPARISON_GENERIC_TITLE_TOKENS = new Set([
  '拒绝', '请求', '沉默', '条件', '回应', '回答', '对白', '对话', '人物', '角色', '情节',
  '冲突', '高潮', '转折', '铺垫', '伏笔', '开场', '结尾', '场景', '章节', '故事', '写法',
  '方法', '技巧', '效果', '例外', '后果', '目标', '动机', '读者', '信息', '关系', '选择',
  '行动', '反应', '情绪', '心理', '表达', '沟通', '态度', '主角', '配角', '男主', '女主',
  '对手', '朋友', '家人', '公司', '学校', '茶馆', '酒楼', '客栈', '府邸', '房间', '街道',
  '夜晚', '黄昏', '清晨', '午后', '春天', '夏天', '秋天', '冬天', '沉默拒绝', '条件拒绝',
  '拒绝请求', '如何拒绝', '拒绝方式', '第一', '第二', '第三', '上篇', '下篇', '前篇', '后篇',
  '办公室', '家里', '客厅', '卧室', '厨房', '走廊', '门口', '门外', '楼上', '楼下', '校园',
  '教室', '操场', '医院', '病房', '街头', '巷口', '车站', '码头', '集市', '饭店', '宴席',
  '书房', '院子', '花园', '街上', '屋里', '窗外', '饭桌', '餐桌', '酒杯', '初见', '重逢',
])
const COMPARISON_TITLE_PARTICLES = /[的在于与和用以被把向对从到后时中里上下来去之其却又也都便就还再只才不没无可要会能将让给为是有着了过得地]/u
const COMPARISON_TITLE_ACTIONS = /[拒请诉求答应问答说笑哭走见遇杀救夺送取给让拦挡退进出回入离到过开关坐立起落看听想知愿敢成败死生婚嫁娶宴战斗吵打骂劝骗逼追逃藏找等候留住搬修买卖借还欠收付换偷抢查审判罚赏赐封废登辞谈探访袭闯奔飞渡潜]/u
const COMPARISON_STRIP_RE = /[\s\p{P}\p{S}]/u

const STRING_FIELDS = Object.freeze({
  name: { label: '名称', max: 120, required: true },
  dimension: { label: '维度', max: 30 },
  practice: { label: '做法', max: 4000 },
  whenToUse: { label: '适用场景', max: 2000 },
  effect: { label: '效果 / 理由', max: 2000 },
  exceptions: { label: '例外 / 反例', max: 2000 },
  authorNote: { label: '作者评价 / 批注', max: 4000 },
})

function cleanField(value, spec) {
  try {
    const text = cleanOptionalText(value, spec.label, spec.max)
    if (spec.required && !text) throw new Error(`${spec.label}不能为空。`)
    return text
  } catch (error) {
    throw new WorkshopError('invalid-input', error instanceof Error ? error.message : String(error))
  }
}

function cleanSource(value) {
  if (!value || typeof value !== 'object') return null
  const out = {}
  for (const key of ['workId', 'workTitle', 'chapterId', 'chapterTitle', 'segmentId', 'quote', 'note']) {
    if (typeof value[key] === 'string' && value[key].trim()) out[key] = value[key].trim().slice(0, key === 'quote' ? 1000 : 300)
  }
  return Object.keys(out).length > 0 ? out : null
}

function cleanRating(value) {
  if (value === undefined || value === null || value === '') return null
  const number = Number(value)
  if (!Number.isFinite(number)) throw new WorkshopError('invalid-input', '评分必须是 0–5 的数字。')
  return Math.max(0, Math.min(5, Math.round(number)))
}

/** 题材范围：接受字符串数组或逗号/顿号分隔的字符串，去重、trim、限长。旧条目缺省为 []。 */
export function cleanGenres(value) {
  let list = []
  if (Array.isArray(value)) list = value
  else if (typeof value === 'string') list = value.split(/[,，、;；\r\n]+/)
  else return []
  const out = []
  const seen = new Set()
  for (const raw of list) {
    if (typeof raw !== 'string') continue
    const text = raw.replace(/\s+/g, ' ').trim().slice(0, GENRE_MAX_LEN).trim()
    if (!text) continue
    const key = text.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(text)
    if (out.length >= GENRES_MAX_ITEMS) break
  }
  return out
}

function cleanConflictGroup(value) {
  return typeof value === 'string' ? value.trim().slice(0, CONFLICT_GROUP_MAX) : ''
}

function cleanIdList(value, max = 50) {
  if (!Array.isArray(value)) return []
  const out = []
  const seen = new Set()
  for (const raw of value) {
    if (typeof raw !== 'string') continue
    const text = raw.trim().slice(0, 120)
    if (!text || seen.has(text)) continue
    seen.add(text)
    out.push(text)
    if (out.length >= max) break
  }
  return out
}

function cleanEvidence(value) {
  if (!Array.isArray(value)) return []
  return value
    .filter(entry => typeof entry === 'string' || (entry && typeof entry === 'object'))
    .slice(0, 20)
}

function cleanComparisonString(value, max = 4000) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function cleanComparisonStringList(value, maxItems = 40, maxLen = 1000) {
  if (!Array.isArray(value)) return []
  const out = []
  const seen = new Set()
  for (const raw of value) {
    if (typeof raw !== 'string') continue
    const text = raw.trim().slice(0, maxLen)
    if (!text || seen.has(text)) continue
    seen.add(text)
    out.push(text)
    if (out.length >= maxItems) break
  }
  return out
}

/**
 * 保存多书比较候选时保留出处：限制大小与结构，避免把任意大数据写入知识条目。
 * 旧条目没有 comparison 字段时不受影响。
 */
function cleanComparison(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const out = {}
  for (const [key, max] of [['comparisonId', 120], ['question', 1000], ['dimension', 30]]) {
    const text = cleanComparisonString(value[key], max)
    if (text) out[key] = text
  }
  if (Array.isArray(value.comparedWorks)) {
    out.comparedWorks = value.comparedWorks
      .filter(entry => entry && typeof entry === 'object')
      .slice(0, 50)
      .map(entry => ({
        workId: cleanComparisonString(entry.workId, 120),
        workTitle: cleanComparisonString(entry.workTitle, 200),
      }))
  }
  if (Array.isArray(value.paths)) {
    out.paths = value.paths
      .filter(entry => entry && typeof entry === 'object')
      .slice(0, 50)
      .map(entry => ({
        pathId: cleanComparisonString(entry.pathId, 120),
        name: cleanComparisonString(entry.name, 300),
        dimension: cleanComparisonString(entry.dimension, 30),
        conditions: cleanComparisonStringList(entry.conditions, 20, 1000),
        exceptions: cleanComparisonStringList(entry.exceptions, 20, 1000),
        verdicts: cleanComparisonStringList(entry.verdicts, 10, 40),
        workIds: cleanComparisonStringList(entry.workIds, 50, 120),
      }))
  }
  if (Array.isArray(value.coverageNotes)) {
    out.coverageNotes = cleanComparisonStringList(value.coverageNotes, 40, 1000)
  }
  if (Array.isArray(value.evidence)) {
    out.evidence = value.evidence
      .filter(entry => entry && typeof entry === 'object')
      .slice(0, 120)
      .map(entry => {
        const clean = {}
        for (const [key, max] of [
          ['workId', 120], ['workTitle', 200], ['chapterId', 120], ['chapterTitle', 200],
          ['segmentId', 120], ['quote', 1000], ['pathId', 120], ['sourceKind', 40],
        ]) {
          const text = cleanComparisonString(entry[key], max)
          if (text) clean[key] = text
        }
        if (typeof entry.verified === 'boolean') clean.verified = entry.verified
        if (entry.verdict !== undefined && entry.verdict !== null) {
          const verdict = cleanComparisonString(entry.verdict, 40)
          if (verdict) clean.verdict = verdict
        }
        for (const key of ['chapterStart', 'chapterEnd']) {
          if (entry[key] !== undefined && entry[key] !== null && Number.isFinite(Number(entry[key]))) {
            clean[key] = Number(entry[key])
          }
        }
        return clean
      })
      .filter(entry => Object.keys(entry).length > 0)
  }
  return Object.keys(out).length > 0 ? out : null
}

function cleanEvidenceLinks(value) {
  if (!Array.isArray(value)) return []
  const byId = new Map()
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const feedbackId = typeof raw.feedbackId === 'string' ? raw.feedbackId.trim().slice(0, 120) : ''
    if (!feedbackId) continue
    const link = {
      feedbackId,
      relation: raw.relation === 'counter' ? 'counter' : 'support',
      addedAt: typeof raw.addedAt === 'string' ? raw.addedAt.slice(0, 40) : '',
    }
    if (typeof raw.updatedAt === 'string' && raw.updatedAt) link.updatedAt = raw.updatedAt.slice(0, 40)
    byId.delete(feedbackId)
    byId.set(feedbackId, link)
  }
  return [...byId.values()].slice(-100)
}

function cleanWarning(value) {
  return typeof value === 'string' ? value.trim().slice(0, 300) : ''
}

function keyOf(item) {
  return `${item.workId || 'general'}::${item.scope}::${String(item.name || '').trim()}::${String(item.dimension || '其他').trim()}`
}

/**
 * 把知识条目（含旧条目）映射为统一的技法候选，供按场景筛选复用。
 * 纯函数：不修改入参，不按同名合并；来源 ID 与证据引用保持原样。
 */
export function toTechniqueCandidate(item = {}) {
  const origin = typeof item.origin === 'string' && item.origin ? item.origin : 'author'
  const isComparison = origin === 'comparison'
  const source = origin === 'apprentice-feedback' ? 'feedback' : 'knowledge'
  const status = KNOWLEDGE_STATUSES.includes(item.status) ? item.status : 'candidate'
  const actor = isComparison ? 'author' : (item.actor === 'ai' || item.actor === 'author'
    ? item.actor
    : (origin === 'auto' ? 'ai' : 'author'))
  const genres = cleanGenres(item.genres)
  const conflictGroup = cleanConflictGroup(item.conflictGroup)
  const feedbackIds = cleanIdList(item.feedbackIds)
  const evidenceLinks = cleanEvidenceLinks(item.evidenceLinks)
  const hasCounter = evidenceLinks.some(link => link.relation === 'counter')
  const needsNarrowing = item.needsNarrowing === true
  const warning = cleanWarning(item.conditionWarning)
  let autoEligible = true
  let autoBlockedReason = ''
  if (status !== 'active') {
    autoEligible = false
    autoBlockedReason = status === 'disabled' ? '条目已停用，不参与自动选用。' : '条目仍待筛选，启用后才参与自动选用。'
  } else if (origin === 'apprentice-feedback' && actor === 'ai' && item.feedbackDecision !== 'accepted') {
    autoEligible = false
    autoBlockedReason = '来自待确认或未确认的模型改稿，需作者接受后才能自动选用。'
  } else if (hasCounter || needsNarrowing) {
    autoEligible = false
    autoBlockedReason = warning || COUNTER_EVIDENCE_WARNING
  }
  let sourceLabel = '通用知识'
  if (source === 'feedback') sourceLabel = '作者改稿经验'
  else if (isComparison) sourceLabel = '多书比较候选'
  else if (origin === 'auto') sourceLabel = '原书技法'
  else if (item.scope === 'work') sourceLabel = '本书知识'
  const evidenceWarning = (hasCounter || needsNarrowing) ? (warning || COUNTER_EVIDENCE_WARNING) : warning
  return {
    id: typeof item.id === 'string' ? item.id : '',
    source,
    sourceLabel,
    origin,
    actor,
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : '',
    name: typeof item.name === 'string' ? item.name : '',
    dimension: item.dimension || '其他',
    practice: typeof item.practice === 'string' ? item.practice : '',
    whenToUse: typeof item.whenToUse === 'string' ? item.whenToUse : '',
    exceptions: typeof item.exceptions === 'string' ? item.exceptions : '',
    effect: typeof item.effect === 'string' ? item.effect : '',
    scope: item.scope === 'work' ? 'work' : 'general',
    workId: typeof item.workId === 'string' ? item.workId : '',
    workTitle: typeof item.workTitle === 'string' ? item.workTitle : '',
    status,
    genres,
    conflictGroup,
    feedbackId: typeof item.feedbackId === 'string' ? item.feedbackId : '',
    feedbackIds,
    evidenceLinks,
    evidenceWarning,
    autoEligible,
    autoBlockedReason,
    evidence: cleanEvidence(item.evidence),
    sourceRef: item.source && typeof item.source === 'object' ? item.source : null,
    matchPaths: [],
  }
}

function tokenize(query) {
  const text = String(query || '').toLowerCase()
  const terms = new Set()
  for (const word of text.split(/[\s,，。；;、:：!！?？"'“”‘’()（）\[\]【】]+/)) {
    if (word) terms.add(word)
    if (word.length > 2) {
      for (let index = 0; index < word.length - 1; index += 1) terms.add(word.slice(index, index + 2))
    }
  }
  return [...terms].filter(term => term.length > 0)
}

function inHaystack(text, token, from) {
  return text.indexOf(token, from) >= 0
}

/**
 * 普通书架搜索默认把 exceptions 计入命中（可搜、可返回例外）。
 * options.forSelection=true 时 exceptions 不再贡献正分，避免“只在例外里出现”的条目被自动选中。
 */
export function scoreItem(item, query, options = {}) {
  if (!query || !query.trim()) return 0
  const forSelection = options.forSelection === true
  const lower = query.trim().toLowerCase()
  const weighted = [
    [item.name, 6], [item.dimension, 2], [item.practice, 2.5], [item.whenToUse, 1.5],
    [item.effect, 1.5], ...(forSelection ? [] : [[item.exceptions, 1]]), [item.authorNote, 1], [item.source?.quote, 1],
    [item.source?.chapterTitle, 0.8], [item.workTitle, 0.8],
  ]
  const haystack = weighted.map(([value]) => String(value || '').toLowerCase())
  let score = 0
  if (haystack.some(value => value.includes(lower))) score += 10
  for (const token of tokenize(lower)) {
    weighted.forEach(([value, weight], index) => {
      const text = haystack[index]
      if (!text) return
      let count = 0
      let position = 0
      while (inHaystack(text, token, position)) {
        count += 1
        position = text.indexOf(token, position) + token.length
        if (count > 20) break
      }
      score += count * weight
    })
  }
  return score
}

function cmpObj(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function cmpArr(value) {
  return Array.isArray(value) ? value : []
}

function cmpText(value, max = 2000) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function cmpPresent(value, max = 2000) {
  return cmpText(value, max) || COMPARISON_UNKNOWN
}

function cmpUnique(list, max = 4000) {
  const out = []
  const seen = new Set()
  for (const raw of cmpArr(list)) {
    const text = cmpText(raw, max)
    if (!text || seen.has(text)) continue
    seen.add(text)
    out.push(text)
  }
  return out
}

function cmpNumber(value) {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? number : null
}

function cmpNormKey(value) {
  return String(value ?? '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')
}

function cmpQuestionTokens(question) {
  const text = String(question ?? '').toLowerCase()
  const tokens = new Set()
  for (const rawWord of text.split(/[^\p{L}\p{N}]+/u)) {
    if (!rawWord) continue
    if (rawWord.length >= 2 && !COMPARISON_STOP_TOKENS.has(rawWord)) tokens.add(rawWord)
    if (/^[\p{Script=Han}]+$/u.test(rawWord) && rawWord.length > 2) {
      for (let index = 0; index < rawWord.length - 1; index += 1) {
        const bigram = rawWord.slice(index, index + 2)
        if (!COMPARISON_STOP_TOKENS.has(bigram)) tokens.add(bigram)
      }
    }
  }
  return [...tokens]
}

function cmpHash(value) {
  return createHash('sha1').update(String(value)).digest('hex').slice(0, 12)
}

function cmpPracticePathName(practice, tokens = []) {
  const text = cmpText(practice, 4000)
  if (!text) return ''
  const clauses = text.split(/[。；;，,\n]/u).map(part => part.trim()).filter(Boolean)
  if (clauses.length === 0) return ''
  const relevant = tokens.length > 0
    ? clauses.find(clause => tokens.some(token => clause.toLowerCase().includes(token)))
    : ''
  const chosen = relevant || clauses[0]
  return (chosen.split(/[：:]/u)[0].trim() || chosen).slice(0, 120)
}

function cmpFirstClause(value, max = 4000) {
  const text = cmpText(value, max)
  for (const part of text.split(/[。；;，,\n]/u)) {
    const piece = part.trim()
    if (piece) return piece.slice(0, 120)
  }
  return ''
}

function cmpAddTerm(set, value) {
  if (typeof value !== 'string') return
  const text = value.replace(/\s+/g, ' ').trim()
  if (text) set.add(text)
}

function cmpAddTermList(set, value) {
  if (Array.isArray(value)) {
    for (const entry of value) cmpAddTerm(set, entry)
    return
  }
  if (typeof value !== 'string') return
  for (const part of value.split(/[,，、;；\r\n]+/u)) cmpAddTerm(set, part)
}

function cmpCollectCharacterTerms(set, characters) {
  if (Array.isArray(characters)) {
    for (const entry of characters) {
      if (typeof entry === 'string') { cmpAddTerm(set, entry); continue }
      if (!entry || typeof entry !== 'object') continue
      cmpAddTerm(set, entry.name)
      cmpAddTermList(set, entry.aliases)
    }
    return
  }
  if (!characters || typeof characters !== 'object') return
  for (const [key, value] of Object.entries(characters)) {
    if (!key || key.startsWith('_')) continue
    if (typeof value === 'string') { cmpAddTerm(set, key); continue }
    if (!value || typeof value !== 'object') continue
    cmpAddTerm(set, key)
    cmpAddTerm(set, value.name)
    cmpAddTermList(set, value.aliases)
  }
}

function cmpCollectNamedTerms(set, value, depth = 0) {
  if (depth > 4 || value === null || value === undefined) return
  if (typeof value === 'string') { cmpAddTerm(set, value); return }
  if (Array.isArray(value)) {
    for (const entry of value) cmpCollectNamedTerms(set, entry, depth + 1)
    return
  }
  if (typeof value !== 'object') return
  cmpAddTerm(set, value.name)
  cmpAddTerm(set, value.title)
  cmpAddTerm(set, value.place)
  for (const key of ['factions', 'locations', 'places', 'regions', 'organizations', 'forces']) {
    if (value[key] !== undefined) cmpCollectNamedTerms(set, value[key], depth + 1)
  }
}

function cmpChapterTitleTerms(title) {
  const out = []
  let text = String(title ?? '').trim()
  if (!text) return out
  text = text
    .replace(/^第\s*[0-9零一二三四五六七八九十百千万两〇]+\s*[章节回卷部篇集]\s*/u, '')
    .replace(/^(序章|楔子|尾声|番外)\s*/u, '')
  const add = token => {
    const value = token.trim()
    if (value.length < 2 || value.length > 4) return
    if (/^[0-9]+$/u.test(value)) return
    if (COMPARISON_GENERIC_TITLE_TOKENS.has(value)) return
    out.push(value)
  }
  const addWithSceneAffixes = token => {
    add(token)
    for (const mark of ['夜', '晨', '暮', '雨', '雪', '风', '春', '夏', '秋', '冬']) {
      if (token.endsWith(mark) && token.length > 2) add(token.slice(0, -1))
      if (token.startsWith(mark) && token.length > 2) add(token.slice(1))
    }
  }
  for (const chunk of text.split(/[\s\p{P}\p{S}]+/u).filter(Boolean)) {
    for (const piece of chunk.split(COMPARISON_TITLE_PARTICLES).filter(Boolean)) {
      if (piece.length >= 2 && piece.length <= 4) addWithSceneAffixes(piece)
      else if (piece.length > 4) {
        for (const sub of piece.split(COMPARISON_TITLE_ACTIONS).filter(Boolean)) addWithSceneAffixes(sub)
      }
    }
  }
  return out
}

function cmpEvidenceQuotes(book) {
  const out = []
  const pushList = list => {
    for (const entry of cmpArr(list)) {
      if (!entry || typeof entry !== 'object') continue
      const quote = cmpText(entry.quote, 1000)
      if (quote) out.push(quote)
    }
  }
  const summary = cmpObj(book?.summary)
  for (const key of ['techniques', 'generalTechniques']) {
    for (const tech of cmpArr(summary[key])) {
      if (tech && typeof tech === 'object') pushList(tech.evidence)
    }
  }
  for (const target of cmpArr(book?.special)) {
    if (!target || typeof target !== 'object') continue
    for (const item of cmpArr(target.items)) {
      if (item && typeof item === 'object') pushList(item.evidence)
    }
  }
  for (const deep of [...cmpArr(book?.deepReads), ...cmpArr(summary.deepReads)]) {
    if (!deep || typeof deep !== 'object') continue
    if (Array.isArray(deep.items)) {
      for (const item of deep.items) if (item && typeof item === 'object') pushList(item.evidence)
    } else {
      pushList(deep.evidence)
    }
  }
  return out
}

function cmpCollectForbidden(input, books) {
  const set = new Set()
  const quoteSet = new Set()
  cmpAddTermList(set, input?.forbiddenTerms)
  for (const book of books) {
    if (!book || typeof book !== 'object') continue
    const summary = cmpObj(book.summary)
    cmpAddTermList(set, book.forbiddenTerms)
    cmpAddTerm(set, book.workTitle)
    cmpAddTerm(set, book.title)
    cmpAddTerm(set, summary.title)
    cmpAddTerm(set, book.author)
    cmpAddTerm(set, summary.author)
    cmpCollectCharacterTerms(set, summary.characters)
    cmpCollectNamedTerms(set, summary.world)
    cmpCollectNamedTerms(set, summary.factions)
    cmpCollectNamedTerms(set, summary.locations)
    cmpCollectNamedTerms(set, summary.world?.factions)
    cmpCollectNamedTerms(set, summary.world?.locations)
    for (const chapter of cmpArr(book.chapters)) {
      if (!chapter || typeof chapter !== 'object') continue
      for (const term of cmpChapterTitleTerms(chapter.title)) cmpAddTerm(set, term)
    }
    for (const quote of cmpEvidenceQuotes(book)) {
      quoteSet.add(quote)
      cmpAddTerm(set, quote)
    }
  }
  const quotes = [...quoteSet]
  return { forbiddenTerms: [...set], quotes }
}

function cmpNormalizeChars(text) {
  const source = String(text ?? '').toLowerCase()
  let norm = ''
  const map = []
  for (let index = 0; index < source.length; index += 1) {
    const ch = source[index]
    if (COMPARISON_STRIP_RE.test(ch)) continue
    norm += ch
    map.push(index)
  }
  return { norm, map }
}

function cmpQuoteOverlaps(text, quote, min = 8) {
  const left = cmpNormalizeChars(text)
  const right = cmpNormalizeChars(quote).norm
  if (right.length < min) return []
  const out = []
  let index = 0
  while (index + min <= left.norm.length) {
    if (!right.includes(left.norm.slice(index, index + min))) { index += 1; continue }
    let length = min
    while (index + length < left.norm.length && right.includes(left.norm.slice(index, index + length + 1))) {
      length += 1
    }
    const start = left.map[index]
    const end = left.map[index + length - 1] + 1
    out.push({ start, end, fragment: text.slice(start, end) })
    index += length
  }
  return out
}

function cmpFieldLeaks(text, forbiddenTerms, quotes) {
  const hits = []
  if (!text) return hits
  const lower = text.toLowerCase()
  for (const term of cmpArr(forbiddenTerms)) {
    const needle = cmpText(term, 4000).toLowerCase()
    if (needle && lower.includes(needle)) hits.push({ field: '', kind: 'forbidden-term', term: cmpText(term, 4000) })
  }
  for (const quote of cmpArr(quotes)) {
    for (const overlap of cmpQuoteOverlaps(text, quote, 8)) {
      hits.push({ field: '', kind: 'quote-overlap', term: overlap.fragment })
    }
  }
  return hits
}

/**
 * 检查待筛选通用候选的通用字段是否夹带来源专名或原文长片段。
 * 只检查 name / practice / whenToUse / effect / exceptions，不把出处元数据当作泄漏。
 */
export function findGeneralCandidateLeaks(candidate = {}, forbiddenTerms = [], quotes = []) {
  const fields = candidate && typeof candidate === 'object' ? candidate : {}
  const hits = []
  const seen = new Set()
  const push = hit => {
    const key = `${hit.field}\u0000${hit.kind}\u0000${hit.term}`
    if (seen.has(key)) return
    seen.add(key)
    hits.push(hit)
  }
  for (const field of COMPARISON_FIELDS) {
    const text = typeof fields[field] === 'string' ? fields[field] : ''
    if (!text) continue
    for (const hit of cmpFieldLeaks(text, forbiddenTerms, quotes)) {
      push({ field, kind: hit.kind, term: hit.term })
    }
  }
  return hits
}

function cmpEscapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function cmpReplaceTerms(text, forbiddenTerms, placeholder) {
  let out = text
  const terms = cmpArr(forbiddenTerms).map(term => cmpText(term, 4000)).filter(Boolean)
  terms.sort((a, b) => b.length - a.length)
  for (const term of terms) {
    out = out.replace(new RegExp(cmpEscapeRegExp(term), 'gi'), placeholder)
  }
  return out
}

function cmpReplaceQuoteOverlaps(text, quotes, placeholder) {
  let out = text
  for (let pass = 0; pass < 32; pass += 1) {
    let best = null
    for (const quote of cmpArr(quotes)) {
      for (const match of cmpQuoteOverlaps(out, quote, 8)) {
        if (!best || match.start < best.start || (match.start === best.start && match.end > best.end)) best = match
      }
    }
    if (!best) break
    out = `${out.slice(0, best.start)}${placeholder}${out.slice(best.end)}`
  }
  return out
}

function cmpSanitizeField(value, forbiddenTerms, quotes, max) {
  let out = String(value ?? '')
  for (let pass = 0; pass < 5; pass += 1) {
    const before = out
    out = cmpReplaceTerms(out, forbiddenTerms, '〔具体对象略〕')
    out = cmpReplaceQuoteOverlaps(out, quotes, '〔原句略〕')
    if (out === before) break
  }
  let needsReview = false
  if (cmpFieldLeaks(out, forbiddenTerms, quotes).length > 0) {
    needsReview = true
    out = '〔需人工复核：具体来源已略〕'
    if (cmpFieldLeaks(out, forbiddenTerms, quotes).length > 0) out = ''
  }
  return { value: out.slice(0, max), needsReview }
}

function cmpNormalizeEvidence(list, fallback, chapterMap, scopeChapterIds, workId, workTitle) {
  const out = []
  for (const raw of cmpArr(list)) {
    if (!raw || typeof raw !== 'object') continue
    const chapterId = cmpText(raw.chapterId, 120) || cmpText(fallback.chapterId, 120)
    if (scopeChapterIds.size > 0 && !scopeChapterIds.has(chapterId)) continue
    const quote = cmpText(raw.quote, 1000)
    if (!quote) continue
    const chapterTitle = cmpText(raw.chapterTitle, 200) || cmpText(raw.title, 200)
      || cmpText(fallback.chapterTitle, 200) || cmpText(chapterMap.get(chapterId), 200)
    const entry = {
      workId: cmpText(workId, 120),
      workTitle: cmpText(workTitle, 200),
      chapterId,
      chapterTitle,
      quote,
      verified: raw.verified === true,
    }
    const segmentId = cmpText(raw.segmentId, 120)
    if (segmentId) entry.segmentId = segmentId
    const start = cmpNumber(raw.chapterStart)
    const end = cmpNumber(raw.chapterEnd)
    if (start !== null) entry.chapterStart = start
    if (end !== null) entry.chapterEnd = end
    out.push(entry)
  }
  return out
}

function cmpAbstractForGroup(text, forbiddenTerms, quotes) {
  let out = cmpReplaceTerms(String(text ?? ''), forbiddenTerms, '')
  out = cmpReplaceQuoteOverlaps(out, quotes, '')
  return cmpNormKey(out)
}

function cmpPublicRow(row, pathId) {
  const out = {
    pathId,
    pathName: row.pathName,
    trigger: row.trigger,
    practice: row.practice,
    effect: row.effect,
    exceptions: row.exceptions,
    narrative: row.narrative,
    evidence: row.evidence,
    sourceKind: row.sourceKind,
  }
  if (row.verdict) out.verdict = row.verdict
  return out
}

function cmpPositiveRow(row) {
  if (!row.verdict) return true
  return COMPARISON_POSITIVE_VERDICTS.has(row.verdict)
}

function cmpConsequenceGap(bookTitle, rows) {
  return rows.every(row => row.narrative?.consequences === COMPARISON_UNKNOWN)
    ? `${bookTitle}：现有档案未覆盖该路径的叙事后果。`
    : ''
}

/**
 * 确定性多书比较：只整理输入的已有档案、专项学习与精读结果，不补拆、不调用模型。
 * 纯函数，不读写磁盘，不修改入参。
 */
export function buildComparison(input = {}) {
  const raw = cmpObj(input)
  const question = cmpText(raw.question, 1000)
  const dimension = cmpText(raw.dimension, 30)
  const qKey = cmpNormKey(question)
  const qTokens = cmpQuestionTokens(question)
  const hasCriteria = Boolean(question || dimension)
  const scope = cmpObj(raw.scope)
  const includeArchives = scope.includeArchives !== false
  const includeSpecial = scope.includeSpecial !== false
  const scopeChapterIds = new Set(
    cmpArr(scope.chapterIds).filter(value => typeof value === 'string' && value.trim()).map(value => value.trim()),
  )
  const rawBooks = cmpArr(raw.books).filter(book => book && typeof book === 'object')
  const { forbiddenTerms, quotes } = cmpCollectForbidden(raw, rawBooks)
  const id = `cmp_${randomShortId(6)}`

  const questionMatches = parts => {
    if (!question) return true
    const haystack = parts.filter(Boolean).join('\n').toLowerCase()
    if (qTokens.length === 0) return haystack.includes(qKey)
    return qTokens.some(token => haystack.includes(token))
  }

  const bookStates = []
  for (let bookIndex = 0; bookIndex < rawBooks.length; bookIndex += 1) {
    const book = rawBooks[bookIndex]
    const workId = cmpText(book.workId, 120)
    const workTitle = cmpText(book.workTitle, 200)
    const summary = cmpObj(book.summary)
    const chapterList = cmpArr(book.chapters).filter(chapter => chapter && typeof chapter === 'object')
    const chapterMap = new Map()
    for (const chapter of chapterList) {
      const chapterId = cmpText(chapter.chapterId, 120)
      if (chapterId) chapterMap.set(chapterId, cmpText(chapter.title, 200))
    }
    const rows = []
    const recordMissing = () => { missingEvidence += 1 }
    let missingEvidence = 0
    let matchedSpecial = 0

    if (hasCriteria && includeArchives) {
      for (const key of ['techniques', 'generalTechniques']) {
        for (const tech of cmpArr(summary[key])) {
          if (!tech || typeof tech !== 'object') continue
          const name = cmpText(tech.name, 120)
          const itemDimension = cmpText(tech.dimension, 30)
          const practice = cmpText(tech.practice ?? tech.how, 4000)
          const scopeValue = cmpText(tech.scope, 60)
          const trigger = cmpText(
            tech.whenToUse ?? tech.trigger ?? tech.conditions
              ?? (scopeValue && scopeValue !== 'work' && scopeValue !== 'general' ? scopeValue : ''),
            2000,
          )
          const effect = cmpText(tech.effect ?? tech.whyItWorks, 2000)
          const exceptions = cmpText(tech.exceptions ?? tech.counterexample, 2000)
          if (dimension) {
            if (itemDimension && itemDimension !== dimension) continue
            if (!itemDimension && !question) continue
          }
          if (question && !questionMatches([name, itemDimension, practice, trigger, effect, exceptions])) continue
          const evidence = cmpNormalizeEvidence(
            tech.evidence,
            { chapterId: tech.chapterId, chapterTitle: tech.chapterTitle || tech.title },
            chapterMap, scopeChapterIds, workId, workTitle,
          )
          if (evidence.length === 0) { recordMissing(); continue }
          const pathName = name || cmpPracticePathName(practice, qTokens) || COMPARISON_UNKNOWN
          rows.push({
            pathName,
            trigger: cmpPresent(trigger),
            practice: cmpPresent(practice),
            effect: cmpPresent(effect),
            exceptions: cmpPresent(exceptions),
            narrative: {
              goal: COMPARISON_UNKNOWN,
              readerKnown: COMPARISON_UNKNOWN,
              saidOrOmitted: COMPARISON_UNKNOWN,
              consequences: COMPARISON_UNKNOWN,
            },
            evidence,
            sourceKind: 'archive',
            _bookIndex: bookIndex,
            _dimension: itemDimension,
          })
        }
      }
    }

    const addSpecialLike = (target, sourceKind) => {
      const targetId = cmpText(target.targetId ?? target.id, 120)
      const targetChapterId = cmpText(target.chapterId, 120)
      if (scopeChapterIds.size > 0 && targetChapterId && !scopeChapterIds.has(targetChapterId)) return false
      const targetDimension = cmpText(target.dimension, 30)
      if (dimension) {
        if (targetDimension && targetDimension !== dimension) return false
        if (!targetDimension && !question) return false
      }
      const targetQuestion = cmpText(target.question, 1000)
      const targetQKey = cmpNormKey(targetQuestion)
      if (question && targetQuestion && targetQKey !== qKey) return false
      const items = cmpArr(target.items).filter(item => item && typeof item === 'object')
      if (items.length === 0) {
        const status = cmpText(target.status, 40).toLowerCase()
        if (['failed', 'error', 'pending', 'paused', 'queued', 'running', 'cancelled', 'canceled', 'stopped'].includes(status)) {
          const label = targetQuestion || targetId || targetChapterId || '未命名专项'
          gaps.push(`专项学习「${label}」状态为 ${status}，暂无已完成结果。`)
        }
        return false
      }
      const targetCoverage = cmpObj(target.coverage)
      if (Object.keys(targetCoverage).length > 0) {
        const targetAnalyzed = cmpNumber(targetCoverage.analyzedChapters)
        const targetTotal = cmpNumber(targetCoverage.totalChapters)
        if (targetAnalyzed !== null || targetTotal !== null) {
          if (targetAnalyzed === null || targetTotal === null || targetAnalyzed < targetTotal) {
            gaps.push(`专项范围覆盖不完整：已分析 ${targetAnalyzed ?? '未知'} / ${targetTotal ?? '未知'} 章。`)
          }
        }
        for (const rawGap of cmpArr(targetCoverage.gaps)) {
          const gap = cmpText(rawGap, 500)
          if (gap) gaps.push(`专项范围：${gap}`)
        }
      }
      let included = false
      for (const item of items) {
        const itemDimension = cmpText(item.dimension, 30)
        if (dimension && itemDimension && itemDimension !== dimension) continue
        const itemQuestion = cmpText(item.question, 1000)
        if (question && itemQuestion && cmpNormKey(itemQuestion) !== qKey) continue
        const practice = cmpText(item.practice ?? item.how, 4000)
        const observation = cmpText(item.observation, 2000)
        const trigger = cmpText(item.conditions ?? item.trigger ?? item.whenToUse, 2000)
        const effect = cmpText(item.effect ?? item.whyItWorks, 2000)
        const exceptions = cmpText(item.exceptions, 2000)
        const narrative = cmpObj(item.narrative)
        let relevant
        if (question && targetQKey === qKey && targetQuestion) relevant = true
        else if (question) {
          relevant = questionMatches([
            practice, observation, trigger, effect, exceptions,
            narrative.goal, narrative.readerKnown, narrative.saidOrOmitted, narrative.consequences,
          ])
        } else relevant = Boolean(dimension)
        if (!relevant) continue
        const evidence = cmpNormalizeEvidence(
          item.evidence,
          { chapterId: targetChapterId, chapterTitle: target.chapterTitle },
          chapterMap, scopeChapterIds, workId, workTitle,
        )
        if (evidence.length === 0) { recordMissing(); continue }
        const pathName = cmpText(item.name, 120) || cmpPracticePathName(practice, qTokens)
          || cmpFirstClause(observation) || COMPARISON_UNKNOWN
        rows.push({
          pathName,
          trigger: cmpPresent(trigger),
          practice: cmpPresent(practice),
          effect: cmpPresent(effect),
          exceptions: cmpPresent(exceptions),
          narrative: {
            goal: cmpPresent(narrative.goal, 1000),
            readerKnown: cmpPresent(narrative.readerKnown, 1000),
            saidOrOmitted: cmpPresent(narrative.saidOrOmitted, 1000),
            consequences: cmpPresent(narrative.consequences, 1000),
          },
          evidence,
          sourceKind,
          verdict: COMPARISON_VERDICTS.has(item.verdict) ? item.verdict : 'unsure',
          _bookIndex: bookIndex,
          _dimension: targetDimension || itemDimension,
        })
        included = true
      }
      return included
    }

    const gaps = []
    if (hasCriteria && includeSpecial) {
      for (const target of cmpArr(book.special)) {
        if (!target || typeof target !== 'object') continue
        if (addSpecialLike(target, 'special')) matchedSpecial += 1
      }
      for (const deep of [...cmpArr(book.deepReads), ...cmpArr(summary.deepReads)]) {
        if (!deep || typeof deep !== 'object') continue
        if (Array.isArray(deep.items)) {
          if (addSpecialLike(deep, 'deep-read')) matchedSpecial += 1
          continue
        }
        const deepDimension = cmpText(deep.dimension, 30)
        if (dimension) {
          if (deepDimension && deepDimension !== dimension) continue
          if (!deepDimension && !question) continue
        }
        const deepQuestion = cmpText(deep.question, 1000)
        if (question && deepQuestion && cmpNormKey(deepQuestion) !== qKey) continue
        const practice = cmpText(deep.practice ?? deep.corePractice, 4000)
          || (Array.isArray(deep.whyItWorks)
            ? deep.whyItWorks.map(entry => typeof entry === 'string'
              ? entry
              : cmpText(entry?.point || entry?.explanation || entry?.text, 1000)).filter(Boolean).join('；')
            : '')
          || cmpText(deep.observation, 4000)
        if (!practice) continue
        const trigger = cmpText(deep.conditions ?? deep.whenToUse, 2000)
        const effect = cmpText(deep.effect ?? deep.verdict, 2000)
        const exceptions = cmpText(deep.exceptions, 2000)
        const narrative = cmpObj(deep.narrative)
        if (question && !questionMatches([
          deep.title, deep.topic, deep.focus, deep.question, practice, trigger, effect, exceptions,
          narrative.goal, narrative.readerKnown, narrative.saidOrOmitted, narrative.consequences,
        ])) continue
        const evidence = cmpNormalizeEvidence(
          deep.evidence,
          { chapterId: deep.chapterId || deep.chapterIds?.[0], chapterTitle: deep.chapterTitle },
          chapterMap, scopeChapterIds, workId, workTitle,
        )
        if (evidence.length === 0) { recordMissing(); continue }
        rows.push({
          pathName: cmpText(deep.name, 120) || cmpText(deep.title, 120)
            || cmpPracticePathName(practice, qTokens) || COMPARISON_UNKNOWN,
          trigger: cmpPresent(trigger),
          practice: cmpPresent(practice),
          effect: cmpPresent(effect),
          exceptions: cmpPresent(exceptions),
          narrative: {
            goal: cmpPresent(narrative.goal, 1000),
            readerKnown: cmpPresent(narrative.readerKnown, 1000),
            saidOrOmitted: cmpPresent(narrative.saidOrOmitted, 1000),
            consequences: cmpPresent(narrative.consequences, 1000),
          },
          evidence,
          sourceKind: 'deep-read',
          _bookIndex: bookIndex,
          _dimension: deepDimension,
        })
        matchedSpecial += 1
      }
    }

    const coverage = cmpObj(book.coverage)
    let analyzed = cmpNumber(coverage.analyzedChapters)
    if (analyzed === null && Array.isArray(coverage.analyzedChapters)) analyzed = coverage.analyzedChapters.length
    let total = cmpNumber(coverage.totalChapters)
    if (total === null) total = chapterList.length > 0 ? chapterList.length : null
    if (analyzed === null || total === null) {
      gaps.push('覆盖信息不完整：缺少已分析章节数或总章节数，不能确认比较范围。')
    } else if (analyzed < total) {
      gaps.push(`未分析章节：已分析 ${analyzed} / ${total} 章，结论只覆盖已分析部分。`)
    }
    if (scopeChapterIds.size > 0) {
      gaps.push(`比较范围限定章节：${[...scopeChapterIds].join('、')}；其余章节未纳入。`)
    }
    if (!includeArchives) gaps.push('本次比较未纳入原书档案技法。')
    if (!includeSpecial) gaps.push('本次比较未纳入专项学习结果。')
    else {
      const hasSpecialInput = cmpArr(book.special).length > 0
      if (!hasSpecialInput) gaps.push('该书尚无已学专项结果。')
      else if (matchedSpecial === 0) gaps.push('没有与当前问题、维度和范围匹配的已学专项结果。')
    }
    if (!hasCriteria) gaps.push('未提供比较问题或维度，未比较任何内容。')
    if (hasCriteria && rows.length === 0) gaps.push('没有找到与当前问题/维度相关且带可回查证据的已学内容。')
    if (missingEvidence > 0) gaps.push(`有 ${missingEvidence} 条相关内容缺少可回查的原文证据，未纳入比较。`)
    let verifiedCount = 0
    let evidenceCount = 0
    for (const row of rows) {
      for (const evidence of row.evidence) {
        evidenceCount += 1
        if (evidence.verified) verifiedCount += 1
      }
    }
    const unverifiedCount = evidenceCount - verifiedCount
    if (unverifiedCount > 0) {
      gaps.push(`有 ${unverifiedCount} 条证据尚未回查原文，只有回查为真的证据可作为已验证结论。`)
    }
    const uniqueGaps = cmpUnique(gaps, 1000)
    const honestNote = cmpText(coverage.honestNote, 1000)
      || (analyzed !== null && total !== null
        ? `已分析 ${analyzed} / ${total} 章；未自动补拆。`
        : '未提供可核实的覆盖说明；未自动补拆。')
    const sufficient = rows.length > 0 && evidenceCount > 0 && verifiedCount > 0
    let note
    if (rows.length === 0) note = uniqueGaps.find(item => item.includes('没有找到')) || COMPARISON_UNKNOWN
    else if (!sufficient) note = '有相关记录，但证据均未回查，覆盖不足，不能作为可靠结论。'
    else if (uniqueGaps.length > 0) note = `已收集 ${rows.length} 条相关观察，其中 ${verifiedCount} 条证据已回查；${uniqueGaps.join('；')}`
    else note = `已收集 ${rows.length} 条相关观察，证据均已回查。`
    bookStates.push({
      workId, workTitle, rows, gaps: uniqueGaps, analyzed, total, honestNote, note, sufficient,
      evidenceCount, verifiedCount,
    })
  }

  const pathMap = new Map()
  for (const state of bookStates) {
    for (const row of state.rows) {
      const rawNameKey = cmpNormKey(row.pathName)
      const abstractName = cmpAbstractForGroup(row.pathName, forbiddenTerms, quotes) || rawNameKey
      const abstractPractice = cmpAbstractForGroup(row.practice, forbiddenTerms, quotes) || cmpNormKey(row.practice)
      const namedPath = row.pathName && row.pathName !== COMPARISON_UNKNOWN
      // A named narrative path is the same learning path across archive and
      // special-learning sources even when their practice wording differs.
      // Fall back to practice text only when no abstract path name is usable.
      const key = namedPath ? abstractName : `${abstractName}::${abstractPractice}`
      let path = pathMap.get(key)
      if (!path) {
        path = {
          pathId: `pth_${cmpHash(key)}`,
          name: row.pathName || cmpFirstClause(row.practice) || COMPARISON_UNKNOWN,
          dimension: dimension || row._dimension || '其他',
          rows: [],
        }
        pathMap.set(key, path)
      } else if (path.dimension === '其他' && row._dimension) {
        path.dimension = row._dimension
      }
      path.rows.push(row)
      row.pathId = path.pathId
    }
  }

  const paths = []
  for (const path of pathMap.values()) {
    const byBook = []
    const conditions = cmpUnique(path.rows.map(row => row.trigger).filter(value => value !== COMPARISON_UNKNOWN), 2000)
    const exceptions = cmpUnique(path.rows.map(row => row.exceptions).filter(value => value !== COMPARISON_UNKNOWN), 2000)
    const pathGaps = []
    for (const state of bookStates) {
      const bookRows = path.rows.filter(row => row._bookIndex === bookStates.indexOf(state))
      if (bookRows.length === 0) continue
      const label = state.workTitle || state.workId || `作品 ${bookStates.indexOf(state) + 1}`
      byBook.push({
        workId: state.workId,
        workTitle: state.workTitle,
        rows: bookRows.map(row => cmpPublicRow(row, path.pathId)),
      })
      if (state.analyzed !== null && state.total !== null && state.analyzed < state.total) {
        pathGaps.push(`${label}：未覆盖全部章节（已分析 ${state.analyzed} / ${state.total} 章）。`)
      }
      let unverified = 0
      let verified = 0
      for (const row of bookRows) {
        for (const evidence of row.evidence) {
          if (evidence.verified) verified += 1
          else unverified += 1
        }
      }
      if (verified === 0 && unverified > 0) pathGaps.push(`${label}：该路径的证据均未回查原文。`)
      else if (unverified > 0) pathGaps.push(`${label}：该路径有 ${unverified} 条证据尚未回查原文。`)
      const consequenceGap = cmpConsequenceGap(label, bookRows)
      if (consequenceGap) pathGaps.push(consequenceGap)
    }
    paths.push({
      pathId: path.pathId,
      name: path.name,
      dimension: path.dimension,
      byBook,
      conditions,
      exceptions,
      gaps: cmpUnique(pathGaps, 1000),
      _rows: path.rows,
    })
  }

  const coverageNotes = []
  if (rawBooks.length === 0) coverageNotes.push('未提供可比较的作品，无法形成多书比较结论。')
  for (const state of bookStates) {
    const label = state.workTitle || state.workId || '未命名作品'
    coverageNotes.push(`${label}：${state.sufficient ? '证据覆盖可用' : '覆盖或证据不足'}；${state.note}`)
  }
  if (hasCriteria) {
    coverageNotes.push(`比较范围：${[
      question ? `问题「${question}」` : '',
      dimension ? `维度「${dimension}」` : '',
    ].filter(Boolean).join('，')}；只整理已有档案与已学专项，未自动补拆、未调用模型。`)
  } else {
    coverageNotes.push('未提供比较问题或维度，未比较任何内容，也未自动补拆或调用模型。')
  }
  const nonPositiveRows = paths.reduce((count, path) => count + path._rows.filter(row => !cmpPositiveRow(row)).length, 0)
  if (nonPositiveRows > 0) {
    coverageNotes.push(`另有 ${nonPositiveRows} 条普通、缺陷、不涉及或看不准的记录只作观察列出，不进入正面候选推荐。`)
  }
  const honestNote = [
    '本比较仅基于输入的已有档案与已学专项结果作确定性整理，未自动补拆、未调用模型；',
    '未分析章节、缺少专项与未回查证据均保留在覆盖说明中，未覆盖的叙事后果标为未知，不作外推。',
    ...coverageNotes,
  ].join('\n')

  const positivePaths = paths.map(path => ({
    path,
    rows: path._rows.filter(cmpPositiveRow),
  }))
  const comparedWorks = bookStates.map(state => ({ workId: state.workId, workTitle: state.workTitle }))
  const comparisonPaths = paths.map(path => ({
    pathId: path.pathId,
    name: path.name,
    dimension: path.dimension,
    conditions: path.conditions,
    exceptions: path.exceptions,
    verdicts: cmpUnique(path._rows.map(row => row.verdict).filter(Boolean), 40),
    workIds: cmpUnique(path._rows.map(row => bookStates[row._bookIndex]?.workId).filter(Boolean), 120),
  }))
  const candidates = []
  for (let pathIndex = 0; pathIndex < positivePaths.length; pathIndex += 1) {
    const { path, rows } = positivePaths[pathIndex]
    if (rows.length === 0) continue
    const rawFields = {
      name: path.name || `路径 ${pathIndex + 1}`,
      practice: cmpUnique(rows.map(row => row.practice).filter(value => value !== COMPARISON_UNKNOWN), 4000).join('；') || COMPARISON_UNKNOWN,
      whenToUse: cmpUnique(rows.map(row => row.trigger).filter(value => value !== COMPARISON_UNKNOWN), 2000).join('；') || COMPARISON_UNKNOWN,
      effect: cmpUnique(rows.map(row => row.effect).filter(value => value !== COMPARISON_UNKNOWN), 2000).join('；') || COMPARISON_UNKNOWN,
      exceptions: cmpUnique(rows.map(row => row.exceptions).filter(value => value !== COMPARISON_UNKNOWN), 2000).join('；') || COMPARISON_UNKNOWN,
    }
    const maxByField = { name: 120, practice: 4000, whenToUse: 2000, effect: 2000, exceptions: 2000 }
    const cleaned = {}
    const needsReview = []
    for (const field of COMPARISON_FIELDS) {
      const result = cmpSanitizeField(rawFields[field], forbiddenTerms, quotes, maxByField[field])
      cleaned[field] = result.value
      if (result.needsReview) {
        needsReview.push({ field, reason: '脱敏后仍检测到来源泄漏，已替换为抽象指代并标记人工复核。' })
      }
    }
    const evidence = []
    const seenEvidence = new Set()
    for (const row of rows) {
      for (const entry of row.evidence) {
        const key = `${entry.workId}\u0000${entry.chapterId}\u0000${entry.quote}\u0000${entry.verified}`
        if (seenEvidence.has(key)) continue
        seenEvidence.add(key)
        evidence.push({
          ...entry,
          pathId: path.pathId,
          sourceKind: row.sourceKind,
          ...(row.verdict ? { verdict: row.verdict } : {}),
        })
      }
    }
    const candidate = {
      name: cleaned.name,
      dimension: path.dimension || '其他',
      practice: cleaned.practice,
      whenToUse: cleaned.whenToUse,
      effect: cleaned.effect,
      exceptions: cleaned.exceptions,
      scope: 'general',
      status: 'candidate',
      origin: 'comparison',
      source: { note: COMPARISON_SOURCE_NOTE },
      comparison: {
        comparisonId: id,
        question,
        dimension,
        comparedWorks,
        paths: comparisonPaths,
        coverageNotes,
        evidence,
      },
    }

    let remaining = findGeneralCandidateLeaks(candidate, forbiddenTerms, quotes)
    let guard = 0
    while (remaining.length > 0 && guard < 6) {
      guard += 1
      for (const hit of remaining) {
        if (!COMPARISON_FIELDS.includes(hit.field)) continue
        candidate[hit.field] = hit.field === 'name' ? path.pathId : ''
        needsReview.push({ field: hit.field, reason: '最终字段复查仍检测到来源泄漏，已改用抽象占位。' })
      }
      remaining = findGeneralCandidateLeaks(candidate, forbiddenTerms, quotes)
    }
    if (remaining.length > 0) {
      for (const field of COMPARISON_FIELDS) {
        candidate[field] = field === 'name' ? path.pathId : ''
      }
      needsReview.push({ field: 'all', reason: '最终字段复查仍检测到来源泄漏，通用字段已置空。' })
    }
    if (needsReview.length > 0) {
      const seenReview = new Set()
      candidate.needsReview = needsReview.filter(entry => {
        const key = `${entry.field}\u0000${entry.reason}`
        if (seenReview.has(key)) return false
        seenReview.add(key)
        return true
      })
    }
    candidates.push(candidate)
  }

  const books = bookStates.map(state => ({
    workId: state.workId,
    workTitle: state.workTitle,
    sufficient: state.sufficient,
    note: state.note,
    coverage: {
      analyzedChapters: state.analyzed,
      totalChapters: state.total,
      honestNote: state.honestNote,
      gaps: state.gaps,
    },
    rows: state.rows.map(row => cmpPublicRow(row, row.pathId)),
  }))

  const cleanPaths = paths.map(({ _rows, ...path }) => path)
  return {
    id,
    question,
    dimension,
    createdAt: nowIso(),
    books,
    paths: cleanPaths,
    candidates,
    coverageNotes,
    honestNote,
  }
}

/** Cross-work apprentice knowledge base: reusable techniques only, with provenance. */
export function createKnowledgeService({ dataRoot }) {
  const dir = join(dataRoot, 'knowledge')
  const comparisonsDir = join(dir, 'comparisons')
  const itemsFile = join(dir, 'items.json')
  const deletedFile = join(dir, 'deleted.json')
  const locks = new KeyedMutex()

  async function init() {
    await writeJsonAtomic(join(dir, '.keep.json'), { updatedAt: nowIso() })
  }

  async function readItems() {
    const data = await readJson(itemsFile, null)
    if (!data) return []
    const items = Array.isArray(data) ? data : (Array.isArray(data.items) ? data.items : [])
    return items.filter(item => item && typeof item === 'object').map(item => ({
      ...item,
      genres: cleanGenres(item.genres),
      conflictGroup: cleanConflictGroup(item.conflictGroup),
    }))
  }

  async function writeItems(items) {
    await writeJsonAtomic(itemsFile, { schemaVersion: 1, updatedAt: nowIso(), items })
  }

  async function readDeleted() {
    const data = await readJson(deletedFile, null)
    return new Set(Array.isArray(data?.keys) ? data.keys : [])
  }

  async function writeDeleted(keys) {
    await writeJsonAtomic(deletedFile, { updatedAt: nowIso(), keys: [...keys].slice(-5000) })
  }

  function normalizeItem(input, previous = null) {
    const item = previous ? { ...previous } : {
      id: `k_${Date.now().toString(36)}_${randomShortId(3)}`,
      createdAt: nowIso(),
      origin: 'author',
      key: '',
      scope: 'general',
      workId: '',
      workTitle: '',
      status: 'active',
      favorite: false,
      rating: null,
      authorEdited: false,
      source: null,
      genres: [],
      conflictGroup: '',
      evidence: [],
      evidenceLinks: [],
      feedbackIds: [],
      needsNarrowing: false,
      conditionWarning: '',
    }
    const comparisonNew = !previous && input.origin === 'comparison'
    if (comparisonNew) {
      item.origin = 'comparison'
      item.scope = 'general'
      item.workId = ''
      item.workTitle = ''
      if (input.status === undefined) item.status = 'candidate'
    }
    for (const [key, spec] of Object.entries(STRING_FIELDS)) {
      if (input[key] === undefined) continue
      item[key] = cleanField(input[key], spec)
    }
    if (!item.name) throw new WorkshopError('invalid-input', '知识条目的名称不能为空。')
    item.dimension = item.dimension || '其他'
    if (input.scope !== undefined && !comparisonNew) {
      if (!KNOWLEDGE_SCOPES.includes(input.scope)) throw new WorkshopError('invalid-input', 'scope 只能是 work 或 general。')
      item.scope = input.scope
    }
    if (input.workId !== undefined && !comparisonNew) {
      item.workId = typeof input.workId === 'string' ? input.workId.trim().slice(0, 120) : ''
      if (item.scope === 'general' && input.keepWorkContext !== true) item.workId = ''
      if (item.scope === 'work' && !item.workId) throw new WorkshopError('invalid-input', '作品专属条目必须带 workId。')
    }
    if (input.workTitle !== undefined && !comparisonNew) item.workTitle = typeof input.workTitle === 'string' ? input.workTitle.trim().slice(0, 200) : ''
    if (input.status !== undefined) {
      if (!KNOWLEDGE_STATUSES.includes(input.status)) throw new WorkshopError('invalid-input', 'status 只能是 candidate / active / disabled。')
      item.status = input.status
    }
    if (input.favorite !== undefined) item.favorite = Boolean(input.favorite)
    if (input.rating !== undefined) item.rating = cleanRating(input.rating)
    if (input.source !== undefined) item.source = cleanSource(input.source)
    if (input.authorNote !== undefined) item.authorNote = cleanField(input.authorNote, STRING_FIELDS.authorNote)
    if (input.genres !== undefined) item.genres = cleanGenres(input.genres)
    else item.genres = cleanGenres(item.genres)
    if (input.conflictGroup !== undefined) item.conflictGroup = cleanConflictGroup(input.conflictGroup)
    else item.conflictGroup = cleanConflictGroup(item.conflictGroup)
    if (input.evidence !== undefined) item.evidence = cleanEvidence(input.evidence)
    else item.evidence = cleanEvidence(item.evidence)
    if (input.evidenceLinks !== undefined) item.evidenceLinks = cleanEvidenceLinks(input.evidenceLinks)
    else item.evidenceLinks = cleanEvidenceLinks(item.evidenceLinks)
    if (input.feedbackIds !== undefined) item.feedbackIds = cleanIdList(input.feedbackIds)
    else item.feedbackIds = cleanIdList(item.feedbackIds)
    if (input.feedbackId !== undefined) {
      item.feedbackId = typeof input.feedbackId === 'string' ? input.feedbackId.trim().slice(0, 120) : ''
    } else if (typeof item.feedbackId !== 'string') {
      item.feedbackId = ''
    } else {
      item.feedbackId = item.feedbackId.trim().slice(0, 120)
    }
    if (input.actor === 'ai' || input.actor === 'author') item.actor = input.actor
    if (input.feedbackDecision !== undefined) {
      item.feedbackDecision = typeof input.feedbackDecision === 'string' ? input.feedbackDecision.trim().slice(0, 30) : ''
    }
    if (input.needsNarrowing !== undefined) item.needsNarrowing = input.needsNarrowing === true
    else item.needsNarrowing = item.needsNarrowing === true
    if (input.conditionWarning !== undefined) item.conditionWarning = cleanWarning(input.conditionWarning)
    else item.conditionWarning = cleanWarning(item.conditionWarning)
    if (input.comparison !== undefined) item.comparison = cleanComparison(input.comparison)
    else if (comparisonNew) item.comparison = null
    if (!previous && input.origin === 'apprentice-feedback') {
      item.origin = 'apprentice-feedback'
      item.feedbackId = typeof input.feedbackId === 'string' ? input.feedbackId.trim().slice(0, 120) : ''
      item.feedbackIds = cleanIdList(input.feedbackIds)
      item.actor = input.actor === 'ai' ? 'ai' : 'author'
    }
    if (comparisonNew) {
      item.origin = 'comparison'
      item.scope = 'general'
      item.workId = ''
      item.workTitle = ''
      item.actor = 'author'
    }
    if (item.scope === 'general' && !item.workId && input.keepWorkContext !== true) {
      item.workTitle = ''
    }
    return item
  }

  async function list(filters = {}) {
    const all = await readItems()
    const includeDisabled = filters.includeDisabled === true || filters.status === 'disabled'
    return all.filter(item => {
      if (!includeDisabled && item.status === 'disabled') return false
      if (filters.workId && item.scope === 'work' && item.workId !== filters.workId) return false
      if (filters.workId && filters.scope === undefined && item.scope === 'general') return true
      if (filters.scope && item.scope !== filters.scope) return false
      if (filters.workId && item.scope === 'work' && item.workId !== filters.workId) return false
      if (filters.status && item.status !== filters.status) return false
      if (filters.dimension && item.dimension !== filters.dimension) return false
      if (filters.favorite === true && item.favorite !== true) return false
      if (Number.isFinite(filters.minRating) && !(Number(item.rating) >= filters.minRating)) return false
      if (filters.origin && item.origin !== filters.origin) return false
      if (typeof filters.query === 'string' && filters.query.trim()) { /* scored in search */ }
      return true
    })
  }

  async function get(id) {
    const item = (await readItems()).find(entry => entry.id === id)
    if (!item) throw new WorkshopError('knowledge-not-found', `找不到知识条目：${id}`)
    return item
  }

  async function save(input = {}) {
    return locks.run('knowledge', async () => {
      const all = await readItems()
      const id = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : ''
      let item
      let existingIndex = -1
      if (id) {
        existingIndex = all.findIndex(entry => entry.id === id)
        if (existingIndex < 0) throw new WorkshopError('knowledge-not-found', `找不到知识条目：${id}`)
        const previous = all[existingIndex]
        item = normalizeItem(input, previous)
        if (input.keepWorkContext !== true && item.scope === 'general' && previous.scope === 'work') {
          // Promoting a work-specific technique to general: only keep the
          // book context as provenance; never turn book facts into settings.
          item.workId = ''
          item.workTitle = ''
        }
        item.authorEdited = true
      } else {
        item = normalizeItem({ scope: input.workId ? 'work' : 'general', ...input })
        if (item.scope === 'general' && input.workId && input.keepWorkContext === true) item.workId = input.workId
      }
      item.updatedAt = nowIso()
      if (!item.key) item.key = keyOf(item)
      if (existingIndex >= 0) all[existingIndex] = item
      else all.push(item)
      await writeItems(all)
      if (input.id) {
        const deleted = await readDeleted()
        if (deleted.delete(item.key)) await writeDeleted(deleted)
      }
      return item
    })
  }

  async function remove(id) {
    return locks.run('knowledge', async () => {
      const all = await readItems()
      const index = all.findIndex(entry => entry.id === id)
      if (index < 0) throw new WorkshopError('knowledge-not-found', `找不到知识条目：${id}`)
      const [removed] = all.splice(index, 1)
      await writeItems(all)
      const deleted = await readDeleted()
      if (removed.origin === 'auto' && removed.key) {
        deleted.add(removed.key)
        await writeDeleted(deleted)
      }
      return { removed: removed.id, name: removed.name }
    })
  }

  async function removeWorkItems(workId) {
    const key = typeof workId === 'string' ? workId.trim() : ''
    if (!key) throw new WorkshopError('invalid-work-id', '作品 ID 无效。')
    return locks.run('knowledge', async () => {
      const all = await readItems()
      const removed = all.filter(item => item.scope === 'work' && item.workId === key)
      if (removed.length === 0) return { workId: key, removed: 0, removedIds: [] }
      const next = all.filter(item => !(item.scope === 'work' && item.workId === key))
      await writeItems(next)
      return { workId: key, removed: removed.length, removedIds: removed.map(item => item.id) }
    })
  }

  async function manage(id, action, extra = {}) {
    const item = await get(id)
    switch (action) {
      case 'enable':
        return save({ id, status: 'active' })
      case 'disable':
        return save({ id, status: 'disabled' })
      case 'favorite':
        return save({ id, favorite: true })
      case 'unfavorite':
        return save({ id, favorite: false })
      case 'rate':
        return save({ id, rating: extra.rating })
      case 'delete':
        return remove(id)
      default:
        throw new WorkshopError('invalid-input', `未知操作：${action}。可用：enable / disable / favorite / unfavorite / rate / delete。`)
    }
  }

  async function search(filters = {}) {
    const query = typeof filters.query === 'string' ? filters.query : ''
    const forSelection = filters.forSelection === true
    const limit = Math.max(1, Math.min(forSelection ? 80 : 100, Number(filters.limit) || 20))
    let items = await list({
      workId: filters.workId,
      scope: filters.scope,
      status: filters.status,
      dimension: filters.dimension,
      favorite: filters.favorite,
      minRating: Number.isFinite(filters.minRating) ? filters.minRating : undefined,
      includeDisabled: filters.includeDisabled,
      origin: filters.origin,
    })
    if (filters.workId === undefined && filters.scope === undefined) {
      // No work context: the cross-work library only. Work-specific facts need
      // an explicit workId or scope.
      items = items.filter(item => item.scope === 'general')
    }
    const scored = items.map(item => ({ item, score: scoreItem(item, query, { forSelection }) }))
    const filtered = query.trim() ? scored.filter(entry => entry.score > 0) : scored
    filtered.sort((a, b) => b.score - a.score
      || Number(Boolean(b.item.favorite)) - Number(Boolean(a.item.favorite))
      || (Number(b.item.rating) || 0) - (Number(a.item.rating) || 0)
      || String(b.item.updatedAt).localeCompare(String(a.item.updatedAt)))
    return filtered.slice(0, limit).map(entry => ({ ...entry.item, _score: query.trim() ? Math.round(entry.score * 10) / 10 : undefined }))
  }

  /**
   * Import auto-learned techniques from a work summary. Only craft-level
   * items flow here; characters, plots, world facts and threads never do.
   * Author ratings/favorites/status/comments on an existing auto item survive.
   */
  async function importFromSummary({ workId, workTitle, summary }) {
    if (!workId || !summary || typeof summary !== 'object') return { added: 0, updated: 0, items: [] }
    return locks.run('knowledge', async () => {
      const all = await readItems()
      const deleted = await readDeleted()
      const candidates = []
      for (const entry of Array.isArray(summary.techniques) ? summary.techniques : []) {
        candidates.push({ scope: 'work', status: 'active', item: entry, defaultDimension: '情节' })
      }
      for (const entry of Array.isArray(summary.generalTechniques) ? summary.generalTechniques : []) {
        candidates.push({ scope: 'general', status: 'candidate', item: entry, defaultDimension: '其他' })
      }
      let added = 0
      let updated = 0
      const ids = []
      for (const candidate of candidates) {
        const sourceItem = candidate.item && typeof candidate.item === 'object' ? candidate.item : {}
        const name = cleanOpt(sourceItem.name).slice(0, 120)
        if (!name) continue
        const dimension = cleanOpt(sourceItem.dimension).slice(0, 30) || candidate.defaultDimension
        const evidenceList = Array.isArray(sourceItem.evidence) ? sourceItem.evidence : []
        const evidence = evidenceList[0] || sourceItem
        const source = cleanSource({
          workId, workTitle, chapterId: evidence.chapterId || '', chapterTitle: evidence.chapterTitle || '',
          segmentId: evidence.segmentId || '', quote: evidence.quote || '',
          note: evidence.note || (typeof sourceItem.scope === 'string' ? `适用范围：${sourceItem.scope}` : ''),
        })
        const key = keyOf({ workId: candidate.scope === 'general' ? '' : workId, scope: candidate.scope, name, dimension })
        if (deleted.has(key)) continue
        const content = {
          name,
          dimension,
          practice: cleanOpt(sourceItem.practice ?? sourceItem.how),
          whenToUse: cleanOpt(sourceItem.whenToUse ?? sourceItem.scope),
          effect: cleanOpt(sourceItem.effect ?? sourceItem.whyItWorks),
          exceptions: cleanOpt(sourceItem.exceptions ?? sourceItem.counterexample),
          genres: cleanGenres(sourceItem.genres),
          conflictGroup: cleanConflictGroup(sourceItem.conflictGroup),
          evidence: cleanEvidence(sourceItem.evidence),
          source,
        }
        const index = all.findIndex(entry => entry.key === key && entry.origin === 'auto')
        if (index >= 0) {
          const previous = all[index]
          all[index] = {
            ...previous,
            ...content,
            workId: candidate.scope === 'work' ? workId : '',
            workTitle: candidate.scope === 'work' ? workTitle : '',
            updatedAt: nowIso(),
          }
          updated += 1
          ids.push(all[index].id)
        } else {
          const item = {
            id: `k_${Date.now().toString(36)}_${randomShortId(3)}`,
            key,
            origin: 'auto',
            scope: candidate.scope,
            workId: candidate.scope === 'work' ? workId : '',
            workTitle: candidate.scope === 'work' ? workTitle : '',
            status: candidate.status,
            favorite: false,
            rating: null,
            authorNote: '',
            authorEdited: false,
            evidenceLinks: [],
            feedbackIds: [],
            needsNarrowing: false,
            conditionWarning: '',
            source,
            createdAt: nowIso(),
            updatedAt: nowIso(),
            ...content,
          }
          all.push(item)
          added += 1
          ids.push(item.id)
        }
      }
      if (added > 0 || updated > 0) await writeItems(all)
      return { added, updated, ids }
    })
  }

  async function compareBooks(input = {}) {
    const comparison = buildComparison(input)
    await writeJsonAtomic(join(comparisonsDir, `${comparison.id}.json`), comparison)
    return comparison
  }

  async function getComparison(id) {
    const safeId = typeof id === 'string' ? id.trim() : ''
    if (!/^cmp_[A-Za-z0-9_-]+$/.test(safeId)) {
      throw new WorkshopError('comparison-not-found', `找不到多书比较记录：${id}`)
    }
    const comparison = await readJson(join(comparisonsDir, `${safeId}.json`), null)
    if (!comparison || typeof comparison !== 'object') {
      throw new WorkshopError('comparison-not-found', `找不到多书比较记录：${id}`)
    }
    return comparison
  }

  // ---------- full backup / restored copy support ----------

  /**
   * Read the complete knowledge library without filtering disabled or
   * work-scoped entries. Used by full backups and restore planning only.
   * Deleted keys are returned separately so restored copies can avoid
   * tombstone collisions without ever changing the tombstones themselves.
   */
  async function readAllForBackup() {
    const [items, deleted] = await Promise.all([readItems(), readDeleted()])
    return {
      items: items.map(item => structuredClone(item)),
      deletedKeys: [...deleted],
    }
  }

  /**
   * Append restored knowledge items as new entries. Existing entries are never
   * modified, merged, re-enabled or re-normalized: every field of each incoming
   * item is preserved as-is (including status, disabled/candidate state,
   * evidence links, conditions, exceptions and provenance). The write happens
   * under the knowledge lock in one atomic items.json replacement, so any
   * validation or ID collision error leaves the library untouched. Deleted
   * tombstones are not consulted: restored items are explicit data, and their
   * keys are prepared by the caller for the new scope/identity so they cannot
   * be swallowed by an unrelated tombstone.
   */
  async function appendRestoredItems(incoming = []) {
    if (!Array.isArray(incoming)) {
      throw new WorkshopError('invalid-input', '恢复的知识条目必须是数组。')
    }
    return locks.run('knowledge', async () => {
      const all = await readItems()
      const existingIds = new Set(all.map(item => item.id))
      const batchIds = new Set()
      const prepared = []
      for (const raw of incoming) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          throw new WorkshopError('invalid-input', '恢复的知识条目格式无效。')
        }
        const id = typeof raw.id === 'string' ? raw.id.trim() : ''
        const name = typeof raw.name === 'string' ? raw.name.trim() : ''
        const scope = raw.scope === 'work' || raw.scope === 'general' ? raw.scope : ''
        if (!/^k_[A-Za-z0-9_]+$/.test(id) || !name || !scope) {
          throw new WorkshopError('invalid-input', `恢复的知识条目缺少有效 ID、名称或作用域：${id || '(无 ID)'}`)
        }
        if (raw.scope === 'work' && (typeof raw.workId !== 'string' || !raw.workId.trim())) {
          throw new WorkshopError('invalid-input', `作品专属知识条目缺少 workId：${id}`)
        }
        if (existingIds.has(id) || batchIds.has(id)) {
          throw new WorkshopError('knowledge-id-conflict', `恢复的知识条目 ID 与现有或本批条目冲突：${id}`)
        }
        batchIds.add(id)
        const item = structuredClone(raw)
        item.id = id
        item.name = name
        item.scope = scope
        const now = nowIso()
        if (typeof item.createdAt !== 'string' || !item.createdAt) item.createdAt = now
        if (typeof item.updatedAt !== 'string' || !item.updatedAt) item.updatedAt = item.createdAt
        if (typeof item.key !== 'string' || !item.key) {
          item.key = keyOf({ workId: item.workId || '', scope: item.scope, name: item.name, dimension: item.dimension || '其他' })
        }
        prepared.push(item)
      }
      if (prepared.length === 0) return { added: [], addedIds: [], items: [] }
      const next = [...all, ...prepared]
      await writeItems(next)
      return {
        added: prepared.map(item => structuredClone(item)),
        addedIds: prepared.map(item => item.id),
        items: prepared.map(item => ({ id: item.id, name: item.name, scope: item.scope, workId: item.workId || '' })),
      }
    })
  }

  return {
    dir,
    init,
    list,
    get,
    save,
    remove,
    removeWorkItems,
    removeWorkScoped: removeWorkItems,
    manage,
    search,
    scoreItem,
    toTechniqueCandidate,
    importFromSummary,
    compareBooks,
    getComparison,
    readAll: readItems,
    readAllForBackup,
    appendRestoredItems,
    listAllForBackup: readAllForBackup,
    importRestoredItems: appendRestoredItems,
  }
}

function cleanOpt(value) {
  return typeof value === 'string' ? value.trim() : ''
}
