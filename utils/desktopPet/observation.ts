import {AppID} from '../../types';
import {isSelfPet} from './self';
import {isPetReleased} from './petRecord';

export const observationMinutes=[3,8,15,30] as const;
export type Observation={
    mode:'interval'|'random';minutes:typeof observationMinutes[number];
    charId:string;charIds?:string[];apps:AppID[];
};

// Older saves store a single observer. Never grant access by lineup position.
export function observerIds(spec?:Observation):string[]{
    if(!spec)return [];
    const ids=spec.charIds===undefined?[spec.charId]:spec.charIds;
    if(!Array.isArray(ids))return [];
    // A stale local grant must never let the user's own pet borrow the screen.
    return [...new Set(ids.filter(id=>typeof id==='string'&&id.trim()&&!isSelfPet(id)))].slice(0,3);
}
export const observationModes={manual:'仅手动',interval:'定时',random:'随机'};
export function autoApp(app:AppID){
    return Object.values(AppID).includes(app) && ![AppID.DesktopPet,AppID.Settings,AppID.CharCreatorDev].includes(app);
}
export function parseObservation(value?:Observation):Observation|undefined{
    if(!value || !['interval','random'].includes(value.mode) || !observationMinutes.includes(value.minutes) ||
        !Array.isArray(value.apps))return;
    const ids=observerIds(value);
    const apps=[...new Set(value.apps.filter(autoApp))];
    if(apps.length&&ids.length)return {mode:value.mode,minutes:value.minutes,charId:ids[0],...(ids.length>1?{charIds:ids}:{}),apps};
}
export function observationDelay(spec:Observation, random=Math.random){
    return Math.round(spec.minutes*60000*(spec.mode==='random'?1+random():1));
}

export function mayObserve(s:{enabled:boolean;active:string[];recalledIds?:string[];pets?:Record<string,{peek?:boolean}>;muted:AppID[];observation?:Observation},id:string,app:AppID){
    return isPetReleased(s,id) && !s.pets?.[id]?.peek && !!s.observation && observerIds(s.observation).includes(id) && autoApp(app)
        && s.observation.apps.includes(app) && !s.muted.includes(app);
}
