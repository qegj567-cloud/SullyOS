// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useStoryTask, useStoryTaskGuard } from '../hooks/useStoryTaskGuard';
import { getStoryTask, holdStoryEditing, isStoryEditing, runStoryTask, stopStoryTask, StoryBusyError } from './storyTasks';

const addToast = vi.hoisted(() => vi.fn());
vi.mock('../context/OSContext', () => ({ useOS: () => ({ addToast }) }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const id = 'story';
/** 一件可以停止的操作：stop 之后 work 以 AbortError 结束 */
function start(label = '归档剧情') {
    const controller = new AbortController();
    const done = runStoryTask(id, { kind: 'archive', label, signal: controller.signal, stop: () => controller.abort() },
        () => new Promise<void>((resolve, reject) => {
            controller.signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
            finish = resolve;
        })).catch(error => { if (error.name !== 'AbortError') throw error; });
    return { controller, done };
}
let finish = () => {};
afterEach(async () => { await stopStoryTask(id); vi.useRealTimers(); addToast.mockClear(); document.body.innerHTML = ''; });

describe('剧情操作互斥', () => {
    it('同一条剧情同时只做一件，其他剧情不受影响，结束或失败后放开', async () => {
        const first = start();
        await expect(runStoryTask(id, { kind: 'regenerate', label: '重新总结归档' }, async () => {})).rejects.toBeInstanceOf(StoryBusyError);
        await expect(runStoryTask('other', { kind: 'archive', label: '归档剧情' }, async () => 1)).resolves.toBe(1);
        // 没给信号的两件不能被当成同一轮
        finish();
        await first.done;
        await expect(runStoryTask(id, { kind: 'archive', label: '归档剧情' }, async () => {
            await expect(runStoryTask(id, { kind: 'archive', label: '归档剧情' }, async () => {})).rejects.toBeInstanceOf(StoryBusyError);
            throw new Error('坏了');
        })).rejects.toThrow('坏了');
        expect(getStoryTask(id)).toBeUndefined();
    });
    it('同一轮操作的里层步骤不会被自己挡住，里层结束后仍占用', async () => {
        const { signal } = new AbortController();
        const task = { kind: 'regenerate' as const, label: '重新总结归档', signal };
        await runStoryTask(id, task, async () => {
            await runStoryTask(id, { ...task }, async () => {});
            expect(getStoryTask(id)).toBe(task);
        });
        expect(getStoryTask(id)).toBeUndefined();
    });
    it('停止要等操作真正退出；一直不退出时返回 false，占用保留', async () => {
        const { done } = start();
        expect(await stopStoryTask(id)).toBe(true);
        await done;
        vi.useFakeTimers();
        let release!: () => void;
        const stuck = runStoryTask(id, { kind: 'archive', label: '归档剧情', stop: () => {} }, () => new Promise<void>(resolve => { release = resolve; }));
        const stopping = stopStoryTask(id);
        await vi.advanceTimersByTimeAsync(10_000);
        expect(await stopping).toBe(false);
        expect(getStoryTask(id)).toBeDefined();
        release();
        await stuck;
    });
    it('编辑期间留有标记，离开后清除', () => {
        const leave = holdStoryEditing(id);
        expect(isStoryEditing(id)).toBe(true);
        leave();
        expect(isStoryEditing(id)).toBe(false);
    });
});

describe('发起互斥操作前的询问', () => {
    let ensure: (action: string) => Promise<boolean>, label = '';
    function mount() {
        const host = document.body.appendChild(document.createElement('div')), root = createRoot(host);
        function Page() {
            const { ensureStoryFree, storyTaskDialog } = useStoryTaskGuard();
            ensure = action => ensureStoryFree(id, action);
            label = useStoryTask(id)?.label ?? '';
            return storyTaskDialog;
        }
        act(() => root.render(React.createElement(Page)));
        return () => act(() => root.unmount());
    }
    const click = (text: string) => act(async () => {
        (Array.from(document.querySelectorAll('[role="dialog"] button')).find(b => b.textContent?.trim() === text) as HTMLButtonElement).click();
    });

    it('空闲直接放行；占用时只有用户选择停止才放行', async () => {
        const unmount = mount();
        expect(await ensure('编辑设置')).toBe(true);
        let task!: ReturnType<typeof start>, asked!: Promise<boolean>;
        await act(async () => { task = start(); });
        expect(label).toBe('归档剧情');
        await act(async () => { asked = ensure('编辑设置'); });
        expect(document.body.textContent).toContain('正在归档剧情');
        await click('继续等待');
        expect(await asked).toBe(false);
        expect(task.controller.signal.aborted).toBe(false);
        await act(async () => { asked = ensure('编辑设置'); });
        await click('停止');
        expect(await asked).toBe(true);
        expect(task.controller.signal.aborted).toBe(true);
        expect(label).toBe('');
        unmount();
    });
    it('弹窗期间原操作已完成，换成另一件时，不误停后来的那件', async () => {
        const unmount = mount();
        let asked!: Promise<boolean>, later!: ReturnType<typeof start>;
        await act(async () => { start(); });
        await act(async () => { asked = ensure('重新总结'); });
        await act(async () => { finish(); });
        await act(async () => { later = start('总结剧情'); });
        await click('停止');
        expect(await asked).toBe(false);
        expect(later.controller.signal.aborted).toBe(false);
        unmount();
    });
    it('不能中途停止的操作只提示稍候', async () => {
        const unmount = mount();
        await act(async () => {
            await runStoryTask(id, { kind: 'floors', label: '拆开归档' }, async () => { expect(await ensure('编辑设置')).toBe(false); });
        });
        expect(addToast).toHaveBeenCalledWith('正在拆开归档，请稍候再操作', 'info');
        unmount();
    });
});
