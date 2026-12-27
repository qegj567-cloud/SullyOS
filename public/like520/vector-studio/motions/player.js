import {svg} from '../geometry.js';
import {mountPuppet} from './rig.js';
import {poses,resolve,touch,waiting,idleGlance,approachPose,tuckAtRail} from './poses.js';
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
const single=new Map([...daily,...shows,touch].map(p=>[p.id,p]));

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

function timeline(draw,period,once,done,preview,minFrameMs=32,maxStep=.1){
  let timer=0,stillTimer=0,last=null,elapsed=0,finished=false;
  function finish(){
    finished=true;
    done?.();
  }
  function schedule(visible,reduced){
    cancelAnimationFrame(timer);clearTimeout(stillTimer);last=null;
    if(!visible || finished)return;
    if(reduced){draw(period*.42);if(once)stillTimer=setTimeout(finish,period*1000);return;}
    if(minFrameMs<32)last=performance.now();
    timer=requestAnimationFrame(tick);
  }
  function tick(now){
    if(last===null)last=now;
    if(now>last && now-last>=minFrameMs){
      elapsed+=Math.min((now-last)/1000,maxStep);last=now;
      if(once && elapsed>=period){finish();return;}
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
  const grip=dragging && actor.dataset.petGrip?.split(',').map(Number);
  const grabbed=grip?.length===2 && grip.every(Number.isFinite) ? grip : null;
  const pivot=lift?(grabbed || L.crown):[L.hip[0],L.ground];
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
  let timer,glanceFrame;
  function unschedule(){
    clearTimeout(timer);cancelAnimationFrame(glanceFrame);
  }
  function sample(){
    const ms=animation.currentTime || 0;
    if(lift){
      // The original 1.4s swing plays at 4/3 speed. Keep the hands,
      // kicks and sweat in phase, without redrawing the rotation on every bone.
      draw(ms/1000,true);
      glanceFrame=requestAnimationFrame(sample);
    }else{
      const t=(ms-delay)%6400;
      if(t>=0)draw(t/1000,true);
      // Only the moving head/eyes need a display clock. Wake for the other
      // blink but sleep between cues. Breathing stays on the compositor.
      if(t>=1408 && t<3520){
        glanceFrame=requestAnimationFrame(sample);
        return;
      }
      const next=t<1408?1408:t<5280?5280:t<5410?5410:6400;
      timer=setTimeout(sample,Math.max(16,next-t));
    }
  }
  const unwatch=watchPlayback(host,(visible,reduced)=>{
    unschedule();
    if(!visible || reduced){
      cancelExit();
      animation.pause();
      if(reduced){animation.currentTime=0;draw(0,true);}
      return;
    }
    animation.play();
    if(animation.currentTime)sample();
    else if(lift)glanceFrame=requestAnimationFrame(sample);
    else timer=setTimeout(sample,delay+1408);
  });
  return ()=>{
    const tilt=dragging?7*Math.sin(2*Math.PI*(animation.currentTime||0)/1050):0;
    unwatch();unschedule();animation.cancel();host.style.removeProperty('transform-origin');
    return tilt ? {tilt,pivot:grabbed || 'crown'} : 0;
  };
}

// A pet that started tucked has no articulated rig yet. Prepare off the
// live tree after a tap, or during a quiet frame in chat before a drag.
function prepareDrag(model,rigs,stopPeek,onReady){
  const flat=false;
  if(rigs.has(flat) || typeof requestIdleCallback!=='function' || typeof cancelIdleCallback!=='function')return stopPeek;
  let job,retried=false;
  function prepare(deadline){
    if(document.hidden || rigs.has(flat))return;
    // The tap often consumes most of its own frame. Try one more idle
    // slot before leaving assembly to the first lift.
    if(deadline.timeRemaining()<4){
      if(!retried){retried=true;job=requestIdleCallback(prepare);}
      return;
    }
    try{
      const rig=mountPuppet(document.createDocumentFragment(),model,flat);
      rigs.set(flat,rig);
      onReady?.(rig);
    }
    catch{/* Some engines require a mounted SVG for path measurements. */}
  }
  job=requestIdleCallback(prepare);
  return ()=>{cancelIdleCallback(job);stopPeek?.();};
}

export function singlePlayer(host,model,legacy){
  const rigs=new Map();
  let stop=()=>{},active=null,talking=false,previousLayers=[],lastPose=null;
  let dockPose,endExit;
  // Keep the rigs used by a floating actor laid out between manual drops.
  // Re-inserting a detached SVG makes the next rail measurement lay out
  // hundreds of nodes. Focusing an input never prepares a second rig.
  const staged=!!host.closest('.pet-stage .pet-at');
  function stageRig(root,visible){
    if(!root.style.position){
      root.style.position='absolute';
      root.style.inset='0';
      root.style.pointerEvents='none';
    }
    if(visible){
      root.style.removeProperty('opacity');
      root.dataset.puppet=model.project.figure.body;
    }else{
      root.style.opacity='0';
      // Geometry and gesture queries must find only the active drawing.
      delete root.dataset.puppet;
      delete root.dataset.ground;
      delete root.dataset.ledge;
      delete root.dataset.motion;
      root.classList.remove('pet-speaking');
    }
    if(root.parentNode!==host)host.append(root);
  }
  function warm(rig){
    if(!staged || !active || active===rig.root)return;
    stageRig(rig.root,false);
    for(const prepared of rigs.values())prepared.prepareEyes?.();
  }
  function cancelExit(){endExit?.();endExit=undefined;}
  function play(name,dir=1,onStride,onEnd,song){
    const swing=stop()||0;
    stop=()=>{};previousLayers.forEach(layer=>layer.remove());previousLayers=[];
    // A quick release can land before the 135ms pull-out finishes.
    if(name!=='release')cancelExit();
    const fromDock=dockPose;dockPose=undefined;
    const from=lastPose ?? (name==='release'?{}:null);lastPose=null;
    const dockShow=name.startsWith('dock:');
    if(dockShow)name=name.slice(5);
    const singing=name==='sing' && typeof song==='function';
    const p=name==='waiting' || (dockShow && name==='think') ? waiting :
      single.get(singing?'idle':name==='travel'?'walkStride':name==='eatOther'?'snack':alias[name]||name);
    if(!p){
      active=null;
      // Replacing a mounted SVG with itself invalidates the whole outfit's
      // layout just before the next reaction reads its current pose.
      if(legacy.root.parentNode!==host || host.childNodes.length!==1)host.replaceChildren(legacy.root);
      // A finite dress-up effect must return to the visibility-aware stage loop.
      legacy.play(name,dir,host.closest('.pet-scroll') ? ()=>play('idle') : undefined);
      return;
    }
    legacy.stop();
    const atRail=dockShow && p.atRail;
    const flat=Boolean(atRail||p.flat||p.build);
    let rig=rigs.get(flat);
    if(!rig){
      if(!staged)host.replaceChildren();
      rig=mountPuppet(host,model,flat);
      rigs.set(flat,rig);
    }
    if(staged){
      if(active!==rig.root){
        if(active)stageRig(active,false);
        else if(legacy.root?.parentNode===host)legacy.root.remove();
        stageRig(rig.root,true);
      }
    }else if(rig.root.parentNode!==host)host.replaceChildren(rig.root);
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
      },86400,false,null,host,actor?0:32);
      return true;
    }
    if(flat)for(const node of root.querySelectorAll('[data-hand-plane],[data-pillow]'))node.removeAttribute('opacity');
    const edge=L.chin[1]+(dockShow?34:38),x=L.hip[0];
    const bottom=p.id==='hideChat' && host.closest('.pet-at[data-ledge=bottom]');
    const lifting=p.id==='lift' && host.closest('.pet-at');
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
      // The laptop and pillow extend 61–69 units below the hands. At 78%
      // their base lands on the app's shadow at 92–93% of the canvas.
      // Floating actors use the actual toolbar instead and keep their viewBox.
      if((p.id==='study'||p.id==='doze') && host.closest('.pet-tide-actor,.pet-care-figure')){
        root.setAttribute('viewBox',[0,p.at(0,L).edge-472*.78,472,472].join(' '));
      }
      draw=(t,floating=false)=>{
        if(floating && p.id==='idle'){
          const frame={plant:true,...idleGlance(t),mouth:model.project.mouthStyle,restMouth:true};
          if(lastPose)rig.glance(frame);else rig.apply(frame);
          lastPose=frame;
          return;
        }
        const frame=resolve(p===touch?touch.at(t,L,from):p.at(t,L,dir,edgeX),rig);
        if(lifting){
          if(floating)delete frame.root;
          approachPose(frame,from,t,.11);
        }
        if(dropping){
          // Already at the pointer. Carry over the last kick and let the
          // hands descend immediately while the knees absorb the landing.
          frame.root.y=0;
          approachPose(frame,from,t,.22,true);
          if(from?.eyes==='squeeze' && t<=.16)frame.eyes='squeeze';
          if(t>=.81){frame.mouth=model.project.mouthStyle;frame.restMouth=true;}
          if(swing && t<.2){
            frame.root.rot=swing.tilt*(1-t/.2)**2;
            frame.root.pivot=swing.pivot;
          }
        }
        if(p===touch || p.id==='idle' || lifting || dropping)lastPose=frame;
        if(bottom){
          const u=Math.min(1,t/2.55);
          const ease=Math.min(1,u*4,(1-u)*4);
          tuckAtRail(frame,L,1-ease*ease*(3-2*ease));
        }
        if(frame.root)frame.root.sy=1;
        if(p.id==='idle'||p.id==='point'||(p.id==='touch' && frame.restMouth)){frame.mouth=model.project.mouthStyle;frame.restMouth=true;}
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
      tuckAtRail(rest,L);
      const hands=root.querySelector('[data-hand-plane]');
      const props=[...previousLayers,...root.querySelectorAll('[data-pillow]')];
      const down=.52,up=.62,lead=down+up,period=atRail?p.duration:p.duration+2*lead;
      const ease=v=>{const k=Math.max(0,Math.min(1,v));return k*k*(3-2*k);};
      const hidden=rest.edge-L.head[1]+76;
      const edgeY=rest.edge;
      root.setAttribute('viewBox','0 0 472 472');
      root.dataset.ledge=String(edgeY/472);
      // A sleeping partner has a pillow. Align its original chin line
      // to the same rail as the other tabletop scenes.
      const poseOffset=p.build||atRail?0:edgeY-p.at(0,L).edge;
      function dockFrame(t){
        // Reply gestures start from the tucked pose without the prop change.
        if(atRail){
          dockPose=p.atRail(rest,t/period,dir);
          rig.apply(dockPose);
          return;
        }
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
      stop=timeline(dockFrame,period,p!==waiting,finish,null,0);
      return true;
    }

    if(name==='travel'){
      const stride=t=>{
        const frame=p.at(t,L);
        if(dir===0){
          // The system overlay can play the same stride without roaming.
          for(const foot of Object.values(frame.footsteps))foot[0]-=frame.root.x;
          frame.root.x=0;
        }else if(dir<0){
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
      },null,0);
    }else{
      // The lineup's "observe" button borrows the side peek for one turn.
      // Keep its offscreen pause, but don't keep redrawing after the reveal.
      const lineupPeek=name==='observe' && !!host.closest('.pet-tide-actor');
      const held=p===waiting || host.hasAttribute('data-motion-loop') ||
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
        // Keep the entire figure on one rotating host on both surfaces.
        // Per-bone animations promote dozens of SVG layers during a drag.
        stop=floatingLoop(host,L,p.id==='lift',draw,actor,cancelExit);
      }else if(docked){
        // Rest without a timer. A tap explicitly replays one peek, then
        // returns to the same tucked pose even under reduced motion.
        if(docked.hasAttribute('data-peeking')){
          const stopPeek=timeline(draw,bottom?2.55:p.duration,true,()=>draw(0),null,0);
          stop=prepareDrag(model,rigs,stopPeek,warm);
        }else draw(0);
      }else{
        // A 16 ms gate drops every second frame on 90 Hz screens. Draw live
        // actions once per display frame and keep gallery previews limited.
        const minFrameMs=actor?0:p===touch?8:['wave','jump','stretch','land','snack','point','think'].includes(p.id)?16:32;
        // A busy chat can miss a frame. Sample the landing at real elapsed
        // foreground time instead of stretching it by capping each gap.
        stop=timeline(draw,p.duration,!held,onEnd || (()=>play('idle')),preview,minFrameMs,dropping?Infinity:undefined);
      }
    }
    return true;
  }
  return {prepareDrag:()=>prepareDrag(model,rigs,undefined,warm),play(name,dir,onStride,onEnd,song){
      try{return play(name,dir,onStride,onEnd,song);}
      catch{
        stop();cancelExit();active=null;rigs.clear();host.replaceChildren(legacy.root);
        legacy.play(name,dir);return false;
      }
    },setTalking(value){talking=value;active?.classList.toggle('pet-speaking',value);legacy.setTalking(value);},
    setExpression:legacy.setExpression,dispose(){stop();cancelExit();rigs.clear();legacy.dispose();host.replaceChildren();}};
}

export function groupPlayer(host,models,id,onEnd){
  const act=ensembles.find(p=>p.id===id && p.count===models.length);
  if(!act)throw Error('当前出勤人数与节目不符');
  const scene=ensembleStage(host,models);scene.set(act);
  const stop=timeline(t=>scene.draw(t/act.duration),act.duration,!host.hasAttribute('data-motion-loop'),onEnd,null,host.closest('.pet-ensemble')?0:32);
  return ()=>{stop();host.replaceChildren();};
}
