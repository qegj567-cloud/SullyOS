import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppID, LifeRecordModule, LifeRecordThemeId } from '../types';
import { useOS } from '../context/OSContext';
import { useAppShortcut } from '../utils/appShortcutLaunch';
import LifeRecordPanel from '../components/lifeRecord/LifeRecordPanel';
import { FourPointStar, LifeIcons } from '../components/lifeRecord/OrnatePrimitives';
import './LifeRecordApp.css';

const VALID_MODULES = new Set<string>([
    'overview',
    'todo',
    'diet',
    'exercise',
    'water',
    'sleep',
    'period',
    'med',
    'expense',
]);

const PALETTE_SWATCHES: ReadonlyArray<{ id: LifeRecordThemeId; label: string; dot: string; bg: string }> = [
    { id: 'mizuiro', label: '冰透水色', dot: '#68a8dc', bg: '#dff0fc' },
    { id: 'lilac', label: '薄雾丁香', dot: '#8b7ac9', bg: '#e9e4fa' },
    { id: 'sakura', label: '初樱奶粉', dot: '#de879e', bg: '#fce4ec' },
    { id: 'mint', label: '海盐薄荷', dot: '#4ea892', bg: '#daf5ec' },
    { id: 'peach', label: '白桃乌龙', dot: '#de8568', bg: '#ffe8de' },
    { id: 'butter', label: '奶盐柠檬', dot: '#c79c3e', bg: '#fbf1cc' },
    { id: 'starlight', label: '星夜雾蓝', dot: '#6577bf', bg: '#dde4f8' },
    { id: 'ios', label: '云朵纯白', dot: '#6382b8', bg: '#e9edf5' },
];

const LifeRecordApp: React.FC = () => {
    const { closeApp } = useOS();
    const [todoLaunch, setTodoLaunch] = useState(0);
    const [launchModule, setLaunchModule] = useState<'overview' | Exclude<LifeRecordModule, 'custom'> | null>(null);
    const [futureDay, setFutureDay] = useState(false);
    const [bandTrigger, setBandTrigger] = useState(0);
    const [hiddenCount, setHiddenCount] = useState(0);
    const [themeId, setThemeId] = useState<LifeRecordThemeId>('mizuiro');
    const [paletteOpen, setPaletteOpen] = useState(false);

    const openRestoreRef = useRef<(() => void) | null>(null);
    const applyThemeRef = useRef<((next: LifeRecordThemeId) => void) | null>(null);
    const paletteWrapRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (!paletteOpen) return;
        const onDocDown = (e: PointerEvent) => {
            if (paletteWrapRef.current && !paletteWrapRef.current.contains(e.target as Node)) {
                setPaletteOpen(false);
            }
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setPaletteOpen(false);
        };
        document.addEventListener('pointerdown', onDocDown);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('pointerdown', onDocDown);
            document.removeEventListener('keydown', onKey);
        };
    }, [paletteOpen]);

    useAppShortcut(AppID.LifeRecord, intent => {
        const entry = intent.entryId || '';
        if (entry === 'life_todo' || entry === 'todo') {
            setLaunchModule('todo');
            setTodoLaunch(n => n + 1);
            return;
        }
        if (VALID_MODULES.has(entry)) {
            setLaunchModule(entry as 'overview' | Exclude<LifeRecordModule, 'custom'>);
        }
    });

    const handleHiddenCountChange = useCallback((count: number, openRestore: () => void) => {
        setHiddenCount(count);
        openRestoreRef.current = openRestore;
    }, []);

    const handleThemeSync = useCallback((nextTheme: LifeRecordThemeId, applyFn: (next: LifeRecordThemeId) => void) => {
        setThemeId(nextTheme);
        applyThemeRef.current = applyFn;
    }, []);

    const selectPalette = (next: LifeRecordThemeId) => {
        setThemeId(next);
        applyThemeRef.current?.(next);
        setPaletteOpen(false);
    };

    const activeSwatch = PALETTE_SWATCHES.find(s => s.id === themeId) || PALETTE_SWATCHES[0];

    return (
        <div
            data-life-theme={themeId}
            className="sully-life-folio lf-parchment-page relative overflow-hidden h-full w-full flex flex-col animate-fade-in"
        >
            {/* 顶部半透磨砂手账页眉（自理安全区 --chrome-top） */}
            <header
                className="sully-side-bleed shrink-0 relative z-30 border-b backdrop-blur-md"
                style={{
                    paddingTop: 'var(--chrome-top, var(--safe-top, 0px))',
                    background: 'var(--lf-header-bg)',
                    borderColor: 'rgba(255, 255, 255, 0.78)',
                }}
            >
                <div className="flex items-center justify-between px-3.5 py-2.5 gap-2">
                    <div className="flex items-center gap-1 min-w-0">
                        <button
                            type="button"
                            aria-label="返回桌面"
                            onClick={closeApp}
                            className="relative before:absolute before:-inset-1 before:content-[''] p-1.5 -ml-1 rounded-full hover:bg-white/60 active:scale-90 transition-transform"
                            style={{ color: 'var(--lf-crimson)' }}
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
                            </svg>
                        </button>
                        <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                                <h1
                                    className="text-[15.5px] font-bold leading-tight truncate"
                                    style={{ color: 'var(--lf-ink)' }}
                                >
                                    生活记录
                                </h1>
                                <FourPointStar size={8} color="var(--lf-brass)" />
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                        {hiddenCount > 0 && (
                            <button
                                type="button"
                                onClick={() => openRestoreRef.current?.()}
                                className="px-2.5 py-1 text-xs font-bold lf-btn-brass bg-white/80"
                            >
                                已收 {hiddenCount}
                            </button>
                        )}

                        {/* 单键调色盘弹出待选配色面板 */}
                        <div ref={paletteWrapRef} className="relative">
                            <button
                                type="button"
                                aria-label="切换手账配色"
                                aria-expanded={paletteOpen}
                                title={`手账配色：${activeSwatch.label}`}
                                onClick={() => setPaletteOpen(v => !v)}
                                className="relative before:absolute before:-inset-y-2 before:content-[''] before:inset-x-0 px-2.5 py-1 text-[11px] font-bold flex items-center gap-1.5 rounded-full bg-white/90 active:scale-95 transition-transform"
                                style={{
                                    color: 'var(--lf-ink)',
                                    border: '1px solid var(--lf-rule-strong)',
                                }}
                            >
                                {LifeIcons.palette('var(--lf-crimson)')}
                                <span
                                    aria-hidden
                                    className="w-2.5 h-2.5 rounded-full"
                                    style={{
                                        background: activeSwatch.dot,
                                        boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.72)',
                                    }}
                                />
                            </button>

                            {paletteOpen && (
                                <div
                                    role="dialog"
                                    aria-label="手账配色选择"
                                    className="absolute right-0 top-full mt-2 w-[236px] rounded-2xl p-2.5 space-y-2 z-50 animate-fade-in"
                                    style={{
                                        background: '#ffffff',
                                        border: '1px solid var(--lf-rule-strong)',
                                        boxShadow: '0 18px 38px -12px rgba(35, 52, 78, 0.24), 0 4px 12px -4px rgba(35, 52, 78, 0.1)',
                                    }}
                                >
                                    <div className="flex items-center justify-between px-1">
                                        <span className="text-xs font-bold" style={{ color: 'var(--lf-ink)' }}>
                                            手账底色
                                        </span>
                                        <span className="text-[11px]" style={{ color: 'var(--lf-muted)' }}>
                                            共 {PALETTE_SWATCHES.length} 款
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-2 gap-1.5">
                                        {PALETTE_SWATCHES.map(sw => {
                                            const active = themeId === sw.id;
                                            return (
                                                <button
                                                    key={sw.id}
                                                    type="button"
                                                    aria-pressed={active}
                                                    onClick={() => selectPalette(sw.id)}
                                                    className="flex items-center gap-1.5 px-2 py-1.5 rounded-xl text-left transition-transform active:scale-95"
                                                    style={{
                                                        background: active ? sw.bg : '#f8fafc',
                                                        border: `1px solid ${active ? sw.dot : '#e8eef5'}`,
                                                    }}
                                                >
                                                    <span
                                                        aria-hidden
                                                        className="w-3.5 h-3.5 rounded-full shrink-0"
                                                        style={{
                                                            background: `linear-gradient(135deg, ${sw.bg} 25%, ${sw.dot} 100%)`,
                                                            boxShadow: `inset 0 0 0 1px ${sw.dot}`,
                                                        }}
                                                    />
                                                    <span
                                                        className="text-xs font-semibold truncate flex-1"
                                                        style={{ color: '#2b3648' }}
                                                    >
                                                        {sw.label}
                                                    </span>
                                                    {active && (
                                                        <span className="text-[10px] font-bold shrink-0" style={{ color: sw.dot }}>
                                                            ✓
                                                        </span>
                                                    )}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </div>

                        <button
                            type="button"
                            disabled={futureDay} title={futureDay ? '当天可记录' : undefined}
                            onClick={() => setBandTrigger(n => n + 1)}
                            className="px-3 py-1 text-xs font-bold flex items-center gap-1 lf-btn-primary disabled:opacity-50"
                        >
                            {LifeIcons.watch('currentColor')}
                            <span>手环识图</span>
                        </button>
                    </div>
                </div>
            </header>

            <main
                className="flex-1 overflow-y-auto px-3.5 pt-3 pb-10"
                style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 28px)' }}
            >
                <div className="max-w-lg mx-auto">
                    <LifeRecordPanel
                        todoLaunch={todoLaunch}
                        launchModule={launchModule}
                        externalBandTrigger={bandTrigger}
                        onFutureDayChange={setFutureDay}
                        onHiddenCountChange={handleHiddenCountChange}
                        onThemeSync={handleThemeSync}
                    />
                </div>
            </main>
        </div>
    );
};

export default LifeRecordApp;
