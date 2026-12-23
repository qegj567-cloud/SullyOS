/**
 * 记忆提取的代跑落地。
 *
 * 入库要等向量请求，分发队列里等不起，所以这里只把正文放进「待处理」，随后不等待地触发入库
 * （memoryPalace/extractionCloud.ts）；这次没做成的，下一次开始提取前会先处理它。
 */

import { flushLocalDocuments } from '../../localDocuments';
import { EXTRACTION_TRUNCATED_MESSAGE } from '../../memoryPalace/extraction';
import { markExtractionFailed } from '../../memoryPalace/pipeline';
import {
  reportCloudExtractionFailure,
  settlePendingExtraction,
  stashExtractionResult,
  type ExtractionCloudContext,
} from '../../memoryPalace/extractionCloud';
import { isOutputLimitReason, readFinishReason } from '../../outputLimit';
import type { CloudGenLander } from '../types';

/** 结果没送回来，不是模型那头的错：过了失败间隔会重新提取，记在日志里就够，不点亮「查看报错」。 */
const DELIVERY_FAILURES = new Set(['lost', 'attachment-missing', 'input-missing']);

const invalid = (message: string) => ({ failed: { code: 'invalid-output', message } });

export const lander: CloudGenLander = {
  async land(response, record, info) {
    if (!record) return 'discarded';
    const finishReason = readFinishReason(response);
    if (isOutputLimitReason(finishReason)) return invalid(EXTRACTION_TRUNCATED_MESSAGE);
    const content = response.choices?.[0]?.message?.content;
    if (!content?.trim()) return invalid('API返回了空响应');
    stashExtractionResult(content, finishReason, record, info);
    await flushLocalDocuments();
    void settlePendingExtraction(record.charId);
    return 'landed';
  },
  async onFailed(record, error) {
    markExtractionFailed(record.charId);
    if (DELIVERY_FAILURES.has(error.code)) return;
    reportCloudExtractionFailure(record.context as ExtractionCloudContext, new Error(error.message), error.code === 'invalid-output');
  },
};
