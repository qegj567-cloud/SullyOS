import type {PetAct} from './runtime';

// Explicit opt-in: an unfamiliar pose may need a ledge, an object or a user gesture.
export const standingTricks=['wave','think','stretch','jump'] as const;
export const dockTricks=[
    'doze','tableTap','shyPeek','phoneScroll','playGame','paperboat','juggle','pancake',
    'photo','plane','musicBox','rain','shadows','postmark','moonwatch','conductor','soap',
    'catchLetter','balloon',
] as const;
export function idleDelay(random=Math.random){
    return 20_000+Math.floor(random()*40_001);
}
export function chooseIdleAct(catalogue:PetAct[],place:'floor'|'dock'|'side',last?:string,random=Math.random){
    if(place==='side')return;
    const allowed:readonly string[]=place==='dock'?dockTricks:standingTricks;
    const options=catalogue.filter(item=>item.count===1 && allowed.includes(item.id) && item.id!==last);
    return options[Math.floor(random()*options.length)];
}

// Keep a due time per docked partner and one for the free-roaming cast.
// null is the shared floor turn. A zero deadline means the previous animation
// just started and its next interval should begin once it has finished.
export type IdleSlot=string|null;
export function nextIdleTurn(due:Map<IdleSlot,number>,docked:string[],floor:boolean,now:number,random=Math.random){
    const slots:IdleSlot[]=floor?[...docked,null]:docked;
    for(const key of due.keys())if(!slots.includes(key))due.delete(key);
    let next:{slot:IdleSlot;at:number}|undefined;
    for(const slot of slots){
        let at=due.get(slot);
        if(!at){
            const firstDock=slot!==null && at===undefined;
            at=now+(firstDock?20_000+Math.floor(random()*10_001):idleDelay(random));
            due.set(slot,at);
        }
        if(!next || at<next.at)next={slot,at};
    }
    return next;
}
