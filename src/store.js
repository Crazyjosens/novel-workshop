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
import { decodeSourceBuffer, detectSourceFormat } from './text-decode.js'
import {
  KeyedMutex,
  cleanOptionalText,
  ensureDir,
  normalizeText,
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
const JOB_ID_RE = /^job_[a-z0-9_]+$/
const TERMINAL_JOB_STATES = new Set(['done', 'failed', 'cancelled'])
const IMPORT_PURPOSES = Object.freeze(['write', 'learn', 'both'])
const MAX_IMPORT_BYTES = 64 * 1024 * 1024
const UPLOAD_FILE_RE = /\.(?:txt|md|markdown)$/i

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
    chapterCount: Number(work.chapterCount) || 0,
    selectedChapterId: work.selectedChapterId || '',
    createdAt: work.createdAt,
    updatedAt: work.updatedAt,
    splitNeedsManualAttention: Boolean(work.source?.split?.needsManualAttention),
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
  if (typeof input.contentBase64 === 'string' && input.contentBase64.trim()) {
    fileName = basename(typeof input.fileName === 'string' && input.fileName.trim() ? input.fileName.trim() : 'upload.txt')
    if (!UPLOAD_FILE_RE.test(fileName)) {
      throw new WorkshopError('import-unsupported-format', '目前只支持导入 TXT / Markdown 文件。')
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
  } else {
    throw new WorkshopError('import-empty', '请提供 TXT/MD 文件、上传字节或粘贴原文。')
  }
  if (buffer.length === 0) throw new WorkshopError('import-empty', '导入内容为空。')
  if (buffer.length > MAX_IMPORT_BYTES) throw new WorkshopError('import-too-large', '文件超过 64 MB，无法导入。')
  return { buffer, fileName, sourceOrigin }
}

async function prepareImport(input = {}) {
  const source = await readImportSource(input)
  const decoded = decodeSourceBuffer(source.buffer, {
    ...(typeof input.encoding === 'string' && input.encoding.trim() ? { encoding: input.encoding } : {}),
  })
  const text = decoded.text
  if (!text.trim()) throw new WorkshopError('import-empty', '导入内容只有空白，无法创建作品。')
  const format = ['txt', 'md'].includes(input.format) ? input.format : detectSourceFormat(source.fileName, text)
  const parsed = typeof input.markedText === 'string' && input.markedText.trim()
    ? parseManualMarkedDraft(input.markedText, text)
    : splitChapters(text)
  const explicitMaterials = input.detectMaterials === false ? [] : detectExplicitMaterials(text)
  return { ...source, decoded, text, format, parsed, explicitMaterials }
}

function previewImportResult(input, prepared) {
  const warnings = [...prepared.decoded.warnings, ...prepared.parsed.summary.warnings]
  return {
    title: titleFromFileName(prepared.fileName),
    fileName: prepared.fileName,
    bytes: prepared.buffer.length,
    chars: prepared.text.length,
    format: prepared.format,
    encoding: prepared.decoded.encoding,
    sourceOrigin: prepared.sourceOrigin,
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
    markedText: buildMarkedDraft(prepared.text, prepared.parsed.chapters),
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

  async function init() {
    await ensureDir(worksDir)
  }

  async function readWorkMeta(workId) {
    const work = await readJson(workFile(workId), null)
    if (!work) throw new WorkshopError('work-not-found', `找不到作品：${workId}`)
    return work
  }

  async function readChapters(workId) {
    const data = await readJson(chaptersFile(workId), null)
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
    await writeJsonAtomic(chaptersFile(workId), { ...data, version: 1, updatedAt: nowIso() })
  }

  async function writeWorkMeta(workId, work) {
    await writeJsonAtomic(workFile(workId), { ...work, schemaVersion: 1 })
  }

  function findChapter(chaptersData, chapterId) {
    const id = checkChapterId(chapterId)
    const chapter = chaptersData.chapters.find(item => item.id === id)
    if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
    return chapter
  }

  async function listWorks() {
    let entries = []
    try {
      entries = await readdir(worksDir, { withFileTypes: true })
    } catch (error) {
      if (error?.code === 'ENOENT') return []
      throw error
    }
    const works = []
    for (const entry of entries) {
      if (!entry.isDirectory() || !WORK_ID_RE.test(entry.name)) continue
      const work = await readJson(join(worksDir, entry.name, 'work.json'), null)
      if (work && typeof work.id === 'string') works.push(summaryOf(work))
    }
    works.sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt)))
    return works
  }

  async function getWork(workId) {
    const work = await readWorkMeta(workId)
    const chaptersData = await readChapters(workId)
    return {
      work,
      chapters: chaptersData.chapters.map(publicChapter),
    }
  }

  async function openWork(workId, chapterId) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      const chaptersData = await readChapters(workId)
      if (chapterId !== undefined && chapterId !== null && chapterId !== '') {
        findChapter(chaptersData, chapterId)
        work.selectedChapterId = checkChapterId(chapterId)
        await writeWorkMeta(workId, work)
      } else if (work.selectedChapterId && !chaptersData.chapters.some(item => item.id === work.selectedChapterId)) {
        work.selectedChapterId = chaptersData.chapters[0]?.id ?? ''
        await writeWorkMeta(workId, work)
      }
      return { work, chapters: chaptersData.chapters.map(publicChapter) }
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
    await writeChapters(id, { version: 1, chapters: [chapter] })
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

  async function addChapter(workId, input = {}) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      const chaptersData = await readChapters(workId)
      const maxNumber = chaptersData.chapters.reduce((max, chapter) => {
        const numeric = Number(String(chapter.id).replace(/^ch_/, ''))
        return Number.isFinite(numeric) ? Math.max(max, numeric) : max
      }, 0)
      const next = maxNumber + 1
      const title = cleanText(input.title, '章节标题', 120) || `第${next}章`
      const goal = cleanText(input.goal, '章节目标', 4000)
      const now = nowIso()
      const chapter = {
        id: `ch_${pad3(next)}`,
        order: next,
        title,
        goal,
        createdAt: now,
        updatedAt: now,
        versions: [],
        selectedVersionId: null,
      }
      chaptersData.chapters.push(chapter)
      chaptersData.chapters.sort((left, right) => left.order - right.order)
      work.chapterCount = chaptersData.chapters.length
      work.selectedChapterId = chapter.id
      work.updatedAt = now
      await writeChapters(workId, chaptersData)
      await writeWorkMeta(workId, work)
      return {
        chapter: publicChapter(chapter),
        work,
        chapters: chaptersData.chapters.map(publicChapter),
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
      const chaptersData = await readChapters(workId)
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

  /**
   * Save a new immutable chapter version and point the chapter at it.
   * Versions are never overwritten; text is written before the index changes.
   */
  async function saveVersion(workId, chapterId, rawText, meta = {}) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      const chaptersData = await readChapters(workId)
      const chapter = findChapter(chaptersData, chapterId)
      const text = normalizeText(rawText)
      if (!text.trim()) throw new WorkshopError('empty-version', '正文为空，不能保存版本。')
      if (text.length > 2_000_000) throw new WorkshopError('version-too-large', '单个版本超过 2,000,000 字符，无法保存。')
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
      const version = {
        id,
        file: relative,
        kind: meta.kind || 'manual',
        source: meta.source || 'manual-edit',
        complete: meta.complete !== false,
        chars: text.length,
        createdAt: now,
        ...(meta.jobId ? { jobId: meta.jobId } : {}),
        ...(meta.note ? { note: String(meta.note).slice(0, 500) } : {}),
        ...(meta.route ? { route: { provider: meta.route.provider, model: meta.route.model } } : {}),
        ...(meta.usage ? { usage: meta.usage } : {}),
        ...(meta.finishReason ? { finishReason: meta.finishReason } : {}),
        ...(meta.error ? { error: meta.error } : {}),
      }
      chapter.versions = Array.isArray(chapter.versions) ? chapter.versions : []
      chapter.versions.push(version)
      chapter.selectedVersionId = id
      chapter.updatedAt = now
      work.updatedAt = now
      if (meta.jobId) work.lastJobId = meta.jobId
      await writeChapters(workId, chaptersData)
      await writeWorkMeta(workId, work)
      return { version, chapter: publicChapter(chapter), work }
    })
  }

  async function selectVersion(workId, chapterId, versionId) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      const chaptersData = await readChapters(workId)
      const chapter = findChapter(chaptersData, chapterId)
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

  async function readProcessedOriginal(workId) {
    const work = await readWorkMeta(workId)
    const relative = work.source?.processedFile
    if (!relative) throw new WorkshopError('no-original', '这部作品不是导入作品，没有原文。')
    const text = await readTextIfExists(join(workDir(workId), relative))
    if (text === null) throw new WorkshopError('original-missing', '找不到导入时保存的原文文件。')
    return normalizeText(text)
  }

  async function readChapterText(workId, chapterId, options = {}) {
    const { work, chapters } = await getWork(workId)
    const chapter = chapters.find(item => item.id === checkChapterId(chapterId))
    if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
    const versionId = options.versionId === undefined || options.versionId === null ? '' : String(options.versionId)
    if (versionId === 'original') {
      if (!chapter.original) throw new WorkshopError('no-original-chapter', '该章节没有原文可读。')
      const original = await readProcessedOriginal(workId)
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
    if (chapter.selectedVersionId) {
      return readChapterText(workId, chapterId, { versionId: chapter.selectedVersionId })
    }
    if (chapter.original) {
      return readChapterText(workId, chapterId, { versionId: 'original' })
    }
    return { chapter, source: 'empty', versionId: null, text: '', work }
  }

  async function importWork(input = {}) {
    const title = requiredText(input.title, '书名', 120)
    const author = cleanText(input.author, '作者', 80)
    const storyRequirements = cleanText(input.storyRequirements, '故事要求', 20000)
    const notes = cleanText(input.notes, '作品资料', 50000)
    const synopsis = cleanText(input.synopsis, '简介', 10000)
    const purpose = normalizeImportPurpose(input.purpose)
    const prepared = await prepareImport(input)
    const { buffer, fileName, sourceOrigin } = prepared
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
        warnings,
      },
      materials: { explicit: explicitMaterials, author: [] },
      chapterCount: chapters.length,
      selectedChapterId: chapters[0]?.id ?? '',
      lastJobId: null,
    }
    await writeChapters(id, { version: 1, chapters })
    await writeWorkMeta(id, work)
    return { work, chapters, warnings }
  }

  async function previewImport(input = {}) {
    const prepared = await prepareImport(input)
    return previewImportResult(input, prepared)
  }

  async function previewImports(input = {}) {
    const files = Array.isArray(input.files) ? input.files : []
    if (files.length === 0) throw new WorkshopError('import-empty', '请先选择至少一个 TXT / MD 文件。')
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
    if (files.length === 0) throw new WorkshopError('import-empty', '请先选择至少一个 TXT / MD 文件。')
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
    const original = await readProcessedOriginal(workId)
    const chaptersData = await readChapters(workId)
    return {
      markedText: buildMarkedDraft(original, chaptersData.chapters),
      originalChars: original.length,
      split: work.source.split || null,
      hasVersions: chaptersData.chapters.some(chapter => (chapter.versions || []).length > 0),
    }
  }

  async function applyManualChapters(workId, markedText) {
    return locks.run(checkWorkId(workId), async () => {
      const work = await readWorkMeta(workId)
      if (work.kind !== 'imported' || !work.source) throw new WorkshopError('not-imported', '只有导入作品需要手动分章。')
      const original = await readProcessedOriginal(workId)
      const chaptersData = await readChapters(workId)
      if (chaptersData.chapters.some(chapter => (chapter.versions || []).length > 0)) {
        throw new WorkshopError('manual-split-locked', '已有正文版本的导入作品不能再重分章，以免旧版本失去章节归属；请在现有章节内编辑或另行导入校正版。')
      }
      const parsed = parseManualMarkedDraft(markedText, original)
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
      await writeChapters(workId, { version: 1, chapters })
      await writeWorkMeta(workId, work)
      // Chapter ids/indices change after a manual split, so old per-chapter
      // analysis offsets no longer apply. Clearing analysis is safer than
      // showing results attributed to the wrong text; original bytes stay.
      await rm(analysisDir(workId), { recursive: true, force: true })
      return { work, chapters }
    })
  }

  async function writeJobRecord(job) {
    await ensureDir(jobsDir(job.workId))
    await writeJsonAtomic(jobFile(job.workId, job.jobId), job)
  }

  async function readJob(workId, jobId) {
    const job = await readJson(jobFile(workId, jobId), null)
    if (!job) throw new WorkshopError('job-not-found', `找不到生成任务：${jobId}`)
    return job
  }

  async function listJobs(workId, limit = 5) {
    let entries = []
    try {
      entries = await readdir(jobsDir(workId))
    } catch (error) {
      if (error?.code === 'ENOENT') return []
      throw error
    }
    const jobs = []
    for (const name of entries) {
      if (!name.endsWith('.json')) continue
      const job = await readJson(join(jobsDir(workId), name), null)
      if (job && job.jobId) jobs.push(job)
    }
    jobs.sort((left, right) => String(right.createdAt).localeCompare(String(left.createdAt)))
    return jobs.slice(0, Math.max(1, Math.min(20, Number(limit) || 5)))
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
        if (typeof job.text === 'string' && job.text.trim() && !job.versionId && job.mode !== 'trial') {
          try {
            const saved = await saveVersion(job.workId, job.chapterId, job.text, {
              kind: 'generated-partial',
              source: `recovered-${job.mode || 'candidate'}`,
              complete: false,
              jobId: job.jobId,
              route: job.actual || undefined,
              usage: job.usage || undefined,
              finishReason: job.attempts?.at(-1)?.finishKind || 'interrupted',
              error: job.error,
            })
            job.versionId = saved.version.id
            job.partialSaved = true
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

  return {
    dataRoot: root,
    worksDir,
    init,
    listWorks,
    getWork,
    openWork,
    createWork,
    updateWork,
    mergeWorkMeta,
    addChapter,
    saveChapterGoal,
    saveVersion,
    selectVersion,
    readChapterText,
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
  }
}
