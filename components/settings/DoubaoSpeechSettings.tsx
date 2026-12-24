import { ApiSecretInput } from './ApiInput';
import React, { useState } from 'react';
import type { CompanionSttConfig } from '../../types';
import { normalizeApiCredential } from '../../utils/apiConfigNormalize';
import { testCompanionStt } from '../../utils/companion/apiTests';
import { CompanionApiTest } from '../companion/CompanionApiTest';
import { FIELD_CLASS, FIELD_LABEL_CLASS } from '../os/fieldStyles';
import Checkbox from '../os/Checkbox';
import SegmentedControl from '../os/SegmentedControl';
import { MODAL_DANGER_BUTTON_CLASS, MODAL_PRIMARY_BUTTON_CLASS } from '../os/Modal';
import { ArrowUpRight } from '@phosphor-icons/react';

/** Keep credential drafts in the parent settings form so every save path sees the same values. */
export function useDoubaoSpeechDraft(config?: CompanionSttConfig) {
  const [key, setKey] = useState('');
  const [clear, setClear] = useState(false);
  const [spec, setSpec] = useState<CompanionSttConfig['resourceId']>();
  const reset = () => { setKey(''); setClear(false); setSpec(undefined); };
  React.useEffect(reset, [config?.apiKey, config?.resourceId]);
  const resourceId = spec ?? config?.resourceId ?? 'volc.seedasr.sauc.duration';
  const apiKey = normalizeApiCredential(key) || (clear ? '' : config?.apiKey ?? '');
  const savedMode = apiKey ? config?.provider ?? 'browser' : 'browser';
  const configDraft: CompanionSttConfig = { provider: savedMode, resourceId, apiKey };
  return { key, setKey, clear, setClear, resourceId, setSpec, reset, configDraft,
    edited: Boolean(key || clear || spec), hasSavedKey: Boolean(config?.apiKey) };
}

export function DoubaoSpeechSettings({ form, save, beforeTest }: {
  form: ReturnType<typeof useDoubaoSpeechDraft>;
  save(config: CompanionSttConfig): void;
  beforeTest?(): void;
}) {
  const { key, setKey, clear, setClear, resourceId, setSpec, configDraft } = form;
  const draft: CompanionSttConfig = { ...configDraft, provider: 'doubao' };
  const apiKey = draft.apiKey;
  const [message, setMessage] = useState('');
  return <div className="space-y-3">
    <div>
      <span className={FIELD_LABEL_CLASS}>豆包语音 API Key</span>
      <ApiSecretInput aria-label="豆包语音 API Key" className={`${FIELD_CLASS} font-mono`} value={key} onApply={next => setKey(next)}
        placeholder={form.hasSavedKey ? '已保存，留空沿用' : '填写豆包语音控制台的 Key'}/>
      <div className="mt-1.5 mx-1 flex flex-wrap gap-4">
        <ExternalLink href="https://console.volcengine.com/speech/new/overview">开通豆包语音</ExternalLink>
        <ExternalLink href="https://console.volcengine.com/speech/new/setting/apikeys?projectName=default">获取语音 Key</ExternalLink>
      </div>
    </div>
    {form.hasSavedKey && <Checkbox checked={clear} onChange={setClear} label="移除已保存的 Key" className="text-sm text-slate-700"/>}
    <div>
      <span className={FIELD_LABEL_CLASS}>服务规格</span>
      <SegmentedControl aria-label="豆包识别服务规格" value={resourceId} onChange={setSpec}
        options={[{ value: 'volc.seedasr.sauc.duration', label: '小时版' }, { value: 'volc.seedasr.sauc.concurrent', label: '并发版' }]}/>
    </div>
    <p className="mx-1 text-xs leading-relaxed text-slate-500">开始识别后，麦克风音频和语音 Key 经应用语音代理发送至豆包。Key 保存在本机并随系统配置备份。</p>
    <CompanionApiTest look="system" label="测试豆包语音识别" description="说一句话并停顿，显示识别文字后自动停止。测试使用当前填写的 Key。" config={draft}
      disabled={!apiKey} begin={() => beforeTest?.()} run={(signal, progress) => testCompanionStt(draft, signal, progress)}/>
    <button type="button" className={clear && !apiKey ? MODAL_DANGER_BUTTON_CLASS : MODAL_PRIMARY_BUTTON_CLASS} disabled={!apiKey && !clear}
      onClick={() => { save({ ...draft, provider: apiKey ? 'doubao' : 'browser' }); form.reset(); setMessage(apiKey ? '已保存，同行和电话共用此语音设置。' : '已移除语音 Key'); }}>
      {clear && !apiKey ? '确认移除豆包 Key' : '保存并使用豆包'}</button>
    {message && <p role="status" className="mx-1 text-xs text-emerald-700">{message}</p>}
  </div>;
}

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer" className="relative before:absolute before:-inset-x-2 before:-top-1.5 before:-bottom-3.5 before:content-[''] inline-flex items-center gap-0.5 text-xs font-semibold text-primary-text">{children}<ArrowUpRight size={12} aria-hidden="true"/></a>;
}
