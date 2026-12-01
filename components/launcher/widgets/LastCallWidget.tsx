/**
 * 最近通话：和角色上一次通话的时间、时长和方式（取通话结束时写进私聊的那条记录）。
 * 2×1 横排头像、时间和时长；2×2 抬头是角色名，大字时长，下面是方式、时间和那通电话留下的一句话。
 * 通话写入没有专门事件，挂载和窗口回到前台时读。点击进电话并选好这个角色。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetAvatar, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { useWidgetCharacter } from '../widgetData';
import { useLastCall, useOpenWidgetShortcut } from '../widgetData/social';
import { formatCallDuration } from '../../../utils/launcherWidgetData/social';
import { formatWidgetMessageTime } from '../../../utils/launcherWidgetData';

const KIND = 'lastCall';

const LastCallWidget: React.FC<LauncherWidgetProps> = ({ size, config, editing, staticPreview }) => {
    const { openApp } = useOS();
    const char = useWidgetCharacter(config);
    const openShortcut = useOpenWidgetShortcut();
    const accent = useWidgetAccent(AppID.Call);
    const call = useLastCall(char?.id, staticPreview);

    if (!char) {
        return (
            <WidgetCard kind={KIND} size={size} label="还没有角色，去创建" editing={editing} onClick={() => openApp(AppID.Character)}
                className="flex items-center justify-center gap-2 p-3 text-center">
                <WidgetAvatar char={null} className="w-8 h-8 text-sm" />
                <WidgetPlaceholder>还没有角色</WidgetPlaceholder>
            </WidgetCard>
        );
    }

    const open = () => openShortcut({ appId: AppID.Call, characterId: char.id });
    const mode = call?.mode === 'video' ? '视频通话' : '语音通话';
    const time = call ? formatWidgetMessageTime(call.endedAt) : '';
    const duration = (className: string) => (
        <span className={`sully-widget-value block font-bold leading-none tabular-nums ${className}`} style={{ color: accent }}>{call ? formatCallDuration(call.durationSec) : ''}</span>
    );

    if (size.h < 2) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex items-center gap-2.5 px-3.5">
                <WidgetAvatar char={char} className="w-9 h-9 text-sm" />
                <span className="flex-1 min-w-0 flex flex-col gap-1">
                    <span className="sully-widget-title block text-[10.5px] font-semibold opacity-65 truncate">{char.name}{time && <span className="sully-widget-time tabular-nums"> · {time}</span>}</span>
                    {call === null ? <WidgetPlaceholder>还没有通过电话</WidgetPlaceholder> : duration('text-[20px]')}
                </span>
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col gap-1.5 p-3.5">
            <WidgetAppHeader app={AppID.Call} title={char.name}
                right={time ? <span className="sully-widget-time shrink-0 text-[10px] font-medium opacity-60 tabular-nums">{time}</span> : undefined} />
            {call === null ? (
                <span className="flex-1 flex flex-col items-center justify-center gap-2 text-center">
                    <WidgetAvatar char={char} className="w-10 h-10 text-base" />
                    <WidgetPlaceholder>还没有通过电话</WidgetPlaceholder>
                </span>
            ) : (
                <>
                    <span className="sully-widget-label block mt-1 text-[11px] font-semibold opacity-65">{call ? `上次${mode}` : ''}</span>
                    {duration('text-[32px]')}
                    <span className="flex-1" />
                    {call?.keepsake && <span className="sully-widget-text block text-[11.5px] leading-snug opacity-80 line-clamp-2 break-words">{call.keepsake}</span>}
                </>
            )}
        </WidgetCard>
    );
};

export default LastCallWidget;
