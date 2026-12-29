import { describe, expect, it } from 'vitest';
import { GLASS_MOTIFS } from '../GlassArt';
import { companion, endOf, isSheet, joinStamp, openStamp, partnerLead, renderKey, stamp, stroke, writeText } from '../window/ink';
import { inks } from '../window/stencils';
import { fingerWidth, undoMine, hasMistPane, isDrawing, point, recordMark, restoreSheet, type Drawing } from './marks';
import { handSignature, handSketch } from './handArt';
import { handTextTipPoint } from '../window/mist';
import { drawings } from './handDrawings.json';

const bounds = { left: .025, right: .975, top: .025, bottom: .975 };

describe('第五分钟 · 雾窗存档', () => {
    it('旧版 3:4 双人画恢复到方窗时保留比例和两人笔迹', () => {
        const old: Drawing = [{ by: 'me', paths: [[point(0, 0), point(1, 1)]] }];
        old.push({ by: 'partner', paths: [[point(.6, .3), point(.7, .45)]] });
        expect(isDrawing(old)).toBe(true);
        expect(hasMistPane(old)).toBe(false);
        const events = restoreSheet(old);
        expect(events[0].paths[0].points.map(p => p.x)).toEqual([.125, .875]);
        expect(events[1].by).toBe('partner');
        const combined = [...old, recordMark(companion(events, '小鹿').at(-1)!)];
        expect(isDrawing(combined)).toBe(true);
        expect(restoreSheet(combined)[0]).toEqual(events[0]);
    });

    it('旧图章能原样打开，撤掉自己的旧笔迹不会破坏角色图层', () => {
        const star = restoreSheet([recordMark(partnerLead([])[0])]);
        expect(openStamp(star, 'me')?.stamp?.shape).toBe('星');
        const pair = [...star, joinStamp(star).at(-1)!];
        expect(pair[1].width).toBe(pair[0].width);
        expect(pair[1].paths[0].points[0].x).toBe(pair[0].paths[0].points.at(-1)?.x);
        expect(openStamp(restoreSheet(pair.map(recordMark)), 'me')).toBeUndefined();
        // An older half carries its own width, even if the viewport has changed.
        const heart = stamp(pair, '心', { x: .24, y: .72 });
        const other = [...heart, companion(restoreSheet(heart.map(recordMark))).at(-1)!];
        expect(other.at(-1)?.stamp).toMatchObject({ shape: '心', right: true });
        expect(other.at(-1)).toMatchObject({ by: 'partner', mist: true, width: heart.at(-1)?.width });
        expect(openStamp(restoreSheet(other.map(recordMark)), 'partner')).toBeUndefined();
        const drawn = other.map(recordMark);
        expect(isDrawing(undoMine(drawn))).toBe(true);
        const theirs = undoMine(undoMine(drawn));
        expect(isDrawing(theirs)).toBe(true);
        expect(theirs.map(m => m.paths)).toEqual(drawn.filter(m => m.by === 'partner').map(m => m.paths));
    });

    it('所有角色手绘图案都用指尖擦雾，保留抬笔节奏，重载后轨迹一致', () => {
        expect(Object.keys(drawings).sort()).toEqual([...GLASS_MOTIFS].sort());
        for (const motif of GLASS_MOTIFS) {
            const source = drawings[motif];
            const sketch = handSketch([], motif, 360, bounds);
            expect(sketch).toMatchObject({ by: 'partner', kind: 'asset', motif, mist: true });
            expect(sketch.width).toBeLessThanOrEqual(fingerWidth(360));
            expect(sketch.paths.every(p => p.color === inks[0])).toBe(true);
            expect(sketch.paths.map(p => p.points.length)).toEqual(source.paths.map(p => p.length));
            expect(sketch.paths.every((p, i) => !i || p.points[0].t > sketch.paths[i - 1].points.at(-1)!.t)).toBe(true);
            expect(endOf([sketch])).toBeGreaterThanOrEqual(5000);
            expect(endOf([sketch])).toBeLessThanOrEqual(8000);
            const points = sketch.paths.flatMap(p => p.points);
            for (const axis of ['x', 'y'] as const) {
                const coords = points.map(p => p[axis]);
                expect(Math.max(...coords) - Math.min(...coords) + sketch.width).toBeLessThanOrEqual(1/3);
                expect(Math.min(...coords)).toBeGreaterThan(bounds.left);
                expect(Math.max(...coords)).toBeLessThan(bounds.right);
            }
            expect(isSheet([sketch])).toBe(true);
            const saved = JSON.parse(JSON.stringify([recordMark(sketch)]));
            expect(isDrawing(saved)).toBe(true);
            expect(renderKey(restoreSheet(saved))).toBe(renderKey([sketch]));
        }
    });

    it('先在右上角避开月光，玩家已画在那里就让出整片笔迹，原画只做等比缩放和平移', () => {
        const fox = handSketch([], '狐狸', 320, bounds);
        expect(fox.paths.flatMap(p => p.points).every(p => p.x > .6 && p.y < .4)).toBe(true);
        const mine = stroke([], [{ x:.76, y:0, t:0 }, { x:.76, y:1, t:150 }], 'pen', 0, inks[1], .045);
        const next = handSketch(mine, '狐狸', 320, bounds);
        expect(next.at).toBe(150);
        const points = next.paths.flatMap(p => p.points);
        expect(points.every(p => Math.abs(p.x - .76) > .0225 + next.width / 2)).toBe(true);
        const source = drawings.狐狸.paths.flat();
        const span = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
        const ratio = span(points.map(p => p.x)) / span(source.map(p => p.x));
        const errors = points.flatMap((p,i) => (['x','y'] as const).map(k =>
            Math.abs(p[k] - points[0][k] - ratio * (source[i][k] - source[0][k]))));
        expect(Math.max(...errors)).toBeLessThan(.00021);
    });

    it('旧版多色插画、玩家彩笔与新接画共存，补雾后重载不改色、不丢遮挡', () => {
        const old = companion([], '雪人');
        delete old[0].mist;
        const pen = stroke(old, [{ x: .1, y: .8, t: 0 }], 'pen', undefined, inks[2]);
        const next = handSketch(pen, '小屋', 300, bounds);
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

    it('角色在雾窗上以手写擦雾写出「角色 ♥ 用户」，支持长名自适应、指尖追踪与存档往返', () => {
        const portraitSafe = { left: .26, right: .74, top: .14, bottom: .82 };
        const sig = handSignature([], 'Sully', '条条', portraitSafe);
        expect(sig).toBeDefined();
        expect(sig).toMatchObject({ by: 'partner', kind: 'text', mist: true, text: 'Sully ♥ 条条' });
        expect(isSheet([sig!])).toBe(true);
        const saved: Drawing = JSON.parse(JSON.stringify([recordMark(sig!)]));
        expect(isDrawing(saved)).toBe(true);
        expect(renderKey(restoreSheet(saved))).toBe(renderKey([sig!]));

        // 实时书写期间指尖坐标随进度从左向右移动
        const anchor = sig!.paths[0].points[0];
        const early = handTextTipPoint(sig!.text!, anchor, sig!.width, .15);
        const late = handTextTipPoint(sig!.text!, anchor, sig!.width, .85);
        expect(early).toBeDefined();
        expect(late).toBeDefined();
        expect(late!.x).toBeGreaterThan(early!.x);
        expect(handTextTipPoint(sig!.text!, anchor, sig!.width, 0)).toBeUndefined();
        expect(handTextTipPoint(sig!.text!, anchor, sig!.width, 1)).toBeUndefined();

        // 用户名留空退回「你」，长名在窄竖屏下自动缩小且保持在安全区内
        const fallback = handSignature([], '夏鸣星', '   ', portraitSafe);
        expect(fallback?.text).toBe('夏鸣星 ♥ 你');
        const longSig = handSignature([], '十二字超长角色名字测试', '十二字超长用户名字测试', portraitSafe);
        expect(longSig).toBeDefined();
        expect(longSig!.width).toBeLessThan(sig!.width);
        expect(longSig!.paths[0].points[0].x).toBeGreaterThanOrEqual(portraitSafe.left);
        expect(longSig!.paths[0].points[0].x).toBeLessThanOrEqual(portraitSafe.right);
        expect(handSignature([], '  ', '条条', portraitSafe)).toBeUndefined();
    });
});
