/**
 * Spark 内容分享到聊天：帖子卡片（social_card）和主页卡片（social_profile_card）。
 *
 * 给模型看的文字在分享那一刻写进消息正文，卡片画面读 metadata。群聊历史、归档、记忆提取都直接读正文，
 * 不认识主页卡片的旧版本也能读到、显示成这段文字。
 */
import type { SocialAppProfile, SocialPost } from '../types';

/** 「我的」页三个数字：用户可在编辑资料里改，没填时显示这里的默认数 */
export const SPARK_PROFILE_STATS = [
    ['followingCount', '关注', '142'],
    ['followerCount', '粉丝', '12.5k'],
    ['likeCount', '获赞与收藏', '8902'],
] as const;

/** 主页卡片的内容：分享那一刻「我的」页上的样子，之后改资料不影响已发出的卡片。头像只存图片引用。 */
export type SparkProfileShare = Required<SocialAppProfile> & { sparkId: string };

export function sparkProfileShare(profile: SocialAppProfile, sparkId: string): SparkProfileShare {
    const stats = Object.fromEntries(SPARK_PROFILE_STATS.map(([key, , fallback]) => [key, profile[key]?.trim() || fallback])) as Record<typeof SPARK_PROFILE_STATS[number][0], string>;
    return { name: profile.name, avatar: profile.avatar, bio: profile.bio?.trim() || '', sparkId, ...stats };
}

export const sparkProfileShareText = (share: SparkProfileShare): string => [
    '[用户分享了自己的 Spark 主页]',
    `昵称: ${share.name}`,
    `Spark 号: ${share.sparkId}`,
    `简介: ${share.bio || '(未填写)'}`,
    SPARK_PROFILE_STATS.map(([key, label]) => `${label}: ${share[key]}`).join(' | '),
].join('\n');

/** 楼主或评论者是不是用户本人。早期帖子没有 authorType，比对名字。 */
export const isSparkUserAuthor = (author: { authorName?: string; authorType?: string }, userName: string): boolean =>
    author.authorType ? author.authorType === 'user' : author.authorName === userName;

/**
 * 帖子卡片的正文，楼主和评论者里的用户本人带标注。
 * myHandles 是读这段文字的角色自己的马甲，只有私聊传；群聊由全体成员共用，不标马甲。
 */
export function sparkPostShareText(post: Partial<SocialPost>, userName: string, myHandles: readonly string[] = []): string {
    const tag = (author: { authorName?: string; authorType?: string }) => {
        const name = author.authorName || '路人';
        if (myHandles.includes(name)) return `${name} (你自己的马甲)`;
        return isSparkUserAuthor(author, userName) ? `${name} (用户)` : name;
    };
    const comments = (post.comments || []).map(comment => `${tag(comment)}: ${comment.content}`).join(' | ');
    return `[用户分享了 Spark 笔记]\n楼主: ${tag(post)}\n标题: ${post.title}\n内容: ${post.content}\n热评: ${comments}`;
}
