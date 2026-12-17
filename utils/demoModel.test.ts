import { readFileSync } from 'node:fs';
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('./amsgStateSync', () => ({ syncAmsgLlmCredentials: vi.fn() }));

import type { APIConfig } from '../types';
import { mergeApiConfigUpdate } from './apiConfigNormalize';
import { DEMO_MODEL_BASE, DEMO_MODEL_ID, demoModelFetch, enterDemoModel, exitDemoModel, isDemoModelUrl, isOnDemoModel } from './demoModel';
import { extractContent } from './safeApi';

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
