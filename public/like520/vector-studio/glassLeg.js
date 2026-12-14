import {svg} from './geometry.js';

// A fitted pair owns its colours and fill. Its silhouette always comes from the
// live leg, so there is no saved copy of the wearer's contour or skin colour.
export const legwearItems=[
  ['cloth-261','浮花琉璃','garden','#50c2cd','#fff8ef',56],
  ['cloth-262','雪莓苏打','water','#ee7798','#fff7d8',43],
  ['cloth-263','铃兰花房','flowers','#7ec2b5','#fffdf3',58],
  ['cloth-264','月白玻璃','clear','#8fa6ea','#ffe4ee',54]
].map(([id,name,mode,color,petal,level])=>({
  id,name,slot:'legwear',bodyFamily:'studio',
  parts:['left','right'].map((key,i)=>({
    key,name:(i?'右':'左')+'腿 · '+name,glassLeg:i?'legR':'legL',color,
    glass:{mode,level,petal,opacity:72},defaultLayer:38
  }))
}));
export const isLegwearPart=key=>legwearItems.some(item=>key.startsWith(item.id+':') || key.startsWith(item.id+'-copy-')) && /:(left|right)$/.test(key);
export function readGlass(value){
  const out={};
  if(['garden','water','flowers','clear'].includes(value?.mode))out.mode=value.mode;
  if(typeof value?.petal==='string' && /^#[a-f\d]{6}$/i.test(value.petal))out.petal=value.petal;
  for(const field of ['level','opacity'])if(Number.isFinite(value?.[field]))out[field]=Math.max(0,Math.min(100,Math.round(value[field])));
  return out;
}
export function glassStyle(part,edit){
  return {...part.glass,...edit?.glass,color:edit?.color || part.color};
}

function blossom(x,y,r,angle,fill){
  const flower=svg('g',{'data-glass-flower':'',transform:'translate('+x+' '+y+') rotate('+angle+') scale('+r+')',fill});
  for(let i=0;i<5;i++)flower.append(svg('path',{d:'M0 .05C-.22 -.12 -.59 -.74 -.23 -.96Q0 -1.05 .22 -.96C.58 -.76 .26 -.12 0 .05',transform:'rotate('+i*72+')'}));
  flower.append(svg('circle',{r:.235,fill:'#ffca69'}));
  return flower;
}
export function drawGlassLeg(node,d,part,edit){
  const {mode,color,opacity,level,petal}=glassStyle(part,edit);
  const points=part.rings[0],xx=points.map(p=>p[0]),yy=points.map(p=>p[1]);
  const l=Math.min(...xx),t=Math.min(...yy),w=Math.max(1,Math.max(...xx)-l),h=Math.max(1,Math.max(...yy)-t);
  const id='glass-'+part.id.replace(':','-'),clip=svg('clipPath',{id});
  clip.append(svg('path',{d,'clip-rule':'evenodd'}));
  node.dataset.glassLeg='true';
  node.dataset.legwear=part.id;
  // Preserve the editable hit area and the motion rig's measurement path.
  node.append(svg('path',{d,fill:'transparent','fill-rule':'evenodd'}),clip);
  const shell=svg('g',{'data-glass-shell':mode,'clip-path':'url(#'+id+')','pointer-events':'none',opacity:opacity/100});
  node.append(shell);
  shell.append(svg('path',{d,fill:color,opacity:mode==='clear'?.53:.37,'fill-rule':'evenodd'}));
  const right=part.key==='right';
  const x=k=>l+w*(right?1-k:k),y=k=>t+h*k;
  // The meniscus and its reflection are clipped against the real knee and ankle.
  if(level && (mode==='garden' || mode==='water')){
    const top=level===100?t-w:y(1-level/100),rise=Math.min(w*.1,h*level/200);
    const wave=(dy,flip)=>'M'+(l-w*.03)+' '+(top+dy)+'H'+l+'q'+[w*.25,flip*rise*2,w*.51,0]+'t'+[w*.51,0]+'H'+(l+w*1.03)+'V'+(y(1)+.5)+'H'+(l-w*.03)+'Z';
    shell.append(svg('path',{d:wave(0,1),fill:color,opacity:.86,'data-glass-water':level}),
      svg('path',{d:wave(-rise*.7,-1),fill:color,opacity:.39}),
      svg('ellipse',{cx:x(.69),cy:top-rise*.6,rx:w*.103,ry:w*.026,fill:'white',opacity:.93}));
    for(const [a,b,r] of [[.32,.84,.052],[.43,.91,.025],[.71,.7,.058],[.69,.3,.033],[.29,.16,.04]]){
      shell.append(svg('circle',{cx:x(a),cy:y(1-level/100*b),r:w*r,fill:'white',opacity:.84}));
    }
  }
  // Scale inset reflections about the leg to keep them inside a curved calf.
  for(const [a,b,s] of [[.36,.09,.045],[.65,-.12,.029]]){
    const cx=right?l+w*(1-a):l+w*a,dx=(right?-b:b)*w;
    shell.append(svg('path',{d,transform:'translate('+(cx*s+dx)+' '+h*.014+') scale('+(1-s)+' .985)',fill:'#ffffff',opacity:.14}));
  }
  const shine=(a,b,len,r)=>svg('rect',{x:x(a)-w*r/2,y:y(b),width:w*r,height:h*len,rx:w*r/2,fill:'white',opacity:.9,transform:'rotate('+(right?-3:3)+' '+x(a)+' '+y(b)+')'});
  shell.append(shine(.23,.36,.15,.065),shine(.22,.54,.035,.06),shine(.75,.77,.112,.046));
  if(mode==='flowers' || mode==='garden'){
    const radius=Math.min(w*.255,h*.069);
    shell.append(blossom(x(.6),y(.535),radius*.83,right?-8:9,petal),
      blossom(x(.37),y(.706),radius,23,petal),
      blossom(x(.59),y(.856),radius*.58,-11,petal));
    for(const [a,b,angle] of [[.38,.424,-28],[.68,.636,35],[.39,.81,-40]]){
      shell.append(svg('ellipse',{cx:x(a),cy:y(b),rx:radius*.18,ry:radius*.34,fill:petal,transform:'rotate('+angle+' '+x(a)+' '+y(b)+')'}));
    }
  }
}
