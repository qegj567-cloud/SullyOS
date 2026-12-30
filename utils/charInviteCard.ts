/**
 * 来电与见面邀请存成的卡片消息：形状、读取、显示文字。纯函数，不碰数据库。规则见 docs/character-invites.md。
 */
import type { Message } from '../types';
import type { CharInviteDirective } from './charInviteParse';

/**
 * call：missed 未接（存下时就是它，响铃期间应用被关掉也不会留下一通「正在响」的电话）、accepted 已接听、
 *       declined 已拒接、returned 用户后来回拨了。
 * meet：pending 还没回应、accepted 已赴约、declined 已婉拒、expired 被后来的邀请取代。
 */
export type CharInvite =
    | { kind: 'call'; note?: string; status: 'missed' | 'accepted' | 'declined' | 'returned' }
    | { kind: 'meet'; place: string; note?: string; status: 'pending' | 'accepted' | 'declined' | 'expired' };

/** 赴约时交给见面页的那份邀请。随开场白一起存，重新生成开场时照样用得上。 */
export interface DateInvitation { messageId: number; place: string; note?: string }

/** 接听来电（incoming）或回拨未接来电（returned）时交给电话页的请求。 */
export interface CallRequest { charId: string; messageId: number; origin: 'incoming' | 'returned' }

/** 用户作出了回应，detail 是角色 id。聊天记录里那句话随之变了，云端快照要重传（amsgStateSync）。 */
export const CHAR_INVITE_SETTLED_EVENT = 'sully-char-invite-settled';

export const CHAR_INVITE_CARD = 'invite_card' as const;
const CALL_STATUSES = ['missed', 'accepted', 'declined', 'returned'];
const MEET_STATUSES = ['pending', 'accepted', 'declined', 'expired'];

/** 消息可能来自备份，形状不对时返回 null，由调用方按没有这张卡处理。 */
export const readCharInvite = (message: Pick<Message, 'metadata'>): CharInvite | null => {
    const raw = message.metadata?.invite;
    if (!raw || typeof raw !== 'object') return null;
    const note = typeof raw.note === 'string' && raw.note ? { note: raw.note } : {};
    if (raw.kind === 'call' && CALL_STATUSES.includes(raw.status)) return { kind: 'call', status: raw.status, ...note };
    if (raw.kind === 'meet' && MEET_STATUSES.includes(raw.status) && typeof raw.place === 'string' && raw.place) {
        return { kind: 'meet', place: raw.place, status: raw.status, ...note };
    }
    return null;
};

/** 会话列表、搜索、通知里看到的文字，也是消息的正文。不写状态：状态会变，正文不变。 */
export const charInvitePreview = (invite: CharInviteDirective): string =>
    invite.kind === 'call' ? '[来电]' : `[见面邀请] ${invite.place}`;

/** 写给模型看的一句。私聊、通话、见面、归档都用它，角色在哪都知道那通电话、那次邀请后来怎么样了。 */
export const charInviteContextText = (message: Pick<Message, 'metadata' | 'content'>, charName: string, userName: string): string => {
    const invite = readCharInvite(message);
    if (!invite) return message.content || '[邀请]';
    if (invite.kind === 'call') {
        const why = invite.note ? `（打电话的原因：${invite.note}）` : '';
        const outcome = {
            missed: `${userName}没有接到`,
            accepted: `${userName}接听了`,
            declined: `${userName}拒接了`,
            returned: `${userName}当时没有接，后来回拨了`,
        }[invite.status];
        return `[${charName}给${userName}打了电话${why}，${outcome}]`;
    }
    const said = invite.note ? `，并说：「${invite.note}」` : '';
    const outcome = {
        pending: `${userName}还没有回应`,
        accepted: `${userName}赴约了`,
        declined: `${userName}婉拒了`,
        expired: '这份邀请已被后来的邀请取代',
    }[invite.status];
    return `[${charName}邀请${userName}见面，地点：${invite.place}${said}。${outcome}]`;
};
