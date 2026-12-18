# 学习通超级工具

一个用于超星学习通网页端的 Tampermonkey 用户脚本，集 **题目采集 / 导出 / AI 答题 / 回填** 与 **自动刷课（视频自动播放、保活、自动下一节、章节测验 AI 作答）** 于一体，统一浮窗面板控制。

脚本由两大模块组成：

- **题目采集 / 导出 / AI 答题模块**：采集题目、选项与正确答案，导出为 Excel、Markdown 或 JSON；可选调用 DeepSeek 等 OpenAI 兼容 API（或 Claude 官方 /messages 协议）自动生成答案并回填，支持多服务商预设与图片题（OCR / 多模态识图）；
- **自动刷课模块**：在课程学习页自动接管视频播放，倍速观看、卡顿自动恢复，播完自动进入下一节；遇到章节测验可调用 AI 自动作答并提交。

> 默认只采集题目、选项和正确答案；AI 自动答题与自动刷课为可选功能，需自行配置 API Key 并按需开启。

## 功能

### 题目采集与导出

- **逐题换页采集**：保存当前题后自动进入下一题，页面刷新后继续任务；
- **后台批量采集**：支持的考试页可直接在后台读取各题及正确答案，两题并发、进度自动保存，当前页面保持不动；
- **长卷同页采集**：一次解析当前页面已经加载的全部题目；
- **随堂练习采集**：直接读取随堂练习页面已经加载的 `questionList` 数据；
- **AI 自动答题**：调用 DeepSeek 等 OpenAI 兼容 API 或 Claude 官方 `/messages` 生成答案并自动回填（支持自动翻页）；
- **本地 `.md` 题库与混合 RAG**：支持上传多份 `.md` 题库/笔记并去重合并，提供「混合 RAG（BM25 + 可选 Embedding）」「纯本地 BM25」「全文前缀（Prefix Prompt）」三种模式，以及带安全阀的高置信原题抗乱序直填；
- **多服务商预设**：一键套用 Agnes / 百炼 / 火山方舟 / 混元 / 智谱 / Kimi / MiniMax / OpenAI / Claude / OpenRouter 等配置；
- **图片题处理**：自动 / 仅文字 / OCR / 多模态识图 / OCR+多模态，图片默认 Base64 发送避免超星图片 403；
- **已采集答案回填**：将之前采集到的正确答案自动填入当前页面对应题目；
- **自动显示答案**：未作答题存在"显示答案"时，尝试进入答案页后继续采集；
- **简繁中文识别**：兼容“显示答案 / 顯示答案”“下一题 / 下一題”等按钮文字，以及繁体题型、题号、题数和答案标签；
- **答案页选项识别**：正确选项字母被对勾替换后，仍从 HTML 属性读取字母，保留完整的独立选项；
- **断点恢复**：刷新、关闭页面或手动暂停后，可继续未完成任务；
- **大题量支持**：适用于 500 题等大型题库；
- **进度隔离**：不同试卷或练习活动分别保存状态；
- **循环保护**：无法确认题号或重复跳转时自动停止，避免无限刷新；
- **多格式导出**：支持 Excel、Markdown 和 JSON。

### 自动刷课

- **自动播放视频**：进入课程学习页后自动接管并播放视频；
- **倍速观看**：可在面板中设置播放倍速（默认 1.5×）；
- **播放保活**：视频卡顿、暂停或异常中断时自动恢复播放，静音兜底；
- **自动下一节**：当前视频播完后自动切换到下一节继续学习；
- **章节测验 AI 作答**：检测到章节测验时调用 AI 自动填写答案；
- **自动提交测验**：AI 作答完成后自动提交（可在面板关闭）；
- **找不到视频时跳过**：非视频步骤可跳过，或优先尝试 AI 做测验；
- **统一面板**：刷课控制已合并到主浮窗，与采集 / 答题共用同一面板。

## 支持的页面模式

### 1. 逐题换页模式

适用于一次只显示一道题、点击"下一题"后页面重新加载的自测题或试卷回顾页面。

脚本会依次：

1. 读取当前题目与正确答案；
2. 将结果和进度保存到浏览器本地；
3. 自动进入下一题；
4. 页面重新加载后恢复任务；
5. 从下一道缺失题继续采集。

如果“显示答案”按钮已经出现，脚本会直接点击，省去原先每题 650ms 的答案等待；点击后仍会等待答案加载完成。

#### 后台批量采集

对于 `/exam-ans/exam/test/reVersionTestStartNew` 页面，可以使用更快的后台模式：

支持从考试入口直接打开的链接，即使网址没有 `start` 参数，也会显示批量采集按钮。后台请求会显式指定题号，并去除 `tag=1` 的恢复进度标记，避免重复返回上次浏览的题目。

1. 更新脚本并刷新题目页面；
2. 保持“未作答题自动点击显示答案”开启；如果正在逐题采集，先点击“暂停并保存”；
3. 点击“后台批量采集”。脚本先验证一题，再同时读取两题，不再逐页跳转；
4. 完成后点击 Excel、Markdown 或 JSON 导出。

每道题读取成功后都会保存，点击“暂停并保存”可取消正在读取的请求。再次点击“后台批量采集”会跳过已有答案，并重试尚未获取答案的题目。刷新页面后任务会暂停，点击该按钮即可继续。

没有答案的题会保留题干、选项和图片，标记为“暂无答案”并继续后续题目，不会中断整批采集；首题无答案也同样处理。这些题仍可导出，再次点击“后台批量采集”时会重试。

此模式沿用当前登录状态和分页链接，只读取当前账号可查看的答案页。遇到链接过期、登录失效、访问限制或返回题号不匹配时，会停止并保留进度；可重新打开题目页面后继续，或改用逐题采集。其他页面不会显示此按钮。速度取决于服务器响应，目前已验证分页直读与本地回归测试，尚未实测完整 500 题的耗时。

如果需要替换旧版采集的错误选项，请先备份导出，再“清空当前试卷数据”并重新采集；已有答案默认会保留。

### 2. 长卷同页模式

适用于多道题全部显示在同一页面中的试卷。

脚本会自动滚动页面等待懒加载内容出现，再逐题解析当前页面，不点击"下一题"。

如果某道题的"显示答案"会离开整张长卷页面，该题会被跳过，避免破坏整页采集流程。

### 3. 随堂练习模式

适用于超星随堂练习的答题结果页面，例如：

```text
https://mobilelearn.chaoxing.com/page/quiz/stu/quizStudentQuestion...
```

这类页面的题目由 Vue 组件渲染，页面文本可能显示为繁体"正確答案"，普通 DOM 选择器不一定能稳定读取。

脚本会直接读取当前页面已经加载的题目数据，包括：

- `content`：题干；
- `options`：选项；
- `rightAnswer`：正确答案；
- 活动名称：作为导出文件标题。

随堂练习模式不会点击页面按钮，也不需要逐题跳转。打开答题结果页面后，点击"开始采集"即可一次性保存当前活动的全部题目。

### 4. 课程学习页（自动刷课）

适用于课程学习页：

```text
https://mooc2-ans.chaoxing.com/mycourse/studentstudy
```

脚本会在该页面自动接管视频播放、倍速、保活、自动下一节，并处理章节测验。

注意：`mooc2-ans.chaoxing.com` 外壳页经常只是一个 iframe 外壳，真正的题目或视频在 `mobilelearn.chaoxing.com` 的 frame 内。脚本会检测外壳页并退出，交给 iframe 内匹配到的脚本实例运行，避免重复挂载面板或只能扫到底部确认框。

## AI 自动答题

脚本可以通过 DeepSeek 等 OpenAI 兼容 API 自动为当前页面的题目生成答案并回填，也用于章节测验的自动作答。

### 配置

1. 点击右下角"答"按钮打开面板；
2. 在"设置"区域的 AI 配置中填写：
   - **服务商预设**：可一键填入 PolyStrata（本地 AI）、Magpie 本地网关、Agnes、DeepSeek、阿里百炼/千问、火山方舟、腾讯混元、智谱 GLM、Kimi、MiniMax、OpenAI、Claude、OpenRouter 等预设的 API 地址、模型与图片模式；仅手动改 API 地址或接口类型时会回到"自定义"；
   - **接口类型**：`OpenAI 兼容 /chat/completions` 或 `Anthropic Claude /messages`；
   - **API Key**：你的 DeepSeek 或其他 OpenAI 兼容服务 / Claude 官方的密钥（`127.0.0.1` / `localhost` / 内网地址可留空）；
   - **API 地址**：默认 `https://api.deepseek.com`（官方 DeepSeek API 会自动去除 `/v1` 后缀，并映射旧模型名；常见少填 `/v1` 或 `compatible-mode/v1`、以及本地地址少填 `/v1` 时会自动补齐）；
   - **模型选择与名称**：每个预设自带常用模型下拉列表，可点"拉取列表"从 `/models` 获取服务端模型并缓存，也保留手动填写输入框双向同步（PolyStrata 本地预设默认 `qwen4-35b-a3b-ud-q4_k_xl`）；
   - **填充间隔**：每题之间的延迟，默认 500ms；
   - **打开思考**：通用开关，会按服务商自动使用 DeepSeek/Qwen/Claude/MiniMax/GLM/OpenAI 等思考参数；接口不支持时会去掉参数重试；
   - **图片题处理**：`自动` / `仅文字` / `OCR 识别图片文字` / `多模态识图` / `OCR+多模态`；
   - **图片发送方式**：`自动` / `Base64（登录图片更稳）` / `原图 URL`；图片过大自动压缩，超过限制自动截断；
   - **最多发送图片数**：1–8 张，默认 3；
3. 可点击"测试连接"验证配置，或"测试识图"探测接口是否接受图片输入；
4. API Key 使用 `GM_setValue` 安全存储，不会写入 `localStorage`。

> 图片题 / 多服务商预设的完整说明见 [README-image-ai.md](./README-image-ai.md)。

### 使用

- **AI 自动答题（自动翻页）**：对当前页面已识别的题目调用 API 生成答案并自动填写，逐题换页试卷会按题号自动作答并保存进度；
- **回填已采集答案**：将之前采集到的正确答案回填到当前页面对应的题目中；
- **章节测验 AI 作答**：在自动刷课过程中检测到章节测验时自动调用 AI 填写并（可选）提交。

### 权限说明

AI 功能需要以下额外权限：

- `GM_xmlhttpRequest`：向 AI API 发送请求；
- `GM_getValue` / `GM_setValue` / `GM_deleteValue`：安全存储 API Key；
- `unsafeWindow`：访问页面上下文；
- `@connect api.deepseek.com` / `@connect 127.0.0.1` / `@connect localhost` / `@connect *`：允许连接云端与本地 AI API 服务。

## 本地题库（.md）与 RAG 环境搭建

从 **v1.7.0** 起，浮窗新增 **「本地题库（.md）与 RAG」** 卡片。你可以直接上传 Markdown 格式的题库或课程笔记，让脚本在作答时先查题库再调用 AI。

### 1. 支持的 `.md` 格式

- **脚本导出的 `.md`**：直接上传本脚本「导出 Markdown」生成的文件（兼容重复题号、多行题干、多行选项、多行加粗填空答案；`未获取` 会自动忽略为无答案）。
- **整理汇总版 `.md`**：支持按大题分区（如 `## 一、单选题` / `## 二、填空题` / `## 三、判断题`）、`### 1. 题干`、`- **答案**：**B**（B. 选项正文） \`【官方已核】\``、`- **解析**：...`；`## 说明`、`## 目录` 等非题干章节会自动跳过。
- **纯文本笔记 `.md`**：若文件未解析出结构化试题，会自动按标题/段落切分为约 700 字的笔记块供 RAG 检索（不会触发直填）。
- 支持**一次多选或分批导入**，按归一化题干与题型自动去重，并优先保留「官方已核 > 有答案 > 解析更完整」的条目。

### 2. 三种阅读模式与抗乱序直填

| 模式 | 原理 | 适用场景 | 额外依赖 |
|---|---|---|---|
| **混合 RAG（默认推荐）** | `BM25 + 字符 2-gram` 与 `Embedding` 向量经 **RRF** 融合取 Top-K；Embedding 不可用时自动降级为纯 BM25 | 百题以上题库，兼顾原题/术语精确匹配与改写语义召回 | 可选（不开启时等同纯本地 BM25） |
| **纯本地检索（lexical）** | 仅 `BM25 + 字符 2-gram` 检索 Top-K | 原题复现为主、追求零延迟/完全离线 | 无 |
| **全文前缀（prefix）** | 将题库/笔记固定拼在 `system` 消息前缀（默认上限 `24000` 字符，可调至 `120000`） | 几十题小文档或连贯教材笔记，配合本地引擎 / 云端 Prompt Cache 复用 KV Cache | 无 |

**高置信原题直填（安全阀）**：
- 开启「高置信原题直填（抗乱序）」后，仅当归一化题干完全一致（或选择题在选项 100% 重合且无安全差异下极高相似）且题型兼容时才直接回填，**命中时即使未配置远端 AI API Key 也可离线作答**。
- 选择题严格按**答案选项文字内容**匹配当前页面选项，不受选项乱序影响。
- 遇到否定词/极性词差异（如 `能/不能`、`不/非/无/未`）、数值或比较符差异（如 `>1.8` / `<1.6`）、ASCII 术语差异（如 `DNA/RNA`）、单字差异（如 `转染/转导`）、跨题型、含 `[图片]` 选项或含 `或` 的多别名填空时，**一律拦截不直填**，安全转交 AI 并附上 Top-K 参考题与解析独立核对。
- **填空题强制原样写全**：若原题库老师把 `严紧或严谨` 这类含 `或` / 括号 / 斜杠 / 分号的内容作为**整串唯一答案**录入，可用英文反引号框起该空（例如 ``**答案**：`严紧或严谨`；松弛 【官方已核】``），脚本会自动去掉反引号并逐字直填；未加反引号的 `或` 仍视为“择一作答”并交由 AI 处理。
- **用 AI Agent 自动改写题库**：仓库内置通用 Agent Skill [`skills/chaoxing-bank-formatter/SKILL.md`](skills/chaoxing-bank-formatter/SKILL.md)，可把非标准题库或多份导出卷改写、去重、查漏为脚本兼容的精简 `.md`，具体用法见下方 **「6. 使用内置 Agent Skill 自动改写题库」**。

### 3. 本地 RAG（Embedding）环境搭建

如果只用**原题直填 + 纯本地 BM25 检索**，无需安装任何 Python/模型，直接上传 `.md` 即可使用。若希望提升**语义改写题**的召回率，可按需选择以下任一方案启用 Embedding：

#### 方案 A：使用仓库自带的 `embedding-server`（推荐 · `Qwen/Qwen3-Embedding-0.6B`）

> 提示：`PolyStrata` 等纯对话推理引擎暂未暴露 `/v1/embeddings` 文本向量接口，因此本仓库在 `embedding-server/` 提供了一个轻量 OpenAI 兼容向量服务，默认监听 `http://127.0.0.1:18086/v1/embeddings`。
> 为避免与本地主模型（例如 `PolyStrata`）抢占 8 GB 等中小显存，`embedding-server` 默认使用 **CPU `float32`（0 显存占用）**，支持 MRL 维度裁剪（默认输出 `512` 维）与 CORS。

1. **前置准备**：克隆本仓库，并安装 [uv](https://docs.astral.sh/uv/)（Windows 可在 PowerShell 运行 `winget install --id=astral-sh.uv -e`）或准备 Python 3.11+。
2. **Windows 一键启动**：双击或运行 `embedding-server\start_qwen3_embedding.bat`：
   - 首次运行会自动在 `embedding-server\.venv` 安装 CPU 版 PyTorch 与 `sentence-transformers`，并下载 `Qwen/Qwen3-Embedding-0.6B`（约 1.2 GB）到 `embedding-server\.cache`。
   - 国内网络若拉取 Hugging Face 较慢，可先在 PowerShell 设置镜像后再运行：
     ```powershell
     $env:HF_ENDPOINT = "https://hf-mirror.com"
     .\embedding-server\start_qwen3_embedding.bat
     ```
   - 后续完全离线启动可先设置 `$env:HF_HUB_OFFLINE = "1"`（CMD 下用 `set HF_HUB_OFFLINE=1`）。
3. **macOS / Linux 或手动启动**：
   ```sh
   cd embedding-server
   uv venv .venv --python 3.12
   uv pip install --python .venv/bin/python torch --index-url https://download.pytorch.org/whl/cpu
   uv pip install --python .venv/bin/python "sentence-transformers>=4.1.0" "transformers>=4.51.0" "numpy>=1.26.0"
   .venv/bin/python server.py --host 127.0.0.1 --port 18086 --model Qwen/Qwen3-Embedding-0.6B --device cpu
   ```
4. **常用环境变量与可选 GPU**：
   - `EMBED_PORT`：修改监听端口（默认 `18086`）。
   - `EMBED_MODEL`：切换模型（默认 `Qwen/Qwen3-Embedding-0.6B`，显存/内存充足且需更强语义理解时可换 `Qwen/Qwen3-Embedding-4B`）。
   - `EMBED_DEVICE`：默认 `cpu`；当前 `.venv` 默认安装的是 CPU 版 PyTorch，如需改用 GPU，需先在 `.venv` 中换装对应 CUDA 版本的 PyTorch 再设置 `EMBED_DEVICE=cuda`。
5. **验证服务可用**：
   ```sh
   curl http://127.0.0.1:18086/health
   curl http://127.0.0.1:18086/v1/models
   ```
   返回 `"status": "ok"` 及 `Qwen/Qwen3-Embedding-0.6B` 即表示就绪。

#### 方案 B：使用 Ollama 等其他本地 `/v1/embeddings` 服务

若本机已安装 Ollama，可直接拉取并复用其 OpenAI 兼容接口：

```sh
ollama pull qwen3-embedding:0.6b
```

然后在脚本 Embedding 配置中选择「自定义」，API 地址填 `http://127.0.0.1:11434/v1`，模型填 `qwen3-embedding:0.6b`，API Key 留空。

#### 方案 C：使用云端 Embedding API（零本地部署）

不想在本地启动服务时，可直接在脚本 Embedding 预设中选择：
- **阿里百炼 · `text-embedding-v4`**：地址 `https://dashscope.aliyuncs.com/compatible-mode/v1`（默认 1024 维，支持 MRL 调为 512 维节省缓存空间）。
- **OpenAI · `text-embedding-3-small`**：地址 `https://api.openai.com/v1`（默认 512 维）。

### 4. 在油猴脚本中启用与建索引

1. 打开超星页面右下角「答」按钮，进入 **「本地题库（.md）与 RAG」** 卡片，点击 **「上传 .md 题库」**。
2. 展开 **「Embedding 语义向量配置（可选 · Qwen）」**，打开 **「启用 Embedding 语义检索」** 并选择对应预设（云端需填入 API Key，本地留空）。
3. 点击 **「测试 Embedding」** 确认返回正常维度与耗时（首次访问 `127.0.0.1` 时如 Tampermonkey 弹出跨域确认请选择允许）。
4. 点击 **「构建/更新向量索引」**。向量按题目内容哈希增量缓存，后续追加新题只会计算新增部分。
5. 可展开 **「快速查题调试」** 粘贴一道题干，查看 BM25 / 语义相似度与是否触发直填及拦截原因。

### 5. 本地交互式调试台（无需登录超星）

仓库内置了零外部依赖的调试台，直接加载 `chaoxing-learning-super-tool.user.js` 内真实的 `QuestionBankEngine`：

```sh
npm run playground
# 或 Windows 双击 debug\start_playground.bat
```

浏览器打开 `http://127.0.0.1:18087/` 即可上传 `.md`（也可把调试题库放在被 `.gitignore` 忽略的 `samples/` 目录后点「加载样本题库」），对比乱序原题、1 字陷阱与改写题的检索得分和最终 Prompt，并可直接发送到本地 PolyStrata（`127.0.0.1:18085`）试答。

### 6. 使用内置 Agent Skill 自动改写题库（可选）

手头的题库如果是 Word/PDF 复制文本、格式不规范的 `.md`，或者有多份导出试卷需要合并查漏、去掉冗余解析，可以直接让 AI Agent 调用仓库自带的 [`skills/chaoxing-bank-formatter/SKILL.md`](skills/chaoxing-bank-formatter/SKILL.md) 处理。它会自动遵守 `QuestionBankEngine` 的解析规则（包括 `- A.` 选项前缀、`【官方已核】` 方头括号、保留原题干错别字/空格以保住离线直填，以及填空题反引号 `` `...` `` 原样写全）。

#### 方式 A：安装到支持 Agent Skills 的工具

将整个 `skills/chaoxing-bank-formatter` 文件夹（包含里面的 `SKILL.md`）复制到你所用工具的技能目录：

| 使用范围 / 工具 | 目标路径示例 |
|---|---|
| 仅当前工作区（Antigravity / 通用） | `<你的题库目录>/.agents/skills/chaoxing-bank-formatter/` |
| 仅当前工作区（Claude Code） | `<你的题库目录>/.claude/skills/chaoxing-bank-formatter/` |
| 全局目录（Claude Code / Codex / Cursor 等） | `~/.claude/skills/`、`~/.codex/skills/`、`~/.cursor/skills/`（视具体工具约定） |

复制完成后重启或刷新会话即可被 Agent 自动发现；如使用支持 `skills` CLI 的环境，也可直接从仓库安装 `chaoxing-bank-formatter`。

#### 方式 B：直接发给任意 AI 对话（零配置）

不使用 Agent 工具时，直接打开 [`skills/chaoxing-bank-formatter/SKILL.md`](skills/chaoxing-bank-formatter/SKILL.md)，将文件作为附件上传或全文粘贴给任意 AI（如 ChatGPT、Claude、DeepSeek、Kimi 等），再附上你的原始题库即可。

#### 常用提示词示例

- **改写单份非标准题库**：
  > 请按 `chaoxing-bank-formatter` 的规则，把 `原始题库.md` 改写成学习通超级工具可直接导入直填的精简 `.md`，另存为新文件，不要覆盖原文件。
- **多份试卷合并查漏**：
  > 请用 `chaoxing-bank-formatter` 对比这个文件夹里的全部试卷和旧汇总题库，补齐漏题、按选项正文核对答案并去重，有官方答案的打上 `【官方已核】`，输出新的精简汇总题库。
- **锁定必须整串填写的填空题**：
  > 填空第 21 题平台要求必须整串填“严紧或严谨”才给分，请按 `chaoxing-bank-formatter` 规则给它加上反引号锁定原样直填。

#### 使用小贴士

- 对话时如果顺手把本地 `chaoxing-learning-super-tool.user.js` 的路径发给 Agent，它会直接用脚本内置的 `QuestionBankEngine` 做一遍导入解析与全量直填模拟校验。
- 题库生成或更新后，请在超星页面浮窗的 **「本地题库（.md）与 RAG」** 中先点击 **「清空题库」**，再重新上传新的 `.md`，避免与旧版缓存条目叠加。

## 自动刷课使用方法

1. 进入课程学习页（`/mycourse/studentstudy`）；
2. 点击右下角"答"按钮打开面板；
3. 在"自动刷课"区域按需开启：
   - **启用自动刷课**：总开关；
   - **自动播放视频**：自动接管视频播放；
   - **AI 做章节测验**：遇到章节测验时调用 AI 作答；
   - **自动提交测验**：AI 作答后自动提交；
   - **找不到视频时跳过**：关闭后会优先尝试 AI 做测验；
   - **倍速**：设置播放倍速；
4. 点击"立即启动"开始，"暂停"停止。

### 自动刷课参数

| 参数 | 默认值 | 说明 |
|---|---:|---|
| 启用自动刷课 | 开 | 总开关 |
| 自动播放视频 | 开 | 自动接管视频 |
| AI 做章节测验 | 开 | 章节测验用 AI 作答 |
| 自动提交测验 | 开 | AI 作答后自动提交 |
| 找不到视频时跳过 | 关 | 关闭则优先 AI 做测验 |
| 倍速 | 1.5 | 播放倍速 |
| 重试间隔 | 2000ms | 播放失败重试间隔 |
| 最大重试 | 10 | 播放失败最大重试次数 |
| 视频检查间隔 | 1000ms | 保活检查频率 |
| 切换延迟 | 3000ms | 进入下一节前延迟 |

## 安装前：开启"允许用户脚本"

这是最容易遗漏的一步。

即使 Tampermonkey 已安装并显示"已启用"，浏览器扩展详情页中的 **"允许用户脚本"** 没有开启时，脚本仍可能完全不运行。

### Microsoft Edge

1. 在地址栏打开：

   ```text
   edge://extensions/
   ```

2. 找到 **Tampermonkey**；
3. 点击"详细信息"或"管理扩展"；
4. 打开 **"允许用户脚本"**；
5. 将网站访问权限设为"在所有网站上"，或至少允许访问 `chaoxing.com`；
6. 返回超星页面，按 `Ctrl + F5` 强制刷新。

### Google Chrome

1. 在地址栏打开：

   ```text
   chrome://extensions/
   ```

2. 找到 **Tampermonkey**；
3. 点击"详情"；
4. 打开 **"允许用户脚本"**；
5. 确认 Tampermonkey 可以访问超星网站；
6. 返回超星页面，按 `Ctrl + F5` 强制刷新。

> "脚本已启用"和"允许用户脚本"是两个不同的开关，两个都需要开启。

## 安装

### 一键安装

[点击安装学习通超级工具](https://raw.githubusercontent.com/zenghaolinz/chaoxing-learning-super-tool/main/chaoxing-learning-super-tool.user.js)

Tampermonkey 应自动打开安装页面。点击"安装"后刷新超星页面即可。

### 手动安装

1. 打开 Tampermonkey 管理面板；
2. 点击"添加新脚本"；
3. 删除编辑器中的默认内容；
4. 将 `chaoxing-learning-super-tool.user.js` 的完整内容粘贴进去；
5. 按 `Ctrl + S` 保存；
6. 刷新超星题目页面。

## 使用方法

进入支持的超星页面后，右下角会出现蓝色"答"按钮。

### 开始采集

1. 点击右下角"答"按钮；
2. 点击"开始采集"；
3. 脚本自动识别页面模式；
4. 等待采集完成；
5. 选择 Excel、Markdown 或 JSON 导出。

逐题采集期间，请不要手动点击题号、"上一题"或"下一题"。

### 扫描当前页

"扫描当前页"只处理当前页面已加载的数据：

- 普通试卷页：读取当前 DOM 中的题目；
- 随堂练习页：读取 Vue `questionList` 中的全部题目。

### 暂停与恢复

- 点击"暂停并保存"，或按 `Esc`，可以停止自动跳转；
- 已采集结果保存在当前浏览器的 `localStorage` 中；
- 重新打开同一份试卷后，点击"继续采集"即可恢复；
- 随堂练习模式一次性完成，通常不需要断点恢复。

## 导出内容

| 字段 | Excel | Markdown | JSON |
|---|---:|---:|---:|
| 序号 | ✓ | ✓ | ✓ |
| 题型 | ✓ | ✓ | ✓ |
| 题干 | ✓ | ✓ | ✓ |
| 选项 | ✓ | ✓ | ✓ |
| 正确答案 | ✓ | ✓ | ✓ |
| 图片链接 | ✓ | ✓ | ✓ |
| 我的答案 |  |  |  |
| 答案解析 |  |  |  |
| 难易度 |  |  |  |
| 知识点 |  |  |  |

## 数据与隐私

- 题目数据只从当前超星页面已加载的内容中读取；
- 随堂练习模式读取页面现有的 Vue 数据，不额外请求接口；
- 采集进度保存在浏览器本地；
- 导出文件在浏览器本地生成；
- 脚本不需要账号密码或 Cookie；
- AI 功能需要自行提供 API Key，Key 通过 `GM_setValue` 存储在本地，不会上传或外传（`Embedding API Key` 同样仅存 `GM_setValue('CXAE_RAG_EMBED_API_KEY')`，不写入 `localStorage`）；
- 上传的 `.md` 题库仅保存在本地浏览器：`GM_setValue`（跨 `mooc1` / `mooc2-ans` / `mobilelearn` 子域共享）与 `IndexedDB`；向量采用 Base64 `Float32Array`，总大小 ≤ 4 MB 时同步镜像 `GM_setValue` 与 `IndexedDB`，超出 4 MB 时仅存于当前域名 `IndexedDB`；
- AI 答题请求仅发送到你配置的 API 地址；
- Excel 导出使用 SheetJS 0.18.5，Markdown 和 JSON 不依赖外部组件。

## 常见问题

### 页面没有出现蓝色按钮

依次检查：

1. Tampermonkey 是否启用；
2. 是否打开"允许用户脚本"；
3. 是否允许 Tampermonkey 访问 `chaoxing.com`；
4. 当前脚本是否启用；
5. 页面是否已经加载出题目；
6. 是否按 `Ctrl + F5` 刷新；
7. 是否同时启用了其他同类脚本。

### 随堂练习页面没有识别

1. 确认打开的是"答题结果"页面，而不是活动列表；
2. 等待题目完整显示后再点击"开始采集"；
3. 确认 URL 属于 `mobilelearn.chaoxing.com`；
4. 按 `Ctrl + F5` 刷新；
5. 如果页面没有向当前账号提供 `rightAnswer`，脚本无法导出正确答案。

### AI 答题不工作

1. 确认已在设置中填写 API Key；
2. 确认 API 地址正确（默认 `https://api.deepseek.com`）；
3. 确认 API Key 有余额且未过期；
4. 确认模型名称正确；
5. 检查 Tampermonkey 是否允许跨域请求；
6. 如果提示 429 错误，调大填充间隔后重试。

### 自动刷课不生效

1. 确认进入的是课程学习页（`/mycourse/studentstudy`），脚本仅在该页面接管视频；
2. 确认面板中"启用自动刷课"和"自动播放视频"已开启；
3. 点击"立即启动"手动触发；
4. 确认页面存在 `video` 元素或视频 iframe；
5. 若当前步骤是章节测验而非视频，确认"AI 做章节测验"已开启并配置了 API Key；
6. 按 `Ctrl + F5` 刷新后重试。

### 一直刷新同一道题

1. 按 `Esc` 暂停；
2. 禁用其他旧版或同类脚本；
3. 刷新当前页面；
4. 再点击"继续采集"。

### 部分题目没有正确答案

可能原因包括：

- 当前账号没有查看答案的权限；
- 页面没有"显示答案"按钮；
- 答案由图片、公式或特殊组件渲染；
- 超星更新了页面结构；
- 长卷页面中的"显示答案"会离开当前试卷；
- 随堂练习的题目数据中没有 `rightAnswer`。

无法读取的题目会记录为跳过，不会阻塞整套采集。

### Excel 提示组件未加载

Excel 导出依赖 cdnjs 上的 SheetJS。请检查网络、广告拦截器或其他扩展是否阻止资源加载。

Markdown 和 JSON 可以作为备用。

## 项目结构

```text
chaoxing-learning-super-tool/
├── chaoxing-learning-super-tool.user.js
├── skills/
│   └── chaoxing-bank-formatter/
│       └── SKILL.md
├── embedding-server/
│   ├── server.py
│   ├── pyproject.toml
│   └── start_qwen3_embedding.bat
├── debug/
│   ├── playground.html
│   ├── serve_playground.mjs
│   └── start_playground.bat
├── tests/
│   ├── collector.test.cjs
│   ├── ai-config.test.cjs
│   └── rag-bank.test.cjs
├── README.md
├── README-image-ai.md
├── CHANGELOG.md
├── package.json
├── package-lock.json
├── LICENSE
└── .gitignore
```

脚本内部主要模块：

**题目采集 / 导出 / AI 答题模块**

- `ChaoxingAdapter`：识别 DOM 页面和 Vue 随堂练习数据；
- `SessionStore`：按试卷或活动保存进度；
- `Collector`：处理采集模式；
- `Exporter`：生成 Excel、Markdown 和 JSON；
- `QuestionBankEngine`：解析 `.md` 题库/笔记、去重缓存、BM25 + Embedding 混合检索与安全直填；
- `AIClient`：调用 AI API 生成答案；
- `AutoFiller`：匹配题目并自动回填答案；
- `AppUI`：使用 Shadow DOM 构建操作面板。

**自动刷课模块**

- `StudyAutoPlayer`：接管视频播放、倍速、保活、自动下一节；
- 章节测验检测与 AI 作答（`_answerQuizIfPresent` 等）；
- 跨 iframe 上下文遍历（`_walkFrameContexts`）。

## 已知限制

- 超星不同课程和页面可能使用不同结构；
- 平台更新后，部分选择器或 Vue 字段可能需要重新适配；
- 长卷页面中会发生跳转的"显示答案"无法安全批量处理；
- 图片、公式和特殊题型可能无法完整导出；
- 随堂练习模式目前适配 Vue 2 页面中的 `questionList`、`content`、`options` 和 `rightAnswer`；
- AI 生成的答案可能不准确，请自行核实；
- 自动刷课仅在学习页接管视频，倍速受浏览器和平台限制；
- 脚本只能读取当前账号有权限查看的内容。

## 测试

安装脚本不需要 Node.js。开发验证使用 Node.js 20.19 或更高版本：

```sh
npm ci
npm run check
npm test
```

测试全部使用合成页面、合成 `.md` 样本和模拟响应，覆盖答案页选项字母、后台并发、暂停、错误停止、续采、逐题等待优化、AI 服务商模型列表与兼容参数，以及 `.md` 题库解析、去重、抗乱序直填、安全阀、Embedding 缓存与降级，不包含账号、登录参数或真实试卷文件（`samples/` 已加入 `.gitignore`）。

## 免责声明

本项目仅用于个人学习、课程复习、错题整理及已获授权内容的导出。

请遵守学校规定、课程要求、超星平台规则、考试纪律和适用法律法规。禁止将本项目用于考试作弊、未经授权的数据抓取、商业倒卖或其他违规用途。

页面结构可能随时变化，本项目不保证在所有课程和所有页面中永久可用。

## License

MIT License
