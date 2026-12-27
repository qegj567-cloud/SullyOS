/**
 * 留言簿：彼方留言簿最新的几条，新的在上。2×2 两条（作者一行、内容两行），4×2 三条（一条一行）。点击打开彼方。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { useVRGuestbook } from '../widgetData/extra';

const KIND = 'vrGuestbook';
const DIVIDER = { borderColor: 'color-mix(in srgb, currentColor 14%, transparent)' };

const VRGuestbookWidget: React.FC<LauncherWidgetProps> = ({ size, editing, staticPreview }) => {
    const { openApp } = useOS();
    const accent = useWidgetAccent(AppID.VRWorld);
    const wide = size.w >= 4;
    const entries = useVRGuestbook(wide ? 3 : 2, staticPreview);

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={() => openApp(AppID.VRWorld)} className="flex flex-col gap-1 p-3.5">
            <WidgetAppHeader app={AppID.VRWorld} title="留言簿" />
            {entries?.length ? (
                <span className="flex-1 min-h-0 flex flex-col">
                    {entries.map((entry, index) => (
                        <span key={entry.id} className={`sully-widget-row block min-w-0 py-1 ${index ? 'border-t' : ''}`} style={index ? DIVIDER : undefined}>
                            {wide ? (
                                <span className="block truncate text-[12px] leading-snug">
                                    <span className="sully-widget-label font-bold" style={{ color: accent }}>{entry.author}</span>
                                    {entry.replyTo && <span className="opacity-60"> 回复 {entry.replyTo}</span>}
                                    <span className="sully-widget-text">：{entry.content}</span>
                                </span>
                            ) : (
                                <>
                                    <span className="sully-widget-label block truncate text-[10.5px] font-bold" style={{ color: accent }}>
                                        {entry.author}{entry.replyTo && <span className="font-semibold opacity-70"> 回复 {entry.replyTo}</span>}
                                    </span>
                                    <span className="sully-widget-text block text-[11.5px] leading-snug line-clamp-2 break-words">{entry.content}</span>
                                </>
                            )}
                        </span>
                    ))}
                </span>
            ) : entries ? <WidgetPlaceholder className="!text-[12px]">留言簿暂无留言</WidgetPlaceholder> : null}
        </WidgetCard>
    );
};

export default VRGuestbookWidget;
