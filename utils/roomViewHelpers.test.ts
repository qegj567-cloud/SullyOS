import { describe, expect, it } from 'vitest';
import { clampBubbleShift, getRoomTodoCompletion, getRoomTodoPanelStatus } from './roomViewHelpers';

describe('小小窝今日计划的状态', () => {
    const base = { hasTodo: false, generating: false, failed: false, dayGenerated: false };

    it('有计划就显示清单，哪怕正在重新生成', () => {
        expect(getRoomTodoPanelStatus({ ...base, hasTodo: true, generating: true })).toBe('ready');
    });

    it('没有计划时区分还没生成、生成中和失败', () => {
        expect(getRoomTodoPanelStatus(base)).toBe('idle');
        expect(getRoomTodoPanelStatus({ ...base, generating: true })).toBe('generating');
        expect(getRoomTodoPanelStatus({ ...base, failed: true })).toBe('failed');
    });

    it('今天的房间已经生成过却没有计划，算失败而不是一直生成中', () => {
        expect(getRoomTodoPanelStatus({ ...base, dayGenerated: true })).toBe('failed');
    });
});

describe('小小窝今日计划的完成度', () => {
    it('条目删光时是 0 而不是 NaN', () => {
        expect(getRoomTodoCompletion([])).toBe(0);
    });

    it('按完成条数取整', () => {
        expect(getRoomTodoCompletion([{ done: true }, { done: false }, { done: false }])).toBe(33);
    });
});

describe('角色说话气泡夹在房间可视范围内', () => {
    it('角色在中间时不挪', () => {
        expect(clampBubbleShift(200, 120, 400)).toBe(0);
    });

    it('角色贴左边时往右挪到留出边距', () => {
        expect(clampBubbleShift(20, 120, 400)).toBe(48);
    });

    it('角色贴右边时往左挪', () => {
        expect(clampBubbleShift(390, 120, 400)).toBe(-58);
    });

    it('气泡比房间还宽时贴左边', () => {
        expect(clampBubbleShift(100, 500, 400)).toBe(158);
    });
});
