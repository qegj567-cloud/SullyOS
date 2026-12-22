import React from 'react';

// One continuous stroke for each numeral, in the same space as the two stars.
const strokes = [
    'M4-20C-14-23-20 20-3 21C13 22 18-18 4-20',
    'M-10-10Q1-18 5-21L-2 21',
    'M-12-10C-7-26 15-22 10-8Q8-1-14 20Q-3 16 12 19',
    'M-10-15Q1-22 12-20Q9-14-2-3C19-9 11 22-8 20Q-12 20-14 15',
    'M6-22L-14 5L15 2Q6 3 8-9L5 21',
    'M13-20Q3-18-7-19L-11-3C16-17 14 20-5 20Q-11 20-14 14',
    'M12-21C-4-16-22 19-4 20C12 21 15-10-7-1',
    'M-12-19Q0-17 14-21Q1 0-5 21',
    'M-3 0C-21-10-4-24 6-19C24-8-23 5-11 17C0 29 26 8-3 0',
    'M10-13C6-30-18-14-11-2C-6 7 6-2 10-13Q7 2-5 21',
];
const trail = 'M-140-19C-115 9-64-7-74-19C-83-30-98-5-64 9Q-35 22 0 34';

function Tail({progress, right}: {progress:number; right:boolean}) {
    return <g transform={right ? 'scale(-1 1)' : undefined} color={right ? '#ffceab' : '#bde8ff'}>
        <path d={trail} fill="none" stroke="currentColor" strokeWidth=".8" strokeDasharray=".8 4" strokeLinecap="round" opacity=".42"/>
        <path className="fv5-tail" d={trail} fill="none" stroke="currentColor" strokeWidth="1.05"
            pathLength="1" strokeDasharray="1" strokeDashoffset={1-progress}/>
        <g className="fv5-comet" style={{offsetPath:'path("'+trail+'")', offsetDistance: progress*100+'%'}}>
            <circle r="9" fill="currentColor" opacity=".12"/>
            <path fill="currentColor" d="M0-9Q1-1 7 0Q1 1 0 9Q-1 1-7 0Q-1-1 0-9"/>
            <circle r="2" fill="#fffee8"/>
        </g>
    </g>;
}

export function Starlight({n, name}: {n:number; name:string}) {
    const progress = (11-n)/10;
    const companion = Array.from(name).length > 8 ? '身边的人' : name;
    const caption = n > 7 ? '街上的人都仰着头，等第一朵烟花。'
        : n >= 5 ? '玻璃的倒影里，'+companion+'在看你。' : '这一次，两个声音落在了一起。';
    return <div className="fv5-count" data-number={n}>
        <div className="fv5-digit" aria-live="polite" aria-atomic="true">
            <span>{n}</span>
            <svg viewBox="0 0 300 100" aria-hidden>
                <g transform="translate(150 50)">
                    <Tail progress={progress} right={false}/>
                    <Tail progress={progress} right/>
                    <g className="fv5-figures" key={n} fill="none" stroke="#fff2d4" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                        {String(n).split('').map((d,i) => <path key={i} d={strokes[Number(d)]} pathLength="1"
                            transform={n === 10 ? 'translate('+(i ? 13 : -14)+' 0)' : undefined}/>)}
                    </g>
                    {n === 1 && <path className="fv5-starlet" d="M0 22L3 30L12 31L5 37L7 45L0 41L-7 45L-5 37L-12 31L-3 30Z" fill="#ffe496"/>}
                </g>
            </svg>
        </div>
        <p key={caption}>{caption}</p>
    </div>;
}
