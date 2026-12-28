// 自定义 App 的安装页，应用管理和应用市场共用。设计见 docs/custom-apps.md「安装的几条路」。
// 包里的名字、作者、描述、图标都不可信：只当纯文本显示，图标只进 <img src>。
import React, { useEffect, useRef, useState } from 'react';
import { CaretRight, PencilSimple } from '@phosphor-icons/react';
import { useOS } from '../../context/OSContext';
import { trackCustomAppImport, trackCustomAppUpdateGrants, type CustomAppImportOrigin } from '../../utils/customAppAnalytics';
import { CustomAppInstallRefusedError, installCustomApp, reviewSourceOf, useInstalledCustomApps } from '../../utils/customApps/installed';
import { CUSTOM_APP_REVIEW_DISCLAIMER, customAppContentFlags, customAppFingerprint, type CustomAppContentFlag } from '../../utils/customApps/review';
import { readStoredCustomAppReviewList } from '../../utils/customApps/reviewList';
import { refreshCustomAppReview } from '../../utils/customApps/reviewSync';
import type { CustomAppGrantsOutcome } from '../../utils/customApps/grantCarry';
import type { CustomAppPackage } from '../../utils/customApps/types';
import { removeCustomAppWidgetsPatch } from '../../utils/launcherLayout';
import CustomAppFlagBadges from './CustomAppFlagBadges';
import CustomAppIcon from './CustomAppIcon';
import CustomAppPermissions from './CustomAppPermissions';
import CustomAppSource from './CustomAppSource';
import CustomAppWidgetList from './CustomAppWidgetList';

export const card = 'rounded-2xl bg-white border border-slate-100 p-4';
export const sectionTitle = 'mb-2 text-xs font-bold text-slate-500';
export const rowButton = 'w-full flex items-center justify-between rounded-2xl bg-white border border-slate-100 px-4 py-3.5 text-sm text-slate-700 active:bg-slate-50';

/** 更新成功的提示里，授权没有全部沿用时接着说的一句。 */
const GRANTS_OUTCOME_TEXT: Record<CustomAppGrantsOutcome, string> = {
  none: '',
  kept: '',
  partial: '，部分授权需重新确认',
  held: '，上次的授权可在应用管理中沿用',
  reset: '，授权需重新确认',
};

export const UnreviewedBadge = () => (
  <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-700">未经审核</span>
);

/** 名字、作者、版本，安装页和详情页的头部。详情页传 onIconClick：点图标就是换图标；note 放在作者那行下面。 */
export const AppHeading: React.FC<{ name: string; icon: string; author: string; version: string; unreviewed: boolean; flags: readonly CustomAppContentFlag[]; onIconClick?: () => void; note?: React.ReactNode; children?: React.ReactNode }> = ({ name, icon, author, version, unreviewed, flags, onIconClick, note, children }) => (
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

export const Description: React.FC<{ text: string }> = ({ text }) => text.trim()
  ? <p className={`${card} text-sm text-slate-600 whitespace-pre-wrap break-words`}>{text}</p>
  : null;

/** 安装页：只告知，不授权。几条路（选文件、协同工作、过审包的下载）都在这里点「安装」，装完或取消由调用方决定回到哪。 */
const CustomAppInstallPage: React.FC<{ pkg: CustomAppPackage; origin: CustomAppImportOrigin; onCancel(): void; onInstalled(): void }> = ({ pkg, origin, onCancel, onInstalled }) => {
  const { addToast, theme, updateTheme } = useOS();
  const existing = useInstalledCustomApps().apps.find((app) => app.id === pkg.manifest.id);
  const [busy, setBusy] = useState(false);
  const [viewingSource, setViewingSource] = useState(false);
  const aliveRef = useRef(true);
  useEffect(() => { aliveRef.current = true; return () => { aliveRef.current = false; }; }, []);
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

  const install = async () => {
    const updating = !!existing;
    setBusy(true);
    try {
      const { grantsOutcome } = await installCustomApp(pkg);
      // 新包不再登记的组件从桌面清掉；还登记着的留在原位，模板跟着新包换
      const widgets = removeCustomAppWidgetsPatch(theme, pkg.manifest.id, (pkg.manifest.widgets ?? []).map((widget) => widget.id));
      if (widgets) void updateTheme(widgets).catch((error) => console.warn('[customApps] 清理桌面组件失败', error));
      trackCustomAppImport(updating ? 'updated' : 'installed', origin);
      trackCustomAppUpdateGrants(grantsOutcome, origin);
      addToast(updating ? `已更新「${pkg.manifest.name}」${GRANTS_OUTCOME_TEXT[grantsOutcome]}` : `已安装「${pkg.manifest.name}」`, 'success');
      // 安装途中返回的，页面已经换了，不再跳
      if (aliveRef.current) onInstalled();
    } catch (err) {
      console.warn(`[customApps] 安装失败，应用 ${manifest.id}`, err);
      trackCustomAppImport('failed', origin);
      addToast(err instanceof CustomAppInstallRefusedError ? err.message : '安装失败，请稍后再试', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
        {existing && (
          <p className="rounded-2xl bg-amber-50 border border-amber-100 px-4 py-3 text-sm text-amber-800 break-words">
            将替换已安装的「{existing.name}」（{existing.version} → {manifest.version}），它的数据会保留
          </p>
        )}
        <AppHeading name={manifest.name} icon={pkg.icon} author={manifest.author} version={manifest.version} unreviewed={!reviewed && flags.length === 0} flags={flags} />
        <p className="px-1 text-xs leading-relaxed text-slate-500">{reviewed ? CUSTOM_APP_REVIEW_DISCLAIMER : '此 App 未经审核。'}</p>
        <Description text={manifest.description} />
        <section className={card}>
          <h2 className={sectionTitle}>申请的权限</h2>
          <CustomAppPermissions permissions={manifest.permissions} requiredPermissions={manifest.requiredPermissions} modelPurposes={manifest.modelPurposes} writePurposes={manifest.writePurposes} imageUrls={manifest.imageUrls} requests={manifest.requests} secrets={manifest.secrets} shortcuts={manifest.shortcuts} />
        </section>
        {!!manifest.widgets?.length && (
          <section className={card}>
            <h2 className={sectionTitle}>桌面组件</h2>
            <CustomAppWidgetList widgets={manifest.widgets} />
          </section>
        )}
        <button onClick={() => setViewingSource(true)} className={rowButton}>
          查看源码 <CaretRight size={16} className="text-slate-400" />
        </button>
      </div>
      <div className="sully-side-bleed shrink-0 flex gap-3 border-t border-slate-100 bg-white p-4">
        <button onClick={onCancel} disabled={busy} className="flex-1 py-3 rounded-2xl bg-slate-100 text-sm font-bold text-slate-600 active:scale-[0.98] transition-transform disabled:opacity-40">取消</button>
        <button onClick={() => void install()} disabled={busy} className="flex-1 py-3 rounded-2xl bg-primary-fill text-sm font-bold text-on-primary active:scale-[0.98] transition-transform disabled:opacity-40">
          {busy ? '正在安装…' : existing ? '更新' : '安装'}
        </button>
      </div>
      {/* 源码页只读 manifest 和代码，其余字段随便填 */}
      {viewingSource && <CustomAppSource app={{ ...pkg, id: manifest.id, source: 'file', installedAt: 0, updatedAt: 0, disabled: false }} onClose={() => setViewingSource(false)} />}
    </>
  );
};

export default CustomAppInstallPage;
