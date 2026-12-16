import {contourHandles,editableNodes,maxContourNodes,nearestContour} from './contour.js';
import {sampleRings} from './curves.js';

// Compare the original outlines, not the progressively edited shapes. Otherwise
// a small asymmetry halfway through a drag could switch off the other side.
const signatures=new WeakMap();
function signature(shape){
  const source=shape.contourBase || shape;
  if(signatures.has(source))return signatures.get(source);
  const [l,t,r,b]=source.bounds,w=Math.max(1,r-l),h=Math.max(1,b-t);
  const edges=[];
  for(const path of sampleRings(source.path)){
    for(let i=1;i<path.length;i++){
      const [x,y]=path[i-1],dx=(path[i][0]-x)/w,dy=(path[i][1]-y)/h;
      const count=Math.max(1,Math.ceil(Math.hypot(dx,dy)*48));
      for(let j=0;j<count;j++)edges.push([(x-l)/w+j*dx/count,(y-t)/h+j*dy/count]);
    }
  }
  const info={edges,w,h,matches:new WeakMap()};
  signatures.set(source,info);
  return info;
}
export function symmetricOutline(first,second=first){
  const a=signature(first),b=signature(second);
  if(a.matches.has(b))return a.matches.get(b);
  const near=(s,t)=>{
    if(!s.edges.length)return false;
    let total=0,far=0;
    for(const [x,y] of s.edges){
      let best=Infinity;
      for(const [u,v] of t.edges)best=Math.min(best,(1-x-u)**2+(y-v)**2);
      total+=Math.sqrt(best);
      if(best>.055**2)far++;
    }
    return total/s.edges.length<.025 && far<s.edges.length*.1;
  };
  const result=Math.abs(a.w-b.w)<=.08*Math.max(a.w,b.w) &&
    Math.abs(a.h-b.h)<=.08*Math.max(a.h,b.h) && near(a,b) && (a===b || near(b,a));
  a.matches.set(b,result);b.matches.set(a,result);
  return result;
}

// A reflected copy already carries the reflection in its placement matrix.
// In that case the same local point on each piece is the correct partner.
export function contourMate(source,target,index,reflected){
  const {shape,edit,key}=source;
  const points=contourHandles(shape,edit,key),pin=points[index];
  if(!pin)return -1;
  const other=source===target?points:contourHandles(target.shape,target.edit,target.key);
  if(pin.id[0]==='p'){
    const id=reflected?pin.id:({p1:'p2',p2:'p1'}[pin.id] || pin.id);
    return other.findIndex(p=>p.id===id);
  }
  // Store linkage by stable IDs so that deleting other points or editing
  // one side in isolation doesn't change the partner after reloading.
  const link=edit.contourNodes[index].mirror;
  if(link && source===target){
    const i=other.findIndex(p=>p.id===link);
    if(target.edit.contourNodes?.[i]?.mirror===pin.id)return i;
  }
  if(source!==target && shape.contourBase===target.shape.contourBase && reflected){
    const i=other.findIndex(p=>p.id===pin.id);
    if(i>=0 && Math.abs(edit.contourNodes[index].at-target.edit.contourNodes[i].at)<.0001)return i;
  }
  // Older projects have no link metadata. Compare the undeformed local
  // positions, never the screen coordinates of moving handles.
  const [l,t,r,b]=shape.bounds,[L,T,R,B]=target.shape.bounds;
  const u=(pin.x-edit.contourNodes[index].dx-l)/(r-l);
  const v=(pin.y-edit.contourNodes[index].dy-t)/(b-t);
  let best=.045**2,match=-1;
  other.forEach((p,i)=>{
    if(p.id[0]!=='n')return;
    const n=target.edit.contourNodes[i];
    const d=((p.x-n.dx-L)/(R-L)-(reflected?u:1-u))**2+((p.y-n.dy-T)/(B-T)-v)**2;
    if(d<best){match=i;best=d;}
  });
  return match;
}

export function dragPins(parts,index,dx,dy,reflected){
  const [source,target]=parts;
  const edits=[[source,index,dx,dy]];
  if(target){
    const mate=contourMate(source,target,index,reflected);
    if(source===target && index===mate)edits[0][2]=0;
    else if(mate>=0)edits.push([target,mate,reflected?dx:-dx,dy]);
  }
  // Both sides stop together at a travel limit. Always start with the
  // captured offsets rather than accumulating every pointermove.
  let fx=1,fy=1;
  const room=(value,step)=>step?((step<0?-180:180)-value)/step:1;
  const changes=new Map();
  for(const [{edit},i,x,y] of edits){
    const n=edit.contourNodes?.[i];
    const [a,b]=n?[n.dx,n.dy]:edit.contour?.[i] || [0,0];
    fx=Math.min(fx,room(a,x));fy=Math.min(fy,room(b,y));
  }
  const clamp=v=>Math.min(180,Math.max(-180,v));
  for(const [{key,edit},i,x,y] of edits){
    if(edit.contourNodes){
      const nodes=changes.get(key) || edit.contourNodes.slice(),n=nodes[i];
      nodes[i]={...n,dx:clamp(n.dx+x*fx),dy:clamp(n.dy+y*fy)};
      changes.set(key,nodes);
    }else{
      const points=changes.get(key) || edit.contour?.slice() || Array.from({length:4},()=>[0,0]);
      points[i]=[clamp(points[i][0]+x*fx),clamp(points[i][1]+y*fy)];
      changes.set(key,points);
    }
  }
  return changes;
}
const nodeList=({shape,edit,key})=>editableNodes(shape,edit,key);
export function removePins(parts,index,reflected){
  const [source,target]=parts,changes=new Map();
  const mate=target?contourMate(source,target,index,reflected):-1;
  const remaining=nodeList(source).filter((_,i)=>i!==index && (target!==source || i!==mate));
  // When deleting just one side, don't let a dangling mirror ID attach
  // to a later point if that local ID is reused.
  const removed=source.edit.contourNodes?.[index]?.id;
  changes.set(source.key,remaining.map(n=>{
    if(!removed || n.mirror!==removed)return n;
    const clean={...n};delete clean.mirror;return clean;
  }));
  if(target && target!==source && mate>=0)changes.set(target.key,nodeList(target).filter((_,i)=>i!==mate));
  return [...changes.values()].some(nodes=>nodes.length<2)?null:changes;
}
export function addPins(parts,point,reflected){
  const [source,target]=parts,changes=new Map();
  const original=nodeList(source);
  const other=target && (target===source?original:nodeList(target));
  const used=new Set([...original,...(other || [])].map(n=>n.id));
  let serial=1;
  function next(){
    while(used.has('n'+serial))serial++;
    return 'n'+serial++;
  }
  const first={...nearestContour(source.shape,original,[point.x,point.y]),id:next()};
  const near=(a,b)=>a.ring===b.ring && Math.min(Math.abs(a.at-b.at),1-Math.abs(a.at-b.at))<.0001;
  if(original.some(n=>near(n,first)))return null;
  const updated=[...original,first];
  changes.set(source.key,updated);
  if(target){
    const [l,t,r,b]=source.shape.bounds,[L,T,R,B]=target.shape.bounds;
    const pin=contourHandles(source.shape,{contourNodes:updated},source.key).at(-1);
    const u=(pin.x-l)/(r-l),v=(pin.y-t)/(b-t);
    const mirror=[L+(reflected?u:1-u)*(R-L),T+v*(B-T)];
    const mate=nearestContour(target.shape,other,mirror);
    if(source===target && (Math.abs(pin.x-mirror[0])<=2 || near(first,mate))){
      first.mirror=first.id;
    }else{
      if(other.some(n=>near(n,mate)))return null;
      if(source===target){
        // An asymmetric notch may project the reflection back onto the
        // selected side. Do not create a second handle on the same edge.
        const partner=contourHandles(target.shape,{contourNodes:[mate]},target.key)[0];
        const axis=(l+r)/2;
        if((pin.x-axis)*(partner.x-axis)>=0 || Math.abs(partner.x-pin.x)<2)return null;
        first.mirror=next();
        updated.push({...mate,id:first.mirror,mirror:first.id});
      }else changes.set(target.key,[...other,{...mate,id:first.id}]);
    }
  }
  return [...changes.values()].some(nodes=>nodes.length>maxContourNodes)?null:changes;
}
