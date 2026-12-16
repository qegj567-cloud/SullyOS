import React,{useState} from 'react';
import {CaretDown,Check,StarFour,UsersThree,X} from '@phosphor-icons/react';
import type {CharacterProfile} from '../../types';
import {entryFor,petImage,type PetState} from '../../utils/desktopPet/state';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import {useBlobRefUrl} from '../../utils/blobRef';
import {TideSheet} from './PetTide';
import './petCompanionPicker.css';

function Face({member}:{member?:CharacterProfile}){
    const vector=member?.chibiStudio?.vectorPet?.img;
    const src=useBlobRefUrl(vector||(member?petImage(member):''));
    const [broken,setBroken]=useState('');
    return <span aria-hidden="true" className="companion-face">
        {!member?<UsersThree weight="fill"/>:src&&src!==broken?
            <img className={vector?'vector':''} src={src} alt="" onError={()=>setBroken(src)}/>:member.name.slice(0,1)}
    </span>;
}

type Props={
    active:CharacterProfile[];
    resting:CharacterProfile[];
    pet?:CharacterProfile;
    primary?:string;
    all:boolean;
    state:PetState;
    section:'care'|'travel'|'journal';
    select:(id:string)=>void;
};

export function PetCompanionPicker({active,resting,pet,primary,all,state,section,select}:Props){
    const [open,setOpen]=useState(false);
    useLocalBackHandler(()=>{setOpen(false);return true;},83,open);
    const canEdit=section==='care';
    const name=all?'全部伙伴':pet?.name||'选择伙伴';
    const current=all?'':pet?.id;
    function choose(id:string){select(id);setOpen(false);}
    function row(member:CharacterProfile){
        const {id}=member;
        const profile=state.pets[id];
        const info=section==='journal'?state.journal.filter(e=>entryFor(e,id)).length+' 篇手记':
            section==='travel'?(state.cards?.filter(c=>c.c.includes(id)).length||0)+' 张明信片':
            profile?.outing?.kind==='travel'?'旅途中':profile?.outing||profile?.task?'忙碌中':'在家';
        return <button type="button" key={id} aria-current={id===current} onClick={()=>choose(id)}>
            <Face member={member}/><span className="companion-title">{member.name}</span>
            {id===primary&&<em>主宠</em>}<small>{info}</small>
            {id===current?<Check weight="bold" aria-hidden="true"/>:<i/>}
        </button>;
    }
    return <>
        <button type="button" className="companion-switch" aria-haspopup="dialog" aria-expanded={open}
            aria-label={'切换伙伴，当前'+name} onClick={()=>setOpen(true)}>
            <Face member={all?undefined:pet}/><span className="companion-title">{name}</span>
            {!all&&pet&&pet.id!==primary&&<small>查阅</small>}
            <CaretDown size={14} aria-hidden="true" weight="bold"/>
        </button>
        {open&&<TideSheet className="companion-book" label="切换伙伴" close={()=>setOpen(false)}>
            <div className="pet-tide-sheet-head">
                <h2>切换伙伴</h2>
                <button type="button" aria-label="关闭切换伙伴" onClick={()=>setOpen(false)}><X size={19}/></button>
            </div>
            {section==='journal'&&<div className="companion-list">
                <button type="button" aria-current={all} onClick={()=>choose('')}>
                    <Face/><span className="companion-title">全部伙伴</span>
                    <small>{state.journal.length} 篇手记</small>{all?<Check weight="bold" aria-hidden="true"/>:<i/>}
                </button>
            </div>}
            {!!active.length&&<section>
                <h3><StarFour weight="fill"/>出勤中<small>选为主宠</small></h3>
                <div className="companion-list">{active.map(row)}</div>
            </section>}
            {!canEdit&&!!resting.length&&<section>
                <h3><StarFour weight="fill"/>休息中<small>仅查阅记录</small></h3>
                <div className="companion-list">{resting.map(row)}</div>
            </section>}
        </TideSheet>}
    </>;
}
