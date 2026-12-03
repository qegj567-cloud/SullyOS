import React, { useRef } from 'react';
import Modal from '../os/Modal';
import TokenImg from '../os/TokenImg';
import { useOS } from '../../context/OSContext';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { usePhotoPicker } from './widgets/PhotoWidget';
import type { WidgetField, WidgetSize } from '../../utils/launcherWidgetKinds';
import { SparkRefreshFieldEditor } from './widgetFields/sparkRefresh';

type WidgetConfig = Readonly<Record<string, string>>;

/** 一个设置项的编辑器。onChange 交回整份新 config（setWidgetConfigPatch 是整份替换）。 */
interface FieldEditorProps {
    config: WidgetConfig;
    onChange: (config: Record<string, string>) => void;
}

/** 选项列表里的一行；avatar 不是 undefined 时左边带一个圆头像。 */
const PickOption = ({ label, active, onPick, avatar }: { label: string; active: boolean; onPick: () => void; avatar?: string }) => (
    <button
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

/** 指定角色：存在 config.charId；选「跟随当前角色」就去掉这个键。 */
const CharacterFieldEditor = ({ config, onChange }: FieldEditorProps) => {
    const { characters } = useOS();
    const selected = config.charId && characters.some(c => c.id === config.charId) ? config.charId : null;
    return (
        <div className="space-y-1.5">
            <PickOption label="跟随当前角色" active={!selected} onPick={() => {
                const { charId: _drop, ...rest } = config;
                onChange(rest);
            }} />
            {characters.map(c => <PickOption key={c.id} label={c.name} active={selected === c.id} onPick={() => onChange({ ...config, charId: c.id })} avatar={c.avatar || ''} />)}
        </div>
    );
};

/** 指定群聊：存在 config.groupId；选「第一个群」就去掉这个键。指定的群被删了，组件自动退回第一个群。 */
const GroupFieldEditor = ({ config, onChange }: FieldEditorProps) => {
    const { groups } = useOS();
    if (!groups.length) return <p className="px-1 text-sm text-[#8a7a66]">还没有群聊</p>;
    const selected = config.groupId && groups.some(g => g.id === config.groupId) ? config.groupId : null;
    return (
        <div className="space-y-1.5">
            <PickOption label="第一个群" active={!selected} onPick={() => {
                const { groupId: _drop, ...rest } = config;
                onChange(rest);
            }} />
            {groups.map(g => <PickOption key={g.id} label={g.name} active={selected === g.id} onPick={() => onChange({ ...config, groupId: g.id })} avatar={g.avatar || ''} />)}
        </div>
    );
};

/** 指定图片：存在 config.image（blobref 令牌）；移除就去掉这个键。 */
const ImageFieldEditor = ({ config, onChange }: FieldEditorProps) => {
    // 面板在 Modal 里，确认框要 portal 出去才不被裁住
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    // 选图、确认都要等一会儿，回来时按最新的 config 写
    const latest = useRef({ config, onChange });
    latest.current = { config, onChange };
    const picker = usePhotoPicker(token => latest.current.onChange({ ...latest.current.config, image: token }));
    const remove = async () => {
        const confirmed = await requestConfirm({
            title: '移除这张图片？',
            message: '照片组件会变回空白，之后可以重新选一张。',
            confirmText: '移除',
        });
        if (!confirmed) return;
        const { image: _drop, ...rest } = latest.current.config;
        latest.current.onChange(rest);
    };
    const button = 'flex-1 min-h-[44px] rounded-2xl text-sm font-bold active:scale-95 transition-transform';
    return (
        <div className="flex items-center gap-3">
            <span className="w-16 h-16 shrink-0 rounded-2xl overflow-hidden bg-[#f6f2ec] flex items-center justify-center">
                {config.image
                    ? <TokenImg value={config.image} alt="当前图片" className="w-full h-full object-cover" />
                    : <span className="text-[11px] text-[#8a7a66]">没有图</span>}
            </span>
            <button type="button" onClick={picker.open} className={`${button} bg-[#4b4136] text-white`}>选择图片</button>
            {config.image && (
                <button type="button" onClick={() => { void remove(); }} className={`${button} bg-[#fdeeee] text-[#a93232]`}>移除图片</button>
            )}
            {picker.input}
            {confirmDialog}
        </div>
    );
};

/** 每种设置项的编辑器。没有登记的设置项不显示。 */
const FIELD_EDITORS: Partial<Record<WidgetField, { label: string; Editor: React.ComponentType<FieldEditorProps> }>> = {
    character: { label: '角色', Editor: CharacterFieldEditor },
    group: { label: '群聊', Editor: GroupFieldEditor },
    image: { label: '图片', Editor: ImageFieldEditor },
    sparkRefresh: { label: '刷新方式', Editor: SparkRefreshFieldEditor },
};

/** 一个组件实例的设置面板：尺寸、设置项和移除。整理模式里点组件打开；放了图的照片组件平时点一下也打开。 */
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
