/**
 * 继续见面：和这个角色的见面正挂着（中途走开了）时，显示那一刻的立绘，点一下回到那场见面；
 * 没挂着就显示上次见面是哪天（最后一条见面消息），一次都没见过给一句占位。
 * 挂起的场次在内存里（OSContext 的 suspendedDate，见 docs/date-leave-reminder.md），刷新后只有还在等云端回复、或回复到了还没看的那场会还原；
 * 角色上的 savedDateState 是旧版快照，见面已经不从它恢复，这里不看它。
 * 2×2 立绘在上、状态在下；4×2 立绘在左。点击切到这个角色再打开见面（有挂起的见面时总是回到那一场）。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import TokenImg from '../../os/TokenImg';
import { WidgetAppHeader, WidgetAvatar, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { useWidgetCharacter } from '../widgetData';
import { useLastDateAt } from '../widgetData/social';
import { dateSpriteFor, relativeDaysText } from '../../../utils/launcherWidgetData/social';
import { useLocalDateKey } from '../../../hooks/useLocalDateKey';

const KIND = 'dateResume';

const DateResumeWidget: React.FC<LauncherWidgetProps> = ({ size, config, editing, staticPreview }) => {
    const { openApp, setActiveCharacterId, suspendedDate } = useOS();
    const char = useWidgetCharacter(config);
    const accent = useWidgetAccent(AppID.Date);
    const todayKey = useLocalDateKey();
    const suspended = !staticPreview && !!char && suspendedDate?.charId === char.id ? suspendedDate : null;
    // 见面正挂着时不用读库
    const lastAt = useLastDateAt(suspended ? undefined : char?.id, staticPreview);

    if (!char) {
        return (
            <WidgetCard kind={KIND} size={size} label="暂无角色，点击创建" editing={editing} onClick={() => openApp(AppID.Character)}
                className="flex flex-col items-center justify-center gap-2 p-4 text-center">
                <WidgetAvatar char={null} className="w-10 h-10 text-base" />
                <WidgetPlaceholder>暂无角色</WidgetPlaceholder>
            </WidgetCard>
        );
    }

    const sprite = dateSpriteFor(char, suspended?.state);
    const open = () => { setActiveCharacterId(char.id); openApp(AppID.Date); };
    const status = suspended ? (
        <>
            <span className="sully-widget-value block text-[18px] font-bold leading-tight" style={{ color: accent }}>见面尚未结束</span>
            <span className="sully-widget-meta block text-[11px] opacity-65">点击继续见面</span>
        </>
    ) : lastAt ? (
        <>
            <span className="sully-widget-label block text-[11px] font-semibold opacity-65">上次见面</span>
            <span className="sully-widget-value block text-[22px] font-bold leading-tight tabular-nums" style={{ color: accent }}>{relativeDaysText(lastAt, todayKey)}</span>
        </>
    ) : lastAt === null ? <WidgetPlaceholder>尚未见过面，点击开始见面</WidgetPlaceholder> : null;
    const portrait = sprite
        ? <TokenImg value={sprite} hideOnError alt="" className="w-full h-full object-contain object-bottom" loading="lazy" draggable={false} />
        : <WidgetAvatar char={char} className="w-12 h-12 text-lg" />;

    if (size.w >= 4) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex gap-3 pl-2 pr-3.5 pt-2">
                <span className="shrink-0 w-[38%] h-full flex items-end justify-center overflow-hidden">{portrait}</span>
                <span className="flex-1 min-w-0 flex flex-col gap-1.5 pt-1.5 pb-3.5">
                    <WidgetAppHeader app={AppID.Date} title={char.name} />
                    <span className="flex-1 min-h-0 flex flex-col justify-center gap-0.5">{status}</span>
                </span>
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col">
            <WidgetAppHeader app={AppID.Date} title={char.name} className="px-3.5 pt-3" />
            <span className="flex-1 min-h-0 flex items-end justify-center overflow-hidden px-3">{portrait}</span>
            <span className="block px-3.5 pb-3 pt-1">{status}</span>
        </WidgetCard>
    );
};

export default DateResumeWidget;
