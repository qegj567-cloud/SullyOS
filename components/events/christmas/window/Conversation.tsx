import React, { useLayoutEffect, useRef, useState } from 'react';
import type { Trip } from './trip';
import { answerLine, quietAfter, conversationText, invitationOptions, thoughtOptions, type TalkState } from './windowDialogue';
import './conversation.css';

export type { TalkState } from './windowDialogue';

type Props = {
    t:Trip; name:string; user:string; privateCut?:boolean;
    onChange:(state:TalkState)=>void;
    onAnswer:(state:TalkState, answer:string, ask:boolean)=>void;
    onStay:()=>void;
    replay:(done:()=>void)=>React.ReactNode;
    canAsk?:boolean; waiting?:boolean;
};

const meanings={
    tease:'你终于发现了。',
    here:'有区别啊，你在这里。',
    unsure:'……其实我也不知道有什么区别。',
    forever:'如果一直这样下去呢？',
};
const question='「明天晚上，你还想叫我出来玩吗？」';

function Lines({text}:{text:string}) {
    if(!text||typeof text!=='string')return null;
    const parts=text.replace(/」(?=「)/g,'」\n').replace(/([。？！])(?=「)/g,'$1\n').split(/\n+/);
    return <div className="ct-prose">{parts.filter(Boolean).map((p,i)=><p key={i}>{p}</p>)}</div>;
}

function Sill(){
    return <svg className="ct-sill" viewBox="0 0 336 92" aria-hidden="true">
        <path d="M19 77H317M58 82H278" fill="none" stroke="#c5b084" strokeOpacity=".7"/>
        <path d="M58 70L81 53V40H86V48L94 41L117 61L144 42L165 63L202 34L226 58L239 47L278 70Z" fill="#6383a2" fillOpacity=".52"/>
        <path d="M54 70L94 40L117 59L144 41L166 62L202 33L226 57L239 46L281 70" fill="none" stroke="#d3e6ea" strokeWidth="2"/>
        {[90,100,134,143,153,194,205,234,246].map(x=><rect key={x} x={x} y="59" width="5" height="8" fill="#f8d79a"/>)}
        {[34,60,84,126,174,225,258,292].map((x,i)=><g key={x} transform={'translate('+x+' '+(7+i*19%36)+')'}>
            <path d="M-3 0H3M0-5V5" stroke="#f9dfb7"/><circle cx="8" cy="3" r="1" fill="#f5fcff"/></g>)}
        {[110,223].map((x,i)=><g key={x} transform={'translate('+x+' 47)scale('+(i?-1:1)+' 1)'}>
            <path d="M-16 7Q-36 2-28 18Q-25 24-14 22" fill="none" stroke="#efcf88" strokeWidth="4"/>
            <path d="M-22 2H22Q20 26 10 29H-10Q-21 25-22 2" fill={i?'#7c3a45':'#164850'} stroke="#ecc88d" strokeWidth="2"/>
            <path d="M-19 6H19M-15 24H15M-5 15H5M0 10V20" stroke="#ffdba0" fill="none" strokeWidth="1.5"/>
            <path className="ct-steam" d="M-3-5C8-12-12-13-1-22S-3-30 1-34" fill="none" stroke="#fff7de" strokeWidth="2" strokeLinecap="round"/>
        </g>)}
        <path d="M8 72L14 77L8 82L2 77ZM328 72L334 77L328 82L322 77Z" fill="#e6c486"/>
    </svg>;
}

export function Conversation({t,name,user,privateCut=false,onChange,onAnswer,onStay,replay,canAsk=false,waiting=false}:Props){
    const state:TalkState=t.talk||{step:'window'};
    const step=state.step;
    const scene=conversationText(t,state,user,privateCut);
    const meaningsNow={...meanings,tease:scene.tease};
    const after=quietAfter(state);
    const [draft,write]=useState('');
    const [share,allow]=useState(false);
    const sent=useRef(false);
    const top=useRef<HTMLElement>(null);
    useLayoutEffect(()=>{
        sent.current=false;
        const scroller=top.current?.closest('.wn-scroll');
        if(scroller)scroller.scrollTop=0;
        top.current?.focus({preventScroll:true});
    },[step]);
    const next=(step:TalkState['step'],patch:Partial<TalkState>={})=>onChange({...state,...patch,step});
    const main=(id:string,label:string,action:()=>void,disabled=false)=>
        <button type="button" data-talk={id} data-talk-next="" className="wn-btn primary" disabled={disabled} onClick={action}>{label}</button>;
    const link=(id:string,label:string,action:()=>void)=>
        <button type="button" data-talk={id} className="wn-btn link" onClick={action}>{label}</button>;
    function options<T extends string>(choices:Record<T,string>,pick:(k:T)=>void){
        return <div className="ct-choices" role="group" aria-label="选一句你想说的">
            {(Object.keys(choices) as T[]).map(k=><button type="button" data-talk={k} key={k} onClick={()=>pick(k)}>{choices[k]}</button>)}
        </div>;
    }
    function respond(answer:string,invitation?:TalkState['invitation']){
        if(sent.current)return;
        sent.current=true;
        const ask=!!(canAsk&&share&&answer&&invitation!=='skip');
        onAnswer({...state,step:'reply',answer,invitation,ask},answer,ask);
    }
    const stop=()=>next('snack',{invitation:'skip',ask:false});
    const bubble=(s?:string)=>typeof s==='string'&&s?<p className="ct-me">{s}</p>:null;
    const say=(text:string)=><p className="ct-question">{text}</p>;
    const line=(text:string)=><Lines text={text}/>;
    function read(){
        switch(step){
        case 'window':return <>
            <h2>如果今晚永远不会结束</h2>
            <Sill/>{line(scene.arrival)}
            {say(scene.choicePrompt)}
            {options(scene.windows,window=>next('show',{window}))}
        </>;
        case 'show':return <>
            {bubble(state.window&&scene.windows[state.window])}
            {line(scene.question)}
            {main('replay',scene.view,()=>next('replay'))}
            {link('quiet','先不放，听听'+name+'想说什么',()=>next('meaning',{watched:false}))}
        </>;
        case 'replay':return <>
            {scene.hasPicture?replay(()=>{}):<Sill/>}
            {line(scene.hasPicture?'两个人挨着坐下。这一次，谁也不必急着补上另一半。':'窗玻璃上映着屋里的一盏灯。偶尔有一片雪落下来，穿过那盏灯。')}
            {main('watched','看完了，听'+name+'说',()=>next('meaning',{watched:true}))}
        </>;
        case 'meaning':return <>
            {line(scene.seen+'\n'+scene.wager)}
            {say(scene.query)}
            {options(meaningsNow,meaning=>next('future',{meaning}))}
        </>;
        case 'future':return <>
            {bubble(state.meaning&&meaningsNow[state.meaning])}
            {line(scene.voice)}
            {line(scene.forever)}
            <p className="ct-thought">如果有一天，我一个人就可以完整地想象出你……</p>
            {options(thoughtOptions,thought=>next('thought',{thought}))}
        </>;
        case 'thought':return <>
            {bubble(state.thought&&thoughtOptions[state.thought])}
            {line(scene.voice)}
            {state.thought==='holiday'?main('holiday','把糖罐往这边挪一点',stop):
                main('answer','听'+name+'把最后一句说完',()=>next('ask'))}
        </>;
        case 'ask':return <>
            {line(scene.opening)}
            {say(question)}
            <label className="wn-field ct-input">写下你的回答，或选下面的一句
                <textarea data-talk-input="" aria-label="你想怎么回答" maxLength={260} rows={3}
                    value={draft} placeholder="说什么都可以……" onChange={e=>write(e.target.value)}/>
            </label>
            {canAsk&&<label className="ct-opt"><input type="checkbox" checked={share} onChange={e=>allow(e.target.checked)}/>
                <span>将这句回答交给模型续写，额外调用一次，可能收费。勾选后再回答。</span>
            </label>}
            {draft.trim()?main('send',share&&canAsk?'发给模型，等一句回应':'说给'+name+'听 · 本地',()=>respond(draft.trim())):
                options(invitationOptions,k=>respond(k==='skip'?'':invitationOptions[k],k))}
            {link('pause','停一会儿，先别说话',()=>next('pause'))}
        </>;
        case 'pause':return <>
            <Sill/>{line('只听见冰块在杯子里，轻轻碰了一下。\n那句话还留在桌子上。')}
            {main('resume','想好了，回去回答',()=>next('ask'))}
            {link('pass','这次就不回答了',()=>respond('','skip'))}
        </>;
        case 'reply':{
            const response=state.ask?t.scripts[7]?.reply:undefined;
            return <>
                {bubble(state.answer)}
                {state.ask&&waiting&&!response?<p role="status" className="ct-question">{name} 正在想怎么接这句话……</p>:<>
                    {state.ask&&!response&&<p className="wn-soft">这次没有收到生成的回复，先读本地对白。</p>}
                    {line(response||answerLine(state))}
                </>}
                {main('rest',waiting&&state.ask&&!response?'先不等了，回窗边坐坐':'再坐一会儿',()=>next('snack'))}
            </>;
        }
        case 'snack':return <>
            <Sill/>
            {after?line(after):
                state.snack?line(state.snack==='mine'?'「知道了。原来我刚才说了那么长一段，你只等我松手。」\n我又挑了块最大的，郑重地宣布要自己留着。然后搁到了你那一边。':'「给我留的？」\n我挪开杯子，把它一分为二。大的那半块假装滚错了方向，正好停在你跟前。'):
                <>{line(scene.cup?'「……等一下。刚才那颗栗子呢？我剥了半天的那一颗。」':'「……等一下。这里刚才是不是还有一块小饼干？」')}
                {say('「我跟你说严肃的事情，你是不是趁机把我的那份也吃了？」')}
                {options({mine:'嗯，挺好吃的。',yours:'给你留着呢。'},snack=>next('snack',{snack}))}</>}
            {main('stay',after?'陪我再坐一会儿':'靠到窗边去',onStay)}
        </>;
        default:return main('stay','回到雾窗边',onStay);
        }
    }
    return <section className="ct-scene" data-talk-step={step} tabIndex={-1} ref={top} aria-label={'与'+name+'在窗边说话'}>
        {read()}
    </section>;
}
