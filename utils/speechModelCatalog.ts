// 仅允许公开的语音合成规范，不接受用户配置的地址、密钥或请求参数。
const catalogs = {
  fishAudio: { name: '鱼声', url: 'https://docs.fish.audio/api-reference/openapi.json' },
  minimaxDomestic: { name: 'MiniMax', url: 'https://platform.minimax.cn/docs/api-reference/speech/t2a/api/openapi.json' },
  minimaxOverseas: { name: 'MiniMax', url: 'https://platform.minimax.io/docs/api-reference/speech/t2a/api/openapi.json' },
} as const;

const TIMEOUT_MS = 15_000;
const cancelled = () => new DOMException('已取消刷新语音模型', 'AbortError');
const invalidCatalog = (name: string) => new Error('未能识别' + name + '官方的语音合成模型列表，请稍后再试。');

/** 只沿指定路径读取，避免误用文档中同名的音色、识别或对话模型字段。 */
export function readCatalogField(document: unknown, ...path: string[]): unknown {
  let value = document;
  for (const key of path) {
    if (typeof value !== 'object' || !value || Array.isArray(value)
      || !Object.prototype.hasOwnProperty.call(value, key)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

export function readSpeechModelEnum(name: string, schema: unknown, valid: (id: string) => boolean): string[] {
  const values = readCatalogField(schema, 'enum');
  if (readCatalogField(schema, 'type') !== 'string' || !Array.isArray(values) || values.length > 128) {
    throw invalidCatalog(name);
  }
  const ids = new Set<string>();
  for (const value of values) {
    if (typeof value === 'string' && value && value.length <= 64 && valid(value)) ids.add(value);
  }
  if (!ids.size) throw invalidCatalog(name);
  return [...ids];
}

export async function fetchSpeechModelCatalog(
  source: keyof typeof catalogs, parse: (document: unknown) => string[], signal?: AbortSignal,
): Promise<string[]> {
  if (!Object.prototype.hasOwnProperty.call(catalogs, source)) throw new Error('模型目录地址无效');
  if (signal?.aborted) throw cancelled();
  const { name, url } = catalogs[source];
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
      cache: 'no-store', signal: controller.signal,
    });
    if (!response.ok) throw new Error('获取' + name + '模型列表失败（HTTP ' + response.status + '）');
    if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') || '')) throw invalidCatalog(name);
    const document: unknown = await response.json();
    if (controller.signal.aborted) throw cancelled();
    return parse(document);
  } catch (error) {
    if (signal?.aborted) throw cancelled();
    if (controller.signal.aborted) throw new Error('获取' + name + '模型列表超时，请稍后再试。');
    if (error instanceof SyntaxError) throw invalidCatalog(name);
    if (error instanceof TypeError) throw new Error('无法连接' + name + '官方模型目录，请检查网络。');
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}
