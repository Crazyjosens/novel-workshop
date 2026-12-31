/**
 * Full work backup and restored-copy support.
 *
 * Full backups live under dataRoot/full-backups/<backupId>/ and stay separate
 * from the ordinary lightweight backups (dataRoot/backups) and optional
 * per-work Git snapshots (dataRoot/snapshots). A full backup contains:
 *   manifest.json
 *   payload/work/...                 snapshot of the work directory (no jobs/)
 *   payload/knowledge-related.json   related apprentice knowledge entries
 *
 * Restoring never overwrites an existing work. It writes a brand-new work id
 * with fresh knowledge ids for copied entries (or reuses existing general ids)
 * and sanitizes runtime fields so nothing resumes automatically. No model,
 * analysis, review, practice, batch or memory service is invoked here.
 */
import { createHash, randomBytes } from 'node:crypto'
import { access, copyFile, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WorkshopError } from './errors.js'
import { KeyedMutex, ensureDir, nowIso, randomShortId, readJson, writeJsonAtomic } from './util.js'

export const FULL_BACKUP_KIND = 'novel-workshop-full-backup'
export const FULL_BACKUP_SCHEMA_VERSION = 1
export const FULL_BACKUP_FORMAT_VERSION = 1

const BACKUPS_DIR_NAME = 'full-backups'
const WORK_ID_RE = /^w_[a-z0-9_]+$/
const BACKUP_ID_RE = /^fb_[a-z0-9_]+$/
const KNOWLEDGE_ID_RE = /^k_[a-z0-9]+_[a-z0-9]+$/i
const SHARED_MODES = Object.freeze(['copy', 'reuse', 'skip'])
const MODE_LABELS = Object.freeze({
  copy: '复制为独立经验条目',
  reuse: '复用全局库已有通用经验',
  skip: '不恢复经验条目（引用标记缺失）',
})
const MISSING = Symbol('missing-knowledge-reference')
const EXCLUDED_TOP_DIRS = new Set(['jobs'])
const PATHS = Object.freeze({
  knowledge: 'payload/knowledge-related.json',
  workPrefix: 'payload/work/',
})

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

function toPosix(value) {
  return String(value).split(sep).join('/')
}

function errorText(error) {
  return error instanceof Error ? (error.message || String(error)) : String(error)
}

async function pathExists(target) {
  try {
    await access(target)
    return true
  } catch {
    return false
  }
}

function backupCorrupt(backupId, detail) {
  return new WorkshopError('backup-corrupt', `完整备份已损坏或不完整（${backupId}）：${detail}`)
}

function utcBackupTag(date = new Date()) {
  return date.toISOString().replace(/[-:.]/g, '').toLowerCase()
}

function cleanNote(value) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new WorkshopError('invalid-input', '备份备注必须是字符串。')
  return value.trim().slice(0, 500)
}

function cleanTitleOption(value) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new WorkshopError('invalid-input', '副本标题必须是字符串。')
  return value.trim().slice(0, 120)
}

function normalizeSharedMode(value) {
  const mode = value === undefined || value === null || value === '' ? 'copy' : value
  if (!SHARED_MODES.includes(mode)) {
    throw new WorkshopError('invalid-input', '共享经验处理方式只能是 copy（复制）、reuse（复用已有通用经验）或 skip（不恢复）。')
  }
  return mode
}

let cachedAppVersion = null
async function readAppVersion() {
  if (cachedAppVersion !== null) return cachedAppVersion
  try {
    const file = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'package.json')
    const pkg = JSON.parse(await readFile(file, 'utf8'))
    cachedAppVersion = typeof pkg?.version === 'string' ? pkg.version : ''
  } catch {
    cachedAppVersion = ''
  }
  return cachedAppVersion
}

async function allocateBackupId(root) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const id = `fb_${utcBackupTag()}_${randomBytes(2).toString('hex')}`
    if (!(await pathExists(join(root, id)))) return id
  }
  throw new WorkshopError('backup-failed', '无法分配完整备份 ID，请重试。')
}

async function allocateWorkId(worksDir) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const id = `w_${Date.now().toString(36)}_${randomShortId(3)}`
    if (WORK_ID_RE.test(id) && !(await pathExists(join(worksDir, id)))) return id
  }
  throw new WorkshopError('restore-failed', '无法分配新作品 ID，请重试。')
}

// ---------------------------------------------------------------------------
// Backup
// ---------------------------------------------------------------------------

async function walkWorkDir(root, rel = '', files = [], dirs = []) {
  let entries
  try {
    entries = await readdir(rel ? join(root, rel) : root, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') return { files, dirs }
    throw error
  }
  entries.sort((left, right) => left.name.localeCompare(right.name))
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue
    const childRel = rel ? `${rel}/${entry.name}` : entry.name
    if (!rel && EXCLUDED_TOP_DIRS.has(entry.name)) continue
    if (entry.isDirectory()) {
      dirs.push(childRel)
      await walkWorkDir(root, childRel, files, dirs)
    } else if (entry.isFile()) {
      // writeJsonAtomic temp files can be left behind by an interrupted write.
      if (entry.name.endsWith('.tmp')) continue
      files.push(childRel)
    }
  }
  return { files, dirs }
}

function knowledgeLibraryOf(raw) {
  if (Array.isArray(raw)) return { items: raw, deletedKeys: [] }
  return {
    items: Array.isArray(raw?.items) ? raw.items : [],
    deletedKeys: Array.isArray(raw?.deletedKeys) ? raw.deletedKeys : [],
  }
}

function primaryWorkIdOf(item) {
  if (!isObject(item)) return ''
  if (item.scope === 'work') return typeof item.workId === 'string' ? item.workId : ''
  if (typeof item.workId === 'string' && item.workId) return item.workId
  if (isObject(item.source) && typeof item.source.workId === 'string' && item.source.workId) return item.source.workId
  return ''
}

function isExternalPrimary(item, workId) {
  const primary = primaryWorkIdOf(item)
  return Boolean(primary && primary !== workId)
}

/**
 * Related knowledge for a work: its own work-scoped entries, plus general
 * entries whose scope context, source, evidence or comparison evidence points
 * at the work id. Matching is by id only, never by name.
 */
function isKnowledgeRelatedToWork(item, workId) {
  if (!isObject(item) || typeof item.id !== 'string') return false
  if (item.scope === 'work' && item.workId === workId) return true
  if (item.workId === workId) return true
  if (isObject(item.source) && item.source.workId === workId) return true
  if (Array.isArray(item.evidence) && item.evidence.some(entry => isObject(entry) && entry.workId === workId)) return true
  const comparison = item.comparison
  if (isObject(comparison)) {
    if (Array.isArray(comparison.comparedWorks) && comparison.comparedWorks.some(entry => isObject(entry) && entry.workId === workId)) return true
    if (Array.isArray(comparison.evidence) && comparison.evidence.some(entry => isObject(entry) && entry.workId === workId)) return true
    if (Array.isArray(comparison.paths) && comparison.paths.some(entry => isObject(entry) && Array.isArray(entry.workIds) && entry.workIds.includes(workId))) return true
  }
  return false
}

// ---------------------------------------------------------------------------
// Knowledge restore planning (shared by preview and restore)
// ---------------------------------------------------------------------------

function deterministicKnowledgeId(backupId, sourceId, usedIds) {
  for (let salt = 0; salt < 500; salt += 1) {
    const digest = sha256(`${backupId}|${sourceId}|${salt}`)
    const id = `k_r${digest.slice(0, 6)}_${digest.slice(6, 18)}`
    if (!usedIds.has(id)) return id
  }
  const fallback = `k_r${randomBytes(2).toString('hex')}_${randomBytes(4).toString('hex')}`
  usedIds.add(fallback)
  return fallback
}

function buildKnowledgePlan({ mode, relatedItems, libraryItems, deletedKeys, backupId, sourceWorkId, preview }) {
  const libraryById = new Map(libraryItems.filter(isObject).map(item => [item.id, item]))
  const libraryIds = new Set(libraryById.keys())
  const deletedSet = new Set(Array.isArray(deletedKeys) ? deletedKeys : [])
  const usedIds = new Set(libraryIds)
  for (const item of relatedItems) usedIds.add(item.id)
  const entries = []
  const mapping = new Map()
  const warnings = []
  const seenIds = new Set()
  const generalNames = new Map()
  for (const item of libraryItems) {
    if (!isObject(item) || item.scope !== 'general') continue
    const key = `${String(item.name || '').trim()}::${String(item.dimension || '其他').trim()}`
    if (!generalNames.has(key)) generalNames.set(key, [])
    generalNames.get(key).push(item)
  }
  for (const sourceItem of relatedItems) {
    if (!isObject(sourceItem) || typeof sourceItem.id !== 'string' || !sourceItem.id) continue
    if (seenIds.has(sourceItem.id)) continue
    seenIds.add(sourceItem.id)
    const sourceId = sourceItem.id
    const name = String(sourceItem.name || '')
    const scope = sourceItem.scope === 'work' ? 'work' : 'general'
    const status = typeof sourceItem.status === 'string' ? sourceItem.status : ''
    const external = isExternalPrimary(sourceItem, sourceWorkId)
    if (mode === 'skip') {
      entries.push({ sourceId, name, scope, status, action: 'skip', targetId: null, reason: '按所选方式不恢复经验条目' })
      mapping.set(sourceId, { action: 'missing', targetId: null })
      continue
    }
    if (mode === 'reuse' && scope === 'general' && libraryById.has(sourceId)) {
      const reason = external
        ? `复用全局库已有通用经验，不修改原条目；外部来源指向 ${primaryWorkIdOf(sourceItem)} 保持不变`
        : '复用全局库已有通用经验，不修改原条目'
      entries.push({ sourceId, name, scope, status, action: 'reuse', targetId: sourceId, reason, external })
      mapping.set(sourceId, { action: 'reuse', targetId: sourceId })
      if (external) {
        warnings.push(`通用经验「${name}」（${sourceId}）主要来源指向外部（${primaryWorkIdOf(sourceItem)}），reuse 直接复用原条目，外部指向保持不变。`)
      }
      continue
    }
    const fallback = mode === 'reuse' && scope === 'general' && !libraryById.has(sourceId)
    const targetId = deterministicKnowledgeId(backupId, sourceId, usedIds)
    usedIds.add(targetId)
    const action = external ? 'external-kept' : 'copy'
    const reason = fallback
      ? '原通用经验在全局库中不存在或已删除，回退复制为新条目'
      : (external
        ? '主要来源指向其他作品或外部来源，保留外部指向并另存为新条目'
        : '复制为新的独立经验条目，原条目不变')
    entries.push({ sourceId, name, scope, status, action, targetId, reason, fallback, external })
    mapping.set(sourceId, { action: 'remap', targetId })
    if (fallback) {
      const tombstoned = deletedSet.has(String(sourceItem.key || '')) || deletedSet.has(`${sourceItem.workId || sourceItem.source?.workId || 'general'}::general::${String(sourceItem.name || '').trim()}::${String(sourceItem.dimension || '其他').trim()}`)
      warnings.push(`通用经验「${name}」（${sourceId}）${tombstoned ? '已在原全局库中删除' : '在全局库中不存在'}，reuse 无法复用，已回退复制为新条目 ${targetId}。`)
    }
    if (external) {
      const externalId = primaryWorkIdOf(sourceItem)
      warnings.push(`通用经验「${name}」（${sourceId}）主要来源指向外部（${externalId}），副本保留外部指向，不按同名错接。`)
    }
    if (!external && scope === 'general') {
      const sameName = (generalNames.get(`${name.trim()}::${String(sourceItem.dimension || '其他').trim()}`) || [])
        .filter(entry => entry.id !== sourceId)
      if (sameName.length > 0) {
        warnings.push(`通用经验「${name}」（${sourceId}）与全局库中同名条目（${sameName.map(entry => entry.id).join('、')}）不合并，只按本次方式保留/新建。`)
      }
    }
  }
  const summary = {
    total: entries.length,
    workScoped: entries.filter(entry => entry.scope === 'work').length,
    general: entries.filter(entry => entry.scope === 'general').length,
    copy: entries.filter(entry => entry.action === 'copy').length,
    reuse: entries.filter(entry => entry.action === 'reuse').length,
    skip: entries.filter(entry => entry.action === 'skip').length,
    externalKept: entries.filter(entry => entry.action === 'external-kept').length,
    fallback: entries.filter(entry => entry.fallback).length,
  }
  return {
    mode,
    label: MODE_LABELS[mode],
    items: entries.map(entry => ({
      sourceId: entry.sourceId,
      name: entry.name,
      scope: entry.scope,
      status: entry.status,
      action: entry.action,
      targetId: entry.targetId,
      reason: entry.reason,
      ...(entry.fallback ? { fallback: true } : {}),
      ...(entry.external ? { external: true } : {}),
    })),
    entries,
    mapping,
    summary,
    warnings,
    preview,
  }
}

function replaceWorkIdStrings(value, sourceWorkId, targetWorkId) {
  if (!sourceWorkId || !targetWorkId || sourceWorkId === targetWorkId) return value
  if (typeof value === 'string') return value === sourceWorkId ? targetWorkId : value
  if (Array.isArray(value)) return value.map(item => replaceWorkIdStrings(item, sourceWorkId, targetWorkId))
  if (isObject(value)) {
    const out = {}
    for (const [key, item] of Object.entries(value)) out[key] = replaceWorkIdStrings(item, sourceWorkId, targetWorkId)
    return out
  }
  return value
}

function retitleWorkRef(entry, targetWorkId, targetTitle) {
  if (isObject(entry) && entry.workId === targetWorkId && typeof entry.workTitle === 'string') {
    entry.workTitle = targetTitle
  }
}

function materializeCopiedItem(sourceItem, targetId, { sourceWorkId, targetWorkId, targetTitle, deletedKeys }) {
  let item = structuredClone(sourceItem)
  item = replaceWorkIdStrings(item, sourceWorkId, targetWorkId)
  item.id = targetId
  if (item.workId === targetWorkId) item.workTitle = targetTitle
  if (isObject(item.source)) retitleWorkRef(item.source, targetWorkId, targetTitle)
  if (Array.isArray(item.evidence)) for (const entry of item.evidence) retitleWorkRef(entry, targetWorkId, targetTitle)
  if (isObject(item.comparison)) {
    for (const entry of [...(item.comparison.evidence || []), ...(item.comparison.comparedWorks || [])]) {
      retitleWorkRef(entry, targetWorkId, targetTitle)
    }
  }
  const baseKey = `${item.scope === 'work' ? targetWorkId : (item.workId || 'general')}::${item.scope}::${String(item.name || '').trim()}::${String(item.dimension || '其他').trim()}`
  const deletedSet = deletedKeys instanceof Set ? deletedKeys : new Set(deletedKeys || [])
  item.key = deletedSet.has(baseKey) ? `${baseKey}::restored::${item.id}` : baseKey
  return item
}

// ---------------------------------------------------------------------------
// Runtime-state sanitizing + knowledge-reference mapping for work JSON files
// ---------------------------------------------------------------------------

function createSanitizeSink() {
  const map = new Map()
  return {
    mark(file, field, from, to) {
      const key = `${file}|${field}|${JSON.stringify(from)}|${JSON.stringify(to)}`
      const existing = map.get(key)
      if (existing) existing.count += 1
      else map.set(key, { file, field, from, to, count: 1 })
    },
    list() {
      return [...map.values()]
    },
  }
}

function sanitizeWorkJson(rel, value, ctx) {
  const { sink, stamp } = ctx
  if (!isObject(value) && !Array.isArray(value)) return

  if (rel === 'work.json') {
    if (isObject(value)) {
      if (value.lastJobId !== null && value.lastJobId !== undefined) {
        sink.mark(rel, 'lastJobId', value.lastJobId, null)
        value.lastJobId = null
      }
      if (value.trashedAt) {
        sink.mark(rel, 'trashedAt', value.trashedAt, null)
        delete value.trashedAt
      }
      const chapterIds = Array.isArray(ctx.chapterIds) ? ctx.chapterIds : []
      if (value.selectedChapterId && chapterIds.length > 0 && !chapterIds.includes(value.selectedChapterId)) {
        sink.mark(rel, 'selectedChapterId', value.selectedChapterId, chapterIds[0])
        value.selectedChapterId = chapterIds[0]
      }
    }
    return
  }

  if (rel === 'reviews/jobs.json' && isObject(value) && Array.isArray(value.jobs)) {
    for (const job of value.jobs) {
      if (!isObject(job)) continue
      if (job.status === 'queued' || job.status === 'running') {
        sink.mark(rel, 'jobs[].status', job.status, 'cancelled')
        job.status = 'cancelled'
        job.error = { code: 'interrupted', message: '恢复副本时任务未继续运行；已保存的正文版本与审稿记录保留，可重新发起审稿/改稿。' }
        job.finishedAt = job.finishedAt || stamp
        job.updatedAt = stamp
      }
    }
    return
  }

  if (rel === 'practice/plans.json' && isObject(value) && Array.isArray(value.plans)) {
    for (const plan of value.plans) {
      if (!isObject(plan)) continue
      if (plan.status === 'queued' || plan.status === 'running') {
        sink.mark(rel, 'plans[].status', plan.status, 'paused')
        plan.status = 'paused'
        plan.error = { code: 'interrupted', message: '恢复副本时练习未继续运行；已保存的回答与评价保留，可手动继续未完成次数或重新对照。' }
        plan.updatedAt = stamp
      }
      if (Array.isArray(plan.answers)) {
        for (const answer of plan.answers) {
          if (!isObject(answer)) continue
          if (answer.status === 'running') {
            sink.mark(rel, 'plans[].answers[].status', answer.status, 'paused')
            answer.status = 'paused'
          }
        }
      }
    }
    return
  }

  if (/^analysis\/jobs\/[^/]+\.json$/.test(rel) && isObject(value)) {
    if (value.status === 'queued' || value.status === 'running') {
      sink.mark(rel, 'status', value.status, 'failed')
      value.status = 'failed'
      if (value.stage !== 'interrupted') {
        if (typeof value.stage === 'string' && value.stage) sink.mark(rel, 'stage', value.stage, 'interrupted')
        value.stage = 'interrupted'
      }
      value.finishedAt = value.finishedAt || stamp
      value.updatedAt = stamp
      value.error = { code: 'interrupted', message: '恢复副本时分析/汇总未继续运行；已保存的逐章结果与已完成片段保留，可在副本中手动续做缺失章或重新汇总。' }
    }
    if (Array.isArray(value.attempts)) {
      for (const attempt of value.attempts) {
        if (!isObject(attempt) || attempt.status !== 'running') continue
        sink.mark(rel, 'attempts[].status', attempt.status, 'cancelled')
        attempt.status = 'cancelled'
        attempt.finishedAt = attempt.finishedAt || stamp
      }
    }
    return
  }

  if (/^analysis\/special\/jobs\/[^/]+\.json$/.test(rel) && isObject(value)) {
    if (value.status === 'queued' || value.status === 'running') {
      sink.mark(rel, 'status', value.status, 'paused')
      value.status = 'paused'
      if (value.stage !== 'paused') {
        if (typeof value.stage === 'string' && value.stage) sink.mark(rel, 'stage', value.stage, 'paused')
        value.stage = 'paused'
      }
      value.finishedAt = value.finishedAt || stamp
      value.updatedAt = stamp
      value.error = { code: 'interrupted', message: '恢复副本时专项学习未继续运行；已完成的目标结果保留，可在副本中手动续学未完成目标。' }
    }
    if (Array.isArray(value.attempts)) {
      for (const attempt of value.attempts) {
        if (!isObject(attempt) || attempt.status !== 'running') continue
        sink.mark(rel, 'attempts[].status', attempt.status, 'cancelled')
        attempt.status = 'cancelled'
        attempt.finishedAt = attempt.finishedAt || stamp
      }
    }
    return
  }

  if (rel === 'analysis/special.json' && isObject(value) && Array.isArray(value.targets)) {
    const pausedJobIds = ctx.pausedSpecialJobIds instanceof Set ? ctx.pausedSpecialJobIds : new Set()
    for (const target of value.targets) {
      if (!isObject(target)) continue
      const from = target.status
      const active = from === 'running' || (from === 'pending' && target.jobId && pausedJobIds.has(target.jobId))
      if (active) {
        sink.mark(rel, 'targets[].status', from, 'paused')
        target.status = 'paused'
        target.error = null
        target.updatedAt = stamp
      }
    }
    return
  }

  if (rel === 'analysis/index.json' && isObject(value) && isObject(value.chapters)) {
    for (const entry of Object.values(value.chapters)) {
      if (!isObject(entry)) continue
      if (entry.status === 'running') {
        sink.mark(rel, 'chapters[].status', entry.status, 'pending')
        entry.status = 'pending'
      }
    }
    return
  }

  if (/^analysis\/chapters\/[^/]+\.json$/.test(rel) && isObject(value)) {
    let changed = false
    if (Array.isArray(value.segments)) {
      for (const segment of value.segments) {
        if (!isObject(segment)) continue
        if (segment.status === 'running') {
          sink.mark(rel, 'segments[].status', segment.status, 'pending')
          segment.status = 'pending'
          changed = true
        }
      }
    }
    if (value.status === 'running') {
      let next = 'pending'
      if (Array.isArray(value.segments) && value.segments.length > 0) {
        if (value.segments.every(item => isObject(item) && item.status === 'done')) next = 'done'
        else if (value.segments.some(item => isObject(item) && item.status === 'failed')) next = 'failed'
      }
      sink.mark(rel, 'status', value.status, next)
      value.status = next
      changed = true
    }
    if (changed && Array.isArray(value.segments)) {
      value.segmentsDone = value.segments.filter(item => isObject(item) && item.status === 'done').length
    }
    return
  }

  if (/^batches\/[^/]+\.json$/.test(rel) && isObject(value)) {
    const wasActive = value.status === 'queued' || value.status === 'running'
    if (wasActive) {
      const cursor = isObject(value.cursor) ? value.cursor : null
      sink.mark(rel, 'status', value.status, 'paused')
      value.status = 'paused'
      value.pauseReason = {
        kind: 'interrupted',
        chapterId: cursor?.chapterId || null,
        step: cursor?.step || '',
        message: '恢复副本时批次未继续运行；已完成章节、草稿与工作记忆保留，可在副本中手动恢复批次。',
      }
      value.error = null
      value.updatedAt = stamp
      value.finishedAt = null
    }
    if (isObject(value.chapters)) {
      for (const chapter of Object.values(value.chapters)) {
        if (!isObject(chapter)) continue
        const status = chapter.status
        if (['writing', 'reviewing', 'remembering', 'queued', 'running'].includes(status)) {
          const step = status === 'reviewing' ? 'review' : status === 'remembering' ? 'memory' : 'write'
          sink.mark(rel, 'chapters[].status', status, 'pending')
          chapter.status = 'pending'
          if (step === 'write' && !['done', 'failed', 'skipped'].includes(chapter.writeStatus)) chapter.writeStatus = 'pending'
          if (step === 'review' && !['done', 'not-needed', 'failed', 'skipped'].includes(chapter.reviewStatus)) chapter.reviewStatus = 'pending'
          if (step === 'memory' && !['done', 'failed', 'skipped'].includes(chapter.memoryStatus)) chapter.memoryStatus = 'pending'
        }
        if (chapter.jobId !== null && chapter.jobId !== undefined) {
          sink.mark(rel, 'chapters[].jobId', chapter.jobId, null)
          chapter.jobId = null
        }
      }
    }
    return
  }
}

function pathJoin(base, key) {
  if (!base) return key
  return /^[A-Za-z_$][\w$]*$/.test(key) ? `${base}.${key}` : `${base}[${JSON.stringify(key)}]`
}

function transformReferences(root, { file, ctx }) {
  const refs = ctx.refs
  const seen = { remapped: new Set(), keptExternal: new Set(), missing: new Set(), reused: new Set() }
  const record = (bucket, entry) => {
    const key = `${entry.path}|${entry.from}|${entry.to ?? ''}`
    if (seen[bucket].has(key)) return
    seen[bucket].add(key)
    refs[bucket].push(entry)
  }
  const scalar = (raw, path) => {
    let text = raw
    if (ctx.targetWorkId && text === ctx.sourceWorkId) text = ctx.targetWorkId
    const mapped = ctx.mapping.get(text)
    if (mapped) {
      if (mapped.action === 'reuse') {
        record('reused', { file, path, from: text, to: mapped.targetId })
        return text
      }
      if (mapped.targetId) {
        record('remapped', { file, path, from: text, to: mapped.targetId })
        return mapped.targetId
      }
      record('missing', { file, path, from: text, to: null })
      return MISSING
    }
    if (KNOWLEDGE_ID_RE.test(text)) {
      if (ctx.mode !== 'skip' && ctx.existingKnowledgeIds.has(text)) {
        record('keptExternal', { file, path, from: text, to: text })
        return text
      }
      record('missing', { file, path, from: text, to: null })
      return MISSING
    }
    return text
  }
  const walk = (value, path) => {
    if (typeof value === 'string') return scalar(value, path)
    if (Array.isArray(value)) {
      const out = []
      value.forEach((item, index) => {
        const childPath = `${path}[${index}]`
        if (typeof item === 'string') {
          const next = scalar(item, childPath)
          if (next !== MISSING) out.push(next)
          return
        }
        const next = walk(item, childPath)
        if (next !== MISSING) out.push(next)
      })
      return out
    }
    if (isObject(value)) {
      const out = {}
      for (const [key, item] of Object.entries(value)) {
        const childPath = pathJoin(path, key)
        if (typeof item === 'string') {
          const next = scalar(item, childPath)
          out[key] = next === MISSING ? '' : next
          continue
        }
        const next = walk(item, childPath)
        out[key] = next === MISSING ? '' : next
      }
      return out
    }
    return value
  }
  return walk(root, '')
}

function buildReferencesSkeleton() {
  return { remapped: [], keptExternal: [], missing: [], reused: [] }
}

/**
 * Apply reference mapping + runtime sanitizing to every JSON file of the work
 * payload. Pure in-memory work; nothing is written here.
 */
function processWorkJson({ backupId, jsonEntries, chapters, sourceWorkId, targetWorkId, targetTitle, mode, mapping, existingKnowledgeIds, preview, stamp, restoredAt }) {
  const sink = createSanitizeSink()
  const refs = buildReferencesSkeleton()
  const pausedSpecialJobIds = new Set()
  for (const [rel, value] of jsonEntries) {
    if (!/^analysis\/special\/jobs\/[^/]+\.json$/.test(rel) || !isObject(value)) continue
    if ((value.status === 'queued' || value.status === 'running') && typeof value.jobId === 'string') pausedSpecialJobIds.add(value.jobId)
  }
  const ctx = {
    backupId,
    sink,
    stamp,
    refs,
    mode,
    mapping,
    existingKnowledgeIds,
    sourceWorkId,
    targetWorkId: preview ? null : targetWorkId,
    chapterIds: chapters.map(chapter => chapter.id),
    pausedSpecialJobIds,
  }
  const outputs = new Map()
  for (const [rel, raw] of jsonEntries) {
    const value = structuredClone(raw)
    sanitizeWorkJson(rel, value, ctx)
    let next = transformReferences(value, { file: rel, ctx })
    if (rel === 'practice/plans.json' && isObject(next) && Array.isArray(next.plans) && Array.isArray(raw.plans)) {
      next.plans.forEach((plan, index) => {
        const original = raw.plans[index]
        if (isObject(plan) && isObject(plan.suggestion) && isObject(original) && isObject(original.suggestion)
          && typeof original.suggestion.knowledgeId === 'string' && original.suggestion.knowledgeId
          && !plan.suggestion.knowledgeId) {
          plan.suggestion.status = 'missing'
        }
      })
    }
    if (!preview && rel === 'work.json' && isObject(next)) {
      next.id = targetWorkId
      next.title = targetTitle
      next.updatedAt = restoredAt
      next.restoredFrom = {
        kind: 'restored-copy',
        backupId: ctx.backupId,
        sourceWorkId,
        restoredAt,
        sharedKnowledge: mode,
      }
    }
    outputs.set(rel, next)
  }
  return { outputs, sanitized: sink.list(), references: refs }
}

// ---------------------------------------------------------------------------
// Loading & verifying a full backup
// ---------------------------------------------------------------------------

function parseJsonBuffer(buffer, rel, backupId) {
  try {
    return JSON.parse(buffer.toString('utf8'))
  } catch {
    throw backupCorrupt(backupId, `${rel} 不是有效的 JSON。`)
  }
}

async function loadBackup(backupsRoot, backupId) {
  if (typeof backupId !== 'string' || !BACKUP_ID_RE.test(backupId)) {
    throw new WorkshopError('backup-not-found', `找不到完整备份：${backupId || '(未提供)'}`)
  }
  const root = join(backupsRoot, backupId)
  let manifest
  try {
    manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'))
  } catch (error) {
    if (error?.code === 'ENOENT') throw new WorkshopError('backup-not-found', `找不到完整备份：${backupId}`)
    throw backupCorrupt(backupId, 'manifest.json 无法读取或内容损坏。')
  }
  if (!isObject(manifest) || manifest.kind !== FULL_BACKUP_KIND) {
    throw backupCorrupt(backupId, '清单类型不是小说工作室完整备份。')
  }
  if (manifest.schemaVersion !== FULL_BACKUP_SCHEMA_VERSION || manifest.formatVersion !== FULL_BACKUP_FORMAT_VERSION) {
    throw backupCorrupt(backupId, '备份清单版本不受支持。')
  }
  if (manifest.backupId !== backupId) throw backupCorrupt(backupId, '清单 backupId 与目录不一致。')
  if (!Array.isArray(manifest.files)) throw backupCorrupt(backupId, '清单缺少文件列表。')
  const resolvedRoot = resolve(root)
  const jsonEntries = new Map()
  let knowledgePayload = null
  let work = null
  let chaptersData = null
  for (const entry of manifest.files) {
    if (!isObject(entry) || typeof entry.path !== 'string') throw backupCorrupt(backupId, '文件列表条目格式无效。')
    const rel = entry.path
    const allowed = rel === PATHS.knowledge || rel.startsWith(PATHS.workPrefix)
    if (!allowed || rel.startsWith(`${PATHS.workPrefix}jobs/`) || rel.split('/').includes('..') || rel.includes('\\')) {
      throw backupCorrupt(backupId, `文件路径不在允许范围内：${rel}`)
    }
    const abs = resolve(root, ...rel.split('/'))
    if (abs !== resolvedRoot && !abs.startsWith(resolvedRoot + sep)) {
      throw backupCorrupt(backupId, `文件路径越界：${rel}`)
    }
    let buffer
    try {
      buffer = await readFile(abs)
    } catch (error) {
      if (error?.code === 'ENOENT') throw backupCorrupt(backupId, `缺少文件：${rel}`)
      throw error
    }
    if (Number.isFinite(entry.bytes) && buffer.length !== entry.bytes) {
      throw backupCorrupt(backupId, `文件大小与清单不一致：${rel}`)
    }
    if (typeof entry.sha256 !== 'string' || sha256(buffer) !== entry.sha256) {
      throw backupCorrupt(backupId, `文件摘要校验失败：${rel}`)
    }
    if (rel === PATHS.knowledge) {
      knowledgePayload = parseJsonBuffer(buffer, rel, backupId)
    } else if (rel.endsWith('.json')) {
      const workRel = rel.slice(PATHS.workPrefix.length)
      jsonEntries.set(workRel, parseJsonBuffer(buffer, rel, backupId))
    }
  }
  const workRel = 'work.json'
  const chaptersRel = 'chapters.json'
  work = jsonEntries.get(workRel)
  chaptersData = jsonEntries.get(chaptersRel)
  if (!isObject(work)) throw backupCorrupt(backupId, '缺少 work.json 或格式无效。')
  if (typeof work.id !== 'string' || !WORK_ID_RE.test(work.id)) throw backupCorrupt(backupId, 'work.json 的作品 ID 无效。')
  if (!isObject(chaptersData) || !Array.isArray(chaptersData.chapters)) {
    throw backupCorrupt(backupId, '缺少 chapters.json 或章节索引无效。')
  }
  if (work.id !== manifest.workId) throw backupCorrupt(backupId, 'work.json 与清单的作品 ID 不一致。')
  if (!isObject(knowledgePayload) || knowledgePayload.schemaVersion !== 1 || !Array.isArray(knowledgePayload.items)) {
    throw backupCorrupt(backupId, '缺少 knowledge-related.json 或格式无效。')
  }
  if (knowledgePayload.sourceWorkId !== manifest.workId) {
    throw backupCorrupt(backupId, 'knowledge-related.json 的来源作品与清单不一致。')
  }
  const payloadPaths = new Set(manifest.files.map(entry => entry.path))
  const seenKnowledgeIds = new Set()
  for (const item of knowledgePayload.items) {
    if (!isObject(item) || typeof item.id !== 'string' || !item.id || typeof item.name !== 'string'
      || (item.scope !== 'work' && item.scope !== 'general')) {
      throw backupCorrupt(backupId, '关联经验条目格式无效。')
    }
    if (seenKnowledgeIds.has(item.id)) throw backupCorrupt(backupId, `关联经验条目 ID 重复：${item.id}`)
    seenKnowledgeIds.add(item.id)
  }
  const chapterIds = new Set()
  for (const chapter of chaptersData.chapters) {
    if (!isObject(chapter) || typeof chapter.id !== 'string') throw backupCorrupt(backupId, '章节条目格式无效。')
    if (chapterIds.has(chapter.id)) throw backupCorrupt(backupId, `章节 ID 重复：${chapter.id}`)
    chapterIds.add(chapter.id)
    const versions = Array.isArray(chapter.versions) ? chapter.versions : []
    for (const version of versions) {
      if (!isObject(version) || typeof version.id !== 'string' || typeof version.file !== 'string') {
        throw backupCorrupt(backupId, `章节 ${chapter.id} 的版本元数据无效。`)
      }
      if (!version.file.startsWith(`versions/${chapter.id}/`)) {
        throw backupCorrupt(backupId, `章节 ${chapter.id} 的版本路径无效：${version.file}`)
      }
      if (!payloadPaths.has(`${PATHS.workPrefix}${version.file}`)) {
        throw backupCorrupt(backupId, `缺少关键版本文件：${version.file}`)
      }
    }
    if (chapter.selectedVersionId && !versions.some(version => version.id === chapter.selectedVersionId)) {
      throw backupCorrupt(backupId, `章节 ${chapter.id} 的当前选中版本不存在：${chapter.selectedVersionId}`)
    }
  }
  if (isObject(work.source)) {
    if (typeof work.source.processedFile === 'string' && work.source.processedFile
      && !payloadPaths.has(`${PATHS.workPrefix}${work.source.processedFile}`)) {
      throw backupCorrupt(backupId, `缺少原书处理文本：${work.source.processedFile}`)
    }
    if (typeof work.source.originalFile === 'string' && work.source.originalFile
      && !payloadPaths.has(`${PATHS.workPrefix}${work.source.originalFile}`)) {
      throw backupCorrupt(backupId, `缺少原书原始文件：${work.source.originalFile}`)
    }
  }
  return { dir: root, manifest, work, chaptersData, knowledgePayload, jsonEntries, payloadPaths }
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

export function createBackupService({ dataRoot, store, knowledge }) {
  const root = resolve(dataRoot || store?.dataRoot || '')
  const backupsRoot = join(root, BACKUPS_DIR_NAME)
  const worksDir = store?.worksDir || join(root, 'works')
  const locks = new KeyedMutex()

  function requireKnowledge() {
    if (!knowledge || typeof knowledge.readAllForBackup !== 'function' || typeof knowledge.appendRestoredItems !== 'function') {
      throw new WorkshopError('not-ready', '学徒知识服务未加载或不支持完整备份恢复。')
    }
    return knowledge
  }

  async function workingSnapshot() {
    const library = knowledgeLibraryOf(await requireKnowledge().readAllForBackup())
    let works = []
    try {
      works = await store.listWorks({ includeTrashed: true })
    } catch {
      try { works = await store.listWorks() } catch { works = [] }
    }
    return { library, works }
  }

  function resolveTitle({ sourceTitle, requestedTitle, works }) {
    const fallback = String(sourceTitle || '').trim().slice(0, 120) || '未命名作品'
    const baseTitle = requestedTitle || fallback
    const existing = works
      .filter(item => isObject(item) && typeof item.id === 'string')
      .map(item => ({ id: item.id, title: String(item.title || '') }))
    const titles = new Set(existing.map(item => item.title))
    const collisionIds = new Set()
    const conflicting = []
    const noteCollisions = title => {
      for (const item of existing) {
        if (item.title !== title || collisionIds.has(item.id)) continue
        collisionIds.add(item.id)
        conflicting.push(item)
      }
    }
    noteCollisions(baseTitle)
    let targetTitle = baseTitle
    let adjusted = false
    if (titles.has(targetTitle)) {
      adjusted = true
      let n = 1
      do {
        const suffix = n === 1 ? '（副本）' : `（副本 ${n}）`
        targetTitle = `${baseTitle.slice(0, Math.max(1, 120 - suffix.length))}${suffix}`
        n += 1
        if (titles.has(targetTitle)) noteCollisions(targetTitle)
      } while (titles.has(targetTitle) && n < 10000)
    }
    return { baseTitle, targetTitle, sameTitle: conflicting, adjusted }
  }

  function chapterSummaries(chaptersData) {
    const volumes = Array.isArray(chaptersData.volumes) ? chaptersData.volumes : []
    return chaptersData.chapters.map(chapter => {
      const versions = Array.isArray(chapter.versions) ? chapter.versions : []
      const vol = volumes.find(item => isObject(item) && item.id === (chapter.volumeId || chapter.volume?.id))
        || (isObject(chapter.volume) ? chapter.volume : null)
      return {
        id: chapter.id,
        title: chapter.title || '',
        order: chapter.order ?? null,
        versionsCount: versions.length,
        versionIds: versions.map(version => version.id),
        selectedVersionId: chapter.selectedVersionId || null,
        volume: vol ? { id: vol.id || '', title: vol.title || '', order: vol.order ?? null } : null,
      }
    })
  }

  async function fullBackup(workId, options = {}) {
    if (typeof workId !== 'string' || !WORK_ID_RE.test(workId)) {
      throw new WorkshopError('work-not-found', `找不到作品：${workId || ''}`)
    }
    const note = cleanNote((options || {})?.note)
    return locks.run('full-backup', async () => {
      const workRoot = store.workDir(workId)
      const work = await readJson(join(workRoot, 'work.json'), null)
      if (!isObject(work)) throw new WorkshopError('work-not-found', `找不到作品：${workId}`)
      const chaptersData = await readJson(join(workRoot, 'chapters.json'), null)
      if (!isObject(chaptersData) || !Array.isArray(chaptersData.chapters)) {
        throw new WorkshopError('chapters-unreadable', `作品 ${workId} 的章节索引无法读取，无法完整备份。`)
      }
      const library = knowledgeLibraryOf(await requireKnowledge().readAllForBackup())
      const relatedItems = library.items.filter(item => isKnowledgeRelatedToWork(item, workId))
      await ensureDir(backupsRoot)
      const backupId = await allocateBackupId(backupsRoot)
      const createdAt = nowIso()
      const tempDir = join(backupsRoot, `.tmp-${backupId}-${randomShortId(2)}`)
      const finalDir = join(backupsRoot, backupId)
      try {
        await ensureDir(tempDir)
        const { files: relFiles, dirs: relDirs } = await walkWorkDir(workRoot)
        const files = []
        let totalBytes = 0
        for (const rel of relFiles) {
          const src = join(workRoot, ...rel.split('/'))
          const dest = join(tempDir, 'payload', 'work', ...rel.split('/'))
          await ensureDir(dirname(dest))
          await copyFile(src, dest)
          const buffer = await readFile(dest)
          files.push({ path: `${PATHS.workPrefix}${rel}`, bytes: buffer.length, sha256: sha256(buffer) })
          totalBytes += buffer.length
        }
        const knowledgeDoc = {
          schemaVersion: 1,
          sourceWorkId: workId,
          exportedAt: createdAt,
          items: relatedItems,
        }
        const knowledgeBuffer = Buffer.from(`${JSON.stringify(knowledgeDoc, null, 2)}\n`, 'utf8')
        const knowledgeDest = join(tempDir, ...PATHS.knowledge.split('/'))
        await ensureDir(dirname(knowledgeDest))
        await writeFile(knowledgeDest, knowledgeBuffer)
        files.push({ path: PATHS.knowledge, bytes: knowledgeBuffer.length, sha256: sha256(knowledgeBuffer) })
        totalBytes += knowledgeBuffer.length
        const versionsByChapter = {}
        let versions = 0
        for (const chapter of chaptersData.chapters) {
          const count = Array.isArray(chapter?.versions) ? chapter.versions.length : 0
          versionsByChapter[String(chapter?.id ?? '')] = count
          versions += count
        }
        const feedbackDoc = await readJson(join(workRoot, 'feedback.json'), null).catch(() => null)
        const counts = {
          chapters: chaptersData.chapters.length,
          volumes: Array.isArray(chaptersData.volumes) ? chaptersData.volumes.length : 0,
          versions,
          versionsByChapter,
          materials: (Array.isArray(work.materials?.explicit) ? work.materials.explicit.length : 0)
            + (Array.isArray(work.materials?.author) ? work.materials.author.length : 0),
          feedbackEntries: Array.isArray(feedbackDoc?.entries) ? feedbackDoc.entries.length : 0,
          knowledgeItems: relatedItems.length,
          knowledgeWorkScoped: relatedItems.filter(item => item?.scope === 'work').length,
          knowledgeGeneral: relatedItems.filter(item => item?.scope !== 'work').length,
          files: files.length,
        }
        const included = [
          'work.json、chapters.json、feedback.json、impacts.json、snapshots.json',
          'source/（原书只读原文与处理文本）',
          'versions/（全部不可变历史版本）',
          'materials/（原文素材与作者附加素材）',
          'planning/（设定、章纲、提议、讨论、试写）',
          'memory/（正式记忆与上下文日志）',
          'notes/、checks/、reviews/、cover/、stats/',
          'analysis/（拆书结果、专项学习、归档；不含运行中状态，恢复时标中断）',
          'practice/（练习计划、回答、评价与建议）',
          'batches/（批次记录与未验收工作记忆）',
          'payload/knowledge-related.json（关联学徒经验，保留原字段、ID 与状态）',
        ]
        const excluded = [
          'jobs/（生成任务运行记录：不备份、不恢复）',
          'dataRoot/settings.json、usage.jsonl 等根目录配置、凭据与用量日志',
          'dataRoot/snapshots/（作品级 Git 快照仓库）',
          'dataRoot/backups/（普通轻量备份）',
          'dataRoot/full-backups/（完整备份目录自身）',
          'dataRoot/exports/（导出文件）',
        ]
        const manifest = {
          schemaVersion: FULL_BACKUP_SCHEMA_VERSION,
          formatVersion: FULL_BACKUP_FORMAT_VERSION,
          backupId,
          kind: FULL_BACKUP_KIND,
          workId,
          title: String(work.title || ''),
          createdAt,
          note,
          appVersion: await readAppVersion(),
          scope: { included, excluded },
          counts,
          files,
          dirs: relDirs.map(rel => `${PATHS.workPrefix}${rel}`),
          totalBytes,
          digest: sha256(files.map(entry => `${entry.sha256}  ${entry.path}`).join('\n')),
        }
        await writeJsonAtomic(join(tempDir, 'manifest.json'), manifest)
        await rename(tempDir, finalDir)
        return {
          backupId,
          kind: FULL_BACKUP_KIND,
          workId,
          title: manifest.title,
          createdAt,
          note,
          relative: `${BACKUPS_DIR_NAME}/${backupId}`,
          dir: finalDir,
          manifestRelative: `${BACKUPS_DIR_NAME}/${backupId}/manifest.json`,
          fileCount: files.length,
          totalBytes,
          knowledgeCount: relatedItems.length,
          counts,
          scope: manifest.scope,
          appVersion: manifest.appVersion,
        }
      } catch (error) {
        await rm(tempDir, { recursive: true, force: true }).catch(() => {})
        if (error instanceof WorkshopError) throw error
        throw new WorkshopError('backup-failed', `完整备份失败，已清理临时文件：${errorText(error)}`)
      }
    })
  }

  async function listFullBackups(filter) {
    const workId = typeof filter === 'string'
      ? filter
      : (isObject(filter) && typeof filter.workId === 'string' ? filter.workId : '')
    let entries = []
    try {
      entries = await readdir(backupsRoot, { withFileTypes: true })
    } catch (error) {
      if (error?.code === 'ENOENT') return { backups: [] }
      throw error
    }
    const backups = []
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.startsWith('fb_')) continue
      const dir = join(backupsRoot, entry.name)
      const manifest = await readJson(join(dir, 'manifest.json'), null).catch(() => null)
      if (!isObject(manifest) || manifest.kind !== FULL_BACKUP_KIND) continue
      if (workId && manifest.workId !== workId) continue
      backups.push({
        backupId: manifest.backupId || entry.name,
        kind: manifest.kind,
        workId: manifest.workId || '',
        title: manifest.title || '',
        createdAt: manifest.createdAt || '',
        note: manifest.note || '',
        relative: `${BACKUPS_DIR_NAME}/${entry.name}`,
        dir,
        fileCount: Array.isArray(manifest.files) ? manifest.files.length : 0,
        totalBytes: Number(manifest.totalBytes) || 0,
        knowledgeCount: Number(manifest.counts?.knowledgeItems) || 0,
        counts: isObject(manifest.counts) ? manifest.counts : {},
      })
    }
    backups.sort((left, right) => String(right.createdAt).localeCompare(String(left.createdAt))
      || String(right.backupId).localeCompare(String(left.backupId)))
    return { backups }
  }

  async function preparePreviewOrRestore(backupId, options, { forRestore }) {
    const opts = options || {}
    const mode = normalizeSharedMode(opts.sharedKnowledge)
    const requestedTitle = cleanTitleOption(opts.title)
    const loaded = await loadBackup(backupsRoot, backupId)
    const { manifest, work, chaptersData, knowledgePayload, jsonEntries } = loaded
    const { library, works } = await workingSnapshot()
    const title = resolveTitle({ sourceTitle: work.title, requestedTitle, works })
    const previewPlan = buildKnowledgePlan({
      mode,
      relatedItems: knowledgePayload.items,
      libraryItems: library.items,
      deletedKeys: library.deletedKeys,
      backupId,
      sourceWorkId: manifest.workId,
      preview: true,
    })
    const existingKnowledgeIds = new Set(library.items.map(item => item?.id).filter(Boolean))
    return { mode, requestedTitle, loaded, manifest, work, chaptersData, knowledgePayload, jsonEntries, library, works, title, knowledgePlan: previewPlan, existingKnowledgeIds }
  }

  async function previewRestore(backupId, options = {}) {
    return locks.run('full-backup', async () => {
      const prepared = await preparePreviewOrRestore(backupId, options, { forRestore: false })
      const { mode, manifest, work, chaptersData, jsonEntries, title, knowledgePlan, existingKnowledgeIds } = prepared
      const sourceWorkId = manifest.workId
      const stamp = manifest.createdAt || nowIso()
      const processed = processWorkJson({
        backupId,
        jsonEntries,
        chapters: chaptersData.chapters,
        sourceWorkId,
        targetWorkId: null,
        targetTitle: title.targetTitle,
        mode,
        mapping: knowledgePlan.mapping,
        existingKnowledgeIds,
        preview: true,
        stamp,
        restoredAt: null,
      })
      const warnings = [...knowledgePlan.warnings]
      if (processed.references.missing.length > 0) {
        warnings.push(`有 ${processed.references.missing.length} 处学徒知识引用在副本中标记为缺失（不按同名错接）。`)
      }
      if (jsonEntries.get('snapshots.json')?.enabled === true) {
        warnings.push('作品级 Git 快照仓库不在完整备份范围内；副本保留 snapshots.json 设置，但快照需在副本中重新启用。')
      }
      if (work.trashedAt) warnings.push('原作品位于回收站；恢复出的副本会出现在书架中。')
      const conflicts = []
      if (title.sameTitle.length > 0) {
        conflicts.push({
          type: 'title',
          requestedTitle: title.baseTitle,
          existing: title.sameTitle,
          resolution: `不覆盖同名作品，副本标题使用「${title.targetTitle}」。`,
        })
      }
      const chapters = chapterSummaries(chaptersData)
      const summary = {
        ...knowledgePlan.summary,
        referencesRemapped: processed.references.remapped.length,
        referencesKeptExternal: processed.references.keptExternal.length,
        referencesReused: processed.references.reused.length,
        referencesMissing: processed.references.missing.length,
      }
      return {
        backupId,
        kind: FULL_BACKUP_KIND,
        createdAt: manifest.createdAt,
        note: manifest.note || '',
        sourceWorkId,
        sourceTitle: String(work.title || ''),
        targetTitle: title.targetTitle,
        titleConflict: { sameTitle: title.sameTitle, adjusted: title.adjusted },
        chapters,
        counts: {
          ...(isObject(manifest.counts) ? manifest.counts : {}),
          totalBytes: manifest.totalBytes || 0,
          knowledge: knowledgePlan.summary,
        },
        knowledge: {
          mode,
          label: knowledgePlan.label,
          items: knowledgePlan.items,
          summary: knowledgePlan.summary,
        },
        references: processed.references,
        referenceSummary: {
          remapped: processed.references.remapped.length,
          keptExternal: processed.references.keptExternal.length,
          reused: processed.references.reused.length,
          missing: processed.references.missing.length,
        },
        transient: {
          excluded: ['jobs/（生成任务运行记录不备份、不恢复）'],
          sanitized: processed.sanitized,
        },
        conflicts,
        warnings,
        canRestore: true,
      }
    })
  }

  async function restoreCopy(backupId, options = {}) {
    return locks.run('full-backup', async () => {
      const opts = options || {}
      const mode = normalizeSharedMode(opts.sharedKnowledge)
      const requestedTitle = cleanTitleOption(opts.title)
      const note = cleanNote(opts.note)
      const loaded = await loadBackup(backupsRoot, backupId)
      const { manifest, work, chaptersData, knowledgePayload, jsonEntries, payloadPaths } = loaded
      const { library, works } = await workingSnapshot()
      const title = resolveTitle({ sourceTitle: work.title, requestedTitle, works })
      const restoredAt = nowIso()
      const sourceWorkId = manifest.workId
      const workId = await allocateWorkId(worksDir)
      const targetTitle = title.targetTitle
      const knowledgePlan = buildKnowledgePlan({
        mode,
        relatedItems: knowledgePayload.items,
        libraryItems: library.items,
        deletedKeys: library.deletedKeys,
        backupId,
        sourceWorkId,
        preview: false,
      })
      const existingKnowledgeIds = new Set(library.items.map(item => item?.id).filter(Boolean))
      const processed = processWorkJson({
        backupId,
        jsonEntries,
        chapters: chaptersData.chapters,
        sourceWorkId,
        targetWorkId: workId,
        targetTitle,
        mode,
        mapping: knowledgePlan.mapping,
        existingKnowledgeIds,
        preview: false,
        stamp: restoredAt,
        restoredAt,
      })
      const relatedById = new Map(knowledgePayload.items.map(item => [item.id, item]))
      const deletedSet = new Set(library.deletedKeys || [])
      const newKnowledgeItems = []
      for (const entry of knowledgePlan.entries) {
        if (entry.action !== 'copy' && entry.action !== 'external-kept') continue
        const sourceItem = relatedById.get(entry.sourceId)
        if (!sourceItem) continue
        newKnowledgeItems.push(materializeCopiedItem(sourceItem, entry.targetId, {
          sourceWorkId,
          targetWorkId: workId,
          targetTitle,
          deletedKeys: deletedSet,
        }))
      }

      const warnings = [...knowledgePlan.warnings]
      if (processed.references.missing.length > 0) {
        warnings.push(`有 ${processed.references.missing.length} 处学徒知识引用未在副本中恢复，已标记缺失（不按同名错接）。`)
      }
      if (jsonEntries.get('snapshots.json')?.enabled === true) {
        warnings.push('作品级 Git 快照仓库不在完整备份范围内；副本保留 snapshots.json 设置，但快照需在副本中重新启用。')
      }
      if (work.trashedAt) warnings.push('原作品位于回收站；恢复出的副本会出现在书架中。')

      const tempDir = join(worksDir, `.restore-${workId}-${randomShortId(2)}`)
      const finalDir = join(worksDir, workId)
      let tempActive = false
      let renamed = false
      try {
        if (await pathExists(finalDir)) throw new WorkshopError('restore-failed', `目标作品目录已存在，未覆盖：${workId}`)
        await ensureDir(tempDir)
        tempActive = true
        for (const entry of manifest.files) {
          if (entry.path === PATHS.knowledge) continue
          const rel = entry.path.slice(PATHS.workPrefix.length)
          const sourcePath = join(loaded.dir, ...entry.path.split('/'))
          const destPath = join(tempDir, ...rel.split('/'))
          await ensureDir(dirname(destPath))
          if (processed.outputs.has(rel)) {
            const body = `${JSON.stringify(processed.outputs.get(rel), null, 2)}\n`
            await writeFile(destPath, body, 'utf8')
          } else {
            await copyFile(sourcePath, destPath)
          }
        }
        for (const dir of Array.isArray(manifest.dirs) ? manifest.dirs : []) {
          if (typeof dir !== 'string' || !dir.startsWith(PATHS.workPrefix)) continue
          const rel = dir.slice(PATHS.workPrefix.length)
          if (!rel || rel.split('/').includes('..')) continue
          await ensureDir(join(tempDir, ...rel.split('/')))
        }
        for (const chapter of chaptersData.chapters) {
          await ensureDir(join(tempDir, 'versions', chapter.id))
        }
        try {
          await rename(tempDir, finalDir)
          tempActive = false
          renamed = true
        } catch (error) {
          if (await pathExists(finalDir)) {
            throw new WorkshopError('restore-failed', `目标作品目录已存在，未覆盖：${workId}`)
          }
          throw error
        }
        let addedIds = []
        if (newKnowledgeItems.length > 0) {
          try {
            const appended = await knowledge.appendRestoredItems(newKnowledgeItems)
            addedIds = Array.isArray(appended?.addedIds) ? appended.addedIds : []
          } catch (error) {
            await rm(finalDir, { recursive: true, force: true }).catch(() => {})
            renamed = false
            throw new WorkshopError('restore-failed', `写入恢复的学徒经验失败，已清理新作品副本，原作品与全局库未改动：${errorText(error)}`)
          }
        }
        const restoredWork = processed.outputs.get('work.json')
        const knowledgeItems = knowledgePlan.items.map(item => ({
          ...item,
          targetId: item.targetId || null,
        }))
        const summary = {
          ...knowledgePlan.summary,
          added: addedIds.length,
          referencesRemapped: processed.references.remapped.length,
          referencesKeptExternal: processed.references.keptExternal.length,
          referencesReused: processed.references.reused.length,
          referencesMissing: processed.references.missing.length,
        }
        return {
          backupId,
          note,
          sourceWorkId,
          workId,
          title: targetTitle,
          work: restoredWork,
          chapters: chapterSummaries(chaptersData),
          knowledge: {
            mode,
            label: knowledgePlan.label,
            summary,
            items: knowledgeItems,
            addedIds,
          },
          references: processed.references,
          transient: {
            excluded: ['jobs/（生成任务运行记录不备份、不恢复）'],
            sanitized: processed.sanitized,
          },
          titleConflict: { sameTitle: title.sameTitle, adjusted: title.adjusted },
          warnings,
          restoredAt,
          restoredFrom: restoredWork?.restoredFrom || {
            kind: 'restored-copy', backupId, sourceWorkId, restoredAt, sharedKnowledge: mode,
          },
          relative: `works/${workId}`,
          dir: finalDir,
        }
      } catch (error) {
        if (tempActive) await rm(tempDir, { recursive: true, force: true }).catch(() => {})
        if (renamed) await rm(finalDir, { recursive: true, force: true }).catch(() => {})
        if (error instanceof WorkshopError) throw error
        throw new WorkshopError('restore-failed', `恢复副本失败，已清理临时文件：${errorText(error)}`)
      }
    })
  }

  return {
    backupsRoot,
    fullBackup,
    listFullBackups,
    previewRestore,
    restoreCopy,
    _internals: {
      isKnowledgeRelatedToWork,
      buildKnowledgePlan,
      loadBackup,
    },
  }
}
