// 群聊译文与语音条：按成员注入格式、落库形态与私聊一致、进模型的历史、预览不漏标签、自动播放排队。
// 设计见 docs/group-chat.md「译文」「语音条」。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIConfig, CharacterProfile, Message, UserProfile } from '../../types';
import { DB } from '../db';
import { splitSARChatSurfaceBubbles } from '../applyAssistantPostProcessing';
import { cleanApiMessages } from '../promptMessageCleanup';
import { dispatchMemberActions, splitGroupTextChunks, type DispatchContext } from './dispatch';
import { buildDirectorOutputFormatPrompt, buildGroupHistoryBlock } from './prompts';
import { assembleGroupRequestMessages, groupTranslationConfig, isGroupVoiceActive } from './requestPipeline';
import { directorPreviewBubbles, roundRobinPreviewBubbles } from './streamPreview';
import { messageLogText } from './format';
import { GroupVoiceQueue, pickGroupAutoVoices, resolveGroupVoiceText } from './voice';

beforeEach(() => { localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

const enableBilingual = (charId: string, source = '日本語', target = '中文') => {
    localStorage.setItem(`chat_translate_enabled_${charId}`, 'true');
    localStorage.setItem(`chat_translate_source_lang_${charId}`, source);
    localStorage.setItem(`chat_translate_lang_${charId}`, target);
};

describe('谁要双语、谁能发语音', () => {
    it('群开关和成员私聊开关都开着才生效', () => {
        enableBilingual('a');
        expect(groupTranslationConfig({ translationEnabled: false }, 'a')).toBeUndefined();
        expect(groupTranslationConfig({}, 'a')).toBeUndefined();
        expect(groupTranslationConfig({ translationEnabled: true }, 'b')).toBeUndefined();
        expect(groupTranslationConfig({ translationEnabled: true }, 'a')).toMatchObject({ enabled: true, sourceLang: '日本語', targetLang: '中文' });
        expect(isGroupVoiceActive({ voiceEnabled: true }, { chatVoiceEnabled: true })).toBe(true);
        expect(isGroupVoiceActive({ voiceEnabled: true }, { chatVoiceEnabled: false })).toBe(false);
        expect(isGroupVoiceActive({}, { chatVoiceEnabled: true })).toBe(false);
    });
});

describe('导演模式按成员注入格式', () => {
    it('没有成员需要时不注入', () => {
        expect(buildDirectorOutputFormatPrompt([])).toBe('');
        expect(buildDirectorOutputFormatPrompt([{ name: '阿一' }])).toBe('');
    });

    it('只点名开着的成员，写明各自语种和标签', () => {
        const prompt = buildDirectorOutputFormatPrompt([
            { name: '阿一', translation: { sourceLang: '日本語', targetLang: '中文' } },
            { name: '阿二', voiceLang: 'en' },
            { name: '阿三', voiceLang: '' },
        ], '表演指南');
        expect(prompt).toContain('「阿一」：<原文> 写日本語，<译文> 写中文');
        expect(prompt).toContain('<翻译><原文>…</原文><译文>…</译文></翻译>');
        expect(prompt).toMatch(/「阿二」：<语音>[^\n]*<\/语音> 后面紧跟 <字幕>/);
        expect(prompt).toContain('「阿三」：<语音>要说的话</语音>');
        expect(prompt).toContain('表演指南');
        // 只要双语时不出语音段，反之亦然
        expect(buildDirectorOutputFormatPrompt([{ name: '阿一', translation: { sourceLang: 'English', targetLang: '中文' } }])).not.toContain('<语音>');
        expect(buildDirectorOutputFormatPrompt([{ name: '阿二', voiceLang: 'en' }])).not.toContain('<翻译>');
    });

    it('双语提醒贴在请求最后', () => {
        const messages = assembleGroupRequestMessages({
            members: [], user: { name: '用户' } as UserProfile, systemPrompt: 'S',
            history: { messages: [], text: '', attachedImages: [], attachedImagesNote: '' },
            volatileTail: 'T', rerollPrompt: 'R', finalReminders: ['[Reminder: X]'],
        });
        expect(messages.at(-1)).toEqual({ role: 'system', content: '[Reminder: X]' });
        expect(messages.at(-2)).toEqual({ role: 'user', content: 'R' });
        const plain = assembleGroupRequestMessages({
            members: [], user: { name: '用户' } as UserProfile, systemPrompt: 'S',
            history: { messages: [], text: '', attachedImages: [], attachedImagesNote: '' }, volatileTail: 'T',
        });
        expect(plain.at(-1)?.role).toBe('user');
    });
});

describe('落库形态与私聊一致', () => {
    const bilingualRaw = '<翻译>\n<原文>こんにちは！</原文>\n<译文>你好！</译文>\n</翻译>\n<翻译><原文>今日は何する？</原文><译文>今天做什么？</译文></翻译>';
    const voiceRaw = '<语音 emotion="happy">Wait...\n\nare you serious?</语音>\n<字幕>等等……\n\n你是认真的？</字幕>';

    it('双语一句一条 `原文\\n%%BILINGUAL%%\\n译文`，语音块整条一个气泡，和私聊拆法逐条相同', () => {
        expect(splitGroupTextChunks(bilingualRaw)).toEqual(splitSARChatSurfaceBubbles(bilingualRaw));
        expect(splitGroupTextChunks(bilingualRaw)).toEqual(['こんにちは！\n%%BILINGUAL%%\n你好！', '今日は何する？\n%%BILINGUAL%%\n今天做什么？']);
        expect(splitGroupTextChunks(voiceRaw)).toEqual(splitSARChatSurfaceBubbles(voiceRaw));
        expect(splitGroupTextChunks(voiceRaw)).toHaveLength(1);
    });

    it('掉格式照私聊容错：缺外层包裹补齐，配不成对的标签剥掉留正文', () => {
        expect(splitGroupTextChunks('<原文>Hi</原文><译文>嗨</译文>')).toEqual(['Hi\n%%BILINGUAL%%\n嗨']);
        expect(splitGroupTextChunks('<翻译>只有原文')).toEqual(['只有原文']);
        expect(splitGroupTextChunks('<语音>没闭合的语音')).toEqual(splitSARChatSurfaceBubbles('<语音>没闭合的语音'));
    });

    it('普通行照旧一行一个气泡、不清洗', () => {
        expect(splitGroupTextChunks('**真的吗**\n  哈哈  \n\n好')).toEqual(['**真的吗**', '哈哈', '好']);
    });

    it('dispatch 落库：成员各自的双语、语音、表情按私聊的形态存', async () => {
        const save = vi.spyOn(DB, 'saveMessage').mockResolvedValue(1 as any);
        const ctx: DispatchContext = {
            groupId: 'g', memberIds: ['a', 'b'], characters: [{ id: 'a', name: '阿一' }, { id: 'b', name: '阿二' }] as any,
            emojis: [{ name: '开心', url: 'https://example.com/h.png' }], categories: [],
            refresh: async () => {}, addToast: () => {}, userName: '用户', instant: true,
        };
        await dispatchMemberActions([
            { charId: 'a', content: `[[SEND_EMOJI: 开心]]\n${bilingualRaw}` },
            { charId: 'b', content: `先打字\n${voiceRaw}` },
        ], ctx);
        expect(save.mock.calls.map(([m]) => [m.charId, m.type, m.content])).toEqual([
            ['a', 'emoji', 'https://example.com/h.png'],
            ['a', 'text', 'こんにちは！\n%%BILINGUAL%%\n你好！'],
            ['a', 'text', '今日は何する？\n%%BILINGUAL%%\n今天做什么？'],
            ['b', 'text', '先打字'],
            ['b', 'text', splitSARChatSurfaceBubbles(voiceRaw)[0]],
        ]);
    });
});

describe('进模型的历史', () => {
    const chars = [{ id: 'a', name: '阿一' }, { id: 'b', name: '阿二' }] as CharacterProfile[];
    const msg = (id: number, charId: string, content: string, extra: Partial<Message> = {}): Message =>
        ({ id, charId, groupId: 'g', role: charId === 'user' ? 'user' : 'assistant', type: 'text', content, timestamp: 1_700_000_000_000 + id, ...extra } as Message);

    it('双语只取原文侧，语音照私聊带标签、带说话人；引用双语时引用头不带标记', () => {
        const history = buildGroupHistoryBlock([
            msg(1, 'a', 'こんにちは！\n%%BILINGUAL%%\n你好！'),
            msg(2, 'b', '<语音>Hey there</语音>\n<字幕>嘿</字幕>'),
            msg(3, 'user', '好呀', { replyTo: { id: 1, content: 'こんにちは！\n%%BILINGUAL%%\n你好！', name: '阿一' } }),
        ], chars, [], '用户', 3, { hideTimestamps: true });
        expect(history.messages).toEqual([
            { role: 'assistant', content: '阿一: こんにちは！' },
            { role: 'assistant', content: '阿二: <语音>Hey there</语音>\n<字幕>嘿</字幕>' },
            { role: 'user', content: '[用户 引用了 阿一 说的「こんにちは！」，并回复了 ↓]\n用户: 好呀' },
        ]);
        // 和私聊同一口径：私聊历史经 cleanApiMessages 后也只剩原文
        expect(cleanApiMessages([{ role: 'assistant', content: 'こんにちは！\n%%BILINGUAL%%\n你好！' }])[0].content).toBe('こんにちは！');
        expect(history.text).not.toContain('%%BILINGUAL%%');
    });

    it('成员时间线和话题盒素材里的双语也只取原文', () => {
        expect(messageLogText(msg(1, 'a', 'Hi\n%%BILINGUAL%%\n嗨'))).toBe('Hi');
        expect(messageLogText(msg(2, 'a', '普通一句'))).toBe('普通一句');
    });
});

describe('标签不漏进预览、不串到别的成员', () => {
    it('轮询模式：双语和语音块整段不预览，前后普通行照常', () => {
        const text = '先说一句\n<翻译><原文>Hi</原文><译文>嗨</译文></翻译>\n<语音>Hey</语音>\n<字幕>嘿</字幕>\n最后一句\n<翻译><原文>半截';
        expect(roundRobinPreviewBubbles(text, '阿一')).toEqual(['先说一句', '最后一句']);
    });

    it('导演模式：双语成员的标签不显示，也不落到别的成员身上', () => {
        const full = JSON.stringify([
            { charId: 'a', content: '<翻译><原文>Hi</原文><译文>嗨</译文></翻译>\n<语音>Hey</语音><字幕>嘿</字幕>' },
            { charId: 'b', content: '我说中文' },
        ]);
        expect(directorPreviewBubbles(full, ['a', 'b'])).toEqual([{ charId: 'b', text: '我说中文' }]);
    });
});

describe('语音合成与自动播放', () => {
    const api = { ttsProvider: 'minimax' } as APIConfig;

    it('合成文字照私聊：台词去标签，对照优先用字幕', () => {
        expect(resolveGroupVoiceText('<语音 emotion="sad">I miss you (sighs)</语音>\n<字幕>想你了</字幕>', api)).toMatchObject({
            originalText: '想你了', emotion: 'sad',
        });
        expect(resolveGroupVoiceText('没有语音', api)).toBeNull();
        expect(resolveGroupVoiceText('<语音>嗯</语音>', api)).toBeNull();
    });

    it('只挑这一轮新落、允许自动播放的成员的语音，按消息顺序', () => {
        const rows = [
            { id: 5, charId: 'a', role: 'assistant', type: 'text', content: '<语音>旧的一条</语音>' },
            { id: 6, charId: 'a', role: 'assistant', type: 'text', content: '<语音>第一条</语音>' },
            { id: 7, charId: 'b', role: 'assistant', type: 'text', content: '<语音>没开自动播放</语音>' },
            { id: 8, charId: 'a', role: 'assistant', type: 'text', content: '纯文字' },
            { id: 9, charId: 'a', role: 'assistant', type: 'text', content: '<语音>已经有音频</语音>' },
            { id: 10, charId: 'a', role: 'assistant', type: 'text', content: '<语音>第二条</语音>' },
        ] as Message[];
        expect(pickGroupAutoVoices(rows, 5, id => id === 'a', id => id === 9).map(m => m.id)).toEqual([6, 10]);
    });

    it('播放按入队顺序一条播完再播下一条；合成先后不影响顺序', async () => {
        const events: string[] = [];
        const finishers = new Map<number, () => void>();
        const queue = new GroupVoiceQueue((id) => {
            events.push(`start ${id}`);
            return new Promise<void>(resolve => finishers.set(id, () => { events.push(`end ${id}`); resolve(); }));
        });
        let readyFirst!: (url: string) => void;
        const first = new Promise<string | null>(resolve => { readyFirst = resolve; });
        queue.enqueue([{ id: 1, ready: first }, { id: 2, ready: Promise.resolve('u2') }, { id: 3, ready: Promise.resolve(null) }, { id: 4, ready: Promise.resolve('u4') }]);
        await new Promise(r => setTimeout(r, 0));
        expect(events).toEqual([]); // 第二条先合成好也要等第一条
        readyFirst('u1');
        await new Promise(r => setTimeout(r, 0));
        expect(events).toEqual(['start 1']);
        finishers.get(1)!();
        await new Promise(r => setTimeout(r, 0));
        expect(events).toEqual(['start 1', 'end 1', 'start 2']);
        finishers.get(2)!();
        await new Promise(r => setTimeout(r, 0));
        expect(events).toEqual(['start 1', 'end 1', 'start 2', 'end 2', 'start 4']); // 合成失败的第 3 条跳过
    });

    it('用户手点或离开时 cancel：正在等的放行，排着的都不播；之后的新一轮照常', async () => {
        const started: number[] = [];
        const queue = new GroupVoiceQueue(id => { started.push(id); return new Promise<void>(() => {}); }); // 播放永不结束，靠 cancel 放行
        queue.enqueue([{ id: 1, ready: Promise.resolve('u1') }, { id: 2, ready: Promise.resolve('u2') }]);
        await new Promise(r => setTimeout(r, 0));
        expect(started).toEqual([1]);
        queue.cancel();
        await new Promise(r => setTimeout(r, 0));
        expect(started).toEqual([1]);
        queue.enqueue([{ id: 3, ready: Promise.resolve('u3') }]);
        await new Promise(r => setTimeout(r, 0));
        expect(started).toEqual([1, 3]);
    });
});
