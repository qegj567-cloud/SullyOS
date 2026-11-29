import React, { useMemo } from 'react';
import Modal from '../os/Modal';
import { widgetSizesFor, type LauncherOrientation, type LauncherWidgetKind, type WidgetSize } from '../../utils/launcherWidgetKinds';

const GROUP_ORDER: LauncherWidgetKind['group'][] = ['基础', '聊天', '角色', '生活', '自制'];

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

    return (
        <Modal isOpen={open} title="添加组件" onClose={onClose}>
            <div className="space-y-5">
                {groups.map(({ group, entries }) => (
                    <section key={group}>
                        <h4 className="text-[11px] font-bold tracking-[0.2em] text-[#8a7a66] mb-2 px-1">{group}</h4>
                        <ul className="space-y-2">
                            {entries.map(({ def, sizes }) => (
                                <li key={def.kind} className="flex items-center justify-between gap-2 rounded-2xl bg-[#f6f2ec] pl-4 pr-1 py-0.5">
                                    <span className="text-sm font-semibold text-[#4b4136] truncate">{def.name}</span>
                                    <div className="flex flex-wrap justify-end">
                                        {sizes.map(size => (
                                            <button
                                                key={`${size.w}x${size.h}`}
                                                type="button"
                                                aria-label={`添加${def.name}，${size.w}×${size.h}`}
                                                onClick={() => onAdd(def.kind, size)}
                                                className="min-w-[44px] min-h-[44px] flex items-center justify-center active:scale-95 transition-transform"
                                            >
                                                <span className="px-2 py-1 rounded-lg bg-white text-[11px] font-bold text-[#4b4136] shadow-sm">{size.w}×{size.h}</span>
                                            </button>
                                        ))}
                                    </div>
                                </li>
                            ))}
                        </ul>
                    </section>
                ))}
            </div>
        </Modal>
    );
}
