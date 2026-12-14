import { throwIfAborted } from './abortSignal';
import { trackDateGeneration } from './dateAnalytics';

/** 与请求超时等传输层 AbortError 区分，避免把真实错误当成用户主动停止。 */
export class MeetingStoppedError extends Error {}

/** 普通见面和剧场的单轮请求。用户输入先落库，收到有效正文后才开始不可打断的回复写入。 */
export class MeetingGeneration {
    private readonly controller = new AbortController();
    readonly signal = this.controller.signal;
    private settled = false;

    constructor(readonly purpose: string) {}

    stop = (reason: '停止' | '退出'): boolean => {
        if (this.settled) return false;
        this.settled = true;
        this.controller.abort();
        trackDateGeneration(this.purpose, reason);
        return true;
    };

    finish(success: boolean): void {
        throwIfAborted(this.signal);
        if (this.settled) return;
        this.settled = true;
        trackDateGeneration(this.purpose, success);
    }

    /** 只用于读取和请求。部分中转和原生传输不能立即结束，停止后不再等它们返回。 */
    async wait<T>(task: Promise<T>): Promise<T> {
        let abort!: () => void;
        const cancelled = new Promise<never>((_, reject) => {
            abort = () => reject(new DOMException('已停止生成', 'AbortError'));
            this.signal.addEventListener('abort', abort, { once: true });
            if (this.signal.aborted) abort();
        });
        try {
            const result = await Promise.race([task, cancelled]);
            throwIfAborted(this.signal);
            return result;
        } finally {
            this.signal.removeEventListener('abort', abort);
        }
    }
}
