import { noteTimelineWrite } from './memoryPalace/checkQueue';
import { trackDiaryEvent } from './analytics';
import { getLocalDateKey } from './localDate';
import { contractMessage, taskCard } from './contractCard';
import { pactCharId, resolveTaskPactKind } from './timeContract';
import type { Anniversary, ContractCardPayload, Message, Task } from '../types';
import { CONTRACT_APPOINTMENTS_CHANGED, CONTRACT_CONFLICT_MESSAGE, contractTimestamp, findContractConflict, nextContractDate } from './contractAppointments';

type CalendarRecord = Task | Anniversary;
const stores = ['tasks', 'anniversaries'];
export const appointmentIndex = 'appointmentCharId';

function read<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

function appointmentsInTransaction(tx: IDBTransaction, charId: string): Promise<[Task[], Anniversary[]]> {
    const readForChar = (name: string) => {
        if (!tx.objectStoreNames.contains(name)) return Promise.resolve([]);
        const store = tx.objectStore(name);
        if (store.indexNames.contains(appointmentIndex)) return read(store.index(appointmentIndex).getAll(charId));
        // 较高版本数据库兼容回退：只向业务层返回明确绑定给该角色的记录。
        return read(store.getAll()).then(rows => rows.filter(row => row.appointment?.charId === charId));
    };
    return Promise.all([readForChar('tasks'), readForChar('anniversaries')]);
}

export async function readContractRecords(db: IDBDatabase, charId: string): Promise<CalendarRecord[]> {
    const available = stores.filter(name => db.objectStoreNames.contains(name));
    if (!available.length) return [];
    const [tasks, anniversaries] = await appointmentsInTransaction(db.transaction(available), charId);
    return [...tasks, ...anniversaries];
}

function scheduleBinding(record?: CalendarRecord): string | undefined {
    const booking = record?.appointment;
    if (!record || !booking || ('isCompleted' in record && record.isCompleted)) return undefined;
    const date = 'date' in record ? record.date : record.deadline?.slice(0, 10);
    return JSON.stringify([booking.charId, booking.timeZone, date, booking.time, booking.activity, 'kind' in record && record.kind === 'annual']);
}

interface ChatStamp { timestamp?: number; metadata?: Message['metadata'] }

async function insertCard(tx: IDBTransaction, charId: string, payload: ContractCardPayload, stamp?: ChatStamp) {
    const id = Number(await read(tx.objectStore('messages').add(contractMessage(charId, payload, stamp?.timestamp, stamp?.metadata))));
    const assets = tx.objectStore('assets');
    const key = 'mp_hwm_v1_' + charId;
    const mirror = (await read(assets.get(key)))?.data;
    if (Number(mirror?.msgId ?? mirror) >= id) assets.delete(key);
    tx.addEventListener('complete', () => {
        noteTimelineWrite(charId);
        try {
            const key = 'mp_lastMsgId_' + charId;
            if (Number(localStorage.getItem(key)) >= id) localStorage.removeItem(key);
        } catch { /* Storage may be unavailable. */ }
    });
    return id;
}

export async function syncContractNote(db: IDBDatabase, original: CalendarRecord, text?: string): Promise<boolean> {
    const isTask = 'isCompleted' in original;
    const name = isTask ? 'tasks' : 'anniversaries';
    const tx = db.transaction([name, 'messages', 'characters', 'assets'], 'readwrite');
    const done = transactionDone(tx);
    try {
        const store = tx.objectStore(name);
        const current: CalendarRecord | undefined = await read(store.get(original.id));
        let id: number | undefined;
        let charId: string;
        let payload: ContractCardPayload;
        if (current && 'date' in current && 'date' in original) {
            if (['title','date','charId','kind','aiThought','thoughtMessageId','lastThoughtGeneratedAt'].some(
                key => current[key as keyof Anniversary] !== original[key as keyof Anniversary])) { await done; return false; }
            id = current.thoughtMessageId;
            charId = current.charId;
            payload = { entryId: current.id, title: current.title, action: 'anniversary_note', entryKind: 'anniversary', author: 'char', date: current.date, body: text };
        } else if (current && 'isCompleted' in current && JSON.stringify(original) === JSON.stringify(current)) {
            id = current.witnessMessageId;
            charId = pactCharId(current);
            payload = taskCard(current, 'pact_witness', 'char', text);
        } else { await done; return false; }
        if (!charId && text) { await done; return false; }
        const messages = tx.objectStore('messages');
        let link: number | undefined;
        if (id && charId) {
            const [old, char, asset] = await Promise.all([read(messages.get(id)), read(tx.objectStore('characters').get(charId)),
                read(tx.objectStore('assets').get('mp_hwm_v1_' + charId))]);
            let hwm = Number(asset?.data?.msgId ?? asset?.data) || 0;
            try { hwm = Math.max(hwm, Number(localStorage.getItem('mp_lastMsgId_' + charId)) || 0); } catch { /* unavailable */ }
            if (old?.charId === charId && !old.groupId && old.type === 'contract_card' && old.metadata?.contractCard?.entryId === current.id
                && old.metadata.contractCard.action === payload.action && id > hwm && id >= (char?.hideBeforeMessageId || 0)) {
                if (text) { messages.put({ ...old, ...contractMessage(charId, payload, old.timestamp, old.metadata), id }); link = id; }
                else messages.delete(id);
            }
        }
        if (text && !link) link = await insertCard(tx, charId, payload);
        store.put('date' in current ? { ...current, aiThought: text, thoughtMessageId: link, lastThoughtGeneratedAt: text ? Date.now() : undefined }
            : { ...current, witnessNote: text, witnessMessageId: link, witnessedAt: text ? Date.now() : undefined });
        await done;
        return true;
    } catch (error) {
        try { tx.abort(); } catch { /* settled */ }
        await done.catch(() => {});
        throw error;
    }
}

function transactionDone(tx: IDBTransaction) {
    return new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error || new Error('保存已中断'));
    });
}

export async function writeCalendarRecord(db: IDBDatabase, name: 'tasks' | 'anniversaries', id: string, record?: CalendarRecord, mode?: 'preserve-thought' | 'insert-only', expected?: CalendarRecord, withCard?: ChatStamp): Promise<void> {
    const tx = db.transaction([...(record?.appointment ? stores : [name]), ...(withCard ? ['messages', 'assets'] : [])], 'readwrite');
    const done = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error || new Error('日程保存已中断'));
    });
    const store = tx.objectStore(name);
    let previous: CalendarRecord | undefined;
    try {
        previous = await read(store.get(id));
        if (expected) {
            // 留言由独立事务生成，编辑表单只比较它能修改的字段。
            const snapshot = (value?: CalendarRecord) => JSON.stringify(value,
                (key, field) => mode === 'preserve-thought' && (key === 'aiThought' || key === 'thoughtMessageId' || key === 'lastThoughtGeneratedAt') ? undefined : field);
            if (snapshot(previous) !== snapshot(expected)) throw new Error('条目已变更，请重新打开后再操作');
        }
        if (mode === 'insert-only') {
            if (previous) { await done; return; }
            if (withCard?.metadata?.deliveryId && record && 'isCompleted' in record) {
                const messages = tx.objectStore('messages');
                const delivery = withCard.metadata.deliveryId;
                const charId = pactCharId(record);
                const sent = messages.indexNames.contains('charId_deliveryId')
                    ? await read(messages.index('charId_deliveryId').getKey([charId,delivery]))
                    : (await read(messages.index('charId').getAll(charId))).some(m=>m.metadata?.deliveryId === delivery);
                if (sent) { await done; return; }
            }
        }
        if (mode === 'preserve-thought' && !previous) throw new Error('原来的纪念日已被删除，请重新打开日历。');
        if (record) {
            const appointment = record.appointment;
            if (appointment) {
                const date = nextContractDate(record);
                if (!appointment.charId || !appointment.activity?.trim() || !Number.isFinite(contractTimestamp(date, appointment.time, appointment.timeZone))) {
                    throw new Error('请核对角色、活动及约定日期时间，该时区可能跳过了这个时刻。');
                }
                const [tasks, anniversaries] = await appointmentsInTransaction(tx, appointment.charId);
                if (findContractConflict(record, tasks, anniversaries)) throw new Error(CONTRACT_CONFLICT_MESSAGE);
            }
            if (mode === 'preserve-thought' && previous && 'date' in previous && 'date' in record) {
                record = { ...record, aiThought: previous.aiThought, thoughtMessageId: previous.thoughtMessageId, lastThoughtGeneratedAt: previous.lastThoughtGeneratedAt };
            }
            if (withCard && 'isCompleted' in record && pactCharId(record)) {
                const kind = resolveTaskPactKind(record);
                const finished = previous && 'isCompleted' in previous && !previous.isCompleted && record.isCompleted;
                const action = !previous ? 'created' : finished && kind === 'habit' ? 'habit_completed'
                    : finished && kind === 'appointment' ? 'appointment_done' : finished && kind === 'capsule' ? 'capsule_opened' : undefined;
                if (action === 'capsule_opened' && (!record.deadline || record.deadline.slice(0,10) > getLocalDateKey())) throw new Error('尚未到解锁日');
                if (action === 'created' && record.createdBy === 'char') {
                    tx.addEventListener('complete', () => trackDiaryEvent('角色发起时光契约', { outcome: 'success' }));
                }
                if (action) await insertCard(tx, pactCharId(record), taskCard(record, action,
                    action === 'created' ? record.createdBy ?? 'user' : 'user', action === 'capsule_opened' ? record.capsuleNote : undefined), withCard);
            }
            store.put(record);
        } else store.delete(id);
        await done;
    } catch (error) {
        try { tx.abort(); } catch { /* transaction already settled */ }
        await done.catch(() => {});
        throw error;
    }
    if (scheduleBinding(previous) === scheduleBinding(record)) return;
    const charIds = [...new Set([previous?.appointment?.charId, record?.appointment?.charId].filter(Boolean))];
    if (charIds.length && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(CONTRACT_APPOINTMENTS_CHANGED, { detail: { charIds } }));
    }
}
