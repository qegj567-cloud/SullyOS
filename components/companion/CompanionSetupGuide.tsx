import React, { useRef, useState } from 'react';
import type { APIConfig, CharacterProfile, TtsProvider } from '../../types';
import { resolveDialogueApi } from '../../utils/characterApi';
import { isVisionApiReady } from '../../utils/visionApi';
import { resolveTtsProvider } from '../../utils/ttsProvider';
import { canSynthesizeSpeech } from '../../utils/ttsRouter';
import { normalizeApiCredential } from '../../utils/apiConfigNormalize';
import { COMPANION_VOICE_GUIDES, companionDialogueReady, type CompanionSetupTarget } from '../../utils/companion/setup';
import type { CompanionImageMode } from '../../utils/companion/vision';
import { testCompanionImage, testCompanionStt, testCompanionVoice } from '../../utils/companion/apiTests';
import { DoubaoSpeechSettings, useDoubaoSpeechDraft } from '../settings/DoubaoSpeechSettings';
import { CompanionVideoSettings } from './CompanionVideoSettings';
import { FishVoiceTest } from './FishVoiceTest';
import { CompanionApiTest } from './CompanionApiTest';

export type CompanionService = 'video' | 'stt' | 'voice';
export const serviceTitles = { video: '视频理解', stt: '语音识别', voice: '角色语音' } as const;
const voiceKeyFields = { minimax: 'minimaxApiKey', fishaudio: 'fishAudioApiKey', elevenlabs: 'elevenLabsApiKey' } as const;

export function CompanionSetupGuide({ service, char, api, canListen, navigate, save, imageMode, changeImageMode, beforeTest }: {
  service: CompanionService; char?: CharacterProfile; api: APIConfig; canListen: boolean;
  navigate(target: CompanionSetupTarget): void; save(config: Partial<APIConfig>): void; beforeTest(): void;
  imageMode: CompanionImageMode; changeImageMode(mode: CompanionImageMode): void;
}) {
  const running = useRef<() => void>();
  const begin = (cancel: () => void) => { running.current?.(); running.current = cancel; beforeTest(); };
  const speech = useDoubaoSpeechDraft(api.companionStt);
  const [stt, setStt] = useState(api.companionStt?.provider ?? 'doubao');
  const [voice, setVoice] = useState(resolveTtsProvider(api));
  const [key, setKey] = useState('');
  const [notice, setNotice] = useState('');
  const selectedApi = resolveDialogueApi(api, char);
  if (service === 'video') return <div className="companion-service-form">
    <CompanionVideoSettings api={api} saveVideoApi={companionVideoApi => save({ companionVideoApi })} onBeginTest={begin}/>
    <details><summary>给角色补充截图</summary>
      <p>默认只发送视频摘要。本次同行可另选一种方式补充画面细节。</p>
      <label><input type="checkbox" checked={imageMode === 'direct'} onChange={e => changeImageMode(e.target.checked ? 'direct' : 'none')}/> 主对话模型支持图片，随完整回复附图</label>
      <label><input type="checkbox" disabled={!isVisionApiReady(api.visionApi)} checked={imageMode === 'helper'} onChange={e => changeImageMode(e.target.checked ? 'helper' : 'none')}/> 用独立识图 API 转成文字</label>
      <button type="button" className="companion-link" onClick={() => navigate('vision')}>去配置识图 API</button>
      {imageMode === 'direct' && <CompanionApiTest label="测试主模型识图" description="发送白底红圆测试图。" config={selectedApi}
        disabled={!companionDialogueReady(api, char)} begin={begin} run={signal => testCompanionImage(selectedApi, signal, char, true)}/>}
      <CompanionApiTest label="测试独立识图 API" description="使用已保存的识图配置发送测试图。" config={api.visionApi}
        disabled={!api.visionApi?.baseUrl || !api.visionApi.model} begin={begin} run={signal => testCompanionImage(api.visionApi!, signal)}/>
    </details>
  </div>;
  if (service === 'stt') return <div className="companion-service-form">
    <label>识别方式<select value={stt} onChange={e => { setStt(e.target.value as typeof stt); setNotice(''); }}>
      <option value="doubao">豆包流式语音识别</option><option value="browser">浏览器识别</option>
    </select></label>
    {stt === 'doubao' ? <DoubaoSpeechSettings form={speech} beforeTest={beforeTest} save={config => {
      save({ companionStt: config, sttProvider: config.apiKey ? 'doubao' : api.sttProvider === 'doubao' ? 'browser' : api.sttProvider });
      setStt(config.provider);
      if (!config.apiKey) setNotice('已移除豆包 Key');
    }}/> : <>
      <p>{canListen ? '使用当前浏览器的语音识别，无需填写 Key。' : '此浏览器不支持连续识别，可在上方选择豆包。'}</p>
      <button className="companion-primary" type="button" disabled={!canListen} onClick={() => {
        save({ companionStt: { apiKey: '', resourceId: 'volc.seedasr.sauc.duration', ...api.companionStt, provider: 'browser' }, sttProvider: 'browser' }); setNotice('已保存浏览器识别');
      }}>保存并使用浏览器</button>
      <CompanionApiTest label="测试语音识别" description="说一句话并停顿，核对听写结果。" config="browser" disabled={!canListen}
        begin={begin} run={(signal, progress) => testCompanionStt({ provider: 'browser', apiKey: '', resourceId: 'volc.seedasr.sauc.duration' }, signal, progress)}/>
    </>}
    {notice && <p role="status">{notice}</p>}
  </div>;
  const field = voiceKeyFields[voice];
  const patch = { ttsProvider: voice, ...(normalizeApiCredential(key) ? { [field]: normalizeApiCredential(key) } : {}) };
  const draft = { ...api, ...patch };
  const guide = COMPANION_VOICE_GUIDES[voice];
  const keyUrl = voice === 'minimax' && api.minimaxRegion === 'overseas' ? 'https://platform.minimax.io/' : guide.keys;
  return <div className="companion-service-form">
    <label>语音引擎<select value={voice} onChange={e => { setVoice(e.target.value as TtsProvider); setKey(''); setNotice(''); }}>
      {Object.entries(COMPANION_VOICE_GUIDES).map(([id, item]) => <option key={id} value={id}>{item.name}</option>)}
    </select></label>
    <label>{guide.name} API Key<input type="password" autoComplete="off" value={key} onChange={e => setKey(e.target.value)}
      placeholder={api[field] ? '已保存，留空沿用' : '粘贴语音服务的 Key'}/></label>
    <a href={keyUrl} target="_blank" rel="noreferrer">获取语音 Key ↗</a>
    <button type="button" className="companion-primary" onClick={() => { save(patch); setKey(''); setNotice('已保存角色语音设置'); }}>保存角色语音</button>
    {notice && <p role="status">{notice}</p>}
    {voice === 'fishaudio' ? <FishVoiceTest api={draft} characters={char ? [char] : []} begin={begin}/> :
      <CompanionApiTest label="试听角色语音" description="用当前音色合成一句话。" config={{ key: draft[field], voice, charId: char?.id, profile: char?.voiceProfile }}
        disabled={!char || !canSynthesizeSpeech(char, draft)} begin={begin} run={(signal, progress) => testCompanionVoice(draft, char!, signal, progress)}/>}
    <button type="button" className="companion-link" disabled={!char} onClick={() => navigate('character')}>配置当前角色音色</button>
  </div>;
}
