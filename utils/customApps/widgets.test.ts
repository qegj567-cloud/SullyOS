// @vitest-environment jsdom
// 自定义 App 自带的桌面组件：manifest 里的登记、指纹、文字位只当纯文字、widget.set / get 的规矩、数据跟着 App 走。
// 用 jsdom 是为了拿浏览器的 HTML 解析器核对填好的模板里没有多出来的标签和属性。设计见 docs/custom-apps.md「桌面组件」。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { appWidgetBodyBox, galleryApps, widgetReservesCaption, widgetSlotBox } from '../launcherWidgetGallery';
import { DB } from '../db';
import { renderWidgetTemplate } from '../launcherWidgetTemplate';
import { createCustomAppHost, type CustomAppHostData, type CustomAppHostUi } from './hostApi';
import { STORAGE_DEFAULT_QUOTA_BYTES, WIDGETS_MAX, WIDGET_SLOTS_MAX, WIDGET_TEMPLATE_MAX_BYTES, WIDGET_TEXT_MAX_LENGTH } from './limits';
import { validateManifest } from './manifest';
import { customAppFingerprint } from './review';
import { createCustomAppStorage } from './storage';
import type { CustomAppManifest, CustomAppWidget, InstalledCustomApp } from './types';
import {
  customAppWidgetDataKey,
  checkCustomAppWidgets,
  customAppWidgetKeeper,
  customAppWidgetKind,
  customAppWidgetKinds,
  customAppWidgetText,
  fillCustomAppWidget,
  parseCustomAppWidgetKind,
} from './widgets';
import { readLegacyFullData } from '../../test/fixtures/legacyBackupWriter';

const base = { id: 'com.example.mood', name: '小明的心情', version: '1.0.0', author: '小明', api: 2, permissions: [] };
const widget = {
  id: 'today', name: '今天的心情', sizes: ['2x2', '4x2'],
  html: '<div class="card"><b>{{app.mood}}</b><p>{{ app.note }}</p></div>',
  css: '.card{height:100%}',
  slots: { mood: '还没记', note: '' },
};
const check = (widgets: unknown) => validateManifest({ ...base, widgets });
const errorOf = (widgets: unknown) => {
  const result = check(widgets);
  return result.ok ? null : result.error;
};

describe('manifest 里的组件', () => {
  it('合格的组件原样留下，尺寸规范化，open 这类表外字段丢掉', () => {
    const result = check([{ ...widget, sizes: ['2x2', '2x2', '4x2'], open: 'chat', extra: 1 }]);
    expect(result.ok && result.manifest.widgets).toEqual([{ ...widget, sizes: ['2x2', '4x2'] }]);
  });

  it('没写、写空列表都不带 widgets 字段；没有文字位的不带 slots', () => {
    for (const widgets of [undefined, []]) {
      const result = check(widgets);
      expect(result.ok && 'widgets' in result.manifest).toBe(false);
    }
    const { slots: _slots, ...plain } = widget;
    const result = check([{ ...plain, html: '<div>静态</div>' }]);
    expect(result.ok && result.manifest.widgets).toEqual([{ ...plain, html: '<div>静态</div>' }]);
  });

  it('模板不合格整包拒装，报错写明是哪个组件', () => {
    expect(errorOf([widget, { ...widget, id: 'evil', html: '<div onclick="x()">{{app.mood}}</div>' }])).toMatch(/^第 2 个桌面组件（evil）：html 中不允许使用 onclick/);
    expect(errorOf([{ ...widget, html: '<img src="https://example.com/a.png">' }])).toMatch(/第 1 个桌面组件（today）：html 中 src 属性的地址/);
    expect(errorOf([{ ...widget, css: '.a{background:url(https://x.test/a)}' }])).toMatch(/css 中的 url/);
    expect(errorOf([widget, widget])).toMatch(/重复/);
    expect(errorOf('x')).toMatch(/应为列表/);
  });

  it('数量、大小、文字位个数和长度有上限', () => {
    const many = Array.from({ length: WIDGETS_MAX + 1 }, (_, i) => ({ ...widget, id: `w${i}` }));
    expect(errorOf(many.slice(0, WIDGETS_MAX))).toBeNull();
    expect(errorOf(many)).toMatch(new RegExp(`最多登记 ${WIDGETS_MAX} 个`));
    const big = { ...widget, css: `.a{}${' '.repeat(WIDGET_TEMPLATE_MAX_BYTES)}` };
    expect(errorOf([big])).toMatch(/KB/);
    const slots = Object.fromEntries(Array.from({ length: WIDGET_SLOTS_MAX + 1 }, (_, i) => [`s${i}`, '']));
    expect(errorOf([{ ...widget, slots: { ...slots, mood: '', note: '' } }])).toMatch(/slots 最多/);
    expect(errorOf([{ ...widget, slots: { mood: '字'.repeat(WIDGET_TEXT_MAX_LENGTH + 1), note: '' } }])).toMatch(/默认文字/);
    expect(errorOf([{ ...widget, slots: { Mood: '', mood: '', note: '' } }])).toMatch(/名字/);
  });

  it('文字位要登记，只能写在文字里；词表占位符和怎么解析说不清的写法都不收', () => {
    expect(errorOf([{ ...widget, html: '<p>{{app.other}}</p>' }])).toMatch(/未在 slots 中登记/);
    expect(errorOf([{ ...widget, html: '<p>{{char.name}}</p>' }])).toMatch(/仅支持 \{\{app\.名字\}\}/);
    for (const html of [
      '<p title="{{app.mood}}">x</p>',
      '<p class={{app.mood}}>x</p>',
      '<div style="color:{{app.mood}}"></div>',
      '<img alt="x" src="data:image/png;base64,AA" data-x="{{app.mood}}">',
      '<!-- {{app.mood}} -->',
      '</{{app.mood}}>',
      // 引号里的 > 不结束标签：文字位还在属性里
      '<p title="a>b {{app.mood}}">x</p>',
      '<div \'a> <i alt=\'>{{app.mood}}\'>',
    ]) {
      expect(errorOf([{ ...widget, html }]), html).toMatch(/仅可写在文字中/);
    }
    for (const html of ['<title>{{app.mood}}</title>', '<textarea>x</textarea>', '<svg><![CDATA[x]]></svg>', '<XMP>x</XMP>']) {
      expect(errorOf([{ ...widget, html }]), html).not.toBeNull();
    }
    // 文字里的 < 后面隔着空白：浏览器也当文字
    expect(errorOf([{ ...widget, html: '<p>1 < {{app.mood}} > 0 {{app.note}}</p>' }])).toBeNull();
    // 紧挨着 < 或 & 的不收：文字位是空的时候会和后面的模板文字连上
    expect(errorOf([{ ...widget, html: '<p><{{app.mood}}b>{{app.note}}</p>' }])).toMatch(/前面不能紧接 < 或 &/);
  });
});

describe('指纹', () => {
  // review.test.ts 的那份旧包：它的指纹是定死的
  const oldManifest = { id: 'com.example.diary', name: '小明的日记', version: '1.0.0', author: '小明', api: 1, permissions: [] };
  const code = 'document.body.textContent = "你好";\n';
  const GOLDEN = '5e91f34d013f773ef345c9ecf0e2bdf4a9f2653205a87456ed4c0196968b61fe';
  const fingerprint = (manifest: unknown) => {
    const result = validateManifest(manifest);
    if (!result.ok) throw new Error(result.error);
    return customAppFingerprint({ manifest: result.manifest, code, icon: '' });
  };

  it('没带组件的旧包指纹不变，写了空列表也不变', async () => {
    expect(await fingerprint(oldManifest)).toBe(GOLDEN);
    expect(await fingerprint({ ...oldManifest, widgets: [] })).toBe(GOLDEN);
  });

  it('组件算进指纹：带上组件、改了模板或默认文字都换一个指纹', async () => {
    // 带组件要写 api: 2
    const newManifest = { ...oldManifest, api: 2 };
    const withWidget = await fingerprint({ ...newManifest, widgets: [widget] });
    expect(withWidget).not.toBe(GOLDEN);
    expect(withWidget).not.toBe(await fingerprint(newManifest));
    expect(await fingerprint({ ...newManifest, widgets: [{ ...widget, css: '.card{height:99%}' }] })).not.toBe(withWidget);
    expect(await fingerprint({ ...newManifest, widgets: [{ ...widget, slots: { mood: '没记', note: '' } }] })).not.toBe(withWidget);
    expect(await fingerprint({ ...newManifest, widgets: [widget] })).toBe(withWidget);
  });
});

describe('文字位只当纯文字', () => {
  const parsed = () => {
    const result = check([widget]);
    if (!result.ok) throw new Error(result.error);
    return result.manifest.widgets![0];
  };
  /** 走桌面同一条路拼出整份文档，再让浏览器的解析器读一遍。 */
  const render = (target: CustomAppWidget, values: Record<string, string>) =>
    new DOMParser().parseFromString(renderWidgetTemplate(fillCustomAppWidget(target, values), {}, '2x2'), 'text/html');

  it('带标签、引号、占位符的值原样当文字显示，不多出元素和属性', () => {
    const evil = '<img src=x onerror=alert(1)>"\'`&amp;{{user.name}}</b>';
    const doc = render(parsed(), { mood: evil, note: 'script' });
    expect(doc.querySelector('b')!.textContent).toBe(evil);
    expect(doc.querySelector('p')!.textContent).toBe('script');
    expect(doc.body.querySelectorAll('*').length).toBe(3);
    expect(doc.querySelector('img')).toBeNull();
    for (const el of doc.body.querySelectorAll('*')) expect(el.getAttributeNames().filter(name => name !== 'class')).toEqual([]);
  });

  it('模板文字里紧挨着的 < 和值拼不出标签（这种写法校验不收，这里不经校验直接填）', () => {
    const target: CustomAppWidget = { ...widget, html: '<p><{{app.mood}} src="data:image/png;base64,AA"></p>' };
    expect(check([target]).ok).toBe(false);
    const doc = render(target, { mood: 'img', note: '' });
    expect(doc.querySelector('img')).toBeNull();
    expect(doc.querySelector('p')!.textContent).toBe('<img src="data:image/png;base64,AA">');
  });

  it('没给过的用默认文字；存着的值只认现在还登记着的文字位、形状不对的退回默认', () => {
    expect(customAppWidgetText(parsed(), null)).toEqual({ mood: '还没记', note: '' });
    expect(customAppWidgetText(parsed(), { mood: '开心', gone: '旧的', note: 3 })).toEqual({ mood: '开心', note: '' });
    expect(customAppWidgetText(parsed(), { mood: '字'.repeat(WIDGET_TEXT_MAX_LENGTH + 1) })).toEqual({ mood: '还没记', note: '' });
  });
});

describe('桌面上的种类', () => {
  it('只按传进来的 App 生成，分区键是 capp:<App 标识>，种类能解析回 App 和组件', () => {
    const kinds = customAppWidgetKinds([{ id: 'com.example.mood', source: 'file', widgets: [widget] }]);
    const kind = customAppWidgetKind('com.example.mood', 'today');
    expect(Object.keys(kinds)).toEqual([kind]);
    expect(kinds[kind]).toMatchObject({ name: '今天的心情', app: 'capp:com.example.mood', sizes: [{ w: 2, h: 2 }, { w: 4, h: 2 }], description: '自定义 App · 未经审核' });
    expect(parseCustomAppWidgetKind(kind)).toEqual({ appId: 'com.example.mood', widgetId: 'today' });
    expect(parseCustomAppWidgetKind('custom:today')).toBeNull();
    expect(parseCustomAppWidgetKind('capp:broken')).toBeNull();
  });
});

describe('sully.widget.set / get', () => {
  let next = 0;
  const setup = () => {
    const appId = `test.widget-${++next}`;
    const manifest = { ...base, id: appId, description: '', modelPurposes: [], widgets: [widget] } as CustomAppManifest;
    const storage = createCustomAppStorage(appId, STORAGE_DEFAULT_QUOTA_BYTES);
    const host = createCustomAppHost({
      manifest, source: 'file', grants: {}, saveGrants: async () => {}, storage,
      data: {} as CustomAppHostData, ui: {} as CustomAppHostUi,
      usage: { get: () => ({ auto: 0, user: 0 }), add: vi.fn() },
    });
    const call = (method: string, args: unknown[]) => host.call(method, args, { tap: false });
    const fail = (method: string, args: unknown[]) => call(method, args).then(() => 'resolved', (error: Error) => error.message);
    return { appId, storage, call, fail };
  };

  it('只认登记过的文字位，整份替换；get 读回组件现在显示的文字', async () => {
    const { call } = setup();
    expect(await call('widget.get', ['today'])).toEqual({ mood: '还没记', note: '' });
    await call('widget.set', ['today', { mood: '开心', stranger: 'x' }]);
    expect(await call('widget.get', ['today'])).toEqual({ mood: '开心', note: '' });
    await call('widget.set', ['today', { note: '下雨' }]);
    expect(await call('widget.get', ['today'])).toEqual({ mood: '还没记', note: '下雨' });
  });

  it('组件没登记、值不是字符串报 invalid_argument，超长报 value_too_large', async () => {
    const { call, fail } = setup();
    expect(await fail('widget.set', ['nope', { mood: 'x' }])).toBe('invalid_argument');
    expect(await fail('widget.get', [1])).toBe('invalid_argument');
    expect(await fail('widget.set', ['today', 'x'])).toBe('invalid_argument');
    expect(await fail('widget.set', ['today', { mood: 1 }])).toBe('invalid_argument');
    expect(await fail('widget.set', ['today', { mood: '字'.repeat(WIDGET_TEXT_MAX_LENGTH + 1) }])).toBe('value_too_large');
    await call('widget.set', ['today', { mood: '字'.repeat(WIDGET_TEXT_MAX_LENGTH) }]);
  });

  it('存在 App 自己的存储里：App 的 storage 碰不到、keys 不列出，占用量，清空时一起删', async () => {
    const { appId, call, fail } = setup();
    await call('storage.set', ['k', 1]);
    await call('widget.set', ['today', { mood: '开心' }]);
    expect(await call('storage.keys', [])).toEqual(['k']);
    expect(await fail('storage.get', [customAppWidgetDataKey('today')])).toBe('invalid_key');
    expect(await fail('storage.set', [customAppWidgetDataKey('today'), {}])).toBe('invalid_key');
    expect(((await call('storage.usage', [])) as { used: number }).used).toBe(await DB.getCustomAppDataUsage(appId));
    expect(await DB.getCustomAppData(appId, customAppWidgetDataKey('today'))).toBeDefined();
    await call('storage.clear', []);
    expect(await call('widget.get', ['today'])).toEqual({ mood: '还没记', note: '' });
  });

  it('卸载时组件数据一起删；备份恢复带回来', async () => {
    const { appId, call } = setup();
    const row: InstalledCustomApp = {
      id: appId, source: 'file', installedAt: 1, updatedAt: 1, disabled: false, code: 'void 0;', icon: '',
      manifest: { ...base, id: appId, description: '', requiredPermissions: [], modelPurposes: [], widgets: [widget] } as CustomAppManifest,
    };
    await DB.saveCustomApp(row);
    await call('widget.set', ['today', { mood: '开心' }]);
    const exported = JSON.parse(JSON.stringify(await readLegacyFullData()));
    await DB.deleteCustomApp(appId);
    expect(await DB.getCustomAppData(appId, customAppWidgetDataKey('today'))).toBeUndefined();

    await DB.importFullData(exported);
    expect((await DB.getCustomApp(appId))!.manifest.widgets).toEqual([widget]);
    expect(await call('widget.get', ['today'])).toEqual({ mood: '开心', note: '' });
  });
});

describe('启动参数', () => {
  it('点组件打开时 sully.launch() 原样给 { source: widget, widgetId }', async () => {
    const launch = { source: 'widget' as const, widgetId: 'today' };
    const host = createCustomAppHost({
      manifest: { ...base, description: '', modelPurposes: [], widgets: [widget] } as CustomAppManifest,
      source: 'file', grants: {}, saveGrants: async () => {}, storage: { call: vi.fn() },
      data: {} as CustomAppHostData, ui: {} as CustomAppHostUi,
      usage: { get: () => ({ auto: 0, user: 0 }), add: vi.fn() }, launch,
    });
    expect(await host.call('launch', [], { tap: false })).toEqual(launch);
  });
});

describe('有没有主人', () => {
  it('App 装着、还登记着这个组件才算有主人；停用的也算', () => {
    const keep = customAppWidgetKeeper([{ id: 'com.example.mood', widgets: [widget] }, { id: 'com.example.empty' }]);
    expect(keep('widget:capp:com.example.mood:today#k1')).toBe(true);
    expect(keep('widget:capp:com.example.mood:gone#k1')).toBe(false);
    expect(keep('widget:capp:com.example.removed:today#k1')).toBe(false);
    expect(keep('widget:capp:com.example.empty:today#k1')).toBe(false);
    expect(keep('capp:com.example.mood')).toBe(false);
  });

  it('打不开的 App 的组件照样进种类表，但不进组件库', () => {
    const kinds = customAppWidgetKinds([{ id: 'com.example.mood', source: 'file', openable: false, widgets: [widget] }]);
    expect(kinds[customAppWidgetKind('com.example.mood', 'today')].inGallery).toBe(false);
    expect(galleryApps(kinds, 'portrait', new Map([['capp:com.example.mood', '心情']]))).toEqual([]);
    expect(galleryApps(customAppWidgetKinds([{ id: 'com.example.mood', source: 'file', widgets: [widget] }]), 'portrait', new Map([['capp:com.example.mood', '心情']]))).toHaveLength(1);
  });
});

describe('卸载、更新和恢复备份时清掉桌面上的组件', () => {
  const read = (file: string) => readFileSync(resolve(process.cwd(), file), 'utf8');
  it('卸载清掉这个 App 的全部组件，更新只清不再登记的', () => {
    const manager = read('apps/AppManagerApp.tsx');
    expect(manager).toContain('removeCustomAppWidgetsPatch(theme, app.id)');
    expect(read('components/customApps/CustomAppInstallPage.tsx')).toContain("removeCustomAppWidgetsPatch(theme, pkg.manifest.id, (pkg.manifest.widgets ?? []).map((widget) => widget.id))");
  });

  it('恢复备份时在自定义 App 写完之后按库里读出的列表清，不按内存里的已装列表', () => {
    const os = read('context/OSContext.tsx');
    const restore = os.indexOf('const installedRows = await DB.getCustomApps()');
    expect(restore).toBeGreaterThan(os.indexOf('await DB.importFullData(data, {'));
    expect(os.slice(restore, restore + 400)).toContain('withoutCustomAppWidgets(restoredTheme, customAppWidgetKeeper(');
  });
});

describe('组件下面那一行名字', () => {
  const m = { cellW: 76, cellH: 96, colGap: 12, rowGap: 6 };
  it('只有自定义 App 的组件留名字那一行，内置组件和自制模板不留', () => {
    expect(widgetReservesCaption('capp:com.example.mood:today')).toBe(true);
    for (const kind of ['clock', 'photo', 'custom:card']) expect(widgetReservesCaption(kind)).toBe(false);
  });

  it('本体从格子顶上到最后一行图标的底边，宽按比例取、不超过占格宽', () => {
    // 2x2：两行加一个行距是 198，最后一行只算图标的 56，本体 158 高；宽按 1:1 取 158，占格宽 164 放得下
    expect(widgetSlotBox({ w: 2, h: 2 }, m)).toEqual({ width: 164, height: 198 });
    expect(appWidgetBodyBox({ w: 2, h: 2 }, m, 56)).toEqual({ width: 158, height: 158 });
    // 1x1 和图标一样大
    expect(appWidgetBodyBox({ w: 1, h: 1 }, m, 56)).toEqual({ width: 56, height: 56 });
    // 4x1 按比例宽 224，不超过占格宽 340
    expect(appWidgetBodyBox({ w: 4, h: 1 }, m, 56)).toEqual({ width: 224, height: 56 });
    // 宽被占格卡住时高度照旧，底边仍和图标齐平
    expect(appWidgetBodyBox({ w: 1, h: 2 }, { ...m, cellH: 200 }, 56)).toEqual({ width: 76, height: 262 });
  });
});

describe('文字位改不了标签结构', () => {
  /**
   * 走桌面同一条路拼出整份文档（renderWidgetTemplate），取出 body 里的那段交给浏览器的解析器读（按 body 的上下文解析，
   * 和整份文档里 body 的解析一样，只是不用每次新建一份文档），列出每个元素的标签名和全部属性，以及整段文字。
   */
  const host = document.createElement('body');
  const shape = (target: CustomAppWidget, values: Record<string, string>) => {
    const doc = renderWidgetTemplate(fillCustomAppWidget(target, values), {}, '2x2');
    const open = doc.indexOf('>', doc.indexOf('<body')) + 1;
    host.innerHTML = doc.slice(open, doc.lastIndexOf('</body></html>'));
    const elements = [...host.querySelectorAll('*')].map(el => [el.tagName, ...el.getAttributeNames().map(name => `${name}=${el.getAttribute(name)}`)].join(' '));
    return { elements, text: host.textContent ?? '' };
  };
  const slotWidget = (html: string): CustomAppWidget => ({ id: 'w', name: '组件', sizes: ['2x2'], html, css: '', slots: { x: '', y: '' } });
  const passes = (target: CustomAppWidget) => checkCustomAppWidgets([target]).ok;

  it('拿空文字位把模板里的 < 和后面的文字拼成标签的写法过不了校验', () => {
    const exploit = slotWidget('<{{app.x}}link rel=preconnect hr{{app.x}}ef=https://{{app.y}}.attacker.example>');
    expect(passes({ ...exploit, slots: { x: '', y: 'aaa' } })).toBe(false);
    for (const html of ['<p><{{app.x}}img src="data:image/png;base64,AA"></p>', '<p><{{app.x}}{{app.y}}b>t</b></p>', '<p>&{{app.x}}lt;</p>', '<p>&#{{app.x}}60;</p>']) {
      expect(passes(slotWidget(html)), html).toBe(false);
    }
    // 文字位前面隔着空白、或者是普通文字和标签，照常能用
    for (const html of ['<p>1 < {{app.x}} > 0</p>', '<p>a & {{app.x}}</p>', '<b>{{app.x}}</b><i>{{app.y}}</i>', '<p>x{{app.x}}y</p>']) {
      expect(passes(slotWidget(html)), html).toBe(true);
    }
  });

  it('就算模板没经过校验，空的文字位也不会让前后的模板文字连成标签', () => {
    const target = slotWidget('<p><{{app.x}}img src="data:image/png;base64,AA"></p>');
    expect(shape(target, { x: '', y: '' }).elements).toEqual(['P']);
    expect(shape(target, { x: '', y: '' }).text).toBe('<img src="data:image/png;base64,AA">');
  });

  it('任何取值下，通过校验的模板解析出的元素和属性都和填普通文字时一样，值只出现在文字里', () => {
    const before = ['', ' ', 'a', '<', '</', '<!', '<?', '&', '&#', '&#x', '&am', '=', '"', "'", '>', '<p>', '<p title="t">', '</p>', '<!-- c -->', '<b>x</b>', '<br>'];
    const after = ['', ' ', 'z', 'link rel=preconnect>', 'img src="data:image/png;base64,AA">', 'p>', 'b>t</b>', '/b>', '>', '-->', ';', 'lt;', '60;', 'x3c;', '="v">', '</p>', '<i>y</i>', "'"];
    const values = ['', ' ', '<', '/', '!', '?', 'a', 'Z', '"', "'", '=', '>', '&', '{{', '{{user.name}}', '<b>', '</div>', '<!--', '-->', '&lt;', '&#60;', 'lt;', '#60;', '<a href=x>', "' onerror=x '", 'x'.repeat(WIDGET_TEXT_MAX_LENGTH), '<!--<b>&amp;{{app.x}}'];
    const markers = { x: 'qqmarkx', y: 'qqmarky' };
    let combos = 0;
    for (const lead of before) {
      for (const tail of after) {
        for (const body of [`${lead}{{app.x}}${tail}`, `${lead}{{app.x}}{{app.y}}${tail}`, `${lead}{{app.x}} {{app.y}}${tail}`]) {
          const target = slotWidget(`<div>${body}</div>`);
          if (!passes(target)) continue;
          const plain = shape(target, markers);
          for (const x of values) {
            for (const y of body.includes('{{app.y}}') ? ['', '<', 'a', '&'] : ['']) {
              const got = shape(target, { x, y });
              const label = `${target.html} ← x=${JSON.stringify(x)} y=${JSON.stringify(y)}`;
              expect(got.elements, label).toEqual(plain.elements);
              expect(got.text, label).toBe(plain.text.split(markers.x).join(x).split(markers.y).join(y));
              combos++;
            }
          }
        }
      }
    }
    expect(combos).toBeGreaterThan(5000);
  });

  it('填值这一道单独也守得住：只因为紧挨着 < 或 & 被校验拒掉的模板，硬填进去结构照样不变', () => {
    const before = ['<', '<!', '<?', '&', '&#', '&#x', '&am', 'a<', '<p><'];
    const after = ['', 'z', 'link rel=preconnect>', 'img src="data:image/png;base64,AA">', 'p>', 'b>t</b>', '/b>', '-->', ';', 'lt;', '60;', 'x3c;', '>'];
    const values = ['', ' ', '<', '/', '!', 'a', '&', '#', 'lt;', '<b>', '{{'];
    let combos = 0;
    for (const lead of before) {
      for (const tail of after) {
        for (const body of [`${lead}{{app.x}}${tail}`, `${lead}{{app.x}}{{app.y}}${tail}`]) {
          const target = slotWidget(`<div>${body}</div>`);
          const result = checkCustomAppWidgets([target]);
          if (result.ok || !result.error.includes('前面不能紧接')) continue;
          const plain = shape(target, { x: 'qqmarkx', y: 'qqmarky' });
          for (const x of values) {
            for (const y of ['', '<', 'a']) {
              const got = shape(target, { x, y });
              const label = `${target.html} ← x=${JSON.stringify(x)} y=${JSON.stringify(y)}`;
              expect(got.elements, label).toEqual(plain.elements);
              expect(got.text, label).toBe(plain.text.split('qqmarkx').join(x).split('qqmarky').join(y));
              combos++;
            }
          }
        }
      }
    }
    expect(combos).toBeGreaterThan(1000);
  });
});
