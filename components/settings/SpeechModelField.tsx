import React, { useEffect, useRef, useState } from 'react';
import type { MinimaxRegion } from '../../types';
import { trackEvent } from '../../utils/analytics';
import { normalizeApiModel } from '../../utils/apiConfigNormalize';
import { ELEVENLABS_MODEL_OPTIONS, fetchElevenLabsModels } from '../../utils/elevenLabsModels';
import {
  FISH_AUDIO_MODEL_IDS, fetchFishAudioModels, getRefreshedFishAudioModels,
  isFishAudioCatalogModel, normalizeFishAudioModelId,
} from '../../utils/fishAudioModels';
import { fetchMiniMaxSpeechModels, MINIMAX_SPEECH_MODEL_IDS } from '../../utils/minimaxSpeechModels';
import { FIELD_CLASS, FIELD_HELP_CLASS, FIELD_LABEL_CLASS } from '../os/fieldStyles';
import SettingsSelect from './SettingsSelect';

type Option = { value: string; label: string; description?: string };
type Props = {
  value: string;
  onChange: (model: string) => void;
} & (
  | { provider: 'fishaudio'; follow?: string }
  | { provider: 'minimax'; region?: MinimaxRegion }
  | { provider: 'elevenlabs'; apiKey: string }
);

const names = { fishaudio: '鱼声', elevenlabs: 'ElevenLabs', minimax: 'MiniMax' };
const fishDescriptions: Record<string, string> = {
  's3-pro-free': '合理使用限额内免费，使用默认语速',
  's3-pro': '付费，支持 S3 表演指引',
  's2.1-pro': '付费，上一代模型',
  's2-pro': '付费，上一代模型',
  'drama-3': '付费，计费标准与 S3 不同',
  s1: '旧版付费模型，可能停用',
};
const fishOption = (value: string): Option => ({
  value, label: value, description: fishDescriptions[value] || '请先核对官方费用和支持的参数',
});
const simpleOption = (value: string): Option => ({ value, label: value });
const builtins = {
  fishaudio: FISH_AUDIO_MODEL_IDS.map(fishOption),
  minimax: MINIMAX_SPEECH_MODEL_IDS.map(simpleOption),
  elevenlabs: ELEVENLABS_MODEL_OPTIONS.map(option => {
    const [label, description] = option.label.split(' —— ');
    return { value: option.value, label, description };
  }),
};

export default function SpeechModelField(props: Props) {
  const { provider, value, onChange } = props;
  const key = provider === 'elevenlabs' ? props.apiKey : undefined;
  const region = provider === 'minimax' ? props.region : undefined;
  const follow = provider === 'fishaudio' ? props.follow : undefined;
  const label = names[provider] + (follow ? '模型 · 此角色' : '模型');
  const [remote, setRemote] = useState<Option[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    setRemote(provider === 'fishaudio' ? getRefreshedFishAudioModels()?.map(fishOption) : undefined);
    setBusy(false);
    setError('');
    setDraft(null);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [provider, key, region]);

  const refresh = async () => {
    if (request.current) return;
    const ctrl = new AbortController();
    request.current = ctrl;
    setBusy(true);
    setError('');
    trackEvent('刷新语音模型', { provider });
    try {
      const next = provider === 'fishaudio' ? (await fetchFishAudioModels(ctrl.signal)).map(fishOption)
        : provider === 'minimax' ? (await fetchMiniMaxSpeechModels(region, ctrl.signal)).map(simpleOption)
        : (await fetchElevenLabsModels(key, ctrl.signal)).map(item => ({ ...item, description: item.value }));
      if (ctrl.signal.aborted) return;
      setRemote(next);
      trackEvent('刷新语音模型结果', { provider, 结果: '成功' });
    } catch (err) {
      if (ctrl.signal.aborted) return;
      setError(err instanceof Error ? err.message : '刷新失败，请稍后重试。');
      trackEvent('刷新语音模型结果', { provider, 结果: '失败' });
    } finally {
      if (ctrl.signal.aborted) {
        trackEvent('刷新语音模型结果', { provider, 结果: '已取消' });
      } else {
        request.current = null;
        setBusy(false);
      }
    }
  };

  const catalog: Option[] = remote ?? builtins[provider];
  const current = value || follow;
  const missing = !!current && !catalog.some(option => option.value === current);
  const options = [...catalog];
  if (missing && value) options.unshift({ value, label: value, description: '当前已保存' });
  if (follow) options.unshift({ value: '', label: '跟随全局 · ' + follow });
  const manual = provider === 'fishaudio' ? normalizeFishAudioModelId(draft || '') : normalizeApiModel(draft);
  const valid = provider === 'fishaudio' ? isFishAudioCatalogModel(manual, catalog.map(item => item.value))
    : /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(manual) && !/^(sk[-_]|eyJ)/i.test(manual);
  const apply = (id: string, source: '手填' | '目录' | '内置' | '跟随') => {
    setDraft(null);
    if (id === value) return;
    onChange(id);
    trackEvent('选择语音模型', { provider, 来源: source, 范围: follow || provider === 'minimax' ? '角色' : '全局' });
  };

  return <div className="min-w-0">
    <div className="flex flex-wrap items-center justify-between gap-x-2">
      <span className={FIELD_LABEL_CLASS + ' mb-0'}>{label}</span>
      <div className="flex items-center gap-1 text-xs font-semibold text-primary-text">
        <button type="button" className="min-h-[44px] px-2" aria-expanded={draft !== null}
          onClick={() => setDraft(draft === null ? '' : null)}>{draft === null ? '手填 ID' : '收起'}</button>
        <button type="button" className="min-h-[44px] px-2 disabled:opacity-60"
          disabled={busy} onClick={refresh}>{busy ? '刷新中…' : '刷新模型'}</button>
      </div>
    </div>
    <SettingsSelect label={label} value={value} options={options}
      onChange={id => apply(id, !id ? '跟随' : remote ? '目录' : '内置')} />
    {draft !== null && <div className="mt-2">
      <div className="flex gap-2">
        <input className={FIELD_CLASS + ' min-w-0 font-mono'} value={draft} autoComplete="off"
          aria-label={label + ' ID'} autoCapitalize="off" spellCheck={false} maxLength={128}
          placeholder="合成模型 ID" onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (valid && !busy) apply(manual, '手填');
            }
          }} />
        <button type="button" className="shrink-0 rounded-2xl px-4 bg-primary-fill text-on-primary text-sm disabled:opacity-50"
          disabled={!valid || busy} onClick={() => apply(manual, '手填')}>应用</button>
      </div>
      <p className={FIELD_HELP_CLASS}>
        {provider === 'fishaudio' ? '鱼声可能按付费模型处理拼写错误。仅可应用清单中的 ID，找不到时请刷新。'
          : '请填官方合成模型 ID。应用前请确认型号和计费，勿填密钥或音色 ID。'}
      </p>
    </div>}
    <div role="status" aria-live="polite" className={FIELD_HELP_CLASS}>
      {error ? <span className="text-amber-800">{error} 已保留原选择。</span>
        : remote ? '已获取 ' + remote.length + ' 个合成模型。' + (follow || provider === 'minimax' ? '选好后请保存角色设置。' : '选择后自动保存。')
        : provider === 'elevenlabs' ? '刷新会直连 ElevenLabs，平台要求验证时使用已填的专用 Key。'
        : '刷新读取官方公开清单，无需密钥。'}
      {missing && remote && <div className="text-amber-800">
        {provider === 'fishaudio' ? '当前型号未在清单中，本次打开期间已暂停该型号合成，请重新选择。' : '官方清单未列出当前型号，请核对可用性。'}
      </div>}
    </div>
  </div>;
}
