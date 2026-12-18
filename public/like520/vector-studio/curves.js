// Catalog paths use absolute M, L, C and closed rings. Keep the cubic controls
// through editing and export. Only landmark measurement needs sampled points.
const mix = (a,b,t) => [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
const distance = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]);
const xy = p => p.map(v=>Number(v.toFixed(3))).join(',');
export function rings(path) {
  return (path.match(/M[^Z]+/g) || []).map(ring => {
    const spans=[];
    let start, last;
    for (const [,command,coords] of ring.matchAll(/([MLCQ])([^MLCQ]+)/g)) {
      const points=coords.trim().split(/\s+/).map(pair=>pair.split(',').map(Number));
      if (command==='M') start=last=points.shift();
      if (command==='C') {
        spans.push([last,...points]); last=points[2];
      } else if(command==='Q'){
        const [control,end]=points;
        spans.push([last,mix(last,control,2/3),mix(end,control,2/3),end]);last=end;
      } else for (const p of points) {
        spans.push([last,mix(last,p,1/3),mix(last,p,2/3),p]); last=p;
      }
    }
    if (distance(last,start)>.001) spans.push([last,mix(last,start,1/3),mix(last,start,2/3),start]);
    return spans;
  });
}
export function split([a,b,c,d],t) {
  const ab=mix(a,b,t), bc=mix(b,c,t), cd=mix(c,d,t);
  const left=mix(ab,bc,t),right=mix(bc,cd,t),point=mix(left,right,t);
  return [[a,ab,left,point],[point,right,cd,d]];
}
export function sampleRings(path) {
  return rings(path).map(spans => {
    const points=[spans[0][0]];
    function sample(span) {
      const [a,b,c,d]=span;
      if (distance(b,mix(a,d,1/3))<.09 && distance(c,mix(a,d,2/3))<.09) points.push(d);
      else split(span,.5).forEach(sample);
    }
    spans.forEach(sample);
    return points;
  });
}
export function warpPath(path, warp) {
  // Transform endpoint tangents along with anchors. Split only where a cubic
  // cannot follow the nonlinear deformation to subpixel accuracy.
  function handle(anchor,ctrl) {
    const epsilon=.0001, p=warp(anchor), q=warp(mix(anchor,ctrl,epsilon));
    return p.map((v,i)=>v+(q[i]-v)/epsilon);
  }
  function segment(span,depth) {
    const [a,b,c,d]=span;
    const fit=[warp(a),handle(a,b),handle(d,c),warp(d)];
    if (depth<8 && [.25,.5,.75].some(t=>distance(warp(split(span,t)[0][3]),split(fit,t)[0][3])>.055)) {
      return split(span,.5).map(s=>segment(s,depth+1)).join('');
    }
    return 'C'+fit.slice(1).map(xy).join(' ');
  }
  return rings(path).map(spans=>'M'+xy(warp(spans[0][0]))+spans.map(s=>segment(s,0)).join('')+'Z').join('');
}
export function smoothEdge(points) {
  let path='M'+xy(points[0]);
  for (let i=1;i<points.length;i++) {
    const a=points[i-1], b=points[i], prev=points[Math.max(0,i-2)], next=points[Math.min(points.length-1,i+1)];
    const control1=a.map((v,k)=>v+(b[k]-prev[k])/6);
    const control2=b.map((v,k)=>v-(next[k]-a[k])/6);
    path+='C'+[control1,control2,b].map(xy).join(' ');
  }
  return path;
}

// Follow the actual lower silhouette, including turned-back lash tips. Split at
// horizontal-coordinate extrema so each cubic has a single y at a given x.
function increasingSpans(span){
  const [p,q,r,s]=span.map(point=>point[0]);
  const a=-p+3*q-3*r+s,b=2*(p-2*q+r),c=q-p,disc=b*b-4*a*c;
  const roots=Math.abs(a)<1e-9 ? (Math.abs(b)>1e-9?[-c/b]:[])
    : disc>0?[(-b-Math.sqrt(disc))/(2*a),(-b+Math.sqrt(disc))/(2*a)]:[];
  let start=0,remaining=span;
  const pieces=[];
  for(const t of roots.filter(t=>t>0 && t<1).sort((a,b)=>a-b)){
    const [left,right]=split(remaining,(t-start)/(1-start));
    pieces.push(left);remaining=right;start=t;
  }
  pieces.push(remaining);
  return pieces.map(s=>s[0][0]>s[3][0]?s.reverse():s).filter(s=>s[3][0]-s[0][0]>1e-8);
}
function cubicAxis(span,i,t){
  const u=1-t;
  return u*u*u*span[0][i]+3*u*u*t*span[1][i]+3*u*t*t*span[2][i]+t*t*t*span[3][i];
}
function atX(span,x){
  if(x<=span[0][0])return 0;
  if(x>=span[3][0])return 1;
  let lo=0,hi=1;
  for(let i=0;i<24;i++){
    const mid=(lo+hi)/2;
    if(cubicAxis(span,0,mid)<x)lo=mid;else hi=mid;
  }
  return (lo+hi)/2;
}
export function belowOutline(path,matrix,depth){
  const transform=([x,y])=>[matrix.a*x+matrix.c*y,matrix.b*x+matrix.d*y];
  const spans=rings(path).flatMap(ring=>ring.flatMap(span=>increasingSpans(span.map(transform))));
  const xs=[...new Set(spans.flatMap(s=>[s[0][0],s[3][0]]))].sort((a,b)=>a-b);
  const runs=[];
  for(let i=1;i<xs.length;i++){
    const l=xs[i-1],r=xs[i],mid=(l+r)/2;
    let winner=null,lowest=-Infinity;
    for(const span of spans){
      if(mid<span[0][0] || mid>span[3][0])continue;
      const y=cubicAxis(span,1,atX(span,mid));
      if(y>lowest){winner=span;lowest=y;}
    }
    if(!winner)continue;
    const last=runs.at(-1);
    if(last?.span===winner && last.r===l)last.r=r;
    else runs.push({span:winner,l,r});
  }
  const floor=Math.ceil(Math.max(...spans.flat(1).map(p=>p[1])))+depth;
  let d='',startX,endX;
  for(const {span,l,r} of runs){
    const a=atX(span,l),b=atX(span,r);
    const tail=a?split(span,a)[1]:span;
    const segment=b<1?split(tail,(b-a)/(1-a))[0]:tail;
    if(endX!==l){
      if(d)d+='V'+floor+'H'+startX+'Z';
      d+='M'+xy(segment[0]);startX=l;
    }else d+='L'+xy(segment[0]);
    d+='C'+segment.slice(1).map(xy).join(' ');endX=r;
  }
  return d?d+'V'+floor+'H'+startX+'Z':'';
}
