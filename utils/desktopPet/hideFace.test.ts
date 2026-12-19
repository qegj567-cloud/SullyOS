import {resolveObjectURL} from 'node:buffer';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {prepareReactions} from './prepareReactions';
import {reactions} from './stickerCatalog';

// Trace both branches of the real workshop renderer. A missing image normally
// falls through to the hand-drawn sheet, which includes entire alternate faces.
const copies: string[] = [];
const layers = vi.hoisted((): string[] => []);
const wardrobe = vi.hoisted(() => ({wearingSleepCap:false}));
vi.mock('./runtime', () => ({
  loadPetRuntime: async () => ({
    stickerLayers: async (project:{version?:number;eyesOverHair?:boolean;selected?:Record<string,string|null>}) => ({
      eyesOverHair:project.version!==17 && project.eyesOverHair!==false,
      browsOverHair:(project.version ?? 19)>=19 && project.eyesOverHair!==false,
      wearingSleepCap:wardrobe.wearingSleepCap,
      sources:{skin:'skin', eyes:'eyes', brows:'brows', faceWear:'faceWear', hat:'ownHat',
        ...(project.selected?.earhair!==null && {earhair:'earhair'}),
        ...(project.selected?.fronthair!==null && {fronthair:'fronthair'})},
    }),
  }),
}));
vi.mock('./sullyReactions.json', () => ({
  default: {mouth:'mouth', iris:'iris', lid:'lid', brows:'brows', earhair:'earhair'},
}));
vi.mock('./drawParts', () => ({
  prepareDrawing: () => (_ctx: unknown, key: string) => layers.push(key),
}));

beforeEach(() => {
  wardrobe.wearingSleepCap=false;
  vi.stubGlobal('Image', class {
    src = '';
    async decode() {this.src = await resolveObjectURL(this.src)!.text();}
  });
  vi.stubGlobal('Path2D', class {});
  copies.length = 0;
  vi.stubGlobal('document', {createElement: () => {
    const canvas = {width:300, height:150, parts:[] as string[]};
    const context = {
      ...Object.fromEntries(('translate rotate scale beginPath closePath rect roundRect ellipse arc clip ' +
        'fill stroke moveTo lineTo quadraticCurveTo').split(' ').map(k => [k, () => {}])),
      canvas, stack:[] as [number,string][], globalAlpha:1, globalCompositeOperation:'source-over',
      mask:false,
      getTransform: () => ({}),
      setTransform(matrix:unknown) {if (typeof matrix==='object') this.mask=true;},
      clearRect() {canvas.parts.length=0;if (this.mask) copies.push('clear');},
      save() {this.stack.push([this.globalAlpha,this.globalCompositeOperation]);},
      restore() {[this.globalAlpha,this.globalCompositeOperation] = this.stack.pop()!;},
      createLinearGradient: () => ({addColorStop() {}}),
      drawImage(image:{src?:string;parts?:string[]}) {
        if (!image.src && this.mask) copies.push(this.globalCompositeOperation+':combined');
        else if (!image.src) {
          if(this.globalAlpha===1)layers.push(...image.parts!);
          copies.push('opacity:'+this.globalAlpha);
        }
        else if (this.mask) {
          canvas.parts.push(image.src);
          copies.push(this.globalCompositeOperation+':'+image.src);
        }
        else layers.push(image.src);
      },
      set strokeStyle(color: string) {if (color === '#ff8692') layers.push('blush');},
    };
    return Object.assign(canvas, {getContext: () => context});
  }});
});
afterEach(() => vi.unstubAllGlobals());

function trace(draw: Awaited<ReturnType<typeof prepareReactions>>, index: number) {
  layers.length = 0;
  const scene = reactions[index];
  draw(index, scene.start / scene.frames);
  return layers.slice();
}

it.each([false,true])('戴睡帽时只跳过晚安动作附加的三片帽子，保留自带头饰和其他道具（专属表情 %s）',async sully=>{
  const signal=new AbortController().signal;
  const normal=await prepareReactions({},sully,signal);
  wardrobe.wearingSleepCap=true;
  const worn=await prepareReactions({},sully,signal);
  const cap=['67','68','69'];
  for(const [i,scene] of reactions.entries()){
    const before=trace(normal,i);
    if(scene.pose==='reaction-night'){
      expect(before).toEqual(expect.arrayContaining([...cap,'ownHat','71','72','73']));
      expect(trace(worn,i)).toEqual(before.filter(key=>!cap.includes(key)));
    }else expect(trace(worn,i),scene.name).toEqual(before);
  }
});

it('隐藏五官覆盖所有动作的原眼、手绘表情、腮红和泪滴，保留面具、手和道具', async () => {
  const signal = new AbortController().signal;
  const normal = await prepareReactions({}, false, signal);
  const hidden = await prepareReactions({hideFace:true}, false, signal);
  const expressions = new Set((
    'eyes brows sclera iris lid glint mouth sl sr sm weep dropR morningEyes dozeEyes hugFace sweetSmile ' +
    'smallFrown singEyes hugEyes dizzyEyes 13 34 70 90 135 155 s0 s1 s2 s3 s4 s5 blush'
  ).split(' '));
  const facial = (key: string) => expressions.has(key) || key.startsWith('reaction-face-');
  for (const [i, scene] of reactions.entries()) {
    const before = trace(normal, i);
    expect(before.some(facial), scene.name).toBe(true);
    const after = trace(hidden, i);
    expect(after, scene.name).toEqual(before.filter(key => !facial(key)));
    expect(after, scene.name).toEqual(expect.arrayContaining(['skin', 'fronthair', 'faceWear']));
  }
});

it('单独关眼不会关掉嘴巴，单独关嘴仍显示眼睛，独立效果不遮住手和面饰',async()=>{
  const render=(hiddenFeatures:Record<string,boolean>)=>prepareReactions({hiddenFeatures},true,new AbortController().signal);
  const at=(draw:Awaited<ReturnType<typeof render>>,pose:string)=>trace(draw,reactions.findIndex(s=>s.pose===pose));
  const noEyes=await render({eyes:true}), noMouth=await render({mouth:true}), noEffects=await render({effects:true});
  for(const [i,scene] of reactions.entries()){
    const eyeTrace=trace(noEyes,i);
    expect(eyeTrace,scene.name).toContain('faceWear');
    for(const k of ['iris','eyes','sclera','glint','lid','sl','sr','singEyes','dizzyEyes','morningEyes','dropR'])
      expect(eyeTrace,scene.name).not.toContain(k);
    const mouthTrace=trace(noMouth,i);
    for(const k of ['mouth','sm','90','sweetSmile','smallFrown'])expect(mouthTrace,scene.name).not.toContain(k);
    expect(trace(noEffects,i),scene.name).not.toContain('blush');
  }
  expect(at(noEyes,'reaction-melon')).toEqual(expect.arrayContaining(['mouth','brows']));
  expect(at(noEyes,'reaction-karaoke')).toContain('90');
  expect(at(noMouth,'reaction-karaoke')).toContain('singEyes');
  expect(at(noMouth,'reaction-melon')).toContain('iris');
  expect(at(await render({brows:true}),'reaction-melon')).not.toContain('brows');
});

it('旧表情导出也严格按布尔值隐藏，不被专属眼嘴覆盖', async () => {
  const native = reactions.findIndex(scene => scene.pose === 'reaction-melon');
  for (const hideFace of [undefined, false, 'true', true]) {
    const draw = await prepareReactions({hideFace}, true, new AbortController().signal);
    const painted = trace(draw, native);
    expect(painted).toEqual(expect.arrayContaining(['earhair', 'faceWear', '120', '121', '122']));
    for (const key of ['iris', 'mouth', 'brows']) expect(painted.includes(key)).toBe(hideFace !== true);
  }
});

it('三组表情按五官、耳发、刘海、面饰顺序绘制原始图层', async () => {
  const eyeLayer=/^(eyes|brows|sclera|iris|lid|glint|sl|sr|weep|hugFace|\w+Eyes|reaction-face-\d+|13|34|70|135|155)$/;
  for (const [project,sully] of [[{},false],[{version:17},false],[{version:18},true]] as const) {
    const draw=await prepareReactions(project,sully,new AbortController().signal);
    for (const [i,scene] of reactions.entries()) {
      const painted=trace(draw,i);
      const ear=painted.indexOf('earhair');
      // 「灵魂出窍」等道具在角色正面另画一张小脸，只检查桌宠本人。
      const face=painted.slice(0,painted.indexOf('fronthair')).reduce((last,key,index)=>eyeLayer.test(key)?index:last,-1);
      expect(face,scene.name).toBeGreaterThan(painted.indexOf('skin'));
      expect(ear,scene.name).toBeGreaterThan(face);
      expect(painted.indexOf('fronthair'),scene.name).toBeGreaterThan(ear);
      expect(painted.indexOf('faceWear'),scene.name).toBeGreaterThan(painted.indexOf('fronthair'));
    }
  }
});

it('眉眼按耳发和刘海的联合遮罩只透一次，分别响应隐藏，旧造型仍只透眼', async () => {
  for (const [project, sully, eyes, singleMask] of [
    [{}, false, ['brows','eyes']],
    [{version:18}, false, ['eyes'], ['destination-out:earhair','destination-in:fronthair']],
    [{version:18,selected:{fronthair:null}}, false, null],
    [{version:17}, false, null],
    [{eyesOverHair:true}, true, ['brows','iris','lid']],
    [{eyesOverHair:false}, false, null],
    [{hiddenFeatures:{eyes:true}}, true, ['brows']],
    [{hiddenFeatures:{brows:true}}, false, ['eyes']],
    [{hiddenFeatures:{eyes:true,brows:true}}, true, null],
    [{version:18,hiddenFeatures:{eyes:true}}, false, null],
    [{selected:{earhair:null}}, false, ['brows','eyes'], ['destination-in:fronthair']],
    [{selected:{fronthair:null}}, false, ['brows','eyes'], ['destination-in:earhair']],
    [{selected:{fronthair:null,earhair:null}}, false, null],
  ] as const) {
    const draw = await prepareReactions(project, sully, new AbortController().signal);
    for (const pose of ['reaction-melon','reaction-peek','reaction-tv','reaction-sleepy']) {
      copies.length = 0;
      trace(draw, reactions.findIndex(scene => scene.pose===pose));
      const clear = pose==='reaction-melon' ? [] : ['clear'];
      const mask = singleMask ?? [...clear,'source-over:earhair','source-over:fronthair','opacity:1','destination-in:combined'];
      expect(copies, pose).toEqual(eyes && pose!=='reaction-sleepy'
        ? [...clear, ...eyes.map(id=>'source-over:'+id), ...mask, 'opacity:0.4'] : []);
    }
  }
});
