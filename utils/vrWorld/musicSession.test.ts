// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type { APIConfig, CharacterProfile, UserProfile } from '../../types';
import { DB } from '../db';
import { clearAll } from '../musicCache';
import { safeFetchJson } from '../safeApi';
import { runVRSession } from './runSession';

vi.mock('../db', () => ({ DB: {
    getCharacter: async (id: string) => ({ id }),
    getVRNovels: async () => [], getEmojis: async () => [], getEmojiCategories: async () => [],
    getVRMusicRoom: vi.fn(), saveVRMusicRoom: vi.fn(), saveMessage: vi.fn(),
} }));
vi.mock('../chatContextRange', () => ({ loadCharacterContextMessages: async () => [] }));
vi.mock('../chatRequestPayload', () => ({ buildChatRequestPayload: async () => ({ systemPrompt: '', cleanedApiMessages: [] }) }));
vi.mock('../safeApi', async original => ({ ...await original<typeof import('../safeApi')>(), safeFetchJson: vi.fn() }));
vi.mock('../memoryPalace/autoArchive', () => ({ processNewMessagesWithAutoArchive: vi.fn() }));
vi.mock('./vrApi', () => ({ getVRApi: async () => null, logVRApiCall: vi.fn() }));

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    clearAll();
    localStorage.clear();
});

it.each(['响应头', '响应体'])('听歌房共享歌词的%s超时后，两名角色都能完成活动，再次来访可重新取歌词', async phase => {
    vi.useFakeTimers();
    const song = { id: phase === '响应头' ? 101 : 102, name: '山风', artists: '阿月', album: '', albumPic: '', duration: 100, fee: 0 };
    vi.mocked(DB.getVRMusicRoom).mockResolvedValue({
        id: 'state', queue: [], updatedAt: 1, nowPlaying: { song, charId: 'dj', charName: '点歌人', since: 1 },
    });
    vi.mocked(safeFetchJson).mockResolvedValue({ choices: [{ message: { content: '<动态>听了一首歌</动态>' } }] });
    const lyrics = vi.fn<typeof fetch>()
        .mockImplementationOnce(async (_, options) => {
            const pending = new Promise<never>((_, reject) => {
                options?.signal?.addEventListener('abort', () => reject(options.signal!.reason), { once: true });
            });
            return phase === '响应头' ? pending : Object.assign(new Response(), { json: () => pending });
        })
        .mockResolvedValueOnce(Response.json({ code: 200, lrc: { lyric: '[00:01.00]风从山间来' } }));
    vi.stubGlobal('fetch', lyrics);

    const characters = ['甲', '乙'].map(name => ({
        id: name + song.id, name, vrState: { enabled: true, intervalMinutes: 120 },
    } as CharacterProfile));
    const visit = (char: CharacterProfile, manual = false) => runVRSession({
        char, characters, manual, forcedRoom: 'music', groups: [], updateCharacter: vi.fn(),
        apiConfig: { baseUrl: 'https://model.invalid/v1', model: 'test' } as APIConfig,
        userProfile: { name: '用户' } as UserProfile,
    });
    const ended: string[] = [];
    const onEnd = (event: Event) => ended.push((event as CustomEvent).detail.charId);
    window.addEventListener('vr-session-end', onEnd);
    try {
        const visits = Promise.all(characters.map(c => visit(c)));
        await vi.advanceTimersByTimeAsync(4999);
        expect(lyrics).toHaveBeenCalledTimes(1);
        expect(lyrics.mock.calls[0][0]).toMatch(/\/netease\/lyric$/);
        expect(safeFetchJson).not.toHaveBeenCalled();
        expect(ended).toEqual([]);

        await vi.advanceTimersByTimeAsync(1);
        expect(lyrics.mock.calls[0][1]?.signal?.aborted).toBe(true);
        expect((await visits).map(result => result.ok)).toEqual([true, true]);
        expect(ended.sort()).toEqual(characters.map(c => c.id).sort());
        expect(safeFetchJson).toHaveBeenCalledTimes(2);
        expect(DB.saveMessage).toHaveBeenCalledTimes(2);
        for (const [, options] of vi.mocked(safeFetchJson).mock.calls) {
            expect(options.body).toContain(song.name);
            expect(options.body).toContain(song.artists);
        }
        expect((await visit(characters[0], true)).ok).toBe(true);
        expect(lyrics).toHaveBeenCalledTimes(2);
        expect(vi.mocked(safeFetchJson).mock.calls[2][1].body).toContain('风从山间来');
    } finally {
        window.removeEventListener('vr-session-end', onEnd);
    }
});
