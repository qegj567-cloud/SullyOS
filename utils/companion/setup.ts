import { resolveSttProvider } from '../speechToText';
import { AppID, type APIConfig, type CharacterProfile, type TtsProvider } from '../../types';
import { resolveDialogueApi } from '../characterApi';
import { characterLaunch } from '../characterLaunch';
import { requestSettingsFocus } from '../settingsNavigation';

export type CompanionSetupTarget = 'api' | 'vision' | 'voice' | 'video' | 'stt' | 'character';

export function openCompanionSetupTarget(target: CompanionSetupTarget, charId: string | undefined, openApp: (app: AppID) => void, detail?: string) {
  if (target === 'character') {
    if (charId) characterLaunch.request({ charId, detailTab: 'identity' });
    openApp(AppID.Character);
  } else {
    requestSettingsFocus(target, detail);
    openApp(AppID.Settings);
  }
}

/** Field readiness only. Opening the guide must never send test/billable requests. */
export function companionSpeechProvider(api: APIConfig) {
  const choice = api.companionSttProvider;
  if (choice && choice !== 'settings') return choice;
  return (choice === 'settings' ? undefined : api.companionStt?.provider) ?? resolveSttProvider(api) ?? 'browser';
}

export function companionDialogueReady(api: APIConfig, char?: CharacterProfile) {
  const selected = resolveDialogueApi(api, char, api.companionDialogueApi);
  return !!selected.baseUrl?.trim() && !!selected.model?.trim();
}

export const COMPANION_VOICE_GUIDES: Record<TtsProvider, { name: string }> = {
  elevenlabs: { name: 'ElevenLabs' },
  minimax: { name: 'MiniMax' },
  fishaudio: { name: 'Fish Audio' },
};
