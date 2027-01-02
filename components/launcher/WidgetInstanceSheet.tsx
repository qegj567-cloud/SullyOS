import React, { useRef } from 'react';
import AnniversaryChoices from '../schedule/AnniversaryChoices';
import Modal, { MODAL_DANGER_BUTTON_CLASS } from '../os/Modal';
import TokenImg from '../os/TokenImg';
import { useOS } from '../../context/OSContext';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { usePhotoPicker } from './widgets/PhotoWidget';
import { WidgetSizeButton } from './WidgetSizeButton';
import { useWidgetAnniversaryList } from './widgetData';
import type { WidgetField, WidgetSize } from '../../utils/launcherWidgetKinds';
import type { WidgetFace } from '../../utils/launcherLayout';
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
    if (!groups.length) return <p className="px-1 text-sm text-[#8a7a66]">暂无群聊</p>;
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

const AnniversaryFieldEditor = ({ config, onChange }: FieldEditorProps) => {
    const events = useWidgetAnniversaryList(true);
    return <div className="space-y-1.5">
        <PickOption label="自动选择最近的纪念日" active={!config.anniversaryId} onPick={() => {
            const { anniversaryId: _drop, ...rest } = config;
            onChange(rest);
        }} />
        {events && config.anniversaryId && !events.some(a => a.id === config.anniversaryId)
            && <p className="px-1 text-sm text-[#685a49]">原纪念日已删除，请重新选择。</p>}
        <AnniversaryChoices events={events || []}>{a => <PickOption key={a.id} label={`${a.title} · ${a.date}`} active={config.anniversaryId === a.id}
            onPick={() => onChange({ ...config, anniversaryId: a.id })} />}</AnniversaryChoices>
    </div>;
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
            title: '移除此图片？',
            message: '移除此独立配图后，组件将恢复默认显示。',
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
                    : <span className="text-[11px] text-[#6b5d4d]">暂无图片</span>}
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

const CalendarScopeEditor = ({config, onChange}: FieldEditorProps) => {
    const {characters} = useOS();
    return <div className="space-y-1.5">{[{id:'',name:'全部日程与待办',avatar:undefined},
        {id:'__active__',name:'跟随当前聊天角色',avatar:undefined}, ...characters].map(c=>
        <PickOption key={c.id} label={c.name} avatar={c.avatar} active={(config.scope || '') === c.id}
            onPick={()=>onChange({...config,scope:c.id})} />)}</div>;
};

/** 每种设置项的编辑器。 */
const FIELD_EDITORS: Record<WidgetField, { label: string; Editor: React.ComponentType<FieldEditorProps> }> = {
    character: { label: '角色', Editor: CharacterFieldEditor },
    group: { label: '群聊', Editor: GroupFieldEditor },
    calendarScope: { label:'月历范围', Editor:CalendarScopeEditor },
    anniversaryStyle: { label:'卡片样式', Editor:({config,onChange})=><div className="space-y-1.5">
        <PickOption label="复古纸笺" active={config.style !== 'classic'} onPick={()=>onChange({...config,style:'paper'})} />
        <PickOption label="经典半透明" active={config.style === 'classic'} onPick={()=>onChange({...config,style:'classic'})} />
        <PickOption label="显示双人头像" active={config.showAvatars === '1'} onPick={()=>{
            const next = { ...config };
            if (config.showAvatars === '1') delete next.showAvatars; else next.showAvatars = '1';
            onChange(next);
        }} /></div> },
    anniversary: { label: '显示的纪念日', Editor: AnniversaryFieldEditor },
    image: { label: '图片', Editor: ImageFieldEditor },
    sparkRefresh: { label: '刷新方式', Editor: SparkRefreshFieldEditor },
};

/** 一个组件实例的设置面板：尺寸、设置项和移除。整理模式里点组件打开；放了图的照片组件平时点一下也打开。 */
export function WidgetInstanceSheet({ name, sizes, size, fields, config, removable, face, onFaceChange, onFaceApplyAll, onResize, onConfigChange, onRemove, onClose }: {
    name: string;
    /** 这个方向的可选尺寸 */
    sizes: WidgetSize[];
    /** 当前尺寸 */
    size: WidgetSize;
    fields: readonly WidgetField[];
    config: WidgetConfig;
    removable: boolean;
    /** 当前的「显示大小」；这个组件没得选时不传 */
    face?: WidgetFace;
    onFaceChange: (face: WidgetFace) => void;
    /** 把当前的「显示大小」用到桌面上的全部组件；已经都一样时不传 */
    onFaceApplyAll?: () => void;
    onResize: (size: WidgetSize) => void;
    onConfigChange: (config: Record<string, string>) => void;
    onRemove: () => void;
    onClose: () => void;
}) {
    const sectionTitle = 'text-[11px] font-bold tracking-[0.2em] text-[#6b5d4d] mb-2 px-1';
    return (
        <Modal
            isOpen
            title={name}
            onClose={onClose}
            footer={removable ? (
                <button type="button" aria-label={`删除${name}`} onClick={onRemove}
                    className={MODAL_DANGER_BUTTON_CLASS}>删除</button>
            ) : undefined}
        >
            <div className="space-y-5">
                {sizes.length > 1 && (
                    <section>
                        <h4 className={sectionTitle}>尺寸</h4>
                        <div className="flex flex-wrap gap-2">
                            {sizes.map(option => {
                                const active = option.w === size.w && option.h === size.h;
                                return (
                                    <WidgetSizeButton
                                        key={`${option.w}x${option.h}`}
                                        size={option}
                                        selected={active}
                                        label={`尺寸 ${option.w}×${option.h}`}
                                        onClick={() => { if (!active) onResize(option); }}
                                    />
                                );
                            })}
                        </div>
                    </section>
                )}
                {face && (
                    <section>
                        <h4 className={sectionTitle}>显示大小</h4>
                        <div className="space-y-1.5">
                            <PickOption label="对齐图标" active={face === 'align'} onPick={() => onFaceChange('align')} />
                            <PickOption label="铺满格子" active={face === 'fill'} onPick={() => onFaceChange('fill')} />
                        </div>
                        {onFaceApplyAll && (
                            <button type="button" onClick={onFaceApplyAll}
                                className="mt-1.5 w-full min-h-[44px] rounded-2xl text-sm font-semibold text-[#4b4136] underline underline-offset-4 decoration-[#4b4136]/30 active:scale-95 transition-transform">应用到全部组件</button>
                        )}
                    </section>
                )}
                {fields.map(field => {
                    const { label, Editor } = FIELD_EDITORS[field];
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
