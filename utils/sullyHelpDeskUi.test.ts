// @vitest-environment jsdom
// 使用帮助：回复期间切到别的主题，答完再切回来能看到答复。
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SullyHelpDesk } from '../components/SullyHelpDesk';
import * as desk from './sullyHelpDesk';
import { settleTurns } from './testSettle';

const os = vi.hoisted(() => ({ characters: [{ id: 'c1', name: '角色', avatar: '' }], activeCharacterId: 'c1', userProfile: { name: '小明' }, apiConfig: { baseUrl: 'https://llm.test/v1', apiKey: 'k', model: 'm' }, addToast: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS: () => os }));
vi.mock('./sullyHelpSettings', () => ({ readHelpDeskSettings: async () => null }));
vi.mock('./sullyHelpDesk', async original => ({ ...await original<typeof desk>(), askSullyHelpDesk: vi.fn() }));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollTo = () => {}; // jsdom 没有实现
let host: HTMLDivElement, root: Root;
const settle = () => act(settleTurns);
const press = async (text: string) => {
    const node = [...document.querySelectorAll('button')].find(item => (item.getAttribute('aria-label') || item.textContent || '').includes(text));
    expect(node, text).toBeTruthy(); await act(async () => node!.click()); await settle();
};

beforeEach(async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await act(async () => root.render(createElement(SullyHelpDesk, { knowledge: {} as any }))); await settle();
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('回复期间换主题，答完切回来能看到答复', async () => {
    let answer!: (text: string) => void;
    vi.mocked(desk.askSullyHelpDesk).mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
    const input = host.querySelector('textarea')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, '怎么换壁纸'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    await press('发送'); await press('回复');
    expect(desk.askSullyHelpDesk).toHaveBeenCalledOnce();
    await press('功能目录');
    await act(async () => host.querySelector<HTMLButtonElement>('.s11-catalog-row')!.click()); await settle();
    expect(host.textContent).not.toContain('怎么换壁纸');
    await act(async () => answer('去外观里换。')); await settle();
    await press('最近咨询'); await press('去外观里换。');
    expect([...host.querySelectorAll('.s11-bubble')].map(item => item.textContent)).toEqual(['怎么换壁纸', '去外观里换。']);
});
