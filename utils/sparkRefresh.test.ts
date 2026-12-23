// @vitest-environment jsdom
// Spark 刷新：新帖存进库才算成功。
// 存帖失败的报错归属：桌面组件（多是后台自动刷新）只记警告，Spark 里手动刷新的进「查看报错」。
// 规则见 docs/dev-debug.md「哪些失败进查看报错」。
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('./sparkRetention', () => ({ loadSparkRetention: vi.fn(async () => ({})), pruneSparkPosts: vi.fn(async () => 0) }));
vi.mock('./chatContextRange', () => ({ loadCharacterContextMessages: vi.fn(async () => []) }));
vi.mock('./socialGeneration', () => ({
    buildSparkGenerationContext: () => '',
    resolveSparkAuthor: (item: any) => ({ name: item.authorName }),
}));
vi.mock('./context', () => ({ ContextBuilder: { buildGroupWorldbookRequest: () => [] } }));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));

import { refreshSparkFeed, SPARK_POSTS_ADDED_EVENT, type SparkRefreshSource } from './sparkRefresh';
import { DB } from './db';

afterEach(() => vi.restoreAllMocks());

const refresh = (source: SparkRefreshSource, signal?: AbortSignal) => {
    const posts = [{ authorName: '路人', title: '标题', content: '正文' }];
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ choices: [{ message: { content: JSON.stringify(posts) } }] }));
    return refreshSparkFeed({
        apiConfig: { apiKey: 'k', baseUrl: 'https://llm.test/v1', model: 'm' } as any,
        characters: [], userProfile: { name: '小明' } as any,
        identity: { socialProfile: { name: '小明', avatar: '', bio: '' }, characterHandles: {} },
        source, signal,
    });
};

async function refreshWithFailedSave(source: SparkRefreshSource) {
    vi.spyOn(DB, 'saveSocialPost').mockRejectedValue(new Error('磁盘已满'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const added = vi.fn();
    window.addEventListener(SPARK_POSTS_ADDED_EVENT, added);
    // 没存进库就不进列表、不算刷新成功
    await expect(refresh(source)).rejects.toThrow('磁盘已满');
    window.removeEventListener(SPARK_POSTS_ADDED_EVENT, added);
    expect(added).not.toHaveBeenCalled();
    return { error, warn };
}

it('存帖期间推荐流被清空：不再把这批帖子放回列表', async () => {
    const controller = new AbortController();
    vi.spyOn(DB, 'saveSocialPost').mockImplementation(async () => { controller.abort(); });
    const added = vi.fn();
    window.addEventListener(SPARK_POSTS_ADDED_EVENT, added);
    expect(await refresh('app', controller.signal)).toBeNull();
    window.removeEventListener(SPARK_POSTS_ADDED_EVENT, added);
    expect(added).not.toHaveBeenCalled();
});

it('桌面组件刷新存帖失败只记警告，不点亮报错胶囊', async () => {
    const { error, warn } = await refreshWithFailedSave('widget');
    expect(error).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith('[Spark] 新帖存库失败', expect.any(Error));
});

it('Spark 里手动刷新存帖失败照常进「查看报错」', async () => {
    const { error, warn } = await refreshWithFailedSave('app');
    expect(warn).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith('[Spark] 新帖存库失败', expect.any(Error));
});
