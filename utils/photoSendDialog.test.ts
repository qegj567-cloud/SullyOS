// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PhotoSendDialog from '../components/chat/PhotoSendDialog';
import AlbumPhotoPicker from '../components/chat/AlbumPhotoPicker';
import { trackEvent } from './analytics';
vi.mock('../hooks/useLocalBackHandler', () => ({ useLocalBackHandler: vi.fn() }));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const photo = (name: string) => new File(['photo'], name, { type: 'image/png' });
const button = (label: string) => Array.from(document.querySelectorAll('button')).find(b => b.textContent === label)!;
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
    localStorage.clear();
    vi.mocked(trackEvent).mockClear();
    Object.assign(URL, { createObjectURL: vi.fn((file: File) => `blob:${file.name}`), revokeObjectURL: vi.fn() });
    host = document.createElement('div'); document.body.append(host);
    root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

it('requires explicit original selection, preserves choice on warning cancellation and remembers opt-out only after confirmation', async () => {
    const send = vi.fn(), close = vi.fn();
    await act(async () => root.render(React.createElement(PhotoSendDialog, { files: [photo('photo.png')], onSend: send, onClose: close })));
    const original = document.querySelector<HTMLButtonElement>('[role=switch]')!;
    expect(original.getAttribute('aria-checked')).toBe('false');
    await act(async () => original.click());
    await act(async () => button('发送').click());
    expect(document.body.textContent).toContain('Token');
    await act(async () => Array.from(document.querySelectorAll('button')).filter(b => b.textContent === '取消')[0].click());
    expect(send).not.toHaveBeenCalled(); expect(original.getAttribute('aria-checked')).toBe('true');
    await act(async () => button('发送').click());
    const remember = Array.from(document.querySelectorAll<HTMLButtonElement>('[role=checkbox]')).find(b => b.textContent === '不再提示')!;
    await act(async () => remember.click());
    await act(async () => button('仍然发送原图').click());
    expect(send).toHaveBeenCalledWith([true]);
    expect(localStorage.getItem('chat_original_photo_notice_dismissed')).toBe('1');
});

it('stacks several photos and lets each one be sent as original from the viewer', async () => {
    localStorage.setItem('chat_original_photo_notice_dismissed', '1');
    const send = vi.fn();
    await act(async () => root.render(React.createElement(PhotoSendDialog, { files: [photo('a.png'), photo('b.png'), photo('c.png')], onSend: send, onClose: vi.fn() })));
    expect(document.querySelectorAll('[aria-label="预览图片"] img')).toHaveLength(3);
    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="预览图片"]')!.click());
    const viewer = document.querySelector('[role=dialog][aria-label="预览图片"]')!;
    expect(viewer.textContent).toContain('1 / 3');
    // 只给第一张开原图
    await act(async () => viewer.querySelector<HTMLButtonElement>('[role=switch]')!.click());
    await act(async () => button('完成').click());
    expect(document.querySelector('[aria-label="发送相册图片"]')!.textContent).toContain('1/3');
    await act(async () => button('发送').click());
    expect(send).toHaveBeenCalledWith([true, false, false]);
});

it('caps a selection at ten photos and sends them in order with fixed analytics values', async () => {
    const ref = React.createRef<HTMLInputElement>();
    const sent: string[] = [];
    const select = vi.fn(async (file: File) => { sent.push(file.name); });
    await act(async () => root.render(React.createElement(AlbumPhotoPicker, { inputRef: ref, onImageSelect: select })));
    const input = ref.current!;
    expect(input.multiple).toBe(true);
    Object.defineProperty(input, 'files', { configurable: true, value: Array.from({ length: 12 }, (_, i) => photo(`${i}.png`)) });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(document.body.textContent).toContain('发送 10 张图片');
    expect(document.body.textContent).toContain('一次最多 10 张');
    await act(async () => button('发送').click());
    expect(sent).toEqual(Array.from({ length: 10 }, (_, i) => `${i}.png`));
    expect(select).toHaveBeenLastCalledWith(expect.any(File), false);
    expect(trackEvent).toHaveBeenCalledWith('发送相册图片', { 张数: '5到10张', 原图: '无' });
});

it('sends each later photo through the latest handler so a reply quote is not repeated', async () => {
    localStorage.setItem('chat_original_photo_notice_dismissed', '1');
    const ref = React.createRef<HTMLInputElement>();
    let finishFirst!: () => void;
    const first = vi.fn(() => new Promise<void>(resolve => { finishFirst = resolve; }));
    const latest = vi.fn(async () => {});
    await act(async () => root.render(React.createElement(AlbumPhotoPicker, { inputRef: ref, onImageSelect: first })));
    Object.defineProperty(ref.current!, 'files', { configurable: true, value: [photo('a.png'), photo('b.png')] });
    await act(async () => { ref.current!.dispatchEvent(new Event('change', { bubbles: true })); });
    await act(async () => button('发送').click());
    // 第一张发完前父组件已重渲染（引用回复被清空），第二张应当走新的发送函数
    await act(async () => root.render(React.createElement(AlbumPhotoPicker, { inputRef: ref, onImageSelect: latest })));
    await act(async () => finishFirst());
    expect(first).toHaveBeenCalledTimes(1);
    expect(latest).toHaveBeenCalledWith(expect.objectContaining({ name: 'b.png' }), false);
});
