import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {OSPreviewProvider} from '../../context/OSContext';
import DreamTheater from '../../apps/DreamTheater';
import {isLostDream} from '../../utils/dreamWeave';
import {DB} from '../../utils/db';
import type {CharacterProfile, DreamScript, LostDream} from '../../types';
import {DreamCanvas} from '../../apps/dream/DreamCanvas';
import {scenes, type World, type Scene, type Printing} from '../../apps/dream/dreamLayout';

// 5197 给交互预览，自动回归独占 5199，避免共用收藏记录。
if (!['5197','5199'].includes(location.port)) throw Error('请在独立端口 5197 排演梦境');
const film: DreamScript = {
    archetype: 'eclipse', title: '去夏天的末班车', afterglow: '掌心还有一小块热。',
    buff: {label: '午后的余温', description: '安静而恍惚'},
    fragments: [
        {kind:'line',text:'人们上车去夏天',align:'left'},
        {kind:'word',text:'环线',emphasis:'loud'},
        {kind:'line',text:'夏天在下一站下车',align:'right'},
        {kind:'stage',text:'第二个星期三亮了起来'},
        {kind:'word',text:'同桌'},
        {kind:'silence'},
        {kind:'repeat',text:'请下车',count:3},
        {kind:'word',text:'逆光'},
        {kind:'diary',date:'雨停以前',text:'今天把座位还给一场大雨。'},
        {kind:'word',text:'校门'},
        {kind:'dialogue',lines:['请保管好随身的','——夏天，听得到吗']},
        {kind:'word',text:'失物台'},
        {kind:'image',caption:'空白处，一道发亮的折痕。'},
        {kind:'word',text:'月台'},
        {kind:'message',text:'还差一张票。',date:'夏至'},
        {kind:'line',text:'星期三 ／ 蝉 ／ 举手 ／ 在'},
    ],
};
const old: DreamScript = {archetype:'ocean', title:'旧日潮汐', buff:{label:'微凉'}, fragments:[{kind:'word',text:'海'},{kind:'line',text:'它空了。'}]};
const demo = {id:'dream-qa',name:'阿眠',scheduleFeatureEnabled:true, memories:[], dreamLogs:[
    {id:'old',timestamp:1,archetype:old.archetype,title:old.title,script:old,fragmentsCount:2},
    {id:'film',timestamp:2,archetype:film.archetype,title:'星期三的影子',script:{...film,title:'星期三的影子'},fragmentsCount:film.fragments.length},
]} as CharacterProfile;
const base = location.origin + '/__dream_preview';
const original = window.fetch.bind(window);
window.fetch = async(input, init) => {
    if (!String(input).startsWith(base)) return original(input,init);
    if (document.body.dataset.hold) {
        await new Promise<void>(resolve => window.addEventListener('dream-fixture-resume', () => resolve(), {once:true}));
    }
    const {messages} = JSON.parse(String(init?.body));
    const prompt = messages.at(-1).content;
    if (/暗诗|暗句|复合画面|指定画面|echo/.test(prompt)) throw Error('梦境不应要求模型处理排版');
    const archetype = prompt.match(/"archetype": "([a-z]+)"/)?.[1];
    const script = isLostDream(archetype) ? film : old;
    document.body.dataset.request = archetype;
    document.body.dataset.requestCount = String(Number(document.body.dataset.requestCount || 0) + 1);
    return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({...script,archetype})}}]}),{headers:{'content-type':'application/json'}});
};
function App() {
    const [char,setChar]=useState(demo);
    const [rev,setRev]=useState(0);
    const os = {theme:{},characters:[char],userProfile:{name:'小雨'},apiConfig:{baseUrl:base,apiKey:'demo',model:'demo'},
        updateCharacter:async (_:string,fn:(c:CharacterProfile)=>Partial<CharacterProfile>)=>{
            setChar({...char,...fn(char)});
            if (document.body.dataset.failWrite) {
                delete document.body.dataset.failWrite;
                throw Error('模拟残页写入失败');
            }
        },
        addToast:(s:string)=>{document.body.dataset.toast=s},registerBackHandler:()=>()=>{}} as any;
    return <OSPreviewProvider value={os}>
        <output hidden data-logs={char.dreamLogs?.length} data-buffs={char.activeBuffs?.length || 0}
            data-printing={JSON.stringify(char.dreamLogs?.[0]?.script?.printing)}/>
        <DreamTheater key={rev} char={char} onExit={()=>setRev(r=>r+1)}/>
    </OSPreviewProvider>;
}

// 只在本地排演页切镜头。走完整的正文、翻页与遮光逻辑，不依赖随机抽中某一款。
const stages: Record<LostDream, [World,World]> = {
    loop:['tide','night'], reflection:['static','bloom'], rewind:['cinema','tide'],
    nested:['static','night'], crosstalk:['tide','cinema'], vanish:['night','paper'], eclipse:['static','tide'],
};
// 每份样张各自开场。前六份走完六种底色，另两份和第一份比较夜色的不同构图。
const samples: Pick<Printing,'world'|'lead'>[] = [
    {world:'night',lead:'orbit'}, {world:'paper',lead:'margin'},
    {world:'tide',lead:'rain'}, {world:'cinema',lead:'pass'},
    {world:'bloom',lead:'spiral'}, {world:'static',lead:'double'},
    {world:'night',lead:'scatter'}, {world:'night',lead:'mirror'},
];
function Scenes() {
    const [hash,setHash] = useState(location.hash);
    React.useEffect(()=>{
        const change = () => setHash(location.hash);
        window.addEventListener('hashchange',change);
        return ()=>window.removeEventListener('hashchange',change);
    },[]);
    const [name,variant] = hash.slice(1).split('-');
    const theme = isLostDream(name) ? name : 'loop';
    return <View key={hash} theme={theme} second={name!=='layout' && variant==='1'}
        sample={name==='layout' ? Number(variant) : undefined}/>;
}
function View({theme,second,sample}: {theme:LostDream;second:boolean;sample?:number}) {
    const [revealed,setRevealed] = useState(1);
    // 和正式播放一致，同场内只改变已读进度，不在每次点击时重建剧本和分镜。
    const script = React.useMemo(()=>({...film,archetype:theme}),[theme]);
    const print = React.useMemo<Printing>(()=>{
        const route: Scene[] = [...scenes[theme]];
        if(second) [route[0],route[1]] = [route[1],route[0]];
        return {theme, seed:second ? 7131 : 1182, route, lead:second ? 'mirror' : 'scatter',
            world:stages[theme][Number(second)], eclipse:theme==='eclipse',
            ...(sample===undefined ? {} : samples[sample])};
    },[theme,second,sample]);
    return <div data-sample={sample} className="dt-shell absolute inset-0 flex flex-col overflow-hidden text-white">
        <DreamCanvas script={script} printing={print} revealed={revealed}
            onAdvance={()=>setRevealed(n=>n%film.fragments.length+1)} onWake={()=>setRevealed(1)} onExit={()=>setRevealed(1)}/>
    </div>;
}
const root=createRoot(document.getElementById('root')!);
if (location.search==='?scenes') root.render(<Scenes/>);
else {
    // 正式流程在生成结束后会核实角色还在，预览角色也要写入独立测试空间。
    await DB.saveCharacter(demo);
    root.render(<App/>);
}
import.meta.hot?.dispose(()=>{window.fetch=original;root.unmount()});
