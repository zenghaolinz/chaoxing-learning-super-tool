// ==UserScript==
// @name         学习通超级工具
// @namespace    https://github.com/zenghaolinz/chaoxing-learning-super-tool
// @version      1.7.0
// @description  学习通超级工具：题目采集/导出/AI答题/回填 + 视频自动播放、保活、自动下一节、章节测验 AI 作答，统一浮窗开关
// @author       zenghaolinz
// @license      MIT
// @homepageURL  https://github.com/zenghaolinz/chaoxing-learning-super-tool
// @supportURL   https://github.com/zenghaolinz/chaoxing-learning-super-tool/issues
// @match        *://*.chaoxing.com/*
// @match        *://mobilelearn.chaoxing.com/*
// @require      https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        unsafeWindow
// @connect      api.deepseek.com
// @connect      127.0.0.1
// @connect      localhost
// @connect      *
// ==/UserScript==

(() => {
    'use strict';

    // mooc2-ans 页面经常只是一个 iframe 外壳，真正的题目在 mobilelearn.chaoxing.com 的 frame 内。
    // 在外壳页挂载面板会导致只能扫到 iframe/底部确认框，无法采集题目；因此外壳页直接退出，交给 iframe 内匹配到的脚本实例运行。
    function isOuterChaoxingFrameShell() {
        if (window.top !== window) return false;
        if (!/mooc2-ans\.chaoxing\.com$/i.test(location.hostname)) return false;
        const hasQuestionInCurrentDocument = Boolean(document.querySelector(
            '.question-item, .questionLi, .mark_item, .question-name, .question-title, [data-question-id], [data-questionid]'
        ));
        if (hasQuestionInCurrentDocument) return false;
        return Boolean(document.querySelector(
            '#frame_content-hd, iframe[src*="mobilelearn.chaoxing.com"], iframe[src*="/page/quiz/"], iframe[src*="/page/active/"]'
        ));
    }

    if (isOuterChaoxingFrameShell()) return;

    const APP = Object.freeze({
        id: 'cx-answer-exporter',
        name: '学习通超级工具',
        version: '1.7.0',
        storageVersion: 1,
        sessionPrefix: 'CXAE_SESSION_',
        settingsKey: 'CXAE_SETTINGS',
        aiTaskPrefix: 'CXAE_AI_TASK_',
        visionCacheKey: 'CXAE_VISION_CAPABILITY_CACHE',
        modelCacheKey: 'CXAE_FETCHED_MODELS_CACHE',
        ragDbName: 'CXAE_RAG_BANK_DB',
        ragGmBankKey: 'CXAE_RAG_BANK_V1',
        ragGmVectorsKey: 'CXAE_RAG_VECTORS_V1',
        ragGmVectorsLimitBytes: 4 * 1024 * 1024,
        maxRevealAttempts: 3,
        maxJumpAttempts: 2,
        navigationDelay: 120,
        domSettleDelay: 90,
        answerGraceTimeout: 650,
        answerRevealTimeout: 2800,
        batchConcurrency: 2,
        batchRequestTimeout: 15000,
        questionNodeCacheTtl: 180,
        navigationCacheTtl: 220,
        questionWaitTimeout: 15000,
        aiNavigationTimeout: 12000,
    });

    const DEFAULT_SETTINGS = Object.freeze({
        autoRevealAnswer: true,
        includeTimestamp: true,
        aiProviderPreset: 'custom',
        aiApiProtocol: 'openai',
        aiApiBase: 'https://api.deepseek.com',
        aiApiKey: '',
        aiModel: 'deepseek-v4-flash',
        aiThinkingEnabled: false,
        imageQuestionMode: 'auto',
        imageMaxCount: 3,
        imageMaxBytes: 2097152,
        imageSendMode: 'auto',
        autoFillDelay: 500,
        collectionDelay: 120,
        ragEnabled: true,
        ragMode: 'hybrid',
        ragTopK: 4,
        ragDirectFill: true,
        ragDirectThreshold: 0.96,
        ragPrefixMaxChars: 24000,
        ragIncludeAnalysis: true,
        ragEmbedEnabled: false,
        ragEmbedPreset: 'local-qwen3',
        ragEmbedApiBase: 'http://127.0.0.1:18086/v1',
        ragEmbedApiKey: '',
        ragEmbedModel: 'Qwen/Qwen3-Embedding-0.6B',
        ragEmbedDimensions: 512,
        ragEmbedBatchSize: 16,
    });


    const AI_PROVIDER_PRESETS = Object.freeze([
        {
            id: 'custom',
            name: '自定义 / OpenAI 兼容',
            protocol: 'openai',
            apiBase: '',
            model: '',
            models: [],
            imageQuestionMode: 'auto',
            imageSendMode: 'auto',
            note: '手动填写 OpenAI-compatible 的 API 地址和模型名（本地地址如 127.0.0.1 / localhost 可留空 API Key），也可点“拉取列表”获取可用模型。',
        },
        {
            id: 'polystrata-local',
            name: '本地 AI · PolyStrata（127.0.0.1:18085）',
            protocol: 'openai',
            apiBase: 'http://127.0.0.1:18085/v1',
            model: 'qwen4-35b-a3b-ud-q4_k_xl',
            models: [
                { id: 'qwen4-35b-a3b-ud-q4_k_xl', label: 'qwen4-35b-a3b-ud-q4_k_xl（默认 · UD-Q4_K_XL 识图）' },
                { id: 'qwen4-35b-a3b-ud-q4_k_m', label: 'qwen4-35b-a3b-ud-q4_k_m（UD-Q4_K_M 识图）' },
                { id: 'qwen4-35b-a3b-ora-3.5bpw', label: 'qwen4-35b-a3b-ora-3.5bpw（ORA 3.5bpw 识图）' },
                { id: 'qwen4-35b-a3b-gsq-rco-iq3_s', label: 'qwen4-35b-a3b-gsq-rco-iq3_s（IQ3_S 识图）' },
                { id: 'qwen4-35b-a3b-gsq-rco-iq3_xxs', label: 'qwen4-35b-a3b-gsq-rco-iq3_xxs（IQ3_XXS 识图）' },
                { id: 'qwen4-35b-a3b-gsq-rco-iq3_xxs-abliterated', label: 'qwen4-35b-a3b-gsq-rco-iq3_xxs-abliterated（识图）' },
                { id: 'inkling-2-mini-gsq-rco-iq3_s', label: 'inkling-2-mini-gsq-rco-iq3_s（轻量识图）' },
            ],
            allowEmptyKey: true,
            defaultApiKey: '',
            imageQuestionMode: 'auto',
            imageSendMode: 'base64',
            note: '本地 PolyStrata 推理引擎（默认 127.0.0.1:18085，默认模型 qwen4-35b-a3b-ud-q4_k_xl，无需 API Key；支持视觉识别、reasoning_effort 思考控制与 /v1/models 拉取）。',
        },
        {
            id: 'magpie-polystrata',
            name: 'Magpie 本地网关 · PolyStrata（127.0.0.1:3425）',
            protocol: 'openai',
            apiBase: 'http://127.0.0.1:3425/v1',
            model: 'polystrata/qwen4-35b-a3b-ud-q4_k_xl',
            models: [
                { id: 'polystrata/qwen4-35b-a3b-ud-q4_k_xl', label: 'polystrata/qwen4-35b-a3b-ud-q4_k_xl（默认 · UD-Q4_K_XL）' },
                { id: 'polystrata/qwen4-35b-a3b-ud-q4_k_m', label: 'polystrata/qwen4-35b-a3b-ud-q4_k_m（UD-Q4_K_M）' },
                { id: 'polystrata/qwen4-35b-a3b-ora-3.5bpw', label: 'polystrata/qwen4-35b-a3b-ora-3.5bpw（ORA 3.5bpw）' },
                { id: 'polystrata/qwen4-35b-a3b-gsq-rco-iq3_s', label: 'polystrata/qwen4-35b-a3b-gsq-rco-iq3_s（IQ3_S）' },
                { id: 'polystrata/qwen4-35b-a3b-gsq-rco-iq3_xxs', label: 'polystrata/qwen4-35b-a3b-gsq-rco-iq3_xxs（IQ3_XXS）' },
                { id: 'polystrata/qwen4-35b-a3b-gsq-rco-iq3_xxs-abliterated', label: 'polystrata/qwen4-35b-a3b-gsq-rco-iq3_xxs-abliterated' },
                { id: 'polystrata/inkling-2-mini-gsq-rco-iq3_s', label: 'polystrata/inkling-2-mini-gsq-rco-iq3_s（轻量）' },
                { id: 'polystrata/qwen3.8-flash-next-gyro-gyro-s', label: 'polystrata/qwen3.8-flash-next-gyro-gyro-s' },
            ],
            allowEmptyKey: true,
            defaultApiKey: 'magpie',
            imageQuestionMode: 'auto',
            imageSendMode: 'base64',
            note: '通过 Magpie 网关（127.0.0.1:3425）调用本地 PolyStrata 模型（默认 polystrata/qwen4-35b-a3b-ud-q4_k_xl）；API Key 默认填 magpie。',
        },
        {
            id: 'magpie-workbuddy',
            name: 'Magpie 本地网关 · WorkBuddy（127.0.0.1:3425）',
            protocol: 'openai',
            apiBase: 'http://127.0.0.1:3425/v1',
            model: 'workbuddy/deepseek-v4.1-flash',
            models: [
                { id: 'workbuddy/deepseek-v4.1-flash', label: 'workbuddy/deepseek-v4.1-flash（默认）' },
                { id: 'workbuddy/deepseek-v4-pro', label: 'workbuddy/deepseek-v4-pro' },
                { id: 'workbuddy/glm-5v-turbo', label: 'workbuddy/glm-5v-turbo（识图）' },
                { id: 'workbuddy/glm-5.3-flash', label: 'workbuddy/glm-5.3-flash' },
                { id: 'workbuddy/glm-5.3', label: 'workbuddy/glm-5.3' },
                { id: 'workbuddy/glm-5.2', label: 'workbuddy/glm-5.2' },
                { id: 'workbuddy/hy4-preview-f', label: 'workbuddy/hy4-preview-f' },
                { id: 'workbuddy/hy3', label: 'workbuddy/hy3' },
                { id: 'workbuddy/minimax-m3', label: 'workbuddy/minimax-m3' },
                { id: 'workbuddy/kimi-k3-1', label: 'workbuddy/kimi-k3-1' },
            ],
            allowEmptyKey: true,
            defaultApiKey: 'magpie',
            imageQuestionMode: 'auto',
            imageSendMode: 'base64',
            note: '通过 Magpie 网关（127.0.0.1:3425）调用 WorkBuddy 等已路由模型（如 workbuddy/deepseek-v4.1-flash、workbuddy/glm-5v-turbo 识图等）。',
        },
        {
            id: 'agnes',
            name: 'Agnes AI · agnes-2.0-flash',
            protocol: 'openai',
            apiBase: 'https://apihub.agnes-ai.com/v1',
            model: 'agnes-2.0-flash',
            models: ['agnes-2.0-flash'],
            imageQuestionMode: 'auto',
            imageSendMode: 'base64',
            note: 'Agnes 是 OpenAI 兼容接口；超星图片 URL 常被服务端 403，预设优先用 Base64。',
        },
        {
            id: 'deepseek-official',
            name: 'DeepSeek 官方 · V4 Flash',
            protocol: 'openai',
            apiBase: 'https://api.deepseek.com',
            model: 'deepseek-v4-flash',
            models: [
                { id: 'deepseek-v4-flash', label: 'deepseek-v4-flash（推荐 · 支持思考开关）' },
                { id: 'deepseek-flash', label: 'deepseek-flash（V4.1 Flash 别名）' },
                { id: 'deepseek-v4-pro', label: 'deepseek-v4-pro（旗舰强推理）' },
            ],
            imageQuestionMode: 'ocr',
            imageSendMode: 'auto',
            note: 'DeepSeek 官方：deepseek-chat / deepseek-reasoner 已退役（旧配置会自动映射到 V4）；图片题默认 OCR，如账号已开通 Flash 视觉输入可改为“自动”。'
        },
        {
            id: 'aliyun-bailian-qwen-vl',
            name: '阿里百炼/千问 · Qwen4 Max（多模态）',
            protocol: 'openai',
            apiBase: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
            model: 'qwen4-max',
            models: [
                { id: 'qwen4-max', label: 'qwen4-max（旗舰 · 原生多模态识图）' },
                { id: 'qwen4-35b-a3b', label: 'qwen4-35b-a3b（开源 MoE · 识图）' },
                { id: 'qwen3.7-plus', label: 'qwen3.7-plus（均衡）' },
                { id: 'qwen3.8-flash', label: 'qwen3.8-flash（快速低价）' },
                { id: 'qwen3-vl-plus', label: 'qwen3-vl-plus（上一代识图，兼容）' },
            ],
            imageQuestionMode: 'auto',
            imageSendMode: 'base64',
            note: '也可改成业务空间专属域名：https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1。',
        },
        {
            id: 'aliyun-bailian-qwen-text',
            name: '阿里百炼/千问 · Qwen3.7 Plus（文字）',
            protocol: 'openai',
            apiBase: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
            model: 'qwen3.7-plus',
            models: [
                { id: 'qwen3.7-plus', label: 'qwen3.7-plus（推荐 · 均衡）' },
                { id: 'qwen3.8-flash', label: 'qwen3.8-flash（快速低价）' },
                { id: 'qwen4-max', label: 'qwen4-max（旗舰）' },
            ],
            imageQuestionMode: 'ocr',
            imageSendMode: 'auto',
            note: '文本模型不直接看图；图片题会走 OCR/降级。',
        },
        {
            id: 'volcengine-ark',
            name: '字节火山方舟 · 豆包视觉（填接入点 ID）',
            protocol: 'openai',
            apiBase: 'https://ark.cn-beijing.volces.com/api/v3',
            model: 'ep-替换为你的接入点ID',
            models: [
                { id: 'ep-替换为你的接入点ID', label: 'ep-替换为你的接入点ID（按接入点填写）' },
                { id: 'doubao-seed-2.1-pro', label: 'doubao-seed-2.1-pro（旗舰）' },
                { id: 'doubao-seed-2.1-turbo', label: 'doubao-seed-2.1-turbo（均衡）' },
                { id: 'doubao-seed-2-0-pro', label: 'doubao-seed-2-0-pro' },
                { id: 'doubao-seed-2-0-lite', label: 'doubao-seed-2-0-lite（轻量）' },
            ],
            imageQuestionMode: 'auto',
            imageSendMode: 'base64',
            note: '火山方舟常用“推理接入点 ID（ep-...）”作为 model；也可填控制台给出的模型/接入点名称。',
        },
        {
            id: 'tencent-hunyuan-vision',
            name: '腾讯混元 · Hy4 Flash（识图）',
            protocol: 'openai',
            apiBase: 'https://api.hunyuan.cloud.tencent.com/v1',
            model: 'hy4-flash',
            models: [
                { id: 'hy4-flash', label: 'hy4-flash（推荐 · 多模态识图）' },
                { id: 'hy3', label: 'hy3（文本/推理）' },
                { id: 'hunyuan-vision', label: 'hunyuan-vision（上一代识图，兼容）' },
            ],
            imageQuestionMode: 'auto',
            imageSendMode: 'base64',
            note: '混元 OpenAI 兼容接口支持 /v1/chat/completions；hy4-flash 支持图片理解，模型名以 TokenHub / 控制台为准。'
        },
        {
            id: 'zhipu-glm-vision',
            name: '智谱 GLM · 视觉模型',
            protocol: 'openai',
            apiBase: 'https://open.bigmodel.cn/api/paas/v4',
            model: 'glm-5v-turbo',
            models: [
                { id: 'glm-5v-turbo', label: 'glm-5v-turbo（推荐识图）' },
                { id: 'glm-5.3-flash', label: 'glm-5.3-flash（快速多模态）' },
                { id: 'glm-5.2', label: 'glm-5.2（旗舰文本/思考）' },
                { id: 'glm-5-turbo', label: 'glm-5-turbo（Agent 优化）' },
                { id: 'glm-4.5v', label: 'glm-4.5v（上一代识图，兼容）' },
            ],
            imageQuestionMode: 'auto',
            imageSendMode: 'base64',
            note: '智谱 GLM-5 系列；glm-5v-turbo / glm-5.3-flash 可识图，glm-5.2 为文本旗舰（图片题建议 OCR）。',
        },
        {
            id: 'kimi-cn',
            name: 'Kimi/Moonshot 中国区',
            protocol: 'openai',
            apiBase: 'https://api.moonshot.cn/v1',
            model: 'kimi-k3.1-pro',
            models: [
                { id: 'kimi-k3.1-pro', label: 'kimi-k3.1-pro（旗舰 · 识图）' },
                { id: 'kimi-k3.1-pro-highspeed', label: 'kimi-k3.1-pro-highspeed（高速版）' },
                { id: 'kimi-k3', label: 'kimi-k3（上一代旗舰）' },
            ],
            imageQuestionMode: 'auto',
            imageSendMode: 'base64',
            note: 'Kimi K3 系列原生支持图文输入；若账号未开通，可在下方手动填写控制台可用模型名。',
        },
        {
            id: 'kimi-global',
            name: 'Kimi/Moonshot Global',
            protocol: 'openai',
            apiBase: 'https://api.moonshot.ai/v1',
            model: 'kimi-k3.1-pro',
            models: [
                { id: 'kimi-k3.1-pro', label: 'kimi-k3.1-pro（旗舰 · 识图）' },
                { id: 'kimi-k3.1-pro-highspeed', label: 'kimi-k3.1-pro-highspeed（高速版）' },
                { id: 'kimi-k3', label: 'kimi-k3（上一代旗舰）' },
            ],
            imageQuestionMode: 'auto',
            imageSendMode: 'base64',
            note: '海外 Kimi Open Platform；K3 系列原生支持图文输入，模型名以控制台为准。',
        },
        {
            id: 'minimax',
            name: 'MiniMax · MiniMax-M4',
            protocol: 'openai',
            apiBase: 'https://api.minimax.io/v1',
            model: 'MiniMax-M4',
            models: [
                { id: 'MiniMax-M4', label: 'MiniMax-M4（旗舰 · 多模态）' },
                { id: 'MiniMax-M4-Highspeed', label: 'MiniMax-M4-Highspeed（高速版）' },
                { id: 'MiniMax-M3.1-Flash', label: 'MiniMax-M3.1-Flash（性价比）' },
                { id: 'MiniMax-M3', label: 'MiniMax-M3' },
            ],
            imageQuestionMode: 'auto',
            imageSendMode: 'base64',
            note: 'MiniMax OpenAI 格式接口；如使用旧版 minimaxi 域名，可手动改为控制台提示的地址。',
        },
        {
            id: 'openai',
            name: 'OpenAI · GPT-6.1 Terra',
            protocol: 'openai',
            apiBase: 'https://api.openai.com/v1',
            model: 'gpt-6.1-terra',
            models: [
                { id: 'gpt-6.1-terra', label: 'gpt-6.1-terra（推荐 · 视觉推理性价比）' },
                { id: 'gpt-6.2-sol', label: 'gpt-6.2-sol（均衡主力）' },
                { id: 'gpt-6.2-astra', label: 'gpt-6.2-astra（深度推理）' },
                { id: 'gpt-6.3-astra', label: 'gpt-6.3-astra（最新旗舰）' },
                { id: 'gpt-6-luna', label: 'gpt-6-luna（低价快速）' },
            ],
            imageQuestionMode: 'auto',
            imageSendMode: 'base64',
            note: 'OpenAI GPT-6 系列（gpt-5 / o3 已下线）；推理模型会自动改用 max_completion_tokens 并去掉 temperature。Base64 对登录态图片更稳。',
        },
        {
            id: 'anthropic-claude',
            name: 'Claude 官方 · Sonnet 5.5',
            protocol: 'anthropic',
            apiBase: 'https://api.anthropic.com/v1',
            model: 'claude-sonnet-5-5',
            models: [
                { id: 'claude-sonnet-5-5', label: 'claude-sonnet-5-5（推荐 · 识图）' },
                { id: 'claude-opus-5-5', label: 'claude-opus-5-5（旗舰）' },
                { id: 'claude-haiku-5-5', label: 'claude-haiku-5-5（快速低价）' },
                { id: 'claude-fable-5-2', label: 'claude-fable-5-2（深度推理）' },
            ],
            imageQuestionMode: 'auto',
            imageSendMode: 'base64',
            note: 'Claude 官方不是 /chat/completions；本脚本会用 Anthropic Messages 协议调用。也可点“拉取列表”读取账号可用模型。',
        },
        {
            id: 'openrouter',
            name: 'OpenRouter 聚合 · 自选模型',
            protocol: 'openai',
            apiBase: 'https://openrouter.ai/api/v1',
            model: 'openai/gpt-6.1-terra',
            models: [
                { id: 'openai/gpt-6.1-terra', label: 'openai/gpt-6.1-terra（识图）' },
                { id: 'openai/gpt-6.2-astra', label: 'openai/gpt-6.2-astra（深度推理）' },
                { id: 'openai/gpt-6-luna', label: 'openai/gpt-6-luna（低价）' },
                { id: 'anthropic/claude-opus-5.5', label: 'anthropic/claude-opus-5.5（识图）' },
                { id: 'anthropic/claude-fable-5.2', label: 'anthropic/claude-fable-5.2' },
                { id: 'google/gemini-4-argon', label: 'google/gemini-4-argon（识图）' },
                { id: 'moonshotai/kimi-k3.1-pro', label: 'moonshotai/kimi-k3.1-pro' },
                { id: 'minimax/minimax-m3', label: 'minimax/minimax-m3' },
                { id: 'z-ai/glm-5v-turbo', label: 'z-ai/glm-5v-turbo（识图）' },
            ],
            imageQuestionMode: 'auto',
            imageSendMode: 'base64',
            note: '聚合平台可接 GPT/Claude/Gemini/Kimi 等；模型名按 OpenRouter 控制台填写，也可点“拉取列表”。',
        },
    ]);

    function getAiProviderPreset(id) {
        return AI_PROVIDER_PRESETS.find(item => item.id === id) || AI_PROVIDER_PRESETS[0];
    }

    function normalizeModelOption(item) {
        if (!item) return null;
        if (typeof item === 'string') {
            const id = normalizeText(item);
            return id ? { id, label: id } : null;
        }
        const id = normalizeText(item.id || item.model || item.name || '');
        if (!id) return null;
        const label = normalizeText(item.label || item.display_name || item.name || id) || id;
        return { id, label };
    }

    function normalizeModelCacheKey(apiBase = '') {
        const raw = normalizeText(apiBase).replace(/\/+$/, '');
        if (!raw) return '';
        try {
            const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `http://${raw}`);
            let path = parsed.pathname.replace(/\/+$/, '').replace(/\/(?:chat\/completions|messages|models)$/i, '');
            if (!path && isLocalApiEndpoint(parsed.origin)) path = '/v1';
            return `${parsed.origin.toLowerCase()}${path}`;
        } catch {
            return raw.toLowerCase();
        }
    }

    function loadFetchedModelsMap() {
        try {
            if (typeof localStorage === 'undefined') return {};
            const parsed = JSON.parse(localStorage.getItem(APP.modelCacheKey) || '{}');
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch {
            return {};
        }
    }

    function getCachedFetchedModels(apiBase = '') {
        const cacheKey = normalizeModelCacheKey(apiBase);
        if (!cacheKey) return [];
        const entry = loadFetchedModelsMap()[cacheKey];
        if (!entry || !Array.isArray(entry.models)) return [];
        if (Date.now() - Number(entry.at || 0) > 7 * 24 * 60 * 60 * 1000) return [];
        return entry.models.map(normalizeModelOption).filter(Boolean);
    }

    function saveCachedFetchedModels(apiBase = '', models = []) {
        const cacheKey = normalizeModelCacheKey(apiBase);
        if (!cacheKey || typeof localStorage === 'undefined') return;
        const normalized = [];
        const seen = new Set();
        for (const item of Array.isArray(models) ? models : []) {
            const option = normalizeModelOption(item);
            if (!option || seen.has(option.id)) continue;
            seen.add(option.id);
            normalized.push(option);
            if (normalized.length >= 200) break;
        }
        try {
            const map = loadFetchedModelsMap();
            map[cacheKey] = { at: Date.now(), models: normalized };
            localStorage.setItem(APP.modelCacheKey, JSON.stringify(map));
        } catch (error) {
            console.debug('[CXAE] 缓存模型列表失败。', error);
        }
    }

    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

    function clampNumber(value, minimum, maximum, fallback) {
        const number = Number(value);
        if (!Number.isFinite(number)) return fallback;
        return Math.max(minimum, Math.min(maximum, number));
    }

    function normalizeText(value) {
        return String(value ?? '')
            .replace(/\u00a0/g, ' ')
            .replace(/[ \t]+/g, ' ')
            .replace(/\r/g, '')
            .trim();
    }

    function isLocalApiEndpoint(value = '') {
        const text = normalizeText(value);
        if (!text) return false;
        try {
            const rawHost = /^https?:\/\//i.test(text) ? new URL(text).hostname : text;
            const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '');
            return host === 'localhost'
                || host === '127.0.0.1'
                || host === '::1'
                || host === '0.0.0.0'
                || /^127\.\d+\.\d+\.\d+$/.test(host)
                || /^192\.168\.\d+\.\d+$/.test(host)
                || /^10\.\d+\.\d+\.\d+$/.test(host)
                || /^172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(host)
                || host.endsWith('.local');
        } catch {
            return false;
        }
    }

    function safeFileName(value) {
        return normalizeText(value || '超星题目')
            .replace(/[\\/:*?"<>|]/g, '_')
            .replace(/\s+/g, ' ')
            .slice(0, 80) || '超星题目';
    }

    function timestampText(date = new Date()) {
        const pad = value => String(value).padStart(2, '0');
        return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
    }

    function simpleHash(text) {
        let hash = 2166136261;
        for (let index = 0; index < text.length; index += 1) {
            hash ^= text.charCodeAt(index);
            hash = Math.imul(hash, 16777619);
        }
        return (hash >>> 0).toString(36);
    }

    function isVisible(element) {
        if (!element || !element.isConnected) return false;
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
    }

    function isDisabled(element) {
        if (!element) return true;
        const className = String(element.className || '');
        return Boolean(
            element.disabled ||
            element.getAttribute?.('aria-disabled') === 'true' ||
            /disabled|disable|forbid|ban|gray|grey/i.test(className)
        );
    }

    function isChoiceDisabled(element) {
        if (!element) return true;
        const className = String(element.className || '');
        return Boolean(
            element.disabled ||
            element.getAttribute?.('aria-disabled') === 'true' ||
            /(?:^|[\s_-])(?:disabled|is-disabled|forbid|forbidden)(?:$|[\s_-])/i.test(className)
        );
    }

    function downloadBlob(content, filename, mimeType) {
        const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = filename;
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
    }

    class SettingsStore {
        load() {
            try {
                const parsed = JSON.parse(localStorage.getItem(APP.settingsKey) || '{}');
                const settings = { ...DEFAULT_SETTINGS, ...parsed };
                // 兼容旧版 DeepSeek 配置。仅迁移官方 API，不影响第三方 OpenAI 兼容服务。
                if (/^https:\/\/api\.deepseek\.com\/v1\/?$/i.test(normalizeText(settings.aiApiBase))) {
                    settings.aiApiBase = 'https://api.deepseek.com';
                }
                if (/api\.deepseek\.com/i.test(normalizeText(settings.aiApiBase))) {
                    if (settings.aiModel === 'deepseek-chat') settings.aiModel = 'deepseek-v4-flash';
                    if (settings.aiModel === 'deepseek-reasoner') settings.aiModel = 'deepseek-v4-pro';
                }
                const apiBaseText = normalizeText(settings.aiApiBase);
                if (/dashscope\.aliyuncs\.com\/compatible-mode\/?$/i.test(apiBaseText)) {
                    settings.aiApiBase = `${apiBaseText.replace(/\/+$/, '')}/v1`;
                }
                if (/apihub\.agnes-ai\.com\/?$/i.test(apiBaseText)) {
                    settings.aiApiBase = `${apiBaseText.replace(/\/+$/, '')}/v1`;
                }
                settings.aiApiProtocol = normalizeText(settings.aiApiProtocol || 'openai').toLowerCase() === 'anthropic' ? 'anthropic' : 'openai';
                // 从 GM 安全存储读取 API Key（如果可用）
                if (typeof GM_getValue === 'function') {
                    const secureKey = GM_getValue('CXAE_AI_API_KEY', '');
                    if (secureKey) settings.aiApiKey = secureKey;
                    const secureEmbedKey = GM_getValue('CXAE_RAG_EMBED_API_KEY', '');
                    if (secureEmbedKey) settings.ragEmbedApiKey = secureEmbedKey;
                }
                return settings;
            } catch (error) {
                console.warn('[CXAE] 读取设置失败，使用默认值。', error);
                return { ...DEFAULT_SETTINGS };
            }
        }

        save(settings) {
            // API Key 优先存入用户脚本管理器，避免明文写入页面 localStorage。
            const safeCopy = { ...settings };
            delete safeCopy.aiApiKey;
            delete safeCopy.ragEmbedApiKey;

            if (typeof GM_setValue === 'function') {
                if (settings.aiApiKey) {
                    GM_setValue('CXAE_AI_API_KEY', settings.aiApiKey);
                } else if (typeof GM_deleteValue === 'function') {
                    GM_deleteValue('CXAE_AI_API_KEY');
                } else {
                    GM_setValue('CXAE_AI_API_KEY', '');
                }
                if (settings.ragEmbedApiKey) {
                    GM_setValue('CXAE_RAG_EMBED_API_KEY', settings.ragEmbedApiKey);
                } else if (typeof GM_deleteValue === 'function') {
                    GM_deleteValue('CXAE_RAG_EMBED_API_KEY');
                } else {
                    GM_setValue('CXAE_RAG_EMBED_API_KEY', '');
                }
                localStorage.setItem(APP.settingsKey, JSON.stringify(safeCopy));
                return;
            }

            localStorage.setItem(APP.settingsKey, JSON.stringify(settings));
        }
    }

    let _vuePracticeCache = null;
    let _vuePracticeCacheTime = 0;
    const VUE_CACHE_TTL = 2000; // Vue 上下文缓存 2 秒

    class ChaoxingAdapter {
        constructor() {
            this._domRevision = 0;
            this._domObserver = null;
            this._questionNodeCache = null;
            this._navigationCandidateCache = null;
        }

        ensureDomObserver() {
            if (this._domObserver || typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
            const root = document.documentElement;
            if (!root) return;
            this._domObserver = new MutationObserver(records => {
                const meaningful = records.some(record => {
                    const target = record.target?.nodeType === 1 ? record.target : record.target?.parentElement;
                    return !target?.closest?.(`#${APP.id}-host`);
                });
                if (!meaningful) return;
                this._domRevision += 1;
                this._questionNodeCache = null;
                this._navigationCandidateCache = null;
                _vuePracticeCacheTime = 0;
            });
            this._domObserver.observe(root, {
                childList: true,
                subtree: true,
                characterData: true,
                attributes: true,
                attributeFilter: ['class', 'style', 'hidden', 'aria-current', 'aria-selected', 'aria-checked', 'value'],
            });
        }

        waitForDomCondition(check, { timeout = 5000, interval = 100 } = {}) {
            this.ensureDomObserver();
            return new Promise(resolve => {
                const startedAt = Date.now();
                let settled = false;
                let timer = null;
                let observer = null;

                const finish = value => {
                    if (settled) return;
                    settled = true;
                    if (timer) clearTimeout(timer);
                    observer?.disconnect();
                    resolve(value || null);
                };

                const evaluate = () => {
                    if (settled) return;
                    try {
                        const value = check();
                        if (value) {
                            finish(value);
                            return;
                        }
                    } catch (error) {
                        console.debug('[CXAE] DOM 条件检查失败，继续等待。', error);
                    }
                    if (Date.now() - startedAt >= timeout) {
                        finish(null);
                        return;
                    }
                    timer = setTimeout(evaluate, interval);
                };

                if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.documentElement) {
                    observer = new MutationObserver(() => {
                        clearTimeout(timer);
                        timer = setTimeout(evaluate, 0);
                    });
                    observer.observe(document.documentElement, {
                        childList: true,
                        subtree: true,
                        characterData: true,
                        attributes: true,
                        attributeFilter: ['class', 'style', 'hidden', 'aria-current', 'aria-selected', 'aria-checked', 'value'],
                    });
                }
                evaluate();
            });
        }

        async waitForAnswer(questionNode, order = 0, timeout = APP.answerGraceTimeout) {
            return this.waitForDomCondition(() => {
                const node = this.getCurrentQuestionNode(order) || questionNode;
                const item = this.parseQuestion(node, order || 0);
                return item?.answer ? { node, item } : null;
            }, { timeout, interval: 80 });
        }

        getScope() {
            const url = new URL(location.href);
            const stable = [];
            const preferredKeys = ['courseId', 'classId', 'tId', 'activeId', 'activePrimaryId', 'quizId'];
            const fallbackKeys = ['testId', 'examId', 'paperId', 'workId', 'relationId', 'id'];

            preferredKeys.forEach(key => {
                const value = url.searchParams.get(key);
                if (value) stable.push(`${key}=${value}`);
            });

            if (!stable.some(item => item.startsWith('tId='))) {
                for (const key of fallbackKeys) {
                    const value = url.searchParams.get(key);
                    if (value) {
                        stable.push(`${key}=${value}`);
                        break;
                    }
                }
            }

            const practice = this.getVuePracticeContext();
            const active = practice?.data?.active;
            const activityId = active?.id || active?.activeId || active?.fid || active?.relationId;
            if (activityId) stable.push(`activityId=${activityId}`);

            if (stable.length) {
                return `${url.origin}?${Array.from(new Set(stable)).sort().join('&')}`;
            }

            const title = normalizeText(
                document.querySelector('.mark_title, .testTit, .exam-title, h1')?.textContent || document.title
            );
            return `${url.origin}${url.pathname}|${title}`;
        }

        getVuePracticeContext() {
            // 同时兼容 Vue 2 的 __vue__ 与 Vue 3 的 __vueParentComponent__。
            const now = Date.now();
            if (_vuePracticeCache && now - _vuePracticeCacheTime < VUE_CACHE_TTL) {
                return _vuePracticeCache;
            }

            const seen = new Set();
            const listKeys = [
                'questionList', 'questions', 'topicList', 'subjectList',
                'paperQuestionList', 'examQuestionList', 'testQuestionList',
                'questionDtos', 'questionVOList', 'allQuestions'
            ];

            const inspectInstance = instance => {
                let current = instance;
                let depth = 0;

                while (current && depth < 40) {
                    if (seen.has(current)) break;
                    seen.add(current);

                    const sources = [];
                    try {
                        sources.push(
                            current.$data,
                            current.proxy?.$data,
                            current.setupState,
                            current.data,
                            current.ctx,
                            current.proxy
                        );
                    } catch { /* 某些 Vue Proxy 属性可能抛错 */ }

                    const usable = sources.filter(source => source && typeof source === 'object');
                    for (const source of usable) {
                        for (const key of listKeys) {
                            let list;
                            try { list = source[key]; } catch { list = null; }
                            if (!Array.isArray(list) || !list.length) continue;

                            let active = null;
                            for (const candidate of usable) {
                                try {
                                    if (candidate.active) {
                                        active = candidate.active;
                                        break;
                                    }
                                } catch { /* ignore */ }
                            }

                            return {
                                vm: current,
                                data: { questionList: list, active },
                                list,
                            };
                        }
                    }

                    current = current.$parent || current.parent || null;
                    depth += 1;
                }
                return null;
            };

            const inspectElement = element => {
                if (!element) return null;
                const instances = [
                    element.__vue__,
                    element.__vueParentComponent,
                    element.__vue_app__?._instance,
                ].filter(Boolean);
                for (const instance of instances) {
                    const result = inspectInstance(instance);
                    if (result) return result;
                }
                return null;
            };

            const quickCheck = document.querySelectorAll(
                '#main, #app, .practice, .quiz, [class*="question"], [class*="exam"], [class*="practice"]'
            );
            for (const element of quickCheck) {
                const result = inspectElement(element);
                if (result) {
                    _vuePracticeCache = result;
                    _vuePracticeCacheTime = now;
                    return result;
                }
            }

            // 快速检查未找到时再进行全页面扫描。
            for (const element of document.querySelectorAll('*')) {
                const result = inspectElement(element);
                if (result) {
                    _vuePracticeCache = result;
                    _vuePracticeCacheTime = now;
                    return result;
                }
            }

            _vuePracticeCache = null;
            _vuePracticeCacheTime = now;
            return null;
        }

        hasVuePracticeQuestions() {
            return Boolean(this.getVuePracticeContext()?.list?.length);
        }

        htmlToText(value) {
            const html = String(value ?? '');
            if (!html) return '';
            const template = document.createElement('template');
            template.innerHTML = html
                .replace(/<br\s*\/?>/gi, '\n')
                .replace(/<\/p\s*>/gi, '</p>\n')
                .replace(/<\/div\s*>/gi, '</div>\n');
            return normalizeText(template.content.textContent || '');
        }

        parseMaybeJson(value, fallback = []) {
            if (Array.isArray(value)) return value;
            if (value && typeof value === 'object') return value;
            if (typeof value !== 'string') return fallback;
            const trimmed = value.trim();
            if (!trimmed) return fallback;
            try {
                return JSON.parse(trimmed);
            } catch {
                return fallback;
            }
        }

        normalizeVueAnswer(value) {
            if (value == null) return '';
            if (typeof value === 'string') {
                const parsed = this.parseMaybeJson(value, null);
                if (parsed !== null) return this.normalizeVueAnswer(parsed);
                return this.htmlToText(value);
            }
            if (Array.isArray(value)) {
                return value
                    .map(item => this.normalizeVueAnswer(item))
                    .filter(Boolean)
                    .join('、');
            }
            if (typeof value === 'object') {
                const candidate = value.content ?? value.answer ?? value.value ?? value.name ?? value.label;
                if (candidate != null) return this.normalizeVueAnswer(candidate);
                return '';
            }
            return normalizeText(value);
        }

        getVueOptionObjects(question) {
            const fromOptions = this.parseMaybeJson(question?.options, []);
            if (Array.isArray(fromOptions) && fromOptions.length) return fromOptions;

            const fromAnswer = question?.answer;
            if (
                Array.isArray(fromAnswer) &&
                fromAnswer.length >= 2 &&
                fromAnswer.every(item => item && typeof item === 'object' && ('content' in item || 'name' in item))
            ) {
                return fromAnswer;
            }
            return [];
        }

        formatVueOptions(question) {
            const result = [];
            const seen = new Set();
            for (const option of this.getVueOptionObjects(question)) {
                const label = normalizeText(option?.name ?? option?.key ?? option?.label ?? option?.code ?? '');
                const content = this.htmlToText(option?.content ?? option?.value ?? option?.text ?? option?.title ?? '');
                if (!label && !content) continue;
                const value = label && content && label !== content
                    ? `${label}. ${content}`
                    : (content || label);
                if (seen.has(value)) continue;
                seen.add(value);
                result.push(value);
            }
            return result;
        }

        inferVueQuestionType(question, options, answer) {
            const rawType = question?.questionTypeName ?? question?.typeName ?? question?.questionType ?? question?.questiontype ?? question?.type;
            if (typeof rawType === 'string' && /[题題]/.test(rawType)) return this.normalizeQuestionType(rawType);

            const optionContents = this.getVueOptionObjects(question)
                .map(option => this.htmlToText(option?.content ?? option?.value ?? option?.text ?? ''))
                .filter(Boolean);
            const judgementSet = new Set(optionContents);
            if (
                optionContents.length === 2 &&
                (judgementSet.has('对') || judgementSet.has('正確') || judgementSet.has('正确')) &&
                (judgementSet.has('错') || judgementSet.has('錯'))
            ) {
                return '判断题';
            }

            if (!options.length) {
                const content = this.htmlToText(question?.content ?? question?.questionContent ?? '');
                return /_{2,}|第\s*\d+\s*空|填空/.test(content) ? '填空题' : '简答题';
            }

            const answerParts = String(answer || '').split(/[、,，;；\s]+/).filter(Boolean);
            return answerParts.length > 1 ? '多选题' : '单选题';
        }

        extractHtmlImages(...values) {
            const result = [];
            const seen = new Set();
            for (const value of values.flat(Infinity)) {
                if (value == null) continue;
                const html = typeof value === 'object'
                    ? String(value.content ?? value.value ?? value.text ?? '')
                    : String(value);
                if (!html || !/<img\b/i.test(html)) continue;
                const template = document.createElement('template');
                template.innerHTML = html;
                template.content.querySelectorAll('img').forEach(image => {
                    const source = image.getAttribute('src') || image.getAttribute('data-src') || image.getAttribute('data-original');
                    if (!source) return;
                    let absolute = source;
                    try { absolute = new URL(source, location.href).href; } catch {}
                    if (seen.has(absolute)) return;
                    seen.add(absolute);
                    result.push(absolute);
                });
            }
            return result;
        }

        parseVuePracticeQuestion(question, fallbackOrder = 0) {
            if (!question || typeof question !== 'object') return null;
            const contentHtml = question.content ?? question.questionContent ?? question.title ?? question.name ?? '';
            const title = this.htmlToText(contentHtml);
            if (!title) return null;

            const options = this.formatVueOptions(question);
            const answer = this.normalizeVueAnswer(
                question.rightAnswer ??
                question.correctAnswer ??
                question.standardAnswer ??
                question.rightOption ??
                question.rightOptions ??
                question.answerContent
            );
            const order = Number(
                question.order ??
                question.sort ??
                question.serialNo ??
                question.questionNo ??
                question.no ??
                fallbackOrder
            ) || fallbackOrder;
            const optionObjects = this.getVueOptionObjects(question);

            return {
                order,
                type: this.inferVueQuestionType(question, options, answer),
                question: title,
                options,
                answer: this.cleanAnswer(answer),
                images: this.extractHtmlImages(contentHtml, optionObjects),
                sourceUrl: location.href,
                source: 'vue-practice',
                sourceId: question.id ?? question.questionId ?? null,
            };
        }

        getVuePracticeItems() {
            const context = this.getVuePracticeContext();
            if (!context) return [];
            return context.list
                .map((question, index) => this.parseVuePracticeQuestion(question, index + 1))
                .filter(Boolean);
        }

        async waitForVuePractice(timeout = APP.questionWaitTimeout) {
            const startedAt = Date.now();
            while (Date.now() - startedAt < timeout) {
                const context = this.getVuePracticeContext();
                if (context?.list?.length) return context;
                await sleep(250);
            }
            return null;
        }

        getQuestionNodes() {
            this.ensureDomObserver();
            const now = Date.now();
            if (
                this._questionNodeCache &&
                this._questionNodeCache.revision === this._domRevision &&
                now - this._questionNodeCache.at <= APP.questionNodeCacheTtl
            ) {
                return this._questionNodeCache.nodes.slice();
            }

            const result = [];
            const seenNodes = new Set();
            const signatures = new Set();
            const answerSelector = [
                'input[type="radio"]',
                'input[type="checkbox"]',
                'input[type="text"]:not([readonly]):not([disabled])',
                'textarea:not([readonly]):not([disabled])',
                '[contenteditable="true"]',
                '[role="radio"]',
                '[role="checkbox"]',
            ].join(',');
            const explicitContainerSelector = [
                '.questionLi', '.mark_item',
                '.TiMu', '.newTiMu', '.singleQuesId',
                '.question-item', '.questionItem',
                '.subject-item', '.subjectItem',
                '.topic-item', '.topicItem',
                '.practice-question', '.practiceQuestion',
            ].join(',');
            const containerSelector = [
                explicitContainerSelector,
                '[data-question-id]', '[data-questionid]',
                '[data-question-index]', '[data-topic-id]',
            ].join(',');

            const candidates = Array.from(document.querySelectorAll(containerSelector));

            // 页面结构没有标准题目容器时，从可作答控件向上寻找最小的题目块。
            if (!candidates.length) {
                const controls = Array.from(document.querySelectorAll(answerSelector))
                    .filter(control => !control.closest?.(`#${APP.id}-host`));

                for (const control of controls) {
                    let container = control.closest(containerSelector);
                    if (!container) {
                        let current = control.parentElement;
                        let fallback = null;
                        for (let depth = 0; current && depth < 9; depth += 1, current = current.parentElement) {
                            if (current === document.body || current === document.documentElement) break;
                            const controlCount = current.querySelectorAll(answerSelector).length;
                            const text = normalizeText(current.innerText || current.textContent || '');
                            if (controlCount >= 1 && text.length >= 6 && text.length <= 12000) fallback = current;
                            const isOptionListOnly = current.matches?.('ul, ol, .stem_answer, .Zy_ulTop, .answerList, .answer-list, .option-list, .options');
                            if (
                                fallback &&
                                !isOptionListOnly &&
                                (this.findTitleNode(current) || this.extractQuestionNumber(text) || controlCount >= 2)
                            ) {
                                container = current;
                                break;
                            }
                        }
                        container ||= fallback;
                    }
                    if (container) candidates.push(container);
                }
            }

            // 优先保留明确的题目容器，避免内部嵌套的 [data-question-id] 抢占整道题容器。
            const uniqueCandidates = Array.from(new Set(candidates))
                .filter(node => node?.isConnected && !node.closest?.(`#${APP.id}-host`))
                .sort((left, right) => {
                    const leftExplicit = left.matches?.(explicitContainerSelector) ? 0 : 1;
                    const rightExplicit = right.matches?.(explicitContainerSelector) ? 0 : 1;
                    if (leftExplicit !== rightExplicit) return leftExplicit - rightExplicit;
                    const leftControls = left.querySelectorAll(answerSelector).length;
                    const rightControls = right.querySelectorAll(answerSelector).length;
                    if (leftControls !== rightControls) return leftControls - rightControls;
                    return normalizeText(left.textContent).length - normalizeText(right.textContent).length;
                });

            for (const node of uniqueCandidates) {
                if (seenNodes.has(node)) continue;
                if (result.some(existing => node.contains(existing))) continue;

                const titleNode = this.findTitleNode(node);
                const title = normalizeText(titleNode?.textContent || '');
                const text = title || normalizeText(node.innerText || node.textContent || '').slice(0, 500);
                if (!text) continue;

                const nodeIndex = result.length;
                const order = this.extractQuestionNumber(title) ||
                    this.extractQuestionNumber(node.innerText || node.textContent) ||
                    (nodeIndex + 1);
                const signature = `${order}|${text.slice(0, 120)}`;
                if (signatures.has(signature)) continue;

                signatures.add(signature);
                seenNodes.add(node);
                result.push(node);
            }

            const sorted = result.sort((left, right) => {
                if (left === right) return 0;
                const position = left.compareDocumentPosition(right);
                return position & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
            });
            this._questionNodeCache = {
                revision: this._domRevision,
                at: Date.now(),
                nodes: sorted.slice(),
            };
            return sorted;
        }

        hasQuestions() {
            if (this.hasVuePracticeQuestions() || this.getQuestionNodes().length > 0) return true;
            return Boolean(document.querySelector(
                'input[type="radio"], input[type="checkbox"], textarea, input[type="text"], [contenteditable="true"], .ql-editor, .ProseMirror, .w-e-text, [role="radio"], [role="checkbox"]'
            ));
        }

        findTitleNode(question) {
            return question?.querySelector(
                '.question-name, [class*="question-name"], .questionName, ' +
                '.mark_name, [class*="mark_name"], ' +
                '.question-title, .questionTitle, ' +
                '.subject-title, .subjectTitle, ' +
                '.topic-title, .topicTitle, ' +
                '.Zy_TItle .clearfix, .Zy_TItle, ' +
                '.stem, [class*="question-stem"], [class*="subject-title"], [class*="topic-title"]'
            ) || null;
        }

        findQuestionNodeForItem(item, nodes = this.getQuestionNodes(), used = new Set()) {
            if (!item || !nodes?.length) return null;
            const sourceId = item.sourceId == null ? '' : String(item.sourceId);

            if (sourceId) {
                const idAttributes = ['data-question-id', 'data-questionid', 'data-id', 'data-topic-id', 'questionid'];
                for (const node of nodes) {
                    if (used.has(node)) continue;
                    const matched = idAttributes.some(attribute => String(node.getAttribute?.(attribute) || '') === sourceId) ||
                        Array.from(node.querySelectorAll?.('[data-question-id], [data-questionid], [data-id], [data-topic-id], [questionid]') || [])
                            .some(element => idAttributes.some(attribute => String(element.getAttribute(attribute) || '') === sourceId));
                    if (matched) return node;
                }
            }

            const normalizeQuestionText = value => normalizeText(value || '')
                .replace(/^\d+\s*[.、．]\s*/, '')
                .replace(/^[\[【（(]\s*[^\]】）)]*(?:题|題)[^\]】）)]*[\]】）)]\s*/, '')
                .replace(/[\s ]+/g, '');
            const targetQuestion = normalizeQuestionText(item.question || '');
            const snippet = targetQuestion.slice(0, 36);
            let matchedByText = null;

            if (snippet) {
                for (const node of nodes) {
                    if (used.has(node)) continue;
                    const parsed = this.parseQuestion(node, 0);
                    const nodeQuestion = normalizeQuestionText(parsed?.question || node.innerText || node.textContent || '');
                    if (nodeQuestion.includes(snippet) || targetQuestion.includes(nodeQuestion.slice(0, 36))) {
                        matchedByText = node;
                        break;
                    }
                }
                if (matchedByText) return matchedByText;

                // 题干明确但当前页面没有匹配时，不再只按题号硬塞答案。
                // 这能避免“第5题其实是填空题，却拿到旧的单选 A”这种错位回填。
                if (targetQuestion.length >= 16) return null;
            }

            const targetOrder = Number(item.order) || 0;
            if (targetOrder > 0) {
                for (const node of nodes) {
                    if (used.has(node)) continue;
                    const nodeOrder = this.extractQuestionNumber(node.innerText || node.textContent || '');
                    if (nodeOrder === targetOrder) return node;
                }
            }

            return nodes.find(node => !used.has(node)) || null;
        }

        getAnswerTargets() {
            const nodes = this.getQuestionNodes();
            const vueItems = this.getVuePracticeItems();

            if (vueItems.length) {
                const used = new Set();
                return vueItems.map((item, index) => {
                    const node = this.findQuestionNodeForItem(item, nodes, used) || nodes[index] || null;
                    if (node) used.add(node);
                    return { node, item };
                }).filter(target => target.node && target.item);
            }

            return nodes.map((node, index) => ({
                node,
                item: this.parseQuestion(node, index + 1),
            })).filter(target => target.item);
        }

        isQuestionNodeVisible(node) {
            if (!node) return false;
            if (isVisible(node)) return true;
            const controls = node.querySelectorAll?.(
                'input, textarea, iframe, [contenteditable="true"], .ql-editor, .ProseMirror, .w-e-text, [role="radio"], [role="checkbox"], button, a'
            ) || [];
            return Array.from(controls).some(isVisible);
        }

        getVisibleQuestionNodes() {
            return this.getQuestionNodes().filter(node => this.isQuestionNodeVisible(node));
        }

        getCurrentQuestionNode(expectedOrder = 0) {
            const nodes = this.getQuestionNodes();
            if (!nodes.length) return null;
            const visible = nodes.filter(node => this.isQuestionNodeVisible(node));
            const candidates = visible.length ? visible : nodes;
            const targetOrder = Number(expectedOrder) || this.getActiveQuestionNumber();

            if (targetOrder > 0) {
                const matched = candidates.find(node => {
                    const parsed = this.parseQuestion(node, 0);
                    return Number(parsed?.order) === targetOrder;
                });
                if (matched) return matched;
            }
            return candidates[0] || null;
        }

        getVisibleAnswerTargets() {
            const targets = this.getAnswerTargets();
            const visible = targets.filter(target => this.isQuestionNodeVisible(target.node));
            if (visible.length) return visible;
            return targets.length === 1 ? targets : [];
        }

        getCurrentAnswerTarget() {
            const targets = this.getVisibleAnswerTargets();
            if (!targets.length) return null;
            const currentOrder = this.getCurrentOrder();
            const target = targets.find(candidate => Number(candidate.item?.order) === currentOrder) || targets[0];
            if (!target?.item) return null;
            return {
                node: target.node,
                item: {
                    ...target.item,
                    order: Number(target.item.order) || currentOrder || 0,
                },
            };
        }

        getQuestionSignature() {
            const target = this.getVisibleAnswerTargets()[0];
            const order = this.getCurrentOrder();
            if (!target?.item) return order ? `order:${order}` : '';
            const question = normalizeText(target.item.question || '').slice(0, 180);
            const options = (target.item.options || []).map(normalizeText).join('|').slice(0, 220);
            return `${order}|${question}|${options}`;
        }

        getLines(question) {
            return String(question?.innerText || question?.textContent || '')
                .split('\n')
                .map(normalizeText)
                .filter(Boolean);
        }

        extractQuestionNumber(value) {
            const text = String(value || '').replace(/\r/g, '');
            const patterns = [
                /(?:^|\n)\s*(\d{1,5})\s*[.、．]\s*(?:[（(][^）)\n]*[题題][^）)\n]*[）)]\s*)?/,
                /(?:^|\n)\s*第\s*(\d{1,5})\s*[题題](?:\s|$|[：:])/,
                /^\s*(\d{1,5})\s*[.、．]/,
            ];

            for (const pattern of patterns) {
                const match = text.match(pattern);
                const number = Number(match?.[1]);
                if (Number.isFinite(number) && number > 0) return number;
            }
            return 0;
        }

        normalizeQuestionType(value) {
            const text = normalizeText(value);
            const map = {
                '單選題': '单选题',
                '单选題': '单选题',
                '單选题': '单选题',
                '单项选择题': '单选题',
                '單項選擇題': '单选题',
                '多選題': '多选题',
                '多选題': '多选题',
                '多選题': '多选题',
                '多项选择题': '多选题',
                '多項選擇題': '多选题',
                '判斷題': '判断题',
                '判断題': '判断题',
                '判斷题': '判断题',
                '是非题': '判断题',
                '是非題': '判断题',
                '填空題': '填空题',
                '簡答題': '简答题',
                '简答題': '简答题',
                '論述題': '论述题',
                '论述題': '论述题',
            };
            return map[text] || text.replace(/題/g, '题');
        }

        inferQuestionType(title) {
            const text = String(title || '');
            const match =
                text.match(/[（(]\s*([^）),，;；\s]+?(?:题|題))(?:\s*[,，;；）)]|\s+\d)/) ||
                text.match(/[（(]\s*([^）)]+[题題])\s*[）)]/) ||
                text.match(/[\[【]\s*([^\]】,，;；\s]+?(?:题|題))(?:\s*[,，;；\]】]|\s+\d)/) ||
                text.match(/[\[【]\s*([^\]】]+(?:题|題))\s*[\]】]/);
            return match ? this.normalizeQuestionType(match[1]) : '未分类';
        }

        getLabeledSection(question, label, stopLabels = []) {
            const lines = this.getLines(question);
            const index = lines.findIndex(line => line.startsWith(label));
            if (index < 0) return '';

            const values = [];
            const sameLine = normalizeText(lines[index].slice(label.length).replace(/^[:：]\s*/, ''));
            if (sameLine) values.push(sameLine);

            for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
                if (stopLabels.some(stop => lines[cursor].startsWith(stop))) break;
                values.push(lines[cursor]);
            }
            return values.join('\n').trim();
        }

        cleanAnswer(value) {
            return String(value || '')
                .replace(/\u00a0/g, ' ')
                .replace(/^\s*(?:正确答案|正確答案|参考答案|參考答案|标准答案|標準答案)\s*[:：]?\s*/i, '')
                .replace(/\s*(?:答案解析|答案詳解|答案详解|题目解析|題目解析|难易度|難易度|知识点|知識點)\s*[:：]?.*$/s, '')
                .replace(/[ \t]+/g, ' ')
                .trim();
        }

        extractAnswer(question) {
            const selectors = [
                '.mark_answer .colorGreen',
                '.correctAnswer',
                '.rightAnswer',
                '.correct-answer',
                '.right-answer',
                '.answerRight',
                '.answer-right',
                '.correct_answer',
                '[class*="correct"][class*="answer"]',
                '[class*="right"][class*="answer"]',
            ];

            for (const selector of selectors) {
                for (const element of question.querySelectorAll(selector)) {
                    const value = this.cleanAnswer(element.textContent);
                    if (value && !/^(?:正确答案|正確答案|显示答案|顯示答案|显示正确答案|顯示正確答案)$/.test(value)) return value;
                }
            }

            const answerLabels = ['正确答案', '正確答案', '参考答案', '參考答案', '标准答案', '標準答案'];
            const stopLabels = ['答案解析', '答案詳解', '答案详解', '题目解析', '題目解析', '难易度', '難易度', '知识点', '知識點', '上一题', '上一題', '下一题', '下一題', '显示答案', '顯示答案', '顯示正確答案', '显示正确答案'];
            for (const answerLabel of answerLabels) {
                const labeled = this.cleanAnswer(this.getLabeledSection(question, answerLabel, stopLabels));
                if (labeled) return labeled;
            }

            const fullText = String(question.innerText || question.textContent || '').replace(/\r/g, '');
            const lineMatch = fullText.match(/(?:^|\n)\s*(?:正确答案|正確答案|参考答案|參考答案|标准答案|標準答案)\s*[:：]\s*([^\n]+)/);
            if (lineMatch) {
                const value = this.cleanAnswer(lineMatch[1]);
                if (value) return value;
            }

            const labelPattern = /^(?:正确答案|正確答案|参考答案|參考答案|标准答案|標準答案)\s*[:：]?$/;
            const labels = Array.from(question.querySelectorAll('span, div, p, i, b, strong'))
                .filter(element => labelPattern.test(normalizeText(element.textContent)));

            for (const label of labels) {
                let sibling = label.nextElementSibling;
                for (let index = 0; sibling && index < 4; index += 1, sibling = sibling.nextElementSibling) {
                    const value = this.cleanAnswer(sibling.textContent);
                    if (value) return value;
                }

                const parentMatch = String(label.parentElement?.innerText || '').match(/(?:正确答案|正確答案|参考答案|參考答案|标准答案|標準答案)\s*[:：]?\s*([^\n]+)/);
                const value = this.cleanAnswer(parentMatch?.[1]);
                if (value) return value;
            }

            return '';
        }

        extractOptions(question) {
            // 考试页显示答案后，正确选项的字母会被对勾替换，但 data 属性仍保留。
            // 逐个读取选项容器，避免分行兜底把缺少可见字母的正文并入前一选项。
            const choiceElements = Array.from(question.querySelectorAll(
                '.stem_answer .answerBg, .stem_answer [role="radio"], .stem_answer [role="checkbox"], .stem_answer [role="option"]'
            ));
            const structuredOptions = choiceElements.map(element => {
                const labelNode = element.querySelector('.num_option[data], .num_option_dx[data], .num_option, .num_option_dx');
                const contentNode = element.querySelector('.answer_p');
                const letter = this.normalizeOptionLetter(
                    labelNode?.getAttribute('data') || labelNode?.textContent || ''
                ).match(/^([A-H])/)?.[1] || '';
                if (!/^[A-H]$/.test(letter) || !contentNode) return null;
                const content = normalizeText(contentNode.innerText || contentNode.textContent);
                if (!content && contentNode.querySelector('img')) return `${letter}. [图片]`;
                return `${letter}. ${content}`.trim();
            });
            if (structuredOptions.length && structuredOptions.every(Boolean)) return structuredOptions;

            const selectors = [
                '.mark_letter li',
                '.answerList li',
                '.answer-list li',
                '.question-options li',
                '.option-list li',
                '.options li',
                '.option-item',
                '.optionItem',
                '.answer-option',
                '.answerItem',
            ];
            const options = [];
            const seen = new Set();

            selectors.forEach(selector => {
                question.querySelectorAll(selector).forEach(element => {
                    const value = normalizeText(element.innerText || element.textContent);
                    if (value && !seen.has(value)) {
                        seen.add(value);
                        options.push(value);
                    }
                });
            });

            if (!options.length) {
                this.getLines(question).forEach(line => {
                    if (/^[A-HＡ-Ｈ]\s*[.、．:：)）]\s*\S+/.test(line) && !seen.has(line)) {
                        seen.add(line);
                        options.push(line);
                    }
                });
            }

            // mobilelearn 题目页常把选项渲染成多行：A / 选项内容 / B / 选项内容，
            // 而不是 “A. 选项内容”。这里补一层分行识别。
            if (!options.length) {
                const lines = this.getLines(question);
                for (let index = 0; index < lines.length; index += 1) {
                    const letter = this.normalizeOptionLetter(lines[index]).match(/^([A-H])$/)?.[1];
                    if (!letter) continue;

                    const parts = [];
                    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
                        const nextLetter = this.normalizeOptionLetter(lines[cursor]).match(/^([A-H])$/)?.[1];
                        if (nextLetter) break;
                        if (/^第\s*\d+\s*空/.test(lines[cursor])) break;
                        if (/^(我的答案|正确答案|正確答案|参考答案|參考答案|标准答案|標準答案|答案解析|答案詳解|题目解析|題目解析)/.test(lines[cursor])) break;
                        if (/^(?:(?:显示|顯示)\s*(?:(?:正确|正確)\s*)?答案|[上下]一[题題页頁]|标记|標記|难易度|難易度|知识点|知識點)(?:\s|[:：]|$)/.test(lines[cursor])) break;
                        parts.push(lines[cursor]);
                    }

                    const value = `${letter}. ${parts.join(' ')}`.trim();
                    if (parts.length && !seen.has(value)) {
                        seen.add(value);
                        options.push(value);
                    }
                }
            }

            return options;
        }

        extractImages(question) {
            const result = [];
            const seen = new Set();
            question.querySelectorAll('img').forEach(image => {
                const source = image.currentSrc || image.src || image.getAttribute('src');
                if (!source || source.startsWith('data:') || seen.has(source)) return;
                seen.add(source);
                result.push(source);
            });
            return result;
        }

        inferQuestionTypeFromNode(question, title = '') {
            let type = this.inferQuestionType(title || this.findTitleNode(question)?.textContent || '');
            if (type === '未分类' && question) {
                const headerText = this.getLines(question).slice(0, 4).join(' ');
                type = this.inferQuestionType(headerText);
            }
            const blankInputs = question?.querySelectorAll?.('input.ofl-ipt, input[type="text"].ofl-ipt, input[type="text"][class*="blank"], input[type="text"][class*="fill"]') || [];
            if (blankInputs.length) return '填空题';

            // mobilelearn 的判断题通常没有 radio，只有两个 li 文本“对/错”或“對/錯”。
            const options = this.getOptionElements?.(question) || [];
            const optionTexts = options.map(option => this.getOptionContentText(option)).filter(Boolean);
            const judgementWords = optionTexts.filter(text => /^(对|對|正确|正確|√|是|T|True|Yes|错|錯|错误|錯誤|×|否|F|False|No)$/i.test(text));
            if (judgementWords.length >= 2) return '判断题';

            if (type === '未分类' && question) {
                if (question.querySelector?.('input[type="checkbox"], [role="checkbox"], .num_option_dx, .check_answer_dx')) {
                    return '多选题';
                }
                if (options.length >= 2 && question.querySelector?.('input[type="radio"], [role="radio"], .num_option, .stem_answer .answerBg')) {
                    return '单选题';
                }
            }
            return type;
        }

        parseQuestion(question, fallbackOrder = 0) {
            if (!question) return null;
            const titleNode = this.findTitleNode(question);
            let title = normalizeText(titleNode?.innerText || titleNode?.textContent);

            if (!title) {
                const lines = this.getLines(question);
                title = lines.find(line => !/^(我的答案|正確答案|正确答案|參考答案|参考答案|標準答案|标准答案|答案解析|答案詳解|题目解析|題目解析|難易度|难易度|知识点|知識點|顯示答案|显示答案)/.test(line)) || '';
            }
            if (!title) return null;

            const order = this.extractQuestionNumber(title) ||
                this.extractQuestionNumber(question.innerText || question.textContent) ||
                fallbackOrder;
            const options = this.extractOptions(question);

            return {
                order,
                type: this.inferQuestionTypeFromNode(question, title),
                question: title,
                options,
                answer: this.extractAnswer(question),
                images: this.extractImages(question),
                sourceUrl: location.href,
            };
        }

        supportsBatchCollection(href = location.href) {
            try {
                const url = new URL(href);
                return url.origin === location.origin &&
                    /(^|\.)chaoxing\.com$/i.test(url.hostname) &&
                    url.pathname === '/exam-ans/exam/test/reVersionTestStartNew' &&
                    ['courseId', 'classId', 'tId', 'id'].every(key => /^\d+$/.test(url.searchParams.get(key) || '')) &&
                    (!url.searchParams.has('start') || /^\d+$/.test(url.searchParams.get('start') || ''));
            } catch {
                return false;
            }
        }

        getBatchPageUrl(order, href = location.href) {
            if (!this.supportsBatchCollection(href)) throw new Error('当前页面不支持后台批量采集，请使用逐题采集');
            if (!Number.isInteger(order) || order < 1) throw new Error('批量采集题号无效');
            const url = new URL(href);
            // 考试入口可省略 start；tag=1 会恢复上次题目，覆盖显式分页，不能带入逐题读取链接。
            if (url.searchParams.get('tag') === '1') url.searchParams.delete('tag');
            url.searchParams.set('start', String(order - 1));
            url.searchParams.set('answeredView', '1');
            return url.href;
        }

        parseBatchPage(html, order, pageUrl) {
            // 只解析返回的 HTML，不挂载页面或执行其中的脚本、表单和自动提交逻辑。
            const page = new DOMParser().parseFromString(html, 'text/html');
            const question = Array.from(page.querySelectorAll('.questionLi')).find(node => {
                const title = this.findTitleNode(node)?.textContent || '';
                return (this.extractQuestionNumber(title) || this.extractQuestionNumber(node.textContent)) === order;
            });
            if (!question) throw new Error(`第 ${order} 题返回页面的题号不匹配，可能登录已失效或分页链接已过期`);
            const item = this.parseQuestion(question);
            if (!item || item.order !== order) throw new Error(`第 ${order} 题解析失败`);
            const answerNode = question.querySelector(
                '.eye_answer .status1 .yoursanswer, .rightAnswer, .correctAnswer, .right-answer, .correct-answer, .mark_answer .colorGreen'
            );
            // 后台采集只接受明确的答案字段，不能把空答案后的按钮或解析文字当成答案。
            item.answer = this.cleanAnswer(answerNode?.textContent || '');
            if (/^(?:暂无(?:正确)?答案|暫無(?:正確)?答案|未提供(?:正确|正確)?答案|无答案|無答案|答案未公布|答案未公佈|未公布|未公佈|待公布|待公佈)[。.!！]?$/.test(item.answer)) {
                item.answer = '';
            }
            if (!item.answer) item.missingAnswerReason = '后台页面未提供正确答案';
            item.sourceUrl = pageUrl;
            item.images = item.images.map(source => {
                try { return new URL(source, pageUrl).href; } catch { return source; }
            });
            return item;
        }

        detectMode() {
            if (this.hasVuePracticeQuestions()) return 'practice-vue';

            const nodes = this.getQuestionNodes();
            const visibleNodes = nodes.filter(node => this.isQuestionNodeVisible(node));
            const visibleQuestionKeys = new Set();
            visibleNodes.forEach((node, index) => {
                const item = this.parseQuestion(node, index + 1);
                if (!item) return;
                const key = Number(item.order) > 0
                    ? `order:${Number(item.order)}`
                    : `question:${normalizeText(item.question).slice(0, 120)}`;
                visibleQuestionKeys.add(key);
            });
            const visibleQuestionCount = visibleQuestionKeys.size || visibleNodes.length;
            const navigationNumbers = this.getQuestionNavigationNumbers();
            const total = this.detectTotal();
            const hasDirectionalNavigation = Boolean(
                this.findNavigation('下一题') || this.findNavigation('上一题')
            );

            // 逐题页面经常会把其他题目的隐藏 DOM、选项容器或答题卡一起放在页面中。
            // 旧逻辑只要检测到多个节点就误判为“长卷同页”，从而只扫描当前 DOM。
            // 现在只把“多个不同的可见题目”视为长卷；存在明确翻页控件时优先逐题模式。
            if (total > 1 && hasDirectionalNavigation) return 'paged';
            if ((total > 1 || navigationNumbers.length >= 2) && visibleQuestionCount <= 1 && navigationNumbers.length >= 2) {
                return 'paged';
            }
            if (visibleQuestionCount > 1) return 'long-page';
            if (nodes.length > 1 && !hasDirectionalNavigation && navigationNumbers.length < 2) return 'long-page';
            return 'paged';
        }

        detectTotal() {
            const text = String(document.body?.innerText || '');
            const values = [];
            const patterns = [
                /共\s*(\d+)\s*[题題]/g,
                /[题題]量\s*[:：]\s*(\d+)/g,
                /[总總][题題]数\s*[:：]\s*(\d+)/g,
                /[总總][题題]數\s*[:：]\s*(\d+)/g,
            ];

            for (const pattern of patterns) {
                for (const match of text.matchAll(pattern)) {
                    const value = Number(match[1]);
                    if (Number.isFinite(value) && value > 0) values.push(value);
                }
            }

            const navNumbers = this.getQuestionNavigationNumbers();
            if (navNumbers.length >= 3) values.push(Math.max(...navNumbers));

            const practiceCount = this.getVuePracticeContext()?.list?.length || 0;
            if (practiceCount) values.push(practiceCount);

            return values.length ? Math.max(...values) : 0;
        }

        getActiveQuestionNumber() {
            const candidates = Array.from(document.querySelectorAll(
                '[aria-current="true"], [aria-selected="true"], a.active, button.active, .current, .cur, .selected, .on'
            ));
            const scored = [];

            for (const element of candidates) {
                if (!isVisible(element)) continue;
                const text = normalizeText(element.textContent);
                if (!/^\d{1,5}$/.test(text)) continue;

                const container = element.parentElement?.parentElement || element.parentElement;
                const numericCount = container
                    ? Array.from(container.querySelectorAll('a, button, [onclick], [role="button"]'))
                        .filter(node => /^\d{1,5}$/.test(normalizeText(node.textContent))).length
                    : 0;
                if (numericCount < 5) continue;

                let score = numericCount;
                if (/active|current|cur|selected|on/i.test(String(element.className || ''))) score += 20;
                if (element.getAttribute('aria-current') === 'true' || element.getAttribute('aria-selected') === 'true') score += 30;
                scored.push({ value: Number(text), score });
            }

            scored.sort((left, right) => right.score - left.score);
            return scored[0]?.value || 0;
        }

        getCurrentOrder() {
            const active = this.getActiveQuestionNumber();
            const navigationNumbers = active > 0 ? this.getQuestionNavigationNumbers() : [];
            if (active > 0 && navigationNumbers.includes(active)) return active;

            const question = this.getCurrentQuestionNode(active);
            const parsed = question ? this.parseQuestion(question) : null;
            return Number(parsed?.order) || active || 0;
        }

        findTextAction(label, root = document) {
            const clickableSelector = 'a, button, input, [role="button"], [onclick]';
            const nodes = Array.from(root.querySelectorAll(`${clickableSelector}, span, div`));
            const seen = new Set();
            const candidates = [];

            for (const node of nodes) {
                if (node.closest?.(`#${APP.id}-host`)) continue;
                const text = node.tagName === 'INPUT'
                    ? normalizeText(node.value)
                    : normalizeText(node.innerText || node.textContent);
                if (!(text === label || (text.includes(label) && text.length <= label.length + 4))) continue;

                const clickable = node.matches(clickableSelector) ? node : node.closest(clickableSelector);
                if (!clickable || !root.contains(clickable) || seen.has(clickable) || !isVisible(clickable) || isDisabled(clickable)) continue;
                seen.add(clickable);

                let score = 0;
                if (text === label) score += 5;
                if (['A', 'BUTTON', 'INPUT'].includes(clickable.tagName)) score += 3;
                if (clickable.hasAttribute('onclick')) score += 2;
                if (clickable.closest('.questionLi, .mark_item')) score += 2;
                candidates.push({ element: clickable, score });
            }

            candidates.sort((left, right) => right.score - left.score);
            return candidates[0]?.element || null;
        }

        findShowAnswer(question = null) {
            const root = question || document;
            // 超星的繁体界面使用“顯示答案”，有些页面写作“顯示正確答案”。
            // 保留简体匹配；先按可点击按钮文字精确查找，避免误点题干中的文字。
            const labels = [
                '显示答案', '顯示答案',
                '显示正确答案', '显示正確答案',
                '顯示正确答案', '顯示正確答案',
            ];
            for (const label of labels) {
                const button = this.findTextAction(label, root);
                if (button) return button;
            }

            // 图标按钮的说明可能只写在 aria-label/title/value 中；允许中间有空格。
            const pattern = /^(?:显示|顯示)\s*(?:(?:正确|正確)\s*)?答案$/;
            const candidates = root.querySelectorAll(
                'a, button, input[type="button"], input[type="submit"], [role="button"], [onclick]'
            );
            for (const button of candidates) {
                if (button.closest?.(`#${APP.id}-host`) || !isVisible(button) || isDisabled(button)) continue;
                const hints = [
                    button.getAttribute?.('aria-label'),
                    button.getAttribute?.('title'),
                    button.getAttribute?.('data-title'),
                    button.tagName === 'INPUT' ? button.value : '',
                ];
                if (hints.some(hint => pattern.test(normalizeText(hint || '')))) return button;
            }
            return null;
        }

        findNavigation(label) {
            const aliases = {
                '下一题': ['下一题', '下一題', '下题', '下題', '后一题', '後一題', '下一页', '下一頁', '下一步', '下一个', '下一個'],
                '上一题': ['上一题', '上一題', '上题', '上題', '前一题', '前一題', '上一页', '上一頁', '上一个', '上一個'],
            };
            const labels = aliases[label] || [label];
            for (const candidate of labels) {
                const action = this.findTextAction(candidate);
                if (action) return action;
            }

            // 部分新版页面只在 aria-label/title 中标注翻页含义，按钮正文是图标。
            const attributePattern = label === '下一题'
                ? /下一[题題]|下[题題]|[后後]一[题題]|下一[页頁]|下一步|下一[个個]|next/i
                : label === '上一题'
                    ? /上一[题題]|上[题題]|前一[题題]|上一[页頁]|上一[个個]|previous|prev/i
                    : new RegExp(String(label), 'i');
            const candidates = Array.from(document.querySelectorAll(
                'a, button, input[type="button"], input[type="submit"], [role="button"], [onclick]'
            ));
            for (const element of candidates) {
                if (element.closest?.(`#${APP.id}-host`) || !isVisible(element) || isDisabled(element)) continue;
                const hint = [
                    element.getAttribute?.('aria-label'),
                    element.getAttribute?.('title'),
                    element.getAttribute?.('data-title'),
                    element.getAttribute?.('name'),
                    element.getAttribute?.('rel'),
                    element.id,
                    element.className,
                    element.getAttribute?.('onclick'),
                    element.tagName === 'INPUT' ? element.value : '',
                ].filter(Boolean).join(' ');
                if (attributePattern.test(normalizeText(hint))) return element;
            }
            return null;
        }

        findQuestionNavigationTarget(targetOrder, currentOrder = 0) {
            const target = Number(targetOrder) || 0;
            const current = Number(currentOrder) || this.getCurrentOrder();
            if (target > 0) {
                const direct = this.findNumberButton(target);
                if (direct) return { element: direct, targetOrder: target, method: 'number' };
            }

            if (target > current || !(current > 0)) {
                const next = this.findNavigation('下一题');
                if (next) return { element: next, targetOrder: target || current + 1, method: 'next' };
            }
            if (target > 0 && target < current) {
                const previous = this.findNavigation('上一题');
                if (previous) return { element: previous, targetOrder: target, method: 'previous' };
            }

            // 最后尝试答题卡中当前题之后最近的题号。
            const later = this.getQuestionNavigationNumbers().find(number => number > current);
            if (later) {
                const direct = this.findNumberButton(later);
                if (direct) return { element: direct, targetOrder: later, method: 'number-fallback' };
            }
            return null;
        }

        getQuestionNumberCandidates(number = null) {
            this.ensureDomObserver();
            const targetNumber = number == null ? null : Number(number);
            const now = Date.now();
            if (
                this._navigationCandidateCache &&
                this._navigationCandidateCache.revision === this._domRevision &&
                now - this._navigationCandidateCache.at <= APP.navigationCacheTtl
            ) {
                const cached = this._navigationCandidateCache.candidates;
                return (targetNumber == null ? cached : cached.filter(candidate => candidate.number === targetNumber)).slice();
            }
            const selector = [
                'a', 'button', 'input[type="button"]', 'input[type="submit"]',
                '[role="button"]', '[onclick]', 'li',
                '[data-question-index]', '[data-question-number]', '[data-index]', '[data-num]',
                '[class*="question-num"]', '[class*="questionNum"]',
                '[class*="topic-num"]', '[class*="topicNum"]',
                '[class*="answer-card"]', '[class*="answerCard"]',
                '[class*="subject-num"]', '[class*="subjectNum"]',
                '[class*="number"]', '[class*="Number"]'
            ].join(',');
            const result = [];
            const seen = new Set();

            for (const node of document.querySelectorAll(selector)) {
                if (node.closest?.(`#${APP.id}-host`) || !isVisible(node)) continue;
                const text = node.tagName === 'INPUT'
                    ? normalizeText(node.value)
                    : normalizeText(node.innerText || node.textContent);
                if (!/^\d{1,5}$/.test(text)) continue;

                let element = node;
                const standardClickable = node.matches?.('a, button, input, [role="button"], [onclick]')
                    ? node
                    : node.closest?.('a, button, input, [role="button"], [onclick]');
                if (standardClickable && normalizeText(
                    standardClickable.tagName === 'INPUT' ? standardClickable.value : standardClickable.innerText || standardClickable.textContent
                ) === text) {
                    element = standardClickable;
                }
                if (seen.has(element) || isDisabled(element)) continue;
                seen.add(element);

                const className = String(element.className || '');
                const onclick = String(element.getAttribute?.('onclick') || '');
                const style = getComputedStyle(element);
                const rect = element.getBoundingClientRect();
                let score = 0;
                if (element.matches?.('a, button, input, [role="button"], [onclick]')) score += 4;
                if (style.cursor === 'pointer') score += 2;
                if (/question|answer|topic|subject|num|number|index|card|catalog|nav/i.test(className)) score += 4;
                if (/getThe|question|exam|test|topic|subject|change/i.test(onclick)) score += 4;
                if (rect.width <= 140 && rect.height <= 100) score += 1;

                let ancestor = element.parentElement;
                for (let depth = 0; ancestor && depth < 5; depth += 1, ancestor = ancestor.parentElement) {
                    if (ancestor.closest?.(`#${APP.id}-host`)) break;
                    const lines = String(ancestor.innerText || ancestor.textContent || '')
                        .split('\n').map(normalizeText).filter(value => /^\d{1,5}$/.test(value));
                    const uniqueCount = new Set(lines).size;
                    const ancestorClass = String(ancestor.className || '');
                    if (uniqueCount >= 3) score += uniqueCount >= 8 ? 6 : 4;
                    if (/answer|question|topic|subject|card|catalog|nav|number|num/i.test(ancestorClass)) score += 2;
                    if (uniqueCount >= 3) break;
                }

                result.push({ element, number: Number(text), score });
            }

            const sorted = result.sort((left, right) => right.score - left.score);
            this._navigationCandidateCache = {
                revision: this._domRevision,
                at: Date.now(),
                candidates: sorted.slice(),
            };
            return (targetNumber == null ? sorted : sorted.filter(candidate => candidate.number === targetNumber)).slice();
        }

        getQuestionNavigationNumbers() {
            const candidates = this.getQuestionNumberCandidates()
                .filter(candidate => candidate.score >= 5)
                .map(candidate => candidate.number)
                .filter(value => Number.isFinite(value) && value > 0);
            return Array.from(new Set(candidates)).sort((left, right) => left - right);
        }

        findNumberButton(number) {
            const candidates = this.getQuestionNumberCandidates(number);
            return candidates.length && candidates[0].score >= 5 ? candidates[0].element : null;
        }

        isSafeInlineReveal(button) {
            if (!button) return false;
            const href = String(button.getAttribute('href') || '').trim();
            if (href && !/^(?:#|javascript:|javascript:void\(0\);?)$/i.test(href)) return false;
            const onclick = String(button.getAttribute('onclick') || '');
            return !/window\.location|location\s*[.=]|window\.open|document\.location|submit\s*\(|getTheNextQuestion/i.test(onclick);
        }

        async waitForQuestion(timeout = APP.questionWaitTimeout) {
            return this.waitForDomCondition(() => {
                const node = this.getCurrentQuestionNode();
                return node && normalizeText(node.textContent) ? node : null;
            }, { timeout, interval: 90 });
        }

        async waitForStableCurrentOrder(timeout = APP.questionWaitTimeout) {
            let last = 0;
            let stableSince = 0;
            const value = await this.waitForDomCondition(() => {
                const current = this.getCurrentOrder();
                if (!(current > 0)) return null;
                if (current !== last) {
                    last = current;
                    stableSince = Date.now();
                    return null;
                }
                return Date.now() - stableSince >= APP.domSettleDelay ? current : null;
            }, { timeout, interval: 45 });
            return Number(value) || last;
        }

        async waitForQuestionSwitch(previousSignature = '', targetOrder = 0, timeout = APP.aiNavigationTimeout) {
            let readySince = 0;
            let readyKey = '';
            const result = await this.waitForDomCondition(() => {
                const currentOrder = this.getCurrentOrder();
                const signature = this.getQuestionSignature();
                const orderMatched = Number(targetOrder) > 0 && currentOrder === Number(targetOrder);
                const contentChanged = Boolean(signature && previousSignature && signature !== previousSignature);
                const ready = orderMatched || contentChanged || (!previousSignature && Boolean(signature));
                if (!ready) {
                    readySince = 0;
                    readyKey = '';
                    return null;
                }
                const key = `${currentOrder}|${signature}`;
                if (key !== readyKey) {
                    readyKey = key;
                    readySince = Date.now();
                    return null;
                }
                return Date.now() - readySince >= APP.domSettleDelay ? true : null;
            }, { timeout, interval: 45 });
            return Boolean(result);
        }

        getPaperTitle() {
            const practiceTitle = this.getVuePracticeContext()?.data?.active?.name;
            return normalizeText(
                practiceTitle || document.querySelector('.mark_title, .testTit, .exam-title, h1')?.textContent || document.title
            ).replace(/[-_|]\s*超星.*$/i, '') || '超星题目';
        }

        // ---- 自动答题：DOM 填充方法 ----

        isUsableTextControl(element, allowHidden = false) {
            if (!element || !element.isConnected || element.closest?.(`#${APP.id}-host`)) return false;
            if (element.matches?.('[disabled], [readonly], [contenteditable="false"]')) return false;
            if (String(element.tagName || '').toUpperCase() === 'INPUT' && /^(?:hidden|button|submit|reset|file|radio|checkbox)$/i.test(element.type || 'text')) return false;
            if (allowHidden) return true;
            if (element.ownerDocument !== document) return true;
            return isVisible(element);
        }

        getFrameEditorBodies(root) {
            const result = [];
            const seen = new Set();
            for (const iframe of Array.from(root?.querySelectorAll?.('iframe') || [])) {
                if (iframe.closest?.(`#${APP.id}-host`)) continue;
                try {
                    const frameDocument = iframe.contentDocument || iframe.contentWindow?.document;
                    if (!frameDocument?.body) continue;
                    const frameHint = `${iframe.id || ''} ${iframe.name || ''} ${iframe.className || ''} ${iframe.src || ''}`;
                    const editorHint = /editor|ueditor|ckeditor|wysiwyg|tinymce|tox|mce|quill|answer|textarea/i.test(frameHint);
                    const candidates = Array.from(frameDocument.querySelectorAll(
                        '[contenteditable="true"], textarea:not([readonly]):not([disabled]), input[type="text"]:not([readonly]):not([disabled]), .ql-editor, .ProseMirror, .w-e-text'
                    ));
                    if (!candidates.length && (frameDocument.body.isContentEditable || editorHint)) {
                        candidates.push(frameDocument.body);
                    }
                    for (const candidate of candidates) {
                        if (seen.has(candidate)) continue;
                        seen.add(candidate);
                        result.push(candidate);
                    }
                } catch (error) {
                    console.debug('[CXAE] 无法访问富文本 iframe，可能是跨域编辑器。', error);
                }
            }
            return result;
        }

        getNearbyTextControls(questionNode) {
            const selector = [
                'textarea:not([readonly]):not([disabled])',
                'input[type="text"]:not([readonly]):not([disabled])',
                'input:not([type]):not([readonly]):not([disabled])',
                '[contenteditable="true"]',
                '.ql-editor', '.ProseMirror', '.w-e-text',
                '[class*="answer"] textarea', '[class*="answer"] input[type="text"]',
                '[class*="blank"] input[type="text"]', '[class*="editor"] [contenteditable="true"]'
            ].join(',');
            const questionContainerSelector = [
                '.questionLi', '.mark_item',
                '.question-item', '.questionItem',
                '.subject-item', '.subjectItem',
                '.topic-item', '.topicItem',
                '.practice-question', '.practiceQuestion',
                '[data-question-id]', '[data-questionid]',
                '[data-question-index]', '[data-topic-id]'
            ].join(',');
            const seen = new Set();
            const result = [];

            const addElement = element => {
                if (!element || seen.has(element) || !this.isUsableTextControl(element)) return;
                seen.add(element);
                result.push(element);
            };
            const addFrom = root => {
                for (const element of Array.from(root?.querySelectorAll?.(selector) || [])) addElement(element);
                for (const element of this.getFrameEditorBodies(root)) addElement(element);
            };

            // questionNode 有时只是题干或第一个空的局部节点。先回到最近的完整题目容器，
            // 一次收集该题全部输入框，不能在找到第一个控件后立即返回。
            const questionScope = questionNode?.matches?.(questionContainerSelector)
                ? questionNode
                : questionNode?.closest?.(questionContainerSelector);
            addFrom(questionScope || questionNode);

            if (!questionScope) {
                // 没有标准题目容器时，逐层扩大范围。若某一层开始包含多个明显题目块，
                // 只保留与当前题目在同一子块中的控件，避免把下一题的输入框带进来。
                let ancestor = questionNode?.parentElement;
                for (let depth = 0; ancestor && depth < 5 && ancestor !== document.body; depth += 1, ancestor = ancestor.parentElement) {
                    const nestedQuestions = Array.from(ancestor.querySelectorAll(questionContainerSelector));
                    if (nestedQuestions.length > 1) break;
                    addFrom(ancestor);
                }
            }

            // 某些新版页面把多个填空框或富文本编辑器挂在题目容器的同级节点。
            // 用题目矩形和控件提示筛选，并收集所有匹配项，而不是只取第一个。
            const questionRect = (questionScope || questionNode)?.getBoundingClientRect?.();
            const documentCandidates = Array.from(document.querySelectorAll(selector));
            for (const element of documentCandidates) {
                if (seen.has(element) || !this.isUsableTextControl(element)) continue;

                const ownerQuestion = element.closest?.(questionContainerSelector);
                if (questionScope && ownerQuestion && ownerQuestion !== questionScope) continue;

                const hint = `${element.id || ''} ${element.className || ''} ${element.getAttribute?.('name') || ''} ${element.getAttribute?.('placeholder') || ''}`;
                if (!/answer|blank|editor|content|subject|question|reply|textarea|fill|填空|答案|作答|请输入|第\s*\d+\s*空/i.test(hint)) continue;
                if (questionRect) {
                    const rect = element.getBoundingClientRect();
                    const verticallyNear = rect.bottom >= questionRect.top - 100 && rect.top <= questionRect.bottom + 900;
                    const horizontallyOverlaps = rect.right >= questionRect.left - 100 && rect.left <= questionRect.right + 100;
                    if (!verticallyNear || !horizontallyOverlaps) continue;
                }
                addElement(element);
            }

            // 保持页面中的自然顺序，确保第 N 个答案写入第 N 个空。
            return result.sort((left, right) => {
                if (left === right) return 0;
                if (left.ownerDocument === right.ownerDocument && left.compareDocumentPosition) {
                    const position = left.compareDocumentPosition(right);
                    if (position & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
                    if (position & Node.DOCUMENT_POSITION_PRECEDING) return 1;
                }
                const leftRect = left.getBoundingClientRect?.() || { top: 0, left: 0 };
                const rightRect = right.getBoundingClientRect?.() || { top: 0, left: 0 };
                return leftRect.top - rightRect.top || leftRect.left - rightRect.left;
            });
        }
        findAnswerInputs(questionNode) {
            if (!questionNode) {
                return { radios: [], checkboxes: [], textInputs: [], textareas: [], contentEditables: [], textControls: [] };
            }
            const radios = Array.from(questionNode.querySelectorAll('input[type="radio"], [role="radio"]'));
            const checkboxes = Array.from(questionNode.querySelectorAll('input[type="checkbox"], [role="checkbox"]'));
            const textControls = this.getNearbyTextControls(questionNode);
            const textInputs = textControls.filter(element => String(element.tagName || '').toUpperCase() === 'INPUT');
            const textareas = textControls.filter(element => String(element.tagName || '').toUpperCase() === 'TEXTAREA');
            const contentEditables = textControls.filter(element => !textInputs.includes(element) && !textareas.includes(element));
            return { radios, checkboxes, textInputs, textareas, contentEditables, textControls };
        }

        getOptionElements(questionNode) {
            if (!questionNode) return [];
            const selectors = [
                '.stem_answer .answerBg',
                '.stem_answer [role="radio"]',
                '.stem_answer [role="checkbox"]',
                '.stem_answer [role="option"]',
                '.Zy_ulTop li',
                '.mark_letter li', '.answerList li', '.answer-list li',
                '.question-options li', '.option-list li', '.options li',
                '.option-item', '.answer-option', '.optionItem', '.answerItem',
                '[class*="option-item"]', '[class*="answer-item"]',
                '[role="radio"]', '[role="checkbox"]', '[role="option"]',
            ];
            const result = [];
            const seen = new Set();
            const add = element => {
                if (!element || seen.has(element) || element.closest?.(`#${APP.id}-host`)) return;
                if (result.some(existing => existing.contains(element) || element.contains(existing))) return;
                const text = normalizeText(element.innerText || element.textContent || '');
                const hasOptionLetter = Boolean(element.querySelector?.(
                    '.num_option, .num_option_dx, .option-letter, [class*="option-letter"], [class*="optionLetter"]'
                ));
                const isRoleChoice = element.matches?.('[role="radio"], [role="checkbox"], [role="option"]');
                const isChaoxingChoice = element.matches?.('.answerBg, .Zy_ulTop > li');
                const hasChoiceInput = Boolean(element.querySelector?.('input[type="radio"], input[type="checkbox"]'));
                const looksLikeOption = hasOptionLetter || isRoleChoice || isChaoxingChoice || hasChoiceInput ||
                    /^[A-HＡ-Ｈ]\s*[.、．:：)）]?\s*\S+/.test(text);
                if (!looksLikeOption) return;
                seen.add(element);
                result.push(element);
            };

            for (const selector of selectors) {
                questionNode.querySelectorAll(selector).forEach(add);
            }

            // mobilelearn 新版常见结构：<li><span class="option-letter">A</span><p class="option-result">...</p></li>
            // 这些 li 没有 option/answer 类，也没有 radio input；只能靠 option-letter 识别。
            questionNode.querySelectorAll('li').forEach(add);
            questionNode.querySelectorAll('.option-letter, [class*="option-letter"], [class*="optionLetter"], .num_option, .num_option_dx').forEach(letter => {
                add(letter.closest?.('.answerBg, li, [role="radio"], [role="checkbox"], [role="option"]') || letter.parentElement);
            });

            return result;
        }

        normalizeOptionLetter(value) {
            return normalizeText(value)
                .replace(/[Ａ-Ｚ]/g, character => String.fromCharCode(character.charCodeAt(0) - 0xFEE0))
                .toUpperCase();
        }

        getOptionLabelLetter(option, fallbackIndex = -1) {
            if (!option) return '';
            const labelNode = option.querySelector?.(
                '.num_option[data], .num_option_dx[data], .num_option, .num_option_dx, .option-letter, [class*="option-letter"], [class*="optionLetter"], [data-option], [data-label]'
            );
            const candidates = [
                labelNode?.getAttribute?.('data'),
                labelNode?.getAttribute?.('data-option'),
                labelNode?.getAttribute?.('data-label'),
                option.getAttribute?.('data-option'),
                option.getAttribute?.('data-label'),
                option.getAttribute?.('data'),
                labelNode?.textContent,
                option.querySelector?.('input[type="radio"], input[type="checkbox"]')?.value,
            ];
            for (const raw of candidates) {
                const normalized = this.normalizeOptionLetter(raw || '');
                const match = normalized.match(/^([A-H])(?:\s*[.、．:：)）]|\s*$)/);
                if (match?.[1]) return match[1];
            }

            const text = this.normalizeOptionLetter(option.innerText || option.textContent || '');
            const textMatch = text.match(/^([A-H])(?:\s*[.、．:：)）]|\s+)/) || text.match(/^([A-H])$/);
            if (textMatch?.[1]) return textMatch[1];

            return fallbackIndex >= 0 && fallbackIndex < 8 ? String.fromCharCode(65 + fallbackIndex) : '';
        }

        getOptionContentText(option) {
            if (!option) return '';
            const contentNode = option.querySelector?.('.answer_p, .option-result, [class*="option-result"], [class*="optionResult"], .option-content, [class*="option-content"]');
            if (contentNode) {
                return normalizeText(contentNode.innerText || contentNode.textContent || '');
            }
            const clone = option.cloneNode?.(true);
            if (clone?.querySelectorAll) {
                clone.querySelectorAll('.num_option, .num_option_dx, .option-letter, [class*="option-letter"], [class*="optionLetter"], input').forEach(node => node.remove());
                const withoutLabel = normalizeText(clone.textContent || '');
                if (withoutLabel) return withoutLabel;
            }
            const rawText = normalizeText(option.innerText || option.textContent || '');
            return rawText.replace(/^[A-HＡ-Ｈ]\s*[.、．:：)）]?\s*/, '').trim();
        }

        getChoiceTarget(optionElement, preferredType = '') {
            if (!optionElement) return null;
            if (optionElement.matches?.('input[type="radio"], input[type="checkbox"], [role="radio"], [role="checkbox"], [role="option"]')) {
                return optionElement;
            }
            const typeSelector = preferredType === 'checkbox'
                ? 'input[type="checkbox"], [role="checkbox"]'
                : preferredType === 'radio'
                    ? 'input[type="radio"], [role="radio"]'
                    : 'input[type="radio"], input[type="checkbox"], [role="radio"], [role="checkbox"], [role="option"]';
            const nestedControls = Array.from(optionElement.querySelectorAll(typeSelector));
            const visibleControl = nestedControls.find(control => isVisible(control));
            if (visibleControl) return visibleControl;

            // 超星新版 .answerBg 的真实点击监听挂在容器上；即使内部有隐藏 input，也应点击可见选项容器。
            if (!optionElement.hasAttribute?.('onclick') && !optionElement.matches?.('[role="radio"], [role="checkbox"], [role="option"]')) {
                const innerOnclick = optionElement.querySelector?.('.num_option[onclick], .num_option_dx[onclick], .option-letter[onclick]');
                if (innerOnclick && isVisible(innerOnclick)) return innerOnclick;
            }
            if (optionElement.matches?.('.answerBg, [onclick]')) return optionElement;

            // mobilelearn 选项没有 input，点击 li 才会触发页面自己的选中逻辑。
            const mobileLi = optionElement.matches?.('li')
                ? optionElement
                : optionElement.closest?.('li');
            if (mobileLi?.querySelector?.('.option-letter, [class*="option-letter"], [class*="optionLetter"], .num_option, .num_option_dx')) {
                return mobileLi;
            }
            if (nestedControls[0]) {
                const label = optionElement.querySelector('label') || optionElement.closest('label');
                if (label && isVisible(label)) return label;
                if (isVisible(optionElement)) return optionElement;
                return nestedControls[0];
            }

            return optionElement.closest('label, [role="radio"], [role="checkbox"], [role="option"]') || optionElement;
        }

        getChoiceState(element) {
            if (!element) return null;
            if (String(element.tagName || '').toUpperCase() === 'INPUT' && /^(radio|checkbox)$/i.test(element.type || '')) {
                return Boolean(element.checked);
            }

            const selectedClassPattern = /(^|\s)(checked|selected|select|is-checked|is-selected|active|on|cur|current|choose|chosen|check_answer|check_answer_dx|checked_answer|hover_color|option-selected|is-active)(\s|$)/i;
            const unselectedClassPattern = /(^|\s)(unchecked|unselected|unselect)(\s|$)/i;
            const selectedSelector = '.checked, .selected, .is-checked, .is-selected, .active, .on, .cur, .current, .choose, .chosen, .check_answer, .check_answer_dx, .checked_answer, .option-selected, .is-active';

            const className = String(element.className || '');
            if (selectedClassPattern.test(className)) return true;
            if (element.querySelector?.(selectedSelector)) return true;

            const nestedInput = element.querySelector?.('input[type="radio"], input[type="checkbox"]');
            if (nestedInput?.checked) return true;

            const ariaChecked = element.getAttribute?.('aria-checked');
            if (ariaChecked === 'true' || element.querySelector?.('[aria-checked="true"]')) return true;

            if (unselectedClassPattern.test(className)) return false;
            if (ariaChecked === 'false') return false;
            if (nestedInput) return Boolean(nestedInput.checked);
            if (element.matches?.('.num_option, .num_option_dx') || element.querySelector?.('.num_option, .num_option_dx')) return false;

            return null;
        }

        triggerChoiceClick(element) {
            if (!element) return false;
            try { element.scrollIntoView?.({ block: 'center', inline: 'nearest' }); } catch { /* ignore */ }
            const ownerWindow = element.ownerDocument?.defaultView || window;
            // 只触发一次真实 click，避免同时 dispatchEvent('click') + element.click() 以及混用 touch 事件，
            // 导致多选题或切换型选项被连续触发两次（刚选中立刻又被取消）。
            const preEvents = ['pointerdown', 'mousedown', 'pointerup', 'mouseup'];
            for (const name of preEvents) {
                try {
                    const event = new ownerWindow.MouseEvent(name, {
                        bubbles: true,
                        cancelable: true,
                        composed: true,
                        view: ownerWindow,
                    });
                    element.dispatchEvent(event);
                } catch {
                    try { element.dispatchEvent(new Event(name, { bubbles: true, cancelable: true })); } catch { /* ignore */ }
                }
            }
            if (typeof element.click === 'function') {
                try {
                    element.click();
                    return true;
                } catch { /* fallback below */ }
            }
            try {
                element.dispatchEvent(new ownerWindow.MouseEvent('click', {
                    bubbles: true,
                    cancelable: true,
                    composed: true,
                    view: ownerWindow,
                }));
                return true;
            } catch {
                try {
                    element.dispatchEvent(new Event('click', { bubbles: true, cancelable: true }));
                    return true;
                } catch {
                    return false;
                }
            }
        }

        setChoiceState(element, desired) {
            if (!element || isChoiceDisabled(element)) return false;
            const targetState = Boolean(desired);

            if (String(element.tagName || '').toUpperCase() === 'INPUT' && /^(radio|checkbox)$/i.test(element.type || '')) {
                if (element.checked === targetState) return true;

                try { this.triggerChoiceClick(element); } catch { /* fallback below */ }
                if (element.checked === targetState) return true;

                const ownerWindow = element.ownerDocument?.defaultView || window;
                const setter = Object.getOwnPropertyDescriptor(ownerWindow.HTMLInputElement?.prototype || HTMLInputElement.prototype, 'checked')?.set;
                if (setter) setter.call(element, targetState);
                else element.checked = targetState;
                element.dispatchEvent(new Event('input', { bubbles: true }));
                element.dispatchEvent(new Event('change', { bubbles: true }));
                return element.checked === targetState;
            }

            const before = this.getChoiceState(element);
            if (before === targetState) return true;
            if (targetState || before === true) {
                if (!this.triggerChoiceClick(element)) return false;
            }
            const after = this.getChoiceState(element);
            // mobilelearn 的 li 选项有时不会暴露 selected class，只能信任页面点击事件。
            return after === targetState || (after === null && targetState);
        }

        getOptionEntries(questionNode, preferredType = '') {
            const entries = [];
            if (!questionNode) return entries;

            const optionElements = this.getOptionElements(questionNode);
            const seenLetters = new Set();
            optionElements.forEach((option, index) => {
                const letter = this.getOptionLabelLetter(option, index);
                const content = this.getOptionContentText(option);
                const target = this.getChoiceTarget(option, preferredType);
                if (!target) return;
                const key = letter && !seenLetters.has(letter) ? letter : '';
                if (key) seenLetters.add(key);
                entries.push({ element: option, target, letter: key || letter, content });
            });

            if (!entries.length) {
                const { radios, checkboxes } = this.findAnswerInputs(questionNode);
                const choices = preferredType === 'checkbox'
                    ? (checkboxes.length ? checkboxes : radios)
                    : preferredType === 'radio'
                        ? (radios.length ? radios : checkboxes)
                        : (checkboxes.length ? checkboxes : radios);
                choices.forEach((choice, index) => {
                    const letter = index < 8 ? String.fromCharCode(65 + index) : '';
                    const container = choice.closest?.('label, li, .answerBg, [class*="option"]') || choice.parentElement;
                    const content = container ? this.getOptionContentText(container) : '';
                    entries.push({ element: container || choice, target: choice, letter, content });
                });
            }
            return entries;
        }

        getOptionLetterMap(questionNode) {
            const map = new Map();
            for (const entry of this.getOptionEntries(questionNode)) {
                if (entry.letter && !map.has(entry.letter)) {
                    map.set(entry.letter, entry.target);
                }
            }
            return map;
        }

        extractChoiceLetters(answer) {
            const normalized = this.normalizeOptionLetter(answer)
                .replace(/^\s*(?:最终答案|正确答案|正確答案|参考答案|參考答案|标准答案|標準答案|答案|ANSWER|选项|OPTION)\s*[:：为是]?\s*/i, '')
                .trim();
            if (!normalized) return [];

            // 纯字母或常见分隔符形式：A / A,C / AC / A、C
            if (/^[A-H](?:\s*[,，、;；|｜\s]\s*[A-H])*$/.test(normalized)) {
                return Array.from(new Set(normalized.match(/[A-H]/g) || []));
            }
            if (/^[A-H]{2,8}$/.test(normalized)) {
                return Array.from(new Set(normalized.split('')));
            }

            // 带选项正文的形式：提取独立选项前缀（避免从 DNA / ANSWER 等单词里误提取字母）。
            const matches = [];
            const prefixPattern = /(?:^|[\s,，、;；|｜(（\[【])([A-H])(?=$|[\s,，、;；|｜.．:：)）\]】])/g;
            for (const match of normalized.matchAll(prefixPattern)) {
                if (match[1]) matches.push(match[1]);
            }
            if (matches.length) return Array.from(new Set(matches));

            const singleStart = normalized.match(/^([A-H])(?:\s*[.、．:：)）]|\s|$)/);
            return singleStart?.[1] ? [singleStart[1]] : [];
        }

        findOptionEntryForSelected(entries, selected) {
            if (!entries?.length || !selected) return null;
            const targetContent = normalizeText(selected.content || '').toLowerCase();
            if (targetContent) {
                const exactMatches = entries.filter(entry => normalizeText(entry.content || '').toLowerCase() === targetContent);
                if (exactMatches.length === 1) return exactMatches[0];
                const looseMatches = entries.filter(entry => {
                    const c = normalizeText(entry.content || '').toLowerCase();
                    return c && (c.includes(targetContent) || targetContent.includes(c));
                });
                if (looseMatches.length === 1) return looseMatches[0];
            }
            const targetLetter = this.normalizeOptionLetter(selected.letter || '').match(/^([A-H])/)?.[1];
            if (targetLetter) {
                return entries.find(entry => entry.letter === targetLetter) || null;
            }
            return null;
        }

        getJudgementMap(questionNode) {
            const result = { true: null, false: null };
            if (!questionNode) return result;

            const truePattern = /^(对|對|正确|正確|√|是|T|True|Yes)$/i;
            const falsePattern = /^(错|錯|错误|錯誤|×|否|F|False|No)$/i;
            const options = this.getOptionElements(questionNode);
            const normalizedOptions = [];
            for (const option of options) {
                const text = this.getOptionContentText(option);
                const target = this.getChoiceTarget(option, 'radio');
                if (!target || !text) continue;
                normalizedOptions.push({ option, text, target });
                if (truePattern.test(text)) result.true = target;
                else if (falsePattern.test(text)) result.false = target;
            }

            // mobilelearn 判断题如果选项文字被富文本包裹，可能只匹配到父 li。
            // 常规顺序是 A=对/正确，B=错/错误；找不到显式文字时按两个选项兜底。
            if ((!result.true || !result.false) && normalizedOptions.length === 2) {
                if (!result.true && truePattern.test(normalizedOptions[0].text)) result.true = normalizedOptions[0].target;
                if (!result.false && falsePattern.test(normalizedOptions[1].text)) result.false = normalizedOptions[1].target;
                if (!result.true && !result.false) {
                    result.true = normalizedOptions[0].target;
                    result.false = normalizedOptions[1].target;
                }
            }

            const { radios } = this.findAnswerInputs(questionNode);
            if (!result.true && !result.false && radios.length >= 2) {
                result.true = radios[0];
                result.false = radios[1];
            }
            return result;
        }

        fillQuestion(questionNode, answer, type, context = {}) {
            this.lastFillError = '';
            if (!questionNode || !normalizeText(answer)) return false;
            const storedType = normalizeText(type || '');
            const titleText = normalizeText(this.findTitleNode(questionNode)?.innerText || this.findTitleNode(questionNode)?.textContent || questionNode.innerText || questionNode.textContent || '');
            const liveType = this.inferQuestionTypeFromNode(questionNode, titleText);
            const cleanType = liveType && liveType !== '未分类' ? liveType : storedType;
            const { radios, checkboxes, textInputs, textareas, contentEditables } = this.findAnswerInputs(questionNode);
            const optionElements = this.getOptionElements(questionNode);
            const hasBlankInputs = textInputs.length || textareas.length || contentEditables.length || Boolean(questionNode.querySelector?.('input.ofl-ipt'));
            const hasChoiceOptions = radios.length || checkboxes.length || optionElements.length >= 2;
            const answerIsJudgement = /^(对|對|正确|正確|√|错|錯|错误|錯誤|×|是|否|T|F|True|False|Yes|No)$/i.test(normalizeText(answer).replace(/[。.!！]/g, ''));

            // 优先相信当前 DOM 的真实控件，而不是旧 session/AI 里缓存的题型。
            // 例如 mobilelearn 有时第 N 题题型缓存为“单选题”，但当前节点实际是 .ofl-ipt 填空。
            if (/填空/.test(cleanType) || (hasBlankInputs && !hasChoiceOptions)) return this.fillBlank(questionNode, answer);
            if (/判断/.test(cleanType) || (answerIsJudgement && optionElements.length <= 2)) return this.fillJudgement(questionNode, answer, context);
            if (/多选/.test(cleanType)) return this.fillMultipleChoice(questionNode, answer, context);
            if (/单选/.test(cleanType)) return this.fillSingleChoice(questionNode, answer, context);
            if (/简答|论述|问答|名词解释|解释题|材料分析|案例分析|翻译|写作|计算题/.test(cleanType)) return this.fillEssay(questionNode, answer);

            if (checkboxes.length) return this.fillMultipleChoice(questionNode, answer, context);
            if (radios.length) return answerIsJudgement ? this.fillJudgement(questionNode, answer, context) : this.fillSingleChoice(questionNode, answer, context);
            if (hasBlankInputs) return this.fillBlank(questionNode, answer);

            // 旧 session 里题型可能是“未分类”，但 mobilelearn 单选/多选没有 radio input，
            // 只能通过 li.option-letter 这种自定义选项来回填。
            if (optionElements.length >= 2) {
                const letters = this.extractChoiceLetters(answer);
                if (answerIsJudgement) return this.fillJudgement(questionNode, answer, context);
                return letters.length > 1 ? this.fillMultipleChoice(questionNode, answer, context) : this.fillSingleChoice(questionNode, answer, context);
            }

            this.lastFillError = `未识别到可回填控件；当前DOM题型=${cleanType || '未知'}，缓存题型=${storedType || '未知'}`;
            return false;
        }

        resolveIntendedChoiceTargets(questionNode, answer, type, context = {}) {
            const entries = this.getOptionEntries(questionNode);
            if (!entries.length) return [];

            const selectedOptions = Array.isArray(context?.selectedOptions) ? context.selectedOptions : [];
            if (selectedOptions.length) {
                const matched = selectedOptions
                    .map(selected => this.findOptionEntryForSelected(entries, selected))
                    .filter(Boolean);
                if (matched.length) return matched.map(entry => entry.target);
            }

            const cleanType = normalizeText(type || '');
            if (/判断/.test(cleanType)) {
                const judgementMap = this.getJudgementMap(questionNode);
                const text = normalizeText(answer).replace(/[。.!！]/g, '');
                if (/^(对|對|正确|正確|√|是|T|True|yes)$/i.test(text) && judgementMap.true) return [judgementMap.true];
                if (/^(错|錯|错误|錯誤|×|否|F|False|no)$/i.test(text) && judgementMap.false) return [judgementMap.false];
            }

            const letters = this.extractChoiceLetters(answer);
            if (letters.length) {
                return letters
                    .map(letter => entries.find(entry => entry.letter === letter)?.target)
                    .filter(Boolean);
            }
            return [];
        }

        async fillQuestionAsync(questionNode, answer, type, context = {}) {
            if (this.fillQuestion(questionNode, answer, type, context)) return true;

            const intendedTargets = this.resolveIntendedChoiceTargets(questionNode, answer, type, context);
            if (!intendedTargets.length) return false;

            // 等待 Vue/React nextTick 刷新 DOM 选中态，避免在异步渲染前误判失败或重复点击。
            await sleep(25);
            if (intendedTargets.every(target => this.getChoiceState(target) === true)) {
                this.lastFillError = '';
                return true;
            }

            // 仅当目标仍明确处于 false（未选中）时，尝试一次内部编号/标签触发节点兜底。
            let retried = false;
            for (const target of intendedTargets) {
                if (this.getChoiceState(target) !== false) continue;
                const innerTrigger = target.querySelector?.('.num_option, .num_option_dx, .option-letter, label, a');
                if (innerTrigger && innerTrigger !== target && !isChoiceDisabled(innerTrigger)) {
                    this.triggerChoiceClick(innerTrigger);
                    retried = true;
                }
            }
            if (!retried) return false;

            await sleep(25);
            const verified = intendedTargets.every(target => this.getChoiceState(target) !== false);
            if (verified) this.lastFillError = '';
            return verified;
        }

        fillSingleChoice(questionNode, answer, context = {}) {
            const entries = this.getOptionEntries(questionNode, 'radio');
            const selectedOptions = Array.isArray(context?.selectedOptions) ? context.selectedOptions : [];
            if (selectedOptions.length) {
                const matched = this.findOptionEntryForSelected(entries, selectedOptions[0]);
                if (matched) return this.setChoiceState(matched.target, true);
            }

            const letters = this.extractChoiceLetters(answer);
            const letter = letters[0];
            if (letter) {
                const entry = entries.find(item => item.letter === letter);
                if (entry) return this.setChoiceState(entry.target, true);
            }
            return this.fillByOptionText(questionNode, answer, 'radio');
        }

        fillMultipleChoice(questionNode, answer, context = {}) {
            const entries = this.getOptionEntries(questionNode, 'checkbox');
            const selectedOptions = Array.isArray(context?.selectedOptions) ? context.selectedOptions : [];
            if (selectedOptions.length && entries.length) {
                const matchedEntries = selectedOptions
                    .map(selected => this.findOptionEntryForSelected(entries, selected))
                    .filter(Boolean);
                if (matchedEntries.length) {
                    const desiredTargets = new Set(matchedEntries.map(entry => entry.target));
                    for (const entry of entries) {
                        this.setChoiceState(entry.target, desiredTargets.has(entry.target));
                    }
                    return matchedEntries.every(entry => this.getChoiceState(entry.target) !== false);
                }
            }

            const letters = this.extractChoiceLetters(answer);
            if (!letters.length) return this.fillByOptionText(questionNode, answer, 'checkbox');

            const desired = new Set(letters);
            const matchedTargets = [];
            for (const entry of entries) {
                const shouldSelect = Boolean(entry.letter && desired.has(entry.letter));
                if (shouldSelect) matchedTargets.push(entry);
                this.setChoiceState(entry.target, shouldSelect);
            }
            return letters.every(letter => {
                const entry = entries.find(item => item.letter === letter);
                return entry && this.getChoiceState(entry.target) !== false;
            });
        }

        fillJudgement(questionNode, answer, context = {}) {
            const judgementMap = this.getJudgementMap(questionNode);
            const text = normalizeText(answer).replace(/[。.!！]/g, '');
            const isTrue = /^(对|對|正确|正確|√|是|T|True|yes)$/i.test(text);
            const isFalse = /^(错|錯|错误|錯誤|×|否|F|False|no)$/i.test(text);
            if (isTrue && judgementMap.true) return this.setChoiceState(judgementMap.true, true);
            if (isFalse && judgementMap.false) return this.setChoiceState(judgementMap.false, true);

            const selectedOptions = Array.isArray(context?.selectedOptions) ? context.selectedOptions : [];
            if (selectedOptions.length || /^[A-H]$/i.test(text)) {
                return this.fillSingleChoice(questionNode, answer, context);
            }
            return false;
        }

        dispatchTextEvent(element, type, data = null, inputType = 'insertText', cancelable = false) {
            try {
                const EventConstructor = element.ownerDocument?.defaultView?.InputEvent || InputEvent;
                return element.dispatchEvent(new EventConstructor(type, {
                    bubbles: true,
                    cancelable,
                    composed: true,
                    data,
                    inputType,
                }));
            } catch {
                return element.dispatchEvent(new Event(type, { bubbles: true, cancelable }));
            }
        }

        setKnownEditorValue(element, value) {
            const targetValue = String(value ?? '');
            const ownerDocument = element?.ownerDocument;
            if (!ownerDocument) return false;
            let frame = null;
            if (ownerDocument !== document) {
                frame = Array.from(document.querySelectorAll('iframe')).find(candidate => {
                    try { return candidate.contentDocument === ownerDocument; } catch { return false; }
                }) || null;
            }

            try {
                const pageWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
                const tinyEditors = Array.from(pageWindow?.tinymce?.editors || []);
                const tinyEditor = tinyEditors.find(editor => editor?.iframeElement === frame || editor?.getBody?.() === element);
                if (tinyEditor) {
                    tinyEditor.setContent(targetValue.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>'));
                    tinyEditor.fire?.('input');
                    tinyEditor.fire?.('change');
                    return normalizeText(tinyEditor.getContent?.({ format: 'text' }) || '') === normalizeText(targetValue);
                }

                const ckInstances = Object.values(pageWindow?.CKEDITOR?.instances || {});
                const ckEditor = ckInstances.find(editor => editor?.document?.$ === ownerDocument || editor?.window?.$ === frame?.contentWindow);
                if (ckEditor) {
                    ckEditor.setData(targetValue.replace(/\n/g, '<br>'));
                    ckEditor.fire?.('change');
                    return true;
                }

                const ueInstances = Object.values(pageWindow?.UE?.instants || pageWindow?.UE?.instances || {});
                const ueEditor = ueInstances.find(editor => editor?.iframe === frame || editor?.document === ownerDocument || editor?.body === element);
                if (ueEditor?.setContent) {
                    ueEditor.setContent(targetValue.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>'));
                    ueEditor.fireEvent?.('contentchange');
                    return true;
                }
            } catch (error) {
                console.debug('[CXAE] 富文本编辑器 API 写入失败，改用 DOM 输入。', error);
            }
            return false;
        }

        syncEditorMirror(element, value) {
            const ownerDocument = element?.ownerDocument;
            if (!ownerDocument) return;
            let container = element;
            if (ownerDocument !== document) {
                const frame = Array.from(document.querySelectorAll('iframe')).find(candidate => {
                    try { return candidate.contentDocument === ownerDocument; } catch { return false; }
                });
                container = frame?.parentElement || frame || element;
            }
            const scope = container?.closest?.('[class*="editor"], [class*="answer"], [class*="question"], [class*="subject"]') || container?.parentElement;
            for (const mirror of Array.from(scope?.querySelectorAll?.('textarea, input[type="hidden"]') || [])) {
                if (mirror === element || mirror.disabled || mirror.readOnly) continue;
                try {
                    const mirrorWindow = mirror.ownerDocument?.defaultView || window;
                    const prototype = String(mirror.tagName || '').toUpperCase() === 'TEXTAREA'
                        ? mirrorWindow.HTMLTextAreaElement?.prototype
                        : mirrorWindow.HTMLInputElement?.prototype;
                    const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
                    if (setter) setter.call(mirror, String(value ?? ''));
                    else mirror.value = String(value ?? '');
                    mirror.dispatchEvent(new Event('input', { bubbles: true }));
                    mirror.dispatchEvent(new Event('change', { bubbles: true }));
                } catch { /* mirror is only a best-effort fallback */ }
            }
        }

        setNativeValue(element, value) {
            if (!element) return false;
            const targetValue = String(value ?? '');
            this.lastFillError = '';

            if (this.setKnownEditorValue(element, targetValue)) {
                this.syncEditorMirror(element, targetValue);
                return true;
            }

            const isEditable = element.getAttribute?.('contenteditable') === 'true' ||
                element.isContentEditable ||
                /^(?:BODY|DIV|P)$/i.test(element.tagName || '') &&
                    /editor|wysiwyg|ql-editor|ProseMirror|w-e-text|mce-content-body/i.test(`${element.id || ''} ${element.className || ''}`);

            if (isEditable) {
                try {
                    const ownerDocument = element.ownerDocument || document;
                    element.focus?.();
                    const selection = ownerDocument.getSelection?.();
                    if (selection) {
                        const range = ownerDocument.createRange();
                        range.selectNodeContents(element);
                        selection.removeAllRanges();
                        selection.addRange(range);
                    }

                    this.dispatchTextEvent(element, 'beforeinput', targetValue, 'insertText', true);
                    let inserted = false;
                    try {
                        inserted = Boolean(ownerDocument.execCommand?.('insertText', false, targetValue));
                    } catch { /* use DOM fallback */ }
                    if (!inserted || normalizeText(element.innerText || element.textContent || '') !== normalizeText(targetValue)) {
                        element.textContent = targetValue;
                    }
                    this.dispatchTextEvent(element, 'input', targetValue, 'insertText');
                    element.dispatchEvent(new Event('change', { bubbles: true }));
                    element.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
                    element.blur?.();
                    this.syncEditorMirror(element, targetValue);
                    const actual = normalizeText(element.innerText || element.textContent || '');
                    if (actual === normalizeText(targetValue)) return true;
                    this.lastFillError = '富文本编辑器写入后内容未保留';
                    return false;
                } catch (error) {
                    this.lastFillError = `富文本编辑器写入失败：${error?.message || String(error)}`;
                    return false;
                }
            }

            const elementTag = String(element.tagName || '').toUpperCase();
            if (!(elementTag === 'INPUT' || elementTag === 'TEXTAREA')) {
                this.lastFillError = '未识别到可写入的文本控件';
                return false;
            }

            try {
                const ownerDocument = element.ownerDocument || document;
                const elementWindow = ownerDocument.defaultView || window;
                const prototype = elementTag === 'TEXTAREA'
                    ? elementWindow.HTMLTextAreaElement?.prototype
                    : elementWindow.HTMLInputElement?.prototype;
                const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
                const assign = nextValue => {
                    if (setter) setter.call(element, nextValue);
                    else element.value = nextValue;
                    // mobilelearn 的 .ofl-ipt 有时在提交时读取 attribute，而不只读 property。
                    try { element.setAttribute('value', nextValue); } catch { /* ignore */ }
                };
                const emit = (eventName, init = {}) => {
                    try {
                        const Constructor = eventName.startsWith('key') ? elementWindow.KeyboardEvent : elementWindow.Event;
                        element.dispatchEvent(new Constructor(eventName, { bubbles: true, cancelable: true, composed: true, ...init }));
                    } catch {
                        element.dispatchEvent(new Event(eventName, { bubbles: true, cancelable: true }));
                    }
                };

                try { element.scrollIntoView?.({ block: 'center', inline: 'nearest' }); } catch { /* ignore */ }
                element.focus?.();
                emit('focusin');
                emit('focus');

                const previousValue = String(element.value || '');
                element._valueTracker?.setValue?.(previousValue);

                this.dispatchTextEvent(element, 'beforeinput', null, 'deleteContentBackward', true);
                assign('');
                this.dispatchTextEvent(element, 'input', null, 'deleteContentBackward');
                emit('keyup', { key: 'Backspace' });

                // 对 mobilelearn 的填空框不要只一次性改 value，而是按字符模拟输入，
                // 因为它经常用 keyup/input 里的临时值更新内部答案数组。
                let currentValue = '';
                for (const character of Array.from(targetValue)) {
                    emit('keydown', { key: character });
                    emit('keypress', { key: character });
                    this.dispatchTextEvent(element, 'beforeinput', character, 'insertText', true);
                    currentValue += character;
                    assign(currentValue);
                    try { element.setSelectionRange?.(currentValue.length, currentValue.length); } catch { /* ignore */ }
                    this.dispatchTextEvent(element, 'input', character, 'insertText');
                    emit('keyup', { key: character });
                }

                // 再做一次最终同步，防止受控输入在逐字过程中丢字符。
                assign(targetValue);
                this.dispatchTextEvent(element, 'input', targetValue, 'insertText');
                element.dispatchEvent(new Event('change', { bubbles: true }));
                try { element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: targetValue })); } catch { /* ignore */ }

                // 兼容页面内 jQuery/Zepto 监听。没有就静默跳过。
                try {
                    const pageWindow = elementWindow || (typeof unsafeWindow !== 'undefined' ? unsafeWindow : window);
                    const jq = pageWindow?.jQuery || pageWindow?.$;
                    if (typeof jq === 'function') {
                        jq(element).val(targetValue).trigger('input').trigger('keyup').trigger('change').trigger('blur');
                    }
                } catch { /* ignore */ }

                this.syncEditorMirror(element, targetValue);
                emit('blur');
                emit('focusout');
                element.blur?.();

                if (String(element.value) === targetValue) return true;
                // 有些受控输入会在 blur 后把 property 清空，但 attribute/内部状态已被事件写入。
                // 若 attribute 保留了目标值，也视为写入成功。
                if (String(element.getAttribute?.('value') || '') === targetValue) return true;
                this.lastFillError = `文本框写入后只保留了 ${String(element.value || '').length}/${targetValue.length} 个字符`;
                return false;
            } catch (error) {
                this.lastFillError = `文本框写入失败：${error?.message || String(error)}`;
                return false;
            }
        }

        splitBlankAnswers(answer, expectedCount = 1) {
            const text = String(answer ?? '').trim();
            if (!text) return [];

            const cleanPart = value => normalizeText(value)
                // 只清理“第1空：”“1空：”“空1：”“(1)”这类空位编号。
                // 旧逻辑把“16”“0.156%”“1/2”这种真正答案开头的数字也删掉，
                // 导致多空答案被判定为空，最后整串塞进第 1 空。
                .replace(/^第\s*(?:[一二三四五六七八九十百]+|\d+)\s*空\s*[.、:：)）\]】-]?\s*/, '')
                .replace(/^(?:[一二三四五六七八九十百]+|\d+)\s*空\s*[.、:：)）\]】-]?\s*/, '')
                .replace(/^空\s*(?:[一二三四五六七八九十百]+|\d+)\s*[.、:：)）\]】-]?\s*/, '')
                .replace(/^[（(\[]\s*(?:[一二三四五六七八九十百]+|\d+)\s*[）)\]]\s*/, '')
                .replace(/^(?:[一二三四五六七八九十百]+|\d+)\s*[、:：)）\]】-]\s*/, '')
                .replace(/^\d+\s*\.(?!\d)\s*/, '')
                .replace(/[，,、;；|｜]+\s*$/, '')
                .trim();
            const normalizeParts = values => values.map(cleanPart).filter(value => value !== '');

            try {
                const parsed = JSON.parse(text);
                if (Array.isArray(parsed)) return normalizeParts(parsed);
                if (Array.isArray(parsed?.answer)) return normalizeParts(parsed.answer);
                if (Array.isArray(parsed?.answers)) return normalizeParts(parsed.answers);
                // 兼容 {"第1空":"甲","第2空":"乙"} / {"1":"甲","2":"乙"} / {"blank1":"甲"}
                if (parsed && typeof parsed === 'object') {
                    const entries = Object.entries(parsed)
                        .filter(([key, value]) => value != null && /(?:第?\s*\d+\s*空|blank\s*\d+|^\d+$|空\s*\d+)/i.test(String(key)))
                        .sort(([left], [right]) => {
                            const ln = Number(String(left).match(/\d+/)?.[0] || 0);
                            const rn = Number(String(right).match(/\d+/)?.[0] || 0);
                            return ln - rn;
                        })
                        .map(([, value]) => value);
                    if (entries.length) return normalizeParts(entries);
                }
            } catch { /* plain text answer */ }

            const labelStrippedText = text
                .replace(/^\s*(?:最终答案|正确答案|正確答案|参考答案|參考答案|答案|answer)\s*[:：]\s*/i, '')
                .trim();

            if (expectedCount <= 1) return [normalizeText(labelStrippedText || text)];

            const sourceText = labelStrippedText || text;

            // “第1空：甲；第2空：乙”、"(1)甲 (2)乙" 等带编号格式。
            const numberedPattern = /(?:(?:第\s*)?(?:[一二三四五六七八九十百]+|\d+)\s*空|空\s*(?:[一二三四五六七八九十百]+|\d+)|[（(\[]\s*(?:[一二三四五六七八九十百]+|\d+)\s*[）)\]])\s*[.、:：)）\]】-]?\s*/g;
            const numberedMatches = Array.from(sourceText.matchAll(numberedPattern));
            if (numberedMatches.length >= 2) {
                const parts = numberedMatches.map((match, index) => {
                    const start = Number(match.index) + match[0].length;
                    const end = index + 1 < numberedMatches.length ? Number(numberedMatches[index + 1].index) : sourceText.length;
                    return sourceText.slice(start, end);
                });
                const normalized = normalizeParts(parts);
                if (normalized.length >= expectedCount) return normalized;
            }

            const splitCandidates = [
                // 竖线是最常见的多空答案分隔符，兼容半角 | 和全角 ｜。
                sourceText.split(/\s*[|｜]\s*/),
                sourceText.split(/\r?\n+/),
                sourceText.split(/[;；]+/)
            ];
            for (const values of splitCandidates) {
                const parts = normalizeParts(values);
                if (parts.length >= expectedCount) return parts;
            }

            // 对 “1/2 和 1/2”“伴性 和 一” 这类显式连接词做谨慎拆分；
            // 只有数量刚好等于空数才采用，避免误拆普通短语。
            for (const separator of [/\s+(?:和|及|与|and)\s+/i, /\s+(?:，|,)\s*/]) {
                const parts = normalizeParts(sourceText.split(separator));
                if (parts.length === expectedCount) return parts;
            }

            // 模型或已采集答案常用逗号、顿号分隔。只有分段数与空数一致时才采用，
            // 避免把单个答案中的普通逗号误拆开。
            for (const separator of [/[，,]+/, /[、]+/]) {
                const parts = normalizeParts(sourceText.split(separator));
                if (parts.length === expectedCount) return parts;
            }

            // 兼容“1. 甲 2. 乙”写在同一行的格式。
            const inlineNumbered = sourceText.split(/\s+(?=(?:第\s*)?(?:\d+|[一二三四五六七八九十百]+)\s*空?\s*[.、:：)）-])/);
            const inlineParts = normalizeParts(inlineNumbered);
            if (inlineParts.length >= expectedCount) return inlineParts;

            // 兼容 “甲 乙” 这种只用空格分隔的多空答案。仅在数量刚好时采用，避免误拆长文本。
            const whitespaceParts = normalizeParts(sourceText.split(/\s+/));
            if (whitespaceParts.length === expectedCount) return whitespaceParts;

            return [normalizeText(sourceText)];
        }
        fillBlank(questionNode, answer) {
            const { textInputs, textareas, contentEditables, textControls } = this.findAnswerInputs(questionNode);
            const seen = new Set();
            const inputs = [];
            const addInput = input => {
                if (!input || seen.has(input) || input.closest?.(`#${APP.id}-host`)) return;
                if (!this.isUsableTextControl(input)) return;
                seen.add(input);
                inputs.push(input);
            };
            // mobilelearn 填空框就是 .ofl-ipt，无 id/name，必须显式兜底。
            Array.from(questionNode?.querySelectorAll?.('input.ofl-ipt, input[type="text"].ofl-ipt') || []).forEach(addInput);
            (textControls?.length ? textControls : [...textInputs, ...textareas, ...contentEditables]).forEach(addInput);

            if (!inputs.length) {
                this.lastFillError = '未识别到填空输入框或富文本编辑器';
                return false;
            }

            const parts = this.splitBlankAnswers(answer, inputs.length);
            if (!parts.length) {
                this.lastFillError = 'AI 未返回填空答案';
                return false;
            }
            let filled = 0;
            inputs.forEach((input, index) => {
                const value = parts[index] ?? (inputs.length === 1 ? parts.join('|') : '');
                if (!value) return;
                if (this.setNativeValue(input, value)) filled += 1;
            });
            if (filled === inputs.length) return true;
            if (inputs.length > 1 && parts.length < inputs.length) {
                this.lastFillError = `识别到 ${inputs.length} 个空，但只解析出 ${parts.length} 个答案：${String(answer).slice(0, 80)}`;
            } else {
                this.lastFillError ||= `只成功填写 ${filled}/${inputs.length} 个空`;
            }
            return false;
        }

        fillEssay(questionNode, answer) {
            const { textareas, textInputs, contentEditables, textControls } = this.findAnswerInputs(questionNode);
            const input = textareas[0] || contentEditables[0] || textInputs[0] || textControls?.[0];
            if (!input) {
                this.lastFillError = '未识别到问答题输入框或富文本编辑器';
                return false;
            }
            return this.setNativeValue(input, answer);
        }

        fillByOptionText(questionNode, answer, inputType = 'radio') {
            const answerText = normalizeText(answer).toLowerCase();
            if (!answerText) return false;

            const entries = this.getOptionEntries(questionNode, inputType);
            if (inputType === 'checkbox') {
                const fragments = answerText
                    .split(/\s*[|｜;；,，、\r\n]+\s*/)
                    .map(part => part.replace(/^[a-h]\s*[.、．:：)）]?\s*/i, '').trim())
                    .filter(Boolean);
                const matchedTargets = new Set();
                for (const entry of entries) {
                    const content = normalizeText(entry.content || '').toLowerCase();
                    if (!content) continue;
                    const hit = (fragments.length ? fragments : [answerText]).some(fragment =>
                        fragment === content || fragment.includes(content) || content.includes(fragment)
                    );
                    if (hit) matchedTargets.add(entry.target);
                }
                if (!matchedTargets.size) return false;
                for (const entry of entries) {
                    this.setChoiceState(entry.target, matchedTargets.has(entry.target));
                }
                return Array.from(matchedTargets).every(target => this.getChoiceState(target) !== false);
            }

            for (const entry of entries) {
                const content = normalizeText(entry.content || '').toLowerCase();
                if (!content) continue;
                if (!answerText.includes(content) && !content.includes(answerText)) continue;
                if (entry.target && this.setChoiceState(entry.target, true)) return true;
            }
            return false;
        }
    }

    class SessionStore {
        constructor(adapter) {
            this.adapter = adapter;
        }

        get key() {
            return `${APP.sessionPrefix}${simpleHash(this.adapter.getScope())}`;
        }

        create(mode) {
            return {
                version: APP.storageVersion,
                scope: this.adapter.getScope(),
                paperTitle: this.adapter.getPaperTitle(),
                active: false,
                mode,
                phase: 'idle',
                total: this.adapter.detectTotal(),
                items: [],
                skipped: [],
                processedOrders: [],
                revealAttempts: {},
                jumpAttempts: {},
                targetOrder: null,
                pendingAnswerOrder: null,
                lastOrder: 0,
                lastAction: '',
                lastActionAt: 0,
                createdAt: Date.now(),
                updatedAt: Date.now(),
            };
        }

        load() {
            try {
                const raw = localStorage.getItem(this.key);
                if (!raw) return null;
                const session = JSON.parse(raw);
                if (!session || session.version !== APP.storageVersion) return null;
                session.items = Array.isArray(session.items) ? session.items : [];
                session.skipped = Array.isArray(session.skipped) ? session.skipped : [];
                session.processedOrders = Array.isArray(session.processedOrders) ? session.processedOrders : [];
                session.revealAttempts = session.revealAttempts && typeof session.revealAttempts === 'object' ? session.revealAttempts : {};
                session.jumpAttempts = session.jumpAttempts && typeof session.jumpAttempts === 'object' ? session.jumpAttempts : {};

                // 兼容旧版数据：旧版无答案题只保存在 skipped 中，未进入 items。
                // 迁移后至少保留题号和题干；新版采集会额外保存题型、选项和图片。
                for (const skipped of session.skipped) {
                    const order = Number(skipped?.order) || 0;
                    const question = normalizeText(skipped?.question || '');
                    const exists = session.items.some(item => {
                        if (order > 0 && Number(item?.order) === order) return true;
                        return !order && question && normalizeText(item?.question || '') === question;
                    });
                    if (!exists && (order > 0 || question)) {
                        session.items.push({
                            order,
                            type: '未分类',
                            question,
                            options: [],
                            answer: '',
                            images: [],
                            sourceUrl: '',
                            answerStatus: 'missing',
                            missingAnswerReason: skipped?.reason || '未读取到正确答案',
                        });
                    }
                }
                session.items.sort((left, right) => (left.order || 0) - (right.order || 0));
                return session;
            } catch (error) {
                console.error('[CXAE] 读取采集进度失败。', error);
                return null;
            }
        }

        save(session) {
            session.version = APP.storageVersion;
            session.scope = this.adapter.getScope();
            session.paperTitle ||= this.adapter.getPaperTitle();
            session.updatedAt = Date.now();
            try {
                localStorage.setItem(this.key, JSON.stringify(session));
                return true;
            } catch (error) {
                console.error('[CXAE] 保存采集进度失败。', error);
                return false;
            }
        }

        clear() {
            localStorage.removeItem(this.key);
        }

        stats(session = this.load()) {
            if (!session) return { questionCount: 0, answerCount: 0, skippedCount: 0, processedCount: 0, total: 0 };
            const processed = new Set((session.processedOrders || []).map(Number).filter(value => value > 0));
            session.items.forEach(item => { if (Number(item.order) > 0) processed.add(Number(item.order)); });
            session.skipped.forEach(item => { if (Number(item.order) > 0) processed.add(Number(item.order)); });
            return {
                questionCount: session.items.filter(item => normalizeText(item.question)).length,
                answerCount: session.items.filter(item => normalizeText(item.answer)).length,
                skippedCount: session.skipped.length,
                processedCount: processed.size,
                total: session.total || 0,
            };
        }

        firstMissing(session) {
            const processed = new Set((session.processedOrders || []).map(Number).filter(value => value > 0));
            session.items.forEach(item => { if (Number(item.order) > 0) processed.add(Number(item.order)); });
            session.skipped.forEach(item => { if (Number(item.order) > 0) processed.add(Number(item.order)); });
            const total = session.total || this.adapter.detectTotal();

            if (total > 0) {
                for (let order = 1; order <= total; order += 1) {
                    if (!processed.has(order)) return order;
                }
                return total + 1;
            }
            return processed.size ? Math.max(...processed) + 1 : 1;
        }

        addItem(session, item) {
            const hasAnswer = Boolean(normalizeText(item?.answer));
            const normalizedItem = {
                ...item,
                answer: item?.answer == null ? '' : String(item.answer),
                answerStatus: hasAnswer ? 'answered' : 'missing',
            };
            if (hasAnswer) delete normalizedItem.missingAnswerReason;

            const itemKey = normalizedItem.order
                ? `order:${normalizedItem.order}`
                : `question:${normalizedItem.question}`;
            const index = session.items.findIndex(existing => {
                const existingKey = existing.order ? `order:${existing.order}` : `question:${existing.question}`;
                return existingKey === itemKey;
            });
            if (index >= 0) session.items[index] = normalizedItem;
            else session.items.push(normalizedItem);
            session.items.sort((left, right) => (left.order || 0) - (right.order || 0));

            // 后续重新采集到答案时，自动移除原来的“暂无答案”记录。
            if (hasAnswer) {
                session.skipped = session.skipped.filter(record => {
                    if (Number(normalizedItem.order) > 0) return Number(record.order) !== Number(normalizedItem.order);
                    return normalizeText(record.question) !== normalizeText(normalizedItem.question);
                });
            }
            this.markProcessed(session, normalizedItem.order);
        }

        addSkipped(session, item, reason) {
            const order = Number(item?.order) || 0;
            const missingReason = reason || '未读取到正确答案';

            // 无答案也要保存完整题目；skipped 仅用于记录“暂无答案”的状态和原因。
            this.addItem(session, {
                ...(item || {}),
                order,
                answer: '',
                answerStatus: 'missing',
                missingAnswerReason: missingReason,
            });

            const record = { order, question: item?.question || '', reason: missingReason };
            const index = session.skipped.findIndex(existing => {
                if (order > 0) return Number(existing.order) === order;
                return normalizeText(existing.question) === normalizeText(record.question);
            });
            if (index >= 0) session.skipped[index] = record;
            else session.skipped.push(record);
            this.markProcessed(session, order);
        }

        markProcessed(session, order) {
            const value = Number(order);
            if (!(value > 0)) return;
            session.processedOrders = Array.from(new Set([...(session.processedOrders || []), value])).sort((a, b) => a - b);
        }
    }

    class Exporter {
        constructor(store, settingsStore) {
            this.store = store;
            this.settingsStore = settingsStore;
        }

        getItems() {
            const session = this.store.load();
            return (session?.items || [])
                .filter(item => normalizeText(item.question))
                .slice()
                .sort((left, right) => (left.order || 0) - (right.order || 0));
        }

        baseFilename() {
            const session = this.store.load();
            const settings = this.settingsStore.load();
            const title = safeFileName(session?.paperTitle || '超星题目');
            return settings.includeTimestamp ? `${title}_${timestampText()}` : title;
        }

        exportExcel() {
            const items = this.getItems();
            if (!items.length) throw new Error('没有可导出的题目');
            if (typeof XLSX === 'undefined') throw new Error('Excel 组件尚未加载，请检查网络后刷新页面');

            const rows = items.map(item => ({
                '序号': item.order || '',
                '题型': item.type || '未分类',
                '题目': item.question,
                '选项': (item.options || []).join('\n'),
                '正确答案': item.answer || '',
                '采集状态': normalizeText(item.answer) ? '已获取答案' : '暂无答案',
                '备注': item.missingAnswerReason || '',
                '图片链接': (item.images || []).join('\n'),
            }));

            const worksheet = XLSX.utils.json_to_sheet(rows);
            worksheet['!cols'] = [
                { wch: 8 },
                { wch: 14 },
                { wch: 60 },
                { wch: 45 },
                { wch: 22 },
                { wch: 14 },
                { wch: 30 },
                { wch: 45 },
            ];
            worksheet['!rows'] = rows.map(() => ({ hpt: 42 }));

            const workbook = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(workbook, worksheet, '题目与答案');
            XLSX.writeFile(workbook, `${this.baseFilename()}.xlsx`);
        }

        exportJson() {
            const session = this.store.load();
            const items = this.getItems();
            if (!items.length) throw new Error('没有可导出的题目');
            const answered = items.filter(item => normalizeText(item.answer)).length;
            const payload = {
                title: session?.paperTitle || '超星题目',
                exportedAt: new Date().toISOString(),
                total: session?.total || items.length,
                collected: items.length,
                answered,
                unanswered: items.length - answered,
                questions: items,
            };
            downloadBlob(JSON.stringify(payload, null, 2), `${this.baseFilename()}.json`, 'application/json;charset=utf-8');
        }

        exportMarkdown() {
            const session = this.store.load();
            const items = this.getItems();
            if (!items.length) throw new Error('没有可导出的题目');

            const lines = [`# ${session?.paperTitle || '超星题目'}`, ''];
            items.forEach(item => {
                lines.push(`## ${item.order || ''}. ${item.question}`.replace(/^## \./, '##'));
                if (item.type) lines.push(`- 题型：${item.type}`);
                if (item.options?.length) {
                    lines.push('', ...item.options.map(option => `- ${option}`));
                }
                const answerText = normalizeText(item.answer) || '未获取';
                lines.push('', `**正确答案：${answerText}**`);
                if (!normalizeText(item.answer) && item.missingAnswerReason) {
                    lines.push(`- 备注：${item.missingAnswerReason}`);
                }
                lines.push('');
                if (item.images?.length) {
                    lines.push(...item.images.map(url => `- 图片：${url}`), '');
                }
            });
            downloadBlob(lines.join('\n'), `${this.baseFilename()}.md`, 'text/markdown;charset=utf-8');
        }
    }

    class QuestionBankEngine {
        constructor() {
            this.items = [];
            this.files = [];
            this.vectors = new Map(); // id -> { sig, hash, vec: Float32Array }
            this.vectorStorageMode = 'memory';
            this.index = null;
            this.loaded = false;
            this._dbPromise = null;
        }

        hasItems() {
            return this.items.length > 0;
        }

        static cleanText(text = '') {
            return String(text ?? '')
                .replace(/\u00a0/g, ' ')
                .replace(/[\uf0b7\u200b-\u200d\ufeff]/g, '')
                .replace(/\r/g, '')
                .replace(/[’‘′]/g, "'")
                .replace(/[“”]/g, '"')
                .replace(/[\uFF01-\uFF5E]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
                .replace(/→/g, '->')
                .replace(/≥/g, '>=')
                .replace(/≤/g, '<=')
                .replace(/≠/g, '!=')
                .replace(/[—–−]/g, '-')
                .replace(/[ \t]+/g, ' ')
                .trim();
        }

        static stripVariantChars(text = '') {
            const map = { '黏': '粘', '爲': '为', '為': '为', '於': '于', '與': '与', '對': '对', '錯': '错', '選': '选', '題': '题', '項': '项' };
            return String(text || '').replace(/[黏爲為於與對錯選項]/g, ch => map[ch] || ch);
        }

        static stripStemPrefixes(text = '') {
            let s = QuestionBankEngine.cleanText(text);
            for (let i = 0; i < 6; i += 1) {
                const before = s;
                s = s.replace(/^\s*\d+\s*[.、．)）]\s*/, '');
                s = s.replace(/^\s*\([^)]*(?:单选|多选|判断|填空|简答|论述|名词解释|问答|分)[^)]*\)\s*/i, '');
                s = s.replace(/^\s*\[[^\]]*(?:单选|多选|判断|填空|简答|论述|名词解释|问答)[^\]]*\]\s*/i, '');
                s = s.replace(/^\s*【[^】]*(?:单选|多选|判断|填空|简答|论述|名词解释|问答)[^】]*】\s*/i, '');
                if (s === before) break;
            }
            return s.trim();
        }

        static normalizeType(rawType = '', stem = '', options = []) {
            const merged = QuestionBankEngine.stripVariantChars(`${rawType || ''} ${stem || ''}`);
            if (/多选/.test(rawType || '')) return '多选题';
            if (/单选/.test(rawType || '')) return '单选题';
            if (/判断/.test(rawType || '')) return '判断题';
            if (/填空/.test(rawType || '')) return '填空题';
            if (/简答|论述|问答|名词解释|计算|材料|案例|翻译/.test(rawType || '')) return '简答题';
            if (Array.isArray(options) && options.length === 2) {
                const optTexts = options.map(o => QuestionBankEngine.canonicalOptionText(o.text ?? o));
                if (optTexts.every(t => /^(对|错|正确|错误|t|f|true|false)$/.test(t))) return '判断题';
            }
            if (/多选/.test(merged)) return '多选题';
            if (/单选/.test(merged)) return '单选题';
            if (/判断/.test(merged)) return '判断题';
            if (/填空/.test(merged)) return '填空题';
            if (/_{2,}/.test(stem || '')) return '填空题';
            if (Array.isArray(options) && options.length >= 2) return '单选题';
            return '';
        }

        static canonicalStem(text = '') {
            let s = QuestionBankEngine.stripVariantChars(QuestionBankEngine.stripStemPrefixes(text)).toLowerCase();
            s = s.replace(/\*\*/g, '').replace(/`/g, '');
            s = s.replace(/\(\s*\)/g, ' _ ').replace(/_{2,}/g, ' _ ');
            s = s.replace(/[^\u4e00-\u9fff a-z0-9_<>!=.'+-]/g, ' ');
            s = s.replace(/\s+/g, ' ').trim();
            s = s.replace(/(?:\s*_\s*)+$/g, '').replace(/[.!?,;:\s]+$/g, '').trim();
            return s;
        }

        static compactStem(text = '') {
            return QuestionBankEngine.canonicalStem(text).replace(/[_\s.]+/g, m => (m === '.' ? '.' : '')).replace(/(?<!\d)\.(?!\d)/g, '');
        }

        static canonicalOptionText(text = '') {
            let s = QuestionBankEngine.stripVariantChars(QuestionBankEngine.cleanText(text)).toLowerCase();
            s = s.replace(/^[a-h]\s*[.、:：)）]\s*/i, '');
            s = s.replace(/^\*\*|\*\*$/g, '').replace(/`/g, '');
            s = s.replace(/[;；。.!！,，:：\s]+$/g, '');
            s = s.replace(/([\u4e00-\u9fff])\s+([\u4e00-\u9fff])/g, '$1$2');
            return s.replace(/\s+/g, ' ').trim();
        }

        static extractSafetySignature(text = '') {
            const s = QuestionBankEngine.canonicalStem(text);
            const polarityWords = [
                '不可以', '不一致', '不正确', '不可能', '不存在', '不具备', '不符合', '不属于', '不相同', '不适合', '不能', '不是', '没有', '无法', '禁止', '错误', '不同', '不会', '不可', '未必', '非', '无', '未', '没', '否', '错', '误', '不',
                '可以', '一致', '正确', '必须', '一定', '必然', '绝对', '完全', '所有', '任意', '任何', '仅', '只', '都', '均', '全', '相同', '能',
                '大于', '小于', '高于', '低于', '多于', '少于', '最快', '最慢', '最高', '最低', '最多', '最少', '最大', '最小', '增加', '减少', '升高', '降低', '促进', '抑制', '开启', '关闭',
            ];
            const polarityHits = [];
            for (const w of polarityWords) {
                let idx = 0;
                while ((idx = s.indexOf(w, idx)) !== -1) {
                    polarityHits.push(`${w}@${idx}`);
                    idx += w.length;
                }
            }
            const numbersAndOps = (s.match(/<=|>=|!=|->|<|>|=|\d+(?:\.\d+)?/g) || []).join('|');
            const asciiTerms = Array.from(new Set(
                (s.match(/[a-z][a-z0-9'-]{1,}/g) || []).filter(t => t.length >= 2)
            )).sort().join('|');
            return `${polarityHits.length}:${polarityHits.map(x => x.split('@')[0]).sort().join(',')}#${numbersAndOps}#${asciiTerms}`;
        }

        static levenshteinSimilarity(a = '', b = '') {
            if (a === b) return 1;
            const n = a.length;
            const m = b.length;
            if (!n || !m) return 0;
            if (Math.abs(n - m) / Math.max(n, m) > 0.4) return 0;
            let prev = new Uint16Array(m + 1);
            let curr = new Uint16Array(m + 1);
            for (let j = 0; j <= m; j += 1) prev[j] = j;
            for (let i = 1; i <= n; i += 1) {
                curr[0] = i;
                const ca = a.charCodeAt(i - 1);
                for (let j = 1; j <= m; j += 1) {
                    const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
                    curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
                }
                const tmp = prev;
                prev = curr;
                curr = tmp;
            }
            return 1 - prev[m] / Math.max(n, m);
        }

        static tokenize(text = '') {
            const s = QuestionBankEngine.canonicalStem(text);
            const tokens = [];
            const parts = s.match(/[\u4e00-\u9fff]+|[a-z0-9][a-z0-9'._+-]*|<=|>=|!=|->|[<>=]/g) || [];
            for (const part of parts) {
                if (/^[\u4e00-\u9fff]+$/.test(part)) {
                    for (let i = 0; i < part.length; i += 1) {
                        tokens.push(part[i]);
                        if (i + 1 < part.length) tokens.push(part.slice(i, i + 2));
                    }
                } else if (/^[<>=!]-?/.test(part) || part === '->') {
                    const opMap = { '>': 'op_gt', '<': 'op_lt', '>=': 'op_ge', '<=': 'op_le', '=': 'op_eq', '!=': 'op_ne', '->': 'op_arrow' };
                    tokens.push(opMap[part] || part);
                } else {
                    const clean = part.replace(/^[-_.+']+|[-_.+']+$/g, '');
                    if (!clean) continue;
                    tokens.push(clean);
                    if (/[-_.+/']/.test(clean)) {
                        clean.split(/[-_.+/']+/).forEach(sub => {
                            if (sub) tokens.push(sub);
                        });
                    }
                }
            }
            return tokens;
        }

        static encodeFloat32Base64(vec) {
            const f32 = vec instanceof Float32Array ? vec : new Float32Array(vec);
            const bytes = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
            if (typeof Buffer !== 'undefined' && typeof btoa === 'undefined') {
                return Buffer.from(bytes).toString('base64');
            }
            let binary = '';
            const chunk = 8192;
            for (let i = 0; i < bytes.length; i += chunk) {
                binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
            }
            return btoa(binary);
        }

        static decodeFloat32Base64(b64) {
            if (!b64) return null;
            let bytes;
            if (typeof Buffer !== 'undefined' && typeof atob === 'undefined') {
                const buf = Buffer.from(b64, 'base64');
                bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength).slice();
            } else {
                const binary = atob(b64);
                bytes = new Uint8Array(binary.length);
                for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
            }
            return new Float32Array(bytes.buffer);
        }

        static l2Normalize(vec) {
            const f32 = new Float32Array(vec.length);
            let sum = 0;
            for (let i = 0; i < vec.length; i += 1) {
                const v = Number(vec[i]) || 0;
                f32[i] = v;
                sum += v * v;
            }
            const norm = Math.sqrt(sum);
            if (norm > 0) {
                for (let i = 0; i < f32.length; i += 1) f32[i] /= norm;
            }
            return f32;
        }

        static dotProduct(a, b) {
            if (!a || !b || a.length !== b.length) return 0;
            let sum = 0;
            for (let i = 0; i < a.length; i += 1) sum += a[i] * b[i];
            return sum;
        }

        static parseAnswerField(rawAnswerLine, type, options) {
            const raw = String(rawAnswerLine || '').replace(/\r/g, '').trim();
            const verified = /【\s*官方已核\s*】/.test(raw);
            let body = raw
                .replace(/^[-*]\s*/, '')
                .replace(/^\*{0,2}\s*(?:正确|正確|参考|參考|标准|標準|最终)?\s*答案\s*\*{0,2}\s*[:：]\s*/i, '')
                .replace(/\s*(?:`\s*【\s*官方已核\s*】\s*`|【\s*官方已核\s*】)\s*/g, ' ')
                .replace(/\*{2}\s*$/, '')
                .trim();

            if (!body || /^(未获取|未獲取|无|無|暂无|暫無|暂无答案|暫無答案|待核对|待核對|待定|-+)$/i.test(body.replace(/\*\*/g, '').trim())) {
                return { answerRaw: '', answerNormalized: '', answerLetters: [], answerTexts: [], blankAnswers: [], blankAmbiguous: false, verified };
            }

            const boldMatch = body.match(/^\*\*([\s\S]+?)\*\*/);
            const primary = (boldMatch ? boldMatch[1] : body).replace(/\*\*/g, '').trim();
            const afterBold = boldMatch ? body.slice(boldMatch[0].length).trim() : '';
            const plainFull = body.replace(/\*\*/g, '').replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim();
            const optMap = new Map();
            (options || []).forEach(opt => {
                if (opt.letter) optMap.set(opt.letter.toUpperCase(), normalizeText(opt.text));
            });

            if (type === '判断题') {
                const head = QuestionBankEngine.stripVariantChars(primary.split(/[（(]/)[0]).trim();
                let norm = '';
                if (/^(对|正确|√|t|true|yes|是)$/i.test(head)) norm = '对';
                else if (/^(错|错误|×|f|false|no|否)$/i.test(head)) norm = '错';
                else if (/^[AB]$/i.test(head) && optMap.size === 2) {
                    const mapped = QuestionBankEngine.stripVariantChars(optMap.get(head.toUpperCase()) || '');
                    if (/^(对|正确|√|t|true)$/i.test(mapped)) norm = '对';
                    else if (/^(错|错误|×|f|false)$/i.test(mapped)) norm = '错';
                }
                return { answerRaw: plainFull, answerNormalized: norm || head, answerLetters: [], answerTexts: norm ? [norm] : [], blankAnswers: [], blankAmbiguous: false, verified };
            }

            if (type === '填空题') {
                const cleaned = primary.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim();
                const literalTokens = [];
                const masked = cleaned.replace(/`([^`\n]+)`/g, (match, inner) => {
                    if (!inner.trim()) return match;
                    const token = `\uE000LIT${literalTokens.length}\uE001`;
                    literalTokens.push(inner.trim());
                    return token;
                });
                let parts = [];
                if (/\(\s*\d+\s*\)|（\s*\d+\s*）/.test(masked)) {
                    parts = masked
                        .split(/\s*[;；]?\s*(?:\(\s*\d+\s*\)|（\s*\d+\s*）)\s*/)
                        .map(p => p.replace(/^[;；、,，\s]+|[;；、,，\s]+$/g, '').trim())
                        .filter(Boolean);
                } else if (/\|/.test(masked)) {
                    parts = masked.split(/\s*\|\s*/).map(p => p.trim()).filter(Boolean);
                } else if (/[;；]/.test(masked)) {
                    parts = masked.split(/\s*[;；]\s*/).map(p => p.trim()).filter(Boolean);
                } else if (masked) {
                    parts = [masked];
                }
                let blankAmbiguous = false;
                const blankLiterals = [];
                const normalizedParts = parts.map(rawPart => {
                    const litMatch = rawPart.match(/^\uE000LIT(\d+)\uE001$/);
                    if (litMatch) {
                        blankLiterals.push(true);
                        return literalTokens[Number(litMatch[1])];
                    }
                    const restored = rawPart.replace(/\uE000LIT(\d+)\uE001/g, (_, idx) => literalTokens[Number(idx)]);
                    if (/（\s*或|或\s*|\(\s*或|\s\/\s/.test(restored)) blankAmbiguous = true;
                    blankLiterals.push(false);
                    return restored.replace(/[（(][^）)]*(?:或|\/)[^）)]*[）)]/g, '').trim() || restored;
                });
                return {
                    answerRaw: plainFull,
                    answerNormalized: normalizedParts.join(' | '),
                    answerLetters: [],
                    answerTexts: normalizedParts,
                    blankAnswers: normalizedParts,
                    blankLiterals,
                    blankAmbiguous,
                    verified,
                };
            }

            if (type === '单选题' || type === '多选题' || optMap.size >= 2) {
                const cleanPrimary = primary.replace(/[\uFF21-\uFF28]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)).toUpperCase();
                let letters = [];
                if (/^[A-H](?:\s*[,，、;；\s]\s*[A-H])*$/.test(cleanPrimary)) {
                    letters = Array.from(new Set(cleanPrimary.match(/[A-H]/g) || []));
                } else if (/^[A-H]{2,8}$/.test(cleanPrimary)) {
                    letters = Array.from(new Set(cleanPrimary.split('')));
                } else {
                    const leading = cleanPrimary.match(/^([A-H])(?:\s*[.、:：)）]|\s|$)/);
                    if (leading) letters = [leading[1]];
                }
                const texts = [];
                for (const letter of letters) {
                    const fromOpt = optMap.get(letter);
                    if (fromOpt) texts.push(fromOpt);
                }
                if (!texts.length && afterBold) {
                    const paren = afterBold.match(/^[（(]\s*(?:[A-H]\s*[.、:：)）]\s*)?([\s\S]+?)\s*[）)]/);
                    if (paren?.[1]) texts.push(normalizeText(paren[1]));
                }
                return {
                    answerRaw: plainFull,
                    answerNormalized: letters.join(','),
                    answerLetters: letters,
                    answerTexts: texts,
                    blankAnswers: [],
                    blankAmbiguous: false,
                    verified,
                };
            }

            return { answerRaw: plainFull, answerNormalized: primary, answerLetters: [], answerTexts: primary ? [primary] : [], blankAnswers: [], blankAmbiguous: false, verified };
        }

        static parseMarkdown(markdownText, fileName = 'bank.md') {
            const rawLines = String(markdownText || '').replace(/\r/g, '').split('\n');
            const items = [];
            let docTitle = fileName.replace(/\.[^.]+$/, '');
            let sectionType = '';
            let skipSection = false;
            let block = null;

            const finalizeBlock = () => {
                if (!block) return;
                const stemJoined = block.stemLines.map(l => l.trim()).filter(Boolean).join(' ').trim();
                const cleanStem = QuestionBankEngine.stripStemPrefixes(stemJoined);
                const rawHeadingType = block.explicitType || sectionType;
                const options = block.options
                    .map(o => ({ letter: o.letter.toUpperCase(), text: normalizeText(o.textLines.join(' ')) }))
                    .filter(o => o.letter);
                let type = QuestionBankEngine.normalizeType(rawHeadingType, stemJoined, options);
                const answerLine = block.answerLines.join('\n').trim();
                if (!cleanStem || (!answerLine && !options.length)) {
                    block = null;
                    return;
                }
                const parsedAns = QuestionBankEngine.parseAnswerField(answerLine, type, options);
                if (!type && parsedAns.answerLetters.length > 1) type = '多选题';
                else if (!type && parsedAns.answerLetters.length === 1) type = '单选题';
                if (type === '多选题' && rawHeadingType === '单选题' && parsedAns.answerLetters.length === 1) type = '单选题';
                const analysis = normalizeText(block.analysisLines.join(' '))
                    .replace(/^[-*]\s*\*{0,2}\s*解析\s*\*{0,2}\s*[:：]\s*/i, '');
                const source = normalizeText(block.sourceLines.join(' '))
                    .replace(/^[-*]\s*\*{0,2}\s*来源\s*\*{0,2}\s*[:：]\s*/i, '') || fileName;
                const canon = QuestionBankEngine.canonicalStem(cleanStem);
                const compact = QuestionBankEngine.compactStem(cleanStem);
                if (!compact) {
                    block = null;
                    return;
                }
                const typeBucket = /判断/.test(type) ? 'tf' : /填空/.test(type) ? 'blank' : /单选|多选/.test(type) ? 'choice' : 'other';
                const dedupeKey = `${typeBucket}::${compact}`;
                items.push({
                    id: `q_${simpleHash(dedupeKey)}`,
                    kind: 'question',
                    dedupeKey,
                    fileName,
                    title: docTitle,
                    type,
                    question: cleanStem,
                    canonicalStem: canon,
                    compactStem: compact,
                    safetySig: QuestionBankEngine.extractSafetySignature(cleanStem),
                    options,
                    ...parsedAns,
                    analysis,
                    sources: [source],
                    images: block.images.slice(),
                });
                block = null;
            };

            const isQuestionHeading = line => {
                const m = line.match(/^(#{2,4})\s+(.+)$/);
                if (!m) return null;
                const level = m[1].length;
                const text = m[2].trim();
                if (/^(?:说明|前言|目录|附录|备注|总览|使用说明|注意事项)\b/.test(text)) {
                    return { kind: 'skip' };
                }
                if (/^(?:[一二三四五六七八九十]+[、.．]\s*)?(?:单选题|多选题|选择题|判断题|填空题|简答题|论述题|名词解释|问答题|计算题|材料分析题)/.test(text)) {
                    return { kind: 'section', text };
                }
                if (/^\d+\s*[.、．)）]/.test(text) || /^Q\s*\d*[:：]/i.test(text) || level >= 3) {
                    return { kind: 'question', text };
                }
                return { kind: 'section', text };
            };

            for (const rawLine of rawLines) {
                const line = rawLine.trimEnd();
                const trimmed = line.trim();

                if (/^#\s+/.test(trimmed)) {
                    docTitle = trimmed.replace(/^#\s+/, '').trim() || docTitle;
                    continue;
                }

                const heading = isQuestionHeading(trimmed);
                if (heading) {
                    finalizeBlock();
                    if (heading.kind === 'skip') {
                        skipSection = true;
                        continue;
                    }
                    skipSection = false;
                    if (heading.kind === 'section') {
                        const detected = QuestionBankEngine.normalizeType(heading.text, '', []);
                        if (detected) sectionType = detected;
                        continue;
                    }
                    block = {
                        stemLines: [heading.text],
                        explicitType: '',
                        options: [],
                        answerLines: [],
                        analysisLines: [],
                        sourceLines: [],
                        images: [],
                        state: 'stem',
                        inMultilineBoldAnswer: false,
                    };
                    continue;
                }

                if (skipSection || !block) continue;

                if (block.inMultilineBoldAnswer) {
                    if (/^[-*]\s*\*{0,2}\s*(?:解析|来源|备注|图片)\s*\*{0,2}\s*[:：]/.test(trimmed)) {
                        block.inMultilineBoldAnswer = false;
                    } else {
                        if (trimmed) block.answerLines.push(trimmed);
                        if (/\*\*\s*$/.test(trimmed)) block.inMultilineBoldAnswer = false;
                        continue;
                    }
                }

                if (!trimmed) continue;

                if (/^[-*]\s*\*{0,2}\s*题型\s*\*{0,2}\s*[:：]/.test(trimmed)) {
                    block.explicitType = trimmed.replace(/^[-*]\s*\*{0,2}\s*题型\s*\*{0,2}\s*[:：]\s*/, '').replace(/\*\*/g, '').trim();
                    block.state = 'meta';
                    continue;
                }
                if (/^(?:[-*]\s*)?\*{0,2}\s*(?:正确|正確|参考|參考|标准|標準|最终)?\s*答案\s*\*{0,2}\s*[:：]/.test(trimmed)) {
                    block.answerLines.push(trimmed);
                    block.state = 'answer';
                    if (/^\*\*/.test(trimmed) && (trimmed.match(/\*\*/g) || []).length === 1) {
                        block.inMultilineBoldAnswer = true;
                    }
                    continue;
                }
                if (/^[-*]\s*\*{0,2}\s*解析\s*\*{0,2}\s*[:：]/.test(trimmed)) {
                    block.analysisLines.push(trimmed);
                    block.state = 'analysis';
                    continue;
                }
                if (/^[-*]\s*\*{0,2}\s*来源\s*\*{0,2}\s*[:：]/.test(trimmed)) {
                    block.sourceLines.push(trimmed);
                    block.state = 'source';
                    continue;
                }
                if (/^[-*]\s*图片\s*[:：]/.test(trimmed)) {
                    const url = trimmed.replace(/^[-*]\s*图片\s*[:：]\s*/, '').trim();
                    if (url) block.images.push(url);
                    continue;
                }
                if (/^[-*]\s*备注\s*[:：]/.test(trimmed) || /^---+$/.test(trimmed)) {
                    continue;
                }

                const optMatch = trimmed.match(/^[-*]\s*([A-H\uFF21-\uFF28])\s*[.、．:：)）]\s*(.*)$/);
                if (optMatch && block.state !== 'analysis' && block.state !== 'answer') {
                    const letter = optMatch[1].replace(/[\uFF21-\uFF28]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)).toUpperCase();
                    block.options.push({ letter, textLines: optMatch[2] ? [optMatch[2]] : [] });
                    block.state = 'option';
                    continue;
                }

                if (block.state === 'stem') {
                    block.stemLines.push(trimmed);
                } else if (block.state === 'option' && block.options.length) {
                    block.options[block.options.length - 1].textLines.push(trimmed);
                } else if (block.state === 'analysis') {
                    block.analysisLines.push(trimmed);
                } else if (block.state === 'answer') {
                    block.answerLines.push(trimmed);
                }
            }
            finalizeBlock();

            if (items.length > 0) return items;

            // 若未解析出结构化试题，按段落切分为笔记块供 RAG 检索
            const cleanedDoc = String(markdownText || '').replace(/\r/g, '').trim();
            if (!cleanedDoc) return [];
            const paragraphs = cleanedDoc.split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
            const chunks = [];
            let buf = '';
            let currentHeading = docTitle;
            const flushChunk = () => {
                const text = buf.trim();
                if (!text) return;
                const dedupeKey = `note::${fileName}::${chunks.length}`;
                chunks.push({
                    id: `n_${simpleHash(`${dedupeKey}::${text.slice(0, 80)}`)}`,
                    kind: 'note',
                    dedupeKey,
                    fileName,
                    title: docTitle,
                    type: '笔记',
                    question: currentHeading,
                    canonicalStem: QuestionBankEngine.canonicalStem(text.slice(0, 500)),
                    compactStem: QuestionBankEngine.compactStem(text.slice(0, 500)),
                    safetySig: '',
                    options: [],
                    answerRaw: '',
                    answerNormalized: '',
                    answerLetters: [],
                    answerTexts: [],
                    blankAnswers: [],
                    blankAmbiguous: false,
                    verified: false,
                    analysis: '',
                    noteText: text,
                    sources: [fileName],
                    images: [],
                });
                buf = text.slice(-100);
            };
            for (const para of paragraphs) {
                if (/^#{1,4}\s+/.test(para)) {
                    if (buf.length > 200) flushChunk();
                    currentHeading = para.replace(/^#{1,4}\s+/, '').trim() || docTitle;
                    buf = `${para}\n`;
                    continue;
                }
                if (buf.length + para.length > 720 && buf.length > 120) flushChunk();
                buf += `${buf ? '\n' : ''}${para}`;
            }
            flushChunk();
            return chunks;
        }

        static embeddingDocText(item) {
            if (item.kind === 'note') return `${item.question}\n${item.noteText || ''}`.slice(0, 1200);
            const optLines = (item.options || []).map(o => `${o.letter}. ${o.text}`).join(' ');
            const ans = item.answerTexts?.length ? item.answerTexts.join('；') : (item.answerRaw || '');
            const analysis = item.analysis ? ` 解析：${item.analysis.slice(0, 220)}` : '';
            return `[${item.type || '题目'}] ${item.question}${optLines ? ` 选项：${optLines}` : ''}${ans ? ` 答案：${ans}` : ''}${analysis}`.trim();
        }

        static embeddingSignature(settings = {}) {
            const base = normalizeText(settings.ragEmbedApiBase || '').replace(/\/+$/, '').toLowerCase();
            const model = normalizeText(settings.ragEmbedModel || '');
            const dim = Number(settings.ragEmbedDimensions) || 0;
            return `${base}|${model}|${dim}`;
        }

        async openDb() {
            if (this._dbPromise) return this._dbPromise;
            if (typeof indexedDB === 'undefined') return null;
            this._dbPromise = new Promise(resolve => {
                try {
                    const req = indexedDB.open(APP.ragDbName, 1);
                    req.onupgradeneeded = () => {
                        const db = req.result;
                        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
                    };
                    req.onsuccess = () => resolve(req.result);
                    req.onerror = () => resolve(null);
                } catch {
                    resolve(null);
                }
            });
            return this._dbPromise;
        }

        async idbGet(key) {
            const db = await this.openDb();
            if (!db) return null;
            return new Promise(resolve => {
                try {
                    const tx = db.transaction('kv', 'readonly');
                    const req = tx.objectStore('kv').get(key);
                    req.onsuccess = () => resolve(req.result ?? null);
                    req.onerror = () => resolve(null);
                } catch {
                    resolve(null);
                }
            });
        }

        async idbSet(key, value) {
            const db = await this.openDb();
            if (!db) return false;
            return new Promise(resolve => {
                try {
                    const tx = db.transaction('kv', 'readwrite');
                    tx.objectStore('kv').put(value, key);
                    tx.oncomplete = () => resolve(true);
                    tx.onerror = () => resolve(false);
                } catch {
                    resolve(false);
                }
            });
        }

        async init() {
            if (this.loaded) return;
            this.loaded = true;
            try {
                let bankRaw = null;
                if (typeof GM_getValue === 'function') {
                    const gmBank = GM_getValue(APP.ragGmBankKey, '');
                    if (gmBank) bankRaw = typeof gmBank === 'string' ? JSON.parse(gmBank) : gmBank;
                }
                if (!bankRaw) bankRaw = await this.idbGet('bank');
                if (bankRaw && Array.isArray(bankRaw.items)) {
                    this.items = bankRaw.items;
                    this.files = Array.isArray(bankRaw.files) ? bankRaw.files : [];
                }

                let vecRaw = null;
                if (typeof GM_getValue === 'function') {
                    const gmVec = GM_getValue(APP.ragGmVectorsKey, '');
                    if (gmVec) {
                        vecRaw = typeof gmVec === 'string' ? JSON.parse(gmVec) : gmVec;
                        this.vectorStorageMode = 'gm+idb';
                    }
                }
                if (!vecRaw) {
                    vecRaw = await this.idbGet('vectors');
                    if (vecRaw) this.vectorStorageMode = 'idb';
                }
                if (vecRaw && typeof vecRaw === 'object') {
                    this.vectors.clear();
                    for (const [id, rec] of Object.entries(vecRaw)) {
                        const vec = QuestionBankEngine.decodeFloat32Base64(rec?.b64);
                        if (vec && vec.length) this.vectors.set(id, { sig: rec.sig || '', hash: rec.hash || '', vec });
                    }
                }
            } catch (error) {
                console.warn('[CXAE] 加载本地题库失败。', error);
            }
            this.rebuildIndex();
        }

        async persistBank() {
            const payload = { version: 1, updatedAt: Date.now(), files: this.files, items: this.items };
            if (typeof GM_setValue === 'function') {
                try {
                    GM_setValue(APP.ragGmBankKey, JSON.stringify(payload));
                } catch (error) {
                    console.warn('[CXAE] GM 存储题库失败，回退 IndexedDB。', error);
                }
            }
            await this.idbSet('bank', payload);
        }

        async persistVectors() {
            const serialized = {};
            for (const [id, rec] of this.vectors.entries()) {
                if (rec?.vec?.length) {
                    serialized[id] = { sig: rec.sig, hash: rec.hash, b64: QuestionBankEngine.encodeFloat32Base64(rec.vec) };
                }
            }
            const json = JSON.stringify(serialized);
            if (typeof GM_setValue === 'function') {
                if (json.length <= APP.ragGmVectorsLimitBytes) {
                    try {
                        GM_setValue(APP.ragGmVectorsKey, json);
                        this.vectorStorageMode = 'gm+idb';
                    } catch {
                        this.vectorStorageMode = 'idb';
                    }
                } else {
                    if (typeof GM_deleteValue === 'function') GM_deleteValue(APP.ragGmVectorsKey);
                    this.vectorStorageMode = 'idb';
                }
            }
            await this.idbSet('vectors', serialized);
        }

        rebuildIndex() {
            const docs = [];
            const df = new Map();
            let totalLen = 0;
            for (let i = 0; i < this.items.length; i += 1) {
                const item = this.items[i];
                const stemTokens = QuestionBankEngine.tokenize(item.kind === 'note' ? (item.noteText || item.question) : item.question);
                const optTokens = item.kind === 'question' && item.options?.length
                    ? QuestionBankEngine.tokenize(item.options.map(o => o.text).join(' '))
                    : [];
                const tf = new Map();
                for (const t of stemTokens) tf.set(t, (tf.get(t) || 0) + 1.6);
                for (const t of optTokens) tf.set(t, (tf.get(t) || 0) + 0.6);
                const len = stemTokens.length * 1.6 + optTokens.length * 0.6 || 1;
                totalLen += len;
                for (const t of tf.keys()) df.set(t, (df.get(t) || 0) + 1);
                docs.push({ tf, len });
            }
            const n = this.items.length || 1;
            const idf = new Map();
            for (const [t, freq] of df.entries()) {
                idf.set(t, Math.log(1 + (n - freq + 0.5) / (freq + 0.5)));
            }
            this.index = { docs, idf, avgLen: totalLen / n };
        }

        async importFiles(fileEntries = []) {
            await this.init();
            const byKey = new Map();
            for (const item of this.items) byKey.set(item.dedupeKey, item);
            const fileMap = new Map();
            for (const f of this.files) fileMap.set(f.name, f);

            let added = 0;
            let updated = 0;
            let skippedDup = 0;
            let parsedTotal = 0;

            const rankEntry = e => (e.verified ? 100 : 0) + (e.answerNormalized ? 40 : 0) + Math.min(30, Math.floor((e.analysis || '').length / 20)) + (e.options?.length ? 5 : 0);

            for (const entry of fileEntries) {
                const name = normalizeText(entry?.name || 'bank.md') || 'bank.md';
                const text = String(entry?.text || '');
                const parsed = QuestionBankEngine.parseMarkdown(text, name);
                parsedTotal += parsed.length;
                fileMap.set(name, {
                    name,
                    size: text.length,
                    count: parsed.length,
                    updatedAt: Date.now(),
                    rawText: text.length <= 200000 ? text : text.slice(0, 200000),
                });
                for (const item of parsed) {
                    const existing = byKey.get(item.dedupeKey);
                    if (!existing) {
                        byKey.set(item.dedupeKey, item);
                        added += 1;
                    } else if (rankEntry(item) > rankEntry(existing)) {
                        const mergedSources = Array.from(new Set([...(existing.sources || []), ...(item.sources || [])]));
                        byKey.set(item.dedupeKey, { ...item, id: existing.id, sources: mergedSources });
                        updated += 1;
                    } else {
                        existing.sources = Array.from(new Set([...(existing.sources || []), ...(item.sources || [])]));
                        skippedDup += 1;
                    }
                }
            }

            this.items = Array.from(byKey.values());
            this.files = Array.from(fileMap.values());
            const validIds = new Set(this.items.map(i => i.id));
            for (const id of Array.from(this.vectors.keys())) {
                if (!validIds.has(id)) this.vectors.delete(id);
            }
            this.rebuildIndex();
            await this.persistBank();
            return { added, updated, skippedDup, parsedTotal, totalItems: this.items.length, totalFiles: this.files.length };
        }

        async clear() {
            this.items = [];
            this.files = [];
            this.vectors.clear();
            this.rebuildIndex();
            if (typeof GM_deleteValue === 'function') {
                GM_deleteValue(APP.ragGmBankKey);
                GM_deleteValue(APP.ragGmVectorsKey);
            }
            await this.idbSet('bank', null);
            await this.idbSet('vectors', null);
        }

        getStats(settings = {}) {
            const sig = QuestionBankEngine.embeddingSignature(settings);
            let questions = 0;
            let notes = 0;
            let answered = 0;
            let verified = 0;
            let withAnalysis = 0;
            let indexed = 0;
            for (const item of this.items) {
                if (item.kind === 'note') notes += 1;
                else {
                    questions += 1;
                    if (item.answerNormalized) answered += 1;
                    if (item.verified) verified += 1;
                    if (item.analysis) withAnalysis += 1;
                }
                const rec = this.vectors.get(item.id);
                if (rec && rec.sig === sig && rec.vec?.length) indexed += 1;
            }
            return {
                files: this.files.length,
                total: this.items.length,
                questions,
                notes,
                answered,
                verified,
                withAnalysis,
                indexed,
                vectorStorageMode: this.vectorStorageMode,
            };
        }

        async requestEmbeddings(texts, settings = {}, { isQuery = false, timeoutMs = 15000 } = {}) {
            const rawBase = normalizeText(settings.ragEmbedApiBase || '').replace(/\/+$/, '');
            if (!rawBase) throw new Error('未配置 Embedding API 地址');
            const apiBase = rawBase.replace(/\/embeddings$/i, '');
            const isLocal = isLocalApiEndpoint(apiBase);
            const apiKey = normalizeText(settings.ragEmbedApiKey || '');
            if (!isLocal && !apiKey) throw new Error('未配置 Embedding API Key');
            const model = normalizeText(settings.ragEmbedModel || 'Qwen/Qwen3-Embedding-0.6B');
            const url = `${apiBase}/embeddings`;
            const dims = Number(settings.ragEmbedDimensions) || 0;
            const useQwenInstruct = isQuery && /qwen.*embedding/i.test(model);
            const input = useQwenInstruct
                ? texts.map(t => `Instruct: Given a student exam question, retrieve the matching question, answer, or relevant reference passage from the question bank.\nQuery: ${t}`)
                : texts;

            const headers = { 'Content-Type': 'application/json' };
            if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

            const send = includeDims => new Promise((resolve, reject) => {
                const body = { model, input };
                if (includeDims && dims >= 32 && dims <= 4096) body.dimensions = dims;
                const payloadStr = JSON.stringify(body);
                const handleJson = (status, text) => {
                    if (status < 200 || status >= 300) {
                        let detail = text.slice(0, 180);
                        try {
                            const parsed = JSON.parse(text || '{}');
                            detail = parsed?.error?.message || parsed?.message || detail;
                        } catch { /* ignore */ }
                        reject(new Error(`Embedding 请求失败（${status}）：${detail}`));
                        return;
                    }
                    try {
                        const data = JSON.parse(text || '{}');
                        const list = Array.isArray(data?.data) ? data.data.slice().sort((a, b) => (a.index ?? 0) - (b.index ?? 0)) : [];
                        if (list.length !== texts.length) {
                            reject(new Error(`Embedding 返回条数不匹配（期望 ${texts.length}，实际 ${list.length}）`));
                            return;
                        }
                        resolve(list.map(row => QuestionBankEngine.l2Normalize(row.embedding || [])));
                    } catch (err) {
                        reject(new Error(`Embedding 响应解析失败：${err.message || err}`));
                    }
                };
                if (typeof GM_xmlhttpRequest === 'undefined') {
                    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
                    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
                    fetch(url, { method: 'POST', headers, body: payloadStr, signal: controller?.signal })
                        .then(async res => {
                            const text = await res.text();
                            if (timer) clearTimeout(timer);
                            handleJson(res.status, text);
                        })
                        .catch(err => {
                            if (timer) clearTimeout(timer);
                            reject(new Error(`Embedding 网络错误：${err?.message || err}`));
                        });
                    return;
                }
                GM_xmlhttpRequest({
                    method: 'POST',
                    url,
                    headers,
                    anonymous: true,
                    timeout: timeoutMs,
                    data: payloadStr,
                    onload: res => handleJson(Number(res.status) || 0, res.responseText || ''),
                    onerror: () => reject(new Error(isLocal ? '本地 Embedding 服务未启动或端口不可达' : 'Embedding 网络请求失败')),
                    ontimeout: () => reject(new Error('Embedding 请求超时')),
                });
            });

            try {
                return await send(true);
            } catch (error) {
                if (dims && /dimension/i.test(error?.message || '')) {
                    return send(false);
                }
                throw error;
            }
        }

        async indexEmbeddings(settings = {}, { force = false, onProgress = null } = {}) {
            await this.init();
            if (!this.items.length) return { total: 0, embedded: 0, cached: 0 };
            const sig = QuestionBankEngine.embeddingSignature(settings);
            const batchSize = Math.max(1, Math.min(64, Number(settings.ragEmbedBatchSize) || 16));
            const todo = [];
            let cached = 0;

            for (const item of this.items) {
                const docText = QuestionBankEngine.embeddingDocText(item);
                const hash = simpleHash(docText);
                const prev = this.vectors.get(item.id);
                if (!force && prev && prev.sig === sig && prev.hash === hash && prev.vec?.length) {
                    cached += 1;
                    continue;
                }
                todo.push({ id: item.id, hash, docText });
            }

            let embedded = 0;
            for (let i = 0; i < todo.length; i += batchSize) {
                const slice = todo.slice(i, i + batchSize);
                const vecs = await this.requestEmbeddings(slice.map(s => s.docText), settings, { isQuery: false, timeoutMs: 60000 });
                for (let j = 0; j < slice.length; j += 1) {
                    this.vectors.set(slice[j].id, { sig, hash: slice[j].hash, vec: vecs[j] });
                }
                embedded += slice.length;
                if (typeof onProgress === 'function') onProgress(embedded, todo.length, cached);
            }
            if (embedded > 0) await this.persistVectors();
            return { total: this.items.length, embedded, cached };
        }

        async testEmbedding(settings = {}) {
            const t0 = Date.now();
            const vecs = await this.requestEmbeddings(['DNA连接酶催化形成磷酸二酯键'], settings, { isQuery: true, timeoutMs: 15000 });
            return { dimensions: vecs[0]?.length || 0, elapsedMs: Date.now() - t0 };
        }

        static normalizeOptionEntries(options = []) {
            return (Array.isArray(options) ? options : []).map((opt, idx) => {
                if (opt && typeof opt === 'object' && 'content' in opt) return opt;
                const raw = normalizeText(opt);
                const m = raw.match(/^([A-H\uFF21-\uFF28])\s*[.\u3001\uFF0E:\uFF1A)\uFF09]\s*(.*)$/);
                const rawLetter = m?.[1]
                    ? m[1].replace(/[\uFF21-\uFF28]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)).toUpperCase()
                    : (idx < 8 ? String.fromCharCode(65 + idx) : '');
                const content = m ? normalizeText(m[2]) : raw;
                const promptLetter = idx < 8 ? String.fromCharCode(65 + idx) : rawLetter;
                return { promptLetter, rawLetter, content, raw };
            });
        }

        tryDirectMatch(query, hit, settings = {}) {
            if (!settings.ragDirectFill || !hit?.directEligible) return null;
            const entry = hit.entry;
            if (!entry || entry.kind !== 'question' || !entry.answerNormalized) return null;
            const optionEntries = QuestionBankEngine.normalizeOptionEntries(query.options);

            // 若题目或候选选项含纯图片占位符，不盲目直填，交由模型看图判断
            if (optionEntries.some(o => /\[图片\]/.test(o.content)) || (entry.options || []).some(o => /\[图片\]/.test(o.text))) {
                return null;
            }
            if (Array.isArray(query.images) && query.images.length > 0 && entry.type !== '判断题') {
                return null;
            }

            if (entry.type === '判断题') {
                if (entry.answerNormalized !== '对' && entry.answerNormalized !== '错') return null;
                return {
                    answer: entry.answerNormalized,
                    confidence: 1,
                    source: 'rag-direct',
                    ragMatch: hit,
                };
            }

            if (entry.type === '填空题') {
                if (!entry.blankAnswers?.length || entry.blankAmbiguous) return null;
                return {
                    answer: entry.blankAnswers.join(' | '),
                    confidence: 1,
                    source: 'rag-direct',
                    ragMatch: hit,
                };
            }

            if ((entry.type === '单选题' || entry.type === '多选题') && entry.answerTexts?.length && optionEntries.length >= 2) {
                const selectedOptions = [];
                const usedLetters = new Set();
                for (const targetText of entry.answerTexts) {
                    const targetCanon = QuestionBankEngine.canonicalOptionText(targetText);
                    if (!targetCanon) return null;
                    const exactMatches = optionEntries.filter(o => QuestionBankEngine.canonicalOptionText(o.content) === targetCanon);
                    if (exactMatches.length !== 1) return null;
                    const picked = exactMatches[0];
                    const letter = picked.rawLetter || picked.promptLetter;
                    if (!letter || usedLetters.has(letter)) return null;
                    usedLetters.add(letter);
                    selectedOptions.push({ letter, content: picked.content });
                }
                if (selectedOptions.length !== entry.answerTexts.length) return null;
                return {
                    answer: selectedOptions.map(s => s.letter).join(','),
                    selectedOptions,
                    confidence: 1,
                    source: 'rag-direct',
                    ragMatch: hit,
                };
            }
            return null;
        }

        async search(query, settings = {}, { topK = null } = {}) {
            await this.init();
            if (!this.items.length) {
                return { modeUsed: 'empty', degradedReason: '', hits: [], directResult: null };
            }
            if (!this.index) this.rebuildIndex();

            const k = Math.max(1, Math.min(10, Number(topK || settings.ragTopK) || 4));
            const threshold = Math.max(0.85, Math.min(1, Number(settings.ragDirectThreshold) || 0.96));
            const qStem = QuestionBankEngine.stripStemPrefixes(query?.question || '');
            const qCompact = QuestionBankEngine.compactStem(qStem);
            const qSig = QuestionBankEngine.extractSafetySignature(qStem);
            const qType = QuestionBankEngine.normalizeType(query?.type || '', qStem, query?.options || []);
            const qTypeBucket = /判断/.test(qType) ? 'tf' : /填空/.test(qType) ? 'blank' : /单选|多选/.test(qType) ? 'choice' : '';
            const qOptionEntries = QuestionBankEngine.normalizeOptionEntries(query?.options);
            const qOptionSet = new Set(qOptionEntries.map(o => QuestionBankEngine.canonicalOptionText(o.content)).filter(Boolean));
            const qTokens = QuestionBankEngine.tokenize(`${qStem} ${qOptionEntries.map(o => o.content).join(' ')}`);

            const { docs, idf, avgLen } = this.index;
            const k1 = 1.5;
            const b = 0.75;

            const scored = new Array(this.items.length);
            for (let i = 0; i < this.items.length; i += 1) {
                const item = this.items[i];
                const doc = docs[i];
                let bm25 = 0;
                for (const t of qTokens) {
                    const freq = doc.tf.get(t);
                    if (!freq) continue;
                    const termIdf = idf.get(t) || 0;
                    bm25 += termIdf * ((freq * (k1 + 1)) / (freq + k1 * (1 - b + (b * doc.len) / avgLen)));
                }
                const exact = item.kind === 'question' && Boolean(qCompact) && qCompact === item.compactStem;
                const editSim = exact ? 1 : (item.kind === 'question' && qCompact ? QuestionBankEngine.levenshteinSimilarity(qCompact, item.compactStem) : 0);
                let optionOverlap = 0;
                if (item.kind === 'question' && qOptionSet.size && item.options?.length) {
                    let common = 0;
                    const eSet = new Set(item.options.map(o => QuestionBankEngine.canonicalOptionText(o.text)).filter(Boolean));
                    for (const t of qOptionSet) if (eSet.has(t)) common += 1;
                    optionOverlap = common / Math.max(qOptionSet.size, eSet.size, 1);
                }
                const eTypeBucket = /判断/.test(item.type) ? 'tf' : /填空/.test(item.type) ? 'blank' : /单选|多选/.test(item.type) ? 'choice' : '';
                const typeCompatible = !qTypeBucket || !eTypeBucket || qTypeBucket === eTypeBucket;
                const safetyMatch = item.safetySig === qSig;
                let directEligible = false;
                let directRejectReason = '';
                if (item.kind !== 'question' || !item.answerNormalized) {
                    directRejectReason = '无标准答案';
                } else if (!typeCompatible) {
                    directRejectReason = `题型不一致(${eTypeBucket}!=${qTypeBucket})`;
                } else if (exact) {
                    directEligible = true;
                } else if (!safetyMatch) {
                    directRejectReason = '否定词/数值/术语不一致';
                } else if (eTypeBucket === 'choice' && editSim >= threshold && optionOverlap >= 0.99 && Math.abs(qCompact.length - item.compactStem.length) <= 2) {
                    directEligible = true;
                } else {
                    directRejectReason = '非完全一致原题';
                }
                scored[i] = {
                    idx: i,
                    entry: item,
                    bm25,
                    vectorScore: null,
                    rrfScore: 0,
                    exact,
                    editSim,
                    optionOverlap,
                    typeCompatible,
                    safetyMatch,
                    directEligible,
                    directRejectReason,
                };
            }

            let modeUsed = 'lexical';
            let degradedReason = '';
            const wantHybrid = (settings.ragMode || 'hybrid') === 'hybrid' && Boolean(settings.ragEmbedEnabled);
            const sig = QuestionBankEngine.embeddingSignature(settings);
            const hasVectors = wantHybrid && this.items.some(item => {
                const rec = this.vectors.get(item.id);
                return rec && rec.sig === sig && rec.vec?.length;
            });

            if (wantHybrid && !hasVectors) {
                degradedReason = '已开启 Embedding，但尚未为当前题库建立向量索引，已自动回退纯 BM25';
            } else if (hasVectors) {
                // 若已经存在完全精确命中且开启了直填，直接跳过网络 embedding 省延迟
                const earlyExact = scored.find(s => s.exact && s.directEligible && s.entry.verified) || scored.find(s => s.exact && s.directEligible);
                const earlyDirect = earlyExact ? this.tryDirectMatch(query, earlyExact, settings) : null;
                if (!earlyDirect) {
                    try {
                        const qText = `${qStem}${qOptionEntries.length ? ` 选项：${qOptionEntries.map(o => o.content).join(' ')}` : ''}`;
                        const [qVec] = await this.requestEmbeddings([qText], settings, { isQuery: true, timeoutMs: 8000 });
                        for (const s of scored) {
                            const rec = this.vectors.get(s.entry.id);
                            if (rec && rec.sig === sig && rec.vec?.length === qVec.length) {
                                s.vectorScore = QuestionBankEngine.dotProduct(qVec, rec.vec);
                            }
                        }
                        modeUsed = 'hybrid';
                    } catch (error) {
                        degradedReason = `${error?.message || 'Embedding 调用失败'}，已回退纯 BM25`;
                    }
                }
            }

            const rrfK = 60;
            const lexRanked = scored.slice().sort((a, b) => (b.bm25 + (b.exact ? 1000 : 0) + (b.typeCompatible ? 0.5 : 0)) - (a.bm25 + (a.exact ? 1000 : 0) + (a.typeCompatible ? 0.5 : 0)));
            lexRanked.forEach((s, rank) => {
                s.rankLex = rank + 1;
                s.rrfScore += (modeUsed === 'hybrid' ? 0.55 : 1.0) / (rrfK + s.rankLex);
            });

            if (modeUsed === 'hybrid') {
                const vecRanked = scored.filter(s => s.vectorScore !== null).sort((a, b) => b.vectorScore - a.vectorScore);
                vecRanked.forEach((s, rank) => {
                    s.rankVec = rank + 1;
                    s.rrfScore += 0.45 / (rrfK + s.rankVec);
                });
            }

            scored.forEach(s => {
                if (s.exact && s.typeCompatible) s.rrfScore += 2.0 + (s.entry.verified ? 0.2 : 0);
                else if (s.exact) s.rrfScore += 0.8;
                else if (s.editSim >= 0.88 && s.typeCompatible) s.rrfScore += 0.15 * s.editSim;
                if (s.optionOverlap >= 0.75) s.rrfScore += 0.08;
            });

            scored.sort((a, b) => b.rrfScore - a.rrfScore);
            const hits = scored.slice(0, k).filter(s => s.bm25 > 0.05 || (s.vectorScore ?? 0) > 0.35 || s.exact || s.editSim >= 0.6);

            let directResult = null;
            for (const hit of hits) {
                if (!hit.directEligible) continue;
                const matched = this.tryDirectMatch(query, hit, settings);
                if (matched) {
                    directResult = matched;
                    modeUsed = 'direct';
                    break;
                }
            }

            return { modeUsed, degradedReason, hits, directResult };
        }

        formatRagContext(hits = [], settings = {}) {
            if (!hits.length) return '';
            const includeAnalysis = settings.ragIncludeAnalysis !== false;
            const blocks = hits.map((hit, idx) => {
                const e = hit.entry;
                const tag = hit.exact
                    ? '原题精确匹配'
                    : (hit.vectorScore !== null
                        ? `混合相关 · 语义${hit.vectorScore.toFixed(2)}`
                        : `字面相关 · 相似度${hit.editSim.toFixed(2)}`);
                if (e.kind === 'note') {
                    return `[参考${idx + 1} | ${tag} | 笔记：${e.question}]\n${(e.noteText || '').slice(0, 600)}`;
                }
                const verifiedTag = e.verified ? ' [官方已核]' : '';
                const lines = [`[参考${idx + 1} | ${tag} | ${e.type || '题目'}${verifiedTag}] ${e.question}`];
                if (e.options?.length) {
                    lines.push(`原选项：${e.options.map(o => `${o.letter}.${o.text}`).join(' / ')}`);
                }
                if (e.answerNormalized) {
                    let ansText = e.answerTexts?.length && (e.type === '单选题' || e.type === '多选题')
                        ? `${e.answerTexts.join('；')}（原卷字母：${e.answerLetters.join(',')}，请勿直接照抄字母，务必按文字匹配当前页面选项）`
                        : (e.answerRaw || e.answerNormalized);
                    if (e.type === '填空题' && Array.isArray(e.blankLiterals) && e.blankLiterals.some(Boolean)) {
                        ansText += '（用反引号 `...` 框起的空必须逐字原样写全，不要拆分或改写其中的“或”字或括号，也不要输出反引号本身）';
                    }
                    lines.push(`参考答案：${ansText}`);
                }
                if (includeAnalysis && e.analysis) {
                    lines.push(`解析：${e.analysis.slice(0, 260)}`);
                }
                return lines.join('\n');
            });

            return [
                '【参考题库（仅供辅助核对）】',
                '注意：1) 若参考题与当前题存在哪怕一字之差（如“不/非/无/未”、数值、“>”/“<”、“转染/转导”、“同裂/同尾”等），必须严格以当前题干为准独立作答，切勿照抄；2) 考试选项可能已乱序，务必根据参考答案的【文字内容】匹配当前题目的正确选项字母。',
                ...blocks,
                '【参考题库结束】',
            ].join('\n\n');
        }

        buildPrefixContext(settings = {}) {
            if (!this.items.length) return '';
            const maxChars = Math.max(4000, Math.min(120000, Number(settings.ragPrefixMaxChars) || 24000));
            const includeAnalysis = settings.ragIncludeAnalysis !== false;
            const header = '以下是用户导入的完整参考题库/笔记（请利用它们辅助作答，但注意：① 若考题与题库有一字之差，如否定词、数值、符号或相近术语，务必以当前考题为准独立判断；② 网考选项可能乱序，务必按答案文字内容匹配当前页面选项字母；③ 填空题答案中用反引号 `...` 框起的内容必须逐字原样写全，不含反引号，切勿拆分其中的“或”字）：\n\n';
            let body = '';
            const rawCombined = this.files.map(f => f.rawText || '').filter(Boolean).join('\n\n---\n\n');
            if (rawCombined && rawCombined.length + header.length <= maxChars) {
                body = rawCombined;
            } else {
                const lines = [];
                let used = header.length;
                for (let i = 0; i < this.items.length; i += 1) {
                    const e = this.items[i];
                    let entryText = '';
                    if (e.kind === 'note') {
                        entryText = `[笔记 ${e.question}] ${e.noteText || ''}`;
                    } else {
                        const ans = e.answerTexts?.length && (e.type === '单选题' || e.type === '多选题')
                            ? e.answerTexts.join('；')
                            : (e.type === '填空题' && e.blankAnswers?.length && e.blankLiterals?.some(Boolean)
                                ? e.blankAnswers.map((v, idx) => (e.blankLiterals[idx] ? `\`${v}\`` : v)).join(' | ')
                                : (e.answerNormalized || '无答案'));
                        entryText = `${i + 1}. [${e.type || '题'}] ${e.question} => ${ans}${includeAnalysis && e.analysis ? `（${e.analysis.slice(0, 120)}）` : ''}`;
                    }
                    if (used + entryText.length + 1 > maxChars) {
                        lines.push(`...（已达前缀上限 ${maxChars} 字符，其余 ${this.items.length - i} 条未放入）`);
                        break;
                    }
                    lines.push(entryText);
                    used += entryText.length + 1;
                }
                body = lines.join('\n');
            }
            return `${header}${body}`;
        }
    }

    class AIClient {
        constructor(settingsStore, questionBank = null) {
            this.settingsStore = settingsStore;
            this.questionBank = questionBank;
        }

        getSettings() {
            return this.settingsStore.load();
        }

        resolveImageMode(value) {
            const mode = normalizeText(value || 'auto').toLowerCase();
            const aliases = {
                off: 'text',
                none: 'text',
                textonly: 'text',
                text: 'text',
                auto: 'auto',
                vision: 'vision',
                multimodal: 'vision',
                ocr: 'ocr',
                'ocr-vision': 'ocr-vision',
                ocrvision: 'ocr-vision',
                both: 'ocr-vision',
            };
            return aliases[mode] || 'auto';
        }

        normalizeImageList(images = []) {
            const result = [];
            const seen = new Set();
            for (const value of Array.isArray(images) ? images : [images]) {
                const url = normalizeText(value);
                if (!url || seen.has(url)) continue;
                seen.add(url);
                result.push(url);
            }
            return result;
        }

        supportsLocalOcr() {
            return typeof window !== 'undefined' &&
                typeof window.TextDetector === 'function' &&
                typeof createImageBitmap === 'function';
        }

        visionCacheKey(provider) {
            return `${normalizeText(provider?.url)}|${normalizeText(provider?.model)}`;
        }

        loadVisionCache() {
            try {
                const cache = JSON.parse(localStorage.getItem(APP.visionCacheKey) || '{}');
                return cache && typeof cache === 'object' ? cache : {};
            } catch {
                return {};
            }
        }

        getVisionCache(provider) {
            const cache = this.loadVisionCache();
            const entry = cache[this.visionCacheKey(provider)];
            if (!entry || Date.now() - Number(entry.at || 0) > 7 * 24 * 60 * 60 * 1000) return null;
            return entry;
        }

        setVisionCache(provider, capable, message = '') {
            try {
                const cache = this.loadVisionCache();
                cache[this.visionCacheKey(provider)] = {
                    capable: Boolean(capable),
                    message: normalizeText(message).slice(0, 240),
                    at: Date.now(),
                };
                localStorage.setItem(APP.visionCacheKey, JSON.stringify(cache));
            } catch (error) {
                console.debug('[CXAE] 保存视觉能力缓存失败。', error);
            }
        }

        isAgnesProvider(provider) {
            const model = normalizeText(provider?.model).toLowerCase();
            const url = normalizeText(provider?.url).toLowerCase();
            return /agnes-ai\.com|apihub\.agnes-ai\.com/i.test(url) || /^agnes-[\w.-]*flash$/i.test(model);
        }

        isLikelyVisionModel(provider) {
            const model = normalizeText(provider?.model).toLowerCase();
            const url = normalizeText(provider?.url).toLowerCase();
            if (provider?.isOfficialDeepSeek) return false;
            if (this.isAgnesProvider(provider)) return true;
            if (/vision|vl|qwen\d*(?:\.\d+)?-vl|qwen.*vl|qwen3\.6|qwen3\.8|qwen4|inkling|minicpm-?v|ornith|gemma\s*4|tiel|gpt-4o|gpt-4\.1|gpt-[5-9]|gemini|claude|pixtral|llava|glm-[45]v|glm-.*v|glm-5\.3-flash|hunyuan-vision|hy4|kimi-k3|doubao|seed|minimax/i.test(model)) return true;
            if (/openai|azure|dashscope|bigmodel|siliconflow|volcengine|ark|googleapis|anthropic|moonshot|openrouter|minimax|hunyuan|agnes/i.test(url)) return true;
            return false;
        }

        shouldTryVision(provider, mode) {
            if (mode === 'vision' || mode === 'ocr-vision') return true;
            if (mode !== 'auto') return false;
            const cached = this.getVisionCache(provider);
            if (cached?.capable === true) return true;
            if (cached?.capable === false) return false;
            return this.isLikelyVisionModel(provider);
        }

        isVisionUnsupportedError(error) {
            const message = normalizeText(error?.message || error).toLowerCase();
            return /image|vision|multi.?modal|multimodal|image_url|base64|content.*array|invalid.*content|unsupported|not support|400|request parameter/i.test(message);
        }

        dataUrlToBlob(dataUrl) {
            const match = String(dataUrl || '').match(/^data:([^;,]+)?(;base64)?,(.*)$/i);
            if (!match) throw new Error('图片 data URL 格式无效');
            const mime = match[1] || 'application/octet-stream';
            const isBase64 = Boolean(match[2]);
            const raw = isBase64 ? atob(match[3]) : decodeURIComponent(match[3]);
            const bytes = new Uint8Array(raw.length);
            for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
            return new Blob([bytes], { type: mime });
        }

        async fetchImageBlob(url) {
            const source = normalizeText(url);
            if (!source) throw new Error('图片地址为空');
            if (/^data:/i.test(source)) return this.dataUrlToBlob(source);

            const absolute = (() => {
                try { return new URL(source, location.href).href; } catch { return source; }
            })();

            if (typeof GM_xmlhttpRequest !== 'undefined') {
                return new Promise((resolve, reject) => {
                    GM_xmlhttpRequest({
                        method: 'GET',
                        url: absolute,
                        responseType: 'blob',
                        anonymous: false,
                        onload(response) {
                            const status = Number(response.status) || 0;
                            if (status < 200 || status >= 300) {
                                reject(new Error(`图片下载失败（${status || '网络错误'}）`));
                                return;
                            }
                            const blob = response.response;
                            if (blob instanceof Blob) {
                                resolve(blob);
                                return;
                            }
                            reject(new Error('图片响应不是 Blob'));
                        },
                        onerror() { reject(new Error('图片网络请求失败')); },
                        ontimeout() { reject(new Error('图片下载超时')); },
                        timeout: 20000,
                    });
                });
            }

            const response = await fetch(absolute, { credentials: 'include' });
            if (!response.ok) throw new Error(`图片下载失败（${response.status}）`);
            return response.blob();
        }

        blobToDataUrl(blob) {
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result || ''));
                reader.onerror = () => reject(new Error('图片转 base64 失败'));
                reader.readAsDataURL(blob);
            });
        }

        async compressImageBlob(blob, maxBytes = 2097152) {
            if (!(blob instanceof Blob)) throw new Error('图片数据无效');
            if (!blob.type || !/^image\//i.test(blob.type)) return blob;
            if (blob.size <= maxBytes) return blob;
            if (typeof document === 'undefined' || typeof URL === 'undefined') return blob;

            const objectUrl = URL.createObjectURL(blob);
            try {
                const image = await new Promise((resolve, reject) => {
                    const img = new Image();
                    img.onload = () => resolve(img);
                    img.onerror = () => reject(new Error('图片压缩加载失败'));
                    img.src = objectUrl;
                });
                const maxSide = 1280;
                const ratio = Math.min(1, maxSide / Math.max(image.naturalWidth || image.width || maxSide, image.naturalHeight || image.height || maxSide));
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round((image.naturalWidth || image.width || maxSide) * ratio));
                canvas.height = Math.max(1, Math.round((image.naturalHeight || image.height || maxSide) * ratio));
                const context = canvas.getContext('2d');
                if (!context) return blob;
                context.drawImage(image, 0, 0, canvas.width, canvas.height);
                const compressed = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.72));
                return compressed instanceof Blob && compressed.size < blob.size ? compressed : blob;
            } catch (error) {
                console.debug('[CXAE] 图片压缩失败，使用原图。', error);
                return blob;
            } finally {
                URL.revokeObjectURL(objectUrl);
            }
        }

        async imageUrlToDataUrl(url, maxBytes = 2097152) {
            const blob = await this.fetchImageBlob(url);
            const compressed = await this.compressImageBlob(blob, maxBytes);
            if (compressed.size > Math.max(maxBytes * 1.8, maxBytes + 512000)) {
                throw new Error(`图片过大（${Math.round(compressed.size / 1024)}KB），请调大图片大小限制或减少图片数量`);
            }
            return this.blobToDataUrl(compressed);
        }

        resolveImageSendMode(value) {
            const mode = normalizeText(value || 'auto').toLowerCase();
            const aliases = {
                auto: 'auto',
                base64: 'base64',
                dataurl: 'base64',
                data: 'base64',
                url: 'url',
                link: 'url',
            };
            return aliases[mode] || 'auto';
        }

        resolveImageUrl(url) {
            const source = normalizeText(url);
            if (!source) return '';
            if (/^data:/i.test(source)) return source;
            try { return new URL(source, location.href).href; } catch { return source; }
        }

        getVisionTransportStrategies(provider, settings = this.getSettings()) {
            const mode = this.resolveImageSendMode(settings.imageSendMode);
            if (mode === 'base64') return ['base64'];
            if (mode === 'url') return ['url'];
            // 登录态/防盗链图片直接给模型 URL 经常 403；自动模式优先 Base64，再用 URL 兜底。
            return ['base64', 'url'];
        }

        prepareVisionImageUrls(images, settings = this.getSettings()) {
            const maxCount = clampNumber(settings.imageMaxCount, 1, 8, 3);
            const selected = this.normalizeImageList(images).slice(0, maxCount).map(url => this.resolveImageUrl(url)).filter(Boolean);
            return {
                urls: selected,
                errors: [],
                truncated: this.normalizeImageList(images).length > maxCount,
            };
        }

        async prepareVisionImages(images, settings = this.getSettings()) {
            const maxCount = clampNumber(settings.imageMaxCount, 1, 8, 3);
            const maxBytes = clampNumber(settings.imageMaxBytes, 256 * 1024, 8 * 1024 * 1024, 2 * 1024 * 1024);
            const selected = this.normalizeImageList(images).slice(0, maxCount);
            const dataUrls = [];
            const errors = [];

            for (const image of selected) {
                try {
                    dataUrls.push(await this.imageUrlToDataUrl(image, maxBytes));
                } catch (error) {
                    errors.push(`${image.slice(0, 80)}：${error?.message || error}`);
                    console.warn('[CXAE] 图片准备失败。', image, error);
                }
            }

            return { dataUrls, errors, truncated: this.normalizeImageList(images).length > maxCount };
        }

        async prepareVisionInputs(images, provider, settings = this.getSettings(), strategy = 'base64') {
            if (strategy === 'url') {
                const prepared = this.prepareVisionImageUrls(images, settings);
                return { sources: prepared.urls, errors: prepared.errors, truncated: prepared.truncated, strategy: 'url' };
            }
            const prepared = await this.prepareVisionImages(images, settings);
            return { sources: prepared.dataUrls, errors: prepared.errors, truncated: prepared.truncated, strategy: 'base64' };
        }

        async collectLocalOcrText(images, settings = this.getSettings()) {
            const selected = this.normalizeImageList(images).slice(0, clampNumber(settings.imageMaxCount, 1, 8, 3));
            if (!selected.length) return { text: '', warnings: [] };
            if (!this.supportsLocalOcr()) {
                return { text: '', warnings: ['当前浏览器不支持本地 OCR（TextDetector），可切换为“多模态识图”或使用支持视觉的模型。'] };
            }

            const warnings = [];
            const blocks = [];
            for (let index = 0; index < selected.length; index += 1) {
                let bitmap = null;
                try {
                    const blob = await this.fetchImageBlob(selected[index]);
                    bitmap = await createImageBitmap(blob);
                    const detector = new window.TextDetector();
                    const detections = await detector.detect(bitmap);
                    const text = detections
                        .map(item => normalizeText(item.rawValue || item.text || ''))
                        .filter(Boolean)
                        .join('\n');
                    if (text) blocks.push(`图${index + 1} OCR：\n${text}`);
                    else warnings.push(`图${index + 1} 未识别到文字`);
                } catch (error) {
                    warnings.push(`图${index + 1} OCR 失败：${error?.message || error}`);
                    console.warn('[CXAE] OCR 失败。', selected[index], error);
                } finally {
                    try { bitmap?.close?.(); } catch {}
                }
            }
            return { text: blocks.join('\n\n'), warnings };
        }

        buildVisionUserContent(prompt, imageDataUrls) {
            return [
                { type: 'text', text: prompt },
                ...imageDataUrls.map(url => ({
                    type: 'image_url',
                    image_url: { url, detail: 'auto' },
                })),
            ];
        }

        buildPromptDetails({ type, question, options, imageOcrText = '', imageCount = 0, ragContext = '' }) {
            const optionEntries = Array.isArray(options)
                ? options.map((opt, i) => {
                    const rawText = normalizeText(opt);
                    const prefixMatch = rawText.match(/^([A-H\uFF21-\uFF28])\s*[.\u3001\uFF0E:\uFF1A)\uFF09]\s*(.*)$/);
                    const rawLetter = prefixMatch?.[1]
                        ? prefixMatch[1].replace(/[\uFF21-\uFF28]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)).toUpperCase()
                        : (i < 8 ? String.fromCharCode(65 + i) : '');
                    const content = prefixMatch ? normalizeText(prefixMatch[2]) : rawText;
                    const promptLetter = i < 8 ? String.fromCharCode(65 + i) : rawLetter;
                    return { promptLetter, rawLetter, content, raw: rawText };
                })
                : [];
            const optionsText = optionEntries.length
                ? optionEntries.map(entry => `  ${entry.promptLetter}. ${entry.content}`).join('\n')
                : '（无选项）';

            let typeInstruction = '';
            const cleanType = normalizeText(type || '');
            if (/单选/.test(cleanType)) {
                typeInstruction = '这是单选题，只返回唯一正确选项字母，例如：A';
            } else if (/多选/.test(cleanType)) {
                typeInstruction = '这是多选题，只返回所有正确选项字母，用英文逗号分隔，例如：A,C';
            } else if (/判断/.test(cleanType)) {
                typeInstruction = '这是判断题，只返回“对”或“错”。';
            } else if (/填空/.test(cleanType)) {
                typeInstruction = '这是填空题，只返回答案；多个空用 | 分隔。';
            } else if (/简答|论述|问答|名词解释|解释题|材料分析|案例分析|翻译|写作|计算题/.test(cleanType)) {
                typeInstruction = '这是简答题，只返回简明、准确的答案正文。';
            } else {
                typeInstruction = '请判断题型并只返回答案本身：单选返回一个字母，多选返回逗号分隔字母，判断返回“对”或“错”，填空多空用 | 分隔。';
            }

            const imageHint = imageCount > 0
                ? `\n\n图片：本题包含 ${imageCount} 张图片。请结合图片内容作答；如果下方有 OCR 内容，也要一起参考。`
                : '';
            const ocrBlock = normalizeText(imageOcrText)
                ? `\n\n图片OCR内容：\n${imageOcrText}`
                : '';
            const ragBlock = normalizeText(ragContext)
                ? `${ragContext}\n\n`
                : '';

            const prompt = `${ragBlock}${typeInstruction}
不要解释，不要复述题目，不要使用 Markdown，不要输出 JSON。

题目：${question}${imageHint}${ocrBlock}

选项：
${optionsText}`;
            return { prompt, optionEntries };
        }

        buildPrompt(params) {
            return this.buildPromptDetails(params).prompt;
        }

        resolveChoiceResult(result, optionEntries = [], type = '') {
            if (!result || !optionEntries.length) return result;
            const cleanType = normalizeText(type || '');
            if (/填空|简答|论述|问答|名词解释|解释题|材料分析|案例分析|翻译|写作|计算题/.test(cleanType)) {
                return result;
            }
            const answerText = normalizeText(result.answer || '')
                .replace(/[\uFF21-\uFF28]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
                .toUpperCase();
            if (!answerText) return result;

            let promptLetters = [];
            if (/^[A-H](?:\s*[,，、;；\s]\s*[A-H])*$/.test(answerText)) {
                promptLetters = Array.from(new Set(answerText.match(/[A-H]/g) || []));
            } else if (/^[A-H]{2,8}$/.test(answerText)) {
                promptLetters = Array.from(new Set(answerText.split('')));
            } else {
                const startMatch = answerText.match(/^([A-H])\s*[.、．:：)）]\s*/);
                if (startMatch?.[1]) promptLetters = [startMatch[1]];
            }

            if (!promptLetters.length) return result;

            const selectedOptions = promptLetters
                .map(promptLetter => optionEntries.find(entry => entry.promptLetter === promptLetter))
                .filter(Boolean)
                .map(entry => ({
                    letter: entry.rawLetter || entry.promptLetter,
                    content: entry.content,
                }));
            if (!selectedOptions.length) return result;

            return {
                ...result,
                answer: selectedOptions.map(item => item.letter).join(','),
                selectedOptions,
            };
        }

        resolveProviderSettings() {
            const settings = this.getSettings();
            let apiBase = normalizeText(settings.aiApiBase || 'https://api.deepseek.com');
            const apiKey = normalizeText(settings.aiApiKey || '');
            let model = normalizeText(settings.aiModel || 'deepseek-v4-flash');
            const aiThinkingEnabled = Boolean(settings.aiThinkingEnabled);
            let protocol = normalizeText(settings.aiApiProtocol || 'openai').toLowerCase();
            protocol = protocol === 'anthropic' ? 'anthropic' : 'openai';

            const isLocal = isLocalApiEndpoint(apiBase);
            if (!apiKey && !isLocal) throw new Error('未配置 AI API Key，请在设置中填写');
            if (!/^https?:\/\//i.test(apiBase)) throw new Error('AI API 地址格式不正确');

            let parsed;
            try {
                parsed = new URL(apiBase);
            } catch {
                throw new Error('AI API 地址格式不正确');
            }

            const hostname = parsed.hostname.toLowerCase();
            let isOfficialDeepSeek = hostname === 'api.deepseek.com';
            const path = parsed.pathname.replace(/\/+$/, '');

            // 容错：常见 OpenAI-compatible 服务以及本地推理/网关地址如果少填了 /v1，自动补齐。
            if (/dashscope\.aliyuncs\.com$/i.test(hostname) && /\/compatible-mode$/i.test(path)) {
                parsed.pathname = `${path}/v1`;
                apiBase = parsed.toString().replace(/\/+$/, '');
            } else if (/(?:api\.)?moonshot\.(?:cn|ai)$|api\.openai\.com$|api\.minimax\.io$|apihub\.agnes-ai\.com$|api\.hunyuan\.cloud\.tencent\.com$/i.test(hostname) && !/\/v1$/i.test(path) && !/\/chat\/completions$/i.test(path)) {
                parsed.pathname = `${path || ''}/v1`.replace(/\/+/g, '/');
                apiBase = parsed.toString().replace(/\/+$/, '');
            } else if (isLocal && protocol === 'openai' && !path) {
                parsed.pathname = '/v1';
                apiBase = parsed.toString().replace(/\/+$/, '');
            }

            if (isOfficialDeepSeek) {
                apiBase = apiBase.replace(/\/v1\/?$/i, '');
                if (model === 'deepseek-chat') model = 'deepseek-v4-flash';
                if (model === 'deepseek-reasoner') model = 'deepseek-v4-pro';
            }

            const normalizedBase = apiBase.replace(/\/+$/, '');
            let url = '';
            if (protocol === 'anthropic') {
                url = /\/messages$/i.test(normalizedBase) ? normalizedBase : `${normalizedBase}/messages`;
            } else {
                url = /\/chat\/completions$/i.test(normalizedBase)
                    ? normalizedBase
                    : `${normalizedBase}/chat/completions`;
            }

            return { apiKey, model, url, apiBase: normalizedBase, protocol, isOfficialDeepSeek, isLocal, aiThinkingEnabled };
        }

        getProviderTemperature(provider) {
            const model = normalizeText(provider?.model || '').toLowerCase();
            const url = normalizeText(provider?.url || '').toLowerCase();
            // Kimi K2 系列部分接口严格要求 temperature=1。
            if (/kimi-k[2-9]/i.test(model) || (/moonshot|kimi/i.test(url) && /k[2-9]/i.test(model))) return 1;
            return 0.1;
        }

        isOpenAiReasoningModel(provider) {
            const model = normalizeText(provider?.model || '').toLowerCase();
            return /^(?:o\d|gpt-[5-9])/i.test(model) && /api\.openai\.com$/i.test(this.getProviderHost(provider));
        }

        // OpenAI 官方 GPT-5 及以后的推理模型（含 GPT-6 系列）不接受 max_tokens 和非默认 temperature。
        applyOpenAiReasoningModelCompat(payload, provider) {
            if (!this.isOpenAiReasoningModel(provider)) return false;
            if (payload.max_tokens != null) {
                payload.max_completion_tokens = payload.max_tokens;
                delete payload.max_tokens;
            }
            delete payload.temperature;
            return true;
        }

        getProviderHost(provider) {
            try {
                return new URL(provider?.apiBase || provider?.url || '').hostname.toLowerCase();
            } catch {
                return '';
            }
        }

        isLikelyReasoningModel(model = '') {
            const text = normalizeText(model).toLowerCase();
            return /(^o\d|^o[1-9]|gpt-[5-9]|gpt-oss|reason|thinking|think|qwq|qvq|qwen3|qwen4|inkling|deepseek-r1|deepseek-v\d|deepseek-flash|kimi-k[2-9]|glm-4\.5|glm-4\.7|glm-5|minimax-m[2-9]|claude-(?:opus|sonnet|fable)-[4-9]|gemini-[3-9]|hy[3-9]|doubao.*thinking|seed.*thinking|doubao-seed-2)/i.test(text);
        }

        applyThinkingControlToPayload(payload, provider) {
            const applied = [];
            const add = (key, value) => {
                payload[key] = value;
                applied.push(key);
            };
            const bumpMaxTokens = (minimum = 4096) => {
                const current = Number(payload.max_tokens || payload.max_completion_tokens || 0);
                if (payload.max_completion_tokens != null) {
                    payload.max_completion_tokens = Math.max(current, minimum);
                } else {
                    payload.max_tokens = Math.max(current || 2048, minimum);
                }
            };

            const enabled = Boolean(provider?.aiThinkingEnabled);
            const model = normalizeText(provider?.model || '').toLowerCase();
            const host = this.getProviderHost(provider);
            const baseOrUrl = normalizeText(`${provider?.apiBase || ''} ${provider?.url || ''}`).toLowerCase();

            // Anthropic 官方 Messages API：打开时显式启用 extended thinking；关闭时不发送 thinking 字段。
            if (provider?.protocol === 'anthropic') {
                if (enabled) {
                    add('thinking', { type: 'enabled', budget_tokens: 1024 });
                    bumpMaxTokens(4096);
                }
                return applied;
            }

            // DeepSeek 官方 V4：支持 enabled / disabled 两种显式模式。
            if (provider?.isOfficialDeepSeek && /^deepseek-v4-/i.test(model)) {
                add('thinking', { type: enabled ? 'enabled' : 'disabled' });
                if (enabled) bumpMaxTokens(4096);
                return applied;
            }

            // 本地 PolyStrata 引擎及 Magpie 本地网关：使用标准 reasoning_effort 控制（none 关闭 / medium 开启）。
            if (provider?.isLocal || /^(?:polystrata|workbuddy)\//i.test(model) || /^(?:qwen4-|inkling-)/i.test(model)) {
                add('reasoning_effort', enabled ? 'medium' : 'none');
                if (enabled) bumpMaxTokens(4096);
                return applied;
            }

            // 阿里百炼 / 千问 OpenAI-compatible：enable_thinking 是顶层扩展参数。
            if (/dashscope\.aliyuncs\.com|maas\.aliyuncs\.com/i.test(host) || /\b(qwen|qwq|qvq)\b/i.test(model)) {
                add('enable_thinking', enabled);
                if (enabled && /(qwen3|qwq|qvq|kimi-k2|glm|deepseek)/i.test(model)) {
                    add('thinking_budget', 1024);
                    bumpMaxTokens(4096);
                }
                return applied;
            }

            // MiniMax OpenAI-compatible：M3 使用 thinking.type 控制，adaptive 等同打开。
            if (/minimax/i.test(host) || /minimax-m[2-9]/i.test(model)) {
                add('thinking', { type: enabled ? 'adaptive' : 'disabled' });
                if (enabled) bumpMaxTokens(4096);
                return applied;
            }

            // 智谱 / Z.ai GLM 系列：GLM 混合思考模型常用 thinking.type 控制。
            if (/bigmodel\.cn|z\.ai|zhipu/i.test(host) || /glm-(4\.5|4\.7|5)/i.test(model)) {
                add('thinking', { type: enabled ? 'enabled' : 'disabled' });
                if (enabled) bumpMaxTokens(4096);
                return applied;
            }

            // 火山方舟 / 豆包思考模型：兼容常见 thinking.type 控制；不支持时会自动去掉参数重试。
            if (/volces\.com|volcengine|ark\.cn/i.test(host) || /doubao|seed.*thinking/i.test(model)) {
                add('thinking', { type: enabled ? 'enabled' : 'disabled' });
                if (enabled) bumpMaxTokens(4096);
                return applied;
            }

            // OpenAI 官方 Chat Completions reasoning 模型：reasoning_effort 控制推理强度。
            if (/api\.openai\.com$/i.test(host) && /^(?:o\d|o[1-9]|gpt-[5-9]|gpt-oss)/i.test(model)) {
                add('reasoning_effort', enabled ? 'medium' : 'low');
                if (enabled) bumpMaxTokens(4096);
                return applied;
            }

            // OpenRouter 等聚合平台：部分模型接受 reasoning 对象；不支持时自动去掉参数重试。
            if (/openrouter/i.test(host) && this.isLikelyReasoningModel(model)) {
                add('reasoning', enabled ? { enabled: true, effort: 'medium' } : { enabled: false });
                if (enabled) bumpMaxTokens(4096);
                return applied;
            }

            return applied;
        }

        removeThinkingControlFromPayload(payload) {
            ['thinking', 'enable_thinking', 'thinking_budget', 'reasoning_effort', 'reasoning'].forEach(key => {
                if (Object.prototype.hasOwnProperty.call(payload, key)) delete payload[key];
            });
        }

        isThinkingControlError(error) {
            const message = normalizeText(error?.message || error || '');
            return /(?:400|422|请求参数|参数|parameter|unsupported|not support|unknown|invalid|extra|thinking|enable_thinking|thinking_budget|reasoning_effort|reasoning)/i.test(message);
        }

        normalizeMessageContent(value) {
            if (typeof value === 'string') return value;
            if (Array.isArray(value)) {
                return value.map(part => {
                    if (typeof part === 'string') return part;
                    return part?.text ?? part?.content ?? part?.value ?? '';
                }).join('');
            }
            if (value && typeof value === 'object') {
                return String(value.text ?? value.content ?? value.value ?? value.answer ?? '');
            }
            return '';
        }

        splitDataUrl(dataUrl) {
            const match = String(dataUrl || '').match(/^data:([^;,]+)?;base64,(.*)$/i);
            if (!match) return null;
            return { mediaType: match[1] || 'image/jpeg', data: match[2] || '' };
        }

        anthropicContentFromOpenAI(content) {
            if (typeof content === 'string') return content;
            if (!Array.isArray(content)) return this.normalizeMessageContent(content);
            const blocks = [];
            for (const part of content) {
                if (typeof part === 'string') {
                    if (normalizeText(part)) blocks.push({ type: 'text', text: part });
                    continue;
                }
                const type = normalizeText(part?.type).toLowerCase();
                if (type === 'text') {
                    const text = String(part?.text ?? part?.content ?? '');
                    if (normalizeText(text)) blocks.push({ type: 'text', text });
                    continue;
                }
                if (type === 'image_url') {
                    const url = normalizeText(part?.image_url?.url || part?.url || '');
                    if (!url) continue;
                    const data = this.splitDataUrl(url);
                    if (data) {
                        blocks.push({
                            type: 'image',
                            source: { type: 'base64', media_type: data.mediaType, data: data.data },
                        });
                    } else {
                        blocks.push({
                            type: 'image',
                            source: { type: 'url', url },
                        });
                    }
                    continue;
                }
                const text = this.normalizeMessageContent(part);
                if (normalizeText(text)) blocks.push({ type: 'text', text });
            }
            return blocks.length ? blocks : '';
        }

        async chatAnthropic(messages, { jsonMode = false } = {}) {
            const provider = this.resolveProviderSettings();
            const systemBlocks = [];
            const convertedMessages = [];
            for (const message of messages || []) {
                const role = normalizeText(message?.role || 'user').toLowerCase();
                if (role === 'system') {
                    const text = this.normalizeMessageContent(message.content);
                    if (text) systemBlocks.push(text);
                    continue;
                }
                convertedMessages.push({
                    role: role === 'assistant' ? 'assistant' : 'user',
                    content: this.anthropicContentFromOpenAI(message?.content),
                });
            }
            if (!convertedMessages.length) throw new Error('Anthropic 请求缺少 messages');
            const payload = {
                model: provider.model,
                messages: convertedMessages,
                max_tokens: 2048,
                temperature: this.getProviderTemperature(provider),
            };
            if (systemBlocks.length) {
                payload.system = systemBlocks.join('\n\n');
            }
            if (jsonMode) {
                payload.system = `${payload.system ? `${payload.system}\n\n` : ''}请以 JSON 对象格式回复。`;
            }

            const describeHttpError = (status, statusText, bodyText = '') => {
                let detail = '';
                try {
                    const parsed = JSON.parse(bodyText || '{}');
                    detail = normalizeText(parsed?.error?.message || parsed?.message || '');
                } catch { /* ignore */ }
                const statusHints = {
                    400: '请求参数或模型配置不正确',
                    401: 'API Key 无效或未授权',
                    402: 'API 账户余额不足',
                    403: '请求被服务端拒绝',
                    404: 'API 地址或模型名称不存在',
                    429: '请求过于频繁，请调大填充间隔',
                    500: 'AI 服务内部错误',
                    503: 'AI 服务暂时繁忙',
                };
                const hint = detail || statusHints[status] || statusText || '未知错误';
                return `API 请求失败（${status || '网络错误'}）：${hint}`;
            };

            const readContent = data => {
                if (data?.error) throw new Error(data.error.message || `API 错误：${JSON.stringify(data.error)}`);
                const content = Array.isArray(data?.content)
                    ? data.content.map(part => part?.text || '').filter(Boolean).join('\n').trim()
                    : normalizeText(data?.content || data?.completion || '');
                if (content) return content;
                throw new Error(`API 返回空内容（模型：${data?.model || provider.model}）`);
            };

            const thinkingFields = this.applyThinkingControlToPayload(payload, provider);

            const requestTimeout = provider?.isLocal ? 180000 : 45000;
            const requestOnce = requestPayload => new Promise((resolve, reject) => {
                const headers = {
                    'Content-Type': 'application/json',
                    'anthropic-version': '2023-06-01',
                };
                if (provider.apiKey) headers['x-api-key'] = provider.apiKey;
                if (typeof GM_xmlhttpRequest === 'undefined') {
                    fetch(provider.url, { method: 'POST', headers, body: JSON.stringify(requestPayload) })
                        .then(async response => {
                            const text = await response.text();
                            if (!response.ok) throw new Error(describeHttpError(response.status, response.statusText, text));
                            return JSON.parse(text);
                        })
                        .then(data => resolve(readContent(data)))
                        .catch(reject);
                    return;
                }
                GM_xmlhttpRequest({
                    method: 'POST',
                    url: provider.url,
                    headers,
                    anonymous: true,
                    data: JSON.stringify(requestPayload),
                    onload(response) {
                        const status = Number(response.status) || 0;
                        if (status < 200 || status >= 300) {
                            reject(new Error(describeHttpError(status, response.statusText, response.responseText)));
                            return;
                        }
                        try {
                            const data = JSON.parse(response.responseText);
                            resolve(readContent(data));
                        } catch (error) {
                            reject(error instanceof Error
                                ? error
                                : new Error(`API 响应解析失败：${response.responseText?.slice(0, 160)}`));
                        }
                    },
                    onerror() { reject(new Error('API 网络请求失败，请检查 API 地址、代理和网络连接')); },
                    ontimeout() { reject(new Error('API 请求超时，请稍后重试或调大答题间隔')); },
                    timeout: requestTimeout,
                });
            });

            try {
                return await requestOnce(payload);
            } catch (error) {
                if (thinkingFields.length && this.isThinkingControlError(error)) {
                    const fallbackPayload = { ...payload };
                    this.removeThinkingControlFromPayload(fallbackPayload);
                    console.warn('[CXAE] 当前模型/接口不接受思考控制参数，已去掉参数重试。', error);
                    return requestOnce(fallbackPayload);
                }
                throw error;
            }
        }

        async chat(messages, { jsonMode = false, retryWithoutJson = true } = {}) {
            const provider = this.resolveProviderSettings();
            if (provider.protocol === 'anthropic') {
                return this.chatAnthropic(messages, { jsonMode });
            }
            const payload = {
                model: provider.model,
                messages,
                temperature: this.getProviderTemperature(provider),
                max_tokens: 2048,
            };
            this.applyOpenAiReasoningModelCompat(payload, provider);

            const thinkingFields = this.applyThinkingControlToPayload(payload, provider);
            if (jsonMode) payload.response_format = { type: 'json_object' };

            const describeHttpError = (status, statusText, bodyText = '') => {
                let detail = '';
                try {
                    const parsed = JSON.parse(bodyText || '{}');
                    detail = normalizeText(parsed?.error?.message || parsed?.message || '');
                } catch { /* ignore */ }
                const statusHints = {
                    400: '请求参数或模型配置不正确',
                    401: 'API Key 无效或未授权',
                    402: 'API 账户余额不足',
                    403: '请求被服务端拒绝',
                    404: 'API 地址或模型名称不存在',
                    429: '请求过于频繁，请调大填充间隔',
                    500: 'AI 服务内部错误',
                    503: 'AI 服务暂时繁忙',
                };
                const hint = detail || statusHints[status] || statusText || '未知错误';
                return `API 请求失败（${status || '网络错误'}）：${hint}`;
            };

            const readContent = data => {
                if (data?.error) throw new Error(data.error.message || `API 错误：${JSON.stringify(data.error)}`);
                const choice = data?.choices?.[0];
                const message = choice?.message || {};
                const content = this.normalizeMessageContent(message.content ?? choice?.text).trim();
                if (content) return content;

                // 兼容思考模型或部分 OpenAI 兼容接口：最终 content 为空时，使用其返回的
                // reasoning_content 作为解析兜底，不在界面展示完整思考文本。
                const reasoning = this.normalizeMessageContent(message.reasoning_content).trim();
                if (reasoning) return reasoning;

                const finishReason = normalizeText(choice?.finish_reason || '');
                console.warn('[CXAE] API 返回空内容', {
                    model: data?.model || provider.model,
                    finishReason,
                    usage: data?.usage || null,
                });
                if (finishReason === 'length') {
                    throw new Error('AI 输出达到长度上限但没有最终答案，请重试');
                }
                if (finishReason === 'content_filter') {
                    throw new Error('AI 回复被内容过滤，未返回答案');
                }
                if (finishReason === 'insufficient_system_resource') {
                    throw new Error('AI 服务资源不足，请稍后重试');
                }
                throw new Error(`API 返回空内容（模型：${data?.model || provider.model}${finishReason ? `，结束原因：${finishReason}` : ''}）`);
            };

            const requestTimeout = provider?.isLocal ? 180000 : 45000;
            const requestOnce = requestPayload => new Promise((resolve, reject) => {
                const headers = {
                    'Content-Type': 'application/json',
                };
                if (provider.apiKey) headers['Authorization'] = `Bearer ${provider.apiKey}`;
                if (typeof GM_xmlhttpRequest === 'undefined') {
                    fetch(provider.url, {
                        method: 'POST',
                        headers,
                        body: JSON.stringify(requestPayload),
                    })
                    .then(async response => {
                        const text = await response.text();
                        if (!response.ok) throw new Error(describeHttpError(response.status, response.statusText, text));
                        try {
                            return JSON.parse(text);
                        } catch {
                            throw new Error(`API 响应不是有效 JSON：${text.slice(0, 160)}`);
                        }
                    })
                    .then(data => resolve(readContent(data)))
                    .catch(reject);
                    return;
                }

                GM_xmlhttpRequest({
                    method: 'POST',
                    url: provider.url,
                    headers,
                    anonymous: true,
                    data: JSON.stringify(requestPayload),
                    onload(response) {
                        const status = Number(response.status) || 0;
                        if (status < 200 || status >= 300) {
                            reject(new Error(describeHttpError(status, response.statusText, response.responseText)));
                            return;
                        }
                        try {
                            const data = JSON.parse(response.responseText);
                            resolve(readContent(data));
                        } catch (error) {
                            reject(error instanceof Error
                                ? error
                                : new Error(`API 响应解析失败：${response.responseText?.slice(0, 160)}`));
                        }
                    },
                    onerror() {
                        reject(new Error(provider?.isLocal
                            ? '本地 AI 网络请求失败，请确认 PolyStrata / Magpie 服务已启动且端口正确'
                            : 'API 网络请求失败，请检查 API 地址、代理和网络连接'));
                    },
                    ontimeout() {
                        reject(new Error('API 请求超时，请稍后重试或调大答题间隔'));
                    },
                    timeout: requestTimeout,
                });
            });

            try {
                return await requestOnce(payload);
            } catch (error) {
                if (thinkingFields.length && this.isThinkingControlError(error)) {
                    const fallbackPayload = { ...payload };
                    this.removeThinkingControlFromPayload(fallbackPayload);
                    console.warn('[CXAE] 当前模型/接口不接受思考控制参数，已去掉参数重试。', error);
                    try {
                        return await requestOnce(fallbackPayload);
                    } catch (fallbackError) {
                        if (jsonMode && retryWithoutJson && /空内容|有效答案|长度上限/i.test(fallbackError?.message || '')) {
                            delete fallbackPayload.response_format;
                            return requestOnce(fallbackPayload);
                        }
                        throw fallbackError;
                    }
                }

                // 部分接口 JSON Output 偶尔会返回空 content。遇到这种情况自动去掉
                // response_format 重试一次，避免整道题直接失败。
                if (jsonMode && retryWithoutJson && /空内容|有效答案|长度上限/i.test(error?.message || '')) {
                    const fallbackPayload = { ...payload };
                    delete fallbackPayload.response_format;
                    return requestOnce(fallbackPayload);
                }
                throw error;
            }
        }

        parseAIResponse(content, expectedType = '') {
            if (!content) return { answer: '', confidence: 0 };
            const text = String(content)
                .replace(/^\s*```(?:json|text)?\s*/i, '')
                .replace(/\s*```\s*$/i, '')
                .trim();
            if (!text) return { answer: '', confidence: 0 };

            const cleanType = normalizeText(expectedType || '');
            const normalizeAnswer = value => {
                if (Array.isArray(value)) {
                    const separator = /填空/.test(cleanType) ? '|' : ',';
                    return value.map(normalizeText).filter(Boolean).join(separator);
                }
                if (value && typeof value === 'object') {
                    const nested = value.answer ?? value.answers ?? value.value ?? value.content ?? '';
                    return normalizeAnswer(nested);
                }
                return normalizeText(value ?? '');
            };

            const candidates = [text];
            const firstBrace = text.indexOf('{');
            const lastBrace = text.lastIndexOf('}');
            if (firstBrace >= 0 && lastBrace > firstBrace) {
                candidates.push(text.slice(firstBrace, lastBrace + 1));
            }

            for (const candidate of candidates) {
                try {
                    const parsed = JSON.parse(candidate);
                    const answer = normalizeAnswer(
                        Array.isArray(parsed) ? parsed : (parsed?.answer ?? parsed?.answers ?? parsed?.result ?? parsed?.response)
                    );
                    if (answer) {
                        return {
                            answer,
                            confidence: Math.max(0, Math.min(1, Number(parsed?.confidence) || 0)),
                        };
                    }
                } catch { /* 尝试后续回退 */ }
            }

            const answerField = text.match(/["']?(?:answer|答案)["']?\s*[:：]\s*["']?([^"'\n}]+)["']?/i);
            if (answerField?.[1]) {
                return { answer: normalizeText(answerField[1]), confidence: 0.5 };
            }

            const lines = text.split('\n').map(normalizeText).filter(Boolean);
            // 优先从末尾寻找最终答案，兼容带有少量解释或 reasoning_content 的接口。
            for (const line of lines.slice().reverse()) {
                const cleaned = line
                    .replace(/^[-*#>\s]+/, '')
                    .replace(/^(?:最终答案|正确答案|答案|answer)\s*[:：]\s*/i, '')
                    .replace(/^(?:选项)\s*/i, '')
                    .replace(/^(?:["'])|(?:["'])$/g, '')
                    .replace(/[。.!！]+$/, '')
                    .trim();

                if (/^[A-HＡ-Ｈ](?:\s*[,，、\s]\s*[A-HＡ-Ｈ])*$/.test(cleaned) || /^[A-HＡ-Ｈ]{1,8}$/.test(cleaned)) {
                    const answer = cleaned
                        .replace(/[Ａ-Ｈ]/g, character => String.fromCharCode(character.charCodeAt(0) - 0xFEE0))
                        .replace(/[，、\s]+/g, ',');
                    return { answer, confidence: 0.5 };
                }
                if (/^(对|错|正确|错误|對|錯|正確|錯誤|是|否)$/.test(cleaned)) {
                    return { answer: cleaned, confidence: 0.5 };
                }
            }

            if (/多选/.test(cleanType)) {
                const lineLetters = lines
                    .map(line => line.replace(/[Ａ-Ｈ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)).match(/^([A-H])\s*[.、．:：)）]\s*\S+/)?.[1])
                    .filter(Boolean);
                if (lineLetters.length >= 2) {
                    return { answer: Array.from(new Set(lineLetters)).join(','), confidence: 0.45 };
                }
            }
            if (/单选/.test(cleanType)) {
                const explicitMatches = Array.from(text.matchAll(/(?:最终答案|正确答案|正確答案|答案|answer|选|选项)\s*[:：为是]?\s*([A-H])(?=$|[\s.、．,，。!！)）])/gi));
                if (explicitMatches.length) {
                    return { answer: explicitMatches[explicitMatches.length - 1][1].toUpperCase(), confidence: 0.45 };
                }
                const match = text.match(/(?:^|\n)\s*([A-H])\s*[.、．:：)）]/i) || text.match(/\b([A-H])\b(?!\s*[,，、]\s*[A-H])/i);
                if (match?.[1]) return { answer: match[1].toUpperCase(), confidence: 0.4 };
            }
            if (/多选/.test(cleanType)) {
                const match = text.match(/(?:最终答案|正确答案|正確答案|答案|answer|选项)?\s*[:：为是]?\s*([A-H](?:\s*[,，、\s]\s*[A-H])+)/i);
                if (match?.[1]) {
                    return { answer: match[1].replace(/[，、\s]+/g, ',').toUpperCase(), confidence: 0.4 };
                }
            }
            if (/判断/.test(cleanType)) {
                const matches = Array.from(text.matchAll(/(?:^|[：:\s])(对|错|正确|错误|對|錯|正確|錯誤)(?=$|[。.!！\s])/g));
                if (matches.length) return { answer: matches[matches.length - 1][1], confidence: 0.4 };
            }

            // 简答、填空等文本题保留模型正文；选择题不把解释性长文本误当答案。
            if (!/单选|多选|判断/.test(cleanType) && text.length <= 2000) {
                return { answer: text, confidence: 0.3 };
            }
            return { answer: '', confidence: 0 };
        }

        async runTextAnswer(prompt, type, systemPrefix = '') {
            const baseSystem = '你是考试答题助手。只输出最终答案本身，不要解释，不要 Markdown，不要 JSON。';
            const systemContent = normalizeText(systemPrefix) ? `${baseSystem}\n\n${systemPrefix}` : baseSystem;
            const messages = [
                { role: 'system', content: systemContent },
                { role: 'user', content: prompt },
            ];

            let content = await this.chat(messages, { jsonMode: false });
            let result = this.parseAIResponse(content, type);
            if (normalizeText(result.answer)) return result;

            // 第一次回复为空白或不可解析时，保持相同 system 前缀以复用 KV Cache，仅补充更短提醒重试一次。
            const retryMessages = [
                { role: 'system', content: systemContent },
                { role: 'user', content: `${prompt}\n\n再次强调：只输出最终答案，不要解释。` },
            ];
            content = await this.chat(retryMessages, { jsonMode: false });
            return this.parseAIResponse(content, type);
        }

        async runVisionAnswer(prompt, type, imageDataUrls, systemPrefix = '') {
            const baseSystem = '你是考试答题助手。请结合题目文字、选项和图片作答。只输出最终答案本身，不要解释，不要 Markdown，不要 JSON。';
            const systemContent = normalizeText(systemPrefix) ? `${baseSystem}\n\n${systemPrefix}` : baseSystem;
            const messages = [
                { role: 'system', content: systemContent },
                { role: 'user', content: this.buildVisionUserContent(prompt, imageDataUrls) },
            ];

            let content = await this.chat(messages, { jsonMode: false });
            let result = this.parseAIResponse(content, type);
            if (normalizeText(result.answer)) return result;

            const retryMessages = [
                { role: 'system', content: systemContent },
                { role: 'user', content: this.buildVisionUserContent(`${prompt}\n\n再次强调：只输出最终答案，不要解释。`, imageDataUrls) },
            ];
            content = await this.chat(retryMessages, { jsonMode: false });
            return this.parseAIResponse(content, type);
        }

        buildImageWarning(imageList, mode, ocrWarning = '', visionWarning = '') {
            if (!imageList.length) return '';
            const pieces = [];
            if (mode === 'text') pieces.push('已按纯文本处理，图片未参与识别');
            if (ocrWarning) pieces.push(ocrWarning);
            if (visionWarning) pieces.push(visionWarning);
            return pieces.filter(Boolean).join('；');
        }

        async answerQuestion({ type, question, options, images = [] }) {
            const settings = this.getSettings();
            const imageList = this.normalizeImageList(images);
            let ragContext = '';
            let systemPrefix = '';
            let ragInfo = null;

            if (settings.ragEnabled && this.questionBank?.hasItems?.()) {
                const ragMode = settings.ragMode || 'hybrid';
                if (ragMode === 'prefix') {
                    if (settings.ragDirectFill) {
                        const directCheck = await this.questionBank.search(
                            { type, question, options, images: imageList },
                            { ...settings, ragMode: 'lexical' },
                            { topK: 3 }
                        );
                        if (directCheck?.directResult) return directCheck.directResult;
                    }
                    systemPrefix = this.questionBank.buildPrefixContext(settings);
                    ragInfo = { modeUsed: 'prefix', prefixChars: systemPrefix.length, hitCount: this.questionBank.items.length, degradedReason: '' };
                } else {
                    const searchRes = await this.questionBank.search({ type, question, options, images: imageList }, settings);
                    if (searchRes?.directResult) return searchRes.directResult;
                    if (searchRes?.hits?.length) {
                        ragContext = this.questionBank.formatRagContext(searchRes.hits, settings);
                    }
                    ragInfo = {
                        modeUsed: searchRes?.modeUsed || ragMode,
                        hitCount: searchRes?.hits?.length || 0,
                        degradedReason: searchRes?.degradedReason || '',
                    };
                }
            }

            const provider = this.resolveProviderSettings();
            const mode = this.resolveImageMode(settings.imageQuestionMode);
            const hasImages = imageList.length > 0;
            let imageModeUsed = 'text';
            let imageWarning = '';
            let ocrText = '';
            let ocrWarning = '';
            let visionWarning = '';

            const shouldRunOcr = hasImages && (
                mode === 'ocr' ||
                mode === 'ocr-vision' ||
                (mode === 'auto' && !this.shouldTryVision(provider, mode))
            );

            if (shouldRunOcr) {
                const ocr = await this.collectLocalOcrText(imageList, settings);
                ocrText = normalizeText(ocr.text || '');
                ocrWarning = (ocr.warnings || []).join('；');
                if (ocrText) imageModeUsed = 'ocr';
            }

            const { prompt: visionPrompt, optionEntries } = this.buildPromptDetails({
                type,
                question,
                options,
                imageOcrText: ocrText,
                imageCount: hasImages ? imageList.length : 0,
                ragContext,
            });

            const shouldRunVision = hasImages && this.shouldTryVision(provider, mode);
            if (shouldRunVision) {
                const failures = [];
                let unsupported = false;
                for (const strategy of this.getVisionTransportStrategies(provider, settings)) {
                    try {
                        const prepared = await this.prepareVisionInputs(imageList, provider, settings, strategy);
                        if (!prepared.sources.length) {
                            throw new Error(prepared.errors.length ? prepared.errors.join('；') : '没有可发送给多模态模型的图片');
                        }
                        const result = this.resolveChoiceResult(
                            await this.runVisionAnswer(visionPrompt, type, prepared.sources, systemPrefix),
                            optionEntries,
                            type
                        );
                        if (ragInfo) result.ragInfo = ragInfo;
                        this.setVisionCache(provider, true, strategy);
                        result.imageModeUsed = ocrText ? `ocr+vision-${strategy}` : `vision-${strategy}`;
                        const prepareWarning = [
                            prepared.truncated ? `仅发送前 ${prepared.sources.length} 张图片` : '',
                            prepared.errors.length ? `部分图片未发送：${prepared.errors.join('；')}` : '',
                            ocrWarning,
                            strategy === 'url' && this.isAgnesProvider(provider) ? 'Agnes 使用图片 URL 识别；若超星图片需登录，模型可能无法读取，可在设置中改用 Base64 或 OCR' : '',
                        ].filter(Boolean).join('；');
                        result.imageWarning = prepareWarning;
                        if (normalizeText(result.answer)) return result;
                        failures.push(`${strategy}：多模态模型未返回可识别答案`);
                    } catch (error) {
                        const message = error?.message || String(error);
                        if (this.isVisionUnsupportedError(error)) unsupported = true;
                        failures.push(`${strategy}：${message}`);
                        console.warn(`[CXAE] 多模态识图失败（${strategy}），尝试其他方式。`, error);
                    }
                }
                if (unsupported) this.setVisionCache(provider, false, failures.join('；'));
                visionWarning = `多模态识图失败：${failures.join('；')}`;
                if (mode === 'vision') {
                    throw new Error(`${visionWarning}。可在设置中改为“自动”或“OCR 识别图片文字”。`);
                }
                console.warn('[CXAE] 多模态识图全部失败，尝试降级。', visionWarning);
            }

            const { prompt: textPrompt } = this.buildPromptDetails({
                type,
                question,
                options,
                imageOcrText: ocrText,
                imageCount: ocrText ? imageList.length : 0,
                ragContext,
            });
            let result = this.resolveChoiceResult(
                await this.runTextAnswer(textPrompt, type, systemPrefix),
                optionEntries,
                type
            );
            if (ragInfo) result.ragInfo = ragInfo;
            result.imageModeUsed = ocrText ? 'ocr' : 'text';
            if (hasImages) {
                if (ocrText) {
                    imageWarning = [ocrWarning, visionWarning].filter(Boolean).join('；');
                } else {
                    imageWarning = this.buildImageWarning(imageList, mode, ocrWarning, visionWarning) || '图片未成功识别，已按题目文字和选项作答';
                }
            }
            result.imageWarning = imageWarning;
            return result;
        }

        async fetchAvailableModels() {
            const provider = this.resolveProviderSettings();
            const base = provider.apiBase
                .replace(/\/(?:chat\/completions|messages|models)$/i, '')
                .replace(/\/+$/, '');
            const url = `${base}/models`;
            const headers = {};
            if (provider.protocol === 'anthropic') {
                headers['anthropic-version'] = '2023-06-01';
                if (provider.apiKey) headers['x-api-key'] = provider.apiKey;
            } else if (provider.apiKey) {
                headers['Authorization'] = `Bearer ${provider.apiKey}`;
            }

            const extractError = (status, statusText, bodyText = '') => {
                let detail = '';
                try {
                    const parsed = JSON.parse(bodyText || '{}');
                    detail = normalizeText(parsed?.error?.message || parsed?.message || '');
                } catch { /* ignore */ }
                return `拉取模型失败（${status || '网络错误'}）：${detail || statusText || '接口不支持 /models'}`;
            };

            const parseModels = rawData => {
                const list = Array.isArray(rawData)
                    ? rawData
                    : (Array.isArray(rawData?.data) ? rawData.data : (Array.isArray(rawData?.models) ? rawData.models : []));
                const result = [];
                const seen = new Set();
                for (const item of list) {
                    const id = normalizeText(typeof item === 'string' ? item : (item?.id || item?.model || item?.name || ''));
                    if (!id || seen.has(id)) continue;
                    seen.add(id);
                    const display = normalizeText(typeof item === 'string' ? '' : (item?.display_name || item?.name || ''));
                    const supportsImage = Array.isArray(item?.input_modalities) && item.input_modalities.includes('image');
                    let label = display && display !== id ? `${id}（${display}）` : id;
                    if (supportsImage && !/识图|vision|vl/i.test(label)) label += ' · 识图';
                    result.push({ id, label });
                    if (result.length >= 200) break;
                }
                if (!result.length) throw new Error('接口未返回可用模型列表，请在下方手动填写模型名');
                saveCachedFetchedModels(provider.apiBase, result);
                return { url, models: result };
            };

            const timeout = provider.isLocal ? 15000 : 20000;
            const requestJson = () => new Promise((resolve, reject) => {
                if (typeof GM_xmlhttpRequest === 'undefined') {
                    fetch(url, { method: 'GET', headers })
                        .then(async response => {
                            const text = await response.text();
                            if (!response.ok) throw new Error(extractError(response.status, response.statusText, text));
                            return JSON.parse(text);
                        })
                        .then(resolve)
                        .catch(reject);
                    return;
                }
                GM_xmlhttpRequest({
                    method: 'GET',
                    url,
                    headers,
                    anonymous: true,
                    timeout,
                    onload(response) {
                        const status = Number(response.status) || 0;
                        if (status < 200 || status >= 300) {
                            reject(new Error(extractError(status, response.statusText, response.responseText)));
                            return;
                        }
                        try {
                            resolve(JSON.parse(response.responseText || '{}'));
                        } catch {
                            reject(new Error(`模型列表响应不是有效 JSON：${(response.responseText || '').slice(0, 140)}`));
                        }
                    },
                    onerror() {
                        reject(new Error(provider.isLocal
                            ? '本地 AI 模型列表请求失败，请确认 PolyStrata / Magpie 服务已启动'
                            : '拉取模型列表网络请求失败，请检查地址和代理'));
                    },
                    ontimeout() {
                        reject(new Error('拉取模型列表超时'));
                    },
                });
            });

            return parseModels(await requestJson());
        }

        async testConnection() {
            this.resolveProviderSettings();

            const messages = [
                { role: 'user', content: '请只回复：连接成功' },
            ];
            const content = await this.chat(messages, { jsonMode: false });
            return Boolean(normalizeText(content));
        }

        async testVisionSupport() {
            const settings = this.getSettings();
            const provider = this.resolveProviderSettings();
            const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lw7nWQAAAABJRU5ErkJggg==';
            const publicTestImage = 'https://dummyimage.com/96x48/ffffff/000000.png&text=OK';
            const prompt = '这是一张用于测试接口是否接受图片输入的测试图。请只回复：识图成功';
            const failures = [];
            for (const strategy of this.getVisionTransportStrategies(provider, settings)) {
                const sources = strategy === 'url' ? [publicTestImage] : [tinyPng];
                try {
                    const messages = [
                        { role: 'system', content: '只按用户要求回复固定文字。' },
                        { role: 'user', content: this.buildVisionUserContent(prompt, sources) },
                    ];
                    const content = await this.chat(messages, { jsonMode: false });
                    this.setVisionCache(provider, true, strategy);
                    return { ok: Boolean(normalizeText(content)), strategy };
                } catch (error) {
                    failures.push(`${strategy}：${error?.message || String(error)}`);
                }
            }
            const message = failures.join('；') || '该模型不支持图片输入';
            this.setVisionCache(provider, false, message);
            throw new Error(message);
        }
    }

    class AutoFiller {
        constructor(adapter, store, ui, aiClient, settingsStore) {
            this.adapter = adapter;
            this.store = store;
            this.ui = ui;
            this.aiClient = aiClient;
            this.settingsStore = settingsStore;
            this.busy = false;
            this.resumeTimer = null;
        }

        get taskKey() {
            return `${APP.aiTaskPrefix}${simpleHash(this.adapter.getScope())}`;
        }

        report(message, tone = 'normal') {
            this.ui.setStatus(message, tone);
            this.ui.setAiStatus(message, tone);
        }

        loadTask() {
            try {
                const raw = localStorage.getItem(this.taskKey);
                if (!raw) return null;
                const task = JSON.parse(raw);
                if (!task || task.version !== 1) return null;
                task.processedOrders = Array.isArray(task.processedOrders) ? task.processedOrders : [];
                task.success = Number(task.success) || 0;
                task.failed = Number(task.failed) || 0;
                task.skipped = Number(task.skipped) || 0;
                return task;
            } catch (error) {
                console.warn('[CXAE] 读取 AI 自动翻页进度失败。', error);
                return null;
            }
        }

        saveTask(task) {
            if (!task) return false;
            task.version = 1;
            task.scope = this.adapter.getScope();
            task.updatedAt = Date.now();
            try {
                localStorage.setItem(this.taskKey, JSON.stringify(task));
                return true;
            } catch (error) {
                console.error('[CXAE] 保存 AI 自动翻页进度失败。', error);
                return false;
            }
        }

        clearTask() {
            localStorage.removeItem(this.taskKey);
        }

        createPagedTask(total) {
            return {
                version: 1,
                scope: this.adapter.getScope(),
                active: true,
                phase: 'starting',
                total: Number(total) || 0,
                nextOrder: 1,
                targetOrder: 1,
                processedOrders: [],
                success: 0,
                ragDirect: 0,
                failed: 0,
                skipped: 0,
                lastError: '',
                createdAt: Date.now(),
                updatedAt: Date.now(),
            };
        }

        firstPendingOrder(task) {
            const processed = new Set((task?.processedOrders || []).map(Number));
            const total = Number(task?.total) || 0;
            for (let order = 1; order <= total; order += 1) {
                if (!processed.has(order)) return order;
            }
            return total + 1;
        }

        markTaskProcessed(task, order) {
            const value = Number(order);
            if (value > 0) {
                task.processedOrders = Array.from(new Set([...(task.processedOrders || []), value]))
                    .sort((left, right) => left - right);
            }
            task.nextOrder = this.firstPendingOrder(task);
        }

        getPagedInfo() {
            const navigationNumbers = this.adapter.getQuestionNavigationNumbers();
            const visibleTargets = this.adapter.getVisibleAnswerTargets();
            const detectedTotal = this.adapter.detectTotal();
            const navigationTotal = navigationNumbers.length ? Math.max(...navigationNumbers) : 0;
            const total = Math.max(detectedTotal, navigationTotal);
            const hasDirectionalNavigation = Boolean(
                this.adapter.findNavigation('下一题') || this.adapter.findNavigation('上一题')
            );
            const paged = total > 1 && visibleTargets.length <= 1 &&
                (navigationNumbers.length >= 2 || hasDirectionalNavigation);
            return { paged, total, navigationNumbers, visibleTargets };
        }

        matchQuestionNode(item, nodes, used = new Set()) {
            return this.adapter.findQuestionNodeForItem(item, nodes, used);
        }

        async aiAutoFill() {
            if (this.busy) {
                this.report('AI 答题正在进行中', 'active');
                return;
            }

            const settings = this.settingsStore.load();
            const hasOfflineBank = Boolean(settings.ragEnabled && settings.ragDirectFill && this.aiClient?.questionBank?.hasItems?.());
            if (!normalizeText(settings.aiApiKey) && !isLocalApiEndpoint(settings.aiApiBase) && !hasOfflineBank) {
                this.report('请先在设置中填写 AI API Key，并点击“测试连接”（或上传本地 .md 题库并开启原题直填）', 'error');
                return;
            }

            const existingTask = this.loadTask();
            if (existingTask?.active && this.firstPendingOrder(existingTask) <= Number(existingTask.total)) {
                this.report(`继续 AI 自动翻页：第 ${this.firstPendingOrder(existingTask)} / ${existingTask.total} 题`, 'active');
                await this.runPagedTask();
                return;
            }

            const pageInfo = this.getPagedInfo();
            if (pageInfo.paged) {
                let task = existingTask;
                if (!task || task.phase === 'completed' || Number(task.total) !== Number(pageInfo.total)) {
                    task = this.createPagedTask(pageInfo.total);
                } else {
                    task.active = true;
                    task.phase = 'resuming';
                    task.total = Math.max(Number(task.total) || 0, pageInfo.total);
                    task.nextOrder = this.firstPendingOrder(task);
                }
                this.saveTask(task);
                await this.runPagedTask();
                return;
            }

            const targets = this.adapter.getAnswerTargets();
            if (!targets.length) {
                const vueCount = this.adapter.getVuePracticeItems().length;
                this.report(
                    vueCount
                        ? `已读取 ${vueCount} 道题，但没有找到页面上的可作答控件；请展开全部题目后重试`
                        : '当前页面没有识别到可作答题目；请进入作答页并等待题目加载完成',
                    'error'
                );
                return;
            }

            await this.runInlineTargets(targets);
        }

        async runInlineTargets(targets) {
            this.busy = true;
            let success = 0;
            let ragDirect = 0;
            let failed = 0;
            let skipped = 0;
            let lastError = '';
            const settings = this.settingsStore.load();

            try {
                this.report(`AI 答题开始：共识别 ${targets.length} 题`, 'active');

                for (let index = 0; index < targets.length; index += 1) {
                    if (!this.busy) break;
                    const { node, item } = targets[index];
                    if (!node || !item?.question) {
                        skipped += 1;
                        continue;
                    }

                    this.report(
                        `AI 答题中：${index + 1} / ${targets.length} — ${item.question.slice(0, 30)}${item.question.length > 30 ? '…' : ''}`,
                        'active'
                    );

                    let lastWasDirect = false;
                    try {
                        const liveItem = this.adapter.parseQuestion(node, Number(item.order) || index + 1) || item;
                        const images = Array.from(new Set([...(liveItem.images || []), ...(item.images || [])]));
                        const result = await this.aiClient.answerQuestion({
                            type: liveItem.type || item.type,
                            question: liveItem.question || item.question,
                            options: liveItem.options?.length ? liveItem.options : item.options,
                            images,
                        });
                        lastWasDirect = result.source === 'rag-direct';
                        if (result.imageWarning) {
                            this.report(`第 ${index + 1} 题图片提示：${result.imageWarning}`, 'active');
                        } else if (result.ragInfo?.degradedReason && index === 0) {
                            this.report(`题库提示：${result.ragInfo.degradedReason}`, 'active');
                        }

                        if (!normalizeText(result.answer)) {
                            failed += 1;
                            lastError = 'AI 未返回可识别答案';
                            console.warn(`[CXAE] AI答题 第${index + 1}题 未获取到答案`);
                        } else if (await this.adapter.fillQuestionAsync(node, result.answer, liveItem.type || item.type, { selectedOptions: result.selectedOptions })) {
                            success += 1;
                            if (lastWasDirect) ragDirect += 1;
                            this.recordGeneratedAnswer(item, result, Number(item.order) || index + 1, targets.length);
                            console.log(
                                `[CXAE] ${lastWasDirect ? '题库直填' : 'AI答题'} 第${index + 1}题 成功：${result.answer}（置信度 ${result.confidence}）`
                            );
                        } else {
                            failed += 1;
                            lastError = `答案“${result.answer}”未能匹配页面控件${this.adapter.lastFillError ? `（${this.adapter.lastFillError}）` : ''}`;
                            console.warn(
                                `[CXAE] AI答题 第${index + 1}题 填充失败：答案=${result.answer}，题型=${item.type}`
                            );
                        }
                    } catch (error) {
                        failed += 1;
                        lastError = error?.message || String(error);
                        console.error(`[CXAE] AI答题 第${index + 1}题 出错：`, error);
                    }

                    const delay = lastWasDirect ? 120 : Math.max(200, Number(settings.autoFillDelay) || 500);
                    if (index < targets.length - 1 && this.busy) await sleep(delay);
                }

                if (!this.busy) {
                    this.report(`AI 答题已停止：成功 ${success} 题${ragDirect ? `（题库直填 ${ragDirect} 题）` : ''}，失败 ${failed} 题，跳过 ${skipped} 题`, 'normal');
                    return;
                }

                const summary = `AI 答题完成：成功 ${success} 题${ragDirect ? `（题库直填 ${ragDirect} 题）` : ''}，失败 ${failed} 题，跳过 ${skipped} 题` +
                    (lastError ? `；最后错误：${lastError}` : '');
                this.report(summary, success > 0 ? 'success' : 'error');
                this.ui.refresh();
            } catch (error) {
                this.report(`AI 答题异常：${error.message || '未知错误'}`, 'error');
            } finally {
                this.busy = false;
            }
        }

        async ensurePagedQuestion(order, task) {
            const targetOrder = Number(order);
            const currentOrder = this.adapter.getCurrentOrder();
            if (currentOrder === targetOrder) return true;

            const previousSignature = this.adapter.getQuestionSignature();
            let navigation = this.adapter.findNumberButton(targetOrder);
            if (!navigation && currentOrder > 0) {
                if (targetOrder === currentOrder + 1) navigation = this.adapter.findNavigation('下一题');
                else if (targetOrder === currentOrder - 1) navigation = this.adapter.findNavigation('上一题');
            }
            if (!navigation) {
                task.lastError = `找不到第 ${targetOrder} 题的题号按钮或翻页按钮`;
                this.saveTask(task);
                return false;
            }

            task.phase = 'navigating';
            task.targetOrder = targetOrder;
            this.saveTask(task);

            try {
                navigation.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
                navigation.click();
            } catch (error) {
                const href = navigation.href || navigation.getAttribute?.('href');
                if (href && !/^javascript:/i.test(href)) {
                    location.assign(href);
                    return false;
                }
                task.lastError = `点击第 ${targetOrder} 题失败：${error?.message || error}`;
                this.saveTask(task);
                return false;
            }

            const switched = await this.adapter.waitForQuestionSwitch(
                previousSignature,
                targetOrder,
                APP.aiNavigationTimeout
            );
            if (switched) return true;

            const latestOrder = this.adapter.getCurrentOrder();
            const latestSignature = this.adapter.getQuestionSignature();
            return latestOrder === targetOrder || Boolean(latestSignature && latestSignature !== previousSignature);
        }

        async waitForCurrentTarget(order, timeout = APP.questionWaitTimeout) {
            const startedAt = Date.now();
            while (Date.now() - startedAt < timeout) {
                const target = this.adapter.getCurrentAnswerTarget();
                if (target?.node && target?.item?.question) return target;
                await sleep(220);
            }
            return null;
        }

        recordGeneratedAnswer(item, result, order, total = 0) {
            try {
                let session = this.store.load() || this.store.create('ai-paged');
                const wasActive = Boolean(session.active);
                const previousPhase = session.phase;
                session.mode = session.mode === 'practice-vue' || session.mode === 'long-page'
                    ? session.mode
                    : 'ai-paged';
                session.total = Math.max(Number(session.total) || 0, Number(total) || 0, Number(order) || 0);
                this.store.addItem(session, {
                    ...item,
                    order: Number(order) || Number(item.order) || 0,
                    answer: normalizeText(result.answer),
                    selectedOptions: Array.isArray(result.selectedOptions) ? result.selectedOptions : undefined,
                    source: result.source || 'ai-generated',
                    confidence: Number(result.confidence) || 0,
                    sourceUrl: location.href,
                });
                session.active = wasActive;
                session.phase = wasActive ? previousPhase : 'paused';
                session.message = wasActive ? session.message : 'AI 自动答题已生成并回填答案';
                this.store.save(session);
            } catch (error) {
                console.warn('[CXAE] 保存 AI 生成答案失败。', error);
            }
        }

        async runPagedTask() {
            if (this.busy) return;
            let task = this.loadTask();
            if (!task?.active) return;

            this.busy = true;
            try {
                while (this.busy) {
                    task = this.loadTask() || task;
                    if (!task.active) break;

                    const order = this.firstPendingOrder(task);
                    if (order > Number(task.total)) {
                        task.active = false;
                        task.phase = 'completed';
                        task.nextOrder = order;
                        this.saveTask(task);
                        const summary = `AI 自动翻页完成：成功 ${task.success} 题${task.ragDirect ? `（题库直填 ${task.ragDirect} 题）` : ''}，失败 ${task.failed} 题，跳过 ${task.skipped} 题` +
                            (task.lastError ? `；最后错误：${task.lastError}` : '');
                        this.report(summary, task.success > 0 ? 'success' : 'error');
                        this.ui.refresh();
                        return;
                    }

                    task.nextOrder = order;
                    task.targetOrder = order;
                    task.phase = 'positioning';
                    this.saveTask(task);
                    this.report(
                        `AI 自动翻页：第 ${order} / ${task.total} 题（成功 ${task.success}，失败 ${task.failed}）`,
                        'active'
                    );

                    const positioned = await this.ensurePagedQuestion(order, task);
                    if (!this.busy) break;
                    if (!positioned) {
                        task = this.loadTask() || task;
                        task.active = false;
                        task.phase = 'paused';
                        task.lastError ||= `无法切换到第 ${order} 题`;
                        this.saveTask(task);
                        this.report(`AI 自动翻页已暂停：${task.lastError}`, 'error');
                        return;
                    }

                    const target = await this.waitForCurrentTarget(order);
                    if (!this.busy) break;
                    if (!target?.node || !target?.item?.question) {
                        task = this.loadTask() || task;
                        task.skipped += 1;
                        task.lastError = `第 ${order} 题页面加载后未识别到题目或作答控件`;
                        this.markTaskProcessed(task, order);
                        this.saveTask(task);
                        continue;
                    }

                    const item = { ...target.item, order };
                    let lastWasDirect = false;
                    try {
                        const liveItem = this.adapter.parseQuestion(target.node, order) || item;
                        const images = Array.from(new Set([...(liveItem.images || []), ...(item.images || [])]));
                        const result = await this.aiClient.answerQuestion({
                            type: liveItem.type || item.type,
                            question: liveItem.question || item.question,
                            options: liveItem.options?.length ? liveItem.options : item.options,
                            images,
                        });
                        lastWasDirect = result.source === 'rag-direct';
                        if (result.imageWarning) {
                            this.report(`第 ${order} 题图片提示：${result.imageWarning}`, 'active');
                        }
                        if (!normalizeText(result.answer)) {
                            task.failed += 1;
                            task.lastError = `第 ${order} 题：AI 未返回可识别答案`;
                            console.warn(`[CXAE] AI自动翻页 第${order}题 未获取到答案`);
                        } else if (await this.adapter.fillQuestionAsync(target.node, result.answer, liveItem.type || item.type, { selectedOptions: result.selectedOptions })) {
                            task.success += 1;
                            if (lastWasDirect) task.ragDirect = (Number(task.ragDirect) || 0) + 1;
                            task.lastError = '';
                            this.recordGeneratedAnswer(item, result, order, task.total);
                            console.log(
                                `[CXAE] ${lastWasDirect ? '题库直填' : 'AI自动翻页'} 第${order}题 成功：${result.answer}（置信度 ${result.confidence}）`
                            );
                        } else {
                            task.failed += 1;
                            task.lastError = `第 ${order} 题：答案“${result.answer}”未能匹配页面控件${this.adapter.lastFillError ? `（${this.adapter.lastFillError}）` : ''}`;
                            console.warn(
                                `[CXAE] AI自动翻页 第${order}题 填充失败：答案=${result.answer}，题型=${item.type}`
                            );
                        }
                    } catch (error) {
                        task.failed += 1;
                        task.lastError = `第 ${order} 题：${error?.message || String(error)}`;
                        console.error(`[CXAE] AI自动翻页 第${order}题 出错：`, error);
                    }

                    this.markTaskProcessed(task, order);
                    task.phase = 'answered';
                    this.saveTask(task);
                    this.ui.refresh();

                    const settings = this.settingsStore.load();
                    const delay = lastWasDirect ? 150 : Math.max(300, Number(settings.autoFillDelay) || 500);
                    if (this.firstPendingOrder(task) <= Number(task.total) && this.busy) await sleep(delay);
                }

                task = this.loadTask() || task;
                if (!this.busy || !task.active) {
                    const summary = `AI 自动翻页已停止：成功 ${task.success} 题，失败 ${task.failed} 题，跳过 ${task.skipped} 题`;
                    this.report(summary, 'normal');
                }
            } catch (error) {
                task = this.loadTask() || task;
                task.active = false;
                task.phase = 'error';
                task.lastError = error?.message || String(error);
                this.saveTask(task);
                this.report(`AI 自动翻页异常：${task.lastError}`, 'error');
            } finally {
                this.busy = false;
            }
        }

        async fillFromCollected() {
            if (this.busy) {
                this.report('答题任务正在进行中', 'active');
                return;
            }

            const session = this.store.load();
            const items = (session?.items || []).filter(item => normalizeText(item.answer));
            if (!items.length) {
                this.report('没有已采集的正确答案可回填', 'error');
                return;
            }

            const nodes = this.adapter.getQuestionNodes();
            if (!nodes.length) {
                this.report('当前页面没有识别到可作答题目', 'error');
                return;
            }

            this.busy = true;
            let success = 0;
            let failed = 0;
            let skipped = 0;
            const used = new Set();

            try {
                this.report(`回填答案开始：${items.length} 个答案待回填`, 'active');
                const settings = this.settingsStore.load();
                const delay = Math.max(0, Math.min(1000, Number(settings.autoFillDelay) || 500));

                for (let index = 0; index < items.length; index += 1) {
                    if (!this.busy) break;
                    const item = items[index];
                    const node = this.matchQuestionNode(item, nodes, used);
                    if (!node) {
                        skipped += 1;
                        continue;
                    }
                    used.add(node);

                    if (await this.adapter.fillQuestionAsync(node, item.answer, item.type, { selectedOptions: item.selectedOptions })) success += 1;
                    else failed += 1;

                    if ((index + 1) % 5 === 0) {
                        this.report(`回填中：${index + 1} / ${items.length}`, 'active');
                    }
                    if (delay > 0 && index < items.length - 1) await sleep(delay);
                }

                const summary = `回填完成：成功 ${success} 题，失败 ${failed} 题，跳过 ${skipped} 题`;
                this.report(summary, success > 0 ? 'success' : 'error');
            } catch (error) {
                this.report(`回填异常：${error.message || '未知错误'}`, 'error');
            } finally {
                this.busy = false;
            }
        }

        stop() {
            const task = this.loadTask();
            const wasRunning = this.busy || Boolean(task?.active);
            if (task?.active) {
                task.active = false;
                task.phase = 'stopped';
                this.saveTask(task);
            }
            this.busy = false;
            this.report(wasRunning ? 'AI 答题已停止，进度已保存' : '当前没有正在运行的答题任务', 'normal');
        }

        autoResume() {
            clearTimeout(this.resumeTimer);
            const task = this.loadTask();
            if (task?.active && this.firstPendingOrder(task) <= Number(task.total)) {
                this.resumeTimer = setTimeout(() => {
                    this.report(`正在恢复 AI 自动翻页：第 ${this.firstPendingOrder(task)} / ${task.total} 题`, 'active');
                    this.runPagedTask();
                }, 1200);
            }
        }
    }

    class AppUI {
        constructor(store, settingsStore, questionBank = null) {
            this.store = store;
            this.settingsStore = settingsStore;
            this.questionBank = questionBank;
            this.handlers = {};
            this.host = null;
            this.shadow = null;
            this.opened = false;
            this.logs = [];
        }

        mount() {
            if (document.getElementById(`${APP.id}-host`)) return;
            this.host = document.createElement('div');
            this.host.id = `${APP.id}-host`;
            document.documentElement.appendChild(this.host);
            this.shadow = this.host.attachShadow({ mode: 'open' });

            const style = document.createElement('style');
            style.textContent = `
                :host { all: initial; }
                * { box-sizing: border-box; }
                button, input, select { font: inherit; }
                .launcher {
                    position: fixed; right: 20px; bottom: 20px; z-index: 2147483646;
                    width: 54px; height: 54px; border: 0; border-radius: 16px;
                    display: grid; place-items: center; cursor: pointer;
                    color: #fff; background: #2563eb;
                    box-shadow: 0 12px 30px rgba(37, 99, 235, .32);
                    transition: transform .16s ease, box-shadow .16s ease;
                }
                .launcher:hover { transform: translateY(-2px); box-shadow: 0 16px 36px rgba(37, 99, 235, .38); }
                .launcher svg { width: 27px; height: 27px; }
                .panel {
                    position: fixed; right: 20px; bottom: 86px; z-index: 2147483647;
                    width: 380px; max-width: calc(100vw - 24px); max-height: min(680px, calc(100vh - 110px));
                    overflow: hidden; display: none; flex-direction: column;
                    color: #0f172a; background: rgba(255,255,255,.98);
                    border: 1px solid #e2e8f0; border-radius: 18px;
                    box-shadow: 0 24px 72px rgba(15,23,42,.22);
                    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
                    font-size: 14px;
                }
                .panel.open { display: flex; }
                .header { padding: 16px 16px 13px; border-bottom: 1px solid #e2e8f0; display: flex; align-items: center; gap: 10px; }
                .logo { width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; color: #fff; background: #2563eb; font-weight: 800; }
                .heading { min-width: 0; flex: 1; }
                .title { margin: 0; font-size: 16px; line-height: 1.2; font-weight: 750; }
                .subtitle { margin-top: 3px; color: #64748b; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                .icon-btn { border: 0; background: transparent; color: #64748b; width: 32px; height: 32px; border-radius: 8px; cursor: pointer; font-size: 22px; line-height: 1; }
                .icon-btn:hover { background: #f1f5f9; color: #0f172a; }
                .content { overflow: auto; padding: 14px; }
                .mode-row { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; }
                .badge { border-radius: 999px; padding: 5px 9px; font-size: 12px; font-weight: 650; background: #eff6ff; color: #1d4ed8; }
                .scope { min-width: 0; flex: 1; color: #64748b; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                .card { border: 1px solid #e2e8f0; border-radius: 14px; background: #fff; padding: 13px; margin-bottom: 12px; }
                .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
                .stat { min-width: 0; }
                .stat-value { display: block; font-size: 19px; font-weight: 760; color: #0f172a; }
                .stat-label { display: block; margin-top: 2px; color: #64748b; font-size: 11px; }
                .progress { height: 7px; margin-top: 12px; overflow: hidden; border-radius: 999px; background: #e2e8f0; }
                .progress > div { width: 0; height: 100%; border-radius: inherit; background: #2563eb; transition: width .22s ease; }
                .status { margin-top: 10px; color: #475569; font-size: 12px; line-height: 1.5; }
                .status[data-tone="success"] { color: #047857; }
                .status[data-tone="error"] { color: #b91c1c; }
                .status[data-tone="active"] { color: #1d4ed8; }
                .section-title { margin: 0 0 9px; color: #334155; font-size: 12px; font-weight: 760; letter-spacing: .04em; text-transform: uppercase; }
                .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
                .button { border: 1px solid #cbd5e1; border-radius: 10px; min-height: 40px; padding: 9px 11px; cursor: pointer; color: #0f172a; background: #fff; font-weight: 650; }
                .button:hover:not(:disabled) { border-color: #94a3b8; background: #f8fafc; }
                .button.primary { color: #fff; border-color: #2563eb; background: #2563eb; }
                .button.primary:hover:not(:disabled) { background: #1d4ed8; }
                .button.danger { color: #b91c1c; }
                .button:disabled { opacity: .45; cursor: not-allowed; }
                .full { grid-column: 1 / -1; }
                .settings { display: grid; gap: 9px; }
                .setting { display: flex; align-items: center; justify-content: space-between; gap: 10px; color: #334155; }
                .switch { position: relative; width: 40px; height: 22px; flex: none; }
                .switch input { position: absolute; opacity: 0; }
                .switch span { position: absolute; inset: 0; border-radius: 999px; cursor: pointer; background: #cbd5e1; transition: .16s; }
                .switch span::after { content: ""; position: absolute; width: 16px; height: 16px; top: 3px; left: 3px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.2); transition: .16s; }
                .switch input:checked + span { background: #2563eb; }
                .switch input:checked + span::after { transform: translateX(18px); }
                .skipped { display: none; margin-top: 10px; padding-top: 10px; border-top: 1px dashed #cbd5e1; }
                .skipped.visible { display: block; }
                .skipped-item { margin-top: 5px; color: #64748b; font-size: 11px; line-height: 1.45; }
                .footer { color: #94a3b8; text-align: center; font-size: 11px; padding: 1px 0 3px; }
                .input-field { width: 100%; border: 1px solid #cbd5e1; border-radius: 8px; padding: 7px 10px; font-size: 13px; color: #0f172a; background: #fff; outline: none; transition: border-color .15s; }
                .input-field:focus { border-color: #2563eb; }
                .input-field::placeholder { color: #94a3b8; }
                .input-row { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; }
                .input-row .input-field { flex: 1; }
                .input-label { display: block; margin-bottom: 4px; color: #334155; font-size: 12px; font-weight: 600; }
                .btn-sm { border: 1px solid #cbd5e1; border-radius: 8px; padding: 6px 12px; font-size: 12px; cursor: pointer; color: #0f172a; background: #fff; font-weight: 600; white-space: nowrap; }
                .btn-sm:hover { border-color: #94a3b8; background: #f8fafc; }
                .ai-status { margin-top: 6px; color: #475569; font-size: 11px; line-height: 1.4; }
                .ai-status[data-tone="success"] { color: #047857; }
                .ai-status[data-tone="error"] { color: #b91c1c; }
                .ai-status[data-tone="active"] { color: #1d4ed8; }
                .rag-details { margin-top: 8px; border: 1px dashed rgba(148,163,184,.55); border-radius: 10px; padding: 8px 10px; }
                .rag-details summary { cursor: pointer; font-size: 12px; font-weight: 650; color: inherit; user-select: none; }
                .rag-hit { margin-top: 6px; padding: 6px 8px; border-radius: 8px; background: rgba(148,163,184,.12); border: 1px solid rgba(148,163,184,.35); font-size: 11px; line-height: 1.45; }
                .rag-hit-meta { color: #2563eb; font-weight: 650; }
                @media (max-width: 520px) {
                    .launcher { right: 12px; bottom: 12px; }
                    .panel { right: 12px; bottom: 76px; width: calc(100vw - 24px); max-height: calc(100vh - 92px); }
                }
                @media (prefers-color-scheme: dark) {
                    .panel { color: #e2e8f0; background: rgba(15,23,42,.98); border-color: #334155; }
                    .header { border-color: #334155; }
                    .subtitle, .scope, .stat-label, .status, .skipped-item { color: #94a3b8; }
                    .icon-btn { color: #94a3b8; }
                    .icon-btn:hover { color: #e2e8f0; background: #1e293b; }
                    .card { background: #111827; border-color: #334155; }
                    .stat-value, .button { color: #e2e8f0; }
                    .section-title, .setting { color: #cbd5e1; }
                    .button { background: #0f172a; border-color: #475569; }
                    .button:hover:not(:disabled) { background: #1e293b; border-color: #64748b; }
                    .button.primary { background: #2563eb; border-color: #2563eb; color: #fff; }
                    .progress { background: #334155; }
                    .skipped { border-color: #475569; }
                    .input-field { color: #e2e8f0; background: #0f172a; border-color: #475569; }
                    .input-field:focus { border-color: #2563eb; }
                    .input-label { color: #cbd5e1; }
                    .btn-sm { color: #e2e8f0; background: #0f172a; border-color: #475569; }
                    .btn-sm:hover { background: #1e293b; border-color: #64748b; }
                    .ai-status { color: #94a3b8; }
                }
            `;

            const wrapper = document.createElement('div');
            wrapper.innerHTML = `
                <button class="launcher" type="button" aria-label="打开${APP.name}" title="打开${APP.name}">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M5 3h11a3 3 0 0 1 3 3v13.5a1.5 1.5 0 0 1-2.28 1.28L12 18l-4.72 2.78A1.5 1.5 0 0 1 5 19.5V3Zm3 4v2h8V7H8Zm0 4v2h8v-2H8Z"/></svg>
                </button>
                <section class="panel" role="dialog" aria-label="${APP.name}">
                    <header class="header">
                        <div class="logo">学</div>
                        <div class="heading">
                            <h2 class="title">${APP.name}</h2>
                            <div class="subtitle" data-role="paper-title">等待识别试卷</div>
                        </div>
                        <button class="icon-btn" type="button" data-action="close" aria-label="关闭">×</button>
                    </header>
                    <main class="content">
                        <div class="mode-row">
                            <span class="badge" data-role="mode">等待题目</span>
                            <span class="scope" data-role="scope">保存全部题目与可用答案</span>
                        </div>

                        <section class="card">
                            <div class="stats">
                                <div class="stat"><span class="stat-value" data-stat="answers">0</span><span class="stat-label">已获答案</span></div>
                                <div class="stat"><span class="stat-value" data-stat="processed">0</span><span class="stat-label">已处理</span></div>
                                <div class="stat"><span class="stat-value" data-stat="skipped">0</span><span class="stat-label">暂无答案</span></div>
                                <div class="stat"><span class="stat-value" data-stat="total">—</span><span class="stat-label">总题数</span></div>
                            </div>
                            <div class="progress"><div data-role="progress-bar"></div></div>
                            <div class="status" data-role="status" data-tone="normal">等待操作</div>
                            <div class="skipped" data-role="skipped-list"></div>
                        </section>

                        <section class="card">
                            <h3 class="section-title">采集</h3>
                            <div class="grid">
                                <button class="button primary full" type="button" data-action="start">开始 / 继续采集</button>
                                <button class="button" type="button" data-action="scan">仅扫描当前页</button>
                                <button class="button" type="button" data-action="pause">暂停并保存</button>
                                <button class="button full" type="button" data-action="batch" hidden>后台批量采集</button>
                            </div>
                            <div class="ai-status" data-role="batch-hint" hidden>后台读取题目和正确答案，当前页保持不动；进度自动保存，可随时暂停。</div>
                        </section>

                        <section class="card">
                            <h3 class="section-title">导出</h3>
                            <div class="grid">
                                <button class="button" type="button" data-action="excel">Excel</button>
                                <button class="button" type="button" data-action="markdown">Markdown</button>
                                <button class="button full" type="button" data-action="json">JSON 备份</button>
                            </div>
                        </section>

                        <section class="card">
                            <h3 class="section-title">AI 答题</h3>
                            <div class="grid">
                                <button class="button primary full" type="button" data-action="ai-fill">AI 自动答题（自动翻页）</button>
                                <button class="button" type="button" data-action="fill-collected">回填已采集答案</button>
                                <button class="button" type="button" data-action="stop-fill">停止答题</button>
                            </div>
                            <div class="ai-status" data-role="ai-status">支持当前页和逐题换页；换页试卷会按题号自动作答并保存进度</div>
                        </section>

                        <section class="card">
                            <h3 class="section-title">自动刷课</h3>
                            <div class="settings">
                                <label class="setting"><span>启用自动刷课</span><span class="switch"><input type="checkbox" data-study-setting="enabled"><span></span></span></label>
                                <label class="setting"><span>自动播放视频</span><span class="switch"><input type="checkbox" data-study-setting="autoplay"><span></span></span></label>
                                <label class="setting"><span>AI 做章节测验</span><span class="switch"><input type="checkbox" data-study-setting="solveQuizWithAi"><span></span></span></label>
                                <label class="setting"><span>自动提交测验</span><span class="switch"><input type="checkbox" data-study-setting="autoSubmitQuiz"><span></span></span></label>
                                <label class="setting"><span>找不到视频时跳过</span><span class="switch"><input type="checkbox" data-study-setting="skipQuiz"><span></span></span></label>
                                <label class="setting"><span>倍速</span><input class="input-field" type="number" data-study-setting="playbackRate" min="0.5" max="16" step="0.1" style="width: 96px;"></label>
                            </div>
                            <div class="grid" style="margin-top: 10px;">
                                <button class="button" type="button" data-study-action="start">立即启动</button>
                                <button class="button" type="button" data-study-action="stop">暂停</button>
                            </div>
                            <div class="ai-status" data-role="study-status">自动刷课控制已合并到本面板；关闭“找不到视频时跳过”后会优先尝试 AI 做测验</div>
                        </section>

                        <section class="card">
                            <h3 class="section-title">本地题库（.md）与 RAG</h3>
                            <div class="ai-status" data-role="rag-summary" style="margin-top: 0; margin-bottom: 8px;">未导入题库；支持脚本导出的 .md、汇总版 .md 及纯文本笔记（可多选去重合并）</div>
                            <input type="file" data-role="rag-file-input" accept=".md,.markdown,.txt" multiple hidden>
                            <div class="grid">
                                <button class="button primary" type="button" data-action="rag-upload">上传 .md 题库</button>
                                <button class="button danger" type="button" data-action="rag-clear">清空题库</button>
                            </div>
                            <div class="settings" style="margin-top: 10px;">
                                <label class="setting"><span>启用题库辅助</span><span class="switch"><input type="checkbox" data-setting="ragEnabled"><span></span></span></label>
                                <label class="setting"><span>高置信原题直填（抗乱序）</span><span class="switch"><input type="checkbox" data-setting="ragDirectFill"><span></span></span></label>
                                <label class="setting"><span>参考上下文包含解析</span><span class="switch"><input type="checkbox" data-setting="ragIncludeAnalysis"><span></span></span></label>
                            </div>
                            <div style="margin-top: 8px;">
                                <label class="input-label">阅读模式</label>
                                <select class="input-field" data-setting="ragMode">
                                    <option value="hybrid">混合 RAG（BM25 + 可选 Embedding，推荐）</option>
                                    <option value="lexical">纯本地检索（仅 BM25，零网络）</option>
                                    <option value="prefix">全文前缀（Prefix Prompt，适合小文档/笔记）</option>
                                </select>
                            </div>
                            <div class="input-row" style="margin-top: 8px; margin-bottom: 4px;">
                                <div style="flex: 1;">
                                    <label class="input-label">参考条数 Top-K</label>
                                    <input class="input-field" type="number" data-setting="ragTopK" min="1" max="10" placeholder="4">
                                </div>
                                <div style="flex: 1;">
                                    <label class="input-label">前缀上限字符</label>
                                    <input class="input-field" type="number" data-setting="ragPrefixMaxChars" min="4000" max="120000" step="2000" placeholder="24000">
                                </div>
                            </div>
                            <details class="rag-details">
                                <summary>Embedding 语义向量配置（可选 · Qwen）</summary>
                                <div class="settings" style="margin-top: 8px;">
                                    <label class="setting"><span>启用 Embedding 语义检索</span><span class="switch"><input type="checkbox" data-setting="ragEmbedEnabled"><span></span></span></label>
                                </div>
                                <div style="margin-top: 8px;">
                                    <label class="input-label">Embedding 预设</label>
                                    <select class="input-field" data-setting="ragEmbedPreset">
                                        <option value="local-qwen3">本地 · Qwen3-Embedding-0.6B（127.0.0.1:18086）</option>
                                        <option value="dashscope-v4">阿里百炼 · text-embedding-v4</option>
                                        <option value="openai-small">OpenAI · text-embedding-3-small</option>
                                        <option value="custom">自定义 /v1/embeddings</option>
                                    </select>
                                </div>
                                <div style="margin-top: 6px;">
                                    <label class="input-label">Embedding API 地址</label>
                                    <input class="input-field" type="text" data-setting="ragEmbedApiBase" placeholder="http://127.0.0.1:18086/v1">
                                </div>
                                <div style="margin-top: 6px;">
                                    <label class="input-label">Embedding API Key（本地可留空）</label>
                                    <input class="input-field" type="password" data-setting="ragEmbedApiKey" placeholder="仅存于 GM 安全存储，不写入 localStorage">
                                </div>
                                <div class="input-row" style="margin-top: 6px;">
                                    <div style="flex: 2;">
                                        <label class="input-label">Embedding 模型</label>
                                        <input class="input-field" type="text" data-setting="ragEmbedModel" placeholder="Qwen/Qwen3-Embedding-0.6B">
                                    </div>
                                    <div style="flex: 1;">
                                        <label class="input-label">维度</label>
                                        <input class="input-field" type="number" data-setting="ragEmbedDimensions" min="64" max="2048" step="64" placeholder="512">
                                    </div>
                                </div>
                                <div class="grid" style="margin-top: 4px;">
                                    <button class="btn-sm" type="button" data-action="rag-reindex">构建/更新向量索引</button>
                                    <button class="btn-sm" type="button" data-action="rag-test-embed">测试 Embedding</button>
                                </div>
                            </details>
                            <details class="rag-details">
                                <summary>快速查题调试</summary>
                                <div class="input-row" style="margin-top: 8px; margin-bottom: 4px;">
                                    <input class="input-field" type="text" data-role="rag-probe-input" placeholder="粘贴题干测试检索命中…">
                                    <button class="btn-sm" type="button" data-action="rag-probe">查题</button>
                                </div>
                                <div data-role="rag-probe-results"></div>
                            </details>
                            <div class="ai-status" data-role="rag-status">原题完全一致且无否定词/数值/术语差异时才会直填，其余仅作参考交由 AI 核对</div>
                        </section>

                        <section class="card">
                            <h3 class="section-title">设置</h3>
                            <div class="settings">
                                <label class="setting"><span>未作答题自动点击"显示答案"</span><span class="switch"><input type="checkbox" data-setting="autoRevealAnswer"><span></span></span></label>
                                <label class="setting"><span>导出文件名添加时间</span><span class="switch"><input type="checkbox" data-setting="includeTimestamp"><span></span></span></label>
                            </div>
                            <div style="margin-top: 12px; padding-top: 10px; border-top: 1px dashed #cbd5e1;">
                                <div style="color: #334155; font-size: 12px; font-weight: 760; margin-bottom: 8px;">AI 配置</div>
                                <div style="margin-bottom: 8px;">
                                    <label class="input-label">服务商预设</label>
                                    <select class="input-field" data-setting="aiProviderPreset">
                                        ${this.providerOptionsHtml()}
                                    </select>
                                    <div class="ai-status" data-role="provider-note" style="margin-top: 4px; line-height: 1.45;">选择预设可自动填写 API 地址、模型和图片模式。</div>
                                </div>
                                <div style="margin-bottom: 8px;">
                                    <label class="input-label">API Key</label>
                                    <input class="input-field" type="password" data-setting="aiApiKey" placeholder="输入你的 API Key（本地接口可留空）">
                                </div>
                                <div class="input-row">
                                    <div style="flex: 1;">
                                        <label class="input-label">API 地址</label>
                                        <input class="input-field" type="text" data-setting="aiApiBase" placeholder="https://api.deepseek.com 或 http://127.0.0.1:18085/v1">
                                    </div>
                                </div>
                                <div class="input-row" style="margin-top: 8px;">
                                    <div style="flex: 1;">
                                        <label class="input-label">接口类型</label>
                                        <select class="input-field" data-setting="aiApiProtocol">
                                            <option value="openai">OpenAI 兼容 /chat/completions</option>
                                            <option value="anthropic">Anthropic Claude /messages</option>
                                        </select>
                                    </div>
                                </div>
                                <div style="margin-top: 8px;">
                                    <label class="input-label">模型选择（预设 / 拉取）</label>
                                    <div class="input-row" style="margin-bottom: 6px;">
                                        <select class="input-field" data-role="model-select" aria-label="选择模型" style="min-width: 0;"></select>
                                        <button class="btn-sm" type="button" data-action="fetch-models" title="从当前 API 地址的 /models 接口拉取可用模型">拉取列表</button>
                                    </div>
                                    <label class="input-label">模型名称（可自己填写）</label>
                                    <div class="input-row">
                                        <input class="input-field" type="text" data-setting="aiModel" placeholder="qwen4-35b-a3b-ud-q4_k_xl 或 deepseek-v4-flash">
                                        <button class="btn-sm" type="button" data-action="test-ai">测试连接</button>
                                    </div>
                                </div>
                                <div class="settings" style="margin-top: 8px;">
                                    <label class="setting"><span>打开思考（支持时更慢、更耗额度）</span><span class="switch"><input type="checkbox" data-setting="aiThinkingEnabled"><span></span></span></label>
                                    <div class="ai-status" style="margin-top: 4px; line-height: 1.45;">会按服务商自动使用 DeepSeek/Qwen/Claude/MiniMax/GLM/OpenAI 等思考参数；接口不支持时会去掉参数重试。</div>
                                </div>
                                <div style="margin-top: 8px;">
                                    <label class="input-label">图片题处理</label>
                                    <select class="input-field" data-setting="imageQuestionMode">
                                        <option value="auto">自动（推荐）</option>
                                        <option value="text">仅文字，不处理图片</option>
                                        <option value="ocr">OCR 识别图片文字</option>
                                        <option value="vision">多模态识图</option>
                                        <option value="ocr-vision">OCR + 多模态</option>
                                    </select>
                                    <div class="ai-status" style="margin-top: 4px; line-height: 1.45;">自动模式会避开官方 DeepSeek 的图片输入；Agnes/OpenAI-compatible 接口会尝试多模态，失败后降级。</div>
                                </div>
                                <div style="margin-top: 8px;">
                                    <label class="input-label">图片发送方式</label>
                                    <select class="input-field" data-setting="imageSendMode">
                                        <option value="auto">自动（推荐）</option>
                                        <option value="base64">Base64（登录图片更稳）</option>
                                        <option value="url">原图 URL（Agnes 推荐）</option>
                                    </select>
                                </div>
                                <div class="input-row" style="margin-top: 8px;">
                                    <div style="flex: 1;">
                                        <label class="input-label">最多发送图片数</label>
                                        <input class="input-field" type="number" data-setting="imageMaxCount" min="1" max="8" placeholder="3">
                                    </div>
                                    <button class="btn-sm" type="button" data-action="test-vision">测试识图</button>
                                </div>
                                <div style="margin-top: 4px;">
                                    <label class="input-label">填充间隔（毫秒）</label>
                                    <input class="input-field" type="number" data-setting="autoFillDelay" placeholder="500" min="200" max="5000" style="width: 120px;">
                                </div>
                                <div style="margin-top: 8px;">
                                    <label class="input-label">采集翻页间隔（毫秒）</label>
                                    <input class="input-field" type="number" data-setting="collectionDelay" placeholder="120" min="0" max="2000" style="width: 120px;">
                                </div>
                            </div>
                        </section>

                        <section class="card">
                            <button class="button danger full" type="button" data-action="clear">清空当前试卷数据</button>
                        </section>
                        <div class="footer">v${APP.version} · 数据仅保存在当前浏览器</div>
                    </main>
                </section>
            `;

            this.shadow.append(style, wrapper);
            this.bind();
            this.applySettings();
            this.refresh();
        }

        $(selector) {
            return this.shadow?.querySelector(selector) || null;
        }

        providerOptionsHtml() {
            return AI_PROVIDER_PRESETS.map(preset => `<option value="${preset.id}">${preset.name}</option>`).join('');
        }

        updateProviderNote() {
            const settings = this.settingsStore.load();
            const preset = getAiProviderPreset(settings.aiProviderPreset || 'custom');
            const note = this.$('[data-role="provider-note"]');
            if (note) note.textContent = preset.note || '可手动填写任意 OpenAI-compatible 配置。';
        }

        applyProviderPreset(id) {
            const preset = getAiProviderPreset(id);
            const settings = this.settingsStore.load();
            settings.aiProviderPreset = preset.id;
            if (preset.id !== 'custom') {
                settings.aiApiProtocol = preset.protocol || 'openai';
                settings.aiApiBase = preset.apiBase || settings.aiApiBase;
                settings.aiModel = preset.model || settings.aiModel;
                settings.imageQuestionMode = preset.imageQuestionMode || settings.imageQuestionMode || 'auto';
                settings.imageSendMode = preset.imageSendMode || settings.imageSendMode || 'auto';
                if (!normalizeText(settings.aiApiKey) && preset.defaultApiKey) {
                    settings.aiApiKey = preset.defaultApiKey;
                }
            }
            this.settingsStore.save(settings);
            this.applySettings();
            this.updateProviderNote();
            if (preset.id !== 'custom') {
                const hint = preset.allowEmptyKey || isLocalApiEndpoint(preset.apiBase)
                    ? `已套用：${preset.name}。请确认本地服务已启动（本地地址无需额外配置云端密钥）。`
                    : `已套用：${preset.name}。请确认 API Key 和模型是否已在控制台开通。`;
                this.setAiStatus(hint, 'active');
            }
        }

        getAvailableModelOptions(settingsOverride = null) {
            const settings = settingsOverride || this.settingsStore.load();
            const preset = getAiProviderPreset(settings.aiProviderPreset || 'custom');
            const apiBase = normalizeText(settings.aiApiBase || preset.apiBase || '');
            const cacheKey = normalizeModelCacheKey(apiBase);

            let curated = Array.isArray(preset?.models)
                ? preset.models.map(normalizeModelOption).filter(Boolean)
                : [];
            if ((!curated.length || preset.id === 'custom') && cacheKey) {
                const matchedPresets = AI_PROVIDER_PRESETS.filter(item =>
                    item.id !== 'custom' && normalizeModelCacheKey(item.apiBase) === cacheKey
                );
                curated = matchedPresets.flatMap(item =>
                    (Array.isArray(item.models) ? item.models : []).map(normalizeModelOption).filter(Boolean)
                );
            }

            const curatedById = new Map();
            curated.forEach(item => {
                if (!curatedById.has(item.id)) curatedById.set(item.id, item);
            });

            const fetched = getCachedFetchedModels(apiBase);
            const merged = [];
            const seen = new Set();
            const pushOption = option => {
                const normalized = normalizeModelOption(option);
                if (!normalized || seen.has(normalized.id)) return;
                seen.add(normalized.id);
                merged.push(normalized);
            };

            if (fetched.length > 0 && (preset.id === 'polystrata-local' || preset.id === 'custom')) {
                const fetchedById = new Map(fetched.map(item => [item.id, item]));
                const defaultId = normalizeText(preset.model);
                if (defaultId && fetchedById.has(defaultId)) {
                    pushOption(curatedById.get(defaultId) || fetchedById.get(defaultId));
                }
                fetched.forEach(item => {
                    pushOption(curatedById.get(item.id) || item);
                });
            } else {
                curated.forEach(pushOption);
                fetched.forEach(item => {
                    pushOption(curatedById.get(item.id) || item);
                });
            }
            return merged;
        }

        syncModelSelectFromInput(modelValue = '') {
            const select = this.$('[data-role="model-select"]');
            if (!select) return;
            const target = normalizeText(modelValue);
            const hasOption = Array.from(select.options).some(opt => opt.value !== '__custom__' && opt.value === target);
            select.value = hasOption ? target : '__custom__';
        }

        updateModelOptions(settingsOverride = null) {
            const select = this.$('[data-role="model-select"]');
            if (!select) return;
            const settings = settingsOverride || this.settingsStore.load();
            const options = this.getAvailableModelOptions(settings);
            const modelInput = this.$('[data-setting="aiModel"]');
            const currentModel = normalizeText(modelInput?.value ?? settings.aiModel ?? '');

            select.textContent = '';
            options.forEach(item => {
                const optionEl = document.createElement('option');
                optionEl.value = item.id;
                optionEl.textContent = item.label;
                select.appendChild(optionEl);
            });

            const customOption = document.createElement('option');
            customOption.value = '__custom__';
            customOption.textContent = options.length
                ? '自定义填写（在下方输入框手填）…'
                : '手动填写（或点右侧“拉取列表”）…';
            select.appendChild(customOption);

            this.syncModelSelectFromInput(currentModel);
        }

        getEmbedProviderPreset(id) {
            const presets = {
                'local-qwen3': { apiBase: 'http://127.0.0.1:18086/v1', model: 'Qwen/Qwen3-Embedding-0.6B', dimensions: 512 },
                'dashscope-v4': { apiBase: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'text-embedding-v4', dimensions: 1024 },
                'openai-small': { apiBase: 'https://api.openai.com/v1', model: 'text-embedding-3-small', dimensions: 512 },
            };
            return presets[id] || null;
        }

        applyEmbedProviderPreset(id) {
            const preset = this.getEmbedProviderPreset(id);
            const settings = this.settingsStore.load();
            settings.ragEmbedPreset = id || 'custom';
            if (preset) {
                settings.ragEmbedApiBase = preset.apiBase;
                settings.ragEmbedModel = preset.model;
                settings.ragEmbedDimensions = preset.dimensions;
            }
            this.settingsStore.save(settings);
            this.applySettings();
            if (preset) {
                this.setRagStatus(`已套用 Embedding 预设：${preset.model}（维度 ${preset.dimensions}）`, 'active');
            }
        }

        setRagStatus(message, tone = 'normal') {
            const node = this.$('[data-role="rag-status"]');
            if (!node) return;
            node.textContent = message;
            node.dataset.tone = tone;
        }

        updateRagStatus(settingsOverride = null) {
            const summaryNode = this.$('[data-role="rag-summary"]');
            if (!summaryNode || !this.questionBank) return;
            const settings = settingsOverride || this.settingsStore.load();
            const stats = this.questionBank.getStats(settings);
            if (!stats.total) {
                summaryNode.textContent = '未导入题库；支持脚本导出的 .md、汇总版 .md 及纯文本笔记（可多选去重合并）';
                return;
            }
            const parts = [`已导入 ${stats.files} 个文件`];
            if (stats.questions) parts.push(`${stats.questions} 题（有答案 ${stats.answered}${stats.verified ? `，官方已核 ${stats.verified}` : ''}）`);
            if (stats.notes) parts.push(`${stats.notes} 段笔记`);
            if (settings.ragEmbedEnabled) {
                parts.push(`向量 ${stats.indexed}/${stats.total}（${stats.vectorStorageMode}）`);
            }
            summaryNode.textContent = parts.join(' · ');
        }

        renderRagProbeResults(res) {
            const box = this.$('[data-role="rag-probe-results"]');
            if (!box) return;
            box.textContent = '';
            if (!res?.hits?.length) {
                const empty = document.createElement('div');
                empty.className = 'ai-status';
                empty.textContent = '未检索到相关条目。';
                box.appendChild(empty);
                return;
            }
            res.hits.slice(0, 3).forEach((hit, idx) => {
                const card = document.createElement('div');
                card.className = 'rag-hit';
                const meta = document.createElement('div');
                meta.className = 'rag-hit-meta';
                const vecText = hit.vectorScore !== null ? ` · 语义 ${hit.vectorScore.toFixed(3)}` : '';
                const directText = hit.directEligible ? ' · 可直填' : (hit.directRejectReason ? ` · ${hit.directRejectReason}` : '');
                meta.textContent = `#${idx + 1} [${hit.entry.type || '笔记'}] BM25 ${hit.bm25.toFixed(1)} · 相似度 ${hit.editSim.toFixed(2)}${vecText}${directText}`;
                const stem = document.createElement('div');
                stem.textContent = (hit.entry.kind === 'note' ? hit.entry.noteText : hit.entry.question || '').slice(0, 90);
                card.appendChild(meta);
                card.appendChild(stem);
                if (hit.entry.answerNormalized) {
                    const ans = document.createElement('div');
                    ans.style.color = '#059669';
                    ans.textContent = `答案：${hit.entry.answerRaw || hit.entry.answerNormalized}`;
                    card.appendChild(ans);
                }
                box.appendChild(card);
            });
        }

        markPresetCustomForManualEdit(key) {
            if (!['aiApiBase', 'aiApiProtocol'].includes(key)) return;
            const settings = this.settingsStore.load();
            if ((settings.aiProviderPreset || 'custom') === 'custom') return;
            settings.aiProviderPreset = 'custom';
            this.settingsStore.save(settings);
            const presetInput = this.$('[data-setting="aiProviderPreset"]');
            if (presetInput) presetInput.value = 'custom';
            this.updateProviderNote();
        }

        bind() {
            this.$('.launcher').addEventListener('click', () => this.toggle());
            this.$('[data-action="close"]').addEventListener('click', () => this.close());
            this.shadow.querySelectorAll('[data-action]').forEach(button => {
                const action = button.dataset.action;
                if (action === 'close') return;
                button.addEventListener('click', () => {
                    this.saveSettingsFromInputs();
                    this.handlers[action]?.();
                });
            });

            this.shadow.querySelectorAll('[data-setting]').forEach(input => {
                const eventType = (input.type === 'text' || input.type === 'password' || input.type === 'number') ? 'change' : 'change';
                input.addEventListener(eventType, () => {
                    const settings = this.settingsStore.load();
                    const key = input.dataset.setting;
                    if (input.type === 'checkbox') {
                        settings[key] = input.checked;
                    } else if (input.type === 'number') {
                        settings[key] = Number(input.value) || undefined;
                    } else {
                        settings[key] = input.value;
                    }
                    this.settingsStore.save(settings);
                    if (key === 'aiProviderPreset') {
                        this.applyProviderPreset(input.value);
                        return;
                    }
                    if (key === 'ragEmbedPreset') {
                        this.applyEmbedProviderPreset(input.value);
                        return;
                    }
                    if (key === 'ragEmbedApiBase' && settings.ragEmbedPreset && settings.ragEmbedPreset !== 'custom') {
                        settings.ragEmbedPreset = 'custom';
                        this.settingsStore.save(settings);
                        const ep = this.$('[data-setting="ragEmbedPreset"]');
                        if (ep) ep.value = 'custom';
                    }
                    this.markPresetCustomForManualEdit(key);
                    this.updateProviderNote();
                    if (key === 'aiApiBase' || key === 'aiApiProtocol') {
                        this.updateModelOptions();
                    } else if (key === 'aiModel') {
                        this.syncModelSelectFromInput(input.value);
                    } else if (key.startsWith('rag')) {
                        this.updateRagStatus(settings);
                    }
                    this.handlers.settings?.(settings);
                });
                if (input.dataset.setting === 'aiModel') {
                    input.addEventListener('input', () => {
                        this.syncModelSelectFromInput(input.value);
                    });
                }
                // 文本输入也监听 blur，确保值保存
                if (input.type === 'text' || input.type === 'password' || input.type === 'number') {
                    input.addEventListener('blur', () => {
                        const settings = this.settingsStore.load();
                        const key = input.dataset.setting;
                        if (input.type === 'number') {
                            settings[key] = Number(input.value) || undefined;
                        } else {
                            settings[key] = input.value;
                        }
                        this.settingsStore.save(settings);
                        this.markPresetCustomForManualEdit(key);
                        if (key === 'aiApiBase' || key === 'aiApiProtocol') {
                            this.updateModelOptions();
                        } else if (key === 'aiModel') {
                            this.syncModelSelectFromInput(input.value);
                        }
                    });
                }
            });
            const modelSelect = this.$('[data-role="model-select"]');
            if (modelSelect) {
                modelSelect.addEventListener('change', () => {
                    const selected = modelSelect.value;
                    const modelInput = this.$('[data-setting="aiModel"]');
                    if (selected === '__custom__') {
                        if (modelInput) {
                            modelInput.focus();
                            modelInput.select?.();
                        }
                        return;
                    }
                    if (modelInput) modelInput.value = selected;
                    const settings = this.settingsStore.load();
                    settings.aiModel = selected;
                    this.settingsStore.save(settings);
                    this.handlers.settings?.(settings);
                });
            }
            const ragFileInput = this.$('[data-role="rag-file-input"]');
            if (ragFileInput) {
                ragFileInput.addEventListener('change', async () => {
                    const files = Array.from(ragFileInput.files || []);
                    ragFileInput.value = '';
                    if (!files.length) return;
                    const entries = [];
                    for (const file of files) {
                        try {
                            entries.push({ name: file.name, text: await file.text() });
                        } catch (error) {
                            this.setRagStatus(`读取文件 ${file.name} 失败：${error?.message || error}`, 'error');
                        }
                    }
                    if (entries.length) this.handlers['rag-files']?.(entries);
                });
            }
            this.bindStudyControls();
        }

        saveSettingsFromInputs() {
            if (!this.shadow) return this.settingsStore.load();
            const settings = this.settingsStore.load();
            this.shadow.querySelectorAll('[data-setting]').forEach(input => {
                const key = input.dataset.setting;
                if (!key) return;
                if (input.type === 'checkbox') {
                    settings[key] = input.checked;
                } else if (input.type === 'number') {
                    settings[key] = Number(input.value) || undefined;
                } else {
                    const value = input.value;
                    // 点击按钮时先同步当前输入框。API Key 字段若为空，不在这里删除已有 Key，
                    // 避免密码框被浏览器/脚本管理器清空显示值时误删配置。用户手动清空仍会由 change/blur 保存。
                    if ((key === 'aiApiKey' || key === 'ragEmbedApiKey') && !value && settings[key]) return;
                    settings[key] = value;
                }
            });
            this.settingsStore.save(settings);
            return settings;
        }

        studyDefaults() {
            return {
                enabled: true,
                playbackRate: 1.5,
                autoplay: true,
                skipQuiz: false,
                solveQuizWithAi: true,
                autoSubmitQuiz: true,
            };
        }

        loadStudySettings() {
            try {
                const parsed = JSON.parse(localStorage.getItem('CX_STUDY_AUTOPLAYER_SETTINGS') || '{}');
                return { ...this.studyDefaults(), ...parsed };
            } catch {
                return { ...this.studyDefaults() };
            }
        }

        saveStudySettings(settings) {
            const merged = { ...this.studyDefaults(), ...(settings || {}) };
            try {
                const existing = JSON.parse(localStorage.getItem('CX_STUDY_AUTOPLAYER_SETTINGS') || '{}');
                localStorage.setItem('CX_STUDY_AUTOPLAYER_SETTINGS', JSON.stringify({ ...existing, ...merged }));
            } catch {
                localStorage.setItem('CX_STUDY_AUTOPLAYER_SETTINGS', JSON.stringify(merged));
            }
            return merged;
        }

        getStudyPlayer() {
            return window.cxStudyAutoPlayer || window['cx-study-autoplayer'] || null;
        }

        bindStudyControls() {
            this.shadow.querySelectorAll('[data-study-setting]').forEach(input => {
                input.addEventListener('change', () => {
                    const key = input.dataset.studySetting;
                    const value = input.type === 'checkbox' ? Boolean(input.checked) : Number(input.value);
                    this.updateStudySettings({ [key]: value });
                });
            });
            this.shadow.querySelectorAll('[data-study-action]').forEach(button => {
                button.addEventListener('click', () => {
                    const action = button.dataset.studyAction;
                    if (action === 'start') {
                        this.updateStudySettings({ enabled: true });
                        const player = this.getStudyPlayer();
                        if (player?.start) {
                            player.start();
                            this.setStudyStatus('自动刷课已启动', 'active');
                        } else {
                            this.setStudyStatus('已保存开启状态；请确认当前是课程学习页', 'active');
                        }
                    } else if (action === 'stop') {
                        this.updateStudySettings({ enabled: false });
                        this.setStudyStatus('自动刷课已暂停', 'normal');
                    }
                });
            });
        }

        updateStudySettings(patch = {}) {
            const settings = this.saveStudySettings({ ...this.loadStudySettings(), ...patch });
            const player = this.getStudyPlayer();
            if (player?._updateSettings) {
                player._updateSettings(patch);
            } else {
                try {
                    window.dispatchEvent(new CustomEvent('cx-study-autoplayer-settings', { detail: settings }));
                } catch {}
            }
            this.applyStudySettings();
            this.setStudyStatus(settings.enabled ? '自动刷课已开启' : '自动刷课已关闭', settings.enabled ? 'active' : 'normal');
        }

        applyStudySettings() {
            const settings = this.loadStudySettings();
            this.shadow?.querySelectorAll('[data-study-setting]').forEach(input => {
                const key = input.dataset.studySetting;
                const value = settings[key];
                if (input.type === 'checkbox') input.checked = Boolean(value);
                else input.value = value ?? '';
            });
            const isStudyPage = /\/mycourse\/studentstudy/i.test(location.href);
            const player = this.getStudyPlayer();
            if (!isStudyPage) {
                this.setStudyStatus('自动刷课只在课程学习页生效；设置会保存在本浏览器', 'normal');
            } else if (player) {
                this.setStudyStatus(settings.enabled ? '自动刷课模块已连接' : '自动刷课模块已关闭', settings.enabled ? 'active' : 'normal');
            } else {
                this.setStudyStatus('等待自动刷课模块加载…', 'normal');
            }
        }

        setStudyStatus(text, tone = 'normal') {
            const node = this.$('[data-role="study-status"]');
            if (!node) return;
            node.textContent = text;
            node.dataset.tone = tone;
        }

        on(action, handler) {
            this.handlers[action] = handler;
        }

        applySettings() {
            const settings = this.settingsStore.load();
            this.shadow.querySelectorAll('[data-setting]').forEach(input => {
                const key = input.dataset.setting;
                const value = settings[key];
                if (input.type === 'checkbox') {
                    input.checked = Boolean(value);
                } else {
                    if (value !== undefined && value !== '') {
                        input.value = value;
                    }
                }
            });
            this.updateProviderNote();
            this.updateModelOptions(settings);
            this.updateRagStatus(settings);
            this.applyStudySettings();
        }

        toggle() {
            this.opened ? this.close() : this.open();
        }

        open() {
            this.opened = true;
            this.$('.panel').classList.add('open');
            this.refresh();
        }

        close() {
            this.opened = false;
            this.$('.panel').classList.remove('open');
        }

        setStatus(message, tone = 'normal') {
            const element = this.$('[data-role="status"]');
            if (!element) return;
            element.textContent = message;
            element.dataset.tone = tone;
            this.logs.unshift({ message, tone, at: Date.now() });
            this.logs = this.logs.slice(0, 10);
        }

        setAiStatus(message, tone = 'normal') {
            const element = this.$('[data-role="ai-status"]');
            if (element) {
                element.textContent = message;
                element.dataset.tone = tone;
            }
        }

        refresh() {
            if (!this.shadow) return;
            const session = this.store.load();
            const stats = this.store.stats(session);
            const mode = session?.mode || 'unknown';
            const modeText = mode === 'practice-vue'
                ? '随堂练习'
                : mode === 'long-page'
                    ? '长卷同页'
                    : mode === 'paged'
                        ? '逐题换页'
                        : mode === 'batch'
                            ? '后台批量'
                            : mode === 'ai-paged'
                                ? 'AI 逐题'
                                : '等待识别';

            this.$('[data-role="mode"]').textContent = modeText;
            this.$('[data-role="paper-title"]').textContent = session?.paperTitle || document.title || '等待识别试卷';
            this.$('[data-stat="answers"]').textContent = String(stats.answerCount);
            this.$('[data-stat="processed"]').textContent = String(stats.processedCount);
            this.$('[data-stat="skipped"]').textContent = String(stats.skippedCount);
            this.$('[data-stat="total"]').textContent = stats.total || '—';

            const percent = stats.total
                ? Math.min(100, Math.round((stats.processedCount / stats.total) * 100))
                : stats.processedCount ? Math.min(95, stats.processedCount) : 0;
            this.$('[data-role="progress-bar"]').style.width = `${percent}%`;

            const startButton = this.$('[data-action="start"]');
            const pauseButton = this.$('[data-action="pause"]');
            const exportButtons = ['excel', 'markdown', 'json'].map(action => this.$(`[data-action="${action}"]`));
            startButton.disabled = Boolean(session?.active);
            startButton.textContent = session?.items?.length || session?.skipped?.length ? '继续采集' : '开始采集';
            pauseButton.disabled = !session?.active;
            const batchSupported = this.store.adapter.supportsBatchCollection();
            const batchButton = this.$('[data-action="batch"]');
            batchButton.hidden = !batchSupported;
            batchButton.disabled = Boolean(session?.active);
            this.$('[data-role="batch-hint"]').hidden = !batchSupported;
            exportButtons.filter(Boolean).forEach(button => { button.disabled = stats.questionCount === 0; });

            const skippedList = this.$('[data-role="skipped-list"]');
            const recent = (session?.skipped || []).slice(-4).reverse();
            skippedList.classList.toggle('visible', recent.length > 0);
            skippedList.innerHTML = recent.length
                ? `<strong>最近暂无答案</strong>${recent.map(item => `<div class="skipped-item">第 ${item.order || '?'} 题：${this.escape(item.reason)}</div>`).join('')}`
                : '';

            if (session?.active) {
                this.setStatus(`采集中：${stats.processedCount}${stats.total ? ` / ${stats.total}` : ''}，已获取 ${stats.answerCount} 个答案`, 'active');
            } else if (session?.phase === 'completed') {
                this.setStatus(`采集完成，共获取 ${stats.answerCount} 个正确答案`, 'success');
            } else if (session?.phase === 'error') {
                this.setStatus(session.message || '采集发生错误', 'error');
            } else if (session?.phase === 'paused') {
                this.setStatus(`已暂停，进度已保存：${stats.answerCount} 个正确答案`, 'normal');
            }
        }

        escape(value) {
            const element = document.createElement('div');
            element.textContent = String(value || '');
            return element.innerHTML;
        }
    }

    class Collector {
        constructor(adapter, store, settingsStore, ui) {
            this.adapter = adapter;
            this.store = store;
            this.settingsStore = settingsStore;
            this.ui = ui;
            this.busy = false;
            this.resumeTimer = null;
            this.batchController = null;
        }

        createSession(mode) {
            const session = this.store.create(mode);
            session.active = true;
            session.phase = mode === 'paged' ? 'positioning' : 'collecting';
            return session;
        }

        async start() {
            if (this.busy) return;
            const detectedMode = this.adapter.detectMode();
            let session = this.store.load();

            if (session?.active) {
                this.ui.setStatus('采集任务已经在运行', 'active');
                await this.resume();
                return;
            }

            if (detectedMode === 'practice-vue') {
                const hasOldData = Boolean(session?.items?.length || session?.skipped?.length);
                if (hasOldData && !confirm('检测到已有采集数据。随堂练习模式将重新读取当前活动并覆盖同题号内容，是否继续？')) return;
                session ||= this.createSession('practice-vue');
                session.mode = 'practice-vue';
                session.active = true;
                session.phase = 'collecting';
                session.total = Math.max(session.total || 0, this.adapter.detectTotal());
                this.store.save(session);
                await this.collectVuePractice();
                return;
            }

            if (detectedMode === 'long-page') {
                const hasOldData = Boolean(session?.items?.length || session?.skipped?.length);
                if (hasOldData && !confirm('检测到已有采集数据。长卷模式将重新扫描当前整页并合并覆盖同题号内容，是否继续？')) return;
                session ||= this.createSession('long-page');
                session.mode = 'long-page';
                session.active = true;
                session.phase = 'collecting';
                session.total = Math.max(session.total || 0, this.adapter.detectTotal(), this.adapter.getQuestionNodes().length);
                this.store.save(session);
                await this.collectLongPage();
                return;
            }

            if (session && (session.items.length || session.skipped.length)) {
                const stats = this.store.stats(session);
                const resume = confirm(`检测到已保存的进度：已处理 ${stats.processedCount} 题，已获取 ${stats.answerCount} 个答案。\n\n确定：从缺失题继续；取消：保留数据但不启动。`);
                if (!resume) {
                    this.ui.refresh();
                    return;
                }
                session.mode = 'paged';
                session.active = true;
                session.phase = 'resuming';
                session.targetOrder = this.store.firstMissing(session);
                session.message = '';
            } else {
                session = this.createSession('paged');
                const current = this.adapter.getCurrentOrder();
                session.targetOrder = current > 1 ? 1 : current || 1;
            }

            session.total = Math.max(session.total || 0, this.adapter.detectTotal());
            if (!this.store.save(session)) {
                this.ui.setStatus('无法保存采集进度，请检查浏览器存储空间', 'error');
                return;
            }
            this.ui.refresh();
            await this.resume();
        }

        pause(reason = '用户暂停采集') {
            this.batchController?.abort();
            const session = this.store.load();
            if (!session) return;
            session.active = false;
            session.phase = 'paused';
            session.message = reason;
            this.store.save(session);
            this.ui.refresh();
            this.ui.setStatus(`${reason}，当前进度已保存`, 'normal');
        }

        clear() {
            const session = this.store.load();
            const stats = this.store.stats(session);
            if ((stats.answerCount || stats.skippedCount) && !confirm(`将清空当前试卷的 ${stats.questionCount} 道题（其中 ${stats.answerCount} 道有答案、${stats.skippedCount} 道暂无答案），是否继续？`)) return;
            this.batchController?.abort();
            this.store.clear();
            this.ui.refresh();
            this.ui.setStatus('已清空当前试卷数据', 'normal');
        }

        finish(session, phase = 'completed', message = '') {
            session.active = false;
            session.phase = phase;
            session.message = message;
            session.completedAt = Date.now();
            session.pendingAnswerOrder = null;
            this.store.save(session);
            this.ui.refresh();
            const stats = this.store.stats(session);
            if (phase === 'completed') this.ui.setStatus(`采集完成：共采集 ${stats.questionCount} 道题，其中 ${stats.answerCount} 道有答案，${stats.skippedCount} 道暂无答案`, 'success');
            else if (phase === 'error') this.ui.setStatus(message || '采集失败', 'error');
            else this.ui.setStatus(message || '采集已暂停', 'normal');
        }

        async scanCurrentPage() {
            if (this.adapter.detectMode() === 'practice-vue') {
                await this.collectVuePractice();
                return;
            }
            if (this.busy) return;
            this.busy = true;
            try {
                const nodes = this.adapter.getQuestionNodes();
                if (!nodes.length) throw new Error('当前页面没有识别到题目');
                let session = this.store.load() || this.store.create(nodes.length > 1 ? 'long-page' : 'paged');
                session.mode = nodes.length > 1 ? 'long-page' : 'paged';
                session.total = Math.max(session.total || 0, this.adapter.detectTotal(), nodes.length);

                nodes.forEach((node, index) => {
                    const item = this.adapter.parseQuestion(node, index + 1);
                    if (!item) return;
                    if (item.answer) this.store.addItem(session, item);
                    else this.store.addSkipped(session, item, '当前页面未显示正确答案');
                });

                session.active = false;
                session.phase = 'paused';
                session.message = '已扫描当前页';
                this.store.save(session);
                this.ui.refresh();
                const stats = this.store.stats(session);
                this.ui.setStatus(`当前页扫描完成：共采集 ${stats.questionCount} 道题，其中 ${stats.answerCount} 道有答案；整卷请点击“开始 / 继续采集”`, 'success');
            } catch (error) {
                this.ui.setStatus(error.message || '扫描当前页失败', 'error');
            } finally {
                this.busy = false;
            }
        }

        async fetchBatchQuestion(order, baseUrl, signal) {
            const url = this.adapter.getBatchPageUrl(order, baseUrl);
            const requestController = new AbortController();
            const abortRequest = () => requestController.abort();
            signal.addEventListener('abort', abortRequest, { once: true });
            if (signal.aborted) requestController.abort();
            const timer = setTimeout(abortRequest, APP.batchRequestTimeout);
            try {
                const response = await fetch(url, {
                    method: 'GET', credentials: 'same-origin', cache: 'no-store',
                    signal: requestController.signal,
                });
                if (!response.ok) throw new Error(`第 ${order} 题读取失败（HTTP ${response.status}），已保留进度`);
                const responseUrl = new URL(response.url);
                const requestedUrl = new URL(url);
                if (responseUrl.origin !== requestedUrl.origin || responseUrl.pathname !== requestedUrl.pathname ||
                    ['courseId', 'classId', 'tId', 'id', 'start'].some(key => responseUrl.searchParams.get(key) !== requestedUrl.searchParams.get(key))) {
                    throw new Error('后台读取被重定向，请确认登录状态后重试；已读取进度会保留');
                }
                const html = await response.text();
                if (signal.aborted) throw new Error('采集已暂停');
                return this.adapter.parseBatchPage(html, order, response.url);
            } catch (error) {
                if (requestController.signal.aborted && !signal.aborted) {
                    throw new Error(`第 ${order} 题读取超时，请稍后重试；已读取进度会保留`);
                }
                throw error;
            } finally {
                clearTimeout(timer);
                signal.removeEventListener('abort', abortRequest);
            }
        }

        async startBatch() {
            if (this.busy) return;
            if (this.store.load()?.active) {
                this.ui.setStatus('请先暂停当前采集，再启动后台批量采集', 'normal');
                return;
            }
            if (!this.adapter.supportsBatchCollection()) {
                this.ui.setStatus('当前页面不支持后台批量采集，请使用逐题采集', 'error');
                return;
            }
            if (!this.settingsStore.load().autoRevealAnswer) {
                this.ui.setStatus('请先开启“未作答题自动点击显示答案”，再使用后台批量采集', 'normal');
                return;
            }
            const total = this.adapter.detectTotal();
            if (!Number.isInteger(total) || total < 1) {
                this.ui.setStatus('无法识别总题数，请使用逐题采集', 'error');
                return;
            }
            const controller = new AbortController();
            this.batchController = controller;
            this.busy = true;
            const baseUrl = location.href;
            let failure = null;
            try {
                const session = this.store.load() || this.store.create('batch');
                session.mode = 'batch';
                session.active = true;
                session.phase = 'collecting';
                session.message = '';
                session.total = total;
                if (!this.store.save(session)) throw new Error('无法保存采集进度，采集已停止');
                const answered = new Set(session.items.filter(item => normalizeText(item.answer)).map(item => Number(item.order)));
                const pending = Array.from({ length: total }, (_, index) => index + 1).filter(order => !answered.has(order));
                this.ui.refresh();
                const readOrder = async order => {
                    const item = await this.fetchBatchQuestion(order, baseUrl, controller.signal);
                    if (controller.signal.aborted) return;
                    const latest = this.store.load();
                    if (!latest?.active || latest.mode !== 'batch') {
                        controller.abort();
                        return;
                    }
                    if (item.answer) this.store.addItem(latest, item);
                    else this.store.addSkipped(latest, item, item.missingAnswerReason || '后台页面未提供正确答案');
                    latest.lastOrder = order;
                    if (!this.store.save(latest)) throw new Error('无法保存采集进度，采集已停止');
                    this.ui.refresh();
                };
                // 先验证一题的题号和题目结构，再开启有限并发；无答案题也保存并继续。
                if (pending.length) {
                    this.ui.setStatus(`正在验证第 ${pending[0]} 题的后台读取…`, 'active');
                    await readOrder(pending.shift());
                }
                let nextIndex = 0;
                const worker = async () => {
                    while (!controller.signal.aborted && nextIndex < pending.length) {
                        const order = pending[nextIndex++];
                        try {
                            await readOrder(order);
                            await sleep(120);
                        } catch (error) {
                            if (!controller.signal.aborted) {
                                failure = error;
                                controller.abort();
                            }
                        }
                    }
                };
                await Promise.all(Array.from({ length: APP.batchConcurrency }, worker));
                if (failure) throw failure;
                const latest = this.store.load();
                if (!controller.signal.aborted && latest?.active) this.finish(latest, 'completed');
            } catch (error) {
                const wasAborted = controller.signal.aborted;
                controller.abort();
                const latest = this.store.load();
                if (latest?.active) this.finish(latest, 'error', error.message || '后台批量采集失败，已读取进度会保留');
                else if (!wasAborted) this.ui.setStatus(error.message || '后台批量采集失败', 'error');
            } finally {
                this.busy = false;
                if (this.batchController === controller) this.batchController = null;
            }
        }

        async collectVuePractice() {
            if (this.busy) return;
            this.busy = true;
            try {
                this.ui.setStatus('正在读取随堂练习题目数据…', 'active');
                const context = await this.adapter.waitForVuePractice();
                if (!context) throw new Error('未读取到随堂练习的题目数据');

                const items = this.adapter.getVuePracticeItems();
                if (!items.length) throw new Error('随堂练习题目解析失败');

                let session = this.store.load() || this.createSession('practice-vue');
                session.mode = 'practice-vue';
                session.active = true;
                session.phase = 'collecting';
                session.paperTitle = this.adapter.getPaperTitle();
                session.total = Math.max(session.total || 0, items.length);

                for (const item of items) {
                    if (item.answer) this.store.addItem(session, item);
                    else this.store.addSkipped(session, item, '题目数据中未提供正确答案');
                }

                this.finish(session, 'completed');
            } catch (error) {
                const session = this.store.load() || this.store.create('practice-vue');
                this.finish(session, 'error', error.message || '随堂练习采集失败');
            } finally {
                this.busy = false;
            }
        }

        async settleLongPage() {
            const originalX = scrollX;
            const originalY = scrollY;
            let lastCount = 0;
            let stableRounds = 0;

            for (let round = 0; round < 20 && stableRounds < 2; round += 1) {
                const count = this.adapter.getQuestionNodes().length;
                if (count === lastCount) stableRounds += 1;
                else {
                    lastCount = count;
                    stableRounds = 0;
                }
                window.scrollTo(0, document.documentElement.scrollHeight);
                await sleep(180);
            }
            window.scrollTo(originalX, originalY);
            await sleep(100);
        }

        async collectLongPage() {
            if (this.busy) return;
            this.busy = true;
            try {
                this.ui.setStatus('正在等待长卷题目加载完成…', 'active');
                await this.settleLongPage();
                const nodes = this.adapter.getQuestionNodes();
                if (nodes.length <= 1) throw new Error('未检测到长卷页面，请改用逐题采集');

                let session = this.store.load() || this.createSession('long-page');
                session.active = true;
                session.mode = 'long-page';
                session.phase = 'collecting';
                session.total = Math.max(session.total || 0, this.adapter.detectTotal(), nodes.length);
                this.store.save(session);

                for (let index = 0; index < nodes.length; index += 1) {
                    session = this.store.load() || session;
                    if (!session.active) break;
                    const node = nodes[index];
                    let item = this.adapter.parseQuestion(node, index + 1);
                    if (!item) continue;

                    if (!item.answer) {
                        const loaded = await this.adapter.waitForAnswer(node, item.order || index + 1, APP.answerGraceTimeout);
                        if (loaded?.item) item = loaded.item;
                    }

                    const settings = this.settingsStore.load();
                    if (!item.answer && settings.autoRevealAnswer) {
                        const reveal = this.adapter.findShowAnswer(node);
                        if (reveal && this.adapter.isSafeInlineReveal(reveal)) {
                            reveal.click();
                            const revealed = await this.adapter.waitForAnswer(node, item.order || index + 1, APP.answerRevealTimeout);
                            if (revealed?.item) item = revealed.item;
                        }
                    }

                    if (item.answer) this.store.addItem(session, item);
                    else {
                        const reveal = this.adapter.findShowAnswer(node);
                        const reason = reveal && !this.adapter.isSafeInlineReveal(reveal)
                            ? '显示答案会离开长卷页面，已跳过'
                            : '未识别到正确答案';
                        this.store.addSkipped(session, item, reason);
                    }

                    session.lastOrder = item.order;
                    this.store.save(session);
                    this.ui.refresh();
                    if (index % 8 === 7) await sleep(40);
                }

                session = this.store.load() || session;
                if (session.active) this.finish(session, 'completed');
            } catch (error) {
                const session = this.store.load() || this.store.create('long-page');
                this.finish(session, 'error', error.message || '长卷采集失败');
            } finally {
                this.busy = false;
            }
        }

        navigationGuard(session, action) {
            const now = Date.now();
            const currentOrder = this.adapter.getCurrentOrder();
            // 基于题号是否变化来判断：如果 action 相同且题号也没变，才增加失败计数
            const orderUnchanged = currentOrder > 0 && Number(session.lastGuardedOrder) === currentOrder;
            if (session.lastAction === action && now - Number(session.lastActionAt || 0) < 30000 && orderUnchanged) {
                session.jumpAttempts[action] = Number(session.jumpAttempts[action] || 0) + 1;
            } else {
                session.jumpAttempts[action] = 1;
            }
            session.lastAction = action;
            session.lastActionAt = now;
            session.lastGuardedOrder = currentOrder;
            return session.jumpAttempts[action] <= APP.maxJumpAttempts;
        }

        navigate(element, session, action) {
            if (!element) return false;
            if (!this.navigationGuard(session, action)) {
                this.finish(session, 'error', `连续执行"${action}"仍未成功，已停止以避免循环刷新`);
                return false;
            }
            if (!this.store.save(session)) {
                this.finish(session, 'error', '无法保存进度，采集已停止');
                return false;
            }

            const oldHref = location.href;
            const previousSignature = this.adapter.getQuestionSignature();
            const previousOrder = this.adapter.getCurrentOrder();
            const targetOrder = Number(session.targetOrder) || 0;
            const settings = this.settingsStore.load();
            const delay = clampNumber(settings.collectionDelay, 0, 2000, APP.navigationDelay);
            const revealing = /^reveal-answer-/.test(action);

            setTimeout(() => {
                try {
                    element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
                    element.click();
                } catch (error) {
                    const href = element.href || element.getAttribute?.('href');
                    if (href && !/^javascript:/i.test(href)) {
                        location.assign(href);
                        return;
                    }
                    console.error('[CXAE] 点击导航失败。', error);
                }

                // 同页切题不再固定等待 1.6 秒；题号、题干或答案一发生变化就继续。
                (async () => {
                    if (revealing) {
                        const node = this.adapter.getCurrentQuestionNode(previousOrder);
                        await this.adapter.waitForAnswer(node, previousOrder, APP.answerRevealTimeout);
                    } else {
                        await this.adapter.waitForQuestionSwitch(
                            previousSignature,
                            targetOrder,
                            APP.aiNavigationTimeout
                        );
                    }
                    const latest = this.store.load();
                    if (latest?.active && location.href === oldHref) this.resume();
                })();
            }, delay);
            return true;
        }

        async moveToTarget(session, target) {
            const current = await this.adapter.waitForStableCurrentOrder();
            if (current === target) {
                session.phase = 'collecting';
                session.targetOrder = null;
                this.store.save(session);
                return false;
            }

            if (!(current > 0)) {
                this.finish(session, 'error', `无法识别当前题号，已停止以避免反复刷新第 ${target} 题`);
                return false;
            }

            const navigation = this.adapter.findQuestionNavigationTarget(target, current);
            if (!navigation?.element) {
                const label = current < target ? '下一题' : '上一题';
                this.finish(session, 'error', `已识别到第 ${target} 题，但无法找到题号按钮或“${label}”控件`);
                return false;
            }

            session.phase = 'resuming';
            session.targetOrder = target;
            this.ui.setStatus(`正在从第 ${current} 题跳转到第 ${target} 题…`, 'active');
            return this.navigate(
                navigation.element,
                session,
                `恢复-${current}-${navigation.method}-${target}`
            );
        }

        async resume() {
            if (this.busy) return;
            let session = this.store.load();
            if (!session?.active || session.mode !== 'paged') return;
            this.busy = true;

            try {
                const question = await this.adapter.waitForQuestion();
                if (!question) {
                    this.finish(session, 'error', '页面加载后没有找到题目');
                    return;
                }

                session.total = Math.max(session.total || 0, this.adapter.detectTotal());

                if (session.phase === 'positioning' || session.phase === 'resuming') {
                    const target = Number(session.targetOrder) || this.store.firstMissing(session);
                    if (session.total && target > session.total) {
                        this.finish(session, 'completed');
                        return;
                    }
                    const navigationStarted = await this.moveToTarget(session, target);
                    if (navigationStarted || !session.active) return;
                    session = this.store.load() || session;
                }

                const currentOrder = await this.adapter.waitForStableCurrentOrder(6000);
                let currentNode = this.adapter.getCurrentQuestionNode(currentOrder);
                let item = this.adapter.parseQuestion(currentNode, currentOrder || 0);
                if (!item) {
                    this.finish(session, 'error', '当前可见题目解析失败');
                    return;
                }
                item.order ||= currentOrder;
                if (!(item.order > 0)) {
                    this.finish(session, 'error', '无法识别当前题号，已停止以避免重复采集');
                    return;
                }

                const isWaitingForReveal = session.phase === 'revealing' &&
                    Number(session.pendingAnswerOrder) === Number(item.order);
                const settings = this.settingsStore.load();
                const canRevealImmediately = !item.answer && !isWaitingForReveal && settings.autoRevealAnswer &&
                    this.adapter.findShowAnswer() &&
                    Number(session.revealAttempts[item.order] || 0) < APP.maxRevealAttempts;
                if (!item.answer && !canRevealImmediately) {
                    const loaded = await this.adapter.waitForAnswer(
                        currentNode,
                        item.order,
                        isWaitingForReveal ? APP.answerRevealTimeout : APP.answerGraceTimeout
                    );
                    if (loaded?.item) {
                        currentNode = loaded.node || currentNode;
                        item = loaded.item;
                    }
                }

                if (!item.answer && settings.autoRevealAnswer && !isWaitingForReveal) {
                    const reveal = this.adapter.findShowAnswer();
                    const attempts = Number(session.revealAttempts[item.order] || 0);
                    if (reveal && attempts < APP.maxRevealAttempts) {
                        session.revealAttempts[item.order] = attempts + 1;
                        session.phase = 'revealing';
                        session.pendingAnswerOrder = item.order;
                        this.ui.setStatus(`第 ${item.order} 题未显示答案，正在点击"显示答案"…`, 'active');
                        this.navigate(reveal, session, `reveal-answer-${item.order}`);
                        return;
                    }
                }

                if (item.answer) this.store.addItem(session, item);
                else {
                    const reason = this.adapter.findShowAnswer()
                        ? '多次显示答案后仍未识别到正确答案'
                        : '页面没有正确答案，也没有显示答案按钮';
                    this.store.addSkipped(session, item, reason);
                }

                session.lastOrder = item.order;
                session.phase = 'collecting';
                session.pendingAnswerOrder = null;
                session.targetOrder = null;
                this.store.save(session);
                this.ui.refresh();

                const stats = this.store.stats(session);
                if (session.total && stats.processedCount >= session.total) {
                    this.finish(session, 'completed');
                    return;
                }

                const nextOrder = this.store.firstMissing(session);
                if (session.total && nextOrder > session.total) {
                    this.finish(session, 'completed');
                    return;
                }

                const navigation = this.adapter.findQuestionNavigationTarget(nextOrder, item.order);
                if (!navigation?.element) {
                    session.active = false;
                    session.phase = 'paused';
                    session.targetOrder = nextOrder;
                    session.message = `已采集第 ${item.order} 题，但检测到共 ${session.total || '?'} 题，无法找到第 ${nextOrder} 题的题号按钮或下一题控件`;
                    this.store.save(session);
                    this.ui.refresh();
                    this.ui.setStatus(session.message, 'error');
                    return;
                }

                session.phase = 'resuming';
                session.targetOrder = nextOrder;
                this.navigate(
                    navigation.element,
                    session,
                    `next-from${item.order}-${navigation.method}-to${nextOrder}`
                );
            } catch (error) {
                session = this.store.load() || session;
                this.finish(session, 'error', error.message || '跨页面采集失败');
            } finally {
                this.busy = false;
            }
        }

        autoResume() {
            clearTimeout(this.resumeTimer);
            const session = this.store.load();
            if (session?.active && session.mode === 'batch') {
                session.active = false;
                session.phase = 'paused';
                session.message = '页面已重新加载，点击“后台批量采集”继续';
                this.store.save(session);
                this.ui.refresh();
                this.ui.setStatus(session.message, 'normal');
                return;
            }
            if (session?.active && session.mode === 'paged') {
                this.resumeTimer = setTimeout(() => this.resume(), 250);
            }
        }
    }

    const adapter = new ChaoxingAdapter();
    const settingsStore = new SettingsStore();
    const store = new SessionStore(adapter);
    const questionBank = new QuestionBankEngine();
    const ui = new AppUI(store, settingsStore, questionBank);
    const aiClient = new AIClient(settingsStore, questionBank);
    const autoFiller = new AutoFiller(adapter, store, ui, aiClient, settingsStore);
    const collector = new Collector(adapter, store, settingsStore, ui);
    const exporter = new Exporter(store, settingsStore);

    function handleExport(method) {
        try {
            exporter[method]();
            ui.setStatus('导出任务已创建', 'success');
        } catch (error) {
            ui.setStatus(error.message || '导出失败', 'error');
        }
    }

    async function handleAiFill() {
        try {
            await autoFiller.aiAutoFill();
        } catch (error) {
            ui.setAiStatus(`AI 答题失败：${error.message || '未知错误'}`, 'error');
        }
    }

    async function handleFillCollected() {
        try {
            await autoFiller.fillFromCollected();
        } catch (error) {
            ui.setAiStatus(`回填失败：${error.message || '未知错误'}`, 'error');
        }
    }

    async function handleFetchModels() {
        ui.setAiStatus('正在从当前接口拉取模型列表…', 'active');
        try {
            const result = await aiClient.fetchAvailableModels();
            ui.updateModelOptions();
            ui.setAiStatus(`已拉取 ${result.models.length} 个模型，可在上方下拉框选择`, 'success');
        } catch (error) {
            ui.setAiStatus(`${error.message || '拉取模型列表失败'}，请直接在下方手动填写模型名`, 'error');
        }
    }

    async function handleTestAi() {
        ui.setAiStatus('正在测试 AI 连接…', 'active');
        try {
            await aiClient.testConnection();
            ui.setAiStatus('AI 连接测试成功！', 'success');
        } catch (error) {
            ui.setAiStatus(`连接失败：${error.message || '未知错误'}`, 'error');
        }
    }

    async function handleRagFiles(entries) {
        ui.setRagStatus(`正在解析并导入 ${entries.length} 个文件…`, 'active');
        try {
            const summary = await questionBank.importFiles(entries);
            const settings = settingsStore.load();
            ui.updateRagStatus(settings);
            ui.setRagStatus(
                `导入完成：新增 ${summary.added}，更新 ${summary.updated}，去重跳过 ${summary.skippedDup}（共 ${summary.totalItems} 条）`,
                'success'
            );
            if (settings.ragEmbedEnabled && summary.totalItems > 0 && (summary.added > 0 || summary.updated > 0)) {
                await handleRagReindex(false);
            }
        } catch (error) {
            ui.setRagStatus(`导入题库失败：${error?.message || error}`, 'error');
        }
    }

    async function handleRagClear() {
        await questionBank.clear();
        ui.updateRagStatus();
        ui.renderRagProbeResults({ hits: [] });
        ui.setRagStatus('已清空本地题库与向量缓存', 'normal');
    }

    async function handleRagReindex(force = false) {
        const settings = settingsStore.load();
        if (!questionBank.hasItems()) {
            ui.setRagStatus('请先上传 .md 题库再构建向量索引', 'error');
            return;
        }
        ui.setRagStatus('正在构建 Embedding 向量索引…', 'active');
        try {
            const res = await questionBank.indexEmbeddings(settings, {
                force,
                onProgress: (done, todo, cached) => {
                    ui.setRagStatus(`正在向量化：${done} / ${todo}（已复用缓存 ${cached}）…`, 'active');
                },
            });
            ui.updateRagStatus(settings);
            ui.setRagStatus(`向量索引完成：新计算 ${res.embedded} 条，复用缓存 ${res.cached} 条（共 ${res.total} 条）`, 'success');
        } catch (error) {
            ui.setRagStatus(`向量索引失败：${error?.message || error}（答题时仍可使用本地 BM25）`, 'error');
        }
    }

    async function handleRagTestEmbed() {
        const settings = settingsStore.load();
        ui.setRagStatus('正在测试 Embedding 接口…', 'active');
        try {
            const res = await questionBank.testEmbedding(settings);
            ui.setRagStatus(`Embedding 测试成功：维度 ${res.dimensions}，耗时 ${res.elapsedMs}ms`, 'success');
        } catch (error) {
            ui.setRagStatus(`Embedding 测试失败：${error?.message || error}`, 'error');
        }
    }

    async function handleRagProbe() {
        const input = ui.$('[data-role="rag-probe-input"]');
        const q = normalizeText(input?.value || '');
        if (!q) {
            ui.setRagStatus('请先输入或粘贴题干再点查题', 'error');
            return;
        }
        const settings = settingsStore.load();
        ui.setRagStatus('正在检索题库…', 'active');
        try {
            const res = await questionBank.search({ question: q }, { ...settings, ragDirectFill: false }, { topK: 3 });
            ui.renderRagProbeResults(res);
            const note = res.degradedReason ? `（${res.degradedReason}）` : '';
            ui.setRagStatus(`检索完成：模式 ${res.modeUsed}，命中 ${res.hits.length} 条${note}`, 'success');
        } catch (error) {
            ui.setRagStatus(`查题失败：${error?.message || error}`, 'error');
        }
    }

    async function handleTestVision() {
        ui.setAiStatus('正在测试模型是否接受图片输入…', 'active');
        try {
            const result = await aiClient.testVisionSupport();
            const strategyText = result?.strategy === 'url' ? 'URL 图片' : result?.strategy === 'base64' ? 'Base64 图片' : '图片';
            ui.setAiStatus(`识图测试成功：该接口/模型可接收${strategyText}输入`, 'success');
        } catch (error) {
            ui.setAiStatus(`识图测试失败：${error.message || '该模型不支持图片输入'}`, 'error');
        }
    }

    function mount() {
        const isStudyTopPage = window.top === window && /\/mycourse\/studentstudy/i.test(location.href);
        if (!adapter.hasQuestions() && !isStudyTopPage) return false;
        ui.mount();
        ui.on('start', () => collector.start());
        ui.on('batch', () => collector.startBatch());
        ui.on('scan', () => collector.scanCurrentPage());
        ui.on('pause', () => collector.pause());
        ui.on('clear', () => collector.clear());
        ui.on('excel', () => handleExport('exportExcel'));
        ui.on('markdown', () => handleExport('exportMarkdown'));
        ui.on('json', () => handleExport('exportJson'));
        ui.on('ai-fill', () => handleAiFill());
        ui.on('fill-collected', () => handleFillCollected());
        ui.on('stop-fill', () => autoFiller.stop());
        ui.on('fetch-models', () => handleFetchModels());
        ui.on('test-ai', () => handleTestAi());
        ui.on('test-vision', () => handleTestVision());
        ui.on('rag-upload', () => ui.$('[data-role="rag-file-input"]')?.click());
        ui.on('rag-files', entries => handleRagFiles(entries));
        ui.on('rag-clear', () => handleRagClear());
        ui.on('rag-reindex', () => handleRagReindex(false));
        ui.on('rag-test-embed', () => handleRagTestEmbed());
        ui.on('rag-probe', () => handleRagProbe());
        ui.on('settings', () => ui.refresh());
        questionBank.init().then(() => ui.updateRagStatus());
        collector.autoResume();
        autoFiller.autoResume();
        return true;
    }

    function initialize() {
        if (mount()) return;
        const observer = new MutationObserver(() => {
            if (mount()) {
                observer.disconnect();
                clearInterval(pollTimer);
            }
        });
        observer.observe(document.documentElement, { childList: true, subtree: true });

        const pollTimer = setInterval(() => {
            if (mount()) {
                observer.disconnect();
                clearInterval(pollTimer);
            }
        }, 500);

        setTimeout(() => {
            observer.disconnect();
            clearInterval(pollTimer);
        }, 60000);
    }

    // 给自动刷课模块/父页面调用：当课程页内嵌章节测验 iframe 时，父页面可以进入对应 frame 调用 AI 答题。
    // 只暴露必要能力，不改变原右侧浮窗的交互。
    try {
        window.cxAnswerExporter = {
            version: APP.version,
            hasQuestions: () => adapter.hasQuestions(),
            getAnswerTargets: () => adapter.getAnswerTargets(),
            aiAutoFill: () => handleAiFill(),
            fillFromCollected: () => handleFillCollected(),
            stop: () => autoFiller.stop(),
            mount,
            adapter,
            store,
            ui,
            aiClient,
            questionBank,
            settingsStore,
            autoFiller,
            collector,
            exporter,
        };
    } catch (error) {
        console.warn('[CXAE] 暴露自动答题接口失败。', error);
    }

    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            const session = store.load();
            const aiTask = autoFiller.loadTask();
            if (session?.active) {
                event.preventDefault();
                collector.pause('用户按 Esc 暂停采集');
            }
            if (autoFiller.busy || aiTask?.active) {
                event.preventDefault();
                autoFiller.stop();
            }
        }
    }, true);

    window.addEventListener('pageshow', () => {
        collector.autoResume();
        autoFiller.autoResume();
    });

    initialize();
})();

// == Chaoxing Study Auto Player module (combined) ==
(() => {
    'use strict';

    const MODULE = Object.freeze({
        id: 'cx-study-autoplayer',
        name: '学习通超级工具·自动刷课',
        version: '1.7.0',
        settingsKey: 'CX_STUDY_AUTOPLAYER_SETTINGS',
    });

    function isStudyPage() {
        return /\/mycourse\/studentstudy/i.test(location.href);
    }

    if (!isStudyPage()) return;
    if (window[MODULE.id]) return;

    const DEFAULT_SETTINGS = Object.freeze({
        enabled: true,
        playbackRate: 1.5,
        autoplay: true,
        retryInterval: 2000,
        maxRetries: 10,
        videoCheckInterval: 1000,
        guardNoProgressMs: 7000,
        guardResumeCooldownMs: 1500,
        switchDelay: 3000,
        skipQuiz: false,
        solveQuizWithAi: true,
        autoSubmitQuiz: true,
        quizWaitTimeout: 90000,
        quizSubmitDelay: 1200,
    });

    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const normalizeText = value => String(value ?? '').replace(/\s+/g, '').trim();

    function loadSettings() {
        try {
            const parsed = JSON.parse(localStorage.getItem(MODULE.settingsKey) || '{}');
            return { ...DEFAULT_SETTINGS, ...parsed };
        } catch {
            return { ...DEFAULT_SETTINGS };
        }
    }

    function saveSettings(settings) {
        const merged = { ...DEFAULT_SETTINGS, ...(settings || {}) };
        try {
            localStorage.setItem(MODULE.settingsKey, JSON.stringify(merged));
        } catch (error) {
            console.warn(`[${MODULE.id}] 保存设置失败`, error);
        }
        return merged;
    }

    function isVisible(element) {
        if (!element || !element.isConnected) return false;
        const view = element.ownerDocument?.defaultView || window;
        const style = view.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
    }

    function clickElement(element) {
        if (!element) return false;
        try {
            const view = element.ownerDocument?.defaultView || window;
            element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
            element.dispatchEvent(new view.MouseEvent('mouseover', { bubbles: true, cancelable: true, view }));
            element.dispatchEvent(new view.MouseEvent('mousedown', { bubbles: true, cancelable: true, view }));
            element.dispatchEvent(new view.MouseEvent('mouseup', { bubbles: true, cancelable: true, view }));
            element.dispatchEvent(new view.MouseEvent('click', { bubbles: true, cancelable: true, view }));
            return true;
        } catch (error) {
            console.warn(`[${MODULE.id}] 点击失败`, error);
            try { element.click(); return true; } catch { return false; }
        }
    }

    function getDocumentFromFrame(frame) {
        try {
            return frame?.contentDocument || frame?.contentWindow?.document || null;
        } catch {
            return null;
        }
    }

    class StudyAutoPlayer {
        constructor() {
            this.settings = loadSettings();
            this._videoEl = null;
            this._treeContainerEl = null;
            this._isPlaying = false;
            this._tryTimes = 0;
            this._checkInterval = null;
            this._stepSwitchAt = 0;
            this._stepSwitchPending = false;
            this._stepNavigationBound = false;
            this._delayedNextUnitTimer = null;
            this._guardLastTime = 0;
            this._guardLastWallTs = 0;
            this._guardLastResumeTs = 0;
            this._quizBusy = false;
            this._videoEndedHandling = false;
            this._controlPanel = null;
            this._keepAliveBound = false;
            this._cellData = {
                cells: 0,
                nCells: 0,
                currentCellIndex: 0,
                currentNCellIndex: 0,
                currentVideoTitle: '',
            };
        }

        get cellData() {
            return this._cellData;
        }

        run() {
            this._createControlPanel();
            if (!this.settings.enabled) {
                console.log(`%c=== ${MODULE.name} 已关闭；可在“学习通超级工具”主浮窗重新开启 ===`, 'color:#9E9E9E');
                return;
            }
            console.log(`%c=== ${MODULE.name} ${MODULE.version} 启动 ===`, 'color:#4CAF50;font-size:16px;font-weight:bold');
            this.waitForCourseTreeAndStart();
            this.bindPageKeepAlive();
        }

        waitForCourseTreeAndStart() {
            const startedAt = Date.now();
            const timer = setInterval(() => {
                if (document.querySelector('#coursetree')) {
                    clearInterval(timer);
                    this.start();
                    return;
                }
                if (Date.now() - startedAt > 60000) {
                    clearInterval(timer);
                    console.log(`[${MODULE.id}] 未找到课程目录，自动播放模块停止等待。`);
                }
            }, 500);
        }

        start() {
            try {
                this._getTreeContainer();
                this._initCellData();
                this._videoEl = null;
                this._bindStepNavigation();
                if (this.settings.autoplay) this.play();
            } catch (error) {
                console.error(`%c${MODULE.name} 运行失败：`, 'color:#F44336;font-weight:bold', error?.message || error);
            }
        }

        _stopAutomation() {
            this._isPlaying = false;
            this._quizBusy = false;
            this._videoEndedHandling = false;
            this._clearCheckInterval();
            if (this._delayedNextUnitTimer) {
                clearTimeout(this._delayedNextUnitTimer);
                this._delayedNextUnitTimer = null;
            }
            console.log(`%c${MODULE.name} 已暂停自动控制。`, 'color:#9E9E9E');
        }

        _updateSettings(patch = {}) {
            const beforeEnabled = Boolean(this.settings.enabled);
            this.settings = saveSettings({ ...this.settings, ...patch });
            this._refreshControlPanel();

            const video = this._getVideoEl?.();
            if (video && patch.playbackRate != null) {
                video.playbackRate = Number(this.settings.playbackRate) || DEFAULT_SETTINGS.playbackRate;
            }

            if (!this.settings.enabled) {
                this._stopAutomation();
                return;
            }

            if (!beforeEnabled && this.settings.enabled) {
                console.log(`%c${MODULE.name} 已开启。`, 'color:#4CAF50');
                this.waitForCourseTreeAndStart();
                this.bindPageKeepAlive();
            }
        }

        _createControlPanel() {
            // 自动刷课设置已经合并到“学习通超级工具”主浮窗，不再单独创建面板，避免两个 UI 互相遮挡。
        }

        _refreshControlPanel() {
            try {
                window.cxAnswerExporter?.ui?.applyStudySettings?.();
            } catch {}
        }

        _getTreeContainer() {
            if (!this._treeContainerEl || !this._treeContainerEl.isConnected) {
                const el = document.querySelector('#coursetree');
                if (!el) throw new Error('找不到视频列表 #coursetree');
                this._treeContainerEl = el;
            }
            return this._treeContainerEl;
        }

        _getTopLevelCells() {
            const tree = this._getTreeContainer();
            return Array.from(tree.querySelectorAll(':scope > ul > li'));
        }

        _getSubCells(cell) {
            return Array.from(cell?.querySelectorAll?.('.posCatalog_select:not(.firstLayer)') || []);
        }

        _initCellData() {
            const cells = this._getTopLevelCells();
            let nCellCounts = 0;
            let foundCurrent = false;

            cells.forEach((cell, i) => {
                const nCells = this._getSubCells(cell);
                nCellCounts += nCells.length;
                nCells.forEach((subCell, j) => {
                    if (subCell.classList.contains('posCatalog_active')) {
                        this._cellData.currentCellIndex = i;
                        this._cellData.currentNCellIndex = j;
                        foundCurrent = true;
                        const titleSpan = subCell.querySelector('.posCatalog_name');
                        this._cellData.currentVideoTitle = titleSpan?.getAttribute('title') || titleSpan?.textContent?.trim() || '';
                    }
                });
            });

            this._cellData.cells = cells.length;
            this._cellData.nCells = nCellCounts;

            if (!foundCurrent && nCellCounts > 0) {
                console.warn('%c未找到当前激活的视频节点，可能需要手动选择。', 'color:#FF9800');
            }
            console.log(`%c课程信息：${this._cellData.cells}章，${this._cellData.nCells}节，当前：第${this._cellData.currentCellIndex + 1}章第${this._cellData.currentNCellIndex + 1}节`, 'color:#607D8B');
        }

        _findVideoInDocument(doc) {
            if (!doc) return null;
            const direct = doc.querySelector('video#video_html5_api, video');
            if (direct) return direct;

            const insertFrames = Array.from(doc.querySelectorAll('iframe.ans-insertvideo-online, iframe[src*="insertvideo"], iframe[src*="video"]'));
            for (const frame of insertFrames) {
                const frameDoc = getDocumentFromFrame(frame);
                const video = frameDoc?.querySelector?.('video#video_html5_api, video');
                if (video) return video;
            }
            return null;
        }

        _getVideoEl() {
            if (this._videoEl && this._videoEl.isConnected) return this._videoEl;

            let video = this._findVideoInDocument(document);
            if (video) {
                this._videoEl = video;
                return video;
            }

            for (const frame of Array.from(document.querySelectorAll('iframe'))) {
                const frameDoc = getDocumentFromFrame(frame);
                video = this._findVideoInDocument(frameDoc);
                if (video) {
                    this._videoEl = video;
                    return video;
                }
            }
            return null;
        }

        _walkFrameContexts(rootWindow = window, depth = 0, result = []) {
            if (depth > 6 || !rootWindow) return result;
            let doc = null;
            try { doc = rootWindow.document; } catch { return result; }
            if (!doc?.documentElement) return result;
            result.push({ win: rootWindow, doc, depth, url: doc.location?.href || '' });
            for (const frame of Array.from(doc.querySelectorAll('iframe'))) {
                try {
                    const childWindow = frame.contentWindow;
                    const childDoc = getDocumentFromFrame(frame);
                    if (childWindow && childDoc?.documentElement) {
                        this._walkFrameContexts(childWindow, depth + 1, result);
                    }
                } catch { /* 跨域 frame 忽略 */ }
            }
            return result;
        }

        _docText(doc) {
            return String(doc?.body?.innerText || doc?.body?.textContent || '').replace(/\u00a0/g, ' ').trim();
        }

        _looksLikeQuizDoc(doc) {
            if (!doc) return false;
            const url = String(doc.location?.href || '');
            const text = this._docText(doc);
            if (/\/ananas\/modules\/work|\/mooc-ans\/api\/work|\/work\//i.test(url)) return true;
            if (doc.querySelector('iframe[src*="/ananas/modules/work"], iframe[src*="/mooc-ans/api/work"]')) return true;
            if (doc.querySelector('.TiMu, .newTiMu, .singleQuesId, .Zy_TItle, .question-item, .question-name, input.ofl-ipt')) return true;
            return /章节测验|章節測驗|单选题|單選題|多选题|多選題|判断题|判斷題|填空题|填空題/.test(text);
        }

        _hasAnswerableQuiz(doc) {
            if (!doc) return false;
            if (doc.querySelector('input[type="radio"], input[type="checkbox"], input[type="text"], textarea, [contenteditable="true"], input.ofl-ipt')) return true;
            if (doc.querySelector('li[role="option"], .Zy_ulTop li, .question-item li > .option-letter, .clearfix[role="option"]')) return true;
            return Boolean(this._findSubmitButton(doc));
        }

        _isCompletedQuiz(doc) {
            if (!doc || !this._looksLikeQuizDoc(doc)) return false;
            const text = this._docText(doc);
            const hasResultMarkers = /我的答案|我的答案：|本次成绩|本次成績|查看已批阅|查看已批閱|已批阅|已批閱|CorrectOrNot|scoreNum/.test(text) ||
                Boolean(doc.querySelector('.newAnswerBx, .myAnswerBx, .answerScore, .CorrectOrNot, .scoreNum'));
            const hasSubmit = Boolean(this._findSubmitButton(doc));
            const hasInputs = Boolean(doc.querySelector('input[type="radio"], input[type="checkbox"], input[type="text"], textarea, [contenteditable="true"], input.ofl-ipt'));
            return hasResultMarkers && !hasSubmit && !hasInputs;
        }

        _getQuizContexts() {
            return this._walkFrameContexts()
                .filter(context => this._looksLikeQuizDoc(context.doc))
                .map(context => ({
                    ...context,
                    answerable: this._hasAnswerableQuiz(context.doc),
                    completed: this._isCompletedQuiz(context.doc),
                    helper: context.win?.cxAnswerExporter || null,
                    textLength: this._docText(context.doc).length,
                }))
                .sort((left, right) => {
                    const leftScore = (left.helper ? 80 : 0) + (left.answerable ? 50 : 0) + (left.completed ? -60 : 0) + Math.min(left.textLength, 5000) / 1000;
                    const rightScore = (right.helper ? 80 : 0) + (right.answerable ? 50 : 0) + (right.completed ? -60 : 0) + Math.min(right.textLength, 5000) / 1000;
                    return rightScore - leftScore;
                });
        }

        _getPendingQuizContext() {
            return this._getQuizContexts().find(context => context.answerable && !context.completed) || null;
        }

        _hasCompletedQuizContext() {
            return this._getQuizContexts().some(context => context.completed);
        }

        async _waitForQuizHelper(context, timeout = this.settings.quizWaitTimeout || DEFAULT_SETTINGS.quizWaitTimeout) {
            const startedAt = Date.now();
            while (Date.now() - startedAt < timeout) {
                const helper = context?.win?.cxAnswerExporter;
                if (helper?.aiAutoFill && (helper.hasQuestions?.() || context.answerable || this._looksLikeQuizDoc(context.doc))) return helper;
                await sleep(500);
            }
            return context?.win?.cxAnswerExporter || null;
        }

        _findSubmitButton(doc) {
            if (!doc) return null;
            const nodes = Array.from(doc.querySelectorAll('button, a, input[type="button"], input[type="submit"], [role="button"], [onclick], .btn, .jb_btn, .submitBtn, .submit-btn, .saveBtn'));
            const candidates = [];
            for (const node of nodes) {
                if (!isVisible(node)) continue;
                const text = String(node.tagName === 'INPUT' ? node.value : node.innerText || node.textContent || '').replace(/\s+/g, '').trim();
                const hint = `${text} ${node.id || ''} ${node.className || ''} ${node.getAttribute?.('onclick') || ''}`;
                if (!/(提交|保存|完成|交卷|确定提交|確認提交|提交答案|保存答案|save|submit)/i.test(hint)) continue;
                if (/(AI讲解|AI講解|已完成|完成条件|完成條件|恢复全部设定|恢復全部設定|视频摘要|內容由AI生成|内容由AI生成)/i.test(hint)) continue;
                let score = 0;
                if (/提交|交卷|submit/i.test(hint)) score += 20;
                if (/保存|save/i.test(hint)) score += 12;
                if (/完成/i.test(hint)) score += 8;
                if (['BUTTON', 'A', 'INPUT'].includes(node.tagName)) score += 5;
                candidates.push({ node, score, text: hint });
            }
            candidates.sort((left, right) => right.score - left.score);
            return candidates[0]?.node || null;
        }

        async _clickConfirmButtons() {
            for (let round = 0; round < 6; round += 1) {
                let clicked = false;
                for (const context of this._walkFrameContexts()) {
                    const nodes = Array.from(context.doc.querySelectorAll('button, a, input[type="button"], input[type="submit"], [role="button"], [onclick], .layui-layer-btn0, .el-button--primary, .sure, .confirm'));
                    const target = nodes.find(node => {
                        if (!isVisible(node)) return false;
                        const text = String(node.tagName === 'INPUT' ? node.value : node.innerText || node.textContent || '').replace(/\s+/g, '').trim();
                        const hint = `${text} ${node.className || ''} ${node.id || ''}`;
                        return /^(确定|確認|确认|好的|是|提交|继续|知道了|OK)$/i.test(text) || /(layui-layer-btn0|el-button--primary|confirm|sure)/i.test(hint) && !/取消|关闭|關閉|cancel/i.test(hint);
                    });
                    if (target) {
                        console.log('%c检测到提交确认框，点击确认。', 'color:#607D8B');
                        clickElement(target);
                        clicked = true;
                    }
                }
                if (!clicked) return;
                await sleep(800);
            }
        }

        async _answerQuizIfPresent(reason = 'auto') {
            if (!this.settings.solveQuizWithAi) return false;
            if (this._quizBusy) return true;

            const context = this._getPendingQuizContext();
            if (!context) return false;

            this._quizBusy = true;
            this._clearCheckInterval();
            this._isPlaying = false;
            console.log(`%c检测到章节测验，开始 AI 作答（${reason}）。`, 'color:#673AB7;font-weight:bold');

            try {
                const helper = await this._waitForQuizHelper(context);
                if (!helper?.aiAutoFill) {
                    console.warn(`[${MODULE.id}] 找到测验 iframe，但没有找到 cxAnswerExporter 自动答题接口；请确认油猴允许在 iframe 中运行。`);
                    return false;
                }

                helper.mount?.();
                await helper.aiAutoFill();
                await sleep(Number(this.settings.quizSubmitDelay) || DEFAULT_SETTINGS.quizSubmitDelay);

                if (this.settings.autoSubmitQuiz) {
                    const submit = this._findSubmitButton(context.doc) || this._findSubmitButton(document);
                    if (submit) {
                        console.log('%cAI 回填完成，尝试提交章节测验。', 'color:#4CAF50');
                        clickElement(submit);
                        await sleep(1000);
                        await this._clickConfirmButtons();
                    } else {
                        console.log('%cAI 回填完成，但没有找到提交按钮；请手动确认提交。', 'color:#FF9800');
                    }
                }

                await sleep(1500);
                return true;
            } catch (error) {
                console.error(`[${MODULE.id}] 章节测验 AI 作答失败：`, error);
                return false;
            } finally {
                this._quizBusy = false;
            }
        }

        async _afterVideoEnded() {
            if (this._videoEndedHandling) return;
            this._videoEndedHandling = true;
            this._isPlaying = false;
            this._clearCheckInterval();
            try {
                await sleep(1000);
                await this._answerQuizIfPresent('video-ended');
                await sleep(1000);
                this.nextUnit();
            } finally {
                setTimeout(() => { this._videoEndedHandling = false; }, 5000);
            }
        }

        async play() {
            if (!this.settings.enabled) return;
            try {
                const video = this._getVideoEl();
                if (!video) {
                    if (await this._answerQuizIfPresent('no-video')) {
                        console.log('%c章节测验处理完成，准备进入下一节。', 'color:#4CAF50');
                        setTimeout(() => this.nextUnit(), 1500);
                        return;
                    }
                    if (this._hasCompletedQuizContext()) {
                        console.log('%c检测到章节测验已完成，进入下一节。', 'color:#4CAF50');
                        setTimeout(() => this.nextUnit(), 1000);
                        return;
                    }
                    if (this._advanceLearningStep()) {
                        console.log('%c当前不在视频页，已尝试切到“视频”学习步骤，2 秒后重试。', 'color:#607D8B');
                        setTimeout(() => this.play(), 2000);
                        return;
                    }
                    if (this.settings.skipQuiz) {
                        console.log('%c未找到视频，启用兼容模式：跳过章节测验/非视频步骤，2 秒后继续。', 'color:#607D8B');
                        const next = document.querySelector('#prevNextFocusNext');
                        clickElement(next);
                        setTimeout(() => this.play(), 2000);
                        return;
                    }
                    console.log(`[${MODULE.id}] 未找到视频元素。`);
                    return;
                }

                this._tryTimes = 0;
                this._isPlaying = true;
                this._videoEventHandle();
                video.playbackRate = Number(this.settings.playbackRate) || DEFAULT_SETTINGS.playbackRate;

                try {
                    await video.play();
                    console.log(`%c视频开始播放，倍速：${video.playbackRate}x`, 'color:#4CAF50');
                    this._startVideoMonitoring();
                } catch (playError) {
                    console.error('视频播放失败：', playError);
                    this._handlePlayError(playError);
                }
            } catch (error) {
                if (this._tryTimes > Number(this.settings.maxRetries || DEFAULT_SETTINGS.maxRetries)) {
                    console.error('%c视频播放失败，已达到最大重试次数。', 'color:#F44336;font-weight:bold', error);
                    this._clearCheckInterval();
                    return;
                }
                this._tryTimes += 1;
                const interval = Number(this.settings.retryInterval) || DEFAULT_SETTINGS.retryInterval;
                console.log(`%c播放失败，${interval / 1000} 秒后重试（${this._tryTimes}/${this.settings.maxRetries}）`, 'color:#FF9800');
                setTimeout(() => this.play(), interval);
            }
        }

        _advanceLearningStep() {
            if (this._stepSwitchPending && Date.now() - this._stepSwitchAt < 4000) return true;

            const prevTitle = document.querySelector('.prev_title');
            const currentStepTitle = (prevTitle?.title || prevTitle?.textContent || '').trim();
            if (currentStepTitle === '章节测验' || currentStepTitle === '视频') return false;

            const videoTab = Array.from(document.querySelectorAll('.prev_white'))
                .filter(isVisible)
                .find(el => {
                    const text = normalizeText(el.textContent || '');
                    return text === '2视频' || text === '视频';
                });
            if (!videoTab) return false;

            this._stepSwitchPending = true;
            this._stepSwitchAt = Date.now();
            console.log('%c尝试点击“视频”页签。', 'color:#2196F3');
            return clickElement(videoTab);
        }

        _bindStepNavigation() {
            if (this._stepNavigationBound) return;
            this._stepNavigationBound = true;
            document.addEventListener('click', event => {
                const target = event.target?.closest?.('.prev_white');
                if (!target) return;
                const text = normalizeText(target.textContent || '');
                if (!text.includes('视频')) return;
                console.log(`%c检测到步骤切换点击：${text}，准备重新接管视频页。`, 'color:#607D8B');
                this._videoEl = null;
                this._isPlaying = false;
                this._stepSwitchPending = true;
                this._stepSwitchAt = Date.now();
                setTimeout(() => {
                    try { this._initCellData(); } catch {}
                    this.play();
                }, 1800);
            }, true);
        }

        _clearCheckInterval() {
            if (this._checkInterval) {
                clearInterval(this._checkInterval);
                this._checkInterval = null;
            }
        }

        _startVideoMonitoring() {
            this._clearCheckInterval();
            this._guardLastTime = 0;
            this._guardLastWallTs = 0;
            this._guardLastResumeTs = 0;
            const interval = Number(this.settings.videoCheckInterval) || DEFAULT_SETTINGS.videoCheckInterval;
            this._checkInterval = setInterval(() => this._checkVideoStatus(), interval);
        }

        _tryResumePlayback(reason) {
            const now = Date.now();
            if (now - this._guardLastResumeTs < Number(this.settings.guardResumeCooldownMs || DEFAULT_SETTINGS.guardResumeCooldownMs)) return;
            this._guardLastResumeTs = now;

            const video = this._getVideoEl();
            if (!video || !this._isPlaying) return;

            console.log(`%c触发视频保活恢复（${reason}）`, 'color:#607D8B');
            video.play().catch(error => {
                console.warn('直接恢复播放失败，尝试静音恢复：', error);
                video.muted = true;
                video.play().catch(err => console.error('静音恢复播放失败：', err));
            });
        }

        _checkVideoStatus() {
            try {
                const video = this._getVideoEl();
                if (!video) return;

                if (video.paused && this._isPlaying) {
                    console.log('%c检测到视频暂停，尝试恢复播放。', 'color:#FF5722');
                    this._tryResumePlayback('paused');
                } else if (this._isPlaying && !video.ended) {
                    const now = Date.now();
                    const current = Number(video.currentTime || 0);
                    if (this._guardLastWallTs === 0) {
                        this._guardLastWallTs = now;
                        this._guardLastTime = current;
                    } else {
                        const stalled = Math.abs(current - this._guardLastTime) < 0.01;
                        const stalledMs = now - this._guardLastWallTs;
                        if (stalled && stalledMs >= Number(this.settings.guardNoProgressMs || DEFAULT_SETTINGS.guardNoProgressMs)) {
                            this._tryResumePlayback('no-progress');
                            this._guardLastWallTs = now;
                            this._guardLastTime = Number(video.currentTime || 0);
                        } else if (!stalled) {
                            this._guardLastWallTs = now;
                            this._guardLastTime = current;
                        }
                    }
                }

                if (video.ended && this._isPlaying) {
                    console.log('%c检测到视频结束，准备检查章节测验/切换下一个。', 'color:#9C27B0');
                    this._afterVideoEnded();
                }
            } catch (error) {
                console.error('视频状态检查失败：', error);
            }
        }

        nextUnit() {
            console.log('%c=== 准备切换到下一小节 ===', 'color:#2196F3;font-size:14px');
            const cells = this._getTopLevelCells();
            const currentCell = cells[this._cellData.currentCellIndex];
            const nCells = this._getSubCells(currentCell);

            if (nCells.length > this._cellData.currentNCellIndex + 1) {
                const nextNIndex = this._cellData.currentNCellIndex + 1;
                console.log(`%c切换到同章节下一个视频：${nextNIndex + 1}/${nCells.length}`, 'color:#FF9800');
                this.playCurrentIndex(nCells[nextNIndex]);
                return;
            }

            const nextIndex = this._cellData.currentCellIndex + 1;
            if (nextIndex >= cells.length) {
                console.log('%c=====================================', 'color:#4CAF50;font-size:16px');
                console.log('%c==============本课程学习完成了==============', 'color:#4CAF50;font-size:16px;font-weight:bold');
                console.log('%c=====================================', 'color:#4CAF50;font-size:16px');
                this._clearCheckInterval();
                return;
            }

            console.log(`%c切换到下一个章节：${nextIndex + 1}/${cells.length}`, 'color:#FF9800');
            this._cellData.currentCellIndex = nextIndex;
            this._cellData.currentNCellIndex = 0;
            this.playCurrentIndex();
        }

        playCurrentIndex(nCell = null) {
            if (!nCell) {
                const cells = this._getTopLevelCells();
                const currentCell = cells[this._cellData.currentCellIndex];
                const nCells = this._getSubCells(currentCell);
                nCell = nCells[this._cellData.currentNCellIndex];
            }

            const clickable = nCell?.querySelector?.('.posCatalog_name') || nCell;
            if (!clickable) {
                console.error('%c找不到可点击的课程节点，播放下一个视频失败。', 'color:#F44336');
                setTimeout(() => this.nextUnit(), 2000);
                return;
            }

            console.log(`%c点击切换到：${clickable.getAttribute?.('title') || clickable.textContent?.trim() || '未知标题'}`, 'color:#2196F3');
            clickElement(clickable);
            this._videoEl = null;
            this._isPlaying = false;
            console.log('%c等待视频加载。', 'color:#FF9800');
            setTimeout(() => {
                this._initCellData();
                if (this.settings.autoplay) this.play();
            }, Number(this.settings.switchDelay) || DEFAULT_SETTINGS.switchDelay);
        }

        _handlePlayError(error) {
            console.error('播放错误详情：', error);
            const video = this._getVideoEl();
            if (!video) return;
            video.muted = true;
            video.play().then(() => {
                console.log('%c静音播放成功。', 'color:#4CAF50');
                if (this._delayedNextUnitTimer) {
                    clearTimeout(this._delayedNextUnitTimer);
                    this._delayedNextUnitTimer = null;
                }
            }).catch(err => {
                console.error('静音播放也失败：', err);
                if (this._delayedNextUnitTimer) clearTimeout(this._delayedNextUnitTimer);
                this._delayedNextUnitTimer = setTimeout(() => {
                    this._delayedNextUnitTimer = null;
                    this.nextUnit();
                }, 3000);
            });
        }

        _videoEventHandle() {
            const video = this._videoEl;
            if (!video) return;
            if (this._boundVideoEl === video) return;
            this._boundVideoEl = video;
            video.addEventListener('ended', () => {
                const title = this._cellData.currentVideoTitle;
                console.warn(`%c============ “${title}” 播放完成，检查章节测验 =============`, 'color:#4CAF50;font-weight:bold');
                this._afterVideoEnded();
            });
            video.addEventListener('loadedmetadata', () => {
                console.log('%c============ 视频加载完成 =============', 'color:#2196F3');
                if (this.settings.autoplay && !this._isPlaying) this.play();
            });
            video.addEventListener('play', () => {
                const title = this._cellData.currentVideoTitle;
                console.info(`%c============ “${title}” 开始播放 =============`, 'color:#4CAF50');
                this._isPlaying = true;
                this._stepSwitchPending = false;
                const current = this._getVideoEl();
                this._guardLastTime = Number(current?.currentTime || 0);
                this._guardLastWallTs = Date.now();
                if (this._delayedNextUnitTimer) {
                    clearTimeout(this._delayedNextUnitTimer);
                    this._delayedNextUnitTimer = null;
                }
            });
            video.addEventListener('pause', () => {
                console.log('%c============ 视频暂停 =============', 'color:#FF9800');
            });
        }

        bindPageKeepAlive() {
            if (this._keepAliveBound) return;
            this._keepAliveBound = true;
            const resumePlaybackNow = () => this._tryResumePlayback('page-event');
            const preventPause = event => {
                if (!this._isPlaying) return;
                event.stopPropagation();
            };
            document.addEventListener('mouseleave', preventPause, true);
            window.addEventListener('mouseleave', preventPause, true);
            document.addEventListener('mouseout', preventPause, true);
            window.addEventListener('mouseout', preventPause, true);
            window.addEventListener('blur', () => {
                console.log('%c页面失去焦点，保持播放状态。', 'color:#607D8B');
                resumePlaybackNow();
            });
            document.addEventListener('visibilitychange', () => {
                if (document.hidden) console.log('%c页面切到后台，尝试保持播放状态。', 'color:#607D8B');
                resumePlaybackNow();
            });
        }
    }

    const player = new StudyAutoPlayer();
    window[MODULE.id] = player;
    window.cxStudyAutoPlayer = player;
    player.run();
})();
