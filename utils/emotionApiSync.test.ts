import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CharacterProfile } from '../types';
import { claimEmotionApiMigration } from './apiSlotSync';
import { EMOTION_API_MIGRATED_KEY } from './apiSlots';
import { backupHasLegacyEmotionApi, GLOBAL_EMOTION_API_SINCE, spaceArchiveHasLegacyEmotionApi } from './backupImportPolicy';

// 情绪 API 只认全局 apiConfig.emotionApi。角色身上的旧字段 emotionConfig.api 曾作为镜像按空间同步，
// 其他用户空间的镜像会过期，读它就会用上旧 Key，或把用户清空的情绪 API 捞回全局。
const API = { baseUrl: 'https://emo.example/v1', apiKey: 'k', model: 'm' };
const char = (id: string, api?: typeof API) => ({ id, name: id, emotionConfig: { enabled: true, ...(api ? { api } : {}) } }) as unknown as CharacterProfile;
const memoryStorage = () => {
    const map = new Map<string, string>();
    return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } };
};

describe('情绪 API 只认全局设置', () => {
    it('运行时代码不读角色身上的 emotionConfig.api', () => {
        // 只有一次性迁移和导入旧备份前的提醒可以读旧字段
        const allowed = new Set(['types.ts', 'utils/apiSlotSync.ts', 'utils/backupImportPolicy.ts']);
        const root = path.resolve(__dirname, '..');
        const offenders: string[] = [];
        const walk = (dir: string) => {
            for (const name of readdirSync(dir)) {
                if (['node_modules', 'dist', '.git', 'test', 'worker'].includes(name) || name.startsWith('.')) continue;
                const full = path.join(dir, name);
                if (statSync(full).isDirectory()) { walk(full); continue; }
                if (!/\.(ts|tsx)$/.test(name) || /\.test\.tsx?$/.test(name)) continue;
                const rel = path.relative(root, full).split(path.sep).join('/');
                // 注释里举例的字段路径不算读取
                const code = readFileSync(full, 'utf8').split('\n').filter(line => !/^\s*(\/\/|\/?\*)/.test(line)).join('\n');
                if (!allowed.has(rel) && /emotionConfig\??\.api\b/.test(code)) offenders.push(rel);
            }
        };
        walk(root);
        expect(offenders).toEqual([]);
    });

    it('迁移每台设备只跑一次，之后全局留空不会从角色旧字段捞回来', () => {
        const storage = memoryStorage();
        expect(claimEmotionApiMigration(storage, undefined, [char('a', API)], [])).toMatchObject(API);
        expect(storage.getItem(EMOTION_API_MIGRATED_KEY)).toBe('1');
        // 用户清空了情绪 API，另一个空间的角色还带着旧字段
        expect(claimEmotionApiMigration(storage, undefined, [char('b', API)], [])).toBeUndefined();
    });

    it('全局已有情绪 API 时不迁移，也记下已迁移', () => {
        const storage = memoryStorage();
        expect(claimEmotionApiMigration(storage, API, [char('a', { ...API, apiKey: 'old' })], [])).toBeUndefined();
        expect(storage.getItem(EMOTION_API_MIGRATED_KEY)).toBe('1');
    });
});

describe('导入旧备份前的情绪 API 提醒', () => {
    const before = GLOBAL_EMOTION_API_SINCE - 1;

    it('单用户备份：旧版本导出、无全局情绪 API、有角色带旧字段才提醒', async () => {
        expect(await backupHasLegacyEmotionApi({ timestamp: before, apiConfig: {}, characters: [char('a', API)] })).toBe(true);
        expect(await backupHasLegacyEmotionApi({ apiConfig: {}, characters: [char('a', API)] })).toBe(true);
        expect(await backupHasLegacyEmotionApi({ timestamp: before, apiConfig: { emotionApi: API }, characters: [char('a', API)] })).toBe(false);
        expect(await backupHasLegacyEmotionApi({ timestamp: GLOBAL_EMOTION_API_SINCE, apiConfig: {}, characters: [char('a', API)] })).toBe(false);
        expect(await backupHasLegacyEmotionApi({ timestamp: before, apiConfig: {}, characters: [char('a')] })).toBe(false);
    });

    it('多用户备份：没有迁移标记和全局情绪 API 时逐页查角色', async () => {
        const pages: Record<string, string> = {
            'spaces/default/characters.0.json': JSON.stringify([char('a')]),
            'spaces/u_x/characters.0.json': JSON.stringify([char('b', API)]),
        };
        const read = async (p: string) => pages[p];
        const spaces = [{ stores: { characters: ['spaces/default/characters.0.json'] } }, { stores: { characters: ['spaces/u_x/characters.0.json'] } }];
        expect(await spaceArchiveHasLegacyEmotionApi({ settings: { os_api_config: '{}' }, spaces }, read)).toBe(true);
        expect(await spaceArchiveHasLegacyEmotionApi({ settings: { os_api_config: JSON.stringify({ emotionApi: API }) }, spaces }, read)).toBe(false);
        expect(await spaceArchiveHasLegacyEmotionApi({ settings: { [EMOTION_API_MIGRATED_KEY]: '1' }, spaces }, read)).toBe(false);
        expect(await spaceArchiveHasLegacyEmotionApi({ settings: {}, spaces: spaces.slice(0, 1) }, read)).toBe(false);
    });
});
