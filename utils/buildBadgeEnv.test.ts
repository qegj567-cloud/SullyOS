/**
 * 开发角标的开关要能写进 .env.<mode>。vite.config.ts 曾只读 process.env，
 * .env.capacitor 里的 VITE_HIDE_BUILD_BADGE=1 一直没生效，非 master 分支打出的原生包照样挂角标。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
});

const badgeVisible = async (mode: string) => {
    // 固定成非发布分支：发布分支默认就不挂角标，测不出开关有没有被读到。
    vi.stubEnv('GITHUB_REF_NAME', 'dev');
    vi.stubEnv('VITE_HIDE_BUILD_BADGE', undefined);
    vi.stubEnv('VITE_SHOW_BUILD_BADGE', undefined);
    vi.stubEnv('RELEASE_CHANNEL', undefined);
    const { default: config } = await import('../vite.config');
    return (await config({ mode, command: 'build' })).define?.__BUILD_BADGE_VISIBLE__;
};

describe('开发角标开关', () => {
    it('.env.capacitor 里的 VITE_HIDE_BUILD_BADGE=1 会隐藏角标', async () => {
        expect(await badgeVisible('capacitor')).toBe('false');
    });

    it('没有 .env 文件的模式按分支默认显示', async () => {
        expect(await badgeVisible('production')).toBe('true');
    });
});
