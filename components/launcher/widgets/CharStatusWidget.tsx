/**
 * 角色此刻：角色当前在做的日程项（按角色时区）和情绪。2×2 竖排；4×1 横排，右边带下一项的时间。
 * 日程功能没开、今天还没有日程时各给一句占位。点击进这个角色的聊天。
 */
import React from 'react';
import { AppID, type ScheduleSlot } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAvatar, WidgetCard, WidgetPlaceholder } from '../WidgetCard';
import { useCharMood, useCharSchedule, useOpenCharacterChat, useWidgetCharacter, type WidgetScheduleState } from '../widgetData';

const KIND = 'charStatus';

/** 没有可显示的当前项时的那句话；有当前项返回 null。 */
function scheduleNotice(state: WidgetScheduleState): string | null {
    switch (state.status) {
        case 'off': return '没有开启日程';
        case 'empty': return '今天还没有日程';
        case 'loading': return '';
        case 'noChar': return '还没有角色';
        default: return state.current ? null : '今天的安排还没开始';
    }
}

const slotMeta = (slot: ScheduleSlot) => [`${slot.startTime} 起`, slot.location].filter(Boolean).join(' · ');

const CharStatusWidget: React.FC<LauncherWidgetProps> = ({ size, config, editing, staticPreview }) => {
    const { openApp } = useOS();
    const char = useWidgetCharacter(config);
    const openChat = useOpenCharacterChat();
    const schedule = useCharSchedule(char, staticPreview);
    const mood = useCharMood(char, staticPreview);

    const current = schedule.status === 'ready' ? schedule.current : null;
    const next = schedule.status === 'ready' ? schedule.next : null;
    const notice = scheduleNotice(schedule);
    const onClick = () => { if (char) openChat(char.id); else openApp(AppID.Character); };
    const label = char
        ? `${char.name}此刻：${current ? current.activity : notice || '日程'}${mood ? `，${mood.label}` : ''}`
        : '还没有角色，去创建';

    const moodChip = mood && (
        <span className="sully-widget-row inline-flex w-fit items-center gap-1 max-w-full px-2 py-0.5 rounded-full text-[10.5px] font-semibold"
            style={{ background: 'color-mix(in srgb, currentColor 12%, transparent)' }}>
            {mood.emoji && <span className="sully-widget-emoji shrink-0" aria-hidden="true">{mood.emoji}</span>}
            <span className="sully-widget-label truncate">{mood.label}</span>
        </span>
    );
    const activity = current ? (
        <>
            <span className="sully-widget-text block font-bold truncate">{current.activity}</span>
            <span className="sully-widget-meta block text-[10.5px] opacity-65 truncate tabular-nums">{slotMeta(current)}</span>
        </>
    ) : <WidgetPlaceholder>{notice}</WidgetPlaceholder>;

    if (size.w >= 4) {
        return (
            <WidgetCard kind={KIND} size={size} label={label} editing={editing} onClick={onClick}
                className="flex items-center gap-3 px-3.5">
                <span className="relative shrink-0">
                    <WidgetAvatar char={char} className="w-12 h-12 text-lg" rounded="rounded-2xl" />
                    {current?.emoji && (
                        <span className="sully-widget-emoji absolute -bottom-1 -right-1 text-[18px] leading-none" aria-hidden="true">{current.emoji}</span>
                    )}
                </span>
                <span className="flex-1 min-w-0 flex flex-col gap-0.5 text-[13px]">
                    <span className="sully-widget-title block text-[10.5px] font-semibold opacity-65 truncate">{char ? `${char.name} 此刻` : '角色此刻'}</span>
                    {activity}
                </span>
                {(moodChip || next) && (
                    <span className="shrink-0 max-w-[38%] flex flex-col items-end gap-1">
                        {moodChip}
                        {next && <span className="sully-widget-time text-[10px] opacity-60 tabular-nums truncate max-w-full">下一项 {next.startTime}</span>}
                    </span>
                )}
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} label={label} editing={editing} onClick={onClick}
            className="flex flex-col gap-2 p-3.5">
            <span className="sully-widget-header flex items-center gap-2 min-w-0">
                <WidgetAvatar char={char} className="w-8 h-8 text-sm" />
                <span className="sully-widget-title flex-1 min-w-0 truncate text-[12px] font-bold">{char?.name || '角色此刻'}</span>
            </span>
            <span className="flex-1 min-h-0 flex flex-col justify-center gap-0.5 text-[14px]">
                {current?.emoji && <span className="sully-widget-emoji block text-[26px] leading-none mb-1" aria-hidden="true">{current.emoji}</span>}
                {activity}
            </span>
            {moodChip}
        </WidgetCard>
    );
};

export default CharStatusWidget;
