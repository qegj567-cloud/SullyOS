import AnniversaryChoices from './AnniversaryChoices';
import React, { useState } from 'react';
import { CaretDown, Check } from '@phosphor-icons/react';
import type { Anniversary } from '../../types';
import { useOS } from '../../context/OSContext';
import { availableLauncherWidgets, setWidgetConfigPatch } from '../../utils/launcherLayout';
import { usePhotoPicker } from '../launcher/widgets/PhotoWidget';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import AnniversaryWidget from '../launcher/widgets/AnniversaryWidget';
import { trackDiaryEvent } from '../../utils/analytics';
import { homeWidgetPatch, homeWidgetTheme, isSpecialHome } from '../../utils/homeWidgetPage';

function CardAppearance({config,onSave}: {config:Readonly<Record<string,string>>; onSave:(config:Record<string,string>)=>Promise<void>}) {
    const {addToast} = useOS();
    const {requestConfirm,confirmDialog} = useConfirmDialog();
    async function patch(value:Record<string,string>) {
        try { await onSave({...config,...value}); }
        catch { addToast('小卡设置未能保存，请重试','error'); }
    }
    const picker = usePhotoPicker(image=>void patch({image}));
    const isClassic = config.style === 'classic';
    const showAvatars = config.showAvatars === '1';
    return <div className="tc-card-rows">
        <div className="tc-card-row">
            <span className="tc-card-row-label">卡片样式</span>
            <div className="tc-card-seg" role="group" aria-label="卡片样式">
                <button type="button" aria-pressed={!isClassic} onClick={() => void patch({style: 'paper'})}>纸笺</button>
                <button type="button" aria-pressed={isClassic} onClick={() => void patch({style: 'classic'})}>半透明</button>
            </div>
        </div>
        <div className="tc-card-row">
            <span className="tc-card-row-label">双人头像</span>
            <button type="button" role="switch" aria-checked={showAvatars} className="tc-switch"
                onClick={() => void patch({showAvatars: showAvatars ? '' : '1'})}>
                <span className="tc-switch-thumb" />
            </button>
        </div>
        <div className="tc-card-row">
            <span className="tc-card-row-label">小卡配图<small>{config.image ? '已单独配图' : '跟随纪念日'}</small></span>
            <div className="tc-card-photo-ops">
                {config.image && <button type="button" className="tc-card-remove" onClick={async()=>{if(await requestConfirm({title:'移除独立配图？',message:'小卡将跟随纪念日配图。',confirmText:'移除'})) await patch({image:''});}}>移除</button>}
                <button type="button" className="tc-card-pick" onClick={picker.open}>{config.image ? '换图' : '选图'}</button>
            </div>
            {picker.input}
        </div>
        {confirmDialog}
    </div>;
}

export default function ContractWidgetPage({ events }: { events: Anniversary[] }) {
    // 日程页只管理当前皮肤上的小卡。两个桌面可以有完全相同的实例 id。
    const { theme: stored, updateTheme, addToast } = useOS();
    const special = isSpecialHome(stored.skin);
    const theme = special ? homeWidgetTheme(stored) : stored;
    function saveCard(id:string, config:Record<string,string>) {
        const patch = setWidgetConfigPatch(theme, id, config);
        return updateTheme(special ? homeWidgetPatch(stored, patch) : patch);
    }
    const cards = availableLauncherWidgets(theme).filter(id => id.split('#')[0] === 'widget:anniversary');
    const [opened, setOpened] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    return <section className="tc-widget-page"><h2 className="tc-section">桌面上的纪念日</h2>
        {!cards.length && <p className="tc-empty">长按桌面进入整理模式，在组件库添加「纪念日」后，就能在这里选择要显示的日子。</p>}
        {cards.map((id,index) => {
            const config = theme.launcherWidgetInstances?.[id]?.config ?? {};
            const current = config.anniversaryId || '';
            const compact = theme.launcherLayouts?.portrait?.items?.find(item => item.id === id)?.h === 1;
            const list = 'tc-card-options-' + index;
            async function choose(value: string) {
                if (saving) return;
                const next = { ...config };
                if (value) next.anniversaryId = value; else delete next.anniversaryId;
                setSaving(true);
                try {
                    await saveCard(id,next);
                    setOpened(null);
                    trackDiaryEvent('选择纪念日小卡内容',{ mode:value ? 'pinned' : 'auto' });
                } catch { addToast('小卡设置未能保存，请再试一次','error'); }
                finally { setSaving(false); }
            }
            const boundEvent = current ? events.find(e => e.id === current) : undefined;
            return <div className="tc-widget-setting" key={id}>
                <div className="tc-widget-stage" data-classic={config.style === 'classic' && !config.image && !boundEvent?.coverImage}>
                    <div className="tc-widget-proof" data-compact={compact}><AnniversaryWidget id={id} size={{w:2,h:compact ? 1 : 2}} config={config} editing={false} staticPreview={false}
                        onSettings={() => setOpened(id)} /></div>
                </div>
                <CardAppearance config={config} onSave={value => saveCard(id, value)} />
                <div className="tc-picker">
                    <button className="tc-picker-toggle" aria-controls={list} aria-expanded={opened === id} disabled={saving} onClick={() => setOpened(opened === id ? null : id)}>
                        <span className="tc-picker-label">
                            <strong>第 {index + 1} 张小卡</strong>
                            <small>{!current ? '自动选择最近的纪念日' : boundEvent ? boundEvent.title : '原纪念日已删除'}</small>
                        </span>
                        <span className="tc-picker-action">{!current ? '自动选择' : boundEvent ? '更换纪念日' : '原纪念日已删除'} <CaretDown size={14} weight="bold" className={opened === id ? 'is-open' : ''} /></span>
                    </button>
                    {opened === id && <div id={list} role="group" aria-label="选择纪念日" className="tc-picker-list">
                        <button aria-pressed={!current} disabled={saving} onClick={()=>void choose('')}>自动选择最近的纪念日</button>
                        <AnniversaryChoices events={events}>{e => <button key={e.id} aria-pressed={current === e.id} disabled={saving} onClick={() => void choose(e.id)}>
                            <span>{e.title}</span>{current === e.id && <Check size={15} weight="bold" />}
                        </button>}</AnniversaryChoices>
                    </div>}
                </div>
            </div>;
        })}
    </section>;
}
