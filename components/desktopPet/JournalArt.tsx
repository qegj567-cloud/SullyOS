import React from 'react';

function Star({x, y, r=4}:{x:number;y:number;r?:number}){
    return <path transform={`translate(${x} ${y}) scale(${r/8})`}
        d="M0-11Q1-1 8 0Q1 1 0 11Q-1 1-8 0Q-1-1 0-11Z"/>;
}

function Blossom({x,y,s=1}:{x:number;y:number;s?:number}){
    return <g transform={`translate(${x} ${y}) scale(${s})`}>
        {[0,72,144,216,288].map(angle=><ellipse key={angle} transform={'rotate('+angle+')'} cy="-5" rx="3.1" ry="5" fill="var(--diary-bloom)"/>)}
        <circle r="2.2" fill="#eeb777"/>
    </g>;
}

function Canopy(){
    return <g>
        <path fill="var(--diary-cloud)" d="M0 11Q24-3 37 22 70 15 84 50L122 65Q51 48 0 72Z"/>
        <path fill="var(--diary-mist)" d="M0 63Q48 41 103 56Q49 47 0 88Z"/>
        <g fill="var(--diary-leaf)">
            <path d="M-8 51Q32 17 80 33Q37 22-4 54M22 34Q6 30 2 15Q21 17 22 34M49 29Q33 21 34 8Q50 14 49 29M62 29Q80 16 91 28Q77 34 62 29"/>
            <path d="M14 42Q31 42 35 36Q31 51 14 42M47 31Q43 43 32 46Q36 34 47 31M61 31Q63 45 79 46Q72 34 61 31M14 49Q21 61 8 73Q3 58 14 49"/>
        </g>
        <Blossom x={25} y={24} s={.97}/><Blossom x={55} y={31} s={.8}/><Blossom x={8} y={47} s={.63}/>
        <g fill="var(--diary-gold)"><Star x={83} y={11}/><Star x={30} y={59} r={6}/><Star x={104} y={38} r={3}/></g>
        <g fill="var(--diary-bloom)"><Star x={100} y={26}/><Star x={54} y={56}/><circle cx="42" cy="61" r="1.4"/></g>
    </g>;
}

export function JournalHeading(){
    return <div className="diary-heading">
        <svg viewBox="0 0 390 91" preserveAspectRatio="none" aria-hidden="true">
            <Canopy/><g transform="translate(390) scale(-1 1)"><Canopy/></g>
        </svg>
        <h2>手记</h2>
    </div>;
}

export function JournalQuill(){
    return <svg viewBox="0 0 130 50" aria-hidden="true" className="diary-quill">
        <path fill="var(--diary-mark)" d="M3 39Q15 36 39 38T81 37Q69 41 43 39T3 39M43 43Q52 41 67 43Q55 45 43 43Z"/>
        <path fill="var(--diary-feather)" d="M79 38Q83 21 93 16L89 23Q101 6 122 5Q115 23 101 27L109 26Q98 34 86 34Z"/>
        <path fill="var(--diary-mark)" d="M69 45Q87 29 116 10Q93 28 82 38Z"/>
        <g fill="var(--diary-gold)"><Star x={66} y={21} r={4}/><Star x={117} y={32} r={3}/></g>
    </svg>;
}

export function JournalCover(){
    return <svg className="diary-cover" viewBox="0 0 250 174" aria-hidden="true">
        <path fill="var(--diary-cloud)" d="M9 133Q15 103 45 111C25 71 65 43 93 60C131-17 201 40 192 86Q242 82 239 140Z"/>
        <ellipse cx="124" cy="141" rx="102" ry="8" fill="var(--diary-leaf)" opacity=".4"/>
        <g fill="var(--diary-leaf)">
            <path d="M53 129Q20 99 30 61Q55 82 53 129M62 133Q9 117 6 94Q39 101 62 133M197 130Q190 98 223 85Q223 109 197 130M200 135Q217 110 244 113Q231 133 200 135"/>
        </g>
        <path d="M47 73Q82 54 123 85Q164 55 201 73L210 135Q162 121 123 145Q84 123 38 135Z" fill="#6178b7"/>
        <path d="M50 68Q86 51 123 80Q164 51 198 68L204 129Q163 114 123 139Q84 114 44 129Z" fill="#e6eaff"/>
        <path d="M56 61Q90 48 123 80V139Q88 107 52 122Z" fill="#fdfaf5"/>
        <path d="M191 61Q156 48 123 80V139Q158 107 195 122Z" fill="#fffdf4"/>
        <path d="M83 58Q89 59 95 62L92 93L86 84L80 89Z" fill="#9faadd"/>
        <path d="M136 116Q143 70 161 57L154 79Q172 28 208 13Q208 43 179 66L198 55Q177 91 155 92Z" fill="#f8d9a2"/>
        <path d="M136 116Q148 82 202 22Q174 65 159 90Z" fill="#df9e78"/>
        <Blossom x={36} y={117}/><Blossom x={56} y={135} s={.82}/><Blossom x={209} y={129}/><Blossom x={218} y={116} s={.6}/>
        <g fill="var(--diary-gold)"><Star x={56} y={38} r={7}/><Star x={135} y={42} r={5}/><Star x={210} y={80} r={7}/><Star x={31} y={140}/></g>
    </svg>;
}
