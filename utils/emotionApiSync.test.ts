import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DB } from './db';
import { flushCharacterSafetySnapshots } from './characterSafetySnapshots';
import type { CharacterProfile } from '../types';

// 恢复备份时，设置里带情绪 API 会触发「同步到所有角色」。同步若拿界面状态里的角色整条回写，
// 那时内存里还是恢复前的旧角色，会把刚恢复的角色覆盖掉、把备份里没有的旧角色写回来。
const char = (id: string, name: string, emotionConfig?: { enabled: boolean }) => ({
    id, name, avatar: '', description: '', systemPrompt: '', memories: [],
    ...(emotionConfig ? { emotionConfig } : {}),
}) as unknown as CharacterProfile;
const API = { baseUrl: 'https://emo.example/v1', apiKey: 'k', model: 'm' };

describe('情绪 API 同步到所有角色', () => {
    afterEach(() => flushCharacterSafetySnapshots());

    it('只改库里现有记录的 emotionConfig，其余字段与角色集合不动', async () => {
        await DB.saveCharacter(char('emo-sync-a', '恢复后的名字', { enabled: true }));
        await DB.saveCharacter(char('emo-sync-b', '另一个', { enabled: false }));
        const before = (await DB.getAllCharacters()).length;

        expect(await DB.saveEmotionApiToAllCharacters(API)).toBe(0);

        const all = await DB.getAllCharacters();
        const a = all.find(c => c.id === 'emo-sync-a')!;
        const b = all.find(c => c.id === 'emo-sync-b')!;
        expect(all).toHaveLength(before);
        expect(a.name).toBe('恢复后的名字');
        expect(a.emotionConfig).toEqual({ enabled: true, api: API });
        expect(b.emotionConfig).toEqual({ enabled: false, api: API });

        await DB.saveEmotionApiToAllCharacters(undefined);
        expect((await DB.getAllCharacters()).find(c => c.id === 'emo-sync-a')!.emotionConfig).toEqual({ enabled: true });
    });

    it('库里没有 emotionConfig 的老角色按默认开启处理，不会被同步关掉', async () => {
        await DB.saveCharacter(char('emo-sync-legacy', '老角色'));
        await DB.saveEmotionApiToAllCharacters(API);
        expect((await DB.getAllCharacters()).find(c => c.id === 'emo-sync-legacy')!.emotionConfig).toEqual({ enabled: true, api: API });
    });

    it('OSContext 的同步不拿内存里的角色写库', () => {
        // OSContext 没法直接跑，按源码钉住：同步函数体里不能再出现整条保存角色
        const source = readFileSync(path.resolve(__dirname, '../context/OSContext.tsx'), 'utf8');
        const start = source.indexOf('const syncEmotionApiToAllCharacters');
        const body = source.slice(start, source.indexOf('\n  };', start));
        expect(start).toBeGreaterThan(-1);
        expect(body).toContain('DB.saveEmotionApiToAllCharacters');
        expect(body).not.toMatch(/\bsaveCharacter\b|updateCharacter|persistCharacterWithHomeMessages/);
    });
});
