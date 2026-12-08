// 自定义 App 的数据层：宿主替 App 读角色、用户、私聊、记忆，替它发模型请求。
// 授权由 hostApi.ts 判，这里只负责「拿到授权范围内的数据、拼提示词时不超出授权」。
// 设计见 docs/custom-apps.md「开放接口」「调模型」。

import type { APIConfig, ApiPreset, CharacterProfile, Message, UserProfile } from '../../types';
import { resolveRefToDataUrl } from '../blobRef';
import { resolveDialogueApi } from '../characterApi';
import { isRunnableLlmApi } from '../apiSlots';
import { loadCharacterContextMessages } from '../chatContextRange';
import { isChatPreviewMessage } from '../chatMessageVisibility';
import { ContextBuilder } from '../context';
import { normalizeLlmBaseUrl } from '../llmEndpoint';
import { MemoryNodeDB } from '../memoryPalace/db';
import { injectMemoryPalace } from '../memoryPalace/pipeline';
import { normalizeMessageContent } from '../messageFormat';
import { extractContent, safeFetchJson } from '../safeApi';
import type { CustomAppHostData, CustomAppModelRequest } from './hostApi';
import { HostApiError } from './protocol';
import type { CustomAppChatMessage } from './types';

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

/** app 的名字来自不可信的包，只用来写调用记录。getState 每次调用时现取，拿到的是当下的角色和 API 配置。 */
export function createCustomAppHostData(app: { id: string; name: string }, getState: () => CustomAppHostState): CustomAppHostData {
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
      scene: 'apps.customApps',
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
      return { id: char.id, name: char.name, avatar: SAFE_AVATAR.test(avatar) ? avatar : '', persona: char.systemPrompt || '' };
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
      let text = '';
      try {
        // 不带 tools：App 的请求不挂 MCP 工具和联网搜索
        const data = await safeFetchJson(normalizeLlmBaseUrl(api.baseUrl, api.apiType) + '/chat/completions', {
          method: 'POST',
          signal: request.signal,
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (api.apiKey || 'sk-none') },
          body: JSON.stringify({ model: api.model, messages, temperature: api.temperature, max_tokens: request.maxTokens, stream: false }),
        }, 0, 0, {
          appId: 'custom-app',
          // 名字来自包，带上后缀：叫「记忆宫殿」「聊天」的包在调用记录里不会被当成内置 App
          appName: `${app.name}（自定义 App）`,
          ...(char ? { charId: char.id, charName: char.name } : {}),
          // 用途由宿主加固定前缀：包里的 label 原样当 purpose，作者能让它被本机生成统计认成别的 App
          purpose: `自定义 App · ${request.purpose.label}`,
        });
        text = extractContent(data);
      } catch {
        throw new HostApiError('model_failed');
      }
      if (!text) throw new HostApiError('model_failed');
      return text;
    },
  };
}
