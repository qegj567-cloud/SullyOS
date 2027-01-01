/** 日记本、日程卡的作品预览用真实页面的结构：样例里的类名都在真实页面里，制作规范教的类名也都有着落。 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderChatDecorationSample } from '../components/chat/ChatDecorationSample';
import { buildInstallablePreviewDocument } from '../features/collaboration/makers';
import { decorationPreviewScenes } from './decorationPreviewScenes';
import { JOURNAL_CUSTOM_CSS_SELECTORS } from './journalAppearance';
import { SCHEDULE_CUSTOM_CSS_SELECTORS } from './scheduleAppearance';

const source = (...paths: string[]) => paths.map(path => readFileSync(path, 'utf8')).join('\n');
const pack = (parts: unknown) => ({ format: 'sullyos-chat-decoration', version: 1, name: '样式', parts });
const journal = (preset: string, customCss = '') => pack({ journal: { preset, customCss } });
const classesIn = (markup: string, prefix: string) => new Set([...markup.matchAll(/class="([^"]*)"/g)].flatMap(match => match[1].split(/\s+/)).filter(name => name.startsWith(prefix)));
const named = (selectors: readonly string[]) => selectors.filter(selector => /^\.[\w-]+$/.test(selector)).map(selector => selector.slice(1));
/** 主题类名在页面里是拼出来的。 */
const themed = (name: string) => name.startsWith('sully-journal-theme-');

describe('交换日记样例', () => {
  const app = source('apps/JournalApp.tsx', 'components/journal/JournalThemeArtwork.tsx', 'components/journal/JournalAppearanceEditor.tsx')
    .replace('sully-journal-paper-${side}', 'sully-journal-paper-user sully-journal-paper-char');
  const scenes = decorationPreviewScenes(journal('original')).map(scene => scene.id);
  const render = (preset: string) => scenes.map(id => renderChatDecorationSample(journal(preset), id).markup).join('\n');

  it('三个页面都有样例，用到的类名都在真实页面里', () => {
    expect(scenes).toEqual(['journal-app', 'journal-calendar', 'journal-write']);
    for (const preset of ['original', 'letterpress']) {
      for (const name of classesIn(render(preset), 'sully-journal-')) if (!themed(name)) expect(app, name).toContain(name);
    }
  });

  it('改纸张、标题、正文、列表条目的样式在样例里有对应的元素', () => {
    const used = classesIn(render('original') + render('letterpress'), 'sully-journal-');
    for (const name of ['paper', 'page-title', 'page-date', 'textarea', 'entry', 'entry-text', 'calendar-title', 'notebook', 'tab-active', 'spread', 'bottom-controls']) expect(used).toContain(`sully-journal-${name}`);
  });

  it('作品的 CSS 进了样例', () => {
    const css = '.sully-journal-paper{border-radius:3px!important}';
    for (const id of scenes) expect(renderChatDecorationSample(journal('original', css), id).css).toContain(css);
  });

  it('制作规范列出的类名在真实页面里都有', () => {
    for (const name of named(JOURNAL_CUSTOM_CSS_SELECTORS)) if (!themed(name)) expect(app, name).toContain(name);
  });
});

describe('日程卡样例', () => {
  const real = source('components/schedule/ScheduleCard.tsx', 'components/schedule/ScheduleHomeWidget.tsx', 'components/schedule/ScheduleAppearanceButton.tsx', 'components/chat/ScheduleChangeNotice.tsx');
  const css = '.sully-schedule-item-current{color:red!important}';
  const sample = renderChatDecorationSample(pack({ schedule: { preset: 'original', customCss: css } }), 'schedule-card');

  it('日程表和修改回执都在样例里，类名来自真实组件', () => {
    const used = classesIn(sample.markup, 'sully-schedule-');
    for (const name of ['card', 'header', 'item', 'item-current', 'time', 'activity', 'description', 'change', 'change-row']) expect(used).toContain(`sully-schedule-${name}`);
    for (const name of used) expect(real, name).toContain(name);
    expect(sample.css).toContain(css);
  });

  it('制作规范列出的类名在真实组件里都有', () => {
    for (const name of named(SCHEDULE_CUSTOM_CSS_SELECTORS)) expect(real, name).toContain(name);
  });
});

it('通用预览文档里不再有手写的日记和日程示意页', () => {
  for (const kind of ['journal-css', 'schedule-css'] as const) {
    expect(buildInstallablePreviewDocument({ kind, title: '作品', payload: { css: '' } })).not.toMatch(/class="[^"]*sully-(?:journal|schedule)-/);
  }
});
