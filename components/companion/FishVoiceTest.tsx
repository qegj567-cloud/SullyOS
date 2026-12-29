import React from 'react';
import type { APIConfig, CharacterProfile } from '../../types';
import { canSynthesizeSpeech } from '../../utils/ttsRouter';
import { normalizeFishReferenceId, resolveFishModel } from '../../utils/fishAudioTts';
import { testCompanionVoice } from '../../utils/companion/apiTests';
import { CompanionApiTest, type BeginCompanionTest } from './CompanionApiTest';

/** A real Fish request using this form's credentials, without changing the active engine. */
export function FishVoiceTest({ api, char, begin }: {
  api: APIConfig; char?: CharacterProfile; begin: BeginCompanionTest;
}) {
  const fishApi: APIConfig = { ...api, ttsProvider: 'fishaudio' };
  const reference = normalizeFishReferenceId(char?.voiceProfile?.fishReferenceId);
  const model = resolveFishModel(char, api);
  return <div className="companion-fish-test">
    <p>鱼声模型：{model} · 音色：{reference || '尚未配置 Reference ID'}</p>
    <CompanionApiTest label="测试鱼声并试听" config={{ apiKey: api.fishAudioApiKey, model, reference, charId: char?.id, speed: char?.voiceProfile?.speed }}
      description="使用当前填写的鱼声 Key 和角色音色，发送固定短句并播放；不读旧音频缓存、不保存配置或切换引擎，可能产生少量语音用量。"
      disabled={!char || !canSynthesizeSpeech(char, fishApi)} begin={begin}
      run={(signal, progress) => testCompanionVoice(fishApi, char!, signal, progress)}/>
    {!char ? <p>请先添加角色，再配置鱼声音色。</p> : !reference ? <p>请到「神经链接 → 当前角色 → 设定」填写鱼声 Reference ID。</p>
      : !canSynthesizeSpeech(char, fishApi) && <p>请填写鱼声 API Key 后测试。</p>}
  </div>;
}
