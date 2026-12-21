import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight } from '@phosphor-icons/react';
import { SAR_NPC_NAMES, type SARCastExpressions, type SARExpression } from '../../utils/vrWorld/sarArt';
import type { SARDialogueSpeaker } from '../../utils/vrWorld/sarClub';
import { SARDialogueBackdrop } from './SARDialogueBackdrop';
import { SARDialogueChoices } from './SARDialogueChoices';
import { SARDialogueMeta } from './SARDialogueMeta';
import { SARDialogueCast } from './SARNpcArt';
import './sar-familiarity-dialog.css';

type Props = {
    npc: SARDialogueSpeaker;
    label: string;
    stepKey: string | number;
    text: React.ReactNode;
    onAdvance?: () => void;
    onClose?: () => void;
    speaker?: string;
    castSpeaker?: SARDialogueSpeaker;
    expression?: SARExpression;
    castExpressions?: Partial<SARCastExpressions>;
    keepGuest?: boolean;
    stars?: number;
    replayTitle?: string;
    hint?: string;
    advanceLabel?: string;
    busy?: boolean;
    blocked?: boolean;
    error?: React.ReactNode;
    choices?: React.ReactNode;
    /** A previous click already acknowledged this line, e.g. by putting away a prop. */
    lineAcknowledged?: boolean;
    reward?: React.ReactNode;
    prop?: React.ReactNode;
    children?: React.ReactNode;
    lineClassName?: string;
    reviewing?: boolean;
    modal?: boolean;
    notice?: string;
};

/** Debug snapshots report only responses that a player can actually see. */
export const visibleDialogueChoices = () => Array.from(
    document.querySelectorAll('.srf-dialog .sar-dialogue-choices__list > button'), button => button.textContent || ''
);

/** One input surface for the authored scenes. Only the owner can advance or settle a scene. */
export function SARDialogueWindow({
    npc, label, stepKey, text, onAdvance, onClose, speaker, castSpeaker = npc, expression, castExpressions,
    keepGuest, stars, replayTitle, hint, advanceLabel, busy, blocked, error, choices, reward, prop, children,
    lineClassName = '', lineAcknowledged, reviewing, modal, notice,
}: Props) {
    const root = useRef<HTMLElement | null>(null);
    const line = useRef<HTMLSpanElement>(null);
    const lineId = useId();
    // Reading the final sentence and answering it are separate steps. Revealing
    // responses never calls the script, writes progress or remounts the line.
    const [revealed, setRevealed] = useState<string | number | null>(null);
    const hasChoices = React.Children.toArray(choices).length > 0;
    const choosing = hasChoices && (lineAcknowledged || revealed === stepKey);
    const canAdvance = (!!onAdvance || hasChoices) && !choosing && !reward && !busy && !blocked;
    const advance = () => {
        if (!canAdvance) return;
        if (hasChoices) setRevealed(stepKey);
        else onAdvance?.();
    };
    const prompt = busy ? '保存中…' : choosing ? '请选择回应' : hasChoices ? '点击查看选项' : hint || '点击继续';
    const close = () => { if (!busy) onClose?.(); };

    useLayoutEffect(() => {
        const previous = document.activeElement;
        const dialog = modal ? root.current as HTMLDialogElement : null;
        if (dialog && !dialog.open) dialog.showModal();
        return () => {
            dialog?.close();
            if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
        };
    }, [modal]);

    useLayoutEffect(() => {
        setRevealed(null);
        if (line.current) line.current.scrollTop = 0;
    }, [stepKey]);

    useLayoutEffect(() => {
        const panel = root.current;
        if (!panel || reviewing) return;
        // A disabled button loses focus while a transaction is pending. Keep input in the
        // window and hand focus back to the current action, never to the room behind it.
        const target = reward ? '.kanata-reward-actions button' : choosing ? '.sar-dialogue-choices__list button'
            : canAdvance ? '.srf-bubble' : '.srf-error button, .srf-prop button';
        (busy ? panel : panel.querySelector<HTMLElement>(target) || panel).focus({ preventScroll: true });
    }, [stepKey, canAdvance, choosing, !!reward, busy, reviewing]);

    const keyDown = (event: React.KeyboardEvent<HTMLElement>) => {
        // A portal in a collection still bubbles React events through the warehouse.
        event.stopPropagation();
        if (event.defaultPrevented || event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            if (!event.repeat) close();
        } else if (event.repeat && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
        } else if (event.key === 'ArrowRight' && canAdvance &&
            (event.target === event.currentTarget || (event.target as HTMLElement).closest('.srf-bubble'))) {
            event.preventDefault();
            if (!event.repeat) advance();
        } else if (event.key === 'Tab' && !modal) {
            const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
                'button:enabled,input:enabled,select:enabled,textarea:enabled,summary,[tabindex="0"]'
            )).filter(item => item.getClientRects().length);
            const first = items[0], last = items.at(-1);
            if (!first || event.target === event.currentTarget || event.target === (event.shiftKey ? first : last)) {
                event.preventDefault();
                (event.shiftKey ? last : first)?.focus();
            }
        }
    };
    const surface = {
        ref: (element: HTMLElement | null) => { root.current = element; },
        className: `sar-npc-dialogue srf-dialog srf-${npc}${prop ? ' has-effect' : ''}${reviewing ? ' is-reviewing' : ''}`,
        'aria-label': label, 'aria-modal': true, 'aria-busy': !!busy,
        onKeyDown: keyDown, onClick: (event: React.MouseEvent) => event.stopPropagation(),
    };
    const content = <>
        <SARDialogueBackdrop/>
        <div className="srf-body">
            <div className={`sar-dialogue-portraits srf-stage${prop ? ' with-effect' : ''}`}>
                <SARDialogueCast lead={npc} speaker={castSpeaker} expression={expression} castExpressions={castExpressions} keepGuest={keepGuest}/>
                {prop}
            </div>
            <div className="sar-dialogue-panel srf-script">
                <SARDialogueMeta npc={npc} speaker={speaker || SAR_NPC_NAMES[castSpeaker]} stars={stars}
                    replayTitle={replayTitle} onClose={onClose && close} disabled={busy}/>
                {reward || <button className="srf-bubble" type="button" disabled={!canAdvance} onClick={advance}
                    aria-label={advanceLabel || '继续对话'} aria-describedby={lineId}>
                    <span ref={line} id={lineId} className={`srf-line ${lineClassName}`} aria-live="polite" aria-atomic="true">{text}</span>
                    <span className="srf-next">{prompt}{canAdvance && <ArrowRight size={16}/>}</span>
                </button>}
                {error && <div className="srf-error" role="alert">{error}</div>}
            </div>
        </div>
        {choosing && <SARDialogueChoices key={stepKey}>{choices}</SARDialogueChoices>}
        {children}
    </>;
    // The personal line can open the photo editor and a separate object inspector above
    // itself. Notices and holiday replays need the native top layer over their parent.
    return modal ? createPortal(<dialog {...surface} data-sar-update={notice}
        onCancel={event => { event.preventDefault(); event.stopPropagation(); close(); }}>{content}</dialog>, document.body)
        : <section {...surface} role="dialog" tabIndex={-1}>{content}</section>;
}
