/**
 * 记忆便利贴：某个角色的一条记忆。有没过期的置顶记忆就显示置顶的，没有就随机翻一条回忆，同一小时内不换。
 * 2×2 文字在上、日期在下；4×2 字号大一些，能多放几行。角色没开记忆宫殿时提示去开。
 * 点击先切到这个角色，再打开记忆宫殿。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetAvatar, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { useWidgetCharacter } from '../widgetData';
import { useMemoryNote } from '../widgetData/archive';

const KIND = 'memoryNote';

const MemoryNoteWidget: React.FC<LauncherWidgetProps> = ({ size, config, editing, staticPreview }) => {
    const { openApp, setActiveCharacterId } = useOS();
    const char = useWidgetCharacter(config);
    const state = useMemoryNote(char, staticPreview);
    const accent = useWidgetAccent(AppID.MemoryPalace);
    const wide = size.w >= 4;

    if (!char) {
        return (
            <WidgetCard kind={KIND} size={size} label="还没有角色，去创建" editing={editing} onClick={() => openApp(AppID.Character)}
                className="flex flex-col items-center justify-center gap-2 p-4 text-center">
                <WidgetAvatar char={null} className="w-10 h-10 text-base" />
                <WidgetPlaceholder>还没有角色</WidgetPlaceholder>
            </WidgetCard>
        );
    }

    const open = () => { setActiveCharacterId(char.id); openApp(AppID.MemoryPalace); };
    const note = state.status === 'ready' ? state.note : null;
    const tag = note ? (note.pinned ? '置顶' : '回忆') : null;
    const header = (
        <WidgetAppHeader app={AppID.MemoryPalace} title={char.name}
            right={tag && <span className="sully-widget-label shrink-0 text-[10px] font-bold" style={{ color: accent }}>{tag}</span>} />
    );

    if (!note) {
        const hint = state.status === 'off' ? '没有开启记忆宫殿' : state.status === 'empty' ? '还没有记忆' : '';
        return (
            <WidgetCard kind={KIND} size={size} label={`${char.name}的记忆便利贴`} editing={editing} onClick={open}
                className="flex flex-col gap-2 p-3.5">
                {header}
                {hint && <WidgetPlaceholder className="flex-1 flex items-center">{hint}</WidgetPlaceholder>}
            </WidgetCard>
        );
    }

    const created = new Date(note.createdAt);
    const meta = note.pinned
        ? `还会置顶 ${note.pinnedDaysLeft} 天`
        : Number.isFinite(note.createdAt) && note.createdAt > 0 ? `${created.getFullYear()}年${created.getMonth() + 1}月${created.getDate()}日` : '';

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open}
            className="flex flex-col gap-2 p-3.5">
            {header}
            <span className={`sully-widget-text flex-1 min-h-0 break-words ${wide ? 'text-[14px] leading-relaxed line-clamp-3' : 'text-[12.5px] leading-snug line-clamp-4'}`}>
                {note.content}
            </span>
            {meta && <span className="sully-widget-meta block text-[10px] font-medium opacity-60 tabular-nums truncate">{meta}</span>}
        </WidgetCard>
    );
};

export default MemoryNoteWidget;
