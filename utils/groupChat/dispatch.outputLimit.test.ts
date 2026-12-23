// 群聊：模型输出话说到一半被输出上限截断时，标在这批发言的最后一条正文上。
// 导演模式一次请求生成多位的发言（标在整轮最后一条）；轮流模式每位一次请求（标在那位的最后一条）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dispatchMemberActions, type DispatchContext } from './dispatch';
import { DB } from '../db';

const ctx: DispatchContext = {
    groupId: 'g', memberIds: ['a', 'b'], characters: [{ id: 'a', name: '甲' }, { id: 'b', name: '乙' }] as any,
    emojis: [], categories: [], refresh: async () => {}, addToast: () => {}, userName: '用户',
};

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

const run = async (actions: Parameters<typeof dispatchMemberActions>[0], extra: Partial<DispatchContext>) => {
    vi.useFakeTimers();
    let nextId = 1;
    vi.spyOn(DB, 'saveMessage').mockImplementation(async () => nextId++ as any);
    const update = vi.spyOn(DB, 'updateMessageMetadata').mockResolvedValue(undefined as any);
    const pending = dispatchMemberActions(actions, { ...ctx, ...extra });
    await vi.runAllTimersAsync();
    await pending;
    return update;
};

describe('群聊：回复被截断的标记', () => {
    it('导演模式：多位成员的发言只在整轮最后一条正文上标', async () => {
        const update = await run([
            { charId: 'a', content: '甲说一句\n甲说第二句' },
            { charId: 'b', content: '乙说到一半' },
        ], { outputLimitTruncated: true });
        expect(update).toHaveBeenCalledTimes(1);
        expect(update.mock.calls[0][0]).toBe(3);
        expect(update.mock.calls[0][1]({ keep: 1 })).toEqual({ keep: 1, outputLimitTruncated: true });
    });

    it('轮流模式：这一位的最后一条正文上标', async () => {
        const update = await run([{ charId: 'b', content: '第一句\n第二句说到一半' }], { outputLimitTruncated: true });
        expect(update.mock.calls.map(([id]) => id)).toEqual([2]);
    });

    it('标记写不进去不打断这一轮，只记警告', async () => {
        vi.useFakeTimers();
        vi.spyOn(DB, 'saveMessage').mockImplementation(async () => 1 as any);
        vi.spyOn(DB, 'updateMessageMetadata').mockRejectedValue(new Error('磁盘已满'));
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const pending = dispatchMemberActions([{ charId: 'a', content: '说到一半' }], { ...ctx, outputLimitTruncated: true });
        await vi.runAllTimersAsync();
        await expect(pending).resolves.toBeUndefined();
        expect(warn).toHaveBeenCalledWith('[GroupChat] 「被截断」标记写入失败', expect.objectContaining({ error: expect.any(Error) }));
    });

    it('没被截断的不标', async () => {
        const update = await run([{ charId: 'a', content: '完整的一句' }], {});
        expect(update).not.toHaveBeenCalled();
    });

    it('两种模式都把这次输出是否被截断传给派发；话题盒与导演模式被截断时直接说原因', () => {
        const src = readFileSync(fileURLToPath(new URL('../../apps/GroupChat.tsx', import.meta.url)), 'utf8');
        expect(src.match(/outputLimitTruncated: isTruncatedCompletionAtOutputLimit\(data\)/g)).toHaveLength(1);
        // 轮询模式草稿和点名被截断的成员记下来，播放时标在 TA 最后一条上（timelineToActions）
        expect(src).toContain('if (truncated) truncatedIds.add(member.id);');
        expect(src).toContain('outputLimitTruncated: !!action.truncated');
        expect(src).toContain("isTruncatedCompletionAtOutputLimit(data) ? outputLimitIncompleteMessage() : '模型返回的内容格式有误。请重新生成。'");
        expect(src).toContain("isTruncatedCompletionAtOutputLimit(data) ? outputLimitIncompleteMessage(true) : '模型返回的内容格式有误。请重新整理。'");
        expect(src).toContain('temperature: 0.3, max_tokens: MIN_FIXED_OUTPUT_TOKENS');
        // 群消息经 MessageItem 画（docs/group-chat.md），小字和私聊同一处
        expect(src).toContain('<MessageItem');
        const item = readFileSync(fileURLToPath(new URL('../../components/chat/MessageItem.tsx', import.meta.url)), 'utf8');
        expect(item).toContain('m.metadata?.outputLimitTruncated === true && !selectionMode && <OutputLimitNote hint={outputLimitTruncatedHint()} />');
    });
});
