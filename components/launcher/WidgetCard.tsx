/**
 * 桌面信息组件共用的外壳和小部件。
 *
 * 类名是给用户写 CSS 美化定位用的，五个组件共用同一套，改名等于打断别人的美化：
 * - 根元素 `sully-widget-card`，带 `data-widget-kind`（组件种类）和 `data-widget-size`（如 `2x2`）。
 * - 部件：`sully-widget-header` `sully-widget-avatar` `sully-widget-badge` `sully-widget-title`
 *   `sully-widget-text` `sully-widget-time` `sully-widget-emoji` `sully-widget-meta`
 *   `sully-widget-label` `sully-widget-value` `sully-widget-row` `sully-widget-placeholder`。
 *
 * 外观跟着桌面走：纸感壁纸用暖灰纸卡，动森用奶油卡，其余是毛玻璃（「减弱模糊」时换成不透明一些的纯色卡）。
 */
import React from 'react';
import type { CharacterProfile } from '../../types';
import type { WidgetSize } from '../../utils/launcherWidgetKinds';
import { resolveReducedGlassCardStyle, useReducedBlur } from '../../utils/blurPolicy';
import { widgetBadgeText } from '../../utils/launcherWidgetData';
import TokenImg from '../os/TokenImg';
import { useLauncherLook } from './widgetTypes';

export type WidgetLook = 'paper' | 'acnh' | 'glass' | 'reduced';

/** 当前桌面用哪种卡片外观，以及卡片上的文字颜色。 */
export function useWidgetLook(): { look: WidgetLook; color: string } {
    const { contentColor, acnh, paper } = useLauncherLook();
    const reducedBlur = useReducedBlur();
    if (acnh) return { look: 'acnh', color: '#725d42' };
    if (paper) return { look: 'paper', color: contentColor };
    return { look: reducedBlur ? 'reduced' : 'glass', color: contentColor };
}

function surfaceStyle(look: WidgetLook, color: string): React.CSSProperties {
    switch (look) {
        case 'paper': return {
            background: 'rgba(224,221,215,0.40)',
            border: '1px solid rgba(91,72,51,0.07)',
            boxShadow: '0 5px 16px rgba(91,72,51,0.055)',
        };
        case 'acnh': return {
            background: 'rgb(247,243,223)',
            border: '2px solid #e8e2d6',
            boxShadow: '0 6px 18px rgba(61,52,40,0.12)',
        };
        case 'reduced': return resolveReducedGlassCardStyle(color);
        default: return {
            background: 'rgba(255,255,255,0.10)',
            backdropFilter: 'blur(24px) saturate(1.4)',
            WebkitBackdropFilter: 'blur(24px) saturate(1.4)',
            border: '1px solid rgba(255,255,255,0.14)',
            boxShadow: '0 8px 32px rgba(0,0,0,0.15), inset 0 1px 0 rgba(255,255,255,0.08)',
            // 玻璃底很淡，浅色字在亮壁纸上要靠一层阴影托住；深色字不加
            textShadow: resolveReducedGlassCardStyle(color).textShadow,
        };
    }
}

export interface WidgetCardProps {
    kind: string;
    size: WidgetSize;
    /**
     * 读屏念的名字，只能是不含用户数据的固定文案（比如「选一张照片」）。卡片上显示了数据时不传，读屏从卡片里的文字取名字。
     * 属性值能被主页面上的 CSS 属性选择器探测出去（组件样式、日程卡等自定义 CSS 都插在主页面上），文本节点不能，
     * 所以消息、金额、未读数、日程、心情、纪念日这些只放在文本里。角色名、组件名不算私人数据。
     */
    label?: string;
    editing: boolean;
    onClick?: () => void;
    /** true = 不画卡片底，只放内容（1×1 聊天入口要和旁边的 App 图标一个样） */
    bare?: boolean;
    className?: string;
    children: React.ReactNode;
}

/** 整张卡片是一个按钮。整理模式下点击什么都不做，长按拖动交给桌面。 */
export function WidgetCard({ kind, size, label, editing, onClick, bare = false, className = '', children }: WidgetCardProps) {
    const { look, color } = useWidgetLook();
    const radius = size.h >= 2 ? 'rounded-[1.75rem]' : 'rounded-3xl';
    return (
        <button
            type="button"
            className={`sully-widget-card relative w-full h-full min-w-0 min-h-0 overflow-hidden text-left animate-fade-in transition-transform active:scale-[0.98] ${bare ? '' : radius} ${className}`}
            data-widget-kind={kind}
            data-widget-size={`${size.w}x${size.h}`}
            data-widget-look={look}
            aria-label={label}
            onClick={() => { if (!editing) onClick?.(); }}
            style={{ color, WebkitTapHighlightColor: 'transparent', ...(bare ? {} : surfaceStyle(look, color)) }}
        >
            {children}
        </button>
    );
}

/** 角标底色：动森用 NookPhone 的珊瑚红，其余是系统红。 */
function badgeStyle(look: WidgetLook): React.CSSProperties {
    return look === 'acnh'
        ? { background: '#fc736d', border: '2px solid #fff' }
        : { background: '#ef4444', border: '1.5px solid rgba(255,255,255,0.7)' };
}

/** 未读角标，0 不显示。 */
export function WidgetBadge({ count, className = '' }: { count: number; className?: string }) {
    const { look } = useWidgetLook();
    if (count <= 0) return null;
    return (
        <span
            className={`sully-widget-badge min-w-[18px] h-[18px] px-1 rounded-full inline-flex items-center justify-center text-[10px] font-bold leading-none text-white ${className}`}
            style={{ ...badgeStyle(look), textShadow: 'none' }}
        >
            {widgetBadgeText(count)}
        </span>
    );
}

/** 角色头像。没有头像时显示名字的第一个字；unread 大于 0 时右上角带角标。 */
export function WidgetAvatar({ char, className = 'w-10 h-10', rounded = 'rounded-full', unread = 0 }: {
    char: Pick<CharacterProfile, 'name' | 'avatar'> | null;
    className?: string;
    rounded?: string;
    unread?: number;
}) {
    const { look } = useWidgetLook();
    const frame: React.CSSProperties = look === 'paper'
        ? { background: '#ded2c1', border: '1px solid rgba(91,72,51,0.14)', boxShadow: '0 4px 12px rgba(91,72,51,0.12)' }
        : look === 'acnh'
            ? { background: '#e8e2d6', border: '2px solid #ffffff', boxShadow: '0 4px 10px -2px rgba(61,52,40,0.28)' }
            : { background: 'rgba(255,255,255,0.18)', border: '1.5px solid rgba(255,255,255,0.28)', boxShadow: '0 4px 14px rgba(0,0,0,0.2)' };
    return (
        <span className={`sully-widget-avatar relative shrink-0 block ${className}`}>
            <span className={`absolute inset-0 overflow-hidden flex items-center justify-center ${rounded}`} style={frame}>
                {char?.avatar
                    ? <TokenImg value={char.avatar} alt="" className="w-full h-full object-cover" loading="lazy" draggable={false} />
                    : <span className="text-[0.95em] font-bold opacity-70" aria-hidden="true">{char?.name?.slice(0, 1) || '?'}</span>}
            </span>
            <WidgetBadge count={unread} className="absolute -top-1 -right-1" />
        </span>
    );
}

/** 空状态的一行字。 */
export const WidgetPlaceholder = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => (
    <span className={`sully-widget-placeholder block text-[11px] leading-snug opacity-65 ${className}`}>{children}</span>
);
