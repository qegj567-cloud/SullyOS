// 应用管理的「浏览 App」：列出过审且作者同意公开的 App，点进去看详情、安装。设计见 docs/custom-apps.md「安装与分享」。
// 目录里的文字、图标和截图来自审核后端，不可信：文字只当纯文本显示，图片只进 <img src>；图标取不到换成名字首字，截图取不到就不显示。
// 安装走链接安装那一条路（fetchReviewedCustomAppPackage：对名单、下载、重算指纹），下载到的包照样进安装页。
// 带敏感标签的 App 默认折叠，点开才列出；展开状态只在这一页里，离开就收起。iOS 包里整个不列。
import React, { useEffect, useRef, useState } from 'react';
import { CaretRight, CircleNotch } from '@phosphor-icons/react';
import { formatBytes } from '../../utils/format';
import {
  customAppCatalogIconUrl,
  customAppCatalogInstallState,
  customAppCatalogScreenshotUrl,
  fetchCustomAppCatalog,
  readStoredCustomAppCatalog,
  type CustomAppCatalog as Catalog,
  type CustomAppCatalogEntry,
} from '../../utils/customApps/catalog';
import { CustomAppLinkError, fetchReviewedCustomAppPackage } from '../../utils/customApps/installLink';
import type { CustomAppSummary } from '../../utils/customApps/installed';
import type { CustomAppPackage } from '../../utils/customApps/types';
import { trackCustomAppCatalogOpened, trackCustomAppLinkInstall } from '../../utils/customAppAnalytics';
import { customAppInitial } from './CustomAppIcon';
import CustomAppFlagBadges from './CustomAppFlagBadges';
import { packageHas } from '../../utils/iosPackage';

const card = 'rounded-2xl bg-white border border-slate-100 p-4';

const CatalogIcon: React.FC<{ entry: CustomAppCatalogEntry; className: string }> = ({ entry, className }) => {
  const [failed, setFailed] = useState(false);
  return failed
    ? <div className={`${className} bg-slate-200 text-slate-600 font-bold flex items-center justify-center shrink-0`}>{customAppInitial(entry.name)}</div>
    : <img src={customAppCatalogIconUrl(entry.fingerprint)} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className={`${className} object-cover shrink-0 bg-slate-100`} />;
};

const CatalogScreenshot: React.FC<{ sha256: string }> = ({ sha256 }) => {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return <img src={customAppCatalogScreenshotUrl(sha256)} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-64 w-auto max-w-none shrink-0 snap-start rounded-2xl border border-slate-100 bg-slate-100 object-cover" />;
};

const STATE_LABEL = { install: '安装', installed: '已安装', update: '更新' } as const;

const CatalogDetail: React.FC<{ entry: CustomAppCatalogEntry; installed: CustomAppSummary[]; onPackage(pkg: CustomAppPackage): void }> = ({ entry, installed, onPackage }) => {
  const state = customAppCatalogInstallState(entry, installed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; revokeReason?: string } | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  // 下载中离开详情页就是取消，和链接安装弹窗的规矩一样
  useEffect(() => () => {
    if (!controllerRef.current) return;
    controllerRef.current.abort();
    controllerRef.current = null;
    trackCustomAppLinkInstall('catalog', 'cancelled');
  }, []);

  const install = async () => {
    const controller = new AbortController();
    controllerRef.current = controller;
    setBusy(true);
    setError(null);
    try {
      const pkg = await fetchReviewedCustomAppPackage(entry.fingerprint, controller.signal);
      if (controller.signal.aborted) return;
      controllerRef.current = null;
      trackCustomAppLinkInstall('catalog', 'review');
      onPackage(pkg);
    } catch (caught) {
      if (controller.signal.aborted) return;
      const failure = caught instanceof CustomAppLinkError ? caught : null;
      trackCustomAppLinkInstall('catalog', failure?.reason ?? 'download-failed');
      setError(failure ? { message: failure.message, revokeReason: failure.revokeReason } : { message: '下载失败，请稍后再试' });
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
      setBusy(false);
    }
  };

  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
        <div className={`${card} flex items-center gap-3`}>
          <CatalogIcon entry={entry} className="w-14 h-14 rounded-2xl text-2xl" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-semibold text-slate-800">{entry.name}</p>
            <p className="mt-0.5 truncate text-xs text-slate-500">{entry.author} · v{entry.version}</p>
            <p className="mt-0.5 text-xs text-slate-400">{formatBytes(entry.zipBytes) || '0 B'}</p>
            <CustomAppFlagBadges flags={entry.contentFlags} />
          </div>
        </div>
        {entry.screenshots.length > 0 && (
          <div className="-mx-4 flex gap-2 overflow-x-auto snap-x snap-mandatory scroll-px-4 px-4">
            {entry.screenshots.map((sha256) => <CatalogScreenshot key={sha256} sha256={sha256} />)}
          </div>
        )}
        {entry.description && <p className={`${card} text-sm text-slate-600 whitespace-pre-wrap break-words`}>{entry.description}</p>}
        {error && (
          <div className="px-1">
            <p className="text-xs font-bold text-red-500">{error.message}</p>
            {error.revokeReason?.trim() && (
              <div className="mt-2 rounded-xl bg-white border border-slate-100 px-3 py-2">
                <p className="text-xs font-bold text-slate-500">撤销原因</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-xs text-slate-700">{error.revokeReason}</p>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="sully-side-bleed shrink-0 border-t border-slate-100 bg-white p-4">
        <button
          onClick={() => void install()}
          disabled={busy || state === 'installed'}
          className="w-full py-3 rounded-2xl bg-primary-fill text-sm font-bold text-on-primary active:scale-[0.98] transition-transform disabled:opacity-40"
        >
          {busy ? '正在下载…' : STATE_LABEL[state]}
        </button>
      </div>
    </>
  );
};

interface Props {
  installed: CustomAppSummary[];
  /** 正在看的那一个；没有就是列表。由应用管理记着，返回键先回列表。 */
  selected?: CustomAppCatalogEntry;
  onSelect(entry: CustomAppCatalogEntry): void;
  /** 下载到、核对过的包，进安装页。 */
  onPackage(pkg: CustomAppPackage): void;
}

const CustomAppCatalog: React.FC<Props> = ({ installed, selected, onSelect, onPackage }) => {
  // 先显示本机存的，再拉新的；拉不到就留着本机那份
  const [catalog, setCatalog] = useState<Catalog | null>(readStoredCustomAppCatalog);
  const [loading, setLoading] = useState(true);
  const aliveRef = useRef(true);
  useEffect(() => () => { aliveRef.current = false; }, []);

  const load = async (first: boolean) => {
    setLoading(true);
    const fresh = await fetchCustomAppCatalog();
    const shown = fresh ?? readStoredCustomAppCatalog();
    if (first) trackCustomAppCatalogOpened(fresh ? 'fresh' : shown ? 'stored' : 'none');
    if (!aliveRef.current) return;
    setCatalog(shown);
    setLoading(false);
  };
  useEffect(() => { void load(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 列表下方展开带标的那几个；只在这一页里记着，从详情返回还在，离开浏览页就收起
  const [showSensitive, setShowSensitive] = useState(false);

  if (selected) return <CatalogDetail key={selected.fingerprint} entry={selected} installed={installed} onPackage={onPackage} />;

  const plain = catalog?.apps.filter((entry) => entry.contentFlags.length === 0) ?? [];
  const sensitive = packageHas('restrictedCustomApps') ? catalog?.apps.filter((entry) => entry.contentFlags.length > 0) ?? [] : [];

  const row = (entry: CustomAppCatalogEntry) => {
    const state = customAppCatalogInstallState(entry, installed);
    return (
      <button key={entry.fingerprint} onClick={() => onSelect(entry)} className="w-full flex items-center gap-3 rounded-2xl bg-white border border-slate-100 p-3 text-left active:bg-slate-50">
        <CatalogIcon entry={entry} className="w-11 h-11 rounded-xl text-lg" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="min-w-0 truncate text-sm font-semibold text-slate-800">{entry.name}</span>
            {state !== 'install' && <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">{STATE_LABEL[state]}</span>}
          </div>
          <p className="mt-0.5 truncate text-xs text-slate-400">{entry.author}</p>
          {entry.description && <p className="mt-0.5 truncate text-xs text-slate-500">{entry.description}</p>}
          <CustomAppFlagBadges flags={entry.contentFlags} />
        </div>
        <CaretRight size={16} className="shrink-0 text-slate-300" />
      </button>
    );
  };

  const sensitiveToggle = (
    <button onClick={() => setShowSensitive((shown) => !shown)} className="rounded-full bg-slate-100 px-4 py-1.5 text-xs font-bold text-slate-600 active:scale-95 transition-transform">
      {showSensitive ? '收起敏感内容' : `显示敏感内容（${sensitive.length} 个）`}
    </button>
  );

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2">
      {!catalog ? (
        loading ? (
          <div className="flex justify-center py-20"><CircleNotch size={28} className="text-slate-300 animate-spin" /></div>
        ) : (
          <div className="py-20 text-center">
            <p className="text-sm text-slate-500">加载失败</p>
            <button onClick={() => void load(false)} className="mt-3 rounded-full bg-slate-100 px-4 py-1.5 text-xs font-bold text-slate-600 active:scale-95 transition-transform">重试</button>
          </div>
        )
      ) : plain.length === 0 && sensitive.length === 0 ? (
        <p className="py-20 text-center text-sm text-slate-500">暂无 App</p>
      ) : plain.length === 0 && !showSensitive ? (
        <div className="py-20 text-center">
          <p className="text-sm text-slate-500">仅有敏感内容</p>
          <div className="mt-3">{sensitiveToggle}</div>
        </div>
      ) : (
        <>
          {plain.map(row)}
          {sensitive.length > 0 && <div className="flex justify-center py-2">{sensitiveToggle}</div>}
          {showSensitive && sensitive.map(row)}
        </>
      )}
    </div>
  );
};

export default CustomAppCatalog;
