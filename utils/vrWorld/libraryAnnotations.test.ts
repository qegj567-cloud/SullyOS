import { beforeEach, describe, expect, it } from 'vitest';
import { DB } from '../db';
import { buildAnnotation, buildNovelAsync, getReadingWindow } from './novel';
import { buildLibraryRoomTurn, LIBRARY_OUTPUT_FORMAT } from './prompts';
import { buildHelpDeskKnowledge, helpTopicLabel } from '../sullyHelpDesk';
import type { CharacterProfile, Message, VRCardMeta, VRNovelAnnotation } from '../../types';

const makeChar = (id: string, name: string, novelBookmarks: Record<string, number> = {}): CharacterProfile => ({
    id,
    name,
    avatar: '',
    description: '',
    personality: '温和克制，说话慢条斯理',
    systemPrompt: '',
    memories: [],
    vrState: {
        enabled: true,
        intervalMinutes: 120,
        currentRoom: 'library',
        novelBookmarks,
    },
} as unknown as CharacterProfile);

describe('彼方图书馆 · 批注编辑删除与动态联动', () => {
    const novelId = 'vrnovel_test_sync';

    beforeEach(async () => {
        await DB.deleteVRNovel(novelId);
        await DB.deleteCharacter('char_a');
        await DB.deleteCharacter('char_b');
        await DB.clearMessages('char_a');
        await DB.clearMessages('char_b');
    });

    it('编辑单条批注时同步更新对应动态卡片的摘要与正文，不影响同卡其他批注', async () => {
        const a1: VRNovelAnnotation = {
            ...buildAnnotation({ novelId, segIdx: 0, authorId: 'char_a', authorName: '阿白', content: '完全OOC的毒舌锐评第一条' }),
            id: 'vrann_sync_1',
            createdAt: 1000,
        };
        const a2: VRNovelAnnotation = {
            ...buildAnnotation({ novelId, segIdx: 1, authorId: 'char_a', authorName: '阿白', content: '正常的第二条感想' }),
            id: 'vrann_sync_2',
            createdAt: 1001,
        };
        await DB.saveVRAnnotation(a1);
        await DB.saveVRAnnotation(a2);

        const meta: VRCardMeta = {
            vrCard: true,
            room: 'library',
            activity: '读了《测试书》第 1~2 段，留下了 2 条批注。',
            novelId,
            novelTitle: '测试书',
            segRange: [0, 2],
            annotationIds: [a1.id, a2.id],
            annotationExcerpts: [a1.content, a2.content],
            annotationRefs: [
                { id: a1.id, segIdx: 0, text: a1.content },
                { id: a2.id, segIdx: 1, text: a2.content },
            ],
        };
        const msgId = await DB.saveMessage({
            charId: 'char_a',
            role: 'assistant',
            type: 'vr_card',
            content: [
                '「彼方 · 图书馆」',
                '阿白读了《测试书》第 1~2 段，留下了 2 条批注。',
                '批注：',
                `· ${a1.content}`,
                `· ${a2.content}`,
            ].join('\n'),
            metadata: meta,
            timestamp: 1010,
        } as Omit<Message, 'id'>);

        await DB.editVRAnnotation(a1.id, '#1234 改成符合阿白温和语气的批注');

        const anns = await DB.getVRAnnotations(novelId);
        expect(anns.find(x => x.id === a1.id)?.content).toBe('改成符合阿白温和语气的批注');
        expect(anns.find(x => x.id === a2.id)?.content).toBe('正常的第二条感想');

        const cards = await DB.getVRCardsByCharId('char_a', 10);
        const updated = cards.find(c => c.id === msgId)!;
        expect(updated.metadata?.annotationExcerpts).toEqual(['改成符合阿白温和语气的批注', '正常的第二条感想']);
        expect(updated.metadata?.annotationRefs).toEqual([
            { id: a1.id, segIdx: 0, text: '改成符合阿白温和语气的批注' },
            { id: a2.id, segIdx: 1, text: '正常的第二条感想' },
        ]);
        expect(updated.content).toContain('· 改成符合阿白温和语气的批注');
        expect(updated.content).not.toContain('完全OOC的毒舌锐评第一条');
    });

    it('删除单条批注时清理悬空回应标记，并从动态卡片摘除该条摘要（删空时去掉批注段）', async () => {
        const a1: VRNovelAnnotation = {
            ...buildAnnotation({ novelId, segIdx: 0, authorId: 'char_a', authorName: '阿白', content: '要删掉的抽风批注' }),
            id: 'vrann_del_1',
            createdAt: 2000,
        };
        const replyFromB: VRNovelAnnotation = {
            ...buildAnnotation({ novelId, segIdx: 0, authorId: 'char_b', authorName: '小黑', content: '接一句你的话', targetAnnotationId: a1.id }),
            id: 'vrann_del_reply',
            createdAt: 2100,
        };
        await DB.saveVRAnnotation(a1);
        await DB.saveVRAnnotation(replyFromB);

        const msgId = await DB.saveMessage({
            charId: 'char_a',
            role: 'assistant',
            type: 'vr_card',
            content: '「彼方 · 图书馆」\n阿白读了《测试书》第 1~2 段。\n批注：\n· 要删掉的抽风批注',
            metadata: {
                vrCard: true,
                room: 'library',
                activity: '读了《测试书》第 1~2 段。',
                novelId,
                novelTitle: '测试书',
                segRange: [0, 2],
                annotationIds: [a1.id],
                annotationExcerpts: ['要删掉的抽风批注'],
                annotationRefs: [{ id: a1.id, segIdx: 0, text: '要删掉的抽风批注' }],
            } satisfies VRCardMeta,
            timestamp: 2005,
        } as Omit<Message, 'id'>);

        await DB.editVRAnnotation(a1.id, null);

        const anns = await DB.getVRAnnotations(novelId);
        expect(anns.map(x => x.id)).toEqual([replyFromB.id]);
        expect(anns[0].targetAnnotationId).toBeUndefined();

        const cards = await DB.getVRCardsByCharId('char_a', 10);
        const card = cards.find(c => c.id === msgId)!;
        expect(card.metadata?.annotationIds).toEqual([]);
        expect(card.metadata?.annotationExcerpts).toEqual([]);
        expect(card.metadata?.annotationRefs).toEqual([]);
        expect(card.content).toBe('「彼方 · 图书馆」\n阿白读了《测试书》第 1~2 段。');
    });

    it('删除读书动态时连带删除该轮批注、清理他人悬空回应，并在未继续往后读时回退书签', async () => {
        await DB.saveCharacter(makeChar('char_a', '阿白', { [novelId]: 4 }));
        await DB.saveCharacter(makeChar('char_b', '小黑', { [novelId]: 4 }));

        const prevRoundAnn: VRNovelAnnotation = {
            ...buildAnnotation({ novelId, segIdx: 0, authorId: 'char_a', authorName: '阿白', content: '上一轮留下的批注' }),
            id: 'vrann_round_1',
            createdAt: 1000,
        };
        const badRoundAnn: VRNovelAnnotation = {
            ...buildAnnotation({ novelId, segIdx: 2, authorId: 'char_a', authorName: '阿白', content: '这一轮抽风的批注' }),
            id: 'vrann_round_2',
            createdAt: 3000,
        };
        const otherReply: VRNovelAnnotation = {
            ...buildAnnotation({ novelId, segIdx: 2, authorId: 'char_b', authorName: '小黑', content: '回应这句', targetAnnotationId: badRoundAnn.id }),
            id: 'vrann_other_reply',
            createdAt: 3500,
        };
        await DB.saveVRAnnotation(prevRoundAnn);
        await DB.saveVRAnnotation(badRoundAnn);
        await DB.saveVRAnnotation(otherReply);

        const badMsgId = await DB.saveMessage({
            charId: 'char_a',
            role: 'assistant',
            type: 'vr_card',
            content: '「彼方 · 图书馆」\n阿白读了《测试书》第 3~4 段。\n批注：\n· 这一轮抽风的批注',
            metadata: {
                vrCard: true,
                room: 'library',
                activity: '读了《测试书》第 3~4 段。',
                novelId,
                novelTitle: '测试书',
                segRange: [2, 4],
                annotationIds: [badRoundAnn.id],
                annotationExcerpts: ['这一轮抽风的批注'],
                annotationRefs: [{ id: badRoundAnn.id, segIdx: 2, text: '这一轮抽风的批注' }],
            } satisfies VRCardMeta,
            timestamp: 3010,
        } as Omit<Message, 'id'>);

        await DB.deleteMessage(badMsgId);

        const anns = await DB.getVRAnnotations(novelId);
        expect(anns.map(a => a.id).sort()).toEqual([otherReply.id, prevRoundAnn.id].sort());
        expect(anns.find(a => a.id === otherReply.id)?.targetAnnotationId).toBeUndefined();

        const refreshedChar = await DB.getCharacter('char_a');
        expect(refreshedChar?.vrState?.novelBookmarks?.[novelId]).toBe(2);
    });

    it('角色已继续往后读新一轮时，单删旧动态不倒退书签；批量同删连续两轮则一路退回起点', async () => {
        await DB.saveCharacter(makeChar('char_a', '阿白', { [novelId]: 6 }));

        const ann1 = { ...buildAnnotation({ novelId, segIdx: 1, authorId: 'char_a', authorName: '阿白', content: '第一轮' }), id: 'vrann_b1', createdAt: 1000 };
        const ann2 = { ...buildAnnotation({ novelId, segIdx: 3, authorId: 'char_a', authorName: '阿白', content: '第二轮' }), id: 'vrann_b2', createdAt: 2000 };
        const ann3 = { ...buildAnnotation({ novelId, segIdx: 5, authorId: 'char_a', authorName: '阿白', content: '第三轮' }), id: 'vrann_b3', createdAt: 3000 };
        await DB.saveVRAnnotation(ann1);
        await DB.saveVRAnnotation(ann2);
        await DB.saveVRAnnotation(ann3);

        const m1 = await DB.saveMessage({
            charId: 'char_a', role: 'assistant', type: 'vr_card', content: 'r1', timestamp: 1010,
            metadata: { vrCard: true, room: 'library', activity: 'r1', novelId, segRange: [0, 2], annotationIds: [ann1.id] } satisfies VRCardMeta,
        } as Omit<Message, 'id'>);
        const m2 = await DB.saveMessage({
            charId: 'char_a', role: 'assistant', type: 'vr_card', content: 'r2', timestamp: 2010,
            metadata: { vrCard: true, room: 'library', activity: 'r2', novelId, segRange: [2, 4], annotationIds: [ann2.id] } satisfies VRCardMeta,
        } as Omit<Message, 'id'>);
        const m3 = await DB.saveMessage({
            charId: 'char_a', role: 'assistant', type: 'vr_card', content: 'r3', timestamp: 3010,
            metadata: { vrCard: true, room: 'library', activity: 'r3', novelId, segRange: [4, 6], annotationIds: [ann3.id] } satisfies VRCardMeta,
        } as Omit<Message, 'id'>);

        // 只删第一轮：批注删掉，但书签已在 6，不能退回 0
        await DB.deleteMessage(m1);
        expect((await DB.getVRAnnotations(novelId)).map(a => a.id).sort()).toEqual([ann2.id, ann3.id]);
        expect((await DB.getCharacter('char_a'))?.vrState?.novelBookmarks?.[novelId]).toBe(6);

        // 批量同时删掉第二轮 + 第三轮：书签从 6 退到 4 再退到 2
        await DB.deleteMessages([m2, m3]);
        expect(await DB.getVRAnnotations(novelId)).toEqual([]);
        expect((await DB.getCharacter('char_a'))?.vrState?.novelBookmarks?.[novelId]).toBe(2);
    });

    it('兼容未记录 annotationIds 的旧动态：按书名、作者、段落、摘要与时间匹配清理，不误删其他轮次', async () => {
        await DB.saveCharacter(makeChar('char_a', '阿白', { [novelId]: 3 }));

        const legacyTarget = { ...buildAnnotation({ novelId, segIdx: 1, authorId: 'char_a', authorName: '阿白', content: '旧版动态留下的批注' }), id: 'vrann_legacy_1', createdAt: 5000 };
        const otherRoundSameSeg = { ...buildAnnotation({ novelId, segIdx: 1, authorId: 'char_a', authorName: '阿白', content: '旧版动态留下的批注' }), id: 'vrann_legacy_other', createdAt: 900_000 };
        await DB.saveVRAnnotation(legacyTarget);
        await DB.saveVRAnnotation(otherRoundSameSeg);

        const legacyMsgId = await DB.saveMessage({
            charId: 'char_a', role: 'assistant', type: 'vr_card', content: '旧卡片', timestamp: 5200,
            metadata: {
                vrCard: true,
                room: 'library',
                activity: '旧动态',
                novelId,
                segRange: [0, 3],
                annotationExcerpts: ['旧版动态留下的批注'],
                annotationRefs: [{ segIdx: 1, text: '旧版动态留下的批注' }],
            } satisfies VRCardMeta,
        } as Omit<Message, 'id'>);

        await DB.deleteMessage(legacyMsgId);

        const remaining = await DB.getVRAnnotations(novelId);
        expect(remaining.map(a => a.id)).toEqual([otherRoundSameSeg.id]);
        expect((await DB.getCharacter('char_a'))?.vrState?.novelBookmarks?.[novelId]).toBe(0);
    });

    it('清空聊天记录时连带清理该角色的动态关联批注，但不倒退角色书签且不影响他人批注', async () => {
        await DB.saveCharacter(makeChar('char_a', '阿白', { [novelId]: 5 }));
        const aAnn = { ...buildAnnotation({ novelId, segIdx: 2, authorId: 'char_a', authorName: '阿白', content: '阿白的批注' }), id: 'vrann_clear_a', createdAt: 1000 };
        const bAnn = { ...buildAnnotation({ novelId, segIdx: 2, authorId: 'char_b', authorName: '小黑', content: '小黑的批注' }), id: 'vrann_clear_b', createdAt: 1100 };
        await DB.saveVRAnnotation(aAnn);
        await DB.saveVRAnnotation(bAnn);

        await DB.saveMessage({
            charId: 'char_a', role: 'assistant', type: 'vr_card', content: 'card', timestamp: 1010,
            metadata: { vrCard: true, room: 'library', activity: '读完', novelId, segRange: [0, 5], annotationIds: [aAnn.id] } satisfies VRCardMeta,
        } as Omit<Message, 'id'>);

        await DB.clearMessages('char_a');

        expect((await DB.getVRAnnotations(novelId)).map(a => a.id)).toEqual([bAnn.id]);
        expect((await DB.getCharacter('char_a'))?.vrState?.novelBookmarks?.[novelId]).toBe(5);
    });
});

describe('彼方图书馆 · 长文末尾人设锚定与中性提示词', () => {
    it('在小说正文之后重新锚定角色本人性格，且不再引导统一毒舌或抬杠', async () => {
        const novel = await buildNovelAsync('长书', '第一段正文。\n\n第二段正文。');
        const win = getReadingWindow(novel, 0, 5000);
        const otherAnn = buildAnnotation({ novelId: novel.id, segIdx: 0, authorId: 'char_b', authorName: '路人甲', content: '这主角好傻' });
        const turn = buildLibraryRoomTurn(novel, win, [otherAnn], 'char_a', '沈清秋');

        const segPos = turn.lastIndexOf('第二段正文。');
        const formatPos = turn.indexOf('【输出格式】');
        const anchorPos = turn.indexOf('沈清秋');

        expect(segPos).toBeGreaterThan(0);
        expect(anchorPos).toBeGreaterThan(segPos);
        expect(anchorPos).toBeLessThan(formatPos);

        expect(LIBRARY_OUTPUT_FORMAT).not.toContain('可以毒');
        expect(LIBRARY_OUTPUT_FORMAT).not.toContain('宁可尖锐、偏执');
        expect(turn).not.toContain('抬杠');
    });

    it('Sully-11 手册可检索到彼方读书批注的编辑删除与删动态联动说明', () => {
        const result = buildHelpDeskKnowledge([], [])([
            { role: 'user', content: '彼方图书馆里角色的批注怎么编辑或者删除？删了动态批注还在怎么办' },
        ]);
        expect(result).toContain(`${helpTopicLabel('彼方')}】`);
        expect(result).toContain('编辑批注');
        expect(result).toContain('删除批注');
        expect(result).not.toContain('核对：');
    });
});
