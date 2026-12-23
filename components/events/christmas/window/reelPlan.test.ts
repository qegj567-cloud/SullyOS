import {describe,it,expect} from 'vitest';
import {printForFilm,framing,project,timings} from './reelPlan';
import {companion,seed,stroke,clearSheet,undo,stamp} from './ink';
import {readBook,saveBook,initial,type Trip} from './trip';

const together=companion(stamp([],'心',{x:.46,y:.55},'me',45000),'爱心',86000);
describe('窗边的圣诞祝福',()=>{
    it('projects a real pair first, then a single drawing, then the opening plane',()=>{
        expect(printForFilm({first:seed(),last:together,second:[]})).toBe(together);
        expect(printForFilm({first:together,last:seed(),second:[]})).toBe(together);
        expect(printForFilm({first:[],last:clearSheet(together),second:[]})).toEqual(seed());
        expect(printForFilm({first:[],last:undo(together),second:[]})).toHaveLength(3);
    });
    it('preserves original timestamps and crops neither orientation',()=>{
        const clip=project(together);
        expect(together[0].at).toBe(45000);
        expect(clip.sheet[0].at).toBe(0);
        expect(clip.duration).toBeLessThan(3000);
        for(const [w,h] of [[320,568],[844,390],[393,852],[1200,800]]){
            const {left,top,size}=framing(clip,w,h);
            expect(left+(clip.cx-clip.width*.5)*size).toBeGreaterThan(0);
            expect(left+(clip.cx+clip.width*.5)*size).toBeLessThan(w);
            expect(top+(clip.cy-clip.height*.5)*size).toBeGreaterThan(0);
            expect(top+(clip.cy+clip.height*.5)*size).toBeLessThan(h);
        }
    });
    it('never replays words or drawings after an erasure',()=>{
        const erased=stroke(together,[{x:.36,y:.54,t:0},{x:.59,y:.54,t:400}],'erase');
        expect(project(erased).still).toBeTruthy();
        expect(project(undo(together)).sheet).toHaveLength(1);
    });
    it('leaves a black beat after the last line, and can restore without changing the route',()=>{
        const lines=['一','二','圣诞快乐。'];
        const plan=timings(lines);
        expect(plan.fade).toBeGreaterThan(plan.cues[2].end);
        expect(plan.end-plan.black).toBeGreaterThan(1000);
        const active:Trip={...initial('cinema'),stage:'blessing',ending:'minute',round:3,blessing:lines};
        const restored=readBook(saveBook(undefined,'cinema',{version:1,past:[],active}),'cinema');
        expect(restored.active).toEqual(active);
    });
});
