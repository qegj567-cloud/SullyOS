/** 成就奖章：花边圆章加两条缎带，章面是类别图标和够着的档位，颜色跟着等级走。 */
import React from 'react';
import { Brain, CalendarCheck, ChatCircleDots, HandWaving, Notebook, PenNib, Phone, UsersThree, type Icon } from '@phosphor-icons/react';
import { YEAR_REVIEW_ACHIEVEMENT_LEVELS, type YearReviewAchievement, type YearReviewAchievementKey } from '../../utils/yearReview/achievements';

const ICONS: Record<YearReviewAchievementKey, Icon> = {
    messages: ChatCircleDots, chars: PenNib, chatDays: CalendarCheck, memories: Brain, date: HandWaving, calls: Phone, group: UsersThree, diaries: Notebook,
};
/** 1 到 5 级：铜、银、金、冰蓝、紫 */
const METALS = [
    { rim: '#c8987a', face: '#f6e6da', ink: '#7a4e34', ribbon: '#b07c5d' },
    { rim: '#a3afc1', face: '#f1f4f8', ink: '#48566c', ribbon: '#8492a8' },
    { rim: '#dcae4c', face: '#fdf1cd', ink: '#75520f', ribbon: '#c3922f' },
    { rim: '#6aa3c9', face: '#e0f0f9', ink: '#24536f', ribbon: '#4c86ad' },
    { rim: '#8479c4', face: '#ebe6fb', ink: '#44398a', ribbon: '#665aab' },
];
const RIM = `M${Array.from({ length: 168 }, (_, i) => {
    const turn = i / 168 * Math.PI * 2, r = 40 + 2.4 * Math.cos(turn * 14);
    return `${(50 + r * Math.sin(turn)).toFixed(1)} ${(46 - r * Math.cos(turn)).toFixed(1)}`;
}).join('L')}Z`;

function Disc({ metal }: { metal: typeof METALS[number] }) {
    return <>
        <path d="M32 72L22 106L35 100L43 109L50 80Z" fill={metal.ribbon} />
        <path d="M68 72L78 106L65 100L57 109L50 80Z" fill={metal.ribbon} />
        <path d={RIM} fill={metal.rim} />
        <circle cx="50" cy="46" r="33" fill={metal.face} />
        <circle cx="50" cy="46" r="29.5" fill="none" stroke={metal.rim} strokeWidth="1.2" strokeDasharray="1 4.15" strokeLinecap="round" />
    </>;
}

const tierText = (n: number) => (n >= 10000 ? `${n / 10000}万` : String(n));

export default function YearMedal({ achievement: { key, tier, level }, width = 84 }: { achievement: YearReviewAchievement; width?: number }) {
    const metal = METALS[level - 1] ?? METALS[0];
    const Glyph = ICONS[key];
    return <div className="relative" style={{ width, height: width * 1.1 }}>
        {/* 定位放在外层 div 上，理由见 YearSnowBackdrop */}
        <div aria-hidden="true" className="absolute inset-0">
            <svg viewBox="0 0 100 110" width={width} height={width * 1.1}><Disc metal={metal} /></svg>
        </div>
        <div className="absolute inset-x-0 top-0 flex flex-col items-center justify-center" style={{ color: metal.ink, height: width * .92 }}>
            <Glyph aria-hidden="true" size={width * .23} weight="fill" />
            <span className="font-bold leading-[1.2] tabular-nums" style={{ fontSize: width * .2 }}>{tierText(tier)}</span>
        </div>
    </div>;
}

/** 海报上的那一枚，连字一起画在 SVG 里，按 100 × 110 画 */
export function PosterMedal({ achievement: { key, tier, level } }: { achievement: YearReviewAchievement }) {
    const metal = METALS[level - 1] ?? METALS[0];
    const Glyph = ICONS[key];
    return <>
        <Disc metal={metal} />
        <Glyph x={38.5} y={22} size={23} weight="fill" color={metal.ink} />
        <text x="50" y="64" fontSize="20" fontWeight="700" fill={metal.ink}>{tierText(tier)}</text>
    </>;
}

/** 五颗点，亮到第几颗就是第几级 */
export const LevelDots: React.FC<{ level: number }> = ({ level }) => (
    <span aria-hidden="true" className="flex gap-[3px]">
        {Array.from({ length: YEAR_REVIEW_ACHIEVEMENT_LEVELS }, (_, i) => <span key={i} className="h-[5px] w-[5px] rounded-full" style={{ background: i < level ? METALS[level - 1]?.ribbon : '#ffffffb8' }} />)}
    </span>
);
