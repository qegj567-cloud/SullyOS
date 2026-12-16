const size=472,cache=new Map(),jobs=new WeakMap();
const mirror=v=>{const n=((v%2)+2)%2;return n>1?2-n:n;};

// Inverse UV mapping: vertical source strands follow a curved local guide.
// The part's existing pose then moves the guide and its silhouette together.
export function hairUV(category,kind,u,v){
  const right=kind==='right' || kind.endsWith('-right');
  if(kind==='whole' || kind==='crown' || kind==='root-center'){
    const spread=.32+.68*Math.sin(Math.min(1,v*1.5)*Math.PI/2);
    return [.5+(u-.5)/spread,v];
  }
  if(kind==='center'){
    const center=.43+.18*v+.10*Math.sin(Math.PI*v),spread=.7+.3*v;
    return [.5+(u-center)/spread,v];
  }
  const bend=category==='earhair'?.22:.38;
  const center=category==='earhair'?.55-bend*Math.sin(Math.PI*v)+.08*v:.78-bend*Math.sin(Math.PI*.8*v)-.10*v;
  return [u-(right?1-center:center)+.5,v];
}

async function prepare(source,category,shape,flow,tint,sourceBounds){
  const image=new Image();image.src=source;await image.decode();
  const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0,size,size);
  const input=ctx.getImageData(0,0,size,size).data,output=ctx.createImageData(size,size);
  const [l,t,r,b]=shape.bounds,w=r-l,h=b-t,kind=shape.kind || shape.key;
  const [L,T,R,B]=sourceBounds || shape.bounds;
  const x0=Math.max(0,Math.floor(l)),x1=Math.min(size,Math.ceil(r)),y0=Math.max(0,Math.floor(t)),y1=Math.min(size,Math.ceil(b));
  let sum=0,weight=0;
  for(let y=Math.max(0,Math.floor(T));y<Math.min(size,Math.ceil(B));y++)for(let x=Math.max(0,Math.floor(L));x<Math.min(size,Math.ceil(R));x++){
    const k=(y*size+x)*4,a=input[k+3]/255;
    sum+=(input[k]*.2126+input[k+1]*.7152+input[k+2]*.0722)*a;weight+=a;
  }
  const neutral=Math.max(.05,Math.min(.95,weight?sum/weight/255:.5));
  const sample=(x,y,c)=>{
    x=Math.max(0,Math.min(size-1,x));y=Math.max(0,Math.min(size-1,y));
    const a=Math.floor(x),b=Math.floor(y),dx=x-a,dy=y-b;
    const at=(X,Y)=>input[(Math.min(size-1,Y)*size+Math.min(size-1,X))*4+c];
    return (at(a,b)*(1-dx)+at(a+1,b)*dx)*(1-dy)+(at(a,b+1)*(1-dx)+at(a+1,b+1)*dx)*dy;
  };
  for(let y=y0;y<y1;y++){
    for(let x=x0;x<x1;x++){
      let u=(x+.5-l)/w,v=(y+.5-t)/h;
      if(flow)[u,v]=hairUV(category,kind,u,v);
      const sx=flow?L+mirror(u)*Math.max(0,R-L-1):x,sy=flow?T+Math.max(0,Math.min(1,v))*Math.max(0,B-T-1):y;
      const red=sample(sx,sy,0),green=sample(sx,sy,1),blue=sample(sx,sy,2),alpha=sample(sx,sy,3),k=(y*size+x)*4;
      if(tint){
        const delta=(red*.2126+green*.7152+blue*.0722)/255-neutral;
        const light=delta>0;
        output.data[k]=output.data[k+1]=output.data[k+2]=light?255:0;
        output.data[k+3]=Math.min(1,Math.abs(delta)/(light?1-neutral:neutral)*.8)*alpha;
      }else{
        output.data[k]=red;output.data[k+1]=green;output.data[k+2]=blue;output.data[k+3]=alpha;
      }
    }
    if((y-y0)%48===47)await new Promise(resolve=>setTimeout(resolve,0));
  }
  ctx.putImageData(output,0,0);return canvas.toDataURL('image/png');
}

export function applyHairTexture(node,source,category,shape,edit){
  const key=JSON.stringify([source,category,shape.kind || shape.key,shape.bounds,edit.textureBounds,!!edit.textureFlow,!!edit.textureTint]);
  let entry=cache.get(key);
  if(!entry){
    entry={};cache.set(key,entry);
    entry.ready=prepare(source,category,shape,edit.textureFlow,edit.textureTint,edit.textureBounds).then(value=>{
      entry.value=value;
      // Cached rasters are independent of color and pose; bound retained memory.
      for(const [oldKey,old] of cache){if(cache.size<=32)break;if(oldKey!==key && old.value)cache.delete(oldKey);}
      return value;
    }).catch(error=>{cache.delete(key);throw error;});
  }
  node.setAttribute('data-hair-texture',entry.value?'ready':'loading');
  node.removeAttribute('href');
  if(entry.value)node.setAttribute('href',entry.value);
  const ready=entry.ready.then(value=>{node.setAttribute('href',value);node.setAttribute('data-hair-texture','ready');});
  ready.catch(()=>{node.setAttribute('data-hair-texture','error');window.dispatchEvent(new Event('hair-texture-error'));});
  jobs.set(node,ready);
}

export function awaitHairTextures(root){
  return Promise.all([...root.querySelectorAll('[data-hair-texture]')].map(node=>jobs.get(node)));
}
