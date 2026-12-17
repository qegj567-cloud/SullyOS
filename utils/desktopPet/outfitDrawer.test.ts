// @vitest-environment jsdom
import {act, createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, expect, it, vi} from 'vitest';
import {PetOutfitDrawer} from '../../components/desktopPet/PetOutfitDrawer';
import type {CharacterProfile} from '../../types';

const runtime = vi.hoisted(() => ({listQuickVectorLooks: vi.fn(), seedQuickVectorProject: vi.fn()}));
vi.mock('@phosphor-icons/react', () => ({Sparkle: () => null, X: () => null}));
vi.mock('./runtime', () => ({loadPetRuntime: async () => runtime}));
vi.mock('./saveLook', () => ({saveVectorPet: async () => ({img: 'ok'}), lookSaveMessage: String}));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it('试衣间只画可见卡片，筛选时复用预览，换人、换造型和关闭时丢弃旧图', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    let show!: (image: Element) => void;
    vi.stubGlobal('IntersectionObserver', class {
        constructor(notify: (entries: unknown[]) => void) {
            show = target => notify([{target, isIntersecting: true}]);
        }
        observe() {}
        disconnect() {}
    });
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const preview = vi.fn(async () => 'new.png');
    const cards = [
        {name: '白帆', body: '01', style: '甜美', preview},
        {name: '西服', body: '01', style: '帅气', preview: vi.fn()},
    ];
    runtime.listQuickVectorLooks.mockResolvedValue(cards);
    const host = document.createElement('div'), root = createRoot(host);
    const project = {figure: {body: '01'}};
    const render = (id: string, open = true, base = project) => act(async () => {
        const char: CharacterProfile = {
            id, name: id, avatar: '', description: '', systemPrompt: '', memories: [],
            chibiStudio: {vectorPet: {project: base, updatedAt: 1}},
        };
        root.render(createElement(PetOutfitDrawer, {char, open, onClose: vi.fn(), onError: vi.fn(), onApplied: vi.fn()}));
    });
    const click = (text: string) => act(async () => {
        [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === text)!.click();
    });
    const image = () => host.querySelector('img')!;
    const reveal = () => act(async () => show(image()));
    try {
        await render('a');
        expect(preview).not.toHaveBeenCalled();
        let finish!: (src: string) => void;
        preview.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        await reveal();
        await click('帅气');
        await click('甜美');
        await reveal();
        await act(async () => finish('first.png'));
        expect(image().getAttribute('src')).toBe('first.png');
        await click('帅气');
        await click('全部');
        await reveal();
        expect(image().getAttribute('src')).toBe('first.png');
        expect(preview).toHaveBeenCalledOnce();
        expect(cards[1].preview).not.toHaveBeenCalled();

        await click('02 小巧');
        expect(image().hasAttribute('src')).toBe(false);
        preview.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        await reveal();
        await render('b');
        await reveal();
        await act(async () => finish('stale.png'));
        expect(image().getAttribute('src')).toBe('new.png');
        await act(async () => host.querySelector('input')!.click());
        await reveal();
        expect(preview).toHaveBeenLastCalledWith(project, {body: '01', seed: 'b', resetFace: true});
        await render('b', true, {...project});
        await reveal();
        await render('b', false);
        await render('b');
        await reveal();
        expect(preview).toHaveBeenCalledTimes(6);
        await click('甜美');
        await click('白帆');
        expect(runtime.seedQuickVectorProject.mock.calls[0][3]).toBe(cards);
        expect(cancelAnimationFrame).toHaveBeenCalled();
    } finally {
        act(() => root.unmount());
    }
});
