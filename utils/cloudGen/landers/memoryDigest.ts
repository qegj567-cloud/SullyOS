/**
 * 认知消化的代跑落地。写回之后还有向量化和门牌整理，这里只把正文放进「待处理」，随后不等待地触发写回
 * （memoryPalace/digestionCloud.ts）。
 */

import { flushLocalDocuments } from '../../localDocuments';
import { settleCloudDigestion, stashDigestionResult } from '../../memoryPalace/digestionCloud';
import { readFinishReason } from '../../outputLimit';
import type { CloudGenLander } from '../types';

export const lander: CloudGenLander = {
  async land(response, record) {
    if (!record) return 'discarded';
    const content = response.choices?.[0]?.message?.content;
    if (!content?.trim()) return { failed: { code: 'invalid-output', message: 'API返回了空响应' } };
    stashDigestionResult(content, readFinishReason(response), record);
    await flushLocalDocuments();
    void settleCloudDigestion(record.charId)
      .catch((error) => console.warn('🧠 [Digest:云端] 写回没做完，下次日常整理再来', error));
    return 'landed';
  },
  // 与本机自动消化失败一样只留日志：送审的记忆没有打标，等下一个 50 轮重新审视。
  async onFailed(_record, error) {
    console.warn(`🧠 [Digest:云端] 本次消化未完成: ${error.message}`);
  },
};
