import { inspectChapter } from './chapter-flow.js'
import { WorkshopError, errorInfo } from './errors.js'
import { readService } from './dsh-compat.js'
import { resolveReviewAction } from './review.js'
import { comparisonInputFrom, learningQuestionsFor, specialLearningFor } from './learning-input.js'
import {
  asRecord, requiredString, optionalString, chapterMemoryPatch,
  contextPreviewFields, generationFields, practiceFieldsFrom, sampleFiltersFrom,
} from './entry-input.js'
import { contextPromptPreview } from './context.js'
import { readFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'

function toolWritingOptions(args) {
  const modelOverride = optionalString(args, 'modelOverride')
  return {
    knowledgeIds: Array.isArray(args.knowledgeIds) ? args.knowledgeIds : [],
    excludedKnowledgeIds: Array.isArray(args.excludedKnowledgeIds) ? args.excludedKnowledgeIds : [],
    overrideExceptionIds: Array.isArray(args.overrideExceptionIds) ? args.overrideExceptionIds : [],
    references: Array.isArray(args.references) ? args.references : [],
    ...(modelOverride ? { modelOverride } : {}),
  }
}

const OBJECT_OUTPUT = Object.freeze({ type: 'object', additionalProperties: true })

function objectSchema(properties, required = []) {
  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
    additionalProperties: false,
  }
}

const readId = { type: 'string', minLength: 1 }
const readPosition = { type: 'integer' }
export const chapterReadTool = {
  name: 'nw_read',
  description: '只读保存稿，不切章。默认选中稿，可指定 versionId（含 original）。offset=-1/1 读相邻章。tail 取末尾，或用 UTF-16 左闭右开 start/end；续读同一版本，勿将片段当全文。',
  parameters: objectSchema({
    workId: readId, chapterId: readId, versionId: readId, offset: { type: 'integer', enum: [-1, 0, 1] },
    start: readPosition, end: readPosition, tail: { type: 'integer', minimum: 1 },
  }, ['workId', 'chapterId']),
}

const REFERENCE_PARAM = {
  type: 'array',
  items: { type: 'object', additionalProperties: true },
  description: '仅本次任务的引用：便笺定位项 {kind:"note",workId,noteId} 或作者选定讨论摘录 {kind:"excerpt",id?,title,text,source?,role:"reference"|"requirement"}。按当前便笺实时读取；任务结束自动失效，取消=不要传，不删除便笺或提议。',
}

const MODEL_OVERRIDE_PARAM = {
  type: 'string',
  description: '仅本次手动覆盖模型路由的 provider/model；留空时跟随该任务阶段设置或 DSH 当前模型。不会改动已保存的阶段路由。',
}

const SAMPLE_FILTER_PARAMS = {
  chapterScope: { type: 'string', enum: ['all', 'chapter', 'range'], description: '章节范围：all / chapter / range。' },
  chapterId: { type: 'string', description: 'chapterScope=chapter 的章节 ID。' },
  fromChapterId: { type: 'string', description: '章节区间起点（含）。' },
  toChapterId: { type: 'string', description: '章节区间终点（含）。' },
  chapterIds: { type: 'array', items: { type: 'string' }, description: '可选：明确指定章节 ID 列表。' },
  decision: { type: 'string', enum: ['all', 'accepted', 'rejected', 'pending', 'neutral'], description: '选择结果。' },
  actor: { type: 'string', enum: ['all', 'author', 'ai'], description: '来源角色：作者或模型。' },
  source: { type: 'string', description: '可选：精确反馈来源，如 manual-edit、ai-revision、review-reject。' },
  status: { type: 'string', enum: ['all', 'open', 'learned', 'revoked', 'dismissed'], description: '反馈处理状态。' },
}

function practiceInputFromArgs(args = {}) {
  const out = practiceFieldsFrom(args)
  if (typeof args.modelOverride === 'string' && args.modelOverride.trim()) out.modelOverride = args.modelOverride
  return out
}

export async function contextPreviewResult(context, workId, built, includePrompt = true) {
  const log = await context.getLog(workId, { chapterId: built.summary.chapterId, latest: true })
  const lastUsed = (log.entries || []).find(entry => entry.chapterId === built.summary.chapterId) || null
  const { promptPreview, ...summary } = built.summary
  return {
    preview: summary,
    lastUsedForChapter: lastUsed,
    ...(log.warning ? { contextLogWarning: log.warning } : {}),
    ...(includePrompt === false ? {} : contextPromptPreview(built.prompt)),
    promptChars: built.prompt.length,
  }
}

export async function controlBatch(batch, payload) {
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
  return { workId, batchId, action, result }
}

function normalizeToolError(error) {
  if (!(error instanceof WorkshopError)) return error
  const wrapped = new Error(`${error.code}: ${error.message}`)
  wrapped.name = 'WorkshopError'
  wrapped.code = error.code
  wrapped.details = error.details
  wrapped.cause = error
  return wrapped
}

function makeTool({ name, description, parameters, execute, isConcurrencySafe }) {
  return {
    name,
    description,
    parameters,
    output: {
      schema: OBJECT_OUTPUT,
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    ...(typeof isConcurrencySafe === 'function' ? { isConcurrencySafe } : {}),
    async execute(args, exec) {
      try {
        const value = await execute(asRecord(args), exec || {})
        // Tool output must be lossless JSON: drop undefined/function values and
        // normalize anything an optional field may have left undefined.
        return value === undefined ? value : JSON.parse(JSON.stringify(value))
      } catch (error) {
        throw normalizeToolError(error)
      }
    },
  }
}

function briefChapter(chapter) {
  return {
    id: chapter.id,
    order: chapter.order,
    title: chapter.title,
    goal: chapter.goal || '',
    selectedVersionId: chapter.selectedVersionId || null,
    volumeId: chapter.volumeId || chapter.volume?.id || null,
    volume: chapter.volume || null,
    versionCount: (chapter.versions || []).length,
    hasOriginal: Boolean(chapter.original),
    originalWordCount: chapter.originalWordCount ?? null,
    versions: (chapter.versions || []).map(version => ({
      id: version.id,
      kind: version.kind,
      complete: version.complete !== false,
      chars: version.chars,
      wordCount: version.wordCount ?? null,
      source: version.source || '',
      createdAt: version.createdAt,
      ...(version.jobId ? { jobId: version.jobId } : {}),
      ...(version.route ? { route: version.route } : {}),
    })),
  }
}

function jobSummary(job, includeText = false) {
  if (!job) return null
  return {
    jobId: job.jobId,
    workId: job.workId,
    chapterId: job.chapterId,
    mode: job.mode,
    request: job.request,
    status: job.status,
    stage: job.stage,
    chars: job.chars,
    createdAt: job.createdAt,
    startedAt: job.startedAt || null,
    updatedAt: job.updatedAt,
    finishedAt: job.finishedAt || null,
    ...(job.batchId || job.request?.batchId ? { batchId: job.batchId || job.request?.batchId } : {}),
    attempts: job.attempts || [],
    actual: job.actual || null,
    usage: job.usage || null,
    error: job.error || null,
    versionId: job.versionId || null,
    savedVersionId: job.savedVersionId || null,
    ...(typeof job.selected === 'boolean' && (job.savedVersionId || job.versionId) ? { selected: job.selected } : {}),
    ...(job.selectedVersionId !== undefined ? { selectedVersionId: job.selectedVersionId || null } : {}),
    ...(job.selectionReason ? { selectionReason: job.selectionReason } : {}),
    ...(job.selectionSkipped === true ? { selectionSkipped: true } : {}),
    ...(Number.isFinite(job.newChars) ? { newChars: job.newChars } : {}),
    ...(Number.isFinite(job.anchorChars) ? { anchorChars: job.anchorChars } : {}),
    ...(job.baseVersionId !== undefined ? { baseVersionId: job.baseVersionId || null } : {}),
    ...(job.baseVersionKey ? { baseVersionKey: job.baseVersionKey } : {}),
    ...(job.baseSource ? { baseSource: job.baseSource } : {}),
    ...(Number.isFinite(job.baseChars) ? { baseChars: job.baseChars } : {}),
    ...(job.base ? { base: job.base } : {}),
    ...(job.candidateSetId ? { candidateSetId: job.candidateSetId } : {}),
    ...(Number.isFinite(job.candidateCount) ? { candidateCount: job.candidateCount } : {}),
    ...(job.scope ? { scope: job.scope } : {}),
    ...(Array.isArray(job.candidates) ? {
      candidates: job.candidates.map(item => ({
        index: item.index,
        versionId: item.versionId || null,
        status: item.status || '',
        complete: item.complete !== false,
        ...(Number.isFinite(item.chars) ? { chars: item.chars } : {}),
        ...(item.error ? { error: item.error } : {}),
        ...(typeof item.textPreview === 'string' ? { textPreview: item.textPreview.slice(0, 1200) } : {}),
      })),
    } : {}),
    ...(typeof job.complete === 'boolean' ? { complete: job.complete } : {}),
    trialId: job.trialId || null,
    ...(job.continueFromTrialId ? { continueFromTrialId: job.continueFromTrialId } : {}),
    ...(job.memory ? { memory: job.memory } : {}),
    ...(job.memoryIncomplete ? { memoryIncomplete: true } : {}),
    ...(job.context ? {
      context: {
        budget: job.context.budget,
        manifest: job.context.manifest,
        recentSummaries: job.context.recentSummaries,
        retrievedMemory: job.context.retrievedMemory,
        retrievedKnowledge: job.context.retrievedKnowledge,
        techniqueUsage: job.context.techniqueUsage,
        techniqueSelection: job.context.techniqueSelection,
        delivery: job.context.delivery,
        archiveTechniques: job.context.archiveTechniques,
        feedbackLessons: job.context.feedbackLessons,
        aliasExpansions: job.context.aliasExpansions,
        sourceTag: job.context.sourceTag,
      },
    } : {}),
    partialSaved: job.partialSaved === true,
    ...(job.saveError ? { saveError: job.saveError } : {}),
    ...(includeText ? { text: job.text || '' } : { textPreview: String(job.text || '').slice(0, 2000) }),
  }
}

/**
 * Keep formal memory aligned with the version a finished revision actually
 * saved. Never extract memory for a superseded selection or a non-revision job.
 */
export async function syncFinishedReviewMemory({ store, memory }, workId, job) {
  if (!store || !memory || !job || job.action !== 'revise' || job.status !== 'done') return null
  const saved = Array.isArray(job.savedVersionIds) ? job.savedVersionIds.filter(Boolean) : []
  const latest = job.latestVersionId || saved[saved.length - 1] || null
  if (!latest) return null
  try {
    const opened = await store.getWork(workId)
    const chapter = (opened.chapters || []).find(item => item.id === job.chapterId)
    if (!chapter || chapter.selectedVersionId !== latest) return { status: 'skipped', reason: 'selection-changed' }
    return await memory.maintainAfterSave({ workId, chapterId: job.chapterId, versionId: latest, kind: 'reviewed' })
  } catch (error) {
    return { status: 'failed', error: errorInfo(error) }
  }
}

export function watchFinishedReviewMemory({ store, memory, review }, workId, jobId) {
  if (!store || !memory || !review || typeof review.waitFor !== 'function' || !jobId) return
  Promise.resolve(review.waitFor(workId, jobId, { timeoutMs: 3600000 }))
    .then(finished => syncFinishedReviewMemory({ store, memory }, workId, finished))
    .catch(() => {})
}

/**
 * Register the native DSH tools. They use the same store and job runner as the
 * right-sidebar panel; no review, memory or budget approval gates are involved.
 */
export function registerNovelWorkshopTools(ctx, deps = {}) {
  const toolsService = deps.tools || readService(ctx, 'tools')
  if (!toolsService || typeof toolsService.register !== 'function') return []
  const { ready, store, runner, models, analysis, knowledge, blueprint, memory, context, batch, quality, feedback, review, versioning } = deps
  if (typeof ready !== 'function' || !store || !runner || !models || !analysis || !knowledge || !blueprint || !memory || !context || !batch || !quality || !feedback || !review || !versioning) {
    throw new Error('registerNovelWorkshopTools: ready/store/runner/models/analysis/knowledge/blueprint/memory/context/batch/quality/feedback/review/versioning are required')
  }
  const tools = createToolDefinitions(deps)
  for (const tool of tools) {
    const register = () => toolsService.register(tool)
    if (typeof ctx.effect === 'function') ctx.effect(register, `novel-workshop: agent tool ${tool.name}`)
    else register()
  }
  return tools.map(tool => tool.name)
}

// The stdio client uses only metadata. Execution stays inside the DSH host.
export function createToolDefinitions(deps = {}) {
  const { ready, store, runner, models, analysis, knowledge, blueprint, memory, context, batch, quality, feedback, review, versioning, notes = null, impact = null, practice = null } = deps
  const waitReady = async () => { await ready() }

  async function toolLearningQuestions(args) {
    let ids = Array.isArray(args.workIds) ? args.workIds : []
    if (typeof args.workId === 'string' && args.workId.trim()) ids = [args.workId.trim()]
    if (!ids.length) ids = (await store.listWorks()).map(work => work.id)
    return { questions: await learningQuestionsFor(feedback, ids) }
  }

  return [
    makeTool({
      name: 'nw_list_works',
      description: '列出小说工作室中的作品（id、书名、作者、类型、章节数、更新时间）。只读；用于找到 workId。',
      parameters: objectSchema({}),
      isConcurrencySafe: () => true,
      async execute() {
        await waitReady()
        return { works: await store.listWorks() }
      },
    }),
    makeTool({
      name: 'nw_create_work',
      description: '创建一部原创小说作品（至少生成第 1 章），可写入简单的故事要求、作品资料、首章标题和目标。创建前应已获得作者明确的创作意图；创建后可用 nw_open_work 读取。',
      parameters: objectSchema({
        title: { type: 'string', description: '书名，不能为空，最多 120 字符。' },
        author: { type: 'string', description: '作者名，可空。' },
        storyRequirements: { type: 'string', description: '简单的故事要求、灵感、题材或走向，可空。' },
        notes: { type: 'string', description: '作品资料、设定补充或素材备注，可空。' },
        synopsis: { type: 'string', description: '作品简介，可空。' },
        firstChapterTitle: { type: 'string', description: '第 1 章标题，默认“第1章”。' },
        goal: { type: 'string', description: '作者已确认的第 1 章简单目标，可空。' },
      }, ['title']),
      async execute(args) {
        await waitReady()
        const result = await store.createWork(args)
        return { work: result.work, chapter: briefChapter(result.chapters[0]) }
      },
    }),
    makeTool({
      name: 'nw_import_work',
      description: '导入一部已有小说：支持 TXT / Markdown / DOCX / EPUB。传入本地文件绝对路径 path，或直接传 text 文本。TXT/MD 自动识别章号、卷/部标题、编码（UTF-8 / UTF-16 / GB18030 / Big5，可显式指定 encoding）；DOCX/EPUB 只提取目录与文字（按 EPUB spine 顺序输出章节），原字体、图片、脚注等样式会损失，如需先看目录/样例可先用界面导入预览或先导出再导入。并识别原书内已有的卷纲/章纲/人物设定/世界观/作者资料。无法识别时返回警告与单章兜底，之后可在右侧“手动分卷分章”校正。原始文件字节与全文原文独立保存，永不改写。',
      parameters: objectSchema({
        title: { type: 'string', description: '书名，不能为空。' },
        author: { type: 'string', description: '原作者名，可空。' },
        path: { type: 'string', description: 'TXT/MD/DOCX/EPUB 的本地文件路径；与 text 二选一，path 优先。' },
        text: { type: 'string', description: '直接提供的 TXT/MD 文本；仅在未提供 path 时使用。' },
        fileName: { type: 'string', description: '直接提供 text 时的文件名，可空。' },
        purpose: { type: 'string', enum: ['write', 'learn', 'both'], description: '作品用途：续写 / 只供学徒学习 / 两者都要；只记录用途，不启动学习或写作。可空。' },
        format: { type: 'string', enum: ['txt', 'md', 'docx', 'epub'], description: '显式指定格式；省略时按扩展名或 Markdown 标题判断。' },
        encoding: { type: 'string', enum: ['auto', 'utf-8', 'gb18030', 'big5', 'utf-16le', 'utf-16be'], description: '显式指定文本编码；默认 auto 自动识别。原文件字节不变。' },
        storyRequirements: { type: 'string', description: '作者补充的续写/整理要求，可空。' },
        notes: { type: 'string', description: '作者附加资料，可空。' },
        synopsis: { type: 'string', description: '作品简介，可空。' },
      }, ['title']),
      async execute(args) {
        await waitReady()
        const result = await store.importWork(args)
        return {
          work: result.work,
          warnings: result.warnings,
          chapters: result.chapters.map(briefChapter),
          volumes: result.work.source?.volumes || [],
          materials: result.work.materials || { explicit: [], author: [] },
        }
      },
    }),
    makeTool({
      ...chapterReadTool,
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        return inspectChapter({ store, workId: requiredString(args, 'workId', 'workId') }, 'nw_read', args)
      },
    }),
    makeTool({
      name: 'nw_open_work',
      description: '打开作品并读取创作资料：作品元数据、故事要求/资料、章节列表、当前确认的章节目标，以及当前章节选中的候选版本或原文片段。只读上下文（可更新作品的当前选中章节）。回查前文请用不切章的 nw_read；可用 includeOriginal=true 读取导入原文而不是选中版本。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterId: { type: 'string', description: '章节 ID（如 ch_001，可先用 nw_list_works 后从返回中查看）；省略用作品当前章节。' },
        includeText: { type: 'boolean', description: '是否返回当前章节正文，默认 true。' },
        includeOriginal: { type: 'boolean', description: '是否改读导入原文，默认 false（读当前选中版本）。' },
        maxChars: { type: 'integer', description: '返回正文的最大字符数，默认 12000，范围 500–30000。' },
      }, ['workId']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const opened = await store.openWork(workId, typeof args.chapterId === 'string' && args.chapterId.trim() ? args.chapterId.trim() : undefined)
        const chapter = opened.chapters.find(item => item.id === (args.chapterId || opened.work.selectedChapterId)) || opened.chapters[0]
        if (!chapter) throw new WorkshopError('chapter-not-found', '作品没有章节。')
        const maxChars = Math.max(500, Math.min(30000, Number.isFinite(args.maxChars) ? Math.round(args.maxChars) : 12000))
        const includeText = args.includeText !== false
        const includeOriginal = args.includeOriginal === true
        let text = ''
        let selectedSource = ''
        let selectedVersionId = null
        if (includeText) {
          const read = await store.readChapterText(workId, chapter.id, includeOriginal ? { versionId: 'original' } : {})
          text = read.text || ''
          selectedSource = read.source
          selectedVersionId = read.versionId || null
        }
        return {
          work: opened.work,
          chapters: opened.chapters.map(briefChapter),
          chapter: briefChapter(chapter),
          selectedChapterId: chapter.id,
          analysisProgress: await (async () => {
            const progress = await analysis.getProgress(workId)
            return {
              counts: progress.counts, complete: progress.complete, analyzedChapters: progress.analyzedChapters,
              honestNote: progress.honestNote, summary: progress.summary, activeJobId: progress.activeJob?.jobId || null,
            }
          })(),
          ...(includeText ? {
            selectedSource,
            selectedVersionId,
            text: text.slice(0, maxChars),
            textChars: text.length,
            truncated: text.length > maxChars,
          } : {}),
        }
      },
    }),
    makeTool({
      name: 'nw_attach_outline',
      description: '为作品另附作者提供的纲要/卷纲/章纲/人物或世界观资料。资料按作者附加保存，不改写原文，也不冒充原书已有资料。接受 text 或本地文件路径 path。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        title: { type: 'string', description: '资料标题，例如“作者提供的卷纲”。' },
        kind: { type: 'string', enum: ['outline', 'volumeOutline', 'chapterOutline', 'characters', 'world', 'authorNotes'], description: '资料类型，默认 outline（总纲）。' },
        text: { type: 'string', description: '纲要或资料正文；与 path 二选一。' },
        path: { type: 'string', description: '本地 TXT/MD 文件路径；优先于 text。' },
      }, ['workId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        let body = optionalString(args, 'text')
        if (typeof args.path === 'string' && args.path.trim()) {
          const filePath = resolve(args.path.trim())
          const info = await stat(filePath)
          if (!info.isFile()) throw new WorkshopError('import-not-file', '资料路径不是文件。')
          if (info.size > 2 * 1024 * 1024) throw new WorkshopError('material-too-large', '纲要资料超过 2 MB，无法附加。')
          body = await readFile(filePath, 'utf8')
        }
        const result = await store.attachMaterial(workId, {
          title: optionalString(args, 'title'), kind: optionalString(args, 'kind'), text: body,
        })
        return { material: result.material, workId }
      },
    }),
    makeTool({
      name: 'nw_start_analysis',
      description: '启动或继续分批逐章拆书分析。scope=missing（默认）只处理待处理/失败/部分完成的章节，已有结果保留；scope=selected 重分析选定章（需 chapterIds）；scope=all 重分析全部章节；scope=summary 只按已处理章节重新汇总。长章会按场景/连续文本切片，每片完成即保存，整章状态如实记录。默认立即返回 jobId，可用 nw_get_analysis_progress 查看/续轮询；wait=true 等待本次完成。拆书使用“拆书”模型路由，不设预算门禁；取消时已保存结果保留。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        scope: { type: 'string', enum: ['missing', 'all', 'selected', 'summary'], description: '默认 missing；summary 只重新汇总。' },
        chapterIds: { type: 'array', items: { type: 'string' }, description: 'selected 重做这些章，missing 仅续做这些章的未完成部分。' },
        includeSummary: { type: 'boolean', description: '逐章完成后是否按卷汇总并生成作品档案，默认 true。' },
        segmentChars: { type: 'integer', description: '长章切片目标长度（字符），默认 3200，范围 800–12000。' },
        modelOverride: MODEL_OVERRIDE_PARAM,
        wait: { type: 'boolean', description: '是否等待本次任务完成，默认 false（立即返回 jobId，可稍后查进度）。' },
      }, ['workId']),
      async execute(args, exec) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const payload = {
          workId,
          ...(typeof args.scope === 'string' ? { scope: args.scope } : {}),
          ...(Array.isArray(args.chapterIds) ? { chapterIds: args.chapterIds } : {}),
          ...(args.includeSummary !== undefined ? { includeSummary: args.includeSummary !== false } : {}),
          ...(Number.isFinite(args.segmentChars) ? { segmentChars: args.segmentChars } : {}),
          ...(optionalString(args, 'modelOverride') ? { modelOverride: optionalString(args, 'modelOverride') } : {}),
        }
        const started = await analysis.start(payload)
        if (args.wait === true) {
          const finished = await analysis.waitFor(workId, started.jobId, { signal: exec?.signal })
          return { job: finished, progress: await analysis.getProgress(workId) }
        }
        return { job: started, progress: await analysis.getProgress(workId) }
      },
    }),
    makeTool({
      name: 'nw_get_analysis_progress',
      description: '读取作品的拆书进度：每章是已处理/待处理/失败、片段完成数、错误、当前任务阶段与用量、汇总是否过期，并给出如实的覆盖说明（未处理章节不参与汇总，不能视为已读完全书）。也可读取指定章节的逐章分析详情。只读。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterId: { type: 'string', description: '可选：同时返回该章的逐章分析详情。' },
      }, ['workId']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const progress = await analysis.getProgress(workId)
        const out = { progress }
        if (typeof args.chapterId === 'string' && args.chapterId.trim()) {
          out.chapterAnalysis = await analysis.readChapterRecord(workId, args.chapterId.trim())
          if (!out.chapterAnalysis) out.chapterAnalysisNote = '该章节还没有逐章分析。'
        }
        return out
      },
    }),
    makeTool({
      name: 'nw_cancel_analysis',
      description: '停止当前正在进行的拆书/汇总任务。已保存的逐章结果与已完成片段会保留，未完成的章节可之后用 scope=missing 续做。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        jobId: { type: 'string', description: '可选任务 ID；省略则停止该作品当前任务。' },
      }, ['workId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        let job
        if (typeof args.jobId === 'string' && args.jobId.trim()) job = await analysis.cancel(workId, args.jobId.trim())
        else job = await analysis.cancelActive(workId)
        return { job: job || null, progress: await analysis.getProgress(workId) }
      },
    }),
    makeTool({
      name: 'nw_read_work_archive',
      description: '读取作品专属分析档案：覆盖情况、逐章索引、分卷汇总、作品总纲、人物/情节/世界设定、伏笔/时间线、作者文风与独到手法、AI 推断或原书/作者纲要（带 origin 标记）、作者修订。可附 chapterId 读取逐章分析详情。档案只基于已处理章节，未处理的章节不会冒称已读。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterId: { type: 'string', description: '可选：读取该章的逐章分析详情。' },
        includeDeepReads: { type: 'boolean', description: '是否包含专项精读列表，默认 true。' },
      }, ['workId']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        return await analysis.getArchive(workId, {
          ...(typeof args.chapterId === 'string' && args.chapterId.trim() ? { chapterId: args.chapterId.trim() } : {}),
          includeDeepReads: args.includeDeepReads !== false,
        })
      },
    }),
    makeTool({
      name: 'nw_search_archive',
      description: '在作品档案与逐章分析中检索角色、事件、设定、伏笔、文风或技法关键词，返回命中的档案条目与章节（含摘要、证据引文、覆盖说明），用于回答作者对原书的具体问题。只读。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        query: { type: 'string', description: '人物名、事件、设定、技法或主题关键词。' },
        limit: { type: 'integer', description: '最多返回条目，默认 8。' },
      }, ['workId', 'query']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        return await analysis.searchArchive(requiredString(args, 'workId', 'workId'), requiredString(args, 'query', 'query'), {
          limit: Number.isFinite(args.limit) ? args.limit : undefined,
        })
      },
    }),
    makeTool({
      name: 'nw_deep_read',
      description: '对精彩章节、作者指定场景或某个主题做专项精读。给定 chapterId（可加 segmentId）精读该章/片段；只给 topic 时先在已保存原文与逐章分析里检索相关章节再精读。输出为何有效、机制、如何复用步骤、适用范围、反例/风险与逐条原文证据；证据会回查原文并标注 verified。结果存入作品档案。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        modelOverride: MODEL_OVERRIDE_PARAM,
        topic: { type: 'string', description: '主题或关注的问题，例如“悬念如何逐层收紧”。' },
        chapterId: { type: 'string', description: '可选：聚焦章节 ID。' },
        segmentId: { type: 'string', description: '可选：聚焦该章的分析片段 ID（如 s2），需同时给 chapterId。' },
      }, ['workId']),
      async execute(args, exec) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const result = await analysis.deepRead({
          workId, modelOverride: optionalString(args, 'modelOverride') || undefined,
          topic: optionalString(args, 'topic'),
          chapterId: optionalString(args, 'chapterId'),
          segmentId: optionalString(args, 'segmentId'),
          signal: exec?.signal,
        })
        const progress = await analysis.getProgress(workId)
        return { deepRead: result, coverageNote: progress.honestNote }
      },
    }),
    makeTool({
      name: 'nw_get_learning_questions',
      description: '从作者反馈里整理可选的学徒专项学习问题（B5/07）：聚合作者亲改、退回理由、明确评价与评分，按维度归组并附关联段落和反例；单次退稿、未选中的备选稿、模型自评或待确认改稿不能单独构成薄弱证据。只读，不调用模型；返回 evidenceCount 与 sufficient，不足时如实标注，可由作者另自拟问题。',
      parameters: objectSchema({
        workId: { type: 'string', description: '可选：只取这一部作品的作者反馈。' },
        workIds: { type: 'array', items: { type: 'string' }, description: '可选：合并这些作品的反馈；与 workId 都不给时汇总全部作品。' },
      }),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        return await toolLearningQuestions(args)
      },
    }),
    makeTool({
      name: 'nw_special_learning',
      description: '学徒专项学习（B5/07）：action=get 读取指定作品真实覆盖、待学/已学/失败/暂停目标与建议问题；action=queue 把指定作品/章节/选区（可未保存草稿，保留草稿身份）与问题、维度加入待学，不调用模型；action=start 仅在作者明确要求后开始或续学未完成目标，只补充缺口、已学同范围不重复，仅调用拆书路由；action=cancel 暂停当前专项任务，已完成结果保留可续学；action=questions 从作者反馈聚合可选问题。分析结果区分值得学/有条件/普通/缺陷/不涉及/看不准，意图推断标注推测；普通与缺陷不进入正面推荐。',
      parameters: objectSchema({
        action: { type: 'string', enum: ['get', 'queue', 'start', 'cancel', 'questions'], description: '操作。' },
        workId: { type: 'string', description: '作品 ID（get/queue/start/cancel 必填；questions 可选）。' },
        workIds: { type: 'array', items: { type: 'string' }, description: 'action=questions 时可合并的作品 ID。' },
        chapterId: { type: 'string', description: 'queue 必填：章节 ID。' },
        question: { type: 'string', description: 'queue 必填：学习问题或关注点。' },
        dimension: { type: 'string', description: '学习维度，如 对白 / 人物 / 伏笔 / 节奏 等，默认其他。' },
        versionId: { type: 'string', description: '来源版本号或 original；未保存草稿不要伪造版本。' },
        versionLabel: { type: 'string', description: '来源版本的可读标签，可空。' },
        source: { type: 'string', enum: ['original', 'version', 'draft', 'empty'], description: '来源类型，可空。' },
        dirty: { type: 'boolean', description: '是否未保存草稿。' },
        selectionText: { type: 'string', description: '选中的片段文字（草稿或选区）；留空表示整章。' },
        segmentId: { type: 'string', description: '可选：章节内片段 ID（如 s2）。' },
        locatorStart: { type: 'integer', description: '可选：选区起始字符偏移。' },
        locatorEnd: { type: 'integer', description: '可选：选区结束字符偏移。' },
        locator: { type: 'object', additionalProperties: true, description: '可选：编辑器选区定位对象（anchor/head）。' },
        targetIds: { type: 'array', items: { type: 'string' }, description: 'start 时限定目标 ID；省略则补所有待学/暂停/失败缺口。' },
        force: { type: 'boolean', description: 'start 时是否强制重拆已完成同范围目标，默认 false。' },
        jobId: { type: 'string', description: 'cancel 时可指定专项任务 ID；省略停当前专项任务。' },
      }, ['action']),
      async execute(args) {
        await waitReady()
        const action = requiredString(args, 'action', 'action')
        if (action === 'questions') {
          return await toolLearningQuestions(args)
        }
        const workId = requiredString(args, 'workId', 'workId')
        if (action === 'get') {
          return await specialLearningFor({ analysis, feedback }, workId)
        }
        if (action === 'queue') {
          const locator = args.locator && typeof args.locator === 'object' && !Array.isArray(args.locator) ? args.locator : null
          const result = await analysis.queueSpecialLearning({
            workId,
            chapterId: requiredString(args, 'chapterId', 'chapterId'),
            question: requiredString(args, 'question', 'question'),
            dimension: optionalString(args, 'dimension').trim() || '其他',
            ...(typeof args.versionId === 'string' ? { versionId: args.versionId } : {}),
            ...(typeof args.versionLabel === 'string' ? { versionLabel: args.versionLabel } : {}),
            ...(typeof args.source === 'string' ? { source: args.source } : {}),
            ...(args.dirty !== undefined ? { dirty: args.dirty === true } : {}),
            ...(typeof args.selectionText === 'string' ? { selectionText: args.selectionText } : {}),
            ...(typeof args.segmentId === 'string' ? { segmentId: args.segmentId } : {}),
            ...(locator ? { locator } : {}),
            ...(Number.isFinite(args.locatorStart) ? { locatorStart: args.locatorStart } : {}),
            ...(Number.isFinite(args.locatorEnd) ? { locatorEnd: args.locatorEnd } : {}),
          })
          return {
            target: result?.target || result,
            learning: await analysis.getSpecialLearning(workId),
          }
        }
        if (action === 'start') {
          const job = await analysis.startSpecialLearning({
            workId,
            ...(Array.isArray(args.targetIds) ? { targetIds: args.targetIds } : {}),
            ...(args.force === true ? { force: true } : {}),
          })
          return { job, learning: await analysis.getSpecialLearning(workId) }
        }
        if (action === 'cancel') {
          const jobId = optionalString(args, 'jobId').trim()
          const job = await analysis.cancelSpecialLearning(workId, jobId || undefined)
          return { job: job || null, learning: await analysis.getSpecialLearning(workId) }
        }
        throw new WorkshopError('invalid-input', 'action 只能是 get / queue / start / cancel / questions。')
      },
    }),
    makeTool({
      name: 'nw_compare_books',
      description: '学徒多书比较（B5/08）：给定至少两部作品、同一学习问题与维度，读取已有档案与第 07 轮已学专项结果（不自动补拆、不调用模型），逐书列出触发条件、具体做法、叙事效果、例外、叙事选择（目标/读者已知/说出或省去/后果，未覆盖标未知）与原文证据，覆盖不足如实说明。合并时保留不同路径（如沉默拒绝与条件拒绝）并生成不带参考书专名、事件或原句的通用待筛选候选；候选仅返回，不自动启用、不写入正式设定。',
      parameters: objectSchema({
        workIds: { type: 'array', items: { type: 'string' }, description: '至少两部作品 ID。' },
        question: { type: 'string', description: '同一学习问题，例如“人物如何拒绝请求”。' },
        dimension: { type: 'string', description: '维度，如 对白 / 伏笔 / 人物 等，默认其他。' },
        scope: {
          type: 'object', additionalProperties: true,
          description: '范围：{includeArchives?:boolean, includeSpecial?:boolean, chapterIds?:string[]}，默认读取已有档案和已学专项；不会自动补拆。',
        },
      }, ['workIds', 'question']),
      async execute(args) {
        await waitReady()
        if (!knowledge || typeof knowledge.compareBooks !== 'function') throw new WorkshopError('not-ready', '多书比较服务未加载。')
        const input = await comparisonInputFrom({ store, analysis }, args)
        const comparison = await knowledge.compareBooks(input)
        return { comparison }
      },
    }),
    makeTool({
      name: 'nw_update_archive',
      description: '保存作者对分析档案的逐项修订（仅在作者明确要求/确认后使用）。编辑条目：section + itemId + patch；新增条目：section + add；删除条目：section + remove（条目 id）；修改总纲/文风等字段：fields（如 overview.premise、style.dialogue）。修订单独保存并在重新汇总后继续保留。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        section: { type: 'string', enum: ['volumes', 'chapterIndex', 'characters', 'plots', 'world', 'threads', 'timeline', 'techniques', 'generalTechniques'], description: '条目分区。' },
        itemId: { type: 'string', description: '要修改的条目 ID（编辑时用）。' },
        patch: { type: 'object', additionalProperties: true, description: '要合并到条目的字段。' },
        add: { type: 'object', additionalProperties: true, description: '要新增的条目。' },
        remove: { type: 'string', description: '要删除的条目 ID。' },
        fields: { type: 'object', additionalProperties: true, description: '要修改的总纲/文风字段路径到值。' },
      }, ['workId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const result = await analysis.updateArchive(workId, args)
        return { summary: result.summary, message: '修订已保存；重新汇总后这些修订仍会覆盖 AI 原稿。' }
      },
    }),
    makeTool({
      name: 'nw_search_knowledge',
      description: '搜索/整理学徒知识：可跨作品通用技法库与作品专属条目。带 workId 时返回该作品条目 + 通用库；不带 workId 时只返回跨作品通用库（书内具体事实不会默认跨书）。支持 query、维度、收藏、评分、状态筛选。每条含名称、维度、做法、适用场景、效果/理由、例外、来源书章段、作者评价/评分。',
      parameters: objectSchema({
        query: { type: 'string', description: '关键词或主题，可空。' },
        workId: { type: 'string', description: '可选：包含该作品专属条目。' },
        scope: { type: 'string', enum: ['work', 'general'], description: '可选：只看作品专属或通用库。' },
        dimension: { type: 'string', description: '可选：维度筛选。' },
        status: { type: 'string', enum: ['candidate', 'active', 'disabled'], description: '可选：状态筛选。' },
        favorite: { type: 'boolean', description: '可选：只看收藏。' },
        minRating: { type: 'number', description: '可选：最低评分（0–5）。' },
        includeDisabled: { type: 'boolean', description: '是否包含已停用条目，默认 false。' },
        limit: { type: 'integer', description: '最多返回条目，默认 20。' },
      }),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        const items = await knowledge.search({
          query: optionalString(args, 'query'),
          ...(typeof args.workId === 'string' && args.workId.trim() ? { workId: args.workId.trim() } : {}),
          ...(typeof args.scope === 'string' ? { scope: args.scope } : {}),
          ...(typeof args.dimension === 'string' && args.dimension.trim() ? { dimension: args.dimension.trim() } : {}),
          ...(typeof args.status === 'string' ? { status: args.status } : {}),
          ...(args.favorite === true ? { favorite: true } : {}),
          ...(Number.isFinite(args.minRating) ? { minRating: args.minRating } : {}),
          ...(args.includeDisabled === true ? { includeDisabled: true } : {}),
          ...(Number.isFinite(args.limit) ? { limit: args.limit } : {}),
        })
        return { items, count: items.length, note: '通用库只保存可跨书复用的写作技法，原始事实/设定不在此列；作品专属条目需带 workId 查看。' }
      },
    }),
    makeTool({
      name: 'nw_save_knowledge',
      description: '新增或编辑学徒知识条目（仅在作者明确要求/确认后使用）。不带 id 为新增；带 id 为编辑并标为作者修订。包含名称、维度、做法、适用场景、效果/理由、例外、来源、作者评价/评分/收藏/状态。通用条目不应写入某本书的具体事实。',
      parameters: objectSchema({
        id: { type: 'string', description: '已有条目 ID；省略为新增。' },
        name: { type: 'string', description: '名称。' },
        dimension: { type: 'string', description: '维度，如 情节/人物/对白/节奏/结构/文风。' },
        practice: { type: 'string', description: '做法。' },
        whenToUse: { type: 'string', description: '适用场景。' },
        effect: { type: 'string', description: '效果 / 理由。' },
        exceptions: { type: 'string', description: '例外 / 反例。' },
        genres: { type: 'array', items: { type: 'string' }, description: '可选：适用题材范围，例如 都市奇幻 / 悬疑；留空表示不限题材。' },
        conflictGroup: { type: 'string', description: '可选：互斥写法分组；同组同级冲突时不会自动同时发给模型。' },
        authorNote: { type: 'string', description: '作者评价 / 批注。' },
        text: { type: 'string', description: '作者评价 / 批注的别名。' },
        source: { type: 'object', additionalProperties: true, description: '来源：workId / workTitle / chapterId / chapterTitle / segmentId / quote / note。' },
        scope: { type: 'string', enum: ['work', 'general'], description: 'work=作品专属；general=跨作品通用。' },
        workId: { type: 'string', description: '作品 ID（作品专属时）。' },
        workTitle: { type: 'string', description: '作品名（作品专属时）。' },
        status: { type: 'string', enum: ['candidate', 'active', 'disabled'], description: '候选 / 启用 / 停用。' },
        favorite: { type: 'boolean', description: '是否收藏。' },
        rating: { type: 'number', description: '评分 0–5。' },
      }),
      async execute(args) {
        await waitReady()
        const payload = { ...args }
        if (typeof args.text === 'string' && args.authorNote === undefined) payload.authorNote = args.text
        delete payload.text
        const item = await knowledge.save(payload)
        return { item }
      },
    }),
    makeTool({
      name: 'nw_manage_knowledge',
      description: '管理一条学徒知识：启用（作者筛选通过）、停用、收藏/取消收藏、评分或删除。删除自动学习条目后不会在同作品再汇总时自动复活。',
      parameters: objectSchema({
        id: { type: 'string', description: '知识条目 ID。' },
        action: { type: 'string', enum: ['enable', 'disable', 'favorite', 'unfavorite', 'rate', 'delete'], description: '操作。' },
        rating: { type: 'number', description: 'action=rate 时的 0–5 评分。' },
      }, ['id', 'action']),
      async execute(args) {
        await waitReady()
        const result = await knowledge.manage(requiredString(args, 'id', 'id'), requiredString(args, 'action', 'action'), {
          rating: Number.isFinite(args.rating) ? args.rating : undefined,
        })
        return { result }
      },
    }),
    makeTool({
      name: 'nw_update_work',
      description: '更新作品的资料字段（书名、作者、简介、故事要求、作品资料/备注）。只传需要改的字段；仅保存作者明确确认的内容。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        title: { type: 'string' },
        author: { type: 'string' },
        synopsis: { type: 'string' },
        storyRequirements: { type: 'string' },
        notes: { type: 'string' },
      }, ['workId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const patch = {}
        for (const key of ['title', 'author', 'synopsis', 'storyRequirements', 'notes']) {
          if (Object.prototype.hasOwnProperty.call(args, key)) patch[key] = optionalString(args, key)
        }
        const result = await store.updateWork(workId, patch)
        return { work: result.work }
      },
    }),
    makeTool({
      name: 'nw_add_chapter',
      description: '在作品末尾新增一个章节，可带简单章节标题、目标和目标卷。用于作者要求扩写/增加章节时。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        title: { type: 'string', description: '章节标题，省略时为“第N章”。' },
        goal: { type: 'string', description: '章节目标，可空。' },
        volumeId: { type: 'string', description: '目标卷 ID；省略或空字符串表示未分卷。' },
      }, ['workId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const volumeId = args.volumeId === null || args.volumeId === '' ? null
          : (typeof args.volumeId === 'string' ? args.volumeId : undefined)
        const result = await store.addChapter(workId, { title: optionalString(args, 'title'), goal: optionalString(args, 'goal'), volumeId })
        return { chapter: briefChapter(result.chapter), chapterCount: result.chapters.length, selectedChapterId: result.work.selectedChapterId }
      },
    }),
    makeTool({
      name: 'nw_save_chapter_goal',
      description: '保存作者在当前对话中明确确认的简单章节目标，供后续短片段/章节候选使用。只保存目标，不写正文、不触发模型；传空字符串表示清空目标。未获作者确认时不要代替作者定目标。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterId: { type: 'string', description: '章节 ID，如 ch_001；省略则用作品当前章节。' },
        goal: { type: 'string', description: '作者已确认的章节目标。' },
      }, ['workId', 'goal']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const opened = await store.getWork(workId)
        const chapterId = typeof args.chapterId === 'string' && args.chapterId.trim() ? args.chapterId.trim() : opened.work.selectedChapterId
        const result = await store.saveChapterGoal(workId, chapterId, optionalString(args, 'goal'))
        return { chapter: briefChapter(result.chapter), workId }
      },
    }),
    makeTool({
      name: 'nw_read_blueprint',
      description: '读取作品的统一创作蓝图（阶段 03）：正式/已确认的创作定位、主题、读者体验、主角追求、核心矛盾、世界观、人物、总纲、分卷、章纲，作者批准范围与关键约束，待确认/已处理提议，讨论记录和试写版本；同时附上拆书档案与覆盖说明。续写模式还会返回 recentOriginal（最近几章原文结尾），原创模式据此继续逐轮追问。只读，开始续写/原创讨论、拟提议、确认章纲、试写或生成前先调用。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        includeTrialText: { type: 'boolean', description: '是否返回试写正文全文，默认 true；false 时只给预览。' },
        recentChapters: { type: 'integer', description: '续写模式返回最近多少个原文章节的结尾，默认 3，范围 0–6。' },
      }, ['workId']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const state = await blueprint.getState(workId, { includeTrialText: args.includeTrialText !== false, trialLimit: 20 })
        const { work, chapters, ...rest } = state
        let archive = null
        let progress = null
        try {
          const [archived, currentProgress] = await Promise.all([
            analysis.getArchive(workId, { includeDeepReads: false }),
            analysis.getProgress(workId),
          ])
          progress = {
            counts: currentProgress.counts, complete: currentProgress.complete,
            analyzedChapters: currentProgress.analyzedChapters, honestNote: currentProgress.honestNote,
            summary: currentProgress.summary,
          }
          archive = {
            honestNote: archived.honestNote || '',
            summary: archived.summary || null,
          }
        } catch (error) {
          progress = { error: error instanceof WorkshopError ? error.message : String(error) }
        }
        const recentCount = Math.max(0, Math.min(6, Number.isFinite(args.recentChapters) ? Math.round(args.recentChapters) : 3))
        const recentOriginal = []
        if (work.kind === 'imported' && recentCount > 0) {
          const originals = chapters.filter(chapter => chapter.original).slice(-recentCount)
          for (const chapter of originals) {
            try {
              const read = await store.readChapterText(workId, chapter.id, { versionId: 'original' })
              const body = String(read.text || '')
              recentOriginal.push({
                chapterId: chapter.id, title: chapter.title, chars: body.length,
                truncated: body.length > 2200, note: body.length > 2200 ? '仅返回原文结尾 2200 字' : '',
                text: body.slice(-2200),
              })
            } catch {}
          }
        }
        return {
          work,
          chapters: chapters.map(briefChapter),
          ...rest,
          analysisProgress: progress,
          archive,
          ...(work.kind === 'imported' ? { recentOriginal } : {}),
        }
      },
    }),
    makeTool({
      name: 'nw_propose_blueprint',
      description: '创建或修改一条待确认的创作蓝图提议。提议只写入 proposals（待确认），绝不改正式资料；在对话中向作者清楚展示提议标题、理由、后果与关键内容，作者同意后再用 nw_resolve_proposal action=accept 写入正式资料。可一次提出多个不同方向供作者选择，但只把作者已选定的结论写进 changes；未选方案不得通过提议、摘要或其它资料带入。传入 proposalId 可编辑仍待确认的提议。changes 可包含：mode（original/continuation）；positioning（genre,targetReaders,tone,themes,readerExperience,protagonistPursuit,coreConflict,endingTendency,logline,notes）；world（setting,rules,locations,factions,abilities,items,history,notes，以及可选 custom 自定义分类数组，每项 {title,content}）；outline（logline,mainline,ending,plannedChapters,remainingChapters,notes）；characters（完整人物数组，每项：name,role,identity,desire,need,fear,flaw,arc,voice,secrets,relationships,notes）；volumes（完整分卷数组：title,order,startChapter,endChapter,summary,conflict,arc,ending）；chapters（按 chapterId 合并的章纲数组：title,summary,goal,action,motivation,conflict,causality,relationships,readerKnown,deferredReveal,continuity,constraints,calmChapter,notes）。positioning/world/outline 按字段合并，characters/volumes 整体替换，chapters 按章逐字段合并。每次只修改需要确认的部分；已确认资料的重大修改也必须走提议，由作者决定。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        proposalId: { type: 'string', description: '可选：编辑仍待确认的提议 ID；省略则新建提议。' },
        title: { type: 'string', description: '提议标题；新建时必填。' },
        kind: { type: 'string', enum: ['direction', 'blueprint', 'chapter'], description: '提议类型：direction=总体方向/多选方向，blueprint=设定/人物/总纲/卷纲，chapter=章纲。' },
        summary: { type: 'string', description: '提议内容摘要，写给作者看。' },
        rationale: { type: 'string', description: '为什么这样建议。' },
        consequences: { type: 'string', description: '采用后的后果、代价或需要同步改变的地方。' },
        changes: { type: 'object', additionalProperties: true, description: '要写入正式资料的变更内容；结构见工具说明。' },
        knowledgeIds: { type: 'array', items: { type: 'string' }, description: '可选：作者决定采用的相关学徒知识 ID。' },
        questions: { type: 'array', items: { type: 'string' }, description: '可选：仍待作者回答的问题。' },
      }, ['workId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const payload = { ...args }
        delete payload.workId
        const result = await blueprint.propose(workId, payload)
        return {
          proposal: result.proposal,
          blueprint: result.blueprint,
          note: '这是待确认提议，正式资料尚未改变。请在对话中说明理由与后果；作者同意后调用 nw_resolve_proposal action=accept。',
        }
      },
    }),
    makeTool({
      name: 'nw_resolve_proposal',
      description: '接受或拒绝一条待确认提议。只有当作者在当前对话中明确同意该提议（自然表达即可，不要求口令）时才用 action=accept；接受后把提议变更写入正式资料。作者不同意时用 action=reject，保留提议与讨论记录，不改正式资料。若正式资料在提议创建后被作者手动修改，会返回 proposal-conflict 而不覆盖，请重新读取并修订或新建提议。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        proposalId: { type: 'string', description: '提议 ID（prop_...）。' },
        action: { type: 'string', enum: ['accept', 'reject'], description: 'accept=作者已同意，写入正式资料；reject=作者未同意。' },
        note: { type: 'string', description: '作者决定或理由，可空。' },
      }, ['workId', 'proposalId', 'action']),
      async execute(args) {
        await waitReady()
        const result = await blueprint.resolve(
          requiredString(args, 'workId', 'workId'),
          requiredString(args, 'proposalId', 'proposalId'),
          { action: requiredString(args, 'action', 'action'), note: optionalString(args, 'note') },
        )
        return result
      },
    }),
    makeTool({
      name: 'nw_record_discussion',
      description: '把本轮续写/原创讨论写入作品讨论记录：作者回答或原话、AI 摘要、本轮少量高价值追问、指出的矛盾/取舍、推荐的学徒技法及作者决定。只记录本轮真实对话与作者已确认的结论，不编造作者没说过的话；未获作者选择的两案不得写进摘要。用于下一轮或下次对话接着讨论。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        mode: { type: 'string', enum: ['original', 'continuation'], description: '讨论模式。' },
        authorMessage: { type: 'string', description: '作者本轮回答或原话摘要。' },
        assistantSummary: { type: 'string', description: 'AI 本轮分析、建议与取舍摘要。' },
        questions: {
          type: 'array',
          items: objectSchema({ question: { type: 'string' }, why: { type: 'string' } }, ['question']),
          description: '本轮留给作者的高价值问题（建议每次 1–3 个）。',
        },
        observations: { type: 'array', items: { type: 'string' }, description: '指出的矛盾、机会或约束。' },
        tradeoffs: { type: 'array', items: { type: 'string' }, description: '不同选择的后果。' },
        knowledgeSuggestions: {
          type: 'array',
          items: objectSchema({
            knowledgeId: { type: 'string' }, name: { type: 'string' }, reason: { type: 'string' },
            decision: { type: 'string', enum: ['recommended', 'adopted', 'declined'] },
          }, ['name']),
          description: '推荐或采用/拒绝的学徒技法。',
        },
      }, ['workId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const payload = { ...args }
        delete payload.workId
        return { discussion: await blueprint.recordDiscussion(workId, payload) }
      },
    }),
    makeTool({
      name: 'nw_search_notes',
      description: '跨作品检索独立灵感便笺（只读）：可按作品、分类、资料类型、标签和关键词筛选，返回 noteId、workId、标题、正文预览、关联选段及来源，供选择本次引用。便笺不进入正式设定或学徒库；本工具不联网、不写资料、不调用模型。',
      parameters: objectSchema({
        workId: { type: 'string', description: '可选：只看某作品；省略检索通用范围对应的全部便笺。' },
        query: { type: 'string', description: '关键词，可空。' },
        category: { type: 'string', description: '便笺分类，可空。' },
        materialType: { type: 'string', enum: ['inspiration', 'dialogue', 'character-archetype', 'plot', 'image', 'reality'], description: '资料类型，可空。' },
        tag: { type: 'string', description: '标签，可空。' },
        limit: { type: 'integer', description: '最多返回条数，默认 20，范围 1–50。' },
      }, []),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        if (!notes || typeof notes.listAll !== 'function') throw new WorkshopError('not-ready', '灵感便笺服务未加载。')
        const result = await notes.listAll({
          workId: optionalString(args, 'workId'),
          query: optionalString(args, 'query'),
          category: optionalString(args, 'category'),
          materialType: optionalString(args, 'materialType'),
          tag: optionalString(args, 'tag'),
        })
        const limit = Math.max(1, Math.min(50, Number.isFinite(args.limit) ? Math.round(args.limit) : 20))
        return {
          ...result,
          items: result.items.slice(0, limit).map(item => ({
            ...item,
            text: String(item.text || '').slice(0, 1200),
            quote: String(item.quote || '').slice(0, 500),
          })),
          returned: Math.min(result.items.length, limit),
        }
      },
    }),
    makeTool({
      name: 'nw_parse_discussion_return',
      description: '只读解析作者从 DSH 讨论主动复制/带回的回复，供作者选择方向：识别方案甲/乙、方向A/B、选项1/2等分区，不写文件、不调用模型、不读取或监听宿主聊天、不覆盖原输入。宿主没有可核实读取接口时由作者粘贴即可；解析结果不是提议或批准。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        text: { type: 'string', description: '作者主动带回的讨论原文；不要传未经作者选择的整段无关聊天。' },
        source: { type: 'object', additionalProperties: true, description: '可选来源说明（label/sessionId 等，仅作为出处）。' },
      }, ['workId', 'text']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        return await blueprint.parseDiscussionReturn(workId, {
          text: optionalString(args, 'text'),
          ...(args.source && typeof args.source === 'object' && !Array.isArray(args.source) ? { source: args.source } : {}),
        })
      },
    }),
    makeTool({
      name: 'nw_apply_discussion_return',
      description: '仅按作者明确选定的一个讨论方向回填：先校验 selectedOptionId 在带回回复中唯一命中，再将选中结论（作者可编辑为 conclusion）存为灵感便笺、本次要求、待确认章纲草案或人物变更提议。destination=note 写独立便笺；requirement 仅返回本次任务引用不落盘；chapter-outline/character-change 只产生 pending 提议，nw_resolve_proposal 接受前正式设定不变。未选方向不会写入提议、便笺、记忆或学徒库；不能自动同意提议。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        replyText: { type: 'string', description: '作者主动带回的讨论原文。' },
        selectedOptionId: { type: 'string', description: 'nw_parse_discussion_return 返回、且作者明确选中的一个选项 ID。' },
        conclusion: { type: 'string', description: '可选：作者对选中结论的编辑；省略用该选项原文。' },
        destination: { type: 'string', enum: ['note', 'chapter-outline', 'requirement', 'character-change'], description: '去向：存为灵感 / 待确认章纲草案 / 本次要求 / 待确认人物变更提议。' },
        title: { type: 'string', description: '可选：便笺或提议标题。' },
        chapterId: { type: 'string', description: 'destination=chapter-outline 时的目标章 ID。' },
        characterName: { type: 'string', description: 'destination=character-change 时的现有角色名。' },
        field: { type: 'string', description: '人物变更字段，默认 arc；如 desire/need/fear/flaw/voice/secrets/relationships/notes。' },
        materialType: { type: 'string', enum: ['inspiration', 'dialogue', 'character-archetype', 'plot', 'image', 'reality'], description: 'destination=note 时的便笺资料类型。' },
        tags: { type: 'array', items: { type: 'string' }, description: 'destination=note 时的标签。' },
        source: { type: 'object', additionalProperties: true, description: '可选讨论来源说明（label/sessionId 等）。' },
      }, ['workId', 'replyText', 'selectedOptionId', 'destination']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const input = {}
        for (const key of ['replyText', 'selectedOptionId', 'conclusion', 'destination', 'title', 'chapterId', 'characterName', 'field', 'materialType']) {
          if (Object.prototype.hasOwnProperty.call(args, key) && args[key] !== undefined && args[key] !== null) input[key] = optionalString(args, key)
        }
        if (Array.isArray(args.tags)) input.tags = args.tags
        if (args.source && typeof args.source === 'object' && !Array.isArray(args.source)) input.source = args.source
        return await blueprint.applyDiscussionReturn(workId, input)
      },
    }),
    makeTool({
      name: 'nw_approve_chapters',
      description: '作者确认一章或一段连续章节的章纲后，保存批准范围与关键约束。章纲至少填写摘要、行动、动机、冲突、因果、读者已知、暂缓揭晓或衔接中的一项，只有目标不够。必须先有已确认为正式资料的章纲（先用 nw_resolve_proposal 接受章纲提议）。chapterIds 必须是连续的一章或连续多章；constraints 写作者要求的关键约束（可空）；批准后同步为这些章节的已确认目标，并让后续试写/整章生成可读到批准范围。再次批准会替换旧批准记录并保留历史。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterIds: { type: 'array', items: { type: 'string' }, description: '作者确认的连续章节 ID，按任意顺序传入，如 ["ch_001","ch_002"]。' },
        constraints: { type: 'string', description: '作者确认的关键约束，例如视角、节奏、必须/不能发生的事件、暂缓揭晓信息。' },
        note: { type: 'string', description: '作者确认时的说明，可空。' },
      }, ['workId', 'chapterIds']),
      async execute(args) {
        await waitReady()
        return await blueprint.approveChapters(requiredString(args, 'workId', 'workId'), {
          chapterIds: Array.isArray(args.chapterIds) ? args.chapterIds : [],
          constraints: optionalString(args, 'constraints'),
          note: optionalString(args, 'note'),
        })
      },
    }),
    makeTool({
      name: 'nw_generate_trial',
      description: '在已确认的正式章纲、人物、世界观、按当前场景筛选的学徒写法、原书文风和作者选中知识基础上，生成一段可控试写并保存为独立的试写版本（不是正文，不覆盖旧稿）。可自由指定字数（unit=chars，targetChars）、段落数（unit=paragraphs，amount）或场景数（unit=scenes，amount），instruction 写本次焦点或必须/避免的内容；knowledgeIds 为作者本次手选（最多16条，排除优先且不截掉有效手选），excludedKnowledgeIds 为本次不用/排除，overrideExceptionIds 仅允许作者明确覆盖手选命中的例外；references 仅本次引用（见参数说明），不把未选讨论方向带入，任务结束即失效。需要作品已确认的本章章纲；会流式调用当前写作模型，默认等待完成并返回 job 与 trial。旧试写保留，作者反馈后可再试；失败或停止也会保存试写残稿。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterId: { type: 'string', description: '章节 ID；省略用当前章节。' },
        unit: { type: 'string', enum: ['chars', 'paragraphs', 'scenes'], description: '试写长度单位：chars=字数（默认），paragraphs=自然段数，scenes=连续场景数。' },
        amount: { type: 'integer', description: 'unit=paragraphs/scenes 时的数量（段落 1–24，场景 1–8）；unit=chars 时可省略，由 targetChars 指定。' },
        targetChars: { type: 'integer', description: '目标字数 80–6000；段落/场景模式下作为大致长度，省略会按每段约 250 字/每场景约 800 字估算。' },
        instruction: { type: 'string', description: '本次试写焦点、语气、场景或作者反馈，可空。' },
        knowledgeIds: { type: 'array', items: { type: 'string' }, description: '作者选中的学徒知识 ID，最多 16 条；只传作者决定采用的。' },
        excludedKnowledgeIds: { type: 'array', items: { type: 'string' }, description: '本次排除/不用的写法 ID；排除优先于手选与自动筛选。' },
        overrideExceptionIds: { type: 'array', items: { type: 'string' }, description: '仅本次明确覆盖例外的手选写法 ID；只传作者明确同意的。' },
        references: REFERENCE_PARAM,
        modelOverride: MODEL_OVERRIDE_PARAM,
      }, ['workId']),
      async execute(args, exec) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const started = await runner.start({
          workId,
          chapterId: typeof args.chapterId === 'string' && args.chapterId.trim() ? args.chapterId.trim() : undefined,
          mode: 'trial',
          unit: typeof args.unit === 'string' ? args.unit : 'chars',
          amount: Number.isFinite(args.amount) ? args.amount : undefined,
          targetChars: Number.isFinite(args.targetChars) ? args.targetChars : undefined,
          instruction: optionalString(args, 'instruction'),
          ...toolWritingOptions(args),
        })
        const finalJob = await runner.wait(started.jobId, exec?.signal)
        const job = jobSummary(finalJob || started, false)
        let trial = null
        if (job.trialId) {
          try { trial = await blueprint.getTrial(workId, job.trialId) } catch {}
        }
        return { job, trial }
      },
    }),
    makeTool({
      name: 'nw_trial_feedback',
      description: '给一条试写版本记录作者反馈（action=feedback，feedback 必填），或标记作者不再采用（action=reject，可附原因）。反馈只追加到该试写版本，不修改正文；要求再试时应重新调用 nw_generate_trial 生成新的试写，旧试写与反馈都会保留。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        trialId: { type: 'string', description: '试写版本 ID（trial_...）。' },
        action: { type: 'string', enum: ['feedback', 'reject'], description: '默认 feedback。' },
        feedback: { type: 'string', description: '作者反馈或弃用原因。' },
      }, ['workId', 'trialId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const trial = await blueprint.addTrialFeedback(workId, requiredString(args, 'trialId', 'trialId'), {
          action: typeof args.action === 'string' && args.action ? args.action : 'feedback',
          feedback: optionalString(args, 'feedback'),
        })
        let feedbackEntry = null
        try {
          const rejected = args.action === 'reject'
          feedbackEntry = await feedback.record(workId, {
            chapterId: trial?.chapterId || undefined,
            source: 'trial-feedback', actor: 'author', decision: rejected ? 'rejected' : 'accepted',
            comment: optionalString(args, 'feedback'), rating: args.rating, classification: args.classification,
            context: { trialId: trial?.id || args.trialId, chapterTitle: trial?.chapterTitle || '' },
          })
        } catch {}
        return { trial, ...(feedbackEntry ? { feedbackId: feedbackEntry.id } : {}) }
      },
    }),
    makeTool({
      name: 'nw_confirm_trial',
      description: '作者认可某条试写后，把它确认为对应章节的正文起点：正文原样保存为一个新的不可变章节版本（旧稿不覆盖）。之后可调用 nw_generate_candidate 并传 continueFromTrialId，把这段开头原样保留并续完整章。残稿或已弃用试写不能确认；未获作者同意不要代替确认。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        trialId: { type: 'string', description: '试写版本 ID（trial_...）。' },
        note: { type: 'string', description: '确认说明，可空。' },
      }, ['workId', 'trialId']),
      async execute(args) {
        await waitReady()
        return await blueprint.confirmTrial(
          requiredString(args, 'workId', 'workId'),
          requiredString(args, 'trialId', 'trialId'),
          { note: optionalString(args, 'note') },
        )
      },
    }),
    makeTool({
      name: 'nw_generate_candidate',
      description: '使用当前模型设置生成一个中文小说短片段（mode=snippet）或一章候选（mode=chapter），流式保存为新的不可变版本。默认跟随 DSH 当前模型；主模型不可用且配置了备用时最多切一次。只在作者要求试写/生成时调用；讨论充分并批准的章节可以直接整章生成，不强制先试写。传 continuation=true（仅 mode=chapter）表示普通续写：从当前章选中的已保存完整底稿末尾接着写，模型只参考末尾片段，保存的新版本包含完整底稿加一次新增正文，旧底稿保留，未保存草稿不会自动拼入；空底稿会拒绝。若作者已用 nw_confirm_trial 确认某段试写并要求把它作为正文起点续完，传入 continueFromTrialId：已确认开头原样保留，模型只续写并保存整章新版本；此时 targetChars 指新续写的字数，continueFromTrialId 与 continuation 不叠加。knowledgeIds / excludedKnowledgeIds / overrideExceptionIds 与试写和预览共用同一套本次筛选规则；auto 技法按当前场景选出，不等同于启用。references 是仅本次的便笺定位/讨论摘录（作者选定才传），随任务结束失效；不要传未选方案。生成期间作者另选或保存其它稿时，新结果另存但不抢回选中稿，也不更新正式记忆。不经过审稿或预算门禁；成功正文先保存，失败/停止会保留已输出残稿并返回错误，可重试。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterId: { type: 'string', description: '章节 ID；省略用作品当前章节。' },
        mode: { type: 'string', enum: ['snippet', 'chapter'], description: 'snippet=短片段（约 100–1200 字），chapter=一章候选（约 300–6000 字）；默认 chapter。' },
        targetChars: { type: 'integer', description: '期望正文长度（字符）；省略时片段约 300 字、整章约 1500 字。' },
        instruction: { type: 'string', description: '作者本次补充要求，例如场景、语气、必须出现/避免的内容；可空。' },
        knowledgeIds: { type: 'array', items: { type: 'string' }, description: '作者本次手选写法 ID，最多 16 条；不截掉有效手选。' },
        excludedKnowledgeIds: { type: 'array', items: { type: 'string' }, description: '本次排除/不用的写法 ID；排除优先。' },
        overrideExceptionIds: { type: 'array', items: { type: 'string' }, description: '仅本次明确覆盖例外的手选写法 ID。' },
        references: REFERENCE_PARAM,
        continuation: { type: 'boolean', description: '可选：仅 mode=chapter 普通续写时设为 true；承接当前选中的已保存底稿并只追加新正文。与 continueFromTrialId 不同，后者续写已确认试写开头。' },
        continueFromTrialId: { type: 'string', description: '可选：作者已确认的试写 ID（trial_...）。仅用于 mode=chapter，把它原样作为正文起点续完整章。' },
        modelOverride: MODEL_OVERRIDE_PARAM,
      }, ['workId']),
      async execute(args, exec) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const started = await runner.start({
          workId,
          ...generationFields(args),
          ...toolWritingOptions(args),
          continueFromTrialId: optionalString(args, 'continueFromTrialId'),
        })
        const finalJob = await runner.wait(started.jobId, exec?.signal)
        return jobSummary(finalJob || started, false)
      },
    }),
    makeTool({
      name: 'nw_generate_candidates',
      description: '多稿生成（B7 第 13 节）：仅按作者明确指定的数量（2–6）和章/选段范围生成多个候选。候选始终保存为未选中、不可变版本，不抢当前稿、不触发正式记忆；失败/取消保留已写残稿与具体错误，其他候选继续。scope={type:"chapter"|"scene"|"dialogue",start?,end?,quote?,targetParagraphs?}；scope 带选区时只改写绑定底稿的所选范围并拼回完整候选。默认等待完成；wait=false 可立即返回任务 ID 后轮询 nw_job_status。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterId: { type: 'string', description: '章节 ID；省略用作品当前章节。' },
        count: { type: 'integer', description: '候选数量 2–6，默认 2。' },
        scope: { type: 'object', additionalProperties: true, description: '生成范围对象：{type:"chapter"|"scene"|"dialogue",start?,end?,quote?,targetParagraphs?}；整章可省略。' },
        baseVersionId: { type: 'string', description: '选段改写所绑定的底稿版本；省略用当前选中稿。' },
        targetChars: { type: 'integer', description: '每个候选的目标字数。' },
        instruction: { type: 'string', description: '作者本次补充要求。' },
        knowledgeIds: { type: 'array', items: { type: 'string' }, description: '作者本次手选写法 ID，最多 16 条。' },
        excludedKnowledgeIds: { type: 'array', items: { type: 'string' }, description: '本次排除/不用的写法 ID；排除优先。' },
        overrideExceptionIds: { type: 'array', items: { type: 'string' }, description: '仅本次明确覆盖例外的手选写法 ID。' },
        references: REFERENCE_PARAM,
        wait: { type: 'boolean', description: '是否等待全部候选结束（默认 true）；false 立即返回任务 ID。' },
        modelOverride: MODEL_OVERRIDE_PARAM,
      }, ['workId']),
      async execute(args, exec) {
        await waitReady()
        const started = await runner.startCandidates({
          workId: requiredString(args, 'workId', 'workId'),
          ...(optionalString(args, 'chapterId') ? { chapterId: optionalString(args, 'chapterId') } : {}),
          count: Number.isFinite(args.count) ? args.count : undefined,
          ...(args.scope && typeof args.scope === 'object' && !Array.isArray(args.scope) ? { scope: args.scope } : {}),
          ...(optionalString(args, 'baseVersionId') ? { baseVersionId: optionalString(args, 'baseVersionId') } : {}),
          targetChars: Number.isFinite(args.targetChars) ? args.targetChars : undefined,
          instruction: optionalString(args, 'instruction'),
          ...toolWritingOptions(args),
        })
        const workId = requiredString(args, 'workId', 'workId')
        if (args.wait === false) return jobSummary(started, false)
        const finished = await runner.wait(started.jobId, exec?.signal)
        let full = finished || started
        try {
          if (typeof runner.getCandidateSet === 'function') {
            full = await runner.getCandidateSet(workId, started.candidateSetId || started.jobId)
          }
        } catch {}
        return jobSummary(full, false)
      },
    }),
    makeTool({
      name: 'nw_read_memory',
      description: '读取本书的跨章记忆：各章摘要、重要事件、人物状态/所知/关系、时间线、世界事实、伏笔、已揭晓、未解决事件及正文出处（章节+版本+原文摘句）；同时返回按目录和有效版本合并的 threads（稳定 threadId、埋设/推进/暂缓/回收事件及待核标记）、按 chapterId 截至写前还原的 characterSnapshots（客观事实/人物已知/误信/隐瞒/读者已知分开，未记录与明确清除分开）、readerKnown、objectiveFacts 和受影响提醒。新提取记录的 coverage 给出所读及未读区间（规范化正文 UTF-16，0 起算、末端不含）。引句命中只表示逐字存在。不传 chapterId 时给出当前章完整记录与其他章简要列表；includeAll=true 返回全部完整记录。只读。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterId: { type: 'string', description: '可选：要查看的章节 ID；省略用作品当前章节。' },
        includeAll: { type: 'boolean', description: '是否返回所有章节的完整记录（默认 false，只给摘要与所选章节全文记录）。' },
      }, ['workId']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const state = await memory.getState(workId, {
          chapterId: typeof args.chapterId === 'string' && args.chapterId.trim() ? args.chapterId.trim() : undefined,
          includeAll: args.includeAll === true,
        })
        return { ...state, pendingCanonProposals: await memory.summarizePending(workId) }
      },
    }),
    makeTool({
      name: 'nw_update_memory',
      description: '保存作者对跨章记忆的纠正（仅作者明确要求时使用）：可改 summary，或用数组整体替换 events、characters、timeline、worldFacts、foreshadowing、reveals、unresolved、canonSignals；confirmed=true 标记已核对。数组项可以是字符串（characters 用“姓名｜状态｜所知｜关系”；timeline 用“时间｜事件”；foreshadowing 可用“[暂缓]”/“[已收束]”前缀）或对象。伏笔对象可带 id、threadId（稳定作品内线索编号）、text、event（planted|advanced|deferred|resolved|updated）、status（open|deferred|resolved）、plannedReveal（计划揭晓）、resolvedAt（回收位置）；收束记录可显式关联已有 threadId，同名文字不会自动合并，按已有 id 更新保留原出处/引文。人物对象可带 location、emotion、goal、recentAppearance、aliases、clearedFields（明确清除字段）、knowledgeItems（{factId,fact,mode:known|misbelief|suspect|secret,via,corrects,hiddenFrom,quote}）；objectiveFacts/reveals 可带 factId，后续同 factId 更正保留误信历史。纠正会标为 origin=author 并带当前章节/版本出处。传 batchId 时纠正未验收批次的工作记忆（需先暂停）；不传则纠正正式记忆。只保存记忆，不改正文、不改正式蓝图。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterId: { type: 'string', description: '章节 ID；省略用当前章节。' },
        batchId: { type: 'string', description: '可选：纠正该未验收批次的工作记忆而不是正式记忆。' },
        summary: { type: 'string', description: '纠正后的章节摘要。' },
        events: { type: 'array', items: { type: 'object', additionalProperties: true }, description: '重要事件数组（字符串或 {text,quote,importance}）。传 [] 可清空。' },
        characters: { type: 'array', items: { type: 'object', additionalProperties: true }, description: '人物状态/所知/关系数组（字符串或 {name,state,location,emotion,goal,relationships,recentAppearance,aliases,knowledge,clearedFields,knowledgeItems,quote}）。knowledgeItems 的 mode 区分 known|misbelief|suspect|secret，via 区分 witness|relayed|inferred|other；同 factId 后续更正保留误信历史。' },
        timeline: { type: 'array', items: { type: 'object', additionalProperties: true }, description: '时间线数组（字符串或 {time,text,quote}）。' },
        worldFacts: { type: 'array', items: { type: 'object', additionalProperties: true }, description: '客观世界事实数组，可带 factId，供与人物认知、读者已知对照。' },
        foreshadowing: { type: 'array', items: { type: 'object', additionalProperties: true }, description: '伏笔数组（{id,threadId,text,event,status:open|deferred|resolved,plannedReveal,resolvedAt,quote}）。threadId 为作品内稳定线索编号；关联既有线索时显式填写，不按同名猜合并；按已有 id 更新保留出处与引文核验。' },
        reveals: { type: 'array', items: { type: 'object', additionalProperties: true }, description: '本章向读者揭晓的信息数组，可带 factId。' },
        unresolved: { type: 'array', items: { type: 'object', additionalProperties: true }, description: '未解决事件数组。' },
        canonSignals: { type: 'array', items: { type: 'object', additionalProperties: true }, description: '与正式设定/主线冲突的重大信号数组（通常由提取产生，作者也可补充）。' },
        confirmed: { type: 'boolean', description: '是否标记为作者已核对。' },
        clearRecheck: { type: 'boolean', description: '是否清除“需要复核”标记（默认 true）。' },
        note: { type: 'string', description: '作者纠正说明，可空。' },
      }, ['workId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const opened = await store.getWork(workId)
        const chapterId = typeof args.chapterId === 'string' && args.chapterId.trim()
          ? args.chapterId.trim()
          : opened.work.selectedChapterId
        if (!chapterId) throw new WorkshopError('invalid-input', '没有可用的章节。请指定 chapterId。')
        const patch = chapterMemoryPatch(args)
        const batchId = typeof args.batchId === 'string' && args.batchId.trim() ? args.batchId.trim() : ''
        return await memory.updateChapter(workId, chapterId, patch, { batchId })
      },
    }),
    makeTool({
      name: 'nw_maintain_memory',
      description: '用 memory 路由立即提取/更新正式记忆（会真实调用模型）。不指定章节时默认只补“还没有匹配当前选中版本的记忆”的章节；传 chapterIds 或 chapterId 可重新提取指定章；force=true 时才重做已有匹配记忆（同一版本上作者纠正过的内容会保留，不会静默覆盖）。某章失败会在该章记录 memory-failed，正文不受影响，其他章继续。已有事实的引句无法区分候选时，将关联保留待核。同一人物的更正能由已核验引句和本次唯一有效的旧认知候选补足事实编号。返回每章结果、提醒和待确认的记忆提议。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterId: { type: 'string', description: '可选：只维护这一章。' },
        chapterIds: { type: 'array', items: { type: 'string' }, description: '可选：只维护这些章节。' },
        force: { type: 'boolean', description: '是否对已匹配的章节也重新提取（默认 false 只补缺失/失败/版本不一致的章）。' },
      }, ['workId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const chapterIds = Array.isArray(args.chapterIds) && args.chapterIds.length
          ? args.chapterIds.filter(item => typeof item === 'string')
          : (typeof args.chapterId === 'string' && args.chapterId.trim() ? [args.chapterId.trim()] : [])
        const result = await memory.maintainMissing(workId, { chapterIds, force: args.force === true, chapterId: args.chapterId })
        return { ...result, pendingCanonProposals: await memory.summarizePending(workId) }
      },
    }),
    makeTool({
      name: 'nw_get_context',
      description: '预览写作上下文。保留作者要求、版本锚点和必要正文，并在统一字符预算内逐条装入人物认知、读者揭示、客观事实、伏笔、学徒写法、旧章与本次引用。返回预算冲突、资料清单 manifest（可用、入选、装入、裁切与来源）、sceneBrief、手选与例外状态、预览及本章最近请求记录。历史详情以当时装入的条目、来源和裁切原因计数为准。历史日志损坏时返回 contextLogWarning。提示文本预览最多显示 16000 字符，完整长度另列。字符与估算 Token 单列；已用 Token 以请求回报为准。只读，不调用写作模型、不写组装日志。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterId: { type: 'string', description: '章节 ID；省略用当前章节。' },
        instruction: { type: 'string', description: '可选：模拟本次写作补充要求，用于查看会检索到哪些资料。' },
        mode: { type: 'string', enum: ['snippet', 'chapter', 'trial'], description: '按实际生成模式预览（默认 chapter）。' },
        targetChars: { type: 'integer', description: '目标字数省略时沿用对应写作模式的默认值。' },
        unit: { type: 'string', enum: ['chars', 'paragraphs', 'scenes'], description: '试写长度单位，可空。' },
        amount: { type: 'integer', description: '段落/场景数量，可空。' },
        continuation: { type: 'boolean', description: '是否按续写底稿预览。' },
        continueFromTrialId: { type: 'string', description: '试写续章起点 ID，可空。' },
        knowledgeIds: { type: 'array', items: { type: 'string' }, description: '本次手选写法 ID，最多 16 条。' },
        excludedKnowledgeIds: { type: 'array', items: { type: 'string' }, description: '本次排除/不用的写法 ID。' },
        overrideExceptionIds: { type: 'array', items: { type: 'string' }, description: '仅本次明确覆盖例外的写法 ID。' },
        references: REFERENCE_PARAM,
        modelOverride: MODEL_OVERRIDE_PARAM,
        includePrompt: { type: 'boolean', description: '是否返回组装后的提示文本（最多 16000 字预览，默认 true）。' },
      }, ['workId']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const built = await context.build({
          workId,
          ...contextPreviewFields(args),
          ...toolWritingOptions(args),
          persist: false,
        })
        return await contextPreviewResult(context, workId, built, args.includePrompt)
      },
    }),
    makeTool({
      name: 'nw_save_scene_hint',
      description: '保存作者明确确认的本章情境提示（本章行动、阻力、后果，三项均可留空，也可只改一项）。它独立于正式章纲和章节目标，不撤销批准、不改正文或记忆；之后 nw_get_context 的 sceneBrief 与写作提示会按作者填写优先展示。仅保存作者确认的内容。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterId: { type: 'string', description: '章节 ID，如 ch_001。' },
        action: { type: 'string', description: '本章行动提示，可空；省略则保留原值。' },
        resistance: { type: 'string', description: '本章阻力提示，可空；省略则保留原值。' },
        consequence: { type: 'string', description: '本章后果/代价提示，可空；省略则保留原值。' },
      }, ['workId', 'chapterId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const chapterId = requiredString(args, 'chapterId', 'chapterId')
        const input = {}
        for (const key of ['action', 'resistance', 'consequence']) {
          if (Object.prototype.hasOwnProperty.call(args, key)) input[key] = optionalString(args, key)
        }
        return await blueprint.saveSceneHint(workId, chapterId, input)
      },
    }),
    makeTool({
      name: 'nw_get_downstream_impact',
      description: '按需查看旧章两个版本之间的改动对后续章纲/有效章节的影响（只读、不调用模型、不改后文、不回流写作）。最多 36 条，列明变化前后引句、受影响章节及版本、证据定位和原因，区分待查冲突、可能有意（含符合人物当时认知）与证据不足；引用未命中会标未核实。纯标点/空白改动不产生影响清单。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterId: { type: 'string', description: '被改动的旧章 ID。' },
        from: { type: 'string', description: '改前版本号，可空。' },
        to: { type: 'string', description: '改后版本号，可空；省略用当前选中稿。' },
      }, ['workId', 'chapterId']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        if (!impact || typeof impact.getDownstreamImpact !== 'function') throw new WorkshopError('not-ready', '后文影响服务未加载。')
        return await impact.getDownstreamImpact(
          requiredString(args, 'workId', 'workId'),
          requiredString(args, 'chapterId', 'chapterId'),
          optionalString(args, 'from') || undefined,
          optionalString(args, 'to') || undefined,
        )
      },
    }),
    makeTool({
      name: 'nw_mark_downstream_impact',
      description: '作者明确确认后，给一条后文影响标记 confirmed（已核对）或 intentional（有意安排）。标记绑定源章版本、后章版本和引句；版本变化后不会套用到新影响。只保存标记，不自动修改后文、不审稿、不重算全书。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterId: { type: 'string', description: '被改动的旧章 ID。' },
        itemId: { type: 'string', description: '后文影响条目 ID。' },
        disposition: { type: 'string', enum: ['confirmed', 'intentional'], description: 'confirmed=已核对；intentional=有意安排/刻意误导。' },
        from: { type: 'string', description: '可选：改前版本号。' },
        to: { type: 'string', description: '可选：改后版本号。' },
      }, ['workId', 'chapterId', 'itemId', 'disposition']),
      async execute(args) {
        await waitReady()
        if (!impact || typeof impact.markDownstreamImpact !== 'function') throw new WorkshopError('not-ready', '后文影响服务未加载。')
        return await impact.markDownstreamImpact(
          requiredString(args, 'workId', 'workId'),
          requiredString(args, 'chapterId', 'chapterId'),
          requiredString(args, 'itemId', 'itemId'),
          requiredString(args, 'disposition', 'disposition'),
          { from: optionalString(args, 'from') || undefined, to: optionalString(args, 'to') || undefined },
        )
      },
    }),
    makeTool({
      name: 'nw_start_batch',
      description: '在作者已确认章纲并已用 nw_approve_chapters 批准的连续章节范围内开始批量创作；范围就是上限，不会越界。每章写完立即保存，按 autoReview 设置可选审稿修订，并把该章记忆写入本批独立工作记忆后自动进入下一章；已有完整正文的章节不会重复生成。references 为本次批次引用：仅在批次未结束时供各章使用，完成/结束/验收后从批次设置清除；未选方案不得传入。必须由作者明确要求批量后才能调用；默认立即返回，可用 wait=true 等待处理完或停在失败/暂停。未验收批次不更新正式记忆，作者最终验收时用 nw_batch_control action=accept。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterIds: { type: 'array', items: { type: 'string' }, description: '作者已批准的连续章节 ID 列表（上限）。省略时可用 startChapterId/endChapterId/count，或默认选所有已批准章节（已有完整正文的章只采用、不重写）。' },
        startChapterId: { type: 'string', description: '起始章节 ID。' },
        endChapterId: { type: 'string', description: '结束章节 ID（含）。' },
        count: { type: 'integer', description: '从起始章节起连续多少章（与 endChapterId 二选一）。' },
        targetChars: { type: 'integer', description: '每章目标字数 300–6000，默认 1500。' },
        instruction: { type: 'string', description: '本批统一写作补充要求，可空。' },
        autoReview: { type: 'boolean', description: '是否按 review 路由自动审稿并可选修订（默认 false）。修订会保存为新版本，旧版本保留。' },
        reviewInstructions: { type: 'string', description: '审稿/修订补充要求，可空。' },
        knowledgeIds: { type: 'array', items: { type: 'string' }, description: '本批统一手选写法 ID（最多 16 条）；每章仍按自己的场景重新筛选。' },
        excludedKnowledgeIds: { type: 'array', items: { type: 'string' }, description: '本批统一排除/不用的写法 ID；每章生效。' },
        overrideExceptionIds: { type: 'array', items: { type: 'string' }, description: '本批统一明确覆盖例外的手选写法 ID；只传作者同意的。' },
        references: REFERENCE_PARAM,
        wait: { type: 'boolean', description: '是否等待批次处理完或停在失败/暂停后返回（默认 false 立即返回）。' },
        modelOverride: MODEL_OVERRIDE_PARAM,
      }, ['workId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const started = await batch.create(workId, {
          chapterIds: Array.isArray(args.chapterIds) ? args.chapterIds : undefined,
          startChapterId: typeof args.startChapterId === 'string' ? args.startChapterId : undefined,
          endChapterId: typeof args.endChapterId === 'string' ? args.endChapterId : undefined,
          count: Number.isFinite(args.count) ? args.count : undefined,
          targetChars: Number.isFinite(args.targetChars) ? args.targetChars : undefined,
          instruction: optionalString(args, 'instruction'),
          autoReview: args.autoReview === true,
          reviewInstructions: optionalString(args, 'reviewInstructions'),
          ...(Array.isArray(args.knowledgeIds) && args.knowledgeIds.length ? { knowledgeIds: args.knowledgeIds } : {}),
          ...(Array.isArray(args.excludedKnowledgeIds) && args.excludedKnowledgeIds.length ? { excludedKnowledgeIds: args.excludedKnowledgeIds } : {}),
          ...(Array.isArray(args.overrideExceptionIds) && args.overrideExceptionIds.length ? { overrideExceptionIds: args.overrideExceptionIds } : {}),
          references: Array.isArray(args.references) ? args.references : [],
          ...(optionalString(args, 'modelOverride') ? { modelOverride: optionalString(args, 'modelOverride') } : {}),
        })
        if (args.wait === true) return await batch.wait(workId, started.batch?.batchId)
        return started
      },
    }),
    makeTool({
      name: 'nw_batch_status',
      description: '查看批量创作批次：状态（running/paused/awaiting-choice/done/cancelled/accepted）、光标、每章写作/审稿/记忆步骤状态、实际保存版本、错误阶段与具体错误、暂停原因、已生成正文是否保留、本批工作记忆摘要，以及每章实际使用的上下文清单（固定前章摘要、检索到的旧章记忆、命中的学徒技法、预算）。不传 batchId 用最近一个批次。只读。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        batchId: { type: 'string', description: '可选：批次 ID；省略用最近批次。' },
        includeWorkingMemory: { type: 'boolean', description: '是否包含本批工作记忆摘要（默认 true）。' },
        fullWorkingMemory: { type: 'boolean', description: '是否返回本批工作记忆完整记录（默认 false）。' },
      }, ['workId']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        return await batch.state(workId, typeof args.batchId === 'string' && args.batchId.trim() ? args.batchId.trim() : undefined, {
          includeWorkingMemory: args.includeWorkingMemory !== false,
          fullWorkingMemory: args.fullWorkingMemory === true,
        })
      },
    }),
    makeTool({
      name: 'nw_batch_control',
      description: '控制批量创作，所有改变状态的动作只在作者明确选择后调用：pause=暂停当前批次（保留已完成章和当前残稿）；resume=恢复暂停的批次，继续当前章当前步骤，不重写已完成章；retry=重试失败步骤（step=write/review/memory，可给 chapterId）；continue=审稿/记忆失败时跳过该步骤继续，或正文失败后作者已编辑/选中完整稿时采用该完整稿继续；skip=明确跳过（target=chapter 跳过整章，target=step 跳过失败的审稿/记忆步骤）；end=结束本次连续生成（已完成内容保留，之后仍可显式 resume）；accept=作者最终验收批次并按各章当前选中版本更新正式记忆；regenerate=重新生成指定章（旧版本保留，后文只标记待复核，不删除）。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        batchId: { type: 'string', description: '批次 ID；省略用最近批次。' },
        action: { type: 'string', enum: ['pause', 'resume', 'retry', 'continue', 'skip', 'end', 'accept', 'regenerate'], description: '控制动作。' },
        chapterId: { type: 'string', description: '目标章节（retry/skip/continue/regenerate 可指定；默认当前暂停/失败的章）。' },
        step: { type: 'string', enum: ['write', 'review', 'memory'], description: 'retry/skip 时的步骤；省略用当前错误步骤。' },
        target: { type: 'string', enum: ['chapter', 'step'], description: 'skip 的目标；step=只跳过失败的审稿/记忆步骤，chapter=跳过整章。' },
        note: { type: 'string', description: '作者决定说明（验收/跳过/继续时记录），可空。' },
        wait: { type: 'boolean', description: '启动类动作是否等待批次处理完或再次停下（默认 false）。' },
      }, ['workId', 'action']),
      async execute(args) {
        await waitReady()
        const { workId, batchId, action, result } = await controlBatch(batch, args)
        const resolvedBatchId = result?.batch?.batchId || batchId || result?.batchId
        if (args.wait === true && ['resume', 'retry', 'continue', 'skip', 'regenerate'].includes(action) && resolvedBatchId) {
          return await batch.wait(workId, resolvedBatchId)
        }
        return result
      },
    }),
    makeTool({
      name: 'nw_review_chapter',
      description: '用 review 路由审稿、旁批或改稿（不写正文以外的设定）。action=review（默认）只审不改，不创建或选中正文版本；可按 dimensions（11 项深审维度）、perspective（普通读者/老读者/剧情/人物感情/编辑/自定义）与 scopeType（chapter/range/volume/book/interval）与 readingPosition 做按需深审；模拟读者只读截止段前正文并明确是模拟推测，不含同章后文、章纲或编辑证据。同一已读章节内仅漏写换行且唯一命中的引句会返还原文和位置。action=annotate 绑定 versionId 与 selection 或 targetParagraphs，只生成带原文定位和 replacementText 的逐条旁批，再用 nw_dispose_review_annotation 处置。action=revise 时按作者选择的有限轮数（rounds 1–5，默认1）逐轮审读并保存修订稿，每轮另存新的不可变版本并选中，初稿与中间版本全保留。versionId 可指定版本号或 original 作为首轮绑定来源（省略用当前选中稿），后续轮只在本次任务实际产出的版本上继续。targetParagraphs（1-based 非空段落序号）只改作者选中的段落（其余段落本地保持原样），preserveQuotes 指定必须逐字保留的原文片段，instructions 为作者本次反馈。长章只审按实际覆盖范围给结果，未覆盖后文不假装已审；长章改稿按可定位段落范围应用并保留未提供正文。wait=false 立即返回任务 ID；action=rewrite 走整章重写（旧版本保留）。未知或冲突动作报错。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterId: { type: 'string', description: '章节 ID；省略用当前章节。' },
        action: { type: 'string', enum: ['review', 'revise', 'annotate', 'rewrite'], description: 'review 只审不改（可深审/模拟读者）；annotate 只生成逐条旁批不改稿；revise 审读并按有限轮数改稿；rewrite 整章重写。省略默认只审不改，除非明确传 revise=true。' },
        revise: { type: 'boolean', description: '兼容参数：仅传 true 等价 action=revise，false 等价 action=review；与 action 冲突时报错。' },
        rounds: { type: 'integer', description: '自动改稿轮数 1–5，默认 1。' },
        instructions: { type: 'string', description: '作者本次审稿/改稿反馈或焦点，可空。' },
        versionId: { type: 'string', description: '要审/改的版本号；省略用当前选中稿。' },
        targetParagraphs: { type: 'array', items: { type: 'integer' }, description: '局改先核对 versionId 和原句，只改这些段落（非空行从 1 开始计数）；其余段落保持原样。' },
        preserveQuotes: { type: 'array', items: { type: 'string' }, description: '必须逐字保留的原文片段（试写已确认开头、作者选定句段等）。' },
        dimensions: { type: 'array', items: { type: 'string' }, description: '深审维度 id：character-motivation、plot-causality、dialogue-distinction、setting-knowledge、ai-overexplain、pacing-expectation、original-features、foreshadow-impact、typos-repetition、reader-experience、custom。只取作者所选。' },
        perspective: { type: 'string', enum: ['editor', 'general-reader', 'returning-reader', 'plot-reader', 'character-reader', 'custom'], description: '审稿视角；模拟读者不是真实反馈，编辑与读者应分开调用。' },
        customPerspective: { type: 'string', description: 'perspective=custom 时的自定义视角说明。' },
        scopeType: { type: 'string', enum: ['chapter', 'range', 'volume', 'book', 'interval'], description: '深审作用域：单章、选段/范围、按卷、全书、自定章节间隔。' },
        volumeId: { type: 'string', description: 'scopeType=volume 时的卷 ID。' },
        startChapterId: { type: 'string', description: 'interval 的起始章 ID。' },
        endChapterId: { type: 'string', description: 'interval 的结束章 ID。' },
        chapterStep: { type: 'integer', description: 'interval 的章节步长，默认 1。' },
        readingPosition: { type: 'object', additionalProperties: true, description: '模拟读者截止位置 {chapterId,paragraphEnd}，只读取该段末之前正文。' },
        selection: { type: 'object', additionalProperties: true, description: '仅旁批或范围审读使用，revise/rewrite 不接受选区 {start,end,quote?}。' },
        annotationKind: { type: 'string', enum: ['tone', 'less-explanation', 'rewrite', 'annotate'], description: '旁批意图：改口吻/减少过度解释/局部改写/只批注。' },
        targetChars: { type: 'integer', description: 'action=rewrite 时的目标字数，默认 1500。' },
        modelOverride: MODEL_OVERRIDE_PARAM,
        wait: { type: 'boolean', description: '是否等待本次审稿/改稿结束（默认 true）；false 立即返回任务 ID。' },
      }, ['workId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const opened = await store.getWork(workId)
        const chapterId = typeof args.chapterId === 'string' && args.chapterId.trim()
          ? args.chapterId.trim()
          : opened.work.selectedChapterId
        if (!chapterId) throw new WorkshopError('invalid-input', '没有可审稿的章节。请指定 chapterId。')
        const action = resolveReviewAction(args, true)
        if ((action === 'revise' || action === 'rewrite') && (args.selection != null || args.scopeType === 'range'))
          throw new WorkshopError('invalid-input', '精确选区请用 annotate 生成旁批；按段改稿请核对版本后用 revise 和 targetParagraphs。')
        if (action === 'rewrite' && args.targetParagraphs?.length)
          throw new WorkshopError('invalid-input', 'rewrite 会重写整章，选段改稿请用 revise。')
        if (action === 'rewrite') {
          return await review.rewrite(workId, chapterId, {
            instructions: optionalString(args, 'instructions'),
            targetChars: Number.isFinite(args.targetChars) ? args.targetChars : undefined,
            ...(optionalString(args, 'modelOverride') ? { modelOverride: optionalString(args, 'modelOverride') } : {}),
          })
        }
        const input = {
          workId, chapterId, action,
          rounds: Number.isFinite(args.rounds) ? args.rounds : 1,
          instructions: optionalString(args, 'instructions'),
          versionId: typeof args.versionId === 'string' && args.versionId.trim() ? args.versionId.trim() : undefined,
          targetParagraphs: Array.isArray(args.targetParagraphs) ? args.targetParagraphs : [],
          preserveQuotes: Array.isArray(args.preserveQuotes) ? args.preserveQuotes : [],
          ...(optionalString(args, 'modelOverride') ? { modelOverride: optionalString(args, 'modelOverride') } : {}),
        }
        if (Array.isArray(args.dimensions)) input.dimensions = args.dimensions
        if (optionalString(args, 'perspective')) input.perspective = optionalString(args, 'perspective')
        if (optionalString(args, 'customPerspective')) input.customPerspective = optionalString(args, 'customPerspective')
        if (optionalString(args, 'scopeType')) input.scopeType = optionalString(args, 'scopeType')
        if (optionalString(args, 'volumeId')) input.volumeId = optionalString(args, 'volumeId')
        if (optionalString(args, 'startChapterId')) input.startChapterId = optionalString(args, 'startChapterId')
        if (optionalString(args, 'endChapterId')) input.endChapterId = optionalString(args, 'endChapterId')
        if (Number.isFinite(args.chapterStep)) input.chapterStep = args.chapterStep
        if (args.readingPosition && typeof args.readingPosition === 'object' && !Array.isArray(args.readingPosition)) input.readingPosition = args.readingPosition
        if (args.selection && typeof args.selection === 'object' && !Array.isArray(args.selection)) input.selection = args.selection
        if (optionalString(args, 'annotationKind')) input.annotationKind = optionalString(args, 'annotationKind')
        const job = await review.start(input)
        if (args.wait === false) {
          if (action === 'revise') watchFinishedReviewMemory({ store, memory, review }, workId, job.jobId)
          return { job }
        }
        const finished = await review.waitFor(workId, job.jobId, { timeoutMs: 240000 })
        const memoryUpdate = await syncFinishedReviewMemory({ store, memory }, workId, finished)
        return { job: finished, ...(memoryUpdate ? { memoryUpdate } : {}) }
      },
    }),
    makeTool({
      name: 'nw_dispose_review_annotation',
      description: '逐条处置一条绑定版本的审稿旁批：accept=采纳模型建议、edit-accept=按作者编辑后的文本采纳、reject=拒绝、misjudged=标为误判（记录原因，不作写作偏好或正面经验）、relocate=在当前稿按唯一引句或显式范围重新定位。切版本/正文变动后旧偏移不会直接套用；未成功应用的旁批保留。accepted 另存新版本并按选中稿同步记忆，拒绝/误判不改正文。',
      parameters: objectSchema({
        workId: { type: 'string' }, chapterId: { type: 'string', description: '章节 ID。' },
        jobId: { type: 'string' }, annotationId: { type: 'string' },
        action: { type: 'string', enum: ['accept', 'edit-accept', 'reject', 'misjudged', 'relocate'] },
        editedText: { type: 'string', description: 'edit-accept 时替换所选范围/段落的文字。' },
        reason: { type: 'string', description: '拒绝或标误判的原因。' },
        quote: { type: 'string', description: 'relocate 时可给要重定位的引句。' },
        start: { type: 'integer' }, end: { type: 'integer' },
        expectedSelectionKey: { type: 'string', description: '可选：预期当前选稿键，防止并发切换后误应用。' },
      }, ['workId', 'chapterId', 'jobId', 'annotationId', 'action']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const chapterId = requiredString(args, 'chapterId', 'chapterId')
        const result = await review.disposeAnnotation(workId, chapterId, {
          jobId: requiredString(args, 'jobId', 'jobId'),
          annotationId: requiredString(args, 'annotationId', 'annotationId'),
          action: requiredString(args, 'action', 'action'),
          ...(typeof args.editedText === 'string' ? { editedText: args.editedText } : {}),
          ...(optionalString(args, 'reason') ? { reason: optionalString(args, 'reason') } : {}),
          ...(optionalString(args, 'quote') ? { quote: optionalString(args, 'quote') } : {}),
          ...(Number.isFinite(args.start) ? { start: args.start } : {}),
          ...(Number.isFinite(args.end) ? { end: args.end } : {}),
          ...(optionalString(args, 'expectedSelectionKey') ? { expectedSelectionKey: optionalString(args, 'expectedSelectionKey') } : {}),
        })
        let memorySync = null
        if (result?.applied && result?.version?.id) {
          try { memorySync = await memory.syncAfterSelection(workId, chapterId) }
          catch (error) { memorySync = { status: 'failed', error: errorInfo(error) } }
        }
        return { ...result, ...(memorySync ? { memorySync } : {}) }
      },
    }),
    makeTool({
      name: 'nw_configure_deep_review',
      description: '读取或由作者显式保存周期深审设置。周期深审默认关闭；只有作者明确要求开启时才保存 periodicEnabled=true，并同时保存 scopeType、维度、视角与运行条件，不自动后台启动、不产生额外任务。只传 workId 时只读。',
      parameters: objectSchema({
        workId: { type: 'string' },
        periodicEnabled: { type: 'boolean', description: '是否由作者开启周期深审；默认 false。' },
        dimensions: { type: 'array', items: { type: 'string' } },
        perspective: { type: 'string' },
        customPerspective: { type: 'string' },
        scopeType: { type: 'string', enum: ['chapter', 'range', 'volume', 'book', 'interval'] },
        volumeId: { type: 'string' },
        startChapterId: { type: 'string' },
        endChapterId: { type: 'string' },
        chapterStep: { type: 'integer' },
        readingPosition: { type: 'object', additionalProperties: true },
      }, ['workId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const input = {}
        for (const key of ['periodicEnabled', 'dimensions', 'perspective', 'customPerspective', 'scopeType', 'volumeId', 'startChapterId', 'endChapterId', 'chapterStep', 'readingPosition']) {
          if (Object.prototype.hasOwnProperty.call(args, key)) input[key] = args[key]
        }
        if (Object.keys(input).length === 0) return { settings: await review.getReviewSettings(workId) }
        return { settings: await review.saveReviewSettings(workId, input) }
      },
    }),
    makeTool({
      name: 'nw_stop_review',
      description: '停止正在进行的审稿/改稿任务（可按 jobId，省略则停当前作品的）。已保存的初稿与中间修订版本都保留；没有正在运行的任务时返回最近任务状态。',
      parameters: objectSchema({ workId: { type: 'string' }, jobId: { type: 'string' } }, ['workId']),
      async execute(args) {
        await waitReady()
        return { job: await review.stop(requiredString(args, 'workId', 'workId'), optionalString(args, 'jobId') || undefined) }
      },
    }),
    makeTool({
      name: 'nw_get_review',
      description: '查看审稿/改稿任务（jobId 省略时列出该作品最近任务；可给 chapterId 过滤）。返回每轮问题（带原文引句与核验标记）、保存的版本、状态与错误。只读。',
      parameters: objectSchema({ workId: { type: 'string' }, jobId: { type: 'string' }, chapterId: { type: 'string' } }, ['workId']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        if (optionalString(args, 'jobId')) return { job: await review.getJob(workId, optionalString(args, 'jobId')) }
        return { jobs: await review.listJobs(workId, optionalString(args, 'chapterId') || undefined) }
      },
    }),
    makeTool({
      name: 'nw_save_version',
      description: '把正文保存为章节新的不可变版本并选中（作者明确要求保存/修改时用）。旧版本保留。若与保存前的选中版本不同，会自动记录一条作者亲改（manual-edit）反馈证据，包含改前改后片段，供后续 nw_derive_knowledge 提炼；可传 feedbackComment/feedbackClassification 说明。',
      parameters: objectSchema({
        workId: { type: 'string' }, chapterId: { type: 'string' },
        text: { type: 'string', description: '完整新版本正文。' },
        note: { type: 'string', description: '版本备注，可空。' },
        feedbackComment: { type: 'string', description: '作者对本次修改的说明，可空。' },
        feedbackClassification: { type: 'string', enum: ['fact-correction', 'preference', 'unclassified'], description: '事实修正还是长期偏好；不确定用 unclassified。' },
      }, ['workId', 'chapterId', 'text']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const chapterId = requiredString(args, 'chapterId', 'chapterId')
        let beforeRead = null
        try { beforeRead = await store.readChapterText(workId, chapterId) } catch {}
        const saved = await store.saveVersion(workId, chapterId, args.text, {
          kind: 'manual', source: 'agent-tool-save', complete: true, note: optionalString(args, 'note') || '作者经由原生对话保存',
        })
        let feedbackEntry = null
        if (beforeRead && String(beforeRead.text || '').trim() && String(beforeRead.text || '') !== String(args.text || '')) {
          try {
            feedbackEntry = await feedback.recordManualEdit(workId, chapterId, beforeRead, { ...saved, text: args.text }, {
              comment: optionalString(args, 'feedbackComment'), classification: optionalString(args, 'feedbackClassification') || undefined,
            })
          } catch {}
        }
        let memorySync = null
        try { memorySync = await memory.syncAfterSelection(workId, chapterId) } catch (error) { memorySync = { status: 'failed', error: errorInfo(error) } }
        return { version: saved.version, chapter: briefChapter(saved.chapter), ...(feedbackEntry ? { feedbackId: feedbackEntry.id, feedbackEvidence: feedbackEntry.evidence?.length || 0 } : {}), memorySync }
      },
    }),
    makeTool({
      name: 'nw_job_status',
      description: '查看一次生成/多稿候选集任务的状态、阶段、已输出字数、实际调用 provider/model、各次尝试与用量、错误和保存的版本 ID；候选集额外返回 candidateSetId 与各候选的 versionId/状态/残稿错误。只读。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        jobId: { type: 'string', description: '生成任务 ID。' },
      }, ['workId', 'jobId']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        const job = await runner.getJob(requiredString(args, 'workId', 'workId'), requiredString(args, 'jobId', 'jobId'))
        return { job: jobSummary(job, false) }
      },
    }),
    makeTool({
      name: 'nw_cancel_job',
      description: '停止一次正在进行的生成或多稿候选集任务。已输出的内容会作为未选中残稿保留；已经结束的任务返回原状态。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        jobId: { type: 'string', description: '生成任务 ID。' },
      }, ['workId', 'jobId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const jobId = requiredString(args, 'jobId', 'jobId')
        let job = await runner.cancel(jobId)
        if (!job) job = await store.readJob(workId, jobId)
        return { job: jobSummary(job, false) }
      },
    }),
    makeTool({
      name: 'nw_get_model_settings',
      description: '读取当前 DSH 默认模型、模型枚举结果（提供方与模型）、拆书/规划/写作/审稿/记忆/备用路由设置及已累计的实际用量。只读，不修改 DSH 模型设置。',
      parameters: objectSchema({}),
      isConcurrencySafe: () => true,
      async execute() {
        await waitReady()
        return await models.snapshot()
      },
    }),
    makeTool({
      name: 'nw_save_model_settings',
      description: '保存小说工作室的模型路由设置。每个字段为空字符串表示跟随 DSH 当前模型（备用字段为空表示不设备用）；非空值必须为实际 provider/model 字符串。备用模型只在写作主模型未输出正文且出现模型/服务商不可用等错误时最多使用一次。不会改动 DSH 自己的默认模型。',
      parameters: objectSchema({
        analysis: { type: 'string', description: '拆书路由（provider/model 或空字符串）。' },
        plan: { type: 'string', description: '规划路由（provider/model 或空字符串）。' },
        write: { type: 'string', description: '写作路由（provider/model 或空字符串）。' },
        review: { type: 'string', description: '审稿/改稿路由（provider/model 或空字符串）。' },
        memory: { type: 'string', description: '记忆路由（provider/model 或空字符串）。' },
        fallback: { type: 'string', description: '备用模型路由（provider/model 或空字符串）。' },
        prices: { type: 'array', items: { type: 'object', additionalProperties: true }, description: '可选估算价格数组；每项 {provider, model, currency, unit:"per_million_tokens", inputPerMillion, outputPerMillion}。只有匹配的 provider/model/单位才估算，缓存等未计项不会猜测。' },
      }),
      async execute(args) {
        await waitReady()
        const patch = {}
        for (const key of ['analysis', 'plan', 'write', 'review', 'memory', 'fallback']) {
          if (Object.prototype.hasOwnProperty.call(args, key)) patch[key] = optionalString(args, key)
        }
        const hasPrices = Object.prototype.hasOwnProperty.call(args, 'prices')
        if (Object.keys(patch).length === 0 && !hasPrices) throw new WorkshopError('invalid-input', '没有提供要保存的模型路由或价格字段。')
        await models.saveRoutes({ ...(Object.keys(patch).length ? { routes: patch } : {}), ...(hasPrices ? { prices: args.prices } : {}) })
        return await models.snapshot()
      },
    }),
    makeTool({
      name: 'nw_check_text',
      description: '对章节当前选中版本（或指定 versionId）运行本地客观检查：Renwei 局部诊断规则命中、Oh Story 重复/退化/元信息检查、Renwei 文风指纹与原书基线对照。返回每条命中的具体原文引句、行/段落/偏移、建议，以及客观问题/风格偏好的区别、作者已忽略/例外的标记。规则命中只是改稿线索，不是 AI 率或质量结论；不修改正文、不调用模型。可先用 nw_manage_quality 关闭某项检查。',
      parameters: objectSchema({
        workId: { type: 'string' }, chapterId: { type: 'string' }, versionId: { type: 'string', description: '版本号或 original；省略用当前选中稿。' },
      }, ['workId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const opened = await store.getWork(workId)
        const chapterId = optionalString(args, 'chapterId') || opened.work.selectedChapterId
        return await quality.run(workId, chapterId, { versionId: optionalString(args, 'versionId') || undefined })
      },
    }),
    makeTool({
      name: 'nw_get_checks',
      description: '读取某章最近一次本地检查结果与本书的检查设置（开关、忽略、例外）。只读。',
      parameters: objectSchema({ workId: { type: 'string' }, chapterId: { type: 'string' } }, ['workId']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const opened = await store.getWork(workId)
        const chapterId = optionalString(args, 'chapterId') || opened.work.selectedChapterId
        return { result: await quality.getLatest(workId, chapterId), settings: await quality.getSettings(workId) }
      },
    }),
    makeTool({
      name: 'nw_manage_quality',
      description: '作者管理本书的检查设置：ignore 忽略单条命中（需 ruleId+quote）；unignore 取消忽略；exception 按本书把某规则标记为例外（ruleId+note）；removeException 移除例外；disableRule/enableRule 停用或恢复某规则；toggleSource 关闭/开启某类检查（source=renwei|oh-story|style，enabled）；reset 恢复默认。只影响本书的检查显示与后续运行，不改正文。',
      parameters: objectSchema({
        workId: { type: 'string' },
        action: { type: 'string', enum: ['ignore', 'unignore', 'exception', 'removeException', 'disableRule', 'enableRule', 'toggleSource', 'reset'] },
        ruleId: { type: 'string' }, source: { type: 'string' }, quote: { type: 'string' }, note: { type: 'string' }, enabled: { type: 'boolean' },
      }, ['workId', 'action']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const settings = await quality.manage(workId, requiredString(args, 'action', 'action'), {
          ruleId: optionalString(args, 'ruleId'), source: optionalString(args, 'source'), quote: optionalString(args, 'quote'),
          note: optionalString(args, 'note'), enabled: args.enabled !== false,
        })
        return { settings }
      },
    }),
    makeTool({
      name: 'nw_list_feedback',
      description: '列出作品的作者反馈记录与证据（作者亲改/明确意见/评分/接受或退回/AI改稿待处理），含原始意见、分类（事实修正/长期偏好/未分类）、改前改后片段、是否已提炼为技法。只读。',
      parameters: objectSchema({
        workId: { type: 'string' }, chapterId: { type: 'string' }, actor: { type: 'string', enum: ['author', 'ai'] },
        decision: { type: 'string', enum: ['accepted', 'rejected', 'pending', 'neutral'] },
        classification: { type: 'string', enum: ['fact-correction', 'preference', 'unclassified'] },
        status: { type: 'string', enum: ['open', 'learned', 'revoked', 'dismissed'] }, limit: { type: 'integer' },
      }, ['workId']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const result = await feedback.list(workId, {
          chapterId: optionalString(args, 'chapterId') || undefined, actor: optionalString(args, 'actor') || undefined,
          decision: optionalString(args, 'decision') || undefined, status: optionalString(args, 'status') || undefined,
          classification: optionalString(args, 'classification') || undefined, limit: args.limit,
        })
        return { ...result, summary: await feedback.summarize(workId) }
      },
    }),
    makeTool({
      name: 'nw_record_feedback',
      description: '记录作者在当前对话明确提出的反馈：意见 comment、评分 rating(1–5)、classification（fact-correction 事实修正 / preference 长期偏好 / unclassified）、labels、decision（接受/退回）。与作者手动改稿自动记录的证据一起构成学徒反馈原始记录，不自动启用任何技法。',
      parameters: objectSchema({
        workId: { type: 'string' }, chapterId: { type: 'string' }, comment: { type: 'string' },
        rating: { type: 'number' }, classification: { type: 'string', enum: ['fact-correction', 'preference', 'unclassified'] },
        labels: { type: 'array', items: { type: 'string' } },
        decision: { type: 'string', enum: ['accepted', 'rejected', 'neutral'] },
        source: { type: 'string', enum: ['explicit', 'rating'] },
      }, ['workId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const entry = await feedback.record(workId, {
          chapterId: optionalString(args, 'chapterId') || undefined,
          comment: optionalString(args, 'comment'), rating: args.rating,
          classification: args.classification, labels: Array.isArray(args.labels) ? args.labels : [],
          source: args.source === 'rating' ? 'rating' : 'explicit', actor: 'author', decision: args.decision || 'accepted',
        })
        return { entry }
      },
    }),
    makeTool({
      name: 'nw_decide_feedback',
      description: '把一条反馈（例如 AI 改稿产生的 pending 记录）标记为 accepted 接受、rejected 退回或 neutral。退回会停用由它提炼出的技法，之后也不能再从它提炼正面经验。',
      parameters: objectSchema({
        workId: { type: 'string' }, feedbackId: { type: 'string' }, decision: { type: 'string', enum: ['accepted', 'rejected', 'neutral'] },
        comment: { type: 'string' }, classification: { type: 'string', enum: ['fact-correction', 'preference', 'unclassified'] },
      }, ['workId', 'feedbackId', 'decision']),
      async execute(args) {
        await waitReady()
        return { entry: await feedback.decide(requiredString(args, 'workId', 'workId'), requiredString(args, 'feedbackId', 'feedbackId'), {
          decision: requiredString(args, 'decision', 'decision'), comment: optionalString(args, 'comment'), classification: args.classification,
        }) }
      },
    }),
    makeTool({
      name: 'nw_derive_knowledge',
      description: '从被接受（未退回）的反馈/作者亲改/明确意见中形成一条可编辑的学徒技法（默认 candidate，不参与生成；status=active 才生效进入后续按需检索）。scope=work 为本书专属，scope=general 为跨书通用（保留作品来源）。作者应检查并编辑 name/practice/whenToUse/exceptions 等字段。退回的反馈不能提炼。',
      parameters: objectSchema({
        workId: { type: 'string' }, feedbackId: { type: 'string' },
        scope: { type: 'string', enum: ['work', 'general'] }, status: { type: 'string', enum: ['candidate', 'active'] },
        name: { type: 'string' }, dimension: { type: 'string' }, practice: { type: 'string' }, whenToUse: { type: 'string' },
        effect: { type: 'string' }, exceptions: { type: 'string' }, authorNote: { type: 'string' },
        genres: { type: 'array', items: { type: 'string' }, description: '可选：题材范围；缺省表示不限题材。' },
      }, ['workId', 'feedbackId']),
      async execute(args) {
        await waitReady()
        return await feedback.derive(requiredString(args, 'workId', 'workId'), requiredString(args, 'feedbackId', 'feedbackId'), {
          scope: args.scope === 'general' ? 'general' : 'work', status: args.status === 'active' ? 'active' : 'candidate',
          name: optionalString(args, 'name'), dimension: optionalString(args, 'dimension'), practice: optionalString(args, 'practice'),
          whenToUse: optionalString(args, 'whenToUse'), effect: optionalString(args, 'effect'), exceptions: optionalString(args, 'exceptions'),
          authorNote: optionalString(args, 'authorNote'),
          genres: args.genres,
        })
      },
    }),
    makeTool({
      name: 'nw_record_version_feedback',
      description: '把同一章的一次作者亲改（从较早版本 from 到较新版本 to）记录为原始反馈证据。只记录，不自动启用或提炼写法；后续用 nw_derive_knowledge 由作者明确保存为有条件的经验。',
      parameters: objectSchema({
        workId: { type: 'string' }, chapterId: { type: 'string' },
        from: { type: 'string', description: '改前版本号（较早版本或 original）。' },
        to: { type: 'string', description: '改后版本号（较新版本）。' },
        comment: { type: 'string', description: '作者为什么这样改。' },
        classification: { type: 'string', enum: ['fact-correction', 'preference', 'unclassified'] },
        labels: { type: 'array', items: { type: 'string' } },
        rating: { type: 'number' },
      }, ['workId', 'chapterId', 'from', 'to']),
      async execute(args) {
        await waitReady()
        if (!feedback || typeof feedback.recordVersionEdit !== 'function') throw new WorkshopError('not-ready', '改稿经验服务未加载。')
        const entry = await feedback.recordVersionEdit(requiredString(args, 'workId', 'workId'), requiredString(args, 'chapterId', 'chapterId'), {
          from: requiredString(args, 'from', 'from'), to: requiredString(args, 'to', 'to'),
          comment: optionalString(args, 'comment'), classification: args.classification,
          labels: Array.isArray(args.labels) ? args.labels : [], rating: args.rating,
        })
        return { entry }
      },
    }),
    makeTool({
      name: 'nw_link_knowledge_evidence',
      description: '把另一条已被作者接受的反馈/亲改证据关联到一条改稿经验，作为支持或反例。反例会提示适用条件可能不够具体，保留原决定与出处；不会自动训练或按票数改偏好。',
      parameters: objectSchema({
        workId: { type: 'string' }, knowledgeId: { type: 'string' }, feedbackId: { type: 'string' },
        relation: { type: 'string', enum: ['support', 'counter'], description: 'support=支持例，counter=反例。' },
      }, ['workId', 'knowledgeId', 'feedbackId']),
      async execute(args) {
        await waitReady()
        if (!feedback || typeof feedback.linkEvidence !== 'function') throw new WorkshopError('not-ready', '改稿经验服务未加载。')
        const result = await feedback.linkEvidence(requiredString(args, 'workId', 'workId'), requiredString(args, 'knowledgeId', 'knowledgeId'), {
          feedbackId: requiredString(args, 'feedbackId', 'feedbackId'),
          relation: args.relation === 'counter' ? 'counter' : 'support',
        })
        return { knowledge: result?.knowledge || result }
      },
    }),
    makeTool({
      name: 'nw_unlink_knowledge_evidence',
      description: '撤回某条反馈与一条改稿经验之间的单个证据关联，并重算关联与反例提示；不改其它有效来源，不删原始反馈。',
      parameters: objectSchema({
        workId: { type: 'string' }, knowledgeId: { type: 'string' }, feedbackId: { type: 'string' },
      }, ['workId', 'knowledgeId', 'feedbackId']),
      async execute(args) {
        await waitReady()
        if (!feedback || typeof feedback.unlinkEvidence !== 'function') throw new WorkshopError('not-ready', '改稿经验服务未加载。')
        return await feedback.unlinkEvidence(requiredString(args, 'workId', 'workId'), requiredString(args, 'knowledgeId', 'knowledgeId'), requiredString(args, 'feedbackId', 'feedbackId'))
      },
    }),
    makeTool({
      name: 'nw_revoke_knowledge',
      description: '撤回某条反馈证据：标记该反馈为 revoked，并从它关联的改稿经验中只撤这一条证据、重算支持/反例与停用状态；不误删其它有效来源，原始反馈保留。',
      parameters: objectSchema({ workId: { type: 'string' }, feedbackId: { type: 'string' } }, ['workId', 'feedbackId']),
      async execute(args) {
        await waitReady()
        return await feedback.revoke(requiredString(args, 'workId', 'workId'), requiredString(args, 'feedbackId', 'feedbackId'))
      },
    }),
    makeTool({
      name: 'nw_compose_candidates',
      description: '把多个候选稿按作者指定顺序的片段组合成自己的版本。fragments 每项用 sourceVersionId 指定来源版本，并用 start/end 字符偏移或 paragraphStart/paragraphEnd 非空段落范围取片段；可先 preview=true 查看逐字片段、接缝与统计。保存时另存为新的未选中不可变版本，记录来源版本、范围和顺序，不改原候选、不触发正式记忆；作者明确认可后再调用 nw_select_version 采用，未选片段不算退稿。',
      parameters: objectSchema({
        workId: { type: 'string' }, chapterId: { type: 'string', description: '章节 ID。' },
        candidateSetId: { type: 'string', description: '可选：候选集 ID，便于回看来源。' },
        fragments: { type: 'array', items: { type: 'object', additionalProperties: true }, description: '按组合顺序排列的片段 [{sourceVersionId,start?,end?,paragraphStart?,paragraphEnd?}]。' },
        separator: { type: 'string', description: '片段间连接符，默认两个换行。' },
        note: { type: 'string', description: '版本备注，可空。' },
        preview: { type: 'boolean', description: 'true 只预览不保存；默认 false 另存未选中组合稿。' },
      }, ['workId', 'chapterId', 'fragments']),
      async execute(args) {
        await waitReady()
        if (!versioning || typeof versioning.previewComposition !== 'function' || typeof versioning.composeCandidates !== 'function') {
          throw new WorkshopError('not-ready', '多稿组合服务未加载。')
        }
        const workId = requiredString(args, 'workId', 'workId')
        const chapterId = requiredString(args, 'chapterId', 'chapterId')
        const input = {
          ...(optionalString(args, 'candidateSetId') ? { candidateSetId: optionalString(args, 'candidateSetId') } : {}),
          fragments: Array.isArray(args.fragments) ? args.fragments : [],
          ...(typeof args.separator === 'string' ? { separator: args.separator } : {}),
          ...(optionalString(args, 'note') ? { note: optionalString(args, 'note') } : {}),
        }
        if (args.preview === true) {
          const preview = await versioning.previewComposition(workId, chapterId, input)
          return { preview }
        }
        const composed = await versioning.composeCandidates(workId, chapterId, input)
        if (feedback && typeof feedback.recordComposition === 'function') {
          try {
            const beforeRead = composed?.baseVersionId
              ? await store.readChapterText(workId, chapterId, { versionId: composed.baseVersionId })
              : await store.readChapterText(workId, chapterId)
            const entry = await feedback.recordComposition(workId, chapterId, {
              beforeVersionId: beforeRead?.versionId || beforeRead?.source || composed?.baseVersionId || '',
              afterVersionId: composed?.version?.id || '',
              beforeText: beforeRead?.text || '',
              afterText: composed?.preview?.text ?? composed?.text ?? '',
              beforeKind: beforeRead?.version?.kind || beforeRead?.source || '',
              afterKind: composed?.version?.kind || 'composed',
              note: optionalString(args, 'note'),
              composition: composed?.version?.provenance || composed?.provenance || input,
              context: { candidateSetId: input.candidateSetId || composed?.candidateSetId || '', unselectedCandidatesNotRejected: true },
            })
            return { ...composed, ...(entry ? { feedback: { id: entry.id, evidence: entry.evidence?.length || 0 } } : {}) }
          } catch {}
        }
        return composed
      },
    }),
    makeTool({
      name: 'nw_select_version',
      description: '仅在作者明确采用某个候选稿或组合稿后，把它设为章节当前选中稿；选版后后台维护正式记忆，memorySync 表示维护状态。备选稿、组合稿与残稿在作者采用前不会进入正式记忆。旧版本全部保留。',
      parameters: objectSchema({
        workId: { type: 'string' }, chapterId: { type: 'string', description: '章节 ID。' },
        expected: { type: 'string', description: '核对当前稿后传 version:v0001、original 或 empty，变化时拒绝选版。' },
        versionId: { type: 'string', description: '要采用的版本号；传 original 或空字符串表示导入原文/空白底稿。' },
      }, ['workId', 'chapterId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const chapterId = requiredString(args, 'chapterId', 'chapterId')
        const raw = optionalString(args, 'versionId')
        const versionId = raw && raw !== 'original' ? raw : null
        const saved = await store.selectVersion(workId, chapterId, versionId, args.expected)
        let memorySync = null
        try { memorySync = memory.enqueueSelection
            ? await memory.enqueueSelection(workId, chapterId, versionId ? 'version:' + versionId : saved.chapter.original ? 'original' : 'empty')
            : await memory.syncAfterSelection(workId, chapterId) }
        catch (error) { memorySync = { status: 'failed', error: errorInfo(error) } }
        const read = await store.readChapterText(workId, chapterId, versionId ? { versionId } : {})
        return {
          chapter: briefChapter(read.chapter),
          source: read.source,
          versionId: read.versionId || null,
          selectedVersionId: read.chapter?.selectedVersionId || null,
          ...(memorySync ? { memorySync } : {}),
        }
      },
    }),
    makeTool({
      name: 'nw_list_versions',
      description: '列出章节正文的不可变版本历史（版本号、类型、来源、字数、时间、备注、是否当前选中、候选集/组合来源），可按 chapterId 过滤。只读。',
      parameters: objectSchema({ workId: { type: 'string' }, chapterId: { type: 'string' } }, ['workId']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        return await versioning.listVersions(requiredString(args, 'workId', 'workId'), optionalString(args, 'chapterId') || undefined)
      },
    }),
    makeTool({
      name: 'nw_diff_versions',
      description: '比较同一章两个版本（from/to 可为版本号、original、selected；省略 to 用当前选中稿，省略 from 用它的前一版）。返回段落级差异操作、增删统计与改前改后文本。只读。',
      parameters: objectSchema({ workId: { type: 'string' }, chapterId: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' } }, ['workId', 'chapterId']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        const result = await versioning.diffVersions(requiredString(args, 'workId', 'workId'), requiredString(args, 'chapterId', 'chapterId'), optionalString(args, 'from') || undefined, optionalString(args, 'to') || undefined)
        return { ...result, ops: result.ops.slice(0, 300), opsTruncatedForTool: result.ops.length > 300 }
      },
    }),
    makeTool({
      name: 'nw_restore_version',
      description: '把指定旧版本（或 original）的正文回退：不会删除或覆盖任何版本，而是把旧稿文字保存为一个新的不可变版本并选中。后续可继续编辑或重新生成。',
      parameters: objectSchema({ workId: { type: 'string' }, chapterId: { type: 'string' }, versionId: { type: 'string' }, note: { type: 'string' } }, ['workId', 'chapterId', 'versionId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const chapterId = requiredString(args, 'chapterId', 'chapterId')
        const result = await versioning.restoreVersion(workId, chapterId, requiredString(args, 'versionId', 'versionId'), { note: optionalString(args, 'note') })
        let memorySync = null
        try { memorySync = await memory.syncAfterSelection(workId, chapterId) } catch (error) { memorySync = { status: 'failed', error: errorInfo(error) } }
        return { ...result, version: result.version, memorySync }
      },
    }),
    makeTool({
      name: 'nw_backup_work',
      description: '给作品做一次简单本地备份（复制到数据目录 backups/<workId>/<时间戳>/：作品与章节索引、设定/章纲、记忆、全部正文版本、检查与反馈记录等；不复制原书 source/、任务日志与快照仓库）。不依赖 Git。',
      parameters: objectSchema({ workId: { type: 'string' }, note: { type: 'string' } }, ['workId']),
      async execute(args) {
        await waitReady()
        return await versioning.backup(requiredString(args, 'workId', 'workId'), { note: optionalString(args, 'note') })
      },
    }),
    makeTool({
      name: 'nw_full_backup_work',
      description: '给作品做一次完整备份（保存到数据目录 full-backups/<backupId>/）：覆盖只读原书 source/、全部历史版本、设定/章纲/记忆/反馈/审阅批注/学徒成果/练习与评价、关联素材和来源关系，以及和本书关联的学徒经验条目。不包含凭据、运行任务 jobs/、普通备份和 Git 快照仓库。不依赖 Git。',
      parameters: objectSchema({ workId: { type: 'string' }, note: { type: 'string' } }, ['workId']),
      async execute(args) {
        await waitReady()
        return await versioning.fullBackup(requiredString(args, 'workId', 'workId'), { note: optionalString(args, 'note') })
      },
    }),
    makeTool({
      name: 'nw_list_full_backups',
      description: '列出作品的完整备份（可按 workId 过滤；省略 workId 列出全部作品的完整备份），只读。',
      parameters: objectSchema({ workId: { type: 'string' } }, []),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        return await versioning.listFullBackups(optionalString(args, 'workId') || undefined)
      },
    }),
    makeTool({
      name: 'nw_preview_restore_backup',
      description: '只读预览从完整备份恢复副本：显示将恢复的章节/版本、同名作品冲突与目标标题、共享经验合并方式（copy=复制为新条目并保留停用/待筛选状态，reuse=复用全局库现有通用条目，skip=不恢复经验并标缺失）、内部引用映射、跨书来源与不恢复执行的运行态；不写任何文件。',
      parameters: objectSchema({
        backupId: { type: 'string' },
        sharedKnowledge: { type: 'string', enum: ['copy', 'reuse', 'skip'] },
        title: { type: 'string' },
      }, ['backupId']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        const sharedKnowledge = ['copy', 'reuse', 'skip'].includes(args.sharedKnowledge) ? args.sharedKnowledge : 'copy'
        return await versioning.previewRestore(requiredString(args, 'backupId', 'backupId'), { sharedKnowledge, title: optionalString(args, 'title') || undefined })
      },
    }),
    makeTool({
      name: 'nw_restore_backup_copy',
      description: '按作者选择，从完整备份另存为一个新作品副本（新 workId，不覆盖任何现有作品；同名自动加“（副本）”）。恢复原书、全部历史版本、设定/章纲/记忆/反馈/练习与素材关联，共享经验按 sharedKnowledge 处理：copy 复制为新条目且不改变停用/待筛选状态，reuse 复用已有通用条目，skip 标缺失。不恢复执行任何运行中的任务、审阅、练习或模型调用。',
      parameters: objectSchema({
        backupId: { type: 'string' },
        sharedKnowledge: { type: 'string', enum: ['copy', 'reuse', 'skip'] },
        title: { type: 'string' },
        note: { type: 'string' },
      }, ['backupId']),
      async execute(args) {
        await waitReady()
        const sharedKnowledge = ['copy', 'reuse', 'skip'].includes(args.sharedKnowledge) ? args.sharedKnowledge : 'copy'
        return await versioning.restoreBackupCopy(requiredString(args, 'backupId', 'backupId'), { sharedKnowledge, title: optionalString(args, 'title') || undefined, note: optionalString(args, 'note') })
      },
    }),
    makeTool({
      name: 'nw_list_backups',
      description: '列出作品的本地备份（时间、备注、文件数、大小）。只读。',
      parameters: objectSchema({ workId: { type: 'string' } }, ['workId']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        return await versioning.listBackups(requiredString(args, 'workId', 'workId'))
      },
    }),
    makeTool({
      name: 'nw_export_work',
      description: '导出作品为阅读稿（TXT / Markdown / DOCX / EPUB，保存到数据目录 exports/<workId>/ 并返回路径、字数、章节数、样式损失说明与预览）。scope=selected 导出各章当前选中稿；scope=original 导出只读原文。原文本身不会被修改，阅读稿与完整备份分开。',
      parameters: objectSchema({ workId: { type: 'string' }, format: { type: 'string', enum: ['txt', 'md', 'docx', 'epub'] }, scope: { type: 'string', enum: ['selected', 'original'] } }, ['workId']),
      async execute(args) {
        await waitReady()
        const format = ['txt', 'md', 'docx', 'epub'].includes(args.format) ? args.format : 'txt'
        const result = await versioning.exportWork(requiredString(args, 'workId', 'workId'), { format, scope: args.scope === 'original' ? 'original' : 'selected' })
        const { text, base64, ...meta } = result
        return { ...meta, ...(base64 ? { bytes: Buffer.from(base64, 'base64').length, binaryOmitted: true } : {}), textPreview: String(text || '').slice(0, 800) }
      },
    }),
    makeTool({
      name: 'nw_snapshot_status',
      description: '查看作品级 Git 快照的状态（是否启用、仓库位置、Git 是否可用、提交数量与最近提交）。只读；Git 不是阅读/写作/保存的前置条件。',
      parameters: objectSchema({ workId: { type: 'string' } }, ['workId']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        return await versioning.snapshotStatus(requiredString(args, 'workId', 'workId'))
      },
    }),
    makeTool({
      name: 'nw_enable_snapshots',
      description: '由作者决定是否为某作品启用可选的作品级 Git 快照（enabled=false 关闭）。启用时在数据目录 snapshots/<workId>/ 建立独立 Git 仓库，使用本机 Git CLI；不动活动书稿、不创建远端、不改源码仓库。',
      parameters: objectSchema({ workId: { type: 'string' }, enabled: { type: 'boolean' } }, ['workId']),
      async execute(args) {
        await waitReady()
        return await versioning.enableSnapshots(requiredString(args, 'workId', 'workId'), args.enabled !== false)
      },
    }),
    makeTool({
      name: 'nw_snapshot_work',
      description: '在已启用的作品级 Git 快照仓库里保存一次快照：只写作品元数据、设定/章纲/批准、正式记忆、本书有效技法、反馈、各章当前选中正文；不跟踪导入原书全文、旧版本、模型配置或日志。没有变化时不新建提交。',
      parameters: objectSchema({ workId: { type: 'string' }, message: { type: 'string' } }, ['workId']),
      async execute(args) {
        await waitReady()
        return await versioning.snapshot(requiredString(args, 'workId', 'workId'), { message: optionalString(args, 'message') })
      },
    }),
    makeTool({
      name: 'nw_snapshot_log',
      description: '查看作品快照的提交历史（哈希、时间、说明）。只读。',
      parameters: objectSchema({ workId: { type: 'string' }, limit: { type: 'integer' } }, ['workId']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        return await versioning.snapshotLog(requiredString(args, 'workId', 'workId'), { limit: args.limit })
      },
    }),
    makeTool({
      name: 'nw_snapshot_diff',
      description: '比较作品快照两个提交之间的文件差异（stat、文件列表、文本补丁）。只读。',
      parameters: objectSchema({ workId: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' } }, ['workId', 'from', 'to']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        return await versioning.snapshotDiff(requiredString(args, 'workId', 'workId'), requiredString(args, 'from', 'from'), requiredString(args, 'to', 'to'))
      },
    }),
    makeTool({
      name: 'nw_restore_snapshot',
      description: '把某个作品快照提交里的章节正文恢复为新候选版本（可指定 chapterId；省略恢复所有与当前选中稿不同的章）。绝不 git reset、不覆盖活动书稿或旧版本；原有版本全部保留并选中新恢复的候选版本。快照不含导入原书全文。',
      parameters: objectSchema({ workId: { type: 'string' }, hash: { type: 'string' }, chapterId: { type: 'string' } }, ['workId', 'hash']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const result = await versioning.restoreSnapshot(workId, requiredString(args, 'hash', 'hash'), { chapterId: optionalString(args, 'chapterId') || undefined })
        const synced = []
        for (const restored of result.restored) {
          try { await memory.syncAfterSelection(workId, restored.chapterId); synced.push(restored.chapterId) } catch {}
        }
        return { ...result, memorySynced: synced }
      },
    }),
    makeTool({
      name: 'nw_preview_feedback_samples',
      description: '预览某作品可导出的带来源反馈样本：按章节范围、选择结果（接受/退回/等）、角色（作者/模型）等筛选，返回条数、来源统计、每条样本摘要与缺失版本/文本项。只读；不导出整本参考书、不上传、不训练。',
      parameters: objectSchema({ workId: { type: 'string' }, ...SAMPLE_FILTER_PARAMS }, ['workId']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        return await feedback.previewSamples(workId, sampleFiltersFrom(args))
      },
    }),
    makeTool({
      name: 'nw_export_feedback_samples',
      description: '把某作品筛选后的带来源反馈样本以 UTF-8 JSONL 导出到数据目录 exports/<workId>/：保留作者/模型、接受/拒绝、理由、前后版本 ID 与正文 sha256、候选来源与缺失项；只导出作者选中的反馈样本，不自动包含整本参考书，不训练、不上传。返回文件路径、条数、缺失数与样本 ID。',
      parameters: objectSchema({ workId: { type: 'string' }, ...SAMPLE_FILTER_PARAMS }, ['workId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        return await feedback.exportSamples(workId, sampleFiltersFrom(args))
      },
    }),
    makeTool({
      name: 'nw_practice',
      description: '自愿练习（B8-16，仅作者主动开启时运行）：action=get 查看计划、有证据的薄弱项建议与迁移未用章节；preview 只生成隔离题面预览，不调用模型；save 把计划加入队列，不调用模型；start/resume 才用隔离题面作答并保存回答（已保存回答复用，全部回答保存后 compare 才开放对照原章）；pause 暂停；compare 返回原章参考并开放对照；evaluate 保存作者评价（可另选未用章节迁移复查）；save_suggestion 只保存为待筛选候选写法，不启用；dismiss_suggestion 忽略并停用候选。题面只含范围起点至截止章的正文与作者问题，目标章及之后正文、摘要、档案、人物状态、计划、学徒经验和比较结论均不进入题面；隔离只覆盖插件提供的上下文，不能保证底层模型从未接触原作。手动入口，未接自动定时。',
      parameters: objectSchema({
        workId: { type: 'string' },
        action: { type: 'string', enum: ['get', 'preview', 'save', 'start', 'pause', 'resume', 'compare', 'evaluate', 'save_suggestion', 'dismiss_suggestion'] },
        planId: { type: 'string' },
        targetChapterId: { type: 'string' }, cutoffChapterId: { type: 'string' }, scopeStartChapterId: { type: 'string' },
        question: { type: 'string' }, title: { type: 'string' }, dimension: { type: 'string' }, instruction: { type: 'string' },
        suggestionId: { type: 'string' }, mode: { type: 'string', enum: ['predict', 'write'] },
        attempts: { type: 'integer', description: '1–5 次。' }, targetChars: { type: 'integer', description: '试写模式目标字数。' },
        contextChars: { type: 'integer', description: '题面材料预算（默认 12000）。' }, modelOverride: MODEL_OVERRIDE_PARAM,
        wait: { type: 'boolean', description: 'start/resume 是否等待本轮完成（默认 false 后台运行）。' },
        verdict: { type: 'string', enum: ['more-reasonable', 'different-but-reasonable', 'needs-work', 'uncertain'] },
        notes: { type: 'string' }, counterexample: { type: 'string' }, uncertainties: { type: 'string' }, transferChapterId: { type: 'string' },
        name: { type: 'string' }, practice: { type: 'string' }, whenToUse: { type: 'string' }, exceptions: { type: 'string' },
      }, ['workId', 'action']),
      async execute(args) {
        await waitReady()
        if (!practice) throw new WorkshopError('not-ready', '自愿练习服务未加载。')
        const workId = requiredString(args, 'workId', 'workId')
        const action = requiredString(args, 'action', 'action')
        if (action === 'get') return await practice.get(workId)
        if (action === 'preview') return { preview: await practice.preview(workId, practiceInputFromArgs(args)) }
        if (action === 'save') return { plan: await practice.createPlan(workId, practiceInputFromArgs(args)) }
        const planId = requiredString(args, 'planId', 'planId')
        if (action === 'start') return { plan: await practice.start(workId, planId, { wait: args.wait === true }) }
        if (action === 'pause') return { plan: await practice.pause(workId, planId) }
        if (action === 'resume') return { plan: await practice.resume(workId, planId, { wait: args.wait === true }) }
        if (action === 'compare') return await practice.compare(workId, planId)
        if (action === 'evaluate') {
          return {
            plan: await practice.evaluate(workId, planId, {
              verdict: optionalString(args, 'verdict'), notes: optionalString(args, 'notes'),
              counterexample: optionalString(args, 'counterexample'), uncertainties: optionalString(args, 'uncertainties'),
              transferChapterId: optionalString(args, 'transferChapterId'),
            }),
          }
        }
        if (action === 'save_suggestion') {
          return await practice.createSuggestion(workId, planId, {
            name: optionalString(args, 'name'), practice: optionalString(args, 'practice'),
            whenToUse: optionalString(args, 'whenToUse'), exceptions: optionalString(args, 'exceptions'),
          })
        }
        if (action === 'dismiss_suggestion') return { plan: await practice.dismissSuggestion(workId, planId) }
        throw new WorkshopError('invalid-input', `未知练习动作：${action}`)
      },
    }),
  ]
}

export { jobSummary, briefChapter, errorInfo }
