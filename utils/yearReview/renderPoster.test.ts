// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { renderYearPoster } from './renderPoster';

const portrait = vi.hoisted(() => vi.fn());
vi.mock('../desktopPet/runtime', () => ({ loadPetRuntime: async () => ({ exportPetPortrait: portrait }) }));

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

it('海报独立于屏幕宽度，优先用高清图，缺部件时只回退对应人物，释放临时 URL', async () => {
    const canvas = { beginPath: vi.fn(), ellipse: vi.fn(), fill: vi.fn(), drawImage: vi.fn(), scale: vi.fn(), translate: vi.fn() };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(canvas as unknown as CanvasRenderingContext2D);
    const revoke = vi.fn();
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:poster'), revokeObjectURL: revoke });
    vi.stubGlobal('Image', class { async decode() {} });
    const poster = document.createElement('article');
    poster.innerHTML = '<svg width="1080" height="1620"></svg><div class="yr-scene"></div>';
    Object.defineProperty(poster, 'offsetWidth', { value: 300 });
    const art = poster.querySelector('svg')!;
    for (const key of ['width', 'height']) Object.defineProperty(art, key, { value: { baseVal: { value: Number(art.getAttribute(key)) } } });
    vi.spyOn(art, 'cloneNode').mockReturnValue(art);
    const scene = poster.querySelector('.yr-scene')!;
    const still = () => {
        const figure = document.createElement('div');
        figure.className = 'yr-figure';
        const img = document.createElement('img');
        Object.defineProperties(img, { naturalWidth: { value: 192 }, offsetWidth: { value: 102 }, offsetHeight: { value: 102 } });
        figure.append(img);
        scene.append(figure);
        return img;
    };
    const userImage = still(), charImage = still();
    portrait.mockResolvedValueOnce(new Blob()).mockRejectedValueOnce(Error('missing artwork'));
    const person = (id: string) => ({ id, name: id, look: { label: '桌宠', src: '/thumb' }, project: { id } });
    const result = await renderYearPoster(poster, { user: person('user'), char: person('char') });
    expect([result.width, result.height]).toEqual([1080, 1620]);
    expect(canvas.scale).toHaveBeenCalledWith(3.6, 3.6);
    expect(portrait.mock.calls).toEqual([[{ id: 'user' }], [{ id: 'char' }]]);
    expect(canvas.drawImage.mock.calls[1][0]).not.toBe(userImage);
    expect(canvas.drawImage.mock.calls[2][0]).toBe(charImage);
    expect(revoke).toHaveBeenCalledTimes(2);
});
