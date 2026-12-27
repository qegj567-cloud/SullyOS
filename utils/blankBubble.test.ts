// 画出来没有字的行不落库、不画空壳；普通括注和用户自己发的内容不被当成语气标记删掉。
// 见 docs/chat-message-visibility.md「没有字的气泡」。
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./instantTraceLog', () => ({ appendInstantTraceEntry: vi.fn() }));

import MessageItem from '../components/chat/MessageItem';
import { renderContent } from '../components/chat/renderChatText';
import { applyAssistantPostProcessing, type PostProcessCtx } from './applyAssistantPostProcessing';
import { DB } from './db';
import { splitGroupTextChunks } from './groupChat/dispatch';
import { cleanBubbleText, hasVisibleBubbleText, hasVisibleCharacter, isBlankReply, sanitizeIntoSegments } from './sanitize';
import { computeStreamPreviewBubbles } from './streamPreview';
import type { Message } from '../types';

const BLANK = [
    '*(sighs)*', '*[gentle laugh]*', '* [sigh]', '**(sighs)**', '(sighs)', '(softly laughs)', '[pause]', '[very excited]',
    '>', '> *', '> (sighs)', '> *(sighs)*', '`[pause]`', '`(sighs)`', '* *', '***', '#', '# (sighs)', '*(exhales softly)*', '(sighs in relief)', '(stifles a laugh)', '(bitter laugh)', '\u200b', '*\u200b*',
];
const KEPT = [
    '用的是 Word (Microsoft Office) 哦', '(Microsoft)', '[Nomad]', '(mad)', '(sad but true)', '(not happy)', '(a little tired)',
    '哈哈[doge]', '[重要] 明天开会', '（叹气）', '*(叹气)*', '(don\'t make me laugh)', '(trying not to laugh)', '(lunch break)', '*_*', '>_<', '^_^', '……', '。', '+1', '`*`', '👍', '👨‍👩‍👧',
];

const theme = { id: 't', name: 'T', type: 'preset', user: { textColor: '#fff', backgroundColor: '#8b5cf6' }, ai: { textColor: '#111', backgroundColor: '#fff' } };
const render = (msg: Partial<Message>, extra: Record<string, unknown> = {}) => renderToStaticMarkup(React.createElement(MessageItem, {
    msg: { id: 1, charId: 'c1', role: 'assistant', type: 'text', timestamp: 1, ...msg },
    isFirstInGroup: true, isLastInGroup: true, activeTheme: theme, charAvatar: 'x', charName: 'c', userAvatar: 'x',
    onLongPress: vi.fn(), onReply: vi.fn(), selectionMode: false, isSelected: false, onToggleSelect: vi.fn(), ...extra,
} as any));
const textOf = (markup: string) => markup.replace(/<[^>]+>/g, '').replace(/&gt;/g, '>').replace(/&lt;/g, '<');

const makeCtx = (charId: string, content: string): PostProcessCtx => ({
    char: { id: charId, name: '角色', showThinkingChain: true } as any,
    userProfile: { name: '用户' } as any, emojis: [], realtimeConfig: {} as any,
    contextMsgs: [{ id: 7, charId, role: 'user', type: 'text', content: '在吗', timestamp: 1 }] as any,
    fullMessages: [{ role: 'user', content: '在吗' }],
    initialData: { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content, reasoning_content: '心里话' } }] },
    historyMsgCount: 1,
    xhsCaches: { xsecTokenCache: new Map(), noteTitleCache: new Map(), commentUserIdCache: new Map(), commentAuthorNameCache: new Map(), commentParentIdCache: new Map() },
    api: { baseUrl: 'https://llm.test/v1', headers: {}, effectiveApi: { baseUrl: 'https://llm.test/v1', apiKey: '', model: 'test' } },
    hooks: { setMessages: vi.fn(), addToast: vi.fn() },
    instantRender: true,
});
const reply = async (content: string) => {
    const charId = `blank-${Math.random()}`;
    await applyAssistantPostProcessing(content, makeCtx(charId, content));
    return (await DB.getRecentMessagesByCharId(charId, 50)).filter(m => m.role === 'assistant');
};

afterEach(() => vi.restoreAllMocks());

describe('判空规则', () => {
    it.each(BLANK)('%j 没有字：旧消息不画气泡，流式预览和群聊也不要', line => {
        expect(hasVisibleBubbleText(line)).toBe(false);
        expect(render({ content: line })).toBe('');
        expect(computeStreamPreviewBubbles(`${line}\n正文`)).toEqual(['正文']);
        expect(splitGroupTextChunks(`${line}\n正文`)).toEqual(['正文']);
    });

    it.each(KEPT)('%j 有字：原样保留', line => {
        expect(cleanBubbleText(line)).toBe(line);
        expect(hasVisibleBubbleText(line)).toBe(true);
        expect(render({ content: line })).toContain('sully-bubble-ai');
    });

    it('判成有字的，排版后确实画得出字', () => {
        for (const line of [...BLANK, ...KEPT]) {
            const drawn = textOf(renderToStaticMarkup(React.createElement(React.Fragment, null, renderContent(cleanBubbleText(line)))));
            if (hasVisibleBubbleText(line)) expect(hasVisibleCharacter(drawn), line).toBe(true);
        }
    });
});

describe('气泡显示', () => {
    it.each(['*', '>', '---', '(laughs)', '(mad)', '[pause]'])('用户自己发的 %j 显示原文', line => {
        const markup = render({ role: 'user', content: line });
        expect(markup).toContain('sully-bubble-user');
        expect(textOf(markup)).toContain(line);
    });

    it('旧空行上挂着心象时只画心象卡', () => {
        const markup = render({ content: '*(sighs)*', metadata: { thinkingChain: '心里话' } });
        expect(markup).toContain('心里话');
        expect(markup).not.toContain('sully-bubble-ai');
    });

    it('双语原文没有字时显示译文，两侧都没有才不画；带语音条的照常画', () => {
        const markup = render({ content: '*(sighs)*\n%%BILINGUAL%%\n唉……' }, { translationEnabled: true });
        expect(textOf(markup)).toContain('唉……');
        expect(textOf(markup)).not.toContain('翻译');
        expect(render({ content: '*(sighs)*\n%%BILINGUAL%%\n*(sighs)*' }, { translationEnabled: true })).toBe('');
        expect(render({ content: '<语音>(sighs) 好吧</语音>' })).toContain('sully-voice-bar');
    });
});

describe('私聊落库', () => {
    it('空行不存，心象和引用顺延到下一条', async () => {
        const saved = await reply('[[QUOTE: 在吗]]\n*(sighs)*\n在的\n>\n怎么了');
        expect(saved.map(m => m.content)).toEqual(['在的', '怎么了']);
        expect(saved[0].metadata?.thinkingChain).toBe('心里话');
        expect(saved[0].replyTo?.id).toBe(7);
    });

    it('双语原文没有字时只存译文，整轮只有这一组也不会消失', async () => {
        const saved = await reply('<翻译><原文>*(sighs)*</原文><译文>唉……</译文></翻译>');
        expect(saved.map(m => m.content)).toEqual(['唉……']);
        expect(saved[0].metadata?.thinkingChain).toBe('心里话');
        expect(splitGroupTextChunks('<翻译><原文>*(sighs)*</原文><译文>唉……</译文></翻译>')).toEqual(['唉……']);
    });

    it.each(['*(sighs)*', '>', '<翻译><原文>(sighs)</原文><译文>(sighs)</译文></翻译>'])('整轮画不出字（%j）时补一句', async raw => {
        const saved = await reply(raw);
        expect(saved.map(m => m.content)).toEqual(['嗯...']);
        expect(saved[0].metadata?.thinkingChain).toBe('心里话');
    });

    it('工具轮里已经说过话的不补', async () => {
        const charId = `blank-${Math.random()}`;
        await applyAssistantPostProcessing('*(sighs)*', { ...makeCtx(charId, '*(sighs)*'), leadInShown: true });
        expect((await DB.getRecentMessagesByCharId(charId, 50)).filter(m => m.role === 'assistant')).toEqual([]);
    });
});

describe('云端分段', () => {
    it('空行不发横幅，引用留给下一段，语音块和正常翻译照发', () => {
        expect(sanitizeIntoSegments('[[QUOTE: 在吗]]\n*(sighs)*\n在的').map(s => s.raw)).toEqual(['[[QUOTE: 在吗]]\n在的']);
        expect(sanitizeIntoSegments('<语音>(sighs)</语音>')).toHaveLength(1);
        expect(sanitizeIntoSegments('<翻译><原文>*(sighs)*</原文><译文>唉……</译文></翻译>').map(s => s.sanitized)).toEqual(['唉……']);
        expect(sanitizeIntoSegments('# (sighs)')).toEqual([]);
    });

    it('认得出整轮画不出字，带时间戳、角色名前缀的也算', () => {
        for (const text of ['*(sighs)*\n[pause]', '>', '[2026-12-22 10:00] *(sighs)*', '（上午10:00）*(sighs)*', '-\n*(sighs)*', 'Sully: *(sighs)*']) expect(isBlankReply(text), text).toBe(true);
        for (const text of ['', '[[拥抱]]', '[[SEND_EMOJI: 抱抱]]\n(sighs)', '(sighs) 好吧', '<语音>(sighs)</语音>']) expect(isBlankReply(text), text).toBe(false);
    });
});
