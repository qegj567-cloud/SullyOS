// @vitest-environment jsdom
/** 药盒页同一项计划有两处能改：上方列表和下方编辑表单。各写各的字段，谁都不能用打开时的旧副本盖掉对方。 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MedPlan } from '../types';

const mocks = vi.hoisted(() => ({ readiness: vi.fn(), os: { addToast: vi.fn(), characters: [], userProfile: { name: '小明' }, groups: [], realtimeConfig: {}, apiConfig: {}, openApp: vi.fn() } }));
vi.mock('../context/OSContext', () => ({ useOS: () => mocks.os }));
vi.mock('./lifeReminders', () => ({ checkLifeReminderReadiness: mocks.readiness }));
vi.mock('./amsgStateSync', () => ({ markAmsgStateDirtyForAll: vi.fn() }));
import { DB } from './db';
import LifeRecordPanel from '../components/lifeRecord/LifeRecordPanel';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const saved: MedPlan = {
    id: 'plan-1', name: '维生素D', time: '08:00', enabled: true, createdAt: new Date(2026, 0, 1).getTime(), startDate: '2026-01-01',
    reminder: { sender: 'app' },
};
let host: HTMLDivElement, root: Root;
const stored = async () => (await DB.getAllMedPlans()).find(plan => plan.id === saved.id);
const button = (text: string) => [...host.querySelectorAll('button')].find(item => item.textContent === text || item.getAttribute('aria-label') === text)!;
const click = (text: string) => act(async () => button(text).click());
const box = (label: string) => host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
const toggle = (label: string) => act(async () => box(label).click());
const type = (input: HTMLInputElement, value: string) => act(async () => {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
});
const nameInput = () => host.querySelector<HTMLInputElement>('input[placeholder="药名 / 维生素"]')!;
const open = async (plan: MedPlan) => {
    await DB.saveMedPlan(plan);
    await act(async () => root.render(React.createElement(LifeRecordPanel, { launchModule: 'med' })));
    await act(async () => { await vi.waitFor(() => expect(button('编辑维生素D计划')).toBeTruthy()); });
};
/** 写库在后台完成，等到库里变成预期的样子。 */
const settled = (check: (plan: MedPlan | undefined) => void) => act(async () => { await vi.waitFor(async () => check(await stored())); });

beforeEach(() => {
    vi.clearAllMocks();
    mocks.readiness.mockResolvedValue('ready');
    Element.prototype.scrollIntoView = vi.fn();
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); await DB.deleteMedPlan(saved.id); });

it('编辑期间在列表里改的提醒、启停和顺延，保存编辑后都还在', async () => {
    await open({ ...saved, reminder: undefined });
    await click('编辑维生素D计划');
    await toggle('维生素D 08:00 用药提醒');
    await settled(plan => expect(plan?.reminder).toEqual({ sender: 'app' }));
    await toggle('维生素D 08:00 未打卡顺延');
    await settled(plan => expect(plan?.carryForward).toBe(true));
    await click('启用');
    await settled(plan => expect(plan?.enabled).toBe(false));

    await type(nameInput(), '维生素D3');
    await click('保存计划');
    await settled(plan => expect(plan?.name).toBe('维生素D3'));
    expect(await stored()).toMatchObject({ reminder: { sender: 'app' }, enabled: false, carryForward: true, createdAt: saved.createdAt, startDate: '2026-01-01' });
});

it('通知内容写完直接点保存计划，文字不丢；编辑期间关掉的提醒不会重新打开', async () => {
    await open(saved);
    await click('编辑维生素D计划');
    await type(nameInput(), '维生素D3');
    await type(box('维生素D 08:00 用药提醒通知内容'), '该吃药了');
    await act(async () => { box('维生素D 08:00 用药提醒通知内容').blur(); button('保存计划').click(); });
    await settled(plan => expect(plan?.name).toBe('维生素D3'));
    expect((await stored())?.reminder).toEqual({ sender: 'app', text: '该吃药了' });

    await act(async () => { await vi.waitFor(() => expect(button('编辑维生素D3计划')).toBeTruthy()); });
    await click('编辑维生素D3计划');
    await toggle('维生素D3 08:00 用药提醒');
    await settled(plan => expect(plan?.reminder).toBeUndefined());
    await type(nameInput(), '维生素D');
    await click('保存计划');
    await settled(plan => expect(plan?.name).toBe('维生素D'));
    expect((await stored())?.reminder).toBeUndefined();
});

it('勾选提醒要等连接确认，等待期间保存的编辑不会被还原', async () => {
    let ready!: (value: string) => void;
    mocks.readiness.mockReturnValue(new Promise(resolve => { ready = resolve; }));
    await open({ ...saved, reminder: undefined });
    await toggle('维生素D 08:00 用药提醒');
    await click('编辑维生素D计划');
    await type(nameInput(), '维生素D3');
    await click('保存计划');
    await settled(plan => expect(plan?.name).toBe('维生素D3'));
    await act(async () => ready('ready'));
    await settled(plan => expect(plan?.reminder).toEqual({ sender: 'app' }));
    expect((await stored())?.name).toBe('维生素D3');
});

it('计划在编辑期间已被删除：提示失败，不重新建出来，原因进日志', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await open(saved);
    await click('编辑维生素D计划');
    await DB.deleteMedPlan(saved.id);
    await click('保存计划');
    await act(async () => { await vi.waitFor(() => expect(mocks.os.addToast).toHaveBeenCalledWith(expect.stringContaining('未能更新'), 'error')); });
    expect(await stored()).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('药盒计划'), expect.any(Error));
    warn.mockRestore();
});
