import { recordDatabaseRead } from './databaseOpenDiagnostics';
import { discardCloudCheck } from './amsgCloudCheckMark';
import { HOST } from './platformWording';

// No database imports: db.ts can report failures without introducing a cycle.
export type DatabaseFailure = { name: string; message: string };
const listeners = new Set<(failure: DatabaseFailure) => void>();

export function databaseFailure(error: unknown): DatabaseFailure {
  try {
    if (error == null) return { name: 'AbortError', message: 'IndexedDB transaction aborted' };
    if (typeof error === 'string') return { name: 'Error', message: error || '未知数据库错误' };
    if (typeof error === 'object') {
      const rec = error as { name?: unknown; message?: unknown; code?: unknown; type?: unknown };
      const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : 'Error';
      if (typeof rec.message === 'string' && rec.message.trim()) {
        return { name, message: rec.message.trim() };
      }
      if (typeof Event !== 'undefined' && error instanceof Event) {
        return { name: error.type || name, message: `${HOST}存储事件异常 (${error.type || 'error'})` };
      }
      if (typeof rec.code === 'string' || typeof rec.code === 'number') {
        return { name, message: `code=${String(rec.code)}` };
      }
      return { name, message: name !== 'Error' ? name : '未知数据库错误' };
    }
    return { name: 'Error', message: String(error) };
  } catch {
    return { name: 'Error', message: '未知数据库错误' };
  }
}

export function reportDatabaseFailure(error: unknown) {
  const failure = databaseFailure(error);
  for (const listener of listeners) listener(failure);
}

export function subscribeDatabaseFailure(listener: (failure: DatabaseFailure) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// ─── 主库被清空重建的识别（docs/backup-pipeline.md「主库被清空重建时的提示」）───
// localStorage 与 IndexedDB 分开存放：库被浏览器清掉时，这里的登记还在，可以拿来对账。
// 两个键都是设备状态，sullyos_notice_ 前缀让各用户空间共用，备份由 privateLocalExcluded 排除。
export const DATABASE_NOTICE_PREFIX = 'sullyos_notice_db_';
const KNOWN_KEY = `${DATABASE_NOTICE_PREFIX}known_v1`;
const LOSS_KEY = `${DATABASE_NOTICE_PREFIX}loss_v1`;
/** reported：浏览器明说库损坏后被它清掉；inferred：登记过的库又从零建了一次。 */
export type DatabaseLossSource = 'reported' | 'inferred';
const lossListeners = new Set<() => void>();

function knownDatabases(): string[] {
  const saved = JSON.parse(localStorage.getItem(KNOWN_KEY) || '[]');
  return Array.isArray(saved) ? saved.filter(name => typeof name === 'string') : [];
}

/** 主库成功打开后登记库名。 */
export function noteDatabaseOpened(name: string) {
  try {
    const names = knownDatabases();
    if (!names.includes(name)) localStorage.setItem(KNOWN_KEY, JSON.stringify([...names, name]));
  } catch { /* 存不了只是少一次识别 */ }
}

/** 主库从版本 0 建出来时调用。登记过的库不会再从零建，除非它被清掉了。 */
export function noteDatabaseCreated(name: string, browserReportedLoss: boolean): DatabaseLossSource | null {
  let source: DatabaseLossSource | null = null;
  try {
    source = browserReportedLoss ? 'reported' : knownDatabases().includes(name) ? 'inferred' : null;
    if (source) localStorage.setItem(LOSS_KEY, source);
  } catch { /* 同上 */ }
  if (source) {
    // 重建出来的库是空的，不能再拿它的角色名单去清云端；用户确认继续之后也一样
    discardCloudCheck();
    for (const listener of lossListeners) listener();
  }
  return source;
}

/** 应用自己删库（重置、删除用户、导入回滚）后撤销登记，之后重建不算丢失。 */
export function forgetDatabase(name: string) {
  try { localStorage.setItem(KNOWN_KEY, JSON.stringify(knownDatabases().filter(known => known !== name))); } catch { /* 同上 */ }
}

/** 还没向用户交代过的丢失；留在 localStorage 里，刷新后仍在。 */
export function pendingDatabaseLoss(): DatabaseLossSource | null {
  try {
    const source = localStorage.getItem(LOSS_KEY);
    return source === 'reported' || source === 'inferred' ? source : null;
  } catch { return null; }
}

/** 用户看过提示后调用。登记整份清掉：其余用户空间的库同样没了，不必逐个再提示。 */
export function acknowledgeDatabaseLoss() {
  try { localStorage.removeItem(LOSS_KEY); localStorage.removeItem(KNOWN_KEY); } catch { /* 同上 */ }
}

export function subscribeDatabaseLoss(listener: () => void) {
  lossListeners.add(listener);
  return () => { lossListeners.delete(listener); };
}

/** Read actual storage before mounting providers that seed defaults or start sync. */
export async function checkDatabaseReadable(open: () => Promise<IDBDatabase>): Promise<void> {
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const stores = ['characters', 'messages', 'assets'];
      const tx = db.transaction(stores, 'readonly');
      // 只确认每张表能实际读键，空表也合法。启动无需统计全表，更不应加载消息正文和媒体。
      for (const name of stores) tx.objectStore(name).getAllKeys(undefined, 1);
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(tx.error || new Error('本地数据读取失败'));
    });
  }
  catch (error) { recordDatabaseRead(db, error); throw error; }
  recordDatabaseRead(db);
}
