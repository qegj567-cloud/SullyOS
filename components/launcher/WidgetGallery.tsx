/**
 * 整理模式里的组件库，照 iOS 主屏「添加小组件」：底部面板，主页是搜索 + 推荐预览 + 按 App 列的清单，
 * 点进一个 App 是它的详情页（左右滑看每种组件的每个尺寸，底部「添加组件」）。纯函数在 utils/launcherWidgetGallery.ts。
 */
import React, { useMemo, useRef, useState } from 'react';
import { MagnifyingGlass, PaintBrush, PuzzlePiece } from '@phosphor-icons/react';
import { HIDDEN_APP_NAMES, INSTALLED_APPS } from '../../constants';
import { useOS } from '../../context/OSContext';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { usePickDraft } from '../../utils/elementPickSession';
import { useModalOpenMarker } from '../../utils/modalOpenMarker';
import { useInstalledCustomApps } from '../../utils/customApps/installed';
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
import SearchField from '../os/SearchField';
import { CustomWidgetManager } from './CustomWidgetManager';
import { LauncherWidgetCssEditor } from './WidgetCustomCss';
import { GalleryAppIcon } from './gallery/GalleryAppIcon';
import { GalleryDetailPage, GalleryHeader } from './gallery/GalleryDetailPage';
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

/**
 * 尺寸照 iOS 26「添加小组件」面板量的（iPhone 16 Pro 截图，按 402pt 宽折算）：
 * 两侧留白 26、两列间距 23、组件下 8 是两行 12 号字的名字、行间 17；
 * 清单图标 48、行高 72、图标到文字 17、文字 15 号；搜索框 38 高的胶囊，离面板顶 33。
 */
const SIDE = 26;
const ROW = 'w-full min-h-[72px] flex items-center gap-[17px] text-left active:bg-[color:var(--wg-fill)]';

/** 清单的一行：左图标，右名字，行间细分隔线从文字处起、通到右边。 */
function GalleryRow({ icon, label, onClick, first }: { icon: React.ReactNode; label: string; onClick: () => void; first: boolean }) {
    return (
        <button type="button" onClick={onClick} className={ROW} style={{ paddingLeft: SIDE }}>
            {icon}
            <span className={`flex-1 min-w-0 self-stretch flex items-center pr-4 ${first ? '' : 'border-t border-[color:var(--wg-sep)]'}`}>
                <span className="flex-1 min-w-0 truncate text-[15px] font-semibold">{label}</span>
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
    // 推荐的都是 2 × 2，预览铺满整格，和 iOS 一样只看得见组件本身；壁纸垫在底下，给透明底的组件（比如时钟）当背景。
    // 格子圆角取桌面组件卡片的 1.75rem：比卡片小会在四角露出壁纸，大一点只是把卡片角裁掉
    return (
        <div className="relative min-w-0">
            <WallpaperLayer className="aspect-square rounded-[1.75rem] flex items-center justify-center">
                {tileWidth > 0 && (
                    <WidgetPreview kind={page.def.kind} w={page.size.w} h={page.size.h} metrics={metrics}
                        maxWidth={tileWidth} maxHeight={tileWidth} />
                )}
            </WallpaperLayer>
            <div className="mt-2 text-center text-[12px] leading-[15px]">
                <div className="font-semibold truncate">{appName}</div>
                <div className="text-[color:var(--wg-muted)] truncate">{page.def.name}</div>
            </div>
            <button type="button" aria-label={`${appName}：${page.def.name}`} onClick={onOpen} className="absolute inset-0 rounded-[1.75rem]" />
        </div>
    );
}

/** 组件库主页：搜索、推荐、App 清单、两个管理入口。 */
function GalleryHome({ apps, metrics, onOpenApp, onOpenExtra }: {
    apps: GalleryApp[];
    metrics: LauncherCellMetrics;
    onOpenApp: (app: string, page?: GalleryPage) => void;
    onOpenExtra: (key: ExtraKey) => void;
}) {
    const [query, setQuery] = useState('');
    // 框里有没有字，组字期间也算；query 要等组字结束才变，只看它的话居中的占位字会盖在拼音上
    const [typed, setTyped] = useState(false);
    const gridRef = useRef<HTMLDivElement>(null);
    const gridSize = useElementSize(gridRef);
    const recommended = useMemo(() => recommendedGalleryPages(apps), [apps]);
    const results = useMemo(() => searchGalleryApps(apps, query), [apps, query]);
    const searching = query.trim() !== '';
    const appName = (app: string) => apps.find(entry => entry.app === app)?.name ?? '';
    const gap = 23;

    return (
        <div className="h-full flex flex-col">
            <div className="shrink-0 pt-[13px] pb-3" style={{ paddingInline: SIDE }}>
                {/* 空着时放大镜和占位字一起居中；输入后放大镜挪到左边 */}
                <label className="relative h-[38px] flex items-center rounded-full bg-[color:var(--wg-fill)] text-[17px]">
                    <SearchField
                        icon={false}
                        value={query}
                        onInput={e => setTyped(e.currentTarget.value !== '')}
                        onChange={value => { setTyped(value !== ''); setQuery(value); }}
                        aria-label="搜索组件"
                        className="flex-1"
                        inputClassName={`h-[38px] bg-transparent outline-none ${typed ? 'pl-10' : 'pl-4'}`}
                    />
                    <span aria-hidden="true" className={`pointer-events-none absolute inset-y-0 flex items-center gap-1.5 text-[color:var(--wg-muted)] ${typed ? 'left-3.5' : 'inset-x-0 justify-center'}`}>
                        <MagnifyingGlass className="w-[18px] h-[18px] shrink-0" weight="bold" />
                        {!typed && '搜索组件'}
                    </span>
                </label>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar" style={{ paddingInline: SIDE, paddingBottom: 'calc(var(--safe-bottom, 0px) + 1.5rem)' }}>
                {!searching && recommended.length > 0 && (
                    <div ref={gridRef} className="grid grid-cols-2 gap-x-[23px] gap-y-[17px] pt-2 pb-7">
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
                    <p className="py-10 text-center text-[15px] text-[color:var(--wg-muted)]">未找到匹配的组件</p>
                )}
                {results.length > 0 && (
                    <div style={{ marginInline: -SIDE }}>
                        {results.map((app, i) => (
                            <GalleryRow key={app.app} first={i === 0} label={app.name}
                                icon={<GalleryAppIcon app={app.app} size={48} />}
                                onClick={() => onOpenApp(app.app)} />
                        ))}
                    </div>
                )}
                {!searching && (
                    <div className="mt-6" style={{ marginInline: -SIDE }}>
                        {EXTRA_PANELS.map(({ key, label, Glyph }, i) => (
                            <GalleryRow key={key} first={i === 0} label={label}
                                icon={(
                                    <span aria-hidden="true" className="w-12 h-12 shrink-0 rounded-[11px] flex items-center justify-center bg-[#8e8e93] text-white">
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
    // 自定义 App 的组件按 App 分区，分区名是 App 的名字，排在内置 App 后面（docs/custom-apps.md「桌面组件」）
    const { apps: customApps } = useInstalledCustomApps();
    const appNames = useMemo(() => new Map([...APP_NAMES, ...customApps.map(app => [`capp:${app.id}`, app.name] as [string, string])]), [customApps]);
    const apps = useMemo(() => galleryApps(kinds, orientation, appNames), [kinds, orientation, appNames]);
    // 量一次桌面的格子；换方向时重量（只在打开期间、方向变了才读一次布局）
    const metrics = useMemo(() => measureCell?.() ?? DEFAULT_CELL_METRICS[orientation], [orientation]); // eslint-disable-line react-hooks/exhaustive-deps
    // 「选择元素」只从「组件样式」出发，回来时直接停在那一页
    const picked = usePickDraft('widget-gallery', (): SubPage | null => subPage);
    const [subPage, setSubPage] = useState<SubPage | null>(picked ?? null);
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
            className="fixed inset-0 z-[100] flex flex-col justify-end short:!pt-9 short-kb:!pt-1"
            // 面板顶在屏幕高度 20% 处，和 iOS 一样露出桌面第一排；刘海很高的屏幕至少让开安全区
            style={{ ...PALETTE_VARS(!!theme.darkMode), paddingTop: 'max(calc(var(--safe-top, 0px) + 3rem), calc(var(--visual-viewport-height, 100dvh) * 0.2))', maxHeight: 'var(--visual-viewport-height, 100dvh)' }}>
            <style>{GALLERY_STYLE}</style>
            {/* 主页不放关闭按钮（照 iOS），点面板上方露出的桌面关掉 */}
            <button type="button" aria-label="关闭组件库" className="absolute inset-0 bg-black/40 animate-fade-in cursor-default" onClick={onClose} />
            <div className="sully-gallery-sheet relative flex-1 min-h-0 w-full max-w-[640px] mx-auto flex flex-col overflow-hidden rounded-t-[22px] bg-[color:var(--wg-bg)] text-[color:var(--wg-fg)] shadow-2xl">
                <div aria-hidden="true" className="shrink-0 mx-auto mt-[10px] h-[4px] w-[60px] rounded-full bg-[color:var(--wg-muted)] opacity-50" />
                <div className="relative flex-1 min-h-0">
                    {/* 主页常驻，子页盖在上面：退回来时搜索词和滚动位置都还在 */}
                    <div className="absolute inset-0" {...(subPage ? { inert: '', 'aria-hidden': true } : {})}>
                        <GalleryHome apps={apps} metrics={metrics} onOpenApp={openApp}
                            onOpenExtra={key => setSubPage({ type: 'extra', key })} />
                    </div>
                    {detailApp && subPage?.type === 'app' && (
                        <div key={detailApp.app} className="sully-gallery-push absolute inset-0 bg-[color:var(--wg-bg)]">
                            <GalleryDetailPage app={detailApp} pages={galleryPages(detailApp)} initialIndex={subPage.startIndex}
                                metrics={metrics} onAdd={onAdd} onBack={() => setSubPage(null)} onClose={onClose} />
                        </div>
                    )}
                    {extra && (
                        <div key={extra.key} className="sully-gallery-push absolute inset-0 flex flex-col bg-[color:var(--wg-bg)]">
                            <GalleryHeader title={extra.label} onClose={onClose} />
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
    useModalOpenMarker(open);
    return open ? <GallerySheet {...props} /> : null;
}
