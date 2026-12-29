import { describe, it, expect } from 'vitest';
import { assetMirrors, audioMirrors } from './assetUrl';

describe('assetMirrors', () => {
    it('主源是 jsDelivr，末位兜底是 raw.githubusercontent', () => {
        const m = assetMirrors('img/MOON.png');
        expect(m[0]).toBe('https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/img/MOON.png');
        expect(m[m.length - 1]).toBe('https://raw.githubusercontent.com/qegj567-cloud/SullyOS-assets/main/img/MOON.png');
    });

    it('镜像跨多个独立网络，无重复', () => {
        const m = assetMirrors('bgm/POEM/A01.mp3');
        expect(m.length).toBeGreaterThanOrEqual(4);
        expect(new Set(m).size).toBe(m.length);
        expect(m.every(u => u.endsWith('bgm/POEM/A01.mp3'))).toBe(true);
    });

    it('吃掉路径前导斜杠，不产生 // ', () => {
        expect(assetMirrors('/img/x.png')[0]).toBe(assetMirrors('img/x.png')[0]);
    });
});

describe('audioMirrors', () => {
    it('prioritizes the byte-range capable GitHub Raw source for repository audio', () => {
        const mirrors = audioMirrors('bgm/qixi/02/02_0_旧钟房间.mp3');
        expect(mirrors[0]).toBe(
            'https://raw.githubusercontent.com/qegj567-cloud/SullyOS-assets/main/bgm/qixi/02/02_0_旧钟房间.mp3',
        );
        expect(new Set(mirrors).size).toBe(mirrors.length);
    });
});
