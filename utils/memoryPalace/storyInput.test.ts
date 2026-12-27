import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnticipationDB, EventBoxDB, MemoryLinkDB, MemoryNodeDB } from './db';
import { retrieveMemories } from './pipeline';
import { getLatestRecallReceipt, recordRecallReceipt } from './recallReceipts';
import { hybridSearch } from './hybridSearch';
import { resolveDateReferences } from './dateResolver';
import { expandAndFormat } from './formatter';
import type { MemoryNode, ScoredMemory } from './types';

vi.mock('./hybridSearch', () => ({ hybridSearch: vi.fn() }));
vi.mock('./dateResolver', () => ({ resolveDateReferences: vi.fn(() => []) }));

const charId = 'actor-story-input';
const node = (id: string, content: string): MemoryNode => ({
    id, charId, content, room: 'user_room', tags: [], importance: 5, mood: 'neutral',
    embedded: true, createdAt: Date.now(), lastAccessedAt: 0, accessCount: 0, eventBoxId: null,
});
const hit = (memory: MemoryNode): ScoredMemory => ({
    node: memory, finalScore: 1, similarity: 1, bm25Score: 1, roomScore: 1,
});
const recall = (fictionalInput: boolean) => retrieveMemories([], charId,
    { baseUrl: '', apiKey: '', model: 'test', dimensions: 2 }, undefined, 'emotional', 0,
    '昨天的暗号是什么', '小满', undefined, '阿云', undefined, { fictionalInput });

afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

describe('虚构剧情的单向日常记忆输入', () => {
    it('只读选中的背景，不触发真实时间、访问、关联与回执，普通聊天仍会正常更新', async () => {
        const a = node('story-in-a', '暗号是青梅伞');
        const b = node('story-in-b', '口令是竹叶青');
        for (const item of [a, b, { ...node('story-in-pinned', '周末打疫苗'), pinnedUntil: Date.now() + 86400000 }]) {
            await MemoryNodeDB.save(item);
        }
        const other = { ...node('story-in-foreign', '北门兵符'), charId: 'story-theater:elsewhere' };
        await MemoryNodeDB.save(other);
        await MemoryLinkDB.save({ id: 'story-in-wrong-link', sourceId: a.id, targetId: other.id, type: 'temporal', strength: 1 });
        // 首次保存时会补入库时间，比较剧情读取前后的完整存档。
        const beforeNodes = await MemoryNodeDB.getByCharId(charId);
        const beforeLinks = await MemoryLinkDB.getByNodeId(a.id);
        recordRecallReceipt(charId, ['last-chat']);
        const readAnticipations = vi.spyOn(AnticipationDB, 'getByCharId');
        vi.mocked(hybridSearch).mockImplementation(async () => [hit(a), hit(b)]);
        const fiction = await recall(true);
        expect(fiction).toContain('青梅伞');
        expect(fiction).toContain('竹叶青');
        expect(fiction).not.toMatch(/周末打疫苗|北门兵符|今天|距今/);
        expect(readAnticipations).not.toHaveBeenCalled();
        expect(resolveDateReferences).not.toHaveBeenCalled();
        expect(await MemoryNodeDB.getByCharId(charId)).toEqual(beforeNodes);
        expect(await MemoryLinkDB.getByNodeId(a.id)).toEqual(beforeLinks);
        expect(getLatestRecallReceipt(charId)?.ids).toEqual(['last-chat']);

        const chat = await recall(false);
        expect(chat).toContain('周末打疫苗');
        expect(chat).not.toContain('北门兵符');
        expect(readAnticipations).toHaveBeenCalledWith(charId);
        expect(resolveDateReferences).toHaveBeenCalled();
        expect((await MemoryNodeDB.getById(a.id))?.accessCount).toBe(1);
        expect(await MemoryLinkDB.getByNodeId(a.id)).toHaveLength(2);
        expect(getLatestRecallReceipt(charId)?.ids).toContain(a.id);
    });

    it('拒绝其他分支的命中、盒子、摘要和盒内片段，即使旧数据有错误引用', async () => {
        const foreign = { ...node('other-branch-mem', '未发生的后续'), charId: 'story-theater:other-branch' };
        const box = { id: 'story-input-box', charId, name: '本线', tags: [], summaryNodeId: foreign.id,
            liveMemoryIds: ['local-in-box', foreign.id], archivedMemoryIds: [], compressionCount: 0,
            createdAt: 1, updatedAt: 1, lastCompressedAt: null };
        const local = { ...node('local-in-box', '日常暗号'), eventBoxId: box.id };
        await MemoryNodeDB.save(local);
        await MemoryNodeDB.save(foreign);
        const receipt = vi.fn();
        const format = () => expandAndFormat([hit(local), hit(foreign)], charId, [], '小满', 15,
            { fictionalInput: true, onRecallReceipt: receipt });
        await EventBoxDB.save(box);
        const own = await format();
        expect(own).toContain('日常暗号');
        expect(own).not.toContain(foreign.content);
        await EventBoxDB.save({ ...box, charId: foreign.charId, name: '其他分支' });
        const wrong = await format();
        expect(wrong).toContain('日常暗号');
        expect(wrong).not.toMatch(/其他分支|未发生的后续/);
        expect(receipt).not.toHaveBeenCalled();
    });

    it('日常能提及主动保存的创作纪念，剧情不会经由记忆输入拿到其他分支的结局', async () => {
        const note: MemoryNode = { ...node('input-note', '我们写了另一条线的结局'), charId: 'writer',
            storyOrigin: { theaterId: 'other', title: '渡口', archiveId: 'end', kind: 'summary', branch: '归家' } };
        await MemoryNodeDB.save(note);
        expect(await expandAndFormat([hit(note)], note.charId)).toContain(note.content);
        expect(await expandAndFormat([hit(note)], note.charId, [], '小满', 15, { fictionalInput: true })).toBe('');
    });
});
