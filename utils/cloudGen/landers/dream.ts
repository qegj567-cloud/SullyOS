/**
 * 梦境的代跑落地。
 *
 * 梦要等用户看完才写进 dreamLogs（DreamTheater 的 persist），所以落地只把剧本放进「还没看的梦」
 * （cloudGen/pending，按角色各一份，刷新后还在），DreamTheater 打开这个角色时借出来播放，看完或确认放弃才收走（见 dreamSimStore.settle）。
 * 校验和本机生成是同一个 validateDreamResponse；没通过的按失败收尾（登记表标 failed），
 * 打开时走原来的「梦没能成形」报错界面。界面靠落地后登记表那次变化刷新，这里不用另行通知。
 */

import { DB } from '../../db';
import { flushLocalDocuments } from '../../localDocuments';
import { validateDreamResponse } from '../../dreamScript';
import type { DreamCloudPending } from '../../dreamSimStore';
import { openNoticeTarget } from '../../openNotice';
import { isDreamType, isLostDream } from '../../dreamWeave';
import { readCloudGenPending, writeCloudGenPending } from '../pending';
import { claimCloudGenSave } from '../registry';
import type { CloudGenLander } from '../types';

export const lander: CloudGenLander = {
  async land(response, record) {
    const { charId, jobId } = record;
    const char = await DB.getCharacter(charId);
    if (!char) return 'discarded';
    let pending: DreamCloudPending;
    try {
      const selected = (record.context as { archetype?: unknown } | undefined)?.archetype;
      // 上一次已写入待领取、尚未完成落盘时，重试同一任务不能再抽一套画面。
      const prior = readCloudGenPending<DreamCloudPending>('dream', charId);
      pending = prior?.jobId === jobId && isLostDream(prior.script?.archetype) && Array.isArray(prior.script.fragments)
        && prior.script.fragments.length > 0 && (!isDreamType(selected) || prior.script.archetype === selected)
        ? prior
        : { jobId, charName: char.name, script: validateDreamResponse(response, isDreamType(selected) ? selected : undefined) };
    } catch (error) {
      return { failed: { code: 'invalid-output', message: error instanceof Error ? error.message : String(error) } };
    }
    if (!claimCloudGenSave(jobId)) return 'discarded';
    // 写不进去会抛出：结果不销账，下次上线再落
    writeCloudGenPending('dream', charId, pending);
    await flushLocalDocuments();
    return 'landed';
  },
  open(record, openApp) {
    openNoticeTarget({ kind: 'dream', charId: record.charId }, openApp);
  },
};
