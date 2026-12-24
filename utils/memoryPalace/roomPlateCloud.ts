/**
 * 门牌整理走云端那条路：交出去 → 合并落库 → 接着交排队的。先问上一份、读快照、拼材料、交不出去时在本机做，
 * 在 roomPlates.ts；这里是请求怎么交、排队，和结果怎么合并。
 *
 * 合并留在本机：门牌本体在浏览器的 IndexedDB 里，与本机整理走同一处落库（roomPlates.ts 的 writePlateItems）。
 * 它要按快照对照当前门牌，所以交出去那一刻每个房间的条目编号随登记保存。
 * 同一个角色同时只跑一份，其余排队：后一份要看到前一份的结果，否则就是拿两份旧快照互相盖。
 */

import type { AmsgResultContext } from '../amsgResults';
import { parsePlateConsolidateResult } from '../amsgPlateJob';
import { cloudApiCallLogId, settleCloudApiCall } from '../apiCallLog';
import { clearCloudGenPending, readCloudGenPending, writeCloudGenPending } from '../cloudGen/pending';
import { CLOUD_GEN_OPEN_MAX_AGE_MS, isCloudGenJobClosed, noteClosedCloudGenJob } from '../cloudGen/registry';
import { DB } from '../db';
import { submitMemoryRequest, waitForCloudResult } from './cloudWork';
import { MemoryNodeDB, ROOM_PLATES_UPDATED_EVENT } from './db';
import type { LightLLMConfig } from './pipeline';
import {
  PLATE_LLM_MAX_TOKENS, PLATE_LLM_TEMPERATURE, type PlateLLMItem, type PlateMaterial, buildPlateMessages,
} from './roomPlateCore';
import { drainPlateQueue, plateApiMeta, snapshotPlateRooms, writePlateItems, type PlateSnapshotRoom } from './roomPlates';
import type { PlateRoom, RoomPlate } from './types';

const PURPOSE = 'memory-plate' as const;
const QUEUE = 'memory-plate-queue' as const;
const HEADER = '🚪 [RoomPlate:云端]';

/** 交任务时存进登记表的现场。不存正文。 */
export interface PlateCloudContext {
  rooms: PlateSnapshotRoom[];
  /** 只把这条事件盒总结沉淀进它所在的那块门牌；没有它就是四块全量整理 */
  boxSummaryId?: string;
}

// ─── 提交 ─────────────────────────────────────────────

/**
 * 交一次整理。`snapshotAt` 是 `plates` 读出来的时刻，落地时靠它认出模型没看到的本地修改。
 * 登记表里按盒子总结分开算，全量整理是另一件事：下一份交出去之后，判丢的这份晚到了照样能合并。
 */
export const submitPlateConsolidation = ({ charId, charName, userName, identityContext, plates, materials, llmConfig, snapshotAt, boxSummaryId }: {
  charId: string;
  charName: string;
  userName: string;
  identityContext: string;
  plates: RoomPlate[];
  materials: PlateMaterial[];
  llmConfig: LightLLMConfig;
  snapshotAt: number;
  boxSummaryId?: string;
}): Promise<'cloud' | 'busy' | 'local'> => submitMemoryRequest({
  purpose: PURPOSE,
  subject: boxSummaryId ?? 'all',
  char: { id: charId, name: charName },
  messages: buildPlateMessages({
    charName, userName, identityContext, materials,
    plates: plates.map((p) => ({ room: p.room, entries: p.entries.map((e) => e.text) })),
  }),
  params: { temperature: PLATE_LLM_TEMPERATURE, max_tokens: PLATE_LLM_MAX_TOKENS },
  api: llmConfig,
  apiMeta: plateApiMeta(charId, charName),
  snapshotAt,
  context: {
    rooms: snapshotPlateRooms(plates),
    ...(boxSummaryId ? { boxSummaryId } : {}),
  } satisfies PlateCloudContext,
});

// ─── 排队（上一份还没回来时先记下，回来后接着交） ──────

/**
 * 日常自动整理要做、但上一份还在云端跑所以没交的。一份一份按顺序来：后一份要看到前一份的结果，
 * 与本机逐个整理的次序相同。
 *   box  把一条事件盒总结沉淀进它所在房间的门牌。只记编号，轮到时现读，期间删掉的就不做了。
 *   all  四块全量整理。在飞的也是全量整理时照样排：它没看过之后新增的记忆，而回看起点已经往前走了。
 * started：正在做。之后新来的不能并进它，它已经读过库了，看不到新来的那份要整理的内容。
 */
export type PlateQueueItem = (
  | { kind: 'box'; summaryId: string; charName: string; userName?: string }
  | { kind: 'all'; sinceTs: number; extra?: Partial<Record<PlateRoom, string[]>>; charName: string; userName?: string }
) & { started?: true };

export const readPlateQueue = (charId: string): PlateQueueItem[] =>
  readCloudGenPending<PlateQueueItem[]>(QUEUE, charId) ?? [];
const writePlateQueue = (charId: string, queue: PlateQueueItem[]): void => {
  if (queue.length) writeCloudGenPending(QUEUE, charId, queue);
  else clearCloudGenPending(QUEUE, charId);
};

export const enqueuePlateWork = (charId: string, item: PlateQueueItem): void => {
  const queue = readPlateQueue(charId);
  const same = queue.find((other) => !other.started && (item.kind === 'box'
    ? other.kind === 'box' && other.summaryId === item.summaryId : other.kind === 'all'));
  if (!same) return writePlateQueue(charId, [...queue, item]);
  if (same.kind === 'box' || item.kind === 'box') return;
  // 已经排着一份全量的：两次消化的候选并在一起，回看起点取早的那个
  same.sinceTs = Math.min(same.sinceTs, item.sinceTs);
  for (const [room, lines] of Object.entries(item.extra ?? {}) as [PlateRoom, string[]][]) {
    same.extra = { ...same.extra, [room]: [...new Set([...(same.extra?.[room] ?? []), ...lines])] };
  }
  writePlateQueue(charId, queue);
};

/** 取队首的开始做。 */
export const startPlateWork = (charId: string): PlateQueueItem | undefined => {
  const [head, ...rest] = readPlateQueue(charId);
  if (head) writePlateQueue(charId, [{ ...head, started: true }, ...rest]);
  return head;
};

/** 队首的做完了（或已经交出去）就拿掉；没做成的留着。期间队列可能被清空。 */
export const finishPlateWork = (charId: string, done: boolean): void => {
  const [head, ...rest] = readPlateQueue(charId);
  if (head?.started) writePlateQueue(charId, done ? rest : [{ ...head, started: undefined }, ...rest]);
};

/** 位子空出来了：排队的接着交。在分发队列里调，不等它。调用前这一份的登记要已经有结论，否则会被当成还在跑。 */
export const resumePlateQueue = (charId: string): void => {
  if (!readPlateQueue(charId).length) return;
  void drainPlateQueue(charId)
    .catch((error) => console.warn(`${HEADER} 排队的门牌整理没能接着做，下次日常整理再来`, error));
};

/** 手动整理门牌之前：云端还在跑的等它合并完，再拿当前的门牌整理。 */
export const waitForCloudPlates = (charId: string, options: { signal?: AbortSignal; onWait?: () => void }): Promise<void> =>
  waitForCloudResult({ purpose: PURPOSE, charId }, options);

// ─── 落地 ─────────────────────────────────────────────

/** 这份结果还能不能用；不能用时返回原因。读库出错照抛，留着下次再落。 */
export const stalePlateReason = async (charId: string, boxSummaryId?: string): Promise<string | null> => {
  const char = await DB.getCharacter(charId);
  // 门牌没有就现造一块：不拦的话，删掉的角色会被一份晚到的结果重新长出四块门牌。
  if (!char) return '角色已不存在';
  if (!char.memoryPalaceEnabled) return '记忆宫殿已关闭';
  // 等结果期间要沉淀的那条总结被删了：它的内容不能换个形式留在门牌上。
  if (boxSummaryId && !await MemoryNodeDB.getById(boxSummaryId)) return '要沉淀的事件盒总结已被删除';
  return null;
};

/** 把整理结果合并落库，并让开着的门牌面板刷新：结果什么时候到，页面不知道。中途写库出错照抛。 */
export const mergePlateResult = async (charId: string, items: PlateLLMItem[], rooms: PlateSnapshotRoom[], snapshotAt: number): Promise<void> => {
  const updated = await writePlateItems(charId, items, rooms, snapshotAt);
  if (updated.length > 0) {
    window.dispatchEvent(new CustomEvent(ROOM_PLATES_UPDATED_EVENT, { detail: { charId, rooms: updated } }));
  }
};

/**
 * 旧格式的整理结果落地（任务种类 plate-consolidate，Worker 端是 worker/amsg/src/plateFire.ts）。门牌整理走代跑的
 * 登记表，前端不再交这种任务，但升级前交出去的可能还在跑、或躺在云端账本上没取。账本保留 28 天，代跑版门牌整理
 * 随正式版发布满 28 天后，这个函数、amsgResults.ts 里的分支、amsgPlateJob.ts、plateFire.ts 和 amsg:job
 * 命名空间可以一起删掉。
 *
 * 旧格式不在登记表里，处理过的留个编号挡重放：合并对每条保留下来的条目 sourceCount + 1，重放会让「印证 N 次」虚增。
 *
 * @returns 能不能销账。落库出错时抛出去，由分发口记成「账没销」，下次再来。
 */
export const applyPlateConsolidateResult = async (payload: unknown, context?: AmsgResultContext): Promise<boolean> => {
  const result = parsePlateConsolidateResult(payload);
  if (!result) {
    console.warn(`${HEADER} 结果形状认不出来，丢弃（字段：${payload && typeof payload === 'object' ? Object.keys(payload).join('、') : typeof payload}）`);
    return true;
  }
  const { jobId, charId, items, rooms, usage } = result;
  if (isCloudGenJobClosed(jobId)) return true;

  const reason = context?.createdAt && Date.now() - context.createdAt > CLOUD_GEN_OPEN_MAX_AGE_MS ? '结果已过期'
    : items.length === 0 ? '结果里没有条目'
      : await stalePlateReason(charId);
  if (reason) console.warn(`${HEADER} 丢弃一份整理结果：${reason}（job ${jobId}）`);
  else await mergePlateResult(charId, items, rooms, result.snapshotAt ?? 0);

  noteClosedCloudGenJob({ jobId, charId, purpose: PURPOSE });
  settleCloudApiCall({
    id: cloudApiCallLogId(jobId),
    ok: !reason,
    ...(usage?.promptTokens !== undefined ? { promptTokens: usage.promptTokens } : {}),
    ...(usage?.completionTokens !== undefined ? { completionTokens: usage.completionTokens } : {}),
  });
  return true;
};
