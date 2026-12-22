import * as T from 'three';
import {applyRetroFurniture} from './furnitureStyle.js';

// Blend local colour into the existing surface pass. Light positions are shared
// across the room so moving a lamp or changing the time needs no recompilation.
const bounce = `
 vec3 paneDelta=(vHearthPoint-winterWindow)*vec3(.74,.94,1.);
 float cool=1.-smoothstep(.02,4.17,length(paneDelta));
 cool*=cool*.195;
 outgoingLight*=mix(vec3(1.),vec3(.91,.995,1.08),cool);
 outgoingLight+=max(vec3(0.),1.-outgoingLight)*vec3(.019,.047,.076)*cool;

 float flame=1.-smoothstep(.03,2.65,distance(vHearthPoint,winterFire));
 float tree=1.-smoothstep(.1,2.43,distance(vHearthPoint,winterTree));
 float lamp=1.-smoothstep(.05,1.68,distance(vHearthPoint,winterLamp));
 float star=1.-smoothstep(.13,1.68,distance(vHearthPoint,winterTreeTop));
 float amber=(.41+.59*winterNight)*(flame*flame*1.63+lamp*lamp*1.02+tree*tree*.52+star*star*.29);
 vec3 roomColor=clamp(outgoingLight,0.,1.);
 outgoingLight+=(1.-roomColor)*(roomColor+.055)*vec3(1.,.52,.169)*amber;
`;

const highlights = `
 float peak=max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b));
 float shoulder=max(peak-.62,0.);
 outgoingLight*=(min(.62,peak)+.32*(1.-exp(-shoulder/.32)))/max(.00001,peak);
`;

function characterTone(face,hair){
 return `
  float facing=dot(normal,normalize(mat3(viewMatrix)*vec3(-.52,.87,.72)));
  float edge=max(fwidth(facing)*1.2,${face?'.115':hair?'.066':'.055'});
  float band=smoothstep(-edge,edge,facing-${face?'(-.36)':hair?'.04':'.08'});
  vec3 tint=mix(vec3(.951,.93,.954),vec3(.909,.814,.847),winterNight);
  vec3 shade=${face?'vec3(.956,.814,.857)':hair?'vec3(.708,.651,.828)':'vec3(.755,.696,.862)'};
  vec3 tone=diffuseColor.rgb*tint*mix(shade,vec3(1.),band);
  outgoingLight=mix(outgoingLight,tone,.78*${face?'.77':hair?'.71':'.79'});
 `;
}

const furnitureTone = `
 vec3 swatch=diffuseColor.rgb;
 float luma=dot(swatch,vec3(.213,.715,.072));
 float chroma=max(swatch.r,max(swatch.g,swatch.b))-min(swatch.r,min(swatch.g,swatch.b));
 vec3 softTone=mix(swatch,vec3(luma),.29*smoothstep(.027,.27,chroma));
 float panel=dot(normal,normalize(mat3(viewMatrix)*vec3(-.32,.85,.65)));
 vec3 fold=mix(vec3(.694,.724,.846),vec3(.941,.953,.96),smoothstep(.12,.49,panel));
 vec3 block=softTone*fold*mix(vec3(1.),vec3(.912,.896,.937),winterNight);
 outgoingLight=mix(outgoingLight,block+totalEmissiveRadiance,.78*.81);
 #ifndef USE_MAP
  float side=dot(normal,normalize(mat3(viewMatrix)*vec3(.82,.61,.40)));
  float facet=.72+.16*smoothstep(-.13,.26,side)+.19*smoothstep(.32,.77,side);
  float top=dot(normal,normalize(mat3(viewMatrix)*vec3(.22,1.,.13)));
  outgoingLight*=facet*(.98+.05*smoothstep(.34,.71,top));
 #endif
`;

function applyLight(shader,uniforms,tone,limit){
 Object.assign(shader.uniforms,uniforms);
 shader.vertexShader='varying vec3 vHearthPoint;\n'+shader.vertexShader.replace('#include <project_vertex>',`
  vHearthPoint=(modelMatrix*vec4(transformed,1.)).xyz;
  #include <project_vertex>`);
 shader.fragmentShader=`
  varying vec3 vHearthPoint;
  uniform vec3 winterWindow, winterFire, winterTree, winterTreeTop, winterLamp;
  uniform float winterNight;
 `+shader.fragmentShader.replace('#include <opaque_fragment>',`
  {
   ${tone}
   ${bounce}
   ${limit?highlights:''}
  }
  #include <opaque_fragment>`);
}

// Offsets are measured from the furniture pivot before placement and rotation.
// The first light of each kind provides the room's bounce, even in large layouts.
const sources={
 christmas_window:[['winterWindow',.015,1.52,.203]],
 christmas_fireplace:[['winterFire',-.024,.86,.68]],
 christmas_tree:[['winterTree',-.105,1.67,.71],['winterTreeTop',.02,4.055,.08]],
 bedroom_table_lamp:[['winterLamp',-.016,.39,.119]],
};
const halos={
 christmas_fireplace:[[-.084,.89,.78,2.15,2.35]],
 christmas_tree:[[.035,4.18,.20,1.1,1.1],[-.025,1.06,.81,1.88,1.56]],
 bedroom_table_lamp:[[-.026,.37,.089,1.38,1.30]],
};
const footprints={
 christmas_bookcase:[[0,.02,.05,2.82,2.06]],
 christmas_fireplace:[[0,.02,.5,4.12,2.95]],
 christmas_sofa:[[0,.02,.1,5.05,2.93]],
 christmas_armchair:[[.07,.02,.06,2.03,2.19]],
 christmas_tree:[[0,.02,.14,2.98,2.61]],
 christmas_gifts:[[0,.02,0,1.04,.91]],
 christmas_table:[[0,.022,.025,3.25,1.52],[-.99,.014,.325,.67,.58],[.93,.014,.295,.65,.52],
  [-1.07,.014,-.245,.55,.44],[1.03,.014,-.245,.55,.44]],
};

function lightPlanes(count,glow){
 const material=new T.ShaderMaterial({
  transparent:true,depthWrite:false,
  ...(glow?{blending:T.CustomBlending,blendSrc:T.OneMinusDstColorFactor,blendDst:T.OneFactor,
   uniforms:{power:{value:0}}}:{}),
  vertexShader:`
   varying vec2 p;
   void main(){
    p=uv*2.-1.;
    ${glow?`
     vec4 q=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
     q.xy+=position.xy*vec2(instanceMatrix[0].x,instanceMatrix[1].y);
     gl_Position=projectionMatrix*q;`:`
     gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);`}
   }`,
  fragmentShader:`
   varying vec2 p;
   ${glow?'uniform float power;':''}
   void main(){
    float d=dot(p,p);
    ${glow?`
     float a=power*exp(-d*4.7)*(1.-smoothstep(.81,1.,d));
     gl_FragColor=vec4(1.,.565,.235,1.)*a;`:`
     gl_FragColor=vec4(.104,.038,.025,.40*exp(-d*2.71)*(1.-smoothstep(.74,1.,d)));
     #include <colorspace_fragment>`}
   }`,
 });
 const mesh=new T.InstancedMesh(new T.PlaneGeometry(1,1),material,count);
 mesh.renderOrder=glow?6:1;
 mesh.frustumCulled=false;
 mesh.count=0;
 return mesh;
}

export function createChristmasLighting(scene,lights){
 const uniforms={winterNight:lights.skyNight};
 for(const entries of Object.values(sources))for(const [key] of entries)uniforms[key]={value:new T.Vector3()};
 function character(shader,face,hair){
  applyLight(shader,uniforms,characterTone(face,hair),true);
 }
 function decorate(material,id=''){
  if(!material.isMeshStandardMaterial)return;
  const festive=id.startsWith('christmas_');
  const limit=festive||id==='daisy_mug'||id==='bedroom_table_lamp';
  const initial=material.onBeforeCompile,key=material.customProgramCacheKey();
  let retro;
  if(festive){
   applyRetroFurniture(material,lights);
   retro=material.onBeforeCompile;
   if(material.map)material.emissive.setScalar(0);
  }
  material.onBeforeCompile=function(shader,renderer){
   initial.call(this,shader,renderer);
   retro?.call(this,shader,renderer);
   applyLight(shader,uniforms,festive?furnitureTone:'',limit);
  };
  material.customProgramCacheKey=()=>key+'-hearth-'+festive+'-'+limit;
 }

 const items=[],seen=new Set();
 const pos=new T.Vector3(),scale=new T.Vector3(),matrix=new T.Matrix4();
 const flat=new T.Matrix4().makeRotationX(-Math.PI/2);
 let shadows,shine,dirty=true;
 function begin(){
  items.length=0;
  dirty=true;
 }
 function track(obj,id){
  if(sources[id]||footprints[id])items.push({obj,id});
 }
 function offset(obj,x,y,z){
  return pos.set(x,y,z).applyQuaternion(obj.quaternion).add(obj.position);
 }
 function layout(){
  seen.clear();
  for(const entries of Object.values(sources))for(const [key] of entries)uniforms[key].value.setScalar(1000);
  if(shine)shine.count=shadows.count=0;
  for(const {obj,id} of items){
   if(sources[id]&&!seen.has(id)){
    seen.add(id);
    for(const [key,x,y,z] of sources[id])uniforms[key].value.copy(offset(obj,x,y,z));
    if(shine&&halos[id])for(const [x,y,z,w,h] of halos[id]){
     shine.setMatrixAt(shine.count++,matrix.makeScale(w,h,1).setPosition(offset(obj,x,y,z)));
    }
   }
   if(shadows&&footprints[id])for(const [x,y,z,w,h] of footprints[id]){
    if(shadows.count>=shadows.instanceMatrix.count-3)break;
    matrix.makeRotationFromQuaternion(obj.quaternion).multiply(flat).scale(scale.set(w,h,1));
    shadows.setMatrixAt(shadows.count++,matrix.setPosition(offset(obj,x,y,z)));
   }
  }
  if(shine)shine.instanceMatrix.needsUpdate=shadows.instanceMatrix.needsUpdate=true;
  dirty=false;
 }

 // One batch for stationary contact shadows plus foot placement, one for lights.
 let baseCount=0,lastX,lastZ;
 function update(resident,enabled){
  if(enabled&&!shine){
   shadows=lightPlanes(48,false);
   shine=lightPlanes(4,true);
   scene.add(shadows,shine);
   dirty=true;
  }
  if(dirty){
   layout();
   baseCount=shadows?.count??0;
   lastX=lastZ=undefined;
  }
  if(!shine)return;
  shine.visible=enabled&&shine.count>0;
  shadows.visible=enabled;
  if(!enabled)return;
  shine.material.uniforms.power.value=.076+.209*lights.skyNight.value;
  const {x,z}=resident.position;
  if(!resident.visible){shadows.count=baseCount;return;}
  if(x!==lastX||z!==lastZ){
   lastX=x;lastZ=z;
   const foot=(i,dx,dz,w,h)=>shadows.setMatrixAt(baseCount+i,
    matrix.copy(flat).scale(scale.set(w,h,1)).setPosition(x+dx,.231,z+dz));
   foot(0,0,0,1.54,.87);
   foot(1,-.09,.04,.53,.35);
   foot(2,.12,-.04,.53,.35);
   shadows.instanceMatrix.needsUpdate=true;
  }
  shadows.count=baseCount+3;
 }
 function dispose(){
  if(!shine)return;
  for(const mesh of [shine,shadows]){
   scene.remove(mesh);
   mesh.geometry.dispose();
   mesh.material.dispose();
   mesh.dispose();
  }
 }
 return {character,decorate,begin,track,update,invalidate(){dirty=true;},dispose};
}
