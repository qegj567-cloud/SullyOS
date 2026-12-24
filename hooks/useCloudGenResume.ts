import { useEffect, useRef } from 'react';
import { getGenerationState, runGeneration } from '../utils/generationRuns';
import { listCloudGenJobs, subscribeCloudGenJobs, updateCloudGenJob } from '../utils/cloudGen/registry';
import { awaitCloudGenRun, isCloudGenWindingDown } from '../utils/cloudGen/run';
import type { CloudGenJobRecord, CloudGenPurpose } from '../utils/cloudGen/types';

export interface CloudGenResumeTarget {
    /** 这份任务在原处的生成状态 key 和「生成中」那句话，与当初发起时相同。 */
    key: string;
    label: string;
    /** 接回来的这一轮落地后调用，context 是落地函数写回的登记上下文。 */
    onDone?: (context: unknown) => void;
}

/**
 * 页面打开时，把关掉之前交给云端的任务接回原处：在跑的继续显示生成中、可停止，失败的写明原因、可重试。
 * 页面开着期间落地的随手标成看过：结果就在眼前，不再弹「已完成 · 进入」。
 */
export function useCloudGenResume(purposes: readonly CloudGenPurpose[], describe: (record: CloudGenJobRecord) => CloudGenResumeTarget | null): void {
    const latest = useRef(describe);
    latest.current = describe;
    const which = purposes.join(',');
    useEffect(() => {
        const mine = () => listCloudGenJobs().filter(record => !record.seen && which.split(',').includes(record.purpose));
        const markSeen = (record: CloudGenJobRecord) => updateCloudGenJob(record.jobId, { seen: true });
        const markLandedSeen = () => mine().filter(record => record.status === 'landed').forEach(markSeen);
        // 新的在前：同一处有几份时显示最近那份，更早的失败不再提
        for (const record of mine().filter(r => r.status !== 'landed').sort((a, b) => b.submittedAt - a.submittedAt)) {
            const target = latest.current(record);
            if (!target || record.status === 'running' && isCloudGenWindingDown(record)) continue;
            if (getGenerationState(target.key).status !== 'idle') { if (record.status === 'failed') markSeen(record); continue; }
            void runGeneration(target.key, target.label, gen => awaitCloudGenRun(record, gen))
                .then(context => { if (context !== undefined) target.onDone?.(context); });
        }
        markLandedSeen();
        return subscribeCloudGenJobs(markLandedSeen);
    }, [which]);
}
