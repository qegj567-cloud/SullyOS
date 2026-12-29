// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { useChatAI } from '../hooks/useChatAI';
import { KeepAlive } from './keepAlive';
import { getChatSendProgress } from './chatSendProgress';
import type { CharacterProfile } from '../types';
import { DigestReportDB } from './memoryPalace/db';
import { getDigestRoundCount, incrementDigestRound, runCognitiveDigestion } from './memoryPalace/digestion';
import { lockMemoryForTurnRevision } from './memoryPalace/pipeline';

vi.mock('../context/MusicContext', () => ({ loadMusicPlaybackSnapshot: () => null, loadMusicHooks: () => null }));
vi.mock('./keepAlive', () => ({ KeepAlive: { start: vi.fn(), stop: vi.fn() } }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let current: ReturnType<typeof useChatAI>;
const container = document.createElement('div');
let root: ReturnType<typeof createRoot>;
beforeEach(() => { root = createRoot(container); });
const llm = { baseUrl: 'https://example.test/v1', apiKey: 'k', model: 'm', stream: false };
function Probe({ charId = 'reply-test', character }: { charId?: string; character?: CharacterProfile }) {
    current = useChatAI({
        worldbookScene: 'chat.private',
        char: character ?? { id: charId, name: '甲' } as CharacterProfile, userProfile: { name: '用户' } as any,
        memoryPalaceConfig: character ? { embedding: { ...llm, dimensions: 3 }, lightLLM: llm } : undefined,
        apiConfig: character ? llm : { baseUrl: 'https://example.test/v1' }, groups: [], emojis: [], categories: [],
        realtimeConfig: {} as any, addToast: vi.fn(), setMessages: vi.fn(), updateCharacter: vi.fn(), updateUserProfile: vi.fn(),
    });
    return null;
}
afterEach(() => { act(() => root.unmount()); vi.restoreAllMocks(); });

it.each([
    ['云端、旧 Worker', true, '2026-12-29', undefined],
    ['云端、新 Worker', true, '2026-12-29.1', 'low'],
    ['本机、旧 Worker', false, '2026-12-29', 'low'],
] as const)('Gemini 开着主动消息 2.0 时的推理强度：%s', async (_name, cloud, workerBundleVersion, sent) => {
    const { DB } = await import('./db');
    const instant = await import('./amsgInstantChat');
    const runtime = await import('./activeMsgRuntime');
    const payload = await import('./chatRequestPayload');
    const api = await import('./safeApi');
    const { ActiveMsgStore } = await import('./activeMsgStore');
    const charId = `effort-${cloud}-${workerBundleVersion}`;
    const character = { id: charId, name: '甲', activeMsg2Config: { enabled: true, tasks: [] },
        dialogueApi: { ...llm, model: 'gemini-3.8-flash', reasoningEffort: 'low' } } as unknown as CharacterProfile;
    await DB.saveCharacter(character);
    const input = { charId, role: 'user' as const, type: 'text' as const, content: '在吗', timestamp: Date.now() };
    const id = await DB.saveMessage(input);
    const workerUrl = 'https://worker.example';
    vi.spyOn(ActiveMsgStore, 'getGlobalConfig').mockResolvedValue({ userId: 'u', workerUrl, anthropicMessagesWorkerUrl: workerUrl, workerBundleVersion } as any);
    vi.mocked(KeepAlive.start).mockResolvedValue(undefined);
    vi.spyOn(runtime, 'prepareInboxBeforeChat').mockResolvedValue('completed');
    vi.spyOn(instant, 'resolveInstantChatReadiness').mockResolvedValue({ ready: cloud });
    const send = vi.spyOn(instant, 'sendInstantChatTurn').mockResolvedValue({ ok: true, uuid: 'effort-turn' });
    vi.spyOn(payload, 'buildChatRequestPayload').mockResolvedValue({
        systemPrompt: '', cleanedApiMessages: [], fullMessages: [{ role: 'user', content: input.content }],
        flags: { promptBuildSkipped: true }, volatileTailIndex: -1,
    } as any);
    const post = vi.spyOn(api, 'safeFetchJson').mockResolvedValue({ choices: [{ message: { content: '在。' } }] });
    await act(async () => { root.render(createElement(Probe, { character })); });
    await act(async () => { await current.triggerAI([{ ...input, id }]); });
    if (cloud) {
        expect((send.mock.calls[0][0].extraBody as any)?.reasoning_effort).toBe(sent);
    } else {
        const body = JSON.parse(String(post.mock.calls[0][1]?.body));
        expect(body.tools.length).toBeGreaterThan(0);
        expect(body.reasoning_effort).toBe(sent);
    }
});

it.each([false, true])('综合档手动消化后，私聊第 50 轮即使跳过提取也会自动消化（即时对话 %s）', async cloud => {
    const { DB } = await import('./db');
    const instant = await import('./amsgInstantChat');
    const runtime = await import('./activeMsgRuntime');
    const payload = await import('./chatRequestPayload');
    const api = await import('./safeApi');
    const charId = 'digest-balanced-' + cloud;
    const character = { id: charId, name: '甲', memoryPalaceEnabled: true, autoArchiveEnabled: true,
        memoryPalaceWaterline: { preset: 'balanced' } } as CharacterProfile;
    await DB.saveCharacter(character);
    for (let i = 0; i < 30; i++) incrementDigestRound(charId);
    await runCognitiveDigestion(charId, character.name, '', llm, true);
    expect(getDigestRoundCount(charId)).toBe(0);
    for (let i = 0; i < 49; i++) expect(incrementDigestRound(charId)).toBe(false);
    expect((await DigestReportDB.getByCharId(charId)).map(r => r.trigger)).toEqual(['manual']);

    const input = { charId, role: 'user' as const, type: 'text' as const, content: '等会儿见。', timestamp: Date.now() };
    const id = await DB.saveMessage(input);
    vi.mocked(KeepAlive.start).mockResolvedValue(undefined);
    vi.spyOn(runtime, 'prepareInboxBeforeChat').mockResolvedValue('completed');
    vi.spyOn(instant, 'resolveInstantChatReadiness').mockResolvedValue({ ready: cloud });
    const send = vi.spyOn(instant, 'sendInstantChatTurn').mockResolvedValue({ ok: true, uuid: 'digest-instant' });
    vi.spyOn(payload, 'buildChatRequestPayload').mockResolvedValue({
        systemPrompt: '', cleanedApiMessages: [], fullMessages: [{ role: 'user', content: input.content }],
        flags: { promptBuildSkipped: true, bilingualActive: false, mcdActive: false, luckinActive: false,
            luckinChatActive: false, mcpChatActive: false, htmlActive: false, thinkingActive: false, sarModuleActive: false },
        volatileTailIndex: -1,
    });
    vi.spyOn(api, 'safeFetchJson').mockResolvedValue({ choices: [{ message: { content: '好呀。' } }] });
    await act(async () => { root.render(createElement(Probe, { character })); });
    // 本地取不到足够的缓冲，云端发起时模拟已有提取任务占锁。
    const release = cloud ? lockMemoryForTurnRevision(charId) : null;
    try {
        await act(async () => {
            await current.triggerAI([{ ...input, id }]);
            await vi.waitFor(async () => {
                const reports = await DigestReportDB.getByCharId(charId);
                expect(reports.map(r => r.trigger).sort()).toEqual(['auto', 'manual']);
            });
        });
        if (cloud) expect(send).toHaveBeenCalledOnce();
        else expect((await DB.getRecentMessagesByCharId(charId, 1))[0]).toMatchObject({ role: 'assistant' });
        expect(getDigestRoundCount(charId)).toBe(0);
    } finally { release?.(); }
});

describe('useChatAI 请求生命周期', () => {
    it('连点/卸载再进入只保留一轮，初始化失败后释放占位可重试', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        let rejectStart!: (error: Error) => void;
        vi.mocked(KeepAlive.start).mockImplementation(() => new Promise((_, reject) => { rejectStart = reject; }));
        await act(async () => { root.render(createElement(Probe)); });
        const sameRenderTrigger = current!.triggerAI;
        let first!: Promise<void>;
        await act(async () => {
            first = sameRenderTrigger([]);
            await sameRenderTrigger([]);
        });
        expect(KeepAlive.start).toHaveBeenCalledTimes(1);
        expect(current!.isTyping).toBe(true);
        expect(getChatSendProgress('reply-test')?.phase).toBe('preparing');
        await act(async () => { root.render(createElement(Probe, { charId: 'other' })); });
        // 同一个聊天页切到别的角色：后台那一轮不让新角色显示「正在输入」，预览也按角色分开存
        expect(current!.isTyping).toBe(false);
        expect(current!.streamingBubbles).toEqual([]);
        await act(async () => { root.render(createElement(Probe)); });
        expect(current!.isTyping).toBe(true);
        act(() => root.unmount());
        root = createRoot(container);
        await act(async () => { root.render(createElement(Probe)); });
        expect(current!.isTyping).toBe(true);
        expect(getChatSendProgress('reply-test')?.phase).toBe('preparing');
        await act(async () => { await current!.triggerAI([]); });
        expect(KeepAlive.start).toHaveBeenCalledTimes(1);
        await act(async () => { rejectStart(new Error('初始化失败')); await first; });
        expect(current!.isTyping).toBe(false);
        expect(getChatSendProgress('reply-test')?.phase).toBe('failed');
        vi.mocked(KeepAlive.start).mockRejectedValue(new Error('再次失败'));
        await act(async () => { await current!.triggerAI([]); });
        expect(KeepAlive.start).toHaveBeenCalledTimes(2);
        expect(current!.isTyping).toBe(false);
    });
});

it('停止正在等待的初始化会立即解除占位，不留下错误消息', async () => {
    const { stopReplyRuns } = await import('./chatReplyCancellation');
    const { DB } = await import('./db');
    vi.mocked(KeepAlive.start).mockImplementation(() => new Promise(() => {}));
    await act(async () => { root.render(createElement(Probe, { charId: 'stop-lifecycle' })); });
    let pending!: Promise<void>;
    await act(async () => { pending = current.triggerAI([]); });
    expect(current.isTyping).toBe(true);
    await act(async () => { stopReplyRuns('stop-lifecycle'); await pending; });
    expect(current.isTyping).toBe(false);
    expect(getChatSendProgress('stop-lifecycle')?.phase).toBe('cancelled');
    expect(await DB.getRecentMessagesByCharId('stop-lifecycle', 20)).toEqual([]);
});

it.each([true, false])('上下文组装完成不等于云端接收（回执成功：%s）', async accepted => {
    const { DB } = await import('./db');
    const instant = await import('./amsgInstantChat');
    const runtime = await import('./activeMsgRuntime');
    const payload = await import('./chatRequestPayload');
    const charId = accepted ? 'handoff-accepted' : 'handoff-failed';
    const userMessage = { charId, role: 'user' as const, type: 'text' as const, content: '等会儿见。', timestamp: Date.now() };
    const id = await DB.saveMessage(userMessage);
    const messages = [{ ...userMessage, id }];
    vi.mocked(KeepAlive.start).mockResolvedValue(undefined);
    vi.spyOn(runtime, 'prepareInboxBeforeChat').mockResolvedValue('ready' as any);
    vi.spyOn(instant, 'resolveInstantChatReadiness').mockResolvedValue({ ready: true });
    let finishPreparation!: (value: any) => void;
    const build = vi.spyOn(payload, 'buildChatRequestPayload').mockImplementation(() => new Promise(resolve => { finishPreparation = resolve; }));
    let acknowledge!: (value: any) => void;
    const send = vi.spyOn(instant, 'sendInstantChatTurn').mockImplementation(() => new Promise(resolve => { acknowledge = resolve; }));
    await act(async () => { root.render(createElement(Probe, { charId })); });
    let request!: Promise<void>;
    await act(async () => { request = current.triggerAI(messages); });
    await vi.waitFor(() => expect(build).toHaveBeenCalledTimes(1));
    expect(getChatSendProgress(charId)).toMatchObject({ messageId: id, phase: 'preparing' });
    expect(send).not.toHaveBeenCalled();
    await act(async () => {
        finishPreparation({ systemPrompt: '', cleanedApiMessages: [], fullMessages: [{ role: 'user', content: userMessage.content }], flags: { promptBuildSkipped: true }, volatileTailIndex: 0 });
    });
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(getChatSendProgress(charId)?.phase).toBe('sending');
    await act(async () => {
        acknowledge(accepted ? { ok: true, uuid: 'confirmed-task' } : { ok: false, error: '模拟上传失败' });
        await request;
    });
    expect(getChatSendProgress(charId)?.phase).toBe(accepted ? 'accepted' : 'failed');
    expect(current.isTyping).toBe(false);
});

it.each(['instant', 'local', 'failure'])('专属表情只在私聊请求提示，送达前保持待收（%s）', async mode => {
    const { DB } = await import('./db');
    const instant = await import('./amsgInstantChat');
    const runtime = await import('./activeMsgRuntime');
    const payload = await import('./chatRequestPayload');
    const { stickerCard } = await import('./desktopPet/stickerCard');
    const delivery = await import('./desktopPet/stickerDelivery');
    const safeApi = await import('./safeApi');
    const charId = 'pending-sticker-' + mode;
    const user = { charId, role: 'user' as const, type: 'text' as const, content: '早安', timestamp: Date.now() };
    await DB.saveMessage({ charId, role: 'user', type: 'score_card', content: '专属表情',
        metadata: { deliveryId: 'pet-sticker:pending', scoreCard: {
            type: 'pet_sticker_pack', packId: 'one', charName: '甲', projectRef: 'blobref:b_project',
            items: [{ label: '私有文件名', pose: 'reaction-heart', hash: '1234', url: 'blobref:b_heart' }],
            received: false,
        } } });
    const id = await DB.saveMessage(user);
    vi.mocked(KeepAlive.start).mockResolvedValue(undefined);
    vi.spyOn(runtime, 'prepareInboxBeforeChat').mockResolvedValue('ready' as any);
    vi.spyOn(instant, 'resolveInstantChatReadiness').mockResolvedValue({ ready: mode === 'instant' });
    const receive = vi.spyOn(delivery, 'receiveStickerPacks').mockImplementation(async () => {
        expect((await DB.getMessagesByCharId(charId, true)).some(row => row.role === 'assistant')).toBe(true);
        return 1;
    });
    const post = vi.spyOn(safeApi, 'safeFetchJson');
    if (mode === 'failure') post.mockRejectedValue(new Error('模拟发送失败'));
    else post.mockResolvedValue({ choices: [{ message: { role: 'assistant', content: '早安，好可爱的爱心' } }] });
    vi.spyOn(payload, 'buildChatRequestPayload').mockResolvedValue({
        systemPrompt: '私聊', cleanedApiMessages: [], flags: { promptBuildSkipped: false }, volatileTailIndex: 1,
        fullMessages: [{ role: 'system', content: '私聊' }, { role: 'user', content: user.content }],
    } as any);
    const send = vi.spyOn(instant, 'sendInstantChatTurn').mockResolvedValue({ ok: true, uuid: 'pending-turn' } as any);
    await act(async () => { root.render(createElement(Probe, { charId })); });
    expect(send).not.toHaveBeenCalled();
    await act(async () => { await current.triggerAI([{ ...user, id }]); });
    expect(send).toHaveBeenCalledTimes(mode === 'instant' ? 1 : 0);
    const wire = mode === 'instant' ? JSON.stringify(send.mock.calls[0][0].chatMessages)
        : String(post.mock.calls[0][1]?.body);
    expect(wire).toContain('画爱心');
    expect(wire).not.toMatch(/blobref:|私有文件名/);
    if (mode === 'local') {
        expect(receive).toHaveBeenCalledWith(charId, ['one']);
        expect(await receive.mock.results[0].value).toBe(1);
    } else {
        expect(receive).not.toHaveBeenCalled();
        const card = stickerCard((await DB.getMessagesByCharId(charId, true))[0])!;
        expect(card.received).toBe(false);
        expect(card.cloudTurn).toBe(mode === 'instant' ? 'pending-turn' : undefined);
    }
});
