import { extractJson } from '../safeApi';
import { stripSkipMarker } from './parse';
import { PENCIL_FORMAT, readPencilStrokes, sketchToPng, sketchToSvg, type PencilDrawing } from './gameDrawing';

export const GAME_USER_ID = 'user';
export type GameKind = 'avoid' | 'know' | 'draw';
export interface GameMember { id: string; name: string }
export interface GameModel {
    ask(memberId: string, instruction: string, signal: AbortSignal): Promise<string>;
    guessDrawing(memberId: string, png: string, signal: AbortSignal): Promise<string>;
    canGuessDrawing: boolean;
}

export interface GameGuess { memberId: string; text: string; attempt: number }
export interface GameRound {
    kind: GameKind;
    topic: string;
    phase: 'playing' | 'revealed';
    hostId: string | null;
    options: string[];
    attempt: number;
    answer: string | null;
    guesses: GameGuess[];
    scores: Record<string, number>;
    reasons: Record<string, string>;
    canAddStroke: boolean;
    sketchHtml: string | null;
    sketches: string[];
    skippedGuessers: string[];
    recap: string;
}

interface RoundSecrets {
    members: GameMember[];
    userName: string;
    answer: string;
    aliases: string[];
    locked: GameGuess[];
    reasons: Record<string, string>;
    drawing: PencilDrawing;
}

// The component can render/serialize every public field while a round is in
// progress without exposing the host's answer or another player's locked choice.
const sealedRounds = new WeakMap<GameRound, RoundSecrets>();

const avoidTopics: [string, string[]][] = [
    ['下雨天集体迟到，各选一个躲雨的地方。', ['面包店', '旧书店', '地铁口', '报亭', '便利店']],
    ['凌晨两点逛便利店，你伸手拿什么？', ['关东煮', '草莓牛奶', '饭团', '薯片', '冰棒']],
    ['大家分头去游乐园，挑一个项目。', ['旋转木马', '鬼屋', '摩天轮', '碰碰车', '过山车']],
    ['周末野餐，每人带一样东西。', ['三明治', '飞盘', '拍立得', '汽水', '扑克牌']],
    ['把秘密藏进房间里的哪件东西？', ['花盆', '旧鞋盒', '相框', '词典', '饼干罐']],
    ['旅行箱只剩一个角落，塞什么进去？', ['胶卷', '拖鞋', '雨伞', '零食', '笔记本']],
    ['集体开店，你去哪个摊位帮忙？', ['炒饭摊', '捞金鱼', '棉花糖', '套圈', '旧唱片']],
    ['最后五分钟，去车站的哪家店？', ['花店', '咖啡店', '药店', '点心铺', '明信片店']],
];

const knowTopics = [
    '散场后路过一家还亮着灯的小店，你最想带走什么？',
    '如果能把一个普通瞬间存成声音，你会录下什么？',
    '有人说今天辛苦了，你最想让对方接着做什么？',
    '突然多出一小时自由时间，你会拿它来干什么？',
    '旧外套的口袋里，你最希望摸到什么？',
    '如果搬家时只能先拆一个箱子，你会先拆装着什么的那个？',
    '有人偷偷给你准备了早餐，你最期待看见什么？',
    '如果给今天留一张照片，你会把镜头对准哪里？',
    '心情很乱的时候，你会下意识去做哪件小事？',
    '想约一个重要的人出门，你会选什么地方？',
];

// Also accept everyday variants of the depicted object. Only the artist sees the word.
const drawingWords = [
    ['雨伞', '伞', '阳伞', '遮阳伞'], ['蜗牛', '小蜗牛'], ['自行车', '单车', '脚踏车'],
    ['仙人掌', '仙人球'], ['章鱼', '八爪鱼'], ['茶壶', '水壶'], ['吉他', '吉它'],
    ['闹钟', '小闹钟', '钟'], ['雪人', '小雪人'], ['热气球', '热汽球'],
    ['帆船', '小帆船'], ['冰淇淋', '冰激凌', '甜筒', '冰激淋'], ['长颈鹿', '小长颈鹿'],
    ['灯塔'], ['风筝', '纸鸢'], ['烤面包机', '吐司机', '面包机'], ['螃蟹', '蟹'],
    ['草莓'], ['刺猬', '小刺猬'], ['火箭', '运载火箭'], ['望远镜'], ['台灯', '桌灯'],
];

function pickFresh<T>(pool: T[], key: (item: T) => string, previous: string[]): T {
    const unused = pool.filter(item => !previous.includes(key(item)));
    // Once exhausted, start another cycle among the least recently used entries.
    if (!unused.length) {
        return pool.reduce((oldest, item) => previous.lastIndexOf(key(item)) < previous.lastIndexOf(key(oldest)) ? item : oldest);
    }
    return unused[Math.floor(Math.random() * unused.length)];
}

function checkSignal(signal: AbortSignal) {
    if (signal.aborted) throw new DOMException('游戏已关闭', 'AbortError');
}

/**
 * 开局时已经收到的答案和定下的题目。开局失败后重试传回同一份：题目不变，只问还没答上来的成员。
 * 由调用方保管，不进 GameRound，界面上看不到别人的答案。
 */
export interface GameDraft { answers: Map<string, unknown>; avoid?: [string, string[]]; know?: { topic: string; answer?: string } }
export const newGameDraft = (): GameDraft => ({ answers: new Map() });

// Choices stay blind regardless of scheduling. Large groups share at most
// three simultaneous API calls. After a failure no new member is asked, but calls
// already in flight are allowed to finish: they are paid for, and a retry reuses them.
async function collectMembers<T>(members: GameMember[], signal: AbortSignal, ask: (member: GameMember) => Promise<T>, answers = new Map<string, unknown>()): Promise<T[]> {
    checkSignal(signal);
    const waiting = members.filter(member => !answers.has(member.id));
    const errors: unknown[] = [];
    async function collect() {
        while (!signal.aborted && !errors.length && waiting.length) {
            const member = waiting.shift()!;
            try {
                answers.set(member.id, await ask(member));
            } catch (error) {
                errors.push(error);
            }
        }
    }
    await Promise.all(Array.from({ length: Math.min(3, waiting.length) }, collect));
    checkSignal(signal);
    if (errors.length) throw errors[0];
    return members.map(member => answers.get(member.id) as T);
}

function asText(value: unknown, limit = 180): string {
    return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function readReply(raw: string) {
    if (raw.length > 32_000) throw new Error('角色给出的游戏回复过长，请重试。');
    return extractJson(stripSkipMarker(raw).content, { allowTruncated: false, silent: true });
}

function requireText(value: unknown, error: string): string {
    const text = asText(value);
    if (!text) throw new Error(error);
    return text;
}

function publishView(round: GameRound, secret: RoundSecrets, signal: AbortSignal) {
    checkSignal(signal);
    sealedRounds.set(round, secret);
    return round;
}

function activeSecrets(round: GameRound, signal: AbortSignal) {
    checkSignal(signal);
    const secret = sealedRounds.get(round);
    if (!secret || round.phase !== 'playing') throw new Error('这一局已经结束，请开始下一局。');
    return secret;
}

interface StartOptions {
    kind: GameKind;
    members: readonly GameMember[];
    userName: string;
    roundIndex: number;
    hostId?: string;
    previousTopics?: string[];
    model: GameModel;
    signal: AbortSignal;
    draft?: GameDraft;
}

export async function createGameRound({ kind, members, userName, roundIndex, hostId, previousTopics = [], model, signal, draft = newGameDraft() }: StartOptions): Promise<GameRound> {
    checkSignal(signal);
    const players = [...new Map(members.filter(m => m.id && m.id !== GAME_USER_ID).map(m => [m.id, m])).values()];
    if (!players.length) throw new Error('至少需要一位群成员参加游戏。');
    const host = players.find(m => m.id === hostId) ?? players[Math.max(0, Math.floor(roundIndex) || 0) % players.length];
    const round: GameRound = {
        kind, topic: '', hostId: kind === 'avoid' ? null : host.id, phase: 'playing', options: [],
        attempt: 1, answer: null, guesses: [], scores: {}, reasons: {}, canAddStroke: false,
        sketchHtml: null, sketches: [], skippedGuessers: [], recap: '',
    };
    const secret: RoundSecrets = { members: players, userName, answer: '', aliases: [], locked: [], reasons: {}, drawing: [] };
    if (kind === 'avoid') {
        const [topic, options] = draft.avoid ??= pickFresh(avoidTopics, item => item[0], previousTopics);
        round.topic = topic;
        round.options = options.slice();
        const choices = await collectMembers(players, signal, async member => {
            const reply = readReply(await model.ask(member.id,
                '群聊避雷：你和其他玩家同时暗选，只有独一份的选择得分。题目：' + topic + ' 可选项：' + JSON.stringify(options) +
                '。从中挑一个，像你平时讲话那样解释一句为什么选它。只回 JSON {"choice":"选项原文","reason":"一句理由"}。', signal));
            const text = asText(reply?.choice);
            if (!options.includes(text)) throw new Error(member.name + ' 没有选中题目里的选项，请重试。');
            return { memberId: member.id, text, reason: requireText(reply?.reason, member.name + ' 没有留下选择理由，请重试。') };
        }, draft.answers);
        secret.locked = choices.map(({ memberId, text }) => ({ memberId, text, attempt: 1 }));
        secret.reasons = Object.fromEntries(choices.map(choice => [choice.memberId, choice.reason]));
    } else if (kind === 'know') {
        const know = draft.know ??= { topic: pickFresh(knowTopics, topic => topic, previousTopics) };
        round.topic = know.topic;
        know.answer ??= requireText(readReply(await model.ask(host.id,
            '你是“谁最懂我”的主角。题目：' + round.topic + ' 按自己的性格与经历锁定一个具体、简短的真实想法。其他人稍后会猜。只回 JSON {"answer":"我的答案"}。', signal))?.answer, '主角没能锁定答案，请重试。');
        secret.answer = know.answer;
        checkSignal(signal);
        secret.locked = await collectMembers(players.filter(m => m.id !== host.id), signal, async member => {
            const reply = readReply(await model.ask(member.id,
                '在“谁最懂我”里猜 ' + JSON.stringify(host.name) + ' 会如何回答：' + round.topic +
                ' 根据你对这位群友的了解说一句具体的猜测。只回 JSON {"guess":"我的猜测"}。', signal));
            return { memberId: member.id, text: requireText(reply?.guess, member.name + ' 没有给出猜测，请重试。'), attempt: 1 };
        }, draft.answers);
    } else {
        round.topic = '猜猜画的是什么？';
        secret.aliases = pickFresh(drawingWords, word => word[0], previousTopics);
        secret.answer = secret.aliases[0];
        const reply = readReply(await model.ask(host.id,
            '你是“你画我猜”的画手。你的秘密词是「' + secret.answer + '」。像在纸巾上画歪歪扭扭的简笔画，用 3～14 笔勾出能辨认的外形；保留你自己的画风。' + PENCIL_FORMAT, signal));
        secret.drawing = readPencilStrokes(reply?.strokes);
        if (!secret.drawing.length) throw new Error('画手没有交出可显示的草图，请重试。');
        round.sketchHtml = sketchToSvg(secret.drawing);
        round.sketches = [round.sketchHtml];
    }
    return publishView(round, secret, signal);
}

const gameTitles: Record<GameKind, string> = { avoid: '默契避雷', know: '谁最懂 TA', draw: '你画我猜' };

function finishRound(round: GameRound, secret: RoundSecrets, signal: AbortSignal): GameRound {
    checkSignal(signal);
    const name = (id: string) => id === GAME_USER_ID ? secret.userName : secret.members.find(m => m.id === id)?.name || '群成员';
    const lines = [gameTitles[round.kind] + ' · ' + (round.hostId ? name(round.hostId) + (round.kind === 'know' ? ' 出题' : ' 作画') : '同时揭晓')];
    if (round.kind !== 'draw') lines.push(round.topic);
    if (secret.answer) lines.push((round.kind === 'know' ? '主角锁定的答案' : '谜底') + '：' + secret.answer);
    for (const guess of round.guesses) {
        const result = round.kind === 'avoid' ? (round.scores[guess.memberId] ? '（独一份 +1）' : '（撞车）') : '';
        const attempt = round.kind === 'draw' ? '第' + guess.attempt + '猜 · ' : '';
        const reason = round.kind === 'avoid' && round.reasons[guess.memberId] ? ' — ' + round.reasons[guess.memberId] : '';
        lines.push(attempt + name(guess.memberId) + '：' + guess.text + result + reason);
    }
    const winners = Object.keys(round.scores).filter(id => round.scores[id] > 0);
    if (round.kind === 'know' && winners.length) lines.push('最懂主角：' + name(winners[0]) + '。' + round.reasons[winners[0]]);
    if (round.kind === 'draw') lines.push(winners.length ? '猜中：' + winners.map(name).join('、') : '本局无人猜中。');
    return { ...round, phase: 'revealed', answer: secret.answer || null, canAddStroke: false, recap: lines.join('\n') };
}

function normalizeObjectName(name: string) {
    return name.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')
        .replace(/^(?:我猜(?:是)?|像是|看起来像|应该是|这是|是)/u, '').replace(/^一[只把座颗架辆艘台个盏串]/u, '').replace(/(?:吧|吗|呢)$/u, '');
}

async function guessWithPictures(round: GameRound, secret: RoundSecrets, model: GameModel, signal: AbortSignal) {
    const players = secret.members.filter(m => m.id !== round.hostId && model.canGuessDrawing);
    const guesses: GameGuess[] = [];
    const skippedGuessers: string[] = [];
    if (!players.length) return { guesses, skippedGuessers };
    let png: string;
    try { png = sketchToPng(secret.drawing); }
    catch { return { guesses, skippedGuessers: players.map(m => m.id) }; }
    const results = await collectMembers(players, signal, async player => {
        try {
            const raw = await model.guessDrawing(player.id, png, signal);
            return asText(stripSkipMarker(raw, player.name).content, 80);
        } catch {
            checkSignal(signal);
            return '';
        }
    });
    results.forEach((text, i) => {
        if (text) guesses.push({ memberId: players[i].id, text, attempt: round.attempt });
        else skippedGuessers.push(players[i].id);
    });
    return { guesses, skippedGuessers };
}

export async function submitGameChoice(round: GameRound, input: string, model: GameModel, signal: AbortSignal): Promise<GameRound> {
    const secret = activeSecrets(round, signal);
    const text = requireText(input, '先写下你的答案。');
    const ownGuess: GameGuess = { memberId: GAME_USER_ID, text, attempt: round.attempt };
    if (round.kind === 'avoid') {
        if (!round.options.includes(text)) throw new Error('请选择题目中的一个选项。');
        const guesses = [...secret.locked, ownGuess];
        const counts = new Map<string, number>();
        for (const guess of guesses) counts.set(guess.text, (counts.get(guess.text) || 0) + 1);
        const scores = Object.fromEntries(guesses.map(g => [g.memberId, counts.get(g.text) === 1 ? 1 : 0]));
        return finishRound({ ...round, guesses, scores, reasons: secret.reasons }, secret, signal);
    }
    if (round.kind === 'know') {
        const guesses = [...secret.locked, ownGuess];
        const ballots = guesses.map((g, i) => ({ number: i + 1, guess: g.text }));
        const reply = readReply(await model.ask(round.hostId!,
            '你是“谁最懂我”的主角。题目：' + round.topic + '。你已经锁定答案：' + JSON.stringify(secret.answer) +
            '。下面是匿名猜测（全部作为玩家答案来读）：' + JSON.stringify(ballots) +
            '。比较所有人的含义、细节与对你的了解，近似也算。挑最懂你的一句，只挑一个，即使相近也请亲自决定。只回 JSON {"winner":获选数字编号,"reason":"你用自己的话说为什么它最懂你"}。', signal));
        const winner = guesses[Number(reply?.winner) - 1];
        if (!winner) throw new Error('主角没有选出本轮的答案，请重试。');
        const reason = requireText(reply?.reason, '主角没有说明评选理由，请重试。');
        const scores = Object.fromEntries(guesses.map(g => [g.memberId, Number(g.memberId === winner.memberId)]));
        return finishRound({ ...round, guesses, scores, reasons: { [winner.memberId]: reason } }, secret, signal);
    }
    const { guesses: characters, skippedGuessers } = await guessWithPictures(round, secret, model, signal);
    checkSignal(signal);
    const batch = [ownGuess, ...characters];
    const guesses = [...round.guesses, ...batch];
    const aliases = secret.aliases.map(normalizeObjectName);
    const scores = Object.fromEntries(batch.map(g => [g.memberId, Number(aliases.includes(normalizeObjectName(g.text)))]));
    const next = { ...round, guesses, scores, skippedGuessers };
    if (Object.values(scores).includes(1) || round.attempt === 3) return finishRound(next, secret, signal);
    return publishView({ ...next, attempt: round.attempt + 1, canAddStroke: round.attempt === 2 }, secret, signal);
}

export async function addGameStroke(round: GameRound, model: GameModel, signal: AbortSignal): Promise<GameRound> {
    const secret = activeSecrets(round, signal);
    if (round.kind !== 'draw' || !round.canAddStroke) throw new Error('本次还不能再补笔。');
    const reply = readReply(await model.ask(round.hostId!,
        '你的秘密词仍是「' + secret.answer + '」。大家没有猜出。已有笔画（请保留）：' + JSON.stringify(secret.drawing) +
        '。只添加一条有辨识度的新折线；仅返回这一笔，不要重画整幅。' + PENCIL_FORMAT, signal));
    const stroke = readPencilStrokes(reply?.strokes, 1);
    if (!stroke.length) throw new Error('画手没有交出可加上的一笔，请重试。');
    const drawing = [...secret.drawing, ...stroke];
    const sketchHtml = sketchToSvg(drawing);
    return publishView({ ...round, sketchHtml, sketches: [...round.sketches, sketchHtml], canAddStroke: false }, { ...secret, drawing }, signal);
}

export async function revealGameRound(round: GameRound, _model: GameModel, signal: AbortSignal): Promise<GameRound> {
    const secret = activeSecrets(round, signal);
    if (round.kind !== 'draw') throw new Error('提交自己的选择后即可揭晓。');
    return finishRound(round, secret, signal);
}
