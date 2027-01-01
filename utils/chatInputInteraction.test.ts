// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ChatInputArea from '../components/chat/ChatInputArea';
import ChatInputSettings from '../components/chat/ChatInputSettings';
import ChatSettingsSection from '../components/chat/ChatSettingsSection';
import ChatHeader from '../components/chat/ChatHeaderShell';
import { useChatAutoReply } from '../hooks/useChatAutoReply';
import { useChatDraft, type ChatDraft } from '../hooks/useChatDraft';
import { CHAT_INPUT_PREFERENCES_KEY, DEFAULT_CHAT_INPUT_PREFERENCES, loadChatInputPreferences, saveChatInputPreferences, saveGroupChatInputPreferences } from './chatInputPreferences';

vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));

let container: HTMLDivElement;
let root: Root;
let props: React.ComponentProps<typeof ChatInputArea>;
const textarea = () => container.querySelector('textarea')!;
const primary = () => container.querySelector<HTMLButtonElement>('button[aria-label="发送文字"], button[aria-label="生成回复"], button[aria-label="停止回复"]')!;
const renderInput = (patch: Partial<typeof props> = {}) => {
    props = { ...props, ...patch };
    act(() => root.render(React.createElement(ChatInputArea, props)));
};
const keydown = (init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init });
    act(() => { textarea().dispatchEvent(event); });
    return event;
};
const pointerdown = (target: Element) => {
    const event = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 });
    act(() => { target.dispatchEvent(event); });
    return event;
};
const tap = (target: Element) => {
    pointerdown(target);
    act(() => { target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); });
};

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    props = {
        input: '你好', setInput: vi.fn(), isTyping: false, selectionMode: false,
        showPanel: 'none', setShowPanel: vi.fn(), onSend: vi.fn(), onGenerate: vi.fn(),
        onDeleteSelected: vi.fn(), selectedCount: 0, emojis: [], onPanelAction: vi.fn(),
        onImageSelect: vi.fn(), isSummarizing: false, onReroll: vi.fn(), canReroll: false,
    };
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
});

describe('private chat input controls', () => {
    it('long presses without activating, swaps across pages and keeps the default preview order', () => {
        vi.useFakeTimers();
        try {
            renderInput({showPanel:'actions', onToggleVoice:vi.fn()});
            const button = (id:string) => container.querySelector<HTMLButtonElement>('[data-chat-action="'+id+'"]')!;
            const start = () => {
                const item = button('settings');
                pointerdown(item);
                act(() => { vi.advanceTimersByTime(490); });
                act(() => { item.dispatchEvent(new MouseEvent('pointerup',{bubbles:true})); item.click(); });
                expect(props.onPanelAction).not.toHaveBeenCalled();
            };
            start();
            tap(container.querySelector('[aria-label="第 3 页"]')!);
            tap(button('voice'));
            expect(props.onToggleVoice).not.toHaveBeenCalled();
            const control = (text:string) => [...container.querySelectorAll('button')].find(b=>b.textContent===text)!;
            tap(control('取消'));
            expect(loadChatInputPreferences().actionOrders).toBeUndefined();
            tap(container.querySelector('[aria-label="第 1 页"]')!);
            start();
            tap(container.querySelector('[aria-label="第 3 页"]')!);
            tap(button('voice'));
            tap(control('完成'));
            expect(loadChatInputPreferences().actionOrders?.private?.slice(0,8)).toContain('voice');
            renderInput({showPanel:'none'});
            renderInput({showPanel:'actions',previewActionsPage:0});
            expect(button('voice').closest('[role=group]')?.getAttribute('aria-label')).toBe('聊天功能第 3 页');
        } finally { vi.useRealTimers(); }
    });

    it('keeps focus and typing in the composer and sends the current draft without redrawing the conversation', () => {
        let renders = 0;
        let latest!: ChatDraft;
        const sent: string[] = [];
        function Chat({ id }: { id: string }) {
            renders++;
            const draft = useChatDraft(id);
            latest = draft;
            const reply = useChatAutoReply({
                enabled: true, active: true, blocked: false, generating: false,
                conversationId: id, draft, onGenerate: vi.fn(),
            });
            return React.createElement(ChatInputArea, {
                ...props, input: draft, setInput: draft.set, activeCharacterId: id,
                onInputFocusChange: reply.onInputFocusChange, onSend: () => { sent.push(draft.read()); },
            });
        }
        act(() => root.render(React.createElement(Chat, { id: 'first' })));
        const before = renders;
        const original = textarea();
        const setText = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
        act(() => original.focus());
        const message = '在键盘弹出以后连续输入一段文字，然后立即发送。';
        for (const char of message) {
            act(() => {
                setText.call(original, original.value + char);
                original.dispatchEvent(new Event('input', { bubbles: true }));
            });
        }
        expect(document.activeElement).toBe(original);
        expect(original.value).toBe(message);
        expect(renders).toBe(before);
        act(() => primary().click());
        expect(sent).toEqual([message]);
        act(() => original.blur());
        expect(renders).toBe(before);

        const previous = latest;
        act(() => root.render(React.createElement(Chat, { id: 'second' })));
        expect(textarea().value).toBe('');
        act(() => latest.set(message));
        act(() => previous.set(current => current === message ? '' : current));
        expect(textarea().value).toBe(message);
    });

    it('点开表情时，分组栏宽度在箭头出现后跨过溢出边界也不会无限更新', () => {
        // 模拟窄屏下提示出现前后，分组内容宽度在阈值两边变化。
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300);
        vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
            if (!this.closest('.sully-chat-emoji-categories')) return 0;
            return this.nextElementSibling ? 301 : 302;
        });
        function Chat() {
            const [showPanel, setShowPanel] = React.useState<typeof props.showPanel>('none');
            return React.createElement(ChatInputArea, {
                ...props, showPanel, setShowPanel, categories: [{ id: 'a', name: '常用' }], activeCategory: 'a',
            });
        }
        act(() => root.render(React.createElement(Chat)));
        const toggle = () => act(() => container.querySelector<HTMLButtonElement>('.sully-chat-emoji-button')!.click());
        const panel = () => container.querySelector<HTMLElement>('[data-testid="emoji-panel"]')!;
        toggle();
        expect(panel().style.display).toBe('flex');
        expect(panel().textContent).toContain('常用');
        toggle();
        expect(panel().style.display).toBe('none');
        toggle();
        expect(panel().style.display).toBe('flex');
        expect(textarea().value).toBe('你好');
    });

    it('keeps voice and text together while preserving the old emoji last-child hook', () => {
        const onToggleVoice = vi.fn();
        renderInput({ onToggleVoice });
        const wrap = container.querySelector('.sully-chat-input-wrap')!;
        const voice = container.querySelector<HTMLButtonElement>('.sully-chat-voice-button')!;
        const emoji = container.querySelector<HTMLButtonElement>('.sully-chat-emoji-button')!;
        expect(voice.parentElement).toBe(textarea().parentElement);
        const icon = voice.querySelector('svg')!;
        expect([icon.getAttribute('width'), icon.getAttribute('height')]).toEqual(['24', '24']);
        expect(icon.getAttribute('viewBox')).toBe('-14.77 -10.77 285.54 285.54');
        expect(icon.querySelector(':scope > path')).not.toBeNull();
        expect(textarea().parentElement).toBe(wrap);
        expect(wrap.querySelector(':scope > button:last-child')).toBe(emoji);
        act(() => voice.click());
        expect(onToggleVoice).toHaveBeenCalledOnce();
        act(() => emoji.click());
        expect(props.setShowPanel).toHaveBeenLastCalledWith('emojis');
        renderInput({ compactHome: true });
        expect(container.querySelector('.sully-chat-voice-button')).toBeNull();
        expect(textarea().parentElement).toBe(wrap);
    });

    it('keeps voice last on the final private menu page and restores the old input row in menu-only mode', () => {
        const onToggleVoice = vi.fn();
        renderInput({ showPanel:'actions', onToggleVoice });
        const originalInput = textarea();
        const inline = container.querySelector<HTMLButtonElement>('.sully-chat-voice-button')!;
        const pages = container.querySelectorAll<HTMLElement>('.sully-chat-action-page');
        const lastPage = pages[pages.length - 1];
        const tile = lastPage.lastElementChild as HTMLButtonElement;
        expect(tile.textContent).toBe('发语音');
        expect(tile.getAttribute('aria-haspopup')).toBe('dialog');
        expect(container.querySelectorAll('.sully-chat-action-voice')).toHaveLength(1);
        act(() => inline.click());
        expect(onToggleVoice).toHaveBeenCalledTimes(1);

        renderInput({ voiceInMenuOnly:true });
        expect(container.querySelector('.sully-chat-voice-button')).toBeNull();
        expect(textarea()).toBe(originalInput);
        expect(textarea().value).toBe('你好');
        const emoji = container.querySelector<HTMLButtonElement>('.sully-chat-input-wrap > textarea + button:last-child')!;
        expect(emoji.getAttribute('aria-label')).toBe('表情包面板');
        act(() => container.querySelector<HTMLButtonElement>(`[aria-label="第 ${pages.length} 页"]`)!.click());
        expect(lastPage.classList.contains('hidden')).toBe(false);
        act(() => tile.click());
        expect(onToggleVoice).toHaveBeenCalledTimes(2);
        expect(document.activeElement).toBe(container.querySelector('.sully-chat-actions-button'));
        expect(props.setInput).not.toHaveBeenCalled();

        renderInput({ voiceInMenuOnly:false });
        expect(container.querySelector('.sully-chat-voice-button')).not.toBeNull();
        renderInput({ compactHome:true });
        expect(container.querySelector('.sully-chat-action-voice')).toBeNull();
        renderInput({ compactHome:false, onToggleVoice:undefined });
        expect(container.querySelector('.sully-chat-action-voice')).toBeNull();
    });

    it.each([false, true])('closes the toolbar on an outside touch regardless of auto reply (%s) and keyboard focus', autoReplyEnabled => {
        renderInput({ showPanel: 'actions', autoReplyEnabled });
        tap(container);
        expect(props.setShowPanel).toHaveBeenLastCalledWith('none');
        vi.mocked(props.setShowPanel).mockClear();
        act(() => textarea().focus());
        tap(container);
        expect(props.setShowPanel).toHaveBeenLastCalledWith('none');
        expect(props.onSend).not.toHaveBeenCalled();
        expect(props.onPanelAction).not.toHaveBeenCalled();
    });

    // 键盘和面板一收，消息就往下移：按下时就收的话，抬手点到的是另一条消息。
    it('按下时键盘和面板都不动，点击落定或开始滑动才收', () => {
        renderInput({ showPanel: 'actions', autoReplyEnabled: true });
        act(() => textarea().focus());
        pointerdown(container);
        expect(props.setShowPanel).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(textarea());
        act(() => { container.dispatchEvent(new Event('pointercancel', { bubbles: true })); });
        expect(props.setShowPanel).toHaveBeenLastCalledWith('none');
        expect(document.activeElement).not.toBe(textarea());
    });

    it.each([{autoReplyEnabled:true}, {sendButtonGenerates:true}])('摸桌宠保留草稿与焦点，点消息仍能结束编辑 %o', settings => {
        renderInput(settings);
        act(() => textarea().focus());
        const stage = document.createElement('div');
        stage.className = 'pet-stage';
        stage.innerHTML = '<button class="pet-actor"><span><svg><path/></svg></span></button>';
        container.append(stage);
        tap(stage.querySelector('path')!);
        expect(document.activeElement).toBe(textarea());
        expect(textarea().value).toBe('你好');
        expect(props.onSend).not.toHaveBeenCalled();
        tap(container);
        expect(document.activeElement).not.toBe(textarea());
    });

    it('keeps toolbar buttons usable and only removes its own outside listener when closed', () => {
        renderInput({ showPanel: 'actions' });
        const action = Array.from(container.querySelectorAll('button')).find(button => button.textContent?.includes('戳一戳'))!;
        expect(action.querySelector('svg')).toBeTruthy();
        expect(action.querySelector('img')).toBeNull();
        pointerdown(action);
        expect(props.setShowPanel).not.toHaveBeenCalled();
        act(() => action.click());
        expect(props.onPanelAction).toHaveBeenCalled();
        renderInput({ showPanel: 'none' });
        vi.mocked(props.setShowPanel).mockClear();
        tap(container);
        expect(props.setShowPanel).not.toHaveBeenCalled();
    });

    it('keeps the action page while typing or using a custom grid and clamps it in compact mode', () => {
        const currentPage = () => container.querySelector('.sully-chat-page-dot[aria-current="page"]')?.getAttribute('aria-label');
        renderInput({ showPanel: 'actions' });
        act(() => container.querySelector<HTMLButtonElement>('[aria-label="第 2 页"]')!.click());
        expect(currentPage()).toBe('第 2 页');
        renderInput({ showPanel: 'none' });
        renderInput({ input: '测试' });
        expect(container.querySelector('.sully-chat-action-page')).toBeNull();
        renderInput({ showPanel: 'actions', actionsContent: React.createElement('span', null, '群聊工具') });
        expect(container.textContent).toContain('群聊工具');
        expect(container.querySelector('.sully-chat-action-page')).toBeNull();
        renderInput({ actionsContent: undefined });
        expect(currentPage()).toBe('第 2 页');
        renderInput({ showPanel: 'none', compactHome: true });
        renderInput({ showPanel: 'actions' });
        expect(currentPage()).toBe('第 1 页');
        expect(container.querySelectorAll('.sully-chat-action-page')).toHaveLength(1);
    });

    it('leaves hidden thumbnails alone while typing and uses the latest callback when reopened', () => {
        const readUrl = vi.fn(() => 'smile.png');
        const emojis = [{ name: '笑', get url() { return readUrl(); } }];
        const onPanelAction = vi.fn();
        renderInput({ emojis });
        expect(readUrl).not.toHaveBeenCalled();
        renderInput({ showPanel: 'emojis' });
        const image = container.querySelector<HTMLImageElement>('.sully-emoji-thumb')!;
        expect(image).toBeTruthy();
        renderInput({ showPanel: 'none' });
        readUrl.mockClear();
        for (const input of ['今', '今天', '今天好']) renderInput({ input, onPanelAction: vi.fn() });
        expect(readUrl).not.toHaveBeenCalled();
        renderInput({ showPanel: 'emojis', onPanelAction });
        expect(container.querySelector('.sully-emoji-thumb')).toBe(image);
        act(() => image.closest('button')!.click());
        expect(onPanelAction).toHaveBeenCalledWith('send-emoji', emojis[0]);
    });

    it('cancels an unfinished long press when the emoji panel closes', () => {
        vi.useFakeTimers();
        try {
            renderInput({ showPanel: 'emojis', emojis: [{ name: '笑', url: 'smile.png' }] });
            const tile = container.querySelector('.sully-emoji-thumb')!.closest('button')!;
            act(() => { tile.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
            renderInput({ showPanel: 'none' });
            act(() => { vi.advanceTimersByTime(600); });
            expect(props.onPanelAction).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });

    it('puts the away status dot on the same icon tile the theme paints', () => {
        renderInput({ showPanel: 'actions', previewActionsPage: 1 });
        const action = Array.from(container.querySelectorAll('button')).find(button => button.textContent === '离开后消息')!;
        const tile = action.firstElementChild!;
        expect(tile.querySelector(':scope > svg')).toBeTruthy();
        expect(tile.querySelector('.sully-chat-badge-dot')).toBeNull();
        renderInput({ awayMessageOn: true });
        expect(tile.querySelector(':scope > .sully-chat-badge-dot')).toBeTruthy();
        act(() => action.click());
        expect(props.onPanelAction).toHaveBeenCalledWith('away-message');
    });

    it.each(['emojis', 'chars'] as const)('also dismisses the %s panel when a nested message stops bubbling', showPanel => {
        renderInput({ showPanel });
        const message = document.createElement('div');
        message.addEventListener('pointerdown', event => event.stopPropagation());
        container.append(message);
        tap(message);
        expect(props.setShowPanel).toHaveBeenCalledWith('none');
    });

    it('keeps the existing send button and Enter behavior by default', () => {
        renderInput();
        expect(primary().getAttribute('aria-label')).toBe('发送文字');
        expect(keydown().defaultPrevented).toBe(true);
        expect(props.onSend).toHaveBeenCalledTimes(1);
        expect(props.onGenerate).not.toHaveBeenCalled();
        renderInput({ input: '' });
        expect(primary().disabled).toBe(true);
    });

    it('allows newlines when Enter sending is off, and Shift+Enter in either mode', () => {
        renderInput({ enterToSend: false });
        expect(textarea().getAttribute('enterkeyhint')).toBe('enter');
        expect(keydown().defaultPrevented).toBe(false);
        renderInput({ enterToSend: true });
        expect(keydown({ shiftKey: true }).defaultPrevented).toBe(false);
        expect(props.onSend).not.toHaveBeenCalled();
    });

    it('does not send when confirming IME candidates, including the 229 fallback', () => {
        renderInput();
        expect(keydown({ isComposing: true }).defaultPrevented).toBe(false);
        expect(keydown({ keyCode: 229 }).defaultPrevented).toBe(false);
        expect(props.onSend).not.toHaveBeenCalled();
    });

    it('sends without switching to generation during pointer focus changes', () => {
        renderInput({ sendButtonGenerates: true });
        expect(primary().getAttribute('aria-label')).toBe('生成回复');
        act(() => textarea().focus());
        expect(primary().getAttribute('aria-label')).toBe('发送文字');
        const button = primary();
        const press = pointerdown(button.querySelector('svg')!);
        expect(press.defaultPrevented).toBe(true);
        // 模拟浏览器：未阻止 pointerdown 时，按钮会夺走输入框焦点。
        if (!press.defaultPrevented) act(() => button.focus());
        act(() => button.click());
        expect(document.activeElement).toBe(textarea());
        expect(props.onSend).toHaveBeenCalledTimes(1);
        expect(props.onGenerate).not.toHaveBeenCalled();
        renderInput({ input: '' });
        expect(primary().disabled).toBe(true);
    });

    it('switches on an outside tap, preserves unsent text, and generates once', () => {
        renderInput({ sendButtonGenerates: true });
        act(() => textarea().focus());
        tap(container);
        expect(document.activeElement).not.toBe(textarea());
        expect(primary().getAttribute('aria-label')).toBe('生成回复');
        expect(textarea().value).toBe('你好');
        act(() => primary().click());
        expect(props.onGenerate).toHaveBeenCalledTimes(1);
        expect(props.onSend).not.toHaveBeenCalled();
        expect(props.setInput).not.toHaveBeenCalled();
    });

    it('offers stop while replying and still allows sending text when editing', () => {
        renderInput({ sendButtonGenerates: true, isTyping: true });
        expect(primary().disabled).toBe(false);
        expect(primary().getAttribute('aria-label')).toBe('停止回复');
        act(() => primary().click());
        expect(props.onGenerate).toHaveBeenCalledTimes(1);
        act(() => textarea().focus());
        expect(primary().disabled).toBe(false);
        act(() => primary().click());
        expect(props.onSend).toHaveBeenCalledTimes(1);
    });

    it('supports Escape, pill style, and the shared group-chat fallback', () => {
        renderInput({ sendButtonGenerates: true, sendButtonStyle: 'pill' });
        act(() => textarea().focus());
        keydown({ key: 'Escape' });
        expect(primary().textContent).toBe('生成');
        renderInput({ onGenerate: undefined });
        expect(primary().textContent).toBe('发送');
    });

    it('opens all emotions from the first signature even when both chips would fit', () => {
        const switchChat = vi.fn();
        const activeBuffs = ['期待见面', '安心'].map(id => ({ id, name: id, label: id, description: id + '详情', intensity: 1 as const }));
        const show = (hideBuffs = false, id = 'first') => act(() => root.render(React.createElement(ChatHeader, {
            activeCharacter: { id, name: '小雪', description: '雪团子', chatShowRemark: true, avatar: '', activeBuffs },
            selectionMode: false, selectedCount: 0, onCancelSelection: vi.fn(),
            lastTokenUsage:1234, hideBuffs,
            onClose: vi.fn(), onTriggerAI: vi.fn(), onShowCharsPanel: switchChat,
        })));
        show();
        const signature = container.querySelector<HTMLButtonElement>('.sully-chat-buff-signature')!;
        const panel = () => container.querySelector('.sully-chat-buff-panel');
        expect(signature.style.display).toBe('none'); // Opt in via the whitebox stylesheet.
        expect(signature.textContent).toBe('期待见面');
        expect(signature.dataset.labels).toBe('期待见面 | 安心');
        expect(container.querySelector('.sully-chat-buff-chips')?.textContent).toBe('期待见面安心');
        expect(container.querySelector('.sully-chat-original-name')?.textContent).toBe('小雪');
        expect(container.querySelector('.sully-chat-name')?.textContent).toBe('雪团子');
        expect(container.querySelector('.sully-chat-token')?.textContent).toBe('1234 tok');
        act(() => signature.click());
        expect(signature.getAttribute('aria-expanded')).toBe('true');
        expect(panel()?.querySelectorAll('button')).toHaveLength(2);
        act(() => panel()!.querySelectorAll('button')[1].click());
        expect(container.querySelector('.sully-chat-buff-detail')?.textContent).toContain('安心详情');
        act(() => {
            signature.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
            signature.click();
        });
        expect(panel()).toBeNull();
        expect(container.querySelector('.sully-chat-buff-detail')).toBeNull();
        expect(switchChat).not.toHaveBeenCalled();
        act(() => signature.click());
        show(false, 'other');
        expect(panel()).toBeNull();
        show(true);
        expect(container.querySelector('.sully-chat-buff-signature')).toBeNull();
    });

    it('measures header labels when their space changes without reading layout on every keyboard resize', () => {
        let measure!: () => void;
        vi.stubGlobal('ResizeObserver', class {
            constructor(private callback: () => void) {}
            observe(node: Element) { if (node.parentElement?.matches('.sully-chat-buffs')) measure = this.callback; }
            disconnect() {}
        });
        try {
            const activeBuffs = ['A', 'B', 'C'].map(id => ({ id, name: id, label: id, intensity: 1 as const }));
            act(() => root.render(React.createElement(ChatHeader, {
                activeCharacter: { id: 'test', name: 'Test', avatar: '', activeBuffs },
                selectionMode: false, selectedCount: 0, onCancelSelection: vi.fn(),
                lastTokenUsage:null,
                onClose: vi.fn(), onTriggerAI: vi.fn(), onShowCharsPanel: vi.fn(),
            })));
            const list = container.querySelector<HTMLElement>('.sully-chat-buffs > div')!;
            const getWidth = vi.fn(() => 80);
            Object.defineProperty(list, 'clientWidth', { get: getWidth });
            for (const chip of container.querySelectorAll('.sully-chat-buffs [aria-hidden] span')) {
                Object.defineProperty(chip, 'offsetWidth', { value: 40 });
            }
            act(() => { window.dispatchEvent(new Event('resize')); });
            expect(getWidth).not.toHaveBeenCalled();
            act(() => measure());
            expect(list.textContent).toContain('+1');
            getWidth.mockReturnValue(200);
            act(() => measure());
            expect(list.textContent).toContain('C');
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('removes the top lightning in standard and centered headers only when requested', () => {
        const headerProps: React.ComponentProps<typeof ChatHeader> = {
            activeCharacter: { id: 'test', name: 'Test', avatar: '' },
            selectionMode: false, selectedCount: 0, onCancelSelection: vi.fn(),
            lastTokenUsage:null,
            onClose: vi.fn(), onTriggerAI: vi.fn(), onShowCharsPanel: vi.fn(),
        };
        for (const headerAlign of ['left', 'center'] as const) {
            act(() => root.render(React.createElement(ChatHeader, { ...headerProps, headerAlign })));
            expect(container.querySelector('.sully-chat-trigger')).not.toBeNull();
            act(() => root.render(React.createElement(ChatHeader, { ...headerProps, headerAlign, hideTrigger: true })));
            expect(container.querySelector('.sully-chat-trigger')).toBeNull();
        }
    });

    it('uses the requested switch defaults and opens help without toggling a setting', () => {
        const onChange = vi.fn();
        act(() => root.render(React.createElement(ChatInputSettings, { value: loadChatInputPreferences(), onChange })));
        const boxes = container.querySelectorAll<HTMLButtonElement>('button[role="switch"]');
        expect(Array.from(boxes, box => box.getAttribute('aria-checked') === 'true')).toEqual([false, true, false, false, false, true, true]);
        const help = container.querySelector<HTMLButtonElement>('button[aria-label="发送按钮代替生成按钮说明"]')!;
        act(() => help.click());
        expect(help.getAttribute('aria-expanded')).toBe('true');
        expect(container.querySelector<HTMLParagraphElement>('#chat-input-help-sendButtonGenerates')!.hidden).toBe(false);
        expect(onChange).not.toHaveBeenCalled();
        act(() => boxes[0].click());
        expect(onChange).toHaveBeenCalledWith({ ...DEFAULT_CHAT_INPUT_PREFERENCES, sendButtonGenerates: true });
    });

    it('offers the menu-only voice setting in private chat and keeps it across a group settings save', () => {
        const olderGroupDraft = loadChatInputPreferences();
        act(() => root.render(React.createElement(ChatInputSettings, { value: olderGroupDraft, onChange: saveChatInputPreferences })));
        const selector = '[role="switch"][aria-label="语音键仅在「＋」中显示"]';
        act(() => container.querySelector<HTMLButtonElement>(selector)!.click());
        expect(loadChatInputPreferences().voiceInMenuOnly).toBe(true);
        act(() => root.render(React.createElement(ChatInputSettings, { value: olderGroupDraft, scope: 'group', onChange: vi.fn() })));
        expect(container.querySelector(selector)).toBeNull();
        saveGroupChatInputPreferences({ ...olderGroupDraft, autoReply: true });
        expect(loadChatInputPreferences()).toMatchObject({ autoReply: true, voiceInMenuOnly: true });
    });

    it('persists global preferences and falls back safely for old or broken storage', () => {
        const prefs = { ...DEFAULT_CHAT_INPUT_PREFERENCES, sendButtonGenerates: true, enterToSend: false, autoReply: true, emojiSuggestions: true, voiceInMenuOnly: true };
        saveChatInputPreferences(prefs);
        expect(loadChatInputPreferences()).toEqual(prefs);
        for (const raw of ['{broken', 'null', '{}', '{"sendButtonGenerates":"true","enterToSend":null,"emojiSuggestions":"true","voiceInMenuOnly":"true"}']) {
            localStorage.setItem(CHAT_INPUT_PREFERENCES_KEY, raw);
            expect(loadChatInputPreferences()).toEqual(DEFAULT_CHAT_INPUT_PREFERENCES);
            expect(loadChatInputPreferences().voiceInMenuOnly).toBe(false);
        }
    });

    it('only suggests when enabled, using the supplied visible library across categories', () => {
        const hug = { name: '抱抱', url: 'hug.png', categoryId: 'another-category' };
        renderInput({ input: '抱', suggestionEmojis: [hug] });
        expect(container.querySelector('[aria-label="表情包联想"]')).toBeNull();
        renderInput({ emojiSuggestionsEnabled: true });
        expect(container.querySelector('[aria-label="发送表情：抱抱"]')).not.toBeNull();
        renderInput({ showPanel: 'emojis' });
        expect(container.querySelector('[aria-label="表情包联想"]')).toBeNull();
        renderInput({ showPanel: 'none', suggestionEmojis: [] });
        expect(container.querySelector('[aria-label="表情包联想"]')).toBeNull();
    });

    it('preserves community composer selectors and input identity when auxiliary rows appear', () => {
        renderInput({ input: '抱', emojis: [{ name: '抱抱', url: 'hug.png' }] });
        const original = textarea();
        const composer = container.querySelector('.sully-chat-inputbar > div:first-child');
        const wrap = container.querySelector('.sully-chat-inputbar > div:nth-child(1) > div');
        act(() => original.focus());
        original.setSelectionRange(1, 1);
        for (const patch of [
            { emojiSuggestionsEnabled: true },
            { autoReplySeconds: 5 },
            { emojiSuggestionsEnabled: false },
            { autoReplySeconds: null },
        ]) {
            renderInput(patch);
            expect(container.querySelector('.sully-chat-inputbar > div:first-child')).toBe(composer);
            expect(container.querySelector('.sully-chat-inputbar > div:nth-child(1) > div')).toBe(wrap);
            expect(wrap?.contains(original)).toBe(true);
            expect(textarea()).toBe(original);
            expect(document.activeElement).toBe(original);
            expect(original.selectionStart).toBe(1);
        }
    });

    it('hides suggestions during IME composition and never sends the confirmation key', () => {
        renderInput({ input: '抱', emojiSuggestionsEnabled: true, emojis: [{ name: '抱抱', url: 'hug.png' }] });
        act(() => textarea().dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })));
        expect(container.querySelector('[aria-label="表情包联想"]')).toBeNull();
        keydown({ isComposing: true });
        expect(props.onPanelAction).not.toHaveBeenCalled();
        expect(props.onSend).not.toHaveBeenCalled();
        act(() => textarea().dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '抱' })));
        expect(container.querySelector('[aria-label="发送表情：抱抱"]')).not.toBeNull();
    });

    it('sends a chosen sticker once, clears the keyword and keeps focus', () => {
        const hug = { name: '抱抱', url: 'hug.png' };
        renderInput({ input: '抱', emojiSuggestionsEnabled: true, emojis: [hug], sendButtonGenerates: true });
        act(() => textarea().focus());
        const suggestion = container.querySelector<HTMLButtonElement>('[aria-label="发送表情：抱抱"]')!;
        pointerdown(suggestion);
        expect(document.activeElement).toBe(textarea());
        act(() => suggestion.click());
        expect(props.onPanelAction).toHaveBeenCalledTimes(1);
        expect(props.onPanelAction).toHaveBeenCalledWith('send-emoji', hug);
        expect(props.onSend).not.toHaveBeenCalled();
        expect(props.onGenerate).not.toHaveBeenCalled();
        expect(props.setInput).toHaveBeenCalledWith('');
        expect(document.activeElement).toBe(textarea());
    });

    it('starts settings sections collapsed and preserves an unsaved choice across toggles', () => {
        const Settings = () => {
            const [value, onChange] = React.useState(loadChatInputPreferences);
            return React.createElement(ChatSettingsSection, { title: '输入与发送', summary: '输入习惯', children: React.createElement(ChatInputSettings, { value, onChange }) });
        };
        act(() => root.render(React.createElement(Settings)));
        const header = container.querySelector<HTMLButtonElement>('button[aria-controls]')!;
        const body = document.getElementById(header.getAttribute('aria-controls')!)!;
        expect(header.getAttribute('aria-expanded')).toBe('false');
        expect(body.hidden).toBe(true);
        act(() => header.click());
        const box = container.querySelector<HTMLButtonElement>('button[role="switch"][aria-label="表情包智能匹配"]')!;
        expect(box.getAttribute('aria-checked')).toBe('false');
        act(() => box.click());
        act(() => header.click());
        expect(body.hidden).toBe(true);
        act(() => header.click());
        expect(box.getAttribute('aria-checked')).toBe('true');
    });

    it('opens the native photo file input when tapping gallery in the portal chooser despite outside pointerdown', () => {
        vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
        const clickSpy = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
        const StatefulHarness = () => {
            const [showPanel, setShowPanel] = React.useState<'none' | 'actions' | 'emojis' | 'chars'>('actions');
            return React.createElement(ChatInputArea, { ...props, showPanel, setShowPanel });
        };
        act(() => root.render(React.createElement(StatefulHarness)));

        const albumTile = Array.from(container.querySelectorAll('button')).find(button => button.textContent?.includes('相册'))!;
        expect(albumTile).toBeDefined();
        pointerdown(albumTile);
        act(() => albumTile.click());

        const galleryBtn = Array.from(document.body.querySelectorAll('button')).find(button => button.textContent?.includes('从相册选择'))!;
        expect(galleryBtn).toBeDefined();
        // 真实浏览器点击顺序：先捕获/冒泡 pointerdown，再触发 click。
        pointerdown(galleryBtn);
        act(() => galleryBtn.click());

        expect(clickSpy).toHaveBeenCalledTimes(1);

        // 即使随后用户点消息区收起了面板，系统相册选完图回传 change 事件时 input 仍在 DOM 内。
        tap(container);
        const fileInput = container.querySelector<HTMLInputElement>('input[type="file"][accept="image/*"]')!;
        expect(fileInput).not.toBeNull();
        expect(fileInput.multiple).toBe(true);
        Object.assign(URL, { createObjectURL: vi.fn((file: File) => `blob:${file.name}`), revokeObjectURL: vi.fn() });
        const photo = new File(['jpeg-bytes'], 'photo.jpg', { type: 'image/jpeg' });
        Object.defineProperty(fileInput, 'files', { configurable: true, value: [photo] });
        act(() => { fileInput.dispatchEvent(new Event('change', { bubbles: true })); });
        const preview = document.querySelector('[aria-label="发送相册图片"]')!;
        expect(preview.querySelector('img')?.getAttribute('src')).toBe('blob:photo.jpg');
        act(() => Array.from(preview.querySelectorAll('button')).find(button => button.textContent === '发送')!.click());
        expect(props.onImageSelect).toHaveBeenCalledWith(photo, false);
    });

    it('does not dismiss the open toolbar when interacting with a modal dialog above chat', () => {
        renderInput({ showPanel: 'emojis' });
        const dialog = document.createElement('div');
        dialog.setAttribute('role', 'dialog');
        const dialogBtn = document.createElement('button');
        dialog.appendChild(dialogBtn);
        document.body.appendChild(dialog);
        try {
            tap(dialogBtn);
            expect(props.setShowPanel).not.toHaveBeenCalled();
        } finally {
            dialog.remove();
        }
    });
});
