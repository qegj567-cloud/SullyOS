import React from 'react';

export type Festival = 'christmas'|'qixi'|'tiny'|'white'|'valentine';

// 同一套五枚邮票，选人页沿用本次活动的图案。
export function MomentArt({kind}:{kind:Festival}) {
    return <svg viewBox="0 0 124 128" focusable="false" aria-hidden="true" className="sm-stamp">
        <rect x="7" y="6" width="110" height="116" fill="#fffaf0"/>
        <rect x="7" y="6" width="110" height="116" fill="none" stroke="#fffaf0" strokeWidth="9" strokeDasharray="6 4"/>
        <rect x="13" y="12" width="98" height="104" fill="var(--sky)"/>
        {kind==='christmas'?<>
            <circle cx="79" cy="42" r="18" fill="#ffdf97"/>
            <path fill="#ffe9b6" d="m33 20 2 6 6 2-6 2-2 6-2-6-6-2 6-2zm64 38 2 5 4 1-4 2-2 5-1-5-5-2 5-1z"/>
            <path d="M13 89Q53 63 111 94V116H13Z" fill="#95baab"/>
            <path d="M13 99Q62 77 111 90V116H13Z" fill="#fcf4db"/>
            <path d="M25 94V71L47 52 75 62 91 77V94Z" fill="#bb4844"/>
            <path d="M24 94V70L47 51 64 72V94Z" fill="#e76f59"/>
            <path d="M48 53H76L96 75 65 73Z" fill="#874533"/>
            <path d="M68 56V42H78V57Z" fill="#d9574e"/>
            <path d="M21 72 46 48 76 49 96 72H66L47 57 26 77Q20 79 21 72" fill="#fff9e7"/>
            <path d="M39 94V80a6 6 0 0 1 12 0v14M71 80h6v7h-6zm9 0h6v7h-6z" fill="#ffe19a"/>
            <path fill="#185147" d="m27 67-12 29h24zm64 5-14 28h27z"/>
            <path d="M13 101Q35 91 60 100T111 100V116H13Z" fill="#fffdf3"/>
            <g fill="#fff7db">{[[27,47],[43,36],[54,20],[101,29],[49,107],[83,19],[19,58]].map(([x,y])=><circle key={x} cx={x} cy={y} r="2"/>)}</g>
        </>:kind==='qixi'?<>
            <path d="M80 25A36 36 0 1 0 96 81 35 35 0 0 1 80 25" fill="#ffe3a4"/>
            <path d="m79 44 5 10 12 1-9 8 2 11-10-6-11 6 3-11-9-8 12-1Z" fill="#f8b491"/>
            <path d="M13 94Q30 76 46 94Q49 84 63 91Q87 79 111 101V116H13Z" fill="#ccbef3"/>
            <path d="M13 105Q35 97 55 105Q83 88 111 100V116H13Z" fill="#eee3ff"/>
            <path d="m31 26 2 6 6 2-6 2-2 6-2-6-6-2 6-2zm65 1 2 6 6 2-6 2-2 6-2-6-6-2 6-2z" fill="#fffad7"/>
        </>:kind==='tiny'?<>
            <circle cx="62" cy="64" r="40" fill="#ffd9bf"/>
            <g fill="#b66b47"><circle cx="40" cy="42" r="13"/><circle cx="84" cy="42" r="13"/><circle cx="62" cy="60" r="29"/></g>
            <circle cx="62" cy="68" r="11" fill="#ffecce"/>
            <path d="M28 82H96V108H28Z" fill="#d34a58"/><path d="M56 82H68V108H56Z" fill="#ffca8f"/>
            <g fill="#482b37"><circle cx="51" cy="57" r="3"/><circle cx="73" cy="57" r="3"/><ellipse cx="62" cy="65" rx="4" ry="3"/></g>
            <g fill="#d78a59"><circle cx="40" cy="82" r="8"/><circle cx="84" cy="82" r="8"/></g>
        </>:kind==='white'?<>
            <g transform="rotate(17 60 60)"><rect x="34" y="24" width="56" height="80" rx="6" fill="#704436"/>
            {[0,1,2,3].map(i=><rect key={i} x={39+i%2*24} y={29+Math.floor(i/2)*24} rx="3" width="21" height="21" fill="#a66a48"/>)}
            <path d="M30 57H94V109H30Z" fill="#fff4de"/><path d="M30 66H94V71H30ZM30 93H94V98H30Z" fill="#e8af5b"/>
            <path d="M62 78C54 68 43 80 62 90C81 80 70 68 62 78Z" fill="#d05b48"/></g>
        </>:<>
            <path d="M24 59 62 29 100 59V99H24Z" fill="#ac3c4b"/>
            <path d="M35 46H89V91H35Z" fill="#fff5e5"/>
            <path d="M62 55C46 31 20 61 62 82 104 61 78 31 62 55" fill="#db4358"/>
            <path d="M24 59 100 99H24Z" fill="#ffbf99"/><path d="M100 59 24 99H100Z" fill="#ffd8b6"/>
            <path d="M24 99 62 73 100 99Z" fill="#ffe8c7"/>
        </>}
    </svg>;
}
