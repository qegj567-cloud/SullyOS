/**
 * 即时对话的聊天图片：按内容哈希在云端只存一份，每轮只补传云端没有的那几张。
 * 设计与取舍见 docs/amsg2-chat-blobs.md。
 *
 * 前端打包和 worker 到点共用这一份：零浏览器依赖（会被打进 worker bundle），
 * 只用两边都有的 crypto.subtle / TextEncoder。
 */

/** 图片本体所在的 client_state 命名空间，key 是内容的 sha256（64 位小写 hex）。 */
export const CHAT_BLOB_NAMESPACE = 'amsg:chat-blob';

/** 保留天数，按最后一次被引用算（受理时续期，见 CHAT_BLOB_TOUCH_OLDER_THAN_MS）。 */
export const CHAT_BLOB_TTL_DAYS = 7;

/**
 * 受理时只给超过这么久没动过的图续期：每轮都续的话，一张图在窗口里待多久就要被白写多少次。
 * 一天一续，离 7 天的保留期还有六天的余量，到点之前不会被清掉。
 */
export const CHAT_BLOB_TOUCH_OLDER_THAN_MS = 24 * 60 * 60 * 1000;

/** 字符串叶子够这么长才外置；短的换成令牌省不下什么，还多一次读写。 */
export const CHAT_BLOB_MIN_BYTES = 8 * 1024;

/**
 * 单张上限。补传一张图就是一次 PUT /client-state，跑在 Worker 的普通请求里：免费套餐上实测
 * CPU 约每 MiB 250～450 ms，而 CPU 上限是一份会被用尽、慢慢恢复的短时额度。3 MiB 约 1 秒、
 * 实测稳定；3.5～5 MiB 就时过时不过，在被平台掐掉的边缘。它也低于上游 client_state 单条
 * 5 MiB 的硬上限（maxStateValueBytes），所以补传不会被上游拒掉。
 */
export const CHAT_BLOB_MAX_BYTES = 3 * 1024 * 1024;

/**
 * 把图全部填回去之后的 chat 段总量上限。云端到点要在 Worker 内存里把图读回来、填进消息、再拼
 * 请求体，同一批字节会同时存在好几份。免费套餐实测：2～14 MiB 都能跑完，CPU 约每 MiB 60～80 ms
 * （8 MiB 约 0.5～1 秒）；16 MiB 三次都在回复产出之后被平台重置。8 MiB 离出事的量有一倍余量。
 */
export const CHAT_ASSEMBLED_BUDGET_BYTES = 8 * 1024 * 1024;

const TOKEN_PREFIX = 'amsgblob:';
const TOKEN_RE = /^amsgblob:([0-9a-f]{64})$/;
/** 一个合法的图片键（受理时校验 chatBlobKeys 也用它）。 */
export const CHAT_BLOB_KEY_RE = /^[0-9a-f]{64}$/;

type ChatMessage = { role: string; content: unknown };

const encoder = new TextEncoder();

/** 不 encode 就能判断的先判断：UTF-8 字节数落在 [length, 3 × length] 之间。 */
const isLongEnough = (text: string): boolean => {
  if (text.length >= CHAT_BLOB_MIN_BYTES) return true;
  if (text.length * 3 < CHAT_BLOB_MIN_BYTES) return false;
  return encoder.encode(text).length >= CHAT_BLOB_MIN_BYTES;
};

const mapLeaves = (value: unknown, visit: (leaf: string) => string): unknown => {
  if (typeof value === 'string') return visit(value);
  if (Array.isArray(value)) return value.map((item) => mapLeaves(item, visit));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapLeaves(item, visit)]));
  }
  return value;
};

/**
 * 只动结构化 content 里非 text 分段内的字符串叶子。分段内部长什么样是各家 chat API 的方言
 * （OpenAI 的 image_url.url 是 data URL，别家可能是裸 base64 字段），这里不解释，统一按
 * 「够长的字符串叶子」处理。text 分段和纯字符串 content 是用户写的字，一个都不碰。
 */
const mapNonTextLeaves = (content: unknown, visit: (leaf: string) => string): unknown =>
  Array.isArray(content)
    ? content.map((part) => ((part as { type?: unknown } | null)?.type === 'text' ? part : mapLeaves(part, visit)))
    : content;

/** 一条消息 content 里会被外置的叶子（够长、在非 text 分段里）。 */
export const chatBlobLeaves = (content: unknown): string[] => {
  const leaves: string[] = [];
  mapNonTextLeaves(content, (leaf) => {
    if (isLongEnough(leaf)) leaves.push(leaf);
    return leaf;
  });
  return leaves;
};

const sha256Hex = async (text: string): Promise<string> => {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
};

/**
 * 把够长的叶子整体换成 `amsgblob:<sha256>` 令牌。返回新的 messages（不改入参）和
 * 「哈希 → 原字符串」；同一张图出现几次都只算一份。
 */
export const externalizeChatBlobs = async <T extends ChatMessage>(
  messages: T[],
): Promise<{ messages: T[]; blobs: Map<string, string> }> => {
  const hashByLeaf = new Map<string, string>();
  for (const message of messages) {
    for (const leaf of chatBlobLeaves(message.content)) {
      if (!hashByLeaf.has(leaf)) hashByLeaf.set(leaf, await sha256Hex(leaf));
    }
  }
  const blobs = new Map<string, string>();
  for (const [leaf, hash] of hashByLeaf) blobs.set(hash, leaf);
  if (blobs.size === 0) return { messages, blobs };
  return {
    messages: messages.map((message) => ({
      ...message,
      content: mapNonTextLeaves(message.content, (leaf) => {
        const hash = hashByLeaf.get(leaf);
        return hash ? `${TOKEN_PREFIX}${hash}` : leaf;
      }),
    }) as T),
    blobs,
  };
};

/** 消息里引用到的全部图片哈希（去重，按首次出现排序）。 */
export const collectChatBlobKeys = (messages: ChatMessage[]): string[] => {
  const keys = new Set<string>();
  for (const message of messages) {
    mapNonTextLeaves(message.content, (leaf) => {
      const match = TOKEN_RE.exec(leaf);
      if (match) keys.add(match[1]);
      return leaf;
    });
  }
  return [...keys];
};

/**
 * 把令牌换回原字符串，结果与外置之前逐字节一致。lookup 里缺任何一个都抛错：
 * 调用方应该先 collectChatBlobKeys、读齐了再填，缺图要走明确的失败，不能把令牌发给模型。
 */
export const inlineChatBlobs = <T extends ChatMessage>(messages: T[], lookup: ReadonlyMap<string, string>): T[] =>
  messages.map((message) => ({
    ...message,
    content: mapNonTextLeaves(message.content, (leaf) => {
      const match = TOKEN_RE.exec(leaf);
      if (!match) return leaf;
      const value = lookup.get(match[1]);
      if (value === undefined) throw new Error(`聊天图片缺失：${match[1]}`);
      return value;
    }),
  }) as T);
