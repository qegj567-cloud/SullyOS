import React, { useContext, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useOS } from '../../../context/OSContext';
import { ScheduleHomeWidget, ScheduleFullscreenViewer } from '../../schedule/ScheduleHomeWidget';
import { CONTRACT_APPOINTMENTS_CHANGED } from '../../../utils/contractAppointments';
import { getDailyScheduleForChar } from '../../../utils/dailySchedule';
import { useLocalDateKey } from '../../../hooks/useLocalDateKey';
import { resolveCharTimeZone } from '../../../utils/timezone';
import { trackEvent } from '../../../utils/analytics';
import type { DailySchedule } from '../../../types';
import { useLauncherLook, type LauncherWidgetProps } from '../widgetTypes';
import { LauncherOverlayContext } from './overlayHost';

/**
 * 今日日程卡，点开是全屏日程面板，面板里可以临时切换看别的角色。
 * 显示谁：面板里临时切到的角色 > config.charId 指定的角色 > 当前角色。
 * 指定了角色的卡，关掉面板就回到指定的角色；没指定的卡，面板里切到的角色一直保留到桌面重新挂载。
 */
export const ScheduleWidget = ({ config, editing }: LauncherWidgetProps) => {
    const { characters, activeCharacterId, isDataLoaded } = useOS();
    const { contentColor, acnh, paper, board } = useLauncherLook();
    const overlayHost = useContext(LauncherOverlayContext);
    const [scheduleData, setScheduleData] = useState<DailySchedule | null>(null);
    const [viewerCharId, setViewerCharId] = useState<string | null>(null);
    const [viewerOpen, setViewerOpen] = useState(false);
    const pinnedId = config.charId && characters.some(c => c.id === config.charId) ? config.charId : null;

    const scheduleChar = useMemo(() => {
        if (!characters || characters.length === 0) return null;
        const preferred = viewerCharId || pinnedId || activeCharacterId;
        return characters.find(c => c.id === preferred) || characters[0];
    }, [characters, viewerCharId, pinnedId, activeCharacterId]);
    const scheduleDateKey = useLocalDateKey(resolveCharTimeZone(scheduleChar));

    useEffect(() => {
        if (!scheduleChar || !isDataLoaded) return;
        let readVersion = 0;
        const load = () => {
            const version = ++readVersion;
            void getDailyScheduleForChar(scheduleChar).then(s => { if (readVersion === version) setScheduleData(s); }).catch(() => {});
        };
        load();
        window.addEventListener(CONTRACT_APPOINTMENTS_CHANGED, load);
        return () => { readVersion++; window.removeEventListener(CONTRACT_APPOINTMENTS_CHANGED, load); };
    }, [scheduleChar, isDataLoaded, scheduleDateKey]);

    return (
        <>
            {scheduleChar ? (
                <ScheduleHomeWidget
                    board={board}
                    schedule={scheduleData}
                    character={scheduleChar}
                    contentColor={contentColor}
                    onOpen={() => { if (editing) return; setViewerOpen(true); trackEvent('打开角色日程面板'); }}
                    acnh={acnh}
                    paper={paper}
                />
            ) : editing ? (
                // 没有角色时不渲染内容，格子照样占着；整理模式下给个虚线占位好让人能拖
                <div className="launcher-widget-placeholder" style={{ color: contentColor }}>日程</div>
            ) : null}
            {overlayHost && createPortal(
                <ScheduleFullscreenViewer
                    open={viewerOpen}
                    onClose={() => {
                        setViewerOpen(false);
                        if (pinnedId) setViewerCharId(null);
                    }}
                    characters={characters}
                    activeCharId={scheduleChar?.id || null}
                    onSwitchCharacter={(id) => setViewerCharId(id)}
                    schedule={scheduleData}
                    activeCharacter={scheduleChar}
                />,
                overlayHost,
            )}
        </>
    );
};
