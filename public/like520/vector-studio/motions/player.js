import {svg} from '../geometry.js';
import {mountPuppet} from './rig.js';
import {poses,resolve,sit,touch,idleGlance} from './poses.js';
import {acts} from './acts.js';
import {ensembles,ensembleStage} from './ensemble.js';
import {concert} from './sing.js';

const alias={step:'walkStride',pet:'pat',release:'land',eat:'snack',happy:'jump',sleepy:'doze',tilt:'think',observe:'peek'};
const seconds={idle:6.4,jump:1.3,land:1.8,stretch:3.2,hang:5.4};
// Pose curves are authored in seconds. Shorten playback without cutting off
// the follow-through. Keep the walking stride and held rest cycles intact.
const playSeconds={wave:2.25,point:1.9,think:2.45,hideChat:2.85,lieBubble:2.9,
  study:3.1,hang:4.2,peek:2.55,lift:3,land:1.02,pat:2.55,snack:2.8,stretch:2.35,jump:1.1};
const daily=poses.map(p=>{
  const authored=p.duration || seconds[p.id] || 4;
  const duration=playSeconds[p.id] ?? authored;
  // The landing is settled by 0.81s, so just trim its long still tail.
  const rate=p.id==='land'?1:authored/duration;
  return {...p,duration,at:(t,L,dir,edgeX)=>p.at(t*rate,L,dir,edgeX)};
});
// Props already use a normalized clock. Leave quick beats (taps, swipes)
// readable and give the object a little more hang time than the hands.
const shows=acts.map(p=>p.duration<=3.2?p:{...p,duration:Math.round(p.duration*7)/10});
export const catalogue=[...daily,...shows,...ensembles].map(p=>({id:p.id,label:p.name,count:p.count||1,duration:p.duration}));
const single=new Map([...daily,...shows,touch,sit].map(p=>[p.id,p]));

// Only observe loops that can pause without losing an end/stride callback.
function watchPlayback(preview,change){
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let visible=true,disposed=false;
  function schedule(){
    if(!disposed)change(visible && !document.hidden,reduced.matches);
  }
  const observer=preview && typeof IntersectionObserver==='function'
    ? new IntersectionObserver(entries=>{
        const next=entries[entries.length-1].isIntersecting;
        if(next!==visible){visible=next;schedule();}
      })
    : null;
  schedule();
  observer?.observe(preview);
  document.addEventListener('visibilitychange',schedule);
  reduced.addEventListener('change',schedule);
  return ()=>{
    disposed=true;observer?.disconnect();
    document.removeEventListener('visibilitychange',schedule);
    reduced.removeEventListener('change',schedule);
  };
}

function timeline(draw,period,once,done,preview,minFrameMs=32){
  let timer=0,stillTimer=0,last=null,elapsed=0;
  function schedule(visible,reduced){
    cancelAnimationFrame(timer);clearTimeout(stillTimer);last=null;
    if(!visible)return;
    if(reduced){draw(period*.42);if(once)stillTimer=setTimeout(done,period*1000);return;}
    if(minFrameMs<32)last=performance.now();
    timer=requestAnimationFrame(tick);
  }
  function tick(now){
    if(last===null)last=now;
    if(now-last>=minFrameMs){
      elapsed+=Math.min((now-last)/1000,.1);last=now;
      if(once && elapsed>=period){done?.();return;}
      draw(elapsed%period);
    }
    timer=requestAnimationFrame(tick);
  }
  draw(0);
  const unwatch=watchPlayback(preview,schedule);
  return ()=>{unwatch();cancelAnimationFrame(timer);clearTimeout(stillTimer);};
}

// The rail and side poses are painted inside a clipped SVG. When changing
// rigs, carry the last painted transform on the vector wrapper, separate
// from both the actor's pointer offset and the lift's swinging host.
function leaveDock(host,L,pose){
  const vector=host.closest('.pet-vector');
  if(!vector?.animate)return;
  const edge=pose.screenEdge;
  const origin=edge?[L.hip[0],edge.pivot]:L.neck;
  const transformOrigin=origin.map(n=>n/472*100+'%').join(' ');
  const transform=`translate(${(pose.x||0)/472*100}%, ${(pose.y||0)/472*100}%) rotate(${edge?.tilt||pose.head||0}deg)`;
  // Match the travel area's pull-out, including on a scaled phone.
  const timing={duration:135,easing:'ease-out'};
  const slide=vector.animate([{transform,transformOrigin},{transform:'none',transformOrigin}],timing);
  // The stage itself clips the sides. Hold the bottom cut on the stationary
  // parent as the body rises, leaving room for hair and hats above the canvas.
  const clip=!edge && vector.closest('.pet-figure')?.animate?.([
    {clipPath:`inset(-100% -100% ${(1-pose.edge/472)*100}% -100%)`},
    {clipPath:'inset(-100% -100% 0% -100%)'},
  ],timing);
  return ()=>{slide.cancel();if(clip)clip.cancel();};
}

// Move the HTML host on the compositor, independently of the outer pointer
// transform. Only the occasional gesture needs a new articulated SVG pose.
function floatingLoop(host,L,lift,draw,actor,cancelExit){
  const dragging=lift && actor.classList.contains('dragging');
  const pivot=lift?L.crown:[L.hip[0],L.ground];
  const origin=pivot.map(n=>n/472*100+'%').join(' ');
  const frames=Array.from({length:25},(_,i)=>{
    const angle=i*Math.PI/12;
    const tilt=(lift?7:.8)*Math.sin(angle);
    const breath=lift?1:1-.008*Math.sin(2*angle);
    return {transform:`rotate(${tilt}deg) scaleY(${breath})`};
  });
  // Apply a complete standing or lifted pose before any partial updates,
  // including when first mounted in a background tab.
  draw(0,true);
  const animation=host.animate(frames,{duration:lift?1050:6400,iterations:Infinity});
  host.style.transformOrigin=origin;
  // Stagger the three companions' glances and blinks, never the pointer.
  const delay=lift?0:(Number(actor.dataset.index)||0)*2100;
  let timer;
  function sample(){
    const ms=animation.currentTime || 0;
    if(lift){
      // The original 1.4s swing plays at 4/3 speed. Keep the trailing arms,
      // kicks and sweat in phase, without redrawing the rotation on every bone.
      draw(ms/1000,true);
      timer=setTimeout(sample,80);
    }else{
      const t=(ms-delay)%6400;
      if(t>=0)draw(t/1000,true);
      // Glance at 22–55% of the cycle. Blinks start at 2.08s and 5.28s.
      const next=t<1408?1408:t<3520?t+50:t<5280?5280:t<5410?5410:6400;
      timer=setTimeout(sample,Math.max(16,next-t));
    }
  }
  const unwatch=watchPlayback(host,(visible,reduced)=>{
    clearTimeout(timer);
    if(!visible || reduced){
      cancelExit();
      animation.pause();
      if(reduced){animation.currentTime=0;if(!dragging)draw(0,true);}
      return;
    }
    animation.play();
    // During a live drag the compositor can swing one painted pose. Keep
    // the articulated hand, foot and sweat updates for motion previews.
    if(dragging)return;
    if(animation.currentTime)sample();
    else timer=setTimeout(sample,lift?80:delay+1408);
  });
  return ()=>{
    const tilt=dragging?7*Math.sin(2*Math.PI*(animation.currentTime||0)/1050):0;
    unwatch();clearTimeout(timer);animation.cancel();host.style.removeProperty('transform-origin');
    return tilt;
  };
}

// A pet that started tucked has no articulated rig yet. Only build it
// speculatively after a tap, off the live tree and in idle time.
function prepareLift(model,rigs,stopPeek){
  if(rigs.has(false) || typeof requestIdleCallback!=='function' || typeof cancelIdleCallback!=='function')return stopPeek;
  let job,retried=false;
  function prepare(deadline){
    if(document.hidden)return;
    // The tap often consumes most of its own frame. Try one more idle
    // slot before leaving assembly to the first lift.
    if(deadline.timeRemaining()<4){
      if(!retried){retried=true;job=requestIdleCallback(prepare);}
      return;
    }
    try{rigs.set(false,mountPuppet(document.createDocumentFragment(),model,false));}
    catch{/* Some engines require a mounted SVG for path measurements. */}
  }
  job=requestIdleCallback(prepare);
  return ()=>{cancelIdleCallback(job);stopPeek();};
}

export function singlePlayer(host,model,legacy){
  const rigs=new Map();
  let stop=()=>{},active=null,talking=false,previousLayers=[],lastPose=null;
  let dockPose,endExit;
  function cancelExit(){endExit?.();endExit=undefined;}
  function play(name,dir=1,onStride,onEnd,song){
    const swing=stop()||0;
    stop=()=>{};previousLayers.forEach(layer=>layer.remove());previousLayers=[];
    // A quick release can land before the 135ms pull-out finishes.
    if(name!=='release')cancelExit();
    const fromDock=dockPose;dockPose=undefined;
    const from=lastPose;lastPose=null;
    const dockShow=name.startsWith('dock:');
    if(dockShow)name=name.slice(5);
    const singing=name==='sing' && typeof song==='function';
    const p=single.get(singing?'idle':name==='travel'?'walkStride':name==='eatOther'?'snack':alias[name]||name);
    if(!p){
      active=null;
      host.replaceChildren(legacy.root);
      // A finite dress-up effect must return to the visibility-aware stage loop.
      legacy.play(name,dir,host.closest('.pet-scroll') ? ()=>play('idle') : undefined);
      return;
    }
    legacy.stop();
    const flat=Boolean(p.flat||p.build);
    let rig=rigs.get(flat);
    if(!rig){host.replaceChildren();rig=mountPuppet(host,model,flat);rigs.set(flat,rig);}
    else if(rig.root.parentNode!==host)host.replaceChildren(rig.root);
    const {root,L}=rig;active=root;root.dataset.motion=p.id;root.classList.toggle('pet-speaking',talking);
    // Anchors are in drawing units, independent of the selected size and outfit.
    root.dataset.ground=String(L.ground/472);
    delete root.dataset.ledge;
    if(singing){
      const actor=host.closest('.pet-at');
      const at=concert(song,L,actor?.dataset.ledge==='bottom');
      actor?.style.setProperty('--song-neck',(L.chin[1]+12)/472*100+'%');
      root.dataset.motion='sing';
      root.setAttribute('viewBox','0 0 472 472');
      root.removeAttribute('preserveAspectRatio');
      stop=timeline(t=>{
        const pose=at(t);
        if(pose.edge!=null && !root.dataset.ledge)root.dataset.ledge=String(pose.edge/472);
        rig.apply(pose);
      },86400,false,null,host);
      return true;
    }
    if(flat)for(const node of root.querySelectorAll('[data-hand-plane],[data-pillow]'))node.removeAttribute('opacity');
    const edge=L.chin[1]+(dockShow?34:38),x=L.hip[0];
    const bottom=p.id==='hideChat' && host.closest('.pet-at[data-ledge=bottom]');
    const dropping=name==='release' && host.closest('.pet-at');
    let draw,sample;
    if(p.build){
      root.dataset.ledge=String(.68);
      root.removeAttribute('preserveAspectRatio');
      const layer=before=>{const g=svg('g',{transform:'translate('+x+' '+edge+')'});root.insertBefore(g,before);previousLayers.push(g);return g;};
      const score=p.build({back:layer(root.querySelector('[data-standing-clip]')),mid:layer(root.querySelector('[data-hand-plane]')),front:layer(null),hideFace:model.project.hideFace===true || model.project.hiddenFeatures?.effects===true});
      const w=472;root.setAttribute('viewBox',[x-w/2,edge-w*.68,w,w].join(' '));
      sample=t=>{
        const pose=score(t/p.duration),cut=dockShow?0:pose.cut||0;
        const head=pose.head ?? Math.max(-7,Math.min(7,(pose.x || 0)*.28+(pose.right[1]-pose.left[1])*.05));
        return {...pose,head,edge:edge+cut,hands:[pose.right,pose.left].map(([px,py],i)=>[px-rig.palmOrigins[i][0],py-cut-rig.palmOrigins[i][1]])};
      };
      draw=t=>rig.apply(sample(t));
    }else{
      root.setAttribute('viewBox','0 0 472 472');
      // On the phone the compact actor is inset in the travel area.
      // In the viewer align the exact same clipping plane to the panel edge.
      const compact=p.id==='peek'&&host.closest('.pet-at.peek');
      const side=dir<0?-1:1;
      let edgeX=236-side*32;
      root.removeAttribute('preserveAspectRatio');
      if(p.id==='peek'){
        if(compact){
          const unit=Number(compact.dataset.canvas)/472;
          const travel=compact.closest('.pet-travel');
          const inset=travel?(side>0?travel.offsetLeft:travel.parentElement.clientWidth-travel.offsetLeft-travel.offsetWidth):0;
          const shift=Math.abs(parseFloat(compact.style.getPropertyValue('--side'))||0)/100;
          if(unit>0)edgeX=236-side*((.5-shift)*260+inset/unit);
        }else{
          root.setAttribute('viewBox',[edgeX-(side<0?472:0),-68,472,472].join(' '));
          root.setAttribute('preserveAspectRatio',side>0?'xMinYMid meet':'xMaxYMid meet');
        }
      }
      if(p.id==='hang'){
        const {feet}=rig.solve(p.at(0,L)).lm;
        root.setAttribute('viewBox',[x-236,feet[1]-14,472,472].join(' '));
      }
      draw=(t,floating=false)=>{
        if(floating && p.id==='idle'){
          const frame={plant:true,...idleGlance(t),mouth:model.project.mouthStyle,restMouth:true};
          if(lastPose)rig.glance(frame);else rig.apply(frame);
          lastPose=frame;
          return;
        }
        const frame=resolve(p===touch?touch.at(t,L,from):p.at(t,L,dir,edgeX),rig);
        if(floating && p.id==='lift')delete frame.root;
        if(dropping){
          // The standalone landing starts 58 drawing units in the air.
          // The pointer has already placed this pet. Carry its last swing
          // into a small rebound and keep the authored knee bend.
          frame.root.y*=Math.min(1,t*1.5);
          if(swing && t<.2){
            frame.root.rot=swing*(1-t/.2)**2;
            frame.root.pivot='crown';
          }
        }
        if(p===touch || p.id==='idle')lastPose=frame;
        if(bottom){
          const u=Math.min(1,t/2.55);
          const ease=Math.min(1,u*4,(1-u)*4);
          frame.y+=(frame.edge-L.head[1]-110)*(1-ease*ease*(3-2*ease));
        }
        if(frame.root)frame.root.sy=1;
        if(p.id==='idle'||p.id==='point'||((p.id==='touch'||p.id==='sit') && frame.restMouth)){frame.mouth=model.project.mouthStyle;frame.restMouth=true;}
        if(name==='eatOther'){delete frame.midProps;frame.mouth=frame.eyes==='happy'?'mouth_04':'mouth_05';}
        if(frame.edge!=null && !frame.screenEdge){
          const ledge=String(frame.edge/472);
          if(root.dataset.ledge!==ledge)root.dataset.ledge=ledge;
        }else delete root.dataset.ledge;
        rig.apply(frame);
        if(bottom || compact)dockPose=frame;
      };
    }
    if(dockShow && !sample)sample=t=>p.at(t,L);
    if(dockShow){
      // Keep the clip plane fixed at the rail. Only the puppet slides behind
      // it. Change props at the bottom of the dip, never in a standing pose.
      const rest=single.get('hideChat').at(0,L);
      rest.y+=rest.edge-L.head[1]-110;
      const hands=root.querySelector('[data-hand-plane]');
      const props=[...previousLayers,...root.querySelectorAll('[data-pillow]')];
      const down=.52,up=.62,lead=down+up,period=p.duration+2*lead;
      const ease=v=>{const k=Math.max(0,Math.min(1,v));return k*k*(3-2*k);};
      const hidden=rest.edge-L.head[1]+76;
      const edgeY=rest.edge;
      root.setAttribute('viewBox','0 0 472 472');
      root.dataset.ledge=String(edgeY/472);
      // A sleeping partner has a pillow. Align its original chin line
      // to the same rail as the other tabletop scenes.
      const poseOffset=p.build?0:edgeY-p.at(0,L).edge;
      function dockFrame(t){
        const near=Math.min(t,period-t);
        const playing=near>=down;
        const reveal=playing?ease((near-down)/up):1-ease(near/down);
        const progress=Math.min(p.duration-.001,Math.max(0,t-lead));
        const pose=playing?sample(progress):rest;
        const offset=playing?poseOffset:0;
        const frame={...pose,edge:edgeY,y:hidden+((pose.y||0)+offset-hidden)*reveal};
        if(frame.pillowY!=null)frame.pillowY+=offset+36*(1-reveal);
        hands.setAttribute('opacity',String(reveal));
        for(const g of props)g.setAttribute('opacity',String(playing?reveal:0));
        rig.apply(frame);
        dockPose=frame;
      }
      const finish=()=>{
        dockFrame(period);
        if(onEnd)onEnd();else play('hideChat');
      };
      stop=timeline(dockFrame,period,true,finish,null,16);
      return true;
    }

    if(name==='travel'){
      const stride=t=>{
        const frame=p.at(t,L);
        if(dir<0){
          frame.root.x=-frame.root.x;
          const {legL,legR}=frame.footsteps;
          frame.footsteps={legL:[-legR[0],legR[1]],legR:[-legL[0],legL[1]]};
          frame.lean=-frame.lean;frame.head=-frame.head;
          frame.gaze=[-frame.gaze[0],frame.gaze[1]];
          [frame.armL,frame.armR]=[frame.armR,frame.armL];
        }
        rig.apply(frame);
      };
      stop=timeline(stride,p.duration/2,true,()=>{
        const end=p.at(p.duration/2-.001,L).root.x;
        // Hold this last frame until React commits the new anchor AND idle pose.
        if(onStride)onStride(dir*end/472);
        else play('idle');
      });
    }else{
      // The lineup's "observe" button borrows the side peek for one turn.
      // Keep its offscreen pause, but don't keep redrawing after the reveal.
      const lineupPeek=name==='observe' && !!host.closest('.pet-tide-actor');
      const held=host.hasAttribute('data-motion-loop') ||
        (!lineupPeek && ['idle','lift','peek','hideChat','study','hang'].includes(p.id));
      // Only the persistent app figures share floating idle playback. Keep
      // gallery previews and other app motions on their authored timeline.
      const actor=host.closest(p.id==='idle'?'.pet-at,.pet-tide-actor,.pet-care-figure':'.pet-at');
      const preview=(held || lineupPeek) && (host.closest('.pet-scroll') || (p.id==='idle' && actor)) ? host : null;
      const docked=bottom || (p.id==='peek' && host.closest('.pet-at.peek'));
      // A short flick may go straight from the tucked pose to landing.
      if(fromDock && (p.id==='lift' || dropping) && !matchMedia('(prefers-reduced-motion: reduce)').matches){
        endExit=leaveDock(host,L,fromDock);
      }
      if(actor && (p.id==='idle'||p.id==='lift') && typeof host.animate==='function'){
        stop=floatingLoop(host,L,p.id==='lift',draw,actor,cancelExit);
      }else if(docked){
        // Rest without a timer. A tap explicitly replays one peek, then
        // returns to the same tucked pose even under reduced motion.
        if(docked.hasAttribute('data-peeking')){
          const stopPeek=timeline(draw,bottom?2.55:p.duration,true,()=>draw(0));
          stop=prepareLift(model,rigs,stopPeek);
        }else draw(0);
      }else{
        // Keep hand transitions fluid without raising the idle frame rate.
        const minFrameMs=p===touch?8:['wave','jump','stretch','land','snack','point','think'].includes(p.id)?16:32;
        stop=timeline(draw,p.duration,!held,onEnd || (()=>play('idle')),preview,minFrameMs);
      }
    }
    return true;
  }
  return {play(name,dir,onStride,onEnd,song){
      try{return play(name,dir,onStride,onEnd,song);}
      catch{
        stop();cancelExit();active=null;rigs.clear();host.replaceChildren(legacy.root);
        legacy.play(name,dir);return false;
      }
    },setTalking(value){talking=value;active?.classList.toggle('pet-speaking',value);legacy.setTalking(value);},
    setExpression:legacy.setExpression,dispose(){stop();cancelExit();rigs.clear();legacy.dispose();host.replaceChildren();}};
}

// A full-length portrait needs planted feet instead of the ensemble's tabletop crop.
// Share a clock so the second figure answers the first even after suspending the tab.
function yearPhotoPair(host,models){
  const cast=models.map(model=>{
    const slot=document.createElement('span');
    host.append(slot);
    const rig=mountPuppet(slot,model,false);
    rig.root.setAttribute('viewBox','0 '+(rig.L.ground-442)+' 472 472');
    return rig;
  });
  const idle=single.get('idle');
  const ease=x=>{const u=Math.max(0,Math.min(1,x));return u*u*(3-2*u);};
  const stop=timeline(t=>{
    cast.forEach((rig,i)=>{
      const dir=i?-1:1, local=t-i*.43;
      const look=ease((local-.25)/.52)-ease((local-3.15)/.8);
      const lean=ease((local-.6)/.85)-ease((local-2.85)/.85);
      const smile=local>1.48 && local<2.78;
      const pose=idle.at(t+i*.43,rig.L);
      pose.lean=dir*(3.5*lean+.6*Math.sin(t*Math.PI/1.6));
      pose.head=dir*(6*lean+1.2*Math.sin(local*Math.PI/1.6));
      pose.gaze=[dir*7*look,-1.5*look];
      pose[i?'armL':'armR']=[9*lean,3*lean];
      if(smile)pose.eyes='happy';
      pose.restMouth=!smile;
      pose.mouth=smile?'mouth_02':models[i].project.mouthStyle;
      // Keep gestures in the standing rig so hair, sleeves and feet follow the pose.
      const wave=Math.sin(local*Math.PI*2);
      switch(host.dataset.gesture){
        case 'hello':
          pose.head+=dir*4*wave*look;
          pose[i?'armR':'armL']=[13*lean,8*lean];
          pose.headY-=6*lean;
          break;
        case 'chat': {
          const talking=(t<1.5 || (t>2.6 && t<3.5))!==!!i;
          pose.restMouth=!(talking && look>.5 && wave>-.25);
          pose.mouth='mouth_05';
          pose.headY+=(talking?2:6)*wave*look;
          pose.eyes='open';
          break;
        }
        case 'nod':
        case 'letter':
          pose.headY+=10*(1-wave)*lean;
          pose.gaze[1]=6*look;
          if(lean>.8)pose.eyes='soft';
          break;
        case 'sleep':
          pose.headY+=14*lean;
          if(lean>.52)pose.eyes='soft';
          pose.restMouth=true;
          break;
        case 'stars':
          pose.head=-dir*8*look;
          pose.gaze=[6*look,-7*look];
          pose.headY-=7*look;
          pose.eyes='open';
          break;
        case 'dance':
          pose.head=6*wave*look;
          pose.lean=5*wave*look;
          pose.headY+=7*Math.abs(wave)*look;
          pose.armL=[(7+6*wave)*look,6*look];
          pose.armR=[(7-6*wave)*look,6*look];
          break;
        case 'pose':
          pose.gaze=[0,0];
          pose[i?'armR':'armL']=[13*lean,9*lean];
          break;
      }
      rig.apply(pose);
    });
  },idle.duration,false,null,host);
  return ()=>{stop();host.replaceChildren();};
}

export function groupPlayer(host,models,id,onEnd){
  if(id==='yearPhoto' && models.length===2)return yearPhotoPair(host,models);
  const act=ensembles.find(p=>p.id===id && p.count===models.length);
  if(!act)throw Error('当前出勤人数与节目不符');
  const scene=ensembleStage(host,models);scene.set(act);
  const stop=timeline(t=>scene.draw(t/act.duration),act.duration,!host.hasAttribute('data-motion-loop'),onEnd);
  return ()=>{stop();host.replaceChildren();};
}
