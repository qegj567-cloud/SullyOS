/**
 * 【兼容代码】给旧浏览器内核补上缺少的标准能力（polyfill）。
 *
 * - 只在缺能力的浏览器上由 loader.js 加载，应用代码不要 import 本文件，直接按标准写法使用这些能力。
 * - 逐项判断，自带的能力不替换；行为以标准为准，不加自创的东西。
 * - 增减一项时，loader.js 的检测条件、docs/browser-support.md 的清单一起改；
 *   最低支持版本提高到某一项已普及时，删掉那一项，全部普及后整个目录可以删除。
 */
export {};

const define = (target: object, name: string, value: unknown) =>
    Object.defineProperty(target, name, { value, configurable: true, writable: true });

// 用 require 是为了只在缺的时候才执行：core-js 装上时会连带换掉它认为不够标准的自带实现。
// Chrome 98 / Safari 15.4
if (typeof globalThis.structuredClone !== 'function') require('core-js/modules/web.structured-clone.js');
// Chrome 93 / Safari 15.4
if (typeof Object.hasOwn !== 'function') require('core-js/modules/es.object.has-own.js');
// Chrome 99 / Safari 16。判断全局类在不在，是因为测试在 Node 里跑
if (globalThis.CanvasRenderingContext2D && !('roundRect' in CanvasRenderingContext2D.prototype)) require('canvas-roundrect-polyfill');

// 停止信号的三项能力是分几个版本加进内核的，所以要分开判断。
// abortcontroller-polyfill 只看缺不缺 reason，会整个跳过 Chrome 98–102，还会换掉两个全局类，因此没有采用。

// Chrome 98 / Safari 15.4
if (!('reason' in AbortSignal.prototype)) {
    const reasons = new WeakMap<AbortSignal, unknown>();
    const defaultReason = () => new DOMException('signal is aborted without reason', 'AbortError');
    const nativeAbort = AbortController.prototype.abort;
    define(AbortController.prototype, 'abort', function abort(this: AbortController, reason?: unknown) {
        // 监听函数里就会读 reason，要在触发之前记好；重复停止时保留第一次的原因。
        if (!this.signal.aborted) reasons.set(this.signal, reason === undefined ? defaultReason() : reason);
        nativeAbort.call(this);
    });
    Object.defineProperty(AbortSignal.prototype, 'reason', {
        configurable: true,
        enumerable: true,
        get(this: AbortSignal) {
            // 浏览器自己停掉的信号（如 Request.signal）没有经过上面的 abort，第一次读时补默认原因。
            if (this.aborted && !reasons.has(this)) reasons.set(this, defaultReason());
            return reasons.get(this);
        },
    });
    define(AbortSignal, 'abort', (reason?: unknown) => {
        const controller = new AbortController();
        controller.abort(reason);
        return controller.signal;
    });
}

// Chrome 100 / Safari 15.4
if (!('throwIfAborted' in AbortSignal.prototype)) {
    define(AbortSignal.prototype, 'throwIfAborted', function throwIfAborted(this: AbortSignal) {
        if (this.aborted) throw this.reason;
    });
}

// Chrome 103 / Safari 16
if (!('timeout' in AbortSignal)) {
    define(AbortSignal, 'timeout', (milliseconds: number) => {
        const controller = new AbortController();
        setTimeout(() => controller.abort(new DOMException('signal timed out', 'TimeoutError')), milliseconds);
        return controller.signal;
    });
}
