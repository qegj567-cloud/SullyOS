import type { CharacterProfile } from '../types';

export function countAuthoredLive2DMotions(config: CharacterProfile['videoAvatar']): number {
  if (config?.format !== 'live2d' || !Array.isArray(config.actions)) return 0;
  return config.actions.filter(action => action?.kind === 'motion' && action.authoredMotion?.Version === 3).length;
}

export interface Live2DParameterInfo {
  id: string;
  min: number;
  max: number;
  defaultValue: number;
  name?: string;
  physicsInput?: boolean;
  physicsOutput?: boolean;
  automatic?: string[];
}

export function addLive2DParameterMetadata(parameters: Live2DParameterInfo[], modelGroups: unknown, display?: any, physics?: any) {
  const names = new Map<string, string>();
  for (const p of Array.isArray(display?.Parameters) ? display.Parameters : []) {
    if (typeof p?.Id === 'string' && typeof p.Name === 'string' && p.Name.trim()) names.set(p.Id, p.Name.trim());
  }
  const automatic = new Map<string, Set<string>>();
  const groupsKnown = modelGroups === undefined || Array.isArray(modelGroups);
  for (const group of Array.isArray(modelGroups) ? modelGroups : []) {
    if (group?.Target !== 'Parameter' || !['LipSync', 'EyeBlink'].includes(group.Name) || !Array.isArray(group.Ids)) continue;
    for (const id of group.Ids) {
      if (!automatic.has(id)) automatic.set(id, new Set());
      automatic.get(id)!.add(group.Name);
    }
  }
  const inputs = new Set<string>(), outputs = new Set<string>();
  const settings = physics?.PhysicsSettings;
  // A failed metadata read leaves membership unknown. An empty settings list confirms no drivers.
  const physicsKnown = Array.isArray(settings) && settings.every(setting =>
    Array.isArray(setting?.Input) && Array.isArray(setting.Output)
    && setting.Input.every((row: any) => typeof row?.Source?.Id === 'string')
    && setting.Output.every((row: any) => typeof row?.Destination?.Id === 'string'));
  if (physicsKnown) {
    for (const { Input, Output } of settings) {
      for (const { Source } of Input) if (Source.Target === 'Parameter') inputs.add(Source.Id);
      for (const { Destination } of Output) if (Destination.Target === 'Parameter') outputs.add(Destination.Id);
    }
  }
  return parameters.map(p => ({
    ...p,
    ...(names.has(p.id) ? { name: names.get(p.id) } : {}),
    ...(physicsKnown ? { physicsInput: inputs.has(p.id), physicsOutput: outputs.has(p.id) } : {}),
    ...(groupsKnown ? { automatic: [...(automatic.get(p.id) || [])] } : {}),
  }));
}

export async function readLive2DParameterFile(url: string | undefined, signal: AbortSignal): Promise<unknown> {
  if (!url) return undefined;
  try {
    const response = await fetch(url, { signal });
    return response.ok ? await response.json() : undefined;
  } catch { return undefined; }
}
