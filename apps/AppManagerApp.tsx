// 应用管理：安装和管理自定义 App 的唯一入口。设计见 docs/custom-apps.md「应用管理」。
// 包里的名字、作者、描述、图标都不可信：只当纯文本显示，图标只进 <img src>。
// 过没过审只看包的指纹在审核名单里的状态（docs/custom-apps.md「审核」），列表页和安装页打开时各拉一次名单。
// 包从四条路进安装页：选文件、协同工作做的、用安装链接下载的过审包、在「浏览 App」里点的（docs/custom-apps.md「安装的几条路」）。
// iOS 包只装得了、跑得了过审的 App：没有「导入 App 包」和开发文档，从备份带来的未审 App 能看、能导出、能卸载，不能打开。
// 内置应用的停用和启用也在这里，见 docs/builtin-app-toggle.md。
// 敏感标签不存进已装记录，显示时拿指纹对本机存的名单现查。iOS 包里带标的记作未审，同样变淡、打不开，行上显示标签而不是「未经审核」。
import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { CaretRight, CircleNotch, DownloadSimple, GlobeHemisphereWest, LinkSimple, PencilSimple, SquaresFour, Storefront } from '@phosphor-icons/react';
import { useOS } from '../context/OSContext';
import { DB } from '../utils/db';
import { formatBytes } from '../utils/format';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import { useLocalBackHandler } from '../hooks/useLocalBackHandler';
import { readCustomAppPackage } from '../utils/customApps/package';
import {
  clearCustomAppData,
  installCustomApp,
  resetCustomAppIcon,
  setCustomAppDisabled,
  setCustomAppIcon,
  setCustomAppQuota,
  uninstallCustomApp,
  useInstalledCustomApps,
  type CustomAppSummary,
} from '../utils/customApps/installed';
import type { CustomAppPackage, InstalledCustomApp } from '../utils/customApps/types';
import { trackCustomAppGuideDownload, trackCustomAppIconChanged, trackCustomAppImport, trackCustomAppShare, trackCustomAppUninstalled, type CustomAppImportOrigin, type CustomAppLinkEntry } from '../utils/customAppAnalytics';
import { CUSTOM_APP_DEV_GUIDE_DOWNLOAD } from '../utils/customApps/devGuide';
import { shareOrDownloadBlob } from '../utils/shareExport';
import { processImage } from '../utils/file';
import { useCropPicker } from '../components/os/ImageCropDialog';
import CustomAppIcon from '../components/customApps/CustomAppIcon';
import CustomAppPermissions from '../components/customApps/CustomAppPermissions';
import CustomAppWidgetList from '../components/customApps/CustomAppWidgetList';
import { removeCustomAppWidgetsPatch } from '../utils/launcherLayout';
import CustomAppSource from '../components/customApps/CustomAppSource';
import SettingsSelect from '../components/settings/SettingsSelect';
import Switch from '../components/os/Switch';
import BackButton from '../components/os/BackButton';
import CustomAppGrants from '../components/customApps/CustomAppGrants';
import CustomAppWriteLog from '../components/customApps/CustomAppWriteLog';
import CustomAppReportPanel from '../components/customApps/CustomAppReportPanel';
import CustomAppLinkInstall from '../components/customApps/CustomAppLinkInstall';
import Modal from '../components/os/Modal';
import { buildCustomAppPackageExport } from '../utils/customApps/packageExport';
import { listCustomAppWrites } from '../utils/customApps/writes';
import { customAppContentFlags, customAppFingerprint, customAppInstallLink, type CustomAppContentFlag } from '../utils/customApps/review';
import { readStoredCustomAppReviewList } from '../utils/customApps/reviewList';
import { refreshCustomAppReview } from '../utils/customApps/reviewSync';
import { CustomAppInstallRefusedError, canOpenCustomApp, reviewSourceOf } from '../utils/customApps/installed';
import { packageHas } from '../utils/iosPackage';
import BuiltinAppList from '../components/settings/BuiltinAppList';
import CustomAppNetworkProxy from '../components/customApps/CustomAppNetworkProxy';
import CustomAppCatalog from '../components/customApps/CustomAppCatalog';
import CustomAppFlagBadges from '../components/customApps/CustomAppFlagBadges';
import type { CustomAppCatalogEntry } from '../utils/customApps/catalog';

const MB = 1024 * 1024;
const QUOTA_STEPS_MB = [5, 10, 20, 50, 100, 200];

type Page = { kind: 'list' }
  | { kind: 'install'; pkg: CustomAppPackage; origin: CustomAppImportOrigin }
  | { kind: 'detail'; id: string }
  // 浏览 App；selected 是正在看的那一个
  | { kind: 'catalog'; selected?: CustomAppCatalogEntry }
  | { kind: 'builtin' }
  | { kind: 'proxy' };

const card = 'rounded-2xl bg-white border border-slate-100 p-4';
const sectionTitle = 'mb-2 text-xs font-bold text-slate-500';
const rowButton = 'w-full flex items-center justify-between rounded-2xl bg-white border border-slate-100 px-4 py-3.5 text-sm text-slate-700 active:bg-slate-50';

const UnreviewedBadge = () => (
  <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">未经审核</span>
);

/** 已装 App 带的敏感标签：拿指纹对本机存的名单现查；指纹还没算过的当没有。 */
const installedFlags = (app: CustomAppSummary, list = readStoredCustomAppReviewList()): CustomAppContentFlag[] =>
  app.fingerprint ? customAppContentFlags(app.fingerprint, list) : [];

/** 名字、作者、版本，安装页和详情页的头部。详情页传 onIconClick：点图标就是换图标；note 放在作者那行下面。 */
const AppHeading: React.FC<{ name: string; icon: string; author: string; version: string; unreviewed: boolean; flags: readonly CustomAppContentFlag[]; onIconClick?: () => void; note?: React.ReactNode; children?: React.ReactNode }> = ({ name, icon, author, version, unreviewed, flags, onIconClick, note, children }) => (
  <div className={`${card} flex items-center gap-3`}>
    {onIconClick ? (
      <button onClick={onIconClick} aria-label="更换图标" className="relative shrink-0 active:scale-95 transition-transform">
        <CustomAppIcon name={name} icon={icon} className="w-14 h-14 rounded-2xl text-2xl" />
        <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border border-slate-100 bg-white text-slate-500 shadow-sm">
          <PencilSimple size={11} weight="bold" />
        </span>
      </button>
    ) : <CustomAppIcon name={name} icon={icon} className="w-14 h-14 rounded-2xl text-2xl" />}
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-1.5">
        <span className="min-w-0 truncate text-base font-semibold text-slate-800">{name}</span>
        {unreviewed && <UnreviewedBadge />}
      </div>
      <p className="mt-0.5 truncate text-xs text-slate-500">{author} · v{version}</p>
      <CustomAppFlagBadges flags={flags} />
      {note}
    </div>
    {children}
  </div>
);

const Description: React.FC<{ text: string }> = ({ text }) => text.trim()
  ? <p className={`${card} text-sm text-slate-600 whitespace-pre-wrap break-words`}>{text}</p>
  : null;

/** 安装页：只告知，不授权。 */
const InstallPage: React.FC<{ pkg: CustomAppPackage; existing?: CustomAppSummary; busy: boolean; onViewSource: () => void; onInstall: () => void; onCancel: () => void }> = ({ pkg, existing, busy, onViewSource, onInstall, onCancel }) => {
  const { manifest } = pkg;
  // 按这个包的指纹对名单；进页面时拉一次新的，没拉到就用本机存的。安装时按同一份本机名单定来源。核对出结果之前按未审显示
  const [reviewed, setReviewed] = useState(false);
  const [flags, setFlags] = useState<CustomAppContentFlag[]>([]);
  useEffect(() => {
    let alive = true;
    const fingerprint = customAppFingerprint(pkg);
    const check = () => fingerprint.then((value) => {
      if (!alive) return;
      const list = readStoredCustomAppReviewList();
      setReviewed(reviewSourceOf(value, list) === 'reviewed');
      setFlags(customAppContentFlags(value, list));
    }, () => {});
    void check();
    void refreshCustomAppReview().catch(() => {}).then(check);
    return () => { alive = false; };
  }, [pkg]);
  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
        {existing && (
          <p className="rounded-2xl bg-amber-50 border border-amber-100 px-4 py-3 text-sm text-amber-800 break-words">
            将替换已安装的「{existing.name}」（{existing.version} → {manifest.version}），它的数据会保留
          </p>
        )}
        <AppHeading name={manifest.name} icon={pkg.icon} author={manifest.author} version={manifest.version} unreviewed={!reviewed && flags.length === 0} flags={flags} />
        {!reviewed && <p className="px-1 text-xs text-slate-500">此 App 未经审核。</p>}
        <Description text={manifest.description} />
        <section className={card}>
          <h2 className={sectionTitle}>所需权限</h2>
          <CustomAppPermissions permissions={manifest.permissions} requiredPermissions={manifest.requiredPermissions} modelPurposes={manifest.modelPurposes} writePurposes={manifest.writePurposes} imageUrls={manifest.imageUrls} requests={manifest.requests} secrets={manifest.secrets} shortcuts={manifest.shortcuts} />
        </section>
        {!!manifest.widgets?.length && (
          <section className={card}>
            <h2 className={sectionTitle}>桌面组件</h2>
            <CustomAppWidgetList widgets={manifest.widgets} />
          </section>
        )}
        <button onClick={onViewSource} className={rowButton}>
          查看源码 <CaretRight size={16} className="text-slate-400" />
        </button>
      </div>
      <div className="sully-side-bleed shrink-0 flex gap-3 border-t border-slate-100 bg-white p-4">
        <button onClick={onCancel} disabled={busy} className="flex-1 py-3 rounded-2xl bg-slate-100 text-sm font-bold text-slate-600 active:scale-[0.98] transition-transform disabled:opacity-40">取消</button>
        <button onClick={onInstall} disabled={busy} className="flex-1 py-3 rounded-2xl bg-primary-fill text-sm font-bold text-on-primary active:scale-[0.98] transition-transform disabled:opacity-40">
          {busy ? '正在安装…' : existing ? '更新' : '安装'}
        </button>
      </div>
    </>
  );
};

/** 详情页：打开、存储、停用、权限、授权、写入记录、源码、清空数据、卸载。 */
const DetailPage: React.FC<{ app: CustomAppSummary; onViewSource: () => void; onUninstalled: () => void }> = ({ app, onViewSource, onUninstalled }) => {
  const { addToast, openCustomApp, theme, updateTheme } = useOS();
  const { requestConfirm, confirmDialog } = useConfirmDialog();
  // null：还在读
  const [usage, setUsage] = useState<number | null>(null);
  const [usageVersion, setUsageVersion] = useState(0);
  const [reporting, setReporting] = useState(false);
  // 过审的 App 分享时先选复制链接还是导出文件
  const [sharing, setSharing] = useState(false);
  const [exporting, setExporting] = useState(false);
  useLocalBackHandler(() => { setSharing(false); return true; }, 40, sharing);

  useEffect(() => {
    let alive = true;
    setUsage(null);
    DB.getCustomAppDataUsage(app.id).then((used) => { if (alive) setUsage(used); }, () => { if (alive) setUsage(null); });
    return () => { alive = false; };
  }, [app.id, usageVersion]);

  const quotaMb = app.storageQuotaBytes / MB;
  const quotaOptions = [...new Set([...QUOTA_STEPS_MB, quotaMb])].sort((a, b) => a - b)
    .map((mb) => ({ value: String(mb), label: `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB` }));

  const run = async (action: () => Promise<void>, failure: string) => {
    try { await action(); return true; } catch (error) { console.warn(`[customApps] ${failure}，应用 ${app.id}`, error); addToast(failure, 'error'); return false; }
  };

  const iconPicker = useCropPicker('自定义应用图标', async file => {
    // 图标只有一格大，256 够用；动图不经压缩，过大的由 setCustomAppIcon 拒掉。
    await setCustomAppIcon(app.id, await processImage(file, { maxWidth: 256 }));
    trackCustomAppIconChanged(false);
  }, { skipTransparent: true });
  const resetIcon = async () => {
    if (await run(() => resetCustomAppIcon(app.id), '修改失败，请稍后再试')) trackCustomAppIconChanged(true);
  };

  const clearData = async () => {
    const confirmed = await requestConfirm({
      title: `清空「${app.name}」的数据？`,
      message: '将删除该 App 存储的全部数据，删除后无法恢复。App 本身保留。',
      confirmText: '清空',
    });
    if (!confirmed) return;
    if (await run(() => clearCustomAppData(app.id), '清空失败，请稍后再试')) {
      setUsageVersion((n) => n + 1);
      addToast('数据已清空', 'success');
    }
  };

  const flags = installedFlags(app);
  // iOS 包只跑过审的 App（从网页版备份带来的未审 App 留着，能导出、能卸载）
  const canOpen = canOpenCustomApp(app);
  // 没过审的没有安装链接，只能传文件；指纹还没算过的（刚恢复备份）也按没过审处理
  const reviewedFingerprint = app.source === 'reviewed' ? app.fingerprint : undefined;

  // 导出的包重新导入能算回同一个指纹：过审的 App 传给别人，对方装上照样是过审的
  const exportPackage = async () => {
    setSharing(false);
    setExporting(true);
    try {
      const row = await DB.getCustomApp(app.id);
      if (!row) throw new Error('missing');
      const { blob, fileName } = await buildCustomAppPackageExport(row);
      const result = await shareOrDownloadBlob({ blob, fileName });
      trackCustomAppShare('file', result === 'cancelled' ? 'cancelled' : 'done', app.source);
    } catch {
      trackCustomAppShare('file', 'failed', app.source);
      addToast('导出失败，请稍后再试', 'error');
    } finally {
      setExporting(false);
    }
  };

  const copyInstallLink = (fingerprint: string) => {
    setSharing(false);
    // 非安全上下文里没有 clipboard，按失败处理
    (navigator.clipboard?.writeText(customAppInstallLink(fingerprint)) ?? Promise.reject()).then(
      () => { trackCustomAppShare('link', 'done', app.source); addToast('已复制安装链接', 'success'); },
      () => { trackCustomAppShare('link', 'failed', app.source); addToast('复制失败', 'error'); },
    );
  };

  const uninstall = async () => {
    // 读不出写入记录时照常卸载，只是少一句提示。不看现在申请没申请 write：更新前写下的记录也算
    const pendingWrites = await listCustomAppWrites(app.id).then((list) => list.filter((record) => record.undoneAt === undefined).length, () => 0);
    const confirmed = await requestConfirm({
      title: `卸载「${app.name}」？`,
      message: pendingWrites > 0
        ? `App 及其全部数据将一并删除，无法恢复。还有 ${pendingWrites} 笔写入未撤销，卸载后写入记录一并删除，已写入的内容保留。`
        : 'App 及其全部数据将一并删除，无法恢复。',
      confirmText: '卸载',
    });
    if (!confirmed) return;
    if (await run(() => uninstallCustomApp(app.id), '卸载失败，请稍后再试')) {
      // 它的桌面组件一起清掉：两个方向的布局和组件页里的实例、坐标都删，重装也不会自己回来（组件数据已随卸载删了）
      const widgets = removeCustomAppWidgetsPatch(theme, app.id);
      if (widgets) void updateTheme(widgets).catch((error) => console.warn('[customApps] 清理桌面组件失败', error));
      trackCustomAppUninstalled();
      addToast(`已卸载「${app.name}」`, 'success');
      onUninstalled();
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
      <AppHeading
        name={app.name}
        icon={app.icon}
        author={app.author}
        version={app.version}
        unreviewed={app.source === 'file' && flags.length === 0}
        flags={flags}
        onIconClick={iconPicker.open}
        note={app.iconCustomized && (
          <button onClick={() => void resetIcon()} className="mt-1 text-xs font-bold text-slate-400 active:opacity-60">恢复原图标</button>
        )}
      >
        <button
          onClick={() => openCustomApp(app.id)}
          disabled={!canOpen}
          className="shrink-0 rounded-full bg-primary-fill px-4 py-1.5 text-xs font-bold text-on-primary active:scale-95 transition-transform disabled:opacity-30"
        >
          打开
        </button>
      </AppHeading>
      <Description text={app.description} />

      {iconPicker.element}

      <section className={card}>
        <h2 className={sectionTitle}>存储</h2>
        <div className="space-y-1 text-sm text-slate-700">
          <p className="flex justify-between"><span>数据</span><span>{usage === null ? '…' : formatBytes(usage) || '0 B'} / {formatBytes(app.storageQuotaBytes)}</span></p>
          <p className="flex justify-between text-slate-500"><span>App 本身</span><span>{formatBytes(app.codeBytes + app.icon.length)}</span></p>
        </div>
        {usage !== null && usage > app.storageQuotaBytes && (
          <p className="mt-2 text-xs text-red-500">已超出配额，App 暂时无法存储新数据</p>
        )}
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="shrink-0 text-sm text-slate-700">配额</span>
          <div className="w-32">
            <SettingsSelect
              label="存储配额"
              value={String(quotaMb)}
              options={quotaOptions}
              onChange={(value) => void run(() => setCustomAppQuota(app.id, Number(value) * MB), '修改失败，请稍后再试')}
            />
          </div>
        </div>
      </section>

      <section className={`${card} flex items-center justify-between gap-3`}>
        <div>
          <p className="text-sm text-slate-700">停用</p>
          <p className="mt-0.5 text-xs text-slate-400">停用后无法打开，桌面图标不显示</p>
        </div>
        <Switch
          aria-label="停用"
          checked={app.disabled}
          onChange={(next) => void run(() => setCustomAppDisabled(app.id, next), '修改失败，请稍后再试')}
        />
      </section>

      <section className={card}>
        <h2 className={sectionTitle}>申请的权限</h2>
        <CustomAppPermissions permissions={app.permissions} requiredPermissions={app.requiredPermissions} modelPurposes={app.modelPurposes} writePurposes={app.writePurposes} imageUrls={app.imageUrls} requests={app.requests} secrets={app.secrets} shortcuts={app.shortcuts} />
      </section>
      {app.widgets.length > 0 && (
        <section className={card}>
          <h2 className={sectionTitle}>桌面组件</h2>
          <CustomAppWidgetList widgets={app.widgets} />
        </section>
      )}

      {/* 换 key：清空数据会连状态一起删，「供角色使用」里列的要重新读 */}
      <CustomAppGrants key={usageVersion} app={app} run={run} requestConfirm={requestConfirm} />
      {/* 申请了写入或者有写入记录才显示，由它自己判断 */}
      <CustomAppWriteLog app={app} requestConfirm={requestConfirm} />

      <button onClick={onViewSource} className={rowButton}>
        查看源码 <CaretRight size={16} className="text-slate-400" />
      </button>
      <button onClick={() => (reviewedFingerprint ? setSharing(true) : void exportPackage())} disabled={exporting} className={`${rowButton} disabled:opacity-60`}>
        {exporting ? '正在导出…' : '分享'} <CaretRight size={16} className="text-slate-400" />
      </button>

      <div className="flex gap-3 pt-2">
        <button onClick={() => void clearData()} className="flex-1 py-3 rounded-2xl bg-white border border-slate-100 text-sm font-bold text-red-500 active:scale-[0.98] transition-transform">清空数据</button>
        <button onClick={() => void uninstall()} className="flex-1 py-3 rounded-2xl bg-red-50 text-sm font-bold text-red-600 active:scale-[0.98] transition-transform">卸载</button>
      </div>
      <button onClick={() => setReporting(true)} className="block w-full py-2 text-center text-xs font-bold text-slate-400 active:opacity-60">举报</button>
      {confirmDialog}
      {/* 从这里举报没有被拒的写入；举报不改变 App 的任何状态 */}
      {reporting && <CustomAppReportPanel appId={app.id} onClose={() => setReporting(false)} />}
      <Modal isOpen={sharing && !!reviewedFingerprint} title="分享" onClose={() => setSharing(false)}>
        <div className="space-y-2">
          <button onClick={() => reviewedFingerprint && copyInstallLink(reviewedFingerprint)} className={rowButton}>复制安装链接</button>
          <button onClick={() => void exportPackage()} className={rowButton}>导出文件</button>
        </div>
      </Modal>
    </div>
  );
};

const AppManagerApp: React.FC = () => {
  const { closeApp, addToast, appManagerFocusId, appManagerInstallPackage, appManagerInstallLink, consumeAppManagerFocus, theme, updateTheme } = useOS();
  const { apps, loaded } = useInstalledCustomApps();
  // 从协同工作带着包过来时直接进安装页；从运行页菜单跳过来时直接停在那个 App 的详情页
  const [page, setPage] = useState<Page>(() => appManagerInstallPackage ? { kind: 'install', pkg: appManagerInstallPackage, origin: 'maker' }
    : appManagerFocusId ? { kind: 'detail', id: appManagerFocusId } : { kind: 'list' });
  const [source, setSource] = useState<InstalledCustomApp | null>(null);
  // 用链接安装的弹窗；带着安装链接打开网页时预先填好指纹、直接开始
  const [linkInstall, setLinkInstall] = useState<{ entry: CustomAppLinkEntry; fingerprint?: string } | null>(
    () => appManagerInstallLink ? { entry: 'launch', fingerprint: appManagerInstallLink } : null);
  const [importing, setImporting] = useState(false);
  const [installing, setInstalling] = useState(false);
  // 名单拉到后重画一次：标签是现查的，来源没变时已装列表不会自己刷新
  const [, rerender] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (appManagerInstallPackage) trackCustomAppImport('review', 'maker');
    if (appManagerFocusId || appManagerInstallPackage || appManagerInstallLink) consumeAppManagerFocus();
    // 列表上的「未经审核」标记和敏感标签以名单为准，进来时拉一次；拉不到就是上次的结果
    void refreshCustomAppReview().catch(() => {}).then(() => rerender((n) => n + 1));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 应用管理已经开着时又点了一条安装链接（iOS 通用链接），挂载时那一次取不到，这里接住
  useEffect(() => {
    if (!appManagerInstallLink) return;
    setLinkInstall({ entry: 'launch', fingerprint: appManagerInstallLink });
    consumeAppManagerFocus();
  }, [appManagerInstallLink]); // eslint-disable-line react-hooks/exhaustive-deps

  const toList = () => setPage({ kind: 'list' });
  // 浏览里的详情先回浏览，其余回列表
  const back = () => (page.kind === 'catalog' && page.selected ? setPage({ kind: 'catalog' }) : toList());
  // 源码页自己注册返回（层级 30）；安装页和详情页先回列表
  useLocalBackHandler(() => { back(); return true; }, 20, page.kind !== 'list');

  // iOS 包只装过审的 App，也不给做 App 的开发文档（docs/ios-package.md）
  const allowUnreviewed = packageHas('unreviewedCustomApps');
  const allowMaker = packageHas('customAppMaker');

  const importFile = async (file?: File) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    setImporting(true);
    try {
      setPage({ kind: 'install', pkg: await readCustomAppPackage(file), origin: 'file' });
      trackCustomAppImport('review', 'file');
    } catch (error) {
      trackCustomAppImport('invalid', 'file');
      addToast(error instanceof Error ? error.message : 'App 包读取失败', 'error');
    } finally {
      setImporting(false);
    }
  };

  const linkInstalled = (pkg: CustomAppPackage, origin: 'link' | 'catalog' = 'link') => {
    setLinkInstall(null);
    setPage({ kind: 'install', pkg, origin });
    trackCustomAppImport('review', origin);
  };

  // 给 App 外面的模型用：存成文件交给它，它照着写出能导入的包
  const downloadGuide = async () => {
    try {
      const result = await shareOrDownloadBlob({
        blob: new Blob([CUSTOM_APP_DEV_GUIDE_DOWNLOAD], { type: 'text/markdown;charset=utf-8' }),
        fileName: 'SullyOS-App开发文档.md',
        preferDownloadOnWeb: true,
      });
      trackCustomAppGuideDownload(result === 'cancelled' ? 'cancelled' : 'saved');
    } catch {
      trackCustomAppGuideDownload('failed');
      addToast('开发文档保存失败', 'error');
    }
  };

  const install = async (pkg: CustomAppPackage, updating: boolean, origin: CustomAppImportOrigin) => {
    setInstalling(true);
    try {
      await installCustomApp(pkg);
      // 新包不再登记的组件从桌面清掉；还登记着的留在原位，模板跟着新包换
      const widgets = removeCustomAppWidgetsPatch(theme, pkg.manifest.id, (pkg.manifest.widgets ?? []).map((widget) => widget.id));
      if (widgets) void updateTheme(widgets).catch((error) => console.warn('[customApps] 清理桌面组件失败', error));
      trackCustomAppImport(updating ? 'updated' : 'installed', origin);
      addToast(updating ? `已更新「${pkg.manifest.name}」` : `已安装「${pkg.manifest.name}」`, 'success');
      toList();
    } catch (err) {
      trackCustomAppImport('failed', origin);
      addToast(err instanceof CustomAppInstallRefusedError ? err.message : '安装失败，请稍后再试', 'error');
    } finally {
      setInstalling(false);
    }
  };

  const viewInstalledSource = async (id: string) => {
    try {
      const app = await DB.getCustomApp(id);
      if (app) setSource(app);
    } catch {
      addToast('源码读取失败，请稍后再试', 'error');
    }
  };

  const detailApp = page.kind === 'detail' ? apps.find((app) => app.id === page.id) : undefined;
  const title = page.kind === 'install' ? '安装 App'
    : page.kind === 'detail' ? (detailApp?.name ?? '应用详情')
    : page.kind === 'catalog' ? (page.selected?.name ?? '浏览 App')
    : page.kind === 'builtin' ? '内置应用'
    : page.kind === 'proxy' ? '联网代理'
    : '应用管理';

  const renderList = () => {
    const reviewList = readStoredCustomAppReviewList();
    return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2">
        <button onClick={() => setPage({ kind: 'catalog' })} className={rowButton}>
          <span className="flex items-center gap-2 font-semibold"><Storefront size={18} className="text-primary" /> 浏览 App</span>
          <CaretRight size={16} className="text-slate-400" />
        </button>
        <button onClick={() => setPage({ kind: 'builtin' })} className={rowButton}>
          <span className="flex items-center gap-2 font-semibold"><SquaresFour size={18} className="text-primary" /> 内置应用</span>
          <CaretRight size={16} className="text-slate-400" />
        </button>
        {!loaded ? (
          <div className="flex justify-center py-20"><CircleNotch size={28} className="text-slate-300 animate-spin" /></div>
        ) : apps.length === 0 ? (
          <div className="py-20 px-6 text-center">
            <p className="text-sm text-slate-500">暂无已安装的 App</p>
            <p className="mt-2 text-xs text-slate-400 leading-relaxed">
              {allowUnreviewed ? '他人制作的小应用以 .zip 文件或安装链接的形式分享，可从右上角安装到桌面。' : '他人制作的小应用以安装链接的形式分享，可从右上角安装到桌面。'}
            </p>
          </div>
        ) : apps.map((app) => {
          const flags = installedFlags(app, reviewList);
          return (
            <button key={app.id} onClick={() => setPage({ kind: 'detail', id: app.id })} className="w-full flex items-center gap-3 rounded-2xl bg-white border border-slate-100 p-3 text-left active:bg-slate-50">
              <CustomAppIcon name={app.name} icon={app.icon} className={`w-11 h-11 rounded-xl text-lg ${app.disabled || (!allowUnreviewed && app.source !== 'reviewed') ? 'opacity-40' : ''}`} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="min-w-0 truncate text-sm font-semibold text-slate-800">{app.name}</span>
                  {app.source === 'file' && flags.length === 0 && <UnreviewedBadge />}
                  {app.disabled && <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">已停用</span>}
                </div>
                <p className="mt-0.5 truncate text-xs text-slate-400">{app.author} · v{app.version}</p>
                <CustomAppFlagBadges flags={flags} />
              </div>
              <CaretRight size={16} className="shrink-0 text-slate-300" />
            </button>
          );
        })}
        {/* 安装包走原生请求，不受浏览器跨域限制，用不上代理 */}
        {!Capacitor.isNativePlatform() && (
          <button onClick={() => setPage({ kind: 'proxy' })} className={rowButton}>
            <span className="flex items-center gap-2 font-semibold"><GlobeHemisphereWest size={18} className="text-primary" /> 联网代理</span>
            <CaretRight size={16} className="text-slate-400" />
          </button>
        )}
      </div>
      <div className="shrink-0 px-6 py-3 text-center">
        {allowMaker && <button onClick={() => void downloadGuide()} className="mb-2 text-xs font-bold text-primary active:opacity-60">下载开发文档</button>}
        <p className="text-[11px] leading-relaxed text-slate-400">
          {allowUnreviewed
            ? '未经审核的 App 不能联网，读取你的角色、聊天、记忆和调用模型均需你同意。App 的界面由其自行绘制，请勿在其中填写密码和 API Key。'
            : '未经审核的 App 不能打开。App 读取你的角色、聊天、记忆和调用模型均需你同意。App 的界面由其自行绘制，请勿在其中填写密码和 API Key。'}
        </p>
      </div>
    </>
  );
  };

  const renderBody = () => {
    if (page.kind === 'install') {
      const { pkg } = page;
      const existing = apps.find((app) => app.id === pkg.manifest.id);
      return (
        <InstallPage
          pkg={pkg}
          existing={existing}
          busy={installing}
          onCancel={toList}
          onInstall={() => void install(pkg, !!existing, page.origin)}
          // 源码页只读 manifest 和代码，其余字段随便填
          onViewSource={() => setSource({ ...pkg, id: pkg.manifest.id, source: 'file', installedAt: 0, updatedAt: 0, disabled: false })}
        />
      );
    }
    if (page.kind === 'catalog') {
      return (
        <CustomAppCatalog
          installed={apps}
          selected={page.selected}
          onSelect={(entry) => setPage({ kind: 'catalog', selected: entry })}
          onPackage={(pkg) => linkInstalled(pkg, 'catalog')}
        />
      );
    }
    if (page.kind === 'builtin') return <BuiltinAppList />;
    if (page.kind === 'proxy') return <CustomAppNetworkProxy />;
    if (page.kind === 'detail') {
      if (detailApp) return <DetailPage key={detailApp.id} app={detailApp} onViewSource={() => void viewInstalledSource(detailApp.id)} onUninstalled={toList} />;
      return loaded
        ? <p className="flex-1 pt-20 text-center text-sm text-slate-400">未找到此 App，可能已被卸载。</p>
        : <div className="flex justify-center py-20"><CircleNotch size={28} className="text-slate-300 animate-spin" /></div>;
    }
    return renderList();
  };

  return (
    <div className="h-full w-full bg-slate-50 flex flex-col relative">
      <input ref={fileRef} type="file" accept=".zip,application/zip" className="hidden" onChange={(event) => void importFile(event.target.files?.[0])} />
      <div className="sully-side-bleed bg-white/80 backdrop-blur-xl border-b border-slate-100/60 shrink-0 z-10" style={{ paddingTop: 'var(--chrome-top)' }}>
        <div className="h-14 flex items-center gap-2 px-4">
          <BackButton onClick={page.kind === 'list' ? closeApp : back} className="text-slate-600" />
          <h1 className="flex-1 min-w-0 truncate text-lg font-semibold text-slate-800 tracking-tight">{title}</h1>
          {page.kind === 'list' && (
            <button
              onClick={() => setLinkInstall({ entry: 'paste' })}
              className="shrink-0 flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1.5 text-xs font-bold text-primary active:scale-95 transition-transform"
            >
              <LinkSimple size={14} weight="bold" /> 链接安装
            </button>
          )}
          {page.kind === 'list' && allowUnreviewed && (
            <button
              onClick={() => fileRef.current?.click()}
              disabled={importing}
              className="shrink-0 flex items-center gap-1 rounded-full bg-primary-fill px-3 py-1.5 text-xs font-bold text-on-primary active:scale-95 transition-transform disabled:opacity-40"
            >
              {importing ? <CircleNotch size={14} className="animate-spin" /> : <DownloadSimple size={14} weight="bold" />} 导入 App 包
            </button>
          )}
        </div>
      </div>
      {renderBody()}
      {source && <CustomAppSource app={source} onClose={() => setSource(null)} />}
      {linkInstall && <CustomAppLinkInstall key={linkInstall.fingerprint ?? 'paste'} entry={linkInstall.entry} fingerprint={linkInstall.fingerprint} onClose={() => setLinkInstall(null)} onPackage={linkInstalled} />}
    </div>
  );
};

/** App Store 构建不带自定义 App（docs/ios-package.md），应用管理里只有内置应用的开关。 */
const BuiltinAppManager: React.FC = () => {
  const { closeApp } = useOS();
  return (
    <div className="h-full w-full bg-slate-50 flex flex-col relative">
      <div className="sully-side-bleed bg-white/80 backdrop-blur-xl border-b border-slate-100/60 shrink-0 z-10" style={{ paddingTop: 'var(--chrome-top)' }}>
        <div className="h-14 flex items-center gap-2 px-4">
          <BackButton onClick={closeApp} className="text-slate-600" />
          <h1 className="flex-1 min-w-0 truncate text-lg font-semibold text-slate-800 tracking-tight">应用管理</h1>
        </div>
      </div>
      <BuiltinAppList />
    </div>
  );
};

export default packageHas('customApps') ? AppManagerApp : BuiltinAppManager;
