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
        expect(receiptCents('0.01')).toBe(1);
        expect(receiptCents('6.666')).toBeUndefined();
    });
});
