import React, { useMemo, useEffect, useLayoutEffect, useState, useRef, useCallback } from 'react';
import { flushSync } from 'react-dom';
import { useOS } from '../context/OSContext';
import { INSTALLED_APPS, DOCK_APPS, DEV_ONLY_APP_IDS } from '../constants';
import { isDevDebugAvailable, subscribeDevDebugAvailability } from '../utils/devDebug';
import { AppIconBadge, AppIconView, iconAppearance, type IconAppearance } from '../components/os/AppIcon';
import { APP_ICON_SIZE_REM, LOW_WIDGET_HEIGHT_REM } from '../utils/appIconMetrics';
import { useReducedBlur } from '../utils/blurPolicy';
import { AppID, type AppConfig, type OSTheme } from '../types';
import { SpecialHomePages } from '../components/os/SpecialHomePages';
import { createPreloadableLazy } from '../components/os/preloadableLazy';
import { homeWidgetPatch, homeWidgetTheme, isSpecialHome } from '../utils/homeWidgetPage';
import { CaretLeft, PencilSimple, Plus } from '@phosphor-icons/react';
import {WidgetHorizon} from '../components/os/WidgetHorizon';
import { trackEvent } from '../utils/analytics';
import { keepHiddenEntries, launcherOrderForSave } from '../utils/packageHiddenEntries';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import { useLocalBackHandler } from '../hooks/useLocalBackHandler';
import { useDisabledApps } from '../utils/disabledApps';
import { canOpenCustomApp, useInstalledCustomApps } from '../utils/customApps/installed';
import { customAppWidgetKinds } from '../utils/customApps/widgets';
import { refreshCustomAppReview } from '../utils/customApps/reviewSync';
import { packageHas } from '../utils/iosPackage';
import {
    CUSTOM_APP_ENTRY_PREFIX,
    DOCK_CAPACITY,
    LAUNCHER_GRID,
    addLayoutItem,
    addWidgetPatch,
    availableLauncherWidgets,
    hasWidgetFaceOption,
    setWidgetFacePatch,
    widgetFaceOf,
    type WidgetFace,
    emptyLauncherEditTally,
    finalizeLayoutForSave,
    gridCellFromPoint,
    isCustomAppEntryId,
    isLauncherWidgetId,
    itemSize,
    launcherEditAnalytics,
    launcherWidgetAddAnalytics,
    layoutAppOrder,
    layoutPageCount,
    layoutBaseForSave,
    mergeLayoutForSave,
    dragPreview,
    moveAppFromDock,
    moveAppToDock,
    moveLayoutItem,
    normalizeAppOrder,
    pageIndexAfterCompact,
    removeWidgetPatch,
    resizeLayoutItem,
    resolveDockApps,
    resolveLauncherLayout,
    setWidgetConfigPatch,
    type DragPreview,
    type LauncherLayout,
    type LauncherLayoutItem,
    type LauncherOrientation,
} from '../utils/launcherLayout';
import { isDefaultWidgetInstance, launcherWidgetKinds, widgetKindDef, widgetKindOf, widgetSizesFor, type WidgetSize } from '../utils/launcherWidgetKinds';
import { EMPTY_WIDGET_CONFIG } from '../components/launcher/widgetTypes';
import { launcherWidgetComponent } from '../components/launcher/widgetRegistry';
import { LauncherOverlayContext, isEventFromPortal } from '../components/launcher/builtin/overlayHost';
import { WidgetGallery } from '../components/launcher/WidgetGallery';
import { useAppShortcut } from '../utils/appShortcutLaunch';
import { ElementPickOrigin, usePickReopen } from '../utils/elementPickSession';
import { createDragGhost, prefersReducedMotion, rectOffset, type DragGhost } from '../components/launcher/dragGhost';
import { isLowWidget, launcherCellMetrics, widgetReservesCaption } from '../utils/launcherWidgetGallery';
import { isLandscapeViewport } from '../utils/iosStandalone';
import { LauncherWidgetCssStyle } from '../components/launcher/WidgetCustomCss';
import { WidgetInstanceSheet } from '../components/launcher/WidgetInstanceSheet';

const CompanionHome = React.lazy(() => import('../components/os/CompanionHome'));
// 特殊主题桌面只有选了对应皮肤的人用得到，不进首屏；它们在离线预缓存里（scripts/static-cache-build.ts）。
const MobileGameHome = createPreloadableLazy(() => import('../components/os/MobileGameHome'));
const TamagotchiHome = createPreloadableLazy(() => import('../components/os/TamagotchiHome'));
const HomelyHome = React.lazy(() => import('../components/os/HomelyHome'));

// 网格里的一个条目。props 全是稳定引用或原始值：翻页、拖动中换落点格、别的组件数据到达时都不重渲染。
// 组件条目按 kind 从注册表取组件，组件自己取数据；整理模式下右上角的删除角标做在这一层，各组件不用自己写。
// 整理模式里点一下组件就打开它的设置（见 finishLayoutPointer），这里那个看不见的「设置」按钮只留给读屏。
// sully-widget 和部件放在同一个外框里，格子的完整区域留给拖动定位。
const LauncherGridCell = React.memo(({ id, col, row, w, h, editing, staticPreview, app, customAppIcon, customIcon, appearance, openApp, widgetKind, widgetName = '', config = EMPTY_WIDGET_CONFIG, removable = false, configurable = false, onRemove, onSettings, onConfigChange }: {
    id: string;
    col: number;
    row: number;
    w: number;
    h: number;
    editing: boolean;
    staticPreview: boolean;
    app?: AppConfig;
    appearance?: IconAppearance;
    customIcon?: string;
    /** 自定义 App 条目的包图标（可能是空串）；内置 App 不传 */
    customAppIcon?: string;
    openApp: (id: AppID) => void;
    /** 组件条目的种类；App 条目不传 */
    widgetKind?: string;
    widgetName?: string;
    config?: Readonly<Record<string, string>>;
    removable?: boolean;
    configurable?: boolean;
    onRemove?: (id: string) => void;
    onSettings?: (id: string) => void;
    onConfigChange?: (id:string,config:Record<string,string>)=>void;
}) => {
    const size = useMemo(() => ({ w, h }), [w, h]);
    const Widget = widgetKind !== undefined ? launcherWidgetComponent(widgetKind) : null;
    const openSettings = useCallback(() => onSettings?.(id), [onSettings, id]);
    const saveConfig=useCallback((value:Record<string,string>)=>onConfigChange?.(id,value),[onConfigChange,id]);
    return (
        <div
            data-launcher-item={id}
            data-launcher-kind={Widget ? 'widget' : 'app'}
            className={`launcher-cell ${Widget ? 'launcher-widget-slot' : 'launcher-cell-app'} ${editing ? 'launcher-edit-item' : ''}`}
            data-widget-shape={Widget ? widgetShape(widgetKind ?? '', w, h, config) : undefined}
            style={{ gridColumn: `${col + 1} / span ${w}`, gridRow: `${row + 1} / span ${h}`, '--launcher-widget-ratio': w / h } as React.CSSProperties}
        >
            {Widget ? (
              <div className="launcher-widget-face sully-widget" data-widget-kind={widgetKind} data-widget-size={`${w}x${h}`}>
                <Widget id={id} size={size} config={config} editing={editing} staticPreview={staticPreview} onSettings={configurable ? openSettings : undefined} onConfigChange={onConfigChange ? saveConfig : undefined} />
                {editing && configurable && (
                    <button type="button" data-launcher-control className="sr-only"
                        aria-label={`设置${widgetName}`}
                        onClick={e => { e.stopPropagation(); openSettings(); }}>设置</button>
                )}
                {editing && removable && (
                    <button type="button" data-launcher-control className="launcher-widget-remove"
                        aria-label={`删除${widgetName}`}
                        onClick={e => { e.stopPropagation(); onRemove?.(id); }}><span aria-hidden="true">×</span></button>
                )}
              </div>
            ) : app && appearance && (
              <AppIconView app={app} customAppIcon={customAppIcon} customIcon={customIcon} appearance={appearance}
                  inactive={editing || staticPreview} onClick={openApp} />
            )}
        </div>
    );
});

/** 这个组件在这个方向上有没有可设置的东西：不止一种尺寸，或者有设置项。 */
const isConfigurableWidget = (def: ReturnType<typeof widgetKindDef>, orientation: LauncherOrientation, board: boolean): boolean =>
    !!def && (widgetSizesFor(def, orientation).length > 1 || !!def.fields?.length || (!board && hasWidgetFaceOption(def)));

// 翻页位置跨重新挂载保留（比如从 App 回到桌面）
let _lastPageIndex = 0;

// 整理模式里手指按住多久拿起条目。比这更快划出去的算翻页，和 iOS 桌面一样
const EDIT_PICKUP_DELAY_MS = 150;

// 拖到一个落点上停多久，别的条目才让位。太短的话手一路划过去，沿途的图标会跟着乱跳
const DROP_PREVIEW_DELAY_MS = 200;

// 安卓上下分屏时窗口只有半屏高，六行平分会叠在一起：这时竖屏的行也有最小高度，放不下的部分让页面纵向滚动
const SHORT_WINDOW_QUERY = '(max-height: 500px)';

/** 桌面用哪个方向的网格。不看 (orientation: landscape)：竖屏弹出键盘后窗口可能宽大于高。预览框是竖的手机形状，跟窗口方向无关，所以 staticPreview 恒为竖屏。 */
function useLauncherOrientation(staticPreview: boolean): LauncherOrientation {
    const [orientation, setOrientation] = useState<LauncherOrientation>(() => !staticPreview && isLandscapeViewport() ? 'landscape' : 'portrait');
    useEffect(() => {
        if (staticPreview) return;
        const sync = () => setOrientation(isLandscapeViewport() ? 'landscape' : 'portrait');
        sync();
        window.addEventListener('resize', sync);
        return () => window.removeEventListener('resize', sync);
    }, [staticPreview]);
    return orientation;
}

type LayoutPointer = {
    pointerId: number;
    key: string;
    kind: string;
    x: number;
    y: number;
    active: boolean;
    element: HTMLElement;
    /** 整理模式里按下的：没怎么动就松手算一次轻点。长按进入整理的那一下不算。 */
    tappable?: boolean;
    /** 按下后移动超过了轻点的容差 */
    moved?: boolean;
    /** 长按条目进入整理的那一下：拖开过的话，松手就退出整理 */
    exitAfterDrop?: boolean;
    ghost?: DragGhost;
    grabOffsetX?: number;
    grabOffsetY?: number;
    /** 最近一次指针位置，松手时按它重新算落点 */
    lastX?: number;
    lastY?: number;
    /** 正在等着预演、或已经预演出来的落点；空串是没有能放的落点 */
    previewKey?: string;
};

/** 在某个落点松手之后，当前方向的布局和底栏会变成什么样。 */
type DropOutcome = { layout: LauncherLayout; dock: string[] };

/** 网格条目拖动时的落点：被拖条目 id、目标页和左上角格子、被拖条目的尺寸、能不能放。 */
type DropTarget = { id: string; page: number; col: number; row: number; w: number; h: number; ok: boolean; outcome: DropOutcome | null };

/** 整理模式的工作布局。dirty：这次整理里在这个方向成功放下过。 */
type WorkingLayout = { orientation: LauncherOrientation; layout: LauncherLayout; dirty: boolean };


/** 占格里有几种形状不按通用规则收：「显示大小」选了铺满格子的；一格宽的取正方形；一行高的 2×1、4×1 加高一点（下面要写 App 名字的除外，那一行要留给名字）。 */
const widgetShape = (kind: string, w: number, h: number, config?: Readonly<Record<string, string>>): 'narrow' | 'low' | 'fill' | undefined =>
    w === 1 ? 'narrow' : widgetFaceOf(config) === 'fill' && !widgetReservesCaption(kind) ? 'fill' : isLowWidget({ w, h }, widgetReservesCaption(kind)) ? 'low' : undefined;

const gridArea = (item: { col: number; row: number; w?: number; h?: number }): React.CSSProperties => {
    const { w, h } = itemSize(item);
    return { gridColumn: `${item.col + 1} / span ${w}`, gridRow: `${item.row + 1} / span ${h}` };
};

const sameTarget = (a: DropTarget | null, b: DropTarget | null) =>
    a === b || (!!a && !!b && a.id === b.id && a.page === b.page && a.col === b.col && a.row === b.row && a.ok === b.ok);

// --- Main Launcher ---

// 独立皮肤只在翻到组件页时挂载网格。主屏不用拉取组件数据或监听整理手势。
const Launcher: React.FC<{ staticPreview?: boolean }> = ({ staticPreview = false }) => {
  const { theme } = useOS();
  if(!isSpecialHome(theme.skin))return <GridLauncher staticPreview={staticPreview}/>;
  return <SpecialHomePages key={theme.skin} skin={theme.skin} staticPreview={staticPreview}
      board={back=><><WidgetHorizon/><GridLauncher staticPreview={false} onHome={back}/></>}
      home={covered=>{
          switch(theme.skin){
              case 'mobilegame':return <React.Suspense fallback={null}><MobileGameHome/></React.Suspense>;
              case 'tamagotchi':return <React.Suspense fallback={null}><TamagotchiHome/></React.Suspense>;
              case 'homely':return <React.Suspense fallback={<div className="h-full w-full bg-[#dce3d5]" role="status">正在回家…</div>}><HomelyHome covered={covered}/></React.Suspense>;
              case 'companion':return <React.Suspense fallback={<div className="h-full w-full bg-[#100d1c]"/>}><CompanionHome covered={covered}/></React.Suspense>;
          }
      }}
  />;
};

const GridLauncher: React.FC<{ staticPreview: boolean; onHome?:()=>void }> = ({ staticPreview,onHome }) => {
  const { openApp, openCustomApp, theme:systemTheme, customIcons, updateTheme:saveTheme, unreadMessages, addToast } = useOS();
  const board=!!onHome;
  const theme=useMemo(()=>board?homeWidgetTheme(systemTheme):systemTheme,[board,systemTheme]);
  const updateTheme=(patch:Partial<OSTheme>)=>saveTheme(board?homeWidgetPatch(systemTheme,patch):patch);
  const reducedBlur = useReducedBlur();
  const appearance = useMemo(() => iconAppearance(theme, reducedBlur),
      [theme.skin, theme.wallpaper, theme.contentColor, theme.preserveCustomIconOutlines, reducedBlur]);
  const orientation = useLauncherOrientation(staticPreview);

  const [layoutEditing, setLayoutEditing] = useState(false);
  // 整理模式里的组件库面板；正在设置的组件实例 id（整理模式之外，组件自己也可以要求打开，比如放了图的照片组件）
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [settingsId, setSettingsId] = useState<string | null>(null);
  // 组件盖满屏幕的面板 portal 到这个容器里（见 LauncherOverlayContext）
  const [overlayHost, setOverlayHost] = useState<HTMLDivElement | null>(null);
  const { requestConfirm, confirmDialog } = useConfirmDialog();
  // 加组件后要翻到的页：等新条目渲染出来再翻，否则那一页还不存在
  const pendingPageRef = useRef<number | null>(null);
  const layoutPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const layoutPointer = useRef<LayoutPointer | null>(null);
  const launcherRootRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const suppressLayoutClickUntil = useRef(0);
  const layoutEditTally = useRef(emptyLauncherEditTally());
  const layoutPageTurnTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const layoutPageTurnDirection = useRef<-1 | 0 | 1>(0);
  // 拖动途中别的条目让位的预演，只影响画面：落点判断和保存始终按工作布局算
  const [preview, setPreview] = useState<(DragPreview & { orientation: LauncherOrientation }) | null>(null);
  const previewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const dropTargetRef = useRef<DropTarget | null>(null);
  // 整理期间的工作布局：不随 theme 变化重置、不去空页，页号在整理过程中保持稳定
  const [workingLayout, setWorkingLayout] = useState<WorkingLayout | null>(null);
  const workingLayoutRef = useRef<WorkingLayout | null>(null);

  const [activePageIndex, setActivePageIndex] = useState(board ? 0 : _lastPageIndex);
  const activePageIndexRef = useRef(activePageIndex);
  const pageWidthRef = useRef(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Mouse Drag Logic refs
  const isDragging = useRef(false);
  const startX = useRef(0);
  const scrollLeftRef = useRef(0);
  const dragMoved = useRef(0);

  // 跟随 DevDebug 可用性：prod 用户在设置页连点 5 下解锁后，CharCreatorDev 立刻出现；
  // 点「关闭」/ 刷新（prod 自动失效）也立刻消失。useMemo deps 没列 devDebugVisible
  // 会让它锁在 mount 时的初值。
  const [devDebugVisible, setDevDebugVisible] = useState(() => !staticPreview && isDevDebugAvailable());
  useEffect(() => subscribeDevDebugAvailability(setDevDebugVisible), []);
  // 用户装的自定义 App，没停用的各占一格，条目 id 是 capp: 加包标识（docs/launcher-layout.md「自定义 App」）。
  // 列表是异步读出来的，读出来之前它们算「看不见的条目」，保存布局时原样带回。美化分享的静态预览不画本机装的 App。
  // iOS 包只运行过审的 App（docs/ios-package.md）：没过审的不画，格子原样留在布局里，导回网页版还在原位。
  // 组件页（board）上没有 App 图标，但能放 App 自带的组件，所以也读这份列表
  const { apps: installedCustomApps, loaded: customAppsLoaded } = useInstalledCustomApps(!staticPreview);
  const openableCustomApps = useMemo(() => installedCustomApps.filter(canOpenCustomApp), [installedCustomApps]);
  const customApps = useMemo(() => openableCustomApps
      .map(app => ({ config: { id: `${CUSTOM_APP_ENTRY_PREFIX}${app.id}` as AppID, name: app.name, icon: '', color: 'slate' } as AppConfig, icon: app.icon })),
      [openableCustomApps]);
  // 自定义 App 自带的组件（docs/custom-apps.md「桌面组件」）。已装的都进表：停用、这台设备上打不开的，
  // 桌面上已有的实例原位画占位，只是不进组件库。卸载了的不在表里，它的组件在卸载时已经清掉
  const appWidgetKinds = useMemo(
      () => customAppWidgetKinds(installedCustomApps.map(app => ({ ...app, openable: canOpenCustomApp(app) }))),
      [installedCustomApps]);
  // 恢复备份后每个 App 都先记成未审、没有指纹，要拉到名单重新核对才知道过没过审。iOS 桌面只画过审的，
  // 不在这里核对的话它们一个都不显示，用户也就没有入口去打开、触发核对
  const needsReviewCheck = !packageHas('unreviewedCustomApps') && installedCustomApps.some(app => !app.fingerprint);
  useEffect(() => {
    if (needsReviewCheck) void refreshCustomAppReview().catch(() => {});
  }, [needsReviewCheck]);
  const customAppIcons = useMemo(() => new Map(customApps.map(app => [app.config.id as string, app.icon])), [customApps]);
  const disabledApps = useDisabledApps();
  // 桌面上能出现的全部 App（网格加底栏）
  const allAppIdsWithDisabled = useMemo(() => board ? [] : [
      ...INSTALLED_APPS
          // 「捏脸·开发」这类开发用 App 仅在开发模式（右下角开发徽标可见或手动解锁时）显示
          .filter(app => !DEV_ONLY_APP_IDS.has(app.id) || devDebugVisible)
          .map(app => app.id as string),
      ...customApps.map(app => app.config.id as string),
  ], [board,devDebugVisible, customApps]);
  // 停用的内置应用不画，格子原样留在布局里，重新启用后优先回原位
  const allAppIds = useMemo(() => allAppIdsWithDisabled.filter(id => !disabledApps.has(id)), [allAppIdsWithDisabled, disabledApps]);
  // 底栏的存储值（可含这里看不见的 App）。整理期间以本地这份为准，退出后再跟主题对齐
  const [dockSaved, setDockSaved] = useState<readonly string[] | undefined>(() => theme.launcherDockOrder);
  useEffect(() => {
      if (!layoutEditing) setDockSaved(theme.launcherDockOrder);
  }, [layoutEditing, theme.launcherDockOrder]);
  const dockIds = useMemo(() => resolveDockApps(dockSaved, DOCK_APPS, allAppIds), [dockSaved, allAppIds]);
  const dockIdsRef = useRef(dockIds);
  dockIdsRef.current = dockIds;
  // 网格上的 App：不在底栏里的那些
  const gridAppIds = useMemo(() => allAppIds.filter(id => !dockIds.includes(id)), [allAppIds, dockIds]);
  const appById = useMemo(() => new Map([...INSTALLED_APPS, ...customApps.map(app => app.config)].map(app => [app.id as string, app])), [customApps]);

  const widgetKinds = useMemo(() => launcherWidgetKinds(theme, appWidgetKinds), [theme.launcherCustomWidgets, appWidgetKinds, disabledApps]); // eslint-disable-line react-hooks/exhaustive-deps
  // 当前看得见的网格条目。mergeLayoutForSave 用同一份判断哪些条目「这里看不见、要原样留在存储里」
  const availableIds = useMemo(
      () => [...availableLauncherWidgets(theme, appWidgetKinds), ...normalizeAppOrder(theme.launcherAppOrder, gridAppIds)],
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [theme.launcherMusicVisible, theme.launcherWidgets, theme.launcherRemovedWidgets, theme.launcherWidgetInstances, theme.launcherCustomWidgets, theme.launcherAppOrder, gridAppIds, appWidgetKinds],
  );
  const availableSet = useMemo(() => new Set(availableIds), [availableIds]);
  // 没存过布局时每次渲染实时推，不写回
  const resolvedLayout = useMemo(
      () => resolveLauncherLayout(theme, orientation, gridAppIds, appWidgetKinds).layout,
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [theme.launcherLayouts, theme.launcherAppOrder, theme.launcherPinwheelOrder, theme.launcherMusicVisible, theme.launcherWidgets, theme.launcherRemovedWidgets, theme.launcherWidgetInstances, theme.launcherCustomWidgets, orientation, gridAppIds, appWidgetKinds],
  );
  // 整理期间显示工作布局；被关掉的组件（音乐点了删除）当场从里面消失
  const editLayout = useMemo(() => {
      if (!layoutEditing || !workingLayout || workingLayout.orientation !== orientation) return null;
      return { items: workingLayout.layout.items.filter(item => availableSet.has(item.id)) };
  }, [layoutEditing, workingLayout, orientation, availableSet]);
  const shownPreview = layoutEditing && preview?.orientation === orientation ? preview : null;
  const displayLayout = shownPreview?.layout || editLayout || resolvedLayout;
  const contentPageCount = Math.max(1, layoutPageCount(displayLayout));
  // 整理期间末尾多一页空页，当作拖到新一页的落点
  const totalPages = contentPageCount + (layoutEditing ? 1 : 0);
  // Keep every snap point, but don't start image reads, timers and widget
  // queries five pages away. Editing and keyboard traversal need the full DOM.
  const [windowPages, setWindowPages] = useState(() =>
      !board && !staticPreview && !!window.matchMedia?.('(pointer: coarse)').matches);
  const visiblePage = Math.min(activePageIndex, totalPages - 1);
  const renderPage = (page: number) => !windowPages || layoutEditing || staticPreview || Math.abs(page - visiblePage) <= 1;
  const totalPagesRef = useRef(totalPages);
  totalPagesRef.current = totalPages;
  const pageItems = useMemo(() => {
      const pages: LauncherLayoutItem[][] = Array.from({ length: totalPages }, () => []);
      for (const item of displayLayout.items) pages[item.page]?.push(item);
      return pages;
  }, [displayLayout, totalPages]);
  // 自由贴纸叠在第 3 页（页号 2）上；页数不够时叠在最后一页
  const decorationPage = Math.min(2, contentPageCount - 1);

  const dockItems = useMemo(
      () => (shownPreview?.dock ?? dockIds.map((id, slot) => ({ id, slot })))
          .flatMap(({ id, slot }) => { const app = appById.get(id); return app ? [{ app, slot }] : []; }),
      [appById, dockIds, shownPreview],
  );

  useEffect(() => { activePageIndexRef.current = activePageIndex; }, [activePageIndex]);

  // Restore scroll position BEFORE paint to avoid visible flash/slide
  useLayoutEffect(() => {
      const el = scrollContainerRef.current;
      if (!el) return;
      let frame = 0;
      const alignPage = () => {
          if (!el.clientWidth || pageWidthRef.current === el.clientWidth) return;
          pageWidthRef.current = el.clientWidth;
          el.style.scrollBehavior = 'auto';
          el.scrollLeft = el.clientWidth * activePageIndexRef.current;
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(() => { el.style.scrollBehavior = 'smooth'; });
      };
      alignPage();
      const observer = new ResizeObserver(alignPage);
      observer.observe(el);
      return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** 瞬间跳到某一页（不播放平滑滚动）。 */
  const jumpToPage = useCallback((index: number) => {
      activePageIndexRef.current = index;
      if(!board)_lastPageIndex = index;
      setActivePageIndex(index);
      const el = scrollContainerRef.current;
      if (!el) return;
      // 容器上有行内 scroll-behavior: smooth，scrollTo({ behavior: 'auto' }) 仍会平滑滚动；临时改成 auto 才能瞬间到位
      el.style.scrollBehavior = 'auto';
      el.scrollLeft = el.clientWidth * index;
      requestAnimationFrame(() => { el.style.scrollBehavior = 'smooth'; });
  }, []);

  // 页数变少（换方向、关掉组件）时把当前页夹回范围内；整理完去空页由 finishLayoutEditing 自己换算页号
  useEffect(() => {
      const last = totalPages - 1;
      if (activePageIndexRef.current > last) jumpToPage(last);
  }, [totalPages, jumpToPage]);

  useLayoutEffect(() => {
      const page = pendingPageRef.current;
      if (page === null) return;
      pendingPageRef.current = null;
      jumpToPage(Math.min(page, totalPages - 1));
  });

  const handleScroll = () => {
      if (scrollContainerRef.current) {
          const width = scrollContainerRef.current.clientWidth;
          if (!width || width !== pageWidthRef.current) return;
          const scrollLeft = scrollContainerRef.current.scrollLeft;
          const index = Math.round(scrollLeft / width);
          if (index === activePageIndexRef.current) return;
          setActivePageIndex(index);
          activePageIndexRef.current = index;
          if(!board)_lastPageIndex = index; // Persist across remounts
      }
  };

  // --- Mouse Drag Handlers ---
  // 按下、拖动、点击先排除从 portal（日程全屏面板）冒上来的事件。松开和移出不排除：它们只给一次已经在翻页容器里
  // 开始的拖动收尾，排除了的话在面板上松开鼠标，这次拖动就停不下来。
  // 整理模式的 pointer 处理按 DOM 上的 [data-launcher-item] 找条目，面板不在任何条目里，不受影响。
  const handleMouseDown = (e: React.MouseEvent) => {
      if (isEventFromPortal(e)) return;
      if (!scrollContainerRef.current) return;
      // 整理中按在条目上是拖条目，按在空白处照样拖着翻页
      // 组件占格里露在卡面外的壁纸（.launcher-widget-slot 本身）算空白
      const target = e.target as HTMLElement;
      if (layoutEditing && !target.matches('.launcher-widget-slot') && target.closest('[data-launcher-item], [data-launcher-control]')) return;
      isDragging.current = true;
      dragMoved.current = 0;
      startX.current = e.clientX;
      scrollLeftRef.current = scrollContainerRef.current.scrollLeft;
      
      // Disable snap and smooth scroll for direct control
      scrollContainerRef.current.style.scrollBehavior = 'auto';
      scrollContainerRef.current.style.scrollSnapType = 'none';
      scrollContainerRef.current.style.cursor = 'grabbing';
  };

  const handleMouseMove = (e: React.MouseEvent) => {
      if (isEventFromPortal(e)) return;
      if (!isDragging.current || !scrollContainerRef.current) return;
      e.preventDefault();
      const walk = e.clientX - startX.current;
      scrollContainerRef.current.scrollLeft = scrollLeftRef.current - walk;
      dragMoved.current = Math.abs(walk);
  };

  const handleMouseUp = () => {
      if (!isDragging.current || !scrollContainerRef.current) return;
      isDragging.current = false;
      
      // Restore styles
      scrollContainerRef.current.style.scrollBehavior = 'smooth';
      scrollContainerRef.current.style.scrollSnapType = 'x mandatory';
      scrollContainerRef.current.style.cursor = 'grab';
  };

  const handleMouseLeave = () => {
      if (isDragging.current) handleMouseUp();
  };

  const handleClickCapture = (e: React.MouseEvent) => {
      if (isEventFromPortal(e)) return;
      if (dragMoved.current > 5 || Date.now() < suppressLayoutClickUntil.current) {
          e.stopPropagation();
          e.preventDefault();
      }
  };

  // --- 整理模式 ---

  /** 当前方向的工作布局（去掉了此刻不可用的条目）；还没有工作布局时用渲染出来的那份。 */
  const currentEditLayout = (): LauncherLayout => {
      const working = workingLayoutRef.current;
      if (!working || working.orientation !== orientation) return resolvedLayout;
      return { items: working.layout.items.filter(item => availableSet.has(item.id)) };
  };

  const setWorking = (next: WorkingLayout | null) => {
      workingLayoutRef.current = next;
      setWorkingLayout(next);
  };

  /**
   * 写当前方向的布局。看不见的条目由 mergeLayoutForSave 按存储原位放回去（docs/ios-package.md「数据往返无损」）。
   * extra：要和布局在同一次 updateTheme 里写的主题补丁（加组件时的实例表等），available 是写完之后的可用条目。
   * 分两次写会有「实例已经在主题里、布局里还没它」的中间态，归一化会先把它补到别处。
   */
  const saveLayout = (layout: LauncherLayout, { compact = false, extra = {}, available = availableIds }: { compact?: boolean; extra?: Partial<OSTheme>; available?: readonly string[] } = {}) => {
      const dockWithDisabled = resolveDockApps(dockSaved, DOCK_APPS, allAppIdsWithDisabled);
      const stored = disabledApps.size
          ? layoutBaseForSave(theme, orientation, allAppIdsWithDisabled.filter(id => !dockWithDisabled.includes(id)), appWidgetKinds)
          : theme.launcherLayouts?.[orientation];
      // compact：退出整理时去空页。要对「合并了看不见条目之后」的结果整体去，看不见的条目才会跟邻居一起前移
      const saved = compact
          ? finalizeLayoutForSave(layout, stored, available, orientation, widgetKinds)
          : mergeLayoutForSave(layout, stored, available, orientation, widgetKinds);
      const patch: Partial<OSTheme> = {
          ...extra,
          launcherLayouts: { ...(extra.launcherLayouts ?? theme.launcherLayouts), [orientation]: saved },
      };
      // 同网址的另一条版本通道共用这份数据，那边的旧代码只认图标顺序：竖屏保存时顺带写一份按阅读顺序排好的
      if (orientation === 'portrait') patch.launcherAppOrder = launcherOrderForSave(layoutAppOrder(layout), theme.launcherAppOrder);
      void updateTheme(patch);
  };

  /**
   * 恢复被移除过的默认组件（音乐、时钟这类）时的落点：回到它原来的格子，被占了就落在原来那一页第一个放得下的位置，
   * 再尽量换成用户点的尺寸，换不了保持原尺寸。原位优先取这次整理里的工作布局（刚删掉的还在里面），
   * 否则取存储布局按恢复后的主题归一化出来的位置。找不到原位、或原来那一页放不下时返回 null，按新组件处理。
   */
  const restoredPlacement = (base: LauncherLayout, id: string, size: WidgetSize, nextTheme: OSTheme): LauncherLayout | null => {
      const working = workingLayoutRef.current;
      const prior = (working?.orientation === orientation ? working.layout.items.find(item => item.id === id) : undefined)
          ?? resolveLauncherLayout(nextTheme, orientation, gridAppIds, appWidgetKinds).layout.items.find(item => item.id === id);
      if (!prior) return null;
      // 原页号不跳着开页
      const withPrior = { items: [...base.items, { ...prior, page: Math.min(prior.page, layoutPageCount(base)) }] };
      const placed = resizeLayoutItem(withPrior, id, itemSize(prior), orientation);
      if (!placed) return null;
      return resizeLayoutItem(placed, id, size, orientation) ?? placed;
  };

  /** 从组件库加一个组件：实例和布局一起保存，关掉组件库，翻到它落下的那一页。 */
  const addWidget = (kind: string, size: WidgetSize) => {
      const added = addWidgetPatch(theme, kind, undefined, appWidgetKinds);
      if (!added) return;
      const { id, patch } = added;
      const nextTheme = { ...theme, ...patch };
      const nextAvailable = [...availableLauncherWidgets(nextTheme, appWidgetKinds), ...normalizeAppOrder(theme.launcherAppOrder, gridAppIds)];
      const base = currentEditLayout();
      const layout = (isDefaultWidgetInstance(id) ? restoredPlacement(base, id, size, nextTheme) : null)
          ?? addLayoutItem(base, { id, ...size }, orientation, activePageIndexRef.current);
      const placed = layout.items.find(item => item.id === id);
      if (!placed) return;
      setWorking({ orientation, layout, dirty: true });
      saveLayout(layout, { extra: patch, available: nextAvailable });
      layoutEditTally.current.addedWidget = true;
      trackEvent('添加桌面组件', launcherWidgetAddAnalytics(kind, size));
      setGalleryOpen(false);
      pendingPageRef.current = placed.page;
  };

  /** 整理模式里的「删除」。带图片的实例先确认（图片一起移除）；其余单击直接移除，随时能从组件库加回。 */
  const removeWidget = async (id: string) => {
      if (themeRef.current.launcherWidgetInstances?.[id]?.config?.image) {
          const confirmed = await requestConfirm({
              title: '移除此组件？',
              message: '组件中的图片将一并移除。',
              confirmText: '移除',
          });
          if (!confirmed) return;
      }
      // 确认期间主题可能变过，按最新的主题算补丁
      const patch = removeWidgetPatch(themeRef.current, id, appWidgetKinds);
      if (!patch) return;
      setSettingsId(current => current === id ? null : current);
      void updateThemeRef.current(patch);
      layoutEditTally.current.removedWidget = true;
  };

  const resizeWidget = (id: string, size: WidgetSize) => {
      const next = resizeLayoutItem(currentEditLayout(), id, size, orientation);
      if (!next) {
          layoutEditTally.current.resizeBlocked = true;
          addToast('当前页面空间不足，无法使用此尺寸', 'info');
          return;
      }
      // 工作布局只在整理期间有；整理之外从设置面板换尺寸直接落盘
      if (layoutEditing) setWorking({ orientation, layout: next, dirty: true });
      saveLayout(next);
      layoutEditTally.current.resizedWidget = true;
  };

  // 进入整理模式（以及整理中换了方向）时，以眼前看到的布局作为工作布局
  useEffect(() => {
      if (!layoutEditing || workingLayoutRef.current?.orientation === orientation) return;
      setWorking({ orientation, layout: resolvedLayout, dirty: false });
  }, [layoutEditing, orientation]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateDropTarget = useCallback((next: DropTarget | null) => {
      if (sameTarget(dropTargetRef.current, next)) return;
      dropTargetRef.current = next;
      setDropTarget(next);
  }, []);

  /** 按指针位置算网格条目在当前页的落点；指针不在分页区里（比如落在底栏上）时没有落点。 */
  const gridTargetAt = (pointer: LayoutPointer, clientX: number, clientY: number): DropTarget | null => {
      const scroller = scrollContainerRef.current;
      if (!scroller) return null;
      const pagesRect = scroller.getBoundingClientRect();
      if (clientX < pagesRect.left || clientX > pagesRect.right || clientY < pagesRect.top || clientY > pagesRect.bottom) return null;
      const page = activePageIndexRef.current;
      const grid = scroller.children[page]?.querySelector<HTMLElement>('[data-launcher-grid]');
      if (!grid) return null;
      const rect = grid.getBoundingClientRect();
      const style = getComputedStyle(grid);
      const { cols, rows } = LAUNCHER_GRID[orientation];
      const base = currentEditLayout();
      const size = itemSize(base.items.find(item => item.id === pointer.key) || {});
      const cell = gridCellFromPoint(
          { x: clientX - (pointer.grabOffsetX || 0), y: clientY - (pointer.grabOffsetY || 0) },
          { left: rect.left, top: rect.top, width: rect.width, height: rect.height, cols, rows, colGap: parseFloat(style.columnGap) || 0, rowGap: parseFloat(style.rowGap) || 0 },
          size,
      );
      const target = { page, ...cell };
      const moved = pointer.kind === 'dock' ? null : moveLayoutItem(base, pointer.key, target, orientation);
      const outcome = pointer.kind === 'dock'
          ? moveAppFromDock(base, dockIdsRef.current, pointer.key, target, orientation)
          : moved && { layout: moved, dock: dockIdsRef.current };
      return { id: pointer.key, ...target, ...size, ok: !!outcome, outcome };
  };

  /** 松手放下网格条目（或从底栏拖出来的 App）：放得下就采用并保存；放不下就弹回原位、什么都不改。 */
  const dropGridItem = (target: DropTarget, fromDock: boolean): boolean => {
      const base = currentEditLayout();
      if (fromDock) return commitDockMove(moveAppFromDock(base, dockIdsRef.current, target.id, target, orientation));
      const source = base.items.find(item => item.id === target.id);
      if (!source || (source.page === target.page && source.col === target.col && source.row === target.row)) return false;
      const next = moveLayoutItem(base, target.id, target, orientation);
      if (!next) return false;
      setWorking({ orientation, layout: next, dirty: true });
      saveLayout(next);
      return true;
  };

  /** 底栏的保存值：这里看不见的 App（自定义 App 列表还没读出来、iOS 包里没有的）按存储原位放回去。 */
  const dockForSave = (visible: string[]): string[] => {
      const shown = new Set(allAppIds);
      const stored = Array.isArray(dockSaved) ? dockSaved.filter(id => typeof id === 'string') : DOCK_APPS;
      return keepHiddenEntries<string>(stored, visible, id => !shown.has(id));
  };

  const reorderDock = (next: string[]) => {
      const saved = dockForSave(next);
      setDockSaved(saved);
      void updateTheme({ launcherDockOrder: saved });
  };

  /** App 在底栏和网格之间换了位置：底栏和当前方向的布局在同一次 updateTheme 里写。 */
  const commitDockMove = (result: { layout: LauncherLayout; dock: string[] } | null): boolean => {
      if (!result) return false;
      const saved = dockForSave(result.dock);
      const nextGrid = allAppIds.filter(id => !result.dock.includes(id));
      const nextAvailable = [...availableLauncherWidgets(theme, appWidgetKinds), ...normalizeAppOrder(theme.launcherAppOrder, nextGrid)];
      setDockSaved(saved);
      setWorking({ orientation, layout: result.layout, dirty: true });
      saveLayout(result.layout, { extra: { launcherDockOrder: saved }, available: nextAvailable });
      return true;
  };

  /**
   * 指针在底栏上时的落点，指针不在底栏上返回 undefined，在底栏上但放不下、或就是原来的位置返回 null。
   * 按指针的横坐标算是第几个：底栏图标挪到那里；网格上的 App 在底栏没满时插进去，满了和那一个互换。
   */
  const dockDropAt = (pointer: LayoutPointer, clientX: number, clientY: number): { slot: number; outcome: DropOutcome; apply: () => void } | null | undefined => {
      const dock = dockRef.current;
      if (!dock) return undefined;
      const bounds = dock.getBoundingClientRect();
      if (clientX < bounds.left || clientX > bounds.right || clientY < bounds.top || clientY > bounds.bottom) return undefined;
      if (pointer.kind !== 'dock' && pointer.kind !== 'app') return null;
      const base = currentEditLayout();
      const dockList = dockIdsRef.current;
      const inserting = pointer.kind === 'app' && dockList.length < DOCK_CAPACITY;
      const centers = [...dock.children]
          .filter(el => (el as HTMLElement).style.position !== 'absolute')
          .map(el => { const rect = el.getBoundingClientRect(); return rect.left + rect.width / 2; })
          .sort((a, b) => a - b);
      // 眼前的底栏已经有手里这一项的位置，就取离指针最近的一格；还没有，就看插在第几个后面。
      // 两种算法在让位前后得到同一个结果，图标不会来回跳
      const slot = centers.length === dockList.length + (inserting ? 1 : 0)
          ? centers.reduce((best, center, i) => Math.abs(center - clientX) < Math.abs(centers[best] - clientX) ? i : best, 0)
          : centers.filter(center => center < clientX).length;
      if (pointer.kind === 'dock') {
          if (dockList[slot] === pointer.key) return null;
          const next = dockList.filter(id => id !== pointer.key);
          next.splice(slot, 0, pointer.key);
          return { slot, outcome: { layout: base, dock: next }, apply: () => reorderDock(next) };
      }
      const outcome = moveAppToDock(base, dockList, pointer.key, inserting ? { index: slot } : { swapWith: dockList[slot] });
      return outcome && { slot, outcome, apply: () => commitDockMove(outcome) };
  };

  const highlightDock = (on: boolean) => { dockRef.current?.classList.toggle('launcher-dock-drop', on); };

  const clearLayoutPressTimer = useCallback(() => {
      if (layoutPressTimer.current) clearTimeout(layoutPressTimer.current);
      layoutPressTimer.current = null;
  }, []);

  const clearLayoutPageTurn = useCallback(() => {
      if (layoutPageTurnTimer.current) clearTimeout(layoutPageTurnTimer.current);
      layoutPageTurnTimer.current = null;
      layoutPageTurnDirection.current = 0;
  }, []);

  const activateLayoutDrag = useCallback((pointer: LayoutPointer) => {
      if (pointer.ghost) return;
      const rect = pointer.element.getBoundingClientRect();
      pointer.grabOffsetX = pointer.x - rect.left;
      pointer.grabOffsetY = pointer.y - rect.top;
      // 组件面积大，放大得比图标少
      pointer.ghost = createDragGhost(pointer.element, rect, {
          grabX: pointer.grabOffsetX, grabY: pointer.grabOffsetY, scale: pointer.kind === 'widget' ? 1.04 : 1.12,
      });
  }, []);

  const findLayoutItem = (key: string) =>
      [...(launcherRootRef.current?.querySelectorAll<HTMLElement>('[data-launcher-item]') ?? [])].find(el => el.dataset.launcherItem === key);

  /**
   * 换布局之前记住当前页和底栏上各条目的位置，返回的函数在换完之后调用，让挪了位置的条目滑过去。
   * 还在同一页的直接移动真条目（组件里可能有 iframe，复制一份会重新加载）；
   * 换了页、进出底栏的会被页面和底栏的边界裁掉，用副本飞过去。
   */
  const trackDisplacedItems = () => {
      if (prefersReducedMotion()) return () => {};
      const page = scrollContainerRef.current?.children[activePageIndexRef.current];
      const grid = page?.querySelector<HTMLElement>('[data-launcher-grid]');
      const gridRect = grid?.getBoundingClientRect();
      const before = [grid, dockRef.current]
          .flatMap(area => [...(area?.querySelectorAll<HTMLElement>('[data-launcher-item]') ?? [])])
          // 隐藏着的是手里那一项，或者副本还在飞的：副本每帧重新找落点，会自己转向
          .filter(el => el.style.visibility !== 'hidden')
          .map(el => ({ el, key: el.dataset.launcherItem!, rect: el.getBoundingClientRect() }));
      // 换布局的渲染在下一帧之前完成，此时量到的就是新位置，而且还没画出来
      return () => requestAnimationFrame(() => before.forEach(({ el, key, rect }) => {
          const now = findLayoutItem(key);
          if (!now) return;
          if (now === el && grid?.contains(now)) {
              // 上一次滑动可能还没走完：停掉再量，从眼前的位置接着滑。按网格内的坐标比，页面正在滚动也不受影响
              now.getAnimations?.().forEach(animation => animation.cancel());
              const rectNow = now.getBoundingClientRect();
              const gridNow = grid.getBoundingClientRect();
              const x = (rect.left - gridRect!.left) - (rectNow.left - gridNow.left);
              const y = (rect.top - gridRect!.top) - (rectNow.top - gridNow.top);
              if (Math.hypot(x, y) >= 1) now.animate?.([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' });
              return;
          }
          const { x, y } = rectOffset(rect, now.getBoundingClientRect());
          if (Math.hypot(x, y) >= 1) createDragGhost(el, rect).settle(() => findLayoutItem(key));
      }));
  };

  const clearPreviewTimer = useCallback(() => {
      if (previewTimer.current) clearTimeout(previewTimer.current);
      previewTimer.current = null;
  }, []);

  /** 在同一个落点停够时间，就把松手后的样子先画出来；没有能放的落点时让别的条目回原位。 */
  const queuePreview = (pointer: LayoutPointer, key: string, outcome: DropOutcome | null) => {
      if (pointer.previewKey === key) return;
      pointer.previewKey = key;
      clearPreviewTimer();
      previewTimer.current = setTimeout(() => {
          const slide = trackDisplacedItems();
          const next = outcome && { orientation, ...dragPreview(currentEditLayout(), dockIdsRef.current, pointer.key, outcome) };
          flushSync(() => setPreview(next));
          slide();
      }, DROP_PREVIEW_DELAY_MS);
  };

  const queueLayoutPageTurn = useCallback((direction: -1 | 1) => {
      if (layoutPageTurnDirection.current === direction && layoutPageTurnTimer.current) return;
      clearLayoutPageTurn();
      layoutPageTurnDirection.current = direction;
      const turn = () => {
          const pointer = layoutPointer.current;
          const scroller = scrollContainerRef.current;
          if (!pointer?.active || !scroller || layoutPageTurnDirection.current !== direction) {
              clearLayoutPageTurn();
              return;
          }
          // 能翻到末尾那页空页
          const nextPage = Math.max(0, Math.min(totalPagesRef.current - 1, activePageIndexRef.current + direction));
          if (nextPage === activePageIndexRef.current) {
              clearLayoutPageTurn();
              return;
          }
          updateDropTarget(null);
          activePageIndexRef.current = nextPage;
          setActivePageIndex(nextPage);
          if(!board)_lastPageIndex = nextPage;
          scroller.scrollTo({ left: scroller.clientWidth * nextPage, behavior: 'smooth' });
          layoutPageTurnTimer.current = setTimeout(turn, 760);
      };
      layoutPageTurnTimer.current = setTimeout(turn, 560);
  }, [clearLayoutPageTurn, updateDropTarget]);

  useEffect(() => () => {
      clearLayoutPressTimer();
      clearLayoutPageTurn();
      clearPreviewTimer();
      layoutPointer.current?.ghost?.remove();
  }, [clearLayoutPageTurn, clearLayoutPressTimer, clearPreviewTimer]);

  // 整理模式里条目放开了横向滑动（划过去是翻页），拿起之后要把浏览器的滑动拦下来，否则拖着往左右走会变成翻页。
  // 只能靠一个非被动的 touchmove 监听：浏览器在手指按下那一刻就定好了能不能滑，CSS 改 touch-action 来不及。
  // 只在整理期间挂，平时桌面上的滑动不用等这个监听。
  useEffect(() => {
      const root = launcherRootRef.current;
      if (!layoutEditing || !root) return;
      const blockScrollWhileDragging = (e: TouchEvent) => {
          if (layoutPointer.current?.active && e.cancelable) e.preventDefault();
      };
      root.addEventListener('touchmove', blockScrollWhileDragging, { passive: false });
      return () => root.removeEventListener('touchmove', blockScrollWhileDragging);
  }, [layoutEditing]);

  /** 拿起一个条目开始拖。 */
  const pickUpLayoutItem = (pointer: LayoutPointer, root: HTMLElement) => {
      pointer.active = true;
      activateLayoutDrag(pointer);
      root.setPointerCapture(pointer.pointerId);
  };

  // forPick：「选择元素」带来的退出和重新进入。用户眼里还是同一次整理，不另计数，已经记下的改动也接着用
  const beginEditing = (forPick = false) => {
      setWorking({ orientation, layout: resolvedLayout, dirty: false });
      setLayoutEditing(true);
      if (forPick) return;
      layoutEditTally.current = emptyLauncherEditTally();
      trackEvent('进入桌面整理模式');
  };
  const openGallery = (forPick = false) => {
      if(!layoutEditing)beginEditing(forPick);
      setGalleryOpen(true);
      if (!forPick) trackEvent('打开桌面组件库');
  };
  // 「选择元素」从组件样式出发，选完回来重新进整理模式并打开组件库。要等自定义 App 的列表读出来：
  // 工作布局按当时看得见的条目取，早了的话它们不在里面，这次整理一保存位置就丢了
  const pickRound = usePickReopen(AppID.Launcher, () => !staticPreview && customAppsLoaded, () => openGallery(true), 'widgets');
  // 从公告来的「去整理桌面」：同样等自定义 App 的列表读出来再进整理模式
  const [editRequested, setEditRequested] = useState(false);
  useAppShortcut(staticPreview || board ? null : AppID.Launcher, intent => { if (intent.entryId === 'edit') setEditRequested(true); });
  useEffect(() => {
      if (!editRequested || !customAppsLoaded) return;
      setEditRequested(false);
      if (!layoutEditing) beginEditing();
  }, [editRequested, customAppsLoaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const handleLayoutPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      // 已经有一根手指在拖时忽略别的手指：覆盖掉 layoutPointer 会让前一个幽灵元素留在 body 上、原条目一直点不动
      if (layoutPointer.current?.active) return;
      if ((e.target as HTMLElement).closest('[data-launcher-control]')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const launcherRoot = e.currentTarget;
      const target = e.target as HTMLElement;
      // 卡面之外的留白也属于网格占位。点到占位本身，按壁纸空白处理。
      const item = target.matches('.launcher-widget-slot') ? null : target.closest<HTMLElement>('[data-launcher-item]');
      const enterLayoutEditing = () => {
          // 鼠标按住期间翻页拖动关掉了吸附和平滑滚动，这里按松开鼠标的收尾恢复，否则此后翻页不再吸附
          handleMouseUp();
          suppressLayoutClickUntil.current = Date.now() + 700;
          beginEditing();
      };
      if (!item) {
          // 翻页区里没有图标和组件的空白处，长按同样进入整理模式，只是手里不拖东西。
          // 只认翻页区：底栏、面板和弹窗里的长按不算。
          if (layoutEditing || !target.closest('.launcher-pages')) return;
          clearLayoutPressTimer();
          // 这条记录只为了沿用「手指一动就取消」的判断，从不进入拖动，element 用不上
          layoutPointer.current = { pointerId: e.pointerId, key: '', kind: 'empty', x: e.clientX, y: e.clientY, active: false, element: launcherRoot };
          layoutPressTimer.current = setTimeout(() => {
              if (layoutPointer.current?.pointerId !== e.pointerId || layoutPointer.current.kind !== 'empty') return;
              layoutPointer.current = null;
              enterLayoutEditing();
          }, 520);
          return;
      }
      const key = item.dataset.launcherItem;
      const kind = item.dataset.launcherKind;
      if (!key || !kind) return;
      clearLayoutPressTimer();
      const pointer: LayoutPointer = { pointerId: e.pointerId, key, kind, x: e.clientX, y: e.clientY, active: false, element: item, tappable: layoutEditing };
      layoutPointer.current = pointer;
      if (layoutEditing) {
          // 鼠标按下就拿起：翻页另有空白处拖动和触控板
          if (e.pointerType === 'mouse') {
              pickUpLayoutItem(pointer, launcherRoot);
              e.preventDefault();
              return;
          }
          // 手指要先按住一小会儿才拿起，按下就划走的算翻页（见 handleLayoutPointerMove）
          layoutPressTimer.current = setTimeout(() => {
              if (layoutPointer.current === pointer) pickUpLayoutItem(pointer, launcherRoot);
          }, EDIT_PICKUP_DELAY_MS);
          return;
      }
      layoutPressTimer.current = setTimeout(() => {
          if (layoutPointer.current !== pointer) return;
          pointer.exitAfterDrop = true;
          pickUpLayoutItem(pointer, launcherRoot);
          enterLayoutEditing();
      }, 520);
  };

  const handleLayoutPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      const pointer = layoutPointer.current;
      if (!pointer || pointer.pointerId !== e.pointerId) return;
      if (!pointer.active) {
          const dx = e.clientX - pointer.x;
          const dy = e.clientY - pointer.y;
          if (Math.hypot(dx, dy) <= 9) return;
          clearLayoutPressTimer();
          // 整理中竖屏往上下划：页面不会纵向滚动（矮窗口除外），没有歧义，直接拿起；往左右划交给浏览器翻页
          if (pointer.tappable && orientation === 'portrait' && !window.matchMedia?.(SHORT_WINDOW_QUERY).matches && Math.abs(dy) > Math.abs(dx)) {
              pickUpLayoutItem(pointer, e.currentTarget);
          } else {
              layoutPointer.current = null;
              return;
          }
      }
      e.preventDefault();
      if (!pointer.moved && Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) > 9) pointer.moved = true;
      pointer.ghost?.follow(e.clientX - pointer.x, e.clientY - pointer.y);
      pointer.lastX = e.clientX;
      pointer.lastY = e.clientY;
      const dockDrop = dockDropAt(pointer, e.clientX, e.clientY);
      if (dockDrop !== undefined) {
          clearLayoutPageTurn();
          updateDropTarget(null);
          highlightDock(!!dockDrop);
          queuePreview(pointer, dockDrop ? `dock:${dockDrop.slot}` : '', dockDrop && dockDrop.outcome);
          return;
      }
      highlightDock(false);
      // 底栏图标拖到网格上也按网格条目算落点，组件不进底栏
      const rootRect = e.currentTarget.getBoundingClientRect();
      if (e.clientX <= rootRect.left + 72) queueLayoutPageTurn(-1);
      else if (e.clientX >= rootRect.right - 72) queueLayoutPageTurn(1);
      else clearLayoutPageTurn();
      const target = gridTargetAt(pointer, e.clientX, e.clientY);
      updateDropTarget(target);
      queuePreview(pointer, target?.outcome ? `${target.page}:${target.col}:${target.row}` : '', target && target.outcome);
  };

  const finishLayoutPointer = (e?: React.PointerEvent<HTMLDivElement>) => {
      const pointer = layoutPointer.current;
      if (e && pointer && pointer.pointerId !== e.pointerId) return;
      clearLayoutPressTimer();
      clearLayoutPageTurn();
      clearPreviewTimer();
      if (pointer?.active) {
          suppressLayoutClickUntil.current = Date.now() + 500;
          highlightDock(false);
          const settleDisplaced = trackDisplacedItems();
          const tally = layoutEditTally.current;
          // 松手时按最后的指针位置重算一次：翻页动画期间网格还在移动，悬停时算的落点可能过时
          const dragged = !!pointer.moved && pointer.lastX !== undefined && pointer.lastY !== undefined;
          const dockDrop = dragged ? dockDropAt(pointer, pointer.lastX!, pointer.lastY!) : undefined;
          const target = dragged && dockDrop === undefined ? gridTargetAt(pointer, pointer.lastX!, pointer.lastY!) : null;
          const markOrientation = () => {
              if (orientation === 'landscape') tally.movedLandscape = true;
              else tally.movedPortrait = true;
          };
          if (dockDrop) {
              dockDrop.apply();
              if (pointer.kind === 'dock') tally.movedDock = true;
              else { tally.crossedDock = true; markOrientation(); }
          } else if (dockDrop === null) {
              // 底栏图标在底栏里松开、没落到别的图标上，就是放回原处
              if (pointer.kind === 'app') tally.blocked = true;
              else if (pointer.kind === 'widget') tally.outside = true;
          } else if (target?.ok) {
              if (dropGridItem(target, pointer.kind === 'dock')) {
                  if (pointer.kind === 'widget') tally.movedWidget = true;
                  else if (pointer.kind === 'dock') tally.crossedDock = true;
                  else tally.movedApp = true;
                  markOrientation();
              }
          } else if (dragged) {
              // 按住没动就松手不算弹回
              if (target) tally.blocked = true;
              else tally.outside = true;
          }
          // 放下了飞向新格子，没放下飞回原位
          pointer.ghost?.settle(() => findLayoutItem(pointer.key));
          settleDisplaced();
          // 和上面写的新布局同一次渲染：放下了画面不动，没放下的话让位的条目滑回去
          setPreview(null);
      }
      // 整理中在组件上轻点一下（没拖开）：打开它的设置。没有可设置项的组件点了不做事。
      // 手指没按到拿起就松开的也算；还没拿起时被浏览器接走去翻页（pointercancel）的不算
      if (pointer?.tappable && !pointer.moved && (pointer.active || e?.type === 'pointerup')
          && pointer.kind === 'widget' && isConfigurableWidget(widgetKindDef(widgetKinds, pointer.key), orientation, board)) {
          // 副本在最上层，会盖住设置面板
          pointer.ghost?.remove();
          setSettingsId(pointer.key);
      }
      updateDropTarget(null);
      layoutPointer.current = null;
      // 长按条目直接拖的，放下就退出整理；长按后没拖开就松手的留在整理模式里，和长按空白进入的一样点「完成」退出。
      // 退出留到下一次渲染之后：这次放下刚写的底栏和布局要先进 state，退出时的保存和底栏对齐才读得到
      if (pointer?.active && pointer.exitAfterDrop && pointer.moved) setAutoExitPending(true);
  };

  const finishLayoutEditing = (forPick = false) => {
      finishLayoutPointer();
      const working = workingLayoutRef.current;
      const visible = currentEditLayout();
      // 只有这次整理里真放下过才写：没动过的用户继续每次实时推，存储里不落任何东西
      if (working?.dirty && working.orientation === orientation) saveLayout(visible, { compact: true });
      // 只在退出整理时报（点「完成」，或长按条目直接拖、放下后自动退出）。没退出就离开桌面不另报：每次放下都已当场保存，没有丢掉的改动
      if (!forPick) trackEvent('完成桌面整理', launcherEditAnalytics(layoutEditTally.current, orientation));
      setWorking(null);
      setLayoutEditing(false);
      setGalleryOpen(false);
      setSettingsId(null);
      // 去空页后内容整体前移，当前页号按「之前有几个非空页」跟着前移
      jumpToPage(pageIndexAfterCompact(visible, activePageIndexRef.current));
  };

  const [autoExitPending, setAutoExitPending] = useState(false);
  useEffect(() => {
      if (!autoExitPending) return;
      setAutoExitPending(false);
      if (layoutEditing) finishLayoutEditing();
  }, [autoExitPending]); // eslint-disable-line react-hooks/exhaustive-deps

  const contentColor = theme.contentColor || '#ffffff';
  const { isNook: acnh, isPaperDesktop: paper } = appearance;
  // 已迁移 App 外壳已收回到可见 viewport 底边，dock 仅需自留视觉间距，无需再 + safe-bottom
  // （否则会比 home 条上方多让 34px，dock 看起来悬空）。
  const launcherBottomInset = '1.25rem';
  
  const totalUnread = Object.values(unreadMessages).reduce((a, b) => a + b, 0);

  // openApp / updateTheme 随 OSContext 每次渲染重建；经 ref 转一道得到稳定引用，网格条目的 memo 才挡得住
  const openAppRef = useRef(openApp);
  openAppRef.current = openApp;
  const updateThemeRef = useRef(updateTheme);
  updateThemeRef.current = updateTheme;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const removeWidgetRef = useRef(removeWidget);
  removeWidgetRef.current = removeWidget;
  const openCustomAppRef = useRef(openCustomApp);
  openCustomAppRef.current = openCustomApp;
  const stableOpenApp = useCallback((id: AppID) => {
      if (isCustomAppEntryId(id)) openCustomAppRef.current(id.slice(CUSTOM_APP_ENTRY_PREFIX.length));
      else openAppRef.current(id);
  }, []);
  const stableRemoveWidget = useCallback((id: string) => { void removeWidgetRef.current(id); }, []);

  // 正在设置的组件实例；它被移除或换了方向后找不到时面板自动关掉
  const settingsItem = settingsId ? displayLayout.items.find(item => item.id === settingsId) : undefined;
  const settingsDef = settingsItem ? widgetKindDef(widgetKinds, settingsItem.id) : undefined;
  const settingsOpen = !!settingsItem && !!settingsDef;

  /** 组件库预览要照桌面一格的真实大小排版：量当前页的网格（用布局尺寸，不受外层缩放影响）。 */
  const measureGalleryCell = () => {
      const grid = scrollContainerRef.current?.children[activePageIndexRef.current]?.querySelector<HTMLElement>('[data-launcher-grid]');
      if (!grid) return null;
      const style = getComputedStyle(grid);
      const cell = launcherCellMetrics({ width: grid.clientWidth, height: grid.clientHeight }, LAUNCHER_GRID[orientation], parseFloat(style.columnGap) || 0, parseFloat(style.rowGap) || 0);
      return cell && { ...cell, fill: board };
  };

  // Android 返回键、悬浮球「上一级」先关组件库和设置面板，不直接退出整理
  useLocalBackHandler(() => {
      if (settingsOpen) setSettingsId(null);
      else if (galleryOpen) setGalleryOpen(false);
      else return false;
      return true;
  }, 30, galleryOpen || settingsOpen);

  /** 设置面板改了一个实例的设置。选图要等一会儿，按那时最新的主题写；期间实例被移除了就不写，免得把它加回桌面。 */
  const updateWidgetConfig = useCallback((id: string, config: Record<string, string>) => {
      const current = themeRef.current;
      if (!isDefaultWidgetInstance(id) && !current.launcherWidgetInstances?.[id]) return;
      void updateThemeRef.current(setWidgetConfigPatch(current, id, config));
      layoutEditTally.current.configuredWidget = true;
  },[]);

  // 「显示大小」：特殊皮肤的组件页没有图标可对齐，本来就铺满，不给选
  const settingsFace = settingsItem && settingsDef && !board && itemSize(settingsItem).w > 1 && hasWidgetFaceOption(settingsDef)
      ? widgetFaceOf(theme.launcherWidgetInstances?.[settingsItem.id]?.config) : undefined;
  /** 当前桌面上能选「显示大小」的全部组件，横竖屏共用同一份设置，所以不分方向。 */
  const faceWidgetIds = (source: typeof theme) => availableLauncherWidgets(source, appWidgetKinds).filter(id => {
      const def = widgetKindDef(widgetKinds, id);
      return !!def && hasWidgetFaceOption(def);
  });
  const changeWidgetFace = (ids: (source: typeof theme) => readonly string[], face: WidgetFace) => {
      const current = themeRef.current;
      const patch = setWidgetFacePatch(current, ids(current), face);
      if (!patch) return;
      void updateThemeRef.current(patch);
      layoutEditTally.current.face = face;
  };

  useLocalBackHandler(()=>{
      if(layoutEditing)finishLayoutEditing();
      else onHome?.();
      return true;
  },15,board && !settingsOpen && !galleryOpen);

  const { portrait: portraitGrid, landscape: landscapeGrid } = LAUNCHER_GRID;

  return (
    <LauncherOverlayContext.Provider value={overlayHost}>
    <div
      ref={launcherRootRef}
      className={`launcher-desktop h-full w-full flex flex-col relative z-10 overflow-hidden font-sans select-none ${layoutEditing ? 'launcher-editing' : ''}`}
      // 横屏专用样式一律按这个属性写，不用 @media (orientation)：JS 选的网格和 CSS 永远一致
      data-launcher-orientation={orientation}
      onPointerDown={handleLayoutPointerDown}
      onPointerMove={handleLayoutPointerMove}
      onPointerUp={finishLayoutPointer}
      onPointerCancel={finishLayoutPointer}
      onContextMenu={(e) => {
          if ((e.target as HTMLElement).closest('[data-launcher-item]')) e.preventDefault();
      }}
    >
      <style>{`
        .launcher-pages { min-height: 0; }
        .launcher-page {
          padding-top: max(3rem, calc(var(--chrome-top, 24px) + 12px));
          padding-left: max(1.5rem, var(--safe-left, 0px));
          padding-right: max(1.5rem, var(--safe-right, 0px));
          padding-bottom: 1.5rem;
        }
        /* 整理模式的加号和「完成」占掉状态栏那一行（状态栏这时隐藏），网格不挪。
           只有状态栏收进安全区（紧凑、隐藏两档）时那一行不够高，才把网格往下让 */
        .launcher-editing .launcher-page {
          padding-top: max(3rem, calc(var(--chrome-top, 24px) + 12px), calc(var(--safe-top, 0px) + 2.25rem));
        }
        body:has(.launcher-editing) .sully-statusbar { visibility: hidden; }
        .launcher-edit-bar {
          top: var(--safe-top, 0px); height: 2.25rem;
          padding-left: max(0.75rem, var(--safe-left, 0px));
          padding-right: max(0.75rem, var(--safe-right, 0px));
          animation: launcher-edit-bar-in 200ms ease-out;
        }
        @keyframes launcher-edit-bar-in { from { opacity: 0; transform: scale(.9); } }
        /* 看得见的是 30px 高的胶囊，按钮本身留 44px 的点击范围 */
        .launcher-edit-button {
          min-width: 44px; height: 44px;
          display: flex; align-items: center; justify-content: center;
          touch-action: manipulation;
        }
        .launcher-edit-button > span {
          height: 30px; min-width: 30px; border-radius: 999px;
          display: flex; align-items: center; justify-content: center;
          background: rgba(255,253,248,.86); color: #3d352c;
          box-shadow: 0 2px 10px rgba(0,0,0,.14);
          font-size: 13px; font-weight: 600;
          transition: transform 120ms ease;
        }
        .launcher-edit-button:active > span { transform: scale(.92); }
        .launcher-page { container-type: inline-size; }
        .launcher-desktop[data-launcher-orientation="portrait"] .launcher-page {
          padding-left: max(1rem, var(--safe-left, 0px));
          padding-right: max(1rem, var(--safe-right, 0px));
        }
        .launcher-grid {
          position: relative;
          flex: none;
          width: 100%;
          height: 100%;
          display: grid;
          grid-template-columns: repeat(${portraitGrid.cols}, minmax(0, 1fr));
          grid-template-rows: repeat(${portraitGrid.rows}, minmax(0, 1fr));
          container-type: size;
          /* 列数、行数和间距放进变量，下面按它们算组件卡面和图标的位置 */
          --launcher-cols: ${portraitGrid.cols};
          --launcher-rows: ${portraitGrid.rows};
          --launcher-col-gap: 0.75rem;
          --launcher-row-gap: 0.375rem;
          column-gap: var(--launcher-col-gap);
          row-gap: var(--launcher-row-gap);
        }
        /* 六行正方格约为四列总宽的 1.5 倍。高屏让出少量页边留白，避免大卡之间累积整条空带。 */
        .launcher-desktop[data-launcher-orientation="portrait"] .launcher-grid {
          max-height: max(90%, calc(150cqw + 4rem));
          margin-block: auto;
        }
        @media ${SHORT_WINDOW_QUERY} {
          .launcher-desktop[data-launcher-orientation="portrait"] .launcher-page {
            overflow-y: auto;
            overscroll-behavior-y: contain;
          }
          .launcher-desktop[data-launcher-orientation="portrait"] .launcher-grid {
            grid-template-rows: repeat(${portraitGrid.rows}, minmax(6rem, 1fr));
            height: max(100%, calc(${portraitGrid.rows} * 6rem + ${portraitGrid.rows - 1} * var(--launcher-row-gap)));
            max-height: none;
          }
        }
        .launcher-desktop[data-launcher-orientation="landscape"] .launcher-page {
          overflow-y: auto;
          overscroll-behavior-y: contain;
        }
        .launcher-desktop[data-launcher-orientation="landscape"] .launcher-grid {
          grid-template-columns: repeat(${landscapeGrid.cols}, minmax(0, 1fr));
          grid-template-rows: repeat(${landscapeGrid.rows}, minmax(6rem, 1fr));
          height: max(100%, calc(${landscapeGrid.rows} * 6rem + ${landscapeGrid.rows - 1} * 0.5rem));
          max-width: 1100px;
          /* 大平板横屏时行距不再跟着屏幕长高，多出来的高度留在页边：每行最多比每列多 24px，2×2 才仍是正方形 */
          max-height: max(${landscapeGrid.rows} * 6rem + ${landscapeGrid.rows - 1} * 0.5rem, min(100cqw, 1100px) / 2 + 6rem);
          margin: auto;
          --launcher-cols: ${landscapeGrid.cols};
          --launcher-rows: ${landscapeGrid.rows};
          --launcher-col-gap: 1rem;
          --launcher-row-gap: 0.5rem;
        }
        /* 组件和图标怎么对齐，照 iOS（桌面布局文档「组件和图标对齐」）。每一行有一条「图标带」，高 --launcher-band：
           图标方块在带里垂直居中，组件从第一行的带顶画到最后一行的带底。手机行距小，带就是图标那么高，组件上下沿和图标齐平；
           平板行距宽（130px 起），带放高到连名字一起装下。左右两侧比图标多出来的宽度按「2×2 是正方形」取，各种宽度的组件都一样，
           所以上下排的组件左右沿也对得上。utils/launcherWidgetGallery.ts 的 widgetFaceBox 用同一个算法给预览定尺寸 */
        .launcher-cell, .launcher-drop-slot {
          --launcher-cell-w: calc((100cqw - (var(--launcher-cols) - 1) * var(--launcher-col-gap)) / var(--launcher-cols));
          --launcher-cell-h: calc((100cqh - (var(--launcher-rows) - 1) * var(--launcher-row-gap)) / var(--launcher-rows));
          /* 一行的高减一列的宽（都含间距） */
          --launcher-pitch-diff: calc(var(--launcher-cell-h) + var(--launcher-row-gap) - var(--launcher-cell-w) - var(--launcher-col-gap));
          --launcher-band: clamp(${APP_ICON_SIZE_REM.md}rem, (var(--launcher-cell-h) + var(--launcher-row-gap) - 130px) * 1000, min(var(--launcher-cell-h) + var(--launcher-row-gap) - 32px, max(98px, var(--launcher-cell-w) - var(--launcher-pitch-diff))));
          --launcher-band-w: clamp(${APP_ICON_SIZE_REM.md}rem, var(--launcher-band) + var(--launcher-pitch-diff), var(--launcher-cell-w));
        }
        .launcher-cell { position: relative; min-width: 0; min-height: 0; }
        .launcher-cell-app {
          display: flex; align-items: flex-start; justify-content: center;
          padding-top: calc((var(--launcher-band) - ${APP_ICON_SIZE_REM.md}rem) / 2);
        }
        .launcher-cell-app > * { max-width: 100%; }
        .launcher-widget-slot {
          container-type: size;
          min-width: 0; min-height: 0;
          padding: 0 calc((var(--launcher-cell-w) - var(--launcher-band-w)) / 2) calc(var(--launcher-cell-h) - var(--launcher-band));
        }
        /* 一格宽的组件取正方形：手机上就和图标一样大。
           属性值不加引号：美化分享的预览把这段样式转成静态 HTML，引号会被转义，带引号的选择器在那里不生效 */
        .launcher-widget-slot[data-widget-shape=narrow] { padding-inline: calc((var(--launcher-cell-w) - min(var(--launcher-cell-w), var(--launcher-band))) / 2); }
        /* 一行高的 2×1、4×1 在手机上画到图标名字的下沿，平板上带已经够高 */
        .launcher-widget-slot[data-widget-shape=low] { padding-bottom: calc(var(--launcher-cell-h) - min(var(--launcher-cell-h), max(var(--launcher-band), ${LOW_WIDGET_HEIGHT_REM}rem))); }
        .launcher-widget-face { position: relative; width: 100%; height: 100%; }
        /* 「显示大小」选了铺满格子：按所选宽高比取占格里放得下的最大尺寸，靠上居中 */
        .launcher-widget-slot[data-widget-shape=fill] {
          padding: 0; display: grid; place-items: start center;
          grid-template: minmax(0, 1fr) / minmax(0, 1fr);
        }
        .launcher-widget-slot[data-widget-shape=fill] .launcher-widget-face {
          width: min(100cqw, calc(100cqh * var(--launcher-widget-ratio)));
          height: min(100cqh, calc(100cqw / var(--launcher-widget-ratio)));
        }
        .launcher-widget-placeholder {
          width: 100%; height: 100%;
          display: flex; align-items: center; justify-content: center;
          border: 1.5px dashed currentColor; border-radius: 1.5rem;
          opacity: .45; font-size: 11px; letter-spacing: .2em;
        }
        .launcher-drop-slot { pointer-events: none; z-index: 15; }
        .launcher-drop-preview {
          border: 2px dashed currentColor; border-radius: 1.35rem;
          background: color-mix(in srgb, currentColor 14%, transparent);
        }
        .launcher-drop-preview.is-blocked {
          color: #e5484d;
          background: rgba(229,72,77,.12);
        }
        /* 删除角标：看得见的是 22px 的小圆点，按钮本身留 40px 的点击范围，压在组件右上角外沿 */
        .launcher-widget-remove {
          position: absolute; top: -10px; right: -10px; z-index: 30;
          width: 40px; height: 40px;
          display: flex; align-items: center; justify-content: center;
          touch-action: manipulation;
        }
        .launcher-widget-remove > span {
          width: 22px; height: 22px; border-radius: 999px;
          display: flex; align-items: center; justify-content: center;
          background: #fffdf8; color: #4b4136; box-shadow: 0 2px 8px #0003;
          font-size: 15px; font-weight: 600; line-height: 1;
        }
        /* 整理中划过条目是翻页：放开横向滑动，按住一下才拿起（见 EDIT_PICKUP_DELAY_MS）。
           竖屏页面不纵向滚动，上下划直接拿起；横屏页面能纵向滚动，两个方向都放开 */
        .launcher-edit-item {
          touch-action: pan-x;
          cursor: grab;
          will-change: transform;
        }
        .launcher-desktop[data-launcher-orientation="landscape"] .launcher-edit-item { touch-action: pan-x pan-y; }
        @media ${SHORT_WINDOW_QUERY} { .launcher-edit-item { touch-action: pan-x pan-y; } }
        /* 飞行中的副本（components/launcher/dragGhost.ts）。位移和缩放由 JS 逐帧写，这里只管阴影、名字和角标 */
        .launcher-drag-ghost { transition: filter 200ms ease, opacity 200ms ease; }
        .launcher-drag-ghost.is-lifted {
          opacity: .94;
          filter: drop-shadow(0 12px 14px rgba(75,65,54,.22));
        }
        .launcher-drag-ghost > button > span, .launcher-drag-ghost .launcher-widget-remove { transition: opacity 150ms ease; }
        .launcher-drag-ghost.is-flying > button > span, .launcher-drag-ghost.is-flying .launcher-widget-remove { opacity: 0; }
        .launcher-dock-drop {
          outline: 1.5px dashed rgba(75,65,54,.36);
          outline-offset: 4px;
        }
      `}</style>
      <LauncherWidgetCssStyle />

      {layoutEditing && (
          <div className="launcher-edit-bar absolute inset-x-0 z-50 flex items-center justify-between">
              <button type="button" data-launcher-control aria-label="添加组件" className="launcher-edit-button"
                  onClick={() => openGallery()}>
                  <span aria-hidden="true">
                      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M8 2.5v11M2.5 8h11" /></svg>
                  </span>
              </button>
              <button type="button" data-launcher-control className="launcher-edit-button" onClick={() => finishLayoutEditing()}>
                  <span className="px-3.5">完成</span>
              </button>
          </div>
      )}
      
      {/* Visual Elements (Decorative Background - Static, low-cost gradients instead of blur) */}
      {/* 动森模式跳过；底部暖色光斑仅用于纸张壁纸，避免给其他壁纸染色。 */}
      {/* 光斑故意探出边外，这一层必须自己裁掉，否则会给桌面撑出可横向滚动的 80px */}
      {!acnh && !board && (
      <div className="sully-launcher-glow absolute inset-0 pointer-events-none overflow-hidden">
          <div className="absolute -top-20 -right-20 w-80 h-80 rounded-full" style={{ background: paper ? 'radial-gradient(circle, rgba(255,255,255,0.22) 0%, transparent 68%)' : 'radial-gradient(circle, rgba(255,255,255,0.05) 0%, transparent 70%)' }}></div>
          {paper && <div className="absolute -bottom-20 -left-20 w-80 h-80 rounded-full" style={{ background: 'radial-gradient(circle, rgba(123,104,78,0.06) 0%, transparent 68%)' }}></div>}
      </div>
      )}

      {/* Scrollable Content Layer：每个直接子元素是一页（美化预览按 .launcher-pages > div 分页） */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        onKeyDownCapture={e => { if (windowPages && e.key === 'Tab') setWindowPages(false); }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        onClickCapture={handleClickCapture}
        className="launcher-pages flex-1 min-h-0 flex overflow-x-auto snap-x snap-mandatory no-scrollbar cursor-grab active:cursor-grabbing"
        style={{
            scrollBehavior: 'smooth',
            overscrollBehaviorX: 'contain',
            overscrollBehaviorY: 'none',
            touchAction: 'pan-x pan-y',
            willChange: 'scroll-position',
            contain: 'layout paint',
            transform: 'translateZ(0)',
            WebkitOverflowScrolling: 'touch',
        }}
      >
          {pageItems.map((items, pageIndex) => (
              <div
                key={pageIndex}
                className="launcher-page w-full flex-shrink-0 snap-center snap-always flex flex-col h-full"
                style={{ contentVisibility: 'auto', contain: 'layout paint', transform: 'translateZ(0)' }}
              >
                  <div className="launcher-grid" data-launcher-grid>
                      {renderPage(pageIndex) && items.map(item => {
                          const { w, h } = itemSize(item);
                          if (!isLauncherWidgetId(item.id)) {
                              return (
                                  <LauncherGridCell key={item.id} id={item.id} col={item.col} row={item.row} w={w} h={h}
                                      editing={layoutEditing} staticPreview={staticPreview} app={appById.get(item.id)}
                                      appearance={appearance} customIcon={customIcons[item.id]}
                                      customAppIcon={customAppIcons.get(item.id)} openApp={stableOpenApp} />
                              );
                          }
                          const def = widgetKindDef(widgetKinds, item.id);
                          return (
                              <LauncherGridCell
                                  key={item.id}
                                  id={item.id}
                                  col={item.col}
                                  row={item.row}
                                  w={w}
                                  h={h}
                                  editing={layoutEditing}
                                  staticPreview={staticPreview}
                                  openApp={stableOpenApp}
                                  widgetKind={widgetKindOf(item.id) ?? ''}
                                  widgetName={def?.name}
                                  config={theme.launcherWidgetInstances?.[item.id]?.config ?? EMPTY_WIDGET_CONFIG}
                                  removable={!!def && def.removable !== false}
                                  configurable={isConfigurableWidget(def, orientation, board)}
                                  onRemove={stableRemoveWidget}
                                  onSettings={setSettingsId}
                                  onConfigChange={updateWidgetConfig}
                              />
                          );
                      })}
                      {dropTarget?.page === pageIndex && (
                          <div
                              aria-hidden="true"
                              className={`launcher-drop-slot ${isLauncherWidgetId(dropTarget.id) ? 'launcher-widget-slot' : ''}`}
                              data-widget-shape={isLauncherWidgetId(dropTarget.id) ? widgetShape(widgetKindOf(dropTarget.id) ?? '', dropTarget.w, dropTarget.h, theme.launcherWidgetInstances?.[dropTarget.id]?.config) : undefined}
                              style={{ ...gridArea(dropTarget), color: contentColor, '--launcher-widget-ratio': dropTarget.w / dropTarget.h } as React.CSSProperties}
                          >
                              {/* 带上种类：特殊皮肤组件页上，自定义 App 组件的落点框要和它的本体一样让出名字那一行 */}
                              <div className={`launcher-drop-preview ${isLauncherWidgetId(dropTarget.id) ? 'launcher-widget-face' : 'w-full h-full'} ${dropTarget.ok ? '' : 'is-blocked'}`}
                                  data-widget-kind={widgetKindOf(dropTarget.id) ?? undefined} />
                          </div>
                      )}
                      {/* 自由贴纸：一层叠在内容上的装饰，不进网格模型（z-20 浮在组件之上） */}
                      {renderPage(pageIndex) && pageIndex === decorationPage && theme.desktopDecorations && theme.desktopDecorations.length > 0 && (
                        <div className="absolute inset-0 pointer-events-none overflow-hidden z-20">
                          {theme.desktopDecorations.filter(deco => deco.content).map(deco => (
                            <img
                              key={deco.id}
                              src={deco.content}
                              alt=""
                              loading="lazy"
                              className="sully-launcher-sticker absolute w-16 h-16 object-contain select-none"
                              style={{
                                left: `${deco.x}%`,
                                top: `${deco.y}%`,
                                transform: `translate(-50%, -50%) scale(${deco.scale}) rotate(${deco.rotation}deg)${deco.flip ? ' scaleX(-1)' : ''}`,
                                opacity: deco.opacity,
                                zIndex: deco.zIndex,
                                filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.15))',
                              }}
                            />
                          ))}
                        </div>
                      )}
                  </div>
              </div>
          ))}
      </div>

      {/* Page Indicators。横过来的手机一屏放不下四行，底栏上沿正是第二排图标，圆点改放在底栏右边、与底栏同高：
          那一行图标滚不到；屏幕底边正中留给 iPhone 的横条。10.5rem 是满员底栏的半宽，页数多时在剩下的宽度里换行 */}
      <div
          className={`sully-launcher-dots absolute left-0 w-full flex justify-center gap-1 pointer-events-none z-20 ${orientation === 'landscape' && !board
              ? 'short:left-[calc(50%+10.5rem)] short:right-[max(1.5rem,var(--safe-right,0px))] short:w-auto short:!bottom-[3.625rem] short:flex-wrap short:justify-end' : ''}`}
          style={board ? {display:totalPages>1?'flex':'none',bottom:'calc(var(--safe-bottom,0px) + 1rem)'} : {bottom:`calc(${launcherBottomInset} + 5.5rem)`}}
          aria-hidden="true"
      >
          {Array.from({ length: totalPages }).map((_, i) => (
              // 每个页码占固定 16px 槽位，只动画内部圆点。旧版直接动画 flex child 的宽度，
              // 快速划过多页时 WebKit 会一边改宽一边重算整行居中，几个过渡态就会挤成方块串。
              <div key={i} className="flex h-1.5 w-4 shrink-0 items-center justify-center">
                  <div
                    data-active={activePageIndex === i ? 'true' : undefined}
                    className={`sully-launcher-dot h-1.5 rounded-full transform-gpu transition-[width,opacity] duration-300 ${activePageIndex === i ? 'w-4 opacity-100' : 'w-1.5 opacity-40'}`}
                    style={{ backgroundColor: board?'var(--board-ink)':contentColor }}
                  />
              </div>
          ))}
      </div>

      {/* Floating Dock：不进网格模型，存在 launcherDockOrder；整理时 App 能在底栏和网格之间拖进拖出 */}
      {board ? (
          <nav className="special-board-tools" aria-label="组件页" data-launcher-control>
              <button type="button" onClick={()=>{if(layoutEditing)finishLayoutEditing();onHome?.();}}><CaretLeft weight="bold"/>主页</button>
              {layoutEditing ? <span>拖动排列 · 轻点设置</span> :
                  <button type="button" onClick={()=>beginEditing()}><PencilSimple/>整理</button>}
              <button type="button" aria-label="添加组件" onClick={() => openGallery()}><Plus size={20} weight="bold"/></button>
          </nav>
      ) : <div
           className="sully-dock-area mt-auto flex justify-center w-full px-4 relative z-30"
           style={{ paddingBottom: launcherBottomInset }}
      >
           <div
             ref={dockRef}
             data-launcher-dock
             className={`sully-dock rounded-[1.75rem] px-4 py-3 flex gap-3 sm:gap-6 items-center mx-auto max-w-full justify-between overflow-x-auto no-scrollbar transform-gpu ${acnh || paper ? '' : 'bg-white/30 border border-white/25 shadow-[0_8px_40px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.08)]'}`}
             style={{
               ...(acnh ? { background: 'transparent' } : paper ? {
                 background: 'rgba(224,221,215,0.42)',
                 border: '1px solid rgba(91,72,51,0.07)',
                 boxShadow: '0 6px 18px rgba(91,72,51,0.065)',
               } : undefined),
               // 底栏拖空了也保留一个图标高的空栏，整理时能把 App 拖回来
               ...(dockItems.length || (shownPreview?.gap ?? -1) >= 0 ? undefined : { minWidth: '12rem', minHeight: `${APP_ICON_SIZE_REM.md + 1.5}rem` }),
             }}
           >
               {dockItems.map(({ app, slot }) => (
                   <div key={app.id} data-launcher-item={app.id} data-launcher-kind="dock" className={`sully-dock-item relative ${layoutEditing ? 'launcher-edit-item' : ''}`}
                        style={shownPreview ? slot < 0 ? { position: 'absolute' } : { order: slot } : undefined}>
                        <AppIconView app={app} customIcon={customIcons[app.id]} customAppIcon={customAppIcons.get(app.id)} appearance={appearance}
                            inactive={layoutEditing || staticPreview} onClick={stableOpenApp} variant="dock" />
                        {app.id === 'chat' && <AppIconBadge count={totalUnread} />}
                   </div>
               ))}
               {shownPreview && shownPreview.gap >= 0 && (
                   <div aria-hidden="true" className="shrink-0" style={{ order: shownPreview.gap, width: `${APP_ICON_SIZE_REM.md}rem`, height: `${APP_ICON_SIZE_REM.md}rem` }} />
               )}
           </div>
      </div>}

      {/* 组件的全屏面板 portal 到这里：在翻页容器和格子外面，固定定位不会被裁掉 */}
      <div ref={setOverlayHost} />

      {/* 组件库和设置面板挂在翻页容器外面，不受点击抑制和拖动手势影响；data-launcher-control 防止按下时被当成拖动起手 */}
      {(layoutEditing || settingsOpen) && (
          <div data-launcher-control>
              {layoutEditing && (
                  <ElementPickOrigin.Provider key={`pick:${pickRound}`} value={{ appId: AppID.Launcher, place: 'widgets', close: () => finishLayoutEditing(true), onError: message => addToast(message, 'error') }}>
                      <WidgetGallery open={galleryOpen} kinds={widgetKinds} orientation={orientation} measureCell={measureGalleryCell} onAdd={addWidget} onClose={() => setGalleryOpen(false)} />
                  </ElementPickOrigin.Provider>
              )}
              {settingsOpen && (
                  <WidgetInstanceSheet
                      name={settingsDef.name}
                      sizes={widgetSizesFor(settingsDef, orientation)}
                      size={itemSize(settingsItem)}
                      fields={settingsDef.fields || []}
                      config={theme.launcherWidgetInstances?.[settingsItem.id]?.config ?? EMPTY_WIDGET_CONFIG}
                      removable={settingsDef.removable !== false}
                      face={settingsFace}
                      onFaceChange={face => changeWidgetFace(() => [settingsItem.id], face)}
                      onFaceApplyAll={settingsFace && setWidgetFacePatch(theme, faceWidgetIds(theme), settingsFace) ? () => {
                          changeWidgetFace(faceWidgetIds, settingsFace);
                          addToast('已应用到全部组件', 'success');
                      } : undefined}
                      onResize={size => resizeWidget(settingsItem.id, size)}
                      onConfigChange={config => updateWidgetConfig(settingsItem.id, config)}
                      onRemove={() => stableRemoveWidget(settingsItem.id)}
                      onClose={() => setSettingsId(null)}
                  />
              )}
          </div>
      )}
      {confirmDialog}

    </div>
    </LauncherOverlayContext.Provider>
  );
};

export default Launcher;
