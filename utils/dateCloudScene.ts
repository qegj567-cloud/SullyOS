/**
 * 等云端回复的那场见面，页面被关掉后怎么找回来（见 docs/date-leave-reminder.md）。
 *
 * 场次快照随登记表里那条见面记录存（context.scene），备份排除、按用户空间隔离都跟着登记表。
 * 只放开关和编号：开场白和对话在库里，回到见面时按场次编号读。快照不在了（另开了一场、记录被收走）、失败原因
 * 已经看过、或交出去超过一天，就不能再恢复。登记本身留得更久（registry.ts），那是为了收晚到的回复。
 */
import type { CharacterProfile, DateExperienceConfig, DateState, SuspendedDate } from '../types';
import { CLOUD_GEN_RECORD_MAX_AGE_MS, getCloudGenJobById, listCloudGenJobs, updateCloudGenJob } from './cloudGen/registry';
import type { CloudGenJobRecord } from './cloudGen/types';
import type { DateCloudContext } from './dateCloudGen';
import { dateSessionOptions } from './dateExperience';

export interface DateCloudScene {
    cameFromChat: boolean;
    openingMode: 'approach' | 'invite';
    experience?: DateExperienceConfig;
    isNovelMode: boolean;
    currentSpriteKey?: string;
    activeSkinSetId?: string;
}

/** 场景描述是不限长度的输入框，超过这个体积的场次不留快照：截短了会悄悄改掉本场设定。 */
export const DATE_CLOUD_SCENE_MAX_CHARS = 4000;

export const buildDateCloudScene = (
    from: Pick<SuspendedDate, 'cameFromChat' | 'openingMode' | 'experience' | 'state'>,
): DateCloudScene | undefined => {
    const scene: DateCloudScene = {
        cameFromChat: from.cameFromChat,
        openingMode: from.openingMode ?? 'approach',
        ...(from.experience ? { experience: dateSessionOptions(from.experience) } : {}),
        isNovelMode: from.state?.isNovelMode === true,
        ...(from.state?.currentSpriteKey ? { currentSpriteKey: from.state.currentSpriteKey } : {}),
        ...(from.state?.activeSkinSetId ? { activeSkinSetId: from.state.activeSkinSetId } : {}),
    };
    if (JSON.stringify(scene).length <= DATE_CLOUD_SCENE_MAX_CHARS) return scene;
    console.warn('[cloud-gen:date] 本场设定过长，不留场次快照，页面关闭后无法回到这一场');
    return undefined;
};

const sceneOf = (record: CloudGenJobRecord | null): DateCloudScene | undefined =>
    record?.purpose === 'date' ? (record.context as DateCloudContext | null)?.scene : undefined;

/** 还能不能从这条登记回到见面。 */
const isRestorable = (record: CloudGenJobRecord | null): record is CloudGenJobRecord =>
    !!sceneOf(record) && !record!.seen && Date.now() - record!.submittedAt <= CLOUD_GEN_RECORD_MAX_AGE_MS;

export const hasDateCloudScene = (jobId: string): boolean => isRestorable(getCloudGenJobById(jobId));

/** 这一场已经结束：记录留着等回复落地，但不能再从它回到见面。 */
export const dropDateCloudScene = (jobId: string): void => {
    const record = getCloudGenJobById(jobId);
    if (sceneOf(record)) updateCloudGenJob(jobId, { context: { ...record!.context as DateCloudContext, scene: undefined } });
};

/**
 * 页面一刷新就没了的挂起见面。网页更新要刷新页面、桌面邀请要占住桌面，都等它结束；
 * 还原出来的那种刷新后还能再还原，最长留一天，不为它暂缓。
 */
export const isDateLostOnReload = (suspended: SuspendedDate | null): boolean => !!suspended && !suspended.restoredJobId;

/** 见面 App 里正和谁进行着一场（选开场、感知、对话），没有是 null。见面 App 登记，点通知时据此判断人是不是已经在那一场里。 */
let openMeeting: string | null = null;
export const setOpenMeeting = (charId: string | null): void => { openMeeting = charId; };
export const getOpenMeeting = (): string | null => openMeeting;

/** 挂起着的那场见面是和谁的。由 useSuspendedDate 同步，给不在 React 里的代码看。 */
let suspendedMeeting: string | null = null;
export const setSuspendedMeeting = (charId: string | null): void => { suspendedMeeting = charId; };
export const hasUnfinishedMeeting = (charId: string): boolean => openMeeting === charId || suspendedMeeting === charId;

/** 找出能回去的那场，还原成一条挂起的见面。画面文字留给见面页从库里读。 */
export const findRestorableDate = (characters: Pick<CharacterProfile, 'id' | 'name'>[]): SuspendedDate | null => {
    const nameOf = (charId: string) => characters.find(c => c.id === charId)?.name;
    const record = listCloudGenJobs()
        .filter(r => isRestorable(r) && nameOf(r.charId) !== undefined)
        .sort((a, b) => b.submittedAt - a.submittedAt)[0];
    if (!record) return null;
    const { encounterId } = record.context as DateCloudContext;
    const { cameFromChat, openingMode, experience, ...look } = sceneOf(record)!;
    const state: DateState = {
        ...look, dialogueQueue: [], dialogueBatch: [], currentText: '',
    };
    return {
        charId: record.charId, charName: nameOf(record.charId)!, encounterId, peekStatus: '',
        cameFromChat, openingMode, experience, state, suspendedAt: record.submittedAt, restoredJobId: record.jobId,
    };
};
