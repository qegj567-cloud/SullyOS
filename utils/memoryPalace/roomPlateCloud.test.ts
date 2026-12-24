// 旧格式的门牌整理结果（plate-consolidate）落地：升级前交出去、还没取回的那些。交任务和代跑版的落地见 plateQueue.test.ts。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const settle = vi.hoisted(() => vi.fn());
vi.mock('../apiCallLog', async importOriginal => ({ ...await importOriginal<typeof import('../apiCallLog')>(), settleCloudApiCall: settle }));

import { buildPlateConsolidateResult } from '../amsgPlateJob';
import { dispatchAmsgResult } from '../amsgResults';
import { DB } from '../db';
import { RoomPlateDB, mutatePlate } from './db';
import { applyPlateConsolidateResult } from './roomPlateCloud';

const startedAt = Date.now() - 60 * 60_000;
const DAY = 24 * 60 * 60_000;
let seq = 0;
let charId = '';
const result = (over: Record<string, unknown> = {}) => ({
  ...buildPlateConsolidateResult({
    jobId: `job-${charId}`, charId, snapshotAt: startedAt,
    items: [{ room: 'user_room', text: '搬家后的新居住信息', basedOn: 'U0' }],
    rooms: [{ room: 'user_room', entries: [], entryIds: ['e1'] }],
    usage: { promptTokens: 10, completionTokens: 5 },
  }),
  ...over,
});
const plate = async () => (await RoomPlateDB.get(charId, 'user_room'))!;
const texts = async () => (await plate()).entries.map((entry) => entry.text);
/** 门牌上原有的一条，updatedAt 是它最近一次改写的时刻 */
const seedPlate = (updatedAt: number) => mutatePlate(charId, 'user_room', (p) => ({
  ...p, entries: [{ id: 'e1', text: '旧居住信息', firstLearnedAt: 1, updatedAt, sourceCount: 1 }],
}));

beforeEach(async () => {
  localStorage.clear();
  settle.mockClear();
  charId = `legacy-plate-${seq++}`;
  for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
  vi.stubGlobal('window', { dispatchEvent: () => true, addEventListener() {}, removeEventListener() {} });
  await DB.saveCharacter({ id: charId, name: '小满', memories: [], memoryPalaceEnabled: true } as any);
  await seedPlate(startedAt - 10_000);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('升级前交出去的照常合并，用结果带回的快照时刻；调用记录收尾', async () => {
  expect(await dispatchAmsgResult(result())).toBe(true);
  expect(await texts()).toEqual(['搬家后的新居住信息']);
  expect(settle).toHaveBeenCalledWith(expect.objectContaining({ id: expect.stringContaining(`job-${charId}`), ok: true, promptTokens: 10, completionTokens: 5 }));
});

it('重放只销账：不再合并，「印证 N 次」不虚增', async () => {
  for (let i = 0; i < 2; i++) expect(await applyPlateConsolidateResult(result())).toBe(true);
  expect((await plate()).entries[0].sourceCount).toBe(2);
  expect(settle).toHaveBeenCalledTimes(1);
});

it('快照之后本地改过的留本地那份；结果没带快照时刻时，有过改动痕迹的一律留本地', async () => {
  await seedPlate(startedAt + 10_000);
  await applyPlateConsolidateResult(result());
  expect(await texts()).toEqual(['旧居住信息']);

  await seedPlate(startedAt - 10_000);
  await applyPlateConsolidateResult(result({ jobId: 'no-snapshot', snapshotAt: undefined }));
  expect(await texts()).toEqual(['旧居住信息']);
});

describe('不能用的丢弃，销账，调用记录记失败', () => {
  const expectDropped = async (payload: unknown, context?: { createdAt: number }) => {
    expect(await applyPlateConsolidateResult(payload, context)).toBe(true);
    expect(settle).toHaveBeenCalledWith(expect.objectContaining({ ok: false }));
  };

  it('躺了超过一周；一周之内的照常落地', async () => {
    await expectDropped(result(), { createdAt: Date.now() - 8 * DAY });
    expect(await texts()).toEqual(['旧居住信息']);
    await applyPlateConsolidateResult(result({ jobId: 'fresh' }), { createdAt: Date.now() - 2 * DAY });
    expect(await texts()).toEqual(['搬家后的新居住信息']);
  });

  it('没有条目：不当成清空', async () => {
    await expectDropped(result({ items: [] }));
    expect(await texts()).toEqual(['旧居住信息']);
  });

  it('角色已删：不给它重新长出门牌', async () => {
    await DB.deleteCharacter(charId);
    const save = vi.spyOn(RoomPlateDB, 'save');
    await expectDropped(result());
    expect(save).not.toHaveBeenCalled();
  });
});

it('写库出错、角色读不出来：不销账，下次从头再来', async () => {
  vi.spyOn(RoomPlateDB, 'save').mockRejectedValueOnce(new Error('IDB 配额满了'));
  expect(await dispatchAmsgResult(result())).toBe(false);
  vi.spyOn(DB, 'getCharacter').mockRejectedValueOnce(new Error('IDB 打不开'));
  expect(await dispatchAmsgResult(result())).toBe(false);
  expect(settle).not.toHaveBeenCalled();
  expect(await dispatchAmsgResult(result())).toBe(true);
  expect(await texts()).toEqual(['搬家后的新居住信息']);
});
