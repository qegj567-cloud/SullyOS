// 应用市场首页：有更新的、最近更新、全部，以及搜索。设计见 docs/custom-apps.md「应用市场」。
import React, { useEffect, useRef, useState } from 'react';
import { CircleNotch } from '@phosphor-icons/react';
import { customAppCatalogInstallState, customAppCatalogScreenshotUrl, searchCustomAppCatalog, type CustomAppCatalogEntry } from '../../utils/customApps/catalog';
import { CUSTOM_APP_REVIEW_DISCLAIMER } from '../../utils/customApps/review';
import { useOnlineRetry } from '../../hooks/useOnlineRetry';
import OverflowRow from '../os/OverflowRow';
import SearchField from '../os/SearchField';
import { CatalogIcon, MarketEntryButton, MarketList, MarketPage, type AppMarketActions } from './AppMarketParts';

const RECENT_COUNT = 8;
/** 超过这个数才显示搜索框，规矩见 docs/ui-conventions.md「搜索」。 */
const SEARCH_FROM = 10;
const secondaryButton = 'rounded-full bg-slate-100 px-4 py-2 text-xs font-bold text-slate-600 active:scale-95 transition-transform';

/** 最近更新的一张卡片：第一张宣传图的上半截，没有或加载失败时是图标加底色。 */
const RecentCard: React.FC<{ entry: CustomAppCatalogEntry; market: AppMarketActions }> = ({ entry, market }) => {
  const [failed, setFailed] = useState(false);
  useOnlineRetry(failed, () => setFailed(false));
  const cover = failed ? undefined : entry.screenshots[0];
  return (
    <MarketEntryButton entry={entry} market={market} className="w-40 shrink-0 snap-start overflow-hidden rounded-2xl border border-slate-100 bg-white text-left active:scale-[0.98] transition-transform focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary">
      <span className="flex h-48 w-full items-center justify-center overflow-hidden bg-primary-light">
        {cover
          ? <img src={customAppCatalogScreenshotUrl(cover)} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-full w-full object-cover object-top" />
          : <CatalogIcon entry={entry} className="h-20 w-20 rounded-[22%] text-3xl" />}
      </span>
      <span className="flex items-center gap-2 p-2.5">
        <CatalogIcon entry={entry} className="h-9 w-9 rounded-[22%] text-sm" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold text-slate-800">{entry.name}</span>
          <span className="block truncate text-xs text-slate-500">{entry.author}</span>
        </span>
      </span>
    </MarketEntryButton>
  );
};

interface Props {
  /** 不带敏感标签的条目，新的在前；null 是一份目录都没有。 */
  plain: readonly CustomAppCatalogEntry[] | null;
  /** 带敏感标签的；展开之前只用来显示个数。 */
  sensitive: readonly CustomAppCatalogEntry[];
  loading: boolean;
  onRetry(): void;
  showSensitive: boolean;
  onToggleSensitive(): void;
  /** 屏蔽了几个；0 时不显示入口。 */
  blockedCount: number;
  onOpenBlocked(): void;
  market: AppMarketActions;
  onBack(): void;
  /** 顶栏右侧：「我的送审」。 */
  trailing?: React.ReactNode;
}

const AppMarketHome: React.FC<Props> = ({ plain, sensitive, loading, onRetry, showSensitive, onToggleSensitive, blockedCount, onOpenBlocked, market, onBack, trailing }) => {
  const [query, setQuery] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => { scrollRef.current?.scrollTo?.({ top: 0 }); }, [query]);

  // 展开之前，带敏感标签的不能从搜索和「可更新」里露出来
  const all = [...(plain ?? []), ...(showSensitive ? sensitive : [])];
  const searching = query.trim() !== '';
  const found = searching ? searchCustomAppCatalog(all, query) : all;
  const updates = market.installed.loaded ? all.filter((entry) => customAppCatalogInstallState(entry, market.installed.apps) === 'update') : [];

  const sensitiveToggle = sensitive.length > 0 && (
    <button type="button" onClick={onToggleSensitive} className={secondaryButton}>
      {showSensitive ? '收起敏感内容' : `显示敏感内容（${sensitive.length} 个）`}
    </button>
  );
  const footer = (
    <footer className="space-y-3 text-center">
      {blockedCount > 0 && <button type="button" onClick={onOpenBlocked} className={secondaryButton}>已屏蔽的 App（{blockedCount} 个）</button>}
      <p className="text-xs leading-relaxed text-slate-500">{CUSTOM_APP_REVIEW_DISCLAIMER}</p>
    </footer>
  );

  return (
    <MarketPage ref={scrollRef} title="应用市场" collapseAt={36} onBack={onBack} trailing={trailing}>
      <h1 className="text-[28px] font-bold leading-9 tracking-tight text-slate-800">应用市场</h1>
      {!plain ? (
        loading ? (
          <div role="status" aria-label="正在加载" className="flex justify-center py-20"><CircleNotch size={28} className="text-slate-300 animate-spin" /></div>
        ) : (
          <div className="py-20 text-center">
            <p className="text-sm text-slate-500">加载失败，请检查网络后重试</p>
            <button type="button" onClick={onRetry} className={`${secondaryButton} mt-3`}>重试</button>
          </div>
        )
      ) : all.length === 0 ? (
        <div className="py-20 text-center">
          <p className="text-sm text-slate-500">{sensitive.length > 0 ? '仅有敏感内容' : '暂无 App'}</p>
          <div className="mb-6 mt-3">{sensitiveToggle}</div>
          {footer}
        </div>
      ) : (
        <div className="space-y-6 pt-3">
          {(all.length > SEARCH_FROM || searching) && <SearchField value={query} onChange={setQuery} placeholder="搜索 App" aria-label="搜索 App" className="block" />}
          {searching ? (
            found.length > 0
              ? <MarketList entries={found} market={market} />
              : <p className="py-16 text-center text-sm text-slate-500">未找到匹配的 App</p>
          ) : (
            <>
              {updates.length > 0 && <MarketList title="可更新" entries={updates} market={market} />}
              {plain.length > 0 && <section>
                <h2 className="mb-2 text-lg font-bold text-slate-800">最近更新</h2>
                <OverflowRow wrapperClassName="-mx-4" className="no-scrollbar flex gap-3 overflow-x-auto snap-x scroll-px-12 px-4">
                  {plain.slice(0, RECENT_COUNT).map((entry) => <RecentCard key={entry.fingerprint} entry={entry} market={market} />)}
                </OverflowRow>
              </section>}
              {plain.length > 0 && <MarketList title="全部" entries={plain} market={market} quietFor={updates} />}
              {sensitiveToggle && <div className="flex justify-center">{sensitiveToggle}</div>}
              {showSensitive && sensitive.length > 0 && <MarketList entries={sensitive} market={market} quietFor={updates} />}
            </>
          )}
          {footer}
        </div>
      )}
    </MarketPage>
  );
};

export default AppMarketHome;
