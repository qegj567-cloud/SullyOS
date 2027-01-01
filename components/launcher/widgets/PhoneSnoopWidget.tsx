/**
 * TA 的手机动态：查手机里翻到的最新几条记录（聊天、购物、朋友圈……）。2×2 两条；4×2 三条，抬头右边带通讯录人数。
 * 记录就在角色数据里，生成完角色更新了组件就跟着变。还没翻过手机时给一句占位。点击进这个角色的手机。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetAvatar, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { useWidgetCharacter } from '../widgetData';
import { useOpenWidgetShortcut } from '../widgetData/social';
import { PREVIEW_PHONE_CONTACTS, PREVIEW_PHONE_RECORDS, latestPhoneRecords, phoneRecordTypeLabel } from '../../../utils/launcherWidgetData/social';
import { formatWidgetMessageTime } from '../../../utils/launcherWidgetData';

const KIND = 'phoneSnoop';

const PhoneSnoopWidget: React.FC<LauncherWidgetProps> = ({ size, config, editing, staticPreview }) => {
    const { openApp } = useOS();
    const char = useWidgetCharacter(config);
    const openShortcut = useOpenWidgetShortcut();
    const accent = useWidgetAccent(AppID.CheckPhone);

    if (!char) {
        return (
            <WidgetCard kind={KIND} size={size} label="暂无角色，点击创建" editing={editing} onClick={() => openApp(AppID.Character)}
                className="flex flex-col items-center justify-center gap-2 p-4 text-center">
                <WidgetAvatar char={null} className="w-10 h-10 text-base" />
                <WidgetPlaceholder>暂无角色</WidgetPlaceholder>
            </WidgetCard>
        );
    }

    const wide = size.w >= 4;
    const records = latestPhoneRecords(staticPreview ? PREVIEW_PHONE_RECORDS : char.phoneState?.records, wide ? 3 : 2);
    const contacts = staticPreview ? PREVIEW_PHONE_CONTACTS : char.phoneState?.contacts?.length || 0;

    return (
        <WidgetCard kind={KIND} size={size} editing={editing}
            onClick={() => openShortcut({ appId: AppID.CheckPhone, characterId: char.id })}
            className="flex flex-col gap-1.5 p-3.5">
            <WidgetAppHeader app={AppID.CheckPhone} title={`${char.name} 的手机`}
                right={wide && contacts > 0 ? <span className="sully-widget-meta shrink-0 text-[10px] font-semibold opacity-60 tabular-nums">通讯录 {contacts} 人</span> : undefined} />
            {records.length ? (
                <span className="flex-1 min-h-0 flex flex-col justify-center">
                    {records.map(record => {
                        const type = phoneRecordTypeLabel(record.type);
                        const time = formatWidgetMessageTime(record.timestamp);
                        return (
                            <span key={record.id} className={`sully-widget-row flex flex-col min-w-0 ${wide ? 'py-0.5' : 'py-1'} leading-tight border-t first:border-t-0`}
                                style={{ borderColor: 'color-mix(in srgb, currentColor 14%, transparent)' }}>
                                <span className="flex items-baseline gap-1.5 min-w-0">
                                    {type && <span className="sully-widget-label shrink-0 text-[10px] font-bold" style={{ color: accent }}>{type}</span>}
                                    <span className="sully-widget-title flex-1 min-w-0 truncate text-[12px] font-semibold">{record.title}</span>
                                    {wide && time && <span className="sully-widget-time shrink-0 text-[10px] opacity-60 tabular-nums">{time}</span>}
                                </span>
                                <span className="sully-widget-text block text-[11px] opacity-65 truncate">{record.detail}</span>
                            </span>
                        );
                    })}
                </span>
            ) : (
                <span className="flex-1 flex items-center">
                    <WidgetPlaceholder>尚未查看过 TA 的手机</WidgetPlaceholder>
                </span>
            )}
        </WidgetCard>
    );
};

export default PhoneSnoopWidget;
