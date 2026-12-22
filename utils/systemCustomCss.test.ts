import { describe, expect, it } from 'vitest';
import { compileSystemCss, loadedRulesError, SYSTEM_CSS_PROMPT, systemSelectorError } from './systemCustomCss';
import { SYSTEM_SELECTOR_GROUPS } from './systemBeautyNames';

const errorOf = (css: unknown) => compileSystemCss(css).error;

describe('系统样式校验 · 拒绝', () => {
    it.each([
        ['反斜杠转义绕过名字结尾，命中 <html> 上的状态类', '.sully-statusbar\\-hidden body{display:none}', '反斜杠'],
        ['非 ASCII 字符续接名字', '.sully-dock中{color:red}', '系统界面名称'],
        ['嵌套 :has(&)', '.sully-dock{ html:has(&){display:none} }', '嵌套'],
        ['嵌套 html &', '.sully-dock{ html &{display:none} }', '嵌套'],
        ['嵌套 :not(&)', '.sully-dock{ :not(&){display:none} }', '嵌套'],
        ['规则里套 @media', '.sully-dock{ @media all{ color:red } }', '嵌套'],
        ['顶层 &', '.sully-dock:has(&){color:red}', '&'],
        ['多余的 ){}', '.sully-dock{color:red}\n){}\nhtml{display:none}', ''],
        ['多余的 ]{}', '.sully-dock{color:red}\n]{}\nhtml{display:none}', ''],
        ['字符串里断行', '.sully-dock::before{content:"\n} html{display:none} .sully-dock::after{content:"a"}', ''],
        ['字符串里断行，引号成对', '.sully-dock::before{content:"\n} html{display:none} .sully-dock::after{content:"}', '引号'],
        ['不带引号的 url 里有引号', ".sully-dock{background:url(a')} html{display:none} .sully-dock{background:url(b')}", ''],
        ['属性值里有大括号', '.sully-dock{--x:{a:b}}', ''],
        ['转义的 at 规则名', '@med\\69 a all{html{display:none}}', '反斜杠'],
        ['@import', '@import url(https://example.com/a.css);.sully-dock{color:red}', '@import'],
        ['@font-face', '@font-face{font-family:x;src:url(data:font/woff2;base64,AA)}', '@font-face'],
        ['@property', '@property --safe-top{syntax:"<length>";inherits:true;initial-value:0px}', '@property'],
        ['@scope', '@scope (html){display:none}', '@scope'],
        ['@layer', '@layer x{.sully-confirm{display:none!important}}', '@layer'],
        ['@namespace', '@namespace url(http://www.w3.org/1999/xhtml);', '@namespace'],
        ['@page', '@page{margin:0}', '@page'],
        ['外链图片', '.sully-dock{background:url(https://example.com/a.png)}', '联网'],
        ['转义写的外链', '.sully-dock{background:u\\72l(https://example.com/a.png)}', ''],
        ['image-set', '.sully-dock{background:-webkit-image-set("https://example.com/a.png" 1x)}', 'image-set'],
        ['覆盖应用自带动画', '@keyframes fade-in{from{opacity:0}to{opacity:0}}', 'user-'],
        ['动画步骤里写选择器', '@keyframes user-x{html{display:none}}', '动画'],
        ['后续兄弟', '.sully-shell-wallpaper ~ *{display:none}', '兄弟'],
        ['后续兄弟，不带空格', '.sully-statusbar~*{display:none}', '兄弟'],
        ['相邻兄弟', '.sully-shell-wash + div{display:none}', '兄弟'],
        ['不以登记名字开头', 'body .sully-dock{color:red}', '系统界面名称'],
        ['逗号后面的不合格', '.sully-dock, html{color:red}', '系统界面名称'],
        [':is() 之后的不合格', '.sully-dock:is(a,b), *{color:red}', '系统界面名称'],
        ['末尾多一个逗号', '.sully-dock,{color:red}', '系统界面名称'],
        ['@media 里的不合格', '@media all{html{display:none}}', '系统界面名称'],
        ['@media 里再套 @media', '@media all{@media all{.sully-dock{color:red}}}', '普通规则'],
        ['顶层直接写属性', 'color:red', ''],
        ['大括号没闭合', '.sully-dock{color:red', '语法'],
        ['HTML 标签', '</style><style>html{display:none}', 'HTML'],
        ['过长', `.sully-dock{color:red}${' '.repeat(1024 * 1024)}`, '1 MB'],
        ['不是文本', { css: 'x' }, '文本'],
    ])('%s', (_name, css, hint) => {
        const result = compileSystemCss(css);
        expect(result.error).toBeTruthy();
        expect(result.error).toContain(hint);
        expect(result.css).toBe('');
    });
    it('报错带行号', () => { expect(errorOf('.sully-dock{color:red}\n\nhtml{color:red}')).toBe('第 3 行：选择器须以系统界面名称开头（html）'); });
});

describe('系统样式校验 · 通过', () => {
    it('常见写法都放行，挂到页面的是重新拼出来的文本', () => {
        const css = [
            '/* 底栏 } " */ .sully-dock:hover, .sully-dock-item[data-launcher-item="chat"] .sully-app-icon-tile { background: url("data:image/png;base64,AA;}{") !important; }',
            '.sully-app-icon/**/::before { content: "\\201C a&b"; --x: calc(1px + (2px * 3)) }',
            '.launcher-desktop [data-launcher-item="chat"] .sully-app-icon:not(:has(> img, ~ b)):nth-child(2n+1) > span { color: red }',
            '.sully-statusbar[title="a~b+c"] { mask: url(#m) }',
            '@media (max-width: 400px) { .sully-lockscreen-time { font-size: 60px } }',
            '@supports (backdrop-filter: blur(1px)) { .sully-dock { backdrop-filter: blur(8px) } }',
            '@container (min-width: 100px) { .sully-widget-title { color: red } }',
            '@keyframes user-float { from { opacity: .8 } 50% { opacity: .9 } to { opacity: 1 } }',
            '.sully-dock { animation: user-float 3s infinite; background: url(data:image/png;base64,AAAA) }',
        ].join('\n');
        const { css: out, error } = compileSystemCss(css);
        expect(error).toBeNull();
        expect(out).not.toContain('底栏');
        expect(out).toContain('!important');
        expect(out).toContain('@keyframes user-float');
        expect(out).toMatch(/\.sully-app-icon(?:\/\*\*\/)?::before/);
        expect(errorOf(out)).toBeNull();
    });
    it('空文本算合法，不产出任何内容', () => {
        for (const css of ['', '  \n', '/* 备注 */']) expect(compileSystemCss(css)).toEqual({ css: '', error: null });
    });
    it('清单里的每个名字都能单独使用', () => {
        for (const selector of SYSTEM_SELECTOR_GROUPS.flatMap(group => [...group.selectors])) expect(systemSelectorError(selector), selector).toBeNull();
    });
    it('制作说明里的示例能通过校验，并列出全部名字', () => {
        const examples = SYSTEM_CSS_PROMPT.match(/^\..*\{ \}$/gm)!;
        expect(examples).toHaveLength(2);
        expect(errorOf(examples.join('\n'))).toBeNull();
        for (const selector of SYSTEM_SELECTOR_GROUPS.flatMap(group => [...group.selectors])) expect(SYSTEM_CSS_PROMPT).toContain(`${selector} `);
    });
});

describe('挂到页面后的复核', () => {
    const rule = (kind: string, props: object = {}) => ({ [Symbol.toStringTag]: kind, ...props });
    const style = (selectorText: string, cssRules: object[] = []) => rule('CSSStyleRule', { selectorText, cssRules });
    it('合格的规则通过，条件规则逐层检查', () => {
        expect(loadedRulesError([
            style('.sully-dock, .sully-dock-item:hover'),
            rule('CSSMediaRule', { cssRules: [style('.sully-lockscreen')] }), rule('CSSSupportsRule', { cssRules: [] }), rule('CSSContainerRule', { cssRules: [style('.sully-widget')] }),
            rule('CSSKeyframesRule', { name: 'user-a', cssRules: [{ keyText: '0%' }] }),
            // 旧浏览器没有 toStringTag，按 type 认
            { type: 1, selectorText: '.sully-dock' },
        ] as never)).toBeNull();
    });
    it.each([
        ['越界的选择器', style('html')],
        ['一组里有一条越界', style('.sully-dock, body')],
        ['条件规则里越界', rule('CSSMediaRule', { cssRules: [style('html')] })],
        ['带嵌套规则', style('.sully-dock', [style('&:hover')])],
        ['动画名没有前缀', rule('CSSKeyframesRule', { name: 'fade-in' })],
        ['字体', rule('CSSFontFaceRule')], ['级联层', rule('CSSLayerBlockRule', { cssRules: [] })], ['认不出的规则', { type: 3 }],
    ])('%s', (_name, bad) => { expect(loadedRulesError([style('.sully-dock'), bad] as never)).toBeTruthy(); });
});
