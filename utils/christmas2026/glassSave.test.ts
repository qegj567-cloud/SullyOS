// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { ChristmasDateSession } from '../../components/events/christmas/ChristmasDateSession';
import type { CharacterProfile } from '../../types';
import type { DateBook } from './dateBook';

it('约会合画等待存档确认，失败后可以用原来的文字、笔迹和回画重试', async () => {
    const glass = { userPrayerText: '窗上的星星', userStrokes: [[{ x: .2, y: .4 }]] };
    const char: CharacterProfile = {
        id: 'snow', name: '松', avatar: '', description: '', systemPrompt: '', memories: [],
        specialMomentRecords: { christmas_2026: { content: '', timestamp: 1, customData: { dateBook: { routes: {}, glass } } } },
    };
    let confirm!: () => void;
    const onSave = vi.fn<(book: DateBook) => Promise<void>>()
        .mockRejectedValueOnce(new Error('write interrupted'))
        .mockImplementationOnce(() => new Promise<void>(resolve => { confirm = resolve; }));
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const root = createRoot(document.createElement('div'));
    const find = (selector: string) => document.querySelector<HTMLElement>(selector);
    async function click(selector: string) {
        const element = find(selector);
        expect(element).not.toBeNull();
        await act(async () => element!.click());
    }
    try {
        await act(async () => root.render(createElement(ChristmasDateSession, {
            char, user: { name: '雪', bio: '', avatar: '' }, apiConfig: { baseUrl: '', apiKey: '', model: '' },
            onClose() {}, onReturn() {}, onSave,
        })));
        await click('[data-date="glass"]');
        await click('[data-glass="edit"]');
        await click('[data-christmas-action="submit-prayer"]');
        for (let i = 0; i < 10 && find('.xmas-vigil__dialogue-box'); i++) await click('.xmas-vigil__dialogue-box');
        const retry = [...document.querySelectorAll('button')].find(button => button.textContent?.includes('未能留存'));
        expect(retry).toBeDefined();
        expect(find('[data-testid="christmas-saved-seal"]')).toBeNull();
        await act(async () => retry!.click());
        expect(find('[data-testid="christmas-saved-seal"]')).toBeNull();
        expect(onSave).toHaveBeenCalledTimes(2);
        expect(onSave.mock.calls[1]).toEqual(onSave.mock.calls[0]);
        expect(onSave.mock.calls[1][0].glass).toMatchObject({ ...glass, reply: { words: expect.any(Array) } });
        await act(async () => confirm());
        expect(find('[data-testid="christmas-saved-seal"]')?.textContent).toContain('已留存');
    } finally {
        act(() => root.unmount());
        canvas.mockRestore();
        vi.unstubAllGlobals();
    }
});
