import {cleanCorpus,type Corpus,type Experience} from './localReactions';
import {parseObservation,type Observation} from './observation';
import {settleOuting,type Bag,type Card,type Outing} from './raising';
import {createLocalId} from '../localId';
import {AppID, type CharacterProfile} from '../../types';

import {isPetReleased,parsePetRecord,releasedPets,syncRecalledPets} from './petRecord';
import {beginEnergyCost,pauseEnergy,recoverEnergy,resumeEnergy,restoreEnergy,SNACK_ENERGY,type EnergyClock} from './energy';
export {PET_STATE_KEY, PET_API_KEY, emptyPets} from './petRecord';

export const PET_SIZE_PX = {sm: 62, md: 82, lg: 106} as const;
export const MIN_PET_SCALE = 52;
export const MAX_PET_SCALE = 140;

export const snacks = [
    {id:'daifuku', name:'草莓大福', cost:4, food:12, mood:6},
    {id:'onigiri', name:'烤饭团', cost:6, food:20, mood:4},
    {id:'konpeito', name:'星星糖', cost:2, food:6, mood:7},
    {id:'pancake', name:'蜂蜜松饼', cost:7, food:22, mood:6},
    {id:'soda', name:'桃子汽水', cost:3, food:9, mood:6},
    {id:'montblanc', name:'栗子蛋糕', cost:8, food:26, mood:8},
    {id:'dango', name:'抹茶团子', cost:5, food:16, mood:5},
    {id:'cookie', name:'口袋饼干', cost:0, food:4, mood:4},
] as const;

export const errands = {
    work:{name:'便利店打工',minutes:15,coins:18,story:'交完最后一班，把今天的工钱带回来啦。'},
    study:{name:'图书馆充电',minutes:10,coins:10,story:'在旧书里发现一片压得平平的银杏叶。'},
    stroll:{name:'街角巡逻',minutes:5,coins:5,story:'街角的猫让我替它看了一会儿店。'},
} as const;

export type Task = keyof typeof errands;
export type RoamMode = 'stroll'|'edge'|'stay';
export type PetTheme = 'sakura'|'mint'|'peach';
export type Motion =
    | 'idle' | 'happy' | 'jump' | 'tilt' | 'sigh'
    | 'wave' | 'dance' | 'cheer' | 'sleepy' | 'eat' | 'observe' | 'pout' | 'dizzy' | 'step';

export type Line = {charId:string;charName:string;text:string;motion?:Motion;borrowed?:true;sentToChat?:true};
export type Entry = {experience?:Experience;id:string;timestamp:number;appId:AppID;appLabel:string;trigger:'auto'|'manual'|'task'|'snack';lines:Line[]};
export type Pet = {x:number;y:number;peek?:boolean;mood:number;satiety:number;energy:number;energyClock?:EnergyClock;tick:number;lastPat:number;xp?:number[];bag?:Bag;title?:string;visited?:number[];prints?:number[];keepsakes?:Record<string,number>;outing?:Outing;task?:{kind:Task;ends:number;name:string;energyCost?:number}};
export type PetState = {
    version:1;
    cards?:Card[];
    corpora?:Record<string,Corpus>;
    observation?:Observation;
    gear?:number[];
    enabled:boolean;
    size:'sm'|'md'|'lg';
    scalePx?:number;
    roamMode?:RoamMode;
    theme?:PetTheme;
    tide?:'day'|'night';
    glints?:boolean;
    backdropId?:string;
    recentIds?:string[];
    stillIds?:string[];
    primaryId?:string;
    active:string[];
    recalledIds?:string[];
    pets:Record<string,Pet>;
    coins:number;
    auto:boolean;
    muted:AppID[];
    journal:Entry[];
};

const VALID_MOTIONS: ReadonlySet<string> = new Set([
    'idle','happy','jump','tilt','sigh','wave','dance','cheer','sleepy','eat','observe','pout','dizzy','step',
]);
export const isPetMotion = (value: unknown): value is Motion => typeof value === 'string' && VALID_MOTIONS.has(value);

export const clampPetScalePx = (value: unknown, fallback: number = PET_SIZE_PX.md): number => {
    const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
    return Math.max(MIN_PET_SCALE, Math.min(MAX_PET_SCALE, n));
};

export const sizeBucketForPx = (px: number): 'sm'|'md'|'lg' => (px <= 70 ? 'sm' : px >= 96 ? 'lg' : 'md');

export const resolvePetScalePx = (s: Pick<PetState,'size'|'scalePx'>): number =>
    clampPetScalePx(s.scalePx, PET_SIZE_PX[s.size] ?? PET_SIZE_PX.md);

export const resolveRoamMode = (s: Pick<PetState,'roamMode'>): RoamMode =>
    s.roamMode === 'edge' || s.roamMode === 'stay' || s.roamMode === 'stroll' ? s.roamMode : 'stroll';

export const resolvePetTheme = (s: Pick<PetState,'theme'>): PetTheme =>
    s.theme === 'mint' || s.theme === 'peach' || s.theme === 'sakura' ? s.theme : 'sakura';

export function setPetScalePx(s: PetState, px: number) {
    const clamped = clampPetScalePx(px);
    s.scalePx = clamped;
    s.size = sizeBucketForPx(clamped);
}

export function setPetSizePreset(s: PetState, size: 'sm'|'md'|'lg') {
    s.size = size;
    s.scalePx = PET_SIZE_PX[size];
}

export function touchRecentPet(s: PetState, id: string) {
    if (!id) return;
    const prev = Array.isArray(s.recentIds) ? s.recentIds : [];
    s.recentIds = [id, ...prev.filter(other => other !== id)].slice(0, 24);
}

export function parsePets(raw?:string|null):PetState {
    return normalizePetState(parsePetRecord(raw));
}

export function normalizePetState(state:PetState):PetState {
    const next = {...state};
    if(typeof next.primaryId!=='string'||!next.active.includes(next.primaryId))delete next.primaryId;
    if(state.corpora){
        next.corpora=Object.fromEntries(Object.entries(state.corpora).map(([id,value])=>[id,cleanCorpus(value)]));
    }
    const observation=parseObservation(state.observation);
    if(observation)next.observation=observation;
    else delete next.observation;
    if (next.scalePx !== undefined) next.scalePx = clampPetScalePx(next.scalePx, PET_SIZE_PX[next.size] ?? PET_SIZE_PX.md);
    if (next.roamMode !== undefined && next.roamMode !== 'stroll' && next.roamMode !== 'edge' && next.roamMode !== 'stay') delete next.roamMode;
    if (next.theme !== undefined && next.theme !== 'sakura' && next.theme !== 'mint' && next.theme !== 'peach') delete next.theme;
    if (Array.isArray(next.recentIds)) next.recentIds = [...new Set(next.recentIds.filter((id): id is string => typeof id === 'string' && id.length > 0))].slice(0, 24);
    else delete next.recentIds;
    return next;
}

// Only the stage sees this projection. Editors and exports keep the complete project.
export function stagePet(char:CharacterProfile, state:PetState) {
    if(!char.chibiStudio?.vectorPet || !state.stillIds?.includes(char.id))return char;
    return {...char,chibiStudio:{...char.chibiStudio,vectorPet:undefined}};
}

export function setStillPet(state:PetState,id:string,still:boolean){
    const ids=new Set(state.stillIds);
    if(still)ids.add(id);
    else ids.delete(id);
    if(ids.size)state.stillIds=[...ids];
    else delete state.stillIds;
}

// The explicit choice follows the character, never a numbered slot.
export function primaryPet(ids:string[],preferred?:string){
    return preferred && ids.includes(preferred) ? preferred : ids[ids.length===3?1:0];
}

export const entryFor=(e:Entry,id:string)=>e.experience?.companion===id||e.lines.some(l=>l.charId===id);
export const personalEntry=(e:Entry,id:string)=>!e.experience?.companion && e.lines.length>0 && e.lines.every(l=>l.charId===id);

export function setPetReleased(s:PetState,id:string,release:boolean,now=Date.now()) {
    if(!s.active.includes(id) || isPetReleased(s,id)===release)return false;
    if(release){
        // A fresh lineup still launches together. After individual recalls
        // only the selected member returns, even after the last one was hidden.
        const before=releasedPets(s),hidden=s.recalledIds;
        if(hidden)s.recalledIds=s.active.filter(other=>other!==id && (!s.enabled || hidden.includes(other)));
        s.enabled=true;
        for(const member of releasedPets(s))if(!before.includes(member))resumeEnergy(s.pets[member],now);
    }else{
        pauseEnergy(s.pets[id],now);
        s.recalledIds=[...(s.recalledIds||[]),id];
    }
    syncRecalledPets(s);
    return true;
}

export function togglePet(s:PetState,id:string,now=Date.now()) {
    if(s.active.includes(id)){
        if(isPetReleased(s,id))pauseEnergy(s.pets[id],now);
        s.active=s.active.filter(other=>other!==id);
        if(s.primaryId===id)delete s.primaryId;
        syncRecalledPets(s);
        return;
    }
    if(s.active.length>=3) throw Error('三位伙伴都已出勤，先让一位休息吧');
    if(!Object.hasOwn(s.pets,id)) s.pets[id]={x:[.14,.74,.44][s.active.length],y:[.72,.70,.56][s.active.length],mood:85,satiety:75,energy:90,tick:now,lastPat:0};
    s.active.push(id);
    if(isPetReleased(s,id))resumeEnergy(s.pets[id],now);
    if (s.recentIds) touchRecentPet(s, id);
}

export function replacePetSlot(s: PetState, slotIndex: number, nextId: string, now = Date.now()) {
    if (s.active.includes(nextId)) return;
    if (!Object.hasOwn(s.pets, nextId)) {
        const slot = Math.max(0, Math.min(2, slotIndex));
        s.pets[nextId] = {x:[.14,.74,.44][slot],y:[.72,.70,.56][slot],mood:85,satiety:75,energy:90,tick:now,lastPat:0};
    }
    const slot=slotIndex>=0 && slotIndex<s.active.length ? slotIndex : Math.min(2,s.active.length);
    const previous=s.active[slot];
    if(previous && isPetReleased(s,previous))pauseEnergy(s.pets[previous],now);
    if(s.recalledIds)s.recalledIds=s.recalledIds.map(id=>id===previous?nextId:id);
    s.active=[...s.active];
    s.active[slot]=nextId;
    if(isPetReleased(s,nextId))resumeEnergy(s.pets[nextId],now);
    if(s.primaryId&&!s.active.includes(s.primaryId))delete s.primaryId;
    touchRecentPet(s, nextId);
}

export function record(s:PetState,entry:Entry){s.journal=[...s.journal,entry].slice(-200);}

export function settle(s:PetState,now=Date.now()){
    // A leader's return removes the other traveller's outing too. Account
    // for both clocks before touching either task or advancing the care tick.
    for(const id of releasedPets(s))recoverEnergy(s.pets[id],now);
    for(const [id,p] of Object.entries(s.pets)){
        const ticks=Math.floor((now-p.tick)/3600000);
        if(ticks>0){
            p.tick+=ticks*3600000;
            p.mood=Math.max(20,p.mood-ticks);p.satiety=Math.max(20,p.satiety-2*ticks);
        }
        settleOuting(s,id,now);
        if(p.task && now>=p.task.ends){
            const {kind,ends,name}=p.task, job=errands[kind];
            if(p.task.energyCost===undefined)restoreEnergy(p,5);
            s.coins+=job.coins;delete p.task;
            record(s,{id:createLocalId(),timestamp:ends,appId:AppID.DesktopPet,appLabel:job.name,trigger:'task',
                experience:{kind:kind==='study'?'afterStudy':'afterWork',label:job.name},
                lines:[{charId:id,charName:name,text:job.story+'（团子币 +'+job.coins+'）',motion:'happy'}]});
        }
    }
}

export function feed(s:PetState,id:string,index:number,charName?:string){
    const snack=snacks[index],p=s.pets[id];
    if(!p || !snack || s.coins<snack.cost) throw Error('团子币不够，口袋饼干可以免费领');
    s.coins-=snack.cost;p.satiety=Math.min(100,p.satiety+snack.food);p.mood=Math.min(100,p.mood+4);
    restoreEnergy(p,SNACK_ENERGY);
    if(charName)record(s,{id:createLocalId(),timestamp:Date.now(),appId:AppID.DesktopPet,appLabel:'点心铺',trigger:'snack',experience:{kind:'afterSnack',label:snack.name},
        lines:[{charId:id,charName,text:'今天尝到了'+snack.name+'。',motion:'eat'}]});
}

export function startTask(s:PetState,char:Pick<CharacterProfile,'id'|'name'>,kind:Task,now=Date.now()){
    const p=s.pets[char.id];
    if(!p || p.task || p.outing) throw Error('伙伴正在忙，等回来再出发吧');
    const ends=now+errands[kind].minutes*60000;
    p.task={kind,ends,name:char.name,energyCost:beginEnergyCost(p,isPetReleased(s,char.id),kind,now,ends)};
}

export function pat(p:Pet,now=Date.now()){
    if(now-p.lastPat>=60000){p.mood=Math.min(100,p.mood+2);p.lastPat=now;}
}

export const petImage=(char:CharacterProfile)=>char.sprites?.chibi || char.vrState?.chibi?.img || char.chibiStudio?.room?.img || char.chibiStudio?.vr?.img || char.specialMomentRecords?.like520_2026?.customData?.charChibi?.dataUrl || char.chibiStudio?.like520?.img || char.avatar;
