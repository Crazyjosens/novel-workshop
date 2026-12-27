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
import { KeyedMutex, nowIso, readJson, readTextIfExists, writeJsonAtomic } from './util.js'

const HASH_RE = /^[0-9a-f]{7,40}$/i

function sha(value) {
  return createHash('sha256').update(String(value || '')).digest('hex')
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
    const chapters = chapterId ? opened.chapters.filter(item => item.id === chapterId) : opened.chapters
    if (chapterId && chapters.length === 0) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
    return {
      workId,
      chapters: chapters.map(chapter => ({
        chapterId: chapter.id,
        title: chapter.title,
        selectedVersionId: chapter.selectedVersionId || null,
        hasOriginal: Boolean(chapter.original),
        versions: (chapter.versions || []).map(version => ({
          id: version.id,
          kind: version.kind || 'manual',
          source: version.source || '',
          complete: version.complete !== false,
          chars: version.chars,
          createdAt: version.createdAt,
          note: version.note || '',
          ...(version.jobId ? { jobId: version.jobId } : {}),
          ...(version.route ? { route: version.route } : {}),
          ...(version.error ? { error: version.error } : {}),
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
      for (const dirName of ['planning', 'memory', 'versions', 'checks', 'reviews']) {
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

  // ---------- TXT / MD export ----------

  async function exportWork(workId, options = {}) {
    const format = options.format === 'md' ? 'md' : 'txt'
    const scope = options.scope === 'original' ? 'original' : 'selected'
    const opened = await store.getWork(workId)
    const wanted = Array.isArray(options.chapterIds) && options.chapterIds.length > 0 ? new Set(options.chapterIds) : null
    const ordered = opened.chapters.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    const parts = []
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
      chapters.push({ chapterId: chapter.id, title: chapter.title, versionId, chars: text.length })
      if (format === 'md') parts.push(`## ${chapter.title}\n\n${text}`)
      else parts.push(`${chapter.title}\n\n${text}`)
    }
    if (parts.length === 0) throw new WorkshopError('export-empty', scope === 'original' ? '没有可导出的原文。' : '还没有可导出的正文。')
    const titleLine = format === 'md' ? `# ${opened.work.title}` : opened.work.title
    const header = `${titleLine}${opened.work.author ? `\n作者：${opened.work.author}` : ''}\n\n`
    const body = header + parts.join(format === 'md' ? '\n\n' : '\n\n') + '\n'
    const fileName = `${backupStamp()}.${format}`
    const dir = join(exportsRoot, workId)
    await mkdir(dir, { recursive: true })
    const file = join(dir, fileName)
    await writeFile(file, body, 'utf8')
    return {
      workId, format, scope, file, relative: `exports/${workId}/${fileName}`,
      chars: body.length, chapters: chapters.length, text: body,
      sha256: sha(body), at: nowIso(),
    }
  }

  function backupStamp() {
    return new Date().toISOString().replace(/[:.]/g, '-') + '_' + Math.random().toString(36).slice(2, 6)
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
    diffVersions,
    restoreVersion,
    backup,
    listBackups,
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
