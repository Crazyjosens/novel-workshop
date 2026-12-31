# Third-party notices

本插件没有第三方 npm 运行依赖；阶段 02 起打包了 Renwei 文风指纹的只读纯函数副本；阶段 05 增量加入 Renwei 局部诊断规则和 Oh Story 的重复/退化检查脚本（均 MIT）。

## MiniSearch 7.3.0（MIT，vendored）

- **使用方式**：`vendor/minisearch/index.js` 是 MiniSearch 7.3.0 的 `dist/es/index.js` 原样副本（ESM，自包含）；`src/context.js` 用它的索引与检索做旧章记忆的少量按需召回，中文以二元词（bigram）+ 拉丁词/数字分词。未安装额外 npm 依赖，也未引入向量数据库或外部检索服务。
- **来源**：<https://github.com/lucaong/minisearch>，版本 `7.3.0`。
- **许可证**：MIT，Copyright 2022 Luca Ongaro；全文见 `vendor/minisearch/LICENSE.txt`。
- **边界**：只索引当前作品的记忆条目（按 workId 分目录），检索结果再按相对分数阈值、章节窗口和类型过滤；单次只取少量条目拼入写作上下文。

## Renwei 文风指纹与局部诊断（只读纯 API，MIT）

- **使用方式**：`vendor/renwei/skills/renwei-style/scripts/lib/fingerprint.mjs` 与 `vendor/renwei/skills/renwei-deai/scripts/lib/deai.mjs`（及各自 `zh-text.mjs`）是 Renwei 的 MIT 源码固定版本副本；`src/style.js` 调用 `fingerprint()` 计算文风指标（平均句长、句长变异、单句段占比、对白占比、标点/辞格密度等）并与原书基线做漂移对照；`src/renwei-deai.js` 与 `src/checks.js` 调用 `loadRuleBook / buildRules / analyzeText` 取得可定位的规则命中、原文引句与上游提示。不调用 CLI、不启动子进程（Renwei 部分）、不增加运行时依赖；不返回 AI 腔指数或等级，不用于 AI 率判定、自动改写或阻断写作。
- **来源**：<https://github.com/MAXCUK/renwei>，提交 `476dc23138bee549df2fac3f76484552b59a8e57`（版本与文件清单见 `vendor/renwei/PROVENANCE.md`）。
- **许可证**：MIT，Copyright (c) 2026 mol；全文见 `vendor/renwei/LICENSE`。
- **边界**：低样本（少于 1500 汉字；当前稿漂移对照少于 800 汉字）如实标注置信度低；指纹仅描述文本指标，规则命中只是局部改稿线索，不承诺质量或签约结果。

## Oh Story 重复与退化诊断（MIT，vendored 脚本）

- **使用方式**：`vendor/oh-story/skills/story-deslop/scripts/check-ai-patterns.js`、`check-degeneration.js` 及其依赖的 `ai-patterns-long.js`、`ai-patterns-short.js`、`style-whitelist.js` 是上游 oh-story 固定版本（0.14.0，commit `7806f35843c1bd083f0d3f5c138e097f3564e47a`）的逐字节副本；`src/checks.js` 调用 DSH 随附的 Node 运行时把它们作为只读检查进程运行在临时隔离目录中的正文副本上（`vendor/oh-story/diagnostic-offline.cjs` 阻止网络访问），只解析 JSON 中的 `findings`（位置、级别、提示与引句）。不修改正文、不调用模型、不向仓库外发送正文；书内 `.deslop-whitelist` 不会被继承，作者的控制统一走本书的检查设置（关闭、忽略、例外）。结果只当改稿线索，不作 AI 率或质量结论。
- **来源**：<https://github.com/zenstory-ai/oh-story>，提交 `7806f35843c1bd083f0d3f5c138e097f3564e47a`；详见 `vendor/oh-story/VERSION.json`、`manifest.json`。
- **许可证**：MIT，Copyright (c) 2026 worldwonderer；全文见 `vendor/oh-story/LICENSE`（上游副本见 `LICENSE.upstream`）。
- **边界**：上游脚本是启发式规则；结果受章节长度、题材、白名单与阈值影响；零命中不代表没有其他文学问题。

## 开发参考

开发时参考了 DeepSeek Harness 自带文档、运行时接口信息以及公开可用的插件接口用法。

以上参考只用于核对当前安装版本的真实接口；本仓库实现为独立编写。`novel-workshop` 自身以 MIT 许可发布。

## 催更姬 0.8.2（MIT，会话引用 API 参考）

- **来源**：mistnest/dsh-cuigengji-plugin，固定提交 `6fbb80da6ec32e61ee421ce5973d329ad6f97ac8`：[workbench/index.tsx](https://github.com/mistnest/dsh-cuigengji-plugin/blob/6fbb80da6ec32e61ee421ce5973d329ad6f97ac8/src/modules/author-ui/workbench/index.tsx#L26-L39)、[shared/composer-quote.ts](https://github.com/mistnest/dsh-cuigengji-plugin/blob/6fbb80da6ec32e61ee421ce5973d329ad6f97ac8/src/modules/author-ui/workbench/shared/composer-quote.ts)。
- **适配范围**：借鉴会话绑定 → 会话专属 input → insertQuote(text, summary) 的公开接口调用方式及明确成功返回值；在 client.js 中结合现有选段、版本、未保存草稿和作者意见独立实现，不引入上游后台轮询、作品绑定或整套工作台。显式会话无绑定时不改投其他会话；仅明确返回 true 才显示成功。
- **许可**：MIT，Copyright (c) 2026 mistnest；[上游完整许可证](https://github.com/mistnest/dsh-cuigengji-plugin/blob/6fbb80da6ec32e61ee421ce5973d329ad6f97ac8/LICENSE)。没有 vendored 源码或新增 npm 依赖。源码证明接口使用先例，不等同于本插件已在真实 DSH 环境验收。
