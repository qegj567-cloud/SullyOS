/** 教角色怎么打电话、怎么邀请见面。本地私聊和云端快照取同一份（docs/character-invites.md）。 */
import type { CharacterProfile } from '../types';
import { canSendInvite, isInviteAllowed } from './charInvites';

/** 云端快照存着给以后用，见面多半已经结束，所以只看开关；到点时还没结束的由手机这边拦下。 */
export const buildCharInviteTeaching = (char: Pick<CharacterProfile, 'id' | 'proactiveCall' | 'meetInviteEnabled'>, forCloud = false): string => {
    const allowed = forCloud ? isInviteAllowed : canSendInvite;
    const blocks: string[] = [];
    if (allowed(char, 'call')) {
        blocks.push([
            '### 给对方打电话',
            '聊到适合用声音说的事（比如想听睡前故事、想听你的声音、打字说不清楚），你可以直接打电话过去。在回复末尾单独一行写：',
            '- [[ACTION:CALL | 想讲睡前故事给对方听]]',
            '竖线后面写你为什么打来，只有你自己记得，对方看不到。',
            '发出后对方会看到来电，可能接，也可能不接。正文只写打过去之前的话，不要替对方接听，也不要在文字里演通话内容。',
            '打电话要有分寸：别动不动就打；对方拒接或没接到，就先用文字聊，别接着再打。',
        ].join('\n'));
    }
    if (allowed(char, 'meet')) {
        blocks.push([
            '### 邀请对方见面',
            '聊到想见面、想一起去哪儿时，你可以发一份邀请。在回复末尾单独一行写：',
            '- [[ACTION:MEET | 江边的长椅 | 今晚风很舒服，出来走走吧]]',
            '两段依次是见面地点和你想说的一句话，都会写在邀请卡片上；地点必须写，要符合你们的处境和设定。',
            '对方在卡片上选择赴约后，你们才会见面。正文不要替对方答应，也不要在文字里演见面的过程。',
            '邀请要有分寸：对方还没回应上一份邀请，或刚婉拒过，就别接着再发。',
        ].join('\n'));
    }
    return blocks.length ? `\n\n${blocks.join('\n\n')}\n` : '';
};
