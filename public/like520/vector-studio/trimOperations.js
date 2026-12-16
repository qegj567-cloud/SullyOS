import {figureParts,figurePeer,figurePose,figurePoints} from './figure.js';
import {newTrim,trimAnchors,trimCatalog,trimControl} from './trims.js';
import {mapTrimMount} from './garmentRegistration.js';

const matrixValues=m=>[m.a,m.b,m.c,m.d,m.e,m.f];
function nextId(state){
  const used=new Set((state.trims || []).map(t=>t.id));
  let id=1;while(used.has('trim-'+id))id++;
  return 'trim-'+id;
}
export const canHostTrim=part=>Boolean(part && !part.trim && !part.glassLeg && (part.garment || part.key!=='torso'));
export function addTrim(data,state,kind,hostId){
  const parts=figureParts(data,state),requested=parts.find(p=>p.id===hostId && canHostTrim(p));
  const host=kind==='hem-fold-1' && ['legL','legR'].includes(requested?.key)?centerHost(parts):requested;
  if(!host || (state.trims?.length || 0)>=128)return null;
  const item=newTrim(kind,{...host,rings:[figurePoints(host,state.edits[host.id])]},nextId(state)),trims=[...(state.trims || []),item];
  const peer=kind!=='hem-fold-1' && state.symmetry!==false && figurePeer(parts,host);
  if(peer && trims.length<128){
    const head=data.bodies[state.body==='original'?'01':state.body].find(p=>p.key==='head'),axis=(head.bounds[0]+head.bounds[2])/2;
    const map=figurePose(peer,state.edits[peer.id]).inverse().multiply(new DOMMatrix().translate(2*axis,0).scale(-1,1)).multiply(figurePose(host,state.edits[host.id]));
    const twin={...item,id:nextId({...state,trims}),host:peer.id,flip:true,peer:item.id,points:item.points.map(p=>{const q=new DOMPoint(...p).matrixTransform(map);return [q.x,q.y];})};
    item.peer=twin.id;trims.push(twin);
    if(peer.registration)twin.points=twin.points.map(peer.registration.reverse);
  }
  if(host.registration)item.points=item.points.map(host.registration.reverse);
  return {state:{...state,trims},id:item.id+':whole'};
}
export function centerHost(parts){
  return parts.find(p=>p.slot==='bottom' && p.key==='whole') || parts.find(p=>p.slot==='coat' && p.key==='whole');
}
export function centerHemTrim(data,state,part){
  const parts=figureParts(data,state),current=parts.find(p=>p.id===part.trim.host);
  const host=current && !['legL','legR'].includes(current.key)?current:centerHost(parts);if(!host)return null;
  const old=part.trim,peer=state.trims.find(t=>t.id===old.peer && t.peer===old.id);
  const centered=newTrim('hem-fold-1',host,old.id),edits={...state.edits};
  if(host.registration)centered.points=centered.points.map(host.registration.reverse);
  if(peer)delete edits[peer.id+':whole'];
  const edit={...edits[part.id],x:0,y:0,width:100,height:100,angle:0};delete edit.trimPoints;delete edit.trimControl;edits[part.id]=edit;
  const trims=state.trims.filter(t=>t.id!==peer?.id).map(t=>t.id===old.id?centered:t);
  return {state:{...state,trims,edits},id:part.id};
}
export function copyTrim(state,part){
  if((state.trims?.length || 0)>=128)return null;
  const item={...part.trim,id:nextId(state),points:part.trim.points.map(p=>[...p])};delete item.peer;
  const id=item.id+':whole',edit=structuredClone(state.edits[part.id] || {});
  edit.y=Math.min(300,(edit.y || 0)+8);
  return {state:{...state,trims:[...state.trims,item],edits:{...state.edits,[id]:edit}},id};
}
export function removeTrim(state,id){
  const edits={...state.edits};delete edits[id+':whole'];
  const trims=state.trims.filter(t=>t.id!==id).map(t=>{if(t.peer!==id)return t;const item={...t};delete item.peer;return item;});
  return {...state,trims,edits};
}
export function rebindTrim(data,state,part,hostId){
  const host=figureParts(data,state).find(p=>p.id===hostId && canHostTrim(p));if(!host)return state;
  // Keep the current world placement while changing the moving parent.
  const local=figurePose(host,state.edits[host.id]).inverse().multiply(new DOMMatrix(part.fit));
  const mount=mapTrimMount(part.trim,local,host.registration?.reverse);
  return {...state,trims:state.trims.map(t=>{
    if(t.id===part.trim.id){const item={...t,host:hostId,mount:matrixValues(mount)};delete item.peer;return item;}
    if(t.peer===part.trim.id){const item={...t};delete item.peer;return item;}
    return t;
  })};
}
export function splitTrim(state,part){
  if(part.trim.kind==='button' || state.trims.length>=128)return null;
  const edit=state.edits[part.id] || {},[a,b]=trimAnchors(part,edit),c=trimControl(part,edit);
  const mid=(a,b)=>a.map((v,i)=>(v+b[i])/2),ac=mid(a,c),cb=mid(c,b),center=mid(ac,cb);
  const item={...part.trim,id:nextId(state),points:part.trim.points.map(p=>[...p])};delete item.peer;
  const count=edit.trimCount ?? trimCatalog.find(t=>t.kind===part.trim.kind).count;
  const first={...edit,trimPoints:[a,center],trimControl:ac,trimCount:Math.max(1,Math.floor(count/2))};
  const second={...edit,trimPoints:[center,b],trimControl:cb,trimCount:Math.max(1,Math.ceil(count/2))};
  const trims=state.trims.map(t=>{
    if(t.id!==part.trim.id && t.peer!==part.trim.id)return t;
    const result={...t};delete result.peer;return result;
  });
  return {state:{...state,trims:[...trims,item],edits:{...state.edits,[part.id]:first,[item.id+':whole']:second}},id:item.id+':whole'};
}
