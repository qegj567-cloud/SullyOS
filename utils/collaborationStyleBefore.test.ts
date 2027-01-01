/** 使用协同作品之前的样式：气泡、白框、心象整组留、整组恢复；用户后来自己挑的聊天背景不动；整机样式各管各的。 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const stopBeautyUsage = vi.hoisted(() => vi.fn());
vi.mock('./beautyUsage', async orig => ({ ...(await orig<object>()), stopBeautyUsage }));

import type { CharacterProfile, OSTheme } from '../types';
import { applyWorkStyle, loadGlobalStyleBefore, restoreWorkStyle, styleBeforeState } from '../features/collaboration/styleBefore';
import type { CollaborationMakerKind } from '../features/collaboration/types';
import { stripSensitiveCardFields } from './characterCard';
import { DB } from './db';
import { decorationSelection } from './decorationPriority';

let theme: OSTheme;
let char: CharacterProfile;
let characterWrites = 0;
type CharPatch = Partial<CharacterProfile> | ((current: CharacterProfile) => Partial<CharacterProfile>);
// 合并方式与 OSContext 的 updateTheme、updateCharacter 相同：先由 decorationSelection 推算连带字段
const updateTheme = async (patch: Partial<OSTheme>) => { theme = { ...theme, ...decorationSelection(theme, patch, 'global') } as OSTheme; };
const updateCharacter = async (_id: string, patch: CharPatch) => {
  characterWrites += 1;
  char = { ...char, ...decorationSelection(char, typeof patch === 'function' ? patch(char) : patch, 'character') } as CharacterProfile;
};
const writers = () => ({ theme, updateTheme, updateCharacter });
const use = (kind: CollaborationMakerKind, patch: object) => applyWorkStyle(writers(), kind, patch, 'c1');
const restore = (kind: CollaborationMakerKind) => restoreWorkStyle(writers(), kind, 'c1');
/** 用户在装扮里自己改。 */
const edit = (patch: Partial<CharacterProfile>) => updateCharacter('c1', patch);
const outfit = (value: object) => JSON.parse(JSON.stringify({ ...value, collabStyleBefore: undefined }));

const WHITEBOX_1 = '.sully-chat-header{color:red}\n.sully-bubble-ai{border-radius:3px}\n.sully-psyche-card{color:red}';
const WHITEBOX_2 = '.sully-chat-header{color:blue}\n.sully-bubble-ai{border-radius:9px}';

beforeEach(async () => {
  theme = {} as OSTheme;
  char = { id: 'c1', name: '阿澈' } as CharacterProfile;
  characterWrites = 0;
  stopBeautyUsage.mockClear();
  await DB.saveAssetRaw('collab_style_before', {});
});

describe('角色聊天装扮', () => {
  it.each(['bubble-theme', 'whitebox-css', 'psyche-css'] as const)('含气泡规则的白框 → 气泡 → 白框第二版，从%s恢复都回到最初那套', async kind => {
    char = { ...char, bubbleStyle: 'mine', chromeCustomCss: '.sully-chat-header{color:green}', thinkingChainStyle: 'echo', thinkingChainCustomCss: '.sully-psyche-card{color:green}' } as CharacterProfile;
    const original = outfit(char);
    await use('whitebox-css', { chromeCustomCss: WHITEBOX_1 });
    expect(char.bubbleStyle).toBe('default');
    await use('bubble-theme', { bubbleStyle: 'new-theme' });
    expect(char.chromeCustomCss).not.toContain('sully-bubble-ai');
    await use('psyche-css', { thinkingChainCustomCss: '.sully-psyche-card{color:pink}' });
    await use('whitebox-css', { chromeCustomCss: WHITEBOX_2 });
    expect(styleBeforeState(kind, { character: char, globalBefore: {} })).toEqual({ edited: false });
    expect(await restore(kind)).toBe(true);
    expect(outfit(char)).toEqual(original);
    expect(char.collabStyleBefore).toBeUndefined();
    expect(await restore(kind)).toBe(false);
  });

  it('原来什么都没设过，恢复成默认；恢复后再用、再恢复仍然正常', async () => {
    const original = outfit(char);
    for (let round = 0; round < 2; round += 1) {
      await use('whitebox-css', { chromeCustomCss: WHITEBOX_1 });
      await use('bubble-theme', { bubbleStyle: 'new-theme' });
      await restore('bubble-theme');
      expect(outfit(char)).toEqual(original);
    }
  });

  it('中途自己改过白框再用：留的是改过之后的整组，不会退到更早', async () => {
    await use('whitebox-css', { chromeCustomCss: WHITEBOX_1 });
    await edit({ chromeCustomCss: '.sully-chat-header{color:hotpink}' });
    expect(styleBeforeState('bubble-theme', { character: char, globalBefore: {} })).toEqual({ edited: true });
    const handmade = outfit(char);
    await use('bubble-theme', { bubbleStyle: 'new-theme' });
    await use('whitebox-css', { chromeCustomCss: WHITEBOX_2 });
    await restore('whitebox-css');
    expect(outfit(char)).toEqual(handmade);
  });

  it('用过之后自己挑了聊天背景：恢复心象卡不动它，再用再恢复也不动', async () => {
    await edit({ chatBackground: 'old-wallpaper' });
    await use('psyche-css', { thinkingChainCustomCss: '.sully-psyche-card{color:pink}' });
    await edit({ chatBackground: 'my-wallpaper' });
    await use('psyche-css', { thinkingChainCustomCss: '.sully-psyche-card{color:black}' });
    await restore('psyche-css');
    expect(char.chatBackground).toBe('my-wallpaper');
    expect(char.chatIndependentParts).toContain('background');
    expect(char.chatIndependentParts ?? []).not.toContain('psyche');
    expect(char.thinkingChainCustomCss).toBeUndefined();
  });

  it('自带背景的白框 → 自己挑聊天背景 → 白框第二版 → 恢复：白框回到最初那份，挑的背景还在', async () => {
    char = { ...char, chromeCustomCss: '.sully-chat-header{color:green}' } as CharacterProfile;
    await use('whitebox-css', { chromeCustomCss: '.sully-chat-header{color:red}\n.sully-chat-root{background:#123}' });
    await edit({ chatBackground: 'my-wallpaper' });
    expect(styleBeforeState('whitebox-css', { character: char, globalBefore: {} })).toEqual({ edited: false });
    await use('whitebox-css', { chromeCustomCss: '.sully-chat-header{color:blue}\n.sully-chat-root{background:#456}' });
    await restore('whitebox-css');
    expect(char.chromeCustomCss).toBe('.sully-chat-header{color:green}');
    expect(char.chatBackground).toBe('my-wallpaper');
  });

  it('带变量背景的白框 → 自选背景 → 移除背景：不算改过装扮，再用第二件、恢复仍回最初那套', async () => {
    char = { ...char, bubbleStyle: 'mine', chromeCustomCss: '.sully-chat-header{color:green}' } as CharacterProfile;
    const original = outfit(char);
    await use('whitebox-css', { chromeCustomCss: ':root{--sky:#123;--accent:#abc}\n.sully-chat-header{color:var(--accent)}\n.sully-chat-root{background:var(--sky)}' });
    await edit({ chatBackground: 'my-wallpaper' });
    await edit({ chatBackground: undefined });
    expect(char.chromeCustomCss).toContain('background');
    expect(styleBeforeState('whitebox-css', { character: char, globalBefore: {} })).toEqual({ edited: false });
    await use('whitebox-css', { chromeCustomCss: WHITEBOX_2 });
    await restore('whitebox-css');
    expect(char.chromeCustomCss).toBe('.sully-chat-header{color:green}');
    expect(char.bubbleStyle).toBe('mine');
    expect(char.chatBackground ?? '').toBe(original.chatBackground ?? '');
  });

  it('自带背景的白框让出的聊天背景会一起恢复', async () => {
    await edit({ chatBackground: 'my-wallpaper' });
    const original = outfit(char);
    await use('whitebox-css', { chromeCustomCss: '.sully-chat-root{background:#123}' });
    expect(char.chatBackground).toBe('');
    await restore('whitebox-css');
    expect(outfit(char)).toEqual(original);
  });

  it('留底和换样式一次写完；分享作品的使用记录在使用和恢复时都停止', async () => {
    await use('whitebox-css', { chromeCustomCss: WHITEBOX_1 });
    expect(characterWrites).toBe(1);
    expect(stopBeautyUsage).toHaveBeenCalledWith('chat:c1');
    stopBeautyUsage.mockClear();
    await restore('whitebox-css');
    expect(characterWrites).toBe(2);
    expect(stopBeautyUsage).toHaveBeenCalledWith('chat:c1');
  });

  it('留底不随角色卡分享', async () => {
    await use('whitebox-css', { chromeCustomCss: WHITEBOX_1 });
    expect(char.collabStyleBefore).toBeDefined();
    expect(stripSensitiveCardFields(char as unknown as Record<string, unknown>)).not.toHaveProperty('collabStyleBefore');
  });
});

describe('整机共用的样式', () => {
  it.each([
    ['journal-css', 'journalAppearance', { preset: 'sakura', customCss: '.sully-journal-root{color:red}' }, { preset: 'original', customCss: '.sully-journal-root{}' }],
    ['schedule-css', 'scheduleCardAppearance', { preset: 'custom', customCss: '.sully-schedule-card{color:red}' }, { preset: 'custom', customCss: '.sully-schedule-card{}' }],
    ['launcher-widget-css', 'launcherWidgetCss', '.sully-widget{color:red}', '.sully-widget{color:blue}'],
  ] as const)('%s：能恢复，恢复后再用、再恢复都正常；连着用几版时恢复最早那份', async (kind, field, before, after) => {
    theme = { [field]: before } as unknown as OSTheme;
    for (let round = 0; round < 2; round += 1) {
      await use(kind, { [field]: after });
      await use(kind, { [field]: typeof after === 'string' ? `${after}/* 2 */` : { ...after, customCss: `${after.customCss}/* 2 */` } });
      expect(await restore(kind)).toBe(true);
      expect(theme[field]).toEqual(before);
      expect(await loadGlobalStyleBefore()).not.toHaveProperty(kind);
    }
    expect(await restore(kind)).toBe(false);
  });

  it('原来没有样式时恢复成默认；留底不进主题', async () => {
    await use('launcher-widget-css', { launcherWidgetCss: '.sully-widget{}' });
    expect(Object.keys(theme)).toEqual(['launcherWidgetCss']);
    await restore('launcher-widget-css');
    expect(theme.launcherWidgetCss).toBeUndefined();
  });

  it('全局白框里管日记和日程的规则被抽走后能补回来，互不影响', async () => {
    theme = { chatChromeCustomCss: '.sully-chat-header{color:red}\n.sully-journal-root{color:green}\n.sully-schedule-card{color:gold}' } as OSTheme;
    await use('journal-css', { journalAppearance: { preset: 'original', customCss: '.sully-journal-root{color:pink}' } });
    await use('schedule-css', { scheduleCardAppearance: { customCss: '.sully-schedule-card{color:pink}' } });
    expect(theme.chatChromeCustomCss).not.toMatch(/journal|schedule/);
    await restore('journal-css');
    expect(theme.journalAppearance).toBeUndefined();
    expect(theme.chatChromeCustomCss).toContain('color:green');
    expect(theme.chatChromeCustomCss).not.toContain('color:gold');
    await restore('schedule-css');
    for (const color of ['red', 'green', 'gold']) expect(theme.chatChromeCustomCss).toContain(`color:${color}`);
  });

  it.each([['journal-css', 'schedule-css'], ['schedule-css', 'journal-css']] as const)('全局白框带变量和字体时，先恢复 %s 再恢复 %s，两类规则都补得回，变量和字体不越积越多', async (first, second) => {
    const css = '@font-face{font-family:Ink;src:url(ink.woff2)}\n:root{--ink:#123;--accent:#abc}\n.sully-chat-header{color:var(--accent)}\n.sully-journal-root{color:var(--ink);font-family:Ink}\n.sully-schedule-card{background:var(--ink);font-family:Ink}';
    theme = { chatChromeCustomCss: css } as OSTheme;
    for (let round = 0; round < 2; round += 1) {
      await use('journal-css', { journalAppearance: { preset: 'original', customCss: '.sully-journal-root{color:pink}' } });
      await use('schedule-css', { scheduleCardAppearance: { customCss: '.sully-schedule-card{color:pink}' } });
      await restore(first);
      await restore(second);
      for (const name of ['.sully-journal-root', '.sully-schedule-card', '.sully-chat-header', '@font-face', '--ink:', '--accent:']) {
        expect(theme.chatChromeCustomCss!.split(name), name).toHaveLength(2);
      }
    }
  });

  it('之后换了另一份全局白框：恢复日记样式不动新白框', async () => {
    theme = { chatChromeCustomCss: '.sully-journal-root{color:green}' } as OSTheme;
    await use('journal-css', { journalAppearance: { preset: 'original', customCss: '.sully-journal-root{color:pink}' } });
    const another = '.sully-chat-header{color:navy}\n.sully-journal-root{color:navy}';
    theme = { ...theme, chatChromeCustomCss: another };
    await restore('journal-css');
    expect(theme.chatChromeCustomCss).toBe(another);
  });
});
