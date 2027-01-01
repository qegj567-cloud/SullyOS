/**
 * 问 Sully：一点就进使用帮助的咨询台（Sully-11）。
 * 1×1 跟旁边的 App 图标长一个样（3.5rem 的图标 + 下面一行名字）；2×1 是一张卡片，标题加一句固定的副标题。
 * 打开方式和聊天里的转接卡一样：先挂上咨询台的入口参数，再开使用帮助。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAvatar, WidgetCard, useWidgetLook } from '../WidgetCard';
import { appShortcutLaunch } from '../../../utils/appShortcutLaunch';
import { SULLY_HELP_DESK_AVATAR, SULLY_HELP_DESK_ID } from '../../../utils/sullyIdentity';
import { trackEvent } from '../../../utils/analytics';

const KIND = 'askSully';
const SULLY = { name: 'Sully', avatar: SULLY_HELP_DESK_AVATAR };

/** 和 AppIcon（size md）的图标名同一套字号 */
const LABEL_CLASS = {
    paper: 'text-[10px] tracking-[0.08em] font-semibold opacity-75',
    acnh: 'text-[10.5px] tracking-wide font-bold',
    glass: 'text-[10px] tracking-widest font-bold opacity-80 text-shadow-md',
    reduced: 'text-[10px] tracking-widest font-bold opacity-80 text-shadow-md',
};

const AskSullyWidget: React.FC<LauncherWidgetProps> = ({ size, editing }) => {
    const { openApp } = useOS();
    const { look } = useWidgetLook();
    const open = () => {
        trackEvent('打开 Sully-11', { 入口: '桌面组件' });
        appShortcutLaunch.request({ appId: AppID.FAQ, entryId: SULLY_HELP_DESK_ID });
        openApp(AppID.FAQ);
    };

    if (size.w < 2) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} bare
                className="flex flex-col items-center gap-1.5 pt-[calc((100cqh-3.5rem)/2)]">
                <WidgetAvatar char={SULLY} className="w-[3.5rem] h-[3.5rem] text-xl" rounded="rounded-[1.125rem]" />
                <span className={`sully-widget-title shrink-0 block max-w-[calc(100%+1.5rem)] truncate ${LABEL_CLASS[look]}`}>问 Sully</span>
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex items-center gap-3 px-3">
            <WidgetAvatar char={SULLY} className="w-10 h-10 text-base" rounded="rounded-2xl" />
            <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                <span className="sully-widget-title block text-[14px] font-bold truncate">问 Sully</span>
                <span className="sully-widget-text block text-[11px] leading-snug opacity-75 truncate">功能使用与报错排查</span>
            </span>
        </WidgetCard>
    );
};

export default AskSullyWidget;
