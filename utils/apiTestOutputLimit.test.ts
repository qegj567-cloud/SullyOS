// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

// 设置里的「测试连接」：请求用这套配置自己的输出上限（不再写死 5，带思考的模型会必然空回），
// 达到上限没写出正文时明说是上限太小，埋点记「输出上限」。
vi.mock('../context/OSContext', () => ({ useOS: () => null }));
const tracked = vi.hoisted(() => [] as Array<[string, Record<string, string>]>);
vi.mock('./analytics', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./analytics')>()),
    trackEvent: (name: string, props: Record<string, string>) => { tracked.push([name, props]); },
}));

import { createOutputLimitError } from './outputLimit';
import ApiSlotEditor from '../components/settings/ApiSlotEditor';
import ApiPresetEditorModal from '../components/settings/ApiPresetEditorModal';

const config = { baseUrl: 'https://api.test/v1', apiKey: 'k', model: 'thinker', maxTokens: 300 };
const completion = (message: any, finish_reason: string) => new Response(
    JSON.stringify({ choices: [{ message, finish_reason }] }), { headers: { 'content-type': 'application/json' } });

async function runTest(kind: 'slot' | 'preset', reply: () => Response, props: object = {}) {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const fetchMock = vi.fn(async () => reply());
    vi.stubGlobal('fetch', fetchMock);
    tracked.length = 0;
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
        await act(async () => root.render(kind === 'slot'
            ? createElement(ApiSlotEditor, { slotName: '记忆副API', value: config, onCommit: () => {}, allowFollow: false, ...props })
            : createElement(ApiPresetEditorModal, { isOpen: true, inline: true, mode: 'create', initialConfig: config, onClose: () => {} })));
        const button = Array.from(host.querySelectorAll('button')).find(b => b.textContent === '测试连接')!;
        await act(async () => { button.click(); });
        await vi.waitFor(() => expect(host.querySelector('[role="status"]')?.textContent).toBeTruthy());
        const body = JSON.parse((fetchMock.mock.calls[0] as any[] | undefined)?.[1].body ?? 'null'); // 自定义测试器不经 fetch
        return { body, status: host.querySelector('[role="status"]')!.textContent!, events: tracked.filter(([n]) => n === '测试API连接') };
    } finally {
        act(() => root.unmount());
        host.remove();
        vi.unstubAllGlobals();
    }
}

afterEach(() => vi.restoreAllMocks());

describe.each(['slot', 'preset'] as const)('测试连接 · %s', kind => {
    it('请求带这套配置的 max_tokens，不是 5', async () => {
        const { body } = await runTest(kind, () => completion({ content: '你好' }, 'stop'));
        expect(body.max_tokens).toBe(300);
    });
    it('达到上限没写出正文：明说上限太小，埋点记「输出上限」', async () => {
        const { status, events } = await runTest(kind, () => completion({ content: '', reasoning_content: '想' }, 'length'));
        expect(status).toContain('输出上限（max_tokens）太小');
        expect(status).toContain('最大生成 Token');
        expect(events.at(-1)?.[1]).toMatchObject({ 结果: '失败', 原因: '输出上限' });
    });
    it('其它原因的空回复保持原文案', async () => {
        const { status, events } = await runTest(kind, () => completion({ content: '' }, 'stop'));
        expect(status).toMatch(/^接口已响应，但回复(内容)?为空$/);
        expect(events.at(-1)?.[1]).toMatchObject({ 原因: '返回内容为空' });
    });
});

it('协同工作：按它实际会发的上限测，不读接口配置里的；太小时指向「单次最大输出」', async () => {
    const collaboration = (limit: object) => ({ slotName: '协同工作', hideOutputLimit: true, testOutputLimit: () => limit, meta: { appId: 'collaboration', outputLimitOwner: 'collaboration' } });
    const cut = () => completion({ content: '', reasoning_content: '想' }, 'length');
    const filled = await runTest('slot', cut, collaboration({ max_tokens: 8000 }));
    expect(filled.body.max_tokens).toBe(8000);
    expect(filled.status).toContain('单次最大输出');
    expect(filled.status).not.toContain('最大生成 Token');
    expect((await runTest('slot', cut, collaboration({}))).body).not.toHaveProperty('max_tokens');
});

it('识图：上限写死，测试失败照它自己的说明显示，不提用户调不到的设置', async () => {
    const { status } = await runTest('slot', () => completion({ content: '你好' }, 'stop'), {
        hideOutputLimit: true, customTestRunner: async () => { throw createOutputLimitError({ fixed: true, maxTokens: 4000 }); },
    });
    expect(status).toContain('此功能的上限是固定的');
    expect(status).not.toContain('最大生成 Token');
});

it('输出上限固定的功能（识图）不显示「最大生成 Token」，推理强度等其他高级项照常显示', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const advanced = async (props: object) => {
        const host = document.createElement('div');
        const root = createRoot(host);
        await act(async () => root.render(createElement(ApiSlotEditor, { slotName: '独立识图', value: config, onCommit: () => {}, allowFollow: false, ...props })));
        await act(async () => { Array.from(host.querySelectorAll('button')).find(b => b.textContent?.startsWith('高级'))!.click(); });
        const text = host.textContent!;
        act(() => root.unmount());
        return text;
    };
    expect(await advanced({})).toContain('最大生成 Token（max_tokens）');
    const fixed = await advanced({ hideOutputLimit: true });
    expect(fixed).not.toContain('最大生成 Token');
    expect(fixed).toContain('推理强度');
    vi.unstubAllGlobals();
});
