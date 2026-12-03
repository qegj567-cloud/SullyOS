// The preview uses a fresh memory-only database per page, including after a reload.
import 'fake-indexeddb/auto';
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import UserApp from '../../apps/UserApp';
import LifeRecordApp from '../../apps/LifeRecordApp';
import ContractCardMessage from '../../components/chat/ContractCardMessage';
import type { Message } from '../../types';
import ScheduleApp from '../../apps/ScheduleApp';
import { OSPreviewProvider } from '../../context/OSContext';
import { ContractActivityProvider } from '../../components/schedule/ContractActivityFooter';
import { CalendarWidget } from '../../components/launcher/builtin/CalendarWidget';
import { ScheduleCardView } from '../../components/schedule/ScheduleCard';
import AnniversaryWidget from '../../components/launcher/widgets/AnniversaryWidget';
import { WidgetInstanceSheet } from '../../components/launcher/WidgetInstanceSheet';
import { DB } from '../../utils/db';
import { getDailyScheduleForChar } from '../../utils/dailySchedule';
import { getLocalDateKey } from '../../utils/localDate';
import { appShortcutLaunch } from '../../utils/appShortcutLaunch';
import { DEMO_MODEL_BASE, DEMO_MODEL_ID, isDemoModelUrl, demoModelFetch } from '../../utils/demoModel';
import { AppID, type Anniversary, type CharacterProfile, type DailySchedule, type OSTheme, type Task } from '../../types';

const aiven: CharacterProfile = { id: 'studio-aiven', name: '艾文', avatar: '/sar-portraits/Aiven/normal.webp', memories: [], description: '记得你们的约定', systemPrompt: '温柔、说话简短。' };
const caian: CharacterProfile = { id: 'studio-caian', name: '凯安', avatar: '/sar-portraits/Caian/normal.webp', memories: [], description: '在纽约生活的朋友', systemPrompt: '直接而细心。', customTimezoneEnabled: true, customTimezone: 'America/New_York' };
const roles = [aiven, caian];
const characterGroups = [{id:'demo-friends',name:'通信好友',createdAt:1}];
aiven.groupId = 'demo-friends'; caian.groupId = 'demo-friends';
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
function dateAt(offset: number) {
    const day = new Date();
    day.setDate(day.getDate() + offset);
    return getLocalDateKey(day);
}
const appointment = {charId: aiven.id, time: '15:00', activity: '一起去街角取蛋糕', timeZone: zone};
const anniversaries: Anniversary[] = [
    {id:'birthday', kind:'annual', title:'艾文的生日', date:'2000'+dateAt(8).slice(4), charId:aiven.id},
    {id:'together', kind:'elapsed', title:'我们认识的日子', date:dateAt(-520), charId:aiven.id, aiThought:'你还记得那天借我的伞吗？我后来在门口多放了一把。'},
    {id:'cake',coverImage:'/anniversary/cake-stripes.jpg', kind:'once', title:'一起取草莓蛋糕', date:dateAt(0), charId:aiven.id, appointment},
    {id:'concert', kind:'once', title:'那场落日音乐会', date:dateAt(-3), charId:caian.id},
    {id:'proposal', kind:'once', title:'周末去逛旧书市', date:dateAt(4), charId:caian.id, proposedAppointment:{charId:caian.id, time:'10:30', activity:'逛旧书市', timeZone:zone}},
];
const tasks: Task[] = [
    {id:'habit',pactKind:'habit',targetCount:3,checkInDates:[dateAt(-2),dateAt(-1)],title:'一起读三天诗',supervisorId:aiven.id,tone:'gentle',isCompleted:false,createdAt:5},
    {id:'sealed',createdBy:'char',pactKind:'capsule',capsuleNote:'明年此刻，我们在哪里？',title:'写给明年的信',deadline:dateAt(365),supervisorId:caian.id,tone:'gentle',isCompleted:false,createdAt:6},
    {id:'unlocked',pactKind:'capsule',capsuleNote:'还记得第一张明信片吗？',title:'冬天的回信',deadline:dateAt(0),supervisorId:aiven.id,tone:'gentle',isCompleted:false,createdAt:7},
    {id:'range',pactKind:'personal',title:'画稿',timeSlot:'下午',startDate:dateAt(-1),deadline:dateAt(1),supervisorId:'',tone:'gentle',isCompleted:false,createdAt:8},
    {id:'personal',title:'还图书馆的书',deadline:dateAt(0),supervisorId:'',tone:'gentle',isCompleted:false,createdAt:8},
    {id:'date',title:'一起听音乐',deadline:dateAt(-1),supervisorId:aiven.id,appointment:{...appointment,activity:'听音乐'},tone:'gentle',isCompleted:false,createdAt:9},
    {id:'photos',title:'把旅行照片洗出来',deadline:dateAt(0),supervisorId:aiven.id,tone:'gentle',isCompleted:false,createdAt:4},
    {id:'ticket',title:'订好周末的双人车票',deadline:dateAt(2),supervisorId:caian.id,tone:'gentle',isCompleted:false,createdAt:3},
    {id:'post',title:'寄出冬天的第一张明信片',deadline:dateAt(-2),supervisorId:aiven.id,tone:'gentle',isCompleted:false,createdAt:2},
    {id:'flowers',title:'挑一束桌上的花',supervisorId:aiven.id,tone:'gentle',isCompleted:false,createdAt:1},
    {id:'book',witnessNote:'下次再交换一本。',title:'读完借来的诗集',supervisorId:aiven.id,tone:'gentle',isCompleted:true,completedAt:Date.now(),createdAt:0},
];
if (new URLSearchParams(location.search).has('many')) {
    for (let i=1;i<=100;i++) roles.push({...caian,id:'sample-role-'+i,groupId:undefined,name:'试用角色 '+i});
    for (let i=1;i<=64;i++) {
        anniversaries.push({...anniversaries[0],id:'sample-'+i,title:'纪念日样本 '+i});
        tasks.push({...tasks[tasks.length-1],id:'done-'+i,title:'履约样本 '+i,isCompleted:true,completedAt:Date.now()-i*86400000});
    }
}
const network = window.fetch.bind(window);
window.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!isDemoModelUrl(url)) {
        const target = new URL(url, location.href);
        if (target.origin !== location.origin && !['blob:', 'data:'].includes(target.protocol)) throw new Error('本地试用仅使用示例服务');
        return network(input, init);
    }
    // Leave the real pending state on screen long enough to inspect in this fixture.
    await new Promise(resolve => setTimeout(resolve, 2100));
    const body = JSON.parse(String(init?.body || '{}'));
    const prompt = JSON.stringify(body.messages || []);
    const isTaskReview = prompt.includes('请以你的口吻写下见证') || prompt.includes('时光胶囊');
    if (prompt.includes('请以你的口吻留一句感想') || isTaskReview) {
        const response = isTaskReview ? '做完啦。今天的清单可以划掉一行了，我陪你歇一会儿。' : '日历上又多了一个，我想和你一起记住的日子。';
        return Response.json({ choices: [{message:{role:'assistant',content:response}}] });
    }
    return demoModelFetch(input, init);
};

type Screen = 'events'|'life'|'calendar'|'widgets'|'routine'|'user'|'chat';
const screens: Record<Screen,string> = {life:'生活记录 App',events:'时光契约 App',chat:'私聊契约卡',calendar:'桌面月历',widgets:'桌面小卡',routine:'角色日程',user:'个人档案'};
const themes = {minimal:'简约',soft:'柔和',cyber:'赛博',system:'跟随系统'} as const;

async function seed() {
    const date = dateAt(0);
    await Promise.all(roles.map(role => DB.saveCharacter(role)));
    await Promise.all(anniversaries.map(a => DB.saveAnniversary(a)));
    await Promise.all(tasks.map(t => t.id==='sealed' ? DB.saveContractTask(t) : DB.saveTask(t)));
    await DB.saveLifeRecord({id:'demo-meal-1',module:'diet',kind:'meal',date,timestamp:Date.now()-7200000,payload:{text:'全麦贝果半个 + 水煮蛋 2 颗 + 冰美式',mealSlot:'breakfast',metrics:{kcal:310,carb:28,protein:19,fat:10},source:'ai'},recordedBy:'user',reviewStatus:'confirmed'});
    await DB.saveLifeRecord({id:'demo-meal-2',module:'diet',kind:'meal',date,timestamp:Date.now()-3600000,payload:{text:'去皮鸡腿杂粮饭 + 蒜蓉西兰花',mealSlot:'lunch',metrics:{kcal:520,carb:54,protein:36,fat:14}},recordedBy:aiven.id,recordedByName:aiven.name,reviewStatus:'active'});
    await DB.saveLifeRecord({id:'demo-water-1',module:'water',kind:'drink',date,timestamp:Date.now()-5000000,payload:{amountMl:600,drinkType:'温水'},recordedBy:'user',reviewStatus:'confirmed'});
    await DB.saveLifeRecord({id:'demo-period-1',module:'period',kind:'start',date:dateAt(-2),timestamp:Date.now()-172800000,payload:{},recordedBy:'user',reviewStatus:'confirmed'});
    await DB.saveMedPlan({id:'demo-med-d3',name:'维生素 D3',time:'21:00',dosage:'1粒',enabled:true,createdAt:Date.now()-86400000,planKind:'longterm',intervalDays:1,startDate:dateAt(-7)});
    await DB.saveWorkoutRoutine({
        id:'demo-routine-pamela',
        title:'帕梅拉 10 分钟肩背体态跟练',
        totalDurationSec:230,
        sourceNote:'由本地视频抽帧拆解 · 原视频未占空间',
        createdAt:Date.now()-86400000,
        updatedAt:Date.now()-86400000,
        moves:[
            {id:'mv-1',name:'W 字沉肩下拉',durationSec:45,cue:'沉肩别耸肩，手肘往后裤兜方向夹紧，感受肩胛骨下沉',tag:'热身激活'},
            {id:'mv-2',name:'背后合十开胸脉动',durationSec:40,cue:'肋骨收回不塌腰，双手在身后微抬小幅脉动',tag:'改善圆肩'},
            {id:'mv-3',name:'组间放松呼吸',durationSec:15,isRest:true,cue:'转肩放松斜方肌，深吸慢呼',tag:'休息'},
            {id:'mv-4',name:'俯身 Y-T-W 伸展',durationSec:45,cue:'髋部折叠背部挺直，大拇指朝上带动手臂抬起',tag:'中下斜方肌'},
            {id:'mv-5',name:'天鹅臂柔缓延展',durationSec:45,cue:'指尖向远延伸而非用力耸肩，保持颈部修长',tag:'线条塑形'},
            {id:'mv-6',name:'猫牛式胸椎放松',durationSec:40,cue:'吸气延展胸口，呼气拱背推地收尾',tag:'拉伸收尾'},
        ],
    });
    await DB.saveDailySchedule({id:aiven.id+'_'+date,date,charId:aiven.id,generatedAt:Date.now(),slots:[
        {startTime:'08:00',activity:'沿河散步',emoji:'☀️'},{startTime:'11:30',activity:'做午饭',emoji:'🍲'},
        {startTime:'18:00',activity:'看新买的诗集',emoji:'📖'},
    ]});
}

function ChatCards() {
    const [messages,setMessages] = useState<Message[]>([]);
    useEffect(()=>{
        let current=true;
        Promise.all([aiven,caian].map(c=>DB.getMessagesByCharId(c.id,true))).then(groups=>{
            if (current) setMessages(groups.flat().filter(m=>m.type==='contract_card').sort((a,b)=>b.id-a.id));
        });
        return ()=>{current=false;};
    },[]);
    return <section aria-label="私聊契约卡" className="overflow-auto p-4 grid gap-3">
        {messages.map(m=><ContractCardMessage key={m.id} message={m}/>)}</section>;
}

function Studio() {
    const [screen, setScreen] = useState<Screen>(() => new URLSearchParams(location.search).get('view') === 'widgets' ? 'widgets' : 'events');
    const [mode, setMode] = useState<keyof typeof themes>('system');
    const [toast,setToast] = useState('');
    const [schedule,setSchedule] = useState<DailySchedule | null>(null);
    const [editingCard,setEditingCard] = useState<number|null>(null);
    const [cards,setCards] = useState<Record<string,string>[]>([{anniversaryId:'birthday'},{anniversaryId:'together',style:'classic'},{anniversaryId:'cake'}]);
    const [calendarConfig,setCalendarConfig] = useState<Record<string,string>>({});
    const [calendarSettings,setCalendarSettings] = useState(false);
    const [pins,setPins] = useState<Record<string,string>>({});
    const theme: OSTheme = {timeContractPinnedCovers:pins,scheduleAppTheme:mode,darkMode:matchMedia('(prefers-color-scheme: dark)').matches,wallpaper:'',hue:210,saturation:19,lightness:91,
        launcherLayouts:{portrait:{items:[{id:'widget:anniversary#1',page:0,col:0,row:0,w:2,h:1}]}},launcherWidgetInstances:Object.fromEntries(
        cards.map((config,i)=>['widget:anniversary#'+i,{config}]))};
    function show(next: Screen) {
        if (next === 'events') appShortcutLaunch.request({appId:AppID.Schedule,entryId:'server_events'});
        setScreen(next);
    }
    useEffect(() => {
        let active=true;
        const refresh=async()=>{
            const routine=await getDailyScheduleForChar(aiven);
            if(active) setSchedule(routine);
        };
        void refresh();
        window.addEventListener('time-contract-changed',refresh);
        return ()=>{active=false;window.removeEventListener('time-contract-changed',refresh);};
    },[screen]);
    useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(''),2400);return ()=>clearTimeout(timer);},[toast]);
    const os={theme,updateTheme:async(patch:Partial<OSTheme>)=>{
        if(patch.timeContractPinnedCovers) setPins(patch.timeContractPinnedCovers);
        if(patch.launcherWidgetInstances) setCards(old=>old.map((v,i)=>patch.launcherWidgetInstances?.['widget:anniversary#'+i]?.config || v));
    },characters:roles,activeCharacterId:aiven.id,characterGroups,groups:[],userProfile:{id:'studio-user',name:'小满',avatar:'/kanata-halloween/black-cat.png',perCharAvatars:{[aiven.id]:'/room3d/thumbnails/pet_cat.png'},bio:'喜欢一起散步和旅行。'},
        isDataLoaded:true,unreadMessages:{},customIcons:{},apiConfig:{baseUrl:DEMO_MODEL_BASE,model:DEMO_MODEL_ID,apiKey:'local-demo'},
        closeApp:()=>show('calendar'),openApp:(id:AppID)=>{if(id===AppID.Appearance) document.querySelector<HTMLSelectElement>('#studio-theme')?.focus();else setScreen(id === AppID.LifeRecord ? 'life' : id === AppID.User ? 'user' : 'events');},
        addToast:(text:string)=>setToast(text)};
    return <OSPreviewProvider value={os as unknown as React.ComponentProps<typeof OSPreviewProvider>['value']}><ContractActivityProvider><main className="studio">
        <nav className="studio-nav" aria-label="本地预览"><strong>时光契约</strong><p>本地试用 · 示例数据<br/>模型回复在本机模拟，刷新可还原。</p>
            <label className="studio-mode-label" htmlFor="studio-view">本地试用</label>
            <select className="studio-picker" id="studio-view" aria-label="预览页面" value={screen} onChange={e=>show(e.target.value as Screen)}>
                {(Object.keys(screens) as Screen[]).map(s=><option key={s} value={s}>{screens[s]}</option>)}
            </select>
            {(Object.keys(screens) as Screen[]).map(s=><button key={s} onClick={()=>show(s)} aria-pressed={screen===s}>{screens[s]}</button>)}
            <select id="studio-theme" aria-label="预览主题" value={mode} onChange={e=>setMode(e.target.value as keyof typeof themes)}>{Object.entries(themes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
        </nav>
        <section className="studio-screen" aria-label="手机预览">
            {screen==='chat' && <ChatCards />}{screen==='life' && <LifeRecordApp />}{screen==='events' && <ScheduleApp />}{screen==='user' && <UserApp />}
            {screen==='calendar' && <div className="flex h-full flex-col"><button onClick={()=>setCalendarSettings(true)}>月历范围设置</button>
                <div className="flex-1 min-h-0"><CalendarWidget id="widget:calendar" size={{w:4,h:6}} config={calendarConfig} editing={false} staticPreview={false}/></div></div>}
            {calendarSettings && <WidgetInstanceSheet name="月历" size={{w:4,h:6}} sizes={[]} fields={['calendarScope']} config={calendarConfig}
                removable={false} onResize={()=>{}} onConfigChange={setCalendarConfig} onRemove={()=>{}} onClose={()=>setCalendarSettings(false)} />}
            {screen==='routine' && <div className="studio-widgets"><h2>艾文的日程</h2><ScheduleCardView character={aiven} schedule={schedule} theme={theme} /></div>}
            {screen==='widgets' && <div className="studio-widgets"><h2>桌面纪念日</h2>{cards.map((config,i)=><React.Fragment key={i}>
                <div className={'studio-widget'+(i?' compact':'')}><AnniversaryWidget id={'widget:anniversary#'+i} size={{w:2,h:i?1:2}} config={config} editing={false} staticPreview={false} onSettings={()=>setEditingCard(i)} /></div>
                <button className="studio-config" onClick={()=>setEditingCard(i)}>更换这张卡的纪念日</button></React.Fragment>)}</div>}
            {editingCard!==null && <WidgetInstanceSheet name="纪念日" size={{w:2,h:editingCard?1:2}} sizes={[]} fields={['anniversary','image','anniversaryStyle']} config={cards[editingCard]} removable={false}
                onResize={()=>{}} onConfigChange={config=>setCards(old=>old.map((v,i)=>i===editingCard?config:v))} onRemove={()=>{}} onClose={()=>setEditingCard(null)} />}
            {toast && <p role="status" className="absolute top-2 left-1/2 -translate-x-1/2 bg-white rounded-xl shadow py-2 px-3 text-xs z-50">{toast}</p>}
        </section>
    </main></ContractActivityProvider></OSPreviewProvider>;
}

await seed();
appShortcutLaunch.request({appId:AppID.Schedule,entryId:'server_events'});
createRoot(document.getElementById('root')!).render(<Studio/>);
