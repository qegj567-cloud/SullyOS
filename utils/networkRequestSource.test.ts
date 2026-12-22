import { describe, it, expect } from 'vitest';
import {
    buildSystemLogsExportPayload,
    extractCallerHint,
    identifyApplicationErrorSource,
    identifyNetworkRequestSource,
    buildIdentityErrorAdvice,
    readConfiguredEndpointsSnapshot,
    redactRelayTokensInText,
    sanitizeUrlForLog,
    type ConfiguredEndpointSnapshot,
} from './networkRequestSource';
import {
    buildConsoleErrorSystemLog,
    buildFetchFailureSystemLog,
    buildHttpErrorSystemLog,
    classifyFetchFailure,
    isExpectedAmsgHttpReply,
    isSilentHttpStatusError,
    shouldLogHttpStatusError,
    shouldProbeReachability,
    shouldShowNetworkSelfCheck,
} from './networkFailureDiagnosis';

const baseEndpoints: ConfiguredEndpointSnapshot = {
    mainApiBaseUrl: 'https://open.selart.cc/v1',
    apiPresets: [
        { name: '主力 Claude 渠道', baseUrl: 'https://open.selart.cc/v1' },
        { name: '备用 Gemini', baseUrl: 'https://gemini-proxy.example.com/v1' },
    ],
    checkPhoneApiBaseUrl: 'https://checkphone-llm.example.com/v1',
    embeddingBaseUrl: 'https://api.siliconflow.cn/v1',
    lightLlmBaseUrl: 'https://light-llm.example.com/v1',
    rerankBaseUrl: 'https://rerank.example.com/v1',
    supabaseUrl: 'https://xyzcompany.supabase.co',
    webdavUrl: 'https://dav.jianguoyun.com/dav/',
    proxyWorkerUrl: 'https://proxy.friedsully.com',
    amsgWorkerUrl: 'https://sullyos-amsg.louis810.workers.dev',
    mcpServers: [
        { name: '高德地图 MCP', url: 'https://mcp.amap.com/sse', proxyUrl: 'https://my-mcp-proxy.workers.dev' },
    ],
};

describe('sanitizeUrlForLog（隐私脱敏守卫）', () => {
    it('抹掉主动消息 2.0 大陆中转路径里的个人令牌，保留目标 Worker 域名与接口路径', () => {
        const token = 'abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE';
        const raw = `https://amsg-relay.friedsully.com/t/${token}/sullyos-amsg.louis810.workers.dev/instant-chat`;
        const sanitized = sanitizeUrlForLog(raw);
        expect(sanitized).toBe('https://amsg-relay.friedsully.com/t/<redacted>/sullyos-amsg.louis810.workers.dev/instant-chat');
        expect(sanitized).not.toContain(token);
    });

    it('抹掉查询参数里的 key/token/secret 及嵌套代理地址里的口令', () => {
        const raw = 'https://proxy.friedsully.com/webdav?url='
            + encodeURIComponent('https://alice:supersecret@dav.example.com/SullyBackup/?token=abc123')
            + '&api_key=sk-secret-999&safe=1';
        const sanitized = sanitizeUrlForLog(raw);
        expect(sanitized).not.toContain('supersecret');
        expect(sanitized).not.toContain('abc123');
        expect(sanitized).not.toContain('sk-secret-999');
        expect(sanitized).toContain('dav.example.com');
        expect(sanitized).toContain('safe=1');
    });

    it('不含敏感信息的常规 URL 原样保留，不破坏已有断言', () => {
        expect(sanitizeUrlForLog('https://proxy.friedsully.com/api/health')).toBe('https://proxy.friedsully.com/api/health');
        expect(sanitizeUrlForLog('https://api.siliconflow.cn/v1/embeddings')).toBe('https://api.siliconflow.cn/v1/embeddings');
    });

    it('报错原文、HTTP 响应回显与 console.error 里的中转令牌也会一并打码', () => {
        const token = 'secretRelayToken_0123456789ABCDEFabcdef';
        const relayUrl = `https://amsg-relay.friedsully.com/t/${token}/sullyos-amsg.louis810.workers.dev/debug`;

        expect(redactRelayTokensInText(`GET ${relayUrl} failed`)).toBe(
            'GET https://amsg-relay.friedsully.com/t/<redacted>/sullyos-amsg.louis810.workers.dev/debug failed',
        );

        const fetchLog = buildFetchFailureSystemLog({
            url: relayUrl,
            method: 'GET',
            error: new TypeError(`Failed to fetch ${relayUrl}`),
            durationMs: 8005,
            startedAtPerf: 0,
        }).log;
        expect(fetchLog.message).not.toContain(token);
        expect(fetchLog.detail).not.toContain(token);
        expect(fetchLog.detail).toContain('/t/<redacted>/sullyos-amsg.louis810.workers.dev/debug');

        const httpLog = buildHttpErrorSystemLog({
            url: relayUrl,
            method: 'GET',
            status: 502,
            responseText: JSON.stringify({ error: `upstream failed for ${relayUrl}` }),
        });
        expect(httpLog.message).not.toContain(token);
        expect(httpLog.detail).not.toContain(token);

        const consoleLog = buildConsoleErrorSystemLog({
            message: `请求失败: ${relayUrl}`,
            stacks: `Error: 请求失败: ${relayUrl}\n    at fetchDebug`,
        });
        expect(consoleLog.message).not.toContain(token);
        expect(consoleLog.detail).not.toContain(token);
        expect(consoleLog.detail).toContain('/t/<redacted>/sullyos-amsg.louis810.workers.dev/debug');
    });

    it('抹掉 appid、xsec_token、定位经纬度、第三方推送路径与自由文本内联凭据', () => {
        const weather = sanitizeUrlForLog('https://api.openweathermap.org/data/2.5/weather?q=Beijing&appid=owm-secret-123&units=metric');
        expect(weather).not.toContain('owm-secret-123');
        expect(weather).toContain('q=Beijing');
        expect(weather).toContain('units=metric');

        const xhs = sanitizeUrlForLog('https://www.xiaohongshu.com/explore/123?xsec_token=xhs-secret-xyz&xsec_source=pc_share');
        expect(xhs).not.toContain('xhs-secret-xyz');
        expect(xhs).toContain('xsec_source=pc_share');

        const geo = sanitizeUrlForLog('https://api.geoapify.com/v1/geocode/reverse?lat=31.2304&lon=121.4737&lang=zh&apiKey=geo-key-999');
        expect(geo).not.toContain('31.2304');
        expect(geo).not.toContain('121.4737');
        expect(geo).not.toContain('geo-key-999');
        expect(geo).toContain('lang=zh');

        expect(sanitizeUrlForLog('https://api.day.app/MyBarkDeviceKey123/Hello')).toBe('https://api.day.app/<redacted>/Hello');
        expect(sanitizeUrlForLog('https://api.day.app/push')).toBe('https://api.day.app/push');
        expect(sanitizeUrlForLog('https://api.chuckfang.com/mySecretNick/title')).toBe('https://api.chuckfang.com/<redacted>/title');

        const freeText = redactRelayTokensInText(
            'Failed bark:https://api.day.app/BarkKey999/test, wxpusher:SPT_ABCDEFGHIJKLMN, '
            + 'Authorization: Bearer sk-live-secret-12345678, cookie MUSIC_U=supersecretcookie123; '
            + 'url=https://proxy.example.com/v1?key=AIzaSecretKey',
        );
        expect(freeText).not.toContain('BarkKey999');
        expect(freeText).not.toContain('SPT_ABCDEFGHIJKLMN');
        expect(freeText).not.toContain('sk-live-secret-12345678');
        expect(freeText).not.toContain('supersecretcookie123');
        expect(freeText).not.toContain('AIzaSecretKey');
        // 只抹凭据本身，推送域名、接口路径和凭据类型要留着排障。
        expect(freeText).toContain('bark:https://api.day.app/<redacted>/test,');
        expect(freeText).toContain('Bearer <redacted>');
        expect(freeText).toContain('MUSIC_U=<redacted>');
        expect(freeText).toContain('https://proxy.example.com/v1?key=');
    });

    it('普通业务参数不被误判成凭据', () => {
        const url = 'https://api.example.com/v1/chat?model=gpt-5&max_tokens=100&keyword=cat&session_id=s1&client_id=c1&q=hi';
        expect(sanitizeUrlForLog(url)).toBe(url);
        expect(redactRelayTokensInText(`GET ${url} failed`)).toBe(`GET ${url} failed`);
    });

    it('MCP 代理的目标地址解析失败时，回显的原值同样抹掉凭据参数', () => {
        const identity = identifyNetworkRequestSource({
            url: 'https://my-mcp-proxy.workers.dev/?target=' + encodeURIComponent('https://bad host/sse?key=mcp-secret-123'),
            method: 'POST',
            endpoints: baseEndpoints,
        });
        expect(identity.upstreamTarget).not.toContain('mcp-secret-123');
        expect(identity.upstreamTarget).toContain('bad host/sse?key=');
    });

    it('中文标点、自建 Bark/MeoW、转义 JSON、多段/驼峰参数与幂等性均正常', () => {
        const cnText = redactRelayTokensInText('请求失败：https://api.day.app/MyBarkKey123，请检查网络；wxpusher:SPT_123456789012，推送失败');
        expect(cnText).toBe('请求失败：https://api.day.app/<redacted>，请检查网络；wxpusher:<redacted>，推送失败');

        const selfHosted = redactRelayTokensInText('bark:https://bark.myhost.com/MySelfHostedKey/title');
        expect(selfHosted).toBe('bark:https://bark.myhost.com/<redacted>/title');

        const escapedJson = redactRelayTokensInText('{\\"url\\":\\"https://api.day.app/Key123\\"} `https://api.chuckfang.com/Nick99`');
        expect(escapedJson).toBe('{\\"url\\":\\"https://api.day.app/<redacted>\\"} `https://api.chuckfang.com/<redacted>`');

        const multiPrefix = sanitizeUrlForLog('https://api.example.com/v1?x_api_key=k1&cf_api_token=k2&accessToken=k3&deviceKey=k4&appId=k5&ok=1');
        expect(multiPrefix).not.toContain('k1');
        expect(multiPrefix).not.toContain('k2');
        expect(multiPrefix).not.toContain('k3');
        expect(multiPrefix).not.toContain('k4');
        expect(multiPrefix).not.toContain('k5');
        expect(multiPrefix).toContain('ok=1');

        const once = redactRelayTokensInText('https://amsg-relay.friedsully.com/t/abcdefghijklmnopqrstuvwxyz/w.workers.dev/debug?key=secret');
        expect(redactRelayTokensInText(once)).toBe(once);
        expect(sanitizeUrlForLog(once)).toBe(once);
    });
});

describe('identifyNetworkRequestSource（多来源精确识别）', () => {
    it('identifies optional external image and font reads without suppressing API or local asset failures', () => {
        const identify = (url: string, method = 'GET', accept = '*/*') => identifyNetworkRequestSource({
            url, method, headers: { Accept: accept }, endpoints: baseEndpoints, pageOrigin: 'https://friedsully.com',
        }).category;
        expect(identify('https://voice.cdn.test/art.PNG?from=/models')).toBe('external-media');
        expect(identify('https://raw.githubusercontent.com/example/assets/main/cat.png')).toBe('external-media');
        expect(identify('https://api.github.com/repos/example/assets/contents/cat.png')).toBe('backup');
        expect(identify('https://cdn.test/han.woff2', 'HEAD')).toBe('external-media');
        expect(identify('https://fonts.googleapis.com/css2?family=Example')).toBe('external-media');
        expect(identify('https://cdn.test/42', 'GET', 'image/avif, image/webp, */*;q=0.5')).toBe('external-media');
        expect(identify('https://cdn.test/42', 'GET', 'text/html, image/webp')).not.toBe('external-media');
        expect(identify('https://cdn.test/42')).not.toBe('external-media');
        expect(identify('https://cdn.test/art.png', 'PUT')).not.toBe('external-media');
        expect(identify('https://open.selart.cc/v1/models', 'GET', 'image/*')).toBe('llm');
        expect(identify('https://friedsully.com/assets/build/start.js')).toBe('local-asset');
        expect(identify('https://cdn.test/voice.mp3')).toBe('audio');
    });
    it('区分对话模型（带显式用途、模型列表、Anthropic 原生、副模型）', () => {
        const chat = identifyNetworkRequestSource({
            url: 'https://open.selart.cc/v1/chat/completions',
            method: 'POST',
            body: JSON.stringify({ model: 'claude-sonnet-4-5', messages: [{ role: 'user', content: 'hi' }] }),
            explicitMeta: { appName: '消息', charName: 'Sully', purpose: '聊天回复' },
            endpoints: baseEndpoints,
        });
        expect(chat.source).toBe('对话模型 · 消息（聊天回复）');
        expect(chat.category).toBe('llm');
        expect(chat.model).toBe('claude-sonnet-4-5');
        expect(chat.configSource).toContain('主力 Claude 渠道');

        const anthropicNative = identifyNetworkRequestSource({
            url: 'https://api.anthropic.com/v1/messages',
            method: 'POST',
            headers: { 'anthropic-version': '2023-06-01' },
            body: JSON.stringify({ model: 'claude-opus-4-6', messages: [{ role: 'user', content: 'hi' }] }),
            endpoints: baseEndpoints,
        });
        expect(anthropicNative.category).toBe('llm');
        expect(anthropicNative.operation).toContain('Anthropic');
        expect(anthropicNative.model).toBe('claude-opus-4-6');

        const models = identifyNetworkRequestSource({
            url: 'https://gemini-proxy.example.com/v1/models',
            method: 'GET',
            endpoints: baseEndpoints,
        });
        expect(models.source).toContain('拉取模型列表');
        expect(models.configSource).toContain('备用 Gemini');

        const lightLlm = identifyNetworkRequestSource({
            url: 'https://light-llm.example.com/v1/chat/completions',
            method: 'POST',
            endpoints: baseEndpoints,
        });
        expect(lightLlm.source).toContain('记忆宫殿副模型');
    });

    it('把记忆宫殿 Embedding / Rerank / Supabase 与主动消息和主对话明确分开', () => {
        const emb = identifyNetworkRequestSource({
            url: 'https://api.siliconflow.cn/v1/embeddings',
            method: 'POST',
            body: JSON.stringify({ model: 'BAAI/bge-m3', input: ['a', 'b', 'c'] }),
            endpoints: baseEndpoints,
        });
        expect(emb.source).toBe('记忆宫殿 · Embedding 向量化');
        expect(emb.category).toBe('embedding');
        expect(emb.model).toBe('BAAI/bge-m3');
        expect(emb.operation).toContain('batch=3');
        expect(emb.impactHint).toContain('与主动消息推送订阅及对话主 API 不是同一个接口');

        const supa = identifyNetworkRequestSource({
            url: 'https://xyzcompany.supabase.co/rest/v1/rpc/match_vectors',
            method: 'POST',
            endpoints: baseEndpoints,
        });
        expect(supa.source).toBe('记忆宫殿 · 远程向量库 (Supabase)');
        expect(supa.category).toBe('vector-db');
    });

    it('决策模型两种格式的 /decisions 都标成决策模型，失败只静默留记录', () => {
        for (const url of ['https://generativelanguage.googleapis.com/v1beta/decisions', 'https://openrouter.ai/api/alpha/decisions']) {
            const identity = identifyNetworkRequestSource({
                url, method: 'POST', body: JSON.stringify({ model: 'gemini-decision-1', input: '小明的答案' }), endpoints: baseEndpoints,
            });
            expect(identity).toMatchObject({ source: '决策模型', category: 'decision', model: 'gemini-decision-1' });
            expect(shouldLogHttpStatusError({ status: 400, identity })).toBe(true);
            expect(isSilentHttpStatusError({ status: 400, identity })).toBe(true);
        }
    });

    it('识别主动消息 2.0 直连 Worker 与经大陆中转的各种子接口', () => {
        const token = 'abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE';
        const relayedInstant = identifyNetworkRequestSource({
            url: `https://amsg-relay.friedsully.com/t/${token}/sullyos-amsg.louis810.workers.dev/instant-chat`,
            method: 'POST',
            endpoints: baseEndpoints,
        });
        expect(relayedInstant.source).toBe('主动消息 2.0 · 即时对话（经大陆中转）');
        expect(relayedInstant.via).toBe('amsg-relay');
        expect(relayedInstant.upstreamTarget).toBe('sullyos-amsg.louis810.workers.dev');

        const directSync = identifyNetworkRequestSource({
            url: 'https://sullyos-amsg.louis810.workers.dev/client-state',
            method: 'PUT',
            endpoints: baseEndpoints,
        });
        expect(directSync.source).toBe('主动消息 2.0 · 云端状态同步');
        expect(directSync.via).toBe('direct');

        const relayedDeployBundle = identifyNetworkRequestSource({
            url: `https://amsg-relay.friedsully.com/t/${token}/_deploy/worker.bundle.js`,
            method: 'GET',
            endpoints: baseEndpoints,
        });
        expect(relayedDeployBundle.source).toBe('主动消息 2.0 · 部署代码包拉取（经大陆中转）');
        expect(relayedDeployBundle.via).toBe('amsg-relay');
        expect(relayedDeployBundle.upstreamTarget).toBe('raw.githubusercontent.com');

        const relayedCfApi = identifyNetworkRequestSource({
            url: `https://amsg-relay.friedsully.com/t/${token}/_cf-api?path=%2Fuser%2Ftokens%2Fverify`,
            method: 'POST',
            endpoints: baseEndpoints,
        });
        expect(relayedCfApi.source).toBe('主动消息 2.0 · Cloudflare 部署代理（经大陆中转）');
        expect(relayedCfApi.via).toBe('amsg-relay');
        expect(relayedCfApi.upstreamTarget).toBe('api.cloudflare.com');

        const proxyDeployBundle = identifyNetworkRequestSource({
            url: 'https://proxy.friedsully.com/amsg-bundle?file=worker.bundle.js',
            method: 'GET',
            endpoints: baseEndpoints,
        });
        expect(proxyDeployBundle.source).toBe('主动消息 2.0 · 部署代码包代理');
        expect(proxyDeployBundle.via).toBe('proxy-worker');

        const githubDeployBundle = identifyNetworkRequestSource({
            url: 'https://raw.githubusercontent.com/Tosd0/sullyos-workers/main/amsg/worker.bundle.js',
            method: 'GET',
            endpoints: baseEndpoints,
        });
        expect(githubDeployBundle.source).toBe('主动消息 2.0 · 部署代码包（GitHub 直连）');
        expect(githubDeployBundle.category).toBe('amsg2');
    });

    it('识别主代理 Worker 下的网易云、微博、WebDAV、点单 MCP、热榜搜索等各条支线', () => {
        expect(identifyNetworkRequestSource({
            url: 'https://proxy.friedsully.com/netease/song/url',
            method: 'POST',
            endpoints: baseEndpoints,
        })).toMatchObject({
            source: '音乐 · 网易云代理 (song/url)',
            category: 'music',
            via: 'proxy-worker',
        });

        expect(identifyNetworkRequestSource({
            url: 'https://proxy.friedsully.com/webdav?url=' + encodeURIComponent('https://dav.jianguoyun.com/dav/SullyBackup/'),
            method: 'POST',
            headers: { 'X-WebDAV-Method': 'PROPFIND' },
            endpoints: baseEndpoints,
        })).toMatchObject({
            source: '云备份 · WebDAV 代理 (PROPFIND)',
            category: 'backup',
            via: 'proxy-worker',
            upstreamTarget: 'dav.jianguoyun.com',
        });

        expect(identifyNetworkRequestSource({
            url: 'https://proxy.friedsully.com/weibo',
            method: 'POST',
            body: JSON.stringify({ action: 'timeline' }),
            endpoints: baseEndpoints,
        }).source).toBe('好友圈 · 微博同步 (timeline)');

        expect(identifyNetworkRequestSource({
            url: 'https://proxy.friedsully.com/mcp/luckin',
            method: 'POST',
            body: JSON.stringify({ jsonrpc: '2.0', method: 'tools/call', params: { name: 'search_menu' } }),
            endpoints: baseEndpoints,
        })).toMatchObject({
            source: 'MCP · 瑞幸点单代理',
            operation: 'tools/call:search_menu',
        });
    });

    it('识别通用 MCP（经代理转发与直连）、语音服务、彼方、装扮与本机资源', () => {
        const mcpProxied = identifyNetworkRequestSource({
            url: 'https://my-mcp-proxy.workers.dev/?target=' + encodeURIComponent('https://mcp.amap.com/sse'),
            method: 'POST',
            body: JSON.stringify({ jsonrpc: '2.0', method: 'tools/call', params: { name: 'maps_weather' } }),
            endpoints: baseEndpoints,
        });
        expect(mcpProxied.source).toBe('MCP · 高德地图 MCP（经代理）');
        expect(mcpProxied.operation).toBe('tools/call:maps_weather');

        expect(identifyNetworkRequestSource({
            url: 'https://api.minimaxi.com/v1/t2a_v2',
            method: 'POST',
            endpoints: baseEndpoints,
        }).source).toContain('MiniMax 语音合成');

        expect(identifyNetworkRequestSource({
            url: 'https://bifang.friedsully.com/po/poem/active',
            method: 'GET',
            endpoints: baseEndpoints,
        }).source).toContain('彼方 · 信号坠落处');

        expect(identifyNetworkRequestSource({
            url: 'https://beauty.friedsully.com/api/shares/S-1234',
            method: 'GET',
            endpoints: baseEndpoints,
        }).source).toBe('装扮 · 美化分享码服务');

        expect(identifyNetworkRequestSource({
            url: 'https://report.atsully.to0v0.com/report',
            method: 'POST',
            endpoints: baseEndpoints,
        })).toMatchObject({ source: '应用管理 · 自定义 App 举报', via: 'direct' });

        expect(identifyNetworkRequestSource({
            url: 'https://apps.atsully.to0v0.com/list',
            method: 'GET',
            endpoints: baseEndpoints,
        })).toMatchObject({ source: '应用管理 · 自定义 App 审核名单', via: 'direct' });

        expect(identifyNetworkRequestSource({
            url: `https://apps.atsully.to0v0.com/packages/${'a'.repeat(64)}.zip`,
            method: 'GET',
            endpoints: baseEndpoints,
        })).toMatchObject({ source: '应用管理 · 用链接安装过审 App', via: 'direct', operation: 'GET /packages/…' });

        expect(identifyNetworkRequestSource({
            url: 'https://friedsully.com/room3d/catalog.json',
            method: 'GET',
            pageOrigin: 'https://friedsully.com',
            endpoints: baseEndpoints,
        }).source).toBe('本机资源 · 3D 家园模型/动作素材');
    });
});

describe('SystemLog 组装与关键排障守卫', () => {
    it('真实复现：前台发消息时后台 Embedding 报 Load failed，绝不再打成笼统的 source="Network" 且不冒认前台聊天归属', () => {
        const { log, kind } = buildFetchFailureSystemLog({
            url: 'https://api.siliconflow.cn/v1/embeddings',
            method: 'POST',
            body: JSON.stringify({ model: 'BAAI/bge-m3', input: ['最近聊到的猫粮'] }),
            durationMs: 1727,
            error: new TypeError('Load failed'),
            startedAtPerf: 100,
            // 没有显式 meta，只有用户在消息界面的环境快照
            ambientMeta: { appId: 'chat', appName: '消息', charId: 'char-1', charName: 'Sully' },
            visibilityAtStart: 'visible',
            visibilityAtEnd: 'visible',
            caller: 'callEmbeddingAPI (utils/memoryPalace/embedding.ts:129:26)',
            endpoints: baseEndpoints,
            pageOrigin: 'https://qegj567-cloud.github.io',
            pageProtocol: 'https:',
            online: true,
            perf: { getEntriesByName: () => [] },
        });

        expect(kind).toBe('blocked');
        expect(log.source).toBe('记忆宫殿 · Embedding 向量化');
        expect(log.source).not.toBe('Network');
        expect(log.message).toContain('POST api.siliconflow.cn/v1/embeddings');
        expect(log.message).toContain('Load failed');
        expect(log.context).toMatchObject({
            category: 'embedding',
            failureKind: 'blocked',
            model: 'BAAI/bge-m3',
            attributionMode: 'ambient',
            appName: '消息',
            charName: 'Sully',
            backgroundedDuringRequest: false,
        });
        expect(log.detail).toContain('模块来源: 记忆宫殿 · Embedding 向量化');
        expect(log.detail).toContain('当时前台状态: 界面=消息 · 当前角色=Sully（未显式传归属，可能是后台自动任务）');
        expect(log.detail).not.toContain('调用点显式标记');
        expect(log.detail).toContain('与主动消息推送订阅及对话主 API 不是同一个接口');
    });

    it('请求期间曾切换至后台/锁屏时，主动点明移动端后台断连线索', () => {
        const { log } = buildFetchFailureSystemLog({
            url: 'https://open.selart.cc/v1/chat/completions',
            method: 'POST',
            body: JSON.stringify({ model: 'claude-sonnet-4-5', messages: [{ role: 'user', content: '在吗' }] }),
            durationMs: 8420,
            error: new TypeError('Load failed'),
            startedAtPerf: 200,
            explicitMeta: { appName: '消息', charName: 'Sully', purpose: '聊天回复' },
            visibilityAtStart: 'visible',
            visibilityAtEnd: 'visible', // iOS 切回前台后才执行 catch
            backgroundedDuringRequest: true,
            endpoints: baseEndpoints,
            pageOrigin: 'https://friedsully.com',
            pageProtocol: 'https:',
            online: true,
            perf: { getEntriesByName: () => [] },
        });

        expect(log.message).toContain('期间曾切换至后台');
        expect(log.context?.backgroundedDuringRequest).toBe(true);
        expect(log.context?.attributionMode).toBe('explicit');
        expect(log.detail).toContain('请求期间进入过后台/锁屏');
        expect(log.detail).toContain('优先保持前台重试一次');
    });

    it('已收到 HTTP 200 响应头后在流式读取途中报错，归为 stream-interrupted 且不做无意义的 no-cors 探测', () => {
        const { log, kind } = buildFetchFailureSystemLog({
            url: 'https://open.selart.cc/v1/chat/completions',
            method: 'POST',
            durationMs: 24_500,
            error: new TypeError('network error'),
            startedAtPerf: 300,
            explicitMeta: { appName: '见面', purpose: '剧情见面生成' },
            responseHeadersReceived: {
                status: 200,
                headersMs: 680,
                contentType: 'text/event-stream',
                streamUpgraded: true,
            },
            endpoints: baseEndpoints,
            pageOrigin: 'https://friedsully.com',
            pageProtocol: 'https:',
            online: true,
        });

        expect(kind).toBe('stream-interrupted');
        expect(shouldProbeReachability(kind)).toBe(false);
        expect(log.message).toContain('流式读取中断(HTTP 200)');
        expect(log.detail).toContain('已于 680ms 收到 HTTP 200 响应头');
        expect(log.detail).toContain('DNS、跨域头和初始握手均已通过');
        expect(log.detail).not.toContain('DNS 无法解析');
    });

    it('HTTP 状态错误精确提取服务商报错与中转错误码，且放过 WebDAV 404 等正常探测', () => {
        const webdavId = identifyNetworkRequestSource({
            url: 'https://proxy.friedsully.com/webdav',
            method: 'POST',
            headers: { 'X-WebDAV-Method': 'PROPFIND' },
            endpoints: baseEndpoints,
        });
        expect(shouldLogHttpStatusError({ status: 404, identity: webdavId })).toBe(false);

        const token = 'abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE';
        const relayUrl = `https://amsg-relay.friedsully.com/t/${token}/sullyos-amsg.louis810.workers.dev/instant-chat`;
        const relayId = identifyNetworkRequestSource({ url: relayUrl, method: 'POST', endpoints: baseEndpoints });
        expect(shouldLogHttpStatusError({ status: 401, identity: relayId, relayErrorCode: 'invalid_token' })).toBe(true);

        const relayLog = buildHttpErrorSystemLog({
            url: relayUrl,
            method: 'POST',
            status: 401,
            responseText: '{"error":"invalid_token"}',
            relayErrorCode: 'invalid_token',
            durationMs: 120,
            identity: relayId,
        });
        expect(relayLog.source).toBe('主动消息 2.0 · 即时对话（经大陆中转）');
        expect(relayLog.message).toContain('HTTP 401');
        expect(relayLog.message).toContain('中转令牌无效');
        expect(JSON.stringify(relayLog)).not.toContain(token);
    });

    it('shouldShowNetworkSelfCheck 只对真实连接故障打开自查清单，不对 HTTP 业务错误或主动取消误弹', () => {
        const httpLog = buildHttpErrorSystemLog({
            url: 'https://open.selart.cc/v1/chat/completions',
            method: 'POST',
            status: 429,
            responseText: '{"error":{"message":"Rate limit reached"}}',
            endpoints: baseEndpoints,
        });
        const abortErr = Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
        const abortedLog = buildFetchFailureSystemLog({
            url: 'https://open.selart.cc/v1/chat/completions',
            error: abortErr,
            startedAtPerf: 0,
            endpoints: baseEndpoints,
        }).log;
        const blockedLog = buildFetchFailureSystemLog({
            url: 'https://api.siliconflow.cn/v1/embeddings',
            error: new TypeError('Failed to fetch'),
            startedAtPerf: 0,
            online: true,
            pageProtocol: 'https:',
            endpoints: baseEndpoints,
        }).log;

        expect(shouldShowNetworkSelfCheck([httpLog, abortedLog])).toBe(false);
        expect(shouldShowNetworkSelfCheck([httpLog, blockedLog])).toBe(true);
    });

    it('console.error 来源识别与调用栈提取、JSON 导出包裹结构正常运作', () => {
        const stack = [
            'Error',
            '    at captureCallerHint (https://friedsully.com/assets/networkRequestSource.ts:510:12)',
            '    at patchedFetch (https://friedsully.com/context/OSContext.tsx:1199:20)',
            '    at safeFetchJson (https://friedsully.com/utils/safeApi.ts:467:28)',
            '    at callEmbeddingAPI (https://friedsully.com/utils/memoryPalace/embedding.ts?t=12345:129:26)',
            '    at recallMemories (https://friedsully.com/utils/memoryPalace/pipeline.ts:88:14)',
        ].join('\n');
        const caller = extractCallerHint(stack);
        expect(caller).toBe('callEmbeddingAPI (utils/memoryPalace/embedding.ts:129:26) <- recallMemories (utils/memoryPalace/pipeline.ts:88:14)');

        expect(identifyApplicationErrorSource('❌ [Embedding] API 400: input too long')).toBe('应用报错 · 记忆宫殿 · Embedding');
        const appLog = buildConsoleErrorSystemLog({
            message: '❌ [MemoryPalace] 后台处理异常: quota exceeded',
            caller,
            ambientMeta: { appName: '消息', charName: 'Sully' },
        });
        expect(appLog.source).toBe('应用报错 · 记忆宫殿');
        expect(appLog.detail).toContain('当时前台状态: 界面=消息 · 当前角色=Sully');

        const exported = buildSystemLogsExportPayload([appLog]);
        expect(exported.count).toBe(1);
        expect(exported.build.appVersion).toBeTruthy();
        expect(exported.logs[0].source).toBe('应用报错 · 记忆宫殿');
    });

    it('classifyFetchFailure 在收到响应头但请求被主动 abort 时仍判为 aborted', () => {
        const err = Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
        expect(classifyFetchFailure({
            url: 'https://open.selart.cc/v1/chat/completions',
            error: err,
            responseHeadersReceived: { status: 200, headersMs: 300 },
        })).toBe('aborted');
    });

    it('打包后的压缩 chunk 名不冒充业务模块，Safari 无首行超长报错在 detail 中完整保留', () => {
        const minifiedCaller = 'main-7bd7a3cf.js:1:48291 <- Chat-9f12a0.js:1:920';
        const longMsg = '请求处理失败：' + '关键诊断原因片段'.repeat(25);
        const safariStack = '@https://friedsully.com/assets/build/main-7bd7a3cf.js:1:48291\n@https://friedsully.com/assets/build/vendor-react-112233.js:1:99';
        const appLog = buildConsoleErrorSystemLog({
            message: `${longMsg} [object Object]`,
            stacks: safariStack,
            caller: minifiedCaller,
            ambientMeta: { appName: '音乐', charName: 'Sully' },
        });
        expect(appLog.source).toBe('应用报错（当前界面：音乐）');
        expect(appLog.source).not.toContain('main-7bd7a3cf');
        expect(appLog.source).not.toContain('object Object');
        expect(appLog.detail).toContain(longMsg);

        const wrappedStack = [
            'Error',
            '    at n (https://friedsully.com/assets/build/main-7bd7a3cf.js:1:10)',
            '    at r (https://friedsully.com/assets/build/main-7bd7a3cf.js:1:20)',
            '    at a (https://friedsully.com/assets/build/vendor-react-112233.js:1:30)',
            '    at playSong (https://friedsully.com/assets/build/MusicApp-abc123.js:2:400)',
        ].join('\n');
        expect(extractCallerHint(wrappedStack, { skipTopFrames: 2 })).toBe('playSong (assets/build/MusicApp-abc123.js:2:400)');
    });

    it('读取真实 ApiPreset 嵌套 config.baseUrl 与 aetheros.mcp.servers，并按前后台区分 HTTP 静默入池', () => {
        const store = new Map<string, string>([
            ['os_api_presets', JSON.stringify([{ id: 'p1', name: '嵌套预设', config: { baseUrl: 'https://nested.preset.example/v1', model: 'm' } }])],
            ['aetheros.mcp.servers', JSON.stringify([{ id: 's1', name: '搜索MCP', url: 'https://mcp.search.example/sse' }])],
        ]);
        const snap = readConfiguredEndpointsSnapshot({ getItem: (k: string) => store.get(k) ?? null });
        expect(snap.apiPresets).toEqual([{ name: '嵌套预设', baseUrl: 'https://nested.preset.example/v1' }]);
        expect(snap.mcpServers).toEqual([{ name: '搜索MCP', url: 'https://mcp.search.example/sse', proxyUrl: undefined }]);

        const musicId = identifyNetworkRequestSource({ url: 'https://proxy.friedsully.com/netease/song/url', method: 'POST', endpoints: baseEndpoints });
        expect(shouldLogHttpStatusError({ status: 502, identity: musicId, method: 'POST' })).toBe(true);
        expect(isSilentHttpStatusError({ status: 502, identity: musicId, ambientMeta: { appName: '音乐' } })).toBe(false);
        expect(isSilentHttpStatusError({ status: 502, identity: musicId, ambientMeta: { appName: '消息' } })).toBe(true);

        const amsgSyncId = identifyNetworkRequestSource({ url: 'https://sullyos-amsg.louis810.workers.dev/state', method: 'POST', endpoints: baseEndpoints });
        expect(shouldLogHttpStatusError({ status: 500, identity: amsgSyncId, method: 'POST' })).toBe(true);
        expect(isSilentHttpStatusError({ status: 500, identity: amsgSyncId, ambientMeta: { appName: '消息' } })).toBe(true);

        const amsgCapProbe = identifyNetworkRequestSource({ url: 'https://sullyos-amsg.louis810.workers.dev/capabilities', method: 'GET', endpoints: baseEndpoints });
        expect(shouldLogHttpStatusError({ status: 404, identity: amsgCapProbe, method: 'GET' })).toBe(false);
    });
});

// iOS 安装包里没有浏览器，传了 isIosPackage 的影响范围和切后台提示不能再提浏览器。
describe('iOS 安装包的来源提示', () => {
    const urls = [
        'https://amsg-relay.friedsully.com/t/abcdefghijklmnopqrstuvwxyz/sullyos-amsg.louis810.workers.dev/instant-chat',
        'https://sullyos-amsg.louis810.workers.dev/client-state',
        'https://mcp.amap.com/sse',
    ];

    it('中转、直连 Worker、直连 MCP 三条影响范围不提浏览器，不传参数时照旧', () => {
        for (const url of urls) {
            const ios = identifyNetworkRequestSource({ url, method: 'POST', endpoints: baseEndpoints, isIosPackage: true });
            const web = identifyNetworkRequestSource({ url, method: 'POST', endpoints: baseEndpoints });
            expect(ios.impactHint).toContain('应用');
            expect(ios.impactHint).not.toMatch(/浏览器|扩展|无痕/);
            expect(web.impactHint).toContain('浏览器');
            expect(ios.impactHint?.replace('应用', '浏览器')).toBe(web.impactHint);
        }
    });

    it('切后台断连的建议不提浏览器', () => {
        const identity = identifyNetworkRequestSource({ url: urls[1], endpoints: baseEndpoints, isIosPackage: true });
        const ios = buildIdentityErrorAdvice({ identity, failureKind: 'blocked', backgroundedDuringRequest: true, isIosPackage: true });
        expect(ios?.action).not.toMatch(/浏览器|扩展|无痕/);
        expect(buildIdentityErrorAdvice({ identity, failureKind: 'blocked', backgroundedDuringRequest: true })?.action)
            .toBe('移动端浏览器进入后台或锁屏时会切断进行中的请求，请保持页面在前台重试一次。');
    });

    it('经 buildFetchFailureSystemLog 自行识别来源时也带上参数', () => {
        const { log } = buildFetchFailureSystemLog({
            url: urls[2], method: 'POST', error: new TypeError('Failed to fetch'), startedAtPerf: 0,
            endpoints: baseEndpoints, online: true, pageOrigin: 'https://sullyos.example.com', pageProtocol: 'https:',
            perf: { getEntriesByName: () => [] }, isIosPackage: true,
        });
        expect(`${log.detail}\n${log.advice?.action ?? ''}`).not.toMatch(/浏览器|无痕/);
    });
});

describe('isExpectedAmsgHttpReply（主动消息 2.0 正常流程的非 2xx 不报红）', () => {
    const token = 'abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE';
    const worker = 'sullyos-amsg.example.workers.dev';
    const identify = (path: string, method: string) => identifyNetworkRequestSource({
        url: `https://amsg-relay.friedsully.com/t/${token}/${worker}/${path}`,
        method,
        endpoints: baseEndpoints,
    });
    const reply = (code: string) => JSON.stringify({ success: false, error: { code } });

    it('即时对话补图握手 409 CHAT_BLOBS_MISSING 不记', () => {
        const identity = identify('instant-chat', 'POST');
        expect(isExpectedAmsgHttpReply({ status: 409, identity, responseText: reply('CHAT_BLOBS_MISSING') })).toBe(true);
        expect(isExpectedAmsgHttpReply({ status: 409, identity, responseText: reply('INSTANT_CHAT_STATE_STALE') })).toBe(false);
        expect(isExpectedAmsgHttpReply({ status: 409, identity, responseText: '<html>' })).toBe(false);
    });

    it('任务更新 404 TASK_NOT_FOUND 不记，其余照记', () => {
        const identity = identify('update-message?id=abc', 'PUT');
        expect(isExpectedAmsgHttpReply({ status: 404, identity, responseText: reply('TASK_NOT_FOUND') })).toBe(true);
        expect(isExpectedAmsgHttpReply({ status: 404, identity, responseText: reply('NOT_FOUND') })).toBe(false);
    });

    it('同样的错误码出现在别的路由上照记', () => {
        const identity = identify('client-state', 'PUT');
        expect(isExpectedAmsgHttpReply({ status: 409, identity, responseText: reply('CHAT_BLOBS_MISSING') })).toBe(false);
    });
});
