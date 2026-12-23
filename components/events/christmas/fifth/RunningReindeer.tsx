import React from 'react';
import './reindeer.css';

type Props = { onClick?: () => void; done?: boolean; failed?: boolean; interrupted?: boolean };

// The legs turn at the shoulders and hips. Keep the far pair behind the body.
function Legs({ far = false }: { far?: boolean }) {
    return <g fill={far ? '#ab5a37' : '#df8c48'} className={far ? 'f5r-far' : undefined}>
        <g className="f5r-hind">
            <path d="M30 29H37L35 34L32 36L33 39H29L28 35Z"/>
            <path d="M29 38H33Q37 42 31 41Q28 41 29 38" fill="#704037"/>
        </g>
        <g className="f5r-fore">
            <path d="M44 29H50L48 34L50 38L46 39L43 34Z"/>
            <path d="M46 38L50 37Q55 40 49 41Q46 42 46 38" fill="#704037"/>
        </g>
    </g>;
}

function Runner() {
    return <svg className="f5r-art" viewBox="0 0 80 44" aria-hidden="true">
        <g fill="#81aa99">
            <path d="M11 10Q12 14 15 15Q12 15 11 19Q10 15 7 15Q10 14 11 10"/>
            <circle cx="19" cy="8" r="1.4"/><circle cx="75" cy="26" r="1.3"/>
        </g>
        <path fill="#efae34" d="M69 3Q70 8 74 8Q70 9 69 13Q68 9 64 8Q68 8 69 3"/>
        <ellipse className="f5r-shadow" cx="40" cy="41" rx="16" ry="1.8" fill="#edd4aa"/>
        <g className="f5r-powder" fill="#c2d8cc">
            <circle cx="22" cy="38" r="2"/><circle cx="14" cy="35" r="1.4"/><circle cx="19" cy="31" r="1"/>
        </g>
        <g className="f5r-leap">
            <Legs far/>
            <path className="f5r-tail" fill="#e18b43" d="M31 28Q20 31 22 21Q29 20 31 28"/>
            <path fill="#df8c48" d="M27 28C28 20 38 22 43 22Q47 22 49 16L55 21C53 31 49 36 39 36Q25 37 27 28"/>
            <path fill="#ffe4b9" d="M31 31C41 34 48 30 51 26Q50 36 39 36Q34 36 31 31"/>
            <Legs/>
            <g fill="#ffe8bf">
                <circle cx="32" cy="27" r="1.6"/><circle cx="37" cy="29" r="1.3"/><circle cx="40" cy="26" r="1.3"/>
            </g>
            <g className="f5r-head">
                <path d="M50 15Q44 13 45 6M45 11L41 8M57 13Q60 10 57 5M59 9L62 7"
                    fill="none" stroke="#884834" strokeWidth="2.8" strokeLinecap="round"/>
                <path d="M51 13Q40 8 39 13Q39 20 48 19C47 27 61 29 65 22C69 14 59 8 51 13" fill="#e99b50"/>
                <path d="M47 16Q42 12 42 15Q42 18 47 16" fill="#f5c595"/>
                <ellipse cx="62" cy="22" rx="6.4" ry="4.3" fill="#ffebc6"/>
                <circle cx="56" cy="17.8" r="2" fill="#5c3231"/>
                <circle cx="56.6" cy="17.1" r=".65" fill="#fff8ec"/>
                <ellipse cx="52.5" cy="21" rx="2.7" ry="1.6" fill="#f37659"/>
                <circle cx="66" cy="19" r="3.5" fill="#dd3846"/>
                <circle cx="67" cy="17.9" r="1" fill="#ffd3ba"/>
            </g>
            <g className="f5r-scarf">
                <path fill="#cb3745" d="M47 21C35 21 32 14 21 17L18 22C30 18 36 26 47 25Z"/>
                <path fill="#ffda93" d="M24 16.4L22 21L25 20.8L27 16.3Z"/>
            </g>
            <path d="M46 21Q48 25 53 26" stroke="#ee4756" strokeWidth="5.4" strokeLinecap="round" fill="none"/>
            <circle cx="48" cy="27" r="2.6" fill="#ffd361"/>
        </g>
    </svg>;
}

export function RunningReindeer({ onClick, done, failed, interrupted }: Props) {
    const state = failed ? 'failed' : interrupted ? 'interrupted' : done ? 'done' : 'loading';
    const label = failed ? '特别时光 · 生成失败' : interrupted ? '特别时光已暂停' : done ? '可以返回特别时光了' : '特别时光加载中……';
    const content = <>
        <Runner/>
        <span>{label}</span>
        {onClick && <svg className="f5r-arrow" viewBox="0 0 18 18" aria-hidden="true">
            <circle cx="9" cy="9" r="9" fill="currentColor"/>
            <path d="m7.5 5.5 3.5 3.5-3.5 3.5" fill="none" stroke="#fffbea" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>}
    </>;
    return onClick
        ? <button className="f5-reindeer" data-state={state} type="button" onClick={onClick} aria-label={label+'，返回特别时光'} aria-live="polite">{content}</button>
        : <div className="f5-reindeer" data-state={state} role="status">{content}</div>;
}
