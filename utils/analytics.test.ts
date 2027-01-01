/**
 * 使用统计的回归护栏。
 *
 * 这里钉的每一条都是对外公开承诺过的行为，退化了不会有人在界面上看出来，
 * 只会在别人按 F12 抓包时暴露。所以宁可测得啰嗦一点。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { APP_VERSION } from './buildInfo';

const SCRIPT_URL = 'https://umami.example.com/script.js';
const SEND_URL = 'https://umami.example.com/api/send';
const WEBSITE_ID = '00000000-0000-0000-0000-000000000000';
const NOTICE_KEY = 'sullyos_notice_analytics_v1';
const DISCLAIMER_KEY = 'sullyos_disclaimer_accepted';
const COUNT_KEY = 'os_analytics_counted_on';

describe('圣诞特别时光的统计边界', () => {
    const read = (file: string) => readFileSync(path.resolve(__dirname, '../components/events/christmas', file), 'utf8');
    const calls = (file: string) => (read(file).match(/trackEvent\([^)]*\)/g) ?? []).map(call => call.replace(/\s/g, '')).sort();
    const actions = ['停止圣诞约会生成', '完成圣诞约会', '圣诞约会带回私聊', '导出圣诞约会记录']
        .map(name => "trackEvent('" + name + "')");

    it('第五分钟仅以角色生成出发，暂离、返回、失败和重试只计次数，私人回答、画作和接话不进统计', () => {
        expect(calls('fifth/FifthSession.tsx')).toEqual([
            "trackEvent('进入圣诞约会',{模式:'角色生成',进度:saved?'继续':'新局'})",
            "trackEvent('暂离圣诞约会')", "trackEvent('返回圣诞约会')",
            "trackEvent('圣诞约会生成失败')", "trackEvent('重试圣诞约会生成')",
            "trackEvent('删除圣诞约会记录')", ...actions,
        ].sort());
        for (const file of ['Finale.tsx', 'Duet.tsx', 'Shops.tsx', 'StageShops.tsx', 'CompanyScene.tsx', 'MarketCompany.tsx', 'Bazaar.tsx', 'keepsakes.ts']) {
            expect(read('fifth/' + file)).not.toContain('trackEvent');
        }
    });

    it('旧约会不附带路线、礼物、选项或结局', () => {
        const legacyActions = [...actions, "trackEvent('圣诞约会生成回落')"];
        expect(calls('window/WindowSession.tsx')).toEqual([
            "trackEvent('进入圣诞约会',{模式:asModel?'角色生成':'离线约会',进度:saved?'继续':'新局'})",
            "trackEvent('删除圣诞约会记录')", ...legacyActions,
        ].sort());
        expect(calls('ChristmasDateSession.tsx')).toEqual([
            "trackEvent('进入圣诞约会',{模式:online?'角色生成':'离线约会',进度:held?'继续':'新局'})", ...legacyActions,
        ].sort());
    });

    it('守夜只报两种回放入口和明信片导出，不上传祈愿正文、笔迹或回音', () => {
        expect(calls('ChristmasVigilEvent.tsx')).toEqual([
            "trackEvent('进入圣诞特别活动',{模式:'重看记录'})",
            "trackEvent('进入圣诞特别活动',{模式:'直达守夜窗'})",
            "trackEvent('导出圣诞守夜霜窗明信片')",
        ].sort());
    });
});

it('Live2D 校准只统计进入、实际保存和固定的识别结果', () => {
    const panel = readFileSync(path.resolve(__dirname, '../components/call/Live2DTouchCalibration.tsx'), 'utf8');
    expect(panel.match(/trackEvent\([^)]*\)/g)?.sort()).toEqual([
        "trackEvent('打开 Live2D 触摸校准')", "trackEvent('保存 Live2D 触摸校准')",
        ...['已识别', '无匹配', '失败'].map(result => "trackEvent('AI 识别 Live2D 触摸部位', { 结果: '" + result + "' })"),
    ].sort());
});

it('制作 Live2D 动作只记录编辑器入口、保存以及固定的生成方式和结果', () => {
    const panel = readFileSync(path.resolve(__dirname, '../components/call/Live2DMotionAuthor.tsx'), 'utf8');
    expect(panel.match(/trackEvent\([^)]*\)/g)?.sort()).toEqual([
        "trackEvent('打开 Live2D AI 动作编辑器')", "trackEvent('保存 Live2D AI 动作')",
        "trackEvent('生成 Live2D AI 动作', { 方式: request.mode, 结果: '取消' })",
        ...['成功', '待补充', '失败'].map(result => "trackEvent('生成 Live2D AI 动作', { 方式: mode, 结果: '" + result + "' })"),
    ].sort());
    expect(panel).toContain("type Mode = '新建' | '修订'");
});

it('Live2D 手动微调仅统计能否进入、应用到草稿，不上传部位或操作轨迹', () => {
    const source = readFileSync(path.resolve(__dirname, '../components/call/useLive2DMotionTuning.ts'), 'utf8');
    expect(source.match(/trackEvent\([^)]*\)/g)?.sort()).toEqual([
        "trackEvent('打开 Live2D 动作微调')", "trackEvent('无法打开 Live2D 动作微调')", "trackEvent('应用 Live2D 动作微调')",
    ].sort());
});

it('生成群友只报固定的方向有无和结果，不带群、方向原文或生成的名字', () => {
    const editor = readFileSync(path.resolve(__dirname, '../components/chat/GroupNpcEditor.tsx'), 'utf8');
    expect(editor.match(/trackEvent\([^)]*\)/g)?.sort()).toEqual(
        ['ok', 'failed', 'empty'].map(result => "trackEvent('生成群友', { mode, result: '" + result + "' })").sort(),
    );
    expect(editor).toContain("const mode = direction.trim() ? 'guided' : 'random';");
});

it('取消本地备份只记录动作，不带文件、进度或记忆数据', () => {
    const settings = readFileSync(path.resolve(__dirname, '../apps/Settings.tsx'), 'utf8');
    expect(settings.match(/trackEvent\('取消正在打包的本地备份'[^)]*\)/g))
        .toEqual(["trackEvent('取消正在打包的本地备份')"]);
});

/** 当前模拟的原生平台。null 是普通浏览器。 */
const native = vi.hoisted(() => ({ platform: null as null | 'ios' | 'android' }));
vi.mock('@capacitor/core', () => ({
    Capacitor: {
        isNativePlatform: () => native.platform !== null,
        getPlatform: () => native.platform ?? 'web',
    },
}));

/** 原生安装包的来源识别结果。默认官方，「非官方安装包」那组自己换。 */
const deployment = vi.hoisted(() => ({
    source: 'official' as 'official' | 'unofficial' | 'unknown',
    /** 非空时识别结果由用例手动给出，用来测识别完成之前的那段时间。 */
    pending: null as null | Promise<'official' | 'unofficial' | 'unknown'>,
}));
vi.mock('./deploymentSource', () => ({
    getDeploymentSource: () => deployment.pending ?? Promise.resolve(deployment.source),
}));

/** 规模上报的基线参数，用例只覆盖自己关心的那一项。 */
const SCALE = {
    characterCount: 1,
    memoryCount: 1,
    maxMemoryCount: 1,
    maxMessageCount: 1,
    storageBytes: 0,
    storageQuotaBytes: 1024 * 1024 * 1024,
    persistedStorage: false,
    standalone: false,
    browserEngine: 'Safari 18',
};

interface FakeScript {
    src: string;
    defer: boolean;
    attrs: Record<string, string>;
    setAttribute(k: string, v: string): void;
    addEventListener(type: string, fn: () => void): void;
    fire(type: string): void;
}

/** 记下所有被 appendChild 进 head 的 script。 */
let appended: FakeScript[] = [];
/** window.umami?.track 收到的调用。 */
let tracked: Array<[string | undefined, unknown]> = [];
/** 直接打到收集接口的请求（原生安装包走这条路）。 */
let sent: Array<{ url: string; init: any; body: any }> = [];
/** 活跃计数的请求单独收着：它和事件流无关，混在 sent 里会让每个用例都多数一条。 */
let counted: Array<{ url: string; init: any; body: any }> = [];
/** 切到后台或切回前台。 */
let setVisibility: (state: 'visible' | 'hidden') => void = () => {};
/** 收集接口的回包，用例可以换掉。 */
let sendReply: () => Promise<unknown> = async () => ({ cache: 'cache-token' });
const realFetch = globalThis.fetch;

function define(name: string, value: unknown) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

function installFakeDom(
    opts: { doNotTrack?: string | null; withUmami?: boolean; hostname?: string } = {}
) {
    appended = [];
    tracked = [];
    sent = [];
    counted = [];
    sendReply = async () => ({ cache: 'cache-token' });
    define('fetch', (url: string, init: any) => {
        const body = JSON.parse(init.body);
        (body.payload.name === '活跃计数' ? counted : sent).push({ url, init, body });
        return sendReply().then(reply => ({ ok: true, status: 200, json: async () => reply }));
    });

    const createScript = (): FakeScript => {
        const listeners: Record<string, Array<() => void>> = {};
        return {
            src: '',
            defer: false,
            attrs: {},
            setAttribute(k, v) { this.attrs[k] = v; },
            addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
            fire(type) { (listeners[type] || []).forEach(fn => fn()); },
        };
    };

    define('document', {
        createElement: (tag: string) => {
            if (tag !== 'script') throw new Error(`unexpected createElement(${tag})`);
            return createScript();
        },
        head: { appendChild: (el: FakeScript) => { appended.push(el); } },
        title: 'SullyOS·糯米机',
        visibilityState: 'visible',
        addEventListener: (type: string, fn: () => void) => { if (type === 'visibilitychange') onVisibility.push(fn); },
    });
    const onVisibility: Array<() => void> = [];
    setVisibility = state => {
        (globalThis as any).document.visibilityState = state;
        onVisibility.forEach(fn => fn());
    };

    // Node 里 navigator 是只读 getter，直接赋值会抛，得用 defineProperty 盖掉。
    define('navigator', { doNotTrack: opts.doNotTrack ?? null, language: 'zh-CN' });
    define('window', {
        doNotTrack: opts.doNotTrack ?? null,
        // 默认给一个线上域名。用例想测本地开发那道早退时自己传 hostname。
        location: { hostname: opts.hostname ?? 'sully-os-nu.vercel.app', pathname: '/' },
        screen: { width: 390, height: 844 },
        ...(opts.withUmami
            ? { umami: { track: (name?: string, data?: unknown) => { tracked.push([name, data]); } } }
            : {}),
    });
}

/**
 * 六组快照的槽位顺序，跟 analytics.ts 里的 SNAPSHOT_SLOTS 一致。
 * 不用手动核对是否同步：那边顺序一改，「六个槽位各报各的」那条就会挂。
 */
const SLOT_ORDER = ['data-scale', 'appearance', 'char-settings', 'features', 'sar', 'contracts'] as const;
type Slot = (typeof SLOT_ORDER)[number];

/** 每个用例都要重新 import：环境变量是在模块加载那一刻读死的。 */
async function loadModule(configured: boolean, slot: Slot = 'data-scale') {
    vi.resetModules();
    vi.stubEnv('VITE_UMAMI_SCRIPT_URL', configured ? SCRIPT_URL : '');
    vi.stubEnv('VITE_UMAMI_WEBSITE_ID', configured ? WEBSITE_ID : '');
    // 模块加载那一刻会掷一次骰子，决定这次冷启动报六组快照里的哪一组。用例要能稳定
    // 测到指定的那组，这里把骰子按住，import 完就松手——别影响到用例自己的代码。
    const dice = vi.spyOn(Math, 'random').mockReturnValue(SLOT_ORDER.indexOf(slot) / SLOT_ORDER.length);
    try {
        return await import('./analytics');
    } finally {
        dice.mockRestore();
    }
}

it('更改悬浮球样式只统计固定动作、结果和失败原因', async () => {
    installFakeDom({ withUmami: true });
    await loadModule(true);
    const { trackBallAppearance } = await import('./navigationSettingsAnalytics');
    trackBallAppearance('#c0ffee' as never, '成功');
    trackBallAppearance('传图', 'private-file.png' as never);
    trackBallAppearance('改色', '成功');
    trackBallAppearance('传图', '开始');
    trackBallAppearance('传图', '处理失败');
    trackBallAppearance('恢复默认', '保存失败');
    expect(tracked).toEqual([
        ['更改悬浮球样式', { 动作: '改色', 结果: '成功' }],
        ['更改悬浮球样式', { 动作: '传图', 结果: '开始' }],
        ['更改悬浮球样式', { 动作: '传图', 结果: '失败', 原因: '图片处理' }],
        ['更改悬浮球样式', { 动作: '恢复默认', 结果: '失败', 原因: '本机保存' }],
    ]);
});

it('keeps diary and contract activity off the shared canary Umami site', async () => {
    vi.doMock('./releaseChannel', async importOriginal => ({ ...await importOriginal<typeof import('./releaseChannel')>(), RELEASE_CHANNEL:'canary' }));
    try {
        installFakeDom({withUmami:true});
        const analytics = await loadModule(true, 'contracts');
        analytics.trackDiaryEvent('记录生活条目', {module:'diet'});
        analytics.trackDiaryEvent('编辑生活条目', {action:'split',outcome:'success'});
        analytics.trackDiaryEvent('维护固定运动项目', {action:'delete',outcome:'success'});
        analytics.trackDiaryEvent('运动打卡结果', {mode:'plan',outcome:'write_failed'});
        analytics.trackDiaryEvent('打开时光契约');
        expect(analytics.shouldReportSnapshot('contracts')).toBe(false);
        expect(tracked).toEqual([]);
        analytics.trackEvent('其他应用');
        expect(tracked).toHaveLength(1);
    } finally { vi.doUnmock('./releaseChannel'); }
});

beforeEach(() => {
    localStorage.clear();
    // 默认是一直在用网页版的老用户：免责弹窗早就点过，不需要再看统计告知。
    // 新安装和原生安装包的用例自己改。
    localStorage.setItem(DISCLAIMER_KEY, '1700000000000');
    native.platform = null;
    deployment.source = 'official';
    deployment.pending = null;
    installFakeDom();
});

afterEach(() => {
    vi.unstubAllEnvs();
    define('fetch', realFetch);
    delete (globalThis as any).document;
    delete (globalThis as any).window;
    delete (globalThis as any).navigator;
});

describe('构建时门禁', () => {
    it('没配环境变量时，一个 script 标签都不创建', async () => {
        const a = await loadModule(false);
        expect(a.isAnalyticsConfigured()).toBe(false);
        a.initAnalytics();
        expect(appended).toHaveLength(0);
    });

    it('只配了一半也不算配好', async () => {
        vi.resetModules();
        vi.stubEnv('VITE_UMAMI_SCRIPT_URL', SCRIPT_URL);
        vi.stubEnv('VITE_UMAMI_WEBSITE_ID', '');
        const a = await import('./analytics');
        expect(a.isAnalyticsConfigured()).toBe(false);
        a.initAnalytics();
        expect(appended).toHaveLength(0);
    });

    it('没配环境变量时，trackEvent 是纯空调用，不抛', async () => {
        installFakeDom({ withUmami: false });
        const a = await loadModule(false);
        expect(() => a.trackEvent('打开见面')).not.toThrow();
        expect(tracked).toHaveLength(0);
    });
});

describe('统计请求识别', () => {
    it('只识别统计站自己的发送端点', async () => {
        const a = await loadModule(true);
        expect(a.isAnalyticsRequestUrl('https://umami.example.com/api/send')).toBe(true);
        expect(a.isAnalyticsRequestUrl('https://umami.example.com/api/send/')).toBe(true);
        expect(a.isAnalyticsRequestUrl('https://umami.example.com/api/other')).toBe(false);
        expect(a.isAnalyticsRequestUrl('https://api.example.com/api/send')).toBe(false);
    });

    it('未配置统计时不误判同路径的业务请求', async () => {
        const a = await loadModule(false);
        expect(a.isAnalyticsRequestUrl('https://stats.friedsully.com/api/send')).toBe(false);
    });
});

describe('tracker 标签', () => {
    it('属性齐全：DNT、关掉自动发的页面访问、开性能指标', async () => {
        const a = await loadModule(true);
        a.initAnalytics();

        expect(appended).toHaveLength(1);
        const el = appended[0];
        expect(el.src).toBe(SCRIPT_URL);
        expect(el.defer).toBe(true);
        expect(el.attrs['data-website-id']).toBe(WEBSITE_ID);
        expect(el.attrs['data-do-not-track']).toBe('true');
        expect(el.attrs['data-auto-pageview']).toBe('false');
        expect(el.attrs['data-performance']).toBe('true');
    });

    it('打上产品版本号，而且只打版本号那半截', async () => {
        // 标签是拿来在面板里按版本切分数据的（尤其是性能数字，两版混着看等于没看），
        // 所以要短到能当筛选项用——代号和括号留给设置页展示，别进标签。
        const a = await loadModule(true);
        a.initAnalytics();

        const tag = appended[0].attrs['data-tag'];
        expect(tag).toBe(APP_VERSION.split(' ')[0]);
        expect(tag).toMatch(/^v[\d.]+$/);
    });

    it('不挂 data-auto-track —— 挂了性能指标整个不启动', async () => {
        // umami 的 tracker 是 `if (autoTrack) init()`，而性能指标的观测器在 init 里面挂。
        // 挂上 data-auto-track="false" 就等于把 data-performance 一起关掉，
        // 而且是静默的：标签属性看着齐全，Performance 面板永远空着。
        // 「不自动发页面访问」这件事由 data-auto-pageview 单独负责。
        const a = await loadModule(true);
        a.initAnalytics();

        expect(appended[0].attrs['data-auto-track']).toBeUndefined();
    });

    it('不挂域名白名单 —— 挂自己域名反代官方站的人也要算进来', async () => {
        // data-domains 是 umami tracker 在浏览器里自己判的白名单：hostname 不在名单里
        // 就直接 return，连请求都不发。挂上它等于把所有走反代的人静默丢掉。
        // 开发机由「本地开发不进正式数据」那条单独挡，不靠这个属性顺带。
        const a = await loadModule(true);
        a.initAnalytics();

        expect(appended).toHaveLength(1);
        expect(appended[0].attrs['data-domains']).toBeUndefined();
    });

    it('不采集 URL 查询串和 hash —— 推送深链会把角色 id 挂在参数上', async () => {
        // 冷启动点开推送通知时，URL 是 ?openApp=chat&activeMsgCharId=<角色id>，
        // 清参数的 handleDeepLink 跑在好几个 await 之后，赶不上脚本加载完就发的页面访问。
        // 所以必须让 tracker 从源头不收参数，而不是赌清理的时序。
        const a = await loadModule(true);
        a.initAnalytics();

        expect(appended[0].attrs['data-exclude-search']).toBe('true');
        expect(appended[0].attrs['data-exclude-hash']).toBe('true');
    });

    it('脚本加载完才发页面访问，且只发一次', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);
        a.initAnalytics();
        expect(tracked).toHaveLength(0);

        appended[0].fire('load');
        expect(tracked).toEqual([[undefined, undefined]]);
    });

    it('重复调用 initAnalytics 不会挂第二个标签', async () => {
        const a = await loadModule(true);
        a.initAnalytics();
        a.initAnalytics();
        expect(appended).toHaveLength(1);
    });
});

describe('脚本就绪前的事件', () => {
    /** 模拟 tracker 执行完：window.umami 出现，再触发 load。 */
    function scriptLoaded() {
        (globalThis as any).window.umami = {
            track: (name?: string, data?: unknown) => { tracked.push([name, data]); },
        };
        appended[0].fire('load');
    }

    it('脚本加载前触发的事件，加载完按顺序补发，页面访问排在最前', async () => {
        // 冷启动时本地数据常比统计脚本先就绪，以前这一半事件会被静默丢掉。
        const a = await loadModule(true);
        a.initAnalytics();
        a.trackEvent('数据规模', { 角色数: '1-3' });
        a.trackEvent('打开见面');
        expect(tracked).toHaveLength(0);

        scriptLoaded();
        expect(tracked).toEqual([
            [undefined, undefined],
            ['数据规模', { 角色数: '1-3' }],
            ['打开见面', undefined],
        ]);
    });

    it('排队期间关掉开关，排着的事件一条都不补发', async () => {
        const a = await loadModule(true);
        a.initAnalytics();
        a.trackEvent('打开见面');
        a.setAnalyticsEnabled(false);
        a.trackEvent('打开记忆宫殿');

        scriptLoaded();
        expect(tracked.filter(([name]) => name !== undefined)).toEqual([]);
    });

    it('脚本加载失败就清空队列，之后也不再攒', async () => {
        const a = await loadModule(true);
        a.initAnalytics();
        a.trackEvent('打开见面');
        appended[0].fire('error');
        a.trackEvent('打开记忆宫殿');

        scriptLoaded();
        expect(tracked).toEqual([[undefined, undefined]]);
    });

    it('加载卡住时最多攒 50 条', async () => {
        const a = await loadModule(true);
        a.initAnalytics();
        for (let i = 0; i < 60; i++) a.trackEvent(`事件${i}`);

        scriptLoaded();
        expect(tracked).toHaveLength(1 + 50);
        expect(tracked[50][0]).toBe('事件49');
    });
});

describe('用户关掉开关', () => {
    it('关掉之后启动，脚本压根不加载', async () => {
        const a = await loadModule(true);
        a.setAnalyticsEnabled(false);
        a.initAnalytics();
        expect(appended).toHaveLength(0);
    });

    it('会话中途关掉，tracker 自己发的性能指标也当场停', async () => {
        // 性能指标是 tracker 在页面隐藏 / 十秒后自己发的，不经过 trackEvent，
        // 那边的开关判断拦不到它。唯一的拦截点就是 data-before-send 这道闸门。
        const a = await loadModule(true);
        a.initAnalytics();

        const hookName = appended[0].attrs['data-before-send'];
        expect(hookName).toBeTruthy();
        const beforeSend = (globalThis as any).window[hookName] as (
            type: string,
            payload: unknown
        ) => unknown;
        expect(typeof beforeSend).toBe('function');

        const payload = { website: WEBSITE_ID, lcp: 1200 };
        expect(beforeSend('performance', payload)).toBe(payload);

        a.setAnalyticsEnabled(false);
        expect(beforeSend('performance', payload)).toBeNull();
    });

    it('会话中途关掉，后续 trackEvent 立刻停', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);

        a.trackEvent('打开见面');
        expect(tracked).toHaveLength(1);

        a.setAnalyticsEnabled(false);
        a.trackEvent('打开记忆宫殿');
        expect(tracked).toHaveLength(1);
    });

    it('默认是开启的（公告口径：默认开 + 随时可关）', async () => {
        const a = await loadModule(true);
        expect(a.isAnalyticsEnabled()).toBe(true);
    });
});

describe('Do Not Track', () => {
    it('浏览器开了 DNT，脚本一样不加载', async () => {
        installFakeDom({ doNotTrack: '1' });
        const a = await loadModule(true);
        a.initAnalytics();
        expect(appended).toHaveLength(0);
    });

    it('DNT 的判定跟开关无关，不需要用户自己去关', async () => {
        installFakeDom({ doNotTrack: 'yes' });
        const a = await loadModule(true);
        expect(a.isAnalyticsEnabled()).toBe(true);
        a.initAnalytics();
        expect(appended).toHaveLength(0);
    });
});

describe('本地开发不进正式数据', () => {
    // 统计不限制域名（反代官方站的人也要算进来），所以开发机得自己挡住，
    // 否则跑一次 build + preview 就把维护者自己的点击混进库里了。
    const 本地地址 = ['localhost', 'app.localhost', '127.0.0.1', '::1', '[::1]', '192.168.1.7', '10.0.0.3', '172.20.0.5'];

    for (const hostname of 本地地址) {
        it(`${hostname} 上不加载脚本`, async () => {
            installFakeDom({ hostname });
            const a = await loadModule(true);
            a.initAnalytics();
            expect(appended).toHaveLength(0);
        });
    }

    it('拿不到 hostname（file:// 打开）时也不加载', async () => {
        installFakeDom({ hostname: '' });
        const a = await loadModule(true);
        a.initAnalytics();
        expect(appended).toHaveLength(0);
    });

    it('陌生的公网域名照常统计 —— 这才是走反代的用户', async () => {
        installFakeDom({ hostname: 'sully.someone-else.com' });
        const a = await loadModule(true);
        a.initAnalytics();
        expect(appended).toHaveLength(1);
    });
});

describe('规模档位', () => {
    it('记忆条数的档位边界跟公告一致', async () => {
        const a = await loadModule(true);
        expect(a.bucketMemoryCount(0)).toBe('0');
        expect(a.bucketMemoryCount(1)).toBe('1-100');
        expect(a.bucketMemoryCount(100)).toBe('1-100');
        expect(a.bucketMemoryCount(101)).toBe('101-500');
        expect(a.bucketMemoryCount(500)).toBe('101-500');
        expect(a.bucketMemoryCount(501)).toBe('500+');
    });

    it('角色数的档位边界跟公告一致', async () => {
        const a = await loadModule(true);
        expect(a.bucketCharacterCount(0)).toBe('0');
        expect(a.bucketCharacterCount(3)).toBe('1-3');
        expect(a.bucketCharacterCount(4)).toBe('4-6');
        expect(a.bucketCharacterCount(7)).toBe('7-10');
        expect(a.bucketCharacterCount(10)).toBe('7-10');
        expect(a.bucketCharacterCount(11)).toBe('11+');
    });

    it('单角色聊天条数的档位边界', async () => {
        const a = await loadModule(true);
        expect(a.bucketMessageCount(0)).toBe('0');
        expect(a.bucketMessageCount(1)).toBe('1-500');
        expect(a.bucketMessageCount(500)).toBe('1-500');
        expect(a.bucketMessageCount(501)).toBe('501-2000');
        expect(a.bucketMessageCount(2000)).toBe('501-2000');
        expect(a.bucketMessageCount(2001)).toBe('2001-10000');
        expect(a.bucketMessageCount(10000)).toBe('2001-10000');
        expect(a.bucketMessageCount(10001)).toBe('10000+');
    });

    it('重试次数按 3 次切档 —— 裸计数器不许直接上报', async () => {
        const a = await loadModule(true);
        expect(a.bucketRetryCount(0)).toBe('0');
        expect(a.bucketRetryCount(1)).toBe('1-2');
        expect(a.bucketRetryCount(2)).toBe('1-2');
        expect(a.bucketRetryCount(3)).toBe('3+');
        expect(a.bucketRetryCount(99)).toBe('3+');
    });

    it('本地存储占用的档位边界', async () => {
        const a = await loadModule(true);
        const MB = 1024 * 1024;
        expect(a.bucketStorageBytes(0)).toBe('<50MB');
        expect(a.bucketStorageBytes(50 * MB - 1)).toBe('<50MB');
        expect(a.bucketStorageBytes(50 * MB)).toBe('50-200MB');
        expect(a.bucketStorageBytes(200 * MB)).toBe('200MB-1GB');
        expect(a.bucketStorageBytes(1024 * MB)).toBe('1GB+');
    });

    it('存储水位的档位边界', async () => {
        const a = await loadModule(true);
        const GB = 1024 * 1024 * 1024;
        expect(a.bucketStorageWatermark(0, GB)).toBe('<1%');
        expect(a.bucketStorageWatermark(0.01 * GB, GB)).toBe('1-3%');
        expect(a.bucketStorageWatermark(0.03 * GB, GB)).toBe('3-10%');
        expect(a.bucketStorageWatermark(0.1 * GB, GB)).toBe('10-25%');
        expect(a.bucketStorageWatermark(0.25 * GB, GB)).toBe('25-50%');
        expect(a.bucketStorageWatermark(0.5 * GB, GB)).toBe('50-80%');
        expect(a.bucketStorageWatermark(0.8 * GB, GB)).toBe('80%+');
        expect(a.bucketStorageWatermark(GB, GB)).toBe('80%+');
    });

    it('每次会话最多报一次，重复调用不再发', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);

        a.trackDataScaleOnce({ ...SCALE, characterCount: 5, memoryCount: 300 });
        a.trackDataScaleOnce({ ...SCALE, characterCount: 6, memoryCount: 900 });

        expect(tracked).toHaveLength(1);
        expect(tracked[0][0]).toBe('数据规模');
        expect((tracked[0][1] as any)['角色数']).toBe('4-6');
        expect((tracked[0][1] as any)['记忆条数']).toBe('101-500');
    });

    it('只发区间，不发精确值', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);
        a.trackDataScaleOnce({
            characterCount: 7,
            memoryCount: 412,
            maxMemoryCount: 388,
            maxMessageCount: 6431,
            storageBytes: 137_428_992,
            storageQuotaBytes: 2_147_483_648,
            persistedStorage: true,
            standalone: true,
            browserEngine: 'Safari 18',
        });

        const payload = JSON.stringify(tracked[0][1]);
        for (const raw of ['412', '388', '6431', '137428992', '2147483648']) {
            expect(payload).not.toContain(raw);
        }
    });

    it('持久化许可只报「已获得 / 未获得」两个写死的值', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);
        a.trackDataScaleOnce({ ...SCALE, persistedStorage: true });
        expect((tracked[0][1] as any)['持久化许可']).toBe('已获得');
    });

    it('查不了持久化状态的浏览器，这一项缺席而不是当成「未获得」', async () => {
        // 查不了 ≠ 没拿到。混为一谈会把 Safari 那批人全算成裸奔，结论直接反过来。
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);
        a.trackDataScaleOnce({ ...SCALE, persistedStorage: null });
        expect(tracked[0][1] as any).not.toHaveProperty('持久化许可');
    });

    it('浏览器不给存储配额时，这一项直接缺席，不拿 0 顶上', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);
        a.trackDataScaleOnce({ ...SCALE, storageBytes: null });

        expect(Object.keys(tracked[0][1] as object)).not.toContain('本地存储占用');
    });

    it('读不到配额上限时，水位这一项缺席', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);
        a.trackDataScaleOnce({ ...SCALE, storageBytes: 100, storageQuotaBytes: null });

        expect(tracked[0][1] as any).not.toHaveProperty('存储水位');
    });

    it('配额报成 0 时也缺席 —— 别拿 0 去除算出一条假的「80%+」', async () => {
        // 隐私模式下有浏览器会回 quota: 0。除零得 Infinity，落进最高档，
        // 结论就成了「这批人全都快满了」，正好反过来。
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);
        a.trackDataScaleOnce({ ...SCALE, storageBytes: 100, storageQuotaBytes: 0 });

        expect(tracked[0][1] as any).not.toHaveProperty('存储水位');
    });

    it('全屏运行只有是/否两个值', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);
        a.trackDataScaleOnce({ ...SCALE, standalone: false });
        expect((tracked[0][1] as any)['全屏运行']).toBe('否');
    });

    it('带上构建日期，只到天', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);
        a.trackDataScaleOnce({ ...SCALE });
        expect((tracked[0][1] as any)['构建日期']).toBe('1970-01-01');
    });

    it('带上浏览器内核的版本档位', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);
        a.trackDataScaleOnce({ ...SCALE, browserEngine: 'Chromium 92-97' });
        expect((tracked[0][1] as any)['浏览器内核']).toBe('Chromium 92-97');
    });

    it('除开关、告知状态和计数日期外，不在本机留统计记录', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);
        a.initAnalytics();
        await settle();
        a.trackDataScaleOnce({ ...SCALE, characterCount: 2, memoryCount: 10 });

        const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
        expect(keys).not.toContain('umami.disabled');
        // 这次没动过开关、不用看告知弹窗，所以除了 beforeEach 放的免责标记，只多一个计数日期，
        // 而且它只能是日期：换成编号或次数就成了能认出设备的东西。
        expect(keys.sort()).toEqual([COUNT_KEY, DISCLAIMER_KEY].sort());
        expect(localStorage.getItem(COUNT_KEY)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
});

/**
 * 回归守卫：六组快照事件轮流报，一次页面加载只出一组。
 *
 * 外观、角色设置、功能启用是主要属性开销；SAR 发布状态参与同一次抽签，
 * 不额外上报一条，也不扩大已有功能事件。
 *
 * 所以「一次只出一组」是这几条事件的成本底线，不是可有可无的优化。哪天有人为了让
 * 交叉分析好做一点，把某一组挪出轮转变成每次都报，这里就会挂。
 */
describe('快照事件的槽位轮转', () => {
    /** 六组挨个调一遍，返回实际发出去的事件名。 */
    const fireAll = (a: Awaited<ReturnType<typeof loadModule>>) => {
        a.trackDataScaleOnce({ ...SCALE });
        a.trackCurrentAppearanceOnce({ 深色模式: '开' });
        a.trackCurrentCharSettingsOnce({ 记忆宫殿: '有人开' });
        a.trackCurrentFeaturesOnce({ 天气: '开' });
        a.trackCurrentSARFeaturesOnce({ 自动回复: '开' });
        a.trackContractSettingsOnce({ 置顶封面: '开' });
        return tracked.map(([name]) => name);
    };

    it('一次页面加载只报一组，其余组静默跳过', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true, 'appearance');
        expect(fireAll(a)).toEqual(['当前外观']);
    });

    it('六个槽位各报各的那一条，没有哪组被永久锁死', async () => {
        const expected = ['数据规模', '当前外观', '当前角色设置', '当前功能启用', '当前SAR与聊天输入', '当前时光契约设置'];
        for (let i = 0; i < SLOT_ORDER.length; i++) {
            installFakeDom({ withUmami: true });
            const a = await loadModule(true, SLOT_ORDER[i]);
            expect(fireAll(a)).toEqual([expected[i]]);
        }
    });

    it.each(['features', 'sar'] as const)('轮到的 %s 仍然一次会话只报一次', async slot => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true, slot);
        const report = slot === 'sar' ? a.trackCurrentSARFeaturesOnce : a.trackCurrentFeaturesOnce;
        report({ 天气: '开' });
        report({ 天气: '关' });
        expect(tracked).toHaveLength(1);
    });
});

describe('自定义值收敛', () => {
    const BUILTIN = ['chime', 'ding', 'pop'];

    it('内置 key 原样报', async () => {
        const a = await loadModule(true);
        expect(a.presetOrCustom('ding', BUILTIN)).toBe('ding');
    });

    it('用户填的直链 / 上传的音频 / 自起的名字，一律收敛成 custom', async () => {
        const a = await loadModule(true);
        for (const v of [
            'https://example.com/我的私人音效.mp3',
            'data:audio/mpeg;base64,SUQzBAAAAAA',
            '给小明同学的专属提示音',
        ]) {
            expect(a.presetOrCustom(v, BUILTIN)).toBe('custom');
        }
    });

    it('没设过就报默认值，不报空串', async () => {
        const a = await loadModule(true);
        expect(a.presetOrCustom(undefined, BUILTIN, '没设')).toBe('没设');
        expect(a.presetOrCustom('', BUILTIN, '没设')).toBe('没设');
    });

    it('微调数值只报调没调过，具体数字不出门', async () => {
        const a = await loadModule(true);
        expect(a.tweakedOrDefault(undefined)).toBe('默认');
        expect(a.tweakedOrDefault(0)).toBe('默认');
        expect(a.tweakedOrDefault(17)).toBe('调过');
        expect(a.tweakedOrDefault(-3)).toBe('调过');
    });
});

describe('角色开关汇总', () => {
    it('默认关的功能：问有没有人开过', async () => {
        const a = await loadModule(true);
        expect(a.anyCharToggle([undefined, false, undefined], false)).toBe('都没开');
        expect(a.anyCharToggle([undefined, true, false], false)).toBe('有人开');
    });

    it('默认开的功能：问有没有人特意关掉，而不是有没有人开着', async () => {
        const a = await loadModule(true);
        // 全是 undefined = 谁都没动过 = 都还开着。
        // 要是这里按「有没有人开着」问，答案永远是「有」，等于没信息。
        expect(a.anyCharToggle([undefined, undefined], true)).toBe('都开着');
        expect(a.anyCharToggle([undefined, false], true)).toBe('有人关掉');
    });

    it('一个角色都没有时不会误判', async () => {
        const a = await loadModule(true);
        expect(a.anyCharToggle([], false)).toBe('都没开');
        expect(a.anyCharToggle([], true)).toBe('都开着');
    });
});

describe('会话内发送条数', () => {
    /** 让 fake document 支持 visibilitychange，并能手动切到后台。 */
    function withVisibility() {
        const listeners: Array<() => void> = [];
        const doc = (globalThis as any).document;
        doc.visibilityState = 'visible';
        doc.addEventListener = (type: string, fn: () => void) => {
            if (type === 'visibilitychange') listeners.push(fn);
        };
        return () => {
            doc.visibilityState = 'hidden';
            listeners.forEach((fn) => fn());
            doc.visibilityState = 'visible';
        };
    }

    it('档位边界', async () => {
        const a = await loadModule(true);
        expect(a.bucketSessionMessages(0)).toBe('0');
        expect(a.bucketSessionMessages(10)).toBe('1-10');
        expect(a.bucketSessionMessages(11)).toBe('11-50');
        expect(a.bucketSessionMessages(50)).toBe('11-50');
        expect(a.bucketSessionMessages(200)).toBe('51-200');
        expect(a.bucketSessionMessages(201)).toBe('200+');
    });

    it('发消息本身一个请求都不发 —— 不产生时间线', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);
        withVisibility();

        for (let i = 0; i < 30; i++) a.noteMessageSent();
        expect(tracked).toHaveLength(0);
    });

    it('切到后台才报一次，只发区间', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);
        const goHidden = withVisibility();

        for (let i = 0; i < 30; i++) a.noteMessageSent();
        goHidden();

        expect(tracked).toEqual([['私聊会话发送条数', { 条数: '11-50' }]]);
    });

    it('反复切来切去，档位没变就不重复报', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);
        const goHidden = withVisibility();

        a.noteMessageSent();
        goHidden();
        goHidden();
        goHidden();
        expect(tracked).toHaveLength(1);

        // 跨到下一档才会再报一次
        for (let i = 0; i < 20; i++) a.noteMessageSent();
        goHidden();
        expect(tracked).toHaveLength(2);
        expect(tracked[1]).toEqual(['私聊会话发送条数', { 条数: '11-50' }]);
    });

    it('一条都没发过的会话，连监听器都不装，一个点都不产生', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);
        const goHidden = withVisibility();

        goHidden();
        expect(tracked).toHaveLength(0);
    });

    it('即时对话：失败档位边界', async () => {
        const a = await loadModule(true);
        expect(a.bucketInstantChatFailures(0)).toBe('0');
        expect(a.bucketInstantChatFailures(1)).toBe('1');
        expect(a.bucketInstantChatFailures(2)).toBe('2-5');
        expect(a.bucketInstantChatFailures(5)).toBe('2-5');
        expect(a.bucketInstantChatFailures(6)).toBe('6+');
    });

    it('即时对话：计数本身不发请求，切到后台才报一次档位', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);
        const goHidden = withVisibility();

        for (let i = 0; i < 12; i++) a.noteInstantChatRound();
        a.noteInstantChatFailure();
        expect(tracked).toHaveLength(0);

        goHidden();
        expect(tracked).toEqual([['本次会话即时对话', { 轮数: '11-50', 失败轮数: '1' }]]);
    });

    it('即时对话：两个档位都没变不重报，任一跨档会再报', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);
        const goHidden = withVisibility();

        a.noteInstantChatRound();
        goHidden();
        a.noteInstantChatRound();
        goHidden();
        expect(tracked).toEqual([['本次会话即时对话', { 轮数: '1-10', 失败轮数: '0' }]]);

        // 轮数没跨档、失败跨档，照样再报
        a.noteInstantChatFailure();
        goHidden();
        expect(tracked).toHaveLength(2);
        expect(tracked[1]).toEqual(['本次会话即时对话', { 轮数: '1-10', 失败轮数: '1' }]);
    });

    it('即时对话：只有上次会话遗留的云端失败时，轮数报 0', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);
        const goHidden = withVisibility();

        a.noteInstantChatFailure();
        goHidden();
        expect(tracked).toEqual([['本次会话即时对话', { 轮数: '0', 失败轮数: '1' }]]);
    });

    it('即时对话：一次都没发生过的会话不产生事件，私聊条数也不串进来', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);
        const goHidden = withVisibility();

        a.noteMessageSent();
        goHidden();
        expect(tracked).toEqual([['私聊会话发送条数', { 条数: '1-10' }]]);
    });
});

describe('上报出口', () => {
    it('window.umami 不存在时静默跳过，不抛', async () => {
        installFakeDom({ withUmami: false });
        const a = await loadModule(true);
        expect(() => a.trackEvent('打开调试面板')).not.toThrow();
    });

    it('压根没有 window 时也不抛 —— 埋点散在工具模块里，有的会在非浏览器环境被 import', async () => {
        const a = await loadModule(true);
        // 显式抹掉浏览器全局，模拟 worker / Node 里 import 到带埋点的叶子模块。
        delete (globalThis as any).window;
        delete (globalThis as any).document;
        delete (globalThis as any).navigator;

        expect(() => a.trackEvent('触发翻译白屏护栏')).not.toThrow();
        expect(() => a.initAnalytics()).not.toThrow();
    });

    it('事件名和枚举属性原样透传', async () => {
        installFakeDom({ withUmami: true });
        const a = await loadModule(true);
        a.trackEvent('打开记忆宫殿房间', { 房间: '情感空间' });
        expect(tracked).toEqual([['打开记忆宫殿房间', { 房间: '情感空间' }]]);
    });
});

/** 等直发请求的回包处理完（会话令牌、disabled 都是在回包里拿的）。 */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/**
 * 原生安装包（iOS / 安卓）不加载远程脚本，由模块自己向收集接口发同样的事件。
 * 这一组钉的是：发得出去、发的东西服务端认、而且绝不往页面里插远程 script。
 */
describe('原生安装包直发', () => {
    /** 模拟一台已经点过告知弹窗的原生设备。原生包的页面主机名就是 localhost。 */
    function nativeDevice(platform: 'ios' | 'android', opts: { noticed?: boolean; doNotTrack?: string } = {}) {
        native.platform = platform;
        installFakeDom({ hostname: 'localhost', doNotTrack: opts.doNotTrack });
        if (opts.noticed !== false) localStorage.setItem(NOTICE_KEY, 'done');
    }

    it('已确认弹窗、开关开着：向收集接口发页面访问和事件，不插远程 script', async () => {
        nativeDevice('ios');
        const a = await loadModule(true);
        a.initAnalytics();
        await a.whenAnalyticsNoticeResolved();
        a.trackEvent('打开见面', { 模式: '剧情' });

        expect(appended).toHaveLength(0);
        expect(sent.map(r => r.url)).toEqual([SEND_URL, SEND_URL]);
        expect(sent[0].body.payload.name).toBeUndefined();
        expect(sent[1].body.payload).toMatchObject({ name: '打开见面', data: { 模式: '剧情' } });
    });

    it('请求体和请求头跟 tracker 发的那份对得上，服务端才认', async () => {
        // 对照物是线上 script.js 的发送函数：POST、JSON、{ type, payload }、
        // payload 里是 website / screen / language / title / hostname / url / referrer / tag。
        nativeDevice('ios');
        const a = await loadModule(true);
        a.initAnalytics();
        await a.whenAnalyticsNoticeResolved();

        expect(sent[0].init.method).toBe('POST');
        expect(sent[0].init.keepalive).toBe(true);
        expect(sent[0].init.credentials).toBe('omit');
        expect(sent[0].init.headers).toEqual({
            'Content-Type': 'application/json',
            'x-umami-website-id': WEBSITE_ID,
            'x-umami-hostname': 'sullyos-ios',
        });
        expect(sent[0].body).toEqual({
            type: 'event',
            payload: {
                website: WEBSITE_ID,
                screen: '390x844',
                language: 'zh-CN',
                title: 'SullyOS·糯米机',
                hostname: 'sullyos-ios',
                url: '/',
                referrer: '',
                tag: APP_VERSION.split(' ')[0],
            },
        });
    });

    it('两个平台各用一个写死的主机名，面板上分得开，也不会跟开发机的 localhost 混在一起', async () => {
        nativeDevice('android');
        const a = await loadModule(true);
        a.initAnalytics();
        await a.whenAnalyticsNoticeResolved();
        expect(sent[0].body.payload.hostname).toBe('sullyos-android');
        expect(sent[0].init.headers['x-umami-hostname']).toBe('sullyos-android');
    });

    it('只发路径，查询串和 hash 不出门 —— 推送深链会把角色 id 挂在参数上', async () => {
        nativeDevice('ios');
        (globalThis as any).window.location = {
            hostname: 'localhost',
            pathname: '/index.html',
            search: '?openApp=chat&activeMsgCharId=char-POISON',
            hash: '#POISON',
            href: 'capacitor://localhost/index.html?openApp=chat&activeMsgCharId=char-POISON#POISON',
        };
        const a = await loadModule(true);
        a.initAnalytics();
        await a.whenAnalyticsNoticeResolved();

        expect(sent[0].body.payload.url).toBe('/index.html');
        expect(JSON.stringify(sent[0].body)).not.toContain('POISON');
    });

    it('服务端回的会话令牌下一条带回去，只放内存', async () => {
        nativeDevice('ios');
        const a = await loadModule(true);
        a.initAnalytics();
        await a.whenAnalyticsNoticeResolved();
        await settle();
        a.trackEvent('打开见面');

        expect(sent[1].init.headers['x-umami-cache']).toBe('cache-token');
        const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
        expect(keys.sort()).toEqual([COUNT_KEY, DISCLAIMER_KEY, NOTICE_KEY].sort());
    });

    it('服务端回 disabled 之后不再发', async () => {
        nativeDevice('ios');
        sendReply = async () => ({ disabled: true });
        const a = await loadModule(true);
        a.initAnalytics();
        await a.whenAnalyticsNoticeResolved();
        await settle();
        a.trackEvent('打开见面');
        expect(sent).toHaveLength(1);
    });

    it('发不出去不抛错、不阻塞 —— 断网、被拦、回包不是 JSON 都一样', async () => {
        nativeDevice('ios');
        const a = await loadModule(true);
        const rejected: unknown[] = [];
        const onRejection = (reason: unknown) => { rejected.push(reason); };
        process.on('unhandledRejection', onRejection);
        try {
            sendReply = () => Promise.reject(new TypeError('Failed to fetch'));
            expect(() => a.initAnalytics()).not.toThrow();
            await a.whenAnalyticsNoticeResolved();
            define('fetch', () => ({ then: () => { throw new Error('boom'); } }));
            expect(() => a.trackEvent('打开见面')).not.toThrow();
            define('fetch', () => { throw new Error('fetch 不可用'); });
            expect(() => a.trackEvent('打开记忆宫殿')).not.toThrow();
            await settle();
            expect(rejected).toEqual([]);
        } finally {
            process.off('unhandledRejection', onRejection);
        }
    });

    it('开关关着：一条都不发', async () => {
        nativeDevice('ios');
        const a = await loadModule(true);
        a.setAnalyticsEnabled(false);
        a.initAnalytics();
        await a.whenAnalyticsNoticeResolved();
        a.trackEvent('打开见面');
        expect(sent).toHaveLength(0);
        expect(appended).toHaveLength(0);
    });

    it('会话中途关掉开关，当场停', async () => {
        nativeDevice('android');
        const a = await loadModule(true);
        a.initAnalytics();
        await a.whenAnalyticsNoticeResolved();
        expect(sent).toHaveLength(1);

        a.setAnalyticsEnabled(false);
        a.trackEvent('打开见面');
        expect(sent).toHaveLength(1);
    });

    it('开了 Do Not Track：一条都不发', async () => {
        nativeDevice('ios', { doNotTrack: '1' });
        const a = await loadModule(true);
        a.initAnalytics();
        await a.whenAnalyticsNoticeResolved();
        a.trackEvent('打开见面');
        expect(sent).toHaveLength(0);
        expect(appended).toHaveLength(0);
    });

    it('没配环境变量的自行构建包：一条都不发，也不弹告知', async () => {
        nativeDevice('ios', { noticed: false });
        const a = await loadModule(false);
        a.initAnalytics();
        await a.whenAnalyticsNoticeResolved();
        a.trackEvent('打开见面');
        expect(sent).toHaveLength(0);
        expect(a.shouldShowAnalyticsNotice()).toBe(false);
    });

    it('非原生的 localhost 仍然是开发机：不发请求、不插脚本、不弹告知、不留痕', async () => {
        localStorage.clear();
        installFakeDom({ hostname: 'localhost' });
        const a = await loadModule(true);
        a.initAnalytics();
        a.trackEvent('打开见面');

        expect(sent).toHaveLength(0);
        expect(appended).toHaveLength(0);
        expect(a.shouldShowAnalyticsNotice()).toBe(false);
        expect(localStorage.length).toBe(0);
    });

    it('网页正式域名不走直发，照旧加载脚本', async () => {
        const a = await loadModule(true);
        a.initAnalytics();
        a.trackEvent('打开见面');
        expect(appended).toHaveLength(1);
        expect(sent).toHaveLength(0);
    });
});

/**
 * 统计地址随 .env.capacitor 提交在仓库里，自行构建或重新签名的安装包也拿得到。
 * 这一组钉的是：只有识别为官方的原生安装包才上报，其余一个请求都不发、不弹告知、不写告知状态。
 */
describe('非官方安装包', () => {
    function nativeDevice(platform: 'ios' | 'android', opts: { noticed?: boolean } = {}) {
        native.platform = platform;
        installFakeDom({ hostname: 'localhost' });
        if (opts.noticed) localStorage.setItem(NOTICE_KEY, 'done');
    }

    it.each([
        ['ios', 'unofficial'], ['ios', 'unknown'], ['android', 'unofficial'], ['android', 'unknown'],
    ] as const)('%s 包判为 %s：不发请求、不弹告知、不写告知状态', async (platform, source) => {
        nativeDevice(platform);
        deployment.source = source;
        const a = await loadModule(true);
        a.initAnalytics();
        a.trackEvent('打开见面');
        await a.whenAnalyticsNoticeResolved();
        a.trackEvent('打开记忆宫殿');
        await settle();

        expect(sent).toHaveLength(0);
        expect(appended).toHaveLength(0);
        expect(a.shouldShowAnalyticsNotice()).toBe(false);
        expect(localStorage.getItem(NOTICE_KEY)).toBeNull();
    });

    it('点过告知弹窗的设备换成非官方包，照样一条都不发', async () => {
        nativeDevice('ios', { noticed: true });
        deployment.source = 'unofficial';
        const a = await loadModule(true);
        a.initAnalytics();
        await a.whenAnalyticsNoticeResolved();
        a.trackEvent('打开见面');
        expect(sent).toHaveLength(0);
    });

    it('识别完成之前不弹告知、不发；识别为官方后才弹，点了参与再补发排着的事件', async () => {
        nativeDevice('ios');
        let finish!: (source: 'official') => void;
        deployment.pending = new Promise(resolve => { finish = resolve; });
        const a = await loadModule(true);
        a.initAnalytics();
        a.trackEvent('打开见面');
        await settle();
        expect(a.shouldShowAnalyticsNotice()).toBe(false);
        expect(sent).toHaveLength(0);

        finish('official');
        await a.whenAnalyticsNoticeResolved();
        expect(a.shouldShowAnalyticsNotice()).toBe(true);
        expect(sent).toHaveLength(0);

        a.answerAnalyticsNotice(true);
        expect(sent.map(r => r.body.payload.name)).toEqual([undefined, '打开见面']);
    });

    it('识别完成之前排着的事件，结果不是官方就整队丢掉', async () => {
        nativeDevice('android', { noticed: true });
        let finish!: (source: 'unknown') => void;
        deployment.pending = new Promise(resolve => { finish = resolve; });
        const a = await loadModule(true);
        a.initAnalytics();
        a.trackEvent('打开见面');
        finish('unknown');
        await a.whenAnalyticsNoticeResolved();
        a.trackEvent('打开记忆宫殿');
        await settle();
        expect(sent).toHaveLength(0);
    });

    it('网页版不看来源识别：非官方域名照旧加载脚本', async () => {
        deployment.source = 'unofficial';
        const a = await loadModule(true);
        a.initAnalytics();
        expect(appended).toHaveLength(1);
    });
});

/**
 * 求助卡片的次数是唯一不受开关和告知弹窗控制的一项（docs/analytics.md「求助卡片」）。
 * 这一组走真实的地区与正式包判断，钉住：只有它能出去，别的事件一个都带不出去。
 */
describe('求助卡片计数', () => {
    const app = { storeFresh: true, store: 'USA', system: 'US' };
    async function setup(opts: { platform?: 'ios' | 'android' | null; release?: boolean; configured?: boolean; prepare?: () => void } = {}) {
        native.platform = opts.platform === undefined ? 'ios' : opts.platform;
        installFakeDom({ hostname: 'localhost' });
        opts.prepare?.();
        vi.doMock('./iosAppIdentity', () => ({ getIosReleaseStatus: async () => ({ release: opts.release ?? true }) }));
        const a = await loadModule(opts.configured ?? true);
        const { countSelfHarmCard } = await import('./selfHarmNoticeCount');
        a.initAnalytics();
        await a.whenAnalyticsNoticeResolved();
        return { a, countSelfHarmCard };
    }
    let warn: ReturnType<typeof vi.spyOn>;
    beforeEach(() => { warn = vi.spyOn(console, 'warn').mockImplementation(() => {}); });
    afterEach(() => { vi.doUnmock('./iosAppIdentity'); warn.mockRestore(); });

    const off = () => { localStorage.setItem(NOTICE_KEY, 'done'); localStorage.setItem('os_analytics', '{"enabled":false}'); };
    it.each([['开关关着', off], ['告知弹窗还没点', () => {}]])('%s：只发出这一条，前后的其他事件都不发', async (_, prepare) => {
        const { a, countSelfHarmCard } = await setup({ prepare });
        const before = JSON.stringify(localStorage);
        a.trackEvent('打开见面');
        await countSelfHarmCard(app);
        a.trackEvent('打开记忆宫殿');
        await settle();
        expect(sent.map(r => r.body.payload.name)).toEqual(['显示求助卡片']);
        expect(JSON.stringify(localStorage)).toBe(before);
    });

    it('请求里只有固定字段：不带属性、会话令牌、屏幕、语言、标题和版本号', async () => {
        const { a, countSelfHarmCard } = await setup({ prepare: () => localStorage.setItem(NOTICE_KEY, 'done') });
        await settle();
        a.trackEvent('打开见面');
        await countSelfHarmCard(app);
        const request = sent[sent.length - 1];
        expect(request.url).toBe(SEND_URL);
        expect(request.init.credentials).toBe('omit');
        expect(request.init.headers).toEqual({ 'Content-Type': 'application/json' });
        expect(request.body).toEqual({
            type: 'event',
            payload: { website: WEBSITE_ID, hostname: 'sullyos-ios', url: '/', name: '显示求助卡片', id: 'crisis-card-count' },
        });
        // 参与统计时也只报一次，会话令牌不受影响
        expect(sent.filter(r => r.body.payload.name === '显示求助卡片')).toHaveLength(1);
        a.trackEvent('打开记忆宫殿');
        expect(sent[sent.length - 1].init.headers['x-umami-cache']).toBe('cache-token');
    });

    it.each([
        ['TestFlight 或开发包', { release: false }, app],
        ['非美国区', {}, { ...app, store: 'JPN' }],
        ['没配统计地址的构建', { configured: false }, app],
        ['网页版', { platform: null }, app],
        ['安卓包', { platform: 'android' as const }, app],
    ])('%s：不发', async (_, opts, regions) => {
        const { countSelfHarmCard } = await setup({ ...opts, prepare: off });
        await countSelfHarmCard(regions);
        expect(sent).toHaveLength(0);
    });

    it('不是官方包：不发，原因进日志', async () => {
        deployment.source = 'unofficial';
        const { countSelfHarmCard } = await setup();
        await countSelfHarmCard(app);
        expect(sent).toHaveLength(0);
        expect(warn).toHaveBeenCalledOnce();
    });

    it.each([
        ['断网', () => Promise.reject(new TypeError('Failed to fetch'))],
        ['服务器报错', async () => ({ ok: false, status: 500 })],
    ])('%s：不抛错、不重试，原因进日志', async (_, reply) => {
        const { countSelfHarmCard } = await setup({ prepare: off });
        const request = vi.fn(reply);
        define('fetch', request);
        await countSelfHarmCard(app);
        expect(request).toHaveBeenCalledOnce();
        expect(warn).toHaveBeenCalledWith(expect.any(String), expect.any(Error));
    });
});

/** 日活和月活靠数这一条的次数，多报、漏报、带上能认出设备的东西都算退化。 */
describe('活跃计数', () => {
    let warn: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    });
    afterEach(() => { vi.useRealTimers(); warn.mockRestore(); });

    const kinds = () => counted.map(r => r.body.payload.data.首次);
    async function launch(at: string) {
        vi.setSystemTime(new Date(at));
        const a = await loadModule(true);
        a.initAnalytics();
        await a.whenAnalyticsNoticeResolved();
        await settle();
        return a;
    }

    it('同一天只报一次；同月换一天报当日，跨月报当月；日期按北京时间算', async () => {
        await launch('2027-01-30T15:00:00Z'); // 北京 1 月 30 日 23:00
        await launch('2027-01-30T15:59:00Z');
        expect(kinds()).toEqual(['当月']);
        await launch('2027-01-30T16:00:00Z'); // 北京 1 月 31 日 00:00
        expect(kinds()).toEqual(['当月', '当日']);
        await launch('2027-01-31T16:00:00Z'); // 北京 2 月 1 日 00:00
        expect(kinds()).toEqual(['当月', '当日', '当月']);
        expect(localStorage.getItem(COUNT_KEY)).toBe('2027-02-01');
    });

    it('页面开着过夜，切回前台时补报；切到后台和当天来回切都不报', async () => {
        await launch('2027-01-10T04:00:00Z');
        setVisibility('hidden');
        setVisibility('visible');
        await settle();
        expect(kinds()).toEqual(['当月']);
        vi.setSystemTime(new Date('2027-01-11T04:00:00Z'));
        setVisibility('hidden');
        await settle();
        expect(kinds()).toEqual(['当月']);
        setVisibility('visible');
        setVisibility('visible');
        await settle();
        expect(kinds()).toEqual(['当月', '当日']);
    });

    it.each([
        ['网页版', null, 'sullyos-web'],
        ['iOS 包', 'ios' as const, 'sullyos-ios'],
        ['安卓包', 'android' as const, 'sullyos-android'],
    ])('%s：请求里只有固定字段，不带本机日期、会话令牌、屏幕、语言、版本号和页面域名', async (_, platform, hostname) => {
        native.platform = platform;
        localStorage.setItem(NOTICE_KEY, 'done');
        await launch('2027-01-10T04:00:00Z');
        expect(counted).toHaveLength(1);
        expect(counted[0].url).toBe(SEND_URL);
        expect(counted[0].init.credentials).toBe('omit');
        expect(counted[0].init.headers).toEqual({ 'Content-Type': 'application/json' });
        expect(counted[0].body).toEqual({
            type: 'event',
            payload: { website: WEBSITE_ID, hostname, url: '/', name: '活跃计数', id: 'active-count', data: { 首次: '当月' } },
        });
    });

    it.each([
        ['断网', () => Promise.reject(new TypeError('Failed to fetch'))],
        ['服务器报错', async () => ({ ok: false, status: 500 })],
    ])('%s：不写日期、原因进日志，切回前台再补', async (_, reply) => {
        const working = globalThis.fetch;
        define('fetch', reply);
        await launch('2027-01-10T04:00:00Z');
        expect(localStorage.getItem(COUNT_KEY)).toBeNull();
        expect(warn).toHaveBeenCalledWith(expect.any(String), expect.any(Error));
        define('fetch', working);
        setVisibility('visible');
        await settle();
        expect(kinds()).toEqual(['当月']);
        expect(localStorage.getItem(COUNT_KEY)).toBe('2027-01-10');
    });

    it.each([
        ['开关关着', () => localStorage.setItem('os_analytics', '{"enabled":false}')],
        ['开了 Do Not Track', () => installFakeDom({ doNotTrack: '1' })],
        ['告知弹窗还没点', () => localStorage.clear()],
        ['非官方安装包', () => { native.platform = 'ios'; deployment.source = 'unofficial'; localStorage.setItem(NOTICE_KEY, 'done'); }],
        ['开发机', () => installFakeDom({ hostname: 'localhost' })],
    ])('%s：不发，也不写日期', async (_, prepare) => {
        prepare();
        await launch('2027-01-10T04:00:00Z');
        setVisibility('visible');
        await settle();
        expect(counted).toHaveLength(0);
        expect(localStorage.getItem(COUNT_KEY)).toBeNull();
    });

    it('会话中途关掉开关，第二天切回前台不再报', async () => {
        const a = await launch('2027-01-10T04:00:00Z');
        a.setAnalyticsEnabled(false);
        vi.setSystemTime(new Date('2027-01-11T04:00:00Z'));
        setVisibility('visible');
        await settle();
        expect(kinds()).toEqual(['当月']);
    });
});

/**
 * 首次告知弹窗：需要看到弹窗的人，点掉之前一条都不能发。
 * 需要看的是新安装（所有平台）和原生安装包的老用户；一直在用网页版的老用户不弹。
 */
describe('首次告知弹窗', () => {
    /** 模拟 tracker 执行完。 */
    function scriptLoaded() {
        (globalThis as any).window.umami = {
            track: (name?: string, data?: unknown) => { tracked.push([name, data]); },
        };
        appended[0].fire('load');
    }

    function nativeOldUser(platform: 'ios' | 'android' = 'ios') {
        native.platform = platform;
        installFakeDom({ hostname: 'localhost' });
    }

    it('原生安装包的老用户也要看：点掉之前一条都不发', async () => {
        nativeOldUser();
        const a = await loadModule(true);
        a.initAnalytics();
        await a.whenAnalyticsNoticeResolved();
        a.trackEvent('数据规模', { 角色数: '1-3' });
        a.trackEvent('打开见面');

        expect(a.shouldShowAnalyticsNotice()).toBe(true);
        expect(sent).toHaveLength(0);
        expect(appended).toHaveLength(0);
    });

    it('原生：点「参与」后开始发，弹窗前排着的事件跟在页面访问后面补上', async () => {
        nativeOldUser('android');
        const a = await loadModule(true);
        a.initAnalytics();
        await a.whenAnalyticsNoticeResolved();
        a.trackEvent('数据规模', { 角色数: '1-3' });

        a.answerAnalyticsNotice(true);
        a.trackEvent('打开见面');

        expect(sent.map(r => r.body.payload.name)).toEqual([undefined, '数据规模', '打开见面']);
        expect(appended).toHaveLength(0);
        expect(a.shouldShowAnalyticsNotice()).toBe(false);
        expect(localStorage.getItem(NOTICE_KEY)).toBe('done');
    });

    it('原生：点「关闭统计」等于关掉设置里的开关，排着的事件一条都不补', async () => {
        nativeOldUser();
        const a = await loadModule(true);
        a.initAnalytics();
        await a.whenAnalyticsNoticeResolved();
        a.trackEvent('打开见面');

        a.answerAnalyticsNotice(false);
        a.trackEvent('打开记忆宫殿');

        expect(sent).toHaveLength(0);
        expect(a.isAnalyticsEnabled()).toBe(false);
        expect(a.shouldShowAnalyticsNotice()).toBe(false);
        expect(localStorage.getItem(NOTICE_KEY)).toBe('done');
    });

    it('只弹一次：点过之后下次启动直接上报', async () => {
        nativeOldUser();
        const first = await loadModule(true);
        first.initAnalytics();
        await first.whenAnalyticsNoticeResolved();
        first.answerAnalyticsNotice(true);
        sent = [];

        const second = await loadModule(true);
        second.initAnalytics();
        await second.whenAnalyticsNoticeResolved();
        expect(second.shouldShowAnalyticsNotice()).toBe(false);
        expect(sent).toHaveLength(1);
    });

    it('一直在用网页版的老用户不弹，也不写告知状态', async () => {
        const a = await loadModule(true);
        a.initAnalytics();

        expect(a.shouldShowAnalyticsNotice()).toBe(false);
        expect(appended).toHaveLength(1);
        expect(localStorage.getItem(NOTICE_KEY)).toBeNull();
    });

    it('网页新安装：点掉之前不加载脚本、不发事件', async () => {
        localStorage.clear();
        const a = await loadModule(true);
        a.initAnalytics();
        a.trackEvent('打开见面');

        expect(a.shouldShowAnalyticsNotice()).toBe(true);
        expect(appended).toHaveLength(0);
        expect(sent).toHaveLength(0);
    });

    it('网页新安装：点「参与」后才加载脚本，排着的事件照现有顺序补发', async () => {
        localStorage.clear();
        const a = await loadModule(true);
        a.initAnalytics();
        a.trackEvent('打开见面');

        a.answerAnalyticsNotice(true);
        expect(appended).toHaveLength(1);
        scriptLoaded();
        expect(tracked).toEqual([[undefined, undefined], ['打开见面', undefined]]);
    });

    it('网页新安装：点「关闭统计」后脚本始终不加载', async () => {
        localStorage.clear();
        const a = await loadModule(true);
        a.initAnalytics();
        a.answerAnalyticsNotice(false);
        a.initAnalytics();

        expect(appended).toHaveLength(0);
        expect(a.isAnalyticsEnabled()).toBe(false);
    });

    it('网页新安装：免责弹窗点完、告知还没点就关了页面，下次启动仍然要弹', async () => {
        // 下次启动时免责标记已经在了，光看它会被认成「一直在用的老用户」直接开始上报。
        localStorage.clear();
        const first = await loadModule(true);
        first.initAnalytics();
        localStorage.setItem(DISCLAIMER_KEY, '1700000000000');

        const second = await loadModule(true);
        second.initAnalytics();
        expect(second.shouldShowAnalyticsNotice()).toBe(true);
        expect(appended).toHaveLength(0);
    });

    it('新安装时开关关着或开了 DNT：这次不弹，但记着还没告知过，以后打开时要补弹', async () => {
        localStorage.clear();
        installFakeDom({ doNotTrack: '1' });
        const first = await loadModule(true);
        first.initAnalytics();
        expect(first.shouldShowAnalyticsNotice()).toBe(false);
        localStorage.setItem(DISCLAIMER_KEY, '1700000000000');

        installFakeDom();
        const second = await loadModule(true);
        second.initAnalytics();
        expect(second.shouldShowAnalyticsNotice()).toBe(true);
        expect(appended).toHaveLength(0);
    });

    it('弹窗组件自己不发埋点 —— 点掉之前不能有任何上报', () => {
        const source = readFileSync(path.resolve(__dirname, '../components/os/AnalyticsNoticePopup.tsx'), 'utf8');
        expect(source).not.toMatch(/trackEvent\s*\(/);
        expect(source).not.toMatch(/from ['"][^'"]*analytics['"]/);
    });

    it('开关、告知状态和计数日期都是设备状态：各用户空间共用、不进备份、不随迁入独立用户', async () => {
        const a = await loadModule(true);
        const { isSharedSpaceKey } = await import('./userSpaces');
        const { privateLocalExcluded } = await import('./userSpaceBackup');
        const { canMigrateLocalKey } = await import('./independentUserRemap');
        expect(a.ANALYTICS_NOTICE_KEY).toBe(NOTICE_KEY);
        expect(a.ACTIVE_COUNT_KEY).toBe(COUNT_KEY);
        for (const key of [NOTICE_KEY, 'os_analytics', COUNT_KEY]) {
            expect(isSharedSpaceKey(key)).toBe(true);
            expect(privateLocalExcluded(key)).toBe(true);
            expect(canMigrateLocalKey(key)).toBe(false);
        }
    });
});

it('咖啡馆新增动作仅有固定事件名', () => {
    const source = ['apps/BankApp.tsx','components/bank/BankGameMenu.tsx','components/bank/BankPatisserieStudio.tsx'].map(p=>readFileSync(path.resolve(__dirname,'..',p),'utf8')).join(' ');
    for (const event of ['切换存钱罐海报皮肤','投喂团子店员','手动存入心愿进度','点亮甜品名品邮票','拍板团子值班手记','手动刷新店铺情报志']) {
        expect(source).toMatch(new RegExp("(?:trackEvent|onEvent|onTrackEvent(?:\\?\\.)?)\\(\\s*['\"]"+event+"['\"]\\s*\\)"));
    }
});

it('存钱罐的开店和小票结局只报告固定原因', () => {
    const bank = readFileSync(path.resolve(__dirname, '../apps/BankApp.tsx'), 'utf8');
    for (const [event,values] of [
        ['存钱罐开店结果', ['就绪','读写失败']],
        ['存钱罐小票结果', ['已出小票','流水保存失败','店务保存失败']],
    ] as const) {
        const calls = bank.split("trackEvent('" + event + "',").slice(1).map(t=>t.split(');')[0]);
        expect(calls.length).toBe(2);
        for (const call of calls) expect(call.replace(/'[^']*'/g,'').replace(/结果|recorded/g,'')).toMatch(/^[{}?:,\s]*$/);
        expect(calls.flatMap(call=>[...call.matchAll(/'([^']*)'/g)].map(m=>m[1])).sort()).toEqual([...values].sort());
    }
});

it('服药不进使用统计：打卡、药盒计划、用药提醒都不发事件', () => {
    const panel = readFileSync(path.resolve(__dirname, '../components/lifeRecord/LifeRecordPanel.tsx'), 'utf8');
    const reminder = readFileSync(path.resolve(__dirname, '../components/lifeRecord/LifeReminderField.tsx'), 'utf8');
    expect(panel).toContain("if (module !== 'med') trackDiaryEvent('记录生活条目', { module });");
    expect(panel).not.toContain('保存药盒计划');
    expect(reminder).toContain("if (type !== 'med') trackDiaryEvent('设置生活提醒'");
    expect(panel + reminder).not.toMatch(/track\w*\([^)]*['"]med['"]/);
});
