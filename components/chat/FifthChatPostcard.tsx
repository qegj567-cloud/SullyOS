import React, { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import type { ChristmasEventChatCard } from '../../utils/christmasChatCard';
import { handleLocalBack } from '../../utils/localBackHandlers';
import { Postcard } from '../events/christmas/fifth/Postcard';

// Only load the game and access the local character record after opening the ticket.
const Replay = lazy(() => import('./FifthChatReplay'));

export type ChatReplay = {
    charId: string;
    portal: (node: React.ReactNode, anchor: HTMLElement | null) => React.ReactNode;
};

function ReplayDialog({ charId, runId, onClose }: { charId:string; runId:string; onClose:()=>void }) {
    const root = useRef<HTMLDivElement>(null);
    // The game handles its own subpages at level 80. This also covers loading and unavailable tickets.
    useLocalBackHandler(() => { onClose(); return true; }, 79);
    useLayoutEffect(() => {
        const previous = document.activeElement;
        root.current?.focus({ preventScroll: true });
        // Reading a letter or entering a shop removes the focused action. The next key event
        // can therefore target the document itself until another control receives focus.
        function keydown(e: KeyboardEvent) {
            const dialog = root.current;
            if (!dialog || (e.target instanceof Element && e.target !== document.body && !dialog.contains(e.target))) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                handleLocalBack();
            } else if (e.key === 'Tab') {
                const buttons = Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), summary, [tabindex="0"]'))
                    .filter(el => el.getClientRects().length);
                const i = buttons.indexOf(document.activeElement as HTMLElement);
                if (i < 0 || (e.shiftKey ? i === 0 : i === buttons.length - 1)) {
                    e.preventDefault();
                    (buttons[e.shiftKey ? buttons.length - 1 : 0] ?? dialog).focus();
                }
            }
        }
        window.addEventListener('keydown',keydown,true);
        return () => {
            window.removeEventListener('keydown',keydown,true);
            if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
        };
    }, []);
    return <div className="xmas-fifth-replay fixed" ref={root} role="dialog" aria-modal="true" aria-label="重温第五分钟"
        tabIndex={-1} onKeyDown={e=>e.stopPropagation()} onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
        <Suspense fallback={<><p role="status">正在打开这晚的收藏…</p><button onClick={onClose}>返回私聊</button></>}>
            <Replay charId={charId} runId={runId} onClose={onClose}/>
        </Suspense>
    </div>;
}

// Hoist static artwork so parent re-renders never rebuild or re-diff the SVG subtree.
const NIGHT_POSTCARD = <Postcard ornament="星星"/>;

export const FifthChatPostcard = React.memo(function FifthChatPostcard({ card, replay, interactionProps }: {
    card: ChristmasEventChatCard;
    replay?: ChatReplay;
    interactionProps?: React.HTMLAttributes<HTMLDivElement>;
}) {
    const [open, setOpen] = useState(false);
    const anchor = useRef<HTMLButtonElement>(null);
    return <>
        <div className="xmas-chat-card xmas-fifth" data-edition="fifth-minute" {...interactionProps}>
            {NIGHT_POSTCARD}
            <div className="xmas-fifth__body">
                <div className="xmas-fifth__heading">
                    <h4>第五分钟</h4>
                    <span className="xmas-fifth__badge">圣诞夜市　/　双人票</span>
                </div>
                <div className="xmas-fifth__meta-row">
                    <div className="xmas-fifth__meta">
                        <p className="xmas-fifth__names">
                            {card.userName}<span className="xmas-fifth__amp">与</span>{card.charName}
                        </p>
                        <p className="xmas-fifth__time">平安夜　·　23:55 → 00:00</p>
                    </div>
                    <span className="xmas-fifth__stamp" aria-hidden="true">
                        12·24<small>23:55</small>
                    </span>
                </div>
                <ol className="xmas-fifth__route" aria-label="平安夜的路线">
                    {card.dateChoices?.map((stop,i) => <li key={i}>{stop}</li>)}
                    <li className="is-cafe">街角咖啡馆</li>
                    <li className="is-finale">零点烟花</li>
                </ol>
            </div>
            {replay && <button className="xmas-fifth__open" type="button" ref={anchor} aria-haspopup="dialog"
                onPointerDown={e=>e.stopPropagation()} onClick={e=>{ e.stopPropagation(); setOpen(true); }}>
                重温这晚
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M5 12h14m-5-5 5 5-5 5"/>
                </svg>
            </button>}
        </div>
        {open && replay && replay.portal(
            <ReplayDialog charId={replay.charId} runId={card.runId} onClose={()=>setOpen(false)}/>, anchor.current,
        )}
    </>;
});
