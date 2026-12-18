import {useEffect,useState} from 'react';
import {SESSION_SPACE_ID} from '../userSpaces';
import type {PetState} from './state';
import {DB} from '../db';
import {releasedPets,parsePetRecord,PET_STATE_KEY} from './petRecord';
import {resolveLocalObservation} from './localObservation';

// All readers notified together share one immutable view. Do not keep a
// snapshot across tasks or share it with read/write transactions.
function createRead(){
    const record=DB.getAsset(PET_STATE_KEY).then(parsePetRecord);
    let ready:Promise<PetState>|undefined;
    const full=()=>ready??=Promise.all([record,import('./state')]).then(([value,{normalizePetState}])=>
        resolveLocalObservation(normalizePetState(value)));
    return {record,full};
}
let current:ReturnType<typeof createRead>|undefined;
function sharedRead(){
    if(!current){
        current=createRead();
        queueMicrotask(()=>{current=undefined;});
    }
    return current;
}
export const readPets=()=>sharedRead().full();
export async function readActivePets(){
    const {record,full}=sharedRead();
    const saved=await record;
    const active=releasedPets(saved);
    if(!active.length)return null;
    const state=await full();
    // Settings readers share this snapshot. Only the overlay sees a shorter cast.
    return active===saved.active?state:{...state,active};
}

export const eventName='desktop-pet-change:'+SESSION_SPACE_ID;
let readers=0;
let channel:BroadcastChannel|undefined;
function refreshPage(){
    current=undefined;
    window.dispatchEvent(new Event(eventName));
}
function pageChannel(){
    if(!channel && typeof BroadcastChannel!=='undefined'){
        try{
            channel=new BroadcastChannel(eventName);
            channel.onmessage=refreshPage;
        }catch{/* A restricted WebView can still notify local readers. */}
    }
    return channel;
}
function closeWhenIdle(){
    if(readers===0){channel?.close();channel=undefined;}
}
// BroadcastChannel excludes the sending object, not the entire tab. Using
// one endpoint per page avoids replaying a local write to every reader.
export function notifyPetChange(){
    refreshPage();
    try{pageChannel()?.postMessage(1);}
    catch{/* The database write has already committed. */}
    finally{closeWhenIdle();}
}
export function usePetReader(read:()=>Promise<PetState|null>){
    const [state,setState]=useState<PetState|null>(null),[error,setError]=useState('');
    useEffect(()=>{
        let revision=0;
        const refresh=()=>{const current=++revision;void read().then(value=>{if(current===revision){setState(value);setError('');}},()=>{if(current===revision)setError('无法读取桌宠存档');});};
        readers++;
        pageChannel();
        window.addEventListener(eventName,refresh);
        refresh();
        return ()=>{
            revision++;
            window.removeEventListener(eventName,refresh);
            readers--;
            closeWhenIdle();
        };
    },[read]);
    return {state,error};
}
