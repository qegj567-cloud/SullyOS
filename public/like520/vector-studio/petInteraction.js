// Edit gestures keep their original handlers. These gestures are only active
// in the full character interaction preview.
export function petInteraction(stage,feedback,enabled){
  let touch=null,frame=0;
  const limit=(n,min,max)=>Math.max(min,Math.min(max,n));
  function cancel(){
    cancelAnimationFrame(frame);frame=0;touch=null;
  }
  stage.addEventListener('pointerdown',event=>{
    if(!enabled())return;
    if(!event.isPrimary){cancel();feedback.rest();return;}
    if(event.button!==0 || !event.target.closest('[data-preview-character]'))return;
    const head=Boolean(event.target.closest('[data-category="fronthair"],[data-category="earhair"],[data-category="back1"],[data-category="back2"],[data-category="tuft"],[data-piece="head"],[data-figure-part$=":head"],[data-eye],[data-category="mouth"]'));
    touch={id:event.pointerId,x:event.clientX,y:event.clientY,head,mode:'press',dir:0,lastX:event.clientX,turnX:event.clientX};
    feedback.play('press');stage.setPointerCapture(event.pointerId);
  },true);
  stage.addEventListener('pointermove',event=>{
    if(touch?.id!==event.pointerId || !enabled())return;
    const dx=event.clientX-touch.x,dy=event.clientY-touch.y;
    if(touch.mode==='press'){
      if(Math.hypot(dx,dy)<6)return;
      touch.mode=touch.head && Math.abs(dx)>Math.abs(dy)?'pet':'lift';
      touch.dir=Math.sign(dx) || 1;feedback.play(touch.mode,touch.dir);
    }
    if(touch.mode==='pet'){
      const dir=Math.sign(event.clientX-touch.lastX);
      if(dir===touch.dir)touch.turnX=event.clientX;
      else if(dir && Math.abs(event.clientX-touch.turnX)>9){
        touch.dir=dir;touch.turnX=event.clientX;feedback.play('pet',dir);
      }
      touch.lastX=event.clientX;return;
    }
    const scale=stage.getScreenCTM().a;
    touch.tx=limit(dx/scale,-48,48);touch.ty=limit(dy/scale,-65,22);
    if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(touch)feedback.move(touch.tx,touch.ty);});
  },true);
  function end(event){
    if(touch?.id!==event.pointerId)return;
    const {mode,dir}=touch;cancel();
    if(event.type!=='pointerup')feedback.rest();
    else if(mode!=='pet')feedback.play('release',dir || 1);
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(type,end,true);
  stage.addEventListener('keydown',event=>{
    if(enabled() && (event.key===' ' || event.key==='Enter')){
      event.preventDefault();if(!event.repeat)feedback.play('jump');
    }
  });
  return cancel;
}
