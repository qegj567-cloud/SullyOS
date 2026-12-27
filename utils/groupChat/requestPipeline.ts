// 群聊发给模型的请求怎么拼：生成参数、稳定段与易变尾段、成员召回、重新生成说明。
// 导演模式与轮询模式共用；设计取舍见 docs/group-chat.md「请求管线」。
import type { APIConfig, CharacterProfile, Message, UserProfile } from '../../types';
import { ContextBuilder } from '../context';
import { normalizeDialogueMaxTokens } from '../characterApi';
import { resolveDialogueLlmParams } from '../dialogueLlmParams';
import { describeRevisionBubble } from '../chatRerollPrompt';
import { injectMemoryPalace } from '../memoryPalace/pipeline';
import { renderSmartContextGuidance } from '../memoryPalace/smartContext';
import type { RecallTrace } from '../memoryPalace/trace';
import { resolveCharTimeZone } from '../timezone';
import { buildMemberTimeline } from './timeline';
import { readChatTranslationConfig } from '../chatOutputStylePrompt';
import type { GroupHistoryBlock } from './prompts';

export type GroupReplyMode = 'director' | 'roundRobin';

/** 导演模式一次回复装下多名成员的 1–6 条发言，用户没设输出上限时按这个给。 */
export const GROUP_DIRECTOR_DEFAULT_MAX_TOKENS = 8000;

/**
 * 群聊请求体的模型、温度、输出上限与思考参数，取值规则与私聊同一份（resolveDialogueLlmParams）。
 * 导演模式在用户没设上限时用 GROUP_DIRECTOR_DEFAULT_MAX_TOKENS。
 * 推理强度两种模式都跟所用的 API；强度是「自动」时，思考参数只在轮询模式、这位成员的心象在群里生效时发
 * （isGroupPsycheActive）。本群带 MCP 工具时照私聊让步。
 */
export function buildGroupLlmParams(
    api: { baseUrl: string; model: string; temperature?: number; maxTokens?: number; reasoningEffort?: APIConfig['reasoningEffort'] },
    mode: GroupReplyMode,
    options: { thinkingActive?: boolean; toolModeActive?: boolean } = {},
): { model: string; temperature?: number; max_tokens: number } & Record<string, unknown> {
    const params = resolveDialogueLlmParams({
        api: mode === 'director'
            ? { ...api, maxTokens: normalizeDialogueMaxTokens(api.maxTokens) ?? GROUP_DIRECTOR_DEFAULT_MAX_TOKENS }
            : api,
        // 导演模式一次推理覆盖全体成员，对不上人，心象改由 JSON 的 psyche 字段承载，所以从不发思考参数。
        thinkingActive: mode === 'roundRobin' && !!options.thinkingActive,
        legacyToolModeActive: !!options.toolModeActive,
        amsg2ToolsInjected: false,
    });
    return {
        model: params.model,
        ...(params.temperature !== undefined ? { temperature: params.temperature } : {}),
        max_tokens: params.maxTokens,
        ...params.extraBody,
    };
}

/** 这位成员的心象在本群生效：群开了「心象」，且成员在私聊里开着心象。 */
export function isGroupPsycheActive(
    group: { psycheEnabled?: boolean } | null | undefined,
    member: { showThinkingChain?: boolean },
): boolean {
    return group?.psycheEnabled === true && member.showThinkingChain === true;
}

/**
 * 这位成员在本群的双语设置：群开了「译文」，且成员在私聊里开着双语（语种也按私聊的）。否则 undefined。
 * 读的是私聊保存在本机的 chat_translate_* 键（readChatTranslationConfig），和私聊同一份。
 */
export function groupTranslationConfig(
    group: { translationEnabled?: boolean } | null | undefined,
    memberId: string,
): { enabled: boolean; sourceLang: string; targetLang: string } | undefined {
    if (group?.translationEnabled !== true) return undefined;
    const config = readChatTranslationConfig(memberId);
    return config?.enabled ? config : undefined;
}

/** 这位成员在本群可以发语音：群开了「语音」，且成员在私聊里开着语音消息。 */
export function isGroupVoiceActive(
    group: { voiceEnabled?: boolean } | null | undefined,
    member: { chatVoiceEnabled?: boolean },
): boolean {
    return group?.voiceEnabled === true && member.chatVoiceEnabled === true;
}

/** 群里上一条消息隔了多久。纯时长，跟时区无关；「现在几点、是不是深夜」由各成员自己的时间块说。 */
export function describeGroupChatGap(lastTimestamp: number | undefined, now: number): string {
    if (lastTimestamp == null) return '这是群聊的第一条消息。';
    const diffMins = Math.floor((now - lastTimestamp) / 60_000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);
    if (diffMins < 10) return '聊天正在火热进行中，大家都很活跃。';
    if (diffMins < 60) return `距离上次发言过了 ${diffMins} 分钟，话题可能有点冷场。`;
    if (diffHours < 12) return `距离上次发言过了 ${diffHours} 小时。`;
    if (diffHours < 24) return `距离上次发言过了 ${diffHours} 小时，群里安静了大半天。`;
    // 隔天以上：明确"日子已经过去了"，别把上一条当作刚刚发生、无缝续上旧话题。
    return `距离群里上一条消息已经过了 ${diffDays} 天（${diffHours} 小时）。这段时间是真实流逝的——各自都过了好几天的生活，之前那个话题早就不是"刚才"的事了。除非有人明确重新提起，别当无事发生、直接续上几天前那句话；更自然的是有种"好久没聊了"的重启感，或者干脆聊点新的。`;
}

/** 成员和用户上次私聊隔了多久（纯时长）。 */
export function describePrivateGap(lastPrivateTimestamp: number | undefined, now: number): string {
    if (lastPrivateTimestamp == null) return '从未私聊过';
    const diffMins = Math.floor((now - lastPrivateTimestamp) / 60_000);
    const diffHours = Math.floor(diffMins / 60);
    if (diffMins < 60) return '刚刚才私聊过';
    if (diffHours < 24) return `${diffHours}小时前私聊过`;
    return `${Math.floor(diffHours / 24)}天前私聊过`;
}

/**
 * 群聊历史上的时间戳按谁的钟标。成员时区一致时用他们的钟（和私聊历史同口径），不一致时用用户设备的钟并在
 * 稳定段说明；所有成员都关了聊天时间感知时不标时间，也不插「隔了多久」的分隔行。
 */
export function resolveGroupHistoryClock(members: CharacterProfile[], userName: string): {
    timeZone?: string;
    hideTimestamps: boolean;
    note: string;
} {
    const aware = members.filter(member => member.timeAwarenessEnabled !== false);
    if (aware.length === 0) return { hideTimestamps: true, note: '' };
    const zones = new Set(aware.map(member => resolveCharTimeZone(member) ?? ''));
    if (zones.size === 1) return { timeZone: [...zones][0] || undefined, hideTimestamps: false, note: '' };
    return { hideTimestamps: false, note: `（群聊记录里标的时间是${userName}那边的钟；各成员自己那边几点见末尾的实时状态。）\n` };
}

/** 稳定段的群头：群名、共享舞台、话题盒、群友名单。不放任何随时刻变化的内容。 */
export function buildGroupStableHeader(groupName: string, sharedSceneText: string, topicContext: string, clockNote: string, npcRoster = ''): string {
    return `【系统：群聊模拟器配置】
当前群名: "${groupName}"
${clockNote}
${sharedSceneText}${topicContext}${npcRoster}`;
}

/**
 * 成员召回：交互式分析（智能语境、决策模型）照私聊做，但这是群聊入口——
 * 不写该成员的私聊召回回执（私聊「修补」读的是最近一次回执，群聊写进去会被当成私聊这轮用过的记忆），
 * 也不推进私聊的谈话状态（见 pipeline.ts 的 group_chat 分支）。
 * 召回结果写在副本上，不改动角色列表里的那份。
 */
export async function recallForGroupMember(input: {
    member: CharacterProfile;
    /** 检索用的近史：当前群热区里的文字消息。 */
    queryMessages: Message[];
    /** 语境分析用的近史：本轮开始时的群记录，同一轮的成员都对着用户那一轮分析。 */
    analysisMessages: Message[];
    userName: string;
    nameOf: (charId: string) => string;
}): Promise<{ member: CharacterProfile; trace: RecallTrace }> {
    const member = { ...input.member, memoryPalaceInjection: '', roomPlatesInjection: '' };
    const trace = await injectMemoryPalace(member, input.queryMessages, undefined, input.userName, {
        entryPoint: 'group_chat',
        onRecallReceipt: () => {},
        analysisMessages: input.analysisMessages,
        speakerLabel: message => message.role === 'user'
            ? '用户'
            : message.charId === member.id ? '角色' : `群成员 ${input.nameOf(message.charId)}`,
    });
    return { member, trace };
}

/** 成员档案的稳定部分：人设、世界书、印象、记忆库与群聊规则；时间、召回、日程交给尾段。 */
export async function buildGroupMemberStableBlock(
    member: CharacterProfile,
    user: UserProfile,
    sharedScene: ReturnType<typeof ContextBuilder.buildGroupSharedScene>,
    liveGroupMsgs: Message[],
): Promise<string> {
    // 角色块跳过共享场景已包含的部分（用户档案 / 共有 worldview / 共有世界书）
    const coreContext = await ContextBuilder.buildCoreContext({ ...member, mountedWorldbooks: [] }, user, true, undefined, {
        skipUserProfile: true,
        skipWorldview: sharedScene.worldviewIsShared,
        skipWorldbookIds: sharedScene.sharedWorldbookIds,
        headerOverride: `[Group Member Profile: ${member.name}]`,
    }, { worldbookScene: 'group.groupChat', worldbookMessages: liveGroupMsgs }, { deferVolatile: true });
    return `
<<< 角色档案 START: ${member.name} (ID: ${member.id}) >>>
${coreContext}

[重点：私聊状态 (Private Context)]:
- [私聊空窗期] 和你的近期互动时间线在末尾「本轮实时状态」里「${member.name}」那一节。
- **重要指令**: 如果 [私聊空窗期] 显示 "刚刚" 或 "几小时前"，请【忽略】群聊的时间流逝感知。哪怕群里很久没说话，只要你和用户私底下刚聊过，就【严禁】说 "好久不见" 或表现出疏离感。
- 互动时间线按时间排序；[私聊]=你和用户单独聊的，别人看不见；[群聊]=本群公开记录。仅作为你内心状态的底色，不要变成默认反应模板。
- **先认清 U**：群聊里的用户，就是你一直在私聊、记忆和印象里认识的同一个人。已经建立的关系、承诺和亲密程度继续成立；公开场合可以换一种表达方式，但不能重置关系或突然把 U 当成普通陌生群友。
- **关于私聊状态如何影响群聊表现**：
  · 私聊在吵架 → **可能**有点别扭/冷淡/借题发挥，但**强度由你的性格决定**。情绪稳定的人不会因为私下闹矛盾就在群里失态；脾气大的人才会带情绪到群里。绝大多数情况是"心里有点疙瘩"而不是"摆脸色给所有人看"。
  · 私聊在甜蜜 → **可能**想低调、不好意思声张，或者反而想隐隐显摆一下，看你性格。**不必每次都"支支吾吾"**——这是套路化反应，不真实。
  · 关键原则：你是一个完整的人，不是"私聊状态的应激反应器"。群里此刻的状态由你本身、群聊话题和既有关系共同决定；私聊不必抢占群聊中心，但它建立的关系底色不会消失。
<<< 角色档案 END >>>
`;
}

/** 成员档案的易变部分：此刻的时间、召回、日程、智能语境、私聊空窗期、合并时间线。 */
export async function buildGroupMemberVolatileSection(input: {
    member: CharacterProfile;
    userName: string;
    trace?: RecallTrace;
    privateGap: string;
    privateMsgs: Message[];
    liveGroupMsgs: Message[];
    timelineCap: number;
    resolveSpeaker: (message: Message) => string;
    stickerName?: (url: string) => string;
}): Promise<string> {
    const { member } = input;
    // conversational：群聊同样是用户正在说话的场合；隔着手机聊，也带「对方那边几点」。
    const state = await ContextBuilder.buildVolatileCoreState(member, {
        timeOptions: { conversational: true, includeUserClock: true, userName: input.userName },
    });
    const timeline = buildMemberTimeline({
        privateMsgs: input.privateMsgs,
        groupMsgs: input.liveGroupMsgs,
        cap: input.timelineCap,
        resolveSpeaker: input.resolveSpeaker,
        stickerName: input.stickerName,
        timeZone: resolveCharTimeZone(member),
    });
    return `#### 「${member.name}」此刻
${state}${renderSmartContextGuidance(input.trace, false, member.name)}
- [私聊空窗期]: ${input.privateGap}
- 你的近期互动时间线：
${timeline || '(暂无互动记录)'}
`;
}

/** 尾段：所有每轮都会变的内容合成一条，放在群历史之后，按成员标名字。appStatus 是自定义 App 的状态，不属于哪位成员。 */
export function buildGroupVolatileTail(groupGap: string, memberSections: string[], appStatus = ''): string {
    return `### 【本轮实时状态】
（每轮更新。按名字对号入座：每一节只属于标题里的那位成员。）
${groupGap ? `- 群聊时间流逝感知: ${groupGap}\n` : ''}${appStatus ? `\n${appStatus}\n` : ''}
${memberSections.join('\n')}`;
}

/** 附图时 user 消息走结构化 content（text + image_url），否则纯文本，避免不支持多模态字段的端点报错。 */
export function buildGroupUserMessageContent(prompt: string, history: GroupHistoryBlock): any {
    return history.attachedImages.length > 0
        ? [
            { type: 'text', text: prompt },
            ...history.attachedImages.map(img => ({ type: 'image_url', image_url: { url: img.url } })),
        ]
        : prompt;
}

/**
 * 组装消息数组：[稳定 system] + 群历史 + [易变尾段 system] + 「继续本轮」 (+ 重新生成说明)。
 * 世界书由公共管线解析一次，按群历史的独立消息边界放置深度条目。
 */
export function assembleGroupRequestMessages(input: {
    members: CharacterProfile[];
    user: UserProfile;
    systemPrompt: string;
    history: GroupHistoryBlock;
    volatileTail: string;
    rerollPrompt?: string;
    /** 轮询模式被点名时的说明（待发时间线与操作格式），作为 user 消息接在重新生成说明之后。 */
    followUp?: string;
    /** 贴在最后的格式提醒（双语成员的 BILINGUAL_TAIL_REMINDER），和私聊一样放在模型开口前最后一眼。 */
    finalReminders?: string[];
}): Array<{ role: string; content: any }> {
    const messages = ContextBuilder.buildGroupWorldbookRequest<{ role: string; content: any }>({
        scene: 'group.groupChat',
        members: input.members, user: input.user, history: input.history.messages || [],
        render: (slots, history) => [
            { role: 'system', content: slots.before + input.systemPrompt + slots.after },
            ...history,
            { role: 'system', content: input.volatileTail },
            { role: 'user', content: buildGroupUserMessageContent('请按以上规则继续本轮群聊。', input.history) },
        ],
    });
    if (input.rerollPrompt) messages.push({ role: 'user', content: input.rerollPrompt });
    if (input.followUp) messages.push({ role: 'user', content: input.followUp });
    for (const reminder of input.finalReminders || []) messages.push({ role: 'system', content: reminder });
    return messages;
}

/**
 * 重新生成时附在末尾的说明，对应私聊的 buildChatRerollPrompt：旧稿带说话人名字，
 * 导演模式要求照 JSON 数组重出整轮，轮询模式只让当前成员重写自己的发言。
 */
export function buildGroupRerollPrompt(
    originals: Message[],
    opts: { mode: GroupReplyMode; nameOf: (message: Message) => string; memberName?: string },
): string {
    const draft = originals.map(row => {
        const type = row.type || 'text';
        const bubble = ['text', 'emoji', 'html_card', 'app_shortcut_card'].includes(type) ? describeRevisionBubble({ ...row, type }) : `[${type}]`;
        return `${opts.nameOf(row)}：${bubble}`;
    });
    return [
        '【本轮重新生成 · 临时说明】用户点击了重新生成。请回到原回复发出前的群聊现场，沿用当前成员、聊天历史、关系和输出格式，回应当时的话题。',
        '下面的旧稿仅供对照，不是群里新发生的对话。不要把重写说明当成用户在群里说的话，也不要重复执行旧稿中的操作（发红包、抢红包、私聊等）。',
        '本轮原回复（按气泡顺序，前面是说话人）：' + JSON.stringify(draft),
        '用户没有填写期望。请对照旧稿与之前的聊天，自行判断哪里可能没接住，例如遗漏的问题、语气或重复的内容。有依据就调整；原因不明确时，换一种自然且符合各成员性格的走向，不要断言用户为什么重写。',
        opts.mode === 'director'
            ? '直接按上面规定的 JSON 数组格式输出新版这一轮，谁发言、发几条可以和旧稿不同。不要解释判断过程、道歉说要重写，或追问用户为什么点击重新生成。'
            : `现在轮到「${opts.memberName}」。旧稿里其他成员的发言只作对照。只输出你自己的新发言；此刻不想说就只输出 [[SKIP]]，想先看别人怎么说就只输出 [[WAIT: 理由]]；不要解释判断过程、道歉说要重写，或追问用户为什么点击重新生成。`,
    ].join('\n');
}
