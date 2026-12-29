// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import type { Anniversary, Task } from '../types';
import { AppID } from '../types';
import { appShortcutLaunch } from './appShortcutLaunch';
import { getLocalDateKey } from './localDate';

const m = vi.hoisted(() => ({
    thought: vi.fn(), confirm: vi.fn(), track: vi.fn(), toast: vi.fn(), recall: vi.fn(), message: vi.fn(),
    events: [] as Anniversary[], tasks: [] as Task[], os: {} as any,
}));
vi.mock('../context/OSContext', () => ({ useOS: () => m.os }));
vi.mock('./db', () => ({ DB: {
    getAsset: async () => null,
    getAllTasks: async () => m.tasks, getAllAnniversaries: async () => m.events,
    saveAnniversaryThought: m.thought,
    saveAnniversary: async (record: Anniversary) => { m.events = [...m.events.filter(a => a.id !== record.id), record]; },
    saveContractTask: async (record: Task) => { m.tasks = [...m.tasks.filter(t => t.id !== record.id), record]; },
    saveTaskWitness: async (original: Task,text:string) => {
        const current = m.tasks.find(t=>t.id === original.id);
        if (!current || JSON.stringify(current) !== JSON.stringify(original)) return false;
        Object.assign(current,{witnessNote:text,witnessedAt:Date.now()}); m.message({charId:original.supervisorId,content:text}); return true;
    },
} }));
vi.mock('./context', () => ({ ContextBuilder: { buildCharacterRequest: async (_: unknown, messages: unknown) => messages } }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: m.recall }));
vi.mock('./analytics', () => ({ trackEvent: m.track, trackDiaryEvent: m.track }));
vi.mock('../hooks/useConfirmDialog', () => ({ useConfirmDialog: () => ({ requestConfirm: m.confirm, confirmDialog: null }) }));
vi.mock('../components/schedule/SystemAlarmDialog', () => ({ default: () => null }));

import ScheduleApp from '../apps/ScheduleApp';
import { ContractActivityProvider } from '../components/schedule/ContractActivityFooter';
import { dismissGeneration } from './generationRuns';
let host: HTMLDivElement, root: Root, fetcher: ReturnType<typeof vi.fn>;
const status = () => document.querySelector('[role=status]')?.textContent;
const button = (label: string) => {
    const match = Array.from(host.querySelectorAll('button')).find(b => b.getAttribute('aria-label') === label || b.textContent?.trim() === label);
    if (!match) throw Error('Missing button ' + label);
    return match;
};
const click = async (label: string) => { await act(async () => button(label).click()); };
const openRowMenu = async () => { await act(async () => {
    host.querySelector('article')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable:true }));
}); };
const fill = async (label: string, value: string) => {
    const field = host.querySelector<HTMLInputElement>('input[aria-label="' + label + '"]') ??
        Array.from(host.querySelectorAll('label')).find(item => item.textContent?.trim() === label)?.querySelector('input');
    if (!field) throw Error('Missing input ' + label);
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
        field.dispatchEvent(new Event('input', { bubbles: true }));
    });
};
const mount = async () => { await act(async () => root.render(React.createElement(ContractActivityProvider, null, React.createElement(ScheduleApp)))); await act(async()=>host.querySelector<HTMLButtonElement>('.tc-chooser-row')?.click()); };
const response = () => new Response(JSON.stringify({ choices: [{ message: { content: '<thinking>private</thinking>新的留言' } }] }));
const event: Anniversary = { id: 'event', title: '纪念日测试', date: '2099-11-27', charId: 'role' };
const task: Task = { id: 'todo', title: '读书', supervisorId: 'role', tone: 'strict', deadline: '2099-12-21', isCompleted: false, createdAt: 42 };
beforeEach(() => {
    vi.resetAllMocks();
    dismissGeneration('time-contract:anniversary:event');
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    m.confirm.mockResolvedValue(true);
    m.thought.mockResolvedValue(true);
    m.events = [{ ...event }];
    m.tasks = [{ ...task }];
    m.os = { characters: [{ id: 'role', name: '小梨' }], activeCharacterId: 'role', apiConfig: { apiKey: 'test-key', baseUrl: 'https://example.invalid', model: 'test' }, userProfile: { name: '用户' }, theme: {}, characterGroups: [], addToast: m.toast };
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('opening tabs, following a shortcut and reopening are free', async () => {
    await mount();
    await click('纪念日'); await click('待办事项');
    await act(async () => appShortcutLaunch.request({ appId: AppID.Schedule, entryId: 'server_events', resourceId: 'event' }));
    expect(document.activeElement?.textContent).toContain(event.title);
    act(() => root.unmount()); root = createRoot(host); await mount();
    expect(fetcher).not.toHaveBeenCalled();
    expect(m.recall).not.toHaveBeenCalled();
});

it('covers recall and model work with one persistent status across tabs and disallows duplicate clicks', async () => {
    let finishRecall!: () => void, finishModel!: (v: Response) => void;
    m.recall.mockImplementation(() => new Promise<void>(resolve => { finishRecall = resolve; }));
    fetcher.mockImplementation(() => new Promise(resolve => { finishModel = resolve; }));
    await mount(); await click('纪念日'); await click('让小梨说点什么：纪念日测试');
    expect(status()).toContain('小梨正在为你写纪念日留言');
    expect(fetcher).not.toHaveBeenCalled();
    expect(button('让小梨说点什么：纪念日测试').disabled).toBe(true);
    await click('让小梨说点什么：纪念日测试'); await click('待办事项');
    expect(status()).toContain('正在为你写纪念日留言');
    await act(async () => finishRecall());
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][1].__sullyMeta.purpose).toBe('纪念日感想生成');
    await act(async () => finishModel(response()));
    expect(m.thought).toHaveBeenCalledWith(event, '新的留言');
    expect(status()).toBeUndefined();
    expect(m.track).toHaveBeenCalledWith('生成纪念日留言完成');
});

it('regeneration cancellation is free; failure retains the old comment and enables retry', async () => {
    m.events[0].aiThought = '原有留言';
    await mount(); await click('纪念日');
    m.confirm.mockResolvedValueOnce(false);
    await click('听小梨再说一句：纪念日测试');
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockRejectedValueOnce(new Error('网络暂时不可用'));
    await click('听小梨再说一句：纪念日测试');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(m.thought).not.toHaveBeenCalled();
    expect(host.textContent).toContain('原有留言');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('网络暂时不可用');
    expect(status()).toBeUndefined();
    expect(button('听小梨再说一句：纪念日测试').disabled).toBe(false);
    expect(m.track).toHaveBeenCalledWith('生成纪念日留言失败');
});

it('stopping aborts the request, keeps the old comment and reports nothing', async () => {
    m.events[0].aiThought = '原有留言';
    fetcher.mockImplementationOnce(() => new Promise(() => {}));
    await mount(); await click('纪念日'); await click('听小梨再说一句：纪念日测试');
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    await click('停止');
    now.mockRestore();
    expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true);
    expect(m.thought).not.toHaveBeenCalled();
    expect(m.toast).not.toHaveBeenCalled();
    expect(host.querySelector('[role=alert]')).toBeNull();
    expect(status()).toBeUndefined();
    expect(host.textContent).toContain('原有留言');
});

it('missing role hides the entire invitation without making a request', async () => {
    m.os.characters = [];
    await mount(); expect(host.textContent).toContain('纪念日测试');
    expect(host.querySelector('.tc-role-line')).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
});

it('uses the role’s native Messages credentials and model when the global API is empty', async () => {
    m.os.apiConfig = { baseUrl: '', model: '', apiKey: '' };
    m.os.characters[0].dialogueApi = { baseUrl: 'https://role.invalid', apiType: 'anthropic', apiKey: 'role-only-key', model: 'claude-test' };
    fetcher.mockResolvedValue(Response.json({ type: 'message', id: 'msg', role: 'assistant', model: 'claude-test',
        content: [{ type: 'text', text: '明年见。' }], stop_reason: 'end_turn', usage: { input_tokens: 2, output_tokens: 2 } }));
    await mount(); await click('纪念日'); await click('让小梨说点什么：纪念日测试');
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('https://role.invalid/v1/messages');
    expect(new Headers(init.headers).get('x-api-key')).toBe('role-only-key');
    expect(JSON.parse(init.body).model).toBe('claude-test');
    expect(m.thought).toHaveBeenCalledWith(event, '明年见。');
});

it('completing and editing a completed task retain metadata and call no model; completed feedback requires a click', async () => {
    await mount(); await click('待办事项'); await click('完成约定 读书');
    const completedAt = m.tasks[0].completedAt;
    expect(completedAt).toBeGreaterThan(0);
    await click('履约册');
    await openRowMenu(); await click('编辑约定 读书'); await fill('约定名称', '读完十二章'); await click('保存约定');
    expect(m.tasks[0]).toMatchObject({ ...task, pactKind:'goal',isCompleted: true, completedAt, title: '读完十二章' });
    expect(m.recall).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockResolvedValue(response());
    await click('让小梨说点什么：读完十二章');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(m.tasks[0].witnessNote).toBe('新的留言');
    expect(m.message).toHaveBeenCalledWith(expect.objectContaining({ charId: 'role', content: expect.stringContaining('新的留言') }));
    expect(m.track).toHaveBeenCalledWith('生成待办评价完成');
});

it('edits a legacy anniversary, preserves its message, and supports month/day-only annual entries', async () => {
    m.events[0].aiThought = '以前的留言';
    await mount(); await click('纪念日'); await openRowMenu(); await click('编辑纪念日 纪念日测试');
    await click('累计天数'); await fill('纪念日日期', '2020-09-12'); await click('保存纪念日');
    expect(m.events[0]).toMatchObject({ id: 'event', kind: 'elapsed', date: '2020-09-12', aiThought: '以前的留言' });
    await click('新建纪念日'); await fill('纪念日名称', '生日'); await click('每年重复');
    expect(host.querySelector('[aria-label=月份]')).toBeTruthy();
    await click('保存纪念日');
    expect(m.events[1]).toMatchObject({ kind: 'annual', title: '生日', date: '2000-' + getLocalDateKey().slice(5) });
    await click('累积中');
    const rows = Array.from(host.querySelectorAll('article')).map(row => row.textContent);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('已累计');
    expect(fetcher).not.toHaveBeenCalled();
});

it('keeps a proposed appointment out of the role schedule until explicitly accepted', async () => {
    const proposal = { charId: 'role', activity: '散步', time: '01:00', timeZone: 'Asia/Shanghai' };
    m.events[0].proposedAppointment = proposal;
    m.os.characters[0].customTimezoneEnabled = true;
    m.os.characters[0].customTimezone = 'America/Los_Angeles';
    await mount(); await click('纪念日');
    expect(host.textContent).toContain('跨日');
    expect(m.events[0].appointment).toBeUndefined();
    await click('加入 TA 日程');
    expect(m.events[0]).toMatchObject({ appointment: proposal, proposedAppointment: undefined });
    expect(fetcher).not.toHaveBeenCalled();
});

it('previews the role date and prevents a conflicting appointment without losing the form', async () => {
    const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    m.tasks[0].deadline = '2031-04-08';
    m.tasks[0].appointment = { charId: 'role', time: '12:00', timeZone: deviceZone, activity: '吃午饭' };
    m.os.characters[0].customTimezoneEnabled = true;
    m.os.characters[0].customTimezone = 'Pacific/Kiritimati';
    await mount(); await click('待办事项'); await click('新建约定'); await fill('约定名称', '看海'); await fill('约定日期', '2031-04-08');
    await click('日程相约');
    await fill('约定时间', '12:00'); await fill('约定活动', '去海边');
    expect(host.textContent).toContain('小梨 当地时间');
    await click('保存约定');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('已有约定');
    expect(host.querySelector('[role=dialog]')).toBeTruthy();
    expect(m.tasks).toHaveLength(1);
    await fill('约定时间', '23:05');
    await click('保存约定');
    expect(m.tasks[1].appointment).toEqual({ charId: 'role', time: '23:05', timeZone: deviceZone, activity: '去海边' });
    expect(host.querySelector('[role=dialog]')).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
});
