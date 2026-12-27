import type { ApiPreset, Message, VisionApiConfig } from '../types';
import { DB } from './db';
import { getApiCallAmbientContext, type ApiCallMeta } from './apiCallLog';
import { extractContent, safeFetchJson, type SafeFetchInit } from './safeApi';
import { createOutputLimitError, isEmptyCompletionAtOutputLimit, MIN_FIXED_OUTPUT_TOKENS } from './outputLimit';
import { resolveEffectiveSlot, slotFromPreset } from './apiSlots';
import { isBlobRef } from './blobRef';
import { throwIfAborted } from './abortSignal';
import { isStillBusy } from './requestFailure';
import { withReasoningEffort } from './reasoningEffort';

export const VISION_DESCRIPTION_METADATA_KEY = 'visionDescription';

/** 设置页测试识图能力时发送的 48×48 白底紫色圆点 PNG。 */
export const VISION_API_TEST_IMAGE_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAADKSURBVGhD7Y+5DQMxDASvLtfmll2DDQYHHDYwfxGCdoBJFGg513dzLnzYDQZMw4BpGDANA568Xx+zVZQE4HEes6QC8JiMUcIBeECFEUIBOFypF3cADnbowRWAQ51aOScAB1Zo4YwA/HilGgzoVoMB3WqoAfjhajXUAAE/XakGA7rVYEC3GqYAAT9eoYVzAgQc6NTKWQECDnXowR0g4GClXkIBAg5XGCEcIOABGaOkAm7wGI9ZSgJu8Lh/VlEaMAEDpmHANAyYZvuAH2hIrK7auxVfAAAAAElFTkSuQmCC';

const VISION_PROMPT = `请准确、具体地描述图片中实际可见的内容，供另一个无法看图的对话模型理解。
请覆盖主体、动作、场景、重要物品、画面中的文字或界面信息；不要猜测画面外的信息，不要寒暄，只输出描述正文。`;

/**
 * 这个值还能拿去识图吗。三种形态都算数：内嵌的 data URL、网络地址，以及本机存的
 * 图片令牌（`blobref:`，二进制在 blob_assets 里，见 utils/blobRef.ts）——令牌发出去
 * 之前会由网络出口统一还原成 data URL（utils/apiBlobRefs.ts），这里只负责别把它
 * 误判成「图没了」。
 *
 * 判漏的后果是静默的：图明明在，识图这步却直接跳过或报「图片数据不可用」，
 * 界面上一点征兆都没有。
 */
const canDescribeImage = (value: unknown): value is string =>
  typeof value === 'string' && (/^(data:image\/|https?:\/\/)/i.test(value) || isBlobRef(value));

const inFlightDescriptions = new Map<string, Promise<string>>();

/** 把一份通用模型预设绑定到独立识图配置（保留 presetId 引用，随预设更新自动联动，不携带与识图无关的采样温度）。 */
export const visionApiConfigFromPreset = (preset: ApiPreset, enabled = true): VisionApiConfig => {
  const slot = slotFromPreset(preset);
  return {
    enabled,
    ...(slot.apiType ? { apiType: slot.apiType } : {}),
    baseUrl: slot.baseUrl,
    apiKey: slot.apiKey,
    model: slot.model,
    reasoningEffort: slot.reasoningEffort,
    presetId: slot.presetId,
    presetFp: slot.presetFp,
  };
};

const isLocalVisionEndpoint = (url: string): boolean => {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return (
      h === 'localhost' ||
      h === '127.0.0.1' ||
      h === '[::1]' ||
      h === '0.0.0.0' ||
      h.endsWith('.local') ||
      /^192\.168\./.test(h) ||
      /^10\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h)
    );
  } catch {
    return false;
  }
};

export const resolveVisionApiEndpoint = (config?: VisionApiConfig | null) => {
  if (!config || config.enabled !== true) return null;
  const resolved = resolveEffectiveSlot(config);
  if (!resolved || !resolved.baseUrl.trim() || !resolved.model.trim()) return null;
  if (!resolved.apiKey.trim() && !isLocalVisionEndpoint(resolved.baseUrl)) return null;
  return resolved;
};

export const isVisionApiReady = (config?: VisionApiConfig | null): config is VisionApiConfig =>
  Boolean(resolveVisionApiEndpoint(config));

export const readVisionDescription = (message: Message): string => {
  const value = message.metadata?.[VISION_DESCRIPTION_METADATA_KEY];
  return typeof value === 'string' ? value.trim() : '';
};

const cleanDescription = (value: string): string => value
  .replace(/^\s*\[?图片\s*[：:]\s*/i, '')
  .replace(/\]\s*$/i, '')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, 4000);

/**
 * 调用 OpenAI 兼容视觉端点，把一张图片变成可交给纯文本模型的描述。
 * options.prompt 换掉默认的「描述这张图」，回答原样返回（只去掉首尾空白）；带 options 的调用不和别处共用同一张图的进行中请求，
 * 各自的中止信号只管自己。自定义 App 的识图走这条（utils/customApps/hostData.ts）。
 */
export async function describeImageWithVisionApi(
  imageUrl: string,
  config: VisionApiConfig,
  meta?: ApiCallMeta,
  options?: { prompt?: string; signal?: AbortSignal },
): Promise<string> {
  const endpoint = resolveVisionApiEndpoint(config);
  if (!endpoint) {
    throw new Error('识图 API 已开启，但 API 地址或模型尚未填写完整');
  }
  if (!canDescribeImage(imageUrl)) {
    throw new Error('图片数据不可用，无法调用识图 API');
  }

  const existing = options ? undefined : inFlightDescriptions.get(imageUrl);
  if (existing) return existing;

  const ambient = getApiCallAmbientContext();
  const callMeta: ApiCallMeta = meta
    ? { ...meta, purpose: meta.purpose || '识图' }
    : {
      ...ambient,
      appName: ambient.appName || '消息',
      purpose: '识图',
    };

  const request = (async () => {
    const baseUrl = endpoint.baseUrl.trim().replace(/\/+$/, '');
    const data = await safeFetchJson(`${baseUrl}/chat/completions`, {
      method: 'POST',
      ...(options?.signal ? { signal: options.signal } : {}),
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${endpoint.apiKey.trim() || 'sk-none'}`,
      },
      body: JSON.stringify(withReasoningEffort({
        model: endpoint.model.trim(),
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: options?.prompt ?? VISION_PROMPT },
            { type: 'image_url', image_url: { url: imageUrl } },
          ],
        }],
        temperature: 0,
        max_tokens: MIN_FIXED_OUTPUT_TOKENS,
        stream: endpoint.stream ?? false,
      }, endpoint)),
      __sullyMeta: { ...callMeta, slotStream: endpoint.stream ?? false },
      // 识图的上限是写死的，设置里调不了：自己报，用短版文案
      __sullyAllowEmptyOutput: true,
      ...(callMeta.purpose === '测试连接' ? { __sullyAutoRetries: 0 } : {}),
      // 表情识图失败会按名称发送，不影响这一轮：照记日志，不亮「查看报错」
      ...(callMeta.purpose === '表情识图' ? { __sullyShownInPlace: true } : {}),
    } as SafeFetchInit, 0, 60_000, callMeta);
    if (isEmptyCompletionAtOutputLimit(data)) throw createOutputLimitError({ maxTokens: MIN_FIXED_OUTPUT_TOKENS, fixed: true });

    const description = options?.prompt ? extractContent(data).trim() : cleanDescription(extractContent(data));
    if (!description) throw new Error('识图 API 未返回图片描述');
    return description;
  })();
  if (options) return request;

  inFlightDescriptions.set(imageUrl, request);
  try {
    return await request;
  } finally {
    inFlightDescriptions.delete(imageUrl);
  }
}

// 描述写回只是缓存：没存上本轮照样用，下一轮再识别一次，不能让整轮聊天失败。
const cacheWriteFailed = (error: unknown) => console.warn('[vision] 识图描述写回失败，下一轮会重新识别', error);

/**
 * 为聊天历史里的图片补齐识图描述。
 *
 * 描述写回消息 metadata，因此同一条图片消息后续聊天、重 roll、主动消息都只识别一次；
 * 同一批里内容完全相同的图片也会复用第一次结果。
 */
export async function materializeVisionDescriptions(
  messages: Message[],
  config?: VisionApiConfig | null,
  meta?: ApiCallMeta,
  stickerVision = false,
  signal?: AbortSignal,
): Promise<Message[]> {
  if (config?.enabled !== true) return messages;
  if (!isVisionApiReady(config)) {
    if (messages.every(m => m.type !== 'image' && m.type !== 'friend_feed_share_card')) return messages;
    throw new Error('识图 API 已开启，但 URL、Key 或 Model 尚未填写完整');
  }

  const descriptionByImage = new Map<string, string>();
  const prepared: Message[] = [];
  // 服务商一直忙时，后面每一张都要再白试几次：有一张重试用尽仍是忙，本轮就不再识图，留到下一轮
  let busy: unknown;
  const describe = async (imageUrl: string, describeMeta = meta): Promise<string> => {
    throwIfAborted(signal);
    if (busy) throw busy;
    try {
      return await describeImageWithVisionApi(imageUrl, config, describeMeta, signal && { signal });
    } catch (error) {
      throwIfAborted(signal);
      if (isStillBusy(error)) busy = error;
      throw error;
    }
  };

  for (const message of messages) {
    if (stickerVision && message.type === 'emoji' && message.role === 'user' && canDescribeImage(message.content) && !readVisionDescription(message)) {
      try {
        const description = descriptionByImage.get(message.content) || await describe(message.content, { ...meta, purpose: '表情识图' });
        descriptionByImage.set(message.content, description);
        await DB.updateMessageMetadata(message.id, prev => ({ ...prev, visionDescription: description }));
        prepared.push({ ...message, metadata: { ...message.metadata, visionDescription: description } });
      } catch (error) {
        throwIfAborted(signal);
        if (error !== busy) console.warn('[vision] 表情识图失败，本轮按名称发送', error);
        prepared.push(message);
      }
      continue;
    }
    if(message.type==='friend_feed_share_card') {
      const share=message.metadata?.friendFeedShare;
      if(!share?.imagesEnabled || !Array.isArray(share.imageRefs) || readVisionDescription(message)) {prepared.push(message);continue;}
      const refs=share.imageRefs.filter((r:unknown)=>typeof r==='string'&&(isBlobRef(r)||r.startsWith('data:image/'))).slice(0,18);
      const descriptions:string[]=[];
      for(const [index,ref] of refs.entries()){
        const description=descriptionByImage.get(ref)||await describe(ref);
        descriptionByImage.set(ref,description);descriptions.push(`配图 ${index+1}：${description}`);
      }
      if(!descriptions.length){prepared.push(message);continue;}
      const metadata={...message.metadata,visionDescription:descriptions.join('\n'),visionRecognizedAt:Date.now(),visionModel:config.model.trim()};
      await DB.updateMessageMetadata(message.id,prev=>({...prev,...metadata})).catch(cacheWriteFailed);prepared.push({...message,metadata});continue;
    }
    if (message.type !== 'image') {
      prepared.push(message);
      continue;
    }

    const cached = readVisionDescription(message);
    if (cached) {
      descriptionByImage.set(message.content, cached);
      prepared.push(message);
      continue;
    }

    const imageUrl = typeof message.content === 'string' ? message.content : '';
    // 纯文字备份会保留 image 消息但移除原图数据；这种历史沿用“图片已不可用”占位，
    // 不能因为新开了识图 API 就让整轮聊天失败。
    if (!canDescribeImage(imageUrl)) {
      prepared.push(message);
      continue;
    }
    const description = descriptionByImage.get(imageUrl)
      || await describe(imageUrl);
    descriptionByImage.set(imageUrl, description);

    const metadata = {
      ...(message.metadata || {}),
      [VISION_DESCRIPTION_METADATA_KEY]: description,
      visionRecognizedAt: Date.now(),
      visionModel: config.model.trim(),
    };
    // 先写回 DB 再调用主模型：下一轮与刷新页面后都会直接命中，不重复扣识图额度。
    await DB.updateMessageMetadata(message.id, prev => ({ ...(prev || {}), ...metadata })).catch(cacheWriteFailed);
    prepared.push({ ...message, metadata });
  }

  return prepared;
}
