import {sampleRings,warpPath} from './curves.js';
import {extraProfiles} from './eyeProfilesV3.js';

// The face was repositioned in the 2048 px template. Convert vertical
// deltas through the fixed head mount, never through the new ear bounds.
const unit=241/(4*159.9);
const shifts={eyes:-19*unit,nose:-20*unit,mouth:-10*unit};
export function faceShift(project,part){
  if(project?.artVersion===3)return shifts[part] || 0;
  if(!(project?.artVersion>=4) || part!=='nose')return 0;
  // The v10 lift is one head unit in addition to the original four template pixels.
  return -4*unit-(project.artVersion>=10?1:0);
}

// V4 starts at the original height. One uniform scale about the centre
// of the old face bounds moves the centres of the features together too.
const reduction=.02;
const compact={x:237.5*reduction,y:257*reduction,scale:1-reduction};
export function faceTransform(project,part){
  const y=faceShift(project,part);
  if(project?.artVersion>=4)return 'translate('+compact.x+' '+(compact.y+y)+') scale('+compact.scale+')';
  return y?'translate(0 '+y+')':'';
}
export function facePose(head,project,part){
  const y=faceShift(project,part);
  if(project?.artVersion>=4)return head.translate(compact.x,compact.y+y).scale(compact.scale);
  return y?head.translate(0,y):head;
}

// Each socket has its own fixed origin inside the face. Moving a pupil,
// blinking or changing the lash must not pull the other eye towards it.
function eyeMount(project,side){
  const left=side==='left',revised=project.artVersion>=5;
  const scale=.96*.98*(revised?1.01:1);
  // Offset by one head unit after the face scale. The eight-pixel lift
  // and the centres on the vertical axis stay fixed across eye sizes.
  const inward=revised?(left?1:-1)/compact.scale:0;
  return {x:(1-scale)*(left?180:295)+inward,y:(1-scale)*269-8*unit/compact.scale,scale};
}
export function eyeTransform(project,side){
  if(!(project?.artVersion>=4))return '';
  const {x,y,scale}=eyeMount(project,side);
  return 'translate('+x+' '+y+') scale('+scale+')';
}
export function eyePose(assembly,project,key){
  if(!(project?.artVersion>=4) || key.endsWith('-brow'))return assembly;
  const {x,y,scale}=eyeMount(project,key.split('-')[0]);
  return assembly.translate(x,y).scale(scale);
}

// An individual lash or iris is an edit source only. It must never become
// a whole-eye selection or replace the frame used for the opposite side.
export const extraEyes=Object.keys(extraProfiles).map(id=>({id,name:id.slice(-2)}));
export function isExtraEye(id,key){
  return typeof id==='string' && Object.hasOwn(extraProfiles,id) &&
    /^(left|right)-(upper|iris)$/.test(key) && Object.hasOwn(extraProfiles[id],key.split('-')[1]);
}

// The 01/02 reference is in the same 472-unit head space as the existing
// editor. Keep every iris centred on (180, 269) and reflect around x=237.5.
// Keep the lid centre near (189, 239) across styles, including the closed
// expression. Only the arc, thickness and span vary between presets.
const profiles={
  eyes_01:{
    iris:'M158,258 C158,245 166,242 180,242 C194,242 202,245 202,258 C202,270 201,281 198,289 C196,295 188,296 180,296 C170,296 164,294 162,287 C160,279 158,267 158,258Z',
    upper:'M122,272 C127,261 138,255 148,252 C152,240 156,242 166,247 C188,245 209,251 219,263 C222,267 217,267 213,266 C186,258 159,262 124,273 C122,274 121,274 122,272Z',
    lower:'M129,284 C127,281 136,278 137,281 C138,283 130,286 129,284Z M133,292 C131,290 140,284 141,286 C142,288 135,293 133,292Z',
    lid:'M180,235 C185,234 199,240 199,244 C199,246 185,239 180,236 C179,236 179,235 180,235Z',
    brow:'M137,203 C137,197 188,208 201,221 C204,224 201,225 198,224 C173,213 149,207 139,205 C138,205 137,204 137,203Z',
  },
  eyes_02:{
    iris:'M159,267 C159,252 166,246 180,246 C195,246 201,252 201,267 C201,285 197,292 180,292 C164,292 159,286 159,267Z',
    upper:'M131,262 C135,258 141,258 145,255 C149,247 154,251 161,252 C175,249 196,248 207,251 C213,252 216,261 212,263 C206,266 190,262 172,265 C151,268 132,278 127,273 C124,270 127,264 131,262Z',
    lower:'M140,287 C140,283 145,283 145,286 C145,290 140,291 140,287Z M151,292 C151,288 155,287 155,290 C155,293 151,295 151,292Z',
    lid:'M168,239 C174,234 201,234 208,239 C212,242 208,243 204,242 C193,240 181,240 171,242 C168,243 166,241 168,239Z',
    brow:'M142,228 C156,211 190,201 210,202 C213,202 213,204 210,204 C188,206 161,214 144,229 C142,231 140,231 142,228Z',
  },
  eyes_03:{
    iris:'M156,269 C156,255 166.5,245 180,245 C193.5,245 204,255 204,269 C204,283 193.5,293 180,293 C166.5,293 156,283 156,269Z',
    upper:'M133,267 C134,262 138,257 143,253 C143,243 146,241 162,245 C177,240 205,239 213,244 C222,250 215,256 205,256 C185,255 171,260 157,269 C146,276 129,285 133,267Z',
    lower:'M138,286 C138,282 142,282 142,286 C142,289 138,289 138,286Z M142,291 C142,288 146,288 146,291 C146,294 142,294 142,291Z',
    lid:'M171,239 C181,234 199,234 208,237 C210,238 209,239 207,239 C195,238 184,238 172,242 C169,243 168,241 171,239Z',
    brow:'M153,226 C162,219 183,208 198,209 C200,209 199,210 198,211 C186,215 171,220 155,230 C152,232 150,229 153,226Z',
  },
  eyes_04:{
    upper:'M130,269 C133,259 147,262 154,257 C159,253 162,252 170,257 C188,257 211,264 213,275 C215,283 207,282 200,280 C180,274 159,279 141,279 C134,279 127,277 130,269Z',
    lid:'M177,233 C185,232 200,238 202,243 C203,245 202,245 199,244 C194,241 183,238 177,237 C174,237 174,234 177,233Z',
    brow:'M144,225 C154,218 185,202 197,205 C200,206 201,209 199,209 C187,208 163,220 147,229 C144,231 141,229 144,225Z',
  },
  eyes_05:{
    iris:'M157,271 C157,254 167,244 180,244 C193,244 203,254 203,271 C203,287 193,294 180,294 C167,294 157,287 157,271Z',
    upper:'M131,262 C134,255 140,249 151,246 C153,236 155,237 169,245 C187,245 211,253 218,267 C222,275 219,277 210,273 C185,261 166,259 141,269 C132,273 127,271 131,262Z',
    lower:'M139,281 C138,278 144,277 144,280 C145,283 139,285 139,281Z M143,290 C142,287 147,284 148,287 C148,289 144,293 143,290Z',
    lid:'M181,235 C187,234 196,237 198,241 C199,243 197,244 195,243 C192,241 187,239 182,238 C179,238 178,236 181,235Z',
    brow:'M166,208 C179,207 205,214 210,221 C212,224 210,225 208,224 C194,215 181,212 166,211 C163,211 163,208 166,208Z',
  },
  eyes_06:{
    iris:'M157,268 C157,255 166,245 180,245 C194,245 203,255 203,268 C203,280 191,293 180,293 C169,293 157,280 157,268Z',
    upper:'M132,257 C136,253 141,253 145,252 C149,247 150,249 158,250 C173,250 193,249 202,252 C209,254 212,258 216,263 C200,261 168,260 149,263 C147,269 146,269 141,266 C137,264 129,260 132,257Z',
    lower:'M141,282 C141,279 146,279 146,282 C146,284 141,285 141,282Z M147,288 C147,285 152,285 152,288 C152,291 147,291 147,288Z',
    lid:'M166,238 C178,236 202,237 213,239 C214,240 213,241 212,241 C200,240 179,240 166,240 C164,240 164,239 166,238Z',
    brow:'M138,224 C156,214 190,204 210,206 C212,206 212,207 210,207 C188,210 161,216 139,225 C137,226 136,225 138,224Z',
  },
  eyes_07:{
    iris:'M157,264 C154,252 164,247 180,247 C196,247 206,252 203,264 L197,288 C196,291 195,291 191,291 L169,291 C165,291 164,291 163,288Z',
    upper:'M129,264 C134,256 145,252 157,249 C160,238 165,242 170,246 C189,244 204,244 213,253 C209,259 201,257 180,260 C150,264 149,272 141,270 C134,269 124,272 129,264Z',
    lower:'M145,281 C143,279 149,276 150,278 C151,280 146,283 145,281Z M149,286 C147,284 152,281 153,283 C154,285 150,288 149,286Z',
    lid:'M170,238 C179,235 201,236 208,240 C209,241 208,242 207,242 C198,240 184,239 171,241 C168,242 167,239 170,238Z',
    brow:'M142,220 C155,212 191,203 204,206 C206,206 206,207 204,207 C183,209 161,215 143,222 C141,223 139,222 142,220Z',
  },
};

// Keep the original catalog immutable; legacy projects and freshly created
// projects can share the same loaded assets on a desktop-pet stage.
const prepared=new WeakMap();
// Move the lowest anchor of iris 06 and both of its handles three units
// inward. The two upper arcs and both side tangents retain their positions.
const tuckedIris06='M157,268 C157,255 166,245 180,245 C194,245 203,255 203,268 C203,280 194,293 183,293 C172,293 157,280 157,268Z';
const tuckedIrises=new WeakMap();
const enlargedLashes=new WeakMap();
const thickerLashes=new WeakMap();
const extraShapes=new Map();
// Work on the left master before mirroring. Ease into the 20% reduction
// over the first 12 units past the pupil, without moving the outer wing.
function shortenInnerLash([x,y]){
  const inward=Math.max(0,x-180);
  const t=Math.min(1,inward/12);
  return [x-.2*inward*t*(2-t),y];
}
export function extraEyeShape(id,key,project){
  if(!isExtraEye(id,key))return;
  const trim=project?.artVersion>=4 && id==='eyes_upper08';
  const taller=project?.artVersion>=12 && id==='eyes_upper12';
  const cacheKey=id+':'+key+(trim?':v4':taller?':v12':'');
  if(!extraShapes.has(cacheKey)){
    let path=extraProfiles[id][key.split('-')[1]];
    if(trim)path=warpPath(path,shortenInnerLash);
    if(taller){
      // Keep the lower tip of the wing in place as the lash line rises.
      const bottom=Math.max(...sampleRings(path).flat().map(([,y])=>y));
      path=warpPath(path,([x,y])=>[x,bottom+(y-bottom)*1.08]);
    }
    extraShapes.set(cacheKey,prepareProfile({key},path));
  }
  return extraShapes.get(cacheKey);
}
export function eyeProfile(id,shape,project){
  const [,kind]=shape.key.split('-');
  const source=profiles[id]?.[kind] || extraProfiles[id]?.[kind];
  if(!source)return shape;
  if(project?.artVersion>=11 && id==='eyes_06' && kind==='iris'){
    return tuckedIrises.get(shape) || prepareProfile(shape,tuckedIris06,tuckedIrises);
  }
  const base=prepared.get(shape) || prepareProfile(shape,source);
  if(!(project?.artVersion>=5) || id!=='eyes_06' || kind!=='upper')return base;
  // Grow only the ink around its own centre. Keep its new bounds available
  // to the opening, the automatic white, highlights and selection handles.
  const thicker=project.artVersion>=6;
  const cache=thicker?thickerLashes:enlargedLashes;
  if(!cache.has(shape)){
    const [l,t,r,b]=base.bounds,cx=(l+r)/2,cy=(t+b)/2;
    const sx=1.03*(thicker?1.04:1),sy=1.03*(thicker?1.12:1);
    const path=warpPath(base.path,([x,y])=>[cx+(x-cx)*sx,cy+(y-cy)*sy]);
    cache.set(shape,profileWithBounds(shape,path));
  }
  return cache.get(shape);
}
function prepareProfile(shape,source,cache=prepared){
  const side=shape.key.split('-')[0];
  const path=side==='right'?source.replace(/(\d+(?:\.\d+)?),/g,(_,x)=>475-x+','):source;
  const result=profileWithBounds(shape,path);
  cache.set(shape,result);
  return result;
}
function profileWithBounds(shape,path){
  const points=sampleRings(path).flat(),xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  const bounds=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
  return {...shape,path,neutralPath:path,bounds};
}
