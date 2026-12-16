// Silhouettes for the island towns. The horizon runs along each drawing's y=0.
import {at,fade,line,oval,path,rect,repeat,ring,star} from './postcardInk';

const lamp='rgb(255,219,153)';
export function town(x,y,s,c,variant=0){
  // Keep the windows in a single path per house. The low row breaks up the roofline.
  return at(x,y,s,repeat(17,i=>{
    const j=(i*11+variant*5)%17,h=28+(j*j*13)%41;
    const roof=j%3===0 ? 'M-2 0L4-13H33L38 0Z' : 'M-4 0L15-20L24-12V-16H28V-7L39 0Z';
    const glints=repeat(6,k=>(k+2*j)%5<2?'M'+(6+k%3*9)+' '+(8+12*Math.floor(k/3))+'v6h3v-6Z':'');
    return at(i*34,-h,1,rect(0,-1,35,h+2,c)+path(roof,c)+fade(.46+j%3*.2,path(glints,lamp)));
  }));
}

// A domed hall flanked by stair towers and a long covered gallery.
export function citadel(x,y,s,c,trim){
  const turret=path('M-10 2V-99L-14-102V-110H-11L-1-151L10-110H14V-102L10-99V2Z',c)+
    line('M-1-160V-143M-15-108H15',c,2)+line('M-5-90V-78M0-90V-78M5-90V-78',trim,2);
  return at(x,y,s,rect(-118,-44,236,46,c)+rect(-55,-74,110,76,c)+
    path('M-47-75Q-47-112-8-123V-140H-12L0-165L12-140H8V-123Q47-112 47-75Z',c)+
    line('M-61-74H61M0-177V-159M-126-43H126',c,4)+
    at(-80,0,.83,turret)+at(77,0,.64,turret)+line('M-56-69H56M-47-40H47',trim,1.7)+
    repeat(7,i=>at(12*i-36,-62,1,path('M-3 13V2Q0-5 3 2V13Z',trim)))+
    fade(.65,repeat(13,i=>at(i*17-102,-29,1,path('M-4 21V1Q0-8 4 1V21Z',trim))))+star(0,-182,6,lamp));
}

// Cut stone steps, with reflective noses and a narrow balustrade.
export function flight(x,y,n,w,h,c,edge){
  return at(x,y,1,path('M0 0'+repeat(n,()=> 'h'+w+'v'+(-h))+'v36L0 36Z',c)+
    repeat(n,i=>at(i*w,-i*h,1,rect(0,0,w,1.9,edge)+rect(2,-24,2.5,24,c)+
      (i%5?'':rect(0,-31,6,31,c)+oval(3,-34,3,3,edge))))+
    line('M0 -24L'+(w*n)+' '+(-24-h*n),c,4)+line('M0 -26L'+(w*n)+' '+(-26-h*n),edge,1));
}

// A stained glass rosette. Rotate a pair of intersecting petals, leaving
// unpainted gaps for the sky, or illuminate the complete disc from behind.
export function roseWindow(x,y,r,lead,glass,edge){
  const petal='M0-18Q-33-55 0-91Q33-55 0-18Z';
  return at(x,y,r/100,oval(0,0,99,99,glass)+ring(0,0,100,lead,8)+ring(0,0,94,edge,1)+
    repeat(12,i=>at(0,0,1,fade(i%2?.23:.06,path(petal,edge))+line(petal+'M0-36V-91',lead,1.6)+
      ring(0,-73,8,lead,1.3)+path('M0-51L5-43L0-31L-5-43Z',edge),i*30))+
    ring(0,0,22,lead,4)+ring(0,0,18,edge,1.5)+star(0,0,14,edge));
}

export function meridian(x,y,s,c){
  return at(x,y,s,fade(.49,line('M-134-6L-76 27L-39-24L21-12L49 18L117-39M-39-24L-11-56',c,1.1)+
    line('M-155 28Q-10 99 150-16',c,.8))+
    star(-134,-6,6,c)+star(-76,27,10,c)+star(-39,-24,4,c)+star(-11,-56,6,c)+star(21,-12,5,c)+
    star(49,18,6,c)+star(117,-39,11,c)+ring(117,-39,16,c,.9));
}
