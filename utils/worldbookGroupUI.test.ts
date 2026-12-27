// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Worldbook } from '../types';
import { File as NodeFile } from 'node:buffer';
import JSZip from 'jszip';
import { parseStandardWorldbook, serializeSullyWorldbook } from './worldbook';

const trackEventMock = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({
    worldbooks: [] as Worldbook[],
}));

const osMock = vi.hoisted(() => ({
    closeApp: vi.fn(),
    get worldbooks() { return state.worldbooks; },
    addWorldbook: vi.fn((book: Worldbook) => { state.worldbooks = [...state.worldbooks, book]; }),
    updateWorldbook: vi.fn(async (id: string, patch: Partial<Worldbook>) => {
        state.worldbooks = state.worldbooks.map(wb => wb.id === id ? { ...wb, ...patch } : wb);
    }),
    updateWorldbooks: vi.fn(async (ids: string[], patch: Partial<Worldbook>) => {
        const target = new Set(ids);
        state.worldbooks = state.worldbooks.map(wb => target.has(wb.id) ? { ...wb, ...patch } : wb);
    }),
    deleteWorldbook: vi.fn(async (id: string) => {
        state.worldbooks = state.worldbooks.filter(wb => wb.id !== id);
    }),
    deleteWorldbooks: vi.fn(async (ids: string[]) => {
        const target = new Set(ids);
        state.worldbooks = state.worldbooks.filter(wb => !target.has(wb.id));
    }),
    addToast: vi.fn(),
    registerBackHandler: vi.fn(() => () => {}),
}));

vi.mock('../context/OSContext', () => ({ useOS: () => osMock }));
vi.mock('../utils/appShortcutLaunch', () => ({ useAppShortcut: () => {} }));
vi.mock('../utils/analytics', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../utils/analytics')>()),
    trackEvent: trackEventMock,
}));

import WorldbookApp from '../apps/WorldbookApp';

const makeEntry = (id: string, category: string, extra: Partial<Worldbook> = {}): Worldbook => ({
    id,
    title: `词条-${id}`,
    content: `正文-${id}`,
    category,
    createdAt: 1000,
    updatedAt: 1000,
    constant: true,
    disable: false,
    ...extra,
});

describe('WorldbookApp 分组与全开全关交互', () => {
    let host: HTMLDivElement;
    let root: Root;

    const renderApp = async () => {
        await act(async () => {
            root.render(React.createElement(WorldbookApp));
        });
    };

    const setInputValue = async (input: HTMLInputElement, value: string) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        await act(async () => {
            setter?.call(input, value);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
        });
    };

    beforeEach(() => {
        vi.clearAllMocks();
        (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
        state.worldbooks = [
            makeEntry('a1', '世界书A'),
            makeEntry('a2', '世界书A', { disable: true, title: '作者分割线' }),
            makeEntry('b1', '世界书B'),
            makeEntry('c1', '世界书C'),
        ];
        host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
    });

    afterEach(async () => {
        await act(async () => root.unmount());
        host.remove();
        document.body.innerHTML = '';
    });

    const importFile = async (file: NodeFile) => {
        const input = host.querySelector<HTMLInputElement>('input[type=file]')!;
        Object.defineProperty(input, 'files', { configurable: true, value: [file] });
        const before = trackEventMock.mock.calls.length;
        await act(async () => {
            input.dispatchEvent(new Event('change', { bubbles: true }));
            await vi.waitFor(() => expect(trackEventMock.mock.calls.slice(before).some(([name]) =>
                name === '打开世界书编辑页' || name === '世界书文档导入')).toBe(true));
        });
    };

    const clickButton = async (label: string) => {
        const button = Array.from(host.querySelectorAll('button')).find(item => item.textContent === label);
        expect(button).toBeDefined();
        await act(async () => { button!.click(); });
    };

    it('搜索时全选只选命中的词条，删除前说明有多少条不在结果里', async () => {
        state.worldbooks = Array.from({ length: 12 }, (_, i) => makeEntry(`n${i}`, i < 6 ? '森林志' : '海洋志', { content: i === 7 ? '灯塔的由来' : '其他' }));
        await renderApp();
        const search = () => host.querySelector<HTMLInputElement>('input[aria-label="搜索世界书"]')!;
        await setInputValue(search(), '灯塔');
        expect(host.textContent).toContain('共 1 条词条');
        expect(host.textContent).toContain('海洋志');

        await clickButton('管理');
        await clickButton('全选');
        await setInputValue(search(), '森林');
        await clickButton('全选');
        expect(host.textContent).toContain('已选 7 / 12');
        await clickButton(' 删除');
        const dialog = Array.from(document.querySelectorAll('button')).find(item => item.textContent === '删除' && !host.contains(item))!;
        expect(document.body.textContent).toContain('其中 1 条不在当前搜索结果中');
        await act(async () => { dialog.click(); });
        expect(osMock.deleteWorldbooks.mock.calls[0][0].sort()).toEqual(['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n7']);
    });

    it('点开搜索结果进编辑页，返回后关键词还在', async () => {
        state.worldbooks = Array.from({ length: 12 }, (_, i) => makeEntry(`n${i}`, '森林志', { content: i === 7 ? '灯塔的由来' : '其他' }));
        await renderApp();
        await setInputValue(host.querySelector<HTMLInputElement>('input[aria-label="搜索世界书"]')!, '灯塔');
        await act(async () => { Array.from(host.querySelectorAll('button')).find(item => item.textContent?.includes('词条-n7'))!.click(); });
        expect(host.querySelector('textarea')?.value).toBe('灯塔的由来');
        await clickButton('取消');
        expect(host.querySelector<HTMLInputElement>('input[aria-label="搜索世界书"]')!.value).toBe('灯塔');
        expect(host.textContent).toContain('共 1 条词条');
    });

    it.each(['TXT', 'DOCX'])('%s 只填正文，取消不写库，自行命名后保存并可导出恢复', async format => {
        await renderApp();
        const content = '私有第一段\n私有第二段';
        const filename = '私人草稿.' + format.toLowerCase();
        const zip = new JSZip().file('word/document.xml',
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
            content.split('\n').map(line => '<w:p><w:r><w:t>' + line + '</w:t></w:r></w:p>').join('') +
            '</w:body></w:document>');
        const file = new NodeFile([format === 'TXT' ? content : await zip.generateAsync({ type: 'nodebuffer' })], filename);
        await importFile(file);
        expect(host.querySelector('textarea')?.value).toBe(content);
        expect(Array.from(host.querySelectorAll<HTMLInputElement>('input[placeholder^="例如"]')).map(input => input.value)).toEqual(['', '']);
        expect(osMock.addWorldbook).not.toHaveBeenCalled();
        await clickButton('取消');
        expect(osMock.addWorldbook).not.toHaveBeenCalled();
        expect(trackEventMock).toHaveBeenCalledWith('世界书文档导入', { 格式: format, 结果: '放弃' });
        await importFile(file);
        await setInputValue(host.querySelector<HTMLInputElement>('input[placeholder*="魔法体系"]')!, '自己的标题');
        await setInputValue(host.querySelector<HTMLInputElement>('input[placeholder*="赛博世界观"]')!, '自己的书');
        await clickButton('保存');
        expect(osMock.addWorldbook).toHaveBeenCalledTimes(1);
        const saved = state.worldbooks.at(-1)!;
        expect(saved).toMatchObject({ title: '自己的标题', category: '自己的书', content, key: [] });
        expect(parseStandardWorldbook(serializeSullyWorldbook([saved]), '恢复')[0]).toMatchObject({ title: saved.title, content, key: [] });
        expect(trackEventMock).toHaveBeenCalledWith('世界书文档导入', { 格式: format, 结果: '保存' });
        const events = JSON.stringify(trackEventMock.mock.calls);
        for (const privateValue of [filename, saved.title, saved.category, '私有第一段']) expect(events).not.toContain(privateValue);
    });

    it('空文本和损坏的 Word 文件留在书库并提示失败', async () => {
        await renderApp();
        for (const [name, value, format, reason] of [
            ['empty.txt', '   ', 'TXT', '无正文'],
            ['broken.docx', 'invalid', 'DOCX', '读取失败'],
        ]) {
            await importFile(new NodeFile([value], name));
            expect(osMock.addToast).toHaveBeenLastCalledWith(expect.any(String), 'error');
            expect(trackEventMock).toHaveBeenCalledWith('世界书文档导入', { 格式: format, 结果: '失败', 原因: reason });
            expect(host.querySelector('textarea')).toBeNull();
        }
        expect(osMock.addWorldbook).not.toHaveBeenCalled();
    });

    it('写入失败保留手填标题和正文，重试成功才记为已导入', async () => {
        await renderApp();
        await importFile(new NodeFile(['保留这段正文'], 'draft.txt'));
        await setInputValue(host.querySelector<HTMLInputElement>('input[placeholder*="魔法体系"]')!, '重试标题');
        osMock.addWorldbook.mockImplementationOnce(() => { throw new Error('写入失败'); });
        await clickButton('保存');
        expect(host.querySelector('textarea')?.value).toBe('保留这段正文');
        expect(trackEventMock).not.toHaveBeenCalledWith('导入世界书文件');
        await clickButton('保存');
        expect(state.worldbooks.at(-1)).toMatchObject({ title: '重试标题', content: '保留这段正文' });
        expect(trackEventMock).toHaveBeenCalledWith('导入世界书文件');
    });

    it('未建分组时不套未分组外框；建组后支持整组全开全关、组内单本微调与安全解散', async () => {
        await renderApp();

        // 1) 未建分组时不显示「未分组」外层壳，但每本世界书已有整书开关
        expect(document.querySelector('[data-worldbook-outer-group]')).toBeNull();
        expect(document.querySelector('[role="switch"][aria-label="启用世界书 世界书A"]')?.getAttribute('aria-checked')).toBe('true');

        // 2) 点击顶部「分组」按钮，把 世界书A 与 世界书B 归入「AB组」
        const openGroupBtn = Array.from(document.querySelectorAll('button')).find(btn => btn.textContent?.trim() === '分组');
        expect(openGroupBtn).toBeTruthy();
        await act(async () => { openGroupBtn!.click(); });

        const groupNameInput = document.querySelector('input[aria-label="外层分组名称"]') as HTMLInputElement;
        expect(groupNameInput).toBeTruthy();
        await setInputValue(groupNameInput, 'AB组');

        const checkBook = async (cat: string) => {
            const box = document.querySelector(`[data-group-pick-book="${cat}"]`) as HTMLElement;
            expect(box).toBeTruthy();
            await act(async () => { box.click(); });
        };
        await checkBook('世界书A');
        await checkBook('世界书B');

        const saveGroupBtn = Array.from(document.querySelectorAll('button')).find(btn => btn.textContent?.trim() === '保存分组');
        expect(saveGroupBtn).toBeTruthy();
        await act(async () => { saveGroupBtn!.click(); });
        await renderApp();

        expect(document.querySelector('[data-worldbook-outer-group="AB组"]')).toBeTruthy();
        expect(document.querySelector('[data-worldbook-outer-group="未分组"]')).toBeTruthy();
        expect(trackEventMock).toHaveBeenCalledWith('保存世界书分组', { 动作: '新建' });
        expect(JSON.stringify(trackEventMock.mock.calls)).not.toContain('AB组');

        // 3) 点击「AB组」总开关：同时关闭 世界书A 和 世界书B，但不改动 a2 词条自身的 disable
        const abSwitch = document.querySelector('[role="switch"][aria-label="启用分组 AB组"]') as HTMLElement;
        expect(abSwitch?.getAttribute('aria-checked')).toBe('true');
        await act(async () => { abSwitch.click(); });
        await renderApp();

        expect(state.worldbooks.filter(wb => wb.group === 'AB组').every(wb => wb.bookDisabled === true)).toBe(true);
        expect(state.worldbooks.find(wb => wb.id === 'a1')?.disable).toBe(false);
        expect(state.worldbooks.find(wb => wb.id === 'a2')?.disable).toBe(true);
        expect(state.worldbooks.find(wb => wb.id === 'c1')?.bookDisabled).toBeUndefined();
        expect(document.querySelector('[role="switch"][aria-label="启用分组 AB组"]')?.getAttribute('aria-checked')).toBe('false');

        // 再点「AB组」总开关：同时重新开启 世界书A 和 世界书B，作者分割线 a2 仍然停用
        await act(async () => {
            (document.querySelector('[role="switch"][aria-label="启用分组 AB组"]') as HTMLElement).click();
        });
        await renderApp();
        expect(state.worldbooks.filter(wb => wb.group === 'AB组').every(wb => wb.bookDisabled === false)).toBe(true);
        expect(state.worldbooks.find(wb => wb.id === 'a2')?.disable).toBe(true);

        // 4) 组内单独关闭「世界书B」：世界书A 保持开启，AB组总开关仍为开启（再点会整组全关）
        await act(async () => {
            (document.querySelector('[role="switch"][aria-label="启用世界书 世界书B"]') as HTMLElement).click();
        });
        await renderApp();
        expect(state.worldbooks.find(wb => wb.id === 'a1')?.bookDisabled).toBe(false);
        expect(state.worldbooks.find(wb => wb.id === 'b1')?.bookDisabled).toBe(true);
        expect(document.querySelector('[role="switch"][aria-label="启用分组 AB组"]')?.getAttribute('aria-checked')).toBe('true');

        // 5) 解散「AB组」：取消确认时不改动、不埋点；确认后退回未分组且不删除任何世界书
        trackEventMock.mockClear();
        const dissolveBtn = document.querySelector('[data-dissolve-group="AB组"]') as HTMLElement;
        expect(dissolveBtn).toBeTruthy();
        await act(async () => { dissolveBtn.click(); });

        const cancelBtn = Array.from(document.querySelectorAll('button')).find(btn => btn.textContent?.trim() === '取消');
        expect(cancelBtn).toBeTruthy();
        await act(async () => { cancelBtn!.click(); });
        expect(state.worldbooks.filter(wb => wb.group === 'AB组').length).toBe(3);
        expect(trackEventMock).not.toHaveBeenCalled();

        await act(async () => { dissolveBtn.click(); });
        const confirmBtn = Array.from(document.querySelectorAll('button')).find(btn => btn.textContent?.trim() === '确认解散');
        expect(confirmBtn).toBeTruthy();
        await act(async () => { confirmBtn!.click(); });
        await renderApp();

        expect(state.worldbooks).toHaveLength(4);
        expect(state.worldbooks.every(wb => wb.group === undefined)).toBe(true);
        expect(document.querySelector('[data-worldbook-outer-group]')).toBeNull();
        expect(trackEventMock).toHaveBeenCalledWith('保存世界书分组', { 动作: '解散' });
    });
});
