/**
 * 我的名片：档案里你自己的头像、名字和简介。2×1 头像在左、名字和简介在右；2×2 抬头下面是大头像、名字和两行简介。
 * 点击打开档案。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetAvatar, WidgetCard, WidgetPlaceholder } from '../WidgetCard';
import { PREVIEW_USER_CARD } from '../../../utils/launcherWidgetData/social';

const KIND = 'userCard';

const UserCardWidget: React.FC<LauncherWidgetProps> = ({ size, editing, staticPreview }) => {
    const { openApp, userProfile } = useOS();
    const user = staticPreview ? PREVIEW_USER_CARD : { name: userProfile?.name || '', avatar: userProfile?.avatar || '', bio: userProfile?.bio || '' };
    const name = user.name.trim() || '还没有名字';
    const bio = (clamp: string) => user.bio.trim()
        ? <span className={`sully-widget-text block max-w-full text-[11.5px] leading-snug opacity-75 break-words ${clamp}`}>{user.bio.trim()}</span>
        : <WidgetPlaceholder className={clamp}>还没有写简介</WidgetPlaceholder>;
    const open = () => openApp(AppID.User);

    if (size.h < 2) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex items-center gap-2.5 px-3.5">
                <WidgetAvatar char={user} className="w-10 h-10 text-base" />
                <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                    <span className="sully-widget-title block text-[13px] font-bold truncate">{name}</span>
                    {bio('truncate')}
                </span>
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col gap-2 p-3.5">
            <WidgetAppHeader app={AppID.User} title="我的名片" />
            <span className="flex-1 min-h-0 flex flex-col items-center justify-center gap-1.5 text-center">
                <WidgetAvatar char={user} className="w-14 h-14 text-xl" />
                <span className="sully-widget-title block max-w-full text-[14px] font-bold truncate">{name}</span>
                {bio('line-clamp-2')}
            </span>
        </WidgetCard>
    );
};

export default UserCardWidget;
