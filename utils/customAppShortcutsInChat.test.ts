// 自定义 App 的快捷方式在私聊里走完整条链：提示词注入 → 解析 → 落卡片 → 清洗 → 进上下文 → 重写。设计见 docs/custom-apps.md「供角色使用」。
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Message } from '../types';
import MessageItem from '../components/chat/MessageItem';
import AppShortcutCard from '../components/chat/AppShortcutCard';
import { applyAssistantPostProcessing, type PostProcessCtx } from './applyAssistantPostProcessing';
import { createReplyRun } from './chatReplyCancellation';
import { chatPreviewText } from './chatPreviewText';
import { ChatParser } from './chatParser';
import { ChatPrompts } from './chatPrompts';
import { buildChatRequestPayload, type BuildChatPayloadInput } from './chatRequestPayload';
import { buildChatRerollPrompt } from './chatRerollPrompt';
import { formatChatTextExport } from './chatTextExport';
import { acceptRevision, loadRevisionTurn, trailingModelReply } from './chatTurnRevision';
import { previewTurnRevision } from './chatTurnGeneration';
import { safeFetchJson } from './safeApi';
import * as installed from './customApps/installed';
import { CUSTOM_APP_STATUS_DATA_KEY, saveCustomAppShortcutCards } from './customApps/shortcuts';
import type { InstalledCustomApp } from './customApps/types';
import { DB } from './db';
import { normalizeMessageContent } from './messageFormat';
import { sanitizeForBubble, sanitizeForNotification, sanitizeIntoSegments } from './sanitize';
import { computeStreamPreviewBubbles } from './streamPreview';
import { parseCollaborationRichOutput } from '../features/collaboration/richOutput';

vi.mock('./safeApi', async importOriginal => ({ ...await importOriginal<typeof import('./safeApi')>(), safeFetchJson: vi.fn() }));

const APP_ID = 'com.example.mood';
const CHAR_ID = 'shortcut-char';
const TAG = `[[APP:${APP_ID}:log-mood|mood=开心|note=散步]]`;
const CONTEXT_TEXT = '[发起了应用「心情日记」的快捷方式「记录心情」，心情：开心；备注：散步]';
const DATA = { appId: APP_ID, shortcutId: 'log-mood', args: { mood: '开心', note: '散步' }, argLabels: { mood: '心情', note: '备注' }, appName: '心情日记', shortcutLabel: '记录心情' };
const app: InstalledCustomApp = {
    id: APP_ID, code: '', icon: '', source: 'reviewed', installedAt: 1, updatedAt: 1, disabled: false,
    manifest: {
        id: APP_ID, name: '心情日记', version: '1', author: '小明', description: '', api: 4, permissions: ['characters', 'status'], modelPurposes: [],
        shortcuts: [{ id: 'log-mood', label: '记录心情', description: '提到心情时记一条', scenes: ['chat.private'], params: [{ name: 'mood', label: '心情' }, { name: 'note', label: '备注' }] }],
    } as InstalledCustomApp['manifest'],
    grants: { characters: [CHAR_ID], shortcutCharacters: [CHAR_ID] },
};
const card = (patch: Partial<Message> = {}): Message => ({ id: 9, charId: CHAR_ID, role: 'assistant', type: 'app_shortcut_card', content: CONTEXT_TEXT, metadata: { appShortcut: DATA }, timestamp: 1, ...patch });
const char = { id: CHAR_ID, name: '阿一', systemPrompt: '', avatar: '' } as any;
const user = { name: '小明', bio: '', avatar: '' } as any;

beforeAll(async () => {
    await DB.saveCustomApp(app);
    await DB.putCustomAppData({ appId: APP_ID, key: CUSTOM_APP_STATUS_DATA_KEY, value: JSON.stringify({ all: '12 月 22 日已打卡', characters: {} }), size: 1, updatedAt: 1 });
    await installed.loadInstalledCustomApps();
});
afterEach(() => { vi.restoreAllMocks(); });

describe('提示词注入', () => {
    const input = (patch: Partial<BuildChatPayloadInput> = {}): BuildChatPayloadInput => ({
        scene: 'chat.private', char, userProfile: user, groups: [], emojis: [], categories: [], contextLimit: 20, recallEntryPoint: 'chat_app',
        historyMsgs: [{ id: 1, charId: CHAR_ID, role: 'user', type: 'text', content: '在吗', timestamp: Date.now() }] as Message[], ...patch,
    });
    const APP_PROMPT = { rules: '', scene: '' };

    it.each([false, true])('私聊带：清单在稳定段，状态在尾段且排在收尾提醒之前（即时对话=%s）', async timelyByWorker => {
        const { fullMessages, volatileTailIndex } = await buildChatRequestPayload(input({ timelyByWorker }));
        const stable = fullMessages[0].content as string, tail = fullMessages[volatileTailIndex].content as string;
        expect(stable).toContain(`[[APP:${APP_ID}:log-mood|mood=值|note=值]]`);
        expect(stable).not.toContain('已打卡');
        const { recencyTail } = await ChatPrompts.buildSystemPromptParts(char, user, [], [], [], []);
        expect(recencyTail).not.toBe('');
        expect(tail.indexOf('12 月 22 日已打卡')).toBeGreaterThan(-1);
        expect(tail.indexOf('12 月 22 日已打卡')).toBeLessThan(tail.indexOf(recencyTail.trim().slice(0, 20)));
    });

    it('没打开开关的角色不带', async () => {
        const { systemPrompt } = await buildChatRequestPayload(input({ char: { ...char, id: 'someone-else' } }));
        expect(systemPrompt).not.toMatch(/\[\[APP:|已打卡/);
    });

    // 每一项对应一个复用这个入口的调用方；它们的回复不解析快捷方式标签
    it.each([
        ['QQ 桥', { scene: 'chat.qqBridge' }],
        ['彼方', { scene: 'apps.vrFreeRoam', recallEntryPoint: 'vr_world' }],
        ['彼方剧院', { scene: 'apps.vrTheater' }],
        ['家园世界', { scene: 'apps.worldHome', recallEntryPoint: 'world_home' }],
        ['协同工作', { scene: 'chat.collaboration', recallEntryPoint: 'collaboration', appPrompt: APP_PROMPT }],
        ['3D 家园', { scene: 'offline.home3d', recallEntryPoint: 'home_3d', appPrompt: APP_PROMPT }],
        ['同行', { scene: 'offline.outing', recallEntryPoint: 'companion', appPrompt: APP_PROMPT }],
        ['桌宠', { scene: 'offline.desktopPet', appPrompt: APP_PROMPT }],
        ['哔哔', { scene: 'apps.friendFeed', appPrompt: APP_PROMPT }],
        ['私聊场景但自带输出规则', { appPrompt: APP_PROMPT }],
    ] as [string, Partial<BuildChatPayloadInput>][])('%s不带', async (_name, patch) => {
        const payload = await buildChatRequestPayload(input(patch));
        expect(JSON.stringify(payload.fullMessages) + payload.systemPrompt).not.toMatch(/\[\[APP:|已打卡/);
    });
});

describe('落卡片', () => {
    const run = async (reply: string, patch: Partial<PostProcessCtx> = {}) => {
        await DB.clearMessages(CHAR_ID);
        await applyAssistantPostProcessing(reply, {
            char, userProfile: user, emojis: [], contextMsgs: [], fullMessages: [], initialData: {}, historyMsgCount: 0, instantRender: true,
            xhsCaches: { xsecTokenCache: new Map(), noteTitleCache: new Map(), commentUserIdCache: new Map(), commentAuthorNameCache: new Map(), commentParentIdCache: new Map() },
            api: { baseUrl: 'http://localhost:0', headers: {}, effectiveApi: { baseUrl: 'http://localhost:0', apiKey: '', model: 'test' } },
            hooks: { setMessages: vi.fn(), addToast: vi.fn() },
            ...patch,
        });
        return (await DB.getRecentMessagesByCharId(CHAR_ID, 50)).map(({ type, content, metadata, role }) => ({ type, content, metadata, role }));
    };

    it('落一张算这个角色发的卡片，正文不留标签，带上继承的标记和这一轮的编号', async () => {
        const rows = await run(`记下了\n${TAG}\n晚点看`, { mcdInheritMeta: { source: 'x' }, replyRun: createReplyRun(CHAR_ID) });
        expect(rows).toEqual([
            { role: 'assistant', type: 'app_shortcut_card', content: CONTEXT_TEXT, metadata: { source: 'x', chatTurnId: expect.any(String), appShortcut: { ...DATA, callId: expect.any(String) } } },
            ...['记下了', '晚点看'].map(content => ({ role: 'assistant', type: 'text', content, metadata: { source: 'x', chatTurnId: rows[0].metadata!.chatTurnId } })),
        ]);
    });

    it('没收口的标签不落卡片，后面的话和别的动作照常', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const rows = await run(`好呀\n${TAG.slice(0, -2)}\n今天很开心\n[[ACTION:POKE]]\n晚安`);
        expect(rows.map(({ type, content }) => type === 'text' ? content : type)).toEqual(['interaction', '好呀', '今天很开心', '晚安']);
        expect(JSON.stringify(warn.mock.calls)).toContain('1 个写坏的快捷方式标签');
    });

    it('同一次发起写两遍只落一张，参数不同的各落一张', async () => {
        const rows = await run(`${TAG}\n${TAG}\n[[APP:${APP_ID}:log-mood|mood=困]]`);
        expect(rows.map(({ type, metadata }) => [type, metadata?.appShortcut.args.mood])).toEqual([['app_shortcut_card', '开心'], ['app_shortcut_card', '困']]);
    });

    it('回连的后几轮复述同一次发起不再落，新的照落，工具轮照常', async () => {
        vi.mocked(safeFetchJson).mockResolvedValueOnce({ choices: [{ message: { content: `想起来了\n${TAG}\n[[ACTION:POKE]]\n[[APP:${APP_ID}:log-mood|mood=困]]` } }] });
        const rows = await run(`我想想\n${TAG}\n[[ACTION:POKE]]\n[[RECALL: 2026-06]]`);
        expect(rows.map(({ type, content, metadata }) => metadata?.appShortcut?.args.mood ?? (type === 'text' ? content : type)))
            .toEqual(['interaction', '开心', '我想想', '困', '想起来了']);
    });

    it.each([
        ['没装的应用', `[[APP:com.example.none:x|k=PRIVATE]]`, '没有安装'],
        ['没登记的快捷方式', `[[APP:${APP_ID}:other|k=PRIVATE]]`, '没有登记'],
        ['写坏的标签', `[[APP:${APP_ID}|k=PRIVATE]]`, '写坏'],
        ['没收口的标签', `[[APP:${APP_ID}:log-mood|mood=PRIVATE`, '写坏'],
    ])('%s：不落卡片、不漏进气泡，日志有原因、没有参数的值', async (_name, tag, reason) => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        expect((await run(`好呀\n${tag}`)).map(({ type, content }) => [type, content])).toEqual([['text', '好呀']]);
        const logged = JSON.stringify(warn.mock.calls);
        expect(logged).toContain(reason);
        expect(logged).not.toContain('PRIVATE');
    });

    it('一轮最多落 4 张，分几次处理时合着算，重复的不占名额；丢掉的只记数量', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const saved: string[] = [], seen = new Set<string>();
        const send = (...moods: string[]) => saveCustomAppShortcutCards(
            { calls: moods.map(mood => ({ appId: APP_ID, shortcutId: 'log-mood', args: { mood } })), malformed: 0 },
            { scene: 'chat.private', characterId: CHAR_ID }, async card => saved.push(card.metadata.appShortcut.args.mood), seen);
        await send('一', '一', '二', '三');
        expect(warn).not.toHaveBeenCalled();
        await send('四', '一', '五', '六');
        expect(saved).toEqual(['一', '二', '三', '四']);
        expect(warn.mock.calls).toEqual([[expect.stringContaining('丢掉了 2 张')]]);
        expect(JSON.stringify(warn.mock.calls)).not.toMatch(/五|六/);
    });

    it('读不出已装列表时留日志、不落卡片；落库失败往外抛', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const cause = new Error('db down');
        vi.spyOn(installed, 'loadInstalledCustomApps').mockRejectedValueOnce(cause);
        const save = vi.fn(async () => { throw new Error('quota'); });
        const tags = { calls: [{ appId: APP_ID, shortcutId: 'log-mood', args: {} }], malformed: 0 };
        await saveCustomAppShortcutCards(tags, { scene: 'chat.private', characterId: CHAR_ID }, save);
        expect(save).not.toHaveBeenCalled();
        expect(warn.mock.calls[0]).toContain(cause);
        await expect(saveCustomAppShortcutCards(tags, { scene: 'chat.private', characterId: CHAR_ID }, save)).rejects.toThrow('quota');
    });
});

describe('清洗', () => {
    it.each([['标签', TAG], ['没收口的标签', TAG.slice(0, -2)], ['照抄历史的占位', CONTEXT_TEXT]])('%s不进气泡、通知和渲染', (_name, junk) => {
        const source = `好呀\n${junk}\n走吧`;
        for (const text of [sanitizeForBubble(source), ChatParser.sanitize(source, { keepCitations: true }), sanitizeForNotification(source)]) {
            expect(text.split(/\n+/)).toEqual(['好呀', '走吧']);
        }
        expect(sanitizeIntoSegments(source).flatMap(({ raw, sanitized }) => [raw, sanitized])).toEqual(['好呀', '好呀', '走吧', '走吧']);
        expect(render({ ...card(), type: 'text', content: source, metadata: undefined })).not.toMatch(/APP:|发起了应用/);
    });

    it.each([['写对的', TAG], ['没收口的', TAG.slice(0, -2)], ['值里夹了单个 ] 的', TAG.replace('散步]]', '[散步]了')]])('流式预览：%s标签不露参数，也不藏住后面几行', (_name, tag) => {
        expect(computeStreamPreviewBubbles(`好呀\n${tag}\n走吧\n晚安`)).toEqual(['好呀', '走吧', '晚安']);
        expect(computeStreamPreviewBubbles(`好呀\n${tag}`)).toEqual(['好呀']);
    });

    it('协同工作的回复里同样去掉', () => {
        expect(parseCollaborationRichOutput(`好呀\n${TAG}`).text).toBe('好呀');
        expect(parseCollaborationRichOutput(`好呀\n${TAG.slice(0, -2)}\n走吧[[QUOTE: 一起]]`).text).toBe('好呀\n走吧');
    });
});

describe('转成文字', () => {
    it('进私聊上下文是一行占位，不带聊天来源标签', () => {
        const { apiMessages } = ChatPrompts.buildMessageHistory([card()], 20, char, user, []);
        expect(apiMessages).toHaveLength(1);
        expect(apiMessages[0].role).toBe('assistant');
        expect(String(apiMessages[0].content).endsWith(CONTEXT_TEXT)).toBe(true);
        expect(apiMessages[0].content).not.toContain('[聊天]');
    });

    it('记忆整理、App 读私聊、桌面预览、导出、重新生成的旧稿都是同一行字', () => {
        expect(normalizeMessageContent(card(), '阿一', '小明')).toBe(CONTEXT_TEXT);
        expect(chatPreviewText(card())).toBe(CONTEXT_TEXT);
        expect(formatChatTextExport([card()])).toContain(`AI: ${CONTEXT_TEXT}`);
        expect(buildChatRerollPrompt([card()])).toContain(CONTEXT_TEXT);
    });
});

describe('属于模型的这一轮', () => {
    const seed = async () => {
        await DB.clearMessages(CHAR_ID);
        await DB.saveCharacter(char);
        await DB.saveUserProfile(user);
        const save = (message: Partial<Message>) => DB.saveMessage({ charId: CHAR_ID, role: 'assistant', type: 'text', content: '', ...message } as Message);
        const appShortcut = { type: 'app_shortcut_card' as const, content: CONTEXT_TEXT };
        await save({ role: 'user', content: '前一句' });
        await save({ ...appShortcut, metadata: { chatTurnId: 'old', appShortcut: DATA } });
        await save({ content: '前一轮', metadata: { chatTurnId: 'old' } });
        await save({ role: 'user', content: '今天好开心' });
        await save({ ...appShortcut, metadata: { chatTurnId: 'now', appShortcut: DATA } });
        await save({ content: '记下了', metadata: { chatTurnId: 'now' } });
    };
    const rows = async () => (await DB.getRecentMessagesByCharId(CHAR_ID, 50)).map(({ type, content }) => type === 'text' ? content : type);

    it('重新生成时和这一轮的正文一起删', async () => {
        await seed();
        expect(trailingModelReply(await DB.getRecentMessagesByCharId(CHAR_ID, 50)).map(({ type }) => type)).toEqual(['app_shortcut_card', 'text']);
    });

    it('本轮校准整轮重写：已经落下的卡片和生活记录卡片一样留着；新稿里的标签去掉、不执行', async () => {
        await seed();
        vi.mocked(safeFetchJson).mockResolvedValueOnce({ choices: [{ message: { content: `替你记好了\n${TAG}` }, finish_reason: 'stop' }] });
        const preview = await previewTurnRevision({ scene: 'chat.private', char, userProfile: user, groups: [], emojis: [], categories: [], apiConfig: { baseUrl: 'https://fixture.invalid/v1', model: 'm', apiKey: 'k' } },
            'reroll', '', new AbortController().signal);
        const { messages } = JSON.parse(String(vi.mocked(safeFetchJson).mock.calls.at(-1)![1].body));
        expect(messages[0].content).toContain(TAG.split('|')[0]);
        expect(messages.filter((m: { role: string; content: string }) => m.role === 'assistant' && m.content.includes('发起了应用'))).toHaveLength(2);
        expect(preview.bubbles.map(({ content }) => content)).toEqual(['替你记好了']);
        await acceptRevision(preview);
        expect(await rows()).toEqual(['前一句', 'app_shortcut_card', '前一轮', '今天好开心', 'app_shortcut_card', '替你记好了']);
    });

    it('只修格式时卡片留着', async () => {
        await seed();
        const originals = await loadRevisionTurn(CHAR_ID);
        expect(originals.map(({ content }) => content)).toEqual(['记下了']);
        await acceptRevision({ originals, mode: 'format', bubbles: [{ type: 'text', content: '记下了。' }] });
        expect(await rows()).toEqual(['前一句', 'app_shortcut_card', '前一轮', '今天好开心', 'app_shortcut_card', '记下了。']);
    });
});

function render(msg: Message, selectionMode = false): string {
    return renderToStaticMarkup(React.createElement(MessageItem, {
        msg, isFirstInGroup: true, isLastInGroup: true, activeTheme: { id: 't', name: 'T', user: {}, ai: {} } as any,
        charAvatar: '', charName: '阿一', userAvatar: '', onLongPress: vi.fn(), onReply: vi.fn(), selectionMode, isSelected: false, onToggleSelect: vi.fn(),
    }));
}

describe('卡片', () => {
    const button = (markup: string) => markup.slice(markup.indexOf('<button'), markup.indexOf('</button>'));
    const disabled = (markup: string) => button(markup).includes('disabled=""');
    const dimmed = (markup: string) => button(markup).includes('opacity-50');
    const withApps = (patch: Partial<InstalledCustomApp> | null, loaded = true) => {
        const [summary] = installed.getInstalledCustomAppsSnapshot().apps;
        vi.spyOn(installed, 'useInstalledCustomApps').mockReturnValue({ apps: patch && loaded ? [{ ...summary, ...patch } as installed.CustomAppSummary] : [], loaded });
    };

    it('画出应用、快捷方式、参数的显示名和值，内容只当纯文字', () => {
        withApps({ source: 'file' });
        const markup = render(card({ metadata: { appShortcut: { ...DATA, args: { mood: '<img src=x onerror=alert(1)>' } } } }));
        for (const text of ['记录心情', '心情日记', '未经审核', '>心情<', '&lt;img src=x', '打开心情日记']) expect(markup).toContain(text);
        expect(disabled(markup)).toBe(false);
    });

    it.each([['卸载了', null], ['停用了', { disabled: true }]])('%s：卡片照常显示，按钮不可用', (_name, patch) => {
        withApps(patch);
        const markup = render(card());
        expect(markup).toContain('记录心情');
        expect([disabled(markup), dimmed(markup)]).toEqual([true, true]);
    });

    it('列表还没读完时点不了，也不画成不可用的样子', () => {
        withApps({}, false);
        const markup = render(card());
        expect([disabled(markup), dimmed(markup)]).toEqual([true, false]);
    });

    it('白框会清掉按钮的底色和边框颜色：能不能点都有一圈描边，不可用时另外变淡', () => {
        withApps({});
        expect(button(render(card()))).toMatch(/ring-1 ring-current/);
        withApps(null);
        expect(button(render(card()))).toMatch(/ring-1 ring-current opacity-50/);
    });

    it('多选时点不了；数据形状坏了整条不画', () => {
        withApps({});
        expect(disabled(render(card()))).toBe(false);
        expect(disabled(render(card(), true))).toBe(true);
        expect(render(card({ metadata: {} }))).toBe('');
        expect(renderToStaticMarkup(React.createElement(AppShortcutCard, { data: null, messageId: 1, scene: 'chat.private', initiatorId: null }))).toBe('');
    });
});
