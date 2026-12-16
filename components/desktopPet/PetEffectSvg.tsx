import React from 'react';
import type {Motion, Task} from '../../utils/desktopPet/state';
import {TideSnackSvg} from './TideSnackSvg';

export type EffectKind =
    | 'none'
    | 'hearts'
    | 'sparkles'
    | 'notes'
    | 'zzz'
    | 'angry'
    | 'sweat'
    | 'dizzy'
    | 'curious'
    | 'sigh'
    | 'step';

export function effectForMotion(motion: string): EffectKind {
    switch (motion) {
        case 'pet':
        case 'happy':
            return 'hearts';
        case 'cheer':
        case 'jump':
        case 'wave':
            return 'sparkles';
        case 'dance':
            return 'notes';
        case 'sleepy':
            return 'zzz';
        case 'pout':
            return 'angry';
        case 'lift':
            return 'sweat';
        case 'dizzy':
            return 'dizzy';
        case 'observe':
            return 'curious';
        case 'sigh':
            return 'sigh';
        case 'step':
            return 'step';
        default:
            return 'none';
    }
}

export const PetEffectOverlay: React.FC<{
    motion?: Motion | string;
    snackIndex?: number | null;
    activeTask?: Task | null;
}> = ({motion = 'idle', snackIndex = null, activeTask = null}) => {
    const effect = snackIndex !== null && snackIndex !== undefined ? 'hearts' : effectForMotion(motion);
    return (
        <span className="pet-fx-layer" aria-hidden="true">
            {effect === 'hearts' && (
                <svg className="pet-fx-svg pet-fx-rise" viewBox="0 0 96 64">
                    <path className="pet-fx-item d1" d="M24 38 C24 33,17 31,17 36 C17 40,24 44,24 46 C24 44,31 40,31 36 C31 31,24 33,24 38 Z" fill="#ff6699" stroke="#fff" strokeWidth="2" strokeLinejoin="round"/>
                    <path className="pet-fx-item d2" d="M72 30 C72 24,63 22,63 28 C63 33,72 38,72 41 C72 38,81 33,81 28 C81 22,72 24,72 30 Z" fill="#ff8ab5" stroke="#fff" strokeWidth="2" strokeLinejoin="round"/>
                    <path className="pet-fx-item d3" d="M48 20 C48 15,41 13,41 18 C41 22,48 26,48 28 C48 26,55 22,55 18 C55 13,48 15,48 20 Z" fill="#ffb3ce" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round"/>
                </svg>
            )}
            {effect === 'sparkles' && (
                <svg className="pet-fx-svg pet-fx-pop" viewBox="0 0 96 64">
                    <path className="pet-fx-item d1" d="M20 18 L23 25 L30 28 L23 31 L20 38 L17 31 L10 28 L17 25 Z" fill="#ffd24c" stroke="#fff" strokeWidth="2" strokeLinejoin="round"/>
                    <path className="pet-fx-item d2" d="M77 12 L79.5 17.5 L85 20 L79.5 22.5 L77 28 L74.5 22.5 L69 20 L74.5 17.5 Z" fill="#ff7aa8" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round"/>
                    <circle className="pet-fx-item d3" cx="50" cy="12" r="3.5" fill="#6fe0c2" stroke="#fff" strokeWidth="1.5"/>
                </svg>
            )}
            {effect === 'notes' && (
                <svg className="pet-fx-svg pet-fx-sway" viewBox="0 0 96 64">
                    <g className="pet-fx-item d1" stroke="#fff" strokeWidth="2.5" strokeLinejoin="round" paintOrder="stroke">
                        <path d="M22 36 V20 L34 17 V33" fill="none" stroke="#ff6699" strokeWidth="2.4" strokeLinecap="round"/>
                        <ellipse cx="19.5" cy="37" rx="4.2" ry="3.1" fill="#ff6699"/>
                        <ellipse cx="31.5" cy="34" rx="4.2" ry="3.1" fill="#ff6699"/>
                    </g>
                    <g className="pet-fx-item d2" stroke="#fff" strokeWidth="2.5" strokeLinejoin="round" paintOrder="stroke">
                        <path d="M74 30 V15 L81 18" fill="none" stroke="#45b899" strokeWidth="2.4" strokeLinecap="round"/>
                        <ellipse cx="71.5" cy="31" rx="4" ry="3" fill="#45b899"/>
                    </g>
                </svg>
            )}
            {effect === 'zzz' && (
                <svg className="pet-fx-svg pet-fx-zzz" viewBox="0 0 96 64">
                    <g fill="none" stroke="#7d8ce0" strokeLinecap="round" strokeLinejoin="round">
                        <path className="pet-fx-item d1" d="M58 38 H66 L58 46 H66" strokeWidth="2.4"/>
                        <path className="pet-fx-item d2" d="M67 24 H77 L67 34 H77" strokeWidth="2.8"/>
                        <path className="pet-fx-item d3" d="M77 9 H89 L77 21 H89" strokeWidth="3.1"/>
                    </g>
                </svg>
            )}
            {effect === 'angry' && (
                <svg className="pet-fx-svg pet-fx-pop" viewBox="0 0 96 64">
                    <g className="pet-fx-item d1" transform="translate(64,10)" stroke="#ff4d73" strokeWidth="2.8" strokeLinecap="round" fill="none">
                        <path d="M4 9 Q9 9 9 4"/>
                        <path d="M19 9 Q14 9 14 4"/>
                        <path d="M4 14 Q9 14 9 19"/>
                        <path d="M19 14 Q14 14 14 19"/>
                    </g>
                </svg>
            )}
            {effect === 'sweat' && (
                <svg className="pet-fx-svg pet-fx-bob" viewBox="0 0 96 64">
                    <path d="M74 14 C74 14,68 23,68 27 A6 6 0 1 0 80 27 C80 23,74 14,74 14 Z" fill="#6ec6ff" stroke="#fff" strokeWidth="2"/>
                    <ellipse cx="72" cy="26" rx="1.6" ry="2.6" fill="#fff" opacity=".85"/>
                </svg>
            )}
            {effect === 'dizzy' && (
                <svg className="pet-fx-svg pet-fx-orbit" viewBox="0 0 96 48">
                    <ellipse cx="48" cy="22" rx="28" ry="8" fill="none" stroke="#ffd24c" strokeWidth="1.8" strokeDasharray="4 4"/>
                    <path d="M20 20 L22 24 L26 25 L22 27 L20 31 L18 27 L14 25 L18 24 Z" fill="#ffd24c" stroke="#fff" strokeWidth="1.4"/>
                    <path d="M76 14 L78 18 L82 19 L78 21 L76 25 L74 21 L70 19 L74 18 Z" fill="#ff8ab5" stroke="#fff" strokeWidth="1.4"/>
                    <circle cx="48" cy="13" r="3" fill="#ffe17d" stroke="#fff" strokeWidth="1.2"/>
                </svg>
            )}
            {effect === 'curious' && (
                <svg className="pet-fx-svg pet-fx-pop" viewBox="0 0 96 64">
                    <g transform="translate(65,8)">
                        <rect x="0" y="0" width="22" height="22" rx="11" fill="#fff" stroke="#ff7aa8" strokeWidth="2"/>
                        <path d="M8.5 8.5 A3 2.8 0 1 1 13 11.2 C11.8 12,11 12.6,11 14" fill="none" stroke="#e04f82" strokeWidth="2.2" strokeLinecap="round"/>
                        <circle cx="11" cy="17.5" r="1.3" fill="#e04f82"/>
                    </g>
                </svg>
            )}
            {effect === 'sigh' && (
                <svg className="pet-fx-svg pet-fx-bob" viewBox="0 0 96 64">
                    <path d="M62 24 A6 6 0 0 1 73 20 A7 7 0 0 1 85 24 A5 5 0 0 1 84 34 H63 A5 5 0 0 1 62 24 Z" fill="#dce4f7" stroke="#fff" strokeWidth="2"/>
                    <line x1="68" y1="37" x2="67" y2="42" stroke="#96a8d6" strokeWidth="1.8" strokeLinecap="round"/>
                    <line x1="76" y1="37" x2="75" y2="42" stroke="#96a8d6" strokeWidth="1.8" strokeLinecap="round"/>
                </svg>
            )}
            {effect === 'step' && (
                <svg className="pet-fx-svg pet-fx-puff" viewBox="0 0 96 96">
                    <circle cx="24" cy="86" r="4.5" fill="#fff" opacity=".82"/>
                    <circle cx="17" cy="88" r="3.2" fill="#ffe3ee" opacity=".76"/>
                </svg>
            )}
            {snackIndex !== null && snackIndex !== undefined && (
                <span className="pet-fx-snack">
                    <TideSnackSvg index={snackIndex} size={28}/>
                </span>
            )}
            {activeTask && (
                <span className="pet-fx-task-badge" title="差事进行中">
                    {activeTask === 'work' && (
                        <svg viewBox="0 0 24 24" width="18" height="18">
                            <circle cx="12" cy="12" r="10" fill="#ffd966" stroke="#fff" strokeWidth="2"/>
                            <rect x="9" y="9" width="6" height="6" rx="1.2" fill="none" stroke="#b37412" strokeWidth="1.8"/>
                        </svg>
                    )}
                    {activeTask === 'study' && (
                        <svg viewBox="0 0 24 24" width="18" height="18">
                            <rect x="3" y="4" width="18" height="16" rx="4" fill="#89d9c2" stroke="#fff" strokeWidth="2"/>
                            <path d="M8 9 H16 M8 12.5 H14" stroke="#fff" strokeWidth="2" strokeLinecap="round"/>
                        </svg>
                    )}
                    {activeTask === 'stroll' && (
                        <svg viewBox="0 0 24 24" width="18" height="18">
                            <circle cx="12" cy="12" r="10" fill="#ff9ebb" stroke="#fff" strokeWidth="2"/>
                            <ellipse cx="12" cy="14" rx="3.4" ry="2.6" fill="#fff"/>
                            <circle cx="8.5" cy="10" r="1.4" fill="#fff"/>
                            <circle cx="12" cy="8.8" r="1.4" fill="#fff"/>
                            <circle cx="15.5" cy="10" r="1.4" fill="#fff"/>
                        </svg>
                    )}
                </span>
            )}
        </span>
    );
};
