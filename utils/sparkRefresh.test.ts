// @vitest-environment jsdom
// Spark 刷新存帖失败的报错归属：桌面组件（多是后台自动刷新）只记警告，Spark 里手动刷新的进「查看报错」。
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

import { refreshSparkFeed, type SparkRefreshSource } from './sparkRefresh';
import { DB } from './db';

afterEach(() => vi.restoreAllMocks());

async function refreshWithFailedSave(source: SparkRefreshSource) {
    const posts = [{ authorName: '路人', title: '标题', content: '正文' }];
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ choices: [{ message: { content: JSON.stringify(posts) } }] }));
    vi.spyOn(DB, 'saveSocialPost').mockRejectedValue(new Error('磁盘已满'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const saved = await refreshSparkFeed({
        apiConfig: { apiKey: 'k', baseUrl: 'https://llm.test/v1', model: 'm' } as any,
        characters: [], userProfile: { name: '小明' } as any,
        identity: { socialProfile: { name: '小明', avatar: '', bio: '' }, characterHandles: {} },
        source,
    });
    expect(saved).toHaveLength(1);
    await vi.waitFor(() => expect(error.mock.calls.length + warn.mock.calls.length).toBeGreaterThan(0));
    return { error, warn };
}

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
