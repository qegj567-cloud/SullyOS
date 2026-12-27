import { describe, expect, it, vi } from 'vitest';
import { ChatParser } from './chatParser';
import { DB } from './db';

/**
 * 角色想把歌收进歌单但没收成（本地导入的歌角色歌单不收，见 docs/local-music.md）：
 * 卡片和提示不能说「加到了歌单」。
 */
const localSong = { songId: -1700000000000, name: '录音 0412', artists: '', album: '', albumPic: '', duration: 0, fee: 0 };
const neteaseSong = { songId: 186016, name: '晴天', artists: '周杰伦', album: '叶惠美', albumPic: '', duration: 269, fee: 0 };

const run = async (tag: string, snap: typeof localSong, result: unknown) => {
    const charId = `c-music-pl-${Date.now()}-${Math.random()}`;
    const toast = vi.fn();
    const out = await ChatParser.parseAndExecuteActions(`好听${tag}`, charId, '阿一', toast, {
        getListeningSnapshot: () => snap,
        joinListeningTogether: vi.fn(),
        addSongToCharPlaylist: vi.fn().mockResolvedValue(result),
    });
    const cards = (await DB.getMessagesByCharId(charId, true)).filter(m => m.type === 'music_card');
    return { out, cards, toasts: toast.mock.calls.map(c => c[0] as string) };
};

describe('MUSIC_ACTION 收歌单被拒', () => {
    it('单纯收歌：不出卡片，提示说明本地导入的歌不能加入角色歌单', async () => {
        const { out, cards, toasts } = await run('[[MUSIC_ACTION:add|深夜]]', localSong, { refused: 'local-file' });
        expect(out).toBe('好听');
        expect(cards).toEqual([]);
        expect(toasts).toEqual(['阿一 想将歌曲加入歌单，但本地导入的歌曲无法加入角色歌单']);
    });

    it('一起听 + 收歌：卡片只剩一起听', async () => {
        const { cards, toasts } = await run('[[MUSIC_ACTION:join_and_add]]', localSong, { refused: 'local-file' });
        expect(cards.map(c => c.metadata?.intent)).toEqual(['join']);
        expect(cards[0].metadata?.addedToPlaylistTitle).toBeUndefined();
        expect(toasts).toEqual(['阿一 和你一起听', '阿一 想将歌曲加入歌单，但本地导入的歌曲无法加入角色歌单']);
    });

    it('别的原因没加成也不说加了', async () => {
        const { cards, toasts } = await run('[[MUSIC_ACTION:add]]', neteaseSong, null);
        expect(cards).toEqual([]);
        expect(toasts).toEqual([]);
    });

    it('网易云歌收进歌单照旧', async () => {
        const { cards, toasts } = await run('[[MUSIC_ACTION:add|深夜]]', neteaseSong, { playlistTitle: '深夜', created: false });
        expect(cards.map(c => c.metadata?.intent)).toEqual(['add']);
        expect(cards[0].metadata?.addedToPlaylistTitle).toBe('深夜');
        expect(toasts).toEqual(['阿一 把这首加到了《深夜》']);
    });
});
