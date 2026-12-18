/**
 * 桌面组件的统一接口。每种组件是一个接收 LauncherWidgetProps 的 React 组件，
 * 自己取自己要的数据，在 widgetRegistry 里按种类登记。种类的名字、可选尺寸等纯数据在 utils/launcherWidgetKinds.ts。
 */
import { isPaperWallpaper, useOS } from '../../context/OSContext';
import type { WidgetSize } from '../../utils/launcherWidgetKinds';
import { isSpecialHome } from '../../utils/homeWidgetPage';

export interface LauncherWidgetProps {
    /** 布局条目 id（`widget:<kind>` 或 `widget:<kind>#<后缀>`）。 */
    id: string;
    /** 当前占几格。同一种组件在不同尺寸下应给出各自合适的排版。 */
    size: WidgetSize;
    /** 这个实例的设置；没设置过是同一个空对象，引用稳定。 */
    config: Readonly<Record<string, string>>;
    /** 整理模式中：点击不打开 App、不触发操作。 */
    editing: boolean;
    /** 美化分享的静态预览：走 renderToStaticMarkup，不跑副作用，要同步渲染出像样的内容。 */
    staticPreview: boolean;
    /**
     * 打开这个实例的设置面板。整理模式里点组件由桌面统一处理，组件不用管；
     * 这个回调给「平时在桌面上点一下也该进设置」的组件用，比如放了图的照片组件。没有可设置项的实例不传。
     */
    onSettings?: () => void;
    /** 桌面决定实例所属的布局，并在异步选图结束时复核实例是否还在。 */
    onConfigChange?: (config: Record<string, string>) => void;
}

export type LauncherWidgetComponent = React.ComponentType<LauncherWidgetProps>;

/** 没有设置的实例共用的空设置。 */
export const EMPTY_WIDGET_CONFIG: Readonly<Record<string, string>> = Object.freeze({});

/** 桌面组件共用的外观判断：文字颜色、是不是动森皮肤、是不是纸感壁纸。 */
export function useLauncherLook() {
    const { theme } = useOS();
    const board = isSpecialHome(theme.skin);
    return {
        board,
        contentColor: board ? 'var(--board-ink)' : theme.contentColor || '#ffffff',
        acnh: theme.skin === 'animalcrossing',
        paper: !board && theme.skin !== 'animalcrossing' && isPaperWallpaper(theme.wallpaper),
    };
}
