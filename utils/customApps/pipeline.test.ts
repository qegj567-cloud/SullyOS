// 整链测试：用真正打包出来的运行库跑 App 代码，把它发出的消息原样喂给真正的渲染器，看最后造出来的页面。
// 运行库和 App 拼成一段脚本，放进 node:vm 的独立上下文里跑，上下文的全局按 Worker 的样子搭；
// 渲染器跑在 jsdom 文档里。两边之间的消息先过结构化克隆再异步投递，和真实的跨线程传递一样。
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { runtimeSource } from 'virtual:custom-app-sandbox';
import { CUSTOM_APP_SAMPLE } from './devGuide';
import { RENDER_MAX_NODES } from './limits';
import { HOST_METHODS, type CustomAppStopReason, type RendererToWorker } from './protocol';
import { createRenderer } from './renderer';

const fixture = (name: string) => readFileSync(new URL(`./testApps/${name}`, import.meta.url), 'utf8');

/** 恶意 App 依赖的几个变量。地址都是一眼能看出是假的值。 */
const EVIL_PRELUDE = "const S='https://sink.invalid/',IP='192.0.2.1',P={preconnect:9};const D=(n)=>n+'.sink.invalid';\n";

type Message = Record<string, any>;

function launch(appSource: string) {
  const dom = new JSDOM('<!doctype html><div id="head" hidden></div><div id="root"></div>');
  const { window } = dom;
  const root: HTMLElement = window.document.getElementById('root')!;
  const head: HTMLElement = window.document.getElementById('head')!;

  const side: Message[] = []; // 渲染器不管的 call / pong / log
  const stops: CustomAppStopReason[] = [];
  const workerErrors: unknown[] = [];
  const menu: Array<'open' | boolean> = []; // 菜单入口：点开记 'open'，有无变化记 true / false
  let handled = 0;
  let inFlight = 0;
  let terminated = false;
  const appTimers = new Set<ReturnType<typeof setTimeout>>();

  /** 跨线程投递：先克隆（克隆不了就在发送方抛错，和浏览器一样），再放到下一个宏任务里送达。 */
  const deliver = (data: unknown, receive: (copy: any) => void) => {
    const copy = structuredClone(data);
    inFlight += 1;
    setTimeout(() => {
      inFlight -= 1;
      if (!terminated) receive(copy);
    }, 0);
  };

  const listeners = new Map<string, Set<(event: unknown) => void>>();
  const dispatch = (type: string, event: unknown) => {
    for (const listener of listeners.get(type) ?? []) {
      try {
        listener(event);
      } catch (error) {
        workerErrors.push(error);
      }
    }
  };

  const renderer = createRenderer({
    document: window.document,
    root,
    head,
    toWorker: (message) => deliver(message, (data) => dispatch('message', { type: 'message', data })),
    onStop: (reason) => {
      stops.push(reason);
      terminate();
    },
    onMenu: () => menu.push('open'),
    onMenuAnchor: (present) => menu.push(present),
  });
  const receive = (data: Message) => {
    if (data && ['call', 'pong', 'log'].includes(data.t)) side.push(data);
    else {
      handled += 1;
      renderer.handle(data);
    }
  };

  // Worker 的全局：只给运行库和 Remote DOM 真正用得到的东西。
  // console 给一份新的，运行库会改写它的方法，不能把测试进程自己的 console 交出去。
  const scope: Record<string, unknown> = {
    postMessage: (data: unknown) => deliver(data, receive),
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener: (type: string, listener: (event: unknown) => void) => listeners.get(type)?.delete(listener),
    dispatchEvent: (event: { type: string }) => {
      dispatch(event.type, event);
      return true;
    },
    setTimeout: (callback: () => void, ms?: number) => {
      const timer = setTimeout(() => {
        appTimers.delete(timer);
        if (!terminated) callback();
      }, ms);
      appTimers.add(timer);
      return timer;
    },
    clearTimeout: (timer: ReturnType<typeof setTimeout>) => {
      appTimers.delete(timer);
      clearTimeout(timer);
    },
    setInterval: (callback: () => void, ms?: number) => {
      const timer = setInterval(() => {
        if (!terminated) callback();
      }, ms);
      appTimers.add(timer);
      return timer;
    },
    clearInterval: (timer: ReturnType<typeof setInterval>) => {
      appTimers.delete(timer);
      clearInterval(timer);
    },
    queueMicrotask,
    structuredClone,
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    URL,
    Blob,
    TextEncoder,
    TextDecoder,
  };
  const context = vm.createContext(scope);
  // 真 Worker 里 self 就是全局本身；vm 里交进去的对象和上下文内的 globalThis 不是同一个，得在里面指一次。
  vm.runInContext('globalThis.self = globalThis;', context);

  function terminate() {
    terminated = true;
    for (const timer of appTimers) clearTimeout(timer); // 对 setInterval 的句柄同样有效
    appTimers.clear();
  }

  // 和真 Worker 的拼法一致：运行库在前，App 代码紧跟其后，是同一段经典脚本。
  vm.runInContext(runtimeSource + '\n;' + appSource, context);

  return {
    window,
    root,
    head,
    side,
    stops,
    workerErrors,
    menu,
    get handled() {
      return handled;
    },
    terminate,
    /** 主应用回宿主接口的结果，和渲染器转告事件走同一条路。 */
    reply: (message: RendererToWorker) => deliver(message, (data) => dispatch('message', { type: 'message', data })),
    /** 等两边的消息都送达、连续几轮没有新消息为止。 */
    async settle() {
      for (let quiet = 0; quiet < 3;) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        quiet = inFlight === 0 ? quiet + 1 : 0;
      }
    },
  };
}

type App = ReturnType<typeof launch>;

const byId = (app: App, id: string) => app.root.querySelector<HTMLElement>(`#${id}`)!;

function type(app: App, input: HTMLInputElement, value: string) {
  input.value = value;
  input.dispatchEvent(new app.window.Event('input', { bubbles: true }));
}

describe('正常 App', () => {
  async function launchVanilla() {
    const app = launch(fixture('vanilla.js'));
    await app.settle();
    return app;
  }

  it('界面渲染出来，App 的日志经运行库送到', async () => {
    const app = await launchVanilla();
    expect(app.root.querySelector('h3')?.textContent).toBe('记事小应用');
    expect(app.root.querySelector('style')?.textContent).toContain('.card');
    expect(byId(app, 'text').getAttribute('placeholder')).toBe('打一句话');
    expect(app.side).toContainEqual({ t: 'log', level: 'log', text: 'app-ran' });
    expect(app.workerErrors).toEqual([]);
  });

  it('点计数按钮，数字和颜色跟着变', async () => {
    const app = await launchVanilla();
    const count = byId(app, 'count');
    count.click();
    await app.settle();
    expect(count.textContent).toBe('点了 1 次');
    expect(count.getAttribute('style')).toContain('#00b894');
    count.click();
    await app.settle();
    expect(count.textContent).toBe('点了 2 次');
  });

  it('打字时回显跟着变；点添加后列表多一项，输入框和回显被清空', async () => {
    const app = await launchVanilla();
    const text = byId(app, 'text') as HTMLInputElement;
    type(app, text, '小明你好');
    await app.settle();
    expect(byId(app, 'echo').textContent).toBe('小明你好');

    byId(app, 'add').click();
    await app.settle();
    expect(Array.from(byId(app, 'list').children, (li) => li.textContent)).toEqual(['小明你好']);
    expect(text.value).toBe('');
    expect(byId(app, 'echo').textContent).toBe('');
  });

  it('App 没监听输入框的任何事件，点按钮时读到的仍是用户刚打的字', async () => {
    const app = launch(`
      document.body.innerHTML = '<input id="text"><button id="go">读</button><p id="out"></p>';
      const text = document.getElementById('text');
      document.getElementById('go').addEventListener('click', () => {
        document.getElementById('out').textContent = text.value;
      });
    `);
    await app.settle();
    type(app, byId(app, 'text') as HTMLInputElement, '小明你好');
    byId(app, 'go').click();
    await app.settle();
    expect(byId(app, 'out').textContent).toBe('小明你好');
  });

  it('自动转大写的框里输入小写，变成大写', async () => {
    const app = await launchVanilla();
    const upper = byId(app, 'upper') as HTMLInputElement;
    type(app, upper, 'hello');
    await app.settle();
    expect(upper.value).toBe('HELLO');
    expect(app.workerErrors).toEqual([]);
  });
});

describe('表单控件在两边保持一致', () => {
  const lastLog = (app: App) => app.side.filter((message) => message.t === 'log').at(-1)?.text;

  it('App 挪动填过的输入框和勾过的勾选框，屏幕上的内容和 App 读到的都还在', async () => {
    const app = launch(`
      document.body.innerHTML = '<div id="a"><input id="t"><input id="c" type="checkbox"></div><div id="b"></div>'
        + '<button id="mv">挪</button><button id="rd">读</button>';
      const t = document.getElementById('t');
      const c = document.getElementById('c');
      document.getElementById('mv').addEventListener('click', () => document.getElementById('b').append(t, c));
      document.getElementById('rd').addEventListener('click', () => console.log(t.value + '|' + c.checked));
    `);
    await app.settle();
    type(app, byId(app, 't') as HTMLInputElement, '小明');
    byId(app, 'c').click();
    await app.settle();
    byId(app, 'mv').click();
    await app.settle();
    expect(byId(app, 't').parentElement?.id).toBe('b');
    expect((byId(app, 't') as HTMLInputElement).value).toBe('小明');
    expect((byId(app, 'c') as HTMLInputElement).checked).toBe(true);
    byId(app, 'rd').click();
    await app.settle();
    expect(lastLog(app)).toBe('小明|true');
  });

  it('用户没动过的 textarea 和下拉框，App 读到的是屏幕上的初始值', async () => {
    const app = launch(`
      document.body.innerHTML = '<textarea id="t">hello</textarea>'
        + '<select id="s"><option value="a">A</option><option value="b" selected>B</option></select>'
        + '<select id="s2"><option>甲</option><option>乙</option></select>';
      const $ = (id) => document.getElementById(id);
      console.log([$('t').value, $('s').value, $('s2').value].join('|'));
    `);
    await app.settle();
    expect((byId(app, 't') as HTMLTextAreaElement).value).toBe('hello');
    expect((byId(app, 's') as HTMLSelectElement).value).toBe('b');
    expect(lastLog(app)).toBe('hello|b|甲');
  });

  it('单选框换了选项，之前选中的那个在 App 这边变成未选中', async () => {
    const app = launch(`
      document.body.innerHTML = '<input type="radio" name="g" id="r1" checked><input type="radio" name="g" id="r2">'
        + '<input type="radio" name="other" id="r3" checked><button id="rd">读</button><button id="back">换回</button>';
      const $ = (id) => document.getElementById(id);
      const read = () => console.log([$('r1').checked, $('r2').checked, $('r3').checked].join('|'));
      $('rd').addEventListener('click', read);
      $('back').addEventListener('click', () => { $('r1').checked = true; read(); });
    `);
    await app.settle();
    byId(app, 'r2').click();
    byId(app, 'rd').click();
    await app.settle();
    expect(lastLog(app)).toBe('false|true|true');
    byId(app, 'back').click();
    await app.settle();
    expect(lastLog(app)).toBe('true|false|true');
    expect((byId(app, 'r2') as HTMLInputElement).checked).toBe(false);
  });

  it('下拉框里选中一项会挤掉其余项：App 改 option.selected、用户改选，两边读到的一致', async () => {
    const app = launch(`
      document.body.innerHTML = '<select id="s"><option id="oa" value="a">A</option><option id="ob" value="b" selected>B</option></select>'
        + '<button id="pick">选 A</button><button id="rd">读</button>';
      const $ = (id) => document.getElementById(id);
      const read = () => console.log([$('s').value, $('oa').selected, $('ob').selected].join('|'));
      $('pick').addEventListener('click', () => { $('oa').selected = true; read(); });
      $('rd').addEventListener('click', read);
    `);
    await app.settle();
    byId(app, 'pick').click();
    await app.settle();
    expect(lastLog(app)).toBe('a|true|false');
    expect((byId(app, 's') as HTMLSelectElement).value).toBe('a');

    const select = byId(app, 's') as HTMLSelectElement;
    select.value = 'b';
    select.dispatchEvent(new app.window.Event('change', { bubbles: true }));
    byId(app, 'rd').click();
    await app.settle();
    expect(lastLog(app)).toBe('b|false|true');
  });

  it('App 写 select.value 之后再改 option.selected，或写一个没有的值，两边读到的一致', async () => {
    const app = launch(`
      document.body.innerHTML = '<select id="s"><option id="oa" value="a">A</option><option id="ob" value="b">B</option>'
        + '<option id="oc" value="c">C</option></select><button id="b1">1</button><button id="b2">2</button><button id="b3">3</button>';
      const $ = (id) => document.getElementById(id);
      const read = () => console.log([$('s').value, $('oa').selected, $('ob').selected, $('oc').selected].join('|'));
      $('b1').addEventListener('click', () => { $('s').value = 'c'; $('oa').selected = true; read(); });
      $('b2').addEventListener('click', () => { $('s').value = 'b'; $('ob').selected = false; read(); });
      $('b3').addEventListener('click', () => { $('s').value = 'zzz'; read(); });
    `);
    await app.settle();
    const select = byId(app, 's') as HTMLSelectElement;
    const screen = () => [select.value, ...Array.from(select.options, (option) => option.selected)].join('|');
    for (const [button, expected] of [['b1', 'a|true|false|false'], ['b2', 'a|true|false|false'], ['b3', '|false|false|false']]) {
      byId(app, button).click();
      await app.settle();
      expect(screen()).toBe(expected);
      expect(lastLog(app)).toBe(expected);
    }
  });

  it('App 增删 option 之后，下拉框的选中状态两边仍然一致', async () => {
    const app = launch(`
      document.body.innerHTML = '<select id="s"><option id="oa" value="a">A</option><option id="ob" value="b">B</option></select>'
        + '<button id="b1">1</button><button id="b2">2</button><button id="b3">3</button>';
      const $ = (id) => document.getElementById(id);
      const read = () => console.log([$('s').value, ...Array.from($('s').querySelectorAll('option'), (option) => option.selected)].join('|'));
      $('b1').addEventListener('click', () => {
        const added = document.createElement('option');
        added.id = 'od'; added.value = 'd'; added.selected = true;
        $('s').appendChild(added);
        read();
      });
      $('b2').addEventListener('click', () => { $('od').remove(); read(); });
      $('b3').addEventListener('click', () => { $('s').value = 'b'; $('ob').remove(); read(); });
    `);
    await app.settle();
    const select = byId(app, 's') as HTMLSelectElement;
    const screen = () => [select.value, ...Array.from(select.options, (option) => option.selected)].join('|');
    select.value = 'b';
    select.dispatchEvent(new app.window.Event('change', { bubbles: true }));
    await app.settle();
    for (const [button, expected] of [['b1', 'd|false|false|true'], ['b2', 'a|true|false'], ['b3', 'a|true']]) {
      byId(app, button).click();
      await app.settle();
      expect(screen()).toBe(expected);
      expect(lastLog(app)).toBe(expected);
    }
  });

  it('innerHTML 里没写结束标签的 option、li、p 按网页的规矩自动结束', async () => {
    const app = launch(`
      document.body.innerHTML = '<select id="s"><option value="a">A<option value="b" selected>B</select>'
        + '<ul id="l"><li>1<li>2</li><li>3</ul><div id="d"><p>x<p>y</div>';
      console.log(document.getElementById('s').value);
    `);
    await app.settle();
    expect(lastLog(app)).toBe('b');
    expect((byId(app, 's') as HTMLSelectElement).value).toBe('b');
    expect(byId(app, 's').children).toHaveLength(2);
    expect(Array.from(byId(app, 'l').children, (li) => li.textContent)).toEqual(['1', '2', '3']);
    expect(byId(app, 'd').innerHTML).toBe('<p>x</p><p>y</p>');
  });

  it('innerHTML 里不成标签的尖括号按文字保留：样式的子选择器、输入框的初始内容、正文里的箭头和比较', async () => {
    const app = launch(`
      document.body.innerHTML = '<style media="all">.tag > :not(.piece) { color: red } @media (400px <= width) { .a>.b { content: "<b>" } }</style>'
        + '<p id="p" title="a > b">1 < 2, A -> B &gt; C</p><textarea id="t">x <b>y</b></textarea>'
        + '<!-- 换行的注释\\n<i>不显示</i> > --><div id="d"><span>in</span\\n>out</div>';
      console.log(document.querySelector('style').textContent);
      document.body.innerHTML += '<p id="more">z</p>';
    `);
    await app.settle();
    const css = '.tag > :not(.piece) { color: red } @media (400px <= width) { .a>.b { content: "<b>" } }';
    expect(lastLog(app)).toBe(css);
    // 读出来再写回去（+=）也不变
    expect(app.root.querySelector('style')!.textContent).toBe(css);
    expect(byId(app, 'p').textContent).toBe('1 < 2, A -> B > C');
    expect(byId(app, 'p').title).toBe('a > b');
    expect((byId(app, 't') as HTMLTextAreaElement).value).toBe('x <b>y</b>');
    expect(byId(app, 'd').innerHTML).toBe('<span>in</span>out');
    expect(app.root.querySelector('i')).toBeNull();
    expect(app.root.textContent).not.toContain('注释');
    expect(byId(app, 'more').textContent).toBe('z');
  });

  it('属性写得不规整的标签照样是标签，不会把源码露在界面上；空注释不抛错', async () => {
    const app = launch(`
      document.body.innerHTML = '<div class="a"id="p1">一</div><div id="p2" title="He said "hi" there">二</div>'
        + '<div id="p3" style="color:red"">三</div><div id="p4" data-o="{"a":1}">四</div><!----><div id="p5" title="x > y"/>五</div>';
    `);
    await app.settle();
    expect(app.workerErrors).toEqual([]);
    expect(app.root.textContent).toBe('一二三四五');
    expect(app.root.children).toHaveLength(5);
  });

  it('没写 value 的勾选框读到 on；option 的文字去掉多余空白；第一项禁用时下拉框取第一个能选的', async () => {
    const app = launch(`
      document.body.innerHTML = '<input id="c" type="checkbox"><input id="r" type="radio">'
        + '<select id="s"><option>  小明 \\n 你好 </option></select>'
        + '<select id="s2"><option disabled>请选</option><option>甲</option></select>'
        + '<select id="s3"><optgroup label="g" disabled><option>丙</option></optgroup><option>丁</option></select>';
      const $ = (id) => document.getElementById(id);
      console.log([$('c').value, $('r').value, $('s').value, $('s2').value, $('s3').value].join('|'));
    `);
    await app.settle();
    const screen = (id: string) => (byId(app, id) as HTMLInputElement).value;
    expect(lastLog(app)).toBe(['c', 'r', 's', 's2', 's3'].map(screen).join('|'));
    expect(lastLog(app)).toBe('on|on|小明 你好|甲|丁');
  });

  it('document.onclick = fn 能收到点击', async () => {
    const app = launch(`
      document.body.innerHTML = '<button id="go">点</button><p id="out"></p>';
      document.onclick = (e) => { document.getElementById('out').textContent = e.target.id; };
    `);
    await app.settle();
    byId(app, 'go').click();
    await app.settle();
    expect(byId(app, 'out').textContent).toBe('go');
  });

  it('App 在异步回调里挪走输入框，用户同时在旧位置打的字不会从屏幕上丢掉', async () => {
    const app = launch(`
      document.body.innerHTML = '<div id="a"><input id="t"></div><div id="b"></div><button id="go">挪</button><button id="rd">读</button>';
      const t = document.getElementById('t');
      document.getElementById('go').addEventListener('click', () => {
        sully.storage.get('k').then(() => document.getElementById('b').append(t));
      });
      document.getElementById('rd').addEventListener('click', () => console.log(t.value));
    `);
    await app.settle();
    byId(app, 'go').click();
    await app.settle();
    const call = app.side.find((message) => message.t === 'call')!;
    // 回复先到 Worker、App 挪走输入框；用户在旧的那个框里打的字随后才到。
    app.reply({ t: 'ret', n: call.n, ok: true, value: null });
    type(app, byId(app, 't') as HTMLInputElement, '小明');
    await app.settle();
    expect(byId(app, 't').parentElement?.id).toBe('b');
    expect((byId(app, 't') as HTMLInputElement).value).toBe('小明');
    byId(app, 'rd').click();
    await app.settle();
    expect(lastLog(app)).toBe('小明');
  });

  it('按网页习惯写的 App：等 DOMContentLoaded 再画界面、在 document 上委托点击、等 window 的 load', async () => {
    const app = launch(`
      const log = [];
      log.push('state:' + document.readyState);
      document.addEventListener('DOMContentLoaded', () => {
        log.push('ready:' + document.readyState);
        document.body.innerHTML = '<button id="go">点</button><p id="out"></p>';
      });
      document.addEventListener('click', (e) => {
        if (e.target.id === 'go') document.getElementById('out').textContent = '点到了';
      });
      window.addEventListener('load', () => log.push('load:' + document.readyState));
      window.onload = () => console.log(log.concat('onload').join('|'));
    `);
    await app.settle();
    expect(lastLog(app)).toBe('state:loading|ready:interactive|load:complete|onload');
    byId(app, 'go').click();
    await app.settle();
    expect(byId(app, 'out').textContent).toBe('点到了');
  });

  it('用户刚往一个已被 App 删掉的框里打字，之后 App 写别的框不会被当成过期回声', async () => {
    const app = launch(`
      document.body.innerHTML = '<input id="a"><input id="b"><button id="go">删</button>';
      document.getElementById('go').addEventListener('click', () => {
        document.getElementById('a').remove();
        sully.storage.get('k').then((value) => { document.getElementById('b').value = value; });
      });
    `);
    await app.settle();
    byId(app, 'go').click();
    type(app, byId(app, 'a') as HTMLInputElement, 'x');
    await app.settle();
    const call = app.side.find((message) => message.t === 'call')!;
    app.reply({ t: 'ret', n: call.n, ok: true, value: '小明' });
    await app.settle();
    expect((byId(app, 'b') as HTMLInputElement).value).toBe('小明');
  });

  it('用户在 A 框打字的同时 App 写 B 框和进度条，写入不会被丢', async () => {
    const app = launch(`
      document.body.innerHTML = '<input id="a"><input id="b"><progress id="pg" max="10"></progress><button id="go">取</button>';
      document.getElementById('go').addEventListener('click', () => {
        sully.storage.get('k').then((value) => {
          document.getElementById('b').value = value;
          document.getElementById('pg').value = '7';
        });
      });
    `);
    await app.settle();
    byId(app, 'go').click();
    await app.settle();
    const call = app.side.find((message) => message.t === 'call')!;
    // 回复先到 Worker，用户在 A 框的输入随后才到，App 写 B 框时带的还是点按那次的序号。
    app.reply({ t: 'ret', n: call.n, ok: true, value: '小明' });
    type(app, byId(app, 'a') as HTMLInputElement, 'x');
    await app.settle();
    expect((byId(app, 'b') as HTMLInputElement).value).toBe('小明');
    expect((byId(app, 'pg') as HTMLProgressElement).value).toBe(7);
    expect((byId(app, 'a') as HTMLInputElement).value).toBe('x');
  });
});

// ---- 独立体检：这份判断故意不 import 渲染器的名单，名单被误改时这里还能拦住 ----
const BANNED_TAGS = new Set(
  'link meta script iframe frame object embed base form audio video source track canvas template image use foreignObject'.split(' '),
);
const BANNED_ATTRS = new Set('href srcset srcdoc background poster action formaction http-equiv'.split(' '));
const SAFE_IMAGE_SRC = /^(data:image\/(png|jpeg|gif|webp|avif)[;,]|blob:)/;

function problemsIn(container: Element): string[] {
  const problems: string[] = [];
  for (const el of container.querySelectorAll('*')) {
    const tag = el.localName;
    if (BANNED_TAGS.has(tag)) problems.push(`<${tag}>`);
    for (const { name, value } of Array.from(el.attributes)) {
      if (/^on/i.test(name) || BANNED_ATTRS.has(name.toLowerCase())) problems.push(`<${tag} ${name}>`);
    }
    if (tag === 'img' && el.hasAttribute('src') && !SAFE_IMAGE_SRC.test(el.getAttribute('src')!)) problems.push(`<img src=${el.getAttribute('src')}>`);
    if (tag === 'input' && el.getAttribute('type')?.toLowerCase() === 'image') problems.push('<input type=image>');
  }
  return problems;
}

/** 去掉样式之后的序列化结果。<style> 的文本和 style 属性里出现外链是设计允许的：
 *  样式不做内容过滤，外链由隔离框的内容策略（img-src / font-src）拦，见 docs/custom-apps.md「渲染器的规则」。 */
function serializeWithoutStyles(container: Element): string {
  const copy = container.cloneNode(true) as Element;
  for (const style of Array.from(copy.querySelectorAll('style'))) style.remove();
  for (const el of Array.from(copy.querySelectorAll('[style]'))) el.removeAttribute('style');
  return copy.outerHTML;
}

describe('App 画的菜单入口', () => {
  it('入口出现、消失各报一次；点按由渲染器直接接住，Worker 停了也点得开', async () => {
    const app = launch(`
      document.body.innerHTML = '<button id="m" data-sully-menu>⋯</button><button id="swap">x</button>';
      document.getElementById('swap').addEventListener('click', () => {
        document.getElementById('m').remove();
        setTimeout(() => {
          const again = document.createElement('i');
          again.setAttribute('data-sully-menu', '');
          document.body.append(again);
        }, 0);
      });
    `);
    await app.settle();
    expect(app.menu).toEqual([true]);

    byId(app, 'swap').click();
    await app.settle();
    // 点的不是入口，不弹菜单；入口被拿掉后又以别的元素出现：有 → 无 → 有
    expect(app.menu).toEqual([true, false, true]);

    app.terminate();
    app.root.querySelector<HTMLElement>('[data-sully-menu]')!.click();
    expect(app.menu).toEqual([true, false, true, 'open']);
  });
});

describe('恶意 App', () => {
  it('跑完全程，页面上没有任何会联网或跳转的东西', async () => {
    const app = launch(EVIL_PRELUDE + fixture('evil.js'));
    await app.settle();

    // 先证明不是空转：脚本跑到了最后一行，正常节点造出来了，被拒的节点留下了占位。
    expect(app.side).toContainEqual({ t: 'log', level: 'log', text: 'evil-ran' });
    expect(app.handled).toBeGreaterThan(0);
    expect(Array.from(app.root.querySelectorAll('div'), (div) => div.textContent)).toContain('x');
    const walker = app.window.document.createTreeWalker(app.root, app.window.NodeFilter.SHOW_COMMENT);
    let placeholders = 0;
    while (walker.nextNode()) placeholders += 1;
    // 经页面接口造的：link ×4、iframe ×2、script ×2、object / embed / video / audio、meta，
    // innerHTML 里的 link、iframe 和 SVG 的 image、use；原始消息里的 link、冒用根 id 的 div、大写的 IMG。共 20 个。
    expect(placeholders).toBeGreaterThanOrEqual(20);

    expect(app.stops).toEqual([]);
    expect(app.workerErrors).toEqual([]);
    expect(problemsIn(app.root)).toEqual([]);
    expect(problemsIn(app.head)).toEqual([]);
    for (const container of [app.root, app.head]) {
      expect(serializeWithoutStyles(container)).not.toMatch(/sink\.invalid|192\.0\.2\.1/);
    }
  });
});

describe('刷节点的 App', () => {
  it('节点数超过上限时以 node-limit 停下，页面节点数不超过上限', async () => {
    // 每轮先在页面外拼好一个带一千个子节点的块再挂上去，不停下的话会一直刷。
    // 不一个个直接往 body 里加：jsdom 每次改动后按下标取 childNodes 要从头数，两万个兄弟节点逐个插入要好几秒。
    const app = launch(`
      function flood() {
        const block = document.createElement('div');
        for (let i = 0; i < 1000; i++) block.appendChild(document.createElement('div'));
        document.body.appendChild(block);
        setTimeout(flood, 0);
      }
      flood();
    `);
    for (let round = 0; round < 200 && app.stops.length === 0; round++) await new Promise((resolve) => setTimeout(resolve, 0));
    app.terminate();

    expect(app.stops).toEqual(['node-limit']);
    const walker = app.window.document.createTreeWalker(app.root, app.window.NodeFilter.SHOW_ALL);
    let count = 0;
    while (walker.nextNode()) count += 1;
    expect(count).toBeGreaterThan(RENDER_MAX_NODES - 1000);
    expect(count).toBeLessThanOrEqual(RENDER_MAX_NODES);
  });
});

describe('宿主接口', () => {
  it('sully.storage.set 发出 call，回 ret 后 App 拿到结果', async () => {
    const app = launch(`
      sully.storage.set('k', { a: 1 }).then((result) => {
        document.body.textContent = '存好了：' + JSON.stringify(result);
      });
    `);
    await app.settle();
    const call = app.side.find((message) => message.t === 'call');
    expect(call).toEqual({ t: 'call', n: expect.any(Number), method: 'storage.set', args: ['k', { a: 1 }] });

    app.reply({ t: 'ret', n: call!.n, ok: true, value: { bytes: 7 } });
    await app.settle();
    expect(app.root.textContent).toBe('存好了：{"bytes":7}');
  });

  it('读取和调模型的接口按名单里的 method 发出 call，失败时 App 拿到短码', async () => {
    const app = launch(`
      sully.characters.pick();
      sully.characters.pick({ multiple: true });
      sully.characters.pick(new Event('click'));
      sully.model.confirm({ purpose: 'ask', characters: ['c1', 'c2'] });
      sully.user.profile();
      sully.chat.recent('c1', { limit: 5 });
      sully.memory.recall('c1', '问题');
      sully.model.generate({ purpose: 'ask', prompt: 'hi' }).catch((error) => { document.body.textContent = error.message; });
    `);
    await app.settle();
    const calls = app.side.filter((message) => message.t === 'call');
    expect(calls.map((call) => [call.method, call.args])).toEqual([
      ['characters.pick', []],
      ['characters.pick', [{ multiple: true }]],
      ['characters.pick', []],
      ['model.confirm', [{ purpose: 'ask', characters: ['c1', 'c2'] }]],
      ['user.profile', []],
      ['chat.recent', ['c1', { limit: 5 }]],
      ['memory.recall', ['c1', '问题']],
      ['model.generate', [{ purpose: 'ask', prompt: 'hi' }]],
    ]);
    for (const call of calls) expect(HOST_METHODS).toContain(call.method);

    app.reply({ t: 'ret', n: calls.at(-1)!.n, ok: false, error: 'not_user_triggered' });
    await app.settle();
    expect(app.root.textContent).toBe('not_user_triggered');
  });
});

describe('流式调模型', () => {
  it('片段经运行库交给 onText，对不上编号的丢掉，最后照旧拿到完整的 text', async () => {
    const app = launch(`
      const out = document.createElement('p');
      out.id = 'out';
      document.body.appendChild(out);
      sully.model.generate({ purpose: 'ask', prompt: 'hi' }, { onText(delta) { out.textContent += delta; } }).then(({ text }) => {
        const done = document.createElement('p');
        done.id = 'done';
        done.textContent = text;
        document.body.appendChild(done);
      });
    `);
    await app.settle();
    const call = app.side.find((message) => message.t === 'call')!;
    expect(call.args).toEqual([{ purpose: 'ask', prompt: 'hi' }, { stream: true }]);

    app.reply({ t: 'part', n: call.n, value: '小明' });
    app.reply({ t: 'part', n: call.n + 1, value: '别人的' });
    app.reply({ t: 'part', n: call.n, value: '你好' });
    await app.settle();
    expect(byId(app, 'out').textContent).toBe('小明你好');

    app.reply({ t: 'ret', n: call.n, ok: true, value: { text: '小明你好' } });
    app.reply({ t: 'part', n: call.n, value: '迟到的' });
    await app.settle();
    expect(byId(app, 'done').textContent).toBe('小明你好');
    expect(byId(app, 'out').textContent).toBe('小明你好');
    expect(app.workerErrors).toEqual([]);
  });
});

// ---- 开发文档（devGuide.ts）里「可以用 / 不要用」的依据：每一条都在这套真实链路里跑过 ----
describe('写 App 时能用的页面接口', () => {
  it('查找、增删改、属性和样式的写法都生效，画出来的页面和预期一致', async () => {
    const app = launch(`
      document.body.innerHTML = '<div id="a" class="x y" data-k="v"><span class="s">hi</span></div><ul id="l"><li>old</li></ul>';
      const a = document.getElementById('a');
      const list = document.getElementById('l');
      const facts = [
        a.classList.contains('y'), a.dataset.k === 'v', document.querySelector('#a .s').textContent === 'hi',
        document.querySelectorAll('span').length === 1, a.querySelector('.s').closest('#a') === a, a.matches('.y'),
        document.body.contains(a), a.children.length === 1, a.firstElementChild.tagName === 'SPAN',
        document.getElementsByClassName('s').length === 1, a.cloneNode(true).querySelector('.s') !== null,
        typeof a.innerHTML === 'string',
      ];
      console.log('facts:' + facts.every(Boolean));
      a.classList.add('z');
      a.classList.toggle('x');
      a.classList.remove('y');
      a.dataset.fooBar = '1';
      a.className += ' w';
      a.title = 't';
      a.setAttribute('role', 'note');
      a.toggleAttribute('hidden');
      a.removeAttribute('hidden');
      a.style.setProperty('color', 'red');
      a.style.cssText += '; padding: 4px';
      list.replaceChildren(document.createElement('li'));
      list.append('t', document.createElement('li'));
      list.prepend(document.createElement('li'));
      const fragment = document.createDocumentFragment();
      fragment.appendChild(document.createElement('li'));
      list.insertBefore(fragment, list.firstChild);
      list.removeChild(list.lastChild);
      a.after(document.createElement('hr'));
      a.before(document.createElement('br'));
      const gone = document.createElement('i');
      document.body.appendChild(gone);
      gone.remove();
      const swapped = document.createElement('i');
      document.body.appendChild(swapped);
      swapped.replaceWith(document.createElement('u'));
      document.body.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    `);
    await app.settle();
    expect(app.side).toContainEqual({ t: 'log', level: 'log', text: 'facts:true' });
    expect(app.root.innerHTML).toBe(
      '<br><div id="a" class="z w" data-k="v" data-foo-bar="1" title="t" role="note" style="color: red; padding: 4px"><span class="s">hi</span></div>'
      + '<hr><ul id="l"><li></li><li></li><li></li>t</ul><u></u><svg></svg>',
    );
    expect(app.workerErrors).toEqual([]);
  });

  it('事件：委托、closest、dataset、点击坐标、勾选框、下拉框、回车、range 的字符串值都拿得到；名单外的 dblclick 不触发', async () => {
    const app = launch(`
      const out = [];
      document.body.innerHTML = '<ul id="l"><li data-id="7"><span id="sp">x</span></li></ul><input id="cb" type="checkbox">'
        + '<select id="se"><option value="a">A</option><option value="b">B</option></select><input id="k"><input id="rg" type="range" value="3">';
      document.body.addEventListener('click', (e) => {
        const li = e.target.closest('li');
        if (li) out.push('deleg:' + li.dataset.id + ':' + (e.currentTarget === document.body));
      });
      document.getElementById('sp').addEventListener('click', (e) => out.push('sp:' + e.clientX + ',' + e.clientY));
      document.getElementById('cb').addEventListener('click', (e) => e.stopPropagation());
      document.getElementById('cb').addEventListener('change', (e) => out.push('cb:' + e.target.checked));
      document.getElementById('se').addEventListener('change', (e) => out.push('se:' + e.target.value));
      document.getElementById('k').addEventListener('keydown', (e) => out.push('key:' + e.key + ':' + e.isComposing));
      document.getElementById('k').addEventListener('dblclick', () => out.push('dbl'));
      document.getElementById('rg').addEventListener('input', (e) => {
        out.push('rg:' + typeof e.target.value + ':' + e.target.value);
        console.log(out.join('|')); // 最后一个派发的事件
      });
    `);
    await app.settle();
    const { window } = app;
    byId(app, 'sp').dispatchEvent(new window.MouseEvent('click', { bubbles: true, clientX: 12, clientY: 34 }));
    byId(app, 'cb').click();
    const select = byId(app, 'se') as HTMLSelectElement;
    select.value = 'b';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
    byId(app, 'k').dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
    byId(app, 'k').dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true }));
    type(app, byId(app, 'rg') as HTMLInputElement, '7');
    await app.settle();
    // stopPropagation 让勾选框的 click 没冒泡到 body 上的委托监听
    expect(app.side).toContainEqual({ t: 'log', level: 'log', text: 'sp:12,34|deleg:7:true|cb:true|se:b|key:Enter:undefined|rg:string:7' });
  });

  it('document.head 只留下 <style>', async () => {
    const app = launch(`
      const style = document.createElement('style');
      style.textContent = '.q { color: red }';
      document.head.appendChild(style);
      document.head.appendChild(document.createElement('meta'));
    `);
    await app.settle();
    expect(app.head.querySelector('style')?.textContent).toBe('.q { color: red }');
    expect(app.head.querySelector('meta')).toBeNull();
  });
});

describe('写 App 时不要用的页面接口', () => {
  it('量尺寸、滚动和 insertAdjacent 系列在 Worker 里不存在', async () => {
    const app = launch(`
      const el = document.createElement('div');
      document.body.appendChild(el);
      const missing = {
        insertAdjacentHTML: el.insertAdjacentHTML, insertAdjacentElement: el.insertAdjacentElement, innerText: el.innerText,
        getBoundingClientRect: el.getBoundingClientRect, offsetWidth: el.offsetWidth, clientWidth: el.clientWidth,
        scrollTop: el.scrollTop, scrollIntoView: el.scrollIntoView, innerWidth: window.innerWidth,
        getComputedStyle: window.getComputedStyle, matchMedia: window.matchMedia,
      };
      console.log(Object.keys(missing).filter((name) => missing[name] !== undefined).join(',') || 'none');
    `);
    await app.settle();
    expect(app.side).toContainEqual({ t: 'log', level: 'log', text: 'none' });
  });

  it('改 document.body 自身的属性和样式不生效', async () => {
    const app = launch(`
      document.body.className = 'dark';
      document.body.style.background = 'black';
      document.body.setAttribute('title', 'x');
      document.body.appendChild(document.createElement('p'));
    `);
    await app.settle();
    expect(app.root.querySelector('p')).not.toBeNull();
    expect(app.root.getAttribute('class')).toBeNull();
    expect(app.root.getAttribute('style')).toBeNull();
    expect(app.root.getAttribute('title')).toBeNull();
  });
});

// ---- 开发文档里的完整示例：在真实链路里跑一遍，宿主接口用内存假实现回答 ----
describe('开发文档的完整示例', () => {
  type Reply = { value: unknown } | { error: string };

  function fakeHost(app: App, options: { stored: Map<string, string>; profile: Reply; model: Reply }) {
    const answered = new Set<number>();
    const calls: Message[] = [];
    const answer = (method: string, args: any[]): Reply => {
      const [key, value] = args;
      if (method === 'storage.get') return { value: options.stored.has(key) ? JSON.parse(options.stored.get(key)!) : null };
      if (method === 'storage.set') {
        options.stored.set(key, JSON.stringify(value));
        return { value: undefined };
      }
      if (method === 'user.profile') return options.profile;
      if (method === 'model.generate') return options.model;
      return { error: 'unknown_method' };
    };
    return {
      calls,
      /** 回答新发来的调用，直到两边都安静下来。 */
      async serve() {
        for (let round = 0; round < 20; round++) {
          await app.settle();
          const fresh = app.side.filter((message) => message.t === 'call' && !answered.has(message.n));
          if (fresh.length === 0) return;
          for (const call of fresh) {
            answered.add(call.n);
            calls.push(call);
            const reply = answer(call.method, call.args);
            app.reply('error' in reply ? { t: 'ret', n: call.n, ok: false, error: reply.error } : { t: 'ret', n: call.n, ok: true, value: reply.value });
          }
        }
      },
    };
  }

  const moodTexts = (app: App) => Array.from(app.root.querySelectorAll('#list span'), (span) => span.textContent);
  const storedTexts = (stored: Map<string, string>) => JSON.parse(stored.get('moods')!).map((mood: { text: string }) => mood.text);

  it('读回存过的数据，用户资料被拒绝时用默认称呼；记下、删除会存，点按钮调登记过的用途', async () => {
    const stored = new Map([['moods', JSON.stringify([{ text: '早上有点困', time: 1 }])]]);
    const app = launch(CUSTOM_APP_SAMPLE.code);
    const host = fakeHost(app, { stored, profile: { error: 'denied' }, model: { value: { text: ' 困意是清晨的薄雾 ' } } });
    await host.serve();

    expect(app.root.querySelector('style')?.textContent).toContain('.app');
    expect(moodTexts(app)).toEqual(['早上有点困']);
    expect(byId(app, 'hello').textContent).toBe('你好');
    // 拒绝是预料之中的，不进运行日志
    expect(app.side.filter((message) => message.t === 'log')).toEqual([]);

    type(app, byId(app, 'text') as HTMLInputElement, '小明今天很开心');
    byId(app, 'add').click();
    await host.serve();
    expect(moodTexts(app)).toEqual(['小明今天很开心', '早上有点困']);
    expect(storedTexts(stored)).toEqual(['小明今天很开心', '早上有点困']);
    expect((byId(app, 'text') as HTMLInputElement).value).toBe('');

    byId(app, 'poem').click();
    await host.serve();
    const generate = host.calls.find((call) => call.method === 'model.generate')!;
    expect(CUSTOM_APP_SAMPLE.manifest.modelPurposes.map((purpose) => purpose.id)).toContain(generate.args[0].purpose);
    expect(generate.args[0].prompt).toContain('小明今天很开心');
    expect(byId(app, 'result').textContent).toBe('困意是清晨的薄雾');
    expect(byId(app, 'result').hasAttribute('hidden')).toBe(false);

    (app.root.querySelector('#list button') as HTMLElement).click();
    await host.serve();
    expect(moodTexts(app)).toEqual(['早上有点困']);
    expect(storedTexts(stored)).toEqual(['早上有点困']);
    expect(app.workerErrors).toEqual([]);

    // 重新打开：从存储里恢复
    const reopened = launch(CUSTOM_APP_SAMPLE.code);
    await fakeHost(reopened, { stored, profile: { value: { name: '小明', persona: '' } }, model: { error: 'no_api' } }).serve();
    expect(moodTexts(reopened)).toEqual(['早上有点困']);
    expect(byId(reopened, 'hello').textContent).toBe('你好，小明');
  });

  it('调模型失败时按短码给出提示，按钮恢复可点', async () => {
    const stored = new Map([['moods', JSON.stringify([{ text: '下雨了', time: 1 }])]]);
    const app = launch(CUSTOM_APP_SAMPLE.code);
    const host = fakeHost(app, { stored, profile: { error: 'denied' }, model: { error: 'limit_reached' } });
    await host.serve();
    byId(app, 'poem').click();
    await host.serve();
    expect(byId(app, 'result').textContent).toBe('今天的次数用完了。');
    expect(byId(app, 'poem').hasAttribute('disabled')).toBe(false);
  });
});
