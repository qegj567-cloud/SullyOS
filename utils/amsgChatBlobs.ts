/**
 * 即时对话和代跑（utils/amsgCloudGenJob.ts）带的图片：按内容哈希在云端只存一份，每轮只补传云端没有的那几段。
 * 设计与取舍见 docs/amsg2-chat-blobs.md。
 *
 * 前端打包和 worker 到点共用这一份：零浏览器依赖（会被打进 worker bundle），
 * 只用两边都有的 crypto.subtle / TextEncoder。
 */

/** 图片本体所在的 client_state 命名空间，key 是一段内容的 sha256（64 位小写 hex）。 */
export const CHAT_BLOB_NAMESPACE = 'amsg:chat-blob';

/** 保留天数，按最后一次被引用算（受理时续期，见 CHAT_BLOB_TOUCH_OLDER_THAN_MS）。 */
export const CHAT_BLOB_TTL_DAYS = 7;

/**
 * 全部聊天图片在云端库里最多占多少字节（上游 clientStateQuota 的 maxStoredBytes，按落库后的
 * 字节算）。所有角色共用这一个池子：超了就从最久没被引用的开始整条清掉，被清的图下次用到时
 * 云端会说缺、前端照常补传。库里存的是十六进制密文，约为原图的两倍，250 MB 约装 120 MiB 的图，
 * 是每轮带图上限（CHAT_ASSEMBLED_BUDGET_BYTES）的七倍多。Cloudflare 免费版每个 D1 库上限
 * 500 MB，写满后所有写入都失败；这里只用一半，另一半留给角色状态、任务和消息。
 */
export const CHAT_BLOB_POOL_STORED_BYTES = 250 * 1024 * 1024;

/**
 * 受理时只给超过这么久没动过的图续期：每轮都续的话，一张图在窗口里待多久就要被白写多少次。
 * 一天一续，离 7 天的保留期还有六天的余量，到点之前不会被清掉。
 */
export const CHAT_BLOB_TOUCH_OLDER_THAN_MS = 24 * 60 * 60 * 1000;

/** 字符串叶子够这么长才外置；短的换成令牌省不下什么，还多一次读写。 */
export const CHAT_BLOB_MIN_BYTES = 8 * 1024;

/**
 * 分段大小（UTF-8 字节）。比这长的叶子切成连续几段，每段各自按内容哈希存一条 client_state，
 * 补传时一段一个请求。上游 client_state 单条的硬上限是 5 MiB（maxStateValueBytes），手机原图
 * 转成 base64 有 4～11 MiB，整张存不下；2 MiB 一段离单条上限有一倍多的余量，补传一段的 CPU 开销
 * （免费套餐实测 60～270 ms）也远离平台上限。到点读回按批查询，一批几段远低于 D1 单次
 * 查询结果 50 MB 的上限（见 worker/amsg/src/index.ts 读图那一段）。
 * 一张图因此没有单独的上限，只受下面的拼装后总量约束。
 */
export const CHAT_BLOB_PART_BYTES = 2 * 1024 * 1024;

/**
 * 把图全部填回去之后的 chat 段总量上限，与本地生成一样宽：本地一次请求最多带 12 MB 图片
 * （utils/chatImageBudget.ts 的 CHAT_IMAGE_BUDGET_BYTES），转成 base64 约 16 MiB。
 * 云端到点要把这一轮的图全部读回、填进消息、拼请求体：免费套餐实测 16～48 MiB 都能跑完，
 * 56 MiB 贴边，64 MiB 起 Worker 内存超限（Invalid string length）。16 MiB 离它有三倍多的余量。
 * 一次查询读 24 MiB 会撞 D1 单次查询结果 50 MB 的上限（库里存的是十六进制密文，约为原来的
 * 两倍），所以到点读图分批查询，单批远小于这个量。
 */
export const CHAT_ASSEMBLED_BUDGET_BYTES = 16 * 1024 * 1024;

const TOKEN_PREFIX = 'amsgblob:';
/** 令牌是 `amsgblob:` 后面跟各段的哈希，按顺序用逗号连起来；只有一段时就是一个哈希。 */
const TOKEN_RE = /^amsgblob:([0-9a-f]{64}(?:,[0-9a-f]{64})*)$/;
/** 一个合法的分段键（受理时校验 chatBlobKeys 也用它）。 */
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

export const sha256Hex = async (text: string): Promise<string> => {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
};

/**
 * 把一个字符串切成 UTF-8 字节数都不超过 CHAT_BLOB_PART_BYTES 的连续几段，按顺序拼回去就是原串。
 * encodeInto 按完整的码点往缓冲区里写、放不下就停，read 是吃掉的 UTF-16 单元数，所以切口
 * 不会落在代理对中间。
 */
export const splitChatBlob = (text: string): string[] => {
  if (text.length * 3 <= CHAT_BLOB_PART_BYTES) return [text];
  const buffer = new Uint8Array(CHAT_BLOB_PART_BYTES);
  const parts: string[] = [];
  for (let start = 0; start < text.length;) {
    const { read } = encoder.encodeInto(text.slice(start), buffer);
    parts.push(text.slice(start, start + read));
    start += read;
  }
  return parts;
};

/**
 * 把够长的叶子整体换成令牌：长的先切段，令牌是 `amsgblob:<段1哈希>,<段2哈希>,…`。返回新的
 * messages（不改入参）和「段哈希 → 段内容」；同一张图出现几次、同样的段出现几次都只算一份。
 */
export const externalizeChatBlobs = async <T extends ChatMessage>(
  messages: T[],
): Promise<{ messages: T[]; blobs: Map<string, string> }> => {
  const tokenByLeaf = new Map<string, string>();
  const blobs = new Map<string, string>();
  for (const message of messages) {
    for (const leaf of chatBlobLeaves(message.content)) {
      if (tokenByLeaf.has(leaf)) continue;
      const hashes: string[] = [];
      for (const part of splitChatBlob(leaf)) {
        const hash = await sha256Hex(part);
        blobs.set(hash, part);
        hashes.push(hash);
      }
      tokenByLeaf.set(leaf, `${TOKEN_PREFIX}${hashes.join(',')}`);
    }
  }
  if (blobs.size === 0) return { messages, blobs };
  return {
    messages: messages.map((message) => ({
      ...message,
      content: mapNonTextLeaves(message.content, (leaf) => tokenByLeaf.get(leaf) ?? leaf),
    }) as T),
    blobs,
  };
};

/** 消息里引用到的全部分段哈希（去重，按首次出现排序；同一张图的各段挨在一起）。 */
export const collectChatBlobKeys = (messages: ChatMessage[]): string[] => {
  const keys = new Set<string>();
  for (const message of messages) {
    mapNonTextLeaves(message.content, (leaf) => {
      const match = TOKEN_RE.exec(leaf);
      if (match) match[1].split(',').forEach((key) => keys.add(key));
      return leaf;
    });
  }
  return [...keys];
};

/**
 * 把令牌换回原字符串（各段按顺序拼起来），结果与外置之前逐字节一致。lookup 里缺任何一段都抛错：
 * 调用方应该先 collectChatBlobKeys、读齐了再填，缺图要走明确的失败，不能把令牌或半张图发给模型。
 */
export const inlineChatBlobs = <T extends ChatMessage>(messages: T[], lookup: ReadonlyMap<string, string>): T[] =>
  messages.map((message) => ({
    ...message,
    content: mapNonTextLeaves(message.content, (leaf) => {
      const match = TOKEN_RE.exec(leaf);
      if (!match) return leaf;
      return match[1].split(',').map((key) => {
        const value = lookup.get(key);
        if (value === undefined) throw new Error(`聊天图片缺失：${key}`);
        return value;
      }).join('');
    }),
  }) as T);
