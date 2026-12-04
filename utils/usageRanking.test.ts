import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildUsageRanking, DELETED_CHARACTER_LABEL, DELETED_GROUP_LABEL } from './usageRanking';
import type { UsageObjectSummary } from './usageStats';

const object = (patch: Partial<UsageObjectSummary> & Pick<UsageObjectSummary, 'kind' | 'id' | 'messages'>): UsageObjectSummary => ({
    userMessages: 0, chars: 0, chatDays: 0, encounters: 0, calls: 0, callSeconds: 0, firstPrivateAt: null, ...patch,
});

describe('使用情况页的角色排行', () => {
    it('按名字显示角色和群，按条数从多到少排', () => {
        const rows = buildUsageRanking([
            object({ kind: 'character', id: 'c1', messages: 10, encounters: 2, calls: 1, firstPrivateAt: 300 }),
            object({ kind: 'group', id: 'g1', messages: 30 }),
        ], [{ id: 'c1', name: '小明' }], [{ id: 'g1', name: '周末小队' }]);
        expect(rows.map(r => [r.name, r.messages, r.deleted])).toEqual([['周末小队', 30, false], ['小明', 10, false]]);
        expect(rows[1]).toMatchObject({ encounters: 2, calls: 1, firstChatAt: 300 });
        expect(rows[0].firstChatAt).toBeNull();
    });

    it('找不到的角色、找不到的群各合成一行，不露编号，合并后重新排序', () => {
        const rows = buildUsageRanking([
            object({ kind: 'character', id: 'live', messages: 20 }),
            object({ kind: 'character', id: 'gone-1', messages: 15, encounters: 1, firstPrivateAt: 500 }),
            object({ kind: 'character', id: 'gone-2', messages: 10, calls: 3, firstPrivateAt: 200 }),
            object({ kind: 'group', id: 'gone-group', messages: 4 }),
        ], [{ id: 'live', name: '小明' }], []);
        expect(rows.map(r => r.name)).toEqual([DELETED_CHARACTER_LABEL, '小明', DELETED_GROUP_LABEL]);
        expect(rows[0]).toMatchObject({ deleted: true, messages: 25, encounters: 1, calls: 3, firstChatAt: 200 });
        expect(JSON.stringify(rows)).not.toMatch(/gone/);
    });

    it('同名的角色和群不会因为编号相同被合并', () => {
        const rows = buildUsageRanking([
            object({ kind: 'character', id: 'same', messages: 2 }),
            object({ kind: 'group', id: 'same', messages: 1 }),
        ], [{ id: 'same', name: '小明' }], [{ id: 'same', name: '小明的群' }]);
        expect(rows.map(r => r.name)).toEqual(['小明', '小明的群']);
    });
});

describe('使用情况页的埋点', () => {
    // 属性只能是源码里写死的枚举，任何数字都不上报（docs/analytics.md「加新埋点的规矩」）
    it('页面里只有切换范围、重新统计和年度报告入口三条，属性是写死的值', () => {
        const page = readFileSync(path.resolve(__dirname, '../components/settings/UsageStatsPage.tsx'), 'utf8');
        expect(page.match(/trackEvent\([^)]*\)/g)).toEqual([
            "trackEvent('切换使用情况时间范围', { 范围: next === 'all' ? '全部时间' : next === thisYear ? '今年' : '往年' })",
            "trackEvent('打开年度报告', { 入口: '使用情况页' })",
            "trackEvent('重新统计使用情况')",
        ]);
    });

    it('打开页面只在设置里发一处，入口是三个写死的值之一', () => {
        const settings = readFileSync(path.resolve(__dirname, '../apps/Settings.tsx'), 'utf8');
        expect(settings.match(/trackEvent\('打开使用情况'[^)]*\)/g)).toEqual(["trackEvent('打开使用情况', { 入口: entrance })"]);
        expect(settings).toContain("const openUsage = (entrance: '设置' | '备份与恢复' | '存储空间组件') =>");
        expect([...settings.matchAll(/openUsage\(([^)]*)\)/g)].map(m => m[1]).sort())
            .toEqual(["'备份与恢复'", "'存储空间组件'", "'设置'"]);
    });
});
