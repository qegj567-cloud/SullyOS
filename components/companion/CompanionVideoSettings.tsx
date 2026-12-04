import { ApiInput, ApiSecretInput } from '../settings/ApiInput';
import { CallChoice } from '../call/CallChoice';
import React, { useRef, useState } from 'react';
import { ArrowUpRight } from '@phosphor-icons/react';
import type { APIConfig, CompanionVideoApiConfig } from '../../types';
import { normalizeApiBaseUrl, normalizeApiCredential, normalizeApiModel } from '../../utils/apiConfigNormalize';
import { COMPANION_VIDEO_PROVIDERS, DEFAULT_COMPANION_VIDEO, domesticMiniMaxVideoKey, isCompanionArkPlan, isOfficialCompanionMiniMax, resolveCompanionVideoApi, selectedVideoProvider, videoProfile, videoNeedsOwnEndpoint, type CompanionVideoProvider } from '../../utils/companion/videoProviders';
import { CompanionApiTest, type BeginCompanionTest } from './CompanionApiTest';
import { companionVideoRouteLabel, testCompanionVideoDirect } from '../../utils/companion/videoConnection';
import { testCompanionVideo, testMiniMaxReferenceVideo } from '../../utils/companion/apiTests';
import './CompanionVideoSettings.css';

function VideoApiFields({ config, domesticMiniMaxKey, overseasKey, save, begin }: { config?: CompanionVideoApiConfig; domesticMiniMaxKey: string; overseasKey: string; save: (config: CompanionVideoApiConfig) => void; begin: BeginCompanionTest }) {
  const initial = config ?? DEFAULT_COMPANION_VIDEO;
  const provider = initial.provider ?? 'custom';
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
  const testConfig = resolveCompanionVideoApi(draft, domesticMiniMaxKey, overseasKey);
  const useSharedKey = officialMiniMax && !draft.apiKey && !!(provider === 'minimax-overseas' ? overseasKey : domesticMiniMaxKey);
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
      setKey(''); setClearKey(false); setMessage('已保存。回到同行，在「视频理解」选择这个服务即可使用。');
    } catch (error) { setMessage(error instanceof Error ? error.message : '保存失败'); }
  }}>
    {blocked && <p role="note">这个官方入口需要自行配置跨域地址。开镜头时仅在本机预览。</p>}
    {!blocked && provider === 'doubao' && <small>使用普通方舟 Key，费用单独计算。</small>}
    {provider === 'custom' && <small>视频和专用 Key 会发送到你填写的地址。</small>}
    <label>视频 API Key<ApiSecretInput aria-label="视频 API Key" value={key} onApply={next => { setKey(next); setMessage(''); }}
      placeholder={useSharedKey ? '已沿用设置中同地区的 MiniMax Key' : config?.apiKey && sameEndpoint && !clearKey ? '已保存，留空保留原 Key' : '粘贴视频服务的 Key'}/></label>
    {!blocked && provider !== 'custom' && !useSharedKey && <ExternalLink href={guide.keys}>获取视频模型 Key</ExternalLink>}
    {config?.apiKey && sameEndpoint && <label className="companion-image-choice"><input type="checkbox" checked={clearKey} onChange={event => setClearKey(event.target.checked)}/>保存时移除视频专用 Key</label>}
    <details open={showEndpoint} onToggle={event => setShowEndpoint(event.currentTarget.open)}><summary>模型与接口地址</summary>
      <label>视频 API Base URL<ApiInput aria-label="视频 API Base URL" type="url" required value={baseUrl} onChange={event => { setBaseUrl(event.target.value); setKey(''); setClearKey(true); }} placeholder="https://…/v1"/></label>
      <label>视频模型 ID<ApiInput aria-label="视频模型 ID" required value={model} onChange={event => setModel(event.target.value)}/></label>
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

export function CompanionVideoSettings({ api, initialProvider, saveVideoApi, onBeginTest }: {
  api: APIConfig; initialProvider?: CompanionVideoProvider; onBeginTest?: BeginCompanionTest; saveVideoApi(config: CompanionVideoApiConfig): void;
}) {
  const [provider, setProvider] = useState<CompanionVideoProvider>(initialProvider ?? selectedVideoProvider(api));
  const active = useRef<() => void>();
  const begin: BeginCompanionTest = cancel => { active.current?.(); active.current = cancel; onBeginTest?.(cancel); };
  return <div className="companion-video-settings">
    <CallChoice<CompanionVideoProvider> label="视频服务商" value={provider} onChange={setProvider} options={Object.entries(COMPANION_VIDEO_PROVIDERS).map(([value, guide]) => ({ value: value as CompanionVideoProvider, label: guide.name }))}/>
    {provider === 'doubao' && <p><strong>已买 Agent Plan？请选择「自配接口」。套餐官方地址无法从测试站直接上传视频。</strong></p>}
    <VideoApiFields key={provider} config={videoProfile(api, provider)} domesticMiniMaxKey={domesticMiniMaxVideoKey(api)}
      overseasKey={api.minimaxRegion === 'overseas' ? api.minimaxApiKey || '' : ''} begin={begin} save={saveVideoApi}/>
  </div>;
}
