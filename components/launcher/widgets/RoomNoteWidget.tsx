/**
 * TA 的小纸条：角色在小小窝记事本上留下的最新一张纸条，带类型（想法、歌词、八卦……）。
 * 2×2 抬头、正文、时间；2×1 抬头加两行正文。点击切到这个角色打开小小窝。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetAvatar, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { useWidgetCharacter } from '../widgetData';
import { useLatestRoomNote, useOpenCharacterApp } from '../widgetData/life';
import { formatWidgetMessageTime } from '../../../utils/launcherWidgetData';
import { ROOM_NOTE_TYPE_LABELS } from '../../../utils/launcherWidgetData/life';

const KIND = 'roomNote';

const RoomNoteWidget: React.FC<LauncherWidgetProps> = ({ size, config, editing, staticPreview }) => {
    const { openApp } = useOS();
    const char = useWidgetCharacter(config);
    const openCharApp = useOpenCharacterApp();
    const accent = useWidgetAccent(AppID.Room);
    const note = useLatestRoomNote(char?.id, staticPreview);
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

    const typeLabel = note && (
        <span className="sully-widget-label shrink-0 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold leading-none"
            style={{ color: accent, background: 'color-mix(in srgb, currentColor 12%, transparent)' }}>{ROOM_NOTE_TYPE_LABELS[note.type] || '随笔'}</span>
    );
    const body = note
        ? <span className="sully-widget-text">{note.content}</span>
        : note === null ? <WidgetPlaceholder className="!text-[11.5px]">TA 尚未留过纸条</WidgetPlaceholder> : null;
    const open = () => openCharApp(char.id, AppID.Room);

    if (compact) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col justify-center gap-1 px-3.5 leading-tight">
                <WidgetAppHeader app={AppID.Room} title={`${char.name} 的纸条`} right={typeLabel} />
                <span className="text-[11.5px] leading-snug line-clamp-2 break-words">{body}</span>
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col gap-1.5 p-3.5">
            <WidgetAppHeader app={AppID.Room} title={`${char.name} 的纸条`} right={typeLabel} />
            <span className="flex-1 min-h-0 text-[12.5px] leading-relaxed line-clamp-4 break-words">{body}</span>
            {note && <span className="sully-widget-time block text-[10px] font-medium opacity-60 tabular-nums">{formatWidgetMessageTime(note.timestamp)}</span>}
        </WidgetCard>
    );
};

export default RoomNoteWidget;
