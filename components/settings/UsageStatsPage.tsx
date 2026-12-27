/**
 * 设置 →「使用情况」页的内容（外壳是 Settings.tsx 里的 SettingsDetailPage）。两个页签：统计、存储用量。
 * 统计的数据来自 utils/usageStats.ts：先显示上次存下的结果，同时后台核对刷新，设计见 docs/year-review.md「使用情况页」。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOS } from '../../context/OSContext';
import { AppID } from '../../types';
import SpaceManagerIcon from '../os/SpaceManagerIcon';
import OverflowRow from '../os/OverflowRow';
import { trackEvent } from '../../utils/analytics';
import { readCachedUsageStats, readFeatureCounts, refreshUsageStats, summarizeUsage, type FeatureCount, type FeatureCounts, type UsageStats } from '../../utils/usageStats';
import { buildUsageRanking } from '../../utils/usageRanking';
import { useDisabledApps } from '../../utils/disabledApps';
import { appShortcutLaunch } from '../../utils/appShortcutLaunch';
import { isYearReviewOpen, YEAR_REVIEW_YEAR } from '../../utils/yearReview/opening';
import StorageUsagePanel from './StorageUsagePanel';
import UsageLoading from './UsageLoading';

export type UsageTab = 'stats' | 'storage';
const PAGE_TABS: { id: UsageTab; label: string }[] = [{ id: 'stats', label: '统计' }, { id: 'storage', label: '存储用量' }];
/** 全部时间，或某一年 */
type Range = 'all' | number;
/** 排行默认显示的名次 */
const RANKING_PREVIEW = 5;

const formatNumber = (n: number) => n.toLocaleString('zh-CN');
const formatDate = (timestamp: number) => new Date(timestamp).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' });
const countText = (n: number, unit: string) => (n > 0 ? `${formatNumber(n)} ${unit}` : '暂无');

const Card: React.FC<{ title?: string; children: React.ReactNode }> = ({ title, children }) => (
    <section className="rounded-3xl border border-slate-200/80 bg-[#fffefe] p-5 shadow-[0_8px_24px_rgba(15,23,42,0.05)]">
        {title && <h3 className="mb-3 text-sm font-semibold tracking-wider text-slate-600">{title}</h3>}
        {children}
    </section>
);

export default function UsageStatsPage({ initialTab, onManageFonts }: { initialTab: UsageTab; onManageFonts: () => void }) {
    const { openApp } = useOS();
    const [tab, setTab] = useState<UsageTab>(initialTab);
    // 统计要扫消息表，第一次切到「统计」才开始算；算过就留着，切回来时间范围不重置
    const [statsShown, setStatsShown] = useState(initialTab === 'stats');
    const selectTab = (id: UsageTab) => { setTab(id); if (id === 'stats') setStatsShown(true); };
    return <div className="space-y-5">
        <div role="tablist" aria-label="使用情况" className="flex gap-1 rounded-2xl border border-slate-200 bg-slate-100/80 p-1">
            {PAGE_TABS.map(item => <button key={item.id} type="button" role="tab" id={`usage-tab-${item.id}`} aria-controls={`usage-panel-${item.id}`}
                aria-selected={tab === item.id} tabIndex={tab === item.id ? 0 : -1} onClick={() => selectTab(item.id)}
                onKeyDown={event => {
                    // 只有两个页签，左右方向键都是换到另一个
                    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                    event.preventDefault();
                    const other = PAGE_TABS.find(t => t.id !== item.id)!.id;
                    selectTab(other);
                    document.getElementById(`usage-tab-${other}`)?.focus({ preventScroll: true });
                }}
                className={`flex-1 rounded-xl py-2.5 text-sm font-bold transition-all ${tab === item.id ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 active:bg-white/60'}`}>{item.label}</button>)}
        </div>
        {statsShown && <div role="tabpanel" id="usage-panel-stats" aria-labelledby="usage-tab-stats" hidden={tab !== 'stats'}><UsageStatsTab /></div>}
        {tab === 'storage' && <div role="tabpanel" id="usage-panel-storage" aria-labelledby="usage-tab-storage">
            <button type="button" onClick={() => openApp(AppID.SpaceManager)}
                className="mb-3 flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left text-sm font-semibold text-slate-700 active:bg-slate-50">
                <SpaceManagerIcon className="h-7 w-7" />
                空间管家
                <svg aria-hidden="true" width="16" height="16" className="ml-auto text-slate-400" viewBox="0 0 16 16" fill="none">
                    <path d="m6 3 5 5-5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
            </button>
            <Card><StorageUsagePanel onManageFonts={onManageFonts} /></Card>
        </div>}
    </div>;
}

function UsageStatsTab() {
    const { characters, groups, openApp } = useOS();
    const [range, setRange] = useState<Range>('all');
    const [stats, setStats] = useState<UsageStats | null>(null);
    const [statsFailed, setStatsFailed] = useState(false);
    const [features, setFeatures] = useState<FeatureCounts | null>(null);
    const [featuresFailed, setFeaturesFailed] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [progress, setProgress] = useState<{ read: number; total: number } | null>(null);
    const [showAllRanking, setShowAllRanking] = useState(false);
    const alive = useRef(true);

    const refresh = useCallback(async (force: boolean) => {
        setRefreshing(true);
        setStatsFailed(false);
        setFeaturesFailed(false);
        // 各功能的几张表单独读，失败只影响那几项
        readFeatureCounts()
            .then(counts => { if (alive.current) setFeatures(counts); })
            .catch(() => { if (alive.current) setFeaturesFailed(true); });
        try {
            const { stats: next } = await refreshUsageStats({ force, onProgress: p => { if (alive.current) setProgress(p); } });
            if (alive.current) setStats(next);
        } catch {
            if (alive.current) setStatsFailed(true);
        } finally {
            if (alive.current) { setRefreshing(false); setProgress(null); }
        }
    }, []);

    useEffect(() => {
        alive.current = true;
        // 缓存先顶上；后台刷新要是先回来了，就不拿旧缓存盖掉它
        readCachedUsageStats()
            .then(cached => { if (alive.current && cached) setStats(current => current ?? cached); })
            .catch(() => {});
        void refresh(false);
        return () => { alive.current = false; };
    }, [refresh]);

    const thisYear = new Date().getFullYear();
    const summary = useMemo(() => (stats ? summarizeUsage(stats, range) : null), [stats, range]);
    // 有记录的年份各一个选项，今年总在；年份多了横向滑动
    const years = useMemo(() => [...new Set([thisYear, ...(summary?.years ?? [])])].sort((a, b) => b - a), [summary, thisYear]);
    const ranking = useMemo(() => (summary ? buildUsageRanking(summary.objects, characters, groups) : []), [summary, characters, groups]);
    const topMessages = ranking[0]?.messages || 1;
    const visibleRanking = showAllRanking ? ranking : ranking.slice(0, RANKING_PREVIEW);
    const percent = progress && progress.total > 0 ? Math.min(100, Math.round((progress.read / progress.total) * 100)) : null;

    const selectRange = (next: Range) => {
        if (next === range) return;
        trackEvent('切换使用情况时间范围', { 范围: next === 'all' ? '全部时间' : next === thisYear ? '今年' : '往年' });
        setRange(next);
    };

    /** 分不了年的表选了某一年也给总数，并标出是全部时间的数 */
    const featureValue = (count: FeatureCount | undefined) => {
        if (!count) return { value: null, allTime: false };
        if (range === 'all') return { value: count.total, allTime: false };
        if (!count.byYear) return { value: count.total, allTime: true };
        return { value: count.byYear[range] ?? 0, allTime: false };
    };
    const featureRows: { label: string; unit: string; value: number | null; allTime?: boolean }[] = [
        { label: '见面', unit: '场', value: summary ? summary.objects.reduce((sum, o) => sum + o.encounters, 0) : null },
        { label: '通话', unit: '次', value: summary ? summary.objects.reduce((sum, o) => sum + o.calls, 0) : null },
        { label: '群聊', unit: '条消息', value: summary ? summary.categories.group : null },
        { label: '记忆宫殿', unit: '条记忆', ...featureValue(features?.palaceMemories) },
        { label: '日记', unit: '篇', ...featureValue(features?.diaries) },
        { label: '相册', unit: '张', ...featureValue(features?.gallery) },
        { label: '记账', unit: '笔', ...featureValue(features?.bankTransactions) },
        { label: '写歌', unit: '首', ...featureValue(features?.songs) },
        { label: '好友圈', unit: '条动态', ...featureValue(features?.friendFeedPosts) },
    ];

    const overview = summary && [
        { label: '消息', value: countText(summary.messages, '条') },
        { label: '字数', value: countText(summary.userChars + summary.assistantChars, '字') },
        { label: '聊天天数', value: countText(summary.chatDays, '天') },
        { label: '最长连续', value: countText(summary.longestStreak, '天') },
        { label: range === 'all' ? '第一次发言' : '这一年第一次发言', value: summary.firstUserMessageAt === null ? '暂无' : formatDate(summary.firstUserMessageAt) },
    ];

    const disabledApps = useDisabledApps();
    const openYearReview = () => {
        trackEvent('打开年度报告', { 入口: '使用情况页' });
        appShortcutLaunch.request({ appId: AppID.SpecialMoments, entryId: 'yearReview' });
        openApp(AppID.SpecialMoments);
    };

    return <div className="space-y-5">
        {isYearReviewOpen() && !disabledApps.has(AppID.SpecialMoments) && <button type="button" onClick={openYearReview}
            className="flex w-full items-center justify-between gap-3 rounded-3xl bg-[#66735a] px-5 py-4 text-left text-white shadow-[0_8px_24px_rgba(15,23,42,0.08)]">
            <span className="min-w-0">
                <span className="block text-[10px] font-semibold tracking-[0.3em] opacity-90">{YEAR_REVIEW_YEAR}</span>
                <span className="block text-base font-bold">年度报告</span>
            </span>
            <span aria-hidden="true" className="text-lg opacity-80">›</span>
        </button>}

        <OverflowRow role="radiogroup" aria-label="时间范围" className="-mx-1 flex gap-2 overflow-x-auto px-1 no-scrollbar">
            {(['all', ...years] as Range[]).map(item => <button key={item} type="button" role="radio" aria-checked={range === item} onClick={() => selectRange(item)}
                className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-all ${range === item ? 'border-primary-fill bg-primary-fill text-on-primary' : 'border-slate-200 bg-white text-slate-600 active:bg-slate-50'}`}>
                {item === 'all' ? '全部时间' : `${item} 年`}
            </button>)}
        </OverflowRow>

        {/* 还没有任何结果时，总览和排行合成一张卡，显示进度或失败 */}
        {!summary && <Card>
            {statsFailed
                ? <p className="py-6 text-center text-xs leading-relaxed text-slate-500">聊天记录统计失败，可点击下方「重新统计」重试。</p>
                : <UsageLoading text="正在统计聊天记录">
                    {progress && <>
                        <p className="text-[11px] tabular-nums text-slate-500">{formatNumber(progress.read)} / {formatNumber(progress.total)} 条</p>
                        <div className="h-1.5 w-full max-w-[220px] overflow-hidden rounded-full bg-slate-100">
                            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${percent ?? 0}%` }} />
                        </div>
                    </>}
                </UsageLoading>}
        </Card>}

        {overview && <Card title="总览">
            {statsFailed && <p className="mb-3 text-xs text-slate-500">本次更新失败，当前显示上次统计的结果。</p>}
            <dl className="grid grid-cols-2 gap-2">
                {overview.map(item => <div key={item.label} className="min-w-0 rounded-xl bg-slate-50 px-3 py-2.5 last:odd:col-span-2">
                    <dt className="text-[11px] text-slate-500">{item.label}</dt>
                    <dd className="mt-0.5 truncate text-sm font-bold tabular-nums text-slate-700">{item.value}</dd>
                </div>)}
            </dl>
        </Card>}

        {summary && <Card title="角色排行">
            {ranking.length === 0
                ? <p className="text-xs text-slate-500">{range === 'all' ? '暂无聊天记录' : '这一年暂无聊天记录'}</p>
                : <>
                    <ol className="space-y-3">
                        {visibleRanking.map((row, index) => {
                            const meta = [
                                row.encounters > 0 && `见面 ${formatNumber(row.encounters)} 场`,
                                row.calls > 0 && `通话 ${formatNumber(row.calls)} 次`,
                                row.firstChatAt !== null && `${formatDate(row.firstChatAt)}第一次聊天`,
                            ].filter(Boolean).join(' · ');
                            return <li key={row.key} className="min-w-0">
                                <div className="flex items-baseline gap-2">
                                    <span className="w-5 shrink-0 text-xs tabular-nums text-slate-500">{index + 1}</span>
                                    <span className={`min-w-0 flex-1 truncate text-sm font-semibold ${row.deleted ? 'text-slate-500' : 'text-slate-700'}`}>{row.name}</span>
                                    <span className="shrink-0 text-xs font-bold tabular-nums text-slate-600">{formatNumber(row.messages)} 条</span>
                                </div>
                                <div className="ml-7 mt-1 h-1 overflow-hidden rounded-full bg-slate-100">
                                    <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(2, (row.messages / topMessages) * 100)}%` }} />
                                </div>
                                {meta && <p className="ml-7 mt-1 truncate text-[11px] text-slate-500">{meta}</p>}
                            </li>;
                        })}
                    </ol>
                    {ranking.length > RANKING_PREVIEW && <button type="button" onClick={() => setShowAllRanking(value => !value)}
                        className="mt-3 w-full rounded-xl bg-slate-100 py-2 text-xs font-bold text-slate-600">
                        {showAllRanking ? '收起' : `查看全部 ${ranking.length} 个`}
                    </button>}
                </>}
        </Card>}

        <Card title="各功能">
            <dl className="divide-y divide-slate-100">
                {featureRows.map(item => <div key={item.label} className="flex items-baseline justify-between gap-3 py-2">
                    <dt className="text-xs text-slate-600">{item.label}</dt>
                    <dd className="text-right text-xs font-bold tabular-nums text-slate-700">
                        {item.value === null ? <span className="font-normal text-slate-500">—</span> : countText(item.value, item.unit)}
                        {item.allTime && item.value !== null && <span className="ml-1 font-normal text-slate-500">（全部时间）</span>}
                    </dd>
                </div>)}
            </dl>
            {featuresFailed && <p className="mt-2 text-xs leading-relaxed text-slate-500">记忆宫殿、日记、相册、记账、写歌、好友圈的数据读取失败。</p>}
        </Card>

        <button type="button" disabled={refreshing} onClick={() => { trackEvent('重新统计使用情况'); void refresh(true); }}
            className="w-full rounded-xl bg-slate-100 py-3 text-xs font-bold text-slate-600 disabled:opacity-50">
            {refreshing ? `正在统计${percent !== null ? ` ${percent}%` : '…'}` : '重新统计'}
        </button>

        <p className="text-center text-xs text-slate-500">仅统计此设备上现有的记录。</p>
    </div>;
}
