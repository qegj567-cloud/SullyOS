/**
 * 桌面组件注册表：种类 kind → 渲染它的组件。种类的名字、尺寸等纯数据在 utils/launcherWidgetKinds.ts，两边的 kind 要一致。
 * 桌面格子（apps/Launcher.tsx 的 LauncherGridCell）按条目 id 里的 kind 从这里取组件。
 */
import React, { useMemo } from 'react';
import { useOS } from '../../context/OSContext';
import { launcherWidgetKinds, widgetKindDef } from '../../utils/launcherWidgetKinds';
import { useLauncherLook, type LauncherWidgetComponent, type LauncherWidgetProps } from './widgetTypes';
import { ClockWidget } from './builtin/ClockWidget';
import { CharacterCardWidget } from './builtin/CharacterCardWidget';
import { ScheduleWidget } from './builtin/ScheduleWidget';
import { MusicWidget } from './builtin/MusicWidget';
import { SquareImageWidget, decorImageWidget } from './builtin/ImageWidgets';
import { CalendarWidget } from './builtin/CalendarWidget';
import ChatShortcutWidget from './widgets/ChatShortcutWidget';
import ChatPreviewWidget from './widgets/ChatPreviewWidget';
import CharStatusWidget from './widgets/CharStatusWidget';
import BankMonthWidget from './widgets/BankMonthWidget';
import AnniversaryWidget from './widgets/AnniversaryWidget';
import TemplateWidget from './widgets/TemplateWidget';
import PhotoWidget from './widgets/PhotoWidget';

const LAUNCHER_WIDGET_COMPONENTS: Readonly<Record<string, LauncherWidgetComponent>> = {
    clock: ClockWidget,
    character: CharacterCardWidget,
    schedule: ScheduleWidget,
    music: MusicWidget,
    image: SquareImageWidget,
    imageTL: decorImageWidget('tl', true),
    imageTR: decorImageWidget('tr', true),
    imageWide: decorImageWidget('wide', false),
    calendar: CalendarWidget,
    chatShortcut: ChatShortcutWidget,
    chatPreview: ChatPreviewWidget,
    charStatus: CharStatusWidget,
    bankMonth: BankMonthWidget,
    anniversary: AnniversaryWidget,
    photo: PhotoWidget,
    // 新的内置组件在这里登记，写成 `kind: 组件`
};

/** 没有登记组件的种类：平时什么都不画，整理模式下画一个带组件名字的虚线占位，方便拖动和删除。 */
const MissingWidget = ({ id, editing }: LauncherWidgetProps) => {
    const { theme } = useOS();
    const { contentColor } = useLauncherLook();
    const kinds = useMemo(() => launcherWidgetKinds(theme), [theme.launcherCustomWidgets]); // eslint-disable-line react-hooks/exhaustive-deps
    if (!editing) return null;
    return <div className="launcher-widget-placeholder" style={{ color: contentColor }}>{widgetKindDef(kinds, id)?.name || '组件'}</div>;
};

/** 按种类取组件；没登记的种类返回占位组件。 */
export function launcherWidgetComponent(kind: string): LauncherWidgetComponent {
    if (Object.prototype.hasOwnProperty.call(LAUNCHER_WIDGET_COMPONENTS, kind)) return LAUNCHER_WIDGET_COMPONENTS[kind];
    if (kind.startsWith('custom:')) return TemplateWidget;
    return MissingWidget;
}
