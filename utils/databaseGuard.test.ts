// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import DatabaseGuard from '../components/DatabaseGuard';
import { acknowledgeDatabaseLoss, noteDatabaseCreated, pendingDatabaseLoss, reportDatabaseFailure } from './databaseHealth';

const mocks = vi.hoisted(() => ({
  check: vi.fn(),
  open: vi.fn(),
  rescueExport: vi.fn(),
  shareBlob: vi.fn(),
  track: vi.fn(),
}));
vi.mock('./db', () => ({ openDB: mocks.open }));
vi.mock('./databaseHealth', async importOriginal => ({
  ...await importOriginal<typeof import('./databaseHealth')>(), checkDatabaseReadable: mocks.check,
}));
vi.mock('./databaseRescueExport', () => ({
  exportDamagedDatabaseRescue: mocks.rescueExport,
}));
vi.mock('./shareExport', () => ({
  shareOrDownloadBlob: mocks.shareBlob,
}));
vi.mock('./analytics', () => ({
  trackEvent: mocks.track,
}));
const ios = vi.hoisted(() => ({ on: false }));
vi.mock('./iosPackage', () => ({ get IS_IOS_PACKAGE() { return ios.on; }, get IS_PACKAGED_APP() { return ios.on; }, packageHas: () => !ios.on }));
// 模块载入时就定下的说法，跟着上面的开关走
vi.mock('./platformWording', async original => ({ ...await original<object>(), get HOST() { return ios.on ? '系统' : '浏览器'; } }));

let root: Root | undefined;
let host: HTMLDivElement;
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  host?.remove();
  root = undefined;
  mocks.check.mockReset();
  mocks.rescueExport.mockReset();
  mocks.shareBlob.mockReset();
  mocks.track.mockReset();
  ios.on = false;
  acknowledgeDatabaseLoss();
  vi.unstubAllGlobals();
});

async function mount(child: React.ReactNode, readiness?: Promise<void>) {
  host = document.createElement('div'); document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(React.createElement(DatabaseGuard, { children: child, readiness })));
}

it('does not mount default-seeding/sync providers until storage is readable, including an empty installation', async () => {
  let ready!: () => void;
  mocks.check.mockReturnValue(new Promise<void>(resolve => { ready = resolve; }));
  const mounted = vi.fn();
  function Child() { React.useEffect(() => { mounted(); }, []); return React.createElement('p', null, '桌面'); }
  await mount(React.createElement(Child));
  expect(mounted).not.toHaveBeenCalled();
  expect(host.textContent).toBe('');
  expect(host.querySelector('.database-guard')).toBeNull();
  expect(host.querySelector<HTMLElement>('[data-database-pending]')?.hidden).toBe(true);
  await act(async () => ready());
  expect(mounted).toHaveBeenCalledOnce();
  expect(host.textContent).toBe('桌面');
  expect(host.querySelector('[data-database-pending]')).toBeNull();
});

it('shares the entry check through StrictMode and mounts the desktop without waiting for the SW', async () => {
  let readable!: () => void;
  const readiness = new Promise<void>(resolve => { readable = resolve; });
  host = document.createElement('div'); document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(React.createElement(React.StrictMode, null,
    React.createElement(DatabaseGuard, { readiness, children: React.createElement('p', { 'data-testid': 'desktop' }, '桌面') }))));
  expect(mocks.check).not.toHaveBeenCalled();
  expect(host.querySelector('[data-testid=desktop]')).toBeNull();
  await act(async () => readable());
  expect(host.textContent).toBe('桌面');
  expect(mocks.check).not.toHaveBeenCalled();
});

it('shows actionable index-conflict diagnostics, exposes the rescue export entry on every failure, and does not alter saved settings', async () => {
  localStorage.setItem('os_api_config', 'secret-preserve');
  mocks.check.mockRejectedValue(new DOMException('Index with the same ID already exists', 'UnknownError'));
  const mounted = vi.fn();
  function Child() { mounted(); return null; }
  await mount(React.createElement(Child));
  expect(mounted).not.toHaveBeenCalled();
  expect(host.textContent).toContain('读取失败不代表数据已被清空');
  expect(host.textContent).toContain('内部索引冲突');
  expect(host.textContent).toContain('紧急抢救导出备份');
  expect(host.textContent).toContain('生成抢救备份包');
  expect(host.textContent).not.toContain('如果其他页面');
  expect(host.querySelector('textarea')!.value).toContain('UnknownError');
  expect(host.querySelector('textarea')!.value).not.toContain('secret-preserve');
  expect(localStorage.getItem('os_api_config')).toBe('secret-preserve');
});

it('iOS 包里不引去网页更新、清网站数据或换浏览器，网页版保留检查网页更新入口', async () => {
  mocks.check.mockRejectedValue(new DOMException('Index with the same ID already exists', 'UnknownError'));
  await mount(null);
  expect(host.querySelector('a[href$="recover.html"]')).not.toBeNull();
  await act(async () => root!.unmount()); host.remove(); root = undefined;
  ios.on = true;
  await mount(null);
  expect(host.textContent).toContain('读取失败不代表数据已被清空');
  expect(host.querySelector('a[href$="recover.html"]')).toBeNull();
  const guidance = [...host.querySelectorAll('p, li, a')].map(item => item.textContent).join('\n');
  expect(guidance).not.toMatch(/浏览器|网站数据|网页更新|标签页/);
});

it('unmounts the active app after an open failure caught by a background caller', async () => {
  mocks.check.mockResolvedValue(undefined);
  const stopped = vi.fn();
  function Child() { React.useEffect(() => stopped, []); return React.createElement('p', null, '桌面'); }
  await mount(React.createElement(Child));
  await act(async () => reportDatabaseFailure(new Error('Index with the same ID already exists')));
  expect(stopped).toHaveBeenCalledOnce();
  expect(host.querySelector('h1')!.textContent).toBe('暂时无法读取本地数据');
  expect(host.textContent).toContain('生成抢救备份包');
});

it('explains missing-file NotReadableError and runs two-step rescue export + chunked native-safe handover', async () => {
  mocks.check.mockRejectedValue(
    new DOMException('Data lost due to missing file. Affected record should be considered irrecoverable', 'NotReadableError'),
  );
  const fakeBlob = new Blob(['rescue-zip-bytes'], { type: 'application/zip' });
  mocks.rescueExport.mockImplementation(async (onProgress?: (text: string) => void) => {
    onProgress?.('正在读取 默认用户 · messages（120 / 120 条）');
    return {
      blob: fakeBlob,
      fileName: 'Sully_Rescue_Backup_2026-11-28.zip',
      healedCharacters: [],
      placeholderCharacters: [{ spaceId: 'default', spaceName: '默认用户', charId: 'secret-char-id', name: '秘密名字', mode: 'placeholder' }],
      skippedRecords: [{ spaceId: 'default', spaceName: '默认用户', store: 'characters', key: 'secret-char-id', error: 'NotReadableError' }],
      unreadableBlobIds: [],
      missingAssets: [],
      failedSections: [],
      summaryText: '已将本机可读取的全部存档打包完成。有 1 个角色档案因原文件丢失已自动生成同编号占位档案。',
      reportText: 'report',
    };
  });

  await mount(React.createElement('p', null, '桌面'));
  expect(host.textContent).toContain('浏览器报告本地数据文件缺失');

  const generateBtn = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes('生成抢救备份包'))!;
  expect(generateBtn).toBeTruthy();
  await act(async () => { generateBtn.click(); });

  expect(mocks.rescueExport).toHaveBeenCalledOnce();
  expect(host.textContent).toContain('有 1 个角色档案因原文件丢失已自动生成同编号占位档案');
  expect(mocks.track).toHaveBeenCalledWith('导出数据库抢救备份', { 结果: '成功' });

  // First save attempt: user cancels system share -> reported as cancelled, save button stays ready
  mocks.shareBlob.mockResolvedValueOnce('cancelled');
  const saveBtn = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes('保存抢救备份 (.zip)'))!;
  expect(saveBtn).toBeTruthy();
  await act(async () => { saveBtn.click(); });
  expect(mocks.shareBlob).toHaveBeenCalledWith({
    blob: fakeBlob,
    fileName: 'Sully_Rescue_Backup_2026-11-28.zip',
    shareTitle: 'SullyOS 紧急抢救备份',
    nativeChunked: true,
  });
  expect(host.textContent).toContain('已取消保存');
  expect(mocks.track).toHaveBeenCalledWith('保存数据库抢救备份', { 结果: '取消' });

  // Second save attempt: shared via system sheet -> reported as shared, never leaks character IDs or names to analytics
  mocks.shareBlob.mockResolvedValueOnce('shared');
  await act(async () => { saveBtn.click(); });
  expect(host.textContent).toContain('已打开系统分享');
  expect(mocks.track).toHaveBeenCalledWith('保存数据库抢救备份', { 结果: '已分享' });
  mocks.shareBlob.mockResolvedValueOnce('downloaded');
  await act(async () => { saveBtn.click(); });
  expect(mocks.track).toHaveBeenCalledWith('保存数据库抢救备份', { 结果: '已下载' });
  mocks.shareBlob.mockRejectedValueOnce(new Error('secret-char-id'));
  await act(async () => { saveBtn.click(); });
  expect(mocks.track).toHaveBeenCalledWith('保存数据库抢救备份', { 结果: '失败' });
  mocks.rescueExport.mockRejectedValueOnce(new Error('secret-char-id'));
  const regenerate = Array.from(host.querySelectorAll('button')).find(b => b.textContent === '重新生成')!;
  await act(async () => { regenerate.click(); });
  expect(mocks.track).toHaveBeenCalledWith('导出数据库抢救备份', { 结果: '失败' });
  expect(host.textContent).not.toContain('保存抢救备份 (.zip)');
  expect(host.textContent).toContain('生成抢救备份包');
  expect(JSON.stringify(mocks.track.mock.calls)).not.toContain('secret-char-id');
  expect(JSON.stringify(mocks.track.mock.calls)).not.toContain('秘密名字');
});

it('主库被清空重建后先向用户交代，确认后才放行，不把空库当成新装直接进桌面', async () => {
  noteDatabaseCreated('AetherOS_Data', true);
  mocks.check.mockResolvedValue(undefined);
  const reload = vi.fn();
  vi.stubGlobal('location', { origin: 'https://example.test', pathname: '/', reload });
  const mounted = vi.fn();
  function Child() { React.useEffect(() => { mounted(); }, []); return React.createElement('p', null, '桌面'); }
  await mount(React.createElement(Child));
  expect(mounted).not.toHaveBeenCalled();
  expect(host.querySelector('h1')!.textContent).toBe('本机数据已被清空');
  expect(host.textContent).toContain('浏览器检测到本地数据库文件损坏并清空了它');
  expect(host.textContent).toContain('请勿上传新的云备份');
  expect(host.textContent).not.toContain('自动备份');
  expect(mocks.track).toHaveBeenCalledWith('显示本机数据清空提示', { 依据: '浏览器报告' });
  const proceed = Array.from(host.querySelectorAll('button')).find(b => b.textContent === '继续')!;
  await act(async () => { proceed.click(); });
  expect(pendingDatabaseLoss()).toBeNull();
  expect(reload).toHaveBeenCalledOnce();
});

it('使用中发现主库被清空重建，立刻停下桌面换成提示；iOS 包指向自动备份文件夹', async () => {
  ios.on = true;
  mocks.check.mockResolvedValue(undefined);
  const stopped = vi.fn();
  function Child() { React.useEffect(() => stopped, []); return React.createElement('p', null, '桌面'); }
  await mount(React.createElement(Child));
  expect(host.textContent).toBe('桌面');
  localStorage.setItem('sullyos_notice_db_known_v1', JSON.stringify(['AetherOS_Data']));
  await act(async () => { noteDatabaseCreated('AetherOS_Data', false); });
  expect(stopped).toHaveBeenCalledOnce();
  expect(host.querySelector('h1')!.textContent).toBe('本机数据已被清空');
  expect(host.textContent).toContain('本地数据库已被系统清空');
  expect(host.textContent).toContain('自动备份');
  expect(mocks.track).toHaveBeenCalledWith('显示本机数据清空提示', { 依据: '本机对账' });
});

it('故障页出现时上报时机和写死的类型，不带报错原文', async () => {
  mocks.check.mockResolvedValue(undefined);
  await mount(React.createElement('p', null, '桌面'));
  await act(async () => reportDatabaseFailure(new DOMException('Encountered full disk while opening backing store for indexedDB.open.', 'QuotaExceededError')));
  await act(async () => reportDatabaseFailure(new Error('again')));
  const shown = mocks.track.mock.calls.filter(call => call[0] === '显示数据库故障页');
  expect(shown).toEqual([['显示数据库故障页', { 时机: '使用中', 类型: '空间不足' }]]);
});

it('数据清空提示页上点「救援模式」打开应用内指引，返回回到提示页', async () => {
  noteDatabaseCreated('AetherOS_Data', true);
  mocks.check.mockResolvedValue(undefined);
  await mount(React.createElement('p', null, '桌面'));
  const link = Array.from(host.querySelectorAll('button')).find(b => b.textContent === '救援模式')!;
  await act(async () => { link.click(); });
  expect(mocks.track).toHaveBeenCalledWith('打开救援模式指引', { 位置: '数据清空提示' });
  expect(host.querySelector('[role=dialog]')?.getAttribute('aria-label')).toBe('救援模式指引');
  expect(host.textContent).toContain('AMSG_RESCUE_TOKEN');
  await act(async () => { host.querySelector<HTMLButtonElement>('button[aria-label=返回]')!.click(); });
  expect(host.querySelector('h1')!.textContent).toBe('本机数据已被清空');
});
