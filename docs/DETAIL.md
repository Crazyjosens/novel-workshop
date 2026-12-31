# 小说工作室 / Novel Workshop

阶段 01 + 02：在 DeepSeek Harness 的右侧栏提供本地优先的小说工作区（作品/版本/候选生成 + 全书拆解档案 + 学徒知识库），并把同一套能力开放为原生 `nw_*` 工具。

## 入口

- 右侧栏：在「小说工作室」页签中创建原创作品、导入 TXT/Markdown、查看章节、编辑正文、保存新版本、选择旧稿和查看生成进度。
- 原生对话：阶段 01 工具 + `nw_attach_outline`、`nw_start_analysis`、`nw_get_analysis_progress`、`nw_cancel_analysis`、`nw_read_work_archive`、`nw_search_archive`、`nw_deep_read`、`nw_update_archive`、`nw_search_knowledge`、`nw_save_knowledge`、`nw_manage_knowledge`（共 23 个 `nw_*`）。
- 数据位于 `novel-workshop-data`，与源码目录 `novel-workshop` 分开；不会写入旧插件的数据。

## 已实现能力

- 原创作品创建、列表和打开；可输入简单的故事要求、简介、作品资料与首章目标。
- TXT/Markdown 全文导入：保留原始字节和独立全文；识别常见中文章号（含 Markdown 标题），无章号时单章兜底并在右侧提供“手动分章”校正。手动分章只允许调整 `=== 章节标题 ===` 标记行，不能改原文字句；已有正文版本的作品会锁定重分章以免旧稿失去归属。
- 作品资料与章节目标可编辑保存。导入原文只读；对原文或选中版本的编辑会保存为新的不可变版本，绝不覆盖旧版本。
- 在原生对话中可通过工具读取作品资料、章节目标和当前底稿，保存作者确认的简单章节目标，并生成短片段或整章候选。
- 流式生成显示状态、目标字数、已接收字数、实际 provider/model、各次尝试、Token 用量与错误；可停止。成功正文先写入不可变版本再标记完成；失败/停止保留已输出残稿并允许重试。无审稿、预算或金额门禁。
- 默认跟随 DSH 当前模型；新请求重新读取当前 DSH 选择和插件设置，不锁定旧模型来源。模型枚举调用 DSH 实际的 `ctx.llm.listProviders()` / `listModels()`；无法枚举时不伪造下拉，改为手动输入。
- 可保存拆书、规划、写作、审稿/改稿、记忆与备用模型路由。仅写作主模型未输出任何正文且遇到模型/服务商不可用等适配层错误时，最多尝试一次已配置的备用模型；作者取消、截断、空输出、格式与保存错误不切换。
- 记录每次实际调用的 provider/model 与可取得的 Token 用量（输入、输出、缓存读/写、推理）；模型未回报时显示未知。未启用金额限额。

## 阶段 02：全书拆解与学徒知识

- 导入：识别章号、卷/部标题（`第一卷`、`第二部`、`卷三`、`Volume 1` 等）；支持显式指定编码，自动识别 UTF-8 / UTF-16（有 BOM 与无 BOM 常见情况）/ GB18030 / Big5；原始字节永远原样保存。原书内已有的卷纲、章纲、总纲、人物设定、世界观、作者资料会被原样切出并标为「原书」；作者另附纲要标为「作者附加」；两者都没有时由 AI 根据已分析章节推断并标为「推断，不是原作者纲要」。
- 手动分卷分章：标记行 `=== [卷] 卷名 ===` + `=== 章节标题 ===`，只允许调整标记行，底文字句必须逐字不变；已有正文版本的导入作品仍锁定重分章；重分章会清空该作品的拆书产物（逐章 ID 变化）。
- 分批逐章：每章按场景分隔/连续文本切成片段（默认 3200 字符，可调 800–12000），保留章节内 `[start,end)` 偏移；每个片段完成即原子保存。每章状态：`pending / done / failed`（另由任务显示 processing）；长章中已完成片段会保留，续做只重试未完成片段。`scope=missing` 继续缺失/失败章节，`scope=selected` 重分析指定章，`scope=all` 全部重来，`scope=summary` 只重汇总。
- 逐章字段：剧情与因果、人物动机/状态/变化、关系、事件时间、世界设定、伏笔/揭晓/悬念/承诺、读者与人物已知/误会/隐瞒、对白特色、叙事节奏、写法手法与原因；每条证据引文都回查对应片段原文并记录章节内字符偏移与 `verified`。
- 汇总：先逐卷调用模型归纳卷摘要/弧线/关键事件/人物焦点/线索/独到手法；再将卷摘要与逐章索引合成为作品总纲、分卷与分章索引、人物、情节、世界、伏笔、时间线、作者文风与独到手法。文风指纹复用 Renwei MIT 纯函数（本地计算，低样本标注置信度低）。全书级汇总模型失败时，自动降级为「卷级汇总 + 逐章结果本地拼合」并明确标记 `summaryMode: degraded`，不丢章节结果；可重新汇总。
- 覆盖诚实性：进度与档案始终带 `honestNote` 和 `coverage`（已处理/总章数、逐章 ID、各章更新时间）；未处理章节不参与汇总，不会声称读完。重分析某章但不重汇总时，`summary.stale=true`。
- 作者修订：`nw_update_archive` / 侧栏可改总纲、文风字段，或对人物、情节、世界、伏笔、时间线、分卷、独到手法、通用候选逐项编辑/新增/删除；修订写入 `analysis/revisions.json`，重新汇总后仍然覆盖 AI 原稿。
- 专项精读：`nw_deep_read` 可指定 `chapterId`（可再加 `segmentId`）或只给主题词；只给主题时在原文与逐章分析中检索候选章节，再单次模型精读。输出为何有效、机制、复用步骤、适用范围、反例/风险、相关技法与逐条证据；证据回查原文并标注 `verified`。
- 学徒知识：作品专属条目和跨作品通用库共用一份结构（名称、维度、做法、适用场景、效果/理由、例外、来源书章段、作者评价、评分、收藏、状态、来源 origin）。自动学习只把 `techniques` 作为作品专属条目，把 `generalTechniques` 作为「候选待筛选」通用条目；人物/情节/世界等书内事实不会自动进入通用库。通用候选需 author 启用后才算 active，可编辑、评分、收藏、停用、删除；被删除的自动条目不会在重新汇总时复活。
- 检索：`nw_search_archive` 在作品总纲、档案条目、逐章分析与精读中检索；`nw_search_knowledge` 不带 workId 时只返回跨作品通用库，带 workId 时合并该作品专属条目。

## 阶段 02 数据布局

`novel-workshop-data/works/<workId>/` 新增：

- `materials/explicit/*.md`：原书内显式纲要/资料的原样摘录；`materials/author/*.md`：作者另附资料。
- `analysis/index.json`：每章状态、片段完成数、错误、字数、更新时间。
- `analysis/chapters/ch_NNN.json`：每章分段元数据、各片段结构化结果与原文证据、合并后的逐章分析。
- `analysis/volumes/vNNN.json`：按卷汇总结果与覆盖范围。
- `analysis/summary.json`：作品总纲与各类档案条目；`analysis/revisions.json`：作者逐项修订。
- `analysis/deepreads/dr_*.json`：专项精读；`analysis/jobs/ajob_*.json`：分析/汇总任务、尝试、模型与用量。

`novel-workshop-data/knowledge/items.json`：跨作品通用 + 作品专属学徒知识条目；`knowledge/deleted.json`：作者删除过的自动条目键，防止再次汇总时复活。

`novel-workshop-data/retained/items.json`：独立成果保留快照。作品移入回收站时先用 `retention.previewWork(workId)` 统计实际存在的成果类别与数量，再按作者勾选调用 `retention.retainWork(workId, { kinds, strict: true })` 独立保留所选成果；未选中的成果随作品暂存。保留五类成果：灵感、学徒知识、拆书与精读成果、人物与世界观、大纲与章纲；每条保留 `source/sources` 来源、`association/associationHistory` 当前关联历史、`status` 与作者评价（`rating`/`favorite`/`authorNote`）。通用知识（`scope=general`）不参与作品保留；作品专属学徒知识仍以 `knowledge/items.json` 为事实来源，保留 `scope=work` 与状态，不会自动跨书启用。彻底删除作品只删除 `works/<workId>/` 与该作品专属知识条目，保留 `retained/items.json`、通用知识、其他作品、旧版回收数据以及 `backups/`、`full-backups/`、`snapshots/`、`exports/` 等独立备份；永久删除前不再次询问保留类别。查看/搜索/编辑/重新关联/去重接口见 `src/retention.js` 的 `createRetentionService`（`list/search`、`get`、`save/update`、`reassociate`、`findDuplicates/dedupe`）及 `src/rpc.js` 对应端点。

## 数据布局

`novel-workshop-data/works/<workId>/` 下保存：

- `work.json`：作品元数据、故事要求、作品资料、原文来源信息与当前章节，以及 UI-07 的书架分组 `group`、自选封面 `cover` 和可恢复作品回收标记 `trashedAt`（只标记，不删目录；恢复时清除）。新移入回收站的作品另存 `trashRetention`（作者勾选的成果类别、保留数量与 ID），旧版仅带 `trashedAt` 的回收数据继续兼容。
- `chapters.json`：章节、目标、原文范围与不可变版本索引，另含 `volumes`（稳定卷 ID/顺序/标题/可选 `outlineId` 卷纲关联）与 `trash`（可恢复回收站中的章节/卷条目）。`order` 按全书目录顺序（卷序在前、未分卷在后）维护；UI-06 的插章、移动、卷移动、回收与恢复只改这些索引/顺序/归卷，不重命名 `versions/<chapterId>/` 文件，也不改原文范围与历史版本。正在生成或未验收批次涉及的章节会拒绝移动/回收。回收站可永久删除单条卷/章、批量删除所选或清空；永久删除只移除对应 `trash` 条目及不再被引用的版本目录，不影响其他旧回收条目、正文和备份。
- `cover/`：作者选择的作品封面图片（PNG/JPG/WebP/GIF，≤2 MB）；`stats/writing.json`：UI-07 启用后的手动保存增量（净增、写入、删减、可比较保存次数与最近 90 天），不影响正式正文或导入原文。
- `notes/notes.json`：与写作页右侧「灵感」共用的独立便笺；首页「灵感库」只读汇总，不写入正式设定或写作上下文。
- `source/original.<txt|md>`：导入原始字节；`source/processed.txt`：用于章节偏移的规范化全文。
- `versions/<chapterId>/vNNNN.md`：每次手动保存、模型候选或失败残稿的独立文件。
- `jobs/<jobId>.json`：生成任务、流式文本、尝试、实际模型、用量与错误。

`novel-workshop-data/settings.json` 保存模型路由；`usage.jsonl` 追加每次真实模型调用记录。

## 当前限制（阶段 01–02）

- 阶段 02 已实现全书拆解与学徒知识库；阶段 03 的讨论与规划、阶段 04 的长篇记忆/连续创作、阶段 05 的深度审稿与作品级 Git 快照尚未实现。
- “拆书”路由已实际用于逐章分析/按卷汇总/专项精读；`plan`、`review`、`memory` 路由设置已保存并在设置页可用，但尚未参与模型调用。
- 手动分章目前通过整行 `=== 标题 ===` / `=== [卷] 卷名 ===` 标记编辑原文；不改变原文字句，不是任意重写原文的工具。重分章会清空拆书产物（作品专属学徒条目保留，但出处章节 ID 可能需重新核对）。
- 真实验证仅使用 3 章 + 2 章两份原创短样例；未对真实长书或百万字小说发起全长分析，也没有人工中断一次真实模型分析后从缺失章续跑（中断/失败/续做由确定性单元测试覆盖；真实样例验证了先选 1 章、再从缺失章继续并汇总）。
- 全书级汇总对模型输出长度敏感：已加硬上限与 12000 token 首轮/16000 token 重试，并提供降级汇总；若模型仍输出异常，会出现 `summaryMode: degraded`，此时需作者审视或重新汇总。
- 未实现金额估算/限额；目前仅记录可取得的 Token 用量。
- 模型目录完全取决于当前 DSH 实例实际挂载的提供方和 `listModels` 能力；部分提供方失败时会如实展示错误，不猜测模型。
