// 普通同步「没变就不重传」的咽喉：分几趟发是它自己的事，上层拿到的必须和一次写完同形。
// 命中 / 没命中的整条链路见 worker/amsg/src/transferReduction.e2e.test.ts。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReiClient, hashStateValue } from '@rei-standard/amsg-client';

const saveGlobalConfig = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('./activeMsgStore', () => ({ ActiveMsgStore: { saveGlobalConfig, getGlobalConfig: async () => ({}) } }));

import { putClientStateOrThrow } from './activeMsgClient';
import { packStateValue, resetGzipCompressionStateForTests } from './amsgFirePack';

const BIG = 'x'.repeat(5000);
const entry = (key: string, value: string | null = BIG) => ({ namespace: 'amsg:char:c1', key, value, updatedAt: 100 });
const ENTRIES = [entry('fire_pack'), entry('tool_pack'), entry('limits', '{}')];

/** 分几趟发由真的 SDK 决定，这里只把它发请求的那一步换掉。 */
const makeClient = (replies: unknown[], features: string[] | null = ['client-state-value-hash']) => {
  const calls: any[][] = [];
  const client = new ReiClient({
    baseUrl: 'https://amsg.test', userId: '550e8400-e29b-41d4-a716-446655440000', serverFeatures: features ?? undefined,
  } as any);
  client.putClientState = async (entries: any[]) => {
    calls.push(entries);
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return reply as any;
  };
  return { calls, client };
};
const ok = (data: Record<string, unknown>) => ({ success: true, data });
const required = { namespace: 'amsg:char:c1', key: 'tool_pack' };

beforeEach(() => { saveGlobalConfig.mockClear(); });

describe('client_state 写入：很少变的大条目先发哈希', () => {
  it('只有 tool_pack / tool_config 够大时换成哈希，戳和归属代次原样；命中就一趟', async () => {
    const { client, calls } = makeClient([ok({ upserted: 3, skipped: 0, unchanged: 1 })]);
    await putClientStateOrThrow(client, ENTRIES, '同步');
    expect(calls).toHaveLength(1);
    expect(calls[0].map((e) => [e.key, 'value' in e])).toEqual([['fire_pack', true], ['tool_pack', false], ['limits', true]]);
    expect(calls[0][1]).toMatchObject({
      valueSha256: await hashStateValue(BIG), updatedAt: 100, owner: { type: 'character', id: 'c1' }, ownerGeneration: 0,
    });
  });

  it('不够大的、以及特性位里没有的 Worker，一律发完整内容', async () => {
    const small = makeClient([ok({ upserted: 1, skipped: 0 })]);
    await putClientStateOrThrow(small.client, [entry('tool_pack', 'x'.repeat(4095))], '同步');
    expect(small.calls[0][0].value).toHaveLength(4095);
    for (const features of [null, ['envelope-gzip']]) {
      const { client, calls } = makeClient([ok({ upserted: 3, skipped: 0 })], features);
      await putClientStateOrThrow(client, ENTRIES, '同步');
      expect(calls).toEqual([[expect.objectContaining({ value: BIG }), expect.objectContaining({ value: BIG }), expect.objectContaining({ value: '{}' })]]);
    }
  });

  it('没命中 → 点名的那条换成完整内容，戳不变，刚写过的 fire_pack 不传第二遍；补发被拒照常点名抛出', async () => {
    const { client, calls } = makeClient([
      ok({ upserted: 2, skipped: 0, valueRequired: [required] }),
      ok({ upserted: 2, skipped: 0, unchanged: 1, rejected: [{ index: 1, ...required, code: 'STATE_VALUE_TOO_LARGE', message: '超过单条总上限' }] }),
    ]);
    await expect(putClientStateOrThrow(client, ENTRIES, '同步')).rejects.toThrow(/tool_pack.*超过单条总上限/);
    expect(calls[1]).toEqual([
      expect.objectContaining({ key: 'fire_pack', valueSha256: await hashStateValue(BIG), updatedAt: 100 }),
      expect.objectContaining({ key: 'tool_pack', value: BIG, updatedAt: 100 }),
      expect.objectContaining({ key: 'limits', value: '{}' }),
    ]);
    expect(calls[1][0]).not.toHaveProperty('value');
  });

  it('补发那趟断网 → 整批重来，最后成功不报错', async () => {
    const { client, calls } = makeClient([
      ok({ upserted: 2, skipped: 0, valueRequired: [required] }), new Error('offline'),
      ok({ upserted: 3, skipped: 0, unchanged: 1 }),
    ]);
    await putClientStateOrThrow(client, ENTRIES, '同步');
    expect(calls.map((batch) => batch.length)).toEqual([3, 3, 3]);
  });

  it('Worker 退回旧版、逐条拒掉哈希条目 → 补发完整内容，存着的特性位作废', async () => {
    const { client, calls } = makeClient([
      ok({ upserted: 2, skipped: 0, rejected: [{ index: 1, ...required, code: 'INVALID_STATE_VALUE' }] }),
      ok({ upserted: 3, skipped: 0 }),
      ok({ upserted: 3, skipped: 0 }),
    ]);
    await putClientStateOrThrow(client, ENTRIES, '同步');
    expect(calls[1].map((e) => [e.key, 'value' in e])).toEqual([['fire_pack', true], ['tool_pack', true], ['limits', true]]);
    expect(client.getKnownServerFeatures()).toEqual([]);
    expect(saveGlobalConfig).toHaveBeenCalledWith({ workerFeatures: undefined });
    await putClientStateOrThrow(client, ENTRIES, '同步');
    expect(calls[2].every((e) => 'value' in e)).toBe(true);
  });
});

it('纯 JS 兜底压缩两次压同样的内容，得到同样的字符串（哈希才对得上）', async () => {
  const saved = globalThis.CompressionStream;
  // @ts-expect-error 换成一个必炸的替身，逼它走 fflate
  globalThis.CompressionStream = function Broken() { throw new Error('boom'); };
  resetGzipCompressionStateForTests();
  vi.useFakeTimers({ toFake: ['Date'] });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const json = JSON.stringify({ text: '一段够长的内容'.repeat(400) });
    vi.setSystemTime(1_700_000_000_000);
    const first = await packStateValue(json);
    vi.setSystemTime(1_800_000_000_000);
    expect(first).toMatch(/^gz1:/);
    expect(await packStateValue(json)).toBe(first);
  } finally {
    globalThis.CompressionStream = saved;
    resetGzipCompressionStateForTests();
    vi.useRealTimers();
    warn.mockRestore();
  }
});
