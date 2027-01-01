/**
 * 学习进度：最近学的那门课、当前章节和总进度。2×2 课程名在上、进度在下；2×1 压成三行。
 * 「最近学的」按课程最后一次保存的时间（换章节、生成讲义、学完一章都会保存）。点击打开自习室。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetCard, WidgetPlaceholder, useWidgetAccent, useWidgetLook } from '../WidgetCard';
import { useStudyProgress } from '../widgetData/archive';
import type { StudyProgressView } from '../../../utils/launcherWidgetData/archive';
import { WidgetMeter } from '../WidgetMeter';

const KIND = 'studyProgress';

const chapterText = (view: StudyProgressView) =>
    view.chapterCount ? `第 ${view.chapterNumber}/${view.chapterCount} 章${view.chapterTitle ? ` · ${view.chapterTitle}` : ''}` : '';

const StudyProgressWidget: React.FC<LauncherWidgetProps> = ({ size, editing, staticPreview }) => {
    const { openApp } = useOS();
    const view = useStudyProgress(staticPreview);
    const { color } = useWidgetLook();
    const accent = useWidgetAccent(AppID.Study) || color;
    const open = () => openApp(AppID.Study);
    const compact = size.h < 2;

    if (!view) {
        return (
            <WidgetCard kind={KIND} size={size} label="学习进度" editing={editing} onClick={open}
                className={`flex flex-col ${compact ? 'justify-center gap-1 px-3.5' : 'gap-2 p-3.5'}`}>
                <WidgetAppHeader app={AppID.Study} />
                {view === null && <WidgetPlaceholder>暂无课程{compact ? '' : '，请前往自习室导入书籍'}</WidgetPlaceholder>}
            </WidgetCard>
        );
    }

    const meter = <WidgetMeter shape="bar" fraction={view.progress / 100} color={accent} trackColor={color} staticPreview={staticPreview} className="flex-1 min-w-0 h-1.5" />;
    const percent = <span className="sully-widget-value shrink-0 text-[12px] font-bold tabular-nums" style={{ color: accent }}>{view.progress}%</span>;

    if (compact) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open}
                className="flex flex-col justify-center gap-1 px-3.5 leading-tight">
                <span className="sully-widget-title block text-[13px] font-bold truncate">{view.title}</span>
                <span className="sully-widget-meta block text-[10px] opacity-65 truncate">{chapterText(view)}</span>
                <span className="sully-widget-row flex items-center gap-2">{meter}{percent}</span>
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open}
            className="flex flex-col gap-2 p-3.5">
            <WidgetAppHeader app={AppID.Study} />
            <span className="sully-widget-title text-[15px] font-bold leading-snug line-clamp-2 break-words">{view.title}</span>
            <span className="sully-widget-meta text-[10.5px] opacity-65 leading-snug line-clamp-2 break-words">{chapterText(view)}</span>
            <span className="flex-1" />
            <span className="sully-widget-row flex items-center gap-2">
                {meter}
                {percent}
            </span>
        </WidgetCard>
    );
};

export default StudyProgressWidget;
