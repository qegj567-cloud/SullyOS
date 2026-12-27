// 填值、编码和预览。最要紧的一条：App 给什么值都换不掉主机、加不出请求头、退不出登记的路径，密钥不出现在预览里。
import { describe, expect, it } from 'vitest';
import { NETWORK_BODY_MAX_BYTES, NETWORK_HEADER_VALUE_MAX_LENGTH, NETWORK_VALUES_MAX_BYTES, NETWORK_VALUES_MAX_DEPTH } from './limits';
import { buildNetworkRequest, keepCustomAppSecrets, networkValueNames, previewNetworkRequest, readNetworkValues } from './network';
import type { CustomAppNetworkRequest } from './types';

const SECRET = 'top/secret&key';
const secrets = { 'key|api.example.com': SECRET };
const get = (url: string, headers?: Record<string, string>): CustomAppNetworkRequest => ({ id: 'ask', label: '查', method: 'GET', url, ...(headers ? { headers } : {}) });
const post = (body: CustomAppNetworkRequest['body'], headers?: Record<string, string>): CustomAppNetworkRequest => ({ id: 'ask', label: '存', method: 'POST', url: 'https://api.example.com/n', body, ...(headers ? { headers } : {}) });
/** 宿主实际走的顺序：核对 → 预览 → 拼请求。 */
const run = (request: CustomAppNetworkRequest, raw?: unknown) => {
  const values = readNetworkValues(request, raw);
  return { preview: previewNetworkRequest(request, values), call: buildNetworkRequest(request, values, secrets) };
};

describe('核对填值', () => {
  const request = get('https://api.example.com/{city}?q={q}');

  it('模板里的每个名字都要给，不能多给，要是一个对象', () => {
    expect(readNetworkValues(request, { city: 'a', q: 1 })).toEqual({ city: 'a', q: 1 });
    for (const bad of [undefined, null, 'x', [], {}, { city: 'a' }, { city: 'a', q: undefined }, { city: 'a', q: 1, extra: 1 }, { city: 'a', q: 10n }]) {
      expect(() => readNetworkValues(request, bad)).toThrow('invalid_argument');
    }
    const cyclic: Record<string, unknown> = { city: 'a' };
    cyclic.q = cyclic;
    expect(() => readNetworkValues(request, cyclic)).toThrow('invalid_argument');
    expect(readNetworkValues(get('https://api.example.com/'), undefined)).toEqual({});
  });

  it('名字和对象自带的属性同名时也要真的给', () => {
    expect(() => readNetworkValues(get('https://api.example.com/{constructor}'), {})).toThrow('invalid_argument');
  });

  it('整份填值超过上限不收', () => {
    expect(() => readNetworkValues(request, { city: 'a', q: 'x'.repeat(NETWORK_VALUES_MAX_BYTES) })).toThrow('invalid_argument');
  });

  it('只引用密钥的请求不算带填值', () => {
    expect(networkValueNames(get('https://api.example.com/?k={secret:key}'))).toEqual([]);
    expect(networkValueNames(post({ a: ['{x}', '{x}{y}'] }))).toEqual(['x', 'y']);
  });
});

describe('地址', () => {
  const request = get('https://api.example.com/v1/{city}/now?q={city}&k={secret:key}');

  it.each(['a/b', '?x=1', '#frag', '@evil.com', 'a/../../b', '..a', '\\evil', '//evil.com', 'https://evil.com/', '第一行\n第二行', ':80', '%2e%2e', '&k=other', ' '])('值里带 %j：主机、路径层数和参数个数都不变', (city) => {
    const url = new URL(run(request, { city }).call.url);
    expect(url.origin).toBe('https://api.example.com');
    expect(url.pathname.split('/')).toHaveLength(4);
    expect(url.pathname.endsWith('/now')).toBe(true);
    expect(url.hash).toBe('');
    expect([...url.searchParams]).toEqual([['q', city], ['k', SECRET]]);
    expect(decodeURIComponent(url.pathname.split('/')[2])).toBe(city);
  });

  it('整段填成 . 或 .. 会退出登记的路径，拒绝', () => {
    for (const city of ['.', '..']) expect(() => run(request, { city })).toThrow('invalid_argument');
    expect(() => run(get('https://api.example.com/a/.{x}/b'), { x: '.' })).toThrow('invalid_argument');
  });

  it('只收文字、数字和布尔；不成对的代理字符编码不了，也拒', () => {
    expect(new URL(run(request, { city: 12 }).call.url).pathname).toBe('/v1/12/now');
    expect(new URL(run(request, { city: false }).call.url).pathname).toBe('/v1/false/now');
    for (const city of [null, {}, ['a'], '\ud800']) expect(() => run(request, { city })).toThrow('invalid_argument');
  });

});

describe('请求头', () => {
  it('原样填；换行和超长的拒绝，注入不出另一个头', () => {
    const request = get('https://api.example.com/', { 'X-Name': 'hi {name}', Authorization: 'Bearer {secret:key}' });
    expect(run(request, { name: 'xiaoming' }).call.headers).toEqual({ 'X-Name': 'hi xiaoming', Authorization: `Bearer ${SECRET}` });
    // 请求头装不下中文：发之前就拒，不等用户点完允许
    for (const name of ['a\r\nX-Evil: 1', 'a\nb', 'a\rb', 'a\0b', '小明', 'x'.repeat(NETWORK_HEADER_VALUE_MAX_LENGTH), {}]) expect(() => run(request, { name }), String(name).slice(0, 10)).toThrow('invalid_argument');
  });
});

describe('请求体', () => {
  it('整个字符串就是占位时可以填任意 JSON 值，夹在文字中间的只收文字、数字和布尔', () => {
    const request = post({ all: '{data}', list: ['第{n}条', 1, null, true], key: '{secret:key}' });
    const data = { a: [1, '"}', null], b: { c: true } };
    expect(JSON.parse(run(request, { data, n: 3 }).call.body!)).toEqual({ all: data, list: ['第3条', 1, null, true], key: SECRET });
    expect(() => run(request, { data, n: {} })).toThrow('invalid_argument');
  });

  it('填的文字里再写占位，不会被当成模板再填一次', () => {
    expect(JSON.parse(run(post({ a: '{x}', b: '-{x}' }), { x: '{secret:key}' }).call.body!)).toEqual({ a: '{secret:key}', b: '-{secret:key}' });
  });

  it('没登记 Content-Type 就补上，登记了的不动；没有请求体不补', () => {
    expect(run(post({})).call.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(run(post({}, { 'content-type': 'application/vnd.api+json' })).call.headers).toEqual({ 'content-type': 'application/vnd.api+json' });
    expect(run(get('https://api.example.com/')).call).toEqual({ method: 'GET', url: 'https://api.example.com/', headers: {} });
  });

  it('填完超过上限不收', () => {
    const body = Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`k${i}`, '{x}']));
    const x = 'x'.repeat(NETWORK_VALUES_MAX_BYTES - 100);
    expect(5 * x.length).toBeGreaterThan(NETWORK_BODY_MAX_BYTES);
    expect(() => run(post(body), { x })).toThrow('invalid_argument');
  });
});

describe('预览', () => {
  it('显示填好值的整条请求，密钥不管在哪都盖住', () => {
    const request: CustomAppNetworkRequest = {
      id: 'ask', label: '存', method: 'POST', url: 'https://api.example.com/{a}?k={secret:key}', headers: { Authorization: 'Bearer {secret:key}' }, body: { t: '{a}', k: '{secret:key}' },
    };
    const { preview } = run(request, { a: '雾/晨' });
    expect(preview).toEqual({
      method: 'POST',
      url: `https://api.example.com/${encodeURIComponent('雾/晨')}?k=••••`,
      headers: [['Authorization', 'Bearer ••••'], ['Content-Type', 'application/json']],
      body: JSON.stringify({ t: '雾/晨', k: '••••' }, null, 2),
    });
    expect(JSON.stringify(preview)).not.toContain('secret&key');
  });

  it('看不见的字符露出来，不影响真正发出去的内容', () => {
    const hidden = `前${String.fromCodePoint(0x200b, 0x202e, 0xe0041)}后`;
    const { preview, call } = run(post({ t: '{x}' }), { x: hidden });
    expect(preview.body).toContain('前\\u200b\\u202e\\udb40\\udc41后');
    expect(JSON.parse(call.body!).t).toBe(hidden);
  });

  it('变体选择符和各种空白占位藏不住：一个字符能藏一个字节的那一类全部露出来，表情后面的 U+FE0F 照常显示', () => {
    const smuggled = `😀${String.fromCodePoint(0xfe01, 0xe0101, 0x034f, 0x3164, 0x2800, 0x115f)}`;
    const body = run(post({ t: '{x}' }), { x: smuggled }).preview.body!;
    expect(body).toContain('😀\\ufe01\\udb40\\udd01\\u034f\\u3164\\u2800\\u115f');
    expect(run(post({ t: '{x}' }), { x: '❤\uFE0F 好' }).preview.body).toContain('❤\uFE0F 好');
    expect(run(post({ t: '{x}' }), { x: 'a\uFE0F' }).preview.body).toContain('a\\ufe0f');
  });

  it('填值套得太深的拒绝：确认框按缩进排版，深嵌套能排出上亿个字符', () => {
    const nest = (depth: number): unknown => (depth ? [nest(depth - 1)] : 0);
    expect(() => run(post({ t: '{x}' }), { x: nest(NETWORK_VALUES_MAX_DEPTH - 2) })).not.toThrow();
    expect(() => run(post({ t: '{x}' }), { x: nest(NETWORK_VALUES_MAX_DEPTH) })).toThrow('invalid_argument');
  });

  it('路径最后一段填成 . 的也拒绝：浏览器会把它吃掉，发出去的和显示的不一样', () => {
    for (const x of ['.', '..']) expect(() => run(get('https://api.example.com/a/{x}'), { x })).toThrow('invalid_argument');
    expect(run(get('https://api.example.com/a/{x}'), { x: '.a' }).call.url).toBe('https://api.example.com/a/.a');
  });
});

describe('密钥和主机的绑定', () => {
  it('绑在别的主机上的值取不到，不发', () => {
    const request = get('https://api.example.com/?k={secret:key}');
    expect(() => buildNetworkRequest(request, {}, { 'key|evil.example.com': SECRET })).toThrow('internal_error');
    expect(() => buildNetworkRequest(request, {}, {})).toThrow('internal_error');
  });

  it('只留 id 和主机都对得上的，空着的位置也留；没登记密钥就没有这一份', () => {
    const list = [{ id: 'key', label: 'Key', host: 'api.example.com' }, { id: 'other', label: 'Key', host: 'b.example.com' }];
    expect(keepCustomAppSecrets({ 'key|api.example.com': 'a', 'other|old.example.com': 'b', 'gone|api.example.com': 'c', 'other|b.example.com': 7 }, list)).toEqual({ 'key|api.example.com': 'a' });
    expect(keepCustomAppSecrets({ 'key|api.example.com': '' }, list)).toEqual({ 'key|api.example.com': '' });
    expect(keepCustomAppSecrets('junk', list)).toEqual({});
    expect(keepCustomAppSecrets({ 'key|api.example.com': 'a' }, undefined)).toBeUndefined();
  });
});
