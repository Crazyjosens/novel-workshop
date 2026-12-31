import { createToolDefinitions } from './tools.js'

// Explicit allowlist: never expose the entire DSH registry to a single-book client.
const allowed = new Set([
  'nw_start_analysis', 'nw_get_analysis_progress', 'nw_cancel_analysis',
  'nw_read_work_archive', 'nw_search_archive', 'nw_deep_read',
  'nw_search_knowledge', 'nw_save_knowledge', 'nw_manage_knowledge', 'nw_get_learning_questions',
  'nw_list_feedback', 'nw_record_feedback', 'nw_record_version_feedback', 'nw_decide_feedback', 'nw_derive_knowledge',
  'nw_add_chapter', 'nw_save_chapter_goal', 'nw_read_blueprint', 'nw_propose_blueprint',
  'nw_resolve_proposal', 'nw_approve_chapters', 'nw_read_memory',
  'nw_check_text', 'nw_get_checks', 'nw_review_chapter', 'nw_get_review', 'nw_stop_review',
])
const confirmed = new Set([
  'nw_start_analysis', 'nw_deep_read', 'nw_review_chapter', 'nw_add_chapter',
  'nw_save_chapter_goal', 'nw_resolve_proposal', 'nw_approve_chapters',
  'nw_save_knowledge', 'nw_manage_knowledge', 'nw_derive_knowledge',
  'nw_record_feedback', 'nw_record_version_feedback', 'nw_decide_feedback',
])
const descriptions = {
  nw_read_blueprint: '默认返回本书正式蓝图、当前批准和待确认提议。details=true 另含目录、历史、试写及档案。单章资料优先 nw_materials。',
  nw_start_analysis: '调用模型，立即返回任务。明确 scope。selected 重做指定章，missing 可带原 chapterIds 仅续做未完成部分，all 重做全书，summary 重新汇总。暂停用 nw_cancel_analysis，查看 nw_get_analysis_progress。汇总可能产生本书技法及通用候选。',
  nw_review_chapter: '调用审稿模型，只审或旁批，不改稿。指定章节及候选 versionId，立即返回任务，用 nw_get_review 查询。正文修改交回外部写作模型。',
  nw_manage_knowledge: '仅管理本书技法。作者确认后可启用、停用、收藏、取消收藏或评分。',
  nw_search_knowledge: '按条件检索授权作品的学徒写法。筛选候选用 status=candidate。',
  nw_save_knowledge: '保存或编辑本书技法，新条目默认 candidate。仅作者同意启用时用 active。',
  nw_derive_knowledge: '从本书已接受的反馈提炼本书技法。默认 candidate，作者同意启用才传 active。',
  nw_get_learning_questions: '从本书反馈提取值得学习的问题，只读。',
  nw_check_text: '对指定章的选中稿或指定 versionId 做本地检查，不调用模型。命中仅供参考。',
}

function expose({ name, description, parameters, execute }) {
  const properties = { ...parameters.properties, workId: { type: 'string', description: '当前授权作品 ID' } }
  const required = new Set(['workId', ...(parameters.required || [])])
  if (name === 'nw_read_blueprint') {
    properties.details = { type: 'boolean', description: '默认 false。查询历史或需要完整资料时用 true。' }
    properties.includeTrialText = { type: 'boolean', description: '是否附试写全文，默认 false。' }
    properties.recentChapters = { type: 'integer', description: '附最近 0–6 章原文结尾，默认 0。' }
  }
  if (name === 'nw_get_analysis_progress') {
    properties.details = { type: 'boolean', description: '默认仅返回计数和任务摘要。true 附全目录进度及尝试明细。单章分析请传 chapterId。' }
  }
  if (confirmed.has(name)) {
    properties.authorConfirmed = { type: 'boolean', const: true, description: '仅在作者已授权本次范围时传 true，不必重复询问。' }
    required.add('authorConfirmed')
  }
  if (name === 'nw_get_learning_questions') delete properties.workIds
  if (name.endsWith('_knowledge')) delete properties.scope
  if (name === 'nw_manage_knowledge') properties.action = { type: 'string', enum: ['enable','disable','favorite','unfavorite','rate'] }
  if (name === 'nw_start_analysis') {
    delete properties.wait
    properties.includeSummary = { type: 'boolean', description: '默认 false，分批完成后用 summary 一次汇总。传 true 时会额外调用模型汇总已分析章节。' }
    required.add('scope')
  }
  if (name === 'nw_review_chapter') {
    for (const key of ['revise','rounds','wait','preserveQuotes','targetChars']) delete properties[key]
    properties.action = { type: 'string', enum: ['review', 'annotate'] }
  }
  if (['nw_review_chapter','nw_check_text','nw_get_checks','nw_save_chapter_goal'].includes(name)) required.add('chapterId')
  const inputSchema = { ...parameters, properties, required: [...required] }
  return { name, description: descriptions[name] || description, inputSchema, execute }
}

function checkInput({ properties, required }, args) {
  for (const key of required) if (args[key] == null || (args[key] === '' && key !== 'goal')) throw Error('缺少参数 ' + key)
  for (const [key, value] of Object.entries(args)) {
    const field = properties[key]
    if (!Object.hasOwn(properties, key)) throw Error('不支持的参数 ' + key)
    const valid = field.type === 'array' ? Array.isArray(value)
      : field.type === 'integer' ? Number.isInteger(value)
      : typeof value === field.type && value !== null && !Array.isArray(value)
    if (!valid || (field.enum && !field.enum.includes(value)) || (field.const !== undefined && value !== field.const))
      throw Error('参数无效 ' + key)
  }
  for (const id of [args.jobId, args.chapterId, ...(args.chapterIds || [])]) {
    if (id !== undefined && (typeof id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(id))) throw Error('章节或任务 ID 无效')
  }
}

export function workflowTools(services = {}) {
  const definitions = createToolDefinitions({ ...services, ready: () => services.ready })
    .filter(tool => allowed.has(tool.name)).map(expose)
  definitions.push({
    name: 'nw_model_routes',
    description: '只读查询 DSH 拆书、精读、审稿和记忆路由及可选 provider/model。枚举不保证调用成功。不会改设置或调用写作模型。',
    inputSchema: { type: 'object', properties: { workId: { type: 'string' } }, required: ['workId'], additionalProperties: false },
    async execute() {
      const catalog = await services.models.catalog()
      const routes = {}
      for (const stage of ['analysis','review','memory']) {
        try {
          const { provider, model, source } = await services.models.resolveRoute(stage)
          routes[stage] = { provider, model, source }
        } catch { routes[stage] = null }
      }
      return { routes, enumerable: catalog.enumerable, models: catalog.models.map(m => m.provider + '/' + m.id) }
    },
  })
  return new Map(definitions.map(tool => [tool.name, tool]))
}

// A long book can have thousands of model attempts. Polling should not replay them.
function compactProgress(result) {
  const { progress } = result
  delete progress.chapters
  if (progress.summary?.coverage) {
    delete progress.summary.coverage.chapterUpdatedAt
    delete progress.summary.coverage.analyzedChapterIds
  }
  for (const job of [result.job, progress.activeJob, progress.lastJob]) {
    if (!job) continue
    delete job.attempts
    delete job.targets
  }
}

export async function runWorkflow(tool, input, { workId, knowledge, blueprint }) {
  if (input.workId !== workId) throw Error('作品不匹配')
  checkInput(tool.inputSchema, input)
  const { name } = tool
  const args = { ...input }
  delete args.authorConfirmed
  if (name === 'nw_start_analysis' && args.chapterIds && !['missing','selected'].includes(args.scope))
    throw Error('限定章节请使用 selected 或 missing')
  if (name === 'nw_start_analysis') args.includeSummary = args.scope === 'summary' || args.includeSummary === true
  if (name === 'nw_read_blueprint') {
    args.includeTrialText ??= false
    args.recentChapters ??= 0
    if (!args.details && !args.includeTrialText && !args.recentChapters) {
      const state = await blueprint.getState(workId, { includeTrialText: false, trialLimit: 1 })
      return { workId, revision: state.revision, blueprint: state.blueprint, approvals: state.approvals,
        pendingProposals: state.pendingProposals, approvedChapterIds: state.approvedChapterIds, compact: true }
    }
  }
  if (name === 'nw_review_chapter') args.wait = false
  if (name.endsWith('_knowledge')) {
    if (args.id !== undefined) {
      const item = await knowledge.get(args.id.trim())
      if (item.scope !== 'work' || item.workId !== workId) throw Error('仅可编辑本书技法')
    }
    if (name !== 'nw_manage_knowledge') args.scope = 'work'
    if (name === 'nw_save_knowledge') {
      if (!args.id?.trim()) args.status ??= 'candidate'
      if (args.source) args.source = { ...args.source, workId }
    }
  }
  const result = await tool.execute(args)
  if (result?.progress && !args.details) compactProgress(result)
  return result
}
