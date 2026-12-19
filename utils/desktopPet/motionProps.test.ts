// @vitest-environment jsdom
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {expect,it} from 'vitest';

const studio=resolve('public/like520/vector-studio');
const load=(name:string)=>import(resolve(studio,name+'.js').replaceAll('\\','/'));
const {mountPuppet}=await load('motions/rig');
const {poses}=await load('motions/poses');
const {svg}=await load('geometry');
const figures={bodies:JSON.parse(readFileSync(resolve(studio,'pieces/bodies.json'),'utf8'))};

function flatRig(body:string){
    const template=svg('svg');
    template.innerHTML=`<g data-preview-character><g data-figure="body"><g data-figure-part="${body}:head"><path fill="#fed"/></g></g></g>`;
    const rig=mountPuppet(document.createElement('div'),{project:{figure:{body}},template,figures,parts:new Map()},true);
    const pose=(id:string,t:number)=>poses.find((p:{id:string})=>p.id===id).at(t,rig.L);
    return {root:rig.root as SVGSVGElement,draw:(id:string,t:number)=>rig.apply(pose(id,t)),
        question:(t:number,previous?:Element)=>pose('think',t).props(null,rig.L,previous)[0] as SVGTextElement};
}

it.each(['01','02'])('素体 %s 连续敲键时电脑没有变更，打瞌睡只移动原有的 Z，换动作会清除旧道具',body=>{
    const {root,draw}=flatRig(body);
    draw('study',0);
    const laptop=root.querySelector('[data-study-laptop]')!;
    const props=laptop.parentElement!;
    const mutations=new MutationObserver(()=>{});
    mutations.observe(props,{childList:true,subtree:true,attributes:true});
    try{
        const palm=root.querySelector('[data-resting-hands] > g')!;
        const rest=palm.getAttribute('transform');
        draw('study',.1);
        expect(palm.getAttribute('transform')).not.toBe(rest);
        for(let i=1;i<=240;i++)draw('study',i/60);
        expect(mutations.takeRecords()).toHaveLength(0);
        expect(props.firstElementChild).toBe(laptop);
        draw('doze',0);
        expect(props.contains(laptop)).toBe(false);
        const glyphs=[...props.children];
        expect(glyphs.map(g=>g.textContent)).toEqual(['Z','Z','Z']);
        expect(glyphs[0].getAttribute('opacity')).toBe('0');
        mutations.takeRecords();
        draw('doze',2);
        expect(glyphs[0].getAttribute('opacity')).toBe('1');
        expect(mutations.takeRecords().some(r=>r.type==='childList')).toBe(false);
        draw('doze',2);
        expect(mutations.takeRecords()).toHaveLength(0);
        draw('hideChat',0);
        expect(props.childElementCount).toBe(0);
        draw('study',0);
        expect(props.querySelectorAll('[data-study-laptop]')).toHaveLength(1);
    }finally{mutations.disconnect();}
});

it('歪头时复用问号，切换时不复用其他动作的道具',()=>{
    const {question}=flatRig('01');
    const other=svg('path',{'data-heart':''});
    const glyph=question(0,other);
    expect(glyph).not.toBe(other);
    expect(glyph.textContent).toBe('?');
    const y=glyph.getAttribute('y');
    expect(question(.65,glyph)).toBe(glyph);
    expect(glyph.getAttribute('y')).not.toBe(y);
    expect(question(3.9,glyph)).toBe(glyph);
    expect(Number(glyph.getAttribute('opacity'))).toBeLessThan(1);
});
