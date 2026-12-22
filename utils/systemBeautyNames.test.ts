import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { SYSTEM_SCOPE_HINT, SYSTEM_SCOPE_REGEX, SYSTEM_SELECTOR_GROUPS, describeSystemClass } from './systemBeautyNames';
import { PROFILE_SCOPE, PROFILE_SELECTORS, describeProfileClass } from './chatProfileAppearance';
import { JOURNAL_APPEARANCE_PRESETS, JOURNAL_CSS_SCOPE_REGEX, JOURNAL_CUSTOM_CSS_SELECTORS, describeJournalClass } from './journalAppearance';
import { SCHEDULE_CSS_SCOPE_REGEX, SCHEDULE_CUSTOM_CSS_SELECTORS, describeScheduleClass } from './scheduleAppearance';
import { WHITEBOX_SCOPE_REGEX, WHITEBOX_SELECTOR_GROUPS, describeChatClass } from './chatWhitebox';
import { BUBBLE_HOOKS, VOICE_HOOKS } from './bubbleCss';
import { LAUNCHER_WIDGET_CSS_SELECTOR_GROUPS } from './launcherWidgetCss';
import { BEAUTY_NAMES_SNAPSHOT } from './beautyNamesSnapshot';
import { validateScopedCss } from './scopedCss';

const namesIn = (selectors: readonly string[]) => [...new Set(selectors.flatMap(selector => selector.match(/\.[\w-]+/g) || []).map(name => name.slice(1)))];
const listed = namesIn(SYSTEM_SELECTOR_GROUPS.flatMap(group => [...group.selectors]));
const chatNames = namesIn(WHITEBOX_SELECTOR_GROUPS.flatMap(group => [...group.selectors]));
const profileNames = namesIn(PROFILE_SELECTORS);
// 聊天里的日程修改回执归在聊天清单；is-inactive 是双页上的状态类，不单独使用
const scheduleNames = namesIn(SCHEDULE_CUSTOM_CSS_SELECTORS).filter(name => !name.startsWith('sully-schedule-change'));
const journalNames = namesIn(JOURNAL_CUSTOM_CSS_SELECTORS).filter(name => name !== 'is-inactive');

/** 去掉注释后的源码；className 里的名字前面不会是点、连字符或单词字符。 */
const sources = ['components', 'apps'].flatMap(dir => (readdirSync(dir, { recursive: true }) as string[])
    .filter(file => /\.tsx?$/.test(file) && !file.includes('.test.'))
    .map(file => [`${dir}/${file}`, readFileSync(`${dir}/${file}`, 'utf8')] as const)
    .filter(([, source]) => /sully-|launcher-|navigation-ball|special-|widget-horizon|homely-|companion-themed-lock|chat-profile-|tc-chat-ticket|qixi-chat-card/.test(source))
    .map(([file, source]) => [file, ts.transpileModule(source, { compilerOptions: { removeComments: true, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ESNext } }).outputText] as const));
const usedWith = (prefix: string) => {
    const pattern = new RegExp(`(?:^|[^\\w.-])((?:${prefix})(?:-[a-z0-9-]*[a-z0-9])?)(?![\\w-])`, 'g');
    return [...new Set(sources.flatMap(([, source]) => [...source.matchAll(pattern)].map(match => match[1])))];
};

/** 源码里有、但不登记的名字。 */
const UNLISTED: Record<string, string> = {
    'sully-statusbar-hidden': '挂在 <html> 上的状态类，以它开头的选择器会选中整个页面',
    'sully-statusbar-compact': '同上',
    'launcher-widget': '协同制作器的种类 id，不是类名',
    'launcher-widget-css': '同上',
    'launcher-edit-bar-in': '整理模式顶栏的动画名，不是类名',
    'launcher-square': '方形内容的布局容器，没有外观',
    'launcher-square-slot': '同上',
    'sully-phone-shell': '包着整个手机界面，登记后系统样式能选中所有应用',
    'sully-shell-content': '包着所有应用，同上',
    'special-moments': '特别时刻的应用标识，不是类名',
    'navigation-ball-notice': '功能介绍弹窗的共用样式名，每个只出现一次',
    'navigation-ball-notice-close': '同上',
    'navigation-ball-notice-eyebrow': '同上',
    'navigation-ball-notice-symbol': '同上',
    // 居家桌面只登记整体名称 homely-desktop，内部随布局调整。逐个列出：新增名字时要决定登记还是写进这里
    ...Object.fromEntries(['app-grid', 'app-search', 'apps-dots', 'apps-launch', 'avatar', 'chat', 'chat-collapse', 'chat-open', 'drawer', 'drawer-backdrop', 'empty', 'feedback',
        'heading', 'launcher', 'moments', 'music', 'music-collapse', 'music-compact', 'music-controls', 'music-cover', 'music-summary', 'music-toggle', 'music-track', 'palette-backdrop',
        'palette-options', 'palette-sheet', 'person-icon', 'quick-apps', 'resident-launch', 'resident-lock', 'scene', 'schedule', 'search-empty', 'shortcuts'].map(part => [`homely-${part}`, '居家桌面的内部部件'])),
};

describe('系统界面的稳定类名', () => {
    it('清单里的名字都在源码里，有中文说明，能通过作用域校验', () => {
        const used = new Set(usedWith('[a-z]+'));
        for (const name of listed) {
            expect(used.has(name), `${name} 在 components/ 和 apps/ 里找不到`).toBe(true);
            expect(describeSystemClass(name), `${name} 缺中文说明`).toMatch(/[\u4e00-\u9fff]/);
        }
        const css = listed.map(name => `.${name}{color:red}`).join('\n');
        expect(validateScopedCss(css, SYSTEM_SCOPE_REGEX, SYSTEM_SCOPE_HINT).errors).toEqual([]);
        expect(describeSystemClass('.sully-dock')).toBe('底栏');
        for (const name of ['rounded-2xl', 'constructor', '__proto__']) expect(describeSystemClass(name)).toBeUndefined();
    });

    it('这些界面源码里用到的名字都已登记', () => {
        const used = usedWith('sully-(?:launcher|dock|app-icon|statusbar|(?:phone-)?shell|nav-ball|floating-ball|mini-player|lockscreen|confirm|group-list|widget)|navigation-ball|companion-themed-lock|widget-horizon|(?:launcher|special|homely)(?=-)');
        expect(used.filter(name => !listed.includes(name) && !Object.hasOwn(UNLISTED, name))).toEqual([]);
        for (const name of Object.keys(UNLISTED)) expect(used, `${name} 已不在源码里，请移除例外`).toContain(name);
    });

    it('说明互不相同，与聊天和角色名片的说明也不重复', () => {
        const labels = [...listed.map(describeSystemClass), ...chatNames.map(describeChatClass), ...profileNames.map(describeProfileClass),
            ...scheduleNames.map(describeScheduleClass), ...journalNames.map(describeJournalClass)];
        expect(labels.filter((label, index) => labels.indexOf(label) !== index)).toEqual([]);
    });

    it('作用域只认完整的登记名字', () => {
        for (const selector of ['.launcher-desktop [data-launcher-item="chat"] .sully-app-icon', '.sully-dock-item[data-launcher-item="chat"]', '.sully-app-icon:active',
            '.sully-widget[data-widget-kind="clock"] span', '.sully-statusbar', '.navigation-ball-panel>button']) expect(selector).toMatch(SYSTEM_SCOPE_REGEX);
        for (const selector of ['body', '*', '.sully-statusbar-hidden body', '.sully-statusbar-compact', '.sully-dockyard', '.launcher-square', '.sully-phone-shell',
            '.sully-chat-root', '[data-launcher-item="chat"]', 'body .sully-dock']) expect(selector).not.toMatch(SYSTEM_SCOPE_REGEX);
        // 群聊列表不加载白框 CSS，名字不能落进白框的作用域，否则选得到却不生效
        for (const name of listed) expect(`.${name}`).not.toMatch(WHITEBOX_SCOPE_REGEX);
    });

    it('桌面格子和底栏图标位都带应用标识，可以按应用区分图标', () => {
        const launcher = readFileSync('apps/Launcher.tsx', 'utf8');
        expect(launcher).toMatch(/data-launcher-item=\{id\}\s+data-launcher-kind=\{[^}]+\}\s+className=\{`launcher-cell /);
        expect(launcher).toMatch(/data-launcher-item=\{app\.id\} data-launcher-kind="dock" className=\{`sully-dock-item /);
    });
});

describe('角色名片的稳定类名', () => {
    it('源码里用到的名字都已登记，都有中文说明', () => {
        const used = usedWith('chat-profile');
        expect([...used].sort()).toEqual([...profileNames].sort());
        for (const name of profileNames) {
            expect(describeProfileClass(name), `${name} 缺中文说明`).toMatch(/[\u4e00-\u9fff]/);
            expect(`.${name}`).toMatch(PROFILE_SCOPE);
        }
    });
});

describe('日程卡与交换日记的稳定类名', () => {
    it('清单里的名字都有中文说明并能通过各自的作用域，说明里没有清单外的名字', () => {
        for (const [names, describeClass, scope] of [[scheduleNames, describeScheduleClass, SCHEDULE_CSS_SCOPE_REGEX], [journalNames, describeJournalClass, JOURNAL_CSS_SCOPE_REGEX]] as const) for (const name of names) {
            expect(describeClass(name), `${name} 缺中文说明`).toMatch(/[\u4e00-\u9fff]/);
            expect(`.${name}`).toMatch(scope);
        }
        expect(describeJournalClass('rounded-2xl')).toBeUndefined();
    });
    it('源码里用到的名字都已登记', () => {
        const ignored = ['sully-schedule-play', // 剧场按钮自带样式用的内部名字
            'sully-journal-theme', 'sully-journal-appearance-editor', 'sully-journal-preview-rescue', 'sully-journal-saved-style-rescue']; // 主题类名的拼接前缀和三处救援界面的 id
        const used = usedWith('sully-schedule|sully-journal').filter(name => !name.startsWith('sully-schedule-change'));
        expect(used.filter(name => !scheduleNames.includes(name) && !journalNames.includes(name) && !ignored.includes(name))).toEqual([]);
    });
});

describe('名称快照', () => {
    it('登记过的名称不改名、不删除，新登记的写进快照', () => {
        const registered: Record<string, string[]> = {
            聊天: chatNames, 气泡与语音条: namesIn([...BUBBLE_HOOKS, ...VOICE_HOOKS]), 系统界面: listed, 角色名片: profileNames,
            桌面组件: namesIn(LAUNCHER_WIDGET_CSS_SELECTOR_GROUPS.flatMap(group => [...group.selectors])),
            日程卡: namesIn(SCHEDULE_CUSTOM_CSS_SELECTORS), 交换日记: namesIn(JOURNAL_CUSTOM_CSS_SELECTORS),
        };
        expect(Object.keys(BEAUTY_NAMES_SNAPSHOT)).toEqual(Object.keys(registered));
        const used = new Set(sources.flatMap(([, source]) => [...source.matchAll(/(?:^|[^\w.-])([a-z][\w-]*)/g)].map(match => match[1])));
        // 交换日记里由主题、页面和双方拼出来的类名：模板还在源码里才算
        const spliced: Record<string, readonly string[]> = {
            'sully-journal-theme-': JOURNAL_APPEARANCE_PRESETS.map(preset => preset.id),
            'sully-journal-theme-art-': ['select', 'calendar', 'write'], 'sully-journal-paper-': ['user', 'char'],
        };
        for (const [prefix, parts] of Object.entries(spliced)) if (sources.some(([, source]) => source.includes(`${prefix}\${`))) for (const part of parts) used.add(prefix + part);
        for (const [group, names] of Object.entries(BEAUTY_NAMES_SNAPSHOT)) {
            expect(names.filter(name => !registered[group].includes(name)), `${group}：已登记的名称不得改名或删除`).toEqual([]);
            expect(names.filter(name => !used.has(name)), `${group}：名称在 components/ 和 apps/ 里找不到`).toEqual([]);
            expect(registered[group].filter(name => !names.includes(name)), `${group}：新登记的名称须写进 beautyNamesSnapshot.ts`).toEqual([]);
        }
    });
});
