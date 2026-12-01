/**
 * 整理模式里的组件库，照 iOS 主屏「添加小组件」：底部面板，主页是搜索 + 推荐预览 + 按 App 列的清单，
 * 点进一个 App 是它的详情页（左右滑看每种组件的每个尺寸，底部「添加组件」）。纯函数在 utils/launcherWidgetGallery.ts。
 */
import React, { useMemo, useRef, useState } from 'react';
import { CaretRight, MagnifyingGlass, PaintBrush, PuzzlePiece } from '@phosphor-icons/react';
import { HIDDEN_APP_NAMES, INSTALLED_APPS } from '../../constants';
import { useOS } from '../../context/OSContext';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import type { LauncherOrientation, LauncherWidgetKind, WidgetSize } from '../../utils/launcherWidgetKinds';
import {
    DEFAULT_CELL_METRICS,
    galleryApps,
    galleryPages,
    recommendedGalleryPages,
    searchGalleryApps,
    type GalleryApp,
    type GalleryPage,
    type LauncherCellMetrics,
} from '../../utils/launcherWidgetGallery';
import { CustomWidgetManager } from './CustomWidgetManager';
import { LauncherWidgetCssEditor } from './WidgetCustomCss';
import { GalleryAppIcon } from './gallery/GalleryAppIcon';
import { GalleryCloseButton, GalleryDetailPage, GalleryHeader } from './gallery/GalleryDetailPage';
import { WallpaperLayer, WidgetPreview, useElementSize } from './gallery/WidgetPreview';

/** App 名：已安装的按桌面顺序，再接隐藏 App。顺序决定组件库清单的顺序。 */
const APP_NAMES: ReadonlyMap<string, string> = new Map([
    ...INSTALLED_APPS.map(app => [app.id, app.name] as [string, string]),
    ...Object.entries(HIDDEN_APP_NAMES).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
]);

/** 面板配色：跟着系统深浅色，深色是 iOS 那种深灰面板。 */
const PALETTE_VARS = (dark: boolean) => ({
    '--wg-bg': dark ? '#1c1c1e' : '#ffffff',
    '--wg-fg': dark ? '#ffffff' : '#1c1c1e',
    '--wg-muted': dark ? '#8e8e93' : '#6e6e73',
    '--wg-fill': dark ? 'rgba(118,118,128,0.24)' : 'rgba(118,118,128,0.12)',
    '--wg-sep': dark ? 'rgba(84,84,88,0.6)' : 'rgba(60,60,67,0.16)',
    '--wg-accent': dark ? '#0a84ff' : '#007aff',
    colorScheme: dark ? 'dark' : 'light',
}) as React.CSSProperties;

const GALLERY_STYLE = `
@keyframes sully-gallery-sheet-in { from { transform: translateY(100%); } }
@keyframes sully-gallery-push-in { from { transform: translateX(28px); opacity: 0; } }
.sully-gallery-sheet { animation: sully-gallery-sheet-in .38s cubic-bezier(.25,1,.5,1); }
.sully-gallery-push { animation: sully-gallery-push-in .26s cubic-bezier(.25,1,.5,1); }
@media (prefers-reduced-motion: reduce) { .sully-gallery-sheet, .sully-gallery-push { animation: none; } }
`;

/** 底部两个入口：自制模板的导入与管理、组件样式 CSS。 */
const EXTRA_PANELS = [
    { key: 'custom', label: '管理自制模板', Glyph: PuzzlePiece, Panel: CustomWidgetManager },
    { key: 'css', label: '组件样式', Glyph: PaintBrush, Panel: LauncherWidgetCssEditor },
] as const;

type ExtraKey = typeof EXTRA_PANELS[number]['key'];
type SubPage = { type: 'app'; app: string; startIndex: number } | { type: 'extra'; key: ExtraKey };

/** 局部返回层级：组件库本身由桌面以 30 接管，面板内子页要先退，所以高一层。 */
const SUBPAGE_BACK_LAYER = 31;

const ROW = 'w-full min-h-[56px] flex items-center gap-3 pl-4 text-left active:bg-[color:var(--wg-fill)]';

/** 清单的一行：左图标，右名字，行间细分隔线从文字处起。 */
function GalleryRow({ icon, label, onClick, first }: { icon: React.ReactNode; label: string; onClick: () => void; first: boolean }) {
    return (
        <button type="button" onClick={onClick} className={ROW}>
            {icon}
            <span className={`flex-1 min-w-0 self-stretch flex items-center gap-2 pr-3 ${first ? '' : 'border-t border-[color:var(--wg-sep)]'}`}>
                <span className="flex-1 min-w-0 truncate text-[17px]">{label}</span>
                <CaretRight aria-hidden="true" className="w-4 h-4 shrink-0 text-[color:var(--wg-muted)]" weight="bold" />
            </span>
        </button>
    );
}

/** 推荐区的一格：壁纸底上的实时预览，下面 App 名和组件名。整格是一个按钮盖在预览上（预览里的组件本身也是按钮，不能套）。 */
function RecommendedTile({ page, appName, tileWidth, metrics, onOpen }: {
    page: GalleryPage;
    appName: string;
    tileWidth: number;
    metrics: LauncherCellMetrics;
    onOpen: () => void;
}) {
    const inset = 14;
    return (
        <div className="relative min-w-0">
            <WallpaperLayer className="aspect-square rounded-[22px] flex items-center justify-center">
                {tileWidth > 0 && (
                    <WidgetPreview kind={page.def.kind} w={page.size.w} h={page.size.h} metrics={metrics}
                        maxWidth={tileWidth - inset * 2} maxHeight={tileWidth - inset * 2} />
                )}
            </WallpaperLayer>
            <div className="mt-2 text-center">
                <div className="text-[13px] font-semibold truncate">{appName}</div>
                <div className="text-[12px] text-[color:var(--wg-muted)] truncate">{page.def.name}</div>
            </div>
            <button type="button" aria-label={`${appName}：${page.def.name}`} onClick={onOpen} className="absolute inset-0 rounded-[22px]" />
        </div>
    );
}

/** 组件库主页：搜索、推荐、App 清单、两个管理入口。 */
function GalleryHome({ apps, metrics, onOpenApp, onOpenExtra, onClose }: {
    apps: GalleryApp[];
    metrics: LauncherCellMetrics;
    onOpenApp: (app: string, page?: GalleryPage) => void;
    onOpenExtra: (key: ExtraKey) => void;
    onClose: () => void;
}) {
    const [query, setQuery] = useState('');
    const gridRef = useRef<HTMLDivElement>(null);
    const gridSize = useElementSize(gridRef);
    const recommended = useMemo(() => recommendedGalleryPages(apps), [apps]);
    const results = useMemo(() => searchGalleryApps(apps, query), [apps, query]);
    const searching = query.trim() !== '';
    const appName = (app: string) => apps.find(entry => entry.app === app)?.name ?? '';
    const gap = 16;

    return (
        <div className="h-full flex flex-col">
            <div className="shrink-0 flex items-center gap-1 pl-4 pr-2 pt-1 pb-2">
                <label className="flex-1 min-w-0 h-10 flex items-center gap-2 px-3 rounded-[12px] bg-[color:var(--wg-fill)]">
                    <MagnifyingGlass aria-hidden="true" className="w-[18px] h-[18px] shrink-0 text-[color:var(--wg-muted)]" weight="bold" />
                    <input
                        type="search"
                        value={query}
                        onChange={e => setQuery(e.target.value)}
                        placeholder="搜索组件"
                        aria-label="搜索组件"
                        className="flex-1 min-w-0 bg-transparent outline-none text-[17px] placeholder:text-[color:var(--wg-muted)]"
                    />
                </label>
                <GalleryCloseButton onClose={onClose} />
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-5" style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 1.5rem)' }}>
                {!searching && recommended.length > 0 && (
                    <div ref={gridRef} className="grid grid-cols-2 gap-x-4 gap-y-5 pt-3 pb-7">
                        {recommended.map(page => (
                            <RecommendedTile
                                key={page.def.kind}
                                page={page}
                                appName={appName(page.def.app)}
                                tileWidth={(gridSize.width - gap) / 2}
                                metrics={metrics}
                                onOpen={() => onOpenApp(page.def.app, page)}
                            />
                        ))}
                    </div>
                )}
                {searching && results.length === 0 && (
                    <p className="py-10 text-center text-[15px] text-[color:var(--wg-muted)]">没有找到相关组件</p>
                )}
                {results.length > 0 && (
                    <div className="-mx-5">
                        {results.map((app, i) => (
                            <GalleryRow key={app.app} first={i === 0} label={app.name}
                                icon={<GalleryAppIcon app={app.app} size={36} />}
                                onClick={() => onOpenApp(app.app)} />
                        ))}
                    </div>
                )}
                {!searching && (
                    <div className="-mx-5 mt-6">
                        {EXTRA_PANELS.map(({ key, label, Glyph }, i) => (
                            <GalleryRow key={key} first={i === 0} label={label}
                                icon={(
                                    <span aria-hidden="true" className="w-9 h-9 shrink-0 rounded-[8px] flex items-center justify-center bg-[#8e8e93] text-white">
                                        <Glyph className="w-[58%] h-[58%]" />
                                    </span>
                                )}
                                onClick={() => onOpenExtra(key)} />
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

/** 打开时才挂载：每次打开都从主页、空搜索开始。 */
function GallerySheet({ kinds, orientation, measureCell, onAdd, onClose }: {
    kinds: Readonly<Record<string, LauncherWidgetKind>>;
    orientation: LauncherOrientation;
    measureCell?: () => LauncherCellMetrics | null;
    onAdd: (kind: string, size: WidgetSize) => void;
    onClose: () => void;
}) {
    const { theme } = useOS();
    const apps = useMemo(() => galleryApps(kinds, orientation, APP_NAMES), [kinds, orientation]);
    // 量一次桌面的格子；换方向时重量（只在打开期间、方向变了才读一次布局）
    const metrics = useMemo(() => measureCell?.() ?? DEFAULT_CELL_METRICS[orientation], [orientation]); // eslint-disable-line react-hooks/exhaustive-deps
    const [subPage, setSubPage] = useState<SubPage | null>(null);
    useLocalBackHandler(() => { setSubPage(null); return true; }, SUBPAGE_BACK_LAYER, subPage !== null);

    const openApp = (app: string, page?: GalleryPage) => {
        const entry = apps.find(item => item.app === app);
        if (!entry) return;
        const startIndex = page ? galleryPages(entry).findIndex(p => p.def.kind === page.def.kind && p.size.w === page.size.w && p.size.h === page.size.h) : 0;
        setSubPage({ type: 'app', app, startIndex: Math.max(0, startIndex) });
    };

    const detailApp = subPage?.type === 'app' ? apps.find(item => item.app === subPage.app) : undefined;
    const extra = subPage?.type === 'extra' ? EXTRA_PANELS.find(item => item.key === subPage.key) : undefined;

    return (
        <div role="dialog" aria-modal="true" aria-label="添加组件"
            className="fixed inset-0 z-[100] flex flex-col justify-end"
            style={{ ...PALETTE_VARS(!!theme.darkMode), paddingTop: 'calc(var(--safe-top, 0px) + 0.75rem)', maxHeight: 'var(--visual-viewport-height, 100dvh)' }}>
            <style>{GALLERY_STYLE}</style>
            <div className="absolute inset-0 bg-black/40 animate-fade-in" onClick={onClose} />
            <div className="sully-gallery-sheet relative flex-1 min-h-0 w-full max-w-[640px] mx-auto flex flex-col overflow-hidden rounded-t-[28px] bg-[color:var(--wg-bg)] text-[color:var(--wg-fg)] shadow-2xl">
                <div aria-hidden="true" className="shrink-0 mx-auto mt-2 mb-1 h-[5px] w-9 rounded-full bg-[color:var(--wg-muted)] opacity-50" />
                <div className="relative flex-1 min-h-0">
                    {/* 主页常驻，子页盖在上面：退回来时搜索词和滚动位置都还在 */}
                    <div className="absolute inset-0" {...(subPage ? { inert: '', 'aria-hidden': true } : {})}>
                        <GalleryHome apps={apps} metrics={metrics} onOpenApp={openApp}
                            onOpenExtra={key => setSubPage({ type: 'extra', key })} onClose={onClose} />
                    </div>
                    {detailApp && subPage?.type === 'app' && (
                        <div key={detailApp.app} className="sully-gallery-push absolute inset-0 bg-[color:var(--wg-bg)]">
                            <GalleryDetailPage app={detailApp} pages={galleryPages(detailApp)} initialIndex={subPage.startIndex}
                                metrics={metrics} onAdd={onAdd} onBack={() => setSubPage(null)} onClose={onClose} />
                        </div>
                    )}
                    {extra && (
                        <div key={extra.key} className="sully-gallery-push absolute inset-0 flex flex-col bg-[color:var(--wg-bg)]">
                            <GalleryHeader title={extra.label} onBack={() => setSubPage(null)} onClose={onClose} />
                            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-4 pt-2" style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 1.5rem)' }}>
                                {/* 这两个面板按浅色底设计，深色模式下也放在白卡里 */}
                                <div className="rounded-[20px] bg-white text-slate-800 p-4" style={{ colorScheme: 'light' }}>
                                    <extra.Panel />
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

/** 整理模式里的组件库。measureCell 量当前桌面的一格多大，预览照这个大小排版；量不到用默认值。 */
export function WidgetGallery({ open, ...props }: {
    open: boolean;
    kinds: Readonly<Record<string, LauncherWidgetKind>>;
    orientation: LauncherOrientation;
    measureCell?: () => LauncherCellMetrics | null;
    onAdd: (kind: string, size: WidgetSize) => void;
    onClose: () => void;
}) {
    return open ? <GallerySheet {...props} /> : null;
}
