import {ROOM_HALF,ROOM_STEP} from './dimensions.js';
import {activityTheme} from './activityThemes.js';

// The loader and the renderer must agree about which rooms need real furniture.
export function detailedRooms(visible,{active,overview,phone,budget,location,itemIds,installed}){
 const ids=new Set();
 const limit=overview?budget:Math.max(phone?1:3,budget);
 for(const [index,room] of visible.entries()){
  const occupied=!overview&&(room.id===active.id||
   location&&room.level===location.level&&Math.abs(location.x-room.x*ROOM_STEP.x)<ROOM_HALF.x&&Math.abs(location.z-room.z*ROOM_STEP.z)<ROOM_HALF.z||
   itemIds.length&&room.items.some(i=>itemIds.includes(i.id)));
  if(index>=limit&&!occupied)continue;
  const pack=activityTheme(room.activityRoom)?.pack;
  if(pack&&!occupied&&!installed.has(pack))continue;
  ids.add(room.id);
 }
 return ids;
}

// Three uses a sphere centre to sort even unculled bodies. Borrow the geometry's
// centre only for synchronous draws. Picking and photo framing need posed bounds.
export function createResidentSortBounds(){
 const borrowed=[];
 return {
  prepare(visitor){
   const mesh=visitor?.rig?.mesh;
   if(!mesh?.isSkinnedMesh||mesh.frustumCulled||mesh.boundingSphere!==null)return;
   if(!mesh.geometry.boundingSphere)mesh.geometry.computeBoundingSphere();
   mesh.boundingSphere=mesh.geometry.boundingSphere;
   borrowed.push(mesh);
  },
  restore(){
   for(const mesh of borrowed)mesh.boundingSphere=null;
   borrowed.length=0;
  },
 };
}
