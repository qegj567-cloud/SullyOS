import React from 'react';
import TokenImg from '../os/TokenImg';
import { isBlobRef } from '../../utils/blobRef';
import type { StickerCard } from '../../utils/desktopPet/stickerCard';

export default function StickerDeliveryCard({ card }: { card: StickerCard }) {
    const received = !!card.received;
    const missing = card.items.some(item => !isBlobRef(item.url));
    const images = card.items.filter(item => isBlobRef(item.url)).slice(0, 3);
    return <article className="sully-chat-card-face" style={{
        width: 'min(245px, 63vw)', maxWidth: '100%', borderRadius: 17, overflow: 'hidden',
        background: 'linear-gradient(150deg,#fffef9,#fff9ef)', color: '#494665',
        boxShadow: '0 3px 12px #53496f17, inset 0 0 0 1px #967b5821',
    }}>
        <header className="sully-chat-card-header" style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '12px 13px 8px', fontSize: 13 }}>
            <svg className="sully-chat-card-icon" width="20" height="17" viewBox="0 0 24 20" fill="none" aria-hidden>
                <rect x="1" y="3" width="22" height="16" rx="3" fill="#9089bc"/>
                <path d="M2 4L12 12L22 4Q21 3 19 3H5Q3 3 2 4" fill="#c9c6e7"/>
                <path d="M12 6Q12.9 10 16.8 11Q12.8 12 12 16Q11.2 12 7.2 11Q11.1 10 12 6" fill="#fff2bd"/>
            </svg>
            <strong className="sully-chat-card-title" style={{ letterSpacing: 1, whiteSpace: 'nowrap' }}>专属表情</strong>
            <span className="sully-chat-card-badge" style={{ marginLeft: 'auto', color: received ? '#387263' : '#935629', fontSize: 12, fontWeight: 600 }}>
                {received ? '已签收' : '待签收'}
            </span>
        </header>
        <div className="sully-chat-card-body" style={{ minHeight: 80, margin: '0 9px', padding: '5px 3px 7px', borderRadius: 11,
            background: 'radial-gradient(ellipse at 50% 100%,#fcf9ff,transparent 80%),linear-gradient(110deg,#e8edfd,#f1e9f8)',
            display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
            {images.map(item => <TokenImg className="sully-chat-card-cover" key={item.hash} value={item.url} alt={item.label} draggable={false}
                style={{ width: images.length > 2 ? '33.33%' : 80, maxWidth: 80, aspectRatio: '1', objectFit: 'contain' }} />)}
            {!images.length && <span className="sully-chat-card-note" style={{ fontSize: 12 }}>恢复媒体备份后可查看</span>}
        </div>
        <footer className="sully-chat-card-footer" style={{ display: 'flex', alignItems: 'baseline', gap: 6, fontSize: 12, padding: '10px 13px 12px' }}>
            <span className="sully-chat-card-subtitle" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {received ? card.charName + ' 已收下' : '寄给 ' + card.charName}
            </span>
            <span className="sully-chat-card-value" style={{ marginLeft: 'auto', whiteSpace: 'nowrap', color: '#726d88' }}>
                {card.items.length} 张
            </span>
        </footer>
        {!received && <div className="sully-chat-card-note" style={{ margin: '0 13px', padding: '8px 0 10px', borderTop: '1px dashed #ded5c7',
            color: '#756b80', fontSize: 11 }}>{missing ? '待恢复媒体备份' : '下次回复时收下'}</div>}
    </article>;
}
