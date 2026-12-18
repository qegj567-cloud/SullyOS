import React from 'react';
import type {Task} from '../../utils/desktopPet/state';

export const DangoCoinSvg: React.FC<{size?: number}> = ({size = 18}) => (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="10" fill="#ffd659" stroke="#f0a830" strokeWidth="2"/>
        <circle cx="12" cy="12" r="7" fill="none" stroke="#fff4c2" strokeWidth="1.4"/>
        <path d="M12 7.5 L13.4 10.6 L16.5 12 L13.4 13.4 L12 16.5 L10.6 13.4 L7.5 12 L10.6 10.6 Z" fill="#fff8dc"/>
    </svg>
);

export const SnackSvg: React.FC<{index: number; size?: number}> = ({index, size = 34}) => {
    switch (index) {
        case 0: // 草莓大福
            return (
                <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
                    <ellipse cx="20" cy="26" rx="14" ry="9.5" fill="#fff5f8" stroke="#e8b8c8" strokeWidth="2"/>
                    <path d="M10 25 C12 18,28 18,30 25" fill="#ffe3ec"/>
                    <path d="M20 9 C15 9,13 15,15 19 C17 22,23 22,25 19 C27 15,25 9,20 9 Z" fill="#ff5983" stroke="#d93b65" strokeWidth="1.6"/>
                    <path d="M17 9.5 L20 12 L23 9.5" fill="none" stroke="#5ec28b" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
                    <circle cx="18" cy="15" r=".9" fill="#fff4c4"/>
                    <circle cx="22" cy="16" r=".9" fill="#fff4c4"/>
                </svg>
            );
        case 1: // 烤饭团
            return (
                <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
                    <path d="M20 7 C25 7,34 25,31 31 C29 34,11 34,9 31 C6 25,15 7,20 7 Z" fill="#fffaf0" stroke="#dfc9a8" strokeWidth="2" strokeLinejoin="round"/>
                    <rect x="14" y="22" width="12" height="11" rx="2" fill="#3f4642"/>
                    <circle cx="17" cy="16" r="1.2" fill="#e6a96b"/>
                    <circle cx="22" cy="18" r="1.2" fill="#e6a96b"/>
                    <circle cx="20" cy="13.5" r="1.1" fill="#d99552"/>
                </svg>
            );
        case 2: // 星星糖
            return (
                <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
                    <path d="M16 11 L18.5 16 L24 17 L20 21 L21 26.5 L16 24 L11 26.5 L12 21 L8 17 L13.5 16 Z" fill="#ffd95e" stroke="#f0ad35" strokeWidth="1.8" strokeLinejoin="round"/>
                    <path d="M28 18 L29.8 21.6 L33.8 22.4 L30.8 25.2 L31.5 29.2 L28 27.3 L24.5 29.2 L25.2 25.2 L22.2 22.4 L26.2 21.6 Z" fill="#ff8eb8" stroke="#e46696" strokeWidth="1.6" strokeLinejoin="round"/>
                    <circle cx="26" cy="11" r="3.5" fill="#7ee0c6" stroke="#4fb89c" strokeWidth="1.5"/>
                </svg>
            );
        case 3: // 蜂蜜松饼
            return (
                <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
                    <ellipse cx="20" cy="29" rx="14" ry="5" fill="#f7e4ec"/>
                    <ellipse cx="20" cy="25" rx="12" ry="5.5" fill="#e89f54" stroke="#c77b32" strokeWidth="1.8"/>
                    <ellipse cx="20" cy="20" rx="12" ry="5.5" fill="#f2b268" stroke="#c77b32" strokeWidth="1.8"/>
                    <path d="M12 18 C14 23,18 22,19 25 C20 22,25 23,28 18" fill="#ffd24d" stroke="#e09b24" strokeWidth="1.4" strokeLinecap="round"/>
                    <rect x="17" y="13" width="6" height="4.5" rx="1.2" fill="#fff6c7" stroke="#e0b84c" strokeWidth="1.4"/>
                </svg>
            );
        case 4: // 桃子汽水
            return (
                <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
                    <path d="M23 6 L26 6 L23 15" fill="none" stroke="#ff6699" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
                    <rect x="12" y="13" width="16" height="21" rx="5" fill="#ffe3ee" stroke="#eb9ab8" strokeWidth="1.8"/>
                    <rect x="13.5" y="19" width="13" height="13.5" rx="3.8" fill="#ff8db5"/>
                    <circle cx="17.5" cy="24" r="1.4" fill="#fff" opacity=".85"/>
                    <circle cx="22" cy="27.5" r="1.8" fill="#fff" opacity=".85"/>
                    <circle cx="19" cy="29.5" r="1.1" fill="#fff" opacity=".85"/>
                </svg>
            );
        case 5: // 栗子蛋糕
            return (
                <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
                    <rect x="9" y="25" width="22" height="7" rx="3" fill="#f5d5a8" stroke="#c99b68" strokeWidth="1.8"/>
                    <path d="M10 25 C12 15,28 15,30 25 Z" fill="#b87b4b" stroke="#8f5930" strokeWidth="1.8" strokeLinejoin="round"/>
                    <path d="M13 22 C16 18,24 18,27 22" fill="none" stroke="#deb083" strokeWidth="1.8" strokeLinecap="round"/>
                    <circle cx="20" cy="12.5" r="4" fill="#7a4624" stroke="#fff" strokeWidth="1.5"/>
                </svg>
            );
        case 6: // 抹茶团子
            return (
                <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
                    <line x1="9" y1="31" x2="31" y2="9" stroke="#cfa06b" strokeWidth="2.6" strokeLinecap="round"/>
                    <circle cx="14.5" cy="25.5" r="5.2" fill="#82c98b" stroke="#5aa364" strokeWidth="1.6"/>
                    <circle cx="20" cy="20" r="5.2" fill="#fff9f5" stroke="#dec8be" strokeWidth="1.6"/>
                    <circle cx="25.5" cy="14.5" r="5.2" fill="#ff9ebb" stroke="#de7396" strokeWidth="1.6"/>
                </svg>
            );
        default: // 口袋饼干
            return (
                <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
                    <circle cx="20" cy="20" r="12.5" fill="#f3be7a" stroke="#c78b46" strokeWidth="2"/>
                    <circle cx="16" cy="16" r="1.8" fill="#6e4226"/>
                    <circle cx="24" cy="15.5" r="1.6" fill="#6e4226"/>
                    <circle cx="21" cy="21" r="2" fill="#6e4226"/>
                    <circle cx="15.5" cy="24" r="1.5" fill="#6e4226"/>
                    <circle cx="25" cy="24.5" r="1.7" fill="#6e4226"/>
                </svg>
            );
    }
};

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
