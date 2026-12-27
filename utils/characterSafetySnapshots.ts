import type { CharacterProfile } from '../types';

/**
 * 角色档案三槽安全快照，独立存于 SullyOS_CharacterSafety。
 * 大记录底层文件缺失时，尝试读取保存时间最近的完好副本。
 * 每分钟轮换写入槽位，优先使用 strict durability，降低连续写入同时受损的风险。
 * 这不是外部备份，不能保证断电、磁盘故障或清除数据后的恢复。
 * 不升级主库 schema，便于旧版本故障用户覆盖安装后抢救。
 */

export const CHARACTER_SAFETY_DB_NAME = 'SullyOS_CharacterSafety';
const DB_VERSION = 1;
const STORE_META = 'meta';
const STORE_SNAPSHOTS = 'snapshots';

export const SAFETY_SLOT_COUNT = 3;
export const SAFETY_ROTATION_WINDOW_MS = 60_000;
const DEFAULT_DEBOUNCE_MS = 1_200;

export type SafetySlot = 0 | 1 | 2;

interface SafetyMetaRow {
  key: string;
  spaceId: string;
  charId: string;
  activeSlot: SafetySlot;
  slotOpenedAt: number;
  savedAtBySlot: Partial<Record<SafetySlot, number>>;
}

interface SafetySnapshotRow {
  key: string;
  spaceId: string;
  charId: string;
  slot: SafetySlot;
  savedAt: number;
  character: CharacterProfile;
}

const metaKey = (spaceId: string, charId: string) => `${spaceId}:${charId}`;
const snapshotKey = (spaceId: string, charId: string, slot: SafetySlot) => `${spaceId}:${charId}:${slot}`;

/** Chromium 外部文件缺失 / 大记录读取不可恢复错误的统一判定。 */
export function isUnreadableRecordError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const rec = error as { name?: unknown; message?: unknown };
  if (rec.name === 'NotReadableError') return true;
  const msg = typeof rec.message === 'string' ? rec.message : '';
  return rec.name !== 'UnknownError' && /missing file|Affected record should be considered irrecoverable/i.test(msg);
}

let safetyDbPromise: Promise<IDBDatabase> | null = null;

function openSafetyDB(): Promise<IDBDatabase> {
  if (safetyDbPromise) return safetyDbPromise;
  const promise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(CHARACTER_SAFETY_DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        const meta = db.createObjectStore(STORE_META, { keyPath: 'key' });
        meta.createIndex('bySpace', 'spaceId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        const snaps = db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'key' });
        snaps.createIndex('bySpace', 'spaceId', { unique: false });
        snaps.createIndex('bySpaceChar', ['spaceId', 'charId'], { unique: false });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        if (safetyDbPromise === promise) safetyDbPromise = null;
      };
      db.onclose = () => {
        if (safetyDbPromise === promise) safetyDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      if (safetyDbPromise === promise) safetyDbPromise = null;
      reject(req.error || new Error('打开角色安全快照库失败'));
    };
    req.onblocked = () => {
      if (safetyDbPromise === promise) safetyDbPromise = null;
      reject(new Error('角色安全快照库升级被占用'));
    };
  });
  safetyDbPromise = promise;
  return promise;
}

function openWriteTx(db: IDBDatabase, stores: string | string[]): IDBTransaction {
  try {
    return db.transaction(stores, 'readwrite', { durability: 'strict' });
  } catch {
    return db.transaction(stores, 'readwrite');
  }
}

function stripRuntimeFields(character: CharacterProfile): CharacterProfile {
  if (character.memoryPalaceInjection === undefined && character.roomPlatesInjection === undefined) {
    return character;
  }
  const copy = { ...character };
  delete copy.memoryPalaceInjection;
  delete copy.roomPlatesInjection;
  return copy;
}

/** 立即把角色快照写入当前对应的环形槽位（测试可直接传 now 验证跨分钟轮换）。 */
export function writeCharacterSafetySnapshotNow(
  spaceId: string,
  character: CharacterProfile,
  now = Date.now(),
  replaceSlots = false,
): Promise<SafetySlot | null> {
  return writeSnapshot(spaceId, character, now, replaceSlots ? 'replace' : 'save');
}

async function writeSnapshot(
  spaceId: string,
  character: CharacterProfile,
  now: number,
  mode: 'save' | 'replace' | 'seed',
): Promise<SafetySlot | null> {
  if (!spaceId || !character?.id) return null;
  const replaceSlots = mode === 'replace';
  if (replaceSlots) {
    const key = metaKey(spaceId, character.id);
    const pending = pendingWrites.get(key);
    if (pending) { clearTimeout(pending.timer); pendingWrites.delete(key); }
  }
  try {
    const db = await openSafetyDB();
    const cleaned = structuredClone(stripRuntimeFields(character));
    return await new Promise<SafetySlot | null>((resolve, reject) => {
      const tx = openWriteTx(db, [STORE_META, STORE_SNAPSHOTS]);
      const metaStore = tx.objectStore(STORE_META);
      const snapStore = tx.objectStore(STORE_SNAPSHOTS);
      const mKey = metaKey(spaceId, cleaned.id);
      let chosenSlot: SafetySlot | null = null;

      const getReq = metaStore.get(mKey);
      getReq.onsuccess = () => {
        const prev = getReq.result as SafetyMetaRow | undefined;
        // 查缺和逐条读取之间，正常保存或导入可能已写入更新的档案。
        if (mode === 'seed' && prev) return;
        let nextMeta: SafetyMetaRow;
        if (replaceSlots) {
          snapStore.delete(snapshotKey(spaceId, cleaned.id, 1));
          snapStore.delete(snapshotKey(spaceId, cleaned.id, 2));
        }
        if (!prev || replaceSlots) {
          // 首次落盘写 0 号槽，并把后续活动槽拨到 1 号槽：哪怕几秒后立刻再改，0 号槽也保持静置不被覆盖。
          chosenSlot = 0;
          nextMeta = {
            key: mKey,
            spaceId,
            charId: cleaned.id,
            activeSlot: 1,
            slotOpenedAt: now,
            savedAtBySlot: { 0: now },
          };
        } else {
          let activeSlot: SafetySlot = (prev.activeSlot === 0 || prev.activeSlot === 1 || prev.activeSlot === 2)
            ? prev.activeSlot
            : 0;
          let slotOpenedAt = Number.isFinite(prev.slotOpenedAt) ? prev.slotOpenedAt : now;
          if (now - slotOpenedAt >= SAFETY_ROTATION_WINDOW_MS) {
            activeSlot = ((activeSlot + 1) % SAFETY_SLOT_COUNT) as SafetySlot;
            slotOpenedAt = now;
          }
          chosenSlot = activeSlot;
          nextMeta = {
            key: mKey,
            spaceId,
            charId: cleaned.id,
            activeSlot,
            slotOpenedAt,
            savedAtBySlot: { ...prev.savedAtBySlot, [chosenSlot]: now },
          };
        }
        const snap: SafetySnapshotRow = {
          key: snapshotKey(spaceId, cleaned.id, chosenSlot),
          spaceId,
          charId: cleaned.id,
          slot: chosenSlot,
          savedAt: now,
          character: cleaned,
        };
        metaStore.put(nextMeta);
        snapStore.put(snap);
      };
      tx.oncomplete = () => resolve(chosenSlot);
      tx.onerror = () => reject(tx.error || new Error('写入角色安全快照失败'));
      tx.onabort = () => reject(tx.error || new Error('角色安全快照事务中止'));
    });
  } catch (err) {
    console.warn('[CharacterSafety] 快照写入失败（不影响主库操作）', err);
    return null;
  }
}

type PendingSnapshot = {
  spaceId: string;
  character: CharacterProfile;
  timer: ReturnType<typeof setTimeout>;
};

const pendingWrites = new Map<string, PendingSnapshot>();
let lifecycleBound = false;

function ensureLifecycleFlush() {
  if (lifecycleBound || typeof window === 'undefined' || typeof document === 'undefined') return;
  lifecycleBound = true;
  const flushOnHide = () => {
    if (document.visibilityState === 'hidden') void flushCharacterSafetySnapshots();
  };
  document.addEventListener('visibilitychange', flushOnHide);
  window.addEventListener('pagehide', () => { void flushCharacterSafetySnapshots(); });
}

/** 合并短时间内的连续保存，后台异步落盘，不阻塞主库写入。 */
export function scheduleCharacterSafetySnapshot(
  spaceId: string,
  character: CharacterProfile,
  delayMs = DEFAULT_DEBOUNCE_MS,
): void {
  if (!spaceId || !character?.id) return;
  ensureLifecycleFlush();
  const key = metaKey(spaceId, character.id);
  const existing = pendingWrites.get(key);
  if (existing) clearTimeout(existing.timer);
  const snapshot = stripRuntimeFields(character);
  const timer = setTimeout(() => {
    pendingWrites.delete(key);
    void writeCharacterSafetySnapshotNow(spaceId, snapshot);
  }, delayMs);
  pendingWrites.set(key, { spaceId, character: snapshot, timer });
}

/** 冲刷所有排队中的安全快照（页面切后台或测试断言前调用）。 */
export async function flushCharacterSafetySnapshots(): Promise<void> {
  const items = [...pendingWrites.values()];
  pendingWrites.clear();
  for (const item of items) clearTimeout(item.timer);
  await Promise.all(items.map(item => writeCharacterSafetySnapshotNow(item.spaceId, item.character)));
}

/** 启动空闲时为尚无安全快照的存量角色补齐首份基线，老用户升级后无需手动改角色即受保护。 */
export async function seedMissingCharacterSafetySnapshots(
  spaceId: string,
  keys: readonly IDBValidKey[],
  readCharacter: (key: IDBValidKey) => Promise<CharacterProfile | undefined>,
): Promise<number> {
  if (!spaceId || !keys.length) return 0;
  try {
    const db = await openSafetyDB();
    const existingKeys = await new Promise<Set<string>>((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).index('bySpace').getAllKeys(IDBKeyRange.only(spaceId));
      req.onsuccess = () => resolve(new Set((req.result || []).map(String)));
      req.onerror = () => reject(req.error);
    });
    let seeded = 0;
    for (const key of keys) {
      if (existingKeys.has(metaKey(spaceId, String(key)))) continue;
      const char = await readCharacter(key);
      if (!char?.id || char.id !== key) continue;
      const slot = await writeSnapshot(spaceId, char, Date.now(), 'seed');
      if (slot !== null) seeded++;
    }
    return seeded;
  } catch {
    return 0;
  }
}

function readSingleSlotIsolated(db: IDBDatabase, key: string): Promise<SafetySnapshotRow | null> {
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
      const req = tx.objectStore(STORE_SNAPSHOTS).get(key);
      req.onsuccess = () => resolve((req.result as SafetySnapshotRow | undefined) ?? null);
      req.onerror = event => {
        event.preventDefault();
        resolve(null);
      };
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * 主库某张角色卡报 `NotReadableError` 时，逐槽独立读取（每槽单独只读事务，单槽也坏时不波及其余槽），
 * 挑出完好且保存时间最新的一份返回。
 */
export async function recoverCharacterFromSafetySnapshot(
  spaceId: string,
  charId: string,
): Promise<CharacterProfile | null> {
  if (!spaceId || !charId) return null;
  // 取消尚在防抖队列里的旧写，避免覆盖或干扰恢复
  const pendingKey = metaKey(spaceId, charId);
  const pending = pendingWrites.get(pendingKey);
  if (pending) {
    clearTimeout(pending.timer);
    pendingWrites.delete(pendingKey);
  }
  try {
    const db = await openSafetyDB();
    const candidates: SafetySnapshotRow[] = [];
    for (const slot of [0, 1, 2] as const) {
      const row = await readSingleSlotIsolated(db, snapshotKey(spaceId, charId, slot));
      if (row?.character && row.character.id === charId && typeof row.character.name === 'string') {
        candidates.push(row);
      }
    }
    if (!candidates.length) return null;
    candidates.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    return stripRuntimeFields(candidates[0].character);
  } catch {
    return null;
  }
}

/** 删除单个角色时同步清理其全部安全快照槽位。 */
export async function deleteCharacterSafetySnapshots(spaceId: string, charId: string): Promise<void> {
  if (!spaceId || !charId) return;
  const pKey = metaKey(spaceId, charId);
  const pending = pendingWrites.get(pKey);
  if (pending) {
    clearTimeout(pending.timer);
    pendingWrites.delete(pKey);
  }
  try {
    const db = await openSafetyDB();
    await new Promise<void>(resolve => {
      const tx = db.transaction([STORE_META, STORE_SNAPSHOTS], 'readwrite');
      tx.objectStore(STORE_META).delete(pKey);
      const snapStore = tx.objectStore(STORE_SNAPSHOTS);
      for (const slot of [0, 1, 2] as const) snapStore.delete(snapshotKey(spaceId, charId, slot));
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => resolve();
    });
  } catch { /* best effort */ }
}

/** 删除或整表覆盖某个用户空间的角色表时，清理该空间旧的安全快照。 */
export async function deleteSpaceSafetySnapshots(spaceId: string, keep?: ReadonlySet<string>): Promise<void> {
  if (!spaceId) return;
  const keepMeta = new Set<string>(), keepSlots = new Set<string>();
  for (const id of keep ?? []) {
    keepMeta.add(metaKey(spaceId, id));
    for (const slot of [0, 1, 2] as const) keepSlots.add(snapshotKey(spaceId, id, slot));
  }
  for (const [key, item] of pendingWrites.entries()) {
    if (item.spaceId === spaceId && !keep?.has(item.character.id)) {
      clearTimeout(item.timer);
      pendingWrites.delete(key);
    }
  }
  try {
    const db = await openSafetyDB();
    await new Promise<void>(resolve => {
      const tx = db.transaction([STORE_META, STORE_SNAPSHOTS], 'readwrite');
      for (const storeName of [STORE_META, STORE_SNAPSHOTS]) {
        const store = tx.objectStore(storeName);
        const cursorReq = store.index('bySpace').openKeyCursor(IDBKeyRange.only(spaceId));
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor) return;
          const retained = storeName === STORE_META ? keepMeta : keepSlots;
          if (!retained.has(String(cursor.primaryKey))) store.delete(cursor.primaryKey);
          cursor.continue();
        };
      }
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => resolve();
    });
  } catch { /* best effort */ }
}

/** 重置全部本地数据时一并删除安全快照库。 */
export async function resetAllCharacterSafetySnapshots(): Promise<void> {
  for (const item of pendingWrites.values()) clearTimeout(item.timer);
  pendingWrites.clear();
  if (safetyDbPromise) {
    try { (await safetyDbPromise).close(); } catch { /* ignore */ }
    safetyDbPromise = null;
  }
  if (typeof indexedDB === 'undefined') return;
  await new Promise<void>(resolve => {
    try {
      const req = indexedDB.deleteDatabase(CHARACTER_SAFETY_DB_NAME);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}
