// @vitest-environment jsdom
// 多用户备份走「导入备份」：写库前说明会动到谁，取消就什么都不写，恢复后停在恢复出来的用户上。
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OSProvider, useOS } from '../context/OSContext';
import type { BackupRestorePlan } from './backupRestorePlan';
import { flushDatabaseOpenDiagnostics } from './databaseOpenDiagnostics';
import { openSpaceDB } from './db';
import { exportUserSpaces } from './userSpaceBackup';
import { commitSpaceRows, readSpaceRow } from './userSpaceData';
import { listUserSpaces, saveUserSpaces, SPACE_DELETIONS_KEY, type UserSpace } from './userSpaces';

const ACTIVE = 'sully_active_user_space_v1';
const here = { id: 'default', name: '甲' }, first = { id: 'u_first', name: '乙' }, second = { id: 'u_second', name: '丙' };
const image = 'data:image/png;base64,QUJD';

async function reset() {
    localStorage.clear();
    for (const { id } of [here, first, second]) {
        const db = await openSpaceDB(id);
        await commitSpaceRows(db, Object.fromEntries(Array.from(db.objectStoreNames).map(name => [name, []])), true);
    }
}
beforeEach(async () => {
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('File', NodeFile);
    vi.stubGlobal('FileReader', undefined); // jsdom 的读取器不认 Node 的 Blob，改走 arrayBuffer
    await reset();
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** 包里每位用户一个角色；导出后本机换成 local 这些用户，角色的头像为空、名字是「本机」。 */
async function prepare(mode: 'full' | 'text_only' | 'media_only', packed: UserSpace[], local: UserSpace[]) {
    saveUserSpaces(packed);
    for (const { id } of packed) await commitSpaceRows(await openSpaceDB(id), { characters: [{ id: `char_${id}`, name: '备份', avatar: image }] });
    const file = new File([await exportUserSpaces(mode, 'all')], 'users.zip');
    await reset();
    saveUserSpaces(local);
    for (const { id, name } of local) await commitSpaceRows(await openSpaceDB(id), { characters: [{ id: `char_${id}`, name: '本机', avatar: '' }], user_profile: [{ id: 'me', name }] });
    return file;
}
async function withApp<T>(work: (os: ReturnType<typeof useOS>) => Promise<T>) {
    let os: ReturnType<typeof useOS> | undefined;
    function Capture() { os = useOS(); return null; }
    const root = createRoot(document.createElement('div'));
    root.render(createElement(OSProvider, { children: createElement(Capture) }));
    try {
        await vi.waitFor(() => expect(os?.isDataLoaded).toBe(true), { timeout: 30_000, interval: 10 });
        return await work(os!);
    } finally { root.unmount(); }
}
async function restore(file: File, answer = true) {
    const plans: BackupRestorePlan[] = [];
    const done = withApp(os => os.importSystem(file, { confirmRestore: plan => { plans.push(plan); return answer; } }));
    await done.catch(() => undefined); // 各用例自己检查 done
    return { plans, done };
}
const character = async (id: string) => readSpaceRow(await openSpaceDB(id), 'characters', `char_${id}`);

it('包里的用户都在本机：列出覆盖的用户，用本机现在的名字，恢复后不切换', async () => {
    const file = await prepare('text_only', [here, first], [here, first]);
    await commitSpaceRows(await openSpaceDB('default'), { user_profile: [{ id: 'me', name: '改名后的甲' }] });
    localStorage.setItem(ACTIVE, 'u_first');
    const { plans, done } = await restore(file);
    await done;
    expect(plans).toEqual([{ kind: 'spaces', mode: 'text_only', overwrite: [{ name: '改名后的甲', backupName: '甲' }, { name: '乙' }], create: [], sharedSettings: expect.any(Boolean) }]);
    // 另一个标签页切换过，恢复后仍打开这一页的用户。
    expect(localStorage.getItem(ACTIVE)).toBe('default');
    expect(await character('u_first')).toMatchObject({ name: '备份' });
});

it('没改过名字的默认用户写成「默认用户」，目录里存成「用户」的也一样；其他空间照用户起的名字', async () => {
    const named = { id: 'u_first', name: '用户' };
    for (const name of ['默认用户', '用户']) {
        const file = await prepare('full', [{ id: 'default', name }, named], [{ id: 'default', name }, named]);
        await commitSpaceRows(await openSpaceDB('default'), { user_profile: [{ id: 'me', name: '用户' }] });
        const { plans, done } = await restore(file);
        await done;
        expect((plans[0] as any).overwrite, name).toEqual([{ name: '默认用户' }, { name: '用户' }]);
    }
});

it('云端恢复在导入阶段失败时只记一条错误，带着原始原因', async () => {
    const file = await prepare('media_only', [first], [here]);
    const webdav = await import('./webdavClient'), error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const download = vi.spyOn(webdav, 'downloadBackup').mockResolvedValue({ blob: file, dispose: async () => undefined } as any);
    const run = () => withApp(os => os.cloudRestoreFromWebDAV({ name: 'users.zip' } as any, { confirmRestore: () => true }));
    const logged = () => error.mock.calls.filter(([label]) => /Import Error|CloudBackup/.test(String(label)));
    await expect(run()).rejects.toThrow('媒体备份中的用户不在本机');
    expect(logged()).toEqual([['Import Error:', expect.objectContaining({ message: expect.stringContaining('媒体备份中的用户不在本机') })]]);
    error.mockClear();
    const cause = new Error('连接中断');
    download.mockRejectedValue(cause);
    await expect(run()).rejects.toThrow('连接中断');
    expect(logged()).toEqual([['[CloudBackup] 云端恢复失败:', cause]]);
});

it('部分不在本机：分开列出覆盖和新建的用户', async () => {
    const file = await prepare('full', [here, first], [here]);
    const { plans, done } = await restore(file);
    await done;
    expect(plans).toMatchObject([{ kind: 'spaces', overwrite: [{ name: '甲' }], create: ['乙'] }]);
    expect(plans[0]).not.toHaveProperty('leaves');
    expect(listUserSpaces()).toEqual([here, first]);
    expect(localStorage.getItem(ACTIVE)).toBe('default');
});

it('都不在本机：说明当前用户不受影响，恢复后切换到包里的第一个用户', async () => {
    const file = await prepare('full', [first, second], [here]);
    const { plans, done } = await restore(file);
    await done;
    expect(plans).toMatchObject([{ kind: 'spaces', overwrite: [], create: ['乙', '丙'], leaves: { current: '甲', next: '乙' } }]);
    expect(await character('default')).toMatchObject({ name: '本机' });
    expect(listUserSpaces()).toEqual([here, first, second]);
    expect(localStorage.getItem(ACTIVE)).toBe('u_first');
    // 收尾写入留在打开页面时的用户里，没有写进刚恢复的用户。
    expect(Object.keys(localStorage).filter(key => key.startsWith('sully_space:') && key.includes('import'))).toEqual([]);
});

it('已经删完的用户算作新建', async () => {
    const file = await prepare('full', [here, first], [here]);
    localStorage.setItem(SPACE_DELETIONS_KEY, JSON.stringify({ u_first: { characters: [], retired: {}, assets: [], done: true } }));
    const { plans, done } = await restore(file);
    await done;
    expect(plans).toMatchObject([{ overwrite: [{ name: '甲' }], create: ['乙'] }]);
});

it('取消时不写任何数据', async () => {
    const file = await prepare('full', [here, first], [here]);
    // 启动本身会写几项设置，主题写得稍晚，等它写完、前后两次都一样了再取基准；打开数据库的记录攒一秒才落盘，先让它写下来
    const settings = () => JSON.stringify(Object.entries(localStorage).sort());
    let before = '';
    await withApp(() => vi.waitFor(() => {
        flushDatabaseOpenDiagnostics();
        const previous = before;
        before = settings();
        expect(localStorage.getItem('os_theme')).not.toBeNull();
        expect(before).toBe(previous);
    }, { interval: 100, timeout: 20_000 }));
    const { plans, done } = await restore(file, false);
    await expect(done).rejects.toMatchObject({ name: 'BackupImportCancelledError' });
    expect(plans).toHaveLength(1);
    expect(await character('default')).toMatchObject({ name: '本机', avatar: '' });
    expect(await character('u_first')).toBeUndefined();
    expect(settings()).toBe(before);
});

it('媒体备份只补本机已有的用户，不新建、不切换', async () => {
    const file = await prepare('media_only', [first, second], [here, first]);
    const { plans, done } = await restore(file);
    await done;
    expect(plans).toEqual([{ kind: 'media', fill: ['乙'], skip: ['丙'], patched: true, untouched: '甲' }]);
    expect(await character('u_first')).toMatchObject({ name: '本机', avatar: image });
    expect(listUserSpaces()).toEqual([here, first]);
    expect(localStorage.getItem(ACTIVE)).toBe('default');
});

it('媒体备份里的用户都不在本机时不确认，直接说明原因', async () => {
    const file = await prepare('media_only', [first, second], [here]);
    const { plans, done } = await restore(file);
    await expect(done).rejects.toThrow('媒体备份中的用户不在本机，请先导入对应的文字备份');
    expect(plans).toEqual([]);
});

it('单用户格式和 JSON 只问当前用户，取消时不写库', async () => {
    saveUserSpaces([here]);
    await commitSpaceRows(await openSpaceDB('default'), { characters: [{ id: 'char_default', name: '本机', avatar: '' }] });
    const file = new File([JSON.stringify({ timestamp: 1, characters: [{ id: 'other', name: '备份' }], messages: [] })], 'backup.json');
    const { plans, done } = await restore(file, false);
    await expect(done).rejects.toMatchObject({ name: 'BackupImportCancelledError' });
    expect(plans).toEqual([{ kind: 'current' }]);
    expect(await character('default')).toMatchObject({ name: '本机' });
});
