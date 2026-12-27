// @vitest-environment jsdom
// 多用户备份走「导入备份」：写库前说明会动到谁，取消就什么都不写，恢复后停在恢复出来的用户上。
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import JSZip from 'jszip';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OSProvider, useOS } from '../context/OSContext';
import { exportLegacyBackup } from '../test/fixtures/legacyBackupWriter';
import { ActiveMsgStore } from './activeMsgStore';
import { backupErrorForLog, restoreFailureReason } from './backupImportPolicy';
import { planSingleRestore, type BackupRestorePlan } from './backupRestorePlan';
import { flushDatabaseOpenDiagnostics } from './databaseOpenDiagnostics';
import { openSpaceDB } from './db';
import { BUILTIN_SULLY_ID } from './sullyIdentity';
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

/** 应用启动时会给默认用户补上内置角色，包里和本机都有它。 */
const sully = { id: BUILTIN_SULLY_ID, name: 'Sully' };
/** 包里每位用户一个角色；导出后本机换成 local 这些用户，角色的头像为空、名字是「本机」。 */
async function prepare(mode: 'full' | 'text_only' | 'media_only', packed: UserSpace[], local: UserSpace[]) {
    saveUserSpaces(packed);
    for (const { id } of packed) await commitSpaceRows(await openSpaceDB(id), { characters: [{ id: `char_${id}`, name: '备份', avatar: image }, ...(id === 'default' ? [sully] : [])] });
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
/** 旧格式的单用户媒体包。 */
const exportSingleMedia = () => withApp(os => exportLegacyBackup(os, 'media_only'));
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

it('本机连着主动消息后端：整合和文字包提示会清理云端，媒体包和没连接的不提示', async () => {
    const config = vi.spyOn(ActiveMsgStore, 'getGlobalConfig').mockResolvedValue({ workerUrl: 'https://w.test', enabled: false } as any);
    for (const mode of ['full', 'text_only', 'media_only'] as const) {
        const file = await prepare(mode, [here], [here]);
        const { plans, done } = await restore(file, false);
        await done.catch(() => undefined);
        expect((plans[0] as any).clearsCloud, mode).toBe(mode === 'media_only' ? undefined : true);
    }
    expect(await planSingleRestore({ mode: 'full', characters: [] }, async () => null)).toMatchObject({ clearsCloud: true });
    expect(await planSingleRestore({ mode: 'media_only', characters: [] }, async () => null)).not.toHaveProperty('clearsCloud');
    config.mockResolvedValue({ workerUrl: '' } as any);
    expect(await planSingleRestore({ mode: 'full', characters: [] }, async () => null)).not.toHaveProperty('clearsCloud');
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

it('列出恢复后会清掉的本机角色；一个相同的都没有时提示可能不是同一位用户', async () => {
    const file = await prepare('text_only', [here], [here]);
    const db = await openSpaceDB('default');
    await commitSpaceRows(db, { characters: [{ id: 'later', name: '导出后新建' }] });
    const same = await restore(file, false);
    expect((same.plans[0] as any).overwrite).toEqual([{ name: '甲', removed: ['导出后新建'] }]);
    await commitSpaceRows(db, { characters: [{ id: 'later', name: '导出后新建' }, sully] }, true);
    // 内置的 Sully 每台设备都有，不能当成同一位用户的依据。
    expect(((await restore(file, false)).plans[0] as any).overwrite).toEqual([{ name: '甲', removed: ['导出后新建'], unrelated: true }]);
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
    expect(restoreFailureReason(await done.catch(error => error))).toBe('media_mismatch');
    expect(restoreFailureReason(new Error('恢复失败', { cause: new Error('写入失败') }))).toBeUndefined();
    expect(plans).toEqual([]);
});

it('媒体备份：对不上的角色列出名字；一个都对不上时写库前停下并说明原因，旧包从分片里取角色', async () => {
    const file = await prepare('media_only', [here, first], [here, first]);
    // 旧包没有角色清单和导出时间，分片里只有编号
    const zip = await JSZip.loadAsync(Buffer.from(await file.arrayBuffer()).toString('binary')), manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
    expect(manifest.exportedAt).toBeGreaterThan(0);
    expect(manifest.spaces.map((space: any) => space.characters)).toEqual([[{ id: 'char_default', name: '备份' }, sully], [{ id: 'char_u_first', name: '备份' }]]);
    delete manifest.exportedAt;
    for (const space of manifest.spaces) delete space.characters;
    zip.file('user-spaces.json', JSON.stringify(manifest));
    const old = new File([await zip.generateAsync({ type: 'uint8array' })], 'old.zip');

    await commitSpaceRows(await openSpaceDB('u_first'), { characters: [sully] }, true);
    expect((await restore(file, false)).plans).toEqual([{ kind: 'media', fill: ['甲', '乙'], skip: [], patched: true, missing: ['备份'] }]);
    expect((await restore(old, false)).plans).toMatchObject([{ missing: [''] }]);

    await commitSpaceRows(await openSpaceDB('default'), { characters: [sully, { id: 'char_moved', name: '本机', avatar: '' }] }, true);
    for (const archive of [file, old]) {
        const { plans, done } = await restore(archive);
        await expect(done).rejects.toThrow('角色编号已更换');
        expect(plans).toEqual([]);
        expect(restoreFailureReason(await done.catch(error => error))).toBe('media_mismatch'); // 外面包了一层「恢复失败」也认得出
        expect(localStorage.getItem('sullyos_import_in_progress_v1')).toBeNull();
        expect(await readSpaceRow(await openSpaceDB('default'), 'characters', 'char_moved')).toMatchObject({ avatar: '' });
    }

    // 要补的用户只有内置角色，另一位用户在用：不能当成新设备，图片会写给另一个人。
    await commitSpaceRows(await openSpaceDB('default'), { characters: [sully] }, true);
    await commitSpaceRows(await openSpaceDB('u_first'), { characters: [{ id: 'char_moved', name: '本机', avatar: '' }] }, true);
    await expect((await restore(file)).done).rejects.toThrow('角色编号已更换');
    await commitSpaceRows(await openSpaceDB('u_first'), { characters: [sully] }, true);

    // 新设备上还没有自己的角色：可以先用媒体备份搬素材，确认框列出对不上的角色。
    await commitSpaceRows(await openSpaceDB('default'), { characters: [] }, true);
    const fresh = await restore(file);
    await fresh.done;
    expect(fresh.plans).toMatchObject([{ missing: ['备份', '备份'] }]);
});

it('单用户媒体备份没写归属：当前用户对得上就继续，属于另一位用户时说明是谁', async () => {
    saveUserSpaces([here]);
    const packed = [{ id: 'char_a', name: '小夏', avatar: image }, { id: 'char_b', name: '小秋', avatar: image }];
    await commitSpaceRows(await openSpaceDB('default'), { characters: packed });
    const file = new File([await exportSingleMedia()], 'media.zip');
    await reset();
    saveUserSpaces([here, first]);
    const db = await openSpaceDB('default');
    await commitSpaceRows(db, { characters: [{ id: 'char_a', name: '小夏', avatar: '' }] });
    const matched = await restore(file);
    await matched.done;
    expect(matched.plans).toEqual([{ kind: 'current', mode: 'media_only', patched: true, missing: [''] }]);
    expect(await readSpaceRow(db, 'characters', 'char_a')).toMatchObject({ avatar: image });

    await commitSpaceRows(db, { characters: [{ id: 'char_x', name: '无关', avatar: '' }] }, true);
    await commitSpaceRows(await openSpaceDB('u_first'), { characters: [{ id: 'char_b', name: '小秋', avatar: '' }] });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const elsewhere = await restore(file);
    const refused = await elsewhere.done.then(() => undefined, (error: Error) => error);
    expect(refused?.message).toContain('媒体备份中的角色属于用户「乙」');
    // 提示里点名，日志里只写编号
    expect(logged.mock.calls.flat().map(String).join()).toContain('属于用户「u_first」');
    expect(logged.mock.calls.flat().map(String).join()).not.toContain('「乙」');
    expect(backupErrorForLog(refused, refused!.message)).not.toContain('「乙」');
    logged.mockRestore();
    await commitSpaceRows(await openSpaceDB('u_first'), { characters: [] }, true);
    await expect((await restore(file)).done).rejects.toThrow('角色编号已更换');
    // 当前用户还空着、另一位无关的用户在用，同样停下
    await commitSpaceRows(db, { characters: [] }, true);
    await commitSpaceRows(await openSpaceDB('u_first'), { characters: [{ id: 'char_y', name: '无关', avatar: '' }] }, true);
    await expect((await restore(file)).done).rejects.toThrow('角色编号已更换');
});

it('单用户格式和 JSON 只问当前用户，取消时不写库', async () => {
    saveUserSpaces([here]);
    await commitSpaceRows(await openSpaceDB('default'), { characters: [{ id: 'char_default', name: '本机', avatar: '' }] });
    const file = new File([JSON.stringify({ timestamp: 1, characters: [{ id: 'other', name: '备份' }], messages: [] })], 'backup.json');
    const { plans, done } = await restore(file, false);
    await expect(done).rejects.toMatchObject({ name: 'BackupImportCancelledError' });
    expect(plans).toEqual([{ kind: 'current', removed: ['本机', 'Sully'], unrelated: true }]);
    expect(await character('default')).toMatchObject({ name: '本机' });
});
