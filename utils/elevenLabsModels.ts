import { normalizeApiKey } from './minimaxApiKey';

/** 模型默认值和能力门禁共用同一处，避免提示词与实际请求选到不同模型。 */
export const DEFAULT_ELEVENLABS_MODEL = 'eleven_v4';

export const ELEVENLABS_MODEL_OPTIONS = [
  { value: 'eleven_v4', label: 'Eleven v4 —— 音质与表现力优先，默认推荐' },
  { value: 'eleven_v4_turbo', label: 'Eleven v4 Turbo —— 低延迟、丰富表现力' },
  { value: 'eleven_flash_v2_5', label: 'Flash v2.5 —— 低延迟、用量更省' },
  { value: 'eleven_v3', label: 'Eleven v3 —— 支持 Audio Tags 的旧版模型' },
  { value: 'eleven_multilingual_v2', label: 'Multilingual v2 —— 长文本稳定' },
] as const;

export const normalizeElevenLabsModel = (raw?: string | null): string =>
  (raw || '').trim() || DEFAULT_ELEVENLABS_MODEL;

export const isElevenLabsV3Model = (raw?: string | null): boolean =>
  normalizeElevenLabsModel(raw) === 'eleven_v3';

export const isElevenLabsV4Model = (raw?: string | null): boolean =>
  ['eleven_v4', 'eleven_v4_turbo'].includes(normalizeElevenLabsModel(raw));

export const supportsElevenLabsAudioTags = (raw?: string | null): boolean =>
  isElevenLabsV3Model(raw) || isElevenLabsV4Model(raw);

const MODELS_URL = 'https://api.elevenlabs.io/v1/models';
type ModelOption = { value: string; label: string };

function speechModelOptions(data: unknown): ModelOption[] {
  if (!Array.isArray(data)) throw new Error('ElevenLabs 模型列表格式异常，请稍后重试。');
  const models = new Map<string, ModelOption>();
  for (const row of data) {
    if (row?.can_do_text_to_speech !== true || typeof row.model_id !== 'string') continue;
    const value = row.model_id.trim();
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(value) || models.has(value)) continue;
    const name = typeof row.name === 'string' ? row.name.trim().slice(0, 96) : '';
    models.set(value, { value, label: name || value });
  }
  if (!models.size) throw new Error('ElevenLabs 没有返回可用于语音合成的模型。');
  return Array.from(models.values());
}

/** 只查询候选，不切换当前模型。部分地区匿名查询会返回 404 workspace_not_found。 */
export async function fetchElevenLabsModels(apiKey = '', signal?: AbortSignal): Promise<ModelOption[]> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const checkActive = () => {
    if (signal?.aborted) throw new DOMException('已取消模型查询', 'AbortError');
    if (controller.signal.aborted) throw new Error('查询 ElevenLabs 模型超时，请稍后重试。');
  };
  checkActive();
  signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, 12_000);

  async function request(key?: string) {
    try {
      const response = await fetch(MODELS_URL, {
        method: 'GET', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
        cache: 'no-store', signal: controller.signal,
        headers: key ? { 'xi-api-key': key } : {},
      });
      const data = await response.json().catch(() => null);
      return { response, data };
    } catch {
      checkActive();
      throw new Error('暂时无法连接 ElevenLabs，请检查网络后重试。');
    }
  }

  try {
    let result = await request();
    checkActive();
    const needsKey = ({ response, data }: typeof result) => response.status === 401 || response.status === 403
      || (response.status === 404 && data?.detail?.status === 'workspace_not_found');
    if (needsKey(result)) {
      const key = normalizeApiKey(apiKey);
      if (!key) throw new Error('查询模型需要 ElevenLabs API Key，请先填写。');
      result = await request(key);
      checkActive();
      if (needsKey(result)) throw new Error('ElevenLabs 无法读取模型列表，请检查 API Key 和工作区权限。');
    }
    if (!result.response.ok) throw new Error(`查询 ElevenLabs 模型失败（HTTP ${result.response.status}）。`);
    return speechModelOptions(result.data);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}
