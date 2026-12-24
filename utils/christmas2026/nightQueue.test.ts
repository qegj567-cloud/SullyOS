import { describe, it, expect, vi } from 'vitest';
import { NightQueue, prepareNextLines, type Billing } from './nightQueue';
const mocks = vi.hoisted(() => ({ send: vi.fn(),build:vi.fn(async (_: unknown, m: unknown) => m) }));
vi.mock('../context', () => ({ ContextBuilder: { buildCharacterRequest: mocks.build } }));
vi.mock('../characterApi', () => ({ resolveDialogueApi: () => ({ baseUrl: 'https://local.invalid', apiKey:'test', model:'test' }) }));
vi.mock('../safeApi', () => ({ safeFetchJson: mocks.send, extractJson: JSON.parse }));
vi.mock('./prompts', () => ({ CHRISTMAS_BANNED_WORDS:['违禁'] }));

describe('守夜请求预算', () => {
    it('提前准备、相同阶段去重、单次失败后继续，计数单调且不超过四次', async () => {
        const events: Billing[] = [];
        const q = new NightQueue(b => events.push(b));
        const task = vi.fn(async () => 'ok');
        const first = q.run(0,task,Boolean);
        expect(q.run(0,task,Boolean)).toBe(first);
        expect(await q.run(1,async () => { throw Error('no service'); },Boolean)).toBeUndefined();
        await q.run(2,task,Boolean);
        await q.run(3,task,Boolean);
        expect(task).toHaveBeenCalledTimes(3);
        expect(events.filter(e => e.stage === 'running').map(e => e.count)).toEqual([1,2,3,4]);
        expect(events.at(-1)?.fallback).toBe(true);
    });
    it('停止能退出等待，未开始的步骤不再发出，晚到的响应不能接管画面', async () => {
        const log: Billing[] = [];
        const q = new NightQueue(b => log.push(b));
        let finish!: (s:string) => void;
        const first = q.run(0,() => new Promise<string>(r => { finish = r; }),Boolean);
        const next = vi.fn(async () => 'late');
        const second = q.run(1,next,Boolean);
        await Promise.resolve();
        q.stop();
        expect(await first).toBeUndefined();
        expect(await second).toBeUndefined();
        finish('late');
        await q.run(2,next,Boolean);
        expect(next).not.toHaveBeenCalled();
        expect(log.at(-1)).toMatchObject({stage:'stopped', count:1});
    });
    it('失败和没有可用内容都留下原因，用户停下的不记', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const reason = Error('no service');
            const q = new NightQueue(() => {});
            await q.run(0,async () => { throw reason; },Boolean);
            expect(warn).toHaveBeenLastCalledWith(expect.stringContaining('第二章对白'), reason);
            await q.run(1,async () => '',Boolean);
            expect(warn).toHaveBeenLastCalledWith(expect.stringContaining('第三章对白'));
            const pending = q.run(2,signal => new Promise((_,reject) => signal.addEventListener('abort',() => reject(signal.reason))),Boolean);
            await new Promise(resolve => setTimeout(resolve));
            q.stop();
            await pending;
            await new Promise(resolve => setTimeout(resolve));
            expect(warn).toHaveBeenCalledTimes(2);
        } finally { warn.mockRestore(); }
    });
    it('只收录这一章的对白，不接受模型制定的结局和数值', async () => {
        mocks.send.mockResolvedValueOnce({choices:[{message:{content:'<thought>{"music":"草稿"}</thought>{"music":"我来打拍子。","bell":"违禁","ending":"window","score":100}'}}]});
        const signal = new AbortController().signal;
        const actor={memoryPalaceInjection:'另一场召回',roomPlatesInjection:'另一场门牌'};
        expect(await prepareNextLines(actor as any, {} as any, {} as any, 1, [], signal)).toEqual({music:'我来打拍子。'});
        expect(mocks.build.mock.calls[0][0]).toMatchObject({char:{memoryPalaceInjection:'',roomPlatesInjection:''}});
        expect(actor).toEqual({memoryPalaceInjection:'另一场召回',roomPlatesInjection:'另一场门牌'});
        expect(mocks.send.mock.calls[0][1].signal).toBe(signal);
        expect(mocks.send.mock.calls[0][2]).toBe(0);
        expect(mocks.send.mock.calls[0][1].__sullyFixedOutputLimit).toBe(true);
    });
});
