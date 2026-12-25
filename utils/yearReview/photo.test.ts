// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { CharacterProfile } from '../../types';
import { petPortrait, photoMembers, type YearPhoto } from './photo';
import YearPhotoScene from '../../components/yearReview/YearPhotoScene';
import YearPhotoEditor from '../../components/yearReview/YearPhotoEditor';

const { ensemble, release } = vi.hoisted(() => ({ ensemble: vi.fn(), release: vi.fn() }));
vi.mock('../desktopPet/runtime', () => ({
    loadPetRuntime: async () => ({ mountPetEnsemble: ensemble }),
}));
vi.mock('../../utils/analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('../../context/OSContext', () => ({
    useOS: () => ({
        characters: [
            { id: 'a', name: '甲', sprites: { chibi: '/a.png' } },
            { id: 'b', name: '乙', chibiStudio: { vectorPet: { img: '/b.png', project: { id: 'b' }, updatedAt: 1 } } },
        ],
        userProfile: { name: '我', chibiStudio: { vectorPet: { img: '/self.png', project: { id: 'self' }, updatedAt: 1 } }, vrState: { chibi: { img: '/user.png' } } },
    }),
}));

it('桌宠选项只读取本人的桌宠造型，静态手办和头像不重复列入', () => {
    const char = { id: 'a', name: '甲', avatar: '/avatar.png' } as CharacterProfile;
    expect(petPortrait(char)).toBeUndefined();
    const still = { ...char, sprites: { chibi: 'blobref:figure' } };
    expect(petPortrait(still)).toBeUndefined();
    const vector = { ...still, chibiStudio: { ...still.chibiStudio, vectorPet: { img: '/pet.png', project: { id: 'pet' }, updatedAt: 1 } } };
    expect(petPortrait(vector)?.project).toBe(vector.chibiStudio.vectorPet.project);
    const unsaved = { ...vector, chibiStudio: { vectorPet: { project: { id: 'no-thumb' }, updatedAt: 1 } } };
    expect(petPortrait(unsaved)).toMatchObject({ project: { id: 'no-thumb' }, look: { label: '桌宠', src: '' } });
    expect(petPortrait(vector)?.look).toEqual({ label: '桌宠', src: '/pet.png' });
});

it('只有本人和角色两个位置，可独立选桌宠、手办或不出镜，返回不改已应用的合影', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const root = createRoot(host);
    const onApply = vi.fn();
    const onCancel = vi.fn();
    const render = (photo: YearPhoto, key: string, preferredId = 'a', opening = false) => act(() => {
        root.render(React.createElement(YearPhotoEditor, { key, photo, preferredId, opening, onApply, onCancel }));
    });
    const click = (name: string) => act(() => {
        const item = Array.from(host.querySelectorAll('button')).find(b =>
            (b.getAttribute('aria-label') || b.textContent?.replace('✓', '')) === name);
        if (!item) throw Error(name);
        item.click();
    });
    try {
        render({}, 'opening', 'b', true);
        expect(host.querySelector('h1')?.textContent).toBe('选择你们的形象');
        expect(host.querySelector('select')).toBeNull();
        click('一起翻开 2026');
        expect(photoMembers(onApply.mock.calls[0][0]).map(m => m.figure.id)).toEqual(['user','char-b']);
        click('跳过');
        expect(onApply.mock.calls[1][0]).toEqual({});
        onApply.mockClear();
        render({}, 'empty', 'b');
        click('完成');
        expect(photoMembers(onApply.mock.calls[0][0])).toEqual([]);
        expect(Array.from(host.querySelectorAll('button')).some(b => !b.hasAttribute('aria-label') && b.textContent === '桌宠')).toBe(false);
        click('我 桌宠');
        click('乙 的形象');
        click('乙 桌宠');
        click('完成');
        const pair = onApply.mock.calls[1][0];
        expect(photoMembers(pair).map(m => [m.figure.id, m.figure.project?.id])).toEqual([['user', 'self'], ['char-b', 'b']]);
        expect(photoMembers({ ...pair, pet: pair.char })).toHaveLength(2);
        click('不出镜');
        click('完成');
        expect(photoMembers(onApply.mock.calls[2][0]).map(m => m.slot)).toEqual(['user']);
        onApply.mockClear();
        render({}, 'reset');
        click('我 我的手办');
        click('甲 的形象');
        click('甲 小小窝');
        click('完成');
        const saved = onApply.mock.calls[0][0];
        expect(photoMembers(saved).map(m => m.figure.look.src)).toEqual(['/user.png', '/a.png']);
        render(saved, 'edit');
        click('不出镜');
        click('返回');
        expect(onCancel).toHaveBeenCalledOnce();
        expect(onApply).toHaveBeenCalledOnce();
        expect(photoMembers(saved)).toHaveLength(2);
        render(saved, 'confirm');
        click('不出镜');
        click('完成');
        expect(photoMembers(onApply.mock.calls[1][0]).map(m => m.slot)).toEqual(['char']);
    } finally {
        act(() => root.unmount());
        vi.unstubAllGlobals();
    }
});

it('章节动作与两份桌宠工程分开传递，切换页面时释放上一对播放器', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    ensemble.mockClear().mockResolvedValue(release);
    const root = createRoot(document.createElement('div'));
    const figure = (id: string) => ({ id, name: id, project: { id }, look: { label: '桌宠', src: '/pet.png' } });
    const photo = { user: figure('user'), char: figure('char-b') };
    try {
        for (const [page, action] of [['total', 'chat'], ['hours', 'sleep'], ['memory', 'stars'], ['letter', 'letter']] as const) {
            await act(async () => { root.render(React.createElement(YearPhotoScene, { photo, page, compact: true })); });
            const [host, projects, motion] = ensemble.mock.calls.at(-1)!;
            expect(host.dataset.gesture).toBe(action);
            expect(projects).toEqual([photo.user.project, photo.char.project]);
            expect(motion).toBe('yearPhoto');
        }
        expect(ensemble).toHaveBeenCalledTimes(4);
    } finally {
        act(() => root.unmount());
        vi.unstubAllGlobals();
    }
    expect(release).toHaveBeenCalledTimes(4);
});

it('点顶部小人从头重播刚才的动作，不重建桌宠播放器，拖拽不误触', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    ensemble.mockClear().mockResolvedValue(release);
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const figure = (id: string) => ({ id, name: id, project: { id }, look: { label: '桌宠', src: '/pet.png' } });
    const photo = { user: figure('user'), char: figure('char-b') };
    try {
        await act(async () => { root.render(React.createElement(YearPhotoScene, { photo, page: 'cover', open: true })); });
        const scene = host.querySelector<HTMLElement>('.yr-scene')!;
        expect(scene.hasAttribute('data-no-turn')).toBe(true);
        const petHost = ensemble.mock.calls[0][0] as HTMLElement;
        const tap = (clientX: number) => act(() => {
            scene.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX, clientY: 60 }));
        });
        tap(80);
        expect(scene.dataset.pokeLeft).toBe('a');
        expect(scene.dataset.pokeRight).toBe('a');
        expect(petHost.dataset.poke).toBe('replay:1');
        // 再点一次：翻转并递增值重播，不重跑 mountPetEnsemble
        tap(220);
        expect(scene.dataset.pokeLeft).toBe('b');
        expect(scene.dataset.pokeRight).toBe('b');
        expect(petHost.dataset.poke).toBe('replay:2');
        expect(ensemble).toHaveBeenCalledTimes(1);
        // 滑动超过 10px 不触发重播
        act(() => {
            scene.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 220, clientY: 60 }));
            scene.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 120, clientY: 60 }));
        });
        expect(petHost.dataset.poke).toBe('replay:2');
    } finally {
        act(() => root.unmount());
        host.remove();
        vi.unstubAllGlobals();
    }
});
