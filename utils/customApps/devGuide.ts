// 给「帮用户写 App 的模型」看的开发文档。协同工作里「App 制作」制作器的提示词用的就是它。
// 读它的模型对这个平台一无所知，只凭这份文档写 App，所以只写在代码里核实过的事：
// 名单、上限和错误码直接取代码里的值；页面接口能不能用以 pipeline.test.ts 的实测为准。
// 设计见 docs/custom-apps.md；devGuide.test.ts 钉着文档的覆盖面和示例的可用性。
import { MAX_PENDING_CALLS } from './hostBridge';
import {
  AUDIO_DATA_MAX_LENGTH,
  AUDIO_MAX_CHANNELS,
  CHAT_RECENT_DEFAULT,
  CHAT_RECENT_MAX,
  CUSTOM_APP_API_VERSION,
  HEARTBEAT_TIMEOUT_MS,
  IMAGE_PICK_MAX_SIDE,
  MEMORY_QUERY_MAX_LENGTH,
  MEMORY_RECALL_PER_DAY_DEFAULT,
  MEMORY_RECALL_PER_MINUTE,
  MODEL_AUTO_PER_DAY_DEFAULT,
  MODEL_BATCH_MAX,
  MODEL_INPUT_MAX_LENGTH,
  MODEL_MAX_MESSAGES,
  MODEL_USER_PER_DAY_DEFAULT,
  MODEL_USER_PER_MINUTE_DEFAULT,
  NETWORK_BODY_MAX_BYTES,
  NETWORK_HEADER_VALUE_MAX_LENGTH,
  NETWORK_PER_DAY,
  NETWORK_PER_MINUTE,
  NETWORK_RESPONSE_MAX_BYTES,
  NETWORK_TIMEOUT_MS,
  NETWORK_VALUES_MAX_BYTES,
  NETWORK_VALUES_MAX_DEPTH,
  PACKAGE_CODE_MAX_BYTES,
  PACKAGE_ICON_MAX_BYTES,
  PACKAGE_MAX_BYTES,
  PROMPT_TIMEOUT_MS,
  RENDER_MAX_MESSAGES_PER_SECOND,
  RENDER_MAX_NODES,
  RENDER_MAX_STRING_LENGTH,
  SHORTCUT_ARG_MAX_LENGTH,
  SHORTCUT_DESCRIPTION_MAX_LENGTH,
  SHORTCUT_PARAMS_MAX,
  SHORTCUTS_MAX,
  SPEECH_AUTO_PER_DAY_DEFAULT,
  SPEECH_TEXT_MAX_LENGTH,
  STATUS_TEXT_MAX_LENGTH,
  SPEECH_USER_PER_DAY_DEFAULT,
  SPEECH_USER_PER_MINUTE_DEFAULT,
  STORAGE_DEFAULT_QUOTA_BYTES,
  STORAGE_KEY_MAX_LENGTH,
  STORAGE_VALUE_MAX_BYTES,
  STORAGE_WRITE_WINDOW_MS,
  STORAGE_WRITES_PER_WINDOW,
  USER_TAP_WINDOW_MS,
  VISION_AUTO_PER_DAY_DEFAULT,
  VISION_IMAGE_MAX_LENGTH,
  VISION_PROMPT_MAX_LENGTH,
  VISION_USER_PER_DAY_DEFAULT,
  VISION_USER_PER_MINUTE_DEFAULT,
  WIDGETS_MAX,
  WIDGET_SLOTS_MAX,
  WIDGET_TEMPLATE_MAX_BYTES,
  WIDGET_TEXT_MAX_LENGTH,
  WRITE_AUTO_PER_DAY_DEFAULT,
  WRITE_BATCH_MAX,
} from './limits';
import { CUSTOM_APP_AUDIO_FORMATS } from './audioData';
import { API_VERSION_FEATURES } from './manifest';
import { PACKAGE_ICON_NAMES } from './package';
import { HOST_ERROR_CODES, type HostErrorCode } from './protocol';
import { EVENTS, GLOBAL_ATTRS, HTML_TAGS, INPUT_TYPES, SVG_ATTRS, SVG_TAGS, TAG_ATTRS } from './renderer';
import { CUSTOM_APP_PERMISSIONS, CUSTOM_APP_SHORTCUT_SCENES, CUSTOM_APP_WRITE_TARGETS, type CustomAppManifest, type CustomAppPermission, type CustomAppShortcutScene, type CustomAppWidget, type CustomAppWriteTarget } from './types';
import { WRITE_LIFE_CATEGORIES } from './writeTargets';
import { FRIEND_POST_TEXT_LIMIT } from '../friendFeedLimits';
import { WIDGET_TEMPLATE_BANNED_TAGS } from '../launcherWidgetTemplate';
import { CUSTOM_APP_WIDGET_EXTRA_BANNED_TAGS } from './widgets';

const MB = 1024 * 1024;
const mb = (bytes: number) => `${bytes / MB} MB`;
const seconds = (ms: number) => `${ms / 1000} 秒`;
const words = (list: Iterable<string>) => [...list].join(' ');

/**
 * manifest 校验里的长度和个数。manifest.ts 没有导出这几个数，
 * devGuide.test.ts 用 validateManifest 逐项按边界核对，校验改了这里不跟着改会挂。
 */
export const MANIFEST_RULES = {
  idMin: 3,
  idMax: 64,
  nameMax: 30,
  versionMax: 20,
  authorMax: 40,
  descriptionMax: 300,
  purposesMax: 10,
  purposeIdMax: 32,
  labelMax: 40,
  writePurposesMax: 10,
  imageUrlsMax: 16,
  imageUrlMaxLength: 300,
  requestsMax: 10,
  requestUrlMaxLength: 500,
  requestHeadersMax: 10,
  requestHeaderMaxLength: 300,
  requestBodyMaxKb: 8,
  secretsMax: 5,
} as const;

/** 每个短码给 App 作者的说明。新加短码不补这里就编译不过。 */
export const HOST_ERROR_HELP: Record<HostErrorCode, string> = {
  unknown_method: '调了不存在的接口',
  too_many_calls: `同时在等结果的调用超过 ${MAX_PENDING_CALLS} 个`,
  internal_error: '宿主这边出了意外，稍后可以重试',
  invalid_key: `存储的键不是 1–${STORAGE_KEY_MAX_LENGTH} 个字符的字符串`,
  not_serializable: '值存不成 JSON（undefined、函数、循环引用等）',
  value_too_large: `单条值超过 ${mb(STORAGE_VALUE_MAX_BYTES)}；组件的文字超过 ${WIDGET_TEXT_MAX_LENGTH} 字；状态超过 ${STATUS_TEXT_MAX_LENGTH} 字`,
  quota_exceeded: '超出这个 App 的存储配额',
  rate_limited: `存储写得太频繁（set、remove、clear、widget.set、status.set 合计每 ${seconds(STORAGE_WRITE_WINDOW_MS)}最多 ${STORAGE_WRITES_PER_WINDOW} 次）`,
  invalid_argument: '参数的类型或形状不对；写入时也指内容不合第 9 节字段表的规矩',
  permission_not_declared: 'manifest 的 permissions 里没申请这项权限',
  denied: '用户拒绝了；调模型时也可能是确认一直没人点',
  character_not_granted: '这个角色不是用户挑给本 App 的，或者已经被删除',
  unknown_purpose: '用途、写入入口或联网请求的 id 没在 manifest 里登记过',
  not_reviewed: '本 App 没过审，不能联网，也不能写状态。重试没用，提示用户安装过审的版本',
  network_failed: '联网请求连不上、超时、被跨域拦下、对方要跳转或响应太大，分不出是哪一种',
  not_user_triggered: '用途或写入入口登记的 trigger 是 user，或者调的是 navigate.chat，这次调用前却没有对应的点按（写入是没有剩下的名额）',
  busy: '已经有一个模型请求在跑（等确认也算），选择器正开着，或者同时在播的声音满了',
  limit_reached: '碰到调模型（对话、识图、语音合成各算各的）、召回记忆、自动写入或联网的次数上限',
  input_too_long: `system 加全部消息超过 ${MODEL_INPUT_MAX_LENGTH} 字；或者图片、提问、朗读的文字、声音超长`,
  no_api: '用户还没配置可用的对话 API；识图时是没配识图 API',
  model_failed: '模型、识图或语音合成请求失败、返回空，或者 App 关闭时请求被中止',
  output_limit: '模型把输出上限用完了还没写出回答（多半是思考用光了额度）。别传太小的 maxTokens，或提示用户调低、关闭思考',
  unavailable: '这项能力用户没开（没开记忆宫殿、没配向量模型；没打开过哔哔或停用了哔哔；角色没配音色或没配语音服务），或者声音放不出来',
  duplicate: '写进记忆宫殿的内容和已有记忆太像，没写',
};

/** 每项权限管哪个接口。新加权限不补这里就编译不过。 */
const PERMISSION_HELP: Record<CustomAppPermission, string> = {
  characters: '让用户挑角色：sully.characters.pick / list；角色挂载的世界书：sully.worldbook.list；跳到角色私聊：sully.navigate.chat',
  'user.profile': '用户的名字和人设：sully.user.profile',
  'chat.read': '某个角色最近的私聊：sully.chat.recent',
  'memory.recall': '某个角色的记忆：sully.memory.recall / daily / monthly',
  'calendar.read': '某个角色的纪念日：sully.calendar.anniversaries',
  model: '调模型（对话）：sully.model.generate',
  vision: '识图：sully.vision.describe',
  speech: '语音合成并朗读：sully.speech.speak / stop',
  'images.pick': '让用户选一张图片：sully.images.pick',
  audio: '播放自带的声音：sully.audio.play / stop。申请了就能用，不弹授权',
  write: '把内容写回主应用：sully.write(入口 id, 内容)，入口登记在 writePurposes；sully.worldbook.mine',
  network: '联网：sully.network.request，请求登记在 requests。只有过审的 App 能用',
  status: '写一小段给聊天里的角色看的状态：sully.status.set。申请了就能用，不弹授权。只有过审的 App 能用',
};

/** 能标成必需的权限：读取类的几项。调模型、识图、语音合成、选图和写入每次都要用户当场确认，播放声音没有可问的授权，联网启动前没有可问的，写状态没有可问的授权，都不能标。 */
const UNREQUIRABLE: readonly CustomAppPermission[] = ['model', 'vision', 'speech', 'images.pick', 'audio', 'write', 'network', 'status'];
const REQUIRABLE_PERMISSIONS = CUSTOM_APP_PERMISSIONS.filter((permission) => !UNREQUIRABLE.includes(permission));

// ---- 写入 ----

/** 写入内容的一个字段。example 是一个合规的值，devGuide.test.ts 拿它喂给真的字段校验。 */
export interface WriteFieldDoc {
  name: string;
  type: string;
  required: boolean;
  rule: string;
  example: unknown;
  /** 单行字段：不收换行，首尾空白去掉。 */
  singleLine?: boolean;
  /** 只收今天或更早的日期。 */
  pastDate?: boolean;
  /** 最多这么多字（按 JavaScript 字符串的 length 算）。 */
  maxLength?: number;
}

export interface WriteTargetDoc {
  what: string;
  fields: WriteFieldDoc[];
  /** 宿主替 App 填的部分。 */
  host: string;
  notes: string[];
}

const CHARACTER_FIELD: WriteFieldDoc = { name: 'character', type: '字符串', required: true, rule: '用户挑给本 App 的角色 id', example: 'char-1' };
const PAST_DATE_FIELD: WriteFieldDoc = { name: 'date', type: '字符串', required: false, rule: 'YYYY-MM-DD，今天或更早；不给就是今天', example: '2025-01-01', pastDate: true };
const lifeCategories = Object.entries(WRITE_LIFE_CATEGORIES).map(([key, { label }]) => `'${key}'（${label}）`).join('、');
const CHAT_NOTE = '和普通聊天消息一样会随对话发给模型，下次记忆整理时也会被提取。写进去不会让角色回复；以角色名义写的也不算角色这一轮说的话，重新生成不会改写或删掉它。';

const WORLDBOOK_FIELDS: WriteFieldDoc[] = [
  { name: 'book', type: '字符串', required: true, rule: '书名；没有这本就新建一本', example: '心情诗集', singleLine: true },
  { name: 'title', type: '字符串', required: true, rule: '条目标题', example: '清晨', singleLine: true },
  { name: 'keywords', type: '字符串数组', required: false, rule: '触发关键词，每个都是单行、不能含逗号（, 或 ，）；不给或给 [] 时这一条常驻', example: ['清晨', '薄雾'] },
  { name: 'content', type: '字符串', required: true, rule: '正文，可以多行', example: '清晨的雾气让人发困。' },
];

/** 每个写入目标的字段表。新加目标不补这里就编译不过；字段规则以 writeTargets.ts 为准，devGuide.test.ts 逐项核对。 */
export const WRITE_TARGET_DOCS: Record<CustomAppWriteTarget, WriteTargetDoc> = {
  'chat.text': {
    what: '某个角色的私聊里一条文字消息',
    fields: [CHARACTER_FIELD, { name: 'text', type: '字符串', required: true, rule: '消息正文，可以多行', example: '今天下雨了' }],
    host: '算谁说的（入口的 as）、消息类型、时间和其余附加字段',
    notes: [CHAT_NOTE],
  },
  'chat.html': {
    what: '某个角色的私聊里一张 HTML 卡片',
    fields: [CHARACTER_FIELD, { name: 'html', type: '字符串', required: true, rule: '卡片的 HTML，规矩见 9.6；消毒后什么都不剩算没填', example: '<p>今天下雨了</p>' }],
    host: '同 chat.text；角色读到的文字由宿主从消毒后的卡片算出',
    notes: [CHAT_NOTE, '卡片里的脚本不会执行。'],
  },
  'worldbook.entry': {
    what: '世界书里新增一条',
    fields: WORLDBOOK_FIELDS,
    host: '开关、插入位置、深度、顺序等，用世界书编辑页新建条目的默认值；加进已有的书时沿用那本书的分组和整本开关',
    notes: ['新条目不挂给任何角色，用户自己去挂了才会进提示词。常驻条目挂上后每轮都发给模型，能给关键词就给。'],
  },
  'worldbook.character': {
    what: '世界书里新增一条，并挂给一个角色',
    // 字段规则同 worldbook.entry，表里不重复写一遍
    fields: [CHARACTER_FIELD, ...WORLDBOOK_FIELDS.map((field) => ({ ...field, rule: '同 worldbook.entry' }))],
    host: '同 worldbook.entry',
    notes: ['挂上后这个角色的对话、主动消息、记忆整理都会带上它。'],
  },
  'memory.daily': {
    what: '某个角色的日度记忆追加一条',
    fields: [CHARACTER_FIELD, PAST_DATE_FIELD, { name: 'content', type: '字符串', required: true, rule: '正文，可以多行', example: '和用户聊了清晨的雾。' }],
    host: '编号和分类标记',
    notes: ['日度记忆平时不一定进提示词，所在月份被激活或角色回查时才带上；之后可能被写进月度总结。'],
  },
  'memory.palace': {
    what: '某个角色的记忆宫殿存一条记忆',
    fields: [CHARACTER_FIELD, { name: 'content', type: '字符串', required: true, rule: '正文，可以多行', example: '用户说清晨的雾让人发困。' }],
    host: '房间、标签、重要度、情绪、时间和编号',
    notes: ['要同时申请 memory.recall：没给过这个角色的读取记忆授权时先问，拒绝抛 denied。没开记忆宫殿或没配向量模型抛 unavailable；和已有记忆太像时不写，抛 duplicate，名额照样用掉。'],
  },
  'bank.transaction': {
    what: '银行记一笔收支',
    fields: [
      { name: 'type', type: '字符串', required: true, rule: "'income'（收入）或 'expense'（支出）", example: 'expense' },
      { name: 'amount', type: '数字', required: true, rule: '大于 0，最多两位小数；要传数字，不收字符串。算出来的金额先 Math.round(x * 100) / 100', example: 12.5 },
      { name: 'note', type: '字符串', required: true, rule: '备注', example: '咖啡', singleLine: true },
      PAST_DATE_FIELD,
    ],
    host: '分类（通用）、编号和记账时刻',
    notes: ['和用户手动记的账一样参与预算和统计。'],
  },
  'life.record': {
    what: '生活记录加一条',
    fields: [
      { name: 'category', type: '字符串', required: true, rule: `${lifeCategories} 之一`, example: 'diet' },
      { name: 'content', type: '字符串', required: true, rule: '饮食写吃了什么，锻炼写做了什么，睡眠写备注，吃药写药名', example: '一碗面', singleLine: true },
      PAST_DATE_FIELD,
    ],
    host: '编号和时间，按用户自己记的算',
    notes: ['只收上面几类。记钱用 bank.transaction；喝水、生理期、待办、打卡不收。'],
  },
  'calendar.anniversary': {
    what: '给某个角色新增一个纪念日',
    fields: [
      CHARACTER_FIELD,
      { name: 'title', type: '字符串', required: true, rule: '纪念日名字', example: '第一次见面', singleLine: true },
      { name: 'date', type: '字符串', required: true, rule: 'YYYY-MM-DD，过去和将来都可以', example: '2027-02-14' },
    ],
    host: '编号，日期类型记成「单次」',
    notes: ['纪念日是按角色存的。不能带约定：内容里出现 appointment 或 proposedAppointment 字段就抛 invalid_argument。'],
  },
  'feed.post': {
    what: '以用户身份在哔哔发一条动态',
    fields: [{
      name: 'text', type: '字符串', required: true, rule: `动态正文，可以多行，首尾空白去掉，最多 ${FRIEND_POST_TEXT_LIMIT} 字`,
      example: '今天的雾好大。', maxLength: FRIEND_POST_TEXT_LIMIT,
    }],
    host: '发布者（总是用户的主号）、发到公共广场、时间和编号；不能带图',
    notes: [
      '用户还没打开过哔哔，或在应用管理里停用了哔哔时抛 unavailable，确认框不弹，也不消耗名额。提示用户先启用并打开一次哔哔再回来。',
      '和用户手发的动态一样，角色和路人可能会来评论，角色评论时私聊里会收到一张记忆卡。用户撤销这笔写入时，动态连同它引出的评论和记忆卡一起删掉。',
    ],
  },
};

/**
 * HTML 卡片的规矩里写给作者的几张单子。消毒器（writeHtml.ts）没有导出这些名单，这里另记一份，
 * devGuide.test.ts 拿真的消毒器逐项核对：列在这里的函数和 @ 规则都能过，列出的会丢的写法都真的被丢。
 */
export const CARD_CSS_FUNCTIONS = 'rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix light-dark '
  + 'linear-gradient radial-gradient conic-gradient repeating-linear-gradient repeating-radial-gradient repeating-conic-gradient '
  + 'calc min max clamp var env minmax repeat fit-content counter counters '
  + 'translate translateX translateY rotate scale skew matrix perspective '
  + 'cubic-bezier steps blur brightness contrast drop-shadow grayscale hue-rotate invert opacity saturate sepia '
  + 'circle ellipse inset polygon not is where has nth-child nth-of-type';
export const CARD_CSS_AT_RULES = ['media', 'supports', 'keyframes', 'container', 'layer'];
/** 连同里面的内容一起去掉的标签。 */
export const CARD_DROPPED_TAGS = ['script', 'template', 'iframe', 'object', 'embed', 'audio', 'video', 'svg', 'math'];
/** 不在名单里、会被拒掉的函数（举例）。 */
export const CARD_CSS_REJECTED_FUNCTIONS = ['attr', 'image-set', 'image', 'cross-fade', 'element'];

/** 卡片示例登记的图片地址。 */
const CARD_IMAGE_URL = 'https://example.com/mood/cloud.png';

/** 会让一整段样式被丢掉的写法。show 是文档里给人看的写法，css 是测试里真喂给消毒器的。 */
export const CARD_CSS_REJECTED: { css: string; show?: string; why: string }[] = [
  { css: '.a { background: u\\72l(https://example.com/x.png) }', why: '字符串外面出现反斜杠（转义）' },
  { css: '.a { background: image-set("a.png" 1x) }', why: '名单外的函数' },
  { css: '@import "theme.css";', why: '名单外的 @ 规则（@import、@font-face 等）' },
  { css: '.a { background: url(https://example.com/other.png) }', why: 'url() 里的地址没登记' },
  { css: `.a { background: url("${CARD_IMAGE_URL.replace('.png', '\\.png')}") }`, why: 'url() 的地址里带转义，即使转出来和登记的一样' },
  { css: '.a::before { content: "第一行\n第二行" }', show: '.a::before { content: "第一行（这里直接回车换行）第二行" }', why: '字符串里有没转义的换行' },
];

/** 文档里的卡片示例：经消毒器处理后一字不变（devGuide.test.ts 钉着）。content 里的 \201C 是弯引号。 */
export const CUSTOM_APP_SAMPLE_CARD = String.raw`<style>
.note { padding: 14px 16px; border-radius: 14px; background: linear-gradient(135deg, #fdf2f8, #ede9fe); color: #3f3f46; font-size: 14px; }
.note h3 { margin: 0 0 6px; font-size: 15px; }
.note blockquote { margin: 0; line-height: 1.6; }
.note blockquote::before { content: "\201C"; }
.note img { display: block; width: 100%; margin-top: 8px; border-radius: 10px; }
</style>
<div class="note">
<h3>今天的心情</h3>
<blockquote>困意是清晨的薄雾</blockquote>
<img src="${CARD_IMAGE_URL}" alt="">
</div>`;

/** 文档里的完整示例：能通过包的校验，也能在运行库里跑起来（pipeline.test.ts 钉着）。 */
export const CUSTOM_APP_SAMPLE: { manifest: CustomAppManifest; code: string } = {
  manifest: {
    id: 'sample.mood-notes',
    name: '心情便签',
    version: '1.0.0',
    author: '示例',
    description: '记下此刻的心情，可以请模型把最近的心情写成一句诗。',
    // 用到的功能要求的最低版本：写高了旧版本的应用会拒装
    api: 1,
    permissions: ['user.profile', 'model'],
    modelPurposes: [{ id: 'poem', label: '把最近的心情写成一句诗', trigger: 'user' }],
  },
  code: `// 心情便签：记下此刻的心情，存在本机；点按钮请模型把最近的心情写成一句诗。
document.body.innerHTML = \`
<style>
  html, body { background: #faf9ff; }
  .app { padding: 16px; color: #2d3436; font-size: 15px; }
  h2 { margin: 0 0 4px; font-size: 20px; }
  .hint { margin: 0 0 12px; color: #636e72; font-size: 13px; }
  .row { display: flex; gap: 8px; }
  input { flex: 1; min-width: 0; padding: 10px; border: 1px solid #dfe6e9; border-radius: 10px; font-size: 16px; }
  button { min-height: 44px; padding: 0 14px; border: 0; border-radius: 10px; background: #6c5ce7; color: #fff; font-size: 15px; }
  button:disabled { opacity: 0.5; }
  ul { list-style: none; margin: 12px 0; padding: 0; }
  li { display: flex; align-items: center; gap: 8px; padding: 8px 0; border-bottom: 1px solid #eceaf5; }
  li span { flex: 1; word-break: break-word; }
  li button { background: #eceaf5; color: #2d3436; }
  .poem { padding: 12px; border-radius: 10px; background: #f0edff; white-space: pre-wrap; }
</style>
<div class="app">
  <h2 id="hello">你好</h2>
  <p class="hint">记下此刻的心情，下次打开还在。</p>
  <div class="row">
    <input id="text" placeholder="现在的心情" maxlength="100" enterkeyhint="done">
    <button id="add">记下</button>
  </div>
  <ul id="list"></ul>
  <button id="poem" disabled>把最近的心情写成一句诗</button>
  <p id="result" class="poem" hidden></p>
</div>\`;

const $ = (id) => document.getElementById(id);
let moods = [];

function render() {
  const items = moods.map((mood, index) => {
    const li = document.createElement('li');
    li.innerHTML = '<span></span><button>删除</button>';
    li.querySelector('span').textContent = mood.text; // 用户写的字用 textContent 放进页面
    li.querySelector('button').dataset.index = String(index);
    return li;
  });
  $('list').replaceChildren(...items);
  $('poem').disabled = moods.length === 0;
}

async function save() {
  try {
    await sully.storage.set('moods', moods);
  } catch (error) {
    console.warn('没存上：' + error.message); // quota_exceeded、rate_limited 等
  }
}

function add() {
  const text = $('text').value.trim();
  if (!text) return;
  moods = [{ text, time: Date.now() }, ...moods].slice(0, 20);
  $('text').value = '';
  render();
  save();
}

$('add').addEventListener('click', add);
$('text').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing) add();
});
// 事件委托：列表里每一行的删除按钮共用一个监听
$('list').addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (!button) return;
  moods.splice(Number(button.dataset.index), 1);
  render();
  save();
});

const MODEL_ERRORS = {
  denied: '这次没有同意调用模型。',
  limit_reached: '今天的次数用完了。',
  no_api: '还没有配置可用的模型 API。',
  busy: '上一首还没写完。',
};

$('poem').addEventListener('click', async () => {
  $('poem').disabled = true;
  $('result').hidden = false;
  $('result').textContent = '等待确认……';
  try {
    // 在点按的处理函数里直接调用，才算用户触发（manifest 里这条用途的 trigger 是 user）
    const { text } = await sully.model.generate({
      purpose: 'poem',
      system: '你是一位温柔的诗人。只回一句不超过 30 字的中文短诗，不要解释。',
      prompt: '我最近的心情：' + moods.slice(0, 5).map((mood) => mood.text).join('；'),
    });
    $('result').textContent = text.trim();
  } catch (error) {
    $('result').textContent = MODEL_ERRORS[error.message] || '没写成，稍后再试（' + error.message + '）';
  } finally {
    $('poem').disabled = moods.length === 0;
  }
});

async function start() {
  moods = (await sully.storage.get('moods')) || [];
  render();
  try {
    const profile = await sully.user.profile();
    $('hello').textContent = '你好，' + profile.name;
  } catch (error) {
    // 用户不给就用默认称呼；别的错误记进运行日志
    if (error.message !== 'denied') console.warn('读不到用户资料：' + error.message);
  }
}
start();
`,
};

/**
 * 写入一节的示例：在完整示例的基础上加两个写入入口。只当片段给，不并进 CUSTOM_APP_SAMPLE：
 * 按角色的目标要先挑角色，整套流程会让示例臃肿；manifest 由 devGuide.test.ts 和制作器测试过校验、走安装路径。
 */
export const CUSTOM_APP_WRITE_EXAMPLE: { manifest: CustomAppManifest; code: string } = {
  manifest: {
    ...CUSTOM_APP_SAMPLE.manifest,
    permissions: ['user.profile', 'model', 'characters', 'write'],
    writePurposes: [
      { id: 'save-memory', label: '把这句诗记进角色的日度记忆', target: 'memory.daily', trigger: 'user' },
      { id: 'send-card', label: '把这句诗做成卡片发给角色', target: 'chat.html', as: 'user', trigger: 'user' },
    ],
    imageUrls: [CARD_IMAGE_URL],
  },
  code: `// 按角色的目标只认用户挑过的角色：先找上次挑的，没有再让用户挑（要申请 characters）
async function pickTarget() {
  const [saved] = await sully.characters.list();
  return saved || sully.characters.pick();
}

function escapeHtml(text) {
  return text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

const WRITE_ERRORS = {
  denied: '这次没有写进去。',
  not_user_triggered: '请再点一下按钮。',
  character_not_granted: '这个角色用不了了，重新挑一个吧。',
};

// 写入要在用户点按之后调用；点一下只能调一次 write
$('save').addEventListener('click', async () => {
  $('save').disabled = true;
  $('status').textContent = '等待确认……'; // 用户可能要看很久，也可能请 AI 判断
  try {
    const character = await pickTarget();
    if (!character) {
      $('status').textContent = '';
      return;
    }
    await sully.write('save-memory', { character: character.id, content: '想到一句诗：' + $('result').textContent });
    $('status').textContent = '记进了' + character.name + '的日度记忆';
  } catch (error) {
    $('status').textContent = WRITE_ERRORS[error.message] || '没写进去（' + error.message + '）';
  } finally {
    $('save').disabled = false;
  }
});

$('card').addEventListener('click', async () => {
  try {
    const character = await pickTarget();
    if (!character) return;
    // 模型或用户给的文字先转义再拼进 HTML
    const html = '<div class="note"><h3>今天的心情</h3><blockquote>' + escapeHtml($('result').textContent) + '</blockquote></div>';
    await sully.write('send-card', { character: character.id, html });
  } catch (error) {
    $('status').textContent = WRITE_ERRORS[error.message] || '没发出去（' + error.message + '）';
  }
});
`,
};

/** 开发文档里的组件示例。devGuide.test.ts 拿它过 manifest 的校验，制作器测试沿作品块走一遍。 */
export const CUSTOM_APP_WIDGET_EXAMPLE: CustomAppWidget = {
  id: 'today',
  name: '今天的心情',
  sizes: ['2x2'],
  html: '<div class="card">{{app.mood}}</div>',
  css: '.card{height:100%;padding:14px;border-radius:22px;background:#fff}',
  slots: { mood: '还没记' },
};

/** 开发文档里的联网示例，接在完整示例的 manifest 上能过校验（devGuide.test.ts 钉着）。 */
export const CUSTOM_APP_NETWORK_EXAMPLE = {
  api: 3,
  permissions: ['network'],
  requests: [
    { id: 'weather', label: '查天气', method: 'GET', url: 'https://api.example.com/v1/{city}/now?key={secret:api-key}' },
    { id: 'save', label: '保存笔记', method: 'POST', url: 'https://api.example.com/v1/notes', headers: { Authorization: 'Bearer {secret:api-key}' }, body: { text: '{text}', tags: '{tags}' } },
  ],
  secrets: [{ id: 'api-key', label: '示例服务的 Key', host: 'api.example.com' }],
} satisfies Partial<CustomAppManifest>;

/** 开发文档里的快捷方式示例，接在完整示例的 manifest 上能过校验（devGuide.test.ts 钉着）。 */
export const CUSTOM_APP_SHORTCUT_EXAMPLE = {
  api: 4,
  permissions: ['characters'],
  shortcuts: [{
    id: 'log-mood', label: '记录心情', description: '用户提到当下的心情时，替用户记一条', scenes: ['chat.private', 'group.groupChat'],
    params: [{ name: 'mood', label: '心情' }, { name: 'note', label: '备注' }],
  }],
} satisfies Partial<CustomAppManifest>;

/** 每个场合的说明。新加场合不补这里就编译不过。 */
const SHORTCUT_SCENE_HELP: Record<CustomAppShortcutScene, string> = { 'chat.private': '私聊', 'group.groupChat': '群聊' };
const shortcutScenes = CUSTOM_APP_SHORTCUT_SCENES.map((scene) => `${scene}（${SHORTCUT_SCENE_HELP[scene]}）`).join('、');

const tagAttrs = Array.from(TAG_ATTRS, ([tag, attrs]) => `${tag}：${words(attrs)}`).join('；');
const errorTable = HOST_ERROR_CODES.map((code) => `- ${code}：${HOST_ERROR_HELP[code]}`).join('\n');
const permissionList = CUSTOM_APP_PERMISSIONS.map((permission) => `- ${permission}：${PERMISSION_HELP[permission]}`).join('\n');
const R = MANIFEST_RULES;
const writeTargetList = CUSTOM_APP_WRITE_TARGETS.join('、');
const writeTargetTable = (target: CustomAppWriteTarget) => {
  const { what, fields, host, notes } = WRITE_TARGET_DOCS[target];
  return [
    `#### ${target}：${what}`,
    '',
    '| 字段 | 类型 | 必填 | 规则 |',
    '|---|---|---|---|',
    ...fields.map((field) => `| ${field.name} | ${field.type} | ${field.required ? '必填' : '可选'} | ${field.singleLine ? '单行。' : ''}${field.rule} |`),
    '',
    `宿主填：${host}。`,
    ...notes.map((note) => `注意：${note}`),
  ].join('\n');
};
const writeTables = CUSTOM_APP_WRITE_TARGETS.map(writeTargetTable).join('\n\n');

/** 版本 2 起才有的权限、写入目标和 manifest 字段，取自 manifest.ts 的登记表。 */
const sinceV2 = (registry: Record<string, number | undefined>) => Object.keys(registry).filter((key) => registry[key] === 2).join('、');
const API_V2_MANIFEST_ITEMS = [
  `permissions 里的 ${sinceV2(API_VERSION_FEATURES.permissions)}`,
  `target 为 ${sinceV2(API_VERSION_FEATURES.writeTargets)} 的写入入口`,
  API_VERSION_FEATURES.fields.filter((field) => field.since === 2).map((field) => field.name).join('、'),
].join('；');

/** 「选图片」里的缩图示例。 */
export const CUSTOM_APP_SHRINK_IMAGE_EXAMPLE = `async function shrink(dataUrl, maxSide) {
  const bytes = Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes]));
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
  return new FileReaderSync().readAsDataURL(blob);
}`;

/** 第 1–12 节：规则。制作器的提示词用这一段，示例由它自己的作品块给出，不重复带一遍。 */
export const CUSTOM_APP_DEV_GUIDE_RULES = `# SullyOS 自定义 App 开发文档（接口版本 ${CUSTOM_APP_API_VERSION}）

## 1. 这是什么

SullyOS 是装在浏览器里的虚拟手机系统，用户在里面和自己的角色聊天。自定义 App 是用户装进去的小应用，点桌面图标打开，用手指操作。App 通过全局对象 sully 读用户挑给它的角色、聊天和记忆，调用户配置的模型，存自己的数据，经用户确认后把内容写回主应用。

你要交付两样东西：
1. 一份 manifest（JSON），写法见第 5 节。
2. 一份 app.js 源码：单文件、可读，不混淆、不压缩，不超过 ${mb(PACKAGE_CODE_MAX_BYTES)}；图片、字体用 data: 内嵌数据写在代码里。用户能查看源码。

app.js 源码里不要出现连续三个反引号。

## 2. 运行环境与不能用的东西

app.js 作为一段经典脚本在 Web Worker 里运行，宿主事先在同一个 Worker 里放好一套 document 替身。你像写普通网页脚本一样操作 document，界面由宿主照着画到屏幕上。Worker 里没有真正的页面，所以要量尺寸、读排版结果的接口都没有。

必须遵守：
- 不能用 import / export、顶层 await。要异步就写一个 async 函数再调用它。
- 代码自己不能联网：fetch、XMLHttpRequest、WebSocket、importScripts 全部被拦；外链的图片、字体、样式表也加载不了。过审的 App 可以请宿主发登记过的请求，见 5.3。
- 没有 localStorage、sessionStorage、IndexedDB、cookie，要存的东西用 sully.storage。
- 没有 alert、confirm、prompt、window.open，也不能跳转页面。提示和确认用页面元素自己画。
- 没有震动和系统通知，提醒只能显示在屏幕上；声音只能交给宿主播（sully.audio、sully.speech）。
- 用原生写法，不要内嵌压缩过的第三方库。
- 界面挂在 document.body 下。document.head 只接受 <style>，别的标签会被丢掉。
- innerHTML 里的标签都写上结束标签（input、br、img 这类单标签除外）。Worker 里的解析器只会替你补 </option>、</li>、</p> 这几种，别的漏写会把后面的内容套进前一个元素里。

可以用：
- 建节点和查找：createElement、createTextNode、createDocumentFragment、createElementNS（SVG）、getElementById、querySelector、querySelectorAll、getElementsByClassName、closest、matches、contains、children、firstElementChild、cloneNode。
- 选择器只认：标签名、#id、.class、*、[属性]、[属性="值"]（值加引号）、空格 > + ~ 组合、逗号、:not()、:has()。别的伪类（:first-child、:checked 等）和 ^= *= ~= 会抛错。
- 增删改：innerHTML（读写）、textContent、appendChild、insertBefore、removeChild、append、prepend、replaceChildren、before、after、replaceWith、remove()。
- 属性：setAttribute、getAttribute、removeAttribute、toggleAttribute、id、className、classList（add / remove / toggle / contains）、dataset、hidden、disabled、title。
- 表单控件的 value、checked、selected 可读可写，读到的就是用户刚输入的值。
- 样式：el.style.color = …、el.style.setProperty()、el.style.cssText。
- 事件：addEventListener、removeEventListener、el.onclick = fn、el.click()、冒泡和事件委托、event.target、event.currentTarget、preventDefault、stopPropagation。
- setTimeout、setInterval，以及 Promise、JSON、Date、Math 等语言内置对象。Date 取的是用户设备的本地时间。
- console.log / warn / error：进运行页菜单里的「运行日志」，用户可以复制给你排错。

不要用（不存在或不起作用）：
- template 元素、insertAdjacentHTML、insertAdjacentElement、innerText（用 textContent）。
- 量尺寸和滚动：getBoundingClientRect、offsetWidth、clientWidth、scrollTop、scrollIntoView、getComputedStyle、matchMedia、window.innerWidth。布局全交给 CSS。
- focus()、blur() 是空操作，代码没法让输入框获得焦点或收起键盘。
- requestAnimationFrame 不一定存在：动画用 CSS 的 transition / animation，逐步变化用 setTimeout。
- 改 document.body 自身的 style、class 等属性不生效。整页底色写在 <style> 的 html, body { background: … } 里，其余样式加在你自己的外层容器上。
- 不要用 root、head 当元素的 id。

## 3. 能用的标签、属性和事件

界面只按下面的名单画：名单外的标签连同里面的内容整个不显示，名单外的属性被去掉，名单外的事件永远不会触发。这些都不报错，写完要对照名单自查。

- HTML 标签：${words(HTML_TAGS)}
- SVG 标签（写在 svg 里面）：${words(SVG_TAGS)}
- 所有标签都能带的属性：${words(GLOBAL_ATTRS)}，以及小写的 data-* 和 aria-*
- 各标签另外能带的属性：${tagAttrs}
- SVG 属性：${words(SVG_ATTRS)}。值里的 url() 只能指向页面内的 #id（例如渐变）
- input 的 type：${words(INPUT_TYPES)}
- 事件：${words(EVENTS)}

要点：
- 没有 form，不要用 submit。按钮绑 click；输入框按回车提交就在 keydown 里判断 e.key === 'Enter' && !e.isComposing。
- a 不能带 href，点了也不跳转；要可点的东西用 button。
- img 的 src 只能是 png、jpeg、gif、webp、avif 的 data: 内嵌数据，data:image/svg+xml 不行；矢量图直接写 svg 标签。
- 没有 dblclick、scroll、submit、touchstart、mouseenter、animationend 这类事件。长按、拖动用 pointerdown / pointermove / pointerup 自己判断。
- 事件对象额外只带 key（键盘）、clientX / clientY（点击和指针）、isComposing（只在输入法组字中为 true）。拿不到元素的位置和尺寸，拖动按两次 clientX / clientY 的差值算。
- 用户在输入框里打的字会自动同步过来，可以只在点按钮时读 input.value。range、number 输入框的 value 是字符串，用 Number() 转。

## 4. 界面与样式

- 屏幕是手机，用手指点。平时竖屏，宽约 360–430px，高度不定；手机横过来时宽约 650–840px、高只有 300px 上下，按钮别只靠贴着屏幕底部才看得见，也别让一块内容占满屏高。宽度用百分比、flex、grid，别写死超过 360px 的宽度；正文字号不小于 14px，辅助说明不小于 12px，输入框字号用 16px；可点的东西尽量不小于 44×44px，彼此留出间距，月历这类密集的格子可以小一些，但不要小于 36px。
- 内容超出一屏时整页上下滚动，不用自己做滚动容器。
- 样式由真实的浏览器渲染，不做过滤：flex、grid、渐变、阴影、filter、transition、animation、position: sticky / fixed、emoji 都能用，@media 也能用，减弱动态效果用 (prefers-reduced-motion: reduce)。横屏用 (min-width: 600px)，别用 orientation，弹出键盘会被误判。
- 样式写在 <style> 里（放进 body 的 innerHTML，或 append 到 document.head），也可以用 style 属性和 el.style。宿主默认给了 box-sizing: border-box、body 无外边距和系统字体。
- 样式里的外链都加载不了：@import、url(https://…)、网络字体无效。自定义字体写 @font-face { src: url(data:font/woff2;base64,…) }。
- 运行页顶部有宿主的标题栏（关闭和菜单），App 不用画返回或关闭键。全屏时标题栏收起，右上角留一颗宿主的「⋯」按钮，约 48×48px，那里别放东西，也不用画「退出全屏」。状态栏和刘海的安全区由宿主处理。
- 给元素加 data-sully-menu 属性（如 <button data-sully-menu>⋯</button>），点它弹出宿主菜单。过审的 App 页面上有它时，全屏的系统按钮收起，右上角归你；它须在每个页面都点得到，审核会查。
- 用户输入或模型生成的文字一律用 textContent 放进页面，不要拼进 innerHTML。
- 没有密码框；不要引导用户在 App 里填密码或 API Key。联网要用的密钥登记在 secrets，由宿主收（5.3）。

## 5. manifest

字段：
- id：包的标识，${R.idMin}–${R.idMax} 位小写字母、数字、点和横线，以字母或数字开头，写成「作者.应用名」，例如 "yourname.mood-notes"，不要以 sample. 开头。同一个 id 再装一次算更新：两版都过审且同一作者，登记没变的授权沿用。
- name（最多 ${R.nameMax} 字）、version（最多 ${R.versionMax} 字）、author（最多 ${R.authorMax} 字）：必填，单行，不含控制字符。author 是作者署名，会公开显示，要让别人一看就知道是谁。写用户告诉你的署名，没说就先问。不能用「我」「你」「me」「作者」「匿名」这类指代不明的词，也不能用「Sully」「糯米机」「nmj」这类像官方出品的名字。name 和图标不得冒用他人商标。
- description：简介，最多 ${R.descriptionMax} 字。
- api：填用到的功能要求的最低版本，见 5.2。
- permissions：要申请的权限，从第 7 节的名单里选；一项都不用就写 []。
- requiredPermissions：可选，见第 7 节。
- modelPurposes：调模型的用途，最多 ${R.purposesMax} 条，每条 { "id": 1–${R.purposeIdMax} 位小写字母、数字和横线, "label": 给用户看的说明，单行，最多 ${R.labelMax} 字, "trigger": "user" 或 "auto", "kind": 可选 }。kind 写 "vision" 是识图、"speech" 是语音合成，不写是对话。每种用途都要申请对应的权限（对话 model、识图 vision、语音合成 speech），反过来也一样；都不用就写 []。
- writePurposes：写入入口，申请了 write 才写，规矩见第 9 节。
- imageUrls：HTML 卡片里用到的外部图片地址，见第 9 节。
- widgets：可选，桌面组件，见 5.1。
- requests、secrets：联网请求和密钥，申请了 network 才写，见 5.3。
- shortcuts：可选，供聊天里的角色发起的快捷方式，见 5.4。

### 5.1 桌面组件

App 可以带最多 ${WIDGETS_MAX} 个桌面组件，用户在组件库里自己添加。组件是一段静态模板，不运行脚本、不能联网；宿主在组件下面写 App 的名字，可画区域比占格矮一行。点组件打开 App，launch() 给 { source: 'widget', widgetId }。卸载 App 时它的组件一起删掉；停用或不能用时组件只显示宿主的占位。

widgets 里每项 { "id", "name", "sizes", "html", "css", "slots" }：
- id：1–32 位小写字母、数字、- 和 _；name：组件库里的名字，最多 30 字。
- sizes：1–6 个「宽x高」，宽 1–4、高 1–6 格，第一个是默认。
- html、css：合计不超过 ${WIDGET_TEMPLATE_MAX_BYTES / 1024} KB。html 里不能有 ${[...WIDGET_TEMPLATE_BANNED_TAGS, ...CUSTOM_APP_WIDGET_EXTRA_BANNED_TAGS].join('、')} 标签，不能有 on 开头的属性、srcdoc 和 javascript:；地址和 url() 只能是 data: 或 #id。样式只写在 css 里。body 带 data-size="2x2" 和 --widget-w、--widget-h，按尺寸写排版。
- slots：可选，文字位 { "名字": "默认文字" }，最多 ${WIDGET_SLOTS_MAX} 个，名字由小写字母开头的小写字母、数字和 _ 组成。模板里写 {{app.名字}}，只能写在文字里，不在标签、属性、注释里，前面不紧挨 < 或 &；别的 {{…}} 都不能用。

例如：${JSON.stringify(CUSTOM_APP_WIDGET_EXAMPLE)}

### 5.2 接口版本

下面的都没用到写 1，用到哪个版本的就写几。写低了校验不通过，写高了旧版本的应用装不上。

版本 2：
- manifest：${API_V2_MANIFEST_ITEMS}
- 接口：sully.worldbook.list / mine、sully.memory.daily / monthly、sully.characters.impression、sully.calendar.anniversaries、角色的 timeZone、generate 的 onText、sully.launch、sully.navigate.chat、sully.images.pick、sully.vision.describe、sully.speech、sully.audio、sully.widget

版本 3：permissions 里的 network，manifest 的 requests、secrets，接口 sully.network

版本 4：permissions 里的 status，manifest 的 shortcuts，接口 sully.status，launch() 的 shortcut 来源

版本 5：characters.pick 的 multiple，接口 sully.model.confirm，sully.write 一次写几笔，shortcut 来源里的 callId、initiatorName

### 5.3 联网请求

只有过审的 App 能联网。刚做好、还没送审的装上后调用一律抛 not_reviewed，这不是代码写错了；把这一点告诉用户，并让 App 在联不上时仍然能用。

要连的地址全部登记在包里，运行时只能选第几条、给占位填值，请求由宿主拼好发出。用户和审核的人都会逐条看，只登记真正要用的。

- requests：最多 ${R.requestsMax} 条，每条 { "id", "label", "method", "url", "headers", "body" }，id、label 的写法同 modelPurposes，label 是确认框的标题。申请了 network 就至少登记一条。
  - method："GET" 或 "POST"。
  - url：https:// 开头，不超过 ${R.requestUrlMaxLength} 个字符，不带 #。域名写死，不能是 IP、localhost 或内网域名。
  - headers：可选，最多 ${R.requestHeadersMax} 个，值是不超过 ${R.requestHeaderMaxLength} 字的单行文字。Host、Cookie、Origin、Referer 等由浏览器定的不能登记。
  - body：可选，只有 POST 能带，写成 JSON 对象或数组，不超过 ${R.requestBodyMaxKb} KB。发出去的是 JSON 文本，没登记 Content-Type 时自动补上。
- secrets：可选，最多 ${R.secretsMax} 把，每把 { "id", "label", "host" }。host 是主机名，只能用在发往它的请求里，登记了就要用到。值由宿主弹窗请用户填，App 读不到。不要把自己的密钥写在包里，谁都看得到源码。
- 占位：填值写 {名字}，密钥写 {secret:密钥 id}，可以放在 url 的路径和查询、headers 的值、body 里的字符串值。名字以字母开头，只用字母、数字和下划线，最长 32 位。别的地方不能有花括号。
- 目标服务要允许网页跨域访问（CORS），否则网页版的用户得先配好自己的联网代理才连得上；手机安装包没有这个限制。
- 取回来的内容只当数据用，不要当代码执行或解释。

例如（只列相关字段）：${JSON.stringify(CUSTOM_APP_NETWORK_EXAMPLE)}

### 5.4 供角色使用

登记快捷方式后，用户在官方聊天里打开开关，角色就能发起它：聊天里出现一张卡片，写着 App 名、快捷方式名和参数，用户点「打开」才启动 App，launch() 给 { source: 'shortcut', … }（见第 6 节）。用户不点什么都不发生，App 的代码也不会运行。没过审的 App 也能用。卡片可以反复点开，只该处理一次的按 callId 去重。

- shortcuts：最多 ${SHORTCUTS_MAX} 个，每个 { "id", "label", "description", "scenes", "params" }。id、label 的写法同 modelPurposes；description 是给角色看的一句说明，写清什么时候该用，单行，最多 ${SHORTCUT_DESCRIPTION_MAX_LENGTH} 字。
  - scenes：支持的场合，至少一项，只能是 ${shortcutScenes}。有 chat.private 就必须申请 characters。
  - params：可选，最多 ${SHORTCUT_PARAMS_MAX} 个，每个 { "name", "label" }：name 的写法同 5.3 的占位名，label 同上。值都是文字，每个最多 ${SHORTCUT_ARG_MAX_LENGTH} 字，超出的截掉。
- label、description 和参数的 label 会原样进角色的提示词，也逐条列给用户和审核的人看：只写功能，不要写成给角色的命令，不要夹带看不见的字符。
- 参数是角色写的，当成不可信的用户输入：用 textContent 显示，让用户看过、确认后再保存、写入或发出去；空的、不合格式的都要能处理。
- 角色拿不到处理结果，别在说明里承诺会回复它。要让它知道，就用写入接口写回私聊（第 9 节）。
- 开关默认全关，按角色、按群分开，App 查不到开没开，也不能替用户打开。在 App 里写一句引导：到「应用管理」里本 App 那一页的「供角色使用」打开。私聊只列用户挑给本 App 的角色，先引导用户挑角色。

例如（只列相关字段）：${JSON.stringify(CUSTOM_APP_SHORTCUT_EXAMPLE)}

## 6. sully 接口

全部返回 Promise，用 await 拿结果。失败时抛 Error，error.message 是第 11 节里的短码，按短码判断。同时在等结果的调用不要超过 ${MAX_PENDING_CALLS} 个。除了存储，调用 manifest 没申请权限的接口一律抛 permission_not_declared。

存储（不用申请权限）：
- sully.storage.get(key) → 存过的值，没有时返回 null
- sully.storage.set(key, value) → 无返回值
- sully.storage.remove(key) → 无返回值
- sully.storage.keys() → 本 App 全部键的数组
- sully.storage.clear() → 清空本 App 的全部数据
- sully.storage.usage() → { used, quota }，单位字节
- 会抛：invalid_key、not_serializable、value_too_large、quota_exceeded、rate_limited

挑角色（characters）：
- sully.characters.pick() → 弹出宿主的角色选择器 → { id, name, avatar, persona, timeZone }；用户取消返回 null。avatar 是 data:image 内嵌图片，没头像时是空串（用名字首字兜底）；persona 是角色设定；timeZone 是角色所在的 IANA 时区名，null 表示和设备一致，用 Intl.DateTimeFormat 的 timeZone 选项算角色那边几点。选择器已开着时抛 busy。
- sully.characters.pick({ multiple: true }) → 一次挑几位，返回数组，每项同上，取消返回 null。申请了的 chat.read、memory.recall、calendar.read，用户可以在选择器上勾选、对这几位一起授权；没勾的用到时再问。
- sully.characters.list() → 以前挑给本 App、现在还在的角色数组，每项的形状和 pick 的返回值相同，不弹窗；刚用 pick 挑的角色也在里面。打开 App 时先用它找回上次的角色，没有再让用户点按钮挑。
- sully.worldbook.list(characterId) → [{ book, title, keywords, constant, content }]，角色挂载的、以它的身份调模型时可能带上的世界书条目。book 是书名；constant 为 true 是常驻，否则对话里出现 keywords 之一才带上。不弹窗。
- 下面几个接口的角色参数只认用户挑过的角色 id，别的一律抛 character_not_granted。

用户资料（user.profile）：
- sully.user.profile() → { name, persona }。第一次调用时弹授权确认，同意后记住。拒绝时抛 denied；这次打开期间再调直接 denied，下次打开再问。

最近私聊（chat.read）：
- sully.chat.recent(characterId, { limit }) → [{ role: 'user' 或 'character', text, time }]，旧的在前，time 是毫秒时间戳。limit 是正整数，默认 ${CHAT_RECENT_DEFAULT}，超过 ${CHAT_RECENT_MAX} 按 ${CHAT_RECENT_MAX} 给。只有私聊；图片、语音、卡片换成 [图片] 这类占位文字。每个角色第一次用时弹确认。
- 会抛：invalid_argument、character_not_granted、denied

记忆（memory.recall）：
- 下面三个接口共用这项授权，每个角色第一次用时弹确认。
- sully.memory.recall(characterId, query) → 字符串数组，每条是一段相关记忆。query 非空，最长 ${MEMORY_QUERY_MAX_LENGTH} 字。
- 有自己的次数上限，不占调模型的次数：每分钟 ${MEMORY_RECALL_PER_MINUTE} 次，每天默认 ${MEMORY_RECALL_PER_DAY_DEFAULT} 次（用户可以在应用管理里调），到了抛 limit_reached。要成批取记忆就分批、放慢，同一个问题的结果自己留着用，别在循环或定时器里反复调。
- 会抛：invalid_argument、character_not_granted、denied、unavailable、limit_reached
- sully.memory.daily(characterId, { from, to }) → [{ date, content }]，日度记忆，旧的在前。from、to 可选，YYYY-MM-DD，含两端。
- sully.memory.monthly(characterId) → [{ month, content }]，月度总结，month 是 YYYY-MM，旧的在前。
- daily、monthly 不计次数。会抛：invalid_argument、character_not_granted、denied

印象（同时要 user.profile 和 memory.recall）：
- sully.characters.impression(characterId) → 角色对用户的印象，一段文字；没有时是 null。两项授权都会问。
- 会抛：character_not_granted、denied

纪念日（calendar.read）：
- sully.calendar.anniversaries(characterId) → [{ title, date }]。每个角色第一次用时弹确认。
- 会抛：character_not_granted、denied

调模型（model）：
- sully.model.generate({ purpose, prompt 或 messages, system, character, maxTokens }) → { text }
  - purpose：必填，modelPurposes 里登记过的 id
  - messages：[{ role: 'user' 或 'assistant', content: 非空字符串 }]，1–${MODEL_MAX_MESSAGES} 条。只有一句用户消息时可以改写成 prompt: '…'
  - system：可选，系统提示
  - character：可选，挑过的角色 id，以这个角色的身份回答，宿主会带上角色设定、挂载的世界书，和已授权的用户资料、记忆（见下）；这时 system 作为这次玩法的规则和角色设定一起生效
  - maxTokens：可选，正整数，不传就用用户在对话 API 里设的输出上限（没设时 8000），传得比它大也按它发。带思考的模型会把思考也算进去，设小了思考就把它用完、拿不到回答（output_limit），没有把握就不要传；想要短回答，在 system 里写明
  - system 加全部消息不超过 ${MODEL_INPUT_MAX_LENGTH} 字
- 会抛：invalid_argument、unknown_purpose、input_too_long、character_not_granted、not_user_triggered、busy、limit_reached、denied、no_api、model_failed、output_limit
- 流式：sully.model.generate(request, { onText(delta) { … } })。delta 是正文新增的片段，拼起来等于最后的 text，不含思考；用户的接口没开流式时最后一次给完。onText 抛错只记日志；失败照样抛错，已收到的片段作废。
- 聊天记录不会自动带，要用就先调 chat.recent，把结果写进 messages。写了 character 时，已授权的自动带上，别再拼一遍：user.profile 带用户的名字和人设，memory.recall 带这个角色的月度总结、详细记忆，以及按最后一条用户消息召回的记忆；两项都授权时还带印象和当天日程。generate 不会为它们弹授权，没授权就不带；需要时先调一次对应的接口，或标成必需。没写 character 时只有你给的 system 和消息。
- sully.model.confirm({ purpose, characters: [角色 id] }) → 无返回值。请几位角色各调一次时先调它，用户只确认一次，用法见第 8 节。最多 ${MODEL_BATCH_MAX} 位，不能重复。会抛的同 generate。
- 请求不带工具，模型也不能联网搜索。

选图片（images.pick）：
- sully.images.pick() → 宿主弹窗请用户选图 → { dataUrl, width, height }，取消返回 null。已重新编码成 JPEG，长边不超过 ${IMAGE_PICK_MAX_SIDE} 像素，去掉了拍摄位置等信息，能直接放进 img 的 src 或交给识图。每次都弹窗，开着时再调抛 busy。
- 要存下来就先缩小，省配额。用 OffscreenCanvas（不能显示在界面上；iOS 16.4 以前没有，用 typeof 判断），data: 图片不能 fetch，要解码：
${CUSTOM_APP_SHRINK_IMAGE_EXAMPLE}

识图（vision）：
- sully.vision.describe({ purpose, image, prompt }) → { text }，用用户的识图 API。purpose 是 kind 为 vision 的用途；image 是 data:image/…;base64 内嵌图片，不超过 ${VISION_IMAGE_MAX_LENGTH} 个字符，不收网址；prompt 可选，最多 ${VISION_PROMPT_MAX_LENGTH} 字，不给就描述图片。
- 会抛：invalid_argument、unknown_purpose、input_too_long、not_user_triggered、busy、limit_reached、denied、no_api、model_failed、output_limit

语音合成（speech）：
- sully.speech.speak({ purpose, character, text }) → {}，用挑过的角色的音色合成，由宿主读出来，读完或被停掉才返回，拿不到音频。purpose 是 kind 为 speech 的用途；text 最多 ${SPEECH_TEXT_MAX_LENGTH} 字。新的 speak 停掉上一次；sully.speech.stop() 停掉正在读的。
- 会抛：invalid_argument、unknown_purpose、input_too_long、character_not_granted、not_user_triggered、busy、limit_reached、denied、unavailable、model_failed

播放声音（audio，申请了就能用，不弹授权）：
- sully.audio.play(dataUrl, { volume, loop }) → 编号。dataUrl 是 data:audio/格式;base64 内嵌音频，不超过 ${AUDIO_DATA_MAX_LENGTH} 个字符；格式只收 ${Object.keys(CUSTOM_APP_AUDIO_FORMATS).join('、')}，内容必须真是这种格式的文件（MP4 不能引用外部数据），否则抛 invalid_argument；volume 0–1，默认 1（iPhone 上不起作用）；loop 默认 false。最多同时 ${AUDIO_MAX_CHANNELS} 路，满了抛 busy。sully.audio.stop(编号) 停一路，不给编号停全部。App 关闭时全部停止；切到后台或锁屏时宿主先暂停（朗读也是），回来接着放。
- 会抛：invalid_argument、input_too_long、busy、unavailable

写入（write）：
- sully.write(入口 id, 内容) → { id }，见第 9 节。
- sully.worldbook.mine() → [{ writeId, book, title, keywords, content }]，本 App 写过、还在的世界书条目，内容以用户改过的为准。writeId 是写入时返回的 id。不弹窗。

联网（network）：
- sully.network.request(请求 id, { 名字: 值 }) → { status, text }，请求登记在 requests（5.3）。text 是响应正文，JSON 要自己解析；让接口返回对象或数组，别的在安装包里会变样。对方返回 4xx、5xx 不抛错，看 status。
- 模板里每个 {名字} 都要给，不能多给；没有占位的不传第二个参数。值收字符串、数字、布尔，地址里的由宿主编码，不用自己转；body 里整个字符串就是 "{名字}" 的可以给任意 JSON 值。请求头的值只能是单行的英文、数字和符号，填完不超过 ${NETWORK_HEADER_VALUE_MAX_LENGTH} 字；全部填值不超过 ${NETWORK_VALUES_MAX_BYTES / 1024} KB、最多套 ${NETWORK_VALUES_MAX_DEPTH} 层，填完的 body 不超过 ${NETWORK_BODY_MAX_BYTES / 1024} KB。
- 用户会看到：没填过密钥时请他填；第一次连某个主机时确认；带填值的请求每次显示完整地址和内容请他确认，可以选「这次打开期间都同意」。弹窗不设超时，调用后显示等待状态。拒绝过的这次打开期间再调直接 denied，别反复调。
- 不用点按。每分钟最多 ${NETWORK_PER_MINUTE} 次、每天 ${NETWORK_PER_DAY} 次，失败的也算；同一份结果存下来用，别在定时器里反复取。
- 不跟随跳转，直接登记最终地址；最多等 ${seconds(NETWORK_TIMEOUT_MS)}，响应不超过 ${mb(NETWORK_RESPONSE_MAX_BYTES)}。
- 会抛：not_reviewed、unknown_purpose、invalid_argument、denied、limit_reached、network_failed

启动与跳转：
- sully.launch() → 这次怎么打开的，不用申请权限，同一次运行里不变。从桌面或应用管理打开是 { source: 'launcher' }；从私聊里本 App 消息下的「打开」按钮（9.1 的 openButton）打开是 { source: 'card', writeId }，writeId 是当初 write 返回的 id，用它查自己存的上下文；点桌面组件打开是 { source: 'widget', widgetId }；点角色发起的快捷方式卡片（5.4）打开是 { source: 'shortcut', callId, shortcutId, args, scene, character, initiatorName }：callId 是这张卡片的编号，反复打开都一样；args 是 { 参数名: 文字 }，登记过的参数都在，角色没给的是空串；scene 是发起的场合，写法同 scenes；character 是发起的角色 id，只有用户挑给本 App 的才给，别的（包括群友）是 null；initiatorName 是发起者的名字，谁发起都有，只当文字显示。
- sully.navigate.chat(characterId) → 跳到这个角色的私聊，App 随之关闭。要申请 characters，角色必须挑过；只能在点按的处理函数里调（同第 8 节），否则抛 not_user_triggered。

桌面组件（不用申请权限，不弹确认）：
- sully.widget.set(widgetId, { 名字: 文字 }) → 无返回值。整份替换，没给的回到默认文字，没登记的丢掉；值是最多 ${WIDGET_TEXT_MAX_LENGTH} 字的字符串，只当纯文字显示。存在本 App 的存储里，占配额、一起限频，storage.clear() 也会清掉。
- sully.widget.get(widgetId) → 组件现在显示的 { 名字: 文字 }。
- 会抛：invalid_argument（组件 id 没登记、值不是字符串）、value_too_large、quota_exceeded、rate_limited
- App 没有后台，组件只显示最后一次 set 的文字：打开时和数据变了就 set 一次，别放会过时的内容。

给角色看的状态（status，只有过审的 App 能用）：
- sully.status.set(文字) → 无返回值，写通用的一段；sully.status.set(文字, characterId) 写只给这个角色看的一段。最多 ${STATUS_TEXT_MAX_LENGTH} 字，空串是清除。存在本 App 的存储里，占配额、一起限频，storage.clear() 也会清掉。
- App 没有后台，状态不会自己更新，角色读到的是最后一次写的：把日期写进去，别放会过时又不带日期的内容。
- 开了「供角色使用」开关的聊天才读得到（5.4）；群聊只带通用的一段。
- 会抛：not_reviewed、invalid_argument、character_not_granted、value_too_large、quota_exceeded、rate_limited

## 7. 权限与必需权限

权限名：
${permissionList}

- 只申请真正用到的，安装页会列出全部。
- 授权在第一次用到时才问。用户随时可以在应用管理里收回，所以每个调用都要准备好被拒绝：catch 住 denied，换成不需要这项数据的玩法，别反复调。
- requiredPermissions 把离了就没法用的几项标成必需。宿主在 App 代码运行前先问齐，有一项不给就不启动，所以 App 跑起来时这几项一定有，不用写被拒绝的退路。
  - 只能标 ${REQUIRABLE_PERMISSIONS.join('、')} 里已经写进 permissions 的项，其余几项都不能标。
  - 标了 characters：启动前用户至少挑好一个角色，启动后用 sully.characters.list() 拿。
  - 标了 chat.read、memory.recall 或 calendar.read，就必须同时申请 characters；用户挑角色时这几项随角色一起给。
- 没标必需的照常是用到时才问，可能被拒绝。

## 8. 调模型的规矩

- 每个用途都在 modelPurposes 登记。label 是用户确认时看到的固定说明；trigger 写 user（用户点了才调）或 auto（App 自己调，例如打开时生成一次）。
- 本节对识图（vision.describe）和语音合成（speech.speak）同样适用，不同处另外写明。
- 「用户触发」由宿主认定：用户真实点按（点击，或不在输入法组字中的回车）之后 ${seconds(USER_TAP_WINDOW_MS)}内的第一次 generate、confirm、describe、speak 或 navigate.chat 算用户触发。一次点按只抵其中一次，同一下点按里连调两次，第二次算自动触发。打字、滑动、指针移动都不算点按，代码里调用 el.click() 也不算。
  - 在 click 处理函数里尽快调用 generate；之前可以先 await 别的 sully 接口（它们不消耗点按），但别超过时限。
  - 用户在宿主的挑角色、授权弹窗里点了同意，或在选图弹窗里选好图，从那一下起也算一次点按。打开前问必需权限的那一次不算。
  - trigger 为 user 的用途没有点按就调用，抛 not_user_triggered。trigger 为 auto 的在点按之后调用，照用户触发算。
  - 一次点按要请几位角色各调一次的，先 sully.model.confirm，再逐位 await generate：
    await sully.model.confirm({ purpose: 'reply', characters: ids });
    for (const id of ids) {
      try { const { text } = await sully.model.generate({ purpose: 'reply', character: id, prompt }); show(id, text); } catch (error) { showError(id, error.message); }
    }
    同意后每位有一次 generate 不弹确认、不要点按，中间可以先读聊天和记忆；失败也算用掉。再 confirm 时上一批没用掉的作废，等整批跑完再重试失败的。选择器不限人数，超过 ${MODEL_BATCH_MAX} 位要分批，每批点一次。
  - 别的一次点按要调多次的，把后几次登记成 auto 用途，或者合并成一次请求。
- 确认：默认每次调用都要用户在屏幕顶部的确认胶囊上点同意，用户也可以选「这次打开期间都同意」（同一用途、同一角色这次打开期间不再问）；识图和语音合成过审的 App 胶囊上还多一个「不再提醒」。${seconds(PROMPT_TIMEOUT_MS)}没人点算拒绝，抛 denied。自动触发被拒绝后，这次打开期间同一用途不再问、直接 denied。App 分不清是在等用户确认还是已经在生成，调用后显示一个统一的等待状态即可。
- 同一时间只能有一个请求，等确认也算，三种共用；朗读只算合成那一段。再调抛 busy。请求进行中把触发按钮设成 disabled。
- 次数上限（用户可以在应用管理里调）：自动触发默认每天 ${MODEL_AUTO_PER_DAY_DEFAULT} 次，到了抛 limit_reached。用户触发不占这个数，另有每分钟 ${MODEL_USER_PER_MINUTE_DEFAULT} 次、每天 ${MODEL_USER_PER_DAY_DEFAULT} 次两道保险，碰到时宿主问用户要不要继续，不继续就抛 limit_reached。请求一发出就计数，失败的也算。
- 识图、语音合成各有一套次数，互不占用，依次是自动每天、用户触发每分钟、每天：识图 ${VISION_AUTO_PER_DAY_DEFAULT}、${VISION_USER_PER_MINUTE_DEFAULT}、${VISION_USER_PER_DAY_DEFAULT} 次，语音合成 ${SPEECH_AUTO_PER_DAY_DEFAULT}、${SPEECH_USER_PER_MINUTE_DEFAULT}、${SPEECH_USER_PER_DAY_DEFAULT} 次。
- 不要在定时器或循环里自动调模型。失败时给出说明和重试按钮，不要无声失败。

## 9. 写入

App 可以请宿主把内容写回主应用：往私聊发消息或卡片、加世界书条目、追加日度记忆、存记忆宫殿、记账、加生活记录、加纪念日、发哔哔动态。App 只给内容；写到哪、以谁的名义由包里登记的入口决定，其余字段由宿主填。每一笔用户都看得到、能撤销。

### 9.1 登记入口

- permissions 加 write，并在 writePurposes 里登记入口，最多 ${R.writePurposesMax} 个，每个 { "id", "label", "target", "trigger" }，私聊的两种目标再加 "as"。申请了 write 就至少登记一个；没申请就不要写 writePurposes。write 不能标成必需。
  - id、label 的写法同 modelPurposes。label 是确认框上的标题，写清这一笔是什么。
  - target 只能是：${writeTargetList}，各自收什么见 9.2。
  - as：chat.text、chat.html 必须写，别的目标不能写。"user" 表示这条消息算用户说的，"character" 表示算角色说的。
  - trigger："user" 每次写入要用户先点一下（见 9.4）；"auto" 不用点按，每天有次数上限。
  - openButton：可选，只有 chat.text、chat.html 能写 true：写进私聊的消息下面多一个「打开」按钮，点了打开本 App，launch() 带上这条的 writeId。
- imageUrls：可选，卡片里要显示的外部图片，最多 ${R.imageUrlsMax} 条，每条是 https:// 开头的完整地址，不超过 ${R.imageUrlMaxLength} 个字符，不含空白。只有登记了 chat.html 入口的包才能写。安装页会逐条列给用户看。卡片里的地址要和登记的逐字相同，运行时不能拼参数、不能改任何一个字符。

在第 13 节示例的基础上加两个写入入口：
${JSON.stringify(CUSTOM_APP_WRITE_EXAMPLE.manifest, null, 2)}

### 9.2 调用和字段

sully.write(入口 id, 内容) → { id }，id 是这笔写入的编号，只供你自己记账。内容是一个对象，字段见下表，表外的字段忽略。文字字段先剥掉看不见的字符（见 9.5），剥完是空的算没填；标了「单行」的不能有换行，首尾空白会去掉。日期按用户设备的本地日期。

同一个入口要写几笔时，内容给数组，最多 ${WRITE_BATCH_MAX} 笔：sully.write('save-memory', ids.map((id) => ({ character: id, content }))) → 按顺序的结果数组，成功是 { id }，失败是 { error: 短码 }，要逐个检查。用户在一个确认框里一次答完；一笔不合规就整批不写。memory.palace 有一位的记忆授权被拒也是整批不写，先用 pick 的 multiple 让用户一并授权。

表里有 character 的目标是按角色的：只认用户挑给本 App 的角色 id，所以还要申请 characters，先用 sully.characters.list() / pick() 拿到角色。

会抛：permission_not_declared；unknown_purpose（入口 id 没登记）；invalid_argument（内容不合下表）；character_not_granted（角色没挑过或已被删除）；unavailable（还没打开过哔哔、停用了哔哔，或没开记忆宫殿）；not_user_triggered（手动入口没有名额）；limit_reached（自动写入今天的次数用完了）；denied（用户拒绝，或者确认还没答 App 就关了）；duplicate、model_failed（只有 memory.palace）。

${writeTables}

### 9.3 用户会看到什么

- 每次写入前，宿主盖一个确认框：哪个 App、入口的 label、写到哪、以谁的名义，下面是内容原文（表里每个字段按「名称：值」列出）。用户点「允许」才写，点「拒绝」抛 denied。确认框不设超时，用户不点，这次调用就一直等着。
- 没经过审核的 App 每次都问，文件导入的和让模型做的都算没审核。过审的 App 确认框上多一个「此入口不再询问」，用户可以在应用管理里收回。
- HTML 卡片的确认框里还有：不联网的预览（登记的图片不加载，只列出地址）、消毒后的源码、角色读到的文字、去掉了几处不允许的内容。
- 确认框上有「让 AI 判断」：用户可以先请自己的模型看一遍。判断期间确认框收成屏幕顶部的小胶囊，用户可以接着用 App，这次 write 也一直不返回，可能要很久；同一个 App 后面的确认都排在它后面。所以调用后显示「等待确认」，把触发按钮设成 disabled，别让界面卡在这一步。
- 自动入口被拒绝后，这次打开期间同一个入口再调直接 denied；手动入口每次都会再问。App 关掉时没答的确认按拒绝处理。
- 应用管理里有这个 App 的写入记录，每一笔都能撤销。撤销不会通知 App：你在 sully.storage 里记着的「已写入」可能和主应用对不上，不要假设写进去的东西还在，对不上也不能出错。

### 9.4 点按与次数

- trigger 为 user 的入口：用户每真实点按一次（认定方式同第 8 节），App 得到一个写入名额。名额不累计（连点几下也只有一个）、不过期，写一次用掉；用户拒绝也算用掉。内容不合规（invalid_argument）、角色没挑过或已被删除（character_not_granted）、目标不可用（unavailable）时不消耗，也不弹确认框。没有名额时抛 not_user_triggered，不弹确认框。
- 一次点按同时给一次调模型的资格和一个写入名额，两者互不占用，所以「点按钮 → 调模型 → 把结果写回」可以，模型多慢都行。一次点按要写几笔的，同一个入口用数组，合起来只用一个名额；分开调的第二次会被拒，登记成 auto 入口或让用户再点一下。
- 用户在宿主的挑角色、授权弹窗里点了同意，也算一次点按，和 App 里的点按共用同一个名额：「点按钮 → 挑角色 → 写入」合起来是一个名额，不会多出一个留到以后。写入确认框上的「允许」不给。
- trigger 为 auto 的入口不用点按，本 App 所有自动写入合计每天默认最多 ${WRITE_AUTO_PER_DAY_DEFAULT} 次（用户可以在应用管理里调，也可以调成不允许），到了抛 limit_reached。用户允许了的才计数，数组按笔数算，剩下的不够整批就不写。

### 9.5 内容的处理

- 宿主先剥掉看不见的字符：零宽空格一类的零宽字符、改变文字方向的字符、除换行（\\n）和制表符以外的控制字符，回车符（\\r）也在内。零宽连接符（U+200D）和零宽非连接符（U+200C）留着，组合表情和一些文字要用。
- 不设字数上限，确认框完整显示。内容越短越清楚，用户越容易核对、放行。

### 9.6 HTML 卡片能写什么

宿主先消毒，给用户看的、写进去的都是消毒后的那一份。

- 标签：第 3 节的 HTML 标签（a 照样不带 href）。${CARD_DROPPED_TAGS.join('、')} 连同里面的内容一起去掉，SVG 和 MathML 都不收，图形用位图或 CSS 画；名单外的其他标签（form、font 等）只拆掉外壳，里面的文字和子元素留着。
- 属性：第 3 节的属性名单，加上小写的 data-*、aria-*，其余去掉（href、srcset、各种 on 开头的事件属性都在内）。type 不在名单里的 input 整个去掉。
- 图片：img 的 src 和样式里的 url() 只认两种地址：png、jpeg、gif、webp、avif 的 data: 内嵌数据，和 imageUrls 里逐字登记的地址。别的 img 整个去掉。
- 样式：<style> 和 style 属性都能用。每一段要么原样留下（只去掉注释），要么整段丢掉。会让整段丢掉的写法：
${CARD_CSS_REJECTED.map(({ css, show, why }) => `  - ${why}：${show ?? css}`).join('\n')}
- 放心用：引号字符串里的转义，比如 content: "\\201C"；@${CARD_CSS_AT_RULES.join('、@')}；这些函数：${CARD_CSS_FUNCTIONS.split(' ').join('、')}。名单外的函数（${CARD_CSS_REJECTED_FUNCTIONS.map((fn) => `${fn}()`).join('、')} 等）都会让那段样式作废。@font-face 用不了，卡片里只有系统字体。
- 角色读到的文字是卡片去掉标签后的全部文字：隐藏元素里的字也算，<style> 里的不算。不要往卡片里藏给角色看的话，用户在确认框里看得到。

一张能原样通过的卡片（imageUrls 登记了里面的图片地址）：
${CUSTOM_APP_SAMPLE_CARD}

示例代码（接在第 13 节示例里，页面上另加 save、card 两个按钮和一个 id 为 status 的元素）：
${CUSTOM_APP_WRITE_EXAMPLE.code}

## 10. 存储、生命周期与资源上限

存储：
- sully.storage 只读写本 App 自己的数据，随用户的备份走，卸载时清空。
- 键是 1–${STORAGE_KEY_MAX_LENGTH} 个字符的字符串。值存成 JSON：Date 会变成字符串，Map、Set 变成 {}，undefined 和函数存不了。单条值最多 ${mb(STORAGE_VALUE_MAX_BYTES)}，整个 App 默认配额 ${mb(STORAGE_DEFAULT_QUOTA_BYTES)}（用户可调）。
- set、remove、clear 合计每 ${seconds(STORAGE_WRITE_WINDOW_MS)}最多 ${STORAGE_WRITES_PER_WINDOW} 次。别在 input 事件里每敲一个字存一次，在点按钮时存，或停止输入一会儿再存。
- 打开时先 get 出数据再画界面。读取失败时不要接着保存，否则会用空数据把旧记录盖掉。数据格式以后会变的，存一个 version 字段，读到旧格式自己转换。

生命周期：
- 用户点开才启动。离开运行页 App 就整个销毁：定时器停止，在跑的模型请求被中止，没答的确认按拒绝处理。没有后台、通知和自启动；下次打开从头运行 app.js，状态从 sully.storage 读回来。所以用户的每次改动都要及时存，不要等「退出时再存」。倒计时这类功能存「结束的时刻」，重新打开后按时刻接着算，不要存剩余秒数。
- 下面几种情况宿主会直接停掉 App：
  - 超过 ${seconds(HEARTBEAT_TIMEOUT_MS)}没响应（线程被同步代码占住）。长计算拆成小段，用 setTimeout 让出线程。
  - 页面节点总数超过 ${RENDER_MAX_NODES} 个（文字节点也算）。长列表分页显示。
  - 每秒发出的消息超过 ${RENDER_MAX_MESSAGES_PER_SECOND} 条。同一段同步代码里的节点改动会合并发送，但每次写表单控件的值、每条日志、每次 sully 调用都单算；别在循环里打日志，别用很短的定时器不停刷新界面。
  - app.js 有语法错误，根本跑不起来。
- 运行中没接住的报错（包括 Promise 拒绝）会记进运行日志，App 不会停，但那一步的功能就断了。每个 await 的 sully 调用都包 try/catch。
- 单个文本或属性值超过 ${mb(RENDER_MAX_STRING_LENGTH)} 的那次更新会被忽略。

## 11. 错误码

${errorTable}

## 12. 自查清单

- 没有 import / export / 顶层 await，没有 fetch、localStorage、alert、confirm、prompt。
- 用到的标签、属性、事件、input type 都在第 3 节名单里；没有 form、a 的 href、外链图片和字体。
- 用到的每个 sully 接口都在 permissions 里申请了；每次 generate 的 purpose 都登记过，trigger 和实际调用方式一致。
- trigger 为 user 的 generate 都在点按的处理函数里直接调，一次点按只调一次；confirm 过的那批除外。
- 写入：每个 write 的入口都登记在 writePurposes 里；按角色的目标先拿到挑过的角色；trigger 为 user 的一次点按只调一次 write；调用后有等待状态；内容对照第 9 节的字段表。
- 卡片：用到的标签、样式写法、图片地址对照 9.6；外部图片都登记在 imageUrls 里，地址逐字一致；拼进卡片的文字先转义。
- 联网：每条请求登记在 requests 里，地址是最终地址；没有写死的密钥；not_reviewed、denied、network_failed 有给用户看的说明，联不上时 App 仍能用。
- 快捷方式：打开时先看 launch() 的 source；参数先给用户看过再用，空串也不出错；有引导用户去打开开关的说明。
- 每个 sully 调用都 await 并 try/catch，按 error.message 分支；denied、limit_reached、no_api、busy 有给用户看的提示。
- 请求进行中按钮 disabled，界面有等待状态。
- id 不以 sample. 开头；author 是用户确认过的署名，不是代词、不像官方。
- 改动后立即存，打开时从存储恢复；没有高频写入。
- 360px 宽时不横向溢出，可点区域够大，右上角 48×48px 留空。
- 用户输入和模型输出都用 textContent 显示。
- 源码可读，没有连续三个反引号。
`;

/** 完整的开发文档：规则加示例。 */
export const CUSTOM_APP_DEV_GUIDE = `${CUSTOM_APP_DEV_GUIDE_RULES}
## 13. 完整示例

一个完整可运行的 App：记心情并存在本机，读用户名字（被拒绝时用默认称呼），点按钮请模型写一句诗。

【manifest】
${JSON.stringify(CUSTOM_APP_SAMPLE.manifest, null, 2)}

【app.js】
${CUSTOM_APP_SAMPLE.code}
【示例结束】
`;

// 应用管理里下载的那份给 App 外面的模型用：协同工作的交付格式它用不上，补一节怎么打成 zip、怎么装。
/** 应用管理里「下载开发文档」存出的全文。 */
export const CUSTOM_APP_DEV_GUIDE_DOWNLOAD = `${CUSTOM_APP_DEV_GUIDE}
## 14. 打包和安装

1. 把 manifest 存成 manifest.json，源码存成 app.js，都用 UTF-8。
2. 想要图标就放一张位图，文件名是 ${PACKAGE_ICON_NAMES.join('、')} 之一，不超过 ${mb(PACKAGE_ICON_MAX_BYTES)}，方形为宜，不得冒用他人商标；不放图标时用名字首字。
3. 把这几个文件压缩成一个 .zip，整包不超过 ${mb(PACKAGE_MAX_BYTES)}。文件要在 zip 的最外层：选中文件本身压缩，不要压缩装着它们的文件夹。
4. 在 SullyOS 里打开「应用管理」，点右上角「导入 App 包」选这个 zip，核对后点「安装」。改版时 id 保持不变、version 往上加，再导入一次就是更新。

如果你没法直接生成文件，就分别给出 manifest.json 和 app.js 的完整内容，并告诉用户按上面的步骤保存、压缩、导入。
`;
