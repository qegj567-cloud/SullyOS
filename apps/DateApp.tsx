import { hasSeenDateEntryGuide, markDateEntryGuideSeen } from '../utils/dateEntryGuide';
import { resolveDialogueApi } from '../utils/characterApi';
import { useDateMessageHistory } from '../utils/useDateMessageHistory';
import { loadCharacterContextMessages } from '../utils/chatContextRange';

import React, { useState, useEffect, useRef, useCallback, useMemo, useDeferredValue } from 'react';
import { useOS } from '../context/OSContext';
import { DB } from '../utils/db';
import { CharacterProfile, Message, AppID, DateState, DateExperienceConfig, SuspendedDate } from '../types';
import { DatePrompts, ApiMessage, extractObservation, hasObservation } from '../utils/datePrompts';
import { stripDateVoiceTranslations } from '../utils/dateVoiceText';
import { processNewMessagesWithAutoArchive } from '../utils/memoryPalace/autoArchive';
import { hasRunnableMemoryPalaceLlm, resolveMemoryPalaceLlm, type PipelineResult } from '../utils/memoryPalace/pipeline';
import { incrementDigestRound, runCognitiveDigestion } from '../utils/memoryPalace';
import { getRoomLabel } from '../utils/memoryPalace/types';
import { safeFetchJson, extractContent, type SafeFetchInit } from '../utils/safeApi';
import { isTruncatedCompletionAtOutputLimit, outputLimitTruncatedNote } from '../utils/outputLimit';
import type { ErrorAdvice } from '../utils/errorSelfCheck';
import { describeGenerationError } from '../utils/generationRuns';
import GenerationStatus from '../components/os/GenerationStatus';
import Modal, { MODAL_PRIMARY_BUTTON_CLASS } from '../components/os/Modal';
import TokenImg from '../components/os/TokenImg';
import { useLlmRetryNotice } from '../hooks/useLlmRetryNotice';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import AppLockScreen from '../components/os/AppLockScreen';
import { findAppLock, readAppLockSettings, useAppLocks } from '../utils/appLock';
import DateSession, { rebuildDateState } from '../components/date/DateSession';
import DateSettings from '../components/date/DateSettings';
import DateEntryScreen from '../components/date/DateEntryScreen';
import ObserveHUD from '../components/date/ObserveHUD';
import { dateSessionOptions, withDateExperience } from '../utils/dateExperience';
import { clearDateResumeAttempt } from '../utils/dateSessionRecovery';
import { BookOpen, Sparkle, CaretLeft, GearSix } from '@phosphor-icons/react';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL } from '../components/character/CharacterGroupFilter';
import { trimHistoryThrough } from '../utils/dateSessionHistory';
import { trackEvent } from '../utils/analytics';
import { MeetingGeneration, MeetingStoppedError } from '../utils/meetingGeneration';
import { throwIfAborted } from '../utils/abortSignal';
import {
    dateSubject, dropMeetingCloudJob, forgetLostDateReply, freezeMeetingSarPlan, generateDateReplyInCloud, readReplyBeforeTurn,
    resumeDateReplyInCloud, settlePreviousDateReply, viewMeeting, watchLateDateReplies,
    type DateCloudContext, type LandedDateReply,
} from '../utils/dateCloudGen';
import { buildDateCloudScene, setOpenMeeting } from '../utils/dateCloudScene';
import { getCloudGenJobById } from '../utils/cloudGen/registry';
import type { CloudGenJobRecord } from '../utils/cloudGen/types';
import { noticeTarget } from '../utils/noticeTarget';
import { extractDateActionChoices, type DateActionChoice } from '../utils/dateActionChoices';
import { markAmsgStateDirty, startAmsgChatPresence, stopAmsgChatPresence } from '../utils/amsgStateSync';
import { hasActiveAiTask } from '../utils/amsg2Tasks';
import { hasLifeReminderForChar } from '../utils/lifeReminderMarks';
import { collectInPersonNotices } from '../utils/amsg2TaskContext';
import { ActiveMsgStore } from '../utils/activeMsgStore';
import { AMSG_GLOBAL_CONFIG_EVENT, isAmsg2GloballyEnabled } from '../utils/amsgGlobalGate';
import { armDateLeaveReminder, startLocalDateLeaveTimer } from '../utils/dateLeaveReminder';
import { syncCloudAwayTaskFromRecent } from '../utils/awayMessage';
import StoryTheater from '../components/date/story/StoryTheater';
import { dateLaunch } from '../utils/dateLaunch';
import { getLocalDateKey } from '../utils/localDate';
import { materializeVisionDescriptions } from '../utils/visionApi';
import { shareOrDownloadFile } from '../utils/shareExport';
import { buildInPersonContinueInstruction } from '../utils/meetingContinue';
import {
    advanceSARModuleAfterReply,
    createSARModuleEventMeta,
    createSARModuleSurfaceMeta,
    getSARModuleRuntimePlan,
    parseSARModuleReply,
} from '../utils/vrWorld/sarModuleRuntime';
import {
    buildDateHistoryGroups,
    formatDateHistoryDate,
    formatDateHistoryExport,
    formatDateHistoryTime,
    makeDateHistoryFileName,
    sortMessagesChronologically,
    type DateHistoryGroup,
    type DateHistorySortOrder,
    type DateHistoryView,
} from '../utils/dateHistory';
import { dateHistoryText, filterDateHistoryGroups } from '../utils/dateHistorySearch';
import SearchField from '../components/os/SearchField';
import SearchHighlight from '../components/os/SearchHighlight';

const DateApp: React.FC = () => {
    const { closeApp, openApp, characters, activeCharacterId, setActiveCharacterId, apiConfig, addToast, updateCharacter, updateUserProfile, virtualTime, userProfile, memoryPalaceConfig, dateAutoStartCharId, consumeDateAutoStart, characterGroups, groups, realtimeConfig, suspendedDate, suspendDate, takeSuspendedDate } = useOS();
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    // 联系人被锁、设置里勾了「同时锁定见面」时只拦新开的见面：挂起恢复的那一场直接进 session，不经过 entry。
    const appLocks = useAppLocks();
    const dateLockFor = (charId: string) => readAppLockSettings().chatAlsoDate ? findAppLock(appLocks, 'chat', charId, Date.now()) : null;
    // 遮罩页盖在选人页上，不切角色、不进 entry：到期或返回后回到选人页，要重新点一次，走完整的开场初始化。
    const [blockedDateCharId, setBlockedDateCharId] = useState<string | null>(null);
    const blockedDateLock = blockedDateCharId ? findAppLock(appLocks, 'chat', blockedDateCharId, Date.now()) : null;
    useEffect(() => { if (blockedDateCharId && !blockedDateLock) setBlockedDateCharId(null); }, [blockedDateCharId, blockedDateLock]);

    // 从挂起恢复：对话中途走开时见面留在了内存里，打开见面就回到原来的画面（见 docs/date-leave-reminder.md）。
    // 打开见面的入口会把当前角色一起切回去，所以角色对不上的只能是别处另开了一场见面，那就不恢复。
    const [resumed] = useState(() => suspendedDate && suspendedDate.charId === activeCharacterId ? suspendedDate : null);
    // 页面重开后还原的那场（restoredJobId）没有台词和在途的 Promise：上一条回复读回来、接上云端任务之后才有画面。
    const [restored, setRestored] = useState<{ state: DateState } | null>(null);
    // 从登记表接回来的那一轮：上面这种，或失败原因已经写在画面上之后回复才晚到。
    const [reattached, setReattached] = useState<{ encounterId: string; pendingTurn: Promise<unknown>; kind: DateCloudContext['kind'] } | null>(null);

    // 是否由聊天「见面」按钮进入：为真时，退出见面流程回到聊天而非见面选择页/桌面。
    // 用本地 state（而非 context）承载：DateApp 切走即卸载，标记随之消失，不会泄漏到
    // 之后从桌面直接打开的见面会话里。
    const [cameFromChat, setCameFromChat] = useState(resumed?.cameFromChat ?? false);
    const [meetSurface, setMeetSurface] = useState<'companion' | 'story'>(() => dateLaunch.peek()?.surface ?? 'companion');

    // 记忆宫殿（与聊天侧共用同一套上下文：同 charId、同高水位线）
    // 见面流也需要在 AI 回复后跑一次缓冲区检查 + 自动归档，否则只有"读"没有"写"。
    const [memoryPalaceStatus, setMemoryPalaceStatus] = useState<string>('');
    const [memoryPalaceResult, setMemoryPalaceResult] = useState<PipelineResult | null>(null);
    const memoryPalaceStatusRef = useRef(memoryPalaceStatus);
    memoryPalaceStatusRef.current = memoryPalaceStatus;

    // characters ref：见面 hook 跑完后用户可能已经在 MemoryPalaceApp 里关掉了宫殿，
    // 直接闭包里的 charForHook 是回复开始时捕获的，会读到 stale memoryPalaceEnabled=true。
    const charactersRef = useRef(characters);
    charactersRef.current = characters;
    const userProfileRef = useRef(userProfile);
    userProfileRef.current = userProfile;
    const activeCharacterIdRef = useRef(activeCharacterId);
    activeCharacterIdRef.current = activeCharacterId;
    
    // Modes: 'select' -> 'peek' -> 'session' | 'settings' | 'history'
    const [mode, setMode] = useState<'select' | 'entry' | 'peek' | 'session' | 'settings' | 'history'>(resumed ? 'session' : 'select');
    // Track previous mode for Settings back navigation
    const [previousMode, setPreviousMode] = useState<'select' | 'peek'>('select');

    // 全局更新弹窗等入口可直接落到「剧情」。peek 让首次渲染就显示目标页，
    // subscribe 则覆盖 DateApp 已经打开的情况；应用后立即消费，绝不污染下次普通打开。
    useEffect(() => {
        const applyLaunchIntent = (intent: { surface: 'companion' | 'story' }) => {
            leaveCurrentEncounter();
            historyRequestRef.current++;
            setHistoryBusy(false);
            setCameFromChat(false);
            setMode('select');
            setMeetSurface(intent.surface);
            dateLaunch.consume();
        };

        const initialIntent = dateLaunch.peek();
        if (initialIntent) applyLaunchIntent(initialIntent);
        return dateLaunch.subscribe(applyLaunchIntent);
    }, []);

    // 选择页分页（6 个角色一页，横向翻页）
    const SELECT_PAGE_SIZE = 6;
    const DATE_SESSION_MESSAGE_LIMIT = 50;
    const pagerRef = useRef<HTMLDivElement>(null);
    const [selectPage, setSelectPage] = useState(0);
    const [selectGroupId, setSelectGroupId] = useState(GROUP_FILTER_ALL); // 选择页的分组筛选
    const onPagerScroll = () => {
        const el = pagerRef.current;
        if (!el || el.clientWidth === 0) return;
        const p = Math.round(el.scrollLeft / el.clientWidth);
        setSelectPage(prev => (prev === p ? prev : p));
    };
    const goSelectPage = (pi: number) => {
        const el = pagerRef.current;
        if (!el) return;
        el.scrollTo({ left: pi * el.clientWidth, behavior: 'smooth' });
    };

    const [peekStatus, setPeekStatus] = useState<string>(resumed?.peekStatus ?? '');
    const [peekLoading, setPeekLoading] = useState(false);
    const [peekFailure, setPeekFailure] = useState<ErrorAdvice | null>(null);
    const [peekChoices, setPeekChoices] = useState<DateActionChoice[]>([]);
    
    // History State
    const [historyMessages, setHistoryMessages] = useState<Message[]>([]);
    const [historyView, setHistoryView] = useState<DateHistoryView>('encounter');
    const [historySortOrder, setHistorySortOrder] = useState<DateHistorySortOrder>('newest');
    const [historyMonth, setHistoryMonth] = useState('');
    const [historyDay, setHistoryDay] = useState('');
    const [expandedHistory, setExpandedHistory] = useState<Set<string>>(new Set());
    const [historySearch, setHistorySearch] = useState('');
    const deferredHistorySearch = useDeferredValue(historySearch).trim();
    const HISTORY_PAGE = 30;
    const [historyLimit, setHistoryLimit] = useState(HISTORY_PAGE);
    const historyListRef = useRef<HTMLDivElement>(null);
    // 点了搜索结果里的一句话，等那一组展开后滚过去
    const historyJumpRef = useRef<number | null>(null);
    const historyRequestRef = useRef(0);
    useEffect(() => () => { historyRequestRef.current++; }, []);
    const [historyBusy, setHistoryBusy] = useState(false);
    // History long-press context menu
    const [historyMenuMsg, setHistoryMenuMsg] = useState<Message | null>(null);
    const [historyMenuPos, setHistoryMenuPos] = useState<{x: number, y: number}>({x: 0, y: 0});
    const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    // History edit modal
    const [historyEditMsg, setHistoryEditMsg] = useState<Message | null>(null);
    const [historyEditContent, setHistoryEditContent] = useState('');
    
    const encounterIdRef = useRef(resumed?.encounterId ?? '');
    const [openingMode, setOpeningMode] = useState<'approach' | 'invite'>(resumed?.openingMode || 'approach');
    const [experience, setExperience] = useState<DateExperienceConfig | undefined>(() => resumed?.experience && dateSessionOptions(resumed.experience));
    const [showEntryNotice, setShowEntryNotice] = useState(() => !hasSeenDateEntryGuide());
    const dismissEntryNotice = () => {
        setShowEntryNotice(false);
        markDateEntryGuideSeen();
    };
    const peekRequestRef = useRef(0);
    const peekGeneration = useRef<MeetingGeneration | null>(null);
    const enteringSessionRef = useRef(false);

    // --- NEW: Editing State lifted to here for DB sync ---
    const { messages: dateMessages, setMessages: setDateMessages, refresh: loadDateMessages,
        loadOlder: handleLoadMoreDateHistory, reachedEnd: dateHistoryReachedEnd,
        loading: dateHistoryLoading, error: dateHistoryError } = useDateMessageHistory(
            activeCharacterId || undefined, encounterIdRef.current, mode === 'session');
    const [hasSavedOpening, setHasSavedOpening] = useState(!!resumed);

    // Edit Modal State
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [editTargetMsg, setEditTargetMsg] = useState<Message | null>(null);
    const [editContent, setEditContent] = useState('');

    const char = characters.find(c => c.id === activeCharacterId);
    const retryNotice = useLlmRetryNotice(`date:${char?.id}`);
    const historyGroups = useMemo(
        () => buildDateHistoryGroups(historyMessages, historyView, historySortOrder),
        [historyMessages, historyView, historySortOrder],
    );
    const historyMonths = useMemo(() => [...new Set(historyMessages.map(message => getLocalDateKey(new Date(message.timestamp)).slice(0, 7)))].sort().reverse(), [historyMessages]);
    const visibleHistoryGroups = useMemo(
        () => filterDateHistoryGroups(historyGroups, { month: historyMonth, day: historyDay, query: deferredHistorySearch }),
        [historyGroups, historyMonth, historyDay, deferredHistorySearch],
    );
    useEffect(() => {
        setHistoryLimit(HISTORY_PAGE);
        if (historyListRef.current) historyListRef.current.scrollTop = 0;
    }, [historyMonth, historyDay, historyView, historySortOrder, deferredHistorySearch]);
    useEffect(() => {
        if (historyJumpRef.current === null) return;
        historyListRef.current?.querySelector(`[data-history-message="${historyJumpRef.current}"]`)?.scrollIntoView({ block: 'center' });
        historyJumpRef.current = null;
    }, [expandedHistory]);

    // 见面消息和普通聊天共用同一份历史，也就是主动消息 2.0 云端快照（fire_pack）的素材。
    // 每次落库 / 删改后打一次脏：中途杀 App 时这一场见面就不会在云端整个丢掉，删改过的
    // 内容也不会被角色到点又提一遍。快照里的消息在上传时从 DB 重读，打脏本身很便宜。
    const markDateTurnDirty = (target = char, opts?: { syncAway?: boolean }) => {
        if (!target) return;
        markAmsgStateDirty({ char: target, userProfile, groups, realtimeConfig });
        if (opts?.syncAway !== false && target.awayMessage?.enabled && userProfile) {
            void syncCloudAwayTaskFromRecent({
                char: target, userProfile, groups, realtimeConfig, apiConfig, updateCharacter,
            });
        }
    };

    // 见面期间（感知 + 对话）一直续活跃会话租约并标上见面：云端到点的主动消息据此作废，
    // 不会在人就在面前时弹手机消息。门槛与聊天那边一致：开了 2.0 且有还会响的 AI 任务。
    // 离开见面后云端那份还要 45s TTL 才过期，这期间到点的也按见面中作废，属预期：
    // 回执进不了见面，就在下一轮聊天的排程块里交给角色。
    // 页面被隐藏（切出 SullyOS、锁屏）时也停：桌面浏览器的后台标签计时器只是变慢、不会停，
    // 不停的话租约会断断续续续上，云端以为人还在面前，见面离开提醒就一直发不出去。
    const [pageVisible, setPageVisible] = useState(() => document.visibilityState === 'visible');
    const [amsgGlobalEnabled, setAmsgGlobalEnabled] = useState(true);
    useEffect(() => {
        const onVisibility = () => setPageVisible(document.visibilityState === 'visible');
        document.addEventListener('visibilitychange', onVisibility);
        return () => document.removeEventListener('visibilitychange', onVisibility);
    }, []);
    useEffect(() => {
        let alive = true;
        void ActiveMsgStore.getGlobalConfig()
            .then((cfg) => { if (alive) setAmsgGlobalEnabled(isAmsg2GloballyEnabled(cfg)); })
            .catch(() => {});
        const onGlobalCfg = (ev: Event) => {
            const detail = (ev as CustomEvent).detail;
            setAmsgGlobalEnabled(isAmsg2GloballyEnabled(detail));
        };
        window.addEventListener(AMSG_GLOBAL_CONFIG_EVENT, onGlobalCfg);
        return () => {
            alive = false;
            window.removeEventListener(AMSG_GLOBAL_CONFIG_EVENT, onGlobalCfg);
        };
    }, []);
    const inPersonLeaseCharId = pageVisible && amsgGlobalEnabled && (mode === 'peek' || mode === 'session')
        && char?.activeMsg2Config?.enabled && (hasActiveAiTask(char.activeMsg2Config) || hasLifeReminderForChar(char.id))
        ? char.id : undefined;
    useEffect(() => {
        if (!inPersonLeaseCharId) return;
        startAmsgChatPresence(inPersonLeaseCharId, null, 'date');
        return () => stopAmsgChatPresence(inPersonLeaseCharId, 'date');
    }, [inPersonLeaseCharId]);

    // ── 见面挂起 + 离开提醒（见 docs/date-leave-reminder.md） ──
    const leaveDeps = (target: CharacterProfile) => ({ char: target, apiConfig, userProfile, groups, realtimeConfig, updateCharacter });
    // 人在对话里：备好云端提醒（worker 按租约往后推），撤掉本地计时。进入对话、恢复、回到前台都会走到这里。
    const leaveArmKey = mode === 'session' && pageVisible && char?.dateLeaveReminder?.enabled
        ? `${char.id}:${char.dateLeaveReminder.delayMinutes ?? ''}` : '';
    useEffect(() => {
        if (leaveArmKey && char) void armDateLeaveReminder(leaveDeps(char));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [leaveArmKey]);

    // 挂起时要交出去的东西：DateSession 每次渲染把画面状态写进 snapshotRef；还没回来的那次回复记在
    // pendingTurnRef。点结束 / 返回手势是主动结束，记在 explicitExitRef，卸载时就不挂起。
    const snapshotRef = useRef<DateState | null>(null);
    const pendingTurnRef = useRef<Promise<unknown> | undefined>(undefined);
    const stopTurnRef = useRef(resumed?.stopPendingTurn);
    // 明确离开或快捷方式换场时，同步解除旧请求。普通切桌面仍走下面的挂起路径。
    function leaveCurrentEncounter() {
        peekRequestRef.current++;
        peekGeneration.current?.stop('退出');
        stopTurnRef.current?.('退出');
        pendingTurnRef.current = undefined;
        stopTurnRef.current = undefined;
        if (encounterIdRef.current && activeCharacterIdRef.current) dropMeetingCloudJob(activeCharacterIdRef.current);
        encounterIdRef.current = '';
    }
    const explicitExitRef = useRef(false);
    useEffect(() => { if (mode === 'session') explicitExitRef.current = false; }, [mode]);
    const trackTurn = <T,>(turn: Promise<T>, stop?: MeetingGeneration['stop']): Promise<T> => {
        pendingTurnRef.current = turn;
        stopTurnRef.current = stop;
        turn.finally(() => {
            if (pendingTurnRef.current !== turn) return;
            pendingTurnRef.current = undefined;
            stopTurnRef.current = undefined;
        }).catch(() => {});
        return turn;
    };
    const startTurn = (purpose: string, work: (generation: MeetingGeneration) => Promise<string>) => {
        if (pendingTurnRef.current) return Promise.reject(new Error('请等待当前回复完成'));
        const generation = new MeetingGeneration(purpose, `date:${char?.id}`);
        const turn = work(generation).catch(error => {
            if (generation.signal.aborted) throw new MeetingStoppedError();
            generation.finish(false);
            throw error;
        });
        return trackTurn(turn, generation.stop);
    };
    const suspendOnUnmountRef = useRef<() => void>(() => {});
    suspendOnUnmountRef.current = () => {
        if (mode !== 'session' || explicitExitRef.current || !char || !encounterIdRef.current) return;
        const suspendedAt = Date.now();
        // 还没接上云端任务就又走开了：原样挂回去，下次再接
        if (restoring) suspendDate(resumed!);
        else suspendDate({
            charId: char.id, charName: char.name, encounterId: encounterIdRef.current,
            peekStatus, cameFromChat, state: snapshotRef.current, suspendedAt, experience, openingMode,
            pendingTurn: pendingTurnRef.current,
            stopPendingTurn: stopTurnRef.current,
        });
        void startLocalDateLeaveTimer(leaveDeps(char), suspendedAt);
    };
    useEffect(() => () => suspendOnUnmountRef.current(), []);

    const restoring = !!resumed?.restoredJobId && !restored && encounterIdRef.current === resumed.encounterId;
    const inSessionCharId = mode === 'session' && pageVisible && !restoring ? activeCharacterId : null;
    useEffect(() => {
        if (!inSessionCharId) return;
        viewMeeting(inSessionCharId);
        return () => viewMeeting(null);
    }, [inSessionCharId]);

    const openMeetingCharId = mode === 'entry' || mode === 'peek' || mode === 'session' || (mode === 'settings' && previousMode === 'peek')
        ? activeCharacterId : null;
    useEffect(() => {
        setOpenMeeting(openMeetingCharId);
        return () => setOpenMeeting(null);
    }, [openMeetingCharId]);

    /** 页面重开后回到还原的那场：读回上一条回复当画面，接着等那份云端任务。已经有结论的随即收尾。 */
    const mountedRef = useRef(true);
    useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
    const reattachCloudTurn = async (scene: SuspendedDate, jobId: string, target: CharacterProfile) => {
        const context = getCloudGenJobById(jobId)?.context as DateCloudContext | undefined;
        const previousReply = context ? await readReplyBeforeTurn(scene.charId, context).catch(error => {
            console.warn('[date] 回到见面时读取上一条回复失败，画面先留空', { jobId, error });
            return null;
        }) : null;
        // 读库期间又走开了，或另开了一场
        if (!mountedRef.current || encounterIdRef.current !== scene.encounterId) return;
        reattachTurn(jobId, context?.kind ?? 'send', scene.encounterId, target);
        setRestored({ state: rebuildDateState(scene.state!, previousReply, target) });
    };
    const reattachTurn = (jobId: string, kind: DateCloudContext['kind'], encounterId: string, target: CharacterProfile) => {
        const rerolling = kind === 'reroll';
        const pendingTurn = startTurn(rerolling ? '重随见面回复' : '见面对话', async generation => {
            const outcome = await resumeDateReplyInCloud(jobId, generation);
            if (outcome.route !== 'landed') throw new MeetingStoppedError();
            return acceptCloudReply(outcome, target);
        });
        refreshAfterTurn(pendingTurn, encounterId);
        setReattached({ encounterId, pendingTurn, kind });
    };

    // 判丢的那一轮，回复晚到时画面上还写着失败原因：接回来播，原因随之撤掉。已经说到后面去了、或那是别的一场，
    // 回复已经在它自己那一轮里，重读记录就行。
    const showLateReplyRef = useRef<(record: CloudGenJobRecord) => Promise<void>>(async () => {});
    showLateReplyRef.current = async ({ jobId, context }) => {
        const { encounterId, kind, replyMessageId } = context as DateCloudContext;
        const onScreen = () => mountedRef.current && !pendingTurnRef.current && encounterIdRef.current === encounterId;
        if (char && onScreen() && (await readLastInEncounter(char.id, encounterId))?.id === replyMessageId && onScreen()) {
            reattachTurn(jobId, kind, encounterId, char);
        } else await refreshDateMessagesRef.current();
    };
    const lateReplyCharId = mode === 'session' && !restoring ? char?.id : undefined;
    useEffect(() => {
        if (!lateReplyCharId) return;
        return watchLateDateReplies(lateReplyCharId, record => {
            showLateReplyRef.current(record).catch(error => console.warn('[date] 晚到的回复没能接到画面上', { jobId: record.jobId, error }));
        });
    }, [lateReplyCharId]);

    // 打开见面时取走挂起的那场：恢复了就是它，没恢复（别处另开了一场）就扔掉，顶部的条随之消失。
    // 挂起前那次回复落定后再读一次记录：发它的是已经卸载的那份页面，刷新落不到这里。
    const refreshDateMessagesRef = useRef(loadDateMessages);
    refreshDateMessagesRef.current = loadDateMessages;
    const refreshAfterTurn = (turn: Promise<unknown>, encounterId: string) => {
        turn.finally(() => { if (encounterIdRef.current === encounterId) void refreshDateMessagesRef.current(); }).catch(() => {});
    };
    useEffect(() => {
        const taken = takeSuspendedDate();
        if (taken && !resumed) { taken.stopPendingTurn?.('退出'); dropMeetingCloudJob(taken.charId); }
        if (!resumed || resumed.encounterId !== encounterIdRef.current) return;
        if (resumed.pendingTurn) refreshAfterTurn(trackTurn(resumed.pendingTurn, resumed.stopPendingTurn), resumed.encounterId);
        else if (resumed.restoredJobId && char) void reattachCloudTurn(resumed, resumed.restoredJobId, char);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    /** 这一场里最后一条。晚到的回复编号更大，按时间却在前面，所以按时间认。 */
    const readLastInEncounter = async (charId: string, encounterId: string): Promise<Message | undefined> =>
        sortMessagesChronologically((await DB.getRecentMessagesByCharIdAndSource(charId, 'date', DATE_SESSION_MESSAGE_LIMIT))
            .filter(m => m.metadata?.dateEncounterId === encounterId)).at(-1);

    useEffect(() => () => { peekRequestRef.current++; peekGeneration.current?.stop('退出'); }, []);

    // --- Navigation Helpers ---
    const handleBack = () => {
        if (mode === 'peek' || mode === 'entry') {
            leaveCurrentEncounter();
            // 来自聊天：从感知页退出直接回聊天，不落在见面选择页
            if (cameFromChat) { returnToChat(); return; }
            setMode('select');
            setPeekStatus('');
        } else if (mode === 'history') {
            historyRequestRef.current++;
            setHistoryBusy(false);
            setMode('select');
        } else closeApp();
    };

    const formatTime = () => `${virtualTime.hours.toString().padStart(2, '0')}:${virtualTime.minutes.toString().padStart(2, '0')}`;

    // peek / send / reroll 共用的 LLM 调用（提示词构建统一在 utils/datePrompts.ts）
    const callLLM = async (messages: ApiMessage[], temperature: number, speaker: CharacterProfile, generation: MeetingGeneration): Promise<ReturnType<typeof extractDateActionChoices>> => {
        const { signal, purpose } = generation;
        throwIfAborted(signal);
        const dialogueApi = resolveDialogueApi(apiConfig, speaker);
        const data = await generation.wait(safeFetchJson(`${dialogueApi.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
            method: 'POST',
            signal,
            __sullyHandlesFailure: () => signal.aborted,
            __sullyShownInPlace: true,
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${dialogueApi.apiKey}` },
            body: JSON.stringify({
                model: dialogueApi.model,
                messages,
                temperature,
                // max_tokens 是 Claude 原生 API 的必填字段；缺了它，糯米机/Csy 等
                // OpenAI→Claude 中转会被上游打回，再包成 502 / bad_response_status_code。
                // 与私聊 (useChatAI.ts) 对齐，统一带 8000。
                max_tokens: 8000,
                stream: dialogueApi.stream ?? false,
            }),
            // 上限写死在这里，用户调不了：没写出正文时报短版文案
            __sullyFixedOutputLimit: true,
        } as SafeFetchInit, 0, 0, { appId: 'date', appName: '见面', charId: speaker?.id, charName: speaker?.name, purpose }));
        // 思考型渠道会把正文塞进 reasoning_content、content 留空——直接取 content
        // 会拿到空串且不报错：感知页黑屏卡死（无按钮可退），会话里则落库空消息。
        const content = extractContent(data);
        if (!content) throw new Error('模型返回了空回复，请重试或检查渠道/模型设置');
        const result = extractDateActionChoices(content);
        if (!result.body) throw new Error('模型未返回角色正文，请重试');
        // 见面的台词不在私聊气泡里显示，话说到一半被截断就提示一句，内容照常用。
        if (isTruncatedCompletionAtOutputLimit(data)) addToast(outputLimitTruncatedNote(), 'info');
        if (speaker?.dateActionChoicesEnabled === true) trackEvent('见面行动建议结果', { 结果: result.choices.length === 4 ? '完整' : result.choices.length ? '部分' : '缺失' });
        else result.choices = [];
        generation.finish(true);
        return result;
    };

    // 对话和重掷回复先试着交给云端，请求与 callLLM 发的是同一份。没交上返回 null，由调用方在本机生成。
    // 交上了就等到落地：写库、销账和埋点由 cloudGen/landers/date 做，这里只做本机路径里依赖页面的那几件。
    const replyFromCloud = async (messages: ApiMessage[], temperature: number, speaker: CharacterProfile, generation: MeetingGeneration, context: DateCloudContext, dateRerollReplaces?: string): Promise<string | null> => {
        const api = resolveDialogueApi(apiConfig, speaker);
        const outcome = await generateDateReplyInCloud({
            purpose: 'date', char: speaker, messages, api, subject: dateSubject(context.kind, context.replacesMessageId ?? context.userMessageId),
            context: { ...context, scene: buildDateCloudScene({ cameFromChat, openingMode, experience, state: snapshotRef.current }) },
            params: { temperature, max_tokens: 8000, stream: api.stream ?? false },
            apiMeta: { appId: 'date', appName: '见面', charId: speaker.id, charName: speaker.name, purpose: generation.purpose },
            notifyCopy: { title: speaker.name, body: '见面回复已生成', target: noticeTarget({ kind: 'date', charId: speaker.id }) },
            dateRerollReplaces,
        }, generation);
        if (outcome.route === 'local') return null;
        const refresh = () => refreshRecords(context.encounterId);
        if (outcome.route === 'discarded') {
            // 等这一轮先结束再刷新：对话画面在等待期间收到的新回复不会播
            setTimeout(() => void refresh());
            throw new MeetingStoppedError();
        }
        return acceptCloudReply(outcome, speaker, refresh);
    };
    const refreshRecords = async (encounterId: string) => { if (encounterIdRef.current === encounterId) await refreshDateMessagesRef.current(); };
    /** 云端回复到手后页面要做的事。页面重开后接回来的那一轮由 refreshAfterTurn 刷新记录。 */
    const acceptCloudReply = async (outcome: LandedDateReply, speaker: CharacterProfile, refresh?: () => Promise<void>): Promise<string> => {
        if (outcome.truncated) addToast(outputLimitTruncatedNote(), 'info');
        markDateTurnDirty(speaker);
        await refresh?.();
        runMemoryPalacePostHook(speaker);
        return outcome.reply.metadata?.sarModuleSurface?.surface || outcome.reply.content;
    };
    /** 发起新的一轮之前先等这个角色没落地的上一份。它就是这一轮（失败后重试）时返回那条回复，不再生成；否则返回 null。 */
    const takePreviousReply = async (subject: string, speaker: CharacterProfile, encounterId: string, generation: MeetingGeneration): Promise<string | null> => {
        const previous = await settlePreviousDateReply(speaker.id, subject, generation);
        if (!previous) return null;
        const refresh = () => refreshRecords(encounterId);
        if (previous.reply) return acceptCloudReply(previous.reply, speaker, refresh);
        await refresh();
        return null;
    };

    // 每次进入独立记次；模型上下文仍由共享管线决定。
    const handleCharClick = (c: CharacterProfile) => {
        // 被锁时不清 savedDateState、不开新的一场。
        if (dateLockFor(c.id)) { setBlockedDateCharId(c.id); return; }
        leaveCurrentEncounter();
        dropMeetingCloudJob(c.id);
        setExperience(dateSessionOptions(c.dateStyleConfig));
        clearDateResumeAttempt();
        setActiveCharacterId(c.id);
        encounterIdRef.current = crypto.randomUUID();
        setDateMessages([]);
        setPeekStatus('');
        setHasSavedOpening(false);
        if (c.savedDateState) updateCharacter(c.id, { savedDateState: undefined });
        setMode('entry');
    };

    // 从聊天「见面」按钮跳进来，同样选择本次开场方式。
    // 并记住「来自聊天」，退出见面时回到聊天。
    useEffect(() => {
        if (!dateAutoStartCharId) return;
        const target = characters.find(c => c.id === dateAutoStartCharId);
        consumeDateAutoStart();
        setCameFromChat(true);
        setMeetSurface('companion');
        if (target) handleCharClick(target);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dateAutoStartCharId]);

    // 退出见面流程：来自聊天则回聊天，否则回见面选择页/桌面（由调用方决定）
    const returnToChat = () => {
        setCameFromChat(false);
        openApp(AppID.Chat);
    };

    // --- 关键修复: 进入 Session 时立即归档开场白 ---
    const handleEnterSession = async () => {
        if (!char || enteringSessionRef.current) return;
        enteringSessionRef.current = true;
        const enteringEncounterId = encounterIdRef.current;
        try {

            // 1. 如果有开场白且未保存，立即保存到数据库
            // 这确保了 user 发送第一句话时，AI 能在历史记录里读到这个开场
            // UPDATE: 添加 isOpening 标记，用于区分新会话
            if (peekStatus && !hasSavedOpening) {
                try {
                    await DB.saveMessage({
                        charId: char.id,
                        role: 'assistant',
                        type: 'text',
                        content: peekStatus,
                        metadata: { source: 'date', isOpening: true, dateEncounterId: enteringEncounterId, dateOpeningMode: openingMode, dateActionChoices: peekChoices }
                    });
                    markDateTurnDirty(char);
                    if (encounterIdRef.current !== enteringEncounterId) return;
                    setHasSavedOpening(true);
                } catch (e) {
                    console.error("Failed to save opening", e);
                    // 落库失败不能静默：开场白进不了 DB，阅读模式/见面记录会缺这次开场，
                    // 表现和「阅读模式播旧剧情」一样，让用户知道出了什么事
                    addToast('开场白保存失败，请重试', 'error');
                    return;
                }
            }

            // 2. 切换模式并刷新数据
            if (encounterIdRef.current !== enteringEncounterId) return;
            setMode('session');
            trackEvent('走过去开始见面会话');
        } finally {
            enteringSessionRef.current = false;
        }
    };

    // --- Peek (Generation) Logic ---
    const startPeek = async (c: CharacterProfile, selectedOpening: 'approach' | 'invite' = openingMode) => {
        const requestId = ++peekRequestRef.current;
        peekGeneration.current?.stop('退出');
        const generation = new MeetingGeneration('见面开场', `date:${c.id}`);
        peekGeneration.current = generation;
        setOpeningMode(selectedOpening);
        setActiveCharacterId(c.id);
        setMode('peek');
        setPeekLoading(true);
        setPeekFailure(null);
        trackEvent('进入见面感知页');

        try {
            const msgs = await generation.wait(loadCharacterContextMessages(c));
            const preparedMsgs = await generation.wait(materializeVisionDescriptions(msgs, apiConfig.visionApi, {
                appId: 'date',
                appName: '见面',
                charId: c.id,
                charName: c.name,
                purpose: '识图',
            }, false, generation.signal));
            const emojis = await DB.getEmojis();
            const { messages } = await generation.wait(DatePrompts.buildPeekPayload({
                char: withDateExperience(c, experience),
                userProfile,
                allMsgs: preparedMsgs,
                emojis,
                useVisionDescriptions: apiConfig.visionApi?.enabled === true,
                openingMode: selectedOpening,
            }));
            const { body: content, choices } = await callLLM(messages, resolveDialogueApi(apiConfig, c).temperature ?? 0.85, c, generation);
            // 重新感知时已有的开场未必存过库，新开场到手才替换
            if (requestId === peekRequestRef.current) { setPeekStatus(content); setPeekChoices(choices); setHasSavedOpening(false); }

        } catch (e: any) {
            if (generation.signal.aborted) return;
            generation.finish(false);
            console.warn('[date] 开场生成失败', e);
            if (requestId === peekRequestRef.current) setPeekFailure(describeGenerationError(e));
        } finally {
            if (peekGeneration.current === generation) peekGeneration.current = null;
            if (requestId === peekRequestRef.current) setPeekLoading(false);
        }
    };

    // 与聊天侧 useChatAI 完全一致的 Memory Palace 后台流程：
    // 触发缓冲区处理 + 自动归档（如开启） + 50 轮认知消化。
    const runMemoryPalacePostHook = useCallback(async (charForHook: CharacterProfile) => {
        // 用 charactersRef 读最新状态，避免见面流程中用户去 MemoryPalaceApp 关掉宫殿后
        // 这里仍然按 charForHook 闭包里的旧 enabled 触发一次 LLM 总结
        const liveBefore = charactersRef.current.find(c => c.id === charForHook.id) || null;
        if (!liveBefore?.memoryPalaceEnabled) return;
        const mpEmb = memoryPalaceConfig?.embedding;
        const mpLLM = resolveMemoryPalaceLlm(memoryPalaceConfig?.lightLLM, apiConfig);
        if (!mpEmb?.baseUrl || !mpEmb?.apiKey || !hasRunnableMemoryPalaceLlm(mpLLM)) return;

        const recentMsgs = await DB.getRecentMessagesByCharId(charForHook.id, 50);
        try {
            const pipelineResult = await processNewMessagesWithAutoArchive(
                recentMsgs,
                charForHook.id,
                charForHook.name,
                mpEmb,
                mpLLM,
                userProfile?.name || '',
                false,
                (stage) => setMemoryPalaceStatus(stage),
            );

            // pipeline 跑的过程中用户可能又关了宫殿，再 check 一次
            const liveAfter = charactersRef.current.find(c => c.id === charForHook.id) || null;
            if (!liveAfter?.memoryPalaceEnabled) return;

            if (pipelineResult && pipelineResult.stored > 0) {
                setMemoryPalaceResult(pipelineResult);
            }

            // 50 轮自动认知消化（与聊天侧共享计数器，按 charId 持久化）
            const shouldAutoDigest = incrementDigestRound(charForHook.id);
            if (shouldAutoDigest) {
                setMemoryPalaceStatus(`${charForHook.name}闭上眼睛，开始整理内心…`);
                const persona = [liveAfter.systemPrompt || '', liveAfter.worldview || ''].filter(Boolean).join('\n');
                await runCognitiveDigestion(charForHook.id, charForHook.name, persona, mpLLM, false, userProfile?.name, mpEmb);
            }
        } catch (e: any) {
            console.error('❌ [DateApp MemoryPalace] 后台处理异常:', e?.message || e);
            addToast('记忆整理失败', 'error');
        } finally {
            const current = memoryPalaceStatusRef.current;
            if (current && current.includes('完成')) {
                addToast(current, 'success');
            }
            setMemoryPalaceStatus('');
        }
    }, [memoryPalaceConfig, apiConfig, userProfile?.name, updateCharacter, addToast]);

    // --- Session API Logic ---
    const handleSendMessage = async (generation: MeetingGeneration, text: string, kind?: 'continue'): Promise<string> => {
        const currentEncounterId = encounterIdRef.current;
        if (!char) throw new Error("No char");

        // 重发场景：如果这一场最后一条已经是这条 user 消息（上一轮发送后 API 失败 / 网络抖动等），
        // 就跳过重复落库，直接走 API。与 chat app 行为对齐，让用户按发送键即可重新触发 LLM。
        const last = await readLastInEncounter(char.id, currentEncounterId);
        const retried = last?.role === 'user' && last.content === text ? last : undefined;
        // API 中断后的重试只会带回显示文本；从已落库标记恢复“继续”的完整语义。
        const isContinueTurn = kind === 'continue' || retried?.metadata?.meetingContinue === true;

        let userMessageId = retried?.id;
        if (userMessageId === undefined) {
            // 1. Save User Msg。先存库再等上一份回复：等的时候页面被关掉，这句话也不会丢
            userMessageId = await DB.saveMessage({
                charId: char.id,
                role: 'user',
                type: 'text',
                content: text,
                metadata: { source: 'date', dateEncounterId: currentEncounterId, ...(isContinueTurn ? { meetingContinue: true } : {}) },
            });
            markDateTurnDirty(char);
        }

        // 2. Prepare Context
        // Re-fetch messages. Since we saved the opening in handleEnterSession,
        // 'allMsgs' will now correctly contain: [History..., Opening, UserMsg]
        if (encounterIdRef.current === currentEncounterId) await loadDateMessages();
        throwIfAborted(generation.signal);
        const previousReply = await takePreviousReply(dateSubject('send', userMessageId), char, currentEncounterId, generation);
        if (previousReply !== null) return previousReply;
        // 上一份回复落地时可能推进了 SAR 回合，等完再取
        const speaker = charactersRef.current.find(c => c.id === char.id) ?? char;
        const user = userProfileRef.current;
        const sarModulePlan = getSARModuleRuntimePlan(speaker, user);
        // 裁到这一句为止：等上一份的几分钟里可能来了私聊或主动消息，请求拼装会把最后一条当成待发的这一句换掉
        const allMsgs = trimHistoryThrough(await generation.wait(loadCharacterContextMessages(char)), userMessageId);
        const preparedAllMsgs = await generation.wait(materializeVisionDescriptions(allMsgs, apiConfig.visionApi, {
            appId: 'date',
            appName: '见面',
            charId: char.id,
            charName: char.name,
            purpose: '识图',
        }, false, generation.signal));

        const emojis = await DB.getEmojis();
        const modelText = isContinueTurn
            ? buildInPersonContinueInstruction(userProfile?.name, char.name)
            : text;
        // 读不到台账不挡见面：这几条本来就是可提可不提的。
        const inPerson = await generation.wait(collectInPersonNotices(char.id, userProfile?.name).catch(() => null));
        const { messages } = await generation.wait(DatePrompts.buildSessionPayload({
            char: withDateExperience(speaker, experience),
            userProfile: user,
            allMsgs: preparedAllMsgs,
            emojis,
            userText: modelText,
            variant: 'send',
            useVisionDescriptions: apiConfig.visionApi?.enabled === true,
            inPersonNotes: inPerson?.text,
        }));
        const temperature = resolveDialogueApi(apiConfig, char).temperature ?? 0.85;
        const cloudReply = await replyFromCloud(messages, temperature, char, generation, {
            kind: 'send', encounterId: currentEncounterId, userMessageId,
            sar: freezeMeetingSarPlan(sarModulePlan, userMessageId, false),
            inPersonNoticeIds: inPerson?.ids, actionChoices: char.dateActionChoicesEnabled === true,
        });
        if (cloudReply !== null) return cloudReply;
        const { body: rawContent, choices } = await callLLM(messages, temperature, char, generation);
        const parsed = parseSARModuleReply(rawContent, sarModulePlan);
        const sarModuleEvents = createSARModuleEventMeta(sarModulePlan);
        const userSurface = sarModulePlan.user?.phase === 'active' && parsed.userSurface
            ? createSARModuleSurfaceMeta(sarModulePlan.user, parsed.userSurface)
            : undefined;
        // 外显和事件只是附在消息上的记录，写不进去不能拦住角色回复落库
        if (sarModuleEvents.length > 0 || userSurface) {
            await DB.updateMessageMetadata(userMessageId, previous => ({
                ...(previous || {}),
                ...(userSurface ? { sarModuleSurface: userSurface } : {}),
                ...(sarModuleEvents.length > 0 ? { sarModuleEvents } : {}),
            })).catch(error => console.warn('[SAR] 见面外显与事件写回失败', { messageId: userMessageId, error }));
        }
        const assistantSurface = sarModulePlan.character?.phase === 'active' && parsed.assistantSurface
            ? createSARModuleSurfaceMeta(sarModulePlan.character, parsed.assistantSurface)
            : undefined;

        // 3. Save AI Response
        await DB.saveMessage({ charId: char.id, role: 'assistant', type: 'text', content: parsed.canonical, metadata: { source: 'date', dateEncounterId: currentEncounterId, dateActionChoices: choices, ...(assistantSurface ? { sarModuleSurface: assistantSurface } : {}) } });
        // 交给过角色就销账（没带出来也算，忘了是正常的）；失败下一轮再带一次。
        if (inPerson?.ids.length) void ActiveMsgStore.markExpiredNoticesNotified(char.id, inPerson.ids).catch(() => {});
        if (sarModulePlan.character) {
            updateCharacter(char.id, previous => ({
                vrState: { ...(previous.vrState || { enabled: false, intervalMinutes: 120 }), sarModule: advanceSARModuleAfterReply(previous.vrState?.sarModule, sarModulePlan.character) },
            }));
        }
        if (sarModulePlan.user) {
            updateUserProfile(previous => ({
                vrState: { ...(previous.vrState || { enabled: false }), sarModule: advanceSARModuleAfterReply(previous.vrState?.sarModule, sarModulePlan.user) },
            }));
        }
        markDateTurnDirty(char);

        // Refresh local state
        if (encounterIdRef.current === currentEncounterId) await loadDateMessages();

        // Memory Palace 后台流程（不阻塞返回，与聊天侧一致）
        runMemoryPalacePostHook(char);

        return parsed.assistantSurface || parsed.canonical;
    };

    const handleReroll = async (generation: MeetingGeneration): Promise<string> => {
        const currentEncounterId = encounterIdRef.current;
        if (!char || dateMessages.length === 0) throw new Error("No context");

        const lastMsg = dateMessages[dateMessages.length - 1];
        if (lastMsg.role !== 'assistant' || lastMsg.metadata?.dateEncounterId !== currentEncounterId) throw new Error("Cannot reroll user message");

        const previousReply = await takePreviousReply(dateSubject('reroll', lastMsg.id), char, currentEncounterId, generation);
        if (previousReply !== null) return previousReply;
        const speaker = charactersRef.current.find(c => c.id === char.id) ?? char;
        const user = userProfileRef.current;

        // Keep the old reply until the replacement request succeeds.
        const allMsgs = await generation.wait(loadCharacterContextMessages(char));
        const validMsgs = allMsgs.filter(m => m.id !== lastMsg.id);
        const preparedValidMsgs = await generation.wait(materializeVisionDescriptions(validMsgs, apiConfig.visionApi, {
            appId: 'date',
            appName: '见面',
            charId: char.id,
            charName: char.name,
            purpose: '识图',
        }, false, generation.signal));
        const emojis = await DB.getEmojis();

        // 重掷的是开场白（isOpening 锚点消息）：走感知同款 payload 重新生成开场。
        // 不能走下面的普通 reroll 路径——开场白前面没有触发它的 user 消息。旧逻辑会
        // 先删消息再报 "Context lost"（开场白被吞），即使上一条恰好是 user 侥幸续上，
        // 新消息也不带 isOpening，阅读模式会从上一次见面的开场开始切片，表现为
        // 「新见面只有立绘模式是新剧情，阅读模式全是旧剧情」。
        if (lastMsg.metadata?.isOpening === true) {
            const { messages } = await generation.wait(DatePrompts.buildPeekPayload({
                char: withDateExperience(char, experience),
                userProfile,
                allMsgs: preparedValidMsgs,
                openingMode: lastMsg.metadata?.dateOpeningMode === 'invite' ? 'invite' : 'approach',
                emojis,
                useVisionDescriptions: apiConfig.visionApi?.enabled === true,
            }));
            const { body: content, choices } = await callLLM(messages, Math.max(resolveDialogueApi(apiConfig, char).temperature ?? 0.85, 0.9), char, generation);
            // 新开场带 isOpening 落库后才删旧的：请求或写库失败时原剧情不丢
            await DB.saveMessage({ charId: char.id, role: 'assistant', type: 'text', content, metadata: { ...lastMsg.metadata, source: 'date', isOpening: true, dateActionChoices: choices } });
            await DB.deleteMessage(lastMsg.id);
            markDateTurnDirty(char);
            trackEvent('重掷见面回复', { 目标: '开场白' });
            // 阅读模式空会话时顶部渲染的开场 & 退出快照里的 peekStatus 同步成新开场
            if (encounterIdRef.current === currentEncounterId) {
                setPeekStatus(content);
                setDateMessages(previous => previous.filter(message => message.id !== lastMsg.id));
                await loadDateMessages();
            }
            return content;
        }

        const validDateMsgs = preparedValidMsgs.filter(m => m.metadata?.source === 'date');
        const lastUserMsg = validDateMsgs[validDateMsgs.length - 1];
        if (!lastUserMsg || lastUserMsg.role !== 'user') throw new Error("Context lost");

        // 和 handleSendMessage 一样先冻结模块计划：等回复期间停用彼方的话，现取的计划是空的，信封会原文落库
        const sarPlan = getSARModuleRuntimePlan(speaker, user);
        // Call API logic（与 handleSendMessage 共用 buildSessionPayload，只差 variant）
        // 历史裁到被重掷的那一轮为止：见面回复之后用户又在普通聊天里发过消息时，
        // validMsgs（全来源）的尾巴不是这条 date user，直接传进去会把那条聊天消息当成
        // 「待重发的最后一条」砍掉，同时 date user 又被追加一次（丢一条、重一条）。
        const { messages } = await generation.wait(DatePrompts.buildSessionPayload({
            char: withDateExperience(speaker, experience),
            userProfile: user,
            allMsgs: trimHistoryThrough(preparedValidMsgs, lastUserMsg.id),
            emojis,
            userText: lastUserMsg.metadata?.meetingContinue ? buildInPersonContinueInstruction(userProfile?.name, char.name) : lastUserMsg.content,
            variant: 'reroll',
            useVisionDescriptions: apiConfig.visionApi?.enabled === true,
        }));
        // Reroll 略调高温度求多样性，但绝不低于用户配置的基线。
        const temperature = Math.max(resolveDialogueApi(apiConfig, char).temperature ?? 0.85, 0.9);
        const cloudReply = await replyFromCloud(messages, temperature, char, generation, {
            kind: 'reroll', encounterId: currentEncounterId, userMessageId: lastUserMsg.id, replacesMessageId: lastMsg.id,
            sar: freezeMeetingSarPlan(sarPlan, lastUserMsg.id, true),
            actionChoices: char.dateActionChoicesEnabled === true,
        }, lastMsg.content);
        if (cloudReply !== null) return cloudReply;
        const { body: rawContent, choices } = await callLLM(messages, temperature, char, generation);
        const parsed = parseSARModuleReply(rawContent, sarPlan);
        const sarModuleEvents = createSARModuleEventMeta(sarPlan);
        const userSurface = sarPlan.user?.phase === 'active' && parsed.userSurface
            ? createSARModuleSurfaceMeta(sarPlan.user, parsed.userSurface)
            : undefined;
        if (sarModuleEvents.length > 0 || userSurface) {
            await DB.updateMessageMetadata(lastUserMsg.id, previous => ({
                ...(previous || {}),
                ...(userSurface ? { sarModuleSurface: userSurface } : {}),
                ...(sarModuleEvents.length > 0 ? { sarModuleEvents } : {}),
            })).catch(error => console.warn('[SAR] 见面外显与事件写回失败', { messageId: lastUserMsg.id, error }));
        }
        const assistantSurface = sarPlan.character?.phase === 'active' && parsed.assistantSurface
            ? createSARModuleSurfaceMeta(sarPlan.character, parsed.assistantSurface)
            : undefined;

        // 新回复落库后才删旧的：请求或写库失败时原剧情不丢
        await DB.saveMessage({ charId: char.id, role: 'assistant', type: 'text', content: parsed.canonical, metadata: { source: 'date', dateEncounterId: currentEncounterId, dateActionChoices: choices, ...(assistantSurface ? { sarModuleSurface: assistantSurface } : {}) } });
        await DB.deleteMessage(lastMsg.id);
        markDateTurnDirty(char);
        trackEvent('重掷见面回复', { 目标: '回复' });

        // Sync
        if (encounterIdRef.current === currentEncounterId) await loadDateMessages();

        // Memory Palace 后台流程（Reroll 也算一轮新输出）
        runMemoryPalacePostHook(char);

        return parsed.assistantSurface || parsed.canonical;
    };

    // --- Editing & Deletion ---
    // 删改同样要打脏（对齐 Chat.tsx 的同款处理器）：云端快照里带着最近对话原文，
    // 不刷的话角色到点还会提起这条已经被删掉 / 已经改过的消息。
    const handleDeleteMessage = async (msg: Message) => {
        await DB.deleteMessage(msg.id);
        setDateMessages(prev => prev.filter(m => m.id !== msg.id));
        markDateTurnDirty(char, { syncAway: false });
        trackEvent('删除一条见面消息');
    };

    const handleDeleteMessages = async (ids: number[]) => {
        if (ids.length === 0) return;
        await Promise.all(ids.map(id => DB.deleteMessage(id)));
        setDateMessages(prev => prev.filter(m => !ids.includes(m.id)));
        markDateTurnDirty(char, { syncAway: false });
        addToast(`已删除 ${ids.length} 条记录`, 'success');
        trackEvent('批量删除见面消息');
    };

    const confirmEditMessage = async () => {
        if (!editTargetMsg) return;
        await DB.updateMessage(editTargetMsg.id, editContent);
        forgetLostDateReply(editTargetMsg.charId, editTargetMsg.id);
        setDateMessages(prev => prev.map(m => m.id === editTargetMsg.id ? { ...m, content: editContent } : m));
        markDateTurnDirty(char, { syncAway: false });
        setIsEditModalOpen(false);
        setEditTargetMsg(null);
        addToast('已修改', 'success');
        trackEvent('编辑一条见面消息');
    };

    // --- History Long Press ---
    const handleHistoryLongPressStart = useCallback((msg: Message, e: React.TouchEvent | React.MouseEvent) => {
        const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
        const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
        longPressTimer.current = setTimeout(() => {
            setHistoryMenuMsg(msg);
            setHistoryMenuPos({ x: clientX, y: clientY });
        }, 500);
    }, []);

    const handleHistoryLongPressEnd = useCallback(() => {
        if (longPressTimer.current) {
            clearTimeout(longPressTimer.current);
            longPressTimer.current = null;
        }
    }, []);

    const handleHistoryDelete = async (msg: Message) => {
        setHistoryMenuMsg(null);
        const ok = await requestConfirm({
            title: '删除此见面记录？',
            message: '删除后无法恢复，对应对话片段也会从见面记录中移除。',
            confirmText: '确认删除',
            variant: 'danger',
        });
        if (!ok) return;
        await DB.deleteMessage(msg.id);
        setHistoryMessages(prev => prev.filter(m => m.id !== msg.id));
        markDateTurnDirty(char, { syncAway: false });
        addToast('已删除', 'success');
        trackEvent('删除见面记录里的一条消息');
    };

    const handleHistoryEditOpen = (msg: Message) => {
        setHistoryEditMsg(msg);
        setHistoryEditContent(msg.content);
        setHistoryMenuMsg(null);
    };

    const handleHistoryEditConfirm = async () => {
        if (!historyEditMsg) return;
        await DB.updateMessage(historyEditMsg.id, historyEditContent);
        forgetLostDateReply(historyEditMsg.charId, historyEditMsg.id);
        setHistoryMessages(prev => prev.map(m => (
            m.id === historyEditMsg.id ? { ...m, content: historyEditContent } : m
        )));
        markDateTurnDirty(char, { syncAway: false });
        setHistoryEditMsg(null);
        addToast('已修改', 'success');
        trackEvent('编辑见面记录里的一条消息');
    };

    const onExitSession = () => {
        explicitExitRef.current = true;
        leaveCurrentEncounter();
        // 菜单离开 / 返回同样算走开；云端已备好，本地从此刻开始等。
        if (char) void startLocalDateLeaveTimer(leaveDeps(char));
        clearDateResumeAttempt();
        // 来自聊天：退出见面回聊天
        if (cameFromChat) { returnToChat(); return; }
        setMode('select');
        setPeekStatus('');
        setHasSavedOpening(false);
    };

    // 从选择页直接进设置（不用先进见面再点菜单），改完立绘/观测等即时生效
    const openSettings = (c: CharacterProfile) => {
        setActiveCharacterId(c.id);
        setPreviousMode('select');
        setMode('settings');
        trackEvent('打开见面设置面板', { from: 'select' });
    };

    const openHistory = async (c: CharacterProfile) => {
        const request = ++historyRequestRef.current;
        setActiveCharacterId(c.id);
        setMode('history'); setHistoryMessages([]); setHistoryBusy(true);
        setHistoryMonth(''); setHistoryDay(''); setHistorySearch(''); setExpandedHistory(new Set());
        try {
        // 见面历史按 source=date 独立读取，不受聊天侧记忆宫殿高水位影响。
        const msgs = await DB.getRecentMessagesByCharIdAndSource(c.id, 'date', Number.MAX_SAFE_INTEGER);
        if (request !== historyRequestRef.current) return;
        setHistoryMessages(msgs);
        setHistoryView('encounter');
        setHistorySortOrder('newest');
        setMode('history');
        trackEvent('打开见面记录');
        } catch { if (request === historyRequestRef.current) addToast('见面记录读取失败，请重试', 'error'); }
        finally { if (request === historyRequestRef.current) setHistoryBusy(false); }
    };

    useAppShortcut(ShortcutAppID.Date, (intent, isCurrent) => {
        leaveCurrentEncounter();
        historyRequestRef.current++;
        setHistoryBusy(false);
        setCameFromChat(false);
        setMeetSurface(intent.entryId === 'story' ? 'story' : 'companion');
        const target = characters.find(c => c.id === intent.characterId);
        if (!target) { setMode('select'); return; }
        setActiveCharacterId(target.id);
        setPreviousMode('select');
        if (intent.entryId === 'history') {
            void openHistory(target);
        } else if (intent.entryId === 'settings') setMode('settings');
        else {
            // Opening a shortcut must not discard savedDateState or generate an opening.
            clearDateResumeAttempt(); dropMeetingCloudJob(target.id); encounterIdRef.current = crypto.randomUUID();
            setExperience(dateSessionOptions(target.dateStyleConfig));
            setDateMessages([]); setPeekStatus(''); setHasSavedOpening(false); setMode('entry');
        }
    });

    const exportHistoryGroups = async (groups: DateHistoryGroup[], scope: string) => {
        if (!char || groups.length === 0 || historyBusy) return;
        setHistoryBusy(true);
        try {
            const result = await shareOrDownloadFile({
                content: formatDateHistoryExport(char.name, groups, historyView),
                fileName: makeDateHistoryFileName(char.name, scope),
                mimeType: 'text/plain;charset=utf-8',
                shareTitle: `${char.name}的见面记录`,
            });
            addToast(result === 'shared' ? '已打开分享面板' : '见面记录已导出', 'success');
            trackEvent('导出见面记录', { 范围: scope, 整理方式: historyView === 'encounter' ? '按次' : '按日期' });
        } catch (error) {
            console.error('Export Date History Error', error);
            addToast('见面记录导出失败', 'error');
        } finally {
            setHistoryBusy(false);
        }
    };

    const handleExportAllHistory = async () => {
        if (!char || historyBusy) return;
        setHistoryBusy(true);
        try {
            // 导出属于用户主动操作，可以完整扫描该角色消息索引；只收集 source=date，避免把图片聊天读进内存。
            const allDateMessages = await DB.getRecentMessagesByCharIdAndSource(char.id, 'date', Number.MAX_SAFE_INTEGER);
            const allGroups = buildDateHistoryGroups(allDateMessages, historyView, historySortOrder);
            if (allGroups.length === 0) {
                addToast('暂无可导出的见面记录', 'info');
                return;
            }
            const result = await shareOrDownloadFile({
                content: formatDateHistoryExport(char.name, allGroups, historyView),
                fileName: makeDateHistoryFileName(char.name, `全部_${historyView === 'encounter' ? '按次' : '按日期'}`),
                mimeType: 'text/plain;charset=utf-8',
                shareTitle: `${char.name}的全部见面记录`,
            });
            addToast(result === 'shared' ? '已打开分享面板' : '全部见面记录已导出', 'success');
            trackEvent('导出全部见面记录', { 整理方式: historyView === 'encounter' ? '按次' : '按日期' });
        } catch (error) {
            console.error('Export All Date History Error', error);
            addToast('全部见面记录导出失败', 'error');
        } finally {
            setHistoryBusy(false);
        }
    };

    // --- Render ---

    if (blockedDateLock) return <AppLockScreen lock={blockedDateLock} onBack={() => setBlockedDateCharId(null)} />;

    if (meetSurface === 'story' && mode === 'select' && !cameFromChat) {
        return <StoryTheater onSwitchCompanion={() => setMeetSurface('companion')} onClose={closeApp} />;
    }

    if (mode === 'select' || !char) {
        // 6 个角色一页，横向翻页（先按分组筛选，再切页）
        const selectChars = filterCharactersByGroup(characters, characterGroups, selectGroupId);
        const pages: CharacterProfile[][] = [];
        for (let i = 0; i < selectChars.length; i += SELECT_PAGE_SIZE) pages.push(selectChars.slice(i, i + SELECT_PAGE_SIZE));
        if (pages.length === 0) pages.push([]);
        // 浅色主题（参考「小屋 · 小小窝」房间）：薰衣草浅背景 + 柔星点 + 衬线标题 + 罗盘环角色卡
        const th = {
            pageBg: 'linear-gradient(180deg,#efe9f7 0%,#f4eff9 45%,#f7f2fb 100%)',
            stars: 'radial-gradient(1.5px 1.5px at 14% 16%,rgba(190,160,225,.45),transparent),radial-gradient(1px 1px at 80% 12%,rgba(220,190,235,.5),transparent),radial-gradient(1.5px 1.5px at 42% 28%,rgba(180,200,240,.4),transparent),radial-gradient(1px 1px at 86% 42%,rgba(200,175,230,.4),transparent),radial-gradient(1px 1px at 22% 66%,rgba(210,185,235,.35),transparent),radial-gradient(1px 1px at 66% 80%,rgba(200,210,240,.35),transparent)',
            title: '#6a5790', titleShadow: 'rgba(170,150,220,.4)', line: 'rgba(150,120,190,.5)',
            cardBorder: 'rgba(170,140,210,.3)', cardShadow: '0 8px 22px rgba(150,120,200,.18)',
            inner: 'rgba(170,140,210,.22)', gem: 'rgba(190,160,220,.85)',
            tick: 'rgba(170,140,210,.16)', halo: 'rgba(200,175,235,.3)',
            ring1: 'rgba(180,150,215,.5)', ring2: 'rgba(180,150,215,.25)', avGlow: 'rgba(190,160,235,.4)',
        };
        // 每张卡片按序循环的柔色底——粉/薰衣草/浅蓝渐变（同小小窝浅色卡）
        const CARD_TINTS = [
            'linear-gradient(180deg,rgba(250,212,228,.85),rgba(242,228,246,.8))',
            'linear-gradient(180deg,rgba(232,228,248,.85),rgba(242,238,250,.8))',
            'linear-gradient(180deg,rgba(226,216,246,.85),rgba(238,230,249,.8))',
            'linear-gradient(180deg,rgba(212,230,247,.85),rgba(234,240,250,.8))',
            'linear-gradient(180deg,rgba(226,212,245,.85),rgba(238,228,249,.8))',
            'linear-gradient(180deg,rgba(234,231,242,.88),rgba(242,240,247,.82))',
        ];
        return (
            <div className="h-full w-full relative overflow-hidden flex flex-col font-light" style={{ background: th.pageBg }}>
                {/* 柔星点氛围 */}
                <div className="absolute inset-0 pointer-events-none opacity-70" style={{ backgroundImage: th.stars }} />

                {/* 顶栏 + 标题 */}
                <div className="relative z-10 shrink-0" style={{ paddingTop: 'max(1.25rem, var(--chrome-top))' }}>
                    <div className="relative flex items-center justify-center px-5 pt-2">
                        <button onClick={() => { if (cameFromChat) { returnToChat(); } else { closeApp(); } }}
                                className="absolute left-4 w-9 h-9 rounded-full flex items-center justify-center active:scale-90 transition-all"
                                style={{ color: '#8f7bb5', background: 'rgba(255,255,255,0.6)', boxShadow: '0 2px 8px rgba(150,120,200,0.15)' }}>
                            <CaretLeft size={19} weight="bold" />
                        </button>
                        <div className="text-center">
                            <h1 className="text-[26px] tracking-[0.14em]" style={{ fontFamily: `'Noto Serif SC',serif`, color: th.title, textShadow: `0 2px 18px ${th.titleShadow}` }}>选择见面对象</h1>
                            <div className="flex items-center justify-center gap-2 mt-1.5">
                                <span className="h-px w-10" style={{ background: `linear-gradient(90deg,transparent,${th.line})` }} />
                                <span className="text-[9px] tracking-[0.4em] font-bold" style={{ color: 'rgba(150,120,190,0.75)' }}>✦ CHOOSE CHARACTER ✦</span>
                                <span className="h-px w-10" style={{ background: `linear-gradient(270deg,transparent,${th.line})` }} />
                            </div>
                        </div>
                    </div>
                    <div className='mx-auto mt-4 mb-3 grid w-[min(18rem,calc(100%-2.5rem))] grid-cols-2 rounded-xl bg-white/45 p-1 shadow-sm'>
                        <button className='rounded-lg bg-white py-2 text-xs font-bold text-[#715d99] shadow-sm'>陪伴</button>
                        <button onClick={() => setMeetSurface('story')} className='rounded-lg py-2 text-xs font-bold text-[#8f7bb5]'>剧情</button>
                    </div>
                    {/* 分组筛选（没建分组时不渲染）。切组后回到第一页 */}
                    <CharacterGroupFilterBar characters={characters} groups={characterGroups}
                        value={selectGroupId}
                        onChange={(id) => { setSelectGroupId(id); setSelectPage(0); pagerRef.current?.scrollTo({ left: 0 }); }}
                        className="px-4 mb-3" />
                </div>

                {/* 分页卡片区 */}
                {selectChars.length === 0 ? (
                    <div className="relative z-10 flex-1 flex flex-col items-center justify-center gap-3" style={{ color: 'rgba(150,120,190,0.7)' }}>
                        <Sparkle size={40} weight="light" />
                        <span className="text-xs tracking-wider">{characters.length ? '该分组下暂无角色' : '暂无可见面的角色'}</span>
                    </div>
                ) : (
                    <div ref={pagerRef} onScroll={onPagerScroll}
                         className="relative z-10 flex-1 min-h-0 flex overflow-x-auto snap-x snap-mandatory no-scrollbar"
                         style={{ scrollSnapType: 'x mandatory' }}>
                        {pages.map((page, pi) => (
                            <div key={pi} className="w-full shrink-0 snap-start h-full overflow-y-auto no-scrollbar px-5 pt-4">
                                <div className="grid grid-cols-2 gap-4 pb-6">
                                    {page.map((c, idx) => {
                                        const tint = CARD_TINTS[(pi * SELECT_PAGE_SIZE + idx) % CARD_TINTS.length];
                                        return (
                                        <div key={c.id} onClick={() => handleCharClick(c)}
                                             className="group relative rounded-2xl px-3 pt-8 pb-5 flex flex-col items-center active:scale-95 transition-all overflow-hidden"
                                             style={{ background: tint, border: `1px solid ${th.cardBorder}`, boxShadow: th.cardShadow }}>
                                            {/* 内描框 + 四角宝石 */}
                                            <div className="absolute inset-[7px] rounded-xl pointer-events-none" style={{ border: `1px solid ${th.inner}` }} />
                                            <span className="absolute top-[10px] left-[10px] w-1.5 h-1.5 rotate-45" style={{ background: th.gem }} />
                                            <span className="absolute top-[10px] right-[10px] w-1.5 h-1.5 rotate-45" style={{ background: th.gem }} />
                                            <span className="absolute bottom-[10px] left-[10px] w-1.5 h-1.5 rotate-45" style={{ background: th.gem }} />
                                            <span className="absolute bottom-[10px] right-[10px] w-1.5 h-1.5 rotate-45" style={{ background: th.gem }} />
                                            {/* 在线徽标 */}
                                            <div className="absolute top-2.5 left-2.5 flex items-center gap-1 px-1.5 py-0.5 rounded-full z-10"
                                                 style={{ background: 'rgba(255,255,255,0.8)', border: '1px solid rgba(120,200,160,0.4)', boxShadow: '0 1px 4px rgba(120,90,170,0.12)' }}>
                                                <span className="relative flex h-1.5 w-1.5">
                                                    <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 animate-ping" />
                                                    <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500" />
                                                </span>
                                                <span className="text-[10px] font-bold text-emerald-700 tracking-wider">在线</span>
                                            </div>
                                            {/* 设置 / 记录（竖排） */}
                                            <div className="absolute top-2 right-2 flex flex-col gap-1 z-20">
                                                <button onClick={(e) => { e.stopPropagation(); openSettings(c); }} title="布置场景 / 设定立绘 / 观测"
                                                        className="relative before:absolute before:-inset-x-1.5 before:-top-2 before:-bottom-0.5 before:content-[''] w-7 h-7 rounded-lg text-purple-500 flex items-center justify-center active:scale-90 transition-all"
                                                        style={{ background: 'rgba(255,255,255,0.88)', boxShadow: '0 1px 5px rgba(120,90,170,0.2)' }}>
                                                    <GearSix size={15} weight="fill" />
                                                </button>
                                                <button onClick={(e) => { e.stopPropagation(); openHistory(c); }} title="见面记录"
                                                        className="relative before:absolute before:-inset-x-1.5 before:-top-0.5 before:-bottom-2.5 before:content-[''] w-7 h-7 rounded-lg text-purple-500 flex items-center justify-center active:scale-90 transition-all"
                                                        style={{ background: 'rgba(255,255,255,0.88)', boxShadow: '0 1px 5px rgba(120,90,170,0.2)' }}>
                                                    <BookOpen size={15} weight="fill" />
                                                </button>
                                            </div>
                                            {/* 头像 + 罗盘环 + 双层环 + 光晕 */}
                                            <div className="relative w-[92px] h-[92px] flex items-center justify-center mt-1">
                                                <div className="absolute w-[124px] h-[124px] rounded-full" style={{ background: `repeating-conic-gradient(from 0deg, ${th.tick} 0deg 2.4deg, transparent 2.4deg 9deg)`, WebkitMaskImage: 'radial-gradient(circle, transparent 40%, #000 44%, #000 50%, transparent 55%)', maskImage: 'radial-gradient(circle, transparent 40%, #000 44%, #000 50%, transparent 55%)' }} />
                                                <div className="absolute w-[110px] h-[110px] rounded-full" style={{ background: `radial-gradient(circle, ${th.halo}, transparent 62%)` }} />
                                                <div className="absolute inset-[8px] rounded-full" style={{ border: `1px solid ${th.ring1}` }} />
                                                <div className="absolute inset-[12px] rounded-full" style={{ border: `1px solid ${th.ring2}` }} />
                                                <div className="w-[70px] h-[70px] rounded-full overflow-hidden" style={{ boxShadow: `0 0 18px ${th.avGlow}` }}>
                                                    <TokenImg value={c.avatar} className="w-full h-full object-cover" alt={c.name} />
                                                </div>
                                            </div>
                                            {/* 名字 + 简介 */}
                                            <span className="mt-3 text-[14px] font-semibold tracking-wide truncate max-w-full" style={{ color: '#4b3b6b', fontFamily: `'Noto Serif SC',serif` }}>{c.name}</span>
                                            <span className="mt-0.5 text-[11px] truncate max-w-full" style={{ color: c.description ? '#6a5290' : '#785fa0' }}>{c.description || '走过去见 ta'}</span>
                                        </div>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                {/* 页码点 */}
                {pages.length > 1 && (
                    <div className="relative z-10 shrink-0 flex justify-center items-center gap-2 py-3">
                        {pages.map((_, pi) => (
                            <button key={pi} onClick={() => goSelectPage(pi)} aria-label={`第 ${pi + 1} 页`}
                                    className="relative before:absolute before:-inset-x-1 before:-inset-y-3.5 before:content-[''] h-2 rounded-full transition-all"
                                    style={{ width: pi === selectPage ? 24 : 8, background: pi === selectPage ? '#a78bd6' : 'rgba(170,140,210,0.35)' }} />
                        ))}
                    </div>
                )}
            </div>
        );
    }

    if (mode === 'history') {
        const months = historyMonths;
        const visibleGroups = visibleHistoryGroups;
        return (
            <div className="h-full w-full bg-slate-50 flex flex-col font-light" onClick={() => historyMenuMsg && setHistoryMenuMsg(null)}>
                <div className="sully-side-bleed border-b border-slate-200 bg-white sticky top-0 z-10 short-kb:hidden" style={{ paddingTop: 'var(--chrome-top)' }}>
                    <div className="h-16 short:h-11 flex items-center justify-between px-4">
                        <button onClick={handleBack} className="p-2 -ml-2 rounded-full hover:bg-slate-100"><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-6 h-6"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" /></svg></button>
                        <div className="text-center min-w-0">
                            <div className="font-bold text-slate-700">见面记录</div>
                            <div className="text-[11px] text-slate-500 truncate max-w-36">{char.name}</div>
                        </div>
                        <button
                            onClick={(event) => { event.stopPropagation(); handleExportAllHistory(); }}
                            disabled={historyBusy || historyMessages.length === 0}
                            className="text-xs font-bold text-blue-500 px-2 py-2 -mr-2 rounded-lg hover:bg-blue-50 disabled:opacity-40"
                        >
                            导出全部
                        </button>
                    </div>
                    <div className="px-4 pb-3 short:pb-1.5 flex items-center gap-2">
                        <div className="flex-1 p-1 rounded-xl bg-slate-100 flex">
                            <button
                                onClick={() => setHistoryView('encounter')}
                                className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${historyView === 'encounter' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500'}`}
                            >按次</button>
                            <button
                                onClick={() => setHistoryView('date')}
                                className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${historyView === 'date' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500'}`}
                            >按日期</button>
                        </div>
                        <button
                            onClick={() => setHistorySortOrder(order => order === 'newest' ? 'oldest' : 'newest')}
                            className="h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-500 whitespace-nowrap"
                            title="切换排序方向"
                        >
                            {historySortOrder === 'newest' ? '新 → 旧' : '旧 → 新'}
                        </button>
                    </div>
                </div>
                <div className="sully-side-bleed px-4 py-3 short:py-1.5 flex flex-wrap items-center gap-2 bg-white border-b border-slate-100">
                    <label className="text-xs text-slate-500">年月 <select aria-label="见面记录年月" className="p-2 rounded-lg bg-slate-100" value={historyMonth} onChange={e => { setHistoryMonth(e.target.value); setHistoryDay(''); }}><option value="">全部年月</option>{months.map(month => <option key={month} value={month}>{month.replace('-', '年')}月</option>)}</select></label>
                    <label className="text-xs text-slate-500">定位日期 <input aria-label="定位见面日期" type="date" className="p-2 rounded-lg bg-slate-100 max-w-40" value={historyDay} onChange={e => { setHistoryDay(e.target.value); setHistoryMonth(''); setHistoryView('date'); }}/></label>
                    {(historyMonth || historyDay) && <button className="relative py-1 before:absolute before:-inset-x-2 before:-inset-y-2 before:content-[''] text-xs text-blue-600" onClick={() => {setHistoryMonth('');setHistoryDay('');}}>显示全部</button>}
                    <span className="text-xs text-slate-500">{historyBusy ? '正在读取记录…' : `${visibleGroups.length} 组 · 点击日期展开正文`}</span>
                    {(historyMessages.length > 10 || historySearch) && <SearchField value={historySearch} onChange={setHistorySearch} aria-label="搜索见面记录" placeholder="搜索见面记录" className="basis-full short:basis-40 short:flex-1" />}
                </div>
                <div ref={historyListRef} className="flex-1 overflow-y-auto p-4 space-y-6 pb-20">
                    {visibleGroups.length === 0 ? <div className="flex flex-col items-center justify-center h-64 text-slate-400 gap-2"><BookOpen size={48} className="opacity-50" /><span className="text-xs text-slate-500">{historyBusy ? '正在读取见面记录…' : deferredHistorySearch ? '未找到匹配的见面记录' : '此范围暂无见面记录'}</span>{!!deferredHistorySearch && (historyMonth || historyDay) && <button className="min-h-[44px] px-4 text-xs text-blue-500" onClick={() => {setHistoryMonth('');setHistoryDay('');}}>显示全部</button>}</div> : visibleGroups.slice(0, historyLimit).map(({ group, hits }) => (
                        <div key={group.id} className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
                            <div className="bg-slate-50 px-4 py-3 border-b border-slate-100 flex gap-3 justify-between items-center">
                                <button className="py-3 -my-3 min-w-0 flex-1 text-left" aria-expanded={expandedHistory.has(group.id)} onClick={() => setExpandedHistory(old => { const next = new Set(old); next.has(group.id) ? next.delete(group.id) : next.add(group.id); return next; })}>
                                    <div className="text-xs font-bold text-slate-600 tracking-wide truncate">
                                        {expandedHistory.has(group.id) ? '▾ ' : '▸ '}
                                        {historyView === 'encounter' ? formatDateHistoryTime(group.startAt, true) : formatDateHistoryDate(group.startAt)}
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-1">
                                        {historyView === 'encounter'
                                            ? (group.hasOpeningAnchor ? '一次完整见面' : '旧记录 · 按日期兼容整理')
                                            : (group.encounterCount > 0 ? `${group.encounterCount} 次见面` : '旧记录')}
                                        {' · '}{group.messages.length} 句{hits.length > 0 && ` · ${hits.length} 句匹配`}
                                    </div>
                                </button>
                                <button
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        exportHistoryGroups([group], `${historyView === 'encounter' ? '本次' : '当天'}_${group.dateKey}`);
                                    }}
                                    disabled={historyBusy}
                                    className="shrink-0 text-xs font-bold text-blue-600 bg-blue-50 px-3 py-1.5 rounded-full disabled:opacity-40"
                                >导出{historyView === 'encounter' ? '本次' : '当天'}</button>
                            </div>
                            {hits.length > 0 && !expandedHistory.has(group.id) && <div className="px-4 py-2">
                                {hits.slice(0, 3).map(hit => (
                                    <button key={hit.id} className="flex w-full min-h-[44px] items-start gap-2 py-2 text-left text-xs leading-5 text-slate-600" onClick={() => { historyJumpRef.current = hit.id; setExpandedHistory(old => new Set(old).add(group.id)); }}>
                                        <span className="shrink-0 text-slate-500">{formatDateHistoryTime(hit.timestamp)}</span>
                                        <span className="min-w-0 flex-1 line-clamp-2">{hit.role === 'user' ? '我' : char.name}：<SearchHighlight snippet text={dateHistoryText(hit)} query={deferredHistorySearch} /></span>
                                    </button>
                                ))}
                                {hits.length > 3 && <div className="pb-1 text-xs text-slate-500">共 {hits.length} 句匹配，仅显示前 3 句</div>}
                            </div>}
                            {expandedHistory.has(group.id) && <div className="p-4 space-y-4">
                                {group.messages.map(m => {
                                    const text = dateHistoryText(m);
                                    const shown = <SearchHighlight text={text} query={deferredHistorySearch} />;
                                    return (
                                        <div
                                            key={m.id}
                                            data-history-message={m.id}
                                            className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'} select-none`}
                                            onTouchStart={(e) => handleHistoryLongPressStart(m, e)}
                                            onTouchEnd={handleHistoryLongPressEnd}
                                            onTouchMove={handleHistoryLongPressEnd}
                                            onMouseDown={(e) => handleHistoryLongPressStart(m, e)}
                                            onMouseUp={handleHistoryLongPressEnd}
                                            onMouseLeave={handleHistoryLongPressEnd}
                                            onContextMenu={(e) => { e.preventDefault(); setHistoryMenuMsg(m); setHistoryMenuPos({ x: e.clientX, y: e.clientY }); }}
                                        >
                                            <div className={`max-w-[90%] text-sm leading-relaxed whitespace-pre-wrap ${m.role === 'user' ? 'text-slate-500 text-right italic' : 'text-slate-800'}`}>
                                                {m.role === 'user' ? <span className="bg-slate-100 px-3 py-2 rounded-xl rounded-tr-none inline-block">{shown}</span> : <span>{text ? shown : '(无内容)'}</span>}
                                            </div>
                                            <div className="text-[11px] text-slate-500 mt-1 px-1">{formatDateHistoryTime(m.timestamp)}</div>
                                        </div>
                                    );
                                })}
                            </div>}
                        </div>
                    ))}
                    {visibleGroups.length > historyLimit && <button className="w-full min-h-[44px] rounded-2xl border border-slate-200 bg-white text-sm font-medium text-slate-600" onClick={() => setHistoryLimit(limit => limit + HISTORY_PAGE)}>加载更多</button>}
                </div>

                {/* Long-press context menu */}
                {historyMenuMsg && (
                    <div
                        className="fixed z-50 bg-white rounded-xl shadow-lg border border-slate-200 overflow-hidden animate-fade-in"
                        style={{ top: Math.min(historyMenuPos.y, window.innerHeight - 120), left: Math.min(historyMenuPos.x, window.innerWidth - 140) }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <button
                            onClick={() => handleHistoryEditOpen(historyMenuMsg)}
                            className="w-full px-5 py-3 text-sm text-left text-slate-700 hover:bg-slate-50 active:bg-slate-100 flex items-center gap-2"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L6.832 19.82a4.5 4.5 0 0 1-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 0 1 1.13-1.897L16.863 4.487Z" /></svg>
                            编辑
                        </button>
                        <div className="border-t border-slate-100" />
                        <button
                            onClick={() => handleHistoryDelete(historyMenuMsg)}
                            className="w-full px-5 py-3 text-sm text-left text-red-500 hover:bg-red-50 active:bg-red-100 flex items-center gap-2"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" /></svg>
                            删除
                        </button>
                    </div>
                )}

                {/* History edit modal */}
                <Modal isOpen={!!historyEditMsg} title="编辑消息" onClose={() => setHistoryEditMsg(null)} footer={
                    <button onClick={handleHistoryEditConfirm} className={MODAL_PRIMARY_BUTTON_CLASS}>保存</button>
                }>
                    <textarea
                        value={historyEditContent}
                        onChange={(e) => setHistoryEditContent(e.target.value)}
                        className="w-full h-48 p-3 border border-slate-200 rounded-xl text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-300"
                    />
                </Modal>
                {confirmDialog}
            </div>
        );
    }

    if (mode === 'entry' && char) {
        return (
            <div className="h-full w-full px-0 relative">
                <DateEntryScreen key={char.id} char={char} experience={experience || dateSessionOptions(char.dateStyleConfig)}
                    onExperienceChange={next => setExperience(dateSessionOptions(next))} onReset={() => setExperience(dateSessionOptions(char.dateStyleConfig))}
                    onSaveDefault={() => updateCharacter(char.id, previous => ({ dateStyleConfig: { ...previous.dateStyleConfig, ...dateSessionOptions(experience || previous.dateStyleConfig) } }))}
                    onBack={showEntryNotice ? dismissEntryNotice : handleBack} onConfirm={choice => {
                        if (choice !== 'direct') return startPeek(char, choice);
                        setPeekStatus(''); setMode('session'); trackEvent('走过去开始见面会话', { 开场: '直接见面' });
                    }} />
                <Modal isOpen={showEntryNotice} title="选择本次见面的开场方式" onClose={dismissEntryNotice}>
                    <div className="space-y-4 text-sm leading-6 text-slate-600">
                        <p><strong className="block text-slate-800">靠近 TA · 你主动走过去</strong>先生成一段开场，看看 TA 此刻在做什么，再由你走过去与 TA 互动。</p>
                        <p><strong className="block text-slate-800">让 TA 靠近 · TA 主动来见你</strong>由角色结合上下文，以合理的方式来到你面前并开场，接下来由你回应。</p>
                        <p><strong className="block text-slate-800">直接见面 · 不生成开场白</strong>直接进入对话，你可以输入内容，也可以点击“继续”让 TA 先回应。</p>
                        <p className="text-xs text-slate-500">请先选择票券，再点击“确认进入”。三种方式都会参考已有上下文，只是开场方式不同，不会清空之前的互动。</p>
                    </div>
                </Modal>
            </div>
        );
    }

    if (mode === 'peek') {
        const opening = extractObservation(peekStatus, { lenient: char.dateObserve?.enabled === true, custom: char.dateObserve?.custom });
        const openingBody = stripDateVoiceTranslations(opening.rest);
        // 重试就是下方的「重新感知」，这里只写原因
        const peekFailureBlock = <GenerationStatus tone="dark" className="mx-8 mb-4 max-w-sm self-center"
            generation={{ running: false, label: '', failure: peekFailure, stop: () => {}, dismiss: () => setPeekFailure(null) }} />;
        return (
            <div className="h-full w-full bg-black relative flex flex-col font-sans overflow-hidden" data-statusbar-tone="light">
                <button onClick={handleBack} className="absolute top-12 left-[max(1.25rem,var(--safe-left,0px))] z-20 p-3 text-neutral-400" aria-label="返回"><CaretLeft size={22} /></button>
                <div className="pt-24 short:pt-10 flex flex-col items-center z-10 shrink-0">
                     <div className="text-xs font-mono text-neutral-500 mb-2 tracking-[0.2em] font-medium">{virtualTime.day.toUpperCase()} {formatTime()}</div>
                     <h2 className="text-4xl short:text-2xl font-light text-white tracking-[0.3em] uppercase">{char.name}</h2>
                </div>
                {peekLoading && (
                    <div className="flex-1 flex flex-col items-center justify-center -mt-20 short:mt-0 z-10">
                        <div className="w-12 h-[1px] bg-neutral-800 mb-12 short:mb-4"></div>
                        <div className="w-[1px] h-12 bg-gradient-to-b from-transparent via-white to-transparent animate-pulse mb-6"></div>
                        <p className="text-sm font-light text-neutral-400 italic tracking-widest">{retryNotice || '正在感知...'}</p>
                        <button type="button" className="mt-6 flex items-center gap-2 rounded-full border border-white/20 h-11 px-5 text-xs text-white" onClick={() => {
                            if (!peekGeneration.current?.stop('停止')) return;
                            peekRequestRef.current++;
                            setPeekLoading(false);
                            if (!peekStatus) setMode('entry');
                        }}><span aria-hidden="true" className="w-2.5 h-2.5 rounded-sm bg-current" />停止生成</button>
                    </div>
                )}
                {!peekLoading && peekStatus && (
                    <div className="flex-1 min-h-0 flex flex-col px-8 pb-10 short:pb-[max(0.75rem,var(--safe-bottom,0px))] z-10 animate-fade-in">
                        <div className="flex-1 overflow-y-auto no-scrollbar mb-8 mask-image-gradient pt-8 short:mb-3 short:pt-3"><div className="min-h-full flex flex-col justify-center">{char.dateObserve?.enabled && hasObservation(opening.observation) && <div className="mb-6"><ObserveHUD observation={opening.observation} variant="card" charName={char.name} config={char.dateObserve} /></div>}<p className="text-neutral-300 text-[15px] leading-8 tracking-wide text-justify font-light whitespace-pre-wrap">{openingBody}</p></div></div>
                        {peekFailureBlock}
                        <div className="shrink-0 flex flex-col items-center gap-6 short:gap-3">
                             <div className="w-full flex gap-3">
                                 {/* 修改这里：调用 handleEnterSession 确保开场白被保存 */}
                                  <button onClick={handleEnterSession} className="flex-1 h-14 short:h-11 bg-white text-black rounded-full font-bold tracking-[0.1em] text-sm shadow-[0_0_20px_rgba(255,255,255,0.1)] active:scale-95 transition-transform hover:bg-neutral-200">{openingMode === 'invite' ? '见到 TA' : '走过去'}</button>
                                 <button aria-label="重新感知" onClick={() => { trackEvent('重新感知一次角色状态'); startPeek(char); }} className="w-14 h-14 short:h-11 bg-neutral-800 text-white rounded-full flex items-center justify-center border border-neutral-700 shadow-lg active:scale-90 transition-transform"><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-6 h-6"><path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" /></svg></button>
                             </div>
                             <div className="flex flex-col short:flex-row items-center gap-5 short:gap-8 text-xs text-neutral-400 font-medium tracking-wider"><button onClick={() => { setPreviousMode('peek'); setMode('settings'); trackEvent('打开见面设置面板', { from: 'peek' }); }} className="relative before:absolute before:-inset-x-4 before:-inset-y-2.5 before:content-[''] hover:text-neutral-200 transition-colors">布置场景 / 设定立绘</button><button onClick={handleBack} className="relative before:absolute before:-inset-x-4 before:-inset-y-2.5 before:content-[''] hover:text-neutral-200 transition-colors">悄悄离开</button></div>
                        </div>
                    </div>
                )}
                {/* 兜底：感知结束但 peekStatus 为空（历史上模型空回复会走到这）——
                    以前这里什么都不渲染，页面只剩角色名的纯黑屏，连退出按钮都没有 */}
                {!peekLoading && !peekStatus && (
                    <div className="flex-1 flex flex-col items-center justify-center gap-8 -mt-20 short:mt-0 short:gap-4 z-10 animate-fade-in">
                        <p className="text-sm font-light text-neutral-400 italic tracking-widest">未能感知到 {char.name} 的状态</p>
                        {peekFailureBlock}
                        <button onClick={() => { trackEvent('重新感知一次角色状态'); startPeek(char); }} className="h-12 px-10 bg-white text-black rounded-full font-bold tracking-[0.1em] text-sm active:scale-95 transition-transform hover:bg-neutral-200">重新感知</button>
                        <button onClick={handleBack} className="relative before:absolute before:-inset-x-4 before:-inset-y-2.5 before:content-[''] text-xs text-neutral-400 font-medium tracking-wider hover:text-neutral-200 transition-colors">悄悄离开</button>
                    </div>
                )}
            </div>
        );
    }

    if (mode === 'settings') {
        return <DateSettings char={char} onBack={() => setMode(previousMode)}
            experience={previousMode === 'peek' ? experience : undefined}
            onExperienceChange={previousMode === 'peek' ? setExperience : undefined} />;
    }

    if (mode === 'session') {
        if (restoring) return <div className="h-full w-full bg-black" data-statusbar-tone="light" />;
        const fromResumed = resumed?.encounterId === encounterIdRef.current ? restored ?? resumed : null;
        const fromRegistry = reattached?.encounterId === encounterIdRef.current ? reattached : null;
        return (
            <>
                <DateSession
                    experience={experience}
                    onExperienceChange={setExperience}
                    char={char}
                    userProfile={userProfile}
                    messages={dateMessages}
                    peekStatus={peekStatus}
                    initialState={fromResumed?.state ?? undefined}
                    snapshotRef={snapshotRef}
                    pendingTurn={fromRegistry ? fromRegistry.pendingTurn : resumed?.encounterId === encounterIdRef.current ? resumed.pendingTurn : undefined}
                    restoredTurn={fromRegistry?.kind}
                    encounterId={encounterIdRef.current}
                    onSendMessage={(text, kind) => startTurn('见面对话', generation => handleSendMessage(generation, text, kind))}
                    onReroll={() => startTurn(dateMessages.at(-1)?.metadata?.isOpening ? '重随见面开场' : '重随见面回复', handleReroll)}
                    onStopGeneration={() => stopTurnRef.current?.('停止') ?? false}
                    onExit={onExitSession}
                    onEditMessage={(msg) => { setEditTargetMsg(msg); setEditContent(msg.content); setIsEditModalOpen(true); }}
                    onDeleteMessage={handleDeleteMessage}
                    onDeleteMessages={handleDeleteMessages}
                    onSettings={() => {}} // Removed parent state change, DateSession handles it internally now
                    onLoadMoreHistory={handleLoadMoreDateHistory}
                    historyLoading={dateHistoryLoading}
                    historyError={dateHistoryError}
                    historyReachedEnd={dateHistoryReachedEnd}
                />

                {/* 记忆整理中 — 顶部浮动胶囊（与聊天侧外观一致） */}
                {memoryPalaceStatus && (
                    <div
                        className="absolute top-[76px] left-1/2 z-[150] animate-fade-in"
                        style={{ transform: 'translateX(-50%)', pointerEvents: 'none', willChange: 'transform, opacity' }}
                    >
                        <div
                            className="flex items-center gap-2.5 pl-2.5 pr-3.5 py-2 max-w-[18rem]"
                            style={{
                                background: 'rgba(255,255,255,0.88)',
                                borderRadius: 999,
                                border: '1px solid rgba(99,102,241,0.18)',
                                boxShadow: '0 6px 18px -6px rgba(15,23,42,0.22)',
                            }}
                        >
                            <span
                                className="shrink-0 inline-block w-3.5 h-3.5 rounded-full border-2 border-slate-200 animate-spin"
                                style={{ borderTopColor: '#6366f1', animationDuration: '0.9s' }}
                            />
                            <span className="text-[11px] font-semibold text-slate-700 whitespace-nowrap">
                                {char.name}正在沉思
                            </span>
                            <span className="text-[11px] text-slate-500 truncate">{memoryPalaceStatus}</span>
                        </div>
                    </div>
                )}

                {/* 记忆整理结果 — 弹窗 */}
                {memoryPalaceResult && (
                    <div
                        className="absolute inset-0 z-[200] flex items-center justify-center p-4 animate-fade-in"
                        style={{ pointerEvents: 'all', background: 'rgba(15,23,42,0.55)' }}
                        onClick={() => setMemoryPalaceResult(null)}
                    >
                        <div
                            className="w-full max-w-sm max-h-[82vh] overflow-hidden flex flex-col relative"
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
                            <div className="px-6 pt-7 pb-4 text-center">
                                <div
                                    className="w-14 h-14 mx-auto rounded-2xl flex items-center justify-center mb-3"
                                    style={{
                                        background: 'linear-gradient(135deg, rgba(99,102,241,0.12), rgba(129,140,248,0.06))',
                                        border: '1px solid rgba(99,102,241,0.15)',
                                    }}
                                >
                                    <span style={{ fontSize: 26 }}>🗂️</span>
                                </div>
                                <div className="text-[10px] tracking-[0.25em] uppercase font-semibold" style={{ color: '#6366f1' }}>Memory Palace</div>
                                <p className="text-[17px] font-bold mt-1" style={{ color: '#0f172a' }}>记忆整理完成</p>
                                <p className="text-xs text-slate-500 mt-1">
                                    新增 {memoryPalaceResult.stored} 条 · 去重跳过 {memoryPalaceResult.skipped} 条
                                    {memoryPalaceResult.batches.length > 1 && ` · ${memoryPalaceResult.batches.length} 批`}
                                </p>
                                {memoryPalaceResult.batches.some(b => !b.ok) && (
                                    <p className="text-xs text-red-600 mt-1">
                                        {memoryPalaceResult.batches.filter(b => !b.ok).map(b => `第 ${b.index} 批失败`).join(', ')}
                                    </p>
                                )}
                            </div>
                            <div className="flex-1 overflow-y-auto px-5 pb-4 space-y-2 no-scrollbar">
                                {memoryPalaceResult.memories.map((m, i) => {
                                    const roomMeta: Record<string, { label: string; color: string }> = {
                                        living_room: { label: '客厅', color: '#f59e0b' },
                                        bedroom: { label: '卧室', color: '#8b5cf6' },
                                        study: { label: '书房', color: '#0ea5e9' },
                                        user_room: { label: '用户房间', color: '#ec4899' },
                                        self_room: { label: '自我房间', color: '#10b981' },
                                        attic: { label: '阁楼', color: '#6366f1' },
                                        windowsill: { label: '窗台', color: '#14b8a6' },
                                    };
                                    const meta = roomMeta[m.room] || { label: m.room, color: '#64748b' };
                                    const roomLabel = getRoomLabel(m.room as any, userProfile?.name) || meta.label;
                                    return (
                                        <div
                                            key={i}
                                            className="p-3 rounded-2xl"
                                            style={{
                                                background: 'rgba(255,255,255,0.75)',
                                                border: `1px solid ${meta.color}22`,
                                                boxShadow: `0 2px 8px ${meta.color}14, inset 0 1px 0 rgba(255,255,255,0.8)`,
                                            }}
                                        >
                                            <div className="flex items-center gap-2 mb-1.5">
                                                <span className="text-[11px] px-2 py-0.5 rounded-full font-semibold"
                                                    style={{ background: `${meta.color}18`, color: meta.color }}
                                                >
                                                    {roomLabel}
                                                </span>
                                                <span className="text-[11px] text-slate-500">{m.mood}</span>
                                                <span className="text-[10px] font-bold ml-auto" style={{ color: '#f59e0b' }}>{'★'.repeat(Math.min(m.importance, 5))}</span>
                                            </div>
                                            <p className="text-[12px] text-slate-700 leading-relaxed">{m.content}</p>
                                            {m.tags.length > 0 && (
                                                <div className="flex gap-1 mt-2 flex-wrap">
                                                    {m.tags.map((t, j) => (
                                                        <span key={j} className="text-[11px] px-1.5 py-0.5 rounded-full"
                                                            style={{ background: 'rgba(148,163,184,0.15)', color: '#475569' }}
                                                        >{t}</span>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                                {memoryPalaceResult.memories.length === 0 && (
                                    <p className="text-center text-xs text-slate-500 py-4">本次未提取到新记忆</p>
                                )}
                            </div>
                            <div className="px-6 pb-6 pt-2">
                                <button
                                    onClick={() => setMemoryPalaceResult(null)}
                                    className="w-full py-3 text-white text-[13px] font-bold rounded-2xl active:scale-[0.98] transition-transform"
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

                {/* Global Message Edit Modal for Session Mode */}
                <Modal isOpen={isEditModalOpen} title="编辑内容" onClose={() => setIsEditModalOpen(false)} footer={<button onClick={confirmEditMessage} className={MODAL_PRIMARY_BUTTON_CLASS}>保存</button>}>
                    <textarea value={editContent} onChange={e => setEditContent(e.target.value)} className="w-full h-32 bg-slate-100 rounded-2xl p-4 resize-none focus:ring-1 focus:ring-primary/20 transition-all text-sm leading-relaxed" />
                </Modal>
            </>
        );
    }

    return null;
};

export default DateApp;
import { useAppShortcut } from '../utils/appShortcutLaunch';
import { AppID as ShortcutAppID } from '../types';
