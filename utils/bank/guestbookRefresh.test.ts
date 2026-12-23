// @vitest-environment jsdom
// 刷新留言簿：离开店铺后结果照常落库；甜点币不够时留言簿和私聊都不写。
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ toast: vi.fn(), request: vi.fn(), lounge: null as any, characters: [{ id: 'c', name: '小明' }] }));
vi.mock('../../context/OSContext', () => ({ useOS: () => ({
    closeApp: vi.fn(), characters: mocks.characters, addToast: mocks.toast,
    apiConfig: { baseUrl: 'https://test.invalid', apiKey: 'k', model: 'm' }, userProfile: { name: '店长' },
}) }));
vi.mock('../../components/bank/CafeLoungeView', () => ({ default: (props: any) => { mocks.lounge = props; return null; } }));
vi.mock('../../components/bank/BankPatisserieStudio', () => ({ default: () => null }));
vi.mock('../../components/bank/BankGameMenu', () => ({ default: () => null, hirePrice: () => 0 }));
vi.mock('../memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn() }));
vi.mock('../chatContextRange', () => ({ loadCharacterContextMessages: async () => [] }));
vi.mock('../context', () => ({ ContextBuilder: { buildCharacterRequest: async () => [] } }));
vi.mock('../safeApi', async original => ({ ...await original<typeof import('../safeApi')>(), safeFetchJson: mocks.request }));
import BankApp from '../../apps/BankApp';
import { DB } from '../db';
import { dismissGeneration } from '../generationRuns';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
const reply = { choices: [{ message: { content: '[{"authorName":"小明","content":"来串门了","isChar":true},{"authorName":"麻雀","content":"啾","isChar":false}]' }, finish_reason: 'stop' }] };
const setCoins = async (actionPoints: number) => {
    const state = (await DB.getBankState())!;
    await DB.saveBankState({ ...state, shop: { ...state.shop, actionPoints, guestbook: [] } });
};
const privateNotes = async () => (await DB.getMessagesByCharId('c')).filter(message => message.content.includes('来串门了'));
/** 点刷新，返回「让模型回复并等处理完」的函数。 */
const refresh = async () => {
    let finish!: (value: unknown) => void;
    mocks.request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    let done!: Promise<void>;
    await act(async () => { done = mocks.lounge.onRefreshGuestbook(); });
    await vi.waitFor(() => expect(mocks.request).toHaveBeenCalled());
    return () => act(async () => { finish(reply); await done; });
};

beforeEach(async () => {
    vi.clearAllMocks();
    dismissGeneration('bank:guestbook');
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await act(async () => root.render(React.createElement(BankApp)));
    await vi.waitFor(async () => expect((await DB.getBankState())?.shop.patisserieStudio).toBeTruthy());
    await setCoins(100);
    // 让界面拿到新的甜点币数
    await act(async () => root.unmount());
    root = createRoot(host);
    mocks.lounge = null;
    await act(async () => root.render(React.createElement(BankApp)));
    await vi.waitFor(() => expect(mocks.lounge?.shop.actionPoints).toBeGreaterThanOrEqual(100));
    for (const message of await privateNotes()) await DB.deleteMessage(message.id);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it('等待期间离开店铺：留言、扣币和私聊记录照常落库', async () => {
    const before = (await DB.getBankState())!.shop.actionPoints;
    const finish = await refresh();
    await act(async () => root.unmount());
    root = createRoot(host);
    await finish();
    const shop = (await DB.getBankState())!.shop;
    expect(shop.guestbook?.map(entry => entry.content)).toEqual(['来串门了', '啾']);
    expect(shop.actionPoints).toBe(before - 40);
    const notes = await privateNotes();
    expect(notes).toHaveLength(1);
    expect(shop.guestbook?.[0].systemMessageId).toBe(notes[0].id);
});

it('等待期间甜点币花掉了：留言簿和私聊都不写，并说明原因', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const finish = await refresh();
    await setCoins(10);
    await finish();
    expect((await DB.getBankState())!.shop).toMatchObject({ actionPoints: 10, guestbook: [] });
    expect(await privateNotes()).toHaveLength(0);
    expect(mocks.lounge.guestbookGeneration.failure.title).toBe('甜点币不足，本次留言未保存');
    expect(mocks.toast).not.toHaveBeenCalled();
    log.mockRestore();
});

it('上一次还没回来时不重复请求', async () => {
    const finish = await refresh();
    await act(async () => { await mocks.lounge.onRefreshGuestbook(); });
    expect(mocks.request).toHaveBeenCalledOnce();
    await finish();
});

it('停止：请求中断，不扣币不留言；离开再回来仍显示在生成，完成后界面更新', async () => {
    let finish = await refresh();
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    await act(async () => mocks.lounge.guestbookGeneration.stop());
    now.mockRestore();
    expect(mocks.request.mock.calls[0][1].signal.aborted).toBe(true);
    await finish();
    expect((await DB.getBankState())!.shop.guestbook).toEqual([]);

    mocks.request.mockClear();
    finish = await refresh();
    await act(async () => root.unmount());
    root = createRoot(host);
    mocks.lounge = null;
    await act(async () => root.render(React.createElement(BankApp)));
    await vi.waitFor(() => expect(mocks.lounge?.guestbookGeneration.running).toBe(true));
    await finish();
    await vi.waitFor(() => expect(mocks.lounge.shop.guestbook).toHaveLength(2));
});
