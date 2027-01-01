/**
 * 聊天快捷入口：点一下直接进某个角色的聊天。
 * 1×1 跟旁边的 App 图标长一个样（3.5rem 的头像 + 下面一行名字）；2×1 是头像 + 名字 + 未读数或末条消息。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAvatar, WidgetCard, WidgetPlaceholder, useWidgetLook } from '../WidgetCard';
import { useLastChatMessage, useOpenCharacterChat, useWidgetCharacter, useWidgetUnread } from '../widgetData';

const KIND = 'chatShortcut';

/** 和 AppIcon（size md）的图标名同一套字号 */
const LABEL_CLASS = {
    paper: 'text-[10px] tracking-[0.08em] font-semibold opacity-75',
    acnh: 'text-[10.5px] tracking-wide font-bold',
    glass: 'text-[10px] tracking-widest font-bold opacity-80 text-shadow-md',
    reduced: 'text-[10px] tracking-widest font-bold opacity-80 text-shadow-md',
};

const ChatShortcutWidget: React.FC<LauncherWidgetProps> = ({ size, config, editing, staticPreview }) => {
    const { openApp } = useOS();
    const { look } = useWidgetLook();
    const char = useWidgetCharacter(config);
    const openChat = useOpenCharacterChat();
    const unread = useWidgetUnread(char?.id, staticPreview);
    const wide = size.w >= 2;
    // 1×1 用不到消息，不读
    const last = useLastChatMessage(wide ? char?.id : undefined, staticPreview);

    // 有角色时卡片上的名字和角标就是读屏名字；未读数不进属性（见 WidgetCard 的 label）
    const label = char ? undefined : '暂无角色，点击创建';
    const onClick = () => { if (char) openChat(char.id); else openApp(AppID.Character); };

    if (!wide) {
        return (
            <WidgetCard kind={KIND} size={size} label={label} editing={editing} onClick={onClick} bare
                className="flex flex-col items-center gap-1.5 pt-[calc((100cqh-3.5rem)/2)]">
                <WidgetAvatar char={char} className="w-[3.5rem] h-[3.5rem] text-xl" unread={unread} />
                <span className={`sully-widget-title shrink-0 block max-w-[calc(100%+1.5rem)] truncate ${LABEL_CLASS[look]}`}>
                    {char?.name || '暂无角色'}
                </span>
            </WidgetCard>
        );
    }

    const summary = unread > 0
        ? `${unread} 条未读`
        : last ? last.text : last === null ? '暂无聊天，点击打招呼' : '';
    return (
        <WidgetCard kind={KIND} size={size} label={label} editing={editing} onClick={onClick}
            className="flex items-center gap-3 px-3">
            <WidgetAvatar char={char} className="w-10 h-10 text-base" unread={unread} />
            <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                {char ? (
                    <>
                        <span className="sully-widget-title block text-[14px] font-bold truncate">{char.name}</span>
                        <span className={`sully-widget-text block text-[11px] leading-snug truncate ${unread > 0 ? 'font-bold' : 'opacity-75'}`}>{summary}</span>
                    </>
                ) : <WidgetPlaceholder>暂无角色</WidgetPlaceholder>}
            </span>
        </WidgetCard>
    );
};

export default ChatShortcutWidget;
