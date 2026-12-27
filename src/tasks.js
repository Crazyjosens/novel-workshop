/**
 * V0.6-06 read-only task aggregation for the unified task center.
 *
 * This service never starts work, changes stored task records or adds a
 * scheduler. It reads the existing generation jobs, batches, analysis jobs and
 * review jobs, then reports the controls those services already support.
 */
const USAGE_FIELDS = ['inputTokens', 'outputTokens', 'totalTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens']
const STATUS_FILTERS = new Set(['all', 'running', 'failed', 'paused', 'done'])
const KIND_FILTERS = new Set(['all', 'generate', 'batch', 'analysis', 'review'])
const ACTIVE_STATES = new Set(['queued', 'running'])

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
    status: attempt.status || 'failed',
    provider: attempt.provider || '',
    model: attempt.model || '',
    usage: attempt.usage || null,
    error: normalizeError(attempt.error),
  }))
}

export function createTaskService({ store, analysis, batch, review }) {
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
    let allJobs = []
    const jobsById = new Map()
    try {
      allJobs = await store.listJobs(work.id, 20)
      for (const job of allJobs) jobsById.set(job.jobId, job)
    } catch (error) {
      warnings.push({ workId: work.id, workTitle: work.title || '', module: '生成任务', message: messageOf(error) })
    }

    // 1) Single writing / rewrite / trial jobs. Batch child jobs are represented
    // by their parent batch so the same work is not shown twice.
    for (const job of allJobs) {
      if (job.request?.batchId || job.batchId) continue
      if (!['chapter', 'snippet', 'trial'].includes(job.mode)) continue
      try {
        const draft = job.versionId ? draftSnapshot(chapterMap, job.chapterId, job.versionId) : null
        const savedDraft = draft?.complete ? draft : null
        const partialDraft = draft && !draft.complete ? draft : null
        const status = job.status || 'failed'
        const active = ACTIVE_STATES.has(status)
        const controls = []
        if (active) controls.push(control('stop', '停止生成'))
        else if ((status === 'failed' || status === 'cancelled') && job.request) controls.push(control('retry', '重试'))
        const target = Math.max(1, Number(job.request?.targetChars) || 300)
        const chars = Number(job.chars) || 0
        const stageLabel = status === 'queued' ? '等待模型'
          : status === 'running'
            ? ({ resolving: '准备资料与模型', fallback: '尝试备用模型', saving: '保存新版本', 'saving-partial': '保存已输出残稿' }[job.stage] || '生成中')
            : status === 'done' ? (job.mode === 'trial' ? '试写已保存' : '正文已保存')
              : status === 'cancelled' ? '已停止' : '生成失败'
        const modeLabel = job.mode === 'trial' ? '试写' : job.mode === 'snippet' ? '短段' : '写作'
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
            unit: 'chars', done: chars, total: target,
            percent: status === 'done' ? 100 : Math.min(95, Math.max(4, Math.round(chars / Math.max(1, target * 1.1) * 100))),
            label: `已接收 ${chars} 字 / 目标约 ${target} 字`,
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
          trialId: job.trialId || null,
          controls,
          artifactKey: [savedDraft?.versionId, partialDraft?.versionId, job.trialId, chars].join(':'),
        })
      } catch (error) {
        warnings.push({ workId: work.id, workTitle: work.title || '', module: '生成任务', message: `生成任务 ${job.jobId} 读取失败：${messageOf(error)}` })
      }
    }

    // 2) Batch writing.
    if (batch && typeof batch.listBatches === 'function' && typeof batch.state === 'function') {
      try {
        const list = await batch.listBatches(work.id, 100)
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
        const jobs = await analysis.listJobs(work.id, 8)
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
                ? { scope: 'summary', includeSummary: true, segmentChars: job.segmentChars || 3200 }
                : { scope: 'missing', includeSummary: true, segmentChars: job.segmentChars || 3200 },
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

    // 4) Review / revision jobs.
    if (review && typeof review.listJobs === 'function') {
      try {
        const jobs = await review.listJobs(work.id)
        for (const job of (jobs || []).slice(0, 8)) {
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
            const actionLabel = job.action === 'revise' ? '审稿改稿' : '只审不改'
            tasks.push({
              id: `review:${job.jobId}`,
              kind: 'review',
              kindLabel: '审稿',
              taskId: job.jobId,
              workId: work.id,
              workTitle: work.title || '',
              chapterId: job.chapterId || null,
              chapterTitle: titleOf(job.chapterId),
              title: `${titleOf(job.chapterId) || '未选择章节'} · ${actionLabel}`,
              status,
              bucket: bucketOf(status),
              statusLabel: status === 'queued' ? '排队中' : status === 'running' ? (job.action === 'revise' ? '改稿中' : '审稿中') : status === 'done' ? '已完成' : status === 'cancelled' ? '已停止' : '审稿失败',
              stage: status,
              stageLabel: status === 'queued' ? '等待开始' : status === 'running' ? `第 ${Math.max(1, currentRound)} / ${rounds} 轮` : status === 'done' ? '审稿完成' : status === 'cancelled' ? '已停止' : '审稿失败',
              step: status,
              progress: {
                unit: 'rounds', done: status === 'done' ? rounds : currentRound, total: rounds,
                percent: status === 'done' ? 100 : Math.round(currentRound / rounds * 100),
                label: `第 ${status === 'done' ? rounds : Math.max(1, currentRound)} / ${rounds} 轮`,
              },
              createdAt: taskTime(job.createdAt),
              startedAt: status === 'running' ? job.updatedAt || job.createdAt : null,
              updatedAt: taskTime(job.updatedAt, job.finishedAt, job.createdAt),
              finishedAt: job.finishedAt || null,
              error: normalizeError(job.error) || normalizeError(lastFailed?.error),
              issuesCount: Array.isArray(job.issues) ? job.issues.length : 0,
              savedVersionIds: Array.isArray(job.savedVersionIds) ? job.savedVersionIds : [],
              usage: sumUsage(history.map(item => item.usage)),
              actual: lastRouted?.route || null,
              attempts: history.slice(-6).map((item, index) => ({
                index: item.round ?? index + 1,
                role: 'primary',
                status: item.status === 'failed' ? 'failed' : 'done',
                provider: item.route?.provider || '',
                model: item.route?.model || '',
                usage: item.usage || null,
                error: normalizeError(item.error),
              })),
              savedDraft: latestDraft?.complete ? latestDraft : null,
              partialDraft: latestDraft && !latestDraft.complete ? latestDraft : null,
              trialId: null,
              reviewRequest: {
                action: job.action === 'revise' ? 'revise' : 'review',
                rounds: job.action === 'revise' ? rounds : 1,
                instructions: job.instructions || '',
                ...(job.startVersionId ? { versionId: job.startVersionId } : {}),
                targetParagraphs: Array.isArray(job.targetParagraphs) ? job.targetParagraphs : [],
                preserveQuotes: Array.isArray(job.preserveQuotes) ? job.preserveQuotes : [],
              },
              controls,
              artifactKey: [job.latestVersionId, currentRound, status].join(':'),
            })
          } catch (error) {
            warnings.push({ workId: work.id, workTitle: work.title || '', module: '审稿任务', message: `审稿任务 ${job.jobId} 读取失败：${messageOf(error)}` })
          }
        }
      } catch (error) {
        warnings.push({ workId: work.id, workTitle: work.title || '', module: '审稿任务', message: messageOf(error) })
      }
    }

    return { tasks, warnings }
  }

  async function list(input = {}) {
    const workId = typeof input.workId === 'string' && input.workId.trim() ? input.workId.trim() : ''
    const status = STATUS_FILTERS.has(input.status) ? input.status : 'all'
    const kind = KIND_FILTERS.has(input.kind) ? input.kind : 'all'
    const works = await store.listWorks()
    const selectedWorks = workId ? works.filter(work => work.id === workId) : works
    const tasks = []
    const warnings = []
    for (const work of selectedWorks) {
      const result = await workTasks(work)
      tasks.push(...result.tasks)
      warnings.push(...result.warnings)
    }
    tasks.sort((left, right) => String(right.updatedAt || right.createdAt).localeCompare(String(left.updatedAt || left.createdAt)))
    const byKind = kind === 'all' ? tasks : tasks.filter(task => task.kind === kind)
    const counts = { all: byKind.length, running: 0, failed: 0, paused: 0, done: 0 }
    for (const task of byKind) counts[task.bucket] = (counts[task.bucket] || 0) + 1
    const filtered = status === 'all' ? byKind : byKind.filter(task => task.bucket === status)
    const maxTasks = Math.max(1, Math.min(300, Number(input.limit) || 120))
    return {
      tasks: filtered.slice(0, maxTasks),
      total: filtered.length,
      truncated: filtered.length > maxTasks,
      counts,
      warnings,
      workId: workId || null,
      generatedAt: new Date().toISOString(),
    }
  }

  return { list }
}
