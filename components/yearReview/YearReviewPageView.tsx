/**
 * 年度报告的一页。文字全部来自 utils/yearReview/copy.ts 的 YearReviewPageText，这里只管排版；
 * 条形和柱状图的长短取自数字快照。版式照 docs/year-review.md 对应的样稿。
 * 这一块会被 html2canvas 截成图，所以样式里不用渐变背景、遮罩和 backdrop-filter。
 */
import React, { useEffect, useState } from 'react';
import { hourText, type YearReviewBlock, type YearReviewPageText } from '../../utils/yearReview/copy';
import type { YearReviewAchievement } from '../../utils/yearReview/achievements';
import type { YearReviewNumbers, YearReviewWithChar } from '../../utils/yearReview/numbers';
import type { YearReviewPhrase } from '../../utils/yearReview/phrases';
import { DB } from '../../utils/db';
import { photoMembers, type PhotoSlot, type YearPhoto } from '../../utils/yearReview/photo';
import YearReviewPoster from './YearReviewPoster';
import { Ledge, Perch, perching, ROOM } from './YearPerch';
import { Envelope, RollingNumber, rollDelay, YearLights } from './YearMotion';
import YearMedal, { LevelDots } from './YearMedal';
import YearNeuralNet from './YearNeuralNet';
import YearPhotoScene from './YearPhotoScene';
import YearReviewAvatar from './YearReviewAvatar';
import TokenImg from '../os/TokenImg';

export interface YearReviewCharInfo { name: string; avatar?: string }

const CARD = 'rounded-3xl border border-slate-200 bg-[#fffefe] shadow-[0_8px_24px_rgba(15,23,42,0.05)]';
const EYEBROW = 'text-xs font-semibold tracking-[0.3em] text-[#66735a]';
const BAR_COLORS = ['#66735a', '#8f9c7d', '#b4bea6'];
/** 「见了 22 面」→ 前缀、数字、后缀；没有数字时不匹配 */
const NUMBER_PARTS = /^(\D*?)(\d[\d,]*)\s*(.*)$/;

const Title: React.FC<{ children: React.ReactNode; size?: number }> = ({ children, size = 20 }) => (
    <h2 className="m-0 min-w-0 break-words font-medium leading-[1.6] text-slate-700" style={{ fontSize: size }}>{children}</h2>
);

/** 大字：带数字的拆成「小字 + 大号数字 + 小字」，没有数字的按普通大字。 */
function Big({ text, size }: { text: string; size: string }) {
    const parts = text.match(NUMBER_PARTS);
    if (!parts) return <p className="m-0 break-words text-2xl font-semibold leading-snug text-slate-800">{text}</p>;
    return <p className="m-0 flex flex-wrap items-baseline gap-x-2 text-slate-700">
        {parts[1].trim() && <span className="text-base font-medium">{parts[1].trim()}</span>}
        <span className="font-semibold leading-[1.05] tracking-[-0.02em] text-slate-800 tabular-nums" style={{ fontSize: size }}><RollingNumber text={parts[2]} /></span>
        {parts[3] && <span className="text-lg font-medium">{parts[3]}</span>}
    </p>;
}

const RankPill: React.FC<{ text: string }> = ({ text }) => (
    <span className="self-start rounded-full bg-[#eef1ea] px-3 py-1.5 text-[13px] font-bold leading-snug text-[#4d5744]">{text}</span>
);

/** 一段的通用排法：有引子的放浅色块里；只有说明和排名句的也放浅色块；其余是大字、说明、排名胶囊。 */
function Block({ block, bigSize = 'min(80px, 20cqw)', plainBig, seat }: { block: YearReviewBlock; bigSize?: string; plainBig?: boolean; /** 上沿坐着人：一定放浅色块，第一行字往下让开脚 */ seat?: boolean }) {
    if (block.lead || seat || (!block.big && block.rank && block.lines.length)) {
        return <div className="flex flex-col gap-1.5 rounded-[20px] bg-[#eef1ea] px-[18px] py-4" style={seat ? { paddingTop: 34 } : undefined}>
            {block.lead && <span className="text-[13px] text-slate-600">{block.lead}</span>}
            {block.big && <span className="break-words text-[22px] font-bold text-[#4d5744]">{block.big}</span>}
            {block.lines.map(line => <span key={line} className={block.lead ? 'text-xs text-slate-600' : 'text-[13px] text-slate-600'}>{line}</span>)}
            {block.rank && <span className="text-[17px] font-bold text-[#4d5744]">{block.rank}</span>}
        </div>;
    }
    return <div className="flex flex-col gap-1.5">
        {block.big && (plainBig
            ? <p className="m-0 break-words font-semibold leading-[1.1] tracking-[-0.02em] text-slate-800" style={{ fontSize: bigSize }}>{block.big}</p>
            : <Big text={block.big} size={bigSize} />)}
        {block.lines.map(line => <p key={line} className="m-0 text-base leading-[1.7] text-slate-700">{line}</p>)}
        {block.rank && <div className="mt-1 flex"><RankPill text={block.rank} /></div>}
    </div>;
}

function Speech({ page, char }: { page: YearReviewPageText; char: YearReviewCharInfo | null }) {
    return <>{page.speech.map(s => <div key={s.text} className={`flex items-start gap-3 p-4 ${CARD}`}>
        <YearReviewAvatar name={s.speaker} avatar={char?.avatar} size={36} />
        <div className="flex min-w-0 flex-col gap-1">
            <span className="truncate text-xs text-slate-500">{s.speaker}</span>
            <p className="m-0 whitespace-pre-wrap break-words text-[15px] leading-[1.7] text-slate-700">{s.text}</p>
        </div>
    </div>)}</>;
}

/** 列表卡片：小字标签在上、粗体值在下，行间细线。 */
function ItemList({ items }: { items: YearReviewPageText['items'] }) {
    if (!items.length) return null;
    return <dl className={`m-0 flex flex-col px-[18px] py-1 ${CARD}`}>
        {items.map(item => <div key={item.label} className="flex flex-col gap-0.5 border-b border-slate-100 py-3.5 last:border-b-0">
            <dt className="text-xs text-slate-500">{item.label}</dt>
            <dd className="m-0 break-words text-base font-bold text-slate-800">{item.value}</dd>
        </div>)}
    </dl>;
}

/** 排名条：前三名和大家去得最多的地方共用。widths 是 0–100 的百分比。 */
function BarList({ items, widths, title }: { items: YearReviewPageText['items']; widths: number[]; title?: string | null }) {
    return <div className={`flex flex-col gap-3.5 p-[18px] ${CARD}`}>
        {title && <span className="text-xs text-slate-500">{title}</span>}
        <ol className="m-0 flex list-none flex-col gap-3.5 p-0">
            {items.map((item, i) => <li key={item.label} className="flex flex-col gap-1.5">
                <div className="flex justify-between gap-3 text-sm">
                    <span className={`min-w-0 truncate ${i === 0 ? 'font-bold text-slate-800' : 'font-semibold text-slate-700'}`}>{i + 1}　{item.label}</span>
                    <span className="shrink-0 text-slate-600">{item.value}</span>
                </div>
                <div className="h-1.5 rounded-full bg-[#f1f3ef]">
                    <div className="yr-stretch h-1.5 rounded-full" style={{ width: `${Math.max(2, Math.min(100, widths[i] ?? 0))}%`, background: BAR_COLORS[i] ?? BAR_COLORS[2], animationDelay: `${.15 + i * .15}s` }} />
                </div>
            </li>)}
        </ol>
    </div>;
}

function HourChart({ distribution, peak }: { distribution: number[]; peak: number }) {
    const max = Math.max(...distribution, 1);
    return <div role="img" aria-label={`一天 24 小时里你发言的分布，${hourText(peak)}最多`} className="flex flex-col gap-1.5">
        <div className="flex h-[72px] items-end gap-[3px]">
            {distribution.map((value, hour) => <div key={hour} className="yr-rise flex-1 rounded-t-[3px]"
                style={{ animationDelay: `${hour * .03}s`, height: Math.max(2, (value / max) * 72), background: hour === peak ? '#66735a' : 'var(--yr-bar, #c3ccb6)' }} />)}
        </div>
        <div aria-hidden="true" className="flex justify-between text-[11px] text-slate-500"><span>0 点</span><span>6 点</span><span>12 点</span><span>18 点</span><span>23 点</span></div>
    </div>;
}

/** 你和 TA 各说了多少字：两根柱子按字数定高低，有小人时各坐一根。 */
function CharsChart({ page, withChar, photo }: { page: YearReviewPageText; withChar: YearReviewWithChar; photo: YearPhoto | null }) {
    const values = [withChar.userChars, withChar.charChars];
    const max = Math.max(...values, 1);
    return <div className="flex items-end justify-center gap-9" style={{ paddingTop: photo ? ROOM.sit : 0 }}>
        {page.items.map((item, i) => <div key={i} className="flex w-28 flex-col items-center gap-0.5">
            <div className="relative w-full" style={{ height: 44 + 106 * values[i] / max }}>
                <div className="yr-rise absolute inset-0 rounded-t-[14px]" style={{ background: i ? '#8b6878' : '#dfae9b', animationDelay: `${.2 + i * .2}s` }} />
                {photo && <Perch figure={i ? photo.char : photo.user} pose="sit" x="50%" dir={i ? -1 : 1} delay={.8 + i * .2} />}
            </div>
            <span className="mt-2 max-w-full truncate text-xs text-slate-500">{item.label}</span>
            <span className="whitespace-nowrap text-xl font-bold text-slate-800">{item.value}</span>
        </div>)}
    </div>;
}

/** 12 个月各月条数。坐人的柱子至少 34 像素高，空月份上的脚也碰不到月份数字。TA 坐在最高的那根上，你坐在离得开的几根里最高的一根上。 */
function MonthChart({ months, name, photo }: { months: number[]; name: string; photo: YearPhoto | null }) {
    const max = Math.max(...months, 1);
    const peak = months.indexOf(max);
    // 隔开 4 个月以上两个人才不会叠在一起
    const apart = months.map((_, i) => i).filter(i => Math.abs(i - peak) >= 4);
    const second = apart.reduce((best, i) => (months[i] > months[best] ? i : best), apart[0]);
    const height = (i: number) => Math.max(seats.some(([, at]) => at === i) ? 34 : 3, months[i] / max * 150);
    const seats: [PhotoSlot, number][] = photo?.user && photo.char ? [['char', peak], ['user', second]] : photo?.char ? [['char', peak]] : photo?.user ? [['user', peak]] : [];
    return <div role="img" aria-label={`一年里各月和 ${name} 聊的条数，${peak + 1} 月最多`} className="relative flex items-end gap-1.5" style={{ paddingTop: seats.length ? ROOM.sit : 0 }}>
        {months.map((_, i) => <div key={i} className="flex flex-1 flex-col items-center gap-1">
            <div className="yr-rise w-full rounded-t-md" style={{ height: height(i), background: i === peak ? '#66735a' : '#a9c6ba', animationDelay: `${i * .06}s` }} />
            <span aria-hidden="true" className="text-[11px] leading-4 text-slate-500">{i + 1}</span>
        </div>)}
        {/* 放在整排外面，最边上的两个月也不会把人挤出屏幕。20 是月份那行字的高度 */}
        {seats.map(([slot, i]) => <Perch key={slot} figure={photo![slot]} pose="sit" dir={i < 6 ? 1 : -1} delay={.6 + i * .06}
            x={`clamp(22px, ${(i + .5) / 12 * 100}%, calc(100% - 22px))`} edge={`calc(100% - ${20 + height(i)}px)`} />)}
    </div>;
}

/** 封着、正在拆、拆开了 */
export type LetterState = 'sealed' | 'opening' | 'open';

/** 「打开看看」：具体的记忆默认收着，看的人自己点开。 */
function SecretButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
    return <button type="button" aria-expanded={open} onClick={onToggle}
        className="-my-1 min-h-[44px] self-start rounded-full text-[13px] font-bold text-[#4d5744] underline decoration-[#b4bea6] underline-offset-4">{open ? '收起来' : '打开看看'}</button>;
}

/** 最长的一个故事：一条线，每段记忆一个结，人坐在两头。 */
function StoryLine({ marks, photo }: { marks: number[]; photo: YearPhoto | null }) {
    return <Ledge photo={photo} spots={[{ slot: 'user', pose: 'sit', x: '17%', delay: .3 }, { slot: 'char', pose: 'sit', x: '83%', dir: -1, delay: 1.9 }]}>
        <div aria-hidden="true" className="relative h-3.5">
            <div className="yr-line absolute inset-x-0 h-1.5 rounded-full bg-[#c59a80]" />
            {marks.map((at, i) => <span key={i} className="yr-bead absolute -top-1 h-3.5 w-3.5 rounded-full border-[3px] border-[#9c6f57]"
                style={{ animationDelay: `${.3 + at * 1.8 + i * .03}s`, left: `calc(${at * 100}% - ${at * 14}px)`, background: i && i < marks.length - 1 ? '#fffdf4' : '#9c6f57' }} />)}
        </div>
    </Ledge>;
}

/** 最开始的几句，照聊天的样子左右排开。 */
function FirstLines({ page, char, children }: { page: YearReviewPageText; char: string; children: React.ReactNode }) {
    return <div className={`flex flex-col gap-2.5 px-[18px] py-4 ${CARD}`}>
        <span className="text-xs text-slate-500">最开始的几句</span>
        {page.items.map((item, i) => <p key={i} className={`yr-step m-0 max-w-[85%] break-words rounded-2xl px-3.5 py-2 text-[15px] leading-[1.6] ${item.label === char ? 'self-start bg-[#f1f3ef] text-slate-700' : 'self-end bg-[#66735a] text-white'}`}
            style={{ animationDelay: `${i * .2}s` }}>{item.value}</p>)}
        {children}
    </div>;
}

/** 常说的几句，说得越多字越大。 */
function PhraseCard({ label, phrases, hidden }: { label: string; phrases: YearReviewPhrase[]; hidden: string }) {
    return <div className={`flex flex-col gap-2.5 p-[18px] ${CARD}`}>
        <span className="truncate text-xs text-slate-500">{label}</span>
        {hidden ? <span className="text-lg font-semibold text-slate-800">{hidden}</span>
            : phrases.map((phrase, i) => <div key={phrase.text} className="yr-step flex items-baseline justify-between gap-3" style={{ animationDelay: `${.15 + i * .2}s` }}>
                <span className="min-w-0 break-words font-bold leading-[1.3] text-slate-800" style={{ fontSize: [30, 23, 18][i] }}>{phrase.text}</span>
                <span className="shrink-0 text-[13px] tabular-nums text-slate-600">{phrase.count.toLocaleString('en-US')} 次</span>
            </div>)}
    </div>;
}

/** 报告里只存表情的名字，图现从表情库里找；已经删掉的只剩名字。 */
function Sticker({ name }: { name: string }) {
    /** undefined 是还在找，null 是没有 */
    const [url, setUrl] = useState<string | null>();
    useEffect(() => {
        let live = true;
        DB.getEmojis().then(list => { if (live) setUrl(list.find(emoji => emoji.name === name)?.url ?? null); },
            error => { console.warn('[YearReview] 表情库没能读出来，只显示名字', error); if (live) setUrl(null); });
        return () => { live = false; };
    }, [name]);
    // 存图时会等这个标记消失再截
    if (url === undefined) return <span hidden data-perch-pending="" />;
    return url ? <TokenImg value={url} alt={name} onError={() => setUrl(null)} className="h-16 w-16 shrink-0 rounded-xl object-contain" /> : null;
}

export default function YearReviewPageView({ page, numbers, char, topCharAvatar, photo = {}, open = false, onToggleSecret, letter = 'open', onOpenLetter = () => {}, badge, onSwapBadge }: {
    /** 汇总海报上挂的徽章 */
    badge?: YearReviewAchievement;
    onSwapBadge?: () => void;
    /** 寄语那封信拆到哪一步了 */
    letter?: LetterState;
    onOpenLetter?: () => void;
    /** 具体的记忆露出来了没有 */
    open?: boolean;
    /** 给了才显示「打开看看」；分享面板开着时不给，截图里就没有这个按钮 */
    onToggleSecret?: () => void;
    photo?: YearPhoto;
    page: YearReviewPageText;
    numbers: YearReviewNumbers;
    /** 点评角色；不点评时为 null */
    char: YearReviewCharInfo | null;
    /** 「陪你最久的」第一名的头像 */
    topCharAvatar?: string;
}) {
    const scene = photoMembers(photo).length ? <YearPhotoScene photo={photo} page={page.id} open /> : null;
    const [first, ...rest] = page.blocks;
    /** 这一页小人和数字待在一起时才有 */
    const perched = perching(page.id, numbers, photo) ? photo : null;
    const [word, setWord] = useState<number | null>(null);
    const secretButton = page.secret && onToggleSecret ? <SecretButton open={open} onToggle={onToggleSecret} /> : null;
    switch (page.id) {
        case 'cover':
            return <>
                {scene}
                <div className="flex flex-col gap-1.5">
                    <span className={`${EYEBROW} text-[13px]`}>{page.title}</span>
                    <p className="m-0 font-semibold leading-none tracking-[-0.02em] text-slate-800" style={{ fontSize: 'min(104px, 26cqw)' }}>{first?.big}</p>
                    {first?.lines.map(line => <p key={line} className="m-0 mt-2.5 break-words text-xl font-medium leading-[1.6] text-slate-700">{line}</p>)}
                </div>
                <Speech page={page} char={char} />
            </>;

        case 'firstDay': {
            const date = first?.big?.match(/^(\d{4} 年) (.+)$/);
            const [lead, ...notes] = first?.lines ?? [];
            return <>
                <Title size={22}>{page.title}</Title>
                {date && <div className="flex flex-col gap-1">
                    <span className="text-lg font-semibold text-[#66735a]">{date[1]}</span>
                    <span className="font-semibold leading-[1.05] tracking-[-0.02em] text-slate-800" style={{ fontSize: 'min(72px, 18cqw)' }}>{date[2]}</span>
                </div>}
                {lead && <p className="m-0 text-lg leading-[1.7] text-slate-700">{lead.split(/(\d[\d,]*)/).map((part, i) =>
                    i % 2 ? <strong key={i} className="text-[28px] font-bold text-slate-800">{part}</strong> : part)}</p>}
                {notes.map(note => <p key={note} className="m-0 text-xs leading-[1.7] text-slate-500">{note}</p>)}
            </>;
        }

        case 'topChar': {
            const top = numbers.topChars[0]?.messages || 1;
            return <>
                <Title>{page.title}</Title>
                {first?.big
                    ? <div className="flex items-center gap-4">
                        <YearReviewAvatar name={first.big} avatar={topCharAvatar} size={88} tone="deep" />
                        <div className="flex min-w-0 flex-col gap-1">
                            <span className="break-words font-bold leading-[1.1] text-slate-800" style={{ fontSize: 'min(44px, 11cqw)' }}>{first.big}</span>
                            {first.lines.map(line => <span key={line} className="text-[15px] text-slate-700">{line}</span>)}
                        </div>
                    </div>
                    : first && <Block block={first} />}
                {page.items.length > 1 && <BarList items={page.items} widths={numbers.topChars.map(c => (c.messages / top) * 100)} />}
                <Speech page={page} char={char} />
            </>;
        }

        case 'total': {
            const size = 'min(80px, 20cqw)';
            return <>
                <Title>{page.title}</Title>
                <Ledge photo={perched} edge={`calc(${size} * .18)`} spots={rest.length
                    ? [{ slot: 'user', pose: 'lieBubble', x: 'min(13%, 46px)', delay: rollDelay(first.big) }]
                    : [{ slot: 'user', pose: 'lieBubble', x: 'min(13%, 46px)', delay: rollDelay(first.big) }, { slot: 'char', pose: 'lieBubble', x: 'min(42%, 144px)', dir: -1, delay: rollDelay(first.big) }]}>
                    <Block block={first} bigSize={size} />
                </Ledge>
                {rest.map((block, i) => <Ledge key={i} photo={perched} spots={[{ slot: 'char', pose: 'sit', x: '84%', dir: -1 }]}><Block block={block} seat={!!perched?.char} /></Ledge>)}
                <Speech page={page} char={char} />
            </>;
        }

        case 'withChar':
            return <>
                <div className="flex flex-col gap-1">
                    <Title>{page.title}</Title>
                    {first && <Block block={first} bigSize="min(64px, 16cqw)" />}
                </div>
                {numbers.withChar && <CharsChart page={page} withChar={numbers.withChar} photo={perched} />}
                {rest.map((block, i) => <div key={i} className="flex flex-col gap-1.5 rounded-[20px] bg-[#eef1ea] px-[18px] py-4 text-[15px] leading-[1.6] text-slate-700">
                    {block.lines.map(line => <span key={line}>{line}</span>)}
                </div>)}
            </>;

        case 'firstTalk': {
            const date = first?.big?.match(/^(\d{4} 年) (.+)$/);
            return <>
                <Title>{page.title}</Title>
                {/* 年份那行占 32 像素，人趴在日期上、露在年份右边 */}
                {date && <Ledge photo={perched} edge="calc(32px + min(72px, 18cqw) * .08)" spots={[{ slot: 'user', pose: 'hideChat', x: 'min(42%, 144px)' }]}>
                    <div className="flex flex-col gap-1">
                        <span className="text-lg font-semibold text-[#66735a]">{date[1]}</span>
                        <span className="block font-semibold leading-[1.05] tracking-[-0.02em] text-slate-800" style={{ fontSize: 'min(72px, 18cqw)' }}>{date[2]}</span>
                    </div>
                </Ledge>}
                {rest.map((block, i) => <Ledge key={i} photo={perched} spots={[{ slot: 'char', pose: 'sit', x: '80%', dir: -1 }]}><Block block={block} /></Ledge>)}
                {(page.items.length > 0 || secretButton) && <FirstLines page={page} char={numbers.withChar?.name ?? ''}>{secretButton}</FirstLines>}
            </>;
        }

        case 'bestMonth':
            return <>
                <div className="flex flex-col gap-1">
                    <Title>{page.title}</Title>
                    <p className="m-0 font-semibold leading-[1.1] tracking-[-0.02em] text-slate-800" style={{ fontSize: 'min(64px, 16cqw)' }}>{first?.big}</p>
                </div>
                {numbers.withChar && <MonthChart months={numbers.withChar.months} name={numbers.withChar.name} photo={perched} />}
                {first?.lines.map(line => <p key={line} className="m-0 text-base leading-[1.7] text-slate-700">{line}</p>)}
            </>;

        case 'hours': {
            const asleep = { slot: 'user', pose: 'doze', x: '74%' } as const;
            const peeking = { slot: 'char', pose: 'hideChat', x: '26%' } as const;
            const spoken = page.speech.length > 0;
            return <>
                <div className="flex flex-col gap-1">
                    <Title>{page.title}</Title>
                    {first && <Block block={first} plainBig bigSize="min(64px, 15cqw)" />}
                </div>
                {numbers.hours.peakHour !== null && <HourChart distribution={numbers.hours.distribution} peak={numbers.hours.peakHour} />}
                <Ledge photo={perched} spots={spoken ? [asleep] : [asleep, peeking]}><ItemList items={page.items} /></Ledge>
                {spoken && <Ledge photo={perched} spots={[peeking]}><Speech page={page} char={char} /></Ledge>}
            </>;
        }

        case 'lights':
            return <>
                <div className="flex flex-col gap-1">
                    <Title>{page.title}</Title>
                    {first && <Block block={first} bigSize="min(72px, 18cqw)" />}
                </div>
                <Ledge photo={perched} spots={[{ slot: 'user', pose: 'sit', x: '22%' }, { slot: 'char', pose: 'sit', x: '78%', dir: -1 }]}>
                    {/* 上面留 30 像素给垂下来的脚 */}
                    <div className="yr-night px-2 pb-2" style={{ paddingTop: perched ? 30 : 8 }}><div className="mx-auto max-w-[460px]"><YearLights year={numbers.year} lights={numbers.lights ?? ''} /></div></div>
                </Ledge>
            </>;

        case 'phrases': {
            const { phrases, name } = numbers.chat!;
            return <>
                <Title>{page.title}</Title>
                {phrases!.mine.length > 0 && <PhraseCard label="你常说" phrases={phrases!.mine} hidden={open ? '' : page.items[0].value} />}
                {phrases!.theirs.length > 0 && <PhraseCard label={`${name} 常说`} phrases={phrases!.theirs} hidden={open ? '' : page.items[0].value} />}
                {page.blocks.map((block, i) => <Block key={i} block={block} />)}
            </>;
        }

        case 'habits':
            return <>
                <Title>{page.title}</Title>
                <dl className={`m-0 flex flex-col px-[18px] py-1 ${CARD}`}>
                    {numbers.chat!.habits.map((habit, i) => <div key={habit.key} className="yr-step flex items-center gap-3 border-b border-slate-100 py-3.5 last:border-b-0" style={{ animationDelay: `${.15 + i * .2}s` }}>
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <dt className="text-xs text-slate-500">{page.items[i].label}</dt>
                            <dd className="m-0 break-words text-[15px] font-semibold leading-[1.65] text-slate-800">{page.items[i].value}</dd>
                        </div>
                        {habit.key === 'sticker' && open && <Sticker name={habit.name} />}
                    </div>)}
                    {secretButton && <div className="py-1">{secretButton}</div>}
                </dl>
                <Speech page={page} char={char} />
            </>;

        case 'apart': {
            const [back] = rest;
            return <>
                <div className="flex flex-col gap-1">
                    <Title>{page.title}</Title>
                    {first && <Block block={first} />}
                </div>
                {back && <div className={`flex flex-col gap-1.5 px-[18px] py-4 ${CARD}`}>
                    <span className="text-xs text-slate-500">{back.lead}</span>
                    <p className="m-0 break-words text-[17px] font-semibold leading-[1.7] text-slate-800">{back.big}</p>
                    {secretButton}
                </div>}
            </>;
        }

        case 'once':
            return <>
                <Title>{page.title}</Title>
                <dl className="m-0 flex flex-col gap-3">
                    {page.items.map((item, i) => <div key={i} className={`yr-step flex flex-col gap-1 px-[18px] py-4 ${CARD}`} style={{ animationDelay: `${.15 + i * .3}s` }}>
                        <dt className="text-[13px] font-bold text-[#66735a]">{item.label}</dt>
                        <dd className="m-0 break-words text-lg font-semibold leading-[1.6] text-slate-800">{item.value}</dd>
                    </div>)}
                </dl>
                {secretButton}
            </>;

        case 'life':
            return <>
                <Title>{page.title}</Title>
                {page.items.length > 0 && <dl className="m-0 grid grid-cols-2 gap-2.5">
                    {page.items.map(item => {
                        const parts = item.value.match(NUMBER_PARTS);
                        const label = parts?.[1].trim() ? `${item.label} · ${parts[1].trim()}` : item.label;
                        return <div key={item.label} className="flex min-w-0 flex-col gap-0.5 rounded-[20px] border border-slate-200 bg-[#fffefe] p-4">
                            <dt className="truncate text-xs text-slate-500">{label}</dt>
                            <dd className="m-0 text-[30px] font-semibold text-slate-800 tabular-nums">
                                {parts ? <>{parts[2]} <span className="text-sm font-medium text-slate-700">{parts[3]}</span></> : item.value}
                            </dd>
                        </div>;
                    })}
                </dl>}
                {page.blocks.map((block, i) => <Block key={i} block={block} />)}
                <Speech page={page} char={char} />
            </>;

        case 'achievements': {
            // 上面站着人时三行放不下，改成一行四枚小一点的
            const small = photoMembers(photo).length > 0 && page.items.length > 6;
            return <>
                <Title>{page.title}</Title>
                <ul className={`m-0 flex list-none flex-wrap justify-center gap-y-5 p-0 ${small ? '-mx-3' : ''}`}>
                    {numbers.achievements?.map((achievement, i) => {
                        const { label, value } = page.items[i];
                        return <li key={achievement.key} className={`yr-bead flex flex-col items-center gap-0.5 text-center ${small ? 'w-1/4' : 'w-1/3'}`} style={{ animationDelay: `${.2 + i * .18}s` }}>
                            <YearMedal achievement={achievement} width={small ? 74 : 84} />
                            <span className="text-xs text-slate-600">{label}</span>
                            <span className="whitespace-nowrap text-[15px] font-bold tabular-nums tracking-tight text-slate-800">{value.split('，')[0]}</span>
                            <span className="flex items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold text-slate-600">第 {achievement.level} 级<LevelDots level={achievement.level} /></span>
                            {achievement.percent !== null && <span className="whitespace-nowrap text-[11px] text-slate-600">超过 {achievement.percent}% 的人</span>}
                        </li>;
                    })}
                </ul>
            </>;
        }

        case 'everyone':
            return <>
                <div className="flex flex-col gap-1.5">
                    <h2 className="m-0 text-[26px] font-bold leading-normal text-slate-800">{page.title}</h2>
                    {first?.lines.map(line => <p key={line} className="m-0 text-base leading-[1.7] text-slate-700">{line}</p>)}
                </div>
                {page.items.length > 0 && <BarList items={page.items} title={page.itemsTitle} widths={numbers.everyone?.apps.map(app => app.share) ?? []} />}
                {rest.map((block, i) => <Block key={i} block={block} />)}
            </>;

        case 'memory':
            return <>
                <div className="flex flex-col gap-1">
                    <Title>{page.title}</Title>
                    {first && <Block block={first} />}
                </div>
                {page.items.length > 0 && <div className={`flex flex-col gap-3 p-[18px] ${CARD}`}>
                    {page.itemsTitle && <div className="flex items-center gap-2.5">
                        {char && <YearReviewAvatar name={char.name} avatar={char.avatar} size={28} />}
                        <span className="min-w-0 truncate text-[13px] text-slate-600">{page.itemsTitle}</span>
                    </div>}
                    <ol className="m-0 flex list-none flex-col gap-3 p-0">
                        {page.items.map((item, i) => <li key={item.label + item.value} className="yr-step flex gap-3" style={{ animationDelay: `${.3 + i * .25}s` }}>
                            <span className="w-11 shrink-0 pt-0.5 text-[13px] font-bold text-[#66735a]">{item.label}</span>
                            <span className="min-w-0 break-words text-[15px] leading-[1.65] text-slate-700">{item.value}</span>
                        </li>)}
                    </ol>
                </div>}
            </>;

        case 'neural': {
            const { bond } = numbers;
            const focus = page.items.length ? word : null;
            const told = first && focus !== null ? { ...first, lines: [`「${bond!.words[focus]}」出现在 ${bond!.wordCounts[focus].toLocaleString('en-US')} 件事里。`] } : first;
            return <>
                <div className="flex flex-col gap-1">
                    <Title>{page.title}</Title>
                    {told && <Block block={told} bigSize="min(72px, 18cqw)" />}
                </div>
                {bond && bond.words.length > 0 && <YearNeuralNet words={bond.words} links={bond.wordLinks} memories={bond.memories} covered={!page.items.length} focus={focus} onFocus={setWord} />}
                {/* 收着词的时候点不了，存图里也不需要这句 */}
                {page.items.length > 0 && <p data-html2canvas-ignore="true" className="m-0 -mt-3 text-center text-xs text-slate-500">节点可点击</p>}
                {rest.map((block, i) => <Ledge key={i} photo={perched} spots={[{ slot: 'user', pose: 'sit', x: '52%' }, { slot: 'char', pose: 'sit', x: '84%', dir: -1 }]}><Block block={block} /></Ledge>)}
            </>;
        }

        case 'recalled': {
            const size = 'min(72px, 18cqw)';
            const [top] = rest;
            return <>
                <Title>{page.title}</Title>
                <Ledge photo={perched} edge={`calc(${size} * .18)`} spots={[{ slot: 'user', pose: 'lieBubble', x: 'min(26%, 90px)', delay: rollDelay(first?.big) }]}><Block block={first} bigSize={size} /></Ledge>
                {top && <Ledge photo={perched} spots={[{ slot: 'char', pose: 'doze', x: '74%' }]}><div className={`flex flex-col gap-1.5 px-[18px] py-4 ${CARD}`}>
                    <span className="text-xs text-slate-500">{top.lead}</span>
                    <p className="m-0 break-words text-[17px] font-semibold leading-[1.7] text-slate-800">{top.big}</p>
                    {top.lines.map(line => <span key={line} className="text-xs text-slate-500">{line}</span>)}
                    {secretButton}
                </div></Ledge>}
            </>;
        }

        case 'story': {
            const marks = numbers.bond?.story?.marks;
            return <>
                <div className="flex flex-col gap-2">
                    <Title>{page.title}</Title>
                    <p className="m-0 break-words font-semibold leading-[1.25] text-slate-800" style={{ fontSize: Array.from(first?.big ?? '').length > 12 ? 'min(32px, 8cqw)' : 'min(44px, 11cqw)' }}>{first?.big}</p>
                    {first?.lines.map(line => <p key={line} className="m-0 text-base leading-[1.7] text-slate-700">{line}</p>)}
                    {secretButton}
                </div>
                {marks && <StoryLine marks={marks} photo={perched} />}
                {rest.map((block, i) => <Block key={i} block={block} />)}
            </>;
        }

        case 'wishes':
            return <>
                <div className="flex flex-col gap-1">
                    <Title>{page.title}</Title>
                    {first && <Block block={first} bigSize="min(80px, 20cqw)" />}
                </div>
                {page.items.length > 0 && <Ledge photo={perched} spots={[{ slot: 'user', pose: 'sit', x: '30%' }, { slot: 'char', pose: 'sit', x: '74%', dir: -1 }]}>
                    <div className={`flex flex-col px-[18px] py-1 ${CARD}`} style={perched ? { paddingTop: 30 } : undefined}>
                        <dl className="m-0 flex flex-col">
                            {page.items.map((item, i) => <div key={i} className="yr-step flex gap-3 border-b border-slate-100 py-3 last:border-b-0" style={{ animationDelay: `${.4 + i * .3}s` }}>
                                <dt className="w-11 shrink-0 pt-0.5 text-[13px] font-bold text-[#66735a]">{item.label}</dt>
                                <dd className="m-0 min-w-0 break-words text-[15px] leading-[1.65] text-slate-700">{item.value}</dd>
                            </div>)}
                        </dl>
                        {secretButton}
                    </div>
                </Ledge>}
                {rest.map((block, i) => <Block key={i} block={block} />)}
            </>;

        case 'keywords':
            return <>
                <div className="flex items-center gap-2.5">
                    {char && <YearReviewAvatar name={char.name} avatar={char.avatar} size={36} />}
                    <Title size={18}>{page.title}</Title>
                </div>
                <div className="flex flex-col gap-[22px]">
                    {page.items.map((item, i) => <div key={item.label} className="yr-step flex flex-col gap-1" style={{ animationDelay: `${.2 + i * .45}s` }}>
                        <span className={`break-words font-bold leading-[1.2] ${i === 1 ? 'text-[#4d5744]' : 'text-slate-800'}`} style={{ fontSize: 'min(48px, 12cqw)' }}>{item.label}</span>
                        {item.value && <span className="text-[15px] leading-[1.7] text-slate-700">{item.value}</span>}
                    </div>)}
                </div>
                {page.blocks.map((block, i) => <div key={i} className={`flex flex-col gap-1.5 p-[18px] ${CARD}`}>
                    <span className="text-xs text-slate-500">{block.lead}</span>
                    <span className="break-words text-[26px] font-bold text-slate-800">{block.big}</span>
                </div>)}
            </>;

        case 'letter': {
            const [speech] = page.speech;
            return <>
                <Title>{page.title}</Title>
                {speech && <Ledge photo={perched} spots={[{ slot: 'user', pose: 'lieBubble', x: '25%' }, { slot: 'char', pose: 'sit', x: '78%', dir: -1 }]}>
                    {/* 信没拆也先占好位置，拆开时标题和小人不会跳 */}
                    <div className="relative" style={{ minHeight: letter === 'open' ? undefined : 'calc(100cqw * 214 / 342)' }}>
                        {letter !== 'open' && <div className="absolute inset-x-0 top-0"><Envelope opening={letter === 'opening'} onOpen={onOpenLetter} /></div>}
                        <div className={`${letter === 'open' ? 'yr-letter' : 'invisible'} flex flex-col gap-4 rounded-[28px] px-[22px] py-6 ${CARD}`} style={perched?.char && { paddingTop: 34 }}>
                            {speech.text.split(/\n+/).map((paragraph, i) => <p key={i} className={`${letter === 'open' ? 'yr-step' : ''} m-0 break-words text-base leading-[1.9] text-slate-700`} style={{ animationDelay: `${.35 + i * .35}s` }}>{paragraph}</p>)}
                            <div className="mt-1 flex items-center justify-end gap-2.5">
                                <span className="min-w-0 truncate text-[15px] font-bold text-slate-800">{speech.speaker}</span>
                                <YearReviewAvatar name={speech.speaker} avatar={char?.avatar} size={36} />
                            </div>
                        </div>
                    </div>
                </Ledge>}
            </>;
        }

        case 'summary':
            return <YearReviewPoster page={page} photo={photo} badge={badge} onSwapBadge={onSwapBadge} />;

        default:
            // meet、notes：标题、各段、点评
            return <>
                <Title>{page.title}</Title>
                <div className="flex flex-col gap-5">
                    {page.blocks.map((block, i) => <Block key={i} block={block} bigSize="min(72px, 18cqw)" />)}
                </div>
                <ItemList items={page.items} />
                <Speech page={page} char={char} />
            </>;
    }
}
