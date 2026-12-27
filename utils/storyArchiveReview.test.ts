import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import type { Message, StoryTheaterEntry } from '../types';
import { DB } from './db';
import { MemoryNodeDB, MemoryVectorDB } from './memoryPalace/db';
import { getEmbeddings } from './memoryPalace/embedding';
import { createStoryTheaterDraft, storyTheaterThreadId } from './storyTheater';
import { archiveStoryManually, runStoryAutoArchive, saveStoryTheaterPreservingArchives } from './storyTheaterArchive';
import { confirmStoryArchiveReview, discardStoryArchiveReview, prepareStoryArchiveReview, saveStoryArchiveReview } from './storyArchiveReview';
import { updateStoryVectorMemory, deleteStoryVectorMemory, listStoryVectorMemories, storyVectorTimelineItems } from './storyTheaterVectorMemory';
import { assembleV2Backup, writeV2Backup } from '../test/fixtures/legacyBackupWriter';

vi.mock('./memoryPalace/embedding', async original => ({
    ...await original<typeof import('./memoryPalace/embedding')>(), getEmbeddings: vi.fn(),
}));

const api = { baseUrl: 'https://example.invalid', apiKey: 'test', model: 'mock' };
const embedding = { ...api, dimensions: 2 };
const request = vi.fn();
const completion = (content: string, finish_reason = 'stop') => new Response(JSON.stringify({
    choices: [{ finish_reason, message: { content } }],
}));
const proposal = [{ content: '师兄还玉。', storyDate: '永宁三年' }];
let entry: StoryTheaterEntry;
let thread: string;
let sequence = 0;

function addFloor(role: Message['role'], content: string, storyDate?: string) {
    return DB.saveMessage({ charId: thread, role, type: 'text', content, timestamp: 99,
        metadata: { source: 'story_theater', theaterId: entry.id, theaterStoryDate: storyDate } });
}
const current = async () => (await DB.getStoryTheaters()).find(item => item.id === entry.id)!;
const rows = async () => DB.getMessagesByCharId(thread, true);
async function generate() {
    const updated = await prepareStoryArchiveReview(entry.id, api, entry.archiveMode ?? 'auto');
    return updated!.pendingArchiveReview!;
}

beforeEach(async () => {
    entry = { ...createStoryTheaterDraft(), id: 'review-' + (++sequence), archiveReviewEnabled: true, archiveMode: 'manual' };
    thread = storyTheaterThreadId(entry.id);
    await DB.saveStoryTheater(entry);
    await addFloor('user', '玉在哪里？', '永宁三年');
    await addFloor('assistant', '师兄将玉交还给她');
    vi.stubGlobal('fetch', request);
    request.mockReset().mockImplementation(async () => completion(JSON.stringify(proposal)));
    vi.mocked(getEmbeddings).mockReset().mockImplementation(async texts => texts.map(() => Float32Array.of(0.5, 0.5)));
});
afterEach(() => vi.unstubAllGlobals());

describe('虚构分支归档前确认', () => {
    it('待确认期间仍可变更召回范围，禁止跨窗口改记录项或只存分类', async () => {
        const draft = await generate();
        await expect(saveStoryTheaterPreservingArchives({ ...entry, storyMemory: { record: ['plot'], recall: [], depth: 'brief' } }))
            .rejects.toThrow('调整记录类别');
        const saved = await saveStoryTheaterPreservingArchives({ ...entry, storyMemory: {
            record: ['plot', 'relations', 'status', 'scene', 'mood', 'threads', 'items', 'knowledge'], recall: [], depth: 'brief',
        } });
        expect(saved.storyMemory?.recall).toEqual([]);
        await expect(confirmStoryArchiveReview(entry.id, draft.id, 0, [{ ...draft.items[0], content: '【场景变化】' }]))
            .rejects.toThrow('正文');
        expect((await rows()).every(row => !row.metadata?.theaterArchived)).toBe(true);
    });
    it('只生成一次草稿；保留未完成编辑，按校对后的独立事件和故事日期归档', async () => {
        const draft = await generate();
        expect(JSON.parse(request.mock.calls[0][1].body).messages[1].content).toContain('剧情时间：永宁三年');
        expect(request.mock.calls[0][1].__sullyMeta).toMatchObject({ appId: 'date', purpose: '提取剧情归档草稿' });
        expect(await generate()).toEqual(draft);
        expect(request).toHaveBeenCalledTimes(1);
        expect((await rows()).every(row => !row.metadata?.theaterArchived)).toBe(true);
        expect(getEmbeddings).not.toHaveBeenCalled();
        const blank = await saveStoryArchiveReview(entry.id, draft.id, 0, []);
        expect(blank.pendingArchiveReview?.revision).toBe(1);
        expect((await saveStoryTheaterPreservingArchives(entry)).pendingArchiveReview?.items).toEqual([]);
        await expect(confirmStoryArchiveReview(entry.id, draft.id, 1, [])).rejects.toThrow('至少一条');
        await expect(confirmStoryArchiveReview(entry.id, draft.id, 0, draft.items)).rejects.toThrow('草稿已变更');
        await addFloor('user', '归档等待期间的下一幕');
        const items = [{ ...draft.items[0], storyDate: '登基前夜', content: '他归还玉佩。' }, { id: 'split', storyDate: '', content: '梦醒。' }];
        const saved = await confirmStoryArchiveReview(entry.id, draft.id, 1, items);
        expect(saved.archives[0]).toMatchObject({ reviewItems: items, summary: '【登基前夜】他归还玉佩。\n\n梦醒。', messageCount: 2 });
        expect(saved.pendingArchiveReview).toBeUndefined();
        expect((await rows()).map(row => !!row.metadata?.theaterArchived)).toEqual([true, true, false]);
        expect((await confirmStoryArchiveReview(entry.id, draft.id, 1, items)).archives).toHaveLength(1);
        await expect(confirmStoryArchiveReview(entry.id, draft.id, 1, draft.items)).rejects.toThrow('本页修改未写入');
    });
    it('按自动水位准备向量草稿。拒绝旧归档旁路；向量失败保留草稿，重试成功才提交', async () => {
        entry = { ...entry, archiveMode: 'auto', archiveStrategy: 'vector', archiveAfter: 3, archiveKeepRecent: 1 };
        await DB.saveStoryTheater(entry);
        expect(await prepareStoryArchiveReview(entry.id, api, 'auto')).toBeNull();
        await addFloor('user', '之后');
        const draft = await generate(), edited = [{ ...draft.items[0], storyDate: '第三次循环', content: '退还的是一枚戒指。' }];
        expect(await runStoryAutoArchive(entry.id, () => { throw new Error('old callback called'); })).toBeNull();
        await expect(archiveStoryManually({ ...entry, archiveReviewEnabled: false }, api)).rejects.toThrow('草稿');
        vi.mocked(getEmbeddings).mockRejectedValueOnce(new Error('embedding offline'));
        await expect(confirmStoryArchiveReview(entry.id, draft.id, 0, edited, embedding)).rejects.toThrow('embedding offline');
        expect((await current()).pendingArchiveReview).toEqual(draft);
        expect(await MemoryNodeDB.getByCharId(thread)).toEqual([]);
        expect((await rows()).every(row => !row.metadata?.theaterArchived)).toBe(true);
        const saved = await confirmStoryArchiveReview(entry.id, draft.id, 0, edited, embedding);
        const [node] = await MemoryNodeDB.getByCharId(thread);
        expect(node.content).toBe('剧情时间：第三次循环\n退还的是一枚戒指。');
        expect(node.addedAt).toEqual(expect.any(Number));
        expect(saved.archives[0]).toMatchObject({ reviewedVector: true, memoryNodeIds: [node.id], strategy: 'vector' });
        expect(saved.archives[0].reviewItems).toBeUndefined();
        expect(saved.archives[0].summary).toBeUndefined();
        expect((await MemoryVectorDB.getByMemoryId(node.id))?.charId).toBe(thread);
        expect((await rows()).map(row => !!row.metadata?.theaterArchived)).toEqual([true, true, false]);
        expect(await MemoryNodeDB.getByCharId(entry.id)).toEqual([]);
        expect((await confirmStoryArchiveReview(entry.id, draft.id, 0, edited, embedding)).archives).toHaveLength(1);
        await expect(confirmStoryArchiveReview(entry.id, draft.id, 0, draft.items, embedding)).rejects.toThrow('本页修改未写入');
        expect(getEmbeddings).toHaveBeenCalledTimes(2);
        const timeline = async () => storyVectorTimelineItems(saved.archives[0], new Map((await listStoryVectorMemories(entry.id)).map(n => [n.id, n])));
        expect(await timeline()).toEqual([{ ...edited[0], id: node.id }]);
        await updateStoryVectorMemory(entry.id, node.id, '剧情时间：第四次循环\n现在是玉璧。', embedding);
        expect(await timeline()).toEqual([{ id: node.id, storyDate: '第四次循环', content: '现在是玉璧。' }]);
        await deleteStoryVectorMemory(entry.id, node.id);
        expect(await timeline()).toEqual([]);
    });
    it('自动向量校对到达阈值后提示提取配置，保留原文供修正后重试', async () => {
        entry = { ...entry, archiveMode: 'auto', archiveStrategy: 'vector', archiveAfter: 3, archiveKeepRecent: 1 };
        await DB.saveStoryTheater(entry);
        const missing = { ...api, model: ' ' };
        expect(await prepareStoryArchiveReview(entry.id, missing, 'auto')).toBeNull();
        await addFloor('user', '新一幕');
        await expect(prepareStoryArchiveReview(entry.id, missing, 'auto')).rejects.toThrow('提取用的副 API');
        expect(request).not.toHaveBeenCalled();
        expect((await rows()).every(row => !row.metadata?.theaterArchived)).toBe(true);
        expect((await generate()).items[0].content).toBe(proposal[0].content);
    });
    it('确认前验证冻结的原文和故事日期，仍允许丢弃过期草稿', async () => {
        const draft = await generate();
        await DB.updateMessageMetadata(draft.fromMessageId, meta => ({ ...meta, theaterStoryDate: '改为第二天' }));
        await expect(confirmStoryArchiveReview(entry.id, draft.id, 0, draft.items)).rejects.toThrow('原文已变更');
        expect((await current()).pendingArchiveReview).toEqual(draft);
        await discardStoryArchiveReview(entry.id, draft.id, 0);
        expect((await current()).pendingArchiveReview).toBeUndefined();
        expect((await rows()).every(row => !row.metadata?.theaterArchived)).toBe(true);
    });
    it('采用批次之前最近的时间标记，校验期间日期变更后不覆盖', async () => {
        const [preceding] = await rows();
        await DB.updateMessageMetadata(preceding.id, meta => ({ ...meta, theaterArchived: true }));
        const draft = await generate();
        expect(JSON.parse(request.mock.calls[0][1].body).messages[1].content).toContain('最近的剧情时间标记：永宁三年');
        const later = await addFloor('assistant', '未来的另一幕', '一百年后');
        expect(later).toBeGreaterThan(draft.toMessageId);
        await DB.updateMessageMetadata(preceding.id, meta => ({ ...meta, theaterStoryDate: '第二条时间线的元年' }));
        await expect(confirmStoryArchiveReview(entry.id, draft.id, draft.revision, draft.items)).rejects.toThrow('原文已变更');
        expect((await current()).archives).toEqual([]);
    });
    it('带草稿和原文的 ZIP 还原后仍可继续校对，不重复调用提取模型', async () => {
        entry = { ...entry, branch: { rootId: 'root', parentId: 'parent', forkFloor: 0, name: '梦境', storyDate: '梦醒前三日' } };
        await DB.saveStoryTheater(entry);
        const draft = await generate();
        expect(JSON.parse(request.mock.calls[0][1].body).messages[1].content).toContain('最近的剧情时间标记：梦醒前三日');
        const zip = new JSZip();
        const manifest = await writeV2Backup(zip as any, { storyTheaters: [await current()], messages: await rows() }, { mode: 'full' });
        const loaded = await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' }));
        const backup = await assembleV2Backup(loaded as any, manifest);
        await DB.saveStoryTheater(backup.storyTheaters![0]);
        expect(backup.messages).toEqual(await rows());
        expect(await generate()).toEqual(draft);
        const saved = await confirmStoryArchiveReview(entry.id, draft.id, draft.revision, draft.items);
        expect(saved.archives[0].reviewItems).toEqual(draft.items);
        expect(request).toHaveBeenCalledTimes(1);
    });
    it('请求期间编辑或删除来源，整个草稿事务不落库', async () => {
        const source = (await rows())[0];
        request.mockImplementationOnce(async () => {
            await DB.updateMessage(source.id, '正文被更新');
            return completion(JSON.stringify(proposal));
        });
        await expect(generate()).rejects.toThrow('原文已变更');
        expect((await current()).pendingArchiveReview).toBeUndefined();
    });
    it('向量等待期间另一窗口改稿，来源与向量保持未归档', async () => {
        entry = { ...entry, archiveMode: 'auto', archiveStrategy: 'vector', archiveAfter: 3, archiveKeepRecent: 1 };
        await DB.saveStoryTheater(entry);
        await addFloor('user', '新一幕');
        const draft = await generate();
        vi.mocked(getEmbeddings).mockImplementationOnce(async () => {
            await saveStoryArchiveReview(entry.id, draft.id, 0, []);
            return [Float32Array.of(0.5, 0.5)];
        });
        await expect(confirmStoryArchiveReview(entry.id, draft.id, 0, draft.items, embedding)).rejects.toThrow('草稿已变更');
        expect(await MemoryNodeDB.getByCharId(thread)).toEqual([]);
        expect(await MemoryVectorDB.getAllByCharId(thread)).toEqual([]);
        expect((await current()).archives).toEqual([]);
        expect((await current()).pendingArchiveReview?.revision).toBe(1);
        expect((await rows()).every(row => !row.metadata?.theaterArchived)).toBe(true);
    });
    it('拒绝截断、空结果和真实时间陪伴，不隐藏原文', async () => {
        request.mockResolvedValueOnce(completion(JSON.stringify(proposal), 'length')).mockResolvedValueOnce(completion('[]'));
        await expect(generate()).rejects.toThrow('上限');
        await expect(generate()).rejects.toThrow('完整');
        expect((await current()).pendingArchiveReview).toBeUndefined();
        await DB.saveStoryTheater({ ...entry, writesToCharacterMemory: true });
        await expect(generate()).rejects.toThrow('只能校对');
        expect(request).toHaveBeenCalledTimes(2);
    });
});
