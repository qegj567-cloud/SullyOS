import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import acidOrbit from '../art/acid-orbit/acid-orbit.sully.json';
import acidLavender from '../art/acid-orbit/acid-orbit-lavender.sully.json';
import nocturne from '../art/acid-orbit/nocturne-line.sully.json';
import { COLLABORATION_CSS_EXAMPLE } from '../features/collaboration/appearance';
import { PROFILE_PRESETS } from '../presets/chat/profilePresets';
import { BUILTIN_APPEARANCE_PRESETS } from './builtinAppearance';
import { BUILTIN_WHITEBOX_PRESETS } from './builtinWhitebox';
import { BUBBLE_CSS_SCOPE } from './bubbleCss';
import { inspectImportedCss, type ImportedCssCategory } from './importedCssCheck';
import { JOURNAL_APPEARANCE_PRESETS } from './journalAppearance';
import { MEETING_READING_CSS, STORY_READING_CSS_EXAMPLE } from './meetingAppearance';
import { PROFILE_SCOPE } from './chatProfileAppearance';
import { validateScopedCss } from './scopedCss';

const problem = (css: string, category: ImportedCssCategory) => inspectImportedCss(css, category).problem;
const hosts = (css: string, category: ImportedCssCategory = 'whitebox') => inspectImportedCss(css, category).importHosts;

const SCOPED: Array<[ImportedCssCategory, string]> = [
    ['bubbles', '.sully-bubble-ai'], ['profile', '.chat-profile-sheet'], ['psyche', '.sully-psyche-card'], ['schedule', '.sully-schedule-card'],
    ['journal', '.sully-journal-root'], ['widgets', '.sully-widget-card'], ['date', '.meeting-reading'], ['story', '.meeting-reading'],
    ['collaboration', '.collab-ui-root'], ['avatar', '.sully-chat-avatar-wrap'], ['background', '.sully-chat-root'],
];

/** 每种写法都能让按文字切分的检查看漏范围外的规则。s 是该类别的正常选择器。 */
const ESCAPES: Array<[string, (s: string) => string]> = [
    ['嵌套里的 html:has(&)', s => `${s}{ html:has(&){display:none} }`],
    ['嵌套里的 html &', s => `${s}{ html &{display:none} }`],
    ['嵌套里的 :root,&', s => `${s}{ :root,&{display:none} }`],
    ['嵌套里的 :not(&)', s => `${s}{ :not(&){display:none} }`],
    ['嵌套里的 @media', s => `${s}{ @media all{ html:has(&){display:none} } }`],
    ['多余的右括号', s => `${s}{color:red}\n){}\nhtml{display:none}`],
    ['多余的右方括号', s => `${s}{color:red}\n]{}\nhtml{display:none}`],
    ['字符串里断行', s => `${s}{content:"\n} html{display:none} ${s}{content:"\n}`],
    ['断行的字符串后面接自定义属性', s => `${s}{"\n--a:{} html:has(&){display:none}}`],
    ['不带引号的 url() 里有引号', s => `${s}{background:url(a')} html{display:none} ${s}{background:url(b')}`],
    ['大写的 URL() 里有引号', s => `${s}{background:URL(a')} html{display:none} ${s}{background:URL(b')}`],
    ['转义的 url 函数名', s => `${s}{background:u\\72l(a')} html{display:none} ${s}{background:u\\72l(b')}`],
    ['转义的 @media', s => `@med\\69 a all{html{display:none}}`],
    ['规则外的自定义属性', s => `--x:a{} html{display:none}`],
    ['名字不合法的自定义属性', s => `${s}{-->a:{} html:has(&){display:none}}`],
    ['冒号前有杂字的自定义属性', s => `${s}{--a +:{} html:has(&){display:none}}`],
    ['@scope 里直接写属性', s => `@scope (html){display:none}`],
    // WebKit 会让属性作用到 html，Chrome 159 忽略
    ...['@media all', '@supports (color:red)', '@layer x', '@container (width > 0)'].map((rule): [string, (s: string) => string] => [`@scope 里的 ${rule} 直接写属性`, () => `@scope (html){${rule}{display:none}}`]),
    ['@media 里的 @scope 直接写属性', () => `@media all{@scope (html){@media all{display:none}}}`],
];
/** 明写的越界规则：按文字切分也看得见。 */
const OPEN: typeof ESCAPES = [
    ['# 开头的词后面接括号', s => `${s}{color:#url(")" ) } html{display:none} ${s}{content:"" }`],
    ['转义的斜杠接星号', s => `${s} \\/*x{color:red} html{display:none} /* */`],
    // 浏览器把 NUL 换成 U+FFFD，后面的 url( 因此是普通函数，引号照常成对
    ['NUL 接 url(', s => `${s}{background:\0url(a')'  ) } html{color:red} ${s}{content:' '} /*'*/`],
    ['单独一条', s => `${s}{color:red} html{display:none}`],
    ['@media 里的普通规则', s => `@media all{html{display:none}}`],
    ['@supports 里的普通规则', s => `@supports (color:red){html{display:none}}`],
    ['多条选择器里夹带', s => `${s},html{display:none}`],
];

describe('导入时拒绝范围外的规则', () => {
    // 除了这里手写的，另用随机拼接的 90 万段「检查通过」的样式在 Chrome 159 里核对过，没有一条规则落在范围外
    for (const [category, selector] of SCOPED) {
        it.each(category === 'bubbles' ? ESCAPES : [...ESCAPES, ...OPEN])(`${category}：%s`, (_, build) => {
            expect(problem(build(selector), category), build(selector)).not.toBeNull();
        });
    }

    it('这些写法原先都能通过保存时的检查，至少有十种', () => {
        const missed = (scope: Pick<RegExp, 'test'>, selector: string) => ESCAPES.filter(([, build]) => validateScopedCss(build(selector), scope, '').isValid).length;
        expect(missed(BUBBLE_CSS_SCOPE, '.sully-bubble-ai')).toBeGreaterThanOrEqual(10);
        expect(missed(PROFILE_SCOPE, '.chat-profile-sheet')).toBeGreaterThanOrEqual(10);
    });

    it('气泡里明写的越界规则照旧放行，同一段里藏起来的仍然拒绝', () => {
        for (const [name, build] of OPEN) expect(problem(build('.sully-bubble-ai'), 'bubbles'), name).toBeNull();
        // 已发布气泡里的常见写法
        for (const css of [':root{--main:#fff}', '.sully-chat-root{--main:#fff}', '.sully-voice-bar-spinner{color:red}', 'div[class*="max-w-sm"]:has([data-x="a"] > button) h3{color:red}', '.w-\\[280px\\] b/* 说明 */  i{color:red}']) {
            expect(problem(css, 'bubbles'), css).toBeNull();
        }
        expect(problem('body{color:red} .sully-bubble-ai{color:red}\n){}\nhtml{color:red}', 'bubbles')).toEqual({ reason: '此气泡样式的括号有误，无法导入' });
        expect(problem('body{color:red} .sully-bubble-ai{content:"\n} html{color:red} .sully-bubble-ai{content:"\n}', 'bubbles')?.selector).toBe('html');
    });

    it('气泡明写几条越界规则就放行几条，不能先明写一条空的再藏一条同名的', () => {
        const hidden = '.sully-bubble-ai{content:"\n} html{display:none} .sully-bubble-ai{content:"\n}';
        expect(problem(`html{} ${hidden}`, 'bubbles')?.selector).toBe('html');
        expect(problem(`html{} html{} ${hidden}`, 'bubbles')?.selector).toBe('html');
        expect(problem('html{color:red} body,html{color:red} @media all{html{color:red}}', 'bubbles')).toBeNull();
    });

    it('转义接长的范围名不算范围内', () => {
        expect(problem('.sully-widget\\.x{color:red}', 'widgets')).not.toBeNull();
        expect(problem('.meeting-reading\\_x{color:red}', 'date')).not.toBeNull();
        expect(problem('.collab-ui-root\\-x{color:red}', 'collaboration')).not.toBeNull();
        expect(problem('.sully-psych\\65 -card{color:red}', 'psyche')).toBeNull();
    });

    it('协同工作窗口的兄弟元素不在范围内', () => {
        expect(problem('.collab-ui-root ~ *{display:none}', 'collaboration')?.selector).toBe('.collab-ui-root ~ *');
    });

    it('解析失败时写明格式有误，原因和行号进日志，不带 CSS 原文', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        try {
            for (const css of ['.sully-bubble-ai{color:red', '.sully-bubble-ai{color:red}}', '```css\n.sully-bubble-ai{color:red}\n```', '<!--\n.sully-bubble-ai{color:red}\n-->']) {
                expect(problem(css, 'bubbles')?.reason, css).toBe('此气泡样式的格式有误，无法导入');
            }
            problem('/* 说明\n第二行 */ .sully-bubble-ai{\n// a\ncolor:red}\nsecretword', 'bubbles');
            expect(warn.mock.calls.map(([text]) => text)).toEqual([
                '[美化导入] 气泡样式解析失败：第 1 行，Unclosed block', '[美化导入] 气泡样式解析失败：第 1 行，Unexpected }',
                '[美化导入] 气泡样式解析失败：第 3 行，Unknown word', '[美化导入] 气泡样式解析失败：第 3 行，Unknown word',
                '[美化导入] 气泡样式解析失败：第 5 行，Unknown word',
            ]);
        } finally { warn.mockRestore(); }
    });

    it('头像框和聊天背景写在一段里时，两类的范围都算', () => {
        const css = '.sully-chat-avatar-wrap{color:red} .sully-chat-root{color:red}';
        expect(inspectImportedCss(css, 'avatar').problem?.selector).toBe('.sully-chat-root');
        expect(inspectImportedCss(css, 'avatar', 'background').problem).toBeNull();
        expect(inspectImportedCss(`${css} html{color:red}`, 'avatar', 'background').problem).toEqual({ reason: '此头像框和聊天背景样式包含超出头像框和聊天背景范围的规则，无法导入', selector: 'html' });
    });

    it('原因写明类别和选择器，过长的截断', () => {
        expect(problem('.sully-psyche-card{color:red} body .w-\\[1px\\][title="a b"]{color:red}', 'psyche')).toEqual({ reason: '此心象样式包含超出心象范围的规则，无法导入', selector: 'body .w-\\[1px\\][title="a b"]' });
        expect(problem(`body ${'.long-name'.repeat(40)}{color:red}`, 'profile')!.selector).toHaveLength(60);
        expect(problem('.sully-widget{background:url(https://a.example/x.png)}', 'widgets')?.reason).toContain('不支持联网');
        expect(problem('@import "https://a.example/x.css";', 'widgets')?.reason).toContain('不支持 @import');
    });
});

describe('正常写法照常导入', () => {
    const NORMAL: Array<[string, (s: string) => string]> = [
        ['Tailwind 转义类名', s => `${s} .w-\\[280px\\] .px-2\\.5 .hover\\:bg-white.w-1\\/2{color:red}`],
        ['转义的 & 是类名的一部分', s => `${s} .\\[\\&\\>p\\]\\:mt-0{color:red}`],
        ['后代之间用 + 和 ~', s => `${s} p + p, ${s} p ~ span{margin:0}`],
        ['@keyframes', s => `@keyframes glow{from{opacity:0}50.5%{opacity:.5}to{opacity:1}} @-webkit-keyframes glow{0%,100%{opacity:1}} ${s}{animation:glow 1s}`],
        ['@media、@supports、@container、@layer 包裹', s => `@media (max-width:430px) and (min-width:1px){${s}{color:red}} @supports (display:grid){@container (width > 1px){${s}{color:red}}} @layer x{${s}{color:red}}`],
        ['伪类和伪元素', s => `${s}::before{content:"\\201c";width:0} ${s}:hover::after{content:''} ${s}:not(:hover) b{color:red}`],
        ['属性选择器', s => `${s}[data-role="a}b{c"] i{color:red} ${s} [title='it\\'s, &']{color:red}`],
        ['!important 和内嵌 SVG', s => `${s}{color:red!important;background:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg'><path d='M0 0{}'/></svg>")!important}`],
        ['注释里的任何内容', s => `/* html{} @import "x"; } ' " */ ${s}/* 说明 */{color:red;/* } */}`],
        ['漏分号、多余分号和 // 注释', s => `${s}{color:red;; // 圆角 a@b.c\n border-radius:8px;\n width:1px height:2px}; ${s} b{\n// 只有注释\n}`],
        ['字符串里换行续写', s => `${s}::before{content:"a\\\nb{"}`],
        ['自定义属性里的大括号', s => `${s}{--x:{a:b};color:red}`],
        ['Windows 换行和 BOM', s => `\uFEFF${s}{\r\ncolor:red;\r\n}\r\n`],
    ];
    const ONLINE: typeof NORMAL = [
        ['外链图片', s => `${s}{background:url(https://img.example/a.png?x=1&y=(2)) , url( 'https://img.example/b.png' )}`],
        ['@font-face', s => `@font-face{font-family:"X";src:url(https://font.example/x.woff2) format("woff2");unicode-range:U+26,U+4E00-9FFF} ${s}{font-family:X}`],
    ];
    for (const [category, selector] of SCOPED) {
        // 组件样式自己的检查更严：不联网，注释里的 @import 和自定义属性里的大括号也不收
        const samples = category === 'widgets' ? NORMAL.filter(([name]) => !/^(?:注释里|自定义属性)/.test(name)) : [...NORMAL, ...ONLINE];
        it.each(samples)(`${category}：%s`, (_, build) => {
            // 协同工作的范围只认根元素本身和后代
            const css = build(category === 'collaboration' ? `${selector} .collab-composer` : selector);
            expect(inspectImportedCss(css, category), css).toEqual({ problem: null, importHosts: [] });
        });
    }

    it('空样式合格', () => {
        for (const css of ['', ' \n', '/* 空 */']) expect(problem(css, 'bubbles')).toBeNull();
    });

    it('括号嵌套再深也很快检查完', () => {
        const deep = '('.repeat(100_000) + ')'.repeat(100_000), started = performance.now();
        expect(problem(`.sully-bubble-ai{width:calc${deep}}`, 'bubbles')).toBeNull();
        expect(problem(`html:is${deep}{color:red}`, 'psyche')).not.toBeNull();
        expect(performance.now() - started).toBeLessThan(3000);
    });

    it('几 MB 的内嵌图片不影响解析', () => {
        const image = 'A'.repeat(6 * 1024 * 1024);
        expect(problem(`.sully-bubble-ai{background:url(data:image/png;base64,${image})} .sully-bubble-user{background:url("data:image/png;base64,${image}")}`, 'bubbles')).toBeNull();
    });
});

describe('@import', () => {
    it('列出域名，去重，认不出的统一写法', () => {
        expect(hosts(`@import url(https://fonts.example/a.css);@IMPORT "https://fonts.example/b.css" screen;
            @import url('//cdn.example/c.css');@\\69mport "https://esc\\61ped.example/d";@import "local.css";@import url(data:text/css,a{});@import "https://";`))
            .toEqual(['fonts.example', 'cdn.example', 'escaped.example', '无法识别的地址']);
    });

    it('显示的是浏览器实际加载的域名', () => {
        // 字符串里反斜杠接换行是续行，两个都不算内容；没去掉时 URL 会把反斜杠当成路径开头，显示成前半截
        for (const newline of ['\n', '\r\n', '\r', '\f']) {
            expect(hosts(`@import "https://good.example\\${newline}.evil.example/x.css";`)).toEqual(['good.example.evil.example']);
            expect(hosts(`@import url('https://good.example\\${newline}@evil.example');`)).toEqual(['evil.example']);
        }
        expect(hosts('@import "https://good.example@evil.example/x.css"; @import "https://evil2.example#good.example"; @import "https://good.example:pw@evil3.example/";'))
            .toEqual(['evil.example', 'evil2.example', 'evil3.example']);
        expect(hosts('@import "https:\\5c\\5c evil.example\\5c good.example";')).toEqual(['evil.example']);
    });

    it('注释、字符串、网址和其他名称里的不算', () => {
        expect(hosts('/* @import "https://a.example/a.css"; */ .x::before{content:"@import url(https://b.example)"} .y{background:url(https://c.example/@import)} @import-x "a"; .\\@import{color:red}')).toEqual([]);
    });

    it('白框写法不规范、解析失败时仍能找到', () => {
        for (const css of ['@import "https://a.example/a.css"; html{color:red}} body{', '<!-- @import "https://a.example/a.css"; -->', '--x:a{} @import "https://a.example/a.css";']) {
            expect(inspectImportedCss(css, 'whitebox'), css).toEqual({ problem: null, importHosts: ['a.example'] });
        }
    });

    it('有范围的类别同样列出，范围照查', () => {
        expect(hosts('@import "https://a.example/a.css"; .sully-bubble-ai{color:red}', 'bubbles')).toEqual(['a.example']);
        expect(problem('@import "https://a.example/a.css"; html{color:red}', 'psyche')).not.toBeNull();
    });
});

/** 源码里写死的 CSS 片段：取出含有规则的字符串。 */
const cssLiterals = (file: string, pattern: RegExp): string[] => {
    const found: string[] = [];
    const visit = (node: ts.Node) => {
        if (ts.isStringLiteralLike(node) && pattern.test(node.text) && /\{[^{}]*:[^{}]*\}/.test(node.text)) found.push(node.text);
        ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
    return found;
};

// 有一个被拒说明规则误伤了现有作品：改检查，不改样例
describe('仓库内置的预设和样例全部通过', () => {
    const passes = (css: string | undefined, category: ImportedCssCategory, label: string) => {
        if (css) expect(inspectImportedCss(css, category), label).toEqual({ problem: null, importHosts: [] });
    };
    it('装扮预设', () => {
        const packs = [...BUILTIN_WHITEBOX_PRESETS.map(item => item.read()), acidOrbit, acidLavender, nocturne] as Array<{ name: string; parts: any }>;
        for (const { name, parts } of packs) {
            expect(parts.css, name).toBeTruthy();
            passes(parts.css, 'whitebox', name);
            passes(parts.bubbles?.customCss, 'bubbles', name);
            passes(parts.psyche?.customCss, 'psyche', name);
            passes(parts.profile?.customCss, 'profile', name);
        }
    });
    it('名片、日记、见面、剧情、协同和桌面主题', () => {
        for (const item of PROFILE_PRESETS) passes(item.customCss, 'profile', item.name);
        for (const item of JOURNAL_APPEARANCE_PRESETS) passes(item.css, 'journal', item.name);
        passes(MEETING_READING_CSS, 'date', '阅读基础样式');
        passes(STORY_READING_CSS_EXAMPLE, 'story', '剧情示例');
        passes(COLLABORATION_CSS_EXAMPLE, 'collaboration', '协同示例');
        for (const { name, theme, chatThemes } of BUILTIN_APPEARANCE_PRESETS) {
            passes(theme.chatChromeCustomCss, 'whitebox', name);
            passes(theme.chatPsyche?.customCss, 'psyche', name);
            for (const bubble of chatThemes || []) passes(bubble.customCss, 'bubbles', name);
        }
    });
    it('编辑器自带的白框预设、气泡、日记片段和日程卡模板', () => {
        const whitebox = cssLiterals('components/chat/ChromeCssEditor.tsx', /\.sully-chat-header/);
        const bubbles = cssLiterals('components/chat/BubbleMaker.tsx', /^\s*\.sully-(?:bubble|voice)/);
        const journal = cssLiterals('components/journal/JournalAppearanceEditor.tsx', /^\s*\.sully-journal/);
        const schedule = cssLiterals('components/schedule/ScheduleAppearanceButton.tsx', /^\s*\.sully-schedule/);
        expect(whitebox.length).toBeGreaterThanOrEqual(8);
        expect(bubbles.length).toBeGreaterThanOrEqual(5);
        expect(journal.length).toBeGreaterThanOrEqual(3);
        expect(schedule.length).toBeGreaterThanOrEqual(3);
        for (const css of schedule) passes(css, 'schedule', css.slice(0, 40));
        for (const css of whitebox) passes(css, 'whitebox', css.slice(0, 40));
        for (const css of bubbles) passes(css, 'bubbles', css.slice(0, 40));
        for (const css of journal) passes(css, 'journal', css.slice(0, 40));
    });
    it('已发布作品的长选择器链', () => {
        const source = readFileSync('utils/chatNoticeCompat.test.ts', 'utf8');
        const chains = [...source.matchAll(/^const old\w+ = String\.raw`([^`]+)`/gm)].map(match => match[1]);
        expect(chains).toHaveLength(3);
        for (const chain of chains) {
            passes(`${chain}{color:red}`, 'whitebox', chain);
            // 有范围的类别里，范围名后面同样可以接这种写法
            passes(`.sully-psyche-card ${chain}{color:red}`, 'psyche', chain);
        }
    });
    it('测试页面里的美化样例', () => {
        const files = readdirSync('test/fixtures').filter(name => /\.tsx?$/.test(name)).map(name => `test/fixtures/${name}`);
        const samples: Array<[ImportedCssCategory, RegExp]> = [
            ['whitebox', /\.sully-chat-/], ['bubbles', /^\s*\.sully-(?:bubble|voice)/], ['psyche', /^\s*\.sully-psyche/],
            ['profile', /^\s*\.chat-profile-/], ['collaboration', /^\s*\.collab-ui-root/], ['date', /^\s*\.meeting-reading/],
        ];
        let count = 0;
        for (const file of files) for (const [category, pattern] of samples) for (const css of cssLiterals(file, pattern)) { passes(css, category, file); count++; }
        expect(count).toBeGreaterThan(0);
    });
});
