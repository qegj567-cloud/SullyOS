import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useOS } from '../../context/OSContext';
import type { Card } from '../../utils/desktopPet/raising';
import { isSelfPet, withSelfPet } from '../../utils/desktopPet/self';
import { observeMessageMedia } from '../chat/chatMedia';
import './PetChatCard.css';

const PostcardView = lazy(() => import('./PostcardView'));
type PetCardData = { type: string; title: string; text: string; recipe?: Card };

function Summary({ data }: { data: PetCardData }) {
    return <div className="pet-chat-summary sully-chat-card-body">
        <small className="sully-chat-card-label">{data.type === 'pet_view_card' ? '借桌宠看了一眼' : '旅行明信片'}</small>
        {data.title && <strong className="sully-chat-card-title">{data.title}</strong>}
        {data.text && <p className="sully-chat-card-desc">{data.text}</p>}
    </div>;
}

function Drawing({ data, card }: { data: PetCardData; card: Card }) {
    const os = useOS();
    const people = useMemo(() => card.c.some(isSelfPet)
        ? withSelfPet(os.characters, os.userProfile) : os.characters,
    [card.c, os.characters, os.userProfile]);
    return <PostcardView card={card} characters={people} notify={s => os.addToast(s, 'info')}
        chatFallback={<Summary data={data} />} />;
}

function ChatPostcard({ data, card }: { data: PetCardData; card: Card }) {
    const host = useRef<HTMLDivElement>(null);
    const [started, start] = useState(false);
    // Keep the finished thumbnail and print source on scroll back.
    useEffect(() => {
        if (started) return;
        return observeMessageMedia(host.current!, near => { if (near) start(true); });
    }, [started]);
    const placeholder = <div className="pet-chat-placeholder sully-chat-card-cover" role="img" aria-label="正在展开明信片" />;
    return <div className="pet-chat-postcard" ref={host}>
        {started ? <Suspense fallback={placeholder}><Drawing data={data} card={card} /></Suspense> : placeholder}
    </div>;
}

export default function PetChatCard({ data }: { data: PetCardData }) {
    const card = data.recipe;
    // The saved summary is for conversation context and legacy cards. The
    // complete postcard already includes the inscription on its own paper.
    if (data.type === 'pet_postcard' && card && Number.isInteger(card.s) && card.s >= 0 &&
        Number.isFinite(card.t) && Array.isArray(card.c) && card.c.length && card.c.every(id => typeof id === 'string')) {
        return <ChatPostcard key={JSON.stringify([card.s, card.t, card.c])} data={data} card={card} />;
    }
    return <article className="pet-chat-postcard sully-chat-card-face"><Summary data={data} /></article>;
}
