// View-only preference: never enters artwork history, saved projects or backups.
export function revealFine(details,scroller){
  if(!matchMedia('(max-width:760px), (pointer:coarse) and (max-width:1000px) and (max-height:510px)').matches)return;
  if(!details.open){scroller.scrollTop=0;return;}
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    if(!details.isConnected)return;
    if(!details.open){scroller.scrollTop=0;return;}
    const rows=details.querySelectorAll('.adjustment'),first=rows[0],second=rows[1] || first;
    if(!first || second.getBoundingClientRect().bottom<=scroller.getBoundingClientRect().bottom-8)return;
    const handle=matchMedia('(max-width:760px) and (min-height:511px)').matches?0:document.getElementById('panelResize').getBoundingClientRect().height;
    scroller.scrollTop+=Math.max(0,first.getBoundingClientRect().top-scroller.getBoundingClientRect().top-handle-8);
  }));
}
export function panelResize({onTouchDrag}={}){
  const handle=document.getElementById('panelResize'),body=document.body,stage=document.getElementById('stage');
  let preferred=null,drag=null,frame=0,suppressClick=false,lastContext='',lastFine='';
  const portrait=()=>matchMedia('(max-width:760px) and (min-height:511px)').matches;
  const panel=()=>document.getElementById(portrait() && body.dataset.workspaceMode!=='adjust'?(body.classList.contains('clothes-workspace')?'figureLibrary':body.classList.contains('eye-workspace')?'stylePanel':'drawerContent'):body.classList.contains('figure-workspace')?'drawerContent':'inspector');
  const panelHeight=()=>portrait()?(parseFloat(body.style.getPropertyValue('--panel-height')) || 300):panel().getBoundingClientRect().height;
  function limits(){
    const available=stage.getBoundingClientRect().height+panelHeight();
    if(portrait())return {min:Math.min(220,available-100),max:Math.max(220,available-120)};
    const eye=body.classList.contains('eye-workspace');
    const bottomShelf=matchMedia('(max-width:760px) and (min-height:511px)').matches;
    const preview=bottomShelf?80:eye?110:150;
    const compact=bottomShelf && innerHeight<=700;
    const target=body.classList.contains('body-picker')?250:body.dataset.fineOpen==='true'?(eye?252:240):(eye?224:190);
    const min=Math.min(compact?160:target,Math.max(120,available-preview));
    return {min,max:Math.max(min,available-preview)};
  }
  function update(){
    frame=0;
    if(!handle.getClientRects().length)return;
    if(portrait() && body.dataset.libraryClosed==='true' && body.dataset.workspaceMode!=='adjust')return;
    const {min,max}=limits(),current=panelHeight();
    const context=body.classList.contains('eye-workspace')?'eyes':body.classList.contains('hair-workspace')?'hair':body.classList.contains('clothes-workspace')?'clothes':body.classList.contains('body-picker')?'body-picker':'body';
    const fine=body.dataset.fineOpen || 'false',changedFine=lastFine!==fine;
    const target=context==='body-picker'?250:fine==='true'?(context==='eyes'?252:240):(context==='eyes'?224:190);
    const phoneHeight=context==='clothes'?Math.min(300,Math.round(innerHeight*.42)):300;
    const automatic=portrait()?phoneHeight:changedFine || context!==lastContext?target:current;
    if(!portrait() && lastFine && changedFine && context===lastContext)preferred=null;
    lastFine=fine;
    lastContext=context;
    const height=Math.round(Math.max(min,Math.min(max,preferred ?? automatic)));
    body.style.setProperty('--panel-height',height+'px');
    const expanded=height>(min+max)/2;
    handle.setAttribute('aria-expanded',String(expanded));
    handle.title=expanded?'上下拖动调整高度，点按收起':'上下拖动调整高度，点按展开';
  }
  const queue=()=>{if(!frame)frame=requestAnimationFrame(update);};
  handle.onpointerdown=e=>{
    if(!e.isPrimary || e.button!==0)return;
    if(portrait() && body.dataset.libraryClosed==='true' && body.dataset.workspaceMode!=='adjust')return;
    drag={id:e.pointerId,y:e.clientY,height:panelHeight(),moved:false};
    suppressClick=false;handle.setPointerCapture(e.pointerId);
  };
  handle.onpointermove=e=>{
    if(!drag || e.pointerId!==drag.id)return;
    if(Math.abs(e.clientY-drag.y)>4)drag.moved=true;
    if(!drag.moved)return;
    const {min,max}=limits();preferred=Math.max(min,Math.min(max,drag.height+drag.y-e.clientY));queue();
  };
  const finish=e=>{
    if(!drag || e.pointerId!==drag.id)return;
    if(drag.moved && e.pointerType==='touch')onTouchDrag?.();
    suppressClick=drag.moved || e.type==='pointercancel';drag=null;
    if(handle.hasPointerCapture(e.pointerId))handle.releasePointerCapture(e.pointerId);
  };
  handle.onpointerup=finish;handle.onpointercancel=finish;handle.onlostpointercapture=finish;
  // Consume the touch end here so a captured drag cannot leave a delayed click
  // that swallows the user's next tap (including Save in the header).
  handle.addEventListener('touchend',e=>{
    if(!e.cancelable)return;
    e.preventDefault();
    if(!suppressClick)handle.click();
    suppressClick=false;
  },{passive:false});
  handle.onclick=()=>{
    if(suppressClick){suppressClick=false;return;}
    if(portrait() && body.dataset.libraryClosed==='true' && body.dataset.workspaceMode!=='adjust'){document.getElementById('foldDrawer').click();return;}
    const {min,max}=limits();preferred=panelHeight()>(min+max)/2?min:max;queue();
  };
  handle.onkeydown=e=>{
    if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
    e.preventDefault();const {min,max}=limits();
    preferred=e.key==='Home'?min:e.key==='End'?max:Math.max(min,Math.min(max,panelHeight()+(e.key==='ArrowUp'?24:-24)));queue();
  };
  new MutationObserver(queue).observe(body,{attributes:true,attributeFilter:['class','data-library-closed','data-drawer','data-eye-step','data-fine-open','data-workspace-mode']});
  window.addEventListener('resize',queue);queue();
}
