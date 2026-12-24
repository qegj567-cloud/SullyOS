import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
});

/** 按构建变量重新载入使用帮助；labels 是目录里看得到的页名和区名，directory 是给 11 号的短目录。 */
const helpDeskOf = async (env: Record<string, string> = {}) => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    vi.resetModules();
    const { buildHelpDeskKnowledge, helpDeskCatalog, isAvailableHelpScope } = await import('./sullyHelpDesk');
    const lookup = buildHelpDeskKnowledge([], []);
    // 每一区的正文，逐区查一遍；目录和通用规则不算
    const bodies = helpDeskCatalog.flatMap(page => page.areas.map(area => {
        const text = lookup.prepare([]).lookup([area.id]).prompt.split(`\n${area.id} ${area.label}\n`)[1] ?? '';
        return `${page.title} · ${area.label}\n${text}`;
    }));
    const prompt = (content: string) => lookup([{ role: 'user', content }]);
    const directory = prompt('你好').split('【手册目录】\n')[1].split('\n\n')[0];
    return { labels: helpDeskCatalog.flatMap(page => [page.title, ...page.areas.map(area => area.label)]).join('\n'), directory, bodies, prompt, isAvailableHelpScope };
};
const TESTFLIGHT = { VITE_NATIVE_TARGET: 'ios' };
const STORE = { VITE_NATIVE_TARGET: 'ios', VITE_IOS_STORE: '1' };
const NOT_IN_IOS = /小红书|自由活动|微博|接龙诗|赞赏入口|作者收件箱|搜歌|canary|金丝雀|网页版|安卓|敏感内容|送审|做一个 App|写 App/;
const CUSTOM_APPS = /自定义 App|应用市场|应用管理|未经审核|举报 App|小应用/;

describe('使用帮助只收当前构建带的功能', () => {
    it('手册的「构建：」行只写登记过的功能名', () => {
        const handbook = readFileSync('docs/sully-11-handbook.md', 'utf8');
        const known = [...readFileSync('utils/iosPackage.ts', 'utf8').matchAll(/^ {2}\| '(\w+)'/gm)].map(hit => hit[1]);
        const used = [...handbook.matchAll(/^(?:构建：(.*)$|(?:- )?（构建：([^）]*)）)/gm)].map(hit => hit[1] ?? hit[2]);
        expect(known).toContain('customApps');
        expect(used.length).toBeGreaterThan(0);
        expect(used.filter(name => name !== '非 iOS' && !known.includes(name))).toEqual([]);
    });

    it('网页版收全部内容，「构建：」行不进资料', async () => {
        const web = await helpDeskOf();
        expect(web.bodies.join('\n')).toContain('\n应用市场也可以停用。');
        // 按行分构建的内容在网页版里一行不少
        for (const line of ['另走自由活动。', '另用小红书图库。', '另有「小红书」「网易云音乐」两个开关。', '来源选 VTubeStudioCam 或 OBS Virtual Camera。', '带本地转换功能的 APK']) expect(web.bodies.join('\n')).toContain(line);
        expect(web.bodies.filter(body => /构建：/.test(body))).toEqual([]);
        for (const text of [web.labels, web.directory]) for (const name of ['应用市场', '送审与管理过审的 App', '让角色帮忙做一个 App', '小红书图库', 'canary 抢先体验']) expect(text).toContain(name);
    });

    it('TestFlight 构建留着应用市场和应用管理，不列没带的功能', async () => {
        const { labels, directory, bodies } = await helpDeskOf(TESTFLIGHT);
        expect(bodies.filter(body => /「App 制作」|码分享 → 投稿|金丝雀|自由活动|小红书图库/.test(body))).toEqual([]);
        // Spark、相册、大陆连接优化这几区只有个别行说小红书，按行去掉
        const inPages = bodies.filter(body => /^(?:Spark|相册|设置) · /.test(body));
        expect(inPages.length).toBeGreaterThan(5);
        expect(inPages.filter(body => /小红书|网易云/.test(body)).map(body => body.split('\n')[0])).toEqual([]);
        const companion = bodies.filter(body => body.startsWith('同行 · ')).join('\n');
        expect(companion).toContain('这一项叫「系统识别」');
        expect(companion).toContain('选实体镜头 →「开启镜头」');
        expect(companion).not.toMatch(/VTS|OBS|安卓|APK/);
        for (const text of [labels, directory]) {
            expect(text).toContain('应用市场');
            expect(text).toContain('应用管理');
            expect(text).not.toMatch(NOT_IN_IOS);
        }
    });

    it('App Store 构建里整套自定义 App 不进目录，也检索不到', async () => {
        const { labels, directory, bodies, prompt, isAvailableHelpScope } = await helpDeskOf(STORE);
        // 「应用管理」在这份构建里还有内置应用的开关；云端生成那一区说的是查手机里自己装的 App，是另一个功能
        expect(bodies.filter(body => /自定义 App|应用市场|App 制作|未经审核|第三方(?: App|应用)|金丝雀|自由活动|小红书图库/.test(body)).map(body => body.split('\n')[0]).filter(name => !name.startsWith('主动消息 2.0'))).toEqual([]);
        for (const text of [labels, directory]) {
            expect(text).not.toMatch(NOT_IN_IOS);
            expect(text).not.toMatch(CUSTOM_APPS);
            expect(text).toContain('内置应用');
        }
        expect(prompt('应用市场怎么下载 App')).not.toContain('【应用市场】');
        expect(prompt('自定义 App 怎么导入')).not.toContain('【应用管理】');
        expect(isAvailableHelpScope({ category: 'app', topic: '应用市场' })).toBe(false);
    });
});
