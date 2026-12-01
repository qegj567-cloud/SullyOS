// 自定义 App 各项上限的默认值，全部集中在这里。
// 用户能调的只有单个 App 的存储配额（以及第二期的调模型上限），其余是固定的。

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
