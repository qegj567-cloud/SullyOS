// 即时对话聊天图片外置 / 填回的回归守卫：云端到点填回去的消息必须和「图片内联上传」时
// 逐字节一致，用户写的字（包括长得像令牌的字）一个都不能被换掉。
import { describe, expect, it } from 'vitest';
import {
  CHAT_BLOB_MIN_BYTES,
  collectChatBlobKeys,
  externalizeChatBlobs,
  inlineChatBlobs,
} from './amsgChatBlobs';

const bigImage = (fill: string) => `data:image/png;base64,${fill.repeat(CHAT_BLOB_MIN_BYTES)}`;
const imageMessage = (role: string, url: string, text = '[User sent an image]') => ({
  role,
  content: [{ type: 'text', text }, { type: 'image_url', image_url: { url } }],
});

describe('amsgChatBlobs', () => {
  it('外置 → 填回：逐字节相等，入参不被改动', async () => {
    const messages = [
      { role: 'system', content: '设定' },
      imageMessage('user', bigImage('A')),
      // 别家方言：裸 base64 放在别的字段里，同样按长叶子处理
      { role: 'user', content: [{ type: 'input_image', source: { data: 'B'.repeat(CHAT_BLOB_MIN_BYTES) } }] },
    ];
    const snapshot = JSON.stringify(messages);
    const { messages: tokenized, blobs } = await externalizeChatBlobs(messages);
    expect(JSON.stringify(messages)).toBe(snapshot);
    expect(blobs.size).toBe(2);
    expect(JSON.stringify(tokenized)).not.toContain('AAAA');
    expect(JSON.stringify(tokenized)).toMatch(/amsgblob:[0-9a-f]{64}/);
    expect(collectChatBlobKeys(tokenized).sort()).toEqual([...blobs.keys()].sort());
    expect(JSON.stringify(inlineChatBlobs(tokenized, blobs))).toBe(snapshot);
  });

  it('text 分段里长得像令牌的字不被替换，也不算引用', async () => {
    const fakeToken = `amsgblob:${'a'.repeat(64)}`;
    const messages = [
      { role: 'user', content: [{ type: 'text', text: fakeToken }] },
      { role: 'user', content: fakeToken },
      // text 分段再长也不外置
      { role: 'user', content: [{ type: 'text', text: 'X'.repeat(CHAT_BLOB_MIN_BYTES * 2) }] },
    ];
    const { messages: tokenized, blobs } = await externalizeChatBlobs(messages);
    expect(blobs.size).toBe(0);
    expect(tokenized).toEqual(messages);
    expect(collectChatBlobKeys(messages)).toEqual([]);
    expect(inlineChatBlobs(messages, new Map())).toEqual(messages);
  });

  it('同一张图出现多次只产生一个 blob', async () => {
    const url = bigImage('C');
    const { messages: tokenized, blobs } = await externalizeChatBlobs([
      imageMessage('user', url, '第一次'),
      imageMessage('assistant', url, '又发了一次'),
    ]);
    expect(blobs.size).toBe(1);
    expect(collectChatBlobKeys(tokenized)).toHaveLength(1);
  });

  it('短叶子不外置', async () => {
    const messages = [imageMessage('user', 'data:image/png;base64,AAAA')];
    const { messages: tokenized, blobs } = await externalizeChatBlobs(messages);
    expect(blobs.size).toBe(0);
    expect(tokenized).toEqual(messages);
  });

  it('缺图时填回直接抛错，不把令牌发给模型', async () => {
    const { messages: tokenized } = await externalizeChatBlobs([imageMessage('user', bigImage('D'))]);
    expect(() => inlineChatBlobs(tokenized, new Map())).toThrow(/聊天图片缺失/);
  });
});
