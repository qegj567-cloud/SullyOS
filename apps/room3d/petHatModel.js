import * as T from 'three';
import {normalizePetHat} from './petWardrobe.js';
const material=(name,color)=>new T.MeshStandardMaterial({name:'pet-hat-'+name,color,roughness:.9});
// One indexed mesh keeps the folded crown, fleece and pompom in a single draw.
function santaHatGeometry(){
 const positions=[],colors=[],indices=[],red=new T.Color('#cb203c'),fur=new T.Color('#fff9e9');
 function vertex(x,y,z,c){
  colors.push(c.r,c.g,c.b);
  return positions.push(x,y,z)/3-1;
 }
 function rings(profile,color,sides=12,bottom,top){
  const first=positions.length/3;
  let previous;
  for(const [x,y,r,tilt=0,depth=.91] of profile){
   const start=positions.length/3;
   for(let i=0;i<sides;i++){
    const a=i*Math.PI*2/sides,u=Math.sin(a)*r;
    vertex(x+u*Math.cos(tilt),y-u*Math.sin(tilt),Math.cos(a)*r*depth,color);
   }
   if(previous!==undefined)for(let i=0;i<sides;i++){
    const j=(i+1)%sides;
    indices.push(previous+i,previous+j,start+i,start+i,previous+j,start+j);
   }
   previous=start;
  }
  for(const [point,start,up] of [[bottom,first,false],[top,previous,true]]){
   if(!point)continue;
   const center=vertex(point[0],point[1],0,color);
   for(let i=0;i<sides;i++){
    const j=(i+1)%sides;
    indices.push(center,start+(up?i:j),start+(up?j:i));
   }
  }
 }
 rings([[0,.1,.353],[.016,.29,.306,.16],[.064,.48,.24,.39],[.18,.62,.17,.85],
  [.33,.665,.126,1.58],[.462,.607,.087,2.31],[.527,.49,.044,2.82]],red);
 rings([[0,-.028,.328],[0,.001,.399],[0,.083,.421],[0,.165,.396],[0,.189,.322]],fur,12,[0,-.025]);
 // The tip folds back down beside the cheek.
 rings([[.528,.319,.068,0,1],[.528,.38,.121,0,1],[.528,.455,.129,0,1],[.528,.528,.084,0,1]],fur,8,[.528,.298],[.528,.55]);
 const geometry=new T.BufferGeometry();
 geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
 geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
 geometry.setIndex(indices);geometry.computeVertexNormals();
 return geometry;
}
/** Independent removable geometry. Its resources are owned by this instance. */
export function createPetHat(id){
 if(!normalizePetHat(id))return null;
 const root=new T.Group();root.name='pet-hat-'+id;root.userData.petHat=true;
 const add=(g,m,x=0,y=0,z=0)=>{g.deleteAttribute('uv');const mesh=new T.Mesh(g,m);mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;mesh.userData.petHat=true;root.add(mesh);return mesh;};
 if(id==='santa'){
  const wool=material('santa','#ffffff');wool.vertexColors=true;
  add(santaHatGeometry(),wool);
 }else if(id==='witch'){
  const purple=material('felt','#48415d'),green=material('ribbon','#8caa79'),gold=material('buckle','#d8ba72');
  const brim=add(new T.CylinderGeometry(.55,.55,.065,24),purple,0,.025);brim.scale.z=.86;
  const points=[new T.Vector2(.31,.04),new T.Vector2(.32,.10),new T.Vector2(.26,.34),new T.Vector2(.17,.57),new T.Vector2(.08,.78),new T.Vector2(0,.91)];
  const crown=new T.LatheGeometry(points,20),p=crown.attributes.position;
  for(let i=0;i<p.count;i++){const y=p.getY(i);p.setX(i,p.getX(i)+Math.max(0,y-.35)**2*.8);}crown.computeVertexNormals();add(crown,purple);
  add(new T.CylinderGeometry(.291,.322,.115,20),green,0,.16);
  const buckle=add(new T.TorusGeometry(.06,.014,4,4),gold,0,.16,.31);buckle.rotation.z=Math.PI/4;
 }else{
  const orange=material('pumpkin','#d99152'),stem=material('stem','#71966a'),dark=material('face','#4f4051');
  for(let i=0;i<6;i++){const a=i*Math.PI/3,m=add(new T.SphereGeometry(.27,12,8),orange,Math.sin(a)*.19,.18,Math.cos(a)*.19);m.scale.set(.9,.74,.9);}
  const stalk=add(new T.CylinderGeometry(.055,.075,.18,8),stem,.015,.44,0);stalk.rotation.z=-.22;
  const leaf=add(new T.SphereGeometry(.09,8,5),stem,.11,.40,0);leaf.scale.set(1.5,.22,.7);leaf.rotation.z=.3;
  for(const x of [-.12,.12]){const eye=add(new T.ConeGeometry(.049,.077,3),dark,x,.23,.416);eye.rotation.x=Math.PI/2;}
 }
 return root;
}
// Setback is measured from the eyes in fractions of body depth. Sit behind
// ears and antlers, or lean forward along the forehead ahead of a dorsal fin.
const hatFit={
 rabbit:{back:.405},mouse:{back:.53},fawn:{back:.48},star_slime:{back:.37},
 dino:{back:.178,tilt:.30,inset:.019},
 goldfish:{back:.147,tilt:.32,inset:.016,scale:.97},
};
/** Fit to the actual head surface near the eyes, avoiding tails and ears. */
export function attachPetHat(visual,id,asset){
 const hat=createPetHat(id);if(!hat)return null;
 const scale=visual.scale.clone();visual.scale.setScalar(1);visual.updateWorldMatrix(true,true);
 const bounds=new T.Box3().setFromObject(visual),eyes=new T.Box3(),meshes=[];
 visual.traverse(o=>{if(!o.isMesh)return;meshes.push(o);if((Array.isArray(o.material)?o.material:[o.material]).some(m=>m.name==='pet-eyes'))eyes.union(new T.Box3().setFromObject(o));});
 const size=bounds.getSize(new T.Vector3()),center=eyes.isEmpty()?bounds.getCenter(new T.Vector3()):eyes.getCenter(new T.Vector3());
 const santa=id==='santa',species=asset?.petSpecies,fit=hatFit[species];
 const setback=fit?.back??(santa?({bird:.24,slime:.36,hamster:.25,jellyfish:.33,shark:.33}[species]??.2):.12);
 center.z-=size.z*setback;center.y=bounds.max.y+.1;
 // Sample beside the crest or dorsal fin so the brim rests on the head itself.
 const offset=santa?({bird:.1,shark:.08}[species]??0):0;
 center.x+=offset;
 const hit=new T.Raycaster(center,new T.Vector3(0,-1,0)).intersectObjects(meshes,false)[0];
 const top=hit?.point??new T.Vector3(0,bounds.max.y,0);
 if(hit)top.x-=offset;
 hat.position.copy(visual.worldToLocal(top));hat.position.y-=fit?.inset??.015;
 const width=T.MathUtils.clamp(size.x*(santa?.54:.47),.24,santa?.47:.42);
 hat.scale.setScalar(width*(fit?.scale??1));hat.rotation.set(fit?.tilt??0,0,id==='witch'?-.12:0);
 visual.add(hat);visual.scale.copy(scale);visual.updateWorldMatrix(true,true);return hat;
}
