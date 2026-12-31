import { join } from 'node:path'
import { WorkshopError } from './errors.js'
import { KeyedMutex, cleanOptionalText, normalizeText, nowIso, randomShortId, readJson, writeJsonAtomic } from './util.js'

/**
 * UI-04 灵感便笺：独立存放于作品目录 notes/notes.json。
 * 只服务作者随手记录、编辑、搜索、分类和关联章节/选段；不写入正式蓝图，
 * 仅在作者本次明确引用时由写作上下文只读解析，不写入正式设定或记忆。
 */

const NOTE_ID_RE = /^note_[a-z0-9_]{1,48}$/
const CHAPTER_ID_RE = /^ch_\d{3,}$/
const WORK_ID_RE = /^w_[a-z0-9_]+$/
const NOTE_FIELDS = Object.freeze({ title: 120, text: 20000, category: 40, quote: 4000 })
const MAX_TAGS = 20
const MAX_TAG_CHARS = 40
const MAX_REFERENCES = 24
const MAX_REFERENCE_ID = 80
const MAX_REFERENCE_TITLE = 120
const MAX_REFERENCE_TEXT = 6000

export const MATERIAL_TYPES = Object.freeze([
  'inspiration', 'dialogue', 'character-archetype', 'plot', 'image', 'reality',
])

export const MATERIAL_TYPE_LABELS = Object.freeze({
  inspiration: '灵感',
  dialogue: '对白',
  'character-archetype': '人物原型',
  plot: '情节',
  image: '图片',
  reality: '现实资料',
})

const DEFAULT_MATERIAL_TYPE = 'inspiration'
const SOURCE_TYPES = Object.freeze(['manual', 'selection', 'discussion', 'external', 'note', 'import'])
const SOURCE_FIELD_LIMITS = Object.freeze({
  label: 200,
  workId: 80,
  workTitle: 200,
  chapterId: 80,
  chapterTitle: 200,
  versionId: 80,
  versionLabel: 80,
  url: 2048,
  capturedAt: 80,
})

function invalid(message) {
  return new WorkshopError('invalid-input', message)
}

function text(value, label, max) {
  try {
    return cleanOptionalText(value, label, max)
  } catch (error) {
    throw invalid(error instanceof Error ? error.message : String(error))
  }
}

function normalizeMaterialType(value, strict = false) {
  if (value === undefined || value === null || value === '') return DEFAULT_MATERIAL_TYPE
  const candidate = typeof value === 'string' ? value.trim() : ''
  if (MATERIAL_TYPES.includes(candidate)) return candidate
  if (strict) throw invalid(`资料类型无效，必须是：${MATERIAL_TYPES.join('、')}。`)
  return DEFAULT_MATERIAL_TYPE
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
    const tag = entry.replace(/[\r\n]+/g, ' ').trim().slice(0, MAX_TAG_CHARS).trim()
    if (!tag || tags.includes(tag)) continue
    tags.push(tag)
    if (tags.length >= MAX_TAGS) break
  }
  return tags
}

function normalizeSource(value) {
  const raw = typeof value === 'string'
    ? { type: value }
    : (value && typeof value === 'object' && !Array.isArray(value) ? value : {})
  const type = typeof raw.type === 'string' ? raw.type.trim() : ''
  const source = { type: SOURCE_TYPES.includes(type) ? type : 'manual' }
  for (const [key, max] of Object.entries(SOURCE_FIELD_LIMITS)) {
    if (typeof raw[key] !== 'string') continue
    const cleaned = raw[key].replace(/\r\n?/g, '\n').trim()
    if (cleaned) source[key] = cleaned.slice(0, max)
  }
  if (typeof raw.dirty === 'boolean') source.dirty = raw.dirty
  return source
}

function normalizeNote(raw) {
  return {
    ...raw,
    title: typeof raw.title === 'string' ? raw.title : '',
    text: typeof raw.text === 'string' ? raw.text : '',
    category: (typeof raw.category === 'string' && raw.category.trim()) ? raw.category.trim() : '未分类',
    chapterId: typeof raw.chapterId === 'string' ? raw.chapterId : '',
    quote: typeof raw.quote === 'string' ? raw.quote : '',
    materialType: normalizeMaterialType(raw.materialType),
    tags: normalizeTags(raw.tags),
    source: normalizeSource(raw.source),
  }
}

function sourceSearchText(source) {
  if (!source || typeof source !== 'object') return ''
  const parts = []
  for (const key of ['type', 'label', 'workId', 'workTitle', 'chapterId', 'chapterTitle', 'versionId', 'versionLabel', 'url', 'capturedAt']) {
    if (typeof source[key] === 'string' && source[key].trim()) parts.push(source[key].trim())
  }
  if (source.dirty === true) parts.push('dirty', '未保存')
  return parts.join('\n')
}

function noteHaystack(note) {
  return [
    note.title, note.text, note.category || '未分类', note.quote,
    ...(note.tags || []), sourceSearchText(note.source),
  ].join('\n').toLowerCase()
}

function previewText(value) {
  const line = String(value || '').replace(/\s+/g, ' ').trim()
  return line.length > 160 ? `${line.slice(0, 160)}…` : line
}

function referenceRole(value) {
  if (value === undefined || value === null || value === '') return 'reference'
  return value === 'reference' || value === 'requirement' ? value : ''
}

function invalidReference(raw, index, reason) {
  const rawId = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (typeof raw.id === 'string' ? raw.id : (typeof raw.noteId === 'string' ? raw.noteId : ''))
    : ''
  const id = rawId.trim().slice(0, MAX_REFERENCE_ID) || `invalid_${index + 1}`
  return { kind: 'invalid', id, reason, ...(raw?.role === 'requirement' ? { role: 'requirement' } : {}) }
}

function normalizeReferenceItem(raw, index, options) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return invalidReference(raw, index, '引用项必须是对象。')
  }
  const kind = typeof raw.kind === 'string' ? raw.kind.trim() : ''
  const role = referenceRole(raw.role)
  if (!role) return invalidReference(raw, index, 'role 只能是 reference 或 requirement。')
  if (kind === 'note') {
    let workId = ''
    if (raw.workId !== undefined && raw.workId !== null && raw.workId !== '') {
      const candidate = typeof raw.workId === 'string' ? raw.workId.trim() : ''
      if (!candidate || !WORK_ID_RE.test(candidate)) return invalidReference(raw, index, '便笺引用的作品 ID 无效。')
      workId = candidate
    }
    const noteId = typeof raw.noteId === 'string' ? raw.noteId.trim() : ''
    if (!noteId) return invalidReference(raw, index, '便笺引用缺少 noteId。')
    if (noteId.length > MAX_REFERENCE_ID) return invalidReference(raw, index, `便笺 ID 不能超过 ${MAX_REFERENCE_ID} 个字符。`)
    return { kind: 'note', workId, noteId, role }
  }
  if (kind === 'excerpt') {
    if (typeof raw.text !== 'string' || !raw.text.trim()) return invalidReference(raw, index, '摘录引用缺少正文。')
    const text = normalizeText(raw.text).trim()
    const excerptText = options.wholeItems ? text : text.slice(0, MAX_REFERENCE_TEXT)
    if (!excerptText) return invalidReference(raw, index, '摘录引用缺少正文。')
    const out = { kind: 'excerpt' }
    if (typeof raw.id === 'string' && raw.id.trim()) out.id = raw.id.trim().slice(0, MAX_REFERENCE_ID)
    if (typeof raw.title === 'string' && raw.title.trim()) out.title = raw.title.trim().slice(0, MAX_REFERENCE_TITLE)
    out.text = excerptText
    if (raw.source !== undefined && raw.source !== null) out.source = normalizeSource(raw.source)
    out.role = role
    return out
  }
  return invalidReference(raw, index, '引用类型只能是 note 或 excerpt。')
}

/**
 * Normalize one task's explicit reference requests without reading storage.
 * Malformed entries stay visible as kind=invalid so previews can explain them.
 */
export function normalizeReferenceRequests(references, options = {}) {
  if (references === undefined || references === null) return []
  if (!Array.isArray(references)) throw invalid('引用列表必须是数组。')
  if (references.length > MAX_REFERENCES) throw invalid(`一次最多引用 ${MAX_REFERENCES} 项。`)
  return references.map((raw, index) => normalizeReferenceItem(raw, index, options))
}

function clampOption(value, fallback, min, max) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.max(min, Math.min(max, Math.floor(number)))
}

export function createNotesService({ store }) {
  const locks = new KeyedMutex()
  const notesFile = workId => join(store.workDir(workId), 'notes', 'notes.json')

  async function readDoc(workId) {
    const raw = await readJson(notesFile(workId), null)
    const notes = Array.isArray(raw?.notes)
      ? raw.notes
        .filter(item => item && typeof item === 'object' && NOTE_ID_RE.test(String(item.id || '')))
        .map(normalizeNote)
      : []
    return { schemaVersion: 1, workId, notes, updatedAt: raw?.updatedAt || null }
  }

  async function writeDoc(workId, doc) {
    doc.updatedAt = nowIso()
    await writeJsonAtomic(notesFile(workId), doc)
    return doc
  }

  async function assertChapter(workId, chapterId) {
    if (!chapterId) return ''
    if (!CHAPTER_ID_RE.test(chapterId)) throw invalid('关联章节必须是有效的章节 ID。')
    const opened = await store.getWork(workId)
    if (!opened.chapters.some(item => item.id === chapterId)) throw invalid(`找不到要关联的章节：${chapterId}`)
    return chapterId
  }

  async function list(workId, options = {}) {
    await store.getWork(workId)
    const doc = await readDoc(workId)
    const query = text(options.query || '', '搜索词', 120).toLowerCase()
    const category = text(options.category || '', '分类', 40)
    const materialType = text(options.materialType || '', '资料类型', 40)
    const tag = text(options.tag || '', '标签', 40)
    const categories = [...new Set(doc.notes.map(item => item.category || '未分类'))]
    const materialTypeSet = new Set(doc.notes.map(item => item.materialType).filter(Boolean))
    const materialTypes = MATERIAL_TYPES.filter(item => materialTypeSet.has(item))
    const tagSet = new Set()
    for (const item of doc.notes) for (const value of item.tags || []) tagSet.add(value)
    const tags = Array.from(tagSet).sort((left, right) => left.localeCompare(right, 'zh-CN'))
    const notes = doc.notes.filter(item => {
      if (category && (item.category || '未分类') !== category) return false
      if (materialType && item.materialType !== materialType) return false
      if (tag && !(item.tags || []).includes(tag)) return false
      if (!query) return true
      const haystack = noteHaystack(item)
      return query.split(/\s+/).filter(Boolean).every(token => haystack.includes(token))
    }).slice().sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')))
    return {
      workId, query: options.query || '', category, materialType, tag, categories, materialTypes, tags,
      total: doc.notes.length, notes, updatedAt: doc.updatedAt,
    }
  }

  // Aggregate the same independent notes used by every work's right dock.
  // This is read-only and never promotes notes into formal story materials.
  async function listAll(options = {}) {
    const query = text(options.query || '', '搜索词', 120).toLowerCase()
    const category = text(options.category || '', '分类', 40)
    const materialType = text(options.materialType || '', '资料类型', 40)
    const tag = text(options.tag || '', '标签', 40)
    const workFilter = text(options.workId || '', '作品', 120)
    const works = await store.listWorks()
    const items = []
    const categorySet = new Set()
    const materialTypeSet = new Set()
    const tagSet = new Set()
    let totalAll = 0
    for (const work of works) {
      if (workFilter && work.id !== workFilter) continue
      const doc = await readDoc(work.id)
      totalAll += doc.notes.length
      if (doc.notes.length === 0) continue
      let chapterTitles = new Map()
      const trashedChapterIds = new Set()
      try {
        const opened = await store.getWork(work.id)
        chapterTitles = new Map((opened.chapters || []).map(chapter => [chapter.id, chapter.title || '']))
        for (const entry of opened.trash || []) {
          if (entry.kind === 'chapter' && entry.chapterId) {
            if (!chapterTitles.has(entry.chapterId)) chapterTitles.set(entry.chapterId, entry.title || '')
            trashedChapterIds.add(entry.chapterId)
          } else if (entry.kind === 'volume') {
            for (const chapter of entry.chapters || []) {
              if (!chapter?.id) continue
              if (!chapterTitles.has(chapter.id)) chapterTitles.set(chapter.id, chapter.title || '')
              trashedChapterIds.add(chapter.id)
            }
          }
        }
      } catch {}
      for (const note of doc.notes) {
        const noteCategory = note.category || '未分类'
        categorySet.add(noteCategory)
        if (note.materialType) materialTypeSet.add(note.materialType)
        for (const value of note.tags || []) tagSet.add(value)
        if (category && noteCategory !== category) continue
        if (materialType && note.materialType !== materialType) continue
        if (tag && !(note.tags || []).includes(tag)) continue
        if (query) {
          const haystack = noteHaystack(note)
          if (!query.split(/\s+/).filter(Boolean).every(token => haystack.includes(token))) continue
        }
        items.push({
          ...note,
          category: noteCategory,
          workId: work.id,
          workTitle: work.title || '',
          chapterTitle: note.chapterId ? (chapterTitles.get(note.chapterId) || '') : '',
          chapterInTrash: Boolean(note.chapterId && trashedChapterIds.has(note.chapterId)),
        })
      }
    }
    items.sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')))
    const groupedWorks = new Set(items.map(item => item.workId))
    return {
      items,
      total: items.length,
      totalAll,
      workCount: groupedWorks.size,
      categories: Array.from(categorySet).sort((left, right) => left.localeCompare(right, 'zh-CN')),
      materialTypes: MATERIAL_TYPES.filter(item => materialTypeSet.has(item)),
      tags: Array.from(tagSet).sort((left, right) => left.localeCompare(right, 'zh-CN')),
      query: options.query || '',
      category,
      materialType,
      tag,
      workId: workFilter,
    }
  }

  async function save(workId, input = {}) {
    return locks.run(workId, async () => {
      await store.getWork(workId)
      const doc = await readDoc(workId)
      const id = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : ''
      if (id && !NOTE_ID_RE.test(id)) throw invalid('便笺 ID 无效。')
      const existing = id ? doc.notes.find(item => item.id === id) : null
      if (id && !existing) throw new WorkshopError('note-not-found', `找不到便笺：${id}`)
      const title = input.title !== undefined ? text(input.title, '便笺标题', NOTE_FIELDS.title)
        : (existing ? existing.title || '' : '')
      const category = input.category !== undefined ? (text(input.category, '分类', NOTE_FIELDS.category) || '未分类')
        : (existing ? existing.category || '未分类' : '未分类')
      const chapterId = input.chapterId !== undefined ? await assertChapter(workId, text(input.chapterId, '关联章节', 16))
        : (existing ? existing.chapterId || '' : '')
      const quote = input.quote !== undefined ? text(input.quote, '关联选段', NOTE_FIELDS.quote)
        : (existing ? existing.quote || '' : '')
      const body = input.text !== undefined
        ? text(input.text, '便笺正文', NOTE_FIELDS.text)
        : (existing ? existing.text || '' : '')
      const materialType = input.materialType !== undefined
        ? normalizeMaterialType(input.materialType, true)
        : (existing ? normalizeMaterialType(existing.materialType) : DEFAULT_MATERIAL_TYPE)
      const tags = input.tags !== undefined
        ? normalizeTags(input.tags, true)
        : (existing ? normalizeTags(existing.tags) : [])
      const source = input.source !== undefined
        ? normalizeSource(input.source)
        : normalizeSource(existing?.source)
      if (!body && !quote) throw invalid('便笺正文不能为空。')
      const now = nowIso()
      let note
      if (existing) {
        note = { ...existing, title, text: body, category, chapterId, quote, materialType, tags, source, updatedAt: now }
        doc.notes = doc.notes.map(item => (item.id === existing.id ? note : item))
      } else {
        let newId = `note_${Date.now().toString(36)}_${randomShortId(3)}`
        while (doc.notes.some(item => item.id === newId)) newId = `note_${Date.now().toString(36)}_${randomShortId(3)}`
        note = {
          id: newId, title, text: body, category, chapterId, quote,
          materialType, tags, source, createdAt: now, updatedAt: now,
        }
        doc.notes.push(note)
      }
      await writeDoc(workId, doc)
      return { note }
    })
  }

  async function remove(workId, noteId) {
    return locks.run(workId, async () => {
      await store.getWork(workId)
      const doc = await readDoc(workId)
      const id = typeof noteId === 'string' ? noteId.trim() : ''
      if (!id || !doc.notes.some(item => item.id === id)) throw new WorkshopError('note-not-found', `找不到便笺：${noteId || ''}`)
      doc.notes = doc.notes.filter(item => item.id !== id)
      await writeDoc(workId, doc)
      return { id, deleted: true }
    })
  }

  async function resolveReferences(targetWorkId, references, options = {}) {
    const maxItems = clampOption(options.maxItems, 12, 0, MAX_REFERENCES)
    const maxChars = clampOption(options.maxChars, 6000, 0, 60000)
    const normalized = normalizeReferenceRequests(references, options)
    const target = typeof targetWorkId === 'string' ? targetWorkId.trim() : ''
    const docCache = new Map()
    const workCache = new Map()

    async function docFor(workId) {
      if (!workId || !WORK_ID_RE.test(workId)) return null
      if (!docCache.has(workId)) docCache.set(workId, readDoc(workId).catch(() => null))
      return docCache.get(workId)
    }

    async function workFor(workId) {
      if (!workId || !WORK_ID_RE.test(workId)) return null
      if (!workCache.has(workId)) workCache.set(workId, store.getWork(workId).catch(() => null))
      return workCache.get(workId)
    }

    const items = []
    let included = 0
    let totalChars = 0
    let attempted = 0
    let ordinaryChars = 0

    const addResolved = (base, fullText) => {
      const body = String(fullText || '')
      const item = {
        ...base,
        status: 'not-included',
        chars: body.length,
        preview: previewText(body),
        reason: '',
      }
      if (!body) {
        item.status = 'not-included'
        item.reason = '引用内容为空，未纳入。'
        items.push(item)
        return
      }
      if (options.wholeItems && base.role === 'requirement') {
        item.status = 'included'
        item.reason = '保留完整的作者要求。'
        item.text = body
        totalChars += body.length
        included += 1
        items.push(item)
        return
      }
      if (attempted >= maxItems) {
        item.status = 'not-included'
        item.reason = `超过本次最多 ${maxItems} 条引用，未纳入。`
        items.push(item)
        return
      }
      attempted += 1
      if (body.length <= maxChars - ordinaryChars) {
        item.status = 'included'
        item.reason = '已纳入本次引用。'
        ordinaryChars += body.length
        item.text = body
        totalChars += body.length
        included += 1
      } else {
        item.status = 'trimmed-budget'
        item.reason = `超过本次引用总字数上限（${maxChars} 字），未纳入。`
      }
      items.push(item)
    }

    for (let index = 0; index < normalized.length; index += 1) {
      const reference = normalized[index]
      if (reference.kind === 'invalid') {
        items.push({
          id: reference.id || `invalid_${index + 1}`,
          kind: 'invalid', role: reference.role || 'reference', noteId: '', sourceWorkId: '',
          title: '', materialType: '', source: {}, status: 'invalid', chars: 0, preview: '',
          reason: reference.reason || '引用请求无效。',
        })
        continue
      }
      if (reference.kind === 'note') {
        const sourceWorkId = reference.workId || target
        const base = {
          id: `note:${sourceWorkId}:${reference.noteId}`,
          kind: 'note', role: reference.role, noteId: reference.noteId, sourceWorkId,
          title: '', materialType: '', source: { type: 'manual' },
          status: 'missing', chars: 0, preview: '', reason: '',
        }
        const doc = await docFor(sourceWorkId)
        const note = doc?.notes?.find(item => item.id === reference.noteId)
        if (!note) {
          items.push({
            ...base, status: 'missing',
            reason: sourceWorkId ? '找不到指定便笺（可能已删除或不属于该作品）。' : '缺少目标作品，无法读取便笺。',
          })
          continue
        }
        const workMeta = await workFor(sourceWorkId)
        const source = normalizeSource(note.source)
        if (!source.workId) source.workId = sourceWorkId
        if (!source.workTitle && workMeta?.work?.title) source.workTitle = workMeta.work.title
        if (!source.chapterId && note.chapterId) source.chapterId = note.chapterId
        if (!source.chapterTitle && note.chapterId) {
          const chapter = (workMeta?.chapters || []).find(item => item.id === note.chapterId)
          if (chapter?.title) source.chapterTitle = chapter.title
        }
        addResolved({
          ...base,
          title: note.title || '',
          materialType: note.materialType || DEFAULT_MATERIAL_TYPE,
          updatedAt: note.updatedAt || '',
          source: normalizeSource(source),
        }, note.text || note.quote || '')
        continue
      }
      addResolved({
        id: reference.id || `excerpt_${index + 1}`,
        kind: 'excerpt', role: reference.role, noteId: '', sourceWorkId: '',
        title: reference.title || '', materialType: '',
        source: normalizeSource(reference.source ?? null),
        status: 'not-included', chars: 0, preview: '', reason: '',
      }, reference.text)
    }

    return {
      items,
      included,
      omitted: items.length - included,
      totalChars,
      maxItems,
      maxChars,
    }
  }

  return { list, listAll, save, remove, resolveReferences, notesFile }
}
