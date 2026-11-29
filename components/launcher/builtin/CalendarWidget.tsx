import React, { useEffect, useState } from 'react';
import { useOS } from '../../../context/OSContext';
import TimeContractCalendar from '../../schedule/TimeContractCalendar';
import { resolveTimeContractTheme } from '../../../utils/timeContract';
import { DB } from '../../../utils/db';
import type { Anniversary, Task } from '../../../types';
import { useLauncherLook, type LauncherWidgetProps } from '../widgetTypes';

/** 时光契约月历：纪念日和待办，时光契约里改了数据或窗口回到前台时重读。静态预览里不读库，显示空月历。 */
export const CalendarWidget = ({ staticPreview }: LauncherWidgetProps) => {
    const { theme, characters, isDataLoaded, openApp } = useOS();
    const { contentColor, acnh, paper } = useLauncherLook();
    const [anniversaries, setAnniversaries] = useState<Anniversary[]>([]);
    const [tasks, setTasks] = useState<Task[]>([]);

    useEffect(() => {
        if (!isDataLoaded || staticPreview) return;
        let cancelled = false;
        const refresh = async () => {
            try {
                const [events, allTasks] = await Promise.all([DB.getAllAnniversaries(), DB.getAllTasks()]);
                if (!cancelled) { setAnniversaries(events); setTasks(allTasks); }
            } catch (error) { console.warn('Time contract calendar could not load', error); }
        };
        void refresh();
        window.addEventListener('time-contract-changed', refresh);
        window.addEventListener('focus', refresh);
        return () => { cancelled = true; window.removeEventListener('time-contract-changed', refresh); window.removeEventListener('focus', refresh); };
    }, [isDataLoaded, staticPreview]);

    return (
        <TimeContractCalendar
            contentColor={contentColor}
            openApp={openApp}
            anniversaries={anniversaries}
            tasks={tasks}
            mode={resolveTimeContractTheme(theme.scheduleAppTheme)}
            characters={characters}
            acnh={acnh}
            paper={paper}
        />
    );
};
