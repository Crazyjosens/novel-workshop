/**
 * Ordinary version comparison / rollback, lightweight backups, TXT/MD export
 * and optional per-work local Git snapshots.
 *
 * Git is used only when the author enables snapshots for a work. It writes to
 * dataRoot/snapshots/<workId> (a separate repository) and never resets or
 * modifies the active work directory. Snapshot restores save a NEW immutable
 * chapter version. Reading/writing never depends on Git or a remote.
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { WorkshopError, errorText } from './errors.js'
import { diffParagraphs } from './diff.js'
import { countWords, KeyedMutex, normalizeText, nowIso, readJson, readTextIfExists, writeJsonAtomic } from './util.js'
import { buildReadingExport } from './reading-formats.js'
import { createBackupService } from './backup.js'

const HASH_RE = /^[0-9a-f]{7,40}$/i

function sha(value) {
  const input = Buffer.isBuffer(value) || value instanceof Uint8Array ? value : String(value ?? '')
  return createHash('sha256').update(input).digest('hex')
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-')
}

function clip(value, max) {
  const text = String(value || '')
  return text.length > max ? `${text.slice(0, max)}…` : text
}

async function pathExists(target) {
  try { await stat(target); return true } catch { return false }
}

async function dirStats(target) {
  let bytes = 0
  let files = 0
  async function walk(dir) {
    let entries = []
    try { entries = await readdir(dir, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) await walk(full)
      else {
        try { bytes += (await stat(full)).size; files += 1 } catch {}
      }
    }
  }
  await walk(target)
  return { bytes, files }
}

function runGit(args, cwd, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    execFile('git', args, {
      cwd,
      windowsHide: true,
      shell: false,
      timeout: timeoutMs,
      maxBuffer: 8 * 1024 * 1024,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_AUTHOR_NAME: 'Novel Workshop',
        GIT_AUTHOR_EMAIL: 'novel-workshop@local',
        GIT_COMMITTER_NAME: 'Novel Workshop',
        GIT_COMMITTER_EMAIL: 'novel-workshop@local',
      },
    }, (error, stdout, stderr) => {
      if (error) {
        reject(new WorkshopError('git-failed', `Git 操作失败：${clip(String(stderr || error.message || '').trim(), 300) || '未知错误'}`, { exitCode: error.code ?? null }))
        return
      }
      resolve(String(stdout || ''))
    })
  })
}

export function createVersioningService({ dataRoot, store, blueprint, memory, knowledge }) {
  const locks = new KeyedMutex()
  const snapshotsRoot = join(dataRoot, 'snapshots')
  const backupsRoot = join(dataRoot, 'backups')
  const exportsRoot = join(dataRoot, 'exports')
  const snapshotDir = workId => join(snapshotsRoot, workId)
  const configFile = workId => join(store.workDir(workId), 'snapshots.json')
  let backupService = null
  const backups = () => (backupService ||= createBackupService({ dataRoot, store, knowledge }))

  async function readSnapshotConfig(workId) {
    const raw = await readJson(configFile(workId), null)
    return {
      enabled: raw?.enabled === true,
      createdAt: raw?.createdAt || null,
      lastSnapshotAt: raw?.lastSnapshotAt || null,
      lastCommit: raw?.lastCommit || null,
    }
  }

  async function writeSnapshotConfig(workId, config) {
    await writeJsonAtomic(configFile(workId), { schemaVersion: 1, ...config })
    return config
  }

  async function gitAvailable() {
    try {
      const out = await new Promise((resolve, reject) => {
        execFile('git', ['--version'], { windowsHide: true, shell: false, timeout: 5000, encoding: 'utf8' }, (error, stdout) => {
          if (error) reject(error)
          else resolve(String(stdout || '').trim())
        })
      })
      return { available: true, version: out }
    } catch (error) {
      return { available: false, error: errorText(error, '找不到 Git CLI。') }
    }
  }

  // ---------- ordinary versions ----------

  async function listVersions(workId, chapterId) {
    const opened = await store.getWork(workId)
    const selected = chapterId ? opened.chapters.filter(item => item.id === chapterId) : opened.chapters
    const chapters = store.chapterWordStats ? await store.chapterWordStats(opened.work, selected, { allVersions: true }) : selected
    if (chapterId && chapters.length === 0) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
    return {
      workId,
      chapters: chapters.map(chapter => ({
        chapterId: chapter.id,
        title: chapter.title,
        selectedVersionId: chapter.selectedVersionId || null,
        hasOriginal: Boolean(chapter.original),
        originalWordCount: chapter.originalWordCount ?? null,
        versions: (chapter.versions || []).map(version => ({
          id: version.id,
          kind: version.kind || 'manual',
          source: version.source || '',
          complete: version.complete !== false,
          chars: version.chars,
          wordCount: version.wordCount ?? null,
          createdAt: version.createdAt,
          note: version.note || '',
          ...(version.jobId ? { jobId: version.jobId } : {}),
          ...(version.route ? { route: version.route } : {}),
          ...(version.error ? { error: version.error } : {}),
          ...(version.usage ? { usage: version.usage } : {}),
          ...(version.finishReason ? { finishReason: version.finishReason } : {}),
          ...(version.candidateSetId ? { candidateSetId: version.candidateSetId } : {}),
          ...(Number.isInteger(version.candidateIndex) ? { candidateIndex: version.candidateIndex } : {}),
          ...(Number.isInteger(version.candidateCount) ? { candidateCount: version.candidateCount } : {}),
          ...(Object.prototype.hasOwnProperty.call(version, 'baseVersionId') ? { baseVersionId: version.baseVersionId ?? null } : {}),
          ...(version.baseVersionKey ? { baseVersionKey: version.baseVersionKey } : {}),
          ...(version.scope ? { scope: version.scope } : {}),
          ...(version.adoptionStatus ? { adoptionStatus: version.adoptionStatus } : {}),
          ...(version.candidateSetId ? {
            candidate: {
              setId: version.candidateSetId,
              index: version.candidateIndex ?? null,
              count: version.candidateCount ?? null,
              baseVersionId: version.baseVersionId ?? null,
              baseVersionKey: version.baseVersionKey || null,
              scope: version.scope || null,
              adoptionStatus: version.adoptionStatus || 'unselected',
            },
          } : {}),
          ...(version.provenance ? { provenance: version.provenance } : {}),
          selected: chapter.selectedVersionId === version.id,
        })),
      })),
    }
  }

  async function readVersionText(workId, chapterId, versionId) {
    const read = await store.readChapterText(workId, chapterId,
      versionId && versionId !== 'current' && versionId !== 'selected' ? { versionId } : {})
    return { read, text: String(read.text || ''), versionId: read.versionId || (read.source === 'original' ? 'original' : null) }
  }

  async function diffVersions(workId, chapterId, from, to) {
    const opened = await store.getWork(workId)
    const chapter = opened.chapters.find(item => item.id === chapterId)
    if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
    const versions = chapter.versions || []
    const toId = to && to !== 'selected' && to !== 'current' ? to : (chapter.selectedVersionId || (chapter.original ? 'original' : null))
    if (!toId) throw new WorkshopError('version-required', '这一章还没有可比较的版本。')
    let fromId = from
    if (!fromId) {
      const index = versions.findIndex(item => item.id === toId)
      if (index > 0) fromId = versions[index - 1].id
      else if (index === 0 && chapter.original) fromId = 'original'
      else if (index < 0 && versions.length > 0) fromId = versions[versions.length - 1].id
      else throw new WorkshopError('version-required', '没有更早的版本可供比较。')
    }
    if (fromId === toId) throw new WorkshopError('same-version', '请选择两个不同的版本进行比较。')
    const left = await readVersionText(workId, chapterId, fromId)
    const right = await readVersionText(workId, chapterId, toId)
    const diff = diffParagraphs(left.text, right.text)
    const addedText = diff.ops.filter(op => op.type === 'insert').map(op => op.text).join('\n')
    const removedText = diff.ops.filter(op => op.type === 'delete').map(op => op.text).join('\n')
    const ops = diff.ops.slice(0, 1200).map(op => ({ type: op.type, text: clip(op.text, 2000) }))
    return {
      workId, chapterId,
      fromVersionId: left.versionId, toVersionId: right.versionId,
      fromLabel: left.versionId || '空白', toLabel: right.versionId || '空白',
      chars: { from: left.text.length, to: right.text.length },
      wordCounts: { from: countWords(left.text), to: countWords(right.text) },
      charsDelta: right.text.length - left.text.length,
      stats: diff.stats,
      ops,
      truncated: diff.ops.length > 1200,
      addedText: clip(addedText, 8000), removedText: clip(removedText, 8000),
      fromText: clip(left.text, 30000), toText: clip(right.text, 30000),
    }
  }

  /**
   * Roll back by saving the old text as a NEW immutable version and selecting
   * it. No existing version is ever removed or overwritten.
   */
  async function restoreVersion(workId, chapterId, versionId, options = {}) {
    return locks.run(`version:${workId}:${chapterId}`, async () => {
      if (!versionId) throw new WorkshopError('invalid-input', '回退需要指定要恢复的版本号（或 original）。')
      const source = await readVersionText(workId, chapterId, versionId)
      if (!source.text.trim()) throw new WorkshopError('empty-version', `版本 ${versionId} 没有正文，无法回退。`)
      const saved = await store.saveVersion(workId, chapterId, source.text, {
        kind: 'restored',
        source: 'version-rollback',
        complete: true,
        note: `回退自 ${source.versionId || versionId}：保存为新候选版本，原版本与中间版本全部保留${options.note ? `；${String(options.note).slice(0, 200)}` : ''}`,
      })
      return { restoredFrom: source.versionId || versionId, version: saved.version, chapter: saved.chapter, work: saved.work }
    })
  }

  // ---------- candidate composition ----------

  const COMPOSITION_MAX_FRAGMENTS = 200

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

  function present(value) {
    return value !== undefined && value !== null
  }

  function fragmentSpec(fragment, index) {
    if (!fragment || typeof fragment !== 'object' || Array.isArray(fragment)) {
      throw new WorkshopError('invalid-input', `fragments[${index}] 必须是对象。`)
    }
    const sourceVersionId = typeof fragment.sourceVersionId === 'string' ? fragment.sourceVersionId.trim() : ''
    if (!sourceVersionId) throw new WorkshopError('invalid-input', `fragments[${index}] 缺少 sourceVersionId。`)
    const hasStart = present(fragment.start)
    const hasEnd = present(fragment.end)
    const hasParagraphStart = present(fragment.paragraphStart)
    const hasParagraphEnd = present(fragment.paragraphEnd)
    const charMode = hasStart || hasEnd
    const paragraphMode = hasParagraphStart || hasParagraphEnd
    if (charMode && paragraphMode) {
      throw new WorkshopError('invalid-input', `fragments[${index}] 不能同时指定字号偏移与段落范围，请二选一。`)
    }
    if (charMode) {
      if (!Number.isInteger(fragment.start) || !Number.isInteger(fragment.end)) {
        throw new WorkshopError('invalid-input', `fragments[${index}] 的字号偏移 start/end 必须同时提供且为整数。`)
      }
      if (fragment.start < 0 || fragment.end <= fragment.start) {
        throw new WorkshopError('composition-range-invalid', `fragments[${index}] 的字号范围不合法（需 0 ≤ start < end）。`)
      }
      return { sourceVersionId, mode: 'chars', start: fragment.start, end: fragment.end }
    }
    if (paragraphMode) {
      if (!Number.isInteger(fragment.paragraphStart) || !Number.isInteger(fragment.paragraphEnd)) {
        throw new WorkshopError('invalid-input', `fragments[${index}] 的 paragraphStart/paragraphEnd 必须同时提供且为整数。`)
      }
      if (fragment.paragraphStart < 1 || fragment.paragraphEnd < fragment.paragraphStart) {
        throw new WorkshopError('composition-range-invalid', `fragments[${index}] 的段落范围不合法（需 1 ≤ paragraphStart ≤ paragraphEnd）。`)
      }
      return { sourceVersionId, mode: 'paragraphs', paragraphStart: fragment.paragraphStart, paragraphEnd: fragment.paragraphEnd }
    }
    return { sourceVersionId, mode: 'full' }
  }

  async function planComposition(workId, chapterId, input = {}) {
    const opened = await store.getWork(workId)
    const chapter = opened.chapters.find(item => item.id === chapterId)
    if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
    const rawFragments = input?.fragments
    if (!Array.isArray(rawFragments) || rawFragments.length === 0) {
      throw new WorkshopError('invalid-input', '组合至少需要一个片段（fragments）。')
    }
    if (rawFragments.length > COMPOSITION_MAX_FRAGMENTS) {
      throw new WorkshopError('invalid-input', `一次最多组合 ${COMPOSITION_MAX_FRAGMENTS} 个片段。`)
    }
    const rawSeparator = input.separator === undefined || input.separator === null ? '\n\n' : input.separator
    if (typeof rawSeparator !== 'string') throw new WorkshopError('invalid-input', 'separator 必须是字符串。')
    if (rawSeparator.length > 2000) throw new WorkshopError('invalid-input', '分隔符不能超过 2000 个字符。')
    const separator = normalizeText(rawSeparator)

    let candidateSetId = ''
    if (present(input.candidateSetId) && input.candidateSetId !== '') {
      if (typeof input.candidateSetId !== 'string') throw new WorkshopError('invalid-input', 'candidateSetId 必须是字符串。')
      candidateSetId = input.candidateSetId.trim()
      if (candidateSetId) {
        let setJob = null
        try { setJob = await store.readJob(workId, candidateSetId) } catch { setJob = null }
        if (!setJob || setJob.mode !== 'candidates' || setJob.workId !== workId) {
          throw new WorkshopError('candidate-set-not-found', `找不到候选集：${candidateSetId}`)
        }
      }
    }

    const specs = rawFragments.map((fragment, index) => fragmentSpec(fragment, index))
    const versionCache = new Map()
    async function loadVersion(versionId, fragmentIndex) {
      if (versionCache.has(versionId)) return versionCache.get(versionId)
      let read
      try {
        read = await store.readChapterText(workId, chapterId, { versionId })
      } catch (error) {
        if (error instanceof WorkshopError) throw error
        throw new WorkshopError('version-unreadable', `无法读取版本 ${versionId}：${errorText(error)}`)
      }
      if (read.source !== 'version' || !read.version) throw new WorkshopError('version-not-found', `章节没有版本：${versionId}`)
      if (read.version.complete === false || read.version.kind === 'generated-partial') {
        throw new WorkshopError('version-incomplete', `fragments[${fragmentIndex}] 的版本 ${versionId} 不完整（残稿不能用于组合）；请选择完整版本。`)
      }
      const value = { versionId, meta: read.version, text: normalizeText(read.text || ''), paragraphs: null }
      versionCache.set(versionId, value)
      return value
    }

    const fragments = []
    const texts = []
    const rangesByVersion = new Map()
    for (let i = 0; i < specs.length; i += 1) {
      const spec = specs[i]
      const loaded = await loadVersion(spec.sourceVersionId, i)
      let start
      let end
      let range
      if (spec.mode === 'chars') {
        if (spec.end > loaded.text.length) {
          throw new WorkshopError('composition-range-invalid', `fragments[${i}] 的字号范围 ${spec.start}–${spec.end} 超出 ${spec.sourceVersionId} 的正文长度 ${loaded.text.length}。`)
        }
        start = spec.start
        end = spec.end
        range = { type: 'chars', start, end }
      } else if (spec.mode === 'paragraphs') {
        if (!loaded.paragraphs) loaded.paragraphs = paragraphEntries(loaded.text)
        const total = loaded.paragraphs.length
        if (spec.paragraphEnd > total) {
          throw new WorkshopError('composition-range-invalid', `fragments[${i}] 的段落范围 ${spec.paragraphStart}–${spec.paragraphEnd} 超出 ${spec.sourceVersionId} 的非空段落总数 ${total}。`)
        }
        const first = loaded.paragraphs[spec.paragraphStart - 1]
        const last = loaded.paragraphs[spec.paragraphEnd - 1]
        if (!first || !last) {
          throw new WorkshopError('composition-range-invalid', `fragments[${i}] 的段落范围无法定位。`)
        }
        start = first.start
        end = last.end
        range = { type: 'paragraphs', start, end, paragraphStart: spec.paragraphStart, paragraphEnd: spec.paragraphEnd }
      } else {
        if (!loaded.text.length) throw new WorkshopError('composition-fragment-empty', `版本 ${spec.sourceVersionId} 没有正文，不能作为片段。`)
        start = 0
        end = loaded.text.length
        range = { type: 'full', start, end }
      }
      const text = loaded.text.slice(start, end)
      if (!text.trim()) {
        throw new WorkshopError('composition-fragment-empty', `fragments[${i}] 选到的内容为空（或只有空白），无法组合。`)
      }
      const list = rangesByVersion.get(spec.sourceVersionId) || []
      list.push({ start, end, index: i + 1 })
      rangesByVersion.set(spec.sourceVersionId, list)
      fragments.push({
        index: i + 1,
        sourceVersionId: spec.sourceVersionId,
        versionKind: loaded.meta.kind || 'manual',
        versionSource: loaded.meta.source || '',
        ...(loaded.meta.candidateSetId ? { candidateSetId: loaded.meta.candidateSetId } : {}),
        ...(Number.isInteger(loaded.meta.candidateIndex) ? { candidateIndex: loaded.meta.candidateIndex } : {}),
        adoptionStatus: loaded.meta.adoptionStatus || null,
        mode: range.type,
        start,
        end,
        ...(range.type === 'paragraphs' ? { paragraphStart: range.paragraphStart, paragraphEnd: range.paragraphEnd } : {}),
        range: { ...range, chars: end - start },
        chars: end - start,
        wordCount: countWords(text),
      })
      texts.push(text)
    }

    for (const [versionId, list] of rangesByVersion) {
      const sorted = list.slice().sort((a, b) => a.start - b.start || a.end - b.end)
      for (let i = 1; i < sorted.length; i += 1) {
        if (sorted[i].start < sorted[i - 1].end) {
          throw new WorkshopError('composition-fragments-overlap', `版本 ${versionId} 的片段 ${sorted[i - 1].index} 与片段 ${sorted[i].index} 范围重叠；请调整选段。`)
        }
      }
    }

    const seams = []
    for (let i = 0; i < texts.length - 1; i += 1) {
      seams.push({
        index: i + 1,
        fromFragmentIndex: i + 1,
        toFragmentIndex: i + 2,
        fromVersionId: fragments[i].sourceVersionId,
        toVersionId: fragments[i + 1].sourceVersionId,
        fromRange: fragments[i].range,
        toRange: fragments[i + 1].range,
        separator,
        boundary: {
          fromTail: texts[i].slice(-24),
          toHead: texts[i + 1].slice(0, 24),
        },
      })
    }
    const text = texts.join(separator)
    const stats = {
      fragmentCount: fragments.length,
      chars: text.length,
      wordCount: countWords(text),
      fragmentChars: fragments.reduce((sum, item) => sum + item.chars, 0),
      separatorChars: separator.length * Math.max(0, fragments.length - 1),
    }
    return {
      workId,
      chapterId,
      candidateSetId: candidateSetId || null,
      fragments,
      order: fragments.map(item => item.sourceVersionId),
      separator,
      seams,
      stats,
      text,
    }
  }

  /** Read-only: resolve fragments and show the composed text/seams without saving. */
  async function previewComposition(workId, chapterId, input = {}) {
    return await planComposition(workId, chapterId, input)
  }

  /**
   * Save an author-ordered composition as a NEW immutable version. It is never
   * selected automatically (`select: false`), never touches memory, and keeps
   * every source/candidate version intact. Provenance records each fragment's
   * source version, exact range, order, separator and adjacent seams.
   */
  async function composeCandidates(workId, chapterId, input = {}) {
    return locks.run(`version:${workId}:${chapterId}`, async () => {
      const plan = await planComposition(workId, chapterId, input)
      const note = typeof input.note === 'string' && input.note.trim()
        ? input.note.trim().slice(0, 500)
        : `作者组合自 ${plan.fragments.length} 个片段（按指定顺序）`
      const provenance = {
        fragments: plan.fragments,
        order: plan.order,
        separator: plan.separator,
        ...(plan.candidateSetId ? { candidateSetId: plan.candidateSetId } : {}),
        seams: plan.seams,
      }
      const saved = await store.saveVersion(workId, chapterId, plan.text, {
        kind: 'composed',
        source: 'candidate-composition',
        complete: true,
        select: false,
        note,
        adoptionStatus: 'unselected',
        provenance,
      })
      return {
        ...plan,
        version: saved.version,
        versionId: saved.version.id,
        selected: saved.selected === true,
        selectedVersionId: saved.selectedVersionId || null,
        selectionReason: saved.selectionReason || null,
        chapter: saved.chapter,
        work: saved.work,
      }
    })
  }

  // ---------- backup ----------

  async function backup(workId, options = {}) {
    return locks.run(`backup:${workId}`, async () => {
      const opened = await store.getWork(workId)
      const at = nowIso()
      const backupId = stamp()
      const target = join(backupsRoot, workId, backupId)
      await mkdir(target, { recursive: true })
      const workDir = store.workDir(workId)
      const copied = []
      for (const file of ['work.json', 'chapters.json', 'feedback.json', 'snapshots.json']) {
        const src = join(workDir, file)
        if (await pathExists(src)) {
          await cp(src, join(target, file))
          copied.push(file)
        }
      }
      for (const dirName of ['planning', 'memory', 'notes', 'versions', 'checks', 'reviews', 'cover', 'stats']) {
        const src = join(workDir, dirName)
        if (await pathExists(src)) {
          await cp(src, join(target, dirName), { recursive: true })
          copied.push(`${dirName}/`)
        }
      }
      const stats = await dirStats(target)
      const manifest = {
        schemaVersion: 1,
        backupId,
        workId,
        title: opened.work.title,
        at,
        note: typeof options.note === 'string' ? options.note.trim().slice(0, 300) : '',
        copied,
        files: stats.files,
        bytes: stats.bytes,
      }
      await writeJsonAtomic(join(target, 'manifest.json'), manifest)
      return { ...manifest, dir: target, relative: `backups/${workId}/${backupId}` }
    })
  }

  async function listBackups(workId) {
    let names = []
    try { names = (await readdir(join(backupsRoot, workId), { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => entry.name) } catch { return { workId, backups: [] } }
    const backups = []
    for (const name of names.sort().reverse()) {
      const manifest = await readJson(join(backupsRoot, workId, name, 'manifest.json'), null).catch(() => null)
      if (manifest) backups.push({ backupId: manifest.backupId || name, at: manifest.at, note: manifest.note || '', files: manifest.files, bytes: manifest.bytes, relative: `backups/${workId}/${name}` })
    }
    return { workId, backups }
  }

  // ---------- reading exports (TXT / MD / DOCX / EPUB) ----------

  async function exportWork(workId, options = {}) {
    const format = ['txt', 'md', 'docx', 'epub'].includes(options.format) ? options.format : 'txt'
    const scope = options.scope === 'original' ? 'original' : 'selected'
    const opened = await store.getWork(workId)
    const wanted = Array.isArray(options.chapterIds) && options.chapterIds.length > 0 ? new Set(options.chapterIds) : null
    const ordered = opened.chapters.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    const chapters = []
    for (const chapter of ordered) {
      if (wanted && !wanted.has(chapter.id)) continue
      let text = ''
      let versionId = null
      try {
        const read = await store.readChapterText(workId, chapter.id, scope === 'original' ? { versionId: 'original' } : {})
        text = String(read.text || '').trim()
        versionId = read.versionId || (read.source === 'original' ? 'original' : null)
      } catch {
        continue
      }
      if (!text) continue
      chapters.push({ chapterId: chapter.id, title: chapter.title, versionId, chars: text.length, text })
    }
    if (chapters.length === 0) throw new WorkshopError('export-empty', scope === 'original' ? '没有可导出的原文。' : '还没有可导出的正文。')
    const rendered = buildReadingExport({
      format,
      title: opened.work.title,
      author: opened.work.author || '',
      language: 'zh-CN',
      scope,
      chapters,
    })
    const extension = rendered.extension || format
    const fileName = `${backupStamp()}.${extension}`
    const dir = join(exportsRoot, workId)
    await mkdir(dir, { recursive: true })
    const file = join(dir, fileName)
    await writeFile(file, rendered.buffer)
    const result = {
      workId, format, scope, file, relative: `exports/${workId}/${fileName}`,
      chars: format === 'txt' || format === 'md' ? String(rendered.text ?? '').length : chapters.reduce((sum, item) => sum + item.chars, 0),
      chapters: chapters.length, mime: rendered.mime, extension,
      warnings: Array.isArray(rendered.warnings) ? rendered.warnings : [],
      styleNote: rendered.styleNote || '',
      sha256: sha(rendered.buffer), at: nowIso(),
    }
    if (format === 'txt' || format === 'md') result.text = String(rendered.text ?? '')
    else { result.base64 = rendered.buffer.toString('base64'); result.bytes = rendered.buffer.length }
    return result
  }

  function backupStamp() {
    return new Date().toISOString().replace(/[:.]/g, '-') + '_' + Math.random().toString(36).slice(2, 6)
  }

  // ---------- full backup / restore copy ----------

  async function fullBackup(workId, options = {}) {
    return backups().fullBackup(workId, options)
  }

  async function listFullBackups(workId) {
    return backups().listFullBackups(workId)
  }

  async function previewRestore(backupId, options = {}) {
    return backups().previewRestore(backupId, options)
  }

  async function restoreBackupCopy(backupId, options = {}) {
    return backups().restoreCopy(backupId, options)
  }

  // ---------- optional work-level Git snapshots ----------

  async function ensureRepo(workId) {
    const dir = snapshotDir(workId)
    await mkdir(dir, { recursive: true })
    if (!(await pathExists(join(dir, '.git')))) {
      await runGit(['init', '-q'], dir)
      await runGit(['config', 'user.name', 'Novel Workshop'], dir)
      await runGit(['config', 'user.email', 'novel-workshop@local'], dir)
      await runGit(['config', 'core.autocrlf', 'false'], dir)
    }
    return dir
  }

  async function enableSnapshots(workId, enabled = true) {
    return locks.run(`git:${workId}`, async () => {
      await store.getWork(workId)
      const config = await readSnapshotConfig(workId)
      if (enabled) {
        const git = await gitAvailable()
        if (!git.available) throw new WorkshopError('git-unavailable', `启用作品快照需要本机 Git CLI：${git.error || '未找到 git'}`)
        await ensureRepo(workId)
        config.enabled = true
        config.createdAt = config.createdAt || nowIso()
      } else {
        config.enabled = false
      }
      await writeSnapshotConfig(workId, config)
      return snapshotStatus(workId)
    })
  }

  async function snapshotStatus(workId) {
    const config = await readSnapshotConfig(workId)
    const git = await gitAvailable()
    const dir = snapshotDir(workId)
    const initialized = await pathExists(join(dir, '.git'))
    let commitCount = 0
    let lastLog = null
    if (git.available && initialized) {
      try {
        const count = (await runGit(['rev-list', '--count', 'HEAD'], dir)).trim()
        commitCount = Number(count) || 0
        lastLog = (await runGit(['log', '-1', '--pretty=format:%H%x1f%h%x1f%aI%x1f%s'], dir)).trim()
      } catch {}
    }
    return {
      workId,
      enabled: config.enabled,
      createdAt: config.createdAt,
      lastSnapshotAt: config.lastSnapshotAt,
      lastCommit: config.lastCommit,
      git,
      dir,
      initialized,
      commitCount,
      lastLog: lastLog ? parseLogLine(lastLog) : null,
    }
  }

  function parseLogLine(line) {
    const [hash, shortHash, date, subject] = String(line).split('\x1f')
    return { hash: hash || '', shortHash: shortHash || '', date: date || '', subject: subject || '' }
  }

  async function snapshotMaterials(workId) {
    const opened = await store.getWork(workId)
    const workDir = store.workDir(workId)
    const material = {}
    material['work.json'] = {
      schemaVersion: 1,
      id: opened.work.id,
      title: opened.work.title,
      author: opened.work.author || '',
      kind: opened.work.kind,
      synopsis: opened.work.synopsis || '',
      storyRequirements: opened.work.storyRequirements || '',
      notes: opened.work.notes || '',
      createdAt: opened.work.createdAt,
      updatedAt: opened.work.updatedAt,
    }
    let blueprintState = null
    try {
      blueprintState = await blueprint.getState(workId, { includeTrialText: false, proposalLimit: 120, trialLimit: 80 })
    } catch (error) {
      material['blueprint-error.txt'] = errorText(error, '蓝图读取失败')
    }
    if (blueprintState) {
      material['blueprint.json'] = {
        blueprint: blueprintState.blueprint,
        approvals: blueprintState.approvals,
        approvalHistory: blueprintState.approvalHistory,
        proposals: blueprintState.proposals,
        discussions: blueprintState.discussions,
        revision: blueprintState.revision,
      }
    }
    try { material['memory.json'] = await memory.readMemory(workId) } catch {}
    try {
      const items = await knowledge.list({ workId, includeDisabled: true })
      material['knowledge.json'] = { items: items.filter(item => item.scope === 'work' && item.workId === workId && item.status !== 'disabled') }
    } catch {}
    const feedback = await readJson(join(workDir, 'feedback.json'), null).catch(() => null)
    if (feedback) material['feedback.json'] = feedback

    const chapterMetas = []
    const chapterTexts = {}
    const skippedOriginals = []
    for (const chapter of opened.chapters.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
      const meta = { id: chapter.id, order: chapter.order, title: chapter.title, goal: chapter.goal || '', selectedVersionId: chapter.selectedVersionId || null }
      if (chapter.selectedVersionId) {
        try {
          const read = await store.readChapterText(workId, chapter.id)
          const text = String(read.text || '')
          if (text.trim()) {
            chapterTexts[`chapters/${chapter.id}.md`] = text
            meta.versionId = read.versionId || chapter.selectedVersionId
            meta.chars = text.length
            meta.file = `chapters/${chapter.id}.md`
          }
        } catch {}
      } else if (chapter.original) {
        skippedOriginals.push(chapter.id)
      }
      chapterMetas.push(meta)
    }
    material['chapters.json'] = { chapters: chapterMetas, skippedOriginals }
    material['manifest.json'] = {
      schemaVersion: 1,
      workId,
      title: opened.work.title,
      // Stable between content changes so an unchanged snapshot does not
      // create a new commit merely because "now" moved.
      asOf: opened.work.updatedAt || opened.work.createdAt || '',
      chapters: chapterMetas,
      excluded: ['source/ 原书全文', '旧正文版本（仅保存当前选中稿）', '模型与用量配置', 'jobs/日志/快照仓库自身'],
      skippedOriginals,
    }
    return { material, chapterTexts, chapterMetas, work: opened.work }
  }

  async function snapshot(workId, options = {}) {
    return locks.run(`git:${workId}`, async () => {
      const config = await readSnapshotConfig(workId)
      if (!config.enabled) throw new WorkshopError('snapshots-disabled', '这部作品尚未启用作品快照。请先由作者启用快照。')
      const git = await gitAvailable()
      if (!git.available) throw new WorkshopError('git-unavailable', `本机 Git 不可用：${git.error || ''}`)
      const dir = await ensureRepo(workId)
      const { material, chapterTexts, chapterMetas, work } = await snapshotMaterials(workId)
      // Rewrite tracked material. Only current selected chapter texts are kept;
      // source/, old versions and private settings never enter this repo.
      const chaptersDir = join(dir, 'chapters')
      await rm(chaptersDir, { recursive: true, force: true })
      await mkdir(chaptersDir, { recursive: true })
      for (const [relative, content] of Object.entries({ ...material, ...chapterTexts })) {
        if (!relative.endsWith('.json') && !relative.endsWith('.md') && !relative.endsWith('.txt')) continue
        const target = join(dir, relative)
        await mkdir(join(target, '..'), { recursive: true })
        await writeFile(target, typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`, 'utf8')
      }
      await writeFile(join(dir, '.gitignore'), [
        '# Novel Workshop snapshot repo (local, optional). Material files are rewritten on each snapshot.',
        '*.tmp', '*.log', '',
      ].join('\n'), 'utf8')
      await runGit(['add', '-A'], dir)
      let changed = true
      try { await runGit(['diff', '--cached', '--quiet'], dir); changed = false } catch { changed = true }
      let head = ''
      try { head = (await runGit(['rev-parse', '--short', 'HEAD'], dir)).trim() } catch {}
      const at = nowIso()
      if (!changed && head) {
        config.lastSnapshotAt = at
        config.lastCommit = head
        await writeSnapshotConfig(workId, config)
        return { committed: false, noChanges: true, commit: head, shortCommit: head, at, chapters: chapterMetas.length, title: work.title }
      }
      const message = String(options.message || '').trim().slice(0, 300) || `快照 ${at.slice(0, 19).replace('T', ' ')} UTC · ${work.title}`
      await runGit(['commit', '-q', '-m', message], dir)
      const full = (await runGit(['rev-parse', 'HEAD'], dir)).trim()
      const short = (await runGit(['rev-parse', '--short', 'HEAD'], dir)).trim()
      config.lastSnapshotAt = at
      config.lastCommit = short
      await writeSnapshotConfig(workId, config)
      return { committed: true, noChanges: false, commit: full, shortCommit: short, message, at, chapters: chapterMetas.length, title: work.title }
    })
  }

  async function snapshotLog(workId, options = {}) {
    const config = await readSnapshotConfig(workId)
    const dir = snapshotDir(workId)
    if (!(await pathExists(join(dir, '.git')))) return { workId, enabled: config.enabled, commits: [] }
    const limit = Math.max(1, Math.min(100, Number(options.limit) || 20))
    let raw = ''
    try { raw = await runGit(['log', `-n${limit}`, '--pretty=format:%H%x1f%h%x1f%aI%x1f%s'], dir) } catch { return { workId, enabled: config.enabled, commits: [] } }
    const commits = raw.split('\n').map(line => line.trim()).filter(Boolean).map(parseLogLine)
    return { workId, enabled: config.enabled, commits }
  }

  async function snapshotDiff(workId, from, to) {
    if (!HASH_RE.test(String(from || '')) || !HASH_RE.test(String(to || ''))) throw new WorkshopError('invalid-input', '快照对比需要 from / to 两个提交哈希。')
    const dir = snapshotDir(workId)
    if (!(await pathExists(join(dir, '.git')))) throw new WorkshopError('snapshots-unavailable', '这部作品还没有作品快照仓库。')
    const statText = await runGit(['diff', '--stat', from, to], dir)
    const names = await runGit(['diff', '--name-status', from, to], dir)
    if (!statText.trim()) return { workId, from, to, stat: '', files: [], patch: '', note: '两个快照之间没有文件差异。' }
    const patch = await runGit(['diff', '--no-color', '-U2', from, to], dir)
    return {
      workId, from, to,
      stat: statText.trim(),
      files: names.split('\n').map(line => line.trim()).filter(Boolean),
      patch: clip(patch, 24000),
      patchTruncated: patch.length > 24000,
    }
  }

  async function restoreSnapshot(workId, hash, options = {}) {
    return locks.run(`git:${workId}`, async () => {
      if (!HASH_RE.test(String(hash || ''))) throw new WorkshopError('invalid-input', '快照恢复需要有效的提交哈希。')
      const dir = snapshotDir(workId)
      if (!(await pathExists(join(dir, '.git')))) throw new WorkshopError('snapshots-unavailable', '这部作品还没有作品快照仓库。')
      let exists = true
      try { await runGit(['cat-file', '-e', `${hash}^{commit}`], dir) } catch { exists = false }
      if (!exists) throw new WorkshopError('snapshot-not-found', `找不到快照提交：${hash}`)
      const opened = await store.getWork(workId)
      const only = typeof options.chapterId === 'string' && options.chapterId.trim() ? options.chapterId.trim() : ''
      const restored = []
      const skipped = []
      const chapters = opened.chapters.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      for (const chapter of chapters) {
        if (only && chapter.id !== only) continue
        let text = ''
        try { text = await runGit(['show', `${hash}:chapters/${chapter.id}.md`], dir) } catch { continue }
        text = String(text || '').replace(/\r\n?/g, '\n')
        if (!text.trim()) continue
        let current = ''
        try { current = String((await store.readChapterText(workId, chapter.id)).text || '').replace(/\r\n?/g, '\n') } catch {}
        if (current === text) {
          skipped.push({ chapterId: chapter.id, reason: '内容与当前选中版本一致' })
          continue
        }
        const saved = await store.saveVersion(workId, chapter.id, text, {
          kind: 'snapshot-restore',
          source: 'workspace-snapshot',
          complete: true,
          note: `从作品快照 ${String(hash).slice(0, 7)} 恢复为新候选版本（原版本与中间版本全部保留，活动书稿未被重置）`,
        })
        restored.push({ chapterId: chapter.id, versionId: saved.version.id, chars: saved.version.chars })
      }
      if (restored.length === 0 && skipped.length === 0) {
        throw new WorkshopError('snapshot-empty', '这个快照没有可恢复的章节正文（快照只保存当时选中的正文，不跟踪导入原书全文）。')
      }
      return { workId, commit: hash, restored, skipped }
    })
  }

  return {
    listVersions,
    previewComposition,
    composeCandidates,
    diffVersions,
    restoreVersion,
    backup,
    listBackups,
    fullBackup,
    listFullBackups,
    previewRestore,
    restoreBackupCopy,
    exportWork,
    gitAvailable,
    enableSnapshots,
    snapshotStatus,
    snapshot,
    snapshotLog,
    snapshotDiff,
    restoreSnapshot,
    readSnapshotConfig,
    _snapshotDir: snapshotDir,
  }
}
