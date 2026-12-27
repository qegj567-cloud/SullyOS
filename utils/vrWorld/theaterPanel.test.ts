// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DB } from '../db';
import * as theater from './theater';
import { dismissGeneration, stopGeneration } from '../generationRuns';
import type { VRScript } from '../../types';
import TheaterPanel from '../../apps/theater/TheaterPanel';

const os = vi.hoisted(() => ({ characters: [{ id: 'a', name: '甲' }, { id: 'b', name: '乙' }, { id: 'c', name: '丙' }], userProfile: { name: '小明' }, groups: [], apiConfig: { baseUrl: 'https://model.invalid', model: 'test' } }));
vi.mock('../../context/OSContext', () => ({ useOS: () => os }));
vi.mock('../../components/Like520Event', () => ({ CreatorIframe: () => null }));
vi.mock('./theater', async original => ({
    ...await original<typeof theater>(),
    resolveTheaterApi: async () => ({ baseUrl: 'x', apiKey: '', model: 'test' }),
    polishScript: vi.fn(), collectActorNotes: vi.fn(), runDirector: vi.fn(),
}));

const script: VRScript = { id: 'script', title: '雨夜', logline: '', roles: [{ name: '店主', persona: '' }, { name: '客人', persona: '' }], body: '原正文', authorId: 'user', authorName: '小明', source: 'user', createdAt: 1 };
let root: Root, host: HTMLElement;
const addToast = vi.fn();
const settle = () => act(async () => { for (let i = 0; i < 8; i++) await new Promise(r => setTimeout(r)); });
const pick = async (index: number, id: string) => {
    const select = host.querySelectorAll('select')[index];
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, id);
        select.dispatchEvent(new Event('change', { bubbles: true }));
    });
};
const click = async (text: string, last = false) => {
    const found = [...document.querySelectorAll('button')].filter(b => b.textContent?.includes(text));
    const button = last ? found.at(-1) : found[0];
    expect(button, text).toBeTruthy();
    await act(async () => button!.click());
    await settle();
};
const cards = async (id: string) => (await DB.getMessagesByCharId(id, true)).map(m => m.content);

beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    addToast.mockReset();
    await DB.saveVRScript(script);
    for (const char of os.characters) await DB.saveCharacter(char as any);
    for (const kind of ['notes', 'director', 'polish']) dismissGeneration(`theater:${kind}:${script.id}`);
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    await act(async () => root.render(React.createElement(TheaterPanel, { addToast })));
    await settle();
    await click('《雨夜》');
    await click('编排这出戏');
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('润色结果写进剧本库；润色失败时原剧本不变', async () => {
    vi.mocked(theater.polishScript).mockRejectedValueOnce(Error('断网'));
    await click('润色剧本');
    await click('润色', true);
    await click('润色', true);
    expect((await DB.getVRScripts())[0].body).toBe('原正文');
    vi.mocked(theater.polishScript).mockResolvedValueOnce({ title: '', logline: '', roles: [], body: '新正文' });
    await click('润色', true);
    await click('润色', true);
    expect((await DB.getVRScripts())[0]).toEqual({ ...script, body: '新正文' });
});

it('没收到的意见不写聊天记录，补读只请缺的那位；导演失败不留下演出和落幕卡，意见都在', async () => {
    await pick(0, 'a'); await pick(1, 'b');
    const note = (id: string, text: string) => ({ actorId: id, actorName: id === 'a' ? '甲' : '乙', roleName: id === 'a' ? '店主' : '客人', note: text, cooperative: true });
    vi.mocked(theater.collectActorNotes).mockImplementationOnce(async (_s, _c, _m, _x, _a, options) => {
        await options!.onNote!(note('a', '有意思'));
        throw new Error('模型没有按格式给出演员意见。请重试。');
    });
    await click('开始编排');
    expect((await cards('a')).join()).toContain('有意思');
    expect(await cards('b')).toEqual([]);
    expect(host.querySelector('[role=alert]')?.textContent).toContain('模型没有按格式给出演员意见');

    // 离开再回来，已收到的和失败原因都在
    await click('剧本投稿');
    await click('《雨夜》');
    await click('编排这出戏');
    expect(host.textContent).toContain('有意思');
    vi.mocked(theater.collectActorNotes).mockImplementationOnce(async (_s, _c, _m, _x, _a, options) => {
        expect(options!.received!.map(n => n.actorId)).toEqual(['a']);
        await options!.onNote!(note('b', '我来演'));
    });
    await click('补读');
    expect(await cards('a')).toHaveLength(1);
    expect((await cards('b')).join()).toContain('我来演');

    vi.mocked(theater.runDirector).mockRejectedValueOnce(Error('没有按格式交出终本。请重试。'));
    await click('召唤导演');
    expect(host.textContent).toContain('导演罢工了');
    expect(host.textContent).toContain('我来演');
    expect(await DB.getVRStagedPlays()).toEqual([]);
    expect(await cards('b')).toHaveLength(1);

    vi.mocked(theater.runDirector).mockResolvedValueOnce({ stage: [{ kind: 'line', actorName: '甲', text: '打烊了' }], reviews: [], rating: 'A' });
    await click('重试');
    expect((await DB.getVRStagedPlays())[0].notes.map(n => n.actorId)).toEqual(['a', 'b']);
    expect((await cards('b')).join()).toContain('落幕');
    expect(host.textContent).toContain('打烊了');
});

it('收到意见后仍能重新选角：没换的演员意见保留，只请新演员；润色后旧意见作废', async () => {
    await pick(0, 'a'); await pick(1, 'b');
    const receive = (expected: string[], ...ids: [string, string][]) => vi.mocked(theater.collectActorNotes).mockImplementationOnce(async (_s, cast, _m, _x, _a, options) => {
        expect(theater.arrangeNotes(cast, options!.received!).filter(n => !n.failed).map(n => n.actorId)).toEqual(expected);
        for (const [actorId, roleName] of ids) await options!.onNote!({ actorId, actorName: actorId, roleName, note: `意见${actorId}`, cooperative: true });
    });
    receive([], ['a', '店主'], ['b', '客人']);
    await click('开始编排');
    await click('重新选角');
    expect(host.textContent).toContain('本次大约要生成 1 段（1 导演；NPC 不计）');
    await pick(1, 'c');
    expect(host.textContent).toContain('本次大约要生成 2 段（1 角色 + 1 导演；NPC 不计）');
    await click('固定两次');
    expect(host.textContent).toContain('本次大约要生成 2 段（演员 1 段 + 导演 1 段）');
    await click('逐角色');
    receive(['a'], ['c', '客人']);
    await click('开始编排');
    expect(host.textContent).toContain('意见a');
    expect(host.textContent).toContain('意见c');
    expect(host.textContent).not.toContain('意见b');

    await click('重新选角');
    vi.mocked(theater.polishScript).mockResolvedValueOnce({ title: '', logline: '', roles: [], body: '新正文' });
    await click('润色剧本');
    await click('润色', true);
    await click('润色', true);
    receive([], ['a', '店主'], ['c', '客人']);
    await click('开始编排');
    expect(host.textContent).toContain('意见c');
    // 收尾：清掉这出戏的草稿
    vi.mocked(theater.runDirector).mockResolvedValueOnce({ stage: [{ kind: 'line', actorName: 'a', text: '谢幕' }], reviews: [], rating: 'A' });
    await click('召唤导演');
});

it('停止润色后剧本不变，迟到的结果也不写入', async () => {
    let finish!: (value: any) => void;
    vi.mocked(theater.polishScript).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await click('润色剧本');
    await click('润色', true);
    await click('润色', true);
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 1000);
    expect(stopGeneration(`theater:polish:${script.id}`)).toBe(true);
    clock.mockRestore();
    await act(async () => finish({ title: '', logline: '', roles: [], body: '迟到的正文' }));
    await settle();
    expect((await DB.getVRScripts())[0].body).toBe('原正文');
});

it('润色时回到戏单，完成后点开是新稿，编排也用新稿', async () => {
    let finish!: (value: any) => void;
    vi.mocked(theater.polishScript).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await click('润色剧本');
    await click('润色', true);
    await click('润色', true);
    await click('先去别处');
    await click('剧本投稿');
    await act(async () => finish({ title: '', logline: '', roles: [], body: '新正文' }));
    await settle();
    await click('《雨夜》');
    expect(host.querySelector('pre')?.textContent).toBe('新正文');
    await click('编排这出戏');
    await pick(0, 'a'); await pick(1, 'b');
    vi.mocked(theater.collectActorNotes).mockReset().mockResolvedValueOnce(undefined as any);
    await click('开始编排');
    expect(vi.mocked(theater.collectActorNotes).mock.calls[0][0].body).toBe('新正文');
    await click('重新选角');
});

it('导演整合时回到戏单：收进历史舞台剧并提示一句，不跳到回放', async () => {
    const note = (actorId: string, roleName: string) => ({ actorId, actorName: actorId, roleName, note: `意见${actorId}`, cooperative: true });
    vi.mocked(theater.collectActorNotes).mockReset().mockImplementationOnce(async (_s, _c, _m, _x, _a, options) => {
        await options!.onNote!(note('a', '店主')); await options!.onNote!(note('b', '客人'));
    });
    await pick(0, 'a'); await pick(1, 'b');
    await click('开始编排');
    let finish!: (value: any) => void;
    vi.mocked(theater.runDirector).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const plays = (await DB.getVRStagedPlays()).length;
    await click('召唤导演');
    await click('剧本投稿');
    await act(async () => finish({ stage: [{ kind: 'line', actorName: 'a', text: '谢幕' }], reviews: [], rating: 'A' }));
    await settle();
    expect(host.textContent).not.toContain('谢幕');
    expect(addToast.mock.calls.filter(call => call[0].includes('已收进历史舞台剧'))).toHaveLength(1);
    await click('历史舞台剧');
    expect(host.textContent).toContain(`${plays + 1} 场演出`);
});
