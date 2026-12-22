// 运行库在 node 里跑：先备好 Worker 全局的替身（self、postMessage、addEventListener），再加载运行库，
// 然后像 App 那样操作 document，检查发给渲染器的消息。Remote DOM 的 polyfill 会改全局，vitest 按文件隔离。
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  MUTATION_TYPE_INSERT_CHILD,
  MUTATION_TYPE_UPDATE_PROPERTY,
  UPDATE_PROPERTY_TYPE_ATTRIBUTE,
  UPDATE_PROPERTY_TYPE_EVENT_LISTENER,
} from '@remote-dom/core';
import type { RendererToWorker } from './protocol';

type Sent = Record<string, any>;
const sent: Sent[] = [];
const globalListeners = new Map<string, Array<(event: unknown) => void>>();
let runtime: typeof import('./runtime');

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const deliver = (data: RendererToWorker) => globalListeners.get('message')!.forEach((listener) => listener({ data }));
const mutationRecords = () => sent.filter((message) => message.t === 'm').flatMap((message) => message.r as any[][]);
const ofType = (t: string) => sent.filter((message) => message.t === t);

beforeAll(async () => {
  Object.assign(globalThis, {
    self: globalThis,
    // 过一遍结构化克隆，确认每条消息都真的能经 postMessage 发出去。
    postMessage: (message: unknown) => sent.push(structuredClone(message) as Sent),
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      globalListeners.set(type, [...(globalListeners.get(type) ?? []), listener]);
    },
  });
  runtime = await import('./runtime');
});

beforeEach(() => {
  sent.length = 0;
});

describe('节点变化', () => {
  it('createElement + appendChild 产生插入记录', async () => {
    const div = document.createElement('div');
    div.textContent = 'hello';
    document.body.appendChild(div);
    await settle();
    const insert = mutationRecords().find((record) => record[0] === MUTATION_TYPE_INSERT_CHILD && record[1] === '~');
    expect(insert?.[2]).toMatchObject({ type: 1, element: 'div', children: [{ type: 3, data: 'hello' }] });
  });

  it('innerHTML 解析成节点', async () => {
    const box = document.createElement('div');
    document.body.appendChild(box);
    await settle();
    sent.length = 0;
    box.innerHTML = '<p class="note">hi <b>there</b></p>';
    await settle();
    const insert = mutationRecords().find((record) => record[0] === MUTATION_TYPE_INSERT_CHILD);
    expect(insert?.[2]).toMatchObject({
      element: 'p',
      attributes: { class: 'note' },
      children: [{ type: 3, data: 'hi ' }, { type: 1, element: 'b', children: [{ type: 3, data: 'there' }] }],
    });
  });

  it('往已挂上的元素里写漏了结束标签的 innerHTML，发给渲染器的和先离线拼好再插入的一样', async () => {
    const html = '<ul>' + '<li>x'.repeat(50) + '</ul>';
    const offline = document.createElement('div');
    offline.innerHTML = html;
    document.body.appendChild(offline);
    await settle();
    const offlineRecords = mutationRecords();
    sent.length = 0;

    const live = document.createElement('div');
    document.body.appendChild(live);
    await settle();
    sent.length = 0;
    live.innerHTML = html;
    await settle();
    const records = mutationRecords();
    // 离线那条插入的是外层 div，这里插入的是 ul 本身。
    expect(offlineRecords).toHaveLength(1);
    expect(records).toHaveLength(1);
    expect(records[0][2]).toEqual(expect.objectContaining({ element: 'ul' }));
    expect(records[0][2].children).toHaveLength(50);
    expect(records[0][2].children.map((li: any) => li.children.length)).toEqual(offlineRecords[0][2].children[0].children.map((li: any) => li.children.length));
  });

  it('el.style.color 落到 style 属性上', async () => {
    const div = document.createElement('div');
    document.body.appendChild(div);
    div.style.color = 'red';
    await settle();
    const update = mutationRecords().find((record) => record[0] === MUTATION_TYPE_UPDATE_PROPERTY && record[2] === 'style');
    expect(update?.[3]).toBe('color: red');
    expect(update?.[4]).toBe(UPDATE_PROPERTY_TYPE_ATTRIBUTE);
  });

  it('style 里带分号的值读写都不会被拆坏', () => {
    const div = document.createElement('div');
    div.style.color = 'red';
    div.style.backgroundImage = 'url(data:image/png;base64,AAAA)';
    div.style.fontSize = '12px';
    expect(div.style.backgroundImage).toBe('url(data:image/png;base64,AAAA)');
    expect(div.style.color).toBe('red');
    div.style.removeProperty('color');
    expect(div.getAttribute('style')).toBe('background-image: url(data:image/png;base64,AAAA); font-size: 12px');
  });
});

describe('style 声明拆分', () => {
  it('普通声明', () => {
    expect(runtime.parseStyleDeclarations('color: red; font-size:12px;')).toEqual([['color', 'red'], ['font-size', '12px']]);
  });

  it('括号里的分号和冒号不算分隔符', () => {
    expect(runtime.parseStyleDeclarations('background: url(data:image/png;base64,AA==) no-repeat; color: blue')).toEqual([
      ['background', 'url(data:image/png;base64,AA==) no-repeat'],
      ['color', 'blue'],
    ]);
  });

  it('引号里的分号和冒号不算分隔符，转义的引号不结束字符串', () => {
    expect(runtime.parseStyleDeclarations(`font-family: "a;b:c", 'it\\'s;'; --x: ";"`)).toEqual([
      ['font-family', `"a;b:c", 'it\\'s;'`],
      ['--x', '";"'],
    ]);
  });

  it('空声明和缺冒号的片段被忽略', () => {
    expect(runtime.parseStyleDeclarations(';; color: red ;; nonsense ; :x')).toEqual([['color', 'red']]);
  });
});

describe('逗号分隔的选择器', () => {
  const build = () => {
    const box = document.createElement('div');
    box.innerHTML = '<ul><li class="a"><button>x</button></li><li class="b"><span>y</span></li><li class="a b">z</li></ul>';
    return box;
  };

  it('querySelectorAll 按文档顺序合并，不重复', () => {
    const items = build().querySelectorAll('.b, .a');
    expect(Array.from(items, (li) => li.className)).toEqual(['a', 'b', 'a b']);
    expect(items.item(0)?.className).toBe('a');
  });

  it('querySelector、matches、closest 都认逗号', () => {
    const box = build();
    expect(box.querySelector('span, button')?.localName).toBe('button');
    const button = box.querySelector('button')!;
    expect(button.matches('span, button')).toBe(true);
    expect(button.closest('ul, li')?.localName).toBe('li');
    expect(button.closest('section, ul')?.localName).toBe('ul');
  });

  it('document 和片段上也能用', () => {
    const fragment = document.createDocumentFragment();
    fragment.append(build());
    expect(fragment.querySelectorAll('span, button')).toHaveLength(2);
    document.body.append(fragment);
    expect(document.querySelectorAll('span, button').length).toBeGreaterThanOrEqual(2);
  });

  it('引号和括号里的逗号不拆', () => {
    expect(runtime.splitSelectorList('[title="a,b"], li:not(.a), p')).toEqual(['[title="a,b"]', ' li:not(.a)', ' p']);
  });

  it('任何一段写错都照样抛错', () => {
    const box = build();
    expect(() => box.querySelectorAll('.a, li:first-child')).toThrow();
    expect(() => box.querySelector('li,')).toThrow();
  });
});

describe('表单控件与事件', () => {
  it('写 value 发出带 seq 的属性消息；宿主事件触发监听，写回时带上这个 seq', async () => {
    const input = document.createElement('input');
    document.body.appendChild(input);
    const seen: string[] = [];
    input.addEventListener('input', (event) => {
      const value = (event.target as HTMLInputElement).value;
      seen.push(value);
      input.value = value.toUpperCase();
    });
    input.value = 'x';
    await settle();

    const id = mutationRecords().find((record) => record[0] === MUTATION_TYPE_INSERT_CHILD)![2].id as string;
    expect(mutationRecords()).toContainEqual([MUTATION_TYPE_UPDATE_PROPERTY, id, 'input', true, UPDATE_PROPERTY_TYPE_EVENT_LISTENER]);
    expect(ofType('p')).toEqual([{ t: 'p', id, name: 'value', value: 'x', seq: 0 }]);
    // 节点的插入记录先于它的属性消息发出。
    expect(sent.findIndex((message) => message.t === 'm')).toBeLessThan(sent.findIndex((message) => message.t === 'p'));

    sent.length = 0;
    deliver({ t: 'ev', id, type: 'input', detail: { value: 'abc' }, seq: 7 });
    expect(seen).toEqual(['abc']);
    expect(ofType('p')).toEqual([{ t: 'p', id, name: 'value', value: 'ABC', seq: 7 }]);
    expect(input.value).toBe('ABC');
  });

  it('目标已被删掉的事件也记下序号，之后写回带的是它', async () => {
    const input = document.createElement('input');
    document.body.appendChild(input);
    await settle();
    sent.length = 0;
    deliver({ t: 'ev', id: 'gone', type: 'input', detail: { value: 'x' }, seq: 42 });
    input.value = '小明';
    expect(ofType('p')).toEqual([expect.objectContaining({ value: '小明', seq: 42 })]);
  });

  it('el.onclick 和 click()', () => {
    const button = document.createElement('button');
    let clicks = 0;
    button.onclick = () => clicks++;
    button.click();
    button.onclick = null;
    button.click();
    expect(clicks).toBe(1);
    expect('onclick' in button).toBe(true);
  });
});

describe('sully.storage', () => {
  it('发出 call，收到 ret 后 resolve', async () => {
    const result = sully.storage.get('k');
    const call = ofType('call')[0];
    expect(call).toMatchObject({ t: 'call', method: 'storage.get', args: ['k'] });
    deliver({ t: 'ret', n: call.n, ok: true, value: { a: 1 } });
    await expect(result).resolves.toEqual({ a: 1 });
  });

  it('ret 失败时以 Error reject', async () => {
    const result = sully.storage.set('k', 'v');
    const call = ofType('call')[0];
    expect(call).toMatchObject({ method: 'storage.set', args: ['k', 'v'] });
    deliver({ t: 'ret', n: call.n, ok: false, error: 'quota exceeded' });
    await expect(result).rejects.toThrow(new Error('quota exceeded'));
  });

  it('sully 是冻结的', () => {
    expect(Object.isFrozen(sully)).toBe(true);
    expect(Object.isFrozen(sully.storage)).toBe(true);
  });
});

describe('sully.model.generate 的流式结果', () => {
  it('不带 onText 时和以前一样只发一个参数', () => {
    void sully.model.generate({ purpose: 'ask', prompt: 'hi' }).catch(() => {});
    void sully.model.generate({ purpose: 'ask', prompt: 'hi' }, {}).catch(() => {});
    expect(ofType('call').map((call) => call.args)).toEqual([[{ purpose: 'ask', prompt: 'hi' }], [{ purpose: 'ask', prompt: 'hi' }]]);
  });

  it('带 onText 时标成流式；对得上编号的片段交给回调，对不上的、返回之后的丢掉，回调抛错不影响结果', async () => {
    const pieces: string[] = [];
    const result = sully.model.generate({ purpose: 'ask', prompt: 'hi' }, {
      onText(delta: string) {
        pieces.push(delta);
        if (delta === '炸') throw new Error('App 的回调出错了');
      },
    });
    const call = ofType('call')[0];
    expect(call.args).toEqual([{ purpose: 'ask', prompt: 'hi' }, { stream: true }]);

    deliver({ t: 'part', n: call.n, value: '小明' });
    deliver({ t: 'part', n: call.n + 1000, value: '别人的' });
    deliver({ t: 'part', n: call.n, value: 42 });
    deliver({ t: 'part', n: call.n, value: '炸' });
    deliver({ t: 'part', n: call.n, value: '你好' });
    deliver({ t: 'ret', n: call.n, ok: true, value: { text: '小明炸你好' } });
    deliver({ t: 'part', n: call.n, value: '迟到的' });
    await expect(result).resolves.toEqual({ text: '小明炸你好' });
    expect(pieces).toEqual(['小明', '炸', '你好']);
    expect(ofType('log').some((message) => message.level === 'error' && message.text.includes('App 的回调出错了'))).toBe(true);
  });
});

describe('sully.network.request', () => {
  it('请求 id 和填的值原样发出；没给填值就只发 id', () => {
    void sully.network.request('ping');
    void sully.network.request('send', { to: '小明' });
    expect(ofType('call').map((call) => [call.method, call.args])).toEqual([['network.request', ['ping']], ['network.request', ['send', { to: '小明' }]]]);
  });
});

describe('sully.launch 与 sully.navigate.chat', () => {
  it('按名单里的 method 发出', () => {
    void sully.launch();
    void sully.navigate.chat('c1');
    expect(ofType('call').map((call) => [call.method, call.args])).toEqual([['launch', []], ['navigate.chat', ['c1']]]);
  });
});

describe('心跳与日志', () => {
  it('ping 立刻回 pong', () => {
    deliver({ t: 'ping', n: 42 });
    expect(sent).toEqual([{ t: 'pong', n: 42 }]);
  });

  it('console.log 变成日志消息，整条截断到 2000 字', () => {
    console.log('a', { b: 1 }, 2);
    console.warn('x'.repeat(3000));
    expect(sent[0]).toEqual({ t: 'log', level: 'log', text: 'a {"b":1} 2' });
    expect(sent[1]).toMatchObject({ t: 'log', level: 'warn' });
    expect(sent[1].text).toHaveLength(2000);
  });

  it('未捕获的错误记成 error 日志', () => {
    globalListeners.get('error')![0]({ error: new Error('boom'), message: 'boom', preventDefault() {} });
    expect(sent[0]).toMatchObject({ t: 'log', level: 'error' });
    expect(sent[0].text).toContain('boom');
  });
});

declare const sully: {
  storage: {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<unknown>;
  };
  model: { generate(request: unknown, options?: { onText?: (delta: string) => void }): Promise<unknown> };
  launch(): Promise<unknown>;
  network: { request(id: string, values?: unknown): Promise<unknown> };
  navigate: { chat(characterId: string): Promise<unknown> };
};
