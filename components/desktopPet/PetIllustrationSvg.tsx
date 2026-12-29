import React from 'react';
import type {Task} from '../../utils/desktopPet/state';

export const DangoCoinSvg: React.FC<{size?: number}> = ({size = 18}) => (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="10" fill="#ffd659" stroke="#f0a830" strokeWidth="2"/>
        <circle cx="12" cy="12" r="7" fill="none" stroke="#fff4c2" strokeWidth="1.4"/>
        <path d="M12 7.5 L13.4 10.6 L16.5 12 L13.4 13.4 L12 16.5 L10.6 13.4 L7.5 12 L10.6 10.6 Z" fill="#fff8dc"/>
    </svg>
);

export const ErrandBadgeSvg: React.FC<{kind: Task; size?: number}> = ({kind, size = 34}) => {
    if (kind === 'work') {
        return (
            <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
                <rect x="7" y="15" width="26" height="18" rx="4" fill="#fff7fa" stroke="#e5a5be" strokeWidth="2"/>
                <path d="M6 15 L10 8 H30 L34 15 Z" fill="#ff7aa8" stroke="#d94e80" strokeWidth="1.8" strokeLinejoin="round"/>
                <line x1="14" y1="8" x2="13" y2="15" stroke="#fff" strokeWidth="2.2"/>
                <line x1="20" y1="8" x2="20" y2="15" stroke="#fff" strokeWidth="2.2"/>
                <line x1="26" y1="8" x2="27" y2="15" stroke="#fff" strokeWidth="2.2"/>
                <rect x="16" y="22" width="8" height="11" rx="2" fill="#ffe1ec" stroke="#e5a5be" strokeWidth="1.5"/>
            </svg>
        );
    }
    if (kind === 'study') {
        return (
            <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
                <path d="M8 11 C13 9,18 10,20 13 C22 10,27 9,32 11 V29 C27 27,22 28,20 31 C18 28,13 27,8 29 Z" fill="#e8fbf5" stroke="#5cb89e" strokeWidth="2" strokeLinejoin="round"/>
                <line x1="20" y1="13" x2="20" y2="31" stroke="#5cb89e" strokeWidth="1.8"/>
                <path d="M27 11 V20 L29.5 18 L32 20 V11" fill="#ff7aa8"/>
            </svg>
        );
    }
    return (
        <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
            <circle cx="20" cy="20" r="13" fill="#fff1e6" stroke="#f0a875" strokeWidth="2"/>
            <ellipse cx="20" cy="23.5" rx="4.8" ry="3.8" fill="#ff8f66"/>
            <circle cx="14.5" cy="17.5" r="2.1" fill="#ff8f66"/>
            <circle cx="20" cy="15.5" r="2.1" fill="#ff8f66"/>
            <circle cx="25.5" cy="17.5" r="2.1" fill="#ff8f66"/>
        </svg>
    );
};
