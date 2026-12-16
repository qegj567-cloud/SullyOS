import {rings,split} from './curves.js';

const cache=new Map();
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const transform=(m,[x,y])=>[m.a*x+m.c*y+m.e,m.b*x+m.d*y+m.f];
const matrixValues=m=>[m.a,m.b,m.c,m.d,m.e,m.f];
export const maxSurfaceGap=24;
export const clampSurfaceGap=n=>Number.isFinite(n)?Math.min(maxSurfaceGap,Math.max(0,n)):0;

// Flatten only for finding a location. The garment gets the corresponding
// pieces of the original Beziers, even at the highest canvas zoom.
function measure(path){
  if(cache.has(path))return cache.get(path);
  const spans=rings(path)[0],samples=[];
  if(!spans?.length)return null;
  function visit(span,i,t0,t1,depth){
    const [a,b,c,d]=span;
    if(depth<9 && Math.max(distance(b,mix(a,d,1/3)),distance(c,mix(a,d,2/3)))>.08){
      const [left,right]=split(span,.5),mid=(t0+t1)/2;
      visit(left,i,t0,mid,depth+1);visit(right,i,mid,t1,depth+1);
    }else samples.push({a,b:d,i,t0,t1});
  }
  spans.forEach((span,i)=>visit(span,i,0,1,0));
  const area=samples.reduce((sum,{a,b})=>sum+a[0]*b[1]-b[0]*a[1],0);
  const result={spans,samples,winding:Math.sign(area) || 1};
  if(cache.size>=32)cache.delete(cache.keys().next().value);
  cache.set(path,result);return result;
}
function projectedArc(path,matrix,a,b){
  const contour=measure(path);
  if(!contour)return null;
  const hits=[{error:Infinity},{error:Infinity}];
  let length=0;
  for(const segment of contour.samples){
    const p=transform(matrix,segment.a),q=transform(matrix,segment.b);
    const dx=q[0]-p[0],dy=q[1]-p[1],span=Math.hypot(dx,dy);
    if(span<1e-7)continue;
    for(const [i,point] of [a,b].entries()){
      const t=Math.max(0,Math.min(1,((point[0]-p[0])*dx+(point[1]-p[1])*dy)/(span*span)));
      const error=distance(point,mix(p,q,t));
      if(error<hits[i].error)hits[i]={error,u:segment.i+segment.t0+(segment.t1-segment.t0)*t,along:length+span*t};
    }
    length+=span;
  }
  if(!length)return null;
  const [start,end]=hits,forward=(end.along-start.along+length)%length;
  const reverse=forward>length/2,arcLength=reverse?length-forward:forward;
  return {spans:contour.spans,winding:contour.winding,start:start.u,end:end.u,reverse,
    score:start.error+end.error+Math.abs(arcLength-distance(a,b))*.65};
}

export function nearestBodySurface(part,points,index,pose){
  const a=transform(pose,points[index]),b=transform(pose,points[(index+1)%points.length]);
  let best=null;
  for(const body of part.surfaceTargets?.() || []){
    const arc=projectedArc(body.path,body.pose,a,b);
    if(arc && (!best || arc.score<best.score))best={body,score:arc.score};
  }
  return best?{type:'surface',target:best.body.key,frame:matrixValues(best.body.pose)}:null;
}

export function mirrorBodySurface(profile,part,previous){
  if(profile?.type!=='surface')return profile;
  const target={legL:'legR',legR:'legL',armL:'armR',armR:'armL'}[profile.target] || profile.target;
  if(target===profile.target)return profile;
  if(previous?.type==='surface' && previous.target===target)return {...profile,target,frame:previous.frame};
  const body=part.surfaceTargets?.().find(p=>p.key===target);
  return body?{...profile,target,frame:matrixValues(body.pose)}:null;
}

// End handles can coincide with anchors, particularly on imported straight edges.
function surfacePoint(span,t,side){
  const [left,right]=split(span,t),p=left[3];
  const from=t<1?p:left[2],to=t<1?right[1]:p;
  let dx=to[0]-from[0],dy=to[1]-from[1];
  if(Math.hypot(dx,dy)<1e-8){
    const a=split(span,Math.max(0,t-.01))[0][3],b=split(span,Math.min(1,t+.01))[0][3];
    dx=b[0]-a[0];dy=b[1]-a[1];
  }
  const length=Math.hypot(dx,dy) || 1;
  return {p,normal:[side*dy/length,-side*dx/length]};
}

function offsetSpans(spans,side,gap){
  const result=[];
  function append(span,depth){
    const offset=t=>{
      const {p,normal}=surfacePoint(span,t,side);
      return p.map((v,i)=>v+gap*normal[i]);
    };
    const a=offset(0),b=offset(1);
    const curve=[a,span[1].map((v,i)=>v+a[i]-span[0][i]),span[2].map((v,i)=>v+b[i]-span[3][i]),b];
    if(depth<7 && [.25,.5,.75].some(t=>distance(offset(t),split(curve,t)[0][3])>.08)){
      for(const half of split(span,.5))append(half,depth+1);
      return;
    }
    const last=result.at(-1)?.[3];
    if(last && distance(last,a)>1e-7)result.push([last,mix(last,a,1/3),mix(last,a,2/3),a]);
    result.push(curve);
  }
  for(const span of spans)append(span,0);
  return result;
}

// Capture the normal at the actual grab point, in figure coordinates.
export function surfaceDragDirection(fit,point){
  let best=Infinity,direction=null;
  for(const span of fit.world)for(let i=0;i<=8;i++){
    const {p,normal}=surfacePoint(span,i/8,fit.side);
    const d=distance(point,p.map((v,k)=>v+fit.gap*normal[k]));
    if(d<best){best=d;direction=normal;}
  }
  return direction;
}

export function fitSurfaceEdge(reference,body,pose,a,b,gap=0){
  // Keep the binding frame when the body moves. Changing a garment endpoint
  // still slides it along the target in that frame.
  const arc=projectedArc(body.path,reference,transform(pose,a),transform(pose,b));
  if(!arc)return null;
  const n=arc.spans.length;
  const from=arc.reverse?arc.end:arc.start;
  let to=arc.reverse?arc.start:arc.end;
  if(to<from)to+=n;
  const segments=[];
  for(let i=Math.floor(from);i<Math.ceil(to);i++){
    const start=Math.max(0,from-i),end=Math.min(1,to-i);
    let span=arc.spans[i%n];
    if(end<1)span=split(span,end)[0];
    if(start>0)span=split(span,start/end)[1];
    segments.push(span);
  }
  if(!segments.length){
    const span=arc.spans[Math.floor(from)%n],p=split(span,from%1)[0][3];
    segments.push([p,p,p,p]);
  }
  if(arc.reverse)segments.reverse();
  const ordered=segments.map(span=>arc.reverse?[...span].reverse():span);
  const world=ordered.map(span=>span.map(p=>transform(body.pose,p)));
  const det=body.pose.a*body.pose.d-body.pose.b*body.pose.c;
  const side=arc.winding*Math.sign(det)*(arc.reverse?-1:1);
  const local=pose.inverse().multiply(body.pose);
  const base=ordered.map(span=>span.map(p=>transform(local,p)));
  const inverse=pose.inverse();
  const spans=gap?offsetSpans(world,side,gap).map(span=>span.map(p=>transform(inverse,p))):base;
  return {spans,base,world,side,gap};
}

const targets=new Set(['body','head','torso','neck','armL','armR','legL','legR']);
export function readBodySurface(value){
  if(value?.type!=='surface' || !targets.has(value.target) || !Array.isArray(value.frame) || value.frame.length!==6 ||
     !value.frame.every(n=>Number.isFinite(n) && Math.abs(n)<=1e6))return null;
  const [a,b,c,d]=value.frame;
  if(Math.abs(a*d-b*c)<=1e-9)return null;
  const profile={type:'surface',target:value.target,frame:[...value.frame]};
  if(Number.isFinite(value.gap))profile.gap=clampSurfaceGap(value.gap);
  return profile;
}
