import React from 'react';
import type { Illustration } from '../../../utils/christmas2026/journey';

// Four spot inks, the two lighter overprints and unprinted paper.
const ink = '#101832', fir = '#244788', red = '#3455a4', gold = '#bf9b58';
const frost = '#a5b6dc', gilt = '#ebd8ac', paper = '#f2f0e9';

function Spark({ x, y, s = 1, color = gold }: { x: number; y: number; s?: number; color?: string }) {
    return <path transform={`translate(${x} ${y}) scale(${s})`} d="M0-8 1.7-1.8 7 0 1.7 1.7 0 8-1.6 1.8-7 0-1.7-1.7Z" fill={color} stroke="none" />;
}

function Flake({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
    return <g transform={`translate(${x} ${y}) scale(${s})`} fill="none" stroke={paper} strokeWidth="1.9">
        {[0, 60, 120].map(a => <path key={a} transform={`rotate(${a})`} d="M0-13V13M-4-10 0-6 4-10M-4 10 0 6 4 10"/>)}
    </g>;
}

const star = 'M0-24 7-8 24-7 11 5 15 22 0 13-15 22-11 5-24-7-7-8Z';
const bow = <g fill={red}>
    <path d="M0 0 Q-1 14-20 22L-16 14-26 13Q-14 11-6-1M0 0Q5 13 22 20L18 11 28 10Q14 8 5-2"/>
    <path d="M0 0C-31-24-35-5-28 2Q-21 10 0 0C19-20 31-17 30-4Q29 11 0 0Z"/>
    <path d="M-23-5-5 0 22-6" stroke={ink} fill="none" strokeWidth="1.4"/>
    <rect x="-5" y="-6" width="10" height="11" rx="3.5"/>
</g>;

function Pines() {
    return <g stroke="none">
        {[[21,86,.72],[38,92,1.23],[56,93,.87],[185,94,.83],[209,89,1.17],[224,88,.65]].map(([x,y,s]) =>
            <g key={x} transform={`translate(${x} ${y}) scale(${s})`}>
                <path d="M0-49 7-29 4-30 11-17 7-19 15-5 2-7 2 0H-2V-7L-14-4-7-19-11-17-4-31-7-29Z" fill={fir}/>
                <path d="M0-49-2-27-5-29-1-34M-2-23-7-17-2-28M0-16-11-6-3-17" fill={frost}/>
            </g>)}
    </g>;
}

function Bough() {
    return <g stroke="none">
        <path d="M5 58Q32 100 91 101" fill="none" stroke={fir} strokeWidth="2"/>
        {Array.from({ length: 12 }, (_, n) => <g key={n} transform={`translate(${9+5*n} ${65+5.4*n-n*n*.235}) rotate(${-50-n*3.3})`}>
            <path d="M0 2Q-11-4-10-18Q-1-12 0 2Q10-10 9-19Q1-16 0 2" fill={n%2 ? fir : ink}/>
            <path d="M0 0-6-11M0 0 6-13" fill="none" stroke={frost} strokeWidth=".65"/>
        </g>)}
        {[[25,88],[31,94],[33,86],[52,81],[55,76],[58,81]].map(([x,y]) => <circle key={x} cx={x} cy={y} r="3.2" fill={red}/>)}
    </g>;
}

function Letter() {
    return <g transform="translate(120 61) rotate(-8)">
        <rect x="-67" y="-38" width="136" height="83" rx="3" fill={ink} stroke="none"/>
        <rect x="-68" y="-41" width="136" height="82" rx="2" fill={paper}/>
        <rect x="-64" y="-37" width="128" height="74" fill="none" stroke={red} strokeDasharray="8 7" strokeWidth="4"/>
        <path d="M-62 34-10-6H10L62 34M-61-34 0 8 61-34" fill={paper} stroke={ink} strokeWidth="1.4"/>
        <path d="M-62-33 0 15 62-33 0 6Z" fill={gold} stroke="none"/>
        <path d="M-62-34-6 6Q0 11 6 6L62-34" fill={paper}/>
        <g transform="translate(45 -19) rotate(6)">
            <rect x="-11" y="-13" width="22" height="26" fill={fir} stroke={paper} strokeWidth="3" strokeDasharray="2 2"/>
            <path d="M-6 8V-4A6 6 0 0 1 6-4V8Z" fill={gilt} stroke={paper} strokeWidth="1"/>
            <path d="M0-10V9M-6-2H6" stroke={fir}/>
        </g>
        <g fill="none" stroke={ink} strokeWidth="1.1" opacity=".8">
            <circle cx="26" cy="-20" r="12"/><circle cx="26" cy="-20" r="9"/>
            <path d="M20-18Q12-24 1-20T-20-20M20-15Q12-21 1-17T-20-17M20-12Q12-18 1-14T-20-14"/>
        </g>
        <circle cy="7" r="14" fill={red}/><circle cy="7" r="10.5" fill="none" stroke={gilt} strokeWidth=".85"/>
        <path transform="translate(0 7) scale(.36)" d={star} fill={gilt} stroke="none"/>
    </g>;
}

function Train() {
    return <>
        <Pines/>
        <path d="M14 96H222M24 100H213" strokeWidth="2"/>
        <path d="M42 89H201L216 95H27Z" fill={red}/>
        <path d="M168 28C166 21 148 26 142 20Q132 25 124 17Q106 21 92 12Q102 12 106 7Q115 4 124 10Q137 3 145 13Q164 9 168 19Q176 20 175 27" fill={frost} stroke="none"/>
        <path d="M40 48H94V85H40ZM105 35H145V84H105Z" fill={red}/>
        <path d="M35 42H96L99 48H34ZM99 34Q104 24 151 29L153 35Z" fill={ink}/>
        <rect x="47" y="55" width="39" height="23" rx="1.5" fill={paper}/>
        <path d="M47 55 67 69 86 55" fill="none" stroke={red}/>
        <path d="M113 58V47Q115 37 125 43V58ZM131 58V42H139V58Z" fill={gilt}/>
        <path d="M166 60V43L161 39V32H183V39L178 43V60" fill={ink}/>
        <path d="M161 32H183M166 42H179" stroke={gold}/>
        <path d="M142 53H187Q196 53 196 83H142Z" fill={fir}/>
        <path d="M150 54V82M175 54V82M185 54V82" stroke={gold} strokeWidth="3"/>
        <circle cx="197" cy="62" r="6" fill={gilt}/><path d="M102 81H201L207 86H99Z" fill={red}/>
        {[50,83,122,159,188].map((x,i) => <g key={x} transform={`translate(${x} ${i===2 ? 81 : 86})`}>
            <circle r={i===2 ? 15 : 10} fill={ink}/><circle r={i===2 ? 11 : 7} fill="none" stroke={gold} strokeWidth="2"/>
            <circle r="3" fill={paper}/>
        </g>)}
        <path d="M122 81 159 86H188" stroke={gold} strokeWidth="3.5"/>
    </>;
}

function Sleigh() {
    return <>
        <Pines/>
        <path d="M58 27Q97 32 92 7L79 12 70 5 60 16 49 8 41 19Z" fill={red}/>
        <path d="M36 66Q30 41 58 26L86 30Q109 42 101 67Z" fill={red}/>
        <path d="M53 24Q67 32 87 26" stroke={gold} strokeWidth="4" fill="none"/>
        <path d="M67 39H106V67H67Z" fill={paper}/><path d="M67 39 87 54 106 39" fill="none"/>
        <path d="M26 52Q56 48 62 65H112L128 53Q121 82 102 82H51Q38 78 38 66Z" fill={fir}/>
        <path d="M41 73H114M61 82V93M99 82V93M35 94H120Q139 93 134 81Q128 75 126 84" fill="none" stroke={gold} strokeWidth="4"/>
        <path d="M118 62Q144 78 171 56" stroke={red} fill="none"/>
        <path d="M148 60L136 51 139 62Q136 68 142 74L134 94H140L151 74 175 72 185 94H191L183 67 197 48Q220 50 211 39L196 29 179 25 186 38 170 58Z" fill="#b86a37"/>
        <path d="M188 32Q179 27 173 7M181 24Q166 23 162 11M190 32 197 7M195 20 205 10" strokeWidth="3" fill="none"/>
        <circle cx="198" cy="37" r="1.5" fill={ink}/><circle cx="212" cy="41" r="4" fill={red}/>
        <path d="M176 48 191 58" stroke={red} strokeWidth="6"/><circle cx="189" cy="61" r="3" fill={gold}/>
        <Spark x={75} y={72} s={.68} color={paper}/>
    </>;
}

function Cookie({ transform }: { transform: string }) {
    return <g transform={transform}>
        <path d={star} stroke={ink} strokeWidth="5" fill={gold}/>
        <path d={star} stroke={gold} strokeWidth="2" fill={gold}/>
        <path d={star} transform="scale(.74)" fill="none" stroke={paper} strokeWidth="3"/>
        <circle r="3.7" fill={red} stroke="none"/>
    </g>;
}

function Bread() {
    return <>
        <path d="M48 69Q127 46 194 68L176 96 70 102Z" fill={red}/>
        <path d="M55 76 188 73M63 87 180 84M70 96 174 94M77 66V96M89 66V96M158 66V94M169 66V94" stroke={gilt} strokeWidth="2"/>
        <g transform="rotate(-12 111 55)">
            <path d="M55 58Q84 18 150 31C203 41 186 75 143 80S22 97 55 58" fill="#b46535"/>
            <path d="M52 64Q68 29 130 29Q169 28 177 49Q165 57 154 62Q91 82 52 71Z" fill={gold} stroke="none"/>
            {[0,1,2].map(i => <g key={i} transform={`translate(${76+i*29} ${44-i*5})`}>
                <path d="M0 0Q18 4 21 23Q10 21 0 0" fill={gilt} stroke="none"/>
                <path d="M0 0Q16 3 21 22" stroke="#935333" fill="none"/>
            </g>)}
        </g>
        <Cookie transform="translate(157 75) rotate(13) scale(1.11)"/>
        <Cookie transform="translate(76 82) rotate(-12) scale(.81)"/>
        <path d="M93 29Q84 23 91 16L92 11M109 22Q99 16 107 9" fill="none" stroke={fir}/>
    </>;
}

function Constellation() {
    return <g transform="rotate(-5 120 60)">
        <path d="M41 25 92 14 142 25 190 15 200 91 151 104 98 92 48 103Z" fill={fir}/>
        <path d="M92 14 142 25 151 104 98 92Z" fill={ink}/>
        <path d="M41 25 92 14 142 25 190 15 200 91 151 104 98 92 48 103Z" fill="none" stroke={paper} strokeWidth="1.2" transform="translate(6 4) scale(.95 .93)"/>
        <path d="M59 57 82 35 119 58 167 40 183 71 160 83 119 58 76 81" stroke={gilt} strokeDasharray="3 3" fill="none"/>
        {[[59,57],[82,35],[167,40],[183,71],[160,83],[76,81]].map(([x,y]) => <Spark key={x} x={x} y={y} color={paper}/>)}
        <path d={star} transform="translate(119 58) rotate(11)" stroke={paper} fill={gold}/>
        <path d="M122 35 119 58 97 48 112 62 103 77 119 58 130 82 129 64 144 56 119 58" fill={gilt} stroke="none"/>
    </g>;
}

function BrassBell({ transform }: { transform: string }) {
    return <g transform={transform}>
        <circle cy="52" r="8" fill={red}/>
        <path d="M-32 50Q-19 40-20 19A20 20 0 0 1 20 19Q19 40 32 50Z" fill={gold}/>
        <path d="M-16 41C-8 39-20 11-3 3Q-6 17-3 41" fill={gilt} stroke="none"/>
        <path d="M-25 41H25M-21 34H21"/>
        <rect x="-33" y="46" width="66" height="8" rx="4" fill={gilt}/>
        <Spark x={4} y={19} s={1.15} color={red}/>
    </g>;
}

function Bells() {
    return <>
        <BrassBell transform="translate(110 35) rotate(28)"/>
        <BrassBell transform="translate(129 36) rotate(-30)"/>
        <g transform="translate(120 25) scale(1.34)">{bow}</g>
        <path d="M49 39 62 49M39 55 56 58M191 39 178 49M201 55 184 58" fill="none" stroke={red} strokeWidth="3"/>
    </>;
}

function Lamp() {
    return <>
        <Pines/>
        <circle cx="120" cy="54" r="49" fill={gilt} stroke="none"/>
        <path d="M105 30V21A15 15 0 0 1 135 21V30" fill="none" strokeWidth="3"/>
        <path d="M85 42Q101 34 105 22H135Q139 33 155 42L152 48H88Z" fill={red}/>
        <path d="M85 42H155M96 36H144M111 29H129" stroke={ink}/>
        <path d="M92 48 97 91H143L148 48Z" fill={gold}/>
        <path d="M100 49 105 91H135L140 49Z" fill={gilt}/>
        <path d="M120 87Q99 76 119 68L122 55Q140 81 120 87" fill={red}/>
        <path d="M120 87Q112 77 122 72Q131 82 120 87" fill={paper} stroke="none"/>
        <path d="M96 89H144L154 101V105H86V101Z" fill={red}/>
        <path d="M89 100H150M99 94H142"/>
        <path d="M59 30 72 38M54 56H68M62 77 71 73M181 30 168 38M186 56H172M178 77 169 73" stroke={gold} strokeWidth="3"/>
    </>;
}

function Tree() {
    return <>
        <path d="M115 85H125V103H115Z" fill={red}/>
        {[2,1,0].map(i => <g key={i} transform={`translate(120 ${17+i*19}) scale(${.65+i*.36} 1)`}>
            <path d="M0 0Q-9 21-40 37Q-31 43-19 39Q0 47 19 39Q30 43 40 37Q10 22 0 0Z" fill={fir}/>
            <path d="M-35 34Q-29 40-18 36Q0 43 18 36Q29 39 35 34" stroke={frost} fill="none"/>
            <path d="M-21 25Q-2 36 21 25" stroke={gilt} fill="none"/>
            {[-18,0,18].map(x => <circle key={x} cx={x} cy={x===0?31:27} r="3.5" fill={x===0 ? gold : red} stroke={paper} strokeWidth="1.1"/>)}
        </g>)}
        <path d={star} transform="translate(120 17) scale(.55)" fill={gold}/>
        <path d="M55 84H81V104H55ZM147 87H181V105H147Z" fill={red}/>
        <path d="M68 86V103M163 89V103" stroke={gilt} strokeWidth="4"/>
        <g transform="translate(68 82) scale(.43)">{bow}</g>
        <g transform="translate(163 86) scale(.43)">{bow}</g>
    </>;
}

function Cocoa() {
    return <>
        <ellipse cx="116" cy="94" rx="65" ry="10" fill={fir}/>
        <ellipse cx="116" cy="92" rx="57" ry="7" fill={paper} stroke={gold}/>
        <path d="M149 52Q183 39 183 59T147 82" fill="none" strokeWidth="12"/>
        <path d="M149 52Q183 39 183 59T147 82" fill="none" strokeWidth="8" stroke={red}/>
        <path d="M65 43Q67 84 87 92Q112 100 139 92Q158 81 159 43" fill={red}/>
        <path d="M73 67Q115 82 151 67M79 79Q115 89 145 79" fill="none" stroke={gilt} strokeWidth="2"/>
        <ellipse cx="112" cy="43" rx="47" ry="11" fill="#643827" stroke={paper} strokeWidth="4"/>
        <Flake x={113} y={69}/>
        <path d="M135 43 151 15Q157 4 165 15L167 19" strokeWidth="9" fill="none" stroke={ink}/>
        <path d="M135 43 151 15Q157 4 165 15L167 19" strokeWidth="6.5" fill="none" stroke={paper}/>
        <path d="M135 43 151 15Q157 4 165 15L167 19" strokeWidth="6.5" fill="none" stroke={red} strokeDasharray="4 6" strokeLinecap="butt"/>
        <path d="M91 30Q82 26 90 19T87 9M109 26Q99 22 107 16T106 5" fill="none" stroke={fir}/>
        <path d="M91 38 103 35 106 43 94 46ZM111 36 121 39 119 46 109 44Z" fill={paper} stroke={gold}/>
        <Cookie transform="translate(65 89) rotate(14) scale(.66)"/>
    </>;
}

function Window() {
    return <>
        <path d="M63 98V40Q63 9 120 9T177 40V98Z" fill={red}/>
        <path d="M72 98V41Q72 18 120 18T168 41V98Z" fill={ink} stroke={gilt}/>
        <Spark x={144} y={36} color={gilt} s={1.35}/>
        <Spark x={86} y={39} color={paper} s={.75}/>
        <circle cx="102" cy="32" r="2" fill={paper} stroke="none"/>
        <path d="M72 81 90 65 116 83 146 67 168 79V97H72Z" fill={frost} stroke="none"/>
        <path d="M120 16V98M69 52H171" stroke={red} strokeWidth="7"/>
        {[98,143].map(x => <g key={x} transform={`translate(${x} 0)`}>
            <circle cy="69" r="18" fill={gold} opacity=".26" stroke="none"/>
            <rect x="-7" y="76" width="14" height="22" fill={paper}/>
            <path d="M0 74Q-9 71 0 57Q10 70 0 74" fill={gold} stroke={paper} strokeWidth="1"/>
        </g>)}
        <path d="M54 96H186V104H54Z" fill={red}/>
        <path d="M54 95H186" stroke={paper} strokeWidth="3"/>
        <g transform="translate(120 14) scale(.69)">{bow}</g>
    </>;
}

function Music() {
    return <>
        <path d="M92 72 62 50 54 37M63 51 47 50M146 72 182 49 206 18" fill="none" strokeWidth="3.6"/>
        <circle cx="178" cy="51" r="6" fill={red}/>
        <path d="M91 100Q75 89 89 70Q104 49 131 56Q156 65 150 91L143 101Q118 108 91 100" fill={paper}/>
        <circle cx="117" cy="44" r="23" fill={paper}/>
        <g transform="rotate(-9 116 24)">
            <path d="M99 29V6H134V29M88 29H146" fill={ink} strokeWidth="5"/>
            <path d="M99 22H134" stroke={red} strokeWidth="5"/>
        </g>
        <path d="M95 57Q119 67 138 57L140 67Q114 76 92 65ZM134 66Q147 63 155 73L173 68 178 81Q155 92 147 78L134 73Z" fill={red}/>
        <circle cx="108" cy="43" r="2.3"/><circle cx="123" cy="43" r="2.3"/>
        <path d="M116 46 135 48 117 52Z" fill={gold}/>
        <path d="M110 54Q115 58 121 54" fill="none" strokeDasharray="1 3"/>
        <circle cx="117" cy="80" r="2.8"/><circle cx="117" cy="91" r="2.8"/>
        {[57,150].map(x => <g key={x} transform={`translate(${x} ${x===57?9:10}) rotate(${x===57?-13:14})`} fill={fir} stroke={fir}>
            <path d="M0 20V5L18 0V16M0 9 18 4" fill="none" strokeWidth="3"/>
            <ellipse cy="21" cx="-4" rx="5" ry="3.5"/><ellipse cy="16" cx="14" rx="5" ry="3.5"/>
        </g>)}
    </>;
}

function Mittens() {
    return <>
        <path d="M77 87Q46 73 68 40T122 18Q171 1 177 40T155 91" stroke={red} strokeWidth="3" fill="none" strokeDasharray="4 3"/>
        {[1,-1].map(side => <g key={side} transform={`translate(${120-side*35} 59) scale(${side} 1) rotate(-16)`}>
            <path d="M-22 27-24-14Q-26-39-4-41Q17-43 18-18V-3Q23-17 32-10Q40-3 27 10L17 28Z" fill={red}/>
            <path d="M-19-17Q-21-32-7-35" stroke={gilt} strokeWidth="2" strokeDasharray="3 4" fill="none"/>
            <Flake x={-4} y={-5}/>
            <rect x="-25" y="21" width="46" height="17" rx="4" fill={fir}/>
            <path d="M-20 26H16M-20 33H16" stroke={gilt} strokeDasharray="3 3"/>
        </g>)}
        <BrassBell transform="translate(120 70) scale(.43)"/>
    </>;
}

const prints: Record<Illustration, React.FC> = {
    letter: Letter, train: Train, sleigh: Sleigh, bread: Bread, mitten: Mittens, lamp: Lamp,
    cup: Cocoa, star: Constellation, music: Music, tree: Tree, bell: Bells, window: Window,
};

export function WinterPrint({ art }: { art: Illustration }) {
    const Motif = prints[art] ?? Letter;
    return <svg viewBox="0 0 240 120" aria-hidden="true" fill={ink} stroke={ink} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <ellipse cx="120" cy="101" rx="88" ry="7" fill={frost} opacity=".47" stroke="none"/>
        <Bough/><g transform="translate(240 0) scale(-1 1)"><Bough/></g>
        <Spark x={20} y={41} s={.83}/><Spark x={211} y={25} s={1.13}/>
        <Spark x={42} y={15} s={.6} color={red}/><Spark x={226} y={53} s={.51} color={red}/>
        <Motif/>
    </svg>;
}
