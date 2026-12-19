// @vitest-environment jsdom
import React, { act, createElement as h } from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import ChatMessageRows from '../components/chat/ChatMessageRows';

const {draw} = vi.hoisted(() => ({draw: vi.fn((_props: Record<string, unknown>) => null)}));
vi.mock('../components/chat/MessageItem', () => ({default: draw}));

it('预览单独刷新时复用正式行，交接和选中状态改变时仍更新原节点', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const root = createRoot(host);
    const props = {
        messages: ['user','assistant','assistant'].map((role,i) => ({
            charId:'a', type:'text', role, id:i+1, timestamp:1000+i, content:'test',
        })),
        charId:'a', locationMessageId:1, translationEnabled:true,
        animatingIds:new Set([3]), handoverIds:new Set<number>(), selectedMsgIds:new Set<number>(),
        selectedThinkingMsgIds:new Set(), showingTargetIds:new Set(), voiceLoadingIds:new Set(),
        voiceDataMap:{}, sendProgress:{charId:'a',messageId:1,phase:'sending'},
    } as unknown as React.ComponentProps<typeof ChatMessageRows>;
    const render = (preview: string) => act(() => root.render(h(React.Fragment, null,
        h(ChatMessageRows,props),h('span',null,preview))));
    try {
        render('一');
        const last = host.querySelector('#chat-msg-3');
        expect(last?.classList.contains('animate-fade-in')).toBe(true);
        expect(draw.mock.calls[0][0]).toMatchObject({sendPhase:'sending',locationPinCharId:'a',translationEnabled:false});
        expect(draw.mock.calls[1][0]).toMatchObject({isFirstInGroup:true,isLastInGroup:false,translationEnabled:true});
        expect(draw.mock.calls[2][0]).toMatchObject({isFirstInGroup:false,isLastInGroup:true,isLatestMessage:true});
        render('一二');
        expect(draw).toHaveBeenCalledTimes(3);
        props.handoverIds = new Set([3]);
        props.selectedMsgIds = new Set([3]);
        render('');
        expect(host.querySelector('#chat-msg-3')).toBe(last);
        expect(last?.classList.contains('animate-fade-in')).toBe(false);
        expect(draw.mock.calls.at(-1)?.[0]).toMatchObject({suppressEntranceAnimation:true,isSelected:true});
    } finally {
        act(() => root.unmount());vi.unstubAllGlobals();
    }
});
