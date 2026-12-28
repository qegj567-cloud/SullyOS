import ChatRecordManager from '../components/chat/ChatRecordManager';
import { tapArea } from '../components/chat/tapArea';
import { twemojiUrl } from '../utils/twemoji';
import { plainChatText } from '../utils/chatPlainText';
import { putImageBlobDeduped, useBlobRefUrl } from '../utils/blobRef';
import { imageFailure } from '../hooks/useImagePicker';
import { useChatNotificationSound } from '../hooks/useChatNotificationSound';
import ChatRuntimeStyle from '../components/chat/ChatRuntimeStyle';
import { resolveDialogueApi } from '../utils/characterApi';
import { loadCharacterContextMessages, readLastMessageAt } from '../utils/chatContextRange';

import BlobRefStyle from '../components/chat/BlobRefStyle';
import React, { useState, useEffect, useRef, useLayoutEffect, useMemo, useCallback, useSyncExternalStore } from 'react';
import { acquireChatReply, isChatReplyActive, subscribeChatReplies } from '../utils/chatReplyLock';
import { setSessionEntry, type SessionKeyedState } from '../utils/sessionKeyedState';
import { createPortal } from 'react-dom';
import { useOS } from '../context/OSContext';
import { DB } from '../utils/db';
import { Message, GroupProfile, GroupNpc, ScheduleSlot, CharacterProfile, MessageType, ChatTheme, EmojiCategory, Emoji, DailySchedule } from '../types';
import MessageItem, { ThinkingChainBlock } from '../components/chat/MessageItem';
import { ChatImageGroup } from '../components/chat/ChatImage';
import { useCropPicker } from '../components/os/ImageCropDialog';
import { renderGroupMessageBody } from '../components/chat/GroupMessageBody';
import GroupTopicDate from '../components/chat/GroupTopicDate';
import GroupMiniGames from '../components/chat/GroupMiniGames';
import { saveGroupGameRecap } from '../utils/groupChat/gameRecap';
import GenerationStatus from '../components/os/GenerationStatus';
import { generationText, useGeneration } from '../hooks/useGeneration';
import { describeGenerationError, dismissGeneration, getGenerationState, runGeneration, stopGeneration } from '../utils/generationRuns';
import { useLlmRetryNotice } from '../hooks/useLlmRetryNotice';
import { logShownInPlace, readFailureAdvice } from '../utils/requestFailure';
import { createOutputLimitError, describeOutputLimit, isTruncatedCompletionAtOutputLimit, MIN_FIXED_OUTPUT_TOKENS, outputLimitIncompleteMessage } from '../utils/outputLimit';
import Modal, { MODAL_PRIMARY_BUTTON_CLASS } from '../components/os/Modal';
import DialogueVoicePanel from '../components/voice/DialogueVoicePanel';
import type { DialogueLine } from '../utils/elevenLabsStream';
import { ContextBuilder } from '../utils/context';
import { deleteGroupMemoriesByGroupId } from '../utils/memoryPalace/groupPipeline';
import { processImage } from '../utils/file';
import { stickerNameFromUrl } from '../utils/messageFormat';
import { PRESET_THEMES } from '../components/chat/ChatConstants';
import { resolveChatTheme, scopeBubbleThemeCss } from '../utils/groupChat/theme';
import { computeTimeSegmentStarts, startsNewMessageGroup } from '../utils/chatMessageGrouping';
import { useChatDecorationViewport, useChatViewportAnchor } from '../utils/useChatViewportAnchor';
import { hasDecorationMotion } from '../utils/chatDecorationViewport';
import { useLocalBackHandler } from '../hooks/useLocalBackHandler';
import { chatCharacterDisplayName } from '../utils/characterRemark';
import BackButton from '../components/os/BackButton';
import { buildChatFineTuneCss } from '../utils/chatFineTuneCss';
import { useReducedBlur } from '../utils/blurPolicy';
import { parseDirectorActions, readRoundRobinReply, parseGroupTopicBox } from '../utils/groupChat/parse';
import { GroupPacketMeta, PacketReceiptMeta, ClaimResult, claimPacket, effectivePacketStatus, makePacketMeta } from '../utils/groupChat/redpacket';
import { messageLogText } from '../utils/groupChat/format';
import { trackEvent } from '../utils/analytics';
import { markAmsgStateDirty, markAmsgStateDirtyForAll, type AmsgDirtyReason } from '../utils/amsgStateSync';
import StickerLibrary from '../components/chat/StickerLibrary';
import ChatCharacterProfile from '../components/chat/ChatCharacterProfile';
import ChatHistoryCleanupModal from '../components/chat/ChatHistoryCleanupModal';
import type { ChatCleanupPlan } from '../utils/chatHistoryCleanup';
import ChatLayoutSettings from '../components/chat/ChatLayoutSettings';
import ForwardTargetModal from '../components/chat/ForwardTargetModal';
import GroupAvatar from '../components/character/GroupAvatar';
import SelfHarmNoticeCard from '../components/chat/SelfHarmNoticeCard';
import { useSelfHarmNotice } from '../hooks/useSelfHarmNotice';
import { IS_IOS_PACKAGE } from '../utils/iosPackage';
import { getDailyScheduleForChar } from '../utils/dailySchedule';
import { isScheduleFeatureOn } from '../utils/scheduleFeature';
import {
    CONTENT_FAVORITES_CHANGED_EVENT,
    contentFavoriteIdForMessage,
    listContentFavorites,
    removeContentFavoriteById,
    saveGroupConversationContentFavorite,
    saveMessageContentFavorite,
} from '../utils/contentFavorites';
import { DEFAULT_MEMBER_TIMELINE_CAP } from '../utils/groupChat/timeline';
import { buildGroupShortcutPrompt } from '../utils/groupChat/appShortcuts';
import { loadCustomAppChatPrompt } from '../utils/customApps/shortcuts';
import { buildEmojiContextStr, buildGroupHistoryBlock, buildDirectorInstruction, buildDirectorOutputFormatPrompt, buildDirectorPsychePrompt, buildRoundRobinInstruction } from '../utils/groupChat/prompts';
import { noteGroupTranslationTurn, noteGroupVoiceTurn, trackGroupTranslationToggle, trackGroupVoiceToggle } from '../utils/groupChat/outputAnalytics';
import { hasBilingualMarkup, hasVoiceMarkup } from '../utils/groupChat/voice';
import { useGroupVoice } from '../hooks/useGroupVoice';
import { BILINGUAL_TAIL_REMINDER, buildChatOutputStylePrompt } from '../utils/chatOutputStylePrompt';
import { buildChatVoicePrompt, voiceActingGuide } from '../utils/chatPrompts';
import { canSynthesizeSpeech } from '../utils/ttsRouter';
import { ChatSubtitleLayer } from '../components/chat/ChatSubtitleLayer';
import { readChatTranslationExpanded, readChatTranslationStyle, readSubtitleSettings, type ChatSubtitleSettings, type ChatTranslationStyle } from '../utils/chatTranslationStyle';
import { directorPreviewBubbles, type GroupPreviewBubble } from '../utils/groupChat/streamPreview';
import { noteGroupPsycheTurn, trackGroupPsycheToggle } from '../utils/groupChat/psycheAnalytics';
import { STREAM_PREVIEW_INTERVAL_MS, createCoalescedRunner } from '../utils/chatPerfHelpers';
import { readAssistantMessage } from '../utils/assistantThinking';
import { buildThinkingChainPrompt, getThinkingChainSettings } from '../utils/thinkingChainPrompt';
import { resolvePsycheAppearance } from '../utils/psycheAppearance';
import { buildMcpOpenAITools } from '../utils/mcpToolBridge';
import type { StreamHooks } from '../utils/safeApi';
import {
    assembleGroupRequestMessages,
    buildGroupLlmParams,
    buildGroupMemberStableBlock,
    buildGroupMemberVolatileSection,
    buildGroupRerollPrompt,
    buildGroupStableHeader,
    buildGroupVolatileTail,
    describeGroupChatGap,
    describePrivateGap,
    groupTranslationConfig,
    isGroupPsycheActive,
    isGroupVoiceActive,
    recallForGroupMember,
    resolveGroupHistoryClock,
} from '../utils/groupChat/requestPipeline';
import { isRunnableLlmApi, resolveAuxiliaryApi, resolveGlobalMainApi } from '../utils/apiSlots';
import { dispatchMemberActions } from '../utils/groupChat/dispatch';
import {
    GroupConfigError,
    applyCallbackOps,
    assembleOrchestratorMessages,
    assembleTimeline,
    buildCallbackPrompt,
    buildOrchestratorRerollPrompt,
    buildOrchestratorSystemPrompt,
    buildOrchestratorTail,
    describeOrchestratorMemberState,
    draftLetter,
    fallbackTimeline,
    parseCallbackOps,
    parseMemberDraft,
    parseOrchestration,
    buildCallbackView,
    createMemberStatusBoard,
    mapCallbackOps,
    roundFailureTone,
    describeRoundError,
    joinRoundNotices,
    timelineToActions,
    type MemberDraft,
    type TimelineLine,
} from '../utils/groupChat/orchestrate';
import { noteRoundRobinRound, type RoundOrchestration } from '../utils/groupChat/roundRobinAnalytics';
import { noteReplyOutcome } from '../utils/sessionOutcomeAnalytics';
import { getCurrentScheduleSlotIndex, getScheduleWallClock } from '../utils/scheduleTime';
import {
    activeGroupNpcs,
    buildDirectorNpcBlock,
    buildGroupNpcRosterBlock,
    finalizeGroupNpcs,
    groupNpcAvatarValue,
    groupSenderName,
    reservedGroupNpcNames,
} from '../utils/groupChat/npc';
import GroupNpcEditor from '../components/chat/GroupNpcEditor';
import { safeFetchJson } from '../utils/safeApi';
import { withReasoningEffort } from '../utils/reasoningEffort';
import { completeGroupChatWithMcp } from '../utils/groupChat/mcp';
import { abortGroupRound, beginGroupRound, endGroupRound, getGroupRoundFailure, notifyGroupMessagesSaved, setGroupRoundFailure, stopGroupRound, subscribeGroupMessages, subscribeGroupRoundFailures } from '../utils/groupChat/roundRegistry';
import { newGroupRoundLanding, readGroupWindow, settleGroupReroll, type GroupRoundLanding } from '../utils/groupChat/reroll';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL } from '../components/character/CharacterGroupFilter';
// 群聊输入区/表情面板使用共享 ChatInputArea。
import { UsersThree, Money, GearSix, Image as ImageIcon, ArrowsClockwise, PaintBrush, Code, Question, DiceFive, BookOpenText } from '@phosphor-icons/react';
import '../components/chat/ChatDecorationPanel.css';
import ChatHeaderShell from '../components/chat/ChatHeaderShell';
import ChatInputArea from '../components/chat/ChatInputArea';
import AlbumPhotoPicker from '../components/chat/AlbumPhotoPicker';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import { claimLargeImageRoundNotice, LARGE_IMAGE_ROUND_NOTICE } from '../utils/chatImageBudget';
import { loadChatInputPreferences, saveGroupChatInputPreferences } from '../utils/chatInputPreferences';
import ChatInputSettings from '../components/chat/ChatInputSettings';
import ChatSettingsSection from '../components/chat/ChatSettingsSection';
import ChatHistorySearch from '../components/chat/ChatHistorySearch';
import { ChatHistoryEdge, ChatHistoryReturnBar } from '../components/chat/ChatHistoryWindowBar';
import { mergeRecentMessages } from '../utils/chatHistoryWindow';
import { useChatHistoryWindow, type JumpSourcePage } from '../hooks/useChatHistoryWindow';
import TransferAmountInput from '../components/chat/TransferAmountInput';
import Switch from '../components/os/Switch';
import SegmentedControl from '../components/os/SegmentedControl';
import OverflowRow from '../components/os/OverflowRow';
import { useChatAutoReply } from '../hooks/useChatAutoReply';
import { useChatDraft } from '../hooks/useChatDraft';
import TokenImg from '../components/os/TokenImg';
import { migrateDataUrlToRef } from '../utils/blobRef';
import { buildReplySnapshotContent } from '../utils/applyAssistantPostProcessing';
import { readableChatMessageText } from '../utils/chatMessageSearch';
import ChromeCssEditor from '../components/chat/ChromeCssEditor';
import { ElementPickOrigin, usePickReopen } from '../utils/elementPickSession';
import WhiteboxSoundEditor from '../components/chat/WhiteboxSoundEditor';
import { WhiteboxSound, parseWhiteboxSound, upsertWhiteboxSound, stripWhiteboxSoundDirective, unlockWhiteboxAudio } from '../utils/whiteboxSound';
import { buildHtmlPrompt } from '../utils/htmlPrompt';
import { materializeVisionDescriptions } from '../utils/visionApi';
import { systemCssText, useSystemStyleState } from '../utils/systemStyleState';
import {
    buildGroupTopicContext,
    buildGroupTopicPrompt,
    GROUP_TOPIC_BUFFER_THRESHOLD,
    GROUP_TOPIC_HOT_ZONE,
    groupTopicPendingCount,
    groupTopicSummaryText,
    makeGroupTopicBox,
    planGroupTopicBatch,
} from '../utils/groupChat/topicBoxes';


// 复用 Chat.tsx 的高颜值样式逻辑，但针对群聊微调
const PRESET_THEME_GROUP: ChatTheme = {
    id: 'group_default', name: 'Group', type: 'preset',
    user: { textColor: '#ffffff', backgroundColor: '#8b5cf6', borderRadius: 18, opacity: 1 }, // Violet for User
    ai: { textColor: '#1e293b', backgroundColor: '#ffffff', borderRadius: 18, opacity: 1 }  // White for Others
};

/**
 * 流式预览的临时气泡，不落库。thinking 是轮询模式当前成员的心象；handoverAfterId 非空时进入落库交接：
 * 这个 id 之后的成员消息先不画，整轮落完再连同预览一起换掉，免得同一段话出现两遍。
 */
interface GroupStreamPreview {
    bubbles: GroupPreviewBubble[];
    thinking?: { charId: string; text: string };
    handoverAfterId?: number;
}

const samePreviewContent = (a: GroupStreamPreview | null, b: Pick<GroupStreamPreview, 'bubbles' | 'thinking'>): boolean =>
    !!a && a.thinking?.text === b.thinking?.text && a.thinking?.charId === b.thinking?.charId
    && a.bubbles.length === b.bubbles.length
    && a.bubbles.every((bubble, i) => bubble.charId === b.bubbles[i].charId && bubble.text === b.bubbles[i].text);

// 一轮群聊回复的占位和停止句柄按群存在模块里，和私聊的 chatReplyLock 同一套：
// 离开群聊页再回来，后台那一轮还在跑，不能再开一轮，停止键也要停得掉；切到别的群不受影响。
// 停止句柄和落库通知在 utils/groupChat/roundRegistry.ts。
const groupReplyKey = (groupId: string) => `group:${groupId}`;
// 用户此刻正看着的群（群聊页卸载或在群列表时为空）。一轮的结局提示弹在别处时要带上群名。
let viewingGroupId: string | undefined;
// 手动和自动整理公共话题盒共用一个 key：离开群聊页再回来，后台那次还在跑，不能再整理一遍同一段。
const topicArchiveKey = (groupId: string) => `groupchat:topic:${groupId}`;

// --- Main Component ---

const GroupChat: React.FC = () => {
    const playChatNotificationSound = useChatNotificationSound();
    const { closeApp, groups, createGroup, updateGroup, deleteGroup, characters, updateCharacter, apiConfig, memoryPalaceConfig, addToast, userProfile, characterGroups, theme: osTheme, updateTheme, customThemes, realtimeConfig } = useOS();
    const reducedBlur = useReducedBlur();
    const [view, setView] = useState<'list' | 'chat'>('list');
    // 系统样式管着整个系统，只有生效的、写到群聊列表顶栏的才算作者接管，不让横屏铺底叠上去
    const systemCss = systemCssText(osTheme.systemCustomCss), systemCssRejected = useSystemStyleState(systemCss).rejected;
    const ownListHeader = !systemCssRejected && systemCss.includes('.sully-group-list-header');
    const [activeGroup, setActiveGroup] = useState<GroupProfile | null>(null);
    const currentGroupId = useRef<string | undefined>(undefined);
    const openGroupId = view === 'chat' ? activeGroup?.id : undefined;
    currentGroupId.current = openGroupId;
    // 收藏跳回原消息：进群后按这条消息取窗口并闪一下。
    const pendingFocusRef = useRef<number | null>(null);
    const scrollRef = useRef<HTMLDivElement>(null);
    const historyWindow = useChatHistoryWindow(scrollRef);
    const browsingHistory = historyWindow.range !== null;
    // 查找页跳到原消息后留在原处隐藏着，「返回搜索结果」时关键词、结果和滚动位置都还在。
    const [searchPage, setSearchPage] = useState<JumpSourcePage>('closed');
    const closeHistoryWindow = useCallback(() => {
        historyWindow.close();
        setSearchPage('closed');
    }, [historyWindow.close]);
    useAppShortcut(ShortcutAppID.GroupChat, intent => {
        const target = groups.find(group => group.id === intent.resourceId);
        pendingFocusRef.current = target && typeof intent.messageId === 'number' ? intent.messageId : null;
        // 要定位时换一份新对象，已经在这个群里也会重新装载窗口
        setActiveGroup(target ? (pendingFocusRef.current !== null ? { ...target } : target) : null); setView(target ? 'chat' : 'list');
        setModalType('none'); setShowPanel('none'); setReplyTarget(null);
        if (activeGroup?.id !== target?.id) setMessages([]);
        if (intent.resourceId && !target) addToast('该群聊已不存在，请重新设置槽位', 'error');
    });
    const [messages, setMessages] = useState<Message[]>([]);
    const [totalMsgCount, setTotalMsgCount] = useState(0);
    /** 等待之后更新界面上的群资料：用户可能已经切到别的群，只在还看着这个群时合并。 */
    const patchActiveGroup = (groupId: string, patch: Partial<GroupProfile>) =>
        setActiveGroup(prev => prev?.id === groupId ? { ...prev, ...patch } : prev);
    const MESSAGE_PAGE_SIZE = 50;
    const HISTORY_FULL_COUNT = 999999;
    const [visibleCount, setVisibleCount] = useState(MESSAGE_PAGE_SIZE);
    const draft = useChatDraft(activeGroup?.id);
    const setInput = draft.set;
    const [inputPreferences, setInputPreferences] = useState(loadChatInputPreferences);
    const [settingsInputPreferences, setSettingsInputPreferences] = useState(loadChatInputPreferences);
    // 「成员正在输入」、进度文字和流式预览都只属于发起那一轮的群，切到别的群不显示（见 groupReplyKey）。
    const isTyping = useSyncExternalStore(subscribeChatReplies, () => !!activeGroup && isChatReplyActive(groupReplyKey(activeGroup.id)), () => false);
    const [mcpStatuses, setMcpStatuses] = useState<SessionKeyedState<string>>({});
    const mcpStatus = (activeGroup && mcpStatuses[activeGroup.id]) || '';
    const setGroupMcpStatus = (groupId: string, text: string) => setMcpStatuses(all => setSessionEntry(all, groupId, text || null));
    const roundFailure = useSyncExternalStore(subscribeGroupRoundFailures, () => activeGroup ? getGroupRoundFailure(activeGroup.id) : null, () => null);
    /** 正在看的这个群的公共话题盒整理；进行中时显示顶部胶囊状态条。 */
    const topicArchive = useGeneration(topicArchiveKey(activeGroup?.id ?? ''));
    const isSummarizing = topicArchive.running;

    // 公共成盒异步完成时使用最新角色名与成员资料，避免长回复期间闭包数据过期。
    const charactersRef = useRef(characters);
    charactersRef.current = characters;

    // 同理 ref 出最新 messages：派发循环里逐条落库时要按"当前窗口大小"刷新，
    // 闭包里的 messages 是触发那一刻的旧值，长度会越算越小
    const messagesRef = useRef<Message[]>([]);
    messagesRef.current = messages;
    const retryNotice = useLlmRetryNotice(`group:${activeGroup?.id}`);
    const isTypingRef = useRef(isTyping);
    isTypingRef.current = isTyping;

    // 群里的动静会进每个成员私聊 prompt 的【群聊背景】块，话题盒成盒时还直接往成员私聊
    // 历史里写卡片 —— 两者都是主动消息 2.0 云端快照（fire_pack）的素材。群里有事就给成员
    // 逐个打脏，不然角色到点还活在上一次私聊那会儿的群里。同一轮里的多次调用会在微任务内
    // 合并成一次上传，没开主动消息的成员被 markAmsgStateDirty 内部的门筛掉。
    const markGroupMembersDirty = useCallback((memberIds: string[], reason: AmsgDirtyReason = 'refresh') => {
        for (const memberId of memberIds) {
            const member = charactersRef.current.find(c => c.id === memberId);
            if (member) markAmsgStateDirty({ char: member, userProfile, groups, realtimeConfig }, reason);
        }
    }, [userProfile, groups, realtimeConfig]);

    // Token 统计 — 对齐私聊 ChatHeader 的 token badge。按群各存一份，和流式预览一样只在发起那一轮的群里显示。
    const [tokenUsages, setTokenUsages] = useState<SessionKeyedState<{ prompt: number; completion: number; total: number; msgCount: number; pass: string }>>({});
    const tokenBreakdown = (activeGroup && tokenUsages[activeGroup.id]) || null;
    const lastTokenUsage = tokenBreakdown?.total ?? null;
    const setGroupTokenUsage = (groupId: string, usage: { prompt: number; completion: number; total: number; msgCount: number; pass: string }) =>
        setTokenUsages(all => setSessionEntry(all, groupId, usage));
    
    // UI State — 面板状态对齐私聊 ChatInputArea 的 showPanel 约定
    const [showPanel, setShowPanel] = useState<'none' | 'actions' | 'emojis' | 'chars'>('none');
    const [activeEmojiCategory, setActiveEmojiCategory] = useState('default');
    const [modalType, setModalType] = useState<'none' | 'create' | 'settings' | 'transfer' | 'member_select' | 'message-options' | 'edit-message' | 'packet-detail' | 'chrome-css' | 'chrome-sound' | 'chrome-layout' | 'html-prompt' | 'help' | 'games'>('none');
    const [tempHtmlPrompt, setTempHtmlPrompt] = useState('');
    const [selectedMessage, setSelectedMessage] = useState<Message | null>(null);
    const [replyTarget, setReplyTarget] = useState<Message | null>(null);
    const [editContent, setEditContent] = useState('');
    const [preserveContext, setPreserveContext] = useState(true);
    const [topicPendingCount, setTopicPendingCount] = useState(0);
    const [editingTopicBoxId, setEditingTopicBoxId] = useState<string | null>(null);
    const [topicTitleDraft, setTopicTitleDraft] = useState('');
    const [topicSummaryDraft, setTopicSummaryDraft] = useState('');
    const { requestConfirm, confirmDialog } = useConfirmDialog();

    // Context limit (like Chat app's settingsContextLimit)
    const [contextLimit, setContextLimit] = useState<number>(() => {
        // localStorage 值损坏时 parseInt 得 NaN，slice(-NaN) 会把整段历史塞进 prompt
        try {
            const v = parseInt(localStorage.getItem('groupchat_context_limit') || '30', 10);
            return Number.isFinite(v) && v > 0 ? v : 30;
        } catch { return 30; }
    });
    
    // Selection Mode
    const [selectionMode, setSelectionMode] = useState(false);
    const [selectedMsgIds, setSelectedMsgIds] = useState<Set<number>>(new Set());
    const [voiceDialogueLines, setVoiceDialogueLines] = useState<DialogueLine[] | null>(null);
    const [showForwardModal, setShowForwardModal] = useState(false);
    const [showHistoryCleanup, setShowHistoryCleanup] = useState(false);
    const [stickerManager, setStickerManager] = useState<{ startImport?: string } | null>(null);
    const [profileMemberId, setProfileMemberId] = useState<string | null>(null);
    const [profileSchedule, setProfileSchedule] = useState<DailySchedule | null>(null);
    const [decorationCollapsed, setDecorationCollapsed] = useState(false);
    // 「选择元素」从群聊白框出发，选完回到同一个群的白框页
    const pickRound = usePickReopen(ShortcutAppID.GroupChat, origin => groups.some(group => group.id === origin.groupId), origin => {
        if (activeGroup?.id !== origin.groupId) { setActiveGroup(groups.find(group => group.id === origin.groupId)!); setMessages([]); }
        setView('chat'); setShowPanel('none'); setDecorationCollapsed(false); setModalType('chrome-css');
    });
    const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
    const selfHarmNotice = useSelfHarmNotice();
    useEffect(() => { setVoiceDialogueLines(null); }, [activeGroup?.id, view]);

    // Data State
    const [emojis, setEmojis] = useState<{name: string, url: string, categoryId?: string}[]>([]);
    const [categories, setCategories] = useState<EmojiCategory[]>([]); // New

    useEffect(() => {
        setInputPreferences(loadChatInputPreferences());
    }, [activeGroup?.id]);
    
    // Create/Edit Group State
    const [tempGroupName, setTempGroupName] = useState('');
    const [tempPrivateContextCap, setTempPrivateContextCap] = useState<number>(80);
    const [tempMemberTimelineCap, setTempMemberTimelineCap] = useState<number>(DEFAULT_MEMBER_TIMELINE_CAP);
    const [tempReplyMode, setTempReplyMode] = useState<'director' | 'roundRobin'>('director');
    const [tempMemberBubbleIndependent, setTempMemberBubbleIndependent] = useState(false);
    const [tempPsycheEnabled, setTempPsycheEnabled] = useState(false);
    const [tempTranslationEnabled, setTempTranslationEnabled] = useState(false);
    const [tempVoiceEnabled, setTempVoiceEnabled] = useState(false);
    const [tempUserBubbleThemeId, setTempUserBubbleThemeId] = useState<string>('');
    // 群友草稿：建群弹窗和群设置共用（两个弹窗不会同时开），点创建 / 保存时才落库
    const [tempNpcs, setTempNpcs] = useState<GroupNpc[]>([]);
    const [selectedMembers, setSelectedMembers] = useState<Set<string>>(new Set());
    const [memberGroupId, setMemberGroupId] = useState(GROUP_FILTER_ALL); // 建群选成员的分组筛选
    const [transferAmount, setTransferAmount] = useState('');
    // 红包 2.0：发送弹窗的 tab / 份数 / 专属目标 / 祝福语；明细弹层锁定的红包消息 id
    const [packetTab, setPacketTab] = useState<'lucky' | 'direct'>('lucky');
    const [packetShares, setPacketShares] = useState('5');
    const [packetTargetId, setPacketTargetId] = useState<string>('');
    const [packetNote, setPacketNote] = useState('');
    const [selectedPacketId, setSelectedPacketId] = useState<number | null>(null);
    
    // Refs
    const fileInputRef = useRef<HTMLInputElement>(null);
    // 流式预览按群各存一份；交接截止 id 也跟着所属的群走，不会把别的群的新消息藏掉。
    const [streamPreviews, setStreamPreviews] = useState<SessionKeyedState<GroupStreamPreview>>({});
    const streamPreview = (activeGroup && streamPreviews[activeGroup.id]) || null;
    const setGroupStreamPreview = (groupId: string, update: GroupStreamPreview | null | ((prev: GroupStreamPreview | null) => GroupStreamPreview | null)) =>
        setStreamPreviews(all => setSessionEntry(all, groupId, typeof update === 'function' ? update(all[groupId] ?? null) : update));
    // 白框提示音回合计时（对齐私聊 Chat.tsx 的 soundSyncRef 方案）
    const SOUND_ROUND_GAP_MS = 3000;
    const soundSyncRef = useRef<{ groupId: string | null; maxId: number | null; lastAt: number | null }>({ groupId: null, maxId: null, lastAt: null });

    // 换群、回群列表都离开旧消息窗口，查找页一起关掉；要排在下面读库之前
    useEffect(() => { closeHistoryWindow(); }, [openGroupId, closeHistoryWindow]);

    // 进群就读库：从群列表点回同一个群拿到的是同一个对象，只盯 activeGroup 的话不会重读，
    // 期间后台那一轮落的消息就看不到。
    useEffect(() => {
        if (activeGroup && view === 'chat') {
            const groupId = activeGroup.id;
            const focusId = pendingFocusRef.current;
            pendingFocusRef.current = null;
            if (focusId !== null) {
                void focusGroupMessage(groupId, focusId).then(focused => { if (!focused) void loadRecentMessages(groupId); });
            } else if (!historyWindow.isOpen()) {
                // 改群设置、后台成盒也会换新的群对象：正在翻旧消息就留在原处，不重读
                void loadRecentMessages(groupId);
            }
            // Fetch emojis AND categories
            Promise.all([DB.getEmojis(), DB.getEmojiCategories()]).then(([es, cats]) => {
                setEmojis(es);
                setCategories(cats);
            });
        }
    }, [activeGroup, view]);

    // 翻旧消息时列表是整段记录：只读到末尾一截的结果接在前面那段后面。
    const applyRecentMessages = (groupId: string, msgs: Message[], totalCount: number) => {
        if (currentGroupId.current !== groupId) return;
        setMessages(prev => historyWindow.isOpen() ? mergeRecentMessages(prev, msgs) : msgs);
        setTotalMsgCount(totalCount);
    };
    const loadRecentMessages = async (groupId: string) => {
        setVisibleCount(MESSAGE_PAGE_SIZE);
        const { messages: msgs, totalCount } = await readGroupWindow(groupId, MESSAGE_PAGE_SIZE);
        applyRecentMessages(groupId, msgs, totalCount);
    };

    // 跳到旧消息：只挂目标前后一小段，滑到边缘再续载（同私聊）。返回有没有跳成。
    const focusGroupMessage = async (groupId: string, messageId: number): Promise<boolean> => {
        let all: Message[];
        try {
            all = (await readGroupWindow(groupId, HISTORY_FULL_COUNT)).messages;
        } catch (error) {
            console.warn('[GroupChat] 跳转到旧消息时读取聊天记录失败', error);
            addToast('读取聊天记录失败，请重试', 'error');
            return false;
        }
        if (currentGroupId.current !== groupId) return false;
        const index = all.findIndex(m => m.id === messageId);
        if (index < 0) { addToast('该记录已不在群聊中', 'info'); return false; }
        setMessages(all);
        setTotalMsgCount(all.length);
        setShowPanel('none');
        historyWindow.open(messageId, index, all.length, () => scrollRef.current?.querySelector('.group-chat-focus-target'));
        return true;
    };
    const handleBackToCurrent = async () => {
        if (!activeGroup) return;
        closeHistoryWindow();
        await loadRecentMessages(activeGroup.id);
        requestAnimationFrame(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' }); });
    };

    // 名片里的日程按该成员自己的时区读当天那份，只读本机，不生成
    const profileMember = profileMemberId ? characters.find(c => c.id === profileMemberId) : undefined;
    useEffect(() => {
        if (!profileMember || !isScheduleFeatureOn(profileMember)) { setProfileSchedule(null); return; }
        let current = true;
        getDailyScheduleForChar(profileMember).then(schedule => {
            if (current) setProfileSchedule(schedule);
        }).catch(() => { if (current) setProfileSchedule(null); });
        return () => { current = false; };
    }, [profileMember?.id, profileMember?.scheduleFeatureEnabled, profileMember?.customTimezoneEnabled, profileMember?.customTimezone]);
    useEffect(() => { setProfileMemberId(null); }, [activeGroup?.id, view]);
    const openMemberProfile = useCallback((memberId: string) => {
        trackEvent('打开聊天角色名片');
        setShowPanel('none');
        setProfileMemberId(memberId);
    }, []);
    // MessageItem 按引用判等，每位成员一个固定的回调
    const memberProfileOpeners = useMemo(
        () => new Map((activeGroup?.members || []).map(memberId => [memberId, () => openMemberProfile(memberId)])),
        [activeGroup?.members, openMemberProfile],
    );

    // 收藏状态：长按菜单里显示收藏 / 取消收藏
    useEffect(() => {
        const refresh = () => { listContentFavorites().then(items => setFavoriteIds(new Set(items.map(item => item.id)))).catch(() => undefined); };
        refresh();
        window.addEventListener(CONTENT_FAVORITES_CHANGED_EVENT, refresh);
        return () => window.removeEventListener(CONTENT_FAVORITES_CHANGED_EVENT, refresh);
    }, []);

    // 输入框草稿按群保存（同私聊 chat_draft_）：切群不串，发送后清掉。
    const draftKeyOf = (groupId: string) => `groupchat_draft_${groupId}`;
    useEffect(() => {
        setInput(activeGroup ? localStorage.getItem(draftKeyOf(activeGroup.id)) || '' : '');
    }, [activeGroup?.id]);
    const handleInputChange = (val: string) => {
        setInput(val);
        if (!activeGroup) return;
        if (val.trim()) localStorage.setItem(draftKeyOf(activeGroup.id), val);
        else localStorage.removeItem(draftKeyOf(activeGroup.id));
    };

    // 自动贴底（对齐私聊）：只在最后一条消息换了时贴底，点「加载历史消息」或原地改消息不拉回底部。
    // 列表页时滚动容器不挂载，记录清空，重新进群再贴一次底。
    const lastMsgIdRef = useRef<number | null>(null);
    const pendingMediaAutoScrollIdRef = useRef<number | null>(null);
    // 最新一条是图片时，图片撑开高度后补一次贴底；用户已经上翻就作罢。
    const handleMessageMediaLoad = useCallback((messageId: number) => {
        if (pendingMediaAutoScrollIdRef.current !== messageId) return;
        requestAnimationFrame(() => {
            if (pendingMediaAutoScrollIdRef.current !== messageId) return;
            const scroller = scrollRef.current;
            if (scroller) scroller.scrollTop = scroller.scrollHeight;
            pendingMediaAutoScrollIdRef.current = null;
        });
    }, []);
    const handleChatScroll = useCallback(() => {
        const scroller = scrollRef.current;
        if (scroller && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > 96) pendingMediaAutoScrollIdRef.current = null;
        historyWindow.handleScroll();
    }, [historyWindow.handleScroll]);

    // 白框提示音：成员新发的消息成为群里最后一条时响一次（用户自己/翻旧消息不响）。
    // 逻辑对齐私聊 Chat.tsx——切群只记基线不播、回合内多气泡只响首条、基线只增不减。
    useEffect(() => {
        const sync = soundSyncRef.current;
        const last = messages.length > 0 ? messages[messages.length - 1] : null;
        const lastId = last ? last.id : null;
        if (sync.groupId !== (activeGroup?.id ?? null)) {
            sync.groupId = activeGroup?.id ?? null;
            sync.maxId = lastId;
            sync.lastAt = null;
            return;
        }
        if (lastId == null) return;
        const isNew = sync.maxId == null || lastId > sync.maxId;
        if (isNew && last?.role === 'assistant') {
            const now = Date.now();
            if (sync.lastAt == null || now - sync.lastAt > SOUND_ROUND_GAP_MS) {
                if (activeGroup) playChatNotificationSound('group', activeGroup.id);
            }
            sync.lastAt = now;
        }
        sync.maxId = sync.maxId == null ? lastId : Math.max(sync.maxId, lastId);
    }, [messages, activeGroup?.id, activeGroup?.chromeCustomCss, activeGroup?.chatSound, osTheme.chatChromeCustomCss, osTheme.chatSound]);

    useEffect(() => { historyWindow.syncTotal(messages.length); }, [messages.length, historyWindow.syncTotal]);
    const displayMessages = useMemo(() => historyWindow.range
        ? messages.slice(historyWindow.range.start, historyWindow.range.end)
        : messages.slice(-visibleCount), [messages, visibleCount, historyWindow.range]);
    // 窗口下方还有没挂上的新消息时，正在生成的预览不接在旧消息后面
    const hasNewerHistoryWindow = !!historyWindow.range && historyWindow.range.end < messages.length;
    // 落库交接期间，本轮刚落库的成员消息先不画，预览清掉时一起出现（同私聊 streamingHandoverIds）。
    const handoverAfterId = streamPreview?.handoverAfterId;
    const renderedMessages = useMemo(() => handoverAfterId == null
        ? displayMessages
        : displayMessages.filter(m => m.role !== 'assistant' || m.id <= handoverAfterId), [displayMessages, handoverAfterId]);
    const collapsedCount = Math.max(0, totalMsgCount - messages.length);

    const canReroll = useMemo(() => {
        if (isTyping || messages.length === 0) return false;
        const lastMsg = messages[messages.length - 1];
        return lastMsg.role === 'assistant';
    }, [isTyping, messages]);

    // --- Helpers ---

    // 发消息/派发气泡后刷新消息窗口：只取"当前窗口 + 新增"这么多条并同步总数。
    // 之前每条气泡都 getGroupMessages 全表读，且 totalMsgCount 不更新，
    // 导致发送后"加载历史消息"按钮的计数失真（甚至消失）
    // 翻旧消息时按整段重读（领红包会改旧消息）；回复途中逐条落库的通知只读末尾一截，不每条气泡读一遍全部历史。
    const refreshMessages = async (groupId: string, tailOnly = false) => {
        const count = !historyWindow.isOpen() ? visibleCount : tailOnly ? MESSAGE_PAGE_SIZE : HISTORY_FULL_COUNT;
        const { messages: msgs, totalCount } = await readGroupWindow(groupId, count);
        applyRecentMessages(groupId, msgs, totalCount);
        return msgs;
    };
    // 一轮回复落的消息经模块里的通知送到当前挂着的这一页（发起那一轮的页面可能早已卸载）。
    const refreshMessagesRef = useRef(refreshMessages);
    refreshMessagesRef.current = refreshMessages;
    useEffect(() => subscribeGroupMessages(groupId => refreshMessagesRef.current(groupId, true)), []);
    useEffect(() => {
        viewingGroupId = view === 'chat' ? activeGroup?.id : undefined;
        return () => { viewingGroupId = undefined; };
    }, [view, activeGroup?.id]);

    // --- Logic: Selection & Deletion ---

    const handleMessageLongPress = useCallback((target: Message) => {
        const msg = messagesRef.current.find(m => m.id === target.id);
        if (msg) {
            setSelectedMessage(msg);
            setModalType('message-options');
        }
        setShowPanel('none');
    }, []);

    const handleCopyMessage = () => {
        if (!selectedMessage) return;
        navigator.clipboard.writeText(selectedMessage.content);
        setModalType('none');
        setSelectedMessage(null);
        addToast('已复制到剪贴板', 'success');
        trackEvent('复制一条群消息文字');
    };

    const handleEnterSelectionMode = () => {
        if (selectedMessage) {
            setSelectedMsgIds(new Set([selectedMessage.id]));
            setSelectionMode(true);
            setModalType('none');
            setSelectedMessage(null);
        }
    };

    const handleDeleteSingleMessage = async () => {
        if (!selectedMessage) return;
        const targetId = selectedMessage.id;
        if (!(await requestConfirm({
            title: '删除此群消息？',
            message: '删除后不可恢复。',
            confirmText: '删除',
        }))) return;
        await DB.deleteMessage(targetId);
        groupVoice.discardVoice([targetId]);
        setMessages(prev => prev.filter(m => m.id !== targetId));
        setTotalMsgCount(prev => Math.max(0, prev - 1));
        // 群消息会进成员私聊的【群聊背景】，删改后要让成员的云端快照重传
        markGroupMembersDirty(activeGroup?.members || []);
        setModalType('none');
        setSelectedMessage(null);
        addToast('消息已删除', 'success');
        trackEvent('删除一条群消息');
    };

    const handleStartEditMessage = () => {
        if (!selectedMessage) return;
        setEditContent(selectedMessage.content);
        setModalType('edit-message');
    };

    const confirmEditMessage = async () => {
        if (!selectedMessage) return;
        await DB.updateMessage(selectedMessage.id, editContent);
        setMessages(prev => prev.map(m => m.id === selectedMessage.id ? { ...m, content: editContent } : m));
        markGroupMembersDirty(activeGroup?.members || []);
        setModalType('none');
        setSelectedMessage(null);
        addToast('消息已修改', 'success');
        trackEvent('编辑一条群消息');
    };

    const toggleMessageSelection = useCallback((id: number) => {
        setSelectedMsgIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    const deleteSelectedMessages = async () => {
        if (selectedMsgIds.size === 0) return;
        const ids = Array.from(selectedMsgIds);
        if (!(await requestConfirm({
            title: `删除选中的 ${ids.length} 条群消息？`,
            message: '删除后不可恢复。',
            confirmText: '确认删除',
        }))) return;
        await DB.deleteMessages(ids);
        groupVoice.discardVoice(ids);
        const deletedSet = new Set(ids);
        setMessages(prev => prev.filter(m => !deletedSet.has(m.id)));
        setTotalMsgCount(prev => Math.max(0, prev - ids.length));
        markGroupMembersDirty(activeGroup?.members || []);
        setSelectionMode(false);
        setSelectedMsgIds(new Set());
        addToast(`已删除 ${ids.length} 条消息`, 'success');
        trackEvent('批量删除选中的消息');
    };

    const exitSelection = () => { setSelectionMode(false); setSelectedMsgIds(new Set()); };
    const senderNameOf = (m: Message) => m.role === 'user' ? (userProfile.name || '我') : nameOf(m.charId);

    // 转发：去处和私聊一样是某个角色的私聊；每条消息带上发言人，群里多人说话不会混成一个人。
    const handleForwardToCharacter = async (targetCharId: string) => {
        if (!activeGroup) return;
        const selectedMsgs = messages.filter(m => selectedMsgIds.has(m.id)).sort((a, b) => a.id - b.id);
        if (selectedMsgs.length === 0) return;
        const previewLines = selectedMsgs.slice(0, 4).map(m => {
            const text = m.type === 'transfer' ? '[红包]' : readableChatMessageText(m, { char: senderNameOf(m), user: userProfile.name }).slice(0, 30);
            return `${senderNameOf(m)}: ${text}`;
        });
        if (selectedMsgs.length > 4) previewLines.push(`... 共 ${selectedMsgs.length} 条消息`);
        const forwardData = {
            fromUserName: userProfile.name,
            // 旧版读法只认 fromCharName，填群名让它也能读出来源
            fromCharName: activeGroup.name,
            fromGroupName: activeGroup.name,
            count: selectedMsgs.length,
            preview: previewLines,
            messages: selectedMsgs.map(m => ({
                role: m.role,
                type: m.type,
                // 转发卡不经过气泡渲染，语音块和双语标记先换成纯文本
                content: m.type === 'text' ? plainChatText(m.content) : m.content,
                timestamp: m.timestamp || Date.now(),
                senderName: senderNameOf(m),
            })),
        };
        await DB.saveMessage({
            charId: targetCharId,
            role: 'user',
            type: 'chat_forward' as MessageType,
            content: JSON.stringify(forwardData),
        });
        // 群历史没有系统行的说话人口径，不往群里写「转发了…」提示行，只弹提示
        const target = characters.find(c => c.id === targetCharId);
        if (target) markAmsgStateDirty({ char: target, userProfile, groups, realtimeConfig });
        addToast(`已转发 ${selectedMsgs.length} 条记录给 ${target?.name || ''}`, 'success');
        setShowForwardModal(false);
        exitSelection();
    };

    const savingGroupFavorite = useRef(false);
    const handleFavoriteSelected = async () => {
        if (!activeGroup || savingGroupFavorite.current) return;
        const selected = messages.filter(m => selectedMsgIds.has(m.id));
        if (!selected.length) return;
        savingGroupFavorite.current = true;
        try {
            await saveGroupConversationContentFavorite(selected, { id: activeGroup.id, name: activeGroup.name }, senderNameOf);
            addToast(`已将 ${selected.length} 条消息合并收藏`, 'success');
            exitSelection();
        } catch (error) {
            addToast(error instanceof Error ? error.message : '收藏失败，请重试', 'error');
        } finally {
            savingGroupFavorite.current = false;
        }
    };

    const handleToggleFavorite = async () => {
        const msg = selectedMessage;
        if (!msg?.id || !activeGroup) return;
        setModalType('none');
        setSelectedMessage(null);
        const favoriteId = contentFavoriteIdForMessage(msg);
        try {
            if (favoriteIds.has(favoriteId)) {
                await removeContentFavoriteById(favoriteId);
                addToast(msg.type === 'image' ? '已取消收藏图片' : '已取消收藏聊天消息', 'info');
                return;
            }
            await saveMessageContentFavorite(msg, activeGroup.name, { senderName: senderNameOf(msg) });
            addToast(msg.type === 'image' ? '已收藏图片（仅保存引用）' : '已收藏聊天消息', 'success');
            trackEvent(msg.type === 'image' ? '收藏聊天图片' : '收藏聊天消息');
        } catch (error) {
            console.warn('[GroupChat] favorite content failed', error);
            addToast('收藏失败，请稍后重试', 'error');
        }
    };

    // 按范围清理完：成员云端快照里带着群聊原文，照「清空聊天」用 invalidate 打脏；计数按库里重读。
    const handleHistoryCleanupDone = async (plan: ChatCleanupPlan) => {
        const group = groups.find(g => g.id === plan.groupId);
        if (group) markGroupMembersDirty(group.members || [], 'invalidate');
        trackEvent('清空群聊记录', { mode: 'range' });
        if (!plan.groupId || currentGroupId.current !== plan.groupId) return;
        setSelectedMessage(null);
        exitSelection();
        closeHistoryWindow();
        await loadRecentMessages(plan.groupId);
    };

    // 表情库改动后重读；表情名单在每位角色的云端快照里，和私聊一样全体打脏
    const reloadEmojiData = async () => {
        const [es, cats] = await Promise.all([DB.getEmojis(), DB.getEmojiCategories()]);
        setEmojis(es);
        setCategories(cats);
        if (activeEmojiCategory !== 'default' && !cats.some(c => c.id === activeEmojiCategory)) setActiveEmojiCategory('default');
        markAmsgStateDirtyForAll({ characters, userProfile, groups, realtimeConfig });
    };

    /** 重新生成最后一轮：消息列表末尾连续的成员与群友消息。 */
    const rerollLastRound = () => {
        let start = messages.length;
        while (start > 0 && messages[start - 1].role === 'assistant') start--;
        autoReply.cancel();
        trackEvent('重新生成群聊回复');
        // 把被换掉的那轮当旧稿交给模型，让它知道这是重写、别复读（对应私聊的 rerollPrompt）。
        // 旧回复这时只从界面和提示词里拿掉，新的一轮全部落库后才删（settleReroll）。
        // 群聊不注入情绪 buff，私聊重 roll 的 skipEmotionInjection 在这里没有对应的东西要清。
        void triggerGroupAI(undefined, { rerollOriginals: messages.slice(start) });
    };

    const handleReroll = async () => {
        if (!canReroll) return;
        if (!(await requestConfirm({
            title: '重新生成上一轮群聊回复？',
            message: '新回复生成后，将替换当前最后一轮成员回复。中途停止或生成失败时保留原回复。',
            confirmText: '重新生成',
            variant: 'warning',
        }))) return;
        if (!canReroll || isTyping || isTypingRef.current) return;
        rerollLastRound();
    };

    /** 失败处的重试：用户的话已经在库里，直接再跑一轮，不重复写入。 */
    const retryRound = () => { if (roundFailure?.reroll) rerollLastRound(); else void triggerGroupAI(); };

    // --- Logic: Group Management ---

    // 群友不能和成员（名字或备注名）、用户重名：导演模式掉格式时按名字认发言人，重名会两个都认不出
    const npcReservedNames = (members: CharacterProfile[]) =>
        reservedGroupNpcNames(members.map(m => ({ name: m.name, displayName: chatCharacterDisplayName(m) })), userProfile.name || '');

    const handleCreateGroup = () => {
        if (!tempGroupName.trim() || selectedMembers.size < 2) {
            addToast('请输入群名并至少选择2名成员', 'error');
            return;
        }
        const { npcs, renamed } = finalizeGroupNpcs(tempNpcs, [], npcReservedNames(characters.filter(c => selectedMembers.has(c.id))));
        createGroup(tempGroupName, Array.from(selectedMembers), npcs);
        setModalType('none');
        setTempGroupName('');
        setSelectedMembers(new Set());
        setTempNpcs([]);
        addToast(renamed ? `群聊已创建，${renamed} 位重名的群友已自动改名` : '群聊已创建', 'success');
    };

    const handleUpdateGroupInfo = async () => {
        if (!activeGroup) return;
        const finalizedNpcs = finalizeGroupNpcs(tempNpcs, activeGroup.npcs, npcReservedNames(characters.filter(c => activeGroup.members.includes(c.id))));
        const updates = {
            name: tempGroupName || activeGroup.name,
            privateContextCap: tempPrivateContextCap,
            memberTimelineCap: tempMemberTimelineCap,
            replyMode: tempReplyMode,
            memberBubbleIndependent: tempMemberBubbleIndependent,
            psycheEnabled: tempPsycheEnabled,
            translationEnabled: tempTranslationEnabled,
            voiceEnabled: tempVoiceEnabled,
            // 空串 = 默认紫，存 undefined 保持向后兼容语义
            userBubbleThemeId: tempUserBubbleThemeId || undefined,
            npcs: finalizedNpcs.npcs,
        };
        // 走 context 的 updateGroup：同步内存 groups + DB，避免退出后读回旧值
        await updateGroup(activeGroup.id, updates);
        setInputPreferences(saveGroupChatInputPreferences(settingsInputPreferences));
        patchActiveGroup(activeGroup.id, updates);
        setModalType('none');
        addToast(finalizedNpcs.renamed ? `群信息已更新，${finalizedNpcs.renamed} 位重名的群友已自动改名` : '群信息已更新', 'success');
    };

    // 裁剪期间可能从通知切到别的群，存给打开选图时的那个
    const groupAvatarTargetRef = useRef<string | null>(null);
    const groupAvatarPicker = useCropPicker('群头像', async blob => {
        const targetId = groupAvatarTargetRef.current;
        if (!targetId) return;
        const { token: avatar } = await putImageBlobDeduped(blob);
        // 走 context 的 updateGroup：同步内存 groups + DB，
        // 否则只改了本地 activeGroup，退出回列表/再次进群会读回旧头像（恢复默认）
        await updateGroup(targetId, { avatar });
        setActiveGroup(prev => prev?.id === targetId ? { ...prev, avatar } : prev);
        addToast('群头像已修改', 'success');
    });

    const toggleMemberSelection = (id: string) => {
        const next = new Set(selectedMembers);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        setSelectedMembers(next);
    };

    const handleDeleteGroup = async (id: string) => {
        const targetGroup = groups.find(g => g.id === id);
        if (!(await requestConfirm({
            title: `解散群聊「${targetGroup?.name || ''}」？`,
            message: '群消息、群记忆以及成员私聊中关联的话题盒卡片都会被永久清除。',
            confirmText: '解散群聊',
        }))) return;
        abortGroupRound(id);
        stopGeneration(topicArchiveKey(id));
        // 清理旧版本可能留下的群记忆副本，以及公共话题盒投递到成员私聊的卡片。
        try {
            const result = await deleteGroupMemoriesByGroupId(id);
            if (result.deleted > 0) {
                console.log(`🗑️ [GroupChat] 解散群同时清理群记忆 ${result.deleted} 条`);
            }
        } catch (err) {
            console.warn('🗑️ [GroupChat] 清理群记忆失败（不影响解散）:', err);
        }
        if (targetGroup) {
            // 扫全部角色而非只扫当前成员：已经退群的人也可能留有早期成盒卡片。
            await Promise.all(characters.map(async ({ id: memberId }) => {
                const msgs = await DB.getMessagesByCharId(memberId, true);
                const ids = msgs.filter(m => m.type === 'group_topic_card' && m.metadata?.groupTopicBox?.groupId === id).map(m => m.id);
                if (ids.length) await DB.deleteMessages(ids);
            }));
        }
        await deleteGroup(id);
        setModalType('none');
        if (activeGroup?.id === id) setView('list');
        addToast('群聊已解散', 'success');
    };

    const handleClearHistory = async () => {
        if (!activeGroup) return;

        // Fetch ALL messages from DB, not just the loaded subset
        const allGroupMsgs = await DB.getGroupMessages(activeGroup.id);

        let msgsToDelete = allGroupMsgs;

        if (preserveContext) {
            msgsToDelete = allGroupMsgs.slice(0, -10);
        }

        if (msgsToDelete.length === 0) {
            addToast('消息太少，无需清理', 'info');
            return;
        }

        if (!(await requestConfirm({
            title: '清空群聊记录？',
            message: `将永久删除 ${msgsToDelete.length} 条群消息${preserveContext ? '（保留最近 10 条）' : ''}。`,
            confirmText: '确认清空',
        }))) return;

        await DB.deleteMessages(msgsToDelete.map(m => m.id));

        // Refresh local state
        const remaining = preserveContext ? allGroupMsgs.slice(-10) : [];
        closeHistoryWindow();
        setMessages(remaining);
        setTotalMsgCount(remaining.length);

        // 群里说过的话会进每个成员私聊 fire_pack 的【群聊背景】块，所以清空群聊之后，
        // 成员在云端那份快照里还带着这段刚被删掉的群聊。这条路以前一次打脏都没有，
        // 用 invalidate 是因为没有待触发任务的成员轮不到重传，普通打脏会被门丢掉。
        markGroupMembersDirty(activeGroup.members || [], 'invalidate');

        addToast(`已清理 ${msgsToDelete.length} 条记录${preserveContext ? ' (保留最近10条)' : ''}`, 'success');
        trackEvent('清空群聊记录', { preserve: preserveContext ? 'on' : 'off' });
        setModalType('none');
    };

    // --- Logic: Group Summary & Distribution ---

    // --- Logic: Messaging ---

    // 同一个 JS 任务里连点两下发送时，两次读到的都是还没清空的输入框（setInput 要到下一次渲染才生效），
    // 靠同步的锁挡住第二下。只锁文字：连点两下表情、连发两张图是用户真想发两条。
    const textSendingRef = useRef(false);
    const handleSendMessage = async (content: string, type: MessageType = 'text', metadata?: any) => {
        if (!activeGroup) return;
        if (type === 'text' && !content.trim()) return;
        if (type === 'text') {
            if (textSendingRef.current) return;
            textSendingRef.current = true;
        }
        // 发消息隐含「回到当前聊天」（同私聊）
        if (historyWindow.isOpen()) closeHistoryWindow();
        const finishSend = autoReply.beginSend(activeGroup.id);
        let sent = false;
        // 和私聊一样进函数就清空输入框：写库要等一会儿，清晚了连点两下会存成两条。
        // 表情、图片也走这里，它们不动输入框里还没发的字。
        const draftKey = draftKeyOf(activeGroup.id);
        const clearsInput = type === 'text';
        if (clearsInput) {
            setInput(current => current === content ? '' : current);
            if (localStorage.getItem(draftKey) === content) localStorage.removeItem(draftKey);
        }
        const sentReplyTarget = replyTarget;
        try {
            // 借用户"发送"手势解锁音频上下文（移动端自动播放策略），稍后 AI 回复时提示音才响得了
            unlockWhiteboxAudio();
        
            const newMessage: any = {
                charId: 'user',
                groupId: activeGroup.id,
                role: 'user' as const,
                type,
                content,
                metadata
            };

            // 引用回复：落快照（对齐私聊 Chat.tsx 的做法），发完清空。
            // 图片 / 表情走占位符，不把 blobref 令牌原样存进快照。
            if (replyTarget) {
                newMessage.replyTo = {
                    id: replyTarget.id,
                    content: buildReplySnapshotContent(replyTarget),
                    name: replyTarget.role === 'user' ? '我' : nameOf(replyTarget.charId),
                };
                setReplyTarget(null);
            }

            try {
                await DB.saveMessage(newMessage);
            } catch (error) {
                // 没存进去：把字和引用还回去，不能让用户打的字凭空消失。
                if (sentReplyTarget) setReplyTarget(current => current ?? sentReplyTarget);
                if (!clearsInput) throw error;
                console.warn('[GroupChat] 发送写库失败', error); // 下面已弹「发送失败」，不再用 console.error 点亮报错胶囊
                setInput(current => current || content);
                if (!localStorage.getItem(draftKey)) localStorage.setItem(draftKey, content);
                addToast('发送失败，请重试', 'error');
                return;
            }
            sent = true;
            setGroupRoundFailure(activeGroup.id, null);
            await refreshMessages(activeGroup.id);
            markGroupMembersDirty(activeGroup.members);

            // Close panels
            if (type !== 'text' && !inputPreferences.autoReply) {
                setShowPanel('none');
            }
        } finally {
            if (type === 'text') textSendingRef.current = false;
            finishSend(sent && ['text', 'image', 'emoji'].includes(type));
        }
    };

    const handleImageFile = async (file: File, original = false) => {
        const finishImage = autoReply.beginSend(activeGroup?.id || null);
        try {
            const base64 = original ? (await putImageBlobDeduped(file)).token : await processImage(file, { maxWidth: 600, quality: 0.7, forceJpeg: true });
            // 群聊图消息存令牌，二进制单独躺在 blob_assets 里（省掉 base64 那 ~33% 的膨胀）。
            // 同一张图之前存过就复用它的令牌；转不动时原样还回这条 data URL，图不会丢。
            const content = await migrateDataUrlToRef(base64);
            await handleSendMessage(content, 'image');
            // 不 await 弹窗：等用户点掉期间不该一直挂着发送暂停。
            if (await claimLargeImageRoundNotice([...messages, { role: 'user', type: 'image', content }])) void requestConfirm(LARGE_IMAGE_ROUND_NOTICE);
        } catch (err) {
            addToast(imageFailure('群聊图片', err, file), 'error');
        } finally {
            // 实际发送由 handleSendMessage 标记；这里仅覆盖图片处理期间的等待。
            finishImage(false);
        }
    };

    // --- Logic: 红包 2.0 ---

    // 发言人名字：角色 → 本群群友（含已删除的）→「成员」
    const nameOf = useCallback(
        (id: string) => (id === 'user' ? userProfile.name : groupSenderName(activeGroup, characters, id)),
        [activeGroup, characters, userProfile.name],
    );

    const handleSendPacket = () => {
        if (!activeGroup) return;
        const total = parseFloat(transferAmount);
        if (!Number.isFinite(total) || total <= 0) { addToast('请输入有效金额', 'error'); return; }
        let meta: GroupPacketMeta;
        if (packetTab === 'lucky') {
            const shares = parseInt(packetShares, 10);
            if (!Number.isFinite(shares) || shares < 1) { addToast('份数至少 1 份', 'error'); return; }
            if (total / shares < 0.01) { addToast('每份至少 0.01，份数过多', 'error'); return; }
            meta = makePacketMeta({ packetType: 'lucky', totalAmount: total, shares, note: packetNote, now: Date.now() });
        } else {
            if (!packetTargetId) { addToast('请选择一位成员作为专属红包对象', 'error'); return; }
            meta = makePacketMeta({ packetType: 'direct', totalAmount: total, targetId: packetTargetId, note: packetNote, now: Date.now() });
        }
        handleSendMessage('[红包]', 'transfer', meta);
        setModalType('none');
        setTransferAmount('');
        setPacketNote('');
    };

    const openPacketDetail = useCallback((msg: Message) => {
        setSelectedPacketId(msg.id);
        setModalType('packet-detail');
    }, []);

    const handleGroupReply = useCallback((target: Message) => { setReplyTarget(target); trackEvent('引用回复一条群消息'); }, []);

    // 群红包、小游戏复盘卡经 MessageItem 的插槽画，其余类型走 MessageItem 自己的分支
    const renderGroupBody = useCallback((msg: Message, ctx: { selectionMode: boolean }) => (
        renderGroupMessageBody(msg, { ...ctx, nameOf, onOpenPacket: openPacketDetail })
    ), [nameOf, openPacketDetail]);

    // 用户抢/收/退：updater 内重跑状态机（以库内最新 claims 判重，防与 AI 派发并发双写）
    const handleUserPacketAction = async (msg: Message, action: 'claim' | 'return') => {
        if (!activeGroup) return;
        const now = Date.now();
        let outcome = { ok: false, reason: 'not_pending' } as ClaimResult;
        try {
            await DB.updateMessageMetadata(msg.id, prev => {
                outcome = claimPacket(prev as GroupPacketMeta, 'user', now, action);
                return outcome.ok ? outcome.meta : prev;
            });
        } catch { /* 消息被删——按失败处理 */ }
        if (!outcome.ok) {
            const reasonText: Record<string, string> = {
                expired: '红包已过期',
                already_claimed: '你已领取过该红包',
                sold_out: '红包已被领完',
                not_target: '该红包并非发给你',
                not_pending: '红包已被处理',
            };
            addToast(reasonText[outcome.reason] || '操作失败', 'info');
        } else {
            const senderName = msg.role === 'user' ? userProfile.name : nameOf(msg.charId);
            const receipt: PacketReceiptMeta = {
                packetReceipt: outcome.action,
                ref: msg.id,
                amount: outcome.action === 'claimed' ? outcome.amount : undefined,
                claimantName: userProfile.name,
                senderName,
            };
            await DB.saveMessage({
                charId: 'user',
                groupId: activeGroup.id,
                role: 'user',
                type: 'transfer',
                content: outcome.action === 'claimed' ? '[领取红包]' : '[退回红包]',
                metadata: receipt,
            });
            addToast(outcome.action === 'claimed' ? `你抢到了 ¥${outcome.amount}` : '已退回红包', 'success');
            trackEvent('领取或退回群红包', { action });
        }
        await refreshMessages(activeGroup.id);
        markGroupMembersDirty(activeGroup.members);
    };

    // --- Logic: 气泡体系 ---
    // 保留完整 ChatTheme：群聊不再只摘基础色值，气泡工坊 customCss 也一起复用。
    const userBubbleTheme = useMemo<ChatTheme>(() => (
        activeGroup?.userBubbleThemeId
            ? resolveChatTheme(activeGroup.userBubbleThemeId, customThemes, PRESET_THEMES)
            : PRESET_THEME_GROUP
    ), [activeGroup?.userBubbleThemeId, customThemes]);

    const memberBubbleThemes = useMemo(() => {
        const map = new Map<string, ChatTheme>();
        if (activeGroup?.memberBubbleIndependent) {
            for (const mid of activeGroup.members) {
                const c = characters.find(ch => ch.id === mid);
                map.set(mid, resolveChatTheme(c?.bubbleStyle, customThemes, PRESET_THEMES));
            }
        }
        return map;
    }, [activeGroup?.memberBubbleIndependent, activeGroup?.members, characters, customThemes]);

    // 心象卡片按该成员私聊里的心象外观画。设置、翻译依赖私聊的弹窗与状态，群里不传，卡片菜单就不出现这两项。
    const memberPsycheOptions = useMemo(() => {
        const map = new Map<string, ReturnType<typeof resolvePsycheAppearance>>();
        for (const mid of activeGroup?.members || []) {
            map.set(mid, resolvePsycheAppearance(osTheme, characters.find(ch => ch.id === mid)));
        }
        return map;
    }, [activeGroup?.members, characters, osTheme.chatPsyche]);

    // 群友头像：上传过的图（令牌交给 MessageItem 里的 TokenImg 解析），否则首字头像；含已删除的，旧消息照常显示
    const npcAvatarSrcs = useMemo(
        () => new Map((activeGroup?.npcs || []).map(npc => [npc.id, groupNpcAvatarValue(npc)])),
        [activeGroup?.npcs],
    );

    const memberThemeScopeClasses = useMemo(() => {
        const map = new Map<string, string>();
        activeGroup?.members.forEach((mid, index) => map.set(mid, `sully-group-member-theme-${index}`));
        return map;
    }, [activeGroup?.members]);

    // 译文按发言成员自己私聊里的显示方式（点击切换 / 同时展开 / 外挂字幕）和字幕样式画；
    // 群开了「译文」且成员私聊开着双语才显示切换，同私聊关掉翻译后只显示原文。
    const memberTranslationDisplay = useMemo(() => {
        const map = new Map<string, { expanded: boolean; style: ChatTranslationStyle; subtitle: ChatSubtitleSettings }>();
        for (const mid of activeGroup?.members || []) {
            if (!groupTranslationConfig(activeGroup, mid)) continue;
            map.set(mid, { expanded: readChatTranslationExpanded(mid), style: readChatTranslationStyle(mid), subtitle: readSubtitleSettings(mid) });
        }
        return map;
    }, [activeGroup, view]);
    const subtitleScopes = useMemo(() => {
        const scoped: Record<string, ChatSubtitleSettings> = {};
        for (const [mid, display] of memberTranslationDisplay) if (display.expanded && display.style === 'subtitle') scoped[mid] = display.subtitle;
        return scoped;
    }, [memberTranslationDisplay]);
    const [showingTargetIds, setShowingTargetIds] = useState<Set<number>>(new Set());
    useEffect(() => { setShowingTargetIds(new Set()); }, [activeGroup?.id]);
    const handleTranslateToggle = useCallback((msgId: number) => {
        setShowingTargetIds(prev => {
            const next = new Set(prev);
            if (next.has(msgId)) next.delete(msgId); else next.add(msgId);
            return next;
        });
    }, []);

    const groupVoice = useGroupVoice({ group: view === 'chat' ? activeGroup : null, messages, characters, apiConfig, isTyping, addToast });
    // TTS 没配齐的成员不给播放回调：空语音条点了展开文字，不留一个点了只弹「未配置」的按钮。
    const voiceReadyMembers = useMemo(() => new Set(characters.filter(c => canSynthesizeSpeech(c, apiConfig)).map(c => c.id)), [characters, apiConfig]);

    const groupBubbleCustomCss = useMemo(() => {
        const chunks: string[] = [];
        if (userBubbleTheme.customCss) {
            chunks.push(scopeBubbleThemeCss(userBubbleTheme.customCss, '.sully-group-user-theme'));
        }
        memberBubbleThemes.forEach((theme, mid) => {
            const scopeClass = memberThemeScopeClasses.get(mid);
            if (theme.customCss && scopeClass) {
                chunks.push(scopeBubbleThemeCss(theme.customCss, `.${scopeClass}`));
            }
        });
        return chunks.filter(Boolean).join('\n');
    }, [userBubbleTheme.customCss, memberBubbleThemes, memberThemeScopeClasses]);

    const animatedDecorations = useMemo(() => hasDecorationMotion(
        osTheme.chatChromeCustomCss, activeGroup?.chromeCustomCss, groupBubbleCustomCss,
    ), [osTheme.chatChromeCustomCss, activeGroup?.chromeCustomCss, groupBubbleCustomCss]);
    useChatDecorationViewport(scrollRef, activeGroup?.id, view === 'chat' && animatedDecorations);
    useLayoutEffect(() => {
        if (!scrollRef.current) { lastMsgIdRef.current = null; return; }
        if (selectionMode) return;
        const currentLastId = messages.length > 0 ? messages[messages.length - 1].id : null;
        if (currentLastId !== lastMsgIdRef.current) {
            // 翻旧消息时不被新消息拉走
            pendingMediaAutoScrollIdRef.current = browsingHistory ? null : currentLastId;
            if (!browsingHistory) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
            lastMsgIdRef.current = currentLastId;
        }
    }, [messages, activeGroup?.id, selectionMode, view, browsingHistory]);
    // 「成员正在输入」提示出现时露出它
    useLayoutEffect(() => {
        if (isTyping && scrollRef.current && !selectionMode && !browsingHistory) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }, [isTyping]);
    useLayoutEffect(() => {
        if (roundFailure && scrollRef.current && !selectionMode) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }, [roundFailure]);
    // 预览变化时贴底，和私聊流式预览一样跟着长。
    useLayoutEffect(() => {
        if (streamPreview && scrollRef.current && !selectionMode && !browsingHistory) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }, [streamPreview, selectionMode]);
    useChatViewportAnchor(scrollRef, activeGroup?.id, view === 'chat' && !selectionMode && !browsingHistory);

    // 表情面板按分类过滤（对齐私聊 ChatInputArea 的行为）
    const filteredEmojis = useMemo(() => emojis.filter(e => {
        if (activeEmojiCategory === 'default') return !e.categoryId || e.categoryId === 'default';
        return e.categoryId === activeEmojiCategory;
    }), [emojis, activeEmojiCategory]);

    const loadTopicBoxStats = async (group: GroupProfile) => {
        try {
            const allMsgs = await DB.getGroupMessages(group.id);
            setTopicPendingCount(groupTopicPendingCount(allMsgs, group.archivedThroughMessageId || 0));
        } catch {
            setTopicPendingCount(0);
        }
    };

    const openGroupSettings = () => {
        setSettingsInputPreferences(loadChatInputPreferences());
        setTempGroupName(activeGroup?.name || '');
        setTempPrivateContextCap(activeGroup?.privateContextCap ?? 80);
        setTempMemberTimelineCap(activeGroup?.memberTimelineCap ?? DEFAULT_MEMBER_TIMELINE_CAP);
        setTempReplyMode(activeGroup?.replyMode ?? 'director');
        setTempMemberBubbleIndependent(activeGroup?.memberBubbleIndependent ?? false);
        setTempPsycheEnabled(activeGroup?.psycheEnabled === true);
        setTempTranslationEnabled(activeGroup?.translationEnabled === true);
        setTempVoiceEnabled(activeGroup?.voiceEnabled === true);
        setTempUserBubbleThemeId(activeGroup?.userBubbleThemeId ?? '');
        setTempNpcs(activeGroup?.npcs ?? []);
        if (activeGroup) void loadTopicBoxStats(activeGroup);
        setModalType('settings');
        setShowPanel('none');
        trackEvent('打开群设置面板');
    };

    // ChatInputArea 的面板动作。表情包管理（导入、改名、删除、分类）都打开私聊同一个表情库；
    // 私聊长按单个表情、分类弹出的小菜单在 ChatModals 里，群聊直接进表情库，在那里做同样的操作。
    const [recordManagerOpen, setRecordManagerOpen] = useState(false);
    const handlePanelAction = (type: string, payload?: any) => {
        switch (type) {
            case 'export-chat': setShowPanel('none'); setRecordManagerOpen(true); break;
            case 'send-emoji':
                handleSendMessage(payload.url, 'emoji', {stickerName:payload.name});
                break;
            case 'select-category':
                setActiveEmojiCategory(payload);
                break;
            case 'emoji-import':
                setStickerManager({ startImport: activeEmojiCategory });
                break;
            case 'emoji-options':
            case 'category-options':
            case 'add-category':
            case 'delete-emoji-req':
                setStickerManager({});
                break;
            default:
                break;
        }
    };

    // --- Logic: Group AI Generation (Director / Round-Robin) ---

    // 两种模式共用：稳定段的系统头（群名/共享场景/话题盒）+ 尾段要用的群时间流逝。
    // 共享场景块（用户档案 + 共有世界书 + 共有 worldview）——每个角色都"看见"的
    // 舞台只描述一次，避免按成员数 N 倍复制；角色的人设/印象/记忆仍保持完整。
    // clockMembers：群历史时间戳按谁的钟标（导演模式 = 全体成员，轮询模式 = 当前发言的成员）。
    // npcRoster：轮询模式给成员看的群友名单；导演模式另有带 ID 的群友块，这里传空。
    const buildGroupSystemHeader = (currentMsgs: Message[], groupMembers: CharacterProfile[], clockMembers: CharacterProfile[] = groupMembers, npcRoster = '') => {
        const liveMsgs = currentMsgs.filter(m => m.id > (activeGroup?.archivedThroughMessageId || 0));
        const sharedScene = ContextBuilder.buildGroupSharedScene(groupMembers.map(member => ({ ...member, mountedWorldbooks: [] })), userProfile, liveMsgs, 'group.groupChat');
        const historyClock = resolveGroupHistoryClock(clockMembers, userProfile.name);
        const header = buildGroupStableHeader(
            activeGroup?.name ?? '',
            sharedScene.text,
            activeGroup ? buildGroupTopicContext(activeGroup) : '',
            historyClock.note,
            npcRoster,
        );
        // 成员都关了聊天时间感知时，群里隔了多久也不说
        const lastMsg = currentMsgs[currentMsgs.length - 1];
        const groupGap = historyClock.hideTimestamps ? '' : describeGroupChatGap(lastMsg?.timestamp, Date.now());
        return { header, sharedScene, historyClock, groupGap };
    };

    // 两种模式共用：单个成员的角色档案，拆成稳定块（进 system 前缀）和易变块（进尾段）。
    // analysisMsgs：语境分析看的群记录，轮询模式传本轮开始时那份，同一轮的成员都对着用户那一轮分析。
    const buildMemberBlock = async (member: CharacterProfile,
        currentMsgs: Message[],
        sharedScene: ReturnType<typeof ContextBuilder.buildGroupSharedScene>,
        analysisMsgs: Message[],
    ): Promise<{ stable: string; volatile: string }> => {
        const timelineCap = activeGroup?.memberTimelineCap ?? DEFAULT_MEMBER_TIMELINE_CAP;
        const archivedThrough = activeGroup?.archivedThroughMessageId || 0;
        const liveGroupMsgs = currentMsgs.filter(m => m.id > archivedThrough);
        const nameOf = (charId: string) => groupSenderName(activeGroup, characters, charId, '未知成员');
        // 记忆宫殿检索源用当前群线程（滤掉媒体消息，base64 不能进 embedding query）：
        // 角色应召回与"群里正聊的话题"相关的记忆，而不是私聊近况
        const { member: recalled, trace } = await recallForGroupMember({
            member,
            queryMessages: liveGroupMsgs.slice(-30).filter(m => !m.type || m.type === 'text'),
            analysisMessages: analysisMsgs.filter(m => m.id > archivedThrough).slice(-30),
            userName: userProfile.name,
            nameOf,
        });
        const stable = await buildGroupMemberStableBlock(recalled, userProfile, sharedScene, liveGroupMsgs);

        // includeProcessed=true：私聊被记忆宫殿归档（高水位以下）后仍然算"聊过"，
        // 否则全量归档过的角色会被误报成"从未私聊过"
        const lastPrivateAt = await readLastMessageAt(member.id, true);
        // 私聊+群聊合并时间线：私聊侧遵守角色的原文范围，再与本群独立窗口合并。
        const privateMsgs = await loadCharacterContextMessages(member);
        const volatile = await buildGroupMemberVolatileSection({
            member: recalled,
            userName: userProfile.name,
            trace,
            privateGap: describePrivateGap(lastPrivateAt, Date.now()),
            privateMsgs,
            liveGroupMsgs,
            timelineCap,
            resolveSpeaker: (m) => m.charId === member.id ? '我' : nameOf(m.charId),
            stickerName: url => stickerNameFromUrl(emojis, url),
        });
        return { stable, volatile };
    };

    // 重新生成说明里旧稿的说话人
    const speakerNameOf = (m: Message) => m.role === 'user' ? userProfile.name : nameOf(m.charId);

    // [[QUOTE: 片段]] 解析：从新到旧找 content 包含片段的文本消息，
    // 找不到返回 undefined（dispatch 会静默剥除标记，不丢正文）
    const resolveQuote = (snippet: string) => {
        if (!snippet) return undefined;
        const msgs = messagesRef.current;
        for (let i = msgs.length - 1; i >= 0; i--) {
            const m = msgs[i];
            // 用户可能已经切到别的群，这时 messagesRef 里是别的群的消息
            if (m.groupId !== activeGroup?.id || (m.type && m.type !== 'text')) continue;
            const c = typeof m.content === 'string' ? m.content : '';
            if (c && (c.includes(snippet) || snippet.includes(c))) {
                return {
                    id: m.id,
                    content: c,
                    name: m.role === 'user' ? userProfile.name : nameOf(m.charId),
                };
            }
        }
        return undefined;
    };

    /** 群公共话题盒：每群只调用一次总结 API，不再按开启记忆宫殿的成员分别复制。 */
    const createNextGroupTopicBox = async (force: boolean = false): Promise<boolean> => {
        // 话题盒总结是辅助任务：走记忆副 API，没配时回退全局主 API（与私聊的记忆整理同一个解析函数）
        const summaryApi = resolveAuxiliaryApi(memoryPalaceConfig?.lightLLM, apiConfig);
        if (!activeGroup) return false;
        const groupId = activeGroup.id;
        const key = topicArchiveKey(groupId);
        if (getGenerationState(key).status === 'running') return false;
        const toast = roundToastFor(activeGroup);
        const viewing = () => viewingGroupId === groupId;
        const runnable = isRunnableLlmApi(summaryApi);
        if (!runnable && !force) return false;
        // 一轮回复可能跑了几分钟，归档进度以库里最新的群资料为准
        const groupForArchive = (await DB.getGroups()).find(g => g.id === groupId);
        if (!groupForArchive) return false;
        const allMsgs = await DB.getGroupMessages(groupId);
        const batchPlan = planGroupTopicBatch(allMsgs, groupForArchive.archivedThroughMessageId || 0, force);
        if (viewing()) setTopicPendingCount(groupTopicPendingCount(allMsgs, groupForArchive.archivedThroughMessageId || 0));
        if (!batchPlan) {
            if (force) toast(`最近 ${GROUP_TOPIC_HOT_ZONE} 条会保留原文；热区以前暂无可整理记录`, 'info');
            return false;
        }
        const box = await runGeneration(key, `正在将 ${batchPlan.messages.length} 条旧群聊整理为公共话题盒`, async gen => {
            if (!runnable) throw new Error('尚未配置 API。请在「设置」中填写 API 地址和模型。');
            const prompt = buildGroupTopicPrompt(groupForArchive, batchPlan.messages, charactersRef.current, userProfile.name);
            const data = await safeFetchJson(`${summaryApi.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${summaryApi.apiKey || 'sk-none'}` },
                body: JSON.stringify(withReasoningEffort({ model: summaryApi.model, messages: [{ role: 'user', content: prompt }], temperature: 0.3, max_tokens: MIN_FIXED_OUTPUT_TOKENS }, summaryApi)),
                signal: gen.signal,
                __sullyFixedOutputLimit: true,
            }, 0, 0, { appId: 'groupchat', appName: '群聊', purpose: '群话题归档总结' });
            const parsed = parseGroupTopicBox(readAssistantMessage(data.choices?.[0]?.message).content);
            // 被截断导致的解析失败直接说原因，重试没用
            if (!parsed) throw new Error(isTruncatedCompletionAtOutputLimit(data) ? outputLimitIncompleteMessage(true) : '模型返回的内容格式有误。请重新整理。');
            gen.commit();

            const box = makeGroupTopicBox(groupForArchive, batchPlan.messages, parsed.title, parsed.summary);
            // 整理要等很久，期间改过的盒子和群设置照留，只加上这一个；群已解散就不写、也不发卡片
            const updated = await updateGroup(groupId, latest => ({
                topicBoxes: [...(latest.topicBoxes || []), box],
                archivedThroughMessageId: Math.max(latest.archivedThroughMessageId || 0, box.sourceEndMessageId),
            }));
            if (!updated) return undefined;
            patchActiveGroup(groupId, { topicBoxes: updated.topicBoxes, archivedThroughMessageId: updated.archivedThroughMessageId });

            // 成盒时给所有当前成员一张私聊卡。正文可被私聊上下文/归档正常解析；
            // metadata 保留引用，后续编辑/删除公共盒时同步这些卡片。
            await Promise.all(groupForArchive.members.map(memberId => DB.saveMessage({
                charId: memberId,
                role: 'system',
                type: 'group_topic_card',
                content: `[群聊公共话题盒：${groupForArchive.name}｜${box.title}]\n${groupTopicSummaryText(box)}`,
                metadata: { groupTopicBox: { ...box, groupName: groupForArchive.name } },
            })));
            // 话题盒卡片是直接写进成员私聊历史的，也就是 fire_pack 转写的直接来源
            markGroupMembersDirty(groupForArchive.members);
            return box;
        });
        // 自动整理失败不打扰，只留日志；手动的在群设置原处显示
        if (!force) dismissGeneration(key);
        if (!box) return false;
        if (viewing()) setTopicPendingCount(groupTopicPendingCount(allMsgs, box.sourceEndMessageId));
        toast(`「${box.title}」已成盒，并送达 ${groupForArchive.members.length} 位成员私聊`, 'success');
        return true;
    };

    const runGroupTopicArchive = () => {
        if ((activeGroup?.topicArchiveMode || 'auto') !== 'auto') return;
        void createNextGroupTopicBox(false);
    };

    const saveTopicBoxEdit = async (boxId: string) => {
        if (!activeGroup || !topicTitleDraft.trim() || !topicSummaryDraft.trim()) return;
        const now = Date.now();
        const draft = { title: topicTitleDraft.trim(), summary: topicSummaryDraft.trim(), updatedAt: now };
        // 以库里最新的盒子为准，后台刚成的盒不会被这一页的旧列表盖掉
        const updated = await updateGroup(activeGroup.id, latest => ({
            topicBoxes: (latest.topicBoxes || []).map(box => box.id === boxId ? { ...box, ...draft } : box),
        }));
        if (updated) patchActiveGroup(updated.id, { topicBoxes: updated.topicBoxes });
        const edited = updated?.topicBoxes?.find(box => box.id === boxId);
        if (!edited) {
            setEditingTopicBoxId(null);
            addToast('该话题盒已不存在', 'error');
            return;
        }
        const deliveredIds = edited.deliveredMemberIds || activeGroup.members;
        await Promise.all(deliveredIds.map(async memberId => {
            const msgs = await DB.getMessagesByCharId(memberId, true);
            const cards = msgs.filter(m => m.type === 'group_topic_card' && m.metadata?.groupTopicBox?.id === boxId);
            await Promise.all(cards.map(async card => {
                await DB.updateMessage(card.id, `[群聊公共话题盒：${activeGroup.name}｜${edited.title}]\n${groupTopicSummaryText(edited)}`);
                await DB.updateMessageMetadata(card.id, prev => ({ ...(prev || {}), groupTopicBox: { ...edited, groupName: activeGroup.name } }));
            }));
        }));
        setEditingTopicBoxId(null);
        addToast('话题盒已更新，成员私聊卡片同步完成', 'success');
    };

    const deleteTopicBox = async (boxId: string) => {
        if (!activeGroup) return;
        if (!(await requestConfirm({
            title: '删除此公共话题盒？',
            message: '成员私聊中同步的话题盒卡片也会一并移除。',
            confirmText: '删除',
        }))) return;
        const updated = await updateGroup(activeGroup.id, latest => ({ topicBoxes: (latest.topicBoxes || []).filter(box => box.id !== boxId) }));
        if (updated) patchActiveGroup(updated.id, { topicBoxes: updated.topicBoxes });
        const deliveredIds = (activeGroup.topicBoxes || []).find(box => box.id === boxId)?.deliveredMemberIds || activeGroup.members;
        await Promise.all(deliveredIds.map(async memberId => {
            const msgs = await DB.getMessagesByCharId(memberId, true);
            const ids = msgs.filter(m => m.type === 'group_topic_card' && m.metadata?.groupTopicBox?.id === boxId).map(m => m.id);
            if (ids.length) await DB.deleteMessages(ids);
        }));
        addToast('话题盒和成员私聊卡片已删除', 'success');
    };

    /**
     * 一次请求的流式预览。网络增量只记下最新全文，按 STREAM_PREVIEW_INTERVAL_MS 合并成一次重算、一次界面更新
     * （docs/performance.md）；点停止时立刻撤掉定时器并清屏。流中途失败或被取消，预览直接丢弃、不落库，和私聊一样。
     */
    const startStreamPreview = (
        groupId: string,
        signal: AbortSignal,
        compute: (text: string, reasoning: string) => Pick<GroupStreamPreview, 'bubbles' | 'thinking'>,
        wantReasoning: boolean,
    ) => {
        let text = '';
        let reasoning = '';
        let shown = false;
        const pump = createCoalescedRunner(() => {
            if (signal.aborted) return;
            const next = compute(text, reasoning);
            if (next.bubbles.length || next.thinking) shown = true;
            setGroupStreamPreview(groupId, prev => samePreviewContent(prev, next) ? prev : next);
        }, STREAM_PREVIEW_INTERVAL_MS);
        const clear = () => { pump.stop(); setGroupStreamPreview(groupId, null); };
        signal.addEventListener('abort', clear, { once: true });
        const hooks: StreamHooks = {
            onDelta: (_delta, fullText) => { text = fullText; pump.schedule(); },
            ...(wantReasoning ? { onReasoningDelta: (_delta: string, fullReasoning: string) => { reasoning = fullReasoning; pump.schedule(); } } : {}),
        };
        return {
            hooks,
            /** 整包收完：同步补算最后一次，返回预览有没有上过屏。 */
            finish: () => { pump.flush(); pump.stop(); signal.removeEventListener('abort', clear); return shown; },
            /** 请求失败：丢弃预览。 */
            discard: () => { signal.removeEventListener('abort', clear); clear(); },
        };
    };

    // 一轮的提示条：用户这会儿不在这个群里（切到别的群、回到列表或关掉了群聊）时带上群名，免得以为说的是眼前这个群。
    const roundToastFor = (group: GroupProfile) => (text: string, type?: Parameters<typeof addToast>[1]) =>
        addToast(viewingGroupId === group.id ? text : `「${group.name}」${text}`, type);

    /** 一轮没成：原因写在这个群的消息流末尾，不弹提示条。停止、未同意发送内容不算失败。 */
    const failRound = (group: GroupProfile, error: unknown, reroll: boolean) => {
        if (!readFailureAdvice(error)) logShownInPlace('[GroupChat] 这一轮没有完成', error);
        const failure = describeGenerationError(error);
        if (failure) setGroupRoundFailure(group.id, { failure, reroll });
    };

    /** 重新生成的收尾：整轮发完才删旧回复；停止、失败时撤掉这一轮已落下的半截。普通的一轮什么都不做，已发出的照留。 */
    const settleReroll = async (group: GroupProfile, landing: GroupRoundLanding, rerollOriginals?: Message[]) => {
        if (!rerollOriginals?.length) return;
        const oldIds = rerollOriginals.map(m => m.id);
        try {
            groupVoice.discardVoice(await settleGroupReroll(oldIds, landing) ? oldIds : landing.complete ? [] : landing.groupIds);
        } catch (error) {
            console.error('[GroupChat] 重新生成收尾失败，新旧回复可能都还在', { groupId: group.id, error });
            roundToastFor(group)('旧回复未能清理，新旧内容可能同时保留', 'error');
        }
        await notifyGroupMessagesSaved(group.id);
    };

    // 两种模式都返回这一轮的结局：failed 是失败的原因，没失败就没有这一项；没真正开始的返回 null，不计入统计。
    const triggerDirector = async (currentMsgs: Message[], abort: AbortController, rerollOriginals?: Message[]): Promise<{ failed?: unknown } | null> => {

        if (!activeGroup) return null;
        let failed: unknown;
        const setMcpStatus = (text: string) => setGroupMcpStatus(activeGroup.id, text);
        const roundToast = roundToastFor(activeGroup);
        // 整场统筹不传角色（docs/character-api.md），但和私聊一样先解析全局主 API：绑定预设时取预设最新值
        const mainApi = resolveGlobalMainApi(apiConfig);
        // 本地免密模型的密钥可以留空，所以只看地址和模型填没填（与轮流模式一致）
        if (!isRunnableLlmApi(mainApi)) {
            failRound(activeGroup, new Error('尚未配置 API。请在「设置」中填写 API 地址和模型。'), !!rerollOriginals?.length);
            return null;
        }

        const landing = newGroupRoundLanding();
        try {
            // 1. Prepare Group Context
            const groupMembers = characters.filter(c => activeGroup.members.includes(c.id));
            const { header, sharedScene, historyClock, groupGap } = buildGroupSystemHeader(currentMsgs, groupMembers);

            let context = header;

            // 2. Inject Member Context (Strict Isolation via ContextBuilder)
            // 稳定块进 system 前缀，每轮变的（时间、召回、私聊近况）按成员收进尾段
            const memberSections: string[] = [];
            for (const member of groupMembers) {
                const block = await buildMemberBlock(member, currentMsgs, sharedScene, currentMsgs);
                context += block.stable;
                memberSections.push(block.volatile);
            }
            // 群友跟成员在同一次请求里一起安排，不额外发请求（docs/group-chat.md「群友 NPC」）
            const npcs = activeGroupNpcs(activeGroup);
            context += buildDirectorNpcBlock(npcs);

            // 3. Group History + 导演任务指令（模板原文照搬进 utils/groupChat/prompts.ts）
            const liveHistoryMsgs = currentMsgs.filter(m => m.id > (activeGroup.archivedThroughMessageId || 0));
            const historyWindow = liveHistoryMsgs.slice(-contextLimit);
            const preparedHistory = await materializeVisionDescriptions(historyWindow, apiConfig.visionApi, {
                appId: 'groupchat',
                appName: '群聊',
                purpose: '识图',
            }, false, abort.signal);
            const history = buildGroupHistoryBlock(
                preparedHistory,
                characters,
                emojis,
                userProfile.name,
                3,
                { useVisionDescriptions: apiConfig.visionApi?.enabled === true, timeZone: historyClock.timeZone, hideTimestamps: historyClock.hideTimestamps, npcs: activeGroup.npcs },
            );
            const emojiContextStr = buildEmojiContextStr(emojis, categories, activeGroup.members);
            // HTML 模块模式：群开关开启时追加提示词。导演模式输出的是 JSON 数组，
            // 额外强调 [html] 块写在角色 content 字符串内部且 HTML 属性用单引号，避免破坏外层 JSON
            const htmlPromptExt = activeGroup.htmlModeEnabled
                ? `\n\n【群聊 HTML 适配】[html]...[/html] 块要写在某个角色自己的 content 字符串内部；HTML 属性一律用单引号（如 <div style='...'>），避免双引号破坏外层 JSON。\n${buildHtmlPrompt(activeGroup.htmlModeCustomPrompt)}`
                : '';
            // 心象：开了心象的成员在 JSON 里多写一个 psyche 字段（docs/group-chat.md「心象」）。
            const psycheMembers = groupMembers.filter(member => isGroupPsycheActive(activeGroup, member));
            const psycheIds = new Set(psycheMembers.map(member => member.id));
            const psychePrompt = buildDirectorPsychePrompt(
                psycheMembers.map(member => ({ name: member.name, settings: getThinkingChainSettings(member, userProfile) })),
                userProfile.name?.trim() || '用户',
            );
            // 译文与语音条：按成员点名谁双语、谁能发语音，标签写进各自 content（docs/group-chat.md「译文」「语音条」）。
            const translationMembers = groupMembers.filter(member => groupTranslationConfig(activeGroup, member.id));
            const voiceMembers = groupMembers.filter(member => isGroupVoiceActive(activeGroup, member));
            const outputFormatPrompt = buildDirectorOutputFormatPrompt(groupMembers.flatMap(member => {
                const translation = groupTranslationConfig(activeGroup, member.id);
                const voice = isGroupVoiceActive(activeGroup, member);
                return translation || voice ? [{
                    name: member.name,
                    ...(translation ? { translation: { sourceLang: translation.sourceLang, targetLang: translation.targetLang } } : {}),
                    ...(voice ? { voiceLang: member.chatVoiceLang || '' } : {}),
                }] : [];
            }), voiceMembers.length ? voiceActingGuide() : '');
            // 自定义 App 供角色使用：清单进稳定段，状态进尾段（docs/group-chat.md「应用快捷方式」）
            const appPrompt = await loadCustomAppChatPrompt({ scene: 'group.groupChat', groupId: activeGroup.id });
            const prompt = `${context}\n\n${buildDirectorInstruction({ ...history, text: '（见下方独立消息历史）' }, emojiContextStr)}${htmlPromptExt}${psychePrompt ? `\n\n${psychePrompt}` : ''}${outputFormatPrompt ? `\n\n${outputFormatPrompt}` : ''}${buildGroupShortcutPrompt(appPrompt.shortcuts, 'director')}\n`;

            // 流式跟主 API 的流式开关走，和私聊同一判断。显式写 stream:true，透明流式升级层就不再改写、把整包拼回去。
            const directorStream = !!(mainApi.stream ?? apiConfig.stream ?? false);
            const preview = directorStream
                ? startStreamPreview(activeGroup.id, abort.signal, text => ({ bubbles: directorPreviewBubbles(text, [...activeGroup.members, ...npcs.map(npc => npc.id)]) }), false)
                : null;
            let data: any;
            try {
                data = await completeGroupChatWithMcp({
                    url: `${mainApi.baseUrl.replace(/\/+$/, '')}/chat/completions`,
                    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${mainApi.apiKey || 'sk-none'}` },
                    body: {
                        ...buildGroupLlmParams(mainApi, 'director', { toolModeActive: buildMcpOpenAITools(activeGroup.id).tools.length > 0 }),
                        ...(directorStream ? { stream: true, stream_options: { include_usage: true } } : {}),
                        messages: assembleGroupRequestMessages({
                            members: groupMembers,
                            user: userProfile,
                            systemPrompt: prompt,
                            history,
                            volatileTail: buildGroupVolatileTail(groupGap, memberSections, appPrompt.status),
                            rerollPrompt: rerollOriginals?.length
                                ? buildGroupRerollPrompt(rerollOriginals, { mode: 'director', nameOf: speakerNameOf })
                                : undefined,
                            // 同私聊 BILINGUAL_TAIL_REMINDER：格式说明压在长提示词中间，模型容易漏标签。
                            finalReminders: translationMembers.length
                                ? [`[Reminder: ${translationMembers.map(member => `「${member.name}」`).join('、')}的 content 里每句话都用 <翻译><原文>...</原文><译文>...</译文></翻译> 包裹，一句一个，不能省略。]`]
                                : undefined,
                        }),
                    },
                    groupId: activeGroup.id,
                    userName: userProfile.name,
                    signal: abort.signal,
                    onStatus: setMcpStatus,
                    meta: { appId: 'groupchat', appName: '群聊', purpose: '群聊导演回复' },
                    streamHooks: preview?.hooks,
                });
            } catch (error) {
                preview?.discard();
                if ((error as any)?.name !== 'AbortError') psycheMembers.forEach(() => noteGroupPsycheTurn('director', 'failed', error));
                throw error;
            }
            const previewShown = preview?.finish() ?? false;

            // Token 统计：从导演响应里读 usage（兼容 OpenAI 兼容接口的标准字段）
            if (data.usage?.total_tokens) {
                setGroupTokenUsage(activeGroup.id, {
                    prompt: data.usage.prompt_tokens || 0,
                    completion: data.usage.completion_tokens || 0,
                    total: data.usage.total_tokens,
                    msgCount: currentMsgs.length,
                    pass: 'director',
                });
            }

            // 严格 JSON → 逐对象抢救 → 按当前群成员姓名恢复掉格式的正文。
            // 时明确提示用户，不再"正在输入…"消失后什么都不发生
            const rawContent = readAssistantMessage(data.choices?.[0]?.message).content;
            // 没开心象的成员写了 psyche 也不要：群开关和成员自己的心象开关都开着才显示。
            const actions = parseDirectorActions(rawContent, [...groupMembers, ...npcs])
                .map(action => action.psyche && !psycheIds.has(action.charId) ? { charId: action.charId, content: action.content } : action);
            for (const member of psycheMembers) {
                const own = actions.filter(action => action.charId === member.id);
                if (own.length) noteGroupPsycheTurn('director', own.some(action => action.psyche) ? 'withPsyche' : 'withoutPsyche');
            }
            for (const member of translationMembers) {
                const own = actions.filter(action => action.charId === member.id);
                if (own.length) noteGroupTranslationTurn('director', own.some(action => hasBilingualMarkup(action.content)));
            }
            for (const member of voiceMembers) {
                const own = actions.filter(action => action.charId === member.id);
                if (own.length) noteGroupVoiceTurn('director', own.some(action => hasVoiceMarkup(action.content)));
            }
            if (actions.length === 0) {
                console.warn('[GroupChat] Director 输出格式无法解析', { length: rawContent.length });
                const empty = !rawContent.trim() && !data.choices?.[0]?.message?.inline_thinking;
                // 被截断导致的解析失败直接说原因，「请重新生成」没用
                throw new Error(empty ? '模型未返回内容。请重试。' : isTruncatedCompletionAtOutputLimit(data) ? outputLimitIncompleteMessage() : '模型返回的内容格式有误。请重新生成。');
            }

            // 预览上过屏：交接期间先不画新落库的成员消息，一次落完再连同预览换掉。
            const baselineId = currentMsgs.length ? currentMsgs[currentMsgs.length - 1].id : 0;
            if (previewShown) setGroupStreamPreview(activeGroup.id, prev => prev ? { ...prev, handoverAfterId: baselineId } : prev);
            // Execute Actions（PRIVATE 侧信道/表情/气泡分段/打字延迟在 utils/groupChat/dispatch.ts）
            await dispatchMemberActions(actions, {
                groupId: activeGroup.id,
                memberIds: activeGroup.members,
                npcs,
                characters,
                emojis,
                categories,
                refresh: () => notifyGroupMessagesSaved(activeGroup.id),
                addToast: roundToast,
                signal: abort.signal,
                resolveQuote,
                userName: userProfile.name,
                htmlMode: !!activeGroup.htmlModeEnabled,
                instant: previewShown,
                // 一次请求生成多位的发言：被截断时标在整轮最后一条正文上
                outputLimitTruncated: isTruncatedCompletionAtOutputLimit(data),
                landing,
            });
            landing.complete = !abort.signal.aborted;

        } catch (e: any) {
            // 点了停止：「已停止生成」由 triggerGroupAI 统一提示
            if (!abort.signal.aborted) {
                failed = e;
                if (e?.name !== 'AbortError') failRound(activeGroup, e, !!rerollOriginals?.length);
            }
        } finally {
            setGroupStreamPreview(activeGroup.id, null);
            setMcpStatus('');
            await settleReroll(activeGroup, landing, rerollOriginals);
            // 中途报错 / 用户点停也照打：已经落库的那几条同样进了成员的私聊背景
            markGroupMembersDirty(activeGroup.members);
            runGroupTopicArchive();
        }
        return { failed };
    };

    // 轮询模式：成员并行写草稿 → 一次编排排成时间线（顺带写群友的话）→ 被点名的成员依次补改 → 整轮排好后按序播放。
    // 排好之前屏幕上只有「正在输入」，不预览。纯逻辑在 utils/groupChat/orchestrate.ts，设计见 docs/group-chat.md「轮询模式」。
    const triggerRoundRobin = async (currentMsgs: Message[], abort: AbortController, rerollOriginals?: Message[]): Promise<{ failed?: unknown } | null> => {

        if (!activeGroup) return null;
        let failed: unknown;
        const group = activeGroup;
        const setMcpStatus = (text: string) => setGroupMcpStatus(group.id, text);
        const roundToast = roundToastFor(group);
        // 编排和群友都用全局主 API：没填好就不开始，和导演模式一样拦在发请求之前
        if (!isRunnableLlmApi(resolveGlobalMainApi(apiConfig))) {
            failRound(activeGroup, new Error('尚未配置 API。请在「设置」中填写 API 地址和模型。'), !!rerollOriginals?.length);
            return null;
        }

        const landing = newGroupRoundLanding();
        const softNames: string[] = [];
        let softOrchestration = false;
        const explicitNotices: string[] = [];
        let tokenPrompt = 0;
        let tokenCompletion = 0;
        let lastError: unknown;
        const stats = { drafts: 0, draftFailures: 0, orchestration: '未运行' as RoundOrchestration, callbacks: 0, callbacksChanged: 0, waited: false, npcSpoke: false, posted: false };
        const addUsage = (data: any, msgCount: number) => {
            if (!data?.usage?.total_tokens) return;
            tokenPrompt += data.usage.prompt_tokens || 0;
            tokenCompletion += data.usage.completion_tokens || 0;
            setGroupTokenUsage(group.id, { prompt: tokenPrompt, completion: tokenCompletion, total: tokenPrompt + tokenCompletion, msgCount, pass: 'round-robin' });
        };
        // 偶发的网络问题说得轻一点（像信号不好没接上），要用户动手的照实说原因；完整报错进「查看报错」
        const noteFailure = (who: string, error: any, label: string) => {
            if (!readFailureAdvice(error)) logShownInPlace(`[GroupChat] 轮询模式${label}失败`, error);
            lastError = error;
            if (!describeGenerationError(error)) return; // 用户没有同意向服务商发送内容，不算失败
            if (roundFailureTone(error) === 'explicit') {
                explicitNotices.push(`${who}：${describeRoundError(error)}`);
            } else if (!softNames.includes(who)) {
                softNames.push(who);
            }
        };
        const isAbort = (error: any) => abort.signal.aborted || error?.name === 'AbortError';
        const setMemberMcpStatus = createMemberStatusBoard(setMcpStatus);

        try {
            const groupMembers = characters.filter(c => group.members.includes(c.id));
            // 本群带 MCP 工具时照私聊的工具模式整包处理，思考参数让步。
            const groupMcpActive = buildMcpOpenAITools(group.id).tools.length > 0;
            const npcs = activeGroupNpcs(group);
            const npcRoster = buildGroupNpcRosterBlock(npcs);
            const archived = group.archivedThroughMessageId || 0;
            const visionOn = apiConfig.visionApi?.enabled === true;
            // 识图只做一次、全体共用：成员并行请求时各识一次会重复花钱
            const preparedHistory = await materializeVisionDescriptions(currentMsgs.filter(m => m.id > archived).slice(-contextLimit), apiConfig.visionApi, {
                appId: 'groupchat',
                appName: '群聊',
                purpose: '识图',
            }, false, abort.signal);
            // 自定义 App 供角色使用：一轮只读一次，草稿、点名和编排（有群友时）用同一份（docs/group-chat.md「应用快捷方式」）
            const appPrompt = await loadCustomAppChatPrompt({ scene: 'group.groupChat', groupId: group.id });
            if (abort.signal.aborted) return null;

            type MemberContext = {
                member: CharacterProfile;
                dialogueApi: ReturnType<typeof resolveDialogueApi>;
                psycheActive: boolean;
                translationActive: boolean;
                systemPrompt: string;
                volatileTail: string;
                history: ReturnType<typeof buildGroupHistoryBlock>;
            };
            const contexts = new Map<string, MemberContext>();
            const prepareMember = async (member: CharacterProfile): Promise<MemberContext> => {
                const dialogueApi = resolveDialogueApi(apiConfig, member);
                if (!dialogueApi.baseUrl || !dialogueApi.model) throw new GroupConfigError('请配置该角色或设置中的 API');
                const psycheActive = isGroupPsycheActive(group, member);
                const { header, sharedScene, historyClock, groupGap } = buildGroupSystemHeader(currentMsgs, groupMembers, [member], npcRoster);
                const memberBlock = await buildMemberBlock(member, currentMsgs, sharedScene, currentMsgs);
                const history = buildGroupHistoryBlock(preparedHistory, characters, emojis, userProfile.name, 3,
                    { useVisionDescriptions: visionOn, timeZone: historyClock.timeZone, hideTimestamps: historyClock.hideTimestamps, npcs: group.npcs });
                const emojiContextStr = buildEmojiContextStr(emojis, categories, group.members);
                const htmlPromptExt = group.htmlModeEnabled ? `\n\n${buildHtmlPrompt(group.htmlModeCustomPrompt)}` : '';
                // 心象照私聊：注入该成员自己的心象提示词（共用 / 角色专属、追加 / 替换都按私聊的设置）。
                const psychePrompt = psycheActive
                    ? buildThinkingChainPrompt(member.name, userProfile.name?.trim() || '用户', getThinkingChainSettings(member, userProfile))
                    : '';
                // 译文与语音条照私聊：复用私聊的双语段（语种按成员自己的）和「🎤 语音消息功能」段。
                const translationConfig = groupTranslationConfig(group, member.id);
                const outputStylePrompt = translationConfig
                    ? buildChatOutputStylePrompt({ charName: member.name, userName: userProfile.name, translationConfig }).prompt
                    : '';
                const voicePrompt = isGroupVoiceActive(group, member) ? buildChatVoicePrompt(member) : '';
                const systemPrompt = `${header}${memberBlock.stable}\n\n${buildRoundRobinInstruction(member.name, { ...history, text: '（见下方独立消息历史）' }, emojiContextStr)}${htmlPromptExt}${psychePrompt ? `\n\n${psychePrompt}` : ''}${outputStylePrompt}${voicePrompt}${buildGroupShortcutPrompt(appPrompt.shortcuts, 'member')}\n`;
                return { member, dialogueApi, psycheActive, translationActive: !!translationConfig, systemPrompt, volatileTail: buildGroupVolatileTail(groupGap, [memberBlock.volatile], appPrompt.status), history };
            };
            // 草稿和点名共用同一份系统提示与尾段：点名不再召回、不再调决策模型，稳定段逐字相同还能命中前缀缓存
            const requestMember = (ctx: MemberContext, extra: { rerollPrompt?: string; followUp?: string; purpose: string }) => {
                const stream = !!(ctx.dialogueApi.stream ?? apiConfig.stream ?? false);
                return completeGroupChatWithMcp({
                    url: `${ctx.dialogueApi.baseUrl.replace(/\/+$/, '')}/chat/completions`,
                    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${ctx.dialogueApi.apiKey || 'sk-none'}` },
                    body: {
                        ...buildGroupLlmParams(ctx.dialogueApi, 'roundRobin', { thinkingActive: ctx.psycheActive, toolModeActive: groupMcpActive }),
                        messages: assembleGroupRequestMessages({
                            members: [ctx.member],
                            user: userProfile,
                            systemPrompt: ctx.systemPrompt,
                            history: ctx.history,
                            volatileTail: ctx.volatileTail,
                            rerollPrompt: extra.rerollPrompt,
                            followUp: extra.followUp,
                            finalReminders: ctx.translationActive ? [BILINGUAL_TAIL_REMINDER] : undefined,
                        }),
                        stream,
                        ...(stream ? { stream_options: { include_usage: true } } : {}),
                    },
                    groupId: group.id,
                    userName: userProfile.name,
                    signal: abort.signal,
                    onStatus: status => setMemberMcpStatus(ctx.member.name, status),
                    meta: { appId: 'groupchat', appName: '群聊', charId: ctx.member.id, charName: ctx.member.name, purpose: extra.purpose },
                });
            };

            // 1) 草稿：并行，彼此看不到；不落库
            const truncatedIds = new Set<string>();
            const drafts: MemberDraft[] = await Promise.all(groupMembers.map(async (member, index): Promise<MemberDraft> => {
                const letter = draftLetter(index);
                const psycheActive = isGroupPsycheActive(group, member);
                try {
                    const ctx = await prepareMember(member);
                    const data = await requestMember(ctx, {
                        purpose: '群聊角色发言',
                        rerollPrompt: rerollOriginals?.length
                            ? buildGroupRerollPrompt(rerollOriginals, { mode: 'roundRobin', nameOf: speakerNameOf, memberName: member.name })
                            : undefined,
                    });
                    contexts.set(member.id, ctx);
                    addUsage(data, currentMsgs.length);
                    const truncated = isTruncatedCompletionAtOutputLimit(data);
                    if (truncated) truncatedIds.add(member.id);
                    const reply = readRoundRobinReply(data.choices?.[0]?.message, member.name, psycheActive);
                    const draft = parseMemberDraft({ charId: member.id, name: member.name, letter }, reply, truncated);
                    // 心象、译文、语音的会话计数：每位成员的草稿算一次发言机会；[[SKIP]]、[[WAIT]] 不算，点名补话也不算
                    if (draft.kind === 'say') {
                        const text = draft.lines.join('\n');
                        if (psycheActive) noteGroupPsycheTurn('roundRobin', draft.psyche ? 'withPsyche' : 'withoutPsyche');
                        if (ctx.translationActive) noteGroupTranslationTurn('roundRobin', hasBilingualMarkup(text));
                        if (isGroupVoiceActive(group, member)) noteGroupVoiceTurn('roundRobin', hasVoiceMarkup(text));
                    } else if (reply.psycheOnly) {
                        noteGroupPsycheTurn('roundRobin', 'psycheOnly');
                    }
                    return draft;
                } catch (e: any) {
                    if (isAbort(e)) throw e;
                    stats.draftFailures += 1;
                    if (psycheActive) noteGroupPsycheTurn('roundRobin', 'failed', e);
                    noteFailure(member.name, e, '草稿');
                    return { charId: member.id, name: member.name, letter, kind: 'skip', lines: [] };
                }
            }));
            stats.drafts = drafts.length;
            stats.waited = drafts.some(draft => draft.kind === 'wait');

            // 2) 编排：一次请求排出时间线、写群友的话、决定点谁的名
            let timeline: TimelineLine[] = fallbackTimeline(drafts);
            let callbacks: { charId: string; reason: string }[] = [];
            const mainApi = resolveGlobalMainApi(apiConfig);
            if (!contexts.size) {
                // 全员草稿都失败：没有可排的，也不点名
            } else {
                try {
                    const historyClock = resolveGroupHistoryClock(groupMembers, userProfile.name);
                    // 图片不附原图，只有识图描述或「[图片]」占位：编排只管先后，不必为图片多花 token
                    const history = buildGroupHistoryBlock(preparedHistory, characters, emojis, userProfile.name, 0,
                        { useVisionDescriptions: visionOn, timeZone: historyClock.timeZone, hideTimestamps: historyClock.hideTimestamps, npcs: group.npcs });
                    const memberStates = await Promise.all(drafts.map(async draft => {
                        const member = groupMembers.find(m => m.id === draft.charId)!;
                        let schedule: ScheduleSlot | undefined;
                        if (isScheduleFeatureOn(member)) {
                            const today = await getDailyScheduleForChar(member).catch(() => null);
                            const slotIndex = today ? getCurrentScheduleSlotIndex(today.slots, member) : -1;
                            if (today && slotIndex >= 0) schedule = today.slots[slotIndex];
                        }
                        return describeOrchestratorMemberState({
                            letter: draft.letter,
                            name: draft.name,
                            // 关了聊天时间感知的成员不写时间（docs/character-timezone.md）
                            localTime: member.timeAwarenessEnabled === false ? undefined : getScheduleWallClock(member),
                            schedule,
                        });
                    }));
                    const lastMsg = currentMsgs[currentMsgs.length - 1];
                    const stream = !!(mainApi.stream ?? apiConfig.stream ?? false);
                    const data = await safeFetchJson(`${mainApi.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${mainApi.apiKey || 'sk-none'}` },
                        body: JSON.stringify({
                            // 编排只排先后，不是角色说话，不跟推理强度
                            ...buildGroupLlmParams({ ...mainApi, reasoningEffort: undefined }, 'director'),
                            ...(stream ? { stream: true, stream_options: { include_usage: true } } : {}),
                            messages: assembleOrchestratorMessages({
                                systemPrompt: buildOrchestratorSystemPrompt({
                                    groupName: group.name,
                                    userName: userProfile.name,
                                    members: drafts.map(draft => ({
                                        letter: draft.letter,
                                        name: draft.name,
                                        charId: draft.charId,
                                        hint: (groupMembers.find(m => m.id === draft.charId)?.description || '').split('\n')[0].trim().slice(0, 40),
                                    })),
                                    npcs,
                                    // 群友只能用没限定角色的表情分类
                                    emojiContextStr: buildEmojiContextStr(emojis, categories, []),
                                    mixedClock: !!historyClock.note,
                                    shortcutPrompt: npcs.length ? buildGroupShortcutPrompt(appPrompt.shortcuts, 'orchestrator') : '',
                                }),
                                history: history.messages || [],
                                tail: buildOrchestratorTail({
                                    groupGap: historyClock.hideTimestamps ? '' : describeGroupChatGap(lastMsg?.timestamp, Date.now()),
                                    memberStates,
                                    drafts,
                                    appStatus: npcs.length ? appPrompt.status : '',
                                }),
                                rerollPrompt: rerollOriginals?.length ? buildOrchestratorRerollPrompt(rerollOriginals, speakerNameOf) : undefined,
                            }),
                        }),
                        signal: abort.signal,
                    }, 0, 0, { appId: 'groupchat', appName: '群聊', purpose: '群聊编排' });
                    addUsage(data, currentMsgs.length);
                    const parsed = parseOrchestration(readAssistantMessage(data.choices?.[0]?.message).content);
                    if (!parsed) {
                        console.warn(`[GroupChat] 群聊编排格式无法解析${describeOutputLimit(data)}`);
                        throw isTruncatedCompletionAtOutputLimit(data)
                            ? createOutputLimitError({ message: outputLimitIncompleteMessage() })
                            : new Error('编排格式无法解析');
                    }
                    ({ timeline, callbacks } = assembleTimeline(drafts, parsed, npcs));
                    callbacks = callbacks.filter(cb => contexts.has(cb.charId));
                    stats.orchestration = '成功';
                } catch (e: any) {
                    if (isAbort(e)) throw e;
                    stats.orchestration = '失败';
                    timeline = fallbackTimeline(drafts);
                    callbacks = [];
                    // 有兜底（按各自的草稿直接发出，用户的消息不丢），只记 warn、不点亮「查看报错」；提示条在这一轮收尾时弹
                    console.warn('[GroupChat] 群聊编排失败:', e);
                    lastError = e;
                    explicitNotices.push(roundFailureTone(e) === 'explicit'
                        ? joinRoundNotices([`群聊编排失败：${describeRoundError(e)}`, '本轮已按各自内容直接发出'])
                        : '');
                    if (roundFailureTone(e) !== 'explicit') softOrchestration = true;
                }
            }

            // 3) 点名：依次进行，后被点名的看得到前一位补改后的时间线
            for (const callback of callbacks) {
                if (abort.signal.aborted) break;
                const ctx = contexts.get(callback.charId)!;
                stats.callbacks += 1;
                try {
                    // 别人的悄悄话不给被点名的人看；看到的序号由 view.indexMap 对回真实位置
                    const view = buildCallbackView(timeline, ctx.member.id, nameOf);
                    const data = await requestMember(ctx, {
                        purpose: '群聊点名补话',
                        followUp: buildCallbackPrompt({
                            memberName: ctx.member.name,
                            reason: callback.reason,
                            timelineText: view.text,
                        }),
                    });
                    addUsage(data, currentMsgs.length);
                    const reply = readRoundRobinReply(data.choices?.[0]?.message, ctx.member.name, ctx.psycheActive);
                    if (reply.skipped) continue;
                    const ops = parseCallbackOps(reply.content, view.indexMap.length);
                    if (ops === 'skip') continue;
                    const next = applyCallbackOps(timeline, ctx.member.id, mapCallbackOps(ops, view.indexMap, timeline.length));
                    if (JSON.stringify(next) !== JSON.stringify(timeline)) stats.callbacksChanged += 1;
                    timeline = next;
                    if (isTruncatedCompletionAtOutputLimit(data)) truncatedIds.add(ctx.member.id);
                } catch (e: any) {
                    if (isAbort(e)) throw e;
                    noteFailure(ctx.member.name, e, '点名');
                }
            }
            if (abort.signal.aborted) return null;

            // 4) 按序播放：整轮排好才开始落库，照常带打字延迟
            stats.npcSpoke = timeline.some(line => line.speaker === 'npc');
            stats.posted = timeline.length > 0;
            const seenShortcuts = new Set<string>();
            for (const action of timelineToActions(timeline, drafts, truncatedIds)) {
                if (abort.signal.aborted) break;
                await dispatchMemberActions([{ charId: action.charId, content: action.content, ...(action.psyche ? { psyche: action.psyche } : {}) }], {
                    groupId: group.id,
                    memberIds: group.members,
                    npcs,
                    characters,
                    emojis,
                    categories,
                    refresh: () => notifyGroupMessagesSaved(group.id),
                    addToast: roundToast,
                    signal: abort.signal,
                    resolveQuote,
                    userName: userProfile.name,
                    htmlMode: !!group.htmlModeEnabled,
                    instant: false,
                    outputLimitTruncated: !!action.truncated,
                    seenShortcuts,
                    landing,
                });
            }
            landing.complete = !abort.signal.aborted;
        } catch (e: any) {
            if (!abort.signal.aborted) {
                failed = e;
                if (!isAbort(e)) failRound(group, e, !!rerollOriginals?.length);
            }
        } finally {
            // 点了停止：「已停止生成」由 triggerGroupAI 统一提示
            if (!abort.signal.aborted && !getGroupRoundFailure(group.id)) {
                const explicit = explicitNotices.filter(Boolean);
                const silent = !landing.groupIds.length;
                const notices = joinRoundNotices([
                    softNames.length ? `${softNames.join('、')}这会儿信号不太好，没接上话` : '',
                    softOrchestration ? '这一轮没排好先后，按各自想说的直接发出' : '',
                    rerollOriginals?.length && landing.complete && silent && !stats.draftFailures ? '本轮成员均未发言，已保留原回复' : '',
                    ...explicit,
                ]);
                // 没人说上话，或有要用户处理的原因：写在消息流末尾。只是个别人偶发没接上话，轻提示一句就够
                const failure = explicit.length ? { title: '本轮未能生成回复', action: `${notices}。` } : describeGenerationError(lastError);
                if (stats.draftFailures && silent) {
                    failed = lastError;
                    if (failure) setGroupRoundFailure(group.id, { failure, reroll: !!rerollOriginals?.length });
                } else if (explicit.length) {
                    setGroupRoundFailure(group.id, { failure: { title: '本轮部分内容未能生成', action: `${notices}。` }, partial: true });
                } else if (notices) roundToast(notices, 'info');
            }
            noteRoundRobinRound({ ...stats, stopped: abort.signal.aborted, lastError });
            setGroupStreamPreview(group.id, null);
            setMcpStatus('');
            await settleReroll(group, landing, rerollOriginals);
            // 播放到一半被停止时已经落库的那几条同样进了成员的私聊背景
            markGroupMembersDirty(group.members);
            runGroupTopicArchive();
        }
        return { failed };
    };

    // 触发入口：按群设置分发到导演/轮询；生成中再点 = 停止
    const triggerGroupAI = async (_msgs?: Message[], opts?: { rerollOriginals?: Message[] }) => {
        autoReply.cancel();
        unlockWhiteboxAudio();
        if (!activeGroup) return;
        const group = activeGroup;
        const replyKey = groupReplyKey(group.id);
        if (isChatReplyActive(replyKey)) {
            // 生成中再点 = 停止；刚开始的一瞬间（同一次双击的第二下）不算
            stopGroupRound(group.id);
            return;
        }
        // 进函数就同步占位：isTyping 要等下一次渲染才变，挡不住连点；离开群聊页再回来也读得到这个占位。
        const release = acquireChatReply(replyKey);
        if (!release) return;
        const replacedIds = opts?.rerollOriginals?.map(m => m.id) ?? [];
        const abort = beginGroupRound(group.id, undefined, replacedIds);
        let outcome: { failed?: unknown } | null = null;
        try {
            if (replacedIds.length) await refreshMessages(group.id); // 旧回复先从界面上拿掉
            // UI 固定只渲染 50 条，但模型仍应拿到完整近期热区；生成前独立读取，
            // 避免“用户没点加载历史 → AI 也只能看见 50 条”的耦合。
            const promptCap = Math.max(contextLimit, group.memberTimelineCap ?? DEFAULT_MEMBER_TIMELINE_CAP, GROUP_TOPIC_HOT_ZONE);
            const { messages: freshMsgs } = await readGroupWindow(group.id, promptCap);
            if (abort.signal.aborted) return;
            if (group.replyMode === 'roundRobin') {
                outcome = await triggerRoundRobin(freshMsgs, abort, opts?.rerollOriginals);
            } else {
                outcome = await triggerDirector(freshMsgs, abort, opts?.rerollOriginals);
            }
        } catch (error) {
            outcome = { failed: error };
            throw error;
        } finally {
            endGroupRound(group.id, abort);
            release();
            if (abort.signal.aborted) noteReplyOutcome('群聊', 'stopped');
            else if (outcome) noteReplyOutcome('群聊', outcome.failed === undefined ? 'done' : 'failed', outcome.failed);
            // 没换成的旧回复重新显示。放在 release 之后：自动语音只扫这一轮新落的消息
            if (replacedIds.length) void notifyGroupMessagesSaved(group.id);
            // 停在哪一步（读历史、草稿、编排、播放）都只在这里提示一次
            if (abort.signal.aborted) roundToastFor(group)('已停止生成', 'info');
        }
    };

    // --- Renderers ---

    const autoReply = useChatAutoReply({
        enabled: inputPreferences.autoReply,
        conversationId: activeGroup?.id || null,
        active: view === 'chat' && !!activeGroup,
        draft,
        blocked: showPanel !== 'none' || modalType !== 'none'
            || selectionMode || showForwardModal || showHistoryCleanup || searchPage === 'open' || !!stickerManager || !!profileMemberId,
        generating: isTyping,
        onGenerate: () => { void triggerGroupAI(); },
    });

    // 群没有自己的背景字段，用全局聊天背景图（令牌在这里解析成地址）；hook 要在列表页早退之前调用。
    const resolvedChatBackground = useBlobRefUrl(osTheme.chatBackground);
    // 顶栏颜色的全部来源变了才换新令牌，ChatHeaderShell 借它重新实测状态栏字色
    const groupFineTuneCss = useMemo(() => {
        const ownWhitebox = (osTheme.chatAvatarLayoutManual || osTheme.chatTimestampLayoutManual) && stripWhiteboxSoundDirective(activeGroup?.chromeCustomCss).trim();
        return buildChatFineTuneCss(ownWhitebox ? {...osTheme, chatAvatarLayoutManual:false, chatTimestampLayoutManual:false} : osTheme);
    }, [osTheme, activeGroup?.chromeCustomCss]);
    const headerToneProbeKey = useMemo(() => ({}), [osTheme, activeGroup?.chromeCustomCss, groupBubbleCustomCss, resolvedChatBackground]);

    // 系统返回：会话页回群列表（同顶栏返回）；弹窗、群装扮或多选开着时先收起它们。群列表不拦，返回即关 App。
    // 层级沿用 docs/navigation.md：页面级 20，弹窗 40；小游戏（60）和聊天记录管理（70）自己注册。
    useLocalBackHandler(() => { setView('list'); return true; }, 20, view === 'chat');
    // 刚从查找页跳来时先回到结果
    useLocalBackHandler(() => { setSearchPage('open'); return true; }, 30, browsingHistory && searchPage === 'away');
    useLocalBackHandler(() => {
        if (showForwardModal) setShowForwardModal(false);
        else if (modalType !== 'none') { setModalType('none'); setSelectedMessage(null); setSelectedPacketId(null); }
        else { setSelectionMode(false); setSelectedMsgIds(new Set()); }
        return true;
    }, 40, showForwardModal || modalType !== 'none' || (view === 'chat' && selectionMode));

    if (view === 'list') {
        return (
            <div data-sully-own-chrome={ownListHeader ? '' : undefined} className="sully-group-list h-full w-full bg-slate-50 flex flex-col font-light">
                <ChatRuntimeStyle />
                {/* 顶部让位用 chrome-top（安全区 + SullyOS 状态栏），透明 + backdrop-blur，下方列表透出+模糊，避免 header 白 bg 在刘海下铺一条突兀白带 */}
                <div className="sully-group-list-header sully-side-bleed shrink-0 z-10 sticky top-0">
                    <div className={reducedBlur ? 'sully-side-bleed sully-group-list-header-top bg-white/95' : 'sully-side-bleed sully-group-list-header-top bg-transparent backdrop-blur-xl'} style={{ height: 'var(--chrome-top)' }} />
                    <div className={`sully-side-bleed sully-group-list-header-row ${reducedBlur ? 'bg-white/95' : 'bg-white/70 backdrop-blur-md'} flex items-end pb-3 px-4 border-b border-white/40 h-20`}>
                        <BackButton onClick={closeApp} className="sully-group-list-back text-slate-600" />
                    <span className="sully-group-list-title font-medium text-slate-700 text-lg tracking-wide pl-2">群聊列表</span>
                    <div className="flex-1"></div>
                    <button onClick={() => { setModalType('create'); setSelectedMembers(new Set()); setTempGroupName(''); setTempNpcs([]); setMemberGroupId(GROUP_FILTER_ALL); trackEvent('打开创建群聊弹窗'); }} className="sully-group-list-create p-2 -mr-2 text-primary bg-primary/10 hover:bg-primary/15 rounded-full transition-colors">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                    </button>
                    </div>
                </div>

                <div className="p-4 space-y-3 overflow-y-auto">
                    {groups.map(g => (
                        <div key={g.id} onClick={() => { setActiveGroup(g); setView('chat'); }} className="sully-group-list-item bg-white p-4 rounded-2xl shadow-sm border border-slate-100 flex items-center gap-4 active:scale-[0.98] transition-all cursor-pointer group hover:bg-primary/5">
                            {/* Group Avatar Logic */}
                            <div className="sully-group-list-avatar w-14 h-14 rounded-2xl bg-slate-100 overflow-hidden border border-slate-200 relative shadow-sm">
                                <GroupAvatar group={g} characters={characters} />
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="sully-group-list-name font-bold text-slate-700 truncate text-base">{g.name}</div>
                                <div className="sully-group-list-note text-xs text-slate-400 mt-1 flex items-center gap-1">
                                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3"><path d="M7 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM14.5 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM1.615 16.428a1.224 1.224 0 0 1-.569-1.175 6.002 6.002 0 0 1 11.908 0c.058.467-.172.92-.57 1.174A9.953 9.953 0 0 1 7 18a9.953 9.953 0 0 1-5.385-1.572ZM14.5 16h-.106c.07-.297.088-.611.048-.933a7.47 7.47 0 0 0-1.588-3.755 4.502 4.502 0 0 1 5.874 2.636.818.818 0 0 1-.36.98A7.465 7.465 0 0 1 14.5 16Z" /></svg>
                                    {g.members.length} 成员
                                </div>
                            </div>
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5 text-slate-300"><path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" /></svg>
                        </div>
                    ))}
                    {groups.length === 0 && (
                        <div className="sully-group-list-empty text-center text-slate-400 text-xs py-10 flex flex-col items-center gap-2">
                            <UsersThree size={36} className="opacity-50" />
                            暂无群聊，点击右上角创建
                        </div>
                    )}
                </div>

                <Modal isOpen={modalType === 'create'} title="创建群聊" onClose={() => setModalType('none')} footer={<button onClick={handleCreateGroup} className={MODAL_PRIMARY_BUTTON_CLASS}>创建</button>}>
                    <div className="space-y-4">
                        <input value={tempGroupName} onChange={e => setTempGroupName(e.target.value)} placeholder="群聊名称" className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary/20 transition-all" />
                        <div>
                            <label className="text-xs font-bold text-slate-500 mb-2 block">选择成员</label>
                            {/* 分组筛选（没建分组时不渲染）：只影响可选项的显示，不影响已勾选成员 */}
                            <CharacterGroupFilterBar characters={characters} groups={characterGroups} value={memberGroupId} onChange={setMemberGroupId} className="mb-2" />
                            <div className="grid grid-cols-4 gap-2 max-h-48 overflow-y-auto pr-1">
                                {filterCharactersByGroup(characters, characterGroups, memberGroupId).map(c => (
                                    <div key={c.id} onClick={() => toggleMemberSelection(c.id)} className={`flex flex-col items-center gap-1 p-2 rounded-xl border transition-all cursor-pointer ${selectedMembers.has(c.id) ? 'border-primary bg-primary/10 ring-1 ring-primary' : 'border-slate-100 bg-white hover:border-slate-300'}`}>
                                        <TokenImg value={c.avatar} className="w-10 h-10 rounded-full object-cover" />
                                        <span className="text-[10px] text-slate-600 truncate w-full text-center font-medium">{c.name}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                        <div>
                            <label className="text-xs font-bold text-slate-500 mb-2 block">群友</label>
                            <GroupNpcEditor npcs={tempNpcs} onChange={setTempNpcs} groupName={tempGroupName}
                                members={characters.filter(c => selectedMembers.has(c.id))} />
                        </div>
                    </div>
                </Modal>
            </div>
        );
    }

    // CHAT VIEW
    // 动森彩蛋模式（与私聊同一开关联动）
    const acnh = osTheme.skin === 'animalcrossing' && osTheme.acnhChatSync !== false;
    const chatChromeStyle = osTheme.chatChromeStyle || 'soft';
    const chatBackgroundStyle = osTheme.chatBackgroundStyle || 'plain';
    const groupChatRootClass = chatChromeStyle === 'pixel'
        ? 'h-full w-full bg-[#efe1cf] flex flex-col overflow-hidden font-sans relative transition-[background-image,background-color] duration-500'
        : chatChromeStyle === 'flat'
            ? 'h-full w-full bg-white flex flex-col overflow-hidden font-sans relative transition-[background-image,background-color] duration-500'
            : chatChromeStyle === 'floating'
                ? 'h-full w-full bg-[#eef2ff] flex flex-col overflow-hidden font-sans relative transition-[background-image,background-color] duration-500'
                : 'h-full w-full bg-[#f1f5f9] flex flex-col overflow-hidden font-sans relative transition-[background-image,background-color] duration-500';
    // 叠放顺序照私聊：有背景图时只用图，没有图（或令牌还在读盘）才用底纹。
    const groupChatRootStyle: React.CSSProperties = resolvedChatBackground
        ? {
            backgroundImage: `url("${resolvedChatBackground}")`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
        }
        : chatBackgroundStyle === 'grid'
        ? {
            backgroundColor: chatChromeStyle === 'pixel' ? '#efe1cf' : '#f8fafc',
            backgroundImage: 'linear-gradient(rgba(148,163,184,0.14) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.14) 1px, transparent 1px)',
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
                    backgroundImage: 'radial-gradient(circle at 15% 20%, rgba(59,130,246,0.18), transparent 28%), radial-gradient(circle at 85% 15%, rgba(244,114,182,0.18), transparent 24%), radial-gradient(circle at 60% 75%, rgba(45,212,191,0.18), transparent 26%)',
                }
                : { backgroundImage: 'none' };
    const dayStarts = computeTimeSegmentStarts(renderedMessages, true);
    const timeSegmentStarts = osTheme.chatTimestampPosition === 'top_center' ? computeTimeSegmentStarts(renderedMessages) : dayStarts;
    const finalGroupRootClass = acnh
        ? 'h-full w-full flex flex-col overflow-hidden font-sans relative transition-[background-color] duration-500'
        : groupChatRootClass;
    const finalGroupRootStyle = acnh
        ? { backgroundColor: '#F6F0D8', backgroundImage: 'none' }
        : groupChatRootStyle;
    return (
        <div className="h-full w-full relative overflow-hidden text-slate-900 px-0">
            <ChatRuntimeStyle />
            <div data-sully-own-chrome={osTheme.chatChromeCustomCss || activeGroup?.chromeCustomCss ? '' : undefined} className={`sully-chat-root sully-side-inset ${finalGroupRootClass}`} style={finalGroupRootStyle}>
            {/* 外观 App 的全局聊天细节与私聊共用同一份生成 CSS。 */}
            {groupFineTuneCss && <style>{groupFineTuneCss}</style>}
            {/* 白框自定义 CSS：全局默认在前、群专属在后（后者叠加覆盖）。作用于 .sully-chat-* 各零件。 */}
            {osTheme.chatChromeCustomCss && <BlobRefStyle css={osTheme.chatChromeCustomCss}/>}
            {activeGroup?.chromeCustomCss && <BlobRefStyle css={activeGroup.chromeCustomCss}/>}
            {/* 气泡工坊 CSS 排在白框之后，与私聊优先级一致；每套成员主题都限定在自己的消息上。 */}
            {groupBubbleCustomCss && <BlobRefStyle css={groupBubbleCustomCss}/>}
            <style>{`
                .sully-bubble-tail-hidden::before,
                .sully-bubble-tail-hidden::after { content: none !important; display: none !important; }
            `}</style>
            {/* 守护样式（注在用户 CSS 之后）：保证返回键与输入区永远可见可点。 */}
            {(osTheme.chatChromeCustomCss || activeGroup?.chromeCustomCss || groupBubbleCustomCss) && (
                <style>{`
                    .sully-chat-back{visibility:visible!important;opacity:1!important;pointer-events:auto!important;}
                    .sully-chat-inputbar{visibility:visible!important;opacity:1!important;pointer-events:auto!important;}
                    .sully-chat-inputbar textarea,.sully-chat-inputbar button{pointer-events:auto!important;visibility:visible!important;}
                `}</style>
            )}
            {/* 公共话题盒整理状态 — 不阻塞交互 */}
            {topicArchive.running && (
                <div
                    className="absolute top-[100px] left-1/2 z-[150] animate-fade-in"
                    style={{
                        transform: 'translateX(-50%)',
                        pointerEvents: 'none',
                        willChange: 'transform, opacity',
                    }}
                >
                    <div
                        className="flex items-center gap-2.5 pl-2.5 pr-3.5 py-2 max-w-[20rem] sully-pill" data-pill="topic"
                        style={{
                            background: 'rgba(255,255,255,0.88)',
                            borderRadius: 999,
                            border: '1px solid rgba(139,92,246,0.22)',
                            boxShadow: '0 6px 18px -6px rgba(15,23,42,0.22)',
                        }}
                    >
                        <span
                            className="shrink-0 inline-block w-3.5 h-3.5 rounded-full border-2 border-slate-200 animate-spin sully-pill-icon"
                            style={{ borderTopColor: '#8b5cf6', animationDuration: '0.9s' }}
                        />
                        <span className="text-[11px] font-semibold text-slate-700 whitespace-nowrap sully-pill-title">
                            公共话题成盒中
                        </span>
                        <span className={topicArchive.notice ? 'text-xs text-slate-500 sully-pill-note' : 'text-[10px] text-slate-400 truncate sully-pill-note'}>{generationText(topicArchive)}</span>
                    </div>
                </div>
            )}

            {/* Header — 复用私聊 ChatHeaderShell（7 种头部风格随 OS 外观设置） */}
            <ChatHeaderShell
                selectionMode={selectionMode}
                selectedCount={selectedMsgIds.size}
                onCancelSelection={() => { setSelectionMode(false); setSelectedMsgIds(new Set()); }}
                activeCharacter={{
                    id: activeGroup?.id || 'group',
                    name: activeGroup?.name || '群聊',
                    avatar: activeGroup?.avatar || characters.find(c => c.id === activeGroup?.members[0])?.avatar || '',
                    activeBuffs: [],
                }}
                isTyping={isTyping}
                isSummarizing={isSummarizing}
                isMemoryPalaceProcessing={topicArchive.running}
                memoryPalaceStatusText={topicArchive.label}
                lastTokenUsage={lastTokenUsage}
                tokenBreakdown={tokenBreakdown}
                statusText={`${activeGroup?.members.length ?? 0} 成员`}
                extraAction={{
                    label: '群聊记忆规则',
                    icon: <Question className="w-5 h-5" weight="bold" />,
                    onClick: () => setModalType('help'),
                }}
                triggerIcon={isTyping ? 'stop' : 'lightning'}
                hideTrigger={inputPreferences.sendButtonGenerates && !isTyping}
                onClose={() => setView('list')}
                onTriggerAI={() => triggerGroupAI(messages)}
                onShowCharsPanel={openGroupSettings}
                hideBuffs
                headerStyle={osTheme.chatHeaderStyle}
                avatarShape={osTheme.chatAvatarShape}
                headerAlign={osTheme.chatHeaderAlign}
                headerDensity={osTheme.chatHeaderDensity}
                statusStyle={osTheme.chatStatusStyle}
                chromeStyle={osTheme.chatChromeStyle}
                acnh={acnh}
                toneProbeKey={headerToneProbeKey}
            />

            {/* Messages Area */}
            {apiConfig.ttsProvider === 'elevenlabs' && <div className="flex shrink-0 justify-end px-4 py-1 sully-chat-strip" data-chat-strip="dubbing">
                <button className="rounded-full bg-white/80 px-3 py-1.5 text-xs text-emerald-700 sully-chat-strip-action" onClick={() => {
                    if (!selectionMode) { setSelectionMode(true); setSelectedMsgIds(new Set()); return; }
                    const lines = messages.filter(message => selectedMsgIds.has(message.id) && message.role === 'assistant' && message.type === 'text')
                        .map(message => ({ text: message.content, character: characters.find(character => character.id === message.charId) }))
                        .filter((line): line is DialogueLine => !!line.character);
                    if (!lines.length) { addToast('请先选中要配音的角色文字消息', 'info'); return; }
                    setVoiceDialogueLines(lines);
                }}>{selectionMode ? `为所选角色消息配音` : '选择消息配音'}</button>
            </div>}
            <div className="sully-chat-messages flex-1 overflow-y-auto overflow-x-hidden pt-6 pb-6 no-scrollbar" data-panel-open={showPanel !== 'none' || undefined} ref={scrollRef} onScroll={handleChatScroll} onClick={() => { if (inputPreferences.autoReply) setShowPanel('none'); }}>
                <ChatSubtitleLayer enabled={Object.keys(subtitleScopes).length > 0} scopedSettings={subtitleScopes}>
                {browsingHistory && <ChatHistoryReturnBar onBackToCurrent={() => { void handleBackToCurrent(); }}
                    returnLabel={searchPage === 'away' ? '返回搜索结果' : undefined} onReturn={() => setSearchPage('open')} />}
                {historyWindow.range && <ChatHistoryEdge direction="older" hasMore={historyWindow.range.start > 0} onExtend={historyWindow.extend} />}
                {collapsedCount > 0 && activeGroup && !browsingHistory && (
                    <div className="flex justify-center mb-6">
                        <button onClick={async () => {
                            const nextVisibleCount = visibleCount + MESSAGE_PAGE_SIZE;
                            setVisibleCount(nextVisibleCount);
                            const { messages: moreMsgs, totalCount } = await readGroupWindow(activeGroup.id, nextVisibleCount);
                            setMessages(moreMsgs);
                            setTotalMsgCount(totalCount);
                        }} className="sully-chat-history-load px-4 py-2 bg-white/60 rounded-full text-xs text-slate-500 shadow-sm border border-white hover:bg-white transition-colors">
                            加载历史消息 ({collapsedCount})
                        </button>
                    </div>
                )}
                <ChatImageGroup messages={renderedMessages}>{renderedMessages.map((m, i) => {
                    const isUser = m.role === 'user';
                    const char = characters.find(c => c.id === m.charId);
                    const prevMessage = i > 0 ? renderedMessages[i - 1] : null;
                    const nextMessage = i < renderedMessages.length - 1 ? renderedMessages[i + 1] : null;
                    // 同一成员连续发言才并组（群里 role 都是 assistant，要再比 charId）；跨天另起一组
                    const isFirstInGroup = dayStarts[i] || startsNewMessageGroup(prevMessage, m, { compareSender: true });
                    const isLastInGroup = dayStarts[i + 1] || !nextMessage || startsNewMessageGroup(m, nextMessage, { compareSender: true });
                    const memberTheme = memberBubbleThemes.get(m.charId);
                    const memberName = char ? chatCharacterDisplayName(char) : isUser ? '未知成员' : groupSenderName(activeGroup, [], m.charId, '未知成员');
                    const translationDisplay = isUser ? undefined : memberTranslationDisplay.get(m.charId);
                    const voiceData = groupVoice.voiceDataMap[m.id];

                    return (
                        <MessageItem
                            key={m.id || i}
                            msg={m}
                            activeTheme={isUser ? userBubbleTheme : (memberTheme || PRESET_THEME_GROUP)}
                            charAvatar={char?.avatar || npcAvatarSrcs.get(m.charId) || ''}
                            charName={memberName}
                            senderName={memberName}
                            userAvatar={userProfile.avatar}
                            isLatestMessage={!nextMessage}
                            onMediaLoad={handleMessageMediaLoad}
                            selectionMode={selectionMode}
                            isSelected={selectedMsgIds.has(m.id)}
                            onToggleSelect={toggleMessageSelection}
                            onLongPress={handleMessageLongPress}
                            onReply={handleGroupReply}
                            renderCustomBody={renderGroupBody}
                            onOpenCharacterProfile={isUser ? undefined : memberProfileOpeners.get(m.charId)}
                            // 从收藏或查找页跳来时临时加高亮和定位用的类，2 秒后去掉
                            themeScopeClass={`${isUser ? 'sully-group-user-theme' : (memberThemeScopeClasses.get(m.charId) || 'sully-group-default-theme')}${historyWindow.flashMsgId === m.id ? ' group-chat-focus-target ring-2 ring-yellow-300 bg-yellow-50/40 rounded-2xl' : ''}`}
                            isFirstInGroup={isFirstInGroup}
                            isLastInGroup={isLastInGroup}
                            avatarShape={osTheme.chatAvatarShape}
                            avatarSize={osTheme.chatAvatarSize}
                            avatarMode={osTheme.chatAvatarMode}
                            bubbleVariant={osTheme.chatBubbleStyle}
                            messageSpacing={osTheme.chatMessageSpacing}
                            showTimestamp={osTheme.chatShowTimestamp}
                            timestampPosition={osTheme.chatTimestampPosition}
                            avatarPlacement={osTheme.chatAvatarPlacement}
                            startsDay={dayStarts[i]}
                            startsTimeSegment={timeSegmentStarts[i] || dayStarts[i]}
                            moduleAlign={osTheme.chatModuleAlign}
                            thinkingChainOptions={isUser ? undefined : memberPsycheOptions.get(m.charId)}
                            translationEnabled={!!translationDisplay && m.type === 'text'}
                            translationExpanded={translationDisplay?.expanded}
                            translationStyle={translationDisplay?.style}
                            isShowingTarget={showingTargetIds.has(m.id)}
                            onTranslateToggle={handleTranslateToggle}
                            subtitleScope={isUser ? undefined : m.charId}
                            voiceData={voiceData}
                            voiceLoading={groupVoice.voiceLoading.has(m.id)}
                            isVoicePlaying={groupVoice.playingMsgId === m.id}
                            onPlayVoice={!isUser && (voiceData || voiceReadyMembers.has(m.charId)) ? groupVoice.onPlayVoice : undefined}
                        />
                    );
                })}</ChatImageGroup>
                {historyWindow.range && <ChatHistoryEdge direction="newer" hasMore={hasNewerHistoryWindow} onExtend={historyWindow.extend} />}
                {/* 流式预览：心象卡与临时气泡，落库后整轮换成正式消息。 */}
                {streamPreview && !selectionMode && !hasNewerHistoryWindow && streamPreview.thinking && (() => {
                    const psycheOptions = memberPsycheOptions.get(streamPreview.thinking.charId);
                    return (
                        <div className="group flex items-end justify-start relative px-3 mb-1.5 animate-fade-in">
                            <div className="relative max-w-[72%] min-w-0 ml-12">
                                <ThinkingChainBlock chain={streamPreview.thinking.text} styleId={psycheOptions?.styleId} customColors={psycheOptions?.customColors} />
                            </div>
                        </div>
                    );
                })()}
                {streamPreview && !selectionMode && !hasNewerHistoryWindow && streamPreview.bubbles.map((bubble, i, bubbles) => {
                    const member = characters.find(c => c.id === bubble.charId);
                    const memberName = member ? chatCharacterDisplayName(member) : groupSenderName(activeGroup, [], bubble.charId, '未知成员');
                    const lastRendered = renderedMessages[renderedMessages.length - 1];
                    const prevCharId = i > 0 ? bubbles[i - 1].charId : (lastRendered?.role === 'assistant' ? lastRendered.charId : null);
                    return (
                        <div key={`group-stream-preview-${i}`} data-stream-preview={i}>
                            <MessageItem
                                msg={{ id: -(i + 1), charId: bubble.charId, role: 'assistant', type: 'text', content: bubble.text, timestamp: Date.now() }}
                                activeTheme={memberBubbleThemes.get(bubble.charId) || PRESET_THEME_GROUP}
                                charAvatar={member?.avatar || npcAvatarSrcs.get(bubble.charId) || ''}
                                charName={memberName}
                                senderName={memberName}
                                userAvatar={userProfile.avatar}
                                selectionMode={false}
                                isSelected={false}
                                onToggleSelect={() => {}}
                                onLongPress={() => {}}
                                onReply={() => {}}
                                themeScopeClass={memberThemeScopeClasses.get(bubble.charId) || 'sully-group-default-theme'}
                                isFirstInGroup={prevCharId !== bubble.charId}
                                isLastInGroup={i === bubbles.length - 1 || bubbles[i + 1].charId !== bubble.charId}
                                avatarShape={osTheme.chatAvatarShape}
                                avatarSize={osTheme.chatAvatarSize}
                                avatarMode={osTheme.chatAvatarMode}
                                bubbleVariant={osTheme.chatBubbleStyle}
                                messageSpacing={osTheme.chatMessageSpacing}
                                showTimestamp={osTheme.chatShowTimestamp}
                                timestampPosition={osTheme.chatTimestampPosition}
                                avatarPlacement={osTheme.chatAvatarPlacement}
                                moduleAlign={osTheme.chatModuleAlign}
                                thinkingChainOptions={memberPsycheOptions.get(bubble.charId)}
                            />
                        </div>
                    );
                })}
                {isTyping && !hasNewerHistoryWindow && (
                    <div className={`flex items-center gap-2 pl-4 py-2 ${retryNotice ? '' : 'animate-pulse opacity-70'} sully-chat-typing`}>
                        <div className="flex -space-x-1">
                            <div className="w-6 h-6 rounded-full bg-slate-300 border-2 border-white sully-chat-typing-avatar"></div>
                            <div className="w-6 h-6 rounded-full bg-slate-200 border-2 border-white sully-chat-typing-avatar"></div>
                        </div>
                        <span className={`text-xs font-medium ${retryNotice ? 'text-slate-500' : 'text-slate-400'} sully-chat-typing-note`}>{retryNotice || mcpStatus || '成员正在输入...'}</span>
                    </div>
                )}
                {roundFailure && !isTyping && activeGroup && (
                    <GenerationStatus className="mx-3 my-2 sully-chat-generation" onRetry={roundFailure.partial ? undefined : retryRound}
                        generation={{ running: false, label: '', failure: roundFailure.failure, stop: () => {}, dismiss: () => setGroupRoundFailure(activeGroup.id, null) }} />
                )}
                </ChatSubtitleLayer>
            </div>

            {/* Redesigned Input Area (WeChat/iOS Style) */}
            {/* 回复预览条（对齐私聊 Chat.tsx 的样式与位置） */}
            {replyTarget && !selectionMode && (
                <div className="flex items-center justify-between px-4 py-2 bg-slate-50 border-t border-slate-200 text-xs text-slate-500 shrink-0 z-40 sully-chat-strip" data-chat-strip="quote">
                    {/* 引用的是图片 / 表情时这里显示占位符，跟落库的快照同一口径 */}
                    <div className="flex items-center gap-2 truncate"><span className="font-bold text-slate-700 sully-chat-strip-title">正在回复:</span><span className="truncate max-w-[200px] sully-chat-strip-desc">{buildReplySnapshotContent(replyTarget)}</span></div>
                    <button aria-label="取消引用" onClick={() => setReplyTarget(null)} className="p-1 text-slate-400 hover:text-slate-600 sully-chat-strip-close">{tapArea('-ml-3 -mr-[26px] w-[38px] min-w-[38px]')}×</button>
                </div>
            )}

            {/* 输入区 — 复用私聊 ChatInputArea（输入/表情面板/多选删除随 OS 外观设置），
                actions 面板整体替换为群聊自己的一组 */}
            <AlbumPhotoPicker inputRef={fileInputRef} onImageSelect={handleImageFile} />
            <ChatInputArea
                input={draft}
                setInput={handleInputChange}
                isTyping={isTyping}
                selectionMode={selectionMode}
                showPanel={showPanel}
                setShowPanel={setShowPanel}
                onSend={() => {
                    // 只在 iOS 安装包里生效，规则同私聊：只看输入框里亲手打的字，本机判断，不进记录、不发给模型。
                    const input = draft.read();
                    if (IS_IOS_PACKAGE) void selfHarmNotice.check(input);
                    void handleSendMessage(input);
                }}
                onGenerate={() => { void triggerGroupAI(); }}
                sendButtonGenerates={inputPreferences.sendButtonGenerates}
                enterToSend={inputPreferences.enterToSend}
                autoReplyEnabled={inputPreferences.autoReply}
                autoReplySeconds={autoReply.seconds}
                onCancelAutoReply={autoReply.cancel}
                onInputFocusChange={autoReply.onInputFocusChange}
                onDeleteSelected={deleteSelectedMessages}
                onForwardSelected={() => { if (selectedMsgIds.size) setShowForwardModal(true); }}
                onFavoriteSelected={handleFavoriteSelected}
                favoriteSelectedCount={selectedMsgIds.size}
                selectedCount={selectedMsgIds.size}
                emojis={filteredEmojis}
                emojiSuggestionsEnabled={inputPreferences.emojiSuggestions}
                suggestionEmojis={emojis}
                onManageEmojis={() => setStickerManager({})}
                fullEmojiLibrary={emojis}
                onRemoveInvalidEmojis={async (items: Emoji[]) => {
                    const count = await DB.deleteScannedEmojis(items);
                    if (count) await reloadEmojiData();
                    return count;
                }}
                activeCharacterId={activeGroup?.id || ''}
                categories={categories}
                activeCategory={activeEmojiCategory}
                onPanelAction={handlePanelAction}
                onImageSelect={handleImageFile}
                isSummarizing={isSummarizing}
                onReroll={handleReroll}
                canReroll={canReroll}
                inputStyle={osTheme.chatInputStyle}
                sendButtonStyle={osTheme.chatSendButtonStyle}
                chromeStyle={osTheme.chatChromeStyle}
                acnh={acnh}
                actionsContent={
                    <div role="group" aria-label="群聊功能面板" className="p-4 short:py-3 grid grid-cols-4 gap-x-2 gap-y-5 short:gap-y-2">
                        <button data-chat-action="image" onClick={() => fileInputRef.current?.click()} className="sully-chat-action flex flex-col items-center gap-2 active:scale-95 transition-transform text-slate-600">
                            <div className="sully-chat-action-icon w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border bg-pink-50 text-pink-400 border-pink-100">
                                <ImageIcon className="w-6 h-6" weight="bold" />
                            </div>
                            <span className="sully-chat-action-label text-xs font-bold">相册</span>
                        </button>

                        <button data-chat-action="red-packet" onClick={() => { setModalType('transfer'); setShowPanel('none'); trackEvent('打开发红包面板'); }} className="sully-chat-action flex flex-col items-center gap-2 active:scale-95 transition-transform text-slate-600">
                            <div className="sully-chat-action-icon w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border bg-orange-50 text-orange-400 border-orange-100">
                                <Money className="w-6 h-6" weight="bold" />
                            </div>
                            <span className="sully-chat-action-label text-xs font-bold">红包</span>
                        </button>

                        <button data-chat-action="games" onClick={() => { setModalType('games'); setShowPanel('none'); trackEvent('打开群小游戏'); }} className="sully-chat-action flex flex-col items-center gap-2 active:scale-95 transition-transform text-slate-600">
                            <span className="sully-chat-action-icon w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border bg-amber-50 text-amber-700 border-amber-100"><DiceFive className="w-6 h-6" weight="bold" /></span>
                            <span className="sully-chat-action-label text-xs font-bold">小游戏</span>
                        </button>

                        <button data-chat-action="settings" onClick={openGroupSettings} className="sully-chat-action flex flex-col items-center gap-2 active:scale-95 transition-transform text-slate-600">
                            <div className="sully-chat-action-icon w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border bg-violet-50 text-violet-500 border-violet-100">
                                <GearSix className="w-6 h-6" weight="bold" />
                            </div>
                            <span className="sully-chat-action-label text-xs font-bold">群设置</span>
                        </button>

                        <button data-chat-action="reroll"
                            onClick={() => { if (canReroll) { setShowPanel('none'); handleReroll(); } }}
                            disabled={!canReroll}
                            className={`sully-chat-action flex flex-col items-center gap-2 active:scale-95 transition-transform ${canReroll ? 'text-slate-600' : 'text-slate-300 opacity-50'}`}
                        >
                            <div className={`sully-chat-action-icon w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${canReroll ? 'bg-emerald-50 text-emerald-400 border-emerald-100' : 'bg-slate-50 text-slate-300 border-slate-100'}`}>
                                <ArrowsClockwise className="w-6 h-6" weight="bold" />
                            </div>
                            <span className="sully-chat-action-label text-xs font-bold">重新生成</span>
                        </button>

                        {/* 和私聊一样只留一个「聊天装扮」入口，白框和提示音是面板里的两个分类 */}
                        <button data-chat-action="decoration" onClick={() => { setModalType('chrome-css'); setDecorationCollapsed(false); setShowPanel('none'); trackEvent('打开群聊装扮'); }} className="sully-chat-action flex flex-col items-center gap-2 active:scale-95 transition-transform text-slate-600">
                            <div className="sully-chat-action-icon w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border bg-sky-50 text-sky-500 border-sky-100">
                                <PaintBrush className="w-6 h-6" weight="bold" />
                            </div>
                            <span className="sully-chat-action-label text-xs font-bold">聊天装扮</span>
                        </button>

                        <button data-chat-action="records" onClick={() => handlePanelAction('export-chat')} className="sully-chat-action flex flex-col items-center gap-2 active:scale-95 transition-transform text-slate-600">
                            <div className="sully-chat-action-icon w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border bg-slate-50 border-slate-200">
                                <BookOpenText className="w-6 h-6" weight="bold" />
                            </div>
                            <span className="sully-chat-action-label text-xs font-bold">聊天记录管理</span>
                        </button>

                        {/* HTML 模式：tap 切换开关；右键/长按打开自定义提示词（交互对齐私聊） */}
                        <button data-chat-action="html"
                            onClick={() => {
                                if (!activeGroup) return;
                                const next = !activeGroup.htmlModeEnabled;
                                updateGroup(activeGroup.id, { htmlModeEnabled: next });
                                setActiveGroup({ ...activeGroup, htmlModeEnabled: next });
                                addToast(next ? 'HTML 模式已开启' : 'HTML 模式已关闭', 'info');
                                trackEvent('开启群聊 HTML 模式', { state: next ? 'on' : 'off' });
                            }}
                            onContextMenu={(e) => { e.preventDefault(); setTempHtmlPrompt(activeGroup?.htmlModeCustomPrompt || ''); setModalType('html-prompt'); setShowPanel('none'); }}
                            className="sully-chat-action flex flex-col items-center gap-2 active:scale-95 transition-transform text-slate-600 relative"
                        >
                            <div className={`sully-chat-action-icon w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border relative ${activeGroup?.htmlModeEnabled ? 'bg-fuchsia-100 text-fuchsia-600 border-fuchsia-200' : 'bg-fuchsia-50 text-fuchsia-500 border-fuchsia-100'}`}>
                                <Code className="w-6 h-6" weight="bold" />
                                {activeGroup?.htmlModeEnabled && <span className="sully-chat-badge-dot absolute -top-1 -right-1 w-3 h-3 rounded-full bg-fuchsia-500 border-2 border-white" />}
                            </div>
                            <span className="sully-chat-action-label text-xs font-bold">{activeGroup?.htmlModeEnabled ? 'HTML已开' : 'HTML模式'}</span>
                        </button>
                    </div>

                }
            />
            </div>
            {/* .sully-chat-root 仅包裹群聊舞台；对话框与底部面板挂载在舞台外，避免白框顶层规则继承进系统界面。 */}

            {voiceDialogueLines && <DialogueVoicePanel lines={voiceDialogueLines} apiConfig={apiConfig} onClose={() => setVoiceDialogueLines(null)} />}

            {/* --- Modals --- */}
            {modalType === 'games' && activeGroup && <GroupMiniGames key={activeGroup.id} group={activeGroup}
                characters={characters} user={userProfile} apiConfig={apiConfig} onClose={() => setModalType('none')}
                onPublish={async (recap, roundId) => {
                    await saveGroupGameRecap(activeGroup.id, roundId, recap);
                    markGroupMembersDirty(activeGroup.members);
                    await refreshMessages(activeGroup.id);
                }} />}

            {/* Group Settings Modal */}
            <Modal isOpen={modalType === 'settings'} title="群组设置" chatDialog="group-settings" onClose={() => setModalType('none')} footer={<button onClick={handleUpdateGroupInfo} className={`${MODAL_PRIMARY_BUTTON_CLASS} sully-chat-dialog-primary`}>保存设置</button>}>
                <div className="space-y-6">
                    {/* Header Info */}
                    <div className="flex justify-center">
                        <div onClick={() => { groupAvatarTargetRef.current = activeGroup?.id ?? null; groupAvatarPicker.open(); }} className="w-24 h-24 rounded-3xl bg-slate-100 border-2 border-dashed border-slate-300 flex items-center justify-center cursor-pointer overflow-hidden relative group hover:border-primary/50 sully-chat-dialog-avatar">
                            {activeGroup?.avatar ? <TokenImg value={activeGroup.avatar} className="w-full h-full object-cover opacity-90 group-hover:opacity-100" /> : <span className="text-xs text-slate-400 font-bold sully-chat-dialog-note">更换头像</span>}
                            <div className="absolute inset-0 bg-black/20 hidden group-hover:flex items-center justify-center text-white"><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6"><path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 0 1 5.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 0 0-1.134-.175 2.31 2.31 0 0 1-1.64-1.055l-.822-1.316a2.192 2.192 0 0 0-1.736-1.039 48.774 48.774 0 0 0-5.232 0 2.192 2.192 0 0 0-1.736 1.039l-.821 1.316Z" /><path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM18.75 10.5h.008v.008h-.008V10.5Z" /></svg></div>
                        </div>
                    </div>
                    <div>
                        <label className="text-xs font-bold text-slate-500 mb-2 block sully-chat-dialog-label">群名称</label>
                        <input value={tempGroupName} onChange={e => setTempGroupName(e.target.value)} className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 outline-none focus:bg-white focus:border-primary/40 transition-all sully-chat-dialog-input" />
                    </div>

                    {/* 和私聊设置同一种折叠分组 */}
                    <div className="space-y-3">
                        <ChatSettingsSection title="输入与发送" summary="表情联想、回车与自动回复">
                            <ChatInputSettings value={settingsInputPreferences} onChange={setSettingsInputPreferences} scope="group" />
                        </ChatSettingsSection>

                        <ChatSettingsSection title="回复生成模式" summary="导演或轮询、心象">
                            <div className="flex flex-col gap-2">
                                <div
                                    onClick={() => { setTempReplyMode('director'); trackEvent('切换群聊回复生成模式', { mode: 'director' }); }}
                                    data-selected={tempReplyMode === 'director' || undefined} className={`p-3 rounded-xl border cursor-pointer transition-all ${tempReplyMode === 'director' ? 'border-primary bg-primary/10 ring-1 ring-primary' : 'border-slate-200 bg-white hover:border-slate-300'} sully-chat-dialog-choice`}
                                >
                                    <div className="text-xs font-bold text-slate-700 sully-chat-dialog-item-title">导演模式（默认）</div>
                                    <p className="text-xs text-slate-500 mt-1 leading-normal sully-chat-dialog-item-desc">一次 API 调用生成整轮群聊。速度快、节省 token，但角色偶尔可能串号。</p>
                                </div>
                                <div
                                    onClick={() => { setTempReplyMode('roundRobin'); trackEvent('切换群聊回复生成模式', { mode: 'roundRobin' }); }}
                                    data-selected={tempReplyMode === 'roundRobin' || undefined} className={`p-3 rounded-xl border cursor-pointer transition-all ${tempReplyMode === 'roundRobin' ? 'border-primary bg-primary/10 ring-1 ring-primary' : 'border-slate-200 bg-white hover:border-slate-300'} sully-chat-dialog-choice`}
                                >
                                    <div className="text-xs font-bold text-slate-700 sully-chat-dialog-item-title">轮询模式</div>
                                    <p className="text-xs text-slate-500 mt-1 leading-normal sully-chat-dialog-item-desc">每位成员各自决定是否发言及发言内容，再编排为自然的群聊顺序。更真实，且可避免串号，但速度较慢；每轮约「成员数 + 1 + 被点名人数」次请求。</p>
                                </div>
                            </div>
                            <div className="flex items-center justify-between mt-3 sully-chat-dialog-item">
                                <div className="flex-1 pr-3">
                                    <div className="text-xs font-bold text-slate-700 sully-chat-dialog-item-title">心象</div>
                                    <p className="text-xs text-slate-500 mt-0.5 leading-tight sully-chat-dialog-item-desc">跟随成员私聊中的心象开关</p>
                                </div>
                                <Switch className="sully-chat-dialog-switch" size="sm" checked={tempPsycheEnabled} onChange={next => { setTempPsycheEnabled(next); trackGroupPsycheToggle(next); }} aria-label="心象" />
                            </div>
                            <div className="flex items-center justify-between mt-3 sully-chat-dialog-item">
                                <div className="flex-1 pr-3">
                                    <div className="text-xs font-bold text-slate-700 sully-chat-dialog-item-title">译文</div>
                                    <p className="text-xs text-slate-500 mt-0.5 leading-tight sully-chat-dialog-item-desc">跟随成员私聊中的消息翻译</p>
                                </div>
                                <Switch className="sully-chat-dialog-switch" size="sm" checked={tempTranslationEnabled} onChange={next => { setTempTranslationEnabled(next); trackGroupTranslationToggle(next); }} aria-label="译文" />
                            </div>
                            <div className="flex items-center justify-between mt-3 sully-chat-dialog-item">
                                <div className="flex-1 pr-3">
                                    <div className="text-xs font-bold text-slate-700 sully-chat-dialog-item-title">语音</div>
                                    <p className="text-xs text-slate-500 mt-0.5 leading-tight sully-chat-dialog-item-desc">跟随成员的语音消息开关</p>
                                </div>
                                <Switch className="sully-chat-dialog-switch" size="sm" checked={tempVoiceEnabled} onChange={next => { setTempVoiceEnabled(next); trackGroupVoiceToggle(next); }} aria-label="语音" />
                            </div>
                        </ChatSettingsSection>

                        <ChatSettingsSection title="群友" summary={(() => { const count = tempNpcs.filter(npc => !npc.removedAt && npc.name.trim()).length; return count ? `${count} 位` : '暂无群友'; })()}>
                            <GroupNpcEditor npcs={tempNpcs} onChange={setTempNpcs} groupName={tempGroupName || activeGroup?.name || ''}
                                members={characters.filter(c => activeGroup?.members.includes(c.id))} />
                        </ChatSettingsSection>

                        <ChatSettingsSection title="气泡外观" summary="成员独立气泡与我的气泡">
                            <div className="flex items-center justify-between mb-3 sully-chat-dialog-item">
                                <div className="flex-1 pr-3">
                                    <div className="text-xs font-bold text-slate-700 sully-chat-dialog-item-title">成员独立气泡</div>
                                    <p className="text-xs text-slate-500 mt-0.5 leading-normal sully-chat-dialog-item-desc">开启后每位成员完整沿用其私聊气泡主题（AI 侧，包含自定义 CSS 与装饰）；关闭则全员统一。</p>
                                </div>
                                <Switch className="sully-chat-dialog-switch" size="sm" checked={tempMemberBubbleIndependent} onChange={next => setTempMemberBubbleIndependent(next)} aria-label="成员独立气泡" />
                            </div>
                            <div className="text-xs font-bold text-slate-700 mb-2 sully-chat-dialog-label">我的气泡</div>
                            <OverflowRow className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                                {[{ id: '', name: '默认·紫', color: PRESET_THEME_GROUP.user.backgroundColor },
                                  ...Object.values(PRESET_THEMES).map(t => ({ id: t.id, name: t.name, color: t.user.backgroundColor })),
                                  ...customThemes.map(t => ({ id: t.id, name: `${t.name} (DIY)`, color: t.user.backgroundColor }))].map(opt => (
                                    <button
                                        key={opt.id || '_default'}
                                        onClick={() => setTempUserBubbleThemeId(opt.id)}
                                        data-selected={tempUserBubbleThemeId === opt.id || undefined} className={`shrink-0 px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all ${tempUserBubbleThemeId === opt.id ? 'border-primary bg-primary/10 ring-1 ring-primary text-primary-text' : 'border-slate-200 bg-white text-slate-500'} sully-chat-dialog-choice`}
                                    >
                                        <span className="w-3.5 h-3.5 rounded-full border border-black/10" style={{ backgroundColor: opt.color }} />
                                        {opt.name}
                                    </button>
                                ))}
                            </OverflowRow>
                        </ChatSettingsSection>

                        <ChatSettingsSection title="上下文" summary="上下文条数、近期群活动与成员时间线">
                            <div>
                                <label className="text-xs font-bold text-slate-500 mb-2 block sully-chat-dialog-label">AI 上下文条数 ({contextLimit})</label>
                                <input type="range" min="20" max="5000" step="10" value={contextLimit} onChange={e => { const v = parseInt(e.target.value); setContextLimit(v); localStorage.setItem('groupchat_context_limit', String(v)); }} className="w-full h-2 bg-slate-200 rounded-full appearance-none accent-primary sully-chat-dialog-slider" />
                                <div className="flex justify-between text-[11px] text-slate-500 mt-1 sully-chat-dialog-note"><span>20 (省流)</span><span>5000 (超长记忆)</span></div>
                                <p className="text-xs text-slate-500 mt-1 leading-normal sully-chat-dialog-desc">角色每次发言时参考多少条群聊历史。条数越多越连贯，但速度越慢、消耗的 token 越多。</p>
                            </div>

                            <div>
                                <label className="text-xs font-bold text-slate-500 mb-2 block sully-chat-dialog-label">私聊里"近期群活动"取条数 ({tempPrivateContextCap})</label>
                                <input type="range" min="20" max="500" step="10" value={tempPrivateContextCap} onChange={e => setTempPrivateContextCap(parseInt(e.target.value))} className="w-full h-2 bg-slate-200 rounded-full appearance-none accent-primary sully-chat-dialog-slider" />
                                <div className="flex justify-between text-[11px] text-slate-500 mt-1 sully-chat-dialog-note"><span>20 (省流)</span><span>500 (完整)</span></div>
                                <p className="text-xs text-slate-500 mt-1 leading-normal sully-chat-dialog-desc">本群成员在自己的私聊里，最多看到本群最近多少条消息作为"近期群活动"上下文。</p>
                            </div>

                            <div>
                                <label className="text-xs font-bold text-slate-500 mb-2 block sully-chat-dialog-label">成员互动时间线条数 ({tempMemberTimelineCap})</label>
                                <input type="range" min="20" max="200" step="10" value={tempMemberTimelineCap} onChange={e => setTempMemberTimelineCap(parseInt(e.target.value))} className="w-full h-2 bg-slate-200 rounded-full appearance-none accent-primary sully-chat-dialog-slider" />
                                <div className="flex justify-between text-[11px] text-slate-500 mt-1 sully-chat-dialog-note"><span>20 (省流)</span><span>200 (完整)</span></div>
                                <p className="text-xs text-slate-500 mt-1 leading-normal sully-chat-dialog-desc">群里发言时，每位成员参考的"私聊+群聊合并时间线"条数。这条时间线让角色在群里的感情与私聊衔接。</p>
                            </div>

                        </ChatSettingsSection>

                        {/* 公共话题盒：一次总结，全群共享，并在成盒时送达所有成员私聊。 */}
                        <ChatSettingsSection title="群聊总结 · 公共话题盒" summary={`${activeGroup?.topicBoxes?.length || 0} 个盒子`}>
                            <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1.5">
                                {([
                                    { id: 'auto' as const, title: '自动整理', desc: '满100条自动成盒' },
                                    { id: 'manual' as const, title: '手动整理', desc: '仅在点击时成盒' },
                                ]).map(option => {
                                    const active = (activeGroup?.topicArchiveMode || 'auto') === option.id;
                                    return (
                                        <button key={option.id} onClick={async () => {
                                            if (!activeGroup) return;
                                            await updateGroup(activeGroup.id, { topicArchiveMode: option.id });
                                            patchActiveGroup(activeGroup.id, { topicArchiveMode: option.id });
                                            trackEvent('切换群聊总结整理方式', { mode: option.id });
                                        }} data-selected={active || undefined} className={`rounded-xl px-3 py-2.5 text-left transition-all ${active ? 'bg-white shadow-sm ring-1 ring-primary/20' : 'text-slate-400'} sully-chat-dialog-choice`}>
                                            <div className={`text-xs font-bold ${active ? 'text-primary-text' : 'text-slate-500'} sully-chat-dialog-item-title`}>{option.title}</div>
                                            <div className="text-xs text-slate-500 mt-0.5 sully-chat-dialog-item-desc">{option.desc}</div>
                                        </button>
                                    );
                                })}
                            </div>
                            <div className="rounded-2xl border border-primary/20 bg-primary/5 p-3.5 space-y-2 sully-chat-dialog-callout">
                                <p className="text-xs font-bold text-primary-text sully-chat-dialog-section-title">一份总结，全群共同记住</p>
                                <p className="text-xs leading-5 text-slate-500 sully-chat-dialog-desc">
                                    最近 {GROUP_TOPIC_HOT_ZONE} 条始终保留原文；更早的记录累计 {GROUP_TOPIC_BUFFER_THRESHOLD} 条后{(activeGroup?.topicArchiveMode || 'auto') === 'auto' ? '自动整理' : '等待你手动整理'}成公共话题盒。
                                    话题盒仅属于本群，同时会作为卡片发送至每位成员的私聊，之后可被各自的私聊上下文与归档正常理解。
                                </p>
                                <div className="flex items-center justify-between rounded-xl bg-white/70 px-3 py-2 text-[11px] sully-chat-dialog-item">
                                    <span className="text-slate-500 sully-chat-dialog-label">热区以前待整理</span>
                                    <span className={`font-bold ${topicPendingCount >= GROUP_TOPIC_BUFFER_THRESHOLD ? 'text-amber-700' : 'text-slate-500'} sully-chat-dialog-value`}>{topicPendingCount} / {GROUP_TOPIC_BUFFER_THRESHOLD} 条</span>
                                </div>
                            </div>

                            <div className="bg-white border border-slate-100 rounded-2xl p-3 flex items-center gap-3 sully-chat-dialog-callout">
                                <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center sully-chat-dialog-icon">✦</div>
                                <div>
                                    <div className="text-xs font-bold text-slate-600 sully-chat-dialog-section-title">内置 · 群聊共同记忆总结</div>
                                    <p className="text-xs text-slate-500 mt-0.5 leading-5 sully-chat-dialog-desc">总结机会读取全体成员的简介、核心设定、世界观、写作人格与核心记忆，不再复用私聊归档风格。</p>
                                </div>
                            </div>

                            <button onClick={() => { void createNextGroupTopicBox(true); trackEvent('手动整理群话题盒'); }} disabled={isSummarizing || topicPendingCount === 0} className={`w-full py-3 rounded-2xl border font-bold text-xs flex items-center justify-center gap-2 ${isSummarizing || topicPendingCount === 0 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-primary-fill border-primary-fill text-on-primary'} sully-chat-dialog-primary`}>
                                立即整理当前可归档内容
                            </button>
                            <GenerationStatus className="sully-chat-generation" generation={topicArchive} layout="inline" onRetry={() => void createNextGroupTopicBox(true)} />

                            <div className="space-y-2">
                                {(activeGroup?.topicBoxes || []).slice().reverse().map(box => {
                                    const editing = editingTopicBoxId === box.id;
                                    return (
                                        <div key={box.id} className="rounded-2xl border border-slate-100 bg-white p-3 shadow-sm sully-chat-dialog-item">
                                            {editing ? (
                                                <div className="space-y-2">
                                                    <input value={topicTitleDraft} onChange={e => setTopicTitleDraft(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 placeholder:text-slate-400 sully-chat-dialog-input" placeholder="话题盒标题" />
                                                    <textarea value={topicSummaryDraft} onChange={e => setTopicSummaryDraft(e.target.value)} className="w-full min-h-28 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 leading-5 resize-y sully-chat-dialog-input" placeholder="共同回忆总结" />
                                                    <div className="flex gap-2">
                                                        <button onClick={() => setEditingTopicBoxId(null)} className="flex-1 py-2 rounded-xl bg-slate-100 text-slate-500 text-xs font-bold sully-chat-dialog-secondary">取消</button>
                                                        <button onClick={() => void saveTopicBoxEdit(box.id)} className="flex-1 py-2 rounded-xl bg-primary-fill text-on-primary text-xs font-bold sully-chat-dialog-primary">保存并同步卡片</button>
                                                    </div>
                                                </div>
                                            ) : (
                                                <>
                                                    <div className="flex items-start gap-2">
                                                        <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center shrink-0 sully-chat-dialog-icon">💬</div>
                                                        <div className="flex-1 min-w-0">
                                                            <div className="text-xs font-bold text-slate-700 sully-chat-dialog-item-title">{box.title}</div>
                                                            <GroupTopicDate box={box} />
                                                            <div className="text-[11px] text-slate-500 mt-0.5 sully-chat-dialog-note">{box.messageCount} 条原文 · 归档于 {new Date(box.createdAt).toLocaleDateString('zh-CN')}</div>
                                                        </div>
                                                    </div>
                                                    <p className="mt-2.5 text-xs leading-5 text-slate-600 whitespace-pre-wrap sully-chat-dialog-desc">{box.summary}</p>
                                                    <div className="mt-3 flex gap-2 justify-end">
                                                        <button onClick={() => { setEditingTopicBoxId(box.id); setTopicTitleDraft(box.title); setTopicSummaryDraft(box.summary); }} className="relative before:absolute before:content-[''] before:-inset-y-1.5 before:inset-x-0 px-3 py-1.5 rounded-lg bg-primary/10 text-primary-text text-xs font-bold sully-chat-dialog-action">修改</button>
                                                        <button onClick={() => void deleteTopicBox(box.id)} className="relative before:absolute before:content-[''] before:-inset-y-1.5 before:inset-x-0 px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold sully-chat-dialog-danger">删除</button>
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    );
                                })}
                                {(activeGroup?.topicBoxes?.length || 0) === 0 && (
                                    <div className="rounded-2xl border border-dashed border-slate-200 px-4 py-5 text-center text-xs text-slate-500 sully-chat-dialog-note">当前聊天仍在近期热区内。内容达到一定数量后，将自动生成首个公共话题盒。</div>
                                )}
                            </div>
                        </ChatSettingsSection>

                        <ChatSettingsSection title="聊天记录" summary="查找聊天记录">
                            <button type="button" onClick={() => { setModalType('none'); setSearchPage('open'); }} className="w-full rounded-2xl border border-slate-200 bg-slate-50 py-3 text-xs font-bold text-slate-600 sully-chat-dialog-secondary">查找聊天记录</button>
                        </ChatSettingsSection>

                        <ChatSettingsSection title="危险区域" summary="清空、按范围清理与解散群聊">
                            <div className="flex items-center justify-between gap-3 mb-3 sully-chat-dialog-item">
                                <span className="text-xs text-slate-600 sully-chat-dialog-item-title">清空时保留最后 10 条记录（维持语境）</span>
                                <Switch className="sully-chat-dialog-switch" size="sm" checked={preserveContext} onChange={next => setPreserveContext(next)} aria-label="清空时保留最后 10 条记录" />
                            </div>

                            <div className="flex gap-2">
                                <button onClick={handleClearHistory} className="flex-1 py-3 bg-red-50 text-red-500 font-bold rounded-2xl border border-red-100 active:scale-95 transition-transform flex items-center justify-center gap-2 text-xs sully-chat-dialog-danger">
                                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 sully-chat-dialog-icon"><path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" /></svg>
                                    清空聊天
                                </button>
                                <button onClick={() => { if(activeGroup) handleDeleteGroup(activeGroup.id); }} className="flex-1 py-3 text-white bg-red-500 hover:bg-red-600 rounded-2xl text-xs font-bold transition-colors shadow-lg shadow-red-200 sully-chat-dialog-danger">解散群聊</button>
                            </div>
                            <button type="button" onClick={() => { setModalType('none'); setShowHistoryCleanup(true); }} className="mt-2 w-full rounded-2xl border border-red-100 bg-red-50 py-3 text-xs font-bold text-red-600 sully-chat-dialog-danger">清理指定范围 / 保留最近 N 条</button>
                        </ChatSettingsSection>
                    </div>
                </div>
            </Modal>

            {/* Message Options Modal */}
            <Modal isOpen={modalType === 'message-options'} title="消息操作" chatDialog="message-options" onClose={() => { setModalType('none'); setSelectedMessage(null); }}>
                <div className="space-y-3">
                    {/* 项目、顺序和叫法跟私聊的长按菜单一致（私聊独有的对话校准、转换语音不在群聊里）。 */}
                    <button onClick={handleEnterSelectionMode} className="w-full py-3 bg-slate-50 text-slate-700 font-medium rounded-2xl active:bg-slate-100 transition-colors flex items-center justify-center gap-2 sully-chat-dialog-item" data-chat-dialog-item="select">
                        多选
                    </button>
                    <button
                        onClick={() => {
                            if (selectedMessage) setReplyTarget(selectedMessage);
                            setModalType('none');
                            setSelectedMessage(null);
                        }}
                        className="w-full py-3 bg-slate-50 text-slate-700 font-medium rounded-2xl active:bg-slate-100 transition-colors flex items-center justify-center gap-2 sully-chat-dialog-item" data-chat-dialog-item="reply"
                    >
                        引用 / 回复
                    </button>
                    {selectedMessage?.type === 'text' && (
                        <button onClick={handleStartEditMessage} className="w-full py-3 bg-slate-50 text-slate-700 font-medium rounded-2xl active:bg-slate-100 transition-colors flex items-center justify-center gap-2 sully-chat-dialog-item" data-chat-dialog-item="edit">
                            编辑内容
                        </button>
                    )}
                    {selectedMessage?.type === 'text' && (
                        <button onClick={handleCopyMessage} className="w-full py-3 bg-slate-50 text-slate-700 font-medium rounded-2xl active:bg-slate-100 transition-colors flex items-center justify-center gap-2 sully-chat-dialog-item" data-chat-dialog-item="copy">
                            复制文字
                        </button>
                    )}
                    {selectedMessage && (() => {
                        const favorited = favoriteIds.has(contentFavoriteIdForMessage(selectedMessage));
                        return (
                            <button onClick={() => { void handleToggleFavorite(); }} className={`w-full py-3 font-medium rounded-2xl transition-colors flex items-center justify-center gap-2 ${favorited ? 'bg-slate-50 text-primary active:bg-slate-100' : 'bg-slate-50 text-slate-700 active:bg-slate-100'} sully-chat-dialog-item`} data-chat-dialog-item="favorite">
                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill={favorited ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.5} className="w-4 h-4 sully-chat-dialog-icon"><path strokeLinecap="round" strokeLinejoin="round" d="m11.48 3.499-2.13 4.316-4.763.692c-.963.14-1.348 1.323-.651 2.002l3.447 3.36-.814 4.744c-.165.96.842 1.691 1.703 1.238L12.532 17.6l4.26 2.24c.862.453 1.869-.278 1.704-1.238l-.814-4.744 3.447-3.36c.697-.679.312-1.862-.651-2.002l-4.763-.692-2.13-4.316c-.43-.873-1.675-.873-2.105.011Z" /></svg>
                                {favorited
                                    ? (selectedMessage.type === 'image' ? '取消收藏图片' : '取消收藏聊天消息')
                                    : (selectedMessage.type === 'image' ? '收藏图片' : '收藏聊天消息')}
                            </button>
                        );
                    })()}
                    <button onClick={handleDeleteSingleMessage} className="w-full py-3 bg-red-50 text-red-500 font-medium rounded-2xl active:bg-red-100 transition-colors flex items-center justify-center gap-2 sully-chat-dialog-item" data-chat-dialog-item="delete">
                        删除消息
                    </button>
                </div>
            </Modal>

            {/* Edit Message Modal */}
            <Modal
                isOpen={modalType === 'edit-message'} title="编辑内容" chatDialog="edit-message" onClose={() => { setModalType('none'); setSelectedMessage(null); }}
                footer={<button onClick={confirmEditMessage} className={`${MODAL_PRIMARY_BUTTON_CLASS} sully-chat-dialog-primary`}>保存</button>}
            >
                <textarea
                    value={editContent}
                    onChange={e => setEditContent(e.target.value)}
                    className="w-full h-32 bg-slate-100 rounded-2xl p-4 resize-none focus:ring-1 focus:ring-primary/20 transition-all text-sm text-slate-800 leading-relaxed sully-chat-dialog-input"
                />
            </Modal>

            {/* Transfer Modal — 红包 2.0：拼手气 / 专属 */}
            <Modal isOpen={modalType === 'transfer'} title="发送红包" chatDialog="red-packet" onClose={() => setModalType('none')} footer={<button onClick={handleSendPacket} className={`${MODAL_PRIMARY_BUTTON_CLASS} sully-chat-dialog-primary`}>塞进红包</button>}>
                <div className="space-y-4">
                    {/* Tab 切换 */}
                    <SegmentedControl
                        options={[{ value: 'lucky', label: '拼手气' }, { value: 'direct', label: '专属' }]}
                        value={packetTab}
                        onChange={setPacketTab}
                        aria-label="红包类型" className="sully-chat-dialog-choice-group" optionClassName="sully-chat-dialog-choice"
                    />

                    <div className="text-center py-2 animate-bounce"><img src={twemojiUrl('1f9e7')} alt="red envelope" className="w-12 h-12 mx-auto sully-chat-dialog-icon" /></div>

                    <TransferAmountInput value={transferAmount} onChange={setTransferAmount} label={packetTab === 'lucky' ? '总金额' : '金额'} autoFocus />

                    {packetTab === 'lucky' ? (
                        <div>
                            <label className="text-xs font-bold text-slate-500 mb-1.5 block sully-chat-dialog-label">份数（随机金额）</label>
                            <input type="text" inputMode="numeric" value={packetShares} onChange={e => setPacketShares(e.target.value.replace(/\D/g, ''))} className="w-full px-5 py-3 bg-slate-100 rounded-2xl text-lg font-bold outline-none text-slate-800 sully-chat-dialog-input" />
                        </div>
                    ) : (
                        <div>
                            <label className="text-xs font-bold text-slate-500 mb-1.5 block sully-chat-dialog-label">接收人（仅 TA 可领取）</label>
                            <div className="grid grid-cols-4 gap-2 max-h-36 overflow-y-auto pr-1">
                                {(activeGroup?.members || []).map(mid => {
                                    const c = characters.find(ch => ch.id === mid);
                                    if (!c) return null;
                                    return (
                                        <div key={mid} onClick={() => setPacketTargetId(mid)} data-selected={packetTargetId === mid || undefined} className={`flex flex-col items-center gap-1 p-2 rounded-xl border transition-all cursor-pointer ${packetTargetId === mid ? 'border-primary bg-primary/10 ring-1 ring-primary' : 'border-slate-100 bg-white hover:border-slate-300'} sully-chat-dialog-choice`}>
                                            <TokenImg value={c.avatar} className="w-10 h-10 rounded-full object-cover sully-chat-dialog-avatar" />
                                            <span className="text-[10px] text-slate-600 truncate w-full text-center font-medium sully-chat-dialog-item-title">{c.name}</span>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    <input value={packetNote} onChange={e => setPacketNote(e.target.value)} placeholder="恭喜发财（祝福语，选填）" className="w-full px-4 py-3 bg-slate-100 rounded-2xl text-sm outline-none text-slate-700 placeholder:text-slate-300 sully-chat-dialog-input" />
                </div>
            </Modal>

            {/* Packet Detail Modal — 领取明细 + 用户抢/收/退 */}
            <Modal isOpen={modalType === 'packet-detail'} title="红包详情" chatDialog="red-packet-detail" onClose={() => { setModalType('none'); setSelectedPacketId(null); }}>
                {(() => {
                    const pMsg = messages.find(m => m.id === selectedPacketId);
                    const meta = pMsg?.metadata as GroupPacketMeta | undefined;
                    if (!pMsg || !meta?.packet) return <div className="text-center text-xs text-slate-400 py-6 sully-chat-dialog-note">该红包的数据已丢失</div>;
                    const status = effectivePacketStatus(meta, Date.now());
                    const senderName = pMsg.role === 'user' ? userProfile.name : nameOf(pMsg.charId);
                    const userClaimed = meta.claims.some(c => c.claimantId === 'user');
                    const canGrabLucky = meta.packetType === 'lucky' && status === 'pending' && !userClaimed;
                    const canResolveDirect = meta.packetType === 'direct' && status === 'pending' && meta.targetId === 'user';
                    return (
                        <div className="space-y-4">
                            <div className="text-center">
                                <div className="text-4xl mb-1 sully-chat-dialog-icon">🧧</div>
                                <div className="font-bold text-slate-800 sully-chat-dialog-section-title">{senderName} 的{meta.packetType === 'lucky' ? '拼手气' : '专属'}红包</div>
                                <div className="text-xs text-slate-500 mt-1 sully-chat-dialog-desc">「{meta.note}」</div>
                                <div className="text-2xl font-black text-orange-500 mt-2 sully-chat-dialog-value">¥{meta.totalAmount}</div>
                                {meta.packetType === 'lucky' && (
                                    <div className="text-[11px] text-slate-500 mt-1 sully-chat-dialog-note">共 {meta.shares} 份 · 已领 {meta.claims.length} 份{status === 'expired' ? ' · 已过期' : ''}</div>
                                )}
                                {meta.packetType === 'direct' && (
                                    <div className="text-[11px] text-slate-500 mt-1 sully-chat-dialog-note">发给 {nameOf(meta.targetId || '')} · {status === 'pending' ? '待领取' : status === 'done' ? '已收下' : status === 'returned' ? '已退回' : '已过期'}</div>
                                )}
                            </div>

                            {meta.claims.length > 0 && (
                                <div className="space-y-2 max-h-44 overflow-y-auto">
                                    {meta.claims.map((c, i) => {
                                        const avatar = c.claimantId === 'user' ? userProfile.avatar : characters.find(ch => ch.id === c.claimantId)?.avatar;
                                        return (
                                            <div key={i} className="flex items-center gap-3 bg-slate-50 rounded-xl px-3 py-2 sully-chat-dialog-item">
                                                <TokenImg value={avatar} className="w-8 h-8 rounded-full object-cover sully-chat-dialog-avatar" />
                                                <div className="flex-1 min-w-0">
                                                    <div className="text-xs font-bold text-slate-700 truncate sully-chat-dialog-item-title">{nameOf(c.claimantId)}</div>
                                                    <div className="text-[11px] text-slate-500 sully-chat-dialog-time">{new Date(c.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
                                                </div>
                                                <div className="text-sm font-black text-orange-500 sully-chat-dialog-value">¥{c.amount}</div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            {canGrabLucky && (
                                <button onClick={() => handleUserPacketAction(pMsg, 'claim')} className="w-full py-3 bg-gradient-to-r from-orange-500 to-rose-500 text-white font-bold rounded-2xl shadow-lg shadow-orange-200 active:scale-95 transition-transform sully-chat-dialog-primary">
                                    抢红包
                                </button>
                            )}
                            {canResolveDirect && (
                                <div className="flex gap-2">
                                    <button onClick={() => handleUserPacketAction(pMsg, 'claim')} className="flex-1 py-3 bg-orange-500 text-white font-bold rounded-2xl shadow-lg shadow-orange-200 active:scale-95 transition-transform sully-chat-dialog-primary">收下</button>
                                    <button onClick={() => handleUserPacketAction(pMsg, 'return')} className="flex-1 py-3 bg-slate-100 text-slate-600 font-bold rounded-2xl active:scale-95 transition-transform sully-chat-dialog-secondary">退回</button>
                                </div>
                            )}
                        </div>
                    );
                })()}
            </Modal>

            {/* 群聊装扮：沿用私聊装扮面板（ChatDecorationPanel）的外壳和分类页签。白框和声音写到本群、叠加在全局之上；
                群没有自己的布局字段，布局页直接改全局默认（ChatLayoutSettings 本来就只读写全局主题）。
                气泡、背景、心象按角色存，群里不搬，见 docs/group-chat.md「入口与操作」。 */}
            {activeGroup && (modalType === 'chrome-css' || modalType === 'chrome-sound' || modalType === 'chrome-layout') && (() => {
                const applyGroup = (patch: Partial<GroupProfile>) => { updateGroup(activeGroup.id, patch); setActiveGroup({ ...activeGroup, ...patch }); };
                const boundSound = parseWhiteboxSound(activeGroup.chromeCustomCss);
                const isBound = !!activeGroup.chatSoundBound || !!boundSound;
                const curSound: WhiteboxSound | null = isBound ? boundSound : (activeGroup.chatSound || null);
                const changeSound = (next: WhiteboxSound | null) => {
                    if (isBound) applyGroup({ chromeCustomCss: upsertWhiteboxSound(activeGroup.chromeCustomCss || '', next), chatSound: undefined });
                    else applyGroup({ chatSound: next || undefined });
                };
                const changeBound = (bound: boolean) => {
                    if (bound) applyGroup({ chromeCustomCss: upsertWhiteboxSound(activeGroup.chromeCustomCss || '', curSound), chatSound: undefined, chatSoundBound: true });
                    else applyGroup({ chromeCustomCss: stripWhiteboxSoundDirective(activeGroup.chromeCustomCss || ''), chatSound: curSound || undefined, chatSoundBound: false });
                };
                const tab = modalType;
                return createPortal(
                    <>
                        {/* 「看效果」：收起面板看群聊本身，和私聊装扮面板同一套类名 */}
                        {decorationCollapsed && <button type="button" className="chat-decoration-return" onClick={() => setDecorationCollapsed(false)}>返回装扮</button>}
                        <aside className={`chat-decoration ${decorationCollapsed ? 'is-collapsed' : ''}`} aria-label="群聊装扮">
                            <header className="chat-decoration-heading">
                                <div><small>{activeGroup.name}</small><h2>装扮</h2></div>
                                <div className="chat-decoration-tools">
                                    <button type="button" onClick={() => setDecorationCollapsed(!decorationCollapsed)}>{decorationCollapsed ? '展开' : '看效果'}</button>
                                    <button type="button" className="!bg-primary-fill" onClick={() => setModalType('none')}>完成</button>
                                </div>
                            </header>
                            {!decorationCollapsed && <>
                            <p className="chat-decoration-summary">{tab === 'chrome-layout' ? '布局跟随全局默认，未单独调整布局的私聊也会随之改变。' : '仅对本群生效，叠加在全局设置之上。'}</p>
                            <nav className="chat-decoration-tabs" aria-label="装扮分类">
                                <button type="button" aria-pressed={tab === 'chrome-layout'} onClick={() => setModalType('chrome-layout')}>布局</button>
                                <button type="button" aria-pressed={tab === 'chrome-sound'} onClick={() => setModalType('chrome-sound')}>声音</button>
                                <button type="button" aria-pressed={tab === 'chrome-css'} onClick={() => setModalType('chrome-css')}>白框</button>
                            </nav>
                            <div className="chat-decoration-body" key={tab}>
                                {tab === 'chrome-layout' ? (<>
                                    <h3>界面与头像</h3>
                                    <ChatLayoutSettings theme={osTheme} updateTheme={patch => { void updateTheme(patch); }} />
                                </>) : tab === 'chrome-css' ? (
                                    <ElementPickOrigin.Provider key={`pick:${pickRound}`} value={{ appId: ShortcutAppID.GroupChat, groupId: activeGroup.id, close: () => setModalType('none'), onError: message => addToast(message, 'error') }}>
                                        <ChromeCssEditor value={activeGroup.chromeCustomCss || ''} onChange={(css) => applyGroup({ chromeCustomCss: css })} />
                                    </ElementPickOrigin.Provider>
                                ) : (
                                    <WhiteboxSoundEditor
                                        sound={curSound}
                                        bound={isBound}
                                        onChangeSound={changeSound}
                                        onChangeBound={changeBound}
                                        hint="成员新发的消息成为最新一条时响一次。不设置则跟随全局提示音。"
                                    />
                                )}
                            </div>
                            </>}
                        </aside>
                        {/* 脱离 CSS 控制的救援键：id 守护，坏 CSS 也点得到（逐字复用私聊方案）；让开状态栏和通话横条 */}
                        {tab === 'chrome-css' && <>
                            <style>{`#sully-safe-reset{position:fixed!important;top:calc(var(--chrome-top, var(--safe-top, 0px)) + 6px)!important;left:50%!important;transform:translateX(-50%)!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;display:flex!important;z-index:2147483647!important;}`}</style>
                            <button
                                id="sully-safe-reset"
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    applyGroup({ chromeCustomCss: '' });
                                    addToast('已还原本群白框', 'success');
                                }}
                                style={{ padding: '7px 12px', borderRadius: 20, background: '#272537', color: '#fff', border: '1px solid #fff6', fontSize: 12 }}
                            >还原本群白框</button>
                        </>}
                    </>,
                    document.body,
                );
            })()}

            {/* 群聊记忆规则 */}
            <Modal isOpen={modalType === 'help'} title="群聊记忆规则" chatDialog="group-help" onClose={() => setModalType('none')}>
                <div className="space-y-4 text-sm text-slate-600 leading-relaxed">
                    <div className="rounded-2xl bg-primary/10 border border-primary/20 p-4 text-slate-700 sully-chat-dialog-callout">
                        角色隔天在私聊提起群里的事，可能是这轮对话用到了近期群聊或公共话题盒。保留着旧版个人群聊记忆的角色，也可能想起那些旧事。
                    </div>
                    <div>
                        <div className="font-bold text-slate-800 mb-1 sully-chat-dialog-section-title">最近群聊</div>
                        <p className="sully-chat-dialog-desc">角色生成私聊回复时，会看到自己参与群聊中的最近一段消息。记录同时带具体日期和“约 N 天前”，避免把旧消息误认成刚刚发生。</p>
                    </div>
                    <div>
                        <div className="font-bold text-slate-800 mb-1 sully-chat-dialog-section-title">公共话题盒</div>
                        <p className="sully-chat-dialog-desc">群聊积累到一定数量后，较旧内容会被压缩成群成员共享的话题盒，并进入各成员的私聊背景。因此旧话题可能在之后再次被提起。</p>
                    </div>
                    <div>
                        <div className="font-bold text-slate-800 mb-1 sully-chat-dialog-section-title">如何整理？</div>
                        <p className="sully-chat-dialog-desc">打开「群设置 → 群聊总结 · 公共话题盒」选择整理方式。已有可归档内容时，点击「立即整理当前可归档内容」即可为本群整理一次，摘要卡将发送至各成员的私聊。</p>
                    </div>
                    <div className="rounded-2xl bg-slate-50 border border-slate-100 p-4 text-xs text-slate-500 sully-chat-dialog-callout">
                        模型看到一段记录，不代表必须马上回应；是否主动提起仍会受当前话题和角色性格影响。
                    </div>
                </div>
            </Modal>

            {/* HTML 模式自定义提示词 Modal（瓦片右键/长按进入） */}
            <Modal
                isOpen={modalType === 'html-prompt'} title="HTML 模式 · 自定义提示词" chatDialog="html-prompt" onClose={() => setModalType('none')}
                footer={<button onClick={() => { if (activeGroup) { updateGroup(activeGroup.id, { htmlModeCustomPrompt: tempHtmlPrompt }); setActiveGroup({ ...activeGroup, htmlModeCustomPrompt: tempHtmlPrompt }); } setModalType('none'); addToast('已保存', 'success'); }} className="w-full py-3 bg-fuchsia-500 text-white font-bold rounded-2xl shadow-lg shadow-fuchsia-200 sully-chat-dialog-primary">保存</button>}
            >
                <div className="space-y-3">
                    <p className="text-xs text-slate-500 leading-relaxed sully-chat-dialog-desc">追加在内置 HTML 提示词之后（不覆盖）。可以写卡片风格偏好、常用配色、想要的卡片类型等。</p>
                    <textarea
                        value={tempHtmlPrompt}
                        onChange={e => setTempHtmlPrompt(e.target.value)}
                        placeholder="例如：卡片统一用暖色系、圆角 16px；多用进度条和标签组……"
                        className="w-full h-36 bg-slate-100 rounded-2xl p-4 resize-none focus:ring-1 focus:ring-fuchsia-300 transition-all text-sm text-slate-800 placeholder:text-slate-400 leading-relaxed sully-chat-dialog-input"
                    />
                </div>
            </Modal>

            {recordManagerOpen && activeGroup && <ChatRecordManager owner={{ id: activeGroup.id, group: true }} name={activeGroup.name} senderNameOf={m => nameOf(m.charId)} onClose={() => setRecordManagerOpen(false)} onImported={() => { closeHistoryWindow(); void refreshMessages(activeGroup.id); }} />}
            <ForwardTargetModal isOpen={showForwardModal} onClose={() => setShowForwardModal(false)}
                candidates={characters} characterGroups={characterGroups}
                selectedCount={selectedMsgIds.size} onPick={id => { void handleForwardToCharacter(id); }} />
            {searchPage !== 'closed' && activeGroup && <ChatHistorySearch key={`history-search:${activeGroup.id}`} scene="群聊" charId="" groupId={activeGroup.id}
                userName={userProfile.name} nameOf={m => nameOf(m.charId)} accept={m => m.type !== 'secret_note'}
                hidden={searchPage === 'away'} onClose={() => setSearchPage('closed')}
                onJump={async messageId => {
                    const focused = await focusGroupMessage(activeGroup.id, messageId);
                    if (focused) setSearchPage('away');
                    return focused;
                }} />}
            {showHistoryCleanup && activeGroup && <ChatHistoryCleanupModal key={`history-cleanup:${activeGroup.id}`}
                character={{ id: activeGroup.id, name: activeGroup.name }} group={{ nameOf }}
                onClose={() => setShowHistoryCleanup(false)} onDeleted={handleHistoryCleanupDone} />}
            {/* 按成员接表情库；角色分配只列群成员 */}
            {stickerManager && activeGroup && <StickerLibrary key={`sticker-library-${activeGroup.id}`} emojis={emojis} groups={categories}
                characters={characters} characterId={activeGroup.members[0] || ''} groupMemberIds={activeGroup.members}
                api={apiConfig} startImport={stickerManager.startImport} onClose={() => setStickerManager(null)}
                characterGroups={characterGroups}
                onVision={async (id, enabled) => { await updateCharacter(id, { stickerVision: enabled }); }}
                onChange={reloadEmojiData} />}
            {/* 名片：日程设置、小剧场、对话校准都挂在私聊里，群聊不传，名片里对应按钮不显示 */}
            {profileMember && <ChatCharacterProfile key={`profile:${profileMember.id}`} character={profileMember}
                customCss={(profileMember.chatProfileAppearance ?? osTheme.chatProfileAppearance)?.customCss}
                schedule={profileSchedule?.charId === profileMember.id ? profileSchedule : null}
                onClose={() => setProfileMemberId(null)} />}
            {groupAvatarPicker.element}
            {confirmDialog}
            {IS_IOS_PACKAGE && <SelfHarmNoticeCard view={selfHarmNotice.view} listRef={scrollRef} onExpand={selfHarmNotice.expand} onClose={selfHarmNotice.close} />}
        </div>
    );
};

export default GroupChat;
import { useAppShortcut } from '../utils/appShortcutLaunch';
import { AppID as ShortcutAppID } from '../types';
