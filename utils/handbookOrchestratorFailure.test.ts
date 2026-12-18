import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';

// 手账生成要分清两件事：请求失败（界面说「失败」）和模型选择不写（界面说「没什么想写的」）。
// 旧实现把请求失败也吞成「没写」，401/403 还会再重试一次、白花一次请求。

vi.mock('./db', () => ({ DB: { getMessagesByCharId: vi.fn(async () => []) } }));
vi.mock('./chatContextRange', () => ({ loadCharacterContextMessages: vi.fn(async () => []) }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn(async () => {}) }));
vi.mock('./context', () => ({
    ContextBuilder: { buildCharacterRequest: vi.fn(async (_input: unknown, msgs: unknown[]) => msgs) },
}));

import { composePageV2, HandbookRequestError } from './handbookOrchestrator';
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

    it('其他错误重试一次，仍失败就报失败', async () => {
        fetchMock.mockResolvedValue(httpError(500));
        await expect(compose(['a'])).rejects.toMatchObject({ status: 500 });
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
            .mockResolvedValueOnce(httpError(502))
            .mockResolvedValueOnce(httpError(502))
            .mockImplementation(async () => okReply(valid));
        const result = await compose(['a', 'b']);
        expect(result.failedNames).toEqual(['小甲']);
        expect(result.pages.length).toBeGreaterThan(0);
    });
});
