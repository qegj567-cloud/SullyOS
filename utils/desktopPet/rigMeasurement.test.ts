// @vitest-environment jsdom
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {expect,it,vi} from 'vitest';

const studio=resolve('public/like520/vector-studio');
const load=(file:string)=>import(resolve(studio,file+'.js').replaceAll('\\','/'));
const {mountPuppet,measureBody}=await load('motions/rig');
const {figurePath}=await load('figure');
const {svg}=await load('geometry');
const {createSullyProject}=await load('sullyLook');
const figures={bodies:JSON.parse(readFileSync(resolve(studio,'pieces/bodies.json'),'utf8'))};

type Edit={x?:number; y?:number; bends?:number[]; texture?:string; color?:string};
function actor(body:string,edits:Record<string,Edit>,sleeveEdge?:number){
    // Use the actual body paths. jsdom lacks SVG measurement, so supply a
    // known ellipse for any path the rig chooses to sample.
    const sample=vi.fn((t:number)=>({
        matrixTransform:({e,f}:DOMMatrix)=>({x:230+80*Math.cos(t)+e,y:110+60*Math.sin(t)+f}),
    }));
    const sleeveSample=vi.fn((t:number)=>({
        matrixTransform:()=>({x:230,y:t===sleeveEdge?500:10}),
    }));
    const parts=new Map();
    const template={cloneNode(){
        const root=svg('svg'),stage=svg('g',{'data-preview-character':''}),layer=svg('g',{'data-figure':'body'});
        root.append(stage);
        stage.append(layer);
        for(const part of figures.bodies[body]){
            const id=body+':'+part.key,edit=edits[id] || {};
            parts.set(id,part);
            const node=svg('g',{'data-figure-part':id});
            const matrix={a:1,b:0,c:0,d:1,e:edit.x || 0,f:edit.y || 0};
            Object.defineProperty(node,'transform',{value:{baseVal:{consolidate:()=>({matrix})}}});
            const path=svg('path',{d:figurePath(part,edit),fill:edit.color || part.color});
            path.getTotalLength=()=>2*Math.PI;
            path.getPointAtLength=sample;
            node.append(path);
            layer.append(node);
        }
        if(sleeveEdge!==undefined){
            const cloth=svg('g',{'data-figure':'clothes','data-figure-plane':'clothesBack'});
            const piece=svg('g',{'data-figure-part':'leftSleeve'});
            const path=svg('path');
            path.getTotalLength=()=>48;
            path.getPointAtLength=sleeveSample;
            Object.defineProperty(piece,'transform',{value:{baseVal:{consolidate:()=>({matrix:{}})}}});
            parts.set('leftSleeve',{id:'leftSleeve',slot:'sleeve',key:'left'});
            piece.append(path);cloth.append(piece);stage.append(cloth);
        }
        return root;
    }};
    const model={project:{figure:{body,edits}},figures,template,parts};
    const rig=(flat:boolean)=>mountPuppet(document.createElement('div'),model,flat);
    return {sample,sleeveSample,rig,mount:(flat:boolean)=>rig(flat).L};
}

it('默认 Sully 肤色和贴图沿用素体几何，不逐个重新采样',()=>{
    const edits=createSullyProject().figure.edits;
    edits['01:torso'].texture='data:image/png;base64,AA==';
    const {sample,mount}=actor('01',edits);
    const expected=measureBody(figures,'01');
    const first=mount(false);
    expect(first).toEqual(expected);
    first.head[0]=0;
    first.armL.joint[0]=0;
    expect(mount(true)).toEqual(expected);
    expect(figures.bodies['01'].find((part:{key:string})=>part.key==='head').bounds[0]).not.toBe(0);
    expect(sample).not.toHaveBeenCalled();
});

it.each([true,false])('平面和全身动作只量一次已改过的轮廓或位姿，换造型重新量取（先平面 %s）',flat=>{
    const {sample,mount}=actor('02',{'02:head':{bends:[20]},'02:torso':{y:15}});
    const first=mount(flat);
    expect(first.head).toEqual([150,50,310,170]);
    expect(first.torso).toEqual([150,65,310,185]);
    expect(sample).toHaveBeenCalledTimes(400);
    first.chin[1]=0;
    expect(mount(!flat).chin).toEqual([230,170]);
    expect(sample).toHaveBeenCalledTimes(400);
    const next=actor('02',{'02:head':{x:6}});
    expect(next.mount(flat).chin).toEqual([236,170]);
    expect(next.sample).toHaveBeenCalledTimes(200);
});

it('长袖越过阈值即可结束，临界处仍检查原有的全部袖口采样点',()=>{
    const long=actor('01',{},24);
    expect(long.rig(false).root.querySelector('[data-short-sleeve]')).toBeNull();
    expect(long.sleeveSample).toHaveBeenCalledTimes(2);
    const late=actor('01',{},47);
    expect(late.rig(false).root.querySelector('[data-short-sleeve]')).toBeNull();
    expect(late.sleeveSample).toHaveBeenCalledTimes(48);
    const short=actor('01',{},-1);
    expect(short.rig(false).root.querySelector('[data-short-sleeve]')).not.toBeNull();
    expect(new Set(short.sleeveSample.mock.calls.map(([t])=>t)).size).toBe(48);
});
