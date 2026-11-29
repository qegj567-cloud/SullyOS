import { createContext } from 'react';

/**
 * 桌面根节点上的一个空容器，组件要盖满屏幕的面板（比如日程的全屏面板）用 portal 渲染进去。
 * 格子和翻页容器带 container-type / transform，固定定位的元素在里面会被裁掉或定位错。
 * 静态预览里没有这个容器（值为 null），组件不渲染面板。
 */
export const LauncherOverlayContext = createContext<HTMLElement | null>(null);

/**
 * 事件是不是从 portal 里冒上来的。React 的事件按组件树冒泡，渲染进这个容器的面板在组件树里仍在翻页容器下面，
 * 面板里的鼠标事件也会冒到翻页容器的处理函数上；DOM 上不在 currentTarget 里面的就是这种，翻页手势要忽略它们，
 * 否则在面板里横向拖鼠标会带着后面的桌面翻页、点击也可能被当成拖动吞掉。
 */
export const isEventFromPortal = (event: { target: EventTarget; currentTarget: EventTarget }): boolean =>
    !(event.currentTarget as Node).contains(event.target as Node);
