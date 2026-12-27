import type { APIConfig, MusicProvider, RecordingProvider } from '../types';
import { isOfficialMiniMaxDomain, normalizeApiKey } from './minimaxApiKey';
import { resolveGlobalMainApi } from './apiSlots';

export function resolveMusicKey(config: APIConfig): string {
  const dedicated = normalizeApiKey(config.minimaxApiKey || '');
  if (dedicated) return dedicated;
  const main = resolveGlobalMainApi(config);
  return isOfficialMiniMaxDomain(main.baseUrl) ? normalizeApiKey(main.apiKey || '') : '';
}

// 有凭据只代表可以发起请求。能否出歌由相应平台决定。
export function recordingAvailability(config: APIConfig): Record<RecordingProvider, boolean> {
  return {
    'minimax-paid': !!resolveMusicKey(config),
    'ace-step': !!config.aceStepApiKey?.trim(),
  };
}

// 免费旧作、缺凭据和来自旧备份的未知值，都要重新明确选择付费服务。
export function selectedRecordingProvider(
  requested: MusicProvider | null | undefined,
  available: Record<RecordingProvider, boolean>,
): RecordingProvider | null {
  return (requested === 'minimax-paid' || requested === 'ace-step') && available[requested] ? requested : null;
}
