import React from 'react';

// A single, slightly slanted finger stroke per digit. The patch of mist stays
// on the pane while each mark is written, then clouds over again.
const strokes = [
    'M5-20C-7-21-17 3-12 15C-8 26 3 21 9 8C15-6 14-19 5-20Q2-20 0-17',
    'M-11-9Q-1-14 7-21Q2-3-2 19Q-3 23 2 19',
    'M-11-11C-3-27 16-24 11-9C8 1-8 12-14 19C-20 26-16 12-7 15Q6 21 15 16',
    'M-10-14C-4-22 16-24 12-15Q8-6-4-2C4-5 14-2 8 11C2 22-11 26-14 15',
    'M-1-21Q-6-12-15 4C-6 3 14 7 15 1Q15-3 10-2Q6-1 4 20',
    'M15-19Q5-17-5-19L-11-2C3-13 18 0 7 14Q-6 28-14 14',
    'M14-21C-3-18-18 9-9 18C-2 26 12 14 10 5C8-3-4-4-10 6',
    'M-14-15Q-6-20 13-18Q0-1-5 20',
    'M-2 0C-21-11-2-25 8-18C23-8-12 1-12 14C-12 28 14 21 9 9Q6 4-3-1',
    'M12-14C9-32-19-10-10 0C-3 8 9-4 12-15Q9 7-7 21',
];
const glint = 'M0-5Q.5-.5 3.5 0Q.5.5 0 5Q-.5.5-3.5 0Q-.5-.5 0-5';

export function Starlight({ n, duration }: { n: number; duration: number }) {
    return <div className="fv5-count" data-number={n}>
        <div className="fv5-digit" aria-live="polite" aria-atomic="true">
            <span>{n}</span>
            <svg viewBox="-100 -50 200 100" aria-hidden="true">
                <g fill="#ffedcb">
                    <path className="fv5-spark" d={glint} transform="translate(-51 8)"/>
                    <path className="fv5-spark" d={glint} transform="translate(42 -19) scale(.84)"/>
                    <circle cx="-40" cy="1" r="1" opacity=".72"/>
                    <circle cx="47" cy="14" r="1.2" opacity=".5"/>
                    <circle cx="62" cy="7" r=".8" opacity=".62"/>
                </g>
                <g className="fv5-figures" key={n} style={{ animationDuration: duration + 'ms' }}
                    fill="none" stroke="#fff9ef" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                    {String(n).split('').map((d, i) => <path key={i} d={strokes[Number(d)]} pathLength="1"
                        transform={n === 10 ? 'translate('+(i ? 10 : -15)+' 0)' : undefined}/>)}
                </g>
            </svg>
        </div>
    </div>;
}
