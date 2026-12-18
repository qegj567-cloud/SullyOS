import {rings,sampleRings,split,warpPath} from './curves.js';

const landmarks=new WeakMap(),warped=new WeakMap();
export const eyeContour=key=>/-(upper|lower|brow)$/.test(key);
export function contourPoints(shape){
  const base=shape.contourBase || shape;
  if(landmarks.has(base))return landmarks.get(base);
  const [l,t,r,b]=base.bounds,w=Math.max(1,r-l),h=Math.max(1,b-t);
  const points=[];
  for(const ring of sampleRings(base.path)){
    for(let i=1;i<ring.length;i++){
      const [x,y]=ring[i-1],dx=ring[i][0]-x,dy=ring[i][1]-y;
      const steps=Math.max(1,Math.ceil(Math.hypot(dx/w,dy/h)*24));
      for(let j=0;j<steps;j++)points.push([x+dx*j/steps,y+dy*j/steps]);
    }
  }
  // Pick actual silhouette points nearest the edit handles in normalized space.
  const targets=eyeContour(base.key)?[[0,.5],[.5,0],[1,.5]]:[[.5,0],[0,.5],[1,.5],[.5,1]];
  const result=targets.map(([u,v])=>{
    let best,score=Infinity;
    for(const p of points){
      const distance=((p[0]-l)/w-u)**2+((p[1]-t)/h-v)**2;
      if(distance<score){best=p;score=distance;}
    }
    return best;
  });
  landmarks.set(base,result);return result;
}
function interpolatePins(points,offsets){
  return ([x,y])=>{
    let dx=0,dy=0,total=0;
    for(let i=0;i<points.length;i++){
      const [a,b]=points[i],offset=offsets[i],d=(x-a)**2+(y-b)**2;
      if(d<1e-12)return [x+offset[0],y+offset[1]];
      const weight=1/d;
      dx+=weight*offset[0];dy+=weight*offset[1];total+=weight;
    }
    return [x+dx/total,y+dy/total];
  };
}
function deformLandmarks(shape,offsets){
  if(!offsets)return shape;
  const cached=warped.get(offsets);
  if(cached?.contourBase===shape)return cached;
  const warp=interpolatePins(contourPoints(shape),offsets);
  const path=warpPath(shape.path,warp);
  const outline=sampleRings(path).flat(),xs=outline.map(p=>p[0]),ys=outline.map(p=>p[1]);
  const visualBounds=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
  const result={...shape,path,contourBase:shape,visualBounds};
  if(shape.hairTone)result.hairTone={...shape.hairTone,path:warpPath(shape.hairTone.path,warp)};
  warped.set(offsets,result);return result;
}

// Locations are measured along each closed outline. Keep the authored cubic
// segments and split only the segments that contain editable points.
const guides=new WeakMap(),edited=new WeakMap();
export const maxContourNodes=64;
function guide(shape){
  if(guides.has(shape))return guides.get(shape);
  const result=rings(shape.path).map(ring=>{
    let length=0;
    const spans=ring.map(curve=>{
      const start=length;
      for(let i=1;i<4;i++)length+=Math.hypot(curve[i][0]-curve[i-1][0],curve[i][1]-curve[i-1][1]);
      return {curve,start,end:length};
    }).filter(s=>s.end>s.start);
    for(const s of spans){s.start/=length;s.end/=length;}
    return spans;
  });
  guides.set(shape,result);return result;
}
const coord=(curve,t)=>split(curve,t)[0][3];
const fixedSupports=new WeakMap();
function sparseRingSupports(shape){
  if(fixedSupports.has(shape))return fixedSupports.get(shape);
  const original=contourPoints(shape).map(p=>nearestContour(shape,[],p));
  const supports=guide(shape).map((_,ring)=>{
    const anchors=original.filter(n=>n.ring===ring);
    if(anchors.length>=2)return [];
    // A detached lash or strand may start without any handles. Keep
    // distant parts of its outline stationary when its first handle moves.
    const origin=anchors[0]?.at || 0;
    return [1/3,2/3].map(t=>({at:(origin+t)%1,dx:0,dy:0}));
  });
  fixedSupports.set(shape,supports);return supports;
}
function ringNumber(shape,node){return node.ring<guide(shape).length?node.ring:0;}
function sample(shape,node){
  const spans=guide(shape)[ringNumber(shape,node)],s=spans.find(s=>node.at<=s.end) || spans.at(-1);
  return coord(s.curve,(node.at-s.start)/(s.end-s.start));
}
function ringNodes(shape,nodes,ring){
  const pins=nodes.filter(n=>ringNumber(shape,n)===ring);
  if(pins.length && guide(shape).length>1){
    const supports=sparseRingSupports(shape)[ring];
    pins.push(...supports.filter(s=>!pins.some(n=>Math.abs(n.at-s.at)<1e-8)));
  }
  return pins.sort((a,b)=>a.at-b.at);
}
function offsetAt(nodes,at){
  if(!nodes.length)return [0,0];
  const i=nodes.findIndex(n=>n.at>=at),b=nodes[i<0?0:i],a=nodes[i<=0?nodes.length-1:i-1];
  if(a===b)return [a.dx,a.dy];
  const span=(b.at-a.at+1)%1,t=span?((at-a.at+1)%1)/span:0;
  return [a.dx+(b.dx-a.dx)*t,a.dy+(b.dy-a.dy)*t];
}
function segments(shape,nodes,visit,activeRings){
  guide(shape).forEach((ring,index)=>{
    if(activeRings && !activeRings.has(index))return;
    const pins=ringNodes(shape,nodes,index);
    for(const {curve,start,end} of ring){
      const cuts=pins.filter(n=>n.at>start && n.at<end).map(n=>n.at);
      let rest=curve,from=start;
      for(const to of [...cuts,end]){
        if(to<=from)continue;
        const [part,tail]=to===end?[rest,null]:split(rest,(to-from)/(end-from));
        const a=offsetAt(pins,from),b=offsetAt(pins,to);
        const shifted=part.map(([x,y],i)=>[x+a[0]+(b[0]-a[0])*i/3,y+a[1]+(b[1]-a[1])*i/3]);
        visit(shifted,index,from,to);
        rest=tail;from=to;
      }
    }
  });
}
export function nearestContour(shape,nodes,[x,y]){
  const base=shape.nodeBase || shape;
  let nearest,distance=Infinity;
  segments(base,nodes,(curve,ring,from,to)=>{
    let a=curve[0];
    const steps=Math.max(4,Math.ceil(Math.hypot(curve[3][0]-a[0],curve[3][1]-a[1])/2));
    for(let i=1;i<=steps;i++){
      const b=coord(curve,i/steps),dx=b[0]-a[0],dy=b[1]-a[1];
      const t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy || 1)));
      const d=(x-a[0]-t*dx)**2+(y-a[1]-t*dy)**2;
      if(d<distance){distance=d;nearest={ring,at:(from+(to-from)*(i-1+t)/steps)%1};}
      a=b;
    }
  });
  const [dx,dy]=offsetAt(ringNodes(base,nodes,nearest.ring),nearest.at);
  return {...nearest,dx,dy};
}
export function contourHandles(shape,edit,key){
  if(edit.contourNodes){
    const base=shape.nodeBase || shape;
    return edit.contourNodes.map(n=>{
      const [x,y]=sample(base,n);return {id:n.id,x:x+n.dx,y:y+n.dy};
    });
  }
  return contourPoints(shape).map(([x,y],i)=>{
    const [dx,dy]=edit.contour?.[i] || [0,0];
    return {id:'p'+(key.startsWith('right-')?2-i:i),x:x+dx,y:y+dy};
  });
}
export function editableNodes(shape,edit,key){
  return edit.contourNodes || contourHandles(shape,edit,key).map(({id,x,y})=>({id,...nearestContour(shape,[],[x,y])}));
}
export function deformContour(shape,offsets,nodes){
  const base=deformLandmarks(shape,offsets);
  if(!nodes?.some(n=>n.dx || n.dy))return base;
  const cached=edited.get(nodes);
  if(cached?.nodeBase===base)return cached;
  const activeRings=new Set(nodes.filter(n=>n.dx || n.dy).map(n=>ringNumber(base,n)));
  const outlines=base.path.match(/M[^Z]+Z/g);
  let last=-1;
  const xy=p=>p.map(n=>Number(n.toFixed(3))).join(',');
  segments(base,nodes,(curve,ring)=>{
    if(ring!==last){outlines[ring]='M'+xy(curve[0]);last=ring;}
    outlines[ring]+='C'+curve.slice(1).map(xy).join(' ');
  },activeRings);
  for(const ring of activeRings)outlines[ring]+='Z';
  const path=outlines.join('');
  const points=sampleRings(path).flat(),xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  const result={...base,path,nodeBase:base,visualBounds:[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]};
  if(base.hairTone){
    // Interior shadow paths have no matching outline segments. Use the same
    // pins in face coordinates, including fixed supports of detached locks.
    const pins=guide(base).flatMap((_,ring)=>ringNodes(base,nodes,ring).map(p=>({...p,ring})));
    const warp=interpolatePins(pins.map(p=>sample(base,p)),pins.map(p=>[p.dx,p.dy]));
    result.hairTone={...base.hairTone,path:warpPath(base.hairTone.path,warp)};
  }
  edited.set(nodes,result);return result;
}
