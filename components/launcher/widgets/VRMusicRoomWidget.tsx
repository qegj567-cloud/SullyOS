/**
 * 听歌房：彼方听歌房里正在放的歌、谁点的、点歌时的心情。
 * 专辑封面是网易云的远程图，桌面不许联网，所以不显示封面，用主题色渐变加一个音符。点击打开彼方。
 */
import React from 'react';
import { MusicNotes } from '@phosphor-icons/react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { useVRMusicRoom } from '../widgetData/extra';

const KIND = 'vrMusicRoom';

const VRMusicRoomWidget: React.FC<LauncherWidgetProps> = ({ size, editing, staticPreview }) => {
    const { openApp } = useOS();
    const accent = useWidgetAccent(AppID.VRWorld);
    const playing = useVRMusicRoom(staticPreview);

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={() => openApp(AppID.VRWorld)} className="flex flex-col gap-1.5 p-3.5">
            <WidgetAppHeader app={AppID.VRWorld} title="听歌房" />
            {playing ? (
                <>
                    <span className="flex items-center gap-2.5 min-w-0 mt-0.5">
                        <span className="shrink-0 w-11 h-11 rounded-xl flex items-center justify-center text-white" aria-hidden="true"
                            style={{ background: `linear-gradient(135deg, ${accent}, color-mix(in srgb, ${accent} 35%, transparent))`, textShadow: 'none' }}>
                            <MusicNotes className="w-5 h-5" weight="fill" />
                        </span>
                        <span className="flex-1 min-w-0 flex flex-col">
                            <span className="sully-widget-title block text-[14px] font-bold leading-snug truncate">{playing.title}</span>
                            <span className="sully-widget-meta block text-[11px] opacity-65 truncate">{playing.artists}</span>
                        </span>
                    </span>
                    <span className="flex-1" />
                    {playing.vibe && <span className="sully-widget-text block text-[11.5px] leading-snug opacity-80 line-clamp-2 break-words">{playing.vibe}</span>}
                    {playing.by && <span className="sully-widget-label block text-[10.5px] font-semibold truncate" style={{ color: accent }}>{playing.by} 点播</span>}
                </>
            ) : playing === null ? <WidgetPlaceholder className="!text-[12px]">当前未播放歌曲</WidgetPlaceholder> : null}
        </WidgetCard>
    );
};

export default VRMusicRoomWidget;
