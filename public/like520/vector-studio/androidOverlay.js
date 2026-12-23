// Entry point of DesktopPetPlayer's isolated, offline document. The native
// window owns translation and cropping. All articulation runs on this display.
import {mountVectorPet} from './petRuntime.js';

const actor=document.createElement('div');
const figure=document.createElement('div');
const vector=document.createElement('div');
const host=document.createElement('div');
actor.style.cssText='position:absolute;inset:0';
figure.className='pet-figure';
figure.style.cssText='position:absolute;inset:6.6176470588%'; // 36-unit bleed on a 544-unit board
vector.className='pet-vector';
host.style.cssText=vector.style.cssText='width:100%;height:100%';
vector.append(host);
figure.append(vector);
actor.append(figure);
document.body.append(actor);
const style=document.createElement('style');
style.textContent='svg{display:block;overflow:visible}';
document.head.append(style);

let player, timer, last;
let units=544,frameTop=-36,bleed=36;
function fail(){document.title='failed';}
window.addEventListener('error',fail);
window.addEventListener('unhandledrejection',fail);
window.pausePet=()=>{
  clearTimeout(timer);
  last=null;
  if(player)player.play('idle');
  for(const animation of document.getAnimations())animation.pause();
};
window.playPet=(cue,action,edge,dir,x,y)=>{
  clearTimeout(timer);
  const left=edge===-1, right=edge===1, bottom=edge===2;
  const side=left || right;
  actor.className='pet-at'+(side?' peek':'')+(action==='lift'?' dragging':'');
  // Native pointer coordinates and step distances use the original 544 board.
  actor.dataset.petGrip=[(x+36)*units/544-bleed,(y+36)*units/544+frameTop].join(',');
  actor.toggleAttribute('data-peeking',action!=='idle');
  if(bottom)actor.dataset.ledge='bottom';else delete actor.dataset.ledge;
  const motion=side?'peek':bottom?(action==='doze'?'dock:doze':action==='hideTap'?'dock:tableTap':'hideChat'):
    ({happy:'touch',land:'release',walk:'travel'})[action] || action;
  // A settings change can adjust the native crop without restarting idle.
  if(last==='idle' && motion==='idle')return;
  last=motion;
  const done=(stride=0)=>{document.title='done:'+cue+':'+stride;};
  const started=player.play(motion,right?-1:dir,dx=>done(dx*472*544/units),()=>done());
  // wearFeedback has its own finite animation and no rig completion callback.
  const effectMs=({dizzy:1080,pout:800,sigh:900})[motion];
  if(effectMs && started===undefined){timer=setTimeout(done,effectMs);return;}
  if(started!==true){fail();return;}
  const root=host.querySelector('svg');
  if(!root?.dataset.puppet){fail();return;}
  if(side){
    // Align the compact player's edgeX (236 +/- 32) to the window edge.
    root.setAttribute('viewBox',[right?268-bleed-472:204+bleed,0,472,472].join(' '));
  }else if(bottom || action==='doze'){
    const edgeY=Number(root.dataset.ledge)*472;
    root.setAttribute('viewBox',[0,edgeY-units*244/256-frameTop,472,472].join(' '));
  }else if(motion==='study'){
    root.setAttribute('viewBox',[0,Number(root.dataset.ledge)*472-units*.75-frameTop,472,472].join(' '));
  }else if(motion==='hang'){
    const box=root.viewBox.baseVal;
    root.setAttribute('viewBox',[box.x,box.y-frameTop,472,472].join(' '));
  }
  if((side || bottom) && action!=='idle' && !motion.startsWith('dock:'))timer=setTimeout(done,2550);
};

async function start(){
  const look=await (await fetch('./look.json',{cache:'no-store'})).json();
  if(look.overlayFrame){
    ({units,top:frameTop}=look.overlayFrame);
    bleed=(units-472)/2;
    // Keep the player's pivots in 472-unit space. The outer square matches
    // the PNGs whose ink bounds drive the native window and touch region.
    figure.style.inset=[-frameTop,bleed,units+frameTop-472].map(v=>v/units*100+'%').join(' ');
  }
  player=await mountVectorPet(host,look);
  window.playPet(0,'idle',0,1,0,0);
  if(document.title!=='failed')requestAnimationFrame(()=>requestAnimationFrame(()=>{document.title='ready';}));
}
start().catch(fail);
