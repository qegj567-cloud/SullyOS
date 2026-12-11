import type { AuthoredLive2DMotion } from '../types';
import type { Live2DParameterInfo } from './live2dMotionMetadata';

export type AuthoringParameter = Live2DParameterInfo;

export type AuthoredAction = { name: string; motion: AuthoredLive2DMotion };
type Key = [number, number];
type Track = { id: string; keys: Key[] };
type MotionPlan = { name: string; duration: number; loop: boolean; tracks: Track[] };

const MAX_TRACKS = 32;
const MAX_KEYS = 96;
const MAX_TOTAL_KEYS = 512;

export function compileMotionPlan(raw: unknown, parameters: Map<string, AuthoringParameter>): AuthoredAction {
  if (!isObject(raw) || typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 80 || /[\p{Cc}\p{Cf}<>]|(?:https?:\/\/|blobref:|data:|file:)/iu.test(raw.name)) {
    throw new Error('模型没有返回有效的动作名称，请重试');
  }
  const { duration, loop, tracks } = raw;
  if (!finite(duration) || duration <= 0 || duration > 300 || typeof loop !== 'boolean') throw new Error('动作时长须在 0 到 300 秒之间，并注明是否循环');
  if (!Array.isArray(tracks) || !tracks.length || tracks.length > MAX_TRACKS) throw new Error('动作应包含 1 到 32 条有效的模型参数轨道');
  const curves: AuthoredLive2DMotion['Curves'] = [];
  const used = new Set<string>();
  let points = 0;
  for (const track of tracks) {
    if (!isObject(track) || typeof track.id !== 'string' || !parameters.has(track.id)) throw new Error('动作使用了未开放、物理驱动或无法确认的参数，请按当前模型的参数重新制作');
    const { id, keys } = track;
    if (used.has(id)) throw new Error('同一参数出现了多条轨道，请合并冲突的关键帧');
    used.add(id);
    if (!Array.isArray(keys) || keys.length < 2 || keys.length > MAX_KEYS) throw new Error('每条轨道需要 2 到 96 个关键帧');
    points += keys.length;
    if (points > MAX_TOTAL_KEYS) throw new Error('关键帧过多，请简化动作后重试');

    const parameter = parameters.get(id)!;
    const segments: number[] = [];
    let previousTime = -1;
    let firstValue = 0, lastValue = 0, firstVelocity = 0, lastVelocity = 0;
    let varying = false;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (!Array.isArray(key) || key.length !== 2 || !finite(key[0]) || !finite(key[1])) throw new Error('每个关键帧都需要有限的时间和幅度');
      const [time, q] = key;
      if (time < 0 || time > 1 || time <= previousTime || (i === 0 && time !== 0) || (i === keys.length - 1 && time !== 1)) {
        throw new Error('关键帧时间必须从 0 严格递增到 1');
      }
      if (q < -1 || q > 1) throw new Error('关键帧幅度超出参数范围，请减小动作幅度');
      if ((q > 0 && parameter.defaultValue === parameter.max) || (q < 0 && parameter.defaultValue === parameter.min)) {
        throw new Error('该参数在指定方向没有可用行程，请更换方向或部位');
      }
      const travel = q < 0 ? parameter.defaultValue - parameter.min : parameter.max - parameter.defaultValue;
      const value = q === -1 ? parameter.min : q === 1 ? parameter.max : parameter.defaultValue + q * travel;
      if (i === 0) {
        firstValue = value;
        segments.push(0, value);
      } else {
        const seconds = time * duration;
        if (seconds <= previousTime * duration) throw new Error('关键帧时间过于接近，无法区分');
        segments.push(0, seconds, value);
        varying ||= Math.fround(value) !== Math.fround(firstValue) && Math.abs(value - firstValue) >= (parameter.max - parameter.min) * 1e-6;
        // Normalize both endpoint velocities using the same model range. On an
        // asymmetric rig, equal signed q-slopes need not mean equal actual speeds.
        lastVelocity = (value - lastValue) / (parameter.max - parameter.min) / (time - previousTime);
        if (!Number.isFinite(lastVelocity)) throw new Error('关键帧时间过于接近，无法计算速度');
        if (i === 1) firstVelocity = lastVelocity;
      }
      previousTime = time;
      lastValue = value;
    }
    if (!varying) throw new Error('轨道全程保持同一个值，没有形成动作');
    if (loop) {
      const velocityTolerance = Math.max(1e-7, Math.max(Math.abs(firstVelocity), Math.abs(lastVelocity)) * 0.05);
      if (firstValue !== lastValue || Math.abs(firstVelocity - lastVelocity) > velocityTolerance) throw new Error('循环首尾的值或速度没有衔接，请在接缝两侧安排短暂停留或相同速度');
    } else if (firstValue !== parameter.defaultValue || lastValue !== parameter.defaultValue) {
      throw new Error('单次动作应从模型默认姿势出发并在结束时回正');
    }
    curves.push({ Target: 'Parameter', Id: id, Segments: segments });
  }
  const fade = loop ? 0 : Math.min(0.08, duration * 0.08);
  return { name: raw.name.trim(), motion: {
    Version: 3, Meta: {
      Duration: duration, Fps: 30, Loop: loop, AreBeziersRestricted: true,
      FadeInTime: fade, FadeOutTime: fade, CurveCount: curves.length,
      TotalSegmentCount: points - curves.length, TotalPointCount: points, UserDataCount: 0, TotalUserDataSize: 0,
    }, Curves: curves,
  } };
}

export function compactPreviousAction(previous: AuthoredAction, parameters: Map<string, AuthoringParameter>): MotionPlan {
  const unavailable = () => new Error('上一版动作和这只模型的参数不匹配，无法修订。请重新制作动作');
  const { motion } = previous;
  if (motion?.Version !== 3 || !motion.Meta || !finite(motion.Meta.Duration) || motion.Meta.Duration <= 0 || !Array.isArray(motion.Curves) || motion.Curves.length > MAX_TRACKS) throw unavailable();
  const duration = motion.Meta.Duration;
  const tracks = motion.Curves.map(curve => {
    const parameter = parameters.get(curve?.Id);
    const s = curve?.Segments;
    if (!parameter || curve.Target !== 'Parameter' || !Array.isArray(s) || s.length < 5 || (s.length - 2) % 3 !== 0 || s.length > MAX_KEYS * 3 - 1) throw unavailable();
    const keys: Key[] = [];
    for (let i = 0; i < s.length;) {
      if (i && s[i++] !== 0) throw unavailable();
      const time = s[i++], value = s[i++];
      if (!finite(time) || !finite(value) || value < parameter.min || value > parameter.max) throw unavailable();
      const delta = value - parameter.defaultValue;
      const side = delta < 0 ? parameter.defaultValue - parameter.min : parameter.max - parameter.defaultValue;
      keys.push([time / duration, delta === 0 ? 0 : delta / side]);
    }
    return { id: curve.Id, keys };
  });
  const plan = { name: previous.name, duration, loop: motion.Meta.Loop, tracks };
  compileMotionPlan(plan, parameters);
  return plan;
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isObject = (value: unknown): value is Record<string, unknown> => value != null && typeof value === 'object' && !Array.isArray(value);
