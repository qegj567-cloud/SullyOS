import {artworkCollections,artworkPack,readArtworkPack} from './artworkSets.js';
import {artworkTypes,uploadedGarments} from './customArtwork.js';
import {exportStudioFile,studioSignal} from './studioExport.js';
import {artworkForSharing} from './artworkOutfits.js';

export function setupArtworkSharing({get,apply,begin}){
  const $=id=>document.getElementById(id);
  const dialog=$('artworkDialog'),list=$('artworkPackList'),file=$('artworkPackFile'),status=$('artworkPackStatus');
  const controls=dialog.querySelectorAll('.artwork-modes,#artworkSingle,#artworkSet,.artwork-pack-tools');
  let reading=false;
  function row(pack,kind){
    const name=document.createElement('span'),button=document.createElement('button');
    name.textContent=pack.name;
    const detail=document.createElement('small');
    detail.textContent=kind+(pack.kind!=='single'?' · '+pack.entries.length+' 张':'');
    name.append(detail);
    button.type='button';button.textContent='分享';
    button.setAttribute('aria-label','分享'+kind+'「'+pack.name+'」');
    button.onclick=async()=>{
      button.disabled=true;
      let outcome='pack-failed';
      try{
        const result=await exportStudioFile('artwork',artworkPack(pack),'素材包-'+pack.name+'.json');
        outcome=result==='cancelled'?'pack-cancelled':result==='shared'?'pack-shared':'pack-downloaded';
        if(button.isConnected)status.textContent=result==='cancelled'?'已取消分享':result==='shared'?'已分享素材包':'已下载素材包，可直接发送文件';
      }catch{
        if(button.isConnected)status.textContent='素材包导出失败，请检查图片是否完整或分开导出';
      }finally{studioSignal(outcome);button.disabled=false;}
    };
    const item=document.createElement('div');item.append(name,button);return item;
  }
  function refresh(){
    const project=get();list.replaceChildren();
    if(!$('artworkPacks').open)return;
    for(const kind of ['hair','clothes']){
      for(const pack of artworkCollections(project,kind))list.append(row(pack,kind==='hair'?'整套发型':'整套衣服'));
    }
    for(const [key,shelf] of Object.entries(project.artwork || {})){
      for(const art of shelf.items)list.append(row({kind:'single',name:art.name,entries:[{key,art}]},artworkTypes[key]));
    }
    for(const item of uploadedGarments(project.figure)){
      const art=artworkForSharing(project.figure,item);
      const key='cloth:'+art.group,slot=Array.from($('artworkType').options).find(opt=>opt.value===key);
      list.append(row({kind:'single',name:art.name,entries:[{key,art}]},slot?.text || '衣服'));
    }
    const hint=document.createElement('p');
    hint.textContent=list.children.length?'仅分享所选素材的名称、图层和位置。对方可在「添加素材」中选择「导入素材包」。':'请先添加自制图片，再在此处分享整套或单件。';
    list.prepend(hint);
  }
  $('artworkPacks').ontoggle=refresh;
  dialog.addEventListener('close',()=>list.replaceChildren());
  file.onchange=async()=>{
    const picked=file.files[0];file.value='';
    if(!picked || reading || !dialog.open)return;
    const valid=begin();
    let outcome='cancelled',phase='read';
    reading=true;status.textContent='正在读取素材包…';
    controls.forEach(node=>{node.inert=true;});
    try{
      const pack=await readArtworkPack(picked);
      for(const {art} of pack.entries){
        if(!valid())return;
        const image=new Image();image.src=art.png;
        await image.decode();
      }
      if(!valid())return;
      phase='apply';apply(pack);outcome='success';
    }catch(error){
      if(!valid())return;
      outcome=phase;
      status.textContent=phase==='apply'?error.message:'无法读取，请检查是否为完整的造型室素材包 JSON';
    }finally{
      reading=false;controls.forEach(node=>{node.inert=false;});
      studioSignal(outcome,'pack');
    }
  };
  return refresh;
}
