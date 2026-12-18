# Changelog

## Unreleased

### Added

- **填空题反引号原样直填**：在 `QuestionBankEngine.parseAnswerField` 中支持用英文反引号 `` `...` `` 框起必须逐字写全的单个填空（例如 `` `严紧或严谨` ``），跳过 `blankAmbiguous` 拦截并保留框内的 `或` / 括号 / 斜杠 / 分号；未加反引号的多别名填空仍维持原有拦截并转交 AI。同时在 `formatRagContext` 与 `buildPrefixContext` 中补充提示，并新增 `tests/rag-bank.test.cjs` 回归测试。
- **题库格式改写 Agent Skill**：新增 `skills/chaoxing-bank-formatter/SKILL.md`，供其他用户的 AI Agent（如 Antigravity、Claude Code、Codex、Cursor 等）将外部/导出题库规范化、去重、查漏为本脚本 `QuestionBankEngine` 兼容格式。

### Fixed

- 修复 `parseAnswerField` 剥离 `【官方已核】` 时贪婪吞掉前一个反引号（导致单空 `` `答案` 【官方已核】 `` 丢失右反引号）的问题。

### Changed

- 精简并重组 `README.md` 结构（将安装与采集用法前置，去除重复与旧版补丁式叙述，将服务商预设表、思考开关及图片 403 说明合并进折叠块，并补充 `chaoxing-bank-formatter` Skill 使用指南）。

### Removed

- 删除已过期的 `PUBLISH.md`（v1.0.0 首次建仓说明）与 `README-image-ai.md`（v1.5.5/v1.6.0 独立补充文档，有效内容已合并至 `README.md`）。

## 1.7.0 - 2026-12-18

### Added

- **本地 `.md` 题库上传与合并去重（`QuestionBankEngine`）**：浮窗新增「本地题库（.md）与 RAG」卡片，支持多选上传本脚本导出的 `.md`（含多行题干/选项与多行加粗填空答案）、整理汇总版 `.md`（自动跳过 `## 说明`、识别 `【官方已核】` 与 `- **解析**`）及纯文本笔记（自动按段落切块供 RAG 检索）；重复题优先保留官方已核、有答案及解析更完整的条目。
- **三种题库阅读模式**：默认 **混合 RAG**（`BM25 + 字符 2-gram` 与可选 Embedding 经 RRF 倒数排名融合；Embedding 不可用时自动平滑降级为纯 BM25）、**纯本地检索**（仅 BM25，零网络依赖）、**全文前缀（Prefix Prompt）**（固定拼在 `system` 消息前缀，便于本地引擎或云端 Prompt Cache 复用 KV Cache）。
- **高置信原题直填与抗乱序安全阀**：仅完全一致原题（或选择题 100% 选项重合且无安全差异）才直填；否定词/极性词、数值与比较符、ASCII 术语、单字差异（如 `转染/转导`）、跨题型、含 `[图片]` 选项及含 `或` 多别名填空均拦截并安全转交 AI + Top-K 参考；选择题按答案选项文字内容对齐当前页面选项，无视乱序；直填命中时无需配置远端 API Key 即可离线作答。
- **可选 Embedding 语义检索与内置本地服务**：支持本地 `Qwen/Qwen3-Embedding-0.6B`（查询自动附带 `Instruct:` 前缀与 MRL 维度裁剪）、阿里百炼 `text-embedding-v4`、OpenAI `text-embedding-3-small` 及自定义 `/v1/embeddings`；新增 `embedding-server/`（`server.py`、`pyproject.toml`、`start_qwen3_embedding.bat`，默认 CPU `float32` 零显存占用，监听 `127.0.0.1:18086`）。
- **跨子域存储与调试工具**：题库文本存于 `GM_setValue`（跨 `mooc1` / `mooc2-ans` / `mobilelearn` 共享）并同步 `IndexedDB`；向量采用 Base64 `Float32Array`（≤ 4 MB 镜像 `GM_setValue`，超出仅存 `IndexedDB`）；`ragEmbedApiKey` 仅存入 `GM_setValue('CXAE_RAG_EMBED_API_KEY')`，不写入 `localStorage`。新增面板内「快速查题调试」、`debug/playground.html` 本地调试台（`npm run playground`）及 `tests/rag-bank.test.cjs` 回归测试。

### Changed

- 脚本元数据 `// @version`、`APP.version` 与 `StudyAutoPlayer` 模块版本统一更新为 `1.7.0`。
- `README.md` 新增本地题库与本地 RAG（Embedding）环境搭建指南，`.gitignore` 新增 `.venv/`、`.cache/`、`.uv-cache/`、`__pycache__/`、`*.pyc`、`samples/`。

## 1.6.0 - 2026-12-14

### Added

- **本地 AI 与 Magpie 网关预设**：新增 `本地 AI · PolyStrata（127.0.0.1:18085）`（默认模型 `qwen4-35b-a3b-ud-q4_k_xl`）、`Magpie 本地网关 · PolyStrata（127.0.0.1:3425）`（默认模型 `polystrata/qwen4-35b-a3b-ud-q4_k_xl`）和 `Magpie 本地网关 · WorkBuddy（127.0.0.1:3425）`。
- **模型选择下拉框与动态拉取**：为所有内置服务商补充候选模型列表；新增模型下拉框、`拉取列表` 按钮（请求当前接口 `/models` 并缓存 7 天）与可手动填写的模型输入框双向联动。
- **本地与局域网免密钥兼容**：新增 `isLocalApiEndpoint`，`127.0.0.1`、`localhost`、`[::1]` 及内网地址可留空 API Key；本地 OpenAI 地址少填路径时自动补齐 `/v1`，请求超时调整为 180 秒并开启 `anonymous: true`。
- **本地推理思考与识图识别**：本地引擎与 Magpie 模型支持标准 `reasoning_effort`（关闭思考为 `none`，开启为 `medium`），`isLikelyVisionModel` 识别 `qwen4` / `qwen3.6` / `qwen3.8` / `inkling` / `minicpm-v` / `ornith` / `gemma4` / `tiel` 等本地多模态模型。

### Changed

- 手动修改或切换模型名（`aiModel`）不再把当前服务商预设重置为 `custom`，仅修改 `aiApiBase` 或 `aiApiProtocol` 时回到自定义预设。
- 优化题干容器、选项字母与 AI 回填匹配：支持 `.num_option_dx`、`.answerBg`、`.Zy_ulTop > li` 等选择器，纯图片选项标注为 `[图片]`，补充 `resolveIntendedChoiceTargets`、`fillQuestionAsync` 异步渲染兜底与 `resolveChoiceResult` 选项正文匹配。
- `@connect` 元数据补充 `127.0.0.1` 与 `localhost`，脚本、`APP.version` 与自动刷课模块版本统一更新为 `1.6.0`。
- 云端服务商预设模型更新到当前一代：OpenAI `gpt-6.1-terra` / `gpt-6.2-sol` / `gpt-6.2-astra` / `gpt-6.3-astra` / `gpt-6-luna`，Claude `claude-sonnet-5-5` / `claude-opus-5-5` / `claude-haiku-5-5` / `claude-fable-5-2`，千问 `qwen4-max` / `qwen3.7-plus` / `qwen3.8-flash`，豆包 `doubao-seed-2.1-*`，混元 `hy4-flash` / `hy3`，智谱 `glm-5v-turbo` / `glm-5.3-flash` / `glm-5.2`，Kimi `kimi-k3.1-pro` / `kimi-k3`，MiniMax `MiniMax-M4` / `MiniMax-M3.1-Flash`，OpenRouter 同步新 slug；移除已退役的 `deepseek-chat` / `deepseek-reasoner`、`gpt-4.1` / `o3` 等旧候选。
- OpenAI 官方 GPT-5 及以后的推理模型自动改用 `max_completion_tokens` 并去掉 `temperature`；Kimi K3 沿用 `temperature=1`，识图与思考模型判断补充 GPT-6、Kimi K3、Hy4、Gemini 等新命名。

## 1.5.10-image-ai-tw - 2026-11-05

### Fixed

- 兼容省略 `start` 参数的考试入口页面，不再因入口链接缺少分页参数而隐藏“后台批量采集”按钮。
- 构造后台分页链接时移除恢复上次题目的入口标记 `tag=1`，并显式设置 `start`，避免请求首题却返回上次浏览的末题。
- 保留试卷标识、同源和返回题号校验，新增入口链接的完整批量流程及无效分页参数回归测试。

## 1.5.9-image-ai-tw - 2026-11-05

### Fixed

- 后台批量采集遇到无答案题时，保留题干、选项与图片，标记“暂无答案”并继续下一题；首题没有答案也可启动批量采集。
- 空答案、缺少答案字段及明确的“暂无答案 / 答案未公布”等提示不再导致整批停止，也不会将后续按钮文字当作答案；登录跳转、题号不匹配与请求错误仍会停止并保留进度。
- 新增首题、中间题、末题无答案、整卷无答案和答案占位文字的回归测试。

## 1.5.8-image-ai-tw - 2026-11-05

### Added

- 新增“后台批量采集”按钮，适配 `/exam-ans/exam/test/reVersionTestStartNew` 逐题考试页；沿用当前账号和分页链接，以只读 GET 请求获取各题答案页，当前页面无需逐题跳转。
- 先验证一题的题号和答案，再以两题并发读取；每题保存进度，暂停会取消请求，继续时跳过已有答案。页面重新加载后暂停任务，可手动继续。
- 校验响应地址、试卷参数、返回题号及明确的答案字段；遇到登录跳转、超时、HTTP 错误或缺少答案时停止并保留进度，不执行返回页面的脚本或表单。
- 新增可重复运行的采集、选项解析、并发、暂停与续采回归测试。

### Changed

- 逐题采集时，如果“显示答案”按钮已出现且允许自动显示，立即进入显示答案流程，省去之前的 650ms 等待；答案加载后的等待和重试上限继续保留。

## 1.5.7-image-ai-tw - 2026-11-04

### Fixed

- 考试页优先按独立选项容器读取 `.num_option[data]` 的选项字母和 `.answer_p` 的正文；显示答案后，即使正确选项的可见字母被对勾替换，也能保留独立选项，避免正文并入前一选项或在首项丢失。
- 兼容单选、多选及仅包含图片的选项，保留旧版页面的提取逻辑。
- 分行兜底遇到简繁体“显示答案”“上一题 / 下一题”“标记”等页面控件文字时停止收集，避免污染最后一个选项。

## 1.5.6-image-ai-tw - 2026-11-04

### Added

- 扩展简繁中文字符匹配：支持“顯示答案”“顯示正確答案”及简繁混用文字，并兼容仅在 `aria-label`、`title`、`data-title` 或按钮值中标注的显示答案按钮；
- 翻页按钮支持“下一題 / 上一題”“下一頁 / 上一頁”“下一個 / 上一個”等繁体文字及属性提示；
- 扩展繁体题号、题型与题数识别，包括“第 N 題”“總題數”和 Vue 题型名称归一化。

### Fixed

- 答案采集排除“顯示答案”等按钮标签，避免将按钮文字当作答案；题干回退和答案分段同步兼容更多繁体标签。

### Changed

- 脚本元数据、`APP.version` 与自动刷课模块版本统一更新为 `1.5.6-image-ai-tw`。

## 1.5.5-image-ai - 2026-07-03

### Added

- **服务商预设**：一键填入 API 地址、接口类型、模型名与图片处理模式；手动改地址/模型/接口类型会自动回到「自定义」；
- 新增 Agnes、DeepSeek 官方、阿里百炼/千问 VL、火山方舟、腾讯混元、智谱 GLM、Kimi（中国区/Global）、MiniMax、OpenAI、Claude 官方、OpenRouter 等预设；
- **多模态图片题**：图片题默认优先用 Base64 发送，避免超星图片 URL 被第三方模型服务端 403；支持「自动 / 仅文字 / OCR / 多模态识图 / OCR+多模态」模式与「自动 / Base64 / 原图 URL」发送方式；
- 图片本地 OCR（基于浏览器 `TextDetector`）、图片压缩（超过限制自动缩放至 1280 边、JPEG 0.72）、视觉能力缓存（按 `apiBase|model` 记忆 7 天）；
- **Anthropic Claude `/messages` 协议支持**：新增 `chatAnthropic`，OpenAI 多模态内容块自动转换为 Anthropic `image`/`text` 块；
- **通用「打开思考」开关**：按服务商自动套用 DeepSeek V4 / Qwen(`enable_thinking`+`thinking_budget`) / Claude / MiniMax / GLM / 火山方舟 / OpenAI `reasoning_effort` / OpenRouter `reasoning` 等思考参数；接口不支持时自动去掉参数重试；
- 常见 OpenAI-compatible 地址容错：`dashscope.../compatible-mode` 自动补 `/v1`，moonshot/openai/minimax/agnes/hunyuan 等少填 `/v1` 时自动补齐；
- 「测试识图」按钮：用 1×1 测试图探测接口是否接受图片输入并缓存结果；
- Kimi K2 系列接口严格要求 `temperature=1` 的特例处理；
- 采集与答题流程透传 `images`，AI 作答结果附带 `imageModeUsed` / `imageWarning` 提示。

### Changed

- 三处版本号统一为 `1.5.5-image-ai`（header、`APP.version`、`StudyAutoPlayer.MODULE.version`）；
- `answerQuestion` 签名扩展为 `{ type, question, options, images }`，原内部流程拆分为 `runTextAnswer` / `runVisionAnswer`，识图失败后自动降级到文字+OCR；
- 设置面板新增「服务商预设」「接口类型」「图片题处理」「图片发送方式」「最多发送图片数」等控件，按钮点击前先同步输入框（修复密码框被清空时误删 API Key）；
- DeepSeek V4 思考逻辑收敛进通用 `applyThinkingControlToPayload` / `removeThinkingControlFromPayload`，并增加 `isThinkingControlError` 自动重试；
- API Key 占位文案由「DeepSeek API Key」改为通用「API Key」。

## 1.5.1 - 2026-06-27

### Added

- 脚本更名为「学习通超级工具」，合并自动刷课模块；
- **自动刷课模块（`StudyAutoPlayer`）**：视频自动播放、倍速观看、播放保活恢复、播完自动进入下一节；
- **章节测验 AI 作答**：自动刷课时检测到章节测验，调用 AI 填写答案并可选自动提交；
- 跨 iframe 上下文遍历（`_walkFrameContexts`），在 `mooc2-ans` 外壳页退出、交给 frame 内实例运行；
- 自动刷课控制合并到主浮窗面板，与采集 / 答题共用统一开关；
- DeepSeek V4 思考模式开关（`aiThinkingEnabled`）；
- AI 配置增加"测试连接"按钮；
- 采集翻页间隔可配置（`collectionDelay`）。

### Changed

- 三处版本号统一为 `1.5.1`（header、`APP.version`、`StudyAutoPlayer`）；
- 脚本文件名由 `chaoxing-answer-exporter.user.js` 改为 `chaoxing-learning-super-tool.user.js`；
- README 同步更新为「学习通超级工具」，新增自动刷课章节与安装链接。

## 1.2.4 - 2026-06-16

### Added

- AI 自动翻页答题任务持久化（`aiTaskPrefix`、`aiNavigationTimeout`）；
- 申请新权限 `unsafeWindow` 用于访问页面上下文；
- AI Prompt 简化为直接输出答案文本，不再要求 JSON 格式返回；
- 官方 DeepSeek API 自动去除 `/v1` 后缀并映射旧模型名（`deepseek-chat` → `deepseek-v4-flash`，`deepseek-reasoner` → `deepseek-v4-pro`）；
- `AIClient.resolveProviderSettings()` 统一处理 API 地址和模型配置；
- 简答题题型识别扩展（名词解释、解释题、材料分析、案例分析、翻译、写作、计算题）。

### Changed

- AI 返回结果直接解析为纯文本，不再尝试 JSON 解析；
- API Key 安全存储流程优化。

## 1.2.3 - 2026-06-16

### Added

- AI 自动翻页答题：在逐题换页模式下自动逐题调用 AI 并回填，支持跨页面断点恢复；
- `AutoFiller` 独立任务存储（`CXAE_AI_TASK_`），按试卷隔离 AI 答题进度；
- AI 答题面板增加"开始 AI 答题"和"停止"按钮；
- 按 `Esc` 可同时暂停采集和 AI 答题任务；
- 页面恢复（`pageshow`）时自动恢复 AI 答题任务。

### Changed

- AI 生成的答案同时记录到采集结果中（`source: 'ai-generated'`）；
- `AutoFiller` 支持逐题翻页答题循环（`runPagedTask`）。

## 1.2.2 - 2026-06-16

### Added

- 兼容 AI 思考模型：当 `content` 为空时，使用 `reasoning_content` 作为解析兜底；
- API 返回空内容时增加 `finish_reason` 判断（`length`、`content_filter`、`insufficient_system_resource`）；
- 无 `GM_xmlhttpRequest` 时自动回退到 `fetch` 请求。

### Changed

- 默认 API 地址改为 `https://api.deepseek.com`（去掉 `/v1` 后缀）；
- 默认模型改为 `deepseek-v4-flash`。

## 1.2.1 - 2026-06-16

### Added

- AI 自动答题：通过 DeepSeek 等 OpenAI 兼容 API 自动生成答案并回填；
- AI 答题设置面板：API 地址、API Key、模型名称、填充间隔；
- API Key 使用 `GM_setValue` / `GM_getValue` 安全存储，不写入 `localStorage`；
- 已采集答案回填功能：将采集到的正确答案自动填入当前页面对应题目；
- `AIClient` 模块：构建 Prompt、调用 API、解析响应；
- `AutoFiller` 模块：匹配题目节点并自动填写答案；
- 申请新权限：`GM_xmlhttpRequest`、`GM_getValue`、`GM_setValue`、`GM_deleteValue`；
- 新增 `@connect api.deepseek.com` 和 `@connect *`。

### Changed

- `SettingsStore` 支持敏感字段分离存储；
- 默认 AI 配置为 `deepseek-chat`，API 地址 `https://api.deepseek.com/v1`。

## 1.1.0 - 2026-06-16

### Added

- 新增随堂练习答题结果页采集模式；
- 读取 Vue 2 根实例中的 `questionList`；
- 支持从 `content`、`options` 和 `rightAnswer` 提取题干、选项与正确答案；
- 使用随堂练习活动名称作为导出文件标题；
- 为 Vue 数据异步加载增加轮询识别。

### Changed

- 页面模式扩展为逐题换页、长卷同页、随堂练习三种；
- 试卷范围识别加入 `activeId`、`activePrimaryId` 和 `quizId`。

## 1.0.0 - 2026-06-15

首个公开版本。

### Features

- 逐题换页采集与跨页面断点恢复
- 长卷同页采集与懒加载等待
- 未作答题"显示答案"处理
- 大题量题库支持
- 按试卷隔离本地采集状态
- 跳转循环保护
- Excel、Markdown 和 JSON 导出
- Shadow DOM 操作面板
- 深色模式适配
- 默认只导出题目、选项和正确答案
