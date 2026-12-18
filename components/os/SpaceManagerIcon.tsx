import React from 'react';
import { FolderOpen } from '@phosphor-icons/react';

/** 默认图标跟随系统字色，动森桌面保留彩色收纳盒。 */
export default function SpaceManagerIcon({ className, island = false }: { className?: string; island?: boolean }) {
    if (!island) return <FolderOpen className={className} weight="regular" aria-hidden="true" />;
    const ink = '#5E483B';
    const shell = '#F9F5FF';
    return (
        <svg viewBox="0 0 48 48" width="1em" height="1em" fill="none" className={className}
            aria-hidden="true" focusable="false" strokeLinejoin="round" strokeLinecap="round">
            <g stroke={ink} strokeWidth="2.6">
                <path fill={shell} d="M5.5 16h32l-1.6 19a4 4 0 0 1-4 3.6H11.1a4 4 0 0 1-4-3.6z"/>
                <path fill="#D4C2FB" d="M7.4 8.5h28.2c2.2 0 3 1 3.6 3l1 4.5a2.3 2.3 0 0 1-2.3 2.8H5.1A2.3 2.3 0 0 1 2.8 16l1-4.5c.6-2 1.4-3 3.6-3Z"/>
                <path d="M13.5 24.5h6"/>
            </g>
            <path d="M37.5 35.5 44 42" stroke={ink} strokeWidth="5.5"/>
            <path d="M39.8 37.8 44 42" stroke="#FFCD72" strokeWidth="2.3"/>
            <circle cx="31.5" cy="29.5" r="8.6" fill="#FCFBFF" stroke={ink} strokeWidth="3"/>
            <path d="M27.5 29a4.3 4.3 0 0 1 3.4-3.6" stroke="#8D78E1" strokeWidth="2.4"/>
        </svg>
    );
}
