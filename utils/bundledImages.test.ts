// @vitest-environment jsdom
// 彼方房间底图、梦境盒子、520 合影底图、表情符号图和纹理随应用发布，不依赖外部图床。
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { FESTIVALS, SEASON_INFO, TIME_INFO, WEATHER_INFO } from './lifeSimEngine';
import { DEFAULT_STICKERS } from './diaryStickers';
import { twemojiUrl } from './twemoji';
import { VR_ROOM_ART } from '../apps/vrWorld/roomArt';

vi.mock('../apps/vrWorld/kanataRoomPhotoArt', () => ({ drawKanataRoom: vi.fn() }));
import { drawKanataRoom } from '../apps/vrWorld/kanataRoomPhotoArt';
import { backgroundArt, locations } from '../apps/vrWorld/christmasPhotoFrame';

const sources = ['apps', 'components', 'utils', 'context', 'hooks'].flatMap(dir =>
    (readdirSync(dir, { recursive: true }) as string[]).map(file => `${dir}/${file.split('\\').join('/')}`))
    .filter(file => /\.tsx?$/.test(file) && !/\.test\./.test(file))
    .map(file => [file, readFileSync(file, 'utf8')] as const);
const using = (pattern: RegExp) => sources.filter(([, text]) => pattern.test(text)).map(([file]) => file).sort();

/** 站内路径（iOS 包的页面来源是 capacitor://，完整地址通不过各处的图片判断），能放进 CSS 背景，文件在仓库里。 */
function expectBundled(url: string, root = '') {
    expect(url).toMatch(/^\/[\w./-]+$/);
    expect(existsSync('.' + root + url), url).toBe(true);
    const box = document.createElement('div');
    box.style.backgroundImage = `url(${url})`;
    expect(box.style.backgroundImage).toContain(url);
}

it('彼方房间底图是包内文件；取不到时合影改用手绘底图', async () => {
    expect(Object.keys(VR_ROOM_ART)).toHaveLength(6);
    Object.values(VR_ROOM_ART).forEach(url => expectBundled(url));
    expect(existsSync('assets/vr-rooms/signal-moon.webp')).toBe(true);

    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never);
    HTMLImageElement.prototype.decode = () => Promise.reject(new Error('404'));
    const room = locations.find(item => item.room)!;
    expect(await backgroundArt(room, new AbortController().signal)).toBeInstanceOf(HTMLCanvasElement);
    expect(drawKanataRoom).toHaveBeenCalledWith(expect.anything(), room.id);
    expect(console.warn).toHaveBeenCalled();
});

it('梦境盒子 13 张和 520 合影底图是包内文件', () => {
    const dream = [...readFileSync('apps/DreamTheater.tsx', 'utf8').matchAll(/'\.\.(\/assets\/dream-box\/[^']+)'/g)].map(m => m[1]);
    expect(dream).toHaveLength(13);
    dream.forEach(url => expectBundled(url));
    expect(readFileSync('components/Like520Event.tsx', 'utf8')).toContain("'../assets/like520/photo-frame.webp'");
    expectBundled('/assets/like520/photo-frame.webp');
});

it('界面图片不走素材仓库镜像，只有 SAR 立绘留作后备', () => {
    expect(using(/<CdnImg\b/).filter(file => file !== 'components/os/CdnImg.tsx')).toEqual(['apps/vrWorld/SARNpcArt.tsx']);
    expect(using(/\bassetMirrors\(/)).toEqual(['components/os/CdnImg.tsx', 'utils/assetUrl.ts']);
});

it('用到的表情符号图都在包内，不多不少', () => {
    const codes = new Set<string>();
    for (const [file, text] of sources) {
        for (const m of text.matchAll(/twemojiUrl\('([0-9a-f-]+)'\)/g)) codes.add(m[1]);
        // 这几个文件把码点放在表里，再交给 twemojiUrl
        if (!/^apps\/(SocialApp|Appearance|XhsFreeRoamApp)\.tsx$/.test(file)) continue;
        for (const m of text.matchAll(/\bcode: '([0-9a-f-]+)'/g)) codes.add(m[1]);
        const icons = /ACTION_ICON_CODES[^{]*\{([^}]+)\}/.exec(text)?.[1] ?? '';
        for (const m of (icons + (/ACTION_ICON_CODES\[type\][^;]*/.exec(text)?.[0] ?? '')).matchAll(/'([0-9a-f]+)'/g)) codes.add(m[1]);
    }
    for (const { emoji } of [SEASON_INFO, TIME_INFO, WEATHER_INFO, FESTIVALS].flatMap(table => Object.values(table))) {
        codes.add([...emoji].map(char => char.codePointAt(0)!.toString(16)).join('-'));
    }
    const files = new Set([...codes].map(twemojiUrl));
    for (const url of DEFAULT_STICKERS) files.add(`/twemoji/${url.split('/').pop()}`);
    files.forEach(url => expectBundled(url, '/public'));
    expect(readdirSync('public/twemoji').map(file => `/twemoji/${file}`).sort()).toEqual([...files].sort());
    // 其余几处是拿旧数据里存的地址做比较，不取图
    expect(using(/ajax\/libs\/twemoji|ajax\\\/libs\\\/twemoji/)).toEqual(['components/bank/BankGameMenu.tsx', 'utils/bank/bankMigration.ts', 'utils/twemoji.ts']);
});

it('纹理小图是包内文件', () => {
    expect(using(/transparenttextures\.com/)).toEqual([]);
    const textures = sources.flatMap(([, text]) => [...text.matchAll(/'\.\.(\/assets\/textures\/[^']+)'/g)].map(m => m[1]));
    expect(textures.sort()).toEqual(['/assets/textures/cubes.png', '/assets/textures/paper-fibers.png', '/assets/textures/stardust.png']);
    textures.forEach(url => expectBundled(url));
});
