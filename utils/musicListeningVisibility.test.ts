import { describe, expect, it } from 'vitest';
import { ContextBuilder, canCharSeeUserListening } from './context';

// 歌名块、歌单块、音乐互动工具必须按同一个判断出现：
// 工具说「对方正在听的这首歌」却不给歌名时，模型只能编。
const listening = { songName: '晴天', artists: '周杰伦', lyricWindow: [], activeIdx: -1 };
const charWith = (canReadUserMusic?: boolean): any => ({
    id: 'c1',
    name: '小明',
    musicProfile: { canReadUserMusic, playlists: [{ title: '雨天', songs: [] }] },
});

describe('角色能否知道用户正在听的歌', () => {
    it('开关关闭时不注入歌名，也不带出歌单', () => {
        const char = charWith(false);
        expect(canCharSeeUserListening(char, listening)).toBe(false);
        expect(ContextBuilder.buildMusicAtmosphere(char, '用户', listening, null)).toBe('');
    });

    it('开关默认开启时注入歌名', () => {
        const char = charWith(undefined);
        expect(canCharSeeUserListening(char, listening)).toBe(true);
        expect(ContextBuilder.buildMusicAtmosphere(char, '用户', listening, null)).toContain('《晴天》');
    });

    it('一起听算主动分享，开关关闭也能知道', () => {
        const char = charWith(false);
        expect(canCharSeeUserListening(char, listening, true)).toBe(true);
        expect(ContextBuilder.buildMusicAtmosphere(char, '用户', listening, null, true)).toContain('一起听《晴天》');
    });

    it('歌名为空时当作没在听', () => {
        expect(canCharSeeUserListening(charWith(true), { ...listening, songName: '' })).toBe(false);
    });
});

// 本地导入的音频常常没有歌手：只写歌名，不留「— 」或 undefined。有歌手的照原样。
describe('提示词里的歌名与歌手', () => {
    const char = charWith(true);
    const firstLine = (song: { songName: string; artists: string }, together = false) =>
        ContextBuilder.buildMusicAtmosphere(char, '用户', { ...song, lyricWindow: [], activeIdx: -1 }, null, together)
            .split('\n')[1];

    it('没有歌手的本地曲目只写歌名', () => {
        const song = { songName: '录音 0412', artists: '' };
        expect(firstLine(song)).toBe('用户 正在听《录音 0412》');
        expect(firstLine(song, true)).toBe('你正在和 用户 一起听《录音 0412》');
        const switched = ContextBuilder.buildMusicAtmosphere(char, '用户', listening, null, false, song);
        expect(switched).toContain('（你们刚才本来在一起听《录音 0412》，播放器切歌后');
        expect(ContextBuilder.buildMusicAtmosphere(char, '用户', null, { songName: '录音 0412', artists: '' }))
            .toContain('你正在听《录音 0412》\n');
    });

    it('有歌手的本地曲目和网易云曲目输出不变', () => {
        expect(firstLine({ songName: '自己录的歌', artists: '小明' })).toBe('用户 正在听《自己录的歌》— 小明');
        expect(firstLine(listening)).toBe('用户 正在听《晴天》— 周杰伦');
        expect(firstLine(listening, true)).toBe('你正在和 用户 一起听《晴天》— 周杰伦');
        expect(ContextBuilder.buildMusicAtmosphere(char, '用户', { ...listening, songName: '七里香' }, null, false, listening))
            .toContain('（你们刚才本来在一起听《晴天》— 周杰伦，播放器切歌后');
    });
});
