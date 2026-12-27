import { afterEach, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { checkDatabaseReadable, subscribeDatabaseFailure } from './databaseHealth';

afterEach(() => vi.restoreAllMocks());

it('checks existing records with readonly transactions and preserves empty/new archives', async () => {
  const factory = new IDBFactory();
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open('readability-test', 1);
    request.onupgradeneeded = () => {
      for (const name of ['characters', 'messages', 'assets']) request.result.createObjectStore(name, { keyPath: 'id' });
      request.transaction!.objectStore('characters').put({ id: 'kept', name: '旧角色' });
      request.transaction!.objectStore('messages').put({ id: 7, content: '旧聊天' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const original = db.transaction.bind(db);
  const transactions = vi.spyOn(db, 'transaction');
  const keys = vi.spyOn(IDBObjectStore.prototype, 'getAllKeys');
  const count = vi.spyOn(IDBObjectStore.prototype, 'count');
  const values = vi.spyOn(IDBObjectStore.prototype, 'getAll');
  try {
    await expect(checkDatabaseReadable(async () => db)).resolves.toBeUndefined();
    expect(transactions.mock.calls).toEqual([[['characters', 'messages', 'assets'], 'readonly']]);
    expect(keys.mock.contexts.map(store => (store as IDBObjectStore).name)).toEqual(['characters', 'messages', 'assets']);
    expect(keys.mock.calls).toEqual([[undefined, 1], [undefined, 1], [undefined, 1]]);
    expect(count).not.toHaveBeenCalled();
    expect(values).not.toHaveBeenCalled();
    const tx = db.transaction('characters', 'readonly');
    const request = tx.objectStore('characters').get('kept');
    await new Promise<void>(resolve => { tx.oncomplete = () => resolve(); });
    expect(request.result).toEqual({ id: 'kept', name: '旧角色' });

    const error = new DOMException('Failed to read keys', 'UnknownError');
    keys.mockImplementationOnce(() => { throw error; });
    await expect(checkDatabaseReadable(async () => db)).rejects.toBe(error);

    transactions.mockImplementation((...args: Parameters<IDBDatabase['transaction']>) => {
      const transaction = original(...args);
      queueMicrotask(() => transaction.abort());
      return transaction;
    });
    await expect(checkDatabaseReadable(async () => db)).rejects.toThrow('本地数据读取失败');
  } finally { db.close(); }
});

it('reports an open failure without deleting or replacing the database, and allows a later retry', async () => {
  const { DB, openDB } = await import('./db');
  await DB.saveCharacter({ id: 'preserved-character', name: '旧角色' } as any);
  const db = await openDB();
  db.onversionchange?.call(db, new Event('versionchange') as IDBVersionChangeEvent);
  const failure = new DOMException('Index with the same ID already exists', 'UnknownError');
  const request = { error: failure, onerror: null as any };
  vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => {
    queueMicrotask(() => request.onerror());
    return request as any;
  });
  const deleteSpy = vi.spyOn(indexedDB, 'deleteDatabase');
  const listener = vi.fn(), unsubscribe = subscribeDatabaseFailure(listener);
  try {
    await expect(openDB()).rejects.toThrow('Index with the same ID already exists');
    expect(listener).toHaveBeenCalledWith({ name: 'UnknownError', message: failure.message });
    expect(deleteSpy).not.toHaveBeenCalled();
    expect((await DB.getAllCharacters()).find(c => c.id === 'preserved-character')?.name).toBe('旧角色');
  } finally { unsubscribe(); const reopened = await openDB(); reopened.close(); }
});

// 回归守卫：浏览器把损坏的库整个清掉后，重新打开得到的是一个从版本 0 建出来的空库。
// 以前这和全新安装没有区别，应用会不声不响地当新装处理。
it('登记过的主库被外部清掉后从零重建，记为数据丢失；应用自己删库后重建不算', async () => {
  const { DB, openDB } = await import('./db');
  const { acknowledgeDatabaseLoss, pendingDatabaseLoss, subscribeDatabaseLoss } = await import('./databaseHealth');
  acknowledgeDatabaseLoss();
  await DB.deleteDB();
  await openDB(); // 全新安装：没登记过，不算丢失
  expect(pendingDatabaseLoss()).toBeNull();

  await DB.deleteDB(); // 重置、删除用户这类应用内操作
  await openDB();
  expect(pendingDatabaseLoss()).toBeNull();

  const listener = vi.fn(), unsubscribe = subscribeDatabaseLoss(listener);
  try {
    // 绕过应用直接删库，相当于浏览器清库；打开着的连接收到 versionchange 后自行关闭让位
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase('AetherOS_Data');
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
    await openDB();
    expect(pendingDatabaseLoss()).toBe('inferred');
    expect(listener).toHaveBeenCalledOnce();
    const { databaseOpenDiagnostic } = await import('./databaseOpenDiagnostics');
    expect(databaseOpenDiagnostic()).toContain('data-loss（');
  } finally { unsubscribe(); acknowledgeDatabaseLoss(); }
  expect(pendingDatabaseLoss()).toBeNull();
});

it('浏览器自己报告清库时不依赖本机登记；两个记录键各空间共用且不进备份', async () => {
  const { DATABASE_NOTICE_PREFIX, acknowledgeDatabaseLoss, noteDatabaseCreated, pendingDatabaseLoss } = await import('./databaseHealth');
  const { privateLocalExcluded } = await import('./userSpaceBackup');
  const { isSharedSpaceKey } = await import('./userSpaces');
  acknowledgeDatabaseLoss();
  expect(noteDatabaseCreated('never-opened-before', false)).toBeNull();
  expect(noteDatabaseCreated('never-opened-before', true)).toBe('reported');
  expect(pendingDatabaseLoss()).toBe('reported');
  const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter(key => key.startsWith(DATABASE_NOTICE_PREFIX));
  expect(keys.length).toBeGreaterThan(0);
  for (const key of [...keys, `${DATABASE_NOTICE_PREFIX}known_v1`]) {
    expect(isSharedSpaceKey(key)).toBe(true);
    expect(privateLocalExcluded(key)).toBe(true);
  }
  acknowledgeDatabaseLoss();
});
