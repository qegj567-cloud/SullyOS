// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import sheet from './handDrawn.svg?raw';
import {faceContours,prepareDrawing} from './drawParts';
import type {FaceFeature} from './faceVisibility';

afterEach(()=>vi.unstubAllGlobals());

it('每张合画表情的每一条子路径都有归属，隐藏后仍保留其余轮廓',()=>{
  const svg=new DOMParser().parseFromString(sheet,'image/svg+xml');
  vi.stubGlobal('Path2D',class {constructor(public d:string){}});
  const drawn:string[]=[];
  const paint=(path:{d:string})=>drawn.push(...path.d.match(/M[^M]*/g)!);
  const ctx={save(){},restore(){},scale(){},translate(){},fillRect(){},clip:paint,fill:paint} as unknown as CanvasRenderingContext2D;
  const render=(hidden:FaceFeature[])=>prepareDrawing(null,undefined,undefined,new Set(hidden));
  const eyeOff=render(['eyes']),mouthOff=render(['mouth']),browOff=render(['brows']);
  for(const [key,tags] of Object.entries(faceContours)){
    const paths=[...svg.getElementById('part-'+key)!.querySelectorAll('path')];
    expect(paths.length,key).toBe(tags.length);
    const parts=paths.flatMap((node,i)=>{
      const lines=node.getAttribute('d')!.match(/M[^M]*/g)!;
      expect(lines.length,key).toBe(tags[i].length);
      return lines.map((line,j)=>({line,part:tags[i][j]}));
    });
    for(const [draw,skip] of [[eyeOff,'et'],[mouthOff,'m'],[browOff,'b']] as const){
      drawn.length=0;
      draw(ctx,key);
      expect(drawn.sort(),key).toEqual(parts.filter(p=>!skip.includes(p.part)).map(p=>p.line).sort());
    }
    expect(parts.some(p=>p.part==='m'),key).toBe(true);
    expect(parts.some(p=>p.part==='e'),key).toBe(true);
  }
});
