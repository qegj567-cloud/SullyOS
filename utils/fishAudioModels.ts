import { migrateFishModel, normalizeApiModel } from './apiConfigNormalize';
import { fetchSpeechModelCatalog, readCatalogField, readSpeechModelEnum } from './speechModelCatalog';

export const FISH_AUDIO_MODEL_IDS = ['s3-pro-free', 's3-pro', 's2.1-pro', 's2-pro', 'drama-3', 's1'] as const;

/** 只做格式清理。鱼声会把拼错的模型按付费版合成，使用前还要核对目录。 */
export function normalizeFishAudioModelId(raw: string): string {
  if (typeof raw !== 'string') return '';
  const id = normalizeApiModel(raw).toLowerCase();
  if (id.length > 64 || !/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/.test(id) || /^[a-f0-9]{32}$/.test(id)) return '';
  return migrateFishModel(id) || '';
}

export function isFishAudioCatalogModel(raw: string, ids: readonly string[] = FISH_AUDIO_MODEL_IDS): boolean {
  const id = normalizeFishAudioModelId(raw);
  return !!id && ids.includes(id);
}

// GET /model 枚举的是音色（reference_id）。合成引擎只读 /v1/tts 的 model 请求头。
export function parseFishAudioModels(document: unknown): string[] {
  const parameters = readCatalogField(document, 'paths', '/v1/tts', 'post', 'parameters');
  const headers = Array.isArray(parameters) ? parameters.filter(p =>
    readCatalogField(p, 'in') === 'header' && readCatalogField(p, 'name') === 'model',
  ) : [];
  const schema = headers.length === 1 && readCatalogField(headers[0], 'deprecated') !== true
    ? readCatalogField(headers[0], 'schema') : undefined;
  // 旧 s2.1-pro-free 仍可能出现在文档中。只列出原样可用的 ID，不从别名推导新型号。
  return readSpeechModelEnum('鱼声', schema, id => normalizeFishAudioModelId(id) === id);
}

// 仅在本页共享成功取得的快照。避免先发出的慢请求覆盖更新的目录。
let refreshSequence = 0;
let latest: { sequence: number; ids: readonly string[] } | undefined;

export function getRefreshedFishAudioModels(): readonly string[] | undefined {
  return latest?.ids;
}

export async function fetchFishAudioModels(signal?: AbortSignal): Promise<string[]> {
  const sequence = ++refreshSequence;
  const ids = await fetchSpeechModelCatalog('fishAudio', parseFishAudioModels, signal);
  if (signal?.aborted) throw new DOMException('已取消刷新鱼声模型', 'AbortError');
  if (!latest || sequence > latest.sequence) latest = { sequence, ids: Object.freeze([...ids]) };
  return ids;
}
