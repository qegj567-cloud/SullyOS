// 给「帮用户写 App 的模型」看的开发文档。协同工作里「App 制作」制作器的提示词用的就是它。
// 读它的模型对这个平台一无所知，只凭这份文档写 App，所以只写在代码里核实过的事：
// 名单、上限和错误码直接取代码里的值；页面接口能不能用以 pipeline.test.ts 的实测为准。
// 设计见 docs/custom-apps.md；devGuide.test.ts 钉着文档的覆盖面和示例的可用性。
import { MAX_PENDING_CALLS } from './hostBridge';
import {
  CHAT_RECENT_DEFAULT,
  CHAT_RECENT_MAX,
  CUSTOM_APP_API_VERSION,
  HEARTBEAT_TIMEOUT_MS,
  MEMORY_QUERY_MAX_LENGTH,
  MEMORY_RECALL_PER_DAY_DEFAULT,
  MEMORY_RECALL_PER_MINUTE,
  MODEL_AUTO_PER_DAY_DEFAULT,
  MODEL_INPUT_MAX_LENGTH,
  MODEL_MAX_MESSAGES,
  MODEL_OUTPUT_MAX_TOKENS,
  MODEL_USER_PER_DAY_DEFAULT,
  MODEL_USER_PER_MINUTE_DEFAULT,
  PACKAGE_CODE_MAX_BYTES,
  PACKAGE_ICON_MAX_BYTES,
  PACKAGE_MAX_BYTES,
  PROMPT_TIMEOUT_MS,
  RENDER_MAX_MESSAGES_PER_SECOND,
  RENDER_MAX_NODES,
  RENDER_MAX_STRING_LENGTH,
  STORAGE_DEFAULT_QUOTA_BYTES,
  STORAGE_KEY_MAX_LENGTH,
  STORAGE_VALUE_MAX_BYTES,
  STORAGE_WRITE_WINDOW_MS,
  STORAGE_WRITES_PER_WINDOW,
  USER_TAP_WINDOW_MS,
} from './limits';
import { PACKAGE_ICON_NAMES } from './package';
import { HOST_ERROR_CODES, type HostErrorCode } from './protocol';
import { EVENTS, GLOBAL_ATTRS, HTML_TAGS, INPUT_TYPES, SVG_ATTRS, SVG_TAGS, TAG_ATTRS } from './renderer';
import { CUSTOM_APP_PERMISSIONS, type CustomAppManifest, type CustomAppPermission } from './types';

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
} as const;

/** 每个短码给 App 作者的说明。新加短码不补这里就编译不过。 */
export const HOST_ERROR_HELP: Record<HostErrorCode, string> = {
  unknown_method: '调了不存在的接口',
  too_many_calls: `同时在等结果的调用超过 ${MAX_PENDING_CALLS} 个`,
  internal_error: '宿主这边出了意外，稍后可以重试',
  invalid_key: `存储的键不是 1–${STORAGE_KEY_MAX_LENGTH} 个字符的字符串`,
  not_serializable: '值存不成 JSON（undefined、函数、循环引用等）',
  value_too_large: `单条值超过 ${mb(STORAGE_VALUE_MAX_BYTES)}`,
  quota_exceeded: '超出这个 App 的存储配额',
  rate_limited: `存储写得太频繁（set、remove、clear 合计每 ${seconds(STORAGE_WRITE_WINDOW_MS)}最多 ${STORAGE_WRITES_PER_WINDOW} 次）`,
  invalid_argument: '参数的类型或形状不对',
  permission_not_declared: 'manifest 的 permissions 里没申请这项权限',
  denied: '用户拒绝了；调模型时也可能是确认一直没人点',
  character_not_granted: '这个角色不是用户挑给本 App 的，或者已经被删除',
  unknown_purpose: 'purpose 不是 modelPurposes 里登记过的 id',
  not_user_triggered: '用途登记的 trigger 是 user，这次调用前却没有对应的点按',
  busy: '已经有一个模型请求在跑（等确认也算），或者角色选择器正开着',
  limit_reached: '碰到调模型或召回记忆的次数上限',
  input_too_long: `system 加全部消息超过 ${MODEL_INPUT_MAX_LENGTH} 字`,
  no_api: '用户还没配置可用的对话 API',
  model_failed: '模型请求失败、返回空，或者 App 关闭时请求被中止',
  unavailable: '这项能力在用户这边没开（例如没开记忆宫殿、没配向量模型）',
};

/** 每项权限管哪个接口。新加权限不补这里就编译不过。 */
const PERMISSION_HELP: Record<CustomAppPermission, string> = {
  characters: '让用户挑角色：sully.characters.pick / list',
  'user.profile': '用户的名字和人设：sully.user.profile',
  'chat.read': '某个角色最近的私聊：sully.chat.recent',
  'memory.recall': '召回某个角色的记忆：sully.memory.recall',
  model: '调模型：sully.model.generate',
};

/** 能标成必需的权限：调模型每次都要用户当场确认，不能在启动时一次给掉。 */
const REQUIRABLE_PERMISSIONS = CUSTOM_APP_PERMISSIONS.filter((permission) => permission !== 'model');

/** 文档里的完整示例：能通过包的校验，也能在运行库里跑起来（pipeline.test.ts 钉着）。 */
export const CUSTOM_APP_SAMPLE: { manifest: CustomAppManifest; code: string } = {
  manifest: {
    id: 'sample.mood-notes',
    name: '心情便签',
    version: '1.0.0',
    author: '示例',
    description: '记下此刻的心情，可以请模型把最近的心情写成一句诗。',
    api: CUSTOM_APP_API_VERSION,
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
      maxTokens: 200,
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

const tagAttrs = Array.from(TAG_ATTRS, ([tag, attrs]) => `${tag}：${words(attrs)}`).join('；');
const errorTable = HOST_ERROR_CODES.map((code) => `- ${code}：${HOST_ERROR_HELP[code]}`).join('\n');
const permissionList = CUSTOM_APP_PERMISSIONS.map((permission) => `- ${permission}：${PERMISSION_HELP[permission]}`).join('\n');
const R = MANIFEST_RULES;

/** 第 1–11 节：规则。制作器的提示词用这一段，示例由它自己的作品块给出，不重复带一遍。 */
export const CUSTOM_APP_DEV_GUIDE_RULES = `# SullyOS 自定义 App 开发文档（接口版本 ${CUSTOM_APP_API_VERSION}）

## 1. 这是什么

SullyOS 是装在浏览器里的虚拟手机系统，用户在里面和自己的角色聊天。自定义 App 是用户装进去的小应用：点桌面图标打开，占满一块手机屏幕，用手指操作。App 通过全局对象 sully 读用户挑给它的角色、聊天和记忆，调用户配置的模型，存自己的数据。

你要交付两样东西：
1. 一份 manifest（JSON），写法见第 5 节。
2. 一份 app.js 源码：单文件、可读，不混淆、不压缩，不超过 ${mb(PACKAGE_CODE_MAX_BYTES)}；图片、字体用 data: 内嵌数据写在代码里。用户能查看源码。

app.js 源码里不要出现连续三个反引号。

## 2. 运行环境与不能用的东西

app.js 作为一段经典脚本在 Web Worker 里运行，宿主事先在同一个 Worker 里放好一套 document 替身。你像写普通网页脚本一样操作 document，界面由宿主照着画到屏幕上。Worker 里没有真正的页面，所以要量尺寸、读排版结果的接口都没有；为了保护用户数据，App 也碰不到网络。

必须遵守：
- 不能用 import / export、顶层 await。要异步就写一个 async 函数再调用它。
- 不能联网：fetch、XMLHttpRequest、WebSocket、importScripts 全部被拦；外链的图片、字体、样式表也加载不了。
- 没有 localStorage、sessionStorage、IndexedDB、cookie，要存的东西用 sully.storage。
- 没有 alert、confirm、prompt、window.open，也不能跳转页面。提示和确认用页面元素自己画。
- 没有声音、震动和系统通知，提醒只能显示在屏幕上。
- 用原生写法，不要内嵌压缩过的第三方库。
- 界面挂在 document.body 下。document.head 只接受 <style>，别的标签会被丢掉。
- innerHTML 里的标签都写上结束标签（input、br、img 这类单标签除外）。Worker 里的解析器只会替你补 </option>、</li>、</p> 这几种，别的漏写会把后面的内容套进前一个元素里。

可以用：
- 建节点和查找：createElement、createTextNode、createDocumentFragment、createElementNS（SVG）、getElementById、querySelector、querySelectorAll、getElementsByClassName、closest、matches、contains、children、firstElementChild、cloneNode。
- 增删改：innerHTML（读写）、textContent、appendChild、insertBefore、removeChild、append、prepend、replaceChildren、before、after、replaceWith、remove()。
- 属性：setAttribute、getAttribute、removeAttribute、toggleAttribute、id、className、classList（add / remove / toggle / contains）、dataset、hidden、disabled、title。
- 表单控件的 value、checked、selected 可读可写，读到的就是用户刚输入的值。
- 样式：el.style.color = …、el.style.setProperty()、el.style.cssText。
- 事件：addEventListener、removeEventListener、el.onclick = fn、el.click()、冒泡和事件委托、event.target、event.currentTarget、preventDefault、stopPropagation。
- setTimeout、setInterval，以及 Promise、JSON、Date、Math 等语言内置对象。Date 取的是用户设备的本地时间。
- console.log / warn / error：进运行页菜单里的「运行日志」，用户可以复制给你排错。

不要用（不存在或不起作用）：
- insertAdjacentHTML、insertAdjacentElement、innerText（用 textContent）。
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

- 屏幕是手机竖屏，宽约 360–430px，高度不定，用手指点。宽度用百分比、flex、grid，别写死超过 360px 的宽度；正文字号不小于 14px，辅助说明不小于 12px，输入框字号用 16px；可点的东西尽量不小于 44×44px，彼此留出间距，月历这类密集的格子可以小一些，但不要小于 36px。
- 内容超出一屏时整页上下滚动，不用自己做滚动容器。
- 样式由真实的浏览器渲染：flex、grid、渐变、阴影、transition、animation、emoji 都能用。
- 样式写在 <style> 里（放进 body 的 innerHTML，或 append 到 document.head），也可以用 style 属性和 el.style。宿主默认给了 box-sizing: border-box、body 无外边距和系统字体。
- 样式里的外链都加载不了：@import、url(https://…)、网络字体无效。自定义字体写 @font-face { src: url(data:font/woff2;base64,…) }。
- 运行页顶部有宿主的标题栏，带关闭按钮和菜单，App 不用画返回或关闭键。用户可以切到全屏：标题栏收起，右上角留一颗宿主的「⋯」按钮，约占 48×48px，那里别放你自己的东西；也不用画「退出全屏」。状态栏和刘海的安全区由宿主处理。
- 用户输入或模型生成的文字一律用 textContent 放进页面，不要拼进 innerHTML。
- 没有密码框；不要引导用户在 App 里填密码或 API Key。

## 5. manifest

字段：
- id：包的标识，${R.idMin}–${R.idMax} 位小写字母、数字、点和横线，以字母或数字开头，写成「作者.应用名」，例如 "yourname.mood-notes"，不要以 sample. 开头。同一个 id 再装一次算更新。
- name（最多 ${R.nameMax} 字）、version（最多 ${R.versionMax} 字）、author（最多 ${R.authorMax} 字）：必填，单行，不能有换行和控制字符。author 写用户告诉你的名字，没说就写「我」。
- description：简介，最多 ${R.descriptionMax} 字。
- api：填 ${CUSTOM_APP_API_VERSION}。
- permissions：要申请的权限，从第 7 节的名单里选；一项都不用就写 []。
- requiredPermissions：可选，见第 7 节。
- modelPurposes：调模型的用途，最多 ${R.purposesMax} 条，每条 { "id": 1–${R.purposeIdMax} 位小写字母、数字和横线, "label": 给用户看的说明，单行，最多 ${R.labelMax} 字, "trigger": "user" 或 "auto" }。申请了 model 就至少登记一条，没申请就写 []。

## 6. sully 接口

全部返回 Promise，用 await 拿结果。失败时抛 Error，error.message 是第 10 节里的短码，按短码判断。同时在等结果的调用不要超过 ${MAX_PENDING_CALLS} 个。除了存储，调用 manifest 没申请权限的接口一律抛 permission_not_declared。

存储（不用申请权限）：
- sully.storage.get(key) → 存过的值，没有时返回 null
- sully.storage.set(key, value) → 无返回值
- sully.storage.remove(key) → 无返回值
- sully.storage.keys() → 本 App 全部键的数组
- sully.storage.clear() → 清空本 App 的全部数据
- sully.storage.usage() → { used, quota }，单位字节
- 会抛：invalid_key、not_serializable、value_too_large、quota_exceeded、rate_limited

挑角色（characters）：
- sully.characters.pick() → 弹出宿主的角色选择器 → { id, name, avatar, persona }；用户取消返回 null。avatar 是 data:image 内嵌图片，没头像时是空串（用名字首字兜底）；persona 是角色设定。选择器已开着时抛 busy。
- sully.characters.list() → 以前挑给本 App、现在还在的角色数组，每项的形状和 pick 的返回值相同，不弹窗；刚用 pick 挑的角色也在里面。打开 App 时先用它找回上次的角色，没有再让用户点按钮挑。
- 下面几个接口的角色参数只认用户挑过的角色 id，别的一律抛 character_not_granted。

用户资料（user.profile）：
- sully.user.profile() → { name, persona }。第一次调用时弹授权确认，同意后记住。拒绝时抛 denied；这次打开期间再调直接 denied，下次打开再问。

最近私聊（chat.read）：
- sully.chat.recent(characterId, { limit }) → [{ role: 'user' 或 'character', text, time }]，旧的在前，time 是毫秒时间戳。limit 是正整数，默认 ${CHAT_RECENT_DEFAULT}，超过 ${CHAT_RECENT_MAX} 按 ${CHAT_RECENT_MAX} 给。只有私聊；图片、语音、卡片换成 [图片] 这类占位文字。每个角色第一次用时弹确认。
- 会抛：invalid_argument、character_not_granted、denied

召回记忆（memory.recall）：
- sully.memory.recall(characterId, query) → 字符串数组，每条是一段相关记忆。query 非空，最长 ${MEMORY_QUERY_MAX_LENGTH} 字。每个角色第一次用时弹确认。
- 有自己的次数上限，不占调模型的次数：每分钟 ${MEMORY_RECALL_PER_MINUTE} 次，每天默认 ${MEMORY_RECALL_PER_DAY_DEFAULT} 次（用户可以在应用管理里调），到了抛 limit_reached。要成批取记忆就分批、放慢，同一个问题的结果自己留着用，别在循环或定时器里反复调。
- 会抛：invalid_argument、character_not_granted、denied、unavailable、limit_reached

调模型（model）：
- sully.model.generate({ purpose, prompt 或 messages, system, character, maxTokens }) → { text }
  - purpose：必填，modelPurposes 里登记过的 id
  - messages：[{ role: 'user' 或 'assistant', content: 非空字符串 }]，1–${MODEL_MAX_MESSAGES} 条。只有一句用户消息时可以改写成 prompt: '…'
  - system：可选，系统提示
  - character：可选，挑过的角色 id，以这个角色的身份回答，宿主会带上角色设定；这时 system 作为这次玩法的规则和角色设定一起生效
  - maxTokens：可选，正整数，最多 ${MODEL_OUTPUT_MAX_TOKENS}
  - system 加全部消息不超过 ${MODEL_INPUT_MAX_LENGTH} 字
- 会抛：invalid_argument、unknown_purpose、input_too_long、character_not_granted、not_user_triggered、busy、limit_reached、denied、no_api、model_failed
- 宿主不会替你把聊天记录、记忆放进请求：要用就先调 chat.recent、memory.recall，把结果写进 messages 或 system。请求不带工具，模型也不能联网搜索。

## 7. 权限与必需权限

权限名：
${permissionList}

- 只申请真正用到的，安装页会列出全部。
- 授权在第一次用到时才问。用户随时可以在应用管理里收回，所以每个调用都要准备好被拒绝：catch 住 denied，换成不需要这项数据的玩法，别反复调。
- requiredPermissions 把离了就没法用的几项标成必需。宿主在 App 代码运行前先问齐，有一项不给就不启动，所以 App 跑起来时这几项一定有，不用写被拒绝的退路。
  - 只能标 ${REQUIRABLE_PERMISSIONS.join('、')} 里已经写进 permissions 的项；model 不能标。
  - 标了 characters：启动前用户至少挑好一个角色，启动后用 sully.characters.list() 拿。
  - 标了 chat.read 或 memory.recall，就必须同时申请 characters；用户挑角色时这几项随角色一起给。
- 没标必需的照常是用到时才问，可能被拒绝。

## 8. 调模型的规矩

- 每个用途都在 modelPurposes 登记。label 是用户确认时看到的固定说明；trigger 写 user（用户点了才调）或 auto（App 自己调，例如打开时生成一次）。
- 「用户触发」由宿主认定：用户真实点按（点击，或不在输入法组字中的回车）之后 ${seconds(USER_TAP_WINDOW_MS)}内的第一次 generate 算用户触发。一次点按只抵一次，同一下点按里连调两次，第二次算自动触发。打字、滑动、指针移动都不算点按，代码里调用 el.click() 也不算。
  - 在 click 处理函数里尽快调用 generate；之前可以先 await 别的 sully 接口（它们不消耗点按），但别超过时限。
  - 用户在宿主的挑角色、授权弹窗里点了同意，从那一下起也算一次点按。
  - trigger 为 user 的用途没有点按就调用，抛 not_user_triggered。trigger 为 auto 的在点按之后调用，照用户触发算。
  - 一次点按要调多次的，把后几次登记成 auto 用途，或者合并成一次请求。
- 确认：默认每次调用都要用户在屏幕顶部的确认胶囊上点同意，用户也可以选「这次打开期间都同意」。${seconds(PROMPT_TIMEOUT_MS)}没人点算拒绝，抛 denied。自动触发被拒绝后，这次打开期间同一用途不再问、直接 denied。App 分不清是在等用户确认还是已经在生成，调用后显示一个统一的等待状态即可。
- 同一时间只能有一个请求，等确认也算；再调抛 busy。请求进行中把触发按钮设成 disabled。
- 次数上限（用户可以在应用管理里调）：自动触发默认每天 ${MODEL_AUTO_PER_DAY_DEFAULT} 次，到了抛 limit_reached。用户触发不占这个数，另有每分钟 ${MODEL_USER_PER_MINUTE_DEFAULT} 次、每天 ${MODEL_USER_PER_DAY_DEFAULT} 次两道保险，碰到时宿主问用户要不要继续，不继续就抛 limit_reached。请求一发出就计数，失败的也算。
- 不要在定时器或循环里自动调模型。失败时给出说明和重试按钮，不要无声失败。

## 9. 存储、生命周期与资源上限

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

## 10. 错误码

${errorTable}

## 11. 自查清单

- 没有 import / export / 顶层 await，没有 fetch、localStorage、alert、confirm、prompt。
- 用到的标签、属性、事件、input type 都在第 3 节名单里；没有 form、a 的 href、外链图片和字体。
- 用到的每个 sully 接口都在 permissions 里申请了；每次 generate 的 purpose 都登记过，trigger 和实际调用方式一致。
- trigger 为 user 的 generate 都在点按的处理函数里直接调，一次点按只调一次。
- 每个 sully 调用都 await 并 try/catch，按 error.message 分支；denied、limit_reached、no_api、busy 有给用户看的提示。
- 请求进行中按钮 disabled，界面有等待状态。
- id 不以 sample. 开头。
- 改动后立即存，打开时从存储恢复；没有高频写入。
- 360px 宽时不横向溢出，可点区域够大，右上角 48×48px 留空。
- 用户输入和模型输出都用 textContent 显示。
- 源码可读，没有连续三个反引号。
`;

/** 完整的开发文档：规则加示例。 */
export const CUSTOM_APP_DEV_GUIDE = `${CUSTOM_APP_DEV_GUIDE_RULES}
## 12. 完整示例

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
## 13. 打包和安装

1. 把 manifest 存成 manifest.json，源码存成 app.js，都用 UTF-8。
2. 想要图标就放一张位图，文件名是 ${PACKAGE_ICON_NAMES.join('、')} 之一，不超过 ${mb(PACKAGE_ICON_MAX_BYTES)}，方形为宜；不放图标时用名字首字。
3. 把这几个文件压缩成一个 .zip，整包不超过 ${mb(PACKAGE_MAX_BYTES)}。文件要在 zip 的最外层：选中文件本身压缩，不要压缩装着它们的文件夹。
4. 在 SullyOS 里打开「应用管理」，点右上角「导入 App 包」选这个 zip，核对后点「安装」。改版时 id 保持不变、version 往上加，再导入一次就是更新。

如果你没法直接生成文件，就分别给出 manifest.json 和 app.js 的完整内容，并告诉用户按上面的步骤保存、压缩、导入。
`;
