// 自定义 App 各项上限的默认值，全部集中在这里。
// 用户能调的只有单个 App 的存储配额、对话 / 识图 / 语音合成各自的三个次数上限、召回记忆和自动写入的每日上限，其余是固定的。
import type { CustomAppModelKind, CustomAppModelLimits } from './types';

const MB = 1024 * 1024;

/**
 * 当前宿主支持的接口版本；包的 `api` 高于它就拒装。
 * 哪些权限、字段和写入目标从哪个版本起才有，登记在 manifest.ts 的 API_VERSION_FEATURES。
 *
 * 注意：Discord 机器人每小时从 GitHub 上 master 分支的这个文件读取下面这一行，据此在论坛帖子里标注「仅 canary 测试版可用」。
 * 移动本文件，或改这个常量的名字、写法时，要同步改 infra/amsg-relay/relay.py 的 STABLE_API_URL、STABLE_API_RE 并更新中转机，
 * 否则机器人读不到，标注会停在旧版本。
 */
export const CUSTOM_APP_API_VERSION = 5;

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
export const MODEL_MAX_MESSAGES = 60;
/** sully.model.confirm 一批最多几位角色。胶囊上要把名字全列出来，再多就看不过来；不超过默认的每分钟次数，一分钟里只请一批时不会碰到频率提示。 */
export const MODEL_BATCH_MAX = 10;

// ---- 识图与语音合成 ----
// 两种各有自己的三个次数上限，不和对话混算，用户同样可以按 App 调。
// shortcut: 下面几组默认值和档位都是没有实测依据的初值，有了使用数据再调
/** 识图一次也是一次多模态模型请求，花费和对话一个量级，默认值和档位照对话那组。 */
export const VISION_AUTO_PER_DAY_DEFAULT = MODEL_AUTO_PER_DAY_DEFAULT;
export const VISION_USER_PER_DAY_DEFAULT = MODEL_USER_PER_DAY_DEFAULT;
export const VISION_USER_PER_MINUTE_DEFAULT = MODEL_USER_PER_MINUTE_DEFAULT;
/** 语音合成一句一次，读一段剧情要连着合成好几句，所以给得比对话宽：默认值是对话的两倍。 */
export const SPEECH_AUTO_PER_DAY_DEFAULT = 50;
export const SPEECH_USER_PER_DAY_DEFAULT = 300;
export const SPEECH_USER_PER_MINUTE_DEFAULT = 20;
export const SPEECH_AUTO_PER_DAY_STEPS = [0, 25, 50, 100, 200, 500];
export const SPEECH_USER_PER_DAY_STEPS = [100, 300, 1000, 3000];
export const SPEECH_USER_PER_MINUTE_STEPS = [10, 20, 30, 60];

/** 一个次数上限：存在 modelLimits 的哪个字段、默认值、应用管理里的档位。 */
interface KindLimit {
  field: keyof CustomAppModelLimits;
  fallback: number;
  steps: number[];
}
/** 三种调用类型各自的三个次数上限：自动触发每天、用户触发每天、用户触发每分钟。 */
export const MODEL_KIND_LIMITS: Record<CustomAppModelKind, { auto: KindLimit; userDaily: KindLimit; userMinute: KindLimit }> = {
  chat: {
    auto: { field: 'autoPerDay', fallback: MODEL_AUTO_PER_DAY_DEFAULT, steps: MODEL_AUTO_PER_DAY_STEPS },
    userDaily: { field: 'userPerDay', fallback: MODEL_USER_PER_DAY_DEFAULT, steps: MODEL_USER_PER_DAY_STEPS },
    userMinute: { field: 'userPerMinute', fallback: MODEL_USER_PER_MINUTE_DEFAULT, steps: MODEL_USER_PER_MINUTE_STEPS },
  },
  vision: {
    auto: { field: 'visionAutoPerDay', fallback: VISION_AUTO_PER_DAY_DEFAULT, steps: MODEL_AUTO_PER_DAY_STEPS },
    userDaily: { field: 'visionUserPerDay', fallback: VISION_USER_PER_DAY_DEFAULT, steps: MODEL_USER_PER_DAY_STEPS },
    userMinute: { field: 'visionUserPerMinute', fallback: VISION_USER_PER_MINUTE_DEFAULT, steps: MODEL_USER_PER_MINUTE_STEPS },
  },
  speech: {
    auto: { field: 'speechAutoPerDay', fallback: SPEECH_AUTO_PER_DAY_DEFAULT, steps: SPEECH_AUTO_PER_DAY_STEPS },
    userDaily: { field: 'speechUserPerDay', fallback: SPEECH_USER_PER_DAY_DEFAULT, steps: SPEECH_USER_PER_DAY_STEPS },
    userMinute: { field: 'speechUserPerMinute', fallback: SPEECH_USER_PER_MINUTE_DEFAULT, steps: SPEECH_USER_PER_MINUTE_STEPS },
  },
};

/**
 * 识图收的图片：整个 data: 地址的字符数上限。宿主选图缩到 1568 像素的 JPEG，远在这个数以下；
 * 也低于渲染器单个字符串的上限，选来的图能直接放进 img 的 src。
 */
export const VISION_IMAGE_MAX_LENGTH = 5 * MB;
/** 识图的提问。 */
export const VISION_PROMPT_MAX_LENGTH = 2_000;
/** 宿主选图时把长边缩到这么多像素以内，JPEG。 */
export const IMAGE_PICK_MAX_SIDE = 1568;
/** 语音合成一次的文字。 */
export const SPEECH_TEXT_MAX_LENGTH = 1_000;
/** App 自带的声音：整个 data: 地址的字符数上限（约 1.5 MB 的音频）。 */
export const AUDIO_DATA_MAX_LENGTH = 2 * MB;
/** App 自带的声音同时最多播几路。 */
export const AUDIO_MAX_CHANNELS = 4;

// ---- 桌面组件 ----
// 模板写在 manifest 里（这样才算进指纹），manifest 本身不超过 PACKAGE_MANIFEST_MAX_BYTES：
// 4 个 12 KB 的模板转成 JSON 字符串后约 56 KB，再加上其余字段刚好放得下，所以 manifest 的上限不用跟着调。
/** 一个包最多登记几个组件。 */
export const WIDGETS_MAX = 4;
/** 单个组件模板的 html 加 css 的 UTF-8 字节数上限。 */
export const WIDGET_TEMPLATE_MAX_BYTES = 12 * 1024;
/** 单个组件最多声明几个文字位。 */
export const WIDGET_SLOTS_MAX = 16;
/** 文字位的默认文字和 App 给的每个值的字数上限。 */
export const WIDGET_TEXT_MAX_LENGTH = 200;

// ---- 供角色使用 ----
/** 一个包最多登记几个快捷方式。 */
export const SHORTCUTS_MAX = 8;
export const SHORTCUT_DESCRIPTION_MAX_LENGTH = 100;
/** 单个快捷方式最多几个参数，以及角色给的每个参数值的字数上限（超出的截断）。 */
export const SHORTCUT_PARAMS_MAX = 4;
export const SHORTCUT_ARG_MAX_LENGTH = 200;
/** 参数显示名（params 的 label）的字数上限。 */
export const SHORTCUT_PARAM_LABEL_MAX_LENGTH = 40;
/** 角色一轮回复最多落几张快捷方式卡片，和生活记录代记同一个数，防止模型连着写十几个。 */
export const SHORTCUT_CARDS_PER_TURN = 4;
/** 每一段状态的字数上限。一两句话放不下成段的诱导，见 docs/custom-apps.md「供角色使用」。 */
export const STATUS_TEXT_MAX_LENGTH = 200;

// ---- 写入 ----
/** 自动触发的写入每日次数，用户可调。用户触发的每次都绑定一次点按，不另设次数。 */
export const WRITE_AUTO_PER_DAY_DEFAULT = 20;
/** 一次 sully.write 最多写几笔。确认框要逐笔列全，再多用户就不会往下看了。 */
export const WRITE_BATCH_MAX = 10;
/** 应用管理里自动写入每日上限的档位。恢复备份时超出首尾两档的值夹回这个范围。 */
export const WRITE_AUTO_PER_DAY_STEPS = [0, 5, 20, 50, 100];

// ---- 联网 ----
// shortcut: 两个次数是没有实测依据的初值，正常的 App 经常撞上就放宽
/** 每个 App 的联网次数，带填值的和不带填值的请求合计。到了直接拒，用户不可调。 */
export const NETWORK_PER_MINUTE = 30;
export const NETWORK_PER_DAY = 500;
/** 一次请求最多等多久，读响应正文也算在内。 */
export const NETWORK_TIMEOUT_MS = 20_000;
export const NETWORK_RESPONSE_MAX_BYTES = 1 * MB;
/** App 给的填值序列化后的字节数上限，以及填完的请求体的字节数上限。 */
export const NETWORK_VALUES_MAX_BYTES = 64 * 1024;
export const NETWORK_BODY_MAX_BYTES = 256 * 1024;
/** 填值里对象和数组最多套几层。 */
export const NETWORK_VALUES_MAX_DEPTH = 32;
/** 填完的单个请求头的值的字数上限，密钥不算在内。 */
export const NETWORK_HEADER_VALUE_MAX_LENGTH = 1_000;
