import {createSpaceStorage,rawSpaceStorage,SESSION_SPACE_ID} from '../userSpaces';
import {parseObservation} from './observation';
import type {PetState} from './state';

// Older channels can back up unrecognized asset rows verbatim. The row only
// carries a reference. A restored row cannot grant permission on a new device.
const key='sullyos_canary_desktop_pet_consent_v1';
const local=rawSpaceStorage && createSpaceStorage(rawSpaceStorage,SESSION_SPACE_ID);
type RecordState=PetState & {observationRef?:string};

export function resolveLocalObservation(state:RecordState):PetState {
    delete state.observation;
    if(!state.observationRef || !local)return state;
    try {
        const saved=JSON.parse(local.getItem(key)||'null');
        const spec=saved?.ref===state.observationRef && parseObservation(saved.spec);
        if(spec)state.observation=spec;
    } catch { /* Missing or blocked device storage defaults to manual. */ }
    if(!state.observation)delete state.observationRef;
    return state;
}

// Only called for an explicit change to the enabled observers, scope or mode.
// IDB serializes these changes with the rest of the pet state.
export function updateLocalObservation(state:RecordState){
    const spec=parseObservation(state.observation);
    if(!local)throw Error('本机无法保存自动观察授权');
    const before=local.getItem(key);
    const ref=spec ? crypto.randomUUID() : undefined;
    const next=ref ? JSON.stringify({ref,spec}) : null;
    if(next)local.setItem(key,next);
    else local.removeItem(key);
    state.observationRef=ref;
    return ()=>{
        if(local.getItem(key)!==next)return;
        if(before)local.setItem(key,before);
        else local.removeItem(key);
    };
}
