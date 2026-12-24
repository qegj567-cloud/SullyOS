// @vitest-environment jsdom
// 弹层与通栏条的样式守卫：只在真实界面里看得出来的叠加问题，用源码钉住。
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ConfirmDialogCard } from '../components/os/ConfirmDialog';
import ErrorDialog from '../components/os/ErrorDialog';
import { COLLABORATION_UI_THEME_CSS } from '../features/collaboration/themeCss';

const read = (path: string) => readFileSync(path, 'utf8');

it('协同工作各主题的边框色不染到顶栏和输入栏左右的铺底边框', () => {
    // appearance.css 的深色规则借 :is() 里的 :focus 抬到了三级类名，这条要四级才压得过
    expect(COLLABORATION_UI_THEME_CSS).toMatch(/\.collab-ui-root\S* (?:\.sully-side-bleed){3}\{border-inline-color:transparent!important\}/);
});

it('模块商店两个弹窗的动画互不覆盖：同名 keyframes 只定义一次', () => {
    const names = [...read('apps/vrWorld/SARModuleShop.tsx').matchAll(/@keyframes ([\w-]+)/g)].map(match => match[1]);
    expect(names).toContain('sar-module-sheet');
    expect(names.length).toBe(new Set(names).size);
});

it('确认框和报错框横屏的收紧带 !，不会被聊天预编译样式里的同名普通类盖过；弹出键盘时去掉图标', () => {
    const confirm = renderToStaticMarkup(createElement(ConfirmDialogCard, { title: '标题', variant: 'info', actions: null, children: '说明' }));
    const error = renderToStaticMarkup(createElement(ErrorDialog, { isOpen: true, title: '标题', details: '原因', onClose: () => {} }));
    for (const html of [confirm, error]) {
        expect(html).toContain('short-kb:!hidden');
        // 加宽用的 max-w 在预编译样式里没有同名类，不需要 !
        expect(html.match(/short:(?!!|max-w)[\w[]\S*/g)).toBeNull();
    }
});
