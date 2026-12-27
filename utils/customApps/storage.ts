// 自定义 App 的 `sully.storage`：主应用收到 App 的 storage.* 调用后只经过这里。
// 调用方是不可信的 App 代码，method 和每个参数都要检查；错误用稳定的英文短码，App 开发者按它判断。
// 桌面组件的数据（widget.set / widget.get）也存在这里：hostApi.ts 先按 manifest 校验好，再交给这里写，
// 和 App 的数据共用配额、限频和这一行的记账。给角色看的状态（status.set）同样。设计见 docs/custom-apps.md「数据」「桌面组件」「供角色使用」。

import { DB } from '../db';
import { announceCustomAppStatusChanged } from './installed';
import { HOST_METHODS } from './protocol';
import {
  STORAGE_KEY_MAX_LENGTH,
  STORAGE_VALUE_MAX_BYTES,
  STORAGE_WRITE_WINDOW_MS,
  STORAGE_WRITES_PER_WINDOW,
} from './limits';
import { CUSTOM_APP_STATUS_DATA_KEY, editCustomAppStatus, parseCustomAppStatus } from './shortcutText';
import { customAppWidgetDataKey, isCustomAppWidgetDataKey } from './widgets';

const encoder = new TextEncoder();
const utf8Bytes = (text: string) => encoder.encode(text).length;

const WRITE_METHODS = new Set<string>(['storage.set', 'storage.remove', 'storage.clear', 'widget.set', 'status.set']);

/** 宿主记在这个 App 名下的几行：组件数据和给角色看的状态。 */
const isHostDataKey = (key: string) => isCustomAppWidgetDataKey(key) || key === CUSTOM_APP_STATUS_DATA_KEY;

export function createCustomAppStorage(appId: string, quotaBytes: number) {
  // 第一次用到时从库里算一次，之后随写入在内存里增减。调用排队串行执行，记账不会被并发写乱。
  let used: number | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  const recentWrites: number[] = [];

  const currentUsage = async () => (used ??= await DB.getCustomAppDataUsage(appId));

  // 组件数据和状态的键归宿主，App 自己的存储碰不到
  const checkKey = (key: unknown): string => {
    if (typeof key !== 'string' || !key || key.length > STORAGE_KEY_MAX_LENGTH || isHostDataKey(key)) throw new Error('invalid_key');
    return key;
  };

  /** 滑动窗口计数。在入队前判断，超限的调用不进队列，App 刷不满队列。 */
  const takeWriteSlot = () => {
    const now = Date.now();
    while (recentWrites.length && recentWrites[0] <= now - STORAGE_WRITE_WINDOW_MS) recentWrites.shift();
    if (recentWrites.length >= STORAGE_WRITES_PER_WINDOW) throw new Error('rate_limited');
    recentWrites.push(now);
  };

  const read = async (key: string) => {
    const record = await DB.getCustomAppData(appId, key);
    return record ? JSON.parse(record.value) : null;
  };

  const write = async (key: string, value: unknown) => {
    let text: unknown;
    try { text = JSON.stringify(value); } catch { throw new Error('not_serializable'); }
    if (typeof text !== 'string') throw new Error('not_serializable');
    const valueBytes = utf8Bytes(text);
    if (valueBytes > STORAGE_VALUE_MAX_BYTES) throw new Error('value_too_large');
    const size = utf8Bytes(key) + valueBytes;
    const before = await currentUsage();
    const previous = await DB.getCustomAppData(appId, key);
    const after = before - (previous?.size ?? 0) + size;
    // 配额被调小、用量已经超了的 App，改小或原样覆盖照常放行，不然它连腾地方都做不到
    if (after > quotaBytes && after > before) throw new Error('quota_exceeded');
    await DB.putCustomAppData({ appId, key, value: text, size, updatedAt: Date.now() });
    used = after;
  };

  const remove = async (key: string) => {
    const before = await currentUsage();
    const previous = await DB.getCustomAppData(appId, key);
    if (!previous) return;
    await DB.deleteCustomAppData(appId, key);
    used = before - previous.size;
  };

  const run = async (method: string, args: unknown[]): Promise<unknown> => {
    const [rawKey, value] = args;
    switch (method) {
      case 'storage.get':
        return read(checkKey(rawKey));
      case 'storage.set':
        await write(checkKey(rawKey), value);
        return undefined;
      case 'storage.remove':
        await remove(checkKey(rawKey));
        return undefined;
      case 'storage.keys':
        return (await DB.listCustomAppDataKeys(appId)).filter((key) => !isHostDataKey(key));
      // 清空也清掉组件数据和状态：它们是这个 App 的数据，用户在应用管理里清空时同样一起删
      case 'storage.clear':
        await DB.clearCustomAppData(appId);
        used = 0;
        announceCustomAppStatusChanged(appId);
        return undefined;
      case 'storage.usage':
        return { used: await currentUsage(), quota: quotaBytes };
      // 组件 id 和值由 hostApi.ts 按 manifest 校验过
      case 'widget.set':
        await write(customAppWidgetDataKey(String(rawKey)), value);
        return undefined;
      case 'widget.get':
        return read(customAppWidgetDataKey(String(rawKey)));
      // 文字和角色由 hostApi.ts 校验过。第二个参数是角色标识，不给就是通用的那一段；空串是清除，一段都不剩时整行删掉
      case 'status.set': {
        const stored = await read(CUSTOM_APP_STATUS_DATA_KEY);
        const next = editCustomAppStatus(parseCustomAppStatus(stored), String(rawKey), typeof value === 'string' ? value : undefined);
        if (next) await write(CUSTOM_APP_STATUS_DATA_KEY, next);
        else await remove(CUSTOM_APP_STATUS_DATA_KEY);
        // 不少 App 每次打开都把同一段再写一遍，没变就不必重传云端快照
        if (JSON.stringify(next) !== JSON.stringify(stored)) announceCustomAppStatusChanged(appId);
        return undefined;
      }
      default:
        throw new Error('unknown_method');
    }
  };

  return {
    call(method: string, args: unknown[]): Promise<unknown> {
      if (typeof method !== 'string' || !(HOST_METHODS as readonly string[]).includes(method)) {
        return Promise.reject(new Error('unknown_method'));
      }
      if (WRITE_METHODS.has(method)) {
        try { takeWriteSlot(); } catch (error) { return Promise.reject(error); }
      }
      const result = queue.then(() => run(method, Array.isArray(args) ? args : []));
      queue = result.catch(() => undefined);
      return result;
    },
  };
}
