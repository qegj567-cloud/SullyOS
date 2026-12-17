import {svg} from './geometry.js';

// Ignore tap jitter before transforming to the zoomed canvas. Ease the first
// few pixels of touch motion so the part never jumps past the finger.
export function dragPoint(drag,event,threshold=2){
  const [x,y]=drag.clientStart,dx=event.clientX-x,dy=event.clientY-y;
  const distance=Math.hypot(dx,dy),touch=event.pointerType==='touch';
  if(!drag.moved && (touch?distance<=8:distance<threshold))return null;
  drag.moved=true;
  const weight=touch?Math.max(0,Math.min(1,(distance-8)/12)):1;
  return new DOMPoint(x+dx*weight,y+dy*weight);
}

// Work in screen pixels so the capture distance stays small at every zoom level.
export function alignmentGuides(stage){
  const layer=svg('g',{'data-alignment-guides':'','aria-hidden':'true','pointer-events':'none'});
  const lines=['x','y'].map(()=>svg('line',{stroke:'#b23378','stroke-width':1,'vector-effect':'non-scaling-stroke'}));
  layer.append(...lines);
  function clear(){layer.remove();}
  function begin(moving,others,axisX,inverse){
    clear();
    const boxes=nodes=>nodes.filter(Boolean).map(n=>n.getBoundingClientRect()).filter(b=>b.width && b.height);
    const selected=boxes(moving);
    if(!selected.length)return null;
    const bounds=axis=>{
      const [low,high]=axis===0?['left','right']:['top','bottom'];
      return [Math.min(...selected.map(b=>b[low])),Math.max(...selected.map(b=>b[high]))];
    };
    const extents=[bounds(0),bounds(1)],references=boxes(others);
    const view=stage.getBoundingClientRect(),screen=inverse.inverse(),toStage=stage.getScreenCTM().inverse();
    const held=[null,null];
    function match(axis,raw){
      const [a,b]=extents[axis],delta=raw[axis],cross=raw[1-axis];
      const [c,d]=extents[1-axis].map(v=>v+cross);
      const previous=held[axis];
      if(previous && Math.abs(previous.shift-delta)<=6)return previous;
      let best=null;
      const offer=(from,to,start,end)=>{
        const shift=to-from,error=Math.abs(shift-delta);
        if(error>3.5 || (Math.abs(delta)<1 && Math.abs(shift)>.1) || (best && best.error<=error))return;
        best={shift,to,start,end,error};
      };
      if(!axis)offer((a+b)/2,axisX,view.top,view.bottom);
      for(const box of references){
        const [lo,hi,start,end]=axis?[box.top,box.bottom,box.left,box.right]:[box.left,box.right,box.top,box.bottom];
        if(c>end+80 || d<start-80)continue;
        offer((a+b)/2,(lo+hi)/2,start,end);
        for(const from of [a,b])for(const to of [lo,hi])offer(from,to,start,end);
      }
      return best;
    }
    return {
      adjust(dx,dy,bypass){
        const raw=[screen.a*dx+screen.c*dy,screen.b*dx+screen.d*dy];
        for(let i=0;i<2;i++)held[i]=bypass?null:match(i,raw);
        const x=held[0]?.shift ?? raw[0],y=held[1]?.shift ?? raw[1];
        return {dx:inverse.a*x+inverse.c*y,dy:inverse.b*x+inverse.d*y,snapped:held.some(Boolean)};
      },
      draw(dx,dy){
        const applied=[screen.a*dx+screen.c*dy,screen.b*dx+screen.d*dy];
        let visible=false;
        held.forEach((hit,i)=>{
          const line=lines[i],show=hit && Math.abs(hit.shift-applied[i])<.9;
          line.style.display=show?'':'none';
          if(!show)return;
          visible=true;
          const [c,d]=extents[1-i].map(v=>v+applied[1-i]);
          const lo=Math.min(c,hit.start)-5,hi=Math.max(d,hit.end)+5;
          const p=new DOMPoint(i?lo:hit.to,i?hit.to:lo).matrixTransform(toStage);
          const q=new DOMPoint(i?hi:hit.to,i?hit.to:hi).matrixTransform(toStage);
          for(const [key,value] of Object.entries({x1:p.x,y1:p.y,x2:q.x,y2:q.y}))line.setAttribute(key,value);
        });
        if(visible){if(!layer.isConnected)stage.append(layer);}else clear();
      },
    };
  }
  return {begin,clear};
}
