import React, {useEffect, useRef, useState} from 'react';
import {useOS} from '../../context/OSContext';
import Home3DEntry from './Home3DEntry';
import HomeFigureStudio from '../../components/character/HomeFigureStudio';
import {isHomeDefinition} from './homeDefinition';
import {isScheduleFeatureOn, generateDailyScheduleForChar} from '../../utils/scheduleGenerator';
import {getDailyScheduleForChar} from '../../utils/dailySchedule';
import {isCharReplying} from '../../utils/amsgInstantChat';
import {hasHomeSchedulePositions} from '../../utils/homeSchedule';
import {createStarterHome} from './starterHome.js';
import {HomePalettePicker} from './HomePalettePicker';
import {useGeneration} from '../../hooks/useGeneration';
import {markAmsgStateDirty} from '../../utils/amsgStateSync';
import TokenImg from '../../components/os/TokenImg';
import BackButton from '../../components/os/BackButton';
import {UserCircle,CheckCircle} from '@phosphor-icons/react';
import {homelyPaletteStyle} from '../../components/os/homelyPalette';

export default function Home3DSetupEntry(props: React.ComponentProps<typeof Home3DEntry>) {
    const {userProfile, apiConfig, groups, realtimeConfig, theme} = useOS();
    // 入住引导、双方手办柜和捏人器共用居家配色，整个流程底色一致
    const homelyStyle = homelyPaletteStyle(theme?.homelyPalette);
    const char = props.character;
    const homely = props.presentation === 'homely';
    const [figureOwner, setFigureOwner] = useState<'user' | 'char' | 'choose' | null>(null);
    // 日程只在进门前检查。进去以后日程补全、换日或扩建都不再重查，否则会卸载场景、中断进行中的对话
    const [scheduleCheck, setScheduleCheck] = useState<'reading' | 'missing' | 'passed'>('reading');
    const passed = scheduleCheck === 'passed';
    const [busy, setBusy] = useState(false), [error, setError] = useState('');
    const [retry, setRetry] = useState(0);
    const alive = useRef(true);
    useEffect(() => {alive.current = true; return () => {alive.current = false;};}, []);
    const defined = isHomeDefinition(char?.homeDefinition);
    const hasRooms = !!char?.home3D?.rooms.length;
    const onChange = useRef(props.onChange); onChange.current = props.onChange;
    const choosePalette = async (palette:string) => {
        if(busy)return;setBusy(true);setError('');
        try {
            const response=await fetch(`${import.meta.env.BASE_URL}room3d/catalog.json`);
            if(!response.ok)throw Error('房间素材加载失败');
            const catalog=await response.json();
            if(alive.current)onChange.current(createStarterHome(catalog,palette));
        }catch(e){if(alive.current)setError(String(e));}
        finally{if(alive.current)setBusy(false);}
    };
    const roomKey = char?.home3D?.rooms.map(room => room.id).join('|');
    useEffect(() => {
        let cancelled = false;
        if (passed || !char || !defined || !hasRooms) return;
        if (!isScheduleFeatureOn(char)) {setScheduleCheck('passed'); return;}
        getDailyScheduleForChar(char).then(schedule => {if (!cancelled) setScheduleCheck(hasHomeSchedulePositions(schedule, char) ? 'passed' : 'missing');})
            .catch(error => {
                console.warn('[Home] 进门前未能读取今天的日程', error);
                if (!cancelled) setError('日程读取失败，请重试。');
            });
        return () => {cancelled = true;};
    }, [char?.id, char?.scheduleFeatureEnabled, char?.scheduleStyle, defined, roomKey, retry, passed]);
    const schedule = useGeneration(`home-schedule:${char?.id}`, {onSettled: outcome => {if (outcome === 'done') setRetry(n => n + 1);}});
    const regenerate = () => char && schedule.run('正在生成日程', async gen => {
        if (!apiConfig.apiKey || !apiConfig.baseUrl || !apiConfig.model) throw Error('尚未配置聊天 API。请先在设置中配置，再补全日程。');
        // 角色可能在回复里改日程，新生成的那份就会作废，白调用一次
        if (isCharReplying(char.id)) throw Error('该角色正在回复。请稍后再试。');
        // 本机已有一轮在跑（多半是聊天页发起的）时会等它的结果，不另发一份
        const result = await generateDailyScheduleForChar(char, userProfile, apiConfig, true, gen.signal);
        // 失败会原样抛出；没有结果只剩云端正在生成这一种
        if (!result) throw Error('该角色的日程正在生成。请稍后再试。');
        if (!hasHomeSchedulePositions(result, char)) throw Error('部分日程缺少房间。请重新生成。');
        markAmsgStateDirty({char, userProfile, groups, realtimeConfig});
    });
    if (!char) return <Home3DEntry {...props} />;
    const charReady = !!char.chibiStudio?.home3D?.state, userReady = homely || !!userProfile.chibiStudio?.home3D?.state;
    const residents = homely ? [] : [
        ...(userReady ? [{id: 'user', label: userProfile.name || '你', state: userProfile.chibiStudio!.home3D!.state, hair: userProfile.chibiStudio!.home3D!.hair}] : []),
        ...(props.residents ?? []).filter(resident => resident.id !== 'user'),
    ];
    let gate: React.ReactNode;
    const button = 'min-h-[48px] w-full rounded-xl border border-[#b0b0b0] px-4 py-3 mt-3 disabled:opacity-40';
    if (!charReady || !userReady || !hasRooms || !passed) {
        gate = <section className="home-definition" style={homelyStyle}><div className="home-definition-content">
            <BackButton onClick={() => {if (!busy) props.onBack();}} />
            <p className="home-definition-eyebrow">入住 · {!charReady || !userReady?'认识住客':'安排日常'}</p>
            <h1>{!charReady || !userReady ? '谁住在这里？' : '让日程找到房间'}</h1>
            {!charReady || !userReady ? <><p className="home-definition-intro">{homely?'为角色准备一份家园形象，就可以面对面相处。':'各选一份形象，也可以沿用手办柜里的自己。'}</p>
                <div className="home-resident-choices">{[{id:'char' as const,name:char.name,ready:charReady,img:char.chibiStudio?.home3D?.img??char.sprites?.chibi},{id:'user' as const,name:userProfile.name||'你',ready:userReady,img:userProfile.chibiStudio?.home3D?.img??userProfile.vrState?.chibi?.img}].filter(owner=>!homely||owner.id==='char').map(owner=><button key={owner.id} onClick={()=>setFigureOwner(owner.id)} aria-label={`${owner.id==='char'?char.name:'你'}的形象 · ${owner.ready?'已准备好，可修改':'去捏人'}`}><span className="home-resident-preview">{owner.img?<TokenImg value={owner.img}/>:<UserCircle size={76} weight="thin"/>}</span><strong>{owner.name}</strong><span>{owner.ready?<><CheckCircle/>准备好了</>:'选择形象'}</span></button>)}</div><p className="home-onboarding-footnote">{homely?'你就是镜头另一边的人。':'保存一位，就接着准备另一位。'}</p></> : !hasRooms || scheduleCheck === 'reading' ? <p>正在读取房间与日程…</p> : <>
                <p className="home-definition-intro">{char.name}的旧日程还没标房间。补全后，在家和外出都会同步到这里。</p>
                <p className="home-onboarding-footnote">调用一次 API；成功后替换今天的日程。</p>
                <button className="home-definition-submit" disabled={schedule.running} onClick={() => void regenerate()}>{schedule.running ? '正在生成日程…' : schedule.failure ? '重试' : '重新生成并补全位置'}</button>
                {schedule.running && <button className={button} onClick={schedule.stop}>停止</button>}
                {schedule.failure && <p role="alert" className="mt-4 text-sm text-red-700">{schedule.failure.title}。{schedule.failure.action}</p>}
                <button className={button} onClick={() => setScheduleCheck('passed')}>稍后再生成，先看看家园</button></>}
            {error && <div role="alert" className="mt-4 text-sm text-red-700">{error}<button className={button} disabled={busy} onClick={() => {setError(''); setRetry(n => n + 1);}}>重新检查</button></div>}
        </div></section>;
    }
    if(!hasRooms&&charReady&&userReady)gate=<section className="home-definition" style={homelyStyle}><div className="home-definition-content"><BackButton onClick={props.onBack} /><HomePalettePicker busy={busy} onChoose={id=>void choosePalette(id)}/>{error&&<p role="alert">{error}</p>}</div></section>;
    return <><Home3DEntry {...props} suspended={props.suspended||figureOwner!==null} user={userProfile} api={apiConfig} conversationContext={{groups,realtimeConfig}} residents={residents} formStyle={homelyStyle} beforeEnter={gate} onFigures={() => setFigureOwner(homely?'char':'choose')} />
        {figureOwner==='choose'?<div className="home-cabinet-choose" style={homelyStyle} role="dialog" aria-label="双方手办柜"><BackButton onClick={()=>setFigureOwner(null)} aria-label="返回家园" /><h2>打开谁的手办柜？</h2><div className="home-resident-choices"><button onClick={()=>setFigureOwner('char')}><UserCircle size={52}/><strong>{char.name}</strong></button><button onClick={()=>setFigureOwner('user')}><UserCircle size={52}/><strong>{userProfile.name||'你'}</strong></button></div></div>:figureOwner&&<HomeFigureStudio key={figureOwner} charId={figureOwner === 'char' ? char.id : undefined} onClose={() => setFigureOwner(null)} startEditing={figureOwner === 'char' ? !charReady : !userReady} />}
    </>;
}
