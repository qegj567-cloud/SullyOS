import { loadCallPreferences } from './callPreferences';
import { DB } from './db';
import { readStoryTheaterUsage } from './storyTheaterUsage';
import { hiddenFeatureNames, supportsHairBase } from './desktopPet/faceVisibility';
import { Capacitor } from '@capacitor/core';
import { companionSpeechProvider } from './companion/setup';
import { VOICE_LANGUAGE_OPTIONS } from './voiceLanguage';
import { normalizePlacement } from './callRolePlacement';
import { countAuthoredLive2DMotions } from './live2dMotionMetadata';
import { resolveTtsProvider } from './ttsProvider';
import { fishS3DirectionsActive, resolveFishModel } from './fishAudioTts';
import { FISH_AUDIO_MODEL_IDS } from './fishAudioModels';
import { ELEVENLABS_MODEL_OPTIONS, normalizeElevenLabsModel } from './elevenLabsModels';
import { recordingAvailability } from './songRecording';
import { getSttProviderLabel, resolveSttProvider } from './speechToText';
import { resolveTimeContractTheme } from './timeContract';
import type { useOS } from '../context/OSContext';
import type { CharacterProfile, OSTheme } from '../types';
import { BUILTIN_WIDGET_KINDS, widgetKindDef } from './launcherWidgetKinds';
import { homeWidgetTheme,isSpecialHome } from './homeWidgetPage';
import { getThinkingChainSettings } from './thinkingChainPrompt';
import { resolveDecorationLayout } from './chatDecoration';
import { mergeChatFineTune } from './chatFineTuneCss';
import { loadChatInputPreferences } from './chatInputPreferences';
import { readFloatingSettingsUsage } from './floatingSettings';
import { readBallAppearanceUsage } from './navigationSettingsAnalytics';
import { clampManualContextLimit, resolveContextRangeMode } from './chatContextRange';
import { dialogueMaxTokens, resolveDialogueApi } from './characterApi';
import { describeReasoningEffort } from './reasoningEffort';
import { isBlankApiSlot, readStoredPresets, inspectSlotPresetBinding, resolveAuxiliaryApi, resolveGlobalMainApi } from './apiSlots';
import { llmApiType } from './llmEndpoint';
import { resolveMemoryPalaceWaterline } from './memoryPalace/waterline';
import { ActiveMsgStore, isInstantChatSwitchedOn } from './activeMsgStore';
import { isAmsg2GloballyEnabled } from './amsgGlobalGate';
import { domesticMiniMaxVideoKey, videoNeedsOwnEndpoint, isCompanionArkPlan, resolveCompanionVideoApi, selectedVideoProvider, videoProfile } from './companion/videoProviders';
import { resolveCloudGenFeatureSwitches } from './cloudGen/settings';
import { CLOUD_GEN_SWITCHES } from './cloudGen/types';
import { isCloudGenHintOff } from './cloudGen/hint';
import { isBackgroundCloudGenStalled } from './cloudGen/registry';
import { reducedBlurSetting } from './blurPolicy';
import { isUsageReminderEnabled } from './usageReminder';
import { isScheduleFeatureOn, isScheduleManual, isScheduleStoppedToday } from './scheduleFeature';
import { AUTO_BACKUP_INTERVAL_LABELS, formatAutoBackupTime, readAutoBackupState } from './autoBackupState';
import { readBackupPreferences } from './backupPreferences';

import { IS_IOS_PACKAGE, packageHas } from './iosPackage';
import { relayFeaturesInPackage } from './relayFeatures';
import { BROWSER_STT_LABEL } from './companion/listening';
import { readAppleHealthSettings } from './appleHealth';
import { resolveDateLeaveDelayMinutes } from './dateLeaveReminder';
import { activeAppLocks, readAppLockSettings, readAppLocks } from './appLock';
import { readLatchConnection } from './latchConnection';
import { isAppDisabled } from './disabledApps';
import { INSTALLED_APPS } from '../constants';
import { isDecisionApiReady, isDecisionUseEnabled } from './decisionApi';
import { getInstalledCustomAppsSnapshot } from './customApps/installed';
import { activeCustomAppProxy } from './customApps/networkProxy';
import { CUSTOM_APP_UNSUPPORTED_MESSAGE } from './customApps/review';

/** 设置摘要里的自动备份。 */
function autoBackupHelpSummary() {
    const state = readAutoBackupState();
    return {
        开关: state.enabled, 频率: AUTO_BACKUP_INTERVAL_LABELS[state.intervalDays], 保留份数: state.keep,
        上次成功: state.lastSuccessAt ? formatAutoBackupTime(state.lastSuccessAt) : '无',
        上次结果: state.lastResult ?? '无',
    };
}

const dateOption = (value: string | undefined, allowed: readonly string[], fallback: string) =>
    value ? (allowed.includes(value) ? value : '未识别，按默认处理') : fallback;

/** 只读当前桌面的组件数和内置组件名，不带图标位置、应用、模板内容和用户图片。 */
function launcherWidgetSummary(source: OSTheme) {
    const skin=source.skin;
    const special=isSpecialHome(skin);
    const theme=special?homeWidgetTheme(source):source;
    const instances = theme.launcherWidgetInstances && typeof theme.launcherWidgetInstances === 'object' ? Object.keys(theme.launcherWidgetInstances) : [];
    const removedIds = Array.isArray(theme.launcherRemovedWidgets) ? theme.launcherRemovedWidgets.filter((id): id is string => typeof id === 'string' && !(special && id==='widget:calendar')) : [];
    const removed = [...new Set([
        ...(theme.launcherMusicVisible === false ? [BUILTIN_WIDGET_KINDS.music.name] : []),
        // 只认内置种类表里的名字，存储里的其他字符串不原样带出去
        ...removedIds.map(id => widgetKindDef(BUILTIN_WIDGET_KINDS, id)?.name).filter((name): name is string => !!name),
    ])];
    return {
        当前桌面皮肤有组件库: true,
        ...(special && skin ? {组件页:'第二页',已替换常用应用数:Object.keys(source.homeShortcuts?.[skin] || {}).length}:{}),
        从组件库加的组件数: instances.filter(id => id.includes('#')).length,
        指定了纪念日的组件数: instances.filter(id => id.split('#')[0] === 'widget:anniversary' && theme.launcherWidgetInstances?.[id]?.config?.anniversaryId).length,
        置顶纪念日的分册数: Object.keys(theme.timeContractPinnedCovers || {}).length,
        经典半透明纪念日小卡数: instances.filter(id=>id.split('#')[0] === 'widget:anniversary' && theme.launcherWidgetInstances?.[id]?.config?.style === 'classic').length,
        已限制范围的月历数: instances.filter(id=>id.split('#')[0] === 'widget:calendar' && theme.launcherWidgetInstances?.[id]?.config?.scope).length,
        ...(special ? {} : { 显示大小为铺满格子的组件数: instances.filter(id => theme.launcherWidgetInstances?.[id]?.config?.face === 'fill').length }),
        自制模板数: Array.isArray(theme.launcherCustomWidgets) ? theme.launcherCustomWidgets.length : 0,
        写了组件样式: typeof theme.launcherWidgetCss === 'string' && !!theme.launcherWidgetCss.trim(),
        移除了的默认组件: removed.length ? removed : '无',
    };
}

/**
 * 应用管理里的自定义 App。只给个数和联网代理配没配：装了哪些 App、名字、授权给了哪些角色、代理的地址和密钥都不进答疑。
 * 只读已经在内存里的安装列表，不为答疑整表读包（包里的代码一个就能有 20 MB）。
 */
function customAppSummary() {
    if (!packageHas('customApps')) return CUSTOM_APP_UNSUPPORTED_MESSAGE;
    const installed = getInstalledCustomAppsSnapshot();
    if (!installed.loaded) return '列表还没载入，本轮不可判断';
    return {
        已安装数: installed.apps.length,
        停用数: installed.apps.filter(app => app.disabled).length,
        关了调模型逐次询问的数: installed.apps.filter(app => app.grants.modelNoAsk === true).length,
        更新后有上次的授权待沿用的数: installed.apps.filter(app => !!app.heldGrants).length,
        打开了供角色使用的数: installed.apps.filter(app => !!app.grants.shortcutCharacters?.length || !!app.grants.shortcutGroups?.length).length,
        // 只有网页版用得上，安装包里没有这个设置
        ...(Capacitor.isNativePlatform() ? {} : { 联网代理已配置: !!activeCustomAppProxy() }),
    };
}

type SettingsSource = Pick<ReturnType<typeof useOS>, 'apiConfig' | 'memoryPalaceConfig' | 'realtimeConfig' | 'theme' | 'isDataLoaded'> & Partial<Pick<ReturnType<typeof useOS>, 'remoteVectorConfig' | 'userProfile' | 'characters'>>;
type Endpoint = { baseUrl: string; apiKey: string; model: string };
function endpointFields(config: Endpoint) {
    const name = config.model?.trim() || '';
    // 模型下拉框也允许手填；误粘的 URL、Key 或多行备注不当成模型名称外发。
    const showName = /^[\p{L}\p{N}][\p{L}\p{N}._:/+-]{0,99}$/u.test(name)
        && !name.includes('://') && !/^(?:sk-|AIza|eyJ|ghp_|Bearer)/i.test(name)
        && !(config.apiKey && name.includes(config.apiKey.trim()));
    return { 地址已填: !!config.baseUrl?.trim(), 密钥已填: !!config.apiKey?.trim(), 模型: showName ? name : name ? '已填写' : '未选择' };
}

/** 每次发送时从当前空间投影答疑字段。配置原件、用户档案和凭据不进入答疑正文。 */
export async function readHelpDeskSettings(os: SettingsSource, char?: CharacterProfile) {
    // 手册里标了「iOS 安装包里没有」的功能，11 号按这一项决定怎么答。
    const platform = IS_IOS_PACKAGE ? 'iOS 安装包'
        : Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android' ? '安卓安装包' : '网页版（含添加到主屏幕）';
    if (!os.isDataLoaded) return { 当前平台: platform, 状态: '本机设置还在载入，本轮不可判断' };
    const { apiConfig, memoryPalaceConfig, realtimeConfig } = os;
    const avatarLayout = char ? mergeChatFineTune(resolveDecorationLayout(os.theme, char), char.chatFineTune) : undefined;
    const pet = char?.chibiStudio?.vectorPet?.project;
    const legacyPet = typeof pet?.version === 'number' && pet.version < 18;
    const input = loadChatInputPreferences();
    const [lifeSettings, medPlans, storyUsage] = await Promise.all([
        DB.getLifeRecordSettings().catch(() => undefined),
        DB.getAllMedPlans().catch(() => []),
        readStoryTheaterUsage().catch(() => undefined),
    ]);
    const collaboration = await import('../features/collaboration/store').then(module => module.CollaborationStore.loadSettings()).catch(() => undefined);
    const waterReminder = lifeSettings?.waterReminder;
    const globalPush = await ActiveMsgStore.getGlobalConfig().catch(() => null);
    const chatApi = resolveDialogueApi(apiConfig, char);
    const profile = videoProfile(apiConfig, selectedVideoProvider(apiConfig));
    const videoApi = resolveCompanionVideoApi(profile, domesticMiniMaxVideoKey(apiConfig), apiConfig.minimaxRegion === 'overseas' ? apiConfig.minimaxApiKey : undefined) ?? profile;
    const speech = companionSpeechProvider(apiConfig);
    const thinking = char && getThinkingChainSettings(char, os.userProfile);
    const mode = char && resolveContextRangeMode(char);
    let translated: boolean | null = null;
    if (char) {
        try { translated = JSON.parse(localStorage.getItem('chat_translate_enabled_' + char.id) ?? 'false') === true; }
        catch { /* 不可读时保持未知 */ }
    }
    const effectiveMain = resolveGlobalMainApi(apiConfig);
    const recording = recordingAvailability(apiConfig);
    const effectiveMemoryLight = resolveAuxiliaryApi(memoryPalaceConfig.lightLLM, effectiveMain);
    const appLockSettings = readAppLockSettings();
    const latch = readLatchConnection();
    return {
        随行桌宠: await import('./desktopPet/snapshot').then(m=>m.petHelpSnapshot()).catch(()=>'未能读取'),
        当前平台: platform,
        协同工作: collaboration ? { 单次最大输出: collaboration.maxOutputTokens ?? '未填写，使用默认值' } : '未能读取',
        生活记录设置: lifeSettings === undefined ? '未能读取' : {
            主题: lifeSettings?.uiTheme || '默认', 收起的内置便签: lifeSettings?.hiddenModules || [],
            自定义便签数: lifeSettings?.customTrackers?.length || 0,
            固定运动项目数: lifeSettings?.exercisePlans?.length || 0, 每周运动目标次数: lifeSettings?.exerciseWeeklyGoal || 0,
            用药提醒: { 已开启计划数: medPlans.filter(plan => plan.enabled && plan.reminder).length },
            饮水提醒: waterReminder?.enabled ? { 开启: true, 开始: waterReminder.start, 结束: waterReminder.end, 间隔分钟: waterReminder.intervalMinutes, 发送方: waterReminder.sender === 'app' ? '应用通知' : '角色' } : { 开启: false },
        },
        // 生活记录 → 锻炼 / 睡眠 → Apple 健康。只有 iOS 安装包有；只说开没开，不带任何健康数据。
        ...(IS_IOS_PACKAGE ? { Apple健康: (() => { const health = readAppleHealthSettings(); return { 读取: health.connected, 发给角色: health.shareWithCharacters, 云端生成也带: health.shareInCloud }; })() } : {}),
        悬浮球设置入口: readFloatingSettingsUsage(),
        虚构剧场: storyUsage ? { 当前空间剧情线数: storyUsage.lines, 其中分支数: storyUsage.branches, 开启归档前确认的线数: storyUsage.reviewEnabled, 开启记忆输入的线数: storyUsage.memoryInput, 自定义剧情记忆的线数: storyUsage.customMemory, 关闭动态世界状态的线数: storyUsage.worldOff, 关闭前情目录的线数: storyUsage.directoryOff } : '未能读取',
        悬浮球样式: readBallAppearanceUsage(),
        API预设: { 数量: readStoredPresets().length, 主对话使用预设: inspectSlotPresetBinding(apiConfig).status === 'bound', 首次配置入口: '设置 → API → 新建预设 → 创建并选用' },
        主对话: { ...endpointFields(effectiveMain), 接口: llmApiType(effectiveMain), 流式: !!effectiveMain.stream, 输出上限: dialogueMaxTokens(effectiveMain), 推理强度: describeReasoningEffort(effectiveMain.reasoningEffort) },
        // 设置 → API 配置 → 决策模型。只投影配没配和各用途开关，Key、地址和模型都不进答疑。
        决策模型: isDecisionApiReady(apiConfig.decisionApi)
            ? {
                自习室填空题: isDecisionUseEnabled(apiConfig.decisionApi, 'study') ? '开' : '关',
                聊天智能语境: isDecisionUseEnabled(apiConfig.decisionApi, 'smartContext') ? '开' : '关',
                记忆关联: isDecisionUseEnabled(apiConfig.decisionApi, 'memoryLinks') ? '开' : '关',
            }
            : '未配置',
        角色语音引擎: { fishaudio: '鱼声 Fish Audio', minimax: 'MiniMax', elevenlabs: 'ElevenLabs' }[resolveTtsProvider(apiConfig)],
        ...(resolveTtsProvider(apiConfig) === 'fishaudio' ? { 鱼声: {
            模型: FISH_AUDIO_MODEL_IDS.find(id => id === resolveFishModel(null, apiConfig)) ?? '非内置型号',
            S3表演指引: fishS3DirectionsActive(apiConfig),
        } } : {}),
        ...(resolveTtsProvider(apiConfig) === 'elevenlabs' ? { ElevenLabs: {
            模型: ELEVENLABS_MODEL_OPTIONS.find(m => m.value === normalizeElevenLabsModel(apiConfig.elevenLabsModel))?.value ?? '非内置型号',
        } } : {}),
        写歌: { MiniMax有凭据但权限需另查: recording['minimax-paid'], Replicate已填: recording['ace-step'] },
        电话听写: getSttProviderLabel(resolveSttProvider(apiConfig)),
        同行: {
            保持亮屏: apiConfig.companionKeepAwake !== false,
            暂离时继续同行: apiConfig.companionContinueAway !== false,
            接话模型: apiConfig.companionQuickApi?.model || '跟随正式回复',
            即时接话: apiConfig.companionQuickReply === true,
            插话打断: apiConfig.companionBargeIn !== false,
            语音识别: speech === 'browser' ? BROWSER_STT_LABEL : getSttProviderLabel(speech),
            对话模型: apiConfig.companionDialogueApi?.model || '沿用聊天',
            发声平台: apiConfig.companionTtsProvider || '沿用设置',
            语音密钥已填: !!apiConfig.companionStt?.apiKey?.trim(),
            视频配置: videoApi && videoNeedsOwnEndpoint(videoApi.baseUrl) ? '需自配跨域地址，仅本机预览' : videoApi ? endpointFields(videoApi) : '未配置',
            视频计费入口: isCompanionArkPlan(videoApi?.baseUrl || '') ? '已购 Agent Plan' : '普通或自定义 API',
        },
        私聊与群聊输入: { 自动回复: input.autoReply, 发送键代替生成: input.sendButtonGenerates, 回车发送: input.enterToSend, 表情联想: input.emojiSuggestions, 查找聊天记录模糊匹配: input.fuzzyHistorySearch === true,
            加号已整理: !!input.actionOrders, 私聊语音键位置: input.voiceInMenuOnly ? '仅在＋菜单' : '输入框和＋菜单' },
        共用心象提示词模式: os.userProfile?.thinkingChainPrompt?.mode === 'replace' ? '替换默认提示词' : '追加',
        全局记忆服务: {
            副API: { ...endpointFields(effectiveMemoryLight), 输出上限: effectiveMemoryLight.maxTokens ?? '按任务默认', 来源: isBlankApiSlot(memoryPalaceConfig.lightLLM) ? '回退主对话' : '独立配置' }, Embedding: endpointFields(memoryPalaceConfig.embedding),
            重排开关: !!memoryPalaceConfig.rerank?.enabled,
            重排额外名额: memoryPalaceConfig.rerank?.enabled ? Math.max(1, Math.min(20, memoryPalaceConfig.rerank.topN ?? 5)) : undefined,
            远程向量: os.remoteVectorConfig?.enabled ? (os.remoteVectorConfig.initialized ? '已配置' : '待验证') : '关闭',
            手动分步维护: memoryPalaceConfig.manualMaintenance === true,
            // 与记忆宫殿里那条提示同一个判断；开着分步维护时本来就不自动整理
            有角色因无法连接后台而暂停自动整理: !memoryPalaceConfig.manualMaintenance && isBackgroundCloudGenStalled(),
        },
        实时感知: { 天气开关: !!realtimeConfig.weatherEnabled, 热点开关: !!realtimeConfig.newsEnabled },
        // 减弱模糊：「自动」= 开关没开，但浏览器（Firefox）或系统「减弱透明度」已经关掉了毛玻璃。
        外观: { 深色模式: !!os.theme.darkMode, 减弱模糊: reducedBlurSetting(), 时光契约与桌面日历: resolveTimeContractTheme(os.theme.scheduleAppTheme), 桌面组件: launcherWidgetSummary(os.theme), 写了系统样式: typeof os.theme.systemCustomCss === 'string' && !!os.theme.systemCustomCss.trim() },
        // 设置 → 使用提醒：连续使用每满 2 小时弹窗提醒一次。只有 iOS 安装包有这个开关。
        ...(IS_IOS_PACKAGE ? { 连续使用提醒: isUsageReminderEnabled() } : {}),
        // 设置 → 备份与恢复 → 自动备份。只有 iOS 安装包有；「怎么没自动备份」先看开没开、上次结果。
        ...(IS_IOS_PACKAGE ? { 自动备份: autoBackupHelpSummary() } : {}),
        // 设置 → 备份与恢复 → 本地文件的两个开关。「导入后 API 密钥是空的」先看导出那台设备当时开没开。
        文件导出: (() => { const prefs = readBackupPreferences(); return { 包含API密钥: prefs.includeApiKeys, 包含主动消息后端连接: prefs.includeBackendConnection }; })(),
        // 设置 → 应用锁。「角色说锁了却没锁上」先看名单空不空、有几个角色开了开关。
        应用锁: {
            可被锁的App数: appLockSettings.apps.length, 联系人聊天窗口: appLockSettings.chat,
            同时锁定电话: appLockSettings.chatAlsoCall, 同时锁定见面: appLockSettings.chatAlsoDate,
            允许上锁的角色数: os.characters ? os.characters.filter(c => c.appLockEnabled === true).length : '未能读取',
            正在生效的锁数: activeAppLocks(readAppLocks(), Date.now()).length,
            // 锁定手机：「角色说锁了手机却没锁上」先看连没连、密钥还有没有效
            Latch: latch ? latch.invalid ? '密钥已失效' : '已连接' : '未连接', Latch白名单预设数: latch?.presets.length ?? 0,
        },
        // 应用管理 → 内置应用。「图标不见了」「角色不去彼方了」先看是不是停用了。
        已停用的内置应用: INSTALLED_APPS.filter(app => isAppDisabled(app.id)).map(app => app.name),
        // 应用管理 → 自定义 App。
        自定义App: customAppSummary(),
        主动消息全局: globalPush ? {
            总开关: isAmsg2GloballyEnabled(globalPush), Worker地址已填: !!globalPush.workerUrl?.trim(),
            // 设置 → 大陆连接优化。只说各项开没开、令牌填没填，不带令牌本身。
            大陆连接优化: {
                ...Object.fromEntries(relayFeaturesInPackage().map(item => [item.name, item.id === 'amsg2' ? !!globalPush.useRelay : !!globalPush.relayFeatures?.[item.id]])),
                令牌已填: !!globalPush.relayToken?.trim(),
            },
            // 「功能总览 → 云端生成」里的开关；私聊那一行就是全局即时对话开关。
            云端生成: {
                私聊: isInstantChatSwitchedOn(globalPush),
                ...Object.fromEntries(CLOUD_GEN_SWITCHES.map(({ key, label, silent }) => {
                    const switches = resolveCloudGenFeatureSwitches(globalPush, key);
                    return [label, silent ? switches.enabled : { 云端生成: switches.enabled, 完成时通知: switches.notify, 不再提醒: isCloudGenHintOff(key) }];
                })),
            },
        } : '未能读取',
        指定角色设置: char ? {
            聊天头像: avatarLayout?.chatAvatarLayoutManual ? {
                规则: '已手动选择',
                位置: avatarLayout.chatAvatarPlacement === 'above_group' ? '每轮气泡上方' : '气泡旁',
                显示: avatarLayout.chatAvatarVisibility === 'hide_both' ? '全部隐藏'
                    : avatarLayout.chatAvatarVisibility === 'hide_ai' ? '隐藏角色侧'
                    : avatarLayout.chatAvatarVisibility === 'hide_user' ? '隐藏我的' : '全部显示',
            } : { 规则: '按当前装扮显示' },
            生活记录总开关: char.lifeRecordEnabled === true,
            待办分项开关: char.lifeRecordTodoEnabled !== false,
            生活记录分项开关: {
                饮食: char.lifeRecordDietEnabled !== false, 饮水: char.lifeRecordWaterEnabled !== false,
                睡眠: char.lifeRecordSleepEnabled !== false, 锻炼: char.lifeRecordExerciseEnabled !== false,
                生理期: char.lifeRecordPeriodEnabled !== false, 药盒: char.lifeRecordMedEnabled !== false,
                记账: char.lifeRecordExpenseEnabled !== false, 自定义: char.lifeRecordCustomEnabled !== false,
            },
            日程与情绪: isScheduleFeatureOn(char) ? { 风格: char.scheduleStyle === 'mindful' ? '意识系' : '生活系', 生成方式: isScheduleManual(char) ? '手动' : '自动', 今天停止过生成: isScheduleStoppedToday(char) } : '关闭',
            对话来源: char.dialogueApi ? '角色独立 API' : '跟随全局',
            对话配置: { ...endpointFields(chatApi), 接口: llmApiType(chatApi), 流式: !!chatApi.stream, 输出上限: dialogueMaxTokens(chatApi), 推理强度: describeReasoningEffort(chatApi.reasoningEffort) },
            记忆宫殿: !!char.memoryPalaceEnabled, 全自动记忆开关: !!char.autoArchiveEnabled,
            因无法连接后台而暂停自动整理: !memoryPalaceConfig.manualMaintenance && isBackgroundCloudGenStalled(char.id),
            原文范围: mode === 'adaptive' ? '自适应' : '手动', 手动条数: mode === 'manual' ? clampManualContextLimit(char.contextLimit) : undefined,
            整理节奏: resolveMemoryPalaceWaterline(char.memoryPalaceWaterline), 小眼睛开启月份数: char.activeMemoryMonths?.length ?? 0,
            允许按月查阅: char.monthlyRecallEnabled !== false, 挂载世界书数: char.mountedWorldbooks?.length ?? 0,
            通话翻译: char.callVoiceLang ? VOICE_LANGUAGE_OPTIONS.find(item => item.value === char.callVoiceLang)?.label || '自定义' : '关闭',
            角色构图: { 同行: normalizePlacement(char.companionAvatar?.callPlacements?.companion), 视频通话: normalizePlacement(char.companionAvatar?.callPlacements?.video) },
            ...(char.videoAvatar?.format === 'live2d' ? {
                当前Live2D自制动作数: countAuthoredLive2DMotions(char.videoAvatar),
                当前Live2D触摸校准: {
                    已归纳分组数: char.videoAvatar.touchGroups?.length ?? 0,
                    已分配部件数: char.videoAvatar.touchBindings?.length ?? 0,
                    手画区域数: char.videoAvatar.touchRegions?.length ?? 0,
                },
            } : {}),
            停用的挂载世界书数: char.mountedWorldbooks?.filter(book => book.disable || book.bookDisabled).length ?? 0,
            // 条目只在设定的场景里生效；「某个 App 里世界书没起作用」先看这里。
            限定了启用场景的世界书数: char.mountedWorldbooks?.filter(book => book.scenes != null).length ?? 0,
            私聊主动发语音: char.chatVoiceEnabled === true,
            鱼声单独选择模型: !!char.voiceProfile?.fishModel?.trim(),
            MiniMax指定合成模型: !!char.voiceProfile?.model?.trim(),
            桌宠隐藏部位: hiddenFeatureNames(pet),
            ...(pet && typeof pet === 'object' && !Array.isArray(pet) ? {
                桌宠眼睛透过头发: !legacyPet && pet.eyesOverHair === true,
                桌宠眉毛透过头发: typeof pet.version === 'number' && pet.version >= 19 && pet.eyesOverHair === true,
                桌宠后发浅色: !legacyPet && pet.rearHairLight === true,
                桌宠基础头皮: supportsHairBase(pet) && pet.hairBase !== false,
            } : {}),
            私聊表情看图: !!char.stickerVision, 心象显示: !!char.showThinkingChain, 双语: translated ?? '未能读取', HTML卡片: !!char.htmlModeEnabled,
            心象提示词范围: thinking?.scope === 'character' ? '仅当前角色' : '所有角色（共用）',
            心象提示词模式: thinking?.mode === 'replace' ? '替换默认提示词' : '追加',
            时间感知: char.timeAwarenessEnabled !== false, 主动消息角色开关: char.activeMsg2Config?.enabled === true,
            // 「TA 从来不打电话」先看这里：跟随默认时看通话偏好里的总开关。
            主动来电: char.proactiveCall === 'allow' ? '允许' : char.proactiveCall === 'deny' ? '不允许' : `跟随默认（${loadCallPreferences().proactiveCallDefault ? '允许' : '不允许'}）`,
            允许邀请见面: char.meetInviteEnabled === true,
            应用锁: { 允许上锁: char.appLockEnabled === true, 允许主动上锁: char.appLockProactive === true },
            陪伴默认体验: {
                行动选择: char.dateActionChoicesEnabled === true,
                文风: dateOption(char.dateStyleConfig?.style, ['cinematic', 'plain', 'lyrical', 'playful', 'intense', 'syrup', 'dark_comedy', 'suspense', 'drama', 'slice_of_life'], 'cinematic'),
                基调: dateOption(char.dateStyleConfig?.tone, ['character', 'daily_warm', 'push_pull', 'direct_affection'], 'character'),
                人称: dateOption(char.dateStyleConfig?.pov, ['third-name', 'third-you', 'first-you'], '随角色'), 深挖: char.dateStyleConfig?.digDeeper !== false,
                场景已设: !!char.dateStyleConfig?.sceneSeed?.trim(), 补充已设: !!char.dateStyleConfig?.extra?.trim(),
                完整体验预设数: char.dateExtraPresets?.filter(p => p.experience).length || 0,
                旧补充预设数: char.dateExtraPresets?.filter(p => !p.experience).length || 0,
                作用范围: '角色默认；入口可为本场临时覆盖，不包含本场临时内容',
            },
            见面设置: {
                观测协议: {
                    开启: char.dateObserve?.enabled === true,
                    样式: dateOption(char.dateObserve?.style, ['hologram', 'ink', 'neon', 'crystal', 'terminal'], 'hologram'),
                    启用的基础维度数: (['time', 'place', 'state', 'detail'] as const).filter(key => char.dateObserve?.fields?.[key]?.enabled !== false).length,
                    启用的自定义维度数: char.dateObserve?.custom?.filter(field => field.enabled !== false && field.label?.trim()).length || 0,
                },
                离开提醒: { 开启: char.dateLeaveReminder?.enabled === true, 等待分钟: resolveDateLeaveDelayMinutes(char) },
                背景已设: !!char.dateBackground,
                入口背景已设: !!char.dateEntryBackground,
                套装数: (char.dateSkinSets?.length || 0) + 1,
                当前套装: char.dateSkinSets?.some(skin => skin.id === char.activeSkinSetId) ? '自定义套装' : '默认立绘',
                自定义情绪数: char.customDateSprites?.length || 0,
                阅读样式: dateOption(char.dateAppearance?.preset, ['none', 'novel', 'paper', 'night'], 'none'),
                只显示头像: char.dateAvatarOnly === true,
                浅色阅读: char.dateLightReading === true, 阅读头像: char.dateReadingShowAvatars === true,
                语音播放: char.dateVoiceEnabled === true, 见面时间感知: char.dateTimeAwarenessEnabled !== false,
            },
        } : '本轮只提供所有角色共用的设置。需要查看某个角色的设置时，点「询问配置」里的「指定角色」，再选择角色。',
    };
}

export type HelpDeskSettings = Awaited<ReturnType<typeof readHelpDeskSettings>>;
