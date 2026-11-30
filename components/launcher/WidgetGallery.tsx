import React, { useMemo, useState } from 'react';
import Modal from '../os/Modal';
import { CustomWidgetManager } from './CustomWidgetManager';
import { LauncherWidgetCssEditor } from './WidgetCustomCss';
import { WidgetSizeButton } from './WidgetSizeButton';
import { widgetSizesFor, type LauncherOrientation, type LauncherWidgetKind, type WidgetSize } from '../../utils/launcherWidgetKinds';

const GROUP_ORDER: LauncherWidgetKind['group'][] = ['基础', '聊天', '角色', '生活', '自制'];

/** 底部两个可展开的入口：自制模板的导入与管理、组件样式 CSS。 */
const EXTRA_PANELS = [
    { key: 'custom', label: '管理自制模板', Panel: CustomWidgetManager },
    { key: 'css', label: '组件样式', Panel: LauncherWidgetCssEditor },
] as const;

/** 整理模式里的组件库：按分组列出能加的组件，点某个尺寸就以这个尺寸加到桌面。 */
export function WidgetGallery({ open, kinds, orientation, onAdd, onClose }: {
    open: boolean;
    kinds: Readonly<Record<string, LauncherWidgetKind>>;
    orientation: LauncherOrientation;
    onAdd: (kind: string, size: WidgetSize) => void;
    onClose: () => void;
}) {
    const groups = useMemo(() => GROUP_ORDER.map(group => ({
        group,
        entries: Object.values(kinds)
            .filter(def => def.group === group && def.inGallery !== false)
            .map(def => ({ def, sizes: widgetSizesFor(def, orientation) }))
            .filter(entry => entry.sizes.length > 0),
    })).filter(({ entries }) => entries.length > 0), [kinds, orientation]);
    const [expanded, setExpanded] = useState<typeof EXTRA_PANELS[number]['key'] | null>(null);

    return (
        <Modal isOpen={open} title="添加组件" onClose={onClose}>
            <div className="space-y-5">
                {groups.map(({ group, entries }) => (
                    <section key={group}>
                        <h4 className="text-[11px] font-bold tracking-[0.2em] text-[#8a7a66] mb-2 px-1">{group}</h4>
                        <ul className="space-y-2">
                            {entries.map(({ def, sizes }) => (
                                <li key={def.kind} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#f6f2ec] p-2.5">
                                    <span className="min-w-0 max-w-full break-words text-sm font-semibold text-[#4b4136]">{def.name}</span>
                                    <div className="flex max-w-full flex-wrap gap-1">
                                        {sizes.map(size => (
                                            <WidgetSizeButton
                                                key={`${size.w}x${size.h}`}
                                                size={size}
                                                label={`添加${def.name}，${size.w}×${size.h}`}
                                                onClick={() => onAdd(def.kind, size)}
                                            />
                                        ))}
                                    </div>
                                </li>
                            ))}
                        </ul>
                    </section>
                ))}
                {EXTRA_PANELS.map(({ key, label, Panel }) => (
                    <section key={key}>
                        <button
                            type="button"
                            aria-expanded={expanded === key}
                            onClick={() => setExpanded(current => (current === key ? null : key))}
                            className="w-full min-h-[44px] flex items-center justify-between rounded-2xl bg-[#f6f2ec] px-4 text-sm font-semibold text-[#4b4136]"
                        >
                            {label}
                            <span aria-hidden="true" className={`text-[#8a7a66] transition-transform ${expanded === key ? 'rotate-90' : ''}`}>›</span>
                        </button>
                        {expanded === key && <div className="mt-3"><Panel /></div>}
                    </section>
                ))}
            </div>
        </Modal>
    );
}
