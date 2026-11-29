import React, { useRef, useState } from 'react';
import { ArrowUpRight } from '@phosphor-icons/react';
import type { APIConfig, CompanionVideoApiConfig } from '../../types';
import { normalizeApiBaseUrl, normalizeApiCredential, normalizeApiModel } from '../../utils/apiConfigNormalize';
import { COMPANION_VIDEO_PROVIDERS, DEFAULT_COMPANION_VIDEO, domesticMiniMaxVideoKey, isCompanionArkPlan, isOfficialCompanionMiniMax, resolveCompanionVideoApi, selectedCompanionVideoConfig, videoNeedsOwnEndpoint, type CompanionVideoProvider } from '../../utils/companion/videoProviders';
import { CompanionApiTest, type BeginCompanionTest } from './CompanionApiTest';
import { companionVideoRouteLabel, testCompanionVideoDirect } from '../../utils/companion/videoConnection';
import { testCompanionVideo, testMiniMaxReferenceVideo } from '../../utils/companion/apiTests';
import './CompanionVideoSettings.css';

function VideoApiFields({ config, domesticMiniMaxKey, save, begin }: { config?: CompanionVideoApiConfig; domesticMiniMaxKey: string; save: (config: CompanionVideoApiConfig) => void; begin: BeginCompanionTest }) {
  const initial = config ?? DEFAULT_COMPANION_VIDEO;
  const [provider, setProvider] = useState<CompanionVideoProvider>(initial.provider ?? 'custom');
  const [showEndpoint, setShowEndpoint] = useState(!initial.provider || initial.provider === 'custom' || videoNeedsOwnEndpoint(initial.baseUrl));
  const [baseUrl, setBaseUrl] = useState(initial.baseUrl);
  const [model, setModel] = useState(initial.model);
  const [key, setKey] = useState('');
  const [clearKey, setClearKey] = useState(false);
  const [message, setMessage] = useState('');
  const guide = COMPANION_VIDEO_PROVIDERS[provider];
  const blocked = videoNeedsOwnEndpoint(baseUrl);
  const sameEndpoint = normalizeApiBaseUrl(baseUrl) === config?.baseUrl && provider === (config?.provider ?? 'custom');
  const draft: CompanionVideoApiConfig = { provider, baseUrl: normalizeApiBaseUrl(baseUrl), model: normalizeApiModel(model),
    apiKey: normalizeApiCredential(key) || (!clearKey && sameEndpoint ? config?.apiKey ?? '' : '') };
  const officialMiniMax = isOfficialCompanionMiniMax(draft);
  const testConfig = resolveCompanionVideoApi(draft, domesticMiniMaxKey);
  const useSharedKey = officialMiniMax && !draft.apiKey && !!domesticMiniMaxKey;
  const [copyStatus, setCopyStatus] = useState('');
  return <form className="companion-video-fields" onSubmit={event => {
    event.preventDefault();
    const url = normalizeApiBaseUrl(baseUrl);
    try {
      const parsed = new URL(url);
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error('请填写有效的 HTTP(S) Base URL');
      if (blocked) throw new Error('请先填写自己的跨域地址');
      if (!draft.model) throw new Error('请填写支持视频输入的模型 ID');
      save(draft);
      setKey(''); setClearKey(false); setMessage('已保存。返回同行开启镜头后，才会录制并发送视频。');
    } catch (error) { setMessage(error instanceof Error ? error.message : '保存失败'); }
  }}>
    <label className="companion-setup-provider">视频服务商<select aria-label="视频服务商" value={provider} onChange={event => {
      const next = event.target.value as CompanionVideoProvider;
      setShowEndpoint(next === 'custom'); setProvider(next); setBaseUrl(COMPANION_VIDEO_PROVIDERS[next].baseUrl); setModel(COMPANION_VIDEO_PROVIDERS[next].model);
      setKey(''); setClearKey(true); setMessage('已切换草稿，保存后用于镜头。');
    }}>
      <option value="minimax">MiniMax · 国内</option>
      <option value="doubao">{isCompanionArkPlan(baseUrl) ? '豆包 · 已保存套餐' : '豆包 · 方舟普通 API'}</option>
      {provider === 'zhipu' && <option value="zhipu">智谱 GLM · 已保存</option>}
      <option value="custom">自配接口</option>
    </select></label>
    {blocked && <p role="note">这个官方入口需要自行配置跨域地址。开镜头时仅在本机预览。</p>}
    {!blocked && provider === 'doubao' && <small>使用普通方舟 Key，费用单独计算。Agent Plan 套餐请选择自配接口。</small>}
    {provider === 'custom' && <small>视频和专用 Key 会发送到你填写的地址。</small>}
    <label>视频 API Key<input aria-label="视频 API Key" type="password" autoComplete="off" value={key} onChange={event => { setKey(event.target.value); setMessage(''); }}
      placeholder={useSharedKey ? '已沿用「其他 API」的国内 MiniMax Key' : config?.apiKey && sameEndpoint && !clearKey ? '已保存，留空保留原 Key' : '粘贴视频服务的 Key'}/></label>
    {!blocked && provider !== 'custom' && <ExternalLink href={guide.keys}>获取视频模型 Key</ExternalLink>}
    {config?.apiKey && sameEndpoint && <label className="companion-image-choice"><input type="checkbox" checked={clearKey} onChange={event => setClearKey(event.target.checked)}/>保存时移除视频专用 Key</label>}
    <details open={showEndpoint} onToggle={event => setShowEndpoint(event.currentTarget.open)}><summary>模型与接口地址</summary>
      <label>视频 API Base URL<input aria-label="视频 API Base URL" type="url" required value={baseUrl} onChange={event => { setBaseUrl(event.target.value); setKey(''); setClearKey(true); }} placeholder="https://…/v1"/></label>
      <label>视频模型 ID<input aria-label="视频模型 ID" required value={model} onChange={event => setModel(event.target.value)}/></label>
      <small>{companionVideoRouteLabel(draft)}</small>
    </details>
    <p>开镜头后，每段约 8 秒的视频会直发所选地址。</p>
    <div className="companion-setup-actions"><button type="submit" disabled={blocked}>保存视频 API</button></div>
    {message && <p role="status">{message}</p>}
    <CompanionApiTest label="测试视频 API" successLabel="已收到回复" description="发送红圆变蓝方的样片，核对模型能否说对画面。可能消耗少量额度。" config={testConfig ?? draft}
      disabled={blocked || !testConfig || !draft.baseUrl || !draft.model} begin={begin} run={(signal, progress) => officialMiniMax
        ? testMiniMaxReferenceVideo(testConfig ?? draft, signal, progress) : testCompanionVideo(testConfig ?? draft, signal, progress)}/>
    <details><summary>无法直连？配置自己的跨域地址</summary>
      <p>连续上传视频流量较大，同行不提供公共视频转发。豆包 Agent Plan 和智谱国内接口需要自配跨域地址。可让 AI 指导部署，再选择「自配接口」填入自己的地址。</p>
      <button type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(CORS_HELP); setCopyStatus('已复制，可粘贴给 AI'); }
        catch { setCopyStatus(CORS_HELP); }
      }}>复制给 AI 的配置说明</button>
      {copyStatus && <p role="status">{copyStatus}</p>}
      <CompanionApiTest label="检查浏览器直连" successLabel="检查完成" description="发送空请求检查跨域，不发送视频。" config={testConfig ?? draft}
        disabled={!draft.baseUrl} begin={begin} run={signal => testCompanionVideoDirect(testConfig ?? draft, signal)}/>
    </details>
  </form>;
}

const CORS_HELP = '我想给 SullyOS 同行配置自己的视频转发地址。请先问我网页来源和视频服务商，再指导我在自己的 Cloudflare Worker 上部署。只转发到指定的官方 Chat Completions 端点，要求访问鉴权，限制来源、请求大小和频率。支持 OPTIONS 和 POST，允许 Authorization 和 Content-Type，拒绝重定向。保留请求中的 Base64 MP4 和模型参数，不存储或记录视频及 Key。不要让我把真实 Key 发到聊天里。最后告诉我在「视频理解 → 自配接口」填写哪个 Base URL 和模型 ID，并用内置样片验证。';

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}<ArrowUpRight size={13} aria-hidden="true"/></a>;
}

export function CompanionVideoSettings({ api, saveVideoApi, onBeginTest }: {
  api: APIConfig; onBeginTest?: BeginCompanionTest; saveVideoApi: (config: CompanionVideoApiConfig) => void;
}) {
  const storedVideo = api.companionVideoApi;
  const domesticKey = domesticMiniMaxVideoKey(api);
  const active = useRef<() => void>();
  const begin: BeginCompanionTest = cancel => { active.current?.(); active.current = cancel; onBeginTest?.(cancel); };
  return <div className="companion-video-settings">
    {storedVideo && !storedVideo.preferSharedMiniMax && !isOfficialCompanionMiniMax(storedVideo) && domesticKey &&
      <button type="button" className="video-restore" onClick={() => saveVideoApi({ ...storedVideo, preferSharedMiniMax: true })}>切换到 MiniMax 直连</button>}
    {storedVideo?.preferSharedMiniMax && <div className="companion-setup-actions">
      <button type="button" onClick={() => {
        const { preferSharedMiniMax, ...previous } = storedVideo;
        saveVideoApi(previous);
      }}>恢复之前的视频配置</button>
    </div>}
    <VideoApiFields key={storedVideo?.preferSharedMiniMax ? 'shared' : 'saved'} config={selectedCompanionVideoConfig(storedVideo)} domesticMiniMaxKey={domesticKey}
      save={draft => {
        const keepPrevious = storedVideo?.preferSharedMiniMax && isOfficialCompanionMiniMax(draft) &&
          !draft.apiKey && draft.model === DEFAULT_COMPANION_VIDEO.model;
        saveVideoApi(keepPrevious ? storedVideo : draft);
      }} begin={begin}/>
  </div>;
}
