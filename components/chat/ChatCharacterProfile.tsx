import ProfileEmotionList from './ProfileEmotionList';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { trackEvent } from '../../utils/analytics';
import React, { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import { CaretRight, LinkSimple, SlidersHorizontal, X } from '@phosphor-icons/react';
import type { CharacterProfile, DailySchedule } from '../../types';
import { characterRemark } from '../../utils/characterRemark';
import { isImageValue } from '../../utils/blobRef';
import { getLastInnerState, hasSavedInnerState, saveInnerState } from '../../utils/emotionState';
import { isScheduleFeatureOn } from '../../utils/scheduleFeature';
import { getCurrentScheduleSlotIndex } from '../../utils/scheduleTime';
import { resolveCharTimeZone, tzShortLabel } from '../../utils/timezone';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { useTickingNow } from '../../hooks/useTickingNow';
import { handleLocalBack } from '../../utils/localBackHandlers';
import BlobRefStyle from './BlobRefStyle';
import TokenImg from '../os/TokenImg';
import ScheduleTheaterButton from '../schedule/ScheduleTheaterButton';
import { tapArea } from './tapArea';
import './ChatCharacterProfile.css';

const CharacterEditor = lazy(() => import('../../apps/Character'));
const tabs = ['当前', '设定', '日程'] as const;
type ProfileTab = typeof tabs[number];

function ProfileBackHandler({back}: {back: () => void}) {
    useLocalBackHandler(() => { back(); return true; },30);
    return null;
}

function ProfileEmotion({ character, fallback, preview }: { character: CharacterProfile; fallback?: string; preview?: boolean }) {
    const [thought, setThought] = useState<string | null>(() => preview || !hasSavedInnerState(character.id) ? null : getLastInnerState(character.id));
    const [editing, setEditing] = useState(false), [draft, setDraft] = useState(''), [error, setError] = useState('');
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pressStart = useRef({ x: 0, y: 0 });
    const clearPress = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
    useEffect(() => clearPress, []);
    const currentThought = thought ?? fallback ?? '';
    const edit = () => { if (preview) return; setDraft(currentThought); setError(''); setEditing(true); };
    const save = (value: string) => { try { saveInnerState(character.id, value); setThought(value.trim()); setEditing(false); trackEvent(value.trim() ? '编辑角色心声' : '删除角色心声'); } catch { setError('保存失败，请检查本机存储后重试'); } };
    useLocalBackHandler(() => { setEditing(false); return true; }, 70, editing);
    useEffect(() => {
        const receive = (event: Event) => {
            const detail = (event as CustomEvent).detail;
            if (detail?.charId === character.id && typeof detail.innerState === 'string') setThought(detail.innerState);
        };
        window.addEventListener('emotion-innerstate-updated', receive);
        return () => window.removeEventListener('emotion-innerstate-updated', receive);
    }, [character.id]);
    return <>
        {confirmDialog}
        {(currentThought || thought !== null) && <section className="chat-profile-thought" aria-label="心声" onContextMenu={e => { if (!preview && !editing) { e.preventDefault(); edit(); } }}
            onPointerDown={e => { if (!preview && !editing && e.button === 0) { clearPress(); pressStart.current = { x: e.clientX, y: e.clientY }; timer.current = setTimeout(edit, 550); } }}
            onPointerUp={clearPress} onPointerCancel={clearPress} onPointerMove={e => { if (Math.hypot(e.clientX - pressStart.current.x, e.clientY - pressStart.current.y) > 8) clearPress(); }} onPointerLeave={clearPress}>
            <span className="chat-profile-caption">心声</span>
            {editing ? <div className="space-y-3 text-slate-800 bg-white rounded-xl p-3 [color-scheme:light] chat-profile-thought-editor">
                <textarea aria-label="编辑心声" className="w-full min-h-32 border rounded-lg p-2 text-base chat-profile-input" value={draft} onChange={e => setDraft(e.target.value)} />
                {error && <p role="alert" className="chat-profile-hint">{error}</p>}
                <div className="flex gap-4"><button type="button" className="chat-profile-save" onClick={async () => { if (draft.trim() || await requestConfirm({ title: '清空心声', message: '保存空白内容后，下次请求的当前心声为空。', confirmText: '清空', variant: 'danger' })) save(draft); }}>{tapArea('-ml-1 -mr-9 w-10 min-w-10')}保存</button><button type="button" className="chat-profile-cancel" onClick={() => setEditing(false)}>{tapArea('-ml-1 -mr-9 w-10 min-w-10')}取消</button><button type="button" className="chat-profile-delete" onClick={async () => { if (await requestConfirm({ title: '删除心声', message: '删除后，下次请求的当前心声为空，不会回退到旧心声。', confirmText: '删除', variant: 'danger' })) save(''); }}>{tapArea('-ml-1 -mr-9 w-10 min-w-10')}删除</button></div>
            </div> : <p className="chat-profile-thought-text" tabIndex={preview ? undefined : 0} onKeyDown={e => { if (e.key === 'Enter') edit(); }}>{currentThought || '暂无心声'}{!preview && <small className="block opacity-60 text-xs mt-2 chat-profile-hint">长按编辑或删除</small>}</p>}
        </section>}
        <ProfileEmotionList character={character} preview={preview} />
    </>;
}

type Props = {
    character: CharacterProfile;
    schedule: DailySchedule | null;
    initialTab?: ProfileTab;
    preview?: boolean;
    customCss?: string;
    onClose: () => void;
    // 下面三项群聊不传：日程设置、小剧场和对话校准都挂在私聊里，不传时对应按钮不显示。
    onSchedule?: () => void;
    onPlayTheater?: (index: number) => void;
    onMemory?: () => void;
};

export default function ChatCharacterProfile({ character, schedule, initialTab = '当前', preview = false, customCss = character.chatProfileAppearance?.customCss, onClose, onSchedule, onPlayTheater, onMemory }: Props) {
    const dialog = useRef<HTMLDialogElement>(null);
    const scroll = useRef<HTMLDivElement>(null);
    const tablist = useRef<HTMLDivElement>(null);
    const id = useId();
    const [tab, setTab] = useState<ProfileTab>(initialTab);
    const scheduleOn = isScheduleFeatureOn(character);
    const slots = scheduleOn && schedule?.charId === character.id ? schedule.slots : [];
    const now = useTickingNow();
    const current = preview ? 0 : getCurrentScheduleSlotIndex(slots, character, now);
    const timeZone = resolveCharTimeZone(character);

    const selectTab = (next: ProfileTab) => {
        if (next !== tab && next === '设定') trackEvent('查看角色名片栏目', { 栏目: '设定' });
        if (next !== tab && next === '日程') trackEvent('查看角色名片栏目', { 栏目: '日程' });
        setTab(next);
        tablist.current?.querySelector<HTMLButtonElement>(`[data-tab="${next}"]`)?.focus({ preventScroll: true });
    };
    useEffect(() => {
        const element = dialog.current;
        element?.showModal();
        return () => element?.close();
    }, []);
    useEffect(() => { if (scroll.current) scroll.current.scrollTop = 0; }, [tab]);

    return <dialog ref={dialog} open={preview || undefined} data-section={tab} className="chat-profile-dialog" aria-label={`${character.name}的角色名片`}
        onCancel={event => { event.preventDefault(); handleLocalBack(); }}
        onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
        {!preview && <ProfileBackHandler back={() => tab === '当前' ? onClose() : selectTab('当前')}/>}
        {customCss && !preview && <BlobRefStyle css={customCss}/>}
        <div className="chat-profile-sheet">
            <div className="chat-profile-sky" aria-hidden="true"><i /><i /><i /><i /></div>
            <div ref={tablist} className="chat-profile-tabs" role="tablist" aria-label="角色名片栏目" aria-orientation="vertical">
                {tabs.map((label, index) => <button type="button" role="tab" key={label} className="chat-profile-tab" data-tab={label} data-preview-scene={preview ? ['profile-current','profile-settings','profile-schedule'][index] : undefined}
                    id={`${id}-tab-${label}`} aria-controls={`${id}-panel`} aria-label={label} aria-selected={label === tab}
                    tabIndex={label === tab ? 0 : -1} onClick={() => selectTab(label)}
                    onKeyDown={event => {
                        const destinations: Record<string, number | undefined> = {
                            ArrowDown: (index + 1) % tabs.length, ArrowUp: (index + tabs.length - 1) % tabs.length,
                            Home: 0, End: tabs.length - 1,
                        };
                        const next = destinations[event.key];
                        if (next === undefined) return;
                        event.preventDefault();
                        selectTab(tabs[next]);
                    }}>
                    <span className="chat-profile-tab-label">{label}</span>
                </button>)}
            </div>
            <button type="button" className="chat-profile-close" aria-label="关闭角色名片" onClick={onClose}><X size={18} /></button>
            <div ref={scroll} id={`${id}-panel`} role="tabpanel" tabIndex={0} aria-labelledby={`${id}-tab-${tab}`} className="chat-profile-scroll">
                {tab === '当前' ? <div className="chat-profile-current">
                    <header className="chat-profile-identity">
                        <div className="chat-profile-portrait">
                            {isImageValue(character.avatar) || /\//.test(character.avatar || '')
                                ? <TokenImg value={character.avatar} alt={character.name} />
                                : <span aria-hidden="true">{character.avatar || character.name.slice(0, 1)}</span>}
                        </div>
                        <h2 className="chat-profile-name">{character.name}</h2>
                        <p className="chat-profile-remark"><span className="chat-profile-remark-label">备注</span>{characterRemark(character.description) || '未填写'}</p>
                        <span className="chat-profile-divider" aria-hidden="true">✦</span>
                    </header>
                    {scheduleOn && character.emotionConfig?.enabled && <ProfileEmotion preview={preview} key={character.id} character={character} fallback={slots[current]?.innerThought} />}
                </div> : <>
                    <header className="chat-profile-page-heading"><p className="chat-profile-page-name">{character.name}</p><h2 className="chat-profile-page-title">{tab === '设定' ? '角色设定' : '今日日程'}</h2></header>
                    {tab === '设定' ? <div className="chat-profile-editor">
                        {preview ? <details open><summary>核心指令</summary><textarea aria-label="核心指令" readOnly value="喜欢安静的书店，习惯在页边写下今天的见闻。" /></details> : <Suspense fallback={<p>正在打开角色设定…</p>}><CharacterEditor key={character.id} profileCharacterId={character.id} /></Suspense>}
                    </div> : <section className="chat-profile-schedule">
                        <div className="chat-profile-schedule-tools">
                            {timeZone && <span className="chat-profile-schedule-zone">{tzShortLabel(timeZone)}时间</span>}
                            {onSchedule && <button type="button" className="chat-profile-schedule-settings" onClick={onSchedule}><SlidersHorizontal size={15} />日程与情绪设置</button>}
                        </div>
                        {slots.length ? <ol>{slots.map((slot, i) => <li key={slot.startTime + '-' + i} className="chat-profile-schedule-item" aria-current={i === current ? 'time' : undefined}>
                            <time className="chat-profile-schedule-time">{slot.startTime}</time><div><h3 className="chat-profile-schedule-title">{slot.emoji && <span aria-hidden="true">{slot.emoji} </span>}{slot.activity}{i === current && <small className="chat-profile-schedule-badge">当前</small>}</h3>
                                {slot.location && <p className="chat-profile-schedule-location">{slot.location}</p>}{slot.description && <p className="chat-profile-schedule-desc">{slot.description}</p>}
                            </div>
                            {onPlayTheater && <ScheduleTheaterButton className="chat-profile-schedule-theater" slot={slot} future={i > current} onPlay={() => onPlayTheater(i)} />}
                        </li>)}</ol> : <p className="chat-profile-empty">{scheduleOn ? '今日暂无日程。' : '日程未开启。'}</p>}
                    </section>}
                </>}
            </div>
            {tab === '设定' && onMemory && <button type="button" className="chat-profile-memory" onClick={onMemory}><LinkSimple size={15} />对话校准<CaretRight size={12} /></button>}
        </div>
    </dialog>;
}
