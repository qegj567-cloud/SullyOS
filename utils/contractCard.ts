import type { Anniversary, ContractCardPayload, Message, Task } from '../types';
import { describeAnniversary, pactLabels, resolveTaskPactKind } from './timeContract';
import { getLocalDateKey } from './localDate';

export function taskCard(task: Task, action: ContractCardPayload['action'], author: ContractCardPayload['author'], body?: string): ContractCardPayload {
    const entryKind = resolveTaskPactKind(task);
    if (entryKind === 'personal') throw new Error('个人待办没有私聊卡片');
    const date = task.deadline?.slice(0, 10);
    return { entryId: task.id, entryKind, title: task.title, action, author,
        date, time: (task.appointment ?? task.proposedAppointment)?.time, targetCount: task.targetCount,
        ...(entryKind === 'capsule' && { unlockDate: date }),
        ...(action !== 'created' && body && { body }) };
}

export function formatContractCardForContext(card: ContractCardPayload, today = getLocalDateKey(), charName = '角色', userName = '用户'): string {
    const actor = card.author === 'char' ? charName : userName;
    const title = '「' + card.title + '」';
    let detail: string;
    switch (card.action) {
        case 'created':
            if (card.entryKind === 'capsule') {
                detail = actor + '封存了时光胶囊' + title + '，解锁日 ' + card.unlockDate + '。正文以拆封卡为准。';
                if (card.author === 'char' && card.unlockDate && today < card.unlockDate) detail += '未到解锁日前请勿提前剧透。';
            } else {
                const label = card.entryKind === 'anniversary' ? '纪念日' : pactLabels[card.entryKind];
                detail = [actor + (card.entryKind === 'appointment' && card.author === 'char' ? '提出待确认的' : '立下') + label + title, card.date, card.time, card.targetCount && card.targetCount + '次'].filter(Boolean).join(' · ');
            }
            break;
        case 'habit_completed': detail = '已完成习惯打卡' + title; break;
        case 'appointment_done': detail = '已赴约' + title; break;
        case 'capsule_opened': detail = '已拆开时光胶囊' + title + '：' + (card.body || ''); break;
        case 'anniversary_note': detail = charName + '为纪念日' + title + '留言：' + (card.body || ''); break;
        case 'pact_witness': detail = charName + '为' + title + '写下见证：' + (card.body || ''); break;
        default: return '[时光契约卡片]';
    }
    return '[时光契约卡片] ' + detail;
}

type ContractMessage = Omit<Message, 'id' | 'metadata' | 'type'> & {
    type: 'contract_card';
    metadata: { contractCard: ContractCardPayload; [key: string]: unknown };
};

export function contractMessage(charId: string, payload: ContractCardPayload, timestamp = Date.now(), metadata?: Record<string,unknown>): ContractMessage {
    return { type: 'contract_card', charId, role: payload.author === 'char' ? 'assistant' : 'user', timestamp,
        content: formatContractCardForContext(payload), metadata: { ...metadata, contractCard: payload } };
}

export function anniversaryHint(records: Anniversary[], charId: string, today: string): string {
    const hits = records.filter(r => r.charId === charId).flatMap(record => {
        const info = describeAnniversary(record, today);
        return info.date === today ? ['「' + record.title + '」（' + info.label + '）'] : [];
    });
    return hits.length ? '\n[今日纪念日] 今天是你们的' + hits.join('、') + '。\n' : '';
}
