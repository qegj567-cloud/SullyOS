import { describe, expect, it, vi } from 'vitest';
import { nextPrinting, planScenes, replayPrinting, scenes, typeset } from '../apps/dream/dreamLayout';
import { LOST_KEYS } from './dreamWeave';
import type { DreamFragment } from '../types';

const poem: DreamFragment[] = [
    {kind:'line',text:'今天开始没有星期三'}, {kind:'word',text:'夏天'},
    {kind:'silence'}, {kind:'dialogue',lines:['空的','满的']}, {kind:'word',text:'票根'},
];

describe('新梦抽签，重看保留首次画面', () => {
    it.each(LOST_KEYS)('%s 反复重看、恢复残页和打开旧梦不再抽签', theme => {
        const initial: ReturnType<typeof nextPrinting> = {
            theme, world:'night', lead:'orbit', seed:812, route:[...scenes[theme]], eclipse:theme==='eclipse',
        };
        const script = {archetype:theme, fragments:poem};
        const saved = JSON.parse(JSON.stringify({...script, printing:initial}));
        const random = vi.spyOn(Math, 'random').mockImplementation(() => { throw Error('重看触发了抽签'); });
        try {
            const restored = replayPrinting(theme, saved);
            expect(restored).toEqual(initial);
            expect(planScenes(poem, restored)).toEqual(planScenes(poem, initial));
            expect(typeset(poem, restored)).toEqual(typeset(poem, initial));
            const legacy = replayPrinting(theme, script);
            expect(replayPrinting(theme, JSON.parse(JSON.stringify(script)))).toEqual(legacy);
            expect(replayPrinting(theme, {...saved, printing:{...initial, route:['unknown']}})).toEqual(legacy);
            expect(replayPrinting(theme, {...saved, printing:{...initial, world:'__proto__'}})).toEqual(legacy);
            expect(script).not.toHaveProperty('printing');
        } finally { random.mockRestore(); }
    });
    it.each(LOST_KEYS)('%s 同一梦型的六种底色、每种底色的六幅开场都能轮到', archetype => {
        const prints = Array.from({length:36}, () => nextPrinting(archetype));
        for (let i=0; i<prints.length; i+=6) {
            expect(new Set(prints.slice(i,i+6).map(p=>p.world)).size).toBe(6);
            if (i) expect(prints[i].world).not.toBe(prints[i-1].world);
        }
        expect(prints.every(print=>print.eclipse === (archetype==='eclipse'))).toBe(true);
        const pairs = prints.map(print=>[print.world,typeset(poem,print)[1].figure].join('/'));
        expect(new Set(pairs).size).toBe(36);
    });

    it('不改变原稿、次序或留白，前面的字不会借到后文', () => {
        const original = structuredClone(poem);
        for (const archetype of LOST_KEYS) {
            const print = nextPrinting(archetype);
            const full = typeset(poem, print);
            expect(full.map(p=>p.frag)).toEqual(original);
            expect(full[0].trace).toBe('');
            expect(full[1].trace).toBe('今天开始没有星期三');
            expect(full.slice(0,3)).toEqual(typeset(poem.slice(0,3), print));
        }
        expect(poem).toEqual(original);
    });

    it('连续拼贴不重复同一幅，换底色、换梦型不影响本场排字', () => {
        const print = nextPrinting('eclipse');
        const fragments = Array.from({length:35},(_,i):DreamFragment =>
            i%2 ? {kind:'silence'} : {kind:'word',text:'潮汐'});
        const plan = typeset(fragments, print);
        const figures = plan.flatMap(p=>p.figure ? [p.figure] : []);
        expect(figures.length).toBe(18);
        expect(figures.every((item,i)=>item!==figures[i-1])).toBe(true);
        for (let i=0; i<18; i+=6) expect(new Set(figures.slice(i,i+6)).size).toBe(6);
        nextPrinting('loop');
        expect(typeset(fragments, print)).toEqual(plan);
    });
});

describe('失物演出随点读推进', () => {
    it.each(LOST_KEYS)('%s 两次开场不同，主景不会被插入的闪回挤掉', theme=>{
        const print=nextPrinting(theme);
        const next=nextPrinting(theme);
        expect(print.route[0]).not.toBe(next.route[0]);
        expect(new Set(print.route)).toEqual(new Set(scenes[theme]));
        for (const length of [1,2,3,8,16,18,25,26,39,40]) {
            const script = Array.from({length},(_,i):DreamFragment=>({kind:'word',text:'遗失'+i}));
            const cues = planScenes(script,print);
            expect(cues).toEqual(planScenes(script,print));
            expect(cues[0].start).toBe(0);
            expect(cues[cues.length-1].end).toBe(length);
            expect(cues[0].memory).toBe('');
            if(length>=2) expect(cues.map(c=>c.scene)).toContain(print.route[1]);
            for (const c of cues) {
                expect(scenes[theme]).toContain(c.scene);
                expect(c.end).toBeGreaterThan(c.start);
                expect(c.end).toBe(cues[c.turn+1]?.start??length);
                expect(cues[c.turn-1]?.scene).not.toBe(c.scene);
                if(c.memory) expect(script.slice(0,c.start).map(f=>f.text)).toContain(c.memory);
            }
        }
    });
    it('回环时车窗带回开篇，沉默不产字，借用的片段不会预告后文', ()=>{
        const print=nextPrinting('loop');
        const script:DreamFragment[]=[{kind:'silence'},{kind:'dialogue',lines:['谁在','是我吗']},
            {kind:'silence'},{kind:'word',text:'下一站'}, {kind:'line',text:'明天的名字'}];
        const cues=planScenes(script,print);
        expect(cues[1].memory).toBe('');
        expect(cues[2]).toMatchObject({scene:cues[0].scene, memory:'是我吗', closing:true});
        expect(planScenes([],print)).toEqual([]);
    });
});
