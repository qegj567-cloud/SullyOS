import { describe, expect, it, vi } from 'vitest';
import type { AuthoredLive2DMotion } from '../types';
import { createAuthoredMotionRuntime } from './live2dAuthoredMotionRuntime';
import { addLive2DParameterMetadata } from './live2dMotionMetadata';
import { buildLive2DPerformanceMix, type Live2DAction } from './live2dModelStore';
import { createBuiltinSullyLive2DConfig } from './builtinSullyLive2D';
import { installLive2DIdlePolicy } from './live2dActionPolicy';

const motion = (id: string, end: number): AuthoredLive2DMotion => ({
  Version: 3,
  Meta: { Duration: 1, Fps: 30, Loop: false, AreBeziersRestricted: true, FadeInTime: .1, FadeOutTime: .1, CurveCount: 1, TotalSegmentCount: 1, TotalPointCount: 2, UserDataCount: 0, TotalUserDataSize: 0 },
  Curves: [{ Target: 'Parameter', Id: id, Segments: [0, 0, 0, 1, end] }],
});
const action = (id: string, parameter: string, end = 1): Live2DAction => ({
  id, name: id, file: '', kind: 'motion', source: 'custom', permission: 'ai', tags: [], authoredMotion: motion(parameter, end),
});
const channel = () => ({ state: { isActive: vi.fn(() => false) }, stopAllMotions: vi.fn() });
const makeManager = () => ({
  ...channel(), definitions: { Idle: [{ File: 'idle.json' }] }, motionGroups: {},
  createMotion: vi.fn((_data: ArrayBuffer, _group: string, _definition: { File: string }) => ({ release: vi.fn() })),
});

describe('custom Cubism timelines', () => {
  it('reuses native motions, isolates filtered parallel playback, and invalidates only edited or removed actions', () => {
    const manager = makeManager(), parallel = channel();
    const runtime = createAuthoredMotionRuntime({ motionManager: manager, parallelMotionManager: [parallel] });
    const first = action('first', 'ParamA'), second = action('second', 'ParamB');
    const main = runtime.locate(first)!, layer = runtime.locate(first, ['ParamA'])!, other = runtime.locate(second)!;
    expect(main.group).not.toBe(layer.group);
    runtime.sync([structuredClone(first), second]);
    expect(runtime.locate(first)).toEqual(main);
    expect(runtime.locate(first, ['ParamA'])).toEqual(layer);
    expect(manager.createMotion).toHaveBeenCalledTimes(3);
    expect(JSON.parse(new TextDecoder().decode(manager.createMotion.mock.calls[0][0]))).toEqual(first.authoredMotion);
    const revised = action('first', 'ParamA', .5);
    parallel.state.isActive.mockImplementation((group?: string) => group === layer.group);
    runtime.sync([revised, second]);
    expect(parallel.stopAllMotions).toHaveBeenCalledOnce();
    expect(manager.stopAllMotions).not.toHaveBeenCalled();
    expect(runtime.locate(second)).toEqual(other);
    expect(runtime.locate(revised)).not.toEqual(main);
    runtime.sync([second]);
    expect(Object.keys(manager.motionGroups)).toEqual([other.group]);
    runtime.dispose();
    expect(manager.definitions).toEqual({ Idle: [{ File: 'idle.json' }] });
    for (const compiled of manager.createMotion.mock.results) expect(compiled.value.release).toHaveBeenCalledOnce();
  });

  it('refuses incorrect metadata before the SDK can allocate its vectors', () => {
    const manager = makeManager(), runtime = createAuthoredMotionRuntime({ motionManager: manager });
    const invalid = action('bad', 'ParamA');
    invalid.authoredMotion!.Meta.TotalPointCount = 80_000_000;
    expect(() => runtime.locate(invalid)).toThrow('时间轴数据无效');
    expect(manager.createMotion).not.toHaveBeenCalled();
  });

  it('schedules allowed authored loops alongside file Idle motions and excludes one-shots, manual, blocked and wardrobe', async () => {
    const authored = action('loop', 'ParamBodyAngleZ');
    authored.authoredMotion!.Meta.Loop = true;
    const file: Live2DAction = { id: 'file', name: 'file', file: 'idle.json', kind: 'motion', group: 'Idle', index: 2, permission: 'ai', tags: [] };
    const config = { ...createBuiltinSullyLive2DConfig(), actions: [action('once', 'A'), authored, file] };
    const manager = { ...channel(), startRandomMotion: vi.fn(), startMotion: vi.fn().mockResolvedValue(true) };
    const locate = vi.fn(() => ({ group: 'native-loop', index: 0 }));
    installLive2DIdlePolicy(manager, () => config, () => 0, locate);
    expect(await manager.startRandomMotion('__sully_permission_idle__', 1)).toBe(true);
    expect(manager.startMotion).toHaveBeenLastCalledWith('native-loop', 0, 1, { loop: true });
    for (const policy of [{ permission: 'blocked' }, { permission: 'manual' }, { permission: 'ai', wardrobe: true }]) {
      Object.assign(authored, policy);
      await manager.startRandomMotion('__sully_permission_idle__', 1);
      expect(manager.startMotion).toHaveBeenLastCalledWith('Idle', 2, 1, undefined);
    }
    expect(locate).toHaveBeenCalledTimes(1);
  });

  it('selects disjoint authored tracks for actual direction, respecting wardrobe and permission', () => {
    const a = action('nod', 'ParamA'), b = action('brow', 'ParamB');
    const config = { ...createBuiltinSullyLive2DConfig(), actions: [a, b] };
    const select = () => buildLive2DPerformanceMix(config, { modelActions: ['nod', 'brow'] }).motions.map(row => row.id);
    expect(select()).toEqual(['nod', 'brow']);
    b.parameterIds = ['stale']; b.authoredMotion = motion('ParamA', .4);
    expect(select()).toEqual(['nod']);
    a.wardrobe = true;
    expect(select()).toEqual(['brow']);
    b.permission = 'blocked';
    expect(select()).toEqual([]);
  });

  it('reports names, model groups and physics participation while keeping unavailable sources unknown', () => {
    const rows = ['in', 'out', 'plain'].map(id => ({ id, min: -1, defaultValue: 0, max: 1 }));
    const groups = [{ Target: 'Parameter', Name: 'EyeBlink', Ids: ['in'] }];
    const cdi = { Parameters: [{ Id: 'in', Name: '  眼睑  ' }] };
    const physics = { PhysicsSettings: [{ Input: [{ Source: { Target: 'Parameter', Id: 'in' } }], Output: [{ Destination: { Target: 'Parameter', Id: 'out' } }] }] };
    const parsed = addLive2DParameterMetadata(rows, groups, cdi, physics);
    expect(parsed[0]).toMatchObject({ name: '眼睑', automatic: ['EyeBlink'], physicsInput: true, physicsOutput: false });
    expect(parsed[1]).toMatchObject({ automatic: [], physicsInput: false, physicsOutput: true });
    expect(parsed[2]).toMatchObject({ automatic: [], physicsInput: false, physicsOutput: false });
    expect(addLive2DParameterMetadata(rows, groups)[0]).not.toHaveProperty('physicsOutput');
    expect(addLive2DParameterMetadata(rows, groups, {}, { PhysicsSettings: [] })[0]).toMatchObject({ physicsInput: false, physicsOutput: false });
    expect(addLive2DParameterMetadata(rows, groups, {}, { PhysicsSettings: [{}] })[0]).not.toHaveProperty('physicsInput');
  });
});
