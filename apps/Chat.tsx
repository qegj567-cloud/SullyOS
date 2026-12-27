import ChatRecordManager from '../components/chat/ChatRecordManager';
import { buildChatRerollPrompt } from '../utils/chatRerollPrompt';
import { findAppLock, readAppLocks } from '../utils/appLock';
import { clearLocationPin } from '../utils/userLocation';
import {avatarFrameLayer} from '../utils/avatarFrameTarget';
import ChatRuntimeStyle from '../components/chat/ChatRuntimeStyle';
import { ChatSubtitleLayer } from '../components/chat/ChatSubtitleLayer';
import { readChatTranslationStyle, readSubtitleSettings, saveSubtitleSettings, type ChatTranslationStyle } from '../utils/chatTranslationStyle';
import { isSavedFontId } from '../utils/fontLibrary';
import { subscribePageForeground } from '../utils/pageForeground';
import {homePhoneAppearance,HOME_PHONE_BUBBLES} from './room3d/homePhoneAppearance';

import { publishReplyDisplay, stopReplyRuns } from '../utils/chatReplyCancellation';
import { usePetChatView } from '../utils/desktopPet/chatActivity';
import { stopInstantChat } from '../utils/amsgInstantChat';
import {resolvePsycheAppearance} from '../utils/psycheAppearance';
import { readThinkingTranslation, translateThinkingMessage } from '../utils/thinkingTranslation';
import { isRunnableLlmApi, resolveAuxiliaryApi } from '../utils/apiSlots';
import { resolveDialogueApi } from '../utils/characterApi';
import { startsNewTimeSegment } from '../utils/chatMessageGrouping';
import ChatMessageRows from '../components/chat/ChatMessageRows';
import StickerLibrary from '../components/chat/StickerLibrary';
import EmojiExportDialog from '../components/chat/EmojiExportDialog';
import BlobRefStyle from '../components/chat/BlobRefStyle';
import React, { useState, useEffect, useRef, useLayoutEffect, useMemo, useCallback, useSyncExternalStore } from 'react';
import ChatSendProgress from '../components/chat/ChatSendProgress';
import { getChatSendProgress, subscribeChatSendProgress, cancelChatSendProgress } from '../utils/chatSendProgress';
import { createPortal } from 'react-dom';
import { useOS } from '../context/OSContext';
import { DB } from '../utils/db';
import { isVisibleChatMessage } from '../utils/chatMessageVisibility';
import { chatCharacterDisplayName } from '../utils/characterRemark';
import { useChatDecorationViewport, useChatViewportAnchor } from '../utils/useChatViewportAnchor';
import { hasDecorationMotion } from '../utils/chatDecorationViewport';
import { AppID, CharacterProfile, Message, MessageType, MemoryFragment, Emoji, EmojiCategory, DailySchedule, ScheduleSlot } from '../types';
import { processImageToBlob } from '../utils/file';
import { imageFailure } from '../hooks/useImagePicker';
import { extractContent, safeFetchJson } from '../utils/safeApi';
import { throwIfAborted } from '../utils/abortSignal';
import { describeGenerationError, getGenerationState, runGeneration, type GenerationTurn } from '../utils/generationRuns';
import { useGeneration, useGenerationsSettled, type GenerationView } from '../hooks/useGeneration';
import { translateVoiceText } from '../utils/voiceTranslation';
import { voiceTranslationKey } from '../components/chat/VoiceTranslationStatus';
import { isOutputLimitReason, outputLimitShortMessage, readFinishReason } from '../utils/outputLimit';
import { buildChatFineTuneCss, mergeChatFineTune } from '../utils/chatFineTuneCss';
import TokenImg from '../components/os/TokenImg';
import { subscribeCloudGenJobs, updateCloudGenJob } from '../utils/cloudGen/registry';
import { getScheduleCloudJob, isScheduleFeatureOn, isScheduleGeneratingFor, requestDailySchedule, scheduleStopper, scheduleSubject, SCHEDULE_LANDED_EVENT, subscribeScheduleGenerating, type ScheduleLandedEventDetail } from '../utils/scheduleGenerator';
import { CONTRACT_APPOINTMENTS_CHANGED } from '../utils/contractAppointments';
import { editDailyScheduleSlot, getDailyScheduleForChar, updateShownSchedule } from '../utils/dailySchedule';
import { isScheduleManual } from '../utils/scheduleFeature';
import { getScheduleDateKey } from '../utils/scheduleTime';
import { useLlmRetryNotice } from '../hooks/useLlmRetryNotice';
import { useLocalDateKey } from '../hooks/useLocalDateKey';
import { resolveCharTimeZone } from '../utils/timezone';
import { generateSlotTheater, isSameSlot, THEATER_KEY_PREFIX, theaterGenerationKey, withLatestTheater } from '../utils/theaterGenerator';
import TheaterPlayer from '../components/schedule/TheaterPlayer';
import { buildSARMemoryBoundaryInstruction, formatMessageWithTime, normalizeMessageContent } from '../utils/messageFormat';
import { getRoomLabel, ROOM_COLORS, ROOM_TEXT_COLORS, type MemoryRoom } from '../utils/memoryPalace/types';
import { XhsMcpClient, extractNotesFromMcpData, normalizeXhsLiteDetail } from '../utils/xhsMcpClient';
import { extractWebpageContent, detectFirstUrl, detectXhsShortUrl, extractXhsShareTitle, isXhsUrl, extractXhsNoteLink, expandShortUrl, type ExtractedWebpage } from '../utils/webpageExtractor';
import { isVideoShareUrl, parseVideoShareUrl } from '../utils/videoParser';
import { isDevDebugAvailable } from '../utils/devDebug';
import { isImageValue, migrateDataUrlToRef, putImageBlob, putImageBlobDeduped, useBlobRefUrl } from '../utils/blobRef';
import { buildReplySnapshotContent } from '../utils/applyAssistantPostProcessing';
import { readableChatMessageText } from '../utils/chatMessageSearch';
import { mergeLifeRecordReview, resolveLifeRecordCard } from '../utils/lifeRecords';
import { isMcdConfigured } from '../utils/mcdMcpClient';
import { isMcdActivatedInMessages, MCD_ACTIVATE_TRIGGER, MCD_DEACTIVATE_TRIGGER } from '../utils/mcdToolBridge';
import { isLuckinConfigured } from '../utils/luckinMcpClient';
import { setLuckinSessionLocation } from '../utils/luckinLocation';
import { isLuckinActivatedInMessages, LUCKIN_ACTIVATE_TRIGGER, LUCKIN_DEACTIVATE_TRIGGER } from '../utils/luckinToolBridge';
import MessageItem, { ThinkingChainBlock } from '../components/chat/MessageItem';
import McdMiniApp from '../components/mcd/McdMiniApp';
import LuckinMiniApp from '../components/luckin/LuckinMiniApp';
import LuckinLocationModal from '../components/luckin/LuckinLocationModal';
import LuckinHelpModal from '../components/luckin/LuckinHelpModal';
import { PRESET_THEMES, DEFAULT_ARCHIVE_PROMPTS } from '../components/chat/ChatConstants';
import { resolveChatTheme } from '../utils/groupChat/theme';
import ChatHeader from '../components/chat/ChatHeaderShell';
import {useChatTailProfileGesture} from '../hooks/useChatTailProfileGesture';
import ChatCharacterProfile from '../components/chat/ChatCharacterProfile';
import CharacterEntryTransition from '../components/chat/CharacterEntryTransition';
import {resolveDecorationTheme} from '../utils/chatDecoration';
import {DecorationTab} from '../components/chat/ChatDecorationPanel';
import {ChatTrialControls, type ChatDecorationTrial} from '../components/chat/ChatDecorationTrial';
import ChatAppearanceWardrobe from '../components/chat/ChatAppearanceWardrobe';
import {ElementPickOrigin, usePickReopen} from '../utils/elementPickSession';
import ChatInputArea from '../components/chat/ChatInputArea';
import { tapArea } from '../components/chat/tapArea';
import ConfirmDialog from '../components/os/ConfirmDialog';
import Checkbox from '../components/os/Checkbox';
import SelfHarmNoticeCard from '../components/chat/SelfHarmNoticeCard';
import { useSelfHarmNotice } from '../hooks/useSelfHarmNotice';
import { IS_IOS_PACKAGE, packageHas } from '../utils/iosPackage';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import { claimLargeImageRoundNotice, LARGE_IMAGE_ROUND_NOTICE } from '../utils/chatImageBudget';
import { loadChatInputPreferences, saveChatInputPreferences } from '../utils/chatInputPreferences';
import InstantChatRouteNotice from '../components/chat/InstantChatRouteNotice';
import { loadMusicPlaybackSnapshot } from '../context/MusicContext';
import { acquireChatReply } from '../utils/chatReplyLock';
import { archivedDayMemoryId, landArchivedDay } from '../utils/chatArchive';
import { assertVectorizeSucceeded } from '../utils/vectorizeFailure';
import { getReplacedReplyIds, subscribeReplacedReplies } from '../utils/chatReplyReplacement';
import { getThinkingChainSettings } from '../utils/thinkingChainPrompt';
import { recordRecallReceipt } from '../utils/memoryPalace/recallReceipts';
import { acceptRevision, trailingModelReply, type TurnPreview } from '../utils/chatTurnRevision';
import { isModelReply } from '../utils/customApps/chatMessage';
import { previewTurnRevision } from '../utils/chatTurnGeneration';
import MemoryRepairPortal, {type CalibrationTab} from '../components/chat/MemoryRepairPortal';
import FavoritesPortal from '../components/chat/VoiceFavoritesPortal';
import { appShortcutLaunch, useAppShortcut } from '../utils/appShortcutLaunch';
import ForwardTargetModal from '../components/chat/ForwardTargetModal';
import ChatModals from '../components/chat/ChatModals';
import ChatHistoryCleanupModal from '../components/chat/ChatHistoryCleanupModal';
import ChatHistorySearch from '../components/chat/ChatHistorySearch';
import { ChatHistoryEdge, ChatHistoryReturnBar } from '../components/chat/ChatHistoryWindowBar';
import type { ChatCleanupPlan } from '../utils/chatHistoryCleanup';
import Modal from '../components/os/Modal';
import MemoryContextSelfCheck from '../components/chat/MemoryContextSelfCheck';
import ActiveMsg2SettingsModal from '../components/chat/ActiveMsg2SettingsModal';
import AwayMessageSettingsModal from '../components/chat/AwayMessageSettingsModal';
import { cancelCloudAwayTasks } from '../utils/awayMessage';
import ThinkingChainSettingsModal from '../components/chat/ThinkingChainSettingsModal';
import ScheduleChangeNotice from '../components/chat/ScheduleChangeNotice';
import { useChatAI } from '../hooks/useChatAI';
import { pickVoiceHydrationTargets, readChatRefreshTail } from '../utils/chatPerfHelpers';
import { useChatAutoReply } from '../hooks/useChatAutoReply';
import { useChatDraft } from '../hooks/useChatDraft';
import { cleanTextForTts, parseVoiceOutput } from '../utils/minimaxTts';
import { collectVoiceBatchSubtitle, isPoisonedVoiceSubtitle } from '../utils/voiceSubtitle';
import {
    canSynthesizeSpeech,
    characterHasVoice,
    cleanTextForTtsProvider,
    providerUsesRawVoiceMarkup,
    stripTtsMarkupForDisplay,
    synthesizeSpeechDetailed,
} from '../utils/ttsRouter';
import { playVoiceAudio, primeVoiceAudio, stopVoiceAudio, voicePlaybackErrorMessage, shouldAutoGenerateVoice, shouldAutoPlayGeneratedVoice } from '../utils/voicePlayback';
import { useStreamingVoice } from '../hooks/useStreamingVoice';
import StreamingVoiceBar from '../components/voice/StreamingVoiceBar';
import type { StoredMessageVoice, TtsAudioSource } from '../utils/messageVoiceStorage';
import { streamElevenLabsSpeech, type StreamedVoice } from '../utils/elevenLabsStream';
import { voiceLanguageAnalyticsValue, voiceLanguagePromptLabel } from '../utils/voiceLanguage';
import { fetchBlobForShare, shareOrDownloadBlob } from '../utils/shareExport';
import { CollaborationStore } from '../features/collaboration/store';
import { resolveTtsProvider } from '../utils/ttsProvider';
import { unlockWhiteboxAudio } from '../utils/whiteboxSound';
import { useChatNotificationSound } from '../hooks/useChatNotificationSound';
import { registerChatReader } from '../utils/chatUnread';
import { normalizeTranslationLangLabel, isTranslationLangPreset } from '../utils/translationLang';
import { trackDiaryEvent, trackEvent, noteMessageSent } from '../utils/analytics';
import { markAmsgStateDirty, markAmsgStateDirtyForAll } from '../utils/amsgStateSync';
import { CUSTOM_APP_CHAT_CHANGED_EVENT } from '../utils/customApps/writes';
import { AMSG_INSTANT_CHAT_PENDING_EVENT, AMSG_INSTANT_CHAT_PENDING_LS_KEY, getInstantChatPending } from '../utils/amsgInstantChat';
import { resolveSARModuleSpeechSource } from '../utils/vrWorld/sarModuleRuntime';
import {
    VOICE_FAVORITES_CHANGED_EVENT,
    getVoiceFavorite,
    listVoiceFavorites,
    removeVoiceFavorite,
    saveVoiceFavorite,
} from '../utils/voiceFavorites';
import {
    CONTENT_FAVORITES_CHANGED_EVENT,
    contentFavoriteIdForMessage,
    listContentFavorites,
    removeContentFavoriteById,
    saveMessageContentFavorite,
    saveConversationContentFavorite,
} from '../utils/contentFavorites';
import { SCHEDULE_CHANGE_EVENT, type ScheduleChangeEventDetail } from '../utils/scheduleChange';
import {
    CONTEXT_RANGE_POLICY_VERSION,
    computeContextRangeSnapshot,
    countMessagesFrom,
    getMemoryPalaceHighWaterMarkForContext,
    loadCharacterContextRange,
    resolveContextRangeMode,
    type ContextRangeMode,
} from '../utils/chatContextRange';
import { mergeRecentMessages } from '../utils/chatHistoryWindow';
import { useLocalBackHandler } from '../hooks/useLocalBackHandler';
import { useChatHistoryWindow, type JumpSourcePage } from '../hooks/useChatHistoryWindow';
import type { CollaborationTransferMessage } from '../features/collaboration/types';
import type { CollaborationInstallableArtifact } from '../features/collaboration/types';
import {
    installableToCharacterPatch,
    installableToChatTheme,
    installableToLauncherWidget,
    installableToCustomAppPackage,
    installableToThemePatch,
    installableToWorldbooks,
    installableCss,
    validateInstallableArtifact,
} from '../features/collaboration/makers';
import { confirmImportedCss } from '../utils/importedCssGate';
import { resolveWorldbookCategoryMeta, upsertMountedWorldbooks } from '../utils/worldbook';

const CollaborationWindow = React.lazy(() => import('../features/collaboration/CollaborationWindow'));


/** 即时对话那一轮回复「推送陆续到齐」的宽限时间，也就是自动合成的补扫窗口有多长（见下面的 auto-TTS effect）。 */
const INSTANT_VOICE_SCAN_WINDOW_MS = 30_000;

// 确认框正文是一次性交出去的节点，勾选状态只能放在自己的组件里
function DontRemindAgain({ onChange }: { onChange: (next: boolean) => void }) {
    const [checked, setChecked] = useState(false);
    return <Checkbox checked={checked} label="不再提示" onChange={next => { setChecked(next); onChange(next); }} />;
}

export interface HomePhoneChatProps {characterId:string;getContext:()=>string;onBack:()=>void}
/** 带上哪一天、哪种风格：昨天那轮还没结束时，今天这轮照样能发起。 */
const scheduleGenerationKey = (char: CharacterProfile | undefined) => 'chat:schedule:' + (char ? `${char.id}:${scheduleSubject(getScheduleDateKey(char), char)}` : '');
const SCHEDULE_GENERATING_LABEL = '正在生成今日日程';

const Chat: React.FC<{homePhone?:HomePhoneChatProps}> = ({homePhone}) => {
    const playChatNotificationSound = useChatNotificationSound();
    const { appearancePresets = [], isLocked } = useOS();
    const osAppearanceFonts = useMemo(() => appearancePresets.flatMap(preset => preset.theme.customFont?.startsWith('data:')
        ? [{ name: preset.name, source: preset.theme.customFont }] : []), [appearancePresets]);
    const { activeApp, characters, activeCharacterId: osActiveCharacterId, setActiveCharacterId, addCharacter, updateCharacter, updateUserProfile, apiConfig, updateApiConfig, apiPresets, availableModels, addApiPreset, closeApp, openApp, customThemes, addCustomTheme, removeCustomTheme, worldbooks, addWorldbook, updateTheme, saveAppearancePreset, addToast, showError, userProfile, lastMsgTimestamp, groups, characterGroups, clearUnread, unreadMessages, realtimeConfig, memoryPalaceConfig, updateMemoryPalaceConfig, remoteVectorConfig, theme: baseOsTheme, openDateWithChar, openAppManagerToInstall } = useOS();
    const wardrobeCharacter = characters.find(c=>c.id===osActiveCharacterId) || characters[0];
    const [trial,setTrial] = useState<(ChatDecorationTrial & {ownerId:string}) | null>(null);
    // 装扮试用能换一个角色预览聊天；那个角色的窗口被锁着时不给预览，否则锁被绕过、未读也会被清掉。
    const liveTrial = !homePhone && activeApp===AppID.Chat && trial?.ownerId===wardrobeCharacter?.id && characters.some(c=>c.id===trial?.characterId) && !findAppLock(readAppLocks(),'chat',trial.characterId,Date.now()) ? trial : null;
    const activeCharacterId=homePhone?.characterId??liveTrial?.characterId??osActiveCharacterId;
    const savedCharacter = characters.find(c=>c.id===activeCharacterId) || characters[0];
    const char = useMemo(()=>liveTrial && savedCharacter ? {...savedCharacter,...liveTrial.patch} : savedCharacter,[savedCharacter,liveTrial]);
    const sendProgress = useSyncExternalStore(subscribeChatSendProgress, () => getChatSendProgress(activeCharacterId), () => null);
    const osTheme = useMemo(()=>homePhone?homePhoneAppearance(baseOsTheme):resolveDecorationTheme(baseOsTheme,char),[baseOsTheme,char,!!homePhone]);
    const localDateKey = useLocalDateKey();

    // 记忆宫殿高水位（用于清空聊天时的安全检查）
    const getMemoryPalaceHWM = useCallback(async (charId: string): Promise<number> => {
        try {
            const { getMemoryPalaceHighWaterMark } = await import('../utils/memoryPalace/pipeline');
            return getMemoryPalaceHighWaterMark(charId);
        } catch { return 0; }
    }, []);
    const [loadedMessages, setMessages] = useState<Message[]>([]);
    // 正在重新生成的那一轮：旧回复还在库里，新回复到齐前先不画；停止或失败后它自己回来。
    const replacedReplyKey = useSyncExternalStore(subscribeReplacedReplies, () => getReplacedReplyIds(activeCharacterId).join());
    const messages = useMemo(() => {
        if (!replacedReplyKey) return loadedMessages;
        const hidden = new Set(replacedReplyKey.split(',').map(Number));
        return loadedMessages.filter(message => !hidden.has(message.id));
    }, [loadedMessages, replacedReplyKey]);
    // 即时对话：这一轮已经交给云端、还没等到回复。它跟 isTyping 不一样——生成不在这台
    // 设备上跑，所以要扛得住关页面重开（记录落在 localStorage，见 amsgInstantChat）。
    const [instantChatPending, setInstantChatPending] = useState(false);
    const [totalMsgCount, setTotalMsgCount] = useState(0);
    const [visibleCount, setVisibleCount] = useState(30);
    const scrollRef = useRef<HTMLDivElement>(null);
    const historyWindow = useChatHistoryWindow(scrollRef);
    const browsingHistory = historyWindow.range !== null;
    // 查找页、收藏页跳到原消息后留在原处隐藏着，「返回」时关键词、结果和滚动位置都还在。
    const [searchPage, setSearchPage] = useState<JumpSourcePage>('closed');
    const [favoritesPage, setFavoritesPage] = useState<JumpSourcePage>('closed');
    /** 离开旧消息窗口：两个等着返回的页面一起关掉。 */
    const closeHistoryWindow = useCallback(() => {
        historyWindow.close();
        setSearchPage('closed');
        setFavoritesPage('closed');
    }, [historyWindow.close]);
    // 角色切换/进入时的缓入开关：先 false（透明），下一帧转 true，靠 CSS transition 平滑淡入。
    // 初值 false 让首次打开也是淡入、且不会有"先显示再变透明"的闪烁。
    // 角色切换「登场」过场是否显示。切换/进入角色时由 useLayoutEffect 在绘制前置真，覆盖住加载、避免闪到新聊天。
    const [showEntry, setShowEntry] = useState(false);
    // hideBeforeMessageId 不在视觉层过滤：用户依旧能往上翻到旧消息，只是 LLM 拉不到。
    // 真正想从聊天记录里抹掉，应该走"删除"。
    const chatDisplayMessages = useMemo(
        () => messages.filter(message => isVisibleChatMessage(message, !!char?.hideSystemLogs)),
        [messages, char?.id, char?.hideSystemLogs],
    );
    useEffect(() => { historyWindow.syncTotal(chatDisplayMessages.length); }, [chatDisplayMessages.length, historyWindow.syncTotal]);
    const displayMessages = useMemo(
        () => historyWindow.range
            ? chatDisplayMessages.slice(historyWindow.range.start, historyWindow.range.end)
            : chatDisplayMessages.slice(-visibleCount),
        [chatDisplayMessages, visibleCount, historyWindow.range],
    );
    const draft = useChatDraft(activeCharacterId);
    const setInput = draft.set;
    const [showPanel, setShowPanel] = useState<'none' | 'actions' | 'emojis' | 'chars' | 'voice'>('none');
    const [collaborationOpen, setCollaborationOpen] = useState(false);
    const [collaborationPreviewAssetId, setCollaborationPreviewAssetId] = useState<string | null>(null);
    const [calibrationTab, setCalibrationTab] = useState<CalibrationTab>('memory');
    const [memoryRepairOpen, setMemoryRepairOpen] = useState(false);
    const [profileCharacterId, setProfileCharacterId] = useState<string | null>(null);
    const [profileTabOnOpen, setProfileTabOnOpen] = useState<'当前' | '日程'>('当前');
    // 「选择元素」从本角色的装扮页出发，选完回来重新打开它；草稿由装扮页各层自己取回
    const pickRound = usePickReopen(AppID.Chat, origin => !homePhone && origin.characterId === wardrobeCharacter?.id, () => {
        setShowPanel('none'); setProfileCharacterId(null); setDecorationTab('library'); setModalType('chrome-css');
    });
    
    // Emoji State
    const [emojis, setEmojis] = useState<Emoji[]>([]);
    const [categories, setCategories] = useState<EmojiCategory[]>([]);
    const [activeCategory, setActiveCategory] = useState<string>('default');
    const [newCategoryName, setNewCategoryName] = useState('');
    const [emojiExport, setEmojiExport] = useState<{ emojis: Emoji[]; title: string } | null>(null);
    const [stickerManager, setStickerManager] = useState<{startImport?:string}|null>(null);
    const [newEmojiName, setNewEmojiName] = useState(''); // 表情包重命名输入框

    const lastMsgIdRef = useRef<number | null>(null);
    // 最新图片在移动端异步解码后会把消息列表继续向下撑开。记录这一条，等真实高度
    // 确定后再补一次贴底；用户一旦主动向上翻，就清掉它，绝不抢滚动位置。
    const pendingMediaAutoScrollIdRef = useRef<number | null>(null);
    const scrollThrottleRef = useRef(0);
    const visibleCountRef = useRef(30);
    const pendingFavoriteJumpRef = useRef<{ charId: string; messageId: number } | null>(null);
    const activeCharIdRef = useRef(activeCharacterId);
    // 流式预览接棒过的正式消息在当前会话内始终跳过入场动画，避免后续 DB 刷新时动画类又被加回来。
    const streamPreviewHandoverIdsRef = useRef<ReadonlySet<number>>(new Set());
    const registerStreamPreviewHandover = useCallback((charId: string, messageIds: number[]) => {
        if (activeCharIdRef.current !== charId || !messageIds.length) return;
        const next = new Set(streamPreviewHandoverIdsRef.current);
        messageIds.forEach(id => next.add(id));
        streamPreviewHandoverIdsRef.current = next;
    }, []);
    const charRef = useRef<typeof char>(null as any);
    // 白框提示音：记录当前角色"见过的最大消息 ID" + "上一条气泡到达时刻"，一轮回复只在首条气泡响一次。
    // 用 max-id 基线天然免疫：切角色/进入(先记基线不播)、翻旧历史(末尾 ID 变小不响)、自己发消息(role≠assistant 不响)。
    // lastAt 做回合去重：ta 一轮回复拆成多条气泡逐条下发（间隔 ≤2s），距上一条气泡 >3s 才算新回合、才响。
    const soundSyncRef = useRef<{ charId: string | null; maxId: number | null; lastAt: number | null }>({ charId: null, maxId: null, lastAt: null });
    // 回合去重阈值：气泡间最大间隔 = clamp(字数×50,500,2000)=2s，取 3s 安全合并同一轮，跨轮(LLM 延迟)一般远大于此。
    const SOUND_ROUND_GAP_MS = 3000;

    // Reply Logic
    const [replyTarget, setReplyTarget] = useState<Message | null>(null);

    const [modalType, setModalType] = useState<'none' | 'transfer' | 'chat-settings' | 'message-options' | 'edit-message' | 'delete-emoji' | 'delete-category' | 'add-category' | 'history-manager' | 'memory-line-calibration' | 'archive-settings' | 'archive-legacy-warning' | 'prompt-editor' | 'category-options' | 'category-visibility' | 'emoji-options' | 'rename-emoji' | 'rename-category' | 'schedule' | 'chrome-css' | 'chrome-sound' | 'memory-vectorize-confirm' | 'memory-vectorize-result'>('none');
    // 「聊天装扮」悬浮态：不走全屏 modal——圆气泡挂在聊天上，点开小面板边看真聊天边调。
    const [decorationTab, setDecorationTab] = useState<DecorationTab>('layout');
    // 切换角色时收掉装扮气泡：定制是 per-character 的，避免误改到下一个角色
    const [scheduleData, setScheduleData] = useState<DailySchedule | null>(null);
    const [scheduleChangeNotice, setScheduleChangeNotice] = useState<ScheduleChangeEventDetail | null>(null);
    const dismissScheduleChangeNotice = useCallback(() => setScheduleChangeNotice(null), []);
    // 小剧场（窥视演出）：正在播放的时段索引（null = 未打开），以及生成中标志
    /** 生成结束后回库里取：发起它的可能是已经卸载的那份页面，等待期间日程也可能变过。 */
    const refreshSchedule = async () => {
        const current = charRef.current;
        if (!current || !isScheduleFeatureOn(current)) return;
        try {
            const latest = await getDailyScheduleForChar(current);
            if (latest && activeCharIdRef.current === current.id) setScheduleData(latest);
        } catch (error) { console.warn('[Schedule] 刷新日程失败', error); }
    };
    const [theaterSlot, setTheaterSlot] = useState<ScheduleSlot | null>(null);
    // 播放器关掉后生成照常进行，所以按整类重读日程，不跟着打开的时段
    useGenerationsSettled(THEATER_KEY_PREFIX, refreshSchedule);
    const theaterRun = useGeneration(theaterSlot && scheduleData ? theaterGenerationKey(scheduleData, theaterSlot) : `${THEATER_KEY_PREFIX}none`);
    // 按角色判断（含云端在飞的那份）：聊天组件切角色时是复用的，共用一个标记会让下一个角色被跳过。
    const scheduleRun = useGeneration(scheduleGenerationKey(char), { onSettled: () => { void refreshSchedule(); } });
    const isScheduleGenerating = useSyncExternalStore(subscribeScheduleGenerating, () => isScheduleGeneratingFor(char), () => false);
    const [allHistoryMessages, setAllHistoryMessages] = useState<Message[]>([]);
    const [historyLoadedFor, setHistoryLoadedFor] = useState<string | null>(null);
    const [transferAmt, setTransferAmt] = useState('');
    const [transferNote, setTransferNote] = useState('');
    const [settingsContextLimit, setSettingsContextLimit] = useState(500);
    const [settingsContextRangeMode, setSettingsContextRangeMode] = useState<ContextRangeMode>('manual');
    const [settingsHideSysLogs, setSettingsHideSysLogs] = useState(false);
    const [inputPreferences, setInputPreferences] = useState(loadChatInputPreferences);
    const [settingsInputPreferences, setSettingsInputPreferences] = useState(loadChatInputPreferences);
    const [linkCardQuestion, setLinkCardQuestion] = useState<'linkCards' | 'xhsCards' | null>(null);
    const linkCardAnswer = useRef<((convert: boolean) => void) | null>(null);
    useEffect(() => () => { linkCardAnswer.current?.(false); linkCardAnswer.current = null; }, []);
    const decideLinkCard = async (kind: 'linkCards' | 'xhsCards'): Promise<boolean> => {
        const prefs = loadChatInputPreferences();
        if (prefs[kind] === false) return false;
        const notice = kind === 'xhsCards' ? 'xhsCardNoticeSeen' : 'linkCardNoticeSeen';
        if (prefs[notice]) return true;
        // A second simultaneous send keeps its text instead of replacing a pending question.
        if (linkCardAnswer.current) return false;
        return new Promise(resolve => { linkCardAnswer.current = resolve; setLinkCardQuestion(kind); });
    };
    const answerLinkCard = (convert: boolean) => {
        if (!linkCardQuestion) return;
        const notice = linkCardQuestion === 'xhsCards' ? 'xhsCardNoticeSeen' : 'linkCardNoticeSeen';
        const prefs = { ...loadChatInputPreferences(), [linkCardQuestion]: convert, [notice]: true };
        saveChatInputPreferences(prefs);
        setInputPreferences(prefs);
        setSettingsInputPreferences(prefs);
        const resolve = linkCardAnswer.current;
        linkCardAnswer.current = null;
        setLinkCardQuestion(null);
        resolve?.(convert);
    };
    const [settingsHtmlModeCustomPrompt, setSettingsHtmlModeCustomPrompt] = useState('');
    const contextSuiteAnyEnabled = memoryPalaceConfig.featureFlags?.recallRouter === true
        || memoryPalaceConfig.featureFlags?.interactionAdaptation === true
        || memoryPalaceConfig.featureFlags?.deepEngagement === true;
    const contextSuiteAllEnabled = memoryPalaceConfig.featureFlags?.recallRouter === true
        && memoryPalaceConfig.featureFlags?.interactionAdaptation === true
        && memoryPalaceConfig.featureFlags?.deepEngagement === true;
    const vectorizeRun = useGeneration('chat:vectorize:' + activeCharacterId);
    const isVectorizing = vectorizeRun.running;
    // 记忆宫殿「一键存入」：打开设置弹窗时算出待处理条数（排除热区的真实口径），处理中显示逐轮进度
    const [vectorizePendingCount, setVectorizePendingCount] = useState<number | null>(null);
    const [retainRecentForVectorize, setRetainRecentForVectorize] = useState(false);
    const [vectorizeResult, setVectorizeResult] = useState<{
        processedMessages: number;
        storedMemories: number;
        retainedMessages: number;
        waterlineAlreadyAhead: boolean;
    } | null>(null);
    const [selectedMessage, setSelectedMessage] = useState<Message | null>(null);
    const [selectedEmoji, setSelectedEmoji] = useState<Emoji | null>(null);
    const [selectedCategory, setSelectedCategory] = useState<EmojiCategory | null>(null); // For deletion modal
    const [editContent, setEditContent] = useState('');
    const archiveRun = useGeneration('chat:archive:' + activeCharacterId);
    const isSummarizing = archiveRun.running;
    const sendInputLockRef = useRef(false);
    const [showActiveMsg2Modal, setShowActiveMsg2Modal] = useState(false);
    const [showAwayMessageModal, setShowAwayMessageModal] = useState(false);
    const [showThinkingChainModal, setShowThinkingChainModal] = useState(false);
    const { requestConfirm, confirmDialog } = useConfirmDialog();
    const selfHarmNotice = useSelfHarmNotice();

    // Archive Prompts State
    const [archivePrompts, setArchivePrompts] = useState<{id: string, name: string, content: string}[]>(DEFAULT_ARCHIVE_PROMPTS);
    const [selectedPromptId, setSelectedPromptId] = useState<string>('preset_rational');
    const [editingPrompt, setEditingPrompt] = useState<{id: string, name: string, content: string} | null>(null);

    // --- Multi-Select State ---
    const [selectionMode, setSelectionMode] = useState(false);
    const [showHistoryCleanup, setShowHistoryCleanup] = useState(false);
    useEffect(() => setShowHistoryCleanup(false), [activeCharacterId]);
    const [selectedMsgIds, setSelectedMsgIds] = useState<Set<number>>(new Set());
    // 思维链是 metadata.thinkingChain，没有独立 id，所以用宿主消息 id 作为键，
    // 与 selectedMsgIds 并行存在 —— 只勾思维链时只清 metadata，宿主消息保留。
    const [selectedThinkingMsgIds, setSelectedThinkingMsgIds] = useState<Set<number>>(new Set());

    // --- Translation State (per-character) ---
    const [translationEnabled, setTranslationEnabled] = useState(() => {
        try { return JSON.parse(localStorage.getItem(`chat_translate_enabled_${activeCharacterId}`) || 'false'); } catch { return false; }
    });
    const [translateSourceLang, setTranslateSourceLang] = useState(() => {
        // Fallback to legacy global key so existing users don't lose their setting on upgrade.
        return normalizeTranslationLangLabel(localStorage.getItem(`chat_translate_source_lang_${activeCharacterId}`)
            || localStorage.getItem('chat_translate_source_lang')
            || '日本語') || '日本語';
    });
    const [translateTargetLang, setTranslateTargetLang] = useState(() => {
        return normalizeTranslationLangLabel(localStorage.getItem(`chat_translate_lang_${activeCharacterId}`)
            || localStorage.getItem('chat_translate_lang')
            || '中文') || '中文';
    });
    const [translationExpanded, setTranslationExpanded] = useState(() => {
        try { return JSON.parse(localStorage.getItem(`chat_translate_expanded_${activeCharacterId}`) || 'false'); } catch { return false; }
    });
    const [translationStyle, setTranslationStyle] = useState<ChatTranslationStyle>(() => readChatTranslationStyle(activeCharacterId));
    const [subtitleSettings, setSubtitleSettings] = useState(() => readSubtitleSettings(activeCharacterId));
    // Which messages are currently showing "译" version (toggle state only, no API calls)
    const [showingTargetIds, setShowingTargetIds] = useState<Set<number>>(new Set());

    useEffect(()=>{if(trial && (!liveTrial || modalType!=='chrome-css'))setTrial(null);},[trial,liveTrial,modalType]);
    const profileOpen = !!char && (profileCharacterId === char.id || !!liveTrial?.showProfile);
    const openCharacterProfile = useCallback(() => {
        if (!char?.id) return;
        trackEvent('打开聊天角色名片');
        setShowPanel('none');
        setProfileTabOnOpen('当前');
        setProfileCharacterId(char.id);
    }, [char?.id]);
    useEffect(() => { setProfileCharacterId(null); }, [char?.id, activeApp]);
    // 日程完成通知直达日程面板。先记下是谁的，等切换角色生效后再开：聊天被锁时这里没有挂载，解锁后进的若是别人的聊天就作罢。
    const [scheduleRequest, setScheduleRequest] = useState<{ charId?: string } | null>(null);
    useAppShortcut(homePhone ? null : AppID.Chat, intent => { if (intent.entryId === 'schedule') setScheduleRequest({ charId: intent.characterId }); });
    useEffect(() => {
        if (!scheduleRequest) return;
        setScheduleRequest(null);
        if (scheduleRequest.charId !== osActiveCharacterId) return;
        // 这几页盖在弹窗上面，不收起就看不到日程面板
        setCollaborationOpen(false); setSearchPage('closed'); setFavoritesPage('closed');
        setShowPanel('none'); setProfileCharacterId(null); setModalType('schedule');
    }, [scheduleRequest, osActiveCharacterId]);
    // 自定义 App 以角色名义写的消息不是模型的回复：记忆诊断和本轮校准的气泡都只看模型那一轮。
    const memoryRepairRound = useMemo(() => {
        let assistantIndex = -1;
        for (let i = messages.length - 1; i >= 0; i--) {
            if (isModelReply(messages[i])) {
                assistantIndex = i;
                break;
            }
        }
        if (assistantIndex < 0) {
            return { sinceTs: Date.now(), userMessage: '', assistantReply: '', rows: [] };
        }
        let userIndex = -1;
        for (let i = assistantIndex - 1; i >= 0; i--) {
            if (messages[i].role === 'user') {
                userIndex = i;
                break;
            }
        }
        const rows = messages
            .slice(userIndex + 1)
            .filter(isModelReply);
        const assistantReply = rows.map(message => message.content)
            .join('\n');
        return {
            // receipt 在用户消息落库之后、助手回复落库之前产生；留 1 秒时钟误差容差。
            sinceTs: userIndex >= 0 ? Math.max(0, messages[userIndex].timestamp - 1000) : messages[assistantIndex].timestamp - 60_000,
            userMessage: userIndex >= 0 ? messages[userIndex].content : '',
            assistantReply, rows,
        };
    }, [messages]);
    const charDateKey = useLocalDateKey(resolveCharTimeZone(char));
    const currentTheaterSlot = theaterSlot && (scheduleData?.slots.find(slot => isSameSlot(slot, theaterSlot)) ?? theaterSlot);
    const shownTheaterSlot = currentTheaterSlot && scheduleData ? withLatestTheater(scheduleData, currentTheaterSlot) : currentTheaterSlot;
    useEffect(() => { setTheaterSlot(null); }, [char?.id, charDateKey, activeApp]);
    charRef.current = char; // Keep ref in sync for async callbacks
    const historyContextRange = useMemo(() => {
        if (!char) return undefined;
        return computeContextRangeSnapshot(
            allHistoryMessages,
            {
                ...char,
                contextRangeMode: settingsContextRangeMode,
                contextLimit: settingsContextLimit,
            },
            getMemoryPalaceHighWaterMarkForContext(char.id),
        );
    }, [
        allHistoryMessages,
        char,
        settingsContextLimit,
        settingsContextRangeMode,
    ]);
    useEffect(() => {
        if (
            modalType !== 'history-manager'
            || allHistoryMessages.length === 0
            || !char?.contextUserStartMessageId
            || !historyContextRange?.userBreakpointExpired
        ) return;
        // 最大范围已经向前越过用户断点：立即清掉持久化断点，防止以后拉大时旧断点复活。
        updateCharacter(char.id, { contextUserStartMessageId: undefined });
    }, [
        modalType,
        allHistoryMessages.length,
        char?.id,
        char?.contextUserStartMessageId,
        historyContextRange?.userBreakpointExpired,
        updateCharacter,
    ]);
    const currentThemeId = char?.bubbleStyle || osTheme.chatDefaultBubbleStyle || 'default';
    // 解析逻辑抽到 utils/groupChat/theme.ts（群聊共用），行为不变
    const activeTheme = useMemo(
        () => homePhone?HOME_PHONE_BUBBLES:liveTrial?.bubble ?? resolveChatTheme(currentThemeId, customThemes, PRESET_THEMES),
        [currentThemeId, customThemes,!!homePhone,liveTrial?.bubble],
    );
    const draftKey = `chat_draft_${activeCharacterId}`;
    useEffect(() => {
        const refresh = (event: Event) => {
            if ((event as CustomEvent).detail === activeCharacterId) setInput(localStorage.getItem(draftKey) || '');
        };
        window.addEventListener('desktop-pet-chat-draft', refresh);
        return () => window.removeEventListener('desktop-pet-chat-draft', refresh);
    }, [activeCharacterId, draftKey]);

    // Filter categories and emojis by active character's visibility (used for both AI prompt and UI)
    const visibleCategories = useMemo(() => categories.filter(cat => {
        if (!cat.allowedCharacterIds || cat.allowedCharacterIds.length === 0) return true;
        return cat.allowedCharacterIds.includes(activeCharacterId);
    }), [categories, activeCharacterId]);

    const aiVisibleEmojis = useMemo(() => {
        const hiddenIds = new Set(categories.filter(c => c.personalOnly || !visibleCategories.some(vc => vc.id === c.id)).map(c => c.id));
        if (hiddenIds.size === 0) return emojis;
        return emojis.filter(e => !hiddenIds.has(e.categoryId || 'default'));
    }, [emojis, categories, visibleCategories]);




    // 小程序快照 ref: MiniApp 状态变化时塞进来, useChatAI 在 build system prompt 时读取并注入
    const mcdMiniAppRef = useRef<import('../utils/mcdToolBridge').McdMiniAppSnapshot | undefined>(undefined);
    const luckinMiniAppRef = useRef<import('../utils/luckinToolBridge').LuckinMiniAppSnapshot | undefined>(undefined);
    // 瑞幸聊天点单模式 (点"瑞一杯"激活: 角色直接调真实工具; 坐标不在这里, 见 utils/luckinLocation.ts)
    const luckinChatRef = useRef<import('../utils/luckinToolBridge').LuckinChatState | undefined>(undefined);

    // 生成闭包的回落守卫：triggerAI 的异步闭包在用户切到别的角色后才完成时（Chat 内
    // 切角色不卸载组件），迟到的 setMessages 会把旧角色的消息灌进当前会话视图。
    // 按消息 charId 丢弃不属于当前会话的回落——DB 已落库，且 OSContext 会因
    // chat-gen-reply-arrived bump lastMsgTimestamp，切回该角色时自然取回。
    const setMessagesFromGen = useCallback((msgs: Message[]) => {
        if (msgs.some(m => m.charId && m.charId !== activeCharIdRef.current)) return;
        setMessages(prev => historyWindow.isOpen() ? mergeRecentMessages(prev, msgs) : msgs);
    }, [historyWindow.isOpen]);

    // 生成途中每落一条气泡都要刷新界面：只读画得出来的那一截，不每次整读 200 条。
    const loadRefreshMessages = useCallback((charId: string) => readChatRefreshTail(
        limit => DB.getRecentMessagesByCharId(charId, limit),
        visibleCountRef.current,
        message => isVisibleChatMessage(message, !!charRef.current?.hideSystemLogs),
    ), []);

    // 即时对话的「正在输入…」：受理 / 收到回复 / 超时判失败都会广播一次，界面跟着它亮灭。
    // 进这个角色时先读一次落盘记录——上一轮的回复可能是在应用关着的时候还没回来。
    // 这个 CustomEvent 只在本标签页内派发；别的标签页销账走下面那个 storage 监听
    //（搜 AMSG_INSTANT_CHAT_PENDING_LS_KEY）。
    useEffect(() => {
        const sync = () => setInstantChatPending(!!activeCharacterId && !!getInstantChatPending(activeCharacterId));
        sync();
        window.addEventListener(AMSG_INSTANT_CHAT_PENDING_EVENT, sync);
        return () => window.removeEventListener(AMSG_INSTANT_CHAT_PENDING_EVENT, sync);
    }, [activeCharacterId]);

    // --- Initialize Hook ---
    const { isTyping, streamingBubbles, streamingThinking, streamingHandoverIds, inboxStatus, recallStatus, searchStatus, diaryStatus, emotionStatus, memoryPalaceStatus, memoryPalaceResult, setMemoryPalaceResult, lastDigestResult, setLastDigestResult, lastTokenUsage, tokenBreakdown, setLastTokenUsage, triggerAI } = useChatAI({
        char,
        worldbookScene: 'chat.private',
        homePhoneContext:homePhone?.getContext,
        userProfile,
        apiConfig,
        groups,
        emojis: aiVisibleEmojis,
        categories: visibleCategories,
        addToast,
        showError,
        setMessages: setMessagesFromGen,
        loadRefreshMessages,
        onStreamPreviewHandover: registerStreamPreviewHandover,
        realtimeConfig,
        translationConfig: translationEnabled
            ? { enabled: true, sourceLang: translateSourceLang, targetLang: translateTargetLang }
            : undefined,
        memoryPalaceConfig,
        mcdMiniAppRef,
        luckinMiniAppRef,
        luckinChatRef,
        updateCharacter,
        updateUserProfile,
    });
    const retryNotice = useLlmRetryNotice(`chat:${char?.id}`);
    const isTypingRef = useRef(isTyping);
    isTypingRef.current = isTyping;

    // --- Voice TTS for chat messages ---
    interface VoiceData { url: string; originalText: string; spokenText?: string; lang?: string; favorite?: boolean; recording?: StreamedVoice; }
    type GeneratedVoiceData = VoiceData & { blob: Blob | null };
    const chatFavoriteSourceKey = (msg: Pick<Message, 'charId' | 'id'>) => `${msg.charId}:${msg.id}`;
    const [voiceDataMap, setVoiceDataMap] = useState<Record<number, VoiceData>>({});
    const [chatFavoriteKeys, setChatFavoriteKeys] = useState<Set<string>>(new Set());
    const [contentFavoriteIds, setContentFavoriteIds] = useState<Set<string>>(new Set());
    const [voiceLoading, setVoiceLoading] = useState<Set<number>>(new Set());
    const [playingMsgId, setPlayingMsgId] = useState<number | null>(null);
    const chatAudioRef = useRef<HTMLAudioElement | null>(null);
    const streamingVoice = useStreamingVoice(activeCharacterId);
    const autoVoiceQueue = useRef<Promise<unknown>>(Promise.resolve());
    const queuedVoices = useRef(new Set<number>());
    const voiceQueueEpoch = useRef(0);
    const voiceStreamAborts = useRef(new Map<number, AbortController>());
    const stopStreamingVoice = () => {
        voiceQueueEpoch.current += 1; streamingVoice.stop(); setPlayingMsgId(null);
        voiceStreamAborts.current.forEach(abort => abort.abort()); voiceStreamAborts.current.clear();
    };
    const voiceRequestsRef = useRef(new Set<number>());
    const voiceMountedRef = useRef(true);
    const prevIsTypingRef = useRef(false);
    // 即时对话那条路的自动合成扫描窗（用法见下面那个 auto-TTS 的 effect）：
    // 「正在输入」灯灭的那一下开窗，窗口内每次消息变化都补扫一遍；角色不对就整个作废。
    const prevInstantPendingRef = useRef(false);
    const instantVoiceScanUntilRef = useRef(0);
    const instantVoiceScanCharRef = useRef<string | undefined>(undefined);
    // 自动合成失败过的消息 id。扫描窗里每来一条新消息都会重扫一遍，不记下来的话同一条失败的
    // 消息会被反复重试、每次再弹一个「语音生成失败」。只挡自动那条路：用户自己点「转换语音」
    // 照样能重试（换了网络/补了 key 之后就该能成）。换角色时清空。
    const voiceFailedRef = useRef<Set<number>>(new Set());
    // 点过重新生成的旧回复。停止或失败后它们重新显示，不是刚收到的，不自动合成、不自动播放。
    const rerolledReplyIds = useRef<Set<number>>(new Set());
    // 语音回填查过、库里确实没有语音的消息 id：停留期间不再重查，否则每来一条新气泡都把整页再查一遍。
    // 这条消息之后写入语音时要从这里拿掉；换角色时清空。
    const voiceCheckedEmptyRef = useRef<Set<number>>(new Set());
    // Track blob: URLs we created so we can revoke them on character switch / unmount.
    const voiceBlobUrlsRef = useRef<Set<string>>(new Set());
    // We warn the user at most once (per character) that the active TTS provider isn't configured —
    // a character can produce many <语音> messages and we don't want to spam toasts.
    const ttsWarnedRef = useRef(false);

    /** Whether this character can synthesize real voice under the active TTS provider (key + a voice profile). */
    const isTtsReady = useCallback(() => canSynthesizeSpeech(char, apiConfig), [char, apiConfig]);

    const persistVoice = async (msg: Message, stored: StoredMessageVoice, source?: TtsAudioSource) => {
        try {
            const current = await DB.saveMessageVoiceIfCurrent(msg, stored, source);
            if (current) voiceCheckedEmptyRef.current.delete(msg.id);
            return current;
        } catch (e) {
            console.warn('[Chat] persist voice failed', e);
            return true; // A storage failure can still play the freshly synthesized audio.
        }
    };

    /** Release playback URLs and in-memory voice data for the given message ids. */
    const discardVoiceForMessages = (ids: Iterable<number>) => {
        const idList = Array.from(ids);
        if (!idList.length) return;
        setVoiceDataMap(prev => {
            let changed = false;
            const next = { ...prev };
            for (const id of idList) {
                const entry = next[id];
                if (!entry) continue;
                if (entry.url && entry.url.startsWith('blob:')) {
                    try { URL.revokeObjectURL(entry.url); } catch { /* ignore */ }
                    voiceBlobUrlsRef.current.delete(entry.url);
                }
                delete next[id];
                changed = true;
            }
            return changed ? next : prev;
        });
    };

    const prepareChatAudio = () => {
        if (!chatAudioRef.current) chatAudioRef.current = new Audio();
        return chatAudioRef.current;
    };
    const playChatVoice = (msgId: number, url: string) => {
        stopStreamingVoice();
        const recording = voiceDataMap[msgId]?.recording;
        if (recording) {
            stopVoiceAudio(prepareChatAudio());
            const epoch = voiceQueueEpoch.current;
            setPlayingMsgId(msgId);
            void streamingVoice.replay(String(msgId), recording).catch(error => {
                if (error.name !== 'AbortError') addToast(error.message, 'error');
            }).finally(() => { if (epoch === voiceQueueEpoch.current) setPlayingMsgId(null); });
            return;
        }
        void playVoiceAudio(prepareChatAudio(), url, {
            onPlaying: () => setPlayingMsgId(msgId),
            onStopped: () => setPlayingMsgId(null),
            onError: error => addToast(voicePlaybackErrorMessage(error), 'info'),
        });
    };

    const handlePlayVoice = (msgId: number) => {
        if (streamingVoice.state?.id === String(msgId) && ['loading', 'playing'].includes(streamingVoice.state.status)) {
            stopStreamingVoice(); return;
        }
        const data = voiceDataMap[msgId];
        if (!data) {
            // No voice data yet — trigger TTS generation (e.g. placeholder voice bar clicked)
            const msg = messages.find(m => m.id === msgId);
            if (msg && !msg.metadata?.userVoice) handleManualTts(msg, false);
            return;
        }
        const audio = prepareChatAudio();
        if (playingMsgId === msgId) {
            stopVoiceAudio(audio);
            setPlayingMsgId(null);
            return;
        }
        playChatVoice(msgId, data.url);
    };

    // 稳定的播放回调：用 ref 持有最新闭包，引用永不变 —— 避免每条消息每次渲染都新建箭头函数，
    // 否则 MessageItem 的 React.memo 会被击穿（30 条重组件每次都全量重渲染 = 进入聊天卡顿主因之一）。
    const handlePlayVoiceRef = useRef(handlePlayVoice);
    handlePlayVoiceRef.current = handlePlayVoice;
    const onPlayVoiceStable = useCallback((id: number) => handlePlayVoiceRef.current(id), []);

    const llmTranslate = (systemPrompt: string, text: string, signal?: AbortSignal) =>
        translateVoiceText(apiConfig, systemPrompt, text, { charId: char?.id, charName: char?.name }, signal);

    const handleManualTts = async (msg: Message, autoTriggered = false): Promise<GeneratedVoiceData | null> => {
        if (!autoTriggered && apiConfig.ttsProvider === 'elevenlabs') streamingVoice.prime();
        if (voiceRequestsRef.current.has(msg.id)) return null;
        const previousVoice = voiceDataMap[msg.id];
        if (autoTriggered && previousVoice) return null;
        // 手动转换会重新核对文本与音色。新录音保存成功后才替换可回听的旧录音。

        // SAR 模块改变的是角色真正“发到外面/念出来”的表达。content 仍保存真意供上下文与
        // 总结读取，但 TTS 必须优先读 surface；否则会出现气泡是古风、耳朵听到原台词的穿帮。
        const voiceSourceContent = resolveSARModuleSpeechSource(msg);
        const sarVoiceSurface = voiceSourceContent !== msg.content;
        // Parse the structured voice output: spoken text (sanitized) + per-message emotion.
        const parsedVoice = parseVoiceOutput(voiceSourceContent);
        // Fish / ElevenLabs 的适配器需要看到原始 inline cue；MiniMax 使用已消毒的 speech。
        const ttsProvider = resolveTtsProvider(apiConfig);
        const preserveRawMarkup = providerUsesRawVoiceMarkup(apiConfig);
        const voiceTagContent = parsedVoice.hasVoiceTag ? (preserveRawMarkup ? parsedVoice.rawSpeech : parsedVoice.speech) : '';
        const voiceEmotion = parsedVoice.emotion;

        // Auto-TTS: only generate voice when AI explicitly used <语音> tag
        if (autoTriggered && !parsedVoice.hasVoiceTag) return null;
        // F12 调试：打印 LLM 这条消息的带标签原文，方便核对语音标签写法是否正确。
        // 放在上面那道门之后：即时对话的扫描窗里每来一条消息都要重扫一遍，
        // 搁在门前的话没有语音标签的普通消息会被反复打印，控制台直接刷屏。
        console.log('[voice] LLM 原文(带标签):', { provider: ttsProvider, content: voiceSourceContent, voiceTagContent, emotion: voiceEmotion, sarSurface: sarVoiceSurface });

        // 当前 TTS 引擎未配齐时不尝试合成（否则每条语音、每次点击都会抛错刷屏）。
        // 只提醒一次；<语音> 气泡仍保留「转文字」入口，所以台词不会丢。
        // The <语音> bubble still shows its 转文字 button so the
        // text stays readable, matching real voice messages.
        if (!isTtsReady()) {
            if (!autoTriggered && !ttsWarnedRef.current) {
                ttsWarnedRef.current = true;
                const tip = ttsProvider === 'fishaudio'
                    ? '该角色未配置鱼声音色或缺少 Fish API Key，无法播放真实语音，可点「转文字」查看内容'
                    : ttsProvider === 'elevenlabs'
                        ? '该角色未配置 ElevenLabs Voice ID 或缺少 ElevenLabs Key，无法播放真实语音，可点「转文字」查看内容'
                        : '该角色未配置 MiniMax 语音，无法播放真实语音，可点「转文字」查看内容';
                addToast(tip, 'info');
            }
            return null;
        }

        if (!autoTriggered) {
            primeVoiceAudio(prepareChatAudio());
            if (ttsProvider === 'elevenlabs') stopStreamingVoice();
        }
        const epoch = voiceQueueEpoch.current;
        const abort = new AbortController();
        if (ttsProvider === 'elevenlabs') voiceStreamAborts.current.set(msg.id, abort);
        voiceRequestsRef.current.add(msg.id);
        setVoiceLoading(prev => new Set(prev).add(msg.id));
        try {
            let spokenText: string;
            let originalText: string;
            const voiceLang = char.chatVoiceLang || '';

            if (voiceTagContent) {
                // AI already provided the spoken text (possibly translated) in <语音> tag.
                // parseVoiceOutput already sanitized it (whitelisted sound tags only).
                spokenText = voiceTagContent;
                // 翻译第一优先级: 模型显式给的 <字幕> 标签 —— 确定性, 不用猜也不用调 LLM。
                // 其次是标签外的文字 (老格式 / 模型没写字幕时的兜底)。
                // parseVoiceOutput 已做标签自愈 + 提取, 别再自己 replace 一遍。
                originalText = parsedVoice.subtitle
                    || (parsedVoice.display ? cleanTextForTts(parsedVoice.display) : '');
                // 字幕对齐模式下中文字幕通常被 chunk 成同批次的独立气泡, 语音消息标签外没字。
                // 先从兄弟气泡把字幕收回来当翻译 —— 确定性、零成本、跟用户看到的字幕逐字一致。
                // (内部有结构对齐校验: 模型没守字幕格式、标签外是闲聊短句时返回空, 走下面 LLM)
                if (voiceLang && !originalText) {
                    originalText = collectVoiceBatchSubtitle(messages, msg.id);
                }
                // 收不到 (纯语音回合 / 字幕对不齐) 再让 LLM 把外语翻回中文, 带 ok 检查 + 重试。
                if (voiceLang && !originalText && spokenText) {
                    // 只差对照字幕，语音照样能听，不为它拦下合成。
                    originalText = await llmTranslate('把以下内容翻译成中文。只输出翻译结果，不要任何解释。', spokenText)
                        .catch(error => { console.warn('[Chat] 语音字幕翻译失败，此条语音没有中文对照', error); return ''; });
                }
            } else {
                // Manual TTS (long-press): no <语音> tag.
                // Bilingual messages already contain both a target-language side (before
                // %%BILINGUAL%%) and a Chinese side (after). When the char's voice language
                // matches the message's target language we reuse those halves directly —
                // translating again would just echo the target language back and produce
                // two identical foreign-language lines in the expanded voice bar.
                const bilingualIdx = voiceSourceContent.toLowerCase().indexOf('%%bilingual%%');
                const hasBilingual = bilingualIdx !== -1;
                if (hasBilingual && voiceLang) {
                    const langAText = cleanTextForTtsProvider(voiceSourceContent.substring(0, bilingualIdx), apiConfig, char);
                    const langBText = stripTtsMarkupForDisplay(voiceSourceContent.substring(bilingualIdx + '%%BILINGUAL%%'.length), apiConfig);
                    if (!langAText || langAText.length < 2) return null;
                    spokenText = langAText;
                    originalText = langBText || '';
                } else {
                    spokenText = cleanTextForTtsProvider(voiceSourceContent, apiConfig, char);
                    if (!spokenText || spokenText.length < 2) return null;
                    originalText = stripTtsMarkupForDisplay(spokenText, apiConfig) || spokenText;
                    if (voiceLang) {
                        const langLabel = voiceLanguagePromptLabel(voiceLang);
                        // 拿原文去合成会把念错语言的录音存成这条消息的正式语音：没翻译成就不合成，原因显示在这条消息下面。
                        const source = originalText;
                        const translated = await runGeneration(voiceTranslationKey(msg.id), '正在翻译台词', async gen => {
                            const result = await llmTranslate(`Translate the following text to ${langLabel}. Output ONLY the translation, nothing else.`, source, gen.signal);
                            if (!result) throw new Error('台词翻译未返回正文。请重试。');
                            return result;
                        });
                        if (!translated) return null;
                        spokenText = translated;
                    }
                }
            }

            if (!spokenText || spokenText.length < 2) return null;

            if (ttsProvider === 'elevenlabs' && (abort.signal.aborted || epoch !== voiceQueueEpoch.current || activeCharIdRef.current !== msg.charId)) return null;
            const streamPlayback = ttsProvider === 'elevenlabs' && shouldAutoPlayGeneratedVoice({ autoTriggered, autoPlayEnabled: char.chatVoiceAutoPlay });
            let recording: StreamedVoice | undefined;
            let source: TtsAudioSource | undefined;
            const messageLookup = (lookup: TtsAudioSource) => { source = lookup; };
            if (streamPlayback) {
                stopVoiceAudio(prepareChatAudio());
                setPlayingMsgId(msg.id);
                recording = await streamingVoice.speak(String(msg.id), spokenText, char, apiConfig, { messageLookup, languageBoost: voiceLang || undefined, emotion: voiceEmotion });
                if (epoch === voiceQueueEpoch.current) setPlayingMsgId(null);
            } else if (ttsProvider === 'elevenlabs') {
                recording = await streamElevenLabsSpeech(spokenText, char, apiConfig, { messageLookup, signal: abort.signal, languageBoost: voiceLang || undefined, emotion: voiceEmotion });
            }
            const { url: blobUrl, blob } = recording ? { url: URL.createObjectURL(recording.blob), blob: recording.blob } : await synthesizeSpeechDetailed(spokenText, char, apiConfig, {
                languageBoost: voiceLang || undefined,
                messageLookup,
                groupId: apiConfig.minimaxGroupId || undefined,
                emotion: voiceEmotion,
            });
            // 转文字面板只展示实际台词，不展示当前引擎的停顿 / 表演标记。
            const displaySpoken = stripTtsMarkupForDisplay(spokenText, apiConfig);
            const storedSpokenText = voiceTagContent ? displaySpoken : (voiceLang ? displaySpoken : undefined);
            const storedLang = voiceLang || undefined;
            // Persist so the voice bar survives leaving and re-entering the chat.
            const current = await persistVoice(msg, {
                ...(blob ? { blob } : { remoteUrl: blobUrl }),
                originalText, spokenText: storedSpokenText, lang: storedLang, favorite: false, recording,
            }, source);
            if (!current || !voiceMountedRef.current || activeCharIdRef.current !== msg.charId) {
                if (blobUrl.startsWith('blob:')) URL.revokeObjectURL(blobUrl);
                return null;
            }
            if (previousVoice?.url.startsWith('blob:')) {
                URL.revokeObjectURL(previousVoice.url);
                voiceBlobUrlsRef.current.delete(previousVoice.url);
            }
            if (blobUrl.startsWith('blob:')) voiceBlobUrlsRef.current.add(blobUrl);
            setVoiceDataMap(prev => ({ ...prev, [msg.id]: { url: blobUrl, originalText, spokenText: storedSpokenText, lang: storedLang, recording } }));
            // 合成完是否立刻播（规则和来由见 shouldAutoPlayGeneratedVoice）：
            // AI 自动发来的默认不响、等用户点；用户自己点着要的一定响。
            if (!streamPlayback && shouldAutoPlayGeneratedVoice({ autoTriggered, autoPlayEnabled: char.chatVoiceAutoPlay })) {
                playChatVoice(msg.id, blobUrl);
            }
            return { url: blobUrl, originalText, spokenText: storedSpokenText, lang: storedLang, blob };
        } catch (err: any) {
            // 记一笔失败：自动那条路下次扫到就跳过（见 voiceFailedRef 的说明）。
            if (err?.name === 'AbortError') return null;
            voiceFailedRef.current.add(msg.id);
            addToast(`语音生成失败: ${err?.message || '未知错误'}`, 'error');
            return null;
        } finally {
            if (voiceStreamAborts.current.get(msg.id) === abort) voiceStreamAborts.current.delete(msg.id);
            voiceRequestsRef.current.delete(msg.id);
            setVoiceLoading(prev => { const next = new Set(prev); next.delete(msg.id); return next; });
        }
    };

    // 长按语音菜单里的「下载」：移动端优先调系统分享/保存，桌面端才走浏览器下载。
    const handleDownloadVoice = async (msg: Message) => {
        if (!msg?.id) return;
        try {
            const stored = await DB.getMessageVoice(msg.id);
            let blob: Blob | null = stored?.blob instanceof Blob ? stored.blob : null;
            if (!blob && stored?.remoteUrl) {
                try { blob = await fetchBlobForShare(stored.remoteUrl, 'audio/mpeg'); } catch { /* 下面给出明确提示 */ }
            }
            const speaker = msg.role === 'user' ? '我' : (char?.name || '角色');
            const fname = `${speaker.replace(/[\\/:*?"<>|]/g, '_')}_语音_${msg.id}.${blob?.type === 'audio/wav' ? 'wav' : 'mp3'}`;
            if (!blob) {
                addToast('该消息暂无可下载的语音', 'error');
                return;
            }
            const result = await shareOrDownloadBlob({ blob, fileName: fname, shareTitle: `${speaker}的语音` });
            if (result === 'cancelled') return;
            addToast(result === 'shared' ? '已打开系统保存/分享' : '语音已开始下载', 'success');
            trackEvent('下载语音条');
        } catch {
            addToast('语音下载失败', 'error');
        }
    };

    const handleToggleVoiceFavorite = async (msg: Message) => {
        if (!msg?.id) return;
        try {
            const sourceKey = chatFavoriteSourceKey(msg);
            if (await getVoiceFavorite('chat', sourceKey)) {
                await removeVoiceFavorite('chat', sourceKey);
                setChatFavoriteKeys(prev => { const next = new Set(prev); next.delete(sourceKey); return next; });
                setVoiceDataMap(prev => prev[msg.id] ? ({ ...prev, [msg.id]: { ...prev[msg.id], favorite: false } }) : prev);
                addToast('已取消收藏语音', 'info');
                return;
            }
            let current: GeneratedVoiceData | VoiceData | undefined = voiceDataMap[msg.id];
            if (!current && msg.role === 'assistant') current = await handleManualTts(msg, false) || undefined;
            if (!current) return;
            const stored = await DB.getMessageVoice(msg.id);

            let blob: Blob | null = 'blob' in current && current.blob instanceof Blob
                ? current.blob
                : stored?.blob instanceof Blob ? stored.blob : null;
            if (!blob) {
                try { blob = await fetchBlobForShare(current.url, 'audio/mpeg'); } catch { /* handled below */ }
            }
            if (!blob) {
                addToast('暂时无法获取该语音的音频文件，收藏失败', 'error');
                return;
            }
            await saveVoiceFavorite({
                source: 'chat',
                sourceKey,
                charId: msg.charId,
                charName: char?.name || '未知角色',
                sourceTimestamp: msg.timestamp,
                originalText: current.originalText,
                spokenText: current.spokenText,
                language: current.lang,
                blob,
            });
            setChatFavoriteKeys(prev => new Set(prev).add(sourceKey));
            setVoiceDataMap(prev => ({ ...prev, [msg.id]: { ...prev[msg.id], favorite: true } }));
            addToast('已收藏语音，可在“收藏”中查看', 'success');
            trackEvent('收藏语音条');
        } catch (e) {
            console.warn('[Chat] favorite voice failed', e);
            addToast('收藏失败，请检查存储空间', 'error');
        }
    };

    // --- Auto-TTS: when chatVoiceEnabled, auto-generate voice when AI uses <语音> tag ---
    // Scans ALL recent assistant messages (not just the last one) because chunkText
    // may split a single AI response into multiple messages, and the <语音> tag could
    // end up in any chunk — not necessarily the final one.
    //
    // 两个触发源：
    //   · 本机生成：打字结束的那一下（wasTyping → !isTyping）。
    //   · 即时对话：回复在云端生成、靠推送落库，本机的 isTyping 在 POST 完就灭了，永远等不到
    //     那一下，开了自动播放的角色会一路静音。改看「正在输入」指示灯熄灭（instantChatPending
    //     由真变假），熄灭时开一个 30 秒的扫描窗——一轮回复常被拆成好几条推送陆续到，第一条到
    //     就熄灯，后面几条得靠窗口内每次 messages 变化补扫。只扫窗口内，冷启动和翻历史不会把
    //     旧消息整批合成一遍。
    useEffect(() => {
        const wasTyping = prevIsTypingRef.current;
        prevIsTypingRef.current = isTyping;
        const wasPending = prevInstantPendingRef.current;
        prevInstantPendingRef.current = instantChatPending;
        // 换角色先把窗清零：Chat 里切角色不卸载组件，这几个 ref 会跨角色留着。甲还欠着回复时
        // 切到乙，instantChatPending 会跟着乙的记录变假——那不是「乙的回复到了」，不能拿它开窗，
        // 更不能拿甲的窗去扫乙的历史消息。两个触发源都要先有一次「变化前」才成立，所以这里直接
        // 走人不会漏掉任何一次真的触发。
        if (instantVoiceScanCharRef.current !== char?.id) {
            instantVoiceScanCharRef.current = char?.id;
            instantVoiceScanUntilRef.current = 0;
            return;
        }
        // 覆盖范围就到这儿：销账是在页面里发生的，推送落地时人不在这个聊天页的话没有这次
        // 真→假的转换，那条回复就保持静音（跟「不批量合成历史」是同一个取舍）。
        if (wasPending && !instantChatPending) {
            instantVoiceScanUntilRef.current = Date.now() + INSTANT_VOICE_SCAN_WINDOW_MS;
        }
        // Only trigger when AI just finished typing (wasTyping → !isTyping)，或者还在即时对话的扫描窗里。
        // 这道门也是 messages 进依赖之后本机那条路的保险：不在窗里就仍然只在打字结束那一下扫，
        // 平时每来一条消息不会重扫。
        const typingJustEnded = wasTyping && !isTyping;
        const inInstantWindow = Date.now() < instantVoiceScanUntilRef.current;
        if (!typingJustEnded && !inInstantWindow) return;
        if (!char.chatVoiceEnabled) return;
        // 关着「收到后自动播放」就别提前合成（理由见 shouldAutoGenerateVoice）：
        // 空语音条照常出现，用户点了才合成、合成完直接播。
        if (!shouldAutoGenerateVoice({ autoPlayEnabled: char.chatVoiceAutoPlay })) return;
        if (!characterHasVoice(char, apiConfig)) return;
        // Scan recent assistant messages for unprocessed <语音> tags
        const pendingVoices: Message[] = [];
        for (let i = messages.length - 1; i >= 0; i--) {
            const msg = messages[i];
            // Stop scanning once we hit a non-model message (end of current AI response batch).
            // 自定义 App 以角色名义写的消息也截住：它不是模型的回复，不该替它花额度合成语音。
            if (!isModelReply(msg)) break;
            if (msg.type !== 'text') continue;
            if (voiceDataMap[msg.id] || voiceLoading.has(msg.id) || rerolledReplyIds.current.has(msg.id)) continue;
            // 合成失败过就别再自动重试了：扫描窗里每来一条消息都重扫一遍，
            // 同一条会一路重试到窗口关闭，还每次弹一个失败提示。用户手点不受影响。
            if (voiceFailedRef.current.has(msg.id)) continue;
            pendingVoices.unshift(msg);
        }
        for (const msg of pendingVoices) {
            if (apiConfig.ttsProvider !== 'elevenlabs') { void handleManualTts(msg, true); continue; }
            if (queuedVoices.current.has(msg.id)) continue;
            queuedVoices.current.add(msg.id);
            const epoch = voiceQueueEpoch.current;
            autoVoiceQueue.current = autoVoiceQueue.current.then(async () => {
                if (epoch === voiceQueueEpoch.current && voiceMountedRef.current && activeCharIdRef.current === msg.charId) await handleManualTts(msg, true);
            }).catch(() => {}).finally(() => queuedVoices.current.delete(msg.id));
        }
    }, [isTyping, instantChatPending, messages]); // eslint-disable-line react-hooks/exhaustive-deps

    // 归档按开始时读到的消息算，期间不能换掉其中的回复
    const canReroll = !isTyping && !isSummarizing && trailingModelReply(messages).length > 0;

    // --- Translation: pure frontend toggle (no API calls, bilingual data is already in message content) ---
    const handleTranslateToggle = useCallback((msgId: number) => {
        setShowingTargetIds(prev => {
            const next = new Set(prev);
            if (next.has(msgId)) next.delete(msgId);
            else next.add(msgId);
            return next;
        });
    }, []);

    const loadEmojiData = async () => {
        await DB.initializeEmojiData();
        const [es, cats] = await Promise.all([DB.getEmojis(), DB.getEmojiCategories()]);
        setEmojis(es);
        setCategories(cats);
        if (activeCategory !== 'default' && !cats.some(c => c.id === activeCategory)) {
            setActiveCategory('default');
        }
    };

    // Hydrate voice data from IndexedDB for currently visible messages.
    // Voice URLs are stored as blob: URLs that become invalid whenever the
    // component unmounts — persisting the raw blob and rebuilding the URL on
    // mount is what keeps previously-generated voice bars alive across
    // chat entries.
    useEffect(() => {
        if (!messages.length) return;
        const map = voiceDataMap;
        const checkedEmpty = voiceCheckedEmptyRef.current;
        // 翻旧消息时 messages 是整段记录，只查窗口里的，免得逐条读完上万条
        const toFetch = pickVoiceHydrationTargets(browsingHistory ? displayMessages : messages, id => !!map[id], checkedEmpty);
        if (!toFetch.length) return;
        let cancelled = false;
        (async () => {
            const updates: Record<number, VoiceData> = {};
            const favoriteKeys = new Set(
                (await listVoiceFavorites().catch(() => []))
                    .filter(item => item.source === 'chat')
                    .map(item => item.sourceKey),
            );
            if (!cancelled) setChatFavoriteKeys(favoriteKeys);
            for (const m of toFetch) {
                // 消息列表又变了：剩下的交给新一轮，这一轮查到还没上屏的也由新一轮重查。
                if (cancelled) break;
                try {
                    const stored = await DB.getMessageVoice(m.id);
                    if (cancelled) break;
                    if (!stored) { checkedEmpty.add(m.id); continue; }
                    let url: string | null = null;
                    if (stored.blob instanceof Blob) {
                        url = URL.createObjectURL(stored.blob);
                        voiceBlobUrlsRef.current.add(url);
                    } else if (stored.remoteUrl) {
                        url = stored.remoteUrl;
                    }
                    if (!url) { checkedEmpty.add(m.id); continue; }
                    let originalText = stored.originalText || '';
                    // 存量毒数据自愈: 07-02~07-04 的版本曾把同回合的闲聊短句当翻译存进来
                    // (收字幕没做对齐校验)。显示时忽略错翻译，避免为字幕回写整段录音。
                    if (stored.lang && originalText && isPoisonedVoiceSubtitle(messages, m.id, originalText)) {
                        originalText = '';
                    }
                    let favorited = favoriteKeys.has(chatFavoriteSourceKey(m));
                    // One-time migration for the short-lived per-message favorite shape.
                    // The dedicated archive survives message deletion and is shared by all three apps.
                    if (!favorited && stored.favorite === true && stored.blob instanceof Blob) {
                        try {
                            await saveVoiceFavorite({
                                source: 'chat',
                                sourceKey: chatFavoriteSourceKey(m),
                                charId: m.charId,
                                charName: char?.name || '未知角色',
                                sourceTimestamp: m.timestamp,
                                originalText,
                                spokenText: stored.spokenText,
                                language: stored.lang,
                                blob: stored.blob,
                            });
                            favorited = true;
                            void persistVoice(m, { ...stored, originalText, favorite: undefined });
                        } catch { /* keep the legacy marker and retry next entry */ }
                    }
                    updates[m.id] = { url, originalText, spokenText: stored.spokenText, lang: stored.lang, favorite: favorited, recording: stored.recording };
                } catch { /* ignore single-message hydration errors */ }
            }
            if (cancelled) {
                for (const { url } of Object.values(updates)) {
                    if (url.startsWith('blob:')) {
                        URL.revokeObjectURL(url);
                        voiceBlobUrlsRef.current.delete(url);
                    }
                }
                return;
            }
            if (!Object.keys(updates).length) return;
            setVoiceDataMap(prev => ({ ...updates, ...prev }));
        })();
        return () => { cancelled = true; };
    }, [messages, historyWindow.range]);

    // The archive can remove an item while this chat stays mounted. Keep the
    // long-press menu's 收藏/取消收藏 label in sync without touching audio data.
    useEffect(() => {
        const syncFavoriteFlags = async () => {
            const keys = new Set(
                (await listVoiceFavorites().catch(() => []))
                    .filter(item => item.source === 'chat')
                    .map(item => item.sourceKey),
            );
            setChatFavoriteKeys(keys);
            setVoiceDataMap(prev => {
                let changed = false;
                const next = { ...prev };
                for (const message of messages) {
                    const voice = next[message.id];
                    if (!voice) continue;
                    const favorite = keys.has(chatFavoriteSourceKey(message));
                    if (!!voice.favorite !== favorite) {
                        next[message.id] = { ...voice, favorite };
                        changed = true;
                    }
                }
                return changed ? next : prev;
            });
        };
        window.addEventListener(VOICE_FAVORITES_CHANGED_EVENT, syncFavoriteFlags);
        return () => window.removeEventListener(VOICE_FAVORITES_CHANGED_EVENT, syncFavoriteFlags);
    }, [messages]);

    // Revoke blob URLs when switching characters / unmounting to avoid leaks.
    useEffect(() => {
        voiceMountedRef.current = true;
        // Reset the "active TTS not configured" warning so each character gets one reminder.
        ttsWarnedRef.current = false;
        // 自动合成的失败记录也跟着换角色清空：这一位的失败不该拦着下一位。
        voiceFailedRef.current.clear();
        const urls = voiceBlobUrlsRef.current;
        return () => {
            voiceMountedRef.current = false;
            voiceQueueEpoch.current += 1;
            voiceStreamAborts.current.forEach(abort => abort.abort()); voiceStreamAborts.current.clear();
            if (chatAudioRef.current) stopVoiceAudio(chatAudioRef.current);
            urls.forEach(u => { try { URL.revokeObjectURL(u); } catch { /* ignore */ } });
            urls.clear();
        };
    }, [activeCharacterId]);

    // 翻旧消息时整段记录都在列表里，刷新也按整段取
    const HISTORY_FULL_COUNT = 999999;
    // How many messages to load per batch (initial load + each "load more" click)
    const LOAD_BATCH_SIZE = 30;

    const reloadMessages = useCallback(async (requestedVisibleCount: number) => {
        if (!activeCharacterId) return;

        const charIdAtStart = activeCharacterId;
        // 倒序游标先过滤展示范围再取最近 N 条。缓冲只用于判断是否还有历史，
        // 不能靠固定缓冲抵消见面/通话记录：它们可能连续几百条，挤掉真正的私聊。
        const fetchLimit = requestedVisibleCount >= 100000 ? requestedVisibleCount : requestedVisibleCount + 16;
        const accept = (message: Message) => isVisibleChatMessage(message, !!charRef.current?.hideSystemLogs);
        const applyResult = (recent: Message[], totalCount: number) => {
            // 用 ref 取当前 char（避免闭包过期）
            const currentChar = charRef.current;
            // 不在视觉层过滤 hideBeforeMessageId —— 用户能往上滚回看，
            // 上下文截断仅作用于发给 LLM 的 prompt（在 chatPrompts.ts 里处理）。
            const chatScopeMsgs = recent.filter(m => isVisibleChatMessage(m, !!currentChar?.hideSystemLogs));
            // totalCount 走 charId 索引全量计数，包含群聊消息（以及上面被过滤的约会/通话
            // 消息）——它们永远不会出现在单聊列表里。直接拿它算「加载历史消息」会出现
            // 有计数、点击却加载不出任何东西的幽灵按钮。倒序游标没取满 fetchLimit 条
            // 即说明该角色的单聊消息已全部在手，此时把总数钳到实际可展示的条数。
            const exhausted = recent.length < fetchLimit;
            setTotalMsgCount(exhausted ? chatScopeMsgs.length : totalCount);
            const shown = chatScopeMsgs.slice(-requestedVisibleCount);
            // 跳转前就发出的读取可能在跳转后才回来，它只有末尾一截
            setMessages(prev => historyWindow.isOpen() && requestedVisibleCount < HISTORY_FULL_COUNT ? mergeRecentMessages(prev, shown) : shown);
        };
        try {
            const { messages: recent, totalCount } = await DB.getRecentMessagesWithCount(activeCharacterId, fetchLimit, accept);
            // Guard against stale async results: if the user switched characters
            // while the DB query was in flight, discard this result.
            if (activeCharIdRef.current !== charIdAtStart) return;
            applyResult(recent, totalCount);
            return true;
        } catch (e) {
            // DB read failed — retry once after a short delay
            if (activeCharIdRef.current !== charIdAtStart) return;
            await new Promise(r => setTimeout(r, 200));
            if (activeCharIdRef.current !== charIdAtStart) return;
            try {
                const { messages: recent, totalCount } = await DB.getRecentMessagesWithCount(activeCharacterId, fetchLimit, accept);
                if (activeCharIdRef.current !== charIdAtStart) return;
                applyResult(recent, totalCount);
                return true;
            } catch (retryError) {
                console.warn('[聊天] 读取最近消息失败，保留未读', e, retryError);
            }
        }
    }, [activeCharacterId]);

    useEffect(() => {
        if (activeCharacterId) {
            // Update ref BEFORE any async work so stale reloadMessages calls
            // from a previous character can detect the switch and bail out.
            activeCharIdRef.current = activeCharacterId;

            // Clear messages immediately to prevent showing stale chat from previous character
            setMessages([]);
            setAllHistoryMessages([]);
            setTotalMsgCount(0);
            // Reset voice map — stale blob: URLs from the previous char are revoked
            // by the cleanup effect and must not be reused against new messages.
            setVoiceDataMap({});
            voiceCheckedEmptyRef.current.clear();
            setPlayingMsgId(null);
            if (chatAudioRef.current) { try { stopVoiceAudio(chatAudioRef.current); } catch { /* ignore */ } }

            loadEmojiData();
            const savedDraft = localStorage.getItem(draftKey);
            setInput(savedDraft || '');
            if (char) {
                setSettingsContextLimit(char.contextLimit || 500);
                setSettingsContextRangeMode(resolveContextRangeMode(char));
                setSettingsHideSysLogs(char.hideSystemLogs || false);
                setSettingsHtmlModeCustomPrompt((char as any).htmlModeCustomPrompt || '');
            }
            // Per-character translation toggle + language pair
            try {
                setTranslationEnabled(JSON.parse(localStorage.getItem(`chat_translate_enabled_${activeCharacterId}`) || 'false'));
            } catch { setTranslationEnabled(false); }
            setTranslateSourceLang(
                normalizeTranslationLangLabel(localStorage.getItem(`chat_translate_source_lang_${activeCharacterId}`)
                || localStorage.getItem('chat_translate_source_lang')
                || '日本語') || '日本語'
            );
            setTranslateTargetLang(
                normalizeTranslationLangLabel(localStorage.getItem(`chat_translate_lang_${activeCharacterId}`)
                || localStorage.getItem('chat_translate_lang')
                || '中文') || '中文'
            );
            try {
                setTranslationExpanded(JSON.parse(localStorage.getItem(`chat_translate_expanded_${activeCharacterId}`) || 'false'));
            } catch { setTranslationExpanded(false); }
            setTranslationStyle(readChatTranslationStyle(activeCharacterId));
            setSubtitleSettings(readSubtitleSettings(activeCharacterId));
            // The message refresh effect below also runs on character changes.
            // Reset its window here before it issues the single initial read.
            setVisibleCount(LOAD_BATCH_SIZE);
            visibleCountRef.current = LOAD_BATCH_SIZE;
            lastMsgIdRef.current = null;
            scrollThrottleRef.current = 0;
            setLastTokenUsage(null);
            setReplyTarget(null);
            setSelectionMode(false);
            setSelectedMsgIds(new Set());
            setRetainRecentForVectorize(false);
            setVectorizeResult(null);
            setShowingTargetIds(new Set());
            // 从收藏跳到另一位角色的聊天时，收藏页要留着等返回
            const keepFavorites = pendingFavoriteJumpRef.current?.charId === activeCharacterId;
            historyWindow.close();
            setSearchPage('closed');
            if (!keepFavorites) setFavoritesPage('closed');
        }
    }, [activeCharacterId]);

    // 进入/切换角色时触发「登场」过场。useLayoutEffect 在浏览器绘制前置真，
    // 让过场层先盖住，避免一帧闪到新角色的空聊天界面。
    useLayoutEffect(() => {
        if (!activeCharacterId || osTheme.chatCharacterSwitchAnimationEnabled === false) {
            setShowEntry(false);
            return;
        }
        setShowEntry(true);
    }, [activeCharacterId, osTheme.chatCharacterSwitchAnimationEnabled]);

    useEffect(() => {
        const onScheduleChange = (event: Event) => {
            const detail = (event as CustomEvent<ScheduleChangeEventDetail>).detail;
            if (!detail || detail.charId !== activeCharIdRef.current) return;
            setScheduleData(detail.schedule);
            setScheduleChangeNotice(detail);
        };
        // 云端生成的日程落地：只刷新，不弹「日程改动」提示。
        const onScheduleLanded = (event: Event) => {
            const detail = (event as CustomEvent<ScheduleLandedEventDetail>).detail;
            if (detail?.charId === activeCharIdRef.current) setScheduleData(detail.schedule);
        };
        let readVersion = 0;
        const onAppointment = (event: Event) => {
            const current = charRef.current;
            if (!current || !isScheduleFeatureOn(current) || !(event as CustomEvent<{charIds: string[]}>).detail?.charIds.includes(current.id)) return;
            const version = ++readVersion;
            void getDailyScheduleForChar(current).then(schedule => {
                if (version === readVersion && current.id === activeCharIdRef.current) setScheduleData(schedule);
            }).catch(error => console.warn('刷新固定约定失败', error));
        };
        window.addEventListener(CONTRACT_APPOINTMENTS_CHANGED, onAppointment);
        window.addEventListener(SCHEDULE_CHANGE_EVENT, onScheduleChange);
        window.addEventListener(SCHEDULE_LANDED_EVENT, onScheduleLanded);
        return () => {
            readVersion++;
            window.removeEventListener(CONTRACT_APPOINTMENTS_CHANGED, onAppointment);
            window.removeEventListener(SCHEDULE_CHANGE_EVENT, onScheduleChange);
            window.removeEventListener(SCHEDULE_LANDED_EVENT, onScheduleLanded);
        };
    }, []);

    useEffect(() => setScheduleChangeNotice(null), [activeCharacterId]);

    // Auto-generate daily schedule (fire-and-forget on chat load)
    // 总开关关闭时完全跳过：不查询 DB、不调用副 API、不跑兜底
    useEffect(() => {
        if (!char || !apiConfig.apiKey) return;
        if (!isScheduleFeatureOn(char)) {
            setScheduleData(null);
            return;
        }
        let current = true;
        getDailyScheduleForChar(char).then(existing => {
            if (!current) return;
            if (!existing?.generatedAt) {
                if (existing) setScheduleData(existing);
                // Generate in background, don't block chat
                generateDailySchedule(char, false);
            } else {
                setScheduleData(existing);
            }
        }).catch(() => {});
        return () => { current = false; };
    }, [activeCharacterId, char?.scheduleFeatureEnabled, char?.customTimezoneEnabled, char?.customTimezone, charDateKey]);

    // 每次真正打开聊天设置时从角色持久化值重新初始化；避免用户在记忆宫殿页
    // 切换全自动模式后，隐藏着的 Chat 组件仍带着旧拉杆状态。
    useEffect(() => {
        if (modalType !== 'chat-settings' || !char) return;
        setSettingsContextLimit(char.contextLimit || 500);
        setSettingsContextRangeMode(resolveContextRangeMode(char));
        setSettingsHideSysLogs(char.hideSystemLogs || false);
        setSettingsHtmlModeCustomPrompt((char as any).htmlModeCustomPrompt || '');
        setSettingsInputPreferences(inputPreferences);
    }, [modalType, char?.id]);

    // Load all messages when history-manager modal opens
    useEffect(() => {
        let current = true;
        setHistoryLoadedFor(null);
        if (modalType !== 'history-manager' && modalType !== 'memory-line-calibration') {
            // 原文范围和水位校准共用历史；离开两者后不再让聊天页持有整份旧消息。
            setAllHistoryMessages(previous => previous.length ? [] : previous);
            return;
        }
        if (modalType === 'history-manager' && activeCharacterId) {
            DB.getMessagesByCharId(activeCharacterId, true).then(allMsgs => {
                // 范围管理必须使用 AI 可能读取的完整私聊序列，不能先按聊天界面显示偏好
                // 隐掉系统/约会/通话消息，否则「最近 N 条」起点会与真实 prompt 发生偏移。
                if (current) {
                    setAllHistoryMessages(allMsgs);
                    setHistoryLoadedFor(activeCharacterId);
                }
            }).catch(error => {
                console.warn('[Chat] 读取原文范围失败', error);
                if (current) {
                    setAllHistoryMessages([]);
                    addToast('读取聊天记录失败，请重新打开原文范围。', 'error');
                }
            });
        }
        return () => { current = false; };
    }, [modalType, activeCharacterId]);

    useEffect(() => {
        const savedPrompts = localStorage.getItem('chat_archive_prompts');
        if (savedPrompts) {
            try {
                const parsed = JSON.parse(savedPrompts);
                const merged = [...DEFAULT_ARCHIVE_PROMPTS, ...parsed.filter((p: any) => !p.id.startsWith('preset_'))];
                setArchivePrompts(merged);
            } catch(e) {}
        }
        const savedId = localStorage.getItem('chat_active_archive_prompt_id');
        if (savedId && archivePrompts.some(p => p.id === savedId)) setSelectedPromptId(savedId);
    }, []);

    // A mounted browser tab may be frozen in the background. Only acknowledge a
    // successful read while this conversation is still on screen.
    const canRead = !!char && !isLocked && !liveTrial && (activeApp === AppID.Chat || !!homePhone);
    useLayoutEffect(() => {
        if (canRead && activeCharacterId) return registerChatReader(activeCharacterId);
    }, [activeCharacterId, canRead]);
    useEffect(() => {
        if (!activeCharacterId) return;
        let current = true;
        const refresh = async () => {
            const loaded = await reloadMessages(visibleCountRef.current);
            if (loaded && current && canRead && document.visibilityState === 'visible') clearUnread(activeCharacterId);
        };
        void refresh();
        const stop = canRead && subscribePageForeground(() => {
            setInstantChatPending(!!getInstantChatPending(activeCharacterId));
            if (!historyWindow.isOpen()) void refresh();
        });
        return () => { current = false; if (stop) stop(); };
    }, [lastMsgTimestamp, activeCharacterId, char?.hideSystemLogs, reloadMessages, clearUnread, canRead]);

    // 即时对话待收记录的跨标签页补听。同一聊天开两个标签页时，回复推送到达后 SW 把
    // 广播发给所有 client，后台标签页的 flush 可能先抢到并落库——销账的 CustomEvent
    // 只在它自己那边派发，这边收不到，「正在输入…」就会无限常亮、回复也不上屏。
    // 待收记录本来就落在 localStorage，而 storage 事件恰好只在「其他」标签页触发，
    // 正好补上这条缝：这个 key 一变，就照上面 CustomEvent 那套处理走——刷新指示灯，
    // 并重载消息把对方标签页落的库带上屏。同标签页内的 CustomEvent 机制保持不动。
    useEffect(() => {
        const onStorage = (e: StorageEvent) => {
            // 严格按 key 过滤，别的 localStorage 变动（草稿、翻译开关等）一概不理。
            if (e.key !== AMSG_INSTANT_CHAT_PENDING_LS_KEY) return;
            const charId = activeCharIdRef.current;
            setInstantChatPending(!!charId && !!getInstantChatPending(charId));
            if (charId) reloadMessages(visibleCountRef.current);
        };
        window.addEventListener('storage', onStorage);
        return () => window.removeEventListener('storage', onStorage);
    }, [reloadMessages]);

    useEffect(() => {
        visibleCountRef.current = visibleCount;
    }, [visibleCount]);

    // （旧的"首次自动归档 banner"已移除，自动归档改为用户在神经链接里显式 opt-in）

    // buff 同步已上移到 OSContext 的 App 级 'emotion-updated' 监听 (无条件按事件 charId 更新内存,
    // 不再受"当前是否开着该角色聊天页"限制). 之前这里有个 `charId === activeCharacterId` 守卫的
    // handler, 导致云端回复时用户不在该角色页的话 buff 回不到前端 (只落 DB), 故移除, 同时
    // 避免和 OSContext 双写.

    const handleInputChange = (val: string) => {
        setInput(val);
        if (val.trim()) localStorage.setItem(draftKey, val);
        else localStorage.removeItem(draftKey);
    };

    const animatedDecorations = useMemo(() => hasDecorationMotion(
        osTheme.chatChromeCustomCss, char?.chromeCustomCss, activeTheme.customCss,
    ), [osTheme.chatChromeCustomCss, char?.chromeCustomCss, activeTheme.customCss]);
    useChatDecorationViewport(scrollRef, activeCharacterId, !!char && animatedDecorations);

    useLayoutEffect(() => {
        if (!scrollRef.current || selectionMode) return;
        const currentLastId = messages.length > 0 ? messages[messages.length - 1].id : null;
        // Only auto-scroll when a new message is appended (ID changes),
        // not when loading older history or updating existing messages in-place.
        // windowed 模式下用户在翻旧消息，不要被新消息打断滚走。
        if (currentLastId !== lastMsgIdRef.current) {
            if (!browsingHistory) {
                pendingMediaAutoScrollIdRef.current = currentLastId;
                scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
            } else {
                pendingMediaAutoScrollIdRef.current = null;
            }
            lastMsgIdRef.current = currentLastId;
        }
    }, [messages, activeCharacterId, selectionMode, browsingHistory]);

    useChatViewportAnchor(scrollRef, activeCharacterId, !!char && !selectionMode && !browsingHistory);

    const handleChatScroll = useCallback(() => {
        const scroller = scrollRef.current;
        if (!scroller) return;
        const distanceFromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
        if (distanceFromBottom > 96) pendingMediaAutoScrollIdRef.current = null;
        historyWindow.handleScroll();
    }, [historyWindow.handleScroll]);

    const handleMessageMediaLoad = useCallback((messageId: number) => {
        if (browsingHistory || pendingMediaAutoScrollIdRef.current !== messageId) return;
        requestAnimationFrame(() => {
            if (pendingMediaAutoScrollIdRef.current !== messageId) return;
            const scroller = scrollRef.current;
            if (scroller) scroller.scrollTop = scroller.scrollHeight;
            pendingMediaAutoScrollIdRef.current = null;
        });
    }, [browsingHistory]);

    useEffect(() => {
        if (isTyping && scrollRef.current && !selectionMode && !browsingHistory) {
            const now = Date.now();
            if (now - scrollThrottleRef.current > 150) {
                scrollThrottleRef.current = now;
                scrollRef.current.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
            }
        }
    }, [messages, isTyping, streamingBubbles, streamingThinking, inboxStatus, recallStatus, searchStatus, diaryStatus, selectionMode, browsingHistory]);

    // 白框提示音：当 char 新发的消息成为会话最后一条时播放一次（用户自己/历史/翻旧消息都不响）。
    // 声音配置编码在白框 CSS 注释里（角色 chromeCustomCss 覆盖全局 chatChromeCustomCss），随白框分享一起走。
    useEffect(() => {
        const sync = soundSyncRef.current;
        const last = messages.length > 0 ? messages[messages.length - 1] : null;
        const lastId = last ? last.id : null;
        // 切角色 / 首次进入：只记录基线，不播（避免一打开聊天就响）；回合计时清零。
        if (sync.charId !== activeCharacterId) {
            sync.charId = activeCharacterId ?? null;
            sync.maxId = lastId;
            sync.lastAt = null;
            return;
        }
        if (lastId == null) return;
        const isNew = sync.maxId == null || lastId > sync.maxId;
        if (isNew) {
            // 仅"char 发送的、落到底部的最新一条"才触发：assistant 且非见面/通话等旁路消息。
            const src = last?.metadata?.source;
            if (last?.role === 'assistant' && src !== 'date' && src !== 'call') {
                // 回合首条即响：距上一条气泡 >3s 视为新回合，立刻响一次；同一轮后续气泡只刷新计时、不再响。
                const now = Date.now();
                if (sync.lastAt == null || now - sync.lastAt > SOUND_ROUND_GAP_MS) {
                    !homePhone && char && playChatNotificationSound('character', char.id);
                }
                sync.lastAt = now;
            }
        }
        // 基线只增不减：翻旧历史让末尾 ID 变小时不下调，返回底部也不会重复触发。
        sync.maxId = sync.maxId == null ? lastId : Math.max(sync.maxId, lastId);
    }, [messages, activeCharacterId, osTheme.chatChromeCustomCss, osTheme.chatSound, char?.chromeCustomCss, char?.chatSound]);

    const formatTime = (ts: number) => {
        return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    };

    // --- Actions ---

    const sendText = async (customContent?: string, customType?: MessageType, metadata?: any, recording?: Blob) => {
        const input = draft.read();
        if (!char || (!input.trim() && !customContent)) return;
        // 输入框的字取自闭包里的 input，清空要等重渲染才生效：同一任务里连点两下会把同一段字存两遍。
        // 从清空输入框到写库落定之间同步占位挡住第二下；写完就放开，不耽误接着发下一条。
        const fromInput = !customContent;
        if (fromInput && sendInputLockRef.current) return;
        // 只累加内存里的计数，这里不发任何请求；页面切走时才按区间报一次。见 utils/analytics.ts
        noteMessageSent();
        // 借用户"发送"这个手势解锁音频上下文，好让稍后 AI 回复时的白框提示音能顺利播放（移动端自动播放策略）。
        unlockWhiteboxAudio();
        if (char.chatVoiceEnabled && char.chatVoiceAutoPlay && isTtsReady()) {
            primeVoiceAudio(prepareChatAudio());
            if (apiConfig.ttsProvider === 'elevenlabs') streamingVoice.prime();
        }
        const text = customContent || input.trim();
        const type = customType || 'text';

        // 发消息隐含"回到当前聊天"——退出 windowed 旧消息浏览模式
        if (historyWindow.isOpen()) {
            closeHistoryWindow();
            visibleCountRef.current = LOAD_BATCH_SIZE;
            setVisibleCount(LOAD_BATCH_SIZE);
        }

        // 用户手打"麦请求"三个字 → 等价于点击麦克风按钮 (拉起麦当劳菜单)
        // 不落库, 跟按钮点击行为完全一致, 避免出现"banner 在但菜单没拉起"的诡异状态
        if (!customContent && type === 'text' && text === MCD_ACTIVATE_TRIGGER) {
            setInput(''); localStorage.removeItem(draftKey);
            if (!isMcdConfigured()) {
                addToast('请先前往设置 → 麦当劳，启用并填写 MCP Token', 'info');
                return;
            }
            setMcdAppOpen(true);
            trackEvent('打开麦当劳点单小程序');
            setShowPanel('none');
            return;
        }

        // 用户手打"瑞一杯" → 激活角色瑞幸点单模式 (注入提示词+工具+定位, 角色自己点)
        if (!customContent && type === 'text' && text === LUCKIN_ACTIVATE_TRIGGER) {
            setInput(''); localStorage.removeItem(draftKey);
            activateLuckin();
            return;
        }
        if (!customContent && type === 'text' && text === LUCKIN_DEACTIVATE_TRIGGER) {
            setInput(''); localStorage.removeItem(draftKey);
            deactivateLuckin();
            return;
        }

        if (fromInput) { sendInputLockRef.current = true; setInput(''); localStorage.removeItem(draftKey); }
        
        // 图片 / 表情消息存的是短令牌，图片二进制单独躺在 blob_assets 里，省掉 base64 那 ~33%
        // 的膨胀。同一张图之前存过就直接复用它的令牌；转不动时原样还回这条 data URL，图不会丢。
        // http 外链（网络表情）和已经是令牌的值都原样通过。
        // 注意：这条消息和下面存进相册的那条共用同一个令牌（按内容哈希认人，只存一份 Blob），
        // 所以删消息时绝不能顺手删 Blob——那会把相册里的同一张图一起删破。失去引用的 Blob
        // 交给孤儿 GC 收（见 utils/blobGc.ts）。
        const storedContent = (type === 'image' || type === 'emoji') && text.startsWith('data:')
            ? await migrateDataUrlToRef(text)
            : text;

        const imageChatContext = type === 'image'
            ? messages.slice(-10).map(m => {
                const sender = m.role === 'user' ? userProfile.name : char.name;
                const isMedia = m.type === 'image' || m.type === 'emoji' || isImageValue(m.content);
                const preview = isMedia
                    ? buildReplySnapshotContent(m)
                    : m.content.substring(0, 100);
                return `${sender}: ${preview}`;
            })
            : null;

        const msgPayload: any = { charId: char.id, role: 'user', type, content: storedContent, metadata };
        
        if (replyTarget) {
            msgPayload.replyTo = {
                // 引用图片 / 表情时快照存 '[图片]' 之类的占位符，不把令牌原样带进这条消息
                // （跟角色侧的引用快照同一个函数，口径一致）
                id: replyTarget.id,
                content: buildReplySnapshotContent(replyTarget),
                name: replyTarget.role === 'user' ? '我' : char.name
            };
            setReplyTarget(null);
        }

        let savedUserMsgId: number;
        try {
            savedUserMsgId = await DB.saveMessage(msgPayload, recording ? { blob: recording, originalText: text } : undefined);
        } catch (error) {
            // 输入框在写库前就清空了（防连点重复发送），没存进去要把字和引用还回去，不能让用户打的字凭空消失。
            console.warn('[Chat] 发送写库失败', error); // 下面已弹「发送失败」，不再用 console.error 点亮报错胶囊
            if (!customContent) {
                setInput(current => current || text);
                if (!localStorage.getItem(draftKey)) localStorage.setItem(draftKey, text);
            }
            if (msgPayload.replyTo) setReplyTarget(current => current ?? replyTarget);
            addToast('发送失败，请重试', 'error');
            return false;
        } finally {
            if (fromInput) sendInputLockRef.current = false;
        }

        if (type === 'image') {
            // 相册是消息的附带记录：保留来源消息引用供收藏/去重使用，但相册写入失败
            // 不能阻断已经落库的聊天消息。
            try {
                await DB.saveGalleryImage({
                    id: `img-${Date.now()}-${Math.random()}`,
                    charId: char.id,
                    url: storedContent,
                    timestamp: Date.now(),
                    sourceMessageId: savedUserMsgId,
                    savedDate: localDateKey,
                    chatContext: imageChatContext || undefined,
                });
                addToast('图片已保存至相册', 'info');
            } catch (err) {
                console.warn('[Chat] 图片存相册失败，消息照常发送', err);
                addToast('图片保存至相册失败，消息仍会正常发送', 'error');
            }
        }

        // 小红书链接 → xhs_card。主路径不依赖任何后端：小红书分享文案自带标题（【标题】）
        // 和笔记 id/token，直接解析就能建卡，让「没部署小红书 MCP」的用户也能让角色看到分享了哪篇笔记。
        // 配了 MCP 的话再抓详情补正文/封面/作者（锦上添花，抓失败也不影响基础卡）。
        if (type === 'text' && !metadata?.userVoice) {
            let xhsCardCreated = false;
            let webpageCardCreated = false;
            const xhsFullNote = extractXhsNoteLink(text);
            const xhsFullNoteId = xhsFullNote?.noteId;
            // 同时识别桌面/旧版 xhslink.com 与手机版新版 xhslink.cn。
            const xhsShortUrl = detectXhsShortUrl(text);
            if ((xhsFullNoteId || xhsShortUrl) && await decideLinkCard('xhsCards')) {
                let noteId = xhsFullNoteId || '';
                let xsecToken = xhsFullNote?.xsecToken;
                let sourceLink = xhsFullNote;
                let shortLinkError = '';
                // 短链（xhslink.com / xhslink.cn）不含 id/token —— 先经 sfworker 展开成真实链接再提取。
                if (!noteId && xhsShortUrl) {
                    try {
                        const finalUrl = await expandShortUrl(xhsShortUrl);
                        const expandedNote = extractXhsNoteLink(finalUrl);
                        noteId = expandedNote?.noteId || '';
                        xsecToken = expandedNote?.xsecToken;
                        sourceLink = expandedNote;
                        if (!noteId) shortLinkError = '短链返回的页面中未找到笔记地址';
                        if (isDevDebugAvailable()) console.log('[卡片调试] 小红书短链展开 →', finalUrl, '| noteId =', noteId);
                    } catch (e) {
                        console.warn('xhslink 短链展开失败:', e);
                        shortLinkError = e instanceof Error ? e.message : '短链展开失败';
                    }
                }
                // 兼容旧版「【标题 | 小红书】」和新版「标题 ... 短链 打开【小红书】」。
                // 不能直接取第一个【】块：新版唯一的括号内容是应用名，会把卡片标题错误写成“小红书”。
                const titleFromText = extractXhsShareTitle(text);

                // 拿不到 noteId（短链展开失败/被挡）就不建空卡，保留原文给用户，并明确
                // 告诉用户如何排查。此前这里完全静默，表现就是“角色能分享、用户分享不了”。
                if (noteId) {
                    // 基础卡数据来自分享文案，零后端依赖。
                    let note: any = {
                        noteId, title: titleFromText || '', desc: '', author: '',
                        authorId: '', likes: 0, xsecToken, url: sourceLink?.url, xsecSource: sourceLink?.xsecSource,
                    };

                    // 有小红书 MCP/Lite 才抓详情补全（正文/封面/作者/赞数）。
                    const mcpUrl = realtimeConfig?.xhsMcpConfig?.serverUrl;
                    if (mcpUrl && realtimeConfig?.xhsMcpConfig?.enabled) {
                        try {
                            const noteUrl = sourceLink?.url || `https://www.xiaohongshu.com/explore/${noteId}${xsecToken ? `?xsec_token=${encodeURIComponent(xsecToken)}&xsec_source=pc_share` : ''}`;
                            // loadAllComments：和角色自己浏览笔记 (XHS_DETAIL) 一致地把评论区也抓回来，
                            // 否则 user 分享的笔记只有标题/正文，角色读不到评论（char 分享给 user 的却能看到）。
                            const result = await XhsMcpClient.getNoteDetail(mcpUrl, noteUrl, xsecToken, { loadAllComments: true });
                            if (isDevDebugAvailable()) console.log('[卡片调试] 小红书抓取 result =', result);
                            if (result.success && result.data) {
                                const fetched = normalizeXhsLiteDetail(result.data);
                                // 抓到的字段补全基础卡；id/标题/token 保底，标题优先文案标题（更完整可读）。
                                note = { ...note, ...fetched, noteId: fetched.noteId || note.noteId, title: titleFromText || fetched.title || note.title, xsecToken: fetched.xsecToken || xsecToken,
                                    url: sourceLink?.url || fetched.url, xsecSource: sourceLink?.xsecSource || fetched.xsecSource };
                            } else if (!result.success) {
                                // 基础卡仍然可以发送，只提示详情读取失败，避免误以为整次分享失败。
                                addToast(`小红书正文读取失败，已发送基础卡片。请尝试开启或关闭网络代理工具、切换 Wi‑Fi/流量，或检查 Lite 配置。${result.error ? `（${result.error}）` : ''}`, 'info');
                            }
                        } catch (e) {
                            console.warn('XHS link fetch via MCP failed (已用文案兜底):', e);
                            addToast('小红书正文读取失败，已发送基础卡片。请尝试开启或关闭网络代理工具、切换 Wi‑Fi/流量，或检查 Lite 配置。', 'info');
                        }
                    }

                    await DB.saveMessage({
                        charId: char.id,
                        role: 'user',
                        type: 'xhs_card',
                        content: note.title || '小红书笔记',
                        metadata: { ...metadata, xhsNote: note, originalShareText: text, originalShareUrl: detectFirstUrl(text) || xhsShortUrl }
                    });
                    // F12 调试（仅开发分支）：打印卡片存了啥 + 角色实际会读到的文本。
                    if (isDevDebugAvailable()) {
                        console.log('[卡片调试] 小红书卡片·metadata =', note);
                        console.log('[卡片调试] 小红书卡片·角色将读到 =\n' + normalizeMessageContent(
                            { type: 'xhs_card', role: 'user', content: note.title || '小红书笔记', metadata: { xhsNote: note } } as any,
                            char.name, userProfile.name,
                        ));
                    }
                    xhsCardCreated = true;
                } else {
                    addToast(`小红书链接解析失败，原消息已保留。通常是网络或代理导致短链无法展开：请尝试开启或关闭网络代理工具、切换 Wi‑Fi/流量${packageHas('xiaohongshu') ? '，并检查网络代理与小红书 Lite 配置' : ''}。${shortLinkError ? `（${shortLinkError}）` : ''}`, 'error');
                }
            }

            // 通用网页分享：检测到普通 http(s) 链接 → 抓取正文存成 webpage_card，
            // 让角色"看见"网页内容。跳过 XHS 链接（上面已有专门的 MCP 卡片路径）。
            // 视频平台链接（抖音/B站/快手…）Jina 基本抓不到东西（SPA+登录墙），
            // 优先走 apizero 视频解析拿标题/作者/封面/热度；失败降级回通用网页抓取。
            const sharedUrl = detectFirstUrl(text);
            if (sharedUrl && !isXhsUrl(sharedUrl) && !(xhsFullNoteId || xhsShortUrl) && await decideLinkCard('linkCards')) {
                let webpage: ExtractedWebpage | null = null;
                if (isVideoShareUrl(sharedUrl)) {
                    try {
                        addToast('正在解析视频链接…', 'info');
                        webpage = await parseVideoShareUrl(sharedUrl);
                    } catch (e) {
                        console.warn('Video parse failed, fallback to webpage fetch:', e);
                    }
                }
                if (!webpage) {
                    try {
                        addToast('正在读取网页内容…', 'info');
                        webpage = await extractWebpageContent(sharedUrl);
                    } catch (e: any) {
                        console.warn('Webpage fetch failed:', e);
                        addToast(`网页抓取失败：${e?.message || '可能被该站点拦截，请更换链接或稍后再试。'}`, 'error');
                    }
                }
                if (webpage) {
                    await DB.saveMessage({
                        charId: char.id,
                        role: 'user',
                        type: 'webpage_card',
                        content: webpage.title,
                        metadata: { ...metadata, webpage, originalShareText: text, originalShareUrl: sharedUrl },
                    });
                    // F12 调试（仅开发分支）：打印卡片存了啥 + 角色实际会读到的文本。
                    if (isDevDebugAvailable()) {
                        console.log('[卡片调试] 网页卡片·metadata =', webpage);
                        console.log('[卡片调试] 网页卡片·角色将读到 =\n' + normalizeMessageContent(
                            { type: 'webpage_card', role: 'user', content: webpage.title, metadata: { webpage } } as any,
                            char.name, userProfile.name,
                        ));
                    }
                    webpageCardCreated = true;
                }
            }

            // 原文和链接已完整保存在卡片 metadata；仅建卡成功后移除重复的文字消息。
            if ((xhsCardCreated || webpageCardCreated) && savedUserMsgId) {
                await DB.deleteMessage(savedUserMsgId);
            }
        }

        await reloadMessages(visibleCountRef.current);
        // 自动回复模式下允许连续挑表情，用户主动收起加号等面板后才计时。
        if (!inputPreferences.autoReply) setShowPanel('none');

        return true;
    };

    const handleSendText = async (customContent?: string, customType?: MessageType, metadata?: any, recording?: Blob) => {
        // 只在 iOS 安装包里生效。只看用户在输入框里亲手打的字；只在本机判断，原文和结果不进记录、不发给模型。
        if (IS_IOS_PACKAGE && customContent === undefined && customType === undefined) void selfHarmNotice.check(draft.read());
        const finish = autoReply.beginSend(char?.id || null);
        try {
            const sent = await sendText(customContent, customType, metadata, recording);
            finish(sent === true && (!customType || ['text', 'image', 'emoji'].includes(customType)));
        } catch (error) {
            finish(false);
            throw error;
        }
    };

    // 用户点开「收到的转账」卡（角色发来、待处理）选择接收 / 退回：
    // 标记原转账状态 + 补一张回执小卡（role=user，角色侧 prompt 会看到 [[记录:TRANSFER|to=user|...|status=已收下/已退回]]）。
    const handleResolveTransfer = useCallback(async (msg: Message, action: 'accepted' | 'returned') => {
        if (!char) return;
        // 只处理仍待处理的转账，避免重复点击造成多张回执。
        if (msg.metadata?.receipt) return;
        if (msg.metadata?.status && msg.metadata.status !== 'pending') return;
        await DB.updateMessageMetadata(msg.id, (prev) => ({ ...(prev || {}), status: action, resolvedAt: Date.now() }));
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'transfer',
            content: action === 'accepted' ? '[已收款]' : '[已退回]',
            metadata: { receipt: action, amount: msg.metadata?.amount, ref: msg.id },
        });
        await reloadMessages(visibleCountRef.current);
    }, [char, reloadMessages]);

    const restoreLibraryCard = useCallback(async (msg: Message) => {
        if (char?.id !== msg.charId) return;
        try {
            const { message, restored } = await DB.restoreVRLibraryCardSources(msg.id, msg.charId);
            if (!message) {
                addToast('找不到原书或无法定位这一轮的批注，旧卡已保留。', 'info');
                trackEvent('补全彼方读书卡原文', { 结果: '无法定位' });
                return;
            }
            setMessages(current => current.map(m => m.id === message.id && m.charId === message.charId ? message : m));
            if (restored) trackEvent('补全彼方读书卡原文', { 结果: '已补回' });
        } catch {
            addToast('本机读取或保存失败，可以重试。', 'error');
            trackEvent('补全彼方读书卡原文', { 结果: '本机失败' });
        }
    }, [char?.id, addToast]);

    // 用户点「生活记录」代记卡选择确认 / 否决：
    // 否决 → 记录标记 rejected（不再计入注入摘要）+ 回滚银行流水（expense）+
    // 给代记角色挂一条一次性反馈，下一轮 system prompt 会告诉角色它弄错了。
    const resolvingLifeCards = useRef(new Set<number>());
    const handleResolveLifeRecord = useCallback(async (msg: Message, action: 'confirmed' | 'rejected') => {
        if (!char || char.id !== msg.charId || msg.type !== 'life_card' || msg.metadata?.duplicate) return;
        if ((msg.metadata?.reviewStatus || 'active') !== 'active' || resolvingLifeCards.current.has(msg.id)) return;
        resolvingLifeCards.current.add(msg.id);
        try {
            if (action === 'rejected' && !(await requestConfirm({
                title: '否决此代记记录？',
                message: '否决后对应的账本流水也会一并删除，无法恢复。',
                confirmText: '确认否决',
            }))) return;
            if (activeCharIdRef.current !== msg.charId) return;

            try {
                await resolveLifeRecordCard(msg, action);
                // 生活记录是所有开了开关的角色共用的，否决还会回滚银行流水。
                markAmsgStateDirtyForAll({ characters, userProfile, groups, realtimeConfig });
                trackDiaryEvent('处理角色代记的生活记录', { result: action });
                addToast(action === 'confirmed' ? '已确认记录' : '已否决，记录撤销', action === 'confirmed' ? 'success' : 'info');
            } catch (e) {
                console.error('[LifeRecord] resolve failed:', e);
            }

            // 元数据写入和生活记录分属不同事务，即使出错也只回查这张卡，保留历史窗口。
            if (activeCharIdRef.current !== msg.charId) return;
            const saved = await DB.getMessageById(msg.id);
            if (activeCharIdRef.current === msg.charId) {
                setMessages(previous => mergeLifeRecordReview(previous, msg, saved));
            }
        } catch (e) {
            console.error('[LifeRecord] refresh failed:', e);
        } finally {
            resolvingLifeCards.current.delete(msg.id);
        }
    }, [char, addToast, characters, userProfile, groups, realtimeConfig, requestConfirm]);

    // 顶栏 ⚡ 手动触发（也是「发送后自动生成回复」到点时调的那一下）。
    const handleManualTrigger = () => {
        autoReply.cancel();
        if (isTyping || instantChatPending) {
            cancelChatSendProgress(char.id);
            stopReplyRuns(char.id);
            void stopInstantChat(char.id).catch(error => {
                console.warn('[Chat] remote stop failed', error);
                addToast('已停止接收回复，但云端取消失败，后台操作可能仍在执行', 'error');
            });
            return;
        }
        triggerAI(messages);
    };

    const openCalibration = (tab: CalibrationTab = 'memory') => {
        setModalType('none');
        setShowPanel('none');
        setCalibrationTab(tab);
        setMemoryRepairOpen(true);
        trackEvent('打开对话校准');
    };

    const handleReroll = async () => {
        if (!canReroll || instantChatPending) return;
        if (isTyping || messages.length === 0) return;

        const lastTurn = trailingModelReply(messages);
        if (lastTurn.length === 0) return;
        // 上次重新生成失败留下的说明排在旧回复后面，这次成功时一起换掉。
        const keptCount = messages.indexOf(lastTurn[0]);
        const replaces = messages.slice(keptCount).map(message => message.id);

        let skipNext = false;
        if (!inputPreferences.skipRerollConfirm && !(await requestConfirm({
            title: '重新生成上一轮回复？',
            message: <span>新回复生成后，将替换最后一轮角色回复及其已合成的语音。中途停止或生成失败时保留原回复。
                    <span className="mt-4 flex"><DontRemindAgain onChange={next => { skipNext = next; }} /></span>
                </span>,
            confirmText: '重新生成',
            variant: 'warning',
        }))) return;
        if (activeCharIdRef.current !== char.id || isTypingRef.current || getInstantChatPending(char.id)) return;
        if (skipNext) {
            const prefs = { ...loadChatInputPreferences(), skipRerollConfirm: true };
            saveChatInputPreferences(prefs);
            setInputPreferences(prefs);
        }

        autoReply.cancel();
        if (playingMsgId != null && replaces.includes(playingMsgId)) {
            stopStreamingVoice();
            if (chatAudioRef.current) stopVoiceAudio(chatAudioRef.current);
        }
        rerolledReplyIds.current = new Set(replaces);
        const newHistory = messages.slice(0, keptCount);
        addToast('回溯对话中...', 'info');
        trackEvent('重新生成回复');

        // 重 roll：不注入上一轮残留的情绪 buff 与意识流（innerState），两边独立重新生成。
        triggerAI(newHistory, undefined, {
            skipEmotionInjection: true,
            rerollPrompt: buildChatRerollPrompt(lastTurn),
            replaces,
        });
    };

    const applyCalibration = async (preview: TurnPreview) => {
        if (activeCharIdRef.current !== char.id || isTypingRef.current || getInstantChatPending(char.id) || isSummarizing) {
            throw new Error('当前对话正在变化，请稍后重试。');
        }
        const release = acquireChatReply(char.id);
        if (!release) throw new Error('角色正在回复，请稍后重试。');
        try {
            const changed = await acceptRevision(preview);
            if (preview.recalledIds) recordRecallReceipt(char.id, preview.recalledIds, { replaceEmpty: true });
            markAmsgStateDirty({ char, userProfile, groups, realtimeConfig }, 'invalidate');
            trackEvent(preview.mode === 'format' ? '采用本轮格式修复' : '重新生成回复');
            if (activeCharIdRef.current === char.id) {
                setAllHistoryMessages([]);
                if (playingMsgId != null && changed.includes(playingMsgId)) {
                    stopStreamingVoice();
                    if (chatAudioRef.current) stopVoiceAudio(chatAudioRef.current);
                }
                for (const id of changed) {
                    voiceStreamAborts.current.get(id)?.abort();
                    voiceFailedRef.current.delete(id);
                }
                setReplyTarget(previous => previous && changed.includes(previous.id) ? null : previous);
                discardVoiceForMessages(changed);
                await reloadMessages(visibleCountRef.current);
            }
        } finally { release(); }
    };

    const handleImageSelect = async (file: File, original = false) => {
        const finishImage = autoReply.beginSend(char?.id || null);
        try {
            const blob = original ? file : await processImageToBlob(file, { maxWidth: 600, quality: 0.6, forceJpeg: true });
            const { token } = await putImageBlobDeduped(blob);
            if (!inputPreferences.autoReply) setShowPanel('none');
            await handleSendText(token, 'image');
            // 不 await 弹窗：等用户点掉期间不该一直挂着发送暂停。
            if (await claimLargeImageRoundNotice([...messages, { role: 'user', type: 'image', content: token }])) void requestConfirm(LARGE_IMAGE_ROUND_NOTICE);
        } catch (err: any) {
            addToast(err.message || '图片处理失败', 'error');
        } finally {
            // 是否真正发出由 handleSendText 标记；这里仅解除图片处理期间的暂停。
            finishImage(false);
        }
    };

    const [recordManagerOpen, setRecordManagerOpen] = useState(false);
    const handlePanelAction = (type: string, payload?: any) => {
        // 只统计「打开某个面板 / 开关某个能力」这几个固定入口，名单写死在这里；
        // 选表情、选分类之类的动作不上报。
        if ([
            'transfer', 'archive', 'settings', 'chrome-css', 'chrome-sound', 'fine-tune',
            'meetup', 'active-msg-2', 'away-message', 'schedule', 'mcd-request', 'luckin-request',
            'html-mode-toggle', 'html-mode-settings', 'thinking-settings', 'favorites', 'collaboration',
            // 独立小功能：点一下就是用了一次，跟「打开某个面板」同一性质。
            // send-emoji / select-category 这些是「挑哪一个」，不进名单。
            'poke', 'emoji-import', 'add-category', 'mcd-end', 'luckin-end',
        ].includes(type)) {
            trackEvent('打开聊天功能面板项', { action: type });
        }
        switch (type) {
            case 'export-chat': setShowPanel('none'); setRecordManagerOpen(true); break;
            case 'collaboration': setShowPanel('none'); setCollaborationOpen(true); break;
            case 'memory-link': openCalibration(); break;
            case 'favorites': setShowPanel('none'); setFavoritesPage('open'); break;
            case 'transfer': setModalType('transfer'); break;
            case 'poke': handleSendText('[戳一戳]', 'interaction'); break;
            case 'archive': setModalType(char?.memoryPalaceEnabled && !archiveRun.running && !archiveRun.failure ? 'archive-legacy-warning' : 'archive-settings'); break;
            case 'settings': setModalType('chat-settings'); break;
            case 'chrome-css': setShowPanel('none'); setDecorationTab('library'); setModalType('chrome-css'); break;
            case 'chrome-sound': setShowPanel('none'); setDecorationTab('sound'); setModalType('chrome-css'); break;
            case 'fine-tune': setShowPanel('none'); setDecorationTab('layout'); setModalType('chrome-css'); break;
            case 'emoji-import': setStickerManager({startImport:activeCategory}); break;
            case 'send-emoji': if (payload) handleSendText(payload.url, 'emoji', {stickerName:payload.name}); break;
            case 'delete-emoji-req': setSelectedEmoji(payload); setModalType('delete-emoji'); break;
            case 'emoji-options': setSelectedEmoji(payload); setModalType('emoji-options'); break;
            case 'add-category': setModalType('add-category'); break;
            case 'select-category': setActiveCategory(payload); break;
            case 'category-options': setSelectedCategory(payload); setModalType('category-options'); break;
            case 'delete-category-req': setSelectedCategory(payload); setModalType('delete-category'); break;
            case 'meetup': if (char) { setShowPanel('none'); openDateWithChar(char.id); } break;
            case 'active-msg-2': setShowActiveMsg2Modal(true); break;
            case 'away-message': setShowAwayMessageModal(true); break;
            case 'emotion': setModalType('schedule'); break; // 情绪已并入日程，打开同一 modal
            case 'schedule': setModalType('schedule'); break;
            case 'mcd-not-configured':
                addToast('请先前往设置 → 麦当劳，启用并填写 MCP Token', 'info');
                break;
            case 'mcd-request':
                setMcdAppOpen(true);
                trackEvent('打开麦当劳点单小程序');
                break;
            case 'mcd-end':
                handleSendText(MCD_DEACTIVATE_TRIGGER, 'text', { mcdDeactivate: true });
                break;
            case 'luckin-not-configured':
                addToast('请先前往设置 → 瑞幸，启用并填写 MCP Token', 'info');
                break;
            case 'luckin-request':
                activateLuckin();
                break;
            case 'luckin-end':
                deactivateLuckin();
                break;
            case 'html-mode-toggle': {
                if (!char) break;
                const next = !((char as any).htmlModeEnabled);
                updateCharacter(char.id, { htmlModeEnabled: next } as any);
                addToast(next ? 'HTML 模式已开启' : 'HTML 模式已关闭', next ? 'success' : 'info');
                break;
            }
            case 'html-mode-settings': {
                // 长按 → 跳进聊天设置 modal 的 HTML 模块板块 (顺便确保开关已打开, 不然滚下去看不见 textarea)
                if (!char) break;
                if (!(char as any).htmlModeEnabled) {
                    updateCharacter(char.id, { htmlModeEnabled: true } as any);
                }
                setModalType('chat-settings');
                break;
            }
            case 'thinking-settings': {
                // 「展示思考」按钮 → 打开思考链设置 modal（开关 / 翻译 API / 心象提示词）
                if (!char) break;
                setShowThinkingChainModal(true);
                break;
            }
        }
    };

    // 当前会话麦请求是否激活 (从消息历史推导, 无新存储)
    const mcdActivated = useMemo(() => isMcdActivatedInMessages(messages), [messages]);
    const [mcdAppOpen, setMcdAppOpen] = useState(false);
    // mcdMiniAppRef 声明在文件靠前 (传给 useChatAI), 这里仅占位
    const mcdConfiguredFlag = useMemo(() => isMcdConfigured(), [showPanel, mcdActivated]);

    // 瑞幸聊天点单模式: 激活态用 React state (临时会话态, 不落库)
    const [luckinMode, setLuckinMode] = useState(false);
    const [showLuckinLoc, setShowLuckinLoc] = useState(false); // 瑞一杯定位选择弹窗
    const [showLuckinHelp, setShowLuckinHelp] = useState(false); // 瑞一杯使用说明
    const luckinActivated = luckinMode;
    const [luckinAppOpen, setLuckinAppOpen] = useState(false); // 旧小程序壳, 现已不主动开
    const luckinConfiguredFlag = useMemo(() => isLuckinConfigured(), [showPanel, luckinActivated]);

    const activateLuckin = useCallback(() => {
        if (!isLuckinConfigured()) { addToast('请先前往设置 → 瑞幸，启用并填写 MCP Token', 'info'); return; }
        setShowPanel('none');
        setShowLuckinLoc(true); // 先选定位 (GPS 常抓到机房位置, 让用户选城市)
    }, [addToast]);

    // 选完定位 → 正式激活角色瑞幸模式。坐标只交给宿主代填，角色只知道选的是哪里
    const onLuckinLocationPick = useCallback((lng: number, lat: number, cityName?: string) => {
        setLuckinSessionLocation({ longitude: lng, latitude: lat });
        luckinChatRef.current = { active: true, cityName };
        setLuckinMode(true);
        setShowLuckinLoc(false);
        trackEvent('开启瑞一杯聊天点单');
        addToast(`瑞一杯已开启 ☕ 定位: ${cityName || '已设置'}`, 'info');
        // 首次启动: 自动弹一次使用说明 (之后收在 banner 的 ? 里)
        try {
            if (localStorage.getItem('aetheros.luckin.helpSeen') !== '1') {
                setShowLuckinHelp(true);
                localStorage.setItem('aetheros.luckin.helpSeen', '1');
            }
        } catch { /* ignore */ }
    }, [addToast]);

    const deactivateLuckin = useCallback(() => {
        setLuckinSessionLocation(null);
        luckinChatRef.current = { active: false };
        setLuckinMode(false);
    }, []);

    // 用户在菜单卡里点"发送给角色"时, 把购物车作为 user 消息插入
    const handleMcdSendCart = useCallback(async (items: import('../components/chat/McdCard').McdCartItem[]) => {
        if (!char || !items.length) return;
        const summary = items.map(i => `${i.name}×${i.qty}`).join('、');
        const total = items.reduce((s, c) => {
            const p = typeof c.price === 'string' ? parseFloat(c.price) : (typeof c.price === 'number' ? c.price : 0);
            return s + (isFinite(p) ? p * c.qty : 0);
        }, 0);
        const totalStr = total > 0 ? ` 共¥${total.toFixed(2)}` : '';
        const content = `想要下单：${summary}${totalStr}`;
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'mcd_card',
            content,
            metadata: { mcdCardKind: 'cart', mcdCartItems: items },
        } as any);
        await reloadMessages(visibleCountRef.current);
    }, [char, reloadMessages]);

    // 用户在菜单卡某条单品上点 💭 → 立即把这条扔给角色让 ta 评价 (候选状态, 不进购物车)
    const handleMcdCandidate = useCallback(async (item: import('../components/chat/McdCard').McdCartItem) => {
        if (!char || !item) return;
        const priceStr = typeof item.price === 'number' ? ` ¥${item.price}` : (typeof item.price === 'string' && item.price ? ` ¥${item.price}` : '');
        const content = `「${item.name}」${priceStr}—— 这个怎么样？`;
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'mcd_card',
            content,
            metadata: { mcdCardKind: 'candidate', mcdCandidate: item },
        } as any);
        await reloadMessages(visibleCountRef.current);
    }, [char, reloadMessages]);

    // 小程序内输入 → 直接保存 user 消息 + 立即触发 AI (主聊天 handleSendText 不自动触发,
    // 那是设计上的"手动 ⚡ 触发"流程, 但小程序里用户预期发完就有回复, 跳过那个步骤)。
    // 走完整 pipeline: useChatAI 在 build prompt 时会读 mcdMiniAppRef 注入小程序状态。
    const handleMcdMiniAppSend = useCallback(async (text: string) => {
        if (!char || !text.trim() || isTyping) return;
        const trimmed = text.trim();
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'text',
            content: trimmed,
            metadata: { fromMcdMiniApp: true },
        } as any);
        const recent = await DB.getRecentMessagesByCharId(char.id, 200);
        setMessagesFromGen(recent);
        triggerAI(recent);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [char, isTyping, triggerAI]);

    // 小程序状态实时同步到 ref, 让下次 send 走主 pipeline 时能注入到 system prompt
    const handleMcdMiniAppStateChange = useCallback((state: import('../utils/mcdToolBridge').McdMiniAppSnapshot) => {
        mcdMiniAppRef.current = state;
    }, []);

    // 小程序里"敲定"购物车 → 把购物车转成 cart 卡 (复用现有渲染), 之后 Phase 2
    // 会在这里挂 calculate-price + create-order。当前先让 char 看到购物车评论。
    const handleMcdAppConfirm = useCallback(async (
        cart: import('../components/mcd/McdMiniApp').CartLine[],
        ctx: import('../components/mcd/McdMiniApp').OrderContext,
    ) => {
        if (!char || !cart.length) return;
        const items: import('../components/chat/McdCard').McdCartItem[] = cart.map(l => ({
            code: l.code,
            name: l.name,
            price: l.price,
            qty: l.qty,
        }));
        const summary = items.map(i => `${i.name}×${i.qty}`).join('、');
        const total = items.reduce((s, c) => {
            const p = typeof c.price === 'string' ? parseFloat(c.price) : (typeof c.price === 'number' ? c.price : 0);
            return s + (isFinite(p) ? p * c.qty : 0);
        }, 0);
        const totalStr = total > 0 ? ` 共¥${total.toFixed(2)}` : '';
        const where = ctx.orderType === 2
            ? `外送至 ${ctx.addressLabel || ctx.addressId}`
            : `到店取餐 (${ctx.storeName || ctx.storeCode})`;
        const content = `${where} · ${summary}${totalStr}`;
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'mcd_card',
            content,
            metadata: {
                mcdCardKind: 'cart',
                mcdCartItems: items,
                mcdOrderContext: ctx,
            },
        } as any);
        await reloadMessages(visibleCountRef.current);
    }, [char, reloadMessages]);

    // ─── 瑞幸 handlers (与麦当劳同构) ───
    const handleLuckinSendCart = useCallback(async (items: import('../components/chat/LuckinCard').LuckinCartItem[]) => {
        if (!char || !items.length) return;
        const summary = items.map(i => `${i.name}×${i.qty}`).join('、');
        const total = items.reduce((s, c) => {
            const p = typeof c.price === 'string' ? parseFloat(c.price) : (typeof c.price === 'number' ? c.price : 0);
            return s + (isFinite(p) ? p * c.qty : 0);
        }, 0);
        const totalStr = total > 0 ? ` 共¥${total.toFixed(2)}` : '';
        const content = `想要下单：${summary}${totalStr}`;
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'luckin_card',
            content,
            metadata: { luckinCardKind: 'cart', luckinCartItems: items },
        } as any);
        await reloadMessages(visibleCountRef.current);
    }, [char, reloadMessages]);

    const handleLuckinCandidate = useCallback(async (item: import('../components/chat/LuckinCard').LuckinCartItem) => {
        if (!char || !item) return;
        const priceStr = (typeof item.price === 'number' || (typeof item.price === 'string' && item.price)) ? ` ¥${item.price}` : '';
        const content = `「${item.name}」${priceStr}—— 这个怎么样？`;
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'luckin_card',
            content,
            metadata: { luckinCardKind: 'candidate', luckinCandidate: item },
        } as any);
        await reloadMessages(visibleCountRef.current);
    }, [char, reloadMessages]);

    const handleLuckinMiniAppSend = useCallback(async (text: string) => {
        if (!char || !text.trim() || isTyping) return;
        const trimmed = text.trim();
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'text',
            content: trimmed,
            metadata: { fromLuckinMiniApp: true },
        } as any);
        const recent = await DB.getRecentMessagesByCharId(char.id, 200);
        setMessagesFromGen(recent);
        triggerAI(recent);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [char, isTyping, triggerAI]);

    const handleLuckinMiniAppStateChange = useCallback((state: import('../utils/luckinToolBridge').LuckinMiniAppSnapshot) => {
        luckinMiniAppRef.current = state;
    }, []);

    const handleLuckinAppConfirm = useCallback(async (
        cart: import('../components/luckin/LuckinMiniApp').CartLine[],
        ctx: import('../components/luckin/LuckinMiniApp').OrderContext,
    ) => {
        if (!char || !cart.length) return;
        const items: import('../components/chat/LuckinCard').LuckinCartItem[] = cart.map(l => ({
            code: l.code,
            name: l.name,
            price: l.price,
            qty: l.qty,
            spec: l.spec,
        }));
        const summary = items.map(i => `${i.name}×${i.qty}`).join('、');
        const total = items.reduce((s, c) => {
            const p = typeof c.price === 'string' ? parseFloat(c.price) : (typeof c.price === 'number' ? c.price : 0);
            return s + (isFinite(p) ? p * c.qty : 0);
        }, 0);
        const totalStr = total > 0 ? ` 共¥${total.toFixed(2)}` : '';
        const content = `到店自提 (${ctx.storeName || ctx.deptId}) · ${summary}${totalStr}`;
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'luckin_card',
            content,
            metadata: {
                luckinCardKind: 'cart',
                luckinCartItems: items,
                luckinOrderContext: ctx,
            },
        } as any);
        await reloadMessages(visibleCountRef.current);
    }, [char, reloadMessages]);

    // --- Schedule Handlers ---
    useEffect(() => {
        if (!char || (!profileOpen && modalType !== 'schedule')) return;
        if (!isScheduleFeatureOn(char)) { setScheduleData(null); return; }
        let current = true;
        getDailyScheduleForChar(char).then(schedule => {
            if (current) setScheduleData(schedule);
        }).catch(() => { if (current) setScheduleData(null); });
        return () => { current = false; };
    }, [modalType, profileOpen, char?.id, char?.scheduleFeatureEnabled, char?.scheduleStyle, char?.customTimezoneEnabled, char?.customTimezone, charDateKey]);

    // 日程表随 fire_pack 一起上云（角色到点按它说自己在干嘛），改完要让云端那份跟上：
    // 用户把「健身」改成「在家养病」，角色晚上还说「刚从健身房回来」就穿帮了。
    const changeScheduleSlot = async (index: number, change: (latest: DailySchedule, index: number) => DailySchedule) => {
        const target = scheduleData?.slots[index];
        if (!scheduleData || !target || target.contractSourceId) return;
        let updated: DailySchedule | null;
        try {
            updated = await updateShownSchedule(scheduleData, latest => {
                const at = latest.slots.findIndex(slot => isSameSlot(slot, target));
                return at < 0 ? null : change(latest, at);
            });
        } catch (error) {
            console.error('[Schedule] 日程修改保存失败', error);
            addToast('日程保存失败，请重试。', 'error');
            return;
        }
        if (!updated) { addToast('该时段已变更，本次修改未保存。请重新操作。', 'info'); void refreshSchedule(); return; }
        setScheduleData(prev => prev?.id === updated.id ? updated : prev);
        markAmsgStateDirty({ char, userProfile, groups, realtimeConfig });
    };
    const handleScheduleEdit = (index: number, slot: ScheduleSlot) => changeScheduleSlot(index, (latest, at) => editDailyScheduleSlot(latest, at, slot));
    const handleScheduleDelete = (index: number) => changeScheduleSlot(index, (latest, at) => ({ ...latest, slots: latest.slots.filter((_, i) => i !== at) }));

    const handleScheduleCoverChange = async (coverImage: string) => {
        if (!scheduleData) return;
        const updated = await updateShownSchedule(scheduleData, latest => ({ ...latest, coverImage }));
        if (!updated) throw new Error('当天的日程已不存在，看板图未保存');
        setScheduleData(prev => prev?.id === updated.id ? updated : prev);
    };

    // 小剧场：点某个时段的播放按钮。有缓存直接放；没有则先生成再放（forceRegenerate=重演）。
    const runTheater = (slot: ScheduleSlot | undefined, forceRegenerate: boolean) => {
        if (!char || !slot || scheduleData?.charId !== char.id || scheduleData.date !== charDateKey) return;
        setTheaterSlot(slot);
        trackEvent('打开日程小剧场', { mode: forceRegenerate ? 'replay' : 'play' });
        const key = theaterGenerationKey(scheduleData, slot);
        // 已有演出直接放；正在生成或上次失败的，先看那一轮的状态
        if (!forceRegenerate && (slot.theater?.lines.length || getGenerationState(key).status !== 'idle')) return;
        void runGeneration(key, '正在生成小剧场', async gen => {
            const index = scheduleData.slots.findIndex(item => isSameSlot(item, slot));
            if (!await generateSlotTheater(char, userProfile, scheduleData, index, apiConfig, forceRegenerate, gen.signal)) throw new Error('日程已更新。请关闭后重新选择时段。');
        });
    };

    const handlePlayTheater = (index: number) => { runTheater(scheduleData?.slots[index], false); };

    // 把这段小剧场作为卡片发到聊天。两态都「留痕」——角色都知道自己当时干了啥，
    // 区别只在 exposed：是否知道「user 看到了」。
    //   exposed=true  → TA 会发现你在偷看
    //   exposed=false → TA 不知道你看了（但照样记得自己干了啥）
    // 发卡片本身不再自动触发对话——只留痕，下次聊天角色自然带着这份记忆。
    const handleSendTheaterCard = async (slot: ScheduleSlot, exposed: boolean) => {
        if (!char || !scheduleData) return;
        if (!slot.theater || slot.theater.lines.length === 0) return;
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'theater_card',
            content: `${slot.startTime} · ${slot.activity}`,
            metadata: {
                theater: slot.theater,
                slotTime: slot.startTime,
                activity: slot.activity,
                emoji: slot.emoji,
                date: scheduleData.date,
                exposed,
            },
        });
        // 关掉播放器 + 日程 modal，回到聊天看到卡片（但不强行触发回复）
        setTheaterSlot(null);
        setProfileCharacterId(null);
        setModalType('none');
        await reloadMessages(visibleCountRef.current);
        addToast(exposed ? '已让 TA 发现你在看 👀' : '已悄悄记下 · TA 不知道你看了 🙈', 'info');
    };

    // 闸门（今天这份正在本机或云端生成）、失败退避、交云端还是本机生成都在 requestDailySchedule 里。
    // 交了云端时这里拿到 null，落地后由 SCHEDULE_LANDED_EVENT 刷新界面。
    const generateDailySchedule = async (targetChar: typeof char, forceRegenerate: boolean = false) => {
        if (!targetChar) return;
        const generate = async (gen?: GenerationTurn) => {
            const result = await requestDailySchedule(targetChar, userProfile, apiConfig, forceRegenerate, gen?.signal);
            if (!result) { if (gen) gen.continuesInCloud = true; return; }
            if (activeCharIdRef.current === targetChar.id) setScheduleData(result);
            // 跨天后台重新生成也要刷云端：不刷的话角色到点照着昨天的作息表说话。
            // 生成要等一阵子，期间角色可能改过：用最新的那份，别拿点击时的旧资料盖掉云端。
            const latest = charRef.current?.id === targetChar.id ? charRef.current : targetChar;
            markAmsgStateDirty({ char: latest, userProfile, groups, realtimeConfig });
        };
        // 自动生成失败不打扰，requestDailySchedule 自己记日志；用户点的那次在日程面板里写明原因
        if (forceRegenerate) await runGeneration(scheduleGenerationKey(targetChar), SCHEDULE_GENERATING_LABEL, generate);
        else await generate().catch(error => console.error('[Schedule] Generation error:', error));
    };

    // 手动重新生成交了云端、又没成功：原因留在代跑登记表里。之后又生成过，或用户关掉提示，就不再显示。
    useSyncExternalStore(subscribeCloudGenJobs, () => {
        const job = getScheduleCloudJob(char);
        return job ? [job.jobId, job.status, job.saving, job.seen].join() : '';
    }, () => '');
    const scheduleJob = getScheduleCloudJob(char);
    const cloudScheduleFailure = scheduleJob?.status === 'failed' && !scheduleJob.seen
        && (scheduleJob.context as Partial<{ force: boolean }> | null)?.force
        && (scheduleJob.settledAt ?? 0) > (scheduleData?.generatedAt ?? 0)
        ? describeGenerationError(new Error(scheduleJob.error?.message ?? '')) : null;
    // 交出去之后本机那一轮就结束了，进度和停止改跟云端那份走；自动生成的不管在哪里跑都从这里停
    const stopSchedule = !scheduleRun.running && char ? scheduleStopper(char) : null;
    const scheduleGeneration: GenerationView = {
        ...scheduleRun,
        ...(stopSchedule ? { running: true, label: SCHEDULE_GENERATING_LABEL, canStop: !scheduleJob?.saving, stop: stopSchedule } : {}),
        failure: isScheduleGenerating ? null : scheduleRun.failure ?? cloudScheduleFailure,
        dismiss: () => { scheduleRun.dismiss(); if (scheduleJob?.status === 'failed') updateCloudGenJob(scheduleJob.jobId, { seen: true }); },
    };

    const handleScheduleStyleChange = async (style: 'lifestyle' | 'mindful') => {
        // 正在生成时不换：旧风格那份晚落地会盖掉新风格的
        if (!char || isScheduleGenerating) return;
        // 生成方式是手动时只换风格，下一次由用户点生成
        const manual = isScheduleManual(char);
        if (!manual && scheduleData?.slots?.length && char.scheduleStyle !== style) {
            if (!(await requestConfirm({
                title: '切换日程风格并重新生成？',
                message: '今日已生成的日程将被替换。',
                confirmText: '确认切换',
                variant: 'warning',
            }))) return;
        }
        // 与情绪/意识流强制同步：启用日程时自动启用情绪感知
        const prevEmotion = char.emotionConfig;
        const nextEmotion = { ...(prevEmotion || {}), enabled: true };
        updateCharacter(char.id, { scheduleStyle: style, emotionConfig: nextEmotion });
        // Force regenerate with new style — use updated char object
        const updatedChar = { ...char, scheduleStyle: style, emotionConfig: nextEmotion };
        if (manual || !isScheduleFeatureOn(updatedChar)) return;
        // 与手动重新生成同一条路：同样过闸门、同样打脏云端状态
        await generateDailySchedule(updatedChar, true);
    };

    // 日程 / 情绪 buff 总开关
    // 关闭：清空前台 scheduleData，同时清空可能已缓存的 buff 注入（防止继续污染下一轮 prompt）
    // 打开：若还没生成今日日程，立即生成一次（按自动生成的规矩，见 requestDailySchedule）
    const handleToggleScheduleFeature = async () => {
        if (!char) return;
        const nextEnabled = !isScheduleFeatureOn(char);
        const patch: any = { scheduleFeatureEnabled: nextEnabled };
        if (nextEnabled) {
            // 与 handleScheduleStyleChange 对齐：开日程 = 同步开情绪/意识流。
            // 旧逻辑下，新角色的 emotionConfig 从未初始化（undefined），
            // 仅切总开关而不点风格时，emotionConfig?.enabled 始终落 false，
            // 副 API 闸门 (isScheduleFeatureOn && emotionConfig?.enabled) 永远过不去。
            patch.emotionConfig = { ...(char.emotionConfig || {}), enabled: true };
        } else {
            // 关闭时顺手把 buff 注入清空，避免上一轮残留继续注入
            patch.buffInjection = '';
            patch.activeBuffs = [];
        }
        updateCharacter(char.id, patch);
        if (!nextEnabled) {
            setScheduleData(null);
            addToast('日程与情绪已关闭', 'info');
            return;
        }
        addToast('日程与情绪已开启', 'success');
        // 打开后立刻尝试生成（若今日未生成且已选风格）
        const updatedChar = { ...char, ...patch };
        if (updatedChar.scheduleStyle) {
            const existing = await getDailyScheduleForChar(updatedChar).catch(() => null);
            if (existing?.generatedAt) {
                setScheduleData(existing);
            } else {
                generateDailySchedule(updatedChar, false);
            }
        }
    };

    // --- Modal Handlers ---

    /**
     * 表情库是全局的：增删改名、删分类、改分类可见范围，都会让每个角色云端 fire_pack 里
     * 那份表情清单过期。角色到点照旧清单发 [[SEND_EMOJI]]，客户端反查不到就只能落降级
     * 文本气泡——所以这几个入口都要重新打包。
     */
    const markEmojiLibraryChanged = () => markAmsgStateDirtyForAll({ characters, userProfile, groups, realtimeConfig });
    useEffect(() => {
        const refresh = (event: Event) => {
            const { charId, count } = (event as CustomEvent).detail;
            if (charId === activeCharacterId && (activeApp === AppID.Chat || homePhone)) {
                addToast('已签收 ' + count + ' 张专属表情', 'success');
                if (!historyWindow.isOpen()) void reloadMessages(visibleCountRef.current);
            }
            void loadEmojiData().catch(() => addToast('请重新打开表情栏查看新表情', 'info'));
            markEmojiLibraryChanged();
        };
        window.addEventListener('pet-stickers-received', refresh);
        return () => window.removeEventListener('pet-stickers-received', refresh);
    }, [activeApp, activeCharacterId, homePhone, activeCategory, characters, userProfile, groups, realtimeConfig, reloadMessages, addToast]);

    const handleAddCategory = async () => {
        if (!newCategoryName.trim()) {
             addToast('请输入分类名称', 'error');
             return;
        }
        const newCat = { id: `cat-${Date.now()}`, name: newCategoryName.trim() };
        await DB.saveEmojiCategory(newCat);
        await loadEmojiData();
        setActiveCategory(newCat.id);
        setModalType('none');
        setNewCategoryName('');
        addToast('分类创建成功', 'success');
    };

    const handleRenameCategory = async () => {
        if (!selectedCategory || selectedCategory.isSystem || selectedCategory.id === 'default') return;
        const name = newCategoryName.trim();
        if (!name) { addToast('分类名称不能为空', 'error'); return; }
        try {
            await DB.saveEmojiCategory({ ...selectedCategory, name });
            await loadEmojiData();
            markEmojiLibraryChanged();
            setModalType('none'); setSelectedCategory(null); setNewCategoryName('');
            addToast('分类已重命名', 'success');
        } catch { addToast('分类重命名失败', 'error'); }
    };
    const handleDownloadCategory = () => {
        if (!selectedCategory) return;
        const items = emojis.filter(e => selectedCategory.id === 'default' ? !e.categoryId || e.categoryId === 'default' : e.categoryId === selectedCategory.id);
        setEmojiExport({ emojis: items, title: selectedCategory.name });
        setModalType('none');
    };

    const handleDeleteCategory = async () => {
        if (!selectedCategory) return;
        await DB.deleteEmojiCategory(selectedCategory.id);
        await loadEmojiData();
        markEmojiLibraryChanged();
        setActiveCategory('default');
        setModalType('none');
        setSelectedCategory(null);
        addToast('分类及包含表情已删除', 'success');
    };

    const handleSaveCategoryVisibility = async (categoryId: string, allowedCharacterIds: string[] | undefined) => {
        const cat = categories.find(c => c.id === categoryId);
        if (!cat) return;
        await DB.saveEmojiCategory({ ...cat, personalOnly:false, allowedCharacterIds });
        await loadEmojiData();
        markEmojiLibraryChanged();
        setSelectedCategory(null);
        addToast(allowedCharacterIds ? `已设置 ${allowedCharacterIds.length} 个角色可见` : '已设为所有角色可见', 'success');
    };

    const handleSavePrompt = () => {
        if (!editingPrompt || !editingPrompt.name.trim() || !editingPrompt.content.trim()) {
            addToast('请填写完整', 'error');
            return;
        }
        setArchivePrompts(prev => {
            let next;
            if (prev.some(p => p.id === editingPrompt.id)) {
                next = prev.map(p => p.id === editingPrompt.id ? editingPrompt : p);
            } else {
                next = [...prev, editingPrompt];
            }
            const customOnly = next.filter(p => !p.id.startsWith('preset_'));
            localStorage.setItem('chat_archive_prompts', JSON.stringify(customOnly));
            return next;
        });
        setSelectedPromptId(editingPrompt.id);
        setModalType('archive-settings');
        setEditingPrompt(null);
    };

    const handleDeletePrompt = async (id: string) => {
        if (id.startsWith('preset_')) {
            addToast('默认预设不可删除', 'error');
            return;
        }
        const target = archivePrompts.find(p => p.id === id);
        if (!(await requestConfirm({
            title: `删除归档提示词「${target?.name || ''}」？`,
            message: '删除后不可恢复。',
            confirmText: '删除',
        }))) return;
        setArchivePrompts(prev => {
            const next = prev.filter(p => p.id !== id);
            const customOnly = next.filter(p => !p.id.startsWith('preset_'));
            localStorage.setItem('chat_archive_prompts', JSON.stringify(customOnly));
            return next;
        });
        if (selectedPromptId === id) setSelectedPromptId('preset_rational');
        addToast('预设已删除', 'success');
    };

    const createNewPrompt = () => {
        setEditingPrompt({ id: `custom_${Date.now()}`, name: '新预设', content: DEFAULT_ARCHIVE_PROMPTS[0].content });
        setModalType('prompt-editor');
    };

    const editSelectedPrompt = () => {
        const p = archivePrompts.find(a => a.id === selectedPromptId);
        if (!p) return;
        if (p.id.startsWith('preset_')) {
            setEditingPrompt({ id: `custom_${Date.now()}`, name: `${p.name} (Copy)`, content: p.content });
        } else {
            setEditingPrompt({ ...p });
        }
        setModalType('prompt-editor');
    };

    const handleBgUpload = async (file: File) => {
        try {
            // 改存 Blob：原画质不重绘，二进制进 blob_assets，字段只存 blobref 令牌
            // （省掉 base64 的 ~33% 膨胀，也不再把整张图常驻在角色行里）。
            const blob = await processImageToBlob(file, { skipCompression: true });
            const ref = await putImageBlob(blob);
            updateCharacter(char.id, { chatBackground: ref });
            addToast('聊天背景已更新', 'success');
        } catch (err) {
            addToast(imageFailure('聊天背景', err, file), 'error');
        }
    };

    const saveSettings = async () => {
        const canUseAdaptiveRange = !!(char.autoArchiveEnabled || char.contextFollowsMemoryPalaceHwm);
        const nextMode: ContextRangeMode = canUseAdaptiveRange
            ? settingsContextRangeMode
            : 'manual';
        const nextFollowsOneShotWaterline = nextMode === 'adaptive'
            && !!char.contextFollowsMemoryPalaceHwm;
        const candidate = {
            ...char,
            contextRangePolicyVersion: CONTEXT_RANGE_POLICY_VERSION,
            contextRangeMode: nextMode,
            contextLimit: settingsContextLimit,
            contextFollowsMemoryPalaceHwm: nextFollowsOneShotWaterline,
        };
        let nextUserStart = char.contextUserStartMessageId;
        try {
            const range = await loadCharacterContextRange(candidate);
            if (range.userBreakpointExpired) nextUserStart = undefined;
        } catch {
            // 保存其它设置不应被一次范围检查失败阻断；AI 请求时还会再次做同样的安全钳制。
        }
        updateCharacter(char.id, {
            contextLimit: settingsContextLimit,
            contextRangeMode: nextMode,
            contextRangePolicyVersion: CONTEXT_RANGE_POLICY_VERSION,
            contextFollowsMemoryPalaceHwm: nextFollowsOneShotWaterline,
            contextUserStartMessageId: nextUserStart,
            hideSystemLogs: settingsHideSysLogs,
            htmlModeCustomPrompt: settingsHtmlModeCustomPrompt,
        } as any);
        setInputPreferences(settingsInputPreferences);
        // 模糊匹配在查找页里改，设置面板的草稿可能是改之前的
        saveChatInputPreferences({ ...settingsInputPreferences, fuzzyHistorySearch: loadChatInputPreferences().fuzzyHistorySearch });
        setModalType('none');
        addToast('设置已保存', 'success');
    };

    const handleToggleContextSuite = () => {
        const enabled = !contextSuiteAnyEnabled;
        trackEvent('切换智能语境', {
            状态: enabled ? '开' : '关',
            此前: contextSuiteAllEnabled ? '全开' : contextSuiteAnyEnabled ? '部分开' : '全关',
        });
        updateMemoryPalaceConfig({
            featureFlags: {
                ...memoryPalaceConfig.featureFlags,
                recallRouter: enabled,
                interactionAdaptation: enabled,
                deepEngagement: enabled,
            },
        });
        addToast(enabled ? '已开启智能语境' : '已关闭智能语境，回复恢复旧流程', 'success');
    };

    const restoreAdaptiveContext = () => {
        if (!char.autoArchiveEnabled && !char.contextFollowsMemoryPalaceHwm) return;
        trackEvent('恢复自适应上下文', {
            来源: char.autoArchiveEnabled ? '全自动记忆' : '记忆水位线',
        });
        setSettingsContextRangeMode('adaptive');
        setSettingsContextLimit(500);
        updateCharacter(char.id, {
            contextRangePolicyVersion: CONTEXT_RANGE_POLICY_VERSION,
            contextRangeMode: 'adaptive',
            contextLimit: 500,
            contextFollowsMemoryPalaceHwm: !!char.contextFollowsMemoryPalaceHwm,
            contextUserStartMessageId: undefined,
        });
        addToast(
            char.autoArchiveEnabled
                ? '已恢复全自动记忆的自适应上下文'
                : '已恢复跟随记忆水位线',
            'success',
        );
    };

    const handleHistoryCleanupDone = async (plan: ChatCleanupPlan) => {
        trackEvent('清空聊天记录');
        // invalidate 而不是普通打脏：云端那份 fire_pack 里存着最近 30 条对话原文，正是
        // 用户此刻要删掉的东西。没有待触发任务的角色轮不到重传，普通打脏会被门丢掉，
        // 那份原文就永久留在 D1 里了（角色命名空间在 worker 侧没有 TTL）。
        markAmsgStateDirty({ char, userProfile, groups, realtimeConfig }, 'invalidate');
        if (activeCharIdRef.current !== plan.charId) return;
        discardVoiceForMessages(plan.ids);
        setAllHistoryMessages([]);
        setSelectedMessage(null);
        setSelectedMsgIds(new Set());
        setSelectedThinkingMsgIds(new Set());
        closeHistoryWindow();
        setVisibleCount(LOAD_BATCH_SIZE);
        visibleCountRef.current = LOAD_BATCH_SIZE;
        await reloadMessages(LOAD_BATCH_SIZE);
    };

    // 只在打开聊天设置时计算一键存入的待处理量；不开弹窗的用户没有额外 DB 扫描。
    // 这里按按钮的真实语义统计：默认处理到当前末尾，勾选后精确保留最后 10 条原文。
    useEffect(() => {
        if (modalType !== 'chat-settings' || !char?.memoryPalaceEnabled) {
            setVectorizePendingCount(null);
            return;
        }
        const controller = new AbortController();
        (async () => {
            try {
                const { getMemoryPalaceOneShotPendingCount } = await import('../utils/memoryPalace/pipeline');
                const n = await getMemoryPalaceOneShotPendingCount(
                    char.id,
                    retainRecentForVectorize ? 10 : 0,
                    controller.signal,
                );
                if (!controller.signal.aborted) setVectorizePendingCount(n);
            } catch {
                // 算不出就不显示条数，不影响按钮可用
            }
        })();
        return () => controller.abort();
    }, [modalType, char?.id, char?.memoryPalaceEnabled, retainRecentForVectorize]);

    const handleForceVectorize = async () => {
        if (!char || !char.memoryPalaceEnabled || isVectorizing) return;
        const mpEmb = memoryPalaceConfig?.embedding;
        const mpLLM = resolveAuxiliaryApi(memoryPalaceConfig?.lightLLM, apiConfig, apiPresets);
        if (!mpEmb?.baseUrl || !mpEmb?.apiKey || !isRunnableLlmApi(mpLLM)) {
            addToast('请先在记忆宫殿设置中配置向量 API，并配置对话 API 或记忆副 API', 'error');
            return;
        }

        const retainedCount = retainRecentForVectorize ? 10 : 0;
        const charIdAtStart = char.id;
        const landed = await vectorizeRun.run('正在准备', async gen => {
            const {
                processNewMessages,
                getMemoryPalaceHighWaterMark,
                getMemoryPalaceOneShotPendingCount,
                mergePalaceFragmentsIntoMemories,
            } = await import('../utils/memoryPalace/pipeline');
            const pendingBefore = await getMemoryPalaceOneShotPendingCount(char.id, retainedCount, gen.signal);
            gen.signal.throwIfAborted();
            const hwmBefore = getMemoryPalaceHighWaterMark(char.id);
            if (charIdAtStart === activeCharIdRef.current) setVectorizePendingCount(pendingBefore);
            gen.progress(pendingBefore > 0 ? `待处理 ${pendingBefore} 条` : '正在同步原文边界');

            let pipelineError: unknown;
            const pipelineResult = await processNewMessages(
                [],
                char.id,
                char.name,
                mpEmb,
                mpLLM,
                userProfile?.name || '',
                true,
                stage => gen.progress(stage),
                {
                    signal: gen.signal,
                    onError: error => { pipelineError = error; },
                    drainBuffer: true,
                    retainRecentMessages: retainedCount,
                    requireAllBatches: true,
                },
            );

            assertVectorizeSucceeded(pipelineResult, pipelineError);

            // 验证保留 0 / 10 条的边界只需最后一条待处理消息及其后的私聊 ID。
            const rangeMessages = await DB.getPrivateMessageRefs(char.id, retainedCount + 1);
            const expectedRetained = Math.min(retainedCount, rangeMessages.length);
            const targetBoundaryIndex = rangeMessages.length - expectedRetained - 1;
            const targetBoundaryId = targetBoundaryIndex >= 0 ? rangeMessages[targetBoundaryIndex].id : 0;
            const hwmAfter = getMemoryPalaceHighWaterMark(char.id);
            if (targetBoundaryId > hwmBefore && hwmAfter < targetBoundaryId) {
                throw new Error('处理未到达预定边界，原文范围保持不变。请重试。');
            }

            // 水位线只前进不回退。极少数情况下用户先“保留 0 条”又改选保留 10 条，
            // 这 10 条此前已处理；此时用手动 10 条保证原文仍可读，同时避免重复向量化。
            const waterlineAlreadyAhead = expectedRetained > 0 && hwmBefore > targetBoundaryId;
            const nextMode: ContextRangeMode = waterlineAlreadyAhead ? 'manual' : 'adaptive';
            const nextLimit = expectedRetained > 0 ? 10 : (char.contextLimit || 500);
            const updates: Record<string, any> = {
                contextRangePolicyVersion: CONTEXT_RANGE_POLICY_VERSION,
                contextRangeMode: nextMode,
                contextLimit: nextLimit,
                contextFollowsMemoryPalaceHwm: !waterlineAlreadyAhead,
                contextUserStartMessageId: undefined,
            };

            // 整理要跑好几分钟，期间记忆可能在别处改过：归档片段并进最新的列表。
            // 走到这里水位线已经推进：切到别的角色、刚点了停止也要写回，否则这批片段就没有了，所以不经 gen.commit()。
            await updateCharacter(charIdAtStart, prev => !prev.autoArchiveEnabled ? updates : {
                ...updates,
                hideBeforeMessageId: Math.max(prev.hideBeforeMessageId || 0, hwmAfter),
                ...(pipelineResult.autoArchive ? {
                    memories: mergePalaceFragmentsIntoMemories(prev.memories || [], pipelineResult.autoArchive.fragments),
                } : {}),
            });
            return {
                nextMode, nextLimit,
                pendingAfter: await getMemoryPalaceOneShotPendingCount(char.id, retainedCount, gen.signal),
                result: {
                    processedMessages: pipelineResult.processedMessages || pendingBefore,
                    storedMemories: pipelineResult.stored,
                    retainedMessages: expectedRetained,
                    waterlineAlreadyAhead,
                },
            };
        });
        if (!landed) return;
        addToast('记忆处理完成，原文范围已同步', 'success');
        if (charIdAtStart !== activeCharIdRef.current) return;
        setSettingsContextRangeMode(landed.nextMode);
        setSettingsContextLimit(landed.nextLimit);
        setVectorizePendingCount(landed.pendingAfter);
        setVectorizeResult(landed.result);
        // 处理期间弹窗可以关掉；用户已经去做别的事时不再弹出结果。
        setModalType(current => current === 'memory-vectorize-confirm' ? 'memory-vectorize-result' : current);
    };

    const handleSetHistoryStart = (messageId: number | undefined) => {
        if (!messageId) {
            updateCharacter(char.id, {
                contextUserStartMessageId: undefined,
                contextRangePolicyVersion: CONTEXT_RANGE_POLICY_VERSION,
            });
            setModalType('none');
            addToast('已清除用户断点，原文范围重新跟随拉杆上限', 'success');
            return;
        }

        const range = historyContextRange;
        const maxStart = range?.maxRangeStartMessageId;
        // 不用 Array.prototype.at：tsconfig 的 lib 没开 es2022，tsc 会报错
        const rangeMessages = range?.messages ?? [];
        const latestId = rangeMessages[rangeMessages.length - 1]?.id
            || allHistoryMessages[allHistoryMessages.length - 1]?.id;
        if (maxStart === undefined || latestId === undefined || messageId < maxStart || messageId > latestId) {
            const required = countMessagesFrom(allHistoryMessages, messageId);
            const hint = settingsContextRangeMode === 'adaptive'
                ? `该消息在全自动记忆当前原文范围之外。请先切换为自定义范围，并将拉杆调至至少 ${required} 条。`
                : required > 5000
                    ? '该消息超出上下文拉杆的 5000 条上限，无法设为用户断点。'
                    : `该消息超出当前拉杆范围，请先将上下文调至至少 ${required} 条。`;
            addToast(hint, 'error');
            return;
        }

        updateCharacter(char.id, {
            contextRangePolicyVersion: CONTEXT_RANGE_POLICY_VERSION,
            contextRangeMode: (char.autoArchiveEnabled || char.contextFollowsMemoryPalaceHwm)
                ? settingsContextRangeMode
                : 'manual',
            contextLimit: settingsContextLimit,
            contextFollowsMemoryPalaceHwm: settingsContextRangeMode === 'adaptive'
                && !!char.contextFollowsMemoryPalaceHwm,
            contextUserStartMessageId: messageId,
        });
        setModalType('none');
        addToast('已设置 AI 原文读取断点', 'success');
    };

    // 跳转到旧消息：先定位到目标周围的小窗口，再在用户滑到窗口边缘时按批次
    // 向前/向后扩展。这样既不会首次挂载整段超长 DOM，也不会把用户锁死在 51 条里。
    const handleJumpToMessageInChat = async (messageId: number): Promise<boolean> => {
        if (!activeCharacterId) return false;
        setModalType('none');
        const requestCharId = activeCharacterId;
        let allMsgs: Message[];
        try {
            allMsgs = await DB.getMessagesByCharId(requestCharId, true);
        } catch (error) {
            console.warn('[Chat] 跳转到旧消息时读取聊天记录失败', error);
            addToast('读取聊天记录失败，请重试', 'error');
            return false;
        }
        if (activeCharIdRef.current !== requestCharId) return false;
        const browseableMessages = allMsgs.filter(message => isVisibleChatMessage(message, !!char?.hideSystemLogs));
        const targetIndex = browseableMessages.findIndex(message => message.id === messageId);
        if (targetIndex < 0) {
            addToast('该记录当前未显示在聊天界面中', 'info');
            return false;
        }
        visibleCountRef.current = HISTORY_FULL_COUNT;
        setVisibleCount(HISTORY_FULL_COUNT);
        setMessages(allMsgs);
        setTotalMsgCount(browseableMessages.length);
        setShowPanel('none');
        historyWindow.open(messageId, targetIndex, browseableMessages.length, () => document.getElementById(`chat-msg-${messageId}`));
        return true;
    };

    const refreshContentFavoriteIds = useCallback(async () => {
        const items = await listContentFavorites().catch(() => []);
        setContentFavoriteIds(new Set(items.map(item => item.id)));
    }, []);

    useEffect(() => {
        void refreshContentFavoriteIds();
        window.addEventListener(CONTENT_FAVORITES_CHANGED_EVENT, refreshContentFavoriteIds);
        return () => window.removeEventListener(CONTENT_FAVORITES_CHANGED_EVENT, refreshContentFavoriteIds);
    }, [refreshContentFavoriteIds]);

    const handleToggleContentFavorite = async (msg: Message) => {
        if (!msg?.id) return;
        const favoriteId = contentFavoriteIdForMessage(msg);
        try {
            if (contentFavoriteIds.has(favoriteId)) {
                await removeContentFavoriteById(favoriteId);
                setContentFavoriteIds(previous => {
                    const next = new Set(previous);
                    next.delete(favoriteId);
                    return next;
                });
                addToast(msg.type === 'image' ? '已取消收藏图片' : '已取消收藏聊天消息', 'info');
                return;
            }
            await saveMessageContentFavorite(msg, char?.name || '未知角色');
            setContentFavoriteIds(previous => new Set(previous).add(favoriteId));
            addToast(msg.type === 'image' ? '已收藏图片（仅保存引用）' : '已收藏聊天消息', 'success');
            trackEvent(msg.type === 'image' ? '收藏聊天图片' : '收藏聊天消息');
        } catch (error) {
            console.warn('[Chat] favorite content failed', error);
            addToast('收藏失败，请稍后重试', 'error');
        }
    };

    const handleOpenFavoriteMessage = (charId: string, messageId: number, groupId?: string) => {
        if (groupId) {
            setFavoritesPage('closed');
            if (homePhone) { addToast('该收藏来自群聊，可在正式聊天中查看原对话', 'info'); return; }
            appShortcutLaunch.request({ appId: AppID.GroupChat, resourceId: groupId, messageId });
            openApp(AppID.GroupChat);
            return;
        }
        if (activeCharIdRef.current === charId) {
            void handleJumpToMessageInChat(messageId).then(jumped => { if (jumped) { setSearchPage('closed'); setFavoritesPage('away'); } });
            return;
        }
        if(homePhone){setFavoritesPage('closed');addToast('该收藏来自另一位角色，可在正式聊天中查看原对话','info');return;}
        pendingFavoriteJumpRef.current = { charId, messageId };
        setFavoritesPage('away');
        setActiveCharacterId(charId);
    };

    useEffect(() => {
        const pending = pendingFavoriteJumpRef.current;
        if (!pending || pending.charId !== activeCharacterId) return;
        pendingFavoriteJumpRef.current = null;
        const timer = window.setTimeout(() => void handleJumpToMessageInChat(pending.messageId).then(jumped => { if (!jumped) setFavoritesPage('closed'); }), 0);
        return () => window.clearTimeout(timer);
    // handleJumpToMessageInChat intentionally uses the freshly rendered character state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeCharacterId]);

    // 刚从查找页或收藏页跳来时，系统返回先回到那一页
    const returnToJumpSource = () => { if (searchPage === 'away') setSearchPage('open'); else setFavoritesPage('open'); };
    useLocalBackHandler(() => { returnToJumpSource(); return true; }, 30,
        browsingHistory && (searchPage === 'away' || favoritesPage === 'away') && modalType === 'none' && showPanel === 'none' && !selectionMode);

    const handleBackToCurrent = async () => {
        closeHistoryWindow();
        visibleCountRef.current = LOAD_BATCH_SIZE;
        setVisibleCount(LOAD_BATCH_SIZE);
        await reloadMessages(LOAD_BATCH_SIZE);
        requestAnimationFrame(() => {
            scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
        });
    };

    const handleFullArchive = async () => {
        if (!apiConfig.apiKey || !char) {
            addToast('请先配置 API Key', 'error');
            return;
        }
        const charId = char.id;
        const result = await archiveRun.run('正在准备归档', gen => runFullArchive(char, gen));
        if (!result) return;
        addToast(result, 'success');
        if (activeCharIdRef.current === charId) setModalType(current => current === 'archive-settings' ? 'none' : current);
    };

    /** 每天总结完就存：停止、失败、离开都不影响已存的日期，再次归档从未完成的日期继续。返回完成时的提示。 */
    const runFullArchive = async (char: CharacterProfile, gen: GenerationTurn): Promise<string> => {
        const allMessagesToArchive = (await DB.getMessagesByCharId(char.id, true))
            .filter(m => !char.hideBeforeMessageId || m.id >= char.hideBeforeMessageId);
        const msgsByDate: Record<string, Message[]> = {};
        allMessagesToArchive.forEach(m => {
            const d = new Date(m.timestamp);
            const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            if (!msgsByDate[dateStr]) msgsByDate[dateStr] = [];
            msgsByDate[dateStr].push(m);
        });

        const datesToProcess = Object.keys(msgsByDate).sort();
        if (datesToProcess.length === 0) {
            throw new Error('聊天记录为空，无法归档。');
        }

        trackEvent('归档聊天记录');

        let processedCount = 0;
        let hiddenCount = 0;
        const unfinishedIds = new Set(allMessagesToArchive.map(m => m.id));
        const savedMemoryIds = new Set((char.memories || []).map(m => m.id));
        let hitOutputLimit = false;
        const templateObj = archivePrompts.find(p => p.id === selectedPromptId) || DEFAULT_ARCHIVE_PROMPTS[0];
        const template = templateObj.content;

        for (let idx = 0; idx < datesToProcess.length; idx++) {
            const dateStr = datesToProcess[idx];
            gen.progress(`正在归档 ${dateStr}（${idx + 1}/${datesToProcess.length}）`);
            const dayMsgs = msgsByDate[dateStr];
            const memoryId = archivedDayMemoryId(dateStr, dayMsgs);
            if (savedMemoryIds.has(memoryId)) {
                dayMsgs.forEach(m => unfinishedIds.delete(m.id));
                processedCount++;
                continue;
            }
            const rawLog = dayMsgs
                .map(m => formatMessageWithTime(m, char.name, userProfile.name, formatTime))
                .join('\n');
            
            let prompt = template;
            const sarMemoryBoundary = buildSARMemoryBoundaryInstruction(rawLog);
            if (sarMemoryBoundary) prompt = `${sarMemoryBoundary}\n\n${prompt}`;
            prompt = prompt.replace(/\$\{dateStr\}/g, dateStr);
            prompt = prompt.replace(/\$\{char\.name\}/g, char.name);
            prompt = prompt.replace(/\$\{userProfile\.name\}/g, userProfile.name);
            prompt = prompt.replace(/\$\{rawLog.*?\}/g, rawLog.substring(0, 200000));

            const data = await safeFetchJson(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
                // 达到上限的这天由下面跳过，不拦住后面的日期
                __sullyAllowEmptyOutput: true,
                method: 'POST', signal: gen.signal,
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
                body: JSON.stringify({
                    model: apiConfig.model,
                    messages: [{ role: "user", content: prompt }],
                    temperature: 0.5,
                    max_tokens: 8000
                }),
            }, 0, 0, { appId: 'chat', appName: '消息', charId: char.id, charName: char.name, purpose: '单日记忆归档' });
            // 达到输出上限的这天不存：空的没东西存，有正文的是半句摘要，存成记忆之后就补不回来了
            if (isOutputLimitReason(readFinishReason(data))) {
                hitOutputLimit = true;
                await new Promise(r => setTimeout(r, 500));
                continue;
            }
            let summary = extractContent(data);
            summary = summary.replace(/^["']|["']$/g, '').trim();

            if (summary) {
                throwIfAborted(gen.signal);
                const memory: MemoryFragment = { id: memoryId, date: dateStr, summary: summary, mood: 'archive' };
                const remaining = new Set(unfinishedIds);
                dayMsgs.forEach(m => remaining.delete(m.id));
                await updateCharacter(char.id, prev => {
                    const landed = landArchivedDay(prev, memory, allMessagesToArchive, remaining);
                    if (landed.hideBeforeMessageId) hiddenCount = allMessagesToArchive.filter(m => m.id < landed.hideBeforeMessageId!).length;
                    return landed;
                });
                dayMsgs.forEach(m => unfinishedIds.delete(m.id));
                processedCount++;
            }
            await new Promise(r => setTimeout(r, 500));
        }

        const total = datesToProcess.length;
        const advice = hitOutputLimit ? outputLimitShortMessage(true) : '请检查 API 与模型后重试。';
        if (processedCount === 0) throw new Error(`全部 ${total} 天均未生成摘要。${advice}`);
        if (processedCount < total) throw new Error(`有 ${total - processedCount} 天未生成摘要，其余 ${processedCount} 天已归档。${advice}`);
        return `归档完成：成功归档 ${processedCount} 天${hiddenCount > 0
            ? `（已隐藏 ${hiddenCount} 条旧消息，保留最近 ${allMessagesToArchive.length - hiddenCount} 条可见）` : ''}`;
    };

    useEffect(() => {
        const refresh=(event:Event)=>{
            const owner=(event as CustomEvent).detail?.charId;
            if(!char || owner && owner!==char.id)return;
            void reloadMessages(visibleCount);
        };
        window.addEventListener('home-secrets-updated',refresh);
        window.addEventListener('friend-feed-history-updated',refresh);
        // 自定义 App 往私聊里写了消息或撤销了一笔（utils/customApps/writes.ts）
        window.addEventListener(CUSTOM_APP_CHAT_CHANGED_EVENT,refresh);
        return()=>{
            window.removeEventListener('home-secrets-updated',refresh);
            window.removeEventListener('friend-feed-history-updated',refresh);
            window.removeEventListener(CUSTOM_APP_CHAT_CHANGED_EVENT,refresh);
        };
    },[char?.id,visibleCount,reloadMessages]);

    // --- Message Management ---
    const handleDeleteMessage = async () => {
        if (!selectedMessage) return;
        const deletedId = selectedMessage.id;
        if (!(await requestConfirm({
            title: '删除此消息？',
            message: '删除后不可恢复，关联的合成语音也会一并清除。',
            confirmText: '删除',
        }))) return;
        await DB.deleteMessage(deletedId);
        discardVoiceForMessages([deletedId]);
        // 满血主动消息：云端 fire_pack 里带最近对话原文，删了消息不打脏的话，角色到点
        // 还会提起这条已经不存在的消息（快照的消息在 flush 时从 DB 重读，这里只管打脏）。
        markAmsgStateDirty({ char, userProfile, groups, realtimeConfig });
        setMessages(prev => prev.filter(m => m.id !== deletedId));
        setTotalMsgCount(prev => Math.max(0, prev - 1));
        setModalType('none');
        setSelectedMessage(null);
        addToast('消息已删除', 'success');
        trackEvent('删除一条消息');
    };

    const confirmEditMessage = async () => {
        if (!selectedMessage) return;
        const contentChanged = editContent !== selectedMessage.content;
        await DB.updateMessage(selectedMessage.id, editContent);
        // 内容变了旧语音就作废，否则语音条仍会播放编辑前的音频。
        if (contentChanged) discardVoiceForMessages([selectedMessage.id]);
        // 同 handleDeleteMessage：正文改了要让云端 fire_pack 跟上。
        if (contentChanged) markAmsgStateDirty({ char, userProfile, groups, realtimeConfig });
        setMessages(prev => prev.map(m => m.id === selectedMessage.id ? { ...m, content: editContent } : m));
        setModalType('none');
        setSelectedMessage(null);
        addToast('消息已修改', 'success');
        trackEvent('编辑一条消息');
    };

    const handleQuickReply = useCallback((message: Message) => {
        if (!char) return;
        setReplyTarget({
            ...message,
            metadata: { ...message.metadata, senderName: message.role === 'user' ? '我' : char.name }
        });
        trackEvent('引用回复一条消息');
    }, [char?.name]);

    const handleReplyMessage = () => {
        if (!selectedMessage) return;
        handleQuickReply(selectedMessage);
        setModalType('none');
    };

    const handleCopyMessage = () => {
        if (!selectedMessage) return;
        navigator.clipboard.writeText(selectedMessage.content);
        setModalType('none');
        setSelectedMessage(null);
        addToast('已复制到剪贴板', 'success');
        trackEvent('复制一条消息');
    };

    const handleDeleteEmoji = async () => {
        if (!selectedEmoji) return;
        const emojisToDelete = Array.isArray(selectedEmoji) ? selectedEmoji : [selectedEmoji];
        try {
            await Promise.all(emojisToDelete.map(emoji => DB.deleteEmoji(emoji.name)));
            addToast(Array.isArray(selectedEmoji) ? `已删除 ${selectedEmoji.length} 个表情包` : '表情包已删除', 'success');
        } catch (err) {
            console.error('Failed to delete emojis:', err);
            addToast('删除表情包失败', 'error');
        } finally {
            await loadEmojiData();
            // 放 finally：Promise.all 部分失败时也已经删掉了几个，云端那份照样过期了。
            markEmojiLibraryChanged();
            setModalType('none');
            setSelectedEmoji(null);
        }
    };

    const handleRenameEmoji = async () => {
        if (!selectedEmoji || Array.isArray(selectedEmoji)) return;
        const newName = newEmojiName.trim();
        if (!newName) { addToast('表情包名称不能为空', 'error'); return; }
        if (newName === selectedEmoji.name) { setModalType('none'); setSelectedEmoji(null); return; }
        try {
            await DB.renameEmoji(selectedEmoji.name, newName);
            addToast('表情包名称已修改', 'success');
            await loadEmojiData();
            markEmojiLibraryChanged();
            setModalType('none');
            setSelectedEmoji(null);
            setNewEmojiName('');
        } catch (err: any) {
            console.error('Failed to rename emoji:', err);
            addToast(err?.message || '修改名称失败', 'error');
        }
    };

    // --- Batch Selection ---
    const handleEnterSelectionMode = () => {
        if (selectedMessage) {
            setSelectedMsgIds(new Set([selectedMessage.id]));
            setSelectionMode(true);
            setModalType('none');
            setSelectedMessage(null);
        }
    };

    const toggleMessageSelection = useCallback((id: number) => {
        setSelectedMsgIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    const toggleThinkingSelection = useCallback((id: number) => {
        setSelectedThinkingMsgIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    // Memoized callbacks for MessageItem to avoid busting React.memo
    const handleMessageLongPress = useCallback((msg: Message) => {
        setSelectedMessage(msg);
        setModalType('message-options');
    }, []);

    const handleBatchDelete = async () => {
        const msgIdsToDelete = new Set<number>(selectedMsgIds);
        // 思维链单独勾选、但宿主消息没选 -> 只清 metadata.thinkingChain，保留消息
        const thinkingIdsToClear = new Set<number>();
        selectedThinkingMsgIds.forEach(id => {
            if (!msgIdsToDelete.has(id)) thinkingIdsToClear.add(id);
        });
        if (msgIdsToDelete.size === 0 && thinkingIdsToClear.size === 0) return;

        const summaryParts: string[] = [];
        if (msgIdsToDelete.size > 0) summaryParts.push(`删除选中的 ${msgIdsToDelete.size} 条消息`);
        if (thinkingIdsToClear.size > 0) summaryParts.push(`清除选中的 ${thinkingIdsToClear.size} 条思维链`);
        const confirmMessage = msgIdsToDelete.size > 0 && thinkingIdsToClear.size > 0
            ? `将永久删除选中的 ${msgIdsToDelete.size} 条消息，并清除选中的 ${thinkingIdsToClear.size} 条思维链，操作后不可恢复。`
            : msgIdsToDelete.size > 0
                ? `将永久删除选中的 ${msgIdsToDelete.size} 条消息，关联的合成语音也会一并清除，操作后不可恢复。`
                : `将清除选中的 ${thinkingIdsToClear.size} 条思维链，操作后不可恢复。`;
        if (!(await requestConfirm({
            title: `确认${summaryParts.join('并')}？`,
            message: confirmMessage,
            confirmText: '确认删除',
        }))) return;

        // 删消息时，如果它身上的思维链没被勾选，就尝试迁移到同一轮里下一条 assistant 消息上，
        // 让"只想删第一条输出，但想留思维链"成立
        const sorted = [...messages].sort((a, b) => a.id - b.id);
        const idxById = new Map<number, number>();
        sorted.forEach((m, i) => idxById.set(m.id, i));
        const migrations: { targetId: number; chain: string }[] = [];
        msgIdsToDelete.forEach(id => {
            const msg = messages.find(x => x.id === id);
            const chain = msg?.metadata?.thinkingChain;
            if (!msg || !chain) return;
            if (selectedThinkingMsgIds.has(id)) return; // 用户主动连思维链一起删
            const startIdx = idxById.get(id);
            if (startIdx == null) return;
            for (let i = startIdx + 1; i < sorted.length; i++) {
                const next = sorted[i];
                if (!isModelReply(next)) break; // 出了这一轮（含自定义 App 写的消息），没法挂靠了
                if (msgIdsToDelete.has(next.id)) continue;
                migrations.push({ targetId: next.id, chain: String(chain) });
                break;
            }
        });

        for (const mig of migrations) {
            await DB.updateMessageMetadata(mig.targetId, (prev) => ({ ...(prev || {}), thinkingChain: mig.chain }));
        }
        for (const id of thinkingIdsToClear) {
            await DB.updateMessageMetadata(id, (prev) => {
                if (!prev || !('thinkingChain' in prev)) return prev;
                const { thinkingChain, ...rest } = prev;
                return rest;
            });
        }
        const ids = Array.from(msgIdsToDelete);
        if (ids.length > 0) {
            await DB.deleteMessages(ids);
            discardVoiceForMessages(ids);
        }

        const migMap = new Map(migrations.map(m => [m.targetId, m.chain]));
        setMessages(prev => prev
            .filter(m => !msgIdsToDelete.has(m.id))
            .map(m => {
                if (migMap.has(m.id)) {
                    return { ...m, metadata: { ...(m.metadata || {}), thinkingChain: migMap.get(m.id) } };
                }
                if (thinkingIdsToClear.has(m.id) && m.metadata?.thinkingChain) {
                    const { thinkingChain, ...rest } = m.metadata;
                    return { ...m, metadata: rest };
                }
                return m;
            })
        );
        setTotalMsgCount(prev => Math.max(0, prev - msgIdsToDelete.size));

        const parts: string[] = [];
        if (msgIdsToDelete.size > 0) parts.push(`已删除 ${msgIdsToDelete.size} 条消息`);
        if (thinkingIdsToClear.size > 0) parts.push(`已清除 ${thinkingIdsToClear.size} 条思维链`);
        addToast(parts.join('，'), 'success');
        trackEvent('批量删除选中的消息');

        setSelectionMode(false);
        setSelectedMsgIds(new Set());
        setSelectedThinkingMsgIds(new Set());
    };

    // --- Forward Chat Records ---
    const [showForwardModal, setShowForwardModal] = useState(false);

    const savingConversationFavorite = useRef(false);
    const handleFavoriteSelected = async () => {
        if (!char || savingConversationFavorite.current) return;
        const selected = messages.filter(message => message.charId === char.id && selectedMsgIds.has(message.id));
        if (!selected.length) { addToast('请勾选消息正文后再收藏', 'info'); return; }
        savingConversationFavorite.current = true;
        try {
            await saveConversationContentFavorite(selected, char.id, char.name, userProfile.name);
            addToast(`已将 ${selected.length} 条消息合并收藏`, 'success');
            setSelectionMode(false);
            setSelectedMsgIds(new Set());
            setSelectedThinkingMsgIds(new Set());
        } catch (error) {
            addToast(error instanceof Error ? error.message : '收藏失败，请重试', 'error');
        } finally {
            savingConversationFavorite.current = false;
        }
    };

    const handleForwardSelected = () => {
        if (selectedMsgIds.size === 0) return;
        setShowForwardModal(true);
    };

    const handleForwardToCharacter = async (targetCharId: string) => {
        if (!char) return;
        const selectedMsgs = messages
            .filter(m => selectedMsgIds.has(m.id))
            .sort((a, b) => a.id - b.id);

        if (selectedMsgs.length === 0) return;

        // Build preview text (first few messages)
        const previewLines = selectedMsgs.slice(0, 4).map(m => {
            const sender = m.role === 'user' ? userProfile.name : char.name;
            return `${sender}: ${readableChatMessageText(m, { char: char.name, user: userProfile.name }).slice(0, 30)}`;
        });
        if (selectedMsgs.length > 4) previewLines.push(`... 共 ${selectedMsgs.length} 条消息`);

        const forwardData = {
            fromUserName: userProfile.name,
            fromCharName: char.name,
            count: selectedMsgs.length,
            preview: previewLines,
            messages: selectedMsgs.map(m => ({
                role: m.role,
                type: m.type,
                content: m.content,
                timestamp: m.timestamp || Date.now()
            }))
        };

        // Save forward card to target character's chat
        await DB.saveMessage({
            charId: targetCharId,
            role: 'user',
            type: 'chat_forward' as MessageType,
            content: JSON.stringify(forwardData),
        });

        // Also save a copy in the current chat so the user can see what they forwarded
        const targetChar = characters.find(c => c.id === targetCharId);
        if (char.id !== targetCharId) {
            await DB.saveMessage({
                charId: char.id,
                role: 'system',
                type: 'text' as MessageType,
                content: `[转发了 ${selectedMsgs.length} 条聊天记录给 ${targetChar?.name || ''}]`,
            });
            // Refresh messages to show the forwarding system message
            reloadMessages(visibleCountRef.current);
        }

        addToast(`已转发 ${selectedMsgs.length} 条记录给 ${targetChar?.name || ''}`, 'success');
        setShowForwardModal(false);
        setSelectionMode(false);
        setSelectedMsgIds(new Set());
    };

    const handleOpenCollaborationFile = useCallback(async (msg: Message) => {
        const assetId = String(msg.metadata?.collaborationAssetId || '');
        const fileName = String(msg.metadata?.fileName || '协同文件');
        if (!assetId) {
            addToast('该文件消息缺少原始文件引用', 'error');
            return;
        }
        const isInstallable = msg.metadata?.collaborationAttachmentKind === 'installable'
            || String(msg.metadata?.mimeType || '').includes('vnd.sullyos.installable');
        if (isInstallable) {
            setCollaborationPreviewAssetId(assetId);
            setCollaborationOpen(true);
            return;
        }
        try {
            const blob = await CollaborationStore.getAsset(assetId);
            if (!blob) {
                addToast('原始文件已不存在，无法打开', 'error');
                return;
            }
            const result = await shareOrDownloadBlob({
                blob,
                fileName,
                shareTitle: `${char?.name || '角色'}发来的文件`,
                preferDownloadOnWeb: true,
            });
            if (result === 'cancelled') return;
            addToast(result === 'shared' ? '已打开系统保存/分享' : '文件已开始下载', 'success');
        } catch (error: any) {
            addToast(error?.message || '文件打开失败', 'error');
        }
    }, [addToast, char?.name]);

    const handleCollaborationPreviewHandled = useCallback(() => {
        setCollaborationPreviewAssetId(null);
    }, []);

    // 协同工作是独立 sidecar：只有用户点「发送给 ChatApp」时才通过这个窄桥写入主消息表。
    // 其它协同会话、提示词、API 与文件都留在独立数据库，不进入主聊天 pipeline。
    const handleCollaborationTransfer = useCallback(async (
        sessionTitle: string,
        transferredMessages: CollaborationTransferMessage[],
    ) => {
        if (!char || transferredMessages.length === 0) return;
        const preview = transferredMessages.slice(0, 4).map(message => {
            const sender = message.role === 'user' ? userProfile.name : char.name;
            return `${sender}: ${message.content.replace(/\s+/g, ' ').slice(0, 36)}`;
        });
        if (transferredMessages.length > 4) preview.push(`… 共 ${transferredMessages.length} 条消息`);
        const forwardData = {
            fromUserName: userProfile.name,
            fromCharName: `${char.name} · 协同工作`,
            count: transferredMessages.length,
            preview,
            messages: transferredMessages,
            collaborationTitle: sessionTitle,
        };
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'chat_forward' as MessageType,
            content: JSON.stringify(forwardData),
            metadata: {
                source: 'collaboration_transfer',
                collaborationTitle: sessionTitle,
            },
        });
        markAmsgStateDirty({ char, userProfile, groups, realtimeConfig });
        await reloadMessages(visibleCountRef.current);
    }, [char, userProfile, groups, realtimeConfig, reloadMessages]);

    const handleCollaborationNotify = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
        addToast(message, type);
    }, [addToast]);

    const handleCollaborationArchiveToMemory = useCallback(async (
        summary: string,
        occurredAt: number,
        sourceId: string,
    ): Promise<string> => {
        if (!char) throw new Error('当前角色不存在');
        const occurred = new Date(occurredAt);
        const date = `${occurred.getFullYear()}-${String(occurred.getMonth() + 1).padStart(2, '0')}-${String(occurred.getDate()).padStart(2, '0')}`;
        const fragmentId = `collab_archive_${sourceId}`;

        if (char.memoryPalaceEnabled) {
            const embedding = memoryPalaceConfig.embedding;
            const lightLLM = resolveAuxiliaryApi(memoryPalaceConfig.lightLLM, apiConfig, apiPresets);
            if (!embedding?.baseUrl || !embedding?.apiKey || !embedding?.model || !isRunnableLlmApi(lightLLM)) {
                throw new Error('角色已开启记忆宫殿，但宫殿的向量 API 或对话/副 LLM API 尚未配置完整');
            }
            const { importExternalMemoryText, mergePalaceFragmentsIntoMemories } = await import('../utils/memoryPalace/pipeline');
            const imported = await importExternalMemoryText(
                summary,
                char.id,
                char.name,
                embedding,
                lightLLM,
                userProfile.name,
            );
            if (imported.error && imported.error !== 'no_memories') {
                throw new Error(`记忆宫殿保存失败：${imported.error}`);
            }
            if (imported.stored === 0 && imported.skipped === 0) {
                throw new Error('记忆宫殿未提取到可保存的经历');
            }
            const palaceFragment: { id: string; date: string; summary: string; mood: string } = {
                id: fragmentId,
                date,
                summary: `- ${summary}`,
                mood: 'palace',
            };
            await updateCharacter(char.id, current => ({
                memories: (current.memories || []).some(memory => memory.id === fragmentId)
                    ? current.memories
                    : mergePalaceFragmentsIntoMemories(current.memories || [], [palaceFragment]),
            }));
            return `已将本次协作的一条总结同时存入 ${char.name} 的记忆宫殿和神经链接`;
        }

        const archiveFragment: MemoryFragment = {
            id: fragmentId,
            date,
            summary,
            mood: 'collaboration',
        };
        await updateCharacter(char.id, current => ({
            memories: (current.memories || []).some(memory => memory.id === fragmentId)
                ? current.memories
                : [...(current.memories || []), archiveFragment],
        }));
        return `已将本次协作的一条总结存入 ${char.name} 的神经链接`;
    }, [apiConfig, apiPresets, char, memoryPalaceConfig.embedding, memoryPalaceConfig.lightLLM, updateCharacter, userProfile.name]);

    const handleCollaborationInstall = useCallback(async (
        artifact: CollaborationInstallableArtifact,
        targetCharacterId?: string,
    ): Promise<string> => {
        const errors = validateInstallableArtifact(artifact);
        if (errors.length > 0) throw new Error(errors[0]);
        await confirmImportedCss(installableCss(artifact));

        if (artifact.kind === 'bubble-theme') {
            const nextTheme = installableToChatTheme(artifact);
            await addCustomTheme(nextTheme);
            if (targetCharacterId) await updateCharacter(targetCharacterId, { bubbleStyle: nextTheme.id });
            const target = characters.find(item => item.id === targetCharacterId);
            return target ? `气泡主题已保存，并应用给 ${target.name}` : '气泡主题已保存到聊天装扮的气泡分类';
        }

        if (artifact.kind === 'whitebox-css') {
            const css = String(artifact.payload.css || '');
            const stored = await DB.getAssetRaw('chrome_css_presets').catch(() => null);
            const presets = Array.isArray(stored) ? stored.filter(item => item && typeof item === 'object') : [];
            const nextPreset = { name: artifact.title.slice(0, 50), code: css, swatch: '#e2e8f0' };
            await DB.saveAssetRaw('chrome_css_presets', [nextPreset, ...presets.filter((item: any) => item.name !== nextPreset.name)].slice(0, 60));
            if (targetCharacterId) await updateCharacter(targetCharacterId, { chromeCustomCss: css });
            const target = characters.find(item => item.id === targetCharacterId);
            return target ? `白框已存入预设，并应用给 ${target.name}` : '白框已保存到预设';
        }

        if (artifact.kind === 'journal-css') {
            await updateTheme({ journalAppearance: { preset: 'original', customCss: String(artifact.payload.css || '') } });
            return '交换日记美化已保存并启用';
        }

        if (artifact.kind === 'schedule-css') {
            await updateTheme({
                scheduleCardAppearance: {
                    ...(osTheme.scheduleCardAppearance || {}),
                    customCss: String(artifact.payload.css || ''),
                },
            });
            return '日程卡美化已保存并启用';
        }

        // 这两种会覆盖已有内容的作品，替换前的确认做在协同窗口的作品预览里（协同窗口盖在聊天页的确认框上面）
        if (artifact.kind === 'launcher-widget') {
            const widget = installableToLauncherWidget(artifact);
            const list = Array.isArray(osTheme.launcherCustomWidgets) ? osTheme.launcherCustomWidgets : [];
            const exists = list.some(item => item?.id === widget.id);
            await updateTheme({
                launcherCustomWidgets: exists ? list.map(item => (item?.id === widget.id ? widget : item)) : [...list, widget],
            });
            return `「${widget.name}」已${exists ? '替换组件库中的同名模板' : '加入组件库'}，整理桌面时点「组件」添加`;
        }

        if (artifact.kind === 'launcher-widget-css') {
            await updateTheme({ launcherWidgetCss: String(artifact.payload.css || '') });
            return '桌面组件样式已保存并启用';
        }

        if (artifact.kind === 'psyche-css') {
            if (!targetCharacterId) throw new Error('请选择使用心象卡美化的角色');
            await updateCharacter(targetCharacterId, { thinkingChainCustomCss: String(artifact.payload.css || '') });
            const target = characters.find(item => item.id === targetCharacterId);
            return `心象卡美化已应用给 ${target?.name || '所选角色'}`;
        }

        if (artifact.kind === 'appearance-preset') {
            const patch = installableToThemePatch(artifact);
            const presetTheme = { ...osTheme, ...patch };
            await saveAppearancePreset(artifact.title.slice(0, 50), presetTheme);
            await updateTheme(patch);
            return '整套界面已存入外观预设并启用';
        }

        // 只是把包交给应用管理的安装页，装不装由用户在那边定；返回空串，协同那边就不提示「已完成」
        if (artifact.kind === 'custom-app') {
            openAppManagerToInstall(installableToCustomAppPackage(artifact));
            return '';
        }

        if (artifact.kind === 'character-card') {
            const created = await addCharacter();
            await updateCharacter(created.id, installableToCharacterPatch(artifact));
            return `角色「${String(artifact.payload.name || artifact.title)}」已创建`;
        }

        // 新加的作品种类要在上面自己开分支，不能落进世界书安装
        if (artifact.kind !== 'worldbook') throw new Error('暂不支持安装此类作品');
        const books = installableToWorldbooks(artifact).map((book, _idx, all) => ({
            ...book,
            ...(all[0]?.category ? resolveWorldbookCategoryMeta(worldbooks, all[0].category) : {}),
        }));
        for (const book of books) await addWorldbook(book);
        if (targetCharacterId) {
            await updateCharacter(targetCharacterId, current => ({
                mountedWorldbooks: upsertMountedWorldbooks(current.mountedWorldbooks || [], books),
            }));
        }
        const target = characters.find(item => item.id === targetCharacterId);
        return target
            ? `世界书「${String(artifact.payload.category || artifact.title)}」的 ${books.length} 条内容已保存并挂载给 ${target.name}`
            : `世界书已保存到世界书库，共 ${books.length} 条`;
    }, [addCharacter, addCustomTheme, addWorldbook, characters, openAppManagerToInstall, osTheme, saveAppearancePreset, updateCharacter, updateTheme, worldbooks]);

    // 预览整组交接前，不把同一批逐条落库的正式气泡再画一遍。
    // 仅处理本轮已匹配的 ID；旧回复、未预览的卡片和二次回复仍正常显示。
    // 只依赖「有没有预览」：预览每 60ms 长一次，依赖整个气泡数组会让整条消息列表和下游的分段跟着重算。
    // 交接时 setMessages 与 streamingHandoverIds 同批更新，正式消息仍在同一帧换上（docs/performance.md）。
    const streamPreviewActive = streamingBubbles.length > 0 || !!streamingThinking;
    const renderedMessages = useMemo(() => {
        if (selectionMode || !streamPreviewActive || !streamingHandoverIds.length) return displayMessages;
        const pending = new Set(streamingHandoverIds);
        return displayMessages.filter(message => !pending.has(message.id));
    }, [displayMessages, streamPreviewActive, streamingHandoverIds, selectionMode]);

    const segmentByDay = osTheme.chatTimestampPosition === 'below_avatar';
    const lastNonSystemRenderedMessage = useMemo(() => {
        for (let i = renderedMessages.length - 1; i >= 0; i--) {
            if (renderedMessages[i].role !== 'system') return renderedMessages[i];
        }
        return null;
    }, [renderedMessages]);
    usePetChatView(
        activeApp === AppID.Chat && !homePhone && !liveTrial && !profileOpen && !selectionMode && modalType === 'none'
            && !browsingHistory && activeCharacterId === char?.id
            ? activeCharacterId : undefined,
        isTyping || (instantChatPending && activeCharIdRef.current === activeCharacterId),
        lastNonSystemRenderedMessage && lastNonSystemRenderedMessage.charId === activeCharacterId && isModelReply(lastNonSystemRenderedMessage)
            ? lastNonSystemRenderedMessage.id : undefined,
    );

    const sendProgressInList = useMemo(() => sendProgress?.messageId != null
        && renderedMessages.some(message => message.id === sendProgress.messageId && message.role === 'user'),
    [renderedMessages, sendProgress?.messageId]);

    const renderedMessageIds = useMemo(() => renderedMessages.map(message => message.id), [renderedMessages]);
    useLayoutEffect(() => {
        publishReplyDisplay(activeCharacterId, renderedMessageIds, streamingBubbles);
    }, [activeCharacterId, renderedMessageIds, streamingBubbles]);

    // 总数按库里的条数算，暂时不画的旧回复要扣掉，否则会冒出一个加载不出东西的「加载历史消息」。
    const collapsedCount = Math.max(0, totalMsgCount - (loadedMessages.length - messages.length) - displayMessages.length);
    const hasOlderHistoryWindow = !!historyWindow.range && historyWindow.range.start > 0;
    // 窗口下方还有没挂上的新消息时，正在生成的预览不接在旧消息后面
    const hasNewerHistoryWindow = !!historyWindow.range && historyWindow.range.end < chatDisplayMessages.length;

    // ── 新消息进入动画 ──────────────────────────────────────────────
    // 只让「刚追加的最新消息」（自己发的 / AI 回的）整条淡入一次。
    // 进聊天首帧、切角色、翻历史（老消息 id 更小）都不播，避免满屏一起闪。
    const animSeenMaxIdRef = useRef<number | null>(null);
    const [animatingIds, setAnimatingIds] = useState<Set<number>>(() => new Set());
    // 切角色 / 首次进入：清基线，下一轮 detect 只记录不播
    useEffect(() => {
        animSeenMaxIdRef.current = null;
        streamPreviewHandoverIdsRef.current = new Set();
        setAnimatingIds(new Set());
    }, [activeCharacterId]);
    // 检测新增：id 超过基线的才淡入；首帧只记基线不播
    useEffect(() => {
        if (displayMessages.length === 0) return;
        let maxId = -Infinity;
        for (const m of displayMessages) if (typeof m.id === 'number' && m.id > maxId) maxId = m.id;
        if (animSeenMaxIdRef.current === null) { animSeenMaxIdRef.current = maxId; return; }
        const baseline = animSeenMaxIdRef.current;
        const fresh = displayMessages
            .filter(m => typeof m.id === 'number' && m.id > baseline && !streamPreviewHandoverIdsRef.current.has(m.id))
            .map(m => m.id);
        if (fresh.length > 0) {
            setAnimatingIds(prev => { const next = new Set(prev); fresh.forEach(id => next.add(id)); return next; });
            animSeenMaxIdRef.current = maxId;
        }
    }, [displayMessages]);

    const handleTranslateThinking = useCallback(async (message: Message, signal: AbortSignal) => {
        const source = String(message.metadata?.thinkingChain || '').trim();
        const fallbackDialogueApi = resolveDialogueApi(apiConfig, char, undefined, apiPresets);
        const effectiveTranslationApi = resolveAuxiliaryApi(apiConfig.thinkingTranslationApi, fallbackDialogueApi, apiPresets);
        if (!readThinkingTranslation(source, message.metadata?.thinkingChainTranslation) && !isRunnableLlmApi(effectiveTranslationApi)) {
            setShowThinkingChainModal(true);
            throw new Error('请先在设置中配置对话 API，或在心象设置配置翻译 API。');
        }
        const translation = await translateThinkingMessage(
            message,
            apiConfig.thinkingTranslationApi,
            char?.name,
            fallbackDialogueApi,
            signal,
        );
        setMessages(previous => previous.map(row => row.id === message.id && row.charId === message.charId
            && String(row.metadata?.thinkingChain || '').trim() === source
            ? { ...row, metadata: { ...row.metadata, thinkingChainTranslation: translation } } : row));
        return translation;
    }, [apiConfig, apiPresets, char]);

    // Stable options preserve MessageItem memoization while typing or streaming.
    const thinkingChainOptions = useMemo(() => ({
        ...resolvePsycheAppearance(osTheme, char),
        onOpenSettings: () => setShowThinkingChainModal(true),
        onTranslate: handleTranslateThinking,
    }), [char?.thinkingChainStyle, char?.thinkingChainCustomColors, osTheme.chatPsyche, handleTranslateThinking]);

    // Reset active category if it becomes invisible for the current character
    useEffect(() => {
        if (activeCategory !== 'default' && visibleCategories.length > 0 && !visibleCategories.some(c => c.id === activeCategory)) {
            setActiveCategory('default');
        }
    }, [visibleCategories, activeCategory]);

    // Suggestions span all visible categories; the picker still uses its selected tab.
    const pickerEmojis = useMemo(() => emojis.filter(e => visibleCategories.some(g => g.id === (e.categoryId || 'default'))), [emojis,visibleCategories]);
    const filteredEmojis = useMemo(() => pickerEmojis.filter(e => {
        if (activeCategory === 'default') return !e.categoryId || e.categoryId === 'default';
        return e.categoryId === activeCategory;
    }), [pickerEmojis, activeCategory]);

    // Memoize ChatInputArea callbacks
    const handleSendCallback = () => handleSendText();
    const toggleVoicePanel = useCallback(() => setShowPanel(panel => panel === 'voice' ? 'none' : 'voice'), []);
    const sendVoiceRef = useRef<(text: string, blob?: Blob) => Promise<void>>(async () => {});
    sendVoiceRef.current = async (text, blob) => {
        if (!char || activeCharIdRef.current !== char.id) throw new Error('对话已切换');
        // 语音面板里不录音、直接打字发出的，也是亲手打的字；录音转写的文字不看，转写错了会误判
        if (IS_IOS_PACKAGE && !blob) void selfHarmNotice.check(text);
        await handleSendText(text, 'text', { userVoice: blob ? 'recorded' : 'typed' }, blob);
        if (activeCharIdRef.current === char.id) setShowPanel('none');
    };
    const voiceCharId = char?.id;
    const sendVoice = useCallback((text: string, blob?: Blob) => {
        if (activeCharIdRef.current !== voiceCharId) return Promise.reject(new Error('对话已切换'));
        return sendVoiceRef.current(text, blob);
    }, [voiceCharId]);
    const handleCharSelectCallback = useCallback((id: string) => { setActiveCharacterId(id); setShowPanel('none'); }, []);
    const autoReply = useChatAutoReply({
        enabled: inputPreferences.autoReply,
        conversationId: activeCharacterId || null,
        active: (activeApp === AppID.Chat || !!homePhone) && !!char,
        draft,
        blocked: showPanel !== 'none' || modalType !== 'none'
            || selectionMode || collaborationOpen || memoryRepairOpen || profileOpen || favoritesPage === 'open' || searchPage === 'open'
            || showActiveMsg2Modal || showAwayMessageModal || showThinkingChainModal
            || mcdAppOpen || luckinAppOpen || showForwardModal,
        generating: isTyping || instantChatPending,
        onGenerate: handleManualTrigger,
    });
    // 角色自定义聊天背景：字段值可能是 blobref 令牌（二进制在 IndexedDB），这里解析成能直接
    // 喂进 CSS url() 的地址；data: / http(s) 之类的非令牌值渲染期原样透传。
    // hook 必须在下面的空态早退之前调用，所以用可选链读 char。
    const resolvedChatBackground = useBlobRefUrl(homePhone?undefined:char?.chatBackground ?? osTheme.chatBackground);
    // Empty spaces are valid. Keep every hook above the empty return so adding or
    // deleting the last character does not change React's hook order.
    const mergedFineTune = useMemo(() => mergeChatFineTune(osTheme, homePhone?undefined:char?.chatFineTune), [osTheme, char?.chatFineTune,!!homePhone]);
    const chatFineTuneCss = useMemo(() => buildChatFineTuneCss({ ...mergedFineTune, chatShowTimestamp: osTheme.chatShowTimestamp }), [mergedFineTune, osTheme.chatShowTimestamp]);
    // 顶栏颜色的全部来源变了才换新令牌，ChatHeader 借它重新实测状态栏字色
    const headerToneProbeKey = useMemo(() => ({}), [osTheme, char?.chromeCustomCss, activeTheme.customCss, chatFineTuneCss, resolvedChatBackground]);
    const selectedAvatarFrameCss=useMemo(()=>avatarFrameLayer([osTheme.chatChromeCustomCss,char?.chromeCustomCss].filter(Boolean).join('\n')),[osTheme.chatChromeCustomCss,char?.chromeCustomCss]);
    const tailProfileGesture = useChatTailProfileGesture(char?.id, !selectionMode && !profileOpen && modalType === 'none' && showPanel === 'none' && !browsingHistory && messages.length > 0, openCharacterProfile, autoReply.inputFocused);
    const locatingChat = isTyping || instantChatPending;
    React.useEffect(() => {
        if (!locatingChat && char?.id) clearLocationPin(char.id);
    }, [locatingChat, char?.id]);
    const locationMessageId = useMemo(() => {
        if (!locatingChat) return;
        for (let i = messages.length - 1; i >= 0; i--) {
            if (messages[i].role === 'user') return messages[i].id;
        }
    }, [locatingChat, messages]);
    if (!char) {
        return (
            <div className="flex flex-col items-center justify-center h-full bg-[#f1f5f9] text-center px-8 gap-3">
                <div className="text-4xl">💤</div>
                <div className="text-slate-600 text-sm font-medium">暂无可用的角色</div>
                <div className="text-slate-500 text-xs leading-relaxed">当前用户空间暂无角色，可前往神经链接创建、导入或继承角色。</div>
                <button onClick={() => openApp(AppID.Character)} className="mt-2 px-4 py-2 rounded-full bg-slate-800 text-white text-xs">前往神经链接</button>
                <button onClick={homePhone?.onBack ?? closeApp} className="px-4 py-2 text-slate-500 text-xs">{homePhone ? '返回' : '返回桌面'}</button>
            </div>
        );
    }

    // 动森彩蛋模式（受「聊天联动」开关控制：关掉则聊天保持原样式）
    const acnh = osTheme.skin === 'animalcrossing' && osTheme.acnhChatSync !== false;
    const chatChromeStyle = osTheme.chatChromeStyle || 'soft';
    const chatBackgroundStyle = osTheme.chatBackgroundStyle || 'plain';
    const chatRootClass =
        chatChromeStyle === 'pixel'
            ? 'flex flex-col h-full bg-[#efe1cf] overflow-hidden relative font-sans transition-[background-image,background-color] duration-500'
            : chatChromeStyle === 'flat'
              ? 'flex flex-col h-full bg-white overflow-hidden relative font-sans transition-[background-image,background-color] duration-500'
              : chatChromeStyle === 'floating'
                ? 'flex flex-col h-full bg-[#eef2ff] overflow-hidden relative font-sans transition-[background-image,background-color] duration-500'
                : 'flex flex-col h-full bg-[#f1f5f9] overflow-hidden relative font-sans transition-[background-image,background-color] duration-500';
    // 令牌还在读盘、或者图已经丢了时 resolvedChatBackground 是 undefined，这一帧按「没设背景」
    // 的样式走，免得渲染出一个 url("undefined")。
    const chatRootStyle: React.CSSProperties = resolvedChatBackground
        ? {
            backgroundImage: `url("${resolvedChatBackground}")`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
        }
        : chatBackgroundStyle === 'grid'
          ? {
              backgroundColor: chatChromeStyle === 'pixel' ? '#efe1cf' : '#f8fafc',
              backgroundImage:
                  'linear-gradient(rgba(148,163,184,0.14) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.14) 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }
          : chatBackgroundStyle === 'paper'
            ? {
                backgroundColor: chatChromeStyle === 'pixel' ? '#f4e8d9' : '#f9f7f2',
                backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(148,163,184,0.12) 1px, transparent 0)',
                backgroundSize: '16px 16px',
              }
            : chatBackgroundStyle === 'mesh'
              ? {
                  backgroundColor: '#f8fafc',
                  backgroundImage:
                      'radial-gradient(circle at 15% 20%, rgba(59,130,246,0.18), transparent 28%), radial-gradient(circle at 85% 15%, rgba(244,114,182,0.18), transparent 24%), radial-gradient(circle at 60% 75%, rgba(45,212,191,0.18), transparent 26%)',
                }
              : {
                  backgroundImage: 'none',
                };
    // 动森彩蛋：浅奶油米黄中心（上下绿条由 header/输入栏负责），配色参考 Pocket Camp。
    const acnhRootClass = 'flex flex-col h-full overflow-hidden relative font-sans transition-[background-color] duration-500';
    const acnhRootStyle: React.CSSProperties = {
        backgroundColor: '#F6F0D8',
        backgroundImage: 'none',
    };
    const finalRootClass = acnh ? acnhRootClass : chatRootClass;
    // 动森下强制覆盖角色自定义聊天背景，保证整机一致的彩蛋观感
    // 进入/切换的过场由 CharacterEntryTransition 覆盖层负责，根容器不再自己做淡入。
    const finalRootStyle = acnh ? acnhRootStyle : chatRootStyle;
    const hasInlineVoice = !homePhone && !inputPreferences.voiceInMenuOnly;
    const chatAvatarSizeClass = osTheme.chatAvatarSize === 'small' ? 'w-7 h-7' : osTheme.chatAvatarSize === 'large' ? 'w-12 h-12' : 'w-9 h-9';
    const chatAvatarRadiusClass = osTheme.chatAvatarShape === 'square' ? 'rounded-sm' : osTheme.chatAvatarShape === 'rounded' ? 'rounded-xl' : 'rounded-full';
    const chatPendingAvatarClass = `${chatAvatarSizeClass} ${chatAvatarRadiusClass} object-cover`;

    return (
        <div className={`h-full w-full relative overflow-hidden ${homePhone ? '' : 'text-slate-900'} px-0`}>
            <ChatRuntimeStyle />
            <div
                className={`sully-chat-root sully-side-inset ${finalRootClass}`}
                data-sully-own-chrome={osTheme.chatChromeCustomCss || (!homePhone && char.chromeCustomCss) ? '' : undefined}
                style={finalRootStyle}
            >
             {/* 通常先应用布局，再叠加白框。手动点选的头像位置和显隐在专用 CSS 层中生效。 */}
             {chatFineTuneCss && <style>{chatFineTuneCss}</style>}
             {!homePhone && char.chatAppearance?.chatEmojiSize && char.chatFineTune?.enabled !== false && <style>{`.sully-chat-root { --sully-emoji-size: ${{small:96,medium:128,large:160}[osTheme.chatEmojiSize || 'small']}px; }`}</style>}
             {/* 白框自定义 CSS：全局默认在前、角色专属在后（后者叠加覆盖）。作用于 .sully-chat-* 各零件。
                 守护样式统一放在气泡主题 customCss 之后（见下），保证对所有用户 CSS 都能兜底。 */}
             {/* 心象卡片自定义 CSS（per-character）：作用于 .sully-psyche-* 各零件，编辑入口在个性装扮 / 聊天装扮的心象分栏 */}
             {!homePhone && resolvePsycheAppearance(osTheme, char).customCss && <style>{resolvePsycheAppearance(osTheme, char).customCss}</style>}
             {osTheme.chatChromeCustomCss && <BlobRefStyle css={osTheme.chatChromeCustomCss} hasInlineVoice={hasInlineVoice}/>}
             {!homePhone && char.chromeCustomCss && <BlobRefStyle css={char.chromeCustomCss} hasInlineVoice={hasInlineVoice}/>}
             {scheduleChangeNotice && (
               <ScheduleChangeNotice
                 key={scheduleChangeNotice.eventId}
                 detail={scheduleChangeNotice}
                 onDone={dismissScheduleChangeNotice}
               />
             )}
             {/* 角色「登场」过场：切换/进入时以 ta 的头像氛围铺底登场，再推进穿过进入聊天。key 切换即重放；同层弹窗必须使用不同前缀，避免残留过场遮罩。 */}
             {!homePhone && showEntry && char && (
               <CharacterEntryTransition
                 key={`character-entry:${activeCharacterId}`}
                 name={char.name}
                 avatar={char.avatar}
                 onDone={() => setShowEntry(false)}
               />
             )}

             {activeTheme.customCss && <BlobRefStyle css={activeTheme.customCss} hasInlineVoice={hasInlineVoice}/>}
             {!homePhone && selectedAvatarFrameCss && <BlobRefStyle css={selectedAvatarFrameCss} hasInlineVoice={hasInlineVoice}/>}
             {/* 气泡工坊的尾巴频率依赖直接挂在气泡上的稳定类。用户 CSS 即使给
                 ::before/::after 写了 !important，中间气泡仍会按“仅组末/隐藏”设置收起尾巴。 */}
             <style>{`
               .sully-bubble-tail-hidden::before,
               .sully-bubble-tail-hidden::after { content: none !important; display: none !important; }
             `}</style>


             {/* 守护样式（注在所有用户 CSS —— 白框全局/角色、气泡主题 customCss、心象卡片 CSS —— 之后）：
                 保证返回键和输入栏永远可见可点。坏 CSS（常随备份/分享导入）把它们隐藏/变透明/
                 pointer-events:none 时，用户会遇到「点输入框没反应、键盘唤不起来」或退不出聊天，
                 且重启、重新导入备份都无解。有了兜底，至少能退出去「外观→聊天界面→还原白框」清掉坏 CSS。
                 不锁位置与配色，正常美化不受影响。 */}
             {!homePhone && (osTheme.chatChromeCustomCss || char.chromeCustomCss || activeTheme.customCss || (char as any).thinkingChainCustomCss) && (
               <style>{`
                 .sully-chat-back{visibility:visible!important;opacity:1!important;pointer-events:auto!important;}
                 .sully-chat-inputbar{visibility:visible!important;opacity:1!important;pointer-events:auto!important;}
                 .sully-chat-inputbar textarea,.sully-chat-inputbar button{pointer-events:auto!important;visibility:visible!important;}
               `}</style>
             )}

             {/* 动森彩蛋：作用域 CSS 覆盖气泡——奶油 AI 气泡 + 蜜桃用户气泡，暖棕文字，绕开 MessageItem 复杂逻辑 */}
             {acnh && <style>{`
                .sully-bubble-ai {
                    background: #FBF4DE !important;
                    color: #6b5a3e !important;
                    border: 1.5px solid #efe6c8 !important;
                    border-radius: 24px !important;
                    box-shadow: 0 4px 10px -5px rgba(120,95,45,0.28) !important;
                }
                .sully-bubble-user {
                    background: #F5C896 !important;
                    color: #6b4a2f !important;
                    border: 1.5px solid #eeb87f !important;
                    border-radius: 24px !important;
                    box-shadow: 0 4px 10px -5px rgba(150,100,55,0.32) !important;
                }
                /* 仅动森：聊天正文放大一点 */
                .sully-bubble-ai .text-\\[15px\\], .sully-bubble-user .text-\\[15px\\] {
                    font-size: 16.5px !important;
                    line-height: 1.7 !important;
                }
             `}</style>}

             {/* 记忆整理中 — 顶部浮动胶囊（不阻塞交互，轻量无 backdrop-filter） */}
             {memoryPalaceStatus && (
                 <div
                     className="absolute top-[76px] left-1/2 z-[150] animate-fade-in"
                     style={{
                         transform: 'translateX(-50%)',
                         pointerEvents: 'none',
                         willChange: 'transform, opacity',
                     }}
                 >
                     <div
                         data-pill="memory" className="flex items-center gap-2.5 pl-2.5 pr-3.5 py-2 max-w-[18rem] sully-pill"
                         style={{
                             background: 'rgba(255,255,255,0.88)',
                             borderRadius: 999,
                             border: '1px solid rgba(99,102,241,0.18)',
                             boxShadow: '0 6px 18px -6px rgba(15,23,42,0.22)',
                         }}
                     >
                         <span
                             className="shrink-0 inline-block w-3.5 h-3.5 rounded-full border-2 border-slate-200 animate-spin sully-pill-icon"
                             style={{ borderTopColor: '#6366f1', animationDuration: '0.9s' }}
                         />
                         <span className="text-[11px] font-semibold text-slate-700 whitespace-nowrap sully-pill-title">
                             {char?.name || '角色'}正在沉思
                         </span>
                         <span className="text-[10px] text-slate-400 truncate sully-pill-note">{memoryPalaceStatus}</span>
                     </div>
                 </div>
             )}


             {/* 带 ! 才压得过 homePhone.css 给这条顶栏写的 display */}
             {homePhone ? <header className="home-phone-chat-header short-kb:!hidden">
                 <span className="home-phone-chat-avatar" aria-hidden="true">{char.name.slice(0, 1)}</span>
                 <div><strong>{chatCharacterDisplayName(char)}</strong><small>{isTyping || instantChatPending ? '正在输入…' : '在家，也想给你发消息'}</small></div>
                 <button onClick={handleManualTrigger} disabled={isTyping} aria-label="让对方回复">↗</button>
             </header> : <ChatHeader
                selectionMode={selectionMode}
                selectedCount={selectedMsgIds.size + Array.from(selectedThinkingMsgIds).filter(id => !selectedMsgIds.has(id)).length}
                onCancelSelection={() => { setSelectionMode(false); setSelectedMsgIds(new Set()); setSelectedThinkingMsgIds(new Set()); }}
                activeCharacter={char}
                isTyping={isTyping || instantChatPending}
                isSummarizing={isSummarizing}
                isEmotionEvaluating={emotionStatus === 'evaluating'}
                isMemoryPalaceProcessing={!!memoryPalaceStatus}
                memoryPalaceStatusText={memoryPalaceStatus}
                lastTokenUsage={lastTokenUsage}
                tokenBreakdown={tokenBreakdown}
                onClose={closeApp}
                onTriggerAI={handleManualTrigger}
                triggerIcon={isTyping || instantChatPending ? 'stop' : 'lightning'}
                hideTrigger={inputPreferences.sendButtonGenerates}
                onShowCharsPanel={() => setShowPanel('chars')}
                onDeleteBuff={(buffId) => {
                    const currentBuffs = char.activeBuffs || [];
                    const newBuffs = currentBuffs.filter(b => b.id !== buffId);
                    const newInjection = '';
                    updateCharacter(char.id, { activeBuffs: newBuffs, buffInjection: newInjection });
                    addToast('已删除该情绪状态', 'info');
                }}
                headerStyle={osTheme.chatHeaderStyle}
                avatarShape={osTheme.chatAvatarShape}
                headerAlign={osTheme.chatHeaderAlign}
                headerDensity={osTheme.chatHeaderDensity}
                statusStyle={osTheme.chatStatusStyle}
                chromeStyle={osTheme.chatChromeStyle}
                hideBuffs={osTheme.chatHideHeaderBuffs}
                toneProbeKey={headerToneProbeKey}
                acnh={acnh}
             />}

            <StreamingVoiceBar state={streamingVoice.state} onStop={stopStreamingVoice} />
            <div ref={scrollRef} data-panel-open={showPanel !== 'none' || undefined} {...tailProfileGesture} onScroll={handleChatScroll} onClick={() => setShowPanel('none')} className="sully-chat-messages flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain pt-6 pb-6 no-scrollbar" style={{ backgroundImage: activeTheme.type === 'custom' && activeTheme.user.backgroundImage ? 'none' : undefined }}>
                <ChatSubtitleLayer enabled={translationEnabled && translationExpanded && translationStyle === 'subtitle'} settings={subtitleSettings}>
                {browsingHistory && (
                    <ChatHistoryReturnBar onBackToCurrent={handleBackToCurrent}
                        returnLabel={searchPage === 'away' ? '返回搜索结果' : favoritesPage === 'away' ? '返回收藏' : undefined}
                        onReturn={returnToJumpSource} />
                )}
                {collapsedCount > 0 && !browsingHistory && (
                    <div className="flex justify-center mb-6">
                        <button onClick={async () => {
                            const nextVisibleCount = visibleCount + LOAD_BATCH_SIZE;
                            visibleCountRef.current = nextVisibleCount;
                            setVisibleCount(nextVisibleCount);
                            await reloadMessages(nextVisibleCount);
                        }} className="sully-chat-history-load px-4 py-2 bg-white/60 bg-white/50 backdrop-blur-sm rounded-full text-xs text-slate-500 shadow-sm border border-white hover:bg-white transition-colors">加载历史消息 ({collapsedCount})</button>
                    </div>
                )}
                {browsingHistory && <ChatHistoryEdge direction="older" hasMore={hasOlderHistoryWindow} onExtend={historyWindow.extend} />}

                <ChatMessageRows
                    messages={renderedMessages}
                    charId={char.id}
                    locationMessageId={locationMessageId}
                    hideToolTrace={!!osTheme.chatHideToolTrace}
                    flashMsgId={historyWindow.flashMsgId}
                    animatingIds={animatingIds}
                    setAnimatingIds={setAnimatingIds}
                    handoverIds={streamPreviewHandoverIdsRef.current}
                    selectedMsgIds={selectedMsgIds}
                    selectedThinkingMsgIds={selectedThinkingMsgIds}
                    showingTargetIds={showingTargetIds}
                    voiceDataMap={voiceDataMap}
                    voiceLoadingIds={voiceLoading}
                    playingMsgId={playingMsgId}
                    sendProgress={sendProgress}
                    translationEnabled={translationEnabled}
                    activeTheme={activeTheme}
                    charAvatar={char.avatar}
                    onOpenCharacterProfile={openCharacterProfile}
                    charName={char.name}
                    userAvatar={userProfile.perCharAvatars?.[char.id] || userProfile.avatar}
                    onMediaLoad={handleMessageMediaLoad}
                    moduleAlign={mergedFineTune.chatModuleAlign || 'center'}
                    onLongPress={handleMessageLongPress}
                    onReply={handleQuickReply}
                    selectionMode={selectionMode}
                    onToggleSelect={toggleMessageSelection}
                    onToggleThinkingSelect={toggleThinkingSelection}
                    translationExpanded={translationExpanded}
                    translationStyle={translationStyle}
                    onTranslateToggle={handleTranslateToggle}
                    onPlayVoice={onPlayVoiceStable}
                    avatarShape={osTheme.chatAvatarShape}
                    avatarSize={osTheme.chatAvatarSize}
                    avatarMode={osTheme.chatAvatarMode}
                    bubbleVariant={osTheme.chatBubbleStyle}
                    messageSpacing={osTheme.chatMessageSpacing}
                    showTimestamp={osTheme.chatShowTimestamp}
                    timestampPosition={osTheme.chatTimestampPosition}
                    avatarPlacement={mergedFineTune.chatAvatarPlacement}
                    onMcdSendCart={handleMcdSendCart}
                    onMcdCandidate={handleMcdCandidate}
                    onResolveTransfer={handleResolveTransfer}
                    onResolveLifeRecord={handleResolveLifeRecord}
                    onOpenCollaborationFile={handleOpenCollaborationFile}
                    onRestoreLibraryCard={restoreLibraryCard}
                    thinkingChainOptions={thinkingChainOptions}
                />
                {browsingHistory && <ChatHistoryEdge direction="newer" hasMore={hasNewerHistoryWindow} onExtend={historyWindow.extend} />}

                {/* 渠道确实发送 reasoning 增量时，先用正式心象卡实时展示；落库后同帧交给正式消息。 */}
                {streamingThinking && !selectionMode && !hasNewerHistoryWindow && (
                    <div className="group flex items-end justify-start relative px-3 mb-1.5 animate-fade-in">
                        <div className="relative max-w-[72%] min-w-0 ml-12">
                            <ThinkingChainBlock
                                chain={streamingThinking}
                                styleId={thinkingChainOptions.styleId}
                                customColors={thinkingChainOptions.customColors}
                                onOpenSettings={thinkingChainOptions.onOpenSettings}
                            />
                        </div>
                    </div>
                )}

                {/* 流式预览直接复用正式 MessageItem：气泡变体、主题背景图/装饰、头像框、
                    grouped/every_message、消息间距、时间戳、Markdown 与所有自定义 CSS 天然一致。
                    整轮落库完成后一起交接，已登记接棒 id 的正式消息首帧不再重播 fade-in。 */}
                {streamingBubbles.length > 0 && !selectionMode && !hasNewerHistoryWindow && (
                    <>
                        {streamingBubbles.map((bubble, i) => (
                            <div key={`stream-preview-${i}`} data-stream-preview={i} className="transition-all duration-300">
                                <MessageItem
                                    msg={{
                                        id: -(i + 1),
                                        charId: char.id,
                                        role: 'assistant',
                                        type: 'text',
                                        content: bubble,
                                        timestamp: Date.now(),
                                    }}
                                    isFirstInGroup={i === 0}
                                    isLastInGroup={i === streamingBubbles.length - 1}
                                    activeTheme={activeTheme}
                                    charAvatar={char.avatar}
                                    onOpenCharacterProfile={openCharacterProfile}
                                    charName={char.name}
                                    userAvatar={userProfile.perCharAvatars?.[char.id] || userProfile.avatar}
                                    onLongPress={() => {}}
                                    onReply={() => {}}
                                    selectionMode={false}
                                    isSelected={false}
                                    onToggleSelect={() => {}}
                                    avatarShape={osTheme.chatAvatarShape}
                                    avatarSize={osTheme.chatAvatarSize}
                                    avatarMode={osTheme.chatAvatarMode}
                                    bubbleVariant={osTheme.chatBubbleStyle}
                                    messageSpacing={osTheme.chatMessageSpacing}
                                    showTimestamp={osTheme.chatShowTimestamp}
                                    timestampPosition={osTheme.chatTimestampPosition}
                                    avatarPlacement={mergedFineTune.chatAvatarPlacement}
                                    startsTimeSegment={i === 0 && startsNewTimeSegment(lastNonSystemRenderedMessage, { timestamp: Date.now() }, segmentByDay)}
                                    startsDay={i === 0 && startsNewTimeSegment(lastNonSystemRenderedMessage, { timestamp: Date.now() }, true)}
                                    thinkingChainOptions={thinkingChainOptions}
                                />
                            </div>
                        ))}
                    </>
                )}
                {/* instantChatPending：这一轮在云端跑，本机可以关页面，指示灯靠落盘记录活着。 */}
                {(isTyping || instantChatPending || recallStatus || searchStatus || diaryStatus) && !selectionMode && !hasNewerHistoryWindow && (
                    <div className="flex items-end gap-3 px-3 mb-6 animate-fade-in sully-chat-typing">
                        <button type="button" onClick={openCharacterProfile} aria-label={`查看${char.name}的角色名片`} className="shrink-0"><TokenImg value={char.avatar} className={`${chatPendingAvatarClass} sully-chat-typing-avatar`} /></button>
                        <div className="bg-white px-4 py-3 rounded-2xl shadow-sm sully-chat-typing-bubble">
                            {retryNotice ? (
                                <div role="status" className="text-xs text-slate-500 font-medium sully-chat-typing-note">{retryNotice}</div>
                            ) : inboxStatus ? (
                                <div role="status" className="flex items-center gap-2 text-xs text-slate-500 font-medium sully-chat-typing-note">
                                    <span className="h-3 w-3 shrink-0 rounded-full border-2 border-slate-300 border-t-slate-500 animate-spin" aria-hidden="true" />
                                    {inboxStatus}
                                </div>
                            ) : searchStatus ? (
                                <div className="flex items-center gap-2 text-xs text-emerald-500 font-medium sully-chat-typing-note">
                                    <svg className="animate-spin h-3 w-3" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                                    🔍 {searchStatus}
                                </div>
                            ) : recallStatus ? (
                                <div className="flex items-center gap-2 text-xs text-indigo-500 font-medium sully-chat-typing-note">
                                    <svg className="animate-spin h-3 w-3" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                                    {recallStatus}
                                </div>
                            ) : diaryStatus ? (
                                <div className="flex items-center gap-2 text-xs text-amber-600 font-medium sully-chat-typing-note">
                                    <svg className="animate-spin h-3 w-3" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                                    📖 {diaryStatus}
                                </div>
                            ) : (
                                <div className="flex gap-1"><div className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce sully-chat-typing-dot"></div><div className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce delay-75 sully-chat-typing-dot"></div><div className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce delay-150 sully-chat-typing-dot"></div></div>
                            )}
                        </div>
                    </div>
                )}
                </ChatSubtitleLayer>
            </div>

            <div className="relative z-40 short:flex short:flex-col short:min-h-0">
                {mcdActivated && (
                    <div data-chat-strip="mcd" className="flex items-center justify-between px-4 py-1.5 bg-yellow-50 border-b border-yellow-200 text-xs sully-chat-strip">
                        <div className="flex items-center gap-1.5 text-yellow-700 font-bold sully-chat-strip-title">
                            <span className="inline-block w-1.5 h-1.5 rounded-full bg-yellow-500 animate-pulse"/>
                            🍔 麦请求进行中
                        </div>
                        <button
                          onClick={() => handleSendText(MCD_DEACTIVATE_TRIGGER, 'text', { mcdDeactivate: true })}
                          className="px-2.5 py-0.5 bg-yellow-200/80 text-yellow-800 rounded-full text-[11px] font-bold active:scale-95 sully-chat-strip-action"
                        >
                          {tapArea('-ml-[18px] -mr-11 w-[62px] min-w-[62px]')}结束
                        </button>
                    </div>
                )}
                {luckinActivated && (
                    <div data-chat-strip="luckin" className="flex items-center justify-between px-4 py-1.5 bg-[#eef3fa]/95 backdrop-blur-sm border-b border-[#0B1F3A]/15 text-[#0B1F3A] text-xs sully-chat-strip">
                        <div className="flex items-center gap-1.5 text-[#0B1F3A] font-bold sully-chat-strip-title">
                            <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#C6A15B] animate-pulse"/>
                            🦌 瑞一杯进行中
                            {luckinChatRef.current?.cityName && <span className="font-normal text-[#0B1F3A]/60 sully-chat-strip-desc">· {luckinChatRef.current.cityName}</span>}
                        </div>
                        <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => setShowLuckinHelp(true)}
                              title="瑞一杯使用说明"
                              className="w-5 h-5 flex items-center justify-center bg-[#0B1F3A]/10 text-[#0B1F3A] rounded-full text-[11px] font-bold active:scale-95 sully-chat-strip-action"
                            >
                              ?{tapArea('-ml-[29px] -mr-2.5 w-[39px] min-w-[39px]')}
                            </button>
                            <button
                              onClick={() => setShowLuckinLoc(true)}
                              className="px-2.5 py-0.5 bg-[#0B1F3A]/10 text-[#0B1F3A] rounded-full text-[11px] font-bold active:scale-95 sully-chat-strip-action"
                            >
                              {tapArea('-ml-[13px] -mr-[63px] w-[76px] min-w-[76px]')}📍 改定位
                            </button>
                            <button
                              onClick={deactivateLuckin}
                              className="px-2.5 py-0.5 bg-[#0B1F3A]/10 text-[#0B1F3A] rounded-full text-[11px] font-bold active:scale-95 sully-chat-strip-action"
                            >
                              {tapArea('-ml-[13px] -mr-11 w-[57px] min-w-[57px]')}结束
                            </button>
                        </div>
                    </div>
                )}
                {replyTarget && (
                    <div data-chat-strip="quote" className="flex items-center justify-between px-4 py-2 bg-slate-50 border-b border-slate-200 text-xs text-slate-500 sully-chat-strip">
                        {/* 引用的是图片 / 表情时这里显示占位符，跟落库的快照同一口径 */}
                        <div className="flex items-center gap-2 truncate"><span className="font-bold text-slate-700 sully-chat-strip-title">正在回复:</span><span className="truncate max-w-[200px] sully-chat-strip-desc">{buildReplySnapshotContent(replyTarget)}</span></div>
                        <button aria-label="取消引用" onClick={() => setReplyTarget(null)} className="p-1 text-slate-400 hover:text-slate-600 sully-chat-strip-close">{tapArea('-ml-3 -mr-[26px] w-[38px] min-w-[38px]')}×</button>
                    </div>
                )}

                {/* 开关写着「已开启」、这一轮却在本地生成时，把原因说给用户听 */}
                <InstantChatRouteNotice charId={activeCharacterId} />

                {/* 续答没有新的用户气泡，才在输入栏上沿显示同一个紧凑状态。 */}
                {!selectionMode && !sendProgressInList && sendProgress && !['accepted', 'cancelled'].includes(sendProgress.phase) &&
                    <div className="text-right px-4 text-[10px] text-slate-400"><ChatSendProgress phase={sendProgress.phase} /></div>}

                <ChatInputArea
                    compactHome={!!homePhone}
                    awayMessageOn={!!char?.awayMessage?.enabled}
                    input={draft} setInput={handleInputChange}
                    isTyping={isTyping || instantChatPending} selectionMode={selectionMode}
                    showPanel={showPanel} setShowPanel={setShowPanel}
                    onSend={handleSendCallback}
                    voiceConfig={apiConfig}
                    onToggleVoice={toggleVoicePanel}
                    voiceInMenuOnly={inputPreferences.voiceInMenuOnly}
                    onSendVoice={sendVoice}
                    onGenerate={handleManualTrigger}
                    sendButtonGenerates={inputPreferences.sendButtonGenerates}
                    enterToSend={inputPreferences.enterToSend}
                    autoReplyEnabled={inputPreferences.autoReply}
                    autoReplySeconds={autoReply.seconds}
                    onCancelAutoReply={autoReply.cancel}
                    onInputFocusChange={autoReply.onInputFocusChange}
                    onDeleteSelected={handleBatchDelete}
                    onForwardSelected={handleForwardSelected}
                    onFavoriteSelected={handleFavoriteSelected}
                    favoriteSelectedCount={messages.filter(message => message.charId === char?.id && selectedMsgIds.has(message.id)).length}
                    selectedCount={selectedMsgIds.size + Array.from(selectedThinkingMsgIds).filter(id => !selectedMsgIds.has(id)).length}
                    emojis={filteredEmojis}
                    emojiSuggestionsEnabled={inputPreferences.emojiSuggestions}
                    suggestionEmojis={pickerEmojis}
                    onManageEmojis={()=>setStickerManager({})}
                    fullEmojiLibrary={emojis}
                    onRemoveInvalidEmojis={async items => {
                        const count = await DB.deleteScannedEmojis(items);
                        if (count) {
                            markEmojiLibraryChanged();
                            await loadEmojiData();
                        }
                        return count;
                    }}
                    characters={characters} activeCharacterId={activeCharacterId}
                    onCharSelect={handleCharSelectCallback}
                    unreadMessages={unreadMessages}
                    customThemes={customThemes} onUpdateTheme={(id) => updateCharacter(char.id, { bubbleStyle: id })}
                    onRemoveTheme={removeCustomTheme} activeThemeId={currentThemeId}
                    onPanelAction={handlePanelAction}
                    onImageSelect={handleImageSelect}
                    isSummarizing={isSummarizing}
                    categories={visibleCategories}
                    activeCategory={activeCategory}
                    onReroll={handleReroll}
                    canReroll={canReroll}
                    mcdConfigured={mcdConfiguredFlag}
                    mcdActivated={mcdActivated}
                    luckinConfigured={luckinConfiguredFlag}
                    luckinActivated={luckinActivated}
                    htmlModeEnabled={!!(char as any).htmlModeEnabled}
                    showThinkingChain={!!(char as any).showThinkingChain}
                    inputStyle={osTheme.chatInputStyle}
                    sendButtonStyle={osTheme.chatSendButtonStyle}
                    chromeStyle={osTheme.chatChromeStyle}
                    acnh={acnh}
                />
            </div>
            </div>
            {/* .sully-chat-root 仅包裹聊天舞台；系统弹窗、迷你应用与底部面板挂载在舞台外，避免白框顶层颜色/字体规则向表单和对话框继承。 */}

            {/* 记忆整理结果 — 弹窗（高级感） */}
            {memoryPalaceResult && (
                <div
                    data-chat-dialog="memory-result"
                    className="absolute inset-0 z-[200] flex items-center justify-center p-4 animate-fade-in sully-chat-dialog-backdrop"
                    style={{
                        pointerEvents: 'all',
                        background: 'rgba(15,23,42,0.55)',
                    }}
                    onClick={() => setMemoryPalaceResult(null)}
                >
                    <div
                        data-chat-dialog="memory-result"
                        className="w-full max-w-sm max-h-[82vh] overflow-hidden flex flex-col relative text-slate-800 sully-chat-dialog"
                        style={{
                            background: 'linear-gradient(160deg, #ffffff 0%, #f8fafc 100%)',
                            borderRadius: 28,
                            border: '1px solid rgba(148,163,184,0.18)',
                            boxShadow: '0 20px 50px -20px rgba(15,23,42,0.35)',
                        }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div
                            className="absolute top-0 left-0 right-0 h-[2px] pointer-events-none"
                            style={{ background: 'linear-gradient(90deg, transparent, #6366f1, #a5b4fc, #6366f1, transparent)' }}
                        />
                        <div className="px-6 pt-7 pb-4 short:pt-4 short:pb-2 text-center sully-chat-dialog-header">
                            <div
                                className="w-14 h-14 mx-auto rounded-2xl flex short:hidden items-center justify-center mb-3 sully-chat-dialog-icon"
                                style={{
                                    background: 'linear-gradient(135deg, rgba(99,102,241,0.12), rgba(129,140,248,0.06))',
                                    border: '1px solid rgba(99,102,241,0.15)',
                                }}
                            >
                                <span style={{ fontSize: 26 }}>🗂️</span>
                            </div>
                            <div className="text-[10px] tracking-[0.25em] uppercase font-semibold sully-chat-dialog-label" style={{ color: '#6366f1' }}>Memory Palace</div>
                            <p className="text-[17px] font-bold mt-1 sully-chat-dialog-title" style={{ color: '#0f172a' }}>记忆整理完成</p>
                            <p className="text-xs text-slate-500 mt-1 sully-chat-dialog-note">
                                新增 {memoryPalaceResult.stored} 条 · 去重跳过 {memoryPalaceResult.skipped} 条
                                {memoryPalaceResult.batches.length > 1 && ` · ${memoryPalaceResult.batches.length} 批`}
                            </p>
                            {memoryPalaceResult.batches.some(b => !b.ok) && (
                                <p className="text-xs text-red-600 mt-1 sully-chat-dialog-note">
                                    {memoryPalaceResult.batches.filter(b => !b.ok).map(b => `第 ${b.index} 批失败`).join(', ')}
                                </p>
                            )}
                        </div>
                        <div className="flex-1 overflow-y-auto px-5 pb-4 space-y-2 no-scrollbar sully-chat-dialog-body">
                            {memoryPalaceResult.memories.map((m, i) => {
                                // 房间色与记忆宫殿共用一份；认不出的房间按中性灰显示
                                const room = m.room as MemoryRoom;
                                const roomColor = ROOM_COLORS[room] ?? '#64748b';
                                const roomTextColor = ROOM_TEXT_COLORS[room] ?? '#475569';
                                const roomLabel = getRoomLabel(room, userProfile?.name) || m.room;
                                return (
                                    <div
                                        key={i}
                                        className="p-3 rounded-2xl sully-chat-dialog-item"
                                        style={{
                                            background: 'rgba(255,255,255,0.75)',
                                            border: `1px solid ${roomColor}22`,
                                            boxShadow: `0 2px 8px ${roomColor}14, inset 0 1px 0 rgba(255,255,255,0.8)`,
                                        }}
                                    >
                                        <div className="flex items-center gap-2 mb-1.5">
                                            <span className="text-[11px] px-2 py-0.5 rounded-full font-semibold sully-chat-dialog-badge"
                                                style={{ background: `${roomColor}18`, color: roomTextColor }}
                                            >
                                                {roomLabel}
                                            </span>
                                            <span className="text-[11px] text-slate-500 sully-chat-dialog-note">{m.mood}</span>
                                            <span className="text-[11px] font-bold ml-auto sully-chat-dialog-value" style={{ color: '#b45309' }}>{'★'.repeat(Math.min(m.importance, 5))}</span>
                                        </div>
                                        <p className="text-[12px] text-slate-700 leading-relaxed sully-chat-dialog-item-desc">{m.content}</p>
                                        {m.tags.length > 0 && (
                                            <div className="flex gap-1 mt-2 flex-wrap">
                                                {m.tags.map((t, j) => (
                                                    <span key={j} className="text-[11px] px-1.5 py-0.5 rounded-full sully-chat-dialog-badge"
                                                        style={{ background: 'rgba(148,163,184,0.15)', color: '#475569' }}
                                                    >{t}</span>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                            {memoryPalaceResult.memories.length === 0 && (
                                <p className="text-center text-xs text-slate-500 py-4 sully-chat-dialog-note">本次未提取到新记忆</p>
                            )}
                        </div>
                        <div className="px-6 pb-6 pt-2 sully-chat-dialog-footer">
                            <button
                                onClick={() => setMemoryPalaceResult(null)}
                                className="w-full py-3 text-white text-[13px] font-bold rounded-2xl active:scale-[0.98] transition-transform sully-chat-dialog-primary"
                                style={{
                                    background: 'linear-gradient(135deg, #6366f1, #4f46e5)',
                                    boxShadow: '0 6px 18px -6px rgba(79,70,229,0.5)',
                                }}
                            >
                                确认
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {searchPage !== 'closed' && <ChatHistorySearch key={`history-search:${char.id}`} scene="私聊" charId={char.id} userName={userProfile.name}
                nameOf={() => chatCharacterDisplayName(char)}
                accept={message => isVisibleChatMessage(message, !!char.hideSystemLogs)}
                hidden={searchPage === 'away'} onClose={() => setSearchPage('closed')}
                onJump={async messageId => {
                    const jumped = await handleJumpToMessageInChat(messageId);
                    if (jumped) { setSearchPage('away'); setFavoritesPage('closed'); }
                    return jumped;
                }} />}
            {showHistoryCleanup && <ChatHistoryCleanupModal key={`history-cleanup:${char.id}`} character={char} onClose={() => setShowHistoryCleanup(false)} onDeleted={handleHistoryCleanupDone} />}
            {stickerManager && <StickerLibrary key={`sticker-library-${char.id}`} emojis={emojis} groups={categories} characters={characters} characterId={char.id}
                api={apiConfig} startImport={stickerManager.startImport} onClose={()=>setStickerManager(null)}
                characterGroups={characterGroups}
                onVision={async(id,enabled)=>{await updateCharacter(id,{stickerVision:enabled});}}
                onChange={async()=>{await loadEmojiData();markEmojiLibraryChanged();}}/>}
            {emojiExport && <EmojiExportDialog {...emojiExport} groups={categories} onClose={() => setEmojiExport(null)} />}
            <ConfirmDialog isOpen={linkCardQuestion !== null}
                title={linkCardQuestion === 'xhsCards' ? '小红书链接解析' : '分享链接解析'}
                message="检测到分享链接，是否关闭自动转卡片？关闭后，本条及之后的链接将按原文发送，便于角色通过你配置的 MCP 读取。保留卡片时也会附带原链接。两类解析可在加号 → 设置中分别调整。"
                confirmText="关闭，发送原文" cancelText="保留卡片"
                onConfirm={() => answerLinkCard(false)} onCancel={() => answerLinkCard(true)} />
            {recordManagerOpen && char && <ChatRecordManager owner={{ id: char.id }} name={char.name} onClose={() => setRecordManagerOpen(false)} onImported={() => { void reloadMessages(visibleCountRef.current); }} />}
            {confirmDialog}
            {IS_IOS_PACKAGE && <SelfHarmNoticeCard view={selfHarmNotice.view} listRef={scrollRef} onExpand={selfHarmNotice.expand} onClose={selfHarmNotice.close} />}
            <ChatModals
                compactHome={!!homePhone}
                modalType={modalType} setModalType={setModalType}
                transferAmt={transferAmt} setTransferAmt={setTransferAmt}
                transferNote={transferNote} setTransferNote={setTransferNote}
                settingsContextLimit={settingsContextLimit} setSettingsContextLimit={setSettingsContextLimit}
                settingsContextRangeMode={settingsContextRangeMode} setSettingsContextRangeMode={setSettingsContextRangeMode}
                settingsHideSysLogs={settingsHideSysLogs} setSettingsHideSysLogs={setSettingsHideSysLogs}
                settingsInputPreferences={settingsInputPreferences} setSettingsInputPreferences={setSettingsInputPreferences}
                contextSuiteAnyEnabled={contextSuiteAnyEnabled}
                contextSuiteAllEnabled={contextSuiteAllEnabled}
                onToggleContextSuite={handleToggleContextSuite}
                editContent={editContent} setEditContent={setEditContent}
                archivePrompts={archivePrompts} selectedPromptId={selectedPromptId} setSelectedPromptId={(id: string) => {
                    setSelectedPromptId(id);
                    // 同步写 localStorage，让 palace extraction 的风格追加能读到最新选择
                    try { localStorage.setItem('chat_active_archive_prompt_id', id); } catch {}
                }}
                editingPrompt={editingPrompt} setEditingPrompt={setEditingPrompt} archiveGeneration={archiveRun}
                selectedMessage={selectedMessage} selectedEmoji={selectedEmoji} activeCharacter={char} messages={messages}
                allHistoryMessages={allHistoryMessages}
                historyLoaded={historyLoadedFor === char.id}
                onWaterlineSaved={() => {
                    markAmsgStateDirty({ char, userProfile, groups, realtimeConfig }, 'invalidate');
                    if (activeCharIdRef.current !== char.id) return;
                    setModalType('chat-settings');
                    addToast('水位线已校准，后续整理从选中消息的下一条开始。', 'success');
                }}
                contextRangeSnapshot={historyContextRange}

                newCategoryName={newCategoryName} setNewCategoryName={setNewCategoryName} onAddCategory={handleAddCategory}
                newEmojiName={newEmojiName} setNewEmojiName={setNewEmojiName} onRenameEmoji={handleRenameEmoji}
                selectedCategory={selectedCategory}

                onTransfer={() => { if(parseFloat(transferAmt) > 0) handleSendText(`[转账]`, 'transfer', { amount: transferAmt, note: transferNote.trim() || undefined, status: 'pending' }); setTransferNote(''); setModalType('none'); }}
                onSaveSettings={saveSettings}
                onOpenHistorySearch={() => { setModalType('none'); setSearchPage('open'); }}
                onOpenHistoryCleanup={() => { setModalType('none'); setShowHistoryCleanup(true); }} onArchive={handleFullArchive}
                onCreatePrompt={createNewPrompt} onEditPrompt={editSelectedPrompt} onSavePrompt={handleSavePrompt} onDeletePrompt={handleDeletePrompt}
                onSetHistoryStart={handleSetHistoryStart} onRestoreAdaptiveContext={restoreAdaptiveContext} onJumpToMessageInChat={handleJumpToMessageInChat} onEnterSelectionMode={handleEnterSelectionMode}
                onReplyMessage={handleReplyMessage} onEditMessageStart={() => { if (selectedMessage) { setEditContent(selectedMessage.content); setModalType('edit-message'); } }}
                onConfirmEditMessage={confirmEditMessage} onDeleteMessage={handleDeleteMessage} onCopyMessage={handleCopyMessage} onCalibrateTurn={() => openCalibration()}
                messageFavorited={!!(selectedMessage && contentFavoriteIds.has(contentFavoriteIdForMessage(selectedMessage)))}
                onToggleMessageFavorite={selectedMessage ? () => handleToggleContentFavorite(selectedMessage) : undefined}
                onDeleteEmoji={handleDeleteEmoji} onDeleteCategory={handleDeleteCategory} onRenameCategory={handleRenameCategory} onDownloadCategory={handleDownloadCategory}
                allCharacters={characters} onSaveCategoryVisibility={handleSaveCategoryVisibility}
                translationEnabled={translationEnabled}
                onToggleTranslation={() => {
                    const next = !translationEnabled;
                    setTranslationEnabled(next);
                    localStorage.setItem(`chat_translate_enabled_${activeCharacterId}`, JSON.stringify(next));
                    markAmsgStateDirty({ char, userProfile, groups, realtimeConfig });
                    if (next) trackEvent('开启聊天翻译', { targetLang: isTranslationLangPreset(translateTargetLang) ? translateTargetLang : 'custom' });
                    if (!next) setShowingTargetIds(new Set());
                }}
                translateSourceLang={translateSourceLang}
                translateTargetLang={translateTargetLang}
                translationExpanded={translationExpanded}
                translationStyle={translationStyle}
                subtitleSettings={subtitleSettings}
                appearanceFonts={osAppearanceFonts}
                appearanceFontId={isSavedFontId(baseOsTheme?.customFont) ? baseOsTheme.customFont : undefined}
                onSetSubtitleSettings={settings => {
                    if (!activeCharacterId) return;
                    saveSubtitleSettings(activeCharacterId, settings);
                    setSubtitleSettings(settings);
                }}
                onSetTranslationMode={mode => {
                    const next = mode !== 'collapsed';
                    const style = mode === 'subtitle' ? 'subtitle' : 'bubble';
                    setTranslationExpanded(next);
                    setTranslationStyle(style);
                    localStorage.setItem(`chat_translate_style_${activeCharacterId}`, style);
                    localStorage.setItem(`chat_translate_expanded_${activeCharacterId}`, JSON.stringify(next));
                    setShowingTargetIds(new Set());
                    trackEvent('切换翻译展开模式', { enabled: next ? 'on' : 'off' });
                }}
                onSetTranslateSourceLang={(lang: string) => {
                    const next = normalizeTranslationLangLabel(lang);
                    if (!next) return;
                    setTranslateSourceLang(next);
                    localStorage.setItem(`chat_translate_source_lang_${activeCharacterId}`, next);
                    markAmsgStateDirty({ char, userProfile, groups, realtimeConfig });
                    setShowingTargetIds(new Set());
                }}
                onSetTranslateLang={(lang: string) => {
                    const next = normalizeTranslationLangLabel(lang);
                    if (!next) return;
                    setTranslateTargetLang(next);
                    localStorage.setItem(`chat_translate_lang_${activeCharacterId}`, next);
                    markAmsgStateDirty({ char, userProfile, groups, realtimeConfig });
                    setShowingTargetIds(new Set());
                }}
                xhsEnabled={!!char.xhsEnabled}
                onToggleXhs={() => updateCharacter(char.id, { xhsEnabled: !char.xhsEnabled })}
                htmlModeEnabled={!!(char as any).htmlModeEnabled}
                onToggleHtmlMode={() => updateCharacter(char.id, { htmlModeEnabled: !((char as any).htmlModeEnabled) } as any)}
                htmlModeCustomPrompt={settingsHtmlModeCustomPrompt}
                setHtmlModeCustomPrompt={setSettingsHtmlModeCustomPrompt}
                chatVoiceEnabled={!!char.chatVoiceEnabled}
                chatVoiceAutoPlay={!!char.chatVoiceAutoPlay}
                onToggleChatVoiceAutoPlay={() => updateCharacter(char.id, { chatVoiceAutoPlay: !char.chatVoiceAutoPlay })}
                chatVoiceLang={char.chatVoiceLang || ''}
                onSetChatVoiceLang={(lang: string) => {
                    updateCharacter(char.id, { chatVoiceLang: lang });
                    trackEvent('设置聊天语音语种', { 语种: voiceLanguageAnalyticsValue(lang) });
                }}
                voiceAvailable={characterHasVoice(char, apiConfig)}
                onGenerateVoice={selectedMessage ? () => handleManualTts(selectedMessage) : undefined}
                voiceDownloadable={!!(selectedMessage?.id && voiceDataMap[selectedMessage.id])}
                voiceCollectable={!!(selectedMessage?.id && (voiceDataMap[selectedMessage.id] || parseVoiceOutput(selectedMessage.content || '').hasVoiceTag))}
                onDownloadVoice={selectedMessage ? () => handleDownloadVoice(selectedMessage) : undefined}
                voiceFavorited={!!(selectedMessage?.id && chatFavoriteKeys.has(chatFavoriteSourceKey(selectedMessage)))}
                onToggleVoiceFavorite={selectedMessage ? () => handleToggleVoiceFavorite(selectedMessage) : undefined}
                scheduleData={scheduleData}
                isScheduleGenerating={isScheduleGenerating}
                scheduleGeneration={scheduleGeneration}
                onScheduleEdit={handleScheduleEdit}
                onScheduleDelete={handleScheduleDelete}
                onScheduleReroll={() => generateDailySchedule(char, true)}
                onScheduleCoverChange={handleScheduleCoverChange}
                onScheduleStyleChange={handleScheduleStyleChange}
                onScheduleModeChange={mode => updateCharacter(char.id, { scheduleGenerationMode: mode })}
                onPlayTheater={handlePlayTheater}
                isScheduleFeatureEnabled={isScheduleFeatureOn(char)}
                onToggleScheduleFeature={handleToggleScheduleFeature}
                isMemoryPalaceEnabled={!!char.memoryPalaceEnabled}
                vectorizeGeneration={vectorizeRun}
                vectorizePendingCount={vectorizePendingCount}
                retainRecentForVectorize={retainRecentForVectorize}
                setRetainRecentForVectorize={setRetainRecentForVectorize}
                vectorizeResult={vectorizeResult}
                onForceVectorize={handleForceVectorize}
                apiPresets={apiPresets}
                onAddApiPreset={addApiPreset}
                onSaveEmotion={(config) => {
                    // 情绪 API 由 EmotionSettingsPanel 写进全局设置，角色这里只存自己的开关
                    updateCharacter(char.id, { emotionConfig: { enabled: config.enabled } });
                }}
                onClearBuffs={() => {
                    updateCharacter(char.id, { activeBuffs: [], buffInjection: '' });
                    addToast('情绪状态已清除', 'info');
                }}
            />

            {/* 小剧场播放器：窥视某个日程时段的角色行为演出 */}
            {theaterSlot && scheduleData?.charId === char.id && scheduleData.date === charDateKey && createPortal(
                <TheaterPlayer
                    character={char}
                    slot={shownTheaterSlot}
                    lines={shownTheaterSlot?.theater?.lines || null}
                    generation={theaterRun}
                    onReplay={() => runTheater(shownTheaterSlot ?? undefined, true)}
                    onSendCard={(exposed) => { if (shownTheaterSlot) void handleSendTheaterCard(shownTheaterSlot, exposed); }}
                    onClose={() => setTheaterSlot(null)}
                />,
                document.body,
            )}

            {/* 认知消化结果弹窗 — 全屏玻璃拟态 */}
            {lastDigestResult && (() => {
                const r = lastDigestResult;
                const groups: Array<{
                    key: string;
                    label: string;
                    icon: string;
                    accent: string;       // base hue for chip/dot
                    items: Array<{ content: string; sub?: string }>;
                }> = [];
                if (r.resolved.length) groups.push({ key: 'resolved', label: '困惑化解', icon: '🕊️', accent: '#10b981', items: r.resolved.map(e => ({ content: e.content })) });
                if (r.deepened.length) groups.push({ key: 'deepened', label: '创伤加深', icon: '💢', accent: '#f43f5e', items: r.deepened.map(e => ({ content: e.content })) });
                if (r.internalized.length) groups.push({ key: 'internalized', label: '知识内化', icon: '🪞', accent: '#8b5cf6', items: r.internalized.map(e => ({ content: e.content })) });
                if (r.selfInsights.length) groups.push({ key: 'insights', label: '自我领悟', icon: '💡', accent: '#f59e0b', items: r.selfInsights.map(t => ({ content: t })) });
                if (r.selfConfused.length) groups.push({ key: 'confused', label: '新的自我困惑', icon: '🌀', accent: '#6366f1', items: r.selfConfused.map(e => ({ content: e.content })) });
                if (r.synthesizedUser.length) groups.push({ key: 'synth', label: '用户认知整合', icon: '👤', accent: '#0ea5e9', items: r.synthesizedUser.map(e => ({ content: e.content, sub: e.category })) });
                if (r.worries?.length) groups.push({ key: 'worries', label: '回看引发的担忧', icon: '😟', accent: '#f97316', items: r.worries.map(e => ({ content: e.content })) });
                if (r.aspirations?.length) groups.push({ key: 'aspirations', label: '新的期盼', icon: '🌟', accent: '#eab308', items: r.aspirations.map(e => ({ content: e.content })) });
                if (r.distilled?.length) groups.push({ key: 'distilled', label: '沉淀到门牌', icon: '🚪', accent: '#a855f7', items: r.distilled.map(e => ({ content: e.content })) });
                if (r.fulfilled.length) groups.push({ key: 'fulfilled', label: '期盼实现', icon: '✨', accent: '#22c55e', items: r.fulfilled.map(e => ({ content: e.content })) });
                if (r.disappointed.length) groups.push({ key: 'disappointed', label: '期盼落空', icon: '🍂', accent: '#94a3b8', items: r.disappointed.map(e => ({ content: e.content })) });
                if (r.faded.length) groups.push({ key: 'faded', label: '淡忘', icon: '🌫️', accent: '#cbd5e1', items: r.faded.map(e => ({ content: e.content })) });
                if (groups.length === 0) return null;
                return (
                    <div
                        data-chat-dialog="digest-result"
                        className="absolute inset-0 z-[200] flex items-center justify-center p-4 animate-fade-in sully-chat-dialog-backdrop"
                        style={{
                            background: 'radial-gradient(ellipse at top, rgba(16,185,129,0.18), rgba(0,0,0,0.55))',
                            backdropFilter: 'blur(10px)',
                            WebkitBackdropFilter: 'blur(10px)',
                        }}
                        onClick={() => setLastDigestResult(null)}
                    >
                        <div
                            data-chat-dialog="digest-result"
                            className="w-full max-w-sm max-h-[85vh] overflow-hidden flex flex-col relative text-slate-800 sully-chat-dialog"
                            style={{
                                background: 'linear-gradient(160deg, rgba(255,255,255,0.98) 0%, rgba(240,253,250,0.96) 100%)',
                                borderRadius: 28,
                                border: '1px solid rgba(255,255,255,0.7)',
                                boxShadow: '0 30px 80px -20px rgba(16,185,129,0.35), 0 10px 40px rgba(0,0,0,0.15), inset 0 1px 0 rgba(255,255,255,0.9)',
                            }}
                            onClick={(e) => e.stopPropagation()}
                        >
                            {/* 顶部光晕条 */}
                            <div
                                className="absolute top-0 left-0 right-0 h-1 pointer-events-none"
                                style={{ background: 'linear-gradient(90deg, transparent, #10b981, #6ee7b7, #10b981, transparent)' }}
                            />
                            {/* 头部 */}
                            <div className="px-6 pt-7 pb-4 short:pt-4 short:pb-2 text-center sully-chat-dialog-header">
                                <div
                                    className="w-14 h-14 mx-auto rounded-2xl flex short:hidden items-center justify-center mb-3 sully-chat-dialog-icon"
                                    style={{
                                        background: 'linear-gradient(135deg, rgba(16,185,129,0.15), rgba(52,211,153,0.08))',
                                        boxShadow: 'inset 0 1px 2px rgba(255,255,255,0.9), 0 4px 16px rgba(16,185,129,0.2)',
                                    }}
                                >
                                    <span style={{ fontSize: 28 }}>🧠</span>
                                </div>
                                <div className="text-[11px] tracking-[0.2em] uppercase font-semibold sully-chat-dialog-label" style={{ color: '#059669' }}>Cognitive Digest</div>
                                <div className="text-[17px] font-bold mt-1 sully-chat-dialog-title" style={{ color: '#0f172a' }}>{char.name} 完成了一次认知消化</div>
                                <div className="text-[11px] text-slate-500 mt-1 sully-chat-dialog-note">内心整理 · {groups.reduce((s, g) => s + g.items.length, 0)} 项变化</div>
                            </div>

                            {/* 内容列表 */}
                            <div className="flex-1 overflow-y-auto px-5 pb-4 space-y-3 no-scrollbar sully-chat-dialog-body">
                                {groups.map(g => (
                                    <div key={g.key}
                                        className="rounded-2xl overflow-hidden sully-chat-dialog-section"
                                        style={{
                                            background: 'rgba(255,255,255,0.7)',
                                            border: `1px solid ${g.accent}22`,
                                            boxShadow: `0 2px 8px ${g.accent}14, inset 0 1px 0 rgba(255,255,255,0.8)`,
                                        }}
                                    >
                                        <div className="px-4 py-2.5 flex items-center gap-2 sully-chat-dialog-section-header"
                                            style={{ background: `linear-gradient(90deg, ${g.accent}18, transparent)` }}
                                        >
                                            <span className="sully-chat-dialog-icon" style={{ fontSize: 14 }}>{g.icon}</span>
                                            <span className="text-[12px] font-bold sully-chat-dialog-section-title" style={{ color: `color-mix(in srgb, ${g.accent} 50%, #0f172a)` }}>{g.label}</span>
                                            <span className="text-[11px] font-bold ml-auto px-1.5 py-0.5 rounded-full sully-chat-dialog-value"
                                                style={{ background: `${g.accent}22`, color: `color-mix(in srgb, ${g.accent} 50%, #0f172a)` }}
                                            >{g.items.length}</span>
                                        </div>
                                        <div className="px-4 py-2 space-y-1.5">
                                            {g.items.slice(0, 3).map((it, i) => (
                                                <div key={i} className="text-[12px] leading-relaxed text-slate-700 flex gap-2 sully-chat-dialog-item">
                                                    <span className="shrink-0 mt-[7px] w-1 h-1 rounded-full" style={{ background: g.accent }} />
                                                    <span className="flex-1">
                                                        {it.sub && <span className="text-[11px] font-semibold mr-1.5 px-1.5 py-0.5 rounded sully-chat-dialog-badge" style={{ background: `${g.accent}18`, color: `color-mix(in srgb, ${g.accent} 50%, #0f172a)` }}>{it.sub}</span>}
                                                        <span className="sully-chat-dialog-item-desc">{it.content.length > 80 ? it.content.slice(0, 80) + '…' : it.content}</span>
                                                    </span>
                                                </div>
                                            ))}
                                            {g.items.length > 3 && (
                                                <div className="text-[11px] text-slate-500 pl-3 sully-chat-dialog-note">还有 {g.items.length - 3} 条…</div>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>

                            {/* 确认按钮 */}
                            <div className="px-6 pb-6 pt-2 sully-chat-dialog-footer">
                                <button
                                    onClick={() => setLastDigestResult(null)}
                                    className="w-full py-3 text-white text-[13px] font-bold rounded-2xl active:scale-[0.98] transition-transform sully-chat-dialog-primary"
                                    style={{
                                        background: 'linear-gradient(135deg, #10b981, #059669)',
                                        boxShadow: '0 8px 24px -4px rgba(16,185,129,0.45), inset 0 1px 0 rgba(255,255,255,0.25)',
                                    }}
                                >
                                    放入心里
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })()}


            {/* 主动消息 2.0（云端 worker 定时任务）Settings Modal */}
            {char && (
                <ActiveMsg2SettingsModal
                    isOpen={showActiveMsg2Modal}
                    onClose={() => setShowActiveMsg2Modal(false)}
                    char={char}
                    apiConfig={apiConfig}
                    userProfile={userProfile}
                    groups={groups}
                    realtimeConfig={realtimeConfig}
                    // updater 形态：merge 在 setCharacters 的函数式 updater 里发生，
                    // 拿到的 prev 是最新排队后的状态，不会被面板的渲染时快照盖掉
                    // （角色在聊天里用工具排的任务就是这么丢的）。
                    onSave={(updater) => updateCharacter(char.id, (prev) => ({
                        activeMsg2Config: updater(prev.activeMsg2Config),
                    }))}
                    addToast={addToast}
                />
            )}

            {char && (
                <AwayMessageSettingsModal
                    isOpen={showAwayMessageModal}
                    onClose={() => setShowAwayMessageModal(false)}
                    char={char}
                    onSave={(next) => {
                        const prev = char.awayMessage;
                        updateCharacter(char.id, { awayMessage: next });
                        // 关掉、改了等待时长或勿扰时段：云端那条按旧设置排的作废，对方下次开口时按新设置重建。
                        const quietChanged = JSON.stringify(prev?.quietHours ?? null) !== JSON.stringify(next.quietHours ?? null);
                        if (prev?.enabled && (!next.enabled || prev.delayMinutes !== next.delayMinutes || quietChanged)) {
                            void cancelCloudAwayTasks(char, updateCharacter);
                        }
                    }}
                />
            )}

            {/* 思考链设置 Modal — 入口：聊天加号面板「展示思考」按钮长按 / 思考链卡片右上齿轮 */}
            {char && (
                <ThinkingChainSettingsModal
                    key={`thinking:${char.id}`}
                    isOpen={showThinkingChainModal}
                    onClose={() => setShowThinkingChainModal(false)}
                    translationApi={apiConfig.thinkingTranslationApi}
                    dialogueApi={resolveDialogueApi(apiConfig, char)}
                    apiPresets={apiPresets}
                    onChangeTranslationApi={next => updateApiConfig({ thinkingTranslationApi: next ?? undefined })}
                    onAddApiPreset={(name, config) => addApiPreset(name, config, '心象翻译')}
                    character={char}
                    sharedPrompt={userProfile.thinkingChainPrompt}
                    onChangeCharacter={patch => updateCharacter(char.id, patch)}
                    onChangeSharedPrompt={patch => updateUserProfile(prev => ({
                        thinkingChainPrompt: { ...prev.thinkingChainPrompt, ...patch },
                    }))}
                />
            )}

            {char && modalType === 'chrome-css' && <ElementPickOrigin.Provider key={`pick:${pickRound}`} value={homePhone ? null : {appId: AppID.Chat, characterId: wardrobeCharacter.id, close: () => setModalType('none'), onError: message => addToast(message, 'error')}}><ChatAppearanceWardrobe
                key={`appearance-wardrobe:${wardrobeCharacter?.id || char.id}`}
                trialActive={!!liveTrial} onTrial={homePhone?undefined:next=>setTrial({...next,ownerId:wardrobeCharacter.id})}
                character={homePhone?char:wardrobeCharacter} theme={baseOsTheme} onSaveBubble={addCustomTheme} themes={[...Object.values(PRESET_THEMES), ...customThemes]}
                initialTab={decorationTab} updateCharacter={patch=>updateCharacter(char.id,patch)}
                updateTheme={updateTheme} onBgUpload={handleBgUpload} backgroundUrl={resolvedChatBackground}
                onOpenWorkshop={()=>{setModalType('none');openApp(AppID.ThemeMaker);}}
                onClose={()=>setModalType('none')}
            /></ElementPickOrigin.Provider>}

            {/* 情绪设置已嵌入日程 Modal（与日程强制同步开/关），不再单独渲染 */}

            {profileOpen && !theaterSlot && <ChatCharacterProfile key={`profile:${char.id}`} character={char} customCss={(char.chatProfileAppearance ?? osTheme.chatProfileAppearance)?.customCss}
                initialTab={profileTabOnOpen}
                schedule={scheduleData?.charId === char.id && scheduleData.date === charDateKey ? scheduleData : null}
                onClose={() => setProfileCharacterId(null)}
                onSchedule={() => { setProfileCharacterId(null); setModalType('schedule'); }}
                onPlayTheater={index => { setProfileTabOnOpen('日程'); handlePlayTheater(index); }}
                onMemory={() => { setProfileCharacterId(null); openCalibration(); }} />}
            {liveTrial && <ChatTrialControls onReturn={()=>setTrial(null)} onScroll={pixels=>scrollRef.current?.scrollBy(0,pixels)} onUse={async()=>{
                await liveTrial.commit();
                if(liveTrial.characterId!==osActiveCharacterId)setActiveCharacterId(liveTrial.characterId);
                setTrial(null);setModalType('none');
            }}/>}
            {memoryRepairOpen && char && (
                <MemoryRepairPortal key={char.id}
                    initialTab={calibrationTab}
                    canRevise={canReroll && !instantChatPending}
                    onPreview={(mode, guidance, signal, targetIds) => previewTurnRevision({
                        char, apiConfig, scene: 'chat.private', userProfile, groups, emojis: aiVisibleEmojis, categories: visibleCategories,
                        realtimeConfig, musicSnapshot: loadMusicPlaybackSnapshot() ?? undefined, homePhoneContext: homePhone?.getContext?.(),
                        translationConfig: { enabled: translationEnabled, sourceLang: translateSourceLang, targetLang: translateTargetLang },
                        htmlMode: { enabled: !!char.htmlModeEnabled, customPrompt: char.htmlModeCustomPrompt },
                        thinkingChain: getThinkingChainSettings(char, userProfile), visionApiConfig: apiConfig.visionApi,
                    }, mode, guidance, signal, targetIds)}
                    onAccept={applyCalibration}
                    inline={!!homePhone}
                    char={char}
                    user={userProfile}
                    apiConfig={apiConfig}
                    embeddingConfig={memoryPalaceConfig.embedding}
                    remoteVectorConfig={remoteVectorConfig}
                    sinceTs={memoryRepairRound.sinceTs}
                    userMessage={memoryRepairRound.userMessage}
                    assistantReply={memoryRepairRound.assistantReply} roundRows={memoryRepairRound.rows}
                    onClose={() => {
                        setMemoryRepairOpen(false);
                        setShowPanel('none');
                    }}
                />
            )}

            {favoritesPage !== 'closed' && (
                <FavoritesPortal
                    inline={!!homePhone}
                    hidden={favoritesPage === 'away'}
                    onClose={() => setFavoritesPage('closed')}
                    onJumpToMessage={handleOpenFavoriteMessage}
                />
            )}

            {char && (
                <React.Suspense fallback={collaborationOpen ? <div className="absolute inset-0 z-[120] grid place-items-center bg-slate-50 text-xs text-slate-500">正在打开协同工作…</div> : null}>
                    <CollaborationWindow
                        open={collaborationOpen}
                        character={char}
                        user={userProfile}
                        theme={activeTheme}
                        backgroundUrl={resolvedChatBackground}
                        chatApi={apiConfig}
                        apiPresets={apiPresets}
                        availableModels={availableModels}
                        characters={characters}
                        groups={groups}
                        emojis={emojis}
                        emojiCategories={categories}
                        recentChatMessages={messages}
                        realtimeConfig={realtimeConfig}
                        chatCollaborationEnabled={!!char.chatCollaborationEnabled}
                        requestedPreviewAssetId={collaborationPreviewAssetId}
                        onRequestedPreviewHandled={handleCollaborationPreviewHandled}
                        onClose={() => { setCollaborationOpen(false); setCollaborationPreviewAssetId(null); }}
                        onSendToChat={handleCollaborationTransfer}
                        onInstallArtifact={handleCollaborationInstall}
                        onArchiveToMemory={handleCollaborationArchiveToMemory}
                        onToggleChatCollaboration={enabled => updateCharacter(char.id, { chatCollaborationEnabled: enabled })}
                        notify={handleCollaborationNotify}
                    />
                </React.Suspense>
            )}

            <McdMiniApp
                open={mcdAppOpen}
                onClose={() => setMcdAppOpen(false)}
                char={char}
                userProfile={userProfile}
                messages={messages}
                isTyping={isTyping}
                onSendMessage={handleMcdMiniAppSend}
                onStateChange={handleMcdMiniAppStateChange}
                onConfirmOrder={handleMcdAppConfirm}
            />

            {/* 🦌 瑞幸小程序 - 与麦当劳同构 */}
            <LuckinMiniApp
                open={luckinAppOpen}
                onClose={() => setLuckinAppOpen(false)}
                char={char}
                userProfile={userProfile}
                messages={messages}
                isTyping={isTyping}
                onSendMessage={handleLuckinMiniAppSend}
                onStateChange={handleLuckinMiniAppStateChange}
                onConfirmOrder={handleLuckinAppConfirm}
            />

            {/* 🦌 瑞一杯定位选择 */}
            <LuckinLocationModal
                open={showLuckinLoc}
                onClose={() => setShowLuckinLoc(false)}
                onPick={onLuckinLocationPick}
            />

            {/* 🦌 瑞一杯使用说明 (首次自动弹 + banner ? 调出) */}
            <LuckinHelpModal
                open={showLuckinHelp}
                onClose={() => setShowLuckinHelp(false)}
            />


            {/* Forward Modal */}
            {char && <MemoryContextSelfCheck key={`memory-self-check:${char.id}`} character={char} active={activeApp === AppID.Chat && modalType === 'none'} onDisable={months => {
                const closing = new Set(months);
                updateCharacter(char.id, current => ({ activeMemoryMonths: (current.activeMemoryMonths || []).filter(month => !closing.has(month)) }));
            }} />}
            <ForwardTargetModal isOpen={showForwardModal} onClose={() => setShowForwardModal(false)}
                candidates={characters.filter(c => c.id !== activeCharacterId)} characterGroups={characterGroups}
                selectedCount={selectedMsgIds.size} onPick={handleForwardToCharacter} />
        </div>
    );
};

export default Chat;
