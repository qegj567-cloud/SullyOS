import React from 'react';
import { ArrowsClockwise } from '@phosphor-icons/react';
import { YEAR_REVIEW_ACHIEVEMENTS, type YearReviewAchievement } from '../../utils/yearReview/achievements';
import type { YearReviewPageText } from '../../utils/yearReview/copy';
import type { YearPhoto } from '../../utils/yearReview/photo';
import { PosterMedal } from './YearMedal';
import YearPhotoScene from './YearPhotoScene';
import { PaperPlane } from './YearSnowBackdrop';

const ink = '#25483f';
const moss = '#547367';
const gold = '#ab7746';
const cream = '#fffaf0';
const serif = 'Georgia, "Times New Roman", serif';
const chars = (s: string) => Array.from(s);
const shorten = (s: string, limit: number) => chars(s).length > limit ? chars(s).slice(0, limit - 1).join('') + '…' : s;

function SnowFir({ x, y, size }: { x: number; y: number; size: number }) {
    return <g transform={`translate(${x} ${y}) scale(${size})`}>
        <path d="M0 0V-28" stroke="#896849" strokeWidth="4" />
        <path d="M0-80L-16-50L-9-51L-22-30L-13-32L-28-8Q0 0 28-8L13-32L22-30L9-51L16-50Z" fill="#416a5b"/>
        <path d="M0-80L-16-50L-4-55L1-51L7-55L16-50ZM-9-51L-22-30L-7-36L1-31L13-36L22-30L12-46L14-38L1-39L-5-42Z" fill="#f6f6e9"/>
        <path d="M0-61L0-5L27-8L13-30L4-31Z" fill="#315649" opacity=".35"/>
    </g>;
}

function Landscape({ pair }: { pair: boolean }) {
    return <g>
        <path fill="#dae9e4" d="M0 0H360V230H0Z"/>
        <circle cx="291" cy="122" r="28" fill="#fff0c7"/>
        <path d="M0 134Q45 96 110 141T239 144T360 141V215H0Z" fill="#abc9bd"/>
        <path d="M0 153Q82 179 169 152T360 151V211H0Z" fill="#7fa695"/>
        <path d="M0 178Q60 151 145 183T360 170V225H0Z" fill="#f1f3e9"/>
        <path d="M269 181V157L290 139L310 157V181Z" fill="#b96d4c"/>
        <path d="M301 148V138H307V154M286 180V165H295V180" fill="#845540"/>
        <path d="M265 159L290 137L314 159" stroke={cream} strokeWidth="6" fill="none" strokeLinecap="round"/>
        <path d="M275 160h6v8h-6ZM299 160h6v8h-6Z" fill="#ffe4a7"/>
        <SnowFir x={71} y={189} size={.78}/><SnowFir x={35} y={196} size={1.18}/>
        <SnowFir x={333} y={198} size={1.04}/><SnowFir x={310} y={199} size={.55}/>
        <path d="M0 188Q69 218 191 187T360 197V233H0Z" fill="#e1ece4"/>
        <path d="M0 216Q76 182 173 206T360 199V237H0Z" fill={cream}/>
        {Array.from({length: 60}, (_,i) => <circle key={i} cx={(i*73+11)%360} cy={(i*i*7+i*15+9)%184} r={i%3*.46+.5} fill="#fffdf5" />)}
        {[[30,65],[86,105],[316,34],[332,94],[245,106],[65,32]].map(([x,y],i)=>
            <path key={i} transform={`translate(${x} ${y}) scale(${i%2 ? .7 : 1})`} d="M0-8L2-2L7 0L2 2L0 8L-2 2L-7 0L-2-2Z" fill="#fffdf2"/>)}
        {pair && <path d="M180 130C159 116 175 111 180 118C185 111 201 116 180 130Z" fill="#d8756e" stroke={cream} strokeWidth="1.5"/>}
    </g>;
}

export default function YearReviewPoster({ page, photo, badge, onSwapBadge }: {
    page: YearReviewPageText;
    photo: YearPhoto;
    /** 右上角挂的那枚徽章 */
    badge?: YearReviewAchievement;
    /** 给了才能点徽章换下一枚 */
    onSwapBadge?: () => void;
}) {
    const badgeName = badge && YEAR_REVIEW_ACHIEVEMENTS[badge.key].name;
    const [first, ...rest] = page.blocks;
    const title = rest.find(b => b.lead)?.big;
    const keywords = rest.find(b => !b.lead && !b.rank && b.lines.length)?.lines[0];
    const rank = rest.find(b => b.rank)?.rank;
    const quote = page.speech[0];
    const words = keywords?.split(' · ').map(s => shorten(s, 7)).join('   ·   ');
    const items = page.items;
    const hasPhoto = !!(photo.user || photo.char);
    const name = first?.lines[0] || '';
    const message = quote ? chars('「' + quote.text + '」') : [];
    const lines = message.length > 21
        ? [message.slice(0, Math.ceil(message.length / 2)).join(''), message.slice(Math.ceil(message.length / 2)).join('')]
        : [message.join('')];

    return <article className="yr-poster" aria-label="年度分享海报">
        <svg viewBox="0 0 360 540" width="1080" height="1620" xmlns="http://www.w3.org/2000/svg"
            style={{ display: 'block', width: '100%', height: '100%' }}
            fill={ink} textAnchor="middle" fontFamily="system-ui, sans-serif">
            <rect width="360" height="540" fill={cream}/>
            <Landscape pair={!!(photo.user && photo.char)} />
            <text x="180" y="26" fontSize="11" letterSpacing="3" fontWeight="600">糯米机 · 年度报告</text>
            <text x="180" y="79" fontFamily={serif} fontWeight="bold" fontStyle="italic" fontSize="65">{first?.big}</text>
            <text x="180" y="102" fontWeight="600" fontSize="14">{shorten(name, 21)}</text>
            {badge && badgeName && <g key={badge.key} className="yr-bead yr-badge">
                <g transform="translate(289 14) scale(.56)"><PosterMedal achievement={badge} /></g>
                {/* 名字长的往左让一点，不碰右边 */}
                <text x={Math.min(317, 350 - (badgeName.length + 3.4) * 4.75)} y="87" fontSize="9.5" fontWeight="600">{badgeName} 第 {badge.level} 级</text>
            </g>}
            {!hasPhoto && <g transform="translate(180 177)">
                <PaperPlane line="#78978c" fold="#c2d8cf" />
                <path d="M-93 28Q-56 21-67 9C-78-3-92 16-65 16Q-40 16-29 1" stroke="#66877b" fill="none" strokeWidth="1.4" strokeDasharray="3 4"/>
            </g>}
            <g transform={`translate(180 ${words ? 247 : 256})`}>
                <path d="M-82-4H-40M40-4H82" stroke="#d2b88c"/>
                <path d="M-87-8l3 4-3 4-3-4ZM87-8l3 4-3 4-3-4Z" fill={gold}/>
                <text fontSize="11" fontWeight="600" letterSpacing="2" fill={gold}>{title ? '年度称号' : '这一年'}</text>
                <text y="30" fontSize={title ? Math.min(24, 300 / Math.max(1, chars(title).length)) : 20} fontWeight="700">
                    {title || (items.length ? '我和糯米机的时光' : '故事才刚刚开始')}
                </text>
                {words && <text y="52" fontSize="12" fill={moss} xmlSpace="preserve">{words}</text>}
            </g>
            {items.length > 0 && <g transform={`translate(0 ${quote ? 0 : 26})`}>
                {items.length > 1 && <path d={items.length === 2 ? 'M180 350V391' : items.length === 3 ? 'M180 322V363' : 'M180 322V363M180 379V420'} stroke="#e2d9c6"/>}
                {items.map(({ label, value }, i) => {
                    const [count, unit] = value.split(' ');
                    const solo = i === items.length - 1 && items.length % 2 === 1;
                    const x = solo ? 180 : i%2 ? 259 : 101;
                    const y = (items.length > 2 ? 343 : 371) + Math.floor(i/2)*57;
                    return <g key={label} transform={`translate(${x} ${y})`}>
                        <text fontSize={Math.min(27, 210 / count.length)} fontWeight="bold" fontFamily={serif}>{count}
                            <tspan fontFamily="system-ui, sans-serif" fontSize="11" fontWeight="500"> {unit}</tspan>
                        </text>
                        <text y="19" fill={moss} fontSize="12">{label}</text>
                    </g>;
                })}
            </g>}
            {!items.length && !quote && <g transform="translate(180 380)">
                <path d="M-53-17L0-55L53-17V34H-53Z" fill="#c2d8c9"/>
                <rect x="-42" y="-39" width="84" height="63" rx="4" fill="#fffdf8" stroke="#d7c7a5"/>
                <path d="M-26-24H25M-26-14H13" stroke="#b6cabe" strokeWidth="2" strokeLinecap="round"/>
                <path d="M-53-17L0 10L53-17V34H-53Z" fill="#8aab99"/>
                <path d="M-53 34L-7 2Q0-2 7 2L53 34" fill="#a4c2b2"/>
                <path d="M0 14C-20 0-5-4 0 3C5-4 20 0 0 14Z" fill="#d8756e" stroke={cream}/>
                <text y="76" fill={moss} fontSize="13">留一封信，给明年的自己。</text>
            </g>}
            {quote && <g transform={`translate(180 ${lines.length > 1 ? 453 : 462})`}>
                {lines.map((line, i) => <text key={i} y={i*18} fontSize="13">{line}</text>)}
                <text y={lines.length*18+4} fontSize="11" fontWeight="600" fill={gold}>— {shorten(quote.speaker, 20)}</text>
            </g>}
            <path d="M25 504H335" stroke="#dfd5c0" strokeDasharray="3 4"/>
            <text x="25" y="526" textAnchor="start" fontFamily={serif} fontWeight="bold" fontStyle="italic" fontSize="15">SullyOS</text>
            <text x="335" y="525" textAnchor="end" fill={moss} fontSize="10">{rank || '年度记忆  ·  ' + first?.big}</text>
        </svg>
        {hasPhoto && <YearPhotoScene photo={photo} page="summary" poster />}
        {badge && onSwapBadge && <button type="button" onClick={onSwapBadge} aria-label={`换一枚徽章，现在是${badgeName}第 ${badge.level} 级`}
            className="absolute rounded-2xl active:bg-black/5" style={{ left: '78%', top: '1%', width: '21%', height: '16.5%' }}>
            <span className="absolute right-0 top-0 flex h-5 w-5 items-center justify-center rounded-full bg-white text-[#547367] shadow-sm"><ArrowsClockwise aria-hidden="true" size={12} weight="bold" /></span>
        </button>}
    </article>;
}
