/**
 * TA 在听：角色此刻按日程在听的歌（歌名、歌手、选这首的心境）。封面是网易云的远程图，桌面不联网，
 * 所以封面画成音乐 App 主题色的渐变加音符。2×2 封面和歌名在上、心境在下；2×1 小封面加一行歌名。点击切到这个角色打开音乐。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import { Icons } from '../../../constants';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetAvatar, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { useWidgetCharacter } from '../widgetData';
import { useCharListening, useOpenCharacterApp } from '../widgetData/life';

const KIND = 'charListening';

const Cover = ({ accent, className }: { accent?: string; className: string }) => (
    <span className={`shrink-0 flex items-center justify-center rounded-xl text-white ${className}`} aria-hidden="true"
        style={{ background: `linear-gradient(135deg, ${accent || 'currentColor'}, color-mix(in srgb, ${accent || 'currentColor'} 45%, #1f2937))`, textShadow: 'none' }}>
        <Icons.Music className="w-1/2 h-1/2" />
    </span>
);

const CharListeningWidget: React.FC<LauncherWidgetProps> = ({ size, config, editing, staticPreview }) => {
    const { openApp } = useOS();
    const char = useWidgetCharacter(config);
    const openCharApp = useOpenCharacterApp();
    const accent = useWidgetAccent(AppID.Music);
    const listening = useCharListening(char, staticPreview);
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

    const open = () => openCharApp(char.id, AppID.Music);
    const song = listening && (
        <span className="flex-1 min-w-0 flex flex-col gap-0.5">
            <span className="sully-widget-title block truncate text-[13.5px] font-bold leading-tight">{listening.songName}</span>
            <span className="sully-widget-meta block truncate text-[11px] opacity-65">{listening.artists}</span>
        </span>
    );
    const idle = listening === null && <WidgetPlaceholder className="flex-1 min-w-0">TA 当前未在听歌</WidgetPlaceholder>;

    if (compact) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex items-center gap-2.5 px-3">
                <Cover accent={accent} className="w-10 h-10" />
                <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                    <WidgetAppHeader app={AppID.Music} title={`${char.name} 在听`} />
                    {listening && (
                        <span className="sully-widget-title block truncate text-[12.5px] font-bold leading-tight">
                            {listening.songName}<span className="sully-widget-meta text-[11px] font-medium opacity-65"> {listening.artists}</span>
                        </span>
                    )}
                    {listening === null && <WidgetPlaceholder className="truncate">TA 当前未在听歌</WidgetPlaceholder>}
                </span>
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col gap-2 p-3.5">
            <WidgetAppHeader app={AppID.Music} title={`${char.name} 在听`} />
            <span className="flex items-center gap-2.5 min-w-0">
                <Cover accent={accent} className="w-12 h-12" />
                {song}{idle}
            </span>
            {listening?.vibe && <span className="sully-widget-text flex-1 min-h-0 text-[11.5px] leading-relaxed line-clamp-2 break-words opacity-80">{listening.vibe}</span>}
        </WidgetCard>
    );
};

export default CharListeningWidget;
