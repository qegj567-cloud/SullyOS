// 恢复写完之后的收尾：旧镜像、角色安全快照、反馈邀请、无主的桌面组件、帖子保留设置。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { flushCharacterSafetySnapshots, recoverCharacterFromSafetySnapshot, writeCharacterSafetySnapshotNow } from './characterSafetySnapshots';
import { openSpaceDB } from './db';
import { FEEDBACK_INVITATION_KEY } from './feedbackInvitation';
import { healLocalStorageMirror, snapshotLocalStorageMirror } from './lsMirror';
import { SPARK_RETENTION_KEY } from './sparkRetention';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';
import { commitSpaceRows, readSpaceRow } from './userSpaceData';
import { createSpaceStorage, rawSpaceStorage, saveUserSpaces } from './userSpaces';

const HUE = 'tama_accent_hue', TIMER = 'vr_fishing_simple_mode', ALBUM = 'sully_music_local_album_v1';
const second = () => createSpaceStorage(rawSpaceStorage!, 'u_second');
const pack = async (mode: 'full' | 'text_only' | 'media_only' = 'full') =>
    JSZip.loadAsync(await (await exportUserSpaces(mode, 'all')).arrayBuffer());
const editManifest = async (zip: JSZip, edit: (manifest: any) => void) => {
    const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
    edit(manifest);
    zip.file('user-spaces.json', JSON.stringify(manifest));
};
const setMirror = async (space: string, data: Record<string, string>) =>
    commitSpaceRows(await openSpaceDB(space), { assets: [{ id: 'ls_mirror_v1', data: { savedAt: 1, data } }] });
const mirror = async (space: string) => (await readSpaceRow(await openSpaceDB(space), 'assets', 'ls_mirror_v1'))?.data?.data;

beforeEach(async () => {
    localStorage.clear();
    saveUserSpaces([{ id: 'default', name: '甲' }, { id: 'u_second', name: '乙' }]);
    for (const id of ['default', 'u_second']) await commitSpaceRows(await openSpaceDB(id), { assets: [], characters: [], custom_apps: [], custom_app_data: [], custom_app_writes: [] }, true);
});

describe('旧镜像不把恢复清掉的设置补回来', () => {
    it('导出之后才有的设置：恢复清掉，重启回填后仍然没有', async () => {
        localStorage.setItem(TIMER, 'true');
        const zip = await pack();
        localStorage.setItem(HUE, '99');
        localStorage.setItem(TIMER, 'false');
        await snapshotLocalStorageMirror();
        await importUserSpaces(zip);
        expect(localStorage.getItem(HUE)).toBeNull();
        await healLocalStorageMirror();
        expect(localStorage.getItem(HUE)).toBeNull();
        expect(localStorage.getItem(TIMER)).toBe('true');
    });

    it('没有打开着的用户同样处理，只剩恢复没有动过的键', async () => {
        second().setItem(TIMER, 'true');
        const zip = await pack();
        second().setItem(HUE, '99');
        // vr_schedules 是设备状态，恢复不动；os_api_config 各用户共用，本机的用户都在包里，导出时又没有它，一并清掉
        await setMirror('u_second', { [HUE]: '99', [TIMER]: 'false', vr_schedules: '[]', os_api_config: '{}' });
        await importUserSpaces(zip);
        expect(await mirror('u_second')).toEqual({ vr_schedules: '[]' });
    });

    it('没有标明个人作品的旧包：只剩镜像里那一份的专辑留着，其余照清', async () => {
        const album = '[{"id":-1}]';
        second().setItem(TIMER, 'true');
        const zip = await pack();
        await editManifest(zip, manifest => { delete manifest.localDocumentsVersion; });
        await setMirror('u_second', { [ALBUM]: album, [HUE]: '99' });
        await importUserSpaces(zip);
        expect(await mirror('u_second')).toEqual({ [ALBUM]: album });
    });

    it('旧包里没有任何设置时不清本机设置，镜像也不动', async () => {
        const zip = await pack();
        await editManifest(zip, manifest => { delete manifest.localDocumentsVersion; for (const space of manifest.spaces) space.local = {}; });
        await setMirror('u_second', { [HUE]: '99' });
        await importUserSpaces(zip);
        expect(await mirror('u_second')).toEqual({ [HUE]: '99' });
    });

    it('旧包自带镜像时用包里那份，包里只存在镜像中的设置不丢', async () => {
        await commitSpaceRows(await openSpaceDB('u_second'), { assets: [{ id: 'note', data: 'x' }] });
        const zip = await pack();
        const path = JSON.parse(await zip.file('user-spaces.json')!.async('string')).spaces[1].stores.assets[0];
        const rows = JSON.parse(await zip.file(path)!.async('string'));
        zip.file(path, JSON.stringify([...rows, { id: 'ls_mirror_v1', data: { savedAt: 1, data: { [HUE]: '7' } } }]));
        await setMirror('u_second', { [HUE]: '99' });
        await importUserSpaces(zip);
        expect(await mirror('u_second')).toEqual({ [HUE]: '7' });
    });
});

it.each(['full', 'text_only'] as const)('其他用户只剩镜像里一份的设置随 %s 包带走，恢复后还在', async mode => {
    second().setItem(TIMER, 'true');
    // os_api_config 各用户共用、vr_schedules 是设备状态，都不算这个用户的设置；本地有的以本地为准
    await setMirror('u_second', { [HUE]: '42', [TIMER]: 'false', os_api_config: '{"model":"旧"}', vr_schedules: '[]' });
    const zip = await pack(mode);
    const packed = JSON.parse(await zip.file('user-spaces.json')!.async('string')).spaces[1].local;
    expect(packed).toMatchObject({ [HUE]: '42', [TIMER]: 'true' });
    expect(packed).not.toHaveProperty('os_api_config');
    expect(packed).not.toHaveProperty('vr_schedules');
    await importUserSpaces(zip);
    expect(second().getItem(HUE)).toBe('42');
});

it('角色安全快照跟着恢复走：清掉的角色不能被救回来，旧快照不盖过恢复出的角色', async () => {
    const char = (id: string, systemPrompt: string) => ({ id, name: id, systemPrompt, memories: [] }) as any;
    for (const [space, id] of [['default', 'a'], ['u_second', 'b']]) await commitSpaceRows(await openSpaceDB(space), { characters: [char(id, '备份')] }, true);
    const zip = await pack();
    for (const [space, id] of [['default', 'a'], ['u_second', 'b']]) {
        await writeCharacterSafetySnapshotNow(space, char(id, '恢复前'), Date.now() + 60_000);
        await writeCharacterSafetySnapshotNow(space, char(`${id}_later`, '导出后新建'));
    }
    await importUserSpaces(zip);
    await flushCharacterSafetySnapshots();
    for (const [space, id] of [['default', 'a'], ['u_second', 'b']]) {
        expect(await recoverCharacterFromSafetySnapshot(space, `${id}_later`)).toBeNull();
        expect((await recoverCharacterFromSafetySnapshot(space, id))?.systemPrompt).toBe('备份');
    }
});

it.each(['full', 'media_only'] as const)('恢复 %s 备份后不再弹新用户的反馈邀请', async mode => {
    const zip = await pack(mode);
    localStorage.setItem(FEEDBACK_INVITATION_KEY, JSON.stringify({ status: 'eligible', firstSeenAt: 1, days: [] }));
    await importUserSpaces(zip);
    expect(JSON.parse(localStorage.getItem(FEEDBACK_INVITATION_KEY)!)).toEqual({ status: 'suppressed' });
});

it('没有收入的自定义 App，它在桌面上的组件一并去掉，别的组件不动', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const theme = { launcherWidgetInstances: { 'widget:capp:demo.future:today#k1': {}, 'widget:clock': {} } };
    localStorage.setItem('os_theme', JSON.stringify(theme));
    await commitSpaceRows(await openSpaceDB('default'), { custom_apps: [{ id: 'demo.future', manifest: { id: 'demo.future', name: '新版应用', api: 999 }, code: '', icon: '' }] });
    await importUserSpaces(await pack());
    expect(JSON.parse(localStorage.getItem('os_theme')!).launcherWidgetInstances).toEqual({ 'widget:clock': {} });
});

it('备份里没有帖子保留设置时清掉本机的，下次按恢复后的帖子重新判定', async () => {
    const zip = await pack();
    localStorage.setItem(SPARK_RETENTION_KEY, '{"mode":"count","count":300}');
    await importUserSpaces(zip);
    expect(localStorage.getItem(SPARK_RETENTION_KEY)).toBeNull();
});
