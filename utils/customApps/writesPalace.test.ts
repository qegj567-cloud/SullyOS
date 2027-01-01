// 写入目标 memory.palace：往记忆宫殿存一条记忆。走真的主库和记忆宫殿的入库，向量模型用假的。
// 规则见 docs/custom-apps.md「写入」。用 node 环境：jsdom 下从库里读回的向量字节不是同一个 Uint8Array，去重会算错维度。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../amsgStateSync', () => ({ markAmsgStateDirty: vi.fn() }));
const getMemoryEmbeddings = vi.hoisted(() => vi.fn());
vi.mock('../memoryPalace/memoryEmbeddings', () => ({ getMemoryEmbeddings }));

import { DB } from '../db';
import { MemoryLinkDB, MemoryNodeDB, MemoryVectorDB } from '../memoryPalace/db';
import { deleteMemoryNode } from '../memoryPalace/deleteMemoryNode';
import { createCustomAppHost, type CustomAppHostEvent, type CustomAppWriteConfirm, type CustomAppWriteRequest } from './hostApi';
import { checkCustomAppWrite, executeCustomAppWrite, undoCustomAppWrite } from './writes';
import type { CustomAppManifest, CustomAppWritePurpose } from './types';
import { WRITE_TARGET_RULES } from './writeTargets';

const app = { id: 'demo.palace', name: '记事本' };
const purpose: CustomAppWritePurpose = { id: 'palace', label: '存进宫殿', target: 'memory.palace', trigger: 'user' };
const manifest: CustomAppManifest = {
  id: app.id, name: app.name, version: '1', author: '小明', description: '', api: 1,
  permissions: ['characters', 'memory.recall', 'write'], modelPurposes: [], writePurposes: [purpose],
};
const embedding = { baseUrl: 'https://embedding.test/v1', apiKey: 'key', model: 'test-embedding', dimensions: 2 };
const ok = { character: 'c1', content: '用户说清晨的雾让人发困。' };
const zw = String.fromCodePoint(0x200b);

let confirmWrite: ReturnType<typeof vi.fn<(request: CustomAppWriteConfirm) => Promise<'allow'>>>;
let events: CustomAppHostEvent[] = [];
let taps = 0;
const call = async (data: unknown) => {
  const host = createCustomAppHost({
    // 写记忆宫殿要这个角色的读取记忆授权（没给时的行为在 hostApi.test.ts 里）
    manifest, source: 'file', grants: { characters: ['c1'], memoryRecall: ['c1'] }, saveGrants: async () => {},
    storage: { call: vi.fn() },
    data: { checkWrite: checkCustomAppWrite, write: (request: CustomAppWriteRequest) => executeCustomAppWrite(app, request) } as any,
    ui: { confirmWrite } as any,
    usage: { get: () => ({ auto: 0, user: 0 }), add: () => {} },
    track: (event) => events.push(event),
  });
  return host.call('write', ['palace', data], { tap: false, taps: ++taps });
};
const write = async (data: Record<string, unknown>) => ((await call(data)) as { id: string }).id;
/** 被拒的都不弹确认、不发向量请求、不记账。 */
const expectRejected = async (inputs: Record<string, unknown>[], code: string) => {
  for (const data of inputs) await expect(write(data), JSON.stringify(data)).rejects.toThrow(code);
  expect(confirmWrite).not.toHaveBeenCalled();
  expect(getMemoryEmbeddings).not.toHaveBeenCalled();
  expect(await DB.getCustomAppWrites(app.id)).toEqual([]);
};
const nodesOf = () => MemoryNodeDB.getByCharId('c1');
const setPalace = async (enabled: boolean) => DB.saveCharacter({ ...(await DB.getCharacter('c1'))!, memoryPalaceEnabled: enabled });
const embedAs = (vector: number[]) => getMemoryEmbeddings.mockImplementation(async (nodes: unknown[]) => nodes.map(() => new Float32Array(vector)));

beforeEach(async () => {
  confirmWrite = vi.fn(async () => 'allow' as const);
  events = [];
  getMemoryEmbeddings.mockReset();
  embedAs([1, 0]);
  localStorage.setItem('os_memory_palace_config', JSON.stringify({ embedding }));
  await DB.saveCharacter({ id: 'c1', name: '角色甲', avatar: '', description: '', systemPrompt: '', memories: [], memoryPalaceEnabled: true } as any);
  await DB.saveCharacter({ id: 'c2', name: '角色乙', avatar: '', description: '', systemPrompt: '', memories: [], memoryPalaceEnabled: true } as any);
});

afterEach(async () => {
  localStorage.removeItem('os_memory_palace_config');
  for (const node of await nodesOf()) await deleteMemoryNode(node.id, { archiveChoice: 'keep' });
  await DB.deleteCustomApp(app.id);
});

describe('写进记忆宫殿', () => {
  it('只收正文；角色必填、只认挑给它的', async () => {
    await expectRejected([{ ...ok, content: '' }, { ...ok, content: zw }, { ...ok, content: 1 }, { ...ok, character: undefined }], 'invalid_argument');
    await expectRejected([{ ...ok, character: 'c2' }], 'character_not_granted');
  });

  it('没开记忆宫殿、没配向量模型：unavailable，在弹确认之前', async () => {
    await setPalace(false);
    await expectRejected([ok], 'unavailable');
    await setPalace(true);
    localStorage.removeItem('os_memory_palace_config');
    await expectRejected([ok], 'unavailable');
  });

  it('挑过的角色后来被删了：character_not_granted', async () => {
    await DB.deleteCharacter('c1');
    await expectRejected([ok], 'character_not_granted');
  });

  it('放行之后才发向量请求；房间、重要度、情绪由宿主填，节点和向量都在库里', async () => {
    const id = await write({ ...ok, content: `多${zw}行\n正文`, room: 'bedroom', importance: 10, mood: 'happy', tags: ['x'], pinnedUntil: 1, origin: 'extraction' });
    const request = confirmWrite.mock.calls[0][0];
    expect(request).toMatchObject({ items: [{ characterId: 'c1', text: '多行\n正文' }] });
    expect(WRITE_TARGET_RULES['memory.palace'].describe(request.purpose, '角色甲')).toBe('在「角色甲」的记忆宫殿中存入一条记忆');
    expect(confirmWrite.mock.invocationCallOrder[0]).toBeLessThan(getMemoryEmbeddings.mock.invocationCallOrder[0]);
    const [node] = await nodesOf();
    expect(node).toEqual({
      id: node.id, charId: 'c1', content: '多行\n正文', room: 'living_room', tags: [], importance: 5, mood: 'neutral',
      embedded: true, createdAt: expect.any(Number), addedAt: expect.any(Number), lastAccessedAt: node.createdAt, accessCount: 0, pinnedUntil: null, eventBoxId: null, origin: 'system',
    });
    expect(await MemoryVectorDB.getByMemoryId(node.id)).toMatchObject({ memoryId: node.id, charId: 'c1', model: 'test-embedding' });
    expect((await DB.getCustomAppWrite(id))!.effects).toEqual([{ kind: 'memory_node', id: node.id }]);
    expect(events.at(-1)).toMatchObject({ type: 'write', stored: 'ok', target: 'memory.palace' });
  });

  it('拒绝了就不发向量请求', async () => {
    confirmWrite.mockImplementationOnce(async () => 'deny' as any);
    await expect(write(ok)).rejects.toThrow('denied');
    expect(getMemoryEmbeddings).not.toHaveBeenCalled();
    expect(await nodesOf()).toEqual([]);
  });

  it('和已有记忆太像被跳过：什么都没写，不记账，报 duplicate', async () => {
    await write(ok);
    const before = await nodesOf();
    await expect(write({ ...ok, content: '换个说法的同一件事' })).rejects.toThrow('duplicate');
    expect(await nodesOf()).toEqual(before);
    expect(await DB.getCustomAppWrites(app.id)).toHaveLength(1);
    expect(events.at(-1)).toMatchObject({ type: 'write', stored: 'duplicate' });
  });

  it('一次写几笔：后一笔去重看得到前一笔，一样的只存一条；不一样的各记各的账', async () => {
    await expect(call([ok, { ...ok, content: '换个说法的同一件事' }])).resolves.toEqual([{ id: expect.any(String) }, { error: 'duplicate' }]);
    expect(await nodesOf()).toHaveLength(1);
    embedAs([0, 1]);
    await call([{ ...ok, content: '另一件事' }]);
    expect((await nodesOf()).map((node) => node.content).sort()).toEqual([ok.content, '另一件事'].sort());
    expect(await DB.getCustomAppWrites(app.id)).toHaveLength(2);
  });

  it('向量请求失败：model_failed，不留半截数据、不记账，原始错误进日志', async () => {
    const failure = new Error('额度用完了');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    getMemoryEmbeddings.mockRejectedValueOnce(failure);
    await expect(write(ok)).rejects.toThrow('model_failed');
    expect(warn).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ cause: failure }));
    warn.mockRestore();
    expect(await nodesOf()).toEqual([]);
    expect(await DB.getCustomAppWrites(app.id)).toEqual([]);
  });

  it('撤销删掉节点、向量和两头的关联边，别的记忆还在；用户已经删掉的当作删掉了', async () => {
    const first = await write(ok);
    const mine = (await nodesOf())[0];
    embedAs([0, 1]);
    const second = await write({ ...ok, content: '另一件事' });
    const other = (await nodesOf()).find((node) => node.id !== mine.id)!;
    // 之后的整理给它建了关联边
    await MemoryLinkDB.saveMany([
      { id: 'out', sourceId: mine.id, targetId: other.id, type: 'temporal', strength: 0.5 },
      { id: 'in', sourceId: other.id, targetId: mine.id, type: 'emotional', strength: 0.5 },
    ]);
    await expect(undoCustomAppWrite(first)).resolves.toEqual({ ok: true });
    expect((await nodesOf()).map((node) => node.id)).toEqual([other.id]);
    expect(await MemoryVectorDB.getByMemoryId(mine.id)).toBeUndefined();
    expect(await MemoryLinkDB.getByNodeId(other.id)).toEqual([]);

    await deleteMemoryNode(other.id);
    await expect(undoCustomAppWrite(second)).resolves.toEqual({ ok: true });
    expect((await DB.getCustomAppWrite(second))!.undoneAt).toBeDefined();
  });

  it('日度档案万一关联了它：撤销只断开关联，档案留着', async () => {
    const id = await write(ok);
    const [node] = await nodesOf();
    const c1 = (await DB.getCharacter('c1'))!;
    await DB.saveCharacter({ ...c1, memories: [{ id: 'linked', date: '2026-12-01', summary: '用户自己的档案', mood: 'palace', palaceMemoryId: node.id }] });
    await expect(undoCustomAppWrite(id)).resolves.toEqual({ ok: true });
    expect(await nodesOf()).toEqual([]);
    expect((await DB.getCharacter('c1'))!.memories).toEqual([{ id: 'linked', date: '2026-12-01', summary: '用户自己的档案', mood: 'palace' }]);
  });
});
