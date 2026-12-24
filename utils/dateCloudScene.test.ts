// 页面重开后找回等云端回复的见面：快照只放开关和编号；有快照的见面记录才能还原；快照去掉后不能再恢复。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DateState } from '../types';
import { buildDateCloudScene, DATE_CLOUD_SCENE_MAX_CHARS, dropDateCloudScene, findRestorableDate, hasDateCloudScene } from './dateCloudScene';
import { CLOUD_GEN_LOST, dismissCloudGenJob, getCloudGenJobById, markCloudGenJobFailed, putCloudGenJob, updateCloudGenJob } from './cloudGen/registry';
import type { CloudGenJobRecord } from './cloudGen/types';

const state: DateState = {
    dialogueQueue: [{ text: '队列里的台词' }] as any, dialogueBatch: [{ text: '整批台词' }] as any, currentText: '画面上这一句',
    currentSpriteKey: 'happy', activeSkinSetId: 'skin', isNovelMode: true, timestamp: 1, peekStatus: '开场白',
    observation: { place: '观测内容' } as any, lastAssistantContent: '上一条回复', draftInput: '没发出去的草稿',
};
const experience = { style: 'plain', tone: 'daily_warm', digDeeper: false, sceneSeed: '雨夜玄关', extra: '角色补充' } as any;
const scene = buildDateCloudScene({ cameFromChat: true, openingMode: 'invite', experience, state })!;
const characters = [{ id: 'a', name: '小明' }, { id: 'b', name: '小红' }];
const put = (patch: Partial<CloudGenJobRecord> = {}, withScene = true) => putCloudGenJob({
    jobId: 'j', purpose: 'date', charId: 'a', charName: '旧名字', uuid: 'u', submittedAt: Date.now(), snapshotAt: Date.now(),
    status: 'running', notify: true, ...patch,
    context: { kind: 'send', encounterId: 'enc', userMessageId: 1, actionChoices: false, ...(withScene ? { scene } : {}) },
});

beforeEach(() => localStorage.clear());

describe('快照', () => {
    it('带着恢复画面要的开关，不含正文和草稿', () => {
        expect(scene).toEqual({
            cameFromChat: true, openingMode: 'invite', isNovelMode: true, currentSpriteKey: 'happy', activeSkinSetId: 'skin',
            experience: { style: 'plain', tone: 'daily_warm', digDeeper: false, sceneSeed: '雨夜玄关' },
        });
        const json = JSON.stringify(scene);
        for (const text of ['台词', '画面上这一句', '开场白', '观测内容', '上一条回复', '草稿', '角色补充']) expect(json).not.toContain(text);
    });

    it('本场设定过长就不留快照，不截短', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const seed = (length: number) => buildDateCloudScene({ cameFromChat: false, state, experience: { ...experience, sceneSeed: '长'.repeat(length) } });
        expect(seed(DATE_CLOUD_SCENE_MAX_CHARS)).toBeUndefined();
        expect(warn).toHaveBeenCalled();
        const longest = seed(DATE_CLOUD_SCENE_MAX_CHARS - 300)!;
        expect(JSON.stringify(longest).length).toBeLessThanOrEqual(DATE_CLOUD_SCENE_MAX_CHARS);
        warn.mockRestore();
    });
});

describe('还原', () => {
    it.each(['running', 'landed', 'failed'] as const)('%s 的见面记录还原成挂起的场次', (status) => {
        put({ status });
        expect(findRestorableDate(characters)).toMatchObject({
            charId: 'a', charName: '小明', encounterId: 'enc', cameFromChat: true, openingMode: 'invite', restoredJobId: 'j',
            experience: { sceneSeed: '雨夜玄关' }, state: { currentSpriteKey: 'happy', activeSkinSetId: 'skin', isNovelMode: true, currentText: '' },
        });
        expect(findRestorableDate(characters)!.pendingTurn).toBeUndefined();
    });

    it('没有快照、别的用途、角色不在了、超过保留期的不还原', () => {
        put({}, false);
        expect(findRestorableDate(characters)).toBeNull();
        put({ purpose: 'dream', jobId: 'dream' });
        expect(findRestorableDate(characters)).toBeNull();
        put({ charId: 'gone', jobId: 'gone' });
        expect(findRestorableDate(characters)).toBeNull();
        put({ charId: 'b', jobId: 'old', submittedAt: Date.now() - 25 * 60 * 60_000 });
        expect(getCloudGenJobById('old')?.status).toBe('running'); // 登记还留着，等晚到的回复
        expect(findRestorableDate(characters)).toBeNull();
        expect(hasDateCloudScene('old')).toBe(false);
        put();
        expect(findRestorableDate(characters)?.charId).toBe('a');
    });

    it('判丢的失败原因看过之后不再还原；晚到的回复落了地，又能回去看', () => {
        put();
        markCloudGenJobFailed('j', CLOUD_GEN_LOST);
        expect(findRestorableDate(characters)?.restoredJobId).toBe('j');
        dismissCloudGenJob('j');
        expect(findRestorableDate(characters)).toBeNull();
        expect(hasDateCloudScene('j')).toBe(false);
        updateCloudGenJob('j', { status: 'landed', settledAt: Date.now(), error: undefined, seen: undefined });
        expect(findRestorableDate(characters)?.restoredJobId).toBe('j');
    });

    it('几个角色都有时取最近交出的那场', () => {
        put({ submittedAt: Date.now() - 1000 });
        put({ charId: 'b', jobId: 'newer' });
        expect(findRestorableDate(characters)?.charId).toBe('b');
    });

    it('去掉快照后不能再还原，在跑的任务和其余上下文留着', () => {
        put();
        dropDateCloudScene('j');
        expect(hasDateCloudScene('j')).toBe(false);
        expect(findRestorableDate(characters)).toBeNull();
        expect(getCloudGenJobById('j')).toMatchObject({ status: 'running', context: { encounterId: 'enc', userMessageId: 1 } });
    });
});
