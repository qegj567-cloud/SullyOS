/**
 * TA 的今日待办：角色在小小窝里给自己列的今天（角色时区，凌晨 6 点前算前一天）的待办，勾没勾用文本里的 ✓ / ○ 表示。
 * 列表要用户当天进过小屋才会生成，没有就显示空状态。2×2 抬头加 4 条；4×2 左边头像和完成数，右边 4 条。点击切到这个角色打开小小窝。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetAvatar, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { useWidgetCharacter } from '../widgetData';
import { useOpenCharacterApp, useRoomTodo } from '../widgetData/life';
import type { WidgetRoomTodoItem } from '../../../utils/launcherWidgetData/life';

const KIND = 'roomTodo';

// 勾没勾只写成文本里的 ✓ / ○，样式两种状态共用一份：勾选状态算用户数据，不进 class / style（自定义 CSS 能用属性选择器探到）
const TodoRow = ({ item, accent }: { item: WidgetRoomTodoItem; accent?: string }) => (
    <span className="sully-widget-row flex items-center gap-2 min-w-0">
        <span className="shrink-0 w-3.5 text-center text-[12px] font-bold leading-none" style={{ color: accent }}>{item.done ? '✓' : '○'}</span>
        <span className="sully-widget-text flex-1 min-w-0 truncate text-[12px] font-medium">{item.text}</span>
    </span>
);

const RoomTodoWidget: React.FC<LauncherWidgetProps> = ({ size, config, editing, staticPreview }) => {
    const { openApp } = useOS();
    const char = useWidgetCharacter(config);
    const openCharApp = useOpenCharacterApp();
    const accent = useWidgetAccent(AppID.Room);
    const items = useRoomTodo(char, staticPreview);
    const wide = size.w >= 4;

    if (!char) {
        return (
            <WidgetCard kind={KIND} size={size} label="还没有角色，去创建" editing={editing} onClick={() => openApp(AppID.Character)}
                className="flex flex-col items-center justify-center gap-2 p-4 text-center">
                <WidgetAvatar char={null} className="w-10 h-10 text-base" />
                <WidgetPlaceholder>还没有角色</WidgetPlaceholder>
            </WidgetCard>
        );
    }

    const done = items?.filter(item => item.done).length || 0;
    const open = () => openCharApp(char.id, AppID.Room);
    const list = items === null
        ? <WidgetPlaceholder>TA 今天还没列待办</WidgetPlaceholder>
        : items && <span className="flex-1 min-w-0 min-h-0 flex flex-col justify-center gap-1.5">{items.slice(0, 4).map((item, index) => <TodoRow key={index} item={item} accent={accent} />)}</span>;
    const progress = items && <span className="sully-widget-value shrink-0 text-[11px] font-bold tabular-nums opacity-65">{done}/{items.length}</span>;

    if (wide) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex gap-4 p-3.5">
                <span className="shrink-0 w-[30%] flex flex-col">
                    <WidgetAppHeader app={AppID.Room} title="今日待办" />
                    <span className="flex-1" />
                    <WidgetAvatar char={char} className="w-10 h-10 text-base" />
                    <span className="sully-widget-title block mt-1.5 truncate text-[13px] font-bold">{char.name}</span>
                    {items && <span className="sully-widget-meta block text-[10.5px] font-semibold opacity-65 tabular-nums">完成 {done}/{items.length}</span>}
                </span>
                {list}
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col gap-1.5 p-3.5">
            <WidgetAppHeader app={AppID.Room} title={`${char.name} 的待办`} right={progress} />
            {list}
        </WidgetCard>
    );
};

export default RoomTodoWidget;
