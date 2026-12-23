// @vitest-environment jsdom
import {act, createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {flushInboxToChat} from '../activeMsgRuntime';
import {ActiveMsgClient} from '../activeMsgClient';
import {ActiveMsgStore} from '../activeMsgStore';
import {getInstantChatPending, setInstantChatPending} from '../amsgInstantChat';
import {createReplyRun} from '../chatReplyCancellation';
import {DB} from '../db';
import {notifyPetChatReply, usePetChatActivity, usePetChatView} from './chatActivity';

let root: ReturnType<typeof createRoot>;
let activity: ReturnType<typeof usePetChatActivity>;
let hidden = false;

function Probe({chat, pet, waiting, tail}: {chat?: string; pet?: string; waiting: boolean; tail?: number}) {
    usePetChatView(chat, waiting, tail);
    activity = usePetChatActivity(pet);
    return null;
}
function render(chat: string | undefined, waiting: boolean, tail?: number, pet = chat) {
    act(() => root.render(createElement(Probe, {chat, pet, waiting, tail})));
}
function finish(charId: string, id?: number) {
    act(() => notifyPetChatReply(charId, id));
}
function hide(next: boolean) {
    hidden = next;
    act(() => {document.dispatchEvent(new Event('visibilitychange'));});
}
beforeEach(() => {
    hidden = false;
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    root = createRoot(document.createElement('div'));
});
afterEach(() => {
    act(() => root.unmount());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

it('加载历史、翻页、切换角色、界面迟到和其他角色的完成信号都不当成新回复', () => {
    render('a', false);
    render('a', false, 11);
    render('a', false, 5);
    finish('b', 12);
    expect(activity).toEqual({waiting: false, reply: 0});
    render('a', true, 11);
    expect(activity.waiting).toBe(true);
    finish('a', 13);
    render('b', false, 12);
    finish('a', 13);
    render('a', false, 13);
    expect(activity).toEqual({waiting: false, reply: 0});
    render('a', true, 13, 'b');
    finish('a', 14);
    render('a', false, 14);
    expect(activity.reply).toBe(0);
});

it('流式多条只在本轮最后一条正式气泡上屏后发布一次。下一轮标识递增', async () => {
    const run = createReplyRun('stream');
    const save = () => run.saveMessage({charId: run.charId, role: 'assistant', type: 'text', content: '保留在私聊'});
    render('stream', true);
    const first = await save();
    render('stream', true, first);
    const last = await save();
    await run.saveMessage({charId: run.charId, role: 'system', type: 'text', content: '系统记录'});
    expect(run.lastAssistantId).toBe(last);
    finish('stream', run.lastAssistantId);
    await run.settle();
    expect(activity).toEqual({waiting: true, reply: 0});
    render('stream', false, first);
    expect(activity.reply).toBe(0);
    render('stream', false, last);
    const serial = activity.reply;
    expect(serial).toBeGreaterThan(0);
    expect(activity).toEqual({waiting: false, reply: serial, messageId: last});
    finish('stream', last);
    expect(activity.reply).toBe(serial);
    render('stream', true, last);
    render('stream', false, last + 1);
    expect(activity.reply).toBe(0);
    finish('stream', last + 1);
    expect(activity.reply).toBeGreaterThan(serial);
    expect(activity.messageId).toBe(last + 1);
});

it('中止、失败和只出现输入提示时，不把最后一条旧消息作为成功回复', async () => {
    const run = createReplyRun('cancel', 'instant-pet');
    render('cancel', true);
    const id = await run.saveMessage({charId: run.charId, role: 'assistant', type: 'text', content: '取消前'});
    render('cancel', true, id);
    run.stop();
    expect(run.lastAssistantId).toBeUndefined();
    finish('cancel', run.lastAssistantId);
    await run.settle();
    render('cancel', false, id);
    expect(activity).toEqual({waiting: false, reply: 0});
});

it('等候中的末段不会补到后台、历史定位页、退出后或已经显示了更新消息的窗口', () => {
    render('a', true, 21);
    finish('a', 22);
    hide(true);
    render('a', false, 22);
    finish('a', 22);
    hide(false);
    expect(activity.reply).toBe(0);
    finish('a', 23);
    render(undefined, false, undefined, 'a');
    render('a', false, 23);
    expect(activity.reply).toBe(0);
    finish('a', 24);
    render('a', false, 25);
    render('a', false, 24);
    expect(activity.reply).toBe(0);
    render(undefined, false);
    finish('a', 26);
    render('a', false, 26);
    expect(activity.reply).toBe(0);
    finish('a', 27);
    act(() => {window.dispatchEvent(new Event('pageshow'));});
    render('a', false, 27);
    expect(activity.reply).toBe(0);
    finish('a', 28);
    render('a', true, 27);
    render('a', false, 28);
    expect(activity.reply).toBe(0);
});

it('即时对话只认本轮末段。其他任务、前段和离线补收都不触发', async () => {
    vi.spyOn(ActiveMsgClient, 'listOutboxEntries').mockResolvedValue([]);
    vi.spyOn(ActiveMsgClient, 'ackOutboxMessages').mockResolvedValue(undefined);
    const charId = 'pet-instant';
    await DB.saveCharacter({id: charId, name: '角色'} as Parameters<typeof DB.saveCharacter>[0]);
    const receive = async (taskUuid: string, messageIndex: number, totalMessages: number, backfill = false) => {
        await ActiveMsgStore.saveInboxMessage({
            messageId: taskUuid + '-' + messageIndex, charId, charName: '角色', body: '回复',
            messageType: 'instant', taskUuid, receivedAt: Date.now(), sentAt: Date.now(),
            metadata: {charId, messageIndex, totalMessages, amsgOutboxBackfill: backfill},
        });
        await act(async () => {await flushInboxToChat('SW通知');});
        const rows = await DB.getRecentMessagesByCharId(charId, 5);
        const lastId = rows.filter(row => row.role === 'assistant').at(-1)!.id;
        render(charId, !!getInstantChatPending(charId), lastId);
        return lastId;
    };
    setInstantChatPending(charId, 'pet-task');
    render(charId, true);
    await receive('pet-older', 1, 1);
    await receive('pet-task', 1, 2);
    expect(activity).toEqual({waiting: true, reply: 0});
    const last = await receive('pet-task', 2, 2);
    expect(activity.messageId).toBe(last);
    expect(activity.reply).toBeGreaterThan(0);
    setInstantChatPending(charId, 'pet-backfill');
    render(charId, true, last);
    await receive('pet-backfill', 1, 1, true);
    expect(activity).toEqual({waiting: false, reply: 0});
}, 30_000);
