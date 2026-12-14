// Interior samples are expressed along and across the chord between two editable
// anchors. Moving an anchor carries the small features in the outline.
export function drawnVertices(a,b,profile){
  const dx=b[0]-a[0],dy=b[1]-a[1];
  return [a,...profile.samples.map(([u,v])=>[a[0]+dx*u-dy*v,a[1]+dy*u+dx*v]),b];
}
export function drawnProfile(points){
  if(points.length<=2)return null;
  const a=points[0],b=points.at(-1),dx=b[0]-a[0],dy=b[1]-a[1],s=dx*dx+dy*dy;
  if(s<1e-10)return null;
  return {type:'drawn',samples:points.slice(1,-1).map(([x,y])=>[
    ((x-a[0])*dx+(y-a[1])*dy)/s,((y-a[1])*dx-(x-a[0])*dy)/s
  ])};
}
export function splitDrawnEdge(a,b,profile){
  const p=drawnVertices(a,b,profile);
  const lengths=p.slice(1).map(([x,y],i)=>Math.hypot(x-p[i][0],y-p[i][1]));
  let remaining=lengths.reduce((n,v)=>n+v,0)/2;
  for(let i=0;i<lengths.length;i++){
    if(remaining>lengths[i]){remaining-=lengths[i];continue;}
    const t=lengths[i]?remaining/lengths[i]:0;
    const middle=p[i].map((x,k)=>x+(p[i+1][k]-x)*t);
    return {middle,profiles:[drawnProfile([...p.slice(0,i+1),middle]),drawnProfile([middle,...p.slice(i+1)])]};
  }
  return {middle:a,profiles:[null,null]};
}
export function readDrawnEdge(p){
  if(p?.type!=='drawn' || !Array.isArray(p.samples) || p.samples.length>256 ||
    !p.samples.every(x=>Array.isArray(x) && x.length===2 && x.every(v=>Number.isFinite(v) && Math.abs(v)<=10000)))return null;
  return {type:'drawn',samples:p.samples.map(p=>[...p])};
}
export function mapDrawnProfiles(profiles,points,map){
  return profiles.map((profile,i)=>{
    if(profile?.type!=='drawn' || i>=points.length)return profile;
    const vertices=drawnVertices(points[i],points[(i+1)%points.length],profile);
    return drawnProfile(vertices.map(map));
  });
}

// The scanned lace and apron outlines have short stair steps between the
// editable anchors. Round only those samples. Keep the anchors interpolated
// exactly, and limit the tangent on both sides of a sharp fold.
export function tracedEdges(points,profiles){
  const ends=[],vertices=[];
  points.forEach((point,i)=>{
    const edge=profiles?.[i];
    if(edge?.type==='drawn')vertices.push(...drawnVertices(point,points[(i+1)%points.length],edge).slice(0,-1));
    else vertices.push(point);
    ends.push(vertices.length);
  });
  const n=vertices.length;
  const unit=([x,y],[u,v])=>{
    const length=Math.hypot(x-u,y-v);
    return [(u-x)/(length || 1),(v-y)/(length || 1),length];
  };
  const anchors=new Set(profiles?points:[points[0]]);
  const trace=vertices.map((p,i)=>{
    if(anchors.has(p))return p;
    const a=unit(p,vertices[(i+n-1)%n]),b=unit(p,vertices[(i+1)%n]);
    const amount=.18*Math.min(a[2],b[2],2);
    return p.map((v,k)=>Number((v+(a[k]+b[k])*amount).toFixed(4)));
  });
  const handles=trace.map((p,i)=>{
    const a=unit(trace[(i+n-1)%n],p),b=unit(p,trace[(i+1)%n]);
    const weight=a[0]*b[0]+a[1]*b[1]<.1?0:Math.min(a[2],b[2])*.165;
    return [1,-1].map(sign=>p.map((v,k)=>Number((v+sign*weight*(a[k]+b[k])).toFixed(4))));
  });
  let j=0;
  return ends.map(end=>{
    let commands='';
    for(;j<end;j++){
      const next=(j+1)%n;
      commands+='C'+handles[j][0]+' '+handles[next][1]+' '+trace[next];
    }
    return commands;
  });
}
