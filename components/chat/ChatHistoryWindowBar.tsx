import React from 'react';

/** 翻旧消息时贴在消息列表顶部的一排：回到最新处，或回到跳转前的那一页。 */
export function ChatHistoryReturnBar({ onBackToCurrent, returnLabel, onReturn }: {
    onBackToCurrent: () => void;
    /** 从查找页或收藏页跳来时才有 */
    returnLabel?: string;
    onReturn?: () => void;
}) {
    return (
        <div className="sticky top-0 z-20 flex justify-center gap-2 pb-2 pointer-events-none">
            {returnLabel && (
                <button type="button" onClick={onReturn} className="pointer-events-auto px-4 py-2 bg-white text-slate-700 rounded-full text-xs font-bold shadow-lg active:scale-95 transition-transform sully-chat-history-return">
                    {returnLabel}
                </button>
            )}
            <button type="button" onClick={onBackToCurrent} className="pointer-events-auto px-4 py-2 bg-primary-fill text-on-primary rounded-full text-xs font-bold shadow-lg active:scale-95 transition-transform flex items-center gap-1.5 sully-chat-history-latest">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.2} stroke="currentColor" className="w-3.5 h-3.5"><path strokeLinecap="round" strokeLinejoin="round" d="M19.5 13.5 12 21m0 0-7.5-7.5M12 21V3" /></svg>
                回到当前聊天
            </button>
        </div>
    );
}

/** 窗口上下两端：还能续载时是按钮，到头了是一行说明。 */
export function ChatHistoryEdge({ direction, hasMore, onExtend }: { direction: 'older' | 'newer'; hasMore: boolean; onExtend: (direction: 'older' | 'newer') => void }) {
    const older = direction === 'older';
    return (
        <div className={`flex justify-center px-4 ${older ? 'mb-4' : 'mt-2 mb-4'}`}>
            {hasMore ? (
                <button
                    type="button"
                    onClick={() => onExtend(direction)}
                    className={`sully-chat-history-load ${older ? 'sully-chat-history-older' : 'sully-chat-history-newer'} px-3 py-1.5 bg-white/60 backdrop-blur-sm rounded-full text-[11px] text-slate-500 shadow-sm border border-white hover:bg-white transition-colors`}
                >
                    {older ? '向上滑动查看更早消息' : '向下滑动查看较新消息'}
                </button>
            ) : (
                <span className="text-[11px] text-slate-400 sully-chat-history-end">{older ? '已到最早一条消息' : '已到当前最新消息'}</span>
            )}
        </div>
    );
}
