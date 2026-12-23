// @vitest-environment jsdom
import React, { act } from 'react';
import { Simulate } from 'react-dom/test-utils';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { WorkoutRoutine } from '../types';

const mocks = vi.hoisted(() => ({ toast: vi.fn(), text: vi.fn(), video: vi.fn() }));
vi.mock('./videoRoutineExtractor', async original => ({
    ...await original<typeof import('./videoRoutineExtractor')>(),
    extractWorkoutRoutineFromText: mocks.text, extractWorkoutRoutineFromVideo: mocks.video,
}));
import WorkoutRoutineStudio, { ROUTINE_GENERATION } from '../components/lifeRecord/WorkoutRoutineStudio';
import { dismissGeneration } from './generationRuns';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
const routine = (id: string, title: string, move: string): WorkoutRoutine => ({
    id, title, totalDurationSec: 40, moves: [{ id: `${id}-1`, name: move, durationSec: 40 }], createdAt: 1, updatedAt: 1,
} as WorkoutRoutine);
const buttons = () => [...document.querySelectorAll('button')];
const click = (text: string) => act(async () => buttons().find(item => item.textContent?.includes(text))!.click());
const names = () => [...host.querySelectorAll<HTMLInputElement>('input[placeholder$="名称"]')].map(input => input.value);
const type = (element: HTMLInputElement | HTMLTextAreaElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
});
/** 发起一次文字整理，返回结束它的函数。 */
const startText = async () => {
    let finish!: (value: WorkoutRoutine) => void;
    mocks.text.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await click('AI 从文字');
    await type(host.querySelector('textarea')!, '深蹲四十秒');
    await click('整理至下方动作列表');
    return (value: WorkoutRoutine) => act(async () => finish(value));
};

const render = () => act(async () => root.render(React.createElement(WorkoutRoutineStudio, {
    routines: [routine('saved', '晨练', '开合跳')], apiConfig: {} as any,
    onSaveRoutine: vi.fn(), onDeleteRoutine: vi.fn(), onStartRoutine: vi.fn(), addToast: mocks.toast,
})));

beforeEach(async () => {
    vi.clearAllMocks();
    dismissGeneration(ROUTINE_GENERATION);
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await render();
    await click('新建动作单');
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it('生成途中改去编辑另一份动作单：结果不灌进那一份', async () => {
    const finish = await startText();
    await click('晨练');
    await click('编辑');
    expect(names()).toEqual(['开合跳']);
    await finish(routine('ai', 'AI 动作单', '深蹲'));
    expect(names()).toEqual(['开合跳']);
    expect(mocks.toast).toHaveBeenCalledWith('动作单已切换，本次生成结果未填入', 'info');
});

it('未改动的默认列表直接替换；等待期间手改过的保留，生成的动作接在后面', async () => {
    let finish = await startText();
    await finish(routine('a', '一', '深蹲'));
    expect(names()).toEqual(['深蹲']);

    finish = await startText();
    expect(mocks.text).toHaveBeenCalledOnce(); // 已有内容，先确认
    await act(async () => buttons().find(item => item.textContent === '生成')!.click());
    expect(mocks.text).toHaveBeenCalledTimes(2);
    await type(host.querySelector<HTMLInputElement>('input[placeholder="动作 1 名称"]')!, '手改的动作');
    await finish(routine('b', '二', '平板支撑'));
    expect(names()).toEqual(['手改的动作', '平板支撑']);
});

it('视频拆解失败后保留所选文件，可直接重试', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const file = new File(['x'], '跟练.mp4', { type: 'video/mp4' });
    mocks.video.mockRejectedValueOnce(new Error('超时')).mockResolvedValueOnce(routine('v', '视频', '臀桥'));
    await click('AI 从文字');
    await click('本地视频抽帧草稿');
    const input = host.querySelector<HTMLInputElement>('input[accept="video/*"]')!;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    await act(async () => { Simulate.change(input); });
    expect(host.querySelector('[role=alert]')?.textContent).toContain('超时');
    expect(mocks.toast).not.toHaveBeenCalled();
    await click('重试');
    expect(mocks.video.mock.calls.map(([options]) => options.file)).toEqual([file, file]);
    expect(names()).toEqual(['臀桥']);
    expect(buttons().some(item => item.textContent?.includes('重试'))).toBe(false);
    log.mockRestore();
});

it('停止后请求中断、草稿不变；离开再回来仍能看到在生成，完成后填进新草稿', async () => {
    let finish = await startText();
    const { signal } = mocks.text.mock.calls[0][0];
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    await click('停止');
    now.mockRestore();
    expect(signal.aborted).toBe(true);
    await finish(routine('late', '迟到', '不该出现'));
    expect(names()).toEqual(['开肩沉肘热身', '组间调整呼吸']);
    expect(host.querySelector('textarea')!.value).toBe('深蹲四十秒');

    mocks.text.mockImplementationOnce(() => new Promise(resolve => { finish = value => act(async () => resolve(value)); }));
    await click('整理至下方动作列表');
    await act(async () => root.unmount());
    root = createRoot(host);
    await render();
    expect(host.textContent).toContain('正在整理动作草稿');
    await finish(routine('back', '回来', '深蹲'));
    expect(names()).toEqual(['深蹲']);
});
