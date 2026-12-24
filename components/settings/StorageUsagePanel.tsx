/**
 * 本机存储用量面板
 *
 * 摆在「备份与恢复」板块顶部，回答两件事：数据多大、系统会不会随手把它清掉。
 *
 * 总量和持久化状态是秒回的，进来就显示；「都是些什么占的」要翻库，所以折叠起来、
 * 点开才算，算的时候显示进度，别让用户对着空白等。
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    readStorageOverview,
    requestPersistentStorage,
    computeStorageBreakdown,
    formatBytes,
    isUsageEstimateInflated,
    type StorageOverview,
    type StorageBreakdown,
    type BreakdownProgress,
} from '../../utils/storageStats';
import { optimizeReadMessage, optimizeResourceStorage, orphanGcOutcomeLabel, type OptimizeProgress, type OptimizeResult } from '../../utils/storageOptimize';
import { isLargeValueReadError } from '../../utils/indexedDbRead';
import { trackEvent } from '../../utils/analytics';
import { IS_PACKAGED_APP } from '../../utils/iosPackage';
import { HOST } from '../../utils/platformWording';
import { isAutoBackupSupported, subscribeAutoBackup } from '../../utils/autoBackup';
import { formatAutoBackupTime, readAutoBackupState } from '../../utils/autoBackupState';
import { scanDuplicateChatVoices, mergeDuplicateChatVoices, type VoiceScan } from '../../utils/duplicateChatVoices';

/**
 * 算好的结果放模块级缓存：SettingsSection 收起时会把子树整个卸载，
 * 不缓存的话用户每收一次再展开就得重算一遍。要最新数字点「重新计算」。
 */
let cachedBreakdown: StorageBreakdown | null = null;

/**
 * 分类合计和 estimate() 总量差多少才值得单独交代。
 * 绝对值够大、或者占了总量一成以上都算 —— 只看绝对值的话，几百 KB 的小库永远不显示，
 * 用户会盯着「总共 165 KB，细分只有 9 KB」发懵。
 */
const OTHER_USAGE_MIN_BYTES = 1024 * 1024;
const OTHER_USAGE_MIN_RATIO = 0.1;

/** 合并完成后自动刷新前留的一点时间，让用户看清这轮到底做了什么。 */
const MERGE_RELOAD_DELAY_MS = 2500;

/**
 * 合并过重复图片就排一次整页刷新，排过了就不再排。
 *
 * 计时器和标记都放在组件外面，是因为这次刷新是数据一致性动作，不是界面上的顺手事：
 * 合并只改了库里的引用，内存里的 theme / customIcons 还捏着合并前的令牌，带着它导出
 * 备份，同一张图会被写成两份。所以用户在这 2.5 秒里收起板块、退出设置页、或者再点一次
 * 「一键优化」（这些都会把面板卸掉或重置状态），刷新照样得来。
 */
let mergeReloadScheduled = false;
function scheduleMergeReload(): void {
    if (mergeReloadScheduled) return;
    mergeReloadScheduled = true;
    setTimeout(() => window.location.reload(), MERGE_RELOAD_DELAY_MS);
}

type PersistAttempt = 'none' | 'granted' | 'denied';

/**
 * 把优化结果讲成人话。三笔账分开说：清掉没人用的图片和转格式是当场就省下的，合并重复
 * 多出来的那几份要等下一次点优化才清（合并只改引用、不删图，见 utils/storageOptimize.ts 文件头）。
 */
export function describeOptimizeResult(r: OptimizeResult): string {
    const parts: string[] = [];
    if (r.orphansDeleted > 0) {
        parts.push(`已清理 ${r.orphansDeleted} 张未使用的图片${r.orphanBytesFreed > 0 ? `，释放约 ${formatBytes(r.orphanBytesFreed)}` : ''}`);
    }
    if (r.converted > 0) {
        parts.push(`已将 ${r.converted} 张旧格式图片转为省空间格式，释放约 ${formatBytes(Math.max(0, r.bytesBefore - r.bytesAfter))}`);
    }
    if (r.mergedDuplicates > 0) {
        parts.push(`已合并 ${r.mergedDuplicates} 份重复的图片，多余的约 ${formatBytes(r.reclaimableBytes)} 将在下次优化时清理`);
    }
    if (r.vectorsCompacted > 0) {
        parts.push(`已将 ${r.vectorsCompacted} 条记忆索引转为紧凑格式`);
    }
    if (r.linksCompacted > 0) {
        parts.push(`已整理 ${r.linksCompacted} 条记忆连接的小数精度，连接全部保留`);
    }
    const reloadNote = r.mergedDuplicates > 0
        ? '页面即将刷新，界面和备份将使用合并后的图片。'
        : r.charactersUpdated > 0 ? '页面即将刷新，界面将使用转换后的角色图片。' : '';
    // 清理没执行、或者一张没删却有一批判断不了的，都得说出来：这两种和「本来就没垃圾」长得一样。
    const orphanNote = r.orphanGcSkipped
        ? `未使用图片的清理未执行：${r.orphanGcSkipped}。`
        : r.orphansDeleted === 0 && r.orphansUndecided > 0
            ? `有 ${r.orphansUndecided} 张图片无法确认是否仍在使用，已全部保留。`
            : '';
    const vectorNote = orphanNote
        + (r.vectorError ? `记忆数据压缩未完成：${r.vectorError}。再次点击可继续处理。` : '')
        + (r.linkError ? `记忆连接整理未完成：${r.linkError}。再次点击可继续处理。` : '');
    const readNote = r.unreadableRows > 0
        ? `有 ${r.unreadableRows} 条本地记录重试后仍无法读取，已跳过相关处理。请保留应用数据，重新打开后重试。`
        : '';
    const scanNote = r.scanUnavailable ? '本次未能完成重复图片检查，已跳过合并。' : '';
    const failureNote = r.failed > 0 ? `有 ${r.failed} 张图片转换失败，已保留原样。` : '';
    const completed = parts.length ? `${parts.join('；')}。` : '';
    return completed + failureNote + readNote + scanNote + vectorNote + reloadNote || '暂无可优化的内容。';
}

/** 自动备份这一行：关着、还没成功过，或上次成功的时间。 */
const AutoBackupStatusRow: React.FC = () => {
    const [state, setState] = useState(readAutoBackupState);
    useEffect(() => subscribeAutoBackup(() => setState(readAutoBackupState())), []);
    const ok = state.enabled && state.lastSuccessAt > 0;
    return (
        <div className="border-t border-slate-100 py-3 flex items-center gap-1.5 min-w-0">
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${ok ? 'bg-emerald-500' : 'bg-amber-500'}`} />
            <span className="text-xs font-bold text-slate-600 shrink-0">自动备份</span>
            <span className={`text-xs font-bold tabular-nums truncate ${ok ? 'text-emerald-700' : 'text-amber-700'}`}>
                {!state.enabled ? '已关' : ok ? formatAutoBackupTime(state.lastSuccessAt) : '未备份'}
            </span>
        </div>
    );
};

/** onManageFonts：「导入的字体」那一行的「管理」入口，由设置页传入（打开外观并滚到全局字体）；不传就不显示。 */
const StorageUsagePanel: React.FC<{ onManageFonts?: () => void }> = ({ onManageFonts }) => {
    const [overview, setOverview] = useState<StorageOverview | null>(null);
    const [persisting, setPersisting] = useState(false);
    const [attempt, setAttempt] = useState<PersistAttempt>('none');

    const [expanded, setExpanded] = useState(false);
    const [breakdown, setBreakdown] = useState<StorageBreakdown | null>(cachedBreakdown);
    const [computing, setComputing] = useState(false);
    const [progress, setProgress] = useState<BreakdownProgress | null>(null);
    const [breakdownError, setBreakdownError] = useState(false);

    const [optimizing, setOptimizing] = useState(false);
    const [optimizeProgress, setOptimizeProgress] = useState<OptimizeProgress | null>(null);
    const [optimizeResult, setOptimizeResult] = useState<OptimizeResult | null>(null);
    const [optimizeError, setOptimizeError] = useState<string | null>(null);
    const [voiceScan, setVoiceScan] = useState<VoiceScan | null>(null);
    const [voiceBusy, setVoiceBusy] = useState(false);
    const [voiceStatus, setVoiceStatus] = useState('');

    const aliveRef = useRef(true);
    useEffect(() => {
        aliveRef.current = true;
        return () => { aliveRef.current = false; };
    }, []);

    const refreshOverview = useCallback(async () => {
        const next = await readStorageOverview();
        if (aliveRef.current) setOverview(next);
    }, []);

    useEffect(() => { void refreshOverview(); }, [refreshOverview]);

    const runBreakdown = useCallback(async () => {
        setComputing(true);
        setBreakdownError(false);
        setProgress(null);
        try {
            const result = await computeStorageBreakdown(p => {
                if (aliveRef.current) setProgress(p);
            });
            cachedBreakdown = result;
            if (aliveRef.current) setBreakdown(result);
        } catch {
            if (aliveRef.current) setBreakdownError(true);
        } finally {
            if (aliveRef.current) { setComputing(false); setProgress(null); }
        }
    }, []);

    const handleToggle = useCallback(() => {
        const next = !expanded;
        setExpanded(next);
        if (next) trackEvent('查看存储占用明细');
        if (next && !cachedBreakdown && !computing) void runBreakdown();
    }, [expanded, computing, runBreakdown]);

    const handleOptimize = useCallback(async () => {
        if (optimizing) return;
        setOptimizing(true);
        setOptimizeResult(null);
        setOptimizeError(null);
        setOptimizeProgress(null);
        try {
            const result = await optimizeResourceStorage(p => {
                if (aliveRef.current) setOptimizeProgress(p);
            });
            // 排在面板存活判断之前：引用已经在库里合并了，内存里的旧令牌就得靠刷新换掉，
            // 这件事跟面板还在不在没关系。
            // 角色的图换成令牌也一样：内存里那份还是原图，下次保存角色会整份写回去。
            if (result.mergedDuplicates > 0 || result.charactersUpdated > 0) scheduleMergeReload();
            trackEvent('一键优化资源存储', { 孤儿清理: orphanGcOutcomeLabel(result) });
            if (!aliveRef.current) return;
            setOptimizeResult(result);
            // 用量和细分都变了：总量刷新，细分缓存作废（下次展开重算）
            cachedBreakdown = null;
            setBreakdown(null);
            await refreshOverview();
        } catch (error) {
            if (!aliveRef.current) return;
            const retry = IS_PACKAGED_APP ? '请重新打开 App 后重试。' : '请关闭其他糯米机页面后重试。';
            setOptimizeError(isLargeValueReadError(error)
                ? `部分本机数据无法读取，优化已停止。${retry}如果仍然失败，请先前往「备份与恢复」尝试导出，请勿清理本机数据。`
                : optimizeReadMessage(error));
        } finally {
            if (aliveRef.current) { setOptimizing(false); setOptimizeProgress(null); }
        }
    }, [optimizing, refreshOverview]);

    const handleVoices = async (plan?: VoiceScan) => {
        if (voiceBusy || optimizing) return;
        const action = plan ? '合并' : '扫描';
        setVoiceBusy(true);
        setVoiceScan(null);
        setVoiceStatus(`正在${action}…`);
        const progress = (done: number, total: number) => {
            if (aliveRef.current && done % 10 === 0) setVoiceStatus(`正在${action}（${done + 1}/${total}）…`);
        };
        try {
            if (plan) {
                const { count, bytes } = await mergeDuplicateChatVoices(plan, progress);
                trackEvent('整理重复语音', { 操作: '合并', 结果: '完成' });
                cachedBreakdown = null;
                if (!aliveRef.current) return;
                setBreakdown(null);
                setVoiceStatus(count ? `已合并 ${count} 份重复录音，减少约 ${formatBytes(bytes)} 音频数据。` : '录音已变化，无需合并。');
                await refreshOverview();
            } else {
                const result = await scanDuplicateChatVoices(progress);
                trackEvent('整理重复语音', { 操作: '扫描', 结果: '完成' });
                if (!aliveRef.current) return;
                setVoiceScan(result.duplicates.length ? result : null);
                setVoiceStatus(result.duplicates.length ? `找到 ${result.duplicates.length} 份重复录音，预计可减少 ${formatBytes(result.bytes)}。` : '当前用户空间没有可合并的重复私聊录音。');
            }
        } catch {
            trackEvent('整理重复语音', { 操作: action, 结果: '失败' });
            if (aliveRef.current) setVoiceStatus(`${action}未完成，可以重新扫描。`);
        } finally {
            if (aliveRef.current) setVoiceBusy(false);
        }
    };

    const handlePersist = useCallback(async () => {
        setPersisting(true);
        try {
            const granted = await requestPersistentStorage();
            // 成败都记一笔：要是这个按钮的通过率常年是 0，那它就是个摆设，得换做法。
            trackEvent('申请持久化存储许可', { 结果: granted ? '通过' : '没通过' });
            if (!aliveRef.current) return;
            setAttempt(granted ? 'granted' : 'denied');
            await refreshOverview();
        } finally {
            if (aliveRef.current) setPersisting(false);
        }
    }, [refreshOverview]);

    const usage = overview?.usageBytes ?? null;
    const quota = overview?.quotaBytes ?? null;
    const percent = usage != null && quota != null && quota > 0
        ? Math.min(100, (usage / quota) * 100)
        : null;
    const barColor = percent == null ? 'bg-slate-300'
        : percent >= 90 ? 'bg-gradient-to-r from-rose-400 to-red-500'
        : percent >= 70 ? 'bg-gradient-to-r from-amber-400 to-orange-500'
        : 'bg-primary';

    // estimate() 的总量还包含 Cache Storage（离线缓存的 JS / 图片）这类我们碰不到的东西，
    // 所以分类合计天然会少一截。差得多的时候单独列一行，省得用户以为数字对不上。
    const otherUsage = usage != null && breakdown != null ? usage - breakdown.totalBytes : null;
    const showOtherUsage = otherUsage != null && otherUsage > 0 && (
        otherUsage >= OTHER_USAGE_MIN_BYTES || (usage != null && usage > 0 && otherUsage / usage >= OTHER_USAGE_MIN_RATIO)
    );

    const persisted = overview?.persisted ?? null;

    return (
        <div data-testid="storage-usage-panel" className="mb-5 pb-4 border-b border-slate-100">
            {/* ── 总量 ── */}
            <div className="flex items-baseline justify-between gap-2 mb-1.5">
                <span className="text-xs font-bold text-slate-600">本机数据</span>
                <span className="text-sm font-bold text-slate-700 tabular-nums">
                    {overview == null ? '读取中…' : formatBytes(usage)}
                </span>
            </div>

            {percent != null && (
                <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden mb-1.5">
                    <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${Math.max(1, percent)}%` }} />
                </div>
            )}

            <p className="text-xs text-slate-500 mb-3">
                {overview == null
                    ? `正在读取${HOST}提供的用量…`
                    : !overview.supported
                        ? `${HOST}未提供存储用量信息`
                        : quota != null
                            ? `上限 ${formatBytes(quota)}${percent != null ? ` · 已占 ${percent.toFixed(1)}%` : ''} · 数字由${HOST}估算`
                            : `${HOST}未提供上限 · 数字由${HOST}估算`}
            </p>
            {isUsageEstimateInflated(usage, breakdown?.totalBytes ?? null) && (
                <p role="status" className="-mt-1.5 mb-3 text-xs leading-relaxed text-amber-700">
                    当前数据估算可能不准确，完全退出应用后重新进入可重新计算。
                </p>
            )}

            {/* ── 持久化许可；iOS 包里网页内核永远拿不到这个许可，换成自动备份的状态（docs/auto-backup.md） ── */}
            {isAutoBackupSupported() ? <AutoBackupStatusRow /> : (
                <div className="border-t border-slate-100 py-3">
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                persisted === true ? 'bg-emerald-500' : persisted === false ? 'bg-amber-500' : 'bg-slate-300'
                            }`} />
                            <span className="text-xs font-bold text-slate-600">持久化许可</span>
                            <span className={`text-xs font-bold ${
                                persisted === true ? 'text-emerald-700' : persisted === false ? 'text-amber-700' : 'text-slate-500'
                            }`}>
                                {persisted === true ? '已获得' : persisted === false ? '未获得' : '无法查询'}
                            </span>
                        </div>
                        {persisted !== true && overview != null && (
                            <button
                                type="button"
                                onClick={handlePersist}
                                disabled={persisting}
                                className="shrink-0 px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-bold text-slate-600 active:scale-95 transition-all disabled:opacity-50"
                            >
                                {persisting ? '申请中…' : '重试'}
                            </button>
                        )}
                    </div>
                    <p className="mt-1.5 text-xs text-slate-500 leading-relaxed">
                        {persisted === true
                            ? '系统清理存储空间时不会删除你的数据。'
                            : attempt === 'denied'
                                ? (IS_PACKAGED_APP ? '系统本次未批准，请稍后再试。' : '浏览器本次未批准。将 SullyOS·糯米机 添加到主屏幕或允许通知后再次申请，可明显提高通过率。')
                                : (IS_PACKAGED_APP ? '存储空间不足时，系统可能会清除你的数据。' : '存储空间不足时，系统可能会清除你的数据。将 SullyOS·糯米机 添加到主屏幕或允许通知，可提高申请通过率。')}
                    </p>
                </div>
            )}

            {/* ── 优化资源存储（一次性迁移，幂等可重跑） ── */}
            <div className="border-t border-slate-100 py-3">
                <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-600">优化资源存储</span>
                    <button
                        type="button"
                        onClick={handleOptimize}
                        disabled={optimizing || voiceBusy}
                        className="shrink-0 px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-bold text-slate-600 active:scale-95 transition-all disabled:opacity-50"
                    >
                        {optimizing ? '优化中…' : '一键优化'}
                    </button>
                </div>
                <p className={`mt-1.5 text-xs leading-relaxed ${optimizeError ? 'text-red-600' : optimizeResult?.unreadableRows ? 'text-amber-700' : 'text-slate-500'}`}>
                    {optimizing
                        ? (optimizeProgress
                            ? `正在处理：${optimizeProgress.label}${optimizeProgress.total > 0 ? `（${optimizeProgress.done}/${optimizeProgress.total}）` : ''}…`
                            : '正在扫描…')
                        : optimizeError
                            ? optimizeError
                            : optimizeResult
                                ? describeOptimizeResult(optimizeResult)
                                : '将旧版格式的图片和记忆数据转换为更省空间的格式，合并重复的图片，并清理未使用的图片（不影响画质与聊天记录；保存不满三天的图片不会清理）。' + (IS_PACKAGED_APP ? '' : '清理仅在未打开其他标签页或窗口时进行；') + '合并后多余的图片需再次点击才会清理。导入旧备份后可再次优化。'}
                </p>
                <div className="mt-3 border-t border-slate-100 pt-3">
                    <button type="button" disabled={optimizing || voiceBusy || mergeReloadScheduled} onClick={() => void handleVoices()}
                        className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-600 disabled:opacity-50">扫描重复语音</button>
                    <p role="status" className="mt-1.5 text-xs leading-relaxed text-slate-500">
                        {voiceStatus || '检查当前用户空间的旧私聊录音，先预估可省空间；合并后仍可从原消息回听。'}
                    </p>
                    {voiceScan && <button type="button" disabled={optimizing || voiceBusy || mergeReloadScheduled}
                        onClick={() => void handleVoices(voiceScan)}
                        className="mt-2 rounded-lg bg-primary-fill hover:bg-primary-fill-focus px-3 py-1.5 text-xs font-semibold text-on-primary">确认合并重复语音</button>}
                </div>
                {/* 这个按钮不加二次确认：被清理的图片按定义没有任何地方引用，用户在界面上看不到，
                    弹窗里给不出能让人判断的信息；防误删靠的是清理那一轮的安全阀
                    （见 utils/blobGc.ts），说明文字写明会清理、结果如实报告清了多少。 */}
                {/* 合并动的是库里的引用，内存里的 theme / customIcons 还捏着合并前的令牌。
                    不刷新的话：界面照常显示，但导出的备份里 metadata 写的仍是旧令牌，
                    同一张图又变成两份进包——看起来就像「优化根本没生效」。所以优化一跑完就
                    排好了自动刷新（见 scheduleMergeReload），不指望用户记得点；
                    这个按钮只是让人不想等的时候立刻走。 */}
                {!optimizing && optimizeResult && optimizeResult.mergedDuplicates > 0 && (
                    <button
                        type="button"
                        onClick={() => window.location.reload()}
                        className="mt-2 w-full px-2.5 py-1.5 rounded-lg bg-slate-100 text-xs font-bold text-slate-600 active:scale-95 transition-all"
                    >
                        立即刷新
                    </button>
                )}
            </div>

            {/* ── 细分（折叠） ── */}
            <button
                type="button"
                onClick={handleToggle}
                className="w-full flex items-center gap-1.5 text-xs font-bold text-slate-500 py-1 active:scale-[0.99] transition-all"
            >
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className={`w-3 h-3 text-slate-300 transition-transform ${expanded ? 'rotate-180' : ''}`}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
                </svg>
                <span>查看占用明细</span>
            </button>

            {expanded && (
                <div className="mt-2">
                    {computing ? (
                        <div className="flex items-center gap-2 px-1 py-3">
                            <span className="w-3 h-3 rounded-full border-2 border-slate-200 border-t-primary animate-spin shrink-0" />
                            <span className="text-xs text-slate-500">
                                {progress && progress.total > 0
                                    ? `计算中…（${progress.done}/${progress.total}）`
                                    : '计算中…'}
                            </span>
                        </div>
                    ) : breakdownError ? (
                        <div className="px-1 py-3">
                            <p className="text-xs text-red-600 mb-2">{IS_PACKAGED_APP ? '无法读取各项占用。' : '无法读取各项占用（数据库可能正被其他标签页占用）。'}</p>
                            <button type="button" onClick={() => void runBreakdown()} className="px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-bold text-slate-600 active:scale-95 transition-all">
                                重试
                            </button>
                        </div>
                    ) : breakdown ? (
                        <>
                            <div className="space-y-1.5 mb-2">
                                {breakdown.categories.map(c => (
                                    <div key={c.key} className="flex items-baseline justify-between gap-2">
                                        <span className="text-[11px] text-slate-500 truncate">{c.label}</span>
                                        {/* 字体只能在外观里删（要处理引用它的设置），这里给个直达入口。 */}
                                        {c.key === 'fonts' && onManageFonts && (
                                            <button type="button" onClick={onManageFonts} className="relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] mr-auto text-xs font-bold text-primary-text">管理</button>
                                        )}
                                        <span className="text-[11px] text-slate-600 font-medium tabular-nums shrink-0">
                                            {c.estimated ? '约 ' : ''}{formatBytes(c.bytes)}
                                        </span>
                                    </div>
                                ))}
                                {showOtherUsage && (
                                    <div className="flex items-baseline justify-between gap-2">
                                        <span className="text-[11px] text-slate-500 truncate">网页缓存等</span>
                                        <span className="text-[11px] text-slate-500 font-medium tabular-nums shrink-0">约 {formatBytes(otherUsage)}</span>
                                    </div>
                                )}
                                {breakdown.categories.length === 0 && !showOtherUsage && (
                                    <p className="text-xs text-slate-500">暂无数据。</p>
                                )}
                            </div>

                            <div className="flex items-center justify-between gap-2">
                                <p className="text-xs text-slate-500 leading-relaxed">
                                    {[
                                        breakdown.categories.some(c => c.estimated) ? '标「约」的项目是抽样估算' : '',
                                        // 数据的原始大小比它实际占的地方大——浏览器落盘时会压一道。
                                        // 不折算的话细分加起来会超过上面的总量，看着像算错了。
                                        breakdown.calibrated ? '各项已按实际占用折算，略小于数据本身的大小' : '',
                                        showOtherUsage ? '「网页缓存等」为离线缓存等系统占用，无法删除，也无需处理' : '',
                                        breakdown.failedStores.length > 0 ? `有 ${breakdown.failedStores.length} 项数据暂时无法读取` : '',
                                    ].filter(Boolean).join('；')}
                                </p>
                                <button type="button" onClick={() => void runBreakdown()} className="shrink-0 px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-bold text-slate-600 active:scale-95 transition-all">
                                    重新计算
                                </button>
                            </div>
                        </>
                    ) : null}
                </div>
            )}
        </div>
    );
};

export default StorageUsagePanel;
