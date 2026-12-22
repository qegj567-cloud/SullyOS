import { describe, expect, it } from 'vitest';
import { GLASS_MOTIFS } from '../GlassArt';
import { companion, endOf, isSheet, joinStamp, openStamp, partnerLead, renderKey, stamp, stroke, writeText } from '../window/ink';
import { inks } from '../window/stencils';
import { addCompanion, fingerSketch, fingerWidth, hasMistPane, isDrawing, point, recordMark, restoreSheet, type Drawing } from './marks';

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
        const star = restoreSheet([recordMark(fingerSketch(partnerLead([])[0], 360))]);
        expect(openStamp(star, 'me')?.stamp?.shape).toBe('星');
        const pair = [...star, fingerSketch(joinStamp(star).at(-1)!, 280)];
        expect(pair[1].width).toBe(pair[0].width);
        expect(pair[1].paths[0].points[0].x).toBe(pair[0].paths[0].points.at(-1)?.x);
        expect(openStamp(restoreSheet(pair.map(recordMark)), 'me')).toBeUndefined();
        // An older half carries its own width, even if the viewport has changed.
        const heart = stamp(pair, '心', { x: .24, y: .72 });
        const other = [...heart, fingerSketch(companion(restoreSheet(heart.map(recordMark))).at(-1)!, 420)];
        expect(other.at(-1)?.stamp).toMatchObject({ shape: '心', right: true });
        expect(other.at(-1)).toMatchObject({ by: 'partner', mist: true, width: heart.at(-1)?.width });
        expect(openStamp(restoreSheet(other.map(recordMark)), 'partner')).toBeUndefined();
    });

    it('所有可选图案都用指尖擦雾，保留抬笔节奏，重载后轨迹一致', () => {
        for (const motif of GLASS_MOTIFS) {
            const source = companion([], motif)[0];
            const sketch = fingerSketch(source, 360);
            expect(sketch).toMatchObject({ by: 'partner', kind: 'asset', motif, mist: true });
            expect(sketch.width).toBeLessThanOrEqual(fingerWidth(360));
            expect(sketch.paths.every(p => p.color === inks[0])).toBe(true);
            expect(sketch.paths).toHaveLength(source.paths.length);
            expect(endOf([sketch])).toBe(endOf([source]));
            expect(isSheet([sketch])).toBe(true);
            const saved = JSON.parse(JSON.stringify([recordMark(sketch)]));
            expect(isDrawing(saved)).toBe(true);
            expect(renderKey(restoreSheet(saved))).toBe(renderKey([sketch]));
        }
    });

    it('旧版多色插画、玩家彩笔与新接画共存，补雾后重载不改色、不丢遮挡', () => {
        const old = companion([], '雪人');
        delete old[0].mist;
        const pen = stroke(old, [{ x: .1, y: .8, t: 0 }], 'pen', undefined, inks[2]);
        const next = fingerSketch(companion(pen, '小屋').at(-1)!, 300);
        const sheet = stroke([...pen, next], [{ ...next.paths[0].points[0], t: 0 }], 'erase');
        const saved = JSON.parse(JSON.stringify(sheet.map(recordMark)));
        expect(isDrawing(saved)).toBe(true);
        const restored = restoreSheet(saved);
        expect(renderKey(restored)).toBe(renderKey(sheet));
        expect(restored[0].mist).toBeUndefined();
        expect(new Set(restored[0].paths.map(p => p.color)).size).toBeGreaterThan(1);
        expect(restored[1].paths[0].color).toBe(inks[2]);
        expect(restored[1].mist).toBeUndefined();
        expect(restored[2].mist).toBe(true);
        expect(restored[3].targets).toContain(restored[2].id);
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
