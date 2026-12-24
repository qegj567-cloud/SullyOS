import { describe, expect, it } from 'vitest';
import { APNS_RELAY_ORIGIN, buildApnsAlertContent, buildApnsRelayEndpoint, isApnsRelayEndpoint } from './amsgApnsPush';

const token = '0f'.repeat(32);
const bytes = (text: string) => new TextEncoder().encode(text).byteLength;
const content = (payload: unknown) => JSON.parse(buildApnsAlertContent(JSON.stringify(payload))!);

describe('转发点订阅地址', () => {
  it('苹果给的大写令牌转成小写拼进地址，且能被认出来', () => {
    const endpoint = buildApnsRelayEndpoint(` ${token.toUpperCase()} `);
    expect(endpoint).toBe(`${APNS_RELAY_ORIGIN}/apns/v1/${token}`);
    expect(isApnsRelayEndpoint(endpoint)).toBe(true);
  });

  it('自建转发点换了域名也认', () => {
    expect(isApnsRelayEndpoint(`https://relay.example.com/apns/v1/${token}`)).toBe(true);
  });

  it('格式不对的令牌不拼地址', () => {
    expect(() => buildApnsRelayEndpoint('xyz')).toThrow();
    expect(() => buildApnsRelayEndpoint('ab'.repeat(20))).toThrow();
  });

  it.each([
    `http://apns-relay.friedsully.com/apns/v1/${token}`,
    `https://apns-relay.friedsully.com/apns/v1/${token.toUpperCase()}`,
    `https://apns-relay.friedsully.com/apns/v1/${token}/`,
    `https://apns-relay.friedsully.com/apns/v1/${token}?a=1`,
    `https://apns-relay.friedsully.com/apns/v2/${token}`,
    'https://apns-relay.friedsully.com/apns/v1/abcd',
    'https://fcm.googleapis.com/fcm/send/abc',
    `fcm:${token}`,
    null,
  ])('不认 %s', (endpoint) => {
    expect(isApnsRelayEndpoint(endpoint)).toBe(false);
  });
});

describe('推送精简内容', () => {
  it('标题和正文按第三方推送同一套字段依次兜底', () => {
    expect(content({ notification: { title: 'T', body: 'B' }, title: 'x', contactName: 'y', message: 'z', charId: 'c1' }))
      .toEqual({ title: 'T', body: 'B', charId: 'c1' });
    expect(content({ title: 'T2', message: 'M' })).toEqual({ title: 'T2', body: 'M' });
    expect(content({ contactName: 'Sully', body: 'B2', metadata: { charId: 'c2' } })).toEqual({ title: 'Sully', body: 'B2', charId: 'c2' });
    expect(content({ metadata: { charName: '角色' } })).toEqual({ title: '角色', body: '有一条新消息' });
    expect(content({ message: '   ' })).toEqual({ title: '主动消息', body: '有一条新消息' });
  });

  it('不是 JSON 的负载当正文', () => {
    expect(JSON.parse(buildApnsAlertContent('纯文本')!)).toEqual({ title: '主动消息', body: '纯文本' });
  });

  it('点开后的去处单独一格，角色 ID 照旧用来取头像；两者相同或去处超长时不带', () => {
    expect(content({ message: 'a', charId: 'c1', metadata: { charId: 'app:date:c1' } })).toEqual({ title: '主动消息', body: 'a', charId: 'c1', target: 'app:date:c1' });
    expect(content({ message: 'a', charId: 'c1', metadata: { charId: 'c1' } })).not.toHaveProperty('target');
    expect(content({ message: 'a', charId: 'c1', metadata: { charId: `app:friend-feed:c1:${'p'.repeat(300)}` } })).toEqual({ title: '主动消息', body: 'a', charId: 'c1' });
  });

  it('静默类不发；只有 silent === true 才算静音，前台安静的那种照样响', () => {
    expect(buildApnsAlertContent(JSON.stringify({ notification: { show: 'never' } }))).toBeNull();
    expect(buildApnsAlertContent(JSON.stringify({ messageKind: 'reasoning' }))).toBeNull();
    expect(content({ message: 'a', notification: { silent: true } }).silent).toBe(true);
    expect(content({ message: 'a', notification: { silent: 'when-visible' } })).not.toHaveProperty('silent');
  });

  it('多字节正文在码点边界截断，转义后不超过 2000 字节', () => {
    // 4 字节的表情：截断点落在半个表情上的话，JSON 里会出现孤立代理项。
    const body = content({ message: `a${'😀'.repeat(1000)}` }).body as string;
    expect(body.endsWith('…')).toBe(true);
    expect(bytes(JSON.stringify(body)) - 2).toBeLessThanOrEqual(2000);
    expect(body.slice(0, -1)).toBe(`a${'😀'.repeat((body.length - 2) / 2)}`);
  });

  it('刚好 2000 字节不截断', () => {
    const message = '好'.repeat(666) + 'ab';
    expect(bytes(message)).toBe(2000);
    expect(content({ message }).body).toBe(message);
  });

  it('标题限 120 字节，超长的角色 ID 不带', () => {
    const result = content({ contactName: '名'.repeat(100), message: 'x', charId: 'c'.repeat(201) });
    expect(bytes(result.title)).toBeLessThanOrEqual(120);
    expect(result.title.endsWith('…')).toBe(true);
    expect(result).not.toHaveProperty('charId');
  });
});
