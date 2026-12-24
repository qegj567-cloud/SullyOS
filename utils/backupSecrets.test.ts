import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { DB, openSpaceDB } from './db';
import { saveUserSpaces, createSpaceStorage, rawSpaceStorage } from './userSpaces';
import { commitSpaceRows, readSpaceStore } from './userSpaceData';
import { exportUserSpaces, importUserSpaces, privateLocalExcluded } from './userSpaceBackup';
import { openCollaborationSpace } from '../features/collaboration/store';
import { USER_LOCATION_STORAGE_KEY } from './userLocationPrivacy';
import { scanPlaintextSecrets } from './exportGuard';
import {
    captureLocalSecrets, localSecretRule, restoreLocalSecrets, STORE_SECRETS,
    stripLocalValue, stripSingleBackupSettings, stripStoreRow,
} from './backupSecrets';

/** 每个密钥都带这个记号：导出的整份文本里出现它就是漏了。 */
const MARK = 'SECRETMARK';
const secret = (name: string) => `sk-${MARK}${name}0123456789abcdef`;
const KEEP = { includeBackendConnection: false, includeApiKeys: true };
const STRIP = { includeBackendConnection: false, includeApiKeys: false };

const localSettings = (): Record<string, string> => ({
    os_api_config: JSON.stringify({
        baseUrl: 'https://main.example/v1', model: 'main-model', apiKey: secret('main'), temperature: 0.7,
        visionApi: { baseUrl: 'https://vision.example/v1', model: 'v', apiKey: secret('vision') },
        companionVideoProfiles: { minimax: { provider: 'minimax', baseUrl: 'https://video.example', model: 'm', apiKey: secret('video') } },
        minimaxApiKey: secret('minimax'),
    }),
    os_api_presets: JSON.stringify([{ id: 'p1', name: '常用', config: { baseUrl: 'https://preset.example/v1', model: 'pm', apiKey: secret('preset') } }]),
    os_realtime_config: JSON.stringify({
        weatherEnabled: true, weatherApiKey: secret('weather'), weatherCity: '北京', notionApiKey: secret('notion'),
        feishuAppSecret: secret('feishu'), xhsMcpConfig: { enabled: true, serverUrl: 'https://xhs.example', cookie: secret('cookie') }, cacheMinutes: 10,
    }),
    'aetheros.mcp.servers': JSON.stringify([{
        id: 'm1', name: '工具', url: 'https://mcp.example', enabled: true, token: secret('mcp'),
        customHeaders: [{ name: 'X-Key', value: secret('header') }], proxyKey: secret('proxy'),
    }]),
    sullyos_custom_app_proxy_v1: JSON.stringify({ url: 'https://sullyos-proxy.example.workers.dev', key: secret('app-proxy') }),
    os_cloud_backup_config: JSON.stringify({ provider: 'github', username: 'me', password: secret('dav'), githubToken: secret('github') }),
    push_vapid_v1: JSON.stringify({ vapidPublicKey: 'public-part', vapidPrivateKey: secret('vapid') }),
    browser_brave_key: secret('brave'),
    'aetheros.luckin.mcpToken': secret('luckin'),
    amsg2_pending_llm_creds: JSON.stringify({ apiKey: secret('pending') }),
    [USER_LOCATION_STORAGE_KEY]: JSON.stringify({ enabled: false, regions: [], provider: 'amap', amapKey: `amap${MARK}key` }),
    // 每个用户自己的（不共用）
    sully_video_parse_key_v1: secret('parse'),
    vr_world_api: JSON.stringify({ model: 'old-vr', apiKey: secret('old-vr') }),
    os_theme: JSON.stringify({ wallpaper: '', fontSize: 15 }),
});

const dbRows = () => ({
    characters: [{
        id: 'c1', name: '小明', memories: [],
        dialogueApi: { baseUrl: 'https://char.example/v1', model: 'cm', apiKey: secret('char') },
        emotionConfig: { enabled: true, api: { baseUrl: 'https://emo.example', model: 'em', apiKey: secret('emotion') } },
        vrState: { api: { baseUrl: 'https://vr.example', model: 'vm', apiKey: secret('vrstate') } },
    }],
    assets: [{ id: 'desktop_pet_api', data: JSON.stringify({ config: { model: 'pet', apiKey: secret('pet') } }) },
        { id: 'friend_feed_api', data: JSON.stringify({ baseUrl: 'https://feed.example', model: 'fm', apiKey: secret('feed') }) }],
    vr_settings: [{ id: 'api', config: { baseUrl: 'https://vrset.example', model: 'vs', apiKey: secret('vrset') } }],
    worlds: [{ id: 'w1', name: '世界', api: { baseUrl: 'https://world.example', model: 'wm', apiKey: secret('world') } }],
    life_sim: [{ id: 'main', independentApiConfig: { baseUrl: 'https://sim.example', model: 'sm', apiKey: secret('sim') } }],
    // 自定义 App 的密钥：键是「密钥 id|主机」
    custom_apps: [{
        id: 'demo.weather', source: 'file', installedAt: 1, updatedAt: 1, disabled: false, code: 'sully.launch();', icon: '',
        manifest: {
            id: 'demo.weather', name: '天气', version: '1', author: '小明', description: '', api: 3, permissions: ['network'], requiredPermissions: [], modelPurposes: [],
            requests: [{ id: 'now', label: '查天气', method: 'GET', url: 'https://api.example.com/?k={secret:key}' }],
            secrets: [{ id: 'key', label: '天气服务的 Key', host: 'api.example.com' }],
        },
        secretValues: { 'key|api.example.com': secret('app-secret') },
    }],
});
const collabSettings = () => ({
    id: 'main', updatedAt: 1,
    immersive: { baseUrl: 'https://imm.example', model: 'im', apiKey: secret('immersive'), stream: true, temperature: 1 },
    focused: { baseUrl: 'https://foc.example', model: 'fo', apiKey: secret('focused'), stream: true, temperature: 1 },
});

async function seedDevice() {
    const view = createSpaceStorage(rawSpaceStorage!, 'default');
    for (const [key, value] of Object.entries(localSettings())) view.setItem(key, value);
    await commitSpaceRows(await openSpaceDB('default'), dbRows());
    await commitSpaceRows(await openCollaborationSpace('default'), { settings: [collabSettings()] });
}

/** 这台设备上默认用户能看到的全部密钥位置的当前值，用来比对恢复前后。 */
async function deviceState() {
    const view = createSpaceStorage(rawSpaceStorage!, 'default');
    const db = await openSpaceDB('default');
    const local = Object.fromEntries(Object.keys(localSettings()).map(key => [key, view.getItem(key)]));
    // assets 只看登记过的行：恢复时会顺带写进用户目录（user_spaces_catalog_v1），跟密钥无关。
    const stores = Object.fromEntries(await Promise.all(Object.keys(dbRows()).map(async store =>
        [store, (await readSpaceStore(db, store)).filter(row => store !== 'assets' || row.id === 'friend_feed_api' || row.id === 'desktop_pet_api')])));
    const collab = await readSpaceStore(await openCollaborationSpace('default'), 'settings');
    return { local, stores, collab };
}

async function zipText(blob: Blob): Promise<{ texts: string[]; manifest: any }> {
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const texts: string[] = [];
    for (const file of Object.values(zip.files)) if (!file.dir && !file.name.endsWith('.bin')) texts.push(await file.async('string'));
    return { texts, manifest: JSON.parse(await zip.file('user-spaces.json')!.async('string')) };
}

beforeEach(async () => {
    localStorage.clear();
    saveUserSpaces([{ id: 'default', name: '甲' }, { id: 'u_other', name: '乙' }]);
    for (const id of ['default', 'u_other']) {
        const db = await openSpaceDB(id);
        await commitSpaceRows(db, Object.fromEntries(Array.from(db.objectStoreNames).filter(n => n !== 'blob_assets').map(n => [n, []])), true);
        await commitSpaceRows(await openCollaborationSpace(id), { settings: [] }, true);
    }
});

describe('多用户格式', () => {
    it('关掉开关导出：整份文件里找不到任何登记过的密钥，其余设置照常带上', async () => {
        await seedDevice();
        const { texts, manifest } = await zipText(await exportUserSpaces('full', 'all', undefined, STRIP));
        expect(manifest.apiKeysStripped).toBe(true);
        for (const text of texts) expect(text).not.toContain(MARK);
        // 换一种看法再查一遍：导出体检扫描不到明文密钥
        const settings = Object.fromEntries(Object.entries(manifest.settings as Record<string, string>).map(([k, v]) => [k, (() => { try { return JSON.parse(v); } catch { return v; } })()]));
        expect(scanPlaintextSecrets(settings)).toEqual([]);
        const api = JSON.parse(manifest.settings.os_api_config);
        expect(api).toMatchObject({ baseUrl: 'https://main.example/v1', model: 'main-model', apiKey: '', minimaxApiKey: '' });
        expect(manifest.settings).not.toHaveProperty('browser_brave_key');
        expect(manifest.settings).not.toHaveProperty('amsg2_pending_llm_creds');
        expect(manifest.userLocation.settings).toMatchObject({ provider: 'amap', enabled: false });
        expect(manifest.userLocation.settings.amapKey).toBeFalsy();
        const own = manifest.spaces.find((s: any) => s.id === 'default');
        expect(own.local).not.toHaveProperty('sully_video_parse_key_v1');
        expect(own.local.os_theme).toBeDefined();
    });

    it('默认（开关开着）导出照旧带密钥，包头不标记', async () => {
        await seedDevice();
        const { texts, manifest } = await zipText(await exportUserSpaces('full', 'all', undefined, KEEP));
        expect(manifest.apiKeysStripped).toBeUndefined();
        expect(texts.join('\n')).toContain(secret('char'));
        expect(texts.join('\n')).toContain(secret('immersive'));
    });

    it('开着高德定位时去掉 Key 就恢复不了，整份定位设置不带', async () => {
        await seedDevice();
        createSpaceStorage(rawSpaceStorage!, 'default').setItem(USER_LOCATION_STORAGE_KEY, JSON.stringify({ enabled: true, regions: [], provider: 'amap', amapKey: `amap${MARK}key` }));
        const { manifest } = await zipText(await exportUserSpaces('full', 'all', undefined, STRIP));
        expect(manifest.userLocation).toBeUndefined();
    });

    it('恢复不含密钥的备份：本机已有的密钥全部保留，备份里的其余设置照常生效', async () => {
        await seedDevice();
        const before = await deviceState();
        const blob = await exportUserSpaces('full', 'all', undefined, STRIP);
        // 导出之后本机改了模型名：恢复后应当回到备份里的值，密钥则是本机的
        const view = createSpaceStorage(rawSpaceStorage!, 'default');
        view.setItem('os_api_config', JSON.stringify({ ...JSON.parse(view.getItem('os_api_config')!), model: 'changed-after-export' }));
        await importUserSpaces(await JSZip.loadAsync(await blob.arrayBuffer()));
        expect(await deviceState()).toEqual(before);
    });

    it('恢复不含密钥的备份到没有密钥的设备：密钥位置留空，其余设置照常恢复', async () => {
        await seedDevice();
        const blob = await exportUserSpaces('full', 'all', undefined, STRIP);
        localStorage.clear();
        saveUserSpaces([{ id: 'default', name: '甲' }, { id: 'u_other', name: '乙' }]);
        const db = await openSpaceDB('default');
        await commitSpaceRows(db, Object.fromEntries(Object.keys(dbRows()).map(store => [store, []])), true);
        await commitSpaceRows(await openCollaborationSpace('default'), { settings: [] }, true);
        await importUserSpaces(await JSZip.loadAsync(await blob.arrayBuffer()));
        const after = await deviceState();
        expect(JSON.stringify(after)).not.toContain(MARK);
        expect(JSON.parse(after.local.os_api_config!)).toMatchObject({ baseUrl: 'https://main.example/v1', apiKey: '' });
        expect(after.local.browser_brave_key).toBeNull();
        expect(after.stores.characters[0].dialogueApi).toMatchObject({ baseUrl: 'https://char.example/v1', apiKey: '' });
        expect(after.collab[0].immersive).toMatchObject({ baseUrl: 'https://imm.example', apiKey: '' });
    });

    it('恢复带密钥的备份：备份里的密钥覆盖本机的', async () => {
        await seedDevice();
        const before = await deviceState();
        const blob = await exportUserSpaces('full', 'all', undefined, KEEP);
        const view = createSpaceStorage(rawSpaceStorage!, 'default');
        view.setItem('os_api_config', JSON.stringify({ ...JSON.parse(view.getItem('os_api_config')!), apiKey: 'sk-device-only-0123456789' }));
        await commitSpaceRows(await openSpaceDB('default'), { characters: [{ ...dbRows().characters[0], dialogueApi: { baseUrl: 'x', model: 'y', apiKey: 'sk-device-only-0123456789' } }] });
        await importUserSpaces(await JSZip.loadAsync(await blob.arrayBuffer()));
        expect(await deviceState()).toEqual(before);
    });

    it('迁入为独立用户：新用户里不出现本机任何用户的密钥', async () => {
        await seedDevice();
        const blob = await exportUserSpaces('full', 'current', undefined, STRIP);
        const created = await importUserSpaces(await JSZip.loadAsync(await blob.arrayBuffer()), false, { asNewUsers: true });
        expect(created).toHaveLength(1);
        const id = created[0].id;
        const db = await openSpaceDB(id);
        const rows = await Promise.all(Object.keys(dbRows()).map(store => readSpaceStore(db, store)));
        const collab = await readSpaceStore(await openCollaborationSpace(id), 'settings');
        const view = createSpaceStorage(rawSpaceStorage!, id);
        expect(view.getItem('sully_video_parse_key_v1')).toBeNull();
        expect(JSON.stringify([rows, collab])).not.toContain(MARK);
        expect(rows[0][0].dialogueApi).toMatchObject({ baseUrl: 'https://char.example/v1', apiKey: '' });
        // 本机原来那个用户的密钥不受影响
        expect(JSON.stringify(await deviceState())).toContain(secret('char'));
    });
});

describe('单用户格式', () => {
    it('设置字段和各表的行去掉密钥后找不到任何登记过的密钥，其余内容不变', () => {
        const local = localSettings();
        const backupData: Record<string, any> = {
            apiConfig: JSON.parse(local.os_api_config),
            apiPresets: JSON.parse(local.os_api_presets),
            realtimeConfig: JSON.parse(local.os_realtime_config),
            cloudBackupConfig: JSON.parse(local.os_cloud_backup_config),
            pushVapid: JSON.parse(local.push_vapid_v1),
            checkPhoneApi: { baseUrl: 'https://phone.example', model: 'p', apiKey: secret('phone') },
            memoryPalaceConfig: { embedding: { baseUrl: 'e', apiKey: secret('embed'), model: 'e', dimensions: 1 }, rerank: { enabled: true, baseUrl: 'r', apiKey: secret('rerank'), model: 'r', topN: 3 }, lightLLM: { baseUrl: 'l', apiKey: secret('light'), model: 'l' } },
            studyApiConfig: { baseUrl: 's', apiKey: secret('study'), model: 's' },
            remoteVectorConfig: { enabled: true, supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: secret('supabase') },
            browserConfig: { braveKey: secret('brave'), useRealSearch: true },
            beautyAuthorLocal: { version: 1, service: 'x', authorCode: 'A-0123456789ABCDEF', password: secret('beauty') },
            userLocationSettings: JSON.parse(local[USER_LOCATION_STORAGE_KEY]),
            collaborationSettings: collabSettings(),
            mcpLocal: { 'aetheros.mcp.servers': local['aetheros.mcp.servers'], 'aetheros.mcp.useNativeTools': '1' },
            luckinLocal: { 'aetheros.luckin.mcpToken': secret('luckin'), 'aetheros.luckin.mcpEnabled': '1' },
            mcdLocal: { 'aetheros.mcd.mcpToken': secret('mcd') },
            worldHomeLocal: { world_home_api: JSON.stringify({ baseUrl: 'w', apiKey: secret('home'), model: 'w' }), world_custom_styles: '[]' },
            theme: { fontSize: 15 },
        };
        stripSingleBackupSettings(backupData);
        const rows = Object.entries(dbRows()).flatMap(([store, list]) => list.map(row => stripStoreRow(store, row)));
        const mirror = stripStoreRow('assets', { id: 'ls_mirror_v1', data: { savedAt: 1, data: { os_api_config: local.os_api_config, browser_brave_key: secret('brave'), os_theme: '{}' } } });
        const all = JSON.stringify([backupData, rows, mirror]);
        expect(all).not.toContain(MARK);
        // 扫描把「author」也当成凭据字段名，自定义 App 的 manifest 里有它
        expect(scanPlaintextSecrets(JSON.parse(all)).filter(hit => !hit.path.endsWith('.author'))).toEqual([]);
        expect(backupData.beautyAuthorLocal).toBeUndefined();
        expect(backupData.browserConfig).toEqual({ braveKey: '', useRealSearch: true });
        expect(backupData.luckinLocal).toEqual({ 'aetheros.luckin.mcpEnabled': '1' });
        expect(backupData.apiConfig).toMatchObject({ baseUrl: 'https://main.example/v1', model: 'main-model', temperature: 0.7 });
        expect(backupData.theme).toEqual({ fontSize: 15 });
        expect(mirror.data.data.os_theme).toBe('{}');
        expect(mirror.data.data).not.toHaveProperty('browser_brave_key');
    });

    it('不改传进来的行：导出副本去掉密钥，库里那份不动', () => {
        const row = dbRows().characters[0];
        const stripped = stripStoreRow('characters', row);
        expect(stripped).not.toBe(row);
        expect(row.dialogueApi.apiKey).toBe(secret('char'));
        expect(stripStoreRow('messages', row)).toBe(row);
        expect(stripStoreRow('assets', { id: 'wallpaper', data: secret('x') })).toEqual({ id: 'wallpaper', data: secret('x') });
    });

    it('恢复前抄下、写完填回：整表覆盖和设置覆盖后本机的密钥都回来了；本机没有的保持空', async () => {
        await seedDevice();
        const before = await deviceState();
        const target = { storage: localStorage, db: await openSpaceDB('default'), collab: await openCollaborationSpace('default') };
        const kept = await captureLocalSecrets(target);
        // 模拟单用户恢复：表整表换成备份里去掉密钥的行，设置写成备份里的值
        await DB.importFullData({
            characters: dbRows().characters.map(row => stripStoreRow('characters', row)),
            worlds: dbRows().worlds.map(row => stripStoreRow('worlds', row)),
            vrSettings: dbRows().vr_settings.map(row => stripStoreRow('vr_settings', row)),
            assets: dbRows().assets.map(row => stripStoreRow('assets', row)),
            customApps: dbRows().custom_apps.map(row => stripStoreRow('custom_apps', row)),
        } as any);
        await commitSpaceRows(target.collab, { settings: [stripStoreRow('collab_settings', collabSettings())] });
        await commitSpaceRows(target.db, { life_sim: dbRows().life_sim.map(row => stripStoreRow('life_sim', row)) });
        for (const [key, value] of Object.entries(localSettings())) {
            const stripped = stripLocalValue(key, value);
            if (stripped === undefined) localStorage.removeItem(key); else localStorage.setItem(key, stripped);
        }
        expect(JSON.stringify(await deviceState())).not.toContain(MARK);
        await restoreLocalSecrets(target, kept);
        expect(await deviceState()).toEqual(before);
    });
});

describe('登记表', () => {
    it('已知存密钥的本地设置键都登记了', () => {
        const known = [
            'os_api_config', 'os_api_presets', 'check_phone_api', 'study_api_config', 'world_home_api', 'vr_world_api', 'os_memory_palace_config',
            'os_realtime_config', 'os_remote_vector_config', 'os_cloud_backup_config', 'push_vapid_v1', 'aetheros.mcp.servers', 'sullyos_custom_app_proxy_v1',
            'sully_music_cfg_v1', USER_LOCATION_STORAGE_KEY, 'browser_brave_key', 'sully_firecrawl_api_key', 'sully_firecrawl_api_key_v1',
            'sully:tikhub:key:v1', 'sully_video_parse_key_v1', 'vr_po_admin_token', 'aetheros.luckin.mcpToken', 'aetheros.mcd.mcpToken',
            'sully-beauty-author-identity-v1', 'sully-beauty-author-session-v1', 'amsg2_pending_llm_creds', 'amsg2_llm_cred_fingerprints',
            // 按名字规律共用的 API 配置键
            'some_new_api_config', 'some_new_api_key',
        ];
        for (const key of known) expect(localSecretRule(key), key).toBeDefined();
        expect(localSecretRule('os_theme')).toBeUndefined();
    });

    it('已知存密钥的表都登记了', () => {
        expect(Object.keys(STORE_SECRETS).sort()).toEqual(['assets', 'characters', 'collab_settings', 'custom_apps', 'life_sim', 'vr_settings', 'worlds']);
    });

    it('代码里名字像密钥的本地设置键，要么登记了，要么是不进备份的设备状态', () => {
        // 抓 localStorage 读写和全大写常量赋值里出现的键名；新加一个存密钥的键而没登记，这里会挂。
        const notSecret = new Set(['llm-credentials', 'home-secrets-updated']);
        const patterns = [
            /(?:localStorage|storage)\.(?:getItem|setItem|removeItem)\(\s*['"`]([^'"`$]+)['"`]/g,
            /\b[A-Z][A-Z0-9_]*\s*=\s*['"`]([a-z][^'"`\s$]*)['"`]/g,
        ];
        const root = path.resolve(__dirname, '..');
        const found = new Set<string>();
        const walk = (dir: string) => {
            for (const entry of readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) { if (entry.name !== 'node_modules') walk(full); continue; }
                if (!/\.tsx?$/.test(entry.name) || /\.test\./.test(entry.name)) continue;
                const text = readFileSync(full, 'utf8');
                for (const pattern of patterns) for (const match of text.matchAll(pattern)) {
                    const key = match[1];
                    // keyboard 里的 key 不是密钥的意思
                    if (/(?:key(?!board)|token|secret|password|cookie|cred)/i.test(key) && /[_.:-]/.test(key) && !/^https?:/.test(key)) found.add(key);
                }
            }
        };
        for (const dir of ['utils', 'apps', 'components', 'context', 'features', 'hooks']) walk(path.join(root, dir));
        expect(found.size).toBeGreaterThan(5);
        const unregistered = [...found].filter(key => !localSecretRule(key) && !privateLocalExcluded(key) && !notSecret.has(key));
        expect(unregistered).toEqual([]);
    });

    it('安卓推送的设备令牌属于设备状态，不进备份', () => {
        expect(privateLocalExcluded('amsg2_fcm_token_v1')).toBe(true);
    });
});

describe('单用户导出、恢复和自动备份的接线', () => {
    const source = readFileSync(path.resolve(__dirname, '../context/OSContext.tsx'), 'utf8');
    it('单用户导出去掉设置和表里的密钥，恢复前抄下、恢复后填回', () => {
        expect(source).toContain('stripSingleBackupSettings(backupData');
        expect(source).toContain('stripStoreRow(storeName, item)');
        expect(source).toContain('stripStoreRow(storeName, row)');
        expect(source).toMatch(/data\.apiKeysStripped === true[\s\S]{0,400}captureLocalSecrets\(/);
        expect(source).toContain('restoreLocalSecrets(secretTarget, keptSecrets)');
    });
    it('个人云备份两样都带', () => {
        expect(source).toContain("exportSystem(mode, { userScope: 'all', includeBackendConnection: true, includeApiKeys: true })");
    });
});
