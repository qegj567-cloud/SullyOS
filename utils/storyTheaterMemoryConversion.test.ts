import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterProfile, StoryTheaterEntry } from '../types';
import type { MemoryNode } from './memoryPalace/types';
import { DB } from './db';
import { MemoryNodeDB, MemoryVectorDB } from './memoryPalace/db';
import { getEmbeddings } from './memoryPalace/embedding';
import { creationNoteText, saveStoryCreationNotes, storySources } from './storyTheaterMemoryConversion';
import { storyReceipt, storySummaryBoxes, storyArchiveRecipientIds } from './storySummaryBoxes';
import { createStoryTheaterDraft, normalizeStoryTheater, storyTheaterThreadId } from './storyTheater';
import { getLocalDateKey } from './localDate';

vi.mock('./memoryPalace/embedding', async original => ({ ...await original<any>(), getEmbeddings: vi.fn() }));
const embedding = { baseUrl: 'https://mock.invalid', apiKey: 'test', model: 'test', dimensions: 2 };
let entry: StoryTheaterEntry, char: CharacterProfile;
const read = async () => (await DB.getStoryTheaters()).find(row => row.id === entry.id)!;
const drafts = () => storySources(entry, []).map(source => ({ source, note: '讨论作品的' + source.label + '。' }));
const save = () => saveStoryCreationNotes(entry, char, drafts(), embedding);
const palace = () => MemoryNodeDB.getByCharId(char.id);

beforeEach(async () => {
    entry = { ...createStoryTheaterDraft(), title: '雨夜车站', carryCharacterMemory: true,
        branch: { rootId: 'root', parentId: 'parent', forkFloor: 3, name: '错过末班车' },
        archives: [{ id: 'box', strategy: 'summary', fromMessageId: 1, toMessageId: 8, messageCount: 8,
            summary: '登基前三日，只有小北知道密码。', createdAt: 12 }] };
    char = { id: 'actor-' + entry.id, name: '阿泽', memoryPalaceEnabled: true, hideBeforeMessageId: 88,
        memories: [{ id: 'old', date: '2025-02-03', summary: '旧记忆', mood: 'archive' }] } as CharacterProfile;
    entry.characterIds = [char.id];
    await DB.saveCharacter(char);
    await DB.saveStoryTheater(entry);
    localStorage.setItem('mp_lastMsgId_' + char.id, '77');
    vi.mocked(getEmbeddings).mockReset().mockImplementation(async texts => texts.map(() => Float32Array.of(1, 0)));
});
afterEach(() => vi.restoreAllMocks());

describe('虚构剧场与日常记忆单向隔离', () => {
    it('保留旧版单向输入，确认后只写实际时间、预览正文和来源，保留原有角色记录、聊天水位与原档', async () => {
        expect(normalizeStoryTheater(entry)).toMatchObject({ carryCharacterMemory: true, writesToCharacterMemory: false });
        const before = Date.now();
        const updated = await save();
        const [node] = await palace();
        expect(node.createdAt).toBeGreaterThanOrEqual(before);
        expect(node.createdAt).toBeLessThanOrEqual(Date.now());
        expect(node.addedAt).toBeGreaterThanOrEqual(node.createdAt);
        expect(node.storyOrigin).toEqual({ theaterId: entry.id, title: entry.title, branch: '错过末班车', archiveId: 'box', kind: 'summary' });
        expect(node.content).toBe(creationNoteText(entry, drafts()[0]));
        expect(node.content).toMatch(/剧情模式.*创作纪念.*虚构作品.*错过末班车/);
        expect(JSON.stringify(vi.mocked(getEmbeddings).mock.calls)).not.toMatch(/登基|密码|小北/);
        expect(await MemoryVectorDB.getByMemoryId(node.id)).toMatchObject({ charId: char.id });
        expect(await DB.getCharacter(char.id)).toMatchObject({ memories: char.memories, hideBeforeMessageId: 88 });
        expect(localStorage.getItem('mp_lastMsgId_' + char.id)).toBe('77');
        expect(updated.archives[0].summary).toBe(entry.archives[0].summary);
        expect(storyReceipt(updated.archives[0], char.id, 'creationNote')).toMatchObject({ creationNote: true, date: getLocalDateKey(new Date(node.createdAt)), memoryIds: [node.id] });
        await expect(save()).rejects.toThrow('已保存');
        expect(getEmbeddings).toHaveBeenCalledTimes(1);
    });
    it('向量化期间停止，角色记忆和创作纪念回执均不写入', async () => {
        const controller = new AbortController();
        vi.mocked(getEmbeddings).mockImplementationOnce(async () => {
            controller.abort();
            return [Float32Array.of(1, 0)];
        });
        await expect(saveStoryCreationNotes(entry, char, drafts(), embedding, undefined, controller.signal))
            .rejects.toMatchObject({name:'AbortError'});
        expect(vi.mocked(getEmbeddings).mock.calls.at(-1)![1].signal).toBe(controller.signal);
        expect(await palace()).toEqual([]);
        expect(storyReceipt((await read()).archives[0], char.id, 'creationNote')).toBeUndefined();
    });
    it('逐项登记校对拆分的事件，同一批相似摘记也分别保留', async () => {
        entry.archives[0].reviewItems = [{ id: 'a', content: '交还信物。', storyDate: '登基前夕' }, { id: 'b', content: '前往海岛。', storyDate: '四年后' }];
        await DB.saveStoryTheater(entry);
        const updated = await save();
        const boxes = storySummaryBoxes(updated.archives);
        expect(boxes.every(b => storyReceipt(b, char.id, 'creationNote'))).toBe(true);
        expect(storyArchiveRecipientIds(updated.archives[0])).toEqual([char.id]);
        expect(await palace()).toHaveLength(2);
        expect(getEmbeddings).toHaveBeenCalledTimes(1);
    });
    it('只允许本线现存的独立向量条目作为来源，改写或删除后不提交旧预览', async () => {
        const node = { id: 'vector-' + entry.id, charId: storyTheaterThreadId(entry.id), content: '密令' } as MemoryNode;
        const foreign = { ...node, id: 'foreign', charId: char.id, content: '日常' };
        entry.archives = [{ ...entry.archives[0], strategy: 'vector', summary: undefined, memoryNodeIds: [node.id, foreign.id] }];
        await DB.saveStoryTheater(entry);
        await MemoryNodeDB.save(node);
        const source = storySources(entry, [node, foreign])[0];
        expect(source.summary).toBe('密令');
        const commit = () => saveStoryCreationNotes(entry, char, [{ source, note: '写了一场谍战。' }], embedding);
        vi.mocked(getEmbeddings).mockImplementationOnce(async () => {
            await MemoryNodeDB.save({ ...node, content: '改写' });
            return [Float32Array.of(1, 0)];
        });
        await expect(commit()).rejects.toThrow('来源');
        expect(await palace()).toHaveLength(0);
        await MemoryNodeDB.save(node);
        await commit();
        expect((await palace())[0].storyOrigin?.kind).toBe('vector');
        expect((await MemoryNodeDB.getById(node.id))!.content).toBe('密令');
    });
    it('拒绝空白、重复、非参与者、真实陪伴和未开宫殿的接收者，不降级到普通神经链接', async () => {
        await expect(saveStoryCreationNotes(entry, char, [], embedding)).rejects.toThrow('摘记');
        await expect(saveStoryCreationNotes(entry, char, [...drafts(), ...drafts()], embedding)).rejects.toThrow('重复');
        await expect(saveStoryCreationNotes(entry, { ...char, id: 'other' }, drafts(), embedding)).rejects.toThrow('接收角色');
        await DB.saveStoryTheater({ ...entry, writesToCharacterMemory: true });
        await expect(save()).rejects.toThrow('虚构剧情');
        await DB.saveStoryTheater(entry);
        await DB.saveCharacter({ ...char, memoryPalaceEnabled: false });
        await expect(save()).rejects.toThrow('记忆宫殿');
        expect(getEmbeddings).not.toHaveBeenCalled();
        expect((await DB.getCharacter(char.id))!.memories).toEqual(char.memories);
    });
    it('并发确认只有一个批次落库', async () => {
        const results = await Promise.allSettled([save(), save()]);
        expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
        expect(await palace()).toHaveLength(1);
    });
    it('向量请求失败或第二条落库失败时整批无残留、允许重试', async () => {
        entry.archives.push({ ...entry.archives[0], id: 'two' });
        await DB.saveStoryTheater(entry);
        vi.mocked(getEmbeddings).mockRejectedValueOnce(new Error('离线'));
        await expect(save()).rejects.toThrow('离线');
        const original = IDBObjectStore.prototype.add;
        let i = 0;
        const spy = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<typeof original>) {
            if (this.name === 'memory_vectors' && ++i === 2) throw new Error('disk full');
            return original.apply(this, args);
        });
        try { await expect(save()).rejects.toThrow('disk full'); } finally { spy.mockRestore(); }
        expect(await palace()).toHaveLength(0);
        expect(await MemoryVectorDB.getAllByCharId(char.id)).toHaveLength(0);
        expect((await read()).archives.every(a => !storyReceipt(a, char.id, 'creationNote'))).toBe(true);
        await save();
        expect(await palace()).toHaveLength(2);
    });
});
