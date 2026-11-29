import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TemplateWidgetFrame } from '../components/launcher/TemplateWidgetFrame';
import type { LauncherCustomWidget } from '../types';
import {
    SAMPLE_CUSTOM_WIDGET,
    WIDGET_TEMPLATE_BANNED_TAGS,
    WIDGET_TEMPLATE_CSP,
    WIDGET_TEMPLATE_FIELDS,
    renderWidgetTemplate,
    validateCustomWidget,
    widgetTemplateNeeds,
} from './launcherWidgetTemplate';

const base = { id: 'card', name: '卡片', sizes: ['2x2'], html: '<div>{{char.name}}</div>', css: '' };
const withHtml = (html: string) => validateCustomWidget({ ...base, html });
const withCss = (css: string) => validateCustomWidget({ ...base, css });
const errorOf = (result: ReturnType<typeof validateCustomWidget>) => (result.ok ? '' : result.error);

describe('隔离层：TemplateWidgetFrame', () => {
    const source = readFileSync(fileURLToPath(new URL('../components/launcher/TemplateWidgetFrame.tsx', import.meta.url)), 'utf8');

    it('sandbox 恰好只有同源一项，源码里不出现其他权限名', () => {
        expect(source).toMatch(/sandbox="allow-same-origin"/);
        expect(source.match(/sandbox=/g)).toHaveLength(1);
        for (const token of ['allow-scripts', 'allow-forms', 'allow-popups', 'allow-top-navigation']) {
            expect(source).not.toContain(token);
        }
    });

    it('能同步渲染，属性齐全', () => {
        const markup = renderToStaticMarkup(React.createElement(TemplateWidgetFrame, {
            widget: SAMPLE_CUSTOM_WIDGET, data: { 'char.name': 'Noir' }, sizeKey: '2x2',
        }));
        expect(markup).toContain('sandbox="allow-same-origin"');
        expect(markup).toContain('referrerPolicy="no-referrer"');
        expect(markup).toContain('tabindex="-1"');
        expect(markup).toContain('aria-hidden="true"');
        expect(markup).toContain('pointer-events:none');
        expect(markup).toContain('title="角色此刻"');
        expect(markup).toContain('srcDoc=');
        expect(markup).not.toMatch(/allow-scripts/);
    });

    it('iframe 带 inert（CSS 盖不掉的不可交互），旧浏览器的兜底三项也在', () => {
        const markup = renderToStaticMarkup(React.createElement(TemplateWidgetFrame, {
            widget: SAMPLE_CUSTOM_WIDGET, data: {}, sizeKey: '2x2',
        }));
        expect(markup).toMatch(/<iframe[^>]* inert=""/);
        expect(source).toMatch(/\{ inert: '' \}/);
        expect(source).toContain('{...INERT}');
        for (const fallback of ['tabIndex={-1}', 'aria-hidden="true"', "pointerEvents: 'none'"]) expect(source).toContain(fallback);
    });
});

describe('renderWidgetTemplate', () => {
    it('CSP meta 逐字正确，且在模板内容之前', () => {
        const doc = renderWidgetTemplate({ ...base, css: '.x{color:red}' }, {}, '2x2');
        const meta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:">`;
        expect(WIDGET_TEMPLATE_CSP).toBe("default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:");
        expect(doc.startsWith(`<!doctype html><html><head>${meta}`)).toBe(true);
        expect(doc.indexOf(meta)).toBeLessThan(doc.indexOf('.x{color:red}'));
        expect(doc.indexOf(meta)).toBeLessThan(doc.indexOf('<body'));
    });

    it('body 带尺寸属性和宽高变量；尺寸不合法时退回模板第一个尺寸', () => {
        expect(renderWidgetTemplate(base, {}, '4x2')).toContain('<body data-size="4x2" style="--widget-w:4;--widget-h:2">');
        expect(renderWidgetTemplate({ ...base, sizes: ['2x1'] }, {}, '"><script>')).toContain('data-size="2x1"');
    });

    it('值一律转义，放在标签内容和属性里都逃不出去，不二次展开', () => {
        const widget = { ...base, html: '<p title="{{char.name}}">{{char.name}}</p><i>{{chat.lastMessage}}</i><b>{{user.name}}</b><s>{{mood.label}}</s>' };
        const doc = renderWidgetTemplate(widget, {
            'char.name': '"><script>alert(1)</script>',
            'chat.lastMessage': '</style><script>',
            'user.name': '{{char.name}}',
            'mood.label': "'onerror='`",
        }, '2x2');
        const body = doc.slice(doc.indexOf('<body'));
        expect(body).not.toContain('<script');
        expect(body).not.toContain('</style');
        expect(body).not.toContain('"><script');
        expect(body).not.toContain("'onerror='");
        expect(body).not.toContain('`');
        expect(body).toContain('&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
        expect(body).toContain('&#39;onerror=&#39;&#96;');
        // user.name 的值原样显示成文字 {{char.name}}，没有被换成角色名
        expect(body).toContain('<b>{{char.name}}</b>');
    });

    it('占位符两侧允许空白；缺的键换成空串；原型上的键不会被取到', () => {
        const doc = renderWidgetTemplate({ ...base, html: '<a>{{  char.name }}</a><b>{{chat.unread}}</b>' }, Object.create({ 'chat.unread': '9' }), '2x2');
        expect(doc).toContain('<a></a><b></b>');
        expect(renderWidgetTemplate({ ...base, html: '{{ char.name }}' }, { 'char.name': 'Noir' }, '2x2')).toContain('>Noir</body>');
    });

    it('css 里的 </style 被转义', () => {
        const doc = renderWidgetTemplate({ ...base, css: '.a{}</STYLE><script>x</script>' }, {}, '2x2');
        expect(doc).not.toMatch(/<\/style><script/i);
        expect(doc).toContain('<\\/style><script>x</script></style>');
    });

    it('脏输入不抛错', () => {
        const dirty = [null, undefined, {}, { html: 1, css: null, sizes: 'x' }, { ...base, sizes: [] }] as unknown as LauncherCustomWidget[];
        for (const widget of dirty) {
            expect(() => renderWidgetTemplate(widget, null as unknown as Record<string, string>, 'bad')).not.toThrow();
        }
        expect(() => renderWidgetTemplate(base, { 'char.name': 42 } as unknown as Record<string, string>, '2x2')).not.toThrow();
    });
});

describe('validateCustomWidget', () => {
    it('示例模板能通过', () => {
        expect(validateCustomWidget(SAMPLE_CUSTOM_WIDGET)).toEqual({ ok: true, widget: SAMPLE_CUSTOM_WIDGET });
        expect(SAMPLE_CUSTOM_WIDGET.css).toContain('[data-size="4x2"]');
    });

    it('合法模板通过：未知字段丢掉、名字去空白、尺寸去重', () => {
        const result = validateCustomWidget({ ...base, name: '  卡片 ', sizes: ['2x2', '4x2', '2x2'], open: 'chat', extra: 1, __proto__x: 2 }, { allowedApps: ['chat'] });
        expect(result).toEqual({ ok: true, widget: { id: 'card', name: '卡片', sizes: ['2x2', '4x2'], html: base.html, css: '', open: 'chat' } });
    });

    it('脏输入返回 ok:false 而不是抛错', () => {
        for (const raw of [null, undefined, [], 42, 'x', { ...base, sizes: '2x2' }, { ...base, html: 'x'.repeat(20001) }, { ...base, css: 'x'.repeat(50001) }]) {
            const result = validateCustomWidget(raw);
            expect(result.ok).toBe(false);
        }
    });

    it('id、name、sizes、html、css、open 各自的规则', () => {
        expect(validateCustomWidget({ ...base, id: 'a#b' }).ok).toBe(false);
        expect(validateCustomWidget({ ...base, id: 'a:b' }).ok).toBe(false);
        expect(validateCustomWidget({ ...base, id: 'Abc' }).ok).toBe(false);
        expect(validateCustomWidget({ ...base, id: 'a'.repeat(33) }).ok).toBe(false);
        expect(validateCustomWidget({ ...base, name: '   ' }).ok).toBe(false);
        expect(validateCustomWidget({ ...base, name: '字'.repeat(31) }).ok).toBe(false);
        expect(validateCustomWidget({ ...base, name: '字'.repeat(30) }).ok).toBe(true);
        expect(validateCustomWidget({ ...base, sizes: [] }).ok).toBe(false);
        expect(validateCustomWidget({ ...base, sizes: ['1x1', '2x1', '2x2', '4x1', '4x2', '4x4', '4x6'] }).ok).toBe(false);
        expect(errorOf(validateCustomWidget({ ...base, sizes: ['2x2', '5x1'] }))).toContain('5x1');
        expect(validateCustomWidget({ ...base, html: '  ' }).ok).toBe(false);
        expect(validateCustomWidget({ ...base, css: undefined }).ok).toBe(false);
        expect(validateCustomWidget({ ...base, open: '' }).ok).toBe(false);
        expect(validateCustomWidget({ ...base, open: 7 }).ok).toBe(false);
        expect(validateCustomWidget({ ...base, open: 'chat' }).ok).toBe(true);
        expect(errorOf(validateCustomWidget({ ...base, open: 'evil' }, { allowedApps: ['chat'] }))).toContain('evil');
    });

    it.each([
        ['<script>alert(1)</script>', 'script'],
        ['<SCRIPT>alert(1)</SCRIPT>', 'script'],
        ['< script>alert(1)</script>', 'script'],
        ['<scr\nipt>alert(1)</script>', 'script'],
        ['<iframe></iframe>', 'iframe'],
        ['<frame>', 'frame'],
        ['<object></object>', 'object'],
        ['<embed>', 'embed'],
        ['<link rel="stylesheet">', 'link'],
        ['<meta http-equiv="refresh" content="0">', 'meta'],
        ['<base>', 'base'],
        ['<form><button>x</button></form>', 'form'],
        ['<style>.a{}</style>', 'style'],
        ['<svg><foreignObject></foreignObject></svg>', 'foreignObject'],
    ])('拒绝标签 %j', (html, tag) => {
        const error = errorOf(withHtml(html));
        expect(error).toContain(tag === 'style' ? 'css 字段' : `<${tag}>`);
    });

    it('拒绝事件属性', () => {
        expect(withHtml('<img src="" onerror="x">').ok).toBe(false);
        expect(withHtml('<div ONCLICK = "x">a</div>').ok).toBe(false);
        expect(withHtml('<img/onload=x>').ok).toBe(false);
    });

    it('拒绝 javascript: / vbscript: 和它们的常见绕法', () => {
        expect(withHtml('<a href="javascript:alert(1)">x</a>').ok).toBe(false);
        expect(withHtml('<a href="JaVaScRiPt:alert(1)">x</a>').ok).toBe(false);
        expect(withHtml('<a href="java\nscript:alert(1)">x</a>').ok).toBe(false);
        expect(withHtml('<a href="&#106;avascript:alert(1)">x</a>').ok).toBe(false);
        expect(withHtml('<a href="&#x6A;avascript&colon;alert(1)">x</a>').ok).toBe(false);
        expect(withHtml('<a href="vbscript:msgbox">x</a>').ok).toBe(false);
        expect(errorOf(withHtml('<a href="&#106;avascript:x">x</a>'))).toContain('javascript:');
    });

    it('拒绝 srcdoc', () => {
        expect(errorOf(withHtml('<div srcdoc="&lt;p&gt;">x</div>'))).toContain('srcdoc');
    });

    it('地址属性只允许 data: 或完整的图片占位符', () => {
        expect(withHtml('<img src="https://evil.example/a.png">').ok).toBe(false);
        expect(withHtml("<img src='//evil.example/a.png'>").ok).toBe(false);
        expect(withHtml('<img src=a.png>').ok).toBe(false);
        expect(withHtml('<video poster="http://x/p.png"></video>').ok).toBe(false);
        expect(withHtml('<table background="http://x/bg.png"></table>').ok).toBe(false);
        expect(withHtml('<svg><use xlink:href="http://x/s.svg#a"></use></svg>').ok).toBe(false);
        expect(withHtml('<svg><use href="http://x/s.svg#a"></use></svg>').ok).toBe(false);
        expect(withHtml('<img srcset="data:image/png;base64,AAAA 1x, https://x/b.png 2x">').ok).toBe(false);
        expect(withHtml('<img src="{{chat.lastMessage}}">').ok).toBe(false);
        expect(withHtml('<img src="{{char.avatar}}x">').ok).toBe(false);
        expect(withHtml('<img src="{{char.avatar}}">').ok).toBe(true);
        expect(withHtml('<img src="{{ char.avatar }}">').ok).toBe(true);
        expect(withHtml('<img src="data:image/png;base64,AAAA">').ok).toBe(true);
        expect(withHtml('<img srcset="data:image/png;base64,AA,BB 1x, data:image/png;base64,CC 2x">').ok).toBe(true);
    });

    it('内联样式里的 url() 只允许 data: 或图片占位符，CSS 转义绕不过', () => {
        expect(withHtml('<div style="background:url(https://x/a.png)">a</div>').ok).toBe(false);
        expect(withHtml('<div style="background:u\\72l(https://x/a.png)">a</div>').ok).toBe(false);
        expect(withHtml('<div style="background:url(&quot;https://x/a.png&quot;)">a</div>').ok).toBe(false);
        expect(withHtml('<div style="background:url(\'{{char.avatar}}\')">a</div>').ok).toBe(true);
        expect(withHtml('<div style="background:url(data:image/png;base64,AA)">a</div>').ok).toBe(true);
    });

    it('占位符放进属性必须带引号；style 里只允许 url() 里的图片占位符', () => {
        expect(errorOf(withHtml('<div title={{char.name}}>a</div>'))).toContain('双引号');
        expect(withHtml('<div style="color:{{mood.label}}">a</div>').ok).toBe(false);
        expect(withHtml('<div class="mood-{{mood.label}}" title="{{char.name}}">a</div>').ok).toBe(true);
    });

    it('词表外的占位符报错并列出名字', () => {
        const error = errorOf(withHtml('<p>{{char.nickname}} {{ weather.temp }} {{char.name}}</p>'));
        expect(error).toContain('{{char.nickname}}');
        expect(error).toContain('{{weather.temp}}');
        expect(error).not.toContain('{{char.name}}、');
    });

    it('css 的拒绝项', () => {
        expect(withCss('.a{}</style><script>').ok).toBe(false);
        expect(withCss('.a{}</STYLE >').ok).toBe(false);
        expect(withCss('@import url(data:text/css,);').ok).toBe(false);
        expect(withCss('@IMPORT "x.css";').ok).toBe(false);
        expect(withCss('@\\69mport "x.css";').ok).toBe(false);
        expect(withCss('.a{width:expression(alert(1))}').ok).toBe(false);
        expect(withCss('.a{background:url(javascript:alert(1))}').ok).toBe(false);
        expect(withCss('.a{background:url(https://x/a.png)}').ok).toBe(false);
        expect(withCss('.a{background:url( "//x/a.png" )}').ok).toBe(false);
        expect(withCss('.a{background:u\\72l(https://x/a.png)}').ok).toBe(false);
        expect(withCss('[data-secret^="a"]{background:url(https://x/?a)}').ok).toBe(false);
        expect(withCss('.a{background:image-set("https://x/a.png" 1x)}').ok).toBe(false);
        expect(withCss('.a{background:url("data:image/png;base64,AA")}').ok).toBe(true);
        expect(withCss('@font-face{font-family:x;src:url(data:font/woff2;base64,AA)}').ok).toBe(true);
    });

    it('css 里不支持占位符', () => {
        const error = errorOf(withCss('.a::after{content:"{{char.name}}"}'));
        expect(error).toContain('css 里不能用占位符');
        expect(error).toContain('{{char.name}}');
    });
});

describe('占位符词表', () => {
    it('键集合与约定清单逐项相等', () => {
        expect(WIDGET_TEMPLATE_FIELDS.map(field => field.key)).toEqual([
            'time.hhmm', 'date.month', 'date.day', 'date.weekday', 'user.name', 'char.name', 'char.avatar',
            'chat.lastMessage', 'chat.lastTime', 'chat.unread', 'schedule.time', 'schedule.activity', 'schedule.emoji',
            'schedule.location', 'schedule.nextTime', 'schedule.nextActivity', 'mood.label', 'mood.emoji',
            'bank.currency', 'bank.expense', 'bank.income', 'bank.balance',
            'anniversary.title', 'anniversary.days', 'anniversary.date', 'anniversary.state',
        ]);
        for (const field of WIDGET_TEMPLATE_FIELDS) expect(field.label.length).toBeGreaterThan(0);
        expect(WIDGET_TEMPLATE_FIELDS.find(field => field.key === 'char.avatar')?.sample).toBe('');
        expect(['future', 'today', 'past', '']).toContain(WIDGET_TEMPLATE_FIELDS.find(field => field.key === 'anniversary.state')?.sample);
    });

    it('widgetTemplateNeeds 只收词表里的前缀', () => {
        expect(widgetTemplateNeeds(SAMPLE_CUSTOM_WIDGET)).toEqual(new Set(['char', 'schedule']));
        expect(widgetTemplateNeeds({ html: '{{ bank.balance }}{{time.hhmm}}{{weather.temp}}' })).toEqual(new Set(['bank', 'time']));
        expect(widgetTemplateNeeds({ html: 1 as unknown as string })).toEqual(new Set());
    });
});

describe('模板词表和取数、种类表对得上', () => {
    it('校验认的占位符正好是取数 Hook 给的那些键', async () => {
        const { WIDGET_TEMPLATE_KEYS } = await import('./launcherWidgetData');
        expect(WIDGET_TEMPLATE_FIELDS.map(field => field.key).sort()).toEqual([...WIDGET_TEMPLATE_KEYS].sort());
    });

    it('只用了心情占位符的模板也能指定角色', async () => {
        const { launcherWidgetKinds } = await import('./launcherWidgetKinds');
        const kinds = launcherWidgetKinds({ launcherCustomWidgets: [{ ...SAMPLE_CUSTOM_WIDGET, id: 'mood', html: '<b>{{ mood.label }}</b>' }] });
        expect(kinds['custom:mood'].fields).toEqual(['character']);
    });
});

describe('SVG 动画元素与片段引用', () => {
    it.each(['set', 'animate', 'animateMotion', 'animateTransform', 'discard', 'mpath'])('拒绝 SVG 动画元素 <%s>', tag => {
        const html = `<svg><a><${tag} attributeName="href" to="https://x/{{chat.lastMessage}}"/><text>点我</text></a></svg>`;
        expect(errorOf(withHtml(html))).toContain(`<${tag}>`);
        expect(withHtml(html.replace(`<${tag}`, `<${tag.toUpperCase()}`)).ok).toBe(false);
    });

    it('href / xlink:href 的 #片段、html 和 css 里的 url(#id) 放行', () => {
        expect(withHtml('<svg><defs><linearGradient id="g"></linearGradient></defs><rect fill="url(#g)"/><use href="#g"/><use xlink:href="#g"/></svg>').ok).toBe(true);
        expect(withHtml('<div style="mask:url(#m)">a</div>').ok).toBe(true);
        expect(withCss('.a{fill:url(#grad);filter:url( "#f" )}').ok).toBe(true);
        // 片段只在 href 类属性里放行，src 这类地址属性照旧
        expect(withHtml('<img src="#a">').ok).toBe(false);
        expect(withHtml('<svg><use href="https://x/#g"/></svg>').ok).toBe(false);
    });
});

describe('css 的拒绝项在解开转义、去掉注释之后检查', () => {
    it.each([
        ['@im/**/port "x.css";', '@import'],
        ['.a{background:ur/**/l(https://x/a.png)}', 'url('],
        ['.a{background:u\\72/**/l(https://x/a.png)}', 'url('],
        ['.a{background:url(/**/https://x/a.png)}', 'url('],
        ['.a{background:image/**/-set("https://x/a.png" 1x)}', 'image-set'],
        ['.a{width:expr/**/ession(1)}', 'expression'],
        ['.a{background:url(java/**/script:x)}', 'javascript'],
    ])('拒绝 %j', (css, hint) => {
        expect(errorOf(withCss(css))).toContain(hint);
    });
});

describe('校验耗时随输入长度线性增长', () => {
    const sp = (n: number) => ' '.repeat(n);
    const fastest = (run: () => void) => {
        let best = Infinity;
        for (let i = 0; i < 5; i++) {
            const start = performance.now();
            run();
            best = Math.min(best, performance.now() - start);
        }
        return best;
    };
    // 平方级的写法在 2 万字符上要一百多毫秒；线性的不到 1 毫秒。取 5 次里最快的一次，上限放宽到 50ms 防 CI 抖动
    it.each([
        ['style 里 url( 后面一长串空白', { html: `<div style="url(${sp(19900)}data:x)"></div>` }],
        ['style 里空的 url( 加一长串空白', { html: `<div style="url(${sp(19900)})"></div>` }],
        ['srcset 里一长串逗号', { html: `<img srcset="data:a${','.repeat(19900)}x">` }],
        ['一长串 <', { html: `<p>${'< '.repeat(9990)}</p>` }],
        ['占位符里一长串空白', { html: `<p>{{${sp(19990)}</p>` }],
        ['css 里 url( 后面一长串空白', { css: `.a{background:url(${sp(49900)}data:x)}` }],
        ['css 里一长串没闭合的注释', { css: '/*'.repeat(24000) }],
    ])('%s', (_name, patch) => {
        expect(fastest(() => validateCustomWidget({ ...base, ...patch }))).toBeLessThan(50);
    });
});

describe('禁用标签清单', () => {
    it('导出的清单就是校验拒绝的那些标签', () => {
        expect(WIDGET_TEMPLATE_BANNED_TAGS).toContain('foreignObject');
        expect(WIDGET_TEMPLATE_BANNED_TAGS).toContain('animateMotion');
        for (const tag of WIDGET_TEMPLATE_BANNED_TAGS) {
            expect(withHtml(`<${tag}></${tag}>`).ok, tag).toBe(false);
        }
    });
});
