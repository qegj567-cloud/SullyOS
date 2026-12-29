/**
 * 角色主动来电与见面邀请：谁能用、存成什么样的消息、状态怎么变。规则见 docs/character-invites.md。
 */
import type { CharacterProfile } from '../types';
import { DB } from './db';
import { loadCallPreferences } from './callPreferences';
import { hasUnfinishedMeeting } from './dateCloudScene';
import { trackCharInviteSaved } from './charInviteAnalytics';
import type { CharInviteDirective } from './charInviteParse';
import { CHAR_INVITE_CARD, CHAR_INVITE_SETTLED_EVENT, charInvitePreview, readCharInvite, type CharInvite } from './charInviteCard';

type InviteChar = Pick<CharacterProfile, 'id' | 'proactiveCall' | 'meetInviteEnabled'>;

/** 角色没单独设置时跟随「通话偏好」里的默认值。 */
export const isProactiveCallAllowed = (char: Pick<CharacterProfile, 'proactiveCall'>): boolean =>
    char.proactiveCall ? char.proactiveCall === 'allow' : loadCallPreferences().proactiveCallDefault;

export const isInviteAllowed = (char: Omit<InviteChar, 'id'>, kind: CharInvite['kind']): boolean =>
    kind === 'call' ? isProactiveCallAllowed(char) : char.meetInviteEnabled === true;

/** 此刻能不能发起。和这个角色的见面还没结束时不发新邀请：那时赴约只会回到没结束的那一场。 */
export const canSendInvite = (char: InviteChar, kind: CharInvite['kind']): boolean =>
    isInviteAllowed(char, kind) && !(kind === 'meet' && hasUnfinishedMeeting(char.id));

/** 界面从库里重读这个角色的聊天。改卡片状态不经过 saveMessage，要自己通知一声。 */
const refreshChat = (charId: string) => {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('active-msg-progress', { detail: { charId } }));
};

const setStatus = (messageId: number, status: CharInvite['status']): Promise<void> =>
    DB.updateMessageMetadata(messageId, previous => ({ ...previous, invite: { ...previous?.invite, status } }));

/** 用户作出回应。写不进去只影响卡片上的字样，不挡住通话和见面，留一条日志。 */
export const settleCharInvite = async (charId: string, messageId: number, status: CharInvite['status']): Promise<void> => {
    try {
        await setStatus(messageId, status);
        refreshChat(charId);
        window.dispatchEvent(new CustomEvent(CHAR_INVITE_SETTLED_EVENT, { detail: charId }));
    } catch (error) {
        console.warn('[charInvites] 来电或邀请的状态没能写进聊天记录', { messageId, status, error });
    }
};

const PAGE = 200;

/** 每发一份新邀请都会收掉上一份，所以往回找到最近的一份就够了。 */
const expirePreviousMeetInvite = async (charId: string, newId: number): Promise<void> => {
    try {
        for (let beforeId = newId; ;) {
            const page = await DB.getRecentMessagesByCharId(charId, PAGE, true, beforeId);
            const previous = page.filter(message => readCharInvite(message)?.kind === 'meet').at(-1);
            if (previous) {
                if (readCharInvite(previous)?.status === 'pending') await setStatus(previous.id, 'expired');
                return;
            }
            if (page.length < PAGE) return;
            beforeId = page[0].id;
        }
    } catch (error) {
        console.warn('[charInvites] 旧的见面邀请没能标成失效', { newId, error });
    }
};

export const INCOMING_CALL_EVENT = 'sully-incoming-call';
export interface IncomingCallOffer { charId: string; messageId: number; spokenAt: number }

type SaveCard = (card: { type: typeof CHAR_INVITE_CARD; content: string; metadata: { invite: CharInvite } }) => Promise<number>;

/**
 * 把一条回复里的来电和邀请落成卡片，来电再交给界面响铃（接不接得到由 IncomingCallHost 判断）。
 * 每种只认最后一条：一次回复里打两通电话、发两份邀请没有意义。
 */
export const deliverCharInvites = async ({ char, directives, malformedCount, spokenAt, fromCloud, save }: {
    char: InviteChar;
    directives: CharInviteDirective[];
    malformedCount: number;
    spokenAt: number;
    fromCloud: boolean;
    save: SaveCard;
}): Promise<void> => {
    if (malformedCount && char.meetInviteEnabled) trackCharInviteSaved('meet', fromCloud, 'malformed');
    for (const kind of ['meet', 'call'] as const) {
        const directive = directives.filter(item => item.kind === kind).at(-1);
        if (!directive) continue;
        if (!canSendInvite(char, kind)) { trackCharInviteSaved(kind, fromCloud, 'not-allowed'); continue; }
        const invite: CharInvite = directive.kind === 'call'
            ? { ...directive, status: 'missed' }
            : { ...directive, status: 'pending' };
        const messageId = await save({ type: CHAR_INVITE_CARD, content: charInvitePreview(directive), metadata: { invite } });
        trackCharInviteSaved(kind, fromCloud, 'saved');
        if (kind === 'meet') await expirePreviousMeetInvite(char.id, messageId);
        else window.dispatchEvent(new CustomEvent<IncomingCallOffer>(INCOMING_CALL_EVENT, { detail: { charId: char.id, messageId, spokenAt } }));
    }
};
