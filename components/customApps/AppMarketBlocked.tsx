// 应用市场「已屏蔽的 App」：列出屏蔽了的，逐个取消屏蔽。设计见 docs/custom-apps.md「应用市场」。
import React from 'react';
import type { CustomAppCatalogEntry } from '../../utils/customApps/catalog';
import { CatalogIcon, MarketPage } from './AppMarketParts';
import CustomAppFlagBadges from './CustomAppFlagBadges';

const AppMarketBlocked: React.FC<{ entries: readonly CustomAppCatalogEntry[]; onUnblock(entry: CustomAppCatalogEntry): void; onBack(): void }> = ({ entries, onUnblock, onBack }) => (
  <MarketPage title="已屏蔽的 App" collapseAt={36} onBack={onBack}>
    <h1 className="mb-3 text-[28px] font-bold leading-9 tracking-tight text-slate-800">已屏蔽的 App</h1>
    {entries.length === 0 ? (
      <p className="py-20 text-center text-sm text-slate-500">暂无已屏蔽的 App</p>
    ) : (
      <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-100 bg-white px-3">
        {entries.map((entry) => (
          <li key={entry.appId} className="flex items-center gap-3 py-3">
            <CatalogIcon entry={entry} className="h-14 w-14 rounded-[22%] text-xl" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold text-slate-800">{entry.name}</p>
              <p className="mt-0.5 truncate text-xs text-slate-500">{entry.author}</p>
              <CustomAppFlagBadges flags={entry.contentFlags} />
            </div>
            <button
              type="button"
              onClick={() => onUnblock(entry)}
              aria-label={`取消屏蔽${entry.name}`}
              className="relative before:absolute before:inset-x-0 before:-inset-y-1 flex h-8 shrink-0 items-center justify-center rounded-full bg-slate-100 px-4 text-[13px] font-bold text-slate-600 active:scale-95 transition-transform"
            >
              取消屏蔽
            </button>
          </li>
        ))}
      </ul>
    )}
  </MarketPage>
);

export default AppMarketBlocked;
