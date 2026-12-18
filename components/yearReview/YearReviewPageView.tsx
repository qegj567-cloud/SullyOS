/**
 * 年度报告的一页。文字全部来自 utils/yearReview/copy.ts 的 YearReviewPageText，这里只管排版；
 * 条形和柱状图的长短取自数字快照。版式照 docs/year-review.md 对应的样稿。
 * 这一块会被 html2canvas 截成图，所以样式里不用渐变背景、遮罩和 backdrop-filter。
 */
import React from 'react';
import { hourText, type YearReviewBlock, type YearReviewPageText } from '../../utils/yearReview/copy';
import type { YearReviewNumbers } from '../../utils/yearReview/numbers';
import { photoMembers, type YearPhoto } from '../../utils/yearReview/photo';
import YearPhotoScene from './YearPhotoScene';
import YearReviewAvatar from './YearReviewAvatar';

export interface YearReviewCharInfo { name: string; avatar?: string }

const CARD = 'rounded-3xl border border-slate-200 bg-[#fffefe] shadow-[0_8px_24px_rgba(15,23,42,0.05)]';
const EYEBROW = 'text-xs font-semibold tracking-[0.3em] text-[#66735a]';
const BAR_COLORS = ['#66735a', '#8f9c7d', '#b4bea6'];
/** 「见了 22 面」→ 前缀、数字、后缀；没有数字时不匹配 */
const NUMBER_PARTS = /^(\D*?)(\d[\d,]*)\s*(.*)$/;

const Title: React.FC<{ children: React.ReactNode; size?: number }> = ({ children, size = 20 }) => (
    <h2 className="m-0 font-medium leading-[1.6] text-slate-700" style={{ fontSize: size }}>{children}</h2>
);

/** 大字：带数字的拆成「小字 + 大号数字 + 小字」，没有数字的按普通大字。 */
function Big({ text, size }: { text: string; size: string }) {
    const parts = text.match(NUMBER_PARTS);
    if (!parts) return <p className="m-0 break-words text-2xl font-semibold leading-snug text-slate-800">{text}</p>;
    return <p className="m-0 flex flex-wrap items-baseline gap-x-2 text-slate-700">
        {parts[1].trim() && <span className="text-base font-medium">{parts[1].trim()}</span>}
        <span className="font-semibold leading-[1.05] tracking-[-0.02em] text-slate-800 tabular-nums" style={{ fontSize: size }}>{parts[2]}</span>
        {parts[3] && <span className="text-lg font-medium">{parts[3]}</span>}
    </p>;
}

const RankPill: React.FC<{ text: string }> = ({ text }) => (
    <span className="self-start rounded-full bg-[#eef1ea] px-3 py-1.5 text-[13px] font-bold leading-snug text-[#4d5744]">{text}</span>
);

/** 一段的通用排法：有引子的放浅色块里；只有说明和排名句的也放浅色块；其余是大字、说明、排名胶囊。 */
function Block({ block, bigSize = 'min(80px, 20cqw)', plainBig }: { block: YearReviewBlock; bigSize?: string; plainBig?: boolean }) {
    if (block.lead || (!block.big && block.rank && block.lines.length)) {
        return <div className="flex flex-col gap-1.5 rounded-[20px] bg-[#eef1ea] px-[18px] py-4">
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
                    <div className="h-1.5 rounded-full" style={{ width: `${Math.max(2, Math.min(100, widths[i] ?? 0))}%`, background: BAR_COLORS[i] ?? BAR_COLORS[2] }} />
                </div>
            </li>)}
        </ol>
    </div>;
}

function HourChart({ distribution, peak }: { distribution: number[]; peak: number }) {
    const max = Math.max(...distribution, 1);
    return <div role="img" aria-label={`一天 24 小时里你发言的分布，${hourText(peak)}最多`} className="flex flex-col gap-1.5">
        <div className="flex h-[72px] items-end gap-[3px]">
            {distribution.map((value, hour) => <div key={hour} className="flex-1 rounded-t-[3px]"
                style={{ height: Math.max(2, (value / max) * 72), background: hour === peak ? '#66735a' : '#c3ccb6' }} />)}
        </div>
        <div aria-hidden="true" className="flex justify-between text-[11px] text-slate-500"><span>0 点</span><span>6 点</span><span>12 点</span><span>18 点</span><span>23 点</span></div>
    </div>;
}

export default function YearReviewPageView({ page, numbers, char, topCharAvatar, photo = {} }: {
    photo?: YearPhoto;
    page: YearReviewPageText;
    numbers: YearReviewNumbers;
    /** 点评角色；不点评时为 null */
    char: YearReviewCharInfo | null;
    /** 「陪你最久的」第一名的头像 */
    topCharAvatar?: string;
}) {
    const scene = photoMembers(photo).length ? <YearPhotoScene photo={photo} /> : null;
    const [first, ...rest] = page.blocks;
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

        case 'hours':
            return <>
                <div className="flex flex-col gap-1">
                    <Title>{page.title}</Title>
                    {first && <Block block={first} plainBig bigSize="min(64px, 15cqw)" />}
                </div>
                {numbers.hours.peakHour !== null && <HourChart distribution={numbers.hours.distribution} peak={numbers.hours.peakHour} />}
                <ItemList items={page.items} />
                <Speech page={page} char={char} />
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
                        {page.items.map(item => <li key={item.label + item.value} className="flex gap-3">
                            <span className="w-11 shrink-0 pt-0.5 text-[13px] font-bold text-[#66735a]">{item.label}</span>
                            <span className="min-w-0 break-words text-[15px] leading-[1.65] text-slate-700">{item.value}</span>
                        </li>)}
                    </ol>
                </div>}
            </>;

        case 'keywords':
            return <>
                <div className="flex items-center gap-2.5">
                    {char && <YearReviewAvatar name={char.name} avatar={char.avatar} size={36} />}
                    <Title size={18}>{page.title}</Title>
                </div>
                <div className="flex flex-col gap-[22px]">
                    {page.items.map((item, i) => <div key={item.label} className="flex flex-col gap-1">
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
            const letter = page.speech[0];
            return <>
                <Title>{page.title}</Title>
                {letter && <div className={`flex flex-col gap-4 rounded-[28px] px-[22px] py-6 ${CARD}`}>
                    {letter.text.split(/\n+/).map((paragraph, i) => <p key={i} className="m-0 break-words text-base leading-[1.9] text-slate-700">{paragraph}</p>)}
                    <div className="mt-1 flex items-center justify-end gap-2.5">
                        <span className="min-w-0 truncate text-[15px] font-bold text-slate-800">{letter.speaker}</span>
                        <YearReviewAvatar name={letter.speaker} avatar={char?.avatar} size={36} />
                    </div>
                </div>}
            </>;
        }

        case 'summary': {
            const titleBlock = rest.find(b => b.lead);
            const rankBlock = rest.find(b => b.rank);
            const keywordBlock = rest.find(b => !b.lead && !b.rank && b.lines.length);
            const quote = page.speech[0];
            return <div className="flex flex-col gap-[18px] rounded-[28px] border border-slate-200 bg-[#fffefe] px-[22px] py-6 shadow-[0_12px_32px_rgba(15,23,42,0.08)]">
                <div className="flex items-end justify-between gap-3">
                    <div className="flex shrink-0 flex-col gap-0.5">
                        <span className={EYEBROW}>{page.title}</span>
                        <span className="text-[56px] font-semibold leading-none tracking-[-0.02em] text-slate-800">{first?.big}</span>
                    </div>
                    <span className="min-w-0 truncate pb-1.5 text-[13px] text-slate-600">{first?.lines[0]}</span>
                </div>
                {scene}
                {titleBlock && <div className="flex flex-col gap-1 rounded-[18px] bg-[#eef1ea] px-4 py-3.5">
                    <span className="text-xs text-slate-600">{titleBlock.lead}</span>
                    <span className="break-words text-2xl font-bold text-[#4d5744]">{titleBlock.big}</span>
                </div>}
                {page.items.length > 0 && <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-3.5">
                    {page.items.map(item => {
                        const parts = item.value.match(NUMBER_PARTS);
                        // 数字在上、标签在下；源码里 dt 在前，保持读屏顺序
                        return <div key={item.label} className="flex min-w-0 flex-col-reverse">
                            <dt className="truncate text-xs text-slate-500">{item.label}</dt>
                            <dd className="m-0 text-[28px] font-semibold text-slate-800 tabular-nums">
                                {parts ? <>{parts[2]} <span className="text-sm font-medium text-slate-600">{parts[3]}</span></> : item.value}
                            </dd>
                        </div>;
                    })}
                </dl>}
                {keywordBlock && <ul aria-label="年度关键词" className="m-0 flex list-none flex-wrap gap-2 p-0">
                    {keywordBlock.lines[0].split(' · ').map(word => <li key={word} className="rounded-full border border-slate-300 px-3.5 py-1.5 text-sm font-bold text-slate-700">{word}</li>)}
                </ul>}
                {quote && <p className="m-0 border-t border-slate-100 pt-4 text-[15px] leading-[1.8] text-slate-700">
                    「{quote.text}」<span className="mt-1 block text-right text-[13px] text-slate-600">{quote.speaker}</span>
                </p>}
                {rankBlock && <span className="text-center text-[11px] text-slate-500">{rankBlock.rank}</span>}
            </div>;
        }

        default:
            // total、meet：标题、各段、点评
            return <>
                <Title>{page.title}</Title>
                <div className="flex flex-col gap-5">
                    {page.blocks.map((block, i) => <Block key={i} block={block} bigSize={page.id === 'meet' ? 'min(72px, 18cqw)' : undefined} />)}
                </div>
                <ItemList items={page.items} />
                <Speech page={page} char={char} />
            </>;
    }
}
