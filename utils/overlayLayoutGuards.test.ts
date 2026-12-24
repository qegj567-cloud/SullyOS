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

it('剧情放映厅和群聊列表：用户自写过顶栏、底栏样式时不叠加横屏铺底；铺底的透明边框只在有左右刘海时生效', () => {
    const story = read('components/date/story/StoryTheaterTheme.tsx');
    expect(story).toContain(":where(html[data-sully-side-notch]) .story-theme:not(:where([data-sully-own-chrome])) .sully-side-bleed.sully-side-bleed { border-inline-color: transparent !important; }");
    // 竖屏也写透明边框的话，用户给顶栏、底栏加的描边会缺左右两边
    expect(story).not.toMatch(/^\.story-theme .*sully-side-bleed/m);
    expect(story).toContain("<div data-sully-own-chrome={customCss ? '' : undefined} className={`story-theme ");
    const group = read('apps/GroupChat.tsx');
    expect(group).toContain("const ownListHeader = !systemCssRejected && systemCss.includes('.sully-group-list-header');");
    expect(group).toContain(`<div data-sully-own-chrome={ownListHeader ? '' : undefined} className="sully-group-list `);
});

it('520 结束页的内容放在可滚动的一层里，横屏够得到底部的「回到日常」', () => {
    const source = read('components/Like520Event.tsx'), done = source.slice(source.indexOf('const DoneView'));
    expect(done).toMatch(/<div className="absolute inset-0 overflow-y-auto">\s*<div className="[^"]*min-h-full[^"]*"[^>]*l520-done-fadein/);
});

it('笔友会书架的行高按内容定，卡片底部的「编辑设定」不被裁掉', () => {
    const grid = read('apps/NovelApp.tsx').match(/<div className="([^"]*)">\s*\{novels\.map/)?.[1].split(' ');
    expect(grid).toEqual(expect.arrayContaining(['grid', 'auto-rows-max', 'overflow-y-auto']));
});

it('陪伴桌面没设形象时，横屏把标题和「导入模型」排在底栏上方', () => {
    // 类名写在舞台组件里、规则写在桌面组件里，改一边会让另一边静默失效
    expect(read('components/call/VRMVideoCallStage.tsx')).toMatch(/rolePlacement \? '[^']*' : 'companion-empty-stage justify-center'/);
    const home = read('components/os/CompanionHome.tsx');
    expect(home).toMatch(/html\[data-sully-short\] \[data-companion-frame\] \.companion-empty-stage \{ justify-content:flex-end; padding-bottom:/);
    expect(home).toMatch(/html\[data-sully-short\] \[data-companion-frame\]:not\(\[data-companion-frame='tech'\]\) \.companion-empty-stage \{ padding-bottom:/);
});

it('首次引导里的向量记忆配置页也让开左右刘海', () => {
    expect(read('apps/MemoryPalaceApp.tsx')).toMatch(/data-guide=\{guideSetup \? 'memory-apis' : undefined\} style=\{\{ \.\.\.safeSidePad\(16\),/);
});

it('应用管理详情页的弹层在带间距的滚动区外面，遮罩顶部不露出一条', () => {
    const source = read('apps/AppManagerApp.tsx'), detail = source.slice(source.indexOf('const DetailPage'));
    const body = detail.slice(detail.indexOf('overflow-y-auto p-4 space-y-3'), detail.indexOf('\n    </div>\n'));
    expect(body).toContain('>举报</button>');
    expect(body).not.toMatch(/\{confirmDialog\}|<Modal|<CustomAppReportPanel/);
});

it('存钱罐深底顶栏用白色状态栏字，料理台浅底不用', () => {
    expect(read('apps/BankApp.tsx')).toContain("data-statusbar-tone={studio?.posterTheme === 'band' || (studio?.posterTheme === 'felt' && activeTab !== 'studio') ? 'light' : undefined}");
});

it('哔哔二级页的顶栏规则不按 span 写颜色，铃铛上的未读数字保持白色', () => {
    expect(read('apps/friendFeed.css')).not.toMatch(/\.friend-feed-header\s+span\b/);
});

it('私聊页并列挂着的组件不共用同一个 key', () => {
    const chat = read('apps/Chat.tsx'), keyOf = (name: string) => chat.match(new RegExp(`<${name}\\s+key=\\{(.+)\\}\\n?`))?.[1];
    expect(keyOf('ThinkingChainSettingsModal')).toBeTruthy();
    expect(keyOf('MemoryRepairPortal')).toBeTruthy();
    expect(keyOf('ThinkingChainSettingsModal')).not.toBe(keyOf('MemoryRepairPortal'));
});

it('查手机子页顶栏右侧按文字宽度撑开，「编辑」不折成两行', () => {
    const slot = read('apps/CheckPhone.tsx').match(/<div className="([^"]*)">\{right\}<\/div>/)?.[1].split(' ');
    expect(slot).toEqual(expect.arrayContaining(['min-w-9', 'shrink-0']));
    expect(slot).not.toContain('w-9');
});
