import React from 'react';

const cream = '#fff1cf', red = '#e45750', gold = '#ffc95e';

// This silhouette also has to read at the size of the small fir beyond the glass.
export function Fir({sky,lights=true}:{sky:'sunset'|'night'|'midnight';lights?:boolean}) {
    const [base,mid,top,wood,berry,star]={
        sunset:['#20665d','#318373','#53a183','#874952',red,'#fff1a4'],
        night:['#196264','#287d76','#49998a','#764052',red,gold],
        midnight:['#163d51','#205266','#346c78','#392e42','#da5a58','#ffda80'],
    }[sky];
    return <g>
        <path fill={wood} d="M-9-46H8L9 0H-10Z"/>
        <path fill={base} d="M-1-169C-26-128-52-86-94-48Q-106-35-88-32Q-7-16 85-31Q104-34 93-47Q45-93-1-169Z"/>
        <path fill={mid} d="M-3-208Q-33-149-74-104Q-85-91-68-88Q4-76 68-88Q83-92 72-104Q26-156-3-208Z"/>
        <path fill={top} d="M-8-221Q-24-186-49-155Q-57-144-42-142Q-4-135 43-142Q55-144 46-156Q22-188 3-222Q-2-231-8-221Z"/>
        {lights&&<>
            <path fill={star} transform="translate(-3 -229) rotate(-8)"
                d="M-3-20Q0-26 3-20L8-8L21-6Q27-5 22 0L12 8L14 21Q15 26 10 23L0 17L-12 23Q-17 25-15 19L-12 7L-22-2Q-26-7-19-7L-8-8Z"/>
            <circle cx="-12" cy="-169" r="7.5" fill={cream}/>
            <circle cx="19" cy="-155" r="9.5" fill={berry}/>
            <circle cx="-35" cy="-113" r="10" fill={berry}/>
            <circle cx="13" cy="-103" r="7" fill={gold}/>
            <circle cx="47" cy="-66" r="8.5" fill={cream}/>
            <circle cx="-57" cy="-58" r="8" fill={gold}/>
            <circle cx="-12" cy="-68" r="7.5" fill={cream}/>
            <circle cx="9" cy="-43" r="10" fill={berry}/>
        </>}
    </g>;
}

function Spruce({x,y,s}:{x:number;y:number;s:number}) {
    return <path transform={`translate(${x} ${y}) scale(${s})`} fill="currentColor"
        d="M0-100Q-7-69-20-47L-13-49L-30-9Q-16-7-3-7V1H3V-7Q18-7 29-9L13-49L20-47Z"/>;
}

function Seal({ornament}:{ornament?:string}) {
    return <g transform="translate(276 285) rotate(-9)">
        <rect x="-34" y="-21" width="68" height="43" rx="3" fill="#f7c892"/>
        <path d="M-34-19Q-34-22-31-22H31Q34-22 34-19L3 4Q0 6-3 4Z" fill="#fff6d4"/>
        <circle r="10.5" fill="#c24140"/>
        <g fill={cream}>
            {ornament==='雪花'?<path d="M0-7V7M-6-4L6 4M-6 4L6-4" stroke={cream} strokeWidth="2"/>:
            ornament==='爱心'?<path d="M0 6Q-12-3-5-5Q-2-7 0-3Q3-8 6-5Q10-2 0 6"/>:
            ornament==='月亮'?<path d="M2-7A7 7 0 1 0 7 3Q-4 3 2-7"/>:
            <path d="M0-8L2-2L8-2L3 1L5 7L0 4L-5 7L-3 1L-8-2L-2-2Z"/>}
        </g>
    </g>;
}

// One place in two inks. The postmark and text live on the paper around the print.
export function Postcard({ornament}:{ornament?:string}) {
    const night=!!ornament;
    const [sky,peaks,hills,village,ice,snow,shade]=night
        ? ['#1c365a','#425f83','#304e73','#223e60','#9ebdd4','#e0edf4','#aec9df']
        : ['#f3a18e','#ba8492','#8d7288','#624e6c','#efc5bc','#f7ded4','#e3b8b4'];
    return <svg className={night?'fv-tree':'fv-cover-scene'} viewBox="0 0 520 342" aria-hidden>
        <rect width="520" height="342" fill={sky}/>
        <circle cx="109" cy="82" r="37" fill="#fff0bf"/>
        <path d="M0 171L55 131L117 167L196 102L223 124L239 114L333 177L421 121L451 139L520 95V232H0Z" fill={peaks}/>
        <path d="M146 143L196 102L222 123L202 119L192 131L185 126Z M478 122L520 95V110L514 115L507 112Z" fill={ice}/>
        <path d="M0 136Q69 149 123 177Q158 196 204 174Q238 159 261 161Q382 187 520 144V251H0Z" fill={hills}/>
        <path d="M0 212Q130 227 239 207T520 206V310H0Z" fill={ice}/>
        <g fill={village}>
            <path d="M38 222V203L57 189L78 203V221ZM80 223V192L102 175L121 192V223ZM130 222V177H158V222ZM128 176L144 130L160 176ZM167 221V201L186 184L206 201V220ZM212 218V196L229 182L246 196V215Z"/>
            <path d="M37 204L57 188L79 204M78 192L102 174L123 193M165 201L186 183L208 202M210 196L229 181L248 197" fill="none" stroke={snow} strokeWidth="5" strokeLinejoin="round"/>
            <circle cx="144" cy="187" r="6.5" fill={gold}/>
            <path d="M144 182V187L140 189" stroke={village} strokeWidth="1.8" fill="none"/>
            <path fill={cream} d="M54 205h7v9h-7ZM88 195h7v11h-7ZM105 195h7v11h-7ZM140 202h8v11h-8ZM182 202h8v9h-8ZM224 196h7v8h-7Z"/>
        </g>
        <path d="M0 221Q136 193 264 234L520 177V342H0Z" fill={snow}/>
        <g color={village}>
            <Spruce x={16} y={243} s={1.02}/><Spruce x={45} y={238} s={.65}/>
            <Spruce x={475} y={226} s={1.13}/><Spruce x={510} y={227} s={.86}/>
        </g>
        <path d="M0 253Q90 269 238 235T520 209V342H0Z" fill={shade}/>
        <path d="M0 268Q80 282 224 253T520 231V342H0Z" fill={snow}/>
        <g fill={shade}>
            <ellipse cx="348" cy="283" rx="115" ry="9"/>
            <ellipse cx="190" cy="284" rx="29" ry="5"/>
            <ellipse cx="78" cy="281" rx="43" ry="6"/>
            {Array.from({length:5},(_,i)=><ellipse key={i} rx="6" ry="2.6" transform={`translate(${164-i*23} ${298+i*9+i%2*5}) rotate(-21)`}/>)}
        </g>
        <g transform="translate(350 284)"><Fir sky={night?'night':'sunset'}/></g>
        <g transform="translate(81 281)">
            <path fill="#cf4246" d="M-20 0V-63Q-20-83 0-83Q20-83 20-63V0Z"/>
            <path fill="#a93642" d="M-24-6H24V1H-24ZM-23-65H23V-60H-23Z"/>
            <path d="M-21-68Q-18-89 3-87Q18-85 22-71L7-70L1-66L-7-70Z" fill="#fff8ea"/>
            <rect x="-12" y="-51" width="24" height="5" rx="2" fill="#612e42"/>
            <path d="M-11-37H11V-24H-11Z" fill={cream}/>
            <path d="M-11-37L0-29L11-37" stroke="#cf4246" strokeWidth="2" fill="none"/>
        </g>
        <g transform="translate(194 283)">
            <circle cx="-19" cy="-8" r="6.5" fill="#fffcf3"/>
            <path d="M-16-3Q-17-17-8-25Q-18-30-12-42Q-26-67-19-70Q-13-73-3-48Q-6-76 2-76Q8-76 6-48Q20-45 21-34Q19-26 10-25Q17-8 14-5Q24 1 12 1H-8Z" fill="#fffcf3"/>
            <circle cx="12" cy="-38" r="2.2" fill="#362c49"/>
            <ellipse cx="7" cy="-32" rx="4" ry="2.7" fill="#ffb19d"/>
            <path d="M-8-25Q1-21 11-25M-6-24Q-18-34-38-26T-57-27" stroke="#d94949" strokeWidth="8" fill="none" strokeLinecap="round"/>
        </g>
        <g transform="translate(380 293)">
            <rect x="0" y="-42" width="51" height="42" rx="2" fill="#d94b50"/>
            <path d="M-3-44H54V-34H-3Z" fill="#f37765"/>
            <path d="M21-44H30V0H21Z" fill={gold}/>
            <path d="M25-44Q3-42 7-53T25-44Q45-65 45-53T25-44Z" stroke={gold} fill="none" strokeWidth="4"/>
        </g>
        <Seal ornament={ornament}/>
        <g fill="#fff7df">
            {[[42,67],[188,41],[265,102],[433,62]].map(([x,y])=><path key={x} transform={`translate(${x} ${y})`} d="M0-9Q1-1 6 0Q1 1 0 9Q-1 1-6 0Q-1-1 0-9"/>)}
            {[[20,28],[57,108],[102,15],[158,54],[169,105],[221,80],[245,27],[278,55],[296,21],[397,98],[452,120],[475,36],[494,84],[98,145],[56,173],[233,149],[327,19],[415,147],[512,126]].map(([x,y],i)=>
                <circle key={i} cx={x} cy={y} r={i%3?2:3.3}/>)}
        </g>
    </svg>;
}
