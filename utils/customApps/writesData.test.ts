// @vitest-environment jsdom
// 私聊之外的六个写入目标：世界书（两种）、日度记忆、银行、生活记录、纪念日；记忆宫殿在 writesPalace.test.ts。走真的主库，从宿主接口一路写到库里再撤销。
// 规则见 docs/custom-apps.md「写入」：App 只给内容，其余字段由宿主填；确认框里列的每一项就是写进去的每一项。
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

vi.mock('../amsgStateSync', () => ({ markAmsgStateDirty: vi.fn() }));

import { DB } from '../db';
import { addLocalDays, getLocalDateKey } from '../localDate';
import { isReplacedByForceArchive } from '../memoryArchiveIndex';
import { mergePalaceFragmentsIntoMemories } from '../memoryPalace/pipeline';
import { mergeMountedWorldbooks, toMountedWorldbook } from '../worldbook';
import type { Anniversary, BankTransaction, CharacterProfile, LifeRecord, MemoryFragment, Worldbook } from '../../types';
import { createCustomAppHost, type CustomAppWriteConfirm, type CustomAppWriteRequest } from './hostApi';
import { checkCustomAppWrite, CUSTOM_APP_DATA_CHANGED_EVENT, executeCustomAppWrite, listOwnWorldbookEntries, undoCustomAppWrite, type CustomAppDataChange } from './writes';
import { CUSTOM_APP_MEMORY_MOOD, type CustomAppManifest, type CustomAppWritePurpose } from './types';
import { WRITE_TARGET_RULES } from './writeTargets';

const app = { id: 'demo.writer', name: '写字板' };
const purposes: CustomAppWritePurpose[] = [
  { id: 'wb', label: '存设定', target: 'worldbook.entry', trigger: 'user' },
  { id: 'mem', label: '记一笔回忆', target: 'memory.daily', trigger: 'user' },
  { id: 'bank', label: '记账', target: 'bank.transaction', trigger: 'user' },
  { id: 'life', label: '打卡', target: 'life.record', trigger: 'user' },
  { id: 'anni', label: '记纪念日', target: 'calendar.anniversary', trigger: 'user' },
  { id: 'wbc', label: '存设定并挂上', target: 'worldbook.character', trigger: 'user' },
];
const manifest: CustomAppManifest = {
  id: app.id, name: app.name, version: '1', author: '小明', description: '', api: 1,
  permissions: ['characters', 'write'], modelPurposes: [], writePurposes: purposes,
};
const zw = String.fromCodePoint(0x200b);
const today = getLocalDateKey();
const yesterday = addLocalDays(today, -1);
const tomorrow = addLocalDays(today, 1);

let confirmWrite: ReturnType<typeof vi.fn<(request: CustomAppWriteConfirm) => Promise<'allow'>>>;
let taps = 0;
let changes: CustomAppDataChange[] = [];
let contractEvents = 0;
const onChange = (event: Event) => changes.push((event as CustomEvent<CustomAppDataChange>).detail);
const onContract = () => { contractEvents++; };

const host = () => createCustomAppHost({
  manifest, source: 'file', grants: { characters: ['c1'] }, saveGrants: async () => {},
  storage: { call: vi.fn() },
  data: { checkWrite: checkCustomAppWrite, write: (request: CustomAppWriteRequest) => executeCustomAppWrite(app, request) } as any,
  ui: { confirmWrite } as any,
  usage: { get: () => ({ auto: 0, user: 0 }), add: () => {} },
});
const write = async (purposeId: string, data: Record<string, unknown>) =>
  ((await host().call('write', [purposeId, data], { tap: false, taps: ++taps })) as { id: string }).id;
/** 每种不合规的内容都报 invalid_argument，确认框一次都没弹。 */
const expectRejected = async (purposeId: string, inputs: Record<string, unknown>[], code = 'invalid_argument') => {
  for (const data of inputs) await expect(write(purposeId, data), JSON.stringify(data)).rejects.toThrow(code);
  expect(confirmWrite).not.toHaveBeenCalled();
};
const shownText = () => confirmWrite.mock.calls.at(-1)![0].items[0].text;
const origin = (purposeId: string, writeId: string) => ({ appId: app.id, purposeId, writeId });

const palace: MemoryFragment = { id: 'm-palace', date: yesterday, summary: '- 一起看了电影', mood: 'palace' };
const archive: MemoryFragment = { id: 'm-archive', date: yesterday, summary: '旧的强制归档', mood: 'archive' };
const other: MemoryFragment = { id: 'm-other', date: yesterday, summary: '交换日记', mood: 'diary' };

beforeEach(async () => {
  confirmWrite = vi.fn(async () => 'allow' as const);
  changes = [];
  contractEvents = 0;
  window.addEventListener(CUSTOM_APP_DATA_CHANGED_EVENT, onChange);
  window.addEventListener('time-contract-changed', onContract);
  await DB.saveCharacter({ id: 'c1', name: '角色甲', avatar: '', description: '', systemPrompt: '', memories: [palace, archive, other] } as any);
  await DB.saveCharacter({ id: 'c2', name: '角色乙', avatar: '', description: '', systemPrompt: '', memories: [] } as any);
  await DB.saveUserProfile({ name: '小明', avatar: '', bio: '' });
});

afterEach(async () => {
  window.removeEventListener(CUSTOM_APP_DATA_CHANGED_EVENT, onChange);
  window.removeEventListener('time-contract-changed', onContract);
  await DB.mutateWorldbooks((await DB.getAllWorldbooks()).map((book) => book.id), null);
  for (const tx of await DB.getAllTransactions()) await DB.deleteTransaction(tx.id);
  for (const record of await DB.getAllLifeRecords()) await DB.deleteLifeRecord(record.id);
  for (const anniversary of await DB.getAllAnniversaries()) await DB.deleteAnniversary(anniversary.id);
  await DB.deleteCustomApp(app.id);
});

describe('世界书', () => {
  const existing: Worldbook = {
    id: 'wb-old', title: '旧条目', content: '旧设定', category: '设定集', group: '大组', bookDisabled: true,
    constant: true, createdAt: 1, updatedAt: 1,
  };
  beforeEach(async () => {
    await DB.saveWorldbook(existing);
    const c1 = (await DB.getCharacter('c1'))!;
    await DB.saveCharacter({ ...c1, mountedWorldbooks: [{ id: existing.id, title: existing.title, content: existing.content, category: existing.category }] });
  });

  it('不合规的内容被拒，不弹确认', async () => {
    const ok = { book: '设定集', title: '标题', content: '正文' };
    await expectRejected('wb', [
      { ...ok, book: undefined }, { ...ok, book: ' ' }, { ...ok, book: '两\n行' },
      { ...ok, title: zw }, { ...ok, title: '标\n题' }, { ...ok, title: 3 },
      { ...ok, content: '' }, { ...ok, content: ` ${zw} ` }, { ...ok, content: ['正文'] },
      { ...ok, keywords: '甲' }, { ...ok, keywords: ['甲,乙'] }, { ...ok, keywords: ['甲，乙'] }, { ...ok, keywords: [''] }, { ...ok, keywords: ['甲\n乙'] }, { ...ok, keywords: [1] },
    ]);
  });

  it('确认框列的每一项就是写进去的；沿用那本书的分组和整本开关，不挂给任何角色；App 夹带的字段进不了库', async () => {
    const id = await write('wb', {
      book: '设定集', title: ` 新${zw}条目 `, keywords: ['甲', `乙${zw}`], content: `第一行${zw}\n第二行`,
      id: 'wb-evil', group: '别的组', bookDisabled: false, disable: true, constant: true, scenes: [], position: 4, order: -1,
      createdAt: 1, initiatedBy: { appId: 'other' }, category: '别的书',
    });
    const created = (await DB.getAllWorldbooks()).find((book) => book.id !== existing.id)!;
    expect(created.id).not.toBe('wb-evil');
    expect(shownText()).toBe(`书名：${created.category}\n标题：${created.title}\n关键词：${created.key!.join('，')}\n正文：\n${created.content}`);
    expect(created).toMatchObject({
      category: '设定集', title: '新条目', key: ['甲', '乙'], content: '第一行\n第二行',
      group: '大组', bookDisabled: true, disable: false, constant: false, position: 1, order: 100,
      initiatedBy: origin('wb', id),
    });
    expect(created.scenes).toBeUndefined();
    expect(created.createdAt).toBeGreaterThan(1);
    expect((await DB.getCharacter('c1'))!.mountedWorldbooks!.map((book) => book.id)).toEqual([existing.id]);
    expect((await DB.getCustomAppWrite(id))!.effects).toEqual([{ kind: 'worldbook', id: created.id }]);
    expect(changes).toEqual([{ kind: 'worldbook.added', book: created }]);
  });

  it('没给关键词就常驻', async () => {
    await write('wb', { book: '新书', title: '规则', content: '正文' });
    const created = (await DB.getAllWorldbooks()).find((book) => book.id !== existing.id)!;
    expect(shownText()).toBe('书名：新书\n标题：规则\n关键词：无（常驻）\n正文：\n正文');
    expect(created).toMatchObject({ category: '新书', key: [], constant: true });
    expect(created.group).toBeUndefined();
    expect(created.bookDisabled).toBeUndefined();
  });

  it('撤销删掉这一条，同一个事务里从挂载了它的角色身上去掉；同一本书里别的条目和挂载还在', async () => {
    const id = await write('wb', { book: '设定集', title: '新条目', content: '正文' });
    const created = (await DB.getAllWorldbooks()).find((book) => book.id !== existing.id)!;
    // 用户后来把它挂给了角色
    const c1 = (await DB.getCharacter('c1'))!;
    await DB.saveCharacter({ ...c1, mountedWorldbooks: [...c1.mountedWorldbooks!, { id: created.id, title: created.title, content: created.content, category: created.category }] });
    changes = [];
    await expect(undoCustomAppWrite(id)).resolves.toEqual({ ok: true });
    expect((await DB.getAllWorldbooks()).map((book) => book.id)).toEqual([existing.id]);
    const after = (await DB.getCharacter('c1'))!;
    expect(after.mountedWorldbooks!.map((book) => book.id)).toEqual([existing.id]);
    expect(changes).toEqual([{ kind: 'worldbook.removed', id: created.id, characters: [expect.objectContaining({ id: 'c1', mountedWorldbooks: after.mountedWorldbooks })] }]);
  });

  it('worldbook.mine 列出自己写过、还在的条目，旧的在前，按库里现在的内容；撤销了、被用户删了的不列，别人写的和用户自己建的不列', async () => {
    // 写入记录按时间排，同一毫秒里写的分不出先后
    let clock = Date.now();
    const now = vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1000));
    onTestFinished(() => now.mockRestore());
    const first = await write('wb', { book: '设定集', title: '一', keywords: ['甲'], content: '第一条' });
    const second = await write('wb', { book: '新书', title: '二', content: '第二条' });
    const third = await write('wb', { book: '新书', title: '三', content: '第三条' });
    // 别的 App 写的
    await executeCustomAppWrite({ id: 'other.app', name: '别人' }, { purpose: purposes[0], text: '', fields: { book: '新书', title: '别人的', keywords: '', content: '别人的' }, asked: true });
    expect(await listOwnWorldbookEntries(app.id)).toEqual([
      { writeId: first, book: '设定集', title: '一', keywords: ['甲'], content: '第一条' },
      { writeId: second, book: '新书', title: '二', keywords: [], content: '第二条' },
      { writeId: third, book: '新书', title: '三', keywords: [], content: '第三条' },
    ]);
    const books = await DB.getAllWorldbooks();
    const byTitle = (title: string) => books.find((book) => book.title === title)!;
    // 用户改了第一条、删了第二条，撤销了第三条
    await DB.saveWorldbook({ ...byTitle('一'), content: '用户改过', key: ['乙'] });
    await DB.mutateWorldbooks([byTitle('二').id], null);
    await undoCustomAppWrite(third);
    expect(await listOwnWorldbookEntries(app.id)).toEqual([{ writeId: first, book: '设定集', title: '一', keywords: ['乙'], content: '用户改过' }]);
    await DB.deleteCustomApp('other.app');
  });
});

describe('世界书条目并挂给角色', () => {
  const existing: Worldbook = { id: 'wb-old', title: '旧条目', content: '旧设定', category: '设定集', constant: true, createdAt: 1, updatedAt: 1 };
  const ok = { character: 'c1', book: '设定集', title: '新条目', content: '正文' };
  const mountedIds = async (charId: string) => ((await DB.getCharacter(charId))!.mountedWorldbooks || []).map((book) => book.id);
  const created = async () => (await DB.getAllWorldbooks()).find((book) => book.id !== existing.id)!;
  beforeEach(async () => {
    await DB.saveWorldbook(existing);
    const c1 = (await DB.getCharacter('c1'))!;
    await DB.saveCharacter({ ...c1, mountedWorldbooks: [toMountedWorldbook(existing)] });
  });

  it('内容规则同 worldbook.entry；角色必填、只认挑给它的', async () => {
    await expectRejected('wbc', [
      { ...ok, title: '标\n题' }, { ...ok, content: zw }, { ...ok, keywords: ['甲,乙'] }, { ...ok, book: undefined }, { ...ok, character: undefined },
    ]);
    await expectRejected('wbc', [{ ...ok, character: 'c2' }], 'character_not_granted');
  });

  it('确认框写明挂给谁；条目用编辑页新建词条的默认值、全部场景，和角色的挂载副本一起写进库', async () => {
    const id = await write('wbc', { ...ok, keywords: ['甲'], scenes: [], disable: true, constant: true });
    const book = await created();
    const request = confirmWrite.mock.calls.at(-1)![0];
    expect(request).toMatchObject({ items: [{ characterId: 'c1', text: '书名：设定集\n标题：新条目\n关键词：甲\n正文：\n正文' }] });
    expect(WRITE_TARGET_RULES['worldbook.character'].describe(request.purpose, '角色甲')).toBe('在世界书中新增一个条目并挂载至「角色甲」，之后的对话和记忆整理均会包含该条目');
    expect(book).toMatchObject({ category: '设定集', title: '新条目', key: ['甲'], disable: false, constant: false, position: 1, order: 100, initiatedBy: origin('wbc', id) });
    expect(book.scenes).toBeUndefined();
    const c1 = (await DB.getCharacter('c1'))!;
    // 挂在原有挂载后面，副本就是库里这一条
    expect(c1.mountedWorldbooks).toEqual([toMountedWorldbook(existing), toMountedWorldbook(book)]);
    expect(await mountedIds('c2')).toEqual([]);
    expect((await DB.getCustomAppWrite(id))!.effects).toEqual([{ kind: 'worldbook', id: book.id }]);
    expect(changes).toEqual([{ kind: 'worldbook.added', book, characters: [c1] }]);
  });

  it('确认框挂着的时候角色被删了：条目和挂载都不写，不记账', async () => {
    const request: CustomAppWriteRequest = { purpose: purposes[5], characterId: 'c1', text: '', fields: { book: '设定集', title: '新条目', keywords: '', content: '正文' }, asked: true };
    await DB.deleteCharacter('c1');
    await expect(executeCustomAppWrite(app, request)).rejects.toThrow('character_not_granted');
    expect((await DB.getAllWorldbooks()).map((book) => book.id)).toEqual([existing.id]);
    expect(await DB.getCustomAppWrites(app.id)).toEqual([]);
  });

  it('写入前读到内存里的旧角色，并上事件带来的挂载后整份存回去，挂载还在、内存里的改动也在', async () => {
    // 内存里的角色列表是写入之前读的，之后用户在别处改了名字，还没存
    const inMemory: CharacterProfile[] = [{ ...(await DB.getCharacter('c1'))!, name: '改过的名字' }, (await DB.getCharacter('c2'))!];
    await write('wbc', ok);
    const book = await created();
    const change = changes.find((item) => item.kind === 'worldbook.added') as Extract<CustomAppDataChange, { kind: 'worldbook.added' }>;
    const merged = mergeMountedWorldbooks(inMemory, change.characters!);
    expect(merged[1]).toBe(inMemory[1]);
    // OSContext 之后任何一次 updateCharacter 都是把内存里的这一份整份存回去
    await DB.saveCharacter(merged[0]);
    const c1 = (await DB.getCharacter('c1'))!;
    expect(c1.name).toBe('改过的名字');
    expect(c1.mountedWorldbooks!.map((item) => item.id)).toEqual([existing.id, book.id]);
    // 对照：不并挂载直接把旧对象存回去，挂载就被盖掉了
    await DB.saveCharacter(inMemory[0]);
    expect(await mountedIds('c1')).toEqual([existing.id]);
  });

  it('撤销删掉这一条，连同它在各角色上的挂载；别的挂载还在', async () => {
    const id = await write('wbc', ok);
    const book = await created();
    // 用户后来又把它挂给了别的角色
    const c2 = (await DB.getCharacter('c2'))!;
    await DB.saveCharacter({ ...c2, mountedWorldbooks: [toMountedWorldbook(book)] });
    await expect(undoCustomAppWrite(id)).resolves.toEqual({ ok: true });
    expect((await DB.getAllWorldbooks()).map((item) => item.id)).toEqual([existing.id]);
    expect(await mountedIds('c1')).toEqual([existing.id]);
    expect(await mountedIds('c2')).toEqual([]);
  });

  it('worldbook.mine 也列出这种目标写的条目', async () => {
    const id = await write('wbc', { ...ok, keywords: ['甲'] });
    expect(await listOwnWorldbookEntries(app.id)).toEqual([{ writeId: id, book: '设定集', title: '新条目', keywords: ['甲'], content: '正文' }]);
  });
});

describe('日度记忆', () => {
  const memoriesOf = async (charId: string) => (await DB.getCharacter(charId))!.memories || [];

  it('不合规的内容、没挑给它的角色被拒，不弹确认', async () => {
    const ok = { character: 'c1', content: '正文' };
    await expectRejected('mem', [
      { ...ok, content: '' }, { ...ok, content: zw }, { ...ok, content: 1 },
      { ...ok, date: '2026-13-01' }, { ...ok, date: '2026/12/01' }, { ...ok, date: '2026-02-30' }, { ...ok, date: tomorrow }, { ...ok, date: 20261201 },
    ]);
    await expectRejected('mem', [{ ...ok, character: 'c2' }], 'character_not_granted');
  });

  it('追加一条独有 mood 的记忆；确认框列的就是写进去的；mood、宫殿关联这些 App 给不了', async () => {
    const id = await write('mem', {
      character: 'c1', date: yesterday, content: `一起${zw}散步\n- 看到了猫`,
      mood: 'palace', palaceMemoryId: 'node-1', id: 'm-palace', summary: '别的', initiatedBy: { appId: 'other' },
    });
    const memories = await memoriesOf('c1');
    const added = memories.find((memory) => memory.initiatedBy)!;
    expect(memories.map((memory) => memory.id)).toEqual(['m-palace', 'm-archive', 'm-other', added.id]);
    expect(shownText()).toBe(`日期：${added.date}\n正文：\n${added.summary}`);
    expect(added).toEqual({ id: added.id, date: yesterday, summary: '一起散步\n- 看到了猫', mood: CUSTOM_APP_MEMORY_MOOD, initiatedBy: origin('mem', id) });
    expect((await DB.getCustomAppWrite(id))!.effects).toEqual([{ kind: 'memory', id: JSON.stringify(['c1', added.id]) }]);
    expect(changes).toEqual([{ kind: 'memory.added', charId: 'c1', memory: added }]);
  });

  it('挑过的角色后来被删了：character_not_granted，不弹确认，不留写入记录', async () => {
    await DB.deleteCharacter('c1');
    await expect(write('mem', { character: 'c1', content: '正文' })).rejects.toThrow('character_not_granted');
    expect(confirmWrite).not.toHaveBeenCalled();
    expect(await DB.getCustomAppWrites(app.id)).toEqual([]);
  });

  it('没给日期就是今天', async () => {
    await write('mem', { character: 'c1', content: '今天的事' });
    expect((await memoriesOf('c1')).find((memory) => memory.initiatedBy)!.date).toBe(today);
  });

  it('自动归档不合并它，强制归档不删它', async () => {
    await write('mem', { character: 'c1', date: yesterday, content: 'App 写的' });
    const memories = await memoriesOf('c1');
    const added = memories.find((memory) => memory.initiatedBy)!;
    // 同一天自动归档又整理出一条
    const merged = mergePalaceFragmentsIntoMemories(memories, [{ id: 'm-palace-2', date: yesterday, summary: '- 又聊了很久', mood: 'palace' }]);
    expect(merged.find((memory) => memory.id === added.id)).toEqual(added);
    expect(merged.find((memory) => memory.id === 'm-palace')!.summary).toBe('- 一起看了电影\n- 又聊了很久');
    // 同一天强制归档替换旧条目
    const kept = memories.filter((memory) => !isReplacedByForceArchive(memory, yesterday));
    expect(kept.map((memory) => memory.id)).toEqual(['m-palace', 'm-other', added.id]);
  });

  it('撤销只删这一条，同一天别的记忆还在', async () => {
    const id = await write('mem', { character: 'c1', date: yesterday, content: 'App 写的' });
    const added = (await memoriesOf('c1')).find((memory) => memory.initiatedBy)!;
    changes = [];
    await expect(undoCustomAppWrite(id)).resolves.toEqual({ ok: true });
    expect(await memoriesOf('c1')).toEqual([palace, archive, other]);
    expect(changes).toEqual([{ kind: 'memory.removed', charId: 'c1', memoryId: added.id }]);
  });
});

describe('银行', () => {
  const ok = { amount: 12.5, type: 'expense', note: '奶茶' };

  it('不合规的金额、类型、备注、日期被拒，不弹确认', async () => {
    await expectRejected('bank', [
      { ...ok, amount: 0 }, { ...ok, amount: -3 }, { ...ok, amount: 1.234 }, { ...ok, amount: Number.NaN }, { ...ok, amount: Number.POSITIVE_INFINITY },
      { ...ok, amount: '12' }, { ...ok, amount: 1e21 }, { ...ok, amount: undefined },
      { ...ok, type: 'refund' }, { ...ok, type: undefined },
      { ...ok, note: '' }, { ...ok, note: '两\n行' }, { ...ok, note: undefined },
      { ...ok, date: tomorrow }, { ...ok, date: 'yesterday' },
    ]);
  });

  it('确认框列的就是写进去的；分类、时间、编号由宿主填', async () => {
    const id = await write('bank', { ...ok, note: ` 奶${zw}茶 `, date: yesterday, id: 'tx-evil', category: 'food', timestamp: 1, dateStr: '2000-01-01', initiatedBy: { appId: 'other' } });
    const [tx] = await DB.getAllTransactions();
    expect(shownText()).toBe(`类型：支出\n金额：${tx.amount}\n备注：${tx.note}\n日期：${tx.dateStr}`);
    expect(tx).toEqual({ id: tx.id, type: 'expense', amount: 12.5, category: 'general', note: '奶茶', timestamp: expect.any(Number), dateStr: yesterday, initiatedBy: origin('bank', id) });
    expect(tx.id).not.toBe('tx-evil');
    expect(tx.timestamp).toBeGreaterThan(1);
    expect((await DB.getCustomAppWrite(id))!.effects).toEqual([{ kind: 'bank_transaction', id: tx.id }]);
    expect(changes).toEqual([{ kind: 'bank' }]);
  });

  it('收入；没给日期就是今天', async () => {
    await write('bank', { amount: 100, type: 'income', note: '工资' });
    expect(shownText()).toBe(`类型：收入\n金额：100\n备注：工资\n日期：${today}`);
    expect((await DB.getAllTransactions())[0]).toMatchObject({ type: 'income', amount: 100, dateStr: today });
  });

  it('撤销只删这一笔', async () => {
    const mine: BankTransaction = { id: 'tx-mine', type: 'expense', amount: 3, category: 'general', note: '自己记的', timestamp: 1, dateStr: today };
    await DB.saveTransaction(mine);
    const id = await write('bank', ok);
    changes = [];
    await expect(undoCustomAppWrite(id)).resolves.toEqual({ ok: true });
    expect(await DB.getAllTransactions()).toEqual([mine]);
    expect(changes).toEqual([{ kind: 'bank' }]);
  });
});

describe('生活记录', () => {
  it('消费类和其它不收的类别、不合规的内容和日期被拒，不弹确认', async () => {
    const ok = { category: 'diet', content: '燕麦粥' };
    await expectRejected('life', [
      { ...ok, category: 'expense' }, { ...ok, category: 'water' }, { ...ok, category: 'period' }, { ...ok, category: 'todo' }, { ...ok, category: 'custom' },
      { ...ok, category: 'constructor' }, { ...ok, category: '__proto__' }, { ...ok, category: undefined },
      { ...ok, content: '' }, { ...ok, content: '两\n行' }, { ...ok, content: 1 },
      { ...ok, date: tomorrow }, { ...ok, date: '2026-1-1' },
    ]);
    expect(await DB.getAllTransactions()).toEqual([]);
  });

  it('确认框列的就是写进去的；按用户自己记的算，不连带记账，App 夹带的字段进不了库', async () => {
    const id = await write('life', {
      category: 'diet', content: `燕麦${zw}粥`, date: yesterday,
      id: 'life-evil', module: 'expense', kind: 'expense', payload: { amount: 30 }, recordedBy: 'c1', reviewStatus: 'rejected',
      bankTxId: 'tx-1', pendingFeedback: true, timestamp: 1, initiatedBy: { appId: 'other' },
    });
    const [record] = await DB.getAllLifeRecords();
    expect(shownText()).toBe(`类别：饮食\n内容：${record.payload.text}\n日期：${record.date}`);
    expect(record).toEqual({
      id: record.id, module: 'diet', kind: 'meal', date: yesterday, timestamp: expect.any(Number), payload: { text: '燕麦粥' },
      recordedBy: 'user', reviewStatus: 'confirmed', initiatedBy: origin('life', id),
    });
    expect(record.id).not.toBe('life-evil');
    expect(await DB.getAllTransactions()).toEqual([]);
    expect((await DB.getCustomAppWrite(id))!.effects).toEqual([{ kind: 'life_record', id: record.id }]);
    expect(changes).toEqual([{ kind: 'life' }]);
  });

  it('每种类别写进该类别的字段，同角色代记', async () => {
    const cases: Array<[string, string, string, Partial<LifeRecord>]> = [
      ['exercise', '锻炼', '跑步', { kind: 'session', payload: { activity: '跑步' } }],
      ['sleep', '睡眠', '睡得很好', { kind: 'sleep_log', payload: { note: '睡得很好' } }],
      ['med', '吃药', '维生素', { kind: 'taken', payload: { name: '维生素' } }],
    ];
    for (const [category, label, content, expected] of cases) {
      await write('life', { category, content });
      expect(shownText()).toBe(`类别：${label}\n内容：${content}\n日期：${today}`);
      expect((await DB.getAllLifeRecords()).find((record) => record.module === category)).toMatchObject({ ...expected, date: today });
    }
  });

  it('撤销只删这一条', async () => {
    const mine: LifeRecord = { id: 'life-mine', module: 'diet', kind: 'meal', date: today, timestamp: 1, payload: { text: '自己记的' }, recordedBy: 'user', reviewStatus: 'confirmed' };
    await DB.saveLifeRecord(mine);
    const id = await write('life', { category: 'diet', content: '燕麦粥' });
    changes = [];
    await expect(undoCustomAppWrite(id)).resolves.toEqual({ ok: true });
    expect(await DB.getAllLifeRecords()).toEqual([mine]);
    expect(changes).toEqual([{ kind: 'life' }]);
  });
});

describe('纪念日', () => {
  it('带约定的、不合规的内容、没挑给它的角色被拒，不弹确认', async () => {
    const ok = { character: 'c1', title: '第一次见面', date: '2027-01-01' };
    await expectRejected('anni', [
      { ...ok, appointment: { charId: 'c1', time: '20:00', activity: '吃饭', timeZone: 'Asia/Shanghai' } },
      { ...ok, proposedAppointment: { charId: 'c1', time: '20:00', activity: '吃饭', timeZone: 'Asia/Shanghai' } },
      { ...ok, appointment: null },
      { ...ok, title: '' }, { ...ok, title: '两\n行' },
      { ...ok, date: undefined }, { ...ok, date: '2027-02-30' }, { ...ok, date: '明天' },
    ]);
    await expectRejected('anni', [{ ...ok, character: 'c2' }], 'character_not_granted');
  });

  it('确认框列的就是写进去的；以后的日子也收；日期类型、角色由宿主填', async () => {
    const id = await write('anni', {
      character: 'c1', title: ` 第一次${zw}见面 `, date: '2027-01-01',
      id: 'anni-evil', kind: 'annual', charId: 'c2', coverImage: 'data:image/png;base64,AAAA', aiThought: '编的留言', thoughtMessageId: 1,
      initiatedBy: { appId: 'other' },
    });
    const [record] = await DB.getAllAnniversaries();
    expect(shownText()).toBe(`标题：${record.title}\n日期：${record.date}`);
    expect(record).toEqual({ id: record.id, title: '第一次见面', date: '2027-01-01', kind: 'once', charId: 'c1', initiatedBy: origin('anni', id) } satisfies Anniversary);
    expect(record.id).not.toBe('anni-evil');
    expect((await DB.getCustomAppWrite(id))!.effects).toEqual([{ kind: 'anniversary', id: record.id }]);
    expect(changes).toEqual([{ kind: 'anniversary' }]);
    expect(contractEvents).toBe(1);
  });

  it('挑过的角色后来被删了：character_not_granted，不弹确认，不留没有主人的纪念日', async () => {
    await DB.deleteCharacter('c1');
    await expectRejected('anni', [{ character: 'c1', title: '第一次见面', date: '2027-01-01' }], 'character_not_granted');
    expect(await DB.getAllAnniversaries()).toEqual([]);
    expect(await DB.getCustomAppWrites(app.id)).toEqual([]);
  });

  it('确认框挂着的时候角色被删了：写库前再查一次，照样拒', async () => {
    const request = { purpose: purposes[4], characterId: 'c1', text: '标题：见面\n日期：2027-01-01', fields: { title: '见面', date: '2027-01-01' }, asked: true };
    await DB.deleteCharacter('c1');
    await expect(executeCustomAppWrite(app, request)).rejects.toThrow('character_not_granted');
    expect(await DB.getAllAnniversaries()).toEqual([]);
  });

  it('撤销只删这一个', async () => {
    const mine: Anniversary = { id: 'anni-mine', title: '自己记的', date: today, charId: 'c1' };
    await DB.saveAnniversary(mine);
    const id = await write('anni', { character: 'c1', title: '第一次见面', date: '2027-01-01' });
    changes = [];
    contractEvents = 0;
    await expect(undoCustomAppWrite(id)).resolves.toEqual({ ok: true });
    expect(await DB.getAllAnniversaries()).toEqual([mine]);
    expect(changes).toEqual([{ kind: 'anniversary' }]);
    expect(contractEvents).toBe(1);
  });
});
