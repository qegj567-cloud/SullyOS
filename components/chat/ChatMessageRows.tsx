import React, { memo, useMemo } from 'react';
import type { Message } from '../../types';
import type { ChatSendProgress } from '../../utils/chatSendProgress';
import { computeTimeSegmentStarts, startsNewMessageGroup } from '../../utils/chatMessageGrouping';
import { formatAmsgToolTrace } from '../../utils/amsgToolTrace';
import { ChatImageGroup } from './ChatImage';
import MessageItem from './MessageItem';

type ItemProps = React.ComponentProps<typeof MessageItem>;
type Props = Omit<ItemProps,
    'msg' | 'locationPinCharId' | 'isFirstInGroup' | 'isLastInGroup' | 'isLatestMessage'
    | 'isSelected' | 'isThinkingSelected' | 'isShowingTarget' | 'voiceData' | 'voiceLoading'
    | 'isVoicePlaying' | 'startsTimeSegment' | 'startsDay' | 'toolTrace' | 'suppressEntranceAnimation' | 'sendPhase'
> & {
    messages: Message[];
    charId: string;
    hideToolTrace: boolean;
    locationMessageId?: number;
    flashMsgId: number | null;
    animatingIds: ReadonlySet<number>;
    setAnimatingIds: React.Dispatch<React.SetStateAction<Set<number>>>;
    handoverIds: ReadonlySet<number>;
    selectedMsgIds: ReadonlySet<number>;
    selectedThinkingMsgIds: ReadonlySet<number>;
    showingTargetIds: ReadonlySet<number>;
    voiceDataMap: Readonly<Record<number, ItemProps['voiceData']>>;
    voiceLoadingIds: ReadonlySet<number>;
    playingMsgId: number | null;
    sendProgress: ChatSendProgress | null;
};

// 输入框和流式预览由 Chat 单独更新。正式列表只接收影响行内容的 props，
// 避免每次输入、每个流式片段都重做分组并创建整窗 JSX。保留原有滚动容器的直接子节点。
export default memo(function ChatMessageRows({
    messages, charId, hideToolTrace, locationMessageId, flashMsgId, animatingIds, setAnimatingIds, handoverIds,
    selectedMsgIds, selectedThinkingMsgIds, showingTargetIds, voiceDataMap, voiceLoadingIds,
    playingMsgId, sendProgress, translationEnabled, ...shared
}: Props) {
    const segmentByDay = shared.timestampPosition === 'below_avatar';
    const timeSegmentStarts = useMemo(() => computeTimeSegmentStarts(messages, segmentByDay), [messages, segmentByDay]);
    const dayStarts = useMemo(() => computeTimeSegmentStarts(messages, true), [messages]);

    return <ChatImageGroup messages={messages}>{messages.map((m, i) => {
        const prevMessage = i > 0 ? messages[i - 1] : null;
        const nextMessage = i < messages.length - 1 ? messages[i + 1] : null;
        const breaksWithPrevious = startsNewMessageGroup(prevMessage, m);
        const breaksWithNext = !nextMessage || startsNewMessageGroup(m, nextMessage);
        const suppressEntranceAnimation = handoverIds.has(m.id);
        // 这一轮在云端跑过哪些工具（即时对话才有，worker 挂在最后一条推送上）。
        // 一条推送拆出的每条气泡都继承了同一份（metadata 是整份往下铺的，见
        // activeMsgRuntime 的 mcdInheritMeta），所以只在这条推送的最后一条底下画，
        // 不然一句回复底下能排出三行一模一样的字。
        // 多选状态下不画：跟旁边那两块浮层一样，让位给选择框。
        const toolTraceText = shared.selectionMode || hideToolTrace
            ? '' : formatAmsgToolTrace((m.metadata as any)?.amsgToolTrace);
        const pushMessageId = (m.metadata as any)?.activeMsg2?.messageId;
        const showToolTrace = !!toolTraceText
            && !(pushMessageId && (nextMessage?.metadata as any)?.activeMsg2?.messageId === pushMessageId);
        return (
            <div
                key={m.id || i}
                id={`chat-msg-${m.id}`}
                className={[
                    flashMsgId === m.id ? 'ring-2 ring-yellow-300 bg-yellow-50/40 rounded-2xl mx-2' : '',
                    animatingIds.has(m.id) && !suppressEntranceAnimation ? 'animate-fade-in' : '',
                    'transition-all duration-300',
                ].filter(Boolean).join(' ')}
                onAnimationEnd={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (animatingIds.has(m.id)) setAnimatingIds(prev => { const next = new Set(prev); next.delete(m.id); return next; });
                }}
            >
                <MessageItem
                    {...shared}
                    msg={m}
                    locationPinCharId={locationMessageId === m.id ? charId : undefined}
                    isFirstInGroup={breaksWithPrevious}
                    isLastInGroup={breaksWithNext}
                    isLatestMessage={!nextMessage}
                    isSelected={selectedMsgIds.has(m.id)}
                    isThinkingSelected={selectedThinkingMsgIds.has(m.id)}
                    translationEnabled={translationEnabled && m.type === 'text' && m.role === 'assistant'}
                    isShowingTarget={showingTargetIds.has(m.id)}
                    voiceData={voiceDataMap[m.id]}
                    voiceLoading={voiceLoadingIds.has(m.id)}
                    isVoicePlaying={playingMsgId === m.id}
                    startsTimeSegment={timeSegmentStarts[i]}
                    startsDay={dayStarts[i]}
                    toolTrace={showToolTrace ? toolTraceText : undefined}
                    suppressEntranceAnimation={suppressEntranceAnimation}
                    sendPhase={m.role === 'user' && sendProgress?.messageId === m.id ? sendProgress.phase : undefined}
                />
            </div>
        );
    })}</ChatImageGroup>;
});
