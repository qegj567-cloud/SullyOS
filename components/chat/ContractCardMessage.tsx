import React from 'react';
import { AppID, type Message, type ContractCardPayload } from '../../types';
import { useOptionalOS } from '../../context/OSContext';
import { appShortcutLaunch } from '../../utils/appShortcutLaunch';
import { pactLabels, resolveTimeContractTheme } from '../../utils/timeContract';
import { getCalendarDayDifference } from '../../utils/localDate';
import { useLocalDateKey } from '../../hooks/useLocalDateKey';
import './ContractCardMessage.css';

export default function ContractCardMessage({ message, selecting }: { message: Message; selecting?: boolean }) {
    const os = useOptionalOS();
    const today = useLocalDateKey();
    const card: ContractCardPayload | undefined = message.metadata?.contractCard;
    if (!card) return <span>时光契约卡片</span>;
    const appearance = resolveTimeContractTheme(os?.theme.scheduleAppTheme);
    const capsule = card.entryKind === 'capsule' && card.action === 'created';
    const days = capsule && card.unlockDate ? getCalendarDayDifference(today, card.unlockDate) : null;
    const labels = { created: '新约定', capsule_opened: '已拆封', habit_completed: '打卡达成', appointment_done: '已赴约', anniversary_note: '纪念日留言', pact_witness: '履约见证' };
    const meta = [card.entryKind === 'anniversary' ? '纪念日' : pactLabels[card.entryKind], card.date, card.time, card.targetCount && card.targetCount + '次'].filter(Boolean).join(' · ');
    return <button type="button" className="sully-chat-card-face tc-chat-ticket" data-theme={appearance} data-dark={appearance === 'cyber' || (appearance === 'system' && os?.theme.darkMode)}
        onClick={event => {
            if (selecting || !os) return;
            event.stopPropagation();
            appShortcutLaunch.request({ appId: AppID.Schedule, characterId: message.charId, resourceId: card.entryId, entryId: card.entryKind === 'anniversary' ? 'server_events' : 'quest' });
            os.openApp(AppID.Schedule);
        }}>
        <span className="tc-chat-ticket-head">
            <small className="tc-chat-ticket-brand"><i aria-hidden="true">✦</i>时光契约</small>
            <small className="tc-chat-ticket-badge">{labels[card.action]}</small>
        </span>
        <strong className="tc-chat-ticket-title">{card.title}</strong>
        {meta && <small className="tc-chat-ticket-meta">{meta}</small>}
        {capsule && <span className="tc-chat-ticket-seal">{days !== null && days > 0 ? '✦ 已封蜡 · 距解锁 ' + days + ' 天' : '前往信匣查看'}</span>}
        {card.action !== 'created' && card.body && <p className="tc-chat-ticket-note">{card.body}</p>}
        <span className="tc-chat-ticket-foot">
            <span>{card.author === 'char' ? 'TA 立下的记录' : '我们共同的记录'}</span>
            <em>翻开分册 ›</em>
        </span>
    </button>;
}
