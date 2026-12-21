import type {Pet,Task} from './state';

export const ENERGY_INTERVAL_MS = 10 * 60_000;
export const SNACK_ENERGY = 5;
export const OUTING_ENERGY = 5;

// Only one clock runs per companion. Keep the unfinished interval when
// recalled. A future deadline can span an outing without any background job.
export type EnergyClock = {nextAt:number} | {remaining:number};

function busyUntil(p:Pet) {
    return p.outing?.ends ?? p.task?.ends ?? 0;
}

function readClock(p:Pet) {
    const clock=p.energyClock;
    if(!clock || typeof clock!=='object')return;
    if('nextAt' in clock)return Number.isSafeInteger(clock.nextAt) && clock.nextAt>0 ? clock : undefined;
    if(Number.isSafeInteger(clock.remaining) && clock.remaining>0 && clock.remaining<=ENERGY_INTERVAL_MS)return clock;
}

// Read only for released pets. Older saves start at their last care tick,
// or at the end of an existing outing if they were already away.
export function nextEnergyAt(p:Pet) {
    if(p.energy>=100)return;
    const clock=readClock(p);
    if(clock && 'nextAt' in clock)return clock.nextAt;
    const due=Math.max(p.tick,busyUntil(p)) + ENERGY_INTERVAL_MS;
    return Number.isSafeInteger(due)?due:undefined;
}

export function restoreEnergy(p:Pet,amount:number) {
    p.energy=Math.min(100,p.energy+amount);
    if(p.energy===100)delete p.energyClock;
}

export function recoverEnergy(p:Pet,now:number) {
    const due=nextEnergyAt(p);
    if(due===undefined)return;
    if(now<due){
        // Preserve the end of a legacy trip before settlement removes it.
        if(busyUntil(p) && !readClock(p))p.energyClock={nextAt:due};
        return;
    }
    const points=1+Math.floor((now-due)/ENERGY_INTERVAL_MS);
    restoreEnergy(p,points);
    if(p.energy<100)p.energyClock={nextAt:due+points*ENERGY_INTERVAL_MS};
}

export function pauseEnergy(p:Pet,now:number) {
    recoverEnergy(p,now);
    const due=nextEnergyAt(p);
    if(due!==undefined)p.energyClock={remaining:Math.min(ENERGY_INTERVAL_MS,due-Math.max(now,busyUntil(p)))};
}

export function resumeEnergy(p:Pet,now:number) {
    if(p.energy>=100)return;
    const clock=readClock(p);
    const remaining=clock && 'remaining' in clock?clock.remaining:ENERGY_INTERVAL_MS;
    p.energyClock={nextAt:Math.max(now,busyUntil(p))+remaining};
}

// Called after validation, before attaching the new task to the pet.
export function beginEnergyCost(p:Pet,released:boolean,kind:Task|'travel',start:number,ends:number) {
    if(released)pauseEnergy(p,start);
    const cost=kind==='study'?0:Math.min(OUTING_ENERGY,Math.max(0,p.energy-20));
    p.energy-=cost;
    if(released)resumeEnergy(p,ends);
    return cost;
}
