/**
 * 待办清单：时光契约里还没完成的待办，有截止日的按日期排在前面，过期的标出来，每条带监督角色的头像。
 * 2×2 抬头加 3 条；4×2 左边是待办数和过期数，右边 4 条。点击打开时光契约。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetAvatar, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { usePendingTasks } from '../widgetData/life';
import { useLocalDateKey } from '../../../hooks/useLocalDateKey';
import { taskDateText, type WidgetTask } from '../../../utils/launcherWidgetData/life';

const KIND = 'taskList';
const DIVIDER = 'color-mix(in srgb, currentColor 14%, transparent)';

const TaskRow = ({ task, todayKey, accent }: { task: WidgetTask; todayKey: string; accent?: string }) => {
    const { characters } = useOS();
    const supervisor = characters.find(c => c.id === task.supervisorId) || null;
    return (
        <span className="sully-widget-row flex items-center gap-1.5 min-w-0 py-1 border-b last:border-b-0" style={{ borderColor: DIVIDER }}>
            {supervisor && <WidgetAvatar char={supervisor} className="w-4 h-4 text-[8px]" />}
            <span className="sully-widget-text flex-1 min-w-0 truncate text-[12px] font-medium">{task.title}</span>
            {task.overdue
                ? <span className="sully-widget-time shrink-0 text-[10px] font-bold" style={{ color: accent }}>过期</span>
                : task.date && <span className="sully-widget-time shrink-0 text-[10px] font-medium opacity-60 tabular-nums">{taskDateText(task.date, todayKey)}</span>}
        </span>
    );
};

const TaskListWidget: React.FC<LauncherWidgetProps> = ({ size, editing, staticPreview }) => {
    const { openApp } = useOS();
    const accent = useWidgetAccent(AppID.Schedule);
    const todayKey = useLocalDateKey();
    const tasks = usePendingTasks(staticPreview);
    const wide = size.w >= 4;
    const shown = (tasks || []).slice(0, wide ? 4 : 3);
    const overdue = tasks?.filter(task => task.overdue).length || 0;
    const open = () => openApp(AppID.Schedule);
    const list = tasks && (tasks.length
        ? <span className="flex-1 min-w-0 min-h-0 flex flex-col justify-center">{shown.map(task => <TaskRow key={task.id} task={task} todayKey={todayKey} accent={accent} />)}</span>
        : <WidgetPlaceholder>没有待办，轻松一下</WidgetPlaceholder>);

    if (wide) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex gap-4 p-3.5">
                <span className="shrink-0 w-[30%] flex flex-col">
                    <WidgetAppHeader app={AppID.Schedule} title="待办" />
                    <span className="flex-1" />
                    <span className="sully-widget-value block text-[34px] font-bold leading-none tabular-nums" style={{ opacity: tasks ? undefined : 0.35 }}>{tasks?.length ?? 0}</span>
                    <span className="sully-widget-label block mt-1 text-[10.5px] font-semibold opacity-65">项没完成</span>
                    {overdue > 0 && <span className="sully-widget-meta block text-[10.5px] font-bold" style={{ color: accent }}>{overdue} 项过期</span>}
                </span>
                {list}
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col gap-1 p-3.5">
            <WidgetAppHeader app={AppID.Schedule} title="待办"
                right={tasks && tasks.length > 0 && <span className="sully-widget-value shrink-0 text-[11.5px] font-bold tabular-nums opacity-65">{tasks.length}</span>} />
            {list}
        </WidgetCard>
    );
};

export default TaskListWidget;
