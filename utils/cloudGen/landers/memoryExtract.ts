/**
 * 记忆提取的代跑落地。
 *
 * 入库要等向量请求，分发队列里等不起，所以这里只把正文放进「待处理」，随后不等待地触发入库
 * （memoryPalace/extractionCloud.ts）；这次没做成的，下一次开始提取前会先处理它。
 */

import { holdMemoryResult } from '../../memoryPalace/cloudWork';
import { EXTRACTION_TRUNCATED_MESSAGE } from '../../memoryPalace/extraction';
import { markExtractionFailed } from '../../memoryPalace/pipeline';
import {
  reportCloudExtractionFailure,
  settlePendingExtraction,
  type ExtractionCloudContext,
  type PendingExtraction,
} from '../../memoryPalace/extractionCloud';
import { isOutputLimitReason, readFinishReason } from '../../outputLimit';
import { CLOUD_GEN_DELIVERY_FAILURES, type CloudGenLander } from '../types';

const invalid = (message: string) => ({ failed: { code: 'invalid-output', message } });

export const lander: CloudGenLander = {
  async land(response, record, info) {
    const finishReason = readFinishReason(response);
    if (isOutputLimitReason(finishReason)) return invalid(EXTRACTION_TRUNCATED_MESSAGE);
    const content = response.choices?.[0]?.message?.content;
    if (!content?.trim()) return invalid('API返回了空响应');
    await holdMemoryResult<PendingExtraction>(record, {
      content, finishReason, resultAt: info.createdAt ?? Date.now(), context: record.context as ExtractionCloudContext,
    });
    void settlePendingExtraction(record.charId)
      .catch((error) => console.warn('🏰 [提取:云端] 入库没做完，下次日常整理再来', error));
    return 'landed';
  },
  async onFailed(record, error) {
    markExtractionFailed(record.charId);
    // 过了失败间隔会重新提取
    if (CLOUD_GEN_DELIVERY_FAILURES.has(error.code)) return;
    reportCloudExtractionFailure(record.context as ExtractionCloudContext, new Error(error.message), error.code === 'invalid-output');
  },
};
