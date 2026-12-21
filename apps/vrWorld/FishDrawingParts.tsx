import React from 'react';

// Flat cutouts, like the patisserie glaze and fruit. Each silhouette, shadow and
// highlight has its own fill, so small thumbnails need no outlines or filters.
export type FishDrawing = {
    hat: [x: number, y: number];
    art: React.ReactNode;
};

export function Eye({ x, y }: { x: number; y: number }) {
    return <g transform={`translate(${x} ${y})`}>
        <ellipse rx="4.2" ry="5" fill="#614d50"/>
        <circle cx="-1.1" cy="-1.8" r="1.25" fill="#fff9ec"/>
    </g>;
}

export const Sparkle = ({ x, y, size = 1 }: { x: number; y: number; size?: number }) =>
    <path transform={`translate(${x} ${y}) scale(${size})`} fill="#fffbe8"
        d="M-1-8Q0-11 1-8Q2-2 7-1Q10 0 7 1Q2 2 1 8Q0 11-1 8Q-2 2-7 1Q-10 0-7-1Q-2-2-1-8Z"/>;
