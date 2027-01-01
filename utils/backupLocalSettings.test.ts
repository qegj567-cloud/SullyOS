// @vitest-environment jsdom
// 本机设置跟着备份走：没登记过的键三种样式都带得走，本机状态和密钥不带；后端的地址和密钥整组换或整组留；共用设置恢复成导出那一刻的样子。
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import JSZip from 'jszip';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OSProvider, useOS } from '../context/OSContext';
import { openBackupZip } from './backupZipReader';
import { getBlobForRef } from './blobRef';
import { openSpaceDB } from './db';
import { BEAUTY_SHARE_URL } from './beautyShareConfig';
import { DEFAULT_PROXY_WORKER } from './proxyWorker';
import { putSharedImage } from './spaceAssets';
import { BackupImportCancelledError, readRestoreDamagedAssets } from './backupImportPolicy';
import { exportUserSpaces, importUserSpaces, privateLocalExcluded } from './userSpaceBackup';
import { commitSpaceRows, readSpaceRow, readSpaceStore } from './userSpaceData';
import { createSpaceStorage, listUserSpaces, saveUserSpaces } from './userSpaces';

type Mode = 'text_only' | 'media_only' | 'full';
async function withApp<T>(work: (os: ReturnType<typeof useOS>) => Promise<T>): Promise<T> {
    let os: ReturnType<typeof useOS> | undefined;
    function Capture() { os = useOS(); return null; }
    const root = createRoot(document.createElement('div'));
    root.render(createElement(OSProvider, { children: createElement(Capture) }));
    try {
        await vi.waitFor(() => expect(os?.isDataLoaded).toBe(true), { timeout: 30_000, interval: 10 });
        return await work(os!);
    } finally { root.unmount(); }
}
async function wipe() {
    localStorage.clear();
    const db = await openSpaceDB('default');
    await commitSpaceRows(db, Object.fromEntries(Array.from(db.objectStoreNames).map(name => [name, []])), true);
}
type Include = { includeApiKeys?: boolean; includeBackendConnection?: boolean };
const pack = async (mode: Mode, { includeApiKeys = true, includeBackendConnection = false }: Include = {}, users = [{ id: 'default', name: '甲' }]) => {
    saveUserSpaces(users);
    return new File([await exportUserSpaces(mode, 'all', undefined, { includeApiKeys, includeBackendConnection })], `${mode}.zip`);
};
const restore = async (file: File, options: Parameters<typeof importUserSpaces>[2] = {}, connect = false) => {
    if (!localStorage.getItem('sully_user_spaces_v1')) saveUserSpaces([{ id: 'default', name: '甲' }]);
    const zip = await openBackupZip(file);
    return importUserSpaces(zip, connect, options).finally(() => zip.close());
};
const texts = async (file: File) => {
    const zip = await JSZip.loadAsync(Buffer.from(await file.arrayBuffer()).toString('binary'));
    return (await Promise.all(Object.values(zip.files).filter(entry => entry.name.endsWith('.json')).map(entry => entry.async('string')))).join('\n');
};
/** 改写清单，造出旧包。 */
async function edited(file: File, change: (manifest: any) => void) {
    const zip = await JSZip.loadAsync(Buffer.from(await file.arrayBuffer()).toString('binary'));
    const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
    change(manifest);
    zip.file('user-spaces.json', JSON.stringify(manifest));
    return new File([await zip.generateAsync({ type: 'uint8array' })], file.name);
}

beforeEach(async () => {
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('File', NodeFile);
    vi.stubGlobal('FileReader', undefined); // jsdom 的读取器不认 Node 的 Blob，改走 arrayBuffer
    Object.assign(URL, { createObjectURL: () => 'blob:test', revokeObjectURL: () => undefined });
    await wipe();
});
afterEach(async () => { vi.restoreAllMocks(); await wipe(); vi.unstubAllGlobals(); });

describe('本机设置', () => {
    it('没登记过的键：文字、媒体、整合三种备份恢复后都在', async () => {
        const image = await putSharedImage(new Blob(['看板图'], { type: 'image/png' }));
        const board = 'tama_board_img_char-1', nested = 'future_setting_with_picture', text = 'future_text_setting';
        const saved = { [text]: '  原样的文字 { "a": 3 } ', [board]: image, [nested]: JSON.stringify({ title: '标题', image }) };
        const write = () => { for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value); };
        const read = () => Object.fromEntries(Object.keys(saved).map(key => [key, localStorage.getItem(key)]));
        write();
        const [textPack, media, full] = [await pack('text_only'), await pack('media_only'), await pack('full')];

        await wipe();
        await restore(full);
        expect(read()).toEqual(saved);
        expect(await (await getBlobForRef(image))!.text()).toBe('看板图');

        await wipe();
        await restore(textPack);
        expect(read()).toEqual({ [text]: saved[text], [board]: '', [nested]: JSON.stringify({ title: '标题', image: '' }) });
        await restore(media);
        expect(read()).toEqual(saved);
        expect(await (await getBlobForRef(image))!.text()).toBe('看板图');

        // 媒体备份只填空位
        localStorage.setItem(board, 'https://example.test/board.png');
        await restore(media);
        expect(localStorage.getItem(board)).toBe('https://example.test/board.png');
    });

    it('本机状态不进备份，恢复也不改本机的', async () => {
        const state = ['amsg2_state_clock_watermark', 'amsg2_instant_chat_pending', 'amsg2_native_apns_token_v1', 'vr_last_fire', 'world_tick_fired',
            'sully-beauty-repo-device', 'os_xhs_spider_v3_circuit', 'palace_vector_upgrade_v1:x', 'sharkpan_assets_migrated_v1', 'sullyos.devDebug.flags.v1', 'signal_whisper', 'chat_stopped_reply_uuids_v1'];
        for (const key of state) localStorage.setItem(key, '"DEVICE-STATE"');
        localStorage.setItem('future_text_setting', 'kept');
        for (const mode of ['text_only', 'full'] as const) {
            const file = await pack(mode);
            expect(await texts(file), mode).not.toContain('DEVICE-STATE');
            for (const key of state) localStorage.setItem(key, '"本机"');
            await restore(file);
            // 说「本机数据处理过没有」的标记，数据换掉后要清
            for (const key of state) if (!/^amsg2_instant/.test(key)) expect(localStorage.getItem(key), key).toBe(/^palace_|^sharkpan/.test(key) ? null : '"本机"');
            for (const key of state) localStorage.setItem(key, '"DEVICE-STATE"');
        }
    });

    it('不带密钥导出时，登记过的密钥键不出现；恢复后本机的还在', async () => {
        const secrets = { 'qqBridge:token': 'SECRET-A', 'sully:weibo-session:v2': '{"cookies":"SECRET-B"}', os_xhs_spider_v3_session: '"SECRET-C"', sully_firecrawl_api_key_v1: 'SECRET-D', vr_po_admin_token: 'SECRET-F' };
        for (const [key, value] of Object.entries(secrets)) localStorage.setItem(key, value);
        localStorage.setItem('study_api_config', JSON.stringify({ baseUrl: 'https://example.test', apiKey: 'SECRET-E' }));
        expect(await texts(await pack('full', { includeApiKeys: true }))).toContain('SECRET-A');
        const file = await pack('full', { includeApiKeys: false });
        expect(await texts(file)).not.toContain('SECRET-');
        await restore(file);
        for (const [key, value] of Object.entries(secrets)) expect(localStorage.getItem(key), key).toBe(value);
        expect(JSON.parse(localStorage.getItem('study_api_config')!)).toEqual({ baseUrl: 'https://example.test', apiKey: 'SECRET-E' });
    });

    it('写在网址里的密钥同样去掉，恢复后本机的完整网址还在；正文和图片的网址不动', async () => {
        const urls: Record<string, string> = {
            'qqBridge:wsUrl': 'wss://me:SECRET-1@qq.test/Ws?Room=%E4%BD%A0&access_token=SECRET-2#x', sully_proxy_worker_url_v1: 'https://proxy.test/relay?t=SECRET-3&Keep=A%2fb',
            vr_po_base: 'https://po.test/?Key=SECRET-4', os_cloud_backup_config: JSON.stringify({ webdavUrl: 'https://me:SECRET-5@dav.test/a', password: 'SECRET-6', user: 'me' }),
            'aetheros.mcp.servers': JSON.stringify([{ id: 'm', url: 'https://mcp.test/sse?api_key=SECRET-7&mode=1', proxyUrl: 'https://p.test/#/r?k=SECRET-8&v=2', charIds: ['c'] }]),
            study_api_config: JSON.stringify({ baseUrl: 'https://llm.test/v1?x-sig=SECRET-9', apiKey: 'SECRET-10' }), sullyos_custom_app_proxy_v1: JSON.stringify({ url: 'https://ca.test/?token=SECRET-11', key: 'SECRET-12' }),
            amsg2_detached_workers_v1: JSON.stringify([{ url: 'https://old.test/?k=SECRET-13', at: 1 }]),
        };
        const prose = { id: 'c', name: '小夏', avatar: 'https://img.test/a.png?sig=KEEP-1', systemPrompt: '看 https://doc.test/?token=KEEP-2 这篇', api: { baseUrl: 'https://c.test/v1?key=SECRET-14', apiKey: 'SECRET-15', model: 'm' } };
        const db = await openSpaceDB('default');
        const seed = async () => { for (const [key, value] of Object.entries(urls)) localStorage.setItem(key, value); await commitSpaceRows(db, { characters: [prose] }); };
        await seed();
        for (const mode of ['text_only', 'media_only', 'full'] as const) {
            const file = await pack(mode, { includeApiKeys: false }), text = await texts(file);
            expect(text.match(/SECRET-\d+/g), mode).toBeNull();
            if (mode !== 'media_only') for (const kept of ['Room=%E4%BD%A0', 'Keep=A%2fb', 'https://img.test/a.png?sig=KEEP-1', 'KEEP-2', 'mode=1', '#/r?v=2']) expect(text, kept).toContain(kept);
            await restore(file);
            const plain = (value: string) => value.replace(',"charIds":["c"]', ''); // 多用户把选了哪些角色另存一处
            for (const [key, value] of Object.entries(urls)) expect(plain(localStorage.getItem(key)!), `${mode} ${key}`).toBe(plain(value));
            expect(await readSpaceRow(db, 'characters', 'c')).toMatchObject(mode === 'media_only' ? { name: '小夏' } : { avatar: prose.avatar, systemPrompt: prose.systemPrompt, api: prose.api });
        }
    });

    it('设置写到一半失败时，本机的密钥不会先被清空', async () => {
        const config = JSON.stringify({ baseUrl: 'https://example.test', apiKey: 'SECRET-E' });
        localStorage.setItem('study_api_config', config);
        localStorage.setItem('zz_future_setting', 'x');
        const file = await pack('full', { includeApiKeys: false });
        const target = Object.getPrototypeOf(localStorage), write = target.setItem;
        const written: string[] = [];
        vi.spyOn(target, 'setItem').mockImplementation(function (this: Storage, ...args: any[]) { if (args[0] === 'study_api_config') written.push(args[1]); return write.apply(this, args); });
        await restore(file);
        expect(written.length).toBeGreaterThan(0);
        expect(new Set(written)).toEqual(new Set([config]));
    });

    describe('不带密钥的备份：地址与本机不同就不填回密钥', () => {
        const api = (baseUrl: string, apiKey: string, extra = {}) => ({ baseUrl, apiKey, model: 'm', ...extra });
        const db = () => openSpaceDB('default');
        /** 用 theirs 的地址导出不带密钥的包，再换成 mine 恢复。 */
        const move = async (theirs: string, mine: string, answer = true) => {
            const put = async (host: string, key: string) => {
                await wipe();
                const values = {
                    os_api_presets: [{ id: 'p', name: '预设', config: api(host && `https://${host}/v1`, `${key}-1`, { minimaxApiKey: `${key}-2` }) }],
                    study_api_config: api(host && `https://${host}/v1`, `${key}-3`), os_remote_vector_config: { enabled: true, supabaseUrl: host && `https://${host}`, supabaseAnonKey: `${key}-4` },
                    os_cloud_backup_config: { webdavUrl: host && `https://${host}/dav`, password: `${key}-5`, githubToken: `${key}-6` },
                    'aetheros.mcp.servers': [{ id: 'm', name: 'm', url: host && `https://${host}/mcp`, token: `${key}-7`, customHeaders: [{ name: 'X-Key', value: `${key}-8` }] }],
                    sully_music_cfg_v1: { workerUrl: host && `https://${host}`, cookie: `${key}-9`, quality: 'exhigh' },
                };
                for (const [name, value] of Object.entries(values)) localStorage.setItem(name, JSON.stringify(value));
                localStorage.setItem('qqBridge:wsUrl', host && `wss://${host}`);
                localStorage.setItem('qqBridge:token', `${key}-10`);
                localStorage.setItem('sully_firecrawl_api_key_v1', `${key}-11`);
                await commitSpaceRows(await db(), { characters: [{ id: 'c', name: '小夏', api: api(host && `https://${host}/v1`, `${key}-12`) }] });
            };
            await put(theirs, 'THEIRS');
            const file = await pack('full', { includeApiKeys: false });
            await put(mine, 'MINE');
            await withApp(os => os.importSystem(file, { confirmBackendRestore: async () => answer }));
            const all = Object.fromEntries(Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)!).map(key => [key, localStorage.getItem(key)]));
            const text = JSON.stringify([all, await readSpaceRow(await db(), 'characters', 'c')]);
            return { filled: [...new Set([...text.matchAll(/MINE-(\d+)/g)].map(match => Number(match[1])))].sort((a, b) => a - b), text, unfilled: readRestoreDamagedAssets()?.unfilledSecrets };
        };
        const every = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

        it('地址相同照旧填回，只差斜杠、主机名大小写和默认端口也算相同', async () => {
            expect(await move('api.test', 'api.test')).toMatchObject({ filled: every, unfilled: undefined });
            expect(await move('api.test', 'API.test:443')).toMatchObject({ filled: every, unfilled: undefined });
        });

        it('地址不同不填，编号相同的预设也一样；固定发往官方的照旧填，并提示是哪几类', async () => {
            const moved = await move('theirs.test', 'mine.test');
            expect(moved.filled).toEqual([2, 6, 11]);
            expect([...moved.unfilled!].sort()).toEqual(['MCP 服务器', 'QQ 桥接', '云端备份', '模型接口', '远端记忆库', '音乐代理'].sort());
            expect(JSON.stringify(readRestoreDamagedAssets())).not.toMatch(/theirs|mine/i);
            expect((await move('theirs.test', '')).filled).toEqual([2, 6, 11]); // 本机没填地址，也不知道是不是同一家
        });

        it('备份里地址为空时照旧填回', async () => {
            expect((await move('', 'mine.test')).filled).toEqual(every);
        });

        it('选「仅导入数据」保留本机地址的，密钥也留着', async () => {
            const kept = await move('theirs.test', 'mine.test', false);
            expect(kept.filled).toEqual([2, 4, 5, 6, 7, 8, 9, 10, 11]);
            expect(kept.text).toContain('wss://mine.test');
            expect(kept.text).toContain('https://mine.test/mcp');
            for (const label of ['QQ 桥接', '音乐代理', 'MCP 服务器', '远端记忆库', '云端备份']) expect(kept.unfilled).not.toContain(label);
        });
    });

    it('关掉的使用统计不会被备份重新打开：导出时没改过、或备份里写着开着，恢复后都仍是关着', async () => {
        localStorage.setItem('os_analytics', '{"enabled":true}');
        const file = await pack('full'), old = await edited(file, manifest => { expect(manifest.settings).not.toHaveProperty('os_analytics'); manifest.settings.os_analytics = '{"enabled":true}'; });
        for (const each of [file, old]) {
            localStorage.setItem('os_analytics', '{"enabled":false}');
            await restore(each);
            expect(localStorage.getItem('os_analytics')).toBe('{"enabled":false}');
        }
    });

    describe('备份里带着别处的后端', () => {
        const server = (id: string, host: string, key: string, extra = {}) => ({ id, name: id, url: `https://${host}/mcp`, token: key, enabled: true, ...extra });
        /** 每个后端一组：地址和它的密钥。charIds 是选了哪些角色能用。 */
        const seed = (host: string, key: string, mcp: object[]) => {
            const values: Record<string, unknown> = {
                sully_proxy_worker_url_v1: `https://${host}/?k=${key}`, sullyos_custom_app_proxy_v1: { url: `https://ca.${host}`, key },
                'qqBridge:wsUrl': `wss://${host}`, 'qqBridge:token': key, vr_po_base: `https://po.${host}`, vr_po_admin_token: key,
                sully_music_cfg_v1: { workerUrl: `https://music.${host}`, cookie: key, quality: key },
                os_realtime_config: { weatherEnabled: key === 'theirs', xhsMcpConfig: { enabled: true, serverUrl: `https://xhs.${host}/api`, cookie: key, userXsecToken: key } },
                os_remote_vector_config: { enabled: true, initialized: true, supabaseUrl: `https://db.${host}`, supabaseAnonKey: key },
                os_cloud_backup_config: { enabled: true, provider: 'github', webdavUrl: 'https://dav.shared.test/dav/', username: key, password: key, remotePath: '/', githubOwner: key, githubToken: key },
                'aetheros.mcp.servers': mcp, future_text_setting: key,
            };
            for (const [name, value] of Object.entries(values)) localStorage.setItem(name, typeof value === 'string' ? value : JSON.stringify(value));
        };
        /** 走应用自己的存储视图写，选了哪些角色才会另存一处。 */
        const view = () => createSpaceStorage(localStorage, 'default');
        const seedView = (servers: object[]) => view().setItem('aetheros.mcp.servers', JSON.stringify(servers));
        const read = () => {
            const { future_text_setting: _text, ...all } = Object.fromEntries(['sully_proxy_worker_url_v1', 'sullyos_custom_app_proxy_v1', 'qqBridge:wsUrl', 'qqBridge:token', 'vr_po_base', 'vr_po_admin_token',
                'sully_music_cfg_v1', 'os_realtime_config', 'os_remote_vector_config', 'os_cloud_backup_config', 'future_text_setting'].map(key => [key, localStorage.getItem(key)]));
            return all;
        };
        const theirServers = [server('same', 'shared.test', 'theirs', { charIds: ['c1'] }), server('moved', 'theirs.test', 'theirs', { charIds: ['c1'] }), server('theirs-only', 'theirs.test', 'theirs', { charIds: [] })];
        const myServers = [server('same', 'shared.test', 'mine', { charIds: ['c2'] }), server('moved', 'mine.test', 'mine', { charIds: ['c2'] }), server('mine-only', 'mine.test', 'mine', { charIds: ['c2'] })];
        const prepare = async () => {
            seed('theirs.test', 'theirs', []); seedView(theirServers);
            const file = await pack('full'), theirs = read();
            await wipe();
            seed('mine.test', 'mine', []); seedView(myServers);
            return { file, theirs, mine: read() };
        };
        const run = async (file: File, answer: boolean | Error) => {
            const asked: string[][] = [];
            const done = withApp(os => os.importSystem(file, { confirmBackendRestore: async addresses => {
                asked.push(addresses);
                if (answer instanceof Error) throw answer;
                return answer;
            } }));
            await done.catch(() => undefined);
            return { asked, done };
        };

        it('只导入数据：地址和配套密钥整组留本机的，其余设置照常恢复；连接后整组换成备份的', async () => {
            const { file, theirs, mine } = await prepare();
            const { asked } = await run(file, false);
            expect(asked).toHaveLength(1);
            expect([...asked[0]].sort()).toEqual(['https://theirs.test', 'https://ca.theirs.test', 'wss://theirs.test', 'https://po.theirs.test', 'https://music.theirs.test', 'https://xhs.theirs.test/api', 'https://theirs.test/mcp',
                'https://db.theirs.test', 'https://dav.shared.test/dav/（theirs）', 'https://github.com/theirs/sully-backup'].sort());
            expect(asked[0].join()).not.toContain('k='); // 列给用户看的地址不带密钥
            const realtime = JSON.parse(theirs.os_realtime_config!);
            expect({ ...read(), os_realtime_config: null }).toEqual({ ...mine, os_realtime_config: null });
            expect(JSON.parse(read().os_realtime_config!)).toMatchObject({ weatherEnabled: realtime.weatherEnabled, xhsMcpConfig: JSON.parse(mine.os_realtime_config!).xhsMcpConfig });
            expect(localStorage.getItem('future_text_setting')).toBe('theirs');
            // MCP：地址相同的用备份的，地址不同的不要，本机原有的连同它选的角色都留下
            const servers = JSON.parse(view().getItem('aetheros.mcp.servers')!);
            expect(servers).toEqual([theirServers[0], myServers[1], myServers[2]]);

            await run(file, true);
            expect(read()).toMatchObject({ ...theirs, os_realtime_config: expect.any(String) });
            expect(JSON.parse(read().os_realtime_config!).xhsMcpConfig).toEqual(realtime.xhsMcpConfig);
            expect(JSON.parse(view().getItem('aetheros.mcp.servers')!)).toEqual(theirServers);
            expect((await run(file, true)).asked).toEqual([]); // 与本机相同就不问
        });

        it('取消时整个恢复停下，什么都不写', async () => {
            const { file, mine } = await prepare();
            const { done } = await run(file, new BackupImportCancelledError());
            await expect(done).rejects.toMatchObject({ name: 'BackupImportCancelledError' });
            // 应用启动时会给实时感知补默认项
            expect({ ...read(), os_realtime_config: null }).toEqual({ ...mine, os_realtime_config: null });
            expect(JSON.parse(read().os_realtime_config!)).toMatchObject(JSON.parse(mine.os_realtime_config!));
            expect(localStorage.getItem('future_text_setting')).toBe('mine');
        });

        it('官方地址不问，直接用备份的', async () => {
            localStorage.setItem('os_realtime_config', JSON.stringify({ xhsMcpConfig: { enabled: true, serverUrl: `${DEFAULT_PROXY_WORKER}/api`, cookie: 'theirs' } }));
            const file = await pack('full');
            await wipe();
            seed('mine.test', 'mine', []);
            expect((await run(file, false)).asked).toEqual([]);
            expect(JSON.parse(localStorage.getItem('os_realtime_config')!).xhsMcpConfig.cookie).toBe('theirs');
        });

        it('本机没有对应设置时，没同意连接的整组都不写入', async () => {
            seed('theirs.test', 'theirs', theirServers);
            const file = await pack('full');
            await wipe();
            await run(file, false);
            expect(read()).toMatchObject({ sully_proxy_worker_url_v1: null, sullyos_custom_app_proxy_v1: null, 'qqBridge:wsUrl': null, 'qqBridge:token': null, vr_po_base: null, vr_po_admin_token: null, sully_music_cfg_v1: null });
            expect(localStorage.getItem('os_realtime_config')).not.toContain('xhsMcpConfig');
            expect(localStorage.getItem('aetheros.mcp.servers')).toBe('[]');
        });

        it('迁入为新用户：不问，用户自己设置里的后端地址和密钥不带过去', async () => {
            seed('theirs.test', 'theirs', []);
            const file = await pack('full');
            const [space] = await restore(file, { asNewUsers: true });
            const own = createSpaceStorage(localStorage, space.id);
            for (const key of ['qqBridge:wsUrl', 'qqBridge:token', 'vr_po_base', 'vr_po_admin_token']) expect(own.getItem(key), key).toBeNull();
            expect(own.getItem('future_text_setting')).toBe('theirs');
        });

        it('云备份按去处认：同一家网盘不同账号、GitHub 不同仓库都要问，去处相同只差写法不问', async () => {
            const ask = async (theirs: object, mine: object) => {
                localStorage.setItem('os_cloud_backup_config', JSON.stringify(theirs));
                const file = await pack('full');
                localStorage.setItem('os_cloud_backup_config', JSON.stringify(mine));
                return (await run(file, false)).asked.flat();
            };
            const dav = (username: string, webdavUrl = 'https://dav.test/dav/') => ({ webdavUrl, username, password: 'p' }), git = (githubOwner: string, githubRepo?: string) => ({ provider: 'github', webdavUrl: '', githubOwner, githubRepo, githubToken: 't' });
            expect(await ask(dav('a'), dav('a', 'https://DAV.test/dav'))).toEqual([]);
            expect(await ask(dav('a'), dav('b'))).toEqual(['https://dav.test/dav/（a）']);
            expect(await ask(git('Me'), git('me', 'sully-backup'))).toEqual([]);
            expect(await ask(git('me', 'other'), git('me'))).toEqual(['https://github.com/me/other']);
            expect(await ask({ provider: 'github', webdavUrl: '', githubToken: 't' }, {})).toEqual(['https://github.com']);
            expect(JSON.parse(localStorage.getItem('os_cloud_backup_config')!)).toEqual({});
        });

        it('旧单用户备份：远端记忆库和云备份同样先问，没同意就整份留本机的', async () => {
            const file = new File([JSON.stringify({ timestamp: Date.now(), characters: [], messages: [], remoteVectorConfig: { enabled: true, initialized: true, supabaseUrl: 'https://db.theirs.test', supabaseAnonKey: 'theirs' },
                cloudBackupConfig: { provider: 'github', webdavUrl: '', githubOwner: 'theirs', githubToken: 'theirs' } })], 'old.json');
            const keys = ['os_remote_vector_config', 'os_cloud_backup_config'];
            seed('mine.test', 'mine', []);
            const mine = keys.map(key => localStorage.getItem(key));
            expect((await run(file, false)).asked).toEqual([['https://github.com/theirs/sully-backup', 'https://db.theirs.test'].sort().reverse()]);
            expect(keys.map(key => localStorage.getItem(key))).toEqual(mine);
            await run(file, true);
            for (const key of keys) expect(localStorage.getItem(key)).toContain('theirs');
        });

        it('主动消息的 Worker 留本机的，和它配套的 VAPID 密钥对也留着', async () => {
            const { ActiveMsgStore } = await import('./activeMsgStore');
            localStorage.setItem('push_vapid_v1', '{"vapidPublicKey":"theirs"}');
            const file = await pack('full');
            await ActiveMsgStore.saveGlobalConfig({ workerUrl: 'https://amsg.mine.test' });
            try {
                localStorage.setItem('push_vapid_v1', '{"vapidPublicKey":"mine"}');
                await restore(file);
                expect(localStorage.getItem('push_vapid_v1')).toContain('mine');
                await ActiveMsgStore.saveGlobalConfig({ workerUrl: '' });
                await restore(file);
                expect(localStorage.getItem('push_vapid_v1')).toContain('theirs');
            } finally { await ActiveMsgStore.saveGlobalConfig({ workerUrl: '' }); }
        });
    });

    describe('真实定位设置', () => {
        const KEY = 'os_user_location_privacy_v1', both = [{ id: 'default', name: '甲' }, { id: 'u_other', name: '乙' }];
        const view = (id: string) => createSpaceStorage(localStorage, id);
        const write = (id: string, characterIds?: string[], extra = {}) => view(id).setItem(KEY, JSON.stringify({ enabled: true, provider: 'basic', regions: [], ...extra, ...(characterIds && { characterIds }) }));
        const audience = (id: string) => JSON.parse(view(id).getItem(KEY)!).characterIds;

        it('导出时没有的清掉，连同每位用户选的可见角色；旧包、还有别的用户、不含密钥的包都不清', async () => {
            const file = await pack('full', {}, both), old = await edited(file, manifest => { delete manifest.settingsComplete; });
            const stripped = await pack('full', { includeApiKeys: false }, both);
            const seed = () => { write('default', ['a']); write('u_other', ['b']); };
            seed();
            saveUserSpaces([...both, { id: 'u_third', name: '丙' }]);
            await restore(file);
            saveUserSpaces(both);
            for (const kept of [old, stripped]) await restore(kept);
            expect([audience('default'), audience('u_other')]).toEqual([['a'], ['b']]);
            await restore(file);
            expect(view('default').getItem(KEY)).toBeNull();
            // 之后重新开启时，不会沿用清掉之前选的角色
            localStorage.setItem(KEY, JSON.stringify({ enabled: true, provider: 'basic', regions: [] }));
            expect([audience('default'), audience('u_other')]).toEqual([undefined, []]);
        });

        it('导出时有的：每位用户的可见角色各自回到导出时，全部和无人不混淆', async () => {
            write('default'); write('u_other', []);
            const file = await pack('full', {}, both);
            write('default', ['x']); write('u_other', ['y'], { enabled: false });
            await restore(file);
            expect([audience('default'), audience('u_other')]).toEqual([undefined, []]);
            expect(JSON.parse(view('u_other').getItem(KEY)!).enabled).toBe(true);
        });
    });

    describe('主动消息的后端连接', () => {
        const connection = (workerUrl: string, tag: string) => ({ workerUrl, serverToken: `token-${tag}`, masterKey: `master-${tag}`, userId: `user-${tag}`, enabled: true, initializedAt: 1 });
        const blank = { workerUrl: '', serverToken: '', masterKey: '', userId: '', initializedAt: undefined };
        const store = async () => (await import('./activeMsgStore')).ActiveMsgStore;
        const current = async () => { const { serverToken, masterKey, userId } = await (await store()).getGlobalConfig(); return { serverToken, masterKey, userId }; };
        const vapid = (tag: string) => JSON.stringify({ vapidPublicKey: `public-${tag}`, vapidPrivateKey: `private-${tag}` });
        /** 旧单用户备份：连接在 amsg2GlobalConfig，密钥对在 pushVapid。 */
        const single = (workerUrl: string) => new File([JSON.stringify({ timestamp: Date.now(), characters: [], messages: [], pushVapid: JSON.parse(vapid('theirs')),
            ...(workerUrl && { amsg2GlobalConfig: connection(workerUrl, 'theirs') }) })], 'old.json');
        const multi = async (workerUrl: string) => {
            await (await store()).saveGlobalConfig(workerUrl ? connection(workerUrl, 'theirs') : blank);
            localStorage.setItem('push_vapid_v1', vapid('theirs'));
            const file = await pack('full', { includeBackendConnection: true });
            await wipe();
            return file;
        };
        const seed = async (config: object) => { await (await store()).saveGlobalConfig(config); localStorage.setItem('push_vapid_v1', vapid('mine')); };
        const run = async (file: File, answer: boolean) => {
            const asked: string[][] = [];
            await withApp(os => os.importSystem(file, { confirmBackendRestore: async addresses => { asked.push(addresses); return answer; } }));
            return asked;
        };
        const pair = () => JSON.parse(localStorage.getItem('push_vapid_v1')!).vapidPublicKey;
        const mine = { serverToken: 'token-mine', masterKey: 'master-mine', userId: 'user-mine' }, theirs = { serverToken: 'token-theirs', masterKey: 'master-theirs', userId: 'user-theirs' };
        afterEach(async () => { await (await store()).saveGlobalConfig(blank); });

        it.each([['多用户', multi], ['旧单用户', async (url: string) => single(url)]] as const)('%s备份：地址不同才问，密钥对跟着 Worker 走', async (_name, make) => {
            const other = await make('https://theirs.test'), same = await make('https://mine.test/'), none = await make('');
            await seed(connection('https://mine.test', 'mine'));
            // 备份没带连接：仍连着本机那台，密钥对留本机的
            expect(await run(none, true)).toEqual([]);
            expect([await current(), pair()]).toEqual([mine, 'public-mine']);
            // 地址相同：不问，密钥以本机现用的为准
            expect(await run(same, true)).toEqual([]);
            expect([await current(), pair()]).toEqual([mine, 'public-mine']);
            // 地址不同：没同意就留本机的，同意后连同密钥对一起换
            expect(await run(other, false)).toEqual([['https://theirs.test']]);
            expect([await current(), pair()]).toEqual([mine, 'public-mine']);
            await run(other, true);
            expect([await current(), pair()]).toEqual([theirs, 'public-theirs']);
            // 本机只填了地址、没连接成功过：用上备份就是换成备份里的身份，同样要问
            await seed({ ...blank, workerUrl: 'https://mine.test' });
            expect(await run(same, false)).toEqual([['https://mine.test/']]);
            expect(await current()).toMatchObject({ serverToken: '', masterKey: '' });
            await run(same, true);
            expect([await current(), pair()]).toEqual([theirs, 'public-theirs']);
        });

        it('只有本机正连着另一台 Worker 时，才说明它的连接会被换掉', async () => {
            const file = await multi('https://theirs.test');
            localStorage.setItem('sully_proxy_worker_url_v1', 'https://proxy.theirs.test');
            const proxy = await multi('');
            const replaces = async (target: File) => {
                const seen: boolean[] = [];
                await withApp(os => os.importSystem(target, { confirmBackendRestore: async (_addresses, replacesWorker) => { seen.push(replacesWorker); return false; } }));
                return seen;
            };
            await seed(blank);
            expect(await replaces(file)).toEqual([false]);
            await seed(connection('https://mine.test', 'mine'));
            expect(await replaces(proxy)).toEqual([false]);
            expect(await replaces(file)).toEqual([true]);
        });
    });

    it('旧单用户备份不含密钥：角色、协同工作和设置的密钥都留本机的', async () => {
        const api = (apiKey: string) => ({ baseUrl: 'https://llm.test/v1', model: 'm', apiKey });
        const character = (apiKey: string) => ({ id: 'c', name: '小夏', dialogueApi: api(apiKey) }), collab = (apiKey: string) => ({ id: 'main', updatedAt: 1, immersive: api(apiKey), focused: api(apiKey) });
        const file = new File([JSON.stringify({ timestamp: Date.now(), apiKeysStripped: true, messages: [], characters: [character('')], collaborationSettings: collab(''), collaborationBackupMode: 'text_only', studyApiConfig: api('') })], 'old.json');
        const { openCollaborationSpace } = await import('../features/collaboration/store');
        const db = await openSpaceDB('default'), other = await openCollaborationSpace('default');
        await commitSpaceRows(db, { characters: [character('MINE-1')] });
        await commitSpaceRows(other, { settings: [collab('MINE-2')] });
        localStorage.setItem('study_api_config', JSON.stringify(api('MINE-3')));
        await withApp(os => os.importSystem(file));
        expect(await readSpaceRow(db, 'characters', 'c')).toMatchObject({ dialogueApi: { apiKey: 'MINE-1' } });
        expect(await readSpaceRow(other, 'settings', 'main')).toMatchObject({ immersive: { apiKey: 'MINE-2' }, focused: { apiKey: 'MINE-2' } });
        expect(JSON.parse(localStorage.getItem('study_api_config')!).apiKey).toBe('MINE-3');
        await commitSpaceRows(other, { settings: [] }, true);
    });

    describe('美化作者身份', () => {
        const IDENTITY = 'sully-beauty-author-identity-v1', SESSION = 'sully-beauty-author-session-v1', DEFAULTS = 'sully-beauty-author-defaults-v1';
        const theirs = 'A-AAAAAAAAAAAAAAAA', mine = 'A-BBBBBBBBBBBBBBBB';
        const identity = (authorCode: string, password = `password-${authorCode}`) => ({ version: 1, service: BEAUTY_SHARE_URL, authorCode, password });
        const defaults = (credit: string) => JSON.stringify({ name: '', credit, platforms: ['糯米机美化群'], contact: '', allowRemix: true, allowRedistribute: false, exportVersion: 'test', bugFeedback: 'welcome', message: '' });
        const seed = (author: string, password?: string) => {
            localStorage.setItem(IDENTITY, JSON.stringify(identity(author, password)));
            localStorage.setItem(SESSION, `会话-${author}`);
            localStorage.setItem(DEFAULTS, defaults(author));
        };
        const read = () => ({ author: JSON.parse(localStorage.getItem(IDENTITY) ?? 'null')?.authorCode ?? null, session: localStorage.getItem(SESSION), credit: JSON.parse(localStorage.getItem(DEFAULTS) ?? 'null')?.credit ?? null });
        const local = { author: mine, session: `会话-${mine}`, credit: mine };
        const multi = async (author: string | null, includeApiKeys = true, withDefaults = true) => {
            if (author) seed(author);
            if (!withDefaults) localStorage.removeItem(DEFAULTS);
            localStorage.setItem('chat_translate_lang', 'ja');
            const file = await pack('full', { includeApiKeys });
            await wipe();
            return file;
        };
        /** 旧的单用户备份：身份在 beautyAuthorLocal，默认署名在 beautyPreferences。 */
        const single = async (author: string | null, includeApiKeys = true, withDefaults = true) => new File([JSON.stringify({ timestamp: Date.now(), characters: [], messages: [], chatTranslateTargetLang: 'ja',
            ...(!includeApiKeys && { apiKeysStripped: true }), ...(author && includeApiKeys && { beautyAuthorLocal: identity(author) }),
            beautyPreferences: { version: 1, values: author && withDefaults ? { [DEFAULTS]: JSON.parse(defaults(author)) } : {} } })], 'old.json');
        const run = async (file: File, answer?: boolean | Error) => {
            const asked: unknown[] = [];
            const done = withApp(os => os.importSystem(file, answer === undefined ? {} : { confirmBeautyAuthorRestore: async conflict => {
                asked.push(conflict);
                if (answer instanceof Error) throw answer;
                return answer;
            } }));
            await done.catch(() => undefined);
            return { asked, done };
        };

        describe.each([['多用户', multi], ['旧单用户', single]] as const)('%s备份', (_name, make) => {
            it('本机没有：直接写入备份的，不问', async () => {
                const file = await make(theirs);
                expect((await run(file, false)).asked).toEqual([]);
                expect(read()).toEqual({ author: theirs, session: null, credit: theirs });
            });

            it('两边相同：不问，正在用的登录会话留着', async () => {
                const file = await make(mine);
                seed(mine);
                expect((await run(file, true)).asked).toEqual([]);
                expect(read()).toEqual(local);
            });

            it('两边不同：保留、使用备份、取消各自生效；没有询问回调时保留本机的', async () => {
                const file = await make(theirs);
                seed(mine);
                const kept = await run(file, false);
                expect(kept.asked).toEqual([{ local: mine, backup: theirs }]); // 只有作者码，没有密码
                expect(read()).toEqual(local);
                expect(localStorage.getItem('chat_translate_lang')).toBe('ja'); // 其余设置照常恢复
                await run(file);
                expect(read()).toEqual(local);

                localStorage.setItem('chat_translate_lang', 'en');
                await expect((await run(file, new BackupImportCancelledError())).done).rejects.toMatchObject({ name: 'BackupImportCancelledError' });
                expect(read()).toEqual(local);
                expect(localStorage.getItem('chat_translate_lang')).toBe('en');

                await run(file, true);
                expect(read()).toEqual({ author: theirs, session: null, credit: theirs });
            });

            it('换成备份那位、备份没带默认署名时，原来那位的署名和会话都不留', async () => {
                const file = await make(theirs, true, false);
                seed(mine);
                saveUserSpaces([{ id: 'default', name: '甲' }, { id: 'u_other', name: '乙' }]); // 还有不在包里的用户，共用设置不整套清
                await run(file, true);
                expect(read()).toEqual({ author: theirs, session: null, credit: null });
            });

            it('只有密码不同也算不同', async () => {
                const file = await make(mine);
                seed(mine, 'another-password');
                expect((await run(file, false)).asked).toEqual([{ local: mine, backup: mine }]);
                expect(localStorage.getItem(IDENTITY)).toContain('another-password');
            });

            it.each([['备份里没有身份', null, true], ['不含密钥的备份', theirs, false]] as const)('%s：不问，本机的整组原样保留', async (_case, author, includeApiKeys) => {
                const file = await make(author, includeApiKeys);
                seed(mine);
                localStorage.setItem('bm25_mode', 'local');
                expect((await run(file, true)).asked).toEqual([]);
                expect(read()).toEqual(local);
                await withApp(async () => undefined);
                expect(read()).toEqual(local);
            });
        });

        it('媒体备份和迁入为新用户不问，本机的不动', async () => {
            seed(theirs);
            const media = await pack('media_only'), full = await pack('full');
            await wipe();
            seed(mine);
            expect((await run(media, true)).asked).toEqual([]);
            const asked = vi.fn(() => true);
            await withApp(os => os.importSystem(full, { asNewUsers: true, confirmBeautyAuthorRestore: asked }));
            expect(asked).not.toHaveBeenCalled();
            expect(read()).toEqual(local);
        });

        it('保留本机的身份时，旧镜像里的这一组也留着', async () => {
            const file = await multi(null), db = await openSpaceDB('default');
            seed(mine);
            const values = { [IDENTITY]: localStorage.getItem(IDENTITY), [DEFAULTS]: localStorage.getItem(DEFAULTS), bm25_mode: 'local' };
            await commitSpaceRows(db, { assets: [{ id: 'ls_mirror_v1', data: { savedAt: 1, data: values } }] });
            await restore(file);
            const { bm25_mode: _cleared, ...kept } = values;
            // 恢复途中应用会定时重拍镜像，机器忙时会多出与本例无关的键，只核对身份与被清掉的键
            const mirror = (await readSpaceRow(db, 'assets', 'ls_mirror_v1')).data.data;
            expect(mirror).toMatchObject(kept);
            expect(mirror).not.toHaveProperty('bm25_mode');
        });
    });

    describe('各用户共用的设置', () => {
        const extra = { bm25_mode: 'local', world_home_api: '{"baseUrl":"https://later.test"}', sullyos_custom_app_proxy_v1: '{"url":"https://later.test","key":"k"}' };
        const both = [{ id: 'default', name: '甲' }, { id: 'u_other', name: '乙' }];
        const addExtra = () => { for (const [key, value] of Object.entries(extra)) localStorage.setItem(key, value); };
        const left = () => Object.keys(extra).filter(key => localStorage.getItem(key) !== null);

        it('全部用户都在包里：导出之后本机才有的一并清掉，重新启动也不会回来；本机状态和没有带走的密钥不清', async () => {
            localStorage.setItem('chat_translate_lang', 'ja');
            localStorage.setItem('browser_brave_key', 'SECRET');
            const file = await pack('full', { includeApiKeys: false });
            addExtra();
            localStorage.setItem('chat_translate_lang', 'en');
            localStorage.setItem('sullyos_reduced_blur_v1', '1');
            await withApp(async () => { const { snapshotLocalStorageMirror } = await import('./lsMirror'); await snapshotLocalStorageMirror(); });
            await restore(file);
            const check = () => {
                expect(left()).toEqual([]);
                expect(localStorage.getItem('chat_translate_lang')).toBe('ja');
                expect(localStorage.getItem('sullyos_reduced_blur_v1')).toBe('1');
                expect(localStorage.getItem('browser_brave_key')).toBe('SECRET');
            };
            check();
            await withApp(async () => undefined);
            check();
        });

        it('本机还有不在包里的用户时留着；旧包没有「共用设置是全量」的标记，也留着', async () => {
            const file = await pack('full'), old = await edited(file, manifest => { expect(manifest.settingsComplete).toBe(true); delete manifest.settingsComplete; });
            addExtra();
            saveUserSpaces(both);
            await restore(file);
            expect(left()).toEqual(Object.keys(extra));
            expect(listUserSpaces()).toHaveLength(2);
            saveUserSpaces([both[0]]);
            await restore(old);
            expect(left()).toEqual(Object.keys(extra));
            await restore(file);
            expect(left()).toEqual([]);
        });

        it('只导入数据时，留下的那几组不会被当成多出来的清掉', async () => {
            localStorage.setItem('sully_music_cfg_v1', '{"workerUrl":"https://theirs.test","cookie":"theirs"}');
            const file = await pack('full');
            await wipe();
            const mine = '{"workerUrl":"https://mine.test","cookie":"mine"}';
            localStorage.setItem('sully_music_cfg_v1', mine);
            await restore(file);
            expect(localStorage.getItem('sully_music_cfg_v1')).toBe(mine);
        });
    });

    it('照常带走的几个：手动暂停、旧 Worker 备忘、定位图标显示、补传标记；门牌进度跟着记忆整体替换', async () => {
        const kept = { amsg2_manual_paused_cron: '1', amsg2_detached_workers_v1: '[]', chat_location_pin_visible: '0', 'palace_vector_backfill:https://v.test': 'x', mp_plateBootstrapped_c: '1', mp_manualStep_c: '2' };
        const db = await openSpaceDB('default');
        await commitSpaceRows(db, { characters: [{ id: 'c', name: '小夏' }] });
        for (const [key, value] of Object.entries(kept)) localStorage.setItem(key, value);
        const file = await pack('full'), media = await pack('media_only');
        await wipe();
        localStorage.setItem('mp_plateBootstrapped_stale', '1');
        localStorage.setItem('palace_vector_upgrade_v1:https://v.test', '{"done":true}');
        await restore(media);
        expect([localStorage.getItem('mp_plateBootstrapped_stale'), localStorage.getItem('palace_vector_upgrade_v1:https://v.test')]).toEqual(['1', '{"done":true}']);
        await restore(file);
        for (const [key, value] of Object.entries(kept)) expect(localStorage.getItem(key), key).toBe(value);
        expect([localStorage.getItem('mp_plateBootstrapped_stale'), localStorage.getItem('palace_vector_upgrade_v1:https://v.test')]).toEqual([null, null]);
        expect(privateLocalExcluded('mp_pending_auto_checks_v1')).toBe(true);
        expect(privateLocalExcluded('os_user_location_privacy_v1')).toBe(true);
    });

    it('本机改过名字的表情不按原名再建一份；包里同图不同名的两个都建', async () => {
        const db = await openSpaceDB('default'), [same, other] = [await putSharedImage(new Blob(['同一张'], { type: 'image/png' })), await putSharedImage(new Blob(['另一张'], { type: 'image/png' }))];
        await commitSpaceRows(db, { emojis: [{ name: '原名', url: same, contentHash: 'h1' }, { name: '甲', url: other, contentHash: 'h2' }, { name: '乙', url: other, contentHash: 'h2' }] });
        const media = await pack('media_only');
        await commitSpaceRows(db, { emojis: [{ name: '改过的名字', url: same, contentHash: 'h1' }] }, true);
        await restore(media);
        expect((await readSpaceStore(db, 'emojis')).map(row => row.name).sort()).toEqual(['乙', '改过的名字', '甲'].sort());
    });

    it('只导媒体备份：缺的表情连同分类补回，名字齐全；本机已有的分类不改名', async () => {
        const db = await openSpaceDB('default'), url = await putSharedImage(new Blob(['表情'], { type: 'image/png' }));
        const categories = [{ id: 'cat-new', name: '猫猫' }, { id: 'cat-kept', name: '原名' }];
        const emojis = [{ name: '开心', url, categoryId: 'cat-new' }, { name: '难过', url, categoryId: 'cat-kept' }, { name: '本机改过', url, categoryId: 'cat-kept' }];
        await commitSpaceRows(db, { emojis, emoji_categories: categories });
        const media = await pack('media_only');
        await wipe();
        const mine = { name: '本机改过', url: 'https://example.test/mine.png', categoryId: 'cat-kept' };
        await commitSpaceRows(db, { emojis: [mine], emoji_categories: [{ id: 'cat-kept', name: '改过的名字' }] });
        await restore(media);
        const byName = Object.fromEntries((await readSpaceStore(db, 'emojis')).map(row => [row.name, row]));
        expect(byName).toMatchObject({ 开心: emojis[0], 难过: emojis[1], 本机改过: mine });
        expect(await (await getBlobForRef(byName['开心'].url))!.text()).toBe('表情');
        expect(await readSpaceRow(db, 'emoji_categories', 'cat-new')).toMatchObject(categories[0]);
        expect(await readSpaceRow(db, 'emoji_categories', 'cat-kept')).toMatchObject({ name: '改过的名字' });
    });
});

