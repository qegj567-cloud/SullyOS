/**
 * 交换日记：和某个角色的最新一篇日记，显示日期和自己写的第一段；TA 回信了会标出来。
 * 2×2 日期在上、正文在下；2×1 一行日期一行正文。点击切到这个角色打开交换日记。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetAvatar, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { useWidgetCharacter } from '../widgetData';
import { useLatestDiary, useOpenCharacterApp } from '../widgetData/life';

const KIND = 'journalLatest';

/** 2026-12-01 → 12月1日 */
const dateText = (date: string) => {
    const [, month, day] = date.split('-').map(Number);
    return month && day ? `${month}月${day}日` : date;
};

const JournalLatestWidget: React.FC<LauncherWidgetProps> = ({ size, config, editing, staticPreview }) => {
    const { openApp } = useOS();
    const char = useWidgetCharacter(config);
    const openCharApp = useOpenCharacterApp();
    const accent = useWidgetAccent(AppID.Journal);
    const diary = useLatestDiary(char?.id, staticPreview);
    const compact = size.h < 2;

    if (!char) {
        return (
            <WidgetCard kind={KIND} size={size} label="暂无角色，点击创建" editing={editing} onClick={() => openApp(AppID.Character)}
                className="flex flex-col items-center justify-center gap-2 p-4 text-center">
                {!compact && <WidgetAvatar char={null} className="w-10 h-10 text-base" />}
                <WidgetPlaceholder>暂无角色</WidgetPlaceholder>
            </WidgetCard>
        );
    }

    const replied = diary?.replied && (
        <span className="sully-widget-label shrink-0 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold leading-none"
            style={{ color: accent, background: 'color-mix(in srgb, currentColor 12%, transparent)' }}>TA 回信了</span>
    );
    const body = diary
        ? <span className="sully-widget-text">{diary.opening || '（空白页）'}</span>
        : diary === null ? <WidgetPlaceholder className="!text-[11.5px]">还没写过日记，点一下写第一篇</WidgetPlaceholder> : null;
    const open = () => openCharApp(char.id, AppID.Journal);

    if (compact) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col justify-center gap-1 px-3.5 leading-tight">
                <WidgetAppHeader app={AppID.Journal} title={char.name} right={replied || (diary && <span className="sully-widget-time shrink-0 text-[10px] font-medium opacity-60 tabular-nums">{dateText(diary.date)}</span>)} />
                <span className="text-[11.5px] leading-snug line-clamp-2 break-words">{body}</span>
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col gap-1.5 p-3.5">
            <WidgetAppHeader app={AppID.Journal} title={char.name} />
            {diary && <span className="sully-widget-time block text-[15px] font-bold leading-tight tabular-nums">{dateText(diary.date)}</span>}
            <span className="flex-1 min-h-0 text-[12px] leading-snug line-clamp-3 break-words opacity-85">{body}</span>
            {replied && <span className="flex">{replied}</span>}
        </WidgetCard>
    );
};

export default JournalLatestWidget;
