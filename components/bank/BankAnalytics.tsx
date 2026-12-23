import { ForkKnife, Bus, ShoppingBag, GameController, Receipt, Pill, Books, Package, Sun, CalendarDots, CalendarBlank, Book, Robot, Lightbulb, ChartBar, Notepad, Tray, Target, Gauge, type Icon } from '@phosphor-icons/react';

import React, { useMemo, useState, useEffect } from 'react';
import { BankTransaction, SavingsGoal, APIConfig } from '../../types';
import { safeResponseJson, extractContent } from '../../utils/safeApi';
import { getLocalDateKey } from '../../utils/localDate';
import { shareOrDownloadFile } from '../../utils/shareExport';
import { formatMoney, roundMoney, sumMoney } from '../../utils/format';
import { DB } from '../../utils/db';
import { formatLedgerCsv, isExpense, ledgerTotals } from '../../utils/bankLedger';
import { matchesSearch } from '../../utils/textSearch';
import SearchField from '../os/SearchField';
import SearchHighlight from '../os/SearchHighlight';

const LIST_PAGE = 50;

interface Props {
    transactions: BankTransaction[];
    goals: SavingsGoal[];
    currency: string;
    onDeleteTx: (id: string) => void;
    apiConfig?: APIConfig;
    dailyBudget?: number;
}

// Category definitions with icons and colors
const CATEGORIES: Record<string, { icon: Icon; label: string; color: string; gradient: string }> = {
    food: { icon: ForkKnife, label: '餐饮', color: '#FF7043', gradient: 'from-orange-400 to-red-500' },
    transport: { icon: Bus, label: '交通', color: '#42A5F5', gradient: 'from-blue-400 to-indigo-500' },
    shopping: { icon: ShoppingBag, label: '购物', color: '#AB47BC', gradient: 'from-purple-400 to-pink-500' },
    entertainment: { icon: GameController, label: '娱乐', color: '#66BB6A', gradient: 'from-green-400 to-teal-500' },
    bills: { icon: Receipt, label: '账单', color: '#FFA726', gradient: 'from-yellow-400 to-orange-500' },
    health: { icon: Pill, label: '医疗', color: '#EF5350', gradient: 'from-red-400 to-rose-500' },
    education: { icon: Books, label: '学习', color: '#5C6BC0', gradient: 'from-indigo-400 to-purple-500' },
    other: { icon: Package, label: '其他', color: '#78909C', gradient: 'from-gray-400 to-slate-500' }
};

const BankAnalytics: React.FC<Props> = ({ transactions, goals, currency, onDeleteTx, apiConfig, dailyBudget = 100 }) => {
    const [viewMode, setViewMode] = useState<'today' | 'week' | 'month' | 'all'>('today');
    const [selectedMonth, setSelectedMonth] = useState(() => getLocalDateKey().slice(0, 7));
    const [exportBusy, setExportBusy] = useState(false);
    const [exportError, setExportError] = useState('');
    const [isAnalyzing, setIsAnalyzing] = useState(false);
    const [categorizedTx, setCategorizedTx] = useState<Record<string, string>>({});
    const [aiSummary, setAiSummary] = useState<string>('');
    const [search, setSearch] = useState('');
    const [listLimit, setListLimit] = useState(LIST_PAGE);
    useEffect(() => setListLimit(LIST_PAGE), [viewMode, selectedMonth, search]);

    // Get date ranges
    const today = getLocalDateKey();
    const currentMonth = today.slice(0, 7);

    // Calculate week start (Monday)
    const getWeekStart = () => {
        const now = new Date();
        const day = now.getDay();
        const diff = now.getDate() - day + (day === 0 ? -6 : 1); // Adjust for Sunday
        const weekStart = new Date(now.setDate(diff));
        return getLocalDateKey(weekStart);
    };
    const weekStart = getWeekStart();

    // Filter transactions by time period
    const filteredTx = useMemo(() => {
        return transactions.filter(tx => {
            if (viewMode === 'today') return tx.dateStr === today;
            if (viewMode === 'week') return tx.dateStr >= weekStart && tx.dateStr <= today;
            if (viewMode === 'month') return tx.dateStr.startsWith(selectedMonth);
            return true;
        });
    }, [transactions, viewMode, today, weekStart, selectedMonth]);

    // Calculate totals
    const expenseTx = useMemo(() => filteredTx.filter(isExpense), [filteredTx]);
    const { expense: totalSpent, income: totalIncome, balance } = useMemo(() => ledgerTotals(filteredTx), [filteredTx]);

    // CSV Export
    const handleExportCSV = async (scope: 'all' | 'current') => {
        if (exportBusy) return;
        setExportBusy(true); setExportError('');
        try {
        const rows = scope === 'all' ? await DB.getAllTransactions() : filteredTx;
        if (!rows.length) { setExportError('该范围暂无记录'); return; }
        await shareOrDownloadFile({
            content: formatLedgerCsv(rows, tx => CATEGORIES[categorizedTx[tx.id] || guessCategory(tx.note)]?.label || '其他'),
            fileName: `记账记录_${scope === 'all' ? '全部' : viewMode === 'month' ? selectedMonth : viewMode}_${today}.csv`,
            mimeType: 'text/csv;charset=utf-8',
            shareTitle: 'SullyOS·糯米机 记账记录',
        });
        } catch { setExportError('导出失败，请重试'); }
        finally { setExportBusy(false); }
    };

    // Group by category
    const categoryData = useMemo(() => {
        const groups: Record<string, { total: number; count: number; items: BankTransaction[] }> = {};

        expenseTx.forEach(tx => {
            const cat = categorizedTx[tx.id] || guessCategory(tx.note);
            if (!groups[cat]) groups[cat] = { total: 0, count: 0, items: [] };
            groups[cat].total += tx.amount;
            groups[cat].count++;
            groups[cat].items.push(tx);
        });

        return Object.entries(groups)
            .map(([key, data]) => ({ category: key, ...data, total: roundMoney(data.total), percentage: totalSpent > 0 ? (data.total / totalSpent) * 100 : 0 }))
            .sort((a, b) => b.total - a.total);
    }, [expenseTx, categorizedTx, totalSpent]);

    // Simple keyword-based category guessing
    function guessCategory(note: string): string {
        const lower = note.toLowerCase();
        if (/饭|餐|吃|外卖|食|奶茶|咖啡|早|午|晚|火锅|烧烤|面|饮/.test(lower)) return 'food';
        if (/车|地铁|公交|打车|油|加油|停车|出租/.test(lower)) return 'transport';
        if (/买|购|淘宝|京东|拼多多|商场|超市|衣服/.test(lower)) return 'shopping';
        if (/游戏|电影|娱乐|ktv|酒吧|玩/.test(lower)) return 'entertainment';
        if (/话费|水电|房租|网费|会员|订阅/.test(lower)) return 'bills';
        if (/医|药|健康|体检|看病/.test(lower)) return 'health';
        if (/书|课|学习|培训|教育/.test(lower)) return 'education';
        return 'other';
    }

    // 搜索只筛下面的明细，上方的合计、分类、导出仍按所选范围的全部记录
    const listedTx = useMemo(() => search.trim() ? filteredTx.filter(tx => {
        const cat = CATEGORIES[categorizedTx[tx.id] || guessCategory(tx.note)] || CATEGORIES.other;
        return matchesSearch(`${tx.note} ${isExpense(tx) ? cat.label : '收入'} ${formatMoney(tx.amount)}`, search);
    }) : filteredTx, [filteredTx, categorizedTx, search]);

    // AI categorization and summary
    const analyzeWithAI = async () => {
        if (!apiConfig?.apiKey || expenseTx.length === 0) return;

        setIsAnalyzing(true);
        try {
            const txList = expenseTx.map(tx => `- ${tx.note}: ${currency}${formatMoney(tx.amount)}`).join('\n');
            const periodLabel = viewMode === 'today' ? '今天' : viewMode === 'week' ? '本周' : viewMode === 'month' ? selectedMonth : '全部记录';

            const prompt = `作为一个财务分析助手，分析以下消费记录：

${txList}

任务：
1. 为每笔消费分配类别 (food/transport/shopping/entertainment/bills/health/education/other)
2. 写一段简短有趣的总结（2-3句话），用轻松的语气评价${periodLabel}的消费习惯

输出JSON格式：
{
  "categories": { "消费备注1": "类别", "消费备注2": "类别" },
  "summary": "总结文字"
}`;

            const res = await fetch(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
                body: JSON.stringify({ model: apiConfig.model, messages: [{ role: 'user', content: prompt }] }),
                __sullyMeta: { appId: 'bank', appName: '银行', purpose: '账单消费点评' },
            } as RequestInit);

            if (res.ok) {
                const data = await safeResponseJson(res);
                let jsonStr = extractContent(data).replace(/```json/g, '').replace(/```/g, '').trim();
                const result = JSON.parse(jsonStr);

                // Map categories to transaction IDs
                const newCategories: Record<string, string> = { ...categorizedTx };
                expenseTx.forEach(tx => {
                    if (result.categories[tx.note]) {
                        newCategories[tx.id] = result.categories[tx.note];
                    }
                });
                setCategorizedTx(newCategories);
                setAiSummary(result.summary || '');
            }
        } catch (e) {
            console.error('AI analysis failed:', e);
        } finally {
            setIsAnalyzing(false);
        }
    };

    // Total savings progress
    const totalSaved = useMemo(() => sumMoney(goals.map(g => g.currentAmount)), [goals]);
    const nextGoal = useMemo(() => goals.find(g => !g.isCompleted) || goals[0], [goals]);

    // Budget status for today
    const budgetRemaining = roundMoney(dailyBudget - (viewMode === 'today' ? totalSpent : 0));
    const budgetStatus = budgetRemaining >= 0 ? 'good' : 'over';

    return (
        <div className="cafe-ledger min-h-full">

            {/* Hero Section - Summary Card */}
            <div className="cafe-ledger-hero">

                <div className="relative z-10 p-5 pt-3">
                    {/* Period Selector */}
                    <div className="cafe-periods flex p-1 rounded-2xl mb-5">
                        {[
                            { key: 'today', label: '今日', icon: Sun },
                            { key: 'week', label: '本周', icon: CalendarDots },
                            { key: 'month', label: '按月', icon: CalendarBlank },
                            { key: 'all', label: '全部', icon: Book }
                        ].map(p => (
                            <button
                                key={p.key} aria-pressed={viewMode === p.key}
                                onClick={() => setViewMode(p.key as any)}
                                className={`flex-1 py-2.5 text-xs font-bold rounded-xl transition-all duration-300 flex items-center justify-center gap-1.5`}
                            >
                                <p.icon className="w-4 h-4" weight="duotone" />
                                <span>{p.label}</span>
                            </button>
                        ))}
                    </div>

                    {viewMode === 'month' && <label className="block text-center text-xs text-[var(--ink)] mb-4">选择月份 <input aria-label="账本月份" type="month" value={selectedMonth} onChange={e => setSelectedMonth(e.target.value || currentMonth)} className="ml-2 p-2 rounded-xl text-[var(--ink)]"/></label>}
                    {/* Main Stats */}
                    <div className="text-center mb-4">
                        <div className="text-xs text-[var(--ink)] uppercase tracking-widest mb-1">
                            {viewMode === 'today' ? '今日支出' : viewMode === 'week' ? '本周支出' : viewMode === 'month' ? `${selectedMonth} 支出` : '全部支出'}
                        </div>
                        <div className="text-5xl font-black text-[var(--ink)] font-mono tracking-tight">
                            {currency}{formatMoney(totalSpent)}
                        </div>
                        <div className="text-sm text-[var(--ink)] mt-1">
                            共 {filteredTx.length} 笔
                        </div>
                        <div className="text-sm text-[var(--ink)] mt-3">收入 {currency}{formatMoney(totalIncome)} · 结余 {currency}{formatMoney(balance)}</div>
                    </div>

                    {/* Budget Status (Today only) */}
                    {viewMode === 'today' && (
                        <div className={`p-4 rounded-2xl backdrop-blur-md border ${
                            budgetStatus === 'good'
                                ? 'bg-[var(--inset)] border-transparent'
                                : 'bg-red-400/10 border-red-400/50'
                        }`}>
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <Gauge className="w-6 h-6" weight="duotone" />
                                    <span className="text-sm text-[var(--ink)] font-medium">
                                        {budgetStatus === 'good' ? '预算还剩' : '已超支'}
                                    </span>
                                </div>
                                <span className="text-2xl font-black font-mono">
                                    {budgetStatus === 'good' ? '+' : ''}{currency}{formatMoney(Math.abs(budgetRemaining))}
                                </span>
                            </div>
                            <div className="mt-2 h-2 bg-black/20 rounded-full overflow-hidden">
                                <div
                                    className={`h-full rounded-full transition-all duration-500 ${
                                        budgetStatus === 'good' ? 'bg-[var(--accent)]' : 'bg-red-400'
                                    }`}
                                    style={{ width: `${Math.min(100, (totalSpent / dailyBudget) * 100)}%` }}
                                ></div>
                            </div>
                            <div className="text-[10px] text-[var(--ink)] mt-1 text-right">
                                预算 {currency}{dailyBudget}
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Content Area */}
            <div className="p-5 space-y-5">

                {/* AI Summary Card */}
                {(aiSummary || filteredTx.length > 0) && (
                    <div className="cafe-ledger-card p-5 relative overflow-hidden">

                        <div className="flex items-center justify-between mb-3 relative z-10">
                            <div className="flex items-center gap-2">
                                <span className="cafe-ledger-icon w-8 h-8 rounded-xl flex items-center justify-center"><Robot className="w-5 h-5" weight="duotone" /></span>
                                <span className="text-sm font-bold text-[var(--ink)]">AI 消费分析</span>
                            </div>
                            <button
                                onClick={analyzeWithAI}
                                disabled={isAnalyzing || !apiConfig?.apiKey}
                                className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                                    isAnalyzing
                                        ? 'bg-[var(--inset)] text-[var(--ink)]'
                                        : 'bg-[var(--ink)] text-[var(--paper)] active:scale-95'
                                }`}
                            >
                                {isAnalyzing ? (
                                    <span className="flex items-center gap-1.5">
                                        <span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                                        分析中
                                    </span>
                                ) : '生成总结'}
                            </button>
                        </div>

                        {aiSummary ? (
                            <div className="bg-[var(--inset)] p-4 rounded-2xl text-sm text-[var(--ink)] leading-relaxed relative z-10">
                                <Lightbulb className="w-5 h-5 inline mr-2" weight="duotone" />
                                {aiSummary}
                            </div>
                        ) : (
                            <div className="text-center py-4 text-[var(--ink)] text-xs">
                                点击"生成总结"让 AI 分析你的消费习惯
                            </div>
                        )}
                    </div>
                )}

                {/* Category Breakdown */}
                {categoryData.length > 0 && (
                    <div className="cafe-ledger-card p-5">
                        <div className="flex items-center gap-2 mb-4">
                            <span className="cafe-ledger-icon w-8 h-8 rounded-xl flex items-center justify-center"><ChartBar className="w-5 h-5" weight="duotone" /></span>
                            <span className="text-sm font-bold text-[var(--ink)]">消费分类</span>
                        </div>

                        <div className="space-y-3">
                            {categoryData.map(({ category, total, count, percentage }) => {
                                const cat = CATEGORIES[category] || CATEGORIES.other;
                                return (
                                    <div key={category} className="group">
                                        <div className="flex items-center justify-between mb-1.5">
                                            <div className="flex items-center gap-2">
                                                <cat.icon className="w-5 h-5" weight="duotone" />
                                                <span className="text-sm font-bold text-[var(--ink)]">{cat.label}</span>
                                                <span className="text-[10px] text-[var(--ink)] bg-[var(--inset)] px-2 py-0.5 rounded-full">{count}笔</span>
                                            </div>
                                            <span className="font-mono font-bold text-[var(--ink)]">{currency}{formatMoney(total)}</span>
                                        </div>
                                        <div className="h-3 bg-[var(--inset)] rounded-full overflow-hidden">
                                            <div
                                                className={`h-full bg-[var(--accent)] rounded-full transition-all duration-700 relative`}
                                                style={{ backgroundColor:cat.color, width: `${percentage}%` }}
                                            >

                                            </div>
                                        </div>
                                        <div className="text-right text-[10px] text-[var(--ink)] mt-0.5">{percentage.toFixed(1)}%</div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* Transaction List */}
                <div className="cafe-ledger-card p-5">
                    <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-2">
                            <span className="cafe-ledger-icon w-8 h-8 rounded-xl flex items-center justify-center"><Notepad className="w-5 h-5" weight="duotone" /></span>
                            <span className="text-sm font-bold text-[var(--ink)]">收支明细</span>
                        </div>
                        {transactions.length > 0 && (
                            <button disabled={exportBusy} onClick={() => void handleExportCSV('all')} className="flex items-center gap-1 px-3 py-1.5 bg-[var(--inset)] hover:bg-[var(--inset)] border border-[var(--inset)] rounded-xl text-[10px] font-bold text-[var(--ink)] active:scale-95 transition-all">
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-3.5 h-3.5"><path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" /></svg>
                                {exportBusy ? '导出中…' : '导出全部 CSV'}
                            </button>
                        )}
                    </div>

                    <button disabled={exportBusy || !filteredTx.length} className="text-xs text-[var(--ink)] mb-3 disabled:opacity-40" onClick={() => void handleExportCSV('current')}>导出当前范围 CSV</button>
                    {exportError && <p role="alert" className="text-xs text-red-600">{exportError}</p>}
                    {(transactions.length > 10 || search) && (
                        <SearchField value={search} onChange={setSearch} aria-label="搜索收支明细" placeholder="搜索备注、分类或金额"
                            className="mb-3 text-[var(--ink)]" inputClassName="min-h-[44px] rounded-xl bg-[var(--inset)] text-sm text-[var(--ink)] outline-none placeholder:text-[var(--ink)] placeholder:opacity-60" />
                    )}
                    {search.trim() && listedTx.length === 0 ? (
                        <div className="py-10 text-center text-sm text-[var(--ink)]">
                            未找到匹配的记录
                            {viewMode !== 'all' && <button type="button" className="mx-auto mt-2 block min-h-[44px] px-4 text-xs font-bold underline" onClick={() => setViewMode('all')}>显示全部</button>}
                        </div>
                    ) : filteredTx.length === 0 ? (
                        <div className="text-center py-12">
                            <div className="mb-3 opacity-40"><Tray className="w-16 h-16 mx-auto" weight="duotone" /></div>
                            <div className="text-sm text-[var(--ink)]">
                                该范围暂无收支记录
                            </div>
                            <div className="text-xs text-[var(--ink)] mt-1">点击右上角开始记账</div>
                        </div>
                    ) : (
                        // key 带上筛选条件：换了条件就从头看起
                        <div key={`${viewMode}|${selectedMonth}|${search}`} className="space-y-3 max-h-[400px] overflow-y-auto no-scrollbar">
                            {listedTx.slice(0, listLimit).map(tx => {
                                const cat = CATEGORIES[categorizedTx[tx.id] || guessCategory(tx.note)] || CATEGORIES.other;
                                return (
                                    <div key={tx.id} className="flex items-center justify-between p-3 rounded-2xl bg-[var(--inset)] hover:bg-[var(--inset)] transition-colors group relative">
                                        <div className="flex items-center gap-3">
                                            <div className="w-11 h-11 rounded-xl bg-[var(--paper)] flex items-center justify-center shadow-inner">
                                                <cat.icon className="w-6 h-6" weight="duotone" />
                                            </div>
                                            <div>
                                                <div className="font-bold text-[var(--ink)] text-sm"><SearchHighlight text={tx.note} query={search} /></div>
                                                <div className="text-[10px] text-[var(--ink)] flex items-center gap-2">
                                                    <span>{tx.dateStr} {new Date(tx.timestamp).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}</span>
                                                    <span className="px-1.5 py-0.5 bg-[var(--paper)] rounded text-[9px]" style={{ color: cat.color }}>{isExpense(tx) ? cat.label : '收入'}</span>
                                                </div>
                                            </div>
                                        </div>
                                        <div className={`font-mono font-bold ${isExpense(tx) ? 'text-[#E64A19]' : 'text-[#388667]'}`}>{isExpense(tx) ? '−' : '+'}{currency}{formatMoney(tx.amount)}</div>

                                        <button
                                            onClick={() => onDeleteTx(tx.id)}
                                            aria-label="删除此记录"
                                            className="absolute right-1 top-1 w-5 h-5 rounded-full bg-red-50 text-red-400 hover:bg-red-100 flex items-center justify-center opacity-70 hover:opacity-100 transition-all text-xs"
                                        >
                                            ×
                                        </button>
                                    </div>
                                );
                            })}
                            {listedTx.length > listLimit && (
                                <button type="button" onClick={() => setListLimit(limit => limit + LIST_PAGE)} className="w-full min-h-[44px] rounded-2xl bg-[var(--inset)] text-xs font-bold text-[var(--ink)]">加载更多</button>
                            )}
                        </div>
                    )}
                </div>

                {/* Savings Progress */}
                {goals.length > 0 && (
                    <div className="cafe-ledger-card p-5 relative overflow-hidden">

                        <div className="flex items-center gap-2 mb-3 relative z-10">
                            <Target className="w-5 h-5" weight="duotone" />
                            <span className="text-sm font-bold">储蓄进度</span>
                        </div>

                        <div className="text-3xl font-black font-mono mb-3 relative z-10">{currency}{formatMoney(totalSaved)}</div>

                        {nextGoal && (
                            <div className="bg-[var(--inset)] rounded-xl p-3 relative z-10">
                                <div className="flex justify-between text-xs mb-2">
                                    <span className="opacity-80">下一目标: {nextGoal.name}</span>
                                    <span className="font-bold">{currency}{formatMoney(nextGoal.targetAmount - nextGoal.currentAmount)}</span>
                                </div>
                                <div className="h-2 bg-black/20 rounded-full overflow-hidden">
                                    <div
                                        className="h-full bg-[var(--accent)] rounded-full"
                                        style={{ width: `${Math.min(100, (nextGoal.currentAmount / nextGoal.targetAmount) * 100)}%` }}
                                    ></div>
                                </div>
                            </div>
                        )}
                    </div>
                )}

            </div>
        </div>
    );
};

export default BankAnalytics;
