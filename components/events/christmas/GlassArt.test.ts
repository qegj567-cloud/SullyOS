import { describe, expect, it } from 'vitest';
import { chooseGlassReply, glassLayout, GLASS_MOTIFS } from './GlassArt';

describe('圣诞约会 · 玻璃合画', () => {
    it('prepares the same drawing from the same memory and honors all authored options', () => {
        const strokes = [[{x:.1,y:.3},{x:.4,y:.4}]];
        expect(new Set(GLASS_MOTIFS).size).toBeGreaterThanOrEqual(30);
        for (const motif of GLASS_MOTIFS) {
            const r = chooseGlassReply('阿雪', strokes, '画只小狗', {motif,caption:'晚安呀',words:[' 这边借我 ','','第二句','第三句','第四句']});
            expect(r).toEqual({motif,caption:'晚安呀',words:['这边借我','第二句','第三句']});
            expect(chooseGlassReply('阿雪', strokes, '', r)).toEqual(r);
        }
        const first = chooseGlassReply('阿雪', strokes, '');
        expect(chooseGlassReply('阿雪', strokes, '')).toEqual(first);
        expect(chooseGlassReply('阿雪', [], '我喜欢小狗', {motif:'不存在',caption:'',words:[]})).toMatchObject({motif:'小狗'});
    });
    it.each([[320,568],[390,844],[768,1024],[1400,650]])('keeps hands, caption and picture apart at %i × %i', (w,h) => {
        for(const [x0,x1,y0,y1] of [[0,1,.05,.72],[.06,.41,.25,.53],[.55,.85,.15,.49],[.28,.68,.36,.45],[.1,.9,.18,.29]]) {
            const pts = [[{x:x0,y:y0},{x:x1,y:y1}]];
            const {x,y,size,dx,dy,scale,font,bandBottom}=glassLayout(pts,w,h);
            const right = x1*w*scale+dx, left=x0*w*scale+dx;
            const high = y0*h*scale+dy, low=y1*h*scale+dy;
            expect(size).toBeGreaterThan(50);
            expect(y+size*.5+font*1.5).toBeLessThanOrEqual(bandBottom+.01);
            expect(x+size*.5<left || x-size*.5>right || y+size*.5+font*1.5<high || y-size*.5>low).toBe(true);
        }
    });
});
