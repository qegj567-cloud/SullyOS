import {rings,split} from './curves.js';
import {drawnProfile} from './drawnEdge.js';

// Keep cubic edges for display and local profiles for point edits.
function outline(path,place,mirror=false){
  let edges=rings(path)[0].map(span=>span.map(p=>place(p).map(n=>+n.toFixed(3))));
  if(mirror){
    edges=edges.reverse().map(span=>span.reverse());
    edges.push(edges.shift());
  }
  const points=edges.map(span=>span[0]);
  edges.forEach((span,i)=>{span[3]=points[(i+1)%points.length]});
  const edgeProfiles=edges.map(span=>drawnProfile(Array.from({length:17},(_,i)=>split(span,i/16)[0][3])));
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  return {rings:[points],curveEdges:edges.map(span=>[span]),edgeProfiles,
    bounds:[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]};
}

const shell='M190,1C223,1 272,15 299,37C351,80 392,126 413,174C418,186 413,229 410,247C399,306 323,379 217,427C163,454 120,449 70,405C20,366 1,312 1,250C1,191 22,131 55,87C72,65 93,49 112,36C120,22 163,1 190,1Z';
const inner='M68,407C15,340 1,170 69,120C80,90 94,90 101,76C113,52 164,20 206,34C269,55 268,154 321,216C348,248 379,255 421,279C384,372 221,480 130,455C102,447 79,421 68,407Z';
const fluff='M165,318C130,264 216,241 250,274C314,267 344,320 321,383C279,452 122,426 133,356C136,338 151,323 165,318Z';
function ear(right){
  const place=([x,y])=>[right?386.95-x*.272:80+x*.272,-39+y*.272];
  const region=(key,name,path)=>({key,name,curveD:path.replace(/(\d+),(\d+)/g,(_,x,y)=>place([+x,+y]).map(n=>+n.toFixed(3)).join(','))});
  return {key:right?'right':'left',name:right?'右鼠耳':'左鼠耳',anchor:'head',plane:'front',
    headAttach:true,hairLinked:true,earFade:true,color:'#aaaaaa',...outline(shell,place,right),
    regions:[region('accent1','内耳',inner),region('accent2','耳绒',fluff)]};
}

// The drawing uses four pixels per studio unit. Register both silhouettes
// to the head axis and mirror one ear so paired point edits stay symmetric.
const drooping='M420,0C443,0 462,21 462,43C462,60 450,63 440,94C409,186 412,248 397,359C383,466 348,595 285,696C245,760 199,799 134,799C75,799 0,767 0,709C0,657 59,599 106,528C149,463 179,393 209,299C243,193 286,97 339,46C369,18 400,0 420,0Z';
const upright='M58,0C128,0 198,83 221,175C226,195 231,210 231,229C193,234 174,247 162,269C158.5,275.5 155.75,278.75 152.75,278.875C149.75,279 146.5,276 142,270C124,245 94,206 54,166C17,129 0,109 0,66C0,25 16,0 58,0Z';
function rabbitEars(id,name,path,halfWidth,top,color,depth={plane:'front'}){
  const parts=[false,true].map(right=>{
    const place=([x,y])=>[233.475+(right?1:-1)*(halfWidth-x)/4,top+y/4];
    return {key:right?'right':'left',name:(right?'右':'左')+name,anchor:'head',...depth,
      headAttach:true,hairLinked:true,color,...outline(path,place,right)};
  });
  return {id,name,slot:'headwear',parts};
}

// The root remains tucked behind the waist as the end lifts. Smoothstep
// keeps both rounded ends tangent to the original silhouette.
const sweep='M0,44C0,18 10,0 28,0C43,0 44,14 48,31C58,74 83,108 109,151C151,220 209,243 295,243C356,243 451,225 496,189C536,157 564,106 577,56C581,41 599,43 598,57C586,199 486,299 314,309C207,315 111,281 61,216C22,165 0,90 0,44Z';
function bendTail(amount){
  return outline(sweep,([x,y])=>{
    const u=Math.max(0,Math.min(1,(x-110)/450));
    return [238+x*.26,268+y*.26-amount*.56*u*u*(3-2*u)];
  });
}
export const animalItems=[
  rabbitEars('cloth-266','垂兔耳',drooping,591.5,36.75,'#949494',{plane:'back',defaultLayer:0}),
  rabbitEars('cloth-267','短立兔耳',upright,296,-8.25,'#bcbcbc'),
  {id:'cloth-188',name:'绒绒鼠耳',slot:'headwear',parts:[ear(false),ear(true)]},
  {id:'cloth-189',name:'尖细弯尾',slot:'back',bendTail,parts:[{key:'whole',name:'尖细弯尾',
    anchor:'torso',plane:'back',color:'#aaaaaa',hairLinked:true,tailShape:true,...bendTail(0)}]},
];
