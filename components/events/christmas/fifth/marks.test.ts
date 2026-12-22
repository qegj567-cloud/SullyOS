import { describe, expect, it } from 'vitest';
import { companion, joinStamp, openStamp, partnerLead, renderKey, stamp, stroke, writeText } from '../window/ink';
import { inks } from '../window/stencils';
import { addCompanion, hasMistPane, isDrawing, point, recordMark, restoreSheet, type Drawing } from './marks';

describe('第五分钟 · 雾窗存档', () => {
    it('旧版 3:4 双人画恢复到方窗时保留比例和两人笔迹', () => {
        const old: Drawing = [{ by: 'me', paths: [[point(0, 0), point(1, 1)]] }];
        old.push(addCompanion(old, 300, 400, '伴'));
        expect(isDrawing(old)).toBe(true);
        expect(hasMistPane(old)).toBe(false);
        const events = restoreSheet(old);
        expect(events[0].paths[0].points.map(p => p.x)).toEqual([.125, .875]);
        expect(events[1].by).toBe('partner');
        const combined = [...old, recordMark(companion(events, '小鹿').at(-1)!)];
        expect(isDrawing(combined)).toBe(true);
        expect(restoreSheet(combined)[0]).toEqual(events[0]);
    });

    it('一人半颗星和半颗心都能跨存档接上，不重复补齐', () => {
        const star = restoreSheet(partnerLead([]).map(recordMark));
        expect(openStamp(star, 'me')?.stamp?.shape).toBe('星');
        const pair = joinStamp(star);
        expect(openStamp(restoreSheet(pair.map(recordMark)), 'me')).toBeUndefined();
        const heart = stamp(pair, '心', { x: .24, y: .72 });
        const other = companion(restoreSheet(heart.map(recordMark)));
        expect(other.at(-1)?.stamp).toMatchObject({ shape: '心', right: true });
        expect(other.at(-1)?.by).toBe('partner');
        expect(openStamp(restoreSheet(other.map(recordMark)), 'partner')).toBeUndefined();
    });

    it('往返保留五色、擦雾、角色图案、题字和补雾覆盖关系，拒绝损坏的样式', () => {
        let sheet = companion([], '雪人');
        inks.forEach((color, i) => {
            sheet = stroke(sheet, [{ x: .1, y: i / 8, t: 0 }, { x: .9, y: i / 8, t: 120 }], 'pen', undefined, color);
        });
        sheet = stroke(sheet, [{ x: .6, y: .73, t: 0 }], 'pen', undefined, inks[0], .03, true);
        sheet = writeText(sheet, '圣诞快乐', { x: .65, y: .86 });
        sheet = stroke(sheet, [{ x: .5, y: .25, t: 0 }], 'erase');
        const saved: Drawing = JSON.parse(JSON.stringify(sheet.map(recordMark)));
        expect(isDrawing(saved)).toBe(true);
        expect(renderKey(restoreSheet(saved))).toEqual(renderKey(sheet));
        expect(saved.at(-1)?.style?.targets.length).toBeGreaterThan(0);
        expect(isDrawing([{ ...saved[0], style: { ...saved[0].style, colors: [] } }])).toBe(false);
        expect(isDrawing([{ ...saved[0], style: { ...saved[0].style, width: NaN } }])).toBe(false);
    });
});
