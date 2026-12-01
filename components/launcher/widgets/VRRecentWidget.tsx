/**
 * TA 刚才在彼方：角色最近一张彼方活动卡（去了哪个房间、做了什么），和下次什么时候自己来。
 * 2×2 上下排；4×2 头像在左。角色没接入彼方时显示「没有开启彼方」。点击切到这个角色再打开彼方。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetAvatar, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { useWidgetCharacter } from '../widgetData';
import { useVRRecent } from '../widgetData/extra';
import { formatWidgetMessageTime } from '../../../utils/launcherWidgetData';
import { formatVRNextLogin } from '../../../utils/launcherWidgetData/extra';

const KIND = 'vrRecent';

const VRRecentWidget: React.FC<LauncherWidgetProps> = ({ size, config, editing, staticPreview }) => {
    const { openApp, setActiveCharacterId } = useOS();
    const accent = useWidgetAccent(AppID.VRWorld);
    const char = useWidgetCharacter(config);
    const recent = useVRRecent(char, staticPreview);
    const wide = size.w >= 4;

    if (!char || !recent) {
        return (
            <WidgetCard kind={KIND} size={size} label="还没有角色，去创建" editing={editing} onClick={() => openApp(AppID.Character)}
                className="flex flex-col items-center justify-center gap-2 p-4 text-center">
                <WidgetAvatar char={null} className="w-10 h-10 text-base" />
                <WidgetPlaceholder>还没有角色</WidgetPlaceholder>
            </WidgetCard>
        );
    }

    const open = () => { setActiveCharacterId(char.id); openApp(AppID.VRWorld); };
    const header = <WidgetAppHeader app={AppID.VRWorld} title={char.name} />;

    let body: React.ReactNode;
    let footer = '';
    if (recent.status === 'off') {
        body = <WidgetPlaceholder className="!text-[12px]">没有开启彼方</WidgetPlaceholder>;
    } else {
        const { card, running, mode, schedule } = recent;
        footer = mode === 'manual'
            ? '等你邀请'
            : schedule.failStreak > 0 ? `已连续 ${schedule.failStreak} 次没调通`
                : schedule.nextAt ? formatVRNextLogin(schedule.nextAt) : '';
        body = (
            <>
                {running && (
                    <span className="sully-widget-label flex items-center gap-1.5 text-[11px] font-bold" style={{ color: accent }}>
                        <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: accent }} />
                        正在彼方
                    </span>
                )}
                {card ? (
                    <>
                        <span className="sully-widget-row flex items-baseline gap-1.5 min-w-0">
                            <span className="sully-widget-label shrink-0 text-[12px] font-bold" style={{ color: accent }}>{card.room}</span>
                            <span className="sully-widget-time flex-1 min-w-0 truncate text-[10px] opacity-60 tabular-nums">{formatWidgetMessageTime(card.at)}</span>
                        </span>
                        <span className={`sully-widget-text block text-[12px] leading-relaxed break-words ${wide ? 'line-clamp-2' : 'line-clamp-3'}`}>{card.activity}</span>
                    </>
                ) : card === null && !running ? <WidgetPlaceholder className="!text-[12px]">还没去过彼方</WidgetPlaceholder> : null}
            </>
        );
    }
    const content = (
        <>
            {body}
            <span className="flex-1" />
            {footer && <span className="sully-widget-meta block text-[10.5px] font-semibold opacity-65 truncate">{footer}</span>}
        </>
    );

    if (wide) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex items-center gap-3.5 p-3.5">
                <WidgetAvatar char={char} className="w-[4.25rem] h-[4.25rem] text-2xl" rounded="rounded-2xl" />
                <span className="flex-1 min-w-0 self-stretch flex flex-col gap-1">
                    {header}
                    {content}
                </span>
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col gap-1 p-3.5">
            {header}
            {content}
        </WidgetCard>
    );
};

export default VRRecentWidget;
