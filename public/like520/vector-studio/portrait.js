import {figureFrame} from './figure.js';
import {awaitHairTextures} from './hairTexture.js';
import {shareFigureImages} from './partImages.js';

async function imageData(url){
  const response=await fetch(url,{mode:'same-origin'});
  if(!response.ok)throw Error('造型素材载入失败，请重试');
  const blob=await response.blob();
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(Error('无法读取造型素材'));
    reader.readAsDataURL(blob);
  });
}

// A live SVG can load an external eye highlight, but an SVG decoded as an
// image for canvas must carry its own pixels. Embed before splitting layers.
export async function embedPortraitImages(root){
  const sources=new Map();
  await Promise.all([...root.querySelectorAll('image')].map(async image=>{
    const href=image.getAttribute('href');
    if(!href || href.startsWith('data:') || href.startsWith('#'))return;
    const url=new URL(href,import.meta.url).href;
    if(!sources.has(url))sources.set(url,imageData(url));
    image.setAttribute('href',await sources.get(url));
  }));
}

// Always use a fresh, complete scene. Live stage poses, background colours
// and editing handles never belong in the exported image.
export async function preparePortrait(root){
  await awaitHairTextures(root);
  root.setAttribute('viewBox',figureFrame(root).join(' '));
  await embedPortraitImages(root);
  shareFigureImages(root);
}

export async function portraitPng(root){
  await preparePortrait(root);
  const size=1024;
  root.setAttribute('width',size);
  root.setAttribute('height',size);
  const svg=new Blob([new XMLSerializer().serializeToString(root)],{type:'image/svg+xml'});
  const url=URL.createObjectURL(svg);
  try{
    const image=new Image();
    image.src=url;
    await image.decode();
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=size;
    canvas.getContext('2d').drawImage(image,0,0,size,size);
    return await new Promise((resolve,reject)=>canvas.toBlob(
      blob=>blob?.size?resolve(blob):reject(Error('无法生成透明 PNG')),'image/png'
    ));
  }finally{URL.revokeObjectURL(url);}
}
