/** 门牌整理的代跑落地：解析 → 合并进当前的门牌（memoryPalace/roomPlateCloud.ts）→ 接着交排队的。 */

import { isExplicitEmptyArray } from '../../memoryPalace/jsonUtils';
import { mergePlateResult, resumePlateQueue, stalePlateReason, type PlateCloudContext } from '../../memoryPalace/roomPlateCloud';
import { parsePlateLlmReply } from '../../memoryPalace/roomPlateCore';
import { describeOutputLimit } from '../../outputLimit';
import { claimCloudGenSave, closeCloudGenJob } from '../registry';
import type { CloudGenLander } from '../types';

const HEADER = '🚪 [RoomPlate:云端]';

export const lander: CloudGenLander = {
  async land(response, { jobId, charId, snapshotAt, context }) {
    const { rooms, boxSummaryId } = context as PlateCloudContext;
    const reply = response.choices?.[0]?.message?.content || '';
    const items = parsePlateLlmReply(reply);
    // 模型明确说没有可写的：正常结果，门牌不动，与本机相同
    if (items.length === 0 && isExplicitEmptyArray(reply)) {
      closeCloudGenJob(jobId);
      resumePlateQueue(charId);
      return 'landed';
    }
    // 空列表不能往下走：合并会当成「决定清空」，把整块门牌抹掉
    if (items.length === 0) return { failed: { code: 'invalid-output', message: `模型未返回有效的门牌内容${describeOutputLimit(response)}` } };

    const reason = await stalePlateReason(charId, boxSummaryId);
    if (reason || !claimCloudGenSave(jobId)) {
      console.warn(`${HEADER} 丢弃一份整理结果：${reason ?? '已撤回'}（job ${jobId}）`);
      closeCloudGenJob(jobId);
      resumePlateQueue(charId);
      return 'discarded';
    }
    await mergePlateResult(charId, items, rooms, snapshotAt);
    closeCloudGenJob(jobId); // 已经合并进门牌，没有别的要处理
    resumePlateQueue(charId);
    return 'landed';
  },
  // 与本机整理失败一样只留日志：门牌保持不动，等下一次整理
  async onFailed({ jobId, charId }, error) {
    console.warn(`${HEADER} 本次整理未完成，门牌保持不动: ${error.message}（job ${jobId}）`);
    resumePlateQueue(charId);
  },
};
