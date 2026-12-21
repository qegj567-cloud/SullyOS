import React,{useEffect,useState} from 'react';
import CdnImg from '../../components/os/CdnImg';
import caianChibi from '../../assets/sar/caian-chibi.png';
import aivenChibi from '../../assets/sar/aiven-chibi.png';
import {sarPortraitPath,SAR_NPC_NAMES,type SARExpression,type SARCastExpressions} from '../../utils/vrWorld/sarArt';
import type {SARDialogueSpeaker} from '../../utils/vrWorld/sarClub';
import './sar-npc-art.css';
import {HolidayChibi} from './KanataOutfits';

const CHIBI_ART={
    caian:caianChibi,
    aiven:aivenChibi,
};
const loadedPortraits=new Map<string,string>();
// 这四张同名素材更新过透明背景，用素材提交号避开浏览器里的旧白底图。
const refreshedPortraits=new Set(['Enduring Pain','avoidant','normal2','warm'].map(name=>`SAR/Caian/${name}.png`));
/** Same original canvas and base scale as visitor chibis; never trim NPCs independently. */
export function SARNpcChibi({who,className=''}:{who:SARDialogueSpeaker;className?:string}){
    const art=CHIBI_ART[who];
    return <span className={`sar-npc-chibi ${className}`} style={{aspectRatio:'1'}}>
        <HolidayChibi actorId={`sar-npc-${who}`} img={art} name={`${SAR_NPC_NAMES[who]} Q 版形象`}
            style={{width:'100%',left:0,top:0}}/>
    </span>;
}

// Keep the decoded DOM node, not just its URL. A cached file can still take
// several frames to decode, especially in a WebView under memory pressure.
function PortraitLayer({ path, visible, who, onReady, onFailed }: {
    path: string; visible: boolean; who: SARDialogueSpeaker;
    onReady: (path: string) => void; onFailed: (path: string) => void;
}) {
    const local = import.meta.env.BASE_URL + 'sar-portraits/' + path.slice(4).replace(/\.png$/, '.webp')
        + (refreshedPortraits.has(path) ? '?v=01edb974' : '');
    const [src, setSrc] = useState<string | null>(() => loadedPortraits.get(path) || local);
    const fail = () => {
        loadedPortraits.delete(path);
        if (src === null) onFailed(path);
        else setSrc(src === local ? null : local);
    };
    const loaded = async (event: React.SyntheticEvent<HTMLImageElement>) => {
        const image = event.currentTarget;
        const url = image.currentSrc || image.src;
        const current = () => image.isConnected && (image.currentSrc || image.src) === url;
        try {
            await image.decode?.();
        } catch {
            if (current()) fail();
            return;
        }
        // Clicking through several lines may have already removed this layer.
        if (!current()) return;
        if (!image.naturalWidth) return fail();
        if (src === null) loadedPortraits.set(path, url);
        onReady(path);
    };
    const attributes = {
        className: 'sar-npc-portrait__image' + (visible ? '' : ' sar-npc-portrait__pending'),
        alt: visible ? SAR_NPC_NAMES[who] + '立绘' : '', 'aria-hidden': visible ? undefined : true,
        draggable: false, decoding: 'async' as const, onLoad: loaded, onError: fail,
    };
    return src === null ? <CdnImg path={path} {...attributes}/> : <img src={src} {...attributes}/>;
}

function PortraitImage({who,expression}:{who:SARDialogueSpeaker;expression:SARExpression}){
    const desired = sarPortraitPath(who, expression);
    const [shown, setShown] = useState<string | null>(null);
    const [failed, setFailed] = useState<string[]>([]);
    const path = failed.includes(desired) ? sarPortraitPath(who) : desired;
    const broken = failed.includes(path);
    const waiting = !broken && path !== shown;
    const layers = shown ? [shown] : [];
    if (waiting) layers.push(path);
    return <div className="sar-npc-portrait" data-speaker={who} data-expression={expression} aria-busy={waiting}>
        {layers.map(key => <PortraitLayer key={key} who={who} path={key} visible={key === shown}
            onReady={setShown} onFailed={id => setFailed(previous => [...previous, id])}/>)}
        {!shown && broken && <div className="sar-npc-portrait__placeholder" role="status">立绘暂时未加载
            <button type="button" onClick={() => setFailed([])}>重新加载</button>
        </div>}
    </div>;
}
export function SARPortrait({who,expression='normal'}:{who:SARDialogueSpeaker;expression?:SARExpression}){
    return <PortraitImage key={who} who={who} expression={expression}/>;
}

export function SARDialogueCast({speaker,lead=speaker,expression='normal',castExpressions,keepGuest=false}:{speaker:SARDialogueSpeaker;lead?:SARDialogueSpeaker;expression?:SARExpression;castExpressions?:Partial<SARCastExpressions>;keepGuest?:boolean}){
    const [expressions,setExpressions]=useState<Record<SARDialogueSpeaker,SARExpression>>({caian:'normal',aiven:'normal'});
    useEffect(()=>setExpressions(previous=>({...previous,...castExpressions,[speaker]:expression})),[speaker,expression,castExpressions]);
    const visible={...expressions,...castExpressions,[speaker]:expression};
    const actors:SARDialogueSpeaker[]=speaker===lead&&!keepGuest?[lead]:['caian','aiven'];
    return <div className={`sar-dialogue-cast ${actors.length===1?'is-solo':'is-exchange'}`} data-speaking={speaker} data-lead={lead}>
        {actors.map(who=><div key={who} className={`sar-dialogue-cast__actor cast-${who} ${speaker===who?'is-speaking':''}`}>
            <SARPortrait who={who} expression={visible[who]}/>
        </div>)}
    </div>;
}
