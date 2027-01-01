/**
 * 群聊最新：某个群里的最后一条消息。设置里指定的群还在就用它，否则第一个群。
 * 2×1 群名一行、消息一行；2×2 抬头是群名，下面是谁说的和消息；4×2 群头像在左。
 * 群消息不改 lastMsgTimestamp，挂载和窗口回到前台时读。点击直接进这个群。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetAvatar, WidgetCard, WidgetPlaceholder } from '../WidgetCard';
import { useGroupLatest, useOpenWidgetShortcut } from '../widgetData/social';
import { PREVIEW_GROUP, resolveWidgetGroup } from '../../../utils/launcherWidgetData/social';
import { formatWidgetMessageTime } from '../../../utils/launcherWidgetData';

const KIND = 'groupLatest';

const GroupLatestWidget: React.FC<LauncherWidgetProps> = ({ size, config, editing, staticPreview }) => {
    const { groups, openApp } = useOS();
    const openShortcut = useOpenWidgetShortcut();
    const resolved = resolveWidgetGroup(groups, config.groupId);
    const group = staticPreview ? { id: 'preview', name: PREVIEW_GROUP.name, avatar: '' } : resolved;
    const last = useGroupLatest(group?.id, staticPreview);

    if (!group) {
        return (
            <WidgetCard kind={KIND} size={size} label="暂无群聊，点击创建" editing={editing} onClick={() => openApp(AppID.GroupChat)}
                className={`flex flex-col justify-center gap-1.5 ${size.h < 2 ? 'px-3.5' : 'p-3.5'}`}>
                <WidgetAppHeader app={AppID.GroupChat} />
                <WidgetPlaceholder>暂无群聊</WidgetPlaceholder>
            </WidgetCard>
        );
    }

    const open = () => openShortcut({ appId: AppID.GroupChat, resourceId: group.id });
    const time = last ? formatWidgetMessageTime(last.timestamp) : '';
    const timeNode = time ? <span className="sully-widget-time shrink-0 text-[10px] font-medium opacity-60 tabular-nums">{time}</span> : undefined;
    const avatar = { name: group.name, avatar: group.avatar || '' };
    const message = (clamp: string) => last === null
        ? <WidgetPlaceholder>群聊暂无消息</WidgetPlaceholder>
        : last ? (
            <span className={`sully-widget-text text-[12px] leading-relaxed break-words ${clamp}`}>
                {last.sender && <span className="font-bold">{last.sender}：</span>}{last.text}
            </span>
        ) : null;

    if (size.h < 2) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col justify-center gap-1 px-3.5">
                <WidgetAppHeader app={AppID.GroupChat} title={group.name} right={timeNode} />
                {message('line-clamp-1 !leading-snug')}
            </WidgetCard>
        );
    }

    if (size.w >= 4) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col gap-2 p-3.5">
                <WidgetAppHeader app={AppID.GroupChat} right={timeNode} />
                <span className="flex-1 min-h-0 flex items-center gap-3.5">
                    <WidgetAvatar char={avatar} className="w-14 h-14 text-xl" rounded="rounded-2xl" />
                    <span className="flex-1 min-w-0 flex flex-col gap-1">
                        <span className="sully-widget-title block text-[14px] font-bold truncate">{group.name}</span>
                        {message('line-clamp-2')}
                    </span>
                </span>
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col gap-2 p-3.5">
            <WidgetAppHeader app={AppID.GroupChat} title={group.name} right={timeNode} />
            <span className="flex-1 min-h-0">{message('line-clamp-4')}</span>
        </WidgetCard>
    );
};

export default GroupLatestWidget;
