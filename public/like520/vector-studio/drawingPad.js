import {exportStudioFile} from './studioExport.js';

// Only paths created by the pointer tool go into the SVG. The optional
// template is a separate preview layer and never enters either export.
export function drawArtwork({template,category,rasterize,apply}){
  const dialog=document.getElementById('drawingPad');
  const find=id=>dialog.querySelector('#'+id);
  const pad=find('drawSheet'),guide=find('drawGuide'),color=find('drawColor'),size=find('drawWidth');
  const undo=find('drawUndo'),redo=find('drawRedo'),save=find('drawDownload'),wear=find('drawWear');
  const message=find('drawStatus'),back=find('drawBack');
  const swatches=find('drawSwatches');
  const events=new AbortController();
  const listen=(node,type,cb)=>node.addEventListener(type,cb,{signal:events.signal});
  let filled=true,pen=null,busy=false,dirty=false,rev=0;
  const future=[];
  const templateUrl=URL.createObjectURL(template);
  const label='手绘'+category;
  find('drawTitle').textContent=label;
  pad.replaceChildren();
  guide.src=templateUrl;
  guide.hidden=false;
  swatches.replaceChildren();
  function update(){
    undo.disabled=busy||!pad.childElementCount;
    redo.disabled=busy||!future.length;
    wear.disabled=save.disabled=busy||!!pen||!pad.childElementCount;
    back.disabled=busy;
    find('drawSolid').setAttribute('aria-pressed',String(filled));
    find('drawLine').setAttribute('aria-pressed',String(!filled));
    find('drawTemplate').setAttribute('aria-pressed',String(!guide.hidden));
    find('drawThickness').hidden=filled;
    find('drawValue').textContent=size.value;
    for(const button of swatches.children)button.setAttribute('aria-pressed',String(button.dataset.color===color.value));
    message.textContent=busy?'正在处理…':filled?'圈出形状，松手填色':'按住画线，松手完成一笔';
  }
  for(const [hex,name] of [['#333047','墨紫'],['#6b74b9','蓝莓'],['#96d9ce','薄荷'],['#efb0c5','樱粉'],['#b74562','莓红'],['#f5c57c','蜂蜜'],['#fff9f2','米白']]){
    const button=document.createElement('button');
    button.type='button';button.dataset.color=hex;
    button.setAttribute('aria-label',name);button.style.setProperty('--paint',hex);
    listen(button,'click',()=>{color.value=hex;update();});
    swatches.append(button);
  }
  listen(color,'input',update);listen(size,'input',update);
  listen(find('drawSolid'),'click',()=>{filled=true;update();});
  listen(find('drawLine'),'click',()=>{filled=false;update();});
  listen(find('drawTemplate'),'click',()=>{guide.hidden=!guide.hidden;update();});
  listen(undo,'click',()=>{
    if(pen||busy||!pad.lastElementChild)return;
    future.push(pad.lastElementChild);pad.lastElementChild.remove();dirty=true;update();
  });
  listen(redo,'click',()=>{
    if(pen||busy||!future.length)return;
    pad.append(future.pop());dirty=true;update();
  });
  const snap=n=>Math.round(Math.max(0,Math.min(472,n))*10)/10;
  function sample(e){
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(pad.getScreenCTM().inverse());
    return [snap(p.x),snap(p.y)];
  }
  // Round each bend at the midpoint between adjacent samples.
  function extend(e){
    if(!pen||pen.id!==e.pointerId)return;
    const p=sample(e),[x,y]=pen.last;
    if(Math.hypot(p[0]-x,p[1]-y)<1.8||pen.count>=2048)return;
    pen.d+=' Q'+x+' '+y+' '+snap((x+p[0])/2)+' '+snap((y+p[1])/2);
    pen.count++;pen.last=p;
    pen.path.setAttribute('d',pen.d+' L'+p.join(' ')+(pen.fill?' Z':''));
  }
  listen(pad,'pointerdown',e=>{
    if(pen||busy||e.button!==0||!e.isPrimary)return;
    e.preventDefault();pad.setPointerCapture(e.pointerId);
    const p=sample(e),path=document.createElementNS(pad.namespaceURI,'path');
    const d='M'+p.join(' ');
    path.setAttribute('fill',filled?color.value:'none');
    if(!filled){
      path.setAttribute('stroke',color.value);path.setAttribute('stroke-width',size.value);
      path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');
    }
    path.setAttribute('d',d+'h0');
    pen={id:e.pointerId,last:p,d,path,count:1,fill:filled};
    pad.append(path);update();
  });
  listen(pad,'pointermove',extend);
  listen(pad,'pointerup',e=>{
    if(!pen||pen.id!==e.pointerId)return;
    extend(e);
    if(pen.fill&&pen.count<3)pen.path.remove();
    else{dirty=true;future.length=0;}
    pen=null;update();
  });
  function cancel(e){
    if(pen?.id!==e.pointerId)return;
    pen.path.remove();pen=null;update();
  }
  listen(pad,'pointercancel',cancel);listen(pad,'lostpointercapture',cancel);
  function artwork(){
    const root=document.createElementNS(pad.namespaceURI,'svg');
    root.setAttribute('viewBox','0 0 472 472');
    root.setAttribute('width','472');root.setAttribute('height','472');
    for(const node of pad.children)root.append(node.cloneNode(true));
    return new Blob([new XMLSerializer().serializeToString(root)],{type:'image/svg+xml'});
  }
  listen(save,'click',async()=>{
    if(busy||pen)return;
    busy=true;update();
    let status;
    try{
      const result=await exportStudioFile('drawing',artwork(),label+'.svg');
      if(result!=='cancelled')dirty=false;
      status=result==='cancelled'?'已取消分享':'已导出透明 SVG';
    }catch(error){status=error.message;}
    finally{busy=false;update();message.textContent=status;}
  });
  listen(wear,'click',async()=>{
    if(busy||pen)return;
    const link=URL.createObjectURL(artwork());
    busy=true;update();
    try{
      const blob=await rasterize(link);
      await apply(new File([blob],label+'.png',{type:'image/png'}));
      dirty=false;dialog.close();
    }catch(error){
      busy=false;update();message.textContent=error.message||'无法穿上，请重试';
    }finally{URL.revokeObjectURL(link);}
  });
  function close(){
    if(busy)return;
    if(dirty&&pad.childElementCount&&back.dataset.rev!==String(rev)){
      back.dataset.rev=String(rev);message.textContent='再点一次返回将放弃画稿';return;
    }
    dialog.close();
  }
  delete back.dataset.rev;
  listen(pad,'pointerdown',()=>{rev++;});
  listen(undo,'click',()=>{rev++;});listen(redo,'click',()=>{rev++;});
  listen(back,'click',close);
  listen(dialog,'cancel',e=>{e.preventDefault();close();});
  listen(dialog,'close',()=>{
    events.abort();
    URL.revokeObjectURL(templateUrl);
    guide.removeAttribute('src');pad.replaceChildren();swatches.replaceChildren();
  });
  update();dialog.showModal();
}
