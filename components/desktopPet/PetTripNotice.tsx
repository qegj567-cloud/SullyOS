import {usePetLooks} from '../../utils/desktopPet/usePetLooks';
import {withSelfPet} from '../../utils/desktopPet/self';
import React,{lazy,Suspense,useEffect,useRef,useState} from 'react';
import {BookOpenText,X} from '@phosphor-icons/react';
import {useOS} from '../../context/OSContext';
import {AppID, type CharacterProfile} from '../../types';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import {LANDMARKS} from '../../utils/desktopPet/islands';
import {cardKey,dismissArrival,type Card,type Outing,regions,regionNames} from '../../utils/desktopPet/raising';
import {petEvent} from '../../utils/desktopPet/actions';
import {changePets} from '../../utils/desktopPet/store';
import {TideSheet} from './PetTide';
import {Crossing} from './PetSailing';
const Postcard=lazy(()=>import('./PostcardView'));

// Move the presentation out of the settlement transaction. A hidden page or a
// nested picker must never consume a letter or interrupt another dialog.
function useFreeStage(active:boolean){
    const [ready,setReady]=useState(false);
    useEffect(()=>{
        if(!active||ready)return;
        const check=()=>{
            if(document.hidden||document.querySelector('dialog[open],[aria-modal="true"],.pet-c2')||
                document.activeElement?.matches('input,textarea,select,[contenteditable="true"]'))return;
            setReady(true);
        };
        const observer=new MutationObserver(check);
        observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open','aria-modal']});
        window.addEventListener('focus',check);
        document.addEventListener('focusout',check);
        document.addEventListener('visibilitychange',check);
        check();
        return ()=>{
            observer.disconnect();
            window.removeEventListener('focus',check);
            document.removeEventListener('focusout',check);
            document.removeEventListener('visibilitychange',check);
        };
    },[active,ready]);
    return ready&&active;
}

export function PetTripNotice({traveler,primary,voyage,letter,closeDeparture,read}:{
    traveler:string;primary?:string;voyage?:Outing;letter?:Card;closeDeparture:()=>void;read:(c:Card,id:string)=>void;
}){
    const os=useOS();
    const open=useFreeStage(os.activeApp===AppID.DesktopPet);
    const closing=useRef(false);
    const ids=letter?.c||[traveler,voyage?.mate];
    const characters=React.useMemo(()=>withSelfPet(os.characters,os.userProfile),[os.characters,os.userProfile]);
    const {characters:people}=usePetLooks(ids.map(id=>characters.find(c=>c.id===id)).filter((c):c is CharacterProfile=>!!c));
    const owner=people.find(c=>c.id===primary)||people[0];
    const [writing,setWriting]=useState(letter?.pendingNote==='character');
    const [notice,setNotice]=useState('');
    const request=useRef<AbortController|null>(null);
    // The parent keys this component by trip. A reload of the claimed card
    // while its note is being written must not cancel the in-flight request.
    useEffect(()=>{
        if(!open)return;
        if(letter?.pendingNote!=='character'){setWriting(false);return;}
        const ctl=new AbortController();
        request.current=ctl;
        const timeout=window.setTimeout(()=>{
            if(ctl.signal.aborted)return;
            ctl.abort();
            petEvent('来信失败');
            setNotice('写信超时，可在旅行册补写。');
            setWriting(false);
        },90000);
        void import('../../utils/desktopPet/returnNote')
            .then(async m=>{
                try{await m.writeReturnNote(letter,os,ctl.signal,'arrival');}
                catch(error){if(!ctl.signal.aborted)setNotice(m.letterError(error)+'可在旅行册补写。');}
            })
            .catch(()=>{if(!ctl.signal.aborted)setNotice('写信功能未能载入，可在旅行册补写。');})
            .finally(()=>{window.clearTimeout(timeout);if(!ctl.signal.aborted)setWriting(false);});
        return ()=>{window.clearTimeout(timeout);ctl.abort();};
    },[open]);
    function skip(){
        request.current?.abort();
        if(letter)void changePets(state=>{
            const card=state.cards?.find(c=>cardKey(c)===cardKey(letter));
            if(card)delete card.pendingNote;
        }).catch(()=>os.addToast('未能保存跳过操作，请再试一次','error'));
        setNotice('可在旅行册补写寄语和见闻。');
        setWriting(false);
    }
    function close(view=false){
        if(!letter){closeDeparture();return;}
        if(closing.current)return;
        request.current?.abort();
        closing.current=true;
        void changePets(s=>dismissArrival(s,cardKey(letter))).then(()=>{
            if(view&&owner)read(letter,owner.id);
        }).catch(()=>{closing.current=false;setWriting(false);os.addToast('暂时无法保存，请再试一次','error');});
    }
    useLocalBackHandler(()=>{close();return true;},95,open);
    if(!open)return null;
    const site=LANDMARKS[letter?letter.s:voyage!.index];
    const title=writing?'归来途中':letter?'旅行归来':'启程啦';
    const names=people.map(c=>c.name).join('、')||voyage?.name;
    return <TideSheet className="sail-notice" label={title} close={()=>close()}>
        <svg className="sail-crown" viewBox="0 0 340 130" aria-hidden="true">
            {[false,true].map(right=><g key={String(right)} transform={right?'translate(340) scale(-1 1)':''}>
                <path fill="var(--sail-pearl)" d="M0 122V0H150Q35 14 32 101Q21 26 0 23M38 91Q40 27 119 9Q50 33 38 91"/>
                <path fill="var(--sail-brass)" d="M47 0L49 32L53 39L49 46L48 65L47 46L43 39L47 32M65 0L66 15L69 20L66 25L65 34L64 25L61 20L64 15"/>
                <path fill="var(--sail-brass)" d="M110 43Q87 39 83 31Q97 31 104 40Q99 33 99 26Q107 30 110 43M106 46Q94 55 82 51Q90 45 106 46"/>
            </g>)}
        </svg>
        <h2>{title}</h2>
        {letter&&!writing?<Suspense fallback={<div className="sail-picture"/>}>
            <Postcard preview characters={characters} card={letter} notify={s=>os.addToast(s,'info')}/>
        </Suspense>:<Crossing passengers={people} lift/>}
        <div className="sail-notice-copy">
            <h3>{site.name}</h3>
            {writing?<>
                <p role="status">{names}正在旅行归来…<br/>正在写寄语和旅行见闻</p>
                <button className="sail-ticket" type="button" onClick={skip}>稍后再写</button>
            </>:<>
            <p>{letter?<>{names}带回了「{site.souvenir}」</>:<>{names}正前往{regionNames[regions.findIndex(r=>r===site.region)]}，预计 {new Date(voyage!.ends).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})} 回来</>}{notice&&<><br/>{notice}</>}</p>
            <button className="sail-ticket" type="button" onClick={()=>close(true)}>
                {letter?<><BookOpenText aria-hidden="true" weight="fill"/>打开旅行册</>:'一路顺风'}
            </button>
            </>}
        </div>
        <button type="button" className="sail-x" aria-label={'关闭'+title} onClick={()=>close()}><X weight="bold"/></button>
    </TideSheet>;
}
