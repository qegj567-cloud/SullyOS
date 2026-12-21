import {uid,placementError,findResidentSpot} from './model.js';
import {snapToWall} from './wallMount.js';

export function furnishChristmas(room,catalog){
 room.fixedPalette='christmas';
 const asset=id=>catalog.find(a=>a.id===id);
 function put(assetId,x,z,rotation=0,y=.15){
  const a=asset(assetId);if(!a)throw Error('缺少圣诞家具：'+assetId);
  let item={id:uid(),assetId,x,y,z,rotation,color:null,stored:false};
  if(a.surface==='wall')item=snapToWall(item,a,room,catalog);
  if(!item)throw Error('圣诞墙饰没有可用墙面');
  room.items.push(item);return item;
 }
 function tabletop(parent,id,x,z,color){
  const item=put(id,x,z,parent.rotation,parent.y+asset(parent.assetId).support.height);
  item.supportId=parent.id;item.color=color;
 }

 // Keep the front door clear and the aisle between the sofa and table open.
 put('christmas_bookcase',-3.46,-3.2);
 const mantel=put('christmas_fireplace',-3.96,-.094,90);
 put('christmas_wreath',-4.403,-.094,90,2.65);
 tabletop(mantel,'bedroom_table_lamp',-3.909,-1.056,'#ffcf7c');
 put('christmas_sofa',.1,-2.45);
 put('christmas_window',-.265,-3.633,0,1.72);
 put('christmas_armchair',-3.3,2.71,90);
 put('christmas_tree',3.245,-2.66);
 put('christmas_gifts',2.654,-1.74).materialColors={holly:'#f8e6b8',gold:'#ad2433'};
 put('christmas_gifts',3.411,-1.443).materialColors={holly:'#2a784d',gold:'#efb743'};
 put('christmas_gifts',4.063,-2.04).materialColors={holly:'#b12732',gold:'#ffd983'};
 const rug=put('christmas_rug',-.325,.68,0,.18);
 const table=put('christmas_table',-.43,.755,0,rug.y+asset(rug.assetId).size[1]);
 tabletop(table,'daisy_mug',-.32,.715,'#fff2d2');
 for(const item of room.items){const reason=placementError(item,room,catalog);if(reason)throw Error(asset(item.assetId).name+'：'+reason);}
 if(!findResidentSpot(room,catalog))throw Error('圣诞小屋没有留下通道');
 return room;
}

// Pick out the bulbs, hearth and blue snow from their existing color maps.
const glow={
 christmas_tree:'2.67*smoothstep(.70,.96,rgb.r)*smoothstep(.44,.93,rgb.g)',
 christmas_fireplace:'1.16*smoothstep(.52,.97,rgb.r)*smoothstep(.12,.63,rgb.r-rgb.b)*smoothstep(.035,.31,rgb.g)',
 christmas_window:'.61*smoothstep(.03,.18,rgb.b-rgb.r)',
};
export function applyChristmasMaterial(material,id){
 if(!material.map)return;
 material.roughness=.83;
 material.emissive.setScalar(id==='christmas_window'?.28:.068);
 if(id==='christmas_fireplace')material.color.multiplyScalar(.835);
 if(id==='christmas_tree')material.color.multiplyScalar(.89);
 // map_fragment has already sampled the same texel. Its raw RGB preserves
 // the base emission even when the user paints the furniture black.
 const highlight=glow[id]?'{vec3 rgb=diffuseColor.rgb;totalEmissiveRadiance+=rgb*'+glow[id]+';}':'';
 material.onBeforeCompile=shader=>{
  shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',
   'totalEmissiveRadiance*=sampledDiffuseColor.rgb;'+highlight);
 };
 material.customProgramCacheKey=()=>highlight?id+'-glow':'christmas-emission';
}
