/**
 * 设置 →「使用情况」页的内容（外壳是 Settings.tsx 里的 SettingsDetailPage）。两个页签：统计、存储用量。
 * 统计的数据来自 utils/usageStats.ts：先显示上次存下的结果，同时后台核对刷新，设计见 docs/year-review.md「使用情况页」。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOS } from '../../context/OSContext';
import { trackEvent } from '../../utils/analytics';
import { readCachedUsageStats, readFeatureCounts, refreshUsageStats, summarizeUsage, type FeatureCount, type FeatureCounts, type UsageStats } from '../../utils/usageStats';
import { buildUsageRanking } from '../../utils/usageRanking';
import AmsgTabBar from './AmsgTabBar';
import StorageUsagePanel from './StorageUsagePanel';

export type UsageTab = 'stats' | 'storage';
const PAGE_TABS = [{ id: 'stats', label: '统计' }, { id: 'storage', label: '存储用量' }];
type Range = 'all' | 'year';
const RANGES: { id: Range; label: string }[] = [{ id: 'all', label: '全部时间' }, { id: 'year', label: '今年' }];
/** 排行默认显示的名次 */
const RANKING_PREVIEW = 5;

const formatNumber = (n: number) => n.toLocaleString('zh-CN');
const formatDate = (timestamp: number) => new Date(timestamp).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' });
const countText = (n: number, unit: string) => (n > 0 ? `${formatNumber(n)} ${unit}` : '还没有');

const Card: React.FC<{ title?: string; children: React.ReactNode }> = ({ title, children }) => (
    <section className="rounded-3xl border border-slate-200/80 bg-[#fffefe] p-5 shadow-[0_8px_24px_rgba(15,23,42,0.05)]">
        {title && <h3 className="mb-3 text-sm font-semibold tracking-wider text-slate-600">{title}</h3>}
        {children}
    </section>
);

export default function UsageStatsPage({ initialTab, onManageFonts }: { initialTab: UsageTab; onManageFonts: () => void }) {
    const [tab, setTab] = useState<UsageTab>(initialTab);
    // 统计要扫消息表，第一次切到「统计」才开始算；算过就留着，切回来时间范围不重置
    const [statsShown, setStatsShown] = useState(initialTab === 'stats');
    const selectTab = (id: string) => { setTab(id as UsageTab); if (id === 'stats') setStatsShown(true); };
    return <div className="space-y-5">
        <AmsgTabBar tabs={PAGE_TABS} selected={tab} onSelect={selectTab} label="使用情况" prefix="usage" />
        {statsShown && <div role="tabpanel" id="usage-panel-stats" aria-labelledby="usage-tab-stats" hidden={tab !== 'stats'}><UsageStatsTab /></div>}
        {tab === 'storage' && <div role="tabpanel" id="usage-panel-storage" aria-labelledby="usage-tab-storage">
            <Card><StorageUsagePanel onManageFonts={onManageFonts} /></Card>
        </div>}
    </div>;
}

function UsageStatsTab() {
    const { characters, groups } = useOS();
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

    const year = new Date().getFullYear();
    const summary = useMemo(() => (stats ? summarizeUsage(stats, range === 'all' ? 'all' : year) : null), [stats, range, year]);
    const ranking = useMemo(() => (summary ? buildUsageRanking(summary.objects, characters, groups) : []), [summary, characters, groups]);
    const topMessages = ranking[0]?.messages || 1;
    const visibleRanking = showAllRanking ? ranking : ranking.slice(0, RANKING_PREVIEW);
    const percent = progress && progress.total > 0 ? Math.min(100, Math.round((progress.read / progress.total) * 100)) : null;

    const selectRange = (next: Range) => {
        if (next === range) return;
        trackEvent('切换使用情况时间范围', { 范围: next === 'all' ? '全部时间' : '今年' });
        setRange(next);
    };

    /** 分不了年的表在「今年」下也给总数，并标出是全部时间的数 */
    const featureValue = (count: FeatureCount | undefined) => {
        if (!count) return { value: null, allTime: false };
        if (range === 'all') return { value: count.total, allTime: false };
        if (!count.byYear) return { value: count.total, allTime: true };
        return { value: count.byYear[year] ?? 0, allTime: false };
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
        { label: range === 'all' ? '第一次发言' : '今年第一次发言', value: summary.firstUserMessageAt === null ? '还没有' : formatDate(summary.firstUserMessageAt) },
    ];

    // 还没有任何结果时，总览和排行的位置显示进度或失败
    const pendingBlock = statsFailed
        ? <p className="text-xs leading-relaxed text-slate-500">聊天记录没能统计出来，可以点下方「重新统计」再试。</p>
        : <div role="status" className="space-y-2">
            <p className="text-xs text-slate-500">正在统计聊天记录{progress ? ` · ${formatNumber(progress.read)} / ${formatNumber(progress.total)} 条` : '…'}</p>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${percent ?? 0}%` }} />
            </div>
        </div>;

    return <div className="space-y-5">
        <div role="radiogroup" aria-label="时间范围" className="flex gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
            {RANGES.map(item => <button key={item.id} type="button" role="radio" aria-checked={range === item.id} onClick={() => selectRange(item.id)}
                className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition-all ${range === item.id ? 'bg-primary text-white shadow-sm' : 'text-slate-600 active:bg-white/60'}`}>{item.label}</button>)}
        </div>
        <div className="space-y-5">
            <Card title="总览">
                {overview ? <>
                    {statsFailed && <p className="mb-3 text-[11px] text-slate-500">这次没能更新，显示的是上次统计的结果。</p>}
                    <dl className="grid grid-cols-2 gap-2">
                        {overview.map(item => <div key={item.label} className="min-w-0 rounded-xl bg-slate-50 px-3 py-2.5 last:odd:col-span-2">
                            <dt className="text-[11px] text-slate-500">{item.label}</dt>
                            <dd className="mt-0.5 truncate text-sm font-bold tabular-nums text-slate-700">{item.value}</dd>
                        </div>)}
                    </dl>
                </> : pendingBlock}
            </Card>

            <Card title="角色排行">
                {!summary ? pendingBlock : ranking.length === 0
                    ? <p className="text-xs text-slate-500">{range === 'all' ? '还没有聊天记录' : '今年还没有聊天记录'}</p>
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
                                        <span className="w-5 shrink-0 text-xs tabular-nums text-slate-400">{index + 1}</span>
                                        <span className={`min-w-0 flex-1 truncate text-sm font-semibold ${row.deleted ? 'text-slate-400' : 'text-slate-700'}`}>{row.name}</span>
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
            </Card>

            <Card title="各功能">
                <dl className="divide-y divide-slate-100">
                    {featureRows.map(item => <div key={item.label} className="flex items-baseline justify-between gap-3 py-2">
                        <dt className="text-xs text-slate-600">{item.label}</dt>
                        <dd className="text-right text-xs font-bold tabular-nums text-slate-700">
                            {item.value === null ? <span className="font-normal text-slate-400">—</span> : countText(item.value, item.unit)}
                            {item.allTime && item.value !== null && <span className="ml-1 font-normal text-slate-400">（全部时间）</span>}
                        </dd>
                    </div>)}
                </dl>
                {featuresFailed && <p className="mt-2 text-[11px] leading-relaxed text-slate-500">记忆宫殿、日记、相册、记账、写歌、好友圈这几项没能读出来。</p>}
            </Card>

            <button type="button" disabled={refreshing} onClick={() => { trackEvent('重新统计使用情况'); void refresh(true); }}
                className="w-full rounded-xl bg-slate-100 py-3 text-xs font-bold text-slate-600 disabled:opacity-50">
                {refreshing ? `正在统计${percent !== null ? ` ${percent}%` : '…'}` : '重新统计'}
            </button>
        </div>

        <p className="text-center text-[11px] text-slate-400">数的是这台设备上现有的记录。</p>
    </div>;
}
