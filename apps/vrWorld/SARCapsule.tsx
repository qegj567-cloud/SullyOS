import React, { useId } from 'react';
import type { SARModulePool } from '../../utils/vrWorld/sarGacha';
import './sar-capsule.css';

const dusk = {
    variant: { angle: -16, glass: '#445077', light: '#8993ba', mid: '#465480', dark: '#252e51', edge: '#121831', rim: '#d3b88b' },
    story:   { angle: -16, glass: '#765267', light: '#b58c9a', mid: '#804959', dark: '#522c44', edge: '#29182f', rim: '#d9b28d' },
};
const materials = {
    aqua:  { angle:  17, glass: '#84fdff', light: '#b7fff2', mid: '#24e2ea', dark: '#007dd7', edge: '#2143aa', rim: '#e0ffff' },
    pearl: { angle:  -7, glass: '#ffebf7', light: '#ffd6f0', mid: '#c595ff', dark: '#8054ce', edge: '#51327f', rim: '#fff3cd' },
};
export type CapsuleFinish = 'dusk' | keyof typeof materials;

// The inside lip runs behind the clear dome. Keep it attached to the bottom
// when the halves separate. All reflections are painted on the two surfaces.
export function SARCapsule({ pool, finish = 'dusk' }: { pool: SARModulePool; finish?: CapsuleFinish }) {
    const id = useId();
    const ref = (name: string) => `url(#${id}${name})`;
    const tinted = finish === 'dusk';
    const { angle, glass, light, mid, dark, edge, rim } = tinted ? dusk[pool] : materials[finish];
    const pearl = finish === 'pearl', aqua = finish === 'aqua';
    const top = 'M52 180A128 128 0 0 1 308 180C308 224 52 224 52 180Z';
    const bottom = 'M52 180C52 224 308 224 308 180A128 128 0 0 1 52 180Z';
    return <svg className={`sarg-toy sarg-toy--${finish}`} viewBox="0 0 360 360" aria-hidden fill="none" strokeLinecap="round" strokeLinejoin="round">
        <defs>
            <radialGradient id={id+'inside'} cx=".45" cy=".17" r=".83">
                <stop stopColor={edge}/><stop offset=".58" stopColor={dark}/><stop offset=".86" stopColor={mid}/><stop offset="1" stopColor={light}/>
            </radialGradient>
            <radialGradient id={id+'dome'} cx=".44" cy=".38" r=".63">
                <stop stopColor={glass} stopOpacity={pearl ? .96 : tinted ? .46 : .12}/>
                <stop offset=".48" stopColor={pearl ? '#ffe9cf' : glass} stopOpacity={pearl ? .97 : .24}/>
                <stop offset=".66" stopColor={pearl ? '#e7e6ff' : glass} stopOpacity={pearl ? .94 : .38}/>
                <stop offset=".83" stopColor={tinted ? light : aqua ? '#58b2ff' : '#a6b6ee'} stopOpacity={pearl ? .95 : .53}/>
                <stop offset=".93" stopColor={glass} stopOpacity=".63"/><stop offset="1" stopColor={tinted ? light : '#fff'} stopOpacity=".96"/>
            </radialGradient>
            <radialGradient id={id+'body'} cx=".46" cy=".2" r=".82">
                <stop stopColor={light}/><stop offset=".53" stopColor={mid}/><stop offset=".8" stopColor={dark}/>
                <stop offset=".93" stopColor={edge}/><stop offset=".98" stopColor={mid}/><stop offset="1" stopColor={light}/>
            </radialGradient>
            <linearGradient id={id+'edge'} x2="1" y2="0">
                <stop stopColor={rim}/><stop offset=".12" stopColor={tinted ? '#876149' : mid}/><stop offset=".2" stopColor={rim}/>
                <stop offset=".32" stopColor={tinted ? '#eccea4' : light}/><stop offset=".67" stopColor={tinted ? '#ae835b' : mid}/><stop offset=".9" stopColor={tinted ? '#67483c' : dark}/><stop offset="1" stopColor={rim}/>
            </linearGradient>
            <linearGradient id={id+'sheen'} x1=".23" y1="0" x2=".7" y2=".84">
                <stop stopColor="#fff" stopOpacity=".94"/><stop offset=".4" stopColor={glass} stopOpacity=".46"/><stop offset="1" stopColor={glass} stopOpacity="0"/>
            </linearGradient>
            <linearGradient id={id+'opal'} x2="1" y2=".55">
                <stop stopColor="#ffeda9"/><stop offset=".33" stopColor="#ff9ebc"/><stop offset=".62" stopColor="#dfc4ff"/><stop offset="1" stopColor="#5afffe"/>
            </linearGradient>
            <clipPath id={id+'cup'}><path d={bottom}/></clipPath>
            <clipPath id={id+'cap'}><path d={top}/></clipPath>
        </defs>
        <g transform={`rotate(${angle} 180 180)`}>
            <g className="sarg-base">
                <ellipse cx="180" cy="180" rx="128" ry="33" fill={ref('inside')} fillOpacity={aqua ? .55 : 1} stroke={light} strokeWidth="3"/>
                <ellipse cx="180" cy="182" rx="119" ry="28" stroke={edge} opacity=".8" strokeWidth="2.5"/>
                <path d="M66 181C84 146 276 149 295 180" stroke={light} strokeWidth="4" opacity=".68"/>
                <path d={bottom} fill={ref('body')} fillOpacity={aqua ? .81 : 1} stroke={light} strokeWidth="3"/>
                <g clipPath={ref('cup')}>
                    <path d="M48 177C46 233 316 225 313 178L304 212C280 246 91 245 55 211Z" fill={edge} opacity=".34"/>
                    <path d="M76 206Q117 241 253 227Q109 275 76 206" fill={light} opacity=".21"/>
                    <path d="M62 187Q84 286 203 298Q65 303 62 187Z" fill={light} opacity=".76"/>
                    <path d="M261 276Q294 252 301 191L285 208Q283 245 261 276" fill={rim} opacity=".48"/>
                    <path d="M88 211Q94 237 114 250L129 254Q105 228 108 218Z" fill="white" opacity={tinted ? .25 : .67}/>
                    <path d="M122 258L136 264M95 225L101 236M273 264L280 253" stroke={rim} strokeWidth="4"/>
                    <path d="M87 249Q145 322 258 274" stroke={light} strokeWidth="3" opacity=".65"/>
                    <path d="M125 288Q148 303 194 301" stroke={rim} strokeWidth="2.8" opacity=".8"/>
                    {aqua && <>
                        <path d="M83 226Q168 294 284 222Q223 309 105 268Z" fill="#82fff2" opacity=".31"/>
                        <path d="M89 237Q154 292 259 252M193 293Q224 293 258 268" stroke="#81ffff" strokeWidth="4"/>
                        <path d="M97 250Q146 278 196 271" stroke="white" strokeWidth="2"/>
                    </>}
                    {pearl && <path d="M48 195Q69 304 246 278Q286 261 315 207L291 297L115 326Z" fill={ref('opal')} opacity=".7"/>}
                </g>
                <path d="M51 178C51 222 309 222 309 178L309 190C291 235 70 235 51 190Z" fill={ref('edge')} stroke={edge} strokeWidth="2"/>
                <path d="M55 191C82 228 280 228 306 191" stroke={tinted ? rim : light} strokeWidth="2.5"/>
                <path d="M69 200Q120 220 163 217" stroke="#fff" opacity=".8" strokeWidth="2.5"/>
                {tinted && <g>
                    <path d="M162 213L164 224Q179 228 196 224L198 213Z" fill={rim} stroke={edge} strokeWidth="1.7"/>
                    <path d="M168 217H192" stroke="#fbe3bb" strokeWidth="3"/>
                    {[166,194].map(x => <g key={x}>
                        <ellipse cx={x} cy="283" rx="5" ry="3.5" fill={light}/>
                        <ellipse cx={x} cy="281" rx="5" ry="3.5" fill={edge}/>
                    </g>)}
                </g>}
            </g>
            <g className="sarg-lid">
                <path d={top} fill={ref('dome')} stroke={rim} strokeWidth={tinted ? 1.8 : 3}/>
                <g clipPath={ref('cap')} opacity={tinted ? .54 : 1}>
                    <g transform={`rotate(${-angle} 180 180)`}>
                        <path d="M53 179C48 67 191 12 262 93Q211 66 155 102Q111 122 100 180Z" fill={ref('sheen')}/>
                        <path d="M92 216Q83 117 189 88Q224 75 297 110L294 129Q188 100 138 226Z" fill={ref('sheen')} opacity=".33"/>
                        <path d="M67 169Q82 93 157 71Q102 94 98 129Q83 139 67 169Z" fill="white" opacity=".94"/>
                        <path d="M110 99Q130 70 175 65L174 75Q142 83 125 100Z M184 65L206 68L203 76L182 75Z" fill="#fff"/>
                        <path d="M61 161Q66 123 94 99M284 141Q279 109 246 83" stroke="#fff" strokeWidth="3"/>
                        <path d="M275 101Q306 139 298 185L287 171Q287 135 275 101" fill="#fff" opacity=".77"/>
                        <path d="M59 171Q56 203 84 231L109 235Q73 208 59 171" fill={rim} opacity=".47"/>
                        {pearl && <path d="M84 148Q148 67 256 98Q158 73 74 205Z" fill={ref('opal')} opacity=".33"/>}
                        {aqua && <path d="M128 62Q40 147 96 248M252 87Q307 159 247 231" stroke="#c1ffff" strokeWidth="5" opacity=".47"/>}
                    </g>
                </g>
                <path d="M59 171C63 218 297 218 302 171" stroke={tinted ? light : glass} strokeWidth="2.5" opacity=".86"/>
                <g opacity={tinted ? .64 : 1}>
                    <path d="M64 148C76 81 148 41 212 63M263 92Q291 120 299 156" stroke="white" strokeWidth="2" opacity=".78"/>
                    <path d="M54 184Q62 201 113 207M270 203L286 198" stroke="white" strokeWidth="4.5"/>
                    <path d="M103 99Q122 75 165 66" stroke="white" strokeWidth="5"/>
                </g>
            </g>
        </g>
    </svg>;
}
