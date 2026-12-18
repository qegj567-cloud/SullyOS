// 用户亲手操作的失败只提示一处：Spark 删帖、清空推荐流等库里写完才报成功，失败只弹一条失败提示；
// 聊天大图「保存图片」的分享失败只在预览页显示。这几处在大组件里，用源码守卫钉住。
// 规则见 docs/dev-debug.md「哪些失败进查看报错」。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
/** 截出 start 到 end 之间的源码（找不到就报错）。 */
const between = (source: string, start: string, end: string) => {
    const from = source.indexOf(start);
    expect(from, start).toBeGreaterThanOrEqual(0);
    const to = source.indexOf(end, from);
    expect(to, end).toBeGreaterThan(from);
    return source.slice(from, to + end.length);
};

it('Spark 删帖：等库里删掉才从列表拿走、提示成功；失败只弹一条', () => {
    const src = read('../apps/SocialApp.tsx');
    const body = between(src, 'const handleDeletePost = async', "addToast('帖子已删除', 'success');");
    expect(body.indexOf('await DB.deleteSocialPost(postId)')).toBeGreaterThanOrEqual(0);
    expect(body.indexOf('await DB.deleteSocialPost(postId)')).toBeLessThan(body.indexOf('removePostFromFeed(postId)'));
    expect(body).toContain("addToast('删除失败，请重试', 'error')");
    expect(src.match(/DB\.deleteSocialPost\(/g)).toHaveLength(1);
});

it('Spark 清空推荐流：等库里清空才清列表、提示成功；失败只弹一条', () => {
    const src = read('../apps/SocialApp.tsx');
    const body = between(src, 'const handleClearFeed = async', "addToast('推荐流已清空', 'success');");
    expect(body.indexOf('await DB.clearSocialPosts()')).toBeGreaterThanOrEqual(0);
    expect(body.indexOf('await DB.clearSocialPosts()')).toBeLessThan(body.indexOf('setFeed([])'));
    expect(body).toContain("addToast('清空失败，请重试', 'error')");
});

it('聊天大图保存：分享失败交给预览页提示，不再进「查看报错」', () => {
    const src = read('../components/chat/ChatImage.tsx');
    expect(src).toMatch(/shareOrDownloadBlob\(\{[^}]*handlesFailure: true[^}]*\}\)/);
});

it('一起写小说手动保存创作档案：写完才提示已保存', () => {
    const src = read('../components/novel/NovelWriter.tsx');
    const body = between(src, 'const saveDraft = async', "addToast('创作档案已保存', 'success');");
    expect(body).toContain('await updateCharacter(');
    expect(body).toContain("addToast('创作档案保存失败，请重试', 'error')");
});
