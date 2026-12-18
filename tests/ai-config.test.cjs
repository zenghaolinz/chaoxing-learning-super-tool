const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'chaoxing-learning-super-tool.user.js'), 'utf8');

function createHarness({ gmHandler } = {}) {
    const storage = new Map();
    const localStorage = {
        getItem: key => (storage.has(key) ? storage.get(key) : null),
        setItem: (key, value) => storage.set(key, String(value)),
        removeItem: key => storage.delete(key),
    };
    const context = vm.createContext({
        URL,
        localStorage,
        console,
        GM_xmlhttpRequest: gmHandler,
    });

    const appBlock = source.slice(source.indexOf('    const APP = Object.freeze('), source.indexOf('    const DEFAULT_SETTINGS ='));
    const presetBlock = source.slice(
        source.indexOf('    const AI_PROVIDER_PRESETS = Object.freeze('),
        source.indexOf('    const sleep =')
    );
    const localHelperBlock = source.slice(
        source.indexOf('    function normalizeText('),
        source.indexOf('    function safeFileName(')
    );
    const clampBlock = source.slice(
        source.indexOf('    function clampNumber('),
        source.indexOf('    function normalizeText(')
    );
    const clientBlock = source.slice(
        source.indexOf('    class AIClient {'),
        source.indexOf('    class AutoFiller {')
    );
    const uiBlock = source.slice(
        source.indexOf('    class AppUI {'),
        source.indexOf('    class Collector {')
    );

    vm.runInContext(
        appBlock +
        clampBlock +
        localHelperBlock +
        presetBlock +
        clientBlock +
        uiBlock +
        '\nglobalThis.exported = { APP, AI_PROVIDER_PRESETS, getAiProviderPreset, normalizeModelOption, normalizeModelCacheKey, getCachedFetchedModels, saveCachedFetchedModels, isLocalApiEndpoint, AIClient, AppUI };',
        context
    );
    return context.exported;
}

test('version headers and module versions are aligned at 1.7.0', () => {
    assert.match(source, /\/\/ @version\s+1\.7\.0\b/);
    const exported = createHarness();
    assert.equal(exported.APP.version, '1.7.0');
    assert.match(source, /id: 'cx-study-autoplayer'[\s\S]*?version: '1\.7\.0'/);
});

test('local presets default to qwen4-35b-a3b-ud-q4_k_xl and all presets include valid model lists', () => {
    const { AI_PROVIDER_PRESETS, getAiProviderPreset, normalizeModelOption } = createHarness();
    const polystrata = getAiProviderPreset('polystrata-local');
    assert.equal(polystrata.model, 'qwen4-35b-a3b-ud-q4_k_xl');
    assert.equal(polystrata.models[0].id, 'qwen4-35b-a3b-ud-q4_k_xl');

    const magpiePoly = getAiProviderPreset('magpie-polystrata');
    assert.equal(magpiePoly.model, 'polystrata/qwen4-35b-a3b-ud-q4_k_xl');
    assert.equal(magpiePoly.models[0].id, 'polystrata/qwen4-35b-a3b-ud-q4_k_xl');

    for (const preset of AI_PROVIDER_PRESETS) {
        assert.equal(Array.isArray(preset.models), true, `${preset.id} should define models array`);
        if (preset.id !== 'custom') {
            assert.ok(preset.models.length >= 1, `${preset.id} should have at least one model`);
            const ids = preset.models.map(item => normalizeModelOption(item).id);
            assert.ok(ids.includes(preset.model), `${preset.id} default model should appear in its models list`);
        }
    }
});

test('local endpoint resolution allows empty API key and applies reasoning_effort & vision detection', () => {
    const { AIClient, isLocalApiEndpoint } = createHarness();
    assert.equal(isLocalApiEndpoint('http://127.0.0.1:18085/v1'), true);
    assert.equal(isLocalApiEndpoint('http://localhost:3425'), true);
    assert.equal(isLocalApiEndpoint('https://api.deepseek.com'), false);

    const localClient = new AIClient({
        load: () => ({
            aiApiBase: 'http://127.0.0.1:18085',
            aiApiKey: '',
            aiModel: 'qwen4-35b-a3b-ud-q4_k_xl',
            aiApiProtocol: 'openai',
            aiThinkingEnabled: false,
        }),
    });
    const prov = localClient.resolveProviderSettings();
    assert.equal(prov.url, 'http://127.0.0.1:18085/v1/chat/completions');
    assert.equal(prov.isLocal, true);
    assert.equal(localClient.isLikelyVisionModel(prov), true);

    const payload = { model: prov.model, messages: [], max_tokens: 2048 };
    localClient.applyThinkingControlToPayload(payload, prov);
    assert.equal(payload.reasoning_effort, 'none');

    const remoteNoKeyClient = new AIClient({
        load: () => ({
            aiApiBase: 'https://api.deepseek.com',
            aiApiKey: '',
            aiModel: 'deepseek-v4-flash',
            aiApiProtocol: 'openai',
        }),
    });
    assert.throws(() => remoteNoKeyClient.resolveProviderSettings(), /未配置 AI API Key/);
});

test('OpenAI reasoning models use max_completion_tokens without temperature; legacy model ids are gone', () => {
    const { AIClient, getAiProviderPreset, normalizeModelOption } = createHarness();
    const client = new AIClient({ load: () => ({}) });
    const provider = { model: 'gpt-6.1-terra', apiBase: 'https://api.openai.com/v1', url: 'https://api.openai.com/v1/chat/completions' };
    const payload = { model: 'gpt-6.1-terra', messages: [], temperature: 0.1, max_tokens: 2048 };
    assert.equal(client.applyOpenAiReasoningModelCompat(payload, provider), true);
    assert.equal(payload.max_tokens, undefined);
    assert.equal(payload.temperature, undefined);
    assert.equal(payload.max_completion_tokens, 2048);

    const other = { model: 'gpt-6.1-terra', messages: [], temperature: 0.1, max_tokens: 2048 };
    assert.equal(client.applyOpenAiReasoningModelCompat(other, { model: 'openai/gpt-6.1-terra', apiBase: 'https://openrouter.ai/api/v1' }), false);
    assert.equal(other.max_tokens, 2048);

    assert.equal(getAiProviderPreset('openai').model, 'gpt-6.1-terra');
    assert.equal(getAiProviderPreset('anthropic-claude').model, 'claude-sonnet-5-5');
    const allIds = ['openai', 'anthropic-claude', 'deepseek-official', 'openrouter']
        .flatMap(id => getAiProviderPreset(id).models.map(item => normalizeModelOption(item).id));
    for (const legacy of ['gpt-4.1-mini', 'gpt-4o', 'o3', 'claude-sonnet-4-5', 'deepseek-chat', 'deepseek-reasoner']) {
        assert.equal(allIds.includes(legacy), false, `${legacy} should no longer be offered`);
    }
});

test('fetchAvailableModels queries /models and AppUI keeps dropdown and manual model input synced', async () => {
    const requests = [];
    const { AIClient, AppUI, getCachedFetchedModels, normalizeModelCacheKey } = createHarness({
        gmHandler: opts => {
            requests.push(opts);
            opts.onload({
                status: 200,
                responseText: JSON.stringify({
                    data: [
                        { id: 'qwen4-35b-a3b-ora-3.5bpw', name: 'ORA', input_modalities: ['text', 'image'] },
                        { id: 'qwen4-35b-a3b-ud-q4_k_xl', name: 'UD-Q4_K_XL', input_modalities: ['text', 'image'] },
                        { id: 'local-custom-model', name: 'Custom GGUF', input_modalities: ['text'] },
                    ],
                }),
            });
        },
    });

    assert.equal(normalizeModelCacheKey('http://127.0.0.1:18085'), 'http://127.0.0.1:18085/v1');

    let settings = {
        aiProviderPreset: 'polystrata-local',
        aiApiBase: 'http://127.0.0.1:18085/v1',
        aiApiKey: '',
        aiModel: 'qwen4-35b-a3b-ud-q4_k_xl',
        aiApiProtocol: 'openai',
    };
    const store = {
        load: () => ({ ...settings }),
        save: next => { settings = { ...next }; },
    };

    const client = new AIClient(store);
    const fetched = await client.fetchAvailableModels();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, 'http://127.0.0.1:18085/v1/models');
    assert.equal(requests[0].anonymous, true);
    assert.equal(fetched.models.length, 3);
    assert.equal(getCachedFetchedModels('http://127.0.0.1:18085/v1').length, 3);

    const ui = new AppUI(null, store);
    ui.$ = () => null;
    const options = ui.getAvailableModelOptions();
    assert.equal(options[0].id, 'qwen4-35b-a3b-ud-q4_k_xl');
    assert.ok(options.some(o => o.id === 'local-custom-model'));

    ui.markPresetCustomForManualEdit('aiModel');
    assert.equal(settings.aiProviderPreset, 'polystrata-local');
    ui.markPresetCustomForManualEdit('aiApiBase');
    assert.equal(settings.aiProviderPreset, 'custom');
});
