import React, { useRef } from 'react';
import type { APIConfig, CharacterProfile, TtsProvider } from '../../types';
import { resolveDialogueApi } from '../../utils/characterApi';
import { isVisionApiReady } from '../../utils/visionApi';
import { resolveTtsProvider } from '../../utils/ttsProvider';
import { canSynthesizeSpeech } from '../../utils/ttsRouter';
import { readStoredPresets, slotFromPreset } from '../../utils/apiSlots';
import { STT_PROVIDER_OPTIONS, isSttProviderConfigured } from '../../utils/speechToText';
import { COMPANION_VOICE_GUIDES, companionDialogueReady, companionSpeechProvider, type CompanionSetupTarget } from '../../utils/companion/setup';
import { COMPANION_VIDEO_PROVIDERS, domesticMiniMaxVideoKey, isOfficialCompanionMiniMax, resolveCompanionVideoApi, selectedVideoProvider, videoNeedsOwnEndpoint, videoProfile, type CompanionVideoProvider } from '../../utils/companion/videoProviders';
import type { CompanionImageMode } from '../../utils/companion/vision';
import { BROWSER_STT_LABEL } from '../../utils/companion/listening';
import { testCompanionDialogue, testCompanionVideo, testMiniMaxReferenceVideo, testCompanionImage, testCompanionStt, testCompanionVoice } from '../../utils/companion/apiTests';
import { FishVoiceTest } from './FishVoiceTest';
import { CompanionApiTest } from './CompanionApiTest';

export type CompanionService = 'dialogue' | 'video' | 'stt' | 'voice';
export const serviceTitles = { dialogue: '对话模型', video: '视频理解', stt: '语音识别', voice: '角色语音' } as const;
const voiceKeyFields = { minimax: 'minimaxApiKey', fishaudio: 'fishAudioApiKey', elevenlabs: 'elevenLabsApiKey' } as const;

export function CompanionSetupGuide({ service, char, api, canListen, navigate, save, imageMode, changeImageMode, beforeTest }: {
  service: CompanionService; char?: CharacterProfile; api: APIConfig; canListen: boolean;
  navigate(target: CompanionSetupTarget, provider?: string): void; save(config: Partial<APIConfig>): void; beforeTest(): void;
  imageMode: CompanionImageMode; changeImageMode(mode: CompanionImageMode): void;
}) {
  const running = useRef<() => void>();
  const begin = (cancel: () => void) => { running.current?.(); running.current = cancel; beforeTest(); };
  const selectedApi = resolveDialogueApi(api, char, api.companionDialogueApi);
  const choice = (id: string, name: string, active: boolean, choose: () => void, detail?: string) =>
    <button type="button" className="companion-service-choice" key={id} aria-pressed={active} onClick={choose}>
      <span>{name}</span>{detail && <small>{detail}</small>}<b aria-hidden="true">{active ? '✓' : '›'}</b>
    </button>;
  if (service === 'dialogue') {
    const presets = readStoredPresets();
    return <div className="companion-service-form">
      {choice('default', '沿用聊天模型', !api.companionDialogueApi, () => save({ companionDialogueApi: undefined }), resolveDialogueApi(api, char).model)}
      {presets.map(p => choice(p.id, p.name, api.companionDialogueApi?.presetId === p.id, () => save({ companionDialogueApi: slotFromPreset(p) }), p.config.model))}
      <button className="companion-link" onClick={() => navigate('api')}>管理对话 API 预设 ↗</button>
      <CompanionApiTest label="测试对话模型" description={selectedApi.model} config={selectedApi} begin={begin} disabled={!companionDialogueReady(api, char)} run={signal => testCompanionDialogue(api, char, signal)}/>
    </div>;
  }
  if (service === 'video') {
    const provider = selectedVideoProvider(api);
    const resolve = (id: CompanionVideoProvider) => resolveCompanionVideoApi(videoProfile(api, id), domesticMiniMaxVideoKey(api), api.minimaxRegion === 'overseas' ? api.minimaxApiKey : '');
    const selected = resolve(provider);
    const ready = (id: CompanionVideoProvider) => {
      const video = resolve(id);
      return !!video?.baseUrl && !!video.model && !videoNeedsOwnEndpoint(video.baseUrl) && (id === 'custom' || !!video.apiKey);
    };
    return <div className="companion-service-form">
      {(Object.keys(COMPANION_VIDEO_PROVIDERS) as CompanionVideoProvider[]).filter(id => id !== 'zhipu' || provider === id).map(id =>
        choice(id, COMPANION_VIDEO_PROVIDERS[id].name, id === provider, () => ready(id) ? save({ companionVideoProvider: id }) : navigate('video', id), ready(id) ? undefined : '前往设置'))
      }
      <p><strong>方舟 Agent Plan 套餐需要自配跨域接口。</strong>购买前请确认你能提供转发地址。</p>
      <button className="companion-link" onClick={() => navigate('video', provider)}>配置视频理解 ↗</button>
      {ready(provider) && selected && <CompanionApiTest label="测试视频 API" description="发送图形样片，核对画面内容。" config={selected} begin={begin}
        run={(signal, progress) => isOfficialCompanionMiniMax(selected) ? testMiniMaxReferenceVideo(selected, signal, progress) : testCompanionVideo(selected, signal, progress)}/>}
    <details><summary>给角色补充截图</summary>
      <p>默认只发送视频摘要。本次同行可另选一种方式补充画面细节。</p>
      <label><input type="checkbox" checked={imageMode === 'direct'} onChange={e => changeImageMode(e.target.checked ? 'direct' : 'none')}/> 主对话模型支持图片，随完整回复附图</label>
      <label><input type="checkbox" disabled={!isVisionApiReady(api.visionApi)} checked={imageMode === 'helper'} onChange={e => changeImageMode(e.target.checked ? 'helper' : 'none')}/> 用独立识图 API 转成文字</label>
      <button type="button" className="companion-link" onClick={() => navigate('vision')}>前往配置识图 API</button>
      {imageMode === 'direct' && <CompanionApiTest label="测试主模型识图" description="发送白底红圆测试图。" config={selectedApi}
        disabled={!companionDialogueReady(api, char)} begin={begin} run={signal => testCompanionImage(selectedApi, signal, char, true)}/>}
      <CompanionApiTest label="测试独立识图 API" description="使用已保存的识图配置发送测试图。" config={api.visionApi}
        disabled={!api.visionApi?.baseUrl || !api.visionApi.model} begin={begin} run={signal => testCompanionImage(api.visionApi!, signal)}/>
    </details>
    </div>;
  }
  if (service === 'stt') {
    const active = companionSpeechProvider(api);
    const follow = api.companionSttProvider === 'settings' || (!api.companionSttProvider && !api.companionStt);
    return <div className="companion-service-form">
      {choice('settings', '沿用设置里的听写平台', follow, () => save({ companionSttProvider: 'settings' }))}
      {STT_PROVIDER_OPTIONS.map(opt => {
        const ready = isSttProviderConfigured(opt.id, api);
        return choice(opt.id, opt.label, !follow && active === opt.id, () => ready ? save({ companionSttProvider: opt.id }) : navigate('stt', opt.id),
          ready ? opt.id === 'doubao' ? '连续听' : '点按录音' : '前往设置');
      })}
      {choice('browser', BROWSER_STT_LABEL, !follow && active === 'browser', () => save({ companionSttProvider: 'browser' }), canListen ? '连续听' : '本机不支持')}
      <button className="companion-link" onClick={() => navigate('stt', active)}>配置语音识别 ↗</button>
      {active === 'doubao' && <p>豆包识别出的语气会随该句内容发送给角色。测试时可以看到识别结果。</p>}
      {(active === 'browser' || active === 'doubao') && <CompanionApiTest label="测试语音识别" description="说一句话并停顿，核对转写结果。" config={[active, api.companionStt]}
        disabled={active === 'browser' ? !canListen : !api.companionStt?.apiKey} begin={begin}
        run={(signal, progress) => testCompanionStt({ apiKey: '', resourceId: 'volc.seedasr.sauc.duration', ...api.companionStt, provider: active }, signal, progress)}/>}
    </div>;
  }
  const voice = api.companionTtsProvider ?? resolveTtsProvider(api);
  const draft = { ...api, ttsProvider: voice };
  return <div className="companion-service-form">
    {choice('settings', '沿用设置里的角色语音', !api.companionTtsProvider, () => save({ companionTtsProvider: undefined }), COMPANION_VOICE_GUIDES[resolveTtsProvider(api)].name)}
    {(Object.keys(COMPANION_VOICE_GUIDES) as TtsProvider[]).map(id => {
      const ready = Boolean(api[voiceKeyFields[id]]?.trim());
      return choice(id, COMPANION_VOICE_GUIDES[id].name, id === api.companionTtsProvider, () => ready ? save({ companionTtsProvider: id }) : navigate('voice', id), ready ? undefined : '前往设置');
    })}
    <button className="companion-link" onClick={() => navigate('voice', voice)}>配置语音平台 ↗</button>
    <button className="companion-link" disabled={!char} onClick={() => navigate('character')}>配置当前角色音色 ↗</button>
    {voice === 'fishaudio' ? <FishVoiceTest api={draft} characters={char ? [char] : []} begin={begin}/> :
      <CompanionApiTest label="试听角色语音" description="用当前角色音色合成一句话。" config={draft} disabled={!char || !canSynthesizeSpeech(char, draft)} begin={begin}
        run={(signal, progress) => testCompanionVoice(draft, char!, signal, progress)}/>}
  </div>;
}
