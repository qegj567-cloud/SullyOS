/**
 * 到点把消息里的图片令牌换回原图（即时对话和代跑共用，见 docs/amsg2-chat-blobs.md）。
 *
 * 填好的消息只能用于这一次模型调用：图片不能跟着任何状态写回云端，要落库的一律用令牌形态的那份。
 */

import { CHAT_BLOB_NAMESPACE, collectChatBlobKeys, inlineChatBlobs } from '../../../utils/amsgChatBlobs';

type ReadState = (namespace: string, options: { keys: string[] }) => Promise<Array<{ key: string; value: string }>>;

/** missing 是云端已经没有的段数，大于 0 时消息原样返回、不能发给模型。没有令牌时不读库。 */
export const fillChatBlobs = async <T extends { role: string; content: unknown }>(
  readState: ReadState,
  messages: T[],
): Promise<{ messages: T[]; missing: number }> => {
  const keys = collectChatBlobKeys(messages);
  if (keys.length === 0) return { messages, missing: 0 };
  // 分批读：D1 单次查询结果最多 50 MB，库里是十六进制密文（约为原文两倍），整轮 16 MiB 一次读
  // 会贴着上限。一批 max(4, ceil(n/8)) 段，最多 8 次调用；2 MiB 一段时一批 4 段约 8 MiB 原文、
  // 17 MB 密文（段数多到单批变大时，单批也大不过整轮的 16 MiB，约 34 MB 密文）。上游一次
  // readState({ keys }) 只查两次 D1：根行一次、分块切片一次，各自的多条语句都放进同一次
  // batch()、按一次计。最坏 8 × 2 = 16 次，离免费套餐每次调用 50 次的上限还远。
  const batchSize = Math.max(4, Math.ceil(keys.length / 8));
  const blobs = new Map<string, string>();
  for (let start = 0; start < keys.length; start += batchSize) {
    const rows = await readState(CHAT_BLOB_NAMESPACE, { keys: keys.slice(start, start + batchSize) });
    for (const row of rows) if (typeof row.value === 'string') blobs.set(row.key, row.value);
  }
  const missing = keys.filter((key) => !blobs.has(key)).length;
  return missing > 0 ? { messages, missing } : { messages: inlineChatBlobs(messages, blobs), missing: 0 };
};
