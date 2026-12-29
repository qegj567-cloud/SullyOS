/**
 * StyledIcon — 手绘风格 SVG 图标系统
 *
 * 用精致的 SVG 小插画替代 Twemoji，提供更统一、更有设计感的视觉体验。
 * 每个图标都是手工设计的极简矢量图，带有柔和的渐变和圆润的线条。
 */

import React from 'react';

interface IconProps {
    size?: number;
    className?: string;
    style?: React.CSSProperties;
}

// ── 通用容器 ──────────────────────────────────────────
const Wrap: React.FC<IconProps & { children: React.ReactNode; viewBox?: string }> = ({ size = 24, className = '', style, children, viewBox = '0 0 24 24' }) => (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox={viewBox}
        className={`inline-block ${className}`} style={{ verticalAlign: 'middle', ...style }} fill="none">
        {children}
    </svg>
);

// ── 情绪/事件图标 ──────────────────────────────────────

/** 愤怒 - 红色闪电裂痕 */
export const IconFight: React.FC<IconProps> = (p) => (
    <Wrap {...p}>
        <path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z" fill="url(#gFight)" stroke="#dc2626" strokeWidth="1.2" strokeLinejoin="round"/>
        <defs><linearGradient id="gFight" x1="7" y1="2" x2="15" y2="22"><stop stopColor="#fca5a5"/><stop offset="1" stopColor="#dc2626"/></linearGradient></defs>
    </Wrap>
);

/** 派对 - 彩色星爆 */
export const IconParty: React.FC<IconProps> = (p) => (
    <Wrap {...p}>
        <circle cx="12" cy="12" r="6" fill="url(#gParty)" opacity="0.3"/>
        <path d="M12 2l1.5 4.5L18 5l-2.5 4L20 12l-4.5 1.5L17 18l-4-2.5L12 20l-1-4.5L7 18l2.5-4.5L5 12l4.5-1L7 6l4.5 2.5z" fill="url(#gParty2)" stroke="#f59e0b" strokeWidth="0.6"/>
        <defs>
            <radialGradient id="gParty"><stop stopColor="#fde68a"/><stop offset="1" stopColor="#f59e0b" stopOpacity="0"/></radialGradient>
            <linearGradient id="gParty2" x1="5" y1="2" x2="20" y2="20"><stop stopColor="#fb923c"/><stop offset="0.5" stopColor="#f59e0b"/><stop offset="1" stopColor="#a855f7"/></linearGradient>
        </defs>
    </Wrap>
);

/** 浪漫 - 柔和心形 */
export const IconRomance: React.FC<IconProps> = (p) => (
    <Wrap {...p}>
        <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
            fill="url(#gRomance)" stroke="#ec4899" strokeWidth="0.8"/>
        <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
            fill="white" opacity="0.3" style={{ clipPath: 'inset(0 0 60% 0)' }}/>
        <defs><linearGradient id="gRomance" x1="2" y1="3" x2="22" y2="21"><stop stopColor="#fda4af"/><stop offset="1" stopColor="#e11d48"/></linearGradient></defs>
    </Wrap>
);

/** 闲话 - 气泡 */
export const IconGossip: React.FC<IconProps> = (p) => (
    <Wrap {...p}>
        <path d="M20 12c0 4.418-3.582 7-8 7a9.863 9.863 0 01-3.2-.533L4 20l1.338-3.346C4.485 15.26 4 13.698 4 12c0-4.418 3.582-8 8-8s8 3.582 8 8z"
            fill="url(#gGossip)" stroke="#8b5cf6" strokeWidth="1"/>
        <circle cx="9" cy="12" r="1" fill="#8b5cf6"/>
        <circle cx="12" cy="12" r="1" fill="#8b5cf6"/>
        <circle cx="15" cy="12" r="1" fill="#8b5cf6"/>
        <defs><linearGradient id="gGossip" x1="4" y1="4" x2="20" y2="20"><stop stopColor="#ede9fe"/><stop offset="1" stopColor="#c4b5fd"/></linearGradient></defs>
    </Wrap>
);

/** 竞争 - 交叉剑 */
export const IconRivalry: React.FC<IconProps> = (p) => (
    <Wrap {...p}>
        <path d="M6 18L16 4" stroke="url(#gRiv1)" strokeWidth="2" strokeLinecap="round"/>
        <path d="M18 18L8 4" stroke="url(#gRiv2)" strokeWidth="2" strokeLinecap="round"/>
        <circle cx="6" cy="18" r="1.5" fill="#94a3b8"/>
        <circle cx="18" cy="18" r="1.5" fill="#94a3b8"/>
        <path d="M14.5 4L16 2.5 17.5 4" stroke="#cbd5e1" strokeWidth="1" fill="none"/>
        <path d="M6.5 4L8 2.5 9.5 4" stroke="#cbd5e1" strokeWidth="1" fill="none"/>
        <defs>
            <linearGradient id="gRiv1" x1="6" y1="18" x2="16" y2="4"><stop stopColor="#64748b"/><stop offset="1" stopColor="#e2e8f0"/></linearGradient>
            <linearGradient id="gRiv2" x1="18" y1="18" x2="8" y2="4"><stop stopColor="#64748b"/><stop offset="1" stopColor="#e2e8f0"/></linearGradient>
        </defs>
    </Wrap>
);

/** 结盟 - 握手 */
export const IconAlliance: React.FC<IconProps> = (p) => (
    <Wrap {...p}>
        <path d="M2 11l4-4 3 1 3-3 3 3 3-1 4 4" stroke="url(#gAll)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
        <path d="M7 14l2.5 2.5L12 14l2.5 2.5L17 14" stroke="#22d3ee" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
        <circle cx="12" cy="19" r="1.5" fill="#22d3ee" opacity="0.5"/>
        <defs><linearGradient id="gAll" x1="2" y1="7" x2="22" y2="15"><stop stopColor="#67e8f9"/><stop offset="1" stopColor="#06b6d4"/></linearGradient></defs>
    </Wrap>
);

/** 火焰 - 仇恨 */
export const IconFlame: React.FC<IconProps> = (p) => (
    <Wrap {...p}>
        <path d="M12 22c-4 0-7-3.134-7-7 0-2.5 1.5-4.5 3-6.5C9.5 6.5 10 4 12 2c1 2 2 3.5 3 5.5 1.5 2 3 4 3 6.5 0 3.866-3 7-6 7z"
            fill="url(#gFlame)"/>
        <path d="M12 22c-2 0-3.5-1.567-3.5-3.5S10 15 12 13c2 2 3.5 3 3.5 5.5S14 22 12 22z"
            fill="url(#gFlame2)"/>
        <defs>
            <linearGradient id="gFlame" x1="12" y1="2" x2="12" y2="22"><stop stopColor="#fbbf24"/><stop offset="0.5" stopColor="#f97316"/><stop offset="1" stopColor="#dc2626"/></linearGradient>
            <linearGradient id="gFlame2" x1="12" y1="13" x2="12" y2="22"><stop stopColor="#fde68a"/><stop offset="1" stopColor="#fbbf24"/></linearGradient>
        </defs>
    </Wrap>
);

/** 心动 - 暗恋 */
export const IconCrush: React.FC<IconProps> = (p) => (
    <Wrap {...p}>
        <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
            fill="url(#gCrush)" opacity="0.6"/>
        <path d="M8 9l2 2 4-4" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" opacity="0.7"/>
        <defs><linearGradient id="gCrush" x1="2" y1="3" x2="22" y2="21"><stop stopColor="#f9a8d4"/><stop offset="1" stopColor="#ec4899"/></linearGradient></defs>
    </Wrap>
);

// ── 天气图标 ──────────────────────────────────────

/** 雨滴 */
export const IconRaindrop: React.FC<IconProps> = (p) => (
    <Wrap {...p}>
        <path d="M12 2C12 2 5 10 5 14a7 7 0 0014 0c0-4-7-12-7-12z" fill="url(#gRain)" stroke="#60a5fa" strokeWidth="0.5"/>
        <path d="M9 14c0 1.5 1.3 3 3 3" stroke="white" strokeWidth="0.8" strokeLinecap="round" opacity="0.5"/>
        <defs><linearGradient id="gRain" x1="12" y1="2" x2="12" y2="22"><stop stopColor="#bfdbfe"/><stop offset="1" stopColor="#3b82f6"/></linearGradient></defs>
    </Wrap>
);

/** 雪花 */
export const IconSnowflake: React.FC<IconProps> = (p) => (
    <Wrap {...p}>
        <path d="M12 2v20M2 12h20M4.93 4.93l14.14 14.14M19.07 4.93L4.93 19.07" stroke="url(#gSnow)" strokeWidth="1.2" strokeLinecap="round"/>
        <circle cx="12" cy="12" r="2" fill="#e0f2fe"/>
        <circle cx="12" cy="4" r="1" fill="#bae6fd"/><circle cx="12" cy="20" r="1" fill="#bae6fd"/>
        <circle cx="4" cy="12" r="1" fill="#bae6fd"/><circle cx="20" cy="12" r="1" fill="#bae6fd"/>
        <defs><linearGradient id="gSnow" x1="2" y1="2" x2="22" y2="22"><stop stopColor="#e0f2fe"/><stop offset="1" stopColor="#7dd3fc"/></linearGradient></defs>
    </Wrap>
);

/** 闪电 */
export const IconLightning: React.FC<IconProps> = (p) => (
    <Wrap {...p}>
        <path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z" fill="url(#gLtn)" stroke="#fbbf24" strokeWidth="0.8" strokeLinejoin="round"/>
        <defs><linearGradient id="gLtn" x1="7" y1="2" x2="15" y2="22"><stop stopColor="#fef3c7"/><stop offset="1" stopColor="#f59e0b"/></linearGradient></defs>
    </Wrap>
);

/** 爆炸 */
export const IconExplosion: React.FC<IconProps> = (p) => (
    <Wrap {...p}>
        <path d="M12 2l2 5 5-2-3 4 5 3-5 1 2 5-4-3-2 5-2-5-4 3 2-5-5-1 5-3-3-4 5 2z" fill="url(#gExp)" stroke="#f97316" strokeWidth="0.6"/>
        <circle cx="12" cy="12" r="3" fill="#fef3c7"/>
        <defs><linearGradient id="gExp" x1="2" y1="2" x2="22" y2="22"><stop stopColor="#fde68a"/><stop offset="0.5" stopColor="#fb923c"/><stop offset="1" stopColor="#ef4444"/></linearGradient></defs>
    </Wrap>
);

// ── 用于替代 NPC 头像 emoji 的彩色首字母头像 ──────────

/**
 * NPCAvatar — 彩色首字母头像
 * 根据名字生成固定的渐变背景色 + 首字母，比 emoji 更精致
 */
export const NPCAvatar: React.FC<{
    name: string;
    size?: number;
    /** 圆角由调用方按尺寸给 */
    className?: string;
    style?: React.CSSProperties;
}> = ({ name, size = 24, className = '', style }) => {
    // 根据名字生成稳定的 hue
    let hash = 0;
    for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
    const hue = Math.abs(hash) % 360;

    const initial = name.charAt(0).toUpperCase();
    const bgFrom = `hsl(${hue}, 70%, 55%)`;
    const bgTo = `hsl(${(hue + 30) % 360}, 60%, 40%)`;

    return (
        <div
            className={`inline-flex items-center justify-center font-bold select-none ${className}`}
            style={{
                width: size,
                height: size,
                fontSize: size * 0.45,
                background: `linear-gradient(135deg, ${bgFrom}, ${bgTo})`,
                color: 'white',
                textShadow: '0 1px 2px rgba(0,0,0,0.3)',
                verticalAlign: 'middle',
                flexShrink: 0,
                ...style,
            }}
        >
            {initial}
        </div>
    );
};
