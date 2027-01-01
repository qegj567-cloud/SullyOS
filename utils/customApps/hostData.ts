// 自定义 App 的数据层：宿主替 App 读角色、用户、私聊、记忆、世界书、纪念日，替它发模型、识图和语音合成请求。
// 授权由 hostApi.ts 判，这里只负责「拿到授权范围内的数据、拼提示词时不超出授权」。
// 设计见 docs/custom-apps.md「开放接口」「调模型」。

import type { APIConfig, ApiPreset, CharacterProfile, Message, UserProfile } from '../../types';
import { resolveRefToDataUrl } from '../blobRef';
import { DB } from '../db';
import { dialogueMaxTokens, resolveDialogueApi } from '../characterApi';
import { isRunnableLlmApi } from '../apiSlots';
import { loadCharacterContextMessages } from '../chatContextRange';
import { isChatPreviewMessage } from '../chatMessageVisibility';
import { ContextBuilder } from '../context';
import { normalizeLlmBaseUrl } from '../llmEndpoint';
import { MemoryNodeDB } from '../memoryPalace/db';
import { injectMemoryPalace } from '../memoryPalace/pipeline';
import { normalizeMessageContent } from '../messageFormat';
import { formatUserImpression, normalizeUserImpression } from '../impression';
import { isOutputLimitError } from '../outputLimit';
import { extractContent, safeFetchJson } from '../safeApi';
import { splitInlineThinking } from '../assistantThinking';
import { resolveCharTimeZone } from '../timezone';
import { canSynthesizeSpeech, cleanTextForTtsProvider, synthesizeSpeech } from '../ttsRouter';
import { describeImageWithVisionApi, isVisionApiReady } from '../visionApi';
import type { WorldbookSceneId } from '../worldbookScenes';
import type { CustomAppHostData, CustomAppModelRequest, CustomAppWriteConfirm } from './hostApi';
import { HostApiError, ModelOutputTruncatedError } from './protocol';
import type { CustomAppChatMessage, InstalledCustomApp } from './types';
import { buildWriteJudgeMessages, WRITE_JUDGE_PURPOSE } from './writeJudge';
import { WRITE_TARGET_RULES } from './writeTargets';
import { checkCustomAppWrite, executeCustomAppWrite, listOwnWorldbookEntries } from './writes';

export interface CustomAppHostState {
  characters: CharacterProfile[];
  userProfile: UserProfile;
  apiConfig: APIConfig;
  apiPresets: ApiPreset[];
}

/** 没拿到 user.profile 时代替真实用户：名字、头像、人设一律不带。 */
const PLACEHOLDER_USER_NAME = '用户';
const PLACEHOLDER_USER: UserProfile = { name: PLACEHOLDER_USER_NAME, avatar: '', bio: '' };

/** 和渲染器 img src 的规则对齐（utils/customApps/renderer.ts SAFE_IMAGE_SRC），但不收 blob:，那是本页的临时地址。 */
const SAFE_AVATAR = /^data:image\/(png|jpeg|gif|webp|avif)[;,]/;
const MEDIA_VALUE = /^\s*(blobref:|data:|blob:)/i;
const EMBEDDED_MEDIA = /(?:blobref:|blob:)\S+|data:[\w.+-]+\/[\w.+-]+[;,]\S*/gi;
const RECALL_MAX_ITEMS = 20;
/** 所有自定义 App 共用的世界书场景：以角色身份生成和 worldbook.list 用同一个。 */
const WORLDBOOK_SCENE: WorldbookSceneId = 'apps.customApps';

/** 思考标签的名字，和 utils/assistantThinking.ts 的 splitInlineThinking 认的同一组。 */
const THINKING_TAG_NAMES = ['think', 'thinking', 'thought'];
/** 末尾一截没写完的标签：`<`、`<thi`、`<think a="1"`。 */
const UNFINISHED_TAG = /<([a-z]*)(\s[^<>]*)?$/i;

/**
 * 流式正文里现在可以交给 App 的部分。和最终正文（extractContent）同一套分流：去掉明确的思考标签块；
 * 末尾可能是思考标签开头的那一截、首尾空白先扣着，等后文到了再定。这样已经给出去的总是最终正文的前缀。
 */
export function visibleStreamText(fullText: string): string {
  let content = splitInlineThinking(fullText).content;
  const tail = UNFINISHED_TAG.exec(content);
  if (tail) {
    const name = tail[1].toLowerCase();
    const maybeThinking = tail[2] === undefined ? THINKING_TAG_NAMES.some((tag) => tag.startsWith(name)) : THINKING_TAG_NAMES.includes(name);
    if (maybeThinking) content = content.slice(0, tail.index);
  }
  return content.trim();
}

/** 日度记忆的日期规整成 YYYY-MM-DD；旧数据里有「2025/1/3」「2025年1月3日」这类写法，认不出的原样给。 */
const dailyMemoryDate = (raw: string): string => {
  const match = /^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})/.exec(raw);
  return match ? `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}` : raw;
};

/** 一条私聊转成给 App 的文字：非文字换占位，切掉双语译文，绝不带出图片令牌和内嵌数据。 */
function chatMessageText(message: Message, charName: string): string {
  // chat.read 不等于 user.profile：转账、戳一戳这类事件文字里的用户名用占位。
  // 跑团、笔友会、交换日记这几种卡片把当时的用户名存在 metadata 里，转文字时优先用存下来的那个，所以先换掉。
  let scrubbed = message;
  if (message.metadata) {
    try {
      const metadata = JSON.parse(JSON.stringify(message.metadata), (key, value) => (key === 'userName' ? PLACEHOLDER_USER_NAME : value));
      scrubbed = { ...message, metadata };
    } catch {
      return '[消息]';
    }
  }
  const text = normalizeMessageContent(scrubbed, charName, PLACEHOLDER_USER_NAME).split('%%BILINGUAL%%')[0].trim();
  if (MEDIA_VALUE.test(text)) return '[图片]';
  return text.replace(EMBEDDED_MEDIA, '[图片]') || '[消息]';
}

/** 写入确认框上的「让 AI 判断」。和 App 的调模型分开：不经 hostApi 的次数和确认，App 也调不到它。 */
export interface CustomAppWriteJudgeData {
  /** 失败、被中止或空回复都抛错；返回的文字原样显示。 */
  judgeWrite(request: CustomAppWriteConfirm, signal: AbortSignal): Promise<string>;
}

/**
 * app 的名字来自不可信的包，只用来写调用记录；来源决定「让 AI 判断」的说明里提不提「没有经过审核」。
 * getState 每次调用时现取，拿到的是当下的角色和 API 配置。
 */
export function createCustomAppHostData(app: { id: string; name: string; source: InstalledCustomApp['source'] }, getState: () => CustomAppHostState): CustomAppHostData & CustomAppWriteJudgeData {
  const findCharacter = (id: string) => getState().characters.find((char) => char.id === id);
  const requireCharacter = (id: string) => {
    const char = findCharacter(id);
    if (!char) throw new HostApiError('character_not_granted');
    return char;
  };
  const dialogueApi = (char: CharacterProfile | undefined) => {
    const { apiConfig, apiPresets } = getState();
    return resolveDialogueApi(apiConfig, char, undefined, apiPresets);
  };

  /**
   * 发一次请求。不带 tools：App 的请求不挂 MCP 工具和联网搜索。失败、空回复一律 model_failed，不外漏原文；
   * 只有「达到输出上限、没写出正文」单独报 output_limit（公共层认出来后抛的带标记错误，见 utils/outputLimit.ts）。
   * maxTokens 为 undefined 时请求体里没有 max_tokens，由接口用自己的默认值。
   *
   * 带 onText 时按流式要正文片段：用户这套接口开了流式才发 stream: true，和私聊、群聊跟着接口的流式开关走是同一个判断；
   * 没开就照常整段要，结束时一次给完。流式中途出错和非流式一样报错，不换个方式自动重发：付费请求可能已经在上游跑了。
   * 返回的完整正文两种方式都是 extractContent 取的同一份，片段拼起来等于它。
   */
  const complete = async (
    api: APIConfig,
    messages: unknown[],
    maxTokens: number | undefined,
    signal: AbortSignal,
    meta: { charId?: string; charName?: string; purpose: string },
    onText?: (delta: string) => void,
  ): Promise<string> => {
    const stream = !!onText && api.stream === true;
    let sent = '';
    const forward = (visible: string) => {
      if (!onText || visible.length <= sent.length || !visible.startsWith(sent)) return;
      const delta = visible.slice(sent.length);
      sent = visible;
      onText(delta);
    };
    let text = '';
    try {
      const data = await safeFetchJson(normalizeLlmBaseUrl(api.baseUrl, api.apiType) + '/chat/completions', {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (api.apiKey || 'sk-none') },
        body: JSON.stringify({
          model: api.model, messages, temperature: api.temperature, max_tokens: maxTokens, stream,
          ...(stream ? { stream_options: { include_usage: true } } : {}),
        }),
      }, 0, 0, {
        appId: 'custom-app',
        // 名字来自包，带上后缀：叫「记忆宫殿」「聊天」的包在调用记录里不会被当成内置 App
        appName: `${app.name}（自定义 App）`,
        ...meta,
      // 只转正文：接口字段里的思考走 onReasoningDelta，这里不接；正文里的思考标签由 visibleStreamText 去掉
      }, stream ? { onDelta: (_delta, fullText) => forward(visibleStreamText(fullText)) } : undefined);
      text = extractContent(data);
    } catch (error) {
      throw isOutputLimitError(error) ? new ModelOutputTruncatedError({ cause: error }) : new HostApiError('model_failed', { cause: error });
    }
    if (!text) throw new HostApiError('model_failed', { cause: new Error('模型未返回内容。请重试。') });
    // 扣着没给的尾巴（以及没开流式时的整段）在返回之前补上
    forward(text);
    return text;
  };

  /** 以角色身份生成的请求。传给 ContextBuilder 的是剥过字段的副本，没授权的数据压根不进提示词。 */
  const buildCharacterMessages = async (char: CharacterProfile, request: CustomAppModelRequest) => {
    const { includeUserProfile, includeMemory } = request;
    const copy: CharacterProfile = { ...char, memoryPalaceInjection: '', roomPlatesInjection: '' };
    if (!includeUserProfile) {
      copy.userPersona = undefined;
      // 家园的补充设定是用户自己写的自由文字，可能带着他自己的事；家园的类型和宠物名字照留。
      if (copy.homeDefinition) copy.homeDefinition = { ...copy.homeDefinition, notes: '' };
    }
    if (!includeMemory) {
      Object.assign(copy, { memoryPalaceEnabled: false, memories: [], refinedMemories: {}, activeMemoryMonths: [], selfInsights: [] });
    }
    // 印象是角色眼里的用户画像、也是记忆整理的产物；日程由带用户和记忆的上下文生成。两项授权都有才带。
    if (!includeUserProfile || !includeMemory) {
      copy.impression = undefined;
      copy.scheduleFeatureEnabled = false;
    }
    const user = includeUserProfile ? getState().userProfile : PLACEHOLDER_USER;
    if (includeMemory) {
      const query = [...request.messages].reverse().find((message) => message.role === 'user')?.content ?? '';
      // direct：不跑交互分析、不落任何状态；收回执的回调传了，召回回执也不写本机
      await injectMemoryPalace(copy, [], query, user.name, { entryPoint: 'direct', onRecallReceipt: () => {} });
    }
    return ContextBuilder.buildCharacterRequest({
      scene: WORLDBOOK_SCENE,
      char: copy,
      user,
      instructions: request.system || undefined,
      // 节日提醒会带出用户所在地区
      timeOptions: includeUserProfile ? undefined : { skipUserHoliday: true },
    }, request.messages);
  };

  return {
    async character(id) {
      const char = findCharacter(id);
      if (!char) return null;
      let avatar = '';
      try {
        avatar = char.avatar ? await resolveRefToDataUrl(char.avatar) : '';
      } catch {
        avatar = '';
      }
      return {
        id: char.id, name: char.name, avatar: SAFE_AVATAR.test(avatar) ? avatar : '', persona: char.systemPrompt || '',
        timeZone: resolveCharTimeZone(char) ?? null,
      };
    },

    async userProfile() {
      const { name, bio } = getState().userProfile;
      return { name: name || '', persona: bio || '' };
    },

    async recentChat(characterId, limit) {
      const char = requireCharacter(characterId);
      const messages = (await loadCharacterContextMessages(char)).filter(isChatPreviewMessage).slice(-limit);
      return messages.map((message): CustomAppChatMessage => ({
        role: message.role === 'user' ? 'user' : 'character',
        text: chatMessageText(message, char.name),
        time: message.timestamp,
      }));
    },

    async recallMemory(characterId, query) {
      const char = requireCharacter(characterId);
      // injectMemoryPalace 会改传进去的对象，召回只在副本上跑、不落库
      const copy = { ...char, memoryPalaceInjection: '', roomPlatesInjection: '' };
      let ids: string[] = [];
      const trace = await injectMemoryPalace(copy, [], query, PLACEHOLDER_USER_NAME, {
        entryPoint: 'direct',
        formatterMaxOutputItems: RECALL_MAX_ITEMS,
        onRecallReceipt: (injected) => { ids = injected; },
      });
      if (trace.outcome === 'skipped_palace_disabled' || trace.outcome === 'skipped_embedding_unconfigured') throw new HostApiError('unavailable');
      if (trace.outcome === 'error') throw new HostApiError('internal_error');
      // 回执里是这次实际注入的记忆节点 id（事件盒按摘要节点和活节点展开），置顶便利贴不占上限，这里再截一次
      const nodes = await Promise.all([...new Set(ids)].slice(0, RECALL_MAX_ITEMS).map((id) => MemoryNodeDB.getById(id)));
      return nodes.flatMap((node) => (node?.content ? [node.content] : []));
    },

    async dailyMemories(characterId, from, to) {
      // 和提示词读的是同一份（utils/contextMemories.ts）：日度记忆的日期和正文，关联的记忆宫殿节点编号这类内部字段不给
      return (requireCharacter(characterId).memories || [])
        .map((memory) => ({ date: dailyMemoryDate(memory.date), content: memory.summary }))
        .filter(({ date, content }) => content && (!from || date >= from) && (!to || date <= to))
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    },

    async monthlyMemories(characterId) {
      return Object.entries(requireCharacter(characterId).refinedMemories || {})
        .filter(([, content]) => typeof content === 'string' && content)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([month, content]) => ({ month, content }));
    },

    async impression(characterId) {
      const impression = normalizeUserImpression(requireCharacter(characterId).impression);
      return impression ? formatUserImpression(impression).trim() : null;
    },

    async worldbookEntries(characterId) {
      // 读角色身上的挂载副本，筛法和生成时一致（ContextBuilder.inspectWorldbooks 是同一套判定的只读预览）：
      // 单条停用、整本关闭、这个场景不生效、正文为空、概率为 0 的都不会进提示词，这里也不给。
      // 关键词条目要看 App 发的消息里有没有命中，算「可能看到」照样给；没有关键词又不常驻的永远触发不了，不给。
      const char = requireCharacter(characterId);
      return ContextBuilder.inspectWorldbooks(char, PLACEHOLDER_USER, [], WORLDBOOK_SCENE)
        .filter(({ book, status }) => (status === 'waiting' || status === 'probability' || status === 'readable') && !(book.constant === false && !book.key?.length))
        .map(({ book }) => ({
          book: book.category || '',
          title: book.title,
          keywords: book.key ?? [],
          constant: book.constant ?? !book.key?.length,
          // 原文：{{user}} 这类宏不展开，展开要用用户名字，那属于用户资料的授权
          content: book.content,
        }));
    },

    ownWorldbookEntries: () => listOwnWorldbookEntries(app.id),

    async anniversaries(characterId) {
      requireCharacter(characterId);
      // 约定（appointment、proposedAppointment）是用户自己的安排，不给
      return (await DB.getCharacterAnniversaries(characterId)).map(({ title, date }) => ({ title, date }));
    },

    hasModelApi(characterId) {
      return isRunnableLlmApi(dialogueApi(characterId === undefined ? undefined : findCharacter(characterId)));
    },

    async generate(request) {
      const char = request.characterId === undefined ? undefined : requireCharacter(request.characterId);
      const api = dialogueApi(char);
      if (!isRunnableLlmApi(api)) throw new HostApiError('no_api');
      const messages = char
        ? await buildCharacterMessages(char, request)
        : [...(request.system ? [{ role: 'system', content: request.system }] : []), ...request.messages];
      if (request.signal.aborted) throw new HostApiError('model_failed');
      // 上限跟随这次所用对话 API 的设置（没设是 8000），App 只能要得更少：写死的小上限会被带思考的模型花在思考上，正文被截断
      const limit = dialogueMaxTokens(api);
      return complete(api, messages, Math.min(request.maxTokens ?? limit, limit), request.signal, {
        ...(char ? { charId: char.id, charName: char.name } : {}),
        // 用途由宿主加固定前缀：包里的 label 原样当 purpose，作者能让它被本机生成统计认成别的 App
        purpose: `自定义 App · ${request.purpose.label}`,
      }, request.onText);
    },

    hasVisionApi() {
      return isVisionApiReady(getState().apiConfig.visionApi);
    },

    async describeImage({ purpose, image, prompt, signal }) {
      const config = getState().apiConfig.visionApi;
      if (!isVisionApiReady(config)) throw new HostApiError('no_api');
      try {
        // 用户的识图 API，凭据不出宿主；进调用记录的写法和调模型一样：名字带后缀、用途加固定前缀
        return await describeImageWithVisionApi(image, config, {
          appId: 'custom-app',
          appName: `${app.name}（自定义 App）`,
          purpose: `自定义 App · ${purpose.label}`,
        }, { ...(prompt !== undefined ? { prompt } : {}), signal });
      } catch (error) {
        // 识图的输出上限是写死的，达到上限没写出正文时公共层抛带标记的错误；其余失败一律 model_failed，不外漏原文
        throw isOutputLimitError(error) ? new ModelOutputTruncatedError({ cause: error }) : new HostApiError('model_failed', { cause: error });
      }
    },

    canSpeak(characterId) {
      const char = findCharacter(characterId);
      return !!char && canSynthesizeSpeech(char, getState().apiConfig);
    },

    async synthesizeSpeech({ characterId, text, signal }) {
      const char = requireCharacter(characterId);
      const { apiConfig } = getState();
      if (!canSynthesizeSpeech(char, apiConfig)) throw new HostApiError('unavailable');
      // 和聊天语音条一样按服务商清洗（各家认的语气标签不同），语种用角色私聊的语音设置
      const spoken = cleanTextForTtsProvider(text, apiConfig, char);
      if (!spoken.trim()) throw new HostApiError('invalid_argument');
      try {
        return await synthesizeSpeech(spoken, char, apiConfig, {
          languageBoost: char.chatVoiceLang || undefined,
          groupId: apiConfig.minimaxGroupId || undefined,
          signal,
        });
      } catch (error) {
        // 服务商的报错原文可能带着账号信息，不外漏给 App
        throw new HostApiError('model_failed', { cause: error });
      }
    },

    async judgeWrite(request, signal) {
      // 不以角色身份：请求里只有宿主写死的说明和被检查的内容，不带角色设定、聊天记录、用户资料
      const api = dialogueApi(undefined);
      if (!isRunnableLlmApi(api)) throw new HostApiError('no_api');
      const rule = WRITE_TARGET_RULES[request.purpose.target];
      const characterName = (id: string | undefined) => (id === undefined ? '' : findCharacter(id)?.name ?? '已删除的角色');
      const messages = buildWriteJudgeMessages({
        appName: app.name,
        source: app.source,
        label: request.purpose.label,
        items: request.items.map(({ characterId, text, card }) => ({
          target: rule ? rule.describe(request.purpose, characterName(characterId)) : request.purpose.target,
          text,
          ...(card ? { card } : {}),
        })),
      });
      // 输出上限用用户在对话 API 里设的那个（没设是 8000），不另设更小的：不少接口把思考算进 max_tokens，
      // 带思考的模型会把小上限花光、正文为空。不传也不行：有的中转缺这个参数时默认只给几百。回答长短靠提示词约束
      return complete(api, messages, dialogueMaxTokens(api), signal, { purpose: WRITE_JUDGE_PURPOSE });
    },

    checkWrite: checkCustomAppWrite,

    async write(request) {
      // 角色在挑过之后、写入之前被删掉了
      if (request.characterId !== undefined) requireCharacter(request.characterId);
      return executeCustomAppWrite(app, request);
    },
  };
}
