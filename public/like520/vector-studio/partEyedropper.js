// Read the dye stored on a vector part, so shadows and outlines never
// change the colour while copying it from one part to another.
function hairColorAt(hair,project,x,y){
  const {category,piece}=hair.dataset;
  const edit=project.edits[project.selected[category]]?.[piece] || {};
  const base=project.hairPieceColors && edit.color || project.hairColor;
  const end=edit.gradientColor ?? project.hairGradientColor;
  if(!end || end==='auto')return base;
  const gradient=hair.querySelector(':scope > linearGradient[id^="hair-fill-"]');
  const matrix=hair.getScreenCTM();
  if(!gradient || !matrix || gradient.getAttribute('gradientUnits')!=='userSpaceOnUse')return base;
  const y1=Number(gradient.getAttribute('y1')),y2=Number(gradient.getAttribute('y2'));
  if(y1===y2)return base;
  const local=new DOMPoint(x,y).matrixTransform(matrix.inverse());
  const first=(local.y-y1)/(y2-y1)<.5;
  const overlay=edit.texture || edit.highlight;
  const colorAtFirst=!overlay || (edit.gradient ?? project.hairGradient)==='lightTop';
  return first===colorAtFirst?end:base;
}

function partColor(element,project,x,y){
  const hair=element.closest('[data-hair-color]');
  if(hair)return hairColorAt(hair,project,x,y);
  const part=element.closest('[data-figure-part],[data-category],[data-eye-shine]');
  if(!part)return null;
  let painted=element;
  if(part.hasAttribute('data-figure-part') && !element.closest('[data-color-region],[data-trim-inside],[data-special-body]')){
    painted=part.querySelector(':scope > path:first-of-type') || element;
  }
  const style=getComputedStyle(painted);
  let paint=style.fill==='none'?style.stroke:style.fill;
  const gradient=paint.match(/url\(["']?[^#]*#([^)'"]+)/);
  if(gradient){
    const stop=document.getElementById(gradient[1])?.querySelector('stop');
    if(!stop)return null;
    paint=getComputedStyle(stop).stopColor;
  }
  if(/^#[a-f\d]{6}$/i.test(paint))return paint.toLowerCase();
  const rgb=paint.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
  return rgb?'#'+rgb.slice(1).map(value=>Number(value).toString(16).padStart(2,'0')).join(''):null;
}

export function partEyedropper(stage,hint,getProject,signal){
  let armed=null;
  function cancel(){
    if(armed)armed.button.setAttribute('aria-pressed','false');
    armed=null;stage.classList.remove('picking-part-color');hint.hidden=true;
  }
  function bindPickButton(button,apply){
    button.classList.add('part-eyedropper');
    button.setAttribute('aria-pressed','false');
    button.onclick=()=>{
      const same=armed?.button===button;
      cancel();
      if(same)return;
      armed={button,apply};
      stage.classList.add('picking-part-color');button.setAttribute('aria-pressed','true');
      const canvas=stage.getBoundingClientRect(),board=hint.parentElement.getBoundingClientRect();
      hint.style.left=canvas.left-board.left+canvas.width/2+'px';
      hint.style.top=canvas.bottom-board.top-48+'px';
      hint.textContent='点部件吸色，渐变可点两端 · 取消';hint.hidden=false;
    };
    return button;
  }
  function makePickButton(label,apply){
    const button=document.createElement('button');
    button.type='button';button.textContent='吸色';button.setAttribute('aria-label','从部件吸取'+label);
    return bindPickButton(button,apply);
  }
  hint.onclick=cancel;
  document.addEventListener('keydown',event=>{
    if(armed && event.key==='Escape'){event.preventDefault();cancel();}
  });
  document.addEventListener('pointerdown',event=>{
    if(!armed)return;
    if(!stage.contains(event.target)){
      if(!armed.button.contains(event.target) && !hint.contains(event.target))cancel();
      return;
    }
    event.preventDefault();event.stopImmediatePropagation();
    const shape=document.elementsFromPoint(event.clientX,event.clientY).find(el=>
      stage.contains(el) && el.closest('[data-preview-character]') &&
      el.matches('path,ellipse,circle,polygon,rect,line,polyline,image') &&
      !el.closest('defs,clipPath,mask,[data-handles],[data-edit-overlay],[data-figure-tools]'));
    const hex=shape?.localName!=='image' && shape && partColor(shape,getProject(),event.clientX,event.clientY);
    if(!hex){hint.textContent='这里没有可吸取的部件颜色 · 取消';return;}
    const {apply}=armed;cancel();apply(hex);signal('pick-part-color');
  },true);
  return {bindPickButton,makePickButton};
}
