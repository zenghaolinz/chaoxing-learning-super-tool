const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'chaoxing-learning-super-tool.user.js'), 'utf8');

// Synthetic fixtures only: keeps repository tests portable with no external exam files.
const SYNTHETIC_SUMMARY_MD = `# 示例课程题库汇总

## 说明

- 本段属于说明信息，不应被解析为试题。

## 一、单选题（共 3 题）

### 1. 将外源DNA导入动物细胞时，通过人工脂质双分子层包裹以防核酸酶降解的方法是：（）
- A. 原生质体转化法
- B. 脂质体导入法
- C. 磷酸钙转染法
- D. 电穿孔法

- **答案**：**B**（B. 脂质体导入法） \`【官方已核】\`
- **解析**：脂质体可形成磷脂双分子层囊泡，包裹 DNA 并通过膜融合或内吞进入动物细胞。
- **来源**：示例卷A 第1题

### 2. 下列哪一项属于质粒克隆载体和表达载体共有的基本元件？（）
- A. 启动子
- B. 终止子
- C. Ori
- D. 蛋白纯化标签

- **答案**：**C**（C. Ori） \`【官方已核】\`
- **解析**：复制起点（Ori）是质粒自主复制所必需的共有元件。

### 3. 【多选题】在酵母双杂交系统中，猎物蛋白融合于 GAL4 的哪一结构域？（）
- A. AD
- B. BD
- C. X
- D. Y

- **答案**：**A**（A. AD）

## 二、填空题（共 2 题）

### 1. 能催化DNA5′-P转化为5′-OH的酶是____；催化DNA5′-OH转化为5′-P的酶是____。

- **答案**：**(1) 碱性磷酸酶；(2) T4多核苷酸激酶** \`【官方已核】\`
- **解析**：前者去磷酸化防自连，后者补加 5'-磷酸基团。

### 2. 质粒是独立于____以外的能自主复制的共价闭合环状双链____分子。

- **答案**：**(1) 染色体（或 拟核）；(2) DNA**

## 三、判断题（共 3 题）

### 1. 将噬菌体DNA直接导入大肠杆菌感受态细胞的过程叫做转染。( )

- **答案**：**对** \`【官方已核】\`
- **解析**：裸露噬菌体 DNA 直接导入称为转染，经完整噬菌体颗粒感染称为转导。

### 2. 测得质粒DNA的A260/A280 >1.8，提示样品中可能存在RNA污染。( )

- **答案**：**对**

### 3. 酿酒酵母比大肠杆菌更适合表达需要糖基化修饰的真核基因。( )

- **答案**：**对**（原标注“待核对”，已确认）
`;

const SYNTHETIC_EXPORT_MD = `# 示例导出试卷

## 1. 1. (单选题, 2.0 分) 【单选题】将外源DNA导入动物细胞时，通过人工脂质双分子层包裹以防核酸酶降解的方法是：（）
- 题型：单选题

- A. 脂质体导入法
- B. 原生质体转化法
- C. 电穿孔法
- D. 磷酸钙转染法

**正确答案：A**

## 2. 2. (单选题, 2.0 分)

【单选题】下列哪一项属于质粒克隆载体和表达载体共有的基本元件？（） 
- 题型：单选题

- A.

启动子
- B.

Ori
- C.

终止子
- D.

蛋白纯化标签

**正确答案：B**

## 3. 3. (单选题, 2.0 分) 【单选题】将外源DNA导入动物细胞时，通过人工脂质双分子层包裹以防核酸酶降解的方法是：（）
- 题型：单选题

- A. 脂质体导入法
- B. 原生质体转化法
- C. 电穿孔法
- D. 磷酸钙转染法

**正确答案：A**

## 4. 4. (填空题, 2.0 分)

能催化DNA5'-P转化为5'-OH的酶是 ；催化DNA5'-OH转化为5'-P的酶是 。
- 题型：填空题

**正确答案：(1) 碱性磷酸酶

 (2) T4多核苷酸激酶**

## 5. 5. (单选题, 2.0 分) 暂无答案的示例题？
- 题型：单选题

- A. 选项1
- B. 选项2

**正确答案：未获取**
`;

function createHarness({ gmHandler, withGmStorage = true } = {}) {
    const lsMap = new Map();
    const gmMap = new Map();
    const localStorage = {
        getItem: k => (lsMap.has(k) ? lsMap.get(k) : null),
        setItem: (k, v) => lsMap.set(k, String(v)),
        removeItem: k => lsMap.delete(k),
    };
    const sandbox = {
        URL,
        localStorage,
        console,
        Buffer,
        btoa: globalThis.btoa,
        atob: globalThis.atob,
        Float32Array,
        Uint8Array,
        Uint16Array,
        GM_xmlhttpRequest: gmHandler,
    };
    if (withGmStorage) {
        sandbox.GM_getValue = (k, fb = '') => (gmMap.has(k) ? gmMap.get(k) : fb);
        sandbox.GM_setValue = (k, v) => gmMap.set(k, v);
        sandbox.GM_deleteValue = k => gmMap.delete(k);
    }
    const context = vm.createContext(sandbox);

    const appBlock = source.slice(source.indexOf('    const APP = Object.freeze('), source.indexOf('    const DEFAULT_SETTINGS ='));
    const defaultBlock = source.slice(source.indexOf('    const DEFAULT_SETTINGS ='), source.indexOf('    const AI_PROVIDER_PRESETS ='));
    const presetBlock = source.slice(source.indexOf('    const AI_PROVIDER_PRESETS = Object.freeze('), source.indexOf('    const sleep ='));
    const helperBlock = source.slice(source.indexOf('    const sleep ='), source.indexOf('    function isVisible('));
    const settingsBlock = source.slice(source.indexOf('    class SettingsStore {'), source.indexOf('    let _vuePracticeCache ='));
    const ragBlock = source.slice(source.indexOf('    class QuestionBankEngine {'), source.indexOf('    class AIClient {'));
    const clientBlock = source.slice(source.indexOf('    class AIClient {'), source.indexOf('    class AutoFiller {'));

    vm.runInContext(
        appBlock +
        defaultBlock +
        presetBlock +
        helperBlock +
        settingsBlock +
        ragBlock +
        clientBlock +
        '\nglobalThis.exported = { APP, DEFAULT_SETTINGS, SettingsStore, QuestionBankEngine, AIClient };',
        context
    );
    return { ...context.exported, lsMap, gmMap };
}

test('parses curated summary markdown and skips non-question 说明 section', () => {
    const { QuestionBankEngine } = createHarness();
    const items = QuestionBankEngine.parseMarkdown(SYNTHETIC_SUMMARY_MD, 'summary.md');
    const byType = items.reduce((acc, item) => {
        acc[item.type] = (acc[item.type] || 0) + 1;
        return acc;
    }, {});
    assert.equal(items.length, 8);
    assert.equal(byType['单选题'], 3);
    assert.equal(byType['填空题'], 2);
    assert.equal(byType['判断题'], 3);
    assert.equal(items[0].verified, true);
    assert.deepEqual(Array.from(items[0].answerLetters), ['B']);
    assert.deepEqual(Array.from(items[0].answerTexts), ['脂质体导入法']);
    assert.ok(items[0].analysis.includes('磷脂双分子层'));
    // Multi-alias blank is flagged ambiguous; trailing T/F note is stripped
    const blank2 = items.find(i => i.question.includes('共价闭合环状'));
    assert.equal(blank2.blankAmbiguous, true);
    const tf3 = items.find(i => i.question.includes('酿酒酵母'));
    assert.equal(tf3.answerNormalized, '对');
});

test('parses script-exported markdown with multiline stems, options, multiline blanks, and missing answers', () => {
    const { QuestionBankEngine } = createHarness();
    const items = QuestionBankEngine.parseMarkdown(SYNTHETIC_EXPORT_MD, 'export.md');
    assert.equal(items.length, 5);
    assert.equal(items[1].options.length, 4);
    assert.equal(items[1].options[1].text, 'Ori');
    assert.deepEqual(Array.from(items[3].blankAnswers), ['碱性磷酸酶', 'T4多核苷酸激酶']);
    assert.equal(items[4].answerNormalized, '');
});

test('deduplication merges intra-file and cross-file duplicates and prefers verified entries with analysis', async () => {
    const { QuestionBankEngine } = createHarness();
    const bank = new QuestionBankEngine();
    const r1 = await bank.importFiles([{ name: 'export.md', text: SYNTHETIC_EXPORT_MD }]);
    assert.equal(r1.parsedTotal, 5);
    assert.equal(r1.added, 4);
    assert.equal(r1.skippedDup, 1);

    const r2 = await bank.importFiles([{ name: 'summary.md', text: SYNTHETIC_SUMMARY_MD }]);
    assert.equal(r2.updated, 3);
    assert.equal(bank.items.length, 9);
    const liposome = bank.items.find(i => i.answerTexts?.includes('脂质体导入法'));
    assert.equal(liposome.verified, true);
    assert.ok(liposome.analysis.length > 10);
});

test('direct fill aligns shuffled choice options by text and skips ambiguous blanks', async () => {
    const { QuestionBankEngine } = createHarness();
    const bank = new QuestionBankEngine();
    await bank.importFiles([{ name: 'summary.md', text: SYNTHETIC_SUMMARY_MD }]);

    // Summary answer is B (脂质体导入法), shuffled page puts it at A
    const rChoice = await bank.search(
        {
            type: '单选题',
            question: '将外源DNA导入动物细胞时，通过人工脂质双分子层包裹以防核酸酶降解的方法是：（）',
            options: ['A. 脂质体导入法', 'B. 电穿孔法', 'C. 原生质体转化法', 'D. 磷酸钙转染法'],
        },
        { ragMode: 'lexical', ragDirectFill: true }
    );
    assert.equal(rChoice.modeUsed, 'direct');
    assert.equal(rChoice.directResult.answer, 'A');
    assert.equal(rChoice.directResult.selectedOptions[0].content, '脂质体导入法');

    // Prime symbol U+2032 vs ASCII apostrophe matches exactly on blank question
    const rBlank = await bank.search(
        { type: '填空题', question: "能催化DNA5'-P转化为5'-OH的酶是 ；催化DNA5'-OH转化为5'-P的酶是 。" },
        { ragMode: 'lexical', ragDirectFill: true }
    );
    assert.equal(rBlank.directResult.answer, '碱性磷酸酶 | T4多核苷酸激酶');

    // Ambiguous multi-alias blank does NOT direct-fill
    const rAmb = await bank.search(
        { type: '填空题', question: '质粒是独立于 以外的能自主复制的共价闭合环状双链 分子。' },
        { ragMode: 'lexical', ragDirectFill: true }
    );
    assert.equal(rAmb.directResult, null);
});

test('safety guardrails reject direct fill on 1-char, polarity, numeric, cross-type, and image-option traps', async () => {
    const { QuestionBankEngine } = createHarness();
    const bank = new QuestionBankEngine();
    await bank.importFiles([{ name: 'summary.md', text: SYNTHETIC_SUMMARY_MD }]);

    const traps = [
        { type: '判断题', question: '将噬菌体DNA直接导入大肠杆菌感受态细胞的过程叫做转导。( )', options: ['A. 对', 'B. 错'] },
        { type: '判断题', question: '酿酒酵母比大肠杆菌更不适合表达需要糖基化修饰的真核基因。( )', options: ['A. 对', 'B. 错'] },
        { type: '判断题', question: '测得质粒DNA的A260/A280 <1.8，提示样品中可能存在RNA污染。( )', options: ['A. 对', 'B. 错'] },
        { type: '判断题', question: '能催化DNA5\'-P转化为5\'-OH的酶是碱性磷酸酶。', options: ['A. 对', 'B. 错'] },
        { type: '单选题', question: '下列哪一项属于质粒克隆载体和表达载体共有的基本元件？（）', options: ['A. [图片]', 'B. Ori', 'C. 启动子', 'D. 终止子'] },
    ];
    for (const trap of traps) {
        const res = await bank.search(trap, { ragMode: 'lexical', ragDirectFill: true, ragTopK: 3 });
        assert.equal(res.directResult, null, `Trap should NOT direct-fill: ${trap.question}`);
        assert.ok(res.hits.length >= 1, `Trap should still retrieve related reference: ${trap.question}`);
    }
});

test('plain markdown notes are chunked for RAG and never direct-filled', async () => {
    const { QuestionBankEngine } = createHarness();
    const bank = new QuestionBankEngine();
    const noteMd = "# 课程笔记\n\n## PCR 三步\n变性通常在 94-95℃ 进行，使双链 DNA 解链。延伸由 Taq DNA 聚合酶在 72℃ 沿 5'→3' 方向催化。";
    const res = await bank.importFiles([{ name: 'notes.md', text: noteMd }]);
    assert.ok(res.added >= 1);
    assert.equal(bank.items[0].kind, 'note');
    const search = await bank.search({ question: 'PCR 延伸温度是多少？' }, { ragMode: 'lexical', ragDirectFill: true });
    assert.equal(search.directResult, null);
    assert.ok(bank.formatRagContext(search.hits, {}).includes('72℃'));
});

test('embedding pipeline uses Qwen Instruct on queries, caches by hash, retries without dimensions, and merges RRF', async () => {
    const calls = [];
    let failDimsOnce = true;
    const { QuestionBankEngine } = createHarness({
        gmHandler: opts => {
            const body = JSON.parse(opts.data);
            calls.push(body);
            if (failDimsOnce && body.dimensions) {
                failDimsOnce = false;
                opts.onload({ status: 400, responseText: JSON.stringify({ error: { message: 'unsupported parameter: dimensions' } }) });
                return;
            }
            const data = body.input.map((txt, idx) => {
                const isLipid = /脂质体|囊泡|liposome/.test(txt);
                const isPcr = /PCR|延伸|72/.test(txt);
                return { index: idx, embedding: [isLipid ? 1 : 0.05, isPcr ? 1 : 0.05, 0.1] };
            }).reverse();
            opts.onload({ status: 200, responseText: JSON.stringify({ data }) });
        },
    });

    const bank = new QuestionBankEngine();
    await bank.importFiles([{
        name: 'mini.md',
        text: '### 1. 脂质体导入法\n- A. 脂质体\n- B. 电穿孔\n- **答案**：**A**\n\n### 2. PCR 反应延伸\n- A. 72℃\n- B. 94℃\n- **答案**：**A**\n',
    }]);

    const settings = {
        ragMode: 'hybrid',
        ragEmbedEnabled: true,
        ragEmbedApiBase: 'http://127.0.0.1:18086/v1',
        ragEmbedModel: 'Qwen/Qwen3-Embedding-0.6B',
        ragEmbedDimensions: 512,
        ragDirectFill: false,
    };

    const idx1 = await bank.indexEmbeddings(settings);
    assert.equal(idx1.embedded, 2);
    assert.equal(idx1.cached, 0);
    assert.equal(calls[0].input[0].startsWith('Instruct:'), false);

    const before = calls.length;
    const idx2 = await bank.indexEmbeddings(settings);
    assert.equal(idx2.embedded, 0);
    assert.equal(idx2.cached, 2);
    assert.equal(calls.length, before);

    const search = await bank.search({ question: '什么方法利用 liposome 囊泡递送？' }, settings);
    assert.equal(search.modeUsed, 'hybrid');
    assert.ok(calls[calls.length - 1].input[0].startsWith('Instruct:'));
    assert.ok(search.hits[0].entry.question.includes('脂质体'));
    assert.ok(search.hits[0].vectorScore > 0.99);
});

test('AIClient supports offline direct-fill, prefix mode KV cache stability, graceful degradation, and GM key storage', async () => {
    const { SettingsStore, QuestionBankEngine, AIClient, lsMap, gmMap } = createHarness();
    const store = new SettingsStore();
    store.save({
        aiApiBase: 'https://api.deepseek.com',
        aiApiKey: '',
        ragEmbedApiKey: 'sk-embed-secret-xyz',
        ragEnabled: true,
        ragMode: 'lexical',
        ragDirectFill: true,
    });
    assert.equal(lsMap.get('CXAE_SETTINGS').includes('sk-embed-secret-xyz'), false);
    assert.equal(gmMap.get('CXAE_RAG_EMBED_API_KEY'), 'sk-embed-secret-xyz');
    assert.equal(store.load().ragEmbedApiKey, 'sk-embed-secret-xyz');

    const bank = new QuestionBankEngine();
    await bank.importFiles([{ name: 'summary.md', text: SYNTHETIC_SUMMARY_MD }]);

    const client = new AIClient(store, bank);
    const direct = await client.answerQuestion({
        type: '单选题',
        question: '下列哪一项属于质粒克隆载体和表达载体共有的基本元件？（）',
        options: ['A. 启动子', 'B. Ori', 'C. 终止子'],
    });
    assert.equal(direct.source, 'rag-direct');
    assert.equal(direct.answer, 'B');

    store.save({ ...store.load(), aiApiKey: 'sk-test', ragMode: 'prefix', ragDirectFill: false });
    const captured = [];
    client.chat = async messages => {
        captured.push(messages);
        return 'B';
    };
    await client.answerQuestion({ type: '单选题', question: '新题目1', options: ['A. X', 'B. Y'] });
    await client.answerQuestion({ type: '单选题', question: '新题目2', options: ['A. X', 'B. Y'] });
    assert.ok(captured[0][0].content.includes('脂质体导入法'));
    assert.equal(captured[0][0].content, captured[1][0].content);

    store.save({ ...store.load(), ragMode: 'hybrid', ragEmbedEnabled: true, ragEmbedApiBase: 'http://127.0.0.1:19999/v1' });
    bank.vectors.set(bank.items[0].id, {
        sig: QuestionBankEngine.embeddingSignature(store.load()),
        hash: 'x',
        vec: new Float32Array([1, 0, 0]),
    });
    bank.requestEmbeddings = async () => { throw new Error('本地 Embedding 服务未启动'); };
    const degraded = await client.answerQuestion({ type: '单选题', question: '脂质体相关变体题', options: ['A. X', 'B. 脂质体'] });
    assert.equal(degraded.ragInfo.modeUsed, 'lexical');
    assert.ok(degraded.ragInfo.degradedReason.includes('回退纯 BM25'));
});

test('blank answers wrapped in backticks bypass ambiguity guard for verbatim direct-fill while unwrapped alternatives stay guarded', async () => {
    const { QuestionBankEngine } = createHarness();
    const md = [
        '## 填空题',
        '### 1. 必须整串填写的质粒类型：____型和____型。',
        '**答案**：`严紧或严谨`；松弛 【官方已核】',
        '### 2. 单空且紧邻官方已核标记：____。',
        '**答案**：`严紧或严谨` 【官方已核】',
        '### 3. 含括号斜杠分号的整串原样填空：____、____、____。',
        '**答案**：(1) `超螺旋（或共价闭合环）`；(2) `A / B`；(3) `X；Y` `【官方已核】`',
        '### 4. 允许二选一的未加框填空：____型和____型。',
        '**答案**：严紧或严谨；松弛 【官方已核】',
        '### 5. 一空锁定原样、另一空仍为多别名：____和____。',
        '**答案**：`严紧或严谨`；松弛或高拷贝 【官方已核】',
    ].join('\n');

    const bank = new QuestionBankEngine();
    await bank.importFiles([{ name: 'verbatim.md', text: md }]);
    assert.equal(bank.items.length, 5);

    const [q1, q2, q3, q4, q5] = bank.items;
    assert.equal(q1.verified, true);
    assert.equal(q1.blankAmbiguous, false);
    assert.deepEqual(Array.from(q1.blankAnswers), ['严紧或严谨', '松弛']);
    assert.deepEqual(Array.from(q1.blankLiterals), [true, false]);

    assert.equal(q2.verified, true);
    assert.equal(q2.blankAmbiguous, false);
    assert.deepEqual(Array.from(q2.blankAnswers), ['严紧或严谨']);

    assert.equal(q3.verified, true);
    assert.equal(q3.blankAmbiguous, false);
    assert.deepEqual(Array.from(q3.blankAnswers), ['超螺旋（或共价闭合环）', 'A / B', 'X；Y']);

    assert.equal(q4.blankAmbiguous, true);
    assert.equal(q5.blankAmbiguous, true);
    assert.equal(q5.blankAnswers[0], '严紧或严谨');

    const r1 = await bank.search({ type: '填空题', question: '必须整串填写的质粒类型：____型和____型。' }, { ragMode: 'lexical', ragDirectFill: true });
    assert.equal(r1.directResult?.source, 'rag-direct');
    assert.equal(r1.directResult?.answer, '严紧或严谨 | 松弛');

    const r2 = await bank.search({ type: '填空题', question: '单空且紧邻官方已核标记：____。' }, { ragMode: 'lexical', ragDirectFill: true });
    assert.equal(r2.directResult?.answer, '严紧或严谨');

    const r4 = await bank.search({ type: '填空题', question: '允许二选一的未加框填空：____型和____型。' }, { ragMode: 'lexical', ragDirectFill: true });
    assert.equal(r4.directResult, null);

    const r5 = await bank.search({ type: '填空题', question: '一空锁定原样、另一空仍为多别名：____和____。' }, { ragMode: 'lexical', ragDirectFill: true });
    assert.equal(r5.directResult, null);
    const ctx5 = bank.formatRagContext(r5.hits, {});
    assert.ok(ctx5.includes('逐字原样写全'));
});
