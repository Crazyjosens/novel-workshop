/**
 * V0.6-06 read-only task aggregation for the unified task center.
 *
 * This service never starts work, changes stored task records or adds a
 * scheduler. It reads the existing generation jobs, batches, analysis jobs and
 * review jobs, then reports the controls those services already support.
 */
import { join } from 'node:path'
import { summarizeModelCalls } from './models.js'
import { WorkshopError } from './errors.js'
import { KeyedMutex, nowIso, randomShortId, readJson, writeJsonAtomic } from './util.js'

const USAGE_FIELDS = ['inputTokens', 'outputTokens', 'totalTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens']
const STATUS_FILTERS = new Set(['all', 'running', 'failed', 'paused', 'done'])
const KIND_FILTERS = new Set(['all', 'generate', 'batch', 'analysis', 'review', 'practice', 'memory'])
const ACTIVE_STATES = new Set(['queued', 'running'])
const ARCHIVE_SCOPES = new Set(['active', 'archived', 'all'])
const TASK_STATE_FILE = 'task-center.json'
const DEFAULT_LIST_LIMIT = 120
const MAX_LIST_LIMIT = 1000
const MAX_OPERATION_IDS = 500
const MAX_ARCHIVE_CATEGORIES = 50
const CATEGORY_NAME_MAX = 40
const CATEGORY_FILTER_UNCATEGORIZED = new Set(['uncategorized', 'default'])

function emptyTaskState() {
  return { schemaVersion: 1, updatedAt: null, categories: [], records: {} }
}

function normalizeTaskState(raw) {
  const state = emptyTaskState()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return state
  if (typeof raw.updatedAt === 'string') state.updatedAt = raw.updatedAt
  const seenCategories = new Set()
  if (Array.isArray(raw.categories)) {
    for (const item of raw.categories) {
      if (!item || typeof item !== 'object') continue
      const id = typeof item.id === 'string' ? item.id.trim() : ''
      const name = typeof item.name === 'string' ? item.name.trim() : ''
      if (!id || !name || seenCategories.has(id)) continue
      seenCategories.add(id)
      state.categories.push({ id, name, createdAt: typeof item.createdAt === 'string' ? item.createdAt : '' })
      if (state.categories.length >= MAX_ARCHIVE_CATEGORIES) break
    }
  }
  const categoryIds = new Set(state.categories.map(category => category.id))
  const records = raw.records && typeof raw.records === 'object' && !Array.isArray(raw.records) ? raw.records : {}
  for (const [id, rawRecord] of Object.entries(records)) {
    if (!id || !rawRecord || typeof rawRecord !== 'object' || Array.isArray(rawRecord)) continue
    const record = {}
    if (rawRecord.archived === true) {
      record.archived = true
      record.archivedAt = typeof rawRecord.archivedAt === 'string' ? rawRecord.archivedAt : ''
      record.categoryId = typeof rawRecord.categoryId === 'string' && categoryIds.has(rawRecord.categoryId) ? rawRecord.categoryId : ''
    }
    if (typeof rawRecord.deletedAt === 'string' && rawRecord.deletedAt) record.deletedAt = rawRecord.deletedAt
    if (record.archived || record.deletedAt) state.records[id] = record
  }
  return state
}

function cleanCategoryName(value) {
  const name = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (!name) throw new WorkshopError('invalid-input', '分类名称不能为空。')
  if (name.length > CATEGORY_NAME_MAX) {
    throw new WorkshopError('invalid-input', `分类名称不能超过 ${CATEGORY_NAME_MAX} 个字符。`)
  }
  return name
}

function operationIdsOf(input) {
  const raw = Array.isArray(input?.ids) ? input.ids : []
  const ids = []
  const seen = new Set()
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const id = item.trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }
  if (ids.length === 0) throw new WorkshopError('invalid-input', '请先选择任务记录。')
  if (ids.length > MAX_OPERATION_IDS) {
    throw new WorkshopError('invalid-input', `一次最多操作 ${MAX_OPERATION_IDS} 条任务记录。`)
  }
  return ids
}

function protectedReasonOf(task) {
  if (!task) return ''
  const status = String(task.status || '')
  if (task.bucket === 'running' || status === 'queued' || status === 'running') {
    return '任务正在运行，必须保留记录以便停止或恢复'
  }
  if (task.bucket === 'paused' || status === 'paused') {
    return '任务已暂停，继续任务需要这条记录'
  }
  if (status === 'awaiting-choice') {
    return '任务正在等待处理决定，继续任务需要这条记录'
  }
  return ''
}

function taskSortTime(task) {
  return String(task?.updatedAt || task?.createdAt || '')
}

function sortTasks(tasks) {
  tasks.sort((left, right) => taskSortTime(right).localeCompare(taskSortTime(left))
    || String(left.id || '').localeCompare(String(right.id || '')))
  return tasks
}

function messageOf(error, fallback = '操作失败。') {
  if (!error) return fallback
  if (typeof error === 'string') return error
  return error.message || error.error?.message || fallback
}

function normalizeError(value) {
  if (!value) return null
  if (typeof value === 'string') return value.trim() ? { code: '', message: value } : null
  const message = String(value.message || value.error?.message || value.reason || '').trim()
  if (!message) return null
  const code = value.code || value.error?.code || value.details?.llmCode || ''
  const out = { message }
  if (code) out.code = String(code)
  if (value.step) out.step = value.step
  if (value.chapterId) out.chapterId = value.chapterId
  if (value.details?.llmCode) out.llmCode = value.details.llmCode
  if (value.details?.status !== undefined) out.status = value.details.status
  return out
}

function sumUsage(list) {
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
      } else missing = true
    }
    if (seen) {
      out[field] = sum
      any = true
      if (missing) out.partial = true
    }
  }
  return any ? out : null
}

function bucketOf(status) {
  if (['queued', 'running', 'writing', 'reviewing', 'remembering', 'analyzing', 'summarizing'].includes(status)) return 'running'
  if (['failed', 'awaiting-choice'].includes(status)) return 'failed'
  if (status === 'paused') return 'paused'
  return 'done'
}

function draftSnapshot(chapterMap, chapterId, explicitVersionId = null) {
  if (!chapterId) return null
  const chapter = chapterMap.get(chapterId)
  if (!chapter) return null
  if (explicitVersionId === 'original' || (!explicitVersionId && !chapter.selectedVersionId && chapter.original)) {
    const start = Number(chapter.original?.start)
    const end = Number(chapter.original?.end)
    const chars = Number.isFinite(start) && Number.isFinite(end) && end >= start ? end - start : 0
    return { chapterId, chapterTitle: chapter.title || chapterId, versionId: 'original', source: 'original', complete: true, chars, kind: 'original' }
  }
  const versionId = explicitVersionId || chapter.selectedVersionId
  if (!versionId) return null
  const version = (chapter.versions || []).find(item => item.id === versionId)
  if (!version) return null
  const complete = version.complete !== false && version.kind !== 'generated-partial'
  return {
    chapterId,
    chapterTitle: chapter.title || chapterId,
    versionId: version.id,
    source: 'version',
    complete,
    chars: Number(version.chars) || 0,
    kind: version.kind || 'generated',
    ...(version.candidateSetId ? { candidateSetId: version.candidateSetId } : {}),
    ...(Number.isInteger(version.candidateIndex) ? { candidateIndex: version.candidateIndex } : {}),
    ...(Number.isInteger(version.candidateCount) ? { candidateCount: version.candidateCount } : {}),
  }
}

function taskTime(...values) {
  return values.find(value => typeof value === 'string' && value) || ''
}

function control(id, label, extra = {}) {
  return { id, label, ...extra }
}

function publicAttempts(attempts) {
  return (Array.isArray(attempts) ? attempts : []).slice(-6).map((attempt, index) => ({
    index: attempt.index ?? index + 1,
    role: attempt.role || 'primary',
    stage: attempt.stage || '',
    status: attempt.status || 'failed',
    provider: attempt.provider || '',
    model: attempt.model || '',
    source: attempt.source || '',
    requested: attempt.requested || null,
    fallback: attempt.fallback === true || attempt.role === 'fallback',
    ...(attempt.fallbackFrom ? { fallbackFrom: attempt.fallbackFrom } : {}),
    ...(attempt.fallbackReason ? { fallbackReason: attempt.fallbackReason } : {}),
    hostConfirmed: attempt.hostConfirmed === true,
    hostActualModel: attempt.hostActualModel || null,
    usage: attempt.usage || null,
    usageKnown: attempt.usageKnown === true,
    error: normalizeError(attempt.error),
  }))
}

function recordsFromAttempts(task, stage) {
  return (Array.isArray(task.attempts) ? task.attempts : []).map((attempt, index) => ({
    requestId: `${task.id}:${attempt.index ?? index + 1}:${attempt.role || 'primary'}:${index}`,
    stage: attempt.stage || stage,
    role: attempt.role || 'primary', provider: attempt.provider || '', model: attempt.model || '',
    source: attempt.source || attempt.requested?.source || '',
    requested: attempt.requested || undefined,
    fallback: attempt.fallback === true, ...(attempt.fallbackFrom ? { fallbackFrom: attempt.fallbackFrom, fallbackReason: attempt.fallbackReason } : {}),
    status: attempt.status || 'failed', usage: attempt.usage || null,
    usageKnown: attempt.usageKnown === true, error: attempt.error || null,
  }))
}

export function createTaskService({ store, memory, analysis, batch, review, practice = null, models = null, dataRoot = null }) {
  const stateRoot = typeof dataRoot === 'string' && dataRoot.trim()
    ? dataRoot.trim()
    : (typeof store?.dataRoot === 'string' ? store.dataRoot : '')
  const stateFile = stateRoot ? join(stateRoot, TASK_STATE_FILE) : ''
  const stateLock = new KeyedMutex()

  function requireStateFile() {
    if (!stateFile) throw new WorkshopError('task-state-unavailable', '任务记录存储不可用。')
    return stateFile
  }

  async function readState() {
    if (!stateFile) return emptyTaskState()
    let raw
    try {
      raw = await readJson(stateFile, null)
    } catch (error) {
      throw new WorkshopError('task-state-invalid', `任务记录文件无法读取：${messageOf(error)}`)
    }
    return normalizeTaskState(raw)
  }

  async function writeState(state) {
    requireStateFile()
    state.updatedAt = nowIso()
    await writeJsonAtomic(stateFile, state)
    return state
  }

  function publicCategories(state) {
    return state.categories.map(category => ({ id: category.id, name: category.name, createdAt: category.createdAt }))
  }

  function categoryIdOf(state, value) {
    if (value === undefined || value === null) return undefined
    if (typeof value !== 'string') throw new WorkshopError('invalid-input', '归档分类必须是字符串。')
    const id = value.trim()
    if (!id) return ''
    if (!state.categories.some(category => category.id === id)) {
      throw new WorkshopError('task-category-not-found', `找不到归档分类：${id}`)
    }
    return id
  }

  function applyTaskState(tasks, state) {
    const categoryNames = new Map(state.categories.map(category => [category.id, category.name]))
    const out = []
    for (const task of tasks) {
      const record = state.records[task.id]
      if (record?.deletedAt) continue
      const archived = record?.archived === true
      const reason = protectedReasonOf(task)
      task.archived = archived
      task.archivedAt = archived ? (record.archivedAt || '') : null
      task.archiveCategoryId = archived ? (record.categoryId || '') : ''
      task.archiveCategoryName = archived ? (categoryNames.get(record.categoryId) || '') : ''
      task.canArchive = !reason
      task.canDelete = !reason
      if (reason) task.protectedReason = reason
      else delete task.protectedReason
      out.push(task)
    }
    return out
  }

  async function aggregate(workId = '') {
    const works = await store.listWorks()
    const selectedWorks = workId ? works.filter(work => work.id === workId) : works
    const tasks = []
    const warnings = []
    let prices = []
    for (const work of selectedWorks) {
      const result = await workTasks(work)
      tasks.push(...result.tasks)
      warnings.push(...result.warnings)
      if (Array.isArray(result.prices) && result.prices.length) prices = result.prices
    }
    sortTasks(tasks)
    return { tasks, warnings, prices }
  }

  async function aggregateMap() {
    const { tasks } = await aggregate('')
    return new Map(tasks.map(task => [task.id, task]))
  }

  async function workTasks(work) {
    const warnings = []
    const tasks = []
    let opened
    try {
      opened = await store.getWork(work.id)
    } catch (error) {
      warnings.push({ workId: work.id, workTitle: work.title || '', module: '作品', message: messageOf(error) })
      return { tasks, warnings }
    }
    const chapterMap = new Map((opened.chapters || []).map(chapter => [chapter.id, chapter]))
    const titleOf = chapterId => chapterMap.get(chapterId)?.title || chapterId || ''
    try {
      for (const row of await memory?.selectionTasks?.(work.id) || []) {
        const label = { queued: '等待或提取中', failed: '失败', done: '完成', stale: '已换稿，跳过' }[row.status]
        tasks.push({ ...row, taskId: row.id, workId: work.id, workTitle: work.title, kind: 'memory', kindLabel: '记忆',
          chapterTitle: titleOf(row.chapterId), title: titleOf(row.chapterId) + ' · 记忆 ' + row.expected,
          bucket: bucketOf(row.status), statusLabel: label, stageLabel: label, error: normalizeError(row.error),
          controls: row.status === 'failed' ? [control('retry', '重试')] : [] })
      }
    } catch (error) { warnings.push({ workId: work.id, module: '记忆', message: messageOf(error) }) }
    let allJobs = []
    const jobsById = new Map()
    try {
      allJobs = await store.listJobs(work.id, 100)
      for (const job of allJobs) jobsById.set(job.jobId, job)
    } catch (error) {
      warnings.push({ workId: work.id, workTitle: work.title || '', module: '生成任务', message: messageOf(error) })
    }
    let usageRecords = []
    try {
      usageRecords = typeof store.readUsageRecords === 'function'
        ? await store.readUsageRecords({ workId: work.id }) : []
    } catch (error) {
      warnings.push({ workId: work.id, workTitle: work.title || '', module: '调用用量', message: messageOf(error) })
    }
    let prices = []
    try { prices = (await models?.readSettings?.())?.prices || [] } catch {}

    // 1) Single writing / rewrite / trial jobs. Batch child jobs are represented
    // by their parent batch so the same work is not shown twice.
    for (const job of allJobs) {
      if (job.request?.batchId || job.batchId) continue
      if (!['chapter', 'snippet', 'trial'].includes(job.mode)) continue
      try {
        const savedVersionId = job.savedVersionId || job.versionId || null
        const draft = savedVersionId ? draftSnapshot(chapterMap, job.chapterId, savedVersionId) : null
        const savedDraft = draft?.complete ? draft : null
        const partialDraft = draft && !draft.complete ? draft : null
        const status = job.status || 'failed'
        const active = ACTIVE_STATES.has(status)
        const controls = []
        if (active) controls.push(control('stop', '停止生成'))
        else if ((status === 'failed' || status === 'cancelled') && job.request) controls.push(control('retry', '重试'))
        const target = Math.max(1, Number(job.request?.targetChars) || 300)
        const chars = Number(job.chars) || 0
        const anchorChars = Number.isFinite(job.anchorChars) ? job.anchorChars : 0
        const newChars = Number.isFinite(job.newChars) ? job.newChars : Math.max(0, chars - anchorChars)
        const appended = job.baseAppended === true || job.base?.appended === true
        const stageLabel = status === 'queued' ? '等待模型'
          : status === 'running'
            ? ({ resolving: '准备资料与模型', fallback: '尝试备用模型', saving: '保存新版本', 'saving-partial': '保存已输出残稿' }[job.stage] || '生成中')
            : status === 'done' ? (job.mode === 'trial' ? '试写已保存' : '正文已保存')
              : status === 'cancelled' ? '已停止' : '生成失败'
        const modeLabel = job.mode === 'trial' ? '试写' : job.mode === 'snippet' ? '短段' : (job.request?.continuation || job.request?.continueFromTrialId) ? '续写' : '写作'
        tasks.push({
          id: `generate:${job.jobId}`,
          kind: 'generate',
          kindLabel: modeLabel,
          taskId: job.jobId,
          workId: work.id,
          workTitle: work.title || '',
          chapterId: job.chapterId || null,
          chapterTitle: titleOf(job.chapterId),
          title: `${titleOf(job.chapterId) || '未选择章节'} · ${modeLabel}`,
          status,
          bucket: bucketOf(status),
          statusLabel: status === 'queued' ? '排队中' : status === 'running' ? '生成中' : status === 'done' ? (job.mode === 'trial' ? '试写完成' : '已完成') : status === 'cancelled' ? '已停止' : '生成失败',
          stage: job.stage || status,
          stageLabel,
          step: job.stage || status,
          progress: {
            unit: 'chars', done: newChars, total: target, totalChars: chars,
            percent: status === 'done' ? 100 : Math.min(95, Math.max(4, Math.round(newChars / Math.max(1, target * 1.1) * 100))),
            label: `已新增 ${newChars} 字 / 目标约 ${target} 字${appended ? ` · 完整候选共 ${chars} 字` : ''}`,
          },
          createdAt: taskTime(job.createdAt),
          startedAt: job.startedAt || null,
          updatedAt: taskTime(job.updatedAt, job.finishedAt, job.startedAt, job.createdAt),
          finishedAt: job.finishedAt || null,
          error: normalizeError(job.error) || normalizeError(job.saveError),
          saveError: normalizeError(job.saveError),
          usage: job.usage || null,
          actual: job.actual || null,
          attempts: publicAttempts(job.attempts),
          savedDraft,
          partialDraft,
          savedVersionId,
          selected: typeof job.selected === 'boolean' ? job.selected : undefined,
          trialId: job.trialId || null,
          controls,
          artifactKey: [savedDraft?.versionId, partialDraft?.versionId, job.trialId, chars].join(':'),
        })
      } catch (error) {
        warnings.push({ workId: work.id, workTitle: work.title || '', module: '生成任务', message: `生成任务 ${job.jobId} 读取失败：${messageOf(error)}` })
      }
    }

    // 1b) Multi-draft candidate sets (B7-13): candidates stay unselected until
    // the author explicitly picks one; each candidate keeps its own versionId.
    for (const job of allJobs) {
      if (job.mode !== 'candidates') continue
      if (job.request?.batchId || job.batchId) continue
      try {
        const candidates = (Array.isArray(job.candidates) ? job.candidates : []).map((item, position) => {
          const versionId = item?.versionId || null
          const draft = versionId ? draftSnapshot(chapterMap, job.chapterId, versionId) : null
          return {
            index: item?.index ?? position + 1,
            versionId,
            status: item?.status || 'pending',
            complete: item?.complete === true || Boolean(draft?.complete),
            chars: Number(item?.chars) || draft?.chars || 0,
            error: normalizeError(item?.error),
            route: item?.route || null,
            usage: item?.usage || null,
            partialSaved: item?.partialSaved === true,
            ...(draft ? { draft } : {}),
          }
        })
        const total = Math.max(1, candidates.length || Number(job.count) || Number(job.request?.count) || 1)
        const finished = candidates.filter(item => item.complete || item.versionId).length
        const latestComplete = [...candidates].reverse().find(item => item.complete && item.draft) || null
        const latestPartial = [...candidates].reverse().find(item => item.partialSaved && item.draft && !item.complete) || null
        const status = job.status || 'failed'
        const active = ACTIVE_STATES.has(status)
        const controls = []
        if (active) controls.push(control('stop', '停止候选生成'))
        else if ((status === 'failed' || status === 'cancelled') && job.request) controls.push(control('retry', '重试候选生成'))
        const failedCount = candidates.filter(item => item.status === 'failed' || item.error).length
        tasks.push({
          id: `generate:${job.jobId}`,
          kind: 'generate',
          kindLabel: '多稿候选',
          taskId: job.jobId,
          workId: work.id,
          workTitle: work.title || '',
          chapterId: job.chapterId || null,
          chapterTitle: titleOf(job.chapterId),
          title: `${titleOf(job.chapterId) || '未选择章节'} · 多稿候选（${total} 稿）`,
          status,
          bucket: bucketOf(status),
          statusLabel: status === 'queued' ? '排队中' : status === 'running' ? '生成多稿候选' : status === 'done' ? '候选已保存（未选中）' : status === 'cancelled' ? '已停止' : '候选生成失败',
          stage: job.stage || status,
          stageLabel: status === 'queued' ? '等待模型' : status === 'running' ? `正在生成候选 ${Math.min(total, finished + 1)}/${total}` : status === 'done' ? '候选已保存，等待作者选用' : status === 'cancelled' ? '已停止' : '生成失败',
          step: job.stage || status,
          progress: {
            unit: 'candidates', done: finished, total, failed: failedCount,
            percent: status === 'done' ? 100 : Math.round(finished / total * 100),
            label: `已完成 ${finished} / ${total} 个候选${failedCount ? `，失败 ${failedCount} 个` : ''}`,
          },
          createdAt: taskTime(job.createdAt),
          startedAt: job.startedAt || null,
          updatedAt: taskTime(job.updatedAt, job.finishedAt, job.startedAt, job.createdAt),
          finishedAt: job.finishedAt || null,
          error: normalizeError(job.error) || (failedCount > 0 ? { code: 'some-candidates-failed', message: `${failedCount} 个候选生成失败；已完成的候选仍可查看。` } : null),
          usage: job.usage || sumUsage(candidates.map(item => item.usage)),
          actual: job.actual || [...candidates].reverse().find(item => item.route)?.route || null,
          attempts: publicAttempts(job.attempts),
          savedDraft: latestComplete?.draft?.complete ? latestComplete.draft : null,
          partialDraft: latestPartial?.draft || null,
          savedVersionId: latestComplete?.versionId || null,
          selected: false,
          candidateSetId: job.jobId,
          candidates: candidates.map(({ draft, ...item }) => item),
          trialId: null,
          controls,
          artifactKey: [candidates.map(item => `${item.versionId || ''}:${item.status || ''}`).join(','), status].join(':'),
        })
      } catch (error) {
        warnings.push({ workId: work.id, workTitle: work.title || '', module: '多稿候选任务', message: `候选任务 ${job.jobId} 读取失败：${messageOf(error)}` })
      }
    }

    // 2) Batch writing.
    if (batch && typeof batch.listBatches === 'function' && typeof batch.state === 'function') {
      try {
        const list = await batch.listBatches(work.id, 500)
        for (const summary of list) {
          let state
          try {
            state = await batch.state(work.id, summary.batchId, { includeWorkingMemory: false })
          } catch (error) {
            warnings.push({ workId: work.id, workTitle: work.title || '', module: '连写任务', message: `批次 ${summary.batchId} 读取失败：${messageOf(error)}` })
            continue
          }
          const item = state?.batch
          if (!item) continue
          const chapters = Array.isArray(item.chapters) ? item.chapters : []
          const failedChapter = chapters.find(chapter => chapter.status === 'failed' || chapter.error)
          const cursorChapter = item.cursor?.chapterId ? chapters.find(chapter => chapter.chapterId === item.cursor.chapterId) : null
          const pendingChapter = chapters.find(chapter => chapter.writeStatus !== 'done' && chapter.status !== 'skipped')
          const targetChapter = cursorChapter || failedChapter || pendingChapter || chapters[0] || null
          const targetChapterId = targetChapter?.chapterId || null
          const selected = draftSnapshot(chapterMap, targetChapterId)
          let savedDraft = selected?.complete ? selected : null
          let partialDraft = selected && !selected.complete ? selected : null
          if (targetChapter?.partialVersionId) {
            const partial = draftSnapshot(chapterMap, targetChapterId, targetChapter.partialVersionId)
            if (partial && !partial.complete) partialDraft = partial
          }
          if (!savedDraft && targetChapter?.finalVersionId) {
            const final = draftSnapshot(chapterMap, targetChapterId, targetChapter.finalVersionId)
            if (final?.complete) savedDraft = final
          }
          const status = item.status || 'failed'
          const failedStep = item.error?.step || item.pauseReason?.step || (['write', 'review', 'memory'].includes(item.cursor?.step) ? item.cursor.step : null)
          const progress = item.progress || { total: chapters.length, done: 0, skipped: 0, failed: 0 }
          const total = Math.max(0, Number(progress.total) || 0)
          const finishedCount = (Number(progress.done) || 0) + (Number(progress.skipped) || 0)
          const controls = []
          if (status === 'queued' || status === 'running') {
            controls.push(control('pause', '暂停'))
            controls.push(control('end', '结束', { danger: true }))
          } else if (status === 'paused') {
            controls.push(control('resume', '继续'))
            controls.push(control('end', '结束', { danger: true }))
          } else if (status === 'awaiting-choice') {
            controls.push(control('retry', '重试当前步骤', { step: failedStep, chapterId: targetChapterId }))
            if (failedStep === 'write' && selected?.complete) {
              controls.push(control('continue', '编辑后继续', { step: failedStep, chapterId: targetChapterId }))
            }
            if (failedStep && failedStep !== 'write') {
              controls.push(control('skip', '跳过此步骤', { target: 'step', step: failedStep, chapterId: targetChapterId }))
            }
            controls.push(control('skip', '跳过本章', { target: 'chapter', step: failedStep || 'write', chapterId: targetChapterId, danger: true }))
            controls.push(control('end', '结束', { danger: true }))
          }
          const baseError = normalizeError(item.error) || normalizeError(item.pauseReason?.message)
          const error = baseError && status === 'awaiting-choice'
            ? { ...baseError, message: item.pauseReason?.message || baseError.message }
            : baseError
          const enrichedError = error ? {
            ...error,
            ...(failedStep ? { step: failedStep } : error.step ? { step: error.step } : {}),
            ...(targetChapterId ? { chapterId: targetChapterId } : error.chapterId ? { chapterId: error.chapterId } : {}),
            message: item.pauseReason?.message || error.message,
          } : null
          const usage = sumUsage([
            ...chapters.map(chapter => jobsById.get(chapter.jobId)?.usage),
            ...chapters.map(chapter => chapter.review?.usage),
          ])
          const rangeIds = Array.isArray(item.range?.chapterIds) ? item.range.chapterIds : []
          tasks.push({
            id: `batch:${item.batchId}`,
            kind: 'batch',
            kindLabel: '连写',
            taskId: item.batchId,
            workId: work.id,
            workTitle: work.title || '',
            chapterId: targetChapterId,
            chapterTitle: titleOf(targetChapterId),
            title: `${titleOf(rangeIds[0]) || rangeIds[0] || '连写'}${rangeIds.length > 1 ? ` 等 ${rangeIds.length} 章` : ''} · 连写`,
            status,
            bucket: bucketOf(status),
            statusLabel: ({
              queued: '排队中', running: '连写中', paused: '已暂停', 'awaiting-choice': '失败，等待处理',
              done: '已完成', cancelled: '已结束', accepted: '已确认',
            })[status] || status,
            stage: failedStep || item.cursor?.step || status,
            stageLabel: status === 'awaiting-choice' ? `${({ write: '正文生成', review: '审稿修订', memory: '记忆维护' })[failedStep] || '步骤'}失败`
              : status === 'running' ? `${({ write: '生成正文', review: '审稿修订', memory: '维护临时前情' })[item.cursor?.step] || '连写中'}`
                : status === 'paused' ? '等待继续' : status === 'queued' ? '等待开始' : status === 'accepted' ? '已确认' : status === 'cancelled' ? '已结束' : '已完成',
            step: failedStep || item.cursor?.step || null,
            progress: {
              unit: 'chapters', done: Number(progress.done) || 0, total,
              skipped: Number(progress.skipped) || 0, failed: Number(progress.failed) || 0,
              percent: status === 'done' || status === 'accepted' ? 100 : total > 0 ? Math.round(finishedCount / total * 100) : 0,
              label: `已完成 ${Number(progress.done) || 0} / ${total} 章${progress.skipped ? `，跳过 ${progress.skipped} 章` : ''}${progress.failed ? `，失败 ${progress.failed} 章` : ''}`,
            },
            createdAt: taskTime(item.createdAt),
            startedAt: item.startedAt || null,
            updatedAt: taskTime(item.updatedAt, item.finishedAt, item.startedAt, item.createdAt),
            finishedAt: item.finishedAt || null,
            error: enrichedError,
            usage,
            actual: null,
            usageJobIds: chapters.map(chapter => chapter.jobId).filter(Boolean),
            attempts: [],
            chapters: chapters.map(chapter => ({
              chapterId: chapter.chapterId,
              title: chapter.title || titleOf(chapter.chapterId),
              status: chapter.status || 'pending',
              writeStatus: chapter.writeStatus || 'pending',
              reviewStatus: chapter.reviewStatus || 'pending',
              memoryStatus: chapter.memoryStatus || 'pending',
              versionId: chapter.finalVersionId || chapter.versionId || null,
              partialVersionId: chapter.partialVersionId || null,
              error: normalizeError(chapter.error),
              note: chapter.note || '',
            })),
            range: { chapterIds: rangeIds, startChapterId: item.range?.startChapterId || rangeIds[0] || null, endChapterId: item.range?.endChapterId || rangeIds.at(-1) || null, approvalIds: item.range?.approvalIds || [] },
            savedDraft,
            partialDraft,
            trialId: null,
            controls,
            artifactKey: [savedDraft?.versionId, partialDraft?.versionId, targetChapterId].join(':'),
          })
        }
      } catch (error) {
        warnings.push({ workId: work.id, workTitle: work.title || '', module: '连写任务', message: messageOf(error) })
      }
    }

    // 3) Analysis / apprentice learning jobs.
    if (analysis && typeof analysis.listJobs === 'function' && typeof analysis.getProgress === 'function') {
      try {
        const progress = await analysis.getProgress(work.id)
        const jobs = await analysis.listJobs(work.id, 100)
        for (const job of jobs) {
          try {
            const status = job.status || 'failed'
            const failedChapters = Number(job.failedChapters) || 0
            const completedChapters = Number(job.completedChapters) || 0
            const totalChapters = Number(job.totalChapters) || 0
            const hasFailure = status === 'failed' || failedChapters > 0
            const failedDetails = (failedChapters > 0 || status === 'failed')
              ? (progress.chapters || []).filter(row => row.status === 'failed' || row.error).slice(0, 20).map(row => ({
                chapterId: row.chapterId, title: row.title || titleOf(row.chapterId), error: normalizeError(row.error),
              }))
              : []
            const currentChapterId = job.currentChapterId || failedDetails[0]?.chapterId || job.targets?.[0]?.chapterId || null
            const active = ACTIVE_STATES.has(status)
            const summaryOnly = job.scope === 'summary'
            const controls = []
            if (active) controls.push(control('stop', '停止分析'))
            else if ((status === 'failed' || status === 'cancelled' || (status === 'done' && failedChapters > 0))) {
              controls.push(control('retry', summaryOnly ? '重新汇总' : '重试未完成章'))
            }
            const error = normalizeError(job.error) || (failedChapters > 0
              ? { code: 'some-chapters-failed', message: `${failedChapters} 章处理失败；已成功的结果已保存，可重试未完成章。` }
              : null)
            const stageLabel = status === 'queued' ? '等待开始'
              : status === 'running' ? (job.stage === 'summarizing' ? '正在汇总学习笔记' : '正在逐章分析')
                : status === 'cancelled' ? '已停止'
                  : hasFailure ? (failedChapters > 0 ? `有 ${failedChapters} 章失败` : '分析失败') : '已完成'
            tasks.push({
              id: `analysis:${job.jobId}`,
              kind: 'analysis',
              kindLabel: '拆书/学习',
              taskId: job.jobId,
              workId: work.id,
              workTitle: work.title || '',
              chapterId: currentChapterId,
              chapterTitle: titleOf(currentChapterId),
              title: summaryOnly ? '学习笔记汇总' : currentChapterId ? `拆书 · ${titleOf(currentChapterId)}` : `拆书学习 · ${totalChapters} 章`,
              status,
              bucket: active ? 'running' : hasFailure ? 'failed' : bucketOf(status),
              statusLabel: status === 'queued' ? '排队中' : status === 'running' ? (job.stage === 'summarizing' ? '正在汇总' : '分析中') : status === 'cancelled' ? '已停止' : hasFailure ? '有章节失败' : '已完成',
              stage: job.stage || status,
              stageLabel,
              step: job.stage || status,
              progress: {
                unit: 'chapters', done: completedChapters, total: totalChapters, failed: failedChapters,
                segmentsDone: Number(job.completedSegments) || 0, segmentsTotal: Number(job.totalSegments) || 0,
                percent: totalChapters > 0 ? Math.min(100, Math.round((completedChapters + failedChapters) / totalChapters * 100))
                  : (status === 'done' && !hasFailure ? 100 : null),
                label: summaryOnly ? (status === 'done' && !hasFailure ? '学习笔记已汇总' : '汇总全书学习笔记')
                  : `已处理 ${completedChapters} / ${totalChapters} 章${failedChapters ? `，失败 ${failedChapters} 章` : ''}`,
              },
              createdAt: taskTime(job.createdAt),
              startedAt: job.startedAt || null,
              updatedAt: taskTime(job.updatedAt, job.finishedAt, job.startedAt, job.createdAt),
              finishedAt: job.finishedAt || null,
              error,
              failedChapters: failedDetails,
              savedCount: completedChapters,
              summaryGenerated: job.summaryGenerated === true,
              usage: job.usage || null,
              actual: job.actual || null,
              attempts: publicAttempts(job.attempts),
              savedDraft: null,
              partialDraft: null,
              trialId: null,
              analysisRequest: summaryOnly
                ? { scope: 'summary', includeSummary: true, segmentChars: job.segmentChars || 3200, ...(job.modelOverride ? { modelOverride: job.modelOverride } : {}) }
                : { scope: 'missing', includeSummary: true, segmentChars: job.segmentChars || 3200, ...(job.modelOverride ? { modelOverride: job.modelOverride } : {}) },
              controls,
              artifactKey: `${completedChapters}:${failedChapters}:${job.stage || status}:${job.summaryGenerated ? 1 : 0}`,
            })
          } catch (error) {
            warnings.push({ workId: work.id, workTitle: work.title || '', module: '拆书任务', message: `分析任务 ${job.jobId} 读取失败：${messageOf(error)}` })
          }
        }
      } catch (error) {
        warnings.push({ workId: work.id, workTitle: work.title || '', module: '拆书任务', message: messageOf(error) })
      }
    }

    // 3b) Special learning targets (kept separate from regular chapter analysis).
    if (analysis && typeof analysis.listSpecialLearningJobs === 'function') {
      try {
        const jobs = await analysis.listSpecialLearningJobs(work.id, 100)
        if (jobs.length > 0) {
          const special = typeof analysis.getSpecialLearning === 'function'
            ? await analysis.getSpecialLearning(work.id)
            : { targets: [] }
          const targetMap = new Map((special.targets || []).map(target => [target.id, target]))
          for (const job of jobs) {
            try {
              const targetIds = Array.isArray(job.targetIds)
                ? job.targetIds.filter(id => typeof id === 'string' && id) : []
              const jobTargets = targetIds.map(id => targetMap.get(id)).filter(Boolean)
              const totalTargets = Number(job.totalTargets) || targetIds.length
              const completedTargets = Array.isArray(job.completedTargets) ? job.completedTargets.length : 0
              const failedTargets = Array.isArray(job.failedTargets) ? job.failedTargets.length : 0
              const status = job.status || 'failed'
              const active = ACTIVE_STATES.has(status)
              const paused = status === 'paused'
              const hasFailure = failedTargets > 0 || status === 'failed'
              const controls = []
              if (active) controls.push(control('stop', '停止学习'))
              else if (paused || hasFailure || status === 'cancelled') controls.push(control('retry', '续学未完成'))
              const focusTarget = jobTargets.find(target => target.status === 'running')
                || jobTargets.find(target => target.status === 'failed')
                || jobTargets.find(target => target.status === 'paused' || target.status === 'pending')
                || jobTargets[0] || null
              const focusChapterId = focusTarget?.chapterId || null
              const firstTarget = jobTargets[0] || null
              let title
              if (targetIds.length === 1 && firstTarget) {
                const questionBrief = firstTarget.question ? String(firstTarget.question).slice(0, 28) : (firstTarget.dimension || '专项')
                title = `专项学习 · ${firstTarget.chapterTitle || titleOf(firstTarget.chapterId) || '章节'} · ${questionBrief}`
              } else if (focusTarget) {
                title = `专项学习 · ${focusTarget.chapterTitle || titleOf(focusTarget.chapterId) || '多章'} 等 ${Math.max(totalTargets, jobTargets.length)} 个目标`
              } else {
                title = `专项学习 · ${Math.max(totalTargets, targetIds.length)} 个目标`
              }
              const bucket = active ? 'running' : paused ? 'paused' : (hasFailure || status === 'cancelled') ? 'failed' : bucketOf(status)
              const statusLabel = status === 'queued' ? '排队中'
                : status === 'running' ? '专项学习中'
                  : paused ? '已暂停'
                    : status === 'done' ? '已完成'
                      : failedTargets > 0 ? '有目标失败' : '学习失败'
              const stageLabel = status === 'queued' ? '等待开始'
                : status === 'running'
                  ? (String(job.stage || '').startsWith('learning')
                    ? `正在学习 ${Math.min(Math.max(1, totalTargets), completedTargets + failedTargets + 1)}/${totalTargets}`
                    : '正在专项学习')
                  : paused ? '已暂停，可续学未完成'
                    : status === 'done' ? '学习完成'
                      : failedTargets > 0 ? `有 ${failedTargets} 个目标失败` : '学习失败'
              const percent = status === 'done' && !hasFailure
                ? 100
                : totalTargets > 0 ? Math.min(active ? 99 : 100, Math.round((completedTargets + failedTargets) / totalTargets * 100)) : 0
              const unfinishedIds = (special.targets || []).filter(target => target.status !== 'done').map(target => target.id)
              tasks.push({
                id: `special:${job.jobId}`,
                kind: 'analysis',
                kindLabel: '专项学习',
                taskId: job.jobId,
                workId: work.id,
                workTitle: work.title || '',
                chapterId: focusChapterId,
                chapterTitle: titleOf(focusChapterId),
                title,
                status,
                bucket,
                statusLabel,
                stage: job.stage || status,
                stageLabel,
                step: job.stage || status,
                progress: {
                  unit: 'targets', done: completedTargets, failed: failedTargets, total: totalTargets, percent,
                  label: `已学 ${completedTargets} / 失败 ${failedTargets} / 总数 ${totalTargets}`,
                },
                createdAt: taskTime(job.createdAt),
                startedAt: job.startedAt || null,
                updatedAt: taskTime(job.updatedAt, job.finishedAt, job.startedAt, job.createdAt),
                finishedAt: job.finishedAt || null,
                error: normalizeError(job.error),
                usage: job.usage || sumUsage((job.attempts || []).map(attempt => attempt.usage)),
                actual: job.actual || null,
                attempts: publicAttempts(job.attempts),
                savedDraft: null,
                partialDraft: null,
                trialId: null,
                analysisRequest: {
                  scope: 'special',
                  targetIds: targetIds.length > 0 ? targetIds : unfinishedIds,
                  ...(job.modelOverride ? { modelOverride: job.modelOverride } : {}),
                },
                controls,
                artifactKey: `special:${completedTargets}:${failedTargets}:${status}:${completedTargets + failedTargets}`,
              })
            } catch (error) {
              warnings.push({ workId: work.id, workTitle: work.title || '', module: '专项学习任务', message: `专项学习任务 ${job.jobId} 读取失败：${messageOf(error)}` })
            }
          }
        }
      } catch (error) {
        warnings.push({ workId: work.id, workTitle: work.title || '', module: '专项学习任务', message: messageOf(error) })
      }
    }

    // 4) Review / revision jobs.
    if (review && typeof review.listJobs === 'function') {
      try {
        const jobs = await review.listJobs(work.id)
        for (const job of (jobs || []).slice(0, 60)) {
          try {
            const status = job.status || 'failed'
            const rounds = Math.max(1, Number(job.rounds) || 1)
            const currentRound = Math.min(rounds, Math.max(0, Number(job.currentRound) || 0))
            const history = Array.isArray(job.roundsHistory) ? job.roundsHistory : []
            const lastFailed = [...history].reverse().find(item => item.status === 'failed')
            const lastRouted = [...history].reverse().find(item => item.route)
            const active = ACTIVE_STATES.has(status)
            const latestDraft = job.latestVersionId ? draftSnapshot(chapterMap, job.chapterId, job.latestVersionId) : null
            const controls = []
            if (active) controls.push(control('stop', '停止审稿'))
            else if (status === 'failed' || status === 'cancelled') controls.push(control('retry', '重试审稿'))
            const isAnnotate = job.action === 'annotate'
            const isDeep = job.reviewKind === 'deep'
            const isReader = isDeep && job.perspectiveRole === 'reader'
            const actionLabel = isAnnotate ? '逐条旁批' : isDeep ? '深审' : job.action === 'revise' ? '审稿改稿' : '只审不改'
            const annotations = Array.isArray(job.issues) ? job.issues : []
            const pendingAnnotations = isAnnotate ? annotations.filter(item => (item.disposition || 'pending') === 'pending').length : 0
            const coverage = isDeep && job.coverage ? job.coverage : null
            const deepProgressLabel = coverage
              ? `已审 ${Number(coverage.coveredCount) || 0} / ${Number(coverage.requestedCount) || 0} 章${coverage.uncoveredChapters?.length ? `，未覆盖 ${coverage.uncoveredChapters.length} 项` : ''}${coverage.failedRanges?.length ? `，失败 ${coverage.failedRanges.length} 项` : ''}`
              : `第 ${status === 'done' ? rounds : Math.max(1, currentRound)} / ${rounds} 轮`
            const statusLabel = status === 'queued' ? '排队中'
              : status === 'running'
                ? (isAnnotate ? '生成旁批中' : isReader ? '模拟读者审读中' : isDeep ? '深审中' : job.action === 'revise' ? '改稿中' : '审稿中')
                : status === 'done' ? (isAnnotate ? '旁批已生成' : isDeep ? '深审完成' : '已完成')
                  : status === 'cancelled' ? '已停止' : (isAnnotate ? '旁批失败' : '审稿失败')
            const stageLabel = status === 'queued' ? '等待开始'
              : status === 'running' ? (isAnnotate || isDeep ? (isReader ? '模拟读者审读中' : isDeep ? '深审中' : '生成旁批中') : `第 ${Math.max(1, currentRound)} / ${rounds} 轮`)
                : status === 'done' ? (isAnnotate ? '旁批已生成' : isDeep ? '深审完成' : '审稿完成')
                  : status === 'cancelled' ? '已停止' : '审稿失败'
            const legacyRequest = {
              action: job.action === 'revise' ? 'revise' : (isAnnotate ? 'annotate' : 'review'),
              rounds: job.action === 'revise' ? rounds : 1,
              instructions: job.instructions || '',
              ...(job.startVersionId ? { versionId: job.startVersionId } : {}),
              targetParagraphs: Array.isArray(job.targetParagraphs) ? job.targetParagraphs : [],
              preserveQuotes: Array.isArray(job.preserveQuotes) ? job.preserveQuotes : [],
              ...(job.modelOverride ? { modelOverride: job.modelOverride } : {}),
            }
            const reviewRequest = isAnnotate
              ? {
                  ...legacyRequest,
                  annotationKind: job.annotationKind || 'annotate',
                  ...(job.anchorMode ? { anchorMode: job.anchorMode } : {}),
                  ...(job.selection ? { selection: job.selection } : {}),
                }
              : isDeep
                ? {
                    action: 'review', rounds: 1, instructions: job.instructions || '',
                    ...(job.startVersionId ? { versionId: job.startVersionId } : {}),
                    ...(job.focusChapterId ? { chapterId: job.focusChapterId } : {}),
                    targetParagraphs: Array.isArray(job.targetParagraphs) ? job.targetParagraphs : [],
                    preserveQuotes: Array.isArray(job.preserveQuotes) ? job.preserveQuotes : [],
                    ...(job.modelOverride ? { modelOverride: job.modelOverride } : {}),
                    dimensions: Array.isArray(job.dimensions) ? job.dimensions : [],
                    perspective: job.perspective || 'editor',
                    customPerspective: job.customPerspective || '',
                    scopeType: job.scopeType || 'chapter',
                    volumeId: job.volumeId || '',
                    startChapterId: job.startChapterId || '',
                    endChapterId: job.endChapterId || '',
                    ...(Number.isFinite(Number(job.chapterStep)) ? { chapterStep: Number(job.chapterStep) } : {}),
                    readingPosition: job.readingPosition
                      ? { chapterId: job.readingPosition.chapterId, paragraphEnd: job.readingPosition.paragraphEnd }
                      : null,
                    ...(job.selection ? { selection: job.selection } : {}),
                  }
                : legacyRequest
            const baseArtifact = [job.latestVersionId, currentRound, status]
            if ((isAnnotate || isDeep) && job.updatedAt) baseArtifact.push(job.updatedAt)
            if (isAnnotate) baseArtifact.push(pendingAnnotations)
            tasks.push({
              id: `review:${job.jobId}`,
              kind: 'review',
              kindLabel: isAnnotate ? '旁批' : isDeep ? '深审' : '审稿',
              taskId: job.jobId,
              workId: work.id,
              workTitle: work.title || '',
              chapterId: job.chapterId || null,
              chapterTitle: titleOf(job.chapterId),
              title: `${titleOf(job.chapterId) || '未选择章节'} · ${actionLabel}`,
              status,
              bucket: bucketOf(status),
              statusLabel,
              stage: status,
              stageLabel,
              step: status,
              progress: {
                unit: 'rounds', done: status === 'done' ? rounds : currentRound, total: rounds,
                percent: status === 'done' ? 100 : Math.round(currentRound / rounds * 100),
                label: isDeep ? deepProgressLabel : (isAnnotate ? `待处置旁批 ${pendingAnnotations} / 共 ${annotations.length} 条` : `第 ${status === 'done' ? rounds : Math.max(1, currentRound)} / ${rounds} 轮`),
              },
              createdAt: taskTime(job.createdAt),
              startedAt: status === 'running' ? job.updatedAt || job.createdAt : null,
              updatedAt: taskTime(job.updatedAt, job.finishedAt, job.createdAt),
              finishedAt: job.finishedAt || null,
              error: normalizeError(job.error) || normalizeError(lastFailed?.error),
              issuesCount: annotations.length,
              savedVersionIds: Array.isArray(job.savedVersionIds) ? job.savedVersionIds : [],
              usage: sumUsage(history.map(item => item.usage)),
              actual: lastRouted?.route || null,
              attempts: history.slice(-6).map((item, index) => ({
                index: item.round ?? index + 1,
                role: 'primary',
                stage: 'review',
                status: item.status === 'failed' ? 'failed' : 'done',
                provider: item.route?.provider || '',
                model: item.route?.model || '',
                source: item.route?.source || '',
                requested: item.route ? { provider: item.route.provider || '', model: item.route.model || '', source: item.route.source || '' } : null,
                fallback: false,
                hostConfirmed: false,
                hostActualModel: null,
                usage: item.usage || null,
                usageKnown: Boolean(item.usage && Number.isFinite(item.usage.inputTokens) && Number.isFinite(item.usage.outputTokens)),
                error: normalizeError(item.error),
              })),
              savedDraft: latestDraft?.complete ? latestDraft : null,
              partialDraft: latestDraft && !latestDraft.complete ? latestDraft : null,
              trialId: null,
              reviewRequest,
              ...(isAnnotate ? {
                reviewKind: 'annotation',
                annotationKind: job.annotationKind || 'annotate',
                anchorMode: job.anchorMode || 'chapter',
                ...(job.selection ? { selection: job.selection } : {}),
                annotations,
                pendingAnnotations,
                disposedAnnotations: annotations.length - pendingAnnotations,
              } : {}),
              ...(isDeep ? {
                reviewKind: 'deep',
                dimensions: Array.isArray(job.dimensions) ? job.dimensions : [],
                perspective: job.perspective || 'editor',
                perspectiveLabel: job.perspectiveLabel || '',
                customPerspective: job.customPerspective || '',
                perspectiveRole: job.perspectiveRole || 'editor',
                scopeType: job.scopeType || 'chapter',
                targetChapterIds: Array.isArray(job.targetChapterIds) ? job.targetChapterIds : [],
                coverage,
                readingPosition: job.readingPosition || null,
                cutoff: job.cutoff || (coverage?.cutoff || null),
                readerReport: job.readerReport || null,
                readerReports: Array.isArray(job.readerReports) ? job.readerReports : [],
                verdict: job.verdict || null,
              } : {}),
              controls,
              artifactKey: baseArtifact.join(':'),
            })
          } catch (error) {
            warnings.push({ workId: work.id, workTitle: work.title || '', module: '审稿任务', message: `审稿任务 ${job.jobId} 读取失败：${messageOf(error)}` })
          }
        }
      } catch (error) {
        warnings.push({ workId: work.id, workTitle: work.title || '', module: '审稿任务', message: messageOf(error) })
      }
    }

    // 5) Voluntary practice plans (isolated from manuscript versions).
    if (practice && typeof practice.listForTasks === 'function') {
      try {
        const plans = await practice.listForTasks(work.id)
        for (const plan of (plans || []).slice(0, 200)) {
          try {
            const status = plan.status || 'queued'
            const controls = []
            if (status === 'running') controls.push(control('pause', '暂停练习'))
            else if (status === 'paused') controls.push(control('resume', '继续练习'))
            else if (status === 'queued' || status === 'failed') controls.push(control('start', '开始练习'))
            const attemptsDone = Number(plan.attemptsDone) || 0
            const attemptsTarget = Math.max(1, Number(plan.attemptsTarget) || 1)
            const answers = Array.isArray(plan.answers) ? plan.answers : []
            const lastAnswer = [...answers].reverse().find(answer => answer.status === 'done' && answer.route)
            const statusLabel = ({
              queued: '排队中', running: '作答中', paused: '已暂停', failed: '失败，可继续',
              answered: '回答已保存，待对照', completed: '已完成', cancelled: '已取消',
            })[status] || status
            const stageLabel = status === 'queued' ? '等待作者主动开始'
              : status === 'running' ? '按隔离题面作答'
                : status === 'paused' ? '已暂停，可从已完成回答继续'
                  : status === 'failed' ? '上次作答失败，可继续'
                    : status === 'answered' ? '全部回答已保存，可对照原章'
                      : status === 'completed' ? '作者已对照并评价' : '已取消'
            tasks.push({
              id: `practice:${plan.planId}`,
              kind: 'practice',
              kindLabel: '自愿练习',
              taskId: plan.planId,
              workId: work.id,
              workTitle: work.title || '',
              chapterId: null,
              chapterTitle: '',
              title: plan.title || `自愿练习 · ${plan.targetChapterTitle || plan.targetChapterId || ''}`,
              status,
              bucket: bucketOf(status),
              statusLabel,
              stage: status,
              stageLabel,
              step: status,
              progress: {
                unit: 'attempts', done: attemptsDone, total: attemptsTarget,
                percent: status === 'completed' ? 100 : Math.round(attemptsDone / attemptsTarget * 100),
                label: `已保存回答 ${attemptsDone} / ${attemptsTarget} 次${plan.revealed ? ' · 已对照' : ''}`,
              },
              createdAt: taskTime(plan.createdAt),
              startedAt: plan.startedAt || null,
              updatedAt: taskTime(plan.updatedAt, plan.createdAt),
              finishedAt: plan.completedAt || null,
              error: normalizeError(plan.error),
              usage: null,
              actual: lastAnswer?.route ? { provider: lastAnswer.route.provider, model: lastAnswer.route.model } : null,
              attempts: answers.filter(answer => answer.status !== 'done' || answer.text).map((answer, index) => ({
                index: answer.index ?? index + 1,
                role: 'primary', stage: 'practice', status: answer.status || 'failed',
                provider: answer.route?.provider || '', model: answer.route?.model || '',
                source: answer.source || answer.route?.source || '', requested: answer.route || null,
                fallback: false, hostConfirmed: false, hostActualModel: null,
                usage: answer.usage || null, usageKnown: answer.usageKnown === true,
                error: normalizeError(answer.error),
              })),
              savedDraft: null,
              partialDraft: null,
              trialId: null,
              controls,
              artifactKey: `practice:${status}:${attemptsDone}:${plan.updatedAt || ''}`,
            })
          } catch (error) {
            warnings.push({ workId: work.id, workTitle: work.title || '', module: '练习任务', message: `练习计划 ${plan.planId} 读取失败：${messageOf(error)}` })
          }
        }
      } catch (error) {
        warnings.push({ workId: work.id, workTitle: work.title || '', module: '练习任务', message: messageOf(error) })
      }
    }

    const recordsByJob = new Map()
    for (const record of usageRecords) {
      if (!record?.jobId) continue
      const list = recordsByJob.get(record.jobId) || []
      list.push(record)
      recordsByJob.set(record.jobId, list)
    }
    const stageByKind = { generate: 'write', batch: 'write', analysis: 'analysis', review: 'review', practice: 'practice' }
    for (const task of tasks) {
      const jobIds = [task.taskId, ...(Array.isArray(task.usageJobIds) ? task.usageJobIds : [])].filter(Boolean)
      let records = jobIds.flatMap(id => recordsByJob.get(id) || [])
      if (records.length === 0) records = recordsFromAttempts(task, stageByKind[task.kind] || 'other')
      task.modelUsage = summarizeModelCalls(records, { prices })
      Object.defineProperty(task, '__usageRecords', { value: records, enumerable: false })
    }

    return { tasks, warnings, prices }
  }

  async function list(input = {}) {
    const workId = typeof input.workId === 'string' && input.workId.trim() ? input.workId.trim() : ''
    const status = STATUS_FILTERS.has(input.status) ? input.status : 'all'
    const kind = KIND_FILTERS.has(input.kind) ? input.kind : 'all'
    const archiveScope = ARCHIVE_SCOPES.has(input.archived)
      ? input.archived
      : (input.archived === true ? 'archived' : (input.archived === false ? 'active' : 'active'))
    const rawCategory = typeof input.category === 'string' ? input.category.trim() : ''
    const categoryFilter = archiveScope === 'active' || !rawCategory ? 'all' : rawCategory
    const offsetInput = Number(input.offset)
    const offset = Number.isFinite(offsetInput) ? Math.max(0, Math.floor(offsetInput)) : 0
    const limitInput = Number(input.limit)
    const limit = Number.isFinite(limitInput) && limitInput > 0
      ? Math.max(1, Math.min(MAX_LIST_LIMIT, Math.floor(limitInput)))
      : DEFAULT_LIST_LIMIT
    const { tasks: rawTasks, warnings, prices } = await aggregate(workId)
    let state = emptyTaskState()
    if (stateFile) {
      try {
        state = await readState()
      } catch (error) {
        warnings.push({ workId: workId || '', workTitle: '', module: '任务记录', message: messageOf(error) })
      }
    }
    const alive = applyTaskState(rawTasks, state)
    const byKind = kind === 'all' ? alive : alive.filter(task => task.kind === kind)
    const archiveCounts = { active: 0, archived: 0, all: byKind.length }
    for (const task of byKind) {
      if (task.archived) archiveCounts.archived += 1
      else archiveCounts.active += 1
    }
    const inScope = task => archiveScope === 'all'
      ? true
      : (archiveScope === 'archived' ? task.archived === true : task.archived !== true)
    const matchesCategory = task => {
      if (archiveScope === 'active' || categoryFilter === 'all') return true
      if (task.archived !== true) return false
      if (CATEGORY_FILTER_UNCATEGORIZED.has(categoryFilter)) return !task.archiveCategoryId
      return task.archiveCategoryId === categoryFilter
    }
    const base = byKind.filter(task => inScope(task) && matchesCategory(task))
    const counts = { all: base.length, running: 0, failed: 0, paused: 0, done: 0 }
    for (const task of base) counts[task.bucket] = (counts[task.bucket] || 0) + 1
    const filtered = status === 'all' ? base : base.filter(task => task.bucket === status)
    const total = filtered.length
    const start = Math.min(offset, total)
    const visible = filtered.slice(start, start + limit)
    const hasMore = start + visible.length < total
    // Aggregate usage over the full filtered scope, not only the current page.
    const usageSummary = summarizeModelCalls(filtered.flatMap(task => task.__usageRecords || []), { prices })
    return {
      tasks: visible,
      total,
      truncated: hasMore,
      counts,
      warnings,
      usageSummary,
      workId: workId || null,
      generatedAt: new Date().toISOString(),
      offset: start,
      limit,
      hasMore,
      nextOffset: hasMore ? start + visible.length : null,
      archive: {
        scope: archiveScope,
        category: categoryFilter,
        categories: publicCategories(state),
        counts: archiveCounts,
      },
    }
  }

  async function archive(input = {}) {
    requireStateFile()
    const ids = operationIdsOf(input)
    return stateLock.run('task-center', async () => {
      const state = await readState()
      const categoryId = categoryIdOf(state, input.categoryId)
      const taskMap = await aggregateMap()
      const protectedTasks = []
      const now = nowIso()
      const changed = []
      for (const id of ids) {
        const task = taskMap.get(id)
        if (!task) throw new WorkshopError('task-not-found', `找不到任务记录：${id}`)
        if (state.records[id]?.deletedAt) throw new WorkshopError('task-not-found', `任务记录已删除：${id}`)
        const reason = protectedReasonOf(task)
        if (reason) {
          protectedTasks.push({ id, reason })
          continue
        }
        const previous = state.records[id] || {}
        state.records[id] = {
          ...previous,
          archived: true,
          archivedAt: previous.archived === true && previous.archivedAt ? previous.archivedAt : now,
          categoryId: categoryId === undefined ? (previous.categoryId || '') : categoryId,
        }
        changed.push(id)
      }
      if (protectedTasks.length > 0) {
        const first = protectedTasks[0]
        throw new WorkshopError('task-protected', `有 ${protectedTasks.length} 条任务正在运行或等待继续，不能归档记录（${first.id}：${first.reason}）。`, { protected: protectedTasks })
      }
      await writeState(state)
      return { count: changed.length, ids: changed, categories: publicCategories(state) }
    })
  }

  async function unarchive(input = {}) {
    requireStateFile()
    const ids = operationIdsOf(input)
    return stateLock.run('task-center', async () => {
      const state = await readState()
      const changed = []
      for (const id of ids) {
        const record = state.records[id]
        if (!record || record.deletedAt || record.archived !== true) continue
        delete record.archived
        delete record.archivedAt
        delete record.categoryId
        if (!record.deletedAt) delete state.records[id]
        changed.push(id)
      }
      if (changed.length > 0) await writeState(state)
      return { count: changed.length, ids: changed, categories: publicCategories(state) }
    })
  }

  async function remove(input = {}) {
    requireStateFile()
    const ids = operationIdsOf(input)
    return stateLock.run('task-center', async () => {
      const state = await readState()
      const taskMap = await aggregateMap()
      const protectedTasks = []
      const changed = []
      const now = nowIso()
      for (const id of ids) {
        const record = state.records[id]
        if (record?.deletedAt) continue
        const task = taskMap.get(id)
        if (!task && !record) throw new WorkshopError('task-not-found', `找不到任务记录：${id}`)
        if (task) {
          const reason = protectedReasonOf(task)
          if (reason) {
            protectedTasks.push({ id, reason })
            continue
          }
        }
        // Only the task-center overlay is updated; jobs, manuscripts, versions
        // and learning results stay untouched for recovery and inspection.
        state.records[id] = { deletedAt: now }
        changed.push(id)
      }
      if (protectedTasks.length > 0) {
        const first = protectedTasks[0]
        throw new WorkshopError('task-protected', `有 ${protectedTasks.length} 条任务正在运行或等待继续，不能删除记录（${first.id}：${first.reason}）。`, { protected: protectedTasks })
      }
      if (changed.length > 0) await writeState(state)
      return { count: changed.length, ids: changed, categories: publicCategories(state) }
    })
  }

  async function archiveCompleted(input = {}) {
    requireStateFile()
    const workId = typeof input.workId === 'string' && input.workId.trim() ? input.workId.trim() : ''
    const kind = KIND_FILTERS.has(input.kind) && input.kind !== 'all' ? input.kind : 'all'
    return stateLock.run('task-center', async () => {
      const state = await readState()
      const categoryId = categoryIdOf(state, input.categoryId)
      const { tasks } = await aggregate(workId)
      const now = nowIso()
      const changed = []
      for (const task of tasks) {
        const record = state.records[task.id]
        if (record?.deletedAt || record?.archived === true) continue
        if (kind !== 'all' && task.kind !== kind) continue
        if (task.bucket !== 'done') continue
        if (protectedReasonOf(task)) continue
        state.records[task.id] = { archived: true, archivedAt: now, categoryId: categoryId || '' }
        changed.push(task.id)
      }
      if (changed.length > 0) await writeState(state)
      return { count: changed.length, ids: changed, categories: publicCategories(state) }
    })
  }

  async function createCategory(input = {}) {
    requireStateFile()
    const name = cleanCategoryName(input.name)
    return stateLock.run('task-center', async () => {
      const state = await readState()
      if (state.categories.some(category => category.name.toLowerCase() === name.toLowerCase())) {
        throw new WorkshopError('task-category-exists', `归档分类“${name}”已存在。`)
      }
      if (state.categories.length >= MAX_ARCHIVE_CATEGORIES) {
        throw new WorkshopError('invalid-input', `归档分类最多 ${MAX_ARCHIVE_CATEGORIES} 个。`)
      }
      let id = ''
      do { id = `tcat_${randomShortId(4)}` } while (state.categories.some(category => category.id === id))
      const category = { id, name, createdAt: nowIso() }
      state.categories.push(category)
      await writeState(state)
      return { category: { ...category }, categories: publicCategories(state) }
    })
  }

  async function renameCategory(input = {}) {
    requireStateFile()
    const id = typeof input.id === 'string' ? input.id.trim() : ''
    if (!id) throw new WorkshopError('invalid-input', '缺少分类 ID。')
    const name = cleanCategoryName(input.name)
    return stateLock.run('task-center', async () => {
      const state = await readState()
      const category = state.categories.find(item => item.id === id)
      if (!category) throw new WorkshopError('task-category-not-found', `找不到归档分类：${id}`)
      if (state.categories.some(item => item.id !== id && item.name.toLowerCase() === name.toLowerCase())) {
        throw new WorkshopError('task-category-exists', `归档分类“${name}”已存在。`)
      }
      category.name = name
      await writeState(state)
      return { category: { ...category }, categories: publicCategories(state) }
    })
  }

  async function deleteCategory(input = {}) {
    requireStateFile()
    const id = typeof input.id === 'string' ? input.id.trim() : ''
    if (!id) throw new WorkshopError('invalid-input', '缺少分类 ID。')
    return stateLock.run('task-center', async () => {
      const state = await readState()
      const index = state.categories.findIndex(item => item.id === id)
      if (index < 0) throw new WorkshopError('task-category-not-found', `找不到归档分类：${id}`)
      state.categories.splice(index, 1)
      let moved = 0
      for (const record of Object.values(state.records)) {
        if (record?.archived === true && record.categoryId === id) {
          record.categoryId = ''
          moved += 1
        }
      }
      await writeState(state)
      return { id, moved, categories: publicCategories(state) }
    })
  }

  return {
    list,
    archive,
    unarchive,
    remove,
    archiveCompleted,
    createCategory,
    renameCategory,
    deleteCategory,
  }
}
