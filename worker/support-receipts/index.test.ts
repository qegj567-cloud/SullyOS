import { describe, expect, it, vi } from 'vitest';
import worker from './index';
import { receiptCents, receiptMemoPrefix } from '../../utils/supportReceiptQuery';

const url = 'https://worker.example/api/support/202611/lookup';
const minute = '2026-11-01T00:05';
const payment = { cents: 625, minute, zone: 'Asia/Shanghai' };
function fixture() {
    const limit = vi.fn().mockResolvedValue({ success: true });
    const env = {
        ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => ['NOV_' + i, '[]'])),
        LOOKUPS: { limit }, DIRECTORY_VERSION: 'test',
        NOV_0: JSON.stringify([[0, 625, minute, '小花🌷', '🍓猫咪加餐', '']]),
        NOV_1: JSON.stringify([[1, 625, '2026-11-20T00:05', '小花糖', '🍓猫谢谢你', ''], [2, 500, minute, '', '', '八号团子']]),
        NOV_2: JSON.stringify([[3, 888, '2026-11-01T13:30', '甲', '好', ''], [4, 888, '2026-11-01T14:30', '乙', '暖', '']]),
    };
    const fetchBody = (body: string) => worker.fetch(new Request(url, { method: 'POST', body }), env);
    const post = (q: unknown) => fetchBody(JSON.stringify(q));
    return { post, fetchBody, env, limit };
}

describe('receipt claims', () => {
    it('requires the amount and minute for the pinned November version and row', async () => {
        const f = fixture();
        const claim = (q: unknown) => worker.fetch(new Request(url.replace('/lookup', '/claim'), { method:'POST', body:JSON.stringify(q) }), f.env);
        const q = { index:0, version:'test', stamp:minute, zone:'Asia/Shanghai', cents:625 };
        expect((await claim({...q, cents:undefined})).status).toBe(400);
        expect((await claim({...q, stamp:undefined})).status).toBe(400);
        expect(await (await claim({...q, cents:624})).json()).toEqual({matched:false});
        expect(await (await claim(q)).json()).toMatchObject({matched:true, index:0, memo:'🍓猫咪加餐'});
        expect(await (await claim({...q, index:1})).json()).toEqual({matched:false});
        expect(await (await claim({...q, stamp:'2026-10-31 09:05',zone:'America/Los_Angeles'})).json()).toMatchObject({matched:true});
        expect((await claim({...q, version:'stale'})).status).toBe(409);
        for (const change of [{stamp:minute+':60'}, {index:-1}, {index:'0'}, {stamp:'2026-11-31T09:05'}, {zone:'not-a-zone'}, {suffix:'123456'}]) {
            expect((await claim({...q, ...change})).status).toBe(400);
        }
        f.limit.mockResolvedValue({success:false});
        expect((await claim(q)).status).toBe(429);
    });

    it('uses unsigned rows only, refuses ties and honors corrected November names', async () => {
        const f = fixture();
        const post = (body:unknown) => worker.fetch(new Request(url.replace('/lookup','/claim'),{method:'POST',body:JSON.stringify(body)}),f.env);
        const q = {unsigned:true, stamp:minute, zone:'Asia/Shanghai', cents:500};
        expect((await post({...q,cents:undefined})).status).toBe(400);
        expect(await (await post(q)).json()).toMatchObject({matched:true,index:2,memo:''});
        expect(await (await post({...q,stamp:'2026-11-20T00:05'})).json()).toEqual({matched:false});
        for (const bad of [{index:0},{version:'test'},{unsigned:false},{cents:'500'},{cents:0},{prefix:'xx'},{zone:'?'},{stamp:'x'}]) {
            expect((await post({...q,...bad})).status).toBe(400);
        }
        Object.assign(f.env,{NOV_5:JSON.stringify([[5,500,minute,'','私密内容','小松果']])});
        expect(await (await post(q)).json()).toEqual({matched:false,ambiguous:true});
        Object.assign(f.env,{NOV_5:JSON.stringify([[5,750,minute,'','私密内容','小松果']])});
        expect(await (await post({...q,cents:750})).json()).toMatchObject({matched:true,index:5,memo:'私密内容'});
        Object.assign(f.env,{SIGNATURE_CORRECTION:JSON.stringify({sourceVersion:'test',index:5,signature:'私密内容',alias:'小松果'})});
        expect(await (await post(q)).json()).toMatchObject({matched:true,index:2,memo:''});
        expect(await (await post({...q,cents:750})).json()).toEqual({matched:false});
    });

    it('uses minutes for both December storage formats, protecting notes and preserving alternative lookups', async () => {
        const f = fixture();
        const base = 'https://worker.example/api/support/202612/';
        const version = '202612-test';
        const get = () => worker.fetch(new Request(base+'names?page=0'), f.env);
        const post = (route:string, q:unknown) => worker.fetch(new Request(base+route, {method:'POST',body:JSON.stringify(q)}), f.env);
        expect((await get()).status).toBe(503);
        Object.assign(f.env, { DEC_0: JSON.stringify([version,2,[['31T23:59:05', 620, '同名','第一','前缀',0]]]) });
        expect((await get()).status).toBe(503);
        Object.assign(f.env, { DEC_1: JSON.stringify([version,2,[['31T23:59', 620, '同名','第二','原始',0],['31T23:59', 100, '小名','备注','前缀',1]]]) });
        const directory = {version,total:3,page:0,names:['同名','同名','小名']};
        expect(await (await get()).json()).toEqual(directory);
        const q = {index:1,version,stamp:'2026-12-31 23:59',zone:'Asia/Shanghai',cents:620};
        expect((await post('claim',{...q,cents:undefined})).status).toBe(400);
        expect(await (await post('claim',q)).json()).toEqual({matched:true,index:1,memo:'第二',directory});
        expect(await (await post('claim',{...q,index:0,stamp:'2026-12-31 23:58'})).json()).toEqual({matched:false});
        expect(await (await post('claim',{...q,stamp:'2027-01-01 00:59:08',zone:'Asia/Tokyo'})).json()).toMatchObject({matched:true,index:1});
        const anon = {unsigned:true, stamp:q.stamp,zone:q.zone};
        expect((await post('claim',anon)).status).toBe(400);
        expect(await (await post('claim',{...anon,cents:620})).json()).toEqual({matched:false});
        expect(await (await post('claim',{...anon,cents:100})).json()).toEqual({matched:true,index:2,memo:'备注',directory});
        expect((await post('lookup',q)).status).toBe(400);
        expect(await (await post('lookup',{...payment,cents:620,minute:'2026-12-31T23:59'})).json()).toEqual({matched:false,ambiguous:true});
        expect(await (await post('lookup',{signature:'同名',prefix:'原始'})).json()).toMatchObject({matched:true,index:1,memo:'第二'});
        expect(await (await post('claim',{...q,cents:100,index:2,stamp:'2026-12-31T23:59:09'})).json()).toMatchObject({matched:true,index:2,memo:'备注'});
    });

    it('applies a confirmed memo signature to both the directory and the claim for its original edition', async () => {
        const f = fixture();
        f.env.NOV_1 = JSON.stringify([[2, 500, minute, '', '🌱', '八号团子']]);
        Object.assign(f.env, { SIGNATURE_CORRECTION: JSON.stringify({sourceVersion:'test', index:2, signature:'🌱', alias:'八号团子'}) });
        const get = () => worker.fetch(new Request(url.replace('/lookup', '/names?page=0')), f.env).then(r => r.json());
        const directory = await get();
        expect(directory.names).toEqual(['小花🌷','🌱','甲','乙']);
        expect(directory.version).not.toBe('test');
        expect(await (await f.post({prefix:'🌱', signature:'🌱'})).json()).toMatchObject({matched:true, index:2, directory});
        f.env.DIRECTORY_VERSION = 'another-edition';
        expect((await get()).names).toContain('八号团子');
    });
    it('applies multiple corrections and removes only the memo explicitly moved into a signature', async () => {
        const f = fixture();
        f.env.NOV_1 = JSON.stringify([[1, 500, minute, '', '🌱', '小饭团'], [2, 777, minute, '', '铃铃铃', '八号团子']]);
        const first = {sourceVersion:'test', index:1, signature:'🌱', alias:'小饭团'};
        const next = {sourceVersion:'test', index:2, signature:'铃铃铃', alias:'八号团子', moveFromMemo:true};
        Object.assign(f.env, { SIGNATURE_CORRECTION:JSON.stringify([first,next]) });
        const claim = await (await f.post({...payment,cents:777})).json();
        expect(claim).toMatchObject({matched:true,index:2,memo:'',directory:{names:['小花🌷','🌱','铃铃铃','甲','乙']}});
        expect(await (await f.post({prefix:'铃铃',signature:'铃铃铃'})).json()).toEqual({matched:false});
        expect(await (await f.post({prefix:'🌱',signature:'🌱'})).json()).toMatchObject({matched:true,index:1,memo:'🌱'});
    });
    it('matches real instants across month boundaries, independently of the device zone', async () => {
        const f = fixture();
        for (const q of [payment, { cents: 625, minute: '2026-10-31T09:05', zone: 'America/Los_Angeles' }]) {
            const r = await f.post(q);
            expect(r.headers.get('cache-control')).toContain('no-store');
            expect(await r.json()).toEqual({ matched: true, directory: { version: 'test', total: 5, page: 0, names: ['小花🌷', '小花糖', '八号团子', '甲', '乙'] }, index: 0, memo: '🍓猫咪加餐' });
        }
        expect(await (await f.post({ ...payment, cents: 500 })).json()).toMatchObject({ index: 2, memo: '' });
        expect(await (await f.post({ ...payment, zone: 'Asia/Tokyo' })).json()).toEqual({ matched: false });
        expect(await (await f.post({ cents: 888, minute: '2026-11-01T01:30', zone: 'America/New_York' })).json()).toEqual({ matched: false, ambiguous: true });
    });
    it('applies all supplied clues to one row, accepts full signatures and one-character original notes', async () => {
        const f = fixture();
        expect(await (await f.post({ prefix: '🍓猫', signature: '小花🌷' })).json()).toMatchObject({ index: 0 });
        for (const q of [{ prefix: '🍓猫', minute, zone: 'Asia/Shanghai' }, { prefix: '🍓猫', cents:625, signature:'小花🌷' }]) {
            expect((await f.post(q)).status).toBe(400);
        }
        expect(await (await f.post({ cents: 888, prefix: '好' })).json()).toMatchObject({ index: 3 });
        expect(await (await f.post({ cents: 625, prefix: '🍓猫' })).json()).toEqual({ matched: false, ambiguous: true });
        expect(await (await f.post({ prefix: '🍓猫', signature: '小花' })).json()).toEqual({ matched: false });
    });
    it('publishes only the current page of complete display names', async () => {
        const f = fixture();
        const names = url.replace('/lookup', '/names');
        const get = (query: string) => worker.fetch(new Request(names + query), f.env);
        expect(await (await get('?page=0')).json()).toEqual({ page: 0, total: 5, version: 'test', names: ['小花🌷', '小花糖', '八号团子', '甲', '乙'] });
        expect((await get('?page=1')).status).toBe(404);
        expect((await get('?all=true')).status).toBe(400);
    });
    it('rejects incomplete clues, unsupported pairs, the retired suffix, oversize requests and invalid zones', async () => {
        const f = fixture();
        for (const q of [{ cents: 625 }, { prefix: '好' }, { signature: '小花🌷', cents: 625 }, { ...payment, zone: 'bogus' },
            { ...payment, cents: 0 }, { ...payment, suffix: '123456' }, { cents: 625, prefix: '三个字' }]) expect((await f.post(q)).status).toBe(400);
        expect((await f.fetchBody(minute + '/123456')).status).toBe(400);
        expect((await f.fetchBody('x'.repeat(3000))).status).toBe(400);
        expect((await worker.fetch(new Request(url), f.env)).status).toBe(405);
        expect((await worker.fetch(new Request(url + '?x=1'), f.env)).status).toBe(404);
        f.limit.mockResolvedValue({ success: false });
        expect((await f.post(payment)).status).toBe(429);
    });
    it('keeps errors closed and does not release partial matches when data is missing', async () => {
        const f = fixture();
        f.env.NOV_2 = '';
        expect((await f.post(payment)).status).toBe(503);
        f.limit.mockRejectedValue(new Error());
        expect((await f.post(payment)).status).toBe(503);
    });
    it('preserves visible characters and converts decimal currency exactly to fen', () => {
        expect(receiptMemoPrefix(' 👩🏻‍🍳猫来了')).toBe('👩🏻‍🍳猫');
        expect(receiptMemoPrefix('好')).toBe('好');
        expect(receiptCents('６.６')).toBe(660);
        expect(receiptCents('６。６６')).toBe(666);
        expect(receiptCents('6,66')).toBe(666);
        expect(receiptCents('6,666')).toBeUndefined();
        expect(receiptCents('0.01')).toBe(1);
        expect(receiptCents('6.666')).toBeUndefined();
    });
});
