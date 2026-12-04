import HomeCompanionDebug from './HomeCompanionDebug';
import FakeLlmDebugSection from './FakeLlmDebugSection';
import { createPortal } from 'react-dom';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowsClockwise, Broom, Check, ClipboardText, DownloadSimple, HardDrives, Power, Trash, Wrench, X } from '@phosphor-icons/react';
import {
    clearDevDebugLog,
    closeDevDebug,
    DEFAULT_DEV_DEBUG_FLAGS,
    DEV_DEBUG_CAPTURE_CATEGORIES,
    formatDevDebugLog,
    isDevDebugAvailable,
    readDevDebugFlags,
    readDevDebugLog,
    subscribeDevDebugAvailability,
    subscribeDevDebugLog,
    subscribeDevDebugFlags,
    writeDevDebugFlags,
} from '../utils/devDebug';
import { BUILD_LABEL } from '../utils/buildInfo';
import { trackEvent } from '../utils/analytics';
import { runBlobGc } from '../utils/blobGc';
import { measureFileReads, runOpfsAppendStress, runOpfsProbe, urlProbeUploader, webdavProbeUploader } from '../utils/opfsProbe';
import type { DevDebugCaptureCategory, DevDebugFlags, DevDebugFloatingPosition } from '../utils/devDebug';
import { shareOrDownloadFile } from '../utils/shareExport';
import { readSafeAreaInsets } from '../utils/iosStandalone';
import { resetYearReviewIntroSeen } from '../utils/yearReview/opening';

const FLOATING_BUTTON_SIZE = 44;
const FLOATING_SAFE_MARGIN = 16;
const FLOATING_BOTTOM_RESERVED = 92;
const PANEL_WIDTH = 342;
const PANEL_ESTIMATED_HEIGHT = 392;
const DRAG_THRESHOLD_PX = 4;

function getViewportSize() {
    if (typeof window === 'undefined') return { width: 390, height: 844 };
    return {
        width: window.visualViewport?.width ?? window.innerWidth,
        height: window.visualViewport?.height ?? window.innerHeight,
    };
}

// 上下再让开系统安全区：iOS 包里状态栏那一条的点按归系统，面板顶到那里就点不到关闭键。
function getVerticalBounds(viewportHeight: number) {
    const insets = readSafeAreaInsets();
    return {
        top: insets.top + FLOATING_SAFE_MARGIN,
        bottom: viewportHeight - insets.bottom - FLOATING_SAFE_MARGIN,
    };
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), Math.max(min, max));
}

function clampFloatingPosition(position: DevDebugFloatingPosition): DevDebugFloatingPosition {
    const viewport = getViewportSize();
    const bounds = getVerticalBounds(viewport.height);
    return {
        x: clamp(position.x, FLOATING_SAFE_MARGIN, viewport.width - FLOATING_BUTTON_SIZE - FLOATING_SAFE_MARGIN),
        y: clamp(position.y, bounds.top, viewport.height - FLOATING_BUTTON_SIZE - FLOATING_BOTTOM_RESERVED),
    };
}

function getDefaultFloatingPosition(): DevDebugFloatingPosition {
    const viewport = getViewportSize();
    return clampFloatingPosition({
        x: FLOATING_SAFE_MARGIN,
        y: viewport.height - FLOATING_BUTTON_SIZE - FLOATING_BOTTOM_RESERVED,
    });
}

// 按面板实测尺寸约束：内容会随开关展开变高，用固定预估值会把下半截推出屏幕、里面也滚不到。
function getPanelPosition(
    position: DevDebugFloatingPosition,
    panelSize: { width: number; height: number },
): DevDebugFloatingPosition {
    const viewport = getViewportSize();
    const bounds = getVerticalBounds(viewport.height);
    return {
        x: clamp(position.x, FLOATING_SAFE_MARGIN, viewport.width - panelSize.width - FLOATING_SAFE_MARGIN),
        y: clamp(position.y, bounds.top, bounds.bottom - panelSize.height),
    };
}

const ToggleRow: React.FC<{
    title: string;
    detail?: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
}> = ({ title, detail, checked, onChange }) => (
    <div className="flex items-center justify-between gap-4 py-3">
        <div className="min-w-0">
            <div className="text-[13px] font-bold text-white">{title}</div>
            {detail && <div className="mt-1 text-[11px] leading-relaxed text-white/55">{detail}</div>}
        </div>
        <button
            type="button"
            role="switch"
            aria-label={title}
            aria-checked={checked}
            onClick={() => onChange(!checked)}
            className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors ${
                checked
                    ? 'border-amber-300/60 bg-amber-300/80'
                    : 'border-white/15 bg-white/10'
            }`}
        >
            <span
                className={`absolute left-1 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full bg-white shadow-sm transition-transform ${
                    checked ? 'translate-x-5' : 'translate-x-0'
                }`}
            />
        </button>
    </div>
);

// 类别用紧凑 checkbox「并排」摆（无说明，看不懂就别用），跟总开关那种 switch 区分开。
const CheckboxChip: React.FC<{
    label: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
}> = ({ label, checked, onChange }) => (
    <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="flex items-center gap-2"
    >
        <span
            className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-colors ${
                checked
                    ? 'border-amber-300/70 bg-amber-300/80 text-black'
                    : 'border-white/25 bg-white/5 text-transparent'
            }`}
        >
            <Check size={12} weight="bold" />
        </span>
        <span className="text-[13px] font-bold text-white">{label}</span>
    </button>
);

// 复制 / 下载 / 未来其它日志动作共享同一种胶囊按钮——抽出来免得两套 className 28 行各自跑偏。
// 文案长（探针说明、换回的网址）时在按钮里折行、按钮跟着长高，不往外溢。
const LogActionButton: React.FC<{
    onClick: () => void;
    disabled: boolean;
    icon: React.ReactNode;
    label: React.ReactNode;
}> = ({ onClick, disabled, icon, label }) => (
    <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className={`flex min-h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-center text-[11px] font-bold leading-tight transition-colors [overflow-wrap:anywhere] [&>svg]:shrink-0 ${
            disabled
                ? 'bg-white/5 text-white/25'
                : 'bg-white/10 text-white/75 active:scale-95'
        }`}
    >
        {icon}
        {label}
    </button>
);

const DevDebugPanel: React.FC = () => {
    const [open, setOpen] = useState(false);
    const [available, setAvailable] = useState(() => isDevDebugAvailable());
    const [flags, setFlags] = useState<DevDebugFlags>(() => readDevDebugFlags());
    const [yearReviewIntroReset, setYearReviewIntroReset] = useState(false);
    const [logCount, setLogCount] = useState(() => readDevDebugLog().length);
    const [copied, setCopied] = useState(false);
    // 孤儿图片 GC 是一次性动作不是行为开关，状态只在本次会话内有效——不进 DevDebugFlags，不持久化。
    const [blobGcRunning, setBlobGcRunning] = useState(false);
    const [blobGcResult, setBlobGcResult] = useState<
        | { kind: 'done'; deleted: number; kept: number; keptBoundary: number; aborted: boolean }
        | { kind: 'error'; message: string }
        | null
    >(null);
    // OPFS 探针同样是一次性动作；上传地址留空就不发任何请求。
    const [opfsProbeUrl, setOpfsProbeUrl] = useState('');
    const [opfsProbeRunning, setOpfsProbeRunning] = useState(false);
    const [opfsProbeText, setOpfsProbeText] = useState('');
    const [opfsProbeCopy, setOpfsProbeCopy] = useState('复制结果');
    // 位置不持久化：每次出现都回默认角，拖动只在本次会话内有效（prod 刷新=失效=类似关闭，没必要存）。
    // 浮球和展开的面板共用这一个左上角坐标，各自渲染时再按自己的尺寸约束回屏幕内。
    const [floatingPosition, setFloatingPosition] = useState<DevDebugFloatingPosition>(getDefaultFloatingPosition);
    const [viewport, setViewport] = useState(getViewportSize);
    const panelRef = useRef<HTMLElement>(null);
    const fileReadInputRef = useRef<HTMLInputElement>(null);
    const [panelSize, setPanelSize] = useState({ width: PANEL_WIDTH, height: PANEL_ESTIMATED_HEIGHT });
    const dragStateRef = useRef<{
        pointerId: number;
        startX: number;
        startY: number;
        origin: DevDebugFloatingPosition;
        moved: boolean;
    } | null>(null);
    const suppressClickRef = useRef(false);

    useEffect(() => subscribeDevDebugFlags(setFlags), []);
    // 解锁时（false→true）从 storage 重读 flags：mount 时 isDevDebugAvailable() 为 false 的话
    // useState 拿到的是 DEFAULT_DEV_DEBUG_FLAGS（canUseDevDebugStorage gate 不放行），
    // 后续 unlock 不刷新就会用户改一个开关 → writeDevDebugFlags({...DEFAULT, [k]:v}) 覆盖掉
    // localStorage 里其他配置。这里在变可用时再读一次兜底。
    useEffect(() => subscribeDevDebugAvailability((next) => {
        setAvailable(next);
        if (next) setFlags(readDevDebugFlags());
    }), []);
    // logCount 只在面板展开时才用得到（复制 (N) 按钮），收起 / 不可用都不订阅——
    // 避免主动消息链路高频 append 时每条都触发整个 panel re-render。
    useEffect(() => {
        if (!open) return;
        setLogCount(readDevDebugLog().length); // open 时拉一次最新值
        return subscribeDevDebugLog((entries) => setLogCount(entries.length));
    }, [open]);
    // 视口 resize / scroll 只在面板可见时跟随——!available 阶段不挂监听器，避免 mobile
    // 地址栏伸缩高频触发 setState 把整个 panel re-render（即使它返回 null）。
    useEffect(() => {
        if (!available) return;
        const syncViewport = () => {
            setViewport((current) => {
                const next = getViewportSize();
                // 尺寸没变还要返回原对象，免得 React 因为 Object.is 失败而每次 commit。
                return (next.width === current.width && next.height === current.height) ? current : next;
            });
        };
        syncViewport();
        window.addEventListener('resize', syncViewport);
        window.visualViewport?.addEventListener('resize', syncViewport);
        window.visualViewport?.addEventListener('scroll', syncViewport);
        return () => {
            window.removeEventListener('resize', syncViewport);
            window.visualViewport?.removeEventListener('resize', syncViewport);
            window.visualViewport?.removeEventListener('scroll', syncViewport);
        };
    }, [available]);
    // 展开时量面板真实尺寸（绘制前量好，不闪），内容变高变矮（勾开关、家园数据刷新）也跟着重新约束位置。
    useLayoutEffect(() => {
        const panel = panelRef.current;
        if (!available || !open || !panel) return;
        const measure = () => setPanelSize((current) => (
            current.width === panel.offsetWidth && current.height === panel.offsetHeight
                ? current
                : { width: panel.offsetWidth, height: panel.offsetHeight }
        ));
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(panel);
        return () => observer.disconnect();
    }, [available, open]);

    const activeCount = useMemo(
        () => (flags.skipPromptBuild ? 1 : 0)
            + (flags.skipEmotionEval ? 1 : 0)
            + (flags.forceHomeSecretRoll ? 1 : 0)
            + (flags.mergeSystemMessages ? 1 : 0)
            + (flags.yearReviewPreview ? 1 : 0)
            // 「在录」= 总开关开 且 至少勾了一类——否则浮球红点会骗人「在录」其实 isCaptureEnabled
            // 任何类别都返 false。
            + (flags.captureEnabled && flags.captureLogs.length > 0 ? 1 : 0)
            // exposeLogDetail 只在录制实际生效时才计（同上）。
            + (flags.captureEnabled && flags.captureLogs.length > 0 && flags.exposeLogDetail ? 1 : 0),
        [flags],
    );
    // 用 read-write-set 三步：从 localStorage 读 source of truth → 写回 → 同步 React state。
    // 不在 setFlags(updater) 里做副作用——updater 必须是纯函数（StrictMode / concurrent
    // 会让 updater 重跑），副作用塞进去会重复 dispatch / 重复写盘。这套写法同时绕开了 React
    // 闭包的 stale-flags 问题（双标签页 storage 事件 + 用户点击 race），因为 read 拿的是
    // localStorage 当前值。
    const updateFlag = <K extends keyof DevDebugFlags,>(key: K, value: DevDebugFlags[K]) => {
        const next = { ...readDevDebugFlags(), [key]: value };
        setFlags(writeDevDebugFlags(next));
    };
    const toggleCapture = (category: DevDebugCaptureCategory, checked: boolean) => {
        const current = readDevDebugFlags();
        const next = {
            ...current,
            captureLogs: checked
                ? [...current.captureLogs, category]
                : current.captureLogs.filter((item) => item !== category),
        };
        setFlags(writeDevDebugFlags(next));
        trackEvent('勾选调试日志类别', { 类别: category, 状态: checked ? '勾选' : '取消' });
    };
    const resetFlags = () => {
        // 重置 = 回默认（总开关关 + 清空勾选）+ 清空所有日志，比「全不勾」更彻底。
        // 注：writeDevDebugFlags 内部检测到 captureEnabled true→false 也会清日志，这里显式 clear
        // 是为了「即便上次就是 false」时也保证清干净（重置语义包含清理日志）。
        setFlags(writeDevDebugFlags(DEFAULT_DEV_DEBUG_FLAGS));
        clearDevDebugLog();
        trackEvent('重置调试面板', { 范围: '开关与日志' });
    };
    const handleForceClose = () => {
        // 「关闭」= 收起 + 位置回默认（纯内存）+ 强制关掉；任意分支生效，里面的开关另存不动。
        setOpen(false);
        setFloatingPosition(getDefaultFloatingPosition());
        closeDevDebug();
        trackEvent('强制关闭调试面板');
    };
    const handleBlobGc = async () => {
        if (blobGcRunning) return;
        setBlobGcRunning(true);
        setBlobGcResult(null);
        try {
            // 不传参 = 默认 72h 新鲜豁免（挡「已 put、引用未落盘」的竞态），调试面板不提供改小的口子。
            const result = await runBlobGc();
            setBlobGcResult({ kind: 'done', ...result });
        } catch (error) {
            setBlobGcResult({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
        } finally {
            setBlobGcRunning(false);
        }
    };
    // 面板挂在 OSProvider 外面，云备份配置直接读它落盘的那份。
    const readWebdavBackupConfig = () => {
        try {
            const config = JSON.parse(localStorage.getItem('os_cloud_backup_config') || 'null');
            return config?.provider !== 'github' && config?.webdavUrl && config?.username ? config : null;
        } catch {
            return null;
        }
    };
    const handleOpfsProbe = async (viaWebdav = false) => {
        if (opfsProbeRunning) return;
        setOpfsProbeRunning(true);
        setOpfsProbeText('');
        setOpfsProbeCopy('复制结果');
        try {
            const webdavConfig = viaWebdav ? readWebdavBackupConfig() : null;
            const uploader = webdavConfig
                ? webdavProbeUploader(webdavConfig)
                : opfsProbeUrl.trim() ? urlProbeUploader(opfsProbeUrl.trim()) : undefined;
            setOpfsProbeText(JSON.stringify(await runOpfsProbe(uploader), null, 2));
        } finally {
            setOpfsProbeRunning(false);
        }
    };
    const handleOpfsStress = async () => {
        if (opfsProbeRunning) return;
        setOpfsProbeRunning(true);
        setOpfsProbeCopy('复制结果');
        try {
            const result = await runOpfsAppendStress(2048, done => setOpfsProbeText(`已写 ${done} / 2048 次…`));
            setOpfsProbeText(JSON.stringify(result, null, 2));
        } finally {
            setOpfsProbeRunning(false);
        }
    };
    const handleFileReadProbe = async (file: File | undefined) => {
        if (!file || opfsProbeRunning) return;
        setOpfsProbeRunning(true);
        setOpfsProbeCopy('复制结果');
        setOpfsProbeText('正在读取…');
        try {
            setOpfsProbeText(JSON.stringify(await measureFileReads(file), null, 2));
        } finally {
            setOpfsProbeRunning(false);
        }
    };
    // 记忆关联测试数据：真机上复现「关联表很大时导出备份」，见 docs/backup-pipeline.md。
    const handleSeedLinks = async (amount: number | 'clear') => {
        if (opfsProbeRunning) return;
        setOpfsProbeRunning(true);
        setOpfsProbeCopy('复制结果');
        setOpfsProbeText(amount === 'clear' ? '正在清除测试关联…' : '正在写入测试关联…');
        try {
            const { seedMemoryLinks, clearSeededMemoryLinks } = await import('../utils/devSeedMemoryLinks');
            const result = amount === 'clear' ? await clearSeededMemoryLinks()
                : await seedMemoryLinks(amount, written => setOpfsProbeText(`已写入 ${written} / ${amount} 条…`));
            setOpfsProbeText(JSON.stringify({ step: amount === 'clear' ? 'clear-seeded-links' : 'seed-links', ...result }, null, 2));
        } catch (error: any) {
            setOpfsProbeText(`测试关联操作失败：${error?.message || error}`);
        } finally {
            setOpfsProbeRunning(false);
        }
    };
    const showLastSpaceBackup = async (kind: 'export' | 'restore') => {
        const { lastUserSpaceExport, lastUserSpaceRestore } = await import('../utils/userSpaceBackup');
        const stats = kind === 'export' ? lastUserSpaceExport() : lastUserSpaceRestore();
        setOpfsProbeCopy('复制结果');
        setOpfsProbeText(JSON.stringify({ step: `last-space-${kind}`, ...(stats ?? { none: true }) }, null, 2));
    };
    const copyLog = async () => {
        const text = formatDevDebugLog();
        if (!text) return;
        await navigator.clipboard.writeText(text);
        setCopied(true);
        trackEvent('导出调试日志', { 方式: '复制' });
        window.setTimeout(() => setCopied(false), 1200);
    };
    const downloadLog = async () => {
        const text = formatDevDebugLog();
        if (!text) return;
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const result = await shareOrDownloadFile({
            content: text,
            fileName: `devdebug-log-${__BUILD_BRANCH__}-${stamp}.json`,
            mimeType: 'application/json;charset=utf-8',
            shareTitle: 'SullyOS·糯米机 调试日志',
        });
        trackEvent('导出调试日志', { 方式: result === 'shared' ? '分享' : '下载' });
    };
    // 收起时拖浮球，展开时拖标题栏，两者共用同一套拖动逻辑，只是约束尺寸不同。
    const ballPosition = clampFloatingPosition(floatingPosition);
    const panelPosition = getPanelPosition(floatingPosition, panelSize);
    const clampDragTarget = (position: DevDebugFloatingPosition) => (
        open ? getPanelPosition(position, panelSize) : clampFloatingPosition(position)
    );
    const handlePointerDown = (event: React.PointerEvent<HTMLElement>) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        // 标题栏里的关闭按钮照常点，不当拖动起点（抓住指针后 click 会落到标题栏上）。
        if (open && (event.target as Element).closest('button')) return;
        dragStateRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            origin: open ? panelPosition : ballPosition,
            moved: false,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
    };
    const handlePointerMove = (event: React.PointerEvent<HTMLElement>) => {
        const drag = dragStateRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;

        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        if (!drag.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
            drag.moved = true;
        }

        if (drag.moved) {
            event.preventDefault();
            setFloatingPosition(clampDragTarget({
                x: drag.origin.x + dx,
                y: drag.origin.y + dy,
            }));
        }
    };
    const finishDrag = (event: React.PointerEvent<HTMLElement>) => {
        const drag = dragStateRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;

        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        const next = clampDragTarget({
            x: drag.origin.x + dx,
            y: drag.origin.y + dy,
        });
        dragStateRef.current = null;
        suppressClickRef.current = drag.moved;

        if (drag.moved) {
            event.preventDefault();
            setFloatingPosition(next);
            window.setTimeout(() => { suppressClickRef.current = false; }, 0);
        }

        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }
    };
    const handleFloatingClick = (event: React.MouseEvent<HTMLButtonElement>) => {
        if (suppressClickRef.current) {
            event.preventDefault();
            event.stopPropagation();
            suppressClickRef.current = false;
            return;
        }
        setOpen(true);
        trackEvent('打开调试面板');
    };

    if (!available) return null;

    // 面板最大高度按「实际可视高度」算（visualViewport，避开手机动态工具栏），跟定位口径一致，超出部分中间滚动。
    const panelBounds = getVerticalBounds(viewport.height);
    const panelMaxHeight = panelBounds.bottom - panelBounds.top;

    // 面板挂在 OSProvider 里（假模型区要用 updateApiConfig），那一层带 transform，
    // fixed 定位和层级都会被它框住，所以渲染到 body。
    return createPortal(
        <div
            className="fixed select-none"
            style={{
                left: open ? panelPosition.x : ballPosition.x,
                top: open ? panelPosition.y : ballPosition.y,
                zIndex: 2147483646,
            }}
        >
            {!open && (
                <button
                    type="button"
                    aria-label="打开调试面板"
                    onClick={handleFloatingClick}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={finishDrag}
                    onPointerCancel={finishDrag}
                    className="relative flex h-11 w-11 cursor-grab touch-none items-center justify-center rounded-full border border-white/15 bg-black/45 text-white shadow-lg backdrop-blur-md active:scale-95 active:cursor-grabbing"
                >
                    <Wrench size={20} weight="bold" />
                    {activeCount > 0 && (
                        <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-300 px-1 text-[10px] font-black leading-none text-black">
                            {activeCount}
                        </span>
                    )}
                </button>
            )}

            {open && (
                <section
                    ref={panelRef}
                    className="flex w-[min(342px,calc(100vw-32px))] flex-col overflow-hidden rounded-2xl border border-white/12 bg-zinc-950/90 text-white shadow-2xl backdrop-blur-xl"
                    style={{ maxHeight: panelMaxHeight }}
                    aria-label="开发调试面板"
                >
                    {/* 标题栏即拖动把手：touch-none 让手机上按住拖动归面板，不被页面滚动抢走。 */}
                    <div
                        onPointerDown={handlePointerDown}
                        onPointerMove={handlePointerMove}
                        onPointerUp={finishDrag}
                        onPointerCancel={finishDrag}
                        className="flex shrink-0 cursor-grab touch-none items-center justify-between gap-3 border-b border-white/10 px-4 py-3 active:cursor-grabbing"
                    >
                        <div className="flex min-w-0 items-center gap-2">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-amber-200">
                                <Wrench size={17} weight="bold" />
                            </div>
                            <div className="min-w-0">
                                <div className="text-sm font-black leading-tight">Dev Debug</div>
                                <div className="truncate font-mono text-[10px] text-white/40">
                                    {BUILD_LABEL}
                                </div>
                            </div>
                        </div>
                        <button
                            type="button"
                            aria-label="关闭调试面板"
                            onClick={() => setOpen(false)}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/70 active:scale-95"
                        >
                            <X size={15} weight="bold" />
                        </button>
                    </div>

                    {/* overscroll-contain：滚到头不把手势传给后面的页面。 */}
                    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4">
                        <HomeCompanionDebug />
                        <ToggleRow
                            title="跳过 Prompt Build"
                            detail="只发送聊天历史。"
                            checked={flags.skipPromptBuild}
                            onChange={(checked) => updateFlag('skipPromptBuild', checked)}
                        />
                        <div className="h-px bg-white/10" />
                        <ToggleRow
                            title="暂停情绪副评估"
                            detail="主回复仍照常发送，但不启动情绪副评估（本地和即时对话都不跑）。"
                            checked={flags.skipEmotionEval}
                            onChange={(checked) => updateFlag('skipEmotionEval', checked)}
                        />
                        <div className="h-px bg-white/10" />
                        <ToggleRow
                            title="秘密必定命中"
                            detail="仍需开启情绪评估、有小屋及已完成的对话；同一段不重复生成。"
                            checked={flags.forceHomeSecretRoll}
                            onChange={(checked) => updateFlag('forceHomeSecretRoll', checked)}
                        />
                        <div className="h-px bg-white/10" />
                        <ToggleRow
                            title="合并 system 为一条"
                            detail="排查中转对多条 system 的计量/兼容问题；开着会让前缀缓存失效。"
                            checked={flags.mergeSystemMessages}
                            onChange={(checked) => updateFlag('mergeSystemMessages', checked)}
                        />
                        <div className="h-px bg-white/10" />
                        {import.meta.env.DEV && <>
                            <ToggleRow title="SAR 剧情与表情校对" detail="临时开放名册回顾，不改变真实星级或奖励。" checked={flags.sarExpressionReview} onChange={checked => updateFlag('sarExpressionReview', checked)} />
                            <div className="h-px bg-white/10" />
                        </>}
                        <ToggleRow
                            title="提前看年度报告"
                            detail="按已开放处理；没有正式的对比数据时用示例数据。"
                            checked={flags.yearReviewPreview}
                            onChange={(checked) => updateFlag('yearReviewPreview', checked)}
                        />
                        <div className="mb-3 flex">
                            <LogActionButton
                                onClick={() => { resetYearReviewIntroSeen(); setYearReviewIntroReset(true); }}
                                disabled={false}
                                icon={<ArrowsClockwise size={13} weight="bold" />}
                                label={yearReviewIntroReset ? '开场页已重置，下次启动会出' : '重置年度报告开场页'}
                            />
                        </div>
                        <div className="h-px bg-white/10" />
                        {/* 只是入口：打开后由 Amsg2DebugPanel 自己在页面上挂小窗，本面板不渲染它的内容。 */}
                        <ToggleRow
                            title="主动消息观察窗"
                            detail="右上角常驻小窗：下一条主动消息的倒计时、通知通道状况，还能测试推送。"
                            checked={flags.amsg2Panel}
                            onChange={(checked) => updateFlag('amsg2Panel', checked)}
                        />
                        <div className="h-px bg-white/10" />
                        <FakeLlmDebugSection />
                        <div className="h-px bg-white/10" />

                        {/* 记录日志：总开关；打开后才露出 类型 / 记录完整 / 复制 / 下载 一整套 —— 关掉时整段收起。
                            true→false 时清空日志这一步在 writeDevDebugFlags 数据层做，这里走通用 updateFlag。 */}
                        <ToggleRow
                            title="记录日志"
                            checked={flags.captureEnabled}
                            onChange={(checked) => {
                                updateFlag('captureEnabled', checked);
                                trackEvent('切换调试日志录制', { 状态: checked ? '开' : '关' });
                            }}
                        />
                        {flags.captureEnabled && (
                            <>
                                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pb-3 pl-0.5">
                                    {DEV_DEBUG_CAPTURE_CATEGORIES.map((category) => (
                                        <CheckboxChip
                                            key={category.key}
                                            label={category.title}
                                            checked={flags.captureLogs.includes(category.key)}
                                            onChange={(checked) => toggleCapture(category.key, checked)}
                                        />
                                    ))}
                                </div>
                                <div className="mt-1 mb-3 flex gap-2">
                                    <LogActionButton
                                        onClick={copyLog}
                                        disabled={logCount === 0}
                                        icon={<ClipboardText size={13} weight="bold" />}
                                        label={copied ? '已复制' : logCount > 0 ? `复制 (${logCount})` : '暂无日志'}
                                    />
                                    <LogActionButton
                                        onClick={downloadLog}
                                        disabled={logCount === 0}
                                        icon={<DownloadSimple size={13} weight="bold" />}
                                        label="下载"
                                    />
                                    {/* 「清空」只清日志，不动开关 / 勾选；区别于「重置」（连开关一起回默认）和关掉总开关（清完后类型 UI 也收起）。 */}
                                    <LogActionButton
                                        onClick={() => {
                                            clearDevDebugLog();
                                            trackEvent('重置调试面板', { 范围: '仅日志' });
                                        }}
                                        disabled={logCount === 0}
                                        icon={<Trash size={13} weight="bold" />}
                                        label="清空"
                                    />
                                </div>
                                <div className="h-px bg-white/10" />
                                <ToggleRow
                                    title="记录完整内容"
                                    detail="只对新条目生效"
                                    checked={flags.exposeLogDetail}
                                    onChange={(checked) => updateFlag('exposeLogDetail', checked)}
                                />
                            </>
                        )}
                        <div className="h-px bg-white/10" />

                        {/* 孤儿图片 GC：手动跑一轮（默认 72h 新鲜豁免）。SDK 宁可留孤儿绝不删活图，
                            引用面枚举出错时整轮放弃（aborted），一个都不删。 */}
                        <div className="py-3">
                            <div className="flex">
                                <LogActionButton
                                    onClick={handleBlobGc}
                                    disabled={blobGcRunning}
                                    icon={<Broom size={13} weight="bold" />}
                                    label={blobGcRunning ? '清理中…' : '清理孤儿图片'}
                                />
                            </div>
                            {blobGcResult && (
                                <div className="mt-2 text-[11px] leading-relaxed text-white/55">
                                    {blobGcResult.kind === 'error' ? (
                                        `清理出错：${blobGcResult.message}`
                                    ) : (
                                        <>
                                            已清理 {blobGcResult.deleted} · 保留 {blobGcResult.kept} · 边界豁免 {blobGcResult.keptBoundary}
                                            {blobGcResult.aborted && (
                                                <><br />引用面枚举或 blob 表扫描出错，本轮已放弃、未删除任何东西。</>
                                            )}
                                            {/* keptBoundary 是唯一报警信号：deleted:0 和「真没垃圾」同形，
                                                它接近保留数 = 某个引用面混进了杂散令牌前缀文本，GC 整轮空转。 */}
                                            {blobGcResult.keptBoundary > 0 && (
                                                <><br />注意：边界豁免 &gt; 0，可能有引用面混进了杂散的令牌前缀文本；若它接近保留数，说明 GC 整轮空转，需要排查。</>
                                            )}
                                        </>
                                    )}
                                </div>
                            )}
                        </div>
                        <div className="h-px bg-white/10" />

                        {/* OPFS 探针：真机核对 OPFS 读写和 WebKit 319985（落盘文件上传发出 0 字节）。 */}
                        <div className="py-3">
                            <input
                                type="url"
                                value={opfsProbeUrl}
                                onChange={(event) => setOpfsProbeUrl(event.target.value)}
                                placeholder="上传测试地址（留空不上传）"
                                className="mb-2 h-8 w-full rounded-full border border-white/15 bg-white/5 px-3 text-[11px] text-white placeholder:text-white/30 select-text"
                            />
                            <div className="flex flex-wrap gap-2">
                                <LogActionButton
                                    onClick={() => { void handleOpfsProbe(); }}
                                    disabled={opfsProbeRunning}
                                    icon={<HardDrives size={13} weight="bold" />}
                                    label={opfsProbeRunning ? '探测中…' : 'OPFS 探针'}
                                />
                                {readWebdavBackupConfig() && (
                                    <LogActionButton
                                        onClick={() => { void handleOpfsProbe(true); }}
                                        disabled={opfsProbeRunning}
                                        icon={<HardDrives size={13} weight="bold" />}
                                        label="探针 + 传到已配置的 WebDAV"
                                    />
                                )}
                                <LogActionButton
                                    onClick={() => { void handleOpfsStress(); }}
                                    disabled={opfsProbeRunning}
                                    icon={<HardDrives size={13} weight="bold" />}
                                    label="追加写压力测试（写 2GB 后删除）"
                                />
                                <input
                                    ref={fileReadInputRef}
                                    type="file"
                                    className="hidden"
                                    onChange={event => {
                                        void handleFileReadProbe(event.target.files?.[0]);
                                        event.target.value = '';
                                    }}
                                />
                                <LogActionButton
                                    onClick={() => fileReadInputRef.current?.click()}
                                    disabled={opfsProbeRunning}
                                    icon={<HardDrives size={13} weight="bold" />}
                                    label="选文件测读取速度"
                                />
                                <LogActionButton
                                    onClick={() => { void handleSeedLinks(1000000); }}
                                    disabled={opfsProbeRunning}
                                    icon={<HardDrives size={13} weight="bold" />}
                                    label="塞 100 万条测试关联"
                                />
                                <LogActionButton
                                    onClick={() => { void handleSeedLinks('clear'); }}
                                    disabled={opfsProbeRunning}
                                    icon={<HardDrives size={13} weight="bold" />}
                                    label="清掉测试关联"
                                />
                                <LogActionButton
                                    onClick={() => { void showLastSpaceBackup('export'); }}
                                    disabled={opfsProbeRunning}
                                    icon={<HardDrives size={13} weight="bold" />}
                                    label="上次多用户导出的统计"
                                />
                                <LogActionButton
                                    onClick={() => { void showLastSpaceBackup('restore'); }}
                                    disabled={opfsProbeRunning}
                                    icon={<HardDrives size={13} weight="bold" />}
                                    label="上次多用户恢复的统计"
                                />
                                {opfsProbeText && !opfsProbeRunning && (
                                    <LogActionButton
                                        // 复制失败时剪贴板里还是上一次的内容，不说一声会让人贴出旧结果
                                        onClick={() => {
                                            navigator.clipboard.writeText(opfsProbeText).then(
                                                () => setOpfsProbeCopy('已复制'),
                                                () => setOpfsProbeCopy('复制失败，请长按文本框手动复制'),
                                            );
                                        }}
                                        disabled={false}
                                        icon={<ClipboardText size={13} weight="bold" />}
                                        label={opfsProbeCopy}
                                    />
                                )}
                            </div>
                            {opfsProbeText && (
                                <textarea
                                    readOnly
                                    value={opfsProbeText}
                                    className="mt-2 h-40 w-full resize-none rounded-lg bg-white/5 p-2 font-mono text-[10px] text-white/70 select-text"
                                />
                            )}
                        </div>
                    </div>

                    <div className="flex shrink-0 items-center justify-end gap-2 border-t border-white/10 px-4 py-3">
                        <button
                            type="button"
                            onClick={handleForceClose}
                            className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-white/10 px-3 text-[11px] font-bold text-white/70 active:scale-95"
                        >
                            <Power size={13} weight="bold" />
                            关闭
                        </button>
                        <button
                            type="button"
                            onClick={resetFlags}
                            className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-white/10 px-3 text-[11px] font-bold text-white/70 active:scale-95"
                        >
                            <ArrowsClockwise size={13} weight="bold" />
                            重置
                        </button>
                    </div>
                </section>
            )}
        </div>,
        document.body,
    );
};

export default DevDebugPanel;
