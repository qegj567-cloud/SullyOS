// 拼自定义 App 的两层隔离框文档。设计见 docs/custom-apps.md「运行环境」。
//
//   主应用 <iframe sandbox="allow-scripts" srcdoc=外层文档>
//   └─ 外层文档：脚本建内层隔离框，把主应用交来的 MessagePort 转给内层
//      └─ 内层 <iframe sandbox="allow-scripts" srcdoc=内层文档>：渲染器
import { PORT_HANDOFF } from './protocol';

/**
 * 两层隔离框的 sandbox 属性，永远只有这一项。
 * - 不加 allow-same-origin：加了隔离框就和主应用同源，能读主应用的全部存储。
 * - 不加 allow-popups、allow-top-navigation：会开新窗口、让主页面跳走，数据能顺着地址带出去。
 * - 不加 allow-forms：表单提交也是一条外发通道。
 * - 不加 allow-modals：alert/confirm 会盖住宿主界面，能伪装成宿主的提示。
 * - 不加 allow-downloads：App 不该绕过宿主往用户设备上写文件。
 */
export const SANDBOX_ATTRIBUTE = 'allow-scripts';

/** 每次挂载生成一个。十六进制，放进属性和内容策略里都不用转义。 */
export function createSandboxNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * 两层文档用同一条策略、同一个 nonce。
 * srcdoc 文档会继承父文档的内容策略，和自己写的那条同时生效、取交集。外层如果只写 default-src 'none'，
 * 内层的脚本和 blob Worker 都会被继承来的那条拦掉，所以外层也得放行它们。
 * 外层保留 default-src 'none'（等于 frame-src 'none'）正是要的效果：内容策略管不了隔离框自己跳转，
 * 但父文档的 frame-src 管得了子框去哪，内层即使被诱导跳转到任何地址也会被外层拦下。
 */
export function sandboxCsp(nonce: string): string {
  return `default-src 'none'; script-src 'nonce-${nonce}'; worker-src blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'`;
}

const cspMeta = (nonce: string) => `<meta http-equiv="Content-Security-Policy" content="${sandboxCsp(nonce)}">`;

/** 脚本原文直接放进 <script>：`</script` 会提前闭合，`<!--` 会让解析器进入另一种状态，都换成在 JS 里等价的写法。 */
const escapeInlineScript = (source: string) => source.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');

const INNER_STYLE =
  '*,*::before,*::after{box-sizing:border-box}' +
  'html,body{margin:0;height:100%}' +
  '#root{min-height:100%}' +
  'body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}';

function buildInnerDocument(rendererSource: string, nonce: string): string {
  return `<!doctype html><html><head>${cspMeta(nonce)}<style>${INNER_STYLE}</style></head><body>`
    + `<div id="head" hidden></div><div id="root"></div>`
    + `<script nonce="${nonce}">${escapeInlineScript(rendererSource)}</script></body></html>`;
}

/** 外层隔离框的 srcdoc。内层文档整段嵌在外层的脚本里。 */
export function buildSandboxDocument(rendererSource: string, nonce: string): string {
  // JSON 字符串里的 `<` 一律换成 Unicode 转义，嵌进来的内层文档就不会闭合外层的 <script>。
  const inner = JSON.stringify(buildInnerDocument(rendererSource, nonce)).replace(/</g, '\\u003c');
  const script = `(() => {
const inner = ${inner};
const frame = document.createElement('iframe');
frame.setAttribute('sandbox', ${JSON.stringify(SANDBOX_ATTRIBUTE)});
let loaded = false;
const waiting = [];
const handOff = (port) => frame.contentWindow.postMessage(${JSON.stringify(PORT_HANDOFF)}, '*', [port]);
frame.addEventListener('load', () => {
  loaded = true;
  waiting.splice(0).forEach(handOff);
});
addEventListener('message', (event) => {
  if (event.source !== window.parent || event.data !== ${JSON.stringify(PORT_HANDOFF)} || !event.ports[0]) return;
  if (loaded) handOff(event.ports[0]);
  else waiting.push(event.ports[0]);
});
frame.srcdoc = inner;
document.body.appendChild(frame);
})();`;
  return `<!doctype html><html><head>${cspMeta(nonce)}`
    + `<style>html,body{margin:0;height:100%;overflow:hidden}iframe{display:block;width:100%;height:100%;border:0}</style>`
    + `</head><body><script nonce="${nonce}">${script}</script></body></html>`;
}
