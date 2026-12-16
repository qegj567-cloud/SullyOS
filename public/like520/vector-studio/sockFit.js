import {rings,sampleRings,split} from './curves.js';
import {cutPath} from './basewear.js';
import {drawnProfile} from './drawnEdge.js';

const cubic=s=>'C'+s.slice(1).join(' ');
const length=s=>Math.hypot(s[0][0]-s[3][0],s[0][1]-s[3][1]);

// Group the full curves behind a small set of draggable landmarks. Keep
// the cubic controls until the user explicitly reshapes the outline.
function landmarks(spans,count){
  const lines=spans.slice();
  while(lines.length<count){
    const longest=lines.reduce((a,b)=>length(a)>length(b)?a:b);
    lines.splice(lines.indexOf(longest),1,...split(longest,.5));
  }
  const edges=[];
  let start=0,remaining=lines.reduce((n,s)=>n+length(s),0);
  for(let i=count;i>0;i--){
    let end=start,size=0;
    do{size+=length(lines[end++]);}while(end<=lines.length-i && (i===1 || size+length(lines[end])/2<remaining/i));
    edges.push(lines.slice(start,end));
    remaining-=size;start=end;
  }
  return edges;
}

function row(contour,y){
  const hits=[];
  for(let i=1;i<contour.length;i++){
    const [x1,y1]=contour[i-1],[x2,y2]=contour[i];
    if((y1<=y)!==(y2<=y))hits.push(x1+(x2-x1)*(y-y1)/(y2-y1));
  }
  return hits.length>=2?[Math.min(...hits),Math.max(...hits)]:null;
}

// Use the same shallow wrap for the opening and both edges of each stripe.
// Extend the ends past the silhouette so clipping never leaves a side seam.
const sag=width=>width*.078;
function band(contour,y,local){
  const [l,r]=row(contour,y) || [180,285],w=r-l;
  return Array.from({length:25},(_,i)=>{
    const t=(i-12)/9;
    return local([(l+r+t*w)/2,y+sag(w)*(1-Math.min(1,t*t))]);
  });
}

export function fitSock(template,details,anchor,register,local,registration,path){
  const {id,legPath}=details,loose=id==='cloth-20',ribbon=id==='cloth-67';
  const count=template.rings[0].length;
  const contour=sampleRings(legPath)[0];
  const cuff=register([0,Math.min(...template.rings[0].map(p=>p[1]))])[1];
  let spans,edges;
  if(loose){
    // The imported 27/25-point drawing contains the actual folded ankle.
    // Do not project its folds onto the bare foot.
    // 02 has narrower ankles. Scale the whole silhouette about the drawing
    // centre instead of squeezing individual folds into its tapered legs.
    const foldPoint=([x,y])=>{
      if(details.body==='01')return [x,y];
      const [X,Y]=register([x,y]);
      const widthAtFold=233.475+(x-233.475)*.8+(anchor==='legL'?-.7:.7);
      const t=Math.min(1,Math.max(0,(y-378)/32));
      return local([X+(widthAtFold-X)*t,Y]);
    };
    spans=rings(path(template.legacy))[0].map(s=>s.map(foldPoint));
    edges=landmarks(spans,count);
  }else{
    const clipped=cutPath(legPath,([,y])=>cuff-y);
    if(!clipped)return null;
    spans=rings(clipped)[0];
    if(spans.length<2)return null;
    const closing=spans.at(-1);
    // cutPath closes the two intersections with a straight return edge.
    if(Math.abs(closing[0][1]-cuff)<.01 && Math.abs(closing[3][1]-cuff)<.01){
      const rise=sag(Math.abs(closing[0][0]-closing[3][0]))*4/3;
      for(const p of closing.slice(1,3))p[1]+=rise;
    }
    spans=spans.map(s=>s.map(local));
    edges=[...landmarks(spans.slice(0,-1),count-1),[spans.at(-1)]];
  }
  const points=edges.map(e=>e[0][0]);
  // Reuse the same endpoint objects at each join. ringPath otherwise adds
  // an extra straight connector even when the two coordinates coincide.
  edges.forEach((edge,i)=>{edge.at(-1)[3]=points[(i+1)%points.length];});
  const edgeProfiles=edges.map(e=>drawnProfile(sampleRings('M'+e[0][0]+e.map(cubic).join('')+'Z')[0].slice(0,-1)));
  const all=spans.flat(),xs=all.map(p=>p[0]),ys=all.map(p=>p[1]);
  const regions=template.regions?.map(region=>{
    if(region.edge)return region;
    if(ribbon && region.key==='accent2'){
      // The bow belongs on top of the knit and can project beyond its edge.
      return {...region,raised:true,rings:region.rings.map(r=>r.map(registration.forward))};
    }
    const bands=region.rings.map(r=>{
      const ys=r.map(p=>register(p)[1]);
      const top=Math.min(...ys),bottom=Math.max(...ys);
      return [...band(contour,top-cuff<1?cuff-.5:top,local),...band(contour,bottom,local).reverse()];
    });
    return {...region,rings:bands,smooth:false,ringBends:undefined};
  });
  return {...template,smooth:false,bends:undefined,rings:[points],edgeProfiles,sockEdges:edges,
    sockLeg:anchor,regions,bounds:[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)],
    registration:{...registration,source:points.map(registration.reverse)}};
}
