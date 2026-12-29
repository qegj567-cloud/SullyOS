// 应用市场的详情页。设计见 docs/custom-apps.md「应用市场」。
// 更新内容、权限和作者编号后端可能不给，没有时对应的区块不出现。
import React, { useLayoutEffect, useRef, useState } from 'react';
import { LinkSimple } from '@phosphor-icons/react';
import { customAppsBySameAuthor, type CustomAppCatalogEntry } from '../../utils/customApps/catalog';
import { formatBytes } from '../../utils/format';
import OverflowRow from '../os/OverflowRow';
import { CatalogIcon, DownloadError, MarketButton, MarketList, MarketPage, type AppMarketActions } from './AppMarketParts';
import CustomAppFlagBadges from './CustomAppFlagBadges';
import CustomAppPermissions from './CustomAppPermissions';
import CustomAppScreenshots from './CustomAppScreenshots';

/** 超过四行先收起来，点「更多」展开。没超过时不出现按钮。 */
const FoldedText: React.FC<{ text: string }> = ({ text }) => {
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || expanded) return;
    const measure = () => setOverflowing(element.scrollHeight > element.clientHeight + 1);
    measure();
    // 转屏后行数会变；测试环境没有 ResizeObserver
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text, expanded]);
  return (
    <>
      <p ref={ref} className={`whitespace-pre-wrap break-words text-sm leading-6 text-slate-600 ${expanded ? '' : 'line-clamp-4'}`}>{text}</p>
      {overflowing && !expanded && <button type="button" onClick={() => setExpanded(true)} className="-mx-2 flex h-10 items-center px-2 text-[13px] font-bold text-primary-text active:opacity-60">更多</button>}
    </>
  );
};

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section>
    <h2 className="mb-2 text-lg font-bold text-slate-800">{title}</h2>
    {children}
  </section>
);

const AppMarketDetail: React.FC<{
  entry: CustomAppCatalogEntry;
  /** 可以列出来的全部条目，找同一作者的其他 App 用。 */
  entries: readonly CustomAppCatalogEntry[];
  market: AppMarketActions;
  onCopyLink(entry: CustomAppCatalogEntry): void;
  onBack(): void;
}> = ({ entry, entries, market, onCopyLink, onBack }) => {
  const facts = [
    ['版本', entry.version],
    ['大小', formatBytes(entry.zipBytes) || '0 B'],
    ['更新日期', new Date(entry.approvedAt).toLocaleDateString('zh-CN')],
  ];
  const others = customAppsBySameAuthor(entries, entry);

  return (
    <MarketPage title={entry.name} collapseAt={72} onBack={onBack}>
      <div className="space-y-6">
        <div>
          <div className="flex gap-4">
            <CatalogIcon entry={entry} className="h-24 w-24 rounded-[22%] text-4xl" />
            <div className="flex min-w-0 flex-1 flex-col">
              <h1 className="line-clamp-2 break-words text-xl font-bold leading-7 text-slate-800">{entry.name}</h1>
              <p className="truncate text-[13px] text-slate-500">{entry.author}</p>
              {/* 放在这里而不是下面那条信息里：窄屏上信息条会滑出屏幕，标签要一进来就看得到 */}
              <CustomAppFlagBadges flags={entry.contentFlags} />
              <div className="mt-auto flex items-center justify-between gap-3 pt-2">
                <MarketButton entry={entry} market={market} solid />
                <button type="button" onClick={() => onCopyLink(entry)} aria-label="复制安装链接" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-primary-text active:scale-90 transition-transform">
                  <LinkSimple size={22} />
                </button>
              </div>
            </div>
          </div>
          <DownloadError entry={entry} market={market} />
        </div>

        <OverflowRow wrapperClassName="-mx-4 border-y border-slate-200/70" className="no-scrollbar flex overflow-x-auto px-4">
          {facts.map(([label, value]) => (
            <div key={label} className="flex-1 whitespace-nowrap border-l border-slate-200/70 px-4 py-3 text-center first:border-l-0">
              <p className="text-[11px] text-slate-500">{label}</p>
              <p className="mt-1 text-sm font-bold text-slate-700">{value}</p>
            </div>
          ))}
        </OverflowRow>

        {entry.updateNotes && <Section title="更新内容"><FoldedText text={entry.updateNotes} /></Section>}
        <CustomAppScreenshots appName={entry.name} screenshots={entry.screenshots} />
        {entry.description && <Section title="简介"><FoldedText text={entry.description} /></Section>}
        {entry.permissions && (
          <Section title="申请的权限">
            <div className="rounded-2xl border border-slate-100 bg-white p-4">
              {entry.permissions.length > 0
                ? <CustomAppPermissions permissions={entry.permissions} requiredPermissions={entry.requiredPermissions} modelPurposes={[]} />
                : <p className="text-sm text-slate-600">未申请权限</p>}
            </div>
          </Section>
        )}
        {others.length > 0 && <MarketList title="同一作者的其他 App" entries={others} market={market} />}
        <button type="button" onClick={() => market.onBlock(entry, 'detail')} className="mx-auto flex h-10 items-center px-4 text-[13px] font-bold text-slate-500 active:opacity-60">屏蔽此 App</button>
      </div>
    </MarketPage>
  );
};

export default AppMarketDetail;
