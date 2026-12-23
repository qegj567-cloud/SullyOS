import React from 'react';

// Simple cut-paper shapes are shared by the ribbon, the puppets' bows and the scenery.
function Heart({ color = '#e55a6c' }: { color?: string }) {
    return <path fill={color} d="M0-5C-7-17-23-3-2 11Q0 13 3 10C22-4 8-15 0-5Z" />;
}
function Star({ color = '#ffc66d' }: { color?: string }) {
    return <path fill={color} d="M-2-9Q0-14 3-9L5-4Q18-4 8 3Q12 15 1 8Q-11 16-7 3Q-18-4-5-4Z" />;
}
function Bow({ color = '#e9677c', shade = '#c33c5d' }: { color?: string; shade?: string }) {
    return <>
        <path fill={color} d="M0 2Q-2 13-15 24L-14 17L-22 19Q-7 8-5 0M0 3Q3 14 19 21L16 15L22 14Q10 9 5-1"/>
        <path fill={shade} d="M-3 4L-9 4L-16 13L-5 8M1 4L9 11L14 12L6 3"/>
        <path fill={color} d="M0-1C-10-13-23-14-24-4S-13 8 0 3C17 9 25 5 24-6S9-13 0-1"/>
        <path fill={shade} d="M-3 1C-16-7-23 3-13 4ZM3 0C17-6 24 2 14 3Z"/>
        <rect x="-4" y="-4" width="9" height="10" rx="4" fill={color}/>
    </>;
}
function PartyPopper({ mint=false }: { mint?:boolean }) {
    const ribbon = mint ? '#68ae9f' : '#ed6d83';
    return <>
        <path fill={ribbon} d="M-20-53L-3-2Q0 5 3-2L20-53Z"/>
        <path fill="#ffdb86" d="M-16-41Q5-40 20-53L15-38Q3-30-13-31ZM-9-19Q4-20 10-25L7-15Q3-12-6-11Z"/>
        <ellipse cy="-53" rx="20" ry="6" fill={mint?'#418f82':'#c44666'}/>
        <g strokeWidth="5" fill="none" strokeLinecap="round">
            <path stroke={ribbon} d="M0-56C-7-85 24-81 13-71S-8-87 6-106"/>
            <path stroke="#e9a043" d="M-9-61Q-18-81-32-78M16-59Q29-72 40-62"/>
        </g>
        <path fill="#fa8d83" d="M-24-101L-14-97L-17-90L-27-93ZM22-83L26-92L33-89L29-80Z"/>
        <circle cx="33" cy="-47" r="4" fill={ribbon}/>
        <circle cx="-42" cy="-70" r="3" fill="#ecae55"/>
    </>;
}

function BadgeIcon({ kind }: { kind:number }) {
    switch (kind) {
        case 1:
            return <g stroke="#fff9e8" strokeWidth="4.8" strokeLinecap="round">
                {[0,60,120,180,240,300].map(a => <path key={a} transform={'rotate('+a+')'} d="M0 0V-30M-7-23L0-15L7-23" />)}
            </g>;
        case 2:
            return <>
                <path fill="#fff2b2" d="M5-29C-14-19-7 15 28 11C15 44-29 30-30 1C-30-19-10-32 5-29"/>
                <g transform="translate(16 -15) rotate(12)"><Star color="#fff8e8" /></g>
            </>;
        case 3: return <g transform="scale(2.66) rotate(-6)"><Heart color="#fff0cd" /></g>;
        default: return <g transform="scale(2.61) rotate(7)"><Star color="#fff7ce" /></g>;
    }
}

export function Medal({ kind, flipped }: { kind:number; flipped:boolean }) {
    return <svg viewBox="0 0 370 228" aria-hidden="true" className="ft-medal">
        <path fill="#ffdfa1" d="M61 166C21 130 75 97 104 99C66 33 140 30 161 45C200-9 255 16 250 56C314 33 322 91 295 106C387 134 303 210 236 182Q115 216 61 166" opacity=".47" />
        <path fill="#ffedc2" d="M0 167Q47 147 122 171Q245 190 301 157Q344 145 370 157V195Q292 211 189 199Q76 212 0 190"/>
        <g transform="translate(27 161) rotate(34)"><PartyPopper /></g>
        <g transform="translate(349 158) rotate(-43) scale(.93)"><PartyPopper mint /></g>
        <path fill="#fff8e4" d="M0 168C59 150 56 187 162 178S331 149 370 174V228H0"/>
        {[[23,88,.73],[90,39,1.1],[265,22,.72],[345,100,.9],[70,195,.55],[291,198,.7],[339,51,.42],[40,24,.55]].map(([x,y,s],i) =>
            <g key={i} transform={`translate(${x} ${y}) scale(${s}) rotate(${i*15})`}>
                <g className="ft-spark" style={{animationDelay:-i*.32+'s'}}>{i%3===0 ? <Heart color="#f28994" /> : <Star color="#e7a34b" />}</g>
            </g>)}
        <g transform="translate(185 116)">
            <g key={kind + String(flipped)} className="ft-present">
                <path fill="#ca3956" d="M-36 18C-45 54-70 68-89 73L-62 79L-61 100Q-12 82-5 38L4 41Q15 82 53 100L58 78L84 77Q48 55 38 9"/>
                <path fill="#ed5c71" d="M-34 22Q-53 72-78 74L-62 79L-61 92Q-22 69-16 34M13 39Q22 76 53 90L58 78L74 78Q48 63 33 26"/>
                <g transform="translate(0 -63) scale(3.12 2.97) rotate(-4)"><Bow /></g>
                <g transform={flipped ? 'rotate(-12)' : 'rotate(5)'}>
                    {Array.from({length:16}, (_,i) => <circle key={i} cy="-52" r="14" transform={'rotate('+i*22.5+')'} fill="#eea249"/>)}
                    <circle r="59" fill="#ffd47b"/>
                    <circle r="53.5" fill="none" stroke="#fff3bb" strokeWidth="4.5" strokeDasharray=".5 8" strokeLinecap="round"/>
                    <circle r="46" fill="#dc8939" />
                    <circle r="44" cy="1.5" fill={['#ee895a','#8cb9b7','#7781ac','#ee7280'][kind]}/>
                    <path d="M-38-14Q-29-36-8-38" stroke="#fff6d7" strokeWidth="4" strokeLinecap="round" opacity=".73" fill="none"/>
                    <BadgeIcon kind={kind}/>
                </g>
                <g transform="translate(-60 -16) scale(.8)"><Star color="#fff9da"/></g>
                <g transform="translate(51 37) scale(.58)"><Star color="#fff9da"/></g>
            </g>
        </g>
    </svg>;
}

export function GoldenLetter({ open }: { open:boolean }) {
    return <svg viewBox="0 0 246 158" aria-hidden="true" className="ft-letter">
        <ellipse cx="123" cy="149" rx="95" ry="6" fill="#f9e5bb" />
        <g transform="rotate(-4 123 85)">
            <rect x="44" y="52" width="158" height="91" rx="7" fill="#e49940"/>
            {open && <>
                <path className="ft-flap" fill="#f6bc54" d="M44 56L115 9Q123 4 131 9L202 56Z"/>
                <g className="ft-note">
                    <rect x="53" y="34" width="140" height="94" rx="4" fill="#fffef0" />
                    <path d="M61 101V42H184V101" stroke="#f5b673" strokeWidth="2" fill="none" strokeDasharray="4 3"/>
                    <g transform="translate(123 60) rotate(-4)"><Star/></g>
                    <path strokeLinecap="round" stroke="#f7c3b0" d="M76 65H102M145 65H170M85 57H101M146 57H162" strokeWidth="4"/>
                </g>
            </>}
            <path fill="#ffce60" d="M44 54L132 97L202 54V135Q202 143 195 143H51Q44 143 44 136"/>
            <path fill="#ffda83" d="M46 140L115 86Q123 80 130 86L201 141Q199 144 190 144H53Q45 144 46 140"/>
            {!open && <path d="M45 55Q48 51 55 51H194Q202 51 202 55L131 105Q123 110 115 105" fill="#ffe197"/>}
            <g transform={open ? 'translate(123 116) rotate(12)' : 'translate(123 93)'}>
                <circle r="18" fill="#d9485e"/><circle r="15" fill="#f76e77"/>
                <g transform="scale(.87)"><Heart color="#fff3cf"/></g>
            </g>
        </g>
        <g transform="translate(23 103) scale(.7)"><g className="ft-spark"><Star /></g></g>
        <g transform="translate(222 46)"><g className="ft-spark"><Star /></g></g>
        <g transform="translate(207 132) rotate(9) scale(.9)"><Bow /></g>
    </svg>;
}

type ActorProps = { cat: boolean; surprised: boolean };
function Face({ cat, surprised }: ActorProps) {
    return <>
        {cat ? <>
            <path fill="#fff3d0" d="M-41-11Q-43-50-33-45L-12-31Q0-34 14-31Q37-52 39-42L42-9Q58 33 0 35Q-57 34-41-11"/>
            <path fill="#a6a5b2" d="M-41-11Q-43-50-33-45L-12-31L-5-32Q-5-9-42-6"/>
            <path fill="#ee9e65" d="M17-33Q37-52 39-42L42-9Q20-7 17-33"/>
            <path fill="#f79e93" d="M-36-24L-35-38L-23-29M25-29L34-38L36-23"/>
            <g transform="translate(-17 -32) scale(.85) rotate(13)"><Bow /></g>
            <path d="M-35 6L-48 4M-34 12L-46 15M36 6L48 4M35 12L47 14" fill="none" stroke="#c48b70" strokeWidth="2.5" strokeLinecap="round"/>
        </> : <>
            <path fill="#ef9555" d="M-36-15Q-49-57-38-48L-13-29Q1-33 14-29Q46-59 42-43L37-14L48 5Q34 34 0 35Q-35 34-49 5"/>
            <path fill="#ffdae0" d="M-34-21L-37-40L-23-27M35-21L36-39L24-26"/>
            <path fill="#ffeac1" d="M-49 5Q-31-5-6 12L0 8L6 12Q32-6 48 5Q34 34 0 35Q-35 34-49 5"/>
            <g transform="translate(2 -28) rotate(10)">
                <path fill="#cf3b53" d="M-19 3Q-16-21 1-27Q20-35 27-12Q12-22 16 2"/>
                <circle cx="27" cy="-11" r="6" fill="#ffedc8"/>
                <rect x="-22" y="-5" width="41" height="11" rx="5.5" fill="#fff2d0"/>
            </g>
        </>}
        {[-1,1].map(sign => <g transform={'scale('+sign+' 1)'} key={sign}>
            {surprised ? <path d="M24-4L14 0L24 3" stroke="#623e40" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3.5" fill="none" /> :
                <><ellipse cx="18" cy="0" rx="3.5" ry="4.8" fill="#573539"/><circle cx="17" cy="-2" r="1.3" fill="white" /></>}
            <ellipse cx="25" cy="10" rx="6" ry="3.6" fill="#fc988e"/>
        </g>)}
        <path fill="#764345" d="M-5 5Q0 3 5 5Q5 9 0 10Q-5 8-5 5"/>
        {surprised ? <ellipse cx="0" cy="16" rx="5" ry="4" fill="#b35555" /> :
            <path stroke="#894e4b" strokeWidth="2.2" strokeLinecap="round" fill="none" d="M-7 13Q-3 17 0 11Q3 17 7 13"/>}
    </>;
}

export function Actor(props: ActorProps) {
    return <svg viewBox="-55 -58 110 100" aria-hidden="true"><Face {...props}/></svg>;
}

function Doll({ cat, surprised }: ActorProps) {
    const coat = cat ? '#eb667b' : '#539488';
    const paws = cat ? '#fff0d2' : '#faac5d';
    const boots = cat ? '#b43358' : '#714353';
    return <g className={cat?'ft-cat':'ft-fox'}>
        <path d="M-3-151L1-30" fill="none" stroke="#ffe3ab" strokeWidth="1.3"/>
        {[-1,1].map(dir => <g key={dir} transform={'scale('+dir+' 1)'}>
            <path d={cat === (dir===1) ? 'M61-132L45 27' : 'M60-129L46 51'} fill="none" stroke="#ffe3ab" strokeWidth="1.3"/>
            <g transform={cat === (dir===1) ? 'rotate(-10 10 65)' : 'rotate(-24 10 66)'}>
                <rect x="5" y="54" width="14" height="34" rx="7" fill={paws}/>
                <path d="M6 75H20Q35 81 27 89Q17 93 6 89Q3 84 6 75" fill={boots}/>
                <rect x="4" y="73" rx="3" width="17" height="6" fill="#ffd572"/>
            </g>
            <g transform={cat === (dir===1) ? 'rotate(-24 14 40)' : 'rotate(17 14 40)'}>
                <rect x="12" y="34" width="37" height="14" rx="7" fill={coat}/>
                <circle cx="48" cy="41" r="8" fill={paws} />
                <rect x="34" y="33" width="8" height="16" rx="4" fill="#fff3dd" />
                <circle cx="24" cy="41" r="3.5" fill="#a34e4e"/>
                <circle cx="24" cy="41" r="2.5" fill="#ffce74"/>
            </g>
        </g>)}
        <path fill={coat} d={cat ? 'M-14 20L-32 65Q-2 79 32 65L13 20' : 'M-17 20L-22 65Q-2 72 22 65L17 20'}/>
        <path fill="none" stroke="#ffdf8e" strokeWidth="4" d={cat ? 'M-30 60Q0 73 30 60' : 'M-21 60Q0 67 21 60'}/>
        <circle cy="52" r="3" fill="#ffde78"/>
        <g transform="translate(0 35) scale(.7)"><Bow color={cat ? '#ffcf66' : '#ef4b64'} shade={cat ? '#d18c3b' : '#bc4354'}/></g>
        <g transform={cat?'rotate(-7)':'rotate(7)'}><g className="ft-head"><Face cat={cat} surprised={surprised} /></g></g>
    </g>;
}

function Scene({ kind }: { kind:number }) {
    return <g key={kind} className="ft-backdrop">
        <path fill={['#854158','#478e9c','#575589','#76a194'][kind]} d="M0 0H390V245H0Z"/>
        {kind===0 && <>
            <path d="M97 30L29 232H210L129 30M251 34L151 236H364L277 34" fill="#ffcb77" opacity=".18"/>
            <path d="M40 70Q192 142 350 69M51 62Q198 106 338 62" fill="none" stroke="#ffda92" strokeWidth="2" strokeDasharray="1 7" strokeLinecap="round"/>
            <g transform="translate(195 109) scale(1.1)"><Heart color="#ff99a5"/></g>
        </>}
        {kind===1 && <>
            <path d="M0 42Q80 104 171 68T390 69V0H0" fill="#79bfbb"/>
            {[[-1,144,72],[1,213,89],[-1,275,64]].map(([dir,x,y]) =>
                <g key={x} transform={`translate(${x} ${y}) scale(${dir} 1)`}>
                    <path d="M-9-1Q1-14 13 0Q2 11-9 1L-17 6V-6" fill="#ffae86"/>
                    <circle cx="6" cy="-1" r="1.4" fill="#823e47"/>
                    <circle cx="19" cy="-5" r="2" fill="#b6f4e6"/>
                </g>)}
            {[62,111,182,261,330].map((x,i)=><g key={x} transform={`translate(${x} ${i%2 ? 83:141})`}>
                <path d="M0 60Q-44 38-32 23Q-18 21-5 52Q-11 9-1 8Q11 7 2 52Q22 11 28 28Q30 39 0 60" fill="#5cb9a7"/>
                <circle cx="13" cy="-4" r="6" fill="none" stroke="#b6f4e6" strokeWidth="2"/>
                <circle cx="4" cy="-17" r="2.5" fill="#b6f4e6"/>
            </g>)}
            <path d="M36 204Q125 180 221 199T364 200V249H36" fill="#f4c17b"/>
        </>}
        {kind===2 && <>
            <g transform="translate(193 92) scale(.8)"><BadgeIcon kind={2}/></g>
            <path d="M0 170Q45 116 82 177Q136 145 194 205Q216 145 292 174Q328 123 390 155V245H0Z" fill="#908bc8"/>
            <path d="M0 202Q74 158 163 209Q229 176 271 216Q322 160 390 196V245H0" fill="#b6b1d6"/>
        </>}
        {kind===3 && <>
            <path fill="#fff2db" d="M0 177Q111 131 181 179Q292 130 390 163V239H0"/>
            {[74,121,193,266,316].map((x,i)=><g key={x} transform={`translate(${x} 175) scale(${i%2?1.3:1})`}>
                <path fill={i%2?'#478478':'#97bc7b'} d="M-29-61C-49-98-11-139 17-111C45-118 54-51 14-57Q-9-39-29-61"/>
                <path stroke="#91604d" strokeWidth="6" fill="none" strokeLinecap="round" d="M3 0Q-3-43 0-92M0-64L-17-82M0-52L18-69"/>
                <path fill="#ffb76f" d="M-22-4Q-16-25-9-5Q-13-1-22-4"/>
                <path stroke="#bf875e" strokeWidth="4" d="M-15-4V3"/>
            </g>)}
        </>}
        {kind!==1 && [[75,124],[92,72],[193,153],[159,82],[231,73],[320,146],[295,82],[206,193],[82,185],[290,178]].map(([x,y],i)=>
            <g key={x} transform={`translate(${x} ${y}) scale(${i%3?.35:.65})`}><Star color="#ffdf97"/></g>)}
        {[[93,60],[182,82],[207,119],[267,97],[316,150],[103,173],[175,196],[230,159]].map(([x,y]) =>
            <path key={x} transform={`translate(${x} ${y})`} fill="#fffbe5" d="M0-7Q.5-1 5 0Q1 1 0 7Q-1 1-5 0Q-1-1 0-7" opacity=".7"/>)}
    </g>;
}
function Drapes() {
    return <>
        {['translate(0 0)','translate(390 0) scale(-1 1)'].map(t => <g key={t} transform={t}>
            <path fill="#a83650" d="M0 6H98Q95 90 52 145Q69 161 77 228Q51 248 16 225L0 218"/>
            <path fill="#d9465a" d="M0 0H77Q72 89 40 143Q60 187 59 238Q18 241 0 225"/>
            <path fill="#e96170" d="M0 0H49Q47 82 18 143Q37 179 35 236L0 223"/>
            <path stroke="#fab667" strokeWidth="8" d="M3 134Q17 152 52 145" fill="none" strokeLinecap="round"/>
            <path stroke="#fcd477" strokeWidth="3" d="M44 145Q53 157 40 166" fill="none"/>
            <path d="M40 164Q51 167 51 183Q40 190 30 183Q31 169 40 164" fill="#f5ae50"/>
            <circle cx="40" cy="164" r="6" fill="#ffdb87"/>
            <path d="M0 0H199Q177 67 112 48Q68 92 0 59Z" fill="#ffc679"/>
            <path d="M0 0H199Q169 60 112 42Q61 85 0 52Z" fill="#ce4055"/>
            <path d="M0 0H185Q137 49 107 30Q71 63 0 40" fill="#e75462"/>
            <path d="M0 0H167Q129 29 105 16Q73 49 0 25" fill="#ef6b76"/>
            <g transform="translate(109 43) scale(.83)"><Star /></g>
        </g>)}
        <path d="M158 0Q195 48 232 0" fill="#d63d53"/>
        <g transform="translate(195 26) scale(1.25)"><Bow color="#ffce69" shade="#e48e38"/></g>
    </>;
}

export function Marionettes({ kind, swapped, protest, playing=false }: {
    kind:number; swapped:boolean; protest:boolean; playing?:boolean;
}) {
    return <svg viewBox="0 0 390 267" className="ft-show" aria-hidden="true">
        <Scene kind={kind}/>
        <path fill="#edaa6d" d="M0 224Q192 204 390 224V267H0"/>
        <ellipse cx="132" cy="228" rx="47" ry="5" fill="#d2885b"/>
        <ellipse cx="258" cy="228" rx="47" ry="5" fill="#d2885b"/>
        <g key={[kind,swapped,protest,playing].join('-')} className={playing||protest ? 'ft-dance ft-encore' : 'ft-dance'}>
            <g transform="translate(132 135)"><Doll cat={!swapped} surprised={protest && swapped}/></g>
            <g transform="translate(258 135)"><Doll cat={swapped} surprised={protest && !swapped}/></g>
        </g>
        <Drapes/>
        <path d="M0 230Q181 246 390 230V268H0" fill="#a83450" />
        <path d="M0 232Q181 248 390 232" stroke="#ffcb70" strokeWidth="7" fill="none" />
        <path d="M12 248Q185 260 386 248" stroke="#ffe39a" strokeWidth="9" strokeDasharray=".1 26" strokeLinecap="round" fill="none" />
    </svg>;
}
