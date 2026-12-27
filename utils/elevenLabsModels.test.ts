import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ELEVENLABS_MODEL,
  ELEVENLABS_MODEL_OPTIONS,
  fetchElevenLabsModels,
  normalizeElevenLabsModel,
} from './elevenLabsModels';

const endpoint = 'https://api.elevenlabs.io/v1/models';
const tts = { model_id: 'eleven_future', name: 'Eleven Future', can_do_text_to_speech: true };
const workspaceError = { detail: { status: 'workspace_not_found' } };
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const pending = (_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
  init.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('ElevenLabs 语音合成模型查询', () => {
  it('匿名读取官方目录，按能力过滤并去重，保留型号和已有选择', async () => {
    const builtIn = [...ELEVENLABS_MODEL_OPTIONS];
    const fetch = vi.fn().mockResolvedValue(reply([
      null, {}, { voice_id: 'some_voice' }, { model_id: 'scribe_v2' },
      { ...tts, model_id: 'music', can_do_text_to_speech: false },
      { ...tts, model_id: 'bad', can_do_text_to_speech: 'true' },
      ...[123, '', ' ', 'path/other', 'two words', 'x'.repeat(129)].map(model_id => ({ ...tts, model_id })),
      tts, { ...tts, model_id: ' eleven_future ', name: 'Duplicate' },
      { ...tts, model_id: ' eleven-4.5_turbo ', name: '  ' },
    ]));
    vi.stubGlobal('fetch', fetch);
    await expect(fetchElevenLabsModels('unused-key')).resolves.toEqual([
      { value: 'eleven_future', label: 'Eleven Future' },
      { value: 'eleven-4.5_turbo', label: 'eleven-4.5_turbo' },
    ]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(endpoint, expect.objectContaining({
      method: 'GET', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', headers: {},
    }));
    expect(ELEVENLABS_MODEL_OPTIONS).toEqual(builtIn);
    expect(normalizeElevenLabsModel('old_private_model')).toBe('old_private_model');
    expect(normalizeElevenLabsModel('')).toBe(DEFAULT_ELEVENLABS_MODEL);
  });

  it.each([401, 403, 404])('仅在需要鉴权时向原地址重试一次，HTTP %s', async status => {
    const fetch = vi.fn().mockResolvedValueOnce(reply(workspaceError, status)).mockResolvedValueOnce(reply([tts]));
    vi.stubGlobal('fetch', fetch);
    await expect(fetchElevenLabsModels(' Bearer trial-key ')).resolves.toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0][1].headers).toEqual({});
    expect(fetch.mock.calls[1]).toEqual([endpoint, expect.objectContaining({
      headers: { 'xi-api-key': 'trial-key' }, credentials: 'omit', redirect: 'error', cache: 'no-store',
    })]);
  });

  it('缺少密钥时明确提示，认证失败也不透出接口响应或再次重试', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(reply(workspaceError, 404))
      .mockResolvedValueOnce(reply(workspaceError, 404))
      .mockResolvedValueOnce(reply({ detail: 'do-not-display' }, 403));
    vi.stubGlobal('fetch', fetch);
    await expect(fetchElevenLabsModels()).rejects.toThrow('请先填写');
    expect(fetch).toHaveBeenCalledTimes(1);
    await expect(fetchElevenLabsModels('do-not-display')).rejects.toThrow(/^ElevenLabs 无法读取模型列表，请检查 API Key 和工作区权限。$/);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it.each([404, 429, 500])('普通 HTTP %s 错误不使用密钥', async status => {
    const fetch = vi.fn().mockResolvedValue(reply({ detail: 'unrelated' }, status));
    vi.stubGlobal('fetch', fetch);
    await expect(fetchElevenLabsModels('unused')).rejects.toThrow('HTTP ' + status);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('拒绝非模型数组、错误页面和只返回音色的列表，网络错误不回显底层信息', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(reply({ models: [tts] }))
      .mockResolvedValueOnce(new Response('<html>redirected</html>'))
      .mockResolvedValueOnce(reply([{ voice_id: 'not-a-model' }]))
      .mockRejectedValueOnce(new TypeError('do-not-display'));
    vi.stubGlobal('fetch', fetch);
    await expect(fetchElevenLabsModels()).rejects.toThrow('格式异常');
    await expect(fetchElevenLabsModels()).rejects.toThrow('格式异常');
    await expect(fetchElevenLabsModels()).rejects.toThrow('没有返回可用于语音合成的模型');
    await expect(fetchElevenLabsModels()).rejects.toThrow(/^暂时无法连接 ElevenLabs，请检查网络后重试。$/);
  });

  it('调用前或请求中取消都返回 AbortError，读响应期间取消不会再提交密钥', async () => {
    const fetch = vi.fn().mockImplementationOnce(pending).mockResolvedValueOnce(reply(workspaceError, 404));
    vi.stubGlobal('fetch', fetch);
    const first = new AbortController();
    first.abort();
    await expect(fetchElevenLabsModels('', first.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetch).not.toHaveBeenCalled();
    for (let i = 0; i < 2; i++) {
      const controller = new AbortController();
      const request = fetchElevenLabsModels('unused-key', controller.signal);
      controller.abort();
      await expect(request).rejects.toMatchObject({ name: 'AbortError' });
    }
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('两次请求共用超时期限，超时中止网络并清理定时器', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn()
      .mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve(reply(workspaceError, 404)), 9000)))
      .mockImplementationOnce(pending);
    vi.stubGlobal('fetch', fetch);
    const check = expect(fetchElevenLabsModels('trial-key')).rejects.toThrow('超时');
    await vi.advanceTimersByTimeAsync(12_000);
    await check;
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][1].signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
