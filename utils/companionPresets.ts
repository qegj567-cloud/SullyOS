import type {
  CharacterProfile,
  CompanionStartupPreset,
  CompanionStartupSettings,
  CompanionTouchPreset,
  CompanionTouchReaction,
  CompanionTouchSettings,
  CompanionTouchZone,
} from '../types';

type TouchSnapshot = Pick<
  CompanionTouchSettings,
  'enabledZones' | 'reactions' | 'voiceLanguage' | 'voiceEnabled' | 'voiceGeneratedCount' | 'generatedAt'
>;

const cloneJson = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export const makePresetId = (kind: 'startup' | 'touch', now: number): string => {
  const random = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2, 12);
  return `companion-${kind}-preset:${now.toString(36)}:${random}`;
};

const presetName = (name: string, fallback: string): string => name.trim().slice(0, 40) || fallback;

export function saveCompanionStartupPreset(
  settings: CompanionTouchSettings,
  startup: CompanionStartupSettings,
  name: string,
  options: { now?: number; id?: string } = {},
): { settings: CompanionTouchSettings; preset: CompanionStartupPreset } {
  const now = options.now ?? Date.now();
  const presets = settings.startupPresets || [];
  const preset: CompanionStartupPreset = {
    id: options.id || makePresetId('startup', now),
    name: presetName(name, `开机演出 ${presets.length + 1}`),
    startup: cloneJson(startup),
    createdAt: now,
    updatedAt: now,
  };
  return {
    preset,
    settings: {
      ...settings,
      startup: cloneJson(startup),
      startupPresets: [...presets, preset],
      activeStartupPresetId: preset.id,
    },
  };
}

export function activateCompanionStartupPreset(
  settings: CompanionTouchSettings,
  presetId: string,
): CompanionTouchSettings {
  const preset = settings.startupPresets?.find(item => item.id === presetId);
  if (!preset) return settings;
  return {
    ...settings,
    startup: cloneJson(preset.startup),
    activeStartupPresetId: preset.id,
  };
}

export function saveCompanionTouchPreset(
  settings: CompanionTouchSettings,
  snapshot: TouchSnapshot,
  name: string,
  options: { now?: number; id?: string } = {},
): { settings: CompanionTouchSettings; preset: CompanionTouchPreset } {
  const now = options.now ?? Date.now();
  const presets = settings.touchPresets || [];
  const preset: CompanionTouchPreset = {
    id: options.id || makePresetId('touch', now),
    name: presetName(name, `触摸反馈 ${presets.length + 1}`),
    enabledZones: [...snapshot.enabledZones],
    reactions: cloneJson(snapshot.reactions),
    voiceLanguage: snapshot.voiceLanguage,
    voiceEnabled: snapshot.voiceEnabled,
    voiceGeneratedCount: snapshot.voiceGeneratedCount,
    generatedAt: snapshot.generatedAt,
    createdAt: now,
    updatedAt: now,
  };
  return {
    preset,
    settings: {
      ...settings,
      ...cloneJson(snapshot),
      touchPresets: [...presets, preset],
      activeTouchPresetId: preset.id,
    },
  };
}

/** 把一条合成好的语音并进触摸预设；此预设正在使用时同步到当前反馈包。预设或台词已不在时返回 null。 */
export function attachCompanionTouchVoice(
  settings: CompanionTouchSettings | undefined,
  presetId: string,
  zone: CompanionTouchZone,
  voiced: CompanionTouchReaction,
): CompanionTouchSettings | null {
  const preset = settings?.touchPresets?.find(item => item.id === presetId);
  if (!settings || !preset?.reactions[zone]?.some(item => item.id === voiced.id)) return null;
  const { voiceAssetId, voiceMimeType, voiceText, voiceLanguage } = voiced;
  const reactions = {
    ...preset.reactions,
    [zone]: preset.reactions[zone]!.map(item => (
      item.id === voiced.id ? { ...item, voiceAssetId, voiceMimeType, voiceText, voiceLanguage } : item
    )),
  };
  const voiceGeneratedCount = Object.values(reactions).flatMap(items => items || []).filter(item => item.voiceAssetId).length;
  const patch = { reactions, voiceGeneratedCount };
  return {
    ...settings,
    ...(settings.activeTouchPresetId === presetId ? patch : {}),
    touchPresets: settings.touchPresets!.map(item => item.id === presetId ? { ...item, ...patch } : item),
  };
}

export function activateCompanionTouchPreset(
  settings: CompanionTouchSettings,
  presetId: string,
): CompanionTouchSettings {
  const preset = settings.touchPresets?.find(item => item.id === presetId);
  if (!preset) return settings;
  return {
    ...settings,
    enabledZones: [...preset.enabledZones],
    reactions: cloneJson(preset.reactions),
    voiceLanguage: preset.voiceLanguage,
    voiceEnabled: preset.voiceEnabled,
    voiceGeneratedCount: preset.voiceGeneratedCount,
    generatedAt: preset.generatedAt,
    activeTouchPresetId: preset.id,
  };
}

export const removeCompanionStartupPreset = (
  settings: CompanionTouchSettings,
  presetId: string,
): CompanionTouchSettings => ({
  ...settings,
  startupPresets: (settings.startupPresets || []).filter(item => item.id !== presetId),
  activeStartupPresetId: settings.activeStartupPresetId === presetId ? undefined : settings.activeStartupPresetId,
});

export const removeCompanionTouchPreset = (
  settings: CompanionTouchSettings,
  presetId: string,
): CompanionTouchSettings => ({
  ...settings,
  touchPresets: (settings.touchPresets || []).filter(item => item.id !== presetId),
  activeTouchPresetId: settings.activeTouchPresetId === presetId ? undefined : settings.activeTouchPresetId,
});

const collectReactionVoiceIds = (
  reactions: Partial<Record<CompanionTouchZone, CompanionTouchReaction[]>> | undefined,
  ids: Set<string>,
) => {
  Object.values(reactions || {}).forEach(items => items?.forEach(item => {
    if (item.voiceAssetId) ids.add(item.voiceAssetId);
  }));
};

export function collectCompanionVoiceAssetIds(settings?: CompanionTouchSettings | null): Set<string> {
  const ids = new Set<string>();
  if (!settings) return ids;
  if (settings.startup?.voiceAssetId) ids.add(settings.startup.voiceAssetId);
  collectReactionVoiceIds(settings.reactions, ids);
  settings.startupPresets?.forEach(preset => {
    if (preset.startup.voiceAssetId) ids.add(preset.startup.voiceAssetId);
  });
  settings.touchPresets?.forEach(preset => collectReactionVoiceIds(preset.reactions, ids));
  return ids;
}

export const collectCharacterCompanionVoiceAssetIds = (characters: CharacterProfile[]): Set<string> => {
  const ids = new Set<string>();
  characters.forEach(character => {
    collectCompanionVoiceAssetIds(character.companionTouchSettings).forEach(id => ids.add(id));
  });
  return ids;
};

/** Apply only to the new role copy. Saved presets have their own playback metadata. */
export function omitMissingCompanionRecordings(character: CharacterProfile, missing: Set<string>): string[] {
  const settings = character.companionTouchSettings;
  if (!settings || !missing.size) return [];
  const locations: string[] = [];
  function cleanStartup(startup: CompanionStartupSettings | undefined, label: string) {
    if (!startup?.voiceAssetId || !missing.has(startup.voiceAssetId)) return;
    locations.push(label);
    delete startup.voiceAssetId;
    delete startup.voiceText;
    delete startup.voiceMimeType;
    delete startup.voiceGeneratedAt;
    delete startup.voiceGeneratedLanguage;
  }
  function cleanTouch(pack: Pick<CompanionTouchSettings, 'reactions' | 'voiceGeneratedCount'>, label: string) {
    let lost = 0, kept = 0;
    for (const lines of Object.values(pack.reactions || {})) {
      for (const line of lines || []) {
        if (!line.voiceAssetId) continue;
        if (!missing.has(line.voiceAssetId)) { kept++; continue; }
        lost++;
        delete line.voiceAssetId;
        delete line.voiceText;
        delete line.voiceMimeType;
        delete line.voiceLanguage;
      }
    }
    if (lost) {
      pack.voiceGeneratedCount = kept;
      locations.push(`${label}（${lost} 条）`);
    }
  }
  cleanStartup(settings.startup, '当前开场');
  cleanTouch(settings, '当前触摸反馈');
  for (const preset of settings.startupPresets || []) cleanStartup(preset.startup, `开场预设「${preset.name}」`);
  for (const preset of settings.touchPresets || []) cleanTouch(preset, `触摸预设「${preset.name}」`);
  return locations;
}
