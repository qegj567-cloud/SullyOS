import { afterEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import type { APIConfig, CharacterProfile, FullBackupData, Message, UserProfile } from '../../types';
import { buildChatRequestPayload } from '../chatRequestPayload';
import { DatePrompts } from '../datePrompts';
import { buildFirePack } from '../activeMsgClient';
import { renderFirePack } from '../amsgFirePack';
import { DB } from '../db';
import { createBackupArchive } from '../backupArchive';
import { assembleV2Backup, writeV2Backup } from '../backupFormat';
import { streamBackupVectors } from '../backupStoreStreaming';
import { createIndependentUserRemap } from '../independentUserRemap';
import * as safeApi from '../safeApi';
import { EventBoxDB, MemoryNodeDB, MemoryVectorDB } from './db';
import { exportMemoryPalace, importMemoryPalace } from './export';
import * as embedding from './embedding';
import { expandAndFormat } from './formatter';
import {
    manuallyBindMemories,
    removeMemoryFromBox,
    reviveArchivedMemory,
    unbindAllLiveMemories,
} from './eventBox';
import { maybeCompressEventBoxes } from './eventBoxCompression';
import { applyPartialDatePatchToNode } from './memoryDateEdit';
import { diagnoseRecallIssue, loadRecallRepairSnapshot } from './memoryRepair';
import { clearReceipts, recordRecallReceipt } from './recallReceipts';
import type { EventBox, MemoryNode } from './types';

const day = (d: number, hour = 12) => new Date(2026, 11, d, hour).getTime();
const user = { name: '青禾', bio: '' } as UserProfile;

function makeNode(
    id: string,
    charId: string,
    content: string,
    createdAt: number,
    extra: Partial<MemoryNode> = {},
): MemoryNode {
    return {
        id,
        charId,
        content,
        room: 'living_room',
        tags: [],
        importance: 7,
        mood: 'neutral',
        embedded: true,
        createdAt,
        lastAccessedAt: createdAt,
        accessCount: 0,
        eventBoxId: null,
        ...extra,
    };
}

async function seedLegacyBox(charId: string) {
    const summaryId = `${charId}-summary`;
    const aId = `${charId}-a`;
    const bId = `${charId}-b`;
    const liveId = `${charId}-live`;
    const boxId = `${charId}-box`;
    const summary = makeNode(summaryId, charId, '雨夜相识，后来一起归还了伞。', day(10), {
        eventBoxId: boxId,
        isBoxSummary: true,
        origin: 'system',
    });
    const archivedA = makeNode(aId, charId, '站台上借了一把伞', day(7), {
        eventBoxId: boxId,
        archived: true,
    });
    const archivedB = makeNode(bId, charId, '在站台还伞', day(9), {
        eventBoxId: boxId,
        archived: true,
    });
    const live = makeNode(liveId, charId, '昨天又去车站看雨', day(10), {
        eventBoxId: boxId,
        relativeTimeAnchor: { dateKey: '2026-12-10', source: 'message', messageId: 1 },
    });
    await MemoryNodeDB.saveMany([summary, archivedA, archivedB, live]);
    await EventBoxDB.save({
        id: boxId,
        charId,
        name: '车站的伞',
        tags: ['车站'],
        summaryNodeId: summaryId,
        archivedMemoryIds: [bId, aId],
        liveMemoryIds: [liveId],
        compressionCount: 1,
        createdAt: day(9),
        updatedAt: day(10),
        lastCompressedAt: day(10),
    });
    await MemoryVectorDB.save({
        memoryId: summaryId,
        charId,
        vector: new Float32Array([1, 0]),
        dimensions: 2,
        model: 'fixture',
    });
    return { boxId, summaryId, aId, bId, liveId };
}

async function recallBox(boxId: string, omitDates = false) {
    const box = (await EventBoxDB.getById(boxId))!;
    const hitId = box.summaryNodeId || box.liveMemoryIds[0];
    const node = (await MemoryNodeDB.getById(hitId))!;
    return expandAndFormat(
        [{ node, finalScore: 1, similarity: 1, bm25Score: 0, roomScore: 1 }],
        box.charId,
        [],
        user.name,
        15,
        { omitDates },
    );
}

afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
});

describe('事件盒摘要真实事件日期与合盒兼容', () => {
    it('旧盒与宫殿 JSON 导出导入副本在私聊、见面（含线下时间感知开关）和定时主动消息中表现正确', async () => {
        vi.spyOn(Date, 'now').mockReturnValue(day(10));
        vi.spyOn(embedding, 'getEmbeddings').mockImplementation(
            async texts => texts.map(() => new Float32Array([1, 0])),
        );

        await seedLegacyBox('legacy-orig');
        const exported = await exportMemoryPalace([{ id: 'legacy-orig', name: '小林' }], { includeVectors: true });
        await importMemoryPalace(JSON.parse(JSON.stringify(exported)), 'legacy-imported');
        const importedBox = (await EventBoxDB.getByCharId('legacy-imported'))[0];
        expect(importedBox.archivedMemoryIds).toHaveLength(2);
        expect(importedBox.lastCompressedAt).toBe(day(10));

        const originalSummary = '雨夜相识，后来一起归还了伞。';
        const range = '2026年12月7日至9日';
        const liveText = '昨天又去车站看雨';
        const gloss = '昨天〔2026年12月9日〕';

        for (const charId of ['legacy-orig', 'legacy-imported']) {
            const msgInput = {
                charId,
                role: 'user' as const,
                type: 'text' as const,
                content: '还记得车站的伞吗',
                timestamp: day(10),
            };
            const msg: Message = { ...msgInput, id: await DB.saveMessage(msgInput) };

            for (const offlineTimeOn of [true, false]) {
                for (const annotate of [false, true]) {
                    localStorage.setItem('os_memory_palace_config', JSON.stringify({
                        relativeTimeAnnotations: annotate,
                        embedding: { baseUrl: 'https://fixture.invalid', apiKey: 'fixture', model: 'fixture', dimensions: 2 },
                    }));
                    const char = {
                        id: charId,
                        name: '小林',
                        avatar: '',
                        description: '',
                        systemPrompt: '',
                        memories: [],
                        memoryPalaceEnabled: true,
                        timeAwarenessEnabled: true,
                        dateTimeAwarenessEnabled: offlineTimeOn,
                    } as CharacterProfile;
                    const chatInput = {
                        char,
                        userProfile: user,
                        emojis: [],
                        categories: [],
                        groups: [],
                        scene: 'chat.private' as const,
                        recallEntryPoint: 'chat_app' as const,
                        contextLimit: 20,
                        historyMsgs: [msg],
                    };
                    const chat = await buildChatRequestPayload(chatInput);
                    const instant = await buildChatRequestPayload({ ...chatInput, timelyByWorker: true });
                    const dateInput = { char, userProfile: user, emojis: [], allMsgs: [msg] };
                    const peek = await DatePrompts.buildPeekPayload(dateInput);
                    const session = await DatePrompts.buildSessionPayload({ ...dateInput, userText: msg.content, variant: 'send' });
                    const reroll = await DatePrompts.buildSessionPayload({ ...dateInput, userText: msg.content, variant: 'reroll' });
                    const pack = await buildFirePack(char, user, [], undefined, { all: [], categories: [] });
                    const fire = renderFirePack(pack, day(11), '打声招呼');

                    const checks = [
                        { text: JSON.stringify(chat.fullMessages), showDates: true, showDistance: true, showGloss: annotate },
                        { text: JSON.stringify(instant.fullMessages), showDates: true, showDistance: true, showGloss: annotate },
                        { text: JSON.stringify(peek.messages), showDates: offlineTimeOn, showDistance: offlineTimeOn, showGloss: offlineTimeOn && annotate },
                        { text: JSON.stringify(session.messages), showDates: offlineTimeOn, showDistance: offlineTimeOn, showGloss: offlineTimeOn && annotate },
                        { text: JSON.stringify(reroll.messages), showDates: offlineTimeOn, showDistance: offlineTimeOn, showGloss: offlineTimeOn && annotate },
                        { text: fire, showDates: true, showDistance: false, showGloss: annotate },
                    ];

                    for (const item of checks) {
                        expect(item.text).toContain(originalSummary);
                        expect(item.text.includes(range)).toBe(item.showDates);
                        expect(item.text.includes('距今约1～3天')).toBe(item.showDistance);
                        expect(item.text.includes('2026年12月10日（今天）] ' + originalSummary)).toBe(false);
                        expect(item.text.includes(gloss)).toBe(item.showGloss);
                        expect(item.text).toContain(item.showGloss ? `${gloss}又去车站看雨` : liveText);
                    }
                }
            }
        }
    }, 60_000);

    it('合盒时保留副盒旧摘要的真实日期区间、不拉宽主盒旧摘要，并兼容缺源与后续再压缩', async () => {
        vi.spyOn(Date, 'now').mockReturnValue(day(10));
        vi.spyOn(embedding, 'getEmbeddings').mockImplementation(
            async texts => texts.map(() => new Float32Array([1, 0])),
        );
        const charId = 'merge-boxes-char';

        // 主盒（compressionCount=2）：覆盖 12月5日至6日，8日整理
        const p1 = makeNode('p1', charId, '5日在旧书店偶遇', day(5), { eventBoxId: 'box-primary', archived: true });
        const p2 = makeNode('p2', charId, '6日约好周末看展', day(6), { eventBoxId: 'box-primary', archived: true });
        const pLive = makeNode('p-live', charId, '8日买了两张展票', day(8), { eventBoxId: 'box-primary' });
        const pSum = makeNode('p-sum', charId, '旧书店偶遇并约好看展。', day(8), {
            eventBoxId: 'box-primary',
            isBoxSummary: true,
            origin: 'system',
        });

        // 副盒（compressionCount=1）：覆盖 12月7日至9日，10日整理
        const o1 = makeNode('o1', charId, '7日挑好了去美术馆要带的小礼物', day(7), { eventBoxId: 'box-other', archived: true });
        const o2 = makeNode('o2', charId, '9日确认了美术馆集合地点', day(9), { eventBoxId: 'box-other', archived: true });
        const oLive = makeNode('o-live', charId, '9日晚查好了路线', day(9), { eventBoxId: 'box-other' });
        const oSum = makeNode('o-sum', charId, '准备了看展礼物并定好集合地点。', day(10), {
            eventBoxId: 'box-other',
            isBoxSummary: true,
            origin: 'system',
        });

        await MemoryNodeDB.saveMany([p1, p2, pLive, pSum, o1, o2, oLive, oSum]);
        await EventBoxDB.saveMany([
            {
                id: 'box-primary',
                charId,
                name: '看展约定',
                tags: ['看展'],
                summaryNodeId: pSum.id,
                archivedMemoryIds: [p1.id, p2.id],
                liveMemoryIds: [pLive.id],
                compressionCount: 2,
                createdAt: day(5),
                updatedAt: day(8),
                lastCompressedAt: day(8),
            },
            {
                id: 'box-other',
                charId,
                name: '看展准备',
                tags: ['礼物'],
                summaryNodeId: oSum.id,
                archivedMemoryIds: [o1.id, o2.id],
                liveMemoryIds: [oLive.id],
                compressionCount: 1,
                createdAt: day(7),
                updatedAt: day(10),
                lastCompressedAt: day(10),
            },
        ]);

        const merged = await manuallyBindMemories(charId, pLive.id, oLive.id);
        expect(merged?.id).toBe('box-primary');

        const demoted = (await MemoryNodeDB.getById(oSum.id))!;
        expect(demoted.isBoxSummary).toBe(false);
        expect(demoted.summaryDateRange).toEqual({ start: day(7), end: day(9) });

        const primarySummary = (await MemoryNodeDB.getById(pSum.id))!;
        expect(primarySummary.summaryDateRange).toEqual({ start: day(5), end: day(6) });

        // 召回：主摘要保留 5-6 日（未被副盒 7-9 日拉宽），副盒旧摘要标 7-9 日（不是 10 日今天）
        const recalled = await recallBox('box-primary');
        expect(recalled).toContain('- [2026年12月5日至6日（距今约4～5天）] 旧书店偶遇并约好看展。');
        expect(recalled).toContain('- [2026年12月7日至9日（距今约1～3天）] 准备了看展礼物并定好集合地点。');
        expect(recalled).not.toContain('2026年12月10日');
        expect(recalled).not.toContain('（今天）');

        // 记忆修补诊断现场也看到真实事件区间，不误报整理当天
        clearReceipts(charId);
        recordRecallReceipt(charId, [pSum.id, oSum.id]);
        const snapshot = await loadRecallRepairSnapshot(charId, 0);
        const diagFetch = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValueOnce({
            choices: [{ message: { content: JSON.stringify({ reply: '已核对', suspectIds: [], reasons: {} }) } }],
        });
        await diagnoseRecallIssue({
            char: { id: charId, name: '小林', avatar: '', description: '', systemPrompt: '', memories: [] } as CharacterProfile,
            user,
            apiConfig: { baseUrl: 'https://llm.invalid/v1', apiKey: 'k', model: 'm' } as APIConfig,
            snapshot,
            userConcern: '检查时间',
        });
        const diagBody = JSON.parse(String(diagFetch.mock.calls[0][1]?.body || '{}'));
        const diagPrompt = diagBody.messages[1].content as string;
        expect(diagPrompt).toContain('日期=2026年12月5日至6日（距今约4～5天）');
        expect(diagPrompt).toContain('日期=2026年12月7日至9日（距今约1～3天）');
        expect(diagPrompt).not.toContain('日期=2026年12月10日（今天）');

        // 缺源副盒合并：旧摘要 summaryDateRange 记 null，召回省略日期且不标整理日
        const brokenLive = makeNode('broken-live', charId, '9日买了纪念册', day(9), { eventBoxId: 'box-broken' });
        const brokenSum = makeNode('broken-sum', charId, '一段缺失原始片段的旧总结。', day(10), {
            eventBoxId: 'box-broken',
            isBoxSummary: true,
            origin: 'system',
        });
        await MemoryNodeDB.saveMany([brokenLive, brokenSum]);
        await EventBoxDB.save({
            id: 'box-broken',
            charId,
            name: '缺源副盒',
            tags: [],
            summaryNodeId: brokenSum.id,
            archivedMemoryIds: ['missing-node-id'],
            liveMemoryIds: [brokenLive.id],
            compressionCount: 1,
            createdAt: day(8),
            updatedAt: day(10),
            lastCompressedAt: day(10),
        });
        await manuallyBindMemories(charId, pLive.id, brokenLive.id);
        expect((await MemoryNodeDB.getById(brokenSum.id))?.summaryDateRange).toBeNull();
        const recalledWithBroken = await recallBox('box-primary');
        expect(recalledWithBroken).toContain('- 一段缺失原始片段的旧总结。');
        expect(recalledWithBroken).not.toContain('2026年12月10日');

        // 降级旧摘要被移出为独立记忆后，依然使用原事件区间而不是整理日
        await unbindAllLiveMemories('box-primary');
        const standaloneDemoted = (await MemoryNodeDB.getById(oSum.id))!;
        const standaloneOut = await expandAndFormat(
            [{ node: standaloneDemoted, finalScore: 1, similarity: 1, bm25Score: 0, roomScore: 1 }],
            charId,
            [],
            user.name,
        );
        expect(standaloneOut).toContain('(2026年12月7日至9日（距今约1～3天）, 重要性: 7)');
        expect(standaloneOut).not.toContain('2026年12月10日');

        // 后续增量压缩包含降级旧摘要时，喂给压缩模型的日期是 12-07～12-09 而不是 12-10
        const compChar = 'compress-merged-char';
        const c1 = makeNode('c1', compChar, '5日相约', day(5), { eventBoxId: 'c-box', archived: true });
        const cSum = makeNode('c-sum', compChar, '5日相约。', day(8), {
            eventBoxId: 'c-box',
            isBoxSummary: true,
            origin: 'system',
            summaryDateRange: { start: day(5), end: day(5) },
        });
        const cDemoted = makeNode('c-demoted', compChar, '副盒7至9日摘要。', day(10), {
            eventBoxId: 'c-box',
            origin: 'system',
            summaryDateRange: { start: day(7), end: day(9) },
        });
        const cL1 = makeNode('c-l1', compChar, '11日上午出发', day(11, 9), { eventBoxId: 'c-box' });
        const cL2 = makeNode('c-l2', compChar, '11日下午看展', day(11, 14), { eventBoxId: 'c-box' });
        const cL3 = makeNode('c-l3', compChar, '11日晚上吃晚饭', day(11, 19), { eventBoxId: 'c-box' });
        await MemoryNodeDB.saveMany([c1, cSum, cDemoted, cL1, cL2, cL3]);
        await EventBoxDB.save({
            id: 'c-box',
            charId: compChar,
            name: '完整看展',
            tags: ['看展'],
            summaryNodeId: cSum.id,
            archivedMemoryIds: [c1.id],
            liveMemoryIds: [cDemoted.id, cL1.id, cL2.id, cL3.id],
            compressionCount: 1,
            createdAt: day(5),
            updatedAt: day(11),
            lastCompressedAt: day(8),
        });
        vi.spyOn(Date, 'now').mockReturnValue(day(12));
        const compFetch = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValueOnce({
            choices: [{
                message: {
                    content: JSON.stringify({
                        content: '从5日相约到11日顺利看完展。',
                        name: '完整看展',
                        tags: ['看展'],
                        room: 'living_room',
                        importance: 8,
                        mood: 'happy',
                    }),
                },
            }],
        });
        await maybeCompressEventBoxes(
            new Set(['c-box']),
            { baseUrl: 'https://llm.invalid/v1', apiKey: 'k', model: 'm', deferPlateMaintenance: true },
            { baseUrl: 'https://emb.invalid/v1', apiKey: 'k', model: 'e', dimensions: 2 },
            '小林',
            user.name,
        );
        const compReq = JSON.parse(String(compFetch.mock.calls[0][1]?.body || '{}'));
        const compUserPrompt = compReq.messages[1].content as string;
        expect(compUserPrompt).toContain('[2026-12-07～2026-12-09｜');
        expect(compUserPrompt).not.toContain('[2026-12-10｜');
        const afterCompRecall = await recallBox('c-box');
        expect(afterCompRecall).toContain('- [2026年12月5日至11日（距今约1～7天）] 从5日相约到11日顺利看完展。');
        expect(afterCompRecall).not.toContain('2026年12月12日');
    });

    it('复活归档成员、解绑摘要、手动改日期与系统备份/独立用户迁入都保持一致', async () => {
        vi.spyOn(Date, 'now').mockReturnValue(day(10));
        const charId = 'lifecycle-char';
        const { boxId, summaryId, aId } = await seedLegacyBox(charId);

        // 1. 复活 7 日的归档成员：摘要仍保留原 7-9 日范围，不会缩窄成单日 9 日
        await reviveArchivedMemory(aId);
        expect((await MemoryNodeDB.getById(summaryId))?.summaryDateRange).toEqual({ start: day(7), end: day(9) });
        const afterRevive = await recallBox(boxId);
        expect(afterRevive).toContain('- [2026年12月7日至9日（距今约1～3天）] 雨夜相识，后来一起归还了伞。');

        // 2. 解除盒摘要绑定后仍保留真实事件区间；对降级旧摘要手动改日期后新日期生效
        await removeMemoryFromBox(summaryId);
        const unboundSum = (await MemoryNodeDB.getById(summaryId))!;
        expect(unboundSum.isBoxSummary).toBe(false);
        expect(unboundSum.summaryDateRange).toEqual({ start: day(7), end: day(9) });
        const patched = applyPartialDatePatchToNode(unboundSum, { year: 2026, month: 12, day: 8 });
        expect(patched.summaryDateRange).toBeUndefined();
        expect(new Date(patched.createdAt).getDate()).toBe(8);

        // 3. 系统备份 ZIP 往返保留普通旧盒动态推导与 summaryDateRange 字段
        const zipChar = 'zip-backup-char';
        const zipLegacy = await seedLegacyBox(zipChar);
        const demotedKeep = makeNode('zip-demoted-keep', zipChar, '合盒旧摘要A', day(10), {
            summaryDateRange: { start: day(6), end: day(8) },
        });
        const demotedNull = makeNode('zip-demoted-null', zipChar, '合盒缺源摘要B', day(10), {
            summaryDateRange: null,
        });
        await MemoryNodeDB.saveMany([demotedKeep, demotedNull]);

        const zip = createBackupArchive();
        const prewrittenVectors = await streamBackupVectors(zip);
        await writeV2Backup(
            zip,
            {
                memoryNodes: await MemoryNodeDB.getByCharId(zipChar),
                eventBoxes: await EventBoxDB.getByCharId(zipChar),
            },
            { mode: 'text_only', prewrittenVectors },
        );
        const loaded = await JSZip.loadAsync(await (await zip.generateBlob()).arrayBuffer(), { checkCRC32: true });
        const restored = await assembleV2Backup(loaded, JSON.parse(await loaded.file('manifest.json')!.async('string')));
        await MemoryNodeDB.delete(zipLegacy.aId);
        await MemoryNodeDB.delete(demotedKeep.id);
        await MemoryNodeDB.delete(demotedNull.id);
        await EventBoxDB.delete(zipLegacy.boxId);
        await DB.importFullData(restored as FullBackupData);

        expect(await recallBox(zipLegacy.boxId)).toContain('[2026年12月7日至9日（距今约1～3天）] 雨夜相识，后来一起归还了伞。');
        expect((await MemoryNodeDB.getById(demotedKeep.id))?.summaryDateRange).toEqual({ start: day(6), end: day(8) });
        expect((await MemoryNodeDB.getById(demotedNull.id))?.summaryDateRange).toBeNull();

        // 缺失原始归档节点时退回省略日期、保留正文
        await MemoryNodeDB.delete(zipLegacy.aId);
        expect(await recallBox(zipLegacy.boxId)).toContain('- 雨夜相识，后来一起归还了伞。');

        // 4. 独立用户迁入改编号时保留 summaryDateRange
        const remap = createIndependentUserRemap(new Map());
        remap.noteCharacter(zipChar);
        remap.noteMemory(demotedKeep);
        remap.noteMemory(demotedNull);
        remap.finish();
        expect(remap.row('memory_nodes', demotedKeep).summaryDateRange).toEqual({ start: day(6), end: day(8) });
        expect(remap.row('memory_nodes', demotedNull).summaryDateRange).toBeNull();
    });
});
