import { createContext } from 'react';

/**
 * 桌面根节点上的一个空容器，组件要盖满屏幕的面板（比如日程的全屏面板）用 portal 渲染进去。
 * 格子和翻页容器带 container-type / transform，固定定位的元素在里面会被裁掉或定位错。
 * 静态预览里没有这个容器（值为 null），组件不渲染面板。
 */
export const LauncherOverlayContext = createContext<HTMLElement | null>(null);
