import { afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import type { APIConfig, CharacterProfile, UserProfile, VRCardMeta, VRWorldNovel } from '../../types';
import { buildChatRequestPayload } from '../chatRequestPayload';
import { loadCharacterContextMessages } from '../chatContextRange';
import { DB } from '../db';
import { safeFetchJson } from '../safeApi';
import { libraryCardPrompt, libraryReadingText } from './libraryCard';
import { buildAnnotation, buildNovelAsync } from './novel';
import { runVRSession, type VRSessionDeps } from './runSession';

vi.mock('../safeApi', async importOriginal => ({ ...await importOriginal<typeof import('../safeApi')>(), safeFetchJson: vi.fn() }));

afterEach(() => { vi.clearAllMocks(); });

it.each([false, true])('从自己的书签开始读，并将已读梗概、原句和对应批注传入下一次私聊（手动=%s）', async manual => {
    const id = 'test-reader-' + manual;
    const bookId = 'novel-' + id;
    const userProfile = { name: '我' } as UserProfile;
    const char = {
        id, name: '陆冬', vrState: {
            enabled: true, intervalMinutes: 120, novelBookmarks: { [bookId]: 1 },
            novelReadingMode: 'categories', preferredNovelCategoryIds: [id],
            excludedAutoRooms: ['guestbook', 'gym', 'postoffice', 'theater', 'sar', 'music'],
        },
    } as CharacterProfile;
    // The third text in the current window is long enough to put the ending in a later visit.
    const texts = ['没在本轮读到的序章', '他把手贴到镜面。陆冬自己变成了狗。', '他回身追着尾巴跑。' + '蹄声。'.repeat(13000), '未读结局解开了诅咒'.repeat(200)];
    const novel: VRWorldNovel = {
        ...await buildNovelAsync('镜中的陆冬', ''), id: bookId, categoryId: id, summary: '书封泄漏大结局',
        segments: texts.map((text, idx) => ({ idx, text, chars: text.length })),
    };
    await DB.saveVRNovel(novel);
    await DB.saveCharacter(char);
    vi.mocked(safeFetchJson).mockResolvedValue({ choices: [{ message: { content: [
        '<本段梗概>书中陆冬照镜子，发现自己变成了狗，开始追尾巴。</本段梗概>',
        '<批注 段落="1"><摘句>陆冬自己变成了狗。</摘句>难怪镜子里只有一双垂耳朵。</批注>',
        '<批注 段落="2"><摘句>这句是模型编的</摘句>这个转身太好笑了。</批注>',
        '<批注 段落="99">乱报段号的批注</批注>',
        '<动态>在图书馆停下来想了很久。</动态>',
    ].join('\n') } }] });
    const updateCharacter: VRSessionDeps['updateCharacter'] = async (charId, update) => {
        const current = (await DB.getCharacter(charId))!;
        await DB.saveCharacter({ ...current, ...(typeof update === 'function' ? update(current) : update) });
    };
    const result = await runVRSession({
        char, characters: [char], manual, ...(manual ? { forcedRoom: 'library' as const } : {}),
        groups: [], updateCharacter, apiConfig: { baseUrl: 'https://model.invalid/v1', model: 'test' } as APIConfig, userProfile,
    });
    expect(result).toMatchObject({ ok: true, room: 'library' });
    expect(safeFetchJson).toHaveBeenCalledTimes(1);
    const request = JSON.parse(String(vi.mocked(safeFetchJson).mock.calls[0][1].body));
    const pages = request.messages.at(-1).content;
    expect(pages).toContain('陆冬自己变成了狗。');
    expect(pages).not.toMatch(/没在本轮读到的序章|未读结局解开了诅咒|书封泄漏大结局/);
    expect((await DB.getCharacter(id))!.vrState?.novelBookmarks?.[bookId]).toBe(3);
    const [card] = await DB.getVRCardsByCharId(id, 1);
    const meta = card.metadata as VRCardMeta;
    expect(meta.annotationRefs).toHaveLength(2);
    expect(meta.annotationRefs?.[0].sourceQuote).toBe('陆冬自己变成了狗。');
    expect(meta.annotationRefs?.[1].sourceQuote).toBeUndefined();
    expect(meta.annotationRefs?.[1].segmentExcerpt).toMatch(/^他回身追着尾巴跑/);
    expect(card.content).toBe(libraryReadingText(meta));
    await DB.saveMessage({ charId: id, role: 'user', type: 'text', content: '书里的你怎么了？' });
    const nextRequest = async () => {
        const payload = await buildChatRequestPayload({
            scene: 'chat.private', recallEntryPoint: 'chat_app', char, userProfile, groups: [], emojis: [], categories: [],
            historyMsgs: await loadCharacterContextMessages(char), contextLimit: 50,
        });
        return payload.fullMessages.map(m => m.content).find(content => typeof content === 'string' && content.includes('原文摘句：')) as string;
    };
    const body = await nextRequest();
    expect(body).toContain('阅读《镜中的陆冬》 第 2–3 段 / 共 4 段');
    expect(body).toContain('本段梗概：书中陆冬照镜子，发现自己变成了狗');
    expect(body).toContain('原文摘句：陆冬自己变成了狗。\n我的页边批注：难怪镜子里只有一双垂耳朵。');
    expect(body).toContain('同段节选：他回身追着尾巴跑');
    expect(body).not.toMatch(/这句是模型编的|乱报段号|未读结局|没在本轮|蹄声。.{100}蹄声/);
    expect((await DB.getVRAnnotations(bookId)).map(a => a.authorId)).toEqual([id,id]);
    expect(await DB.getVRCardsByCharId('other-' + id, 10)).toHaveLength(0);
    await DB.editVRAnnotation(meta.annotationRefs![0].id!, '镜中的我很难认出自己。');
    await DB.editVRAnnotation(meta.annotationRefs![1].id!, null);
    const edited = await nextRequest();
    expect(edited).toContain('原文摘句：陆冬自己变成了狗。\n我的页边批注：镜中的我很难认出自己。');
    expect(edited).not.toMatch(/垂耳朵|同段节选|这个转身太好笑/);
    expect(safeFetchJson).toHaveBeenCalledTimes(1);
});

it('旧卡仅恢复当轮已存的书名和阅读范围；多条新批注在私聊中共用预算', () => {
    const meta: VRCardMeta = { vrCard: true, room: 'library', activity: '已读', novelId: 'n', novelTitle: '旧书', segRange: [4,5] };
    expect(libraryCardPrompt('读完了\n批注：\n· 原有的感想', meta)).toBe('《旧书》 第 5 段\n读完了\n批注：\n· 原有的感想');
    const refs = Array.from({length:32}, (_,i) => ({ id: String(i), segIdx: 4, text: '一'.repeat(1500), sourceQuote: '句'.repeat(500) }));
    const body = libraryReadingText({ ...meta, readingTotalSegments: 6, readingExcerpt: '这是真的原文', annotationRefs: refs });
    expect(body).toContain('已读片段节选：这是真的原文');
    expect(body).not.toContain('本段梗概');
    expect(body).toContain('另有 24 条批注在书中');
    expect(body.length).toBeLessThan(3000);
});

it('单卡手动从本机补节选，在同一书签与重读批注之间只认原轮次，再次点击不写入', async () => {
    const char = { id: 'reader-repair', name: '林夏' } as CharacterProfile;
    const userProfile = { name: '我' } as UserProfile;
    const book = { ...await buildNovelAsync('旧册', ''), segments: ['上一轮', '林夏摸了摸狗耳朵。', '寻回尾巴的结局'].map((text,idx) => ({idx,text,chars:text.length})) };
    await DB.saveVRNovel(book);
    const note = { ...buildAnnotation({ novelId: book.id, segIdx: 1, authorId: char.id, authorName: char.name, content: '原来是我。' }), createdAt: 1000 };
    await DB.saveVRAnnotation(note);
    await DB.saveVRAnnotation({ ...note, id: 'another-read', createdAt: 99000 });
    await DB.saveVRAnnotation({ ...note, id: 'another-person', authorId: 'other-reader' });
    const legacy = {
        charId: char.id, role: 'assistant' as const, type: 'vr_card' as const, timestamp: 1020,
        metadata: { vrCard: true, room: 'library', novelId: book.id, novelTitle: book.title, segRange: [1,2], activity:'翻开了旧册。', annotationExcerpts:[note.content] } satisfies VRCardMeta,
        content: '「彼方 · 图书馆」\n翻开了旧册。\n批注：\n· 原来是我。',
    };
    const cardId = await DB.saveMessage(legacy);
    expect((await DB.restoreVRLibraryCardSources(cardId, 'other-reader')).message).toBeUndefined();
    const restored = await DB.restoreVRLibraryCardSources(cardId, char.id);
    expect(restored.restored).toBe(true);
    expect(restored.message?.metadata).toMatchObject({annotationIds:[note.id], annotationRefs:[{ id: note.id, segmentExcerpt:'林夏摸了摸狗耳朵。' }]});
    expect(restored.message?.metadata?.readingSummary).toBeUndefined();
    expect((await DB.restoreVRLibraryCardSources(cardId, char.id)).restored).toBe(false);
    const payload = await buildChatRequestPayload({ scene:'chat.private', recallEntryPoint:'chat_app', char,userProfile, groups:[], emojis:[], categories:[],
        historyMsgs:await loadCharacterContextMessages(char),contextLimit:20 });
    const body = payload.fullMessages.find(m => typeof m.content === 'string' && m.content.includes('阅读《旧册》'))!.content;
    expect(body).toContain('同段节选：林夏摸了摸狗耳朵。\n我的页边批注：原来是我。');
    expect(body).not.toMatch(/原文摘句|本段梗概|上一轮|寻回尾巴/);
    const unlinked = await DB.saveMessage(legacy);
    await DB.saveVRAnnotation({ ...note, id:'ambiguous-old-note' });
    expect((await DB.restoreVRLibraryCardSources(unlinked, char.id)).message).toBeUndefined();
    expect((await DB.getMessageById(unlinked))?.content).toBe(legacy.content);
    await DB.deleteVRNovel(book.id);
    expect((await DB.restoreVRLibraryCardSources(unlinked, char.id)).message).toBeUndefined();
    expect((await DB.getMessageById(unlinked))?.content).toBe(legacy.content);
    expect(safeFetchJson).not.toHaveBeenCalled();
});

it('私聊原卡的补回入口及统计只使用固定结果，不采集书目正文', () => {
    const screen = readFileSync(new URL('../../apps/Chat.tsx', import.meta.url), 'utf8');
    const item = readFileSync(new URL('../../components/chat/MessageItem.tsx', import.meta.url), 'utf8');
    expect(screen).toContain('onRestoreLibraryCard={restoreLibraryCard}');
    expect(item).toContain('onRestoreLibraryCard(m); }}>从书库补回已读原文');
    expect([...screen.matchAll(/trackEvent\('补全彼方读书卡原文', (.*?)\)/g)].map(match => match[1]).sort())
        .toEqual(["{ 结果: '已补回' }", "{ 结果: '无法定位' }", "{ 结果: '本机失败' }"].sort());
});
