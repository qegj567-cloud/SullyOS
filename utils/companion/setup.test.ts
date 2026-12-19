// @vitest-environment jsdom
import { applyApiSecret, editApiText, readApiSecret } from '../../test/helpers/apiField';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { DoubaoSpeechSettings, useDoubaoSpeechDraft } from '../../components/settings/DoubaoSpeechSettings';
import { CompanionVideoSettings } from '../../components/companion/CompanionVideoSettings';
import { CompanionSetupGuide } from '../../components/companion/CompanionSetupGuide';
import { companionDialogueReady, openCompanionSetupTarget } from './setup';
import { characterLaunch } from '../characterLaunch';
import { useSettingsFocus } from '../settingsNavigation';
import { AppID } from '../../types';
import { testCompanionVideo, testCompanionStt, testMiniMaxReferenceVideo } from './apiTests';
import { testCompanionVideoDirect } from './videoConnection';
vi.mock('./videoConnection', async original => ({ ...await original<typeof import('./videoConnection')>(),
  testCompanionVideoDirect: vi.fn(async () => ({ summary: '直连响应可读，仅检查跨域' })),
}));
vi.mock('./apiTests', async original => ({ ...await original<typeof import('./apiTests')>(),
  testCompanionDialogue: vi.fn(async () => ({ summary: '收到对话正文' })),
  testCompanionVideo: vi.fn(async () => ({ summary: '收到视频描述' })),
  testMiniMaxReferenceVideo: vi.fn(async () => ({ summary: '收到标准样片描述' })),
  testCompanionStt: vi.fn(async () => ({ summary: '收到识别结果' })),
}));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
it('only uses the saved domestic MiniMax key after an explicit sample test at the official address', async () => {
  const host = document.createElement('div'), root = createRoot(host);
  document.body.append(host);
  const save = vi.fn();
  const api = { minimaxApiKey: 'saved-minimax-key', companionVideoApi: { provider: 'minimax', baseUrl: 'https://api.minimax.cn/v1', model: 'MiniMax-M3.1-Flash', apiKey: '' } } as any;
  const render = (region: string) => act(async () => root.render(React.createElement(CompanionVideoSettings, { api: { ...api, minimaxRegion: region }, saveVideoApi: save })));
  const button = () => [...host.querySelectorAll('button')].find(el => el.textContent === '测试视频 API')!;
  try {
    await render('overseas'); expect(button().disabled).toBe(true);
    await render('domestic'); expect(testMiniMaxReferenceVideo).not.toHaveBeenCalled();
    await act(async () => button().click());
    expect(testMiniMaxReferenceVideo).toHaveBeenCalledWith({ ...api.companionVideoApi, apiKey: 'saved-minimax-key' }, expect.any(AbortSignal), expect.any(Function));
    await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(save).toHaveBeenLastCalledWith(api.companionVideoApi);
    save.mockClear();
    const address = host.querySelector<HTMLInputElement>('[aria-label="视频 API Base URL"]')!;
    editApiText(address, 'https://custom.test/v1');
    expect(button().disabled).toBe(false); expect(save).not.toHaveBeenCalled();
    await act(async () => button().click());
    expect(testCompanionVideo).toHaveBeenLastCalledWith(expect.objectContaining({ baseUrl: 'https://custom.test/v1', apiKey: '' }), expect.any(AbortSignal), expect.any(Function));
    expect(readApiSecret(host.querySelector<HTMLInputElement>('[aria-label="视频 API Key"]')!)).toBe('');
  } finally { act(() => root.unmount()); host.remove(); vi.clearAllMocks(); }
});
it.each([
  ['zhipu', 'https://open.bigmodel.cn/api/paas/v4'],
  ['doubao', 'https://ark.cn-beijing.volces.com/api/plan/v3'],
])('keeps the old %s config without submitting media, and offers private setup help', async (provider, baseUrl) => {
  const host = document.createElement('div'), root = createRoot(host), saveVideoApi = vi.fn();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  try {
    const api = { companionVideoApi: { provider, baseUrl, apiKey: 'old-secret', model: 'old-model' } } as any;
    await act(async () => root.render(React.createElement(CompanionVideoSettings, { api, saveVideoApi })));
    const button = (name: string) => [...host.querySelectorAll('button')].find(b => b.textContent === name)!;
    expect(button('测试视频 API').disabled).toBe(true); expect(button('保存视频 API').disabled).toBe(true);
    await act(async () => button('复制给 AI 的配置说明').click());
    expect(writeText.mock.calls[0][0]).toContain('Cloudflare Worker');
    expect(writeText.mock.calls[0][0]).not.toContain('old-secret');
    await act(async () => button('检查浏览器直连').click());
    expect(testCompanionVideoDirect).toHaveBeenCalledWith(expect.objectContaining({ baseUrl }), expect.any(AbortSignal));
    expect(saveVideoApi).not.toHaveBeenCalled(); expect(testCompanionVideo).not.toHaveBeenCalled();
  } finally { act(() => root.unmount()); vi.unstubAllGlobals(); vi.clearAllMocks(); }
});
it('configures Doubao STT separately, keeps a saved key hidden and supplies direct registration links', async () => {
  const host = document.createElement('div'), root = createRoot(host); document.body.append(host);
  const saveStt = vi.fn();
  const api = { baseUrl: 'https://chat.test', model: 'chat', apiKey: 'chat-secret',
    companionStt: { provider: 'doubao', apiKey: 'speech-secret', resourceId: 'volc.seedasr.sauc.duration' } } as any;
  const snapshot = JSON.stringify(api);
  try {
    function Settings() { return React.createElement(DoubaoSpeechSettings, { form: useDoubaoSpeechDraft(api.companionStt), save: saveStt }); }
    await act(async () => root.render(React.createElement(Settings)));
    const key = host.querySelector<HTMLInputElement>('[aria-label="豆包语音 API Key"]')!;
    expect(key.hasAttribute('data-api-secret')).toBe(true); expect(readApiSecret(key)).toBe('');
    expect(host.textContent).not.toMatch(/speech-secret|chat-secret/);
    expect(host.querySelector('a[href="https://console.volcengine.com/speech/new/overview"]')).toBeTruthy();
    expect(host.querySelector('a[href*="speech/new/setting/apikeys"]')).toBeTruthy();
    expect(saveStt).not.toHaveBeenCalled();
    await act(async () => {
      const select = host.querySelector<HTMLSelectElement>('[aria-label="豆包识别服务规格"]')!;
      select.value = 'volc.seedasr.sauc.concurrent'; select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const submit = async () => act(async () => [...host.querySelectorAll('button')].find(button => button.textContent === '保存并使用豆包')!.click());
    await submit(); expect(saveStt).toHaveBeenLastCalledWith({ provider: 'doubao', apiKey: 'speech-secret', resourceId: 'volc.seedasr.sauc.concurrent' });
    applyApiSecret(key, ' new-speech-key ');
    await submit(); expect(saveStt).toHaveBeenLastCalledWith(expect.objectContaining({ apiKey: 'new-speech-key' }));
    expect(readApiSecret(key)).toBe(''); expect(JSON.stringify(api)).toBe(snapshot);
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>('[role=checkbox]')].find(box => box.textContent?.includes('移除已保存的 Key'))!.click());
    const remove = [...host.querySelectorAll('button')].find(button => button.textContent === '确认移除豆包 Key')!;
    await act(async () => remove.click());
    expect(saveStt).toHaveBeenLastCalledWith(expect.objectContaining({ provider: 'browser', apiKey: '' }));
  } finally { act(() => root.unmount()); host.remove(); }
});
it('uses the character route atomically and leaves a keyless proxy usable', () => {
  const api = { baseUrl: 'https://global.test', model: 'global', apiKey: 'global-secret' } as any;
  expect(companionDialogueReady(api, { dialogueApi: { baseUrl: '', model: '' } } as any)).toBe(true);
  expect(companionDialogueReady({ ...api, apiKey: '' })).toBe(true);
});

it('selects a saved voice for companion only and sends a missing provider directly to its settings', async () => {
  const host = document.createElement('div'), root = createRoot(host), save = vi.fn(), navigate = vi.fn();
  const api = { ttsProvider: 'fishaudio', minimaxApiKey: 'saved-secret' } as any;
  try {
    await act(async () => root.render(React.createElement(CompanionSetupGuide, { service: 'voice', api, canListen: false, save, navigate, beforeTest: vi.fn(), imageMode: 'none', changeImageMode: vi.fn() })));
    const row = (name: string) => [...host.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].find(el => el.querySelector('span')?.textContent === name)!;
    await act(async () => row('ElevenLabs').click());
    expect(navigate).toHaveBeenCalledWith('voice', 'elevenlabs');
    expect(save).not.toHaveBeenCalled();
    await act(async () => row('MiniMax').click());
    expect(save).toHaveBeenCalledWith({ companionTtsProvider: 'minimax' });
    expect(host.querySelector('input[type=password]')).toBeNull();
  } finally { act(() => root.unmount()); }
});

it('routes to the intended settings section or selected character without touching configuration', async () => {
  const host = document.createElement('div'), root = createRoot(host);
  const vision = vi.fn(), voice = vi.fn(), stt = vi.fn(), api = vi.fn(), open = vi.fn();
  function Sections() { useSettingsFocus('vision', vision); useSettingsFocus('voice', voice); useSettingsFocus('stt', stt); useSettingsFocus('api', api); return null; }
  try {
    openCompanionSetupTarget('vision', 'c', open);
    await act(async () => root.render(React.createElement(Sections)));
    expect(vision).toHaveBeenCalledOnce(); expect(voice).not.toHaveBeenCalled();
    act(() => openCompanionSetupTarget('voice', 'c', open)); expect(voice).toHaveBeenCalledOnce();
    act(() => openCompanionSetupTarget('stt', 'c', open)); expect(stt).toHaveBeenCalledOnce();
    act(() => openCompanionSetupTarget('api', 'c', open)); expect(api).toHaveBeenCalledOnce();
    expect(open).toHaveBeenLastCalledWith(AppID.Settings);
    openCompanionSetupTarget('character', 'selected-character', open);
    expect(open).toHaveBeenLastCalledWith(AppID.Character);
    expect(characterLaunch.consume()).toEqual({ charId: 'selected-character', detailTab: 'identity' });
  } finally { act(() => root.unmount()); }
});

it('saves a separate video endpoint and does not reuse a stored key after its URL changes', async () => {
  const host = document.createElement('div'), root = createRoot(host); document.body.append(host);
  const saveVideoApi = vi.fn(), changeImageMode = vi.fn();
  const api = { baseUrl: 'https://chat.test', model: 'chat', apiKey: 'chat-secret', companionVideoApi: { baseUrl: 'https://old-video.test/v1', model: 'video', apiKey: 'old-video-secret' } } as any;
  const snapshot = JSON.stringify(api);
  try {
    await act(async () => root.render(React.createElement(CompanionSetupGuide, { service: 'video', api, canListen: false, navigate: vi.fn(), save: vi.fn(), beforeTest: vi.fn(), imageMode: 'none', changeImageMode })));
    const direct = [...host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')].find(input => input.parentElement!.textContent!.includes('主对话模型支持图片'))!;
    expect(direct.checked).toBe(false);
    await act(async () => direct.click());
    expect(changeImageMode).toHaveBeenCalledWith('direct'); expect(saveVideoApi).not.toHaveBeenCalled();
    await act(async () => root.render(React.createElement(CompanionVideoSettings, { api, saveVideoApi })));
    const key = host.querySelector<HTMLInputElement>('[aria-label="视频 API Key"]')!;
    expect(readApiSecret(key)).toBe(''); expect(key.hasAttribute('data-api-secret')).toBe(true);
    expect(host.textContent).not.toContain('old-video-secret');

    await act(async () => {
      const url = host.querySelector<HTMLInputElement>('[aria-label="视频 API Base URL"]')!;
      url.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(url, 'https://new-video.test/v1');
      url.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(saveVideoApi).toHaveBeenCalledWith({ provider: 'custom', baseUrl: 'https://new-video.test/v1', model: 'video', apiKey: '' });
    expect(JSON.stringify(api)).toBe(snapshot);
  } finally { act(() => root.unmount()); host.remove(); }
});

it('switches provider drafts without carrying keys and accepts an explicitly configured private endpoint', async () => {
  const host = document.createElement('div'), root = createRoot(host); document.body.append(host);
  const saveVideoApi = vi.fn();
  const api = { baseUrl: '', model: '', apiKey: '', companionVideoApi: { provider: 'doubao', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'selected-model', apiKey: 'old-secret' } } as any;
  const fill = (label: string, value: string) => {
    const field = host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
    if (field.matches('[data-api-secret]')) applyApiSecret(field, value);
    else editApiText(field, value);
  };
  const select = async (label: string) => {
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-label="视频服务商"]')!;
    await act(async () => trigger.click());
    const option = [...host.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]')].find(item => item.textContent === label)!;
    await act(async () => option.click());
    expect(trigger.textContent).toBe(label);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  };
  const submit = async () => act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  try {
    await act(async () => root.render(React.createElement(CompanionVideoSettings, { api, saveVideoApi })));
    await fill('视频 API Key', 'draft-secret');
    await select('MiniMax · 国内');
    expect(saveVideoApi).not.toHaveBeenCalled();
    expect(readApiSecret(host.querySelector<HTMLInputElement>('[aria-label="视频 API Key"]')!)).toBe('');
    expect(host.querySelector<HTMLInputElement>('[aria-label="视频模型 ID"]')!.value).toBe('MiniMax-M3.1-Flash');
    expect(host.querySelector('a[href="https://platform.minimax.cn/console/keys"]')).toBeTruthy();
    await submit();
    expect(saveVideoApi).toHaveBeenLastCalledWith(expect.objectContaining({ provider: 'minimax', baseUrl: 'https://api.minimax.cn/v1', apiKey: '' }));
    saveVideoApi.mockClear();
    await select('自配接口');
    await fill('视频 API Base URL', 'https://own.test/v1'); await fill('视频模型 ID', 'self-model');
    await fill('视频 API Key', 'own-key'); await submit();
    expect(saveVideoApi).toHaveBeenCalledWith({ provider: 'custom', baseUrl: 'https://own.test/v1', model: 'self-model', apiKey: 'own-key' });
    expect(api.companionVideoApi.apiKey).toBe('old-secret');
  } finally { act(() => root.unmount()); host.remove(); }
});
