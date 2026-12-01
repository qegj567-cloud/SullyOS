/**
 * 未读消息：所有角色的未读加起来的总数，和有未读的角色（条数多的在前）。2×2 上面总数、下面两行；4×2 左边总数、右边三行。
 * 点某一行进那个角色的聊天，点别处打开 Message。未读只在内存里，刷新后清零。
 *
 * 卡片本身是一个按钮，按钮里不能再嵌按钮，所以每一行是带点击的普通 span：鼠标和触屏能单独点进角色，
 * 键盘和读屏只有整张卡这一个入口（进 Message 再选角色）。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetAvatar, WidgetBadge, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { useOpenCharacterChat } from '../widgetData';
import { useUnreadSummary } from '../widgetData/social';

const KIND = 'unreadSummary';

const UnreadSummaryWidget: React.FC<LauncherWidgetProps> = ({ size, editing, staticPreview }) => {
    const { openApp } = useOS();
    const openChat = useOpenCharacterChat();
    const accent = useWidgetAccent(AppID.Chat);
    const { total, entries } = useUnreadSummary(staticPreview);
    const wide = size.w >= 4;
    const shown = entries.slice(0, wide ? 3 : 2);
    const more = entries.length - shown.length;

    const totalBlock = (
        <span className="flex items-baseline gap-1 min-w-0">
            <span className={`sully-widget-value font-bold leading-none tabular-nums ${wide ? 'text-[40px]' : 'text-[30px]'}`} style={{ color: accent }}>{total}</span>
            <span className="sully-widget-label shrink-0 text-[11px] font-semibold opacity-65">条未读</span>
        </span>
    );
    const rows = shown.length > 0 ? (
        <span className="flex flex-col min-w-0">
            {shown.map(entry => (
                <span
                    key={entry.id}
                    className="sully-widget-row flex items-center gap-2 min-w-0 py-1 border-t first:border-t-0 cursor-pointer"
                    style={{ borderColor: 'color-mix(in srgb, currentColor 14%, transparent)' }}
                    onClick={event => {
                        // 整理模式交给卡片（它什么都不做），平时只进这一个角色，不再冒泡去开 Message
                        if (editing) return;
                        event.stopPropagation();
                        openChat(entry.id);
                    }}
                >
                    <WidgetAvatar char={entry} className="w-6 h-6 text-[11px]" />
                    <span className="sully-widget-title flex-1 min-w-0 truncate text-[12px] font-semibold">{entry.name}</span>
                    <WidgetBadge count={entry.count} />
                </span>
            ))}
            {wide && more > 0 && <span className="sully-widget-meta block pt-0.5 text-[10px] opacity-60">还有 {more} 位</span>}
        </span>
    ) : <WidgetPlaceholder>没有未读消息</WidgetPlaceholder>;

    if (wide) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={() => openApp(AppID.Chat)} className="flex flex-col gap-2 p-3.5">
                <WidgetAppHeader app={AppID.Chat} title="未读消息" />
                <span className="flex-1 min-h-0 flex items-center gap-3.5">
                    <span className="shrink-0 w-[34%] pr-3 border-r self-stretch flex items-center" style={{ borderColor: 'color-mix(in srgb, currentColor 14%, transparent)' }}>{totalBlock}</span>
                    <span className="flex-1 min-w-0">{rows}</span>
                </span>
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={() => openApp(AppID.Chat)} className="flex flex-col gap-1.5 p-3.5">
            <WidgetAppHeader app={AppID.Chat} title="未读消息" />
            {totalBlock}
            <span className="flex-1 min-h-0 flex flex-col justify-end">{rows}</span>
        </WidgetCard>
    );
};

export default UnreadSummaryWidget;
