import type { AuthoredLive2DMotion } from '../types';
import type { Live2DParameterInfo } from './live2dMotionMetadata';
import { compactPreviousAction } from './live2dMotionPlan';

interface TuningKey { time: number; value: number }
interface TuningTrack { id: string; parameter: Live2DParameterInfo; keys: TuningKey[] }

export interface MotionTuningTimeline {
  duration: number;
  loop: boolean;
  tracks: TuningTrack[];
  source: AuthoredLive2DMotion;
}

export type MotionTuningEdit =
  | { type: 'key'; id: string; index: number; time?: number; value?: number }
  | { type: 'insert'; id: string; time: number }
  | { type: 'remove'; id: string; index: number }
  | { type: 'duration'; duration: number };

/** Manual and AI edits must both remain usable as the next revision's input. */
function validateMotion(motion: AuthoredLive2DMotion, parameters: Map<string, Live2DParameterInfo>) {
  compactPreviousAction({ name: '微调动作', motion }, parameters);
  for (const { Segments } of motion.Curves) {
    // Cubism evaluates its timeline with native float precision.
    for (let i = 3; i < Segments.length; i += 3) {
      if (Math.fround(Segments[i]) <= Math.fround(Segments[i - 3])) {
        throw new Error('两个关键帧过于接近，请留出更多时间。');
      }
    }
  }
}

export function readMotionTuning(motion: AuthoredLive2DMotion, parameters: readonly Live2DParameterInfo[]): MotionTuningTimeline {
  const meta = motion?.Meta;
  if (!meta || motion.Version !== 3 || !Array.isArray(motion.Curves) || meta.CurveCount !== motion.Curves.length
      || !Number.isFinite(meta.Fps) || meta.Fps <= 0 || typeof meta.AreBeziersRestricted !== 'boolean'
      || !Number.isFinite(meta.FadeInTime) || meta.FadeInTime < 0 || !Number.isFinite(meta.FadeOutTime) || meta.FadeOutTime < 0
      || meta.UserDataCount !== 0 || meta.TotalUserDataSize !== 0) {
    throw new Error('这个动作的时间轴格式暂不支持微调。');
  }
  const byId = new Map(parameters.map(parameter => [parameter.id, parameter]));
  for (const curve of motion.Curves) {
    const p = byId.get(curve?.Id);
    if (!p || ![p.min, p.max, p.defaultValue].every(Number.isFinite) || !(p.max > p.min)
        || p.defaultValue < p.min || p.defaultValue > p.max || p.physicsOutput) {
      throw new Error('动作中的部位缺少可调范围，或由模型物理效果控制。');
    }
    if (curve.Target !== 'Parameter' || !Array.isArray(curve.Segments)) throw new Error('这个动作含有不支持的轨道。');
    for (let i = 2; i < curve.Segments.length; i += 3) {
      if (curve.Segments[i] !== 0) throw new Error('这个动作包含非线性或未知插值，目前只支持微调直线关键帧。');
    }
  }
  validateMotion(motion, byId);
  const tracks = motion.Curves.map(curve => {
    const keys = [{ time: curve.Segments[0], value: curve.Segments[1] }];
    for (let i = 3; i < curve.Segments.length; i += 3) {
      keys.push({ time: curve.Segments[i], value: curve.Segments[i + 1] });
    }
    return { id: curve.Id, parameter: byId.get(curve.Id)!, keys };
  });
  const count = tracks.reduce((total, { keys }) => total + keys.length, 0);
  if (meta.TotalPointCount !== count || meta.TotalSegmentCount !== count - tracks.length) {
    throw new Error('动作文件的关键帧计数不一致，无法微调。');
  }
  return { source: motion, duration: meta.Duration, loop: meta.Loop, tracks };
}

/** Preserve unrelated Cubism metadata, curve-level fades and untouched track values. */
export function writeMotionTuning(timeline: MotionTuningTimeline): AuthoredLive2DMotion {
  let count = 0;
  const curves = timeline.tracks.map(({ keys }, index) => {
    count += keys.length;
    const segments: number[] = [];
    keys.forEach(({ time, value }, i) => {
      if (i > 0) segments.push(0);
      segments.push(time, value);
    });
    return { ...timeline.source.Curves[index], Segments: segments };
  });
  const motion = { ...timeline.source,
    Meta: { ...timeline.source.Meta, Duration: timeline.duration, Loop: timeline.loop, CurveCount: curves.length,
      TotalSegmentCount: count - curves.length, TotalPointCount: count },
    Curves: curves,
  };
  validateMotion(motion, new Map(timeline.tracks.map(track => [track.id, track.parameter])));
  return motion;
}

function sampleKeys(keys: TuningKey[], time: number): number {
  if (time <= keys[0].time) return keys[0].value;
  const next = keys.findIndex(key => key.time >= time);
  if (next === -1) return keys[keys.length - 1].value;
  const a = keys[next - 1], b = keys[next];
  if (time === b.time) return b.value;
  return a.value + (b.value - a.value) * ((time - a.time) / (b.time - a.time));
}

export function sampleMotionTuning(timeline: MotionTuningTimeline, time: number): Array<{ id: string; value: number }> {
  if (!Number.isFinite(time)) throw new Error('请输入有效的预览时间。');
  return timeline.tracks.map(track => ({ id: track.id, value: sampleKeys(track.keys, time) }));
}

function setLoopNeighbour(keys: TuningKey[], editedAtStart: boolean, parameter: Live2DParameterInfo) {
  const last = keys.length - 1;
  if (last < 3) throw new Error('循环动作需要更多关键帧来衔接首尾。');
  const anchor = keys[0].value, a = keys[1], b = keys[last - 1];
  const left = a.time - keys[0].time, right = keys[last].time - b.time;
  const index = editedAtStart ? last - 1 : 1;
  const value = editedAtStart ? anchor - (a.value - anchor) * (right / left) : anchor + (anchor - b.value) * (left / right);
  // Account for floating-point error when the matching end lies exactly at a bound.
  const epsilon = Number.EPSILON * 8 * Math.max(1, Math.abs(parameter.min), Math.abs(parameter.max));
  if (!Number.isFinite(value) || value < parameter.min - epsilon || value > parameter.max + epsilon) {
    throw new Error('这个调整会让循环另一端超出可调范围，请减小幅度或拉开关键帧。');
  }
  keys[index] = { ...keys[index], value: Math.max(parameter.min, Math.min(parameter.max, value)) };
}

function editKeys(track: TuningTrack, loop: boolean, edit: Exclude<MotionTuningEdit, { type: 'duration' }>): TuningKey[] {
  const { parameter } = track;
  const keys = [...track.keys];
  const last = keys.length - 1;
  if (edit.type === 'insert') {
    const next = keys.findIndex(key => key.time > edit.time);
    if (next < 1 || !Number.isFinite(edit.time) || edit.time === keys[next - 1].time) throw new Error('请在两个关键帧之间添加新点。');
    keys.splice(next, 0, { time: edit.time, value: sampleKeys(keys, edit.time) });
    return keys;
  }
  const i = edit.index;
  if (!Number.isInteger(i) || i < 0 || i > last) throw new Error('请选择已有的关键帧。');
  const edge = i === 0 || i === last;
  if (edit.type === 'remove') {
    if (edge) throw new Error('保留首尾关键帧，才能播放完整动作。');
    keys.splice(i, 1);
    if (loop && (i === 1 || i === last - 1)) setLoopNeighbour(keys, i === 1, parameter);
    return keys;
  }
  const old = keys[i];
  const { time = old.time, value = old.value } = edit;
  if (!Number.isFinite(value) || value < parameter.min || value > parameter.max) throw new Error('数值超出了这个部位的可调范围。');
  if (edge && time !== old.time) throw new Error('首尾时间跟随动作时长。');
  if (!edge && (!Number.isFinite(time) || time <= keys[i - 1].time || time >= keys[i + 1].time)) {
    throw new Error('时间必须位于相邻两个关键帧之间。');
  }
  if (old.time === time && old.value === value) return track.keys;
  if (edge && !loop) throw new Error('单次动作的起点和终点使用模型默认姿势。');
  keys[i] = { time, value };
  if (edge) {
    // Moving a loop's rest pose moves both ends and their tangents together.
    keys[last - i] = { ...keys[last - i], value };
    for (const j of [1, last - 1]) {
      const linked = keys[j].value + (value - old.value);
      if (linked < parameter.min || linked > parameter.max) throw new Error('这个调整会让循环另一端超出可调范围，请减小幅度。');
      keys[j] = { ...keys[j], value: linked };
    }
  } else if (loop && (i === 1 || i === last - 1)) {
    setLoopNeighbour(keys, i === 1, parameter);
  }
  return keys;
}

export function editMotionTuning(timeline: MotionTuningTimeline, edit: MotionTuningEdit): MotionTuningTimeline {
  let next: MotionTuningTimeline;
  if (edit.type === 'duration') {
    const duration = edit.duration;
    if (!Number.isFinite(duration) || duration <= 0 || duration > 300) throw new Error('时长须大于 0 秒且不超过 300 秒。');
    if (duration === timeline.duration) return timeline;
    next = { ...timeline, duration, tracks: timeline.tracks.map(track => ({
      ...track, keys: track.keys.map(key => ({ ...key, time: (key.time / timeline.duration) * duration })),
    })) };
  } else {
    const index = timeline.tracks.findIndex(track => track.id === edit.id);
    if (index < 0) throw new Error('模型中找不到这条动作轨道。');
    const track = timeline.tracks[index];
    const keys = editKeys(track, timeline.loop, edit);
    if (keys === track.keys) return timeline;
    const tracks = [...timeline.tracks];
    tracks[index] = { ...track, keys };
    next = { ...timeline, tracks };
  }
  writeMotionTuning(next);
  return next;
}
