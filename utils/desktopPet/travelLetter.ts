import {AppID} from '../../types';
import {LANDMARKS} from './islands';
import {cardKey,type Card} from './raising';
import {record,type PetState} from './state';

// A postcard's read flag only says that its image has been opened. Use the
// journal itself to determine whether this companion's story is still saved.
export function travelLetter(state:Pick<PetState,'journal'>,card:Card,owner:string){
    const spot=LANDMARKS[card.s];
    const text=typeof card.story==='string'?card.story.trim():'';
    const key='letter:'+JSON.stringify([card.t,card.c[0],owner,card.s]);
    const legacy='postcard_'+card.t+'_'+owner;
    const entry=state.journal.find(item=>{
        if(item.trigger!=='task'||item.lines[0]?.charId!==owner)return false;
        if(item.id===key)return true;
        if(item.id===legacy&&item.appLabel==='旅行见闻')return item.lines.some(line=>line.text===text);
        // A joint trip creates a single receipt under the trip leader.
        return owner===card.c[0] && item.timestamp===card.t &&
            (item.experience?item.experience.kind==='afterTrip'&&item.experience.label===spot.name:item.appLabel===spot.name);
    });
    return {entry,key,text,recorded:!!text&&!!entry?.lines.some(l=>l.charId===owner&&l.text===text)};
}

export function rememberLetter(state:PetState,card:Card,owner:{id:string;name:string}){
    const current=state.cards?.find(c=>cardKey(c)===cardKey(card)&&c.s===card.s);
    if(!current?.story||current.story!==card.story||!current.c.includes(owner.id))return;
    const {entry,key,text,recorded}=travelLetter(state,card,owner.id);
    if(recorded||!text)return;
    const line={charId:owner.id,charName:owner.name,text};
    if(entry)entry.lines.push(line);
    else record(state,{id:key,appId:AppID.DesktopPet,appLabel:'旅行见闻',timestamp:Date.now(),trigger:'task',lines:[line]});
}
