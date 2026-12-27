import type { APIConfig, CharacterProfile, DialogueApiConfig, GroupProfile, UserProfile } from '../../types';
import { dialogueMaxTokens, resolveDialogueApi } from '../characterApi';
import { ContextBuilder, type ContextMessage } from '../context';
import { llmApiType, normalizeLlmBaseUrl } from '../llmEndpoint';
import { injectMemoryPalace } from '../memoryPalace/pipeline';
import { extractContent, safeFetchJson } from '../safeApi';
import { withReasoningEffort } from '../reasoningEffort';
import { resolveCharacterUser } from '../userPersona';
import { resolveVisionApiEndpoint } from '../visionApi';
import { buildGroupTopicContext } from './topicBoxes';

type GameContext = {
    group: GroupProfile;
    characters: CharacterProfile[];
    user: UserProfile;
    apiConfig: APIConfig;
};

function checkCancelled(signal: AbortSignal) {
    if (signal.aborted) throw signal.reason ?? new DOMException('已退出游戏', 'AbortError');
}

async function complete(
    api: DialogueApiConfig, member: CharacterProfile, purpose: string,
    messages: ContextMessage[], maxTokens: number, signal: AbortSignal,
): Promise<string> {
    checkCancelled(signal);
    const base = normalizeLlmBaseUrl(api.baseUrl, llmApiType(api));
    const meta = {
        appId: 'groupchat', appName: '群聊', charId: member.id, charName: member.name, purpose,
        slotStream: api.stream ?? false,
    };
    const data = await safeFetchJson(`${base}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${api.apiKey || 'sk-none'}` },
        body: JSON.stringify(withReasoningEffort({
            model: api.model, messages, temperature: api.temperature ?? 0.85,
            max_tokens: maxTokens, stream: api.stream ?? false,
        }, api)),
        signal,
        __sullyShownInPlace: true, // 失败写在牌桌上
    }, 0, 90_000, meta);
    checkCancelled(signal);
    const reply = extractContent(data);
    if (!reply) throw new Error('模型未返回游戏答案');
    return reply;
}

export function createGroupGameModel({ group, characters, user, apiConfig }: GameContext) {
    function getMember(id: string) {
        const member = group.members.includes(id) && characters.find(char => char.id === id);
        if (!member) throw new Error('该角色不在当前群聊中');
        return member;
    }

    return {
        get canGuessDrawing() { return Boolean(resolveVisionApiEndpoint(apiConfig.visionApi)); },

        async ask(memberId: string, instruction: string, signal: AbortSignal): Promise<string> {
            checkCancelled(signal);
            const member = getMember(memberId);
            const api = resolveDialogueApi(apiConfig, member);
            if (!api.baseUrl.trim() || !api.model.trim()) throw new Error('请配置该角色或设置中的对话 API');
            const char = { ...member, memoryPalaceInjection: '', roomPlatesInjection: '' };
            const player = resolveCharacterUser(user, char);
            // 牌面和画师的题词只交给本回合角色。召回只用公开场景，避免把底牌发到向量服务。
            const scene = `与${player.name}在群聊「${group.name}」一起玩游戏`;
            await injectMemoryPalace(char, [], scene, player.name);
            checkCancelled(signal);
            const messages = await ContextBuilder.buildCharacterRequest({
                char, user: player, scene: 'group.groupChat',
                instructions: `你正在${scene}。只完成自己的回合，遵守本轮的游戏规则和输出格式。${buildGroupTopicContext(group)}`,
            }, [{ role: 'user', content: instruction }]);
            return complete(api, member, '群聊小游戏', messages, dialogueMaxTokens(api), signal);
        },

        async guessDrawing(memberId: string, png: string, signal: AbortSignal): Promise<string> {
            checkCancelled(signal);
            const member = getMember(memberId);
            const api = resolveVisionApiEndpoint(apiConfig.visionApi);
            if (!api) throw new Error('角色猜图需先在设置中配置并开启独立识图 API');
            if (!/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(png)) {
                throw new Error('未能读取画布的 PNG 图片');
            }
            return complete(api, member, '群聊小游戏猜图', [{
                role: 'user',
                content: [
                    { type: 'text', text: '你在玩你画我猜。只根据这幅画，猜一个最可能的中文词语。只输出一个猜词，不加说明。' },
                    { type: 'image_url', image_url: { url: png } },
                ],
            }], dialogueMaxTokens(api), signal);
        },
    };
}
