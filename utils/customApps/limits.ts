// 自定义 App 各项上限的默认值，全部集中在这里。
// 用户能调的只有单个 App 的存储配额、调模型的三个次数上限、召回记忆和自动写入的每日上限，其余是固定的。

const MB = 1024 * 1024;

/** 当前宿主支持的接口版本；包的 `api` 高于它就拒装。 */
export const CUSTOM_APP_API_VERSION = 1;

// ---- 包 ----
/** zip 文件上限，与美化包一致。 */
export const PACKAGE_MAX_BYTES = 20 * MB;
/** 解压后 app.js 的上限。 */
export const PACKAGE_CODE_MAX_BYTES = 20 * MB;
export const PACKAGE_ICON_MAX_BYTES = 1 * MB;
export const PACKAGE_MANIFEST_MAX_BYTES = 64 * 1024;

// ---- App 自己的存储 ----
/** 一个 App 的默认配额，和包的大小上限是同一个数。 */
export const STORAGE_DEFAULT_QUOTA_BYTES = 20 * MB;
/** 用户可调的范围。 */
export const STORAGE_QUOTA_MIN_BYTES = 1 * MB;
export const STORAGE_QUOTA_MAX_BYTES = 200 * MB;
/** 配额夹到可调范围内；不是有限数字的用默认值。 */
export const clampCustomAppQuota = (bytes: number): number =>
  Math.round(Math.min(STORAGE_QUOTA_MAX_BYTES, Math.max(STORAGE_QUOTA_MIN_BYTES, Number.isFinite(bytes) ? bytes : STORAGE_DEFAULT_QUOTA_BYTES)));
export const STORAGE_VALUE_MAX_BYTES = 4 * MB;
export const STORAGE_KEY_MAX_LENGTH = 256;
/** 写入频率：每个窗口内最多多少次写入，超了直接拒绝。 */
export const STORAGE_WRITE_WINDOW_MS = 10_000;
export const STORAGE_WRITES_PER_WINDOW = 60;

// ---- 运行 ----
/** 渲染器里同时存在的节点数上限，超了就停掉这个 App。 */
export const RENDER_MAX_NODES = 20_000;
/** Worker 每秒最多发多少条消息，超了就停掉这个 App。 */
export const RENDER_MAX_MESSAGES_PER_SECOND = 2_000;
/** 单个字符串（文本、属性值）的长度上限，超了这一条不处理。 */
export const RENDER_MAX_STRING_LENGTH = 8 * MB;
/** 心跳间隔，以及多久没回算无响应。 */
export const HEARTBEAT_INTERVAL_MS = 2_000;
export const HEARTBEAT_TIMEOUT_MS = 8_000;

// ---- 读取 ----
/** `chat.recent` 一次最多给多少条，以及不指定时给多少条。 */
export const CHAT_RECENT_MAX = 50;
export const CHAT_RECENT_DEFAULT = 20;
export const MEMORY_QUERY_MAX_LENGTH = 500;
/** 调模型的确认胶囊多久没人点算拒绝。挑角色、授权这些盖住 App 的弹窗不设超时。 */
export const PROMPT_TIMEOUT_MS = 60_000;

// ---- 调模型 ----
/** 渲染器看到一次真实点按之后，这么久以内的一次调模型算用户触发。 */
export const USER_TAP_WINDOW_MS = 5_000;
/** 自动触发的每日次数，用户可调。 */
export const MODEL_AUTO_PER_DAY_DEFAULT = 25;
/** 用户触发的不计入上面那个数，另有两道保险：防连点的频率上限，和一个正常使用碰不到的每日上限。两个都可以由用户调。 */
export const MODEL_USER_PER_MINUTE_DEFAULT = 10;
export const MODEL_USER_PER_DAY_DEFAULT = 150;
/** 应用管理里三个次数上限可选的档位。恢复备份时超出首尾两档的值夹回这个范围。 */
export const MODEL_AUTO_PER_DAY_STEPS = [0, 10, 25, 50, 100, 200];
export const MODEL_USER_PER_DAY_STEPS = [50, 150, 300, 1000];
export const MODEL_USER_PER_MINUTE_STEPS = [5, 10, 20, 30];
/**
 * App 单独召回记忆的次数。召回不花对话 API 的额度，成本比调模型低得多，也有 App 要成批地取（先取一段时间的记忆再交给模型整理），
 * 所以自成一份额度、默认给得宽。每天的上限用户可以按 App 调；每分钟的是固定的保险，防循环里一口气发出几百个召回把页面拖住。
 */
export const MEMORY_RECALL_PER_DAY_DEFAULT = 1000;
export const MEMORY_RECALL_PER_DAY_STEPS = [200, 1000, 3000, 10000];
// shortcut: 60 是没有实测依据的初值，正常的 App 经常撞上就放宽
export const MEMORY_RECALL_PER_MINUTE = 60;
/** 单次输入（system 加全部消息）的总字数上限。 */
export const MODEL_INPUT_MAX_LENGTH = 30_000;
/** 单次输出的 token 上限，App 可以要得更少。 */
export const MODEL_OUTPUT_MAX_TOKENS = 4_000;
export const MODEL_MAX_MESSAGES = 60;

// ---- 写入 ----
/** 自动触发的写入每日次数，用户可调。用户触发的每次都绑定一次点按，不另设次数。 */
export const WRITE_AUTO_PER_DAY_DEFAULT = 20;
/** 应用管理里自动写入每日上限的档位。恢复备份时超出首尾两档的值夹回这个范围。 */
export const WRITE_AUTO_PER_DAY_STEPS = [0, 5, 20, 50, 100];
