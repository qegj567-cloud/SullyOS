import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterProfile, StoryTheaterEntry } from '../types';
import { DB } from './db';
import { getLocalDateKey } from './localDate';
import { MemoryNodeDB, MemoryVectorDB } from './memoryPalace/db';
import { getEmbeddings } from './memoryPalace/embedding';
import { extractMemoriesFromBuffer } from './memoryPalace/extraction';
import { resolveLinkedArchives } from './memoryPalace/linkedArchive';
import type { MemoryNode } from './memoryPalace/types';
import { convertStoryArchiveToMemory, storyMemoryDate } from './storyRoleMemoryConversion';
import { storyReceipt } from './storySummaryBoxes';
import { createStoryTheaterDraft, storyTheaterThreadId } from './storyTheater';
import { saveStoryCreationNotes, storySources } from './storyTheaterMemoryConversion';

vi.mock('./memoryPalace/extraction', () => ({ extractMemoriesFromBuffer: vi.fn() }));
vi.mock('./memoryPalace/embedding', async original => ({ ...await original<typeof import('./memoryPalace/embedding')>(), getEmbeddings: vi.fn() }));

let entry: StoryTheaterEntry, char: CharacterProfile, serial = 0;
const llm = { baseUrl: 'https://mock.invalid', model: 'test', apiKey: 'test' };
const embedding = { ...llm, dimensions: 2 };
const date = '2021-04-05';
const read = async () => (await DB.getStoryTheaters()).find(row => row.id === entry.id)!;
const node = (): MemoryNode => ({
    id: 'converted-' + ++serial, charId: char.id, room: 'living_room', tags: [], importance: 5, mood: 'happy',
    content: '小北把雨伞还给我。', embedded: false, createdAt: 1, lastAccessedAt: 1, accessCount: 0, eventBoxId: null,
});
function convert(overrides: Partial<Parameters<typeof convertStoryArchiveToMemory>[0]> = {}) {
    return convertStoryArchiveToMemory({ entry, source: storySources(entry, [])[0], recipient: char, date,
        userName: '梨', identityName: '小北', llm, embedding, ...overrides });
}
async function saveNote() {
    const source = storySources(entry, [])[0];
    return saveStoryCreationNotes(entry, char, [{ source, note: '我们写了归还雨伞的一幕。' }], embedding);
}
const empty = { memories: [], crossTimeLinks: [], eventBoxHints: [], unpinIds: [], corrections: [] };
beforeEach(async () => {
    entry = { ...createStoryTheaterDraft(), title: '雨夜', mask: { type: 'custom', id: 'rain' },
        archives: [{ id: 'box', strategy: 'summary', summary: '小北在车站还伞。', createdAt: 1,
            fromMessageId: 1, toMessageId: 5, messageCount: 5 }] };
    char = { id: 'actor-' + entry.id, name: '阿泽', memoryPalaceEnabled: true, memories: [], hideBeforeMessageId: 41 } as unknown as CharacterProfile;
    entry.characterIds = [char.id];
    await DB.saveCharacter(char);
    await DB.saveStoryTheater(entry);
    localStorage.setItem('mp_lastMsgId_' + char.id, '41');
    vi.mocked(extractMemoriesFromBuffer).mockReset().mockImplementation(async () => ({ ...empty, memories: [node()] }));
    vi.mocked(getEmbeddings).mockReset().mockImplementation(async texts => texts.map(() => Float32Array.of(1, 0)));
});

describe('剧场选中来源转角色记忆', () => {
    it('勾虚构后提炼保留全部摘要、剧情来源与所选日期，宫殿和神经链接同写，不改水位', async () => {
        const summary = '开头' + '汽😀'.repeat(1234) + '末尾';
        entry.archives[0].summary = summary;
        await DB.saveStoryTheater(entry);
        await expect(convert({ date: '2021-02-30' })).rejects.toThrow('日期');
        const before = Date.now();
        const { receipt } = await convert({ mode: 'story' });
        const [messages, , , config, context] = vi.mocked(extractMemoriesFromBuffer).mock.calls[0];
        expect(config.requireCompleteExtraction).toBe(true);
        expect(messages.map(row => row.content.split('\n').slice(1).join('\n')).join('')).toBe(summary);
        expect(messages.every(row => row.content.length < 600)).toBe(true);
        expect(context).toContain('不得写成现实');
        const [saved] = await MemoryNodeDB.getByCharId(char.id);
        expect(saved).toMatchObject({ content: '【剧情《雨夜》的经历】小北把雨伞还给我。', createdAt: storyMemoryDate(date), embedded: true });
        expect(saved.addedAt).toBeGreaterThanOrEqual(before);
        expect(await MemoryVectorDB.getByMemoryId(saved.id)).toMatchObject({ charId: char.id });
        expect((await DB.getCharacter(char.id))?.memories).toEqual([expect.objectContaining({ palaceMemoryId: saved.id, date, summary: saved.content })]);
        expect(receipt).toMatchObject({ destination: 'palace', date, memoryIds: [saved.id], skipped: 0 });
        expect(receipt.asRealPast).toBeUndefined();
        expect((await DB.getCharacter(char.id))?.hideBeforeMessageId).toBe(41);
        expect(localStorage.getItem('mp_lastMsgId_' + char.id)).toBe('41');
        expect(await convert()).toMatchObject({ alreadyConverted: true, receipt });
        expect(extractMemoriesFromBuffer).toHaveBeenCalledTimes(1);
    });

    it('未开宫殿时默认把所选校对事件作为真实往事写神经链接，保留面具姓名，回执指向实际片段', async () => {
        char.memoryPalaceEnabled = false;
        entry.archives[0].reviewItems = [{ id: 'a', content: '小北还雨伞。', storyDate: '冬至' }, { id: 'b', content: '阿海藏匿了密信。', storyDate: '' }];
        await DB.saveCharacter(char);
        await DB.saveStoryTheater(entry);
        const { entry: updated, receipt } = await convert({ embedding: undefined });
        const [messages, , , , context] = vi.mocked(extractMemoriesFromBuffer).mock.calls[0];
        expect(context).toMatch(/作为真实往事/);
        expect(context).toMatch(/小北.*不能当作日常用户「梨」/);
        expect(messages.map(row => row.content).join('')).not.toContain('密信');
        expect(receipt).toMatchObject({ destination: 'neural', asRealPast: true });
        expect((await DB.getCharacter(char.id))?.memories).toEqual([{ id: receipt.memoryIds[0], date, summary: '小北把雨伞还给我。', mood: 'archive' }]);
        expect(storyReceipt(storySources(updated, [])[1], char.id, 'memory')).toBeUndefined();
        expect(await MemoryNodeDB.getByCharId(char.id)).toHaveLength(0);
        expect(getEmbeddings).not.toHaveBeenCalled();
    });

    it('公元 89 年的发生日在节点、神经链接和回执中一致', async () => {
        const historicalDate = '0089-02-14';
        const result = await convert({ date: historicalDate });
        const [saved] = await MemoryNodeDB.getByCharId(char.id);
        expect(getLocalDateKey(new Date(saved.createdAt))).toBe(historicalDate);
        const fragments = (await DB.getCharacter(char.id))!.memories;
        expect(fragments[0].date).toBe(historicalDate);
        expect((await resolveLinkedArchives(char.id, fragments))[0].date).toBe(historicalDate);
        expect(saved.content).toBe('小北把雨伞还给我。');
        expect(result.receipt.asRealPast).toBe(true);
        expect(result.receipt.date).toBe(historicalDate);
    });

    it.each(['noteFirst', 'memoryFirst'])('角色记忆与创作纪念分开防重，向量完全相同也能共存（%s）', async order => {
        // Same calendar date forces this test to exercise the distinction between notes and real events as well.
        const localDate = getLocalDateKey();
        if (order === 'noteFirst') await saveNote();
        const result = await convert({ mode: 'real', date: localDate });
        expect(result.receipt).toMatchObject({ skipped: 0, asRealPast: true });
        if (order === 'memoryFirst') await saveNote();
        const [source] = storySources(await read(), []);
        expect(storyReceipt(source, char.id, 'memory')).toEqual(result.receipt);
        expect(storyReceipt(source, char.id, 'creationNote')?.creationNote).toBe(true);
        expect(await MemoryNodeDB.getByCharId(char.id)).toHaveLength(2);
        await expect(saveNote()).rejects.toThrow('已保存');
        expect((await convert()).alreadyConverted).toBe(true);
    });

    it('同一事件可分别交给两个角色，各自保留独立的身份、日期和去向', async () => {
        const other = { ...char, id: char.id + '-other', name: '小北', memoryPalaceEnabled: false };
        entry.characterIds.push(other.id);
        await DB.saveStoryTheater(entry);
        await DB.saveCharacter(other);
        const first = await convert({ mode: 'story' });
        const second = await convert({ recipient: other, date: '2018-06-12' });
        const [source] = storySources(await read(), []);
        expect(storyReceipt(source, char.id, 'memory')).toEqual(first.receipt);
        expect(first.receipt).toMatchObject({ date, destination: 'palace' });
        expect(first.receipt.asRealPast).toBeUndefined();
        expect(storyReceipt(source, other.id, 'memory')).toEqual(second.receipt);
        expect(second.receipt).toMatchObject({ date: '2018-06-12', destination: 'neural', asRealPast: true });
        expect((await DB.getCharacter(other.id))?.memories[0].id).toBe(second.receipt.memoryIds[0]);
    });

    it('按角色和日期去重；一份都重复时记录跳过数，不生产悬空链接', async () => {
        const record = { ...node(), createdAt: storyMemoryDate(date), embedded: true };
        await MemoryNodeDB.saveVectorizedMany([{ node: record, vector: { memoryId: record.id, charId: char.id, model: 'test', dimensions: 2, vector: [1, 0] } }]);
        const result = await convert({ mode: 'real' });
        expect(result.receipt).toMatchObject({ memoryIds: [], skipped: 1 });
        expect((await DB.getCharacter(char.id))?.memories).toEqual([]);
    });

    it('没有提取结果、停止或写库失败均保留原状；重试只用当前档案', async () => {
        vi.mocked(extractMemoriesFromBuffer).mockResolvedValueOnce(empty);
        await expect(convert()).rejects.toThrow('没有提取');
        const controller = new AbortController();
        vi.mocked(getEmbeddings).mockImplementationOnce(async () => { controller.abort(); return [Float32Array.of(1, 0)]; });
        await expect(convert({ signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
        expect(vi.mocked(extractMemoriesFromBuffer).mock.calls.at(-1)?.[3].signal).toBe(controller.signal);
        const original = IDBObjectStore.prototype.add;
        const spy = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<typeof original>) {
            if (this.name === 'memory_vectors') throw new Error('disk full');
            return original.apply(this, args);
        });
        try { await expect(convert()).rejects.toThrow('disk full'); } finally { spy.mockRestore(); }
        expect((await DB.getCharacter(char.id))?.memories).toEqual([]);
        expect(await MemoryNodeDB.getByCharId(char.id)).toHaveLength(0);
        expect(storyReceipt((await read()).archives[0], char.id, 'memory')).toBeUndefined();
        expect((await convert()).alreadyConverted).toBe(false);
    });

    it('并发点击只提炼一次；提取期间其他页面写入的角色记忆和纪念也保留', async () => {
        let finish!: () => void;
        let started!: () => void;
        const ready = new Promise<void>(resolve => { started = resolve; });
        vi.mocked(extractMemoriesFromBuffer).mockImplementationOnce(async () => {
            started();
            await new Promise<void>(resolve => { finish = resolve; });
            return { ...empty, memories: [node()] };
        });
        const pending = convert();
        await ready;
        try {
            await expect(convert()).rejects.toThrow('正在');
            await DB.saveCharacter({ ...char, memories: [{ id: 'manual', date, summary: '手写内容' }] });
            await saveNote();
        } finally { finish(); }
        const updated = await pending;
        expect(extractMemoriesFromBuffer).toHaveBeenCalledTimes(1);
        expect((await DB.getCharacter(char.id))?.memories.map(m => m.summary)).toContain('手写内容');
        expect(storyReceipt(updated.entry.archives[0], char.id, 'creationNote')).toBeDefined();
        expect(storyReceipt(updated.entry.archives[0], char.id, 'memory')).toBeDefined();
    });

    it('本分支向量只读当前可核实节点，提取后原文被修改则回滚', async () => {
        const archived = { ...node(), charId: storyTheaterThreadId(entry.id), content: '归还失物。' };
        const other = { ...node(), charId: 'story-theater:other', content: '别的分支。' };
        entry.archives = [{ ...entry.archives[0], strategy: 'vector', summary: undefined, memoryNodeIds: [archived.id, other.id] }];
        await DB.saveStoryTheater(entry);
        await MemoryNodeDB.save(archived);
        await MemoryNodeDB.save(other);
        const source = storySources(entry, [archived, other])[0];
        vi.mocked(getEmbeddings).mockImplementationOnce(async () => {
            await MemoryNodeDB.save({ ...archived, content: '修改了事件。' });
            return [Float32Array.of(1, 0)];
        });
        await expect(convert({ source })).rejects.toThrow('来源');
        expect((await DB.getCharacter(char.id))?.memories).toEqual([]);
        const [messages] = vi.mocked(extractMemoriesFromBuffer).mock.calls[0];
        expect(messages[0].content).toContain('归还失物');
        expect(messages[0].content).not.toContain('别的分支');
        await expect(convert({ source: storySources(entry, [other])[0] })).rejects.toThrow('来源');
    });

    it('转化中另一窗口已提交，使用胜出的回执，不再写本批节点', async () => {
        const other = { date, asRealPast: true as const, convertedAt: 21,
            destination: 'palace' as const, memoryIds: ['other-tab'], skipped: 0 };
        vi.mocked(getEmbeddings).mockImplementationOnce(async () => {
            const fresh = await read();
            fresh.archives[0].memoryConversions = { [char.id]: other };
            await DB.saveStoryTheater(fresh);
            return [Float32Array.of(1, 0)];
        });
        expect(await convert()).toMatchObject({ alreadyConverted: true, receipt: other });
        expect(await MemoryNodeDB.getByCharId(char.id)).toHaveLength(0);
    });

    it('旧转化回执防重复，旧创作纪念回执允许写入角色并保留原纪念', async () => {
        const old = { date, convertedAt: 11, destination: 'palace' as const, memoryIds: ['old'], skipped: 0 };
        // Early entries may predate the explicit real-companion flag.
        Reflect.deleteProperty(entry, 'writesToCharacterMemory');
        entry.archives[0].memoryConversions = { [char.id]: old };
        // An imported mask can serialize the same fields in a different order.
        await DB.saveStoryTheater({ ...entry, mask: { id: 'rain', type: 'custom' } });
        expect(await convert()).toMatchObject({ alreadyConverted: true, receipt: old });
        expect(extractMemoriesFromBuffer).not.toHaveBeenCalled();
        entry.archives[0].memoryConversions[char.id] = { ...old, creationNote: true };
        await DB.saveStoryTheater(entry);
        const { entry: updated, alreadyConverted } = await convert();
        expect(alreadyConverted).toBe(false);
        expect(storyReceipt(updated.archives[0], char.id, 'creationNote')).toEqual({ ...old, creationNote: true });
        expect(storyReceipt(updated.archives[0], char.id, 'memory')?.creationNote).toBeUndefined();
    });
});
