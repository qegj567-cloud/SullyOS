import {svg} from '../geometry.js';

const tau=Math.PI*2;
const smooth=v=>v*v*(3-2*v);
const path=(d,fill,attrs)=>svg('path',{d,fill,...attrs});

// Draw once per performance. The palm is the local origin, so tilting the
// microphone never opens a gap between the fingers and the handle.
function microphone(){
  const g=svg('g',{'data-song-mic':'',stroke:'none'});
  g.append(
    path('M-13 -37H13L10 29Q10 36 0 36T-10 29Z','#7453a1'),
    svg('rect',{x:-11,y:24,width:22,height:6,rx:3,fill:'#ffcf54'}),
    svg('rect',{x:-23,y:-78,width:46,height:49,rx:22,fill:'#9a86ce'}),
    svg('rect',{x:-24,y:-57,width:48,height:8,rx:4,fill:'#ff92bb'}),
    path('M0 -42L4 -34L13 -33L6 -27L8 -18L0 -23L-8 -18L-6 -27L-13 -33L-4 -34Z','#ffcf54'),
  );
  return g;
}

function musicInk(i){
  const g=svg('g',{'data-song-note':'',fill:['#ff88ad','#74daca','#ffd068'][i],
    stroke:'#513b58','stroke-width':4,'paint-order':'stroke','stroke-linejoin':'round'});
  g.append(path(i===2?'M0 -15Q2 -2 12 0Q2 2 0 15Q-2 2 -12 0Q-2 -2 0 -15Z':
    'M3 -23L17 -19L18 -12L8 -15V1C7 10 -9 11 -9 4Q-9 -3 3 -3Z','inherit'));
  return g;
}

export function concert(read,L,docked){
  const mic=microphone(),notes=[0,1,2].map(musicInk);
  const edge=L.chin[1]+86;
  return elapsed=>{
    const {beat,time,vowel,text,lift,line,progress}=read();
    const enter=smooth(Math.min(1,elapsed/.42));
    const singing=Boolean(text),up=smooth(lift)*enter;
    const sway=Math.sin(beat*Math.PI/2),nod=Math.cos(beat*tau);
    const accent=singing ? Math.sin(Math.PI*progress)**2 : 0;
    const reach=accent*(line%3===0 ? 1 : .24);
    const tilt=5*Math.sin((beat-.23)*Math.PI/2)+3*reach;
    const angle=39*up-11+tilt*.64;
    // The head lags the planted hips. Both wrists use the solved chin, so
    // the same score fits the two different arm lengths and shoe heights.
    const pose={
      plant:true,shadow:!docked,lean:sway*(3+1.6*up),head:tilt,
      headY:2.6*nod-4*accent,fringe:2*Math.sin((beat-.16)*tau),
      gaze:[-sway*4,-3*reach],
      eyes:reach>.72?'happy':time%3.79<.115?'soft':'open',
      mouth:vowel>.74?'mouth_02':vowel>.24?'mouth_05':'mouth_04',
      jaw:vowel>.24 ? .54+.5*vowel : undefined,
      restMouth:!singing && vowel<=.24,
      grip({chin:[x,y]}){
        const mx=x+74-18*up+4*sway,my=y+Math.min(docked?53:80,43+32*(1-up))+2*nod;
        mic.setAttribute('transform','translate('+mx+' '+my+') rotate('+(-angle)+')');
        return [[x-57-30*reach+6*sway,y+48-61*reach+6*nod],[mx,my]];
      },
      midProps:()=>[mic],
      props:({lm})=>{
        notes.forEach((note,i)=>{
          const u=(beat/4+i/3)%1,side=i===1?1:-1;
          const x=lm.chin[0]+side*(111+31*u+10*Math.sin(tau*u));
          const y=lm.chin[1]-25-u*107;
          note.setAttribute('transform','translate('+x+' '+y+') rotate('+(side*(16-30*u))+') scale('+(1.16+.1*nod)+')');
          note.setAttribute('opacity',String(Math.sin(Math.PI*u)*enter*(singing?1:.68)));
        });
        return notes;
      },
    };
    if(docked){pose.edge=edge;pose.clip={y:edge};}
    return pose;
  };
}
