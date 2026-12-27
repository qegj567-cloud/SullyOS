import React from 'react';
import GenerationStatus from '../components/os/GenerationStatus';
import {useGeneration} from '../hooks/useGeneration';

export const HOME_REFRESH_KEY = 'friendfeed:refresh';
export const commentsKey = (postId: string) => `friendfeed:comments:${postId}`;
export const replyKey = (postId: string) => `friendfeed:reply:${postId}`;

/** 哔哔里一项生成的状态：生成中可停，失败写明原因并可重试；空闲时不占位。label 用来显示随进度变化的说明。 */
export default function FriendFeedGeneration({genKey, onRetry, lead, label}: {genKey: string; onRetry: () => void; lead?: string; label?: string}) {
    const generation = useGeneration(genKey);
    if (!generation.running && !generation.failure) return null;
    // ff-system-ui：不套哔哔主题对按钮的样式重置
    return <div className="ff-system-ui" style={{margin: '8px 14px'}} onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
        <GenerationStatus generation={generation.running && label ? {...generation, label} : generation} onRetry={onRetry} layout="inline" text={{lead}}/>
    </div>;
}
