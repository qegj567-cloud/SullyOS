import { trackDateGeneration } from './dateAnalytics';
import { GenerationTurn } from './generationRuns';
import { bindLlmRetryNotice } from './llmRetryNotice';

/** 与请求超时等传输层 AbortError 区分，避免把真实错误当成用户主动停止。 */
export class MeetingStoppedError extends Error {}

/** 普通见面和剧场的单轮请求。用户输入先落库，收到有效正文后才开始不可打断的回复写入。 */
export class MeetingGeneration extends GenerationTurn {
    /** retryKey：等自动重试时，界面按它取提示（hooks/useLlmRetryNotice.ts）。 */
    constructor(readonly purpose: string, retryKey?: string) {
        super();
        if (retryKey) bindLlmRetryNotice(this.signal, retryKey);
    }

    stop = (reason: '停止' | '退出'): boolean => {
        if (!this.abort()) return false;
        trackDateGeneration(this.purpose, reason);
        return true;
    };

    finish(success: boolean): void {
        if (this.commit()) trackDateGeneration(this.purpose, success);
    }
}
