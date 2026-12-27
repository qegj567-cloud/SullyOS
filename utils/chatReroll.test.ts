// @vitest-environment jsdom
// 重新生成：旧回复等新回复完整落库才换下来；停止、断网、没配 API 都留着，也不进模型上下文。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { useChatAI } from '../hooks/useChatAI';
import { KeepAlive } from './keepAlive';
import { DB } from './db';
import { ActiveMsgClient } from './activeMsgClient';
import { ActiveMsgStore } from './activeMsgStore';
import { flushInboxToChat } from './activeMsgRuntime';
import * as instant from './amsgInstantChat';
import * as stateSync from './amsgStateSync';
import * as payloads from './chatRequestPayload';
import * as api from './safeApi';
import { loadCharacterContextMessages } from './chatContextRange';
import { getReplacedReplyIds } from './chatReplyReplacement';
import { publishReplyDisplay, stopReplyRuns } from './chatReplyCancellation';
import { trailingModelReply } from './chatTurnRevision';
import type { CharacterProfile, Message } from '../types';

vi.mock('../context/MusicContext', () => ({ loadMusicPlaybackSnapshot: () => null, loadMusicHooks: () => null }));
vi.mock('./keepAlive', () => ({ KeepAlive: { start: vi.fn(async () => {}), stop: vi.fn() } }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let hook: ReturnType<typeof useChatAI>;
let root: ReturnType<typeof createRoot>;
let char: CharacterProfile;
let baseUrl: string;
let n = 0;
const showError = vi.fn();

function Probe() {
    hook = useChatAI({
        worldbookScene: 'chat.private', char, userProfile: { name: '小明' } as any,
        apiConfig: { baseUrl, apiKey: 'k', model: 'm' }, groups: [], emojis: [], categories: [], realtimeConfig: {} as any,
        addToast: vi.fn(), showError, setMessages: vi.fn(), updateCharacter: vi.fn(), updateUserProfile: vi.fn(),
    });
    return null;
}

const all = () => DB.getRecentMessagesByCharId(char.id, 50);
const contents = async () => (await all()).map(message => message.content);
const save = (role: Message['role'], content: string) => DB.saveMessage({ charId: char.id, role, type: 'text', content });

/** 与 Chat.tsx 的 handleReroll 同一种调用。 */
async function reroll() {
    const messages = (await all()).filter(message => !getReplacedReplyIds(char.id).includes(message.id));
    const kept = messages.indexOf(trailingModelReply(messages)[0]);
    await hook.triggerAI(messages.slice(0, kept), undefined, {
        skipEmotionInjection: true, rerollPrompt: '重写', replaces: messages.slice(kept).map(message => message.id),
    });
}

let build: any;
beforeEach(async () => {
    localStorage.clear();
    baseUrl = 'https://example.test/v1';
    char = { id: 'reroll-' + n++, name: '甲' } as CharacterProfile;
    await DB.saveCharacter(char);
    await save('user', '在吗');
    await save('assistant', '旧一');
    await save('assistant', '旧二');
    vi.mocked(KeepAlive.start).mockResolvedValue(undefined);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(instant, 'resolveInstantChatReadiness').mockResolvedValue({ ready: false, reason: 'disabled' });
    build = vi.spyOn(payloads, 'buildChatRequestPayload').mockResolvedValue({
        systemPrompt: '', cleanedApiMessages: [], fullMessages: [{ role: 'user', content: '在吗' }],
        flags: { promptBuildSkipped: true }, volatileTailIndex: -1,
    } as any);
    root = createRoot(document.createElement('div'));
    await act(async () => { root.render(createElement(Probe)); });
});
afterEach(() => { act(() => root.unmount()); vi.restoreAllMocks(); });

describe('本机生成', () => {
    it('新回复落库后才换下旧回复，请求里不带旧的', async () => {
        vi.spyOn(api, 'safeFetchJson').mockImplementation(async () => {
            expect(await contents()).toEqual(['在吗', '旧一', '旧二']);
            expect((await loadCharacterContextMessages(char)).map(message => message.content)).toEqual(['在吗']);
            await save('user', '等待期间的新消息');
            return { choices: [{ message: { content: '新一\n新二' } }] };
        });
        await act(async () => { await reroll(); });
        expect(build.mock.calls[0][0].historyMsgs.map((message: Message) => message.content)).toEqual(['在吗']);
        expect(await contents()).toEqual(['在吗', '等待期间的新消息', '新一', '新二']);
    });

    it('断网后旧回复还在，仍可再次重新生成，成功后失败说明一起换掉', async () => {
        const post = vi.spyOn(api, 'safeFetchJson').mockRejectedValueOnce(new TypeError('Failed to fetch'));
        await act(async () => { await reroll(); });
        expect((await contents()).slice(0, 3)).toEqual(['在吗', '旧一', '旧二']);
        expect(getReplacedReplyIds(char.id)).toEqual([]);
        expect((await loadCharacterContextMessages(char)).map(message => message.content)).toContain('旧二');
        expect(trailingModelReply(await all()).map(message => message.content)).toEqual(['旧一', '旧二']);
        post.mockResolvedValue({ choices: [{ message: { content: '新的' } }] });
        await act(async () => { await reroll(); });
        expect(await contents()).toEqual(['在吗', '新的']);
    });

    it('等回复期间改过角色资料：云端快照按最新的那份打脏', async () => {
        const dirty = vi.spyOn(stateSync, 'markAmsgStateDirty').mockImplementation(() => {});
        let reply!: (value: any) => void;
        vi.spyOn(api, 'safeFetchJson').mockImplementation(() => new Promise(resolve => { reply = resolve; }));
        let running!: Promise<void>;
        await act(async () => { running = reroll(); await vi.waitFor(() => expect(reply).toBeDefined()); });
        char = { ...char, systemPrompt: '新的人设' };
        await act(async () => { root.render(createElement(Probe)); });
        await act(async () => { reply({ choices: [{ message: { content: '新的' } }] }); await running; });
        expect(dirty.mock.calls.at(-1)![0].char.systemPrompt).toBe('新的人设');
    });

    it('没配 API 时什么都不动', async () => {
        baseUrl = '';
        await act(async () => { root.render(createElement(Probe)); });
        await act(async () => { await reroll(); });
        expect(await contents()).toEqual(['在吗', '旧一', '旧二']);
        expect(getReplacedReplyIds(char.id)).toEqual([]);
    });

    it('新回复上屏到一半时停止，半截丢弃、旧回复留下', async () => {
        vi.spyOn(api, 'safeFetchJson').mockResolvedValue({ choices: [{ message: { content: '新一\n新二\n新三' } }] });
        const realSave = DB.saveMessage;
        vi.spyOn(DB, 'saveMessage').mockImplementation(async message => {
            const id = await realSave(message);
            if (message.content === '新一') setTimeout(() => {
                publishReplyDisplay(char.id, [id], []);
                stopReplyRuns(char.id);
            }, 0);
            return id;
        });
        await act(async () => { await reroll(); });
        expect(await contents()).toEqual(['在吗', '旧一', '旧二']);
        expect(getReplacedReplyIds(char.id)).toEqual([]);
    });

    it('旧回复删不掉时新旧两份都在', async () => {
        vi.spyOn(api, 'safeFetchJson').mockResolvedValue({ choices: [{ message: { content: '新的' } }] });
        vi.spyOn(DB, 'deleteMessages').mockRejectedValue(new Error('存储已满'));
        await act(async () => { await reroll(); });
        expect(await contents()).toEqual(['在吗', '旧一', '旧二', '新的']);
        expect(getReplacedReplyIds(char.id)).toEqual([]);
        expect(console.error).toHaveBeenCalledWith(expect.stringContaining('旧回复没有换下来'), expect.objectContaining({ error: expect.any(Error) }));
    });
});

describe('即时对话（云端生成）', () => {
    const uuid = () => 'round-' + char.id;
    const segment = async (index: number, total: number, body: string) => {
        await ActiveMsgStore.saveInboxMessage({
            messageId: `${uuid()}_hook_${index}`, taskUuid: uuid(), charId: char.id, charName: '甲', source: 'instant', messageType: 'text',
            body, sentAt: Date.now(), receivedAt: Date.now(), metadata: { amsgInstantChat: true, messageIndex: index, totalMessages: total },
        } as any);
        await flushInboxToChat('SW通知');
    };
    let dirty: any;
    beforeEach(async () => {
        dirty = vi.spyOn(stateSync, 'markAmsgStateDirty').mockImplementation(() => {});
        vi.mocked(instant.resolveInstantChatReadiness).mockResolvedValue({ ready: true });
        vi.spyOn(ActiveMsgClient, 'sendInstantChat').mockImplementation(async () => {
            expect((await loadCharacterContextMessages(char)).map(message => message.content)).toEqual(['在吗']);
            return { uuid: uuid(), clientTaskId: 'c' };
        });
        await act(async () => { await reroll(); });
        // 随这一轮上传的快照不带旧回复，要排一次补传，停止或失败后云端才跟得上本机
        expect(dirty).toHaveBeenCalled();
        // 受理后旧回复仍在库里，要换哪几条记在待收记录上（刷新后只剩这一份）
        expect(await contents()).toEqual(['在吗', '旧一', '旧二']);
        expect(JSON.parse(localStorage.getItem(instant.AMSG_INSTANT_CHAT_PENDING_LS_KEY)!)[char.id].replacesMessageIds)
            .toEqual((await all()).slice(1).map(message => message.id));
        expect((await loadCharacterContextMessages(char)).map(message => message.content)).toEqual(['在吗']);
    });

    it('各段到齐才换下旧回复', async () => {
        await segment(1, 2, '新一');
        expect(await contents()).toEqual(['在吗', '旧一', '旧二', '新一']);
        await segment(2, 2, '新二');
        expect(await contents()).toEqual(['在吗', '新一', '新二']);
        expect(instant.getInstantChatPending(char.id)).toBeNull();
    });

    /** 末段气泡已经写进库、还没来得及销账时应用被关掉。 */
    const crashAfterLastBubble = async () => {
        await segment(1, 2, '新一');
        await DB.saveMessage({
            charId: char.id, role: 'assistant', type: 'text', content: '新二',
            metadata: { source: 'active_msg_2', messageIndex: 2, totalMessages: 2, activeMsg2: { messageId: `${uuid()}_hook_2`, taskUuid: uuid() } },
        });
        expect(instant.getInstantChatPending(char.id)).not.toBeNull();
    };

    it('末段落库后、销账前应用被关掉：末段重送时补上收尾，换下旧回复', async () => {
        await crashAfterLastBubble();
        await segment(2, 2, '新二');
        expect(instant.getInstantChatPending(char.id)).toBeNull();
        expect(await contents()).toEqual(['在吗', '新一', '新二']);
    });

    it('同样的情况下末段不再重送、云端那行已经没了：按到齐收尾，不删新回复、不写失败说明', async () => {
        await crashAfterLastBubble();
        await instant.failInstantChatPending(char.id, uuid(), undefined);
        expect(instant.getInstantChatPending(char.id)).toBeNull();
        expect(await contents()).toEqual(['在吗', '新一', '新二']);
    });

    it('只到一部分就停止：旧回复留下，新的一句不留', async () => {
        vi.spyOn(ActiveMsgClient, 'cancelTask').mockResolvedValue({ uuid: uuid(), alreadyGone: true } as any);
        vi.spyOn(ActiveMsgClient, 'writeClientStateValue').mockResolvedValue(undefined);
        await segment(1, 2, '新一');
        publishReplyDisplay(char.id, (await all()).map(message => message.id), []);
        await instant.stopInstantChat(char.id);
        await segment(2, 2, '迟到的新二');
        expect(await contents()).toEqual(['在吗', '旧一', '旧二']);
        expect(getReplacedReplyIds(char.id)).toEqual([]);
    });

    it('云端判定失败：旧回复回到上下文，仍可再次重新生成', async () => {
        await segment(1, 2, '新一');
        await instant.failInstantChatPending(char.id, uuid(), '额度不足');
        expect((await contents()).slice(0, 3)).toEqual(['在吗', '旧一', '旧二']);
        expect(await contents()).not.toContain('新一');
        expect((await loadCharacterContextMessages(char)).map(message => message.content)).toContain('旧二');
        expect(trailingModelReply(await all()).map(message => message.content)).toEqual(['旧一', '旧二']);
    });

    it('只做了动作、没有新回复时旧回复照留', async () => {
        await ActiveMsgStore.saveInboxMessage({
            messageId: `${uuid()}_action`, taskUuid: uuid(), charId: char.id, charName: '甲', source: 'instant', messageType: 'text',
            body: '', sentAt: Date.now(), receivedAt: Date.now(), metadata: { amsgInstantChat: true, amsgActionResult: true },
        } as any);
        await flushInboxToChat('SW通知');
        expect(await contents()).toEqual(['在吗', '旧一', '旧二']);
        expect(getReplacedReplyIds(char.id)).toEqual([]);
    });
});

it('重新生成的入口自己不删消息', () => {
    const source = readFileSync('apps/Chat.tsx', 'utf8');
    const start = source.indexOf('const handleReroll = async');
    const handler = source.slice(start, source.indexOf('\n    };\n', start));
    expect(handler).toContain('replaces,');
    expect(handler).not.toMatch(/deleteMessages?\(|discardVoiceForMessages\(/);
});
