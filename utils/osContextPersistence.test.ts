// @vitest-environment jsdom
// OSContext 里几处写库：失败要交还给调用方并提示，不能先报成功；启动读坏的键不能拖垮整个装载。
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { OSProvider, useOS } from '../context/OSContext';
import { useOSStatus } from '../context/osStatus';
import { ActiveMsgClient, putClientStateOrThrow } from './activeMsgClient';
import { ActiveMsgStore } from './activeMsgStore';
import { readCloudGenPending, writeCloudGenPending } from './cloudGen/pending';
import { DB } from './db';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
// 启动时会去拉远端资源，这里一律给空响应，别让测试挂在网络上
vi.stubGlobal('fetch', vi.fn(async () => Response.json({})));

type OS = ReturnType<typeof useOS>;
let unmount: (() => void) | undefined;

async function mountOS() {
    const ref: { os: OS; toasts: string[] } = { os: undefined as unknown as OS, toasts: [] };
    function Capture() {
        ref.os = useOS();
        ref.toasts = useOSStatus(s => s.toasts).map(toast => toast.message);
        return null;
    }
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(createElement(OSProvider, { children: createElement(Capture) })));
    await vi.waitFor(() => expect(ref.os.isDataLoaded).toBe(true), { timeout: 5000 });
    unmount = () => act(() => root.unmount());
    return ref;
}

afterEach(() => {
    unmount?.();
    unmount = undefined;
    vi.restoreAllMocks();
    localStorage.clear();
});

it('updateCharacter 写库失败时交还失败；调用方接住了就不再弹通用提示', async () => {
    const ref = await mountOS();
    let id = '';
    await act(async () => { id = (await ref.os.addCharacter()).id; });
    vi.spyOn(DB, 'saveCharacter').mockRejectedValueOnce(new Error('磁盘已满'));
    const failed = ref.os.updateCharacter(id, { name: '改名' });
    await act(async () => { await expect(failed).rejects.toThrow('磁盘已满'); });
    // 没接住时的通用提示见 saveFailureNotice.test.ts
    expect(ref.toasts).not.toContain('角色资料保存失败');
    // 成功时等写完才 resolve：resolve 之后库里就是新值
    const saved = ref.os.updateCharacter(id, { name: '再改' });
    await act(async () => { await saved; });
    expect((await DB.getCharacter(id))?.name).toBe('再改');
});

it('启动没读到用户资料时拒绝整份写回', async () => {
    await DB.saveUserProfile({ name: '小明', avatar: 'blobref:me', bio: '人设' } as any);
    vi.spyOn(DB, 'getUserProfile').mockRejectedValueOnce(new Error('读取超时'));
    const ref = await mountOS();
    const save = vi.spyOn(DB, 'saveUserProfile');
    const blocked = ref.os.updateUserProfile({ name: '新名字' });
    await act(async () => { await expect(blocked).rejects.toThrow(); });
    expect(save).not.toHaveBeenCalled();
    expect((await DB.getUserProfile())?.bio).toBe('人设');
    expect(ref.toasts).toContain('用户资料读取失败，请重新打开应用后再修改');
});

it('分组连续改名时最后一次也落库，删分组失败时分组保留', async () => {
    const ref = await mountOS();
    let groupId = '';
    await act(async () => { groupId = (await ref.os.createCharacterGroup('原名'))!.id; });
    // 第二次调用时前一次更新还在排队，更新函数会推迟到下次渲染才执行
    void ref.os.renameCharacterGroup(groupId, '一');
    const renamed = ref.os.renameCharacterGroup(groupId, '二');
    await act(async () => { await renamed; });
    expect((await DB.getCharacterGroups()).find(g => g.id === groupId)?.name).toBe('二');

    let charId = '';
    await act(async () => { charId = (await ref.os.addCharacter()).id; });
    const grouped = ref.os.updateCharacter(charId, { groupId });
    await act(async () => { await grouped; });
    vi.spyOn(DB, 'saveCharacter').mockRejectedValueOnce(new Error('写入失败'));
    const deleted = ref.os.deleteCharacterGroup(groupId);
    await act(async () => { await expect(deleted).rejects.toThrow('写入失败'); });
    expect((await DB.getCharacterGroups()).some(g => g.id === groupId)).toBe(true);
});

it('外观预设改名写库失败时不报已重命名', async () => {
    const ref = await mountOS();
    await act(async () => { await ref.os.saveAppearancePreset('预设'); });
    await vi.waitFor(() => expect(ref.os.appearancePresets.length).toBe(1));
    const id = ref.os.appearancePresets[0].id;
    vi.spyOn(DB, 'saveAsset').mockRejectedValueOnce(new Error('写入失败'));
    const renamed = ref.os.renameAppearancePreset(id, '新名');
    await act(async () => { await renamed; });
    expect(ref.toasts).not.toContain('预设已重命名');
    expect(ref.toasts).toContain('重命名保存失败');
});

it('API 设置键损坏时照常完成启动装载', async () => {
    await DB.saveCharacter({ id: 'char-kept', name: '留下的角色', avatar: '', description: '', systemPrompt: '', memories: [] } as any);
    localStorage.setItem('os_api_presets', '{坏');
    localStorage.setItem('os_api_config', '{坏');
    const ref = await mountOS();
    expect(ref.os.apiPresets).toEqual([]);
    // 抛出去的话整段装载被跳过，库里的角色读不进来
    expect(ref.os.characters.some(c => c.id === 'char-kept')).toBe(true);
});

it('改桌面装饰只读装饰键，图片没变不重写', async () => {
    const ref = await mountOS();
    const image = 'data:image/png;base64,YQ==';
    const deco = { id: 'd1', type: 'image', content: image, x: 10, y: 10, scale: 1, rotation: 0, opacity: 1, zIndex: 1 } as any;
    await DB.saveAsset('deco_old', 'data:image/png;base64,Yg==');
    await act(async () => { await ref.os.updateTheme({ desktopDecorations: [deco] }); });
    expect(await DB.getAsset('deco_d1')).toBe(image);
    expect(await DB.getAsset('deco_old')).toBeNull();

    const readAll = vi.spyOn(DB, 'getAllAssets');
    const save = vi.spyOn(DB, 'saveAsset');
    await act(async () => { await ref.os.updateTheme({ desktopDecorations: [{ ...deco, x: 60 }] }); });
    expect(readAll).not.toHaveBeenCalled();
    expect(save.mock.calls.filter(([key]) => String(key).startsWith('deco_'))).toEqual([]);
});

it('updateSong 按最新值合并，删掉的歌不写回，写库失败交还调用方', async () => {
    const ref = await mountOS();
    const song = { id: 'song-1', title: '原名', lines: [], comments: [{ id: 'c1' }] } as any;
    await act(async () => { await ref.os.addSong(song); });
    const staleUpdate = ref.os.updateSong; // 等模型期间一直拿着的旧闭包
    await act(async () => { await ref.os.updateSong('song-1', { title: '新名' }); });
    await act(async () => { await staleUpdate('song-1', prev => ({ comments: [...prev.comments, { id: 'c2' } as any] })); });
    expect((await DB.getAllSongs()).find(s => s.id === 'song-1')).toMatchObject({ title: '新名', comments: [{ id: 'c1' }, { id: 'c2' }] });
    expect(ref.os.songs.find(s => s.id === 'song-1')).toMatchObject({ title: '新名', comments: [{ id: 'c1' }, { id: 'c2' }] });

    vi.spyOn(DB, 'updateSong').mockRejectedValueOnce(new Error('磁盘已满'));
    await act(async () => { await expect(ref.os.updateSong('song-1', { title: '没写进去' })).rejects.toThrow('磁盘已满'); });
    expect(ref.os.songs.find(s => s.id === 'song-1')?.title).toBe('新名');

    await act(async () => { await ref.os.deleteSong('song-1'); });
    await act(async () => { await staleUpdate('song-1', { title: '复活' }); });
    expect(await DB.getAllSongs()).toEqual([]);
    expect(ref.os.songs).toEqual([]);
});

it('updateGroup 等待期间群改了名、换了成员不被盖回，解散的群不写回来', async () => {
    const ref = await mountOS();
    await act(async () => { await ref.os.createGroup('原名', ['a', 'b']); });
    const id = ref.os.groups[0].id;
    const staleUpdate = ref.os.updateGroup; // 归档话题盒那一轮等模型时一直拿着的旧闭包
    await act(async () => { await ref.os.updateGroup(id, { name: '新名', members: ['a'] }); });
    let updated: unknown;
    await act(async () => { updated = await staleUpdate(id, latest => ({ topicBoxes: [...(latest.topicBoxes ?? []), { id: 't1' } as any] })); });
    expect(updated).toMatchObject({ name: '新名', members: ['a'], topicBoxes: [{ id: 't1' }] });
    expect(ref.os.groups).toEqual([updated]);
    expect(await DB.getGroups()).toEqual([updated]);

    vi.spyOn(DB, 'updateGroup').mockRejectedValueOnce(new Error('磁盘已满'));
    await act(async () => { await expect(ref.os.updateGroup(id, { name: '没写进去' })).rejects.toThrow('磁盘已满'); });
    expect(ref.os.groups[0].name).toBe('新名');

    await act(async () => { await ref.os.deleteGroup(id); });
    await act(async () => { updated = await staleUpdate(id, { name: '复活' }); });
    expect(updated).toBeUndefined();
    expect(ref.os.groups).toEqual([]);
    expect(await DB.getGroups()).toEqual([]);
});

it('没配主动消息 2.0 时删角色也清掉门牌整理的在飞记号和底账', async () => {
    const ref = await mountOS();
    let id = '';
    await act(async () => { id = (await ref.os.addCharacter()).id; });
    const mark = JSON.stringify({ jobId: 'j1', uuid: 'u1', at: Date.now(), snapshotAt: Date.now() });
    for (const owner of [id, 'other']) {
        localStorage.setItem(`mp_plateJobInFlight_${owner}`, mark);
        localStorage.setItem(`mp_plateJobDone_${owner}`, '["j0"]');
    }
    await act(async () => { await ref.os.deleteCharacter(id); });
    await vi.waitFor(() => expect(localStorage.getItem(`mp_plateJobDone_${id}`)).toBeNull());
    expect(localStorage.getItem(`mp_plateJobInFlight_${id}`)).toBeNull();
    expect(localStorage.getItem('mp_plateJobInFlight_other')).toBe(mark);
});

it('没配主动消息 2.0 时删角色也清掉还没看的梦，只清这个角色的，不发请求', async () => {
    const ref = await mountOS();
    let id = '';
    await act(async () => { id = (await ref.os.addCharacter()).id; });
    writeCloudGenPending('dream', id, { t: 1 });
    writeCloudGenPending('dream', 'other', { t: 2 });
    const cancel = vi.spyOn(ActiveMsgClient, 'cancelTask');
    const clear = vi.spyOn(ActiveMsgClient, 'clearClientStateValue');
    await act(async () => { await ref.os.deleteCharacter(id); });
    await vi.waitFor(() => expect(readCloudGenPending('dream', id)).toBeNull());
    expect(readCloudGenPending('dream', 'other')).toEqual({ t: 2 });
    expect(cancel).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
});

it('重置全部数据：清完云端到删完本机之间不再同步，重置没成时恢复', async () => {
    const ref = await mountOS();
    await ActiveMsgStore.saveGlobalConfig({ workerUrl: 'https://amsg.test', enabled: true });
    vi.spyOn(ActiveMsgClient, 'listAllTasks').mockResolvedValue([]);
    vi.spyOn(ActiveMsgClient, 'clearClientState').mockResolvedValue({ deleted: 1, toolConfigRestored: false });
    vi.spyOn(ActiveMsgClient, 'deleteLlmCredentials').mockResolvedValue(0);
    vi.spyOn(ActiveMsgClient, 'deleteRemotePushSubscription').mockResolvedValue(undefined as any);
    const send = vi.fn(async () => ({ success: true }));
    const sync = () => putClientStateOrThrow({ syncClientState: send, getKnownServerFeatures: () => null } as any,
        [{ namespace: 'amsg:char:c1', key: 'fire_pack', value: '{}', updatedAt: 1 }], '同步');
    let during: unknown;
    vi.spyOn(ActiveMsgStore, 'deleteDB').mockImplementation(async () => {
        during = await sync().catch((error) => error);
        throw new Error('本机数据库被占用');
    });

    let result: unknown;
    await act(async () => { result = await ref.os.resetSystem(); });
    expect(result).toEqual({ status: 'failed' });
    expect(during).toBeInstanceOf(Error);
    expect(send).not.toHaveBeenCalled();
    await sync();
    expect(send).toHaveBeenCalledTimes(1);
});
