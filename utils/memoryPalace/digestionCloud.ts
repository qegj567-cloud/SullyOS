/**
 * 认知消化走云端那条路：交出去 → 结果先放进「待处理」 → 写回记忆、整理门牌、记消化日志。
 *
 * 只有 50 轮自动触发的交云端；手动的用户在等结果，留在本机。云端只调审视那一次模型，写回全在本机，
 * 与本机消化用同一份代码（digestion.ts 的 executeActions / finishDigestion）。
 *
 * 结果先存后写：分发队列里不能等向量请求。没处理完的留在「待处理」，下一次日常整理或消化开始前接着做。
 * 写回记忆之后先把产物记进「待处理」再往下走，中途被打断时不会把已经写过的动作再执行一遍。
 */

import { readStoredMemoryLightLlm } from '../apiSlots';
import { clearCloudGenPending, readCloudGenPending, writeCloudGenPending } from '../cloudGen/pending';
import { cancelCloudGenJob, getCloudGenJob, isCloudGenPendingSettled, markCloudGenPendingSettled, releaseCloudGenSlot } from '../cloudGen/registry';
import type { CloudGenJobRecord, CloudGenResultInfo } from '../cloudGen/types';
import { DB } from '../db';
import { submitMemoryRequest } from './cloudWork';
import { AnticipationDB, memoryEditKey, MemoryNodeDB } from './db';
import {
    buildDigestRequest, digestApiMeta, executeActions, finishDigestion, lockDigestion, MEMORY_DIGEST_FINISHED_EVENT,
    parseDigestResponse, type DigestIndex, type DigestMaterial, type ExecutedDigestion,
} from './digestion';
import { getEmbeddingConfig, resolveMemoryPalaceLlm, type LightLLMConfig } from './pipeline';
import { fnv1a32Hex } from './trace';
import type { Anticipation, MemoryNode } from './types';

const PURPOSE = 'memory-digest' as const;
const HEADER = '🧠 [Digest:云端]';
/** 写回连着失败这么多次就放弃这份结果，送审的记忆保持未整理，下次消化再审。 */
const MAX_FAILURES = 5;

type Ref = [id: string, key: string];

/** 交任务时存进登记表的现场，之后跟着正文搬进「待处理」。只存编号和内容指纹，不存正文。 */
export interface DigestionCloudContext {
    charName: string;
    userName?: string;
    /** 写回后要不要让聊天页弹结果窗 */
    announce: boolean;
    /** 送审的条目，下标就是提示词里的编号（A0、U3 …） */
    refs: Record<keyof DigestIndex, Ref[]>;
}

export interface PendingDigestion {
    jobId: string;
    content: string;
    finishReason?: string;
    /** 读送审材料的时刻 */
    snapshotAt: number;
    context: DigestionCloudContext;
    /** 记忆已经写回，只剩后半程 */
    executed?: ExecutedDigestion;
    failures?: number;
}

/** 用户改过就不算数。所属事件盒和便利贴标记不进提示词，后台自己会改，不比。 */
const nodeKeyOf = (node: MemoryNode): string => fnv1a32Hex(memoryEditKey({ ...node, eventBoxId: undefined, pinnedUntil: undefined }));
/** 回看的经历和期盼只比正文：经历的房间后台会挪，期盼满 7 天会自动变成锚点。 */
const contentKeyOf = ({ content }: { content: string }): string => fnv1a32Hex(content);

// ─── 提交 ─────────────────────────────────────────────

/** 返回 true = 已在云端跑，本机这一轮到此为止；false = 照常在本机消化。 */
export async function submitDigestionToCloud({ charId, charName, charPersona, userName, material, llmConfig, snapshotAt, announce }: {
    charId: string;
    charName: string;
    charPersona: string;
    userName?: string;
    material: DigestMaterial & { recentContext: MemoryNode[] };
    llmConfig: LightLLMConfig;
    snapshotAt: number;
    announce: boolean;
}): Promise<boolean> {
    const refs = <T extends { id: string }>(items: T[], keyOf: (item: T) => string): Ref[] => items.map(item => [item.id, keyOf(item)]);
    return await submitMemoryRequest({
        purpose: PURPOSE,
        char: { id: charId, name: charName },
        ...buildDigestRequest(charName, charPersona, material, userName),
        api: llmConfig,
        apiMeta: digestApiMeta(charId, charName),
        snapshotAt,
        context: {
            charName, userName, announce,
            refs: {
                A: refs(material.atticNodes, nodeKeyOf), W: refs(material.anticipations, contentKeyOf),
                S: refs(material.studyNodes, nodeKeyOf), U: refs(material.userRoomNodes, nodeKeyOf),
                R: refs(material.selfRoomNodes, nodeKeyOf), E: refs(material.recentEpisodes, contentKeyOf),
            },
        } satisfies DigestionCloudContext,
    }) !== 'local';
}

/**
 * 开始一次消化之前，先了结云端那一份。返回 false = 这次不用往下走。
 * 已经回来的先写回；还在跑的，自动触发的让路，手动的撤掉它在本机跑，晚到的结果由已落地底账挡住。
 */
export async function clearCloudDigestion(charId: string, manual: boolean): Promise<boolean> {
    await settleCloudDigestion(charId);
    const job = getCloudGenJob(charId, PURPOSE);
    if (manual) {
        // 写回一直没成的那份不留了：手动这次会重新审视同一批记忆，之后再写回就是整理两遍
        if (!readCloudGenPending<PendingDigestion>(PURPOSE, charId)?.executed) clearCloudGenPending(PURPOSE, charId);
        if (job?.status === 'running') void cancelCloudGenJob(job.jobId);
        return true;
    }
    return await releaseCloudGenSlot(charId, PURPOSE) && !readCloudGenPending(PURPOSE, charId);
}

// ─── 落地 ─────────────────────────────────────────────

/** 落地函数用：把正文放进「待处理」。写不进去会抛出，结果不销账、下次上线再落。 */
export function stashDigestionResult(content: string, finishReason: string | undefined, record: CloudGenJobRecord): void {
    writeCloudGenPending(PURPOSE, record.charId, {
        jobId: record.jobId, content, finishReason, snapshotAt: record.snapshotAt, context: record.context as DigestionCloudContext,
    } satisfies PendingDigestion);
}

/** 把「待处理」的那份做完。没有待处理的立即返回；锁被占时留着，下次再来。 */
export async function settleCloudDigestion(charId: string): Promise<void> {
    if (!readCloudGenPending(PURPOSE, charId)) return;
    const run = async () => {
        const pending = readCloudGenPending<PendingDigestion>(PURPOSE, charId);
        const unlock = pending && lockDigestion(charId);
        if (!unlock) return;
        try {
            if (!isCloudGenPendingSettled(pending.jobId)) await settle(charId, pending);
            markCloudGenPendingSettled(pending.jobId);
            clearCloudGenPending(PURPOSE, charId);
        } catch (error) {
            const latest = readCloudGenPending<PendingDigestion>(PURPOSE, charId) ?? pending;
            const failures = (latest.failures ?? 0) + 1;
            if (failures >= MAX_FAILURES) {
                clearCloudGenPending(PURPOSE, charId);
                console.error(`${HEADER} 审视结果连续 ${failures} 次没能写回，已放弃，下次消化重新审视（job ${pending.jobId}）`, error);
            } else {
                writeCloudGenPending(PURPOSE, charId, { ...latest, failures });
                console.warn(`${HEADER} 审视结果没能写回，留着下次再处理（第 ${failures} 次）`, error);
            }
        } finally {
            unlock();
        }
    };
    // 消化锁只在本页有效；开着几个标签页时按角色排队，后到的重读一遍。
    await (typeof navigator !== 'undefined' && navigator.locks?.request
        ? navigator.locks.request(`sully-memory-digest-cloud:${charId}`, run)
        : run());
}

/** 送审的条目里还在、且没被改过的那些。改过、删掉的不参与写回，保持未整理，下一轮再审。 */
async function loadIntactMaterial({ refs }: DigestionCloudContext): Promise<DigestMaterial> {
    const pick = async <T>(items: Ref[], load: (id: string) => Promise<T | undefined>, keyOf: (item: T) => string): Promise<T[]> =>
        (await Promise.all(items.map(async ([id, key]) => {
            const item = await load(id);
            return item && keyOf(item) === key ? [item] : [];
        }))).flat();
    const nodes = (items: Ref[]) => pick(items, MemoryNodeDB.getById, nodeKeyOf);
    return {
        atticNodes: await nodes(refs.A), studyNodes: await nodes(refs.S),
        userRoomNodes: await nodes(refs.U), selfRoomNodes: await nodes(refs.R),
        recentEpisodes: await pick(refs.E, MemoryNodeDB.getById, contentKeyOf),
        // 已经有结局的期盼不再动
        anticipations: (await pick<Anticipation>(refs.W, AnticipationDB.getById, contentKeyOf))
            .filter(ant => ant.status === 'active' || ant.status === 'anchor'),
    };
}

/** 正常返回 = 这份处理完了（含判定作废）；抛错 = 留着重试。调用方持消化锁。 */
async function settle(charId: string, pending: PendingDigestion): Promise<void> {
    const { jobId, content, finishReason, snapshotAt, context } = pending;
    const { charName, userName, refs } = context;
    const char = await DB.getCharacter(charId);
    if (!char?.memoryPalaceEnabled) {
        console.warn(`${HEADER} 丢弃一份审视结果：${char ? '记忆宫殿已关闭' : '角色已不存在'}（job ${jobId}）`);
        return;
    }
    const material = await loadIntactMaterial(context);
    let { executed } = pending;
    if (!executed) {
        const index = Object.fromEntries(Object.entries(refs).map(([letter, items]) => [letter, items.map(([id]) => id)])) as DigestIndex;
        let actions;
        try {
            actions = parseDigestResponse({ choices: [{ message: { content }, finish_reason: finishReason }] }, index);
        } catch (error) {
            // 与本机自动消化失败一样：什么都不标记，送审的记忆等下一个 50 轮
            console.warn(`${HEADER} 审视结果不能用（job ${jobId}）`, error);
            return;
        }
        const intact = new Set(Object.values(material).flatMap((items: { id: string }[]) => items.map(item => item.id)));
        executed = await executeActions(actions.filter(action => intact.has(action.id)), charId, material);
        writeCloudGenPending(PURPOSE, charId, { ...pending, executed });
    }
    const result = await finishDigestion({
        charId, charName, userName, trigger: 'auto', material, executed,
        llmConfig: resolveMemoryPalaceLlm(readStoredMemoryLightLlm()),
        embeddingConfig: getEmbeddingConfig((char as { embeddingConfig?: unknown }).embeddingConfig) ?? undefined,
        digestedAt: snapshotAt, reportId: `dr_${jobId}`,
    });
    if (context.announce && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(MEMORY_DIGEST_FINISHED_EVENT, { detail: { charId, result } }));
    }
}
