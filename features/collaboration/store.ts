import { spaceDatabaseName, SESSION_SPACE_ID, assertUserSpaceAvailable } from '../../utils/userSpaces';
import type {
  CollaborationAssetRecord,
  CollaborationAttachment,
  CollaborationCategory,
  CollaborationMessage,
  CollaborationLibraryFile,
  CollaborationSession,
  CollaborationSettings,
  CollaborationBackupSnapshot,
} from './types';
import { DEFAULT_COLLABORATION_SETTINGS } from './types';
import { validateCollaborationAppearance, type CollaborationAppearance } from './appearance';
import { IS_PACKAGED_APP } from '../../utils/iosPackage';
import { addOrFill } from '../../utils/backupImagePatch';
import { ownBlobBytes } from '../../utils/blobBytes';

const DB_VERSION = 1;
const STORE_SESSIONS = 'sessions';
const STORE_MESSAGES = 'messages';
const STORE_CATEGORIES = 'categories';
const STORE_SETTINGS = 'settings';
const STORE_ASSETS = 'assets';

const collaborationConnections = new Map<string, Promise<IDBDatabase>>();

export const openCollaborationSpace = (spaceId = SESSION_SPACE_ID): Promise<IDBDatabase> => {
  const DB_NAME = spaceDatabaseName('SullyOS_Collaboration', spaceId);
  let databasePromise = collaborationConnections.get(spaceId) || null;
  if (databasePromise) return databasePromise;
  const pending = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
        const store = db.createObjectStore(STORE_SESSIONS, { keyPath: 'id' });
        store.createIndex('charId', 'charId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_MESSAGES)) {
        const store = db.createObjectStore(STORE_MESSAGES, { keyPath: 'id' });
        store.createIndex('sessionId', 'sessionId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_CATEGORIES)) {
        db.createObjectStore(STORE_CATEGORIES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_ASSETS)) {
        db.createObjectStore(STORE_ASSETS, { keyPath: 'id' });
      }
    };
    const forget = () => { if (collaborationConnections.get(spaceId) === pending) collaborationConnections.delete(spaceId); };
    const ready = (db: IDBDatabase) => {
      db.onversionchange = () => { db.close(); forget(); };
      db.onclose = forget;
      resolve(db);
    };
    request.onsuccess = () => ready(request.result);
    request.onerror = () => {
      // 本机的库可能比这一版代码新（用过测试通道再回正式版）。新版只加表加索引，不带版本号打开照样能读写，
      // 不降级、不清库。与主库 utils/db.ts 的做法一致。
      if (request.error?.name === 'VersionError') {
        console.warn('[协同工作] 数据库版本高于当前代码，改为不带版本号打开', request.error);
        const fallback = indexedDB.open(DB_NAME);
        fallback.onsuccess = () => ready(fallback.result);
        fallback.onerror = () => { forget(); reject(fallback.error); };
        return;
      }
      forget();
      reject(request.error);
    };
    request.onblocked = () => {
      forget();
      reject(new Error(IS_PACKAGED_APP ? '协同工作数据库正被占用，请重新打开 App 后重试' : '协同工作数据库被其它标签页占用，请关闭其它页面后重试'));
    };
  });
  databasePromise = pending;
  collaborationConnections.set(spaceId, pending);
  return pending;
};

const openCollaborationDatabase = () => { assertUserSpaceAvailable(SESSION_SPACE_ID); return openCollaborationSpace(); };

export async function deleteCollaborationSpace(spaceId: string): Promise<void> {
  (await collaborationConnections.get(spaceId))?.close();
  collaborationConnections.delete(spaceId);
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(spaceDatabaseName('SullyOS_Collaboration', spaceId));
    request.onsuccess = () => resolve(); request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error(IS_PACKAGED_APP ? '本机数据库正被占用，请重新打开 App 后重试重置' : '请关闭其他 SullyOS 标签页后重试重置'));
  });
}

const requestResult = <T>(request: IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

const commitTransaction = (transaction: IDBTransaction): Promise<void> => new Promise((resolve, reject) => {
  transaction.oncomplete = () => resolve();
  transaction.onerror = () => reject(transaction.error);
  transaction.onabort = () => reject(transaction.error || new Error('协同工作数据写入中断'));
});

const getAll = async <T>(storeName: string): Promise<T[]> => {
  const db = await openCollaborationDatabase();
  const transaction = db.transaction(storeName, 'readonly');
  return requestResult(transaction.objectStore(storeName).getAll()) as Promise<T[]>;
};

/** Count rows without reading message text, filenames, API settings, or blobs. */
const countAll = async (storeName: string): Promise<number> => {
  const db = await openCollaborationDatabase();
  const transaction = db.transaction(storeName, 'readonly');
  return requestResult(transaction.objectStore(storeName).count());
};

const put = async <T>(storeName: string, value: T): Promise<void> => {
  const db = await openCollaborationDatabase();
  const transaction = db.transaction(storeName, 'readwrite');
  transaction.objectStore(storeName).put(value);
  await commitTransaction(transaction);
};

/** 附件写库前的唯一一道处理，三个写入口（单存、一轮生成、恢复备份）都经过它。读不出内容时抛错，不写库。 */
const withOwnBytes = async (asset: CollaborationAssetRecord): Promise<CollaborationAssetRecord> => ({ ...asset, blob: await ownBlobBytes(asset.blob) });

export const CollaborationStore = {
  /** Privacy-safe usage snapshot for the once-per-session Umami stock event. */
  getUsageCounts: async (): Promise<{ sessions: number; messages: number; assets: number }> => {
    const [sessions, messages, assets] = await Promise.all([
      countAll(STORE_SESSIONS),
      countAll(STORE_MESSAGES),
      countAll(STORE_ASSETS),
    ]);
    return { sessions, messages, assets };
  },

  listSessions: async (charId: string): Promise<CollaborationSession[]> => {
    const db = await openCollaborationDatabase();
    const transaction = db.transaction(STORE_SESSIONS, 'readonly');
    const rows = await requestResult(transaction.objectStore(STORE_SESSIONS).index('charId').getAll(charId)) as CollaborationSession[];
    return rows.sort((a, b) => b.updatedAt - a.updatedAt);
  },

  saveSession: (session: CollaborationSession): Promise<void> => put(STORE_SESSIONS, session),

  /** 在同一事务里读最新的窗口再合并；窗口已删除时不写，返回 undefined。 */
  updateSession: async (
    sessionId: string,
    patch: Partial<CollaborationSession> | ((latest: CollaborationSession) => Partial<CollaborationSession>),
  ): Promise<CollaborationSession | undefined> => CollaborationStore.commitTurn({ sessionId, patch }),

  /**
   * 一轮生成的落库：文件、新消息、被它替换的旧消息和窗口资料在同一个事务里，要么都生效要么都不变。
   * 窗口资料按库里最新的合并，等待期间的归档、改分类不会被撤掉；窗口已删除时什么都不写，返回 undefined。
   */
  commitTurn: async ({ sessionId, patch, message, assets = [], replacedIds = [], removedAssetIds = [] }: {
    sessionId: string;
    patch: Partial<CollaborationSession> | ((latest: CollaborationSession) => Partial<CollaborationSession>);
    message?: CollaborationMessage;
    assets?: CollaborationAssetRecord[];
    replacedIds?: string[];
    /** 只用来删还没发出过的草稿附件；发出过的文件可能被聊天引用，不在这里删。 */
    removedAssetIds?: string[];
  }): Promise<CollaborationSession | undefined> => {
    const files = await Promise.all(assets.map(withOwnBytes)); // 事务里不能等读文件
    const db = await openCollaborationDatabase();
    const transaction = db.transaction([STORE_SESSIONS, STORE_MESSAGES, STORE_ASSETS], 'readwrite');
    const sessionStore = transaction.objectStore(STORE_SESSIONS);
    const request = sessionStore.get(sessionId);
    let updated: CollaborationSession | undefined;
    request.onsuccess = () => {
      const latest = request.result as CollaborationSession | undefined;
      if (!latest) return;
      updated = { ...latest, ...(typeof patch === 'function' ? patch(latest) : patch), id: sessionId };
      sessionStore.put(updated);
      files.forEach(asset => transaction.objectStore(STORE_ASSETS).put(asset));
      removedAssetIds.forEach(id => transaction.objectStore(STORE_ASSETS).delete(id));
      const messageStore = transaction.objectStore(STORE_MESSAGES);
      if (message) messageStore.put(message);
      replacedIds.forEach(id => messageStore.delete(id));
    };
    await commitTransaction(transaction);
    return updated;
  },

  /** 选好的附件立刻存下，刷新后还在。窗口已删除时什么都不写，返回 undefined。 */
  addDraftAttachment: (sessionId: string, attachment: CollaborationAttachment, blob: Blob): Promise<CollaborationSession | undefined> => CollaborationStore.commitTurn({
    sessionId,
    patch: latest => ({ draftAttachments: [...(latest.draftAttachments ?? []), attachment] }),
    assets: [{ id: attachment.assetId, blob, createdAt: attachment.createdAt }],
  }),

  removeDraftAttachment: (sessionId: string, assetId: string): Promise<CollaborationSession | undefined> => CollaborationStore.commitTurn({
    sessionId,
    patch: latest => ({ draftAttachments: latest.draftAttachments?.filter(attachment => attachment.assetId !== assetId) }),
    removedAssetIds: [assetId],
  }),

  deleteSession: async (sessionId: string): Promise<void> => {
    const db = await openCollaborationDatabase();
    // Do not delete assets here. A ChatApp file card may still point at one of
    // them by assetId; retaining the canonical Blob keeps those deliveries
    // valid without copying the file into the main chat database.
    // The exception is a draft attachment: it was never sent, so nothing can point at it.
    const transaction = db.transaction([STORE_SESSIONS, STORE_MESSAGES, STORE_ASSETS], 'readwrite');
    const sessionStore = transaction.objectStore(STORE_SESSIONS);
    const draftRequest = sessionStore.get(sessionId);
    draftRequest.onsuccess = () => {
      (draftRequest.result as CollaborationSession | undefined)?.draftAttachments?.forEach(({ assetId }) => transaction.objectStore(STORE_ASSETS).delete(assetId));
      sessionStore.delete(sessionId);
    };
    const messageStore = transaction.objectStore(STORE_MESSAGES);
    const cursorRequest = messageStore.index('sessionId').openCursor(IDBKeyRange.only(sessionId));
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor) return;
      cursor.delete();
      cursor.continue();
    };
    await commitTransaction(transaction);
  },

  listMessages: async (sessionId: string): Promise<CollaborationMessage[]> => {
    const db = await openCollaborationDatabase();
    const transaction = db.transaction(STORE_MESSAGES, 'readonly');
    const rows = await requestResult(transaction.objectStore(STORE_MESSAGES).index('sessionId').getAll(sessionId)) as CollaborationMessage[];
    return rows.sort((a, b) => a.createdAt - b.createdAt);
  },

  saveMessage: (message: CollaborationMessage): Promise<void> => put(STORE_MESSAGES, message),

  /**
   * Remove message rows without deleting their canonical assets. Generated or
   * uploaded files may already have been delivered to ChatApp by assetId, so a
   * message edit must never invalidate those existing file cards.
   */
  deleteMessages: async (messageIds: string[]): Promise<void> => {
    if (messageIds.length === 0) return;
    const db = await openCollaborationDatabase();
    const transaction = db.transaction(STORE_MESSAGES, 'readwrite');
    const store = transaction.objectStore(STORE_MESSAGES);
    messageIds.forEach(messageId => store.delete(messageId));
    await commitTransaction(transaction);
  },

  /**
   * Permanently remove one canonical file and every collaboration-message
   * attachment that points at it. ChatApp cards deliberately keep only the
   * asset id, so an explicit library deletion also makes old deliveries
   * unavailable instead of leaving a hidden duplicate behind.
   */
  deleteLibraryFile: async (assetId: string): Promise<void> => {
    const db = await openCollaborationDatabase();
    const transaction = db.transaction([STORE_MESSAGES, STORE_ASSETS], 'readwrite');
    transaction.objectStore(STORE_ASSETS).delete(assetId);
    const messageStore = transaction.objectStore(STORE_MESSAGES);
    const cursorRequest = messageStore.openCursor();
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor) return;
      const message = cursor.value as CollaborationMessage;
      const attachments = (message.attachments || []).filter(attachment => attachment.assetId !== assetId);
      if (attachments.length !== (message.attachments || []).length) {
        cursor.update({ ...message, attachments: attachments.length > 0 ? attachments : undefined });
      }
      cursor.continue();
    };
    await commitTransaction(transaction);
  },

  /**
   * Compute the current character's file cabinet from collaboration messages.
   * The result is metadata-only and deduplicated by assetId, so opening or
   * sending the same file repeatedly never produces a second Blob.
   */
  listLibraryFiles: async (charId: string): Promise<CollaborationLibraryFile[]> => {
    const sessions = await CollaborationStore.listSessions(charId);
    const rows = await Promise.all(sessions.map(async session => ({
      session,
      messages: await CollaborationStore.listMessages(session.id),
    })));
    const byAssetId = new Map<string, CollaborationLibraryFile>();
    rows.forEach(({ session, messages }) => {
      messages.forEach(message => {
        (message.attachments || []).forEach(attachment => {
          // Installable beautification/card/worldbook works are real canonical
          // assets too. Keep them in the same cabinet instead of hiding them:
          // ChatApp can then deliver the existing asset without making a copy.
          if (!attachment.assetId) return;
          const file: CollaborationLibraryFile = {
            ...attachment,
            sessionId: session.id,
            sessionTitle: session.title,
            messageId: message.id,
          };
          const previous = byAssetId.get(file.assetId);
          if (!previous || file.createdAt > previous.createdAt) byAssetId.set(file.assetId, file);
        });
      });
    });
    return [...byAssetId.values()].sort((a, b) => b.createdAt - a.createdAt);
  },

  listCategories: async (): Promise<CollaborationCategory[]> => {
    const rows = await getAll<CollaborationCategory>(STORE_CATEGORIES);
    return rows.sort((a, b) => a.createdAt - b.createdAt);
  },

  saveCategory: (category: CollaborationCategory): Promise<void> => put(STORE_CATEGORIES, category),

  deleteCategory: async (categoryId: string): Promise<void> => {
    const db = await openCollaborationDatabase();
    const transaction = db.transaction([STORE_CATEGORIES, STORE_SESSIONS], 'readwrite');
    transaction.objectStore(STORE_CATEGORIES).delete(categoryId);
    const sessionStore = transaction.objectStore(STORE_SESSIONS);
    const cursorRequest = sessionStore.openCursor();
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor) return;
      const session = cursor.value as CollaborationSession;
      if (session.categoryId === categoryId) {
        cursor.update({ ...session, categoryId: undefined, updatedAt: Date.now() });
      }
      cursor.continue();
    };
    await commitTransaction(transaction);
  },

  loadSettings: async (): Promise<CollaborationSettings> => {
    const db = await openCollaborationDatabase();
    const transaction = db.transaction(STORE_SETTINGS, 'readonly');
    const saved = await requestResult(transaction.objectStore(STORE_SETTINGS).get('main')) as CollaborationSettings | undefined;
    return saved
      ? {
          ...DEFAULT_COLLABORATION_SETTINGS,
          ...saved,
          immersive: { ...DEFAULT_COLLABORATION_SETTINGS.immersive, ...saved.immersive },
          focused: { ...DEFAULT_COLLABORATION_SETTINGS.focused, ...saved.focused },
        }
      : {
          ...DEFAULT_COLLABORATION_SETTINGS,
          immersive: { ...DEFAULT_COLLABORATION_SETTINGS.immersive },
          focused: { ...DEFAULT_COLLABORATION_SETTINGS.focused },
        };
  },

  saveSettings: (settings: CollaborationSettings): Promise<void> => put(STORE_SETTINGS, settings),

  /** Patch only appearance in one transaction; never overwrite the user's API settings. */
  applyAppearance: async (value: CollaborationAppearance): Promise<void> => {
    const appearance = validateCollaborationAppearance(value);
    const db = await openCollaborationDatabase();
    const transaction = db.transaction(STORE_SETTINGS, 'readwrite');
    const committed = commitTransaction(transaction);
    const store = transaction.objectStore(STORE_SETTINGS);
    const request = store.get('main');
    request.onsuccess = () => store.put({ ...DEFAULT_COLLABORATION_SETTINGS, ...request.result, ...appearance, id: 'main', updatedAt: Date.now() });
    await committed;
  },

  saveAsset: async (asset: CollaborationAssetRecord): Promise<void> => put(STORE_ASSETS, await withOwnBytes(asset)),

  getAsset: async (assetId: string): Promise<Blob | null> => {
    const db = await openCollaborationDatabase();
    const transaction = db.transaction(STORE_ASSETS, 'readonly');
    const row = await requestResult(transaction.objectStore(STORE_ASSETS).get(assetId)) as CollaborationAssetRecord | undefined;
    return row?.blob || null;
  },

  /** Restore only the sections present in a backup; media-only restores upsert files. */
  importBackup: async (
    snapshot: CollaborationBackupSnapshot,
    options: { replaceAssets?: boolean; /** 本机已有内容的附件不覆盖，只补缺的和文字备份留下的空位。 */ keepExistingAssets?: boolean; /** 整表替换时留下的本机附件：包里的那份已损坏。 */ keepAssetIds?: readonly string[]; /** 文字备份：窗口和消息里本机现有的图不动。 */ keepLocalMedia?: boolean } = {},
  ): Promise<void> => {
    const db = await openCollaborationDatabase();
    if (options.keepLocalMedia) {
      const { finishTextTables, TextTableRestore } = await import('../../utils/backupTextRestore');
      for (const [table, rows] of [[STORE_SESSIONS, snapshot.sessions], [STORE_MESSAGES, snapshot.messages], [STORE_CATEGORIES, snapshot.categories],
        [STORE_SETTINGS, snapshot.settings && [snapshot.settings]]] as const) {
        if (!rows) continue;
        const restore = new TextTableRestore(db, `collab_${table}`, table);
        await restore.write(rows);
        await finishTextTables([restore], db);
      }
      return;
    }
    const names: string[] = [];
    if (snapshot.sessions !== undefined) names.push(STORE_SESSIONS);
    if (snapshot.messages !== undefined) names.push(STORE_MESSAGES);
    if (snapshot.categories !== undefined) names.push(STORE_CATEGORIES);
    if (snapshot.settings !== undefined) names.push(STORE_SETTINGS);
    if (snapshot.assets !== undefined) names.push(STORE_ASSETS);
    if (names.length === 0) return;
    const assets = snapshot.assets && await Promise.all(snapshot.assets.map(withOwnBytes));
    const transaction = db.transaction(names, 'readwrite');
    const replaceRows = <T,>(storeName: string, rows: T[]) => {
      const store = transaction.objectStore(storeName);
      store.clear();
      rows.forEach(row => store.put(row));
    };
    if (snapshot.sessions !== undefined) replaceRows(STORE_SESSIONS, snapshot.sessions);
    if (snapshot.messages !== undefined) replaceRows(STORE_MESSAGES, snapshot.messages);
    if (snapshot.categories !== undefined) replaceRows(STORE_CATEGORIES, snapshot.categories);
    if (snapshot.settings !== undefined) replaceRows(STORE_SETTINGS, [snapshot.settings]);
    if (assets) {
      const store = transaction.objectStore(STORE_ASSETS);
      if (options.replaceAssets) {
        const kept = (options.keepAssetIds ?? []).map(id => store.get(id));
        store.clear().onsuccess = () => kept.forEach(({ result }) => { if (result) store.put(result); });
      }
      assets.forEach(asset => {
        if (!options.keepExistingAssets) { store.put(asset); return; }
        const existing = store.get(asset.id);
        existing.onsuccess = () => { const next = addOrFill(existing.result, asset); if (next) store.put(next); };
      });
    }
    await commitTransaction(transaction);
  },
};
