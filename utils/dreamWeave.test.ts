import { afterEach, describe, expect, it, vi } from 'vitest';
import { dreamSeries, LOST_KEYS, rollArchetype, SERIES } from './dreamWeave';
import { validateDreamResponse } from './dreamScript';
import type { DreamFragment } from '../types';

afterEach(() => { vi.restoreAllMocks(); });

describe('两期盲盒', () => {
    it('键完全分离，各自抽隐藏款，不挤占另一套的避重窗口', () => {
        expect(SERIES.cats.keys).toHaveLength(13);
        expect(LOST_KEYS).toHaveLength(7);
        expect(SERIES.cats.keys.every(a => dreamSeries(a) === 'cats')).toBe(true);
        const random = vi.spyOn(Math, 'random').mockReturnValue(0.01);
        expect(rollArchetype('cats')).toBe('deepsleep');
        expect(rollArchetype('lost')).toBe('eclipse');
        const logs = (['loop','sweet','reflection','nightmare','rewind','flower'] as const).map(archetype=>({archetype}));
        random.mockReturnValue(.09);
        expect(rollArchetype('cats', logs)).toBe('flying');
        expect(rollArchetype('lost', logs)).toBe('nested');
    });

});

const response = (fragments: unknown, archetype = 'loop') => ({
    choices:[{message:{content:JSON.stringify({ archetype, fragments })}}],
});

describe('梦境演出校验', () => {
    const word: DreamFragment = {kind:'word',text:'夏天'};
    it('只在生成失物梦时由本机抽取画面，不接受模型给出的装帧', () => {
        const data = { choices:[{message:{content:JSON.stringify({ archetype:'loop', fragments:[word],
            printing:{world:'invalid',theme:'eclipse'} })}}] };
        const print = validateDreamResponse(data, 'loop').printing!;
        expect(print.theme).toBe('loop');
        expect(print.world).not.toBe('invalid');
        expect(print.route).toHaveLength(7);
        expect(validateDreamResponse(data, 'ocean').printing).toBeUndefined();
    });
    it('原型由应用端锁定，两期读同一套碎片', () => {
        const fragments = [word,{kind:'silence'}, {kind:'dialogue',lines:['车开了','我站着']}];
        const data = response(fragments, 'deepsleep');
        expect(validateDreamResponse(data,'loop')).toMatchObject({archetype:'loop',fragments});
        expect(validateDreamResponse(data,'ocean').fragments).toEqual(fragments);
        expect(validateDreamResponse(data,'deepsleep').fragments).toEqual([]);
    });
    it('不完整画面降为普通诗行，类数组、空对象与越界原型不能让界面崩溃', () => {
        const script = validateDreamResponse(response([null,{}, {kind:'film',lines:[{},'第一格'],text:{}},
            word, {kind:'dialogue',lines:'最后一句'}]));
        expect(script.fragments).toEqual([{kind:'line',text:'第一格'}, word,
            {kind:'dialogue',lines:['最后一句']}]);
        expect(()=>validateDreamResponse(response({length:2}))).toThrow('梦境为空');
        expect(()=>validateDreamResponse(response([word],'__proto__'))).toThrow('梦境解析失败');
    });
});
