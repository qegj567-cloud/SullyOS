import React from 'react';
import Modal from '../os/Modal';
import TokenImg from '../os/TokenImg';
import { useOS } from '../../context/OSContext';
import type { WidgetField, WidgetSize } from '../../utils/launcherWidgetKinds';

type WidgetConfig = Readonly<Record<string, string>>;

/** 一个设置项的编辑器。onChange 交回整份新 config（setWidgetConfigPatch 是整份替换）。 */
interface FieldEditorProps {
    config: WidgetConfig;
    onChange: (config: Record<string, string>) => void;
}

/** 指定角色：存在 config.charId；选「跟随当前角色」就去掉这个键。 */
const CharacterFieldEditor = ({ config, onChange }: FieldEditorProps) => {
    const { characters } = useOS();
    const selected = config.charId && characters.some(c => c.id === config.charId) ? config.charId : null;
    const option = (key: string, label: string, active: boolean, onPick: () => void, avatar?: string) => (
        <button
            key={key}
            type="button"
            aria-pressed={active}
            onClick={onPick}
            className={`w-full min-h-[44px] flex items-center gap-3 px-3 rounded-2xl text-left text-sm transition-colors ${active ? 'bg-[#4b4136] text-white font-semibold' : 'bg-[#f6f2ec] text-[#4b4136]'}`}
        >
            {avatar !== undefined && (
                <span className="w-8 h-8 shrink-0 rounded-full overflow-hidden bg-[#e3dbcf]">
                    <TokenImg value={avatar} alt="" className="w-full h-full object-cover" loading="lazy" />
                </span>
            )}
            <span className="truncate">{label}</span>
        </button>
    );
    return (
        <div className="space-y-1.5">
            {option('follow', '跟随当前角色', !selected, () => {
                const { charId: _drop, ...rest } = config;
                onChange(rest);
            })}
            {characters.map(c => option(c.id, c.name, selected === c.id, () => onChange({ ...config, charId: c.id }), c.avatar || ''))}
        </div>
    );
};

/** 每种设置项的编辑器。没有登记的设置项不显示。 */
const FIELD_EDITORS: Partial<Record<WidgetField, { label: string; Editor: React.ComponentType<FieldEditorProps> }>> = {
    character: { label: '角色', Editor: CharacterFieldEditor },
    // image（照片组件选图）在这里登记：image: { label: '图片', Editor: 选图编辑器 },
};

/** 整理模式里一个组件实例的设置面板：尺寸、设置项和移除。 */
export function WidgetInstanceSheet({ name, sizes, size, fields, config, removable, onResize, onConfigChange, onRemove, onClose }: {
    name: string;
    /** 这个方向的可选尺寸 */
    sizes: WidgetSize[];
    /** 当前尺寸 */
    size: WidgetSize;
    fields: readonly WidgetField[];
    config: WidgetConfig;
    removable: boolean;
    onResize: (size: WidgetSize) => void;
    onConfigChange: (config: Record<string, string>) => void;
    onRemove: () => void;
    onClose: () => void;
}) {
    const sectionTitle = 'text-[11px] font-bold tracking-[0.2em] text-[#8a7a66] mb-2 px-1';
    return (
        <Modal
            isOpen
            title={name}
            onClose={onClose}
            footer={<>
                {removable && (
                    <button type="button" aria-label={`删除${name}`} onClick={onRemove}
                        className="flex-1 min-h-[44px] py-3 rounded-2xl bg-[#fdeeee] text-[#a93232] font-bold active:scale-95 transition-transform">删除</button>
                )}
                <button type="button" aria-label="完成设置" onClick={onClose}
                    className="flex-1 min-h-[44px] py-3 rounded-2xl bg-slate-100 text-slate-600 font-bold active:scale-95 transition-transform">完成</button>
            </>}
        >
            <div className="space-y-5">
                {sizes.length > 1 && (
                    <section>
                        <h4 className={sectionTitle}>尺寸</h4>
                        <div className="flex flex-wrap gap-2">
                            {sizes.map(option => {
                                const active = option.w === size.w && option.h === size.h;
                                return (
                                    <button
                                        key={`${option.w}x${option.h}`}
                                        type="button"
                                        aria-pressed={active}
                                        aria-label={`尺寸 ${option.w}×${option.h}`}
                                        onClick={() => { if (!active) onResize(option); }}
                                        className={`min-w-[56px] min-h-[44px] px-3 rounded-2xl text-sm font-bold transition-colors ${active ? 'bg-[#4b4136] text-white' : 'bg-[#f6f2ec] text-[#4b4136]'}`}
                                    >{option.w}×{option.h}</button>
                                );
                            })}
                        </div>
                    </section>
                )}
                {fields.map(field => {
                    const entry = FIELD_EDITORS[field];
                    if (!entry) return null;
                    const { label, Editor } = entry;
                    return (
                        <section key={field}>
                            <h4 className={sectionTitle}>{label}</h4>
                            <Editor config={config} onChange={onConfigChange} />
                        </section>
                    );
                })}
            </div>
        </Modal>
    );
}
