import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { WorkshopError } from './errors.js'
import { KeyedMutex, cleanOptionalText, ensureDir, normalizeText, nowIso, randomShortId, readJson, writeJsonAtomic } from './util.js'
import { MATERIAL_TYPES } from './notes.js'
import { KNOWLEDGE_STATUSES } from './knowledge.js'

/**
 * 独立成果保留：作品被彻底删除前，把五类可复用成果保存到 dataRoot/retained/。
 * - 灵感、拆书/精读成果、人物与世界观、大纲与章纲保存为独立快照；
 * - 学徒知识继续以 dataRoot/knowledge/ 为事实来源，这里保存可独立查看的镜像并保留
 *   scope=work、status 与作者评价，绝不自动转成通用知识或跨书启用；
 * - 通用知识（scope=general）不进入作品保留，也不随作品删除而变化。
 */

export const RETENTION_KINDS = Object.freeze([
  'inspiration',
  'knowledge',
  'analysis',
  'characters-world',
  'outline',
])

export const RETENTION_KIND_LABELS = Object.freeze({
  inspiration: '灵感',
  knowledge: '学徒知识',
  analysis: '拆书与精读成果',
  'characters-world': '人物与世界观',
  outline: '大纲与章纲',
})

export const DEFAULT_RETAIN_KINDS = Object.freeze(['inspiration', 'knowledge'])

const DEFAULT_SUBTYPES = Object.freeze({
  inspiration: 'note',
  knowledge: 'knowledge',
  analysis: 'summary',
  'characters-world': 'character',
  outline: 'outline',
})

const RETAINED_ID_RE = /^rt_[a-z0-9_]{1,64}$/
const WORK_ID_RE = /^w_[a-z0-9_]+$/
const CHAPTER_ID_RE = /^ch_\d{3,}$/
const VOLATILE_KEYS = new Set([
  'id', 'workId', 'chapterId', 'createdAt', 'updatedAt', 'generatedAt', 'retainedAt',
  'model', 'usage', 'honestNote', 'summaryWarning', 'summaryMode', 'knowledgeError',
  'outlineOrigin', 'evidenceSummary', 'coverage', 'lastUsedForChapter',
])
const NOTE_LIMITS = Object.freeze({ title: 120, text: 20000, category: 40, quote: 4000 })
const KNOWLEDGE_STRING_LIMITS = Object.freeze({
  name: 120, dimension: 30, practice: 4000, whenToUse: 2000, effect: 2000, exceptions: 2000, authorNote: 4000,
})

function invalid(message, details) {
  return new WorkshopError('invalid-input', message, details)
}

function text(value, label, max) {
  try {
    return cleanOptionalText(value, label, max)
  } catch (error) {
    throw invalid(error instanceof Error ? error.message : String(error))
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function asObject(value, label) {
  if (!isPlainObject(value)) throw invalid(`${label}必须是对象。`)
  return value
}

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value))
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(item => stableStringify(item)).join(',')}]`
  const keys = Object.keys(value).filter(key => value[key] !== undefined).sort()
  return `{${keys.map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`
}

function sha256(value) {
  return createHash('sha256').update(String(value)).digest('hex')
}

function newRetainedId() {
  return `rt_${Date.now().toString(36)}_${randomShortId(3)}`
}

function normalizeTags(value, strict = false) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) {
    if (strict) throw invalid('标签必须是字符串数组。')
    return []
  }
  const tags = []
  for (const entry of value) {
    if (typeof entry !== 'string') {
      if (strict) throw invalid('标签只能包含字符串。')
      continue
    }
    const tag = entry.replace(/[\r\n]+/g, ' ').trim().slice(0, 40).trim()
    if (!tag || tags.includes(tag)) continue
    tags.push(tag)
    if (tags.length >= 20) break
  }
  return tags
}

function normalizeRetentionKinds(value, options = {}) {
  if (value === undefined || value === null) {
    if (options.allowUndefined === true) return null
    return [...RETENTION_KINDS]
  }
  if (!Array.isArray(value)) throw invalid('保留成果类别必须是数组。')
  const kinds = []
  const seen = new Set()
  for (const raw of value) {
    if (typeof raw !== 'string') throw invalid('保留成果类别必须是字符串。')
    const kind = raw.trim()
    if (!kind) continue
    if (!RETENTION_KINDS.includes(kind)) throw invalid(`保留成果类别无效：${kind}。`)
    if (seen.has(kind)) continue
    seen.add(kind)
    kinds.push(kind)
  }
  return kinds
}

function normalizeRating(value) {
  if (value === undefined || value === null || value === '') return null
  const number = Number(value)
  if (!Number.isFinite(number)) throw invalid('评分必须是 0–5 的数字。')
  return Math.max(0, Math.min(5, Math.round(number)))
}

function preview(value, max = 180) {
  const line = String(value || '').replace(/\s+/g, ' ').trim()
  return line.length > max ? `${line.slice(0, max)}…` : line
}

function collectStrings(value, out = [], depth = 0) {
  if (value === null || value === undefined || depth > 8) return out
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed) out.push(trimmed)
    return out
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    out.push(String(value))
    return out
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out, depth + 1)
    return out
  }
  if (isPlainObject(value)) {
    for (const item of Object.values(value)) collectStrings(item, out, depth + 1)
  }
  return out
}

function stripVolatile(value) {
  if (Array.isArray(value)) return value.map(item => stripVolatile(item))
  if (!isPlainObject(value)) return value
  const out = {}
  for (const [key, item] of Object.entries(value)) {
    if (VOLATILE_KEYS.has(key)) continue
    out[key] = stripVolatile(item)
  }
  return out
}

function normalizedNoteContent(note) {
  const tags = normalizeTags(note?.tags)
  tags.sort((left, right) => left.localeCompare(right, 'zh-CN'))
  return {
    title: typeof note?.title === 'string' ? note.title.trim() : '',
    text: normalizeText(note?.text ?? '').trim(),
    quote: normalizeText(note?.quote ?? '').trim(),
    category: typeof note?.category === 'string' && note.category.trim() ? note.category.trim() : '未分类',
    materialType: MATERIAL_TYPES.includes(note?.materialType) ? note.materialType : 'inspiration',
    tags,
  }
}

function normalizeKnowledgeContent(item) {
  const source = isPlainObject(item) ? item : {}
  const genres = normalizeTags(source.genres ?? source.tags)
  genres.sort((left, right) => left.localeCompare(right, 'zh-CN'))
  return {
    name: typeof source.name === 'string' ? source.name.trim() : '',
    dimension: typeof source.dimension === 'string' && source.dimension.trim() ? source.dimension.trim() : '其他',
    practice: typeof source.practice === 'string' ? source.practice.trim() : '',
    whenToUse: typeof source.whenToUse === 'string' ? source.whenToUse.trim() : '',
    effect: typeof source.effect === 'string' ? source.effect.trim() : '',
    exceptions: typeof source.exceptions === 'string' ? source.exceptions.trim() : '',
    genres,
    conflictGroup: typeof source.conflictGroup === 'string' ? source.conflictGroup.trim() : '',
  }
}

function fingerprintOf(kind, subtype, content) {
  let body
  if (kind === 'inspiration') body = normalizedNoteContent(content)
  else if (kind === 'knowledge') body = normalizeKnowledgeContent(content)
  else if (kind === 'analysis' && subtype === 'summary') {
    body = stripVolatile(content && typeof content === 'object' ? content : {})
  } else if (kind === 'analysis') {
    body = stripVolatile(content && typeof content === 'object' ? content : {})
  } else if (kind === 'characters-world' && subtype === 'character') {
    body = stripVolatile(content && typeof content === 'object' ? content : {})
  } else {
    body = stripVolatile(content && typeof content === 'object' ? content : {})
  }
  return sha256(stableStringify({ kind, subtype, content: body }))
}

function firstNonEmpty(values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (value && typeof value === 'object') {
      const nested = collectStrings(value)
      if (nested.length) return nested[0]
    }
  }
  return ''
}

function deriveTitle(kind, subtype, content, fallback = '') {
  const body = isPlainObject(content) ? content : {}
  let title = ''
  if (kind === 'inspiration') title = body.title || firstNonEmpty([body.text, body.quote]).slice(0, 60)
  else if (kind === 'knowledge') title = body.name || ''
  else if (kind === 'analysis' && subtype === 'summary') title = body.title || ''
  else if (kind === 'analysis') title = body.title || body.topic || ''
  else if (kind === 'characters-world' && subtype === 'character') title = body.name || ''
  else if (kind === 'characters-world') title = body.title || ''
  else if (kind === 'outline' && subtype === 'volume') title = body.title || ''
  else if (kind === 'outline' && subtype === 'chapter-outline') title = body.title || body.chapterTitle || body.chapterId || ''
  else title = body.title || body.name || ''
  const cleaned = preview(title || fallback || `${RETENTION_KIND_LABELS[kind] || '保留成果'} · ${subtype || kind}`, 200)
  return cleaned
}

function deriveSummary(kind, subtype, content) {
  const body = isPlainObject(content) ? content : {}
  let value = ''
  if (kind === 'inspiration') value = firstNonEmpty([body.text, body.quote])
  else if (kind === 'knowledge') value = firstNonEmpty([body.practice, body.whenToUse, body.effect])
  else if (kind === 'analysis' && subtype === 'summary') {
    value = firstNonEmpty([
      body.overview,
      body.outline?.mainline,
      body.style?.summary,
      body.outline?.logline,
    ])
  } else if (kind === 'analysis' && subtype === 'chapter-analysis') {
    value = firstNonEmpty([body.merged?.summary, body.summary, body.topic, body.verdict])
  } else if (kind === 'analysis') {
    value = firstNonEmpty([body.topic, body.verdict, body.focus])
  } else if (kind === 'characters-world' && subtype === 'character') {
    value = firstNonEmpty([body.role, body.identity, body.desire, body.arc, body.voice])
  } else if (kind === 'characters-world') {
    value = firstNonEmpty([body.setting, body.rules, body.locations, body.factions, body.abilities, body.items, body.history, body.notes, body.custom])
  } else if (kind === 'outline' && subtype === 'positioning') {
    value = firstNonEmpty([body.logline, body.coreConflict, body.themes, body.tone])
  } else if (kind === 'outline' && subtype === 'outline') {
    value = firstNonEmpty([body.logline, body.mainline, body.ending, body.notes])
  } else if (kind === 'outline' && subtype === 'volume') {
    value = firstNonEmpty([body.summary, body.conflict, body.arc, body.ending])
  } else if (kind === 'outline' && subtype === 'chapter-outline') {
    value = firstNonEmpty([body.goal, body.summary, body.action, body.conflict, body.sceneHint?.action, body.notes])
  } else {
    value = firstNonEmpty([body.summary, body.description, body.text, body.notes])
  }
  return preview(value, 220)
}

function deriveTags(kind, content, fallback = []) {
  if (kind === 'inspiration') return normalizeTags(isPlainObject(content) ? content.tags : [])
  if (kind === 'knowledge') return normalizeTags(isPlainObject(content) ? (content.genres ?? content.tags) : [])
  return normalizeTags(fallback)
}

function makeSource(work, input = {}) {
  const source = {
    workId: work.id || '',
    workTitle: work.title || '',
    entityType: input.entityType || '',
    entityId: input.entityId || '',
    capturedAt: input.capturedAt || nowIso(),
  }
  if (input.chapterId) source.chapterId = input.chapterId
  if (input.chapterTitle) source.chapterTitle = input.chapterTitle
  if (input.origin !== undefined && input.origin !== null) source.origin = clone(input.origin)
  return source
}

function normalizeSourceInput(value, fallback = {}) {
  if (!isPlainObject(value)) return fallback
  const source = {}
  for (const key of ['workId', 'workTitle', 'chapterId', 'chapterTitle', 'entityType', 'entityId']) {
    if (typeof value[key] === 'string' && value[key].trim()) source[key] = value[key].trim().slice(0, key === 'workTitle' || key === 'chapterTitle' ? 200 : 120)
  }
  if (typeof value.capturedAt === 'string' && value.capturedAt.trim()) source.capturedAt = value.capturedAt.trim().slice(0, 80)
  if (isPlainObject(value.origin)) {
    try { source.origin = clone(value.origin) } catch {}
  }
  return source
}

function sourceIdentity(source) {
  if (!isPlainObject(source)) return ''
  return stableStringify({
    workId: source.workId || '',
    workTitle: source.workTitle || '',
    chapterId: source.chapterId || '',
    entityType: source.entityType || '',
    entityId: source.entityId || '',
  })
}

function mergeSources(existing, incoming) {
  const out = []
  const seen = new Set()
  for (const entry of [...(Array.isArray(existing) ? existing : []), ...(Array.isArray(incoming) ? incoming : [])]) {
    if (!isPlainObject(entry)) continue
    const key = sourceIdentity(entry)
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(clone(entry))
  }
  return out
}

function itemSourceKey(item) {
  const source = item?.source || {}
  if (!source.workId && !source.entityId) return ''
  return `${source.workId || ''}:${item.kind}:${item.subtype}:${source.entityId || ''}`
}

function chapterTitleMap(opened) {
  const map = new Map()
  for (const chapter of Array.isArray(opened?.chapters) ? opened.chapters : []) {
    if (chapter?.id) map.set(chapter.id, chapter.title || '')
  }
  for (const entry of Array.isArray(opened?.trash) ? opened.trash : []) {
    if (entry.kind === 'chapter' && entry.chapterId) {
      if (!map.has(entry.chapterId)) map.set(entry.chapterId, entry.title || '')
    } else if (entry.kind === 'volume') {
      for (const chapter of entry.chapters || []) {
        if (chapter?.id && !map.has(chapter.id)) map.set(chapter.id, chapter.title || '')
      }
    }
  }
  return map
}

function noteContentFromNote(note) {
  const normalized = normalizedNoteContent(note)
  return {
    title: normalized.title,
    text: normalized.text,
    category: normalized.category,
    chapterId: typeof note?.chapterId === 'string' ? note.chapterId : '',
    quote: normalized.quote,
    materialType: normalized.materialType,
    tags: normalized.tags,
    source: isPlainObject(note?.source) ? clone(note.source) : {},
  }
}

function knowledgeSnapshotFromLive(item) {
  return clone(item)
}

function normalizeStoredItem(raw) {
  if (!isPlainObject(raw)) return null
  if (typeof raw.id !== 'string' || !RETAINED_ID_RE.test(raw.id)) return null
  if (!RETENTION_KINDS.includes(raw.kind)) return null
  const subtype = typeof raw.subtype === 'string' && raw.subtype.trim() ? raw.subtype.trim().slice(0, 60) : DEFAULT_SUBTYPES[raw.kind]
  const source = isPlainObject(raw.source) ? clone(raw.source) : {}
  const sources = Array.isArray(raw.sources) && raw.sources.length > 0
    ? raw.sources.filter(isPlainObject).map(entry => clone(entry))
    : [clone(source)]
  if (sources.length === 0) sources.push(clone(source))
  const content = isPlainObject(raw.content) ? clone(raw.content) : {}
  const association = isPlainObject(raw.association)
    ? { ...clone(raw.association), workId: typeof raw.association.workId === 'string' ? raw.association.workId : '', workTitle: typeof raw.association.workTitle === 'string' ? raw.association.workTitle : '' }
    : { workId: typeof source.workId === 'string' ? source.workId : '', workTitle: typeof source.workTitle === 'string' ? source.workTitle : '' }
  const status = typeof raw.status === 'string' && raw.status.trim() ? raw.status.trim().slice(0, 30) : (raw.kind === 'knowledge' ? 'candidate' : 'retained')
  const sourceKeys = Array.isArray(raw.sourceKeys) && raw.sourceKeys.length > 0
    ? raw.sourceKeys.filter(key => typeof key === 'string' && key)
    : [itemSourceKey({ ...raw, subtype, source })].filter(Boolean)
  const item = {
    id: raw.id,
    kind: raw.kind,
    subtype,
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 200) : deriveTitle(raw.kind, subtype, content),
    summary: typeof raw.summary === 'string' ? raw.summary.slice(0, 400) : deriveSummary(raw.kind, subtype, content),
    content,
    meta: isPlainObject(raw.meta) ? clone(raw.meta) : {},
    source,
    sources,
    sourceKeys,
    association,
    status,
    favorite: raw.favorite === true,
    rating: raw.rating === null || raw.rating === undefined ? null : normalizeRating(raw.rating),
    authorNote: typeof raw.authorNote === 'string' ? raw.authorNote.slice(0, 4000) : '',
    tags: normalizeTags(raw.tags),
    authorEdited: raw.authorEdited === true,
    authorAdded: raw.authorAdded === true,
    fingerprint: typeof raw.fingerprint === 'string' && raw.fingerprint ? raw.fingerprint : fingerprintOf(raw.kind, subtype, content),
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : nowIso(),
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : nowIso(),
    retainedAt: typeof raw.retainedAt === 'string' && raw.retainedAt ? raw.retainedAt : (typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : nowIso()),
  }
  if (raw.knowledgeId !== undefined) item.knowledgeId = typeof raw.knowledgeId === 'string' ? raw.knowledgeId : ''
  if (Array.isArray(raw.associationHistory)) item.associationHistory = raw.associationHistory.filter(isPlainObject).slice(-20)
  if (Array.isArray(raw.mergedFrom)) item.mergedFrom = raw.mergedFrom.filter(value => typeof value === 'string').slice(-200)
  return item
}

function mergeAuthorFields(target, incoming) {
  if (incoming.favorite === true) target.favorite = true
  if (target.rating === null && incoming.rating !== null && incoming.rating !== undefined) target.rating = incoming.rating
  if (!target.authorNote && incoming.authorNote) target.authorNote = incoming.authorNote
  target.tags = normalizeTags([...(target.tags || []), ...(incoming.tags || [])])
  return target
}

function applyEvaluationInput(item, input) {
  if (input.status !== undefined && item.kind !== 'knowledge') {
    item.status = text(input.status, '状态', 30) || 'retained'
  }
  if (input.favorite !== undefined) item.favorite = Boolean(input.favorite)
  if (input.rating !== undefined) item.rating = normalizeRating(input.rating)
  if (input.authorNote !== undefined) item.authorNote = text(input.authorNote, '作者评价', 4000)
  if (input.tags !== undefined && item.kind !== 'knowledge' && item.kind !== 'inspiration') {
    item.tags = normalizeTags(input.tags, true)
  }
}

function setAssociationHistory(item, next, now) {
  const previous = isPlainObject(item.association) ? item.association : null
  if (previous && (previous.workId !== next.workId || (previous.chapterId || '') !== (next.chapterId || '') || (previous.linkedEntityId || '') !== (next.linkedEntityId || ''))) {
    const history = Array.isArray(item.associationHistory) ? item.associationHistory.slice(-19) : []
    history.push({ ...clone(previous), leftAt: now })
    item.associationHistory = history
  }
  item.association = next
  item.reassociatedAt = now
  item.updatedAt = now
}

function knowledgeContentFromInput(input, base = {}) {
  const source = isPlainObject(input.content) ? input.content : {}
  const content = isPlainObject(base) ? clone(base) : {}
  const fields = {
    ...source,
    ...Object.fromEntries(Object.entries(input).filter(([key]) => key !== 'content' && key !== 'id')),
  }
  for (const key of Object.keys(KNOWLEDGE_STRING_LIMITS)) {
    if (fields[key] !== undefined) content[key] = fields[key]
  }
  if (fields.genres !== undefined) content.genres = normalizeTags(fields.genres, true)
  else if (fields.tags !== undefined) content.genres = normalizeTags(fields.tags, true)
  if (fields.conflictGroup !== undefined) {
    content.conflictGroup = typeof fields.conflictGroup === 'string' ? fields.conflictGroup.trim().slice(0, 80) : ''
  }
  if (fields.evidence !== undefined) {
    if (!Array.isArray(fields.evidence)) throw invalid('evidence 必须是数组。')
    content.evidence = clone(fields.evidence.slice(0, 20))
  }
  if (fields.evidenceLinks !== undefined) {
    if (!Array.isArray(fields.evidenceLinks)) throw invalid('evidenceLinks 必须是数组。')
    content.evidenceLinks = clone(fields.evidenceLinks.slice(0, 100))
  }
  if (fields.feedbackIds !== undefined) {
    if (!Array.isArray(fields.feedbackIds)) throw invalid('feedbackIds 必须是数组。')
    content.feedbackIds = fields.feedbackIds.filter(value => typeof value === 'string').slice(0, 50)
  }
  if (fields.status !== undefined) {
    if (!KNOWLEDGE_STATUSES.includes(fields.status)) throw invalid('status 只能是 candidate / active / disabled。')
    content.status = fields.status
  }
  if (fields.favorite !== undefined) content.favorite = Boolean(fields.favorite)
  if (fields.rating !== undefined) content.rating = normalizeRating(fields.rating)
  return content
}

function validateKnowledgeContent(content) {
  const next = clone(content)
  if (typeof next.name !== 'string' || !next.name.trim()) throw invalid('知识条目的名称不能为空。')
  next.name = text(next.name, '名称', KNOWLEDGE_STRING_LIMITS.name)
  next.dimension = text(next.dimension, '维度', KNOWLEDGE_STRING_LIMITS.dimension) || '其他'
  for (const key of ['practice', 'whenToUse', 'effect', 'exceptions', 'authorNote']) {
    next[key] = text(next[key] ?? '', key, KNOWLEDGE_STRING_LIMITS[key])
  }
  next.genres = normalizeTags(next.genres ?? next.tags)
  delete next.tags
  next.conflictGroup = typeof next.conflictGroup === 'string' ? next.conflictGroup.trim().slice(0, 80) : ''
  if (!KNOWLEDGE_STATUSES.includes(next.status)) next.status = 'candidate'
  next.favorite = next.favorite === true
  next.rating = normalizeRating(next.rating)
  if (!Array.isArray(next.evidence)) next.evidence = []
  if (!Array.isArray(next.evidenceLinks)) next.evidenceLinks = []
  if (!Array.isArray(next.feedbackIds)) next.feedbackIds = []
  return next
}

export function createRetentionService({ dataRoot, store, notes, knowledge, analysis, blueprint } = {}) {
  const root = dataRoot || store?.dataRoot
  if (!root) throw new WorkshopError('invalid-input', '成果保留服务需要 dataRoot 或 store。')
  if (!store || typeof store.getWork !== 'function') throw new WorkshopError('invalid-input', '成果保留服务需要 store。')
  const dir = join(root, 'retained')
  const itemsFile = join(dir, 'items.json')
  const locks = new KeyedMutex()

  async function init() {
    await ensureDir(dir)
  }

  async function readItems() {
    const raw = await readJson(itemsFile, null)
    const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.items) ? raw.items : [])
    return list.map(normalizeStoredItem).filter(Boolean)
  }

  async function writeItems(items) {
    await writeJsonAtomic(itemsFile, { schemaVersion: 1, updatedAt: nowIso(), items })
  }

  async function effectiveItem(raw, options = {}) {
    const includeContent = options.includeContent !== false
    let item = clone(raw)
    delete item.sourceKeys
    if (item.kind === 'knowledge') {
      let live = null
      if (item.knowledgeId && knowledge && typeof knowledge.get === 'function') {
        try { live = await knowledge.get(item.knowledgeId) } catch { live = null }
      }
      if (live) {
        const content = knowledgeSnapshotFromLive(live)
        item = {
          ...item,
          title: deriveTitle('knowledge', item.subtype, content, item.title),
          summary: deriveSummary('knowledge', item.subtype, content),
          content,
          status: KNOWLEDGE_STATUSES.includes(live.status) ? live.status : (item.status || 'candidate'),
          favorite: live.favorite === true,
          rating: live.rating ?? null,
          authorNote: typeof live.authorNote === 'string' ? live.authorNote : '',
          tags: normalizeTags(Array.isArray(live.genres) ? live.genres : (live.tags || [])),
          updatedAt: live.updatedAt || item.updatedAt,
          live: true,
        }
      } else {
        item = { ...item, live: false }
      }
    }
    item.sourceWorkId = item.source?.workId || ''
    item.sourceWorkTitle = item.source?.workTitle || ''
    item.workId = item.association?.workId || ''
    item.workTitle = item.association?.workTitle || ''
    item.kindLabel = RETENTION_KIND_LABELS[item.kind] || item.kind
    item.preview = item.summary || preview(collectStrings(item.content).join(' '), 180)
    if (!includeContent) delete item.content
    return item
  }

  function itemHaystack(item) {
    const parts = [
      item.title, item.summary, item.kind, item.kindLabel, item.subtype,
      item.status, item.authorNote, item.sourceWorkTitle, item.workTitle,
      ...(item.tags || []),
    ]
    const source = item.source || {}
    for (const key of ['workId', 'workTitle', 'chapterId', 'chapterTitle', 'entityType', 'entityId']) {
      if (typeof source[key] === 'string') parts.push(source[key])
    }
    if (isPlainObject(source.origin)) parts.push(collectStrings(source.origin).join('\n'))
    parts.push(collectStrings(item.content).join('\n'))
    parts.push(collectStrings(item.meta).join('\n'))
    return parts.filter(Boolean).join('\n').toLowerCase()
  }

  function matchesQuery(item, query) {
    if (!query) return true
    const haystack = itemHaystack(item)
    return query.split(/\s+/).filter(Boolean).every(token => haystack.includes(token))
  }

  async function list(input = {}) {
    const filters = typeof input === 'string' ? { query: input } : (isPlainObject(input) ? input : {})
    const query = text(filters.query || '', '搜索词', 200).toLowerCase()
    const kind = filters.kind ? text(filters.kind, '成果类型', 40) : ''
    if (kind && !RETENTION_KINDS.includes(kind)) throw invalid(`成果类型无效，必须是：${RETENTION_KINDS.join('、')}。`)
    const subtype = filters.subtype ? text(filters.subtype, '成果子类型', 60) : ''
    const workId = filters.workId ? text(filters.workId, '关联作品', 120) : ''
    const sourceWorkId = filters.sourceWorkId ? text(filters.sourceWorkId, '来源作品', 120) : ''
    const status = filters.status ? text(filters.status, '状态', 40) : ''
    const tag = filters.tag ? text(filters.tag, '标签', 40) : ''
    const materialType = filters.materialType ? text(filters.materialType, '资料类型', 40) : ''
    const includeContent = filters.includeContent === true
    const allEffective = []
    for (const raw of await readItems()) allEffective.push(await effectiveItem(raw, { includeContent: true }))
    const matchesFacet = item => {
      if (kind && item.kind !== kind) return false
      if (subtype && item.subtype !== subtype) return false
      if (workId && (item.association?.workId || '') !== workId) return false
      if (sourceWorkId && (item.source?.workId || '') !== sourceWorkId) return false
      if (status && item.status !== status) return false
      if (tag && !(item.tags || []).includes(tag)) return false
      if (materialType) {
        const actual = item.kind === 'inspiration'
          ? (item.content?.materialType || item.meta?.materialType || '')
          : (item.meta?.materialType || '')
        if (actual !== materialType) return false
      }
      return true
    }
    const matched = allEffective.filter(item => matchesFacet(item) && matchesQuery(item, query))
    const items = includeContent
      ? matched
      : matched.map(item => {
          const copy = { ...item }
          delete copy.content
          return copy
        })
    items.sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || ''))
      || String(left.createdAt || '').localeCompare(String(right.createdAt || '')))
    const tagSet = new Set()
    const statusSet = new Set()
    const kindCounts = Object.fromEntries(RETENTION_KINDS.map(item => [item, 0]))
    const workMap = new Map()
    for (const item of items) {
      for (const value of item.tags || []) tagSet.add(value)
      if (item.status) statusSet.add(item.status)
      kindCounts[item.kind] = (kindCounts[item.kind] || 0) + 1
      const key = item.association?.workId || ''
      if (key) {
        const existing = workMap.get(key) || { workId: key, workTitle: item.association?.workTitle || '', count: 0 }
        existing.count += 1
        workMap.set(key, existing)
      }
    }
    return {
      items,
      total: items.length,
      totalAll: allEffective.length,
      kind,
      subtype,
      workId,
      sourceWorkId,
      status,
      tag,
      materialType,
      query: filters.query || '',
      kinds: RETENTION_KINDS.map(id => ({ id, label: RETENTION_KIND_LABELS[id], count: kindCounts[id] || 0 })),
      tags: Array.from(tagSet).sort((left, right) => left.localeCompare(right, 'zh-CN')),
      statuses: Array.from(statusSet).sort(),
      works: Array.from(workMap.values()).sort((left, right) => right.count - left.count || left.workId.localeCompare(right.workId)),
    }
  }

  async function search(input = {}) {
    if (typeof input === 'string') return list({ query: input })
    return list(input)
  }

  async function get(id) {
    const key = typeof id === 'string' ? id.trim() : ''
    if (!RETAINED_ID_RE.test(key)) throw invalid('保留成果 ID 无效。')
    const raw = (await readItems()).find(item => item.id === key)
    if (!raw) throw new WorkshopError('retained-not-found', `找不到保留成果：${key}`)
    return effectiveItem(raw, { includeContent: true })
  }

  function buildItemFromCandidate(candidate, { fingerprint, sourceKey, now, existingIds }) {
    let id = newRetainedId()
    while (existingIds.has(id)) id = newRetainedId()
    existingIds.add(id)
    const content = clone(candidate.content && typeof candidate.content === 'object' ? candidate.content : {})
    const source = clone(candidate.source || { workId: '', workTitle: '', entityType: candidate.subtype, entityId: '' })
    const title = candidate.title ? preview(candidate.title, 200) : deriveTitle(candidate.kind, candidate.subtype, content)
    const tags = candidate.tags !== undefined ? normalizeTags(candidate.tags) : deriveTags(candidate.kind, content, [])
    const item = {
      id,
      kind: candidate.kind,
      subtype: candidate.subtype,
      title,
      summary: candidate.summary ? preview(candidate.summary, 220) : deriveSummary(candidate.kind, candidate.subtype, content),
      content,
      meta: isPlainObject(candidate.meta) ? clone(candidate.meta) : {},
      source,
      sources: [source],
      sourceKeys: [sourceKey],
      association: candidate.association
        ? clone(candidate.association)
        : { workId: source.workId || '', workTitle: source.workTitle || '' },
      status: typeof candidate.status === 'string' && candidate.status.trim() ? candidate.status.trim().slice(0, 30) : (candidate.kind === 'knowledge' ? 'candidate' : 'retained'),
      favorite: candidate.favorite === true,
      rating: normalizeRating(candidate.rating),
      authorNote: typeof candidate.authorNote === 'string' ? candidate.authorNote.slice(0, 4000) : '',
      tags,
      authorEdited: candidate.authorEdited === true,
      authorAdded: candidate.authorAdded === true,
      fingerprint,
      createdAt: now,
      updatedAt: now,
      retainedAt: now,
    }
    if (candidate.knowledgeId) item.knowledgeId = candidate.knowledgeId
    return item
  }

  function upsertCandidate(items, candidate, now, existingIds, stats) {
    const content = candidate.content && typeof candidate.content === 'object' ? candidate.content : {}
    const fingerprint = fingerprintOf(candidate.kind, candidate.subtype, content)
    const source = candidate.source || { workId: '', workTitle: '', entityType: candidate.subtype, entityId: '' }
    const sourceKey = `${source.workId || ''}:${candidate.kind}:${candidate.subtype}:${source.entityId || ''}`
    const existingIndex = items.findIndex(item => Array.isArray(item.sourceKeys) && item.sourceKeys.includes(sourceKey))
    if (existingIndex >= 0) {
      const existing = items[existingIndex]
      stats.ids.add(existing.id)
      if (existing.authorEdited) {
        stats.keptAuthorEdit += 1
        return { changed: false }
      }
      if (existing.fingerprint === fingerprint) {
        let changed = false
        if (candidate.kind === 'knowledge') {
          const nextContent = clone(content)
          if (stableStringify(existing.content) !== stableStringify(nextContent)) {
            existing.content = nextContent
            existing.title = deriveTitle('knowledge', existing.subtype, nextContent, existing.title)
            existing.summary = deriveSummary('knowledge', existing.subtype, nextContent)
            existing.tags = deriveTags('knowledge', nextContent, existing.tags)
            changed = true
          }
          if (KNOWLEDGE_STATUSES.includes(candidate.status) && existing.status !== candidate.status) {
            existing.status = candidate.status
            changed = true
          }
          if (Boolean(candidate.favorite) !== Boolean(existing.favorite)) { existing.favorite = Boolean(candidate.favorite); changed = true }
          if ((normalizeRating(candidate.rating) ?? null) !== (existing.rating ?? null)) { existing.rating = normalizeRating(candidate.rating); changed = true }
          if ((candidate.authorNote || '') !== (existing.authorNote || '')) { existing.authorNote = candidate.authorNote || ''; changed = true }
          if (candidate.knowledgeId && existing.knowledgeId !== candidate.knowledgeId) { existing.knowledgeId = candidate.knowledgeId; changed = true }
        }
        if (changed) existing.updatedAt = now
        stats.unchanged += 1
        return { changed }
      }
      existing.content = clone(content)
      existing.meta = isPlainObject(candidate.meta) ? clone(candidate.meta) : existing.meta
      existing.title = candidate.title ? preview(candidate.title, 200) : deriveTitle(existing.kind, existing.subtype, content, existing.title)
      existing.summary = candidate.summary ? preview(candidate.summary, 220) : deriveSummary(existing.kind, existing.subtype, content)
      existing.tags = candidate.kind === 'knowledge'
        ? deriveTags('knowledge', content, existing.tags)
        : (candidate.tags !== undefined ? normalizeTags(candidate.tags) : deriveTags(existing.kind, content, existing.tags))
      existing.fingerprint = fingerprint
      if (candidate.kind === 'knowledge') {
        if (KNOWLEDGE_STATUSES.includes(candidate.status)) existing.status = candidate.status
        existing.favorite = candidate.favorite === true
        existing.rating = normalizeRating(candidate.rating)
        existing.authorNote = candidate.authorNote || ''
        if (candidate.knowledgeId) existing.knowledgeId = candidate.knowledgeId
      }
      existing.sources = mergeSources(existing.sources || [existing.source], [source])
      if (!existing.source && source) existing.source = clone(source)
      existing.updatedAt = now
      stats.updated += 1
      return { changed: true }
    }
    // Same work + same kind/subtype + identical content: merge provenance instead of creating a duplicate.
    const duplicateIndex = items.findIndex(item => item.kind === candidate.kind
      && item.subtype === candidate.subtype
      && item.fingerprint === fingerprint
      && (item.source?.workId || '') === (source.workId || ''))
    if (duplicateIndex >= 0) {
      const duplicate = items[duplicateIndex]
      if (!duplicate.sourceKeys.includes(sourceKey)) duplicate.sourceKeys.push(sourceKey)
      duplicate.sources = mergeSources(duplicate.sources || [duplicate.source], [source])
      mergeAuthorFields(duplicate, candidate)
      if (candidate.kind === 'knowledge' && candidate.knowledgeId && !duplicate.knowledgeId) duplicate.knowledgeId = candidate.knowledgeId
      duplicate.updatedAt = now
      stats.ids.add(duplicate.id)
      stats.deduplicated += 1
      return { changed: true }
    }
    const item = buildItemFromCandidate(candidate, { fingerprint, sourceKey, now, existingIds })
    items.push(item)
    stats.ids.add(item.id)
    stats.created += 1
    return { changed: true }
  }

  async function collectWorkCandidates(workId) {
    const opened = await store.getWork(workId)
    const work = opened.work
    const chapterTitles = chapterTitleMap(opened)
    const candidates = []
    const warnings = []

    if (notes && typeof notes.list === 'function') {
      try {
        const listed = await notes.list(workId, {})
        for (const note of listed.notes || []) {
          const content = noteContentFromNote(note)
          const chapterId = content.chapterId || ''
          const chapterTitle = chapterTitles.get(chapterId) || ''
          candidates.push({
            kind: 'inspiration',
            subtype: 'note',
            title: content.title || '',
            content,
            source: makeSource(work, {
              chapterId, chapterTitle, entityType: 'note', entityId: note.id,
              origin: isPlainObject(note.source) ? note.source : null,
            }),
            association: {
              workId: work.id,
              workTitle: work.title || '',
              ...(chapterId ? { chapterId } : {}),
            },
            status: 'retained',
            favorite: false,
            rating: null,
            authorNote: '',
            tags: content.tags,
            meta: { materialType: content.materialType, noteId: note.id, createdAt: note.createdAt || '', updatedAt: note.updatedAt || '' },
          })
        }
      } catch (error) {
        warnings.push({ kind: 'inspiration', message: error instanceof Error ? error.message : String(error) })
      }
    }

    if (knowledge && typeof knowledge.list === 'function') {
      try {
        const all = await knowledge.list({ includeDisabled: true })
        for (const item of Array.isArray(all) ? all : []) {
          if (item.scope !== 'work' || item.workId !== workId) continue
          const sourceChapterId = item.source?.chapterId || ''
          candidates.push({
            kind: 'knowledge',
            subtype: 'knowledge',
            knowledgeId: item.id,
            title: item.name || '',
            content: knowledgeSnapshotFromLive(item),
            source: makeSource(work, {
              chapterId: sourceChapterId,
              chapterTitle: item.source?.chapterTitle || chapterTitles.get(sourceChapterId) || '',
              entityType: 'knowledge', entityId: item.id,
              origin: isPlainObject(item.source) ? item.source : null,
            }),
            association: {
              workId: work.id,
              workTitle: work.title || '',
              linkedEntityId: item.id,
              linkedType: 'knowledge',
            },
            status: KNOWLEDGE_STATUSES.includes(item.status) ? item.status : 'candidate',
            favorite: item.favorite === true,
            rating: item.rating ?? null,
            authorNote: item.authorNote || '',
            tags: normalizeTags(item.genres || item.tags || []),
            meta: { origin: item.origin || 'author', actor: item.actor || '', feedbackIds: item.feedbackIds || [] },
          })
        }
      } catch (error) {
        warnings.push({ kind: 'knowledge', message: error instanceof Error ? error.message : String(error) })
      }
    }

    if (analysis && typeof analysis.getArchive === 'function') {
      try {
        const archive = await analysis.getArchive(workId, { includeDeepReads: true })
        if (archive?.summary && typeof archive.summary === 'object') {
          const summary = clone(archive.summary)
          const coverage = archive.progress ? {
            totalChapters: archive.progress.totalChapters,
            analyzedChapters: archive.progress.analyzedChapters,
            unanalyzedChapters: archive.progress.unanalyzedChapters,
            complete: archive.progress.complete,
            counts: archive.progress.counts || null,
            honestNote: archive.honestNote || summary.honestNote || '',
          } : null
          candidates.push({
            kind: 'analysis',
            subtype: 'summary',
            title: `${work.title || workId} · 拆书档案`,
            content: summary,
            source: makeSource(work, { entityType: 'analysis-summary', entityId: 'summary' }),
            association: { workId: work.id, workTitle: work.title || '' },
            status: 'retained',
            favorite: false,
            rating: null,
            authorNote: '',
            tags: [],
            meta: {
              coverage,
              generatedAt: summary.generatedAt || '',
              model: summary.model || null,
              honestNote: archive.honestNote || summary.honestNote || '',
            },
          })
        }
        for (const read of Array.isArray(archive?.deepReads) ? archive.deepReads : []) {
          if (!isPlainObject(read) || !read.id) continue
          const chapterId = read.scopeInfo?.chapterId || ''
          const chapterTitle = read.scopeInfo?.chapterTitle || chapterTitles.get(chapterId) || ''
          candidates.push({
            kind: 'analysis',
            subtype: 'deep-read',
            title: read.title || read.topic || '',
            content: clone(read),
            source: makeSource(work, {
              chapterId, chapterTitle, entityType: 'deep-read', entityId: read.id,
            }),
            association: {
              workId: work.id,
              workTitle: work.title || '',
              ...(chapterId ? { chapterId } : {}),
            },
            status: 'retained',
            favorite: false,
            rating: null,
            authorNote: '',
            tags: [],
            meta: { scopeInfo: read.scopeInfo || null, evidenceSummary: read.evidenceSummary || null },
          })
        }
        if (typeof analysis.readChapterRecord === 'function') {
          const rows = Array.isArray(archive?.progress?.chapters) ? archive.progress.chapters : []
          for (const row of rows) {
            const chapterId = typeof row?.chapterId === 'string' ? row.chapterId.trim() : ''
            if (!chapterId) continue
            let record = null
            try { record = await analysis.readChapterRecord(workId, chapterId) } catch { record = null }
            if (!isPlainObject(record)) continue
            const chapterTitle = chapterTitles.get(chapterId) || row.title || record.chapterTitle || ''
            candidates.push({
              kind: 'analysis',
              subtype: 'chapter-analysis',
              title: chapterTitle ? `拆书·${chapterTitle}` : `拆书·${chapterId}`,
              content: clone(record),
              source: makeSource(work, {
                chapterId, chapterTitle, entityType: 'chapter-analysis', entityId: chapterId,
              }),
              association: {
                workId: work.id,
                workTitle: work.title || '',
                ...(chapterId ? { chapterId } : {}),
              },
              status: 'retained',
              favorite: false,
              rating: null,
              authorNote: '',
              tags: [],
              meta: { chapterId, chapterTitle, status: row.status || '' },
            })
          }
        }
      } catch (error) {
        warnings.push({ kind: 'analysis', message: error instanceof Error ? error.message : String(error) })
      }
    }

    if (blueprint && typeof blueprint.getState === 'function') {
      try {
        const state = await blueprint.getState(workId, { includeTrialText: false })
        const bp = state?.blueprint && typeof state.blueprint === 'object' ? state.blueprint : {}
        const hasString = value => Object.values(isPlainObject(value) ? value : {}).some(entry => typeof entry === 'string' && entry.trim())
        if (hasString(bp.positioning)) {
          const content = clone(bp.positioning)
          candidates.push({
            kind: 'outline',
            subtype: 'positioning',
            title: `${work.title || workId} · 定位`,
            content,
            source: makeSource(work, { entityType: 'positioning', entityId: 'positioning' }),
            association: { workId: work.id, workTitle: work.title || '' },
            status: 'retained', favorite: false, rating: null, authorNote: '', tags: [],
            meta: { mode: bp.mode || '', revision: bp.revision ?? 0 },
          })
        }
        const world = isPlainObject(bp.world) ? bp.world : null
        if (world && (hasString(world) || (Array.isArray(world.custom) && world.custom.length > 0))) {
          const content = clone(world)
          candidates.push({
            kind: 'characters-world',
            subtype: 'world',
            title: `${work.title || workId} · 世界观`,
            content,
            source: makeSource(work, { entityType: 'world', entityId: 'world' }),
            association: { workId: work.id, workTitle: work.title || '' },
            status: 'retained', favorite: false, rating: null, authorNote: '', tags: [],
            meta: { revision: bp.revision ?? 0 },
          })
        }
        const characters = Array.isArray(bp.characters) ? bp.characters : []
        characters.forEach((character, index) => {
          if (!isPlainObject(character)) return
          if (!collectStrings(character).length) return
          const entityId = character.id || character.name || `character_${index + 1}`
          candidates.push({
            kind: 'characters-world',
            subtype: 'character',
            title: character.name || '',
            content: clone(character),
            source: makeSource(work, { entityType: 'character', entityId }),
            association: { workId: work.id, workTitle: work.title || '' },
            status: 'retained', favorite: false, rating: null, authorNote: '', tags: [],
            meta: { characterId: character.id || '' },
          })
        })
        const outline = isPlainObject(bp.outline) ? bp.outline : null
        if (outline && (hasString(outline) || Number(outline.plannedChapters) > 0 || Number(outline.remainingChapters) > 0)) {
          candidates.push({
            kind: 'outline',
            subtype: 'outline',
            title: `${work.title || workId} · 总纲`,
            content: clone(outline),
            source: makeSource(work, { entityType: 'outline', entityId: 'outline' }),
            association: { workId: work.id, workTitle: work.title || '' },
            status: 'retained', favorite: false, rating: null, authorNote: '', tags: [],
            meta: { revision: bp.revision ?? 0 },
          })
        }
        for (const volume of Array.isArray(bp.volumes) ? bp.volumes : []) {
          if (!isPlainObject(volume) || !collectStrings(volume).length) continue
          const entityId = volume.id || `volume_${volume.order || ''}`
          candidates.push({
            kind: 'outline',
            subtype: 'volume',
            title: volume.title || '',
            content: clone(volume),
            source: makeSource(work, { entityType: 'volume', entityId }),
            association: { workId: work.id, workTitle: work.title || '', ...(volume.outlineId ? { linkedType: 'volume', linkedEntityId: volume.id || '' } : {}) },
            status: 'retained', favorite: false, rating: null, authorNote: '', tags: [],
            meta: { volumeId: volume.id || '', order: volume.order ?? 0, startChapter: volume.startChapter ?? 0, endChapter: volume.endChapter ?? 0 },
          })
        }
        for (const outlineItem of Object.values(isPlainObject(bp.chapterOutlines) ? bp.chapterOutlines : {})) {
          if (!isPlainObject(outlineItem)) continue
          const hasContent = Object.entries(outlineItem).some(([key, value]) => (
            !['chapterId', 'updatedAt', 'calmChapter'].includes(key) && typeof value === 'string' && value.trim()
          )) || outlineItem.calmChapter === true
          if (!hasContent) continue
          const chapterId = typeof outlineItem.chapterId === 'string' && outlineItem.chapterId.trim() ? outlineItem.chapterId.trim() : ''
          if (!chapterId) continue
          const chapterTitle = chapterTitles.get(chapterId) || ''
          const content = clone(outlineItem)
          content.chapterTitle = chapterTitle
          if (bp.sceneHints && isPlainObject(bp.sceneHints[chapterId])) content.sceneHint = clone(bp.sceneHints[chapterId])
          candidates.push({
            kind: 'outline',
            subtype: 'chapter-outline',
            title: outlineItem.title || chapterTitle || chapterId,
            content,
            source: makeSource(work, {
              chapterId, chapterTitle, entityType: 'chapter-outline', entityId: chapterId,
            }),
            association: {
              workId: work.id,
              workTitle: work.title || '',
              ...(chapterId ? { chapterId } : {}),
            },
            status: 'retained', favorite: false, rating: null, authorNote: '', tags: [],
            meta: { chapterId, chapterTitle },
          })
        }
      } catch (error) {
        warnings.push({
          kind: 'characters-world',
          kinds: ['characters-world', 'outline'],
          message: error instanceof Error ? error.message : String(error),
        })
      }
    }

    return { work, candidates, warnings }
  }

  async function previewWork(workId) {
    const id = typeof workId === 'string' ? workId.trim() : ''
    if (!WORK_ID_RE.test(id)) throw new WorkshopError('invalid-work-id', '作品 ID 无效。')
    return locks.run('retained', async () => {
      const { work, candidates, warnings } = await collectWorkCandidates(id)
      const counts = Object.fromEntries(RETENTION_KINDS.map(kind => [kind, 0]))
      const seenSource = new Set()
      const seenFingerprint = new Set()
      for (const candidate of candidates) {
        const source = candidate.source || {}
        const sourceKey = `${source.workId || ''}:${candidate.kind}:${candidate.subtype}:${source.entityId || ''}`
        if (seenSource.has(sourceKey)) continue
        seenSource.add(sourceKey)
        const fingerprint = fingerprintOf(candidate.kind, candidate.subtype, candidate.content || {})
        const dedupeKey = `${candidate.kind}\u0000${candidate.subtype}\u0000${source.workId || ''}\u0000${fingerprint}`
        if (seenFingerprint.has(dedupeKey)) continue
        seenFingerprint.add(dedupeKey)
        counts[candidate.kind] = (counts[candidate.kind] || 0) + 1
      }
      const kinds = RETENTION_KINDS
        .filter(kind => counts[kind] > 0)
        .map(kind => ({
          id: kind,
          label: RETENTION_KIND_LABELS[kind],
          count: counts[kind],
          defaultSelected: DEFAULT_RETAIN_KINDS.includes(kind),
        }))
      return {
        workId: id,
        workTitle: work.title || '',
        counts,
        kinds,
        defaultKinds: [...DEFAULT_RETAIN_KINDS],
        total: kinds.reduce((sum, item) => sum + item.count, 0),
        warnings,
      }
    })
  }

  async function retainWork(workId, options = {}) {
    const id = typeof workId === 'string' ? workId.trim() : ''
    if (!WORK_ID_RE.test(id)) throw new WorkshopError('invalid-work-id', '作品 ID 无效。')
    const selectedKinds = normalizeRetentionKinds(options.kinds, { allowUndefined: true })
    return locks.run('retained', async () => {
      const collected = await collectWorkCandidates(id)
      const { work, warnings } = collected
      const candidates = selectedKinds === null
        ? collected.candidates
        : collected.candidates.filter(candidate => selectedKinds.includes(candidate.kind))
      if (options.strict === true && selectedKinds !== null) {
        const blocking = warnings.filter(warning => {
          const warningKinds = Array.isArray(warning.kinds) ? warning.kinds : [warning.kind]
          return warningKinds.some(kind => selectedKinds.includes(kind))
        })
        if (blocking.length > 0) {
          throw new WorkshopError(
            'retention-incomplete',
            `所选成果读取不完整，作品未移入回收站：${blocking.map(item => item.message).join('；')}`,
            { warnings: blocking, kinds: selectedKinds },
          )
        }
      }
      const items = await readItems()
      const existingIds = new Set(items.map(item => item.id))
      const stats = {
        created: 0,
        updated: 0,
        unchanged: 0,
        deduplicated: 0,
        keptAuthorEdit: 0,
        ids: new Set(),
      }
      let changed = false
      const now = nowIso()
      for (const candidate of candidates) {
        const result = upsertCandidate(items, candidate, now, existingIds, stats)
        if (result.changed) changed = true
      }
      if (changed) await writeItems(items)
      const byKind = Object.fromEntries(RETENTION_KINDS.map(kind => [kind, 0]))
      for (const item of items) {
        if (stats.ids.has(item.id)) byKind[item.kind] = (byKind[item.kind] || 0) + 1
      }
      return {
        workId: id,
        workTitle: work.title || '',
        selectedKinds: selectedKinds === null ? [...RETENTION_KINDS] : selectedKinds,
        created: stats.created,
        updated: stats.updated,
        unchanged: stats.unchanged,
        deduplicated: stats.deduplicated,
        keptAuthorEdit: stats.keptAuthorEdit,
        total: stats.ids.size,
        ids: [...stats.ids],
        byKind,
        ...(options.includeWarnings === false ? {} : { warnings }),
      }
    })
  }

  async function updateKnowledgeItem(raw, input, now) {
    const liveExists = Boolean(raw.knowledgeId && knowledge && typeof knowledge.get === 'function')
    if (liveExists) {
      let live = null
      try { live = await knowledge.get(raw.knowledgeId) } catch { live = null }
      if (live) {
        const patch = knowledgeContentFromInput(input, live)
        const saved = await knowledge.save({ id: live.id, ...patch })
        const snapshot = knowledgeSnapshotFromLive(saved)
        return {
          raw: {
            ...raw,
            content: snapshot,
            title: deriveTitle('knowledge', raw.subtype, snapshot, raw.title),
            summary: deriveSummary('knowledge', raw.subtype, snapshot),
            status: KNOWLEDGE_STATUSES.includes(saved.status) ? saved.status : raw.status,
            favorite: saved.favorite === true,
            rating: normalizeRating(saved.rating),
            authorNote: typeof saved.authorNote === 'string' ? saved.authorNote : '',
            tags: normalizeTags(saved.genres || saved.tags || []),
            authorEdited: true,
            updatedAt: now,
            fingerprint: fingerprintOf('knowledge', raw.subtype, snapshot),
          },
          deduplicated: false,
        }
      }
    }
    const nextContent = validateKnowledgeContent(knowledgeContentFromInput(input, raw.content))
    nextContent.updatedAt = now
    if (!KNOWLEDGE_STATUSES.includes(nextContent.status)) nextContent.status = 'candidate'
    return {
      raw: {
        ...raw,
        content: nextContent,
        title: deriveTitle('knowledge', raw.subtype, nextContent, raw.title),
        summary: deriveSummary('knowledge', raw.subtype, nextContent),
        status: nextContent.status,
        favorite: nextContent.favorite === true,
        rating: normalizeRating(nextContent.rating),
        authorNote: typeof nextContent.authorNote === 'string' ? nextContent.authorNote : '',
        tags: normalizeTags(nextContent.genres || nextContent.tags || []),
        authorEdited: true,
        updatedAt: now,
        fingerprint: fingerprintOf('knowledge', raw.subtype, nextContent),
      },
      deduplicated: false,
    }
  }

  function applyNoteSnapshotUpdate(raw, patch, now) {
    const content = clone(raw.content || {})
    if (patch.title !== undefined) content.title = text(patch.title, '便笺标题', NOTE_LIMITS.title)
    if (patch.text !== undefined) content.text = text(patch.text, '便笺正文', NOTE_LIMITS.text)
    if (patch.quote !== undefined) content.quote = text(patch.quote, '关联选段', NOTE_LIMITS.quote)
    if (patch.category !== undefined) content.category = text(patch.category, '分类', NOTE_LIMITS.category) || '未分类'
    if (patch.materialType !== undefined) {
      const candidate = typeof patch.materialType === 'string' ? patch.materialType.trim() : ''
      if (!MATERIAL_TYPES.includes(candidate)) throw invalid(`资料类型无效，必须是：${MATERIAL_TYPES.join('、')}。`)
      content.materialType = candidate
    }
    if (patch.tags !== undefined) content.tags = normalizeTags(patch.tags, true)
    if (patch.chapterId !== undefined) {
      const chapterId = text(patch.chapterId, '关联章节', 16)
      if (chapterId && !CHAPTER_ID_RE.test(chapterId)) throw invalid('关联章节必须是有效的章节 ID。')
      content.chapterId = chapterId
    }
    const body = content.text || ''
    const quote = content.quote || ''
    if (!body && !quote) throw invalid('便笺正文不能为空。')
    content.title = content.title || ''
    content.category = content.category || '未分类'
    content.materialType = content.materialType || 'inspiration'
    content.tags = normalizeTags(content.tags)
    content.chapterId = typeof content.chapterId === 'string' ? content.chapterId : ''
    content.quote = content.quote || ''
    content.source = isPlainObject(content.source) ? content.source : {}
    const normalized = normalizedNoteContent(content)
    return {
      raw: {
        ...raw,
        content: { ...content, ...normalized, tags: normalized.tags },
        title: deriveTitle('inspiration', raw.subtype, content, raw.title),
        summary: deriveSummary('inspiration', raw.subtype, content),
        tags: normalized.tags,
        authorEdited: true,
        updatedAt: now,
        fingerprint: fingerprintOf('inspiration', raw.subtype, content),
      },
      deduplicated: false,
    }
  }

  function notePatchFromInput(input) {
    const source = isPlainObject(input.content) ? input.content : {}
    const patch = {}
    for (const key of ['title', 'text', 'category', 'chapterId', 'quote', 'materialType']) {
      if (source[key] !== undefined) patch[key] = source[key]
      else if (input[key] !== undefined) patch[key] = input[key]
    }
    if (source.tags !== undefined) patch.tags = source.tags
    else if (input.tags !== undefined) patch.tags = input.tags
    return patch
  }

  async function updateInspirationItem(raw, input, now) {
    const patch = notePatchFromInput(input)
    const association = raw.association || {}
    let linkedNote = null
    if (association.linkedType === 'note' && association.workId && association.linkedEntityId && notes) {
      let available = false
      try {
        const listed = await notes.list(association.workId, {})
        available = (listed.notes || []).some(note => note.id === association.linkedEntityId)
      } catch { available = false }
      if (available) {
        const saved = await notes.save(association.workId, { id: association.linkedEntityId, ...patch })
        linkedNote = saved.note
      }
    }
    if (linkedNote) {
      const content = noteContentFromNote(linkedNote)
      const nextRaw = {
        ...raw,
        content,
        title: deriveTitle('inspiration', raw.subtype, content, raw.title),
        summary: deriveSummary('inspiration', raw.subtype, content),
        tags: content.tags,
        association: { ...association, chapterId: linkedNote.chapterId || '' },
        authorEdited: true,
        updatedAt: now,
        fingerprint: fingerprintOf('inspiration', raw.subtype, content),
      }
      applyEvaluationInput(nextRaw, input)
      return { raw: nextRaw, deduplicated: false }
    }
    const result = applyNoteSnapshotUpdate(raw, patch, now)
    applyEvaluationInput(result.raw, input)
    return result
  }

  function applyGenericContentUpdate(raw, input, now) {
    let content = clone(raw.content || {})
    if (input.content !== undefined) {
      const patch = asObject(input.content, 'content')
      for (const key of Object.keys(patch)) {
        if (key === '__proto__' || key === 'prototype' || key === 'constructor') throw invalid(`content 不能包含字段：${key}。`)
      }
      if (raw.kind === 'characters-world' && raw.subtype === 'world' && patch.custom !== undefined && !Array.isArray(patch.custom)) {
        throw invalid('world.custom 必须是数组。')
      }
      content = { ...content, ...clone(patch) }
    }
    const explicitTitle = input.title !== undefined ? text(input.title, '标题', 200) : ''
    const title = explicitTitle || deriveTitle(raw.kind, raw.subtype, content, raw.title)
    const nextRaw = {
      ...raw,
      content,
      title,
      summary: deriveSummary(raw.kind, raw.subtype, content) || raw.summary,
      authorEdited: true,
      updatedAt: now,
      fingerprint: fingerprintOf(raw.kind, raw.subtype, content),
    }
    applyEvaluationInput(nextRaw, input)
    return { raw: nextRaw, deduplicated: false }
  }

  async function applyUpdateLocked(items, index, input, now) {
    const raw = items[index]
    let result
    if (raw.kind === 'knowledge') result = await updateKnowledgeItem(raw, input, now)
    else if (raw.kind === 'inspiration') result = await updateInspirationItem(raw, input, now)
    else result = applyGenericContentUpdate(raw, input, now)
    items[index] = result.raw
    return result
  }

  function buildNewFromSave(input, now) {
    const kind = typeof input.kind === 'string' ? input.kind.trim() : ''
    if (!RETENTION_KINDS.includes(kind)) throw invalid(`成果类型无效，必须是：${RETENTION_KINDS.join('、')}。`)
    const subtype = typeof input.subtype === 'string' && input.subtype.trim() ? input.subtype.trim().slice(0, 60) : DEFAULT_SUBTYPES[kind]
    let content
    if (kind === 'knowledge') {
      const base = {
        name: '', dimension: '其他', practice: '', whenToUse: '', effect: '', exceptions: '', authorNote: '',
        genres: [], conflictGroup: '', evidence: [], evidenceLinks: [], feedbackIds: [],
        status: 'candidate', favorite: false, rating: null,
      }
      content = validateKnowledgeContent(knowledgeContentFromInput(input, base))
    } else if (kind === 'inspiration') {
      const source = isPlainObject(input.content) ? input.content : {}
      const rawNote = {
        title: source.title ?? input.title ?? '',
        text: source.text ?? input.text ?? '',
        quote: source.quote ?? input.quote ?? '',
        category: source.category ?? input.category ?? '未分类',
        chapterId: source.chapterId ?? input.chapterId ?? '',
        materialType: source.materialType ?? input.materialType ?? 'inspiration',
        tags: source.tags ?? input.tags ?? [],
        source: isPlainObject(source.source) ? source.source : {},
      }
      const result = applyNoteSnapshotUpdate({
        id: '', kind, subtype, title: '', summary: '', content: rawNote, source: {}, sources: [],
        sourceKeys: [], association: {}, status: 'retained', favorite: false, rating: null,
        authorNote: '', tags: [], authorEdited: false, authorAdded: true, fingerprint: '',
        createdAt: now, updatedAt: now, retainedAt: now,
      }, rawNote, now)
      content = result.raw.content
    } else {
      if (input.content === undefined) throw invalid('请提供 content 对象。')
      const rawContent = asObject(input.content, 'content')
      if (!collectStrings(rawContent).length) throw invalid('保留成果内容不能为空。')
      content = clone(rawContent)
    }
    if (!collectStrings(content).length) throw invalid('保留成果内容不能为空。')
    const sourceValue = normalizeSourceInput(input.source, null)
    const source = sourceValue || {
      workId: typeof input.sourceWorkId === 'string' ? input.sourceWorkId.trim().slice(0, 120) : (typeof input.workId === 'string' ? input.workId.trim().slice(0, 120) : ''),
      workTitle: typeof input.sourceWorkTitle === 'string' ? input.sourceWorkTitle.trim().slice(0, 200) : (typeof input.workTitle === 'string' ? input.workTitle.trim().slice(0, 200) : ''),
      entityType: subtype,
      entityId: typeof input.entityId === 'string' ? input.entityId.trim().slice(0, 120) : '',
      capturedAt: now,
    }
    if (!source.entityType) source.entityType = subtype
    if (!source.entityId) source.entityId = ''
    if (!source.capturedAt) source.capturedAt = now
    let association = { workId: '', workTitle: '' }
    if (isPlainObject(input.association)) {
      association = {
        ...clone(input.association),
        workId: typeof input.association.workId === 'string' ? input.association.workId.trim().slice(0, 120) : '',
        workTitle: typeof input.association.workTitle === 'string' ? input.association.workTitle.trim().slice(0, 200) : '',
      }
    } else if (typeof input.workId === 'string' && input.workId.trim()) {
      association = { workId: input.workId.trim(), workTitle: typeof input.workTitle === 'string' ? input.workTitle.trim().slice(0, 200) : '' }
    }
    const status = kind === 'knowledge'
      ? (KNOWLEDGE_STATUSES.includes(input.status) ? input.status : content.status)
      : (text(input.status ?? '', '状态', 30) || 'retained')
    const tags = kind === 'inspiration'
      ? normalizeTags(content.tags)
      : (kind === 'knowledge' ? normalizeTags(content.genres || content.tags) : normalizeTags(input.tags))
    const fingerprint = fingerprintOf(kind, subtype, content)
    return {
      id: '', kind, subtype,
      title: text(input.title ?? '', '标题', 200) || deriveTitle(kind, subtype, content),
      summary: deriveSummary(kind, subtype, content),
      content,
      meta: isPlainObject(input.meta) ? clone(input.meta) : {},
      source,
      sources: [source],
      sourceKeys: [`${source.workId || ''}:${kind}:${subtype}:${source.entityId || ''}`],
      association,
      status,
      favorite: input.favorite === true,
      rating: normalizeRating(input.rating),
      authorNote: text(input.authorNote ?? '', '作者评价', 4000),
      tags,
      authorEdited: true,
      authorAdded: true,
      fingerprint,
      createdAt: now,
      updatedAt: now,
      retainedAt: now,
      ...(typeof input.knowledgeId === 'string' && input.knowledgeId.trim() ? { knowledgeId: input.knowledgeId.trim() } : {}),
    }
  }

  async function save(input = {}) {
    const source = asObject(input, '保留成果')
    return locks.run('retained', async () => {
      const now = nowIso()
      const items = await readItems()
      const id = typeof source.id === 'string' && source.id.trim() ? source.id.trim() : ''
      if (id) {
        if (!RETAINED_ID_RE.test(id)) throw invalid('保留成果 ID 无效。')
        const index = items.findIndex(item => item.id === id)
        if (index < 0) throw new WorkshopError('retained-not-found', `找不到保留成果：${id}`)
        const result = await applyUpdateLocked(items, index, source, now)
        await writeItems(items)
        return { item: await effectiveItem(result.raw, { includeContent: true }), deduplicated: false }
      }
      const candidate = buildNewFromSave(source, now)
      const associationWorkId = candidate.association?.workId || ''
      const duplicate = items.find(item => item.kind === candidate.kind
        && item.subtype === candidate.subtype
        && item.fingerprint === candidate.fingerprint
        && (item.association?.workId || '') === associationWorkId)
      if (duplicate) {
        let changed = false
        if (candidate.source && !duplicate.sourceKeys.includes(candidate.sourceKeys[0])) {
          duplicate.sourceKeys.push(candidate.sourceKeys[0])
          duplicate.sources = mergeSources(duplicate.sources || [duplicate.source], [candidate.source])
          changed = true
        }
        const beforeFavorite = duplicate.favorite
        const beforeRating = duplicate.rating
        const beforeNote = duplicate.authorNote
        mergeAuthorFields(duplicate, candidate)
        if (beforeFavorite !== duplicate.favorite || beforeRating !== duplicate.rating || beforeNote !== duplicate.authorNote) changed = true
        if (changed) {
          duplicate.updatedAt = now
          await writeItems(items)
        }
        return { item: await effectiveItem(duplicate, { includeContent: true }), deduplicated: true }
      }
      const existingIds = new Set(items.map(item => item.id))
      let newId = newRetainedId()
      while (existingIds.has(newId)) newId = newRetainedId()
      candidate.id = newId
      candidate.sourceKeys = [candidate.sourceKeys[0] || `${candidate.source.workId || ''}:${candidate.kind}:${candidate.subtype}:${newId}`]
      items.push(candidate)
      await writeItems(items)
      return { item: await effectiveItem(candidate, { includeContent: true }), deduplicated: false }
    })
  }

  async function update(id, patch = {}) {
    return save({ ...(isPlainObject(patch) ? patch : {}), id })
  }

  async function remove(id) {
    const key = typeof id === 'string' ? id.trim() : ''
    if (!RETAINED_ID_RE.test(key)) throw invalid('保留成果 ID 无效。')
    return locks.run('retained', async () => {
      const items = await readItems()
      const index = items.findIndex(item => item.id === key)
      if (index < 0) throw new WorkshopError('retained-not-found', `找不到保留成果：${key}`)
      items.splice(index, 1)
      await writeItems(items)
      return { id: key, removed: true }
    })
  }

  function duplicateGroups(items, filters = {}) {
    const kind = typeof filters.kind === 'string' ? filters.kind.trim() : ''
    const subtype = typeof filters.subtype === 'string' ? filters.subtype.trim() : ''
    const workId = typeof filters.workId === 'string' ? filters.workId.trim() : ''
    const sourceWorkId = typeof filters.sourceWorkId === 'string' ? filters.sourceWorkId.trim() : ''
    const groups = new Map()
    for (const item of items) {
      if (kind && item.kind !== kind) continue
      if (subtype && item.subtype !== subtype) continue
      if (workId && (item.association?.workId || '') !== workId) continue
      if (sourceWorkId && (item.source?.workId || '') !== sourceWorkId) continue
      const key = `${item.kind}\u0000${item.subtype}\u0000${item.fingerprint}`
      const group = groups.get(key) || []
      group.push(item)
      groups.set(key, group)
    }
    return Array.from(groups.entries())
      .filter(([, group]) => group.length > 1)
      .map(([key, group]) => ({ key, kind: group[0].kind, subtype: group[0].subtype, fingerprint: group[0].fingerprint, items: group }))
  }

  async function findDuplicates(filters = {}) {
    const items = await readItems()
    const groups = duplicateGroups(items, isPlainObject(filters) ? filters : {})
    return {
      groups: groups.map(group => ({
        key: group.key,
        kind: group.kind,
        kindLabel: RETENTION_KIND_LABELS[group.kind] || group.kind,
        subtype: group.subtype,
        fingerprint: group.fingerprint,
        count: group.items.length,
        items: group.items.map(item => ({
          id: item.id,
          title: item.title,
          summary: item.summary,
          sourceWorkId: item.source?.workId || '',
          sourceWorkTitle: item.source?.workTitle || '',
          association: clone(item.association || {}),
          status: item.status,
          rating: item.rating,
          favorite: item.favorite,
          authorNote: item.authorNote,
          authorEdited: item.authorEdited,
          updatedAt: item.updatedAt,
        })),
      })),
      totalGroups: groups.length,
      totalRemovable: groups.reduce((sum, group) => sum + group.items.length - 1, 0),
    }
  }

  async function dedupe(filters = {}) {
    return locks.run('retained', async () => {
      const items = await readItems()
      const groups = duplicateGroups(items, isPlainObject(filters) ? filters : {})
      if (groups.length === 0) return { keptIds: [], removedIds: [], mergedGroups: 0, before: items.length, after: items.length }
      const removeIds = new Set()
      const keptIds = []
      const now = nowIso()
      for (const group of groups) {
        const ordered = group.items.slice().sort((left, right) => {
          const leftScore = (left.authorEdited ? 100 : 0) + (left.rating !== null ? 10 : 0) + (left.authorNote ? 5 : 0) + (left.favorite ? 2 : 0) + (left.knowledgeId ? 1 : 0)
          const rightScore = (right.authorEdited ? 100 : 0) + (right.rating !== null ? 10 : 0) + (right.authorNote ? 5 : 0) + (right.favorite ? 2 : 0) + (right.knowledgeId ? 1 : 0)
          if (leftScore !== rightScore) return rightScore - leftScore
          return String(left.createdAt || '').localeCompare(String(right.createdAt || '')) || String(left.id).localeCompare(String(right.id))
        })
        const primary = ordered[0]
        const others = ordered.slice(1)
        for (const other of others) {
          removeIds.add(other.id)
          primary.sources = mergeSources(primary.sources || [primary.source], other.sources || [other.source])
          if (!primary.source && other.source) primary.source = clone(other.source)
          for (const key of other.sourceKeys || []) if (!primary.sourceKeys.includes(key)) primary.sourceKeys.push(key)
          mergeAuthorFields(primary, other)
          if (!primary.knowledgeId && other.knowledgeId) primary.knowledgeId = other.knowledgeId
          primary.mergedFrom = [...new Set([...(primary.mergedFrom || []), other.id, ...(other.mergedFrom || [])])].slice(-200)
          if (String(other.createdAt || '') < String(primary.createdAt || '')) primary.createdAt = other.createdAt
          if (String(other.retainedAt || '') < String(primary.retainedAt || '')) primary.retainedAt = other.retainedAt
          if (other.authorEdited) primary.authorEdited = true
        }
        primary.updatedAt = now
        keptIds.push(primary.id)
      }
      const next = items.filter(item => !removeIds.has(item.id))
      await writeItems(next)
      return {
        keptIds,
        removedIds: [...removeIds],
        mergedGroups: groups.length,
        before: items.length,
        after: next.length,
      }
    })
  }

  function parseAssociationTarget(target) {
    if (typeof target === 'string') return { workId: target.trim(), chapterId: '' }
    if (isPlainObject(target)) {
      return {
        workId: typeof target.workId === 'string' ? target.workId.trim() : '',
        chapterId: typeof target.chapterId === 'string' ? target.chapterId.trim() : '',
      }
    }
    throw invalid('重新关联需要目标作品 ID 或 { workId, chapterId }。')
  }

  async function reassociate(id, target) {
    const key = typeof id === 'string' ? id.trim() : ''
    if (!RETAINED_ID_RE.test(key)) throw invalid('保留成果 ID 无效。')
    const { workId, chapterId } = parseAssociationTarget(target)
    if (!WORK_ID_RE.test(workId)) throw new WorkshopError('invalid-work-id', '目标作品 ID 无效。')
    if (chapterId && !CHAPTER_ID_RE.test(chapterId)) throw invalid('关联章节必须是有效的章节 ID。')
    return locks.run('retained', async () => {
      const items = await readItems()
      const index = items.findIndex(item => item.id === key)
      if (index < 0) throw new WorkshopError('retained-not-found', `找不到保留成果：${key}`)
      const raw = items[index]
      const opened = await store.getWork(workId)
      if (opened.work.trashedAt) throw new WorkshopError('work-trashed', '目标作品在回收站中，请先恢复作品再重新关联。')
      if (chapterId && !(opened.chapters || []).some(chapter => chapter.id === chapterId)) {
        throw invalid(`目标作品里找不到章节：${chapterId}。`)
      }
      const workTitle = opened.work.title || ''
      const now = nowIso()
      const nextAssociation = {
        workId,
        workTitle,
        ...(chapterId ? { chapterId } : {}),
      }
      let linked = null
      let deduplicated = false
      let updatedRaw = raw

      if (raw.kind === 'knowledge') {
        let live = null
        if (raw.knowledgeId && knowledge && typeof knowledge.get === 'function') {
          try { live = await knowledge.get(raw.knowledgeId) } catch { live = null }
        }
        const snapshot = live ? knowledgeSnapshotFromLive(live) : (raw.content || {})
        const fingerprint = fingerprintOf('knowledge', raw.subtype, snapshot)
        const all = knowledge && typeof knowledge.list === 'function' ? await knowledge.list({ includeDisabled: true }) : []
        const targetDuplicate = (Array.isArray(all) ? all : []).find(entry => (
          entry.id !== live?.id
          && entry.scope === 'work'
          && entry.workId === workId
          && fingerprintOf('knowledge', 'knowledge', entry) === fingerprint
        ))
        if (targetDuplicate) {
          deduplicated = true
          const patch = {}
          if (!targetDuplicate.favorite && (live?.favorite === true || raw.favorite === true)) patch.favorite = true
          const sourceRating = live?.rating ?? raw.rating ?? null
          if ((targetDuplicate.rating === null || targetDuplicate.rating === undefined) && sourceRating !== null) patch.rating = sourceRating
          const sourceNote = live?.authorNote || raw.authorNote || ''
          if (!targetDuplicate.authorNote && sourceNote) patch.authorNote = sourceNote
          const merged = Object.keys(patch).length > 0
            ? await knowledge.save({ id: targetDuplicate.id, ...patch })
            : targetDuplicate
          const content = knowledgeSnapshotFromLive(merged)
          updatedRaw = {
            ...raw,
            knowledgeId: merged.id,
            content,
            title: deriveTitle('knowledge', raw.subtype, content, raw.title),
            summary: deriveSummary('knowledge', raw.subtype, content),
            status: KNOWLEDGE_STATUSES.includes(merged.status) ? merged.status : raw.status,
            favorite: merged.favorite === true,
            rating: normalizeRating(merged.rating),
            authorNote: typeof merged.authorNote === 'string' ? merged.authorNote : '',
            tags: normalizeTags(merged.genres || merged.tags || []),
          }
          nextAssociation.linkedEntityId = merged.id
          nextAssociation.linkedType = 'knowledge'
          linked = { type: 'knowledge', workId, entityId: merged.id, deduplicated: true }
        } else if (live) {
          const saved = await knowledge.save({ id: live.id, workId, workTitle, scope: 'work' })
          const content = knowledgeSnapshotFromLive(saved)
          updatedRaw = {
            ...raw,
            knowledgeId: saved.id,
            content,
            title: deriveTitle('knowledge', raw.subtype, content, raw.title),
            summary: deriveSummary('knowledge', raw.subtype, content),
            status: KNOWLEDGE_STATUSES.includes(saved.status) ? saved.status : raw.status,
            favorite: saved.favorite === true,
            rating: normalizeRating(saved.rating),
            authorNote: typeof saved.authorNote === 'string' ? saved.authorNote : '',
            tags: normalizeTags(saved.genres || saved.tags || []),
          }
          nextAssociation.linkedEntityId = saved.id
          nextAssociation.linkedType = 'knowledge'
          linked = { type: 'knowledge', workId, entityId: saved.id, deduplicated: false }
        } else {
          const snapshotContent = validateKnowledgeContent(knowledgeContentFromInput({ content: snapshot }, snapshot))
          const payload = {
            scope: 'work',
            workId,
            workTitle,
            name: snapshotContent.name,
            dimension: snapshotContent.dimension,
            practice: snapshotContent.practice,
            whenToUse: snapshotContent.whenToUse,
            effect: snapshotContent.effect,
            exceptions: snapshotContent.exceptions,
            authorNote: snapshotContent.authorNote,
            genres: snapshotContent.genres,
            conflictGroup: snapshotContent.conflictGroup,
            evidence: snapshotContent.evidence,
            evidenceLinks: snapshotContent.evidenceLinks,
            feedbackIds: snapshotContent.feedbackIds,
            status: KNOWLEDGE_STATUSES.includes(snapshotContent.status) ? snapshotContent.status : (KNOWLEDGE_STATUSES.includes(raw.status) ? raw.status : 'candidate'),
            favorite: snapshotContent.favorite === true || raw.favorite === true,
            rating: snapshotContent.rating ?? raw.rating ?? null,
          }
          if (isPlainObject(snapshot.source)) payload.source = snapshot.source
          if (snapshot.origin === 'apprentice-feedback') {
            payload.origin = 'apprentice-feedback'
            payload.actor = snapshot.actor === 'ai' ? 'ai' : 'author'
            if (typeof snapshot.feedbackId === 'string') payload.feedbackId = snapshot.feedbackId
            if (Array.isArray(snapshot.feedbackIds)) payload.feedbackIds = snapshot.feedbackIds
          }
          const created = await knowledge.save(payload)
          const content = knowledgeSnapshotFromLive(created)
          updatedRaw = {
            ...raw,
            knowledgeId: created.id,
            content,
            title: deriveTitle('knowledge', raw.subtype, content, raw.title),
            summary: deriveSummary('knowledge', raw.subtype, content),
            status: KNOWLEDGE_STATUSES.includes(created.status) ? created.status : raw.status,
            favorite: created.favorite === true,
            rating: normalizeRating(created.rating),
            authorNote: typeof created.authorNote === 'string' ? created.authorNote : '',
            tags: normalizeTags(created.genres || created.tags || []),
          }
          nextAssociation.linkedEntityId = created.id
          nextAssociation.linkedType = 'knowledge'
          linked = { type: 'knowledge', workId, entityId: created.id, deduplicated: false }
        }
      } else if (raw.kind === 'inspiration') {
        const fingerprint = fingerprintOf('inspiration', raw.subtype, raw.content || {})
        const listed = notes && typeof notes.list === 'function' ? await notes.list(workId, {}) : { notes: [] }
        const existing = (listed.notes || []).find(note => fingerprintOf('inspiration', 'note', noteContentFromNote(note)) === fingerprint)
        if (existing) {
          deduplicated = true
          const content = noteContentFromNote(existing)
          updatedRaw = {
            ...raw,
            content,
            title: deriveTitle('inspiration', raw.subtype, content, raw.title),
            summary: deriveSummary('inspiration', raw.subtype, content),
            tags: content.tags,
          }
          nextAssociation.linkedEntityId = existing.id
          nextAssociation.linkedType = 'note'
          if (existing.chapterId) nextAssociation.chapterId = existing.chapterId
          linked = { type: 'note', workId, entityId: existing.id, deduplicated: true }
        } else if (notes && typeof notes.save === 'function') {
          const content = raw.content || {}
          const originSource = isPlainObject(content.source) ? clone(content.source) : {}
          const source = { ...originSource }
          if (!source.type) source.type = 'manual'
          if (!source.workId && raw.source?.workId) source.workId = raw.source.workId
          if (!source.workTitle && raw.source?.workTitle) source.workTitle = raw.source.workTitle
          if (!source.chapterId && raw.source?.chapterId) source.chapterId = raw.source.chapterId
          if (!source.chapterTitle && raw.source?.chapterTitle) source.chapterTitle = raw.source.chapterTitle
          const saved = await notes.save(workId, {
            title: content.title ?? '',
            text: content.text ?? '',
            quote: content.quote ?? '',
            category: content.category ?? '未分类',
            materialType: content.materialType ?? 'inspiration',
            tags: Array.isArray(content.tags) ? content.tags : [],
            source,
            ...(chapterId ? { chapterId } : {}),
          })
          const savedContent = noteContentFromNote(saved.note)
          updatedRaw = {
            ...raw,
            content: savedContent,
            title: deriveTitle('inspiration', raw.subtype, savedContent, raw.title),
            summary: deriveSummary('inspiration', raw.subtype, savedContent),
            tags: savedContent.tags,
          }
          nextAssociation.linkedEntityId = saved.note.id
          nextAssociation.linkedType = 'note'
          if (saved.note.chapterId) nextAssociation.chapterId = saved.note.chapterId
          linked = { type: 'note', workId, entityId: saved.note.id, deduplicated: false }
        }
      } else {
        linked = { type: 'retained', workId, entityId: raw.id, metadataOnly: true }
      }

      setAssociationHistory(updatedRaw, nextAssociation, now)
      items[index] = updatedRaw
      await writeItems(items)
      const item = await effectiveItem(updatedRaw, { includeContent: true })
      return { item, linked, deduplicated }
    })
  }

  return {
    dir,
    itemsFile,
    init,
    previewWork,
    inspectWork: previewWork,
    getWorkOutcomeCounts: previewWork,
    retainWork,
    list,
    search,
    get,
    save,
    update,
    remove,
    findDuplicates,
    dedupe,
    reassociate,
  }
}
