// 应用市场：浏览、搜索和安装过审且作者同意公开的 App。设计见 docs/custom-apps.md「应用市场」。
// 安装走链接安装那一条路（fetchReviewedCustomAppPackage：对名单、下载、重算指纹），下载到的包照样进安装页，看过权限和源码再装。
// 带敏感标签的默认不列、也搜不到，展开状态只在这里记着，离开就收起；iOS 包里整个不列。
import React, { useEffect, useRef, useState } from 'react';
import AppMarketDetail from '../components/customApps/AppMarketDetail';
import AppMarketHome from '../components/customApps/AppMarketHome';
import type { AppMarketActions } from '../components/customApps/AppMarketParts';
import CustomAppInstallPage from '../components/customApps/CustomAppInstallPage';
import CustomAppSubmitEntry from '../components/customApps/CustomAppSubmitEntry';
import BackButton from '../components/os/BackButton';
import { useOS } from '../context/OSContext';
import { useLocalBackHandler } from '../hooks/useLocalBackHandler';
import { useOnlineRetry } from '../hooks/useOnlineRetry';
import { trackCustomAppCatalogOpened, trackCustomAppImport, trackCustomAppLinkInstall, trackCustomAppShare } from '../utils/customAppAnalytics';
import { fetchCustomAppCatalog, readStoredCustomAppCatalog, type CustomAppCatalog, type CustomAppCatalogEntry } from '../utils/customApps/catalog';
import { CustomAppLinkError, fetchReviewedCustomAppPackage } from '../utils/customApps/installLink';
import { loadInstalledCustomApps, useInstalledCustomApps } from '../utils/customApps/installed';
import { customAppInstallLink } from '../utils/customApps/review';
import type { CustomAppPackage } from '../utils/customApps/types';
import { packageHas } from '../utils/iosPackage';

/** entry 是点进来时的那一份，目录里还有这个 App 时按最新的显示。 */
type Page = { kind: 'detail'; entry: CustomAppCatalogEntry } | { kind: 'install'; pkg: CustomAppPackage };

const AppMarketApp: React.FC = () => {
  const { closeApp, openCustomApp, addToast } = useOS();
  const list = useInstalledCustomApps();
  // 已装列表读不出来时按没装显示，不能让按钮一直空着
  const [listFailed, setListFailed] = useState(false);
  useEffect(() => { loadInstalledCustomApps().catch((error) => { console.warn('[customApps] 应用市场读取已安装列表失败', error); setListFailed(true); }); }, []);
  const installed = { apps: list.apps, loaded: list.loaded || listFailed };

  /** 正在下载的那一个。 */
  const downloadingRef = useRef<{ entry: CustomAppCatalogEntry; controller: AbortController } | null>(null);

  // 先显示本机存的，再拉新的；拉不到就留着本机那份
  const [catalog, setCatalog] = useState<CustomAppCatalog | null>(readStoredCustomAppCatalog);
  const [loading, setLoading] = useState(true);
  /** 上次没拉到，显示的是本机存的。 */
  const [stale, setStale] = useState(false);
  // 同时拉了两次时只用后一次的
  const loadRef = useRef(0);
  const load = async (first: boolean) => {
    const ticket = ++loadRef.current;
    setLoading(true);
    const fresh = await fetchCustomAppCatalog();
    const shown = fresh ?? readStoredCustomAppCatalog();
    if (first) trackCustomAppCatalogOpened(fresh ? 'fresh' : shown ? 'stored' : 'none');
    if (ticket !== loadRef.current) return;
    // 正在按旧目录下载的那一个有了新版本，或已经不在目录里：停下，由用户按新的再点
    const target = downloadingRef.current?.entry;
    if (target && !shown?.apps.some((entry) => entry.fingerprint === target.fingerprint)) {
      cancelDownload();
      setDownload(null);
    }
    setCatalog(shown);
    setStale(!fresh);
    setLoading(false);
  };
  useOnlineRetry(stale, () => void load(false));
  useEffect(() => { void load(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [showSensitive, setShowSensitive] = useState(false);
  const plain = catalog?.apps.filter((entry) => entry.contentFlags.length === 0) ?? null;
  const sensitive = packageHas('restrictedCustomApps') ? catalog?.apps.filter((entry) => entry.contentFlags.length > 0) ?? [] : [];

  // 盖在首页上的几页，最后一个是正在看的。下面的都挂着、只是看不见，返回时搜索词和滚动位置还在
  const [stack, setStack] = useState<Page[]>([]);
  const page = stack[stack.length - 1];
  /** 送审页也盖在首页上面。 */
  const [submitting, setSubmitting] = useState(false);

  const [download, setDownload] = useState<AppMarketActions['download']>(null);
  /** 再点一次、换页或离开应用市场都是取消，和链接安装弹窗的规矩一样。 */
  const cancelDownload = () => {
    if (!downloadingRef.current) return;
    downloadingRef.current.controller.abort();
    downloadingRef.current = null;
    trackCustomAppLinkInstall('catalog', 'cancelled');
  };
  useEffect(() => cancelDownload, []); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (next: (pages: Page[]) => Page[]) => {
    cancelDownload();
    setDownload(null);
    setStack(next);
  };
  const back = () => go((pages) => pages.slice(0, -1));
  useLocalBackHandler(() => { back(); return true; }, 20, stack.length > 0);

  const get = async (entry: CustomAppCatalogEntry) => {
    const { appId } = entry;
    if (downloadingRef.current) {
      cancelDownload();
      setDownload(null);
      return;
    }
    const controller = new AbortController();
    downloadingRef.current = { entry, controller };
    setDownload({ appId });
    try {
      const pkg = await fetchReviewedCustomAppPackage(entry.fingerprint, controller.signal);
      if (controller.signal.aborted) return;
      downloadingRef.current = null;
      trackCustomAppLinkInstall('catalog', 'review');
      trackCustomAppImport('review', 'catalog');
      go((pages) => [...pages, { kind: 'install', pkg }]);
    } catch (caught) {
      if (controller.signal.aborted) return;
      downloadingRef.current = null;
      const failure = caught instanceof CustomAppLinkError ? caught : null;
      console.warn(`[customApps] 应用市场下载失败，应用 ${appId}`, caught);
      trackCustomAppLinkInstall('catalog', failure?.reason ?? 'download-failed');
      setDownload({ appId, error: { message: failure?.message ?? '下载失败，请稍后再试', revokeReason: failure?.revokeReason } });
    }
  };

  const copyLink = ({ fingerprint }: CustomAppCatalogEntry) => {
    // 非安全上下文里没有 clipboard，按失败处理
    (navigator.clipboard?.writeText(customAppInstallLink(fingerprint)) ?? Promise.reject(new Error('此环境没有 clipboard'))).then(
      () => { trackCustomAppShare('link', 'done', 'reviewed'); addToast('已复制安装链接', 'success'); },
      (error) => { console.warn('[customApps] 复制安装链接失败', error); trackCustomAppShare('link', 'failed', 'reviewed'); addToast('复制失败', 'error'); },
    );
  };

  const market: AppMarketActions = {
    installed,
    download,
    onGet: (entry) => void get(entry),
    onOpen: (appId) => openCustomApp(appId),
    onSelect: (entry) => go((pages) => [...pages, { kind: 'detail', entry }]),
  };

  return (
    <div className="relative h-full w-full bg-slate-50">
      <div className={`h-full ${page || submitting ? 'invisible' : ''}`}>
        <AppMarketHome
          plain={plain}
          sensitive={sensitive}
          loading={loading}
          onRetry={() => void load(false)}
          showSensitive={showSensitive}
          onToggleSensitive={() => setShowSensitive((shown) => !shown)}
          market={market}
          onBack={closeApp}
          trailing={
            // 送审页里能改展示、删除、发新版本，关掉时重拉一次目录
            <CustomAppSubmitEntry from="market" onClosed={() => { setSubmitting(false); void load(false); }}>
              {(open) => (
                <button
                  type="button"
                  onClick={() => { go((pages) => pages); setSubmitting(true); open(); }}
                  className="relative before:absolute before:inset-x-0 before:-inset-y-1 flex h-8 shrink-0 items-center justify-center rounded-full bg-primary-light px-3.5 text-[13px] font-bold text-primary-text active:scale-95 transition-transform"
                >
                  我的送审
                </button>
              )}
            </CustomAppSubmitEntry>
          }
        />
      </div>
      {stack.map((item, index) => item.kind === 'detail' && (
        <div key={index} className={`sully-side-inset absolute inset-0 ${item === page ? '' : 'invisible'}`}>
          <AppMarketDetail
            // iOS 包里 sensitive 是空的：新目录把这个 App 标成敏感时，留着点进来时的那一份，不换成敏感版的内容
            entry={[...(plain ?? []), ...sensitive].find((entry) => entry.appId === item.entry.appId) ?? item.entry}
            entries={[...(plain ?? []), ...(showSensitive ? sensitive : [])]}
            market={market}
            onCopyLink={copyLink}
            onBack={back}
          />
        </div>
      ))}
      {page?.kind === 'install' && (
        <div className="sully-side-inset absolute inset-0 flex flex-col bg-slate-50">
          <div className="sully-side-bleed z-10 shrink-0 border-b border-slate-100 bg-white" style={{ paddingTop: 'var(--chrome-top)' }}>
            <div className="flex h-12 items-center gap-2 px-4">
              <BackButton onClick={back} className="text-slate-600" />
              <h1 className="min-w-0 flex-1 truncate text-lg font-semibold tracking-tight text-slate-800">安装 App</h1>
            </div>
          </div>
          <CustomAppInstallPage pkg={page.pkg} origin="catalog" onCancel={back} onInstalled={back} />
        </div>
      )}
    </div>
  );
};

export default AppMarketApp;
