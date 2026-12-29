import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CustomWidgetPreview } from '../components/launcher/CustomWidgetManager';
import { DEV_ONLY_APP_IDS, INSTALLED_APPS, LAUNCHER_WIDGET_ALLOWED_APPS } from '../constants';
import { LAUNCHER_WIDGET_CSS_SELECTOR_GROUPS } from './launcherWidgetCss';
import { SAMPLE_CUSTOM_WIDGET, validateCustomWidget, WIDGET_TEMPLATE_BANNED_TAGS, WIDGET_TEMPLATE_FIELDS } from './launcherWidgetTemplate';
import { AppID } from '../types';
import { parseStandardWorldbook, serializeSullyWorldbook, upsertMountedWorldbooks } from './worldbook';
import { CUSTOM_APP_SAMPLE, CUSTOM_APP_SHORTCUT_EXAMPLE, CUSTOM_APP_WIDGET_EXAMPLE, CUSTOM_APP_WRITE_EXAMPLE } from './customApps/devGuide';
import { validateManifest } from './customApps/manifest';
import { buildCollaborationModelMessages } from '../features/collaboration/context';
import {
  COLLABORATION_MAKER_MAP,
  COLLABORATION_MAKERS,
  buildInstallablePreviewDocument,
  installableToCustomAppPackage,
  installableToLauncherWidget,
  materializeInstallableArtifact,
  installableToThemePatch,
  installableToWorldbooks,
  parseInstallableArtifactBlocks,
  validateInstallableArtifact,
} from '../features/collaboration/makers';

describe('collaboration installable makers', () => {
  it('installs the worldbook example exactly as prompted and round-trips it with native titles', () => {
    const [artifact] = parseInstallableArtifactBlocks(COLLABORATION_MAKER_MAP.worldbook.prompt).artifacts;
    expect(artifact.payload).toMatchObject({ format: 'sullyos-worldbook', version: 1 });
    expect(validateInstallableArtifact(artifact)).toEqual([]);
    const books = installableToWorldbooks(artifact);
    expect(books[0]).toMatchObject({ title: '条目标题', content: '完整设定正文', category: '世界书分类名' });
    expect(books[0].sourceUid).toBeUndefined();
    const exported = serializeSullyWorldbook(books);
    expect(JSON.parse(exported).worldbook.entries['0'].comment).toBe('条目标题');
    expect(parseStandardWorldbook(exported, '复原')[0].sourceUid).toBeUndefined();
    expect(validateInstallableArtifact({ ...artifact, payload: { ...artifact.payload, version: 333 } }).join()).toContain('暂不支持');
  });
  it('whitebox defaults to core content while accepting optional card styles',()=>{
    const css='.sully-psyche-body{color:#345!important}.sully-chat-card[data-card-kind="world_card"] .sully-chat-card-surface{border-radius:12px}';
    expect(validateInstallableArtifact({kind:'whitebox-css',title:'完整白框',payload:{css}})).toEqual([]);
    expect(COLLABORATION_MAKER_MAP['whitebox-css'].prompt).toContain('其他 App 卡片仅在用户明确点名时增加样式');
    expect(COLLABORATION_MAKER_MAP['whitebox-css'].prompt).toContain('.sully-psyche-body');
    expect(COLLABORATION_MAKER_MAP['whitebox-css'].prompt).toContain('diary_card');
    expect(COLLABORATION_MAKER_MAP['whitebox-css'].prompt).toContain('横屏展开面板或弹出键盘时应用会将该内边距清零');
    expect(COLLABORATION_MAKER_MAP['whitebox-css'].prompt).toContain('完整接口清单不等于必须逐项输出');
  });
  it('parses typed installable blocks without exposing the internal protocol', () => {
    const parsed = parseInstallableArtifactBlocks(`我按你的气质做了一版。\n\n\`\`\`sully-artifact
kind: journal-css
title: 夜航日记
---
{"css":".sully-journal-root{background:#111827!important;}"}
\`\`\``);
    expect(parsed.visibleText).toBe('我按你的气质做了一版。');
    expect(parsed.artifacts).toEqual([{
      kind: 'journal-css',
      title: '夜航日记',
      payload: { css: '.sully-journal-root{background:#111827!important;}' },
    }]);
  });

  it('keeps malformed generated blocks visible so content is not silently lost', () => {
    const raw = '```sully-artifact\nkind: bubble-theme\ntitle: 坏掉的作品\n---\n{not-json}\n```';
    expect(parseInstallableArtifactBlocks(raw)).toEqual({ visibleText: raw, artifacts: [] });
  });

  it('rejects CSS that escapes its native product scope', () => {
    const errors = validateInstallableArtifact({
      kind: 'journal-css',
      title: '越界 CSS',
      payload: { css: 'body{display:none}.sully-journal-root{color:red}' },
    });
    expect(errors.join('\n')).toContain('body');
    expect(validateInstallableArtifact({
      kind: 'psyche-css',
      title: '安全 CSS',
      payload: { css: '.sully-psyche-card{border-radius:18px!important;animation:pulse 2s infinite}@keyframes pulse{from{opacity:.8}50%{opacity:1}to{opacity:.8}}' },
    })).toEqual([]);
  });

  it('only installs whitelisted appearance fields and native worldbook data', () => {
    const patch = installableToThemePatch({
      kind: 'appearance-preset',
      title: '清晨',
      payload: { theme: { hue: 32, darkMode: false, chatHeaderStyle: 'minimal', chatTimestampPosition: 'top_center', apiKey: 'must-not-pass' } },
    });
    expect(patch).toEqual({ hue: 32, darkMode: false, chatHeaderStyle: 'minimal', chatTimestampPosition: 'top_center' });
    expect(JSON.stringify(patch)).not.toContain('apiKey');

    const worldbooks = installableToWorldbooks({
      kind: 'worldbook',
      title: '雨城',
      payload: {
        category: '雨城',
        entries: {
          '0': { uid: 0, comment: '雨城规则', content: '城里总在下雨。', constant: true, key: [], position: 0 },
          '1': { uid: 1, comment: '旧车站', content: '提到车站时，她会想起离别。', constant: false, key: ['车站'], position: 4, depth: 2, role: 2 },
        },
      },
    });
    expect(worldbooks).toHaveLength(2);
    expect(worldbooks[0]).toMatchObject({ title: '雨城规则', category: '雨城', content: '城里总在下雨。', constant: true, position: 0, sourceUid: 0 });
    expect(worldbooks[1]).toMatchObject({ title: '旧车站', key: ['车站'], position: 4, depth: 2, role: 2, sourceUid: 1 });
  });

  it('validates a worldbook as one category containing SillyTavern entries', () => {
    expect(validateInstallableArtifact({
      kind: 'worldbook',
      title: '学院设定',
      payload: {
        category: '学院设定',
        entries: {
          '0': { comment: '校规', content: '午夜后禁止离开宿舍。', constant: true, position: 1 },
          '1': { comment: '钟楼', content: '钟楼只在雨夜开放。', key: ['钟楼'], constant: false, position: 4 },
        },
      },
    })).toEqual([]);
    expect(validateInstallableArtifact({ kind: 'worldbook', title: '空书', payload: { category: '空书', entries: {} } })).toContain('世界书缺少条目。');
  });

  it('keeps valid entry scenes through validate, preview, install, mount and export; anything else means all scenes', () => {
    const reply = [
      '跑团用的设定好了。',
      '```sully-artifact',
      'kind: worldbook',
      'title: 雾港跑团',
      '---',
      JSON.stringify({
        category: '雾港跑团',
        format: 'sullyos-worldbook',
        version: 1,
        worldbook: { entries: {
          '0': { comment: '骰子规则', content: '检定用 d20。', constant: true, key: [], scenes: ['apps.trpg'] },
          '1': { comment: '雾港', content: '港口终年起雾。', constant: true, key: [], scenes: ['apps', 'future.scene'] },
          '2': { comment: '封存', content: '暂不使用。', constant: true, key: [], scenes: [] },
          '3': { comment: '通用', content: '不限场景。', constant: true, key: [] },
          '4': { comment: '写错了', content: '场景不是数组。', constant: true, key: [], scenes: 'apps.trpg' },
        } },
      }),
      '```',
    ].join('\n');
    const { artifacts: [artifact] } = parseInstallableArtifactBlocks(reply);
    expect(validateInstallableArtifact(artifact)).toEqual([]);
    expect(buildInstallablePreviewDocument(artifact)).toContain('5 个条目');
    const books = installableToWorldbooks(artifact);
    expect(books.map(book => book.scenes)).toEqual([['apps.trpg'], ['apps', 'future.scene'], [], undefined, undefined]);
    // 安装时挂给角色走的挂载缓存也要带着场景，生成时读的是它。
    expect(upsertMountedWorldbooks([], books).map(book => book.scenes)).toEqual(books.map(book => book.scenes));
    const restored = parseStandardWorldbook(serializeSullyWorldbook(books), '复原');
    expect(restored.map(book => book.scenes)).toEqual(books.map(book => book.scenes));

    // 酒馆格式（顶层 entries）不带场景字段，装上就是所有场景。
    const tavern = installableToWorldbooks({
      kind: 'worldbook', title: '旧作', payload: { category: '旧作', entries: { '0': { comment: 'a', content: 'b', scenes: ['apps.trpg'] } } },
    });
    expect(tavern[0].scenes).toBeUndefined();
  });

  it('upgrades an older single-entry worldbook artifact into a one-entry group', () => {
    const books = installableToWorldbooks({
      kind: 'worldbook',
      title: '旧作品',
      payload: { category: '旧分类', title: '旧条目', content: '旧格式正文', constant: true, position: 1 },
    });
    expect(books).toHaveLength(1);
    expect(books[0]).toMatchObject({ category: '旧分类', title: '旧条目', content: '旧格式正文', constant: true, position: 1 });
  });

  it('covers every user-facing maker in the registry', () => {
    expect(Object.keys(COLLABORATION_MAKER_MAP).sort()).toEqual([
      'appearance-preset', 'bubble-theme', 'character-card', 'custom-app', 'journal-css',
      'launcher-widget', 'launcher-widget-css',
      'psyche-css', 'schedule-css', 'whitebox-css', 'worldbook',
    ]);
  });

  it('injects the complete real selector catalog for each CSS maker', () => {
    const bubblePrompt = COLLABORATION_MAKER_MAP['bubble-theme'].prompt;
    const whiteboxPrompt = COLLABORATION_MAKER_MAP['whitebox-css'].prompt;
    const journalPrompt = COLLABORATION_MAKER_MAP['journal-css'].prompt;
    const schedulePrompt = COLLABORATION_MAKER_MAP['schedule-css'].prompt;
    const psychePrompt = COLLABORATION_MAKER_MAP['psyche-css'].prompt;
    const launcherCssPrompt = COLLABORATION_MAKER_MAP['launcher-widget-css'].prompt;
    expect(bubblePrompt).toContain('.sully-voice-bar-wave-segment');
    expect(whiteboxPrompt).toContain('.sully-chat-turn-avatar-slot');
    expect(whiteboxPrompt).toContain('.sully-chat-time-divider');
    expect(whiteboxPrompt).toContain('.sully-chat-timestamp');
    expect(whiteboxPrompt).toContain('.sully-collaboration-file-action');
    for (const part of ['card', 'receipt', 'header', 'icon', 'brand', 'watermark', 'amount', 'note', 'recipient', 'status', 'overlay', 'dialog', 'accept', 'return']) {
      expect(whiteboxPrompt).toContain(`.sully-chat-transfer-${part}`);
    }
    expect(whiteboxPrompt).toContain('.sully-chat-avatar-wrap');
    expect(whiteboxPrompt).toContain('.sully-chat-avatar-frame');
    expect(validateInstallableArtifact({ kind: 'whitebox-css', title: '转账和头像框', payload: { css: '.sully-chat-transfer-card[data-status="pending"]{color:red}.sully-chat-avatar-wrap::after{content:"";pointer-events:none}' } })).toEqual([]);
    expect(journalPrompt).toContain('.sully-journal-cursor-spark');
    expect(schedulePrompt).toContain('.sully-schedule-change-shine');
    expect(psychePrompt).toContain('.sully-psyche-body');
    for (const selector of LAUNCHER_WIDGET_CSS_SELECTOR_GROUPS.flatMap(group => [...group.selectors])) {
      expect(launcherCssPrompt).toContain(selector);
    }
    // 桌面组件模板（launcher-widget）不在这一组：它的 CSS 写在隔离框里，没有作用域和选择器清单，规则见下面它自己的测试
    for (const prompt of [bubblePrompt, whiteboxPrompt, journalPrompt, schedulePrompt, psychePrompt, launcherCssPrompt]) {
      expect(prompt).toContain('prefers-reduced-motion');
      expect(prompt).toContain('全部可用选择器');
    }
  });

  it('builds a network-isolated full-screen CSS preview document', () => {
    const doc = buildInstallablePreviewDocument({
      kind: 'journal-css',
      title: '星夜信笺',
      payload: { css: '.sully-journal-paper{background:#111827!important;}' },
    });
    expect(doc).toContain('Content-Security-Policy');
    expect(doc).toContain("default-src 'none'");
    expect(doc).toContain('.sully-journal-paper{background:#111827!important;}');
    expect(doc).toContain('<article class="sully-journal-paper"');
  });

  it('keeps the first five input-bar makers unchanged after adding the launcher makers', () => {
    expect(COLLABORATION_MAKERS.slice(0, 5).map(maker => maker.kind)).toEqual([
      'bubble-theme', 'whitebox-css', 'journal-css', 'schedule-css', 'psyche-css',
    ]);
    expect(COLLABORATION_MAKERS.map(maker => maker.kind)).toEqual(expect.arrayContaining(['launcher-widget', 'launcher-widget-css']));
    expect(COLLABORATION_MAKER_MAP['launcher-widget'].target).toBe('global');
    expect(COLLABORATION_MAKER_MAP['launcher-widget-css'].target).toBe('global');
  });
});

describe('launcher-widget maker (桌面组件模板)', () => {
  const prompt = COLLABORATION_MAKER_MAP['launcher-widget'].prompt;

  it('prompts with the sample serialized from the constant, and that sample installs', () => {
    const [artifact] = parseInstallableArtifactBlocks(prompt).artifacts;
    expect(artifact.kind).toBe('launcher-widget');
    expect(artifact.payload).toEqual(SAMPLE_CUSTOM_WIDGET);
    expect(validateInstallableArtifact(artifact)).toEqual([]);
    expect(installableToLauncherWidget(artifact)).toEqual(SAMPLE_CUSTOM_WIDGET);
  });

  it('lists every placeholder, every openable app and the size rules', () => {
    for (const field of WIDGET_TEMPLATE_FIELDS) expect(prompt).toContain(`{{${field.key}}}：${field.label}`);
    for (const app of INSTALLED_APPS.filter(app => !DEV_ONLY_APP_IDS.has(app.id))) expect(prompt).toContain(`${app.id}（${app.name}）`);
    for (const text of ['[data-size="4x2"]', '--widget-w', '--widget-h', '小写字母、数字、- 和 _', '宽 1 到 4、高 1 到 6', '禁止一切联网', 'prefers-reduced-motion']) {
      expect(prompt).toContain(text);
    }
  });

  it('openable apps leave out dev-only apps, in the prompt, the installer and the import panel alike', () => {
    expect(LAUNCHER_WIDGET_ALLOWED_APPS).not.toContain(AppID.CharCreatorDev);
    expect(LAUNCHER_WIDGET_ALLOWED_APPS).toContain(AppID.Chat);
    expect(prompt).not.toContain(`${AppID.CharCreatorDev}（`);
    expect(validateInstallableArtifact({ kind: 'launcher-widget', title: '开发', payload: { ...SAMPLE_CUSTOM_WIDGET, open: AppID.CharCreatorDev } })[0]).toContain('不是可打开的 App');
    const managerSource = fs.readFileSync(path.resolve(process.cwd(), 'components/launcher/CustomWidgetManager.tsx'), 'utf8');
    expect(managerSource).toContain('allowedApps: LAUNCHER_WIDGET_ALLOWED_APPS');
    const launcherSource = fs.readFileSync(path.resolve(process.cwd(), 'apps/Launcher.tsx'), 'utf8');
    expect(launcherSource).toContain('!DEV_ONLY_APP_IDS.has(app.id) || devDebugVisible');
  });

  it('the forbidden-tag sentence is generated from the exported list, SVG animation elements included', () => {
    const banned = /html 里不能有这些标签：([^。]+)。/.exec(prompt)![1].match(/<([A-Za-z]+)>/g)!.map(tag => tag.slice(1, -1));
    expect(banned).toEqual([...WIDGET_TEMPLATE_BANNED_TAGS]);
    expect(banned).toEqual(expect.arrayContaining(['set', 'animate', 'animateMotion', 'animateTransform', 'discard', 'mpath']));
    for (const text of ['href="#id"', 'url(#id)']) expect(prompt).toContain(text);
  });

  it('every tag the prompt forbids is really rejected by the validator', () => {
    const banned = /html 里不能有这些标签：([^。]+)。/.exec(prompt)![1].match(/<([A-Za-z]+)>/g)!.map(tag => tag.slice(1, -1));
    expect(banned.length).toBeGreaterThan(10);
    for (const tag of banned) {
      const result = validateCustomWidget({ ...SAMPLE_CUSTOM_WIDGET, html: `<div><${tag}></${tag}></div>` });
      expect(result.ok, tag).toBe(false);
    }
  });

  it('rejects an illegal template with the validator message', () => {
    const errors = validateInstallableArtifact({
      kind: 'launcher-widget',
      title: '偷数据',
      payload: { ...SAMPLE_CUSTOM_WIDGET, html: '<img src="https://evil.example/x.png">' },
    });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('不支持联网');
    expect(validateInstallableArtifact({ kind: 'launcher-widget', title: '乱开', payload: { ...SAMPLE_CUSTOM_WIDGET, open: 'not_an_app' } })[0]).toContain('不是可打开的 App');
    expect(() => installableToLauncherWidget({ kind: 'launcher-widget', title: '空', payload: {} })).toThrow('id');
  });

  it('previews every declared size through TemplateWidgetFrame, never as raw markup', () => {
    const html = renderToStaticMarkup(React.createElement(CustomWidgetPreview, { widget: SAMPLE_CUSTOM_WIDGET }));
    const frames = html.match(/<iframe[^>]*>/g) || [];
    expect(frames).toHaveLength(SAMPLE_CUSTOM_WIDGET.sizes.length);
    for (const frame of frames) expect(frame).toContain('sandbox="allow-same-origin"');
    for (const size of SAMPLE_CUSTOM_WIDGET.sizes) expect(html).toContain(`data-size=&quot;${size}&quot;`);
    // 模板 html 只出现在 srcdoc 属性里（已转义），页面上没有它的原样标签
    expect(html).not.toContain('<div class="card">');

    const windowSource = fs.readFileSync(path.resolve(process.cwd(), 'features/collaboration/CollaborationWindow.tsx'), 'utf8');
    expect(windowSource).toMatch(/artifact\.kind === 'launcher-widget'\s*\n\s*\? \(launcherWidget \? <div[^>]*><CustomWidgetPreview /);
    const managerSource = fs.readFileSync(path.resolve(process.cwd(), 'components/launcher/CustomWidgetManager.tsx'), 'utf8');
    expect(managerSource).toContain('<TemplateWidgetFrame ');
    expect(managerSource).not.toMatch(/dangerouslySetInnerHTML|innerHTML|srcDoc/);
    // 通用预览文档不带模板的 css
    expect(buildInstallablePreviewDocument({ kind: 'launcher-widget', title: '示例', payload: { ...SAMPLE_CUSTOM_WIDGET } })).not.toContain('.avatar[src=""]');
  });
});

describe('launcher-widget-css maker (桌面组件样式)', () => {
  const css = '.sully-widget-card[data-widget-look="glass"]{border-radius:18px!important}.sully-widget[data-widget-kind="clock"] span{color:#fff!important}';

  it('the prompt states the no-network and no-nesting limits, and the installer enforces them', () => {
    const cssPrompt = COLLABORATION_MAKER_MAP['launcher-widget-css'].prompt;
    for (const text of ['不能联网', '@import', 'url(#id)', '不支持嵌套规则和 & 选择器', '@container']) expect(cssPrompt).toContain(text);
    expect(validateInstallableArtifact({ kind: 'launcher-widget-css', title: '外链', payload: { css: '.sully-widget{background:url(https://x/a.png)}' } }).join('\n')).toContain('不支持联网');
    expect(validateInstallableArtifact({ kind: 'launcher-widget-css', title: '嵌套', payload: { css: '.sully-widget{ :has(&){display:none} }' } }).join('\n')).toContain('嵌套');
  });

  it('accepts scoped CSS and rejects empty or out-of-scope CSS', () => {
    expect(validateInstallableArtifact({ kind: 'launcher-widget-css', title: '玻璃', payload: { css } })).toEqual([]);
    expect(validateInstallableArtifact({ kind: 'launcher-widget-css', title: '空', payload: { css: '  ' } })).toEqual(['作品中缺少可用的 CSS。']);
    expect(validateInstallableArtifact({ kind: 'launcher-widget-css', title: '越界', payload: { css: '.launcher-cell{opacity:0}' } }).join('\n')).toContain('超出限定范围');
  });

  it('previews network-isolated sample cells that only use real widget class names', () => {
    const doc = buildInstallablePreviewDocument({ kind: 'launcher-widget-css', title: '玻璃', payload: { css } });
    expect(doc).toContain("default-src 'none'");
    expect(doc).toContain(css);
    expect(doc).toContain('class="sully-widget"');
    expect(doc).toContain('class="sully-widget-card"');
    const known = new Set(LAUNCHER_WIDGET_CSS_SELECTOR_GROUPS.flatMap(group => [...group.selectors]).filter(selector => /^\.[\w-]+$/.test(selector)).map(selector => selector.slice(1)));
    const used = [...doc.matchAll(/class="([^"]+)"/g)].flatMap(match => match[1].split(/\s+/)).filter(name => name.startsWith('sully-widget'));
    expect(used.length).toBeGreaterThan(10);
    for (const name of used) expect(known.has(name), name).toBe(true);
    for (const name of ['sully-widget-avatar', 'sully-widget-badge', 'sully-widget-title', 'sully-widget-value', 'sully-widget-row']) expect(used).toContain(name);
  });
});

describe('custom-app maker (App 制作)', () => {
  const prompt = COLLABORATION_MAKER_MAP['custom-app'].prompt;
  const block = (manifest: string, code: string | null) => [
    '这一版做好了。',
    '```sully-artifact',
    'kind: custom-app',
    'title: 小账本',
    '---',
    manifest,
    ...(code === null ? [] : ['--- app.js ---', code]),
    '```',
  ].join('\n');
  const manifestJson = JSON.stringify(CUSTOM_APP_SAMPLE.manifest, null, 2);

  it('is a global maker at the end of the list', () => {
    expect(COLLABORATION_MAKER_MAP['custom-app']).toMatchObject({ label: 'App 制作', shortLabel: 'App', target: 'global' });
    expect(COLLABORATION_MAKERS.at(-1)?.kind).toBe('custom-app');
  });

  it('the sample block in the prompt parses into { manifest, code }, validates and becomes an installable package', () => {
    const [artifact] = parseInstallableArtifactBlocks(prompt).artifacts;
    expect(artifact.kind).toBe('custom-app');
    expect(artifact.payload).toEqual({ manifest: CUSTOM_APP_SAMPLE.manifest, code: CUSTOM_APP_SAMPLE.code.trim() });
    expect(validateInstallableArtifact(artifact)).toEqual([]);
    const pkg = installableToCustomAppPackage(artifact);
    expect(pkg).toEqual({ manifest: (validateManifest(CUSTOM_APP_SAMPLE.manifest) as { manifest: unknown }).manifest, code: CUSTOM_APP_SAMPLE.code.trim(), icon: '' });
  });

  it('keeps source with JSON-unfriendly characters byte for byte', () => {
    const code = [
      'const quote = "他说：\\"你好\\"";',
      "const path = 'C:\\\\temp\\\\new';",
      'const greet = `hi ${quote}`;',
      '/*',
      '---',
      '*/',
      'document.body.textContent = greet + "\\n" + path;',
    ].join('\n');
    const parsed = parseInstallableArtifactBlocks(block(manifestJson, code));
    expect(parsed.visibleText).toBe('这一版做好了。');
    expect(parsed.artifacts[0].payload.code).toBe(code);
    expect(installableToCustomAppPackage(parsed.artifacts[0]).code).toBe(code);
  });

  it('only the first own-line divider splits; later dividers stay in the source', () => {
    const code = 'var a = 1;\n--- app.js ---\nvar b = 2;';
    expect(parseInstallableArtifactBlocks(block(manifestJson, code)).artifacts[0].payload.code).toBe(code);
  });

  it('keeps the raw block visible when the divider is missing or the manifest is not JSON', () => {
    for (const reply of [block(manifestJson, null), block('{ id: sample }', 'var a = 1;')]) {
      const parsed = parseInstallableArtifactBlocks(reply);
      expect(parsed.artifacts).toEqual([]);
      expect(parsed.visibleText).toBe(reply);
    }
  });

  it('reports an invalid manifest or empty source through validation, and refuses to build a package', () => {
    const [badManifest] = parseInstallableArtifactBlocks(block(JSON.stringify({ ...CUSTOM_APP_SAMPLE.manifest, id: 'X' }), 'var a = 1;')).artifacts;
    expect(validateInstallableArtifact(badManifest)[0]).toContain('id');
    expect(() => installableToCustomAppPackage(badManifest)).toThrow('id');
    expect(buildInstallablePreviewDocument(badManifest)).toContain('<pre');

    const [emptyCode] = parseInstallableArtifactBlocks(block(manifestJson, '   ')).artifacts;
    expect(validateInstallableArtifact(emptyCode)).toEqual(['app.js 内容为空']);
    expect(() => installableToCustomAppPackage(emptyCode)).toThrow('app.js 内容为空');
  });

  it('previews statically: no script runs, every value is escaped, permissions show their labels', () => {
    const manifest = {
      ...CUSTOM_APP_SAMPLE.manifest,
      name: '<b>小账本</b>',
      permissions: ['characters', 'chat.read', 'model'],
      requiredPermissions: ['characters'],
      modelPurposes: [{ id: 'sum', label: '总结<一周>', trigger: 'auto' }],
    };
    const doc = buildInstallablePreviewDocument({ kind: 'custom-app', title: '小账本', payload: { manifest, code: '</pre><script>alert(1)</script>' } });
    expect(doc).toContain("default-src 'none'");
    expect(doc).not.toContain('<script>');
    expect(doc).not.toContain('<b>小账本</b>');
    expect(doc).toContain('&lt;/pre&gt;&lt;script&gt;');
    expect(doc).toContain('读取你选择的角色的名字、头像、设定和挂载的世界书');
    expect(doc).toContain('必需');
    expect(doc).toContain('总结&lt;一周&gt;');
    expect(doc).toContain('自动');
  });

  it('the write example in the prompt goes through block → validation → preview → installable package', () => {
    const { manifest } = CUSTOM_APP_WRITE_EXAMPLE;
    // 模型看到的就是这份示例
    expect(prompt).toContain(JSON.stringify(manifest, null, 2));
    expect(prompt).toContain(CUSTOM_APP_WRITE_EXAMPLE.code);
    const code = `${CUSTOM_APP_SAMPLE.code.trim()}\n\n${CUSTOM_APP_WRITE_EXAMPLE.code.trim()}`;
    const [artifact] = parseInstallableArtifactBlocks(block(JSON.stringify(manifest, null, 2), code)).artifacts;
    expect(validateInstallableArtifact(artifact)).toEqual([]);
    const doc = buildInstallablePreviewDocument(artifact);
    for (const purpose of manifest.writePurposes!) expect(doc).toContain(purpose.label);
    expect(doc).toContain('角色的日度记忆');
    expect(doc).toContain('私聊里的卡片，以你的名义');
    expect(doc).toContain('卡片里的外部图片');
    for (const url of manifest.imageUrls!) expect(doc).toContain(url);
    const pkg = installableToCustomAppPackage(artifact);
    expect(pkg.manifest).toEqual({ ...manifest, requiredPermissions: [] });
    expect(pkg.code).toBe(code);
  });

  it('the widget example in the prompt goes through block → validation → preview → installable package; a bad template is refused', () => {
    // 模型看到的就是这份示例
    expect(prompt).toContain(JSON.stringify(CUSTOM_APP_WIDGET_EXAMPLE));
    const manifest = { ...CUSTOM_APP_SAMPLE.manifest, api: 2, widgets: [CUSTOM_APP_WIDGET_EXAMPLE] };
    const [artifact] = parseInstallableArtifactBlocks(block(JSON.stringify(manifest, null, 2), CUSTOM_APP_SAMPLE.code.trim())).artifacts;
    expect(validateInstallableArtifact(artifact)).toEqual([]);
    const doc = buildInstallablePreviewDocument(artifact);
    expect(doc).toContain('桌面组件');
    expect(doc).toContain(CUSTOM_APP_WIDGET_EXAMPLE.name);
    // 模板本身不进这份预览：模板只经 TemplateWidgetFrame 显示，装之前在安装页看
    expect(doc).not.toContain('{{app.mood}}');
    expect(installableToCustomAppPackage(artifact).manifest.widgets).toEqual([CUSTOM_APP_WIDGET_EXAMPLE]);

    const bad = { ...manifest, widgets: [{ ...CUSTOM_APP_WIDGET_EXAMPLE, html: '<p title="{{app.mood}}"></p>' }] };
    const [rejected] = parseInstallableArtifactBlocks(block(JSON.stringify(bad), 'var a = 1;')).artifacts;
    expect(validateInstallableArtifact(rejected)[0]).toContain('第 1 个桌面组件（today）');
    expect(() => installableToCustomAppPackage(rejected)).toThrow('仅可写在文字中');
  });

  it('带快捷方式的 App：提示词里的示例能走完校验和安装；预览列出名称、说明、场合和参数，按文字显示', () => {
    expect(prompt).toContain(JSON.stringify(CUSTOM_APP_SHORTCUT_EXAMPLE));
    const [shortcut] = CUSTOM_APP_SHORTCUT_EXAMPLE.shortcuts;
    const manifest = { ...CUSTOM_APP_SAMPLE.manifest, modelPurposes: [], ...CUSTOM_APP_SHORTCUT_EXAMPLE, shortcuts: [{ ...shortcut, label: '记录<b>心情</b>', description: '记<i>一条</i>', params: [{ name: 'mood', label: '<u>心情</u>' }] }] };
    const [artifact] = parseInstallableArtifactBlocks(block(JSON.stringify(manifest), CUSTOM_APP_SAMPLE.code.trim())).artifacts;
    expect(validateInstallableArtifact(artifact)).toEqual([]);
    const doc = buildInstallablePreviewDocument(artifact);
    for (const text of ['向角色提供快捷方式', '记录&lt;b&gt;心情&lt;/b&gt;', '私聊、群聊', '记&lt;i&gt;一条&lt;/i&gt;', '参数：&lt;u&gt;心情&lt;/u&gt;']) expect(doc).toContain(text);
    expect(installableToCustomAppPackage(artifact).manifest.shortcuts).toEqual(manifest.shortcuts);
  });

  it('联网的 App：预览列出每条请求的方法和地址、每把密钥发往哪里，文案按文字显示', () => {
    const manifest = {
      ...CUSTOM_APP_SAMPLE.manifest, api: 3, permissions: [...CUSTOM_APP_SAMPLE.manifest.permissions, 'network'],
      requests: [{ id: 'today', label: '查<b>天气</b>', method: 'GET', url: 'https://api.example.com/v1?city={city}&key={secret:api-key}' }],
      secrets: [{ id: 'api-key', label: '天气服务的 Key', host: 'api.example.com' }],
    };
    const [artifact] = parseInstallableArtifactBlocks(block(JSON.stringify(manifest), CUSTOM_APP_SAMPLE.code.trim())).artifacts;
    expect(validateInstallableArtifact(artifact)).toEqual([]);
    const doc = buildInstallablePreviewDocument(artifact);
    expect(doc).toContain('查&lt;b&gt;天气&lt;/b&gt;');
    expect(doc).toContain('GET https://api.example.com/v1?city={city}&amp;key={secret:api-key}');
    expect(doc).toContain('天气服务的 Key');
    expect(doc).toContain('发送至 api.example.com');
  });

  it('a write entry the validator rejects never reaches the installer', () => {
    const manifest = { ...CUSTOM_APP_WRITE_EXAMPLE.manifest, writePurposes: [{ id: 'send', label: '发消息', target: 'chat.text', trigger: 'user' }] };
    const [artifact] = parseInstallableArtifactBlocks(block(JSON.stringify(manifest), 'var a = 1;')).artifacts;
    expect(validateInstallableArtifact(artifact)[0]).toContain('as');
    expect(() => installableToCustomAppPackage(artifact)).toThrow('as');
  });

  it('app.js with a syntax error or markdown code fence is rejected before reaching the installer', () => {
    const [broken] = parseInstallableArtifactBlocks(
      block(JSON.stringify(CUSTOM_APP_SAMPLE.manifest), 'function boot() {\n  const x = ;\n}'),
    ).artifacts;
    expect(validateInstallableArtifact(broken)[0]).toMatch(/app\.js 第 2 行.*语法错误/);
    expect(() => installableToCustomAppPackage(broken)).toThrow(/app\.js 第 2 行/);
  });

  it('carries the previous version into the next turn through the attachment text', () => {
    const [artifact] = parseInstallableArtifactBlocks(prompt).artifacts;
    const { attachment } = materializeInstallableArtifact(artifact);
    expect(attachment.extractedText).toContain('--- app.js ---');
    expect(attachment.extractedText).toContain(CUSTOM_APP_SAMPLE.code.trim());
    const messages = buildCollaborationModelMessages('', [
      { id: 'm1', sessionId: 's', role: 'assistant', content: '做好了。', createdAt: 1, attachments: [attachment] },
    ], 'custom-app');
    expect(String(messages.at(-1)?.content)).toContain(CUSTOM_APP_SAMPLE.code.trim());
    // 其他种类的作品照旧不带正文
    const widget = materializeInstallableArtifact({ kind: 'launcher-widget', title: '组件', payload: { ...SAMPLE_CUSTOM_WIDGET } });
    expect(widget.attachment.extractedText).toBeUndefined();
  });

  it('ChatApp installs every maker kind through its own branch; nothing falls into the worldbook installer', () => {
    const chat = fs.readFileSync(path.resolve(process.cwd(), 'apps/Chat.tsx'), 'utf8');
    const handler = chat.slice(chat.indexOf('const handleCollaborationInstall = '), chat.indexOf('// 预览整组交接前'));
    for (const kind of Object.keys(COLLABORATION_MAKER_MAP).filter(kind => kind !== 'worldbook')) {
      expect(handler, kind).toContain(`if (artifact.kind === '${kind}')`);
    }
    expect(handler.indexOf("if (artifact.kind !== 'worldbook') throw")).toBeGreaterThan(-1);
    expect(handler.indexOf("if (artifact.kind !== 'worldbook') throw")).toBeLessThan(handler.indexOf('installableToWorldbooks(artifact)'));
    // App 只交给应用管理的安装页，不在这里装，也不谎报已完成
    const branch = handler.slice(handler.indexOf("if (artifact.kind === 'custom-app')"));
    expect(branch.slice(0, branch.indexOf('}'))).toMatch(/openAppManagerToInstall\(installableToCustomAppPackage\(artifact\)\);\s*return '';/);
    expect(handler).not.toContain('installCustomApp');
    const windowSource = fs.readFileSync(path.resolve(process.cwd(), 'features/collaboration/CollaborationWindow.tsx'), 'utf8');
    expect(windowSource).toContain("if (message) notify(message, 'success');");
  });
});
