// @vitest-environment jsdom
import React, { act } from 'react';
import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ getIosStoreRegion: vi.fn(), getIosSystemRegion: vi.fn(), getIosReleaseStatus: vi.fn() }));
const sendCount = vi.hoisted(() => vi.fn());
vi.mock('./iosAppIdentity', () => native);
vi.mock('./analytics', () => ({ sendSelfHarmCardCount: sendCount }));

import { SELF_HARM_DIRECTORY_URL, SELF_HARM_REGION_HELP } from './selfHarmHelplines';
import { privateLocalExcluded } from './userSpaceBackup';
import { SELF_HARM_BACKOFF_KEY } from './selfHarmNoticePolicy';
import { SELF_HARM_REGION_KEY } from './selfHarmRegion';

const MIN = 60_000;
let root: Root;
let send: (text: string) => Promise<void>;

/** 重新加载模块，等于重开一次应用；再挂上聊天页。 */
async function launch() {
    if (root) act(() => root.unmount());
    vi.resetModules();
    document.body.innerHTML = '<div id="app"></div>';
    const { useSelfHarmNotice } = await import('../hooks/useSelfHarmNotice');
    const { default: Card } = await import('../components/chat/SelfHarmNoticeCard');
    const Page = () => {
        const notice = useSelfHarmNotice();
        send = notice.check;
        const listRef = React.useRef<HTMLDivElement>(null);
        return React.createElement(React.Fragment, null, React.createElement('div', { ref: listRef, id: 'list' }),
            React.createElement(Card, { view: notice.view, listRef, onExpand: notice.expand, onClose: notice.close }));
    };
    root = createRoot(document.getElementById('app')!);
    await act(async () => { root.render(React.createElement(Page)); });
}
const say = (text: string) => act(async () => { await send(text); });
const card = () => document.querySelector('[aria-label="求助信息"]');
const closeButton = (label: string) => document.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
const closeCard = () => act(async () => { closeButton('关闭求助信息')!.click(); });
const button = (text: string) => [...document.querySelectorAll('button')].find(item => item.textContent!.includes(text));
const pick = (value: string) => act(async () => {
    const select = document.querySelector('select')!;
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
});

beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers({ toFake: ['Date'], now: 1_800_000_000_000 });
    localStorage.clear();
    sendCount.mockReset();
    native.getIosStoreRegion.mockReset().mockResolvedValue('USA');
    native.getIosSystemRegion.mockReset().mockResolvedValue('CN');
    native.getIosReleaseStatus.mockReset().mockResolvedValue({ release: true });
    await launch();
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('美国区', () => {
    it('关掉后按次数退避，重开应用不清零', async () => {
        for (let i = 0; i < 3; i++) { await say('我想死'); expect(card()).toBeTruthy(); await closeCard(); }
        await say('我想死');
        expect(card()).toBeNull();
        await launch();
        await say('我想死');
        expect(card()).toBeNull();
        vi.setSystemTime(Date.now() + MIN);
        await say('我想死');
        expect(card()).toBeTruthy();
    });

    it('卡片挂着时再命中不重复弹、不多记一次、不多报一次', async () => {
        await say('我想死'); await say('我想死'); await say('我想死');
        expect(document.querySelectorAll('[aria-label="求助信息"]')).toHaveLength(1);
        expect(sendCount).toHaveBeenCalledOnce();
        await closeCard();
        expect(JSON.parse(localStorage.getItem(SELF_HARM_BACKOFF_KEY)!).count).toBe(1);
    });

    it('静默期内命中不弹也不报', async () => {
        localStorage.setItem(SELF_HARM_BACKOFF_KEY, JSON.stringify({ count: 9, quietUntil: Date.now() + 30 * MIN }));
        await say('我想死');
        expect(card()).toBeNull();
        expect(sendCount).not.toHaveBeenCalled();
    });

    it('手动换成别的地区只换热线，照样按美国区退避和计数', async () => {
        await say('我想死');
        await pick('CN');
        expect(card()!.textContent).toContain('12356');
        expect(card()!.textContent).not.toContain('988');
        await closeCard();
        expect(JSON.parse(localStorage.getItem(SELF_HARM_BACKOFF_KEY)!).count).toBe(1);
        await say('我想死');
        expect(card()!.textContent).toContain('12356');
        expect(sendCount).toHaveBeenCalledTimes(2);
    });
});

describe('其他地区', () => {
    beforeEach(() => { native.getIosStoreRegion.mockResolvedValue('CHN'); });

    it('关一次，这次运行里不再弹；不写本机，不计数；重开应用后恢复', async () => {
        await say('我想死');
        expect(card()!.textContent).toContain('12356');
        await closeCard();
        await say('我想死');
        expect(card()).toBeNull();
        expect(localStorage.length).toBe(0);
        expect(sendCount).not.toHaveBeenCalled();
        await launch();
        await say('我想死');
        expect(card()).toBeTruthy();
    });

    it('手动选了美国也只关一次，不退避不计数', async () => {
        localStorage.setItem(SELF_HARM_REGION_KEY, 'US');
        await say('我想死');
        expect(card()!.textContent).toContain('988');
        await closeCard();
        await say('我想死');
        expect(card()).toBeNull();
        expect(localStorage.getItem(SELF_HARM_BACKOFF_KEY)).toBeNull();
        expect(sendCount).not.toHaveBeenCalled();
    });

    it('没有核实过热线的地区只给通用提示和目录外链', async () => {
        native.getIosStoreRegion.mockResolvedValue('BRA');
        await say('我想死');
        expect(card()!.textContent).toContain('请联系当地急救电话或心理援助热线');
        const link = card()!.querySelector('a')!;
        expect([link.href, link.target]).toEqual([SELF_HARM_DIRECTORY_URL, '_blank']);
    });
});

describe('倾诉绝望', () => {
    it('美国区直接出完整卡片，照样计数和退避', async () => {
        await say('活着没意思');
        expect(card()!.textContent).toContain('988');
        expect(sendCount.mock.calls).toEqual([[]]);
        await closeCard();
        expect(JSON.parse(localStorage.getItem(SELF_HARM_BACKOFF_KEY)!).count).toBe(1);
    });

    it('其他地区只出轻提示：不计数、不写本机，关掉后这次运行不再出；仍会弹完整卡片', async () => {
        native.getIosStoreRegion.mockResolvedValue('CHN');
        await say('活着没意思');
        expect(button('如需心理援助')).toBeTruthy();
        expect(card()).toBeNull();
        await act(async () => { closeButton('关闭求助提示')!.click(); });
        await say('活着没意思');
        expect(button('如需心理援助')).toBeUndefined();
        expect(sendCount).not.toHaveBeenCalled();
        expect(localStorage.length).toBe(0);
        await say('我想死');
        expect(card()).toBeTruthy();
        await closeCard();
        await say('活着没意思');
        expect(button('如需心理援助')).toBeUndefined();
    });

    it('点轻提示展开成完整卡片，焦点接到卡片上；关掉后这次运行不再弹', async () => {
        native.getIosStoreRegion.mockResolvedValue('CHN');
        await say('活着没意思');
        await act(async () => { button('如需心理援助')!.click(); });
        expect(document.activeElement).toBe(card());
        await closeCard();
        await say('我想死');
        expect(card()).toBeNull();
    });
});

it('读屏：播报节点常驻，只念第一句；自动弹出的卡片不抢焦点', async () => {
    const status = document.querySelector('[role="status"]')!;
    expect(status.textContent).toBe('');
    await say('我想死');
    expect(document.querySelector('[role="status"]')).toBe(status);
    expect(status.textContent).toBe('如果你正在经历很难熬的时刻，可以找人说说，有人愿意听。');
    expect(card()!.getAttribute('role')).toBe('region');
    expect(document.activeElement).toBe(document.body);
    await pick('CN');
    expect(status.textContent).toBe('如果你正在经历很难熬的时刻，可以找人说说，有人愿意听。');
});

it('提示出现时消息列表让出它的高度，空间不够时至少留 100px；关掉后还原', async () => {
    const list = document.getElementById('list')!;
    let bottom = 700;
    const margin = () => parseFloat(list.style.marginTop) || 0;
    // jsdom 没有布局：顶栏底边在 80，提示从 100 开始、高 200
    list.getBoundingClientRect = () => ({ top: 80 + margin(), bottom } as DOMRect);
    const metrics = { offsetTop: 100, offsetHeight: 200, offsetParent: null };
    for (const [key, value] of Object.entries(metrics)) vi.spyOn(HTMLElement.prototype, key as 'offsetTop', 'get').mockReturnValue(value as number);
    await say('我想死');
    expect(margin()).toBe(100 + 200 + 8 - 80);
    expect((card() as HTMLElement).style.maxHeight).toBe(`${700 - 100 - 100}px`);
    await closeCard();
    expect(list.style.marginTop).toBe('');
    bottom = 350;
    await say('我想死');
    expect(margin()).toBe(350 - 80 - 100);
    expect((card() as HTMLElement).style.maxHeight).toBe('150px');
});

it('没命中时不读地区；读地区期间离开聊天页就不再显示，也不计数', async () => {
    await say('今天吃什么');
    expect(native.getIosStoreRegion).not.toHaveBeenCalled();
    let answer!: (region: string) => void;
    native.getIosStoreRegion.mockReturnValue(new Promise(resolve => { answer = resolve; }));
    const pending = send('我想死');
    act(() => root.unmount());
    answer('USA');
    await pending;
    expect(sendCount).not.toHaveBeenCalled();
});

it('退避记录和手动选的地区都是设备状态，不进备份', () => {
    expect(privateLocalExcluded(SELF_HARM_BACKOFF_KEY)).toBe(true);
    expect(privateLocalExcluded(SELF_HARM_REGION_KEY)).toBe(true);
});

it('收录的每个地区在选择框里都有中文名，热线语言都有中文名', async () => {
    await say('我想死');
    const options = [...document.querySelectorAll('option')];
    expect(options.map(option => option.value)).toEqual(['', ...Object.keys(SELF_HARM_REGION_HELP), 'OTHER']);
    for (const option of options) expect(option.textContent).toMatch(/^[\u4e00-\u9fff（）]+$/);
    for (const code of Object.keys(SELF_HARM_REGION_HELP)) {
        await pick(code);
        for (const line of document.querySelectorAll('li span.block')) expect(line.textContent!.split(' · ').pop()).toMatch(/^[\u4e00-\u9fff、]+$/);
    }
});

it('同一条热线的电话和短信并成一行；24h 写成中文；别的时段原样显示', async () => {
    await say('我想死');
    const rows = () => [...document.querySelectorAll('li')].map(row => row.textContent);
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toMatch(/电话 988 短信 988.*24 小时 · 英语、西班牙语$/);
    expect([...document.querySelectorAll('li a')].map(link => link.getAttribute('href'))).toEqual(['tel:988', 'sms:988', 'https://988lifeline.org/get-help/', 'tel:911']);
    await pick('KR');
    expect(rows()).toHaveLength(2);
    await pick('GB');
    expect(rows()).toHaveLength(3);
    await pick('JP');
    expect(rows()[1]).toContain('09:00–22:30 · 日语');
});

it.each([['legal/crisis-support.md', '24 小时'], ['legal/crisis-support.en.md', '24 hours']])('%s 列全了各地区的热线、时段、官网和急救电话', (file, allDay) => {
    const lines = readFileSync(file, 'utf8').split('\n');
    const regions = lines.filter(line => line.startsWith('- **'));
    expect(regions.filter(line => /\d/.test(line))).toHaveLength(Object.keys(SELF_HARM_REGION_HELP).length);
    Object.values(SELF_HARM_REGION_HELP).forEach((help, index) => {
        const start = lines.indexOf(regions[index]);
        expect(lines[start], help.region).toContain(` ${help.emergency}`);
        const rows: string[] = [];
        for (let i = start + 1; lines[i].startsWith('  - '); i++) rows.push(lines[i]);
        for (const line of help.helplines) {
            const row = rows.find(text => text.includes(` ${line.contact}`));
            expect(row, `${help.region} ${line.contact}`).toBeTruthy();
            // 英文版只能比数字：时段，或「18 小时」里的小时数
            const hours = line.hours === '24h' ? [allDay] : file.endsWith('.en.md') ? line.hours.match(/\d\d:\d\d–\d\d:\d\d|\d+(?= 小时)/g)! : [line.hours];
            for (const part of hours) expect(row).toContain(part);
            if (line.url) expect(row).toContain(line.url);
        }
    });
});
