import type { AuthoredLive2DMotion } from '../types';
import type { Live2DAction } from './live2dModelStore';

type Definition = { File: string };
type NativeMotion = { release(): void };
type Channel = { state: { isActive(group: string, index: number): boolean }; stopAllMotions(): void };
interface Internal {
  motionManager: Channel & {
    definitions: Record<string, Definition[] | undefined>;
    motionGroups: Record<string, Array<NativeMotion | null | undefined> | undefined>;
    createMotion(data: ArrayBuffer, group: string, definition: Definition): NativeMotion;
  };
  parallelMotionManager?: Channel[];
}

// The SDK uses the three declared totals to allocate vectors before reading the curves.
// Restored configuration can come from older or hand-edited files.
function validateTimeline(doc: AuthoredLive2DMotion) {
  const meta = doc?.Meta;
  if (doc?.Version !== 3 || !meta || !Array.isArray(doc.Curves) || !doc.Curves.length
      || meta.CurveCount !== doc.Curves.length || meta.UserDataCount !== 0 || meta.TotalUserDataSize !== 0
      || !Number.isFinite(meta.Duration) || meta.Duration <= 0 || !Number.isFinite(meta.Fps) || meta.Fps <= 0
      || !Number.isFinite(meta.FadeInTime) || !Number.isFinite(meta.FadeOutTime)
      || meta.FadeInTime < 0 || meta.FadeOutTime < 0 || typeof meta.Loop !== 'boolean' || typeof meta.AreBeziersRestricted !== 'boolean') return false;
  let points = 0, segments = 0;
  for (const curve of doc.Curves) {
    const values = curve?.Segments;
    if (curve?.Target !== 'Parameter' || typeof curve.Id !== 'string' || !curve.Id
        || !Array.isArray(values) || values.length < 5 || values[0] !== 0 || !values.every(Number.isFinite)) return false;
    let last = values[0];
    points++;
    for (let i = 2; i < values.length;) {
      const kind = values[i++];
      if (kind !== 0 && kind !== 1 && kind !== 2 && kind !== 3) return false;
      const count = kind === 1 ? 3 : 1;
      i += count * 2;
      const end = values[i - 2];
      if (i > values.length || end <= last || end > meta.Duration) return false;
      last = end;
      points += count;
      segments++;
    }
  }
  return points === meta.TotalPointCount && segments === meta.TotalSegmentCount;
}

interface Variant { group: string; native: NativeMotion; filter: string }
interface Entry { action: Live2DAction; main?: Variant; parallel?: Variant }

/** One registry per mounted model. Generated motions live only in the SDK cache, without a URL or a ZIP entry. */
export function createAuthoredMotionRuntime(internal: Internal) {
  const manager = internal.motionManager, entries = new Map<string, Entry>();
  let serial = 0;
  function discard(variant?: Variant) {
    if (!variant) return;
    for (const channel of [manager, ...(internal.parallelMotionManager || [])]) {
      if (channel.state.isActive(variant.group, 0)) channel.stopAllMotions();
    }
    delete manager.definitions[variant.group];
    delete manager.motionGroups[variant.group];
    variant.native.release();
  }
  function remove(id: string, entry: Entry) {
    discard(entry.main);
    discard(entry.parallel);
    entries.delete(id);
  }
  return {
    stopPreview(id: string) {
      const main = entries.get(id)?.main;
      if (main && manager.state.isActive(main.group, 0)) manager.stopAllMotions();
    },
    sync(actions: Live2DAction[]) {
      for (const [id, entry] of entries) {
        const next = actions.find(action => action.id === id);
        if (!next?.authoredMotion || next.permission !== entry.action.permission || next.wardrobe !== entry.action.wardrobe
            || (next.authoredMotion !== entry.action.authoredMotion && JSON.stringify(next.authoredMotion) !== JSON.stringify(entry.action.authoredMotion))) {
          remove(id, entry);
        } else {
          entry.action = next;
        }
      }
    },
    locate(action: Live2DAction, ignoreParamIds?: string[]) {
      const doc = action.authoredMotion;
      if (!doc) return action.group && action.index !== undefined ? { group: action.group, index: action.index } : undefined;
      let entry = entries.get(action.id);
      if (!entry) {
        if (!validateTimeline(doc)) throw new Error('这个自定义动作的时间轴数据无效。');
        entry = { action };
        entries.set(action.id, entry);
      }
      // The parallel SDK removes ignored curves from its native motion in place.
      // Keep its filtered variant separate so a later manual preview still plays all curves.
      const channel = ignoreParamIds ? 'parallel' : 'main';
      const filter = ignoreParamIds ? JSON.stringify(doc.Curves.filter(curve => ignoreParamIds.includes(curve.Id)).map(curve => curve.Id)) : '';
      let variant = entry[channel];
      if (!variant || variant.filter !== filter) {
        discard(variant);
        delete entry[channel];
        let group: string;
        do { group = '__sully_authored_' + serial++; } while (group in manager.definitions);
        const definition = { File: group + '.motion3.json' };
        const native = manager.createMotion(new TextEncoder().encode(JSON.stringify(doc)).buffer, group, definition);
        if (!native) throw new Error('当前引擎无法读取这个自定义动作。');
        manager.definitions[group] = [definition];
        manager.motionGroups[group] = [native];
        variant = { group, native, filter };
        entry[channel] = variant;
      }
      return { group: variant.group, index: 0 };
    },
    dispose() {
      for (const [id, entry] of entries) remove(id, entry);
    },
  };
}
