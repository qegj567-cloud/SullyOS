// @vitest-environment jsdom
// 桌面上的 App 组件（components/launcher/widgets/CustomAppWidget.tsx）按 App 现在的状态画：
// 能打开画内容；停用了画「应用已停用」占位，这台设备上打不开画「应用不可用」占位，占位不挂模板、不读组件数据；
// App 不在了或不再登记这个组件就不画。判断在 installed.ts 的 customAppWidgetState。
// 这里按 iOS 安装包来测（只运行过审的 App），没过审、又没停用的就是「打不开」。
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

const apps = vi.hoisted(() => ({ value: [] as unknown[] }));
const getCustomAppData = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('../../context/OSContext', () => ({ useOS: () => ({ openCustomApp: vi.fn(), isDataLoaded: true, theme: { contentColor: '#123456' } }), isPaperWallpaper: () => false }));
vi.mock('../../components/launcher/widgetTypes', () => ({ useLauncherLook: () => ({ contentColor: '#000', board: false }) }));
vi.mock('../../components/launcher/TemplateWidgetFrame', () => ({ TemplateWidgetFrame: () => createElement('i', { 'data-frame': '' }) }));
vi.mock('../../components/launcher/WidgetCard', () => ({ WidgetCard: ({ children }: { children: unknown }) => createElement('div', { 'data-card': '' }, children as never) }));
vi.mock('../db', () => ({ DB: { getCustomAppData } }));
vi.mock('../iosPackage', () => ({ IS_IOS_PACKAGE: true, IS_PACKAGED_APP: true, packageHas: (feature: string) => feature === 'customApps' }));
vi.mock('./installed', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./installed')>()),
  useInstalledCustomApps: () => ({ apps: apps.value }),
}));

import CustomAppWidget from '../../components/launcher/widgets/CustomAppWidget';
import { customAppWidgetState } from './installed';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const widget = { id: 'today', name: '今天', sizes: ['2x2'], html: '<p>{{app.mood}}</p>', css: '', slots: { mood: '还没记' } };
const app = (patch: Record<string, unknown>) => ({ id: 'com.example.mood', name: '心情', icon: '', source: 'reviewed', disabled: false, widgets: [widget], ...patch });

async function render(editing = false) {
  getCustomAppData.mockClear();
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(CustomAppWidget, { id: 'widget:capp:com.example.mood:today#a', size: { w: 2, h: 2 }, config: {}, editing, staticPreview: false }));
  });
  const html = host.innerHTML;
  const text = host.textContent ?? '';
  const frames = host.querySelectorAll('[data-frame]').length;
  // 组件本体（模板按钮或占位卡片）和本体外面、写在它下面的那一行名字
  const body = host.querySelector('.sully-widget-template, [data-card]');
  const caption = body?.nextElementSibling ?? null;
  const bodyText = body?.textContent ?? '';
  const captionText = caption?.textContent ?? '';
  const captionColor = (caption?.querySelector('span') as HTMLElement | null)?.style.color ?? '';
  await act(async () => root.unmount());
  return { html, text, frames, bodyText, captionText, captionColor, reads: getCustomAppData.mock.calls.length };
}

describe('customAppWidgetState', () => {
  it('能打开画内容；停用、打不开画占位；App 不在、不再登记这个组件不画', () => {
    expect(customAppWidgetState(app({}) as never, 'today')).toBe('content');
    expect(customAppWidgetState(app({ disabled: true }) as never, 'today')).toBe('disabled');
    expect(customAppWidgetState(app({ disabled: true, source: 'file' }) as never, 'today')).toBe('disabled');
    expect(customAppWidgetState(app({ source: 'file' }) as never, 'today')).toBe('unavailable');
    expect(customAppWidgetState(undefined, 'today')).toBe('none');
    expect(customAppWidgetState(app({}) as never, 'gone')).toBe('none');
  });
});

describe('桌面上的 App 组件', () => {
  it('能打开的 App 读组件数据、挂模板', async () => {
    apps.value = [app({})];
    const result = await render();
    expect(result.html).toContain('今天（心情）');
    expect(result.reads).toBeGreaterThan(0);
    expect(result.frames).toBe(1);
  });

  it('App 的名字写在组件本体下面，用桌面图标名字的颜色，不叠在组件上', async () => {
    apps.value = [app({})];
    const result = await render();
    expect(result.captionText).toBe('心情');
    expect(result.bodyText).not.toContain('心情');
    expect(result.captionColor).toBe('rgb(18, 52, 86)');
    expect(result.html).not.toContain('bg-black/55');
  });

  it('停用的 App 原位显示「应用已停用」和来源标记，不读数据、不挂模板，整理模式里一样', async () => {
    apps.value = [app({ disabled: true })];
    for (const editing of [false, true]) {
      const result = await render(editing);
      expect(result.bodyText).toContain('应用已停用');
      expect(result.bodyText).not.toContain('心情');
      expect(result.captionText).toBe('心情');
      expect(result.reads).toBe(0);
      expect(result.frames).toBe(0);
      expect(result.html).not.toContain('<button');
      expect(result.html).not.toContain('bg-black/55');
    }
  });

  it('这台设备上打不开的 App 显示「应用不可用」，同样不读数据、不挂模板', async () => {
    apps.value = [app({ source: 'file' })];
    const result = await render();
    expect(result.text).toContain('应用不可用');
    expect(result.reads).toBe(0);
    expect(result.frames).toBe(0);
  });

  it('重新启用后原位恢复显示内容', async () => {
    apps.value = [app({ disabled: true })];
    expect((await render()).frames).toBe(0);
    apps.value = [app({ disabled: false })];
    const result = await render();
    expect(result.frames).toBe(1);
    expect(result.text).not.toContain('应用已停用');
  });
});
