/**
 * 查手机「刷新数据」的代跑落地。
 *
 * 解析、甄别联系人和写库用的是本机那一份（landPhoneAppGeneration）。结果晚到时另外看三件事，不成立就丢弃：
 * 角色还在；虚构应用没被卸载；交出去之后这个 App 没有被另外刷新过。
 *
 * 落到哪个 App、完成通知去哪、卸载保护都看登记上下文里的 `type`；`subject` 另外带着虚构应用的说明和版式，只管再刷新时
 * 上一份还能不能用。
 */

import type { CharacterProfile, PhoneContact } from '../../../types';
import { DB } from '../../db';
import { openNoticeTarget } from '../../openNotice';
import { createOutputLimitError, isEmptyCompletionAtOutputLimit } from '../../outputLimit';
import { landPhoneAppGeneration } from '../../phoneAppGeneration';
import { fnv1a32Hex } from '../../memoryPalace/trace';
import { acceptsCloudGenResult, cancelCloudGenJob, claimCloudGenSave, listCloudGenJobs, updateCloudGenJob } from '../registry';
import type { CloudGenLander } from '../types';

const HEADER = '[cloud-gen:check-phone]';
const BUILTIN_TYPES = new Set(['chat', 'contacts', 'call', 'order', 'delivery', 'social']);

/** 随登记表存着的上下文。 */
export interface CheckPhoneCloudContext {
  type: string;
  logPrefix: string;
  /** 「生成中」那句话，页面重开后接着显示。 */
  label: string;
  /** 扫描通讯录时，发请求那一刻的联系人（slimPhoneContacts 瘦过身）。 */
  contacts?: PhoneContact[];
  /** 落地后补上：给用户看的结果。 */
  message?: string;
}

/** 登记表放在 localStorage 里：头像、话题盒、备注这些合并时用不上基线的不带。 */
export const slimPhoneContacts = (contacts: PhoneContact[] = []): PhoneContact[] => contacts.map((c) => ({
  id: c.id, name: c.name, identity: c.identity, identityManual: c.identityManual, kind: c.kind, linkedCharId: c.linkedCharId,
  affinity: c.affinity, status: c.status, lastInteraction: c.lastInteraction, createdAt: c.createdAt,
}));

/** 登记里的「哪一件事」：内置 App 是它的类型；虚构应用还带上说明和版式，改过之后按旧说明生成的那份就不再是同一件事。 */
export const checkPhoneSubject = (type: string, app?: { prompt: string; layout?: string }): string =>
  app ? `${type}#${fnv1a32Hex(JSON.stringify([app.prompt, app.layout ?? 'generic']))}` : type;

/** 刷新某个 App 之前调用：按旧说明、旧版式生成的那几份用不上了，停掉。留着的话，它晚到落地会被当成这个 App 又刷新过，新的这份反而作废。 */
export const dropOutdatedPhoneJobs = (charId: string, type: string, subject: string): void => {
  for (const job of listCloudGenJobs()) {
    if (job.purpose === 'check-phone' && job.charId === charId && acceptsCloudGenResult(job) && job.subject !== subject
      && (job.context as Partial<CheckPhoneCloudContext> | null)?.type === type) void cancelCloudGenJob(job.jobId);
  }
};

const recordIdPrefix = (jobId: string): string => `rec-${jobId}`;

const changedMeanwhile = (char: CharacterProfile, type: string, since: number, ownPrefix: string): boolean =>
  (!BUILTIN_TYPES.has(type) && !char.phoneState?.customApps?.some((app) => app.id === type))
  || !!char.phoneState?.records?.some((r) => r.type === type && r.timestamp > since && !r.id.startsWith(ownPrefix));

export const lander: CloudGenLander = {
  async land(response, record) {
    const context = record.context as Partial<CheckPhoneCloudContext> | null;
    if (typeof context?.type !== 'string' || typeof context.logPrefix !== 'string') return 'discarded';
    const { type, logPrefix } = context;
    const prefix = recordIdPrefix(record.jobId);
    const [char, characters, user] = await Promise.all([DB.getCharacter(record.charId), DB.getAllCharacters(), DB.getUserProfile()]);
    if (!char || changedMeanwhile(char, type, record.snapshotAt, prefix)) return 'discarded';
    // 本机这条路由公共层抛这一句，两边报的一致
    if (isEmptyCompletionAtOutputLimit(response)) return { failed: { code: 'invalid-output', message: createOutputLimitError().message } };

    let stopped = false, message: string;
    try {
      message = await landPhoneAppGeneration(response, char, characters, user?.name, {
        type, logPrefix, recordIdPrefix: prefix,
        // 头像没随任务带上，拿此刻的当基线：真实角色换过头像时照样更新
        baseContacts: context.contacts?.map((c) => ({ ...c, avatar: char.phoneState?.contacts?.find((now) => now.id === c.id)?.avatar })) ?? char.phoneState?.contacts ?? [],
      }, () => {
        stopped = !claimCloudGenSave(record.jobId);
        if (stopped) throw new Error('已停止生成');
      });
    } catch (error) {
      if (stopped) return 'discarded';
      // 格式不对、写不进库：与本机一样当场算失败，用户可以重试
      console.warn(`${HEADER} 没能保存（job ${record.jobId}）`, error);
      return { failed: { code: error instanceof DOMException ? 'save-failed' : 'invalid-output', message: error instanceof Error ? error.message : '生成内容未保存。请重试。' } };
    }
    updateCloudGenJob(record.jobId, { context: { ...context, message } });
    return 'landed';
  },

  open(record, openApp) {
    openNoticeTarget({ kind: 'check-phone', charId: record.charId, type: (record.context as Partial<CheckPhoneCloudContext> | null)?.type ?? 'home' }, openApp);
  },
};
