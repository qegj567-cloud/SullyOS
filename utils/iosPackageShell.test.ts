/**
 * iOS 安装包外壳的回归守卫：设备类型、图标与启动图、键盘、状态栏、选音频文件。三处都在模拟器上踩过坑，取舍见 docs/ios-package.md。
 *
 * - 设备类型：只声明 iPhone，iPad 没验证过，声明了审核可能拿 iPad 测。
 * - 键盘：Keyboard.resize 必须是 native。body 模式只改 body 高度，被 CSS 的 min-height 撑回去，
 *   网页可视区也不变矮，输入框整个压在键盘下面。键盘用浅色、窗口底铺白，否则键盘底部那排透出黑底。
 * - 状态栏：iOS 包按全屏 PWA 处理，保留系统状态栏、应用自带的那条默认隐藏。
 * - 选音频：iOS 文件选择器只认 audio/* 时音频文件全部置灰，必须写明扩展名。
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

vi.mock('./iosPackage', () => ({ IS_IOS_PACKAGE: true, IS_PACKAGED_APP: true }));

const root = fileURLToPath(new URL('..', import.meta.url));

describe('iOS 安装包外壳', () => {
    it('只声明支持 iPhone，主 App 和扩展一致', () => {
        const pbxproj = readFileSync(join(root, 'ios/App/App.xcodeproj/project.pbxproj'), 'utf8');
        const families = [...pbxproj.matchAll(/TARGETED_DEVICE_FAMILY = ([^;]+);/g)].map(m => m[1].replace(/"/g, ''));
        expect(families.length).toBeGreaterThan(0);
        for (const family of families) expect(family).toBe('1');
    });

    it('图标和启动图不是 Capacitor 自带的默认图', async () => {
        const { createHash } = await import('node:crypto');
        const md5 = (rel: string) => createHash('md5').update(readFileSync(join(root, rel))).digest('hex');
        // 默认图是蓝色十字：打包时没换掉就会原样上架
        expect(md5('ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png')).not.toBe('0ac741c9e1701ee14dd05ea131f7cfd8');
        for (const name of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) {
            expect(md5(`ios/App/App/Assets.xcassets/Splash.imageset/${name}`)).not.toBe('958532b95c3e7d4997327dc977b80600');
        }
    });

    it('键盘弹出时整个网页窗口缩短', () => {
        const config = JSON.parse(readFileSync(join(root, 'capacitor.config.json'), 'utf8'));
        expect(config.plugins.Keyboard.resize).toBe('native');
    });

    it('键盘底部不透出黑色窗口底', () => {
        const config = JSON.parse(readFileSync(join(root, 'capacitor.config.json'), 'utf8'));
        expect(config.plugins.Keyboard.style).toBe('light');
        const appDelegate = readFileSync(join(root, 'ios/App/App/AppDelegate.swift'), 'utf8');
        expect(appDelegate).toMatch(/window\?\.backgroundColor = \.white/);
    });

    it('冷启动时清掉 WebKit 留在 tmp 里的临时文件', () => {
        const appDelegate = readFileSync(join(root, 'ios/App/App/AppDelegate.swift'), 'utf8');
        const launch = appDelegate.slice(appDelegate.indexOf('didFinishLaunchingWithOptions'), appDelegate.indexOf('return true'));
        expect(launch).toContain('removeWebKitTempLeftovers()');
        expect(appDelegate).toContain('"com.apple.WebKit.Networking"), "FileSystemWritableStream"');
        expect(appDelegate).toContain('"WKFileUploadPanel-"');
    });

    it('读取 Apple 健康的插件、能力和用途说明都在，只读不写', () => {
        const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
        // 缺用途说明时一请求授权就闪退；缺能力时请求直接报错
        expect(read('ios/App/App/Info.plist')).toContain('NSHealthShareUsageDescription');
        // 不写入健康数据，但开了 HealthKit 能力，缺这条说明苹果会拒收上传的包
        expect(read('ios/App/App/Info.plist')).toContain('NSHealthUpdateUsageDescription');
        expect(read('ios/App/App/AppleHealthPlugin.swift')).toContain('requestAuthorization(toShare: nil');
        expect(read('ios/App/App/App.entitlements')).toMatch(/com\.apple\.developer\.healthkit<\/key>\s*<true\/>/);
        expect(read('ios/App/App/MainViewController.swift')).toContain('AppleHealthPlugin()');
        expect(read('ios/App/App.xcodeproj/project.pbxproj')).toContain('AppleHealthPlugin.swift in Sources');
        expect(read('ios/App/App/AppleHealthPlugin.swift')).toContain('requestAuthorization(toShare: nil');
    });

    it('通话实时活动的声明、插件和扩展都在', () => {
        const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
        // 缺这项声明时系统直接拒绝启动实时活动，构建却照样通过
        expect(read('ios/App/App/Info.plist')).toMatch(/NSSupportsLiveActivities<\/key>\s*<true\/>/);
        expect(read('ios/App/App/MainViewController.swift')).toContain('CallActivityPlugin()');
        expect(read('ios/App/App/AppDelegate.swift')).toContain('CallActivityPlugin.endBeforeTermination()');
        const pbxproj = read('ios/App/App.xcodeproj/project.pbxproj');
        expect(pbxproj).toContain('CallActivityPlugin.swift in Sources');
        expect(pbxproj).toContain('Widgets.appex in Embed Foundation Extensions');
        // 头像从共享文件夹读，扩展要和主 App 在同一个组里
        expect(read('ios/App/Widgets/Widgets.entitlements')).toContain('group.com.friedsully.os');
    });

    it('不报 display-mode: standalone 也按全屏应用处理，应用自带状态栏默认隐藏', async () => {
        const { isIOSStandaloneWebApp, resolveStatusBarMode, isStatusBarHidden } = await import('./iosStandalone');
        expect(isIOSStandaloneWebApp()).toBe(true);
        expect(resolveStatusBarMode()).toBe('hidden');
        expect(isStatusBarHidden()).toBe(true);
        // 用户显式选过的照旧
        expect(resolveStatusBarMode('standard')).toBe('standard');
    });

    it('选音频文件写明扩展名，不单用 audio/*', async () => {
        const { AUDIO_FILE_ACCEPT } = await import('./localMusic');
        for (const ext of ['.mp3', '.m4a', '.aac', '.wav', '.flac']) expect(AUDIO_FILE_ACCEPT.split(',')).toContain(ext);

        const offenders: string[] = [];
        const walk = (dir: string) => {
            for (const name of readdirSync(dir)) {
                const path = join(dir, name);
                if (statSync(path).isDirectory()) walk(path);
                else if (/\.tsx?$/.test(name) && /accept=["']audio\/\*["']/.test(readFileSync(path, 'utf8'))) offenders.push(path);
            }
        };
        for (const dir of ['apps', 'components']) walk(join(root, dir));
        expect(offenders).toEqual([]);
    });
});
