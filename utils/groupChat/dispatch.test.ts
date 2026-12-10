import { afterEach, describe, expect, it, vi } from 'vitest';
import { dispatchMemberActions, type DispatchContext } from './dispatch';
import { DB } from '../db';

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
