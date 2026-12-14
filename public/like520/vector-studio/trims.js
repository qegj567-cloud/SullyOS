export const trimCatalog=[
  {kind:'hem-fold-1',color:'#393330',name:'裙摆褶皱1',depth:12,count:4},
  {kind:'scallop',color:'#ffe4bc',name:'圆瓣花边',depth:7,count:6},
  {kind:'lace',color:'#fff3df',name:'环形蕾丝',depth:7,count:6},
  {kind:'heart-lace',color:'#e88c96',name:'甜心花边',depth:8.5,count:5},
  {kind:'ruffle',color:'#ffdabf',name:'波浪荷叶边',depth:8,count:6},
  {kind:'pearl',color:'#fff4d8',name:'珍珠串饰',depth:3.2,count:7},
  {kind:'mini-bow',color:'#ba5368',name:'蝴蝶结排',depth:5.5,count:3},
  {kind:'star-trim',color:'#e3ab56',name:'星芒串饰',depth:4.6,count:5},
  {kind:'accordion',color:'#dba68e',name:'风琴褶线',depth:20,count:4},
  {kind:'band',color:'#a55869',name:'包边带',depth:3,count:1},
  {kind:'buttons',color:'#d39a50',name:'扣子排',depth:3,count:3},
  {kind:'button',color:'#d39a50',name:'圆扣',depth:3,count:1},
  {kind:'flower-daisy',color:'#ffcf69',name:'小雏菊',depth:8,count:1},
  {kind:'flower-plum',color:'#ed899e',name:'五瓣梅',depth:7,count:1},
  {kind:'flower-hydrangea',color:'#9d9ae6',name:'绣球花',depth:8,count:1},
];
export const trimInsideDefault='#dcae96';
export const trimColor=kind=>trimCatalog.find(t=>t.kind===kind)?.color || '#fff0da';
export const trimName=kind=>trimCatalog.find(t=>t.kind===kind)?.name || '辅料';
export function readTrims(value){
  if(!Array.isArray(value))return [];
  const seen=new Set();
  return value.slice(0,128).flatMap(item=>{
    if(!item || !/^trim-[1-9]\d{0,5}$/.test(item.id) || seen.has(item.id) || !trimCatalog.some(t=>t.kind===item.kind) || !/^(01|02|cloth-\d+(?:-copy-[1-9]\d*)?):[\w-]+$/.test(item.host))return [];
    const count=item.kind==='button'?1:2;
    if(!Array.isArray(item.points) || item.points.length!==count || !item.points.every(p=>Array.isArray(p) && p.length===2 && p.every(v=>Number.isFinite(v) && Math.abs(v)<=10000)))return [];
    seen.add(item.id);
    const mount=Array.isArray(item.mount) && item.mount.length===6 && item.mount.every(v=>Number.isFinite(v) && Math.abs(v)<=10000) && Math.abs(item.mount[0]*item.mount[3]-item.mount[1]*item.mount[2])>1e-8?item.mount:undefined;
    return [{id:item.id,kind:item.kind,host:item.host,points:item.points.map(p=>[...p]),...(mount?{mount:[...mount]}:{}),...(typeof item.flip==='boolean'?{flip:item.flip}:{}),...(/^trim-[1-9]\d{0,5}$/.test(item.peer)?{peer:item.peer}:{})}];
  });
}
export const trimAnchors=(part,edit={})=>edit.trimPoints?.length===part.trim.points.length?edit.trimPoints:part.trim.points;
export function trimControl(part,edit={}){
  if(edit.trimControl)return edit.trimControl;
  const [a,b=a]=trimAnchors(part,edit),bend=(edit.trimBend || 0)/100*(part.trim.flip?-1:1);
  return [(a[0]+b[0])/2-(b[1]-a[1])*bend,(a[1]+b[1])/2+(b[0]-a[0])*bend];
}
export function trimBounds(item){
  const preset=trimCatalog.find(p=>p.kind===item.kind),pad=preset.depth+2;
  return [Math.min(...item.points.map(p=>p[0]))-pad,Math.min(...item.points.map(p=>p[1]))-pad,Math.max(...item.points.map(p=>p[0]))+pad,Math.max(...item.points.map(p=>p[1]))+pad];
}
export function trimGuide(part,edit={}){
  const points=trimAnchors(part,edit),a=points[0],b=points[1] || a;
  const c=trimControl(part,edit),flip=part.trim.flip?-1:1;
  return (u,v=0)=>{
    const tx=2*((1-u)*(c[0]-a[0])+u*(b[0]-c[0])),ty=2*((1-u)*(c[1]-a[1])+u*(b[1]-c[1])),span=Math.hypot(tx,ty)||1;
    return [(1-u)**2*a[0]+2*u*(1-u)*c[0]+u*u*b[0]-ty/span*v*flip,(1-u)**2*a[1]+2*u*(1-u)*c[1]+u*u*b[1]+tx/span*v*flip];
  };
}
const polygon=points=>'M'+points.map(p=>p.join(',')).join('L')+'Z';
const circle=(x,y,r)=>`M${x-r},${y}a${r},${r} 0 1,0 ${2*r},0a${r},${r} 0 1,0 ${-2*r},0Z`;
export function hemFoldPaths(part,edit={}){
  const count=edit.trimCount ?? 4,depth=edit.trimDepth ?? 12,at=trimGuide(part,edit),span=count*68+34;
  const p=(i,x,y)=>at((i*68+x)/span,y/40*depth).join(',');
  let line=`M${p(0,34,38)}`,inside='';
  for(let i=0;i<count;i++){
    // The return curls left, then the front edge sweeps into the next fold.
    // Shared endpoints make the repeated line continuous, without mirrored lobes.
    const back=`C${p(i,22,38)} ${p(i,0,32)} ${p(i,0,20)}C${p(i,0,6)} ${p(i,18,4)} ${p(i,34,12)}`;
    line+=back+`C${p(i,53,20)} ${p(i,81,42)} ${p(i,102,38)}`;
    inside+=`M${p(i,34,38)}`+back+`L${p(i,34,38)}Z`;
  }
  return {line,inside};
}
function flowers(part,edit,center){
  const preset=trimCatalog.find(t=>t.kind===part.trim.kind),r=edit.trimDepth ?? preset.depth;
  const n=edit.trimCount ?? preset.count,at=trimGuide(part,edit);
  const daisy=preset.kind==='flower-daisy',plum=preset.kind==='flower-plum',petals=daisy?8:plum?5:4;
  return Array.from({length:n},(_,i)=>{
    const u=(i+.5)/n,[cx,cy]=at(u);
    if(center)return circle(cx,cy,r*(daisy?.32:plum?.23:.18));
    // Only the centres follow the guide. Each blossom keeps its proportions
    // even along a tightly curved collar or when the anchors coincide.
    const a=at(u-.001),b=at(u+.001);
    const angle=Math.atan2(b[1]-a[1],b[0]-a[0])+(part.trim.flip?Math.PI:0)+(petals===4?.6:0);
    return Array.from({length:petals},(_,j)=>{
      const t=angle+j*2*Math.PI/petals,c=Math.cos(t)*r,s=Math.sin(t)*r;
      const p=(x,y)=>[+(cx+c*x+s*y).toFixed(3),+(cy+s*x-c*y).toFixed(3)].join(',');
      if(daisy)return `M${p(0,0)}C${p(-.31,.46)} ${p(-.32,1)} ${p(0,1)}C${p(.32,1)} ${p(.31,.46)} ${p(0,0)}Z`;
      if(plum)return `M${p(0,0)}C${p(-.5,.27)} ${p(-.56,1)} ${p(0,1)}C${p(.56,1)} ${p(.5,.27)} ${p(0,0)}Z`;
      return `M${p(0,0)}C${p(-.48,.26)} ${p(-.64,1)} ${p(-.15,.98)}L${p(0,.87)}L${p(.15,.98)}C${p(.64,1)} ${p(.48,.26)} ${p(0,0)}Z`;
    }).join('');
  }).join('');
}
export function flowerCenter(part,edit={}){
  const fill=part.trim.kind==='flower-daisy'?'#b76836':part.trim.kind==='flower-plum'?'#fff4d4':'#e2fcff';
  return {d:flowers(part,edit,true),fill,'pointer-events':'none'};
}
export function trimInk(part,edit={},color=trimColor(part.trim.kind)){
  if(part.trim.kind.startsWith('flower-'))return {fill:color,'data-flower':part.trim.kind};
  return part.trim.kind==='hem-fold-1'?{fill:'none',stroke:color,'stroke-width':edit.trimStroke ?? .8,'stroke-linecap':'round','stroke-linejoin':'round'}:{fill:color,'fill-rule':'evenodd'};
}
export function trimPath(part,edit={}){
  if(part.trim.kind.startsWith('flower-'))return flowers(part,edit,false);
  if(part.trim.kind==='hem-fold-1')return hemFoldPaths(part,edit).line;
  const preset=trimCatalog.find(p=>p.kind===part.trim.kind),depth=edit.trimDepth ?? preset.depth,count=edit.trimCount ?? preset.count,at=trimGuide(part,edit);
  if(preset.kind==='button' || preset.kind==='buttons'){
    const n=preset.kind==='button'?1:count;
    return Array.from({length:n},(_,i)=>{
      const [x,y]=at(n===1?0:i/(n-1));
      return circle(x,y,depth)+circle(x-depth*.3,y,depth*.13)+circle(x+depth*.3,y,depth*.13);
    }).join('');
  }
  if(preset.kind==='pearl'){
    const n=Math.max(1,count);
    return Array.from({length:n},(_,i)=>{
      const [x,y]=at(n===1?.5:i/(n-1));
      return circle(x,y,depth)+circle(x-depth*.28,y-depth*.28,depth*.22);
    }).join('');
  }
  if(preset.kind==='mini-bow'){
    const n=Math.max(1,count);
    return Array.from({length:n},(_,i)=>{
      const u=n===1?.5:(i+.5)/n,s=depth,w=.16/Math.max(2,n);
      const p=(du,dv)=>at(u+du*w,dv*s).join(',');
      return `M${p(0,0)}C${p(-.9,-.85)} ${p(-1.5,-.45)} ${p(-1.35,.25)}C${p(-1.2,.85)} ${p(-.5,.75)} ${p(0,.22)}`
        +`L${p(-.55,1.25)}L${p(-.18,1.15)}L${p(0,.45)}L${p(.18,1.15)}L${p(.55,1.25)}L${p(0,.22)}`
        +`C${p(.5,.75)} ${p(1.2,.85)} ${p(1.35,.25)}C${p(1.5,-.45)} ${p(.9,-.85)} ${p(0,0)}Z`;
    }).join('');
  }
  if(preset.kind==='star-trim'){
    const n=Math.max(1,count);
    return Array.from({length:n},(_,i)=>{
      const [cx,cy]=at(n===1?.5:(i+.5)/n),pts=[];
      for(let k=0;k<10;k++){
        const a=-Math.PI/2+k*Math.PI/5,r=k%2?depth*.45:depth;
        pts.push([cx+Math.cos(a)*r,cy+Math.sin(a)*r]);
      }
      return polygon(pts);
    }).join('');
  }
  if(preset.kind==='accordion')return Array.from({length:count},(_,i)=>{
    const u=(i+.5)/count,half=.009;
    return polygon([at(u-half,0),at(u+half,0),at(u+half,depth),at(u-half,depth)]);
  }).join('');
  const c=trimControl(part,edit);
  let d=`M${at(0)}Q${c} ${at(1)}L${at(1,depth*(preset.kind==='band'?1:.3))}`;
  if(preset.kind==='ruffle'){
    let r=`M${at(0)}Q${c} ${at(1)}L${at(1,depth*.55)}`;
    const steps=count*2;
    for(let i=steps-1;i>=0;i--){
      const u1=(i+1)/steps,u0=i/steps,um=(i+.5)/steps;
      const vPeak=i%2?depth*.32:depth*1.05,vEnd=i%2?depth*.68:depth*.55;
      r+=`C${at(u1-.18/steps,vPeak)} ${at(um+.12/steps,vPeak)} ${at(um,vPeak)}`;
      r+=`C${at(um-.12/steps,vPeak)} ${at(u0+.18/steps,vEnd)} ${at(u0,i===0?depth*.55:vEnd)}`;
    }
    return r+'Z';
  }
  if(preset.kind==='band'){
    // A few cubic spans follow the offset of the quadratic guide.
    const points=Array.from({length:9},(_,i)=>at(1-i/8,depth));
    for(let i=0;i<points.length-1;i++){
      const a=points[i],b=points[i+1],prev=points[Math.max(0,i-1)],next=points[Math.min(points.length-1,i+2)];
      d+=`C${a.map((v,k)=>v+(b[k]-prev[k])/6)} ${b.map((v,k)=>v-(next[k]-a[k])/6)} ${b}`;
    }
  }else for(let i=count-1;i>=0;i--){
    const mid=(i+.5)/count,k=.18/count;
    d+=`C${at((i+1)/count-k,depth*.696)} ${at(mid+k,depth)} ${at(mid,depth)}`;
    d+=`C${at(mid-k,depth)} ${at(i/count+k,depth*.696)} ${at(i/count,depth*.3)}`;
  }
  d+='Z';
  if(preset.kind==='lace' || preset.kind==='heart-lace')for(let i=0;i<count;i++){
    const u=(i+.5)/count,v=depth*.56,rx=.24/count,ry=depth*.22,k=.55228475;
    if(preset.kind==='heart-lace'){
      d+=`M${at(u,v+ry*1.15)}C${at(u-rx*1.15,v+ry*.35)} ${at(u-rx*1.2,v-ry*.85)} ${at(u,v-ry*.25)}`;
      d+=`C${at(u+rx*1.2,v-ry*.85)} ${at(u+rx*1.15,v+ry*.35)} ${at(u,v+ry*1.15)}Z`;
    }else{
      d+=`M${at(u+rx,v)}C${at(u+rx,v+ry*k)} ${at(u+rx*k,v+ry)} ${at(u,v+ry)}`;
      d+=`C${at(u-rx*k,v+ry)} ${at(u-rx,v+ry*k)} ${at(u-rx,v)}`;
      d+=`C${at(u-rx,v-ry*k)} ${at(u-rx*k,v-ry)} ${at(u,v-ry)}`;
      d+=`C${at(u+rx*k,v-ry)} ${at(u+rx,v-ry*k)} ${at(u+rx,v)}Z`;
    }
  }
  return d;
}
export function newTrim(kind,host,id){
  const [l,t,r,b]=host.bounds,cx=(l+r)/2;
  if(kind.startsWith('flower-'))return {id,kind,host:host.id,points:[[l+(r-l)*.2,t+(b-t)*.4],[r-(r-l)*.2,t+(b-t)*.4]]};
  if(kind==='hem-fold-1')return {id,kind,host:host.id,points:[[l+(r-l)*.08,(t+b)/2],[r-(r-l)*.08,(t+b)/2]]};
  if(kind==='button')return {id,kind,host:host.id,points:[[cx,t+(b-t)*.5]]};
  if(kind==='buttons')return {id,kind,host:host.id,points:[[cx,t+(b-t)*.4],[cx,t+(b-t)*.75]]};
  let points=[[l+(r-l)*.12,t+(b-t)*.3],[r-(r-l)*.12,t+(b-t)*.3]];
  if(kind!=='accordion'){
    // Start at a real cuff/hem edge instead of a line across its bounding box.
    const ring=host.rings[0],edge=ring.map((a,i)=>[a,ring[(i+1)%ring.length]])
      .filter(([a,b])=>Math.abs(a[0]-b[0])>(r-l)*.25)
      .sort((a,b)=>(b[0][1]+b[1][1])-(a[0][1]+a[1][1]))[0];
    if(edge){
      const [a,c]=[...edge].sort((a,b)=>a[0]-b[0]);
      points=[a.map((v,k)=>v+(c[k]-v)*.04),a.map((v,k)=>v+(c[k]-v)*.96)];
    }else points=[[l+(r-l)*.12,b],[r-(r-l)*.12,b]];
  }
  return {id,kind,host:host.id,points};
}
