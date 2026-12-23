import type {CharacterProfile} from '../../types';
import {petEvent, type PetAction} from './actions';
import {bagOf,chooseIncident,courses,depart,halfway,jobs,outingName,skills,titles} from './raising';
import {releasedPets} from './petRecord';
import {errands,feed,snacks,type PetState} from './state';
import {changePets} from './store';
import {ENERGY_INTERVAL_MS,nextEnergyAt} from './energy';
import {atComputer} from './interaction';

export interface CareCommand {
    kind:string;
    index:number;
    price:number;
    /** Native ticket deadline. Older shells only check the claim time. */
    expiresAt?:number;
}

export function androidCare(state:PetState,id:string) {
    const pet=state.pets?.[id];
    if(!pet)return;
    const bag=bagOf(pet),food=snacks[bag.food],out=pet.outing,task=pet.task;
    if(!Number.isInteger(bag.food)||!food || ![state.coins,pet.mood,pet.satiety,pet.energy].every(Number.isFinite)
        || (out && (!Number.isFinite(out.start)||!Number.isFinite(out.ends)||
            !Number.isInteger(out.index)||out.index<0||!['work','study','travel'].includes(out.kind)))
        || (task && (!Number.isFinite(task.ends)||!Object.hasOwn(errands,task.kind))))return;
    let taskName='';
    try{taskName=out?outingName(out):task?errands[task.kind].name:'';}catch{return;}
    if(typeof taskName!=='string')return;
    const [craft,lore,charm]=skills(pet);
    const energyNextAt=releasedPets(state).includes(id)?nextEnergyAt(pet):undefined;
    const latest=state.cards?.filter(card=>Array.isArray(card?.c) && card.c.includes(id)).at(-1);
    // Only numeric progress and built-in labels are needed to draw the native menus.
    return {
        coins:state.coins,
        title:pet.title && titles(pet).includes(pet.title)?pet.title:'初来乍到',
        fresh:!!latest && !latest.read,
        mood:pet.mood,satiety:pet.satiety,energy:pet.energy,
        ...(energyNextAt!==undefined && {energyNextAt,energyIntervalMs:ENERGY_INTERVAL_MS}),
        health:`心情 ${pet.mood} · 饱腹 ${pet.satiety} · 元气 ${pet.energy}`,
        skills:`手艺 ${craft} 级 · 见闻 ${lore} 级 · 亲和 ${charm} 级`,
        food:snacks.map(s=>s.name+' · '+(s.cost?s.cost+' 币':'免费')),
        costs:snacks.map(s=>s.cost),
        work:jobs.map(j=>j.name+' · '+j.min+' 分钟'),
        study:courses.map(c=>c+' · 10 分钟'),
        bag:food.name+(bag.charm?' + 护符':''),
        price:food.cost+(bag.charm?2:0),
        voyage:out?.kind==='travel',
        // The existing flag drives the laptop animation for both desk activities.
        studying:atComputer(pet),
        ends:(out||task)?.ends??0,
        task:taskName,
        choiceAt:out?.kind==='work'&&out.event&&out.choice==null?halfway(out):0,
        choices:out?.kind==='work'&&out.event&&out.choice==null?jobs[out.index].options:[],
    };
}

export function applyCare(state:PetState,char:Pick<CharacterProfile,'id'|'name'>,cmd:CareCommand):PetAction|undefined {
    const {id}=char;
    if(!releasedPets(state).includes(id)||!state.pets[id])throw Error('伙伴已休息');
    const {kind,index,price}=cmd;
    if(!Number.isInteger(index))throw Error('操作已失效');
    switch(kind) {
        case 'travel':
            if(androidCare(state,id)?.price!==price)throw Error('行囊已变，请重新确认');
            // A native quick trip uses the current bag, solo, without a paid API letter.
            depart(state,char,'travel');
            return '旅行';
        case 'study':
        case 'work':
            if(index<0||index>=(kind==='study'?courses:jobs).length)throw Error('操作已失效');
            depart(state,char,kind,index);
            return kind==='work'?'出发':'进修';
        case 'feed':
            if(!snacks[index]||snacks[index].cost!==price)throw Error('点心已变，请重新选择');
            feed(state,id,index,char.name);
            return '投喂';
        case 'choice':
            chooseIncident(state.pets[id],index);
            return '抉择';
        case 'settle': return;
        default: throw Error('操作已失效');
    }
}

export async function runAndroidCare(char:Pick<CharacterProfile,'id'|'name'>,cmd:CareCommand,valid:()=>boolean) {
    let action:PetAction|undefined;
    let result:ReturnType<typeof androidCare>;
    await changePets(state=>{
        if(!valid() || (cmd.expiresAt!=null && !(Date.now()<cmd.expiresAt)))throw Error('操作已失效');
        action=applyCare(state,char,cmd);
        result=androidCare(state,char.id);
    });
    if(action)petEvent(action);
    return result;
}
