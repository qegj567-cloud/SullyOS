/**
 * 认知消化走云端那条路：交出去 → 结果先放进「待处理」 → 写回记忆、整理门牌、记消化日志。
 *
 * 只有 50 轮自动触发的交云端；手动的用户在等结果，在本机审视，云端正好有一份时先等它、再审剩下的。
 * 云端只调审视那一次模型，写回全在本机，与本机消化用同一份代码（digestion.ts 的 executeActions / finishDigestion）。
 *
 * 结果怎么存、没处理完怎么办见 cloudWork.ts。写回记忆之后先把产物记进「待处理」再往下走，中途被打断时
 * 不会把已经写过的动作再执行一遍。
 */

import { readStoredMemoryLightLlm } from '../apiSlots';
import { writeCloudGenPending } from '../cloudGen/pending';
import { askCloudGenSlot } from '../cloudGen/registry';
import { DB } from '../db';
import {
    hasPendingResult, settleHeldResult, submitMemoryRequest, takeCloudResult, withMemoryWork, type PendingResult, type SettleOutcome,
} from './cloudWork';
import { AnticipationDB, memoryEditKey, MemoryNodeDB } from './db';
import {
    buildDigestRequest, digestApiMeta, executeActions, finishDigestion, lockDigestion, MEMORY_DIGEST_FINISHED_EVENT,
    parseDigestResponse, type DigestIndex, type DigestMaterial, type DigestResult, type ExecutedDigestion,
} from './digestion';
import { getEmbeddingConfig, resolveMemoryPalaceLlm, type LightLLMConfig } from './pipeline';
import { fnv1a32Hex } from './trace';
import type { Anticipation, MemoryNode } from './types';

const PURPOSE = 'memory-digest' as const;
const HEADER = '🧠 [Digest:云端]';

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

export interface PendingDigestion extends PendingResult {
    content: string;
    finishReason?: string;
    /** 读送审材料的时刻 */
    snapshotAt: number;
    context: DigestionCloudContext;
    /** 记忆已经写回，只剩后半程 */
    executed?: ExecutedDigestion;
}

/** 云端那次消化的产出，等在原处的手动消化拿它接着审。 */
export interface CloudDigestion {
    result: DigestResult;
    /** 这次审过的条目，和写回时新长出来的（化解、困惑、期盼）。手动消化不再审它们 */
    reviewed: ReadonlySet<string>;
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

/** 自动消化开始之前，先了结云端那一份：已经回来的写回；还在跑（含问不到）、没写成的让路，返回 false。 */
export async function clearCloudDigestion(charId: string): Promise<boolean> {
    if (!(await settleCloudDigestion(charId)).done) return false;
    if ((await askCloudGenSlot({ purpose: PURPOSE, charId }))?.status === 'running') return false;
    return (await settleCloudDigestion(charId)).done; // 问的时候刚落地的
}

/** 手动消化开始之前先了结云端那一份，返回它的产出。写不回去时抛出原因。 */
export const takeCloudDigestion = (charId: string, options: { signal?: AbortSignal; onWait?: () => void }): Promise<CloudDigestion | undefined> =>
    takeCloudResult<CloudDigestion>({ purpose: PURPOSE, charId }, () => settleCloudDigestion(charId), options);

// ─── 落地 ─────────────────────────────────────────────

/** 把「待处理」的那份做完。没有待处理的立即返回；消化锁被占时留着，下次再来。 */
export async function settleCloudDigestion(charId: string): Promise<SettleOutcome> {
    if (!hasPendingResult(PURPOSE, charId)) return { done: true };
    return withMemoryWork(PURPOSE, charId, lockDigestion, () =>
        settleHeldResult<PendingDigestion>(PURPOSE, charId, pending => settle(charId, pending)));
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

/** 这个角色现在的全部记忆和期盼，期间刚好提取入库的（带 addedAt）能认出来 */
const allEntries = async (charId: string): Promise<{ id: string; addedAt?: number }[]> =>
    [...await MemoryNodeDB.getByCharId(charId), ...await AnticipationDB.getByCharId(charId)];

/** 正常返回 = 这份处理完了，判定作废的没有返回值；抛错 = 留着重试。调用方持消化锁。 */
async function settle(charId: string, pending: PendingDigestion): Promise<CloudDigestion | undefined> {
    const { jobId, content, finishReason, snapshotAt, context } = pending;
    const { charName, userName, refs } = context;
    const char = await DB.getCharacter(charId);
    if (!char?.memoryPalaceEnabled) {
        console.warn(`${HEADER} 丢弃一份审视结果：${char ? '记忆宫殿已关闭' : '角色已不存在'}（job ${jobId}）`);
        return;
    }
    const material = await loadIntactMaterial(context);
    const intact = new Set(Object.values(material).flatMap((items: { id: string }[]) => items.map(item => item.id)));
    const before = new Set((await allEntries(charId)).map(({ id }) => id));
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
        executed = await executeActions(actions.filter(action => intact.has(action.id)), charId, material);
        writeCloudGenPending(PURPOSE, charId, { ...pending, executed });
    }
    const produced = (await allEntries(charId)).filter(({ id, addedAt }) => !before.has(id) && addedAt === undefined);
    const reviewed = new Set([...intact, ...produced.map(({ id }) => id)]);
    const result = await finishDigestion({
        charId, charName, userName, trigger: 'auto', material, executed,
        llmConfig: resolveMemoryPalaceLlm(readStoredMemoryLightLlm()),
        embeddingConfig: getEmbeddingConfig((char as { embeddingConfig?: unknown }).embeddingConfig) ?? undefined,
        digestedAt: snapshotAt, reportId: `dr_${jobId}`,
    });
    if (context.announce && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(MEMORY_DIGEST_FINISHED_EVENT, { detail: { charId, result } }));
    }
    return { result, reviewed };
}
