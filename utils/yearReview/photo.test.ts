// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { CharacterProfile } from '../../types';
import { petPortrait, photoMembers, type YearPhoto } from './photo';
import YearPhotoEditor from '../../components/yearReview/YearPhotoEditor';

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

it('保留桌宠工程和静态手办，不拿头像填空', () => {
    const char = { id: 'a', name: '甲', avatar: '/avatar.png' } as CharacterProfile;
    expect(petPortrait(char)).toBeUndefined();
    const still = { ...char, sprites: { chibi: 'blobref:figure' } };
    expect(petPortrait(still)?.look.src).toBe('blobref:figure');
    const vector = { ...still, chibiStudio: { ...still.chibiStudio, vectorPet: { img: '/pet.png', project: { id: 'pet' }, updatedAt: 1 } } };
    expect(petPortrait(vector)?.project).toBe(vector.chibiStudio.vectorPet.project);
    const unsaved = { ...vector, chibiStudio: { vectorPet: { project: { id: 'no-thumb' }, updatedAt: 1 } } };
    expect(petPortrait(unsaved)).toMatchObject({ project: { id: 'no-thumb' }, look: { label: '桌宠', src: '' } });
    expect(petPortrait(vector)?.look).toEqual({ label: '桌宠', src: '/pet.png' });
});

it('三项均可留空，分别选入、取消出镜、返回不改已应用的合影', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const root = createRoot(host);
    const onApply = vi.fn();
    const onCancel = vi.fn();
    const render = (photo: YearPhoto, key: string) => act(() => {
        root.render(React.createElement(YearPhotoEditor, { key, photo, onApply, onCancel }));
    });
    const click = (name: string) => act(() => {
        const item = Array.from(host.querySelectorAll('button')).find(b =>
            (b.getAttribute('aria-label') || b.textContent?.replace('✓', '')) === name);
        if (!item) throw Error(name);
        item.click();
    });
    try {
        render({}, 'empty');
        click('完成');
        expect(photoMembers(onApply.mock.calls[0][0])).toEqual([]);
        click('我 桌宠');
        click('角色形象');
        const select = host.querySelector('select')!;
        act(() => { select.value = 'char-b'; select.dispatchEvent(new Event('change', { bubbles: true })); });
        click('乙 桌宠');
        click('完成');
        expect(photoMembers(onApply.mock.calls[1][0]).map(m => m.figure.project?.id)).toEqual(['self', 'b']);
        onApply.mockClear();
        render({}, 'reset');
        click('完成');
        click('我 我的手办');
        click('角色形象');
        click('甲 小小窝');
        click('桌宠');
        click('乙 桌宠');
        click('完成');
        const saved = onApply.mock.calls[1][0];
        expect(photoMembers(saved).map(m => m.figure.look.src)).toEqual(['/user.png', '/a.png', '/b.png']);
        render(saved, 'edit');
        click('不出镜');
        click('返回');
        expect(onCancel).toHaveBeenCalledOnce();
        expect(onApply).toHaveBeenCalledTimes(2);
        expect(photoMembers(saved)).toHaveLength(3);
        click('完成');
        expect(photoMembers(onApply.mock.calls[2][0]).map(m => m.slot)).toEqual(['char', 'pet']);
    } finally {
        act(() => root.unmount());
        vi.unstubAllGlobals();
    }
});
