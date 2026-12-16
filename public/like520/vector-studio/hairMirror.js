// Width of the two front planes in head coordinates, before user edits.
export const frontHairWidth=version=>version>=8 ? .98*.98 : version>=4 ? .98 : 1;

// Hair transforms are expressed in the current hair group's space. Project
// the head's x=238 axis into that space, including any group edits.
export function acrossHead(group){
  return group.inverse().multiply(new DOMMatrix([-1,0,0,1,476,0])).multiply(group);
}

// Keep the reflected basis on the copy when detached. Its normal x/y fields
// are still in the same space as every other piece (right means right).
export function mirrorPlacement(edit,group){
  const {x=0,y=0,angle=0,mirrorFrame}=edit;
  const m=new DOMMatrix().translate(x,-y).multiply(acrossHead(group)).translate(x,y)
    .multiply(new DOMMatrix(mirrorFrame));
  return {x:-x,y,angle:-angle,mirrorFrame:[m.a,m.b,m.c,m.d,m.e,m.f]};
}

export function validFrame(frame){
  if(!Array.isArray(frame) || frame.length!==6 || !frame.every(n=>Number.isFinite(n) && Math.abs(n)<=100000))return false;
  const [a,b,c,d]=frame;
  return Math.max(Math.abs(a),Math.abs(b),Math.abs(c),Math.abs(d))<=100 && Math.abs(Math.abs(a*d-b*c)-1)<.00001;
}

export function twinOf(slots,key){
  const other=slots?.[key]?.pairedWith;
  return other && other!==key && slots[other]?.pairedWith===key?other:null;
}
export function peerOf(slots,key){
  return slots?.[key]?.pairPaused?null:twinOf(slots,key);
}
export function detach(slots,key){
  for(const part of [key,twinOf(slots,key)]){
    if(!slots[part])continue;
    delete slots[part].pairedWith;
    delete slots[part].pairPaused;
  }
}

export function restorePairs(slots,saved){
  if(!slots)return;
  for(const [key,edit] of Object.entries(slots)){
    const other=saved?.[key]?.pairedWith;
    if(typeof other!=='string' || other===key || other==='group' || key==='group' ||
       !Object.hasOwn(slots,other) || saved[other]?.pairedWith!==key ||
       slots[other].visible===false || edit.visible===false)continue;
    edit.pairedWith=other;
    if(saved[key].pairPaused===true || saved[other].pairPaused===true)edit.pairPaused=true;
  }
}

// Limit a movement to the distance available on BOTH sides. This keeps a
// pair from drifting apart after a drag hits the edge and reverses.
export function pairedDelta(field,delta,peer,axis,controls){
  let offsets;
  if(field==='x')offsets={x:axis.a,y:axis.b};
  else if(field==='y')offsets={x:axis.c,y:axis.d};
  else offsets={[field]:field==='angle'?-1:1};
  let factor=1;
  for(const [key,multiplier] of Object.entries(offsets)){
    const step=multiplier*delta;
    if(Math.abs(step)<1e-9)continue;
    const [,min,max,base]=controls[key];
    factor=Math.min(factor,((step<0?min:max)-(peer[key]??base))/step);
  }
  return {amount:delta*Math.max(0,factor),offsets};
}
