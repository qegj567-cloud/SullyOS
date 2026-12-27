// @vitest-environment jsdom
// 白色情人节手作巧克力的两张底图随应用发布；加载失败时换成简化图形，照片和导出照常可用。
import { existsSync, readFileSync, statSync } from 'node:fs';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const char = { id: 'c', name: '小明', avatar: '', specialMomentRecords: { whiteday_2026: { content: '{"score":6}', image: '' } } };
vi.mock('../context/OSContext', () => ({ useOS: () => ({
    characters: [char], activeCharacterId: 'c', apiConfig: {}, userProfile: { name: '用户' },
    addToast: vi.fn(), updateCharacter: vi.fn(), registerBackHandler: () => () => {},
}) }));
import { WHITEDAY_ASSETS, WHITEDAY_FALLBACK_ASSETS, WhiteDaySession } from '../components/WhiteDayEvent';

it('底图是仓库里的文件，不指向外部域名', () => {
    for (const url of Object.values(WHITEDAY_ASSETS)) {
        expect(url).toMatch(/^\/assets\/whiteday\/.+\.webp$/);
        expect(existsSync('.' + url)).toBe(true);
    }
    expect(readFileSync('components/WhiteDayEvent.tsx', 'utf8')).not.toMatch(/https:\/\/[^'"`\s]*SullyOS-assets/);
});

it('简化图形小于 4 KB，构建时内联进代码，不再依赖加载', () => {
    // 4096 是 Vite 默认的内联上限
    for (const url of Object.values(WHITEDAY_FALLBACK_ASSETS)) expect(statSync('.' + url).size).toBeLessThan(4096);
});

it('任意一层加载失败时两层和照片遮罩一起换掉，下一步仍可点', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    await act(async () => root.render(createElement(WhiteDaySession, { charId: 'c', onClose: () => {} })));
    const button = (text: string) => [...document.querySelectorAll('button')].find(item => item.textContent?.includes(text))!;
    await act(async () => button('重新装饰图片').click());
    await act(async () => button('确认重做').click());
    const layers = () => [...host.querySelectorAll('img')].map(img => img.getAttribute('src'));
    const mask = () => [...host.querySelectorAll('div')].map(div => div.style.maskImage).find(Boolean);
    expect(layers()).toEqual(Object.values(WHITEDAY_ASSETS));
    expect(mask()).toContain(WHITEDAY_ASSETS.chocolateBottom);

    await act(async () => { host.querySelectorAll('img')[1].dispatchEvent(new Event('error')); });
    expect(layers()).toEqual(Object.values(WHITEDAY_FALLBACK_ASSETS));
    expect(mask()).toContain(WHITEDAY_FALLBACK_ASSETS.chocolateBottom);
    expect(button('上传照片').disabled).toBe(false);
    await act(async () => root.unmount());
    host.remove();
});
