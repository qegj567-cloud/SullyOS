import React,{useState} from 'react';
import { SARDialogueWindow } from './SARDialogueWindow';
import type {AivenExpression} from '../../utils/vrWorld/sarArt';

const GUIDES:Record<string,{expression:AivenExpression;text:string}>={
    start:{expression:'normal',text:'这里的水很安静。你可以先钓一会儿。'},
    fishing:{expression:'interested',text:'鱼和漂来的东西都可以收起来。钓到橡皮泥恐龙的话，记得带给我看看。'},
    garden:{expression:'happy',text:'茶几上那块是恐龙箱庭。放好以后，还可以给它们换个颜色。'},
    rest:{expression:'sleeping',text:'……我坐一会儿。你随意。'},
};
export function SARAivenDialogue({onClose,onOpen}:{onClose:()=>void;onOpen:(entry:'water'|'garden')=>void}){
    const [topic,setTopic]=useState('start'),guide=GUIDES[topic];
    return <SARDialogueWindow npc="aiven" label="与艾文交谈" stepKey={topic} expression={guide.expression}
        text={guide.text} onClose={onClose} choices={<>
            {(topic==='fishing'||topic==='garden')&&<button type="button" onClick={()=>onOpen(topic==='fishing'?'water':'garden')}>{topic==='fishing'?'去钓鱼':'看看恐龙箱庭'}</button>}
            {topic==='start'?<>{[['fishing','聊聊钓鱼'],['garden','聊聊恐龙'],['rest','先坐一会儿']].map(([id,label])=><button key={id} type="button" onClick={()=>setTopic(id)}>{label}</button>)}</>:<button type="button" onClick={()=>setTopic('start')}>换个话题</button>}
            <button type="button" onClick={onClose}>先去逛逛</button>
        </>}/>;
}
