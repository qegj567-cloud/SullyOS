// 覆盖守卫：源码里每个模型请求的 purpose 都要在演示示例里有交代（写了、待写、或带理由地不写）。
import { expect, it } from 'vitest';
import { scanPurposes } from '../../../../test/helpers/demoKit';
import { DEMO_GROUPS, matchesPurpose } from './index';

const { found, unresolved } = scanPurposes();
const registered = Object.entries(DEMO_GROUPS).flatMap(([group, { replies, pending, skipped }]) =>
    [...Object.keys(replies), ...pending, ...Object.keys(skipped)].map(key => ({ key, group })));

it('每个模型请求的用途名都扫得出来：扫不出来的写法要登记，否则会悄悄漏过去', () => {
    expect(unresolved).toEqual([]);
});

it('源码里的每个 purpose 都登记在某个分组里', () => {
    expect(found.size).toBeGreaterThan(150);
    const missing = [...found].filter(([purpose]) => !registered.some(({ key }) => matchesPurpose(key, purpose)));
    // 新增模型请求后挂在这里：在 worker/fake-llm/src/demo/<分组>.ts 写一条示例，或登记进 pending / skipped
    expect(missing).toEqual([]);
});

it('登记的 purpose 都还在源码里，改名后不会留下用不上的示例', () => {
    const stale = registered.filter(({ key }) => ![...found.keys()].some(purpose => key === purpose || matchesPurpose(key, purpose)));
    expect(stale).toEqual([]);
});

it('同一个 purpose 只登记一次', () => {
    const keys = registered.map(({ key }) => key);
    expect(keys.filter((key, i) => keys.indexOf(key) !== i)).toEqual([]);
});

it('不写的都写明理由', () => {
    for (const { skipped } of Object.values(DEMO_GROUPS)) {
        for (const [key, reason] of Object.entries(skipped)) expect(reason.trim(), key).not.toBe('');
    }
});
