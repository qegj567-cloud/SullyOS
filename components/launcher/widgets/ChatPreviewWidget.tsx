/**
 * 最近消息：某个角色的末条私聊消息。2×2 头像和名字在上、消息在下；4×2 头像在左、名字和消息在右。
 * 没有消息时显示角色简介，简介也没有就给一句占位。点击进这个角色的聊天。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAvatar, WidgetCard, WidgetPlaceholder } from '../WidgetCard';
import { useLastChatMessage, useOpenCharacterChat, useWidgetCharacter, useWidgetUnread } from '../widgetData';
import { formatWidgetMessageTime } from '../../../utils/launcherWidgetData';

const KIND = 'chatPreview';

const ChatPreviewWidget: React.FC<LauncherWidgetProps> = ({ size, config, editing, staticPreview }) => {
    const { openApp } = useOS();
    const char = useWidgetCharacter(config);
    const openChat = useOpenCharacterChat();
    const unread = useWidgetUnread(char?.id, staticPreview);
    const last = useLastChatMessage(char?.id, staticPreview);

    if (!char) {
        return (
            <WidgetCard kind={KIND} size={size} label="还没有角色，去创建" editing={editing} onClick={() => openApp(AppID.Character)}
                className="flex flex-col items-center justify-center gap-2 p-4 text-center">
                <WidgetAvatar char={null} className="w-10 h-10 text-base" />
                <WidgetPlaceholder>还没有角色</WidgetPlaceholder>
            </WidgetCard>
        );
    }

    const time = last ? formatWidgetMessageTime(last.timestamp) : '';
    const body = last
        ? <span className="sully-widget-text">{last.text}</span>
        : last === null
            ? char.description?.trim()
                ? <span className="sully-widget-text opacity-75">{char.description.trim()}</span>
                : <WidgetPlaceholder className="!text-[12px]">还没有聊过，点一下打个招呼</WidgetPlaceholder>
            : null;
    const label = `和${char.name}聊天${unread > 0 ? `，${unread} 条未读` : ''}`;
    const nameRow = (
        <span className="sully-widget-header flex items-center gap-1.5 min-w-0">
            <span className="sully-widget-title flex-1 min-w-0 truncate text-[14px] font-bold">{char.name}</span>
            {time && <span className="sully-widget-time shrink-0 text-[10px] font-medium opacity-60 tabular-nums">{time}</span>}
        </span>
    );

    if (size.w >= 4) {
        return (
            <WidgetCard kind={KIND} size={size} label={label} editing={editing} onClick={() => openChat(char.id)}
                className="flex items-center gap-3.5 p-4">
                <WidgetAvatar char={char} className="w-[4.25rem] h-[4.25rem] text-2xl" rounded="rounded-2xl" unread={unread} />
                <span className="flex-1 min-w-0 self-stretch flex flex-col justify-center gap-1.5">
                    {nameRow}
                    <span className="text-[12.5px] leading-relaxed line-clamp-3 break-words">{body}</span>
                </span>
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} label={label} editing={editing} onClick={() => openChat(char.id)}
            className="flex flex-col gap-2 p-3.5">
            <span className="flex items-center gap-2 min-w-0">
                <WidgetAvatar char={char} className="w-9 h-9 text-sm" unread={unread} />
                <span className="flex-1 min-w-0">{nameRow}</span>
            </span>
            <span className="flex-1 min-h-0 text-[12px] leading-relaxed line-clamp-4 break-words">{body}</span>
        </WidgetCard>
    );
};

export default ChatPreviewWidget;
