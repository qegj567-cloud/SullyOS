/**
 * 口头禅：整条重复发的话最准，先取它；再补上常挂在句首句尾的短句，角色的气泡长，整条重复的少，主要靠后一种。
 * 不用分词结果直接排名：「我真的会谢」「绷不住了」这类话一拆就散，分词只用来找词的边界。
 */
import type { ChatLine } from './chat';

export interface YearReviewPhrase { text: string; /** 今年有几条消息里说过 */ count: number }
export interface YearReviewPhrases {
    mine: YearReviewPhrase[];
    theirs: YearReviewPhrase[];
    /** 一个人先常说、另一个人后来也开始说的词；at 是后来那个人第一次说的时间 */
    borrowed: { text: string; first: 'user' | 'char'; at: number } | null;
}

const PHRASE_LIMIT = 3;
const WHOLE_MIN = 5;
const PART_MIN = 8;
/** 找「谁先说的」时每人看前几个 */
const BORROW_POOL = 8;
/** 整句都由这些词拼成的短句谁都在说，不算口头禅 */
const COMMON = new Set(('我 你 他 她 它 我们 你们 他们 她们 咱们 自己 大家 人 的 了 着 过 地 得 吗 呢 吧 啊 呀 哦 嘛 呗 么 和 跟 与 或 在 从 到 把 被 给 对 为 向 让 叫 '
    + '是 是不是 不是 就是 还是 只是 但是 可是 不过 因为 所以 如果 然后 而且 或者 虽然 要是 不 没 没有 有 有没有 还 也 都 就 才 又 再 很 太 更 最 好 会 不会 能 不能 可以 可 要 不要 想 '
    + '说 说的 看 看看 去 来 做 吃 用 知道 不知道 觉得 感觉 这 那 这个 那个 这样 那样 这么 那么 这种 那种 这里 那里 这些 那些 什么 怎么 怎么样 为什么 哪 哪里 谁 多少 几 一 一个 一下 一点 有点 两 个 次 '
    + '现在 今天 明天 昨天 刚刚 刚才 时候 之后 以后 之前 已经 一直 还有 其他 时间 东西 事情 事 上 下 里 中 后 前 天').split(' '));
/** 点单的开关口令，按钮替用户发出来的 */
const COMMANDS = /^(?:结束)?(?:麦请求|瑞一杯)$/;
/** 应声的话可以是口头禅，但说不上是跟谁学的 */
const REPLIES = /^(?:好|好的|好呀|好吧|嗯+|哦+|啊+|对|对的|是的|可以|不是|没有|知道了|哈+|呜+)$/;

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('zh', { granularity: 'word' }) : null;

/** 去掉表情占位、动作标签、链接和 @，叠字最多留三个，「哈哈哈哈哈」和「哈哈哈」算同一句。 */
const tidy = (text: string) => text
    .replace(/https?:\/\/\S+|@\S+/g, ' ').replace(/\[[^\]]*\]|【[^】]*】/g, ' ')
    .replace(/(.)\1{2,}/gu, '$1$1$1').toLowerCase();
const trimMarks = (text: string) => text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
const length = (text: string) => Array.from(text).length;
const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);

/** 一整条就是一个短句的才算；带逗号的长句子各有各的后半截，会把同一句「都依你」拆成好几条 */
const wholeOf = (text: string) => {
    const line = trimMarks(text);
    const chars = length(line);
    return chars >= 2 && chars <= 12 && /^[\p{L}\p{N} ]*\p{L}[\p{L}\p{N} ]*$/u.test(line) && !COMMANDS.test(line) ? line : '';
};

/** 句首的头几个词、句尾的末几个词，拼成 2 到 10 个字的短句。只取带汉字的：外语按空格一断全是 you、the 这种词，只靠整条重复的那种。 */
function partsOf(text: string): Set<string> {
    const parts = new Set<string>();
    if (!segmenter) return parts;
    for (const clause of text.split(/[^\p{L}\p{N}]+/u)) {
        const size = length(clause);
        if (size < 2 || size > 60) continue;
        const words = [...segmenter.segment(clause)].map(part => part.segment);
        for (let n = 1; n <= words.length; n++) {
            for (const part of [words.slice(0, n), words.slice(-n)]) {
                const phrase = part.join('');
                const chars = length(phrase);
                if (chars >= 2 && chars <= 10 && /\p{Script=Han}/u.test(phrase) && !COMMANDS.test(phrase) && !part.every(word => COMMON.has(word))) parts.add(phrase);
            }
        }
    }
    return parts;
}

/** 这个人今年常说的，按把握从高到低；整条重复的在前。 */
function candidates(texts: string[], names: Set<string>): string[] {
    const whole = new Map<string, number>();
    const parts = new Map<string, number>();
    for (const text of texts) {
        const line = wholeOf(text);
        if (line && !names.has(line)) bump(whole, line);
        for (const part of partsOf(text)) if (!names.has(part)) bump(parts, part);
    }
    const wholes = [...whole].filter(([, n]) => n >= WHOLE_MIN).sort((a, b) => b[1] - a[1]).map(([text]) => text);
    const min = Math.max(PART_MIN, texts.length * .002);
    const frequent = [...parts].filter(([, n]) => n >= min);
    const ranked = frequent
        // 「真的会」多半只是「真的会谢」的前半截，留长的
        .filter(([text, n]) => !frequent.some(([longer, m]) => longer.length > text.length && longer.includes(text) && m >= n * .6))
        .sort((a, b) => b[1] * Math.sqrt(length(b[0]) - 1) - a[1] * Math.sqrt(length(a[0]) - 1))
        .map(([text]) => text);
    const picked: string[] = [];
    // 整条的先取两句，给短句留一个位置；短句不够再用整条的补
    for (const text of [...wholes.slice(0, PHRASE_LIMIT - 1), ...ranked, ...wholes.slice(PHRASE_LIMIT - 1)]) {
        if (picked.length >= BORROW_POOL) break;
        if (!picked.some(other => other.includes(text) || text.includes(other))) picked.push(text);
    }
    return picked;
}

/** lines 按时间排好；数今年的，「谁先说的」看全部。一句够格的都没有时返回 null。 */
export function pickPhrases(lines: ChatLine[], year: number, names: string[]): YearReviewPhrases | null {
    const spoken = lines.flatMap(line => (line.text ? [{ mine: line.mine, at: line.at, now: new Date(line.at).getFullYear() === year, text: tidy(line.text) }] : []));
    const skipped = new Set(names.map(name => name.trim().toLowerCase()));
    const pool = (mine: boolean) => candidates(spoken.filter(line => line.now && line.mine === mine).map(line => line.text), skipped);
    const [mine, theirs] = [pool(true), pool(false)];
    if (!mine.length && !theirs.length) return null;

    const tallies = new Map([...mine, ...theirs].map(text => [text, { user: { year: 0, all: 0 }, char: { year: 0, all: 0 }, learnedAt: null as number | null, first: null as 'user' | 'char' | null }]));
    const lineCount = { user: 0, char: 0 };
    const firstAt = new Map<string, number>();
    for (const line of spoken) {
        const who = line.mine ? 'user' : 'char';
        const other = line.mine ? 'char' : 'user';
        let said: Set<string> | null = null;
        for (const [text, tally] of tallies) {
            if (!line.text.includes(text)) continue;
            // 和挑选时同一个标准：「最好的」里的「好的」不算
            said ??= partsOf(line.text).add(wholeOf(line.text));
            if (!said.has(text)) continue;
            if (!tally[who].all) {
                if (!tally.first) { tally.first = who; firstAt.set(text, line.at); }
                // 对方已经说过几次、自己也聊了一阵才第一次说，才算后来学会的
                else if (tally[other].all >= 3 && lineCount[who] >= 30 && line.at - firstAt.get(text)! >= 86_400_000) tally.learnedAt = line.at;
            }
            tally[who].all++;
            if (line.now) tally[who].year++;
        }
        lineCount[who]++;
    }
    const top = (texts: string[], who: 'user' | 'char') => texts.slice(0, PHRASE_LIMIT)
        .map(text => ({ text, count: tallies.get(text)![who].year })).sort((a, b) => b.count - a.count);
    const [learned] = [...tallies].flatMap(([text, tally]) => {
        const learner = tally.first === 'user' ? 'char' : 'user';
        return tally.learnedAt !== null && tally.first && tally[learner].all >= WHOLE_MIN && !REPLIES.test(text)
            ? [{ text, first: tally.first, at: tally.learnedAt, times: tally[learner].all }] : [];
    }).sort((a, b) => b.times - a.times);
    return { mine: top(mine, 'user'), theirs: top(theirs, 'char'), borrowed: learned ? { text: learned.text, first: learned.first, at: learned.at } : null };
}
