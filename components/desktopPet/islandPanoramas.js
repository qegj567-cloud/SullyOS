import {expose} from './postcardLight';
import {inks,rect} from './postcardInk';
import {east} from './eastPostcards';
import {west} from './westPostcards';
import {north} from './northPostcards';
import {south} from './southPostcards';
import {views} from './postcardScenery';

// [scene, centre x, floor y, portrait height] in the 540 × 420 illustration.
const stops = {...east,...west,...north,...south,...views};

export function islandPanorama(id,uid){
  const [paint]=stops[id];
  const palette=inks(uid);
  const c=colors[id];
  if(c){
    palette.c=c;
    palette.sky=rect(0,0,540,420,palette.ink('sky',[c[0],c[1],c[2]]));
  }
  const scene=paint(palette);
  return expose(id,{...scene,defs:palette.defs},uid);
}

export function landscapeSlots(card,dual,special) {
  const slots=dual ? card.poseDual : [{...card.slotSingle,...card.poseSingle}];
  if(special || card.id==='localhost_onsen')return slots;
  const [,cx,floor,height]=stops[card.id];
  const h=dual ? height*.94 : height;
  const w=h*348/424;
  return slots.map((slot,i)=>{
    const foot=cx+(dual ? (i-.5)*w*.97 : 0);
    return {...slot,x:foot-w/2,y:floor-h,w,h,shadowX:foot,shadowY:floor};
  });
}

// Sky, horizon, far bank, middle distance, foreground, and silhouette.
// Colour stays local to the scene. Only the final projection is monochrome.
const colors={
 localhost_onsen:['#235558','#fff7cd','#c9e9ce','#749b89','#235e5a','#0b232b'],
 async_station:['#332458','#fa978a','#ffce90','#c26961','#622b4f','#200f2a'],
 cliff_404:['#163666','#cdf9ff','#91cddd','#3e8bb1','#12395e','#081930'],
 binary_maple:['#832137','#ffca73','#ffc27a','#b44032','#6b1c2c','#240e1b'],
 gc_teahouse:['#103849','#bcf5cd','#7fbca5','#aab76b','#515926','#182312'],
 cdn_torii:['#0b0710','#fffbdd','#ff9c71','#e03f33','#893138','#140914'],
 sleep_aurora:['#030a21','#48898b','#abe1ce','#447d9d','#132d50','#040b20'],
 utf8_alley:['#2e0a25','#ff874b','#ff996d','#aa3e3b','#5d1932','#180922'],

 fifo_pier:['#227074','#fffdcb','#bcf3db','#4bb1ae','#145561','#061f30'],
 udp_post:['#453757','#ffddcb','#e0b8c4','#a8799d','#604565','#180f24'],
 redirect_ferry:['#252954','#9cdcef','#72a2cf','#c36f4c','#8c3440','#260e21'],
 stack_mill:['#243963','#ffc0a6','#f0c779','#b47937','#633322','#2b131b'],
 recursive_glass:['#124c4b','#f8ffe9','#b2ebc3','#5db290','#12504c','#051f27'],
 null_garden:['#6e415d','#ffe2d9','#fbc1bc','#b4617d','#66304c','#200f24'],
 breakpoint_lift:['#213f67','#faffff','#d0e5f6','#92b6d6','#294978','#0b1731'],
 diff_ice:['#104863','#e5ffff','#b7f2f1','#6fbec6','#185978','#052035'],
 bisect_dome:['#08091d','#9b7aca','#baa1d4','#745094','#322956','#08061d'],
 teapot_418:['#3a3268','#d2abd2','#ffc1b1','#b06043','#662332','#240e1a'],
 rubber_duck:['#327980','#fff3bf','#ffedb7','#6eada4','#235960','#0b2832'],
 cron_laundry:['#100b32','#9575c2','#9e83ba','#60498b','#2c2355','#07071c'],

 echo_grotto:['#092433','#a9f9ef','#74c9c7','#407989','#173c4d','#06121f'],
 semaphore_reef:['#504988','#ffcabc','#c3b3d9','#7977ae','#414075','#141327'],
 slowlog_trail:['#205337','#f2f7a9','#d5ef93','#7ba555','#346947','#092822'],
 mutex_hammock:['#151332','#8085d2','#dfb4da','#c47636','#763828','#240f17'],
 coldboot_nursery:['#143834','#fff9c3','#d4e7a1','#8cad76','#365e4a','#0c2325'],
 timezone_inn:['#11234a','#f0fbff','#c4e8f8','#5986b7','#26476c','#08132f'],
 pixel_marsh:['#050b1b','#284d7b','#87b1d6','#315a86','#0c2140','#020711'],
 last_commit:['#ffffff','#ffffff','#e5e5e5','#9e9e9e','#454545','#050505'],
};
