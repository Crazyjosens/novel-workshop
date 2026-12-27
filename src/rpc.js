import { WorkshopError, errorInfo } from './errors.js'
import { briefChapter, jobSummary } from './tools.js'

function asRecord(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function requiredString(payload, key, label = key) {
  if (typeof payload[key] !== 'string' || !payload[key].trim()) {
    throw new WorkshopError('invalid-input', `缺少 ${label}。`)
  }
  return payload[key].trim()
}

function optionalString(payload, key) {
  if (payload[key] === undefined || payload[key] === null) return ''
  if (typeof payload[key] !== 'string') throw new WorkshopError('invalid-input', `${key} 必须是字符串。`)
  return payload[key]
}

/**
 * Owner-only Connection RPC used by the right-sidebar panel. Every operation
 * returns {ok:true,value} or {ok:false,error}; long generation returns a job
 * immediately and the panel polls getJob.
 */
export function createRpcHandler({ ready, store, runner, models, analysis, knowledge, blueprint, memory, context, batch, tasks, quality, feedback, review, versioning, selectionLookup, compat }) {
  async function bundle(workId) {
    const opened = await store.getWork(workId)
    const jobs = await store.listJobs(workId, 4)
    const activeJobId = runner.activeJobForWork(workId)
    let activeJob = null
    if (activeJobId) {
      try { activeJob = await runner.getJob(workId, activeJobId) } catch {}
    }
    return {
      work: opened.work,
      chapters: opened.chapters.map(briefChapter),
      jobs: jobs.map(job => jobSummary(job, false)),
      ...(activeJobId ? { activeJobId } : {}),
      ...(activeJob ? { activeJob: jobSummary(activeJob, false) } : {}),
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
        case 'listTasks': {
          if (!tasks) throw new WorkshopError('not-ready', '任务汇总服务未加载。')
          return {
            ok: true,
            value: await tasks.list({
              workId: optionalString(payload, 'workId') || undefined,
              status: typeof payload.status === 'string' ? payload.status : undefined,
              kind: typeof payload.kind === 'string' ? payload.kind : undefined,
              limit: Number.isFinite(payload.limit) ? payload.limit : undefined,
            }),
          }
        }
        case 'listWorks':
          return { ok: true, value: { works: await store.listWorks() } }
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
        case 'openWork': {
          const workId = requiredString(payload, 'workId', 'workId')
          const chapterId = typeof payload.chapterId === 'string' && payload.chapterId.trim() ? payload.chapterId.trim() : undefined
          await store.openWork(workId, chapterId)
          return { ok: true, value: await bundle(workId) }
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
            ...(['txt', 'md'].includes(payload.format) ? { format: payload.format } : {}),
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
              ...(['txt', 'md'].includes(payload.format) ? { format: payload.format } : {}),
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
          await store.addChapter(workId, { title: optionalString(payload, 'title'), goal: optionalString(payload, 'goal') })
          return { ok: true, value: await bundle(workId) }
        }
        case 'saveGoal': {
          const workId = requiredString(payload, 'workId', 'workId')
          const opened = await store.getWork(workId)
          const chapterId = typeof payload.chapterId === 'string' && payload.chapterId.trim()
            ? payload.chapterId.trim()
            : opened.work.selectedChapterId
          const result = await store.saveChapterGoal(workId, chapterId, optionalString(payload, 'goal'))
          return { ok: true, value: { chapter: briefChapter(result.chapter) } }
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
              version: read.version || null,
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
          await store.selectVersion(workId, chapterId, versionId)
          let memorySync = null
          if (memory) {
            try { memorySync = await memory.syncAfterSelection(workId, chapterId) }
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
            chapterId: typeof payload.chapterId === 'string' && payload.chapterId.trim() ? payload.chapterId.trim() : undefined,
            mode: payload.mode === 'snippet' ? 'snippet' : 'chapter',
            targetChars: Number.isFinite(payload.targetChars) ? payload.targetChars : undefined,
            instruction: optionalString(payload, 'instruction'),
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
        case 'getModels':
          return { ok: true, value: await models.snapshot() }
        case 'saveModels': {
          const routes = payload.routes && typeof payload.routes === 'object' ? payload.routes : payload
          await models.saveRoutes(routes)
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
          const job = await analysis.start({
            workId,
            ...(typeof payload.scope === 'string' ? { scope: payload.scope } : {}),
            ...(Array.isArray(payload.chapterIds) ? { chapterIds: payload.chapterIds } : {}),
            ...(payload.includeSummary !== undefined ? { includeSummary: payload.includeSummary !== false } : {}),
            ...(Number.isFinite(payload.segmentChars) ? { segmentChars: payload.segmentChars } : {}),
          })
          return { ok: true, value: { job, progress: await analysis.getProgress(workId) } }
        }
        case 'cancelAnalysis': {
          const workId = requiredString(payload, 'workId', 'workId')
          let job
          if (typeof payload.jobId === 'string' && payload.jobId.trim()) job = await analysis.cancel(workId, payload.jobId.trim())
          else job = await analysis.cancelActive(workId)
          return { ok: true, value: { job: job || null, progress: await analysis.getProgress(workId) } }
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
            knowledgeIds: Array.isArray(payload.knowledgeIds) ? payload.knowledgeIds : [],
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
          const patch = {}
          if (typeof payload.summary === 'string') patch.summary = payload.summary
          for (const key of ['events', 'characters', 'timeline', 'worldFacts', 'foreshadowing', 'reveals', 'unresolved', 'canonSignals']) {
            if (Array.isArray(payload[key])) patch[key] = payload[key]
          }
          if (typeof payload.confirmed === 'boolean') patch.confirmed = payload.confirmed
          if (typeof payload.clearRecheck === 'boolean') patch.clearRecheck = payload.clearRecheck
          if (typeof payload.note === 'string') patch.note = payload.note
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
            chapterId: typeof payload.chapterId === 'string' && payload.chapterId.trim() ? payload.chapterId.trim() : undefined,
            instruction: optionalString(payload, 'instruction'),
            mode: 'chapter', targetChars: 1500, persist: false,
          })
          const log = await context.getLog(workId)
          const lastUsed = (log.entries || []).find(entry => entry.chapterId === built.summary.chapterId) || null
          const { promptPreview, ...summary } = built.summary
          return { ok: true, value: { preview: summary, lastUsedForChapter: lastUsed, prompt: built.prompt.slice(0, 16000), promptTruncated: built.prompt.length > 16000, promptChars: built.prompt.length } }
        }
        case 'getContextLog': {
          if (!context) throw new WorkshopError('not-ready', '写作上下文服务未加载。')
          return { ok: true, value: await context.getLog(requiredString(payload, 'workId', 'workId')) }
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
          const workId = requiredString(payload, 'workId', 'workId')
          const batchId = typeof payload.batchId === 'string' && payload.batchId.trim() ? payload.batchId.trim() : undefined
          const action = requiredString(payload, 'action', 'action')
          const input = {
            chapterId: typeof payload.chapterId === 'string' && payload.chapterId.trim() ? payload.chapterId.trim() : undefined,
            step: typeof payload.step === 'string' && payload.step.trim() ? payload.step.trim() : undefined,
            note: optionalString(payload, 'note'),
          }
          let result
          if (action === 'pause') result = await batch.pause(workId, batchId)
          else if (action === 'resume') result = await batch.resume(workId, batchId)
          else if (action === 'retry') result = await batch.retry(workId, batchId, input)
          else if (action === 'continue') result = await batch.continueAfterFailure(workId, batchId, input)
          else if (action === 'skip') result = (payload.target === 'chapter' || (payload.step === 'write' && payload.target !== 'step'))
            ? await batch.skipChapter(workId, batchId, input)
            : await batch.skipStep(workId, batchId, input)
          else if (action === 'end') result = await batch.end(workId, batchId)
          else if (action === 'accept') result = await batch.accept(workId, batchId, input)
          else if (action === 'regenerate') result = await batch.regenerate(workId, batchId, input)
          else throw new WorkshopError('invalid-input', `未知批量动作：${action}`)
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
          const result = await batch.review(workId, chapterId, { revise: payload.revise !== false, instructions: optionalString(payload, 'instructions') })
          return { ok: true, value: result }
        }
        case 'startReview': {
          if (!review) throw new WorkshopError('not-ready', '审稿/改稿服务未加载。')
          const workId = requiredString(payload, 'workId', 'workId')
          const opened = await store.getWork(workId)
          const chapterId = typeof payload.chapterId === 'string' && payload.chapterId.trim() ? payload.chapterId.trim() : (opened.work.selectedChapterId || opened.chapters[0]?.id || '')
          const job = await review.start({
            workId, chapterId,
            action: payload.action === 'review' || payload.revise === false ? 'review' : 'revise',
            rounds: payload.rounds,
            instructions: optionalString(payload, 'instructions'),
            versionId: typeof payload.versionId === 'string' && payload.versionId.trim() ? payload.versionId.trim() : undefined,
            targetParagraphs: Array.isArray(payload.targetParagraphs) ? payload.targetParagraphs : [],
            preserveQuotes: Array.isArray(payload.preserveQuotes) ? payload.preserveQuotes : [],
          })
          return { ok: true, value: { job } }
        }
        case 'getReview': {
          const workId = requiredString(payload, 'workId', 'workId')
          const jobId = optionalString(payload, 'jobId')
          if (jobId) return { ok: true, value: { job: await review.getJob(workId, jobId) } }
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
          const result = await review.rewrite(workId, chapterId, { instructions: optionalString(payload, 'instructions'), targetChars: Number.isFinite(payload.targetChars) ? payload.targetChars : undefined })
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
          })
          return { ok: true, value: result }
        }
        case 'revokeKnowledge': {
          const workId = requiredString(payload, 'workId', 'workId')
          const feedbackId = requiredString(payload, 'feedbackId', 'feedbackId')
          return { ok: true, value: await feedback.revoke(workId, feedbackId) }
        }
        case 'dismissFeedback': {
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: { entry: await feedback.dismiss(workId, requiredString(payload, 'feedbackId', 'feedbackId')) } }
        }
        case 'listVersions': {
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: await versioning.listVersions(workId, optionalString(payload, 'chapterId') || undefined) }
        }
        case 'diffVersions': {
          const workId = requiredString(payload, 'workId', 'workId')
          return { ok: true, value: await versioning.diffVersions(workId, requiredString(payload, 'chapterId', 'chapterId'), optionalString(payload, 'from') || undefined, optionalString(payload, 'to') || undefined) }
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
          const result = await versioning.exportWork(workId, { format: payload.format === 'md' ? 'md' : 'txt', scope: payload.scope === 'original' ? 'original' : 'selected' })
          return { ok: true, value: result }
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
