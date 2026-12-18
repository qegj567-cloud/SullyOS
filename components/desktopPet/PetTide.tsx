import React, {memo, useEffect, useId, useRef, useState} from 'react';
import type {CharacterProfile} from '../../types';
import {MoonStars} from '@phosphor-icons/react';
import {petImage} from '../../utils/desktopPet/state';
import PetFigure from './PetFigure';

type Icon = 'stage'|'care'|'travel'|'journal'|'settings'|'outfit'|'studio'|'stickers'|'voice';

export const TideIcon = memo(function TideIcon({name}: {name:Icon}) {
    const id = useId().replace(/:/g,'');
    const paint = 'url(#'+id+')';
    const glyphs = {
        stage: <>
            <path fill="currentColor" d="M-8.7 4Q-2.5-6 2-2Q5-1 8.6 4C11.7 9 6.4 12 2.7 10.5Q0 9.6-2.7 10.5C-7.2 12-11.7 9-8.7 4Z" />
            <g transform="translate(0 0) rotate(0) scale(-1 1)">
            <g transform="translate(3.8 -7.9) rotate(12) scale(1 1)">
            <ellipse cx="0" cy="0" rx="2.8" ry="3.8" fill="currentColor" />
            </g>
            <g transform="translate(10 -3.1) rotate(26) scale(1 1)">
            <ellipse cx="0" cy="0" rx="2.4" ry="3.3" fill="currentColor" />
            </g>
            </g>
            <g transform="translate(0 0) rotate(0) scale(1 1)">
            <g transform="translate(3.8 -7.9) rotate(12) scale(1 1)">
            <ellipse cx="0" cy="0" rx="2.8" ry="3.8" fill="currentColor" />
            </g>
            <g transform="translate(10 -3.1) rotate(26) scale(1 1)">
            <ellipse cx="0" cy="0" rx="2.4" ry="3.3" fill="currentColor" />
            </g>
            </g>
            <g transform="translate(0 5) rotate(0) scale(2.18 3.2)" opacity="0.9">
            <path fill="var(--tide-paper)" d="M0-1C.04-.21.2-.09 1 0C.21.066.06.21 0 1C-.05.21-.2.08-1 0C-.2-.08-.04-.21 0-1" />
            </g>
        </>,
        care: <>
            <path fill="currentColor" d="M-12 1C-12-5-8-8-2-9H2C8-8 12-5 12 1C12 7 9 10 4 11H-4C-9 10-12 7-12 1Z" />
            <path fill="currentColor" d="M0-8Q-8-8-7-12Q-1-13 0-8Q1-14 7-12Q7-8 0-8" />
            <ellipse cx="-4" cy="-1" rx="1.4" ry="1.4" fill="var(--tide-paper)" />
            <ellipse cx="4" cy="-1" rx="1.4" ry="1.4" fill="var(--tide-paper)" />
            <path fill="var(--tide-paper)" d="M0 8C-2 6-4 5-3.6 3Q-3 1 0 3Q2.7 1 3.6 3C4 5 2 6 0 8Z" />
        </>,
        travel: <>
            <path fill="currentColor" d="M-12-3L10-11Q13-12 12-9L5 11Q4 12 3 11L-1 5L-5 10L-6 2L-12-1Q-14-2-12-3Z" />
            <path fill="var(--tide-paper)" d="M-6 2L10-9L-1 5L-5 10L-3 5Z" opacity="0.8" />
        </>,
        journal: <>
            <rect x="-9.5" y="-11" width="19.5" height="22" rx="3" fill="currentColor" />
            <path fill="var(--tide-paper)" d="M1-11V-1L4-4L7-1V-11Z" opacity="0.93" />
            <path fill="var(--tide-paper)" d="M-6.6 11V-11H-5.5V11Z" opacity="0.65" />
            <rect x="-3" y="4" width="9" height="1.7" rx="1" fill="var(--tide-paper)" opacity="0.8" />
            <rect x="-11.5" y="-6.85" width="5" height="1.7" rx="0.8" fill="currentColor" />
            <rect x="-11.5" y="-0.85" width="5" height="1.7" rx="0.8" fill="currentColor" />
            <rect x="-11.5" y="5.15" width="5" height="1.7" rx="0.8" fill="currentColor" />
        </>,
        settings: <>
            <path fill="currentColor" d="M-12 1Q-6-7 0 1Q6-7 12 1Q12 11 0 11Q-12 11-12 1Z" />
            <ellipse cx="-5" cy="4.3" rx="1.45" ry="1.45" fill="var(--tide-paper)" />
            <ellipse cx="5" cy="4.3" rx="1.45" ry="1.45" fill="var(--tide-paper)" />
            <g transform="translate(0 -6.5) rotate(0) scale(4.59 5.4)" opacity="0.98">
            <path fill="currentColor" d="M0-1C.04-.21.2-.09 1 0C.21.066.06.21 0 1C-.05.21-.2.08-1 0C-.2-.08-.04-.21 0-1" />
            </g>
            <ellipse cx="7" cy="-7.5" rx="1.25" ry="1.25" fill="currentColor" />
            <ellipse cx="-7" cy="-7.5" rx="1.25" ry="1.25" fill="currentColor" />
        </>,
        outfit: <>
            <path fill={paint} d="M-4.6-8C-4.5-14 4.8-14 4.8-8Q4.8-5 1.4-3.2L1.4-1L14 6Q17.2 8.4 13.4 11H-13.4Q-17.2 8.4-14 6L-1.4-1V-4Q-1.4-5 0-5.6Q2.6-7 2-8.5Q1.5-11-1-10Q-2.1-9.5-2.2-8Q-2.5-6.4-3.8-6.8Q-4.6-7-4.6-8ZM0 1L-12 8H12Z" fillRule="evenodd" />
            <path fill="var(--tide-tint)" d="M0-.7C-8-7-8 6 0 2C8 6 8-7 0-.7" />
            <ellipse cx="0" cy="0.7" rx="1.8" ry="1.8" fill="#fff2cb" />
        </>,
        studio: <>
            <path fill={paint} d="M-13 9L0-3L4 1L-9 13Q-11 15-13 13Q-15 11-13 9Z" />
            <path fill="var(--tide-paper)" d="M-4.3 1.1L-.5 4.9L-1.7 6.1L-5.6 2.3Z" opacity="0.78" />
            <path fill={paint} d="M5-15L7.7-9.1L14-8.4L9.3-4L10.6 2L5-1L-.6 2L.45-4L-4-8.4L2.5-9Z" />
            <g transform="translate(5 -6.1) rotate(0) scale(2.72 4)">
            <path fill="var(--tide-paper)" d="M0-1C.04-.21.2-.09 1 0C.21.066.06.21 0 1C-.05.21-.2.08-1 0C-.2-.08-.04-.21 0-1" />
            </g>
            <g transform="translate(-9 -6) rotate(0) scale(3.1 4.5)">
            <path fill="var(--tide-tint)" d="M0-1C.04-.21.2-.09 1 0C.21.066.06.21 0 1C-.05.21-.2.08-1 0C-.2-.08-.04-.21 0-1" />
            </g>
            <g transform="translate(9 8) rotate(0) scale(3.85 5.5)">
            <path fill="var(--tide-tint)" d="M0-1C.04-.21.2-.09 1 0C.21.066.06.21 0 1C-.05.21-.2.08-1 0C-.2-.08-.04-.21 0-1" />
            </g>
        </>,
        stickers: <>
            <path fill={paint} d="M-14 0A14 14 0 1 1 14 1L2 14Q-13 15-14 0"/>
            <path fill="var(--tide-tint)" d="M2 14Q0 1 14 1Z"/>
            <g fill="var(--tide-paper)">
                <ellipse cx="-6" cy="-2.6" rx="1.7" ry="2.45"/>
                <path d="M1-1Q3-7 6-3Q7-1.5 5-2Q3-3 2 0Q.5 1 1-1M-6 3Q-4 4-1 3Q-3 9-6 3"/>
            </g>
            <path fill="var(--tide-tint)" d="M-11-16Q-10-12-7-11Q-10-10-11-6Q-12-10-15-11Q-12-12-11-16"/>
        </>,
        voice: <>
            <path fill={paint} d="M-14-2C-14-16 13-17 14-2C14 6 7 10 0 10L-9 14L-7 8Q-14 5-14-2" />
            <rect x="-6.98" y="-3.5" width="2" height="5" rx="1" fill="var(--tide-paper)" />
            <rect x="-2.98" y="-7" width="2" height="12" rx="1" fill="var(--tide-paper)" />
            <rect x="1.02" y="-5.25" width="2" height="8.5" rx="1" fill="var(--tide-paper)" />
            <rect x="5.02" y="-3" width="1.8" height="4" rx="1" fill="var(--tide-paper)" />
            <g transform="translate(12 -10) rotate(0) scale(3.65 5)" opacity="0.98">
            <path fill="var(--tide-tint)" d="M0-1C.04-.21.2-.09 1 0C.21.066.06.21 0 1C-.05.21-.2.08-1 0C-.2-.08-.04-.21 0-1" />
            </g>
        </>,
    };
    return <svg aria-hidden="true" viewBox="-16 -16 32 32" width="32" height="32">
        {['outfit','studio','stickers','voice'].includes(name) && <defs>
            <linearGradient id={id} x2="0" y2="1">
                <stop stopColor="var(--tide-tool-start)"/>
                <stop offset="1" stopColor="var(--tide-tool-end)"/>
            </linearGradient>
        </defs>}
        {glyphs[name]}
    </svg>;
});

export function TideArt({photo,lights}:{photo:string|null;lights:boolean}) {
    const [failed,setFailed] = useState(false);
    useEffect(()=>setFailed(false),[photo]);
    return <div className="pet-tide-art" aria-hidden="true">
        {photo && !failed && <img src={photo} alt="" onError={()=>setFailed(true)}/>}
        {lights && <i/>}
    </div>;
}

export function TideWave(){
    return <svg className="pet-tide-wave" viewBox="0 468 390 58" preserveAspectRatio="none" aria-hidden="true">
        <path fill="var(--tide-wave)" opacity=".55" d="M-4 469C58 503 126 523 177 503Q185 500 195 490Q205 500 213 503C265 523 332 503 394 469V527H-4Z"/>
        <path fill="var(--tide-wave)" opacity=".42" d="M-4 481C46 498 112 508 153 500Q183 496 195 487Q207 496 237 500C278 508 344 498 394 481V527H-4Z"/>
        <path fill="var(--tide-curve)" d="M-4 482C63 510 126 527 180 505Q189 501 195 496Q201 501 210 505C264 527 327 510 394 482V527H-4Z"/>
    </svg>;
}

export function TideName({name,expanded,click}:{name:string;expanded:boolean;click:()=>void}){
    const sprig=<svg viewBox="0 -6 80 12" aria-hidden="true">
        <path fill="currentColor" d="M11 0Q43-1.8 76 0Q43 1.8 11 0M16 0Q23-7 31-5Q26 0 16 0M16 0Q24 5 28 4Q26 1 16 0M4-5Q4.4-.4 8 0Q4.4.4 4 5Q3.6.4 0 0Q3.6-.4 4-5"/>
        <circle fill="currentColor" cx="77" r="1.1"/>
    </svg>;
    return <button type="button" className="pet-tide-name" aria-expanded={expanded} aria-label="试玩动作" title={name+' · 试玩动作'} onClick={click}>
        {sprig}<strong>{name}</strong>{sprig}
    </button>;
}

export function TideRelease({enabled,disabled,toggle}:{enabled:boolean;disabled:boolean;toggle:()=>void}){
    const id = useId().replace(/:/g,'');
    const action = enabled?'收回桌宠':'放出桌宠';
    return <label className="pet-tide-release">
        <input type="checkbox" checked={enabled} disabled={disabled} aria-label={action} onChange={toggle}/>
        <svg viewBox="-88 -25 176 50" preserveAspectRatio="none" aria-hidden="true">
            <defs><linearGradient id={id} x2="0" y2="1">
                <stop stopColor="var(--tide-ticket-start)"/><stop offset="1" stopColor="var(--tide-ticket-end)"/>
            </linearGradient></defs>
            <path fill={'url(#'+id+')'} d="M-88 0Q-79-6-78-16Q-69-17-67-25H67Q69-17 78-16Q79-6 88 0Q79 6 78 16Q69 17 67 25H-67Q-69 17-78 16Q-79 6-88 0Z"/>
            {[-1,1].map(s=><g key={s} transform={'scale('+s+' 1)'} fill="currentColor" opacity=".82">
                <path d="M58-6Q58.5-.6 62 0Q58.5.6 58 6Q57.5.6 54 0Q57.5-.6 58-6"/><circle cx="69" cy="0" r="1.1"/>
            </g>)}
        </svg>
        <span>{action}</span>
    </label>;
}

export function TideSlot({member,slot,focused,recalled,onSelect,onReplace}:{
    member?:CharacterProfile;slot:number;focused:boolean;recalled?:boolean;onSelect:()=>void;onReplace?:()=>void;
}){
    const portrait=member && !member.chibiStudio?.vectorPet?.img && petImage(member)===member.avatar;
    const press=useRef<{pointer:number;x:number;y:number;timer:number}|null>(null);
    const suppressClick=useRef(false);
    function stopPress(cancel=true){
        if(!press.current)return;
        window.clearTimeout(press.current.timer);
        press.current=null;
        suppressClick.current=cancel;
    }
    useEffect(()=>{
        const cancel=()=>stopPress();
        window.addEventListener('blur',cancel);
        document.addEventListener('visibilitychange',cancel);
        return ()=>{
            cancel();
            window.removeEventListener('blur',cancel);
            document.removeEventListener('visibilitychange',cancel);
        };
    },[member?.id,slot]);
    return <button type="button" className="pet-tide-slot"
        aria-label={member?(focused?'替换':'选择')+member.name:'邀请伙伴到第'+(slot+1)+'位'}
        aria-description={recalled?'已从屏幕收回':undefined}
        title={member?(recalled?'已收回 · ':'')+(focused?'点按或长按替换桌宠':'点按选中，长按替换桌宠'):undefined}
        data-selected={focused} aria-current={focused?'true':undefined}
        onContextMenu={e=>e.preventDefault()}
        onPointerDown={e=>{
            if(!e.isPrimary || e.button!==0)return;
            stopPress();
            suppressClick.current=false;
            if(!onReplace)return;
            e.currentTarget.setPointerCapture?.(e.pointerId);
            const timer=window.setTimeout(()=>{stopPress();onReplace();},500);
            press.current={pointer:e.pointerId,x:e.clientX,y:e.clientY,timer};
        }}
        onPointerMove={e=>{
            const p=press.current;
            if(p && p.pointer===e.pointerId && Math.hypot(e.clientX-p.x,e.clientY-p.y)>8)stopPress();
        }}
        onPointerUp={e=>{if(press.current?.pointer===e.pointerId)stopPress(false);}}
        onPointerCancel={e=>{if(press.current?.pointer===e.pointerId)stopPress();}}
        onLostPointerCapture={e=>{if(press.current?.pointer===e.pointerId)stopPress();}}
        onClick={e=>{
            // A held or dragged pointer may still produce a native click.
            if(e.detail && suppressClick.current)return;
            if(focused && onReplace)onReplace();
            else onSelect();
        }}>
        {member?<span className={portrait?'is-portrait':''}><PetFigure char={member}/></span>:<i/>}
        {recalled&&<MoonStars className="pet-tide-recalled" aria-hidden="true" size={16} weight="fill"/>}
        {focused&&<svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16">
            <circle cx="8" cy="8" r="8" fill="var(--tide-accent)"/>
            <path fill="var(--tide-paper)" d="M3 7L7 9.5L12 4L13.5 5.5L7 13L2 8.5Z"/>
        </svg>}
    </button>;
}

export function TideSheet({close,children,label='更多',className=''}:{close:()=>void;children:React.ReactNode;label?:string;className?:string}){
    const ref=useRef<HTMLDialogElement>(null);
    useEffect(()=>{
        const panel=ref.current!;
        panel.showModal();
        return ()=>panel.close();
    },[]);
    return <dialog className={'pet-tide-sheet '+className} ref={ref} aria-label={label} onClick={e=>{if(e.target===e.currentTarget) close()}}
        onCancel={e=>{e.preventDefault();close()}}>
        <div>{children}</div>
    </dialog>;
}
