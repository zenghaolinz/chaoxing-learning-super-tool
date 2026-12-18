# 学习通超级工具

一个用于超星学习通网页端的 Tampermonkey 用户脚本，通过右下角统一浮窗提供两大模块：

- **题目采集、导出与 AI 答题**：采集题目、选项与正确答案，导出 Excel / Markdown / JSON；支持上传本地 `.md` 题库进行高置信抗乱序直填与混合 RAG 检索，并可选调用 OpenAI 兼容或 Anthropic Claude API 自动答题（含图片题 OCR / 多模态识图）。
- **自动刷课**：在课程学习页自动播放视频、倍速控制、卡顿保活、自动下一节，以及章节测验 AI 作答与可选自动提交。

> 默认仅在本地采集题目、选项与正确答案；AI 自动答题与自动刷课均为可选功能，需按需开启并自行配置 API Key（本地模型可留空）。

## 核心功能速览

- **多模式采集与导出**：支持逐题换页、后台两并发批量采集、长卷同页与随堂练习采集；兼容简繁中文标签与答案页隐藏字母；支持断点恢复、跳过无答案题、导出 Excel / Markdown / JSON。
- **本地 `.md` 题库与 RAG**：支持多选上传脚本导出卷、整理汇总卷或纯文本笔记并自动去重；提供「混合 RAG」「纯本地 BM25」「全文前缀」三种模式，以及带安全阀的抗乱序离线直填与填空题反引号逐字锁定。
- **AI 自动答题与识图**：内置 16 个本地与云端服务商预设（含模型列表拉取、通用思考开关、图片 Base64 发送防 403），支持 OpenAI `/chat/completions` 与 Claude `/messages` 协议。
- **自动刷课与章节测验**：倍速播放、防卡顿恢复、自动切节，遇章节测验可自动调用 AI 作答并提交。

## 安装

### 1. 开启浏览器「允许用户脚本」（最易遗漏）

仅在 Tampermonkey 中显示“已启用”还不够，必须在浏览器扩展管理页开启 **「允许用户脚本」**：

- **Edge**：打开 `edge://extensions/` → 找到 **Tampermonkey** → 详细信息 → 打开 **「允许用户脚本」**，网站权限允许 `chaoxing.com`。
- **Chrome**：打开 `chrome://extensions/` → 找到 **Tampermonkey** → 详情 → 打开 **「允许用户脚本」**，确认允许访问 `chaoxing.com`。

### 2. 安装脚本

- **一键安装（推荐）**：[点击安装学习通超级工具](https://raw.githubusercontent.com/zenghaolinz/chaoxing-learning-super-tool/main/chaoxing-learning-super-tool.user.js)，在弹出的 Tampermonkey 页面点击「安装」，然后返回超星页面按 `Ctrl + F5` 刷新。
- **手动安装 / 更新**：打开 Tampermonkey → 添加新脚本（或编辑旧脚本）→ 清空后粘贴 [`chaoxing-learning-super-tool.user.js`](chaoxing-learning-super-tool.user.js) 全文 → `Ctrl + S` 保存 → 刷新超星页面。

## 题目采集与导出

进入支持的超星页面后，点击右下角蓝色 **「答」** 按钮打开面板。

### 基本操作

- **开始采集**：自动识别页面模式并逐题/批量读取，完成后点击 **Excel / Markdown / JSON** 导出。逐题采集期间请勿手动点击题号或翻页。
- **后台批量采集**：适用于 `/exam-ans/exam/test/reVersionTestStartNew` 考试页（含无 `start` 参数入口），在后台以两题并发读取题目与正确答案，当前页面保持不动；无答案题会记为「暂无答案」并继续，后续可重试。
- **扫描当前页**：仅读取当前页面已加载的题目（普通试卷 DOM 或随堂练习 Vue `questionList`）。
- **暂停与恢复**：点击 **「暂停并保存」** 或按 `Esc` 可停止跳转；进度保存在浏览器 `localStorage`，重开同一试卷后点 **「继续采集」** 即可续采。
- **回填已采集答案**：将已采集的正确答案自动填回当前页面对应题目。

### 支持的页面模式

| 模式 | 适用页面 | 说明 |
|---|---|---|
| 逐题换页 | 一次显示一题的自测/试卷回顾页 | 自动读题、翻页、刷新后继续 |
| 后台批量 | `reVersionTestStartNew` 考试/答案页 | 后台 2 并发抓取，页面不跳转，自动移除 `tag=1` |
| 长卷同页 | 所有题目在同一页的试卷 | 自动滚动触发懒加载；会跳转页面的「显示答案」将跳过 |
| 随堂练习 | `mobilelearn.chaoxing.com/page/quiz/stu/...` 答题结果页 | 直接读取 Vue 2 的 `questionList`（兼容繁体「正確答案」） |

### 导出字段

三种格式均包含 **序号、题型、题干、选项、正确答案、图片链接**（Excel 另含采集状态与备注；Markdown 在缺失答案时附带备注）。不包含我的答案、答案解析、难易度与知识点。

## AI 自动答题

点击面板「设置」配置 AI 参数，用于「AI 自动答题（自动翻页）」与自动刷课时的「章节测验 AI 作答」：

- **服务商预设**：一键填入 API 地址、协议、默认模型与图片模式；仅手动修改 API 地址或协议时会切回「自定义」，切换模型名不会重置预设。
- **接口类型**：`OpenAI 兼容 /chat/completions` 或 `Anthropic Claude /messages`。
- **API Key 与地址**：默认地址 `https://api.deepseek.com`（常见少填 `/v1` 或 `compatible-mode/v1` 会自动补齐；`127.0.0.1` / `localhost` / 内网地址可留空 API Key）。
- **模型选择**：支持内置下拉列表、点击 **「拉取列表」** 从 `/models` 获取并缓存，以及手动输入框双向同步。
- **填充间隔**：每题延迟，默认 `500ms`（遇 429 限流可调大）。
- **打开思考**：通用开关，按服务商自动附带对应思考参数（DeepSeek `thinking`、百炼 `enable_thinking`、Claude `thinking`、OpenAI `reasoning_effort`、本地引擎 `reasoning_effort` 等）；接口不支持时自动移除参数重试。
- **图片题处理**：支持 `自动` / `仅文字` / `OCR` / `多模态识图` / `OCR+多模态`；发送方式支持 `自动` / `Base64` / `原图 URL`（默认最多 3 张，单图超限自动压缩）。

配置完成后可点 **「测试连接」** 与 **「测试识图」** 验证。

<details>
<summary>查看内置服务商预设列表与推荐配置</summary>

| 服务商 | API 地址 | 接口类型 | 默认 / 示例模型 | 图片建议 |
|---|---|---|---|---|
| 本地 PolyStrata | `http://127.0.0.1:18085/v1` | OpenAI 兼容 | `qwen4-35b-a3b-ud-q4_k_xl` | Base64（可留空 Key） |
| Magpie · PolyStrata | `http://127.0.0.1:3425/v1` | OpenAI 兼容 | `polystrata/qwen4-35b-a3b-ud-q4_k_xl` | Base64（默认 Key `magpie`） |
| Magpie · WorkBuddy | `http://127.0.0.1:3425/v1` | OpenAI 兼容 | `workbuddy/deepseek-v4.1-flash` | Base64（默认 Key `magpie`） |
| Agnes AI | `https://apihub.agnes-ai.com/v1` | OpenAI 兼容 | `agnes-2.0-flash` | Base64 |
| DeepSeek 官方 | `https://api.deepseek.com` | OpenAI 兼容 | `deepseek-v4-flash` / `deepseek-v4-pro` | OCR（旧模型名自动映射） |
| 阿里百炼 / 千问 | `https://dashscope.aliyuncs.com/compatible-mode/v1` | OpenAI 兼容 | `qwen4-max` / `qwen3.7-plus` | Base64（多模态）/ OCR（文本） |
| 字节火山方舟 | `https://ark.cn-beijing.volces.com/api/v3` | OpenAI 兼容 | `ep-替换为你的接入点ID` / `doubao-seed-2.1-pro` | Base64 |
| 腾讯混元 | `https://api.hunyuan.cloud.tencent.com/v1` | OpenAI 兼容 | `hy4-flash` / `hy3` | Base64 |
| 智谱 GLM | `https://open.bigmodel.cn/api/paas/v4` | OpenAI 兼容 | `glm-5v-turbo` / `glm-5.3-flash` | Base64 |
| Kimi 中国区 / Global | `https://api.moonshot.cn/v1` 或 `.ai/v1` | OpenAI 兼容 | `kimi-k3.1-pro` | Base64 |
| MiniMax | `https://api.minimax.io/v1` | OpenAI 兼容 | `MiniMax-M4` / `MiniMax-M3.1-Flash` | Base64 |
| OpenAI | `https://api.openai.com/v1` | OpenAI 兼容 | `gpt-6.1-terra` / `gpt-6.2-sol` | Base64 |
| Claude 官方 | `https://api.anthropic.com/v1` | Anthropic `/messages` | `claude-sonnet-5-5` / `claude-opus-5-5` | Base64 |
| OpenRouter | `https://openrouter.ai/api/v1` | OpenAI 兼容 | `openai/gpt-6.1-terra` 等 | Base64 |

- 火山方舟通常需填写控制台生成的推理接入点 ID（`ep-...`）；阿里百炼也可改为业务空间专属域名。
- 若控制台出现图片 `403 Forbidden`，通常是第三方模型服务器无法直接拉取超星防盗链/登录态图片，将「图片发送方式」保持为 `Base64` 即可。

</details>

**所需脚本权限**：`GM_xmlhttpRequest`（调用 API）、`GM_getValue` / `GM_setValue` / `GM_deleteValue`（本地安全存 Key 与题库）、`unsafeWindow`（访问页面上下文）、`@connect`（`api.deepseek.com`、`127.0.0.1`、`localhost`、`*`）。

## 本地题库（.md）与 RAG

在浮窗 **「本地题库（.md）与 RAG」** 卡片中上传 Markdown 题库或笔记，作答时会先查题库，必要时再调用 AI。

### 1. 支持的 `.md` 格式

- **脚本导出的 `.md`**：直接上传「导出 Markdown」生成的文件（兼容重复题号、多行题干/选项、多行加粗填空答案；`未获取` 自动忽略）。
- **整理汇总版 `.md`**：按大题分区（如 `## 一、单选题` / `## 二、填空题` / `## 三、判断题`）、`### 1. 题干`、`- A. 选项`、`**答案**：B 【官方已核】`（可选 `- **解析**：...`）；`【官方已核】` 必须使用中文方头括号。
- **纯文本笔记 `.md`**：未解析出结构化试题时自动按段落切分为约 700 字笔记块供 RAG 检索（不会触发直填）。
- 支持多选或分批导入，按归一化题干与题型自动去重，优先保留「官方已核 > 有答案 > 解析更完整」的条目。

### 2. 三种阅读模式与抗乱序直填

| 模式 | 原理 | 适用场景 | 额外依赖 |
|---|---|---|---|
| **混合 RAG（默认）** | `BM25 + 字符 2-gram` 与 `Embedding` 向量经 RRF 融合取 Top-K；无 Embedding 时自动降级为纯 BM25 | 百题以上题库，兼顾精确匹配与语义改写 | 可选 |
| **纯本地检索（lexical）** | 仅 BM25 + 2-gram 检索 Top-K | 原题复现为主、零延迟/纯离线 | 无 |
| **全文前缀（prefix）** | 将题库固定拼在 `system` 前缀（默认上限 `24000` 字符，可调至 `120000`） | 几十题小文档或连贯笔记，复用 Prompt Cache | 无 |

**高置信原题直填（安全阀）**：
- 开启 **「高置信原题直填（抗乱序）」** 后，仅归一化题干完全一致（或选择题在 100% 选项重合且无安全差异下极高相似）且题型兼容时才直填；**命中时即使未配置远端 AI API Key 也可离线作答**。
- 选择题严格按**答案选项文字内容**匹配当前页面选项，无视选项乱序。
- 遇到否定/极性词差异（`能/不能`、`不/非/无/未`）、数值/比较符差异（`>1.8` / `<1.6`）、ASCII 术语差异（`DNA/RNA`）、单字差异（`转染/转导`）、跨题型、含 `[图片]` 选项或未加框的含 `或` 多别名填空时，**一律拦截不直填**，转交 AI 并附上 Top-K 参考独立作答。
- **填空题强制原样写全**：若平台把 `严紧或严谨` 这类含 `或` / 括号 / 斜杠 / 分号的内容作为**整串唯一答案**录入，用英文反引号框起该空（例如 ``**答案**：`严紧或严谨`；松弛 【官方已核】``），脚本会自动去掉反引号并逐字直填；未加反引号的 `或` 仍视为“择一作答”并交由 AI 处理。
- **用 AI Agent 自动改写题库**：见下方 **「6. 使用内置 Agent Skill 自动改写题库」**。

### 3. 在油猴脚本中启用

1. 打开 **「本地题库（.md）与 RAG」** 卡片，点击 **「上传 .md 题库」**（更新整库时建议先点 **「清空题库」**）。
2. 如已启用 Embedding（可选），展开 **「Embedding 语义向量配置」**，勾选启用、选择预设后点 **「测试 Embedding」** → **「构建/更新向量索引」**（向量按内容哈希增量缓存）。
3. 可展开 **「快速查题调试」** 粘贴题干，查看检索得分、是否触发直填及拦截原因。

### 4. 可选：本地 / 云端 Embedding 环境搭建

仅用**原题直填 + 纯本地 BM25** 无需任何额外环境。如需提升语义改写题召回率，可任选以下方案：

- **仓库自带 `embedding-server`（推荐 · `Qwen/Qwen3-Embedding-0.6B`）**：默认监听 `http://127.0.0.1:18086/v1/embeddings`，使用 CPU `float32`（0 显存占用，避免与本地对话模型抢显存），支持 MRL 维度裁剪（默认 `512`）。安装 [uv](https://docs.astral.sh/uv/)（或 Python 3.11+）后，Windows 直接运行 `embedding-server\start_qwen3_embedding.bat`（首次会自动创建 `.venv` 并下载约 1.2 GB 模型）。
- **Ollama**：执行 `ollama pull qwen3-embedding:0.6b`，在脚本 Embedding 预设选「自定义」，地址填 `http://127.0.0.1:11434/v1`，模型填 `qwen3-embedding:0.6b`，Key 留空。
- **云端 API**：直接选择脚本内置预设 `阿里百炼 · text-embedding-v4`（`https://dashscope.aliyuncs.com/compatible-mode/v1`）或 `OpenAI · text-embedding-3-small`（`https://api.openai.com/v1`）。

<details>
<summary>查看 embedding-server 镜像源、macOS/Linux 手动启动与环境变量</summary>

- **国内镜像与离线启动（PowerShell）**：
  ```powershell
  $env:HF_ENDPOINT = "https://hf-mirror.com"   # 首次下载加速
  $env:HF_HUB_OFFLINE = "1"                    # 下载完成后离线启动
  .\embedding-server\start_qwen3_embedding.bat
  ```
- **macOS / Linux 手动启动**：
  ```sh
  cd embedding-server
  uv venv .venv --python 3.12
  uv pip install --python .venv/bin/python torch --index-url https://download.pytorch.org/whl/cpu
  uv pip install --python .venv/bin/python "sentence-transformers>=4.1.0" "transformers>=4.51.0" "numpy>=1.26.0"
  .venv/bin/python server.py --host 127.0.0.1 --port 18086 --model Qwen/Qwen3-Embedding-0.6B --device cpu
  ```
- **常用环境变量**：`EMBED_PORT`（默认 `18086`）、`EMBED_MODEL`（默认 `Qwen/Qwen3-Embedding-0.6B`）、`EMBED_DEVICE`（默认 `cpu`；改 `cuda` 需先在 `.venv` 安装 CUDA 版 PyTorch）。
- **验证接口**：`curl http://127.0.0.1:18086/health` 返回 `"status": "ok"` 即就绪。

</details>

### 5. 本地交互式调试台（无需登录超星）

```sh
npm run playground
# 或 Windows 双击 debug\start_playground.bat
```

浏览器打开 `http://127.0.0.1:18087/` 即可直接上传 `.md`（或放入已忽略的 `samples/` 目录后点击「加载样本题库」），测试检索得分、安全阀与最终 Prompt。

### 6. 使用内置 Agent Skill 自动改写题库（可选）

如果手头的题库是 Word/PDF 复制文本、格式不规范的 `.md`，或有多份导出卷需要合并查漏、去掉冗余解析，可直接使用仓库自带的 [`skills/chaoxing-bank-formatter/SKILL.md`](skills/chaoxing-bank-formatter/SKILL.md)。它会自动遵循 `QuestionBankEngine` 的解析规则（`- A.` 选项前缀、`【官方已核】` 方头括号、保留原题干错别字/空格以保住离线直填，以及填空题反引号 `` `...` `` 原样写全）。

- **方式 A · 安装到支持 Agent Skills 的工具**：将整个 `skills/chaoxing-bank-formatter` 文件夹（含 `SKILL.md`）复制到技能目录后刷新会话即可：
  - 当前题库目录：`.agents/skills/chaoxing-bank-formatter/`（Antigravity / 通用）或 `.claude/skills/chaoxing-bank-formatter/`（Claude Code）
  - 全局目录：`~/.claude/skills/`、`~/.codex/skills/`、`~/.cursor/skills/`（按所用工具约定；也可通过支持 `skills` CLI 的环境从本仓库安装）
- **方式 B · 直接发给任意 AI 对话（零配置）**：将 [`skills/chaoxing-bank-formatter/SKILL.md`](skills/chaoxing-bank-formatter/SKILL.md) 作为附件上传或全文粘贴给任意 AI，再附上你的原始题库文件即可。

**常用提示词示例**：
- **改写单份题库**：`请按 chaoxing-bank-formatter 规则，把这份题库.md 改写成学习通超级工具可直接导入直填的精简 .md，另存为新文件，不要覆盖原文件。`
- **多卷合并查漏**：`请用 chaoxing-bank-formatter 对比这个文件夹里的全部试卷和旧汇总题库，补齐漏题、按选项正文核对答案并去重，有官方答案的打上 【官方已核】，输出新的精简汇总题库。`
- **锁定原样填空**：`填空第 21 题平台要求必须整串填“严紧或严谨”才给分，请按 chaoxing-bank-formatter 规则给它加上反引号锁定原样直填。`

> 提示：若顺手把本地 `chaoxing-learning-super-tool.user.js` 路径提供给 Agent，它会直接调用脚本内置的 `QuestionBankEngine` 执行导入解析与全量直填模拟校验。更新题库后请在脚本面板先点 **「清空题库」** 再重新上传。

## 自动刷课

进入课程学习页（`/mycourse/studentstudy`），打开浮窗在「自动刷课」区域按需调整后点 **「立即启动」**（点「暂停」停止）：

| 面板开关 / 参数 | 默认值 | 说明 |
|---|---:|---|
| 启用自动刷课 | 开 | 总开关 |
| 自动播放视频 | 开 | 自动接管播放并保活（每 1000ms 检查，卡顿 7000ms 尝试恢复，切节延迟 3000ms） |
| AI 做章节测验 | 开 | 遇到章节测验时调用 AI 自动填写（需已配置 AI 或本地题库） |
| 自动提交测验 | 开 | AI 作答完成后自动提交 |
| 找不到视频时跳过 | 关 | 关闭时优先尝试 AI 做测验 |
| 倍速 | 1.5 | 视频播放倍速 |

> `mooc2-ans` 课程页通常只是外层 iframe 外壳，脚本会自动退出外壳页并在 `mobilelearn.chaoxing.com` 子 frame 内运行。

## 数据与隐私

- 题目数据仅从当前已加载的超星页面读取，无需账号密码或 Cookie；导出文件均在浏览器本地生成（Excel 依赖 cdnjs 上的 SheetJS 0.18.5，Markdown / JSON 无外部依赖）。
- 采集进度与刷课设置保存在 `localStorage`；AI API Key 与 `Embedding API Key` 仅通过 `GM_setValue` 存放在本地，不写入 `localStorage`。
- 上传的 `.md` 题库保存在 `GM_setValue`（跨 `mooc1` / `mooc2-ans` / `mobilelearn` 共享）与 `IndexedDB`；向量采用 Base64 `Float32Array`，≤ 4 MB 时同步镜像两者，超出后仅存当前域名 `IndexedDB`。
- AI 答题与云端 Embedding 请求仅发送至你自行配置的 API 地址。

## 常见问题

- **页面没有出现蓝色「答」按钮**：确认 Tampermonkey 已启用、浏览器扩展页 **「允许用户脚本」** 已打开、允许访问 `chaoxing.com`、脚本已开启、无同类冲突脚本，然后按 `Ctrl + F5` 刷新。
- **随堂练习未识别**：确认打开的是 `mobilelearn.chaoxing.com` 的「答题结果」页而非活动列表，等待题目加载完毕后再点「开始采集」。
- **AI 答题失败或报 429**：检查 API Key、地址与模型名，确认 Tampermonkey 允许跨域请求；429 限流时调大「填充间隔」；本地地址（`127.0.0.1`）可留空 API Key。
- **图片题报 403 Forbidden**：第三方服务端拉取超星图片 URL 被防盗链/登录态拦截，将「图片发送方式」设为 `Base64`。
- **自动刷课不生效**：确认位于 `/mycourse/studentstudy` 且「启用自动刷课」「自动播放视频」已开启，尝试点击「立即启动」或 `Ctrl + F5` 刷新。
- **一直刷新同一道题**：按 `Esc` 暂停，禁用其他同类脚本后刷新页面，再点「继续采集」。
- **部分题目缺少正确答案**：通常因账号无权限、页面无「显示答案」按钮、答案由图片/特殊组件渲染，或随堂练习数据不含 `rightAnswer`；无法读取的题会跳过，不阻塞整套采集。
- **Excel 提示组件未加载**：检查网络或广告拦截插件是否屏蔽 cdnjs；可改用 Markdown 或 JSON 导出。

## 已知限制

- 超星不同课程页面结构存在差异，平台更新后部分选择器或 Vue 字段可能需适配。
- 长卷页中会触发页面跳转的「显示答案」不会自动点击；随堂练习目前适配 Vue 2 `questionList`。
- 图片、公式与特殊题型可能无法完整导出；AI 生成答案可能不准确，请自行核实。

## 项目结构与开发测试

```text
chaoxing-learning-super-tool/
├── chaoxing-learning-super-tool.user.js   # 主用户脚本
├── skills/chaoxing-bank-formatter/
│   └── SKILL.md                           # 题库格式改写 Agent Skill
├── embedding-server/                      # 可选本地 Qwen3 Embedding 服务
│   ├── server.py
│   ├── pyproject.toml
│   └── start_qwen3_embedding.bat
├── debug/                                 # 可选本地 RAG 调试台
│   ├── playground.html
│   ├── serve_playground.mjs
│   └── start_playground.bat
├── tests/                                 # 回归测试（全部使用合成样例）
│   ├── ai-config.test.cjs
│   ├── collector.test.cjs
│   └── rag-bank.test.cjs
├── README.md
├── CHANGELOG.md
├── package.json
├── package-lock.json
├── LICENSE
└── .gitignore
```

- **主要模块**：`ChaoxingAdapter`（DOM / Vue 适配）、`SessionStore`（进度存储）、`Collector`（采集控制）、`Exporter`（导出）、`QuestionBankEngine`（`.md` 解析、去重、检索与安全直填）、`AIClient`（API 调用）、`AutoFiller`（回填）、`AppUI`（Shadow DOM 面板）、`StudyAutoPlayer`（自动刷课）。
- **运行测试**（安装脚本无需 Node.js；开发验证需 Node.js >= 20.19）：
  ```sh
  npm ci
  npm run check
  npm test
  ```
  测试全部使用合成页面、合成 `.md` 样本与模拟响应，覆盖采集回填、AI 预设/模型列表与 RAG 解析、反引号原样填空、去重、直填安全阀及 Embedding 缓存降级（真实试卷可放在被 `.gitignore` 忽略的 `samples/` 目录）。

## 免责声明

本项目仅用于个人学习、课程复习、错题整理及已获授权内容的导出。请遵守学校规定、课程要求、超星平台规则、考试纪律及适用法律法规，禁止用于考试作弊、未经授权的数据抓取、商业倒卖或其他违规用途。

## License

[MIT License](LICENSE)
