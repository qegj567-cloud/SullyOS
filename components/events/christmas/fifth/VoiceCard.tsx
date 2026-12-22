import React, {useState} from 'react';
import {chooseFace} from '../../../../utils/christmas2026/fifthFaces';
import {AsideLine,Portrait,SpokenScene} from './CompanyScene';

type Props = Omit<React.ComponentProps<typeof SpokenScene>,'onClose'>;

// The letter and gift can arrive in either order. Freeze the lines on tap so a
// new arrival cannot change which sentence the player is currently reading.
export function VoiceCard({pair,place,lines}: Props) {
    const [reading,read]=useState<Props['lines']>();
    const available=lines.filter(s=>s.text.trim());
    if(!available.length)return null;
    if(!chooseFace(pair,'normal'))return <>{available.map(s=>
        <AsideLine key={s.line} pair={pair} line={s.line} mood={s.mood}>{s.text}</AsideLine>
    )}</>;
    const first=available[0];
    return <>
        <button type="button" className="fm-voice-card" data-act="read-voice"
            aria-label={'听'+pair.name+'说话'} onClick={()=>read(available)}>
            <Portrait line={first.line} mood={first.mood} mini/>
            <span className="fm-voice-bubble">
                <strong>{pair.name}</strong>
                <span>{first.text}</span>
                <i aria-hidden>▸{available.length>1?' '+available.length:''}</i>
            </span>
        </button>
        {reading&&<SpokenScene pair={pair} place={place} lines={reading} onClose={()=>read(undefined)}/>}
    </>;
}
