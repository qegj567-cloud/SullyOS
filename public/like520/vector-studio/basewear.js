import {rings,split} from './curves.js';

// Unlike the imported clothes these pieces have no fixed 01 outline. Resolve
// the live body part before applying the garment's own edits and texture.
const arms=[['armL','左袖'],['armR','右袖']];
const legs=[['legL','左裤腿'],['legR','右裤腿']];
function basewear(id,name,slot,cut,pieces){
  return {id,name,slot,cut,bodyFamily:'studio',parts:pieces.map(([key,label])=>({
    key:key.replace('arm','sleeve').replace('leg','pant'),name:label,skinPart:key==='whole'?'torso':key,color:'#ffffff',
    defaultLayer:cut==='suit'?41:cut==='top'?47:44
  }))};
}
export const bodysuit=basewear('cloth-185','贴身连体衣','coat','suit',[['whole','连体衣身'],...arms,...legs]);
export const basewearItems=[
  bodysuit,
  basewear('cloth-186','贴身上衣','coat','top',[['whole','上衣衣身'],...arms]),
  basewear('cloth-187','贴身下装','bottom','pants',[['whole','裤腰'],...legs])
];
export const cutFields={
  sleeveLength:['袖长',100],legLength:['裤长',100],shirtLength:['衣长',65],waistHeight:['腰高',40]
};
export const cutControls={suit:['sleeveLength','legLength'],top:['sleeveLength','shirtLength'],pants:['legLength','waistHeight']};

// Local cutting planes are transformed with the body, including asymmetric
// resizing. Sleeve landmarks are the shoulder and wrist of each drawing.
const armsByBody={
  '01':{armL:[213.27,213.06,176.07,274.31],armR:[253.08,213.23,290.70,274.39]},
  '02':{armL:[206.29,214.91,181.73,255.56],armR:[260.46,214.84,285.06,255.61]}
};
export function cuttingPlane(body,part,cut,settings){
  const amount=k=>(settings[k] ?? cutFields[k][1])/100;
  const [,t,,b]=part.bounds,h=b-t;
  if(part.key.startsWith('arm')){
    const f=amount('sleeveLength');
    if(!f)return ()=>1;
    const [x,y,X,Y]=armsByBody[body][part.key],dx=X-x,dy=Y-y;
    return ([a,b])=>(a-x)*dx+(b-y)*dy-f*(dx*dx+dy*dy);
  }
  if(part.key.startsWith('leg')){
    const crotch=body==='01'?303.6:282.15;
    const hem=crotch+(b-h*.082-crotch)*amount('legLength');
    return ([,y])=>y-hem;
  }
  if(cut==='top')return ([,y])=>y-(t+h*(.34+.66*amount('shirtLength')));
  if(cut==='pants')return ([,y])=>t+h*(.72-.38*amount('waistHeight'))-y;
  return null;
}

// Keep the original Beziers up to the cut. A straight connector closes each
// cuff. The underlying editable points and the artwork never get stretched.
export function cutPath(path,plane){
  if(!plane)return path;
  let out='',last;
  function append(span,depth=0){
    const d=span.map(plane);
    if(d.every(v=>v>0))return;
    if(d.some(v=>v>0)){
      // Subdivide only if a curve could cross the plane multiple times.
      const inside=d.map(v=>v<=0);
      if(inside.slice(1).filter((v,i)=>v!==inside[i]).length>1){
        if(depth<12){
          const [a,b]=split(span,.5);
          append(a,depth+1);append(b,depth+1);
        }
        return;
      }
      let lo=0,hi=1;
      for(let i=0;i<19;i++){
        const mid=(lo+hi)/2;
        if((plane(split(span,mid)[0][3])<=0)===inside[0])lo=mid;else hi=mid;
      }
      span=split(span,(lo+hi)/2)[inside[0]?0:1];
    }
    if(last!==span[0])out+=(last?'L':'M')+span[0];
    out+='C'+span.slice(1).join(' ');
    last=span[3];
  }
  for(const ring of rings(path)){
    last=null;
    for(const span of ring)append(span);
    if(last)out+='Z';
  }
  return out;
}
