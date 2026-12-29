// 旧浏览器内核的补齐（docs/browser-support.md）。Node 自带这些能力，这里按内核版本拿掉再装，看应用用到的行为对不对。
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bundlePolyfills } from '../../scripts/browser-compat-plugin';
import { buildChatRequestPayload } from '../chatRequestPayload';

type Ability = [owner: object, name: string];
const CLONE: Ability = [globalThis, 'structuredClone'];
const HAS_OWN: Ability = [Object, 'hasOwn'];
const REASON: Ability = [AbortSignal.prototype, 'reason'];
const THROW: Ability = [AbortSignal.prototype, 'throwIfAborted'];
const TIMEOUT: Ability = [AbortSignal, 'timeout'];
const NATIVE_ABORT: Ability = [AbortController.prototype, 'abort'];
const STATIC_ABORT: Ability = [AbortSignal, 'abort'];
const ALL = [CLONE, HAS_OWN, REASON, THROW, TIMEOUT, NATIVE_ABORT, STATIC_ABORT];
const originals = ALL.map(([owner, name]) => Object.getOwnPropertyDescriptor(owner, name)!);
const current = () => ALL.map(([owner, name]) => Object.getOwnPropertyDescriptor(owner, name));

/** 各版 Chrome 缺的能力。 */
const KERNELS: Record<string, Ability[]> = {
    92: [CLONE, HAS_OWN, REASON, THROW, TIMEOUT],
    97: [CLONE, REASON, THROW, TIMEOUT],
    99: [THROW, TIMEOUT],
    102: [TIMEOUT],
};

// 跑的是发布用的那份打包结果
let code = '';
beforeAll(async () => { code = await bundlePolyfills(process.cwd(), true); });

function installOn(missing: Ability[]) {
    for (const [owner, name] of missing) Reflect.deleteProperty(owner, name);
    (0, eval)(code);
}

afterEach(() => {
    ALL.forEach(([owner, name], index) => Object.defineProperty(owner, name, originals[index]));
});

describe.each(Object.entries(KERNELS))('Chrome %s', (_version, missing) => {
    it('停止时带上原因，监听函数里就能读到，重复停止保留第一次的', () => {
        installOn(missing);
        const controller = new AbortController();
        const seen: unknown[] = [];
        controller.signal.addEventListener('abort', () => seen.push(controller.signal.reason), { once: true });
        expect(controller.signal.reason).toBeUndefined();
        expect(() => controller.signal.throwIfAborted()).not.toThrow();

        const reason = new Error('用户停止');
        controller.abort(reason);
        controller.abort(new Error('第二次'));
        expect(seen).toEqual([reason]);
        expect(() => controller.signal.throwIfAborted()).toThrow(reason);
    });

    it('没写原因时是 AbortError，每次读到同一个', () => {
        installOn(missing);
        const controller = new AbortController();
        controller.abort();
        expect(controller.signal.reason).toMatchObject({ name: 'AbortError' });
        expect(controller.signal.reason).toBe(controller.signal.reason);
        expect(AbortSignal.abort('已停止').reason).toBe('已停止');
    });

    it('限时到点报 TimeoutError', async () => {
        installOn(missing);
        const signal = AbortSignal.timeout(5);
        expect(signal.aborted).toBe(false);
        await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
        expect(() => signal.throwIfAborted()).toThrow(expect.objectContaining({ name: 'TimeoutError' }));
    });

    it('深拷贝互不影响，日期、Map 保持原类型；hasOwn 不看原型链', () => {
        installOn(missing);
        const source = { list: [{ text: '你好' }], at: new Date(0), map: new Map([['a', 1]]), none: undefined };
        const copy = structuredClone(source);
        expect(copy).toEqual(source);
        copy.list[0].text = '改了';
        expect(source.list[0].text).toBe('你好');
        expect(copy.at).toBeInstanceOf(Date);
        expect(copy.map).toBeInstanceOf(Map);
        expect(Object.hasOwn(source, 'none')).toBe(true);
        expect(Object.hasOwn(source, 'toString')).toBe(false);
    });

    it('带停止信号组装私聊请求：能走完，停止后按原因中断', async () => {
        installOn(missing);
        const input = (signal: AbortSignal) => ({
            signal, char: { id: 'c1', name: '小满', systemPrompt: '', memories: [] }, userProfile: { name: '小明' },
            groups: [], emojis: [], categories: [], contextLimit: 20,
            historyMsgs: [{ id: 1, charId: 'c1', role: 'user', type: 'text', content: '在吗', timestamp: 1 }],
        }) as unknown as Parameters<typeof buildChatRequestPayload>[0];
        const { fullMessages } = await buildChatRequestPayload(input(new AbortController().signal));
        expect(JSON.stringify(fullMessages)).toContain('在吗');
        await expect(buildChatRequestPayload(input(AbortSignal.abort(new Error('用户停止'))))).rejects.toThrow('用户停止');
    });
});

it('能力齐全的浏览器上，加载了也什么都不改', () => {
    installOn([]);
    expect(current()).toEqual(originals);
});

describe('按需加载', () => {
    const loader = readFileSync(new URL('./loader.js', import.meta.url), 'utf8');
    const load = (missing: string[]) => {
        const write = vi.fn();
        const signal = Object.fromEntries(['reason', 'throwIfAborted'].filter(name => !missing.includes(name)).map(name => [name, () => {}]));
        const AbortSignal = Object.assign(function () {}, missing.includes('timeout') ? {} : { timeout() {} }, { prototype: signal });
        const context: Record<string, unknown> = {
            CanvasRenderingContext2D: { prototype: missing.includes('roundRect') ? {} : { roundRect() {} } },
            AbortSignal, structuredClone: missing.includes('structuredClone') ? undefined : () => {}, console,
            document: { write, currentScript: { getAttribute: () => '/assets/build/browser-compat-test.js' } },
        };
        context.window = context;
        runInNewContext(`${missing.includes('hasOwn') ? 'delete Object.hasOwn;' : ''}${loader}`, context);
        return write;
    };

    it('能力齐全时不加载', () => expect(load([])).not.toHaveBeenCalled());
    it.each(['structuredClone', 'hasOwn', 'roundRect', 'reason', 'throwIfAborted', 'timeout'])('只缺 %s 也会加载', name => {
        const write = load([name]);
        expect(write).toHaveBeenCalledTimes(1);
        expect(write.mock.calls[0][0]).toContain('src="/assets/build/browser-compat-test.js"');
    });
});
