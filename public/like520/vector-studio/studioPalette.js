const clamp=(n,max=1)=>Math.max(0,Math.min(max,n));

// Keep hue through neutral colours, and saturation when passing through black.
function decode(hex,previous){
  const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
  const v=Math.max(r,g,b),delta=v-Math.min(r,g,b);
  let h=previous.h;
  if(delta){
    const sector=v===r?(g-b)/delta:v===g?(b-r)/delta+2:(r-g)/delta+4;
    h=(sector*60+360)%360;
  }
  return {h,s:v?delta/v:previous.s,v};
}

function encode({h,s,v}){
  const channel=n=>{
    const k=(n+h/60)%6;
    const value=v*(1-s*clamp(Math.min(k,4-k)));
    return Math.round(255*value).toString(16).padStart(2,'0');
  };
  return '#'+[5,3,1].map(channel).join('');
}

// Use the original inspector's input/change path so one drag is one undo step.
// The board is a view of the active part, never a second saved colour state.
export function studioPalette({panel,custom,target,pieceRail,apply}){
  const split=document.getElementById('mobileHairSplit');
  const cap=document.getElementById('partCaption');
  const switcher=document.createElement('button');
  switcher.type='button';
  switcher.id='studioPaletteSwitch';
  switcher.hidden=true;
  switcher.setAttribute('aria-controls','studioMixer');
  panel.after(switcher);

  const contextRow=document.createElement('div');
  contextRow.className='studio-paint-context';
  contextRow.append(panel.querySelector('.paint-target'),pieceRail);
  panel.prepend(contextRow);
  split.setAttribute('aria-label','发片分色');
  split.innerHTML='<span>同色</span><span>分片</span>';
  // Leave the existing hair toggle as the single source of truth.
  const divided=()=>split.getAttribute('aria-pressed')==='true';
  split.addEventListener('click',event=>{
    if(event.target===(divided()?split.lastElementChild:split.firstElementChild))event.stopImmediatePropagation();
  },true);

  const mixer=document.createElement('div');
  mixer.id='studioMixer';
  mixer.hidden=true;
  mixer.innerHTML=`
    <div class="mix-surface">
      <div class="mix-square" aria-hidden="true"><i></i></div>
      <input type="range" aria-label="色相滑块" min="0" max="360" step="1">
    </div>
    <div class="mix-fields">
      <label>色相<input type="number" inputmode="numeric" min="0" max="360" aria-label="色相"><span>°</span></label>
      <label>饱和<input type="number" inputmode="numeric" min="0" max="100" aria-label="饱和度"><span>%</span></label>
      <label>明度<input type="number" inputmode="numeric" min="0" max="100" aria-label="明度"><span>%</span></label>
      <div class="mix-hex"><input type="text" aria-label="HEX 色值" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="7"></div>
    </div>`;
  panel.append(mixer);
  const nativeLabel=custom.parentElement;
  nativeLabel.replaceChildren(custom);
  nativeLabel.title='系统取色';
  custom.setAttribute('aria-label','系统取色');
  mixer.querySelector('.mix-hex').append(nativeLabel);

  const square=mixer.querySelector('.mix-square');
  const hue=mixer.querySelector('input[type=range]');
  const hex=mixer.querySelector('.mix-hex input');
  const fields=[...mixer.querySelectorAll('input[type=number]')];
  let hsv={h:0,s:0,v:0},value='',pointer=null;
  function redraw(){
    const {h,s,v}=hsv;
    square.style.setProperty('--hue',String(h));
    square.style.setProperty('--x',s*100+'%');
    square.style.setProperty('--y',(1-v)*100+'%');
    hue.value=String(Math.round(h));
    const channels=[h,s*100,v*100];
    fields.forEach((field,i)=>{
      if(document.activeElement!==field)field.value=String(Math.round(channels[i]));
    });
    if(document.activeElement!==hex)hex.value=value.toUpperCase();
  }
  function read(next){
    if(value!==next){
      value=next;
      if(encode(hsv)!==value)hsv=decode(value,hsv);
    }
    panel.style.setProperty('--picked',value);
    switcher.style.setProperty('--picked',value);
    const piece=pieceRail.querySelector('[aria-pressed=true]');
    if(piece && !split.hidden)piece.style.setProperty('--piece',value);
    redraw();
  }
  function edit(event){
    const next=encode(hsv);
    if(next!==value || event==='change')apply(next,event);
    else redraw();
  }
  function mode(open){
    mixer.hidden=!open;
    panel.dataset.mixing=String(open);
    switcher.setAttribute('aria-expanded',String(open));
    switcher.textContent=open?'返回色板':'自选色';
    panel.scrollTop=0;
  }
  mode(false);
  switcher.onclick=()=>mode(mixer.hidden);

  function locate(point){
    const box=square.getBoundingClientRect();
    if(!box.width || !box.height)return;
    hsv.s=clamp((point.clientX-box.left)/box.width);
    hsv.v=1-clamp((point.clientY-box.top)/box.height);
    edit('input');
  }
  square.onpointerdown=e=>{
    if(!e.isPrimary || e.button!==0)return;
    pointer=e.pointerId;
    square.setPointerCapture(pointer);
    locate(e);
  };
  square.onpointermove=e=>{if(e.pointerId===pointer)locate(e);};
  square.onpointerup=e=>{
    if(e.pointerId!==pointer)return;
    pointer=null;
    locate(e);
    edit('change');
  };
  square.onlostpointercapture=()=>{
    if(pointer!==null){pointer=null;edit('change');}
  };
  hue.oninput=hue.onchange=e=>{hsv.h=hue.valueAsNumber;edit(e.type);};

  function finish(field){
    field.onfocus=()=>field.select();
    field.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();field.blur();}};
    field.onblur=()=>queueMicrotask(redraw);
  }
  fields.forEach((field,i)=>{
    finish(field);
    field.onchange=()=>{
      if(!Number.isFinite(field.valueAsNumber))return;
      const n=clamp(Math.round(field.valueAsNumber),Number(field.max));
      hsv[['h','s','v'][i]]=i===0?n:n/100;
      edit('change');
    };
  });
  finish(hex);
  hex.onchange=()=>{
    const raw=hex.value.trim().replace(/^#/,'');
    if(!/^(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(raw))return;
    const full=raw.length===3?[...raw].map(c=>c+c).join(''):raw;
    apply('#'+full.toLowerCase(),'change');
  };

  function context(hair){
    switcher.hidden=false;
    const isHair=!split.hidden;
    target.hidden=isHair || target.options.length<=1;
    target.parentElement.hidden=split.hidden && target.hidden;
    contextRow.hidden=target.parentElement.hidden && pieceRail.hidden;
    contextRow.dataset.hair=String(isHair);
    if(isHair && !divided())cap.textContent='全部头发';
    if(hair.length && !hair.some(item=>item.current))cap.textContent='当前发组';
  }
  function close(){
    switcher.hidden=true;
    if(!mixer.hidden)mode(false);
  }
  return {read,context,close};
}
