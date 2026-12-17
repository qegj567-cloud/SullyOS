// A button stays selectable even while its artwork is waiting. The recipes
// follow cached buttons across tab changes without keeping old grids alive.
export function thumbnailQueue(options){
  const pending=new WeakMap(),visible=new Set();
  let frame=0;
  function fill(card){
    const paint=pending.get(card);
    if(!paint)return;
    pending.delete(card);
    observer?.unobserve(card);
    paint();
  }
  function drain(){
    frame=0;
    // Some wardrobe previews must mount an SVG and measure its bounds.
    // Leave room for input and the main character between batches.
    const deadline=performance.now()+4;
    for(const card of visible){
      visible.delete(card);
      if(card.isConnected)fill(card);
      if(performance.now()>=deadline)break;
    }
    if(visible.size)frame=requestAnimationFrame(drain);
  }
  const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(isIntersecting && pending.has(target))visible.add(target);
      else visible.delete(target);
    }
    if(visible.size && !frame)drain();
  },options):null;
  return {
    prepare(card,paint){pending.set(card,paint);},
    watch(card,immediate){
      if(!pending.has(card))return;
      if(immediate || !observer)fill(card);
      else observer.observe(card);
    },
    reset(){
      if(frame)cancelAnimationFrame(frame);
      frame=0;visible.clear();
      observer?.disconnect();
      observer?.takeRecords();
    },
  };
}
