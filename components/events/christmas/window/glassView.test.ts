import { describe, expect, it } from 'vitest';
import { glassView } from './glassView';
import { appendReplay, companion, isSheet, joinStamp, partnerLead, renderKey, stamp, writeText, textWidth } from './ink';

describe('full-window glass',()=>{
    it.each([[390,844],[320,568],[844,390],[1280,720],[1600,900],[1024,1024]])('aligns both plates and visible controls at %i × %i',(w,h)=>{
        const view=glassView(w,h);
        for(const p of [[0,0],[12,33],[w,h],[w/2,h/2],[w-40,13]]) {
            const pos=view.screen(view.point(...(p as [number,number])));
            expect(Math.abs(pos.x-p[0])).toBeLessThan(.1);
            expect(Math.abs(pos.y-p[1])).toBeLessThan(.1);
        }
        expect(view.width(24)*view.size).toBeCloseTo(24);
        expect(view.width(10)*view.size).toBeCloseTo(10);
        const lead=partnerLead([],20,view.safe);
        const both=joinStamp(lead,700);
        const reply=companion(both,'雪人',1600,view.safe);
        const edge=stamp(reply,'心',{x:0,y:0},'me',3500,undefined,view.safe);
        const all=companion(edge);
        for(const e of all) for(const line of e.paths) for(const p of line.points) {
            expect(p.x>=view.visible.left&&p.x<=view.visible.right&&p.y>=view.visible.top&&p.y<=view.visible.bottom).toBe(true);
        }
        expect(isSheet(all)).toBe(true);
        expect(renderKey(appendReplay([],all,'all',0))).toBe(renderKey(all));
        const [name]=writeText([],'送你一座冬天的雪镇',{x:1,y:1},0,view.safe);
        expect(name.paths[0].points[0].x+textWidth(name)/2).toBeLessThanOrEqual(view.visible.right);
        expect(name.paths[0].points[0].y).toBeLessThanOrEqual(view.safe.bottom);
    });
    it('joins a half stamp at its saved scale after a change of orientation',()=>{
        const original=glassView(390,844);
        const rotated=glassView(1280,720);
        const [left,right]=companion(stamp([],'心',{x:.5,y:.5},'me',0,undefined,original.safe),'雪人',1000,rotated.safe);
        expect(right.stamp?.scale).toBe(left.stamp?.scale);
        expect(left.paths[0].points[0].x).toBe(right.paths[0].points.at(-1)!.x);
        expect(left.paths[0].points[0].y).toBe(right.paths[0].points.at(-1)!.y);
        expect(isSheet([{...left,stamp:{...left.stamp,scale:Infinity}}])).toBe(false);
        const legacy={...left,stamp:{...left.stamp!,scale:undefined}};
        expect(isSheet([legacy])).toBe(true);
    });
});
