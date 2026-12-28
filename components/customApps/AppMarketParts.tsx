// 应用市场首页和详情页共用的部件。目录里的文字和图片来自审核后端，不可信：文字只当纯文本显示，图片只进 <img src>。
import React, { useState } from 'react';
import { CircleNotch } from '@phosphor-icons/react';
import { customAppCatalogIconUrl, customAppCatalogInstallState, type CustomAppCatalogEntry } from '../../utils/customApps/catalog';
import { canOpenCustomApp, type InstalledCustomAppsSnapshot } from '../../utils/customApps/installed';
import { useOnlineRetry } from '../../hooks/useOnlineRetry';
import { useSegmentMenuGesture } from '../novel/useSegmentMenuGesture';
import BackButton from '../os/BackButton';
import CustomAppFlagBadges from './CustomAppFlagBadges';
import { customAppInitial } from './CustomAppIcon';

export const CatalogIcon: React.FC<{ entry: CustomAppCatalogEntry; className: string }> = ({ entry, className }) => {
  const [failed, setFailed] = useState(false);
  useOnlineRetry(failed, () => setFailed(false));
  return failed
    ? <div className={`${className} bg-slate-200 text-slate-600 font-bold flex items-center justify-center shrink-0`}>{customAppInitial(entry.name)}</div>
    : <img src={customAppCatalogIconUrl(entry.fingerprint)} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className={`${className} object-cover shrink-0 bg-slate-100`} />;
};

/** 首页和详情页要用到的状态与动作，由应用市场提供。 */
export interface AppMarketActions {
  installed: InstalledCustomAppsSnapshot;
  /** 正在下载的，或最近一次下载失败的那一个。 */
  download: { appId: string; error?: { message: string; revokeReason?: string } } | null;
  /** 下载并进入安装页；正在下载的再点一次是取消。 */
  onGet(entry: CustomAppCatalogEntry): void;
  onOpen(appId: string): void;
  onSelect(entry: CustomAppCatalogEntry): void;
  /** 请求屏蔽，先弹确认。 */
  onBlock(entry: CustomAppCatalogEntry, from: 'press' | 'detail'): void;
}

/** 点按进详情、长按（鼠标右键）屏蔽的按钮，列表里的一行和「最近更新」的卡片共用。 */
export const MarketEntryButton: React.FC<{ entry: CustomAppCatalogEntry; market: AppMarketActions; className: string; children: React.ReactNode }> = ({ entry, market, className, children }) => {
  const gesture = useSegmentMenuGesture<CustomAppCatalogEntry>((item) => market.onBlock(item, 'press'));
  return (
    // 长按时系统不选中文字、不弹图片菜单
    <button type="button" {...gesture(entry)} onClick={() => market.onSelect(entry)} className={`select-none [-webkit-touch-callout:none] ${className}`}>
      {children}
    </button>
  );
};

const ACTION_TEXT = { install: '获取', update: '更新', installed: '打开' } as const;

/** 获取 / 更新 / 打开。solid 是详情页的主按钮，列表里用浅底。 */
export const MarketButton: React.FC<{ entry: CustomAppCatalogEntry; market: AppMarketActions; solid?: boolean }> = ({ entry, market, solid }) => {
  const { installed, download, onGet, onOpen } = market;
  const state = customAppCatalogInstallState(entry, installed.apps);
  const app = installed.apps.find((item) => item.id === entry.appId);
  const downloading = !!download && !download.error;
  const busy = downloading && download.appId === entry.appId;
  const text = state === 'installed' && app?.disabled ? '已停用' : ACTION_TEXT[state];
  return (
    <button
      type="button"
      onClick={() => (state === 'installed' ? onOpen(entry.appId) : onGet(entry))}
      // 已装列表还没读出来时先不显示，免得装过的闪一下「获取」
      disabled={!installed.loaded || (downloading && !busy) || (state === 'installed' && !!app && !canOpenCustomApp(app))}
      aria-label={busy ? `取消下载${entry.name}` : `${text}${entry.name}`}
      // 看得见的高 32px，点按范围上下各多 4px
      className={`relative before:absolute before:inset-x-0 before:-inset-y-1 flex h-8 min-w-[4.5rem] shrink-0 items-center justify-center rounded-full px-4 text-[13px] font-bold active:scale-95 transition-transform disabled:opacity-50 ${installed.loaded ? '' : 'invisible'} ${solid ? 'bg-primary-fill text-on-primary' : 'bg-primary-light text-primary-text'}`}
    >
      {busy ? <CircleNotch size={16} weight="bold" className="animate-spin" /> : text}
    </button>
  );
};

/** 下载失败的原因，写在点的那一行下面。撤销原因是审核人写的，经网络来，只当纯文本。 */
export const DownloadError: React.FC<{ entry: CustomAppCatalogEntry; market: AppMarketActions }> = ({ entry, market }) => {
  const error = market.download?.appId === entry.appId ? market.download.error : undefined;
  return error ? (
    <div role="alert" className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">
      <p className="font-bold">{error.message}</p>
      {error.revokeReason?.trim() && <p className="mt-1 whitespace-pre-wrap break-words">撤销原因：{error.revokeReason}</p>}
    </div>
  ) : null;
};

const MarketRow: React.FC<{ entry: CustomAppCatalogEntry; market: AppMarketActions; quiet: boolean }> = ({ entry, market, quiet }) => (
  <li className="py-3">
    <div className="flex items-center gap-3">
      <MarketEntryButton entry={entry} market={market} className="flex min-w-0 flex-1 items-center gap-3 text-left active:opacity-60">
        <CatalogIcon entry={entry} className="h-14 w-14 rounded-[22%] text-xl" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold text-slate-800">{entry.name}</span>
          <span className="mt-0.5 block truncate text-xs text-slate-500">{entry.description || entry.author}</span>
          <CustomAppFlagBadges flags={entry.contentFlags} />
        </span>
      </MarketEntryButton>
      <MarketButton entry={entry} market={market} />
    </div>
    {!quiet && <DownloadError entry={entry} market={market} />}
  </li>
);

/** quietFor：这几个在同一页的另一组里也有，失败原因只在那边写一次。 */
export const MarketList: React.FC<{ title?: string; entries: readonly CustomAppCatalogEntry[]; market: AppMarketActions; quietFor?: readonly CustomAppCatalogEntry[] }> = ({ title, entries, market, quietFor = [] }) => (
  <section>
    {title && <h2 className="mb-2 text-lg font-bold text-slate-800">{title}</h2>}
    <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-100 bg-white px-3">
      {entries.map((entry) => <MarketRow key={entry.appId} entry={entry} market={market} quiet={quietFor.includes(entry)} />)}
    </ul>
  </section>
);

/** 一页：顶栏加滚动区。页面自己有大标题，滚过它之后顶栏才显示小标题。trailing 放在顶栏右侧。 */
export const MarketPage = React.forwardRef<HTMLDivElement, { title: string; collapseAt: number; onBack(): void; trailing?: React.ReactNode; children: React.ReactNode }>(function MarketPage({ title, collapseAt, onBack, trailing, children }, ref) {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <div className="flex h-full w-full flex-col bg-slate-50">
      <div className={`sully-side-bleed z-10 shrink-0 border-b transition-colors ${collapsed ? 'border-slate-100 bg-white' : 'border-transparent'}`} style={{ paddingTop: 'var(--chrome-top)' }}>
        <div className="flex h-12 items-center gap-2 px-4">
          <BackButton onClick={onBack} className="text-slate-600" />
          <p aria-hidden="true" className={`min-w-0 flex-1 truncate text-base font-semibold text-slate-800 transition-opacity ${collapsed ? '' : 'opacity-0'}`}>{title}</p>
          {trailing}
        </div>
      </div>
      <div ref={ref} onScroll={(event) => { if (event.target === event.currentTarget) setCollapsed(event.currentTarget.scrollTop > collapseAt); }} className="flex-1 min-h-0 overflow-y-auto px-4" style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 1.5rem)' }}>
        {children}
      </div>
    </div>
  );
});
