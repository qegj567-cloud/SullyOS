import { afterEach, describe, expect, it, vi } from 'vitest';
import { dispatchMemberActions, type DispatchContext } from './dispatch';
import { DB } from '../db';
import { makePacketMeta } from './redpacket';
import { newGroupRoundLanding } from './reroll';
import { beginGroupRound, endGroupRound } from './roundRegistry';

const ctx: DispatchContext = {
    groupId: 'g-emoji', memberIds: ['c-emoji'], characters: [{id:'c-emoji',name:'角色'}] as any,
    emojis: [{name:'开心',url:'https://example.com/happy.png',categoryId:'visible'}, {name:'私有',url:'https://example.com/hidden.png',categoryId:'hidden'}],
    categories: [{id:'visible',name:'公共'}, {id:'hidden',name:'隐藏',allowedCharacterIds:['other']}] as any,
    refresh: async () => {}, addToast: () => {}, userName:'用户',
};
afterEach(() => vi.restoreAllMocks());
describe('group sticker format recovery', () => {
    it('attaches each quote to its following bubble, stripping unresolved tags', async () => {
        vi.useFakeTimers();
        try {
            const save = vi.spyOn(DB, 'saveMessage').mockResolvedValue(1 as any);
            const resolveQuote = (content: string) => content === '找不到' ? undefined : { id: content === '第一条' ? 1 : 2, content, name: '用户' };
            const run = dispatchMemberActions([{ charId: 'c-emoji', content: '[[QUOTE: 第一条]]\n回复一\n[[QUOTE: 第二条]]回复二\n[quote：第二条]\n回复三\n[[QUOTE: 找不到]]正文保留' }], { ...ctx, resolveQuote });
            await vi.runAllTimersAsync(); await run;
            expect(save.mock.calls.map(([m]) => [m.content, m.replyTo?.id])).toEqual([
                ['回复一', 1], ['回复二', 2], ['回复三', 2], ['正文保留', undefined],
            ]);
        } finally { vi.useRealTimers(); }
    });
    it.each(['[[你发送了表情包：开心]]','[SEND_EMOJI: 开心]','【发送了表情包: 开心】'])('dispatches %s as an emoji without losing text', async content => {
        const save = vi.spyOn(DB, 'saveMessage').mockResolvedValue(1 as any);
        await dispatchMemberActions([{charId:'c-emoji',content:content+'\n后一句'}], ctx);
        expect(save.mock.calls.map(([m])=>[m.type,m.content])).toEqual([['emoji','https://example.com/happy.png'],['text','后一句']]);
    });
    it('accepts the 「分类: 名」 form copied from the categorized emoji list, only within visible categories', async () => {
        const save = vi.spyOn(DB, 'saveMessage').mockResolvedValue(1 as any);
        await dispatchMemberActions([{charId:'c-emoji',content:'[[SEND_EMOJI: 公共: 开心]]\n[[SEND_EMOJI: 隐藏：私有]]'}], ctx);
        expect(save.mock.calls.map(([m])=>[m.type,m.content])).toEqual([['emoji','https://example.com/happy.png']]);
    });
    it('does not bypass pack visibility or activate unrelated action aliases', async () => {
        const save = vi.spyOn(DB, 'saveMessage').mockResolvedValue(1 as any);
        await dispatchMemberActions([{charId:'c-emoji',content:'[[你发送了表情包: 私有]]\n[ACTION:TRANSFER: 520]'}], ctx);
        expect(save.mock.calls.map(([m])=>[m.type,m.content])).toEqual([['text','[ACTION:TRANSFER: 520]']]);
    });
});

describe('群友动作', () => {
    const npcCtx: DispatchContext = { ...ctx, npcs: [{ id: 'npc_a', name: '阿杰' }] };
    it('群友的发言照常落库，悄悄话和红包标记剥掉不执行，表情只用不限角色的分类', async () => {
        const save = vi.spyOn(DB, 'saveMessage').mockResolvedValue(1 as any);
        const toast = vi.fn();
        await dispatchMemberActions([{ charId: 'npc_a', content: '[[PRIVATE: 偷偷说]]哈哈哈\n[[SEND_PACKET: lucky:100:5:新年快乐]]\n[[GRAB_PACKET]]\n[[SEND_EMOJI: 开心]]\n[[SEND_EMOJI: 私有]]' }],
            { ...npcCtx, addToast: toast, instant: true });
        expect(save.mock.calls.map(([m]) => [m.charId, m.groupId, m.type, m.content])).toEqual([
            ['npc_a', 'g-emoji', 'emoji', 'https://example.com/happy.png'],
            ['npc_a', 'g-emoji', 'text', '哈哈哈'],
        ]);
        expect(toast).not.toHaveBeenCalled();
    });
    it('既不是成员也不在群友名单里的发言人照旧丢弃', async () => {
        const save = vi.spyOn(DB, 'saveMessage').mockResolvedValue(1 as any);
        await dispatchMemberActions([{ charId: 'npc_gone', content: '我还在吗' }, { charId: 'stranger', content: '路过' }], { ...npcCtx, instant: true });
        expect(save).not.toHaveBeenCalled();
    });
});

it('重新生成期间，成员领不到即将被换掉的旧回复里的红包', async () => {
    const groupId = `g-${crypto.randomUUID()}`;
    const packet = await DB.saveMessage({ charId: 'other', groupId, role: 'assistant', type: 'transfer', content: '[红包]', metadata: makePacketMeta({ packetType: 'lucky', totalAmount: 10, shares: 2, now: Date.now() }) });
    const abort = beginGroupRound(groupId, undefined, [packet]);
    const landing = newGroupRoundLanding();
    await dispatchMemberActions([{ charId: 'c-emoji', content: '[[GRAB_PACKET]]\n谢谢' }], { ...ctx, groupId, instant: true, landing });
    endGroupRound(groupId, abort);
    const rows = await DB.getGroupMessages(groupId);
    expect(rows.map(m => m.content)).toEqual(['[红包]', '谢谢']);
    expect((rows[0].metadata as any).claims).toEqual([]);
    expect(landing.groupIds).toEqual([rows[1].id]);
});
