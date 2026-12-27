/**
 * vitest 全局 setup — 为 Node 环境补齐浏览器 API.
 *  - fake-indexeddb/auto: 把 indexedDB / IDBKeyRange 等挂到 globalThis,
 *    让 activeMsgStore.ts 在 Node 里能直接跑.
 *  - localStorage stub: 不少模块在模块加载时不读 localStorage, 但运行时会读
 *    (pushVapid / activeMsgClient 等), 给最简易 in-memory 实现.
 *  - 构建注入常量: vite.config.ts 的 define 在 Node 里没人替换, 而 utils/buildInfo.ts
 *    模块顶层就要读它们, 不补的话 import 到它的测试直接 ReferenceError.
 */

import 'fake-indexeddb/auto';
import { vi } from 'vitest';

// vi.waitFor 默认只等 1 秒。它等的是条件成立，成立就立刻返回，这个数只决定多久算失败；
// 全量并行时一次模块加载或读库就可能超过 1 秒，条件还没成立就被判失败。单处另写了时限的照旧。
const waitFor = vi.waitFor;
vi.waitFor = ((callback, options) => waitFor(callback, typeof options === 'number' ? options : { timeout: 20_000, ...options })) as typeof vi.waitFor;

// jsdom does not implement native dialog methods. Match the open/close contract
// for component tests; real top-layer layout/focus is verified in browser fixtures.
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
}


class MemStorage {
  private store = new Map<string, string>();
  getItem(k: string) { return this.store.has(k) ? this.store.get(k)! : null; }
  setItem(k: string, v: string) { this.store.set(k, String(v)); }
  removeItem(k: string) { this.store.delete(k); }
  clear() { this.store.clear(); }
  key(i: number) { return Array.from(this.store.keys())[i] ?? null; }
  get length() { return this.store.size; }
}

if (typeof (globalThis as any).localStorage === 'undefined') {
  (globalThis as any).localStorage = new MemStorage();
}

const BUILD_DEFINES: Record<string, string | boolean> = {
  __BUILD_BRANCH__: 'test',
  __BUILD_COMMIT__: '0000000',
  __BUILD_TIME__: '1970-01-01 00:00',
  __BUILD_BADGE_VISIBLE__: false,
};
for (const [name, value] of Object.entries(BUILD_DEFINES)) {
  if (typeof (globalThis as any)[name] === 'undefined') {
    (globalThis as any)[name] = value;
  }
}
