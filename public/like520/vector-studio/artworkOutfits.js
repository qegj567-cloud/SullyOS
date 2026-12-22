import {readGarmentArt,uploadedGarments} from './customArtwork.js';
import {figurePose,fitsBody} from './figure.js';
import {visibleClothes} from './specialBody.js';

// Fold the editor's affine adjustments into the image's local mount. The
// recipient still fits this mount to their own body's attachment, exactly once.
export function artworkForSharing(state,{art,png,instanceId}){
  const edit=state.edits[instanceId+':whole'];
  if(!edit.x && !edit.y && !edit.angle && !edit.flipX && !edit.textureFlip &&
    (edit.width ?? 100)===100 && (edit.height ?? 100)===100)return {...art,png};
  const pose=figurePose({fit:art.mount,bounds:art.bounds,key:'whole'},edit);
  if(edit.textureFlip)pose.translateSelf(art.bounds[0]+art.bounds[2],0).scaleSelf(-1,1);
  return {...art,png,mount:[pose.a,pose.b,pose.c,pose.d,pose.e,pose.f]};
}

// The pieces own the images. Derive the outfit from the surviving uploads
// so editing, deleting, undoing and restoring a project need no second index.
export function artworkOutfits(state){
  const groups=new Map();
  for(const garment of uploadedGarments(state)){
    const {art,png}=garment;
    if(!art.setId || !png || !fitsBody(garment,state.body))continue;
    if(!groups.has(art.setId))groups.set(art.setId,[]);
    groups.get(art.setId).push(garment);
  }
  const looks=[];
  for(const [setId,pieces] of groups){
    // Outerwear shares the coat slot and must cover the shirt even when
    // the file picker returned it first. Keep upload order within a layer.
    pieces.sort((a,b)=>(a.art.group==='outer')-(b.art.group==='outer') || (a.art.setIndex ?? 0)-(b.art.setIndex ?? 0));
    const clothes={};
    for(const {slot,instanceId} of pieces)(clothes[slot] ??= []).push(instanceId);
    for(const [slot,ids] of Object.entries(clothes))if(ids.length===1)clothes[slot]=ids[0];
    const visible=visibleClothes(state,clothes);
    if(Object.keys(visible).length)looks.push({setId,name:pieces[0].art.setName,clothes:visible});
  }
  return looks.reverse();
}

// Prepare the entire batch off the live project. Only the final fitting is
// committed by the editor, with one undo step for both the outfit and pieces.
export function stageArtworkSet(state,entries){
  const setId=entries[0]?.meta?.setId,edits={...state.edits};
  if(!setId || entries.length>16)throw Error('一套衣服请选择 1 至 16 张图片');
  entries.forEach(({id,texture,meta},setIndex)=>{
    const key=id+':whole',garmentArt=readGarmentArt({...meta,setIndex});
    if(garmentArt.setId!==setId || !texture || edits[key] || !/^cloth-9\d{39}$/.test(id))throw Error('请检查套装中的图片和部位');
    edits[key]={garmentArt,texture};
  });
  const figure={...state,edits};
  const outfit=artworkOutfits(figure).find(look=>look.setId===setId);
  if(!outfit)throw Error('请先切换至适用的素体，再导入此套衣服');
  return {figure,outfit};
}
