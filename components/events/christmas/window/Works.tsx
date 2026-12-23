import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { clean, counter, finish, isPair, lookOf, partAt, pieces, placeNames, portraitReason, portraitSlots, ringBell, scene, stageLine, validLook } from './stalls';
import type { Choice, Draft, Extra, Look, Place, ShopContext, Visit } from './stalls';
import { Paper, Portrait } from './StallPaper';
import { Souvenir } from './Shops';
import { workText } from './workText';
import './works.css';

type Props = ShopContext & {
    privateCut?: boolean; secondStop?:boolean;
    draft?: unknown;
    onDraft: (value: Draft) => void;
    onBoundary?: (choice:'correct'|'drop') => void;
    onComplete: (visit: Visit) => void;
};

const labels = {
    shop: '下滑看详情，遇到不同意的地方就按铃。',
    cinema: '往下看完三格。点喜欢的那一格，散场时带走。',
    portrait: '替画家搭一身，再看看对方是怎么画你的。',
    theatre: '这回你来演对方。读到交棒处可以自己接台词。',
    awards: '往下拆三封信。看完可以领奖，也可以反颁给主持人。',
};
const bounded = (n: unknown, min:number, max:number): n is number => typeof n==='number' && Number.isInteger(n) && n>=min && n<=max;
function plan(raw:unknown,place:Place):Draft {
    const d:Draft=raw && typeof raw==='object'?raw:{};
    const f=d.finished, v=f?.visit;
    if(f && v && v.place===place && (!v.pair || isPair(v.pair)) &&
        [v.event,v.result,v.prop,v.lead,v.line??'',f.interlude,f.reply].every(s=>typeof s==='string')) return {finished:f};
    return {
        editing:d.editing===true, text:typeof d.text==='string'?d.text.slice(0,44):'',
        keep:bounded(d.keep,0,2)?d.keep:1,
        complaint:d.complaint===2?2:undefined,
        mine:validLook(d.mine)?d.mine:undefined,
        reason:bounded(d.reason,0,3)?d.reason:0,
        changedSlot:bounded(d.changedSlot,0,3)?d.changedSlot:undefined,
        side:d.side===1?1:0,
    };
}
function Block({title,children,kind=''}:{title:string;children:ReactNode;kind?:string}){
    return <section className={'ww-block '+kind}><h4>{title}</h4>{children}</section>;
}
function SceneArt({place,page=1,side}:{place:Place;page?:number;side?:number}){
    return <div className="ww-art"><Paper place={place} page={page} side={side}/></div>;
}
function Audience({review,reply,extra,labels}:{review:string;reply:string;extra:string;labels:string[]}){
    return <div className="ww-post">
        <h4>{labels[0]}</h4><p>{review}</p>
        <div className="ww-reply"><h4>{labels[1]}</h4><p>{reply}</p></div>
        <h4>{labels[2]}</h4><p>{extra}</p>
    </div>;
}
export function Works({draft,onDraft,onBoundary,onComplete,privateCut=false,secondStop,...ctx}:Props){
    const {place,name,user,script,first}=ctx;
    const d=plan(draft,place);
    const done=d.finished;
    const fix=useRef<HTMLDivElement>(null);
    const [more,expand]=useState(false);
    const [spoken,speak]=useState('');
    const shell=useRef<HTMLElement>(null);
    const editor=useRef<HTMLInputElement>(null);
    const set=(x:Partial<Draft>)=>onDraft({...d,...x});
    const action=counter[place];
    const text=scene(ctx);
    const w=workText(ctx);
    const keep=d.keep??1;
    const pair=lookOf(ctx,d);
    const slot=d.reason??0;
    const award=place==='awards' && d.side===1;
    const next=({
        shop:d.complaint?'收下改好的标签':'收下商品标签',
        cinema:'留下第'+(keep+1)+'格胶片',portrait:'收好两张小像',
        awards:award?'把奖杯交给主持人':'收下奖章',theatre:'说完这句，谢幕',
    })[place];
    function decide(choice:Choice,detail?:Extra){
        const out=finish(ctx,d,choice,detail);
        expand(false);
        onDraft(out);
        if(choice!=='play')onBoundary?.(choice);
    }
    useLayoutEffect(()=>{
        if(!done)return;
        shell.current?.focus({preventScroll:true});
        shell.current?.scrollIntoView({block:'start',behavior:'instant'});
    },[!!done]);
    useLayoutEffect(()=>{
        if(d.complaint===2 && !done)fix.current?.scrollIntoView({block:'center',behavior:'instant'});
    },[d.complaint,!!done]);
    useLayoutEffect(()=>{if(d.editing)editor.current?.focus({preventScroll:true})},[d.editing]);
    function store(){
        const correction=clean(script?.correct,280)||ringBell(ctx,2);
        const warning=text.part2.replace(/^注意事项[：:　 ]+/u,'');
        return <>
            <SceneArt place={place} page={2}/>
            <div className="ww-price"><strong>{privateCut?'一晚':'一张双人票'}</strong><span>仅此一件</span><span aria-label="推荐指数五星">★★★★★</span></div>
            <Block title="商品详情"><p>{text.part1}</p></Block>
            <Block title="本店推荐"><p>{w.highlight}</p></Block>
            <Block title="规格与包装"><p>{w.spec}</p></Block>
            <Block title="使用说明"><p>{w.guide}</p></Block>
            <Block title="注意事项" kind="ww-warning">
                <p>{d.complaint?<del>{warning}</del>:warning}</p>
                {d.complaint?<div ref={fix} className="ww-erratum" role="status"><b>投诉成立　·　已更正</b><p>{correction}</p></div>:
                    <button data-stall-action="bell-now" className="ww-inline" onClick={()=>set({complaint:2})}>按铜铃，让撰稿人改这一条</button>}
            </Block>
            <Block title="常见故障与排查"><p>{w.problem}</p></Block>
            <Block title="买家问答"><p>{w.answer}</p></Block>
            <Block title="买家晒评"><p>{text.part3}</p></Block>
            <Audience {...w} labels={['★☆☆☆☆　匿名买家','商家回复 · '+name,'买家于今晚追加评价']}/>
            <Block title="不适用人群"><p>已经穿好外套并且发誓「这就走」的人。请先脱下外套，重新评估。</p></Block>
            <Block title="售后须知"><p>不合心意，点下方「改一改」即可当场退货。陪同人员仍然负责拎袋子。</p></Block>
            <Block title="买过这件的人还看了"><p>{first?.place==='cinema'?'可以反悔的双人画框':'雪夜影院座位券'}　·　凭双人票入场</p></Block>
        </>;
    }
    function movie(){
        return <>
            <SceneArt place={place} page={0}/>
            <Block title="首映档案"><p>{w.spec}</p></Block>
            <Block title="剧情简介"><p>{w.highlight}</p></Block>
            <div className="ww-roll" role="group" aria-label="选一格带走">
                {[0,1,2].map(i=><button key={i} aria-pressed={keep===i} data-stall-action={'frame-'+i} onClick={()=>set({keep:i})}>
                    <SceneArt place={place} page={i+1}/>
                    <span className="ww-cut">{'0'+(i+1)+'　／　03'}<b>{keep===i?'✓ 已选这格':'选这格'}</b></span>
                    <span className="ww-copy">{partAt(text,i)}</span>
                </button>)}
            </div>
            <Block title="导演访谈"><p>{w.guide}</p></Block>
            <Block title="未公映片段" kind="ww-outtake"><p>{w.problem}</p>
                <h4>为什么剪掉这一段</h4><p>{w.answer}</p>
            </Block>
            <Audience {...w} labels={['首映长评','导演回复 · '+name,'散场彩蛋']}/>
        </>;
    }
    function portraits(){
        const [you,them]=pair;
        return <>
            <Block title="画室订单"><p>{w.spec}</p></Block>
            <Block title={'你画的 '+name}>
                <div className="ww-sitter"><Portrait look={them}/>
                    <div>{portraitSlots.map((label,i)=><button key={label} data-stall-action={'look-'+i}
                        aria-label={'更换'+label+'，当前为'+pieces[i][them[i]]}
                        onClick={()=>{const mine:Look=[...them];mine[i]=(mine[i]+1)%3;set({mine})}}>
                        <span>{label}</span>{pieces[i][them[i]]} ›
                    </button>)}</div>
                </div>
            </Block>
            <Block title={name+' 画的你'}><p>{w.highlight}</p>
                <div className="ww-pair">{pair.map((look,i)=><figure key={i}><Portrait look={look}/><figcaption>{i?name:user}</figcaption></figure>)}</div>
                <p>{text.part1}</p>
            </Block>
            <Block title="画家手记"><p>{text.part2}</p><p>{w.guide}</p>
                <div className="ww-choices" role="group" aria-label="问问这儿为什么这样画">{portraitSlots.map((k,i)=><button key={k} onClick={()=>set({reason:i})} aria-pressed={slot===i}>{k}</button>)}</div>
                <p aria-live="polite">{portraitReason(you,slot)}</p>
                <button className="ww-inline" onClick={()=>set({changedSlot:d.changedSlot===slot?undefined:slot})}>{d.changedSlot===slot?'换回原样':'我想换个'+portraitSlots[slot]}</button>
            </Block>
            <Block title="画坏的那一张"><p>{w.problem}</p><p>{w.answer}</p></Block>
            <Block title="揭幕"><p>{text.part3}</p></Block>
            <Audience {...w} labels={['观展留言','画家答复 · '+name,'藏在画背的字']}/>
        </>;
    }
    function awards(){
        return <>
            <SceneArt place={place} page={0}/>
            <Block title="开场词"><p>{w.spec}</p></Block>
            <Block title="提名名单"><p>{w.highlight}</p></Block>
            <Block title="评审细则"><p>{w.guide}</p></Block>
            <Block title="第一封　✧"><p>{text.part1}</p></Block>
            <Block title="第二封　✧"><p>{text.part2}</p></Block>
            <Block title="临时休庭"><p>{w.problem}</p><h4>主审答复</h4><p>{w.answer}</p></Block>
            <Block title={'特别奖　·　'+text.title} kind="ww-prize">
                <SceneArt place={place} page={3}/><p>{text.part3}</p>
                <button className="ww-inline" data-stall-action="host" onClick={()=>set({side:award?0:1})} aria-pressed={award}>
                    {award?'✓ 反颁给主持人，点此撤回':'反过来给主持人颁奖'}
                </button>
            </Block>
            <Audience {...w} labels={['落选来信','主持人回函 · '+name,'后台花絮']}/>
        </>;
    }
    function stage(){
        return <>
            <SceneArt place={place} page={1}/>
            <Block title="今晚戏单"><p>{w.spec}</p></Block>
            <Block title="交换角色"><p>{w.highlight}</p></Block>
            <Block title="开场"><p>{text.part1}</p><p>{w.guide}</p></Block>
            <Block title={name+' 演你'}><p>{text.part2}</p></Block>
            <Block title="幕后意外"><p>{w.problem}</p><p>{w.answer}</p></Block>
            <Block title={'现在，你演 '+name} kind="ww-lines">
                <p>{text.part3}</p><SceneArt place={place} page={3} side={d.side}/>
                <label>你的即兴台词
                    <input data-stall-input={d.editing?undefined:''} disabled={d.editing} maxLength={44} placeholder={stageLine(ctx,{})} value={d.editing?'':d.text??''}
                        onChange={e=>{speak('');set({text:e.target.value,editing:false})}}/>
                </label>
                <button className="ww-inline" onClick={()=>{speak(stageLine(ctx,d));set({side:d.side?0:1})}}>让纸偶演一遍</button>
                {spoken&&<p role="status">「{spoken}」</p>}
            </Block>
            <Audience {...w} labels={['前排观众','纸偶回嘴','谢幕加演']}/>
        </>;
    }
    const peek=({shop:'商品手册',cinema:'首映夜刊',portrait:'私人画册',awards:'颁奖典礼',theatre:'交换喜剧'})[place];
    const draw=({shop:store,cinema:movie,portrait:portraits,awards,theatre:stage})[place];
    return <article ref={shell} tabIndex={-1} className="ww-work" data-work={place}>
        {done?<div className="six-stall" data-stall-event="">
            <p className="six-stall-event">{done.visit.event}</p>
            <Souvenir visit={done.visit}/>
            <p className="six-prediction">{done.reply}</p>
            <p>{done.visit.lead}</p><p data-stall-result="">{done.visit.result}</p>
            {done.interlude&&<p>{done.interlude}</p>}
        </div>:<>
            <p className="ww-intro">{text.scene}</p>
            <p className="ww-hint">{labels[place]}</p>
            <div className="ww-sheet">
                <header><span>{placeNames[place]}　·　{peek}</span>
                    <h2>{place==='awards'?'平安夜特别奖':text.title}</h2>
                    <span>{name}　为　{user}</span>
                </header>
                {draw()}
                <div className="ww-end">✦　{peek}　完　✦</div>
            </div>
        </>}
        <footer className="ww-foot">
            {done?<button className="wn-btn primary" data-stall-action="complete" data-stall-next=""
                onClick={()=>onComplete(done.visit)}>{(secondStop??!!first)?'收好，回咖啡馆':'收好，选下一站'} →</button>:
                d.editing?<div className="ww-edit">
                    <label>{action.edit}<input data-stall-input="" ref={editor} maxLength={44} value={d.text||''} placeholder={action.suggestion}
                        onChange={e=>set({text:e.target.value})}/></label>
                    <button className="wn-btn sub" onClick={()=>set({editing:false,text:''})}>取消</button>
                    <button className="wn-btn primary" data-stall-action="approve" data-stall-next="" onClick={()=>decide('correct')}>换这版</button>
                </div>:<>
                    {more&&<div className="ww-tools">
                        <button data-stall-action="correct" onClick={()=>{expand(false);set({editing:true,text:''})}}>{action.edit}</button>
                        <button data-stall-action="drop" onClick={()=>decide('drop')}>不想聊这个</button>
                    </div>}
                    <div className="ww-primary">
                        <button className="wn-btn sub" data-stall-action="more" aria-expanded={more} onClick={()=>expand(v=>!v)}>{more?'收起':'改一改'}</button>
                        <button className="wn-btn primary" data-stall-action="play" data-stall-next=""
                            onClick={()=>decide('play',award?'host':place==='shop'&&!d.complaint?'accept':undefined)}>{next} →</button>
                    </div>
                </>}
        </footer>
    </article>;
}
