import { describe, expect, it } from 'vitest';
import type { Message } from '../types';
import { DB } from './db';
import { currentStoryAnchor, storyTimelinePrompt } from './storyChronology';
import { setStoryFloorDate } from './storyFloorDates';
import { buildStoryHistory, createStoryTheaterDraft, formatStoryTheaterExport, storyTheaterThreadId } from './storyTheater';
import { readStoryTheaterUsage } from './storyTheaterUsage';

const entry = { ...createStoryTheaterDraft(), id: 'date-test', title: '藏在剧情里的名字' };
const floor = (id: number, date = '', inherited = false): Message => ({
    id, charId: storyTheaterThreadId(entry.id), role: 'user', type: 'text', timestamp: id, content: '她收下了玉佩。',
    metadata: { source: 'story_theater', theaterStoryDate: date, theaterInheritedFloor: inherited },
});

describe('虚构剧场的叙事日期', () => {
    it('uses the most recent floor marker in narrative order even while traveling backwards in time', () => {
        const rows = [floor(1, '登基以后'), floor(2, '登基前夜')];
        expect(currentStoryAnchor(entry, rows)).toBe('登基前夜');
        expect(storyTimelinePrompt(entry, rows)).toContain('最近的剧情时间标记：登基前夜');
        expect(buildStoryHistory(rows, true).map(item => item.content)).toEqual([
            '【剧情时间：登基以后】\n她收下了玉佩。', '【剧情时间：登基前夜】\n她收下了玉佩。',
        ]);
        expect(formatStoryTheaterExport(entry, '我', ['角色'], rows)).toContain('剧情时间：登基前夜');
        const real = { ...entry, writesToCharacterMemory: true };
        expect(storyTimelinePrompt(real, rows)).toBe('');
        expect(formatStoryTheaterExport(real, '我', ['角色'], rows)).not.toContain('登基前夜');
    });

    it('uses the branch date at the fork, then accepts later marks without reading the parent future', () => {
        const child = { ...entry, branch: { rootId: 'root', parentId: 'root', name: '梦境线', forkFloor: 2, storyDate: '梦境第一天' } };
        const shared = [floor(1, '去年冬天', true), floor(2, '', true)];
        expect(currentStoryAnchor(child, shared.slice(0, 1))).toBe('去年冬天');
        expect(currentStoryAnchor(child, shared)).toBe('梦境第一天');
        expect(currentStoryAnchor(child, [...shared, floor(3, '第三次冬至')])).toBe('第三次冬至');
    });

    it('saves, edits and clears a mark only on the matching fictional floor without moving its actual timestamp', async () => {
        await DB.saveStoryTheater(entry);
        const real = { ...entry, id: 'real-date-test', writesToCharacterMemory: true };
        await DB.saveStoryTheater(real);
        const { id: _, ...input } = floor(13);
        const id = await DB.saveMessage(input);
        const mark = await setStoryFloorDate(entry.id, id, '  两年前  ');
        expect(mark).toMatchObject({ timestamp: 13, metadata: { source: 'story_theater', theaterStoryDate: '两年前' } });
        const other = { ...entry, id: 'other-date-test' };
        await DB.saveStoryTheater(other);
        await expect(setStoryFloorDate(other.id, id, '错线')).rejects.toThrow('本分支');
        await expect(setStoryFloorDate(real.id, id, '过去')).rejects.toThrow('虚构剧场');
        expect((await setStoryFloorDate(entry.id, id, '')).metadata.theaterStoryDate).toBeUndefined();
    });

    it('counts only eligible switches and projects no narrative strings into the settings snapshot', async () => {
        const before = await readStoryTheaterUsage();
        await DB.saveStoryTheater({ ...entry, id: 'usage-fiction', archiveReviewEnabled: true, carryCharacterMemory: true,
            storyMemory: { record: ['plot'], recall: [], depth: 'brief', world: false },
            branch: { rootId: entry.id, parentId: entry.id, name: '秘密分支', storyDate: '秘密日期', forkFloor: 1 } });
        await DB.saveStoryTheater({ ...entry, id: 'input-only', carryCharacterMemory: true });
        await DB.saveStoryTheater({ ...entry, id: 'usage-real', archiveReviewEnabled: true, writesToCharacterMemory: true, carryCharacterMemory: true });
        expect(await readStoryTheaterUsage()).toEqual({
            lines: before.lines + 2, branches: before.branches + 1, reviewEnabled: before.reviewEnabled + 1, customMemory: before.customMemory + 2,
            memoryInput: before.memoryInput + 2,
            worldOff: before.worldOff + 1, directoryOff: before.directoryOff,
        });
    });
});
