import { cleanTechniqueIds, countWords } from './util.js'
import { WorkshopError, errorInfo } from './errors.js'
import { briefChapter, contextPreviewResult, controlBatch, jobSummary, syncFinishedReviewMemory } from './tools.js'
import { resolveReviewAction } from './review.js'
import { createEditingService } from './editing.js'
import { comparisonInputFrom, learningQuestionsFor, specialLearningFor } from './learning-input.js'
import {
  asRecord, requiredString, optionalString, chapterMemoryPatch,
  contextPreviewFields, generationFields, practiceFieldsFrom, sampleFiltersFrom,
} from './entry-input.js'
import { normalizeModelOverride } from './models.js'
import { DEFAULT_RETAIN_KINDS } from './retention.js'

function rpcWritingOptions(payload, includeEmptyKnowledge = false) {
  const out = { references: Array.isArray(payload.references) ? payload.references : [] }
  const override = modelOverrideInput(payload)
  if (override) out.modelOverride = override
  const knowledgeIds = cleanTechniqueIds(payload.knowledgeIds, 16)
  if (includeEmptyKnowledge || knowledgeIds.length) out.knowledgeIds = knowledgeIds
  const excludedKnowledgeIds = cleanTechniqueIds(payload.excludedKnowledgeIds || [], 100)
  if (excludedKnowledgeIds.length) out.excludedKnowledgeIds = excludedKnowledgeIds
  const overrideExceptionIds = cleanTechniqueIds(payload.overrideExceptionIds || [], 100)
  if (overrideExceptionIds.length) out.overrideExceptionIds = overrideExceptionIds
  return out
}

function modelOverrideInput(payload) {
  const raw = payload.modelOverride !== undefined ? payload.modelOverride : payload.override
  if (raw === undefined || raw === null || raw === '') return undefined
  const normalized = normalizeModelOverride(raw)
  return normalized || undefined
}

function practiceInputFrom(payload = {}) {
  const out = practiceFieldsFrom(payload)
  const override = modelOverrideInput(payload)
  if (override) out.modelOverride = override
  return out
}

function taskIdsFrom(payload = {}) {
  if (!Array.isArray(payload.ids)) throw new WorkshopError('invalid-input', '缺少任务记录 ID 列表。')
  const ids = []
  const seen = new Set()
  for (const item of payload.ids) {
    if (typeof item !== 'string') continue
    const id = item.trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }
  if (ids.length === 0) throw new WorkshopError('invalid-input', '请先选择任务记录。')
  if (ids.length > 500) throw new WorkshopError('invalid-input', '一次最多操作 500 条任务记录。')
  return ids
}

/**
 * Owner-only Connection RPC used by the right-sidebar panel. Every operation
 * returns {ok:true,value} or {ok:false,error}; long generation returns a job
 * immediately and the panel polls getJob.
 */
export function createRpcHandler({ focus, ready, store, runner, models, analysis, knowledge, blueprint, memory, context, batch, tasks, quality, feedback, review, versioning, notes, retention = null, selectionLookup, impact = null, practice = null, compat }) {
  const editing = createEditingService({ store })
  const reviewMemorySynced = new Set()
  function scheduleReviewMemory(workId, job) {
    if (!memory || !job || job.action !== 'revise' || job.status !== 'done') return null
    const saved = Array.isArray(job.savedVersionIds) ? job.savedVersionIds.filter(Boolean) : []
    const latest = job.latestVersionId || saved[saved.length - 1] || ''
    if (!latest) return null
    const key = `${workId}:${job.jobId}:${latest}`
    if (reviewMemorySynced.has(key)) return null
    reviewMemorySynced.add(key)
    return syncFinishedReviewMemory({ store, memory }, workId, job)
  }
  // Build the work bundle from already-read work metadata and chapter index so
  // callers (openWork / getWork) never re-read the same JSON files twice.
  async function bundleFrom(opened, workId) {
    const jobs = await store.listJobs(workId, 4)
    const activeJobId = runner.activeJobForWork(workId)
    let activeJob = null
    if (activeJobId) {
      try { activeJob = await runner.getJob(workId, activeJobId) } catch {}
    }
    const openedChapters = Array.isArray(opened?.chapters) ? opened.chapters : []
    return {
      work: opened?.work,
      chapters: (store.chapterWordStats && opened?.work ? await store.chapterWordStats(opened.work, openedChapters, { activeChapterId: opened.work.selectedChapterId }) : openedChapters).map(briefChapter),
      volumes: Array.isArray(opened.volumes) ? opened.volumes : [],
      trash: Array.isArray(opened.trash) ? opened.trash : [],
      jobs: jobs.map(job => jobSummary(job, false)),
      ...(activeJobId ? { activeJobId } : {}),
      ...(activeJob ? { activeJob: jobSummary(activeJob, false) } : {}),
    }
  }
  async function bundle(workId) {
    const opened = await store.getWork(workId)
    return bundleFrom(opened, workId)
  }
  async function guardPendingChapters(workId, chapterIds, actionLabel) {
    const ids = new Set((chapterIds || []).filter(id => typeof id === 'string' && id))
    if (ids.size === 0) return
    const activeJobId = runner && typeof runner.activeJobForWork === 'function' ? runner.activeJobForWork(workId) : null
    if (activeJobId && typeof runner.getJob === 'function') {
      try {
        const activeJob = await runner.getJob(workId, activeJobId)
        if (activeJob && ids.has(activeJob.chapterId)) {
          throw new WorkshopError('work-busy', `章节 ${activeJob.chapterId} 正在生成中，不能对其执行“${actionLabel}”；请先停止生成或等待完成。`)
        }
      } catch (error) {
        if (error instanceof WorkshopError) throw error
      }
    }
    if (batch && typeof batch.listBatches === 'function') {
      let list = []
      try { list = await batch.listBatches(workId, 30) } catch {}
      for (const item of Array.isArray(list) ? list : []) {
        if (!item || item.status === 'accepted' || item.status === 'cancelled') continue
        const hit = (item.range || []).find(id => ids.has(id))
        if (hit) {
          throw new WorkshopError('work-busy', `章节 ${hit} 属于尚未验收的批次（${item.batchId} · ${item.status}），不能对其执行“${actionLabel}”；请先暂停、结束或验收该批次。`)
        }
      }
    }
  }

  async function guardWorkTrash(workId, options = {}) {
    const action = typeof options.actionLabel === 'string' && options.actionLabel.trim() ? options.actionLabel.trim() : '移入回收站'
    const activeJobId = runner && typeof runner.activeJobForWork === 'function' ? runner.activeJobForWork(workId) : null
    if (activeJobId) {
      throw new WorkshopError('work-busy', `这部作品正在生成中，不能${action}；请先停止生成或等待完成。`)
    }
    if (batch && typeof batch.listBatches === 'function') {
      let list = []
      try { list = await batch.listBatches(workId, 100) } catch {}
      const live = (Array.isArray(list) ? list : []).find(item => item && !['accepted', 'cancelled'].includes(item.status))
      if (live) {
        throw new WorkshopError('work-busy', `这部作品还有未验收或未结束的连写批次（${live.batchId || live.status} · ${live.status}），请先结束或验收后再${action}。`)
      }
    }
    if (review && typeof review.listJobs === 'function') {
      let jobs = []
      try { jobs = await review.listJobs(workId) } catch {}
      const running = (Array.isArray(jobs) ? jobs : []).find(job => job && ['queued', 'running'].includes(job.status))
      if (running) {
        throw new WorkshopError('work-busy', `这部作品还有进行中的审稿任务，请先停止或等待完成，再${action}。`)
      }
    }
    if (analysis && typeof analysis.listJobs === 'function') {
      let jobs = []
      try { jobs = await analysis.listJobs(workId, 5) } catch {}
      const running = (Array.isArray(jobs) ? jobs : []).find(job => job && ['queued', 'running'].includes(job.status))
      if (running) {
        throw new WorkshopError('work-busy', `这部作品正在拆书或汇总，请先停止或等待完成，再${action}。`)
      }
    }
  }

  function retentionKindsFrom(payload = {}) {
    for (const key of ['retainKinds', 'selectedKinds', 'kinds', 'outcomes', 'retainedKinds']) {
      if (payload[key] === undefined || payload[key] === null) continue
      if (!Array.isArray(payload[key])) throw new WorkshopError('invalid-input', `${key} 必须是成果类别数组。`)
      return payload[key]
    }
    return undefined
  }

  async function retainLegacyBeforePurge(workId, opened) {
    if (!retention || typeof retention.retainWork !== 'function') return null
    if (opened?.work?.trashRetention) return null
    return retention.retainWork(workId, { kinds: [...DEFAULT_RETAIN_KINDS], strict: true })
  }

  async function removeWorkKnowledge(workId) {
    if (!knowledge || typeof knowledge.removeWorkItems !== 'function') return null
    try {
      return await knowledge.removeWorkItems(workId)
    } catch (error) {
      return { workId, removed: 0, removedIds: [], error: error instanceof Error ? error.message : String(error) }
    }
  }

  async function purgeWorkData(workId, options = {}) {
    const opened = await store.getWork(workId)
    if (!opened.work?.trashedAt) throw new WorkshopError('work-not-trashed', '只有回收站中的作品才能永久删除。')
    await guardWorkTrash(workId, { actionLabel: options.actionLabel || '永久删除' })
    const legacyRetention = await retainLegacyBeforePurge(workId, opened)
    const result = await store.purgeWork(workId)
    const knowledgeRemoval = await removeWorkKnowledge(workId)
    return {
      ...result,
      ...(legacyRetention ? { retention: legacyRetention } : {}),
      ...(knowledgeRemoval ? { knowledgeRemoval } : {}),
    }
  }

  function parseTrashSelection(payload = {}) {
    const workIds = []
    const entries = []
    const addWork = value => {
      const id = typeof value === 'string' ? value.trim() : ''
      if (id && !workIds.includes(id)) workIds.push(id)
    }
    const addEntry = (workId, trashId) => {
      const wid = typeof workId === 'string' ? workId.trim() : ''
      const tid = typeof trashId === 'string' ? trashId.trim() : ''
      if (!wid || !tid) return
      if (!entries.some(entry => entry.workId === wid && entry.trashId === tid)) entries.push({ workId: wid, trashId: tid })
    }
    if (Array.isArray(payload.workIds)) payload.workIds.forEach(addWork)
    if (Array.isArray(payload.works)) {
      for (const item of payload.works) {
        if (typeof item === 'string') addWork(item)
        else if (item && typeof item === 'object') addWork(item.workId || item.id)
      }
    }
    if (Array.isArray(payload.entries)) {
      for (const item of payload.entries) {
        if (typeof item === 'string') {
          const raw = item.startsWith('entry:') ? item.slice(6) : item
          const split = raw.indexOf(':')
          if (split > 0) addEntry(raw.slice(0, split), raw.slice(split + 1))
        } else if (item && typeof item === 'object') {
          addEntry(item.workId, item.trashId || item.id)
        }
      }
    }
    if (Array.isArray(payload.items)) {
      for (const item of payload.items) {
        if (typeof item === 'string') {
          if (item.startsWith('work:')) addWork(item.slice(5))
          else if (item.startsWith('entry:')) {
            const raw = item.slice(6)
            const first = raw.indexOf(':')
            if (first > 0) addEntry(raw.slice(0, first), raw.slice(first + 1))
          } else {
            const split = item.indexOf(':')
            if (split > 0 && item.startsWith('w_')) addEntry(item.slice(0, split), item.slice(split + 1))
          }
        } else if (item && typeof item === 'object') {
          const type = String(item.type || item.category || item.kind || '').trim()
          if (type === 'work' || (!item.trashId && item.workId)) addWork(item.workId || item.id)
          else addEntry(item.workId, item.trashId || item.id)
        }
      }
    }
    if (workIds.length === 0 && entries.length === 0) {
      throw new WorkshopError('invalid-input', '请先选择要永久删除的回收站项目。')
    }
    return { workIds, entries }
  }

  async function batchDeleteTrashData(selection) {
    const workIdSet = new Set(selection.workIds)
    for (const workId of selection.workIds) {
      const opened = await store.getWork(workId)
      if (!opened.work?.trashedAt) throw new WorkshopError('work-not-trashed', '只有回收站中的作品才能永久删除。')
      await guardWorkTrash(workId, { actionLabel: '永久删除' })
    }
    const entriesByWork = new Map()
    for (const entry of selection.entries) {
      if (workIdSet.has(entry.workId)) continue
      const opened = await store.getWork(entry.workId)
      if (!(opened.trash || []).some(item => item.trashId === entry.trashId)) {
        throw new WorkshopError('trash-not-found', `找不到回收站条目：${entry.trashId}`)
      }
      if (!entriesByWork.has(entry.workId)) entriesByWork.set(entry.workId, [])
      entriesByWork.get(entry.workId).push(entry.trashId)
    }
    const removedWorks = []
    const removedEntries = []
    const warnings = []
    for (const workId of selection.workIds) {
      const result = await purgeWorkData(workId)
      removedWorks.push(result)
      if (result.knowledgeRemoval?.error) warnings.push({ workId, message: result.knowledgeRemoval.error })
    }
    for (const [workId, trashIds] of entriesByWork.entries()) {
      const result = await store.purgeTrashEntries(workId, trashIds)
      removedEntries.push(...(result.removed || []))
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

  async function emptyTrashData() {
    const overview = await store.getTrashOverview()
    const legacyRetentions = new Map()
    for (const work of overview.trashedWorks) {
      await guardWorkTrash(work.id, { actionLabel: '清空回收站' })
      const opened = await store.getWork(work.id)
      const legacy = await retainLegacyBeforePurge(work.id, opened)
      if (legacy) legacyRetentions.set(work.id, legacy)
    }
    const removedWorks = []
    const removedEntries = []
    const warnings = []
    const purgedWorkIds = new Set()
    for (const work of overview.trashedWorks) {
      const result = await store.purgeWork(work.id)
      purgedWorkIds.add(work.id)
      const legacy = legacyRetentions.get(work.id)
      const knowledgeRemoval = await removeWorkKnowledge(work.id)
      removedWorks.push({
        ...result,
        entryCount: Number(work.chapterTrashCount) || 0,
        ...(legacy ? { retention: legacy } : {}),
        ...(knowledgeRemoval ? { knowledgeRemoval } : {}),
      })
      if (knowledgeRemoval?.error) warnings.push({ workId: work.id, message: knowledgeRemoval.error })
    }
    for (const group of overview.entryGroups) {
      if (purgedWorkIds.has(group.workId)) continue
      const result = await store.purgeAllTrashEntries(group.workId)
      removedEntries.push(...(result.removed || []))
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

  return async function handler(endpoint, rawPayload, signal, peer) {
    if (peer === undefined || peer.principal === undefined || peer.principal.kind !== 'owner') {
      return { ok: false, error: { code: 'novel-workshop/forbidden', message: 'Only the workspace owner can use Novel Workshop.', details: {} } }
    }
    if (signal?.aborted) {
      return { ok: false, error: { code: 'novel-workshop/cancelled', message: '请求已取消。', details: {} } }
    }
    const payload = asRecord(rawPayload)
    if (endpoint === 'getCompat') {
      return { ok: true, value: typeof compat === 'function' ? compat() : { ok: true, issues: [] } }
    }
    try {
      await ready()
      switch (endpoint) {
        case 'reportFocus':
          focus?.report(payload)
          return { ok: true, value: true }
        case 'retrySelectionMemory': {
          const row = await memory.enqueueSelection(requiredString(payload, 'workId'), requiredString(payload, 'chapterId'), requiredString(payload, 'expected'))
          if (row.status === 'stale') throw new WorkshopError('selection-conflict', '底稿已变化，请核对当前版本')
          return { ok: true, value: row }
        }
        case 'listTasks': {
          if (!tasks) throw new WorkshopError('not-ready', '任务汇总服务未加载。')
          return {
            ok: true,
            value: await tasks.list({
              workId: optionalString(payload, 'workId') || undefined,
              status: typeof payload.status === 'string' ? payload.status : undefined,
              kind: typeof payload.kind === 'string' ? payload.kind : undefined,
              archived: typeof payload.archived === 'string' ? payload.archived : undefined,
              category: typeof payload.category === 'string' ? payload.category : undefined,
              offset: Number.isFinite(payload.offset) ? payload.offset : undefined,
              limit: Number.isFinite(payload.limit) ? payload.limit : undefined,
            }),
          }
        }
        case 'archiveTasks': {
          if (!tasks) throw new WorkshopError('not-ready', '任务汇总服务未加载。')
          return {
            ok: true,
            value: await tasks.archive({
              ids: taskIdsFrom(payload),
              ...(payload.categoryId !== undefined ? { categoryId: optionalString(payload, 'categoryId') } : {}),
            }),
          }
        }
        case 'unarchiveTasks': {
          if (!tasks) throw new WorkshopError('not-ready', '任务汇总服务未加载。')
          return { ok: true, value: await tasks.unarchive({ ids: taskIdsFrom(payload) }) }
        }
        case 'deleteTasks': {
          if (!tasks) throw new WorkshopError('not-ready', '任务汇总服务未加载。')
          return { ok: true, value: await tasks.remove({ ids: taskIdsFrom(payload) }) }
        }
        case 'archiveCompletedTasks': {
          if (!tasks) throw new WorkshopError('not-ready', '任务汇总服务未加载。')
          return {
            ok: true,
            value: await tasks.archiveCompleted({
              workId: optionalString(payload, 'workId') || undefined,
              kind: typeof payload.kind === 'string' ? payload.kind : undefined,
              ...(payload.categoryId !== undefined ? { categoryId: optionalString(payload, 'categoryId') } : {}),
            }),
          }
        }
        case 'createTaskCategory': {
          if (!tasks) throw new WorkshopError('not-ready', '任务汇总服务未加载。')
          return { ok: true, value: await tasks.createCategory({ name: requiredString(payload, 'name', '分类名称') }) }
        }
        case 'renameTaskCategory': {
          if (!tasks) throw new WorkshopError('not-ready', '任务汇总服务未加载。')
          return {
            ok: true,
            value: await tasks.renameCategory({
              id: requiredString(payload, 'id', '分类 ID'),
              name: requiredString(payload, 'name', '分类名称'),
            }),
          }
        }
        case 'deleteTaskCategory': {
          if (!tasks) throw new WorkshopError('not-ready', '任务汇总服务未加载。')
          return { ok: true, value: await tasks.deleteCategory({ id: requiredString(payload, 'id', '分类 ID') }) }
        }
        case 'listWorks':
          return { ok: true, value: { works: await store.listWorks() } }
        case 'setWorkGroup': {
          const workId = requiredString(payload, 'workId', 'workId')
          const result = await store.setWorkGroup(workId, optionalString(payload, 'group'))
          return { ok: true, value: { workId, group: result.group, work: result.work } }
        }
        case 'saveWorkCover': {
          const workId = requiredString(payload, 'workId', 'workId')
          const result = await store.saveWorkCover(workId, {
            mime: optionalString(payload, 'mime'),
            contentBase64: optionalString(payload, 'contentBase64'),
          })
          return { ok: true, value: { workId, cover: result.cover } }
        }
        case 'removeWorkCover': {
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: { workId, ...(await store.removeWorkCover(workId)) } }
        }
        case 'getWorkCover': {
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: { cover: await store.getWorkCover(workId) } }
        }
        case 'getWorkTrashPreview':
        case 'previewWorkTrash':
        case 'previewTrashWork':
        case 'getTrashWorkPreview':
        case 'getWorkTrashOptions':
        case 'getWorkOutcomeCounts': {
          const workId = requiredString(payload, 'workId', 'workId')
          if (retention && typeof retention.previewWork === 'function') {
            return { ok: true, value: await retention.previewWork(workId) }
          }
          const opened = await store.getWork(workId)
          const counts = {}
          return {
            ok: true,
            value: {
              workId,
              workTitle: opened.work.title || '',
              counts,
              kinds: [],
              defaultKinds: [...DEFAULT_RETAIN_KINDS],
              total: 0,
              warnings: [],
            },
          }
        }
        case 'trashWork': {
          const workId = requiredString(payload, 'workId', 'workId')
          await guardWorkTrash(workId)
          const requestedKinds = retentionKindsFrom(payload)
          if (!retention || typeof retention.retainWork !== 'function') {
            if (Array.isArray(requestedKinds) && requestedKinds.length > 0) {
              throw new WorkshopError('not-ready', '成果保留服务未加载。')
            }
            const result = await store.trashWork(workId)
            return { ok: true, value: { workId, trashedAt: result.trashedAt, work: result.work } }
          }
          const openedBeforeTrash = await store.getWork(workId)
          if (openedBeforeTrash.work?.trashedAt) {
            throw new WorkshopError('work-already-trashed', '这部作品已经在回收站中。')
          }
          const selectedKinds = Array.isArray(requestedKinds) ? requestedKinds : [...DEFAULT_RETAIN_KINDS]
          const retained = await retention.retainWork(workId, { kinds: selectedKinds, strict: true })
          const retentionMeta = {
            retainedAt: new Date().toISOString(),
            selectedKinds: [...selectedKinds],
            byKind: retained.byKind || {},
            total: Number(retained.total) || 0,
            ids: Array.isArray(retained.ids) ? retained.ids : [],
          }
          const result = await store.trashWork(workId, { trashRetention: retentionMeta })
          return {
            ok: true,
            value: {
              workId,
              trashedAt: result.trashedAt,
              work: result.work,
              retained,
              retention: retentionMeta,
              trashRetention: result.trashRetention || retentionMeta,
            },
          }
        }
        case 'restoreWork': {
          const workId = requiredString(payload, 'workId', 'workId')
          const result = await store.restoreWork(workId)
          return { ok: true, value: { workId, work: result.work } }
        }
        case 'getTrashOverview':
          return { ok: true, value: await store.getTrashOverview() }
        case 'permanentlyDeleteWork':
        case 'deleteWorkPermanently':
        case 'purgeWork':
        case 'purgeTrashWork':
        case 'removeWorkPermanently': {
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: await purgeWorkData(workId) }
        }
        case 'permanentlyDeleteTrashEntry':
        case 'deleteTrashEntryPermanently':
        case 'purgeTrashEntry':
        case 'deleteTrashEntry':
        case 'permanentlyDeleteEntry': {
          const workId = requiredString(payload, 'workId', 'workId')
          const trashId = requiredString(payload, 'trashId', 'trashId')
          return { ok: true, value: await store.purgeTrashEntry(workId, trashId) }
        }
        case 'batchDeleteTrash':
        case 'permanentlyDeleteTrash':
        case 'deleteTrashBatch':
        case 'batchPermanentlyDeleteTrash': {
          const selection = parseTrashSelection(payload)
          return { ok: true, value: await batchDeleteTrashData(selection) }
        }
        case 'emptyTrash':
        case 'clearTrash':
        case 'purgeTrash':
        case 'emptyRecycleBin': {
          return { ok: true, value: await emptyTrashData() }
        }
        case 'retainWorkOutcomes': {
          if (!retention) throw new WorkshopError('not-ready', '成果保留服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const kinds = retentionKindsFrom(payload)
          const options = {}
          if (kinds !== undefined) options.kinds = kinds
          if (payload.strict === true) options.strict = true
          return { ok: true, value: await retention.retainWork(workId, options) }
        }
        case 'listRetainedOutcomes': {
          if (!retention) throw new WorkshopError('not-ready', '成果保留服务未加载。')
          return {
            ok: true,
            value: await retention.list({
              query: optionalString(payload, 'query'),
              kind: optionalString(payload, 'kind'),
              subtype: optionalString(payload, 'subtype'),
              workId: optionalString(payload, 'workId'),
              sourceWorkId: optionalString(payload, 'sourceWorkId'),
              status: optionalString(payload, 'status'),
              tag: optionalString(payload, 'tag'),
              materialType: optionalString(payload, 'materialType'),
              includeContent: payload.includeContent === true,
            }),
          }
        }
        case 'getRetainedOutcome': {
          if (!retention) throw new WorkshopError('not-ready', '成果保留服务未加载。')
          return { ok: true, value: await retention.get(requiredString(payload, 'id', 'id')) }
        }
        case 'saveRetainedOutcome': {
          if (!retention) throw new WorkshopError('not-ready', '成果保留服务未加载。')
          return { ok: true, value: await retention.save(payload) }
        }
        case 'reassociateRetainedOutcome': {
          if (!retention) throw new WorkshopError('not-ready', '成果保留服务未加载。')
          return {
            ok: true,
            value: await retention.reassociate(requiredString(payload, 'id', 'id'), {
              workId: requiredString(payload, 'workId', 'workId'),
              chapterId: optionalString(payload, 'chapterId'),
            }),
          }
        }
        case 'dedupeRetainedOutcomes': {
          if (!retention) throw new WorkshopError('not-ready', '成果保留服务未加载。')
          return {
            ok: true,
            value: await retention.dedupe({
              kind: optionalString(payload, 'kind'),
              subtype: optionalString(payload, 'subtype'),
              workId: optionalString(payload, 'workId'),
              sourceWorkId: optionalString(payload, 'sourceWorkId'),
            }),
          }
        }
        case 'findDuplicateRetainedOutcomes': {
          if (!retention) throw new WorkshopError('not-ready', '成果保留服务未加载。')
          return {
            ok: true,
            value: await retention.findDuplicates({
              kind: optionalString(payload, 'kind'),
              subtype: optionalString(payload, 'subtype'),
              workId: optionalString(payload, 'workId'),
              sourceWorkId: optionalString(payload, 'sourceWorkId'),
            }),
          }
        }
        case 'removeRetainedOutcome': {
          if (!retention) throw new WorkshopError('not-ready', '成果保留服务未加载。')
          return { ok: true, value: await retention.remove(requiredString(payload, 'id', 'id')) }
        }
        case 'getApprenticeShelf': {
          const works = await store.listWorks()
          const items = []
          for (const work of works) {
            let analysisStatus
            try {
              const progress = await analysis.getProgress(work.id)
              analysisStatus = {
                totalChapters: progress.totalChapters,
                analyzedChapters: progress.analyzedChapters,
                unanalyzedChapters: progress.unanalyzedChapters,
                complete: progress.complete,
                counts: progress.counts,
                honestNote: progress.honestNote,
                summary: progress.summary,
                activeJob: progress.activeJob
                  ? {
                    jobId: progress.activeJob.jobId, status: progress.activeJob.status,
                    currentChapterId: progress.activeJob.currentChapterId ?? null,
                    completedChapters: progress.activeJob.completedChapters ?? null,
                    failedChapters: progress.activeJob.failedChapters ?? null,
                  }
                  : null,
                lastJob: progress.lastJob
                  ? {
                    jobId: progress.lastJob.jobId, status: progress.lastJob.status,
                    error: progress.lastJob.error || null,
                    completedChapters: progress.lastJob.completedChapters ?? null,
                    failedChapters: progress.lastJob.failedChapters ?? null,
                    updatedAt: progress.lastJob.updatedAt || null,
                  }
                  : null,
              }
            } catch (error) {
              analysisStatus = { error: errorInfo(error).message || '读取分析进度失败。' }
            }
            items.push({ ...work, analysis: analysisStatus })
          }
          return { ok: true, value: { works: items } }
        }
        case 'getWork': {
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: await bundle(workId) }
        }
        case 'getWorkRevision': {
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: await store.getWorkRevision(workId) }
        }
        case 'openWork': {
          const workId = requiredString(payload, 'workId', 'workId')
          const chapterId = typeof payload.chapterId === 'string' && payload.chapterId.trim() ? payload.chapterId.trim() : undefined
          const opened = await store.openWork(workId, chapterId)
          const bundleValue = await bundleFrom(opened, workId)
          if (payload.includeText !== true) return { ok: true, value: bundleValue }
          // Ordinary chapter switching reads work.json / chapters.json once:
          // the same opened snapshot that saved the selection also yields the
          // chapter text, returned alongside the bundle as a superset of the
          // getChapter value (chapter, version, versionId, source, text).
          const versionId = typeof payload.versionId === 'string' && payload.versionId ? payload.versionId : undefined
          const readChapterId = chapterId || opened?.work?.selectedChapterId || opened?.chapters?.[0]?.id
          if (!readChapterId) throw new WorkshopError('chapter-not-found', '这部作品还没有章节。')
          // Read chapter metadata freshly rather than reusing the pre-lock
          // snapshot: a concurrent saveVersion may have selected a new version
          // between store.openWork() and this read. Passing the stale snapshot
          // could return an older/empty selected text while the disk already
          // has the continuation result.
          const read = await store.readChapterText(workId, readChapterId, versionId ? { versionId } : {})
          return {
            ok: true,
            value: {
              ...bundleValue,
              chapter: briefChapter(read.chapter),
              version: read.version ? { ...read.version, wordCount: countWords(read.text) } : null,
              versionId: read.versionId || null,
              source: read.source,
              text: read.text,
            },
          }
        }
        case 'createWork': {
          const result = await store.createWork({
            title: payload.title,
            author: optionalString(payload, 'author'),
            storyRequirements: optionalString(payload, 'storyRequirements'),
            notes: optionalString(payload, 'notes'),
            synopsis: optionalString(payload, 'synopsis'),
            firstChapterTitle: optionalString(payload, 'firstChapterTitle'),
            goal: optionalString(payload, 'goal'),
          })
          return { ok: true, value: await bundle(result.work.id) }
        }
        case 'importWork': {
          const result = await store.importWork({
            title: payload.title,
            author: optionalString(payload, 'author'),
            path: typeof payload.path === 'string' ? payload.path : '',
            text: typeof payload.text === 'string' ? payload.text : undefined,
            contentBase64: typeof payload.contentBase64 === 'string' ? payload.contentBase64 : undefined,
            fileName: optionalString(payload, 'fileName'),
            markedText: typeof payload.markedText === 'string' ? payload.markedText : undefined,
            purpose: optionalString(payload, 'purpose'),
            ...(['txt', 'md', 'docx', 'epub'].includes(payload.format) ? { format: payload.format } : {}),
            ...(typeof payload.encoding === 'string' && payload.encoding.trim() ? { encoding: payload.encoding.trim() } : {}),
            ...(payload.detectMaterials === false ? { detectMaterials: false } : {}),
            storyRequirements: optionalString(payload, 'storyRequirements'),
            notes: optionalString(payload, 'notes'),
            synopsis: optionalString(payload, 'synopsis'),
          })
          return { ok: true, value: { ...(await bundle(result.work.id)), warnings: result.warnings } }
        }
        case 'previewImport':
          return {
            ok: true,
            value: await store.previewImport({
              path: typeof payload.path === 'string' ? payload.path : '',
              text: typeof payload.text === 'string' ? payload.text : undefined,
              contentBase64: typeof payload.contentBase64 === 'string' ? payload.contentBase64 : undefined,
              fileName: optionalString(payload, 'fileName'),
              markedText: typeof payload.markedText === 'string' ? payload.markedText : undefined,
              ...(['txt', 'md', 'docx', 'epub'].includes(payload.format) ? { format: payload.format } : {}),
              ...(typeof payload.encoding === 'string' && payload.encoding.trim() ? { encoding: payload.encoding.trim() } : {}),
              ...(payload.detectMaterials === false ? { detectMaterials: false } : {}),
            }),
          }
        case 'previewImports':
          return { ok: true, value: await store.previewImports({ files: Array.isArray(payload.files) ? payload.files : [] }) }
        case 'importWorks':
          return { ok: true, value: await store.importWorks({ files: Array.isArray(payload.files) ? payload.files : [] }) }
        case 'updateWork': {
          const workId = requiredString(payload, 'workId', 'workId')
          const patch = {}
          for (const key of ['title', 'author', 'synopsis', 'storyRequirements', 'notes']) {
            if (Object.prototype.hasOwnProperty.call(payload, key)) patch[key] = optionalString(payload, key)
          }
          await store.updateWork(workId, patch)
          return { ok: true, value: await bundle(workId) }
        }
        case 'addChapter': {
          const workId = requiredString(payload, 'workId', 'workId')
          await store.addChapter(workId, {
            title: optionalString(payload, 'title'),
            goal: optionalString(payload, 'goal'),
            volumeId: payload.volumeId === null || payload.volumeId === '' ? null
              : (typeof payload.volumeId === 'string' ? payload.volumeId : undefined),
            ...(optionalString(payload, 'beforeChapterId') ? { beforeChapterId: optionalString(payload, 'beforeChapterId') } : {}),
            ...(optionalString(payload, 'afterChapterId') ? { afterChapterId: optionalString(payload, 'afterChapterId') } : {}),
          })
          return { ok: true, value: await bundle(workId) }
        }
        case 'addVolume': {
          const workId = requiredString(payload, 'workId', 'workId')
          const result = await store.addVolume(workId, { title: optionalString(payload, 'title') })
          return { ok: true, value: { ...(await bundle(workId)), addedVolume: result.volume } }
        }
        case 'updateVolume': {
          const workId = requiredString(payload, 'workId', 'workId')
          const volumeId = requiredString(payload, 'volumeId', 'volumeId')
          const patch = {}
          if (Object.prototype.hasOwnProperty.call(payload, 'title')) patch.title = optionalString(payload, 'title')
          if (Object.prototype.hasOwnProperty.call(payload, 'outlineId')) {
            if (payload.outlineId === null || payload.outlineId === '') patch.outlineId = null
            else if (typeof payload.outlineId === 'string') patch.outlineId = payload.outlineId
            else throw new WorkshopError('invalid-input', 'outlineId 必须是字符串或空。')
          }
          await store.updateVolume(workId, volumeId, patch)
          return { ok: true, value: await bundle(workId) }
        }
        case 'renameChapter': {
          const workId = requiredString(payload, 'workId', 'workId')
          const chapterId = requiredString(payload, 'chapterId', 'chapterId')
          await store.renameChapter(workId, chapterId, optionalString(payload, 'title'))
          return { ok: true, value: await bundle(workId) }
        }
        case 'moveChapter': {
          const workId = requiredString(payload, 'workId', 'workId')
          const chapterId = requiredString(payload, 'chapterId', 'chapterId')
          const target = {}
          if (Object.prototype.hasOwnProperty.call(payload, 'volumeId')) {
            if (payload.volumeId === null || payload.volumeId === '') target.volumeId = null
            else if (typeof payload.volumeId === 'string') target.volumeId = payload.volumeId
            else throw new WorkshopError('invalid-input', 'volumeId 必须是字符串或空。')
          }
          if (optionalString(payload, 'beforeChapterId')) target.beforeChapterId = optionalString(payload, 'beforeChapterId')
          if (optionalString(payload, 'afterChapterId')) target.afterChapterId = optionalString(payload, 'afterChapterId')
          const anchorId = target.beforeChapterId || target.afterChapterId || ''
          await guardPendingChapters(workId, [chapterId, anchorId], '移动章节')
          await store.moveChapter(workId, chapterId, target)
          return { ok: true, value: await bundle(workId) }
        }
        case 'moveVolume': {
          const workId = requiredString(payload, 'workId', 'workId')
          const volumeId = requiredString(payload, 'volumeId', 'volumeId')
          const opened = await store.getWork(workId)
          const affected = opened.chapters.filter(chapter => (chapter.volumeId || chapter.volume?.id) === volumeId).map(chapter => chapter.id)
          await guardPendingChapters(workId, affected, '移动卷')
          const target = {}
          if (payload.beforeVolumeId !== undefined) target.beforeVolumeId = requiredString(payload, 'beforeVolumeId', 'beforeVolumeId')
          if (payload.afterVolumeId !== undefined) target.afterVolumeId = requiredString(payload, 'afterVolumeId', 'afterVolumeId')
          if (payload.direction === 'up' || payload.direction === 'down') target.direction = payload.direction
          await store.moveVolume(workId, volumeId, target)
          return { ok: true, value: await bundle(workId) }
        }
        case 'trashChapter': {
          const workId = requiredString(payload, 'workId', 'workId')
          const chapterId = requiredString(payload, 'chapterId', 'chapterId')
          await guardPendingChapters(workId, [chapterId], '移入回收站')
          const result = await store.trashChapter(workId, chapterId)
          return { ok: true, value: { ...(await bundle(workId)), trashed: result.trashed } }
        }
        case 'trashVolume': {
          const workId = requiredString(payload, 'workId', 'workId')
          const volumeId = requiredString(payload, 'volumeId', 'volumeId')
          const chapterAction = payload.chapterAction === 'keep' ? 'keep' : 'trash'
          const opened = await store.getWork(workId)
          const affected = opened.chapters.filter(chapter => (chapter.volumeId || chapter.volume?.id) === volumeId).map(chapter => chapter.id)
          await guardPendingChapters(workId, affected, chapterAction === 'keep' ? '删除卷并保留章节' : '整卷移入回收站')
          const result = await store.trashVolume(workId, volumeId, { chapterAction })
          return { ok: true, value: { ...(await bundle(workId)), trashed: result.trashed } }
        }
        case 'restoreTrash': {
          const workId = requiredString(payload, 'workId', 'workId')
          const trashId = requiredString(payload, 'trashId', 'trashId')
          const result = await store.restoreTrash(workId, trashId)
          return { ok: true, value: { ...(await bundle(workId)), restored: result.restored } }
        }
        case 'searchChapters': {
          const workId = requiredString(payload, 'workId', 'workId')
          const query = optionalString(payload, 'query')
          return { ok: true, value: await store.searchChapters(workId, query, { limit: Number.isFinite(payload.limit) ? payload.limit : undefined }) }
        }
        case 'previewWorkReplace': {
          const workId = requiredString(payload, 'workId', 'workId')
          if (typeof payload.query !== 'string') throw new WorkshopError('invalid-input', '查找内容 query 必须是字符串。')
          if (payload.replacement !== undefined && typeof payload.replacement !== 'string') throw new WorkshopError('invalid-input', '替换内容 replacement 必须是字符串。')
          return {
            ok: true,
            value: await editing.previewReplace(workId, {
              query: payload.query,
              replacement: payload.replacement,
              caseSensitive: payload.caseSensitive !== false,
            }),
          }
        }
        case 'applyWorkReplace': {
          const workId = requiredString(payload, 'workId', 'workId')
          if (typeof payload.query !== 'string') throw new WorkshopError('invalid-input', '查找内容 query 必须是字符串。')
          if (payload.replacement !== undefined && typeof payload.replacement !== 'string') throw new WorkshopError('invalid-input', '替换内容 replacement 必须是字符串。')
          return {
            ok: true,
            value: await editing.applyReplace(workId, {
              query: payload.query,
              replacement: payload.replacement,
              caseSensitive: payload.caseSensitive !== false,
              expected: payload.expected,
            }),
          }
        }
        case 'saveGoal': {
          const workId = requiredString(payload, 'workId', 'workId')
          const opened = await store.getWork(workId)
          const chapterId = typeof payload.chapterId === 'string' && payload.chapterId.trim()
            ? payload.chapterId.trim()
            : opened.work.selectedChapterId
          const result = await store.saveChapterGoal(workId, chapterId, optionalString(payload, 'goal'))
          return { ok: true, value: { chapter: briefChapter(result.chapter), work: result.work } }
        }
        case 'saveSceneHint': {
          if (!blueprint || typeof blueprint.saveSceneHint !== 'function') throw new WorkshopError('not-ready', '创作蓝图服务尚未提供情境提示保存。')
          const workId = requiredString(payload, 'workId', 'workId')
          const chapterId = requiredString(payload, 'chapterId', 'chapterId')
          const input = {}
          for (const key of ['action', 'resistance', 'consequence']) {
            if (Object.prototype.hasOwnProperty.call(payload, key)) input[key] = optionalString(payload, key)
          }
          return { ok: true, value: await blueprint.saveSceneHint(workId, chapterId, input) }
        }
        case 'getChapter': {
          const workId = requiredString(payload, 'workId', 'workId')
          const chapterId = requiredString(payload, 'chapterId', 'chapterId')
          const versionId = typeof payload.versionId === 'string' && payload.versionId ? payload.versionId : undefined
          const read = await store.readChapterText(workId, chapterId, versionId ? { versionId } : {})
          return {
            ok: true,
            value: {
              chapter: briefChapter(read.chapter),
              version: read.version ? { ...read.version, wordCount: countWords(read.text) } : null,
              versionId: read.versionId || null,
              source: read.source,
              text: read.text,
            },
          }
        }
        case 'saveVersion': {
          const workId = requiredString(payload, 'workId', 'workId')
          const chapterId = requiredString(payload, 'chapterId', 'chapterId')
          if (typeof payload.text !== 'string') throw new WorkshopError('invalid-input', '正文 text 必须是字符串。')
          let beforeRead = null
          try { beforeRead = await store.readChapterText(workId, chapterId) } catch {}
          const saved = await store.saveVersion(workId, chapterId, payload.text, {
            kind: 'manual',
            source: 'right-panel-edit',
            complete: true,
            ...(optionalString(payload, 'note') ? { note: optionalString(payload, 'note') } : {}),
          })
          let editFeedback = null
          if (feedback && beforeRead && String(beforeRead.text || '').trim() && String(beforeRead.text || '') !== String(payload.text || '')) {
            try {
              const meta = payload.feedback && typeof payload.feedback === 'object' ? payload.feedback : {}
              editFeedback = await feedback.recordManualEdit(workId, chapterId, beforeRead, { ...saved, text: payload.text }, {
                comment: typeof meta.comment === 'string' ? meta.comment : '',
                classification: meta.classification,
                labels: Array.isArray(meta.labels) ? meta.labels : undefined,
                rating: meta.rating,
              })
            } catch (error) { editFeedback = null }
          }
          let memorySync = null
          if (memory) {
            try { memorySync = await memory.syncAfterSelection(workId, chapterId) }
            catch (error) { memorySync = { status: 'failed', error: errorInfo(error) } }
          }
          return {
            ok: true,
            value: { version: saved.version, chapter: briefChapter(saved.chapter), work: saved.work, ...(memorySync ? { memorySync } : {}), ...(editFeedback ? { feedback: { id: editFeedback.id, evidence: editFeedback.evidence?.length || 0 } } : {}) },
          }
        }
        case 'selectVersion': {
          const workId = requiredString(payload, 'workId', 'workId')
          const chapterId = requiredString(payload, 'chapterId', 'chapterId')
          const versionId = payload.versionId === null || payload.versionId === undefined || payload.versionId === ''
            ? null
            : String(payload.versionId)
          const saved = await store.selectVersion(workId, chapterId, versionId, payload.expected)
          let memorySync = null
          if (memory) {
            try { memorySync = memory.enqueueSelection
              ? await memory.enqueueSelection(workId, chapterId, versionId ? 'version:' + versionId : saved.chapter.original ? 'original' : 'empty')
              : await memory.syncAfterSelection(workId, chapterId) }
            catch (error) { memorySync = { status: 'failed', error: errorInfo(error) } }
          }
          const read = await store.readChapterText(workId, chapterId, versionId ? { versionId } : {})
          return {
            ok: true,
            value: {
              chapter: briefChapter(read.chapter),
              source: read.source,
              versionId: read.versionId || null,
              text: read.text,
              ...(memorySync ? { memorySync } : {}),
            },
          }
        }
        case 'getManualSplitDraft': {
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: await store.getManualSplitDraft(workId) }
        }
        case 'applyManualChapters': {
          const workId = requiredString(payload, 'workId', 'workId')
          if (typeof payload.markedText !== 'string') throw new WorkshopError('invalid-input', '缺少分章稿 markedText。')
          await store.applyManualChapters(workId, payload.markedText)
          return { ok: true, value: await bundle(workId) }
        }
        case 'generate': {
          const workId = requiredString(payload, 'workId', 'workId')
          const job = await runner.start({
            workId,
            ...generationFields(payload),
            ...rpcWritingOptions(payload),
            ...(typeof payload.continueFromTrialId === 'string' && payload.continueFromTrialId.trim()
              ? { continueFromTrialId: payload.continueFromTrialId.trim() }
              : {}),
          })
          return { ok: true, value: { job: jobSummary(job, false) } }
        }
        case 'getJob': {
          const workId = requiredString(payload, 'workId', 'workId')
          const jobId = requiredString(payload, 'jobId', 'jobId')
          const job = await runner.getJob(workId, jobId)
          return { ok: true, value: { job: jobSummary(job, false) } }
        }
        case 'cancelJob': {
          const workId = requiredString(payload, 'workId', 'workId')
          const jobId = requiredString(payload, 'jobId', 'jobId')
          let job = await runner.cancel(jobId)
          if (!job) job = await store.readJob(workId, jobId)
          return { ok: true, value: { job: jobSummary(job, false) } }
        }
        case 'retryJob': {
          const workId = requiredString(payload, 'workId', 'workId')
          const jobId = requiredString(payload, 'jobId', 'jobId')
          const job = await runner.retry(workId, jobId)
          return { ok: true, value: { job: jobSummary(job, false) } }
        }
        case 'generateCandidates': {
          const workId = requiredString(payload, 'workId', 'workId')
          const chapterId = typeof payload.chapterId === 'string' && payload.chapterId.trim()
            ? payload.chapterId.trim()
            : undefined
          const scope = payload.scope && typeof payload.scope === 'object' && !Array.isArray(payload.scope)
            ? payload.scope
            : undefined
          const job = await runner.startCandidates({
            workId,
            ...(chapterId ? { chapterId } : {}),
            count: Number.isFinite(payload.count) ? payload.count : undefined,
            ...(scope ? { scope } : {}),
            ...(typeof payload.baseVersionId === 'string' && payload.baseVersionId.trim() ? { baseVersionId: payload.baseVersionId.trim() } : {}),
            targetChars: Number.isFinite(payload.targetChars) ? payload.targetChars : undefined,
            instruction: optionalString(payload, 'instruction'),
            ...rpcWritingOptions(payload),
          })
          return { ok: true, value: { job } }
        }
        case 'getCandidateSet': {
          const workId = requiredString(payload, 'workId', 'workId')
          const candidateSetId = optionalString(payload, 'candidateSetId') || optionalString(payload, 'jobId')
          if (!candidateSetId) throw new WorkshopError('invalid-input', '缺少 candidateSetId 或 jobId。')
          const job = typeof runner.getCandidateSet === 'function'
            ? await runner.getCandidateSet(workId, candidateSetId)
            : await runner.getJob(workId, candidateSetId)
          return { ok: true, value: { job } }
        }
        case 'previewComposition': {
          if (!versioning || typeof versioning.previewComposition !== 'function') throw new WorkshopError('not-ready', '组合预览服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const chapterId = requiredString(payload, 'chapterId', 'chapterId')
          const preview = await versioning.previewComposition(workId, chapterId, {
            ...(optionalString(payload, 'candidateSetId') ? { candidateSetId: optionalString(payload, 'candidateSetId') } : {}),
            fragments: Array.isArray(payload.fragments) ? payload.fragments : [],
            ...(typeof payload.separator === 'string' ? { separator: payload.separator } : {}),
            ...(optionalString(payload, 'note') ? { note: optionalString(payload, 'note') } : {}),
          })
          return { ok: true, value: { preview } }
        }
        case 'composeCandidates': {
          if (!versioning || typeof versioning.composeCandidates !== 'function') throw new WorkshopError('not-ready', '组合另存服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const chapterId = requiredString(payload, 'chapterId', 'chapterId')
          const composeInput = {
            ...(optionalString(payload, 'candidateSetId') ? { candidateSetId: optionalString(payload, 'candidateSetId') } : {}),
            fragments: Array.isArray(payload.fragments) ? payload.fragments : [],
            ...(typeof payload.separator === 'string' ? { separator: payload.separator } : {}),
            ...(optionalString(payload, 'note') ? { note: optionalString(payload, 'note') } : {}),
          }
          const composed = await versioning.composeCandidates(workId, chapterId, composeInput)
          let compositionFeedback = null
          if (feedback && typeof feedback.recordComposition === 'function') {
            try {
              const beforeId = composed?.baseVersionId || optionalString(payload, 'baseVersionId') || ''
              const beforeRead = beforeId
                ? await store.readChapterText(workId, chapterId, { versionId: beforeId })
                : await store.readChapterText(workId, chapterId)
              const afterText = composed?.preview?.text ?? composed?.text ?? ''
              compositionFeedback = await feedback.recordComposition(workId, chapterId, {
                beforeVersionId: beforeRead?.versionId || beforeRead?.source || beforeId,
                afterVersionId: composed?.version?.id || '',
                beforeText: beforeRead?.text || '',
                afterText,
                beforeKind: beforeRead?.version?.kind || beforeRead?.source || '',
                afterKind: composed?.version?.kind || 'composed',
                note: optionalString(payload, 'note'),
                composition: composed?.version?.provenance || composed?.provenance || {
                  fragments: composeInput.fragments,
                },
                context: {
                  candidateSetId: composeInput.candidateSetId || composed?.candidateSetId || '',
                  unselectedCandidatesNotRejected: true,
                },
              })
            } catch {}
          }
          return {
            ok: true,
            value: {
              ...composed,
              ...(compositionFeedback ? { feedback: { id: compositionFeedback.id, evidence: compositionFeedback.evidence?.length || 0 } } : {}),
            },
          }
        }
        case 'getModels':
          return { ok: true, value: await models.snapshot() }
        case 'saveModels': {
          const hasStructured = (payload.routes && typeof payload.routes === 'object') || Array.isArray(payload.prices)
          const patch = hasStructured
            ? {
                ...(payload.routes && typeof payload.routes === 'object' ? { routes: payload.routes } : {}),
                ...(Array.isArray(payload.prices) ? { prices: payload.prices } : {}),
              }
            : payload
          await models.saveRoutes(patch)
          return { ok: true, value: await models.snapshot() }
        }
        case 'getAnalysis': {
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: await analysis.getArchive(workId, { includeDeepReads: true }) }
        }
        case 'getAnalysisProgress': {
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: { progress: await analysis.getProgress(workId) } }
        }
        case 'startAnalysis': {
          const workId = requiredString(payload, 'workId', 'workId')
          if (payload.scope === 'special') {
            const job = await analysis.startSpecialLearning({
              workId,
              ...(Array.isArray(payload.targetIds) ? { targetIds: payload.targetIds } : {}),
              ...(payload.force === true ? { force: true } : {}),
              ...(modelOverrideInput(payload) ? { modelOverride: modelOverrideInput(payload) } : {}),
            })
            return {
              ok: true,
              value: {
                job,
                progress: await analysis.getProgress(workId),
                learning: await analysis.getSpecialLearning(workId),
              },
            }
          }
          const job = await analysis.start({
            workId,
            ...(typeof payload.scope === 'string' ? { scope: payload.scope } : {}),
            ...(Array.isArray(payload.chapterIds) ? { chapterIds: payload.chapterIds } : {}),
            ...(payload.includeSummary !== undefined ? { includeSummary: payload.includeSummary !== false } : {}),
            ...(Number.isFinite(payload.segmentChars) ? { segmentChars: payload.segmentChars } : {}),
            ...(modelOverrideInput(payload) ? { modelOverride: modelOverrideInput(payload) } : {}),
          })
          return { ok: true, value: { job, progress: await analysis.getProgress(workId) } }
        }
        case 'cancelAnalysis': {
          const workId = requiredString(payload, 'workId', 'workId')
          let job
          const jobId = typeof payload.jobId === 'string' ? payload.jobId.trim() : ''
          if (jobId.startsWith('sjob_')) {
            job = await analysis.cancelSpecialLearning(workId, jobId)
            return {
              ok: true,
              value: { job: job || null, progress: await analysis.getProgress(workId), learning: await analysis.getSpecialLearning(workId) },
            }
          }
          if (jobId) job = await analysis.cancel(workId, jobId)
          else {
            job = await analysis.cancelActive(workId)
            if (!job && typeof analysis.getSpecialLearning === 'function' && typeof analysis.cancelSpecialLearning === 'function') {
              const learning = await analysis.getSpecialLearning(workId)
              if (learning?.activeJob?.jobId) job = await analysis.cancelSpecialLearning(workId, learning.activeJob.jobId)
            }
          }
          return {
            ok: true,
            value: {
              job: job || null,
              progress: await analysis.getProgress(workId),
              ...(typeof analysis.getSpecialLearning === 'function' ? { learning: await analysis.getSpecialLearning(workId) } : {}),
            },
          }
        }
        case 'getLearningQuestions': {
          let ids = Array.isArray(payload.workIds)
            ? payload.workIds.filter(id => typeof id === 'string' && id.trim())
            : []
          if (!ids.length && !optionalString(payload, 'workId').trim()) {
            ids = (await store.listWorks()).map(work => work.id)
          }
          if (optionalString(payload, 'workId').trim()) ids = [optionalString(payload, 'workId').trim()]
          return { ok: true, value: { questions: await learningQuestionsFor(feedback, ids) } }
        }
        case 'getSpecialLearning': {
          if (!analysis || typeof analysis.getSpecialLearning !== 'function') throw new WorkshopError('not-ready', '专项学习服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: await specialLearningFor({ analysis, feedback }, workId) }
        }
        case 'queueSpecialLearning': {
          if (!analysis || typeof analysis.queueSpecialLearning !== 'function') throw new WorkshopError('not-ready', '专项学习服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const locator = asRecord(payload.locator)
          const result = await analysis.queueSpecialLearning({
            workId,
            chapterId: requiredString(payload, 'chapterId', 'chapterId'),
            question: requiredString(payload, 'question', 'question'),
            dimension: optionalString(payload, 'dimension').trim() || '其他',
            ...(payload.versionId !== undefined && payload.versionId !== null ? { versionId: payload.versionId } : {}),
            ...(payload.versionLabel !== undefined ? { versionLabel: optionalString(payload, 'versionLabel') } : {}),
            ...(payload.source !== undefined ? { source: optionalString(payload, 'source') } : {}),
            ...(payload.dirty !== undefined ? { dirty: payload.dirty === true } : {}),
            ...(payload.selectionText !== undefined ? { selectionText: optionalString(payload, 'selectionText') } : {}),
            ...(payload.segmentId !== undefined ? { segmentId: optionalString(payload, 'segmentId') } : {}),
            ...(Object.keys(locator).length ? { locator } : {}),
            ...(Number.isFinite(payload.locatorStart) ? { locatorStart: payload.locatorStart } : {}),
            ...(Number.isFinite(payload.locatorEnd) ? { locatorEnd: payload.locatorEnd } : {}),
          })
          return {
            ok: true,
            value: {
              target: result?.target || result,
              learning: await analysis.getSpecialLearning(workId),
            },
          }
        }
        case 'startSpecialLearning': {
          if (!analysis || typeof analysis.startSpecialLearning !== 'function') throw new WorkshopError('not-ready', '专项学习服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const job = await analysis.startSpecialLearning({
            workId,
            ...(Array.isArray(payload.targetIds) ? { targetIds: payload.targetIds } : {}),
            ...(payload.force === true ? { force: true } : {}),
          })
          return {
            ok: true,
            value: { job, learning: await analysis.getSpecialLearning(workId) },
          }
        }
        case 'cancelSpecialLearning': {
          if (!analysis || typeof analysis.cancelSpecialLearning !== 'function') throw new WorkshopError('not-ready', '专项学习服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const jobId = optionalString(payload, 'jobId').trim()
          const job = await analysis.cancelSpecialLearning(workId, jobId || undefined)
          return {
            ok: true,
            value: { job: job || null, learning: await analysis.getSpecialLearning(workId) },
          }
        }
        case 'compareBooks': {
          if (!knowledge || typeof knowledge.compareBooks !== 'function') throw new WorkshopError('not-ready', '多书比较服务未加载。')
          const input = await comparisonInputFrom({ store, analysis }, payload)
          const comparison = await knowledge.compareBooks(input)
          return { ok: true, value: { comparison } }
        }
        case 'getComparison': {
          if (!knowledge || typeof knowledge.getComparison !== 'function') throw new WorkshopError('not-ready', '多书比较服务未加载。')
          const comparison = await knowledge.getComparison(requiredString(payload, 'id', 'id'))
          return { ok: true, value: { comparison } }
        }
        case 'updateArchive': {
          const workId = requiredString(payload, 'workId', 'workId')
          const result = await analysis.updateArchive(workId, {
            ...(typeof payload.section === 'string' ? { section: payload.section } : {}),
            ...(typeof payload.itemId === 'string' ? { itemId: payload.itemId } : {}),
            ...(payload.patch && typeof payload.patch === 'object' ? { patch: payload.patch } : {}),
            ...(payload.add && typeof payload.add === 'object' ? { add: payload.add } : {}),
            ...(typeof payload.remove === 'string' ? { remove: payload.remove } : {}),
            ...(payload.fields && typeof payload.fields === 'object' ? { fields: payload.fields } : {}),
          })
          return { ok: true, value: result }
        }
        case 'attachOutline': {
          const workId = requiredString(payload, 'workId', 'workId')
          let body = optionalString(payload, 'text')
          if (typeof payload.path === 'string' && payload.path.trim()) {
            const { readFile, stat } = await import('node:fs/promises')
            const filePath = payload.path.trim()
            const info = await stat(filePath)
            if (!info.isFile()) throw new WorkshopError('import-not-file', '资料路径不是文件。')
            if (info.size > 2 * 1024 * 1024) throw new WorkshopError('material-too-large', '纲要资料超过 2 MB，无法附加。')
            body = await readFile(filePath, 'utf8')
          }
          const result = await store.attachMaterial(workId, {
            title: optionalString(payload, 'title'), kind: optionalString(payload, 'kind'), text: body,
          })
          return { ok: true, value: { material: result.material, ...(await bundle(workId)) } }
        }
        case 'deepRead': {
          const workId = requiredString(payload, 'workId', 'workId')
          const result = await analysis.deepRead({
            workId,
            topic: optionalString(payload, 'topic'),
            chapterId: payload.chapterId ? requiredString(payload, 'chapterId', 'chapterId') : '',
            segmentId: optionalString(payload, 'segmentId'),
          })
          return { ok: true, value: { deepRead: result } }
        }
        case 'searchArchive': {
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: await analysis.searchArchive(workId, requiredString(payload, 'query', 'query'), { limit: payload.limit }) }
        }
        case 'lookupSelection': {
          if (!selectionLookup) throw new WorkshopError('not-ready', '选段查询服务未加载。')
          return {
            ok: true,
            value: await selectionLookup.lookup({
              workId: requiredString(payload, 'workId', 'workId'),
              chapterId: optionalString(payload, 'chapterId'),
              selection: typeof payload.selection === 'string' ? payload.selection : '',
              currentText: typeof payload.currentText === 'string' ? payload.currentText : undefined,
              currentDirty: payload.currentDirty === true,
            }),
          }
        }
        case 'listKnowledge': {
          const items = await knowledge.search({
            query: optionalString(payload, 'query'),
            ...(typeof payload.workId === 'string' && payload.workId.trim() ? { workId: payload.workId.trim() } : {}),
            ...(typeof payload.scope === 'string' && payload.scope ? { scope: payload.scope } : {}),
            ...(typeof payload.dimension === 'string' && payload.dimension ? { dimension: payload.dimension } : {}),
            ...(typeof payload.status === 'string' && payload.status ? { status: payload.status } : {}),
            ...(payload.favorite === true ? { favorite: true } : {}),
            ...(Number.isFinite(payload.minRating) ? { minRating: payload.minRating } : {}),
            ...(payload.includeDisabled === true ? { includeDisabled: true } : {}),
            ...(Number.isFinite(payload.limit) ? { limit: payload.limit } : {}),
          })
          return { ok: true, value: { items } }
        }
        case 'saveKnowledge': {
          const item = await knowledge.save(payload)
          return { ok: true, value: { item } }
        }
        case 'manageKnowledge': {
          const result = await knowledge.manage(requiredString(payload, 'id', 'id'), requiredString(payload, 'action', 'action'), {
            rating: Number.isFinite(payload.rating) ? payload.rating : undefined,
          })
          return { ok: true, value: { result } }
        }
        case 'getBlueprint': {
          if (!blueprint) throw new WorkshopError('not-ready', '创作蓝图服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: await blueprint.getState(workId, { includeTrialText: false }) }
        }
        case 'parseDiscussionReturn': {
          if (!blueprint || typeof blueprint.parseDiscussionReturn !== 'function') throw new WorkshopError('not-ready', '讨论回填服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          return {
            ok: true,
            value: await blueprint.parseDiscussionReturn(workId, {
              text: optionalString(payload, 'text'),
              ...(payload.source && typeof payload.source === 'object' && !Array.isArray(payload.source) ? { source: payload.source } : {}),
            }),
          }
        }
        case 'applyDiscussionReturn': {
          if (!blueprint || typeof blueprint.applyDiscussionReturn !== 'function') throw new WorkshopError('not-ready', '讨论回填服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const input = {}
          for (const key of ['replyText', 'selectedOptionId', 'conclusion', 'destination', 'title', 'chapterId', 'characterName', 'field', 'materialType']) {
            if (Object.prototype.hasOwnProperty.call(payload, key) && payload[key] !== undefined && payload[key] !== null) {
              if (typeof payload[key] !== 'string') throw new WorkshopError('invalid-input', `${key} 必须是字符串。`)
              input[key] = payload[key]
            }
          }
          if (Array.isArray(payload.tags)) input.tags = payload.tags
          if (payload.source && typeof payload.source === 'object' && !Array.isArray(payload.source)) input.source = payload.source
          return { ok: true, value: await blueprint.applyDiscussionReturn(workId, input) }
        }
        case 'listNotes': {
          if (!notes) throw new WorkshopError('not-ready', '灵感便笺服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          return {
            ok: true,
            value: await notes.list(workId, {
              query: optionalString(payload, 'query'),
              category: optionalString(payload, 'category'),
              materialType: optionalString(payload, 'materialType'),
              tag: optionalString(payload, 'tag'),
            }),
          }
        }
        case 'listAllNotes': {
          if (!notes || typeof notes.listAll !== 'function') throw new WorkshopError('not-ready', '灵感便笺服务未加载。')
          return {
            ok: true,
            value: await notes.listAll({
              query: optionalString(payload, 'query'),
              category: optionalString(payload, 'category'),
              materialType: optionalString(payload, 'materialType'),
              tag: optionalString(payload, 'tag'),
              workId: optionalString(payload, 'workId'),
            }),
          }
        }
        case 'saveNote': {
          if (!notes) throw new WorkshopError('not-ready', '灵感便笺服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const input = {}
          for (const key of ['id', 'title', 'text', 'category', 'chapterId', 'quote', 'materialType']) {
            if (Object.prototype.hasOwnProperty.call(payload, key)) input[key] = optionalString(payload, key)
          }
          if (Array.isArray(payload.tags)) input.tags = payload.tags
          if (payload.source && typeof payload.source === 'object' && !Array.isArray(payload.source)) input.source = payload.source
          return { ok: true, value: await notes.save(workId, input) }
        }
        case 'deleteNote': {
          if (!notes) throw new WorkshopError('not-ready', '灵感便笺服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: await notes.remove(workId, requiredString(payload, 'noteId', 'noteId')) }
        }
        case 'searchReferences': {
          if (!notes) throw new WorkshopError('not-ready', '灵感便笺服务未加载。')
          const query = optionalString(payload, 'query')
          const workId = optionalString(payload, 'workId').trim() || undefined
          const materials = await notes.listAll({
            query,
            category: optionalString(payload, 'category'),
            materialType: optionalString(payload, 'materialType'),
            tag: optionalString(payload, 'tag'),
            workId,
          })
          let items = []
          if (knowledge && typeof knowledge.search === 'function') {
            try {
              items = await knowledge.search({
                query,
                ...(workId ? { workId } : {}),
                status: 'active',
                limit: 12,
              })
            } catch {}
          }
          return { ok: true, value: { materials, knowledge: { items, total: items.length, query } } }
        }
        case 'getTrial': {
          if (!blueprint) throw new WorkshopError('not-ready', '创作蓝图服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const trial = await blueprint.getTrial(workId, requiredString(payload, 'trialId', 'trialId'))
          return { ok: true, value: { trial } }
        }
        case 'saveBlueprint': {
          if (!blueprint) throw new WorkshopError('not-ready', '创作蓝图服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const result = await blueprint.updateCanonical(workId, { changes: payload.changes })
          return { ok: true, value: result }
        }
        case 'updateProposal': {
          if (!blueprint) throw new WorkshopError('not-ready', '创作蓝图服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const proposalId = requiredString(payload, 'proposalId', 'proposalId')
          const patch = { proposalId }
          for (const key of ['title', 'kind', 'summary', 'rationale', 'consequences']) {
            if (Object.prototype.hasOwnProperty.call(payload, key)) patch[key] = optionalString(payload, key)
          }
          if (Object.prototype.hasOwnProperty.call(payload, 'changes')) patch.changes = payload.changes
          if (Array.isArray(payload.knowledgeIds)) patch.knowledgeIds = payload.knowledgeIds
          const result = await blueprint.propose(workId, patch)
          return { ok: true, value: result }
        }
        case 'resolveProposal': {
          if (!blueprint) throw new WorkshopError('not-ready', '创作蓝图服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const proposalId = requiredString(payload, 'proposalId', 'proposalId')
          const result = await blueprint.resolve(workId, proposalId, {
            action: requiredString(payload, 'action', 'action'),
            ...(typeof payload.note === 'string' ? { note: payload.note } : {}),
          })
          return { ok: true, value: result }
        }
        case 'approveChapters': {
          if (!blueprint) throw new WorkshopError('not-ready', '创作蓝图服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const result = await blueprint.approveChapters(workId, {
            chapterIds: Array.isArray(payload.chapterIds) ? payload.chapterIds : [],
            constraints: optionalString(payload, 'constraints'),
            note: optionalString(payload, 'note'),
          })
          return { ok: true, value: result }
        }
        case 'generateTrial': {
          if (!blueprint) throw new WorkshopError('not-ready', '创作蓝图服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const job = await runner.start({
            workId,
            chapterId: typeof payload.chapterId === 'string' && payload.chapterId.trim() ? payload.chapterId.trim() : undefined,
            mode: 'trial',
            unit: typeof payload.unit === 'string' ? payload.unit : 'chars',
            amount: Number.isFinite(payload.amount) ? payload.amount : undefined,
            targetChars: Number.isFinite(payload.targetChars) ? payload.targetChars : undefined,
            instruction: optionalString(payload, 'instruction'),
            ...rpcWritingOptions(payload, true),
          })
          return { ok: true, value: { job: jobSummary(job, false) } }
        }
        case 'trialFeedback': {
          if (!blueprint) throw new WorkshopError('not-ready', '创作蓝图服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const trial = await blueprint.addTrialFeedback(workId, requiredString(payload, 'trialId', 'trialId'), {
            feedback: optionalString(payload, 'feedback'),
            ...(typeof payload.action === 'string' && payload.action ? { action: payload.action } : {}),
          })
          return { ok: true, value: { trial } }
        }
        case 'confirmTrial': {
          if (!blueprint) throw new WorkshopError('not-ready', '创作蓝图服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const result = await blueprint.confirmTrial(workId, requiredString(payload, 'trialId', 'trialId'), {
            note: optionalString(payload, 'note'),
          })
          return { ok: true, value: result }
        }
        case 'getMemory': {
          if (!memory) throw new WorkshopError('not-ready', '跨章记忆服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const state = await memory.getState(workId, {
            chapterId: typeof payload.chapterId === 'string' && payload.chapterId.trim() ? payload.chapterId.trim() : undefined,
            includeAll: payload.includeAll === true,
          })
          return { ok: true, value: { ...state, pendingCanonProposals: await memory.summarizePending(workId) } }
        }
        case 'updateMemory': {
          if (!memory) throw new WorkshopError('not-ready', '跨章记忆服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const opened = await store.getWork(workId)
          const chapterId = typeof payload.chapterId === 'string' && payload.chapterId.trim()
            ? payload.chapterId.trim()
            : opened.work.selectedChapterId
          if (!chapterId) throw new WorkshopError('invalid-input', '没有可用的章节。')
          const patch = chapterMemoryPatch(payload)
          const batchId = typeof payload.batchId === 'string' && payload.batchId.trim() ? payload.batchId.trim() : ''
          const result = await memory.updateChapter(workId, chapterId, patch, { batchId })
          return { ok: true, value: { ...result, pendingCanonProposals: await memory.summarizePending(workId) } }
        }
        case 'maintainMemory': {
          if (!memory) throw new WorkshopError('not-ready', '跨章记忆服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const chapterIds = Array.isArray(payload.chapterIds) && payload.chapterIds.length
            ? payload.chapterIds.filter(item => typeof item === 'string')
            : (typeof payload.chapterId === 'string' && payload.chapterId.trim() ? [payload.chapterId.trim()] : [])
          const result = await memory.maintainMissing(workId, {
            chapterIds, force: payload.force === true,
            chapterId: typeof payload.chapterId === 'string' && payload.chapterId.trim() ? payload.chapterId.trim() : undefined,
          })
          return { ok: true, value: { ...result, pendingCanonProposals: await memory.summarizePending(workId) } }
        }
        case 'getContextPreview': {
          if (!context) throw new WorkshopError('not-ready', '写作上下文服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const built = await context.build({
            workId,
            ...contextPreviewFields(payload),
            ...rpcWritingOptions(payload, true),
            persist: false,
          })
          return { ok: true, value: await contextPreviewResult(context, workId, built) }
        }
        case 'getContextLog': {
          if (!context) throw new WorkshopError('not-ready', '写作上下文服务未加载。')
          return { ok: true, value: await context.getLog(requiredString(payload, 'workId', 'workId'), {
            chapterId: optionalString(payload, 'chapterId'), jobId: optionalString(payload, 'jobId'), latest: payload.latest === true,
          }) }
        }
        case 'startBatch': {
          if (!batch) throw new WorkshopError('not-ready', '批量创作服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const result = await batch.create(workId, {
            chapterIds: Array.isArray(payload.chapterIds) ? payload.chapterIds : undefined,
            startChapterId: typeof payload.startChapterId === 'string' ? payload.startChapterId : undefined,
            endChapterId: typeof payload.endChapterId === 'string' ? payload.endChapterId : undefined,
            count: Number.isFinite(payload.count) ? payload.count : undefined,
            targetChars: Number.isFinite(payload.targetChars) ? payload.targetChars : undefined,
            instruction: optionalString(payload, 'instruction'),
            autoReview: payload.autoReview === true,
            reviewInstructions: optionalString(payload, 'reviewInstructions'),
            ...rpcWritingOptions(payload),
          })
          return { ok: true, value: result }
        }
        case 'getBatch': {
          if (!batch) throw new WorkshopError('not-ready', '批量创作服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          return {
            ok: true,
            value: await batch.state(workId, typeof payload.batchId === 'string' && payload.batchId.trim() ? payload.batchId.trim() : undefined, {
              includeWorkingMemory: payload.includeWorkingMemory !== false,
              fullWorkingMemory: payload.fullWorkingMemory === true,
            }),
          }
        }
        case 'batchControl': {
          if (!batch) throw new WorkshopError('not-ready', '批量创作服务未加载。')
          const { result } = await controlBatch(batch, payload)
          return { ok: true, value: result }
        }
        case 'reviewChapter': {
          if (!batch) throw new WorkshopError('not-ready', '审稿服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const opened = await store.getWork(workId)
          const chapterId = typeof payload.chapterId === 'string' && payload.chapterId.trim()
            ? payload.chapterId.trim()
            : opened.work.selectedChapterId
          if (!chapterId) throw new WorkshopError('invalid-input', '没有可审稿的章节。')
          const reviewInput = {
            revise: resolveReviewAction(payload) === 'revise',
            instructions: optionalString(payload, 'instructions'),
          }
          const versionId = optionalString(payload, 'versionId')
          if (versionId) reviewInput.versionId = versionId
          if (Array.isArray(payload.targetParagraphs)) reviewInput.targetParagraphs = payload.targetParagraphs
          if (Array.isArray(payload.preserveQuotes)) reviewInput.preserveQuotes = payload.preserveQuotes
          const result = await batch.review(workId, chapterId, reviewInput)
          return { ok: true, value: result }
        }
        case 'startReview': {
          if (!review) throw new WorkshopError('not-ready', '审稿/改稿服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const opened = await store.getWork(workId)
          const chapterId = typeof payload.chapterId === 'string' && payload.chapterId.trim() ? payload.chapterId.trim() : (opened.work.selectedChapterId || opened.chapters[0]?.id || '')
          const reviewInput = {
            workId, chapterId,
            action: resolveReviewAction(payload),
            rounds: payload.rounds,
            instructions: optionalString(payload, 'instructions'),
            versionId: typeof payload.versionId === 'string' && payload.versionId.trim() ? payload.versionId.trim() : undefined,
            targetParagraphs: Array.isArray(payload.targetParagraphs) ? payload.targetParagraphs : [],
            preserveQuotes: Array.isArray(payload.preserveQuotes) ? payload.preserveQuotes : [],
            ...(modelOverrideInput(payload) ? { modelOverride: modelOverrideInput(payload) } : {}),
          }
          if (Array.isArray(payload.dimensions)) reviewInput.dimensions = payload.dimensions
          if (typeof payload.perspective === 'string' && payload.perspective.trim()) reviewInput.perspective = payload.perspective.trim()
          if (typeof payload.customPerspective === 'string' && payload.customPerspective.trim()) reviewInput.customPerspective = payload.customPerspective.trim()
          if (typeof payload.scopeType === 'string' && payload.scopeType.trim()) reviewInput.scopeType = payload.scopeType.trim()
          if (typeof payload.volumeId === 'string' && payload.volumeId.trim()) reviewInput.volumeId = payload.volumeId.trim()
          if (typeof payload.startChapterId === 'string' && payload.startChapterId.trim()) reviewInput.startChapterId = payload.startChapterId.trim()
          if (typeof payload.endChapterId === 'string' && payload.endChapterId.trim()) reviewInput.endChapterId = payload.endChapterId.trim()
          if (Number.isFinite(payload.chapterStep)) reviewInput.chapterStep = payload.chapterStep
          if (payload.readingPosition && typeof payload.readingPosition === 'object' && !Array.isArray(payload.readingPosition)) reviewInput.readingPosition = payload.readingPosition
          if (payload.selection && typeof payload.selection === 'object' && !Array.isArray(payload.selection)) reviewInput.selection = payload.selection
          if (typeof payload.annotationKind === 'string' && payload.annotationKind.trim()) reviewInput.annotationKind = payload.annotationKind.trim()
          const job = await review.start(reviewInput)
          if (job?.jobId && job.action === 'revise' && memory) {
            Promise.resolve(review.waitFor(workId, job.jobId, { timeoutMs: 3600000 }))
              .then(finished => scheduleReviewMemory(workId, finished))
              .catch(() => {})
          }
          return { ok: true, value: { job } }
        }
        case 'getReviewOptions': {
          if (!review) throw new WorkshopError('not-ready', '审稿服务未加载。')
          const options = typeof review.getOptions === 'function' ? review.getOptions() : null
          if (!options) throw new WorkshopError('not-ready', '审稿选项服务尚未就绪。')
          return { ok: true, value: options }
        }
        case 'getReviewSettings': {
          if (!review || typeof review.getReviewSettings !== 'function') throw new WorkshopError('not-ready', '审稿设置服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: { settings: await review.getReviewSettings(workId) } }
        }
        case 'saveReviewSettings': {
          if (!review || typeof review.saveReviewSettings !== 'function') throw new WorkshopError('not-ready', '审稿设置服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const input = {}
          for (const key of ['periodicEnabled', 'dimensions', 'perspective', 'customPerspective', 'scopeType', 'volumeId', 'startChapterId', 'endChapterId', 'chapterStep', 'readingPosition']) {
            if (Object.prototype.hasOwnProperty.call(payload, key)) input[key] = payload[key]
          }
          return { ok: true, value: { settings: await review.saveReviewSettings(workId, input) } }
        }
        case 'disposeAnnotation': {
          if (!review || typeof review.disposeAnnotation !== 'function') throw new WorkshopError('not-ready', '逐条旁批处置服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const chapterId = requiredString(payload, 'chapterId', 'chapterId')
          const input = {
            jobId: requiredString(payload, 'jobId', 'jobId'),
            annotationId: requiredString(payload, 'annotationId', 'annotationId'),
            action: requiredString(payload, 'action', 'action'),
            ...(typeof payload.editedText === 'string' ? { editedText: payload.editedText } : {}),
            ...(optionalString(payload, 'reason') ? { reason: optionalString(payload, 'reason') } : {}),
            ...(optionalString(payload, 'quote') ? { quote: optionalString(payload, 'quote') } : {}),
            ...(Number.isFinite(payload.start) ? { start: payload.start } : {}),
            ...(Number.isFinite(payload.end) ? { end: payload.end } : {}),
            ...(optionalString(payload, 'expectedSelectionKey') ? { expectedSelectionKey: optionalString(payload, 'expectedSelectionKey') } : {}),
          }
          const result = await review.disposeAnnotation(workId, chapterId, input)
          let memorySync = null
          if (result?.applied && result?.version?.id && memory) {
            try {
              memorySync = await memory.syncAfterSelection(workId, chapterId)
            } catch (error) {
              memorySync = { status: 'failed', error: errorInfo(error) }
            }
          }
          return { ok: true, value: { ...result, ...(memorySync ? { memorySync } : {}) } }
        }
        case 'getReview': {
          const workId = requiredString(payload, 'workId', 'workId')
          const jobId = optionalString(payload, 'jobId')
          if (jobId) {
            const job = await review.getJob(workId, jobId)
            if (job?.action === 'revise' && job.status === 'done') {
              Promise.resolve(scheduleReviewMemory(workId, job)).catch(() => {})
            }
            return { ok: true, value: { job } }
          }
          return { ok: true, value: { jobs: await review.listJobs(workId, optionalString(payload, 'chapterId')) } }
        }
        case 'stopReview': {
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: { job: await review.stop(workId, optionalString(payload, 'jobId')) } }
        }
        case 'rewriteChapter': {
          const workId = requiredString(payload, 'workId', 'workId')
          const opened = await store.getWork(workId)
          const chapterId = optionalString(payload, 'chapterId') || opened.work.selectedChapterId
          const result = await review.rewrite(workId, chapterId, {
            instructions: optionalString(payload, 'instructions'),
            targetChars: Number.isFinite(payload.targetChars) ? payload.targetChars : undefined,
            ...(modelOverrideInput(payload) ? { modelOverride: modelOverrideInput(payload) } : {}),
          })
          return { ok: true, value: result }
        }
        case 'runChecks': {
          if (!quality) throw new WorkshopError('not-ready', '检查服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const opened = await store.getWork(workId)
          const chapterId = optionalString(payload, 'chapterId') || opened.work.selectedChapterId
          const result = await quality.run(workId, chapterId, {
            versionId: optionalString(payload, 'versionId') || undefined,
          })
          return { ok: true, value: result }
        }
        case 'getChecks': {
          const workId = requiredString(payload, 'workId', 'workId')
          const opened = await store.getWork(workId)
          const chapterId = optionalString(payload, 'chapterId') || opened.work.selectedChapterId
          return { ok: true, value: { result: await quality.getLatest(workId, chapterId, optionalString(payload, 'versionId') || undefined), settings: await quality.getSettings(workId) } }
        }
        case 'manageChecks': {
          const workId = requiredString(payload, 'workId', 'workId')
          const action = requiredString(payload, 'action', 'action')
          const settings = await quality.manage(workId, action, {
            ruleId: optionalString(payload, 'ruleId'), source: optionalString(payload, 'source'),
            quote: optionalString(payload, 'quote'), note: optionalString(payload, 'note'),
            enabled: payload.enabled !== false,
          })
          return { ok: true, value: { settings } }
        }
        case 'listFeedback': {
          const workId = requiredString(payload, 'workId', 'workId')
          const filters = {
            chapterId: optionalString(payload, 'chapterId') || undefined,
            actor: optionalString(payload, 'actor') || undefined,
            decision: optionalString(payload, 'decision') || undefined,
            status: optionalString(payload, 'status') || undefined,
            classification: optionalString(payload, 'classification') || undefined,
            limit: payload.limit,
          }
          return { ok: true, value: { ...(await feedback.list(workId, filters)), summary: await feedback.summarize(workId) } }
        }
        case 'previewSamples': {
          if (!feedback || typeof feedback.previewSamples !== 'function') throw new WorkshopError('not-ready', '样本预览服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: { preview: await feedback.previewSamples(workId, sampleFiltersFrom(payload)) } }
        }
        case 'exportSamples': {
          if (!feedback || typeof feedback.exportSamples !== 'function') throw new WorkshopError('not-ready', '样本导出服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: { export: await feedback.exportSamples(workId, sampleFiltersFrom(payload)) } }
        }
        case 'recordFeedback': {
          const workId = requiredString(payload, 'workId', 'workId')
          const entry = await feedback.record(workId, {
            chapterId: optionalString(payload, 'chapterId') || undefined,
            comment: optionalString(payload, 'comment'),
            rating: payload.rating,
            classification: payload.classification,
            labels: Array.isArray(payload.labels) ? payload.labels : [],
            source: payload.source === 'rating' ? 'rating' : 'explicit',
            actor: 'author',
            decision: payload.decision || 'accepted',
          })
          return { ok: true, value: { entry } }
        }
        case 'decideFeedback': {
          const workId = requiredString(payload, 'workId', 'workId')
          const feedbackId = requiredString(payload, 'feedbackId', 'feedbackId')
          const entry = await feedback.decide(workId, feedbackId, {
            decision: optionalString(payload, 'decision'), comment: optionalString(payload, 'comment'),
            classification: payload.classification,
          })
          return { ok: true, value: { entry } }
        }
        case 'deriveKnowledge': {
          const workId = requiredString(payload, 'workId', 'workId')
          const feedbackId = requiredString(payload, 'feedbackId', 'feedbackId')
          const result = await feedback.derive(workId, feedbackId, {
            scope: payload.scope === 'general' ? 'general' : 'work',
            name: optionalString(payload, 'name'), dimension: optionalString(payload, 'dimension'),
            practice: optionalString(payload, 'practice'), whenToUse: optionalString(payload, 'whenToUse'),
            effect: optionalString(payload, 'effect'), exceptions: optionalString(payload, 'exceptions'),
            authorNote: optionalString(payload, 'authorNote'), status: payload.status === 'active' ? 'active' : 'candidate',
            genres: payload.genres,
          })
          return { ok: true, value: result }
        }
        case 'revokeKnowledge': {
          const workId = requiredString(payload, 'workId', 'workId')
          const feedbackId = requiredString(payload, 'feedbackId', 'feedbackId')
          return { ok: true, value: await feedback.revoke(workId, feedbackId) }
        }
        case 'recordVersionFeedback': {
          if (!feedback || typeof feedback.recordVersionEdit !== 'function') throw new WorkshopError('not-ready', '改稿经验服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const chapterId = requiredString(payload, 'chapterId', 'chapterId')
          const entry = await feedback.recordVersionEdit(workId, chapterId, {
            from: optionalString(payload, 'from'),
            to: optionalString(payload, 'to'),
            comment: optionalString(payload, 'comment'),
            classification: payload.classification,
            labels: Array.isArray(payload.labels) ? payload.labels : [],
            rating: payload.rating,
          })
          return { ok: true, value: { entry } }
        }
        case 'linkKnowledgeEvidence': {
          if (!feedback || typeof feedback.linkEvidence !== 'function') throw new WorkshopError('not-ready', '改稿经验服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const knowledgeId = requiredString(payload, 'knowledgeId', 'knowledgeId')
          const feedbackId = requiredString(payload, 'feedbackId', 'feedbackId')
          const relation = payload.relation === 'counter' ? 'counter' : 'support'
          const result = await feedback.linkEvidence(workId, knowledgeId, { feedbackId, relation })
          return { ok: true, value: { knowledge: result?.knowledge || result } }
        }
        case 'unlinkKnowledgeEvidence': {
          if (!feedback || typeof feedback.unlinkEvidence !== 'function') throw new WorkshopError('not-ready', '改稿经验服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const knowledgeId = requiredString(payload, 'knowledgeId', 'knowledgeId')
          const feedbackId = requiredString(payload, 'feedbackId', 'feedbackId')
          const result = await feedback.unlinkEvidence(workId, knowledgeId, feedbackId)
          return {
            ok: true,
            value: {
              knowledge: result?.knowledge || result,
              removed: result?.removed !== false,
              ...(result?.disabled ? { disabled: true } : {}),
            },
          }
        }
        case 'dismissFeedback': {
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: { entry: await feedback.dismiss(workId, requiredString(payload, 'feedbackId', 'feedbackId')) } }
        }
        case 'getPractice': {
          if (!practice) throw new WorkshopError('not-ready', '自愿练习服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: await practice.get(workId) }
        }
        case 'previewPractice': {
          if (!practice) throw new WorkshopError('not-ready', '自愿练习服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: { preview: await practice.preview(workId, practiceInputFrom(payload)) } }
        }
        case 'savePracticePlan': {
          if (!practice) throw new WorkshopError('not-ready', '自愿练习服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: { plan: await practice.createPlan(workId, practiceInputFrom(payload)) } }
        }
        case 'startPractice': {
          if (!practice) throw new WorkshopError('not-ready', '自愿练习服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const planId = requiredString(payload, 'planId', 'planId')
          return { ok: true, value: { plan: await practice.start(workId, planId, { wait: payload.wait === true }) } }
        }
        case 'pausePractice': {
          if (!practice) throw new WorkshopError('not-ready', '自愿练习服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const planId = requiredString(payload, 'planId', 'planId')
          return { ok: true, value: { plan: await practice.pause(workId, planId) } }
        }
        case 'resumePractice': {
          if (!practice) throw new WorkshopError('not-ready', '自愿练习服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const planId = requiredString(payload, 'planId', 'planId')
          return { ok: true, value: { plan: await practice.resume(workId, planId, { wait: payload.wait === true }) } }
        }
        case 'comparePractice': {
          if (!practice) throw new WorkshopError('not-ready', '自愿练习服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const planId = requiredString(payload, 'planId', 'planId')
          return { ok: true, value: await practice.compare(workId, planId) }
        }
        case 'evaluatePractice': {
          if (!practice) throw new WorkshopError('not-ready', '自愿练习服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const planId = requiredString(payload, 'planId', 'planId')
          return {
            ok: true,
            value: {
              plan: await practice.evaluate(workId, planId, {
                verdict: optionalString(payload, 'verdict'),
                notes: optionalString(payload, 'notes'),
                counterexample: optionalString(payload, 'counterexample'),
                uncertainties: optionalString(payload, 'uncertainties'),
                transferChapterId: optionalString(payload, 'transferChapterId'),
              }),
            },
          }
        }
        case 'createPracticeSuggestion': {
          if (!practice) throw new WorkshopError('not-ready', '自愿练习服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const planId = requiredString(payload, 'planId', 'planId')
          return {
            ok: true,
            value: await practice.createSuggestion(workId, planId, {
              name: optionalString(payload, 'name'),
              practice: optionalString(payload, 'practice'),
              whenToUse: optionalString(payload, 'whenToUse'),
              exceptions: optionalString(payload, 'exceptions'),
            }),
          }
        }
        case 'dismissPracticeSuggestion': {
          if (!practice) throw new WorkshopError('not-ready', '自愿练习服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const planId = requiredString(payload, 'planId', 'planId')
          return { ok: true, value: { plan: await practice.dismissSuggestion(workId, planId) } }
        }
        case 'listVersions': {
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: await versioning.listVersions(workId, optionalString(payload, 'chapterId') || undefined) }
        }
        case 'diffVersions': {
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: await versioning.diffVersions(workId, requiredString(payload, 'chapterId', 'chapterId'), optionalString(payload, 'from') || undefined, optionalString(payload, 'to') || undefined) }
        }
        case 'getDownstreamImpact': {
          if (!impact || typeof impact.getDownstreamImpact !== 'function') throw new WorkshopError('not-ready', '后文影响服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const chapterId = requiredString(payload, 'chapterId', 'chapterId')
          return {
            ok: true,
            value: await impact.getDownstreamImpact(workId, chapterId, optionalString(payload, 'from') || undefined, optionalString(payload, 'to') || undefined),
          }
        }
        case 'markDownstreamImpact': {
          if (!impact || typeof impact.markDownstreamImpact !== 'function') throw new WorkshopError('not-ready', '后文影响服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const chapterId = requiredString(payload, 'chapterId', 'chapterId')
          const itemId = requiredString(payload, 'itemId', 'itemId')
          const disposition = requiredString(payload, 'disposition', 'disposition')
          return {
            ok: true,
            value: await impact.markDownstreamImpact(workId, chapterId, itemId, disposition, {
              from: optionalString(payload, 'from') || undefined,
              to: optionalString(payload, 'to') || undefined,
            }),
          }
        }
        case 'restoreVersion': {
          const workId = requiredString(payload, 'workId', 'workId')
          const chapterId = requiredString(payload, 'chapterId', 'chapterId')
          const result = await versioning.restoreVersion(workId, chapterId, requiredString(payload, 'versionId', 'versionId'), { note: optionalString(payload, 'note') })
          let memorySync = null
          try { memorySync = await memory.syncAfterSelection(workId, chapterId) } catch (error) { memorySync = { status: 'failed', error: errorInfo(error) } }
          return { ok: true, value: { ...result, memorySync } }
        }
        case 'backupWork': {
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: await versioning.backup(workId, { note: optionalString(payload, 'note') }) }
        }
        case 'listBackups': {
          return { ok: true, value: await versioning.listBackups(requiredString(payload, 'workId', 'workId')) }
        }
        case 'exportWork': {
          const workId = requiredString(payload, 'workId', 'workId')
          const format = ['txt', 'md', 'docx', 'epub'].includes(payload.format) ? payload.format : 'txt'
          const result = await versioning.exportWork(workId, { format, scope: payload.scope === 'original' ? 'original' : 'selected' })
          return { ok: true, value: result }
        }
        case 'fullBackupWork': {
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: await versioning.fullBackup(workId, { note: optionalString(payload, 'note') }) }
        }
        case 'listFullBackups': {
          return { ok: true, value: await versioning.listFullBackups(optionalString(payload, 'workId') || undefined) }
        }
        case 'previewRestoreBackup': {
          const backupId = requiredString(payload, 'backupId', 'backupId')
          const sharedKnowledge = ['copy', 'reuse', 'skip'].includes(payload.sharedKnowledge) ? payload.sharedKnowledge : 'copy'
          return { ok: true, value: await versioning.previewRestore(backupId, { sharedKnowledge, title: optionalString(payload, 'title') || undefined }) }
        }
        case 'restoreBackupCopy': {
          const backupId = requiredString(payload, 'backupId', 'backupId')
          const sharedKnowledge = ['copy', 'reuse', 'skip'].includes(payload.sharedKnowledge) ? payload.sharedKnowledge : 'copy'
          return { ok: true, value: await versioning.restoreBackupCopy(backupId, { sharedKnowledge, title: optionalString(payload, 'title') || undefined, note: optionalString(payload, 'note') }) }
        }
        case 'getSnapshotStatus': {
          return { ok: true, value: await versioning.snapshotStatus(requiredString(payload, 'workId', 'workId')) }
        }
        case 'enableSnapshots': {
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: await versioning.enableSnapshots(workId, payload.enabled !== false) }
        }
        case 'snapshotWork': {
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: await versioning.snapshot(workId, { message: optionalString(payload, 'message') }) }
        }
        case 'snapshotLog': {
          return { ok: true, value: await versioning.snapshotLog(requiredString(payload, 'workId', 'workId'), { limit: payload.limit }) }
        }
        case 'snapshotDiff': {
          return { ok: true, value: await versioning.snapshotDiff(requiredString(payload, 'workId', 'workId'), requiredString(payload, 'from', 'from'), requiredString(payload, 'to', 'to')) }
        }
        case 'restoreSnapshot': {
          const workId = requiredString(payload, 'workId', 'workId')
          const result = await versioning.restoreSnapshot(workId, requiredString(payload, 'hash', 'hash'), { chapterId: optionalString(payload, 'chapterId') || undefined })
          const syncs = []
          for (const restored of result.restored) {
            try { await memory.syncAfterSelection(workId, restored.chapterId); syncs.push(restored.chapterId) } catch {}
          }
          return { ok: true, value: { ...result, memorySynced: syncs } }
        }
        default:
          return { ok: false, error: { code: 'novel-workshop/unknown-operation', message: `未知操作：${String(endpoint)}`, details: {} } }
      }
    } catch (error) {
      const info = errorInfo(error)
      if (!(error instanceof WorkshopError)) console.error('[novel-workshop] RPC failed:', error)
      return {
        ok: false,
        error: {
          code: `novel-workshop/${info.code}`,
          message: info.message,
          details: info.details || {},
        },
      }
    }
  }
}
