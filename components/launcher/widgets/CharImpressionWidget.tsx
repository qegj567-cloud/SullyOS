/**
 * TA 眼中的你：角色对用户的印象（神经链接里生成的那份）。2×2 是 MBTI 加一句总结；4×2 左边 MBTI，右边总结和几个特质。
 * 还没生成印象时给一句占位。点击进神经链接这个角色的「印象」页。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetAvatar, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { useWidgetCharacter } from '../widgetData';
import { useOpenWidgetShortcut } from '../widgetData/social';
import { PREVIEW_IMPRESSION, impressionView } from '../../../utils/launcherWidgetData/social';
import { formatWidgetMessageTime } from '../../../utils/launcherWidgetData';

const KIND = 'charImpression';

const CharImpressionWidget: React.FC<LauncherWidgetProps> = ({ size, config, editing, staticPreview }) => {
    const { openApp } = useOS();
    const char = useWidgetCharacter(config);
    const openShortcut = useOpenWidgetShortcut();
    const accent = useWidgetAccent(AppID.Character);

    if (!char) {
        return (
            <WidgetCard kind={KIND} size={size} label="还没有角色，去创建" editing={editing} onClick={() => openApp(AppID.Character)}
                className="flex flex-col items-center justify-center gap-2 p-4 text-center">
                <WidgetAvatar char={null} className="w-10 h-10 text-base" />
                <WidgetPlaceholder>还没有角色</WidgetPlaceholder>
            </WidgetCard>
        );
    }

    const view = staticPreview ? PREVIEW_IMPRESSION : impressionView(char.impression);
    const open = () => openShortcut({ appId: AppID.Character, characterId: char.id, entryId: 'impression' });
    const header = <WidgetAppHeader app={AppID.Character} title={`${char.name} 眼中的你`} />;

    if (!view) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col gap-2 p-3.5">
                {header}
                <span className="flex-1 flex flex-col items-center justify-center gap-2 text-center">
                    <WidgetAvatar char={char} className="w-10 h-10 text-base" />
                    <WidgetPlaceholder>还没有生成印象</WidgetPlaceholder>
                </span>
            </WidgetCard>
        );
    }

    const updated = view.updatedAt ? formatWidgetMessageTime(view.updatedAt) : '';
    const mbti = view.mbti && (
        <span className="sully-widget-value block font-bold leading-none tracking-wide tabular-nums" style={{ color: accent }}>{view.mbti}</span>
    );
    const traits = view.traits.length > 0 && (
        <span className="flex flex-wrap gap-1 min-w-0">
            {view.traits.map((trait, index) => (
                <span key={index} className="sully-widget-label max-w-full truncate px-2 py-0.5 rounded-full text-[10.5px] font-semibold"
                    style={{ background: 'color-mix(in srgb, currentColor 12%, transparent)' }}>{trait}</span>
            ))}
        </span>
    );

    if (size.w >= 4) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col gap-2 p-3.5">
                {header}
                <span className="flex-1 min-h-0 flex gap-3.5">
                    <span className="shrink-0 w-[34%] flex flex-col justify-center gap-1.5 pr-3 border-r" style={{ borderColor: 'color-mix(in srgb, currentColor 14%, transparent)' }}>
                        {mbti ? <span className="text-[30px]">{mbti}</span> : <WidgetAvatar char={char} className="w-12 h-12 text-lg" />}
                        {updated && <span className="sully-widget-time block text-[10px] opacity-60 tabular-nums">{updated} 更新</span>}
                    </span>
                    <span className="flex-1 min-w-0 flex flex-col justify-center gap-2">
                        {view.summary && <span className="sully-widget-text block text-[12.5px] leading-relaxed line-clamp-3 break-words">{view.summary}</span>}
                        {traits}
                    </span>
                </span>
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col gap-2 p-3.5">
            {header}
            {mbti && <span className="text-[28px]">{mbti}</span>}
            <span className="flex-1 min-h-0">
                {view.summary
                    ? <span className={`sully-widget-text block text-[12px] leading-relaxed break-words ${mbti ? 'line-clamp-3' : 'line-clamp-5'}`}>{view.summary}</span>
                    : traits}
            </span>
        </WidgetCard>
    );
};

export default CharImpressionWidget;
