import React, { useState } from 'react';
import type { Anniversary, CharacterGroup, CharacterProfile, Task } from '../../types';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL } from '../character/CharacterGroupFilter';
import { pactLabels, pactCharId, resolveTaskPactKind } from '../../utils/timeContract';
import { usePhotoPicker } from '../launcher/widgets/PhotoWidget';
import TokenImg from '../os/TokenImg';
import Modal from '../os/Modal';
import { deviceContractTimeZone, nextContractDate, previewContractAppointment } from '../../utils/contractAppointments';
import { parseLocalDateKey } from '../../utils/localDate';
import { tzShortLabel } from '../../utils/timezone';

export type ContractEntry = { type: 'task'; record?: Task; initialPact?: keyof typeof pactLabels } | { type: 'anniversary'; record?: Anniversary };
export type SavedEntry = { type: 'task'; record: Task } | { type: 'anniversary'; record: Anniversary };
export const anniversaryKinds = { once: '只记这一次', annual: '每年这一天', elapsed: '从这天开始数' } as const;
type AnniversaryKind = keyof typeof anniversaryKinds;

interface Props {
    entry: ContractEntry;
    characters: CharacterProfile[];
    groups: CharacterGroup[];
    activeCharacterId?: string | null;
    today: string;
    dark?: boolean;
    onSave: (entry: SavedEntry, onError: (message: string) => void) => Promise<boolean>;
    onClose: () => void;
}

export default function ContractEditor({ entry, characters, groups, activeCharacterId, today, dark, onSave, onClose }: Props) {
    const task = entry.type === 'task' ? entry.record : undefined;
    const anniversary = entry.type === 'anniversary' ? entry.record : undefined;
    const isTask = entry.type === 'task';
    const noun = isTask ? '约定' : '纪念日';
    const [title, setTitle] = useState(entry.record?.title ?? '');
    const [kind, setKind] = useState<AnniversaryKind>(anniversary?.kind ?? 'once');
    const [date, setDate] = useState((task?.deadline ?? anniversary?.date ?? '').slice(0, 10));
    const [annualYear, setAnnualYear] = useState(anniversary?.kind === 'annual' && anniversary.date.slice(0, 4) !== '2000' ? anniversary.date.slice(0, 4) : '');
    const [role, setRole] = useState((task && pactCharId(task)) ?? anniversary?.charId ?? activeCharacterId ?? '');
    const [group, setGroup] = useState(GROUP_FILTER_ALL);
    const existing = entry.record?.appointment ?? task?.proposedAppointment;
    const [pact, setPact] = useState<keyof typeof pactLabels>(() => task ? resolveTaskPactKind(task) as keyof typeof pactLabels : entry.type === 'task' ? entry.initialPact || 'goal' : 'goal');
    const [count, setCount] = useState(String(task?.targetCount ?? 7));
    const [note, setNote] = useState(task?.capsuleNote || '');
    const sealed = task?.pactKind === 'capsule' && !!task.capsuleNote;
    const [coverImage, setCoverImage] = useState(anniversary?.coverImage || '');
    const picker = usePhotoPicker(setCoverImage);
    const [booked, setWithAppointment] = useState(!!existing);
    const withAppointment = isTask ? pact === 'appointment' : booked;
    const [partner, setPartner] = useState(existing?.charId ?? role);
    const [time, setTime] = useState(existing?.time ?? '');
    const [activity, setActivity] = useState(existing?.activity ?? '');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const zone = existing?.timeZone || deviceContractTimeZone();
    const appointment = withAppointment ? { charId: isTask ? role : partner, time, activity: activity.trim(), timeZone: zone } : undefined;
    const annual = !isTask && kind === 'annual';
    const partnerProfile = characters.find(c => c.id === (isTask ? role : partner));
    const month = Number(date.slice(5, 7));
    const day = Number(date.slice(8, 10));
    const storedDate = annual && date ? (annualYear.trim() || '2000') + date.slice(4) : date;
    function annualDate(m: number, d: number) {
        const mmdd = String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
        return '2000-' + mmdd;
    }
    const previewDate = annual && appointment && parseLocalDateKey(storedDate)
        ? nextContractDate({ id: '', title, charId: role, date: storedDate, kind, appointment }) : storedDate;
    const preview = appointment && partnerProfile && time && previewDate
        ? previewContractAppointment(previewDate, appointment, partnerProfile) : null;
    const options = filterCharactersByGroup(characters, groups, group);
    const selected = characters.find(c => c.id === role);
    const visibleRoles = selected && !options.includes(selected) ? [selected, ...options] : options;

    const save = async () => {
        if (busy || picker.reading) return;
        if (!title.trim()) { setError('请填写名称'); return; }
        if (!selected && (isTask || !anniversary || role)) { setError('请选择关联角色'); return; }
        if (isTask && pact === 'habit' && (!Number.isSafeInteger(Number(count)) || Number(count) < Math.max(1, task?.checkInDates?.length || 0))) {
            setError('目标次数须为正整数，且至少覆盖已有打卡'); return;
        }
        if (isTask && pact === 'capsule' && (!note.trim() || (!sealed && date <= today))) {
            setError('请填写未来的解锁日期和胶囊正文'); return;
        }
        if ((!isTask || withAppointment || date) && !parseLocalDateKey(storedDate)) { setError('请选择有效日期'); return; }
        if (withAppointment && (!partnerProfile || !time || !appointment?.activity)) {
            setError('请补全约定角色、时间和活动'); return;
        }
        if (withAppointment && !preview) { setError('这个当地时间无效，请调整约定时间'); return; }
        setError('');
        setBusy(true);
        try {
            const now = Date.now();
            if (isTask) {
                const record: Task = {
                    ...(task ?? { id: crypto.randomUUID(), createdBy: 'user' as const, tone: 'gentle', isCompleted: false, createdAt: now }),
                    title: title.trim(), supervisorId: role, pactKind: pact, proposedAppointment: undefined,
                    targetCount: pact === 'habit' ? Number(count) : undefined,
                    checkInDates: pact === 'habit' ? task?.checkInDates || [] : undefined,
                    capsuleNote: pact === 'capsule' ? note.trim() : undefined,
                    deadline: date && date === task?.deadline?.slice(0, 10) ? task.deadline : date || undefined, appointment,
                };
                if (pact === 'habit' && !record.isCompleted && (record.checkInDates?.length || 0) >= Number(count)) {
                    record.isCompleted = true; record.completedAt = now;
                }
                if (await onSave({ type: 'task', record }, setError)) onClose();
            } else {
                const record: Anniversary = {
                    ...(anniversary ?? { id: crypto.randomUUID() }), title: title.trim(), date: storedDate, kind, charId: role, appointment, coverImage: coverImage || undefined,
                    ...(appointment && { proposedAppointment: undefined }),
                };
                if (await onSave({ type: 'anniversary', record }, setError)) onClose();
            }
        } finally { setBusy(false); }
    };

    return <Modal isOpen title={(entry.record ? '编辑' : '新建') + noun} onClose={() => { if (!busy) onClose(); }}
        className="tc-modal" footer={<>
            <button disabled={busy} onClick={onClose} className="tc-cancel">取消</button>
            <button disabled={busy || picker.reading} onClick={save} className="tc-save">{busy ? '保存中…' : '保存' + noun}</button>
        </>}>
        <div className="tc-fields">
            <label>名称<input autoFocus aria-label={noun + '名称'} value={title} onChange={e => setTitle(e.target.value)}
                placeholder={isTask ? '例如，读完这本书' : '例如，第一次见面'} /></label>
            {isTask && <fieldset className="tc-kind"><legend>约定类型</legend>
                {(Object.keys(pactLabels) as (keyof typeof pactLabels)[]).map(k => <button key={k} disabled={k !== pact && (!!sealed || !!task?.isCompleted || !!task?.checkInDates?.length)}
                    aria-pressed={pact === k} onClick={() => setPact(k)}>{pactLabels[k]}</button>)}
            </fieldset>}
            {isTask && pact === 'habit' && <label>目标次数<input type="number" min={1} step={1} value={count} onChange={e => setCount(e.target.value)} /></label>}
            {isTask && pact === 'capsule' && (sealed ? <p>胶囊已封存，可在解锁日拆阅。</p> :
                <label>写给未来的一段话<textarea value={note} onChange={e => setNote(e.target.value)} rows={4} /></label>)}
            {!isTask && <div className="tc-actions">{coverImage && <TokenImg value={coverImage} className="w-16 h-12 object-cover" alt="封面配图" />}
                <button disabled={picker.reading} onClick={picker.open}>{picker.reading ? '读取中…' : coverImage ? '更换配图' : '选择封面配图'}</button>{coverImage && <button onClick={() => setCoverImage('')}>移除配图</button>}{picker.input}</div>}
            {!isTask && <fieldset className="tc-kind"><legend>日期类型</legend>
                {(Object.keys(anniversaryKinds) as AnniversaryKind[]).map(next => <button key={next} aria-pressed={kind === next}
                    onClick={() => {
                        if (kind === next) return;
                        if (next === 'annual') {
                            setAnnualYear(date ? date.slice(0, 4) : '');
                            if (!date) setDate(today);
                        } else if (kind === 'annual') setDate((annualYear || today.slice(0, 4)) + date.slice(4));
                        setKind(next);
                    }}>
                    {anniversaryKinds[next]}</button>)}
            </fieldset>}
            {annual ? <fieldset className="tc-monthday"><legend>每年的日期</legend>
                <select aria-label="月份" value={month} onChange={e => {
                    const m = Number(e.target.value);
                    setDate(annualDate(m, Math.min(day || 1, new Date(2000, m, 0).getDate())));
                }}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1} 月</option>)}</select>
                <select aria-label="日" value={day} onChange={e => setDate(annualDate(month, Number(e.target.value)))}>
                    {Array.from({ length: new Date(2000, month || 1, 0).getDate() }, (_, i) => <option key={i} value={i + 1}>{i + 1} 日</option>)}</select>
                <label className="tc-year">起始年份（选填）<input inputMode="numeric" maxLength={4} value={annualYear} onChange={e => setAnnualYear(e.target.value.replace(/\D/g, ''))} placeholder="只记月日可留空" /></label>
                {month === 2 && day === 29 && <small>平年在 2 月 28 日纪念。</small>}
            </fieldset> : <label>{isTask ? pact === 'capsule' ? '解锁日期' : withAppointment ? '相约日期' : '截止日期（可选）' : kind === 'elapsed' ? '起始日期' : '日期'}
                <input aria-label={noun + '日期'} type="date" disabled={!!sealed} value={date} onChange={e => setDate(e.target.value)} /></label>}
            <div className="tc-role">
                <CharacterGroupFilterBar characters={characters} groups={groups} value={group} onChange={setGroup} dark={dark} />
                <label>关联角色<select value={role} onChange={e => {
                    setRole(e.target.value); if (!withAppointment) setPartner(e.target.value);
                }}><option value="">请选择</option>
                    {role && !characters.some(c => c.id === role) && <option value={role}>已移除的角色</option>}
                    {visibleRoles.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            </div>
            {!isTask && <label className="tc-check"><input type="checkbox" checked={withAppointment} onChange={e => setWithAppointment(e.target.checked)} />加入角色日程</label>}
            {withAppointment && <div className="tc-appointment-fields">
                {!isTask && <label>约定角色<select value={partner} onChange={e => setPartner(e.target.value)}>
                    <option value="">请选择</option>{characters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
                <label>约定时间 · {tzShortLabel(zone)}<input type="time" aria-label="约定时间" value={time} onChange={e => setTime(e.target.value)} /></label>
                <label>约定活动<input value={activity} onChange={e => setActivity(e.target.value)} placeholder="例如，一起去散步" /></label>
                {preview && <p className="tc-preview">{partnerProfile?.name} 当地时间 <strong>{preview.date} {preview.time}</strong>{preview.date !== previewDate && '（跨日）'}</p>}
            </div>}
            {error && <p role="alert" className="tc-error">{error}</p>}
        </div>
    </Modal>;
}
