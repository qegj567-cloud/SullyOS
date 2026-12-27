// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import GroupMiniGames from '../../components/chat/GroupMiniGames';
import type { APIConfig, CharacterProfile } from '../../types';
import { handleLocalBack } from '../localBackHandlers';

const { ask, guessDrawing, track, vision } = vi.hoisted(() => ({
    ask: vi.fn(), guessDrawing: vi.fn(), track: vi.fn(), vision: { enabled: false },
}));
vi.mock('./gameModel', () => ({ createGroupGameModel: () => ({ ask, guessDrawing, get canGuessDrawing() { return vision.enabled; } }) }));
vi.mock('./gameAnalytics', () => ({ trackGroupGame: track }));

let host: HTMLDivElement;
let root: Root;
const onClose = vi.fn();
const onPublish = vi.fn<({ text, html }: { text: string; html?: string }, id: string) => Promise<void>>();
const table = () => document.querySelector<HTMLDialogElement>('dialog.gg-table')!;
const button = (label: string) => [...document.querySelectorAll('button')].find(b =>
    b.textContent?.includes(label) || b.getAttribute('aria-label') === label)!;
const click = (label: string) => act(async () => button(label).click());
async function enter(text: string) {
    const input = table().querySelector<HTMLInputElement>('input[type=text]')!;
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
}

beforeEach(async () => {
    vi.resetAllMocks();
    vision.enabled = false;
    vi.spyOn(Math, 'random').mockReturnValue(0);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(React.createElement(GroupMiniGames, {
        group: { id: 'g', name: '周末小组', members: ['a', 'b'], createdAt: 1 },
        characters: [{ id: 'a', name: '青' }, { id: 'b', name: '北' }] as CharacterProfile[],
        user: { name: '小何', bio: '', avatar: '' }, apiConfig: {} as APIConfig, onClose, onPublish,
    })));
});
afterEach(async () => {
    await act(async () => root.unmount());
    host.remove(); vi.restoreAllMocks();
});

describe('群聊小游戏面板', () => {
    it('keeps choices private until the human locks a selection, and publishes once on demand', async () => {
        ask.mockResolvedValue(JSON.stringify({ choice: '面包店', reason: '秘密选项的理由' }));
        await click('默契避雷');
        expect(ask).not.toHaveBeenCalled();
        await act(async () => table().querySelectorAll<HTMLInputElement>('input[type=checkbox]')[1].click());
        await click('开始本局');
        expect(ask.mock.calls.map(([id]) => id)).toEqual(['a']);
        expect(table().textContent).not.toContain('秘密选项的理由');
        expect(button('锁定选择').disabled).toBe(true);
        await act(async () => table().querySelector<HTMLInputElement>('input[type=radio]')!.click());
        await click('锁定选择');
        expect(table().textContent).toContain('秘密选项的理由');
        expect(onPublish).not.toHaveBeenCalled();
        onPublish.mockRejectedValueOnce(new Error('full')).mockResolvedValueOnce();
        await click('发送战报至群聊');
        expect(table().textContent).toContain('战报未能写入群聊');
        await click('重试');
        expect(button('战报已发送至群聊').disabled).toBe(true);
        expect(onPublish.mock.calls[0]).toEqual(onPublish.mock.calls[1]);
    });

    it('rotates the question setter and reveals their original answer only after judgement', async () => {
        ask.mockImplementation(async (_id: string, prompt: string) => {
            if (prompt.includes('匿名猜测')) return '{"winner":2,"reason":"你记得我爱吃辣"}';
            if (prompt.includes('稍后会猜')) return '{"answer":"我的秘密晚餐"}';
            return '{"guess":"牛肉饭"}';
        });
        await click('谁最懂 TA');
        await act(async () => {
            const select = table().querySelector('select')!;
            select.value = 'b';
            select.dispatchEvent(new Event('change', { bubbles: true }));
        });
        expect(ask).not.toHaveBeenCalled();
        await click('开始本局');
        expect(table().textContent).toContain('出题人 · 北');
        expect(table().textContent).not.toContain('我的秘密晚餐');
        await enter('麻辣香锅');
        await click('提交猜测');
        expect(table().textContent).toContain('我的秘密晚餐');
        expect(table().textContent).toContain('小何 最懂 TA');
        await click('再来一局');
        expect(table().textContent).toContain('出题人 · 青');
        expect(table().textContent).not.toContain('我的秘密晚餐');
    });

    it('preserves the original sketch and supplement, and requires confirmation for an early reveal', async () => {
        ask.mockResolvedValue('{"strokes":[[[10,10],[30,30]]]}');
        await click('你画我猜');
        await click('开始本局');
        expect(table().innerHTML).not.toContain('雨伞');
        const original = table().querySelector('img')!.src;
        await enter('苹果'); await click('提交猜测');
        await enter('梨'); await click('提交猜测'); await click('请画手补一笔');
        expect(table().querySelector('img')!.src).not.toBe(original);
        await click('结束猜测并揭晓'); await click('继续猜');
        expect(table().innerHTML).not.toContain('雨伞');
        await click('结束猜测并揭晓'); await click('揭晓谜底');
        expect(table().textContent).toContain('雨伞');
        expect(table().querySelector('.gg-ledger')!.textContent).not.toContain('北');
        await click('发送战报至群聊');
        expect(onPublish.mock.calls[0][0].html?.match(/<svg /g)).toHaveLength(2);
        expect(onPublish.mock.calls[0][0].text).toContain('苹果');
        expect(guessDrawing).not.toHaveBeenCalled();
    });

    it('keeps a pending request when the player cancels back, then aborts and ignores its late reply on confirmed exit', async () => {
        let finish!: (s: string) => void;
        ask.mockImplementation(() => new Promise<string>(resolve => { finish = resolve; }));
        await click('你画我猜');
        await click('开始本局');
        const signal = ask.mock.calls[0][2] as AbortSignal;
        await act(async () => { expect(handleLocalBack()).toBe(true); });
        await click('继续游戏');
        expect(signal.aborted).toBe(false);
        await act(async () => { handleLocalBack(); });
        await click('退出本局');
        expect(signal.aborted).toBe(true);
        await act(async () => finish('{"strokes":[[[10,10],[30,30]]]}'));
        expect(table().querySelector('img')).toBeNull();
        expect(table().textContent).toContain('群聊小游戏');
        expect(onPublish).not.toHaveBeenCalled();
        await act(async () => { handleLocalBack(); });
        expect(onClose).toHaveBeenCalledOnce();
    });

    it('开局等待时能停，回到选人页；有人失败时写明原因，重试不再问已经作答的人', async () => {
        let hold = true;
        ask.mockImplementation((id: string) => hold ? new Promise(() => {})
            : id === 'b' && ask.mock.calls.filter(([who]) => who === 'b').length < 3 ? Promise.reject(new TypeError('Failed to fetch'))
                : Promise.resolve(JSON.stringify({ choice: '面包店', reason: '理由' })));
        await click('默契避雷'); await click('开始本局');
        await click('停止');
        expect((ask.mock.calls[0][2] as AbortSignal).aborted).toBe(true);
        expect(button('开始本局').disabled).toBe(false);
        hold = false;
        await click('开始本局');
        const alert = table().querySelector('[role=alert]')!.textContent!;
        expect(alert).toContain('API 请求失败');
        expect(alert).not.toContain('Failed to fetch');
        ask.mockClear();
        ask.mockResolvedValue(JSON.stringify({ choice: '面包店', reason: '理由' }));
        await click('重试');
        expect(ask.mock.calls.map(([id]) => id)).toEqual(['b']);
        expect(button('锁定选择')).toBeDefined();
    });

    it('identifies failed visual guesses without inventing a score or blocking a human win', async () => {
        vision.enabled = true;
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        ask.mockResolvedValueOnce('{}').mockResolvedValueOnce('{"strokes":[[[10,10],[30,30]]]}');
        await click('你画我猜'); await click('开始本局');
        expect(table().textContent).toContain('未能生成可显示的草图');
        await click('重试'); await enter('雨伞'); await click('提交猜测');
        expect(table().textContent).toContain('小何 猜中了');
        expect(table().textContent).toContain('已跳过北的猜测');
        const entry = [...table().querySelectorAll('.gg-ledger li')].find(el => el.textContent?.includes('北'));
        expect(entry?.textContent).toContain('本次识图跳过');
        expect(entry?.textContent).not.toContain('0 分');
        expect(track.mock.calls.filter(([, action]) => action === 'visionSkipped')).toEqual([['draw', 'visionSkipped']]);
    });
});
