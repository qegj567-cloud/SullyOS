// 桌面上的 App 组件（components/launcher/widgets/CustomAppWidget.tsx）自己再核对一次 App 能不能打开：
// 种类表只收能打开的 App，但组件不能只靠外层先筛，打不开的 App 的组件在哪里都不画。
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const apps = vi.hoisted(() => ({ value: [] as unknown[] }));
vi.mock('../../context/OSContext', () => ({ useOS: () => ({ openCustomApp: vi.fn(), isDataLoaded: false }) }));
vi.mock('../../components/launcher/widgetTypes', () => ({ useLauncherLook: () => ({ contentColor: '#000' }) }));
vi.mock('../../components/launcher/TemplateWidgetFrame', () => ({ TemplateWidgetFrame: () => null }));
vi.mock('../db', () => ({ DB: { getCustomAppData: vi.fn(async () => undefined) } }));
vi.mock('./installed', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./installed')>()),
  useInstalledCustomApps: () => ({ apps: apps.value }),
}));

import CustomAppWidget from '../../components/launcher/widgets/CustomAppWidget';

const widget = { id: 'today', name: '今天', sizes: ['2x2'], html: '<p>{{app.mood}}</p>', css: '', slots: { mood: '还没记' } };
const app = (patch: Record<string, unknown>) => ({ id: 'com.example.mood', name: '心情', icon: '', source: 'reviewed', disabled: false, widgets: [widget], ...patch });
const render = (editing: boolean) => renderToStaticMarkup(createElement(CustomAppWidget, {
  id: 'widget:capp:com.example.mood:today#a', size: { w: 2, h: 2 }, config: {}, editing, staticPreview: false,
}));

describe('桌面上的 App 组件', () => {
  it('能打开的 App 照常画', () => {
    apps.value = [app({})];
    expect(render(false)).toContain('今天（心情）');
  });

  it('App 打不开（停用了）就不画，整理模式里也不画', () => {
    apps.value = [app({ disabled: true })];
    expect(render(false)).toBe('');
    expect(render(true)).toBe('');
  });
});
