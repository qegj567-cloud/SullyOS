import React, {useId} from 'react';
import type {CharacterProfile} from '../../types';
import {petImage} from '../../utils/desktopPet/state';
import PetFigure from './PetFigure';
import './petSailing.css';

function Gleam({x,y,s=1}:{x:number;y:number;s?:number}){
    return <path fill="currentColor" transform={`translate(${x} ${y}) scale(${s})`}
        d="M0-10Q.8-1 7 0Q.8 1 0 10Q-.8 1-7 0Q-.8-1 0-10"/>;
}

// The pennant, aft sail and folded bow are also the travel accessory on the desktop.
export function PaperSkiff({part}:{part:'sail'|'bow'}){
    return <svg viewBox="0 0 200 140" className={'skiff-'+part} aria-hidden="true">
        {part==='sail'?<>
            <ellipse cx="101" cy="126" rx="85" ry="6" fill="#78b5ce" opacity=".48"/>
            <path fill="#b9e6ed" d="M4 125Q39 119 85 123T196 124Q159 128 99 126T4 125"/>
            <path fill="#79618d" d="M18 99Q90 87 182 96L133 119H57Z"/>
            <path fill="#ad7b68" d="M53 20H55V103H53Z"/>
            <path fill="#ed876d" d="M55 18Q45 13 38 20T20 23L26 27L21 32Q31 34 39 27T55 26Z"/>
            <path fill="#fff9e9" d="M51 28Q38 55 12 88L51 83Z"/>
            <path fill="#ffdf9d" d="M51 28L35 85L51 83Z"/>
            <path fill="#e8ae73" d="M57 54L75 85L57 82Z"/>
            <circle cx="54" cy="17" r="2.7" fill="#ffcd78"/>
        </>:<>
            <path fill="#fef6df" d="M11 94L98 103L188 90L148 122H53Z"/>
            <path fill="#adaad9" d="M11 94L98 103L126 122H53Z"/>
            <path fill="#7d79af" d="M11 94L98 103L53 122Z"/>
            <path fill="#ffcc85" d="M53 122L101 95L148 122Z"/>
            <path fill="#ffeabb" d="M53 122L101 95L94 122Z"/>
            <path fill="#fff" d="M14 119Q28 120 41 118Q59 125 116 123Q145 123 161 118L181 118Q157 123 153 125Q81 129 52 125Z"/>
            <g color="#fff5ca"><Gleam x={162} y={109} s={.87}/><Gleam x={29} y={114} s={.5}/><Gleam x={173} y={104} s={.36}/></g>
        </>}
    </svg>;
}

export function Crossing({passengers,lift=false}:{passengers:CharacterProfile[];lift?:boolean}){
    const id='boat'+useId().replace(/\W/g,'');
    return <div className="pet-crossing" aria-hidden="true">
        <svg className="crossing-sky" viewBox="0 0 360 184" preserveAspectRatio="none">
            <defs>
                <linearGradient id={id+'a'} x2="0" y2="1">
                    <stop stopColor="var(--cross-high)"/><stop offset=".62" stopColor="var(--cross-low)"/>
                    <stop offset="1" stopColor="var(--cross-mist)"/>
                </linearGradient>
                <linearGradient id={id+'b'} x2="0" y2="1">
                    <stop stopColor="var(--cross-water)"/><stop offset="1" stopColor="var(--cross-wave)"/>
                </linearGradient>
                <radialGradient id={id+'c'}><stop stopColor="#fff2b9" stopOpacity=".93"/><stop offset="1" stopColor="#fff6c9" stopOpacity="0"/></radialGradient>
            </defs>
            <path fill={'url(#'+id+'a)'} d="M0 0H360V184H0Z"/>
            <circle cx="272" cy="51" r="51" fill={'url(#'+id+'c)'} opacity=".7"/>
            <circle cx="272" cy="51" r="20" fill="#fff7d7" className="crossing-sun"/>
            <path fill="#fff6d0" className="crossing-moon" d="M274 30A21 21 0 1 0 292 60A20 20 0 0 1 274 30"/>
            <g fill="var(--cross-cloud)">
                <path d="M0 38Q15 31 26 44Q43 42 52 54Q72 52 82 61L0 57M0 70Q63 65 120 71H0"/>
                <path d="M360 36Q345 31 336 46Q319 43 300 60Q280 56 263 65L360 61M360 80L219 83Q300 73 360 74"/>
            </g>
            <path fill="var(--cross-far)" d="M0 72L30 85L50 76L104 103L142 110H0M360 66L325 88L307 81L245 109H360"/>
            <path fill="var(--cross-near)" d="M0 76L43 101L71 107L110 111H0M360 77L332 98L294 104L268 111H360"/>
            <path fill={'url(#'+id+'b)'} d="M0 109H360V184H0Z"/>
            <g fill="#fff2bb" opacity=".68">
                <path d="M245 109H301L273 112L290 115L245 116L268 113ZM266 119H298L277 121H257ZM249 125H294L268 127ZM264 131L295 130L273 133ZM257 138L287 137L269 140Z"/>
            </g>
            <g transform="translate(46 95)">
                <path fill="#fdf4d7" d="M-4-32H4L8 1H-8Z"/><path fill="#db7966" d="M-5-26H5L6-17H-6ZM-7-9H7L8-2H-8Z"/>
                <path fill="#455882" d="M-9-41L0-49L9-41H6V-34H9L7-31H-7L-9-34H-6V-41Z"/>
                <path fill="#ffe59d" d="M-4-41H4V-34H-4Z"/>
                <circle cx="0" cy="-38" r="15" fill={'url(#'+id+'c)'}/>
                <path fill="var(--cross-rock)" d="M-46 11L-16-4L8-1L20 7L36 14H-46Z"/>
                <path fill="var(--cross-tree)" d="M-46-7L-38-29L-31-6L-25-19L-16 0L-31 6L-46 11Z"/>
            </g>
            <path fill="var(--cross-tree)" d="M360 107L315 109L332 102L338 90L342 97L350 78L354 91L360 85Z"/>
            <g fill="#fff" opacity=".68">
                {[[5,112,88],[303,114,49],[38,121,40],[12,126,12],[308,132,30],[321,145,39],[21,148,66],[14,156,22],[227,155,63],[64,165,62],[290,167,30],[178,172,60],[53,178,40]].map(([x,y,w])=>
                    <ellipse key={y} cx={x+w/2} cy={y} rx={w/2} ry=".9"/>)}
            </g>
            <g color="#fff6c6">
                {[[22,29,.5],[76,88,.55],[89,20,.42],[152,35,.58],[219,18,.35],[320,25,.67],[299,92,.41],[334,124,.72],[57,136,.99],[83,162,.42],[284,154,.98],[265,161,.35],[129,171,.62]].map(([x,y,s])=><Gleam key={x} x={x} y={y} s={s}/>)}
            </g>
            <path fill="var(--cross-bird)" d="M65 36Q72 36 76 40Q81 35 88 36Q79 39 76 44Q72 39 65 36M86 29Q91 29 94 32Q98 28 104 29Q97 31 94 35Q92 32 86 29"/>
        </svg>
        <div className="crossing-ship">
            <PaperSkiff part="sail"/>
            <div className="crossing-crew" data-count={passengers.length}>
                {passengers.map(person=><div key={person.id} className={!person.chibiStudio?.vectorPet&&petImage(person)===person.avatar?'portrait':''}>
                    <PetFigure char={person} animate={lift} motion={lift?'wave':'idle'}/>
                </div>)}
            </div>
            <PaperSkiff part="bow"/>
        </div>
    </div>;
}
