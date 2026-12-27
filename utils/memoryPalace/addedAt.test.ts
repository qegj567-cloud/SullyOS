// 进库时刻（addedAt）：新记忆由写库的公共入口记，更新已有的不改也不补，成批搬进来的旧记忆不记。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DB } from '../db';
import * as safeApi from '../safeApi';
import { memoryEditKey, MemoryNodeDB } from './db';
import { exportMemoryPalace, importMemoryPalace } from './export';
import { isMemoryAddedAfter } from './memoryDate';
import { migrateOldMemories } from './migration';
import { importExternalMemoryText, ingestDiaryToPalace } from './pipeline';
import * as externalMemory from './externalMemory';
import * as related from './relatedMemories';
import type { MemoryNode } from './types';
import { updateStoredMemoryNode } from './vectorStore';

const embedding = { baseUrl: 'https://embedding.invalid', apiKey: 'k', model: 'embed', dimensions: 2 };
const llm = { baseUrl: 'https://llm.invalid/v1', apiKey: 'k', model: 'm', apiType: 'openai' as const };
const LONG_AGO = Date.UTC(2026, 0, 5);
let seq = 0;
let charId = '';
let startedAt = 0;

const node = (name: string, extra: Partial<MemoryNode> = {}): MemoryNode => ({
    id: `${charId}-${name}`, charId, content: `正文-${name}`, room: 'living_room', tags: [], importance: 5, mood: 'happy', embedded: false,
    createdAt: LONG_AGO, lastAccessedAt: 0, accessCount: 0, ...extra,
});
const vectorOf = ({ id }: MemoryNode) => ({ memoryId: id, charId, vector: new Float32Array([1, 0]), dimensions: 2, model: 'embed' });
const fresh = async (name: string) => (await MemoryNodeDB.getById(`${charId}-${name}`))!;
const all = () => MemoryNodeDB.getByCharId(charId);
/** 早先版本写下的一条：没有进库时刻 */
const seedOld = (name: string) => MemoryNodeDB.saveMany([node(name)], { imported: true });
const reply = (items: unknown) => ({ choices: [{ message: { content: JSON.stringify(items) }, finish_reason: 'stop' }] });

beforeEach(async () => {
    localStorage.clear();
    charId = `added-at-${seq++}`;
    startedAt = Date.now();
    for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
    vi.spyOn(related, 'fetchRelatedMemoriesForExtraction').mockResolvedValue([]);
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) =>
        Response.json({ data: (JSON.parse(init.body).input as string[]).map((_, index) => ({ index, embedding: [Math.cos(index), Math.sin(index)] })) })));
    await DB.saveCharacter({ id: charId, name: '小梨', memories: [], memoryPalaceEnabled: true } as any);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('写库入口', () => {
    it('新记忆不管从哪个入口写都记下进库时刻，日期照原样；重写同一条不变', async () => {
        await MemoryNodeDB.save(node('one'));
        await MemoryNodeDB.saveMany([node('many')]);
        await MemoryNodeDB.saveVectorizedMany([{ node: node('vector'), vector: vectorOf(node('vector')) }]);
        await MemoryNodeDB.commitGuarded([{ snapshot: await fresh('one') }], [{ sourceIds: [`${charId}-one`], node: node('derived') }]);
        for (const name of ['one', 'many', 'vector', 'derived']) {
            const saved = await fresh(name);
            expect(saved.createdAt).toBe(LONG_AGO);
            expect(saved.addedAt).toBeGreaterThanOrEqual(startedAt);
            expect(isMemoryAddedAfter(saved, startedAt)).toBe(true);
        }
        const { addedAt } = await fresh('one');
        vi.spyOn(Date, 'now').mockReturnValue(startedAt + 3_600_000);
        await MemoryNodeDB.save(node('one', { content: '重写的' })); // 手上这份没带 addedAt
        expect(await fresh('one')).toMatchObject({ content: '重写的', addedAt });
    });

    it('早先没有它的：编辑、归档、补向量、批量改日期都不补，编辑键也不受影响', async () => {
        await seedOld('old');
        const before = await fresh('old');
        expect('addedAt' in before).toBe(false);
        await MemoryNodeDB.save({ ...before, archived: true });
        await updateStoredMemoryNode(before.id, { importance: 9 });
        await updateStoredMemoryNode(before.id, { content: '改过正文' }, embedding);
        await MemoryNodeDB.commitGuarded([{ snapshot: await fresh('old'), patch: { digestedAt: 1 } }]);
        await MemoryNodeDB.saveMany([{ ...await fresh('old'), createdAt: LONG_AGO + 1 }]);
        await MemoryNodeDB.touchAccess(before.id);
        const after = await fresh('old');
        expect(after).toMatchObject({ archived: true, importance: 9, content: '改过正文', digestedAt: 1, embedded: true });
        expect('addedAt' in after).toBe(false);
        expect(memoryEditKey({ ...after, addedAt: 5 })).toBe(memoryEditKey(after));
    });
});

it('交换日记入宫：日期是日记那天，按进库算是新增，进得了下一次消化的回看', async () => {
    vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply([{ content: '一起写了日记', room: 'living_room', importance: 5, mood: 'happy', tags: [] }]) as any);
    expect(await ingestDiaryToPalace({ id: charId, name: '小梨', memoryPalaceEnabled: true, embeddingConfig: embedding }, '2026-01-05', '今天很开心', '', llm, '小明'))
        .toMatchObject({ status: 'done', stored: 1 });
    const [saved] = await all();
    expect(saved.createdAt).toBeLessThan(startedAt - 86_400_000);
    expect(isMemoryAddedAfter(saved, startedAt)).toBe(true);
});

describe('成批搬进来的旧记忆不记，免得下一次消化全当成新近的经历', () => {
    const expectNotAdded = async () => {
        const saved = await all();
        expect(saved.length).toBeGreaterThan(0);
        expect(saved.every(item => item.addedAt === undefined)).toBe(true);
    };

    it('旧记忆迁移', async () => {
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply([{ content: '一起去了海边', room: 'living_room', importance: 5, date: '2026-01-05' }]) as any);
        await migrateOldMemories(charId, '小梨', [{ id: 'a', date: '2026-01-05', summary: '一起去了海边', mood: 'auto' }], undefined, llm, embedding);
        await expectNotAdded();
    });

    it('外部记忆导入', async () => {
        vi.spyOn(externalMemory, 'extractExternalMemoryText').mockResolvedValue({ memories: [node('outside', { addedAt: startedAt })], batches: [{ index: 1, total: 1, ok: true }] } as any);
        expect(await importExternalMemoryText('很久以前的事', charId, '小梨', embedding, llm)).toMatchObject({ stored: 1 });
        await expectNotAdded();
    });

    it('记忆文件导入，源角色那边的进库时刻不带过来', async () => {
        await seedOld('source');
        await MemoryNodeDB.save(node('synced')); // 源角色刚同步过的旧聊天
        const file = await exportMemoryPalace([{ id: charId, name: '小梨' }], { includeVectors: false });
        charId = `${charId}-target`;
        await importMemoryPalace(file, charId);
        await expectNotAdded();
    });
});
