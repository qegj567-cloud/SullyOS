// 注入到完整应用里：走到要检查的输入框，请求一次真实点按，键盘停稳后量它有没有露在键盘上方。
import { SCENARIOS } from './scenarios.mjs';

const api = (path, body) => fetch(`/__keyboard-check${path}`, body && { method: 'POST', body: JSON.stringify(body) }).then(reply => reply.json());
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const label = element => (element.getAttribute('aria-label') || element.innerText || element.placeholder || '').trim();
const center = element => { const box = element.getBoundingClientRect(); return [box.left + box.width / 2, box.top + box.height / 2]; };
const onTop = element => { const hit = document.elementFromPoint(...center(element)); return !!hit && (element.contains(hit) || hit.contains(element)); };

/** 开机画面、锁屏和各种更新提示：挡在前面就关掉。 */
const DISMISS = /^(确定|跳过引导|知道了|我知道了|以后再说|×$|关闭)/;
const clearTheWay = () => {
  document.querySelector('.sully-lockscreen')?.click();
  const buttons = [...document.querySelectorAll('button')].filter(button => onTop(button) && !button.disabled);
  buttons.find(button => DISMISS.test(label(button)))?.click();
};

const find = step => {
  if (step.startsWith('css:')) return [...document.querySelectorAll(step.slice(4))];
  return [...document.querySelectorAll('button, [role=button], [role=tab], summary, a, h3')].filter(element => label(element).startsWith(step));
};
/** 桌面分几页，图标不在当前页时也直接点；前提是没有东西挡着桌面。 */
const inLauncher = element => !!element.closest('[data-launcher-item]');
const desktopReady = () => [...document.querySelectorAll('[data-launcher-item]')].some(onTop);
const reach = async step => {
  for (const until = Date.now() + 25000; Date.now() < until; await sleep(300)) {
    let target = find(step).find(element => element.getClientRects().length);
    target?.scrollIntoView({ block: 'nearest' });
    if (target && (onTop(target) || (inLauncher(target) && desktopReady()))) return target;
    clearTheWay();
  }
  throw new Error(`找不到「${step}」，页面上有：${[...document.querySelectorAll('button')].filter(onTop).map(label).join('、').slice(0, 300)}`);
};

const full = Math.max(innerHeight, visualViewport.height);
const focused = () => { let active = document.activeElement; while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement; return active; };

const run = async ({ name, steps, field }, { offsetX, offsetY }) => {
  for (const step of steps) { (await reach(step)).click(); await sleep(700); }
  const target = await reach(field);
  await sleep(500);
  for (let attempt = 0; attempt < 3 && visualViewport.height > full - 120; attempt++) {
    const [x, y] = center(target);
    await api('/tap', { x: x + offsetX, y: y + offsetY });
    for (const until = Date.now() + 4000; Date.now() < until && visualViewport.height > full - 120;) await sleep(100);
  }
  if (visualViewport.height > full - 120) throw new Error('点按后键盘没有弹出');
  await sleep(1500); // 键盘动画和浏览器推动页面都在一秒内结束
  const element = focused(), box = element.getBoundingClientRect();
  if (!target.contains(element) && element !== target) throw new Error('焦点不在要检查的输入框里');
  // 换算成屏幕上看到的位置：Safari 推动整页后，元素坐标和看到的位置差着这一截
  const shift = scrollY - visualViewport.pageTop, visible = visualViewport.height;
  const top = box.top + shift, page = document.body.getBoundingClientRect().top + shift;
  // 单行框要整个露出来；多行框比可见范围还高时，露出两行也算
  const from = Math.max(0, top), to = Math.min(visible, top + box.height);
  const hit = element.getRootNode().elementFromPoint(box.left + box.width / 2, (from + to) / 2 - shift);
  const ok = Math.abs(page) < 2 && to - from >= Math.min(box.height - 2, 48) && !!hit && element.contains(hit);
  return { ok, detail: `输入框 ${Math.round(top)}–${Math.round(top + box.height)}，键盘上沿 ${Math.round(visible)}，页面顶边 ${Math.round(page)}` };
};

window.confirm = () => true; // 导出角色卡前会弹系统确认框，弹着时页面脚本停住
const { scenario, offset } = await api('/current');
const item = SCENARIOS.find(one => one.name === scenario);
if (item) await run(item, offset).catch(error => ({ ok: false, detail: error.message })).then(result => api('/result', result)); // 截完图才有答复
focused()?.blur(); // 键盘留着会带进下一项
