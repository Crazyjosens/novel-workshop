import { WorkshopError, errorInfo } from './errors.js'
import { readService } from './dsh-compat.js'
import { readFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'

const OBJECT_OUTPUT = Object.freeze({ type: 'object', additionalProperties: true })

function objectSchema(properties, required = []) {
  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
    additionalProperties: false,
  }
}

function asArgs(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function requiredString(args, key, label = key) {
  if (typeof args[key] !== 'string' || !args[key].trim()) {
    throw new WorkshopError('invalid-input', `缺少 ${label}。`)
  }
  return args[key].trim()
}

function optionalString(args, key) {
  if (args[key] === undefined || args[key] === null) return ''
  if (typeof args[key] !== 'string') throw new WorkshopError('invalid-input', `${key} 必须是字符串。`)
  return args[key]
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
        const value = await execute(asArgs(args), exec || {})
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
    volume: chapter.volume || null,
    versionCount: (chapter.versions || []).length,
    hasOriginal: Boolean(chapter.original),
    versions: (chapter.versions || []).map(version => ({
      id: version.id,
      kind: version.kind,
      complete: version.complete !== false,
      chars: version.chars,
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
  const waitReady = async () => { await ready() }

  const tools = [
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
      description: '导入一部已有小说的 TXT/Markdown 全文：传入本地文件绝对路径 path，或直接传 text 文本。自动识别章号、卷/部标题、编码（UTF-8 / UTF-16 / GB18030 / Big5，可显式指定 encoding），并识别原书内已有的卷纲/章纲/人物设定/世界观/作者资料。无法识别时返回警告与单章兜底，之后可在右侧“手动分卷分章”校正。原始文件字节与全文原文独立保存，永不改写。',
      parameters: objectSchema({
        title: { type: 'string', description: '书名，不能为空。' },
        author: { type: 'string', description: '原作者名，可空。' },
        path: { type: 'string', description: 'TXT/MD 的本地文件路径；与 text 二选一，path 优先。' },
        text: { type: 'string', description: '直接提供的 TXT/MD 文本；仅在未提供 path 时使用。' },
        fileName: { type: 'string', description: '直接提供 text 时的文件名，可空。' },
        purpose: { type: 'string', enum: ['write', 'learn', 'both'], description: '作品用途：续写 / 只供学徒学习 / 两者都要；只记录用途，不启动学习或写作。可空。' },
        format: { type: 'string', enum: ['txt', 'md'], description: '显式指定格式；省略时按扩展名或 Markdown 标题判断。' },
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
      name: 'nw_open_work',
      description: '打开作品并读取创作资料：作品元数据、故事要求/资料、章节列表、当前确认的章节目标，以及当前章节选中的候选版本或原文片段。只读上下文（可更新作品的当前选中章节）。写作前先用它；可用 includeOriginal=true 读取导入原文而不是选中版本。',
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
        chapterIds: { type: 'array', items: { type: 'string' }, description: 'scope=selected 时要重分析的章节 ID。' },
        includeSummary: { type: 'boolean', description: '逐章完成后是否按卷汇总并生成作品档案，默认 true。' },
        segmentChars: { type: 'integer', description: '长章切片目标长度（字符），默认 3200，范围 800–12000。' },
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
        topic: { type: 'string', description: '主题或关注的问题，例如“悬念如何逐层收紧”。' },
        chapterId: { type: 'string', description: '可选：聚焦章节 ID。' },
        segmentId: { type: 'string', description: '可选：聚焦该章的分析片段 ID（如 s2），需同时给 chapterId。' },
      }, ['workId']),
      async execute(args, exec) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const result = await analysis.deepRead({
          workId,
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
      description: '在作品末尾新增一个章节，可带简单章节标题和目标。用于作者要求扩写/增加章节时。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        title: { type: 'string', description: '章节标题，省略时为“第N章”。' },
        goal: { type: 'string', description: '章节目标，可空。' },
      }, ['workId']),
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const result = await store.addChapter(workId, { title: optionalString(args, 'title'), goal: optionalString(args, 'goal') })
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
      description: '创建或修改一条待确认的创作蓝图提议。提议只写入 proposals（待确认），绝不改正式资料；在对话中向作者清楚展示提议标题、理由、后果与关键内容，作者同意后再用 nw_resolve_proposal action=accept 写入正式资料。可一次提出多个不同方向供作者选择；传入 proposalId 可编辑仍待确认的提议。changes 可包含：mode（original/continuation）；positioning（genre,targetReaders,tone,themes,readerExperience,protagonistPursuit,coreConflict,endingTendency,logline,notes）；world（setting,rules,factions,history,notes）；outline（logline,mainline,ending,plannedChapters,remainingChapters,notes）；characters（完整人物数组，每项：name,role,identity,desire,need,fear,flaw,arc,voice,secrets,relationships,notes）；volumes（完整分卷数组：title,order,startChapter,endChapter,summary,conflict,arc,ending）；chapters（按 chapterId 合并的章纲数组：title,summary,goal,action,motivation,conflict,causality,relationships,readerKnown,deferredReveal,continuity,constraints,calmChapter,notes）。positioning/world/outline 按字段合并，characters/volumes 整体替换，chapters 按章逐字段合并。每次只修改需要确认的部分；已确认资料的重大修改也必须走提议，由作者决定。',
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
      description: '把本轮续写/原创讨论写入作品讨论记录：作者回答或原话、AI 摘要、本轮少量高价值追问、指出的矛盾/取舍、推荐的学徒技法及作者决定。只记录本轮真实对话，不编造作者没说过的话。用于下一轮或下次对话接着讨论。',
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
      name: 'nw_approve_chapters',
      description: '作者确认一章或一段连续章节的章纲后，保存批准范围与关键约束。必须先有已确认为正式资料的章纲（先用 nw_resolve_proposal 接受章纲提议）。chapterIds 必须是连续的一章或连续多章；constraints 写作者要求的关键约束（可空）；批准后同步为这些章节的已确认目标，并让后续试写/整章生成可读到批准范围。再次批准会替换旧批准记录并保留历史。',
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
      description: '在已确认的正式章纲、人物、世界观、相关学徒技法、原书文风和作者选中知识基础上，生成一段可控试写并保存为独立的试写版本（不是正文，不覆盖旧稿）。可自由指定字数（unit=chars，targetChars）、段落数（unit=paragraphs，amount）或场景数（unit=scenes，amount），instruction 写本次焦点或必须/避免的内容，knowledgeIds 传作者选中的学徒知识 ID（只能选启用中且属于通用库或本作品的）。需要作品已确认的本章章纲；会流式调用当前写作模型，默认等待完成并返回 job 与 trial。旧试写保留，作者反馈后可再试；失败或停止也会保存试写残稿。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterId: { type: 'string', description: '章节 ID；省略用当前章节。' },
        unit: { type: 'string', enum: ['chars', 'paragraphs', 'scenes'], description: '试写长度单位：chars=字数（默认），paragraphs=自然段数，scenes=连续场景数。' },
        amount: { type: 'integer', description: 'unit=paragraphs/scenes 时的数量（段落 1–24，场景 1–8）；unit=chars 时可省略，由 targetChars 指定。' },
        targetChars: { type: 'integer', description: '目标字数 80–6000；段落/场景模式下作为大致长度，省略会按每段约 250 字/每场景约 800 字估算。' },
        instruction: { type: 'string', description: '本次试写焦点、语气、场景或作者反馈，可空。' },
        knowledgeIds: { type: 'array', items: { type: 'string' }, description: '作者选中的学徒知识 ID，最多 16 条；只传作者决定采用的。' },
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
          knowledgeIds: Array.isArray(args.knowledgeIds) ? args.knowledgeIds : [],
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
      description: '使用当前模型设置生成一个中文小说短片段（mode=snippet）或一章候选（mode=chapter），流式保存为新的不可变版本。默认跟随 DSH 当前模型；主模型不可用且配置了备用时最多切一次。只在作者要求试写/生成时调用；讨论充分并批准的章节可以直接整章生成，不强制先试写。若作者已用 nw_confirm_trial 确认某段试写并要求把它作为正文起点续完，传入 continueFromTrialId：已确认开头原样保留，模型只续写并保存整章新版本；此时 targetChars 指新续写的字数。不经过审稿或预算门禁；成功正文先保存，失败/停止会保留已输出残稿并返回错误，可重试。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterId: { type: 'string', description: '章节 ID；省略用作品当前章节。' },
        mode: { type: 'string', enum: ['snippet', 'chapter'], description: 'snippet=短片段（约 100–1200 字），chapter=一章候选（约 300–6000 字）；默认 chapter。' },
        targetChars: { type: 'integer', description: '期望正文长度（字符）；省略时片段约 300 字、整章约 1500 字。' },
        instruction: { type: 'string', description: '作者本次补充要求，例如场景、语气、必须出现/避免的内容；可空。' },
        continueFromTrialId: { type: 'string', description: '可选：作者已确认的试写 ID（trial_...）。仅用于 mode=chapter，把它原样作为正文起点续完整章。' },
      }, ['workId']),
      async execute(args, exec) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const started = await runner.start({
          workId,
          chapterId: typeof args.chapterId === 'string' && args.chapterId.trim() ? args.chapterId.trim() : undefined,
          mode: args.mode === 'snippet' ? 'snippet' : 'chapter',
          targetChars: Number.isFinite(args.targetChars) ? args.targetChars : undefined,
          instruction: optionalString(args, 'instruction'),
          continueFromTrialId: optionalString(args, 'continueFromTrialId'),
        })
        const finalJob = await runner.wait(started.jobId, exec?.signal)
        return jobSummary(finalJob || started, false)
      },
    }),
    makeTool({
      name: 'nw_read_memory',
      description: '读取本书的跨章记忆：各章摘要、重要事件、人物状态/所知/关系、时间线、世界事实、伏笔、已揭晓、未解决事件及正文出处（章节+版本+原文摘句）；同时返回受影响提醒（前章改动后后面章节需要核对、记忆失败、当前选中版本与记忆来源不一致）。不传 chapterId 时给出当前章完整记录与其他章简要列表；includeAll=true 返回全部完整记录。只读。',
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
      description: '保存作者对跨章记忆的纠正（仅作者明确要求时使用）：可改 summary，或用数组整体替换 events、characters、timeline、worldFacts、foreshadowing、reveals、unresolved、canonSignals；confirmed=true 标记已核对。数组项可以是字符串（普通条目直接写文本；characters 用“姓名｜状态｜所知｜关系”；timeline 用“时间｜事件”；foreshadowing 可用“[已收束]”前缀）或对象。纠正会标为 origin=author 并带当前章节/版本出处。传 batchId 时纠正的是未验收批次的工作记忆（需先暂停批次）；不传则纠正正式记忆。只保存记忆，不改正文、不改正式蓝图。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterId: { type: 'string', description: '章节 ID；省略用当前章节。' },
        batchId: { type: 'string', description: '可选：纠正该未验收批次的工作记忆而不是正式记忆。' },
        summary: { type: 'string', description: '纠正后的章节摘要。' },
        events: { type: 'array', items: { type: 'object', additionalProperties: true }, description: '重要事件数组（字符串或 {text,quote,importance}）。传 [] 可清空。' },
        characters: { type: 'array', items: { type: 'object', additionalProperties: true }, description: '人物状态/所知/关系数组（字符串或 {name,state,knowledge,relationships,quote}）。' },
        timeline: { type: 'array', items: { type: 'object', additionalProperties: true }, description: '时间线数组（字符串或 {time,text,quote}）。' },
        worldFacts: { type: 'array', items: { type: 'object', additionalProperties: true }, description: '世界事实数组。' },
        foreshadowing: { type: 'array', items: { type: 'object', additionalProperties: true }, description: '伏笔数组（{text,status:open|resolved,quote}）。' },
        reveals: { type: 'array', items: { type: 'object', additionalProperties: true }, description: '本章已揭晓信息数组。' },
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
        const patch = {}
        if (typeof args.summary === 'string') patch.summary = args.summary
        for (const key of ['events', 'characters', 'timeline', 'worldFacts', 'foreshadowing', 'reveals', 'unresolved', 'canonSignals']) {
          if (Array.isArray(args[key])) patch[key] = args[key]
        }
        if (typeof args.confirmed === 'boolean') patch.confirmed = args.confirmed
        if (typeof args.clearRecheck === 'boolean') patch.clearRecheck = args.clearRecheck
        if (typeof args.note === 'string') patch.note = args.note
        const batchId = typeof args.batchId === 'string' && args.batchId.trim() ? args.batchId.trim() : ''
        return await memory.updateChapter(workId, chapterId, patch, { batchId })
      },
    }),
    makeTool({
      name: 'nw_maintain_memory',
      description: '用 memory 路由立即提取/更新正式记忆（会真实调用模型）。不指定章节时默认只补“还没有匹配当前选中版本的记忆”的章节；传 chapterIds 或 chapterId 可重新提取指定章；force=true 时才重做已有匹配记忆（同一版本上作者纠正过的内容会保留，不会静默覆盖）。某章失败会在该章记录 memory-failed，正文不受影响，其他章继续。返回每章结果、提醒和待确认的记忆提议。',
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
      description: '预览/查看写作上下文：固定读取的本书创作方向、当前章纲、相关人物与世界规则、最近正文/摘要；按当前章人物/场景用 MiniSearch 从旧章记忆和已启用学徒技法中检索少量资料；返回每项资料的标题、理由、来源、字数、命中分数、预算（随真实模型上下文窗口调节）和提示预览。也返回这本书上次实际生成时记录的上下文清单。只读，不调用写作模型。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterId: { type: 'string', description: '章节 ID；省略用当前章节。' },
        instruction: { type: 'string', description: '可选：模拟本次写作补充要求，用于查看会检索到哪些资料。' },
        includePrompt: { type: 'boolean', description: '是否返回组装后的提示文本（最多 16000 字预览，默认 true）。' },
      }, ['workId']),
      isConcurrencySafe: () => true,
      async execute(args) {
        await waitReady()
        const workId = requiredString(args, 'workId', 'workId')
        const built = await context.build({
          workId,
          chapterId: typeof args.chapterId === 'string' && args.chapterId.trim() ? args.chapterId.trim() : undefined,
          instruction: optionalString(args, 'instruction'),
          mode: 'chapter', targetChars: 1500, persist: false,
        })
        const log = await context.getLog(workId)
        const lastUsed = (log.entries || []).find(entry => entry.chapterId === built.summary.chapterId) || null
        const { promptPreview, ...summary } = built.summary
        return {
          preview: summary,
          lastUsedForChapter: lastUsed,
          ...(args.includePrompt === false ? {} : { prompt: built.prompt.slice(0, 16000), promptTruncated: built.prompt.length > 16000 }),
          promptChars: built.prompt.length,
        }
      },
    }),
    makeTool({
      name: 'nw_start_batch',
      description: '在作者已确认章纲并已用 nw_approve_chapters 批准的连续章节范围内开始批量创作；范围就是上限，不会越界。每章写完立即保存，按 autoReview 设置可选审稿修订，并把该章记忆写入本批独立工作记忆后自动进入下一章；已有完整正文的章节不会重复生成。必须由作者明确要求批量后才能调用；默认立即返回，可用 wait=true 等待处理完或停在失败/暂停。未验收批次不更新正式记忆，作者最终验收时用 nw_batch_control action=accept。',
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
        wait: { type: 'boolean', description: '是否等待批次处理完或停在失败/暂停后返回（默认 false 立即返回）。' },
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
        const workId = requiredString(args, 'workId', 'workId')
        const batchId = typeof args.batchId === 'string' && args.batchId.trim() ? args.batchId.trim() : undefined
        const action = requiredString(args, 'action', 'action')
        const input = {
          chapterId: typeof args.chapterId === 'string' && args.chapterId.trim() ? args.chapterId.trim() : undefined,
          step: typeof args.step === 'string' && args.step.trim() ? args.step.trim() : undefined,
          note: optionalString(args, 'note'),
        }
        let result
        if (action === 'pause') result = await batch.pause(workId, batchId)
        else if (action === 'resume') result = await batch.resume(workId, batchId)
        else if (action === 'retry') result = await batch.retry(workId, batchId, input)
        else if (action === 'continue') result = await batch.continueAfterFailure(workId, batchId, input)
        else if (action === 'skip') result = (args.target === 'chapter' || (args.step === 'write' && args.target !== 'step'))
          ? await batch.skipChapter(workId, batchId, input)
          : await batch.skipStep(workId, batchId, input)
        else if (action === 'end') result = await batch.end(workId, batchId)
        else if (action === 'accept') result = await batch.accept(workId, batchId, input)
        else if (action === 'regenerate') result = await batch.regenerate(workId, batchId, input)
        else throw new WorkshopError('invalid-input', `未知批量动作：${action}`)
        const resolvedBatchId = result?.batch?.batchId || batchId || result?.batchId
        if (args.wait === true && ['resume', 'retry', 'continue', 'skip', 'regenerate'].includes(action) && resolvedBatchId) {
          return await batch.wait(workId, resolvedBatchId)
        }
        return result
      },
    }),
    makeTool({
      name: 'nw_review_chapter',
      description: '用 review 路由审稿或改稿（不写正文以外的设定）。action=review 只审不改；action=revise（默认）按作者选择的有限轮数（rounds 1–5，默认1）逐轮审读并保存修订稿，每轮另存新的不可变版本并选中，初稿与中间版本都保留。可传 targetParagraphs（1-based 非空段落序号）只改作者选中的段落（其余段落本地保持原样），preserveQuotes 指定必须逐字保留的原文片段（丢失则本次修订不采用），instructions 为作者本次反馈。修订稿过短/异常膨胀会拒绝。wait=false 时立即返回任务 ID，可配 nw_get_review / nw_stop_review 查看与停止；失败/停止不删正文、不阻塞写作。action=rewrite 则走写作路由整章重写（旧版本保留）。',
      parameters: objectSchema({
        workId: { type: 'string', description: '作品 ID。' },
        chapterId: { type: 'string', description: '章节 ID；省略用当前章节。' },
        action: { type: 'string', enum: ['review', 'revise', 'rewrite'], description: 'review 只审不改；revise 审读并按有限轮数改稿；rewrite 整章重写。省略时按 revise 且 revise=false 为只审。' },
        revise: { type: 'boolean', description: '兼容参数：false 表示只审不改（等价 action=review）。' },
        rounds: { type: 'integer', description: '自动改稿轮数 1–5，默认 1。' },
        instructions: { type: 'string', description: '作者本次审稿/改稿反馈或焦点，可空。' },
        versionId: { type: 'string', description: '要审/改的版本号；省略用当前选中稿。' },
        targetParagraphs: { type: 'array', items: { type: 'integer' }, description: '只改这些段落（非空行从 1 开始计数）；其余段落保持原样。' },
        preserveQuotes: { type: 'array', items: { type: 'string' }, description: '必须逐字保留的原文片段（试写已确认开头、作者选定句段等）。' },
        targetChars: { type: 'integer', description: 'action=rewrite 时的目标字数，默认 1500。' },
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
        const action = args.action === 'review' ? 'review' : args.action === 'rewrite' ? 'rewrite' : (args.revise === false ? 'review' : 'revise')
        if (action === 'rewrite') {
          return await review.rewrite(workId, chapterId, { instructions: optionalString(args, 'instructions'), targetChars: Number.isFinite(args.targetChars) ? args.targetChars : undefined })
        }
        const job = await review.start({
          workId, chapterId, action,
          rounds: Number.isFinite(args.rounds) ? args.rounds : 1,
          instructions: optionalString(args, 'instructions'),
          versionId: typeof args.versionId === 'string' && args.versionId.trim() ? args.versionId.trim() : undefined,
          targetParagraphs: Array.isArray(args.targetParagraphs) ? args.targetParagraphs : [],
          preserveQuotes: Array.isArray(args.preserveQuotes) ? args.preserveQuotes : [],
        })
        if (args.wait === false) return { job }
        const finished = await review.waitFor(workId, job.jobId, { timeoutMs: 240000 })
        let memoryUpdate = null
        if (finished.status === 'done' && Array.isArray(finished.savedVersionIds) && finished.savedVersionIds.length > 0) {
          try { memoryUpdate = await memory.maintainAfterSave({ workId, chapterId, versionId: finished.savedVersionIds[finished.savedVersionIds.length - 1], kind: 'reviewed' }) } catch (error) { memoryUpdate = { status: 'failed', error: errorInfo(error) } }
        }
        return { job: finished, ...(memoryUpdate ? { memoryUpdate } : {}) }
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
      description: '查看一次生成任务的状态、阶段、已输出字数、实际调用 provider/model、各次尝试与用量、错误和保存的版本 ID。只读。',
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
      description: '停止一次正在进行的生成任务。已输出的内容会作为不完整候选版本保留；已经结束的任务返回原状态。',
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
      }),
      async execute(args) {
        await waitReady()
        const patch = {}
        for (const key of ['analysis', 'plan', 'write', 'review', 'memory', 'fallback']) {
          if (Object.prototype.hasOwnProperty.call(args, key)) patch[key] = optionalString(args, key)
        }
        if (Object.keys(patch).length === 0) throw new WorkshopError('invalid-input', '没有提供要保存的模型路由字段。')
        await models.saveRoutes(patch)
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
      }, ['workId', 'feedbackId']),
      async execute(args) {
        await waitReady()
        return await feedback.derive(requiredString(args, 'workId', 'workId'), requiredString(args, 'feedbackId', 'feedbackId'), {
          scope: args.scope === 'general' ? 'general' : 'work', status: args.status === 'active' ? 'active' : 'candidate',
          name: optionalString(args, 'name'), dimension: optionalString(args, 'dimension'), practice: optionalString(args, 'practice'),
          whenToUse: optionalString(args, 'whenToUse'), effect: optionalString(args, 'effect'), exceptions: optionalString(args, 'exceptions'),
          authorNote: optionalString(args, 'authorNote'),
        })
      },
    }),
    makeTool({
      name: 'nw_revoke_knowledge',
      description: '撤销由某条反馈提炼出的技法（从学徒库移除由它生成的知识条目），并标记该反馈为 revoked。原始反馈仍保留。',
      parameters: objectSchema({ workId: { type: 'string' }, feedbackId: { type: 'string' } }, ['workId', 'feedbackId']),
      async execute(args) {
        await waitReady()
        return await feedback.revoke(requiredString(args, 'workId', 'workId'), requiredString(args, 'feedbackId', 'feedbackId'))
      },
    }),
    makeTool({
      name: 'nw_list_versions',
      description: '列出章节正文的不可变版本历史（版本号、类型、来源、字数、时间、备注、是否当前选中），可按 chapterId 过滤。只读。',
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
      description: '导出作品为 UTF-8 TXT 或 Markdown 文件（保存到数据目录 exports/<workId>/ 并返回路径、字数、章节数与预览）。scope=selected 导出各章当前选中稿；scope=original 导出只读原文。原文本身不会被修改。',
      parameters: objectSchema({ workId: { type: 'string' }, format: { type: 'string', enum: ['txt', 'md'] }, scope: { type: 'string', enum: ['selected', 'original'] } }, ['workId']),
      async execute(args) {
        await waitReady()
        const result = await versioning.exportWork(requiredString(args, 'workId', 'workId'), { format: args.format === 'md' ? 'md' : 'txt', scope: args.scope === 'original' ? 'original' : 'selected' })
        const { text, ...meta } = result
        return { ...meta, textPreview: String(text || '').slice(0, 800) }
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
  ]

  for (const tool of tools) {
    const register = () => toolsService.register(tool)
    if (typeof ctx.effect === 'function') ctx.effect(register, `novel-workshop: agent tool ${tool.name}`)
    else register()
  }
  return tools.map(tool => tool.name)
}

export { jobSummary, briefChapter, errorInfo }
