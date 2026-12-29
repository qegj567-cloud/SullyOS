import { describe, expect, it } from 'vitest';
import type { CompanionStartupSettings, CompanionTouchSettings } from '../types';
import {
  activateCompanionStartupPreset,
  activateCompanionTouchPreset,
  attachCompanionTouchVoice,
  collectCompanionVoiceAssetIds,
  removeCompanionTouchPreset,
  saveCompanionStartupPreset,
  saveCompanionTouchPreset,
} from './companionPresets';

const emptySettings = (): CompanionTouchSettings => ({ enabledZones: ['head'], reactions: {} });

const performance = (emotion: 'happy' | 'neutral', gesture: 'wave' | 'idle') => ({
  emotion,
  gesture,
  camera: 'medium' as const,
  gaze: 'viewer' as const,
  intensity: 0.7,
});

const startup = (line: string, voiceAssetId: string): CompanionStartupSettings => ({
  enabled: true,
  line,
  performance: performance('happy', 'wave'),
  voiceAssetId,
});

describe('Live2D companion presets', () => {
  it('creates independent startup presets and restores the selected old preset', () => {
    const first = saveCompanionStartupPreset(emptySettings(), startup('早上好', 'companion-startup-voice:first'), '清晨', {
      now: 10,
      id: 'startup-a',
    });
    const second = saveCompanionStartupPreset(first.settings, startup('欢迎回来', 'companion-startup-voice:second'), '回家', {
      now: 20,
      id: 'startup-b',
    });

    expect(second.settings.startupPresets?.map(item => item.name)).toEqual(['清晨', '回家']);
    expect(second.settings.startupPresets?.[0].startup.voiceAssetId).toBe('companion-startup-voice:first');
    expect(second.settings.startup?.voiceAssetId).toBe('companion-startup-voice:second');

    const selected = activateCompanionStartupPreset(second.settings, 'startup-a');
    expect(selected.activeStartupPresetId).toBe('startup-a');
    expect(selected.startup?.line).toBe('早上好');
    expect(selected.startup?.voiceAssetId).toBe('companion-startup-voice:first');
  });

  it('creates independent touch packs and keeps every referenced Blob id discoverable for backup', () => {
    const first = saveCompanionTouchPreset(emptySettings(), {
      enabledZones: ['head'],
      reactions: { head: [{ id: 'a', text: '嗯？', performance: performance('neutral', 'idle'), voiceAssetId: 'companion-touch-voice:first' }] },
      voiceEnabled: true,
    }, '摸头', { now: 10, id: 'touch-a' });
    const second = saveCompanionTouchPreset(first.settings, {
      enabledZones: ['hand'],
      reactions: { hand: [{ id: 'b', text: '牵住了', performance: performance('happy', 'wave'), voiceAssetId: 'companion-touch-voice:second' }] },
      voiceEnabled: true,
    }, '牵手', { now: 20, id: 'touch-b' });

    expect(second.settings.touchPresets?.map(item => item.name)).toEqual(['摸头', '牵手']);
    const selected = activateCompanionTouchPreset(second.settings, 'touch-a');
    expect(selected.activeTouchPresetId).toBe('touch-a');
    expect(selected.enabledZones).toEqual(['head']);
    expect(selected.reactions.head?.[0].voiceAssetId).toBe('companion-touch-voice:first');
    expect([...collectCompanionVoiceAssetIds(second.settings)].sort()).toEqual([
      'companion-touch-voice:first',
      'companion-touch-voice:second',
    ]);
  });
});

describe('触摸语音逐条并入预设', () => {
  const reactions = { head: [
    { id: 'head-1', text: '嗯？', performance: performance('neutral', 'idle') },
    { id: 'head-2', text: '别闹。', performance: performance('happy', 'wave') },
  ] };
  const voiced = (id: string) => ({ ...reactions.head[0], id, voiceAssetId: `companion-touch-voice:${id}`, voiceText: '嗯？' });
  const saved = () => saveCompanionTouchPreset(emptySettings(), { enabledZones: ['head'], reactions, voiceEnabled: true }, '摸头', { now: 10, id: 'touch-a' }).settings;

  it('只改对应的一条，正在使用的反馈包同步更新', () => {
    const first = attachCompanionTouchVoice(saved(), 'touch-a', 'head', voiced('head-2'))!;
    const both = attachCompanionTouchVoice(first, 'touch-a', 'head', voiced('head-1'))!;
    expect(first.touchPresets![0].reactions.head!.map(item => item.voiceAssetId)).toEqual([undefined, 'companion-touch-voice:head-2']);
    expect(first.reactions.head![1]).toMatchObject({ text: '别闹。', voiceAssetId: 'companion-touch-voice:head-2' });
    for (const pack of [both, both.touchPresets![0]]) expect(pack.reactions.head!.map(item => item.voiceAssetId)).toEqual(['companion-touch-voice:head-1', 'companion-touch-voice:head-2']);
  });

  it('等待期间已换用其他预设：当前反馈包不动，语音仍记在原预设', () => {
    const switched = saveCompanionTouchPreset(saved(), { enabledZones: ['hand'], reactions: {}, voiceEnabled: false }, '牵手', { now: 20, id: 'touch-b' }).settings;
    const next = attachCompanionTouchVoice(switched, 'touch-a', 'head', voiced('head-1'))!;
    expect(next.reactions).toEqual(switched.reactions);
    expect(next.touchPresets![0].reactions.head![0].voiceAssetId).toBe('companion-touch-voice:head-1');
  });

  it('预设已删除时不写回', () => {
    expect(attachCompanionTouchVoice(removeCompanionTouchPreset(saved(), 'touch-a'), 'touch-a', 'head', voiced('head-1'))).toBeNull();
    expect(attachCompanionTouchVoice(undefined, 'touch-a', 'head', voiced('head-1'))).toBeNull();
  });
});
