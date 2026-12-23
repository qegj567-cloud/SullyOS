import { afterEach, describe, expect, it, vi } from 'vitest';
import { GLASS_MOTIFS } from '../GlassArt';
import {
    appendReplay, blank, clearSheet, clipLine, companion, coverage, endOf, inspect, isSheet, joinStamp,
    openingGesture, openStamp, partnerLead, renderKey, replay, seed, stamp, stroke, touches, undo, vacant, visible, writeText,
    type Sheet,
} from './ink';
import { asset, illustrate, knownMotif } from './stencils';
import { painting, samePixels } from './studio';
import { wipe } from './mist';

const at=(x:number,y:number,t=0)=>({x,y,t});
const gesture=[at(.17,.9),at(.5,.75,127),at(.82,.87,503)];
const mark=()=>stroke([],gesture,'pen',210);
const example=()=>writeText(companion(mark(),'小狗',500),'一二三',at(.5,.6),3100);
const refresh=(s:Sheet):Sheet=>JSON.parse(JSON.stringify(s));

describe('The sixth minute · window vectors',()=>{
    it('places the opening drawing on the other side and never invents a player mark',()=>{
        const original=seed();
        expect(isSheet(original)).toBe(true);
        expect(original[0]).toMatchObject({source:'seed',by:'partner',motif:'纸飞机'});
        expect(replay(original,'me')).toEqual([]);
        expect(undo(original)).toBe(original);
        expect(replay(original,'partner')[0]).toMatchObject({
            original:'opening',source:'replay',by:'partner',triggeredBy:'me',
        });
        expect(companion(blank(),'__proto__')[0].motif).toBe('雪人');
    });
    it('keeps the original opening until the player actually opens the window',()=>{
        const initial=seed();
        expect(openingGesture(initial)).toBe('open');
        const miss=stroke(initial,[at(.08,.76)],'erase',1300,undefined,.158,true);
        expect(openingGesture(miss)).toBe('miss');
        const both=stroke(miss,[at(.05,.3),at(.95,.42,300)],'erase',1700,undefined,.158,true);
        expect(openingGesture(refresh(both))).toBe('erase');
        expect(openingGesture(stroke(both,[at(.08,.76)],'erase',3100,undefined,.158,true))).toBe('erase');
        expect(openingGesture(stroke(initial,gesture,'pen',1400,undefined,.052,true))).toBe('add');
    });
    it('distinguishes a cleared path from coloured ink after saving, undo and replay',()=>{
        const wiped=stroke([],gesture,'pen',310,undefined,.052,true);
        const coloured=stroke([],gesture,'pen',310,undefined,.052);
        expect(isSheet(refresh(wiped))).toBe(true);
        expect(isSheet(coloured)).toBe(true);
        expect(renderKey(wiped)).not.toBe(renderKey(coloured));
        const pair=companion(wiped,'雪人');
        expect(pair.every(e=>e.mist)).toBe(true);
        expect(stamp([],'心',at(.4,.5))[0].mist).toBe(true);
        const copy=replay(refresh(pair),'all');
        expect(inspect(copy,pair)).toBe('exact');
        const restored=stroke(copy,[gesture[0]],'erase');
        expect(restored.at(-1)?.targets).toContain(copy[0].id);
        expect(inspect(undo(restored),pair)).toBe('exact');
        expect(isSheet([{...wiped[0],mist:1}])).toBe(false);
        expect(isSheet([{...writeText([],'字',at(.5,.5))[0],mist:true}])).toBe(false);
    });
    it.each(GLASS_MOTIFS)('samples %s into timed paths and records all pen lifts',name=>{
        const art=asset(name);
        expect(art.groups.length).toBeGreaterThan(1);
        expect(art.accessories.every(knownMotif)).toBe(true);
        expect(art.entry).toEqual(art.groups[0].points[0]);
        expect(art.exit).toEqual(art.groups.at(-1)?.points.at(-1));
        expect(art.bounds.right).toBeGreaterThan(art.bounds.left);
        expect(art.bounds.bottom).toBeGreaterThan(art.bounds.top);
        const draw=companion(blank(),name);
        expect(isSheet(draw)).toBe(true);
        const paths=draw[0].paths;
        expect(paths.length).toBe(art.groups.length);
        expect(paths[0].points[0].t).toBe(0);
        expect(endOf(draw)).toBe(1650);
        expect(paths.every((p,i)=>!i||p.points[0].t>=paths[i-1].points.at(-1)!.t)).toBe(true);
        expect(illustrate(name,{x:.5,y:.5},.32)).toEqual(illustrate(name,{x:.5,y:.5},.32));
    });
    it('keeps both people’s simultaneous work in pen-down order, even after refresh',()=>{
        const drawing=stroke(companion([],'雪花',300),gesture,'pen',300);
        expect(isSheet(refresh(drawing))).toBe(true);
        expect(visible(drawing,299)).toHaveLength(0);
        expect(visible(drawing,301).map(e=>e.by)).toEqual(['partner','me']);
        expect(endOf(drawing)).toBe(1950);
        expect(clipLine(gesture,-1)).toEqual([]);
        expect(clipLine(gesture,127)).toEqual(gesture.slice(0,2));
        expect(clipLine(gesture,315).at(-1)?.x).toBeCloseTo(.66);
        expect(clipLine(gesture,900)).toEqual(gesture);
        expect(renderKey(drawing)).toBe(renderKey(refresh(drawing)));
    });
    it('restores the original, including pauses, wipes and undo, with fresh local references',()=>{
        let original=example();
        original=stroke(original,[at(.5,.75)],'erase',4701);
        original=undo(clearSheet(original,5200),5602);
        const key=renderKey(original);
        const copy=replay(refresh(original),'all');
        expect(isSheet(copy)).toBe(true);
        expect(copy.map(e=>e.at)).toEqual(original.map(e=>e.at-original[0].at));
        expect(copy.map(e=>e.original)).toEqual(original.map(e=>e.id));
        expect(copy.map(e=>e.by)).toEqual(original.map(e=>e.by));
        expect(copy.every(e=>e.triggeredBy==='me' && e.source==='replay')).toBe(true);
        expect(copy[3].targets).toContain(copy[0].id);
        expect(copy[5].targets).toEqual([copy[4].id]);
        expect(renderKey(copy)).toBe(key);
        expect(inspect(copy,original)).toBe('exact');
        const prior=seed();
        const pasted=appendReplay(prior,copy,'all',2000);
        expect(inspect(pasted,original)).toBe('exact');
        expect(renderKey(undo(pasted))).toBe(renderKey(prior));
        const changed=stroke(copy,[gesture[0]],'erase');
        expect(inspect(changed,original)).toBe('partial');
        expect(inspect(undo(changed),original)).toBe('exact');
        expect(inspect(stroke(changed,gesture,'pen'),original)).toBe('fresh');
        expect(inspect(clearSheet(changed),original)).toBe('empty');
        copy[0].paths[0].points[0].x=.33;
        expect(renderKey(original)).toBe(key);
    });
    it('keeps replay invitations explicit and makes either side of a stamp joinable',()=>{
        const lead=partnerLead(mark());
        expect(openStamp(lead,'me')?.stamp?.shape).toBe('星');
        expect(openStamp(joinStamp(lead),'me')).toBeUndefined();
        const left=stamp([],'心',at(.51,.42));
        const both=companion(left,'鲸鱼');
        expect(both[1]).toMatchObject({by:'partner',kind:'stamp',stamp:{shape:'心',right:true},targets:[left[0].id]});
        const l=both[0].paths[0].points,r=both[1].paths[0].points;
        expect(r[0]).toMatchObject({x:l.at(-1)!.x,y:l.at(-1)!.y});
        expect(r.at(-1)).toMatchObject({x:l[0].x,y:l[0].y});
        expect(openStamp(undo(both),'partner')).toBe(left[0]);
        const cut=stroke(left,[{...l[0],t:0}],'erase');
        expect(openStamp(cut,'partner')).toBeUndefined();
        const lonely=replay(both,'partner');
        expect(lonely[0].targets).toEqual([]);
        expect(isSheet(lonely)).toBe(true);
        expect(companion(mark(),'雪人')[1].kind).toBe('asset');
    });
    it('distinguishes misses, crossings and a single tap and preserves the last point',()=>{
        expect(touches(at(0,0),at(1,1),at(.1,.9),at(.9,.1),0)).toBe(true);
        expect(touches(at(0,0),at(.2,0),at(.1,.1),at(.1,.1),.11)).toBe(true);
        expect(touches(at(0,0),at(.2,0),at(.1,.1),at(.1,.1),.05)).toBe(false);
        const tap=stroke([],[at(.2,.2)],'pen');
        const miss=stroke(tap,[at(.8,.8)],'erase');
        expect(renderKey(miss)).toBe(renderKey(tap));
        expect(coverage(miss)).toBeGreaterThan(0);
        const wipe=stroke(miss,[at(.2,.2)],'erase');
        expect(wipe.at(-1)?.targets).toEqual([tap[0].id]);
        expect(coverage(wipe)).toBe(0);
        expect(inspect(wipe,tap)).toBe('empty');
        expect(inspect(undo(wipe),tap)).toBe('exact');
        expect(replay(wipe,'me')).toEqual([]);
        expect(stroke(tap,[],'pen')).toBe(tap);
    });
    it('clears mist without taking out a line that has not happened yet',()=>{
        const writing=companion([], '小狗',0);
        const tip=writing[0].paths.at(-1)!.points.at(-1)!;
        const miss=stroke(writing,[{...tip,t:0}],'erase',1);
        expect(miss.at(-1)?.targets).toEqual([]);
        expect(coverage(miss)).toBe(coverage(writing));
        expect(renderKey(miss)).toBe(renderKey(writing));
        const hit=stroke(writing,[{...tip,t:0}],'erase');
        expect(hit.at(-1)?.targets).toEqual([writing[0].id]);
        expect(coverage(hit)).toBeLessThan(coverage(writing));
    });
    it('works when the glass is bare or filled edge to edge',()=>{
        const all=Array.from({length:22},(_,i)=>at(i%2,Math.floor(i/2)/10,i*10));
        const full=stroke([],all,'pen',0,undefined,.17);
        expect(coverage(full)).toBe(1);
        expect(isSheet(companion(full))).toBe(true);
        expect(vacant(full).size).toBeGreaterThan(0);
        expect(vacant(blank()).size).toBeGreaterThanOrEqual(.3);
        expect(writeText(full,'   ',at(.5,.4))).toBe(full);
        expect(inspect([],full)).toBe('empty');
    });
    it('rejects hostile paths, fake references and non-finite fields before rendering',()=>{
        const bad=example();
        expect(isSheet(null)).toBe(false);
        expect(isSheet([null])).toBe(false);
        expect(isSheet([...bad,bad[0]])).toBe(false);
        expect(isSheet([{...bad[0],targets:['future']}])).toBe(false);
        expect(isSheet([{...bad[0],width:-1}])).toBe(false);
        expect(isSheet([{...bad[0],kind:'asset',motif:'<svg>'}])).toBe(false);
        expect(isSheet([{...bad[0],at:Infinity}])).toBe(false);
        expect(isSheet([{...bad[0],paths:[{...bad[0].paths[0],points:[at(3,.9)]}]}])).toBe(false);
        expect(isSheet([{...bad[0],paths:[{...bad[0].paths[0],points:[at(0,NaN)]}]}])).toBe(false);
    });
});

describe('Glass core · independent of the animated street',()=>{
    afterEach(()=>vi.unstubAllGlobals());
    it('omits hand-drawn and typed content separately in the export buffer',()=>{
        const ctx={save:vi.fn(),restore:vi.fn(),stroke:vi.fn(),clearRect:vi.fn(),beginPath:vi.fn(),
            moveTo:vi.fn(),lineTo:vi.fn(),fillText:vi.fn()};
        vi.stubGlobal('document',{createElement:()=>({getContext:()=>ctx})});
        const page=writeText(mark(),'冬日',at(.5,.3));
        painting(page,{handwriting:false,text:false});
        painting(stroke([],gesture,'pen',210,undefined,.052,true),{handwriting:false,text:false});
        expect(ctx.stroke).not.toHaveBeenCalled();
        expect(ctx.fillText).not.toHaveBeenCalled();
        painting(page,{handwriting:true,text:false});
        expect(ctx.stroke).toHaveBeenCalledTimes(1);
        expect(ctx.fillText).not.toHaveBeenCalled();
        painting(page,{handwriting:false,text:true});
        expect(ctx.stroke).toHaveBeenCalledTimes(1);
        expect(ctx.fillText).toHaveBeenCalledTimes(1);
    });
    it('lifts fog with a feathered tip even across a dropped pointermove, without painting a line',()=>{
        const mask={data:new Uint8ClampedArray(128*128*4)};
        vi.stubGlobal('document',{createElement:()=>({getContext:()=>({
            createImageData:()=>mask,putImageData:vi.fn(),
        })})});
        const brush={globalCompositeOperation:'source-over',save:vi.fn(),restore:vi.fn(),drawImage:vi.fn(),stroke:vi.fn()};
        const run=(path:typeof gesture)=>{
            brush.drawImage.mockClear();
            wipe(brush as unknown as CanvasRenderingContext2D,path,.052);
            return brush.drawImage.mock.calls.map(([,x,,w])=>x+w/2);
        };
        const coarse=run([at(.1,.4),at(.9,.4,300)]);
        const dense=run([at(.1,.4),at(.5,.4,150),at(.9,.4,300)]);
        expect(brush.globalCompositeOperation).toBe('destination-out');
        expect(brush.stroke).not.toHaveBeenCalled();
        expect(coarse.length).toBeGreaterThan(50);
        expect(dense.length).toBe(coarse.length);
        dense.forEach((x,i)=>expect(x).toBeCloseTo(coarse[i],4));
        const alpha=(x:number)=>mask.data[(64*128+x)*4+3];
        expect(alpha(64)).toBeGreaterThan(240);
        expect(alpha(104)).toBeGreaterThan(25);
        expect(alpha(104)).toBeLessThan(210);
        expect(alpha(127)).toBeLessThan(6);
        expect(run([at(.5,.5)])).toHaveLength(1);
    });
    it('compares all four channels of pixel buffers',()=>{
        const pixel=(a:number)=>({width:1,height:1,getContext:()=>({getImageData:()=>({
            data:new Uint8ClampedArray([23,27,223,a]),
        })})}) as unknown as HTMLCanvasElement;
        expect(samePixels(pixel(255),pixel(255))).toBe(true);
        expect(samePixels(pixel(255),pixel(254))).toBe(false);
    });
});