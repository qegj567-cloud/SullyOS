import {fitSock} from './sockFit.js';
import {sampleRings} from './curves.js';
import {drawnProfile,drawnVertices} from './drawnEdge.js';

const rigs=new WeakMap(),registrations=new WeakMap(),poses=new WeakMap();
const clamp=(v,l,r)=>Math.max(l,Math.min(r,v));
const lerp=(a,b,t)=>a+(b-a)*t;
const mix=(a,b,t)=>a.map((v,i)=>lerp(v,b[i],t));

// The contours have different numbers of nodes. Sample their intersections
// with horizontal sections instead of assuming node N denotes the same joint.
function sections(part,path){
  const outline=sampleRings(path(part))[0],top=part.bounds[1],bottom=part.bounds[3];
  const count=Math.ceil((bottom-top)*2),rows=[];
  for(let i=0;i<=count;i++){
    const y=clamp(lerp(top,bottom,i/count),top+.35,bottom-.35),hits=[];
    for(let j=1;j<outline.length;j++){
      const [x1,y1]=outline[j-1],[x2,y2]=outline[j];
      if((y1<=y && y2>y)||(y2<=y && y1>y))hits.push(lerp(x1,x2,(y-y1)/(y2-y1)));
    }
    rows.push(hits.length?[Math.min(...hits),Math.max(...hits)]:rows.at(-1) || [part.bounds[0],part.bounds[2]]);
  }
  return {top,bottom,at(y){
    const n=clamp((y-top)/(bottom-top)*count,0,count),i=Math.floor(n);
    return mix(rows[i],rows[Math.min(i+1,count)],n-i);
  }};
}
function buildRig(parts,path){
  if(rigs.has(parts))return rigs.get(parts);
  const rig=Object.fromEntries(parts.map(p=>[p.key,sections(p,path)]));
  const {torso,legL}=rig;
  let waist=torso.top,widest=-1;
  for(let i=45;i<=85;i++){
    const y=lerp(torso.top,torso.bottom,i/100),[l,r]=torso.at(y);
    if(r-l>widest){widest=r-l;waist=y;}
  }
  rig.levels=[torso.top,waist,torso.bottom,lerp(legL.top,legL.bottom,.52),lerp(legL.top,legL.bottom,.90),legL.bottom];
  rigs.set(parts,rig);return rig;
}

// Outside the outermost seam keep the distance in artwork units. Inside,
// interpolate the relative position between corresponding pairs of edges.
function transfer(value,from,to){
  if(value<=from[0])return to[0]+value-from[0];
  for(let i=1;i<from.length;i++)if(value<=from[i]){
    return lerp(to[i-1],to[i],(value-from[i-1])/Math.max(.0001,from[i]-from[i-1]));
  }
  return to.at(-1)+value-from.at(-1);
}
function landmarks(rig,key){
  const {top,bottom}=rig[key];
  if(key.startsWith('leg'))return [top,...rig.levels.slice(3)];
  if(key.startsWith('arm')){
    // The thumb projects sideways below the wrist. Its upper corner marks the
    // wrist at the end of the forearm, even on a shorter, differently posed arm.
    let wrist=lerp(top,bottom,.68),largest=-Infinity;
    for(let i=55;i<=81;i++){
      const y=lerp(top,bottom,i/100),a=rig[key].at(y-1.5),b=rig[key].at(y+1.5);
      const delta=(b[1]-b[0])-(a[1]-a[0]);
      if(delta>largest){largest=delta;wrist=y;}
    }
    return [top,lerp(top,wrist,.5),wrist,bottom];
  }
  return [top,bottom];
}
function lowerEdges(rig,y){
  const [l,r]=rig.torso.at(y),[a,b]=rig.legL.at(y),[c,d]=rig.legR.at(y);
  const t=clamp((y-rig.levels[1])/(rig.torso.bottom-rig.levels[1]),0,1);
  const outerL=t>=1?a:y>=rig.legL.top?Math.min(l,a):l;
  const outerR=t>=1?d:y>=rig.legR.top?Math.max(r,d):r;
  return [outerL,lerp(lerp(l,r,.46),b,t),lerp(lerp(l,r,.54),c,t),outerR];
}
function upperEdges(rig,y,sleeves){
  const [l,r]=rig.torso.at(y);
  if(!sleeves)return [l,r];
  return [Math.min(l-1,rig.armL.at(y)[0]),l,r,Math.max(r+1,rig.armR.at(y)[1])];
}
// Coats, skirts and trousers hang from the widest waist/hip section rather
// than shrink-wrapping around a curvier thigh or tapered chibi ankle.
function drapedLowerEdges(rig){
  if(rig.drapeLower)return rig.drapeLower;
  const top=rig.levels[1],bottom=rig.legL.bottom+60,step=.5,rows=[];
  let left=Infinity,right=-Infinity;
  for(let y=top;y<=bottom+step;y+=step){
    const edges=lowerEdges(rig,Math.min(y,rig.legL.bottom));
    left=Math.min(left,edges[0]);right=Math.max(right,edges[3]);rows.push([left,right]);
  }
  rig.drapeLower=y=>{
    const edges=lowerEdges(rig,y);
    if(y<=top)return edges;
    const n=Math.min((y-top)/step,rows.length-1),i=Math.floor(n);
    const [dl,dr]=mix(rows[i],rows[Math.min(i+1,rows.length-1)],n-i);
    return [dl,edges[1],edges[2],dr];
  };
  return rig.drapeLower;
}
function mapper(from,to,anchor,slot){
  if(/^(arm|leg|foot)[LR]$/.test(anchor)){
    const key=anchor.replace('foot','leg'),a=landmarks(from,key),b=landmarks(to,key);
    return ([x,y])=>{
      const Y=transfer(y,a,b);
      return [transfer(x,from[key].at(y),to[key].at(Y)),Y];
    };
  }
  const fromLower=drapedLowerEdges(from),toLower=drapedLowerEdges(to);
  return ([x,y])=>{
    const Y=transfer(y,from.levels,to.levels);
    const low=transfer(x,fromLower(y),toLower(Y));
    // A long coat binds to shoulders, sleeves and hips; a skirt uses its waist
    // and the two leg outlines. Blend continuously through the hip section.
    const sleeves=slot==='coat',upper=transfer(x,upperEdges(from,y,sleeves),upperEdges(to,Y,sleeves));
    const t=anchor==='lower'?1:clamp((y-from.levels[1])/(from.torso.bottom-from.levels[1]),0,1);
    return [lerp(upper,low,t),Y];
  };
}

const joints=['torso','armL','armR','legL','legR'];
const apply=(m,[x,y])=>[m.a*x+m.c*y+m.e,m.b*x+m.d*y+m.f];
// Transfer the trim's placement frame using its two actual anchors and a third
// point off the edge. This carries both ends of a cuff or hem with the garment.
export function mapTrimMount(trim,mount,map){
  if(!map)return mount;
  const a=trim.points[0],other=trim.points[1];
  const b=other && Math.hypot(other[0]-a[0],other[1]-a[1])>.01?other:[a[0]+1,a[1]];
  const len=Math.hypot(b[0]-a[0],b[1]-a[1]),c=[a[0]-(b[1]-a[1])/len,a[1]+(b[0]-a[0])/len];
  const frame=([p,q,r])=>new DOMMatrix([q[0]-p[0],q[1]-p[1],r[0]-p[0],r[1]-p[1],p[0],p[1]]);
  const src=[a,b,c],dst=src.map(p=>map(apply(mount,p)));
  const target=frame(dst);
  return Math.abs(target.a*target.d-target.b*target.c)<1e-8?mount:target.multiply(frame(src).inverse());
}
const ramp=(a,b,v)=>{const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t);};
export function wardrobePose(parts,state,pose){
  const edits=joints.map(key=>state.edits[state.body+':'+key]);
  const last=poses.get(parts);
  if(last && edits.every((e,i)=>e===last.edits[i]))return last.frame;
  const matrices=Object.fromEntries(joints.map((key,i)=>[key,pose(parts.find(p=>p.key===key),edits[i])]));
  const changed=Object.values(matrices).some(m=>m.a!==1 || m.b!==0 || m.c!==0 || m.d!==1 || m.e!==0 || m.f!==0);
  const frame=changed?matrices:null;
  poses.set(parts,{edits,frame});return frame;
}
// Normalized weights are evaluated in the rest pose, before any limb moves.
// On a long garment the waistband belongs to the torso, each hem to its leg,
// and the space in between blends the two. Sleeves of a coat use the same arms
// as separate sleeve pieces.
function skin(point,rig,slot,pose){
  const [x,y]=point,[l,r]=rig.torso.at(y);
  const center=(l+r)/2,side=x<center?'armL':'armR';
  const sleeve=slot==='coat'?ramp(-2,14,x<center?l-x:x-r)*
    (1-ramp(rig[side].bottom-6,rig[side].bottom+10,y)):0;
  const hip=ramp(rig.levels[1],rig.torso.bottom+8,y);
  const right=ramp(rig.legL.at(y)[1]-2,rig.legR.at(y)[0]+2,x);
  const legs=mix(apply(pose.legL,point),apply(pose.legR,point),right);
  const body=mix(apply(pose.torso,point),legs,hip);
  return mix(body,apply(pose[side],point),sleeve);
}

// Subdivide long edges to follow the fitted surface between anchors.
function mappedLine(line,map,step=3){
  const result=[map(line[0])];
  for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i],n=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/step));
    for(let j=1;j<=n;j++)result.push(map(mix(a,b,j/n)));
  }
  const simple=[result[0]];
  function reduce(first,last){
    const [x,y]=result[first],dx=result[last][0]-x,dy=result[last][1]-y,s=dx*dx+dy*dy;
    let max=.09,index=-1;
    for(let i=first+1;i<last;i++){
      const [X,Y]=result[i],t=s?clamp(((X-x)*dx+(Y-y)*dy)/s,0,1):0;
      const distance=Math.hypot(X-x-dx*t,Y-y-dy*t);
      if(distance>max){max=distance;index=i;}
    }
    if(index<0){simple.push(result[last]);return;}
    reduce(first,index);reduce(index,last);
  }
  reduce(0,result.length-1);return simple;
}

export function registerGarment(data,template,body,slot,anchor,sourceFit,baseFit,path,ringPath,pose,sock){
  if(body==='original' || !anchor || ['head','neck'].includes(anchor) || (body==='01' && !pose && slot!=='sock'))return template;
  let cached=registrations.get(template);
  if(cached?.body===body && cached.bodies===data.bodies && cached.pose===pose && cached.legPath===sock?.legPath)return cached.part;
  const from=buildRig(data.bodies['01'],path),to=buildRig(data.bodies[body],path);
  const register=from===to?p=>p:mapper(from,to,anchor,slot);
  const affine=new DOMMatrix(baseFit),inv=affine.inverse();
  const sourceMatrix=new DOMMatrix(sourceFit),sourceInverse=sourceMatrix.inverse();
  const forward=p=>{
    const rest=register(apply(sourceMatrix,p));
    return apply(inv,pose?skin(rest,to,slot,pose):rest);
  };
  // Y is monotone in each set of anatomical bands, as is X on each row.
  // Invert the exact forward map, including its hip blend, for saved edits.
  const reverse=point=>{
    if(pose){
      // Iteratively invert the local blend for dragging in a rotated or
      // asymmetric pose. Keep all persisted control points in reference space.
      const p=[...point];
      for(let i=0;i<18;i++){
        const at=forward(p),dx=point[0]-at[0],dy=point[1]-at[1];
        if(Math.hypot(dx,dy)<.0001)break;
        const eps=.01,X=forward([p[0]+eps,p[1]]),Y=forward([p[0],p[1]+eps]);
        const a=(X[0]-at[0])/eps,b=(X[1]-at[1])/eps,c=(Y[0]-at[0])/eps,d=(Y[1]-at[1])/eps,det=a*d-b*c;
        if(Math.abs(det)<1e-8)break;
        p[0]+=clamp((d*dx-c*dy)/det,-80,80);p[1]+=clamp((a*dy-b*dx)/det,-80,80);
      }
      return p;
    }
    const [X,Y]=apply(affine,point);
    const solve=(v,f)=>{
      let lo=v-512,hi=v+512;
      for(let i=0;i<30;i++){const mid=(lo+hi)/2;if(f(mid)<v)lo=mid;else hi=mid;}
      return (lo+hi)/2;
    };
    const y=solve(Y,v=>register([0,v])[1]);
    return apply(sourceInverse,[solve(X,v=>register([v,y])[0]),y]);
  };
  if(sock){
    const part=fitSock(template,sock,anchor,register,p=>apply(inv,p),{forward,reverse},path);
    if(part){
      registrations.set(template,{body,bodies:data.bodies,pose,legPath:sock.legPath,part});
      return part;
    }
  }
  const ring=template.rings[0],mapped=ring.map(forward);
  const edgeProfiles=ring.map((a,i)=>{
    const b=ring[(i+1)%ring.length],profile=template.edgeProfiles?.[i];
    if(profile?.type==='pleat')return profile;
    let points=profile?.type==='drawn'?drawnVertices(a,b,profile):[a,b];
    if(template.bends?.[i] || template.smooth){
      const path=ringPath(ring,template.smooth,{bends:template.bends},i);
      // sampleRings closes open paths. Exclude that closing segment.
      points=sampleRings(path+'Z')[0].slice(0,-1);
    }
    return drawnProfile(mappedLine(points,forward));
  });
  const mapRing=(r,smooth,bends)=>{
    const outline=smooth || bends?.some(v=>v!=null)?sampleRings(ringPath(r,smooth,{bends}))[0]:[...r,r[0]];
    return mappedLine(outline,forward).slice(0,-1);
  };
  const rings=[mapped,...template.rings.slice(1).map((r,i)=>mapRing(r,template.smooth,template.holeBends?.[i]))];
  const regions=template.regions?.map(r=>{
    if(r.edge)return r;
    const rings=r.rings || [r.points];
    return {...r,rings:rings.map((pts,i)=>mapRing(pts,r.smooth,r.ringBends?.[i] || r.bends)),ringBends:undefined,smooth:false};
  });
  const full=mapped.flatMap((a,i)=>edgeProfiles[i]?.type==='drawn'?drawnVertices(a,mapped[(i+1)%mapped.length],edgeProfiles[i]):[a]).concat(rings.slice(1).flat());
  const xs=full.map(p=>p[0]),ys=full.map(p=>p[1]);
  const folds=template.folds?.map(f=>({...f,points:f.points.map(forward)}));
  const bends=template.bends?.map((v,i)=>edgeProfiles[i]?.type==='pleat'?v:null);
  const part={...template,smooth:false,bends,edgeProfiles,rings,regions,folds,holeBends:undefined,bounds:[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)],registration:{forward,reverse,source:ring}};
  registrations.set(template,{body,bodies:data.bodies,pose,part});return part;
}
