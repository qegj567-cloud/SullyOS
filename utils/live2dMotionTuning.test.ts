import { describe, expect, it } from 'vitest';
import type { AuthoredLive2DMotion } from '../types';
import nod from '../skills/live2d-motion-authoring/examples/gentle-nod.motion3.json';
import idle from '../skills/live2d-motion-authoring/examples/idle-sway-loop.motion3.json';
import { compileMotionPlan } from './live2dMotionPlan';
import { editMotionTuning, readMotionTuning, sampleMotionTuning, writeMotionTuning } from './live2dMotionTuning';

const parameters = [
  { id: 'head', min: -12, max: 40, defaultValue: 4 },
  { id: 'eyes', min: 0, max: 1, defaultValue: 1 },
];
function fixture(loop = false) {
  const keys = loop ? [[0, 0], [.125, .25], [.5, .6], [.875, -.5625], [1, 0]] : [[0, 0], [.25, -.5], [.75, .5], [1, 0]];
  const { motion } = compileMotionPlan({
    name: '点头', duration: 2, loop,
    tracks: [{ id: 'head', keys }, { id: 'eyes', keys: [[0, 0], [.2, 0], [.5, -.8], [.8, 0], [1, 0]] }],
  }, new Map(parameters.map(p => [p.id, p])));
  return motion;
}

describe('local Live2D motion tuning', () => {
  it.each([nod, idle])('accepts the distributed authored timeline at its original precision', sample => {
    const info = sample.Curves.map(({ Id }) => ({
      id: Id, min: Id.startsWith('ParamBrow') ? -1 : -30, max: Id.startsWith('ParamBrow') ? 1 : 30, defaultValue: 0,
    }));
    const timeline = readMotionTuning(sample as AuthoredLive2DMotion, info);
    expect(writeMotionTuning(timeline)).toEqual(sample);
    const middle = timeline.tracks[0].keys[2];
    const edit = editMotionTuning(timeline, { type: 'key', id: info[0].id, index: 2, value: middle.value / 2 });
    expect(sampleMotionTuning(edit, middle.time)[0].value).toBe(middle.value / 2);
  });
  it('reads seconds and real asymmetric values and preserves other metadata and curves', () => {
    const motion = fixture();
    motion.Meta.Fps = 24;
    motion.Meta.FadeOutTime = .14;
    Object.assign(motion.Curves[0], { FadeOutTime: .03 });
    const before = structuredClone(motion);
    const original = readMotionTuning(motion, parameters);
    expect(original.tracks[0].keys).toEqual([{ time: 0, value: 4 }, { time: .5, value: -4 }, { time: 1.5, value: 22 }, { time: 2, value: 4 }]);
    expect(writeMotionTuning(original)).toEqual(motion);
    const changed = editMotionTuning(original, { type: 'key', id: 'head', index: 1, time: .75, value: -9 });
    expect(writeMotionTuning(changed)).toEqual({ ...before, Curves: [
      { ...before.Curves[0], Segments: [0, 4, 0, .75, -9, 0, 1.5, 22, 0, 2, 4] }, before.Curves[1],
    ] });
    expect(motion).toEqual(before);
    expect(original.tracks[1]).toBe(changed.tracks[1]);
  });

  it('samples the entire pose, inserts on the existing line and recounts after deletion', () => {
    const original = readMotionTuning(fixture(), parameters);
    const scrub = sampleMotionTuning(original, 1);
    expect(scrub[0]).toEqual({ id: 'head', value: 9 });
    expect(scrub[1].value).toBeCloseTo(.2);
    for (const at of [-3, 12]) expect(sampleMotionTuning(original, at)).toEqual([{ id: 'head', value: 4 }, { id: 'eyes', value: 1 }]);
    const inserted = editMotionTuning(original, { type: 'insert', id: 'head', time: 1 });
    expect(inserted.tracks[0].keys[2]).toEqual({ time: 1, value: 9 });
    expect(writeMotionTuning(inserted).Meta).toMatchObject({ CurveCount: 2, TotalSegmentCount: 8, TotalPointCount: 10 });
    expect(writeMotionTuning(editMotionTuning(inserted, { type: 'remove', id: 'head', index: 2 }))).toEqual(original.source);
  });

  it('scales the whole duration without changing poses or the duration of the source', () => {
    const original = readMotionTuning(fixture(true), parameters);
    const changed = editMotionTuning(original, { type: 'duration', duration: 1.125 });
    for (const fraction of [0, .125, .5, .875, 1]) {
      expect(sampleMotionTuning(original, 2 * fraction)).toEqual(sampleMotionTuning(changed, 1.125 * fraction));
    }
    expect(writeMotionTuning(changed).Meta).toMatchObject({ Duration: 1.125, Loop: true });
    expect(original.source.Meta.Duration).toBe(2);
  });

  it('matches loop seam velocity in real model units in either editing direction', () => {
    const original = readMotionTuning(fixture(true), parameters);
    const phase = editMotionTuning(original, { type: 'key', id: 'head', index: 1, time: .5 });
    expect(phase.tracks[0].keys[3]).toEqual({ time: 1.75, value: -.5 });
    const tail = editMotionTuning(phase, { type: 'key', id: 'head', index: 3, value: 0 });
    expect(tail.tracks[0].keys[1]).toEqual({ time: .5, value: 12 });
    const rest = editMotionTuning(tail, { type: 'key', id: 'head', index: 4, value: 6 });
    expect(rest.tracks[0].keys.map(p => p.value)).toEqual([6, 14, original.tracks[0].keys[2].value, 2, 6]);
    expect(() => editMotionTuning(original, { type: 'key', id: 'head', index: 1, value: 40 })).toThrow('循环另一端');
    const afterRemoval = editMotionTuning(tail, { type: 'remove', id: 'head', index: 1 });
    expect(() => readMotionTuning(writeMotionTuning(afterRemoval), parameters)).not.toThrow();
  });

  it('rejects out-of-range values, time collisions, tampering with the endpoints and empty motion', () => {
    const original = readMotionTuning(fixture(), parameters);
    for (const time of [0, 1.5, 3, NaN]) expect(() => editMotionTuning(original, { type: 'key', id: 'head', index: 1, time })).toThrow();
    for (const value of [-12.1, 41, NaN]) expect(() => editMotionTuning(original, { type: 'key', id: 'head', index: 1, value })).toThrow();
    for (const time of [0, .5, 2, Infinity]) expect(() => editMotionTuning(original, { type: 'insert', id: 'head', time })).toThrow();
    expect(() => editMotionTuning(original, { type: 'insert', id: 'head', time: .5000000001 })).toThrow('过于接近');
    expect(() => editMotionTuning(original, { type: 'key', id: 'head', index: 0, value: 5 })).toThrow('默认姿势');
    expect(() => editMotionTuning(original, { type: 'key', id: 'head', index: 3, time: 3 })).toThrow('首尾');
    expect(() => editMotionTuning(original, { type: 'remove', id: 'head', index: 0 })).toThrow('首尾');
    expect(() => editMotionTuning(original, { type: 'remove', id: 'eyes', index: 2 })).toThrow('没有形成动作');
    expect(() => editMotionTuning(original, { type: 'duration', duration: 301 })).toThrow('300 秒');
    expect(() => editMotionTuning(original, { type: 'key', id: 'missing', index: 1, value: 0 })).toThrow('轨道');
    expect(sampleMotionTuning(original, .5)[0].value).toBe(-4);
  });

  it('leaves unsupported Cubism curves, corrupt counts and physics-driven controls untouched', () => {
    const raw = fixture();
    for (const kind of [1, 2, 3, 99]) {
      const motion = structuredClone(raw);
      motion.Curves[0].Segments[2] = kind;
      const before = structuredClone(motion);
      expect(() => readMotionTuning(motion, parameters)).toThrow('插值');
      expect(motion).toEqual(before);
    }
    expect(() => readMotionTuning({ ...raw, Meta: { ...raw.Meta, TotalPointCount: 0 } }, parameters)).toThrow('计数');
    expect(() => readMotionTuning(raw, parameters.map(p => ({ ...p, physicsOutput: true })))).toThrow('物理');
    expect(() => readMotionTuning(raw, [])).toThrow('范围');
    expect(() => readMotionTuning(null as unknown as AuthoredLive2DMotion, parameters)).toThrow('时间轴');
  });
});
