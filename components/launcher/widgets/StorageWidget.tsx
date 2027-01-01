/**
 * 存储空间：浏览器估算的本机用量和上限、有没有拿到持久化许可（iOS 包换成自动备份的状态）。只问 navigator.storage.estimate，不逐表统计（那个要几秒）。
 * 2×1 是横条，2×2 是圆环。浏览器不给用量时显示「这台设备读不到」。窗口回到前台时重读。点击直达设置的「使用情况」页（存储用量在页面下半）。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import { requestSettingsFocus } from '../../../utils/settingsNavigation';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetCard, WidgetPlaceholder, useWidgetAccent, useWidgetLook } from '../WidgetCard';
import { useStorageView } from '../widgetData/extra';
import { WidgetMeter } from '../WidgetMeter';
import { isAutoBackupSupported } from '../../../utils/autoBackup';
import { autoBackupStatusText, readAutoBackupState } from '../../../utils/autoBackupState';

const KIND = 'storage';

const StorageWidget: React.FC<LauncherWidgetProps> = ({ size, editing, staticPreview }) => {
    const { openApp } = useOS();
    const { color } = useWidgetLook();
    const accent = useWidgetAccent(AppID.Settings) || color;
    const view = useStorageView(staticPreview);
    const open = () => { requestSettingsFocus('usage'); openApp(AppID.Settings); };
    const compact = size.h < 2;
    const header = <WidgetAppHeader app={AppID.Settings} title="存储空间"
        right={compact && view?.percentText ? <span className="sully-widget-value shrink-0 text-[12px] font-bold tabular-nums">{view.percentText}</span> : undefined} />;

    if (view === null) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className={`flex flex-col gap-1.5 ${compact ? 'justify-center px-3.5' : 'p-3.5'}`}>
                {header}
                <WidgetPlaceholder>此设备无法读取</WidgetPlaceholder>
            </WidgetCard>
        );
    }

    // 还在读的时候字先淡着，免得「—」闪一下当成真的
    const fade = view ? undefined : 0.35;
    const usedLine = (
        <span className="sully-widget-row flex items-baseline gap-1 min-w-0 tabular-nums" style={{ opacity: fade }}>
            <span className="sully-widget-value text-[13px] font-bold truncate">{view?.used ?? '—'}</span>
            {view?.quota && <span className="sully-widget-label shrink-0 text-[10.5px] font-semibold opacity-65">/ {view.quota}</span>}
        </span>
    );
    // iOS 包里网页内核拿不到持久化许可，这一行换成自动备份的状态（docs/auto-backup.md）
    const persistedText = isAutoBackupSupported() ? (view ? autoBackupStatusText(readAutoBackupState()) : '')
        : view?.persisted === true ? '已获得持久化许可' : view?.persisted === false ? '未获得持久化许可' : '';

    if (compact) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col justify-center gap-1.5 px-3.5 leading-tight">
                {header}
                <WidgetMeter shape="bar" fraction={view?.fraction ?? null} color={accent} trackColor={color} staticPreview={staticPreview} className="w-full h-1.5" />
                {usedLine}
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col gap-1 p-3.5">
            {header}
            <span className="relative flex-1 min-h-0 flex items-center justify-center my-0.5">
                <WidgetMeter shape="ring" fraction={view?.fraction ?? null} color={accent} trackColor={color} staticPreview={staticPreview} className="h-full aspect-square max-w-full" />
                <span className="sully-widget-value absolute inset-0 flex items-center justify-center text-[17px] font-bold tabular-nums" style={{ opacity: fade }}>
                    {view?.percentText ?? ''}
                </span>
            </span>
            {usedLine}
            {persistedText && <span className="sully-widget-meta block text-[10px] opacity-60 truncate">{persistedText}</span>}
        </WidgetCard>
    );
};

export default StorageWidget;
