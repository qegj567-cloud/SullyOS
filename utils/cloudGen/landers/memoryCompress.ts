/**
 * 事件压缩的代跑落地。落库要等向量请求，这里只把正文放进「待处理」，随后不等待地触发落库
 * （memoryPalace/compressionCloud.ts）。
 */

import { holdMemoryResult, stashMemoryResult } from '../../memoryPalace/cloudWork';
import { COMPRESSION_INCOMPLETE_MESSAGE, isIncompleteSummaryResponse } from '../../memoryPalace/eventBoxCompression';
import { dropQueuedCompression, resumeCloudCompression, type CompressionCloudContext, type PendingCompression } from '../../memoryPalace/compressionCloud';
import { readFinishReason } from '../../outputLimit';
import { CLOUD_GEN_DELIVERY_FAILURES, type CloudGenLander } from '../types';

const invalid = (message: string) => ({ failed: { code: 'invalid-output', message } });
const resume = (charId: string) => void resumeCloudCompression(charId)
  .catch((error) => console.warn('🗜️ [Compression:云端] 收尾没做完，下次日常整理再来', error));

export const lander: CloudGenLander = {
  async land(response, record, info) {
    if (isIncompleteSummaryResponse(response)) return invalid(COMPRESSION_INCOMPLETE_MESSAGE);
    const content = response.choices?.[0]?.message?.content;
    if (!content?.trim()) return invalid('API返回了空响应');
    await holdMemoryResult<PendingCompression>(record, {
      content, finishReason: readFinishReason(response), resultAt: info.createdAt ?? Date.now(), context: record.context as CompressionCloudContext,
    });
    resume(record.charId);
    return 'landed';
  },
  async onFailed(record, error) {
    const context = record.context as CompressionCloudContext;
    const { box, draft } = context;
    if (draft) {
      // 二次压缩只是精简：没成就用第一次的完整正文，与本机相同
      console.warn(`🗜️ [Compression:云端] 二次压缩未完成，保留完整正文: ${error.message}`);
      // 换个编号存：没成的那份登记随时会收走，用原编号的话这份正文会被当成已经处理过
      stashMemoryResult<PendingCompression>('memory-compress', record.charId, { jobId: `${record.jobId}-draft`, content: null, resultAt: Date.now(), context });
    } else {
      const message = `🗜️ [Compression:云端] ${box.id} 本次压缩未完成，活节点原样保留: ${error.message}（job ${record.jobId}）`;
      if (CLOUD_GEN_DELIVERY_FAILURES.has(error.code)) console.warn(message);
      else console.error(message);
      // 云端的错误只剩一句文字（amsg-shared 的 `AI API error: <状态码> …`）；余额用完已由 Worker 换成 402
      if (/^AI API error: (429|503|529)\b/.test(error.message)) dropQueuedCompression(record.charId);
    }
    resume(record.charId);
  },
};
