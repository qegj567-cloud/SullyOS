import { describe, it, expect } from 'vitest';
import { openBackupZip } from './backupZipReader';
import { DB, openSpaceDB } from './db';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';
import { commitSpaceRows } from './userSpaceData';
import { createSpaceStorage, rawSpaceStorage, saveUserSpaces } from './userSpaces';
import type { APIConfig } from '../types';

describe('第三方 TTS 与语速设置的真实 ZIP 备份往返', () => {
  it.each([['text_only', 'current'], ['full', 'all']] as const)('%s / %s 恢复角色音色、合成型号、语速和全局配置', async (mode, scope) => {
    saveUserSpaces([{ id: 'default', name: '测试用户' }]);
    const db = await openSpaceDB('default');
    const view = createSpaceStorage(rawSpaceStorage!, 'default');
    const char = {
      id: 'test-fish-char',
      name: '测试角色',
      voiceProfile: {
        provider: 'minimax',
        voiceId: 'mm-voice-1',          // 旧字段，确认不被影响
        minimaxParamVersion: 'natural-v2',
        fishReferenceId: '7f92f8afb8ec43bf81429cc1c9199cb1',
        fishModel: 's4-pro',
        model: 'speech-9-hd',
        elevenLabsVoiceId: '21m00Tcm4TlvDq8ikWAM',
        speed: 0.85,
      },
    };

    const config: APIConfig = {
      baseUrl: 'https://api.example.com',
      apiKey: 'llm-key',
      model: 'gpt-4o-mini',
      minimaxApiKey: 'mm-key',
      ttsProvider: 'fishaudio',
      fishAudioApiKey: 'fish-key-abc',
      fishAudioModel: 's2.1-pro',
      elevenLabsApiKey: 'eleven-key-abc',
      elevenLabsModel: 'eleven_v3',
      elevenLabsStability: 0.5,
      elevenLabsSimilarityBoost: 0.8,
      elevenLabsStyle: 0.2,
      elevenLabsUseSpeakerBoost: true,
      voicePrompts: { elevenlabs: 'custom eleven prompt' },
    };
    await commitSpaceRows(db, { characters: [char] }, true);
    view.setItem('os_api_config', JSON.stringify(config));
    const zip = await openBackupZip(await exportUserSpaces(mode, scope, undefined, {
      includeBackendConnection: false, includeApiKeys: true,
    }));
    try {
      await commitSpaceRows(db, { characters: [] }, true);
      view.removeItem('os_api_config');
      expect(await DB.getCharacter(char.id)).toBeUndefined();
      expect(view.getItem('os_api_config')).toBeNull();
      await importUserSpaces(zip);
    } finally {
      await zip.close();
    }

    const restored = await DB.getCharacter(char.id);
    expect(restored?.voiceProfile?.fishModel).toBe('s4-pro');
    expect(restored?.voiceProfile?.model).toBe('speech-9-hd');
    expect(restored?.voiceProfile).toMatchObject(char.voiceProfile);
    expect(JSON.parse(view.getItem('os_api_config')!)).toMatchObject(config);
  }, 20000);
});
