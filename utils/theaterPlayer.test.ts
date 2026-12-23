// @vitest-environment jsdom
// 日程小剧场：停止后没有旧内容时是中性的空状态，不当成失败；真失败照常写明原因。
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import TheaterPlayer from '../components/schedule/TheaterPlayer';
import type { GenerationView } from '../hooks/useGeneration';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
HTMLDialogElement.prototype.showModal ??= () => {};
HTMLDialogElement.prototype.close ??= () => {};
Element.prototype.scrollTo = vi.fn() as any;

let cleanup = () => {};
afterEach(() => cleanup());
const render = (generation: Partial<GenerationView>, onReplay = vi.fn()) => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    act(() => root.render(createElement(TheaterPlayer, {
        character: { id: 'c', name: '小明', avatar: '' } as any, slot: { startTime: '08:00', activity: '看书' }, lines: null,
        generation: { running: false, label: '', failure: null, stop: () => {}, dismiss: () => {}, ...generation }, onReplay, onClose: () => {},
    })));
    cleanup = () => { act(() => root.unmount()); host.remove(); };
    return { host, onReplay };
};

it('停止后是空状态，可以重新播放', () => {
    const { host, onReplay } = render({});
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.textContent).not.toMatch(/同步中断|正在同步|请重试/);
    act(() => [...host.querySelectorAll('button')].find(button => button.textContent === '重新播放')!.click());
    expect(onReplay).toHaveBeenCalledTimes(1);
});

it('失败时写明原因', () => {
    const { host } = render({ failure: { title: 'API 请求失败', action: '请检查网络后重试。' } });
    expect(host.textContent).toContain('同步中断');
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('API 请求失败');
});

it('等自动重试时在生成画面里写明', () => {
    const { host } = render({ running: true, label: '正在生成', notice: '服务繁忙，正在重试（1/2）' });
    expect(host.querySelector('[role="status"]')?.textContent).toBe('服务繁忙，正在重试（1/2）');
    expect(host.textContent).toContain('正在窥视 小明');
});
