/** 记忆整理各环节上云共用的两件事：交任务、整体撤回。 */

import { clearCloudGenPending, listCloudGenPendingChars } from '../cloudGen/pending';
import { cancelCloudGenJob, getCloudGenJob, listCloudGenJobs } from '../cloudGen/registry';
import type { CloudGenPurpose, CloudGenSubmitInput } from '../cloudGen/types';
import { dropPlateWork } from './roomPlateCloud';

const MEMORY_PURPOSES: readonly CloudGenPurpose[] = ['memory-extract', 'memory-compress', 'memory-digest'];

/** 'cloud' 已交出；'busy' 这个角色这一环已有一份在跑；'local' 没交上，照常在本机跑。 */
export async function submitMemoryRequest(input: CloudGenSubmitInput): Promise<'cloud' | 'busy' | 'local'> {
    try {
        const { trySubmitCloudGeneration } = await import('../cloudGen/submit');
        return (await trySubmitCloudGeneration(input)).route;
    } catch (error) {
        console.warn(`🏰 [MemoryCloud] ${input.purpose} 交云端出错`, error);
        // 交到一半出错时登记可能已经写下：那份按在飞算，本机不再跑第二遍。
        return getCloudGenJob(input.char.id, input.purpose)?.status === 'running' ? 'cloud' : 'local';
    }
}

/** 关掉这个角色的记忆宫殿、清空宫殿时：没处理完的结果清掉，在飞的撤回。不给 charId 就是全部角色。 */
export function dropCloudMemoryWork(charId?: string): void {
    for (const purpose of MEMORY_PURPOSES) {
        for (const id of charId ? [charId] : listCloudGenPendingChars(purpose)) clearCloudGenPending(purpose, id);
    }
    for (const job of listCloudGenJobs()) {
        if (MEMORY_PURPOSES.includes(job.purpose) && (!charId || job.charId === charId)) void cancelCloudGenJob(job.jobId);
    }
    dropPlateWork(charId);
}
