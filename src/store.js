import { createHash } from 'node:crypto'
import { appendFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WorkshopError, errorInfo } from './errors.js'
import {
  buildMarkedDraft,
  detectExplicitMaterials,
  parseManualMarkedDraft,
  splitChapters,
} from './import.js'
import { decodeSourceBuffer } from './text-decode.js'
import { parseReadingBook, readingFormatOf } from './reading-formats.js'
import {
  KeyedMutex,
  cleanOptionalText,
  ensureDir,
  normalizeText,
  countWords,
  nowIso,
  randomShortId,
  readJson,
  readTextIfExists,
  writeJsonAtomic,
} from './util.js'

export const DEFAULT_DATA_DIR_NAME = 'novel-workshop-data'
export const PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const ROUTE_KEYS = Object.freeze(['analysis', 'plan', 'write', 'review', 'memory', 'fallback'])

const WORK_ID_RE = /^w_[a-z0-9_]+$/
const CHAPTER_ID_RE = /^ch_\d{3,}$/
const VERSION_ID_RE = /^v\d{4,}$/
const JOB_ID_RE = /^(?:job|cs)_[a-z0-9_]+$/
const TERMINAL_JOB_STATES = new Set(['done', 'failed', 'cancelled'])
const IMPORT_PURPOSES = Object.freeze(['write', 'learn', 'both'])
const MAX_IMPORT_BYTES = 64 * 1024 * 1024
const UPLOAD_FILE_RE = /\.(?:txt|md|markdown|docx|epub)$/i
const COVER_MIMES = Object.freeze({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' })
const MAX_COVER_BYTES = 2 * 1024 * 1024

export function resolveDataRoot(config = {}) {
  if (typeof config?.dataDir === 'string' && config.dataDir.trim()) {
    const configured = config.dataDir.trim()
    return isAbsolute(configured) ? resolve(configured) : resolve(PACKAGE_DIR, configured)
  }
  return resolve(PACKAGE_DIR, '..', DEFAULT_DATA_DIR_NAME)
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

function cleanText(value, field, maxLength) {
  try {
    return cleanOptionalText(value, field, maxLength)
  } catch (error) {
    throw new WorkshopError('invalid-input', error instanceof Error ? error.message : String(error))
  }
}

function requiredText(value, field, maxLength) {
  const text = cleanText(value, field, maxLength)
  if (!text) throw new WorkshopError('invalid-input', `${field}不能为空。`)
  return text
}

function pad3(value) {
  return String(value).padStart(3, '0')
}

function checkWorkId(workId) {
  if (typeof workId !== 'string' || !WORK_ID_RE.test(workId)) {
    throw new WorkshopError('invalid-work-id', '作品 ID 无效。')
  }
  return workId
}

function checkChapterId(chapterId) {
  if (typeof chapterId !== 'string' || !CHAPTER_ID_RE.test(chapterId)) {
    throw new WorkshopError('invalid-chapter-id', '章节 ID 无效。')
  }
  return chapterId
}

function summaryOf(work) {
  return {
    id: work.id,
    title: work.title,
    author: work.author || '',
    kind: work.kind,
    ...(work.purpose ? { purpose: work.purpose } : {}),
    ...(work.group ? { group: work.group } : {}),
    chapterCount: Number(work.chapterCount) || 0,
    selectedChapterId: work.selectedChapterId || '',
    createdAt: work.createdAt,
    updatedAt: work.updatedAt,
    splitNeedsManualAttention: Boolean(work.source?.split?.needsManualAttention),
    hasCover: Boolean(work.cover && typeof work.cover.file === 'string' && work.cover.file),
    coverUpdatedAt: work.cover?.updatedAt || '',
    ...(work.trashedAt ? { trashedAt: work.trashedAt } : {}),
    ...(work.trashRetention && typeof work.trashRetention === 'object' ? { trashRetention: cloneRecord(work.trashRetention) } : {}),
  }
}

function localDateKey(date = new Date()) {
  const pad = value => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function parseCoverUpload(input = {}) {
  const mime = String(input.mime || '').trim().toLowerCase()
  const ext = COVER_MIMES[mime]
  if (!ext) throw new WorkshopError('cover-format', '封面只支持 PNG、JPG、WebP 或 GIF 图片。')
  const raw = String(input.contentBase64 || '').trim().replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '')
  if (!raw || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) throw new WorkshopError('cover-invalid', '封面文件内容不是有效的 Base64 图片。')
  const buffer = Buffer.from(raw, 'base64')
  if (buffer.length === 0) throw new WorkshopError('cover-invalid', '封面图片内容为空。')
  if (buffer.length > MAX_COVER_BYTES) throw new WorkshopError('cover-too-large', '封面图片不能超过 2 MB。')
  let valid = false
  if (mime === 'image/png') valid = buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  else if (mime === 'image/jpeg') valid = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
  else if (mime === 'image/gif') valid = ['GIF87a', 'GIF89a'].includes(buffer.subarray(0, 6).toString('ascii'))
  else if (mime === 'image/webp') valid = buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  if (!valid) throw new WorkshopError('cover-invalid', '封面图片内容与所选格式不符。')
  return { mime, ext, buffer }
}

function safeCoverRelative(file) {
  return typeof file === 'string' && file.startsWith('cover/') && !file.includes('..') && !isAbsolute(file)
}

function shelfStatsFromChapters(work, chaptersData) {
  let existingWords = 0
  let countedChapters = 0
  let unknownChapters = 0
  let lastChapterTitle = ''
  let lastEditedAt = ''
  const chapters = Array.isArray(chaptersData?.chapters) ? chaptersData.chapters : []
  for (const chapter of chapters) {
    let words = null
    let chapterTime = ''
    const versions = Array.isArray(chapter.versions) ? chapter.versions : []
    for (const version of versions) {
      if (String(version.createdAt || '') > String(chapterTime)) chapterTime = version.createdAt
    }
    if (!chapterTime) {
      chapterTime = chapter.original
        ? (work.source?.importedAt || chapter.createdAt || '')
        : (chapter.createdAt || '')
    }
    if (chapter.selectedVersionId) {
      const selected = versions.find(version => version.id === chapter.selectedVersionId)
      if (selected && Number.isInteger(selected.wordCount)) words = selected.wordCount
    } else if (chapter.original) {
      if (Number.isInteger(chapter.originalWordCount)) words = chapter.originalWordCount
    } else {
      words = 0
    }
    if (words === null) unknownChapters += 1
    else {
      existingWords += words
      countedChapters += 1
    }
    if (chapterTime && String(chapterTime) > String(lastEditedAt)) {
      lastEditedAt = chapterTime
      lastChapterTitle = chapter.title || chapter.id
    }
  }
  return {
    existingWords,
    existingKnown: unknownChapters === 0,
    countedChapters,
    unknownChapters,
    totalChapters: chapters.length,
    lastChapterTitle,
    lastEditedAt: lastEditedAt || work.updatedAt || work.createdAt || '',
  }
}

function normalizeImportPurpose(value) {
  return IMPORT_PURPOSES.includes(value) ? value : ''
}

function titleFromFileName(fileName) {
  const stem = String(fileName || '').replace(/\.[^.]+$/, '').trim()
  return (stem || '未命名作品').slice(0, 120)
}

function decodeBase64Upload(value) {
  const raw = String(value || '').trim()
  const payload = raw.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '')
  if (!payload) throw new WorkshopError('import-empty', '导入内容为空。')
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) {
    throw new WorkshopError('import-bad-base64', '上传文件内容不是有效的 Base64 数据，无法读取原始字节。')
  }
  const buffer = Buffer.from(payload, 'base64')
  if (buffer.length === 0) throw new WorkshopError('import-empty', '导入内容为空。')
  if (buffer.length > MAX_IMPORT_BYTES) throw new WorkshopError('import-too-large', '文件超过 64 MB，无法导入。')
  return buffer
}

async function readImportSource(input = {}) {
  let buffer
  let fileName
  let sourceOrigin
  let pastedText
  if (typeof input.contentBase64 === 'string' && input.contentBase64.trim()) {
    fileName = basename(typeof input.fileName === 'string' && input.fileName.trim() ? input.fileName.trim() : 'upload.txt')
    if (!UPLOAD_FILE_RE.test(fileName)) {
      throw new WorkshopError('import-unsupported-format', '目前只支持导入 TXT / Markdown / DOCX / EPUB 文件。')
    }
    buffer = decodeBase64Upload(input.contentBase64)
    sourceOrigin = 'upload-bytes'
  } else if (typeof input.path === 'string' && input.path.trim()) {
    const filePath = resolve(input.path.trim())
    const info = await stat(filePath)
    if (!info.isFile()) throw new WorkshopError('import-not-file', '导入路径不是文件。')
    if (info.size > MAX_IMPORT_BYTES) throw new WorkshopError('import-too-large', '文件超过 64 MB，无法导入。')
    buffer = await readFile(filePath)
    fileName = basename(filePath)
    sourceOrigin = 'path'
  } else if (typeof input.text === 'string') {
    buffer = Buffer.from(input.text, 'utf8')
    fileName = typeof input.fileName === 'string' && input.fileName.trim() ? basename(input.fileName.trim()) : 'paste.txt'
    sourceOrigin = 'pasted-text'
    pastedText = input.text
  } else {
    throw new WorkshopError('import-empty', '请提供 TXT/MD/DOCX/EPUB 文件、上传字节或粘贴原文。')
  }
  if (buffer.length === 0) throw new WorkshopError('import-empty', '导入内容为空。')
  if (buffer.length > MAX_IMPORT_BYTES) throw new WorkshopError('import-too-large', '文件超过 64 MB，无法导入。')
  return { buffer, fileName, sourceOrigin, pastedText }
}

async function prepareImport(input = {}) {
  const source = await readImportSource(input)
  const requested = typeof input.encoding === 'string' ? input.encoding.trim().toLowerCase() : ''
  const requestedFormat = typeof input.format === 'string' ? input.format.trim().toLowerCase() : ''
  const format = ['txt', 'md', 'docx', 'epub'].includes(requestedFormat)
    ? requestedFormat
    : (readingFormatOf(source.fileName, '') || 'txt')
  const binaryBook = (format === 'docx' || format === 'epub') && source.sourceOrigin !== 'pasted-text'
  const book = binaryBook ? parseReadingBook(source.buffer, { fileName: source.fileName, format }) : null
  const decoded = book
    ? { text: normalizeText(book.text), encoding: 'utf-8', warnings: [...(book.warnings || [])] }
    : source.sourceOrigin === 'pasted-text' && typeof source.pastedText === 'string' && (!requested || requested === 'auto' || requested === 'utf-8')
      ? { text: normalizeText(source.pastedText), encoding: 'utf-8', warnings: [], ...(requested === 'utf-8' ? { requested } : {}) }
      : decodeSourceBuffer(source.buffer, {
        ...(typeof input.encoding === 'string' && input.encoding.trim() ? { encoding: input.encoding } : {}),
      })
  const text = decoded.text
  if (!text.trim()) throw new WorkshopError('import-empty', '导入内容只有空白，无法创建作品。')
  const parsed = typeof input.markedText === 'string' && input.markedText.trim()
    ? parseManualMarkedDraft(input.markedText, text, { originalNormalized: true })
    : book && Array.isArray(book.parsed?.chapters) && book.parsed.chapters.length > 0
      ? book.parsed
      : splitChapters(text, { normalized: true })
  const explicitMaterials = input.detectMaterials === false ? [] : detectExplicitMaterials(text, { normalized: true })
  return { ...source, decoded, text, format, parsed, explicitMaterials, book }
}

function previewImportResult(input, prepared) {
  const warnings = [...prepared.decoded.warnings, ...prepared.parsed.summary.warnings]
  return {
    title: (prepared.book?.title || '').trim() || titleFromFileName(prepared.fileName),
    author: (prepared.book?.author || '').trim(),
    fileName: prepared.fileName,
    bytes: prepared.buffer.length,
    chars: prepared.text.length,
    format: prepared.format,
    encoding: prepared.decoded.encoding,
    sourceOrigin: prepared.sourceOrigin,
    styleNote: prepared.book?.styleNote || '',
    toc: Array.isArray(prepared.book?.toc) ? prepared.book.toc : [],
    warnings,
    split: prepared.parsed.summary,
    volumes: prepared.parsed.volumes,
    chapters: prepared.parsed.chapters.map((chapter, index) => ({
      id: `ch_${pad3(index + 1)}`,
      order: index + 1,
      title: chapter.title,
      volume: chapter.volume || null,
      chars: chapter.original.end - chapter.original.start,
      sample: prepared.text.slice(
        chapter.original.start,
        Math.min(chapter.original.end, chapter.original.start + 140),
      ),
    })),
    materials: prepared.explicitMaterials.map(({ title, kind, label, chars }) => ({ title, kind, label, chars })),
    markedText: buildMarkedDraft(prepared.text, prepared.parsed.chapters, { normalized: true }),
    corrected: Boolean(typeof input.markedText === 'string' && input.markedText.trim()),
    sample: prepared.text.slice(0, 700),
  }
}

function publicChapter(chapter) {
  return {
    ...chapter,
    versions: Array.isArray(chapter.versions) ? chapter.versions : [],
  }
}

function normalizeVolumeOrder(value, fallback) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : fallback
}

function orderThenId(left, right) {
  return (Number(left.order) || 0) - (Number(right.order) || 0) || String(left.id).localeCompare(String(right.id))
}

function rebuildDirectoryOrder(data, options = {}) {
  data.volumes = (Array.isArray(data.volumes) ? data.volumes : []).slice().sort(orderThenId)
  if (options.renumberVolumes === true) {
    data.volumes.forEach((volume, index) => { volume.order = index + 1 })
  } else {
    data.volumes.sort(orderThenId)
  }
  const byId = new Map(data.volumes.map(volume => [volume.id, volume]))
  const grouped = new Map(data.volumes.map(volume => [volume.id, []]))
  const unassigned = []
  for (const chapter of Array.isArray(data.chapters) ? data.chapters : []) {
    if (chapter.volumeId && byId.has(chapter.volumeId)) grouped.get(chapter.volumeId).push(chapter)
    else {
      chapter.volumeId = null
      chapter.volume = null
      unassigned.push(chapter)
    }
  }
  const ordered = []
  for (const volume of data.volumes) {
    const rows = grouped.get(volume.id).sort(orderThenId)
    for (const chapter of rows) {
      chapter.volumeId = volume.id
      chapter.volume = { id: volume.id, order: volume.order, title: volume.title }
      ordered.push(chapter)
    }
  }
  for (const chapter of unassigned.sort(orderThenId)) {
    chapter.volumeId = null
    chapter.volume = null
    ordered.push(chapter)
  }
  ordered.forEach((chapter, index) => { chapter.order = index + 1 })
  data.chapters = ordered
  return data
}

function cloneRecord(value) {
  return JSON.parse(JSON.stringify(value))
}

function statSignature(info) {
  return `${info.mtimeNs ?? info.mtimeMs}:${info.ctimeNs ?? info.ctimeMs}:${info.size}:${info.ino ?? ''}`
}

function maxChapterNumber(data) {
  let max = 0
  const consider = chapter => {
    const numeric = Number(String(chapter?.id || '').replace(/^ch_/, ''))
    if (Number.isFinite(numeric)) max = Math.max(max, numeric)
  }
  for (const chapter of data.chapters || []) consider(chapter)
  for (const entry of data.trash || []) {
    if (entry?.kind === 'chapter') consider(entry.chapter)
    else if (entry?.kind === 'volume') for (const chapter of entry.chapters || []) consider(chapter)
  }
  return max
}

function trashEntrySummary(entry) {
  if (!entry || typeof entry !== 'object') return null
  if (entry.kind === 'volume') {
    const chapters = Array.isArray(entry.chapters) ? entry.chapters : []
    return {
      trashId: entry.trashId || '',
      kind: 'volume',
      deletedAt: entry.deletedAt || '',
      title: entry.volume?.title || entry.title || '',
      volumeId: entry.volume?.id || '',
      volumeOrder: Number(entry.volume?.order) || 0,
      chapterAction: entry.chapterAction === 'keep' ? 'keep' : 'trash',
      chapterCount: chapters.length || Number(entry.chapterCount) || 0,
      chapters: chapters.map(chapter => ({ id: chapter.id, title: chapter.title || '', order: Number(chapter.order) || 0 })),
    }
  }
  const chapter = entry.chapter || {}
  return {
    trashId: entry.trashId || '',
    kind: 'chapter',
    deletedAt: entry.deletedAt || '',
    title: chapter.title || entry.title || '',
    chapterId: chapter.id || '',
    volumeId: entry.volumeId || chapter.volumeId || '',
    volumeTitle: chapter.volume?.title || '',
    order: Number(entry.order) || Number(chapter.order) || 0,
    chapterCount: 1,
    chapters: chapter.id ? [{ id: chapter.id, title: chapter.title || '', order: Number(chapter.order) || 0 }] : [],
  }
}

// chapters.json keeps an explicit volumes list so empty volumes survive reopen.
// Older works only stored chapter.volume; they are upgraded in memory on read
// and written lazily by the next real mutation, never by startup.
function normalizeChaptersData(data) {
  const source = data && typeof data === 'object' ? data : {}
  const rawChapters = Array.isArray(source.chapters) ? source.chapters : []
  const volumes = []
  const byId = new Map()
  const addVolume = (raw, fallbackOrder) => {
    if (!raw || typeof raw !== 'object') return null
    const order = normalizeVolumeOrder(raw.order, fallbackOrder)
    let id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 80) : `vol_${pad3(order)}`
    if (byId.has(id)) {
      const existing = byId.get(id)
      if (existing && existing.title === (typeof raw.title === 'string' ? raw.title.trim() : '') && existing.order === order) return existing
      let suffix = 2
      while (byId.has(`${id}_${suffix}`)) suffix += 1
      id = `${id}_${suffix}`
    }
    const volume = {
      ...raw,
      id,
      title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 120) : `第${order}卷`,
      order,
    }
    if (typeof volume.outlineId !== 'string' || !volume.outlineId.trim()) delete volume.outlineId
    byId.set(id, volume)
    volumes.push(volume)
    return volume
  }
  for (const raw of Array.isArray(source.volumes) ? source.volumes : []) addVolume(raw, volumes.length + 1)
  for (const chapter of rawChapters) {
    const rawVolume = chapter && chapter.volume && typeof chapter.volume === 'object' ? chapter.volume : null
    if (!rawVolume) continue
    const order = normalizeVolumeOrder(rawVolume.order, volumes.length + 1)
    const explicitId = typeof chapter.volumeId === 'string' && chapter.volumeId.trim()
      ? chapter.volumeId.trim()
      : (typeof rawVolume.id === 'string' && rawVolume.id.trim() ? rawVolume.id.trim() : '')
    const id = explicitId || `vol_${pad3(order)}`
    if (!byId.has(id)) addVolume({ ...rawVolume, id, order }, order)
  }
  const sortVolumes = () => volumes.sort((left, right) => (left.order - right.order) || String(left.id).localeCompare(String(right.id)))
  sortVolumes()
  const chapters = rawChapters.map(chapter => {
    const rawVolume = chapter && chapter.volume && typeof chapter.volume === 'object' ? chapter.volume : null
    if (!rawVolume) return { ...chapter, volume: null, volumeId: null }
    const order = normalizeVolumeOrder(rawVolume.order, 1)
    const explicitId = typeof chapter.volumeId === 'string' && chapter.volumeId.trim()
      ? chapter.volumeId.trim()
      : (typeof rawVolume.id === 'string' && rawVolume.id.trim() ? rawVolume.id.trim() : '')
    let volume = explicitId ? byId.get(explicitId) : null
    if (!volume) volume = volumes.find(item => item.order === order && item.title === rawVolume.title) || volumes.find(item => item.order === order) || null
    if (!volume) {
      volume = addVolume({ ...rawVolume, order }, order)
      sortVolumes()
    }
    return {
      ...chapter,
      volumeId: volume.id,
      volume: { ...rawVolume, id: volume.id, order: volume.order, title: volume.title },
    }
  })
  return rebuildDirectoryOrder({
    ...source,
    chapters,
    volumes,
    trash: Array.isArray(source.trash) ? source.trash.filter(entry => entry && typeof entry === 'object' && typeof entry.trashId === 'string') : [],
  })
}

/**
 * Create the file-first workshop store. All data lives under dataRoot; source
 * files and version files are immutable, while small JSON indexes are replaced
 * atomically.
 */
export function createStore(dataRoot) {
  const root = resolve(dataRoot)
  const worksDir = join(root, 'works')
  const locks = new KeyedMutex()
  let usageTail = Promise.resolve()
  const wordCounts = new Map()
  const searchCache = new Map()
  // Small stat-validated JSON cache (work.json / chapters.json / stats). Values
  // are cloned on the way in and out so callers can never mutate cached data.
  // Any external rewrite changes size/mtimeNs/ctimeNs and is re-read.
  const jsonCache = new Map()
  const JSON_CACHE_LIMIT = 96
  // Per-work job index: file name -> { name, sig, job }. Directory listing is
  // always checked so deletions are seen immediately; unchanged job files are
  // reused without parsing their JSON again.
  const jobCaches = new Map()
  const JOB_CACHE_LIMIT = 16

  const workDir = workId => join(worksDir, checkWorkId(workId))
  const workFile = workId => join(workDir(workId), 'work.json')
  const chaptersFile = workId => join(workDir(workId), 'chapters.json')
  const analysisDir = workId => join(workDir(workId), 'analysis')
  const materialsDir = workId => join(workDir(workId), 'materials')
  const jobsDir = workId => join(workDir(workId), 'jobs')
  const jobFile = (workId, jobId) => {
    if (typeof jobId !== 'string' || !JOB_ID_RE.test(jobId)) throw new WorkshopError('invalid-job-id', '任务 ID 无效。')
    return join(jobsDir(workId), `${jobId}.json`)
  }
  const writingStatsFile = workId => join(workDir(workId), 'stats', 'writing.json')

  async function init() {
    await ensureDir(worksDir)
  }

  async function statSigOf(file) {
    try {
      return statSignature(await stat(file, { bigint: true }))
    } catch {
      return null
    }
  }

  async function readJsonShared(file, fallback = null) {
    let info
    try {
      info = await stat(file, { bigint: true })
    } catch (error) {
      if (error?.code === 'ENOENT') {
        jsonCache.delete(file)
        return fallback
      }
      return readJson(file, fallback)
    }
    const sig = statSignature(info)
    const hit = jsonCache.get(file)
    if (hit && hit.sig === sig) {
      jsonCache.delete(file)
      jsonCache.set(file, hit)
      return structuredClone(hit.value)
    }
    const value = await readJson(file, fallback)
    if (value !== null && typeof value === 'object') {
      jsonCache.set(file, { sig, value: structuredClone(value) })
      if (jsonCache.size > JSON_CACHE_LIMIT) jsonCache.delete(jsonCache.keys().next().value)
    } else {
      jsonCache.delete(file)
    }
    return value
  }

  async function writeJsonShared(file, value) {
    await writeJsonAtomic(file, value)
    const sig = await statSigOf(file)
    if (!sig) {
      jsonCache.delete(file)
      return
    }
    jsonCache.delete(file)
    jsonCache.set(file, { sig, value: cloneRecord(value) })
    if (jsonCache.size > JSON_CACHE_LIMIT) jsonCache.delete(jsonCache.keys().next().value)
  }

  async function readWorkMeta(workId) {
    const work = await readJsonShared(workFile(workId), null)
    if (!work) throw new WorkshopError('work-not-found', `找不到作品：${workId}`)
    return work
  }

  async function readChapters(workId) {
    const data = await readJsonShared(chaptersFile(workId), null)
    if (!data || !Array.isArray(data.chapters)) {
      throw new WorkshopError('chapters-unreadable', `作品 ${workId} 的章节索引无法读取。`)
    }
    return data
  }

  async function readWorkMaterials(workId) {
    const work = await readWorkMeta(workId)
    const materials = work.materials && typeof work.materials === 'object' ? work.materials : {}
    const explicit = Array.isArray(materials.explicit) ? materials.explicit : []
    const author = Array.isArray(materials.author) ? materials.author : []
    const out = []
    for (const item of [...explicit, ...author]) {
      const relative = item.file
      if (!relative) continue
      const text = await readTextIfExists(join(workDir(workId), relative))
      if (text === null) continue
      out.push({ ...item, text })
    }
    return out
  }

  async function writeChapters(workId, data) {
    await writeJsonShared(chaptersFile(workId), { ...data, version: 1, updatedAt: nowIso() })
  }

  async function writeWorkMeta(workId, work) {
    await writeJsonShared(workFile(workId), { ...work, schemaVersion: 1 })
  }

  async function readWritingStats(workId) {
    let raw = null
    try { raw = await readJsonShared(writingStatsFile(workId), null) } catch { return null }
    if (!raw || typeof raw !== 'object') return null
    const days = {}
    if (raw.days && typeof raw.days === 'object' && !Array.isArray(raw.days)) {
      for (const [day, value] of Object.entries(raw.days)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !value || typeof value !== 'object') continue
        days[day] = {
          netWords: Number(value.netWords) || 0,
          addedWords: Number(value.addedWords) || 0,
          removedWords: Number(value.removedWords) || 0,
          saves: Number(value.saves) || 0,
        }
      }
    }
    return {
      enabledAt: raw.enabledAt || raw.updatedAt || null,
      updatedAt: raw.updatedAt || null,
      netWords: Number(raw.netWords) || 0,
      addedWords: Number(raw.addedWords) || 0,
      removedWords: Number(raw.removedWords) || 0,
      trackedSaves: Number(raw.trackedSaves) || 0,
      untrackedSaves: Number(raw.untrackedSaves) || 0,
      days,
    }
  }

  // Only explicit manual saves are counted as "writing since enabled". The
  // previous selected version's stored count is enough; shelf reads never open
  // chapter bodies or the imported source.
  async function recordWritingSave(workId, { kind, previousWords, newWords, at }) {
    if (kind !== 'manual') return
    const previous = await readWritingStats(workId) || {
      enabledAt: at, updatedAt: at, netWords: 0, addedWords: 0, removedWords: 0,
      trackedSaves: 0, untrackedSaves: 0, days: {},
    }
    const now = at || nowIso()
    const doc = {
      schemaVersion: 1,
      enabledAt: previous.enabledAt || now,
      updatedAt: now,
      netWords: previous.netWords,
      addedWords: previous.addedWords,
      removedWords: previous.removedWords,
      trackedSaves: previous.trackedSaves,
      untrackedSaves: previous.untrackedSaves,
      days: { ...previous.days },
    }
    if (Number.isInteger(previousWords) && Number.isInteger(newWords)) {
      const delta = newWords - previousWords
      doc.netWords += delta
      if (delta >= 0) doc.addedWords += delta
      else doc.removedWords += -delta
      doc.trackedSaves += 1
      const day = localDateKey(new Date(now))
      const bucket = doc.days[day] || { netWords: 0, addedWords: 0, removedWords: 0, saves: 0 }
      bucket.netWords += delta
      if (delta >= 0) bucket.addedWords += delta
      else bucket.removedWords += -delta
      bucket.saves += 1
      doc.days[day] = bucket
      const keys = Object.keys(doc.days).sort()
      while (keys.length > 90) delete doc.days[keys.shift()]
    } else {
      doc.untrackedSaves += 1
    }
    await writeJsonShared(writingStatsFile(workId), doc)
  }

  function findChapter(chaptersData, chapterId) {
    const id = checkChapterId(chapterId)
    const chapter = chaptersData.chapters.find(item => item.id === id)
    if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
    return chapter
  }

  async function listWorks(options = {}) {
    let entries = []
    try {
      entries = await readdir(worksDir, { withFileTypes: true })
    } catch (error) {
      if (error?.code === 'ENOENT') return []
      throw error
    }
    const includeTrashed = options?.includeTrashed === true
    const rows = await Promise.all(entries.map(async entry => {
      if (!entry.isDirectory() || !WORK_ID_RE.test(entry.name)) return null
      const work = await readJsonShared(join(worksDir, entry.name, 'work.json'), null)
      if (!work || typeof work.id !== 'string') return null
      if (!includeTrashed && work.trashedAt) return null
      const summary = summaryOf(work)
      let chaptersData = null
      try { chaptersData = normalizeChaptersData(await readChapters(work.id)) } catch {}
      const shelfStats = chaptersData ? shelfStatsFromChapters(work, chaptersData) : {
        existingWords: 0, existingKnown: false, countedChapters: 0, unknownChapters: 0,
        totalChapters: Number(work.chapterCount) || 0, lastChapterTitle: '', lastEditedAt: work.updatedAt || work.createdAt || '',
      }
      summary.stats = { ...shelfStats, tracked: await readWritingStats(work.id) }
      return summary
    }))
    const works = rows.filter(Boolean)
    works.sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt)))
    return works
  }

  async function getWork(workId) {
    const work = await readWorkMeta(workId)
    const chaptersData = normalizeChaptersData(await readChapters(workId))
    return {
      work,
      chapters: chaptersData.chapters.map(publicChapter),
      volumes: chaptersData.volumes,
      trash: chaptersData.trash.map(trashEntrySummary).filter(Boolean),
    }
  }

  // Lightweight change probe for the open editor: detects versions written by
  // external tools or batch generation without shipping full chapter bundles.
  async function getWorkRevision(workId) {
    const work = await readWorkMeta(workId)
    const chaptersData = normalizeChaptersData(await readChapters(workId))
    return {
      workId: work.id,
      updatedAt: work.updatedAt || '',
      selectedChapterId: work.selectedChapterId || '',
      chapters: chaptersData.chapters.map(chapter => {
        const versions = Array.isArray(chapter.versions) ? chapter.versions : []
        return {
          id: chapter.id,
          selectedVersionId: chapter.selectedVersionId || null,
          hasOriginal: Boolean(chapter.original),
          versionCount: versions.length,
          latestVersionId: versions.length ? versions[versions.length - 1].id : null,
          updatedAt: chapter.updatedAt || '',
        }
      }),
    }
  }

  async function openWork(workId, chapterId) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      const chaptersData = normalizeChaptersData(await readChapters(workId))
      let changed = false
      if (chapterId !== undefined && chapterId !== null && chapterId !== '') {
        findChapter(chaptersData, chapterId)
        const nextChapterId = checkChapterId(chapterId)
        if (work.selectedChapterId !== nextChapterId) {
          work.selectedChapterId = nextChapterId
          changed = true
        }
      } else if (work.selectedChapterId && !chaptersData.chapters.some(item => item.id === work.selectedChapterId)) {
        const nextChapterId = chaptersData.chapters[0]?.id ?? ''
        if (work.selectedChapterId !== nextChapterId) {
          work.selectedChapterId = nextChapterId
          changed = true
        }
      }
      if (changed) await writeWorkMeta(workId, work)
      return {
        work,
        chapters: chaptersData.chapters.map(publicChapter),
        volumes: chaptersData.volumes,
        trash: chaptersData.trash.map(trashEntrySummary).filter(Boolean),
      }
    })
  }

  async function createWork(input = {}) {
    const title = requiredText(input.title, '书名', 120)
    const author = cleanText(input.author, '作者', 80)
    const storyRequirements = cleanText(input.storyRequirements, '故事要求', 20000)
    const notes = cleanText(input.notes, '作品资料', 50000)
    const synopsis = cleanText(input.synopsis, '简介', 10000)
    const firstChapterTitle = cleanText(input.firstChapterTitle || input.chapterTitle, '首章标题', 120) || '第1章'
    const goal = cleanText(input.goal || input.firstChapterGoal, '首章目标', 4000)
    const now = nowIso()
    const id = `w_${Date.now().toString(36)}_${randomShortId(3)}`
    const chapter = {
      id: 'ch_001',
      order: 1,
      title: firstChapterTitle,
      goal,
      createdAt: now,
      updatedAt: now,
      versions: [],
      selectedVersionId: null,
    }
    const work = {
      schemaVersion: 1,
      id,
      title,
      author,
      kind: 'original',
      synopsis,
      storyRequirements,
      notes,
      createdAt: now,
      updatedAt: now,
      source: null,
      chapterCount: 1,
      selectedChapterId: chapter.id,
      lastJobId: null,
    }
    await ensureDir(join(workDir(id), 'versions', 'ch_001'))
    await ensureDir(jobsDir(id))
    await writeChapters(id, { version: 1, chapters: [chapter], volumes: [] })
    await writeWorkMeta(id, work)
    return { work, chapters: [chapter] }
  }

  async function updateWork(workId, patch = {}) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      const allowed = ['title', 'author', 'synopsis', 'storyRequirements', 'notes']
      let changed = false
      for (const key of allowed) {
        if (!Object.prototype.hasOwnProperty.call(patch || {}, key)) continue
        const max = key === 'title' ? 120 : key === 'author' ? 80 : key === 'synopsis' ? 10000 : key === 'storyRequirements' ? 20000 : 50000
        const value = key === 'title' ? requiredText(patch[key], '书名', max) : cleanText(patch[key], '作品资料', max)
        work[key] = value
        changed = true
      }
      if (!changed) throw new WorkshopError('no-changes', '没有提供要更新的作品资料字段。')
      work.updatedAt = nowIso()
      await writeWorkMeta(workId, work)
      const chaptersData = await readChapters(workId)
      return { work, chapters: chaptersData.chapters.map(publicChapter) }
    })
  }

  async function setWorkGroup(workId, group) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      const next = cleanText(group, '作品分组', 40)
      if (next) work.group = next
      else delete work.group
      await writeWorkMeta(workId, work)
      return { work: summaryOf(work), group: next }
    })
  }

  async function saveWorkCover(workId, input = {}) {
    return locks.run(checkWorkId(workId), async () => {
      const parsed = parseCoverUpload(input)
      const work = await readWorkMeta(workId)
      const oldFile = work.cover?.file
      const relative = `cover/cover-${Date.now().toString(36)}-${randomShortId(2)}.${parsed.ext}`
      await ensureDir(join(workDir(workId), 'cover'))
      await writeFile(join(workDir(workId), relative), parsed.buffer, { flag: 'wx' })
      const now = nowIso()
      work.cover = { file: relative, mime: parsed.mime, bytes: parsed.buffer.length, updatedAt: now }
      await writeWorkMeta(workId, work)
      if (oldFile && oldFile !== relative && safeCoverRelative(oldFile)) {
        await rm(join(workDir(workId), oldFile), { force: true }).catch(() => {})
      }
      return { cover: work.cover }
    })
  }

  async function removeWorkCover(workId) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      const oldFile = work.cover?.file
      if (Object.prototype.hasOwnProperty.call(work, 'cover')) delete work.cover
      await writeWorkMeta(workId, work)
      if (oldFile && safeCoverRelative(oldFile)) {
        await rm(join(workDir(workId), oldFile), { force: true }).catch(() => {})
      }
      return { removed: true }
    })
  }

  async function getWorkCover(workId) {
    const work = await readWorkMeta(workId)
    const cover = work.cover
    if (!cover || !safeCoverRelative(cover.file) || !COVER_MIMES[cover.mime]) return null
    let buffer
    try { buffer = await readFile(join(workDir(workId), cover.file)) } catch { return null }
    return {
      dataUrl: `data:${cover.mime};base64,${buffer.toString('base64')}`,
      mime: cover.mime,
      bytes: buffer.length,
      updatedAt: cover.updatedAt || '',
    }
  }

  async function trashWork(workId, options = {}) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      if (work.trashedAt) throw new WorkshopError('work-already-trashed', '这部作品已经在回收站中。')
      work.trashedAt = nowIso()
      const retention = options && typeof options === 'object'
        ? (options.trashRetention || options.retention || null)
        : null
      if (retention && typeof retention === 'object' && !Array.isArray(retention)) {
        work.trashRetention = cloneRecord(retention)
      }
      await writeWorkMeta(workId, work)
      return {
        work: summaryOf(work),
        trashedAt: work.trashedAt,
        ...(work.trashRetention ? { trashRetention: cloneRecord(work.trashRetention) } : {}),
      }
    })
  }

  async function restoreWork(workId) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      if (!work.trashedAt) throw new WorkshopError('work-not-trashed', '这部作品不在回收站中。')
      delete work.trashedAt
      delete work.trashRetention
      await writeWorkMeta(workId, work)
      return { work: summaryOf(work) }
    })
  }

  async function getTrashOverview() {
    const all = await listWorks({ includeTrashed: true })
    const trashedWorks = []
    const entryGroups = []
    const entries = []
    const warnings = []
    let totalEntries = 0
    for (const work of all) {
      let workEntries = []
      try {
        const opened = await getWork(work.id)
        workEntries = opened.trash.map(entry => ({
          ...entry,
          workId: work.id,
          workTitle: work.title || '',
          workAuthor: work.author || '',
          workKind: work.kind || '',
          workTrashed: Boolean(work.trashedAt),
        }))
      } catch (error) {
        warnings.push({ workId: work.id, workTitle: work.title || '', message: error instanceof Error ? error.message : String(error) })
      }
      if (work.trashedAt) {
        const volumesTrashCount = workEntries.filter(entry => entry.kind === 'volume').length
        const chaptersTrashCount = workEntries.filter(entry => entry.kind === 'chapter').length
        trashedWorks.push({
          ...work,
          deletedAt: work.trashedAt,
          chapterTrashCount: workEntries.length,
          volumesTrashCount,
          chaptersTrashCount,
        })
      }
      if (workEntries.length > 0) {
        entryGroups.push({
          workId: work.id,
          title: work.title,
          author: work.author || '',
          kind: work.kind,
          workTrashed: Boolean(work.trashedAt),
          entries: workEntries,
        })
        entries.push(...workEntries)
        totalEntries += workEntries.length
      }
    }
    trashedWorks.sort((left, right) => String(right.trashedAt || '').localeCompare(String(left.trashedAt || '')))
    entries.sort((left, right) => String(right.deletedAt || '').localeCompare(String(left.deletedAt || '')))
    const volumeCount = entries.filter(entry => entry.kind === 'volume').length
    const chapterCount = entries.filter(entry => entry.kind === 'chapter').length
    return {
      trashedWorks,
      entryGroups,
      entries,
      totalWorks: trashedWorks.length,
      totalEntries,
      counts: {
        works: trashedWorks.length,
        volumes: volumeCount,
        chapters: chapterCount,
        entries: totalEntries,
        total: trashedWorks.length + totalEntries,
      },
      warnings,
    }
  }

  function clearWorkCaches(workId) {
    const dir = workDir(workId)
    for (const file of [...jsonCache.keys()]) {
      if (file === dir || file.startsWith(`${dir}/`) || file.startsWith(`${dir}\\`)) jsonCache.delete(file)
    }
    searchCache.delete(workId)
    const prefix = `["${workId}"`
    for (const key of [...wordCounts.keys()]) {
      if (String(key).startsWith(prefix)) wordCounts.delete(key)
    }
  }

  async function removeUnusedChapterVersionDirs(workId, chaptersData, candidateIds = []) {
    const referenced = new Set()
    for (const chapter of chaptersData.chapters || []) {
      if (chapter && typeof chapter.id === 'string') referenced.add(chapter.id)
    }
    for (const entry of chaptersData.trash || []) {
      if (!entry || typeof entry !== 'object') continue
      if (entry.kind === 'chapter' && entry.chapter && typeof entry.chapter.id === 'string') referenced.add(entry.chapter.id)
      if (entry.kind === 'volume' && entry.chapterAction !== 'keep' && Array.isArray(entry.chapters)) {
        for (const chapter of entry.chapters) {
          if (chapter && typeof chapter.id === 'string') referenced.add(chapter.id)
        }
      }
    }
    const removed = []
    for (const rawId of candidateIds) {
      if (typeof rawId !== 'string' || !CHAPTER_ID_RE.test(rawId)) continue
      if (referenced.has(rawId)) continue
      await rm(join(workDir(workId), 'versions', rawId), { recursive: true, force: true })
      removed.push(rawId)
    }
    return removed
  }

  function entryChapterIds(entry) {
    if (!entry || typeof entry !== 'object') return []
    if (entry.kind === 'volume') {
      if (entry.chapterAction === 'keep') return []
      return (Array.isArray(entry.chapters) ? entry.chapters : [])
        .map(chapter => chapter && chapter.id)
        .filter(id => typeof id === 'string' && id)
    }
    if (entry.kind === 'chapter' && entry.chapter && typeof entry.chapter.id === 'string') return [entry.chapter.id]
    return []
  }

  async function purgeTrashEntry(workId, trashId) {
    return locks.run(checkWorkId(workId), async () => {
      const key = typeof trashId === 'string' ? trashId.trim() : ''
      if (!key) throw new WorkshopError('invalid-input', '缺少回收站条目 ID。')
      const work = await readWorkMeta(workId)
      const chaptersData = normalizeChaptersData(await readChapters(workId))
      const index = chaptersData.trash.findIndex(entry => entry.trashId === key)
      if (index < 0) throw new WorkshopError('trash-not-found', `找不到回收站条目：${trashId}`)
      const [entry] = chaptersData.trash.splice(index, 1)
      await writeChapters(workId, chaptersData)
      const removedVersionIds = await removeUnusedChapterVersionDirs(workId, chaptersData, entryChapterIds(entry))
      return {
        workId,
        workTitle: work.title || '',
        removed: {
          trashId: key,
          kind: entry?.kind === 'volume' ? 'volume' : 'chapter',
          title: trashEntrySummary(entry)?.title || '',
          removedVersionIds,
        },
        trash: chaptersData.trash.map(trashEntrySummary).filter(Boolean),
      }
    })
  }

  async function purgeTrashEntries(workId, trashIds = []) {
    return locks.run(checkWorkId(workId), async () => {
      if (!Array.isArray(trashIds)) throw new WorkshopError('invalid-input', '回收站条目列表必须是数组。')
      const keys = new Set(trashIds.filter(id => typeof id === 'string' && id.trim()).map(id => id.trim()))
      if (keys.size === 0) return { workId, removed: [], removedVersionIds: [], trash: [] }
      const work = await readWorkMeta(workId)
      const chaptersData = normalizeChaptersData(await readChapters(workId))
      const removed = []
      const candidateChapterIds = []
      chaptersData.trash = chaptersData.trash.filter(entry => {
        if (!entry || !keys.has(entry.trashId)) return true
        const summary = trashEntrySummary(entry)
        removed.push(summary || { trashId: entry.trashId, kind: entry.kind === 'volume' ? 'volume' : 'chapter', title: '' })
        candidateChapterIds.push(...entryChapterIds(entry))
        return false
      })
      if (removed.length > 0) await writeChapters(workId, chaptersData)
      const removedVersionIds = await removeUnusedChapterVersionDirs(workId, chaptersData, candidateChapterIds)
      return {
        workId,
        workTitle: work.title || '',
        removed,
        removedVersionIds,
        trash: chaptersData.trash.map(trashEntrySummary).filter(Boolean),
      }
    })
  }

  async function purgeAllTrashEntries(workId) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      const chaptersData = normalizeChaptersData(await readChapters(workId))
      const removedEntries = chaptersData.trash.slice()
      if (removedEntries.length === 0) return { workId, workTitle: work.title || '', removed: [], removedVersionIds: [] }
      const candidateChapterIds = removedEntries.flatMap(entry => entryChapterIds(entry))
      chaptersData.trash = []
      await writeChapters(workId, chaptersData)
      const removedVersionIds = await removeUnusedChapterVersionDirs(workId, chaptersData, candidateChapterIds)
      return {
        workId,
        workTitle: work.title || '',
        removed: removedEntries.map(entry => trashEntrySummary(entry)).filter(Boolean),
        removedVersionIds,
      }
    })
  }

  async function purgeWork(workId) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      if (!work.trashedAt) throw new WorkshopError('work-not-trashed', '只有回收站中的作品才能永久删除。')
      const dir = workDir(workId)
      await rm(dir, { recursive: true, force: true })
      clearWorkCaches(workId)
      return { workId, title: work.title || '', trashedAt: work.trashedAt, removed: true }
    })
  }

  async function emptyTrash() {
    const all = await listWorks({ includeTrashed: true })
    const removedWorks = []
    const removedEntries = []
    const warnings = []
    for (const work of all) {
      if (work.trashedAt) {
        try {
          let entryCount = 0
          try { entryCount = (await getWork(work.id)).trash.length } catch {}
          const result = await purgeWork(work.id)
          removedWorks.push({ ...result, entryCount })
        } catch (error) {
          warnings.push({ workId: work.id, workTitle: work.title || '', message: error instanceof Error ? error.message : String(error) })
        }
        continue
      }
      try {
        const result = await purgeAllTrashEntries(work.id)
        removedEntries.push(...result.removed)
      } catch (error) {
        warnings.push({ workId: work.id, workTitle: work.title || '', message: error instanceof Error ? error.message : String(error) })
      }
    }
    return {
      removedWorks,
      removedEntries,
      works: removedWorks.length,
      entries: removedEntries.length,
      volumes: removedEntries.filter(entry => entry.kind === 'volume').length,
      chapters: removedEntries.filter(entry => entry.kind === 'chapter').length,
      warnings,
    }
  }

  async function addChapter(workId, input = {}) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      const chaptersData = normalizeChaptersData(await readChapters(workId))
      const maxNumber = maxChapterNumber(chaptersData)
      const next = maxNumber + 1
      const beforeChapterId = typeof input.beforeChapterId === 'string' && input.beforeChapterId.trim() ? input.beforeChapterId.trim() : ''
      const afterChapterId = typeof input.afterChapterId === 'string' && input.afterChapterId.trim() ? input.afterChapterId.trim() : ''
      if (beforeChapterId && afterChapterId) throw new WorkshopError('invalid-input', '只能指定前插或后插一个位置。')
      const anchorId = beforeChapterId || afterChapterId
      let anchor = null
      if (anchorId) {
        anchor = chaptersData.chapters.find(item => item.id === anchorId)
        if (!anchor) throw new WorkshopError('chapter-not-found', `找不到章节：${anchorId}`)
      }
      const title = cleanText(input.title, '章节标题', 120) || `第${next}章`
      const goal = cleanText(input.goal, '章节目标', 4000)
      let volume = null
      if (anchor) {
        volume = anchor.volumeId ? chaptersData.volumes.find(item => item.id === anchor.volumeId) || null : null
      } else if (input.volumeId !== undefined && input.volumeId !== null && input.volumeId !== '') {
        if (typeof input.volumeId !== 'string') throw new WorkshopError('invalid-volume-id', '卷 ID 必须是字符串。')
        volume = chaptersData.volumes.find(item => item.id === input.volumeId.trim())
        if (!volume) throw new WorkshopError('volume-not-found', `找不到卷：${input.volumeId}`)
      }
      const now = nowIso()
      const chapter = {
        id: `ch_${pad3(next)}`,
        order: next,
        title,
        goal,
        volumeId: volume ? volume.id : null,
        volume: volume ? { id: volume.id, order: volume.order, title: volume.title } : null,
        createdAt: now,
        updatedAt: now,
        versions: [],
        selectedVersionId: null,
      }
      if (anchor) {
        const anchorIndex = chaptersData.chapters.findIndex(item => item.id === anchor.id)
        chaptersData.chapters.splice(beforeChapterId ? anchorIndex : anchorIndex + 1, 0, chapter)
      } else if (volume) {
        let insertAt = -1
        for (let index = chaptersData.chapters.length - 1; index >= 0; index -= 1) {
          if (chaptersData.chapters[index].volumeId === volume.id) { insertAt = index + 1; break }
        }
        if (insertAt < 0) {
          const volumeIndex = chaptersData.volumes.findIndex(item => item.id === volume.id)
          const laterIds = new Set(chaptersData.volumes.slice(volumeIndex + 1).map(item => item.id))
          const firstLater = chaptersData.chapters.findIndex(item => !item.volumeId || laterIds.has(item.volumeId))
          insertAt = firstLater >= 0 ? firstLater : chaptersData.chapters.length
        }
        chaptersData.chapters.splice(insertAt, 0, chapter)
      } else {
        chaptersData.chapters.push(chapter)
      }
      chaptersData.chapters.forEach((item, index) => { item.order = index + 1 })
      rebuildDirectoryOrder(chaptersData)
      work.chapterCount = chaptersData.chapters.length
      work.selectedChapterId = chapter.id
      work.updatedAt = now
      await writeChapters(workId, chaptersData)
      await writeWorkMeta(workId, work)
      return {
        chapter: publicChapter(chapter),
        work,
        chapters: chaptersData.chapters.map(publicChapter),
        volumes: chaptersData.volumes,
        trash: chaptersData.trash.map(trashEntrySummary).filter(Boolean),
      }
    })
  }

  async function addVolume(workId, input = {}) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      const chaptersData = normalizeChaptersData(await readChapters(workId))
      const maxOrder = chaptersData.volumes.reduce((max, volume) => Math.max(max, Number(volume.order) || 0), 0)
      const order = maxOrder + 1
      let id = `vol_${pad3(order)}`
      let suffix = 2
      while (chaptersData.volumes.some(volume => volume.id === id)) {
        id = `vol_${pad3(order)}_${suffix}`
        suffix += 1
      }
      const now = nowIso()
      const title = cleanText(input.title, '卷名', 120) || `第${order}卷`
      const volume = {
        id,
        order,
        title,
        outlineId: null,
        createdAt: now,
        updatedAt: now,
      }
      chaptersData.volumes.push(volume)
      chaptersData.volumes.sort((left, right) => (left.order - right.order) || String(left.id).localeCompare(String(right.id)))
      work.updatedAt = now
      await writeChapters(workId, chaptersData)
      await writeWorkMeta(workId, work)
      return {
        volume,
        work,
        chapters: chaptersData.chapters.map(publicChapter),
        volumes: chaptersData.volumes,
      }
    })
  }

  async function updateVolume(workId, volumeId, patch = {}) {
    return locks.run(checkWorkId(workId), async () => {
      if (typeof volumeId !== 'string' || !volumeId.trim()) throw new WorkshopError('invalid-volume-id', '缺少卷 ID。')
      const work = await readWorkMeta(workId)
      const chaptersData = normalizeChaptersData(await readChapters(workId))
      const volume = chaptersData.volumes.find(item => item.id === volumeId.trim())
      if (!volume) throw new WorkshopError('volume-not-found', `找不到卷：${volumeId}`)
      const now = nowIso()
      if (patch.title !== undefined) {
        const title = cleanText(patch.title, '卷名', 120)
        if (!title) throw new WorkshopError('invalid-input', '卷名不能为空。')
        volume.title = title
        for (const chapter of chaptersData.chapters) {
          if (chapter.volumeId === volume.id && chapter.volume) {
            chapter.volume = { ...chapter.volume, id: volume.id, order: volume.order, title }
          }
        }
      }
      if (patch.outlineId !== undefined) {
        if (patch.outlineId === null || patch.outlineId === '') {
          delete volume.outlineId
        } else if (typeof patch.outlineId === 'string') {
          const outlineId = patch.outlineId.trim().slice(0, 120)
          if (outlineId) volume.outlineId = outlineId
          else delete volume.outlineId
        } else {
          throw new WorkshopError('invalid-input', '卷纲关联 ID 必须是字符串或空。')
        }
      }
      volume.updatedAt = now
      work.updatedAt = now
      await writeChapters(workId, chaptersData)
      await writeWorkMeta(workId, work)
      return {
        volume,
        work,
        chapters: chaptersData.chapters.map(publicChapter),
        volumes: chaptersData.volumes,
      }
    })
  }

  async function moveChapter(workId, chapterId, target = {}) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      const chaptersData = normalizeChaptersData(await readChapters(workId))
      const chapter = findChapter(chaptersData, chapterId)
      const beforeChapterId = typeof target.beforeChapterId === 'string' && target.beforeChapterId.trim() ? target.beforeChapterId.trim() : ''
      const afterChapterId = typeof target.afterChapterId === 'string' && target.afterChapterId.trim() ? target.afterChapterId.trim() : ''
      if (beforeChapterId && afterChapterId) throw new WorkshopError('invalid-input', '只能指定移动到目标章之前或之后。')
      const anchorId = beforeChapterId || afterChapterId
      let anchor = null
      if (anchorId) {
        anchor = findChapter(chaptersData, anchorId)
        if (anchor.id === chapter.id) throw new WorkshopError('invalid-input', '不能把章节移动到它自己之前或之后。')
      }
      let targetVolumeId = chapter.volumeId || null
      if (anchor) {
        targetVolumeId = anchor.volumeId || null
      } else if (Object.prototype.hasOwnProperty.call(target || {}, 'volumeId')) {
        const raw = target.volumeId
        if (raw === null || raw === undefined || raw === '') targetVolumeId = null
        else {
          if (typeof raw !== 'string') throw new WorkshopError('invalid-volume-id', '卷 ID 必须是字符串。')
          const volume = chaptersData.volumes.find(item => item.id === raw.trim())
          if (!volume) throw new WorkshopError('volume-not-found', `找不到卷：${raw}`)
          targetVolumeId = volume.id
        }
      }
      const groups = new Map(chaptersData.volumes.map(volume => [volume.id, []]))
      const unassigned = []
      for (const item of chaptersData.chapters) {
        if (item.id === chapter.id) continue
        if (item.volumeId && groups.has(item.volumeId)) groups.get(item.volumeId).push(item)
        else unassigned.push(item)
      }
      const targetGroup = targetVolumeId ? groups.get(targetVolumeId) : unassigned
      if (!targetGroup) throw new WorkshopError('volume-not-found', `找不到卷：${targetVolumeId}`)
      if (anchor) {
        const anchorIndex = targetGroup.findIndex(item => item.id === anchor.id)
        if (anchorIndex < 0) throw new WorkshopError('chapter-not-found', `找不到章节：${anchor.id}`)
        targetGroup.splice(afterChapterId ? anchorIndex + 1 : anchorIndex, 0, chapter)
      } else {
        targetGroup.push(chapter)
      }
      chapter.volumeId = targetVolumeId
      const ordered = []
      for (const volume of chaptersData.volumes) ordered.push(...groups.get(volume.id))
      ordered.push(...unassigned)
      ordered.forEach((item, index) => { item.order = index + 1 })
      chaptersData.chapters = ordered
      rebuildDirectoryOrder(chaptersData)
      const now = nowIso()
      chapter.updatedAt = now
      work.updatedAt = now
      await writeChapters(workId, chaptersData)
      await writeWorkMeta(workId, work)
      return {
        work,
        chapter: publicChapter(chapter),
        chapters: chaptersData.chapters.map(publicChapter),
        volumes: chaptersData.volumes,
        trash: chaptersData.trash.map(trashEntrySummary).filter(Boolean),
      }
    })
  }

  async function moveVolume(workId, volumeId, target = {}) {
    return locks.run(checkWorkId(workId), async () => {
      if (typeof volumeId !== 'string' || !volumeId.trim()) throw new WorkshopError('invalid-volume-id', '缺少卷 ID。')
      const work = await readWorkMeta(workId)
      const chaptersData = normalizeChaptersData(await readChapters(workId))
      const current = chaptersData.volumes.find(item => item.id === volumeId.trim())
      if (!current) throw new WorkshopError('volume-not-found', `找不到卷：${volumeId}`)
      const beforeVolumeId = typeof target.beforeVolumeId === 'string' && target.beforeVolumeId.trim() ? target.beforeVolumeId.trim() : ''
      const afterVolumeId = typeof target.afterVolumeId === 'string' && target.afterVolumeId.trim() ? target.afterVolumeId.trim() : ''
      if (beforeVolumeId && afterVolumeId) throw new WorkshopError('invalid-input', '只能指定移动到目标卷之前或之后。')
      const anchorId = beforeVolumeId || afterVolumeId
      let volumes = chaptersData.volumes.slice()
      const currentIndex = volumes.findIndex(item => item.id === current.id)
      if (anchorId) {
        if (anchorId === current.id) throw new WorkshopError('invalid-input', '不能把卷移动到它自己之前或之后。')
        const remaining = volumes.filter(item => item.id !== current.id)
        const anchorIndex = remaining.findIndex(item => item.id === anchorId)
        if (anchorIndex < 0) throw new WorkshopError('volume-not-found', `找不到卷：${anchorId}`)
        remaining.splice(afterVolumeId ? anchorIndex + 1 : anchorIndex, 0, current)
        volumes = remaining
      } else if (target.direction === 'up' || target.direction === 'down') {
        const delta = target.direction === 'up' ? -1 : 1
        const nextIndex = Math.min(volumes.length - 1, Math.max(0, currentIndex + delta))
        if (nextIndex !== currentIndex) {
          const [moved] = volumes.splice(currentIndex, 1)
          volumes.splice(nextIndex, 0, moved)
        }
      } else {
        throw new WorkshopError('invalid-input', '移动卷需要 direction 或 beforeVolumeId/afterVolumeId。')
      }
      volumes.forEach((volume, index) => { volume.order = index + 1 })
      chaptersData.volumes = volumes
      const groups = new Map(volumes.map(volume => [volume.id, []]))
      const unassigned = []
      for (const chapter of chaptersData.chapters) {
        if (chapter.volumeId && groups.has(chapter.volumeId)) groups.get(chapter.volumeId).push(chapter)
        else unassigned.push(chapter)
      }
      const ordered = []
      for (const volume of volumes) ordered.push(...groups.get(volume.id))
      ordered.push(...unassigned)
      ordered.forEach((chapter, index) => { chapter.order = index + 1 })
      chaptersData.chapters = ordered
      rebuildDirectoryOrder(chaptersData)
      const now = nowIso()
      current.updatedAt = now
      work.updatedAt = now
      await writeChapters(workId, chaptersData)
      await writeWorkMeta(workId, work)
      return {
        work,
        chapters: chaptersData.chapters.map(publicChapter),
        volumes: chaptersData.volumes,
        trash: chaptersData.trash.map(trashEntrySummary).filter(Boolean),
      }
    })
  }

  async function trashChapter(workId, chapterId) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      const chaptersData = normalizeChaptersData(await readChapters(workId))
      const chapter = findChapter(chaptersData, chapterId)
      const oldIndex = chaptersData.chapters.findIndex(item => item.id === chapter.id)
      const groupIndex = chaptersData.chapters
        .filter(item => (item.volumeId || null) === (chapter.volumeId || null))
        .findIndex(item => item.id === chapter.id)
      const now = nowIso()
      const entry = {
        trashId: `tr_${Date.now().toString(36)}_${randomShortId(3)}`,
        kind: 'chapter',
        deletedAt: now,
        title: chapter.title,
        order: chapter.order || oldIndex + 1,
        groupIndex: Math.max(0, groupIndex),
        volumeId: chapter.volumeId || null,
        chapter: cloneRecord(chapter),
      }
      chaptersData.chapters = chaptersData.chapters.filter(item => item.id !== chapter.id)
      chaptersData.trash.push(entry)
      rebuildDirectoryOrder(chaptersData)
      if (work.selectedChapterId === chapter.id) {
        const fallback = chaptersData.chapters[oldIndex] || chaptersData.chapters[oldIndex - 1] || chaptersData.chapters[0]
        work.selectedChapterId = fallback?.id || ''
      }
      work.chapterCount = chaptersData.chapters.length
      work.updatedAt = now
      await writeChapters(workId, chaptersData)
      await writeWorkMeta(workId, work)
      return {
        work,
        trashed: trashEntrySummary(entry),
        chapters: chaptersData.chapters.map(publicChapter),
        volumes: chaptersData.volumes,
        trash: chaptersData.trash.map(trashEntrySummary).filter(Boolean),
      }
    })
  }

  async function trashVolume(workId, volumeId, options = {}) {
    return locks.run(checkWorkId(workId), async () => {
      if (typeof volumeId !== 'string' || !volumeId.trim()) throw new WorkshopError('invalid-volume-id', '缺少卷 ID。')
      const work = await readWorkMeta(workId)
      const chaptersData = normalizeChaptersData(await readChapters(workId))
      const volume = chaptersData.volumes.find(item => item.id === volumeId.trim())
      if (!volume) throw new WorkshopError('volume-not-found', `找不到卷：${volumeId}`)
      const chapterAction = options.chapterAction === 'keep' ? 'keep' : 'trash'
      const affected = chaptersData.chapters.filter(chapter => chapter.volumeId === volume.id)
      const volumeIndex = chaptersData.volumes.findIndex(item => item.id === volume.id)
      const now = nowIso()
      const entry = {
        trashId: `tr_${Date.now().toString(36)}_${randomShortId(3)}`,
        kind: 'volume',
        deletedAt: now,
        title: volume.title,
        volumeIndex: Math.max(0, volumeIndex),
        volume: cloneRecord(volume),
        chapterAction,
        chapterCount: affected.length,
        chapters: chapterAction === 'trash' ? cloneRecord(affected) : [],
        ...(chapterAction === 'keep' ? { movedChapterIds: affected.map(chapter => chapter.id) } : {}),
      }
      if (chapterAction === 'keep') {
        for (const chapter of affected) {
          chapter.volumeId = null
          chapter.volume = null
        }
      } else {
        const removedIds = new Set(affected.map(chapter => chapter.id))
        chaptersData.chapters = chaptersData.chapters.filter(chapter => !removedIds.has(chapter.id))
      }
      chaptersData.volumes = chaptersData.volumes.filter(item => item.id !== volume.id)
      chaptersData.trash.push(entry)
      rebuildDirectoryOrder(chaptersData, { renumberVolumes: true })
      if (chapterAction === 'trash' && affected.some(chapter => chapter.id === work.selectedChapterId)) {
        work.selectedChapterId = chaptersData.chapters[0]?.id || ''
      }
      work.chapterCount = chaptersData.chapters.length
      work.updatedAt = now
      await writeChapters(workId, chaptersData)
      await writeWorkMeta(workId, work)
      return {
        work,
        trashed: trashEntrySummary(entry),
        chapters: chaptersData.chapters.map(publicChapter),
        volumes: chaptersData.volumes,
        trash: chaptersData.trash.map(trashEntrySummary).filter(Boolean),
      }
    })
  }

  async function restoreTrash(workId, trashId) {
    return locks.run(checkWorkId(workId), async () => {
      if (typeof trashId !== 'string' || !trashId.trim()) throw new WorkshopError('invalid-input', '缺少回收站条目 ID。')
      const work = await readWorkMeta(workId)
      const chaptersData = normalizeChaptersData(await readChapters(workId))
      const index = chaptersData.trash.findIndex(entry => entry.trashId === trashId.trim())
      if (index < 0) throw new WorkshopError('trash-not-found', `找不到回收站条目：${trashId}`)
      const entry = chaptersData.trash[index]
      const now = nowIso()
      let restored
      if (entry.kind === 'volume') {
        if (!entry.volume || typeof entry.volume.id !== 'string') throw new WorkshopError('trash-entry-invalid', '回收站里的卷记录损坏，无法恢复。')
        if (chaptersData.volumes.some(volume => volume.id === entry.volume.id)) {
          throw new WorkshopError('volume-id-conflict', `卷 ID ${entry.volume.id} 已存在，无法恢复同一卷。`)
        }
        const volume = cloneRecord(entry.volume)
        const volumes = chaptersData.volumes.slice()
        const insertVolumeAt = Math.min(Math.max(Number(entry.volumeIndex) || 0, 0), volumes.length)
        volume.order = insertVolumeAt + 1
        volumes.splice(insertVolumeAt, 0, volume)
        volumes.forEach((item, index) => { item.order = index + 1 })
        chaptersData.volumes = volumes
        const restoredChapters = []
        if (entry.chapterAction !== 'keep') {
          for (const raw of Array.isArray(entry.chapters) ? entry.chapters : []) {
            if (!raw || typeof raw.id !== 'string') continue
            if (chaptersData.chapters.some(chapter => chapter.id === raw.id)) {
              throw new WorkshopError('chapter-id-conflict', `章节 ID ${raw.id} 已存在，无法恢复同一章。`)
            }
            const chapter = cloneRecord(raw)
            chapter.volumeId = volume.id
            chapter.volume = { id: volume.id, order: volume.order, title: volume.title }
            chapter.order = Number(chapter.order) || (chaptersData.chapters.length + 1)
            chaptersData.chapters.push(chapter)
            restoredChapters.push(chapter)
          }
        }
        chaptersData.trash.splice(index, 1)
        rebuildDirectoryOrder(chaptersData, { renumberVolumes: true })
        if (!work.selectedChapterId || !chaptersData.chapters.some(chapter => chapter.id === work.selectedChapterId)) {
          work.selectedChapterId = restoredChapters[0]?.id || chaptersData.chapters[0]?.id || ''
        }
        restored = { kind: 'volume', volumeId: volume.id, title: volume.title, chapterIds: restoredChapters.map(chapter => chapter.id), chapterAction: entry.chapterAction === 'keep' ? 'keep' : 'trash' }
      } else if (entry.kind === 'chapter') {
        if (!entry.chapter || typeof entry.chapter.id !== 'string') throw new WorkshopError('trash-entry-invalid', '回收站里的章节记录损坏，无法恢复。')
        if (chaptersData.chapters.some(chapter => chapter.id === entry.chapter.id)) {
          throw new WorkshopError('chapter-id-conflict', `章节 ID ${entry.chapter.id} 已存在，无法恢复同一章。`)
        }
        const chapter = cloneRecord(entry.chapter)
        const targetVolume = chaptersData.volumes.find(volume => volume.id === (entry.volumeId || chapter.volumeId)) || null
        if (targetVolume) {
          chapter.volumeId = targetVolume.id
          chapter.volume = { id: targetVolume.id, order: targetVolume.order, title: targetVolume.title }
        } else {
          chapter.volumeId = null
          chapter.volume = null
        }
        const groups = new Map(chaptersData.volumes.map(volume => [volume.id, []]))
        const unassigned = []
        for (const item of chaptersData.chapters) {
          if (item.volumeId && groups.has(item.volumeId)) groups.get(item.volumeId).push(item)
          else unassigned.push(item)
        }
        const targetGroup = chapter.volumeId ? groups.get(chapter.volumeId) : unassigned
        const insertAt = Math.min(Math.max(Number(entry.groupIndex) || 0, 0), targetGroup.length)
        targetGroup.splice(insertAt, 0, chapter)
        const ordered = []
        for (const volume of chaptersData.volumes) ordered.push(...groups.get(volume.id))
        ordered.push(...unassigned)
        ordered.forEach((item, index) => { item.order = index + 1 })
        chaptersData.chapters = ordered
        chaptersData.trash.splice(index, 1)
        rebuildDirectoryOrder(chaptersData)
        if (!work.selectedChapterId || !chaptersData.chapters.some(item => item.id === work.selectedChapterId)) {
          work.selectedChapterId = chapter.id
        }
        restored = { kind: 'chapter', chapterId: chapter.id, title: chapter.title }
      } else {
        throw new WorkshopError('trash-entry-invalid', '回收站条目类型无效，无法恢复。')
      }
      work.chapterCount = chaptersData.chapters.length
      work.updatedAt = now
      await writeChapters(workId, chaptersData)
      await writeWorkMeta(workId, work)
      return {
        work,
        restored,
        chapters: chaptersData.chapters.map(publicChapter),
        volumes: chaptersData.volumes,
        trash: chaptersData.trash.map(trashEntrySummary).filter(Boolean),
      }
    })
  }

  async function renameChapter(workId, chapterId, title) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      const chaptersData = normalizeChaptersData(await readChapters(workId))
      const chapter = findChapter(chaptersData, chapterId)
      const nextTitle = cleanText(title, '章节标题', 120)
      if (!nextTitle) throw new WorkshopError('invalid-input', '章节标题不能为空。')
      const now = nowIso()
      chapter.title = nextTitle
      chapter.updatedAt = now
      work.updatedAt = now
      await writeChapters(workId, chaptersData)
      await writeWorkMeta(workId, work)
      return {
        chapter: publicChapter(chapter),
        work,
        chapters: chaptersData.chapters.map(publicChapter),
        volumes: chaptersData.volumes,
      }
    })
  }

  /**
   * Merge internal, non-user-editable metadata (for example a legacy import
   * report) into work.json without touching the author-facing fields.
   */
  async function mergeWorkMeta(workId, patch = {}) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      const next = { ...work, ...(patch && typeof patch === 'object' ? patch : {}), updatedAt: nowIso() }
      next.id = work.id
      await writeWorkMeta(workId, next)
      return next
    })
  }

  async function saveChapterGoal(workId, chapterId, goal) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      const chaptersData = normalizeChaptersData(await readChapters(workId))
      const chapter = findChapter(chaptersData, chapterId)
      const value = cleanText(goal, '章节目标', 4000)
      chapter.goal = value
      chapter.updatedAt = nowIso()
      work.updatedAt = nowIso()
      await writeChapters(workId, chaptersData)
      await writeWorkMeta(workId, work)
      return { chapter: publicChapter(chapter), work }
    })
  }

  async function nextVersionNumber(chapter) {
    let max = 0
    for (const version of chapter.versions || []) {
      const n = Number(String(version.id || '').replace(/^v/, ''))
      if (Number.isFinite(n)) max = Math.max(max, n)
    }
    return max + 1
  }

  function selectionKeyOf(chapter) {
    if (chapter?.selectedVersionId) return `version:${chapter.selectedVersionId}`
    if (chapter?.original) return 'original'
    return 'empty'
  }

  /**
   * Save a new immutable chapter version. By default it also becomes the
   * selected draft; `select: false` keeps the current selection, and
   * `expectedSelectionKey` only selects when the current draft still matches
   * the expected selection key (`version:v0001`, `original`, or `empty`).
   * Versions are never overwritten; text is written before the index changes.
   */
  async function saveVersion(workId, chapterId, rawText, meta = {}) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      const chaptersData = normalizeChaptersData(await readChapters(workId))
      const chapter = findChapter(chaptersData, chapterId)
      const text = normalizeText(rawText)
      if (!text.trim()) throw new WorkshopError('empty-version', '正文为空，不能保存版本。')
      if (text.length > 2_000_000) throw new WorkshopError('version-too-large', '单个版本超过 2,000,000 字符，无法保存。')
      const previousSelected = chapter.selectedVersionId
        ? (chapter.versions || []).find(version => version.id === chapter.selectedVersionId)
        : null
      const previousWords = chapter.selectedVersionId
        ? (Number.isInteger(previousSelected?.wordCount) ? previousSelected.wordCount : null)
        : chapter.original
          ? (Number.isInteger(chapter.originalWordCount) ? chapter.originalWordCount : null)
          : 0
      const versionDir = join(workDir(workId), 'versions', chapter.id)
      await ensureDir(versionDir)
      let number = await nextVersionNumber(chapter)
      let id
      let filePath
      let relative
      for (let tries = 0; tries < 100; tries += 1) {
        id = `v${String(number).padStart(4, '0')}`
        filePath = join(versionDir, `${id}.md`)
        relative = `versions/${chapter.id}/${id}.md`
        try {
          await writeFile(filePath, text, { encoding: 'utf8', flag: 'wx' })
          break
        } catch (error) {
          if (error?.code !== 'EEXIST') throw error
          number += 1
          id = null
        }
      }
      if (!id) throw new WorkshopError('version-allocation-failed', '无法分配新的版本号。')
      const now = nowIso()
      const previousSelectionKey = selectionKeyOf(chapter)
      const hasExpectedSelection = typeof meta.expectedSelectionKey === 'string' && meta.expectedSelectionKey.length > 0
      const expectedMatches = !hasExpectedSelection || previousSelectionKey === meta.expectedSelectionKey
      const selectRequested = meta.select !== false
      const selected = selectRequested && expectedMatches
      const selectionReason = !selectRequested
        ? 'select-disabled'
        : !hasExpectedSelection
          ? 'default'
          : expectedMatches ? 'matched-expected' : 'selection-changed'
      const adoptionStatus = selected && meta.selectedAdoptionStatus ? meta.selectedAdoptionStatus : meta.adoptionStatus
      const version = {
        id,
        file: relative,
        kind: meta.kind || 'manual',
        source: meta.source || 'manual-edit',
        complete: meta.complete !== false,
        chars: text.length,
        wordCount: countWords(text),
        createdAt: now,
        ...(meta.jobId ? { jobId: meta.jobId } : {}),
        ...(meta.note ? { note: String(meta.note).slice(0, 500) } : {}),
        ...(meta.route ? { route: { provider: meta.route.provider, model: meta.route.model } } : {}),
        ...(meta.usage ? { usage: meta.usage } : {}),
        ...(meta.finishReason ? { finishReason: meta.finishReason } : {}),
        ...(meta.error ? { error: meta.error } : {}),
        ...(meta.candidateSetId ? { candidateSetId: String(meta.candidateSetId) } : {}),
        ...(Number.isInteger(meta.candidateIndex) ? { candidateIndex: meta.candidateIndex } : {}),
        ...(Number.isInteger(meta.candidateCount) ? { candidateCount: meta.candidateCount } : {}),
        ...(Object.prototype.hasOwnProperty.call(meta, 'baseVersionId') ? { baseVersionId: meta.baseVersionId ?? null } : {}),
        ...(meta.baseVersionKey ? { baseVersionKey: String(meta.baseVersionKey) } : {}),
        ...(meta.scope && typeof meta.scope === 'object' ? { scope: JSON.parse(JSON.stringify(meta.scope)) } : {}),
        ...(adoptionStatus ? { adoptionStatus: String(adoptionStatus) } : {}),
        ...(meta.provenance && typeof meta.provenance === 'object' ? { provenance: JSON.parse(JSON.stringify(meta.provenance)) } : {}),
      }
      chapter.versions = Array.isArray(chapter.versions) ? chapter.versions : []
      chapter.versions.push(version)
      if (selected) chapter.selectedVersionId = id
      chapter.updatedAt = now
      work.updatedAt = now
      if (meta.jobId) work.lastJobId = meta.jobId
      await writeChapters(workId, chaptersData)
      await writeWorkMeta(workId, work)
      try {
        await recordWritingSave(workId, {
          kind: meta.kind || 'manual',
          previousWords,
          newWords: version.wordCount,
          at: now,
        })
      } catch {}
      return {
        version,
        chapter: publicChapter(chapter),
        work,
        selected,
        selectedVersionId: chapter.selectedVersionId || null,
        selectionReason,
      }
    })
  }

  async function selectVersion(workId, chapterId, versionId, expected) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      const chaptersData = normalizeChaptersData(await readChapters(workId))
      const chapter = findChapter(chaptersData, chapterId)
      if (expected !== undefined && expected !== selectionKeyOf(chapter)) throw new WorkshopError('selection-conflict', '选中稿已变化，请重新对照。')
      if (versionId !== null && versionId !== undefined && versionId !== '') {
        if (!VERSION_ID_RE.test(versionId)) throw new WorkshopError('invalid-version-id', '版本 ID 无效。')
        if (!(chapter.versions || []).some(version => version.id === versionId)) {
          throw new WorkshopError('version-not-found', `章节没有版本：${versionId}`)
        }
        chapter.selectedVersionId = versionId
      } else {
        chapter.selectedVersionId = null
      }
      chapter.updatedAt = nowIso()
      await writeChapters(workId, chaptersData)
      return { chapter: publicChapter(chapter), work }
    })
  }

  async function readProcessedOriginalWith(workId, work) {
    const relative = work.source?.processedFile
    if (!relative) throw new WorkshopError('no-original', '这部作品不是导入作品，没有原文。')
    const text = await readTextIfExists(join(workDir(workId), relative))
    if (text === null) throw new WorkshopError('original-missing', '找不到导入时保存的原文文件。')
    return normalizeText(text)
  }

  async function readProcessedOriginal(workId) {
    const work = await readWorkMeta(workId)
    return readProcessedOriginalWith(workId, work)
  }

  async function readChapterText(workId, chapterId, options = {}) {
    const opened = options?.opened && options.opened.work && Array.isArray(options.opened.chapters)
      ? options.opened
      : null
    let work
    let chapters
    if (opened) {
      work = opened.work
      chapters = opened.chapters
    } else {
      work = await readWorkMeta(workId)
      chapters = normalizeChaptersData(await readChapters(workId)).chapters.map(publicChapter)
    }
    const chapter = chapters.find(item => item.id === checkChapterId(chapterId))
    if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
    let versionId = options.versionId === undefined || options.versionId === null ? '' : String(options.versionId)
    if (!versionId) {
      if (chapter.selectedVersionId) versionId = chapter.selectedVersionId
      else if (chapter.original) versionId = 'original'
    }
    if (versionId === 'original') {
      if (!chapter.original) throw new WorkshopError('no-original-chapter', '该章节没有原文可读。')
      const original = await readProcessedOriginalWith(workId, work)
      return {
        chapter,
        source: 'original',
        versionId: null,
        text: original.slice(chapter.original.start, chapter.original.end),
        work,
      }
    }
    if (versionId) {
      if (!VERSION_ID_RE.test(versionId)) throw new WorkshopError('invalid-version-id', '版本 ID 无效。')
      const version = (chapter.versions || []).find(item => item.id === versionId)
      if (!version) throw new WorkshopError('version-not-found', `章节没有版本：${versionId}`)
      const text = await readFile(join(workDir(workId), version.file), 'utf8')
      return { chapter, version, source: 'version', versionId, text: normalizeText(text), work }
    }
    return { chapter, source: 'empty', versionId: null, text: '', work }
  }

  // Read-only derived statistics. Original ranges use the very same normalized
  // source and slice coordinates as readChapterText; read the full source only
  // once per uncached pass, never on editor input.
  async function chapterWordStats(work, chapters, { allVersions = false, activeChapterId = '' } = {}) {
    let originalText
    const cached = async (key, read) => {
      if (wordCounts.has(key)) return wordCounts.get(key)
      try {
        const value = countWords(await read())
        wordCounts.set(key, value)
        return value
      } catch { return null }
    }
    const result = []
    for (const chapter of chapters) {
      const all = allVersions || chapter.id === activeChapterId
      const prefix = JSON.stringify([work.id, chapter.id])
      let originalWordCount = null
      if (chapter.original && (all || !chapter.selectedVersionId)) {
        if (Number.isInteger(chapter.originalWordCount)) originalWordCount = chapter.originalWordCount
        else {
          const { start, end } = chapter.original
          const key = prefix + JSON.stringify(['original', work.source?.processedSha256, work.source?.processedFile, start, end])
          originalWordCount = await cached(key, async () => {
            originalText ??= readProcessedOriginalWith(work.id, work)
            return (await originalText).slice(start, end)
          })
        }
      }
      const versions = []
      for (const version of chapter.versions || []) {
        let wordCount = Number.isInteger(version.wordCount) ? version.wordCount : null
        if (wordCount === null && (all || version.id === chapter.selectedVersionId)) {
          const key = prefix + JSON.stringify([version.id, version.createdAt, version.file])
          wordCount = await cached(key, async () => normalizeText(await readFile(join(workDir(work.id), version.file), 'utf8')))
        }
        versions.push({ ...version, wordCount })
      }
      result.push({ ...chapter, originalWordCount, versions })
    }
    return result
  }

  // Search saved titles and selected/original chapter text. The parsed text
  // index is cached per work signature so typing in the search box does not
  // re-read every chapter file on each keystroke.
  async function searchChapters(workId, query, options = {}) {
    const text = typeof query === 'string' ? query.trim() : ''
    if (!text) return { query: '', matches: [] }
    const opened = await getWork(workId)
    const { work, chapters } = opened
    const signature = JSON.stringify([
      work.id,
      work.source?.processedSha256 || '',
      chapters.map(chapter => [
        chapter.id,
        chapter.title,
        chapter.order,
        chapter.volumeId || '',
        chapter.selectedVersionId || '',
        chapter.original ? [chapter.original.start, chapter.original.end] : null,
        (chapter.versions || []).map(version => [version.id, version.file, version.createdAt]),
      ]),
    ])
    let cached = searchCache.get(workId)
    if (!cached || cached.signature !== signature) {
      const entries = []
      let originalText = null
      for (const chapter of chapters) {
        let body = ''
        try {
          if (chapter.selectedVersionId) {
            const version = (chapter.versions || []).find(item => item.id === chapter.selectedVersionId)
            if (version) body = normalizeText(await readFile(join(workDir(workId), version.file), 'utf8'))
          } else if (chapter.original) {
            originalText ??= await readProcessedOriginalWith(workId, work)
            body = originalText.slice(chapter.original.start, chapter.original.end)
          }
        } catch { body = '' }
        entries.push({
          chapterId: chapter.id,
          order: chapter.order,
          title: chapter.title,
          volumeId: chapter.volumeId || null,
          lowerTitle: chapter.title.toLowerCase(),
          lowerBody: body.toLowerCase(),
          body,
        })
      }
      cached = { signature, entries }
      searchCache.set(workId, cached)
      if (searchCache.size > 12) {
        const oldest = searchCache.keys().next().value
        if (oldest !== workId) searchCache.delete(oldest)
      }
    }
    const needle = text.toLowerCase()
    const limit = Number.isFinite(options.limit) ? Math.max(1, Math.min(100, Math.floor(options.limit))) : 50
    const matches = []
    for (const entry of cached.entries) {
      if (entry.lowerTitle.includes(needle)) {
        matches.push({
          chapterId: entry.chapterId, order: entry.order, title: entry.title,
          volumeId: entry.volumeId, field: 'title', snippet: entry.title,
        })
      } else {
        const index = entry.lowerBody.indexOf(needle)
        if (index >= 0) {
          const start = Math.max(0, index - 24)
          const end = Math.min(entry.body.length, index + needle.length + 48)
          const snippet = entry.body.slice(start, end).replace(/\s+/g, ' ').trim()
          matches.push({
            chapterId: entry.chapterId, order: entry.order, title: entry.title,
            volumeId: entry.volumeId, field: 'body',
            snippet: `${start > 0 ? '…' : ''}${snippet}${end < entry.body.length ? '…' : ''}`,
          })
        }
      }
      if (matches.length >= limit) break
    }
    return { query: text, matches }
  }

  async function importWork(input = {}) {
    const title = requiredText(input.title, '书名', 120)
    const storyRequirements = cleanText(input.storyRequirements, '故事要求', 20000)
    const notes = cleanText(input.notes, '作品资料', 50000)
    const synopsis = cleanText(input.synopsis, '简介', 10000)
    const purpose = normalizeImportPurpose(input.purpose)
    const prepared = await prepareImport(input)
    const { buffer, fileName, sourceOrigin, book } = prepared
    const author = cleanText(input.author, '作者', 80) || cleanText(book?.author || '', '作者', 80)
    const { decoded, text, format, parsed, explicitMaterials: detectedMaterials } = prepared
    const now = nowIso()
    const id = `w_${Date.now().toString(36)}_${randomShortId(3)}`
    const chapters = parsed.chapters.map((chapter, index) => ({
      id: `ch_${pad3(index + 1)}`,
      order: index + 1,
      title: chapter.title,
      goal: '',
      createdAt: now,
      updatedAt: now,
      original: chapter.original,
      originalWordCount: countWords(text.slice(chapter.original.start, chapter.original.end)),
      volume: chapter.volume || null,
      versions: [],
      selectedVersionId: null,
    }))
    const dir = workDir(id)
    const rawRelative = `source/original.${format}`
    await ensureDir(join(dir, 'source'))
    await ensureDir(join(dir, 'versions', 'ch_001'))
    await ensureDir(jobsDir(id))
    await writeFile(join(dir, rawRelative), buffer)
    await writeFile(join(dir, 'source', 'processed.txt'), text, 'utf8')
    const explicitMaterials = []
    if (detectedMaterials.length > 0) {
      await ensureDir(join(dir, 'materials', 'explicit'))
      for (let index = 0; index < detectedMaterials.length; index += 1) {
        const item = detectedMaterials[index]
        const materialId = `mat_${pad3(index + 1)}`
        const relative = `materials/explicit/${materialId}.md`
        await writeFile(join(dir, relative), item.text, 'utf8')
        explicitMaterials.push({
          id: materialId,
          title: item.title,
          kind: item.kind,
          label: item.label,
          origin: 'explicit',
          file: relative,
          chars: item.chars,
        })
      }
    }
    const warnings = [...decoded.warnings, ...parsed.summary.warnings]
    const work = {
      schemaVersion: 1,
      id,
      title,
      author,
      kind: 'imported',
      ...(purpose ? { purpose } : {}),
      synopsis,
      storyRequirements,
      notes,
      createdAt: now,
      updatedAt: now,
      source: {
        format,
        fileName,
        originalFile: rawRelative,
        processedFile: 'source/processed.txt',
        bytes: buffer.length,
        chars: text.length,
        sha256: sha256(buffer),
        processedSha256: sha256(text),
        encoding: decoded.encoding,
        originalOrigin: sourceOrigin,
        importedAt: now,
        split: parsed.summary,
        volumes: parsed.volumes,
        encodingRequested: typeof input.encoding === 'string' && input.encoding.trim() ? input.encoding.trim() : 'auto',
        ...(book?.styleNote ? { styleNote: book.styleNote } : {}),
        warnings,
      },
      materials: { explicit: explicitMaterials, author: [] },
      chapterCount: chapters.length,
      selectedChapterId: chapters[0]?.id ?? '',
      lastJobId: null,
    }
    const chaptersData = normalizeChaptersData({ version: 1, chapters })
    await writeChapters(id, chaptersData)
    await writeWorkMeta(id, work)
    return { work, chapters: chaptersData.chapters, volumes: chaptersData.volumes, warnings }
  }

  async function previewImport(input = {}) {
    const prepared = await prepareImport(input)
    return previewImportResult(input, prepared)
  }

  async function previewImports(input = {}) {
    const files = Array.isArray(input.files) ? input.files : []
    if (files.length === 0) throw new WorkshopError('import-empty', '请先选择至少一个 TXT / Markdown / DOCX / EPUB 文件。')
    if (files.length > 100) throw new WorkshopError('import-too-many', '一次最多预览 100 个文件。')
    const results = []
    for (let index = 0; index < files.length; index += 1) {
      const item = files[index] && typeof files[index] === 'object' && !Array.isArray(files[index]) ? files[index] : {}
      const fileName = typeof item.fileName === 'string' ? item.fileName : ''
      try {
        results.push({ index, ok: true, fileName, preview: await previewImport(item) })
      } catch (error) {
        results.push({ index, ok: false, fileName, error: errorInfo(error) })
      }
    }
    return { results }
  }

  async function importWorks(input = {}) {
    const files = Array.isArray(input.files) ? input.files : []
    if (files.length === 0) throw new WorkshopError('import-empty', '请先选择至少一个 TXT / Markdown / DOCX / EPUB 文件。')
    if (files.length > 100) throw new WorkshopError('import-too-many', '一次最多导入 100 个文件。')
    const results = []
    for (let index = 0; index < files.length; index += 1) {
      const item = files[index] && typeof files[index] === 'object' && !Array.isArray(files[index]) ? files[index] : {}
      const fileName = typeof item.fileName === 'string' ? item.fileName : ''
      try {
        const imported = await importWork(item)
        results.push({
          index,
          ok: true,
          fileName: imported.work.source?.fileName || fileName,
          work: summaryOf(imported.work),
          chapterCount: imported.chapters.length,
          warnings: imported.warnings,
        })
      } catch (error) {
        results.push({ index, ok: false, fileName, error: errorInfo(error) })
      }
    }
    return { results }
  }

  async function attachMaterial(workId, input = {}) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      const title = cleanText(input.title, '资料标题', 120) || '作者附加纲要'
      const text = cleanText(input.text, '资料正文', 400000)
      if (!text) throw new WorkshopError('empty-material', '纲要或资料正文不能为空。')
      const kind = cleanText(input.kind, '资料类型', 40) || 'outline'
      const author = Array.isArray(work.materials?.author) ? [...work.materials.author] : []
      const explicit = Array.isArray(work.materials?.explicit) ? work.materials.explicit : []
      const nextNumber = [...explicit, ...author].reduce((max, item) => {
        const number = Number(String(item.id || '').replace(/^mat_/, ''))
        return Number.isFinite(number) ? Math.max(max, number) : max
      }, 0) + 1
      const materialId = `mat_${pad3(nextNumber)}`
      const relative = `materials/author/${materialId}.md`
      await ensureDir(join(workDir(workId), 'materials', 'author'))
      await writeFile(join(workDir(workId), relative), text, 'utf8')
      const item = {
        id: materialId, title, kind, label: '作者附加', origin: 'author', file: relative,
        chars: text.length, createdAt: nowIso(),
      }
      work.materials = { explicit, author: [...author, item] }
      work.updatedAt = nowIso()
      await writeWorkMeta(workId, work)
      return { work, material: item }
    })
  }

  async function getManualSplitDraft(workId) {
    const work = await readWorkMeta(workId)
    if (work.kind !== 'imported' || !work.source) throw new WorkshopError('not-imported', '只有导入作品需要手动分章。')
    const original = await readProcessedOriginalWith(workId, work)
    const chaptersData = await readChapters(workId)
    return {
      markedText: buildMarkedDraft(original, chaptersData.chapters, { normalized: true }),
      originalChars: original.length,
      split: work.source.split || null,
      hasVersions: chaptersData.chapters.some(chapter => (chapter.versions || []).length > 0),
    }
  }

  async function applyManualChapters(workId, markedText) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      if (work.kind !== 'imported' || !work.source) throw new WorkshopError('not-imported', '只有导入作品需要手动分章。')
      const original = await readProcessedOriginalWith(workId, work)
      const chaptersData = await readChapters(workId)
      if (chaptersData.chapters.some(chapter => (chapter.versions || []).length > 0)) {
        throw new WorkshopError('manual-split-locked', '已有正文版本的导入作品不能再重分章，以免旧版本失去章节归属；请在现有章节内编辑或另行导入校正版。')
      }
      const parsed = parseManualMarkedDraft(markedText, original, { originalNormalized: true })
      const goalByTitle = new Map(chaptersData.chapters.map(chapter => [chapter.title, chapter.goal || '']))
      const now = nowIso()
      const chapters = parsed.chapters.map((chapter, index) => ({
        id: `ch_${pad3(index + 1)}`,
        order: index + 1,
        title: chapter.title,
        goal: goalByTitle.get(chapter.title) || '',
        createdAt: now,
        updatedAt: now,
        original: chapter.original,
        originalWordCount: countWords(original.slice(chapter.original.start, chapter.original.end)),
        volume: chapter.volume || null,
        versions: [],
        selectedVersionId: null,
      }))
      work.source.split = parsed.summary
      work.source.volumes = parsed.volumes
      work.source.warnings = (work.source.warnings || []).filter(warning => !warning.includes('未识别到常见中文章号'))
      work.chapterCount = chapters.length
      work.selectedChapterId = chapters[0]?.id ?? ''
      work.updatedAt = now
      const normalizedChapters = normalizeChaptersData({ version: 1, chapters })
      await writeChapters(workId, normalizedChapters)
      await writeWorkMeta(workId, work)
      // Chapter ids/indices change after a manual split, so old per-chapter
      // analysis offsets no longer apply. Clearing analysis is safer than
      // showing results attributed to the wrong text; original bytes stay.
      await rm(analysisDir(workId), { recursive: true, force: true })
      return { work, chapters: normalizedChapters.chapters, volumes: normalizedChapters.volumes }
    })
  }

  async function writeJobRecord(job) {
    await ensureDir(jobsDir(job.workId))
    const file = jobFile(job.workId, job.jobId)
    await writeJsonAtomic(file, job)
    const cache = jobCaches.get(job.workId)
    if (cache) {
      const name = `${job.jobId}.json`
      const sig = await statSigOf(file)
      if (sig) {
        cache.entries.set(name, { name, sig, job: structuredClone(job) })
        cache.dirSig = null
      } else {
        jobCaches.delete(job.workId)
      }
    }
  }

  async function readJob(workId, jobId) {
    const job = await readJson(jobFile(workId, jobId), null)
    if (!job) throw new WorkshopError('job-not-found', `找不到生成任务：${jobId}`)
    return job
  }

  async function listJobs(workId, limit = 5) {
    const dir = jobsDir(workId)
    let names = []
    try {
      names = (await readdir(dir)).filter(name => name.endsWith('.json')).sort()
    } catch (error) {
      if (error?.code === 'ENOENT') {
        jobCaches.delete(workId)
        return []
      }
      throw error
    }
    const max = Math.max(1, Math.min(100, Number(limit) || 5))
    const sortJobs = items => items.sort((left, right) => String(right.createdAt).localeCompare(String(left.createdAt)))
    const dirSig = await statSigOf(dir)
    let cache = jobCaches.get(workId)
    const sameNames = cache && cache.entries.size === names.length && names.every(name => cache.entries.has(name))
    if (cache && sameNames && cache.dirSig && cache.dirSig === dirSig) {
      const top = sortJobs([...cache.entries.values()].map(entry => entry.job)).slice(0, max)
      let fresh = true
      for (const job of top) {
        const entry = cache.entries.get(`${job.jobId}.json`)
        if (!entry || (await statSigOf(join(dir, entry.name))) !== entry.sig) {
          fresh = false
          break
        }
      }
      if (fresh) return top.map(job => structuredClone(job))
    }
    if (!cache) {
      cache = { dirSig: null, entries: new Map() }
      jobCaches.set(workId, cache)
      if (jobCaches.size > JOB_CACHE_LIMIT) {
        const oldest = jobCaches.keys().next().value
        if (oldest !== workId) jobCaches.delete(oldest)
      }
    }
    const nameSet = new Set(names)
    for (const name of [...cache.entries.keys()]) {
      if (!nameSet.has(name)) cache.entries.delete(name)
    }
    for (const name of names) {
      const file = join(dir, name)
      const sig = await statSigOf(file)
      if (!sig) {
        cache.entries.delete(name)
        continue
      }
      const existing = cache.entries.get(name)
      if (existing && existing.sig === sig) continue
      let job = null
      try { job = await readJson(file, null) } catch { job = null }
      if (job && job.jobId) cache.entries.set(name, { name, sig, job: structuredClone(job) })
      else cache.entries.delete(name)
    }
    const afterDirSig = await statSigOf(dir)
    cache.dirSig = afterDirSig && afterDirSig === dirSig ? afterDirSig : null
    const jobs = sortJobs([...cache.entries.values()].map(entry => entry.job))
    return jobs.slice(0, max).map(job => structuredClone(job))
  }

  async function recoverOrphanedJobs() {
    let entries = []
    try {
      entries = await readdir(worksDir, { withFileTypes: true })
    } catch (error) {
      if (error?.code === 'ENOENT') return 0
      throw error
    }
    let recovered = 0
    for (const entry of entries) {
      if (!entry.isDirectory() || !WORK_ID_RE.test(entry.name)) continue
      let jobNames = []
      try { jobNames = await readdir(jobsDir(entry.name)) } catch { continue }
      for (const name of jobNames) {
        if (!name.endsWith('.json')) continue
        const job = await readJson(join(jobsDir(entry.name), name), null)
        if (!job || TERMINAL_JOB_STATES.has(job.status)) continue
        const now = nowIso()
        job.status = 'failed'
        job.stage = 'failed'
        job.finishedAt = now
        job.updatedAt = now
        job.error = { code: 'interrupted', message: '插件重启或重载，生成被中断。此前已经输出的内容已尽量保留。' }
        job.complete = false
        // Task-only reference requests expire when a job reaches a terminal
        // state; recovered jobs are terminal too, so do not retain them.
        if (job.request && Object.prototype.hasOwnProperty.call(job.request, 'references')) delete job.request.references
        if (Number.isInteger(job.anchorChars) && job.anchorChars >= 0) job.newChars = Math.max(0, String(job.text || '').length - job.anchorChars)
        const anchorChars = Number.isInteger(job.anchorChars) && job.anchorChars >= 0 ? job.anchorChars : 0
        const fullText = typeof job.text === 'string' ? job.text : ''
        const newText = fullText.slice(anchorChars)
        if (job.mode === 'candidates' || String(job.jobId || '').startsWith('cs_')) {
          // Multi-draft candidate sets: keep any streamed text of the current
          // candidate as an unselected partial; never select or touch memory.
          const list = Array.isArray(job.candidates) ? job.candidates : []
          const current = Number.isInteger(job.currentIndex) ? list.find(item => item.index === job.currentIndex) : null
          const partialText = typeof job.text === 'string' ? job.text : ''
          job.error = { code: 'interrupted', message: '插件重启或重载，多稿候选生成被中断。此前已经输出的内容已尽量保留。' }
          if (current && partialText.trim() && !current.versionId) {
            try {
              const saved = await saveVersion(job.workId, job.chapterId, partialText, {
                kind: 'generated-partial',
                source: 'recovered-candidates',
                complete: false,
                jobId: job.jobId,
                select: false,
                candidateSetId: job.jobId,
                candidateIndex: current.index,
                candidateCount: list.length || job.count || job.request?.count,
                baseVersionId: job.base?.versionId ?? job.baseVersionId ?? null,
                baseVersionKey: job.base?.versionKey || job.baseVersionKey || 'empty',
                scope: job.scope || job.request?.scope || { type: 'chapter', mode: 'full' },
                adoptionStatus: 'unselected',
                route: current.route || job.actual || undefined,
                usage: current.usage || job.usage || undefined,
                finishReason: current.finishKind || 'interrupted',
                error: job.error,
                note: '插件重启中断时保留的多稿残稿（未完成、未选中）',
              })
              current.versionId = saved.version.id
              current.partialSaved = true
            } catch (saveError) {
              current.saveError = saveError instanceof Error ? saveError.message : String(saveError)
            }
          }
          for (const item of list) {
            if (item.status !== 'done') {
              if (item.status === 'pending' || item.status === 'running') {
                item.status = 'failed'
                item.complete = false
                item.error = job.error
                if (!item.finishedAt) item.finishedAt = now
              }
            }
          }
          job.status = 'failed'
          job.stage = 'failed'
          job.currentIndex = 0
          job.text = ''
          job.chars = 0
          job.newChars = 0
          job.selected = false
        } else if (newText.trim() && !job.versionId && job.mode !== 'trial') {
          try {
            const baseKey = typeof job.base?.versionKey === 'string' ? job.base.versionKey : (typeof job.baseVersionKey === 'string' ? job.baseVersionKey : '')
            const baseSource = typeof job.base?.source === 'string' ? job.base.source : (typeof job.baseSource === 'string' ? job.baseSource : '')
            const selectPartial = baseKey === 'empty' || baseSource === 'empty' || (!baseKey && !baseSource && job.request?.continuation !== true)
            const saved = await saveVersion(job.workId, job.chapterId, job.text, {
              kind: 'generated-partial',
              source: `recovered-${job.mode || 'candidate'}`,
              complete: false,
              jobId: job.jobId,
              select: selectPartial,
              ...(selectPartial ? { expectedSelectionKey: 'empty' } : {}),
              route: job.actual || undefined,
              usage: job.usage || undefined,
              finishReason: job.attempts?.at(-1)?.finishKind || 'interrupted',
              error: job.error,
            })
            job.versionId = saved.version.id
            job.savedVersionId = saved.version.id
            job.selected = saved.selected === true
            job.selectedVersionId = saved.selectedVersionId || null
            job.selectionReason = saved.selectionReason || null
            job.selectionSkipped = saved.selectionReason === 'selection-changed'
            job.partialSaved = true
            job.chars = fullText.length
            job.newChars = newText.length
          } catch (saveError) {
            job.saveError = saveError instanceof Error ? saveError.message : String(saveError)
          }
        }
        await writeJobRecord(job).catch(() => {})
        recovered += 1
      }
    }
    return recovered
  }

  async function appendUsageRecord(record) {
    usageTail = usageTail.catch(() => {}).then(async () => {
      await ensureDir(root)
      await appendFile(join(root, 'usage.jsonl'), `${JSON.stringify(record)}\n`, 'utf8')
    })
    return usageTail
  }

  async function readUsageSummary() {
    const body = await readTextIfExists(join(root, 'usage.jsonl'))
    const summary = {
      requests: 0,
      succeeded: 0,
      failed: 0,
      cancelled: 0,
      unknownUsageRequests: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      reasoningTokens: 0,
      byModel: {},
      recent: [],
    }
    if (!body) return summary
    for (const line of body.split('\n')) {
      if (!line.trim()) continue
      let record
      try { record = JSON.parse(line) } catch { continue }
      summary.requests += 1
      if (record.status === 'done') summary.succeeded += 1
      else if (record.status === 'cancelled') summary.cancelled += 1
      else summary.failed += 1
      const usage = record.usage && typeof record.usage === 'object' ? record.usage : null
      if (!usage || !Number.isFinite(usage.inputTokens) || !Number.isFinite(usage.outputTokens)) {
        summary.unknownUsageRequests += 1
      }
      for (const field of ['inputTokens', 'outputTokens', 'totalTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens']) {
        if (Number.isFinite(usage?.[field])) summary[field] += usage[field]
      }
      const key = `${record.provider || '未知'}/${record.model || '未知'}`
      const bucket = summary.byModel[key] || {
        provider: record.provider || '', model: record.model || '', requests: 0,
        inputTokens: 0, outputTokens: 0, unknownUsageRequests: 0,
      }
      bucket.requests += 1
      if (!usage || !Number.isFinite(usage.inputTokens) || !Number.isFinite(usage.outputTokens)) bucket.unknownUsageRequests += 1
      if (Number.isFinite(usage?.inputTokens)) bucket.inputTokens += usage.inputTokens
      if (Number.isFinite(usage?.outputTokens)) bucket.outputTokens += usage.outputTokens
      summary.byModel[key] = bucket
      summary.recent.push({
        at: record.at || '', jobId: record.jobId || '', provider: record.provider || '',
        model: record.model || '', status: record.status || '', usage,
      })
    }
    summary.recent = summary.recent.slice(-12).reverse()
    return summary
  }

  /**
   * Read raw local usage records for task/practice detail aggregation. This is
   * read-only and never modifies usage.jsonl; filters are applied before the
   * bounded tail is returned.
   */
  async function readUsageRecords(filters = {}) {
    const body = await readTextIfExists(join(root, 'usage.jsonl'))
    if (!body) return []
    const workId = typeof filters.workId === 'string' && filters.workId ? filters.workId : ''
    const jobId = typeof filters.jobId === 'string' && filters.jobId ? filters.jobId : ''
    const limit = Math.max(1, Math.min(5000, Number(filters.limit) || 5000))
    const records = []
    for (const line of body.split('\n')) {
      if (!line.trim()) continue
      let record
      try { record = JSON.parse(line) } catch { continue }
      if (!record || typeof record !== 'object') continue
      if (workId && record.workId !== workId) continue
      if (jobId && record.jobId !== jobId) continue
      records.push(record)
    }
    return records.slice(-limit)
  }

  return {
    dataRoot: root,
    worksDir,
    init,
    listWorks,
    getWork,
    getWorkRevision,
    openWork,
    createWork,
    updateWork,
    setWorkGroup,
    saveWorkCover,
    removeWorkCover,
    getWorkCover,
    trashWork,
    restoreWork,
    getTrashOverview,
    purgeWork,
    permanentlyDeleteWork: purgeWork,
    deleteWorkPermanently: purgeWork,
    removeWorkPermanently: purgeWork,
    purgeTrashEntry,
    permanentlyDeleteTrashEntry: purgeTrashEntry,
    deleteTrashEntry: purgeTrashEntry,
    purgeTrashEntries,
    purgeAllTrashEntries,
    emptyTrash,
    clearTrash: emptyTrash,
    mergeWorkMeta,
    addChapter,
    addVolume,
    updateVolume,
    moveChapter,
    moveVolume,
    trashChapter,
    trashVolume,
    restoreTrash,
    renameChapter,
    searchChapters,
    saveChapterGoal,
    saveVersion,
    selectVersion,
    withSelection(workId, chapterId, expected, commit) {
      return locks.run(checkWorkId(workId), async () => {
        const chapter = findChapter(normalizeChaptersData(await readChapters(workId)), chapterId)
        return selectionKeyOf(chapter) === expected ? commit() : { status: 'stale' }
      })
    },
    readChapterText,
    chapterWordStats,
    readProcessedOriginal,
    readWorkMaterials,
    importWork,
    previewImport,
    previewImports,
    importWorks,
    attachMaterial,
    getManualSplitDraft,
    applyManualChapters,
    workDir: workId => workDir(checkWorkId(workId)),
    analysisDir: workId => analysisDir(checkWorkId(workId)),
    writeJobRecord,
    readJob,
    listJobs,
    recoverOrphanedJobs,
    appendUsageRecord,
    readUsageSummary,
    readUsageRecords,
  }
}
