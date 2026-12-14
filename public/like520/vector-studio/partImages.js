import {isSvgFile,vectorFile} from './vectorArtwork.js';
export async function partImage(file,bounds=[0,0,472,472]){
  if(isSvgFile(file))return vectorFile(file,bounds);
  if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('请选择 SVG、PNG、JPG 或 WebP 图片');
  const url=URL.createObjectURL(file);
  try{
    const image=new Image();image.src=url;await image.decode();
    const canvas=document.createElement('canvas');canvas.width=canvas.height=472;
    const [l,t,r,b]=image.width===472 && image.height===472?[0,0,472,472]:bounds;
    canvas.getContext('2d').drawImage(image,l,t,r-l,b-t);
    return canvas.toDataURL('image/png');
  }finally{URL.revokeObjectURL(url);}
}

// Run on a complete SVG, before isolating its IDs. Each piece keeps its own
// clip and pose, but a repeated fabric image belongs to the whole document.
export function shareFigureImages(root){
  const copies=new Map();
  for(const image of root.querySelectorAll('[data-figure-part] image:not([id])')){
    const src=image.getAttribute('href');
    if(!src?.startsWith('data:image/'))continue;
    if(!copies.has(src))copies.set(src,[]);
    copies.get(src).push(image);
  }
  const ns='http://www.w3.org/2000/svg';
  let defs,serial=0;
  for(const images of copies.values()){
    if(images.length<2)continue;
    // The same upload can also be flipped or placed in a different frame.
    const frames=[];
    for(const image of images){
      const frame=frames.find(group=>group[0].isEqualNode(image));
      if(frame)frame.push(image);else frames.push([image]);
    }
    for(const group of frames){
      if(group.length<2)continue;
      if(!defs){defs=document.createElementNS(ns,'defs');root.prepend(defs);}
      const source=group[0];
      let id;
      do{id='shared-fabric-'+(++serial);}while(root.querySelector('#'+id));
      source.id=id;
      for(const image of group){
        const use=document.createElementNS(ns,'use');
        use.setAttribute('href','#'+source.id);
        image.replaceWith(use);
      }
      defs.append(source);
    }
  }
}

export function clippedImage(node,path,source,id,bounds=[0,0,472,472],flip=false){
  if(!source)return;
  const ns='http://www.w3.org/2000/svg';
  const clip=document.createElementNS(ns,'clipPath'),edge=document.createElementNS(ns,'path');
  clip.id=id;edge.setAttribute('d',path);edge.setAttribute('clip-rule','evenodd');clip.append(edge);
  const group=document.createElementNS(ns,'g'),image=document.createElementNS(ns,'image');
  group.setAttribute('clip-path','url(#'+id+')');group.setAttribute('pointer-events','none');
  const [l,t,r,b]=bounds;
  for(const [key,value] of Object.entries({href:source,x:l,y:t,width:r-l,height:b-t,preserveAspectRatio:'none'}))image.setAttribute(key,value);
  if(flip)image.setAttribute('transform','translate('+(l+r)+' 0) scale(-1 1)');
  group.append(image);node.append(clip,group);
}
