import React from 'react';

/**
 * 清透柔光手账组件原语（零外部图片、零 Emoji 充当 UI 图标，统一圆润 1.65px 矢量细线）
 */

export const FourPointStar: React.FC<{ size?: number; color?: string; className?: string }> = ({
    size = 9,
    color = 'currentColor',
    className,
}) => (
    <svg width={size} height={size} viewBox="0 0 16 16" fill={color} aria-hidden className={className}>
        <path d="M8 0.6C8.55 4.8 11.2 7.45 15.4 8C11.2 8.55 8.55 11.2 8 15.4C7.45 11.2 4.8 8.55 0.6 8C4.8 7.45 7.45 4.8 8 0.6Z" />
    </svg>
);

export const CompassStarIcon: React.FC<{ size?: number; color?: string; className?: string }> = ({
    size = 16,
    color = 'currentColor',
    className,
}) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
        <path d="M12 2.5L13.9 9.6L21 12L13.9 14.4L12 21.5L10.1 14.4L3 12L10.1 9.6L12 2.5Z" />
        <circle cx="18.5" cy="5.5" r="1" fill={color} stroke="none" />
        <circle cx="5.5" cy="18.5" r="1" fill={color} stroke="none" />
    </svg>
);

export const BotanicalSprig: React.FC<{ flip?: boolean; className?: string }> = ({ flip, className }) => (
    <svg
        width={30}
        height={11}
        viewBox="0 0 42 14"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
        className={className}
        style={flip ? { transform: 'scaleX(-1)' } : undefined}
    >
        <path d="M3 7C14 7 25 6.8 38 7" strokeDasharray="2 2.5" />
        <circle cx="12" cy="7" r="1.6" fill="currentColor" stroke="none" opacity={0.55} />
        <path d="M26 3.5L27.2 6L29.8 7L27.2 8L26 10.5L24.8 8L22.2 7L24.8 6L26 3.5Z" fill="currentColor" stroke="none" />
    </svg>
);

/** 清爽主次分明的模块小标题 */
export const OrnateSectionTitle: React.FC<{
    numeral?: string;
    title: string;
    subtitle?: string;
    rightSlot?: React.ReactNode;
}> = ({ title, subtitle, rightSlot }) => (
    <div className="mb-3">
        <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
                <FourPointStar size={9} color="var(--lf-chip-active-bg)" className="shrink-0" />
                <h3
                    className="text-[14px] font-bold tracking-[0.02em] truncate"
                    style={{ color: 'var(--lf-ink)' }}
                >
                    {title}
                </h3>
            </div>
            {rightSlot && <div className="shrink-0">{rightSlot}</div>}
        </div>
        {subtitle && (
            <p className="text-[11px] mt-1 leading-relaxed" style={{ color: 'var(--lf-muted)' }}>
                {subtitle}
            </p>
        )}
    </div>
);

/** 居中轻甜分割小标题 */
export const CenteredEditorialHead: React.FC<{
    numeral?: string;
    label: string;
    en?: string;
}> = ({ label, en }) => (
    <div className="text-center mb-2.5">
        {en && (
            <div
                className="text-[8.5px] font-semibold tracking-[0.24em] uppercase mb-0.5"
                style={{ color: 'var(--lf-faint)' }}
            >
                {en}
            </div>
        )}
        <div className="flex items-center justify-center gap-2">
            <span className="w-7 h-px" style={{ background: 'var(--lf-rule-strong)' }} />
            <FourPointStar size={7} color="var(--lf-brass)" />
            <span className="text-[12.5px] font-bold" style={{ color: 'var(--lf-crimson)' }}>
                {label}
            </span>
            <FourPointStar size={7} color="var(--lf-brass)" />
            <span className="w-7 h-px" style={{ background: 'var(--lf-rule-strong)' }} />
        </div>
    </div>
);

/** 通用浮起白纸便签容器 */
export const OrnateFanCard: React.FC<{
    alt?: boolean;
    className?: string;
    children: React.ReactNode;
}> = ({ alt, className, children }) => (
    <div className={`lf-fan-card ${alt ? 'lf-fan-card-alt' : ''} ${className || ''}`}>
        {children}
    </div>
);

/** 顶部焦点卡片容器（带半透和纸胶带装饰） */
export const OrnateTicketPlaque: React.FC<{
    withTape?: boolean;
    className?: string;
    children: React.ReactNode;
}> = ({ withTape = false, className, children }) => (
    <div className={`${withTape ? 'lf-hero-note' : 'lf-ticket-plaque'} ${className || ''}`}>
        {withTape && <span aria-hidden className="lf-washi-tape" />}
        {children}
    </div>
);

/** 轻柔印章徽标 */
export const WaxSealStamp: React.FC<{ text?: string; active?: boolean }> = ({ text = '已达成', active = true }) => (
    <span
        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold select-none"
        style={active ? {
            background: 'var(--lf-chip-bg)',
            color: 'var(--lf-crimson)',
            border: '1px solid var(--lf-rule-strong)',
        } : {
            background: 'transparent',
            color: 'var(--lf-faint)',
            border: '1px dashed var(--lf-rule-strong)',
        }}
    >
        <FourPointStar size={7} color="currentColor" />
        <span>{text}</span>
    </span>
);

/** 统一圆润细线图标集 */
export const LifeIcons = {
    overview: (c = 'currentColor') => (
        <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M12 3L14.3 9.7L21 12L14.3 14.3L12 21L9.7 14.3L3 12L9.7 9.7L12 3Z" />
        </svg>
    ),
    diet: (c = 'currentColor') => (
        <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M4 15h16M5.5 15a6.5 6.5 0 0 1 13 0M12 6.5v2M4.5 18h15" />
        </svg>
    ),
    exercise: (c = 'currentColor') => (
        <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <circle cx="12" cy="13" r="7.2" />
            <path d="M12 9.5v3.8l2.4 1.4M9.5 3.2h5M12 3.2v2.4" />
        </svg>
    ),
    todo: (c = 'currentColor') => (
        <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect x="4.5" y="3.5" width="15" height="17" rx="3" />
            <path d="M8.5 9h7M8.5 13h7M8.5 17h4.5" />
        </svg>
    ),
    water: (c = 'currentColor') => (
        <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M12 3.5C12 3.5 6.2 10.2 6.2 14.5a5.8 5.8 0 0 0 11.6 0C17.8 10.2 12 3.5 12 3.5Z" />
            <path d="M9.5 15.2a2.8 2.8 0 0 0 2.5 2.2" />
        </svg>
    ),
    sleep: (c = 'currentColor') => (
        <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M18.5 14.8A7.2 7.2 0 0 1 9.2 5.5a7.2 7.2 0 1 0 9.3 9.3Z" />
        </svg>
    ),
    period: (c = 'currentColor') => (
        <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M12 4.5c2.2 2.5 3.4 5.2 3.4 7.8a3.4 3.4 0 0 1-6.8 0c0-2.6 1.2-5.3 3.4-7.8Z" />
            <path d="M8.5 19.2c1.2-.8 2.3-1.2 3.5-1.2s2.3.4 3.5 1.2" />
        </svg>
    ),
    med: (c = 'currentColor') => (
        <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect x="6.5" y="3.5" width="11" height="17" rx="5.5" transform="rotate(32 12 12)" />
            <path d="M8.5 9.8l7 4.4" />
        </svg>
    ),
    expense: (c = 'currentColor') => (
        <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <circle cx="12" cy="12" r="8" />
            <path d="M9.5 9.5L12 12l2.5-2.5M9 12.5h6M9 15h6M12 12v5" />
        </svg>
    ),
    custom: (c = 'currentColor') => (
        <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M7 4.5h10a1.5 1.5 0 0 1 1.5 1.5v13.5L12 15.8l-6.5 3.7V6A1.5 1.5 0 0 1 7 4.5Z" />
        </svg>
    ),
    plus: (c = 'currentColor') => (
        <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={2.1} strokeLinecap="round" aria-hidden>
            <path d="M12 5v14M5 12h14" />
        </svg>
    ),
    barcode: (c = 'currentColor') => (
        <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={1.7} strokeLinecap="round" aria-hidden>
            <path d="M4 6v12M7.5 6v12M10.5 6v9M14 6v12M17 6v9M20 6v12M9.5 18h2M16 18h2" />
        </svg>
    ),
    camera: (c = 'currentColor') => (
        <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M4 8.5A2 2 0 0 1 6 6.5h2l1.4-2h5.2l1.4 2h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9Z" />
            <circle cx="12" cy="13" r="3.2" />
        </svg>
    ),
    watch: (c = 'currentColor') => (
        <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <circle cx="12" cy="12" r="6.2" />
            <path d="M9.5 5.8L10.2 3h3.6l.7 2.8M9.5 18.2l.7 2.8h3.6l.7-2.8M12 9.2V12l2 1.4" />
        </svg>
    ),
    palette: (c = 'currentColor') => (
        <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M12 3a9 9 0 1 0 0 18c1.5 0 2.5-1 2.5-2.3 0-.6-.2-1.1-.6-1.6-.4-.4-.6-.9-.6-1.5 0-1.3 1-2.3 2.3-2.3H17a4 4 0 0 0 4-4c0-3.5-4-6.3-9-6.3Z" />
            <circle cx="8" cy="10" r="1" fill={c} />
            <circle cx="12" cy="7.5" r="1" fill={c} />
            <circle cx="15.8" cy="10" r="1" fill={c} />
        </svg>
    ),
};
