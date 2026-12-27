import { describe, expect, it } from 'vitest';
import { getRangeEndpointLabel, getRangeSelectionHint } from './rangeSelection';

describe('手动总结区间选择', () => {
    it('先选终点时保持显示“终点”，不会误标为起点', () => {
        expect(getRangeEndpointLabel(22, null, 22)).toBe('终点');
        expect(getRangeSelectionHint(null, 22, 1)).toBe('已选终点，请选择起点');
    });

    it('起终点反向选择时仍忠实显示用户指定的角色', () => {
        expect(getRangeEndpointLabel(80, 80, 20)).toBe('起点');
        expect(getRangeEndpointLabel(20, 80, 20)).toBe('终点');
    });

    it('同一条消息可同时作为起点和终点', () => {
        expect(getRangeEndpointLabel(30, 30, 30)).toBe('起点 / 终点');
        expect(getRangeSelectionHint(30, 30, 1)).toBe('已选 1 条');
    });
});
