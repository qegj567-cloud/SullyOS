// Phone-only controls edit through the same inputs as the full inspector.
import {studioPalette} from './studioPalette.js';
import {defaultStudioSkin} from './figure.js';

const paperColors=[
  ['墨黑','#29262d'],['可可','#523c3c'],['栗棕','#794b3c'],['焦糖','#b97d52'],['杏仁','#e8c9a4'],['奶霜','#fff6ee'],
  ['深海','#25334f'],['湖蓝','#547e9b'],['晴空','#9fcaf6'],['雾灰','#acb3bc'],['银灰','#dedbd5'],['雪白','#ffffff'],
  ['梅子','#653c58'],['藕紫','#967da4'],['香芋','#ceb8f0'],['樱粉','#f7a8c4'],['蜜桃','#f2c3ae'],['奶黄','#fce49c'],
  ['莓红','#ab536b'],['珊瑚','#db8a83'],['琥珀','#e1a645'],['鼠尾草','#708769'],['松绿','#366365'],['薄荷','#9fe3d2'],
];
export const frostHairColor=['霜白','#f5f6fa'];
const hairColors=paperColors.flatMap(color=>color[1]==='#ffffff'?[frostHairColor,color]:[color]);
export const skinTones=[
  ['初雪','#fff5ee'],['柔白',defaultStudioSkin],['原色','#ffe8dc'],['桃粉','#ffdace'],['杏仁','#f4c5aa'],['蜜糖','#d99572'],['小麦','#b57250'],
  ['奶瓷','#fff0dd'],['淡杏','#ffdfbb'],['暖沙','#ebbf93'],['琥珀','#c48c5f'],['栗棕','#85523d'],['可可','#513329'],
  ['冷瓷','#f9ebee'],['柔粉','#f8dadd'],['玫瑰','#dcabab'],['肉桂','#b77568'],['红棕','#824c43'],['深棕','#43262b'],
];

const bodyPalettes=new Map();
export function tonesFor(input){
  const base=input.dataset.defaultTone;
  if(!base)return skinTones;
  if(!bodyPalettes.has(base))bodyPalettes.set(base,skinTones.map(([name,hex])=>[name,name==='原色'?base:hex]));
  return bodyPalettes.get(base);
}

export function mobileWorkbench({portrait,colorInputs,paintPieces,paintHair,gradientOnly,choices,caption,onColorUnavailable,makePickButton}){
  const controls=document.querySelector('aside');
  enableMouseScroll(controls);
  guardTouchSliders(controls);
  const panel=document.getElementById('mobileColors');
  const pieceRail=document.createElement('div');
  pieceRail.className='figure-parts paint-pieces';
  pieceRail.setAttribute('aria-label','正在配色的衣物');
  pieceRail.hidden=true;
  panel.prepend(pieceRail);
  const target=panel.querySelector('select'),custom=panel.querySelector('input');
  const recentRow=panel.querySelector('.paint-recent'),recent=[];
  const pair=document.getElementById('browsePair');
  const colorTab=document.querySelector('#workspaceModes [data-workspace-mode="color"]');
  let inputs=[],scheduled=false,colorOwner;
  const activeInput=()=>inputs.find(input=>input.getAttribute('aria-label')===target.value);
  const palette=studioPalette({panel,custom,target,pieceRail,apply});
  const gradients=document.getElementById('paintGradients'),toggle=document.getElementById('mobileGradientToggle');
  panel.querySelector('.studio-paint-context').append(toggle);
  toggle.onclick=()=>{
    gradients.hidden=!gradients.hidden;
    toggle.setAttribute('aria-expanded',String(!gradients.hidden));
    panel.scrollTop=0;
  };
  function swatch(name,value){
    const button=document.createElement('button');
    button.type='button';
    button.dataset.color=value;
    button.style.setProperty('--swatch',value);
    button.setAttribute('aria-label',name);
    if(name!==value)button.textContent=name;
    return button;
  }
  const swatches=panel.querySelector('.paint-swatches');
  const pick=makePickButton('当前部件颜色',color=>apply(color,'change'));
  pick.id='pickPaintColor';pick.hidden=true;panel.after(pick);
  let currentColors;
  function showColors(colors){
    if(currentColors===colors)return;
    currentColors=colors;
    swatches.replaceChildren(...colors.map(([name,value])=>swatch(name,value)));
  }
  showColors(paperColors);
  function readColor(){
    const input=activeInput();
    if(!input)return;
    custom.value=input.value;
    palette.read(input.value);
    for(const button of panel.querySelectorAll('[data-color]')){
      button.setAttribute('aria-pressed',String(input.value===button.dataset.color));
    }
  }
  function apply(value,event){
    const input=activeInput();
    if(!input?.isConnected)return;
    if(event==='change' && recent[0]!==value){
      const previous=recent.indexOf(value);
      if(previous!==-1)recent.splice(previous,1);
      recent.unshift(value);recent.length=Math.min(6,recent.length);
      recentRow.hidden=false;
      recentRow.lastElementChild.replaceChildren(...recent.map(hex=>swatch(hex,hex)));
    }
    input.value=value;
    input.dispatchEvent(new Event(event,{bubbles:true}));
    readColor();
  }
  panel.onclick=e=>{
    const chip=e.target.closest('[data-color]');
    if(chip && (activeInput()?.value!==chip.dataset.color || ['outfit','palette','skin'].includes(activeInput()?.dataset.figureColorField)))apply(chip.dataset.color,'change');
  };
  custom.oninput=()=>apply(custom.value,'input');
  custom.onchange=()=>apply(custom.value,'change');
  target.onchange=readColor;
  function sync(){
    scheduled=false;
    if(!portrait.matches){
      // A phone keyboard can shrink the iframe into the landscape layout.
      // Hiding the active input here would dismiss the keyboard immediately.
      if(matchMedia('(max-width:760px)').matches && panel.querySelector('.mix-fields input:focus,#gradientHex:focus'))return;
      colorTab.disabled=false;panel.hidden=true;pick.hidden=true;pair.hidden=true;palette.close();return;
    }
    inputs=colorInputs();
    document.getElementById('partCaption').textContent=caption();
    const only=gradientOnly();
    colorTab.disabled=!inputs.length && !only && !document.body.classList.contains('body-workspace');
    const mode=document.body.dataset.workspaceMode;
    if(mode==='color' && !inputs.length && !only){onColorUnavailable();return;}
    const enteringColor=panel.hidden && mode==='color';
    panel.hidden=mode!=='color';
    pick.hidden=panel.hidden || only || !inputs.length;
    if(enteringColor)panel.scrollTop=0;
    panel.classList.toggle('gradient-only',only);
    toggle.hidden=!gradients.childElementCount;
    gradients.hidden=toggle.hidden || (!only && toggle.getAttribute('aria-expanded')!=='true');
    if(panel.hidden || only)palette.close();
    else {
      const skin=inputs[0]?.dataset.figureColorField==='skin';
      panel.classList.toggle('skin-palette',skin);
      const hairDye=inputs[0]?.dataset.hairColor!==undefined;
      swatches.classList.toggle('hair-colors',hairDye);
      showColors(skin?tonesFor(inputs[0]):hairDye?hairColors:paperColors);
      const hair=paintHair?.() || [];
      // Match the left / centre / right order used by the layer inspector.
      const order=['left','center','right'];
      const rank=part=>order.includes(part.id)?order.indexOf(part.id):order.length;
      hair.sort((a,b)=>rank(a)-rank(b));
      const pieces=hair.length?hair:paintPieces?.() || [];
      pieceRail.setAttribute('aria-label',hair.length?'在用发片':'正在配色的衣物');
      pieceRail.hidden=!pieces.length;
      if(pieces.length){
        const scroll=pieceRail.scrollLeft;
        pieceRail.replaceChildren(...pieces.map(item=>{
          const b=document.createElement('button');
          b.type='button';b.textContent=item.label;
          if(item.color)b.style.setProperty('--piece',item.color());
          b.setAttribute('aria-pressed',String(item.current));
          b.onclick=item.pick;
          return b;
        }));
        pieceRail.scrollLeft=scroll;
        requestAnimationFrame(()=>{
          const b=pieceRail.querySelector('[aria-pressed=true]');
          if(!b)return;
          const {left,right}=pieceRail.getBoundingClientRect(),box=b.getBoundingClientRect();
          if(box.left<left)pieceRail.scrollLeft+=box.left-left;
          else if(box.right>right)pieceRail.scrollLeft+=box.right-right;
        });
      }
      const names=inputs.map(input=>input.getAttribute('aria-label'));
      const owner=inputs[0]?.dataset.colorOwner;
      if(names.join('|')!==Array.from(target.options,o=>o.value).join('|')){
        const last=target.value;
        target.replaceChildren(...names.map((name,i)=>new Option(inputs[i].closest('label')?.textContent.trim() || name,name)));
        if(owner===colorOwner && names.includes(last))target.value=last;
      }
      if(owner!==colorOwner)target.selectedIndex=0;
      colorOwner=owner;
      palette.context(hair);
      readColor();
    }
    pair.hidden=!['library','styles'].includes(mode) || document.body.dataset.libraryClosed==='true' || choices().length<2;
  }
  function refresh(){
    if(!scheduled){scheduled=true;queueMicrotask(sync);}
  }
  pair.onclick=e=>{
    const button=e.target.closest('[data-offset]');
    if(!button)return;
    const list=Array.from(choices());
    if(!list.length)return;
    const step=Number(button.dataset.offset),index=list.findIndex(b=>b.getAttribute('aria-pressed')==='true');
    const next=index<0?(step>0?0:list.length-1):(index+step+list.length)%list.length;
    list[next].click();
    requestAnimationFrame(()=>Array.from(choices()).find(b=>b.getAttribute('aria-pressed')==='true')?.scrollIntoView({block:'nearest'}));
  };
  const observer=new MutationObserver(refresh);
  // The gradient controls move back into the palette after the media query changes.
  observer.observe(gradients,{childList:true});
  for(const id of ['figurePanel','figureLibrary','colorTools','styles','hairList','inspector']){
    observer.observe(document.getElementById(id),{childList:true,attributes:true,attributeFilter:['hidden']});
  }
  portrait.addEventListener('change',refresh);
  return {refresh};
}

// Mobile browsers can jump to the touched point even before a vertical
// scroll. Keep native keyboard and mouse controls, but on touch only let
// a deliberate horizontal drag change the value, relative to its start.
function guardTouchSliders(container){
  const slop=8;
  let drag;
  container.addEventListener('pointerdown',e=>{
    const range=e.target;
    if(e.pointerType!=='touch' || !e.isPrimary || !range.matches('.adjustment input[type=range]:enabled'))return;
    e.preventDefault();
    range.setPointerCapture(e.pointerId);
    drag={range,id:e.pointerId,x:e.clientX,y:e.clientY,start:range.valueAsNumber,value:range.value};
  });
  container.addEventListener('input',e=>{
    // Native touch input fires despite pointerdown.preventDefault(). Stop
    // those absolute jumps before the existing history handlers see them.
    if(e.isTrusted && drag?.range===e.target){
      e.stopImmediatePropagation();
      drag.range.value=drag.value;
    }
  },true);
  container.addEventListener('pointermove',e=>{
    if(drag?.id!==e.pointerId || drag.scroll)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(!drag.active){
      if(Math.max(Math.abs(dx),Math.abs(dy))<slop)return;
      if(Math.abs(dx)<Math.abs(dy)*1.35){drag.scroll=true;return;}
      // Exclude the slop from the first step to avoid an initial jump.
      drag.active=true;
      const {range}=drag;
      drag.units=(range.max-range.min)/Math.max(1,range.getBoundingClientRect().width-18);
    }
    const {range}=drag;
    const offset=Math.sign(dx)*Math.max(0,Math.abs(dx)-slop);
    range.valueAsNumber=drag.start+offset*drag.units;
    if(range.value===drag.value)return;
    drag.value=range.value;
    range.dispatchEvent(new Event('input',{bubbles:true}));
  });
  const finish=e=>{
    if(drag?.id===e.pointerId)drag=null;
  };
  for(const type of ['pointerup','pointercancel','lostpointercapture'])window.addEventListener(type,finish);
}

function enableMouseScroll(container){
  let drag=null,suppressClick=false;
  container.addEventListener('pointerdown',e=>{
    suppressClick=false;
    const rail=e.target.closest('#sections,#categories,#eyeSteps,.wardrobe-categories,.figure-parts,#wornPieces,.look-filters,.wardrobe-views');
    if(e.pointerType!=='mouse' || e.button!==0 || !rail || rail.scrollWidth<=rail.clientWidth+1)return;
    drag={rail,id:e.pointerId,x:e.clientX,left:rail.scrollLeft,moved:false};
  });
  window.addEventListener('pointermove',e=>{
    if(!drag || e.pointerId!==drag.id)return;
    if(!(e.buttons&1)){drag=null;return;}
    const dx=e.clientX-drag.x;
    if(!drag.moved){
      if(Math.abs(dx)<5)return;
      drag.moved=true;drag.rail.setPointerCapture(e.pointerId);
    }
    e.preventDefault();drag.rail.scrollLeft=drag.left-dx;
  });
  const finish=e=>{
    if(!drag || drag.id!==e.pointerId)return;
    suppressClick=drag.moved && e.type==='pointerup';
    const {rail}=drag;drag=null;
    if(rail.hasPointerCapture(e.pointerId))rail.releasePointerCapture(e.pointerId);
  };
  window.addEventListener('pointerup',finish);
  window.addEventListener('pointercancel',finish);
  container.addEventListener('click',e=>{
    if(suppressClick && e.detail){suppressClick=false;e.preventDefault();e.stopPropagation();}
  },true);
}

// Both inspectors use one stepper. The axis choice is local to the view,
// while values always come from the current work (including after dragging).
const lastAxis=new Map();
export function addNudges(bar,fields,get,set){
  bar.replaceChildren();
  bar.hidden=!fields.length;
  if(bar.hidden)return;
  bar.className='part-nudge';
  const group=bar.id || 'figure';
  const row=document.createElement('div'),axis=document.createElement('select');
  row.className='nudge-row';
  axis.setAttribute('aria-label','微调参数');
  for(const {key,name} of fields)axis.add(new Option(name,key));
  if(fields.some(field=>field.key===lastAxis.get(group)))axis.value=lastAxis.get(group);
  const current=()=>fields[axis.selectedIndex];
  const output=document.createElement('output'),hint=document.createElement('div');
  output.setAttribute('aria-label','当前参数值');
  hint.className='nudge-hint';
  hint.textContent='可调 · '+fields.map(f=>f.name).join('、');
  function button(text,name,handler){
    const b=document.createElement('button');
    b.type='button';b.textContent=text;b.setAttribute('aria-label',name);
    b.onclick=handler;
    return b;
  }
  function change(delta){
    const {key,min,max,initial,step=1}=current();
    const before=get(key) ?? initial;
    // Fractional trim controls use 0.1 or 0.25 steps. Avoid accumulating
    // floating point errors without rounding the original shape on load.
    const next=delta===0?initial:Math.min(max,Math.max(min,+(before+step*delta).toFixed(4)));
    if(next!==before)set(key,next);
    read();
  }
  const minus=button('−','减小一格',()=>change(-1));
  const plus=button('＋','增大一格',()=>change(1));
  const reset=button('还原','还原参数',()=>change(0));
  reset.className='reset-axis';
  row.append(axis,minus,output,plus,reset);
  const turns=document.createElement('div');
  turns.className='nudge-turns';
  turns.append(button('↶ 15°','逆时针旋转 15 度',()=>change(-15)),button('↷ 15°','顺时针旋转 15 度',()=>change(15)));
  function read(){
    const {key,name,min,max,initial,unit=''}=current();
    const value=get(key) ?? initial;
    output.value=+value.toFixed(2)+unit;
    minus.disabled=value<=min;plus.disabled=value>=max;
    reset.setAttribute('aria-label','还原'+name);
    reset.disabled=value===initial;
    turns.hidden=unit!=='°';
  }
  axis.onchange=()=>{lastAxis.set(group,axis.value);read();};
  bar.append(row,hint,turns);
  read();
  return read;
}
