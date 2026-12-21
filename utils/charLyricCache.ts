/**
 * Char 背景音 · 歌词片段缓存
 *
 * 给 schedule 层那个"此刻 char 在听 X"注入一段稳定的歌词窗口，影响 char 的心境 / 情绪。
 * 不做"当前播放到哪一行"这种进度模拟 —— char 没有物理播放，拿一段代表性歌词即可。
 *
 * - 共用播放器的有上限内存缓存与并发请求，不另存一份歌词。
 * - 窗口按 (charId + today + slot.startTime + songId) 种子哈希挑起点，
 *   保证同一个 slot 内每次聊天看到的歌词片段是一样的，slot 一过就换或消失
 * - 拉失败就返回空 string[]，prompt 层会无损降级成"只有歌名 + 艺人"
 */

import { MusicCfg, musicApi, parseLyric } from '../context/MusicContext';
import { packageHas } from './iosPackage';

const getFullLyric = async (cfg: MusicCfg, songId: number): Promise<string[] | null> => {
    try {
        const response = await musicApi.lyric(cfg, songId);
        return parseLyric(response?.lrc?.lyric || '').map(line => line.text).filter(Boolean);
    } catch {
        return null;
    }
};

/** 用给定种子串稳定地取一段 lineCount 行的窗口 */
const pickWindow = (lines: string[], seed: string, lineCount: number): string[] => {
    if (lines.length === 0) return [];
    if (lines.length <= lineCount) return lines.slice();
    let h = 0;
    for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const maxStart = lines.length - lineCount;
    const start = h % (maxStart + 1);
    return lines.slice(start, start + lineCount);
};

/**
 * 拿 char 此刻应该"听到"的那段歌词（稳定、有限行、纯只读）。
 * @param cfg MusicContext 里那份 MusicCfg（workerUrl + cookie + quality）
 * @param songId 歌的 id
 * @param seed 一般传 `${charId}-${today}-${slot.startTime}-${songId}`
 * @param lineCount 默认 6 行，足够让 LLM 品味到情绪但不会撑爆 prompt
 * @returns 一段连续的歌词行（可能为 []，如歌词拉不到或是纯音乐）
 */
export const getCharLyricSnippet = async (
    cfg: MusicCfg,
    songId: number,
    seed: string,
    lineCount: number = 6,
): Promise<string[]> => {
    // iOS 包没有网易云音源（docs/ios-package.md），网页版留下的歌词缓存也不拿出来用。
    if (!packageHas('neteaseMusic')) return [];
    if (!songId || !cfg) return [];
    const full = await getFullLyric(cfg, songId);
    if (!full || full.length === 0) return [];
    return pickWindow(full, seed, lineCount);
};
