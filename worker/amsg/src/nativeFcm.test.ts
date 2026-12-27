import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildFcmMessage, buildThirdPartyPushRequest, createHybridPushTransport, fcmTokenFromEndpoint } from './nativeFcm';
import { buildApnsRelayEndpoint } from '../../../utils/amsgApnsPush';
import {
  buildThirdPartyPushEndpoint,
  normalizeThirdPartyPushConfig,
  parseThirdPartyPushEndpoint,
  THIRD_PARTY_PUSH_PROVIDERS,
} from '../../../utils/amsgThirdPartyPush';

describe('AMSG2 native FCM & third-party push transport', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('普通 Web Push endpoint 原样委托旧发送器（兼容 UnifiedPush / ntfy 的 RFC8291 端点）', async () => {
    const sendNotification = vi.fn().mockResolvedValue('web-ok');
    const transport = createHybridPushTransport({}, { sendNotification });
    const subscription = { endpoint: 'https://ntfy.sh/up123456/push', keys: { p256dh: 'a', auth: 'b' } };
    await expect(transport.sendNotification(subscription, '{"message":"hi"}')).resolves.toBe('web-ok');
    expect(sendNotification).toHaveBeenCalledWith(subscription, '{"message":"hi"}');
  });

  it('只有 fcm: endpoint 才识别为原生 token', () => {
    expect(fcmTokenFromEndpoint('fcm:abc:123')).toBe('abc:123');
    expect(fcmTokenFromEndpoint('https://push.example/sub')).toBeNull();
    expect(fcmTokenFromEndpoint('fcm:   ')).toBeNull();
  });

  it('正文只放 notification 一份，data 保留 AMSG2 路由字段', () => {
    const request = buildFcmMessage('token', JSON.stringify({
      messageId: 'm1', message: '你好', contactName: 'Sully',
      metadata: { charId: 'char-1', activeMsg2: true },
    }));
    expect(request.message.notification).toEqual({ title: 'Sully', body: '你好' });
    expect(request.message.data.amsgHasBody).toBe('1');
    const portable = JSON.parse(request.message.data.amsgPayload);
    expect(portable.message).toBeUndefined();
    expect(portable.metadata.charId).toBe('char-1');
  });

  it('第三方推送列表包含 WxPusher（推荐）、Bark、MeoW，且不向新用户展示 ntfy', () => {
    expect(THIRD_PARTY_PUSH_PROVIDERS.map(p => p.id)).toEqual(['wxpusher', 'bark', 'meow']);
    expect(THIRD_PARTY_PUSH_PROVIDERS[0].label).toContain('WxPusher（推荐）');
  });

  it('支持直接粘贴 Bark / MeoW 完整链接或 WxPusher SPT 构造并解析 endpoint', () => {
    const wxEndpoint = buildThirdPartyPushEndpoint({
      provider: 'wxpusher',
      token: 'https://wxpusher.zjiecode.com/api/send/message/SPT_abc12345',
    });
    expect(wxEndpoint).toBe('wxpusher:SPT_abc12345');
    expect(parseThirdPartyPushEndpoint(wxEndpoint)).toEqual({
      provider: 'wxpusher',
      token: 'SPT_abc12345',
      serverOrigin: 'https://wxpusher.zjiecode.com',
    });

    const barkNormalized = normalizeThirdPartyPushConfig({
      provider: 'bark',
      token: 'https://api.day.app/MyBarkKey123/测试内容',
    });
    expect(barkNormalized).toEqual({
      provider: 'bark',
      token: 'MyBarkKey123',
      serverOrigin: 'https://api.day.app',
    });
    const barkEndpoint = buildThirdPartyPushEndpoint({
      provider: 'bark',
      token: 'https://bark.selfhost.example/CustomKey99/',
    });
    expect(barkEndpoint).toBe('bark:https://bark.selfhost.example/CustomKey99');
    expect(parseThirdPartyPushEndpoint(barkEndpoint)).toEqual({
      provider: 'bark',
      token: 'CustomKey99',
      serverOrigin: 'https://bark.selfhost.example',
    });

    const meowEndpoint = buildThirdPartyPushEndpoint({
      provider: 'meow',
      token: 'harmony_user',
    });
    expect(meowEndpoint).toBe('meow:https://api.chuckfang.com/harmony_user');
    expect(parseThirdPartyPushEndpoint(meowEndpoint)).toEqual({
      provider: 'meow',
      token: 'harmony_user',
      serverOrigin: 'https://api.chuckfang.com',
    });
  });

  it('wxpusher: 端点通过极简推送 API 发送通知，并带上角色点击跳转链接', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ code: 1000, msg: '处理成功', success: true }), { status: 200 }),
    );
    const webPush = { sendNotification: vi.fn() };
    const transport = createHybridPushTransport({}, webPush);

    const res = await transport.sendNotification(
      { endpoint: 'wxpusher:SPT_test123456', clickUrl: 'https://sullyos.example.com/' },
      JSON.stringify({
        contactName: 'Sully',
        message: '早安，今天降温记得加衣服',
        metadata: { charId: 'char-sully' },
      }),
    );

    expect(res).toEqual({ ok: true, provider: 'wxpusher' });
    expect(webPush.sendNotification).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://wxpusher.zjiecode.com/api/send/message/simple-push');
    const body = JSON.parse(String(init?.body));
    expect(body).toEqual({
      spt: 'SPT_test123456',
      summary: 'Sully：早安，今天降温记得加衣服',
      content: 'Sully\n\n早安，今天降温记得加衣服',
      contentType: 1,
      url: 'https://sullyos.example.com/?openApp=chat&activeMsgCharId=char-sully',
    });
  });

  it('第三方推送的跳转网址带的是点开后的去处', async () => {
    const parsed = parseThirdPartyPushEndpoint('bark:https://api.day.app/DeviceKey888')!;
    const request = buildThirdPartyPushRequest(parsed, { clickUrl: 'https://sullyos.example.com/' }, JSON.stringify({
      messageKind: 'result', charId: 'c1', metadata: { charId: 'app:friend-feed:c1:p%3A1' }, notification: { title: '哔哔', body: '评论接话已完成' },
    }))!;
    expect(new URL(request.body.url).searchParams.get('activeMsgCharId')).toBe('app:friend-feed:c1:p%3A1');
    expect(request.body.group).toBe('amsg-c1');
  });

  it('bark: 端点通过 Bark push API 发送通知，并在有公开 http(s) 头像时附带 icon', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ code: 200, message: 'success' }), { status: 200 }),
    );
    const webPush = { sendNotification: vi.fn() };
    const transport = createHybridPushTransport({}, webPush);

    await transport.sendNotification(
      { endpoint: 'bark:https://api.day.app/DeviceKey888', clickUrl: 'https://sullyos.example.com' },
      JSON.stringify({
        contactName: 'Sully',
        message: '看到我头像了吗？',
        avatarUrl: 'https://cdn.example.com/sully.png',
        metadata: { charId: 'char-sully' },
      }),
    );

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://api.day.app/push');
    const body = JSON.parse(String(init?.body));
    expect(body).toEqual({
      device_key: 'DeviceKey888',
      title: 'Sully',
      body: '看到我头像了吗？',
      group: 'amsg-char-sully',
      icon: 'https://cdn.example.com/sully.png',
      url: 'https://sullyos.example.com/?openApp=chat&activeMsgCharId=char-sully',
    });
  });

  it('meow: 端点通过 MeoW API 发送通知', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ status: 200, message: 'ok' }), { status: 200 }),
    );
    const webPush = { sendNotification: vi.fn() };
    const transport = createHybridPushTransport({}, webPush);

    await transport.sendNotification(
      { endpoint: 'meow:https://api.chuckfang.com/harmony_nick' },
      JSON.stringify({
        contactName: 'Sully',
        message: '鸿蒙备用通知测试',
      }),
    );

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://api.chuckfang.com/harmony_nick');
    const body = JSON.parse(String(init?.body));
    expect(body).toEqual({
      title: 'Sully',
      msg: '鸿蒙备用通知测试',
    });
  });

  it('静默推送信封（show: never 或 reasoning/tool-request）不触发第三方 App 弹窗', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const webPush = { sendNotification: vi.fn() };
    const transport = createHybridPushTransport({}, webPush);

    const res = await transport.sendNotification(
      { endpoint: 'wxpusher:SPT_test123456' },
      JSON.stringify({
        messageKind: 'reasoning',
        notification: { show: 'never' },
      }),
    );

    expect(res).toEqual({ skipped: true, reason: 'silent-payload' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('iOS 原生推送转发点通道', () => {
  const token = 'ab'.repeat(32);
  const relay = { endpoint: buildApnsRelayEndpoint(token), keys: { p256dh: 'p', auth: 'a' } };
  const utf8Bytes = (text: string) => new TextEncoder().encode(text).byteLength;
  // RFC 8291 aes128gcm：86 字节头 + 1 字节填充分隔 + 16 字节认证标签。转发点超过 2900 字节的密文拒收。
  const AES128GCM_OVERHEAD = 103;

  it('转发点只收到精简内容，完整负载（含旁路数据和元数据）一个字都不发', async () => {
    const sendNotification = vi.fn().mockResolvedValue('relay-ok');
    const transport = createHybridPushTransport({}, { sendNotification });
    const raw = JSON.stringify({
      contactName: 'Sully', message: '在吗', notification: { silent: 'when-visible' },
      metadata: { charId: 'char-1', amsgEmotionUpdate: '{"secret":1}' },
    });
    await expect(transport.sendNotification(relay, raw)).resolves.toBe('relay-ok');
    const [subscription, sent] = sendNotification.mock.calls[0];
    expect(subscription).toBe(relay);
    expect(JSON.parse(sent)).toEqual({ title: 'Sully', body: '在吗', charId: 'char-1' });
    expect(sent).not.toContain('amsgEmotionUpdate');
  });

  it('静默类不发，回报跳过；明确静音的带 silent', async () => {
    const sendNotification = vi.fn().mockResolvedValue('relay-ok');
    const transport = createHybridPushTransport({}, { sendNotification });
    for (const raw of [{ notification: { show: 'never' } }, { notification: { show: false } }, { messageKind: 'tool-request', message: 'x' }]) {
      await expect(transport.sendNotification(relay, JSON.stringify(raw))).resolves.toEqual({ skipped: true, reason: 'silent-payload' });
    }
    expect(sendNotification).not.toHaveBeenCalled();
    await transport.sendNotification(relay, JSON.stringify({ message: '嘘', notification: { silent: true } }));
    expect(JSON.parse(sendNotification.mock.calls[0][1]).silent).toBe(true);
  });

  it('长正文截断后补省略号', async () => {
    const sendNotification = vi.fn().mockResolvedValue(undefined);
    const transport = createHybridPushTransport({}, { sendNotification });
    await transport.sendNotification(relay, JSON.stringify({ message: '好'.repeat(3000) }));
    const { body } = JSON.parse(sendNotification.mock.calls[0][1]);
    expect(body.endsWith('…')).toBe(true);
    expect(utf8Bytes(body)).toBeLessThanOrEqual(2000);
  });

  it('最坏情况（标题正文全是要转义的字符、角色 ID 和去处很长）加密后也不超过转发点的 2900 字节', async () => {
    const sendNotification = vi.fn().mockResolvedValue(undefined);
    const transport = createHybridPushTransport({}, { sendNotification });
    await transport.sendNotification(relay, JSON.stringify({
      notification: { title: '"\\\u0001'.repeat(500), body: '\u0001\n"'.repeat(5000), silent: true },
      charId: 'c'.repeat(200), metadata: { charId: 't'.repeat(300) },
    }));
    const content: string = sendNotification.mock.calls[0][1];
    expect(JSON.parse(content)).toMatchObject({ charId: 'c'.repeat(200), target: 't'.repeat(300) });
    expect(utf8Bytes(content) + AES128GCM_OVERHEAD).toBeLessThanOrEqual(2900);
  });

  it('不是转发点格式的 https 地址照旧按普通网页推送发完整负载', async () => {
    const sendNotification = vi.fn().mockResolvedValue('web-ok');
    const transport = createHybridPushTransport({}, { sendNotification });
    const raw = '{"message":"hi"}';
    for (const endpoint of [
      'https://fcm.googleapis.com/fcm/send/abc',
      `https://apns-relay.friedsully.com/apns/v1/${token.toUpperCase()}`,
      `https://apns-relay.friedsully.com/apns/v1/${token}?x=1`,
      'https://apns-relay.friedsully.com/apns/v1/abcd',
    ]) {
      await transport.sendNotification({ endpoint }, raw);
    }
    expect(sendNotification.mock.calls.map(([, sent]) => sent)).toEqual([raw, raw, raw, raw]);
  });
});
