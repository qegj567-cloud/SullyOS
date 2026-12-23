import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';

// 手账生成要分清两件事：请求失败（界面说「失败」）和模型选择不写（界面说「没什么想写的」）。
// 旧实现把请求失败也吞成「没写」，401/403 还会再重试一次、白花一次请求。

vi.mock('./db', () => ({ DB: { getMessagesByCharId: vi.fn(async () => []) } }));
vi.mock('./chatContextRange', () => ({ loadCharacterContextMessages: vi.fn(async () => []) }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn(async () => {}) }));
vi.mock('./context', () => ({
    ContextBuilder: { buildCharacterRequest: vi.fn(async (_input: unknown, msgs: unknown[]) => msgs) },
}));

import {
    composePageV2, HandbookRequestError, keepUnreplacedPages, regenerateCharSlots, relayoutPages, replaceRegeneratedPage,
} from './handbookOrchestrator';
import type { HandbookLayout, HandbookPage } from '../types';
import { LAYOUT_TEMPLATES } from './handbookLayouts';

const templateId = Object.keys(LAYOUT_TEMPLATES)[0];
const charSlot = LAYOUT_TEMPLATES[templateId].pages.flat()
    .find(s => s.eligibleAuthors.includes('char') && s.slotRole !== 'sticky-reaction')!;

const chars = [
    { id: 'a', name: '小甲' },
    { id: 'b', name: '小乙' },
] as any[];

const okReply = (content: string) => new Response(
    JSON.stringify({ choices: [{ message: { content } }] }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
);
const httpError = (status: number) => new Response('denied', { status });

const compose = (selectedCharIds: string[]) => composePageV2({
    date: '2026-12-18',
    selectedCharIds,
    characters: chars,
    userProfile: { name: '小明' } as any,
    apiConfig: { baseUrl: 'https://example.test/v1', apiKey: 'k', model: 'm' },
    forcedTemplateId: templateId,
});

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('手账生成：请求失败与模型不写', () => {
    it('401 直接报失败，不重试', async () => {
        fetchMock.mockResolvedValue(httpError(401));
        await expect(compose(['a'])).rejects.toBeInstanceOf(HandbookRequestError);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('凭据错误不再轮到下一个角色', async () => {
        fetchMock.mockResolvedValue(httpError(403));
        await expect(compose(['a', 'b'])).rejects.toMatchObject({ status: 403 });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('其他请求错误也只发一次，由用户决定重试', async () => {
        fetchMock.mockResolvedValue(httpError(504));
        await expect(compose(['a'])).rejects.toMatchObject({ status: 504 });
        fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
        await expect(compose(['a'])).rejects.toBeInstanceOf(HandbookRequestError);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('回了内容但不能用时，仍会再要一次', async () => {
        const valid = JSON.stringify([{ slotId: charSlot.id, text: '今天下雨了' }]);
        fetchMock.mockImplementationOnce(async () => okReply('好的，我来写。')).mockImplementationOnce(async () => okReply(valid));
        expect((await compose(['a'])).pages).toHaveLength(1);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('模型回了空数组是「不写」，不算失败', async () => {
        fetchMock.mockImplementation(async () => okReply('[]'));
        const result = await compose(['a']);
        expect(result.pages).toHaveLength(0);
        expect(result.failedNames).toEqual([]);
    });

    it('有人写成、有人请求失败：保留写成的，并列出失败的人', async () => {
        const valid = JSON.stringify([{ slotId: charSlot.id, text: '今天下雨了', payload: undefined }]);
        fetchMock
            .mockResolvedValueOnce(httpError(504))
            .mockImplementation(async () => okReply(valid));
        const result = await compose(['a', 'b']);
        expect(result.failedNames).toEqual(['小甲']);
        expect(result.failedAuthors).toEqual(['a']);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(result.pages.length).toBeGreaterThan(0);
    });
});

describe('手账生成：回复解析不出来', () => {
    it('算失败，不说成「没什么想写的」', async () => {
        fetchMock.mockImplementation(async () => okReply('抱歉，我不能写这个。'));
        await expect(compose(['a'])).rejects.toBeInstanceOf(HandbookRequestError);
    });
});

describe('手账生成：停止与补写', () => {
    const valid = JSON.stringify([{ slotId: charSlot.id, text: '今天下雨了' }]);
    const composeWith = (selectedCharIds: string[], signal: AbortSignal) => composePageV2({
        date: '2026-12-18', selectedCharIds, characters: chars, userProfile: { name: '小明' } as any,
        apiConfig: { baseUrl: 'https://example.test/v1', apiKey: 'k', model: 'm' }, forcedTemplateId: templateId, signal,
    });

    it('写到第二位时停止：第一位的留下，不再请求后面的人', async () => {
        const stop = new AbortController();
        fetchMock.mockImplementationOnce(async () => okReply(valid)).mockImplementationOnce(async () => { stop.abort(); throw stop.signal.reason; });
        const result = await composeWith(['a', 'b'], stop.signal);
        expect(result.pages.map(p => p.charId)).toEqual(['a']);
        expect(result.failedAuthors).toEqual([]);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('一个都没写完就停止：抛出，不当成没什么想写的', async () => {
        const stop = new AbortController();
        fetchMock.mockImplementationOnce(async () => { stop.abort(); throw stop.signal.reason; });
        await expect(composeWith(['a', 'b'], stop.signal)).rejects.toMatchObject({ name: 'AbortError' });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('补写没写成的人：放到已有的纸上，别人的内容不动', () => {
        const written = { id: 'b-page', type: 'character_life', charId: 'b', content: '写好的', generatedBy: 'llm', generatedAt: 1 } as HandbookPage;
        const sheet = { pageNumber: 1, templateId, generatedAt: 1, placements: [{ pageId: 'b-page', xPct: 5, yPct: 5, widthPct: 40, rotate: 0, zIndex: 1, role: 'main' }] } as HandbookLayout;
        const newPage = { ...written, id: 'a-page', charId: 'a', content: '补写的' };
        const next = replaceRegeneratedPage({ pages: [written], layouts: [sheet] }, null, { newPage, placements: [{ ...sheet.placements[0], pageId: 'a-page' }] })!;
        expect(next.pages.map(p => p.id)).toEqual(['b-page', 'a-page']);
        expect(next.layouts[0].placements.map(p => p.pageId)).toEqual(['b-page', 'a-page']);
    });
});

describe('手账重新生成：旧内容与排版', () => {
    const context = { date: '2026-12-18', characters: chars, userProfile: { name: '小明' } as any };
    const page = (id: string, over: Partial<HandbookPage> = {}): HandbookPage => ({
        id, type: 'character_life', charId: id, content: `${id} 的旧内容`, generatedBy: 'llm', generatedAt: 1, ...over,
    });
    const placement = (pageId: string) => ({ pageId, xPct: 5, yPct: 5, widthPct: 40, rotate: 0, zIndex: 1, role: 'main' }) as any;
    const sheet = (...pageIds: string[]): HandbookLayout => ({ pageNumber: 1, templateId, generatedAt: 1, placements: pageIds.map(placement) });
    const shown = (layouts: HandbookLayout[]) => layouts.flatMap(l => l.placements.map(p => p.pageId));

    it('没写成的人留着旧页，写成的人换新页，没选的人的旧页照确认替换掉', () => {
        const old = [page('a'), page('b'), page('c'), page('edited', { charId: 'b', generatedBy: 'user' })];
        const fresh = page('b-new', { charId: 'b' });
        const kept = keepUnreplacedPages(old, { pages: [fresh], participatingCharIds: ['a', 'b'] });
        expect(kept.map(p => p.id)).toEqual(['a', 'edited']);
        // 新纸在前；旧页沿用原来的位置，没有位置的改写页另起一张，都看得见
        const layouts = relayoutPages([sheet('b-new'), sheet('a', 'b', 'c')], [...kept, fresh], context);
        expect(shown(layouts)).toEqual(['b-new', 'a', 'edited']);
        expect(layouts.map(l => l.pageNumber)).toEqual([1, 2, 3]);
        // 之后再编辑、加页都会重排一次，不能又把它们排没
        expect(shown(relayoutPages(layouts, [...kept, fresh], context))).toEqual(['b-new', 'a', 'edited']);
    });

    it('单页重写：期间新增的手写页、别的角色先写好的页都还在', () => {
        const started = page('a');
        const latest = {
            pages: [started, page('b-new', { charId: 'b' }), page('note', { type: 'user_note', charId: undefined, generatedBy: 'user', content: '手写的一句话' })],
            layouts: [sheet('a', 'b-new')],
        };
        const fresh = page('a-new', { charId: 'a' });
        const next = replaceRegeneratedPage(latest, started, { newPage: fresh, placements: [placement('a-new')] })!;
        expect(next.pages.map(p => p.id)).toEqual(['b-new', 'note', 'a-new']);
        expect(shown(relayoutPages(next.layouts, next.pages, context))).toEqual(['b-new', 'a-new', 'note']);
    });

    it('单页重写：期间撕掉或改写了这一页，不写入新内容', () => {
        const started = page('a');
        const result = { newPage: page('a-new', { charId: 'a' }), placements: [placement('a-new')] };
        expect(replaceRegeneratedPage({ pages: [], layouts: [] }, started, result)).toBeNull();
        expect(replaceRegeneratedPage({ pages: [{ ...started, content: '改写过', generatedBy: 'user' }], layouts: [sheet('a')] }, started, result)).toBeNull();
    });

    it('单页重写按该页所在的那张纸填槽，不受别的纸上同名槽位影响', async () => {
        const fragment = { id: 'f', text: '占着同名的槽', slotId: charSlot.id, slotRole: charSlot.slotRole } as any;
        fetchMock.mockImplementation(async () => okReply(JSON.stringify([{ slotId: charSlot.id, text: '今天下雨了' }])));
        const result = await regenerateCharSlots({
            ...context, charId: 'a',
            pages: [page('a'), page('b', { fragments: [fragment] })],
            layouts: [sheet('b'), { ...sheet('a'), pageNumber: 2 }],
            apiConfig: { baseUrl: 'https://example.test/v1', apiKey: 'k', model: 'm' },
        });
        expect(result.newPage?.content).toBe('今天下雨了');
        expect(result.placements).toHaveLength(1);
    });

    const regenerate = (over = {}) => regenerateCharSlots({
        ...context, charId: 'a', pages: [page('a')], layouts: [sheet('a')],
        apiConfig: { baseUrl: 'https://example.test/v1', apiKey: 'k', model: 'm' }, ...over,
    });

    it('补写时模型仍没写出内容：抛出原因，不当成已完成', async () => {
        fetchMock.mockImplementation(async () => okReply('[]'));
        await expect(regenerate()).rejects.toThrow('没有写出内容。请重试，或更换模型。');
    });

    it('回复格式不对：说明带下一步，不亮「查看报错」', async () => {
        fetchMock.mockImplementation(async () => okReply('抱歉，我不能写这个。'));
        await expect(regenerate()).rejects.toThrow('模型回复的格式不正确。请重试，或更换模型。');
        expect(console.error).not.toHaveBeenCalled();
    });

    it('槽位已被别人占满：不说成模型的问题', async () => {
        const slots = LAYOUT_TEMPLATES[templateId].pages.flat();
        const fragments = slots.map(slot => ({ id: slot.id, text: '写满', slotId: slot.id, slotRole: slot.slotRole })) as any;
        await expect(regenerate({ pages: [page('b', { fragments })], layouts: [sheet('b')] })).rejects.toThrow('已经写满');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each([
        ['没有标点', '河边的白鸟一直站着不肯飞走我就在旁边坐了很久很久很久很久很久'],
        ['标点在最前面', '嗯。河边的白鸟一直站着不肯飞走我就在旁边坐了很久很久很久很久'],
    ])('超出字数、%s的短便签截断后仍有正文', async (_name, text) => {
        const note = LAYOUT_TEMPLATES[templateId].pages.flat().find(s => s.eligibleAuthors.includes('char') && s.charBudget[1] < 29)!;
        fetchMock.mockImplementation(async () => okReply(JSON.stringify([{ slotId: note.id, text }])));
        const { newPage } = await regenerate();
        expect(newPage.content).toBe(`${text.slice(0, note.charBudget[1])}…`);
    });
});
