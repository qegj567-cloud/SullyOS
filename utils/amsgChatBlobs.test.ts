// 即时对话聊天图片外置 / 填回的回归守卫：云端到点填回去的消息必须和「图片内联上传」时
// 逐字节一致，用户写的字（包括长得像令牌的字）一个都不能被换掉。
import { describe, expect, it } from 'vitest';
import {
  CHAT_BLOB_MIN_BYTES,
  CHAT_BLOB_PART_BYTES,
  collectChatBlobKeys,
  externalizeChatBlobs,
  inlineChatBlobs,
  splitChatBlob,
} from './amsgChatBlobs';

const utf8Bytes = (text: string) => new TextEncoder().encode(text).length;
/** 内容各不相同的大串（同样的段会按哈希合并，测分段时要避开）。 */
const distinctFill = (bytes: number) => {
  const out: string[] = [];
  for (let i = 0; out.length * 8 < bytes; i += 1) out.push(i.toString(36).padStart(8, '0'));
  return out.join('').slice(0, bytes);
};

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

  it('超过分段大小的图切成几段：令牌按顺序带全部段哈希，填回逐字节一致', async () => {
    const url = `data:image/jpeg;base64,${distinctFill(Math.floor(CHAT_BLOB_PART_BYTES * 4.3))}`;
    const messages = [imageMessage('user', url), imageMessage('assistant', url, '同一张又发了一次')];
    const snapshot = JSON.stringify(messages);
    const { messages: tokenized, blobs } = await externalizeChatBlobs(messages);
    expect(blobs.size).toBe(5);
    for (const part of blobs.values()) expect(utf8Bytes(part)).toBeLessThanOrEqual(CHAT_BLOB_PART_BYTES);
    const token = (tokenized[0].content as any)[1].image_url.url as string;
    expect(token).toBe(`amsgblob:${[...blobs.keys()].join(',')}`);
    expect((tokenized[1].content as any)[1].image_url.url).toBe(token);
    expect(collectChatBlobKeys(tokenized)).toEqual([...blobs.keys()]);
    expect(JSON.stringify(inlineChatBlobs(tokenized, blobs))).toBe(snapshot);
  });

  it('缺任何一段都算整张缺失', async () => {
    const url = `data:image/jpeg;base64,${distinctFill(CHAT_BLOB_PART_BYTES * 2 + 100)}`;
    const { messages: tokenized, blobs } = await externalizeChatBlobs([imageMessage('user', url)]);
    expect(blobs.size).toBe(3);
    const [, middle] = [...blobs.keys()];
    const lookup = new Map(blobs);
    lookup.delete(middle);
    expect(() => inlineChatBlobs(tokenized, lookup)).toThrow(new RegExp(`聊天图片缺失：${middle}`));
  });

  it('分段不切开代理对，按 UTF-8 字节量，拼回与原串一致', () => {
    // 1 字节 + 一串 4 字节的表情：2 MiB 的边界正好落在某个表情中间，必须整个让给下一段
    const emoji = `x${'😀'.repeat(CHAT_BLOB_PART_BYTES / 4 + 10)}`;
    const parts = splitChatBlob(emoji);
    expect(parts).toHaveLength(2);
    expect(parts[0].length).toBe(1 + 2 * (CHAT_BLOB_PART_BYTES / 4 - 1));
    // 3 字节的汉字、孤立代理、ASCII 混排
    const mixed = `${'图'.repeat(CHAT_BLOB_PART_BYTES / 3)}\ud800ab${'😀'.repeat(1000)}${'z'.repeat(CHAT_BLOB_PART_BYTES)}`;
    for (const text of [emoji, mixed]) {
      const pieces = splitChatBlob(text);
      expect(pieces.join('')).toBe(text);
      for (const piece of pieces) expect(utf8Bytes(piece)).toBeLessThanOrEqual(CHAT_BLOB_PART_BYTES);
      // 切口要是落在代理对中间，下一段就会以低位代理开头
      for (let i = 1; i < pieces.length; i += 1) expect(/^[\udc00-\udfff]/.test(pieces[i])).toBe(false);
    }
    expect(splitChatBlob('短')).toEqual(['短']);
  });

  it('text 分段里长得像多段令牌的字同样不动', async () => {
    const fakeToken = `amsgblob:${'a'.repeat(64)},${'b'.repeat(64)}`;
    const messages = [{ role: 'user', content: [{ type: 'text', text: fakeToken }] }];
    expect(collectChatBlobKeys(messages)).toEqual([]);
    expect(inlineChatBlobs(messages, new Map())).toEqual(messages);
  });
});
