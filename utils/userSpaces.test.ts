import { describe, it, expect, beforeEach } from 'vitest';
import { createSpaceStorage, MCP_UNASSIGNED_CHATS, spaceDatabaseName } from './userSpaces';
import { openSpaceDB, DB } from './db';
import { cloneCharacterForSpace, commitSpaceRows, readSpaceStore } from './userSpaceData';
import { resolveCharacterUser } from './userPersona';
import { putSharedImage } from './spaceAssets';

beforeEach(() => localStorage.clear());
describe('user spaces', () => {
    it('pins late local writes to their originating space and shares connection settings', () => {
        const a = createSpaceStorage(localStorage, 'default'), b = createSpaceStorage(localStorage, 'u_b');
        a.setItem('os_dream_collection', 'old'); b.setItem('os_dream_collection', 'new');
        a.setItem('os_api_config', '{"model":"shared"}');
        a.setItem('os_dream_collection', 'late old response');
        expect(b.getItem('os_dream_collection')).toBe('new');
        expect(b.getItem('os_api_config')).toContain('shared');
        expect(a.getItem('os_dream_collection')).toBe('late old response');
        b.clear(); expect(a.getItem('os_dream_collection')).toBe('late old response');
        expect(b.getItem('os_api_config')).toContain('shared');
    });
    // 上云的 MCP 清单是全局一份，决定它的开关不能随用户空间各存各的。
    it('MCP 的原生 tools 和云端破坏性工具开关在各用户空间读到同一个值', () => {
        const a = createSpaceStorage(localStorage, 'default'), b = createSpaceStorage(localStorage, 'u_b');
        for (const key of ['aetheros.mcp.useNativeTools', 'aetheros.mcp.allowCloudDestructive']) {
            b.setItem(key, '1');
            expect(a.getItem(key)).toBe('1');
            a.setItem(key, '0');
            expect(b.getItem(key)).toBe('0');
        }
    });
    it('keeps role audiences private, including legacy all vs explicit none', () => {
        const a = createSpaceStorage(localStorage, 'default'), b = createSpaceStorage(localStorage, 'u_b');
        localStorage.setItem('os_user_location_privacy_v1', JSON.stringify({ enabled: true, regions: [], characterIds: ['old'] }));
        expect(JSON.parse(b.getItem('os_user_location_privacy_v1')!).characterIds).toEqual([]);
        b.setItem('os_user_location_privacy_v1', JSON.stringify({ enabled: true, regions: [], characterIds: ['new'] }));
        expect(JSON.parse(a.getItem('os_user_location_privacy_v1')!).characterIds).toEqual(['old']);
        expect(JSON.parse(b.getItem('os_user_location_privacy_v1')!).characterIds).toEqual(['new']);
        a.setItem('aetheros.mcp.servers', JSON.stringify([{ id: 's', url: 'https://example.test', charIds: [] }]));
        expect(JSON.parse(b.getItem('aetheros.mcp.servers')!)[0].charIds).toEqual(['__space_unselected__']);
    });
    it('在任何用户空间新增的 MCP 服务器，没选聊天就是该空间的全部聊天；暂不分配保持原样', () => {
        for (const space of ['default', 'u_b']) {
            const view = createSpaceStorage(localStorage, space);
            view.setItem('aetheros.mcp.servers', JSON.stringify([{ id: 'new', url: 'https://example.test' }, { id: 'off', url: 'https://off.test', charIds: MCP_UNASSIGNED_CHATS }]));
            expect(JSON.parse(view.getItem('aetheros.mcp.servers')!).map((s: any) => s.charIds), space).toEqual([[], MCP_UNASSIGNED_CHATS]);
        }
    });
    it('新增的 MCP 服务器只给新增它的用户用，已有服务器和其他用户的选择不变', () => {
        const key = 'aetheros.mcp.servers', none = [...MCP_UNASSIGNED_CHATS];
        const view = (space: string) => createSpaceStorage(localStorage, space);
        const read = (space: string) => Object.fromEntries(JSON.parse(view(space).getItem(key)!).map((s: any) => [s.id, s.charIds]));
        const write = (space: string, change: (servers: any[]) => any[]) => view(space).setItem(key, JSON.stringify(change(JSON.parse(view(space).getItem(key) || '[]'))));
        // 旧数据：清单里直接带着选择，没写的是全部聊天
        localStorage.setItem(key, JSON.stringify([{ id: 'bound', charIds: ['a'] }, { id: 'all' }]));
        write('u_b', servers => [...servers, { id: 'from-b', charIds: [] }]);
        expect(read('default')).toEqual({ bound: ['a'], all: [], 'from-b': none });
        expect(read('u_b')).toEqual({ bound: none, all: none, 'from-b': [] });
        expect(read('u_c')).toEqual({ bound: none, all: none, 'from-b': none });

        write('default', servers => [...servers, { id: 'from-default' }]);
        expect(read('default')['from-default']).toEqual([]);
        for (const space of ['u_b', 'u_c']) expect(read(space)['from-default']).toEqual(none);

        // 默认用户自己分配之后，别人只改工具配置不会动到它
        write('default', servers => servers.map(s => s.id === 'from-b' ? { ...s, charIds: ['a'] } : s));
        write('u_c', servers => servers.map(s => ({ ...s, name: '改过名字' })));
        expect(read('default')).toEqual({ bound: ['a'], all: [], 'from-b': ['a'], 'from-default': [] });
    });
    it('默认用户没有记录的已有服务器仍是全部聊天，不因别人保存变成暂不分配', () => {
        const key = 'aetheros.mcp.servers';
        localStorage.setItem(key, JSON.stringify([{ id: 'legacy' }]));
        localStorage.setItem(`space_selection:${key}`, '{}');
        createSpaceStorage(localStorage, 'u_b').setItem(key, JSON.stringify([{ id: 'legacy', name: '改名', charIds: MCP_UNASSIGNED_CHATS }]));
        expect(JSON.parse(createSpaceStorage(localStorage, 'default').getItem(key)!)[0].charIds).toBeUndefined();
    });
    it('isolates colliding primary keys at the database boundary', async () => {
        const a = await openSpaceDB('default'), b = await openSpaceDB('u_test');
        await commitSpaceRows(a, { characters: [{ id: 'collision', name: 'old' }] });
        await commitSpaceRows(b, { characters: [{ id: 'collision', name: 'new' }] });
        expect((await readSpaceStore(a, 'characters')).find(c => c.id === 'collision').name).toBe('old');
        expect((await readSpaceStore(b, 'characters')).find(c => c.id === 'collision').name).toBe('new');
        expect(spaceDatabaseName('AetherOS_Data', 'default')).toBe('AetherOS_Data');
        expect(() => spaceDatabaseName('AetherOS_Data', '../bad')).toThrow();
    });
    it('copies configuration and visuals but never the old relationship', () => {
        const original: any = { id: 'old', name: 'C', memories: [{ summary: 'old user' }], impression: { secret: 'old' }, selfInsights: ['old'], userPersona: { name: 'old' }, chibiStudio: { home3D: { state: { x: 2 } } }, chatBackground: 'blobref:b_shared', dialogueApi: { model: 'configured' }, home3D: { records: [{ text: 'old' }], rooms: [{ id: 'room' }] } };
        const copy = cloneCharacterForSpace(original, 'new');
        expect(copy).toMatchObject({ id: 'new', memories: [], chatBackground: 'blobref:b_shared', dialogueApi: { model: 'configured' } });
        expect(copy.impression).toBeUndefined(); expect(copy.userPersona).toBeUndefined(); expect(copy.selfInsights).toBeUndefined();
        expect(copy.home3D?.records).toEqual([]); expect(copy.home3D?.rooms).toEqual(original.home3D.rooms);
        expect(original.home3D.records).toHaveLength(1);
        const vr = cloneCharacterForSpace({ ...original, vrState: { enabled: true, intervalMinutes: 90, api: { model: 'vr-api' }, excludedAutoRooms: ['sar'], novelBookmarks: { book: 4 }, lastNovelId: 'book' } }, 'vr-new');
        expect(vr.vrState).toMatchObject({ enabled: false, intervalMinutes: 90, api: { model: 'vr-api' }, excludedAutoRooms: ['sar'] });
        expect(vr.vrState?.novelBookmarks).toBeUndefined(); expect(vr.vrState?.lastNovelId).toBeUndefined();
    });
    it('uses stable content references for repeated uploads', async () => {
        const blob = new Blob(['same pixels'], { type: 'image/png' });
        const first = await putSharedImage(blob), second = await putSharedImage(blob);
        expect(first).toBe(second);
        expect(await (await DB.getBlobAsset(first.slice(8)))?.text()).toBe('same pixels');
    });
    it('supplements the same user without changing the base profile', () => {
        const user: any = { name: '小雨', bio: '画画' };
        const resolved = resolveCharacterUser(user, { userPersona: { name: 'Rain', supplement: '同学' } });
        expect(resolved.name).toBe('Rain'); expect(resolved.bio).toContain('画画'); expect(resolved.bio).toContain('同学');
        expect(user.name).toBe('小雨');
    });
});
