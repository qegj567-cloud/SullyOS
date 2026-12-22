import * as T from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {ROOM_EDGES} from './building.js';
import {wallVisible} from './topology.js';
import {wallFinishPanels,floorFinishBounds} from './finishes.js';
import {windowOpenings,subtractOpenings} from './windowOpenings.js';

// The arched opening is part of the movable window, so its view moves with it.
export function addChristmasWindowSky(root,night={value:1}){
 const shape=new T.Shape();shape.moveTo(-1.5,.2);shape.lineTo(1.5,.2);
 shape.absellipse(0,1.82,1.5,.91,0,Math.PI,false);shape.closePath();
 const geometry=new T.ShapeGeometry(shape),material=new T.MeshBasicMaterial();
 geometry.userData.owned=true;material.userData.owned=true;
 material.onBeforeCompile=shader=>{
  shader.vertexShader='varying vec2 vPane;\n'+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvPane=position.xy;');
  shader.uniforms.winterNight=night;
  shader.fragmentShader='uniform float winterNight;\nvarying vec2 vPane;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
   vec3 dusk=mix(vec3(.51,.38,.64),vec3(.102,.146,.395),smoothstep(.28,1.4,vPane.y));
   dusk=mix(dusk,vec3(.024,.040,.159),smoothstep(1.28,2.64,vPane.y));
   vec2 cell=floor(vPane*4.6),sub=fract(vPane*4.6);
   vec3 rnd=fract(sin(vec3(dot(cell,vec2(23.79,3.51)),dot(cell,vec2(4.12,83.5)),dot(cell,vec2(7.4,15.81))))*3127.1);
   float snow=1.-smoothstep(.022,.076,length(sub-.19-.62*rnd.xy));
   vec3 day=mix(vec3(.625,.75,.936),vec3(.078,.39,.78),smoothstep(.17,2.43,vPane.y));
   diffuseColor.rgb=mix(day,dusk,winterNight)+mix(vec3(.24),vec3(.6,.61,.66),winterNight)*snow*step(.406,rnd.z);`);
 };
 const sky=new T.Mesh(geometry,material);sky.position.z=-.209;root.add(sky);
}

// Tiny mathematical patterns on shared standard materials: no image downloads,
// textures, per-tile meshes, or animation. Coordinates are measured in room units.
export function createRoomFinishes(){
 const materials=new Map(),used=new Set();
 function material(kind,style,color,trim='#624336',lighting){
  const key=[kind,style,color,trim].join('/')+(lighting?'/hearth':'');used.add(key);if(materials.has(key))return materials.get(key);
  // The floor is already above the shell. Depth bias here can pull it in front
  // of thin rugs; only wallpaper needs an offset from its supporting wall.
  const m=new T.MeshStandardMaterial({color,roughness:kind==='floor'&&style==='marble'?.52:.93,polygonOffset:kind==='wall',polygonOffsetFactor:-2,polygonOffsetUnits:-2});m.name=key;
  const formula=kind==='floor'?{
   christmas:`vec2 q=vec2(vFinishUV.x/2.6+mod(floor(vFinishUV.y/.53),2.)*.5,vFinishUV.y/.53);
    vec2 edge=(.5-abs(fract(q)-.5))*vec2(2.6,.53);
    float d=min(edge.x,edge.y),aa=max(fwidth(d),.001);
    float line=1.-smoothstep(.012-aa,.012+aa,d);
    float grain=sin(vFinishUV.y*184.+1.7*sin(10.*vFinishUV.x+vFinishUV.y*11.)+1.1*cos(vFinishUV.y*118.));
    shade=-line*.33+.093*(1.-smoothstep(.0,.008+aa,abs(d-.018)))+.035*sin(floor(q.y)*2.3);
    diffuseColor.rgb*=vec3(1.,.97,.93)*(1.+.032*grain*(1.-smoothstep(.01,.035,fwidth(vFinishUV.y))));`,
   wood:'vec2 q=vec2(vFinishUV.x/1.8+mod(floor(vFinishUV.y/.34),2.)*.5,vFinishUV.y/.34); vec2 f=fract(q); float d=min(min(f.x,1.-f.x),min(f.y,1.-f.y));float aa=max(fwidth(d),.001);float line=1.-smoothstep(.012-aa,.012+aa,d); shade=-line*.20+.035*sin(floor(q.y)*2.3);',
   tile:'vec2 f=fract(vFinishUV/.72);float d=min(min(f.x,1.-f.x),min(f.y,1.-f.y));float aa=max(fwidth(d),.001);float line=1.-smoothstep(.012-aa,.012+aa,d);shade=line*.23;',
   marble:`vec2 q=vec2(vFinishUV.x+vFinishUV.y,vFinishUV.x-vFinishUV.y)*.70710678/1.05;
    vec2 f=abs(fract(q)-.5);float edge=.5-max(f.x,f.y);float aa=max(fwidth(edge),.002);
    float grout=1.-smoothstep(.006-aa,.006+aa,edge);
    float corner=1.-smoothstep(.13-aa,.13+aa,1.-f.x-f.y);
    float rim=min(${floorFinishBounds[2].toFixed(4)}-abs(vFinishUV.x),${floorFinishBounds[3].toFixed(4)}-abs(vFinishUV.y));
    float raa=max(fwidth(rim),.002);float field=smoothstep(.47-raa,.47+raa,rim);
    float border=1.-smoothstep(.055-raa,.055+raa,abs(rim-.25));
    float pin=1.-smoothstep(.012-raa,.012+raa,abs(rim-.40));
    float vein=pow(abs(sin(vFinishUV.x*3.1+vFinishUV.y*1.9+.7*sin(vFinishUV.y*3.)+.25*sin(vFinishUV.x*8.))),18.);
    diffuseColor.rgb*=1.-.055*vein;
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.42),grout*field*.35);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.025),max(corner*field,max(border,pin*.7)));`,
   checker:'shade=mod(floor(vFinishUV.x/.72)+floor(vFinishUV.y/.72),2.)*.25;',
   stone:'vec2 q=vec2(vFinishUV.x/1.1+mod(floor(vFinishUV.y/.55),2.)*.5,vFinishUV.y/.55);vec2 f=fract(q);float d=min(min(f.x,1.-f.x),min(f.y,1.-f.y));float aa=max(fwidth(d),.001);shade=(1.-smoothstep(.018-aa,.018+aa,d))*.24+.025*sin(floor(q.x)*2.1+floor(q.y)*3.7);',
   parquet:'vec2 q=vFinishUV/.96;vec2 f=fract(q);if(mod(floor(q.x)+floor(q.y),2.)>0.5)f=f.yx;float d=min(min(f.x,1.-f.x),min(fract(f.y*4.),1.-fract(f.y*4.))/4.);float aa=max(fwidth(d),.001);shade=-(1.-smoothstep(.01-aa,.01+aa,d))*.13+.025*sin(floor(q.x)*3.+floor(q.y));',
  }[style]:{
   christmas:`float band=vFinishUV.y-1.62;
    float lower=1.-step(.0,band);
    float seam=1.-smoothstep(.012,.026,.5-abs(fract(vFinishUV.x/.58)-.5));
    diffuseColor.rgb=mix(diffuseColor.rgb,finishTrim,lower);
    diffuseColor.rgb*=1.-lower*(.073+seam*.26+.33*(1.-smoothstep(.08,.19,-band)));
    float rail=1.-smoothstep(.044,.057,abs(band+.02));
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.745,.464,.263)*(.86+.14*cos(band*65.)),rail);
    shade=-.31*(1.-smoothstep(.0,.34,4.56-vFinishUV.y));`,
   framed:'float rail=1.-smoothstep(.025,.05,abs(vFinishUV.y-.38));diffuseColor.rgb=mix(diffuseColor.rgb,finishTrim,rail);',
   stripe:'shade=step(.56,fract(vFinishUV.x/.32))*.15;',
   halloween:'float lower=1.-step(1.25,vFinishUV.y);float seam=1.-smoothstep(.012,.026,min(fract(vFinishUV.x/.58),1.-fract(vFinishUV.x/.58)));diffuseColor.rgb=mix(diffuseColor.rgb,finishTrim,lower);shade=-mix(step(.5,fract(vFinishUV.x/.45))*.22,seam*.28,lower);',
   dot:'vec2 q=vec2(vFinishUV.x/.42+mod(floor(vFinishUV.y/.42),2.)*.5,vFinishUV.y/.42);shade=(1.-smoothstep(.075,.105,length(fract(q)-.5)))*-.18;',
   panel:'float lower=1.-step(1.25,vFinishUV.y);float seam=1.-smoothstep(.012,.026,min(fract(vFinishUV.x/.58),1.-fract(vFinishUV.x/.58)));shade=-lower*(.12+seam*.08)+(1.-smoothstep(.02,.035,abs(vFinishUV.y-1.25)))*.16;',
   timber:'float f=fract(vFinishUV.x/.36);float aa=max(fwidth(f),.001);shade=-(1.-smoothstep(.018-aa,.018+aa,min(f,1.-f)))*.16+.025*sin(floor(vFinishUV.x/.36)*2.3);',
   tile:'vec2 f=fract(vFinishUV/.34);float d=min(min(f.x,1.-f.x),min(f.y,1.-f.y));float aa=max(fwidth(d),.001);shade=(1.-smoothstep(.018-aa,.018+aa,d))*.25;',
   spa:'float lower=1.-step(1.18,vFinishUV.y);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.21,.22,.26),lower);vec2 f=fract(vFinishUV/vec2(.8,.48));float d=min(min(f.x,1.-f.x),min(f.y,1.-f.y));float aa=max(fwidth(d),.001);shade=lower*(1.-smoothstep(.012-aa,.012+aa,d))*.12;',
  }[style];
  if(formula){m.onBeforeCompile=shader=>{
   shader.vertexShader='varying vec2 vFinishUV;\n'+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvFinishUV=uv;');
   shader.uniforms.finishTrim={value:new T.Color(trim)};
   shader.fragmentShader='uniform vec3 finishTrim;\nvarying vec2 vFinishUV;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>\nfloat shade=0.;${formula}\ndiffuseColor.rgb=mix(diffuseColor.rgb,shade>=0.?vec3(1.):vec3(0.),abs(shade));`);
  };m.customProgramCacheKey=()=>kind+'/'+style;}
  lighting?.decorate(m);
  materials.set(key,m);return m;
 }
 function mesh(g,mat,roomId){g.userData.owned=true;const m=new T.Mesh(g,mat);m.userData.roomId=roomId;m.receiveShadow=true;return m;}
 function panelGeometry(p,holes=[]){
  if(holes.length&&!p.arch)return new T.ShapeGeometry(subtractOpenings(p,holes).map(q=>{const s=new T.Shape();s.moveTo(q.lo,q.bottom);s.lineTo(q.hi,q.bottom);s.lineTo(q.hi,q.top);s.lineTo(q.lo,q.top);s.closePath();return s;}));
  const shape=new T.Shape();shape.moveTo(p.lo,p.top);shape.lineTo(p.lo,p.bottom);
  if(p.arch){const mid=(p.lo+p.hi)/2,w=(p.hi-p.lo)/2;for(let i=0;i<=24;i++){const a=Math.PI-i*Math.PI/24;shape.lineTo(mid+Math.cos(a)*w,p.bottom+Math.sin(a)*.24);}}
  else shape.lineTo(p.hi,p.bottom);
  shape.lineTo(p.hi,p.top);shape.closePath();return new T.ShapeGeometry(shape);
 }
 function add(room,home,catalog,wallView,lighting){
  const root=new T.Group();root.name='room-finishes';
  if(room.floorStyle&&room.floorStyle!=='original'){
   const [x,z,X,Z]=floorFinishBounds,g=new T.PlaneGeometry(X-x,Z-z),uv=g.attributes.uv;
   for(let i=0;i<uv.count;i++)uv.setXY(i,x+uv.getX(i)*(X-x),z+uv.getY(i)*(Z-z));
   const floor=mesh(g,material('floor',room.floorStyle,room.floor||'#dfc7ad',undefined,lighting),room.id);floor.rotation.x=-Math.PI/2;floor.position.y=.16;root.add(floor);
  }
  for(const p of wallFinishPanels(home,room,catalog)){
   const holes=windowOpenings(room,p.edge,catalog).map(o=>({...o,bottom:o.bottom-.15,top:o.top-.15}));
   const e=ROOM_EDGES[p.edge],g=panelGeometry(p,holes),pos=g.attributes.position,uv=g.attributes.uv;
   const inward=-Math.sign(e.at),flip=e.axis==='z'?inward:-inward;
   // ShapeGeometry has physical XY UVs. Orient the plane inward; maintain the
   // same along-wall coordinates when flipped, so arch openings stay aligned.
   for(let i=0;i<pos.count;i++){const along=pos.getX(i),y=pos.getY(i);uv.setXY(i,along,y);pos.setX(i,along*flip);}
   if(flip<0){const idx=g.index;for(let i=0;i<idx.count;i+=3){const v=idx.getX(i);idx.setX(i,idx.getX(i+2));idx.setX(i+2,v);}g.computeVertexNormals();}
   const wall=mesh(g,material('wall',room.wallStyle||'solid',room.wall,room.trim,lighting),room.id);
   wall.rotation.y=e.axis==='z'?(inward>0?0:Math.PI):(inward>0?Math.PI/2:-Math.PI/2);
   if(e.axis==='x'){wall.position.x=e.at+inward*.112;}else wall.position.z=e.at+inward*.112;
   wall.position.y=.15;wall.userData.boundaryEdge=p.edge;if(p.itemId)wall.userData.itemId=p.itemId;
   wall.visible=wallVisible(wallView,p.edge,p.internal);root.add(wall);
   if(['framed','spa','panel','christmas'].includes(room.wallStyle)&&p.bottom<.2&&p.top>4){
    const frame=new T.Group();frame.visible=wall.visible;frame.userData.boundaryEdge=p.edge;frame.userData.roomId=room.id;
    // Batch within this panel only. Door openings and cutaway visibility still
    // belong to the original wall segment. The two-tone trim uses linear RGB.
    const pieces=[],christmas=room.wallStyle==='christmas',cap=christmas?'#f9d3ab':room.trim;
    const add=(along,y,width,height,color)=>{
     const geo=new RoundedBoxGeometry(width,height,.16,1,.018);
     geo.translate(e.axis==='x'?-along:along,y,0);
     if(christmas){
      const tint=new T.Color(color||'#624336'),rgb=new Float32Array(geo.attributes.position.count*3);
      for(let i=0;i<rgb.length;i+=3)tint.toArray(rgb,i);
      geo.setAttribute('color',new T.BufferAttribute(rgb,3));
     }
     pieces.push(geo);
    };
    for(const x of [p.lo+.08,p.hi-.08]){
     if(christmas){add(x,.95,.16,1.64,room.trim);add(x,3.22,.16,2.9,cap);}
     else add(x,2.4,.16,4.55,cap);
    }
    add((p.lo+p.hi)/2,4.6,p.hi-p.lo,.18,cap);
    const trim=christmas?material('trim','two-tone','#ffffff',undefined,lighting):material('trim','solid',room.trim||'#624336',undefined,lighting);
    if(christmas)trim.vertexColors=true;
    const joined=mergeGeometries(pieces);pieces.forEach(g=>g.dispose());
    frame.add(mesh(joined,trim,room.id));
    frame.rotation.y=e.axis==='z'?0:Math.PI/2;frame.position[e.axis]=e.at+inward*.18;root.add(frame);
   }
  }
  return root;
 }
 function extendedFloor(room){
  const g=new T.PlaneGeometry(80,80),uv=g.attributes.uv;
  for(let i=0;i<uv.count;i++)uv.setXY(i,(uv.getX(i)-.5)*80,(uv.getY(i)-.5)*80);
  const floor=new T.Mesh(g,material('floor',room.floorStyle&&room.floorStyle!=='original'?room.floorStyle:'wood',room.floor||'#dfc7ad'));
  floor.rotation.x=-Math.PI/2;floor.position.y=.16;floor.receiveShadow=true;floor.raycast=()=>{};floor.userData.borrowedMaterial=true;return floor;
 }
 return {add,extendedFloor,begin(){used.clear();},end(){for(const [key,m]of materials)if(!used.has(key)){m.dispose();materials.delete(key);}},dispose(){for(const m of materials.values())m.dispose();materials.clear();},get count(){return materials.size;}};
}
