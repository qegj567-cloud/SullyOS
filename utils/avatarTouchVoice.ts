import type {
  APIConfig,
  CharacterProfile,
  CompanionStartupSettings,
  CompanionTouchReaction,
} from '../types';
import { synthesizeSpeechDetailed } from './ttsRouter';
import type { AvatarTouchReactionPack, AvatarTouchZone } from './avatarTouch';
import {
  getCompanionVoiceBlob,
  makeCompanionVoiceAssetId,
  saveCompanionVoiceBlob,
} from './companionVoiceAssets';

export interface AvatarTouchVoiceGenerationResult {
  generated: number;
  total: number;
  failures: Array<{ zone: AvatarTouchZone; reactionId: string; message: string }>;
}

const VOICE_CONCURRENCY = 2;

export const generateCompanionStartupVoice = async (options: {
  text: string;
  voiceLanguage?: string;
  performance: CompanionStartupSettings['performance'];
  character: CharacterProfile;
  apiConfig: APIConfig;
}): Promise<Pick<CompanionStartupSettings, 'voiceAssetId' | 'voiceMimeType' | 'voiceText' | 'voiceGeneratedAt' | 'voiceGeneratedLanguage'>> => {
  let playableUrl = '';
  try {
    const result = await synthesizeSpeechDetailed(
      options.text,
      options.character,
      options.apiConfig,
      { emotion: options.performance?.emotion, languageBoost: options.voiceLanguage || undefined },
    );
    playableUrl = result.url;
    if (!result.blob) throw new Error('语音服务未返回可持久保存的音频');
    // 每次生成独占一个资产 ID；否则新语音会覆盖旧预设正在引用的 Blob。
    const assetId = makeCompanionVoiceAssetId('startup', options.character.id);
    await saveCompanionVoiceBlob(assetId, result.blob);
    return {
      voiceAssetId: assetId,
      voiceMimeType: result.blob.type || 'audio/mpeg',
      voiceText: options.text,
      voiceGeneratedLanguage: options.voiceLanguage || '',
      voiceGeneratedAt: Date.now(),
    };
  } finally {
    if (playableUrl.startsWith('blob:')) URL.revokeObjectURL(playableUrl);
  }
};

export const generateAvatarTouchVoicePack = async (options: {
  reactions: AvatarTouchReactionPack;
  character: CharacterProfile;
  apiConfig: APIConfig;
  voiceLanguage?: string;
  onProgress?: (completed: number, total: number) => void;
  /** 每存好一条语音就回调一次，供调用方立即登记引用，中途离开不丢已合成的部分。 */
  onVoice?: (zone: AvatarTouchZone, reaction: CompanionTouchReaction) => void;
  /** 停止后不再开始下一条；已经发出的那条合成完照常保存。 */
  signal?: AbortSignal;
}): Promise<AvatarTouchVoiceGenerationResult> => {
  const packAssetId = makeCompanionVoiceAssetId('touch', options.character.id);
  const tasks: Array<{
    zone: AvatarTouchZone;
    index: number;
    reaction: CompanionTouchReaction;
  }> = [];

  (Object.entries(options.reactions) as Array<[AvatarTouchZone, CompanionTouchReaction[] | undefined]>)
    .forEach(([zone, items]) => {
      items?.forEach((reaction, index) => {
        tasks.push({ zone, index, reaction: { ...reaction } });
      });
    });

  let cursor = 0;
  let completed = 0;
  let generated = 0;
  const failures: AvatarTouchVoiceGenerationResult['failures'] = [];
  const runWorker = async () => {
    while (cursor < tasks.length && !options.signal?.aborted) {
      const task = tasks[cursor++];
      let playableUrl = '';
      try {
        const spokenText = task.reaction.translation || task.reaction.text;
        const result = await synthesizeSpeechDetailed(
          spokenText,
          options.character,
          options.apiConfig,
          { emotion: task.reaction.performance?.emotion, languageBoost: options.voiceLanguage || undefined },
        );
        playableUrl = result.url;
        if (!result.blob) throw new Error('语音服务未返回可持久保存的音频');
        const assetId = `${packAssetId}:${task.zone}:${task.index}`;
        await saveCompanionVoiceBlob(assetId, result.blob);
        task.reaction.voiceAssetId = assetId;
        task.reaction.voiceMimeType = result.blob.type || 'audio/mpeg';
        task.reaction.voiceText = spokenText;
        task.reaction.voiceLanguage = options.voiceLanguage || '';
        generated += 1;
        options.onVoice?.(task.zone, { ...task.reaction });
      } catch (error) {
        failures.push({
          zone: task.zone,
          reactionId: task.reaction.id,
          message: error instanceof Error ? error.message : String(error),
        });
      } finally {
        if (playableUrl.startsWith('blob:')) URL.revokeObjectURL(playableUrl);
        completed += 1;
        options.onProgress?.(completed, tasks.length);
      }
    }
  };

  await Promise.all(Array.from(
    { length: Math.min(VOICE_CONCURRENCY, Math.max(1, tasks.length)) },
    () => runWorker(),
  ));

  return {
    generated,
    total: tasks.length,
    failures,
  };
};

export const createAvatarTouchVoiceUrl = async (
  reaction: Pick<CompanionTouchReaction, 'voiceAssetId'>,
): Promise<string | null> => {
  if (!reaction.voiceAssetId) return null;
  const blob = await getCompanionVoiceBlob(reaction.voiceAssetId);
  return blob ? URL.createObjectURL(blob) : null;
};
