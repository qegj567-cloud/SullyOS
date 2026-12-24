// 「我的送审」：看送审进度和退回原因、送审新版本、管理自己过审的 App。设计见 docs/custom-apps.md「在应用里送审」。
// 只从 CustomAppSubmitEntry 打开，能不能送审的判断在那边。名下的 App 和送审记录每次现拉，不存在本机。
// 名字、简介、附言都是别人写的文字，经网络来，只当纯文本显示。
import React, { useEffect, useRef, useState } from 'react';
import { ArrowClockwise, ArrowSquareOut, CaretRight, CircleNotch } from '@phosphor-icons/react';
import { useOS } from '../../context/OSContext';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { trackCustomAppManaged, trackCustomAppSubmission, trackCustomAppSubmitOpened, type CustomAppManageAction, type CustomAppSubmitEntryPoint } from '../../utils/customAppAnalytics';
import { customAppCatalogIconUrl, customAppCatalogScreenshotUrl } from '../../utils/customApps/catalog';
import { customAppInstallLink } from '../../utils/customApps/review';
import {
  CustomAppSubmitError, countCharacters, deleteCustomApp, fetchCustomAppSubmitConfig, fetchCustomAppSubmitOverview, isCredentialError, isUncertainFailure, logoutCustomAppSubmit,
  publishCustomApp, resolveCustomAppSubmitIdentity, setCustomAppAutoPublish, setCustomAppListed, submitCustomAppDescription,
  type CustomAppSubmitIdentity, type CustomAppSubmitOverview, type CustomAppSubmissionStatus, type MyCustomApp, type MyCustomAppSubmission,
} from '../../utils/customApps/submit';
import type { CustomAppPackage } from '../../utils/customApps/types';
import BackButton from '../os/BackButton';
import { useImageViewer } from '../os/ImageViewer';
import { MODAL_PRIMARY_BUTTON_CLASS, MODAL_SECONDARY_BUTTON_CLASS } from '../os/Modal';
import Switch from '../os/Switch';
import { CALLOUT_DANGER_CLASS, CALLOUT_INFO_CLASS, CALLOUT_WARNING_CLASS, CARD_CLASS, CARD_HEADER_CLASS, CARD_META_CLASS, CARD_TITLE_CLASS, FIELD_CLASS, FIELD_HELP_CLASS, INLINE_BUTTON_CLASS, ROW_CLASS, ROW_SUB_CLASS, ROW_TITLE_CLASS } from '../os/fieldStyles';
import CustomAppFlagBadges from './CustomAppFlagBadges';
import { customAppInitial } from './CustomAppIcon';
import { CustomAppPackageForm, CustomAppScreenshotsForm, SUBMIT_BOTTOM_STYLE, submitErrorText, type SubmitPageContext } from './CustomAppSubmitForm';
import CustomAppSubmitIdentityPage from './CustomAppSubmitIdentity';

const STATUS: Record<CustomAppSubmissionStatus, { label: string; className: string }> = {
  pending: { label: '审核中', className: 'bg-amber-100 text-amber-800' },
  approved: { label: '已通过', className: 'bg-emerald-100 text-emerald-800' },
  rejected: { label: '已退回', className: 'bg-red-100 text-red-700' },
  superseded: { label: '已作废', className: 'bg-slate-100 text-slate-600' },
};
const KIND = { package: '新版本', screenshots: '宣传图', description: '简介' } as const;
const Badge: React.FC<{ className: string; children: React.ReactNode }> = ({ className, children }) => <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${className}`}>{children}</span>;
const timeText = (time: number) => new Date(time).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

const RemoteIcon: React.FC<{ app: MyCustomApp; className: string }> = ({ app, className }) => {
  const [failed, setFailed] = useState(false);
  // 撤销的版本图标已经删掉，直接用首字
  return failed || app.revoked
    ? <span className={`${className} grid shrink-0 place-items-center bg-slate-200 font-bold text-slate-600`}>{customAppInitial(app.name)}</span>
    : <img src={customAppCatalogIconUrl(app.fingerprint)} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} className={`${className} shrink-0 bg-slate-100 object-cover`} />;
};

const Shot: React.FC<{ sha256: string; label: string; onOpen: () => void }> = ({ sha256, label, onOpen }) => {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return <button type="button" onClick={onOpen} aria-label={label} className="shrink-0"><img src={customAppCatalogScreenshotUrl(sha256)} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-32 max-w-[14rem] rounded-xl border border-slate-100 bg-slate-50 object-contain" /></button>;
};

type Page = { kind: 'home' }
  | { kind: 'package'; pkg?: CustomAppPackage; appId?: string; notes?: string }
  | { kind: 'app'; appId: string }
  | { kind: 'screenshots'; appId: string }
  | { kind: 'description'; appId: string; text?: string };

const TITLE: Record<Page['kind'], string> = { home: '我的送审', package: '送审 App', app: 'App 管理', screenshots: '更换宣传图', description: '修改简介' };

// ---- 首页：次数、我的 App、送审记录 ----

const SubmissionRow: React.FC<{ item: MyCustomAppSubmission; linkable: boolean; onRevise?: () => void }> = ({ item, linkable, onRevise }) => {
  const { addToast } = useOS();
  const status = STATUS[item.status];
  const copy = () => void (navigator.clipboard?.writeText(customAppInstallLink(item.fingerprint)) ?? Promise.reject()).then(
    () => { trackCustomAppManaged('link', true); addToast('已复制安装链接', 'success'); },
    () => { trackCustomAppManaged('link', false); addToast('复制失败', 'error'); },
  );
  return (
    <div className="border-t border-slate-100 py-3 first:border-t-0">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-700">{item.name || item.appId}</span>
        <Badge className={status.className}>{status.label}</Badge>
      </div>
      <p className="mt-0.5 text-[11px] text-slate-500">{KIND[item.kind]}{item.kind === 'package' && item.version ? ` v${item.version}` : ''} · {timeText(item.createdAt)}</p>
      {item.text && <p className="mt-1.5 whitespace-pre-wrap break-words text-xs leading-[18px] text-slate-600">{item.text}</p>}
      {item.note && (
        <div className={`mt-2 rounded-xl px-3 py-2 ${item.status === 'rejected' ? 'bg-red-50 text-red-700' : 'bg-slate-50 text-slate-600'}`}>
          <p className="text-xs font-bold">{item.status === 'rejected' ? '退回原因' : '审核附言'}</p>
          <p className="mt-0.5 whitespace-pre-wrap break-words text-xs leading-[18px]">{item.note}</p>
        </div>
      )}
      {item.status === 'rejected' && onRevise && <button type="button" onClick={onRevise} className={`${INLINE_BUTTON_CLASS} mt-2`}>重新送审</button>}
      {linkable && item.status === 'approved' && item.kind === 'package' && item.fingerprint && <button type="button" onClick={copy} className={`${INLINE_BUTTON_CLASS} mt-2`}>复制安装链接</button>}
    </div>
  );
};

const HomePage: React.FC<{
  identity: CustomAppSubmitIdentity;
  overview: CustomAppSubmitOverview;
  onOpen: (page: Page) => void;
  onLogout: () => void;
}> = ({ identity, overview, onOpen, onLogout }) => {
  const revise = (item: MyCustomAppSubmission): (() => void) | undefined => {
    if (item.kind === 'package') return () => onOpen({ kind: 'package', appId: item.appId, notes: item.text });
    // 换图、改简介只能用在名下还过审的 App 上
    const app = overview.apps.find((candidate) => candidate.appId === item.appId && !candidate.revoked);
    if (!app) return undefined;
    return () => onOpen(item.kind === 'screenshots' ? { kind: 'screenshots', appId: app.appId } : { kind: 'description', appId: app.appId, text: item.text });
  };
  return (
    <>
      <section className={CARD_CLASS}>
        <div className={ROW_CLASS}><span className="flex-1 text-sm text-slate-700">今日送审次数</span><span className="text-sm font-semibold tabular-nums text-slate-700">{overview.today.used} / {overview.today.limit}</span></div>
        <div className={ROW_CLASS}>
          <span className="shrink-0 text-sm text-slate-700">身份</span>
          <span className="min-w-0 flex-1 truncate text-right text-sm text-slate-500">{identity.kind === 'token' ? '中转令牌' : `Discord：${identity.name || '已登录'}`}</span>
          {identity.kind === 'discord' && <button type="button" onClick={onLogout} className={INLINE_BUTTON_CLASS}>退出登录</button>}
        </div>
      </section>
      <button type="button" onClick={() => onOpen({ kind: 'package' })} className={MODAL_PRIMARY_BUTTON_CLASS}>送审 App</button>
      <section className={CARD_CLASS}>
        <div className={CARD_HEADER_CLASS}><h2 className={CARD_TITLE_CLASS}>我的 App</h2></div>
        {overview.apps.length === 0 && <p className="pb-4 text-sm text-slate-500">暂无审核通过的 App</p>}
        {overview.apps.map((app) => (
          <button key={app.appId} type="button" onClick={() => onOpen({ kind: 'app', appId: app.appId })} className={ROW_CLASS}>
            <RemoteIcon key={app.fingerprint} app={app} className="h-10 w-10 rounded-xl text-base" />
            <span className="min-w-0 flex-1"><span className={`${ROW_TITLE_CLASS} truncate`}>{app.name}</span><span className={`${ROW_SUB_CLASS} truncate`}>v{app.version}</span></span>
            {app.revoked ? <Badge className="bg-red-100 text-red-700">已撤销</Badge> : app.listed && <Badge className="bg-slate-100 text-slate-600">展示中</Badge>}
            <CaretRight size={16} className="shrink-0 text-slate-400" />
          </button>
        ))}
      </section>
      <section className={CARD_CLASS}>
        <div className={CARD_HEADER_CLASS}><h2 className={CARD_TITLE_CLASS}>送审记录</h2><span className={CARD_META_CLASS}>最近 20 条</span></div>
        {overview.submissions.length === 0 && <p className="pb-4 text-sm text-slate-500">暂无送审记录</p>}
        {overview.submissions.map((item) => <SubmissionRow key={item.id} item={item} onRevise={revise(item)}
          // 删除、撤销之后安装链接打不开，不再给
          linkable={overview.apps.some((app) => app.appId === item.appId && !app.revoked)} />)}
      </section>
    </>
  );
};

// ---- 一个过审的 App ----

const AppPage: React.FC<{ ctx: SubmitPageContext; app: MyCustomApp; reloadError: string; onOpen: (page: Page) => void; onChanged: () => Promise<void>; onDeleted: () => void }> = ({ ctx, app, reloadError, onOpen, onChanged, onDeleted }) => {
  const { addToast } = useOS();
  const [busy, setBusy] = useState<CustomAppManageAction | null>(null);
  const [error, setError] = useState('');
  const { show, viewer } = useImageViewer();
  const busyRef = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const run = async (action: CustomAppManageAction, work: () => Promise<unknown>, done: string | (() => string)) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(action);
    setError('');
    try {
      await work();
      trackCustomAppManaged(action, true);
      addToast(typeof done === 'string' ? done : done(), 'success');
      await onChanged();
    } catch (caught) {
      const code = caught instanceof CustomAppSubmitError ? caught.code : undefined;
      trackCustomAppManaged(action, false, code);
      if (!code) console.warn('[customApps submit] 管理操作失败', action, caught);
      if (alive.current && isCredentialError(caught)) ctx.onCredentialLost(caught);
      else {
        // 已经离开这一页的用提示条说
        if (alive.current) setError(submitErrorText(caught)); else addToast(`「${app.name}」操作未完成：${submitErrorText(caught)}`, 'error');
        // 没等到回音的可能已经生效，别处改过的要换成最新的
        void onChanged();
      }
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  const toggleListing = async (next: boolean) => {
    const confirmed = await ctx.requestConfirm(next
      ? { title: '在应用市场展示？', message: app.revoked ? '最新版本的审核已撤销，目前不会展示。之后审核通过的新版本将在应用市场展示，所有人均可看到并安装。' : '所有人均可在应用市场中看到并安装此 App，之后审核通过的新版本也会展示。', confirmText: '展示', variant: 'info' }
      : { title: '停止在应用市场展示？', message: '此 App 将从应用市场移除。已安装的不受影响，安装链接仍然有效。', confirmText: '停止展示', variant: 'warning' });
    let listed = false;
    if (confirmed) await run(next ? 'list' : 'unlist', async () => { listed = await setCustomAppListed(ctx.credential, app.appId, next); }, () => (!next ? '已停止展示' : listed ? '已在应用市场展示' : app.revoked ? '已开启，新版本审核通过后展示' : '已开启，此标识已由其他作者先登记，不会展示'));
  };
  const toggleAutoPublish = async (next: boolean) => {
    if (next && !await ctx.requestConfirm({ title: '自动发布新版本？', message: '之后的新版本审核通过后，会自动发布到官方 Discord 社区的论坛。', confirmText: '开启', variant: 'info' })) return;
    await run(next ? 'auto-on' : 'auto-off', () => setCustomAppAutoPublish(ctx.credential, app.appId, next), next ? '已开启自动发布' : '已关闭自动发布');
  };
  const publish = async () => {
    if (await ctx.requestConfirm({ title: '发布到论坛？', message: '将在官方 Discord 社区的论坛中公开此 App 的简介、更新内容、宣传图与安装链接。', confirmText: '发布', variant: 'info' })) {
      await run('publish', () => publishCustomApp(ctx.credential, app.appId), '已发布到论坛');
    }
  };
  const remove = async () => {
    if (!await ctx.requestConfirm({
      title: `删除「${app.name}」？`,
      // 撤销过的版本，后端留着原来的撤销原因
      message: app.revoked
        ? '所有版本的安装链接均将失效，已安装此 App 的用户会收到审核已撤销的提示；宣传图、展示设置和论坛帖子的内容将清除，无法恢复。审核撤销记录会保留。'
        : '所有版本将停止提供下载，安装链接失效，并从应用市场移除；论坛帖子的内容将清除，已安装此 App 的用户会收到审核已撤销的提示。删除后无法恢复，重新上架需更换版本号再次送审。',
      confirmText: '删除',
    })) return;
    await run('delete', async () => {
      let clean = await deleteCustomApp(ctx.credential, app.appId);
      // App 已经删了，只是帖子或文件没清干净；删掉的 App 不再出现在列表里，要在这里就地重试。重试再出错也不算删除失败
      while (!clean && await ctx.requestConfirm({ title: '部分内容尚未清理', message: 'App 已删除，但论坛帖子或存储的文件未能全部清理。', confirmText: '重试', cancelText: '关闭', variant: 'warning' })) {
        clean = await deleteCustomApp(ctx.credential, app.appId).catch(() => false); // 原因已记日志
      }
      onDeleted();
    }, '已删除');
  };
  const copyLink = () => void (navigator.clipboard?.writeText(customAppInstallLink(app.fingerprint)) ?? Promise.reject()).then(
    () => { trackCustomAppManaged('link', true); addToast('已复制安装链接', 'success'); },
    () => { trackCustomAppManaged('link', false); addToast('复制失败', 'error'); },
  );

  const disabled = busy !== null;
  return (
    <>
      <section className={`${CARD_CLASS} py-4`}>
        <div className="flex items-center gap-3">
          <RemoteIcon key={app.fingerprint} app={app} className="h-14 w-14 rounded-2xl text-2xl" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-semibold text-slate-800">{app.name}</p>
            <p className="mt-0.5 truncate text-xs text-slate-500">v{app.version} · {app.appId}</p>
            <CustomAppFlagBadges flags={app.contentFlags} />
          </div>
        </div>
      </section>
      {app.revoked && <p className={CALLOUT_WARNING_CLASS}>{`最新版本的审核已撤销，修改后请更换版本号重新送审。${app.revokeReason ? `\n撤销原因：${app.revokeReason}` : ''}`}</p>}
      {(error || reloadError) && <p role="alert" className={CALLOUT_DANGER_CLASS}>{error || reloadError}</p>}
      <button type="button" onClick={() => onOpen({ kind: 'package', appId: app.appId })} className={MODAL_PRIMARY_BUTTON_CLASS}>送审新版本</button>
      <section className={CARD_CLASS}>
        <div className={ROW_CLASS}>
          <span className="min-w-0 flex-1"><span className={ROW_TITLE_CLASS}>在应用市场展示</span></span>
          <Switch checked={app.publicListing} disabled={disabled} aria-label="在应用市场展示" onChange={(next) => void toggleListing(next)} />
        </div>
        {app.publicListing && !app.listed && !app.revoked && <p className={`${FIELD_HELP_CLASS} !mx-0 pb-3`}>此标识已由其他作者先登记，此 App 不在应用市场展示。如需展示，请更换标识后重新送审。</p>}
        <div className={ROW_CLASS}>
          <span className="min-w-0 flex-1"><span className={ROW_TITLE_CLASS}>新版本自动发布到论坛</span></span>
          <Switch checked={app.autoPublish} disabled={disabled} aria-label="新版本自动发布到论坛" onChange={(next) => void toggleAutoPublish(next)} />
        </div>
        {app.postUrl ? (
          <a href={app.postUrl} target="_blank" rel="noopener noreferrer" className={ROW_CLASS}><span className={`${ROW_TITLE_CLASS} flex-1`}>查看论坛帖子</span><ArrowSquareOut size={16} className="shrink-0 text-slate-400" /></a>
        ) : app.canPublish && (
          <button type="button" onClick={() => void publish()} disabled={disabled} className={`${ROW_CLASS} disabled:opacity-50`}><span className={`${ROW_TITLE_CLASS} flex-1`}>{busy === 'publish' ? '正在发布…' : '发布到论坛'}</span><CaretRight size={16} className="shrink-0 text-slate-400" /></button>
        )}
        {!app.revoked && <button type="button" onClick={copyLink} className={ROW_CLASS}><span className={`${ROW_TITLE_CLASS} flex-1`}>复制安装链接</span></button>}
      </section>
      {!app.revoked && (
        <>
          <section className={`${CARD_CLASS} pb-4`}>
            <div className={CARD_HEADER_CLASS}><h2 className={CARD_TITLE_CLASS}>宣传图</h2><button type="button" onClick={() => onOpen({ kind: 'screenshots', appId: app.appId })} className={INLINE_BUTTON_CLASS}>更换</button></div>
            {app.screenshots.length === 0 ? <p className="text-sm text-slate-500">暂无宣传图</p> : (
              <div className="flex gap-2 overflow-x-auto">
                {app.screenshots.map((sha256, index) => <Shot key={sha256} sha256={sha256} label={`查看第 ${index + 1} 张宣传图`} onOpen={() => show(app.screenshots.map((item, i) => ({ sources: [customAppCatalogScreenshotUrl(item)], name: `${app.name} ${i + 1}`, noReferrer: true })), index)} />)}
              </div>
            )}
            {viewer}
          </section>
          <section className={`${CARD_CLASS} pb-4`}>
            <div className={CARD_HEADER_CLASS}><h2 className={CARD_TITLE_CLASS}>简介</h2><button type="button" onClick={() => onOpen({ kind: 'description', appId: app.appId })} className={INLINE_BUTTON_CLASS}>修改</button></div>
            <p className="whitespace-pre-wrap break-words text-sm text-slate-600">{app.description || '暂无简介'}</p>
          </section>
        </>
      )}
      <button type="button" onClick={() => void remove()} disabled={disabled} className="w-full min-h-[48px] rounded-2xl bg-red-50 text-sm font-bold text-red-700 active:scale-[0.98] transition-transform disabled:opacity-50">{busy === 'delete' ? '正在删除…' : '删除 App'}</button>
    </>
  );
};

const DescriptionPage: React.FC<{ ctx: SubmitPageContext; app: MyCustomApp; initialText?: string }> = ({ ctx, app, initialText }) => {
  const [text, setText] = useState(initialText ?? app.description);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const busyRef = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const max = ctx.overview?.limits.description ?? 300;
  const length = countCharacters(text);
  const changed = text.trim() !== app.description.trim();
  // 没等到回音：可能已经送达
  const [uncertain, setUncertain] = useState(false);
  useEffect(() => {
    ctx.setLeaveGuard(!changed ? null : async () => await ctx.requestConfirm(busy || uncertain
      ? { title: '离开此页面？', message: `${busy ? '提交将继续进行，结果可在送审记录中查看。' : '此次提交可能已送达，请在送审记录中确认。'}填写的内容不会保留。`, confirmText: '离开', cancelText: '留在此页', variant: 'warning' }
      : { title: '放弃填写的内容？', message: '内容尚未提交，离开后不会保留。', confirmText: '放弃', variant: 'warning' })
      // 问的时候已经有结果的不再离开：失败的留下来看原因，成功的已经回到首页
      && (!busy || busyRef.current));
    return () => ctx.setLeaveGuard(null);
  }, [changed, busy, uncertain]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    trackCustomAppSubmission('description', 'started');
    try {
      await submitCustomAppDescription(ctx.credential, app.appId, text.trim());
      trackCustomAppSubmission('description', 'done');
      ctx.onSubmitted(alive.current);
    } catch (caught) {
      const code = caught instanceof CustomAppSubmitError ? caught.code : undefined;
      trackCustomAppSubmission('description', 'failed', code);
      // 改简介没有凭单，后端分不出是不是重复提交
      // busy 是另一次提交还没处理完，这一次没有收下
      const unsure = code === 'busy' ? uncertain : isUncertainFailure(caught, uncertain);
      if (!alive.current) { ctx.onLateFailure(caught, unsure); return; }
      setUncertain(unsure);
      if (isCredentialError(caught)) ctx.onCredentialLost(caught);
      else setError(`${submitErrorText(caught)}${unsure ? '\n重新提交前，请先在送审记录中确认此次是否已送达。' : ''}`);
    } finally {
      busyRef.current = false;
      if (alive.current) setBusy(false);
    }
  };
  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
        <section className={`${CARD_CLASS} py-4`}>
          <textarea value={text} onChange={(event) => { setText(event.target.value); setError(''); }} disabled={busy} rows={8} aria-label="简介" aria-invalid={length > max || undefined} className={`${FIELD_CLASS} resize-none`} />
          <p className={`mt-1.5 text-right text-xs ${length > max ? 'font-bold text-red-600' : 'text-slate-500'}`}>{length} / {max}</p>
        </section>
        <p className={CALLOUT_INFO_CLASS}>审核通过后生效，并公开显示。不占用每日送审次数。</p>
      </div>
      <div className="sully-side-bleed short-kb:hidden shrink-0 border-t border-slate-100 bg-white p-4" style={SUBMIT_BOTTOM_STYLE}>
        {error && <p role="alert" className={`${CALLOUT_DANGER_CLASS} mb-3`}>{error}</p>}
        <button type="button" onClick={() => void submit()} disabled={busy || !changed || length === 0 || length > max} className={MODAL_PRIMARY_BUTTON_CLASS}>{busy ? '正在提交…' : '提交审核'}</button>
      </div>
    </>
  );
};

// ---- 外框 ----

type Gate = { status: 'checking' } | { status: 'closed'; message: string } | { status: 'identity'; discordLogin: boolean; reason?: string } | { status: 'ready' };

const CLOSED_MESSAGE = '暂时无法使用应用内送审，请稍后重试，或前往官方 Discord 社区送审。';
/** 这几个代号说明这里用不了送审，换身份、重试同一步都没有用。 */
const CLOSED_CODES = ['not_open', 'not_relayable', 'unofficial_client'];

const CustomAppSubmitCenter: React.FC<{
  from: CustomAppSubmitEntryPoint;
  initialPackage?: CustomAppPackage;
  onClose: () => void;
  /** 这一页关掉之后，还没走完的操作才有了结果。 */
  onLateChange?: () => void;
}> = ({ from, initialPackage, onClose, onLateChange }) => {
  const { addToast } = useOS();
  const { requestConfirm, confirmDialog } = useConfirmDialog();
  const [gate, setGate] = useState<Gate>({ status: 'checking' });
  const [identity, setIdentity] = useState<CustomAppSubmitIdentity | null>(null);
  const [overview, setOverview] = useState<CustomAppSubmitOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState<Page>(initialPackage ? { kind: 'package', pkg: initialPackage } : { kind: 'home' });
  const guardRef = useRef<(() => Promise<boolean>) | null>(null);
  const leavingRef = useRef(false);
  const alive = useRef(true);
  const discordLoginRef = useRef(false);
  // 同时拉了两次时只用后一次的结果
  const loadRef = useRef(0);
  // 离开表单之后才有结果的提交，按那时的身份刷新
  const identityRef = useRef(identity);
  identityRef.current = identity;

  /** 操作有了结果之后刷新：按现在的身份，已经退出登录的不刷；这一页已经关掉的交给外面。 */
  const refresh = async () => {
    if (!alive.current) onLateChange?.();
    else if (identityRef.current) await reload(identityRef.current);
  };

  /** 登录失效而本机存着中转令牌时直接换用令牌；否则请用户重新确认身份。 */
  const onCredentialLost = async (caught: unknown) => {
    if (caught instanceof CustomAppSubmitError && caught.code === 'invalid_session') {
      const who = await resolveCustomAppSubmitIdentity().catch(() => null);
      if (!alive.current) return;
      if (who) { setIdentity(who); await reload(who); return; }
    }
    setGate({ status: 'identity', discordLogin: discordLoginRef.current, reason: submitErrorText(caught) });
  };

  const reload = async (who: CustomAppSubmitIdentity) => {
    const ticket = ++loadRef.current;
    setLoading(true);
    setError('');
    try {
      const next = await fetchCustomAppSubmitOverview(who.credential);
      if (alive.current && ticket === loadRef.current) setOverview(next);
    } catch (caught) {
      if (!alive.current || ticket !== loadRef.current) return;
      if (isCredentialError(caught)) await onCredentialLost(caught);
      else if (caught instanceof CustomAppSubmitError && CLOSED_CODES.includes(caught.code)) setGate({ status: 'closed', message: caught.code === 'not_relayable' ? CLOSED_MESSAGE : caught.message });
      else setError(submitErrorText(caught));
    } finally {
      if (alive.current && ticket === loadRef.current) setLoading(false);
    }
  };

  const enter = async (first = false) => {
    setGate({ status: 'checking' });
    const config = await fetchCustomAppSubmitConfig();
    if (!alive.current) return;
    if (!config) {
      if (first) trackCustomAppSubmitOpened(from, 'closed');
      setGate({ status: 'closed', message: CLOSED_MESSAGE });
      return;
    }
    discordLoginRef.current = config.discordLogin;
    const who = await resolveCustomAppSubmitIdentity().catch((caught) => { console.warn('[customApps submit] 读取本机的中转令牌失败', caught); return null; });
    if (!alive.current) return;
    if (first) trackCustomAppSubmitOpened(from, who?.kind ?? 'none');
    if (!who) { setGate({ status: 'identity', discordLogin: config.discordLogin }); return; }
    setIdentity(who);
    setGate({ status: 'ready' });
    await reload(who);
  };
  useEffect(() => {
    alive.current = true;
    void enter(true);
    return () => { alive.current = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** 表单里有没交的内容时先问；问的时候再按返回不重复弹。 */
  const leave = async (go: () => void) => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    try {
      if (guardRef.current && !await guardRef.current()) return;
      guardRef.current = null;
      go();
    } finally {
      leavingRef.current = false;
    }
  };
  const goHome = () => { setPage({ kind: 'home' }); if (identity) void reload(identity); };
  const back = () => void leave(() => {
    // 身份没确认、还没开放时只有这一层
    if (page.kind === 'home' || gate.status !== 'ready') onClose();
    else if (page.kind === 'screenshots' || page.kind === 'description') setPage({ kind: 'app', appId: page.appId });
    else goHome();
  });
  useLocalBackHandler(() => { back(); return true; }, 60);

  const logout = () => {
    if (!identity) return;
    loadRef.current += 1; // 还在路上的刷新作废，别把退出的账号写回来
    void logoutCustomAppSubmit(identity.credential);
    setIdentity(null);
    setOverview(null);
    void enter();
  };


  const app = 'appId' in page ? overview?.apps.find((item) => item.appId === page.appId) : undefined;
  const ctx: SubmitPageContext | null = identity && {
    credential: identity.credential,
    overview,
    // 关掉之后弹不出来，也就等不到答复
    requestConfirm: (options) => (alive.current ? requestConfirm(options) : Promise.resolve(false)),
    addToast,
    onCredentialLost: (caught) => void onCredentialLost(caught),
    setLeaveGuard: (guard) => { guardRef.current = guard; },
    onSubmitted: (stillHere) => {
      addToast('已提交审核', 'success');
      if (stillHere) { guardRef.current = null; goHome(); } else void refresh();
    },
    onLateFailure: (caught, uncertain) => {
      addToast(uncertain ? '未能确认提交结果，请查看送审记录' : `送审未完成：${submitErrorText(caught)}`, 'error');
      void refresh();
    },
    // 说不清送没送达时来看记录：真没送达就得重填，先说清楚
    onHome: () => void requestConfirm({ title: '前往送审记录？', message: '如记录中没有此次送审，需重新填写并提交。填写的内容不会保留。', confirmText: '前往', variant: 'warning' })
      .then((yes) => { if (yes) { guardRef.current = null; goHome(); } }),
  };

  const spinner = <div className="flex flex-1 items-center justify-center"><CircleNotch size={28} className="animate-spin text-slate-300" /></div>;
  const failed = (
    <div className="flex-1 min-h-0 overflow-y-auto px-6 py-20 text-center">
      <p role="alert" className="text-sm text-slate-600">{error}</p>
      <button type="button" onClick={() => identity && void reload(identity)} className={`${INLINE_BUTTON_CLASS} mt-4`}>重试</button>
      {identity?.kind === 'discord' && <button type="button" onClick={logout} className={`${INLINE_BUTTON_CLASS} ml-3 mt-4`}>退出登录</button>}
    </div>
  );

  const renderPage = () => {
    if (!ctx || !identity) return null;
    if (page.kind === 'package') {
      return (
        <>
          {/* 从「App 制作」直接进来时还没拉过进度：拉不到也能填，但要说明，账号被限制之类的原因也在这里 */}
          {!overview && error && (
            <div className="shrink-0 px-4 pt-4">
              <p role="alert" className={CALLOUT_DANGER_CLASS}>{error}</p>
              <button type="button" onClick={() => void reload(identity)} disabled={loading} className={`${INLINE_BUTTON_CLASS} mt-2`}>重试</button>
            </div>
          )}
          <CustomAppPackageForm ctx={ctx} initialPackage={page.pkg} appId={page.appId} initialNotes={page.notes} />
        </>
      );
    }
    if (!overview) return error ? failed : spinner;
    if (page.kind === 'home') {
      return (
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3" style={SUBMIT_BOTTOM_STYLE}>
          {error && <p role="alert" className={CALLOUT_DANGER_CLASS}>{error}</p>}
          <HomePage identity={identity} overview={overview} onOpen={setPage} onLogout={logout} />
        </div>
      );
    }
    if (!app) return <p className="flex-1 pt-20 text-center text-sm text-slate-500">未找到此 App，可能已被删除。</p>;
    if (page.kind === 'screenshots') return <CustomAppScreenshotsForm ctx={ctx} app={app} />;
    if (page.kind === 'description') return <DescriptionPage ctx={ctx} app={app} initialText={page.text} />;
    return (
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3" style={SUBMIT_BOTTOM_STYLE}>
        {/* 删除要等一阵，这期间可能已经去了别的页面，那边填着的内容不能清掉 */}
        <AppPage ctx={ctx} app={app} reloadError={error} onOpen={setPage} onChanged={refresh} onDeleted={() => setPage((now) => (now.kind === 'app' && now.appId === app.appId ? { kind: 'home' } : now))} />
      </div>
    );
  };

  return (
    <div className="sully-side-inset absolute inset-0 flex flex-col bg-slate-50 text-slate-800" role="region" aria-label="应用内送审">
      <div className="sully-side-bleed z-10 shrink-0 border-b border-slate-100/60 bg-white/80 backdrop-blur-xl" style={{ paddingTop: 'var(--chrome-top)' }}>
        <div className="flex short-kb:hidden h-14 items-center gap-2 px-4">
          <BackButton onClick={back} className="text-slate-600" />
          <h1 className="min-w-0 flex-1 truncate text-lg font-semibold tracking-tight text-slate-800">{gate.status === 'ready' ? TITLE[page.kind] : '我的送审'}</h1>
          {gate.status === 'ready' && page.kind === 'home' && overview && (
            <button type="button" onClick={() => identity && void reload(identity)} disabled={loading} aria-label="刷新" className="grid h-10 w-10 place-items-center rounded-full text-slate-600 active:bg-slate-100 disabled:opacity-50"><ArrowClockwise size={20} className={loading ? 'animate-spin' : ''} /></button>
          )}
        </div>
      </div>
      {gate.status === 'checking' && spinner}
      {gate.status === 'closed' && (
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-20 text-center">
          <p role="alert" className="text-sm text-slate-600">{gate.message}</p>
          <button type="button" onClick={() => void enter()} className={`${MODAL_SECONDARY_BUTTON_CLASS} mx-auto mt-4 !w-auto`}>重试</button>
        </div>
      )}
      {gate.status === 'identity' && <CustomAppSubmitIdentityPage discordLogin={gate.discordLogin} reason={gate.reason} onReady={() => void enter()} />}
      {/* 填到一半凭证失效时只藏起来不卸载，确认完身份接着填 */}
      <div className={gate.status === 'ready' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>{renderPage()}</div>
      {confirmDialog}
    </div>
  );
};

export default CustomAppSubmitCenter;
