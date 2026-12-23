/**
 * 年度报告埋点的隐私回归：属性只能是源码里写死的枚举，不上报任何数字、百分位、角色名或模型写的内容
 * （docs/analytics.md「加新埋点的规矩」、docs/year-review.md「埋点」）。新增或改动一处 trackEvent，这里要跟着改。
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const calls = (source: string) => source.match(/trackEvent\([^)]*\)/g) ?? [];
const yearReviewCalls = (source: string) => calls(source).filter(call => call.includes('年度报告'));

describe('年度报告的埋点', () => {
    it('components/yearReview 里每一处都是写死的事件名和属性', () => {
        const dir = path.join(root, 'components/yearReview');
        const all = readdirSync(dir).filter(f => f.endsWith('.tsx')).flatMap(f => calls(readFileSync(path.join(dir, f), 'utf8')));
        expect(all.sort()).toEqual([
            "trackEvent('分享年度报告', { 方式: '保存图片', 结果: '失败' })",
            "trackEvent('分享年度报告', { 方式: '保存图片', 结果: '失败' })",
            "trackEvent('分享年度报告', { 方式: '保存图片', 结果: result === 'shared' ? '分享' : result === 'downloaded' ? '下载' : '取消' })",
            "trackEvent('分享年度报告', { 方式: '按板块保存', 结果: '失败' })",
            "trackEvent('分享年度报告', { 方式: '按板块保存', 结果: result === 'shared' ? '分享' : result === 'downloaded' ? '下载' : '取消' })",
            "trackEvent('分享年度报告', { 方式: bundle ? '发送整份报告' : '发给角色' })",
            "trackEvent('分享年度报告', { 方式: '复制文字' })",
            "trackEvent('删除年度报告')",
            "trackEvent('回看年度报告')",
            "trackEvent('年度报告不点评')",
            "trackEvent('年度报告评论', { 操作: !text ? '删除' : previous ? '修改' : '新写' })",
            "trackEvent('打开年度合影')", // 选完角色进入形象页
            "trackEvent('打开年度合影')", // 翻页时重选
            "trackEvent('确认年度合影', { 状态: hasPhoto ? '有形象' : '无形象' })",
            "trackEvent('再生成年度报告')",
            "trackEvent('生成年度报告', { 结果: RESULT_LABEL[result.status], 所选角色: char.id === sorted[0]?.id ? '第一名' : '其他' })",
            "trackEvent('看完年度报告')",
        ].sort());
    });

    it('生成结局的取值是写死的五种', () => {
        const session = read('components/yearReview/YearReviewSession.tsx');
        expect(session).toContain("ok: '成功', noApi: '没配API', requestFailed: '请求失败', badFormat: '格式不对', cancelled: '中途离开',");
    });

    it('删除在确认之后才记', () => {
        const session = read('components/yearReview/YearReviewSession.tsx');
        const remove = session.slice(session.indexOf('const removeRecord'), session.indexOf('const back = '));
        expect(remove.indexOf('if (!ok) return;')).toBeLessThan(remove.indexOf("trackEvent('删除年度报告')"));
    });

    it('打开的三个入口各发一处，入口是写死的值', () => {
        expect(yearReviewCalls(read('components/PhoneShell.tsx')).sort()).toEqual([
            "trackEvent('年度报告开场页', { 操作: go ? '去看看' : '以后再说' })",
            "trackEvent('打开年度报告', { 入口: '开场页' })",
        ].sort());
        expect(yearReviewCalls(read('components/ValentineEvent.tsx'))).toEqual(["trackEvent('打开年度报告', { 入口: '特别时光' })"]);
        expect(yearReviewCalls(read('components/settings/UsageStatsPage.tsx'))).toEqual(["trackEvent('打开年度报告', { 入口: '使用情况页' })"]);
    });
});
