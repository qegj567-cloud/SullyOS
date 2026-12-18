import React, {useId} from 'react';

function Glint({x,y,r=5}:{x:number;y:number;r?:number}){
    return <path transform={`translate(${x} ${y}) scale(${r/10})`} d="M0-12C1-3 2-1 9 0 2 1 1 3 0 12-1 3-2 1-9 0-2-1-1-3 0-12Z"/>;
}

// A pair of translucent cut-paper arcades leave the middle of the page open.
function Arcade(){
    return <>
        <path fill="var(--j-stone)" d="M0 0H195C155 12 101 20 75 55 49 89 55 145 50 243H0Z"/>
        <path fill="var(--j-lace)" d="M0 0H181C108 17 73 37 56 75 42 107 53 172 45 230L35 229 36 100Q35 51 0 34Z"/>
        <path fill="var(--j-lace)" d="M192 0Q57 31 57 116v98h-4V112Q55 27 192 0M4 0Q51 24 47 86 54 28 145 0H130Q66 13 51 47 46 17 21 0Z"/>
        <path fill="var(--j-stone)" d="M0 10Q44 25 40 115L32 109Q30 54 0 44ZM58 0Q66 20 53 35 52 15 34 0M66 25Q75 5 100 0H71Z"/>
        <path fill="var(--j-lace)" d="M0 56Q30 65 30 138v92H0v-7h24V133Q26 79 0 56M0 74Q20 95 19 155v40H0Z"/>
        <path fill="var(--j-gold)" opacity=".58" d="M48 90Q52 33 126 14 57 33 48 90M47 41l3 8-3 16-3-16Z"/>
        {[ [18,34,54],[69,35,33] ].map(([x,y,l],i)=>
            <g key={i} transform={`translate(${x} ${y})`} fill="var(--j-metal)">
                <path opacity=".56" d={`M-.45 0h.9v${l}h-.9z`}/>
                <circle cy={l-9} r="1.45"/>
                {i===1?<Glint x={0} y={l} r={7}/>:<path d={`M0 ${l-6}l2.5 6L0 ${l+8}l-2.5-8Z`}/>}
            </g>)}
        <g fill="var(--j-star)">
            <Glint x={79} y={111} r={4}/><Glint x={123} y={60} r={3}/><Glint x={13} y={107} r={6}/>
            <Glint x={40} y={169} r={5}/><Glint x={146} y={28} r={4}/>
        </g>
    </>;
}

export function JourneyVault(){
    const id='journey'+useId().replace(/\W/g,'');
    return <svg className="journey-vault" preserveAspectRatio="none" viewBox="0 0 390 256" aria-hidden="true">
        <defs>
            <linearGradient id={id} x2="0" y2="1">
                <stop stopColor="white" stopOpacity=".4" offset="0"/><stop stopColor="white" offset=".29"/>
                <stop stopColor="white" stopOpacity="0" offset=".86"/>
            </linearGradient>
            <mask id={id+'m'}><rect width="390" height="256" fill={'url(#'+id+')'}/></mask>
        </defs>
        <g mask={'url(#'+id+'m)'}>
            <Arcade/><g transform="translate(390) scale(-1 1)"><Arcade/></g>
            <g fill="var(--j-star)">
                {Array.from({length:48},(_,i)=><circle key={i} cx={i*83%390} cy={7+i*i*19%177} r={.46+i%4*.22} opacity={.4+i%5*.13}/>)}
            </g>
        </g>
    </svg>;
}

export function Plume(){
    return <svg className="journey-plume" aria-hidden="true" viewBox="0 0 77 34" fill="currentColor">
        <path d="M0 19Q37 16.5 73 19 37 21.5 0 19M67 19Q58 18 48 5 61 5 67 19M57 16C39 18 34 8 24 6 39 4 47 9 57 16M63 21Q57 31 42 29 50 21 63 21M44 21Q39 27 30 26 33 22 44 21"/>
        <g fill="var(--j-metal)"><Glint x={73} y={19} r={5}/><Glint x={18} y={9} r={3}/><circle cx="25" cy="24" r="1.3"/></g>
    </svg>;
}

function Coast(){
    return <>
        <path fill="var(--j-cloud)" d="M0 1Q22-4 24 22Q39 15 47 36Q74 28 85 52Q108 48 125 65L168 74H0Z"/>
        <path fill="var(--j-foam)" opacity=".8" d="M0 32Q10 14 20 30Q42 27 44 46Q59 43 70 54Q97 50 114 62L160 71H0Z"/>
        <path fill="var(--j-island)" d="M0 26 28 45 36 41 89 68 101 66 159 74H0Z"/>
        <path fill="var(--j-light)" d="M0 86 98 84 86 87H61L49 90ZM84 105 126 102 147 105ZM38 134 117 133 73 136Z"/>
        <g fill="var(--j-leaf)">
            <path d="M0 106Q38 132 36 193Q14 168 0 106M12 193Q27 120 76 108 69 142 12 193M21 199Q39 158 99 158 76 180 21 199M10 197Q-16 127 0 130Z"/>
            <path d="M4 207Q4 117 55 73Q11 129 12 208M2 182Q49 141 77 147Q34 152 2 190"/>
        </g>
        <g fill="var(--j-sprig)">
            <path d="M0 144Q18 152 20 191Q11 184 0 171M0 208Q39 181 83 181L145 208ZM3 213Q5 172 56 144 45 172 3 213M1 208Q17 128 0 120Z"/>
            <path d="M46 87Q66 83 63 69 50 64 46 87M42 95Q30 83 35 68 47 72 42 95M45 94Q56 86 71 92 61 101 45 94"/>
        </g>
        {[[14,128,1],[44,165,.86],[73,146,.55],[28,107,.58],[89,183,.71],[55,80,.63]].map(([x,y,s],i)=>
            <g key={i} transform={`translate(${x} ${y}) scale(${s}) rotate(${i*25})`}>
                {[0,72,144,216,288].map(a=><ellipse key={a} transform={'rotate('+a+')'} cy="-5.8" rx="3.5" ry="5.6" fill="var(--j-flower)"/>)}
                <circle r="2.35" fill="#f8c589"/>
            </g>)}
        <g fill="var(--j-star)"><Glint x={17} y={25} r={5}/><Glint x={72} y={65} r={6}/><Glint x={94} y={111} r={4}/><Glint x={30} y={148} r={3}/></g>
    </>;
}
export function JourneyShore(){
    return <svg aria-hidden="true" className="journey-shore" viewBox="0 0 390 210" preserveAspectRatio="none">
        <Coast/><g transform="translate(390) scale(-1 1)"><Coast/></g>
        <path opacity=".72" fill="var(--j-light)" d="M78 119 123 117 132 119ZM260 119 310 116 294 119ZM83 146h42l-16 2ZM116 175H159L165 176 130 177ZM246 164H279L265 166Z"/>
    </svg>;
}

export function GuideHarbor(){
    return <svg viewBox="0 0 225 117" aria-hidden="true" fill="none">
        <circle cx="150" cy="49" r="36" fill="var(--j-moon)"/>
        <path fill="var(--j-cloud)" d="M57 74Q70 64 76 66 82 53 102 58 117 37 143 57L185 51Q193 32 224 32v43Z"/>
        <path fill="var(--j-leaf)" d="M19 88 71 71 83 78 117 63 150 81 198 49 225 78V89Z"/>
        <path fill="var(--j-foam)" d="M0 87 109 85 218 87 184 91 143 90 115 95 161 96 122 99 51 98 60 95 4 94 42 90Z"/>
        <path fill="var(--j-sprig)" d="M77 86 105 73 130 77 142 69 166 77 182 61 191 71 221 78 225 89Z"/>
        <path fill="var(--j-island)" d="M64 87 83 80 119 77 136 79 166 72 180 68 205 77 223 89Z"/>
        <path fill="var(--j-flower)" d="M132 41 145 41 152 79H125Z"/>
        <path fill="var(--j-spire)" d="M141 41H145L152 79H144ZM129 54H147L149 62H127ZM125 37H152L148 43H129Z"/>
        <path fill="#ffe1a6" d="M130 27H147V37H130Z"/>
        <path fill="var(--j-spire)" d="M125 27 138 16 152 27H148V38H145V27H132V38H129V27ZM141 77H135V70Q138 65 141 70Z"/>
        <path fill="var(--j-moon)" d="M136 29 25 46 136 35Z"/>
        <path fill="var(--j-flower)" d="M104 70H127V79H104Z"/>
        <path fill="var(--j-spire)" d="M100 71 115 60 130 71ZM147 81 165 50 178 81ZM170 81 182 45 193 81ZM181 82 192 55 202 82Z"/>
        <path fill="var(--j-light)" d="M68 91H151L108 94ZM86 102H174L158 104ZM40 99H67L55 100ZM109 109H130L118 111Z"/>
        <g fill="var(--j-metal)"><Glint x={139} y={12} r={6}/><Glint x={66} y={44} r={5}/><Glint x={209} y={25} r={4}/></g>
        <path fill="var(--j-spire)" d="M48 24Q53 23 57 26Q60 23 69 24 61 25 57 30 54 25 48 24M69 17Q74 16 77 19Q80 16 86 17 80 18 77 22 74 18 69 17"/>
    </svg>;
}

export function LetterMark(){
    return <svg viewBox="0 0 96 48" fill="currentColor" aria-hidden="true">
        <g opacity=".53">
            {[15,20,25,30].map(y=><path key={y} transform={'translate(0 '+y+')'} d="M0 0Q8-5 24-1T52-1Q41 5 24 1T0 0"/>)}
        </g>
        <path d="M55 29 71 7 69 30ZM73 11 84 27 72 29ZM51 31Q71 35 88 29L80 37H58Z"/>
        <path opacity=".7" d="M51 39Q68 38 88 39 65 41 51 39M61 42H81L68 44Z"/>
        <Glint x={84} y={10} r={6}/><Glint x={55} y={16} r={3}/>
    </svg>;
}

export function PrintLock(){
    return <svg viewBox="0 0 171 133" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <g fill="var(--j-leaf)" opacity=".86">
            <path d="M0 0H171V133H150V65Q150 24 86 0Q21 24 21 65V133H0Z"/>
            <path d="M27 133V65Q27 29 86 6Q32 33 32 65V133ZM145 133V65Q145 29 86 6Q140 33 140 65V133Z"/>
        </g>
        <path fill="var(--j-foam)" d="M0 98Q12 74 38 94Q43 88 59 99L90 127Q125 83 142 88Q151 76 171 74V133H0Z"/>
        <path fill="var(--j-cloud)" d="M0 89Q38 85 46 114Q60 106 72 121H98Q109 98 131 105Q146 83 171 99V133H0Z"/>
        <g fill="var(--j-star)"><Glint x={23} y={60} r={4}/><Glint x={116} y={48} r={4}/><Glint x={136} y={83} r={6}/><Glint x={64} y={72} r={4}/></g>
        <path fill="var(--j-metal)" d="M85 6H86V27H85Z"/><g fill="var(--j-metal)"><Glint x={85.5} y={25} r={6}/></g>
        <path fill="currentColor" fillRule="evenodd" d="M77 57V51a8.5 8.5 0 0 1 17 0v6h1a4 4 0 0 1 4 4v13q-13 9-27 0V61a4 4 0 0 1 4-4Zm4 0h9V51a4.5 4.5 0 0 0-9 0Zm4.5 4-1.7 4L80 67l3.8 2 1.7 5 1.7-5 3.8-2-3.8-2Z"/>
    </svg>;
}
