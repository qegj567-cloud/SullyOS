// 自定义 App 写回主应用：执行、记账、撤销。设计见 docs/custom-apps.md「写入」「写入记录与撤销」。
// 能不能写、要不要问在 hostApi.ts，每个目标收什么内容在 writeTargets.ts。
//
// 加一个新目标：WRITE_EXECUTORS 加一项（和 writeTargets.ts 的 WRITE_TARGET_RULES 成对），它产生的新数据种类在
// EFFECT_DELETERS 加删除函数。写出去的数据都带来源标记 initiatedBy（哪个 App、哪个入口、哪一笔），
// 后续流程拿它再生成别的东西时用 recordWriteEffect 挂到同一笔账上，撤销时一起删。
// 哔哔动态是样板：角色和路人的评论、角色私聊里的记忆卡由哔哔的落库函数（utils/friendFeedEmotion.ts）挂上来。
import { AppID, type Anniversary, type BankTransaction, type CharacterProfile, type LifeRecord, type MemoryFragment, type Worldbook } from '../../types';
import { isAppDisabled } from '../disabledApps';
import { DB, openDB } from '../db';
import { deleteMemoryNode } from '../memoryPalace/deleteMemoryNode';
import { MemoryNodeDB } from '../memoryPalace/db';
import { getEmbeddingConfig, getRemoteVectorConfig } from '../memoryPalace/pipeline';
import type { MemoryNode } from '../memoryPalace/types';
import { vectorizeAndStore } from '../memoryPalace/vectorStore';
import { deleteFriendComment, deleteFriendPost, publishFriendPost, PUBLIC_FRIEND_FEED, readFriendFeed } from '../friendFeed';
import { htmlToText } from '../htmlPrompt';
import { notifyTimeContractChanged } from '../timeContract';
import { resolveWorldbookCategoryMeta } from '../worldbook';
import { CUSTOM_APP_MESSAGE_SOURCE } from './chatMessage';
import type { CustomAppWriteRequest } from './hostApi';
import { HostApiError } from './protocol';
import { CUSTOM_APP_MEMORY_MOOD, type CustomAppOwnWorldbookEntry, type CustomAppWriteEffect, type CustomAppWriteOrigin, type CustomAppWriteRecord, type CustomAppWriteTarget } from './types';
import { WRITE_LIFE_CATEGORIES, type WriteLifeCategory } from './writeTargets';

/** 私聊里有 App 写进来或撤销掉的消息时发，开着的私聊页据此重读。detail.charId 是哪个角色的私聊。 */
export const CUSTOM_APP_CHAT_CHANGED_EVENT = 'custom-app-chat-changed';

/**
 * 私聊以外的数据被 App 写进来或撤销掉时发，detail 是 CustomAppDataChange。写库已经做完，监听的一方只更新内存和随之而来的连带：
 * 角色和世界书在 OSContext 里常驻内存，靠它接；银行、生活记录、时光契约的页面打开时才从库里读，
 * 写入和撤销发生时它们没有挂着（运行 App 时、在应用管理里撤销时，前台都只有那一个 App）。
 */
export const CUSTOM_APP_DATA_CHANGED_EVENT = 'custom-app-data-changed';
export type CustomAppDataChange =
  /** characters：同一个事务里挂上了这一条的角色（worldbook.character），只新增不挂的没有 */
  | { kind: 'worldbook.added'; book: Worldbook; characters?: CharacterProfile[] }
  /** characters：同一个事务里去掉了这条挂载的角色 */
  | { kind: 'worldbook.removed'; id: string; characters: CharacterProfile[] }
  // 角色是整份存的，内存里那份再整份存回去会盖掉库里这一笔，所以带上改了哪一条，由 OSContext 并进内存再存一次
  | { kind: 'memory.added'; charId: string; memory: MemoryFragment }
  | { kind: 'memory.removed'; charId: string; memoryId: string }
  | { kind: 'bank' | 'life' | 'anniversary' };

const dataChanged = (change: CustomAppDataChange) => {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<CustomAppDataChange>(CUSTOM_APP_DATA_CHANGED_EVENT, { detail: change }));
};

export interface CustomAppWriteContext {
  app: { id: string; name: string };
  request: CustomAppWriteRequest;
  /** 这笔写入的编号，写出去的数据用它标来源。 */
  writeId: string;
}

const originOf = ({ app, request, writeId }: CustomAppWriteContext): CustomAppWriteOrigin => ({ appId: app.id, purposeId: request.purpose.id, writeId });

/** 私聊变了：开着的私聊页重读，云端快照打脏（同私聊页删一条消息、协同工作转发到私聊）。 */
async function chatChanged(charId: string): Promise<void> {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CUSTOM_APP_CHAT_CHANGED_EVENT, { detail: { charId } }));
  try {
    const [char, userProfile, groups] = await Promise.all([DB.getCharacter(charId), DB.getUserProfile(), DB.getGroups()]);
    if (!char || !userProfile) return;
    // 不在 React 里，同应用内锁那条路从本机设置读实时配置
    const [{ markAmsgStateDirty }, { loadRealtimeConfigFromLocalStorage }] = await Promise.all([import('../amsgStateSync'), import('../activeMsgRuntime')]);
    markAmsgStateDirty({ char, userProfile, groups, realtimeConfig: loadRealtimeConfigFromLocalStorage() });
  } catch (error) {
    // 本地已经写好了，云端快照下一轮聊天时还会刷新
    console.warn('[customApps] 写入后没能给云端快照打脏', error);
  }
}

/** 往私聊写一条消息。身份、类型、附加字段全由宿主填：有几种附加标记会让消息在界面上隐藏、却照样发给模型，不能收 App 给的值。 */
async function saveChatMessage(context: CustomAppWriteContext, type: 'text' | 'html_card', content: string, extra: Record<string, unknown> = {}): Promise<CustomAppWriteEffect[]> {
  const charId = context.request.characterId!;
  const id = await DB.saveMessage({
    charId,
    role: context.request.purpose.as === 'character' ? 'assistant' : 'user',
    type,
    content,
    metadata: { source: CUSTOM_APP_MESSAGE_SOURCE, initiatedBy: originOf(context), ...extra },
  });
  await chatChanged(charId);
  return [{ kind: 'message', id: String(id) }];
}

/**
 * 在一个事务里改角色的日度记忆。角色是整份存的，读出来改完再整份存回去的话，中间别处存一次角色就会把这一笔盖掉。
 * 角色不在了返回 false。
 */
async function mutateMemories(charId: string, change: (memories: MemoryFragment[]) => MemoryFragment[]): Promise<boolean> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('characters', 'readwrite');
    const store = tx.objectStore('characters');
    let found = false;
    const request = store.get(charId);
    request.onsuccess = () => {
      const character = request.result as CharacterProfile | undefined;
      if (!character) return;
      found = true;
      store.put({ ...character, memories: change(character.memories || []) });
    };
    tx.oncomplete = () => resolve(found);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('日度记忆保存失败'));
  });
}

/** 角色还在不在。授权名单里的角色可能已经被删了，写进去就是没有主人的数据。 */
const requireCharacter = async (charId: string | undefined) => {
  if (charId === undefined || !(await DB.getCharacter(charId))) throw new HostApiError('character_not_granted');
};
const noCheck = async () => {};

/**
 * 记忆宫殿能不能写：角色还在、开了记忆宫殿、配好了向量模型，返回向量模型的配置。
 * 和 memory.recall 报 unavailable 的判定是同一套（pipeline.ts 的 injectMemoryPalace）。
 */
async function palaceEmbeddingConfig(charId: string | undefined) {
  const character = charId === undefined ? undefined : await DB.getCharacter(charId);
  if (!character) throw new HostApiError('character_not_granted');
  const config = character.memoryPalaceEnabled ? getEmbeddingConfig(character.embeddingConfig) : null;
  if (!config) throw new HostApiError('unavailable');
  return config;
}

/**
 * 写之前的检查：目标这一侧的前提（读库）。宿主在消耗名额、弹确认之前先跑一次（hostApi.ts），不满足就直接拒；
 * 写库前再跑一次，因为确认框挂着的时候角色可能被删、数据可能变了。
 */
const WRITE_PRECHECKS: Record<CustomAppWriteTarget, (characterId: string | undefined) => Promise<void>> = {
  'chat.text': requireCharacter,
  'chat.html': requireCharacter,
  'worldbook.entry': noCheck,
  'worldbook.character': requireCharacter,
  'memory.daily': requireCharacter,
  'memory.palace': async (characterId) => { await palaceEmbeddingConfig(characterId); },
  'bank.transaction': noCheck,
  'life.record': noCheck,
  'calendar.anniversary': requireCharacter,
  // 公共广场是第一次打开哔哔时建的，旧生活圈的真实内容阅读授权也在那一步定下；没打开过就不替用户走这一步
  'feed.post': async () => {
    if (isAppDisabled(AppID.FriendFeed) || !(await readFriendFeed()).publicFeed) throw new HostApiError('unavailable');
  },
};

export const checkCustomAppWrite = (target: CustomAppWriteTarget, characterId: string | undefined): Promise<void> => WRITE_PRECHECKS[target](characterId);

/** 世界书两种目标共用的新条目：同世界书编辑页新建词条，沿用那本书的外层分组和整本开关，其余是编辑页的默认值，启用场景是全部场景。 */
async function newWorldbookEntry(context: CustomAppWriteContext): Promise<Worldbook> {
  const { book: category, title, keywords, content } = context.request.fields;
  const key = keywords ? keywords.split('\n') : [];
  const now = Date.now();
  return {
    id: `wb-app-${crypto.randomUUID()}`,
    title,
    content,
    category,
    ...resolveWorldbookCategoryMeta(await DB.getAllWorldbooks(), category),
    disable: false,
    constant: key.length === 0,
    key,
    keysecondary: [],
    selective: false,
    selectiveLogic: 0,
    position: 1,
    depth: 4,
    role: 0,
    order: 100,
    scanDepth: 4,
    useProbability: false,
    probability: 100,
    caseSensitive: false,
    matchWholeWords: false,
    createdAt: now,
    updatedAt: now,
    initiatedBy: originOf(context),
  };
}

/** 每个开放了的目标怎么写，返回这次产生的数据。App 只给内容，其余字段（编号、时间、来源、分组、开关）都在这里由宿主填。 */
export const WRITE_EXECUTORS: Record<CustomAppWriteTarget, (context: CustomAppWriteContext) => Promise<CustomAppWriteEffect[]>> = {
  'chat.text': (context) => saveChatMessage(context, 'text', context.request.fields.text),
  'chat.html': (context) => {
    // html 已经由宿主消毒（writeHtml.ts）。发给模型的文字摘要从它算，同咖啡厅值班卡：content 和 htmlTextPreview 放同一份。
    // htmlImageUrls 给渲染时的内容策略放行（utils/htmlCardDocument.ts）。
    const html = context.request.fields.html;
    const preview = context.request.card?.textPreview ?? htmlToText(html);
    return saveChatMessage(context, 'html_card', preview || '[HTML卡片]', {
      htmlSource: html,
      htmlTextPreview: preview,
      htmlImageUrls: context.request.card?.imageUrls ?? [],
    });
  },
  'worldbook.entry': async (context) => {
    const book = await newWorldbookEntry(context);
    await DB.saveWorldbook(book);
    dataChanged({ kind: 'worldbook.added', book });
    return [{ kind: 'worldbook', id: book.id }];
  },
  'worldbook.character': async (context) => {
    const book = await newWorldbookEntry(context);
    // 条目和角色身上的挂载副本在同一个事务里写；角色在确认框挂着时被删了就整笔不写
    const character = await DB.addWorldbookMounted(book, context.request.characterId!);
    if (!character) throw new HostApiError('character_not_granted');
    dataChanged({ kind: 'worldbook.added', book, characters: [character] });
    return [{ kind: 'worldbook', id: book.id }];
  },
  'memory.daily': async (context) => {
    const charId = context.request.characterId!;
    const memory: MemoryFragment = {
      id: `mem-app-${crypto.randomUUID()}`,
      date: context.request.fields.date,
      summary: context.request.fields.content,
      // 独有的 mood：自动归档的合并和强制归档的替换都不碰它。不带 palaceMemoryId，不进记忆宫殿。
      mood: CUSTOM_APP_MEMORY_MOOD,
      initiatedBy: originOf(context),
    };
    // 授权名单里的角色可能已经被删了
    if (!await mutateMemories(charId, (memories) => [...memories, memory])) throw new HostApiError('character_not_granted');
    dataChanged({ kind: 'memory.added', charId, memory });
    return [{ kind: 'memory', id: JSON.stringify([charId, memory.id]) }];
  },
  'memory.palace': async (context) => {
    const charId = context.request.characterId!;
    const embeddingConfig = await palaceEmbeddingConfig(charId);
    const now = Date.now();
    // 房间、重要度、情绪用提取时模型没给出这几项的兜底值（extraction.ts），不为一条外部写入另调模型分类。
    // origin 记成 system（同交换日记入宫）：日度档案的缺口回填只认聊天提取的节点，不会替它补一条日度记忆。
    // 节点上没有记来源的字段，哪个 App 写的只记在写入记录里。
    const node: MemoryNode = {
      id: `mn_app_${crypto.randomUUID()}`,
      charId,
      content: context.request.fields.content,
      room: 'living_room',
      tags: [],
      importance: 5,
      mood: 'neutral',
      embedded: false,
      createdAt: now,
      lastAccessedAt: now,
      accessCount: 0,
      pinnedUntil: null,
      eventBoxId: null,
      origin: 'system',
    };
    // 向量请求在这里（用户放行之后）才发。节点和向量同一个事务写，开了云端向量时本机写成后再同步。
    let embedded = false;
    let storedIds: string[];
    try {
      ({ storedIds } = await vectorizeAndStore([node], embeddingConfig, getRemoteVectorConfig(), {
        commit: (entries) => {
          embedded = true;
          return MemoryNodeDB.saveVectorizedMany(entries);
        },
      }));
    } catch (error) {
      // 向量请求失败（网络、额度、返回不完整）时什么都没写
      if (!embedded) throw new HostApiError('model_failed');
      throw error;
    }
    // 和已有记忆太像被跳过：什么都没写，不记账
    if (!storedIds.includes(node.id)) throw new HostApiError('duplicate');
    return [{ kind: 'memory_node', id: node.id }];
  },
  'bank.transaction': async (context) => {
    const { type, amount, note, date } = context.request.fields;
    // 同银行手动记账；分类同角色代记写的那一笔
    const transaction: BankTransaction = {
      id: `tx-app-${crypto.randomUUID()}`,
      type: type === 'income' ? 'income' : 'expense',
      amount: Number(amount),
      category: 'general',
      note,
      timestamp: Date.now(),
      dateStr: date,
      initiatedBy: originOf(context),
    };
    await DB.saveTransaction(transaction);
    dataChanged({ kind: 'bank' });
    return [{ kind: 'bank_transaction', id: transaction.id }];
  },
  'life.record': async (context) => {
    const { category, content, date } = context.request.fields;
    const module = category as WriteLifeCategory;
    const { kind, field } = WRITE_LIFE_CATEGORIES[module];
    // 用户在确认框里点了放行，按用户自己记的算（recordedBy 'user'、已确认），不走角色代记的卡片复核
    const record: LifeRecord = {
      id: `life-app-${crypto.randomUUID()}`,
      module,
      kind,
      date,
      timestamp: Date.now(),
      payload: { [field]: content },
      recordedBy: 'user',
      reviewStatus: 'confirmed',
      initiatedBy: originOf(context),
    };
    await DB.saveLifeRecord(record);
    dataChanged({ kind: 'life' });
    return [{ kind: 'life_record', id: record.id }];
  },
  'calendar.anniversary': async (context) => {
    // 同时光契约新建纪念日，日期类型默认「单次」，不带约定
    const record: Anniversary = {
      id: crypto.randomUUID(),
      title: context.request.fields.title,
      date: context.request.fields.date,
      kind: 'once',
      charId: context.request.characterId!,
      initiatedBy: originOf(context),
    };
    await DB.saveAnniversary(record);
    anniversaryChanged();
    return [{ kind: 'anniversary', id: record.id }];
  },
  'feed.post': async (context) => {
    // 同发帖页发一条纯文字动态：用户的主号、公共广场、不带图。发出去之后给关注用户的角色排上通知，和用户手发一样。
    // 哔哔页面、桌面组件、全局提醒听哔哔自己的刷新事件（publishFriendPost 里已经发过）。
    const user = await DB.getUserProfile();
    const id = await publishFriendPost(PUBLIC_FRIEND_FEED, user?.name || '我', context.request.fields.text, undefined, [], 'main', originOf(context));
    return [{ kind: 'friend_post', id }];
  },
};

function anniversaryChanged() {
  if (typeof window !== 'undefined') notifyTimeContractChanged();
  dataChanged({ kind: 'anniversary' });
}

/** 撤销时每种数据怎么删。已经不在了的当作删掉了。 */
export const EFFECT_DELETERS: Record<string, (id: string) => Promise<void>> = {
  message: async (id) => {
    const message = await DB.getMessageById(Number(id));
    if (!message) return;
    await DB.deleteMessages([message.id]);
    await chatChanged(message.charId);
  },
  // 同世界书删词条：同一个事务里从挂载了它的角色身上去掉
  worldbook: async (id) => {
    const { characters } = await DB.mutateWorldbooks([id], null);
    dataChanged({ kind: 'worldbook.removed', id, characters });
  },
  memory: async (id) => {
    const [charId, memoryId] = JSON.parse(id) as [string, string];
    await mutateMemories(charId, (memories) => memories.filter((memory) => memory.id !== memoryId));
    dataChanged({ kind: 'memory.removed', charId, memoryId });
  },
  // 同记忆宫殿删一条记忆：节点、向量、关联边、事件盒里的引用在一个事务里删，开了云端向量的顺带删云端。
  // App 写的节点不会被日度档案关联（关联只由聊天提取和剧情转化当场建），万一有，选 keep：只断开关联、留下档案，档案是用户那边的记录。
  // 用户自己删掉了的返回 null，当作删掉了。
  memory_node: async (id) => {
    await deleteMemoryNode(id, { archiveChoice: 'keep', remoteVectorConfig: getRemoteVectorConfig() });
  },
  bank_transaction: async (id) => {
    await DB.deleteTransaction(id);
    dataChanged({ kind: 'bank' });
  },
  life_record: async (id) => {
    await DB.deleteLifeRecord(id);
    dataChanged({ kind: 'life' });
  },
  // 同时光契约删纪念日。用户后来让角色给它写的留言卡片是用户自己的操作产生的，删纪念日的现有路径不连带删，这里也不删。
  anniversary: async (id) => {
    await DB.deleteAnniversary(id);
    anniversaryChanged();
  },
  // 同哔哔删动态：排队的角色通知、接话任务、给用户的提醒一起清掉，之后排到的生成落库时找不到这条动态，不会再产出东西。
  // 用户自己删动态时角色写下的记忆卡保留；经撤销删时，挂在这笔账上的记忆卡按 message 各自删掉。
  friend_post: (id) => deleteFriendPost(id),
  // 同评论区删评论：引用它的回复去掉引用，给用户的提醒一起清掉。id 是 [动态, 评论]。
  friend_comment: async (id) => {
    const [postId, commentId] = JSON.parse(id) as [string, string];
    const comment = (await readFriendFeed()).posts.find((post) => post.id === postId)?.comments.find((item) => item.id === commentId);
    if (comment) await deleteFriendComment(postId, commentId, comment.text);
  },
};

/** 执行一次写入并记一笔账，返回这笔写入的编号。 */
export async function executeCustomAppWrite(app: { id: string; name: string }, request: CustomAppWriteRequest): Promise<string> {
  const writeId = crypto.randomUUID();
  await checkCustomAppWrite(request.purpose.target, request.characterId);
  const effects = await WRITE_EXECUTORS[request.purpose.target]({ app, request, writeId });
  const record: CustomAppWriteRecord = {
    id: writeId,
    appId: app.id,
    appName: app.name,
    purposeId: request.purpose.id,
    purposeLabel: request.purpose.label,
    target: request.purpose.target,
    ...(request.purpose.as !== undefined ? { as: request.purpose.as } : {}),
    trigger: request.purpose.trigger,
    asked: request.asked,
    createdAt: Date.now(),
    content: request.text,
    ...(request.characterId !== undefined ? { characterId: request.characterId } : {}),
    effects,
  };
  await DB.saveCustomAppWrite(record);
  return writeId;
}

/** 这个 App 的写入记录，新的在前。 */
export async function listCustomAppWrites(appId: string): Promise<CustomAppWriteRecord[]> {
  return (await DB.getCustomAppWrites(appId)).sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * `sully.worldbook.mine()`：这个 App 写过、没撤销、库里还在的世界书条目，旧的在前。
 * 内容按库里现在的给：用户后来改过就是改过的，删掉了就不列。
 */
export async function listOwnWorldbookEntries(appId: string): Promise<CustomAppOwnWorldbookEntry[]> {
  const [records, books] = await Promise.all([DB.getCustomAppWrites(appId), DB.getAllWorldbooks()]);
  const byId = new Map(books.map((book) => [book.id, book]));
  return records
    .filter((record) => (record.target === 'worldbook.entry' || record.target === 'worldbook.character') && record.undoneAt === undefined)
    .sort((a, b) => a.createdAt - b.createdAt)
    .flatMap((record) => {
      const effect = record.effects.find((item) => item.kind === 'worldbook');
      const book = effect && byId.get(effect.id);
      return book ? [{ writeId: record.id, book: book.category, title: book.title, keywords: book.key ?? [], content: book.content }] : [];
    });
}

/** 后续流程由这笔写入引出了新数据时，挂到同一笔账上。记录已经不在（App 卸载了）返回 false。 */
export const recordWriteEffect = (writeId: string, effect: CustomAppWriteEffect): Promise<boolean> =>
  DB.updateCustomAppWrite(writeId, (record) => ({ ...record, effects: [...record.effects, effect] }));

export type CustomAppUndoResult =
  | { ok: true }
  /** failed：没删掉的那几条，留在记录里，下次撤销只重试它们。 */
  | { ok: false; failed: CustomAppWriteEffect[] };

/** 撤销一笔写入：按 effects 倒着逐条删。全部删掉才记上撤销时间；删不掉的留在记录里，下次撤销只重试它们。 */
export async function undoCustomAppWrite(writeId: string): Promise<CustomAppUndoResult> {
  const record = await DB.getCustomAppWrite(writeId);
  if (!record) throw new Error('该写入记录已不存在');
  if (record.undoneAt !== undefined) return { ok: true };
  if (record.cannotUndo) throw new Error('此写入迁入后不能撤销');
  const removed: CustomAppWriteEffect[] = [];
  for (const effect of [...record.effects].reverse()) {
    try {
      const remove = EFFECT_DELETERS[effect.kind];
      if (!remove) throw new Error(`无法识别的数据种类：${effect.kind}`);
      await remove(effect.id);
      removed.push(effect);
    } catch (error) {
      console.warn('[customApps] 撤销写入时有一条没删掉', effect, error);
    }
  }
  const same = (a: CustomAppWriteEffect, b: CustomAppWriteEffect) => a.kind === b.kind && a.id === b.id;
  let left: CustomAppWriteEffect[] = [];
  // 按库里的最新一份算剩下的：撤销期间又挂上来的数据不在这次删的名单里，也算没删掉
  await DB.updateCustomAppWrite(writeId, (current) => {
    left = current.effects.filter((effect) => !removed.some((item) => same(item, effect)));
    // 全删掉了就留着 effects 当记录，只记撤销时间
    return left.length ? { ...current, effects: left } : { ...current, undoneAt: Date.now() };
  });
  return left.length ? { ok: false, failed: left } : { ok: true };
}
