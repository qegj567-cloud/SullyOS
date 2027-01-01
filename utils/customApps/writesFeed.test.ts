// @vitest-environment jsdom
// 写入目标 feed.post：以用户身份在哔哔发一条动态，以及由它连带出来的角色评论、路人评论、私聊记忆卡怎么挂到同一笔写入上。
// 规则见 docs/custom-apps.md「写入记录与撤销」：后续流程拿着带来源标记的动态再生成东西时，新东西登记到同一笔写入的 effects，撤销时倒着全删。
// 用户自己手发的动态走同一条链，不带来源标记、不碰写入记录（回归守卫）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../amsgStateSync', () => ({ markAmsgStateDirty: vi.fn() }));
vi.mock('../safeApi', async (original) => ({ ...await original<typeof import('../safeApi')>(), safeFetchJson: vi.fn() }));

import { DB } from '../db';
import { safeFetchJson } from '../safeApi';
import { commentOnFriendPost, deleteFriendPost, ensurePublicFriendFeed, publishFriendPost, PUBLIC_FRIEND_FEED, readFriendFeed, type FriendPost } from '../friendFeed';
import { prepareFriendFeedMainTask, consumeFriendFeedMainReply } from '../friendFeedMain';
import { runImmediateFriendReplies } from '../friendFeedReplies';
import type { APIConfig, CharacterProfile, Message, UserProfile } from '../../types';
import { createCustomAppHost, type CustomAppWriteConfirm, type CustomAppWriteRequest } from './hostApi';
import { checkCustomAppWrite, CUSTOM_APP_CHAT_CHANGED_EVENT, executeCustomAppWrite, undoCustomAppWrite } from './writes';
import type { CustomAppManifest, CustomAppWritePurpose } from './types';

const app = { id: 'demo.feed', name: '写字板' };
const purposes: CustomAppWritePurpose[] = [{ id: 'post', label: '发动态', target: 'feed.post', trigger: 'user' }];
const manifest: CustomAppManifest = {
  id: app.id, name: app.name, version: '1', author: '小明', description: '', api: 1,
  permissions: ['write'], modelPurposes: [], writePurposes: purposes,
};
const charA = { id: 'a', name: '小白', systemPrompt: '白的设定', memories: [], mountedWorldbooks: [],
  contextRangePolicyVersion: 1, contextRangeMode: 'manual', contextLimit: 20 } as unknown as CharacterProfile;
const charB = { ...charA, id: 'b', name: '小绿', systemPrompt: '绿的设定' } as CharacterProfile;
const user = { name: '小明', avatar: '', bio: '' } as UserProfile;
const api = { baseUrl: 'https://example.invalid/v1', model: 'test', apiKey: '' } as APIConfig;
const zw = String.fromCodePoint(0x200b);

let confirmWrite: ReturnType<typeof vi.fn<(request: CustomAppWriteConfirm) => Promise<'allow'>>>;
let taps = 0;
let chatChanges: string[] = [];
const onChatChanged = (event: Event) => chatChanges.push((event as CustomEvent<{ charId: string }>).detail.charId);

const host = () => createCustomAppHost({
  manifest, source: 'file', grants: {}, saveGrants: async () => {},
  storage: { call: vi.fn() },
  data: { checkWrite: checkCustomAppWrite, write: (request: CustomAppWriteRequest) => executeCustomAppWrite(app, request) } as any,
  ui: { confirmWrite } as any,
  usage: { get: () => ({ auto: 0, user: 0 }), add: () => {} },
});
const write = async (data: Record<string, unknown>) =>
  ((await host().call('write', ['post', data], { tap: false, taps: ++taps })) as { id: string }).id;
const origin = (writeId: string) => ({ appId: app.id, purposeId: 'post', writeId });
const appPost = async () => (await readFriendFeed()).posts.find((post) => post.initiatedBy)!;
const postById = async (id: string) => (await readFriendFeed()).posts.find((post) => post.id === id);
const cards = async (charId: string) => (await DB.getMessagesByCharId(charId, true)).filter((m: Message) => m.type === 'friend_feed_card');
const effectsOf = async (writeId: string) => (await DB.getCustomAppWrite(writeId))!.effects;

/** 角色在下一次私聊回复里捎带处理哔哔通知：本人评论一句，另带一位路人。不发网络请求。 */
async function replyInChat(charId: string, postId: string, comment: string) {
  const task = await prepareFriendFeedMainTask(charId);
  if (!task) return undefined;
  await consumeFriendFeedMainReply(charId, '好呀', [{
    requestId: task.id, kind: 'comment', postId, comment,
    npcActions: [{ kind: 'comment', name: '路过的猫', text: `${comment}（路人）`, postId }],
  }]);
  return task;
}

/** 模型对每个哔哔请求都回一条本人评论。 */
const modelComments = (postId: string, comment: string) => vi.mocked(safeFetchJson).mockImplementation(async (_url, init) => {
  const body = JSON.parse(String(init!.body));
  const requestId = body.messages.map((m: { content: unknown }) => JSON.stringify(m.content)).join('\n').match(/\\"requestId\\":\\"([^\\"]+)\\"/)![1];
  return { choices: [{ message: { content: JSON.stringify({ friendFeedAction: { requestId, kind: 'comment', postId, comment } }) } }] };
});

beforeEach(async () => {
  vi.mocked(safeFetchJson).mockReset();
  await DB.deleteDB();
  localStorage.clear();
  confirmWrite = vi.fn(async () => 'allow' as const);
  chatChanges = [];
  window.addEventListener(CUSTOM_APP_CHAT_CHANGED_EVENT, onChatChanged);
  await DB.saveCharacter(charA);
  await DB.saveCharacter(charB);
  await DB.saveUserProfile(user);
});
afterEach(() => window.removeEventListener(CUSTOM_APP_CHAT_CHANGED_EVENT, onChatChanged));

describe('发动态', () => {
  beforeEach(() => ensurePublicFriendFeed());

  it('不合规的内容被拒，不弹确认', async () => {
    for (const data of [{}, { text: '' }, { text: ` ${zw}\n` }, { text: 1 }, { text: ['嗨'] }, { text: 'x'.repeat(4001) }]) {
      await expect(write(data), JSON.stringify(data).slice(0, 40)).rejects.toThrow('invalid_argument');
    }
    expect(confirmWrite).not.toHaveBeenCalled();
    expect((await readFriendFeed()).posts).toEqual([]);
  });

  it('确认框里的就是发出去的；账号、广场、配图这些 App 给不了；动态带来源标记，记录的第一条就是它；关注用户的角色排上通知', async () => {
    const id = await write({
      text: ` 今天${zw}很好\n第二行 `,
      id: 'post-evil', circleId: 'elsewhere', authorId: 'a', authorName: '小白', accountId: 'alt', images: [{ url: 'data:image/png;base64,AA==', thumbnail: 'data:image/png;base64,AA==' }],
      imageCards: [{ caption: '假图', description: '假的' }], comments: [{ id: 'c', authorId: 'a', authorName: '小白', text: '编的', createdAt: 1 }],
      createdAt: 1, initiatedBy: { appId: 'other' },
    });
    const post = await appPost();
    expect(confirmWrite.mock.calls[0][0].items[0].text).toBe(post.text);
    expect(post).toEqual({
      id: post.id, circleId: PUBLIC_FRIEND_FEED, audienceIds: ['a', 'b'], authorId: 'user', accountId: 'main', accountTags: [], authorName: '小明',
      text: '今天很好\n第二行', createdAt: expect.any(Number), comments: [], initiatedBy: origin(id),
    } satisfies FriendPost);
    expect(post.id).not.toBe('post-evil');
    expect(post.createdAt).toBeGreaterThan(1);
    expect(await effectsOf(id)).toEqual([{ kind: 'friend_post', id: post.id }]);
    expect((await readFriendFeed()).notices?.map((notice) => notice.charId).sort()).toEqual(['a', 'b']);
  });

  it('4000 字以内照收，正好到上限也行', async () => {
    await write({ text: 'x'.repeat(4000) });
    expect((await appPost()).text).toHaveLength(4000);
  });
});

it('没打开过哔哔（公共广场还没建）：unavailable，不弹确认，不替用户建，不留写入记录', async () => {
  await expect(write({ text: '嗨' })).rejects.toThrow('unavailable');
  expect(confirmWrite).not.toHaveBeenCalled();
  const feed = await readFriendFeed();
  expect(feed.publicFeed).toBeUndefined();
  expect(feed.posts).toEqual([]);
  expect(await DB.getCustomAppWrites(app.id)).toEqual([]);
});

describe('连带的评论和记忆卡', () => {
  beforeEach(() => ensurePublicFriendFeed());

  it('私聊回复捎带的评论、路人评论、角色的记忆卡都挂在同一笔写入上，各自带来源标记', async () => {
    const id = await write({ text: '今天去看海了' });
    const post = await appPost();
    expect(await replyInChat('a', post.id, '真好')).toBeTruthy();
    const [self, npc] = (await postById(post.id))!.comments;
    expect(self).toMatchObject({ authorId: 'a', text: '真好', initiatedBy: origin(id) });
    expect(npc).toMatchObject({ authorKind: 'npc', text: '真好（路人）', initiatedBy: origin(id) });
    const [card] = await cards('a');
    expect(card.metadata).toMatchObject({ source: 'friend_feed', initiatedBy: origin(id), friendFeedComment: { postId: post.id, comment: '真好' } });
    expect(await effectsOf(id)).toEqual([
      { kind: 'friend_post', id: post.id },
      { kind: 'friend_comment', id: JSON.stringify([post.id, self.id]) },
      { kind: 'message', id: String(card.id) },
      { kind: 'friend_comment', id: JSON.stringify([post.id, npc.id]) },
    ]);
  });

  it('用户评论后角色接话：调用记录标出是哪个 App 的哪个入口引出来的，用户自己的评论不带标记', async () => {
    const id = await write({ text: '今天去看海了' });
    const post = await appPost();
    await commentOnFriendPost(post.id, user.name, '有人吗', 'mine', () => 0);
    modelComments(post.id, '我在');
    await runImmediateFriendReplies(post.id, user, api, undefined, 'mine');
    expect(vi.mocked(safeFetchJson).mock.calls.map((call) => call[4])).toStrictEqual([
      { appName: '哔哔', charId: 'a', charName: '小白', purpose: '评论接话', initiatedBy: { appName: '写字板', purposeLabel: '发动态' } },
    ]);
    const comments = (await postById(post.id))!.comments;
    expect(comments.find((comment) => comment.id === 'mine')).not.toHaveProperty('initiatedBy');
    const reply = comments.find((comment) => comment.authorId === 'a')!;
    expect(reply.initiatedBy).toEqual(origin(id));
    const [card] = await cards('a');
    expect(card.metadata.initiatedBy).toEqual(origin(id));
    expect((await effectsOf(id)).slice(1)).toEqual([
      { kind: 'friend_comment', id: JSON.stringify([post.id, reply.id]) },
      { kind: 'message', id: String(card.id) },
    ]);
  });

  it('App 卸载后（写入记录没了）：调用记录不标来源，评论照样落库', async () => {
    await write({ text: '今天去看海了' });
    const post = await appPost();
    await DB.deleteCustomApp(app.id);
    await commentOnFriendPost(post.id, user.name, '有人吗', 'mine', () => 0);
    modelComments(post.id, '我在');
    await runImmediateFriendReplies(post.id, user, api, undefined, 'mine');
    expect(vi.mocked(safeFetchJson).mock.calls[0][4]).toStrictEqual({ appName: '哔哔', charId: 'a', charName: '小白', purpose: '评论接话' });
    expect((await postById(post.id))!.comments.some((comment) => comment.authorId === 'a')).toBe(true);
  });

  it('用户自己手发的动态走同一条链：不带来源标记，不碰写入记录，调用记录归属不变', async () => {
    const touched = vi.spyOn(DB, 'updateCustomAppWrite');
    const postId = await publishFriendPost(PUBLIC_FRIEND_FEED, user.name, '自己发的');
    await replyInChat('a', postId, '收到');
    // 小白那条评论和下面的接话请求若落在同一毫秒，会被当成「这轮已经回过」而不再接话；隔开一拍。
    await new Promise((resolve) => setTimeout(resolve, 2));
    await commentOnFriendPost(postId, user.name, '有人吗', 'mine', () => 0);
    modelComments(postId, '我在');
    await runImmediateFriendReplies(postId, user, api, undefined, 'mine');
    expect(vi.mocked(safeFetchJson).mock.calls.map((call) => call[4])).toStrictEqual([
      { appName: '哔哔', charId: 'a', charName: '小白', purpose: '评论接话' },
    ]);
    const post = (await postById(postId))!;
    expect(post.comments.length).toBeGreaterThanOrEqual(3);
    for (const row of [post, ...post.comments]) expect(row).not.toHaveProperty('initiatedBy');
    for (const card of await cards('a')) expect(card.metadata).not.toHaveProperty('initiatedBy');
    expect(touched).not.toHaveBeenCalled();
    touched.mockRestore();
  });
});

describe('撤销', () => {
  beforeEach(() => ensurePublicFriendFeed());

  it('动态、评论、记忆卡都删掉；别的动态、别的私聊消息不受影响；私聊页收到刷新', async () => {
    const id = await write({ text: '今天去看海了' });
    const post = await appPost();
    await replyInChat('a', post.id, '真好');
    // 一次私聊回复会把排着的通知一起领走，用户自己的那条等前一条处理完再发
    const otherId = await publishFriendPost(PUBLIC_FRIEND_FEED, user.name, '自己发的');
    expect(await replyInChat('a', otherId, '收到')).toBeTruthy();
    const chat = await DB.saveMessage({ charId: 'a', role: 'user', type: 'text', content: '在吗' });
    const kept = (await cards('a')).filter((card) => !card.metadata.initiatedBy);
    expect(kept).toHaveLength(1);
    chatChanges = [];

    await expect(undoCustomAppWrite(id)).resolves.toEqual({ ok: true });
    const feed = await readFriendFeed();
    expect(feed.posts.map((row) => row.id)).toEqual([otherId]);
    expect(feed.posts[0].comments.map((comment) => comment.text)).toEqual(['收到', '收到（路人）']);
    expect(feed.notices?.some((notice) => notice.postId === post.id)).toBe(false);
    expect(await cards('a')).toEqual(kept);
    expect((await DB.getMessageById(chat))?.content).toBe('在吗');
    expect(chatChanges).toEqual(['a']);
    expect((await DB.getCustomAppWrite(id))!.undoneAt).toEqual(expect.any(Number));
  });

  it('用户在哔哔里手动删这条动态：角色写下的记忆卡照旧保留', async () => {
    await write({ text: '今天去看海了' });
    const post = await appPost();
    await replyInChat('a', post.id, '真好');
    await deleteFriendPost(post.id);
    expect(await postById(post.id)).toBeUndefined();
    expect(await cards('a')).toHaveLength(1);
  });

  it('撤销发生在评论生成之前：已经发出去的捎带请求回来也不落库，没领到的通知和接话任务不再跑', async () => {
    const id = await write({ text: '今天去看海了' });
    const post = await appPost();
    // a 的私聊回复已经带着通知发出去了；用户还在动态下评论了一句，接话任务排上了
    const task = (await prepareFriendFeedMainTask('a'))!;
    expect(task).toBeTruthy();
    await commentOnFriendPost(post.id, user.name, '有人吗', 'mine', () => 0);

    await expect(undoCustomAppWrite(id)).resolves.toEqual({ ok: true });
    await consumeFriendFeedMainReply('a', '好呀', [{ requestId: task.id, kind: 'comment', postId: post.id, comment: '真好',
      npcActions: [{ kind: 'comment', name: '路过的猫', text: '路过', postId: post.id }] }]);
    expect(await prepareFriendFeedMainTask('b')).toBeUndefined();
    modelComments(post.id, '我在');
    await expect(runImmediateFriendReplies(post.id, user, api, undefined, 'mine')).rejects.toThrow();
    expect(safeFetchJson).not.toHaveBeenCalled();
    expect((await readFriendFeed()).posts).toEqual([]);
    expect(await cards('a')).toEqual([]);
    expect(await cards('b')).toEqual([]);
    expect(await effectsOf(id)).toEqual([{ kind: 'friend_post', id: post.id }]);
  });
});
