/**
 * 我们的歌：写歌里最近动过的那首，歌名、曲风和情绪、草稿还是写完了、和谁一起写的。没有播放键。点击打开写歌。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetAvatar, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { useLatestSong } from '../widgetData/extra';

const KIND = 'songLatest';

const SongLatestWidget: React.FC<LauncherWidgetProps> = ({ size, editing, staticPreview }) => {
    const { openApp } = useOS();
    const accent = useWidgetAccent(AppID.Songwriting);
    const song = useLatestSong(staticPreview);
    const open = () => openApp(AppID.Songwriting);

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col gap-1.5 p-3.5">
            <WidgetAppHeader app={AppID.Songwriting} title="我们的歌" />
            {song ? (
                <>
                    <span className="sully-widget-title block mt-0.5 text-[16px] font-bold leading-snug line-clamp-2 break-words">{song.title}</span>
                    {song.style && <span className="sully-widget-meta block text-[11px] font-semibold opacity-65 truncate">{song.style}</span>}
                    <span className="flex-1" />
                    <span className="sully-widget-row flex items-center gap-1.5 min-w-0">
                        {song.collaborator && <WidgetAvatar char={song.collaborator} className="w-5 h-5 text-[9px]" />}
                        <span className="flex-1 min-w-0 truncate text-[10.5px] font-semibold opacity-65">{song.collaborator?.name}</span>
                        <span className="sully-widget-label shrink-0 px-1.5 py-0.5 rounded-md text-[10px] font-bold"
                            style={{ background: `color-mix(in srgb, ${accent} 22%, transparent)`, color: accent }}>
                            {song.status === 'completed' ? '写完了' : '草稿'}
                        </span>
                    </span>
                </>
            ) : <WidgetPlaceholder className="!text-[12px]">还没有一起写的歌，点这里写第一首</WidgetPlaceholder>}
        </WidgetCard>
    );
};

export default SongLatestWidget;
