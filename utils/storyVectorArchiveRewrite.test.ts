import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterProfile, StoryTheaterEntry } from '../types';
import { DB } from './db';
import { EventBoxDB, MemoryLinkDB, MemoryNodeDB, MemoryVectorDB } from './memoryPalace/db';
import { deleteMemoryNode } from './memoryPalace/deleteMemoryNode';
import { getMemoryEmbeddings } from './memoryPalace/memoryEmbeddings';
import { storeStoryVectorArchive } from './memoryPalace/pipeline';
import { fetchRelatedMemoriesForExtraction } from './memoryPalace/relatedMemories';
import type { MemoryNode } from './memoryPalace/types';
import { safeFetchJson } from './safeApi';
import { createStoryTheaterDraft, selectStoryArchiveBatch, storyTheaterThreadId } from './storyTheater';
import {
    buildRegenerateStoryArchivesConfirmMessage, buildUnpackStoryArchiveConfirmMessage, describeStoryMessageFloorActions,
    regenerateStoryVectorArchive, runStoryAutoArchive, truncateStoryTheaterFrom, unpackLatestStoryArchive,
} from './storyTheaterArchive';
import { storyArchiveFloorTimes } from './storyChronology';
import { convertStoryArchiveToMemory } from './storyRoleMemoryConversion';
import { saveStoryCreationNotes, storySources } from './storyTheaterMemoryConversion';

vi.mock('./safeApi', async original => ({ ...await original<typeof import('./safeApi')>(), safeFetchJson: vi.fn() }));
vi.mock('./memoryPalace/memoryEmbeddings', () => ({ getMemoryEmbeddings: vi.fn() }));
vi.mock('./memoryPalace/relatedMemories', async original => ({
    ...await original<typeof import('./memoryPalace/relatedMemories')>(), fetchRelatedMemoriesForExtraction: vi.fn(),
}));

const api = { baseUrl: 'https://example.invalid/v1', apiKey: 'test', model: 'test' };
const embedding = { ...api, dimensions: 2 };
const apis = { embedding, llm: api, userName: '用户' };
const event = (content: string) => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify([{ content, room: 'living_room' }]) } }] });
const fetchModel = vi.mocked(safeFetchJson);
const embed = vi.mocked(getMemoryEmbeddings);
const related = vi.mocked(fetchRelatedMemoriesForExtraction);
let entry: StoryTheaterEntry, thread: string, seq = 0;

const floor = (content: string) => DB.saveMessage({
    charId: thread, type: 'text', role: 'assistant', content, timestamp: Date.now(), metadata: { source: 'story_theater' },
});
const fresh = async () => (await DB.getStoryTheaters()).find(item => item.id === entry.id)!;
const rows = () => DB.getMessagesByCharId(thread, true);
const nodes = async () => (await MemoryNodeDB.getByCharId(thread)).sort((a, b) => a.id.localeCompare(b.id));
const contents = async () => (await nodes()).map(node => node.content).sort();
const snapshot = async () => ({
    archives: (await fresh()).archives, rows: await rows(), nodes: await nodes(),
    vectors: (await MemoryVectorDB.getAllByCharId(thread)).map(vector => vector.memoryId).sort(),
});
async function archive(content: string) {
    fetchModel.mockResolvedValueOnce(event(content));
    return runStoryAutoArchive(entry.id, async (latest, unarchived, history) => {
        const batch = selectStoryArchiveBatch(unarchived, latest.archiveAfter, latest.archiveKeepRecent ?? 5);
        return { strategy: 'vector', batch, storeVectors: commit => storeStoryVectorArchive(
            batch, latest.title, embedding, api, '用户', undefined, storyArchiveFloorTimes(latest, history, batch), commit) };
    });
}
const regenerate = (index: number, signal?: AbortSignal) => regenerateStoryVectorArchive(entry.id, entry.archives[index].id, apis, signal);

beforeEach(async () => {
    entry = { ...createStoryTheaterDraft(), id: 'rewrite-vector-' + (++seq), title: '渡口', archiveStrategy: 'vector', archiveAfter: 2, archiveKeepRecent: 1 };
    thread = storyTheaterThreadId(entry.id);
    fetchModel.mockReset();
    related.mockReset().mockResolvedValue([]);
    embed.mockReset().mockImplementation(async items => items.map(() => Float32Array.of(1, 0)));
    await DB.saveStoryTheater(entry);
    for (const text of ['第一幕', '第二幕']) await floor(text);
    await archive('交出兵符');
    await floor('第三幕');
    await archive('城门落锁');
    await floor('第四幕');
    entry = await fresh();
    expect(entry.archives).toHaveLength(2);
    related.mockClear();
});

describe('重新总结独立向量批次', () => {
    it('已校对向量重做保留两种回执，拒绝旧条目，拆批后仍可查角色侧的两份记忆', async () => {
        const actor = { id: 'actor-' + entry.id, name: '阿棠', memoryPalaceEnabled: true, memories: [] } as unknown as CharacterProfile;
        entry.characterIds = [actor.id];
        entry.archives[1].reviewedVector = true;
        await DB.saveCharacter(actor);
        await DB.saveStoryTheater(entry);
        const original = storySources(entry, await nodes())[1];
        const options = { entry, source: original, recipient: actor, date: '2018-06-12',
            userName: '用户', identityName: '用户', llm: api, embedding };
        fetchModel.mockResolvedValueOnce(event('我守着刚落锁的城门。'));
        const { receipt } = await convertStoryArchiveToMemory(options);
        const noted = await saveStoryCreationNotes(entry, actor, [{ source: original, note: '我们写了守城这一幕。' }], embedding);
        const note = noted.archives[1].creationNotes![actor.id];
        const personal = await MemoryNodeDB.getByCharId(actor.id);
        expect(personal.map(n => n.id).sort()).toEqual([...receipt.memoryIds, ...note.memoryIds].sort());

        // Even identical prose in the regenerated batch has new source IDs.
        fetchModel.mockResolvedValueOnce(event('城门落锁'));
        const updated = await regenerate(1);
        const rewritten = updated.archives[1];
        expect(rewritten.reviewedVector).toBeUndefined();
        expect(rewritten.memoryNodeIds).not.toEqual(original.memoryNodeIds);
        expect(rewritten.memoryConversions?.[actor.id]).toEqual(receipt);
        expect(rewritten.creationNotes?.[actor.id]).toEqual(note);
        await expect(convertStoryArchiveToMemory(options)).rejects.toThrow('来源');
        const source = storySources(updated, await nodes())[1];
        expect((await convertStoryArchiveToMemory({ ...options, entry: updated, source })).alreadyConverted).toBe(true);
        await expect(saveStoryCreationNotes(updated, actor, [{ source, note: '另一份摘记' }], embedding)).rejects.toThrow('已保存');

        expect(buildUnpackStoryArchiveConfirmMessage(updated, rewritten, [actor])).toContain(actor.name);
        await unpackLatestStoryArchive(entry.id, rewritten.id);
        expect(await MemoryNodeDB.getByCharId(actor.id)).toEqual(personal);
        expect((await DB.getCharacter(actor.id))!.memories.map(m => m.palaceMemoryId)).toEqual(receipt.memoryIds);
    });
    it('条目删空后可从原文重新提取，不要求是最新一批，其他批次与楼层归档状态不变', async () => {
        await deleteMemoryNode(entry.archives[0].memoryNodeIds![0]);
        const before = await rows();
        fetchModel.mockResolvedValueOnce(event('沈舟把兵符交给阿棠'));
        const updated = await regenerate(0);
        expect(await contents()).toEqual(['城门落锁', '沈舟把兵符交给阿棠'].sort());
        expect(updated.archives[1]).toEqual(entry.archives[1]);
        expect(updated.archives[0]).toMatchObject({ id: entry.archives[0].id, fromMessageId: entry.archives[0].fromMessageId, toMessageId: entry.archives[0].toMessageId });
        expect(updated.archives[0].memoryNodeIds).not.toEqual(entry.archives[0].memoryNodeIds);
        expect(await rows()).toEqual(before);
        expect((await MemoryVectorDB.getAllByCharId(thread)).map(v => v.memoryId).sort())
            .toEqual(updated.archives.flatMap(item => item.memoryNodeIds!).sort());
    });
    it('只参考更早的批次，且不重复追加对旧记忆的纠正', async () => {
        const [earlier] = entry.archives[0].memoryNodeIds!;
        related.mockResolvedValueOnce([{ id: earlier, room: 'living_room', content: '交出兵符' }]);
        fetchModel.mockResolvedValueOnce({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify([
            { content: '城门重新落锁', room: 'living_room', correct: 'O0', note: '兵符是假的' }]) } }] });
        await regenerate(1);
        expect([...related.mock.calls[0][3]!.onlyIds!]).toEqual([earlier]);
        expect((await MemoryNodeDB.getById(earlier))!.content).toBe('交出兵符');
    });
    it.each(['提取失败', '向量化失败', '写入中断'])('%s时旧条目原样保留', async kind => {
        const before = await snapshot();
        const cause = new Error('Failed to fetch');
        if (kind === '提取失败') fetchModel.mockRejectedValueOnce(cause);
        else fetchModel.mockResolvedValueOnce(event('新内容'));
        if (kind === '向量化失败') embed.mockRejectedValueOnce(cause);
        const put = IDBObjectStore.prototype.put;
        const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
            const request = put.apply(this, args);
            if (kind === '写入中断' && this.name === 'story_theaters') request.addEventListener('success', () => this.transaction.abort());
            return request;
        });
        // 原始错误要留在 cause 里，界面靠它给出原因和下一步
        try { await expect(regenerate(0)).rejects.toMatchObject(kind === '写入中断' ? {} : { cause }); } finally { spy.mockRestore(); }
        expect(await snapshot()).toEqual(before);
    });
    it('等待期间停止，或原文被改动，都不替换旧条目', async () => {
        const before = await snapshot();
        const stop = new AbortController();
        fetchModel.mockResolvedValue(event('新内容'));
        embed.mockImplementationOnce(async items => { stop.abort(); return items.map(() => Float32Array.of(1, 0)); });
        await expect(regenerate(0, stop.signal)).rejects.toThrow();
        expect(await snapshot()).toEqual(before);
        embed.mockImplementationOnce(async items => {
            await DB.updateMessage(before.rows[0].id, '改写第一幕');
            return items.map(() => Float32Array.of(1, 0));
        });
        await expect(regenerate(0)).rejects.toThrow('已变更');
        expect((await snapshot()).nodes).toEqual(before.nodes);
    });
    it('旧版本批次认不出原有条目：写入新条目并记下归属，旧条目保留，弹窗说明', async () => {
        const { memoryNodeIds: _ids, ...legacy } = entry.archives[1];
        entry = { ...entry, archives: [entry.archives[0], legacy] };
        await DB.saveStoryTheater(entry);
        expect(buildRegenerateStoryArchivesConfirmMessage(entry.archives)).toContain('其中 1 批由旧版本归档');
        expect(buildUnpackStoryArchiveConfirmMessage(entry, legacy)).toContain('未关联归档批次');
        fetchModel.mockResolvedValueOnce(event('城门重新落锁'));
        const updated = await regenerate(1);
        expect(updated.archives[1].memoryNodeIds).toHaveLength(1);
        expect(await contents()).toEqual(['交出兵符', '城门落锁', '城门重新落锁'].sort());
    });
});

describe('拆开独立向量批次', () => {
    it('最新一批：删掉这批条目，原文恢复为普通楼层；更早的批次需依次拆开', async () => {
        const [first, second] = entry.archives;
        await expect(unpackLatestStoryArchive(entry.id, first.id)).rejects.toThrow('最新的一批');
        const all = await rows();
        expect(describeStoryMessageFloorActions(entry, all, all[1], [])).toMatchObject({ kind: 'latest_archive', label: '向量批次 2', restorableFloorCount: 1, tailFloorCount: 3 });
        expect(describeStoryMessageFloorActions(entry, all, all[0], [])).toMatchObject({ kind: 'locked_archived', title: '向量批次 1', inArchives: true });
        const result = await unpackLatestStoryArchive(entry.id, second.id);
        expect(result.restoredCount).toBe(second.messageCount);
        expect(result.entry.archives).toEqual([first]);
        expect(await contents()).toEqual(['交出兵符']);
        expect((await MemoryVectorDB.getAllByCharId(thread)).map(v => v.memoryId)).toEqual(first.memoryNodeIds);
        expect((await rows()).filter(row => row.metadata?.theaterArchived).map(row => row.id)).toEqual(all.slice(0, first.messageCount).map(row => row.id));
    });
    it('写入中断时条目、楼层和批次一起回滚', async () => {
        const before = await snapshot();
        const put = IDBObjectStore.prototype.put;
        const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
            const request = put.apply(this, args);
            if (this.name === 'story_theaters') request.addEventListener('success', () => this.transaction.abort());
            return request;
        });
        try { await expect(unpackLatestStoryArchive(entry.id)).rejects.toThrow(); } finally { spy.mockRestore(); }
        expect(await snapshot()).toEqual(before);
    });
    it('条目已压进整合回忆时，含有这批内容的回忆一并作废，其他批次的条目恢复召回', async () => {
        const [keep] = entry.archives[0].memoryNodeIds!, [gone] = entry.archives[1].memoryNodeIds!;
        const base = (await MemoryNodeDB.getById(keep))!;
        const save = (node: Partial<MemoryNode>) => MemoryNodeDB.save({ ...base, ...node } as MemoryNode);
        await save({ id: keep, archived: true, eventBoxId: 'box' });
        await save({ id: gone, archived: true, eventBoxId: 'box' });
        await save({ id: 'summary', content: '交出兵符后城门落锁', isBoxSummary: true, eventBoxId: 'box' });
        await EventBoxDB.save({ id: 'box', charId: thread, name: '北门', tags: [], summaryNodeId: 'summary', liveMemoryIds: ['demoted'], sealed: true,
            archivedMemoryIds: [keep, gone], compressionCount: 1, createdAt: 1, updatedAt: 1, lastCompressedAt: 1 });
        // 盒子合并时降级的旧整合回忆，内容同样来自盒内条目
        await save({ id: 'demoted', content: '旧盒的整合回忆', eventBoxId: 'box', summaryDateRange: { start: 1, end: 2 } as any });
        await MemoryLinkDB.save({ id: 'link', sourceId: keep, targetId: gone, type: 'temporal', strength: 1 } as any);
        await unpackLatestStoryArchive(entry.id);
        expect((await nodes()).map(node => [node.id, node.archived])).toEqual([[keep, false]]);
        expect(await EventBoxDB.getById('box')).toMatchObject({ summaryNodeId: null, liveMemoryIds: [keep], archivedMemoryIds: [], sealed: false });
        expect(await MemoryLinkDB.getBySourceId(keep)).toEqual([]);
        await EventBoxDB.delete('box');
    });
    it('连同之后的楼层一起删除时，条目也随批次清掉', async () => {
        const result = await truncateStoryTheaterFrom(entry.id, { archiveId: entry.archives[1].id });
        expect(result.deletedFloorCount).toBe(3);
        expect(await contents()).toEqual(['交出兵符']);
        expect(await rows()).toHaveLength(entry.archives[0].messageCount);
    });
});
