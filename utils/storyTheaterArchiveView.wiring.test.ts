import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
    fileURLToPath(new URL('../components/date/story/StoryTheaterSession.tsx', import.meta.url)),
    'utf8',
).replace(/\r\n?/g, '\n');

it('剧情记忆转化只上报入口和固定结果', () => {
    const usage = readFileSync(new URL('./storyTheaterUsage.ts', import.meta.url), 'utf8');
    expect(usage.match(/trackEvent\('[^\r\n]+/g)).toEqual([
        "trackEvent('打开剧情记忆转化');",
        "trackEvent('转化剧情角色记忆', { 结果: '成功' });",
        "trackEvent('转化剧情角色记忆', { 结果: '失败' });",
    ]);
});

const archivedBlock = source.slice(
    source.indexOf('const archived = mirrorArchived(message, entry);'),
    source.indexOf("if (message.role === 'user') return <section", source.indexOf('const archived = mirrorArchived(message, entry);')),
);

it('emits only fixed outcome labels for branch, date and review actions', () => {
    const surfaces = ['StoryTheater', 'StoryTheaterSession', 'StoryTimelinePanel', 'StoryReviewPanel', 'StoryWorldPanel', 'StoryArchivePanel', 'StoryPresetMergeDialog'];
    const calls = surfaces.flatMap(name => {
        const text = readFileSync(new URL('../components/date/story/' + name + '.tsx', import.meta.url), 'utf8');
        return [...text.matchAll(/trackEvent\('(创建剧情分支|标注剧情时间|确认剧情归档|打开剧情分支时间轴|切换剧情分支|生成剧情校对草稿失败|查看本轮剧情前情|查看剧情世界状态|保存剧情世界状态|保存剧情创作纪念|预览剧情创作纪念|剧情状态更新不完整|打开剧情预设合并|合并剧情预设)'([^)]*)\)/g)]
            .map(match => [match[1], match[2]]);
    });
    for (const event of ['创建剧情分支', '标注剧情时间', '确认剧情归档', '保存剧情世界状态', '保存剧情创作纪念']) {
        expect(calls.filter(([name]) => name === event).map(([, args]) => args).sort()).toEqual([
            ", { 结果: '失败' }", ", { 结果: '成功' }",
        ]);
    }
    expect(calls.filter(([name]) => name === '合并剧情预设').map(([, args]) => args).sort()).toEqual([
        ", { 结果: '取消' }", ", { 结果: '失败', 原因: '保存副本' }", ", { 结果: '成功' }",
    ]);
    for (const event of ['打开剧情分支时间轴', '切换剧情分支', '生成剧情校对草稿失败', '查看本轮剧情前情', '查看剧情世界状态', '预览剧情创作纪念', '剧情状态更新不完整', '打开剧情预设合并']) {
        const matches = calls.filter(([name]) => name === event);
        expect(matches.length).toBeGreaterThan(0);
        expect(matches.every(([, args]) => args === '')).toBe(true);
    }
    expect(source.match(/trackEvent\('(?:保存剧情独立向量|剧情独立向量归档失败|手动触发剧情向量归档)'[^\n]+/g)).toEqual([
        "trackEvent('保存剧情独立向量');",
        "trackEvent('剧情独立向量归档失败', { 原因: failureStage });",
        "trackEvent('手动触发剧情向量归档', { 入口: archiveError ? '重试归档' : '立即归档' });",
    ]);
    expect(source.match(/failureStage = [^;]+;/g)).toEqual(["failureStage = '检查配置';", "failureStage = '提取或存储';"]);
});

describe('剧情正常记忆归档原文入口', () => {
    it('真实时间陪伴归档后仍使用可展开原文的 details，而不是不可点击占位', () => {
        expect(archivedBlock).toContain("entry.writesToCharacterMemory\n                                ? '已作为正常记忆归档'");
        expect(archivedBlock).toContain('展开查看原文');
        expect(archivedBlock).toContain('<details key={message.id}');
        expect(archivedBlock).toContain('open={isExpanded}');
        expect(archivedBlock).toContain('{isExpanded && <div');
        expect(archivedBlock).not.toContain('if (entry.writesToCharacterMemory) return <div');
    });

    it('分页、批量展开和完整导出接线不会退化', () => {
        expect(source).toContain('const STORY_PAGE_SIZE = 10;');
        expect(source).toContain('messages.slice(messagePage * STORY_PAGE_SIZE');
        expect(source).toContain("allPageArchivesExpanded ? '全部收起' : '全部展开'");
        expect(source).toContain("title='导出全部剧情原文'");
        expect(source).toContain("<StoryPagination className='mt-8'");
    });

    it('已归档楼层接入长按与展开操作按钮，保留正文内部折叠卡片排除，并使用原子自动归档与固定枚举埋点', () => {
        expect(archivedBlock).toContain('<details key={message.id} {...pressHandlersFor(message)}');
        expect(archivedBlock).toContain("data-story-archive-summary=''");
        expect(archivedBlock).toContain('suppressNextSummaryClickRef.current');
        expect(archivedBlock).toContain('操作此楼层');
        expect(source).toContain("summary:not([data-story-archive-summary])");
        expect(source).toContain('runStoryAutoArchive(entry.id');
        expect(source).not.toContain('archives: [...entry.archives');
        expect(source).toContain("trackEvent('拆开剧情事件盒', { 入口: '剧情页', 类型: archive.strategy === 'vector' ? '独立向量' : '事件盒', 结果: '成功' })");
        expect(source).toContain("trackEvent('删除剧情后续楼层', { 起点: '普通楼层', 结果: '成功' })");
        expect(source).toContain("trackEvent('删除剧情后续楼层', { 起点: archive.strategy === 'vector' ? '独立向量' : '事件盒', 结果: '成功' })");
        expect(source).toContain('拆开{menuActionState.label}');
        expect(source).toContain('删除{menuActionState.label}及之后全部');
        expect(source).toContain('删除此楼层及之后全部');
    });
});
