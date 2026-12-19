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
  actor.dataset.petGrip=x+','+y;
  actor.toggleAttribute('data-peeking',action!=='idle');
  if(bottom)actor.dataset.ledge='bottom';else delete actor.dataset.ledge;
  const motion=side?'peek':bottom?(action==='doze'?'dock:doze':'hideChat'):
    ({happy:'touch',land:'release',walk:'travel'})[action] || action;
  // A settings change can adjust the native crop without restarting idle.
  if(last==='idle' && motion==='idle')return;
  last=motion;
  const done=(stride=0)=>{document.title='done:'+cue+':'+stride;};
  const started=player.play(motion,right?-1:dir,dx=>done(dx*472),()=>done());
  // The in-app dizzy gesture uses wearFeedback, not the articulated rig.
  if(motion==='dizzy' && started!==false){timer=setTimeout(done,1080);return;}
  if(started!==true){fail();return;}
  const root=host.querySelector('svg');
  if(!root?.dataset.puppet){fail();return;}
  if(side){
    // Align the compact player's edgeX (236 +/- 32) to the window edge.
    root.setAttribute('viewBox',[right?268-36-472:204+36,0,472,472].join(' '));
  }else if(bottom){
    const edgeY=Number(root.dataset.ledge)*472;
    root.setAttribute('viewBox',[0,edgeY-544*244/256+36,472,472].join(' '));
  }else if(motion==='study'){
    root.setAttribute('viewBox',[0,Number(root.dataset.ledge)*472-372,472,472].join(' '));
  }else if(motion==='hang'){
    const box=root.viewBox.baseVal;
    root.setAttribute('viewBox',[box.x,box.y+36,472,472].join(' '));
  }
  if((side || bottom) && action!=='idle' && action!=='doze')timer=setTimeout(done,2550);
};

async function start(){
  const look=await (await fetch('./look.json',{cache:'no-store'})).json();
  player=await mountVectorPet(host,look);
  window.playPet(0,'idle',0,1,0,0);
  if(document.title!=='failed')requestAnimationFrame(()=>requestAnimationFrame(()=>{document.title='ready';}));
}
start().catch(fail);
