import type { LyricLine } from '../../context/MusicContext';

const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n));
const credit = /^(?:作[词詞曲]|[词詞曲]|作[词詞]作曲|编曲|編曲|演唱|和声|混音|母带|制作人|吉他|录音|出品|发行|策划|监制|原唱|翻唱|配唱|统筹|制作|lyrics?|compos(?:er|ed by)|arrang(?:er|ed by)|produced by|vocals?)\s*[:：/]/i;
const instrumental = /^(?:纯音乐|純音樂|此歌曲为没有填词|暂无歌词|暂无滚动歌词|\[?(?:前奏|间奏|尾奏|instrumental|intro|outro)\]?$)/i;

function syllables(text: string) {
    // Timestamps are per line. Estimate individual openings, allowing a
    // held vowel to breathe instead of clicking through every Latin letter.
    const words = text.match(/[a-zÀ-ÿ']+|[\p{L}\p{N}]/giu) || [];
    return words.reduce((sum, word) => sum + Math.max(1, word.match(/[aeiouyÀ-ÿ]+/gi)?.length ?? 0), 0);
}

export function createSongScore(lines: LyricLine[], duration: number) {
    // Keep silent markers as boundaries. Never carry a line across a solo.
    const ordered = lines.filter(l => Number.isFinite(l.t)).sort((a,b) => a.t - b.t);
    const phrases = ordered.map(({t, text}, i) => {
        const value = text.trim();
        const count = syllables(value);
        const span = (ordered[i + 1]?.t ?? (duration > t ? duration : t + 5)) - t;
        const length = Math.min(Math.max(1.65, count * .55 + .65), 7.2, span * .95);
        const sing = count > 0 && !credit.test(value) && !instrumental.test(value);
        return {t, span, length, text: sing ? value : '', count: Math.min(count, Math.max(1, Math.round(length * 5.5)))};
    });
    // Fold phrase lengths to a comfortable pulse. This is a timing estimate,
    // not a tempo measurement. No microphone, media decoding or extra fetch.
    const beats = phrases.filter(p => p.text && p.span >= 1.5 && p.span <= 8)
        .map(p => p.span / (p.span < 2.8 ? 4 : p.span < 5.6 ? 8 : 16)).sort((a,b) => a-b);
    const period = beats[Math.floor(beats.length / 2)] ?? .54;
    return (time: number) => {
        let lo = 0, hi = phrases.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (phrases[mid].t <= time) lo = mid + 1;
            else hi = mid;
        }
        const current = phrases[lo - 1], next = phrases[lo];
        const progress = current?.text ? clamp((time - current.t) / current.length) : 1;
        const text = progress < 1 ? current.text : '';
        const release = current?.text ? clamp(1 - (time - current.t - current.length) / .52) : 0;
        const beat = time / period;
        // A local file with no timing data gets a wordless hum every other
        // bar. Known breaks and instrumental markers remain silent.
        const hum = phrases.length ? 0 : clamp(Math.sin(beat * Math.PI / 4) * 2);
        const lift = Math.max(hum, release, next?.text ? clamp(1 - (next.t - time) / .48) : 0);
        const vowel = text ? Math.sin(Math.PI * ((progress * current.count) % 1)) : hum * .65 * Math.abs(Math.sin(beat * Math.PI));
        return {time, beat, text, progress, lift, vowel, line: lo};
    };
}
export type SongFrame = ReturnType<ReturnType<typeof createSongScore>>;
export type SongReader = () => SongFrame;
