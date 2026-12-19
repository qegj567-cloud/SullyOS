// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PetChatCard from '../../components/desktopPet/PetChatCard';
import { LANDMARKS } from './islands';

const { pose, share } = vi.hoisted(() => ({
    pose: vi.fn(async (host: Element) => host.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'))),
    share: vi.fn(async () => 'cancelled'),
}));
vi.mock('../../context/OSContext', () => ({
    useOS: () => ({
        characters: [{ id: 'a', name: '梨', chibiStudio: { vectorPet: { project: { figure: { body: '01' } } } } }],
        userProfile: { name: '我' }, addToast: vi.fn(),
    }),
}));
vi.mock('./runtime', async original => ({ ...await original<object>(), loadPetRuntime: async () => ({ postcardPose: pose }) }));
vi.mock('@phosphor-icons/react', () => ({ ArrowsClockwise: () => null, DownloadSimple: () => null, X: () => null }));
vi.mock('./actions', () => ({ petEvent: vi.fn() }));
vi.mock('../shareExport', () => ({ shareOrDownloadBlob: share }));
vi.mock('../../components/desktopPet/AlbumLeaf', () => ({ default: () => null }));

const recipe = { s: LANDMARKS.findIndex(s => s.id === 'localhost_onsen'), c: ['a'], t: 10, v: 0, note: '带了一朵云回来' };
const data = { type: 'pet_postcard', title: '分享标题', text: '完整的分享摘要'.repeat(24), recipe };
let list: HTMLDivElement, root: Root;
let change: (entries: { target: Element; isIntersecting: boolean }[]) => void;
const unobserve = vi.fn(), disconnect = vi.fn();
beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('URL', class extends URL {
        static createObjectURL = () => 'blob:postcard';
        static revokeObjectURL = vi.fn();
    });
    vi.stubGlobal('IntersectionObserver', class {
        constructor(callback: typeof change) { change = callback; }
        observe() {}
        unobserve = unobserve;
        disconnect = disconnect;
    });
    list = document.body.appendChild(document.createElement('div'));
    list.className = 'sully-chat-messages';
    root = createRoot(list);
});
afterEach(() => {
    act(() => root.unmount());
    list.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

it('只在接近聊天视口时绘制一次，正面不在卡片外重复标题、寄语和分享摘要', async () => {
    const card = (id: number) => createElement(PetChatCard, { data: { ...data, recipe: { ...recipe, t: id } }, key: id });
    await act(async () => root.render([card(1), card(2)]));
    const [first, second] = list.querySelectorAll('.pet-chat-postcard');
    expect(list.querySelectorAll('.pet-chat-placeholder')).toHaveLength(2);
    expect(pose).not.toHaveBeenCalled();
    await act(async () => change([{ target: first, isIntersecting: true }, { target: second, isIntersecting: false }]));
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(pose).toHaveBeenCalledOnce();
    expect(unobserve).toHaveBeenCalledWith(first);
    expect(second.querySelector('svg')).toBeNull();
    const paper = first.querySelector('.sully-chat-card-media > svg');
    expect(paper?.textContent).toContain(recipe.note);
    expect(first.querySelector('p,h3,small')).toBeNull();
    expect(list.textContent).not.toContain(data.text);
    expect(list.textContent).not.toContain(data.title);
    const open = first.querySelector('button')!;
    expect(open.textContent).toBe('');
    expect(first.querySelectorAll('button')).toHaveLength(1);
    expect(document.querySelector('dialog')).toBeNull();
    first.setAttribute('data-selecting', 'true');
    act(() => open.click());
    expect(document.querySelector('dialog')).toBeNull();
    first.removeAttribute('data-selecting');
    act(() => open.click());
    const reader = document.querySelector('dialog.pet-postcard-reader')!;
    expect(list.contains(reader)).toBe(false);
    expect(document.documentElement.hasAttribute('data-sully-modal-open')).toBe(true);
    expect(reader.querySelector('img')?.src).toBe('blob:postcard');
    const zoom = reader.querySelector<HTMLButtonElement>('.pet-reader-picture')!;
    act(() => zoom.click());
    expect(zoom.getAttribute('aria-pressed')).toBe('true');
    const flip = reader.querySelector<HTMLButtonElement>('footer button')!;
    act(() => flip.click());
    expect(reader.querySelector('.pet-reader-note')?.textContent).toBe(recipe.note);
    expect(reader.querySelector('.pet-reader-souvenir')?.textContent).toContain(LANDMARKS[recipe.s].souvenir);
    act(() => flip.click());
    expect(reader.querySelector('img')).toBeTruthy();
    act(() => { reader.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(document.querySelector('dialog')).toBeNull();
    expect(document.documentElement.hasAttribute('data-sully-modal-open')).toBe(false);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:postcard');
    await act(async () => change([{ target: first, isIntersecting: false }, { target: first, isIntersecting: true }]));
    expect(first.querySelector('svg')).toBe(paper);
    expect(pose).toHaveBeenCalledOnce();
    await act(async () => root.render(null));
    expect(unobserve).toHaveBeenCalledWith(second);
    expect(disconnect).toHaveBeenCalledOnce();
});

it('无配方、无可用地标和借眼文字卡保持可读，只有一个摘要', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    for (const entry of [{ ...data, recipe: undefined }, { ...data, recipe: { ...recipe, s: 99999 } }, { ...data, type: 'pet_view_card' }]) {
        await act(async () => root.render(createElement(PetChatCard, { data: entry })));
        await act(async () => { await vi.dynamicImportSettled(); });
        expect(list.querySelectorAll('p')).toHaveLength(1);
        expect(list.querySelector('p')?.textContent).toBe(data.text);
        expect(list.querySelector('button,svg')).toBeNull();
    }
    expect(pose).not.toHaveBeenCalled();
    expect(list.textContent).toContain('借桌宠看了一眼');
});

it('插画加载失败时显示一次摘要，后续卡面更新可以恢复绘制', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    vi.spyOn(DOMParser.prototype, 'parseFromString').mockImplementationOnce(() => { throw Error('unavailable'); });
    await act(async () => root.render(createElement(PetChatCard, { data })));
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(list.querySelector('.pet-chat-summary p')?.textContent).toBe(data.text);
    expect(list.querySelector('.pet-postcard')?.hasAttribute('hidden')).toBe(true);
    const updated = { ...data, recipe: { ...recipe, note: '我在等你' } };
    await act(async () => root.render(createElement(PetChatCard, { data: updated })));
    expect(list.querySelector('.pet-chat-summary')).toBeNull();
    expect(list.querySelector('.pet-postcard svg')?.textContent).toContain(updated.recipe.note);
    expect(list.querySelector('.pet-postcard')?.hasAttribute('hidden')).toBe(false);
});

it('没有 Image.decode 时保留 SVG 并通过 onload 导出完整分辨率', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    vi.stubGlobal('Image', class {
        onload?: () => void;
        set src(_value: string) { this.onload?.(); }
    });
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({ drawImage }) as any);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(new Blob(['png'])));
    await act(async () => root.render(createElement(PetChatCard, { data })));
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(list.querySelector('.pet-postcard svg')).toBeTruthy();
    act(() => list.querySelector('button')!.click());
    const reader = document.querySelector('dialog.pet-postcard-reader')!;
    await act(async () => reader.querySelectorAll<HTMLButtonElement>('footer button')[1].click());
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1760, 880);
    expect(share).toHaveBeenCalledOnce();
    expect(URL.revokeObjectURL).toHaveBeenCalledOnce();
    act(() => reader.querySelector<HTMLButtonElement>('header button')!.click());
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
});
