import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CUSTOM_APP_RUNNING_KEY, clearCustomAppRunning, markCustomAppRunning, takeCustomAppRunning } from './running';
import { isSharedSpaceKey } from '../userSpaces';
import { privateLocalExcluded } from '../userSpaceBackup';
import { canMigrateLocalKey } from '../independentUserRemap';

beforeEach(() => localStorage.clear());

// 测试跑在 Node 里，自带符合规范的 navigator.locks；这一组藏掉它，测没有 Web Locks 时只看标记的行为。
describe('自定义 App 的运行中标记（没有 Web Locks 的环境）', () => {
  beforeEach(() => { Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true }); });
  afterEach(() => { delete (navigator as any).locks; });

  it('写入后能读出，读一次就清掉', async () => {
    markCustomAppRunning({ id: 'demo.app', name: '小明的计数器' });
    expect(await takeCustomAppRunning()).toEqual({ id: 'demo.app', name: '小明的计数器' });
    expect(localStorage.getItem(CUSTOM_APP_RUNNING_KEY)).toBeNull();
    expect(await takeCustomAppRunning()).toBeNull();
  });

  it('正常退出清掉后，下次启动读不到', async () => {
    markCustomAppRunning({ id: 'demo.app', name: '计数器' });
    clearCustomAppRunning();
    expect(await takeCustomAppRunning()).toBeNull();
  });

  it('只记 id 和名字', () => {
    markCustomAppRunning({ id: 'demo.app', name: '计数器', code: 'x'.repeat(10) } as any);
    expect(JSON.parse(localStorage.getItem(CUSTOM_APP_RUNNING_KEY)!)).toEqual({ id: 'demo.app', name: '计数器' });
  });

  it('内容是垃圾时当作没有，并且清掉', async () => {
    for (const junk of ['not json', 'null', '42', '"demo"', '[]', '{"id":1,"name":"x"}', '{"id":"","name":"x"}', '{"id":"a"}']) {
      localStorage.setItem(CUSTOM_APP_RUNNING_KEY, junk);
      expect(await takeCustomAppRunning()).toBeNull();
      expect(localStorage.getItem(CUSTOM_APP_RUNNING_KEY)).toBeNull();
    }
  });

  it('是设备状态：各用户空间共用、不进备份、不随迁入独立用户', () => {
    expect(isSharedSpaceKey(CUSTOM_APP_RUNNING_KEY)).toBe(true);
    expect(privateLocalExcluded(CUSTOM_APP_RUNNING_KEY)).toBe(true);
    expect(canMigrateLocalKey(CUSTOM_APP_RUNNING_KEY)).toBe(false);
  });
});


// 每个页面有自己的一份模块状态，共用 localStorage 和同一个锁管理器（Node 自带的 navigator.locks）。
async function openPage(): Promise<typeof import('./running')> {
  vi.resetModules();
  return import('./running');
}
const heldLocks = async () => (await navigator.locks.query()).held ?? [];
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('同一站点开着多个页面', () => {
  it('别的页面正开着 App 时，新页面启动不取走它的标记、不提示', async () => {
    const pageA = await openPage();
    pageA.markCustomAppRunning({ id: 'demo.app', name: '小明的计数器' });
    await settle();

    const pageB = await openPage();
    expect(await pageB.takeCustomAppRunning()).toBeNull();
    expect(localStorage.getItem(CUSTOM_APP_RUNNING_KEY)).not.toBeNull();
    expect(await heldLocks()).toHaveLength(1);

    pageA.clearCustomAppRunning();
    await settle();
    expect(await heldLocks()).toHaveLength(0);
    expect(localStorage.getItem(CUSTOM_APP_RUNNING_KEY)).toBeNull();
  });

  it('没有页面在跑时留下的标记（上次崩了，锁已被浏览器放掉）照常取走并提示', async () => {
    localStorage.setItem(CUSTOM_APP_RUNNING_KEY, JSON.stringify({ id: 'demo.app', name: '计数器' }));
    const page = await openPage();
    expect(await page.takeCustomAppRunning()).toEqual({ id: 'demo.app', name: '计数器' });
    expect(localStorage.getItem(CUSTOM_APP_RUNNING_KEY)).toBeNull();
  });

  it('切到后台清标记时放锁，回到前台重新拿；重复标记不重复拿锁', async () => {
    const page = await openPage();
    page.markCustomAppRunning({ id: 'demo.app', name: '计数器' });
    page.markCustomAppRunning({ id: 'demo.app', name: '计数器' });
    await settle();
    expect(await heldLocks()).toHaveLength(1);
    page.clearCustomAppRunning();
    page.clearCustomAppRunning();
    await settle();
    expect(await heldLocks()).toHaveLength(0);
    page.markCustomAppRunning({ id: 'demo.app', name: '计数器' });
    await settle();
    expect(await heldLocks()).toHaveLength(1);
    page.clearCustomAppRunning();
    await settle();
  });

  it('等锁期间本页又打开了别的 App，新写的那笔标记不被清掉', async () => {
    localStorage.setItem(CUSTOM_APP_RUNNING_KEY, JSON.stringify({ id: 'old.app', name: '上次的' }));
    const page = await openPage();
    const taking = page.takeCustomAppRunning();
    localStorage.setItem(CUSTOM_APP_RUNNING_KEY, JSON.stringify({ id: 'new.app', name: '刚打开的' }));
    expect(await taking).toEqual({ id: 'old.app', name: '上次的' });
    expect(JSON.parse(localStorage.getItem(CUSTOM_APP_RUNNING_KEY)!)).toEqual({ id: 'new.app', name: '刚打开的' });
  });
});
