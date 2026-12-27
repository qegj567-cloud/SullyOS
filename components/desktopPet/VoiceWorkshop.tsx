import React,{useEffect,useRef,useState} from 'react';
import {Theatre,VoiceCharm} from './VoiceDecor';
import PetFigure from './PetFigure';
import {resolvePetTheme} from '../../utils/desktopPet/state';
import {BookOpenText,CaretDown,MagicWand,Minus,PencilSimpleLine,Sparkle,CaretLeft,CaretRight,Check,X} from '@phosphor-icons/react';
import type {CharacterProfile} from '../../types';
import {useOS} from '../../context/OSContext';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import {useConfirmDialog} from '../../hooks/useConfirmDialog';
import {changePets} from '../../utils/desktopPet/store';
import type {PetState} from '../../utils/desktopPet/state';
import {activities,memories,corpusFields,cleanLines,lineLimit,memoryField,recentExperiences,type Corpus} from '../../utils/desktopPet/localReactions';
import {petEvent} from '../../utils/desktopPet/actions';
import {isSelfPet} from '../../utils/desktopPet/self';
import {describeGenerationError} from '../../utils/generationRuns';
import {logShownInPlace} from '../../utils/requestFailure';


const keys=Object.keys(corpusFields);
const groups=[['小小日常',Object.keys(activities)],['生活回忆',Object.keys(memories)]] as const;
const stages={reading:'正在读取角色记忆与对话',writing:'正在编织专属语料',checking:'正在核对每一个场景'};
type Phase=keyof typeof stages;
const toDraft=(bank:Corpus)=>Object.fromEntries(Object.entries(bank).filter(([k])=>Object.hasOwn(corpusFields,k)).map(([key,lines])=>[key,lines.join('\n')]));
function collect(draft:Record<string,string>){
    const bank:Corpus={};
    for(const key of keys){
        const lines=(draft[key]||'').split('\n').map(line=>line.trim()).filter(Boolean);
        if(!lines.length)continue;
        const cleaned=cleanLines(key,lines);
        if(cleaned.length!==lines.length)throw Error('请检查「'+corpusFields[key]+'」的字数、重复句或占位符。');
        bank[key]=cleaned;
    }
    return bank;
}

export default function VoiceWorkshop({char,state,close}:{char:CharacterProfile;state:PetState;close:()=>void}){
    const os=useOS();
    const self=isSelfPet(char.id);
    const [base]=useState(()=>state.corpora?.[char.id]||{});
    const [draft,setDraft]=useState(()=>toDraft(base));
    const [key,select]=useState('hello'),[direction,instruct]=useState('');
    const [phase,setPhase]=useState<Phase|null>(null),[message,status]=useState(''),[error,fail]=useState('');
    const [mini,minimize]=useState(false),[saving,save]=useState(false);
    const control=useRef<AbortController|null>(null);
    const {requestConfirm,confirmDialog}=useConfirmDialog({portal:true,zIndex:10010});
    const [modelDraft,generated]=useState(false);
    const count=keys.filter(k=>draft[k]?.trim()).length;
    const dirty=keys.some(k=>(draft[k]||'')!==(base[k]?.join('\n')||''));
    const busy=!!phase||saving;
    const [take,setTake]=useState(0);
    const remember=useRef<string[]>([]);
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dialog=useRef<HTMLDialogElement>(null);
    useEffect(()=>{if(!mini)dialog.current?.showModal();},[mini]);
    useEffect(()=>()=>{control.current?.abort();},[]);
    function stop(){
        control.current?.abort();control.current=null;setPhase(null);status('已停止，原稿仍在。');
    }
    async function leave(){
        if(saving)return;
        if((phase||dirty)&&!await requestConfirm({title:'离开语料工坊？',message:'未保存的修改会丢失，进行中的生成会停止。也可以先收起工坊。',confirmText:'离开'}))return;
        stop();close();
    }
    useLocalBackHandler(()=>{void leave();return true;},105,!mini);

    async function scan(field?:string){
        if(control.current||saving)return;
        let existing:Corpus;
        try{existing=collect(draft);}catch(e){fail((e as Error).message);return;}
        if((field?existing[field]:count)&&!await requestConfirm({title:field?'改写此项？':self?'重新生成整包？':'重新扫描角色？',
            message:'将生成新的预览稿。点击「保存语料包」后才会替换已保存的内容。',confirmText:'生成预览',variant:'info'}))return;
        const request=new AbortController();control.current=request;
        fail('');status('');setPhase('reading');petEvent(field?'语料改写':'语料扫描');
        try{
            const {scanCorpus}=await import('../../utils/desktopPet/scanCorpus');
            if(request.signal.aborted)return;
            const result=await scanCorpus({char,user:os.userProfile,api:os.apiConfig,presets:os.apiPresets,realtime:os.realtimeConfig,
                existing,direction,field,events:recentExperiences(state,char.id),signal:request.signal,onPhase:setPhase});
            if(request.signal.aborted)return;
            setDraft(d=>({...d,...toDraft(result)}));setTake(0);generated(true);petEvent('语料生成成功');
            status(field?'已改写 · 等你保存':'共鸣完成 · 等你保存');
        }catch(e){
            if(!request.signal.aborted){
                petEvent('语料生成失败');
                logShownInPlace('[桌宠] 语料生成失败',e);
                const advice=describeGenerationError(e);
                fail(advice?`${advice.title}。${advice.action}原稿已保留。`:'生成已中断，原稿已保留。');
            }
        }finally{if(control.current===request){control.current=null;setPhase(null);}}
    }
    async function commit(){
        if(busy)return;
        let next:Corpus;
        try{next=collect(draft);}catch(e){fail((e as Error).message);return;}
        if(keys.some(k=>base[k]?.length)&&!await requestConfirm({title:'替换已保存的语料？',message:'今后的日常互动和生活回忆会用这一版。',confirmText:'确认保存',variant:'info'}))return;
        save(true);
        try{
            await changePets(s=>{
                if(JSON.stringify(s.corpora?.[char.id]||{})!==JSON.stringify(base))throw Error('这只桌宠的语料已在别处修改，请重新打开工坊。');
                s.corpora??={};
                const letters=Object.fromEntries(Object.entries(base).filter(([k])=>k.startsWith('post_')));
                s.corpora[char.id]={...letters,...next};
                if(modelDraft)s.auto=true;
            });
            petEvent('语料保存');os.addToast(modelDraft&&!state.auto?'语料已保存，已开启本地碎碎念':char.name+'的桌宠记住这些话了','success');close();
        }catch(e){fail((e as Error).message);petEvent('语料保存失败');}
        finally{save(false);}
    }
    const theme=resolvePetTheme(state);
    const progress=phase&&self&&phase==='reading'?'正在整理桌宠经历':phase&&stages[phase];
    if(mini)return <button type="button" data-pet-private data-pet-theme={theme} data-tide={state.tide || 'day'} className="pet-voice-badge" onClick={()=>minimize(false)}>
        <VoiceCharm/>{progress||(error?'生成待检查':dirty?'草稿未保存 · 退出前请保存':char.name+' · 查看语料稿')}</button>;
    const index=keys.indexOf(key);
    const activeGroup=groups.findIndex(([,items])=>items.some(k=>k===key));
    const lines=(draft[key]||'').split('\n').map(s=>s.trim()).filter(Boolean);
    const example=recentExperiences(state,char.id).find(e=>e.kind===key)?.label ||
        ({afterSnack:'草莓大福',afterTrip:'像素萤火湿地',afterWork:'街角巡逻',afterStudy:'料理与手作课'} as Record<string,string>)[key];
    const n=take%Math.max(1,lines.length);
    const sample=lines[n]?.replaceAll('{名称}',()=>example||'');
    function jump(next:string){
        select(next);setTake(0);remember.current[groups.findIndex(([,items])=>items.some(k=>k===next))]=next;
        if(!phase)status('');
    }
    const scanTip=self?'生成时仅将所选场景、定制要求、桌宠经历和原稿发送至对话 API，不读取私聊。保存后可离线使用。':
        '生成时会将角色设定、记忆、可见私聊、桌宠经历和原稿发送至对话 API。保存后可离线使用。';
    return <dialog ref={dialog} data-pet-private data-pet-theme={theme} data-tide={state.tide || 'day'} className="pet-voice" aria-label="桌宠语料工坊" onCancel={e=>{e.preventDefault();void leave();}}>
        <header className="pv-top">
            <button onClick={()=>minimize(true)} aria-label="收起"><Minus weight="bold"/></button>
            <h2><Sparkle weight="fill"/>语料工坊<Sparkle weight="fill"/></h2>
            <button aria-label="关闭语料工坊" onClick={()=>void leave()}><X weight="bold"/></button>
        </header>
        <section className="pv-paper">
            <div className={'pv-scene'+(phase?' running':'')}>
                <Theatre/>
                <div className={'pv-pet'+(!char.chibiStudio?.vectorPet?' still':'')}>
                    <PetFigure char={char} animate={!reduced} motion={phase?'observe':modelDraft?'cheer':'wave'} motionSeq={take}/>
                </div>
                <strong title={char.name}>{char.name}</strong>
                <button type="button" className="pv-talk" aria-disabled={!!phase||lines.length<2} tabIndex={!phase&&lines.length>1?0:-1}
                    onClick={()=>{if(!phase&&lines.length>1)setTake(t=>t+1);}}
                    aria-label={lines.length>1&&!phase?'试读下一句，当前第 '+(n+1)+' 句，'+sample:undefined}>
                    <span key={key+n} aria-live="polite">{progress?progress+'…':sample||'在下面写一句，让我试试？'}</span>
                    {!phase&&lines.length>1&&<small>{n+1} / {lines.length} <CaretRight weight="bold"/></small>}
                </button>
            </div>
            <div className="pv-tabs" role="group" aria-label="语料分类">
                {groups.map(([label,items],i)=><button key={label} type="button" aria-pressed={activeGroup===i}
                    onClick={()=>jump(remember.current[i]||items[0])}><VoiceCharm kind={i}/>{label}</button>)}
            </div>
            <div className="pv-book">
                <div className="pv-picker">
                    <button aria-label="上一项" onClick={()=>jump(keys[(index+keys.length-1)%keys.length])}><CaretLeft weight="bold"/></button>
                    <label>
                        <b>{corpusFields[key]}</b><CaretDown weight="bold" size={15}/>
                        <select aria-label="台词场景" value={key} onChange={e=>jump(e.target.value)}>
                            {groups.map(([label,items])=><optgroup key={label} label={label}>{items.map(k=><option key={k} value={k}>{draft[k]?.trim()?'✓ ':''}{corpusFields[k]}</option>)}</optgroup>)}
                        </select>
                    </label>
                    <button aria-label="下一项" onClick={()=>jump(keys[(index+1)%keys.length])}><CaretRight weight="bold"/></button>
                </div>
                <div className="pv-sheet">
                    <textarea key={key} rows={3} aria-label="场景台词" value={draft[key]||''} disabled={busy} maxLength={lineLimit(key)*12+6}
                        placeholder={memoryField(key)?'例如，还记得那次的{名称}。':'每行一句，留空使用默认台词'}
                        onChange={e=>{
                            const {value,selectionStart}=e.currentTarget;
                            setDraft({...draft,[key]:value});
                            const before=value.slice(0,value.lastIndexOf('\n',selectionStart-1)+1);
                            setTake(before.split('\n').filter(line=>line.trim()).length);
                            fail('');status('');
                        }}/>
                    <div>
                        <small>{lines.length} / 6 句 · 每句 {lineLimit(key)} 字</small>
                        <button disabled={busy} aria-label="用 API 改写此项" onClick={()=>void scan(key)}><MagicWand weight="duotone"/>改写此项</button>
                    </div>
                </div>
                {memoryField(key)&&<p>每句保留「{'{名称}'}」，试读时用{example}代入。</p>}
                <label className="pv-hint">
                    <PencilSimpleLine weight="duotone"/>
                    <input value={direction} maxLength={300} disabled={busy} aria-label="语料定制要求" placeholder="定制语气或称呼（可选）" onChange={e=>instruct(e.target.value)}/>
                </label>
                <p className="pv-consent">{scanTip}</p>
            </div>
        </section>
        <footer className="pv-foot">
            {error?<p role="alert">{error}</p>:<div className="pv-state" role="status">
                <span><BookOpenText weight="duotone"/>{count} / {keys.length} 场景</span>
                {progress||message||(dirty?'草稿未保存':count?'已保存':'尚未定制')}
            </div>}
            <div className="pv-actions">
                {phase?<button className="pv-stop" onClick={stop}>{self?'停止生成':'停止扫描'}</button>:
                    <button className={'pv-scan'+(!dirty&&!count?' primary':'')} onClick={()=>void scan()} disabled={busy}><Sparkle weight="fill"/>{self?(count?'重写整包':'生成整包'):(count?'重扫整包':'扫描性格')}</button>}
                <button disabled={busy||!dirty||!count} className="primary" onClick={()=>void commit()}><Check weight="bold"/>{saving?'保存中…':'保存语料包'}</button>
            </div>
        </footer>{confirmDialog}
    </dialog>;
}
