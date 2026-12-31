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
import { createFocus } from './src/chapter-flow.js'
import { startHandoff } from './src/handoff.js'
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
import { createReviewEvidence } from './src/review-evidence.js'
import { createImpactService } from './src/impact.js'
import { createVersioningService } from './src/versioning.js'
import { createTaskService } from './src/tasks.js'
import { createNotesService } from './src/notes.js'
import { createPracticeService } from './src/practice.js'
import { createRetentionService } from './src/retention.js'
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
  '用 nw_* 访问书库，不直接改数据文件。只讨论或聊天试写时不落盘、不启动生成、拆书或学习。只追问无法查明且影响动笔的目标、范围或决定。',
  '项目写作先用 nw_open_work 核对目标章和已保存底稿，nw_read_blueprint 查正式章纲与批准。承接不清就主动用 nw_read 读本章末尾或 offset=-1 的前章末尾，必要时沿目录回查。区分客观事实、人物所知/误信/隐瞒和读者已知，不把后文、作者计划或未验收稿提前写进人物言行。',
  '按授权用 nw_generate_candidate 写短段（mode=snippet）或整章（mode=chapter）。局改先核对版本和原句；选区过期、重句定位不明或涉及未保存草稿时停下重新定位，不扩大为整章。按回执说明版本、是否选中、残稿或冲突，不用 nw_save_version 把模型稿记成作者亲改。',
  '模型默认跟随 DSH 当前模型；nw_get_model_settings 可查看真实枚举和阶段路由，nw_save_model_settings 可保存拆书/规划/写作/审稿/记忆/备用设置。不要声称未配置的模型已切换成功。',
  '导入原文只读。仅作者明确确认后用 nw_save_chapter_goal 保存章节目标。',
  '拆书分析（阶段 02）：用 nw_start_analysis 启动或续做（scope=missing 跳过已处理章，scope=selected 重分析选定章，scope=all 全部重来，scope=summary 只重汇总），用 nw_get_analysis_progress 读每章真实状态，用 nw_cancel_analysis 停止。每章按场景/连续文本切片，逐片结果即时保存；某章失败不影响其他章。用 nw_read_work_archive / nw_search_archive 读作品档案、回答角色事件技法问题；nw_deep_read 做专项精读（可用 modelOverride 单次指定模型）；拆书暂停后用 missing 加原 chapterIds 限定续做范围；nw_update_archive 保存作者逐项修订；nw_attach_outline 保存作者另附纲要。',
  '学徒知识：nw_search_knowledge 搜索跨作品通用技法与带 workId 的作品专属条目；nw_save_knowledge / nw_manage_knowledge 新增、编辑、筛选、收藏、评分、停用、删除。通用库只收可跨书复用的技法，书内具体事实不进入通用设定。原书既有纲要标记为 explicit，作者附加标记为 author，AI 推断标记为 inferred，不得混淆。未处理的章节不能声称读过；回答覆盖范围时以分析进度的 honestNote 为准。',
  '创作蓝图（阶段 03）：继续讨论前先用 nw_read_blueprint 读取正式定位/主题/读者体验/主角追求/核心矛盾/世界观/人物/总纲/卷纲/章纲、待确认提议、批准范围与试写。原书档案与 recentOriginal 可能含后文，只参考已到达的情节；原创模式从灵感出发，每轮只问少量最有价值的问题，指出设想中的矛盾与选择后果，得到作者回答后再推进，不替作者编答案。需要推荐学徒技法时先 nw_search_knowledge，说明为什么适合并由作者决定。',
  '作者要求保存蓝图变更时先用 nw_propose_blueprint 保存为待确认提议（可列多个有理由的可选方向），在对话中展示提议、理由与后果；只有作者在当前对话明确认可后才用 nw_resolve_proposal action=accept 写入正式资料，拒绝则保留提议并标 rejected。作者在侧栏的直接编辑也是正式资料；不要把手动编辑后的旧提议强行覆盖，冲突时重新读取并修订/新建提议。作者要求留档时用 nw_record_discussion 记录本轮作者回答、追问、矛盾与取舍，方便下次继续。',
  '章纲讨论要覆盖人物行动、动机、冲突、因果、关系、读者已知/暂缓揭晓和必要承接；平静章可自然发展，不机械套反转。作者确认一章或连续章节后，用 nw_approve_chapters 保存批准范围与关键约束（章纲必须先经 nw_resolve_proposal 确认为正式资料）。',
  '试写与续写（阶段 03）：用 nw_generate_trial 做可控试写，可自由指定字数、段落数或场景数、焦点，并传入作者选中的 knowledgeIds；必须已有正式章纲。试写保存在独立版本，用 nw_trial_feedback 记录反馈/弃用，要求再试就重新生成而不是覆盖旧稿，作者满意后用 nw_confirm_trial 确认为正文起点。之后用 nw_generate_candidate 传 continueFromTrialId 续完整章，已确认开头原样保留，不能重复或改写。从当前选中的已保存底稿普通续写时传 continuation=true（仅 mode=chapter）：模型只参考底稿末尾，保存的新版本包含完整底稿加一次新增正文、保留原分段与空白，旧稿保留，未保存草稿不自动拼入；与 continueFromTrialId 语义分开、不叠加。讨论充分且作者批准后，也可不先试写直接用 nw_generate_candidate 生成完整章节候选。',
  '跨章记忆（阶段 04/B3）：整章候选完整保存且仍为当前选中稿时，默认自动用 memory 路由维护正式记忆（章摘要、事件、人物状态/所知/关系、时间线、世界事实、伏笔、已揭晓、未解决事件）；生成期间作者换稿或保存新稿时新结果另存但不抢选中稿、不更新当前章记忆；失败时正文仍可读，任务会显示 memory=failed。残稿保留但不当作完整稿或顶替已选完整底稿。用 nw_read_memory 查看摘要、threads（按目录顺序、当前有效版本和稳定 threadId 合并埋设/推进/暂缓/回收）、characterSnapshots（截至所选章节写前的目标、位置、情绪、别名、关系、最近出场、人物已知/误信/刻意隐瞒）、readerKnown、objectiveFacts 与受影响提醒；同名线索不自动合并，版本不匹配只标待核。作者要求纠正时用 nw_update_memory（伏笔可显式关联 threadId、标记 deferred/延后；人物用 clearedFields 与 knowledgeItems 同 factId 保留误信史与更正；传入 batchId 可纠正未验收批次的工作记忆）。记忆里发现重大设定/主线变化只会生成“记忆发现”待确认提议，不会覆盖正式资料；继续修改正式蓝图仍走 nw_propose_blueprint/nw_resolve_proposal。',
  '写作上下文（B2/B3）：nw_generate_candidate / nw_generate_trial 用同一请求规范组装：固定读取创作方向、当前章纲、相关人物作者计划与世界规则、按目录顺序和有效版本还原的截至本章人物所知/误信/隐瞒、合并后的有效线索、读者已知、最近正文与最近摘要，再按当前场景从旧章记忆、原书参考、本书/通用学徒写法和已启用作者改稿经验中筛少量条目；旧章检索只取目标章之前有效版本，不把未来章节、档案或作废记忆当事实。先查作用域/启用/本次排除，例外只做负面条件，不固定拿前三条凑数；手选与排除冲突时排除优先，手选命中明确例外须作者仅本次明确传 overrideExceptionIds 才覆盖；同级冲突保留可选，不把互斥意见都塞给模型。knowledgeIds、excludedKnowledgeIds、overrideExceptionIds 贯通预览、试写、单章和批量。可用 nw_get_context 用同一组参数查看 characterSnapshots/foreshadowing/readerKnown/objectiveFacts、techniqueUsage（来源、理由、已保留/预算裁掉/排除/例外阻止）与 delivery（预览未调用 / 已组装未发出 / 确实已发出）；不要把预览或组装日志说成模型已收到。',
  '批量创作（阶段 04/B2）：只有作者已确认章纲并在 nw_approve_chapters 批准范围内的连续章节才能用 nw_start_batch 批量生成；范围即上限。可在批次保存 knowledgeIds / excludedKnowledgeIds / overrideExceptionIds 规则，每章仍按自己的场景重新筛选。每章写完立即保存，可选用 review 路由自动审稿修订（autoReview），并把该章记忆写入本批独立工作记忆供下一章使用；下一步自动继续，无需逐章确认。用 nw_batch_status 看进度、实际前章记忆、错误。失败会停在 awaiting-choice：按作者选择用 nw_batch_control action=retry（step=write/review/memory 或 chapterId）、continue（编辑/选中完整稿后继续）、skip（明确跳过本章/步骤）、end；paused 状态用 resume 恢复，已完成章节不会重写。批次最终由作者明确同意后用 action=accept 验收，验收时才把批次记忆按各章当前选中版本并入正式记忆；nw_batch_control action=regenerate 可重写指定章（旧版本保留，后文只提醒不删除）。',
  '深度打磨（阶段 05）：写作提示自动按情境加入旁白/对白分工、人物独立目标、因果后果、信息释放、节奏与留白，不套固定情节模板或词汇黑名单。nw_check_text 运行 Renwei 局部诊断与 Oh Story 重复/退化检查（含文风指纹对照），返回具体位置与建议；命中只是线索，不代表 AI 率或质量结论。nw_manage_quality 可按本书忽略单条、停用规则或标记例外。nw_review_chapter 默认只审不改，不产生新正文版本；只有明确 action=revise（或仅传旧参数 revise=true）才改稿，可指定 rounds(1–5)、versionId（首轮审指定版本号或 original，省略用当前选中稿；后续轮只延续本任务产出）、targetParagraphs（只改选中段落）、preserveQuotes（指定保留片段）与 instructions，每轮修订另存新版本、初稿保留、可随时 nw_stop_review 停止；长章只审会标明实际覆盖范围，长章改稿按可定位段落范围应用并保留未提供正文，不能可靠定位时保留当前稿；action=rewrite 整章重写；未知或冲突动作报错。',
  '版本与学徒（阶段 05/B2）：nw_list_versions / nw_diff_versions / nw_restore_version 查看差异与回退（回退保存为新版本，不删旧稿）；nw_backup_work / nw_list_backups 做简单备份；nw_export_work 可按原文或当前选中稿导出 TXT/MD/DOCX/EPUB 阅读稿（保存到 exports/，保留标题、作者、章节顺序与段落；原字体、图片等样式会损失，不能替代完整备份）；nw_full_backup_work / nw_list_full_backups 做完整备份（含原书、全部历史版本、设定/章纲/记忆/反馈/批注/练习/素材与来源关系及关联经验，不含凭据、运行任务、普通备份和快照仓库）；恢复前先用 nw_preview_restore_backup 只读预览，再由作者选择共享经验合并方式 sharedKnowledge=copy（复制为新条目并保留停用/待筛选状态，默认）/reuse（复用已有通用条目）/skip（不恢复并标缺失），确认后用 nw_restore_backup_copy 另存为新副本，不覆盖原作品，不恢复执行运行中的任务，不自动启用经验或启动练习；作品级 Git 快照默认关闭，仅作者要求时 nw_enable_snapshots 开启，nw_snapshot_work 保存、nw_snapshot_log/diff 查看、nw_restore_snapshot 恢复为新候选，活动书稿不会被重置。nw_record_feedback 记录作者明确意见/评分，作者手动保存的改动会自动记录为反馈证据；nw_record_version_feedback 可从一次版本亲改记录理由/前后证据；nw_list_feedback 查看；nw_derive_knowledge 只从作者已接受的反馈形成可编辑的本书或通用经验（支持 genres 题材范围，默认 candidate，作者启用后才进入写作检索；事实修正强制本书专属）；nw_link_knowledge_evidence / nw_unlink_knowledge_evidence 关联或撤回支持/反例证据，反例提示条件可能不够具体但不自动改偏好；nw_revoke_knowledge 只撤该反馈证据并重算，不误删其它来源。已退回或模型自行修改未获作者接受的反馈不能变成正面经验。',
  '人物行动与前后文核对（B4）：写作页「目标」可查看/编辑本章行动、阻力、后果，nw_save_scene_hint 只在作者明确确认后保存；它独立于章纲，不改正文/批准，nw_get_context 的 sceneBrief 与最终写作提示同一来源，把作者计划与人物当时所知、所信和代价分开，允许平静、沉默和故意误导，不强制反转也不加规划调用。改过旧章后可在版本差异页或 nw_get_downstream_impact 按需查看后文影响：区分待查冲突、可能有意（含可能符合当时认知）与证据不足，给出受影响后章/版本和可定位引句；纯标点改动不产生清单，不自动改后文或全书审稿，也不把后文查回写作。仅在作者确认后用 nw_mark_downstream_impact 标记 confirmed/intentional。只审不改与批审只补目标章之前有效版本的前章证据，nw_get_review 返回 evidenceContext，未核实引句保持待核状态；不把预览当已调用模型。',
  '专项学习与多书比较（B5/07–08）：学徒书架/选书可进入「专项学习」，nw_special_learning action=get 查看真实覆盖、待学/已学/失败/暂停；action=queue 只把指定作品、章节/选区（未保存稿保留草稿身份，不伪造版本）、问题与维度加入待学，不调用模型；仅在作者明确主动开始后 action=start 才用拆书路由学习未完成缺口（已学同范围不重复），action=cancel 暂停且已完成结果保留可续做。结果分值得学/有条件/普通/缺陷/不涉及/看不准，提取做法、原文观察、效果推测、适用条件、例外与回查证据，作者意图推测单独标注；普通/缺陷/不涉及/看不准不作为正面推荐。nw_get_learning_questions 从作者亲改、退回理由、明确评价/评分按问题与维度聚合可选学习问题，附关联段落与反例；单次退稿、未选备选稿或模型自评不能单独证明薄弱，证据不足如实标注，作者可自拟问题。学徒「多书对比」用 nw_compare_books 读取已有档案与第07轮已学范围，同一问题逐书比较触发条件、做法、效果、例外与叙事选择（人物目标/读者已知/说出或省去/后果；原文未覆盖标未知），保留不同路径（如用沉默拒绝与用条件拒绝），覆盖不足不自动补拆；新结论只作为不带参考书专名、事件或原句的通用待筛选候选返回，保存后仍需作者在「学到的写法」筛选启用，不写成正式设定；B5 不做主动试写。',
  '灵感与讨论回填（B6/09–10）：灵感便笺支持灵感/对白/人物原型/情节/图片/现实资料、标签与出处，仍独立于正式设定和学徒库；可用 nw_search_notes 查询。nw_get_context、nw_generate_trial、nw_generate_candidate、nw_start_batch 的 references 只影响本次请求：note locator `{kind:"note",workId,noteId}` 按当前便笺实时读取，讨论摘录 `{kind:"excerpt",title,text,source,role:"reference"|"requirement"}` 不落盘；取消引用就是不要传，不删便笺或提议。只读取作者选择并粘贴/带回的讨论，不监听原生对话，不把 insertQuote 当读取回复。带回时用 nw_parse_discussion_return 看候选，再仅对作者选定的一个方向用 nw_apply_discussion_return 保存为灵感、本次要求、章纲草案或人物变更提议；章纲/人物只生成待确认提议，nw_resolve_proposal 接受前正式资料不变。未选方向不得经讨论摘要、人物状态、记忆或学徒写法进入写作。',
  '逐条改稿、深审与多稿组合（B7/11–13）：nw_review_chapter action=annotate 绑定 versionId 与选段/段落，只产生带原文定位与 replacementText 的旁批；逐条用 nw_dispose_review_annotation 采纳、编辑后采纳、拒绝、标误判或重新定位。切版本/改正文后旧偏移不得直接套用；拒绝与误判各自记录，误判永不进入正面经验，只有作者实际保留的差异才可提炼。action=review 可按 11 项维度、视角与单章/选区/按卷/全书/自定义章节间隔深审，只审不改并标出已读/未覆盖/失败范围；模拟读者只读指定阅读位置之前的正文，不读同章后文、章纲、未揭晓设定、全章摘要或编辑证据，意见只是模拟推测，不是真实读者反馈或 AI 率/签约预测；编辑与读者视角分开调用，周期深审默认关闭。nw_generate_candidates 按作者指定数量与章/场景/对白范围生成候选，全部先存为未选中版本、失败残稿保留且不写正式记忆；nw_compose_candidates 按作者指定片段顺序预览接缝并另存未选中组合稿，保留各片段来源版本与范围，未选片段不算退稿；只有作者明确用 nw_select_version（或界面“采用此稿”）选中前核对当前稿并传 expected，选中后后台维护记忆。memorySync 排队不表示已完成，缺失或过期时回读对应版本正文。',
  '模型覆盖、样本与自愿练习（B8/14–16）：写作/试写/候选/审稿/分析/连写工具可传 modelOverride（provider/model）仅覆盖本次任务；留空按阶段设置再跟随 DSH 当前模型，写作仍只按原规则使用一次已配置备用。任务详情按写作/分析/审稿/练习/其他显示实际尝试、失败、备用与已知输入/输出 Token；未知用量保留未知，宿主未确认服务端型号时只称请求模型 provider/model。nw_get_model_settings / nw_save_model_settings 支持可选 prices 每百万输入/输出单价估算，未匹配或无价格不估算、不设金额门禁。nw_preview_feedback_samples / nw_export_feedback_samples 按作品、章节范围、选择结果与作者/模型筛选并本地导出带来源 JSONL（保留前后版本、理由、候选与缺失项，不导出整本参考书、不上传、不训练）。nw_practice 是作者主动开启的可选练习：get/preview/save 不调用模型，start/resume 才按隔离题面作答；题面仅含范围起点至截止章正文与作者问题，目标章及之后正文、摘要、档案、人物状态、计划、学徒经验与比较结论不得进入题面；全部回答保存后 compare 才开放对照，evaluate 记录作者评价、反例、不确定与未用章节迁移复查；保存建议只生成待筛选候选，不自动启用。当前仅手动入口，不声称已接自动定时。',
].join('\n')

export function apply(ctx, config = {}) {
  const dataRoot = resolveDataRoot(config)
  const agentIntegration = config?.agentIntegration !== false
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
  const notes = createNotesService({ store })
  const blueprint = createBlueprintService({ store, knowledge, analysis, notes })
  const retention = createRetentionService({ dataRoot, store, notes, knowledge, analysis, blueprint })
  const memory = createMemoryService({ store, models, blueprint })
  const context = createContextService({ store, blueprint, memory, knowledge, models, notes })
  const selectionLookup = createSelectionLookup({ store, analysis, blueprint, memory })
  const runner = createJobRunner({ store, models, blueprint, context, memory, notes })
  const reviewEvidence = createReviewEvidence({ store, blueprint, memory })
  const impact = createImpactService({ store, blueprint, memory })
  const batch = createBatchService({ store, runner, models, memory, blueprint, reviewEvidence })
  const quality = createQualityService({ store, analysis })
  const feedback = createFeedbackService({ dataRoot, store, knowledge })
  const practice = createPracticeService({ store, models, feedback, knowledge })
  const review = createReviewService({ store, models, blueprint, feedback, runner, reviewEvidence })
  const versioning = createVersioningService({ dataRoot, store, blueprint, memory, knowledge })
  const focus = createFocus()
  const tasks = createTaskService({ store, memory, analysis, batch, review, practice, models })
  const boot = (async () => {
    await store.init()
    await knowledge.init()
    await retention.init()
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
    try {
      const recovered = await practice.recoverInterrupted()
      if (recovered > 0) console.warn(`[novel-workshop] paused ${recovered} interrupted practice plan(s); saved answers are kept`)
    } catch (error) {
      console.error('[novel-workshop] interrupted-practice recovery failed:', error)
    }
  })()
  const handler = createRpcHandler({ focus, ready: () => boot, store, runner, models, analysis, knowledge, blueprint, memory, context, batch, tasks, quality, feedback, review, versioning, notes, retention, selectionLookup, impact, practice, compat: () => compat.snapshot() })

  if (config?.externalMcp === true) {
    ctx.effect(() => {
      try {
        return startHandoff({ store, context, memory, blueprint, focus, analysis, knowledge, models, feedback, quality, review, ready: boot, workId: config.mcpWorkId,
          channel: config.mcpChannel, port: Number(process.env.NW_MCP_PORT), token: process.env.NW_MCP_TOKEN })
      } catch (error) { compat.issue('externalMcp', errorText(error)) }
    }, 'novel-workshop: local snippet handoff')
  }
  ctx.effect(() => () => runner.dispose(), 'novel-workshop: abort active generation on unload')
  ctx.effect(() => () => analysis.dispose(), 'novel-workshop: abort active analysis on unload')
  ctx.effect(() => () => batch.dispose(), 'novel-workshop: pause active batches on unload')
  ctx.effect(() => () => review.dispose(), 'novel-workshop: abort active review jobs on unload')
  ctx.effect(() => () => practice.dispose(), 'novel-workshop: pause active practice plans on unload')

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
  // Development isolation: only a strict `false` skips the Agent-facing
  // surfaces. Data services, RPC and the client entry stay available.
  if (agentIntegration) {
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
        registerNovelWorkshopTools(hostCtx, { ready: () => boot, store, runner, models, analysis, knowledge, blueprint, memory, context, batch, quality, feedback, review, versioning, notes, impact, practice, tools })
      } catch (error) {
        compat.issue('tools.register', `注册 nw_* 工具失败：${errorText(error)}`)
      }
    })
  }
}

export { ROUTE_KEYS } from './src/store.js'
