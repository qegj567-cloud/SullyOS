// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import SpeechModelField from '../components/settings/SpeechModelField';
import { trackEvent } from './analytics';

vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
const api = vi.fn();
const onChange = vi.fn();
let root: ReturnType<typeof createRoot>;
const getButton = (name: string) => Array.from(document.querySelectorAll('button')).find(b => b.textContent === name)!;
const click = async (el: Element) => act(async () => { (el as HTMLElement).click(); });
const type = (text: string) => act(() => {
  const input = document.querySelector('input')!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
const render = (props: Parameters<typeof SpeechModelField>[0]) =>
  act(() => root.render(createElement(SpeechModelField, props)));

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', api);
  root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('保留名单外的配置，刷新不自动切换，选择新模型才提交，事件不包含名称、密钥和 ID', async () => {
  render({ provider: 'elevenlabs', apiKey: 'PRIVATE_KEY', value: 'PRIVATE_old', onChange });
  expect(getButton('PRIVATE_old')).toBeTruthy();
  expect(api).not.toHaveBeenCalled();
  api.mockResolvedValueOnce(Response.json([
    { model_id: 'PRIVATE_new', name: 'PRIVATE_NAME', can_do_text_to_speech: true },
    { model_id: 'transcribe', can_do_text_to_speech: false },
  ]));
  await click(getButton('刷新模型'));
  expect(onChange).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain('已获取 1 个');
  api.mockRejectedValueOnce(new TypeError('PRIVATE_URL'));
  await click(getButton('刷新模型'));
  expect(document.body.textContent).toContain('已保留原选择');
  expect(document.body.textContent).not.toContain('PRIVATE_URL');
  await click(getButton('PRIVATE_old'));
  const rows = document.querySelectorAll('[role="option"]');
  expect(rows).toHaveLength(2);
  await click(rows[1]);
  expect(onChange).toHaveBeenCalledOnce();
  expect(onChange).toHaveBeenCalledWith('PRIVATE_new');
  expect(JSON.stringify(vi.mocked(trackEvent).mock.calls)).not.toContain('PRIVATE');
  expect(trackEvent).toHaveBeenCalledWith('刷新语音模型结果', { provider: 'elevenlabs', 结果: '失败' });
});

it('切换密钥后丢弃迟到的响应，即使请求无法取消也不显示上一个账号的结果', async () => {
  let finish!: (response: Response) => void;
  api.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  render({ provider: 'elevenlabs', apiKey: 'old', value: 'eleven_v4', onChange });
  await click(getButton('刷新模型'));
  render({ provider: 'elevenlabs', apiKey: 'new', value: 'eleven_v4', onChange });
  expect(api.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => { finish(Response.json([{ model_id: 'stale', can_do_text_to_speech: true }])); });
  expect(document.body.textContent).not.toContain('已获取');
  expect(onChange).not.toHaveBeenCalled();
  expect(trackEvent).toHaveBeenCalledWith('刷新语音模型结果', { provider: 'elevenlabs', 结果: '已取消' });
});

it('鱼声手填必须匹配有效清单，刷新后能应用新增项，角色可恢复跟随', async () => {
  render({ provider: 'fishaudio', follow: 's3-pro', value: 's3-pro-free', onChange });
  await click(getButton('手填 ID'));
  type('s4-pro-free');
  expect(getButton('应用').disabled).toBe(true);
  api.mockResolvedValueOnce(Response.json({ paths: { '/v1/tts': { post: { parameters: [
    { in: 'header', name: 'model', schema: { type: 'string', enum: ['s4-pro-free', 's3-pro'] } },
  ] } } } }));
  await click(getButton('刷新模型'));
  expect(document.body.textContent).toContain('暂停');
  expect(onChange).not.toHaveBeenCalled();
  await click(getButton('应用'));
  expect(onChange).toHaveBeenCalledOnce();
  expect(onChange).toHaveBeenCalledWith('s4-pro-free');
  render({ provider: 'fishaudio', follow: 's3-pro', value: 's4-pro-free', onChange });
  await click(getButton('s4-pro-free'));
  await click(document.querySelector('[role=option]')!);
  expect(onChange).toHaveBeenLastCalledWith('');
  expect(JSON.stringify(vi.mocked(trackEvent).mock.calls)).not.toContain('s4-pro-free');
});

it('MiniMax 海外区的模型选择和手填都不触发合成，未应用的草稿不提交', async () => {
  render({ provider: 'minimax', region: 'overseas', value: 'speech-2.8-hd', onChange });
  api.mockResolvedValueOnce(Response.json({ components: { schemas: { T2aV2Req: { properties: {
    model: { type: 'string', enum: ['speech-9-hd'] },
  } } } } }));
  await click(getButton('刷新模型'));
  expect(api.mock.calls[0][0]).toMatch(/^https:\/\/platform\.minimax\.io\//);
  await click(getButton('手填 ID'));
  type(' speech-10-turbo ');
  expect(onChange).not.toHaveBeenCalled();
  await click(getButton('应用'));
  expect(onChange).toHaveBeenCalledOnce();
  expect(onChange).toHaveBeenCalledWith('speech-10-turbo');
  expect(api).toHaveBeenCalledOnce();
});
