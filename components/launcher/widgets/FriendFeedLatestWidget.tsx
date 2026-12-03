/**
 * 哔哔新动态：好友圈最新的几条动态，抬头右边是给你的回复里还没看的条数。
 * 2×2 一条，4×2 两条，4×4 四条；每条是作者、时间、摘录，有本机图片时带第一张的小图（远程图片不显示，桌面不联网）。
 * 点击打开哔哔。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetBadge, WidgetCard, WidgetPlaceholder } from '../WidgetCard';
import { useFriendFeedDigest } from '../widgetData/archive';
import { formatWidgetMessageTime } from '../../../utils/launcherWidgetData';
import { friendFeedPostsForSize, type FriendFeedWidgetPost } from '../../../utils/launcherWidgetData/archive';
import TokenImg from '../../os/TokenImg';

const KIND = 'friendFeedLatest';
const DIVIDER: React.CSSProperties = { borderColor: 'color-mix(in srgb, currentColor 14%, transparent)' };

function PostRow({ post, lines, thumb }: { post: FriendFeedWidgetPost; lines: string; thumb: string }) {
    return (
        <span className="sully-widget-row flex gap-2.5 min-w-0 min-h-0">
            <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                <span className="flex items-baseline gap-1.5 min-w-0">
                    <span className="sully-widget-title flex-1 min-w-0 truncate text-[12px] font-bold">{post.author}</span>
                    <span className="sully-widget-time shrink-0 text-[10px] font-medium opacity-60 tabular-nums">{formatWidgetMessageTime(post.createdAt)}</span>
                </span>
                <span className={`sully-widget-text text-[12px] leading-snug break-words opacity-90 ${lines}`}>{post.text}</span>
            </span>
            {post.image && (
                <span className={`shrink-0 overflow-hidden rounded-xl ${thumb}`} style={{ background: 'color-mix(in srgb, currentColor 10%, transparent)' }}>
                    <TokenImg value={post.image} alt="" className="w-full h-full object-cover" loading="lazy" draggable={false} />
                </span>
            )}
        </span>
    );
}

const FriendFeedLatestWidget: React.FC<LauncherWidgetProps> = ({ size, editing, staticPreview }) => {
    const { openApp } = useOS();
    const digest = useFriendFeedDigest(staticPreview);
    const open = () => openApp(AppID.FriendFeed);
    const header = <WidgetAppHeader app={AppID.FriendFeed} title="新动态" right={<WidgetBadge count={digest?.unread ?? 0} />} />;
    const posts = digest?.posts.slice(0, friendFeedPostsForSize(size.w, size.h)) ?? [];

    if (!posts.length) {
        return (
            <WidgetCard kind={KIND} size={size} label="哔哔新动态" editing={editing} onClick={open}
                className="flex flex-col gap-2 p-3.5">
                {header}
                {digest && <WidgetPlaceholder className="flex-1 flex items-center">还没有动态，去哔哔看看</WidgetPlaceholder>}
            </WidgetCard>
        );
    }

    // 2×2 只有一条，摘录多给几行、图放大一点；多条时每条两行
    const single = posts.length === 1 && size.w < 4;
    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open}
            className="flex flex-col gap-2 p-3.5">
            {header}
            <span className="flex-1 min-h-0 flex flex-col justify-start">
                {posts.map((post, index) => (
                    <span key={index} className={`block ${index ? 'pt-2 mt-2 border-t' : ''}`} style={index ? DIVIDER : undefined}>
                        <PostRow post={post} lines={single ? (post.image ? 'line-clamp-3' : 'line-clamp-4') : size.h >= 4 ? 'line-clamp-2' : 'line-clamp-1'}
                            thumb={single ? 'w-12 h-12' : 'w-10 h-10'} />
                    </span>
                ))}
            </span>
        </WidgetCard>
    );
};

export default FriendFeedLatestWidget;
