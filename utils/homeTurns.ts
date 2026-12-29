import type {HomeRecord} from '../apps/room3d/types';

export function isRoutineHomeWalk(record:HomeRecord){return record.kind==='action'&&/(?:在房间里走动|走了几步)[。！]?$/u.test(record.text);}

/** Preserve assigned boundaries even when individual events are edited or deleted. */
export function assignHomeTurns(records:HomeRecord[]):HomeRecord[]{
 const byRecord=new Map<string,string>(),sealed=new Set<string>();
 let current:string|undefined;
 return records.map(record=>{
  const linked=record.replyTo?byRecord.get(record.replyTo):undefined;
  let turn=record.turnId||linked;
  if(!turn){
   if(!current||((record.source==='user'||record.source==='local')&&sealed.has(current)))current=record.id;
   turn=current;
  }
  if(!current||!linked)current=turn;
  byRecord.set(record.id,turn);
  if(record.kind==='message'||record.initiative)sealed.add(turn);
  return record.turnId===turn?record:{...record,turnId:turn};
 });
}
