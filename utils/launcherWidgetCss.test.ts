import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    LAUNCHER_WIDGET_CSS_SELECTOR_GROUPS,
    LAUNCHER_WIDGET_LOOKS,
    validateLauncherWidgetCss,
} from './launcherWidgetCss';
import { BUILTIN_WIDGET_KINDS } from './launcherWidgetKinds';

const allSelectors = LAUNCHER_WIDGET_CSS_SELECTOR_GROUPS.flatMap(group => [...group.selectors]);

describe('桌面组件自定义 CSS 校验', () => {
    it('放行以 .sully-widget 开头的选择器', () => {
        const css = [
            '.sully-widget{filter:drop-shadow(0 4px 8px #0002)}',
            '.sully-widget[data-widget-kind="clock"] span{color:#fff!important}',
            '.sully-widget[data-widget-size="2x2"]:hover{transform:scale(1.02)}',
            '.sully-widget-card[data-widget-look="glass"]{border-radius:12px!important}',
            '.sully-widget-title,.sully-widget-value{letter-spacing:.02em}',
            '@media (prefers-reduced-motion: reduce){.sully-widget{transition:none}}',
            '@keyframes pulse{from{opacity:.8}to{opacity:1}}',
        ].join('\n');
        expect(validateLauncherWidgetCss(css)).toMatchObject({ isValid: true, errors: [] });
        expect(validateLauncherWidgetCss('').isValid).toBe(true);
    });

    it('作用域外的选择器一律拒绝，包括 @media 里面和逗号后面的', () => {
        for (const css of [
            'body{display:none}',
            '.launcher-cell{opacity:0}',
            '.sully-widgetx{color:red}',
            '.sully-schedule-root{color:red}',
            '*{color:red}',
            '.sully-widget-card,.sully-chat-root{color:red}',
            '@media (min-width: 1px){html{display:none}}',
        ]) {
            const result = validateLauncherWidgetCss(css);
            expect(result.isValid, css).toBe(false);
            expect(result.errors.join('\n'), css).toContain('超出限定范围');
        }
    });

    it('拒绝标签字样、超长内容和非文本', () => {
        expect(validateLauncherWidgetCss('.sully-widget{}</style><script>alert(1)</script>').isValid).toBe(false);
        expect(validateLauncherWidgetCss(`.sully-widget{content:"${'a'.repeat(1024 * 1024)}"}`).errors[0]).toContain('过长');
        expect(validateLauncherWidgetCss(42).isValid).toBe(false);
    });

    it('选择器清单里的每一条都能通过校验', () => {
        const css = allSelectors.map(selector => `${selector}{color:red}`).join('\n');
        expect(validateLauncherWidgetCss(css).errors).toEqual([]);
    });

    it('选择器清单覆盖全部内置种类、组件源码里用到的全部 sully-widget-* 类名和卡片外观取值', () => {
        for (const kind of Object.keys(BUILTIN_WIDGET_KINDS)) {
            expect(allSelectors).toContain(`.sully-widget[data-widget-kind="${kind}"]`);
        }
        const dir = path.resolve(process.cwd(), 'components/launcher');
        const files = fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.tsx'));
        const used = new Set(files.flatMap(file => [...fs.readFileSync(path.join(dir, file), 'utf8').matchAll(/sully-widget-[a-z]+/g)].map(match => `.${match[0]}`)));
        expect(used.size).toBeGreaterThan(10);
        for (const className of used) expect(allSelectors).toContain(className);

        const card = fs.readFileSync(path.join(dir, 'WidgetCard.tsx'), 'utf8');
        const looks = /export type WidgetLook = ([^;]+);/.exec(card)?.[1].match(/'([a-z]+)'/g)?.map(text => text.slice(1, -1));
        expect(looks).toEqual([...LAUNCHER_WIDGET_LOOKS]);
    });
});

describe('组件样式不联网、不跳出作用域', () => {
    const errorOf = (css: string) => validateLauncherWidgetCss(css).errors.join('\n');

    it.each([
        ['@import', '@import url(https://x/a.css);\n.sully-widget{color:red}', '@import'],
        ['@import 转义', '@\\69mport "https://x/a.css";\n.sully-widget{color:red}', '@import'],
        ['@import 注释拆写', '@im/**/port "https://x/a.css";\n.sully-widget{color:red}', '@import'],
        ['外链 url()', '.sully-widget{background:url(https://x/a.png)}', 'url('],
        ['协议相对 url()', '.sully-widget{background:url("//x/a.png")}', 'url('],
        ['相对路径 url()', '.sully-widget{background:url(a.png)}', 'url('],
        ['url 转义', '.sully-widget{background:u\\72l(https://x/a.png)}', 'url('],
        ['url 注释拆写', '.sully-widget{background:ur/**/l(https://x/a.png)}', 'url('],
        ['属性选择器探测', '.sully-widget iframe[srcdoc*="a"]{--p:url(https://x/?a)}\n.sully-widget{background-image:var(--p,none)}', 'url('],
        ['断行的字符串后面接外链', '.sully-widget{color:red;background:url("data:x\n)}\n.sully-widget{background:url(https://x/a.png)}/*")}*/', 'url('],
        ['转义引号后面接外链', ".sully-widget{background:url(\\'data:x), url(https://x/a.png)}", 'url('],
        ['@import 转义后接 CRLF', '@\\69\r\nmport "https://x/a.css";\n.sully-widget{color:red}', '@import'],
        ['image()', '.sully-widget{background:image("https://x/a.png")}', 'src() 和 image()'],
        ['src() 用变量传地址', '.sully-widget{--a:"https://x/a.png";background:src(var(--a))}', 'src() 和 image()'],
        ['image-set()', '.sully-widget{background:image-set("https://x/a.png" 1x)}', 'image-set'],
        ['-webkit-image-set()', '.sully-widget{background:-webkit-image-set("https://x/a.png" 1x)}', 'image-set'],
        ['expression()', '.sully-widget{width:expression(alert(1))}', 'expression'],
        ['javascript:', '.sully-widget{background:url(javascript:alert(1))}', 'javascript'],
        ['& 嵌套选择器', '.sully-widget{ :has(&){display:none} }', '嵌套'],
        ['规则里再套规则', '.sully-widget{ .x{color:red} }', '嵌套'],
        ['规则里套 @media', '.sully-widget{ @media (min-width:1px){ color:red } }', '嵌套'],
        ['顶层 &', '& .sully-widget{color:red}', '嵌套'],
        ['转义写的 & 加嵌套', '.sully-widget{ :has(\\26){display:none} }', '嵌套'],
        ['注释里藏一半的嵌套', '.sully-widget{ /* } */ .x{color:red} }', '嵌套'],
    ])('拒绝 %s', (_name, css, hint) => {
        expect(validateLauncherWidgetCss(css).isValid).toBe(false);
        expect(errorOf(css)).toContain(hint);
    });

    it('放行 @media / @supports / @container / @layer 里的普通规则、url(data:…)、url(#片段) 和字符串里的符号', () => {
        const css = [
            '@media (max-width: 400px){.sully-widget-card{border-radius:12px!important}}',
            '@supports (backdrop-filter: blur(1px)){.sully-widget-card{backdrop-filter:blur(8px)!important}}',
            '@container (min-width: 100px){.sully-widget-title{font-size:15px}}',
            '@layer deco{.sully-widget{opacity:.98}}',
            '@media (min-width: 1px){@supports (display:grid){.sully-widget{display:block}}}',
            '.sully-widget-card{background:url(data:image/png;base64,AAAA) center/cover}',
            '.sully-widget-card{mask:url(#mask);filter:url( "#f" )}',
            '.sully-widget-title::after{content:"& { }"}',
            '@font-face{font-family:x;src:url(data:font/woff2;base64,AA)}',
            '@keyframes pulse{from{opacity:.8}to{opacity:1}}',
        ].join('\n');
        expect(validateLauncherWidgetCss(css)).toMatchObject({ isValid: true, errors: [] });
    });

    it('保存、挂到页面、协同安装三处都走同一个校验', () => {
        const editor = fs.readFileSync(path.resolve(process.cwd(), 'components/launcher/WidgetCustomCss.tsx'), 'utf8');
        expect(editor.match(/validateLauncherWidgetCss\(/g)?.length).toBe(2);
        const makers = fs.readFileSync(path.resolve(process.cwd(), 'features/collaboration/makers.ts'), 'utf8');
        expect(makers).toContain('validateLauncherWidgetCss(');
        const source = fs.readFileSync(path.resolve(process.cwd(), 'utils/launcherWidgetCss.ts'), 'utf8');
        expect(source).toContain('findUnsafeCss(');
    });
});

describe('组件样式校验耗时随长度线性增长', () => {
    it.each([
        ['没闭合的 url(data:', `.sully-widget{background:${'url(data:'.repeat(12000)}}`],
        // 开头的 & 让校验在共用的作用域检查之前就返回，量的是这里去注释、去字符串的那一步
        ['没闭合的字符串和注释', `& .sully-widget{content:"${'/*\\\''.repeat(30000)}}`],
    ])('%s', (_name, css) => {
        let best = Infinity;
        for (let i = 0; i < 3; i++) {
            const start = performance.now();
            validateLauncherWidgetCss(css);
            best = Math.min(best, performance.now() - start);
        }
        expect(best).toBeLessThan(200);
    });
});
