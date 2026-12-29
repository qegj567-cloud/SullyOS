// 角色来电与见面邀请的卡片（docs/character-invites.md）。地点和那句话来自模型，只当纯文字放进节点。
import React, { useEffect } from 'react';
import { MapPin, Phone, PhoneX } from '@phosphor-icons/react';
import { flushSync } from 'react-dom';
import { useOptionalOS } from '../../context/OSContext';
import { AppID, type Message } from '../../types';
import { readCharInvite } from '../../utils/charInviteCard';
import { settleCharInvite } from '../../utils/charInvites';
import { trackMeetInviteAnswer } from '../../utils/charInviteAnalytics';
import { warmApp } from '../os/appPreload';

const CALL_TITLES = { missed: '未接来电', accepted: '来电已接听', declined: '来电已拒接', returned: '来电已回拨' } as const;
const MEET_BADGES = { pending: '', accepted: '已赴约', declined: '已婉拒', expired: '已失效' } as const;

const ACTION = 'min-w-0 flex-1 truncate rounded-xl px-3 py-2 text-[12px] font-semibold ring-1 ring-current sully-chat-card-action';

const InviteCard: React.FC<{ message: Message; selectionMode?: boolean }> = ({ message, selectionMode = false }) => {
    // 装扮预览在没有 OSContext 的静态渲染里画卡片
    const os = useOptionalOS();
    const invite = readCharInvite(message);
    const canReturnCall = invite?.kind === 'call' && (invite.status === 'missed' || invite.status === 'declined');
    // 回拨同样要在点按里挂载电话页（见 IncomingCallHost），卡片出现时先加载好；失败了点按时会再试
    useEffect(() => {
        if (canReturnCall && os) warmApp(AppID.Call).catch(error => console.warn('[inviteCard] 电话页预先加载失败', error));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [canReturnCall]);
    if (!invite) return null;

    const act = (run: () => void) => (event: React.MouseEvent) => { event.stopPropagation(); run(); };
    const isCall = invite.kind === 'call';
    const Icon = !isCall ? MapPin : canReturnCall ? PhoneX : Phone;
    return (
        <div className="sully-chat-card-face w-60 rounded-2xl overflow-hidden border border-slate-200/80 bg-white text-slate-800 shadow-sm">
            <div className="px-3.5 py-3.5 sully-chat-card-body">
                <div className="flex items-center gap-2.5 sully-chat-card-header">
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full sully-chat-card-icon ${canReturnCall ? 'bg-red-50 text-red-500' : 'bg-slate-100 text-slate-600'}`}>
                        <Icon size={18} weight="fill" />
                    </span>
                    <div className="min-w-0 flex-1">
                        {isCall
                            ? <div className="text-[13px] font-semibold sully-chat-card-title">{CALL_TITLES[invite.status]}</div>
                            : <>
                                <div className="text-[11px] text-slate-500 sully-chat-card-label">见面邀请</div>
                                <div className="text-[13px] font-semibold [overflow-wrap:anywhere] sully-chat-card-title">{invite.place}</div>
                            </>}
                    </div>
                    {!isCall && MEET_BADGES[invite.status] && (
                        <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500 sully-chat-card-badge">{MEET_BADGES[invite.status]}</span>
                    )}
                </div>
                {!isCall && invite.note && <p className="mt-2.5 whitespace-pre-wrap text-[12px] leading-relaxed text-slate-600 [overflow-wrap:anywhere] sully-chat-card-quote">{invite.note}</p>}
                {canReturnCall && (
                    <button type="button" disabled={selectionMode} className={`${ACTION} mt-3 w-full bg-primary-fill text-on-primary active:bg-primary-fill-focus`}
                        onClick={act(() => flushSync(() => { os?.startCallWithChar({ charId: message.charId, messageId: message.id, origin: 'returned' }); }))}>
                        回拨
                    </button>
                )}
                {invite.kind === 'meet' && invite.status === 'pending' && (
                    <div className="mt-3 flex gap-2">
                        <button type="button" disabled={selectionMode} className={`${ACTION} bg-white text-slate-600`}
                            onClick={act(() => { trackMeetInviteAnswer('declined'); void settleCharInvite(message.charId, message.id, 'declined'); })}>
                            婉拒
                        </button>
                        <button type="button" disabled={selectionMode} className={`${ACTION} bg-primary-fill text-on-primary active:bg-primary-fill-focus`}
                            onClick={act(() => os?.openDateWithChar(message.charId, { messageId: message.id, place: invite.place, note: invite.note }))}>
                            赴约
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
};

export default InviteCard;
