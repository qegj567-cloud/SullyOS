import {
  ActiveMsg2GlobalConfig,
  ActiveMsg2InboxMessage,
  Amsg2ExpiredNoticeRecord,
} from '../types';
import { sameAddress } from './urlSecrets';
import { AMSG_GLOBAL_CONFIG_EVENT } from './amsgGlobalGate';

const DB_NAME = 'ActiveMsg';
// MUST be kept in sync with worker/sw-keep-alive.ts:ACTIVE_MSG_DB_VERSION.
// IMPORTANT: once a client opens v2, downgrade to a v1 codebase will fail to open this DB.
const DB_VERSION = 2;
const STORE_KV = 'kv';
const STORE_INBOX = 'inbox';
// 下面三张表现在没人读写，只在 clearLegacyInstantPushStores 里清空一次旧数据。
// 建表逻辑留着是为了不动库版本：删表就得升 DB_VERSION，页面和 SW 必须同步升级，
// 否则老的一方打开库直接 VersionError、推送静默丢失。
const STORE_OUTBOUND_SESSIONS = 'outbound_sessions';
const STORE_PENDING_TOOL_CALLS = 'pending_tool_calls';
const STORE_REASONING_BUFFER = 'reasoning_buffer';
const GLOBAL_CONFIG_KEY = 'global-config';
/** 删库被别的连接挡住时最多等多久（见 deleteDB 的注释）。 */
const DELETE_DB_BLOCKED_TIMEOUT_MS = 3000;

const EXPIRED_NOTICES_PREFIX = 'amsg2_expired_notices_';
const EXPIRED_NOTICES_MAX = 10;
const EXPIRED_NOTICES_TTL_MS = 48 * 3600_000;

type KvRecord<T = unknown> = {
  id: string;
  value: T;
};

// Keep the shared web/PWA build unchanged. The private Capacitor build may
// provide its own Worker URL so the native shell works without manual setup.
const capacitorDefaultWorkerUrl = import.meta.env.VITE_AMSG_NATIVE_PUSH === 'true'
  ? String(import.meta.env.VITE_AMSG_DEFAULT_WORKER_URL || '').trim()
  : '';

const defaultGlobalConfig: ActiveMsg2GlobalConfig = {
  userId: '',
  workerUrl: capacitorDefaultWorkerUrl,
};

// 单例连接缓存。同 utils/db.ts 的根因: 原本每个 op 都新开一条 ActiveMsg 连接且从不
// close, 跟主库一起在并发下撑爆 Chromium backing store, 连带 SW 写 inbox 也失败。
// 复用同一条连接, 并在连接被外部失效 (版本升级 / 浏览器强制关闭) 时清缓存自愈。
let dbPromise: Promise<IDBDatabase> | null = null;

const openDB = (): Promise<IDBDatabase> => {
  if (dbPromise) return dbPromise;

  const promise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    // onblocked 不是终态: 先 reject, 但底层 open request 还活着, 占用方关闭后仍会触发
    // onsuccess。用 settled 标记 promise 已 settle, 让迟到的连接被 close 而非泄漏成
    // 一条没人持有、却能 block 后续升级 / 删库的孤儿连接。
    // 清缓存一律先比对 dbPromise === promise: onclose/onerror 等都是异步回调, 若期间已
    // 重开并缓存了新 promise (如 SW withInboxTx 强关后重试), 陈旧连接的回调不能把新单例
    // 误清, 否则又凭空多开一条连接 (见 amsg-sw 2.3.0 同款守卫)。
    let settled = false;

    request.onerror = () => {
      if (dbPromise === promise) dbPromise = null; // 打开失败别缓存 rejected promise
      settled = true;
      reject(request.error);
    };
    request.onblocked = () => {
      // SW or another tab holds an older version; can't upgrade. Reject so callers don't hang.
      if (dbPromise === promise) dbPromise = null;
      settled = true;
      reject(new Error('IndexedDB open blocked — close other tabs / unregister SW and retry'));
    };
    request.onsuccess = () => {
      const db = request.result;
      // 已经 reject 过 (onblocked / onerror): 迟到的连接没人接收, 直接 close, 否则它开着
      // 会 block 后续升级 / deleteDatabase。
      if (settled) {
        try { db.close(); } catch { /* ignore */ }
        return;
      }
      // 另一个 tab / SW 升级版本时主动 close 让位 + 清缓存; 强制关闭时也清缓存自愈。
      db.onversionchange = () => {
        db.close();
        if (dbPromise === promise) dbPromise = null;
      };
      db.onclose = () => {
        if (dbPromise === promise) dbPromise = null;
      };
      resolve(db);
    };
    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORE_KV)) {
        db.createObjectStore(STORE_KV, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORE_INBOX)) {
        db.createObjectStore(STORE_INBOX, { keyPath: 'messageId' });
      }

      // v2 的三张闲置表（见常量处注释），建出来只为跟 SW 那边的 schema 保持一致。
      if (!db.objectStoreNames.contains(STORE_OUTBOUND_SESSIONS)) {
        db.createObjectStore(STORE_OUTBOUND_SESSIONS, { keyPath: 'sessionId' });
      }

      if (!db.objectStoreNames.contains(STORE_PENDING_TOOL_CALLS)) {
        db.createObjectStore(STORE_PENDING_TOOL_CALLS, { keyPath: 'sessionId' });
      }

      if (!db.objectStoreNames.contains(STORE_REASONING_BUFFER)) {
        db.createObjectStore(STORE_REASONING_BUFFER, { keyPath: 'sessionId' });
      }
    };
  });

  dbPromise = promise;
  return promise;
};

const getKv = async <T>(id: string): Promise<T | null> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_KV, 'readonly');
    const request = tx.objectStore(STORE_KV).get(id);
    request.onsuccess = () => resolve((request.result as KvRecord<T> | undefined)?.value ?? null);
    request.onerror = () => reject(request.error);
  });
};

const setKv = async <T>(id: string, value: T): Promise<void> => {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_KV, 'readwrite');
    tx.objectStore(STORE_KV).put({ id, value });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    // 提交阶段被中止（配额满、连接被掐断）只有 abort 事件；不接住的话排在后面的全局配置写入会一起等死。
    tx.onabort = () => reject(tx.error || new Error('IndexedDB 写入被中止'));
  });
};

// XHS 笔记缓冲: push 冲刷时把 worker 捎回的笔记写进来, [[XHS_SHARE]]/评论/点赞 重放时读.
// 存在 KV 是因为内存单例 (pushLastXhsNotesRef) 跨 SW 唤醒 / 页面回收会清空 —— 移动端
// 收到 push 和冲刷之间常隔一次后台重载, 笔记一丢 XHS_SHARE 就静默掉卡片.
const XHS_SESSION_NOTES_PREFIX = 'xhs_session_notes:';
const XHS_SESSION_NOTES_TTL_MS = 3 * 60 * 60 * 1000;

export type XhsSessionNotes = {
  notes: unknown[];
  xsecTokens: Array<[string, string]>;
  savedAt: number;
};

// 写入时顺手清理过期条目, 防 KV 无界增长.
const pruneStaleXhsSessionNotes = async (): Promise<void> => {
  try {
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_KV, 'readwrite');
      const store = tx.objectStore(STORE_KV);
      const cutoff = Date.now() - XHS_SESSION_NOTES_TTL_MS;
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const rec = cursor.value as KvRecord<{ savedAt?: number }> | undefined;
        if (rec && typeof rec.id === 'string' && rec.id.startsWith(XHS_SESSION_NOTES_PREFIX)) {
          const savedAt = Number(rec.value?.savedAt ?? 0);
          if (savedAt < cutoff) cursor.delete();
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch { /* prune 尽力而为, 失败不影响主流程 */ }
};

const generateUuidV4 = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const random = Math.random() * 16 | 0;
    const value = char === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
};

const ACTION_RESULT_APPLIED_PREFIX = 'action_result_applied:';
/** 动作回执保留期（30 天，覆盖云端 outbox 的 28 天保留期）。 */
const ACTION_RESULT_APPLIED_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const pruneStaleActionResultReceipts = async (purgeCharId?: string): Promise<void> => {
  try {
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_KV, 'readwrite');
      const store = tx.objectStore(STORE_KV);
      const cutoff = Date.now() - ACTION_RESULT_APPLIED_TTL_MS;
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const rec = cursor.value as KvRecord<boolean | { savedAt?: number }> | undefined;
        if (rec && typeof rec.id === 'string' && rec.id.startsWith(ACTION_RESULT_APPLIED_PREFIX)) {
          let shouldDelete = false;
          if (purgeCharId) {
            try {
              const parsed = JSON.parse(rec.id.slice(ACTION_RESULT_APPLIED_PREFIX.length));
              if (Array.isArray(parsed) && parsed[0] === purgeCharId) shouldDelete = true;
            } catch { /* ignore */ }
          }
          if (!shouldDelete && rec.value && typeof rec.value === 'object') {
            const savedAt = Number(rec.value.savedAt ?? 0);
            if (savedAt > 0 && savedAt < cutoff) shouldDelete = true;
          }
          if (shouldDelete) cursor.delete();
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch { /* prune 尽力而为, 失败不影响主流程 */ }
};

/**
 * 全局即时对话开没开。点过开关就听用户的；没点过的，Worker 连接验证成功过就默认开。
 * 只填了地址、没连上过的不算：那时上云发一条挂一条，又不会退回本地生成。
 */
export const isInstantChatSwitchedOn = (
  config: { instantChatEnabled?: boolean; initializedAt?: number; workerUrl?: string },
): boolean => config.instantChatEnabled ?? Boolean(config.initializedAt && config.workerUrl?.trim());

/** 全局配置的读-改-写逐个排队：握手时几处探测同时存各自的结论，并发写会把对方刚存的字段盖掉。 */
let globalConfigWrites: Promise<unknown> = Promise.resolve();

export const ActiveMsgStore = {
  /** Deployment recovery only; never stores the Cloudflare API Token. */
  async getReplacementPlan<T>(accountId: string, scriptName: string): Promise<T | null> {
    return getKv<T>(`replacement-plan:${JSON.stringify([accountId, scriptName])}`);
  },
  async saveReplacementPlan(accountId: string, scriptName: string, plan: unknown): Promise<void> {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readwrite'), store = tx.objectStore(STORE_KV);
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('保存重配进度失败'));
      store.put({ id: `replacement-plan:${JSON.stringify([accountId, scriptName])}`, value: plan });
      if (plan) store.put({ id: 'replacement-hint', value: { accountId, scriptName } });
      else {
        const request = store.get('replacement-hint');
        request.onsuccess = () => {
          const hint = request.result?.value;
          if (hint?.accountId === accountId && hint?.scriptName === scriptName) store.delete('replacement-hint');
        };
      }
    });
  },
  async getReplacementHint(): Promise<{ accountId: string; scriptName: string } | null> {
    return getKv('replacement-hint');
  },
  /** 纯动作可以没有聊天产物，需单独保留完成回执，防止补收/ACK 重试重放动作。 */
  async hasAppliedActionResult(charId: string, messageId: string): Promise<boolean> {
    const val = await getKv<boolean | { savedAt?: number }>(`${ACTION_RESULT_APPLIED_PREFIX}${JSON.stringify([charId, messageId])}`);
    if (val === true) return true;
    if (val && typeof val === 'object') {
      const savedAt = Number(val.savedAt ?? 0);
      return !(savedAt > 0 && savedAt < Date.now() - ACTION_RESULT_APPLIED_TTL_MS);
    }
    return false;
  },

  async markActionResultApplied(charId: string, messageId: string): Promise<void> {
    await setKv(`${ACTION_RESULT_APPLIED_PREFIX}${JSON.stringify([charId, messageId])}`, { savedAt: Date.now() });
    void pruneStaleActionResultReceipts();
  },

  async clearCharActionResults(charId: string): Promise<void> {
    if (!charId) return;
    await pruneStaleActionResultReceipts(charId);
  },

  /** Targeted account deletion: never clear the shared connection or another character's inbox. */
  async clearCharacters(characterIds: string[]): Promise<void> {
    const ids = new Set(characterIds), db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_INBOX, STORE_KV], 'readwrite');
      for (const name of [STORE_INBOX, STORE_KV]) {
        const cursor = tx.objectStore(name).openCursor();
        cursor.onsuccess = () => {
          const row = cursor.result;
          if (!row) return;
          const value = row.value;
          let remove = name === STORE_INBOX && ids.has(value.charId);
          if (name === STORE_KV && typeof value.id === 'string') {
            if (value.id.startsWith(EXPIRED_NOTICES_PREFIX)) remove = ids.has(value.id.slice(EXPIRED_NOTICES_PREFIX.length));
            if (value.id.startsWith(ACTION_RESULT_APPLIED_PREFIX)) {
              try { remove = ids.has(JSON.parse(value.id.slice(ACTION_RESULT_APPLIED_PREFIX.length))[0]); } catch { /* Unknown receipt format stays intact. */ }
            }
          }
          if (remove) row.delete();
          row.continue();
        };
      }
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('角色收件箱清理失败'));
    });
  },

  /**
   * 删掉整个 ActiveMsg 库。只给「重置全部数据」用。
   *
   * 2.0 的连接信息（worker 地址、共享密钥、主密钥、用户 id）住在这个库里，跟角色、
   * 聊天记录那个主库（AetherOS_Data）是分开的两个库。重置只删主库的话，角色全没了
   * 而连接信息还在，云端那批任务照样到点跑、照样烧 API 额度、照样往这台设备推消息，
   * 本地却已经没有任何记录知道它们存在。
   *
   * Service Worker 也开着这个库（见 worker/sw-keep-alive.ts），它那条连接不归页面管，
   * 所以 deleteDatabase 可能一直 blocked。超时后照常往下走，不把重置卡在这里：重置的
   * 下一步就是刷新页面，页面一刷新连接就断，库会在那之后被删掉。
   */
  async deleteDB(): Promise<void> {
    if (dbPromise) {
      try { (await dbPromise).close(); } catch { /* ignore */ }
      dbPromise = null;
    }
    await new Promise<void>((resolve) => {
      const request = indexedDB.deleteDatabase(DB_NAME);
      const finish = () => resolve();
      // blocked 不是终态：占用方关闭后仍会触发 onsuccess。超时兜底只是不再等它。
      const timer = setTimeout(finish, DELETE_DB_BLOCKED_TIMEOUT_MS);
      const settle = () => { clearTimeout(timer); finish(); };
      request.onsuccess = settle;
      request.onerror = () => {
        console.warn('[ActiveMsgStore] 删库失败', request.error);
        settle();
      };
      request.onblocked = () => {
        console.warn('[ActiveMsgStore] 删库被占用方挡住，等页面刷新后自行完成');
      };
    });
  },

  async getGlobalConfig(): Promise<ActiveMsg2GlobalConfig> {
    const stored = await getKv<ActiveMsg2GlobalConfig>(GLOBAL_CONFIG_KEY);
    const config = { ...defaultGlobalConfig, ...(stored || {}) };
    // Older App installs may already have persisted an empty URL. Fill only
    // that empty value in the private build; an explicit non-empty URL wins.
    if (!config.workerUrl?.trim() && capacitorDefaultWorkerUrl) {
      config.workerUrl = capacitorDefaultWorkerUrl;
    }
    return config;
  },

  async saveGlobalConfig(updates: Partial<ActiveMsg2GlobalConfig>): Promise<ActiveMsg2GlobalConfig> {
    const write = globalConfigWrites.then(async () => {
      const next: ActiveMsg2GlobalConfig = {
        ...await this.getGlobalConfig(),
        ...updates,
        updatedAt: Date.now(),
      };
      await setKv(GLOBAL_CONFIG_KEY, next);
      return next;
    });
    globalConfigWrites = write.catch(() => {});
    const next = await write;
    if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
      try {
        window.dispatchEvent(new CustomEvent(AMSG_GLOBAL_CONFIG_EVENT, { detail: next }));
      } catch { /* 非浏览器环境 */ }
    }
    return next;
  },

  async ensureUserId(): Promise<string> {
    const current = await this.getGlobalConfig();
    if (current.userId) return current.userId;

    const userId = generateUuidV4();
    await this.saveGlobalConfig({ userId });
    return userId;
  },

  async saveInboxMessage(message: ActiveMsg2InboxMessage): Promise<void> {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_INBOX, 'readwrite');
      tx.objectStore(STORE_INBOX).put(message);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },

  /**
   * 收件箱里现在有几条。**只数个数，不读内容**——给前台那趟定期巡查用。
   *
   * 巡查每几秒就要跑一次，不能每回都把整表读出来再原样丢掉。count() 不反序列化任何
   * 记录，空表时几乎不花时间；数出来是 0 就到此为止，有货才去走完整的冲刷。
   */
  async countInboxMessages(): Promise<number> {
    const db = await openDB();
    return new Promise<number>((resolve, reject) => {
      const tx = db.transaction(STORE_INBOX, 'readonly');
      const request = tx.objectStore(STORE_INBOX).count();
      request.onsuccess = () => resolve(request.result || 0);
      request.onerror = () => reject(request.error);
    });
  },

  async listInboxMessages(): Promise<ActiveMsg2InboxMessage[]> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_INBOX, 'readonly');
      const request = tx.objectStore(STORE_INBOX).getAll();
      request.onsuccess = () => {
        const messages = (request.result || []) as ActiveMsg2InboxMessage[];
        messages.sort((a, b) => (a.sentAt || a.receivedAt) - (b.sentAt || b.receivedAt));
        resolve(messages);
      };
      request.onerror = () => reject(request.error);
    });
  },

  // 单事务原子 claim: getAll + delete 同一个 readwrite tx。IndexedDB 跨连接
  // (跨 tab / 跨 SW / 同 tab 多 caller) 对同一 object store 的 readwrite 事务
  // 是 serializable 的, 第二个 caller 会等第一个 commit 后才进入, 所以同一条
  // inbox 消息绝不可能被两个 caller 同时 claim。这是把 race 关在 IDB 层。
  //
  // 认领后由 runtime 负责处理失败时压回重试；不要拆开事务重新引入重复消费。
  // 指定角色时也在同一事务里筛选、删除，其余角色留在 inbox。
  // 按角色也是整表读出再筛：inbox 没有 charId 索引，这个库的版本号和建表由页面与
  // Service Worker 两边共同维护。调用方先 countInboxMessages，空表不会走到这里。
  // leave 返回 true 的消息留在 inbox 不认领。
  async consumeInboxMessages(
    charId?: string,
    leave?: (message: ActiveMsg2InboxMessage) => boolean,
  ): Promise<ActiveMsg2InboxMessage[]> {
    const db = await openDB();
    return new Promise<ActiveMsg2InboxMessage[]>((resolve, reject) => {
      const tx = db.transaction(STORE_INBOX, 'readwrite');
      const store = tx.objectStore(STORE_INBOX);
      const request = store.getAll();
      let messages: ActiveMsg2InboxMessage[] = [];
      request.onsuccess = () => {
        messages = ((request.result || []) as ActiveMsg2InboxMessage[])
          .filter(message => (charId === undefined || message.charId === charId) && !leave?.(message));
        // 一个 user turn 可能产 N 条 push (multi-chunk pushPayloads). FCM 投递不严格
        // 保序, 必须按 (sessionId, messageIndex) 排序才能拿到正确气泡顺序. 没 sessionId
        // 的走 sentAt fallback.
        messages.sort((a, b) => {
          const aSess = a.metadata?.sessionId as string | undefined;
          const bSess = b.metadata?.sessionId as string | undefined;
          if (aSess && aSess === bSess) {
            const aIdx = Number(a.metadata?.messageIndex ?? 0);
            const bIdx = Number(b.metadata?.messageIndex ?? 0);
            return aIdx - bIdx;
          }
          return (a.sentAt || a.receivedAt) - (b.sentAt || b.receivedAt);
        });
        messages.forEach((m) => store.delete(m.messageId));
      };
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => resolve(messages);
      tx.onabort = () => reject(tx.error || new Error('inbox consume aborted'));
      tx.onerror = () => reject(tx.error);
    });
  },

  /**
   * 清空 v2 的三张闲置表（outbound_sessions / pending_tool_calls / reasoning_buffer）。
   * outbound_sessions 里存过 API key 副本和整段消息快照，从来没被清过；只给
   * instantPushLegacyCleanup 调，一个事务清完。
   */
  async clearLegacyInstantPushStores(): Promise<void> {
    const db = await openDB();
    const stores = [STORE_OUTBOUND_SESSIONS, STORE_PENDING_TOOL_CALLS, STORE_REASONING_BUFFER]
      .filter((name) => db.objectStoreNames.contains(name));
    if (stores.length === 0) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(stores, 'readwrite');
      for (const name of stores) tx.objectStore(name).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('legacy store clear aborted'));
    });
  },

  // ─── XHS 笔记缓冲 (持久化) ─────────────────────────────────────────────────
  async saveXhsSessionNotes(
    sessionId: string,
    payload: { notes: unknown[]; xsecTokens: Array<[string, string]> },
  ): Promise<void> {
    if (!sessionId) return;
    await setKv<XhsSessionNotes>(`${XHS_SESSION_NOTES_PREFIX}${sessionId}`, {
      notes: payload.notes,
      xsecTokens: payload.xsecTokens,
      savedAt: Date.now(),
    });
    await pruneStaleXhsSessionNotes();
  },

  async getXhsSessionNotes(sessionId: string): Promise<XhsSessionNotes | null> {
    if (!sessionId) return null;
    return getKv<XhsSessionNotes>(`${XHS_SESSION_NOTES_PREFIX}${sessionId}`);
  },

  // ─── 回执台账（到点没发 / 用户手动取消）───

  async getExpiredNotices(charId: string): Promise<Amsg2ExpiredNoticeRecord[]> {
    const list = await getKv<Amsg2ExpiredNoticeRecord[]>(`${EXPIRED_NOTICES_PREFIX}${charId}`);
    return Array.isArray(list) ? list : [];
  },

  /** 合并新候选（按 id 去重），顺手清 48h 前的老记录，封顶 10 条防无界增长。 */
  async upsertExpiredNotices(charId: string, records: Amsg2ExpiredNoticeRecord[]): Promise<Amsg2ExpiredNoticeRecord[]> {
    const byId = new Map((await this.getExpiredNotices(charId)).map((r) => [r.id, r]));
    for (const record of records) {
      if (!byId.has(record.id)) byId.set(record.id, record);
    }
    const cutoff = Date.now() - EXPIRED_NOTICES_TTL_MS;
    const alive = [...byId.values()]
      .filter((r) => r.createdAt >= cutoff)
      .sort((a, b) => b.occurrenceMs - a.occurrenceMs);
    // 超限时先淘汰已告知的（Codex #11）——「作废 ≠ 消失」是设计底线，未告知回执
    // 不允许被静默截断；真溢出（病态场景）保最新未告知并 warn 留痕。
    let next = alive;
    if (alive.length > EXPIRED_NOTICES_MAX) {
      const unnotified = alive.filter((r) => !r.notifiedAt);
      const notified = alive.filter((r) => r.notifiedAt);
      next = [...unnotified, ...notified].slice(0, EXPIRED_NOTICES_MAX);
      if (unnotified.length > EXPIRED_NOTICES_MAX) {
        console.warn('[ActiveMsgStore] 未告知回执超上限，最旧的被截断', { charId, dropped: unnotified.length - EXPIRED_NOTICES_MAX });
      }
    }
    await setKv(`${EXPIRED_NOTICES_PREFIX}${charId}`, next);
    return next;
  },

  async markExpiredNoticesNotified(charId: string, ids: string[]): Promise<void> {
    if (!ids.length) return;
    const idSet = new Set(ids);
    const next = (await this.getExpiredNotices(charId)).map((r) =>
      idSet.has(r.id) ? { ...r, notifiedAt: r.notifiedAt ?? Date.now() } : r);
    await setKv(`${EXPIRED_NOTICES_PREFIX}${charId}`, next);
  },
};

/**
 * 全局配置每个字段在备份里算哪一类，新加字段要在这里选一类。credential、connection、device 三类不进不含连接的备份。
 *
 * - credential：连上用户自己那台 Worker 的钥匙，和消息推到哪里。地址加主密钥能解开 D1 里所有密文，用户 id 决定读得到
 *   哪一份数据（数据按它分区），共享密钥是端点的门禁；中转令牌绑着领取人的 Discord 账号；推送方式和第三方推送配置
 *   决定消息发到谁手里。换到另一台 Worker 时整组换；同一台时整组留本机的：导出之后换过的旧密钥写回来就连不上，
 *   两人共用一台时，用了对方的推送配置，自己的消息就会推给对方。
 * - connection：地址和这条连接的开关。换到另一台时整组换，同一台时按快照恢复。
 * - record：连上那台 Worker 之后记下的事实。换到另一台时一起换，否则本机的不动。
 * - probe：上次探到的能力和版本，随时会过时，从不还原；换到另一台时清空，握手时重新探。
 * - device：其他功能走不走中转、读过哪版中转提醒。始终以本机为准：没在这台设备上看过提醒的人，
 *   不能因为恢复一份备份就开始把 Cookie 发给中转。
 * - setting：用户自己的开关，不含连接的备份也带，恢复时按快照处理。
 */
const FIELD_KINDS: Readonly<Record<keyof ActiveMsg2GlobalConfig, 'credential' | 'connection' | 'record' | 'probe' | 'device' | 'setting'>> = {
  serverToken: 'credential', masterKey: 'credential', userId: 'credential', relayToken: 'credential', pushMode: 'credential', thirdPartyPush: 'credential',
  workerUrl: 'connection', enabled: 'connection', useRelay: 'connection',
  initializedAt: 'record', llmCredentialsSupported: 'record', clientStateDeleteSupported: 'record', sidechannelShellsSweptCharIds: 'record', updatedAt: 'record',
  instantChatSupported: 'probe', workerBundleVersion: 'probe', workerFeatures: 'probe', anthropicMessagesSupported: 'probe', anthropicMessagesWorkerUrl: 'probe',
  relayFeatures: 'device', relayConsentVersion: 'device',
  instantChatEnabled: 'setting', cloudGen: 'setting',
};
const fieldsOf = (...kinds: Array<typeof FIELD_KINDS[keyof ActiveMsg2GlobalConfig]>) =>
  (Object.keys(FIELD_KINDS) as Array<keyof ActiveMsg2GlobalConfig>).filter(key => kinds.includes(FIELD_KINDS[key]));
const pick = (config: Partial<ActiveMsg2GlobalConfig>, keys: Array<keyof ActiveMsg2GlobalConfig>): Partial<ActiveMsg2GlobalConfig> =>
  Object.fromEntries(keys.filter(key => config[key] !== undefined).map(key => [key, config[key]]));

/** 这份备份里带着后端连接吗（带了的话，谁拿到这个文件谁就能连上那台 Worker）。 */
export const backupHasBackendConnection = (
  config: ActiveMsg2GlobalConfig | null | undefined,
): boolean => !!config?.workerUrl?.trim();

/**
 * 备份里的 Worker 不是本机正连着的那台时返回它的地址，恢复前要先问；是同一台的不问。
 * 本机只填了地址、还没连接成功过的，不算连着：用上备份就等于换成备份里的身份和推送目标。
 */
export async function foreignWorkerAddress(config: ActiveMsg2GlobalConfig | null | undefined): Promise<string | undefined> {
  if (!backupHasBackendConnection(config)) return undefined;
  const address = config!.workerUrl.trim(), local = await ActiveMsgStore.getGlobalConfig();
  return local.initializedAt && local.userId && sameAddress(address, local.workerUrl ?? '') ? undefined : address;
}

/** 恢复这份备份后后端连接怎么变：none 不动本机的；same 是本机正连着的同一台；replace 是用户同意换成备份里的。每类字段怎么处理见 FIELD_KINDS。 */
async function backendConnectionChange(config: ActiveMsg2GlobalConfig | null | undefined, allowed: boolean): Promise<'none' | 'same' | 'replace'> {
  if (!backupHasBackendConnection(config)) return 'none';
  return !await foreignWorkerAddress(config) ? 'same' : allowed ? 'replace' : 'none';
}

/** VAPID 密钥对（push_vapid_v1）和 Worker 配套：恢复后仍连着本机那台，密钥对就留本机的。要在写入连接之前判断。 */
export const keepsLocalVapid = async (config: ActiveMsg2GlobalConfig | null | undefined, allowBackendConnection: boolean): Promise<boolean> =>
  await backendConnectionChange(config, allowBackendConnection) !== 'replace' && !!(await ActiveMsgStore.getGlobalConfig()).workerUrl?.trim();

/**
 * 备份用：把主动消息 2.0 的全局配置取出来（即时对话开关等）。
 *
 * 这份配置存在自己的 `ActiveMsg` 库里，不在主库那份 store 清单内，所以必须单独取一次
 * 挂进备份包。
 *
 * **后端连接默认不带走。** 备份文件是会被分享出去的——发一份角色合集给朋友，就等于把
 * 自己那台 Worker 的钥匙一起发了：对方的 App 会静默连上去，把 ta 的 API 凭据和聊天上
 * 下文写进你的 D1，而 ta 手里的主密钥能解开你那台机器上的所有密文。换设备恢复自己的
 * 文件备份才需要这几样时由用户勾选；个人云备份调用方会显式开启，避免丢掉换机所需的身份。
 *
 * 程序分不清「自己的备份」和「别人的备份」：文件里没有可信的身份标记，换新设备时用户
 * id 本来就跟备份里的对不上——而那恰恰是最正当的自己人。能判断的只有拿着文件的人，
 * 所以这里的选择权交给导出的那一下，而不是留给导入时去猜。
 */
export async function exportAmsg2GlobalConfig(
  options: { includeBackendConnection?: boolean } = {},
): Promise<ActiveMsg2GlobalConfig | undefined> {
  try {
    const config = await ActiveMsgStore.getGlobalConfig();
    if (options.includeBackendConnection && config.workerUrl?.trim()) return config;
    // 没连 Worker 或不带连接时只剩几个开关。全是默认值就不出现这一项，恢复时据此知道导出时都是默认。
    const settings = pick(config, fieldsOf('setting'));
    return Object.keys(settings).length > 0 ? settings as ActiveMsg2GlobalConfig : undefined;
  } catch (e) {
    console.warn('[amsg2] 读取全局配置失败，已停止备份', e);
    throw new Error('读取主动消息 2.0 配置失败，本次备份已中止，请稍后重试。');
  }
}

/**
 * 备份用：把上面那份配置写回去，每个字段按 FIELD_KINDS 的分类处理。
 *
 * **后端连接要调用方点头才还原**（`allowBackendConnection`）。老备份里带着这几样，而
 * 导入者未必知道这份文件是谁的：默认连上去的话，ta 的 API 凭据和聊天上下文会写进别人
 * 那台 D1，自己却毫不知情。不点头就只还原那几个开关，本地其它数据照常导入。地址与本机相同的见
 * backendConnectionChange。
 *
 * `replaceSettings`：这份备份写明了共用设置是全量，开关按快照恢复，备份里没有的回到默认；整个 config 都没有时
 * 也一样，但本机的连接不动。不传时只覆盖备份里有的。换成备份里的连接时，那几类字段总是整组换。
 */
export async function importAmsg2GlobalConfig(
  config: ActiveMsg2GlobalConfig | null | undefined,
  options: { allowBackendConnection?: boolean; replaceSettings?: boolean } = {},
): Promise<void> {
  const source: Partial<ActiveMsg2GlobalConfig> = config && typeof config === 'object' ? config : {};
  const blank = (keys: Array<keyof ActiveMsg2GlobalConfig>) => Object.fromEntries(keys.map(key => [key, undefined]));
  const change = await backendConnectionChange(config, options.allowBackendConnection === true);
  const snapshot = change === 'same' ? fieldsOf('setting', 'connection') : fieldsOf('setting');
  const swapped = change === 'replace' ? fieldsOf('connection', 'credential', 'record') : [];
  const restorable: Partial<ActiveMsg2GlobalConfig> = {
    ...(options.replaceSettings && blank(snapshot)), ...pick(source, snapshot),
    ...blank(swapped), ...pick(source, swapped), ...(change === 'replace' && blank(fieldsOf('probe'))),
  };
  // 历史开启态备份里 enabled 常为缺省（JSON 不含该键）；本机若正处在暂停态，还原连接时需一并按备份恢复为开启。
  if (change !== 'none') restorable.enabled = source.enabled !== false;
  if (Object.keys(restorable).length === 0) return;
  await ActiveMsgStore.saveGlobalConfig(restorable);
}

export const maskActiveMsgUserId = (userId: string) => {
  if (!userId) return '未生成';
  if (userId.length <= 12) return userId;
  return `${userId.slice(0, 8)}••••${userId.slice(-8)}`;
};
