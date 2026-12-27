// @vitest-environment jsdom
// Spark 生成的评论按库里最新的帖子合并：期间的收藏、用户评论保留，已删的帖子不写回。
import { expect, it, vi } from 'vitest';
import { DB } from './db';
import { addSparkComments, SPARK_COMMENTS_ADDED_EVENT } from './sparkRefresh';

const comment = (id: string) => ({ id, authorName: '路人', authorAvatar: '', content: id, likes: 0, isCharacter: false }) as any;
const post = (patch = {}) => ({ id: 'p1', authorName: '小明', authorAvatar: '', title: '标题', content: '', images: [], likes: 1, isCollected: false, isLiked: false, comments: [comment('u1')], timestamp: 1, tags: [], ...patch }) as any;

it('合并进最新的帖子并通知开着的页面', async () => {
    await DB.saveSocialPost(post({ isCollected: true, comments: [comment('u1'), comment('u2')] }));
    const seen = vi.fn();
    window.addEventListener(SPARK_COMMENTS_ADDED_EVENT, event => seen((event as CustomEvent).detail));
    expect(await addSparkComments('p1', [comment('r1')])).toBe(true);
    const saved = (await DB.getSocialPosts()).find(p => p.id === 'p1')!;
    expect(saved.isCollected).toBe(true);
    expect(saved.comments.map(c => c.id)).toEqual(['u1', 'u2', 'r1']);
    expect(seen).toHaveBeenCalledWith({ postId: 'p1', comments: [comment('r1')] });
});

it('帖子已删除：不写回', async () => {
    await DB.saveSocialPost(post());
    await DB.deleteSocialPost('p1');
    expect(await addSparkComments('p1', [comment('r1')])).toBe(false);
    expect((await DB.getSocialPosts()).some(p => p.id === 'p1')).toBe(false);
});
