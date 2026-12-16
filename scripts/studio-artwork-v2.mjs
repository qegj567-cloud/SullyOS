// pnpm exec node scripts/studio-artwork-v2.mjs <2048px layered PSD> [--write]
// The drawing template includes raster copies of every original vector. Keep
// the original SVG whenever the differences are confined to antialiased edges.
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {initializeCanvas,readPsd} from 'ag-psd';
import {sampleRings} from '../public/like520/vector-studio/curves.js';
import {figurePath} from '../public/like520/vector-studio/figure.js';
import {sullyHair} from '../public/like520/vector-studio/sullyParts.js';

const root=new URL('../public/like520/vector-studio/',import.meta.url);
const json=name=>JSON.parse(readFileSync(new URL(name,root),'utf8'));
const head=json('figureShapes.json').bodies['01'].find(p=>p.key==='head');
const parts={...json('shapes.json'),...sullyHair};
for(const [name,item] of Object.entries(json('wardrobeHair.json')))parts[name]=item.shapes;

// The export pads 472 units by 20 horizontally, 32 vertically, then renders
// at 4x. Hair also uses figure.js's headPose for mounting onto segmented bodies.
const [l,t,r,b]=head.bounds;
const bodyToPixel=([x,y])=>[80+4*x,128+4*y];
const hairToPixel=([x,y])=>bodyToPixel([l+(x-76)*(r-l)/324,t+(y-88)*(b-t)/241]);
const pixelToBody=([x,y])=>[(x-80)/4,(y-128)/4];
const pixelToHair=([x,y])=>[76+((x-80)/4-l)*324/(r-l),88+((y-128)/4-t)*241/(b-t)];
const round=v=>+v.toFixed(3);
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const area=ring=>Math.abs(ring.reduce((s,[x,y],i)=>{
  const [u,v]=ring[(i+1)%ring.length];return s+x*v-y*u;
},0))/2;

// Compare the filled interior, including holes. Ignore a subpixel fringe
// proportional to the contour length, not the asset area.
function changes(layer,d,project){
  const {left,top,imageData:{width,height,data}}=layer;
  const rows=Array.from({length:2048},()=>[]);
  let perimeter=0;
  for(const ring of sampleRings(d)){
    const pts=ring.map(project);
    for(let i=0;i<pts.length;i++){
      const a=pts[i],b=pts[(i+1)%pts.length];
      perimeter+=distance(a,b);
      const start=Math.ceil(Math.min(a[1],b[1])-.5),end=Math.ceil(Math.max(a[1],b[1])-.5);
      for(let y=Math.max(0,start);y<Math.min(2048,end);y++){
        rows[y].push(Math.round(a[0]+(y+.5-a[1])*(b[0]-a[0])/(b[1]-a[1])));
      }
    }
  }
  let delta=0,union=0;
  const row=new Uint8Array(2048);
  for(let y=0;y<2048;y++){
    const xs=rows[y].sort((a,b)=>a-b);
    if(!xs.length && (y<top || y>=top+height))continue;
    row.fill(0);
    for(let i=0;i<xs.length;i+=2)row.fill(1,Math.max(0,xs[i]),Math.max(0,xs[i+1]));
    for(let x=0;x<2048;x++){
      const ink=x>=left && x<left+width && y>=top && y<top+height && data[4*((y-top)*width+x-left)+3]>=128;
      if(ink || row[x])union++;
      if(ink!==!!row[x])delta++;
    }
  }
  return {delta,overlap:union?1-delta/union:1,changed:delta>Math.max(12,.17*perimeter)};
}

// Walk the transparent/opaque boundary and interpolate the 50% alpha
// crossing of each edge. The extra transparent border closes cropped tips.
function contours({left,top,imageData:{width:w,height:h,data}}){
  const alpha=(x,y)=>x<0||y<0||x>=w||y>=h?0:data[4*(x+w*y)+3];
  const vertices=new Map(),edges=new Map();
  function edge(a,b){
    edges.set(a,[...edges.get(a)||[],b]);
    edges.set(b,[...edges.get(b)||[],a]);
  }
  for(let y=-1;y<h;y++)for(let x=-1;x<w;x++){
    const a=alpha(x,y),b=alpha(x+1,y),c=alpha(x+1,y+1),d=alpha(x,y+1);
    const code=(a>>7)+2*(b>>7)+4*(c>>7)+8*(d>>7);
    if(!code||code===15)continue;
    const key=2*((y+1)*(w+2)+x+1),crossings=[];
    const mark=(id,dx,dy)=>{
      if(!vertices.has(id))vertices.set(id,[left+x+.5+dx,top+y+.5+dy]);
      crossings.push(id);
    };
    if((a^b)&128)mark(key,(127.5-a)/(b-a),0);
    if((b^c)&128)mark(key+3,1,(127.5-b)/(c-b));
    if((d^c)&128)mark(key+2*(w+2),(127.5-d)/(c-d),1);
    if((a^d)&128)mark(key+1,0,(127.5-a)/(d-a));
    if(crossings.length===4 && code===5)crossings.unshift(crossings.pop());
    edge(crossings[0],crossings[1]);
    if(crossings.length===4)edge(crossings[2],crossings[3]);
  }
  const result=[];
  while(edges.size){
    let id=edges.keys().next().value;
    const ring=[];
    while(edges.has(id)){
      ring.push(vertices.get(id));
      const [a,b]=edges.get(id);edges.delete(id);
      id=edges.has(a)?a:b;
    }
    if(ring.length>=16 && area(ring)>12)result.push(ring);
  }
  return result.sort((a,b)=>area(b)-area(a));
}

const direction=(a,b)=>{
  const length=distance(a,b)||1;
  return [(b[0]-a[0])/length,(b[1]-a[1])/length];
};
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const offset=(origin,unit,d)=>origin.map((v,i)=>v+d*unit[i]);

// Chord-length least-squares cubic fit. Split at the greatest error while
// keeping both halves tangent-continuous except at intentional corners.
function fit(pts,u,v,tolerance,out){
  const start=pts[0],last=pts.length-1,end=pts[last],s=[0];
  for(let i=1;i<=last;i++)s.push(s[i-1]+distance(pts[i-1],pts[i]));
  const length=s[last];
  if(length<.001)return;
  let aa=0,ab=0,bb=0,ax=0,bx=0;
  const samples=pts.map((point,i)=>{
    const t=s[i]/length,c=1-t,a=3*c*c*t,b=3*c*t*t;
    const residual=point.map((p,j)=>p-(c*c*c+a)*start[j]-(t*t*t+b)*end[j]);
    aa+=a*a;bb+=b*b;ab+=a*b*dot(u,v);
    ax+=a*dot(residual,u);bx+=b*dot(residual,v);
    return [residual,a,b];
  });
  const determinant=aa*bb-ab*ab;
  const clamp=n=>n>.01*length && n<length?n:length/3;
  const x=clamp((ax*bb-bx*ab)/determinant),y=clamp((bx*aa-ax*ab)/determinant);
  let max=0,split=0;
  for(let i=1;i<last;i++){
    const [r,a,b]=samples[i],err=Math.hypot(...r.map((q,j)=>q-a*x*u[j]-b*y*v[j]));
    if(err>max){max=err;split=i;}
  }
  if(max>tolerance && last>4){
    split=Math.min(last-2,Math.max(2,split));
    const side=Math.min(5,split,last-split);
    const tangent=direction(pts[split-side],pts[split+side]);
    fit(pts.slice(0,split+1),u,tangent.map(a=>-a),tolerance,out);
    fit(pts.slice(split),tangent,v,tolerance,out);
  }else out.push([start,offset(start,u,x),offset(end,v,y),end]);
}

function smoothPath(raw,transform,tolerance){
  const n=raw.length,wrap=i=>(i+n)%n,at=i=>raw[wrap(i)];
  // Protect the pointed tips while suppressing pixel-scale jitter elsewhere.
  const span=Math.min(10,Math.floor(n/8));
  const score=raw.map((p,i)=>dot(direction(at(i-span),p),direction(p,at(i+span))));
  const corners=new Set();
  for(const i of score.map((_,i)=>i).sort((a,b)=>score[a]-score[b])){
    if(score[i]>.6)break;
    if(![...corners].some(j=>Math.min(Math.abs(i-j),n-Math.abs(i-j))<span))corners.add(i);
  }
  const smooth=raw.map((p,i)=>corners.has(i)?p:p.map((_,k)=>{
    let sum=0,weight=0;
    for(let j=-4;j<=4;j++){
      const w=5-Math.abs(j);sum+=w*at(i+j)[k];weight+=w;
    }
    return sum/weight;
  }));
  const cuts=[...corners].sort((a,b)=>a-b);
  if(!cuts.length)cuts.push(0);
  if(cuts.length===1)cuts.push(cuts[0]+Math.floor(n/2));
  cuts.push(cuts[0]+n);
  const spans=[],point=i=>smooth[wrap(i)];
  for(let i=1;i<cuts.length;i++){
    const a=cuts[i-1],b=cuts[i],side=Math.min(6,Math.floor((b-a)/2));
    const u=direction(point(corners.has(wrap(a))?a:a-side),point(a+side));
    const v=direction(point(corners.has(wrap(b))?b:b+side),point(b-side));
    fit(Array.from({length:b-a+1},(_,j)=>point(a+j)),u,v,tolerance,spans);
  }
  const xy=p=>transform(p).map(round).join(',');
  return 'M'+xy(spans[0][0])+spans.map(s=>'C'+s.slice(1).map(xy).join(' ')).join('')+'Z';
}

export {contours,smoothPath,pixelToHair,pixelToBody,changes,hairToPixel,bodyToPixel};

export function convertStudioArtwork(bytes){
  initializeCanvas(()=>{throw Error('Expected an RGBA layer');},
    (width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)}));
  const psd=readPsd(bytes,{useImageData:true,skipCompositeImageData:true,skipThumbnail:true});
  if(psd.width!==2048 || psd.height!==2048 || psd.bitsPerChannel!==8)throw Error('需要 2048 × 2048 的 8 位分层画稿');
  const paths={head:null,hair:{}},report=[],seen=new Set();
  function visit(layer,style){
    if(layer.children){
      const id=layer.name.match(/(?:fronthair|earhair|back[12])_[a-z0-9]+/i)?.[0];
      for(const child of layer.children)visit(child,id || style);
      return;
    }
    const key=layer.name.match(/·\s*([a-zA-Z0-9-]+)/)?.[1];
    const isHead=!style && key==='head';
    if(!style && !isHead)return;
    const label=isHead?'head':style+'.'+key;
    if(seen.has(label))throw Error('重复图层 '+label);
    const part=isHead?head:parts[style]?.find(p=>p.key===key);
    if(!part || !layer.imageData)throw Error('请核对图层 '+layer.name+' / '+label);
    seen.add(label);
    const original=isHead?figurePath(part,{}):part.path;
    const project=isHead?bodyToPixel:hairToPixel;
    const comparison=changes(layer,original,project);
    if(!comparison.changed)return;
    const outlines=contours(layer);
    if(!outlines.length || isHead && outlines.length!==1)throw Error('请核对轮廓 '+label);
    const path=outlines.map(ring=>smoothPath(ring,isHead?pixelToBody:pixelToHair,isHead?1.8:1.25)).join('');
    const fit=changes(layer,path,project);
    if(fit.overlap<.94)throw Error('请手工核对 '+label+' 拟合结果 '+fit.overlap.toFixed(4));
    if(isHead)paths.head=path;
    else{
      const pts=sampleRings(path).flat(),xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
      const bounds=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)].map(round);
      (paths.hair[style]??={})[key]={path,bounds};
    }
    report.push({label,original:comparison.overlap.toFixed(4),fitted:fit.overlap.toFixed(4),curves:path.split('C').length-1});
  }
  for(const group of psd.children)visit(group);
  if(!seen.has('head') || seen.size<2)throw Error('未找到带有分片编号的头部和发型');
  return {paths,report,checked:seen.size};
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(!process.argv[2])throw Error('缺少分层 PSD 路径');
  const {paths,report,checked}=convertStudioArtwork(readFileSync(process.argv[2]));
  console.log('已核对',checked,'层，改动',report.length,'层');
  if(report.length)console.table(report);
  if(report.length && process.argv.includes('--write')){
    const source='// Generated by scripts/studio-artwork-v2.mjs. Omit layers identical to the catalog.\n'
      +'export const studioPaths='+JSON.stringify(paths)+';\n';
    writeFileSync(new URL('studioArtworkV2.paths.js',root),source);
  }
}
