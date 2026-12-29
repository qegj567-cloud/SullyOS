// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ChatVoiceInput from '../components/chat/ChatVoiceInput';
import { startStt, type SttCallbacks } from './speechToText';
import type { APIConfig } from '../types';
import MessageItem from '../components/chat/MessageItem';
import { PRESET_THEMES } from '../components/chat/ChatConstants';
import * as analytics from './analytics';
import { countVoiceInput } from './chatVoiceUsage';

vi.mock('./speechToText', async importOriginal => ({
    ...await importOriginal<typeof import('./speechToText')>(), startStt: vi.fn(),
}));
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.clearAllMocks(); });

it('reports only fixed voice input buckets once when the page leaves', () => {
    const enabled = vi.spyOn(analytics, 'isAnalyticsEnabled').mockReturnValue(true);
    const track = vi.spyOn(analytics, 'trackEvent').mockImplementation(() => {});
    try {
        countVoiceInput('录音', '打开'); countVoiceInput('录音', '尝试'); countVoiceInput('录音', '取消');
        expect(track).not.toHaveBeenCalled();
        window.dispatchEvent(new Event('pagehide')); window.dispatchEvent(new Event('pagehide'));
        expect(track.mock.calls).toEqual([['私聊语音输入效果', {
            方式: '录音', 打开: '1', 尝试: '1', 发出: '0', 取消: '1', 收音失败: '0', 转写失败: '0', 无文本: '0', 保存失败: '0',
        }]]);
    } finally { enabled.mockRestore(); track.mockRestore(); }
});

it('sends a typed voice strip without starting the microphone', async () => {
    const send = vi.fn(async () => {});
    await act(async () => root.render(React.createElement(ChatVoiceInput, { config: {} as APIConfig, onSend: send, onClose: vi.fn() })));
    const dialog = document.querySelector('dialog[open]')!;
    expect(host.contains(dialog)).toBe(false);
    const input = dialog.querySelector('textarea')!;
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, '  今晚出门吗？  ');
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(send).toHaveBeenCalledWith('今晚出门吗？', undefined);
    expect(startStt).not.toHaveBeenCalled();
});

it('uses the chat voice bar for user recordings and exposes typed strips as readable text', async () => {
    const onPlayVoice = vi.fn();
    const msg = { id: 41, charId: 'voice-test', role: 'user' as const, type: 'text' as const, timestamp: 100, content: '我在这里', metadata: { userVoice: 'recorded' } };
    const common = { activeTheme: PRESET_THEMES.default, charName: '伙伴', charAvatar: '', userAvatar: '',
        onLongPress: vi.fn(), onReply: vi.fn(), onToggleSelect: vi.fn(), isFirstInGroup: true, isLastInGroup: true,
        selectionMode: false, isSelected: false, onPlayVoice };
    await act(async () => root.render(React.createElement(MessageItem, { ...common, msg, voiceData: { url: 'blob:test-recording', originalText: msg.content } })));
    const play = host.querySelector<HTMLButtonElement>('button.sully-voice-bar')!;
    expect(play).toBeTruthy();
    await act(async () => play.click());
    expect(onPlayVoice).toHaveBeenCalledWith(41);
    await act(async () => root.render(React.createElement(MessageItem, { ...common, msg: { ...msg, metadata: { userVoice: 'typed' } } })));
    const fake = host.querySelector<HTMLButtonElement>('.sully-voice-bar-placeholder button')!;
    await act(async () => fake.click());
    expect(host.querySelector('.sully-voice-bar-transcript')?.textContent).toBe(msg.content);
    expect(onPlayVoice).toHaveBeenCalledOnce();
});

it('shares the equipped voice theme and limits bilingual subtitles to character speech', async () => {
    const activeTheme = { ...PRESET_THEMES.default, ai: { ...PRESET_THEMES.default.ai, voiceBarBg: '#acbadf', voiceBarTextColor: '#563278' } };
    const common = { activeTheme, charName: '伙伴', charAvatar: '', userAvatar: '', isFirstInGroup: true, isLastInGroup: true,
        selectionMode: false, isSelected: false, previewExpanded: true, translationEnabled: true, translationExpanded: true,
        onLongPress: vi.fn(), onReply: vi.fn(), onToggleSelect: vi.fn() };
    const voiceData = { url: 'blob:sample', lang: 'en', spokenText: 'Here we are.', originalText: '到了。' };
    const base = { charId: 'test', type: 'text' as const, timestamp: 100 };
    const user = { ...base, id: 1, role: 'user' as const, content: '我在这里', metadata: {userVoice: 'recorded'} };
    const assistant = { ...base, id: 2, role: 'assistant' as const, content: '<语音>Here we are.</语音><字幕>到了。</字幕>' };
    await act(async () => root.render(React.createElement(React.Fragment, null, ...[user, assistant].map(msg =>
        React.createElement(MessageItem, { ...common, key: msg.id, msg, voiceData })))));
    const bars = host.querySelectorAll<HTMLElement>('button.sully-voice-bar');
    expect(bars).toHaveLength(2);
    expect(bars[0].style.backgroundColor).toBe('rgb(172, 186, 223)');
    expect(bars[0].style.backgroundColor).toBe(bars[1].style.backgroundColor);
    const [mine, theirs] = host.querySelectorAll('.sully-voice-bar-transcript');
    expect(mine.textContent).toBe(user.content);
    expect([...theirs.children].map(el => el.textContent)).toEqual([voiceData.spokenText, voiceData.originalText]);
});

it('sends one recording after release and discards late transcripts after closing the panel', async () => {
    let cb!: SttCallbacks;
    const wav = new Blob(['pcm'], { type: 'audio/wav' });
    const stop = vi.fn(), cancel = vi.fn(), send = vi.fn(async () => {});
    vi.mocked(startStt).mockImplementation(async (_, callbacks) => { cb = callbacks; cb.onListening?.(); return { stop, cancel }; });
    await act(async () => root.render(React.createElement(ChatVoiceInput, { config: { sttProvider: 'fishaudio', fishAudioApiKey: 'test' } as APIConfig, onSend: send, onClose: vi.fn() })));
    const hold = document.querySelector('button[aria-label="按住说话，松开发送"]')!;
    const key = (type: string) => hold.dispatchEvent(new KeyboardEvent(type, { key: ' ', bubbles: true }));
    await act(async () => { key('keydown'); cb.onPartial?.('在吗'); });
    expect(send).not.toHaveBeenCalled();
    await act(async () => { key('keyup'); key('keyup'); });
    expect(stop).toHaveBeenCalledOnce();
    await act(async () => { cb.onRecording?.(wav); cb.onFinal?.('在吗'); cb.onFinal?.('在吗'); cb.onEnd?.(); });
    expect(send).toHaveBeenCalledWith('在吗', wav);
    await act(async () => { key('keydown'); });
    await act(async () => root.render(React.createElement('div')));
    cb.onRecording?.(wav); cb.onFinal?.('晚到');
    expect(cancel).toHaveBeenCalledOnce(); expect(send).toHaveBeenCalledOnce();
});

it('tells the recorder whether an unfinished start was released or discarded', async () => {
    let callbacks!: SttCallbacks;
    vi.mocked(startStt).mockImplementation((_lang, cb) => { callbacks = cb; return new Promise(() => {}); });
    await act(async () => root.render(React.createElement(ChatVoiceInput, { config: { sttProvider: 'elevenlabs', elevenLabsApiKey: 'k' } as APIConfig, onSend: vi.fn(), onClose: vi.fn() })));
    const hold = document.querySelector('.chat-voice-hold')!;
    const key = (type: string) => act(async () => { hold.dispatchEvent(new KeyboardEvent(type, { key: ' ', bubbles: true })); });
    await key('keydown');
    expect(callbacks.ended!()).toBeUndefined();
    await key('keyup');
    expect(callbacks.ended!()).toBe('finished');
    await act(async () => root.render(null));
    expect(callbacks.ended!()).toBe('cancelled');
});
