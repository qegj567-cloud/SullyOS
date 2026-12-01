/**
 * 相识天数：从和角色的第一条私聊消息算起（那天算第 1 天，按设备日期），加上一共聊了多少条。
 * 2×1 横排天数和条数；2×2 抬头是角色名，大字天数，下面两行是条数和开始的日子。还没聊过时给一句占位。点击进这个角色的聊天。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetAvatar, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { useOpenCharacterChat, useWidgetCharacter } from '../widgetData';
import { useChatDays } from '../widgetData/social';
import { chatDaysSince } from '../../../utils/launcherWidgetData/social';
import { getLocalDateKey } from '../../../utils/localDate';
import { useLocalDateKey } from '../../../hooks/useLocalDateKey';

const KIND = 'chatDays';

const ChatDaysWidget: React.FC<LauncherWidgetProps> = ({ size, config, editing, staticPreview }) => {
    const { openApp } = useOS();
    const char = useWidgetCharacter(config);
    const openChat = useOpenCharacterChat();
    const accent = useWidgetAccent(AppID.Chat);
    const todayKey = useLocalDateKey();
    const stats = useChatDays(char?.id, staticPreview);

    if (!char) {
        return (
            <WidgetCard kind={KIND} size={size} label="还没有角色，去创建" editing={editing} onClick={() => openApp(AppID.Character)}
                className="flex items-center justify-center gap-2 p-3 text-center">
                <WidgetAvatar char={null} className="w-8 h-8 text-sm" />
                <WidgetPlaceholder>还没有角色</WidgetPlaceholder>
            </WidgetCard>
        );
    }

    const days = stats?.firstAt ? chatDaysSince(stats.firstAt, todayKey) : null;
    // 还在读的时候数字先淡着，免得 0 闪一下当成真的
    const valueOpacity = stats ? undefined : 0.35;
    const never = stats !== undefined && days === null;
    const open = () => openChat(char.id);
    const dayValue = (className: string) => (
        <span className="flex items-baseline gap-1 min-w-0">
            <span className={`sully-widget-value font-bold leading-none tabular-nums ${className}`} style={{ color: accent, opacity: valueOpacity }}>{days ?? 0}</span>
            <span className="sully-widget-label shrink-0 text-[11px] font-semibold opacity-65">天</span>
        </span>
    );

    if (size.h < 2) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex items-center gap-2.5 px-3.5">
                <WidgetAvatar char={char} className="w-9 h-9 text-sm" />
                <span className="flex-1 min-w-0 flex flex-col gap-1">
                    <span className="sully-widget-title block text-[10.5px] font-semibold opacity-65 truncate">和 {char.name} 相识</span>
                    {never ? <WidgetPlaceholder>还没有聊过</WidgetPlaceholder> : dayValue('text-[22px]')}
                </span>
            </WidgetCard>
        );
    }

    const since = stats?.firstAt ? getLocalDateKey(new Date(stats.firstAt)).replace(/-/g, '/') : '';
    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col p-3.5">
            <WidgetAppHeader app={AppID.Chat} title={char.name} />
            <span className="sully-widget-label block mt-2 text-[11px] font-semibold opacity-65">相识</span>
            {never ? <WidgetPlaceholder className="mt-1">还没有聊过，点一下打个招呼</WidgetPlaceholder> : dayValue('text-[38px]')}
            <span className="flex-1" />
            {!never && ([['聊了', stats ? `${stats.count} 条` : ''], ['开始于', since]] as const).map(([name, value]) => (
                <span key={name} className="sully-widget-row flex items-baseline gap-2 min-w-0 py-1 border-t" style={{ borderColor: 'color-mix(in srgb, currentColor 14%, transparent)' }}>
                    <span className="sully-widget-label shrink-0 text-[10.5px] font-semibold opacity-65">{name}</span>
                    <span className="sully-widget-value flex-1 min-w-0 truncate text-right text-[12px] font-semibold tabular-nums">{value}</span>
                </span>
            ))}
        </WidgetCard>
    );
};

export default ChatDaysWidget;
