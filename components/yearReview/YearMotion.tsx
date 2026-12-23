/**
 * 报告里只管入场的小动画：滚动的大数字、一天一盏的灯、信封。样式都在 yearPhoto.css 的「入场动画」一段。
 * 规矩见 docs/year-review.md「入场动画」：静止的样子就是最后的样子，减弱动态和存图时去掉动画即可。
 */
import React from 'react';

/** 每高一位晚多少秒出来 */
const PLACE_DELAY = .2;
/** 三位以上才滚，小数字直接显示 */
const ROLL_FROM = 3;
const digitsOf = (text: string) => text.replace(/\D/g, '').length;

/** 数字滚到最高位露出来要几秒；要趴在数字上的小人等到这时候再来 */
export function rollDelay(text: string | null | undefined): number {
    const digits = digitsOf(text ?? '');
    return digits < ROLL_FROM ? 0 : digits * PLACE_DELAY + .3;
}

/** 大数字从个位开始往上滚，十位、百位一位接一位地加入，最后高位先停、个位最后停。 */
export function RollingNumber({ text }: { text: string }) {
    const digits = digitsOf(text);
    if (digits < ROLL_FROM) return <>{text}</>;
    let place = digits;
    return <span role="img" aria-label={text} className="whitespace-nowrap">{Array.from(text).map((char, i) => {
        const digit = /\d/.test(char);
        if (digit) place--;
        // 逗号跟着它左边那一位一起出来
        const start = place * PLACE_DELAY;
        if (!digit) return <span key={i} aria-hidden="true" className="yr-settled" style={{ animationDuration: `${start}s` }}>{char}</span>;
        const end = digits * PLACE_DELAY + 1.1 - place * .08;
        const steps = 10 + (digits - 1 - place) * 4;
        const strip = Array.from({ length: steps + 1 }, (_, k) => (Number(char) + 100 - steps + k) % 10).join('\n');
        return <span key={i} aria-hidden="true" className="yr-digit">
            <span className="yr-settled" style={{ animationDuration: `${end}s` }}>{char}</span>
            <span className="yr-roll" data-html2canvas-ignore="true" data-strip={strip} style={{ '--start': `${start}s`, '--roll': `${end - start}s`, '--steps': steps } as React.CSSProperties} />
        </span>;
    })}</span>;
}

/** 一年的灯，一行一个月。lights 每天一位：0 没说过话，1 到 3 越大越亮。 */
export function YearLights({ year, lights }: { year: number; lights: string }) {
    let day = 0;
    const months = Array.from({ length: 12 }, (_, month) => Array.from({ length: new Date(year, month + 1, 0).getDate() }, () => ({ at: day, level: Number(lights[day++]) || 0 })));
    const lit = Array.from(lights).filter(level => level !== '0').length;
    return <svg viewBox="0 0 342 204" width="100%" className="block" role="img" aria-label={`一年 ${lights.length} 天，亮着 ${lit} 天`}>
        {months.map((days, month) => <g key={month}>
            <text x="27" y={17.5 + month * 15.6} textAnchor="end" fontSize="9" fill="#aebbd8">{month + 1} 月</text>
            {days.map(({ at, level }, i) => {
                const x = 39 + i * 9.7, y = 14.4 + month * 15.6;
                return level
                    ? <g key={i} className="yr-lamp" style={{ animationDelay: `${(.3 + at * .009).toFixed(2)}s` }}>
                        <circle cx={x} cy={y} r={3.9 + level * .9} fill="#ffd76a" opacity={.1 + level * .07} />
                        <circle cx={x} cy={y} r={2.1 + level * .35} fill={['#e8c274', '#ffdc85', '#fff0b8'][level - 1]} />
                    </g>
                    : <circle key={i} cx={x} cy={y} r="1.5" fill="#566791" />;
            })}
        </g>)}
    </svg>;
}

/** 一步步来的：先翻开封口，信纸从里面升起来。 */
export function Envelope({ opening, onOpen }: { opening: boolean; onOpen: () => void }) {
    return <button type="button" aria-label="拆开信" onClick={onOpen} className={`yr-envelope block w-full ${opening ? 'yr-opening' : ''}`}>
        <svg viewBox="0 0 342 214" width="100%" className="block overflow-visible" aria-hidden="true">
            <rect x="1" y="1" width="340" height="212" rx="18" fill="#e9d0c9" />
            <path className="yr-flap-back" d="M8 4L171 -104L334 4Z" fill="#dcbcb6" strokeLinejoin="round" stroke="#dcbcb6" strokeWidth="8" />
            <g className="yr-paper">
                <rect x="22" y="16" width="298" height="180" rx="10" fill="#fffefa" />
                <path d="M46 48H170M46 74H296M46 100H278M46 126H288" stroke="#e3dcd4" strokeWidth="5" strokeLinecap="round" />
            </g>
            <path d="M1 20L158 128Q171 137 184 128L341 20V195Q341 213 323 213H19Q1 213 1 195Z" fill="#f7e7e2" />
            <path d="M6 208L136 112M336 208L206 112" stroke="#e6cfc8" strokeWidth="2" strokeLinecap="round" />
            <path className="yr-flap" d="M19 1H323Q338 1 336 12L184 126Q171 136 158 126L6 12Q4 1 19 1Z" fill="#efd8d1" stroke="#dfc1ba" strokeWidth="1.5" />
            <g className="yr-seal">
                <circle cx="171" cy="122" r="23" fill="#a65f63" />
                <circle cx="171" cy="122" r="17.5" fill="none" stroke="#c4868a" strokeWidth="1.6" />
                <path d="M171 133C160 125 158 119 161 115.500C164 112.500 169 113.500 171 118C173 113.500 178 112.500 181 115.500C184 119 182 125 171 133Z" fill="#f7e2dc" />
            </g>
        </svg>
    </button>;
}
