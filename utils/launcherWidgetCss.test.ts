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
        expect(validateLauncherWidgetCss(`.sully-widget{content:"${'a'.repeat(1024 * 1024)}"}`).errors[0]).toContain('太长');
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
