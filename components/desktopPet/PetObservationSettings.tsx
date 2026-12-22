import React,{useState} from 'react';
import {AppID,type CharacterProfile} from '../../types';
import {Check,Clock,Shuffle} from '@phosphor-icons/react';
import {useBlobRefUrl} from '../../utils/blobRef';
import {TideChoice} from './TideChoice';
import {useOS} from '../../context/OSContext';
import {autoApp,observerIds,parseObservation,observationModes,observationMinutes,type Observation} from '../../utils/desktopPet/observation';
import {petImage,type PetState} from '../../utils/desktopPet/state';
import {isSelfPet} from '../../utils/desktopPet/self';
import {isPetReleased} from '../../utils/desktopPet/petRecord';

function ObserverOption({char,on,select}:{char:CharacterProfile;on:boolean;select:()=>void}){
    const vector=char.chibiStudio?.vectorPet?.img;
    const photo=useBlobRefUrl(vector||petImage(char));
    const [broken,setBroken]=useState('');
    return <label className="tide-observer" title={char.name}>
        <input type="checkbox" checked={on} onChange={select} aria-label={char.name}/>
        <span className="tide-observer-face" aria-hidden="true">
            {photo&&photo!==broken?<span><img src={photo} alt="" className={vector?'is-vector':''}
                onError={()=>setBroken(photo)}/></span>:char.name.slice(0,1)}
            <i>{on&&<Check weight="bold" size={11}/>}</i>
        </span>
        <span className="tide-observer-name">{char.name}</span>
    </label>;
}

export function PetObservationSettings({state,change,apps}:{state:PetState;change:(fn:(s:PetState)=>void)=>void;apps:{id:AppID;name:string}[]}){
    const {characters}=useOS();
    const helpId=React.useId();
    const [showHelp,setShowHelp]=useState(false);
    const observation=state.observation;
    const hasSelf=state.active.some(isSelfPet);
    const [mode,setMode]=useState<keyof typeof observationModes>(observation?.mode??'manual');
    const [ids,setIds]=useState(()=>observation?observerIds(observation):[state.primaryId||state.active[0]].filter(id=>id&&!isSelfPet(id)));
    const [minutes,setMinutes]=useState<Observation['minutes']>(observation?.minutes??3);
    const [scope,setScope]=useState<AppID[]>(observation?.apps??[AppID.Launcher]);
    const active=state.active.filter(id=>!isSelfPet(id)).map(id=>characters.find(c=>c.id===id)).filter((c):c is CharacterProfile=>!!c);
    const selfOnly=hasSelf&&!active.length;
    const allowed=apps.filter(a=>autoApp(a.id)&&!state.muted.includes(a.id));
    const selected=scope.filter(id=>allowed.some(a=>a.id===id));
    const participants=ids.filter(id=>active.some(char=>char.id===id));
    const watching=observerIds(observation).filter(id=>isPetReleased(state,id)).map(id=>active.find(char=>char.id===id)?.name).filter(Boolean);
    const next=mode!=='manual'&&participants.length ? parseObservation({
        mode,minutes,charId:participants[0],charIds:participants,apps:selected,
    }):undefined;
    const changed=JSON.stringify(observation)!==JSON.stringify(next);
    const IntervalIcon=mode==='random'?Shuffle:Clock;
    function manual(){
        setMode('manual');
        if(observation)change(s=>{delete s.observation;});
    }
    function save(){
        if(!next)return;
        change(s=>{
            if(!observerIds(next).every(id=>s.active.includes(id))||next.apps.some(id=>s.muted.includes(id)))
                throw Error('出勤或回避范围已变化，请重新选择');
            s.observation=next;
        });
    }
    return <div className="pet-card pet-vision" data-pet-private>
        <div className="tide-vision-heading">
            <h2 className="pet-card-title tide-setting-title">
                <svg aria-hidden="true" viewBox="0 0 28 28">
                    <path d="M1 14Q14-3 27 14 14 31 1 14Z" opacity=".26"/>
                    <circle cx="14" cy="14" r="6"/>
                    <path fill="var(--tide-on-accent)" d="M15 9q0 4 4 4-4 0-4 4-1-4-4-4 3 0 4-4Z"/>
                </svg>
                借眼看屏幕
            </h2>
            {!selfOnly&&<button type="button" className="tide-vision-help" aria-label="借眼看屏幕说明"
                aria-expanded={showHelp} aria-controls={helpId} onClick={()=>setShowHelp(open=>!open)}>
                <span aria-hidden="true">?</span>
            </button>}
        </div>
        {hasSelf&&<p className="pet-hint">自己的桌宠不能借眼看屏幕。{selfOnly?'请先让一位角色出勤。':''}</p>}
        {!selfOnly&&<>
        <div className="pet-hint tide-privacy tide-vision-notes" id={helpId} hidden={!showHelp}>
            <p>让伙伴看看你在 SullyOS 里打开的这一屏，说一句感想。看不到手机里的其他应用。</p>
            <p><strong>手动邀请</strong>　长按想邀请的桌宠，点「吐槽当前页」。选「只看文字」分享可见文字，选「看图」分享这一屏的截图。短评会记入手记，也会发到你们的私聊。</p>
            <p><strong>自动借看</strong>　选好出勤伙伴、间隔和应用，确认开启后才会定时或随机看一眼。最多选三位，同一轮只有一位借看。只在 SullyOS 前台读取允许页面的可见文字，不截图。短评只留在气泡和手记里。选「仅手动」就能关闭。</p>
            <p><strong>分享范围</strong>　页面内容和该伙伴的私聊上下文会发送至对话 API，可能产生费用。若启用了识图 API，截图会先发送至识图 API 生成描述。回避列表中的应用、锁屏和密码页会暂停借看。</p>
        </div>
        <p className="pet-hint" role="status">{observation?
            (!state.enabled?'放出桌宠后才会自动观察。':!watching.length?'等待放出指定伙伴。':!observation.apps.some(id=>allowed.some(a=>a.id===id))?'可见范围已全部回避。':watching.join('、')+' · '+observationModes[observation.mode]+'观察中'):
            mode==='manual'?'长按桌宠，点「吐槽当前页」才会借看。':'确认开启前，伙伴只会在你邀请时看屏幕。'}</p>
        <div className="pet-pills" role="group" aria-label="借眼方式">{(['manual','interval','random'] as const).map(k=>
            <button key={k} type="button" aria-pressed={mode===k} onClick={()=>k==='manual'?manual():setMode(k)}>{observationModes[k]}</button>)}</div>
        {mode!=='manual'&&<>
            <div className="tide-observer-group" role="group" aria-label="谁来看看">
                <div>谁来看看 <small>{active.length?'可多选 · 每次轮到一位':'请先在阵容里选择伙伴'}</small></div>
                {!!active.length&&<div className="tide-observers">
                    {active.map(c=><ObserverOption key={c.id} char={c} on={participants.includes(c.id)}
                        select={()=>setIds(participants.includes(c.id)?participants.filter(id=>id!==c.id):[...participants,c.id])}/>)}
                </div>}
            </div>
            <TideChoice label="观察间隔" value={String(minutes)}
                pick={n=>setMinutes(Number(n) as Observation['minutes'])}
                hint={mode==='random'?'每轮在所选范围内随机等一段时间。':'每隔一段时间，轮到一位伙伴看一眼。'}
                options={observationMinutes.map(n=>({value:String(n),icon:<IntervalIcon weight="duotone"/>,
                    name:(mode==='random'?n+'～'+n*2:'每 '+n)+' 分钟'}))}/>
            <details><summary>允许自动观察的 App <span>{selected.length} 个</span></summary>
                <div className="pet-mute-grid">
                    {!allowed.length&&<p className="pet-hint">暂无可选应用，请先调整下方的回避列表。</p>}
                    {allowed.map(a=><label className="pet-mute-item" key={a.id}>{a.name}
                    <input type="checkbox" checked={selected.includes(a.id)} onChange={()=>setScope(prev=>prev.includes(a.id)?prev.filter(x=>x!==a.id):[...prev,a.id])}/>
                </label>)}</div>
            </details>
            <p className="pet-hint tide-privacy" id="tide-observation-privacy">
                仅当 SullyOS 在前台时，自动观察才会将所选页面的<strong>可见文字和角色私聊上下文</strong>发送至对话 API，可能产生费用。
                不自动截图，回避列表优先。短评仅在气泡和手记中显示。
            </p>
            <button className="pet-primary" type="button" aria-describedby="tide-observation-privacy" disabled={!next||!changed} onClick={save}>
                {!participants.length?'请选择出勤伙伴':!selected.length?'请选择允许的 App':changed?(observation?'更新自动观察':'同意并开启自动观察'):'自动观察设置已保存'}
            </button>
        </>}
        </>}
        {selfOnly&&observation&&<p className="pet-hint" role="status">自动观察已暂停，等待指定角色出勤。</p>}
        {observation&&<button type="button" className="pet-vision-stop" onClick={manual}>关闭自动观察</button>}
    </div>;
}
