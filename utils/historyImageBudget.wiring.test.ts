import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// 把聊天记录里的图片带进模型请求的入口，都要像私聊一样过 fitChatImagesToBudget。
// 漏一处，图多的角色就会把请求体撑到几十上百 MB，iOS 直接杀掉网页进程（表现为闪退回启动画面）。
const read = (file: string) => readFileSync(path.resolve(__dirname, '..', file), 'utf8');

describe('history images stay within the private-chat budget', () => {
  it.each([
    ['apps/CallApp.tsx', /return fitChatImagesToBudget\(\[\.\.\.apiMessages,/, 1],
    ['utils/avatarTouch.ts', /const apiMessages = await fitChatImagesToBudget\(ChatPrompts\.buildMessageHistory\(/g, 2],
    ['utils/companionStartup.ts', /const apiMessages = await fitChatImagesToBudget\(ChatPrompts\.buildMessageHistory\(/g, 1],
    ['utils/datePrompts.ts', /const conversation = await fitChatImagesToBudget\(\[\.\.\.historyMsgs,/, 1],
  ])('%s budgets its history images', (file, pattern, count) => {
    const source = read(file);
    expect(source.match(pattern)?.length ?? 0).toBe(count);
    // 每次 buildMessageHistory 的结果都要经过预算，不能有绕开的调用。
    expect(source.match(/ChatPrompts\.buildMessageHistory\(/g)?.length ?? 0)
      .toBeLessThanOrEqual(file === 'utils/datePrompts.ts' ? 2 : count);
  });

  it('names stickers in bounded batches instead of one request for the whole selection', () => {
    const source = read('components/chat/StickerNames.tsx');
    expect(source).toMatch(/const STICKER_NAMING_BATCH = \d+;/);
    expect(source).toContain('suggestStickerNames(rows, api, controller.signal)');
    expect(source).not.toContain('suggestStickerNames(remaining, api');
  });
});
