import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./amsgStateSync', () => ({ syncAmsgLlmCredentials: vi.fn() }));

import type { APIConfig } from '../types';
import { mergeApiConfigUpdate } from './apiConfigNormalize';
import { DEMO_MODEL_BASE, DEMO_MODEL_ID, demoModelFetch, enterDemoModel, exitDemoModel, isDemoModelUrl, isOnDemoModel } from './demoModel';
import { getCollaborationMakerPrompt } from '../features/collaboration/makers';
import { fetchLlm } from './anthropicApi';
import { extractContent, safeFetchJson } from './safeApi';
import { parseSseToCompletion } from './sseCompletion';

// 照 OSContext.updateApiConfig 落盘，和 fakeLlmSwitch.test.ts 同一写法。
let current: APIConfig;
const updateApiConfig = (updates: Partial<APIConfig>) => {
    current = mergeApiConfigUpdate(current, updates);
    localStorage.setItem('os_api_config', JSON.stringify(current));
};
const seed = (config: Partial<APIConfig>) => { current = config as APIConfig; localStorage.setItem('os_api_config', JSON.stringify(config)); };

beforeEach(() => localStorage.clear());

it('开启后主对话指向演示地址，退出后回到开启前的配置', () => {
    seed({ baseUrl: '', apiKey: '', minimaxApiKey: 'mm-key' });
    enterDemoModel(current, updateApiConfig);
    expect(current).toMatchObject({ baseUrl: DEMO_MODEL_BASE, model: DEMO_MODEL_ID, minimaxApiKey: 'mm-key' });
    expect(isOnDemoModel(current)).toBe(true);
    exitDemoModel(updateApiConfig);
    expect(current).toMatchObject({ baseUrl: '', apiKey: '', minimaxApiKey: 'mm-key' });
    expect(current.model || '').toBe('');
    expect(isOnDemoModel(current)).toBe(false);
});

it('本机没有备份（配置是随备份文件导过来的）时，退出就是清空主对话连接', () => {
    seed({ baseUrl: DEMO_MODEL_BASE, apiKey: 'fake-llm', model: DEMO_MODEL_ID, apiType: 'openai' });
    exitDemoModel(updateApiConfig);
    expect(current).toMatchObject({ baseUrl: '', apiKey: '', model: '' });
    expect(current.apiType).toBeUndefined();
});

it('只认演示地址下的路径', () => {
    expect(isDemoModelUrl(`${DEMO_MODEL_BASE}/chat/completions`)).toBe(true);
    expect(isDemoModelUrl(`${DEMO_MODEL_BASE}/models`)).toBe(true);
    expect(isDemoModelUrl('https://api.example.com/v1/chat/completions')).toBe(false);
    expect(isDemoModelUrl(`${DEMO_MODEL_BASE}.example.com/chat/completions`)).toBe(false);
});

it('演示请求在本机作答，不经过网络', async () => {
    const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('演示模式不应联网'));
    const res = await demoModelFetch(`${DEMO_MODEL_BASE}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: DEMO_MODEL_ID, messages: [{ role: 'user', content: '（电话刚接通。你先开口' }] }),
    });
    const text = extractContent(await res.json());
    // 最后一条 user 常常是 App 塞的指令（电话、见面、小屋），复述出来就是把提示词摆给用户看
    expect(text).not.toContain('电话刚接通');
    expect(text).toContain('演示模式');
    expect(text).not.toContain('假模型');
    expect(network).not.toHaveBeenCalled();
    network.mockRestore();
});

it('全局 fetch 包装先认演示地址，再考虑其他通道', () => {
    const source = readFileSync('context/OSContext.tsx', 'utf8');
    expect(source).toMatch(/const modelTransport = isDemoModelUrl\(urlStr\) \? demoModelFetch\s/);
});

it('调用方中止时和真的 fetch 一样立刻以中止失败，不等假模型作答', async () => {
    const controller = new AbortController();
    const pending = demoModelFetch(`${DEMO_MODEL_BASE}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'fake/hang-300ms', messages: [{ role: 'user', content: '在吗' }] }),
        signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 20);
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    // 开始前就中止的也一样
    await expect(demoModelFetch(`${DEMO_MODEL_BASE}/chat/completions`, { method: 'POST', signal: controller.signal }))
        .rejects.toMatchObject({ name: 'AbortError' });
});

describe('按用途给示例回复', () => {
    const post = async (body: object, purpose?: string) => {
        const res = await demoModelFetch(`${DEMO_MODEL_BASE}/chat/completions`, {
            method: 'POST', body: JSON.stringify({ messages: [{ role: 'user', content: '在吗' }], ...body }),
            ...(purpose ? { __sullyMeta: { appId: 'chat', purpose } } : {}),
        } as RequestInit);
        return { status: res.status, text: res.ok ? extractContent(await res.json()) : '' };
    };
    const demo = { model: DEMO_MODEL_ID };

    it('safeFetchJson 挂的用途一路带到演示通道', async () => {
        // 与 context/OSContext.tsx 的 patchedFetch 同一步：fetchLlm 用演示通道发，init 原样交过去
        vi.stubGlobal('fetch', (resource: RequestInfo | URL, init?: any) => fetchLlm(resource, { ...init }, demoModelFetch, true));
        try {
            const data = await safeFetchJson(`${DEMO_MODEL_BASE}/chat/completions`, {
                method: 'POST', body: JSON.stringify({ ...demo, messages: [{ role: 'user', content: '你是角色表演顾问。' }] }),
            }, 0, 0, { appName: '电话', purpose: '生成视频表演人格' });
            expect(extractContent(data)).toBe('{}');
        } finally { vi.unstubAllGlobals(); }
    });

    it('同一用途连续请求会换内容', async () => {
        const replies = [];
        for (let i = 0; i < 2; i++) replies.push((await post(demo, '见面离开提醒')).text);
        expect(replies[0]).not.toBe(replies[1]);
    });

    it('流式：短台词一次一个字，长文一次多个字，块数封顶在两三秒内', async () => {
        const chunks = async (body: object, purpose: string) => {
            const res = await demoModelFetch(`${DEMO_MODEL_BASE}/chat/completions`, { method: 'POST', body: JSON.stringify({ stream: true, ...body }), __sullyMeta: { purpose } } as RequestInit);
            const raw = await res.text();
            const pieces = [...raw.matchAll(/^data: (\{.*\})$/gm)].map(m => JSON.parse(m[1]).choices[0].delta)
                .map(delta => delta.content ?? delta.reasoning_content).filter(Boolean) as string[];
            return { pieces, text: extractContent(parseSseToCompletion(raw)) };
        };
        const maker = getCollaborationMakerPrompt('launcher-widget');
        const long = await chunks({ ...demo, messages: [{ role: 'system', content: maker }, { role: 'user', content: '做个小组件' }] }, '协同角色发言');
        expect(long.text.length).toBeGreaterThan(900);
        // 每块间隔 20 毫秒；思考和正文分开切，各自可能多出不满的一块
        expect(long.pieces.length).toBeLessThanOrEqual(102);
        expect(long.pieces.join('')).toBe(long.text);
        const short = await chunks({ ...demo, messages: [{ role: 'user', content: '（电话里安静了好一会儿）' }] }, '语音通话');
        expect(short.text.length).toBeLessThan(100);
        expect(short.pieces.every(piece => Array.from(piece).length === 1)).toBe(true);
        // 其他场景的慢速逐字不受影响
        const slow = await chunks({ model: 'fake/slow-stream-1ms', messages: [{ role: 'user', content: '在吗' }] }, '聊天回复');
        expect(slow.pieces.every(piece => Array.from(piece).length === 1)).toBe(true);
    });

    it('吐字途中调用方中止：正文立刻以中止原因断开，不再往下吐', async () => {
        const controller = new AbortController();
        const res = await demoModelFetch(`${DEMO_MODEL_BASE}/chat/completions`, {
            method: 'POST', signal: controller.signal, body: JSON.stringify({ ...demo, stream: true, messages: [{ role: 'user', content: '在吗' }] }), __sullyMeta: { purpose: '聊天回复' },
        } as RequestInit);
        const reader = res.body!.getReader();
        await reader.read();
        controller.abort(); // 只读过一块，后面的还在路上；不用定时器抢时间，机器忙时回复可能先吐完
        let rest = 0;
        await expect((async () => { while (!(await reader.read()).done) rest++; })()).rejects.toMatchObject({ name: 'AbortError' });
        expect(rest).toBeLessThanOrEqual(2); // 已经进管道的那一两块
    });

    it('某条示例写不出来时记下原因、改用默认回复，不让整个功能报错', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { demoReplyFor } = await import('../worker/fake-llm/src/demo');
        expect(demoReplyFor({ purpose: '聊天回复', turn: 0, now: 0, requestText: '', lastUser: '', messages: null as any })).toBeNull();
        expect(logged).toHaveBeenCalledWith(expect.stringContaining('聊天回复'), expect.any(Error));
        logged.mockRestore();
    });

    it('没有示例的用途和没写用途的请求照旧走默认回复', async () => {
        for (const purpose of [undefined, '还没有登记的用途']) expect((await post(demo, purpose)).text).toContain('演示模式的固定回复');
    });

    it('演示模式里 #fake: 指令不生效，不管这个用途有没有示例', async () => {
        const messages = [{ role: 'user', content: '#fake:error-500 测一下' }];
        for (const purpose of ['聊天回复', '还没有登记的用途', undefined]) expect((await post({ ...demo, messages }, purpose)).status).toBe(200);
    });

    it('只在 fake/demo 下生效：其他场景带着用途也按场景回，指令照常', async () => {
        expect((await post({ model: 'fake/basic' }, '生成视频表演人格')).text).toContain('假模型');
        expect((await post({ model: 'fake/basic', messages: [{ role: 'user', content: '#fake:error-500 测一下' }] }, '聊天回复')).status).toBe(500);
    });

    it('部署出去的假模型收不到用途，fake/demo 仍是原来的固定回复，指令照常', async () => {
        const { default: worker } = await import('../worker/fake-llm/src/index');
        const ask = (content: string) => worker.fetch(new Request('https://w.test/v1/chat/completions', { method: 'POST', body: JSON.stringify({ ...demo, messages: [{ role: 'user', content }] }) }), {});
        expect(extractContent(await (await ask('在吗')).json())).toContain('演示模式的固定回复');
        expect((await ask('#fake:error-500 测一下')).status).toBe(500);
    });

    it('工具结果回来后的收尾不露调试用语和工具原文', async () => {
        const messages = [{ role: 'user', content: '查一下' }, { role: 'tool', content: 'TOOL_RAW_RESULT' }];
        const { text } = await post({ ...demo, messages }, 'MCP 工具续写');
        expect(text).not.toMatch(/假模型|TOOL_RAW_RESULT/);
        expect((await post({ model: 'fake/basic', messages })).text).toContain('假模型');
    });
});
