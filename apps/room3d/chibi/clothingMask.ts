import * as T from 'three';

/** Drop only fully covered faces; boundary faces stay whole, because interpolated
 * rest positions and weights do not preserve the original posed triangle surface.
 * The original geometry remains available for exact undressing/restoration.
 */
export function createClothingMask(source:T.BufferGeometry,covers:(p:T.Vector3)=>boolean){
 const names=Object.keys(source.attributes),arrays=Object.fromEntries(names.map(name=>[name,Array.from(source.attributes[name].array)]));
 const originalCount=source.attributes.position.count,point=new T.Vector3();
 const covered:boolean[]=Array.from({length:originalCount},(_,i)=>covers(point.fromBufferAttribute(source.attributes.position,i)));
 const index:number[]=[],groups:typeof source.groups=[];
 const emit=(a:number,b:number,c:number)=>{
  const states=[covered[a],covered[b],covered[c]];
  point.set((arrays.position[a*3]+arrays.position[b*3]+arrays.position[c*3])/3,(arrays.position[a*3+1]+arrays.position[b*3+1]+arrays.position[c*3+1])/3,(arrays.position[a*3+2]+arrays.position[b*3+2]+arrays.position[c*3+2])/3);
  const center=covers(point);
  if(states.every(Boolean)&&center)return;
  index.push(a,b,c);
 };
 for(const group of source.groups){const start=index.length;for(let t=group.start;t<group.start+group.count;t+=3)emit(source.index!.getX(t),source.index!.getX(t+1),source.index!.getX(t+2));groups.push({...group,start,count:index.length-start});}
 const geometry=new T.BufferGeometry();for(const name of names){const attr=source.attributes[name];geometry.setAttribute(name,name==='skinIndex'?new T.Uint16BufferAttribute(arrays[name],attr.itemSize):new T.Float32BufferAttribute(arrays[name],attr.itemSize));}geometry.setIndex(index);geometry.groups=groups;geometry.userData={...source.userData};return geometry;
}
