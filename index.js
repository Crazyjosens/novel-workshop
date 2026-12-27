/**
 * Novel Workshop (小说工作室) — Host entry for DeepSeek Harness.
 *
 * The manifest declares no engines.dsh gate. DSH surfaces are resolved and
 * feature-checked at runtime (src/dsh-compat.js), so a DSH upgrade degrades
 * individual capabilities instead of disabling the whole bundle.
 *
 * Registers:
 *  - one owner-only Connection RPC channel used by the right-sidebar panel;
 *  - the native nw_* tools backed by the same store and streaming job runner;
 *  - a short system-prompt note pointing the model at those tools.
 *
 * File loading follows the installed DSH bundle contract: package.json declares
 * dsh.bundle.patch, cordis.patch.yml inserts this package row, and this module
 * exports the apply function with its injected services.
 */
import { createJobRunner } from './src/generate.js'
import { createAnalysisService } from './src/analysis.js'
import { createBatchService } from './src/batch.js'
import { createBlueprintService } from './src/blueprint.js'
import { createContextService } from './src/context.js'
import { createSelectionLookup } from './src/selection-lookup.js'
import { createKnowledgeService } from './src/knowledge.js'
import { createMemoryService } from './src/memory.js'
import { createModelService } from './src/models.js'
import { createRpcHandler } from './src/rpc.js'
import { createStore, resolveDataRoot } from './src/store.js'
import { registerNovelWorkshopTools } from './src/tools.js'
import { createQualityService } from './src/checks.js'
import { createFeedbackService } from './src/feedback.js'
import { createReviewService } from './src/review.js'
import { createVersioningService } from './src/versioning.js'
import { createTaskService } from './src/tasks.js'
import { createCompatTracker, errorText, readService, whenService } from './src/dsh-compat.js'

export const name = 'novel-workshop'
// 不在加载时硬性声明 DSH 服务：服务在 apply 内按需解析，缺失或改名时只降级对应功能。
// 插件清单也不声明 engines.dsh，避免 DSH 升级后被版本范围整体拦下（见 README「DSH 兼容性」）。
export const inject = []
export const PACKAGE_VERSION = '0.6.0'
export const RPC_CHANNEL = '/novel-workshop'
// V0.6-03 exposes preview/batch import through this same RPC channel.

const PROMPT = [
  '## 小说工作室（Novel Workshop）',
  'DSH 左侧入口“小说工作室”和“学徒”的主工作区与右侧栏过渡入口已接通，新工具前缀 nw_* 可用。作品、原文、章节目标、正文版本、生成任务和模型设置由 novel-workshop-data 保存；请使用 nw_* 工具读写，不要直接改这些数据文件。',
  '写作/试写前用 nw_open_work 读取作品资料、故事要求、章节目标与当前底稿；只有作者在当前对话明确确认的章节目标才用 nw_save_chapter_goal 保存。',
  '作者要求试写或生成候选时，用 nw_generate_candidate（mode=snippet 为短片段，mode=chapter 为一章候选）。工具会流式调用模型并把成功正文先保存为不可变新版本；失败或停止时保留残稿并返回具体错误，可重试。没有审稿/预算门禁。',
  '模型默认跟随 DSH 当前模型；nw_get_model_settings 可查看真实枚举和阶段路由，nw_save_model_settings 可保存拆书/规划/写作/审稿/记忆/备用设置。不要声称未配置的模型已切换成功。',
  '导入原文始终只读保留在作品 source 目录；手动分卷分章只在右侧面板中进行，不改写原文字句。',
  '拆书分析（阶段 02）：用 nw_start_analysis 启动或续做（scope=missing 跳过已处理章，scope=selected 重分析选定章，scope=all 全部重来，scope=summary 只重汇总），用 nw_get_analysis_progress 读每章真实状态，用 nw_cancel_analysis 停止。每章按场景/连续文本切片，逐片结果即时保存；某章失败不影响其他章。用 nw_read_work_archive / nw_search_archive 读作品档案、回答角色事件技法问题；nw_deep_read 做专项精读；nw_update_archive 保存作者逐项修订；nw_attach_outline 保存作者另附纲要。',
  '学徒知识：nw_search_knowledge 搜索跨作品通用技法与带 workId 的作品专属条目；nw_save_knowledge / nw_manage_knowledge 新增、编辑、筛选、收藏、评分、停用、删除。通用库只收可跨书复用的技法，书内具体事实不进入通用设定。原书既有纲要标记为 explicit，作者附加标记为 author，AI 推断标记为 inferred，不得混淆。未处理的章节不能声称读过；回答覆盖范围时以分析进度的 honestNote 为准。',
  '创作蓝图（阶段 03）：继续讨论前先用 nw_read_blueprint 读取正式定位/主题/读者体验/主角追求/核心矛盾/世界观/人物/总纲/卷纲/章纲、待确认提议、批准范围与试写。续写模式必须结合原书档案与 recentOriginal 近期原文；原创模式从灵感出发，每轮只问少量最有价值的问题，指出设想中的矛盾与选择后果，得到作者回答后再推进，不替作者编答案。需要推荐学徒技法时先 nw_search_knowledge，说明为什么适合并由作者决定。',
  'AI 所有对正式蓝图的修改都先用 nw_propose_blueprint 保存为待确认提议（可列多个有理由的可选方向），在对话中展示提议、理由与后果；只有作者在当前对话明确认可后才用 nw_resolve_proposal action=accept 写入正式资料，拒绝则保留提议并标 rejected。作者在侧栏的直接编辑也是正式资料；不要把手动编辑后的旧提议强行覆盖，冲突时重新读取并修订/新建提议。用 nw_record_discussion 记录本轮作者回答、追问、矛盾与取舍，方便下次继续。',
  '章纲讨论要覆盖人物行动、动机、冲突、因果、关系、读者已知/暂缓揭晓和必要承接；平静章可自然发展，不机械套反转。作者确认一章或连续章节后，用 nw_approve_chapters 保存批准范围与关键约束（章纲必须先经 nw_resolve_proposal 确认为正式资料）。',
  '试写与续写（阶段 03）：用 nw_generate_trial 做可控试写，可自由指定字数、段落数或场景数、焦点，并传入作者选中的 knowledgeIds；必须已有正式章纲。试写保存在独立版本，用 nw_trial_feedback 记录反馈/弃用，要求再试就重新生成而不是覆盖旧稿，作者满意后用 nw_confirm_trial 确认为正文起点。之后用 nw_generate_candidate 传 continueFromTrialId 续完整章，已确认开头原样保留，不能重复或改写；讨论充分且作者批准后，也可不先试写直接用 nw_generate_candidate 生成完整章节候选。',
  '跨章记忆（阶段 04）：整章候选保存后默认自动用 memory 路由维护正式记忆（章摘要、事件、人物状态/所知/关系、时间线、世界事实、伏笔、已揭晓、未解决事件）；失败时正文仍可读，任务会显示 memory=failed。用 nw_read_memory 查看摘要、事实、来源与受影响提醒；作者要求纠正时用 nw_update_memory（传入 batchId 可纠正未验收批次的工作记忆）。记忆里发现重大设定/主线变化只会生成“记忆发现”待确认提议，不会覆盖正式资料；继续修改正式蓝图仍走 nw_propose_blueprint/nw_resolve_proposal。',
  '写作上下文（阶段 04）：nw_generate_candidate/nw_generate_trial 现在会用 context 自动组装：固定读取创作方向、当前章纲、相关人物与世界规则、最近正文与最近摘要，再按当前章人物/场景检索少量旧章记忆和已启用学徒技法（MiniSearch 中文词/别名匹配；作品专属不跨书；作者本次要求优先）。可用 nw_get_context 查看将要使用/上次实际使用的关键资料、检索命中与预算；不要一次把所有章节或知识卡塞进请求。',
  '批量创作（阶段 04）：只有作者已确认章纲并在 nw_approve_chapters 批准范围内的连续章节才能用 nw_start_batch 批量生成；范围即上限。每章写完立即保存，可选用 review 路由自动审稿修订（autoReview），并把该章记忆写入本批独立工作记忆供下一章使用；下一步自动继续，无需逐章确认。用 nw_batch_status 看进度、实际前章记忆、错误。失败会停在 awaiting-choice：按作者选择用 nw_batch_control action=retry（step=write/review/memory 或 chapterId）、continue（编辑/选中完整稿后继续）、skip（明确跳过本章/步骤）、end；paused 状态用 resume 恢复，已完成章节不会重写。批次最终由作者明确同意后用 action=accept 验收，验收时才把批次记忆按各章当前选中版本并入正式记忆；nw_batch_control action=regenerate 可重写指定章（旧版本保留，后文只提醒不删除）。',
  '深度打磨（阶段 05）：写作提示自动按情境加入旁白/对白分工、人物独立目标、因果后果、信息释放、节奏与留白，不套固定情节模板或词汇黑名单。nw_check_text 运行 Renwei 局部诊断与 Oh Story 重复/退化检查（含文风指纹对照），返回具体位置与建议；命中只是线索，不代表 AI 率或质量结论。nw_manage_quality 可按本书忽略单条、停用规则或标记例外。nw_review_chapter 默认只审不改；action=revise 可指定 rounds(1–5)、targetParagraphs（只改选中段落）、preserveQuotes（指定保留片段）与 instructions，每轮修订另存新版本、初稿保留、可随时 nw_stop_review 停止；action=rewrite 整章重写。',
  '版本与学徒（阶段 05）：nw_list_versions / nw_diff_versions / nw_restore_version 查看差异与回退（回退保存为新版本，不删旧稿）；nw_backup_work / nw_list_backups 做简单备份；nw_export_work 导出 TXT/MD；作品级 Git 快照默认关闭，仅作者要求时 nw_enable_snapshots 开启，nw_snapshot_work 保存、nw_snapshot_log/diff 查看、nw_restore_snapshot 恢复为新候选，活动书稿不会被重置。nw_record_feedback 记录作者明确意见/评分，作者手动保存的改动会自动记录为反馈证据；nw_list_feedback 查看；nw_derive_knowledge 从接受（未退回）的反馈形成可编辑的本书或通用技法（默认 candidate，作者启用后才进入写作检索）；nw_revoke_knowledge 撤销。退回内容不作为正面示例。',
].join('\n')

export function apply(ctx, config = {}) {
  const dataRoot = resolveDataRoot(config)
  const compat = createCompatTracker()
  const store = createStore(dataRoot)
  const models = createModelService({
    root: dataRoot,
    getLlm: () => readService(ctx, 'llm'),
    getSelection: () => {
      const selection = readService(ctx, 'agentDefaultModel')
      return typeof selection?.currentSelection === 'function' ? selection.currentSelection() : null
    },
  })
  models.setUsageLoader(() => store.readUsageSummary())
  const knowledge = createKnowledgeService({ dataRoot })
  const analysis = createAnalysisService({ store, models, knowledge })
  const blueprint = createBlueprintService({ store, knowledge, analysis })
  const memory = createMemoryService({ store, models, blueprint })
  const context = createContextService({ store, blueprint, memory, knowledge, models })
  const selectionLookup = createSelectionLookup({ store, analysis, blueprint, memory })
  const runner = createJobRunner({ store, models, blueprint, context, memory })
  const batch = createBatchService({ store, runner, models, memory, blueprint })
  const quality = createQualityService({ store, analysis })
  const feedback = createFeedbackService({ dataRoot, store, knowledge })
  const review = createReviewService({ store, models, blueprint, feedback, runner })
  const versioning = createVersioningService({ dataRoot, store, blueprint, memory, knowledge })
  const tasks = createTaskService({ store, analysis, batch, review })
  const boot = (async () => {
    await store.init()
    await knowledge.init()
    try {
      const recovered = await store.recoverOrphanedJobs()
      if (recovered > 0) console.warn(`[novel-workshop] recovered ${recovered} interrupted generation job(s)`)
    } catch (error) {
      console.error('[novel-workshop] interrupted-job recovery failed:', error)
    }
    try {
      const recovered = await analysis.recoverInterrupted()
      if (recovered > 0) console.warn(`[novel-workshop] marked ${recovered} interrupted analysis job(s) as failed; saved chapter results are kept`)
    } catch (error) {
      console.error('[novel-workshop] interrupted-analysis recovery failed:', error)
    }
    try {
      const recovered = await blueprint.recoverOrphanedTrials()
      if (recovered > 0) console.warn(`[novel-workshop] preserved ${recovered} interrupted trial draft(s)`)
    } catch (error) {
      console.error('[novel-workshop] interrupted-trial recovery failed:', error)
    }
    try {
      const recovered = await batch.recoverInterrupted()
      if (recovered > 0) console.warn(`[novel-workshop] paused ${recovered} interrupted batch(es); saved chapters are kept`)
    } catch (error) {
      console.error('[novel-workshop] interrupted-batch recovery failed:', error)
    }
    try {
      const recovered = await review.recoverInterrupted()
      if (recovered > 0) console.warn(`[novel-workshop] marked ${recovered} interrupted review job(s) as cancelled; saved versions are kept`)
    } catch (error) {
      console.error('[novel-workshop] interrupted-review recovery failed:', error)
    }
  })()
  const handler = createRpcHandler({ ready: () => boot, store, runner, models, analysis, knowledge, blueprint, memory, context, batch, tasks, quality, feedback, review, versioning, selectionLookup, compat: () => compat.snapshot() })

  ctx.effect(() => () => runner.dispose(), 'novel-workshop: abort active generation on unload')
  ctx.effect(() => () => analysis.dispose(), 'novel-workshop: abort active analysis on unload')
  ctx.effect(() => () => batch.dispose(), 'novel-workshop: pause active batches on unload')
  ctx.effect(() => () => review.dispose(), 'novel-workshop: abort active review jobs on unload')

  // Every DSH surface is registered independently: one changed/missing API must
  // not abort the other registrations or the whole plugin load.
  // connection.rpc.handle needs the webServer to mount its route; waiting only
  // for connection can register before webServer is active and silently lose
  // the channel (the panel then gets HTTP 405). Wait for both together.
  whenService(ctx, ['connection', 'webServer'], (hostCtx, connection) => {
    if (typeof connection?.rpc?.handle !== 'function') {
      compat.issue('connection.rpc.handle', '当前 DSH 版本没有 connection.rpc.handle，右侧面板无法连接小说工作室。')
      return
    }
    try {
      hostCtx.effect(() => connection.rpc.handle(RPC_CHANNEL, handler), 'novel-workshop: RPC channel')
    } catch (error) {
      compat.issue('connection.rpc.handle', `注册 RPC 通道失败：${errorText(error)}`)
    }
  })
  whenService(ctx, 'systemPrompt', (hostCtx, systemPrompt) => {
    if (typeof systemPrompt?.section !== 'function') {
      compat.issue('systemPrompt.section', '当前 DSH 版本没有 systemPrompt.section，模型不会自动看到小说工作室说明；nw_* 工具仍可使用。')
      return
    }
    try {
      hostCtx.effect(() => systemPrompt.section({
        name: 'novel-workshop:guide',
        order: 810,
        interpolate: false,
        text: PROMPT,
      }), 'novel-workshop: model reading note')
    } catch (error) {
      compat.issue('systemPrompt.section', `注册系统提示词失败：${errorText(error)}`)
    }
  })
  whenService(ctx, 'tools', (hostCtx, tools) => {
    if (typeof tools?.register !== 'function') {
      compat.issue('tools.register', '当前 DSH 版本没有 tools.register，nw_* 工具不可用；侧栏与已保存数据不受影响。')
      return
    }
    try {
      registerNovelWorkshopTools(hostCtx, { ready: () => boot, store, runner, models, analysis, knowledge, blueprint, memory, context, batch, quality, feedback, review, versioning, tools })
    } catch (error) {
      compat.issue('tools.register', `注册 nw_* 工具失败：${errorText(error)}`)
    }
  })
}

export { ROUTE_KEYS } from './src/store.js'
