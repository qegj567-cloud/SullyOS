import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DotsThree, Palette, TextAa, X } from '@phosphor-icons/react';
import type { CharacterProfile, VRNovelAnnotation, VRWorldNovel } from '../../types';
import { DB } from '../../utils/db';
import { groupAnnotationsBySeg } from '../../utils/vrWorld/novel';
import { stripLeakedAttrs } from '../../utils/vrWorld/leakedAttrs';
import { VR_ANNOTATIONS_UPDATED } from '../../utils/vrWorld/libraryAnnotations';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';

const VR_TOP = 'var(--chrome-top)';
const VR_SAFE_BOTTOM = 'var(--safe-bottom)';
const VR_BOTTOM_TOUCH_GAP = '0.75rem';
const vrBottomPad = (base: string) => `calc(${base} + ${VR_SAFE_BOTTOM} + ${VR_BOTTOM_TOUCH_GAP})`;

interface ReaderTheme {
    id: string;
    name: string;
    bg: string;
    paper: string;
    text: string;
    sub: string;
    accent: string;
    annBg: string;
}

const READER_THEMES: ReaderTheme[] = [
    { id: 'paper', name: '纸白', bg: '#e9e3d6', paper: '#f7f3ea', text: '#322d25', sub: '#6a6253', accent: '#a0673b', annBg: '#efe7d4' },
    { id: 'sepia', name: '羊皮', bg: '#d8c6a3', paper: '#ece0c6', text: '#48381f', sub: '#5e4f35', accent: '#8a5a2b', annBg: '#e2d3b2' },
    { id: 'green', name: '护眼', bg: '#bcd4bc', paper: '#d6e8d4', text: '#26331f', sub: '#495a3e', accent: '#3f6b3a', annBg: '#cadfc6' },
    { id: 'night', name: '夜阅', bg: '#15161a', paper: '#1f2128', text: '#cfc9bd', sub: '#949083', accent: '#c0915a', annBg: '#262932' },
    { id: 'ink', name: '墨黑', bg: '#0a0a0e', paper: '#131319', text: '#b9b4ab', sub: '#85818d', accent: '#8b9bff', annBg: '#1a1a24' },
];
const FONT_SIZES = [13, 15, 17, 20];
const READER_THEME_KEY = 'vr_reader_theme';
const READER_FONT_KEY = 'vr_reader_font';
const READER_MODE_KEY = 'vr_reader_mode';

const userBmKey = (id: string) => `vr_user_bm_${id}`;
const readUserBm = (id: string): number => {
    const v = Number(localStorage.getItem(userBmKey(id)));
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
};
const writeUserBm = (id: string, idx: number) => {
    try { localStorage.setItem(userBmKey(id), String(Math.max(0, idx))); } catch { /* ignore */ }
};

const AnnotationCard: React.FC<{
    ann: VRNovelAnnotation;
    authorLabel: string;
    theme: ReaderTheme;
    fontSize: number;
    onMenu: (ann: VRNovelAnnotation) => void;
}> = ({ ann, authorLabel, theme, fontSize, onMenu }) => {
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pressOrigin = useRef({ x: 0, y: 0 });
    const [pressing, setPressing] = useState(false);

    const cancel = useCallback(() => {
        setPressing(false);
        if (timer.current) {
            clearTimeout(timer.current);
            timer.current = null;
        }
    }, []);
    useEffect(() => cancel, [cancel]);

    const displayText = stripLeakedAttrs(ann.content);

    return (
        <div
            data-annotation-id={ann.id}
            onPointerDown={e => {
                if (e.button !== 0) return;
                cancel();
                pressOrigin.current = { x: e.clientX, y: e.clientY };
                setPressing(true);
                timer.current = setTimeout(() => {
                    setPressing(false);
                    timer.current = null;
                    onMenu(ann);
                }, 500);
            }}
            onPointerMove={e => {
                if (Math.hypot(e.clientX - pressOrigin.current.x, e.clientY - pressOrigin.current.y) > 10) {
                    cancel();
                }
            }}
            onPointerUp={cancel}
            onPointerCancel={cancel}
            onPointerLeave={cancel}
            onContextMenu={e => {
                e.preventDefault();
                cancel();
                onMenu(ann);
            }}
            className={`mt-2 ml-2 flex items-start gap-2 rounded-lg px-3 py-2 select-none transition-transform ${pressing ? 'scale-[0.985]' : ''}`}
            style={{
                background: theme.annBg,
                borderLeft: `3px solid ${theme.accent}`,
                boxShadow: pressing ? `0 0 0 1px ${theme.accent}66` : undefined,
                WebkitTouchCallout: 'none',
            }}
        >
            <div className="min-w-0 flex-1 whitespace-pre-wrap break-words leading-relaxed">
                <span className="font-bold" style={{ color: theme.accent, fontSize: fontSize - 3 }}>{authorLabel}</span>
                {ann.targetAnnotationId && <span style={{ color: theme.sub, fontSize: fontSize - 3 }}> 回应</span>}
                <span style={{ color: theme.text, fontSize: fontSize - 3 }}>：{displayText}</span>
            </div>
            <button
                type="button"
                aria-label={`管理 ${authorLabel} 的批注`}
                title="编辑或删除批注"
                onPointerDown={e => e.stopPropagation()}
                onClick={e => {
                    e.stopPropagation();
                    cancel();
                    onMenu(ann);
                }}
                className="relative before:absolute before:-inset-2 before:content-[''] shrink-0 -mr-1 -mt-0.5 rounded-md p-1 opacity-55 hover:opacity-100 active:opacity-100"
                style={{ color: theme.sub }}
            >
                <DotsThree size={16} weight="bold" />
            </button>
        </div>
    );
};

const SegBlock: React.FC<{
    seg: { idx: number; text: string };
    anns: VRNovelAnnotation[];
    theme: ReaderTheme;
    fontSize: number;
    nameOf: (id: string) => string | undefined;
    highlight?: boolean;
    onMenuAnnotation: (ann: VRNovelAnnotation) => void;
}> = ({ seg, anns, theme, fontSize, nameOf, highlight, onMenuAnnotation }) => (
    <div
        data-seg={seg.idx}
        className="mb-5 rounded-lg transition-colors"
        style={highlight ? { background: `${theme.accent}1f`, boxShadow: `0 0 0 2px ${theme.accent}66`, padding: '8px 10px', margin: '0 -10px 20px' } : undefined}
    >
        <div className="space-y-2" style={{ color: theme.text, fontSize, lineHeight: 1.9 }}>
            {seg.text.split(/\r\n|[\r\n]/).map(line => line.trimStart()).filter(Boolean).map((paragraph, i) => (
                <p key={i} className="whitespace-pre-wrap" style={{ textIndent: '2em' }}>{paragraph}</p>
            ))}
        </div>
        {anns.map(a => (
            <AnnotationCard
                key={a.id}
                ann={a}
                authorLabel={nameOf(a.authorId) || a.authorName}
                theme={theme}
                fontSize={fontSize}
                onMenu={onMenuAnnotation}
            />
        ))}
    </div>
);

export const VRNovelReader: React.FC<{
    novel: VRWorldNovel;
    characters: CharacterProfile[];
    onClose: () => void;
    initialSeg?: number;
    peek?: boolean;
    addToast?: (msg: string, type?: any) => void;
}> = ({ novel, characters, onClose, initialSeg, peek, addToast }) => {
    const PAGE_SIZE = 8;
    const total = novel.segments.length;
    const initialBm = useMemo(() => {
        const base = (initialSeg != null) ? initialSeg : readUserBm(novel.id);
        return Math.min(Math.max(0, base), Math.max(0, total - 1));
    }, [novel.id, total, initialSeg]);

    const [annotations, setAnnotations] = useState<VRNovelAnnotation[]>([]);
    const [themeId, setThemeId] = useState<string>(() => localStorage.getItem(READER_THEME_KEY) || 'paper');
    const [fontSize, setFontSize] = useState<number>(() => Number(localStorage.getItem(READER_FONT_KEY)) || 15);
    const [mode, setMode] = useState<'page' | 'scroll'>(() => (localStorage.getItem(READER_MODE_KEY) === 'scroll' ? 'scroll' : 'page'));
    const [showCtl, setShowCtl] = useState(false);

    const [page, setPage] = useState(() => Math.floor(initialBm / PAGE_SIZE));
    const [winStart, setWinStart] = useState(() => initialBm);
    const [winEnd, setWinEnd] = useState(() => Math.min(total, initialBm + 30));
    const [topSeg, setTopSeg] = useState(initialBm);

    const [menuAnnotation, setMenuAnnotation] = useState<VRNovelAnnotation | null>(null);
    const [editingAnnotation, setEditingAnnotation] = useState<VRNovelAnnotation | null>(null);
    const [draft, setDraft] = useState('');
    const [saving, setSaving] = useState(false);
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true, zIndex: 400 });

    const scrollRef = useRef<HTMLDivElement>(null);
    const prevHeightRef = useRef<number | null>(null);
    const bmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const reloadAnnotations = useCallback(async () => {
        setAnnotations(await DB.getVRAnnotations(novel.id));
    }, [novel.id]);

    useEffect(() => {
        void reloadAnnotations();
        const onUpdated = (e: Event) => {
            const ids = ((e as CustomEvent<{ novelIds?: string[] }>).detail || {}).novelIds;
            if (!ids || ids.includes(novel.id)) void reloadAnnotations();
        };
        window.addEventListener(VR_ANNOTATIONS_UPDATED, onUpdated);
        return () => window.removeEventListener(VR_ANNOTATIONS_UPDATED, onUpdated);
    }, [novel.id, reloadAnnotations]);

    useEffect(() => { localStorage.setItem(READER_THEME_KEY, themeId); }, [themeId]);
    useEffect(() => { localStorage.setItem(READER_FONT_KEY, String(fontSize)); }, [fontSize]);

    useLocalBackHandler(() => {
        if (editingAnnotation) {
            if (!saving) setEditingAnnotation(null);
            return true;
        }
        if (menuAnnotation) {
            setMenuAnnotation(null);
            return true;
        }
        return false;
    }, 110, Boolean(menuAnnotation || editingAnnotation));

    useEffect(() => {
        if (mode !== 'page') return;
        if (!peek) writeUserBm(novel.id, page * PAGE_SIZE);
        if (scrollRef.current) scrollRef.current.scrollTop = 0;
    }, [page, mode, novel.id, peek]);

    useLayoutEffect(() => {
        if (prevHeightRef.current != null && scrollRef.current) {
            const el = scrollRef.current;
            el.scrollTop += el.scrollHeight - prevHeightRef.current;
            prevHeightRef.current = null;
        }
    }, [winStart]);

    const switchMode = (m: 'page' | 'scroll') => {
        if (m === mode) return;
        if (m === 'scroll') {
            const bm = page * PAGE_SIZE;
            setWinStart(bm); setWinEnd(Math.min(total, bm + 30)); setTopSeg(bm);
        } else {
            setPage(Math.floor(readUserBm(novel.id) / PAGE_SIZE));
        }
        setMode(m);
        localStorage.setItem(READER_MODE_KEY, m);
    };

    const onScroll = () => {
        const el = scrollRef.current;
        if (!el || mode !== 'scroll') return;
        if (el.scrollTop + el.clientHeight > el.scrollHeight - 900 && winEnd < total) {
            setWinEnd(e => Math.min(total, e + 20));
        }
        if (el.scrollTop < 400 && winStart > 0) {
            prevHeightRef.current = el.scrollHeight;
            setWinStart(s => Math.max(0, s - 20));
        }
        if (bmTimerRef.current) return;
        bmTimerRef.current = setTimeout(() => {
            bmTimerRef.current = null;
            const cur = scrollRef.current;
            if (!cur) return;
            const top = cur.scrollTop;
            const nodes = cur.querySelectorAll<HTMLElement>('[data-seg]');
            for (const n of Array.from(nodes)) {
                if (n.offsetTop + n.offsetHeight > top + 4) {
                    const idx = Number(n.dataset.seg);
                    setTopSeg(idx); if (!peek) writeUserBm(novel.id, idx);
                    break;
                }
            }
        }, 300);
    };

    const theme = READER_THEMES.find(t => t.id === themeId) || READER_THEMES[0];
    const annBySeg = useMemo(() => groupAnnotationsBySeg(annotations), [annotations]);
    const nameOf = useCallback((id: string) => characters.find(c => c.id === id)?.name, [characters]);
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const renderSegs = mode === 'page'
        ? novel.segments.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
        : novel.segments.slice(winStart, winEnd);

    const handleSaveEdit = async () => {
        if (!editingAnnotation || saving) return;
        const nextText = draft.trim();
        if (!nextText) return;
        setSaving(true);
        try {
            await DB.editVRAnnotation(editingAnnotation.id, nextText);
            await reloadAnnotations();
            setEditingAnnotation(null);
            addToast?.('批注已更新', 'success');
        } catch (err) {
            addToast?.(err instanceof Error ? err.message : '批注保存失败，请重试', 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleRequestDelete = async (target: VRNovelAnnotation) => {
        setMenuAnnotation(null);
        const author = nameOf(target.authorId) || target.authorName;
        const confirmed = await requestConfirm({
            title: '删除此批注？',
            message: `仅移除 ${author} 在此处的一条批注；若对应动态卡片仍在，卡片上该批注的摘要也会同步移除。`,
            confirmText: '删除',
            cancelText: '取消',
            variant: 'danger',
        });
        if (!confirmed) return;
        setSaving(true);
        try {
            await DB.editVRAnnotation(target.id, null);
            await reloadAnnotations();
            addToast?.('批注已删除', 'success');
        } catch (err) {
            addToast?.(err instanceof Error ? err.message : '批注删除失败，请重试', 'error');
        } finally {
            setSaving(false);
        }
    };

    const overlays = typeof document !== 'undefined' ? createPortal(
        <>
            {menuAnnotation && (
                <div
                    className="fixed inset-0 z-[320] flex items-end justify-center bg-black/50 backdrop-blur-sm"
                    onClick={() => setMenuAnnotation(null)}
                    onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setMenuAnnotation(null); } }}
                >
                    <div className="w-full max-w-md p-3 text-white" style={{ paddingBottom: vrBottomPad('0.75rem') }} onClick={e => e.stopPropagation()}>
                        <div className="rounded-2xl overflow-hidden" style={{ background: 'linear-gradient(180deg,#1b1830,#120f22)', border: '1px solid rgba(255,255,255,.12)' }}>
                            <div className="px-4 py-2.5 text-xs text-white/70 text-center border-b border-white/10 line-clamp-2 leading-snug">
                                {nameOf(menuAnnotation.authorId) || menuAnnotation.authorName}：{stripLeakedAttrs(menuAnnotation.content)}
                            </div>
                            <button
                                type="button"
                                onClick={() => {
                                    setEditingAnnotation(menuAnnotation);
                                    setDraft(stripLeakedAttrs(menuAnnotation.content));
                                    setMenuAnnotation(null);
                                }}
                                className="w-full py-3 text-[13.5px] text-white/90 active:bg-white/5"
                            >
                                编辑批注
                            </button>
                            <button
                                type="button"
                                onClick={() => { void handleRequestDelete(menuAnnotation); }}
                                className="w-full py-3 text-[13.5px] text-rose-400 font-semibold border-t border-white/10 active:bg-white/5"
                            >
                                删除批注
                            </button>
                        </div>
                        <button
                            type="button"
                            onClick={() => setMenuAnnotation(null)}
                            className="w-full mt-2 rounded-2xl py-3 text-[13.5px] text-white/80 font-medium"
                            style={{ background: 'rgba(40,36,60,.9)', border: '1px solid rgba(255,255,255,.1)' }}
                        >
                            取消
                        </button>
                    </div>
                </div>
            )}
            {editingAnnotation && (
                <div
                    className="fixed inset-0 z-[330] flex items-center justify-center bg-black/60 p-5 short-kb:!p-2 backdrop-blur-sm"
                    role="dialog"
                    aria-modal="true"
                    aria-label="编辑批注"
                    onClick={() => { if (!saving) setEditingAnnotation(null); }}
                    onKeyDown={e => { if (e.key === 'Escape' && !saving) { e.stopPropagation(); setEditingAnnotation(null); } }}
                >
                    <div
                        className="w-full max-w-md rounded-2xl p-4 text-white shadow-2xl short:max-h-full short:overflow-y-auto"
                        style={{ background: 'linear-gradient(180deg,#1b1f33 0%,#121524 100%)', border: '1px solid rgba(255,255,255,.14)' }}
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="text-[14px] font-semibold text-white">
                            编辑 {nameOf(editingAnnotation.authorId) || editingAnnotation.authorName} 的批注
                        </div>
                        <p className="mt-1 text-xs text-white/70">保存后会同步更新对应动态卡片上的摘要。</p>
                        <textarea
                            autoFocus
                            aria-label="批注内容"
                            value={draft}
                            onChange={e => setDraft(e.target.value)}
                            rows={5}
                            className="my-3 w-full rounded-xl border border-white/15 bg-white/10 p-3 text-[13px] leading-relaxed text-white caret-amber-200 placeholder:text-white/35 outline-none focus:border-indigo-300/60"
                        />
                        <div className="flex justify-end gap-2.5">
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() => setEditingAnnotation(null)}
                                className="rounded-xl border border-white/15 px-4 py-2 text-[12.5px] text-white/75 active:bg-white/5 disabled:opacity-40"
                            >
                                取消
                            </button>
                            <button
                                type="button"
                                disabled={saving || !draft.trim()}
                                onClick={() => { void handleSaveEdit(); }}
                                className="rounded-xl bg-indigo-500 px-4 py-2 text-[12.5px] font-semibold text-white active:bg-indigo-600 disabled:opacity-40"
                            >
                                {saving ? '保存中…' : '保存'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>,
        document.body,
    ) : null;

    return (
        <div className="sully-side-inset fixed inset-0 z-50 flex flex-col" style={{ background: theme.bg }}>
            {/* 浅色阅读主题要显式写 dark，才压得过彼方主顶栏上一直挂着的 light */}
            <div className="flex items-center gap-2 px-4 pb-2 shrink-0" data-statusbar-tone={theme.id === 'night' || theme.id === 'ink' ? 'light' : 'dark'} style={{ borderBottom: `1px solid ${theme.accent}22`, paddingTop: VR_TOP }}>
                <button onClick={onClose} aria-label="关闭阅读器" className="relative before:absolute before:-inset-1 before:content-[''] p-1.5 -ml-1.5 rounded-full active:bg-black/5" style={{ color: theme.text }}><X size={20} weight="bold" /></button>
                <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-bold truncate" style={{ color: theme.text }}>{novel.title}</div>
                    <div className="text-[11px]" style={{ color: theme.sub }}>
                        {mode === 'page'
                            ? `第 ${page * PAGE_SIZE + 1}~${Math.min((page + 1) * PAGE_SIZE, total)} 段 / 共 ${total} 段`
                            : `读到第 ${topSeg + 1} 段 / 共 ${total} 段 · ${Math.round((topSeg / Math.max(1, total)) * 100)}%`}
                    </div>
                </div>
                <button onClick={() => setShowCtl(s => !s)} aria-label="阅读外观设置" className="relative before:absolute before:-inset-[5px] before:content-[''] p-1.5 rounded-full active:bg-black/5" style={{ color: theme.accent }}><Palette size={18} weight="bold" /></button>
            </div>

            {peek && (
                <div className="sully-side-bleed px-4 py-1.5 shrink-0 text-xs text-center" style={{ background: `${theme.accent}1a`, color: theme.text }}>
                    正在查看批注位置 · 不会改动你的书签
                </div>
            )}

            {showCtl && (
                <div className="sully-side-bleed px-4 py-2.5 shrink-0 space-y-2.5" style={{ background: theme.paper, borderBottom: `1px solid ${theme.accent}22` }}>
                    <div className="flex items-center gap-2">
                        <Palette size={14} style={{ color: theme.sub }} />
                        <div className="flex gap-1.5 flex-1">
                            {READER_THEMES.map(t => (
                                <button key={t.id} onClick={() => setThemeId(t.id)}
                                    className="flex-1 h-8 rounded-lg flex items-center justify-center text-xs font-bold transition-all"
                                    style={{ background: t.paper, color: t.text, border: themeId === t.id ? `2px solid ${t.accent}` : `1px solid ${t.accent}33` }}>
                                    {t.name}
                                </button>
                            ))}
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <TextAa size={14} style={{ color: theme.sub }} />
                        <div className="flex gap-1.5 flex-1">
                            {FONT_SIZES.map(fs => (
                                <button key={fs} onClick={() => setFontSize(fs)}
                                    className="w-9 h-7 rounded-lg font-bold transition-all"
                                    style={{ background: fontSize === fs ? theme.accent : 'transparent', color: fontSize === fs ? theme.paper : theme.sub, border: `1px solid ${theme.accent}44`, fontSize: Math.min(fs, 15) }}>
                                    A
                                </button>
                            ))}
                        </div>
                        <div className="flex gap-1.5">
                            {(['page', 'scroll'] as const).map(m => (
                                <button key={m} onClick={() => switchMode(m)}
                                    className="px-2.5 h-7 shrink-0 whitespace-nowrap rounded-lg text-xs font-bold transition-all"
                                    style={{ background: mode === m ? theme.accent : 'transparent', color: mode === m ? theme.paper : theme.sub, border: `1px solid ${theme.accent}44` }}>
                                    {m === 'page' ? '翻页' : '滚动'}
                                </button>
                            ))}
                        </div>
                    </div>
                    <div className="text-xs leading-snug pt-0.5" style={{ color: theme.sub }}>书中的批注由角色阅读时留下；长按或点击批注右侧「···」可编辑或删除（暂不支持自行新建批注）。</div>
                </div>
            )}

            <div ref={scrollRef} onScroll={mode === 'scroll' ? onScroll : undefined}
                className="flex-1 overflow-y-auto vr-reader-scroll px-5 py-4" style={{ background: theme.bg, fontFamily: `'Noto Serif SC','Songti SC','Noto Serif','Georgia',serif` }}>
                {mode === 'scroll' && winStart > 0 && (
                    <div className="text-center text-xs mb-3" style={{ color: theme.sub }}>—— 上滑加载更早内容 ——</div>
                )}
                {renderSegs.map(seg => (
                    <SegBlock
                        key={seg.idx}
                        seg={seg}
                        anns={annBySeg.get(seg.idx) || []}
                        theme={theme}
                        fontSize={fontSize}
                        nameOf={nameOf}
                        highlight={peek && seg.idx === initialSeg}
                        onMenuAnnotation={setMenuAnnotation}
                    />
                ))}
            </div>

            {mode === 'page' ? (
                <div className="sully-side-bleed flex items-center justify-between px-5 py-2.5 shrink-0" style={{ background: theme.paper, borderTop: `1px solid ${theme.accent}22`, paddingBottom: vrBottomPad('0.625rem') }}>
                    <button disabled={page === 0} onClick={() => setPage(p => Math.max(0, p - 1))} className="relative before:absolute before:-inset-x-3 before:-inset-y-2.5 before:content-[''] text-[12px] disabled:opacity-30 font-semibold" style={{ color: theme.accent }}>‹ 上一页</button>
                    <span className="text-[11px]" style={{ color: theme.sub }}>{page + 1} / {totalPages}</span>
                    <button disabled={page >= totalPages - 1} onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} className="relative before:absolute before:-inset-x-3 before:-inset-y-2.5 before:content-[''] text-[12px] disabled:opacity-30 font-semibold" style={{ color: theme.accent }}>下一页 ›</button>
                </div>
            ) : (
                <div className="sully-side-bleed flex items-center justify-center gap-4 px-5 py-2 shrink-0" style={{ background: theme.paper, borderTop: `1px solid ${theme.accent}22`, paddingBottom: vrBottomPad('0.5rem') }}>
                    <button onClick={() => { setWinStart(0); setWinEnd(Math.min(total, 30)); setTopSeg(0); if (scrollRef.current) scrollRef.current.scrollTop = 0; }}
                        className="relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] text-xs font-semibold" style={{ color: theme.accent }}>↑ 从头</button>
                    <span className="text-xs" style={{ color: theme.sub }}>滚动阅读 · 自动记录位置</span>
                </div>
            )}
            {overlays}
            {confirmDialog}
        </div>
    );
};
