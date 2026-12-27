import React from 'react';
import type { Message } from '../../types';
import HtmlCard from './HtmlCard';
import { type GroupPacketMeta, type PacketReceiptMeta, effectivePacketStatus } from '../../utils/groupChat/redpacket';

// 群聊特有的消息内容。群消息经共用的 MessageItem 渲染，这两种内容通过它的 renderCustomBody 插槽套进同一个消息外壳。

// 红包卡片（2.0：拼手气/专属 + 状态角标 + 回执结算条；旧数据 legacy 简卡）
export const GroupPacketCard = ({ msg, nameOf, onOpen }: {
    msg: Message;
    nameOf: (id: string) => string;
    onOpen?: (msg: Message) => void;
}) => {
    const meta = msg.metadata as (Partial<GroupPacketMeta> & Partial<PacketReceiptMeta>) | undefined;

    // 回执：mini 结算条（对齐私聊 TransferCard 的回执视觉）
    if (meta?.packetReceipt) {
        const claimed = meta.packetReceipt === 'claimed';
        return (
            <div className={`sully-chat-card-face px-3 py-2 rounded-xl border text-[11px] flex items-center gap-2 ${claimed ? 'bg-emerald-50 border-emerald-100 text-emerald-600' : 'bg-slate-50 border-slate-200 text-slate-500'}`}>
                <span className="sully-chat-card-icon">🧧</span>
                <span className="sully-chat-card-desc">{meta.claimantName} {claimed ? '领取了' : '退回了'} {meta.senderName} 的红包{claimed && meta.amount != null ? ` ¥${meta.amount}` : ''}</span>
            </div>
        );
    }

    // 旧数据（无 packet 判别字段）：legacy 简卡，渲染不变语义
    if (!meta?.packet) {
        return (
            <div className="sully-chat-packet sully-chat-card-face w-60 bg-[#fb923c] text-white p-3 rounded-xl flex items-center gap-3 shadow-md relative overflow-hidden">
                <div className="text-2xl sully-chat-card-icon">🧧</div>
                <div className="z-10">
                    <div className="font-bold text-sm tracking-wide sully-chat-card-title">红包 / 转账</div>
                    <div className="text-[10px] opacity-90 sully-chat-card-subtitle">Sully Pay</div>
                </div>
            </div>
        );
    }

    const m = meta as GroupPacketMeta;
    const status = effectivePacketStatus(m, Date.now());
    const opened = status !== 'pending';
    const statusText = m.packetType === 'lucky'
        ? (status === 'pending' ? `剩 ${m.shares - m.claims.length} 份可抢` : status === 'done' ? '已领完' : '已过期')
        : (status === 'pending' ? `待 ${nameOf(m.targetId || '')} 领取` : status === 'done' ? '已收下' : status === 'returned' ? '已退回' : '已过期');

    return (
        <div
            onClick={() => onOpen?.(msg)}
            className={`sully-chat-packet sully-chat-card-face w-60 p-3 rounded-xl flex items-center gap-3 shadow-md relative overflow-hidden active:scale-95 transition-transform cursor-pointer text-white ${opened ? 'bg-[#f0b48c]' : 'bg-gradient-to-br from-[#fb923c] to-[#f43f5e]'}`}
        >
            <div className="text-3xl drop-shadow-sm sully-chat-card-icon">🧧</div>
            <div className="z-10 min-w-0 flex-1 pb-3">
                <div className="font-bold text-sm tracking-wide truncate sully-chat-card-title">{m.note}</div>
                <div className="text-[10px] opacity-90 sully-chat-card-subtitle">{m.packetType === 'lucky' ? `拼手气红包 · ${m.shares} 份` : `专属红包 · 给 ${nameOf(m.targetId || '')}`}</div>
            </div>
            <div className="absolute right-2 bottom-1.5 text-[9px] bg-black/20 px-1.5 py-0.5 rounded-full whitespace-nowrap sully-chat-card-badge">{statusText}</div>
        </div>
    );
};

/**
 * 群聊的 MessageItem 插槽：返回 undefined 时交回 MessageItem 自己的类型分支。
 * 群里的 transfer 一律是红包（含没有 packet 字段的旧数据），不能落进私聊转账卡。
 */
export function renderGroupMessageBody(msg: Message, { selectionMode, nameOf, onOpenPacket }: {
    selectionMode: boolean;
    nameOf: (id: string) => string;
    onOpenPacket: (msg: Message) => void;
}): React.ReactNode | undefined {
    if (msg.type === 'transfer') {
        return <GroupPacketCard msg={msg} nameOf={nameOf} onOpen={selectionMode ? undefined : onOpenPacket} />;
    }
    const html = typeof msg.metadata?.htmlSource === 'string' ? msg.metadata.htmlSource : '';
    if (msg.type === 'html_card' && msg.metadata?.groupGameRecap && html) {
        return (
            <div className="max-w-full min-w-0 space-y-2">
                <HtmlCard html={html} />
                <p className="whitespace-pre-wrap break-words rounded-xl bg-white px-3 py-2 text-xs leading-relaxed text-slate-700 sully-chat-card-desc">{msg.content}</p>
            </div>
        );
    }
    return undefined;
}
