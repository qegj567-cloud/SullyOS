import { MIN_COLLABORATION_OUTPUT_TOKENS } from './outputLimit';
import { hasCustomPlacement } from './callRolePlacement';
import { hiddenFeatures, supportsHairBase } from './desktopPet/faceVisibility';
import { resolveTimeContractTheme } from './timeContract';
import { isScheduleManual } from './scheduleFeature';
import { getThinkingChainSettings } from './thinkingChainPrompt';
import { loadChatInputPreferences } from './chatInputPreferences';
import { readFloatingSettingsUsage } from './floatingSettings';
import { readBallAppearanceUsage } from './navigationSettingsAnalytics';
import { readSARClubState, sarRoomView } from './vrWorld/sarClub';
import { readStoryTheaterUsage } from './storyTheaterUsage';
import { ANNIVERSARY_SEEN_KEY } from './anniversaryGifts';
import { readFishingMarketState } from './vrWorld/fishingMarket';
/**
 * 使用统计 · 会话级快照的收集层。
 *
 * 这里装的是四条**存量**事件的取数逻辑：数据规模、当前外观、当前角色设置、当前功能启用。
 * 它们的共同点是每次会话只发一次，报的是「我现在是什么样」，不是「我刚点了什么」。
 *
 * 存量和流量的区别别混：「应用了某个预设」是流量，只在有人点那一下才响，
 * 半年前设好之后再没动过的人永远不出现。拿流量表决定砍哪个功能会砍反——
 * 表里全是爱折腾的人，最稳定的长期用户隐形。存量事件补的就是这一块。
 *
 * ── 这个文件为什么单独存在 ──
 *
 * 一是 `utils/analytics.ts` 是跟 worker 共用的零依赖叶子，不能往里塞 MCP / 瑞幸 /
 * 推送这些浏览器侧客户端的 import；二是这些取数逻辑原本铺在 OSContext 的 useEffect
 * 里，混在渲染逻辑中间既没法单测，也没法一眼看全「到底发了什么」。
 * 收集和收敛全放这里，analytics.ts 只管往外发，OSContext 只管递自己手上的 state。
 *
 * ── 边界（改之前先读 docs/analytics.md 的「永远不会收集」一节）──
 *
 * 只出枚举和档位。用户自己填的东西一个字都不出去：主题名、字体、白框 CSS、提示音
 * 直链、API 地址、密钥、token、账号名、服务器名、城市名、数据库 ID 全部不碰。
 * 判断标准是**这个值是不是我在源码里写死的**——命中内置清单就报那个 key，
 * 否则一律收敛成 'custom' / '用了' / '调过'。
 *
 * 模型名也不报，不是漏了：那是用户自己填的自由文本，撞「属性只能是固定枚举」
 * 这条硬约束。想知道大家在用什么模型是真的，但收不了。
 */

import type { ActiveMsg2GlobalConfig, APIConfig, CloudBackupConfig, CharacterProfile, DecisionApiConfig, GroupProfile, UserProfile, OSTheme, RealtimeConfig } from '../types';
import { isDecisionUseEnabled } from './decisionApi';
import { PRESET_THEMES } from '../components/chat/ChatConstants';
import { anyCharToggle, bucketFewCount, presetOrCustom, tweakedOrDefault } from './analytics';
import { readStorageOverview } from './storageStats';
import { BUILTIN_SOUNDS } from './whiteboxSound';
import { DB } from './db';
import { isStandaloneDisplayMode } from './iosStandalone';
import { readBrowserEngineTier } from './browserEngine';
import { loadMcpServers, getMcpUseNativeTools, getMcpAllowCloudDestructive } from './mcpClient';
import { getLuckinToken, isLuckinEnabled } from './luckinMcpClient';
import { getMcdToken, isMcdEnabled } from './mcdMcpClient';
import { getPendingTasks, isAmsg2EnabledForChar } from './amsg2Tasks';
import { ActiveMsgStore, isInstantChatSwitchedOn } from './activeMsgStore';
import { isAmsg2GloballyEnabled } from './amsgGlobalGate';
import { resolveCloudGenFeatureSwitches } from './cloudGen/settings';
import type { CloudGenSwitchKey } from './cloudGen/types';
import { getVRApi } from './vrWorld/vrApi';
import { isBuiltinSullyLive2D } from './builtinSullyLive2D';
import { countAuthoredLive2DMotions } from './live2dMotionMetadata';
import { loadUserLocationConfig } from './userLocationPrivacy';
import { reducedBlurSetting } from './blurPolicy';
import { isUsageReminderEnabled } from './usageReminder';
import { IS_IOS_PACKAGE, packageHas } from './iosPackage';
import { appleHealthUsage } from './appleHealth';
import { autoBackupSnapshotValue, readAutoBackupState } from './autoBackupState';
import { readAppLockSettings } from './appLock';
import { activeLatch } from './latchConnection';
import { loadCallPreferences } from './callPreferences';
import { readDisabledApps } from './disabledApps';
import { describeReasoningEffort } from './reasoningEffort';
import { fishS3DirectionsActive, isFishS3Model, resolveFishModel } from './fishAudioTts';
import { FISH_AUDIO_MODEL_IDS } from './fishAudioModels';
import { ELEVENLABS_MODEL_OPTIONS } from './elevenLabsModels';
import { sparkRetentionSnapshotValue } from './sparkRetention';
import { relaySnapshotValue } from './proxyRelayAnalytics';
import { getInstalledCustomAppsSnapshot } from './customApps/installed';

/** 布尔开关转「开 / 关」，带默认值。 */
const onOff = (v: boolean | undefined, dflt = false) => ((v ?? dflt) ? '开' : '关');

/** Only the saved switch. Never locate, or report a Key, region or provider response. */
function realLocationEnabled(): string {
    try { return onOff(loadUserLocationConfig().enabled); }
    catch { return '读取失败'; }
}

/**
 * 收集数据规模。全部是数出来的计数，没有一项来自内容本身——
 * 聊天条数问 IndexedDB 要 count()（一条消息都不会被读出来），
 * 存储占用是浏览器给的字节数。分档在 trackDataScaleOnce 里做。
 */
export async function collectDataScale(characters: CharacterProfile[]): Promise<{
    characterCount: number;
    memoryCount: number;
    maxMemoryCount: number;
    maxMessageCount: number;
    storageBytes: number | null;
    storageQuotaBytes: number | null;
    persistedStorage: boolean | null;
    standalone: boolean;
    browserEngine: string;
}> {
    const messageCounts = await Promise.all(
        characters.map(c => DB.countMessagesByCharId(c.id).catch(() => 0)),
    );
    const memoryCounts = characters.map(c => c.memories?.length ?? 0);
    // 用量和持久化许可一次取回：两者都出自同一个 StorageManager，分两次问纯属浪费。
    const storage = await readStorageOverview();
    return {
        characterCount: characters.length,
        memoryCount: memoryCounts.reduce((a, b) => a + b, 0),
        maxMemoryCount: Math.max(0, ...memoryCounts),
        maxMessageCount: Math.max(0, ...messageCounts),
        storageBytes: storage.usageBytes,
        storageQuotaBytes: storage.quotaBytes,
        persistedStorage: storage.persisted,
        // 用通用的「装成 PWA 独立窗口」判定，不只认 iOS——配合 umami 自带的
        // 系统字段，查询时就能分出 iOS 全屏、安卓全屏还是桌面装机。
        standalone: isStandaloneDisplayMode(),
        browserEngine: readBrowserEngineTier(),
    };
}

/** 用户从组件库加出来的实例数：实例表里带 `#` 的键（不带 `#` 的是默认实例的设置，不算）。 */
function addedWidgetCount(instances: unknown): number {
    return instances && typeof instances === 'object' ? Object.keys(instances).filter(id => id.includes('#')).length : 0;
}

/**
 * 桌面上有没有被移除的默认组件：音乐看显隐开关，其余看 launcherRemovedWidgets。
 * 方图的开关不算：方图已并入照片组件，迁移后人人都是 false。
 */
function removedDefaultWidget(theme: OSTheme): boolean {
    return theme.launcherMusicVisible === false
        || (Array.isArray(theme.launcherRemovedWidgets) && theme.launcherRemovedWidgets.length > 0);
}

/** 只投影配置是否启用，编号与照片始终留在本机。 */
export function collectContractAppearance(theme: OSTheme, characters: CharacterProfile[] = []): Record<string,string> {
    const cards = Object.entries(theme.launcherWidgetInstances || {});
    const calendars = cards.filter(([id])=>id.split('#')[0] === 'widget:calendar');
    return {
        待办注入: onOff(characters.some(char=>char.lifeRecordEnabled && char.lifeRecordTodoEnabled !== false)),
        置顶封面: onOff(Object.values(theme.timeContractPinnedCovers || {}).some(Boolean)),
        经典小卡: onOff(cards.some(([id,instance])=>id.split('#')[0] === 'widget:anniversary' && instance?.config?.style === 'classic')),
        独立配图: onOff(cards.some(([id,instance])=>id.split('#')[0] === 'widget:anniversary' && !!instance?.config?.image)),
        跟随角色月历: onOff(calendars.some(([,instance])=>instance?.config?.scope === '__active__')),
        固定角色月历: onOff(calendars.some(([,instance])=>!!instance?.config?.scope && instance.config.scope !== '__active__')),
    };
}

/** 收集当前实际使用的外观。自定义项只报是否启用或 custom。 */
export function collectSpecialHome(theme:OSTheme){
    const skin=theme.skin;
    if(skin!=='homely' && skin!=='mobilegame' && skin!=='tamagotchi' && skin!=='companion')return;
    const shortcuts=theme.homeShortcuts?.[skin];
    return {
        皮肤:skin==='homely'?'居家':skin==='mobilegame'?'手游':skin==='companion'?'陪伴':'电子宠物',
        常用应用:shortcuts && Object.keys(shortcuts).length?'已替换':'默认',
        组件页:theme.homeWidgetPage?'已整理':'默认',
        // 居家皮肤专属的两格放在这里：放进「当前外观」的话，不用居家的人每次都报一格「未使用」。
        ...(skin==='homely'?{
            居家配色:presetOrCustom(theme.homelyPalette ?? 'apricot', ['apricot','blue','rose','lilac','oat']),
            居家锁定角色:onOff(!!theme.homelyLockedCharacterId),
        }:{}),
    };
}

export function collectAppearance(
    theme: OSTheme,
    activeChar: CharacterProfile | undefined,
    groups: ReadonlyArray<Pick<GroupProfile, 'npcs'>> = [],
): Record<string, string> {
    const timePosition = (activeChar?.chatFineTune?.enabled !== false && activeChar?.chatAppearance?.chatTimestampPosition) || theme.chatTimestampPosition;
    const fine = activeChar?.chatFineTune;
    const roleAvatarChoice = fine?.enabled === false ? fine.avatarWhileFollowing?.chatAvatarLayoutManual
        : (fine?.enabled === true ? fine.chatAvatarLayoutManual : undefined) ?? activeChar?.chatAppearance?.chatAvatarLayoutManual;
    return {
        时光契约主题: resolveTimeContractTheme(theme.scheduleAppTheme),
        // ── 桌面 ──
        桌面皮肤: presetOrCustom(theme.skin ?? 'default', ['default','animalcrossing','mobilegame','tamagotchi','companion','homely']),
        桌面版本: theme.desktopVariant ?? 'paper',
        深色模式: onOff(theme.darkMode),
        隐藏状态栏: onOff(theme.hideStatusBar),
        保留图标原轮廓: onOff(theme.preserveCustomIconOutlines),
        播放卡片浅色: onOff(theme.nowPlayingWidgetLight, true),
        动森聊天同步: onOff(theme.acnhChatSync, true),
        // 本机开关，不在 theme 里。「自动」单占一格：那批人（Firefox / 系统「减弱透明度」）本来就没有模糊，
        // 开关对他们不起作用，混进「关」会把启用率的分母撑大。
        减弱模糊: reducedBlurSetting(),
        // 自定义字体是用户上传的文件或自填 URL，只报用没用，绝不报是什么
        自定义字体: theme.customFont ? '用了' : '没用',
        // 桌面组件库（docs/launcher-widgets.md）：只数个数、报有没有，实例 id、模板名字和内容、CSS、角色 id、图片一概不碰
        桌面加的组件: bucketFewCount(addedWidgetCount(theme.launcherWidgetInstances)),
        桌面自制模板: bucketFewCount(Array.isArray(theme.launcherCustomWidgets) ? theme.launcherCustomWidgets.length : 0),
        // 系统样式、组件铺满格子只加固定后缀：这一组属性数已到上限，不另开一格
        桌面组件样式: (typeof theme.launcherWidgetCss === 'string' && theme.launcherWidgetCss.trim() ? '用了' : '没用')
            + (typeof theme.systemCustomCss === 'string' && theme.systemCustomCss.trim() ? '·系统样式' : '')
            + (Object.values(theme.launcherWidgetInstances || {}).some(item => item?.config?.face === 'fill') ? '·铺满格子' : ''),
        移除过默认组件: removedDefaultWidget(theme) ? '是' : '否',
        // ── 聊天外观 ──
        气泡主题: presetOrCustom(activeChar?.bubbleStyle, Object.keys(PRESET_THEMES)),
        气泡样式: theme.chatBubbleStyle ?? 'modern',
        聊天壳样式: theme.chatChromeStyle ?? 'soft',
        顶栏样式: theme.chatHeaderStyle ?? 'default',
        输入栏样式: theme.chatInputStyle ?? 'default',
        聊天背景: theme.chatBackgroundStyle ?? 'plain',
        消息间距: theme.chatMessageSpacing ?? 'default',
        消息时间位置: enumOrCustom(timePosition, ['below', 'below_avatar', 'top_center'], 'below'),
        时间戳显示: theme.chatShowTimestamp ?? 'always',
        顶栏对齐: theme.chatHeaderAlign ?? 'left',
        顶栏密度: theme.chatHeaderDensity ?? 'default',
        状态样式: theme.chatStatusStyle ?? 'subtle',
        发送键样式: theme.chatSendButtonStyle ?? 'circle',
        卡片对齐: theme.chatModuleAlign ?? 'center',
        // ── 头像与表情 ──
        通话角色构图: hasCustomPlacement(activeChar?.companionAvatar?.callPlacements?.video)
            || hasCustomPlacement(activeChar?.companionAvatar?.callPlacements?.companion) ? '调过' : '默认',
        头像形状: theme.chatAvatarShape ?? 'circle',
        头像尺寸: theme.chatAvatarSize ?? 'medium',
        头像显示: theme.chatAvatarVisibility ?? 'both',
        头像对齐: theme.chatAvatarAlign ?? 'bottom',
        头像模式: theme.chatAvatarMode ?? 'grouped',
        表情尺寸: theme.chatEmojiSize ?? 'small',
        隐藏侧贴边: onOff(theme.chatSnapToEdge),
        // ── 开关 ──
        隐藏情绪栏: onOff(theme.chatHideHeaderBuffs),
        隐藏工具调用: onOff(theme.chatHideToolTrace),
        // 群聊群友按群存，问有没有哪个群里留着群友（删掉的不算）。归在这一组是因为「当前角色设置」已到 50 格上限
        群聊群友: groups.some(g => Array.isArray(g.npcs) && g.npcs.some(npc => !npc?.removedAt)) ? '有' : '没有',
        // 白框自定义 CSS 是用户写的代码，只报用没用
        自定义白框CSS: theme.chatChromeCustomCss ? '用了' : '没用',
        // ── 提示音：内置音效报 key，用户填的直链或上传的音频一律 custom ──
        提示音: presetOrCustom(theme.chatSound?.src, Object.keys(BUILTIN_SOUNDS), '没设'),
        // ── 微调数值只报调没调过，不报具体数字 ──
        气泡字号: tweakedOrDefault(theme.chatBubbleFontSize),
        气泡行距: tweakedOrDefault(theme.chatBubbleLineHeight),
        气泡缩进: tweakedOrDefault(theme.chatBubbleIndent),
        头像微调: (roleAvatarChoice ?? theme.chatAvatarLayoutManual) === true ? '调过' : tweakedOrDefault(theme.chatAvatarOffsetY),
    };
}

/** 桌面陪伴形象来源的中文标签，跟「切换桌面陪伴形象来源」事件的取值一致，方便两张表对照着看。 */
const COMPANION_SOURCE_LABELS: Record<string, string> = {
    model: '动态模型',
    upload: '静态图片',
    date: '见面立绘',
};

/**
 * 用户自己导入的通话形象。内置 Sully 那份不算——预置角色开箱就绑着它，
 * 数进去的话人人至少 1，真正想知道的「有多少人自己导过模型」会被这个底噪盖住。
 */
const importedAvatars = (characters: CharacterProfile[]) =>
    characters.filter(c => c.videoAvatar && !isBuiltinSullyLive2D(c.videoAvatar));

/** 自己导入的是哪种格式。两种都导过的人单独占一档，不然会被算进先判断的那一边。 */
function importedAvatarFormat(characters: CharacterProfile[]): string {
    const formats = new Set(importedAvatars(characters).map(c => c.videoAvatar?.format));
    if (formats.has('live2d') && formats.has('vrm')) return '都有';
    if (formats.has('live2d')) return 'live2d';
    if (formats.has('vrm')) return 'vrm';
    return '没导入';
}

/**
 * 用内置 Sully 的人选了哪档纹理。2K 和 4K 差一倍多的下载量和显存，
 * 「有多少人切到 4K 了」直接关系到要不要继续维护两份贴图。
 */
function builtinSullyQuality(characters: CharacterProfile[]): string {
    const builtin = characters.map(c => c.videoAvatar).filter(isBuiltinSullyLive2D);
    if (!builtin.length) return '没用内置';
    return builtin.some(cfg => cfg.builtinQuality === 'hd') ? '4K' : '2K';
}

function groupOutputModes(groups: ReadonlyArray<Pick<GroupProfile, 'translationEnabled' | 'voiceEnabled'>>): '都没开' | '译文' | '语音' | '都有' {
    const translation = groups.some(g => g.translationEnabled === true);
    const voice = groups.some(g => g.voiceEnabled === true);
    return translation && voice ? '都有' : translation ? '译文' : voice ? '语音' : '都没开';
}

/**
 * 收集角色级设置。两种问法，别混：
 *   · 开关类 → 问「有没有人开过 / 有没有人特意关掉」，看的是这个功能有没有人要
 *   · 选择类 → 报当前活跃角色选的那个，看的是各选项的占比
 *
 * 全程只有枚举值和「有/无」，不带角色名、不带任何设定内容。
 * 形象这一族尤其要注意：`videoAvatar.fileName` 是用户自己的文件名，
 * 只能拿来判断格式，一个字都不许进上报。
 *
 * 刻意没报的：每个世界一份（家园）、每局一份（跑团）的那些设置。一个用户能有十几个
 * 世界，报哪个都不代表他，而且这些选择本来就有「选择世界时间模式」这类事件在记。
 */
export function collectCharSettings(
    characters: CharacterProfile[],
    activeCharacterId: string | null | undefined,
    user?: Pick<UserProfile, 'thinkingChainPrompt'>,
    groups: ReadonlyArray<Pick<GroupProfile, 'psycheEnabled' | 'translationEnabled' | 'voiceEnabled'>> = [],
): Record<string, string> {
    const c = characters.find(x => x.id === activeCharacterId) ?? characters[0];
    const anyOn = (pick: (ch: CharacterProfile) => boolean | undefined, defaultOn = false) =>
        anyCharToggle(characters.map(pick), defaultOn);
    const now = Date.now();
    const readingFlag = characters.some(x => !!x.dateEntryBackground)
        ? (characters.some(x => x.dateLightReading === true) ? '有人开·自定义入口' : '都没开·自定义入口')
        : anyOn(x => x.dateLightReading);
    const fields: Record<string, string> = {
        // ── 开关：默认关的，问有没有人开过 ──
        '3D家园角色数': bucketFewCount(characters.filter(x => x.home3D?.rooms?.length).length),
        桌宠隐藏五官: anyOn(x => hiddenFeatures(x.chibiStudio?.vectorPet?.project).length > 0),
        记忆宫殿: anyOn(x => x.memoryPalaceEnabled),
        表情看图: anyOn(x => x.stickerVision),
        聊天显示备注: anyOn(x => x.chatShowRemark === true),
        自动归档: anyOn(x => x.autoArchiveEnabled),
        思考过程: anyOn(x => x.showThinkingChain),
        // 群设置里的「心象」，按群存、默认关；问有没有哪个群开着。
        群聊心象: anyCharToggle(groups.map(g => g.psycheEnabled), false),
        // 群设置里的「译文」「语音」，都按群存、默认关；两项压成一格：有没有哪个群开着哪一项。
        群聊译文语音: groupOutputModes(groups),
        // 开着的人里有没有把生成方式改成手动；并在同一格，这条事件已到属性上限。
        日程与情绪: characters.some(x => x.scheduleFeatureEnabled && isScheduleManual(x)) ? '有人开·有人手动生成' : anyOn(x => x.scheduleFeatureEnabled),
        HTML卡片: anyOn(x => x.htmlModeEnabled),
        角色级聊天装扮: anyOn(x => x.chatFineTune?.enabled),
        日常聊天协同: anyOn(x => x.chatCollaborationEnabled),
        自定义时区: anyOn(x => x.customTimezoneEnabled),
        // iOS 安装包接上 Apple 健康的四态并在同一格（`有人开·健康仅显示`），不另占快照的格子。
        生活记录注入: anyOn(x => x.lifeRecordEnabled) + (IS_IOS_PACKAGE ? `·${appleHealthUsage()}` : ''),
        // 叫「角色小红书」而不是「小红书」：功能启用那条里已经有一个「小红书」，问的是
        // 全局桥接配没配、开没开。同名不同义会在查询侧混成一个 key，两条事件的数字叠在
        // 一起，谁也说不清看到的是哪个。角色级的加「角色」前缀，跟角色提示音一个路子。
        角色小红书: anyOn(x => x.xhsEnabled),
        隐藏系统日志: anyOn(x => x.hideSystemLogs),
        见面轻阅读: characters.some(x => x.dateAvatarOnly === true) ? `${readingFlag}·只显示头像` : readingFlag,
        观测协议: anyOn(x => x.dateObserve?.enabled),
        见面离开提醒: anyOn(x => x.dateLeaveReminder?.enabled === true),
        彼方自主登入: anyOn(x => x.vrState?.enabled),
        // 有人开且设了勿扰时报「有人开·带勿扰」；只报有没有，不带时段。
        离开后消息: characters.some(x => x.awayMessage?.enabled && x.awayMessage.quietHours)
            ? '有人开·带勿扰'
            : anyOn(x => x.awayMessage?.enabled),
        // 有没有角色挂着限定了启用场景的世界书（[] 也算限定）。看挂载缓存：没挂的条目不影响任何生成。
        世界书限定场景: anyOn(x => x.mountedWorldbooks?.some(book => book.scenes != null)),
        // ── 开关：默认开的，问有没有人特意关掉 ──
        时间感知: anyOn(x => x.timeAwarenessEnabled, true),
        见面时间感知: anyOn(x => x.dateTimeAwarenessEnabled, true),
        查手机同步聊天: anyOn(x => x.phoneState?.sendToChat, true),
        允许虚构NPC: anyOn(x => x.phoneState?.allowFictionalContacts, true),
        可读我的音乐: anyOn(x => x.musicProfile?.canReadUserMusic, true),
        见面深挖引导: anyOn(x => x.dateStyleConfig?.digDeeper, true),
        // ── 选择：当前活跃角色选了哪个 ──
        思考链风格: c.thinkingChainStyle ?? 'echo',
        日程风格: c.scheduleStyle ?? 'lifestyle',
        认知风格: c.personalityStyle ?? '没设',
        原文读取策略: c.contextRangeMode ?? 'manual',
        见面写作风格: presetOrCustom(c.dateStyleConfig?.style, ['cinematic', 'plain', 'lyrical', 'playful', 'intense', 'syrup', 'dark_comedy', 'suspense', 'drama', 'slice_of_life'], 'cinematic'),
        见面叙事人称: presetOrCustom(c.dateStyleConfig?.pov, ['third-name', 'third-you', 'first-you'], '没设'),
        见面互动基调: presetOrCustom(c.dateStyleConfig?.tone, ['character', 'daily_warm', 'push_pull', 'direct_affection'], 'character'),
        见面体验配置: characters.some(x => x.dateActionChoicesEnabled === true)
            ? (characters.some(x => x.dateExtraPresets?.some(p => p.experience))
                ? (characters.some(x => !!x.dateStyleConfig?.sceneSeed?.trim()) ? '预设、场景与行动选择' : '预设与行动选择')
                : (characters.some(x => !!x.dateStyleConfig?.sceneSeed?.trim()) ? '场景与行动选择' : '仅行动选择'))
            : characters.some(x => x.dateExtraPresets?.some(p => p.experience))
            ? (characters.some(x => !!x.dateStyleConfig?.sceneSeed?.trim()) ? '预设与场景' : '仅预设')
            : (characters.some(x => !!x.dateStyleConfig?.sceneSeed?.trim()) ? '仅场景' : '未使用'),
        观测HUD样式: presetOrCustom(c.dateObserve?.style, ['hologram', 'ink', 'neon', 'crystal', 'terminal'], 'hologram'),
        // 定时消息是多任务清单（一个角色可以同时挂多个不同模式的任务），没有角色级的
        // 单一模式/频率可报；这里报任务规模，模式/频率构成在「排程定时消息」事件里按次记录。
        //
        // 这一项数的是**全部角色合计**，不是当前活跃角色——主动消息 2.0 是全局功能，
        // 一个人挂十几个角色时，活跃角色恰好是没排任务的那个的概率很大，
        // 只看它会把「排了一堆任务的重度用户」报成 0。
        定时消息任务数: bucketFewCount(
            characters.reduce((sum, ch) => sum + getPendingTasks(ch.activeMsg2Config, now).length, 0),
        ),
        // 角色专属提示音同样只分「内置哪个 / 自己弄的」
        角色提示音: presetOrCustom(c.chatSound?.src, Object.keys(BUILTIN_SOUNDS), '没设'),
        // 只问有没有角色选过粤语；不报角色名，也不拆成可关联的逐角色记录。
        粤语语音: characters.some(x => [
            x.chatVoiceLang,
            x.dateVoiceLang,
            x.callVoiceLang,
            x.companionTouchSettings?.voiceLanguage,
            x.companionTouchSettings?.startup?.voiceLanguage,
        ].includes('yue')) ? '有人选' : '没人选',

        // ── 桌面陪伴与通话形象 ──
        // 「有多少人在用桌面陪伴」不在这里问：「当前外观」的桌面皮肤已经回答了
        // （skin === 'companion'）。这几格问的是用起来的人手上是什么形象。
        //
        // 都数全部角色，不是当前活跃角色：一个人挂十几个角色时，导了模型的
        // 恰好不是当前这个的概率很大，只看活跃角色会把重度用户报成没导过。
        自己导入形象的角色数: bucketFewCount(importedAvatars(characters).length),
        导入的形象格式: importedAvatarFormat(characters),
        内置Sully画质: builtinSullyQuality(characters),
        // 缺省就是「动态模型」，所以这一格里的「动态模型」含从没设过的人；
        // 有信息量的是另外两档，只有主动换过的人才会落进去。
        // 认不出的取值一并算「动态模型」，跟界面的渲染回落同口径（见 companionAvatarSource）。
        桌面陪伴形象来源: COMPANION_SOURCE_LABELS[c.companionAvatar?.source || 'model'] ?? '动态模型',
        换掉动态模型的角色数: bucketFewCount(
            characters.filter(x => x.companionAvatar?.source && x.companionAvatar.source !== 'model').length,
        ),
    };
    // 发型开关共用一格。只汇总明确保存过该项的作品，未升级的旧造型不参与。
    const eyesOverHair: boolean[] = [];
    const rearHairLight: boolean[] = [];
    const hairBase: boolean[] = [];
    for (const ch of characters) {
        const project = ch.chibiStudio?.vectorPet?.project;
        if (!project || typeof project !== 'object' || Array.isArray(project)) continue;
        if (typeof project.version === 'number' && project.version < 18) continue;
        if (typeof project.eyesOverHair === 'boolean') eyesOverHair.push(project.eyesOverHair);
        if (typeof project.rearHairLight === 'boolean') rearHairLight.push(project.rearHairLight);
        if (typeof project.hairBase === 'boolean' && supportsHairBase(project)) hairBase.push(project.hairBase);
    }
    if (eyesOverHair.length || rearHairLight.length || hairBase.length) {
        const status = (values: boolean[]) => values.length ? anyCharToggle(values, true) : '未设置';
        const base = hairBase.length ? `·头皮${status(hairBase)}` : '';
        fields.桌宠发型设置 = `透眼${status(eyesOverHair)}·后发浅色${status(rearHairLight)}${base}`;
    }
    if (characters.some(x => x.chatVoiceEnabled === true)) {
        fields.粤语语音 = fields.粤语语音 === '有人选' ? '有人选·主动语音开' : '没人选·主动语音开';
    }
    if (characters.some(ch => countAuthoredLive2DMotions(ch.videoAvatar) > 0
        || ch.videoAvatarWardrobe?.some(model => countAuthoredLive2DMotions(model) > 0))) {
        fields.已存Live2DAI动作 = '有';
    }
    const thinking = getThinkingChainSettings(c, user);
    if (thinking.mode === 'replace') fields.心象提示词模式 = '替换';
    if (thinking.scope === 'character') fields.心象提示词范围 = '仅当前角色';
    return fields;
}

/**
 * 记忆宫殿全局配置里我们要看的那几个字段。
 * 刻意不从 context/OSContext 引类型——utils 反向依赖 context 会把渲染层拖进来，
 * 跟 activeMsgRuntime.ts 的处理方式一致。
 */
interface MemoryPalaceConfigShape {
    embedding?: { apiKey?: string };
    lightLLM?: { apiKey?: string };
    rerank?: { enabled?: boolean; apiKey?: string };
    featureFlags?: {
        recallRouter?: boolean;
        interactionAdaptation?: boolean;
        deepEngagement?: boolean;
    };
}

/** 远程向量（记忆云端同步）配置里我们要看的字段。 */
interface RemoteVectorConfigShape {
    enabled?: boolean;
    supabaseUrl?: string;
    supabaseAnonKey?: string;
}

/** 三态：配了并开着 / 配了但关着 / 压根没配。 */
export type FeatureTriState = '开' | '配了没开' | '没配';

/**
 * 「配了但关着」是最值钱的那一档：那是试过之后放弃了，跟「压根没配」是两码事。
 * 前者说明引导哪一步劝退了该修，后者说明没人要这功能、可以考虑砍。
 * 只报「开/关」二态就把这两种情况混成一格了。
 */
export function triState(configured: boolean, enabled: boolean): FeatureTriState {
    if (!configured) return '没配';
    return enabled ? '开' : '配了没开';
}

/** 主动消息 2.0 配到哪一步了。 */
export type Amsg2Stage = '没配' | '填了没连上' | '连上没开角色' | '开';

/**
 * 主动消息 2.0 要连过三关才真的会响：填 Worker 地址 → 连接成功（在用户自己的 D1 里
 * 建表）→ 至少给一个角色开。所以它报四态，比别处的三态多一档。
 *
 * 多出来的那一档是有用的，因为两种半途而废要修的地方完全不同：
 *   · 填了没连上   —— 卡在那 15 分钟的部署流程里（地址填错、密钥对不上、D1 没绑）
 *   · 连上没开角色 —— 后端已经弄好了，卡在「不知道还要去聊天里逐个角色打开」
 * 塞进 triState 的话这两种会混成同一个「配了没开」，看不出该修哪一段引导。
 *
 * 地址被删了但连接记录还在（或者导入的备份里带着开着的角色配置）一律算「没配」：
 * 没有地址就不可能工作，报成后面几档是虚高。
 */
export function amsg2Stage(
    workerConfigured: boolean,
    connected: boolean,
    activeCharCount: number,
): Amsg2Stage {
    if (!workerConfigured) return '没配';
    if (!connected) return '填了没连上';
    return activeCharCount > 0 ? '开' : '连上没开角色';
}

/** 云端备份服务商白名单。用户装了别的（或数据被改过）一律 custom。 */
const BACKUP_PROVIDERS = ['webdav', 'github'] as const;

/** 语音合成服务商白名单。 */
const TTS_PROVIDERS = ['minimax', 'fishaudio', 'elevenlabs'] as const;

// 非内置型号与服务商合并计数，避免冷启动为每个用户多发一个属性。
function speechProviderBucket(config: APIConfig): string {
    if (!config.apiKey && !config.minimaxApiKey && !config.fishAudioApiKey && !config.elevenLabsApiKey) return '没配';
    if (config.ttsProvider === 'fishaudio' && config.fishAudioApiKey) {
        const model = resolveFishModel(null, config);
        if (!FISH_AUDIO_MODEL_IDS.some(id => id === model)) return 'fishaudio-其他型号';
    }
    if (config.ttsProvider === 'elevenlabs' && config.elevenLabsApiKey && config.elevenLabsModel
        && !ELEVENLABS_MODEL_OPTIONS.some(m => m.value === config.elevenLabsModel)) return 'elevenlabs-其他型号';
    return enumOrCustom(config.ttsProvider, TTS_PROVIDERS, 'minimax');
}

/** 命中白名单就报那个值，否则报 custom；空值报 fallback。 */
function enumOrCustom(
    value: string | undefined | null,
    allowed: readonly string[],
    fallback: string,
): string {
    if (!value) return fallback;
    return allowed.includes(value) ? value : 'custom';
}

/** localStorage 里某个键有没有非空值。读不出来（隐私模式）按「没有」算。 */
function hasLocalValue(key: string): boolean {
    try {
        return (localStorage.getItem(key) ?? '').trim().length > 0;
    } catch {
        return false;
    }
}

/**
 * localStorage 里某个开关是不是打开的。
 * 存的是 '1'/'0' 这类字面量，不能拿「有没有值」代替——'0' 也是有值的。
 */
function isLocalFlagOn(key: string, onValue: string): boolean {
    try {
        return localStorage.getItem(key) === onValue;
    } catch {
        return false;
    }
}

/** localStorage 里存的是不是一份非空 JSON 对象（用来判断「另配了独立线路」）。 */
function hasLocalJsonConfig(key: string): boolean {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        return Boolean(parsed) && typeof parsed === 'object' && Object.keys(parsed).length > 0;
    } catch {
        return false;
    }
}

/** 存档内已完成 + 当前未完成的剧情去重；回顾不会增加数量，不收剧情 ID。 */
function collectSARDialogueCounts(): Record<string, string> {
    try {
        const npcs = readFishingMarketState().sarFamiliarity?.npcs;
        const count = (npc: 'caian' | 'aiven'): string => {
            const progress = npcs?.[npc];
            const ids = new Set(Object.keys(progress?.completed || {}));
            if (progress?.pending?.sceneId) ids.add(progress.pending.sceneId);
            const n = ids.size;
            return n === 0 ? '0' : n <= 5 ? '1–5' : n <= 10 ? '6–10' : n <= 20 ? '11–20'
                : n <= 30 ? '21–30' : n <= 40 ? '31–40' : '41+';
        };
        return { 凯恩已触发对话数: count('caian'), 艾文已触发对话数: count('aiven') };
    } catch {
        // 坏档或存储不可读不应变成「没玩过」，也不能阻断其他快照。
        return { 凯恩已触发对话数: '读取失败', 艾文已触发对话数: '读取失败' };
    }
}

/** SAR 发布功能单独参与冷启动轮转，不加宽原有功能快照。 */
export function collectSARFeatureFlags(api?: Partial<APIConfig>, storyReview?: boolean | null, customMemory?: boolean | null): Record<string, string> {
    const input = loadChatInputPreferences();
    const sar = readSARClubState();
    return {
        // ── SAR / 输入习惯 / 周年赠礼：只上报固定状态 ──
        ...(storyReview === undefined ? {} : { 剧情归档前确认: storyReview === null ? '读取失败' : storyReview === true ? '开' : '关' }),
        ...(customMemory === undefined ? {} : { 剧情记忆自定义: customMemory === null ? '读取失败' : customMemory === true ? '有' : '无' }),
        豆包连续听: onOff((api?.companionSttProvider === 'settings' ? api.sttProvider : api?.companionSttProvider ?? api?.companionStt?.provider ?? api?.sttProvider) === 'doubao'),
        豆包电话听写: onOff(api?.sttProvider === 'doubao'),
        // 主对话 API 的档位，固定六个取值，不报模型名；「当前功能启用」那一组没有余量，放在这里
        推理强度: describeReasoningEffort(api?.reasoningEffort),
        发送键生成: onOff(input.sendButtonGenerates),
        加号已整理: onOff(!!input.actionOrders),
        私聊语音键位置: input.voiceInMenuOnly ? '仅加号' : '输入框与加号',
        回车发送: onOff(input.enterToSend),
        自动回复: onOff(input.autoReply),
        SAR角色: sar.npcPreference === 'show' ? '开' : sar.npcPreference === 'hide' ? '关' : '未选择',
        SAR房间显示: sarRoomView(sar) === 'names-hidden' ? '隐藏名字' : sarRoomView(sar) === 'text-hidden' ? '隐藏文字' : sarRoomView(sar) === 'characters-hidden' ? '隐藏角色' : '全部显示',
        SAR简易钓鱼: isLocalFlagOn('vr_fishing_simple_mode', 'true') ? '开' : '关',
        SAR对话配色: isLocalFlagOn('vr_sar_session_theme_v1', 'dark') ? '深色' : '浅色',
        周年赠礼已阅: isLocalFlagOn(ANNIVERSARY_SEEN_KEY, '1') ? '是' : '否',
        ...collectSARDialogueCounts(),
    };
}

/** 主动来电和见面邀请有没有角色能用（docs/character-invites.md）。总开关开着时另写一档，和逐个角色打开的分开看。 */
export function charInviteUses(characters: Pick<CharacterProfile, 'proactiveCall' | 'meetInviteEnabled'>[]): string {
    const meet = characters.some(c => c.meetInviteEnabled === true);
    const call = loadCallPreferences().proactiveCallDefault ? '默认来电' : characters.some(c => c.proactiveCall === 'allow') ? '来电' : '';
    return [call, meet && '见面'].filter(Boolean).join('+') || '都没开';
}

export async function collectSARAndStoryFlags(api?: Partial<APIConfig>, characters: CharacterProfile[] = []) {
    const usage = await readStoryTheaterUsage().catch(error => {
        console.warn('[使用统计] 读取剧情设置失败', error);
        return null;
    });
    return { ...collectSARFeatureFlags(api, usage && usage.reviewEnabled > 0, usage && usage.customMemory > 0), 角色邀约: charInviteUses(characters) };
}

/** OSContext 手上有、这里读不到的那部分状态。 */
export interface FeatureSources {
    realtimeConfig: RealtimeConfig;
    cloudBackupConfig: CloudBackupConfig;
    memoryPalaceConfig: MemoryPalaceConfigShape;
    remoteVectorConfig: RemoteVectorConfigShape;
    apiConfig: APIConfig;
    /** 用户存了几条 API 线路预设。只用条数，一条内容都不看。 */
    apiPresetCount: number;
    /** 彼方有没有另配独立线路。存在 IndexedDB，得由调用方 await 出来。 */
    vrIndependentApi: boolean;
    /** 全部角色。只数「开了主动消息 2.0 的有几个」，角色内容一个字都不碰。 */
    characters: CharacterProfile[];
    /**
     * 主动消息 2.0 的全局配置，存 IndexedDB，得由调用方 await 出来。
     * 只看「地址填没填」「连接成功过没有」「即时对话开没开」和各功能云端生成的两个开关，
     * Worker 地址和共享密钥本身不进上报。
     */
    amsg2Global: { enabled?: boolean; workerUrl?: string; initializedAt?: number; instantChatEnabled?: boolean; cloudGen?: ActiveMsg2GlobalConfig['cloudGen'] }
        & Pick<ActiveMsg2GlobalConfig, 'useRelay' | 'relayToken' | 'relayFeatures'>;
    /** 协同 sidecar 只用 count() 取出的行数，不读取窗口标题、消息、文件名或 Blob。 */
    collaborationUsage: { sessions: number; messages: number; assets: number; /** 协同设置里的「单次最大输出」，只用来分档。 */ maxOutputTokens?: number };
    /** 装了几个自定义 App，用 count() 取，不读包的内容。 */
    customAppCount: number;
}

/**
 * 快照里的功能简称：值要短（「上报值全是短枚举」那条守卫限 12 个字），所以人格模拟写成人格。
 * 这一格只收这三项：再加一项就超出字数。其余的在 `其他云端生成`。
 */
const CLOUD_GEN_SNAPSHOT_NAMES: Array<[CloudGenSwitchKey, string]> = [['schedule', '日程'], ['persona-sim', '人格'], ['dream', '梦境']];
/** 其余有开关的功能合占一格，每项只留得下一个字：见面、哔哔刷新、哔哔接话、查手机、记忆整理。 */
const OTHER_CLOUD_GEN_SNAPSHOT_NAMES: typeof CLOUD_GEN_SNAPSHOT_NAMES = [['date', '见'], ['friend-feed', '刷'], ['friend-reply', '接'], ['check-phone', '机'], ['memory', '忆']];

/**
 * 日程 / 人格模拟 / 梦境的云端生成此刻实际开着没有、完成时通不通知，压成一格（这条快照的属性宽度有上限，
 * 见测试里的「快照事件的属性宽度」）。没连上过 Worker、总开关暂停报 `关`，和「即时对话」那格同一个口径；
 * 否则按固定顺序逐项写一个字：`开` 云端生成、完成时不通知，`通` 云端生成且完成时通知，`关` 本机生成，
 * 如 `日程开 人格通 梦境关`。每一段都取自字面量，存档里是什么都不会原样进上报。
 */
export function cloudGenSnapshotValue(global: FeatureSources['amsg2Global'], names = CLOUD_GEN_SNAPSHOT_NAMES, separator = ' '): string {
    if (!cloudGenLive(global)) return '关';
    return names.map(([purpose, name]) => `${name}${cloudGenSwitchLetter(global, purpose)}`).join(separator);
}

const cloudGenLive = (global: FeatureSources['amsg2Global']): boolean =>
    isAmsg2GloballyEnabled(global) && Boolean(global.initializedAt && global.workerUrl?.trim());

const cloudGenSwitchLetter = (global: FeatureSources['amsg2Global'], purpose: CloudGenSwitchKey): '开' | '通' | '关' => {
    const switches = resolveCloudGenFeatureSwitches(global, purpose);
    return !switches.enabled ? '关' : switches.notify ? '通' : '开';
};

/**
 * 把「现在开着哪些功能」收敛成一份可上报的枚举表。
 *
 * 纯函数 + 直接读 localStorage 两种来源都有：能同步读到的（MCP、点单、QQ 桥、
 * 自习室）在这里自己读，OSContext 只需要传它 state 里那几份。
 */
/** 停用了几个内置应用（docs/builtin-app-toggle.md），只报档位，没停用的不带后缀。 */
const disabledAppsSuffix = (): string => {
    const count = readDisabledApps().size;
    return count ? `·停用内置${bucketFewCount(count)}` : '';
};

/**
 * 应用锁的配置漏斗。可锁名单和角色开关两边都有才锁得了东西，卡在哪一边要修的引导不同，所以不压成开 / 关。
 * 连接着 Latch 时手机也算能锁的东西，另加固定后缀：快照没有余量再占一格。
 * 「可主动上锁」只算两个开关都开着的角色：主动开关在总开关关着时不起作用。
 */
function appLockStage(characters: CharacterProfile[]): string {
    const settings = readAppLockSettings();
    const latch = activeLatch() !== null;
    const listed = settings.apps.length > 0 || settings.chat || latch;
    const suffix = latch ? '·Latch' : '';
    const enabled = characters.filter(c => c.appLockEnabled === true);
    if (!enabled.length) return listed ? `有名单没开角色${suffix}` : '没配';
    if (!listed) return '开了角色名单空';
    return `${enabled.some(c => c.appLockProactive === true) ? '可主动上锁' : '仅应要求'}${suffix}`;
}

/**
 * 决策模型这一格：没填 Key 报「没配」，填了按三个用途开没开报一个写死的组合。
 * 快照不能再加宽，所以用途和配没配压成一格（参照主动消息三项压成一格的做法）。
 */
export function decisionModelUses(config: DecisionApiConfig | undefined): string {
    if (!config?.apiKey?.trim()) return '没配';
    const study = isDecisionUseEnabled(config, 'study');
    const context = isDecisionUseEnabled(config, 'smartContext');
    const links = isDecisionUseEnabled(config, 'memoryLinks');
    if (study && context && links) return '自习室+语境+关联';
    if (study && context) return '自习室+语境';
    if (study && links) return '自习室+关联';
    if (context && links) return '语境+关联';
    if (study) return '自习室';
    if (context) return '语境';
    if (links) return '关联';
    return '全关';
}


/** 槽位和样式共用一格。默认沿用旧值，悬浮球关闭时不读取本机图片。 */
function navigationBallUsage() {
    const slots = readFloatingSettingsUsage();
    if (slots === '悬浮球关闭' || slots === '读取失败') return slots;
    const appearance = readBallAppearanceUsage();
    return appearance === '默认' ? slots : `${slots}·${appearance}`;
}

export function collectFeatureFlags(src: FeatureSources): Record<string, string> {
    const rt = src.realtimeConfig;
    const mcpServers = loadMcpServers();
    const luckinToken = getLuckinToken().length > 0;
    const mcdToken = getMcdToken().length > 0;
    // 「用起来了的角色」= 在面板里把开关打开过的（enabled:true 是用户表过态的真痕迹），
    // 与工具注入门同一个判定。
    const amsg2ActiveChars = src.characters.filter(isAmsg2EnabledForChar);
    const contextFlags = src.memoryPalaceConfig.featureFlags;
    const contextEnabledCount = [
        contextFlags?.recallRouter,
        contextFlags?.interactionAdaptation,
        contextFlags?.deepEngagement,
    ].filter(value => value === true).length;

    return {
        悬浮球设置入口: navigationBallUsage(),
        原图提醒关闭: isLocalFlagOn('chat_original_photo_notice_dismissed', '1') ? '是' : '否',
        // 只有 iOS 安装包有这个开关，其他平台不报。默认开，只有明确关掉才记关；提醒弹出本身不埋点。
        ...(IS_IOS_PACKAGE ? { 连续使用提醒: onOff(isUsageReminderEnabled()) } : {}),
        // 自动备份也只有 iOS 安装包有：`关`，或频率和保留份数压成一格（如 `每天 3份`），快照不能再加宽。
        ...(IS_IOS_PACKAGE ? { 自动备份: autoBackupSnapshotValue(readAutoBackupState()) } : {}),
        // ── 外部服务接入 ──
        // 天气和热点走免鉴权的公共源，没有「配了」这一态，只有开没开。
        天气: rt.weatherEnabled ? '开' : '关',
        节假日感知: rt.userHolidays?.enabled && rt.userHolidays.countryCode ? '开' : '关',
        真实定位: realLocationEnabled(),
        // 自备 key 的人走 OpenWeatherMap，留空走 Open-Meteo。只报有没有，不报 key。
        天气自备key: rt.weatherApiKey?.trim() ? '有' : '无',
        热点: rt.newsEnabled ? '开' : '关',
        Notion: triState(
            Boolean(rt.notionApiKey?.trim() && rt.notionDatabaseId?.trim()),
            rt.notionEnabled,
        ),
        飞书: triState(
            Boolean(rt.feishuAppId?.trim() && rt.feishuAppSecret?.trim() && rt.feishuBaseId?.trim()),
            rt.feishuEnabled,
        ),
        小红书: triState(Boolean(rt.xhsMcpConfig?.serverUrl?.trim()), rt.xhsEnabled),
        // 点单这两家的 token 是用户自己抓的，判长度而已，值不出去。
        瑞幸点单: triState(luckinToken, isLuckinEnabled()),
        麦当劳点单: triState(mcdToken, isMcdEnabled()),

        // ── 用户自配 MCP ──
        // 三个数分开报，因为它们各自对应一段不同的卡壳：
        // 配了几个 → 有多少人愿意折腾；启用几个 → 折腾完留下几个；
        // 连通几个 → 有多少人卡在「加了但根本连不上」。
        自配MCP服务器: bucketFewCount(mcpServers.length),
        启用中的MCP服务器: bucketFewCount(mcpServers.filter(s => s.enabled).length),
        连通的MCP服务器: bucketFewCount(mcpServers.filter(s => (s.tools?.length ?? 0) > 0).length),
        // 关掉了就是退回文字兼容模式，本身是「模型不支持 function calling」的信号。
        MCP原生工具调用: getMcpUseNativeTools() ? '开' : '关',
        // 用户有没有放开「云端不经确认执行破坏性工具」。
        MCP云端破坏性工具: onOff(getMcpAllowCloudDestructive()),

        // ── 数据与备份 ──
        云端备份: triState(
            Boolean(src.cloudBackupConfig.webdavUrl?.trim() || src.cloudBackupConfig.githubToken?.trim()),
            src.cloudBackupConfig.enabled,
        ),
        云端备份服务商: enumOrCustom(src.cloudBackupConfig.provider, BACKUP_PROVIDERS, '没配'),
        记忆向量模型: src.memoryPalaceConfig.embedding?.apiKey?.trim() ? '配了' : '没配',
        记忆副LLM: src.memoryPalaceConfig.lightLLM?.apiKey?.trim() ? '配了' : '没配',
        记忆重排序: triState(
            Boolean(src.memoryPalaceConfig.rerank?.apiKey?.trim()),
            Boolean(src.memoryPalaceConfig.rerank?.enabled),
        ),
        记忆云端同步: triState(
            Boolean(src.remoteVectorConfig.supabaseUrl?.trim() && src.remoteVectorConfig.supabaseAnonKey?.trim()),
            Boolean(src.remoteVectorConfig.enabled),
        ),
        智能语境: contextEnabledCount === 3 ? '全开' : contextEnabledCount > 0 ? '部分开' : '全关',

        // ── 协同工作 ──
        // 三个数字都来自 IndexedDB.count()，不会把窗口标题、对话正文或文件名读进统计层。
        // 这一组的格子已满，「单次最大输出」接在窗口数后面：没填不加，填了只报档位
        协同窗口数: bucketFewCount(src.collaborationUsage.sessions)
            + (!src.collaborationUsage.maxOutputTokens ? '' : src.collaborationUsage.maxOutputTokens <= MIN_COLLABORATION_OUTPUT_TOKENS ? '·上限8000内' : '·上限更大'),
        协同消息数: bucketFewCount(src.collaborationUsage.messages),
        协同文件数: bucketFewCount(src.collaborationUsage.assets),

        // ── 模型线路 ──
        // 服务商是枚举，可以报；baseUrl / key / 模型名一律不报。
        语音合成: speechProviderBucket(src.apiConfig),
        // S3 表演指引默认开，这一格是「主动关掉的人占多少」的分母（切换事件只记得住碰过开关的人）。不报模型名。
        鱼声S3表演指引: src.apiConfig.ttsProvider !== 'fishaudio' || !src.apiConfig.fishAudioApiKey ? '没用鱼声'
            : !isFishS3Model(resolveFishModel(null, src.apiConfig)) ? '非S3'
            : onOff(fishS3DirectionsActive(src.apiConfig)),
        同行暂离继续: onOff(src.apiConfig.companionContinueAway !== false),
        同行独立接话线路: onOff(!!src.apiConfig.companionQuickApi),
        同行短接话: onOff(src.apiConfig.companionQuickReply === true),
        同行插话打断: onOff(src.apiConfig.companionBargeIn !== false),
        API线路预设数: bucketFewCount(src.apiPresetCount),
        自习室独立线路: hasLocalJsonConfig('study_api_config') ? '配了' : '没配',
        彼方独立线路: src.vrIndependentApi ? '配了' : '没配',
        // 只看 Key 填没填和三个用途开没开，压成一格；格式、地址、模型都不报。
        决策模型: decisionModelUses(src.apiConfig.decisionApi),

        // ── 主动消息 2.0 ──
        // 四态（见 amsg2Stage）衡量配置漏斗走到哪一关，不随总开关临时暂停退回：三关里卡在哪一关，要修的引导完全不是一回事。
        '主动消息2.0': amsg2Stage(
            Boolean(src.amsg2Global.workerUrl?.trim()),
            Boolean(src.amsg2Global.initializedAt),
            amsg2ActiveChars.length,
        ),
        // 上面那一档只分「有没有角色在用」，这里补深度：只开了一个是尝鲜，
        // 好几个才说明真的用起来了。
        '开了2.0的角色数': bucketFewCount(amsg2ActiveChars.length),
        // 聊天主路径搬没搬上云端。只有开/关：配置到哪一步由上面那格四态回答，
        // 这一格问的是「配好了的人里有多少真把聊天切过去了」。全局总开关暂停时实际不走云端，记为关。
        // 设置页上这一格已叫「私聊」的云端生成；属性名不改，免得面板上的历史数据断开。
        即时对话: onOff(isAmsg2GloballyEnabled(src.amsg2Global) && isInstantChatSwitchedOn(src.amsg2Global)),
        // 日程 / 人格模拟 / 梦境各自的「云端生成」+「完成时通知」（见 cloudGenSnapshotValue）。
        云端生成: cloudGenSnapshotValue(src.amsg2Global),
        // 见面、哔哔刷新、哔哔接话、查手机、记忆整理，写法相同但不带空格（带上就超出字数），如 `见通刷通接通机关忆开`。
        其他云端生成: cloudGenSnapshotValue(src.amsg2Global, OTHER_CLOUD_GEN_SNAPSHOT_NAMES, ''),
        // 2.0 和其他联网功能各开没开中转，压成一格；具体哪几项看「切换大陆连接优化」。
        大陆连接优化: relaySnapshotValue(src.amsg2Global),
        // 全局开着、却在某几个角色上单独关掉的有多少。角色级开关是「跟随全局」缺省，
        // 只有显式关才落 false——这一格数的就是这种显式关，回答「按角色区分有没有人用」。
        // 一个都没有的话这个开关可以从角色面板收掉。
        单独关了即时对话的角色数: bucketFewCount(
            amsg2ActiveChars.filter((ch) => ch.activeMsg2Config?.instantChatEnabled === false).length,
        ),

        // ── 应用锁 ──
        应用锁: appLockStage(src.characters),

        // ── Spark ──
        // 「最多保留」和「保存时长」压成一格（如「300条 一直留」），省一格属性宽度；没定过默认值报「未设定」。
        Spark帖子保留: sparkRetentionSnapshotValue(),

        // ── 自定义 App ──
        // 只报个数的档位，装了哪些 App 是隐私。
        // 停用了内置应用的，个数档位接在同一格后面（`0·停用内置1`），快照没有余量另占一格；没停用的不带后缀。
        自定义App数: bucketFewCount(src.customAppCount) + customAppChatUseSuffix() + disabledAppsSuffix(),
        ...customAppNoAskFlag(),
    };
}

/**
 * 「供角色使用」打开了没有，接在自定义 App 个数后面，不另占一格。
 * 装着的 App 都用不上这个功能，或者安装列表还没读出来时不接；后一种这份快照里也没有「调模型不询问的App数」。
 */
function customAppChatUseSuffix(): string {
    if (!packageHas('customApps')) return '';
    const { apps, loaded } = getInstalledCustomAppsSnapshot();
    const usable = loaded ? apps.filter((app) => app.shortcuts.length > 0 || app.permissions.includes('status')) : [];
    if (!usable.length) return '';
    const inPrivate = usable.some((app) => (app.grants.shortcutCharacters?.length ?? 0) > 0);
    const inGroup = usable.some((app) => (app.grants.shortcutGroups?.length ?? 0) > 0);
    return inPrivate ? (inGroup ? '·供角色都开' : '·供角色私聊') : inGroup ? '·供角色群聊' : '·供角色没开';
}

/**
 * 有几个自定义 App 被用户关了调模型的逐次询问。只读安装列表已经在内存里的那份（桌面或应用管理订阅时读的），
 * 还没读出来就不报这一格：为一条统计去整表读包不值得，包里的代码一个就能有 20 MB。
 */
function customAppNoAskFlag(): Record<string, string> {
    if (!packageHas('customApps')) return {};
    const installed = getInstalledCustomAppsSnapshot();
    if (!installed.loaded) return {};
    return { 调模型不询问的App数: bucketFewCount(installed.apps.filter((app) => app.grants.modelNoAsk === true).length) };
}

/**
 * collectFeatureFlags 的异步外壳：把要去 IndexedDB 取的那一项先取回来。
 * 调用方（OSContext）只管把自己 state 里那几份递进来，不必知道彼方的独立线路
 * 存在哪、要不要 await。
 */
export async function collectFeatureFlagsAsync(
    src: Omit<FeatureSources, 'vrIndependentApi' | 'amsg2Global' | 'collaborationUsage' | 'customAppCount'>,
): Promise<Record<string, string>> {
    // 读不出来就当没配。为一条统计去打断启动流程不值得。
    const [vrIndependentApi, amsg2Global, collaborationUsage, customAppCount] = await Promise.all([
        getVRApi().then(cfg => Boolean(cfg)).catch(() => false),
        ActiveMsgStore.getGlobalConfig().catch(() => ({ workerUrl: '' })),
        import('../features/collaboration/store')
            .then(async ({ CollaborationStore }) => ({
                ...await CollaborationStore.getUsageCounts(),
                maxOutputTokens: (await CollaborationStore.loadSettings().catch(() => null))?.maxOutputTokens,
            }))
            .catch(() => ({ sessions: 0, messages: 0, assets: 0 })),
        // count() 只回行数：包里的代码一个包就能有 20 MB，不为一个数整表读出来。App Store 构建不带自定义 App，备份带来的不算
        packageHas('customApps') ? DB.countStoreRows('custom_apps').catch(() => 0) : 0,
    ]);
    const pet = await import('./desktopPet/snapshot').then(m=>m.petSnapshot()).catch(()=>null);
    return { ...collectFeatureFlags({ ...src, vrIndependentApi, amsg2Global, collaborationUsage, customAppCount }), ...pet };
}
