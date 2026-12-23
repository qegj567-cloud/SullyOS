import type { DateMemory } from './christmas2026/dateBook';

export interface ChristmasEventChatCard {
    type: 'christmas_event_card';
    version: 1;
    dateEdition?: true;
    dateChoices?: string[];
    dateLastChoice?: string;
    runId: string;
    title: string;
    charName: string;
    charAvatar?: string;
    userName: string;
    timestamp: number;
    relationFrame?: string;
    keepsakeLabels: string[];
    /** 早期守夜没有挑选旧物，回放和私聊都保留这份留白。 */
    keptLabel?: string;
    /** 当晚一起玩到的虚构故事结局。 */
    endingTitle?: string;
    twoCandlesLine: string;
    charWindowWord: string;
    userPrayerText: string;
    userDrewFrost: boolean;
    charFrostWord: string;
    echoLines: string[];
    summary: string;
}

export interface CreateChristmasEventChatCardInput
    extends Omit<ChristmasEventChatCard, 'type' | 'version' | 'title' | 'summary'> {}

const compact = (value: unknown, max = 240): string =>
    String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

const compactList = (items: unknown[] | undefined, maxItems = 6, maxLen = 200): string[] =>
    Array.isArray(items)
        ? items.filter((item): item is string => typeof item === 'string').map(item => compact(item, maxLen)).filter(Boolean).slice(0, maxItems)
        : [];

const selectedLabel = (value: unknown, labels: string[]): string | undefined => {
    const label = typeof value === 'string' ? compact(value, 40) : '';
    return label && labels.includes(label) ? label : undefined;
};

const storyEnding = (title?: string) => title ? `两人一起玩到的卡牌故事结局是《${title}》。故事情节是虚构的，不要当成两人的现实经历。` : '';

const describeTrace = (name: string, words: string, drew: boolean): string => {
    if (words) return `${name}在霜上${drew ? '画了一笔，又' : ''}写下「${words}」`;
    return drew ? `${name}在霜上留下了指痕` : `${name}把窗霜留白，静静看雪`;
};

export const createChristmasEventChatCard = (
    input: CreateChristmasEventChatCardInput,
): ChristmasEventChatCard => {
    const charName = compact(input.charName, 80) || 'Char';
    const userName = compact(input.userName, 80) || 'User';
    const keepsakeLabels = compactList(input.keepsakeLabels, 3, 40);
    const keptLabel = selectedLabel(input.keptLabel, keepsakeLabels);
    const endingTitle = typeof input.endingTitle === 'string' ? compact(input.endingTitle, 60) || undefined : undefined;
    const userPrayerText = compact(input.userPrayerText, 240);
    const charWindowWord = compact(input.charWindowWord, 24) || '今夜我在';
    const charFrostWord = compact(input.charFrostWord, 24) || '听见了';
    const echoLines = compactList(input.echoLines, 5, 220);
    const twoCandlesLine = compact(input.twoCandlesLine, 220);

    const prayerDesc = describeTrace(userName, userPrayerText, input.userDrewFrost);
    const chosen = keptLabel ? `${userName}把「${keptLabel}」留在了烛光里。` : '';

    const summary = `平安夜，${userName}和${charName}在落雪的霜窗前并排点亮了两盏各自独立的蜡烛${
        keepsakeLabels.length ? `，擦出窗台上的${keepsakeLabels.join('、')}` : ''
    }。${chosen}${prayerDesc}，${charName}在旁边回写「${charFrostWord}」。${storyEnding(endingTitle)}`;

    return {
        type: 'christmas_event_card',
        version: 1,
        runId: compact(input.runId, 100),
        title: '雪夜有回音',
        charName,
        charAvatar: compact(input.charAvatar, 2_000_000) || undefined,
        userName,
        timestamp: Number.isFinite(input.timestamp) ? input.timestamp : Date.now(),
        relationFrame: compact(input.relationFrame, 40) || undefined,
        keepsakeLabels,
        keptLabel,
        endingTitle,
        twoCandlesLine,
        charWindowWord,
        userPrayerText,
        userDrewFrost: Boolean(input.userDrewFrost),
        charFrostWord,
        echoLines,
        summary,
    };
};

export const tryParseChristmasEventChatCard = (raw: unknown): ChristmasEventChatCard | null => {
    if (!raw || typeof raw !== 'object') return null;
    const value = raw as Partial<ChristmasEventChatCard>;
    if (value.type !== 'christmas_event_card' || !value.charName) return null;
    if (value.dateEdition === true) return normalizeDateCard(value);
    const keepsakeLabels = compactList(value.keepsakeLabels, 3, 40);
    return {
        type: 'christmas_event_card',
        version: 1,
        runId: compact(value.runId, 100) || 'xmas-2026',
        title: compact(value.title, 60) || '雪夜有回音',
        charName: compact(value.charName, 80) || 'Char',
        charAvatar: compact(value.charAvatar, 2_000_000) || undefined,
        userName: compact(value.userName, 80) || '我',
        timestamp: Number.isFinite(value.timestamp) ? Number(value.timestamp) : Date.now(),
        relationFrame: compact(value.relationFrame, 40) || undefined,
        keepsakeLabels,
        keptLabel: selectedLabel(value.keptLabel, keepsakeLabels),
        endingTitle: typeof value.endingTitle === 'string' ? compact(value.endingTitle, 60) || undefined : undefined,
        twoCandlesLine: compact(value.twoCandlesLine, 220),
        charWindowWord: compact(value.charWindowWord, 24) || '今夜我在',
        userPrayerText: compact(value.userPrayerText, 240),
        userDrewFrost: Boolean(value.userDrewFrost),
        charFrostWord: compact(value.charFrostWord, 24) || '听见了',
        echoLines: compactList(value.echoLines, 5, 220),
        summary: compact(value.summary, 360) || '平安夜并排点亮两盏烛火，在结霜的窗上留下了回音。',
    };
};

export const createChristmasChatMessagePair = (
    charId: string,
    card: ChristmasEventChatCard,
    message: string,
    timestamp = Date.now(),
) => {
    const chatCard = { ...card, timestamp };
    return [
        {
            charId,
            role: 'assistant' as const,
            type: 'score_card' as const,
            content: JSON.stringify(chatCard),
            timestamp,
            metadata: {
                source: 'christmas_event',
                christmasEvent: true,
                christmasEventVersion: 1,
                christmasEventCard: true,
                christmasRunId: card.runId,
                scoreCard: chatCard,
            },
        },
        {
            charId,
            role: 'assistant' as const,
            type: 'text' as const,
            content: message,
            timestamp: timestamp + 1,
            metadata: {
                source: 'christmas',
                christmasEvent: true,
                christmasEventVersion: 1,
                christmasRunId: card.runId,
                isReturnMessage: true,
            },
        },
    ] as const;
};

// 票根和祝福可能在上下文的不同窗口内。沿用旧消息标记，不改聊天中显示的原文。
export function christmasWishTag(msg: { type?: string; metadata?: { source?: string; christmasEvent?: boolean; isReturnMessage?: boolean } }) {
    const meta = msg.metadata;
    return msg.type === 'text' && meta?.source === 'christmas' && meta.christmasEvent && meta.isReturnMessage
        ? '[圣诞特别时光·当时的祝福，不能据此推断现实日期或线下见面]'
        : '';
}

export const formatChristmasEventCardForContext = (
    card: ChristmasEventChatCard,
    perspective: 'char' | 'archive' = 'archive',
): string => {
    const charLabel = perspective === 'char' ? '你' : card.charName;
    if (isFifthCard(card)) return `[2026圣诞特别时光·第五分钟] ${dateSummary(card, charLabel)}（背景：平安夜是市集时间，消息时间仅表示票根带回私聊的时间。如何同行、能否见面或接触依双方原有设定和实际经历而定，票根本身不代表线下见过面。）`;
    if (card.dateEdition) {
        const lines = dateSpeech(card.echoLines);
        const said = lines.length ? `${charLabel}当时说过${lines.map(line => `「${line}」`).join('、')}。` : '';
        return `[2026圣诞特别时光·圣诞约会] ${dateSummary(card, charLabel)}${said}`;
    }
    const keepsakes = card.keepsakeLabels.length
        ? `你们一起擦开玻璃上的冬霜，看见窗台上的${card.keepsakeLabels.join('、')}。`
        : '';
    const candles = card.twoCandlesLine
        ? `两盏蜡烛没有强行合二为一，而是隔开一寸并排稳稳亮着，${charLabel}当时说：「${card.twoCandlesLine}」。`
        : '两盏各自独立的蜡烛在窗台上并排稳稳亮着。';
    const chosen = card.keptLabel ? `${card.userName}把「${card.keptLabel}」留在了烛光里。` : '';
    const userTrace = describeTrace(card.userName, card.userPrayerText, card.userDrewFrost) + '。';
    const echo = card.echoLines.length
        ? `${charLabel}在旁边回写了「${card.charFrostWord}」，并低声回应：${card.echoLines.map(l => `「${l}」`).join(' ')}。`
        : `${charLabel}在旁边回写了「${card.charFrostWord}」。`;
    return `[2026圣诞特别时光·雪夜有回音] 平安夜，${card.userName}和${charLabel}在落雪的窗前一起守夜。${keepsakes}${chosen}${candles}${userTrace}${echo}${storyEnding(card.endingTitle)}`;
};

function dateSpeech(lines: unknown[] | undefined): string[] {
    return compactList(lines, 50, 140).filter(line => !line.startsWith('*')).slice(-2);
}

// 已经带回的旧路线卡也能重温。只认活动固定的终点，不把其他版本同名的剧情结局当成第五分钟。
export function isFifthCard(card: Partial<ChristmasEventChatCard>) {
    return card.dateEdition === true && card.endingTitle === '第五分钟' && card.dateLastChoice === '一起看烟花';
}

function dateSummary(card: ChristmasEventChatCard, speaker: string): string {
    if (isFifthCard(card)) {
        const stops = card.dateChoices?.length ? `逛过${card.dateChoices.join('、')}，` : '';
        return `${speaker}和${card.userName}一起逛了「怪奇圣诞夜市」，${stops}最后一幕是街角咖啡馆的零点烟花。`;
    }
    const route = card.dateChoices?.length ? `这一路，${card.userName}选了${card.dateChoices.map(s => `「${s}」`).join('、')}。` : '';
    const last = card.dateLastChoice ? `最后的选择是「${card.dateLastChoice}」。` : '';
    return `${speaker}刚刚和${card.userName}在「特别时光」里一起过了平安夜。${route}${last}这次约会的结局是《${card.endingTitle}》。`;
}

// Creation and import share a whitelist. Never copy the complete date history into chat.
function normalizeDateCard(input: Partial<ChristmasEventChatCard>): ChristmasEventChatCard {
    const card: ChristmasEventChatCard = {
        type: 'christmas_event_card', version: 1, dateEdition: true,
        runId: compact(input.runId, 100) || 'xmas-date-2026',
        title: '圣诞约会',
        charName: compact(input.charName, 80) || 'TA',
        userName: compact(input.userName, 80) || '我',
        timestamp: Number.isFinite(input.timestamp) ? Number(input.timestamp) : Date.now(),
        dateChoices: compactList(input.dateChoices, input.endingTitle === '第五分钟' ? 5 : 3, 60),
        dateLastChoice: compact(input.dateLastChoice, 80),
        endingTitle: compact(input.endingTitle, 60) || '平安夜之约',
        echoLines: dateSpeech(input.echoLines),
        keepsakeLabels: [], twoCandlesLine: '', charWindowWord: '',
        userPrayerText: '', userDrewFrost: false, charFrostWord: '', summary: '',
    };
    if (isFifthCard(card)) {
        card.title = '第五分钟';
        card.echoLines = [];
    }
    card.summary = dateSummary(card, card.charName);
    return card;
}

export function createDateCard(m: DateMemory, charName: string, userName: string): ChristmasEventChatCard {
    const selected = (index: number) => {
        const turn = m.history[index];
        return turn?.card.choices[turn.pick];
    };
    const last = selected(m.history.length - 1);
    const replies = dateSpeech(m.finale.lines);
    return normalizeDateCard({
        runId: m.id, charName, userName, timestamp: m.completedAt,
        dateChoices: [0, 3, 6].map(i => selected(i)?.label ?? ''),
        dateLastChoice: last?.label, endingTitle: m.finale.title,
        echoLines: replies.length ? replies : dateSpeech(last?.reaction),
    });
}

export function makeWindowCard(runId: string, charName: string, userName: string, dateChoices: string[], route: [string,string]) {
    return normalizeDateCard({
        runId, charName, userName, timestamp: Date.now(), dateChoices,
        dateLastChoice: route[0], endingTitle: route[1], echoLines: [],
    });
}
