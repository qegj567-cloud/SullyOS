/**
 * 按名字排队：同一时刻只有一个在跑，别的标签页也算。浏览器不支持 Web Locks 时只在本页排队。
 * 页面被杀时锁自己释放。
 */

const inPage = new Map<string, Promise<unknown>>();

export const runExclusive = <T>(name: string, run: () => Promise<T>): Promise<T> => {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) return navigator.locks.request(name, run) as Promise<T>;
  const turn = (inPage.get(name) ?? Promise.resolve()).then(run, run);
  const tail = turn.catch(() => { /* 只用来排队；失败由发起的一方处理 */ });
  inPage.set(name, tail);
  void tail.then(() => { if (inPage.get(name) === tail) inPage.delete(name); });
  return turn;
};

/** 这几个名字里此刻有谁正占着（含别的标签页，浏览器不支持 Web Locks 时只认得出本页的）。 */
export const heldLockNames = async (): Promise<ReadonlySet<string>> => {
  if (typeof navigator === 'undefined' || !navigator.locks?.query) return new Set(inPage.keys());
  return new Set((await navigator.locks.query()).held?.flatMap((lock) => lock.name ?? []));
};
