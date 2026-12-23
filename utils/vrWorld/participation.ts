import type { CharacterProfile, VRWorldCharState } from '../../types';
import { VR_DEFAULT_INTERVAL_MIN } from './constants';

/** 旧接入沿用自动设置；新接入默认等待用户邀请。 */
export const joinVRState = (previous?: VRWorldCharState): VRWorldCharState => ({
    ...previous,
    enabled: true,
    activityMode: previous?.activityMode ?? (previous?.enabled ? 'scheduled' : 'manual'),
    intervalMinutes: previous?.intervalMinutes || VR_DEFAULT_INTERVAL_MIN,
});

export const allowsAutomaticVR = (state?: VRWorldCharState): boolean =>
    Boolean(state?.enabled && state.activityMode !== 'manual');

/** Connecting to Kanata alone does not place a character in SAR. */
export const isSARActivityOccupant = (char: Pick<CharacterProfile,'vrState'>): boolean => {
    const state=char.vrState;
    return !!state?.enabled&&state.currentRoom==='sar'&&
        ['cabinet','module-shop','fishing','market','garden'].includes(state.sarActivity||'');
};

/** 一轮生成期间角色设置可能变动；只写入这次活动产生的足迹，其余一律以最新的角色为准。 */
export const withLatestVRParticipation = (current: CharacterProfile, patch: { vrState: Partial<VRWorldCharState> }) => {
    const { currentRoom, sarActivity, lastActiveAt, lastNovelId, novelBookmarks } = patch.vrState;
    const latest = current.vrState;
    return {
        vrState: {
            ...latest,
            enabled: latest?.enabled ?? false,
            intervalMinutes: latest?.intervalMinutes || VR_DEFAULT_INTERVAL_MIN,
            ...(currentRoom && { currentRoom }),
            ...(sarActivity && { sarActivity }),
            ...(lastActiveAt && { lastActiveAt }),
            ...(lastNovelId && { lastNovelId }),
            ...(novelBookmarks && { novelBookmarks: { ...latest?.novelBookmarks, ...novelBookmarks } }),
        },
    };
};
