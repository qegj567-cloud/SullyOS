// 私聊：回复话说到一半被输出上限截断时，这一轮最后一条正文气泡带 metadata.outputLimitTruncated，
// 前面的气泡不带；中间工具轮被截断不标；标记不进上下文、记忆提取文本和复制内容。
// 见 docs/api-call-log.md「达到输出上限、回复被截断」。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

vi.mock('./instantTraceLog', () => ({ appendInstantTraceEntry: vi.fn() }));

import * as agenticTools from './agenticTools';
import { applyAssistantPostProcessing, type PostProcessCtx } from './applyAssistantPostProcessing';
import { DB } from './db';
import { formatMessageWithTime } from './messageFormat';
import { ChatPrompts } from './chatPrompts';
import type { Message } from '../types';

const makeCtx = (charId: string, initialData: any): PostProcessCtx => ({
    char: { id: charId, name: '测试角色', xhsEnabled: true } as any,
    userProfile: { name: '用户' } as any,
    emojis: [],
    realtimeConfig: { xhsMcpConfig: { enabled: true, serverUrl: 'https://xhs-lite.test' } } as any,
    contextMsgs: [],
    fullMessages: [{ role: 'user', content: '说说看' }],
    initialData,
    historyMsgCount: 1,
    xhsCaches: {
        xsecTokenCache: new Map(), noteTitleCache: new Map(), commentUserIdCache: new Map(),
        commentAuthorNameCache: new Map(), commentParentIdCache: new Map(),
    },
    api: { baseUrl: 'https://llm.test/v1', headers: {}, effectiveApi: { baseUrl: 'https://llm.test/v1', apiKey: '', model: 'test' } },
    hooks: { setMessages: vi.fn(), addToast: vi.fn() },
    instantRender: true,
    markOutputLimitTruncation: true,
});

const response = (content: string, finish_reason: string) => ({ choices: [{ finish_reason, message: { role: 'assistant', content } }] });

const assistantTexts = async (charId: string) =>
    (await DB.getRecentMessagesByCharId(charId, 50)).filter(m => m.role === 'assistant' && m.type === 'text');

/** 回连轮的模型回复按顺序给出。 */
const replyQueue = (...replies: Array<[string, string]>) => vi.spyOn(globalThis, 'fetch' as any).mockImplementation((async () => {
    const [content, finish] = replies.shift() ?? ['', 'stop'];
    return {
        ok: true, status: 200,
        headers: { get: (k: string) => (k.toLowerCase() === 'content-type' ? 'application/json' : null) },
        text: async () => JSON.stringify(response(content, finish)),
    };
}) as any);

afterEach(() => vi.restoreAllMocks());

describe('私聊：回复被截断的标记', () => {
    it('一轮切成多条气泡：只有最后一条正文带标记', async () => {
        const charId = `truncated-${Math.random()}`;
        const raw = '第一句话\n第二句话\n第三句说到一半';
        await applyAssistantPostProcessing(raw, makeCtx(charId, response(raw, 'length')));
        const texts = await assistantTexts(charId);
        expect(texts.map(m => m.content)).toEqual(['第一句话', '第二句话', '第三句说到一半']);
        expect(texts.map(m => m.metadata?.outputLimitTruncated === true)).toEqual([false, false, true]);
    });

    it('标记写不进去不打断这一轮：回复照常存好，只记警告', async () => {
        const charId = `mark-fails-${Math.random()}`;
        vi.spyOn(DB, 'updateMessageMetadata').mockRejectedValueOnce(new Error('磁盘已满'));
        const error = vi.spyOn(console, 'error');
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        await applyAssistantPostProcessing('第一句\n说到一半', makeCtx(charId, response('第一句\n说到一半', 'length')));
        expect((await assistantTexts(charId)).map(m => m.content)).toEqual(['第一句', '说到一半']);
        expect(warn).toHaveBeenCalledWith('[Chat] 「被截断」标记写入失败', expect.objectContaining({ error: expect.any(Error) }));
        expect(error).not.toHaveBeenCalled();
    });

    it('正常结束、或调用方没要求标记的，都不标', async () => {
        const stopped = `stopped-${Math.random()}`;
        await applyAssistantPostProcessing('完整的一句。', makeCtx(stopped, response('完整的一句。', 'stop')));
        expect((await assistantTexts(stopped)).some(m => m.metadata?.outputLimitTruncated)).toBe(false);

        const optOut = `opt-out-${Math.random()}`;
        await applyAssistantPostProcessing('说到一半', { ...makeCtx(optOut, response('说到一半', 'length')), markOutputLimitTruncation: false });
        expect((await assistantTexts(optOut)).some(m => m.metadata?.outputLimitTruncated)).toBe(false);
    });

    it('中间工具轮被截断不标；最后一轮正常结束', async () => {
        vi.spyOn(agenticTools, 'runXhsDetail').mockResolvedValue({ ok: true, noteId: 'n1', detailText: '标题：猫', commentsUnavailable: false } as any);
        replyQueue(['看完了，挺可爱的。', 'stop']);
        const charId = `tool-round-${Math.random()}`;
        const raw = '我先看看[[XHS_DETAIL: n1]]';
        await applyAssistantPostProcessing(raw, makeCtx(charId, response(raw, 'length')));
        const texts = await assistantTexts(charId);
        expect(texts.map(m => m.content)).toEqual(['我先看看', '看完了，挺可爱的。']);
        expect(texts.some(m => m.metadata?.outputLimitTruncated)).toBe(false);
    });

    it('最后一轮回连被截断：标在那一轮最后一条上，前一轮不标', async () => {
        vi.spyOn(agenticTools, 'runXhsDetail').mockResolvedValue({ ok: true, noteId: 'n1', detailText: '标题：猫', commentsUnavailable: false } as any);
        replyQueue(['看完了\n这只猫说到一半', 'length']);
        const charId = `last-round-${Math.random()}`;
        const raw = '我先看看[[XHS_DETAIL: n1]]';
        await applyAssistantPostProcessing(raw, makeCtx(charId, response(raw, 'stop')));
        const texts = await assistantTexts(charId);
        expect(texts.map(m => [m.content, m.metadata?.outputLimitTruncated === true])).toEqual([
            ['我先看看', false], ['看完了', false], ['这只猫说到一半', true],
        ]);
    });
});

describe('云端回放：调用方已知被截断', () => {
    const cloudCtx = (charId: string, outputLimitTruncated: boolean): PostProcessCtx => ({
        ...makeCtx(charId, null),
        markOutputLimitTruncation: undefined,
        skipSecondPassLLM: true,
        outputLimitTruncated,
    });

    it('没有原始响应时按调用方给的结论标，只标这一轮最后一条正文', async () => {
        const charId = `cloud-${Math.random()}`;
        await applyAssistantPostProcessing('第一句\n第二句说到一半', cloudCtx(charId, true));
        const texts = await assistantTexts(charId);
        expect(texts.map(m => [m.content, m.metadata?.outputLimitTruncated === true])).toEqual([
            ['第一句', false], ['第二句说到一半', true],
        ]);
    });

    it('调用方没说截断就不标', async () => {
        const charId = `cloud-ok-${Math.random()}`;
        await applyAssistantPostProcessing('第一句\n第二句', cloudCtx(charId, false));
        expect((await assistantTexts(charId)).some(m => m.metadata?.outputLimitTruncated)).toBe(false);
    });

    it('推送落库接线：只认最后一条 push 上的 amsgOutputLimitTruncated，且不随 metadata 摊到每条气泡', () => {
        const runtime = readFileSync(fileURLToPath(new URL('./activeMsgRuntime.ts', import.meta.url)), 'utf8');
        expect(runtime).toContain('outputLimitTruncated: isLastChunk(message) && (message.metadata as any)?.amsgOutputLimitTruncated === true');
        expect(runtime).toContain('delete next.amsgOutputLimitTruncated;');
    });
});

describe('标记不是正文', () => {
    const base: Message = { id: 7, charId: 'c', role: 'assistant', type: 'text', content: '说到一半', timestamp: Date.UTC(2026, 0, 1, 12) };
    const flagged: Message = { ...base, metadata: { outputLimitTruncated: true } };

    it('记忆提取用的文本只看 content', () => {
        const fmt = (ts: number) => String(ts);
        expect(formatMessageWithTime(flagged, '角色', '用户', fmt)).toBe(formatMessageWithTime(base, '角色', '用户', fmt));
    });

    it('发给模型的历史只看 content', () => {
        const char = { id: 'c', name: '角色' } as any;
        const user = { name: '用户' } as any;
        const build = (m: Message) => JSON.stringify(ChatPrompts.buildMessageHistory([m], 10, char, user, []).apiMessages);
        expect(build(flagged)).toBe(build(base));
        expect(build(flagged)).not.toContain('max_tokens');
    });

    it('复制只复制 content；气泡下的小字读 metadata、不改正文', () => {
        const chat = readFileSync(fileURLToPath(new URL('../apps/Chat.tsx', import.meta.url)), 'utf8');
        expect(chat).toContain('navigator.clipboard.writeText(selectedMessage.content)');
        const item = readFileSync(fileURLToPath(new URL('../components/chat/MessageItem.tsx', import.meta.url)), 'utf8');
        expect(item).toContain('m.metadata?.outputLimitTruncated === true && !selectionMode && <OutputLimitNote');
        // memo 判等要看这个字段，否则标记写进库后气泡不刷新
        expect(item).toContain('prev.msg.metadata?.outputLimitTruncated === next.msg.metadata?.outputLimitTruncated');
    });

    it('私聊本地回复接线：后处理要求标记', () => {
        const hook = readFileSync(fileURLToPath(new URL('../hooks/useChatAI.ts', import.meta.url)), 'utf8');
        const call = hook.slice(hook.indexOf('applyAssistantPostProcessing(sarReply.canonical'), hook.indexOf('replyRun.markCompleted();'));
        expect(call).toContain('markOutputLimitTruncation: true');
    });
});
