import { afterEach, describe, expect, it, vi } from 'vitest';
import * as safeApi from '../safeApi';
import { DB } from '../db';
import { MemoryNodeDB, MemoryVectorDB, RoomPlateDB } from './db';
import { runCognitiveDigestion } from './digestion';
import * as extraction from './extraction';
import { processNewMessages } from './pipeline';
import * as related from './relatedMemories';
import { bootstrapPlatesFromHistory } from './roomPlates';
import { rebuildAllVectors, updateStoredMemoryNode, vectorizeAndStore } from './vectorStore';
import type { MemoryNode } from './types';

// 回归守卫：后台整理（消化、向量化、摘便利贴…）等 LLM / Embedding 的这段时间里，用户删了或改了记忆。
// 写回时不能把删掉的写回来，不能拿开始时的旧对象盖掉用户的修改；被改过的保持未整理，下一轮再处理；
// 由它派生出的新记忆、门牌候选一并作废。

const embedding = { baseUrl: 'https://embedding.invalid', apiKey: 'k', model: 'embed', dimensions: 2 };
const llm = { baseUrl: 'https://llm.invalid', apiKey: 'k', model: 'm' };

function node(id: string, charId: string, overrides: Partial<MemoryNode> = {}): MemoryNode {
    return {
        id, charId, content: `原文 ${id}`, room: 'living_room', tags: [], importance: 5, mood: 'neutral',
        embedded: false, createdAt: 1, lastAccessedAt: 1, accessCount: 0, ...overrides,
    };
}

/** Embedding 接口桩：请求发出时先跑 duringCall（模拟用户在这期间的操作），再回向量 */
function stubEmbeddings(duringCall: () => Promise<void>) {
    let first = true;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => {
        if (first) { first = false; await duringCall(); }
        const input = JSON.parse(init.body).input as string[];
        return { ok: true, json: async () => ({ data: input.map((_, index) => ({ index, embedding: [1, index] })) }) };
    }));
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('后台整理写回：期间被删 / 被改的记忆', () => {
    it('补向量：删掉的不复活、改过正文的不配旧向量且仍待向量化，其余照常', async () => {
        const charId = 'guard-vectorize';
        const nodes = ['gone', 'edited', 'kept'].map(id => node(`${charId}-${id}`, charId, { content: `正文 ${id}`, createdAt: id.length }));
        for (const n of nodes) await MemoryNodeDB.save(n);
        const [gone, edited, kept] = nodes;
        stubEmbeddings(async () => {
            await MemoryNodeDB.delete(gone.id);
            await MemoryNodeDB.save({ ...edited, content: '用户改过的正文', importance: 9 });
        });

        const result = await vectorizeAndStore(nodes, embedding, undefined, { skipDedup: true, existingOnly: true });

        expect(result.storedIds).toEqual([kept.id]);
        expect(await MemoryNodeDB.getById(gone.id)).toBeUndefined();
        expect(await MemoryVectorDB.getByMemoryId(gone.id)).toBeUndefined();
        const editedNow = await MemoryNodeDB.getById(edited.id);
        expect(editedNow).toMatchObject({ content: '用户改过的正文', importance: 9, embedded: false });
        expect(await MemoryVectorDB.getByMemoryId(edited.id)).toBeUndefined();
        expect((await MemoryNodeDB.getUnembedded(charId)).map(n => n.id)).toEqual([edited.id]);
        expect((await MemoryNodeDB.getById(kept.id))?.embedded).toBe(true);
    });

    it('换模型重建向量：期间删掉的不留孤儿向量，改过正文的不被旧正文的向量盖回去', async () => {
        const charId = 'guard-rebuild';
        const a = node(`${charId}-a`, charId, { embedded: true });
        const b = node(`${charId}-b`, charId, { embedded: true });
        for (const n of [a, b]) {
            await MemoryNodeDB.save(n);
            await MemoryVectorDB.save({ memoryId: n.id, charId, vector: [0, 1], dimensions: 2, model: 'old' });
        }
        stubEmbeddings(async () => {
            await MemoryNodeDB.delete(a.id);
            await MemoryVectorDB.delete(a.id);
            await MemoryNodeDB.save({ ...b, content: '用户新写的正文' });
            await MemoryVectorDB.save({ memoryId: b.id, charId, vector: [0.5, 0.5], dimensions: 2, model: 'embed' });
        });

        expect(await rebuildAllVectors(charId, embedding)).toEqual({ rebuilt: 0 });
        expect(await MemoryVectorDB.getByMemoryId(a.id)).toBeUndefined();
        expect(Array.from((await MemoryVectorDB.getByMemoryId(b.id))!.vector as ArrayLike<number>).map(v => Math.round(v * 10) / 10)).toEqual([0.5, 0.5]);
    });

    it('用户编辑正文：等向量期间后台写的字段不被盖掉，期间被删则不写回来', async () => {
        const charId = 'guard-user-edit';
        const target = node(`${charId}-target`, charId, { embedded: true, room: 'user_room' });
        await MemoryNodeDB.save(target);
        stubEmbeddings(async () => { await MemoryNodeDB.save({ ...target, digestedAt: 123 }); });
        const saved = await updateStoredMemoryNode(target.id, { content: '用户改的正文' }, embedding);
        expect(saved.node).toMatchObject({ content: '用户改的正文', embedded: true, digestedAt: 123 });
        expect(await MemoryNodeDB.getById(target.id)).toMatchObject({ content: '用户改的正文', digestedAt: 123 });

        vi.unstubAllGlobals();
        stubEmbeddings(async () => { await MemoryNodeDB.delete(target.id); });
        await expect(updateStoredMemoryNode(target.id, { content: '再改一次' }, embedding)).rejects.toThrow('不存在');
        expect(await MemoryNodeDB.getById(target.id)).toBeUndefined();
    });

    it('摘便利贴等只改单个字段的写回：用户期间重新置顶的不动，删掉的不复活', async () => {
        const charId = 'guard-unpin';
        const repinned = node(`${charId}-repinned`, charId, { pinnedUntil: 100 });
        const deleted = node(`${charId}-deleted`, charId, { pinnedUntil: 100 });
        const plain = node(`${charId}-plain`, charId, { pinnedUntil: 100, importance: 3 });
        for (const n of [repinned, deleted, plain]) await MemoryNodeDB.save(n);
        await MemoryNodeDB.save({ ...repinned, pinnedUntil: 999 });
        await MemoryNodeDB.delete(deleted.id);
        // 后台别的流程同期改了不归用户管的字段：要保留
        await MemoryNodeDB.save({ ...plain, accessCount: 7 });

        const { intactIds } = await MemoryNodeDB.commitGuarded(
            [repinned, deleted, plain].map(snapshot => ({ snapshot, patch: { pinnedUntil: null } })),
        );

        expect([...intactIds]).toEqual([plain.id]);
        expect((await MemoryNodeDB.getById(repinned.id))?.pinnedUntil).toBe(999);
        expect(await MemoryNodeDB.getById(deleted.id)).toBeUndefined();
        expect(await MemoryNodeDB.getById(plain.id)).toMatchObject({ pinnedUntil: null, accessCount: 7 });
    });

    it('消化：被删的源不复活、被改的源保持未消化，两者派生的新记忆和门牌候选都作废', async () => {
        const charId = 'guard-digest';
        const material = {
            userGone: node(`${charId}-u-gone`, charId, { room: 'user_room', createdAt: 30 }),
            userEdited: node(`${charId}-u-edited`, charId, { room: 'user_room', createdAt: 20 }),
            userKept: node(`${charId}-u-kept`, charId, { room: 'user_room', createdAt: 10 }),
            selfGone: node(`${charId}-s-gone`, charId, { room: 'self_room', createdAt: 30 }),
            selfEdited: node(`${charId}-s-edited`, charId, { room: 'self_room', createdAt: 20 }),
            selfKept: node(`${charId}-s-kept`, charId, { room: 'self_room', createdAt: 10 }),
        };
        for (const n of Object.values(material)) await MemoryNodeDB.save(n);
        // 送审顺序按时近：U0=gone U1=edited U2=kept，自我房 R0=gone R1=edited R2=kept
        const actions = [
            { id: 'U0', action: 'synthesize_user', reflection: '被删那条的概括', category: '喜好' },
            { id: 'U1', action: 'synthesize_user', reflection: '被改那条的概括', category: '喜好' },
            { id: 'R0', action: 'self_confuse', reflection: '由被删那条反刍出的困惑' },
            { id: 'R1', action: 'self_confuse', reflection: '由被改那条反刍出的另一种困惑' },
            { id: 'R2', action: 'self_confuse', reflection: '完好那条反刍出的困惑，应当保留' },
        ];
        vi.spyOn(safeApi, 'safeFetchJson').mockImplementation(async (...args: any[]) => {
            if (args[4]?.purpose !== '记忆消化') throw new Error('test: 门牌整理不联网');
            await MemoryNodeDB.delete(material.userGone.id);
            await MemoryNodeDB.delete(material.selfGone.id);
            await MemoryNodeDB.save({ ...material.userEdited, content: '用户改过的用户房记忆' });
            await MemoryNodeDB.save({ ...material.selfEdited, content: '用户改过的自我房记忆' });
            return { choices: [{ message: { content: JSON.stringify(actions) } }] };
        });

        const result = await runCognitiveDigestion(charId, '角色', '', llm, true);

        expect(result?.synthesizedUser).toEqual([]);
        expect(result?.selfConfused.map(e => e.content)).toEqual(['完好那条反刍出的困惑，应当保留']);
        expect(await MemoryNodeDB.getById(material.userGone.id)).toBeUndefined();
        expect(await MemoryNodeDB.getById(material.selfGone.id)).toBeUndefined();
        const userEdited = await MemoryNodeDB.getById(material.userEdited.id);
        expect(userEdited?.content).toBe('用户改过的用户房记忆');
        expect(userEdited?.digestedAt).toBeUndefined();
        expect((await MemoryNodeDB.getById(material.selfEdited.id))?.digestedAt).toBeUndefined();
        expect((await MemoryNodeDB.getById(material.userKept.id))?.digestedAt).toEqual(expect.any(Number));
        expect((await MemoryNodeDB.getById(material.selfKept.id))?.digestedAt).toEqual(expect.any(Number));
        const attic = (await MemoryNodeDB.getByRoom(charId, 'attic')).map(n => n.sourceId);
        expect(attic).toEqual([material.selfKept.id]);
    });

    it('消化回看：源经历只被后台改了房间 / 事件盒时派生结果照常写入，被删时不写', async () => {
        const charId = 'guard-digest-episode';
        const moved = node(`${charId}-moved`, charId, { createdAt: 10 });
        const boxed = node(`${charId}-boxed`, charId, { createdAt: 20 });
        const goneWorry = node(`${charId}-gone-worry`, charId, { createdAt: 30 });
        const goneDistill = node(`${charId}-gone-distill`, charId, { createdAt: 40 });
        for (const n of [moved, boxed, goneWorry, goneDistill]) await MemoryNodeDB.save(n);
        // 回看按时间正序：E0=moved E1=boxed E2=goneWorry E3=goneDistill
        const actions = [
            { id: 'E0', action: 'worry', reflection: '升进卧室那段经历让我放不下' },
            { id: 'E1', action: 'distill', reflection: '绑进事件盒那段经历的领悟', plate_room: 'user_room' },
            { id: 'E2', action: 'worry', reflection: '被删那段经历引出的担忧' },
            { id: 'E3', action: 'distill', reflection: '被删那段经历的领悟', plate_room: 'user_room' },
        ];
        vi.spyOn(safeApi, 'safeFetchJson').mockImplementation(async (...args: any[]) => {
            if (args[4]?.purpose !== '记忆消化') throw new Error('test: 门牌整理不联网');
            // 后台整合把客厅记忆升进卧室、把另一条绑进事件盒；用户删掉另外两条
            await MemoryNodeDB.save({ ...moved, room: 'bedroom' });
            await MemoryNodeDB.save({ ...boxed, eventBoxId: 'box-1' });
            await MemoryNodeDB.delete(goneWorry.id);
            await MemoryNodeDB.delete(goneDistill.id);
            return { choices: [{ message: { content: JSON.stringify(actions) } }] };
        });

        const result = await runCognitiveDigestion(charId, '角色', '', llm, true);

        expect(result?.worries.map(e => e.content)).toEqual(['升进卧室那段经历让我放不下']);
        expect(result?.distilled).toEqual([{ id: boxed.id, content: '绑进事件盒那段经历的领悟', category: 'user_room' }]);
        expect((await MemoryNodeDB.getByRoom(charId, 'attic')).map(n => n.sourceId)).toEqual([moved.id]);
        expect((await MemoryNodeDB.getById(moved.id))?.room).toBe('bedroom');
        expect((await MemoryNodeDB.getById(boxed.id))?.eventBoxId).toBe('box-1');
        expect(await MemoryNodeDB.getById(goneWorry.id)).toBeUndefined();
        expect(await MemoryNodeDB.getById(goneDistill.id)).toBeUndefined();
    });

    it('提取时摘便利贴：提取期间删掉的不复活，重新置顶的不被摘，其余照常摘掉', async () => {
        const charId = 'guard-extract-unpin';
        for (let i = 0; i < 60; i++) {
            await DB.saveMessage({ charId, role: i % 2 ? 'assistant' : 'user', type: 'text', content: `第${i}句`, timestamp: 1000 + i } as any);
        }
        const until = Date.now() + 86_400_000;
        const deleted = node(`${charId}-deleted`, charId, { pinnedUntil: until });
        const repinned = node(`${charId}-repinned`, charId, { pinnedUntil: until });
        const plain = node(`${charId}-plain`, charId, { pinnedUntil: until });
        for (const n of [deleted, repinned, plain]) await MemoryNodeDB.save(n);
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(related, 'fetchRelatedMemoriesForExtraction').mockResolvedValue([]);
        vi.spyOn(extraction, 'extractMemoriesFromBuffer').mockImplementation(async () => {
            await MemoryNodeDB.delete(deleted.id);
            await MemoryNodeDB.save({ ...repinned, pinnedUntil: until + 1 });
            return { memories: [], crossTimeLinks: [], eventBoxHints: [], corrections: [], unpinIds: [deleted.id, repinned.id, plain.id] };
        });

        await processNewMessages([], charId, 'C', embedding as any, llm as any, 'U', false, undefined,
            { waterline: { preset: 'custom', hotZoneSize: 20, bufferThreshold: 10 } as any });

        expect(extraction.extractMemoriesFromBuffer).toHaveBeenCalled();
        expect(await MemoryNodeDB.getById(deleted.id)).toBeUndefined();
        expect((await MemoryNodeDB.getById(repinned.id))?.pinnedUntil).toBe(until + 1);
        expect((await MemoryNodeDB.getById(plain.id))?.pinnedUntil).toBeNull();
    });

    it('从历史回填门牌：期间源记忆被删或被改，这批不写门牌，删掉的不复活，改过的不打消化标记', async () => {
        const charId = 'guard-plate-bootstrap';
        const gone = node(`${charId}-gone`, charId, { room: 'user_room', createdAt: 1 });
        const edited = node(`${charId}-edited`, charId, { room: 'user_room', createdAt: 2 });
        const kept = node(`${charId}-kept`, charId, { room: 'user_room', createdAt: 3 });
        for (const n of [gone, edited, kept]) await MemoryNodeDB.save(n);
        vi.spyOn(safeApi, 'safeFetchJson').mockImplementation(async (...args: any[]) => {
            if (args[4]?.purpose !== '门牌整理') throw new Error('test: 只接门牌整理');
            await MemoryNodeDB.delete(gone.id);
            await MemoryNodeDB.save({ ...edited, content: '用户改过的正文' });
            return { choices: [{ message: { content: JSON.stringify([{ room: 'user_room', text: '由这批原料整理出的条目' }]) } }] };
        });

        await bootstrapPlatesFromHistory(charId, '角色', 'U', llm as any);

        expect(safeApi.safeFetchJson).toHaveBeenCalled();
        expect((await RoomPlateDB.getByCharId(charId)).flatMap(plate => plate.entries)).toEqual([]);
        expect(await MemoryNodeDB.getById(gone.id)).toBeUndefined();
        const editedNow = await MemoryNodeDB.getById(edited.id);
        expect(editedNow?.content).toBe('用户改过的正文');
        expect(editedNow?.digestedAt).toBeUndefined();
        // 这批没有整理成功，会按最新内容重试，没动过的也不提前打标
        expect((await MemoryNodeDB.getById(kept.id))?.digestedAt).toBeUndefined();
    });
});
