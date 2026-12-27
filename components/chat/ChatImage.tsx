import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import type { Message } from '../../types';
import { useImageViewer, type ViewerImage } from '../os/ImageViewer';
import TokenImg from '../os/TokenImg';
import { MessageImage } from './chatMedia';
import './ChatImage.css';

const GroupContext = createContext<(() => Message[]) | null>(null);

/** 包住一段聊天记录后，点开其中一张图片可以左右翻看已载入的其他图片。取数函数不随消息变化，免得每条消息跟着重画。 */
export function ChatImageGroup({ messages, children }: { messages: Message[]; children: React.ReactNode }) {
    const latest = useRef(messages);
    latest.current = messages;
    const read = useCallback(() => latest.current.filter(m => m.type === 'image' && m.content), []);
    return <GroupContext.Provider value={read}>{children}</GroupContext.Provider>;
}

const viewerImage = (value: string): ViewerImage => ({ sources: [value], name: '聊天图片' });

export default function ChatImage({ value, messageId, selectionMode, eager, onLoad, inMessage = true, className = 'max-w-[200px] max-h-[300px] rounded-2xl' }: {
    value: string; messageId?: number; selectionMode: boolean; eager?: boolean; onLoad?: () => void; inMessage?: boolean; className?: string;
}) {
    const group = useContext(GroupContext);
    const { show, viewer } = useImageViewer();
    const open = () => {
        const list = messageId === undefined ? [] : group?.() ?? [];
        const at = list.findIndex(item => item.id === messageId);
        if (at < 0) show([viewerImage(value)]); else show(list.map(item => viewerImage(item.content)), at);
    };
    return <><button className="chat-image-thumbnail" type="button" aria-label="查看大图" onClick={e => { if (selectionMode) return; e.stopPropagation(); open(); }}>
        {inMessage
            ? <MessageImage value={value} eager={eager} className={className} alt="聊天图片" loading={eager ? 'eager' : 'lazy'} decoding="async" onLoad={onLoad} />
            : <TokenImg value={value} className={className} alt="聊天图片" decoding="async" />}
    </button>{viewer}</>;
}
