import {meetingAppearance, MEETING_READING_CSS, meetingCustomCss} from '../../utils/meetingAppearance';
import React, { useState, useEffect, useRef, forwardRef, useImperativeHandle } from 'react';
import { CharacterProfile, Message, DateState, DialogueItem, UserProfile, DateObservation, DateExperienceConfig } from '../../types';
import Modal from '../../components/os/Modal';
import { useOS } from '../../context/OSContext';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { useLlmRetryNotice } from '../../hooks/useLlmRetryNotice';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';

import DateSettings from './DateSettings';
import { dateSpritesForSkin } from '../../utils/dateSprites';
import DateDialogueText, { type DateDialogueTextHandle } from './DateDialogueText';
import ObserveHUD from './ObserveHUD';
import { extractObservation, hasObservation } from '../../utils/datePrompts';
import { useBlobRefUrl } from '../../utils/blobRef';
import TokenImg from '../os/TokenImg';

import { VALID_EMOTIONS } from '../../utils/minimaxTts';
import {
    canSynthesizeSpeech,
    characterHasVoice,
    cleanTextForTtsProvider,
    stripTtsMarkupForDisplay,
    synthesizeSpeech,
} from '../../utils/ttsRouter';

import { getPendingReplyText } from '../../utils/pendingReply';
import { MeetingStoppedError } from '../../utils/meetingGeneration';
import { describeGenerationError } from '../../utils/generationRuns';
import type { ErrorAdvice } from '../../utils/errorSelfCheck';
import GenerationStatus from '../os/GenerationStatus';
import { fetchBlobForShare } from '../../utils/shareExport';
import VoiceFavoriteActionSheet from '../voice/VoiceFavoriteActionSheet';
import { getVoiceFavorite, makeVoiceFavoriteId, removeVoiceFavorite, saveVoiceFavorite } from '../../utils/voiceFavorites';
import { MEETING_CONTINUE_DISPLAY_TEXT } from '../../utils/meetingContinue';
import { VOICE_LANGUAGE_OPTIONS, voiceLanguageAnalyticsValue, voiceLanguageLabel } from '../../utils/voiceLanguage';
import { trackEvent } from '../../utils/analytics';
import { SARSpeechSwitch } from '../sar/SARSpeechSwitch';
import { resolveSARDateSpeech } from '../../utils/sarDatePresentation';
import { extractDateDialogueText as extractDialogueText, normalizeDateVoiceLines, stripDateVoiceTranslations, resolveDateSpeechText, buildDateReadingScript, dateVoiceCacheKey } from '../../utils/dateVoiceText';
import { isElevenLabsV4Model } from '../../utils/elevenLabsModels';
import { useStreamingVoice } from '../../hooks/useStreamingVoice';
import StreamingVoiceBar from '../voice/StreamingVoiceBar';
import { streamElevenLabsSpeech, type StreamedVoice } from '../../utils/elevenLabsStream';
import { useDateReadingScroll } from '../../utils/useDateReadingScroll';
import { DATE_ACTION_KINDS, getDateActionChoices, type DateActionChoice } from '../../utils/dateActionChoices';
import DateActionOverlay from './DateActionOverlay';
import { hasSeenDateInputGuide, markDateInputGuideSeen } from '../../utils/dateEntryGuide';

// 语音情绪标记 [v:xxx]：跟立绘情绪 [emotion] 分开的独立通道。立绘的 happy 是
// 夸张的表情、语音的 happy 是音色情绪，两者强度/语义差异大，不能一概而论。
// 所以语音情绪由 LLM 用 [v:xxx] 单独标，没标就不传（让 MiniMax 自然朗读）。
// 从一行里抽出 [v:xxx]，返回 { voiceEmotion, rest（已剥掉该标记的文本）}。
const VOICE_EMOTION_TAG_RE = /\[v:\s*([a-zA-Z]+)\s*\]/i;
const extractVoiceEmotionTag = (line: string): { voiceEmotion?: string; rest: string } => {
    let voiceEmotion: string | undefined;
    const rest = line.replace(VOICE_EMOTION_TAG_RE, (_m, e: string) => {
        const k = (e || '').toLowerCase();
        if (VALID_EMOTIONS.has(k)) voiceEmotion = k;
        return '';
    });
    return { voiceEmotion, rest };
};

// Helper: Parse dialogue with simple state machine
const isContextNoise = (line: string) => {
    const l = line.trim().toLowerCase();
    if (l.startsWith('(') && l.endsWith(')')) {
        if (l.includes('in person') || l.includes('face-to-face') || l.includes('location') || l.includes('time')) return true;
    }
    if (l.startsWith('[system') || l.startsWith('(system')) return true;
    return false;
};

// Helper: Strip emotion tags like [shy], [happy] for pure text display
const cleanTextForDisplay = (text: string) => {
    // Remove content inside brackets [] and trim extra spaces
    // Also remove typical system prompts if any leak through
    return stripDateVoiceTranslations(text).replace(/\[.*?\]/g, '').trim();
};

// Helper: Check if a line is dialogue (starts with quoted speech "...")
// A dialogue line must BEGIN with a quote character (after trimming).
// Lines that merely contain incidental quotes (e.g. 把"项圈草图"塞进...) are narration.
const isDialogueLine = (text: string) => {
    const clean = cleanTextForDisplay(text);
    return /^[""\u201C\u300C]/.test(clean);
};

export const parseDialogue = (fullText: string, initialEmotion: string = 'normal'): DialogueItem[] => {
    if (!fullText) return [];
    const lines = normalizeDateVoiceLines(fullText).split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const results: DialogueItem[] = [];
    let currentEmotion = initialEmotion;

    for (const rawLine of lines) {
        if (isContextNoise(rawLine)) continue;
        // 先把独立的语音情绪标记 [v:xxx] 抽出来（跟立绘情绪互不影响），再解析立绘标签
        const { voiceEmotion, rest } = extractVoiceEmotionTag(rawLine);
        const line = rest.trim();
        if (!line) continue;
        const tagMatch = line.match(/^\[([a-zA-Z0-9_\-]+)\]\s*(.*)/);
        let content = line;

        if (tagMatch) {
            currentEmotion = tagMatch[1].toLowerCase();
            content = tagMatch[2];
        } else {
            const standaloneTag = line.match(/^\[([a-zA-Z0-9_\-]+)\]$/);
            if (standaloneTag) {
                currentEmotion = standaloneTag[1].toLowerCase();
                continue;
            }
        }
        if (content) {
            results.push({ text: content, emotion: currentEmotion, voiceEmotion });
        }
    }
    return results;
};

const getSARSurface = (message: Message): string | undefined => {
    const value = message.metadata?.sarModuleSurface?.surface;
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
};

const WAITING_TEXT = '等待对方出现……';

/** 页面重开后还原的场次只带着画面开关，台词从交出那一轮时的上一条回复拼回来，停在它的最后一句。 */
export const rebuildDateState = (base: DateState, previousReply: Message | null, char: CharacterProfile): DateState => {
    const lastAssistantContent = previousReply ? getSARSurface(previousReply) || previousReply.content || '' : '';
    const { observation, rest } = extractObservation(lastAssistantContent, { lenient: char.dateObserve?.enabled === true, custom: char.dateObserve?.custom });
    const dialogueBatch = parseDialogue(rest, 'normal');
    return {
        ...base, dialogueBatch, currentText: dialogueBatch.at(-1)?.text ?? WAITING_TEXT, lastAssistantContent,
        ...(hasObservation(observation) ? { observation } : {}),
    };
};

interface DateSessionProps {
    experience?: DateExperienceConfig;
    onExperienceChange?: (value: DateExperienceConfig) => void;
    char: CharacterProfile;
    userProfile: UserProfile;
    messages: Message[]; // The DB messages for history/novel mode
    peekStatus: string;  // Initial text from the Peek phase
    initialState?: DateState; // Resume state
    /** 每次渲染写入当前画面状态，挂起时父组件从这里取（见 docs/date-leave-reminder.md）。 */
    snapshotRef?: React.MutableRefObject<DateState | null>;
    /** 不由这个画面发起、还没落定的那次回复：显示「正在输入」，落定前不让重试。打开画面时就有，或中途接上。 */
    pendingTurn?: Promise<unknown>;
    /** pendingTurn 是从登记表接回来的那一轮：失败时重试按它的种类走，到了的回复连观测一起更新。 */
    restoredTurn?: 'send' | 'reroll';
    encounterId?: string;
    onSendMessage: (text: string, kind?: 'continue') => Promise<string>; // Returns AI content
    onReroll: () => Promise<string>;
    onStopGeneration?: () => boolean;
    onExit: () => void;
    onEditMessage: (msg: Message) => void;
    onDeleteMessage: (msg: Message) => void;
    onDeleteMessages: (ids: number[]) => Promise<void>;
    onSettings: () => void;
    /** 按游标加载更早的 50 条记录。 */
    onLoadMoreHistory?: () => Promise<void>;
    historyLoading?: boolean;
    historyError?: string;
    /** 库里的见面记录是否已经取完。 */
    historyReachedEnd?: boolean;
}

const REQUIRED_EMOTIONS_SET = ['normal', 'happy', 'angry', 'sad', 'shy'];

type DateSpeechResult = { url: string; spokenText: string; recording?: StreamedVoice };
type DateVoiceFavoriteTarget = {
    sourceKey: string;
    originalText: string;
    sourceTimestamp: number;
    voiceEmotion?: string;
    speechText?: string;
};

const ReadingAvatar: React.FC<{ src?: string; name: string; light: boolean }> = ({ src, name, light }) => {
    const [imageFailed, setImageFailed] = useState(false);
    useEffect(() => setImageFailed(false), [src]);

    // TokenImg 会把 blobref 令牌解析成可用 url，这里只判「有没有头像」和「加载失败没」
    const canShowImage = !!src && !imageFailed;
    return (
        <div
            className={`mt-1 h-9 w-9 shrink-0 overflow-hidden rounded-full ring-1 shadow-sm ${
                light ? 'bg-stone-200 text-stone-500 ring-stone-300/70' : 'bg-white/10 text-white/70 ring-white/15'
            }`}
            aria-hidden="true"
        >
            {canShowImage ? (
                <TokenImg
                    value={src}
                    alt=""
                    className="h-full w-full object-cover"
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setImageFailed(true)}
                />
            ) : (
                <span className="flex h-full w-full items-center justify-center text-xs font-bold">
                    {(name || '·').trim().slice(0, 1) || '·'}
                </span>
            )}
        </div>
    );
};

const DateSession: React.FC<DateSessionProps> = ({ 
    experience, onExperienceChange,
    onLoadMoreHistory,
    historyLoading = false,
    historyError = '',
    historyReachedEnd = true,
    char, 
    userProfile,
    messages: historyMessages,
    peekStatus, 
    initialState,
    snapshotRef,
    pendingTurn,
    restoredTurn,
    encounterId,
    onSendMessage, 
    onReroll, 
    onStopGeneration,
    onExit,
    onEditMessage,
    onDeleteMessage,
    onDeleteMessages,
    onSettings
}) => {
    const { addToast, registerBackHandler, apiConfig, updateCharacter } = useOS();
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    
    const readingStyle = meetingAppearance(char.dateAppearance);
    const readingCss = React.useMemo(() => MEETING_READING_CSS + '\n' + meetingCustomCss(char.dateAppearance), [char.dateAppearance]);
    const decoratedReading = readingStyle.id !== 'none';
    const lightReading = decoratedReading ? readingStyle.id !== 'night' : char.dateLightReading;
    // Core VN State
    const [isNovelMode, setIsNovelMode] = useState(decoratedReading);
    useEffect(() => { if (decoratedReading) setIsNovelMode(true); }, [readingStyle.id]);
    const [bgImage, setBgImage] = useState<string>(char.dateBackground || '');
    // bgImage state 里存的一直是原始字段值（令牌 / data: / 外链），只在渲染这一刻解析成能喂 CSS 的 url
    const bgImageUrl = useBlobRefUrl(bgImage);
    const [currentSprite, setCurrentSprite] = useState<string>('');
    const [currentSpriteKey, setCurrentSpriteKey] = useState<string>('');
    const [spriteFailed, setSpriteFailed] = useState(false);
    useEffect(() => setSpriteFailed(false), [currentSprite]);
    const [spriteConfig, setSpriteConfig] = useState(char.spriteConfig || { scale: 1, x: 0, y: 0 });
    
    // Dialogue Engine State
    const [dialogueQueue, setDialogueQueue] = useState<DialogueItem[]>([]);
    const [dialogueBatch, setDialogueBatch] = useState<DialogueItem[]>([]); // For replaying current batch
    const [currentText, setCurrentText] = useState('');
    const [isTextAnimating, setIsTextAnimating] = useState(false);
    const dialogueTextRef = useRef<DateDialogueTextHandle>(null);

    // 观测协议 OBSERVE：当前批次解析出的结构化观测，驱动全息 HUD
    const observeEnabled = !!char.dateObserve?.enabled;
    const [observation, setObservation] = useState<DateObservation | null>(initialState?.observation ?? null);
    
    // Interaction State
    const messages = React.useMemo(() => encounterId ? historyMessages.filter(message => message.metadata?.dateEncounterId === encounterId) : historyMessages, [historyMessages, encounterId]);
    const [input, setInput] = useState(initialState?.draftInput ?? '');
    const [showInputBox, setShowInputBox] = useState(false);
    const [expandedInput, setExpandedInput] = useState(false);
    useEffect(() => { if (!showInputBox) setExpandedInput(false); }, [showInputBox]);
    useLocalBackHandler(() => { setExpandedInput(false); return true; }, 63, expandedInput && showInputBox);
    const [inputGuideSeen, setInputGuideSeen] = useState(hasSeenDateInputGuide);
    const inputGuideId = React.useId();
    useEffect(() => {
        if (!showInputBox || inputGuideSeen) return;
        markDateInputGuideSeen();
        setInputGuideSeen(true);
    }, [showInputBox, inputGuideSeen]);
    const [isTyping, setIsTyping] = useState(!!pendingTurn); // Waiting for API
    const retryNotice = useLlmRetryNotice(`date:${char.id}`);
    const [turnFailure, setTurnFailure] = useState<{ failure: ErrorAdvice; reroll?: boolean } | null>(null);
    /** 阅读和立绘两种模式都在输入框上方写明原因。用户停止的不算。 */
    const showTurnFailure = (error: unknown, reroll = false) => {
        const failure = error instanceof MeetingStoppedError ? null : describeGenerationError(error);
        if (!failure) return;
        console.warn('[date] 本轮生成未完成', error);
        setTurnFailure({ failure, reroll });
        setShowInputBox(true);
    };
    const [isShowingOpening, setIsShowingOpening] = useState(initialState ? !!initialState.showingOpening : !!peekStatus); // True until first user interaction
    // API 失败时本地记住本轮输入，不依赖父组件的 DB 刷新是否已经完成；用户可直接点重试。
    const [pendingRetryText, setPendingRetryText] = useState('');
    const actionChoices = React.useMemo(() => getDateActionChoices(messages), [messages]);
    const choicesEnabled = char.dateActionChoicesEnabled === true;
    const latestMessageId = messages[messages.length - 1]?.id;
    const [choicePanel, setChoicePanel] = useState<{ messageId: number; open: boolean }>();
    const setChoicesOpen = (open: boolean) => {
        if (latestMessageId != null) setChoicePanel({ messageId: latestMessageId, open });
    };
    const choicesReady = choicesEnabled && !isTyping && !pendingRetryText && actionChoices.length > 0
        && (isNovelMode || (!isTextAnimating && dialogueQueue.length === 0));
    const offerChoices = choicesReady && (choicePanel && choicePanel.messageId === latestMessageId ? choicePanel.open : !isNovelMode);
    const inputVisible = showInputBox && !isTyping;
    const inputFieldRef = useRef<HTMLTextAreaElement>(null);
    const chooseAction = (choice: DateActionChoice) => {
        if (isTyping) return;
        setInput(previous => previous.trim() ? `${previous.trimEnd()}\n${choice.text}` : choice.text);
        setChoicesOpen(false);
        setShowInputBox(true);
        const kind = DATE_ACTION_KINDS.find(item => item.id === choice.kind);
        if (kind) trackEvent('选用见面行动建议', { 方向: kind.id });
        requestAnimationFrame(() => inputFieldRef.current?.focus());
    };
    const [sarTruthMessageIds, setSarTruthMessageIds] = useState<Set<number>>(new Set());
    const [sarVisualTruth, setSarVisualTruth] = useState(false);

    const sarSpeech = React.useMemo(() => {
        return messages.filter(message => message.role === 'assistant' && getSARSurface(message)).map(message => {
            const parse = (text: string) => parseDialogue(extractObservation(text, { lenient: observeEnabled, custom: char.dateObserve?.custom }).rest);
            return { id: message.id, moduleTitle: message.metadata?.sarModuleSurface?.moduleTitle || '临时模块',
                surface: parse(getSARSurface(message)!), canonical: parse(message.content || '') };
        });
    }, [messages, observeEnabled, char.dateObserve?.custom]);
    const currentSarPair = React.useMemo(() => resolveSARDateSpeech(sarSpeech, dialogueBatch, dialogueQueue.length, currentText),
        [sarSpeech, dialogueBatch, dialogueQueue.length, currentText]);
    const galShownText = currentSarPair ? (sarVisualTruth ? currentSarPair.canonical : currentSarPair.surface) : currentText;

    useEffect(() => {
        if (!getPendingReplyText(messages)) setPendingRetryText('');
    }, [messages]);
    
    // Settings Overlay State (Internal)
    const [showSettings, setShowSettings] = useState(false);

    // 顶栏折叠菜单：常驻只留「输入」+「菜单」两钮，低频操作全收进来
    const [showMenu, setShowMenu] = useState(false);

    // Edit Msg Logic
    const [modalType, setModalType] = useState<'none' | 'options'>('none');
    const [selectedMessage, setSelectedMessage] = useState<Message | null>(null);
    const [isBatchSelectMode, setIsBatchSelectMode] = useState(false);
    const [selectedMsgIds, setSelectedMsgIds] = useState<Set<number>>(new Set());
    const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const touchStartRef = useRef<{x: number, y: number} | null>(null);

    // GAL、阅读与收藏共享完整音频缓存，按台词、语言和合成参数区分。
    const [dateVoicePlaying, setDateVoicePlaying] = useState(false);
    const [galVoiceLoading, setGalVoiceLoading] = useState(false);
    const [showVoiceLangPicker, setShowVoiceLangPicker] = useState(false);
    const voiceCacheRef = useRef<Record<string, DateSpeechResult>>({});
    const [novelVoiceLoading, setNovelVoiceLoading] = useState<Set<string>>(new Set());
    const [novelPlayingId, setNovelPlayingId] = useState<string | null>(null);

    const dateAudioRef = useRef<HTMLAudioElement | null>(null);
    const streamingVoice = useStreamingVoice(char.id);
    const dateVoiceGenerationRef = useRef(0);
    const dateStreamUrls = useRef(new Set<string>());
    const stopDateStream = () => { dateVoiceGenerationRef.current += 1; streamingVoice.stop(); };
    // 非流式合成每次都新建一个 blob: 地址存进缓存，只有这里会用它；不回收的话每次见面都留着整段音频
    const revokeOwnedVoiceUrl = (url: string) => { if (url.startsWith('blob:')) URL.revokeObjectURL(url); };
    useEffect(() => () => {
        dateVoiceGenerationRef.current += 1;
        dateStreamUrls.current.forEach(url => URL.revokeObjectURL(url));
        dateStreamUrls.current.clear();
        Object.values(voiceCacheRef.current).forEach(speech => revokeOwnedVoiceUrl(speech.url));
        voiceCacheRef.current = {};
    }, [char.id]);
    useEffect(() => {
        if (apiConfig.ttsProvider !== 'elevenlabs') return;
        const state = streamingVoice.state;
        setDateVoicePlaying(state?.status === 'playing');
        setGalVoiceLoading(state?.id === 'gal' && state.status === 'loading');
        setNovelPlayingId(state && ['loading', 'playing'].includes(state.status) ? state.id : null);
    }, [streamingVoice.state, apiConfig.ttsProvider]);
    const voiceEnabled = !!char.dateVoiceEnabled;
    const voiceLang = char.dateVoiceLang || '';
    // 鱼声的标签由 cleanTextForTtsFish 按模型收敛，这里删掉就到不了合成
    const preserveAudioTags = apiConfig.ttsProvider === 'fishaudio'
        || (apiConfig.ttsProvider === 'elevenlabs' && isElevenLabsV4Model(apiConfig.elevenLabsModel));
    // Bridges the current line's VOICE emotion ([v:xxx], 跟立绘情绪分开) to the GAL
    // voice effect (which keys off currentText only). undefined = 不传情绪，自然朗读。
    // A ref so it doesn't churn the effect's deps.
    const currentLineEmotionRef = useRef<string | undefined>(undefined);
    const [voiceFavoriteTarget, setVoiceFavoriteTarget] = useState<DateVoiceFavoriteTarget | null>(null);
    const [voiceFavoriteSaved, setVoiceFavoriteSaved] = useState(false);
    const [voiceFavoriteBusy, setVoiceFavoriteBusy] = useState(false);
    const voiceFavoriteLongPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const voiceFavoriteLongPressTriggered = useRef(false);

    const speechTextForLine = (text: string) => resolveDateSpeechText(text, voiceLang, preserveAudioTags);
    const displayTextForLine = (text: string) => stripTtsMarkupForDisplay(cleanTextForDisplay(text), apiConfig);
    const speechCacheKey = (text: string, emotion?: string) => dateVoiceCacheKey(text, char, apiConfig, emotion);
    // Parse reading content only when its source or presentation settings change, never per keystroke.
    const readingMessages = React.useMemo(() => isNovelMode ? historyMessages.map(msg => {
        const surface = getSARSurface(msg);
        const shown = surface && !sarTruthMessageIds.has(msg.id) ? surface : msg.content;
        const { observation: msgObs, rest } = msg.role === 'user'
            ? { observation: null, rest: '' }
            : extractObservation(shown || '', { lenient: observeEnabled, custom: char.dateObserve?.custom });
        const lines = normalizeDateVoiceLines(rest || '').split('\n');
        const readingLines = lines.map((line, idx) => {
            const cleanLine = cleanTextForDisplay(line);
            const lineIsDialogue = isDialogueLine(line);
            const nextLine = lines[idx + 1] || '';
            const joinsNarration = !lineIsDialogue && !!cleanTextForDisplay(nextLine) && !isDialogueLine(nextLine)
                && line.match(/^\[([\w-]+)\]/)?.[1] === nextLine.match(/^\[([\w-]+)\]/)?.[1];
            const lineKey = `${msg.id}-${idx}`;
            const parsedVoiceLine = extractVoiceEmotionTag(line);
            const dialogueText = resolveDateSpeechText(parsedVoiceLine.rest, voiceLang, preserveAudioTags);
            const voiceTarget: DateVoiceFavoriteTarget = {
                sourceKey: `${char.id}:${lineKey}`, originalText: extractDialogueText(parsedVoiceLine.rest),
                speechText: dialogueText, sourceTimestamp: msg.timestamp, voiceEmotion: parsedVoiceLine.voiceEmotion,
            };
            return { cleanLine, lineIsDialogue, joinsNarration, lineKey, parsedVoiceLine, dialogueText, voiceTarget };
        });
        return { msg, userText: msg.role === 'user' ? cleanTextForDisplay(shown) : '', msgObs, readingLines };
    }) : [], [isNovelMode, historyMessages, sarTruthMessageIds, observeEnabled, char.dateObserve?.custom, char.id, voiceLang, preserveAudioTags]);
    const speakDateText = async (text: string, emotion?: string, streamId?: string): Promise<DateSpeechResult | null> => {
        const generation = dateVoiceGenerationRef.current;
        const voiceCache = voiceCacheRef.current;
        const cacheKey = speechCacheKey(text, emotion);
        try {
            const cached = voiceCacheRef.current[cacheKey];
            if (cached) {
                if (streamId && cached.recording) {
                    dateAudioRef.current?.pause();
                    await streamingVoice.replay(streamId, cached.recording);
                }
                return cached;
            }
            if (!canSynthesizeSpeech(char, apiConfig)) return null;
            const ttsText = cleanTextForTtsProvider(text, apiConfig, char);
            if (!ttsText || ttsText.length < 2) return null;
            if (apiConfig.ttsProvider === 'elevenlabs') {
                if (generation !== dateVoiceGenerationRef.current) return null;
                if (streamId) dateAudioRef.current?.pause();
                const options = { languageBoost: voiceLang || undefined, emotion };
                const recording = streamId
                    ? await streamingVoice.speak(streamId, ttsText, char, apiConfig, options)
                    : await streamElevenLabsSpeech(ttsText, char, apiConfig, options);
                if (generation !== dateVoiceGenerationRef.current) return null;
                const url = URL.createObjectURL(recording.blob);
                dateStreamUrls.current.add(url);
                return voiceCacheRef.current[cacheKey] = { url, spokenText: stripTtsMarkupForDisplay(ttsText, apiConfig), recording };
            }
            const url = await synthesizeSpeech(ttsText, char, apiConfig, {
                languageBoost: voiceLang || undefined,
                groupId: apiConfig.minimaxGroupId || undefined,
                emotion,
            });
            // 合成期间已经卸载或换了角色：缓存已清空回收，这条不再存进去
            if (voiceCache !== voiceCacheRef.current) {
                revokeOwnedVoiceUrl(url);
                return null;
            }
            return voiceCacheRef.current[cacheKey] = {
                url,
                spokenText: stripTtsMarkupForDisplay(ttsText, apiConfig),
            };
        } catch (err: any) {
            if (err?.name === 'AbortError') return null;
            const errMsg = typeof err?.message === 'string' && err.message.trim() ? err.message.trim() : '语音生成失败';
            console.warn('Date TTS failed:', errMsg);
            addToast(errMsg, 'error');
            return null;
        }
    };

    // GAL mode: auto-play voice only for dialogue lines (quoted text), stop previous on advance
    // Uses cache so replaying the same line doesn't re-fetch
    useEffect(() => {
        if (!voiceEnabled || isNovelMode || !galShownText || isTyping) return;
        // Stop any currently playing audio when text changes (advancing to next line)
        if (dateAudioRef.current) {
            dateAudioRef.current.pause();
            dateAudioRef.current.currentTime = 0;
            setDateVoicePlaying(false);
        }
        setGalVoiceLoading(false);
        // Skip voice during opening phase and for non-dialogue lines
        if (isShowingOpening) return;
        if (!isDialogueLine(galShownText)) return;
        let cancelled = false;
        const dialogueText = speechTextForLine(galShownText);
        if (apiConfig.ttsProvider === 'elevenlabs') {
            void speakDateText(dialogueText, currentLineEmotionRef.current, 'gal');
            return () => { cancelled = true; stopDateStream(); };
        }
        const cacheKey = speechCacheKey(dialogueText, currentLineEmotionRef.current);
        const play = async () => {
            // Check cache first
            let speech: DateSpeechResult | undefined = voiceCacheRef.current[cacheKey];
            if (!speech) {
                setGalVoiceLoading(true);
                speech = await speakDateText(dialogueText, currentLineEmotionRef.current) || undefined;
                if (cancelled) return;
                setGalVoiceLoading(false);
                if (!speech) return;
                voiceCacheRef.current[cacheKey] = speech;
            }
            if (cancelled) return;
            if (!dateAudioRef.current) dateAudioRef.current = new Audio();
            dateAudioRef.current.src = speech.url;
            dateAudioRef.current.onended = () => setDateVoicePlaying(false);
            dateAudioRef.current.play().catch(() => {});
            setDateVoicePlaying(true);
        };
        play();
        return () => { cancelled = true; setGalVoiceLoading(false); if (dateAudioRef.current) { dateAudioRef.current.pause(); } };
    }, [galShownText, voiceEnabled, isNovelMode, preserveAudioTags]);

    // GAL mode: manual play/pause for the current dialogue line
    const handleGalVoiceToggle = async () => {
        if (!galShownText || !isDialogueLine(galShownText)) return;
        if (apiConfig.ttsProvider === 'elevenlabs') {
            if (streamingVoice.state && ['loading', 'playing'].includes(streamingVoice.state.status)) { stopDateStream(); return; }
            stopDateStream();
            const text = speechTextForLine(galShownText);
            await speakDateText(text, currentLineEmotionRef.current, 'gal');
            return;
        }
        // If playing, pause
        if (dateVoicePlaying && dateAudioRef.current) {
            dateAudioRef.current.pause();
            setDateVoicePlaying(false);
            return;
        }
        const dialogueText = speechTextForLine(galShownText);
        const cacheKey = speechCacheKey(dialogueText, currentLineEmotionRef.current);
        let speech: DateSpeechResult | undefined = voiceCacheRef.current[cacheKey];
        if (!speech) {
            setGalVoiceLoading(true);
            speech = await speakDateText(dialogueText, currentLineEmotionRef.current) || undefined;
            setGalVoiceLoading(false);
            if (!speech) { addToast('语音合成失败，请稍后重试', 'error'); return; }
            voiceCacheRef.current[cacheKey] = speech;
        }
        if (!dateAudioRef.current) dateAudioRef.current = new Audio();
        dateAudioRef.current.src = speech.url;
        dateAudioRef.current.onended = () => setDateVoicePlaying(false);
        dateAudioRef.current.play().catch(() => {});
        setDateVoicePlaying(true);
    };

    // Novel/Reading mode: play a specific dialogue line (shares voiceCacheRef with GAL mode)
    // voiceEmotion（[v:xxx]）跟立绘模式保持一致地传给 TTS：这样两种模式合成的音频完全相同，
    // 且命中同一条持久缓存（ttsCache/IndexedDB）——退出见面再进来点旧台词也能从本地缓存秒取，
    // 不必按不同的 key 重新联网合成。
    const handleNovelLinePlay = async (lineKey: string, dialogueText: string, voiceEmotion?: string) => {
        if (apiConfig.ttsProvider === 'elevenlabs') {
            if (streamingVoice.state?.id === lineKey && ['loading', 'playing'].includes(streamingVoice.state.status)) { stopDateStream(); return; }
            stopDateStream();
            await speakDateText(dialogueText, voiceEmotion, lineKey);
            return;
        }
        const cached = voiceCacheRef.current[speechCacheKey(dialogueText, voiceEmotion)];
        if (cached) {
            // Already have URL (from GAL or previous novel play), just play/pause
            if (!dateAudioRef.current) dateAudioRef.current = new Audio();
            if (novelPlayingId === lineKey) {
                dateAudioRef.current.pause();
                setNovelPlayingId(null);
                return;
            }
            dateAudioRef.current.src = cached.url;
            dateAudioRef.current.onended = () => setNovelPlayingId(null);
            dateAudioRef.current.play().catch(() => {});
            setNovelPlayingId(lineKey);
            return;
        }
        setNovelVoiceLoading(prev => new Set(prev).add(lineKey));
        const speech = await speakDateText(dialogueText, voiceEmotion);
        setNovelVoiceLoading(prev => { const n = new Set(prev); n.delete(lineKey); return n; });
        if (!speech) { addToast('语音合成失败，请稍后重试', 'error'); return; }
        if (!dateAudioRef.current) dateAudioRef.current = new Audio();
        dateAudioRef.current.src = speech.url;
        dateAudioRef.current.onended = () => setNovelPlayingId(null);
        dateAudioRef.current.play().catch(() => {});
        setNovelPlayingId(lineKey);
    };

    const resolveCurrentDateVoiceTarget = (): DateVoiceFavoriteTarget | null => {
        if (!galShownText || !isDialogueLine(galShownText)) return null;
        const originalText = extractDialogueText(galShownText);
        for (let messageIndex = messages.length - 1; messageIndex >= 0; messageIndex--) {
            const message = messages[messageIndex];
            if (message.role !== 'assistant') continue;
            const { rest: body } = extractObservation(message.content || '', { lenient: observeEnabled, custom: char.dateObserve?.custom });
            const lines = normalizeDateVoiceLines(body).split('\n');
            for (let lineIndex = lines.length - 1; lineIndex >= 0; lineIndex--) {
                const parsed = extractVoiceEmotionTag(lines[lineIndex]);
                if (isDialogueLine(parsed.rest) && extractDialogueText(parsed.rest) === originalText) {
                    return {
                        sourceKey: `${char.id}:${message.id}-${lineIndex}`,
                        originalText,
                        speechText: speechTextForLine(parsed.rest),
                        sourceTimestamp: message.timestamp,
                        voiceEmotion: parsed.voiceEmotion || currentLineEmotionRef.current,
                    };
                }
            }
        }
        return {
            sourceKey: `${char.id}:live:${makeVoiceFavoriteId('date', originalText)}`,
            originalText,
            speechText: speechTextForLine(galShownText),
            sourceTimestamp: Date.now(),
            voiceEmotion: currentLineEmotionRef.current,
        };
    };

    const openDateVoiceFavorite = async (target: DateVoiceFavoriteTarget | null) => {
        if (!target) return;
        setVoiceFavoriteTarget(target);
        setVoiceFavoriteBusy(false);
        setVoiceFavoriteSaved(!!await getVoiceFavorite('date', target.sourceKey).catch(() => null));
    };

    const startDateVoiceLongPress = (event: React.TouchEvent, target: DateVoiceFavoriteTarget | null) => {
        event.stopPropagation();
        if (!target) return;
        voiceFavoriteLongPressTriggered.current = false;
        if (voiceFavoriteLongPressTimer.current) clearTimeout(voiceFavoriteLongPressTimer.current);
        voiceFavoriteLongPressTimer.current = setTimeout(() => {
            voiceFavoriteLongPressTriggered.current = true;
            void openDateVoiceFavorite(target);
        }, 450);
    };

    const endDateVoiceLongPress = (event: React.SyntheticEvent) => {
        event.stopPropagation();
        if (voiceFavoriteLongPressTimer.current) clearTimeout(voiceFavoriteLongPressTimer.current);
        voiceFavoriteLongPressTimer.current = null;
    };

    const toggleDateVoiceFavorite = async () => {
        const target = voiceFavoriteTarget;
        if (!target || voiceFavoriteBusy) return;
        setVoiceFavoriteBusy(true);
        try {
            if (voiceFavoriteSaved) {
                await removeVoiceFavorite('date', target.sourceKey);
                setVoiceFavoriteSaved(false);
                addToast('已取消收藏语音', 'info');
                return;
            }
            const speechText = target.speechText || target.originalText;
            let speech: DateSpeechResult | undefined = voiceCacheRef.current[speechCacheKey(speechText, target.voiceEmotion)];
            if (!speech) {
                speech = await speakDateText(speechText, target.voiceEmotion) || undefined;
            }
            if (!speech) throw new Error('语音合成失败，请稍后重试');
            const blob = await fetchBlobForShare(speech.url, 'audio/mpeg');
            await saveVoiceFavorite({
                source: 'date',
                sourceKey: target.sourceKey,
                charId: char.id,
                charName: char.name,
                sourceTimestamp: target.sourceTimestamp,
                originalText: target.originalText,
                spokenText: speech.spokenText !== target.originalText ? speech.spokenText : undefined,
                language: voiceLang || undefined,
                blob,
            });
            setVoiceFavoriteSaved(true);
            addToast('已收藏见面语音', 'success');
        } catch (error: any) {
            addToast(error?.message || '收藏失败，请检查存储空间', 'error');
        } finally {
            setVoiceFavoriteBusy(false);
        }
    };

    // Back Handler
    useEffect(() => {
        const unregister = registerBackHandler(() => {
            if (voiceFavoriteTarget) {
                if (!voiceFavoriteBusy) setVoiceFavoriteTarget(null);
                return true;
            }
            if (showSettings) {
                setShowSettings(false);
                return true;
            }
            if (showMenu) {
                setShowMenu(false);
                setShowVoiceLangPicker(false);
                return true;
            }
            onExit();
            return true;
        });
        return unregister;
    }, [voiceFavoriteTarget, voiceFavoriteBusy, showSettings, showMenu, onExit, registerBackHandler]);

    const dateEmotionKeys = [...REQUIRED_EMOTIONS_SET, ...(char.customDateSprites || [])];

    const activeSprites = React.useMemo(() => dateSpritesForSkin(char), [char.activeSkinSetId, char.dateSkinSets, char.sprites]);

    const pickFallbackSprite = (sprites: Record<string, string>) => {
        const key = ['normal', 'default', ...dateEmotionKeys].find(k => sprites[k]);
        const stray = Object.entries(sprites).find(([k, v]) => k !== 'chibi' && v);
        return { key: key || stray?.[0] || '', src: (key && sprites[key]) || stray?.[1] || char.avatar || '' };
    };

    // 拿立绘的「字段值」反查它是哪个情绪键，靠的是跟 sprites 表里的值逐字相等。
    // 所以 currentSprite state 里必须一直是原始字段值（blobref 令牌 / data: / 外链），
    // 解析成 objectURL 只能发生在渲染那一刻（交给 TokenImg），否则这里永远查不到键。
    const inferSpriteKey = (src?: string, skinId?: string): string => {
        if (!src) return '';
        const sprites = dateSpritesForSkin(char, skinId);
        return Object.entries(sprites).find(([, value]) => value === src)?.[0] || '';
    };

    const resolveSpriteByKey = (key?: string, skinId?: string) => {
        const sprites = dateSpritesForSkin(char, skinId);
        if (key && sprites[key]) return { key, src: sprites[key] };
        return pickFallbackSprite(sprites);
    };

    const resolveSpriteFromState = (state: DateState) => {
        const bySavedKey = resolveSpriteByKey(state.currentSpriteKey, state.activeSkinSetId);
        if (state.currentSpriteKey && bySavedKey.src) return bySavedKey;
        const legacyKey = inferSpriteKey(state.currentSprite, state.activeSkinSetId) || inferSpriteKey(state.currentSprite);
        if (legacyKey) return resolveSpriteByKey(legacyKey, state.activeSkinSetId);
        const fallback = resolveSpriteByKey(undefined, state.activeSkinSetId);
        if (!state.currentSprite || state.currentSprite === char.avatar) return fallback;
        return { key: '', src: state.currentSprite };
    };

    const visibleSessionMessages = historyMessages;

    // Initialization
    useEffect(() => {
        if (initialState) {
            // Resume: 新快照只保存 sprite key，不再复制 base64；旧快照的 bg/currentSprite 仍兼容读取一次。
            const restoredSprite = resolveSpriteFromState(initialState);
            setBgImage(char.dateBackground ?? initialState.bgImage ?? '');
            setCurrentSprite(restoredSprite.src);
            setCurrentSpriteKey(restoredSprite.key);
            setCurrentText(initialState.currentText || '');
            setDialogueQueue(Array.isArray(initialState.dialogueQueue) ? initialState.dialogueQueue : []);
            setDialogueBatch(Array.isArray(initialState.dialogueBatch) ? initialState.dialogueBatch : []);
            setIsNovelMode(!!initialState.isNovelMode);
        } else {
            // New Session - pick initial sprite from active skin set or default sprites
            const initialSprite = pickFallbackSprite(activeSprites);
            setCurrentSprite(initialSprite.src);
            setCurrentSpriteKey(initialSprite.key);
            
            // Parse Peek Status as opening — 先剥出观测块（开了 OBSERVE 才有）
            const startText = peekStatus || WAITING_TEXT;
            const { observation: peekObs, rest: peekRest } = extractObservation(startText, { lenient: observeEnabled, custom: char.dateObserve?.custom });
            if (hasObservation(peekObs)) setObservation(peekObs);
            const items = parseDialogue(peekRest, 'normal');
            setDialogueBatch(items);
            setDialogueQueue(items);
            
            if (items.length > 0) {
                // Manually trigger first item processing
                const first = items[0];
                setCurrentText(first.text);
                currentLineEmotionRef.current = first.voiceEmotion;
                // Note: Not setting sprite here because useEffect below will handle emotion->sprite mapping if needed,
                // or we rely on default.
                setDialogueQueue(items.slice(1));
            }
        }
    }, []); // Run once on mount

    // Preserve a resumed scene until the user actually edits its artwork.
    const previousArtwork = useRef({ sprites: activeSprites, avatar: char.avatar });
    useEffect(() => {
        const previous = previousArtwork.current;
        if (previous.sprites === activeSprites && previous.avatar === char.avatar) return;
        previousArtwork.current = { sprites: activeSprites, avatar: char.avatar };
        const next = resolveSpriteByKey(currentSpriteKey);
        setCurrentSprite(next.src);
        setCurrentSpriteKey(next.key);
    }, [activeSprites, char.avatar, currentSpriteKey]);

    useEffect(() => {
        if (char.spriteConfig) setSpriteConfig(char.spriteConfig);
        setBgImage(char.dateBackground ?? initialState?.bgImage ?? '');
    }, [char.spriteConfig, char.dateBackground, initialState?.bgImage]);

    // 输入面板浮在记录上面，末尾留出它的高度，刚发的那句才看得到；有失败说明时面板更高
    const readingBottom = inputVisible && turnFailure ? '18rem'
        : streamingVoice.state && streamingVoice.state.status !== 'done' ? '13rem'
        : inputVisible ? '11rem' : undefined;
    // Deferred message layout changes the scroll height after mounting/switching modes.
    // Follow the end or a visible message, including after those later size changes.
    const { scrollRef: novelScrollRef, contentRef: novelContentRef, onScroll: onReadingScroll } = useDateReadingScroll({
        active: isNovelMode,
        messages: visibleSessionMessages,
        layoutKey: readingBottom,
        onLoadOlder: () => {
            if (!historyLoading && !historyReachedEnd && !historyError) void onLoadMoreHistory?.();
        },
    });

    // --- Logic ---

    const processNextDialogue = (item: DialogueItem, remaining: DialogueItem[]) => {
        setCurrentText(item.text);
        currentLineEmotionRef.current = item.voiceEmotion;
        if (item.emotion && activeSprites) {
            const emotionKey = item.emotion.toLowerCase();
            if (dateEmotionKeys.includes(emotionKey)) {
                const nextSprite = activeSprites[emotionKey];
                if (nextSprite) {
                    setCurrentSprite(nextSprite);
                    setCurrentSpriteKey(emotionKey);
                }
            } else {
                const found = dateEmotionKeys.find(k => emotionKey.includes(k));
                if (found && activeSprites[found]) {
                    setCurrentSprite(activeSprites[found]);
                    setCurrentSpriteKey(found);
                }
            }
        }
        setDialogueQueue(remaining);
    };

    // 立绘引擎（dialogueQueue / currentText / dialogueBatch）默认只在进会话或收到新回复时解析一次。
    // 若用户在阅读模式里编辑 / 重新生成了「最后一条 AI 回复」，messages 会更新、阅读模式即时反映，
    // 但立绘引擎不会自动重解析 —— 于是立绘停在旧文字、旧语音，感觉「没同步」。这里监听最后一条
    // assistant 消息的内容，变了就把当前批次重解析同步过来。首帧跳过（含 initialState 恢复的播放
    // 位置），isTyping 时也跳过（新回复交给 handleSend / handleRerollClick 处理，避免重复解析）。
    const lastAssistantContent = React.useMemo(() => {
        for (let i = messages.length - 1; i >= 0; i--) {
            if (messages[i]?.role === 'assistant') return getSARSurface(messages[i]) || messages[i].content || '';
        }
        return '';
    }, [messages]);
    const dialogueSyncMountRef = useRef(false);
    // 从挂起恢复：记录是挂载后才异步读回来的，读回来的还是挂起时那条就别重播（会把播放位置
    // 拉回批次开头）；不一样说明离开期间回复到了，照常接着播。
    // 回复可能比挂起前那次请求的「落定」先从库里读到，那一刻还在等待态、不播；落定后（resumedTurnSettled）再看一次。
    const restoredAssistantRef = useRef(initialState ? initialState.lastAssistantContent ?? '' : undefined);
    const [resumedTurnSettled, setResumedTurnSettled] = useState(!pendingTurn);
    useEffect(() => {
        if (restoredAssistantRef.current !== undefined) {
            if (!lastAssistantContent || lastAssistantContent === restoredAssistantRef.current) return;
            restoredAssistantRef.current = undefined;
            dialogueSyncMountRef.current = true;
        } else if (!dialogueSyncMountRef.current) { dialogueSyncMountRef.current = true; return; }
        if (isTyping || !lastAssistantContent) return;
        const { observation: obs, rest } = extractObservation(lastAssistantContent, { lenient: observeEnabled, custom: char.dateObserve?.custom });
        if (restoredTurn && hasObservation(obs)) setObservation(obs);
        const items = parseDialogue(rest, 'normal');
        if (items.length === 0) return;
        setDialogueBatch(items);
        processNextDialogue(items[0], items.slice(1));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [lastAssistantContent, resumedTurnSettled]);

    const handleScreenClick = (e: React.MouseEvent) => {
        if (voiceFavoriteLongPressTriggered.current) {
            voiceFavoriteLongPressTriggered.current = false;
            return;
        }
        if ((e.target as HTMLElement).closest('button, input, textarea, .control-panel')) return;
        // 菜单展开时，点击场景任意处先收起菜单，不推进对话
        if (showMenu) {
            setShowMenu(false);
            setShowVoiceLangPicker(false);
            return;
        }
        if (isNovelMode) return;

        // Skip animation
        if (isTextAnimating) {
            dialogueTextRef.current?.finish();
            return;
        }

        // Next item
        if (dialogueQueue.length > 0) {
            processNextDialogue(dialogueQueue[0], dialogueQueue.slice(1));
            return;
        }

        // Loop
        if (dialogueBatch.length > 0) {
            // Replay
            addToast('重播对话', 'info');
            processNextDialogue(dialogueBatch[0], dialogueBatch.slice(1));
            return;
        }
    };

    const submitTurn = async (kind?: 'continue', retrying = false) => {
        if (isTyping) return;
        const inputText = retrying ? '' : input.trim(); // 重试发原来那句，输入框里新写的留着
        // 本地失败输入优先，DB 时间线兜底。这样即使父组件刷新尚未落到这一帧，重试键也不会失效。
        const retryText = pendingRetryText || getPendingReplyText(messages);
        if (kind !== 'continue' && !inputText && !retryText) return;
        const text = kind === 'continue' ? MEETING_CONTINUE_DISPLAY_TEXT : (inputText || retryText);
        if (kind !== 'continue' && inputText) {
            setInput('');
        }
        setTurnFailure(null);
        setShowInputBox(false);
        setIsTyping(true);
        setIsShowingOpening(false); // First user interaction - opening phase is over

        try {
            const aiContent = await onSendMessage(text, kind);
            // 先剥出观测块更新 HUD，再解析剩余正文
            const { observation: obs, rest } = extractObservation(aiContent, { lenient: observeEnabled, custom: char.dateObserve?.custom });
            if (hasObservation(obs)) setObservation(obs);
            const items = parseDialogue(rest, 'normal');
            setDialogueBatch(items);
            setDialogueQueue(items);
            if (items.length > 0) {
                processNextDialogue(items[0], items.slice(1));
            }
            setPendingRetryText('');
        } catch (e: any) {
            // onSendMessage 内部含 API 调用 + 回复后处理, 抛错不一定是网络。用中性文案, 不误导成"连接中断"。
            // 主动停止时原话已经在记录里，编辑原话后「重试」应以最新内容为准。
            const stopped = e instanceof MeetingStoppedError;
            setPendingRetryText(stopped ? '' : text);
            showTurnFailure(e);
            setShowInputBox(true);
        } finally {
            setIsTyping(false);
        }
    };

    const handleSend = () => {
        const hasRetry = !!(pendingRetryText || getPendingReplyText(messages));
        void submitTurn(!input.trim() && !hasRetry ? 'continue' : undefined);
    };

    const handleRerollClick = async () => {
        if (isTyping) return;
        const ok = await requestConfirm({
            title: '重新生成上一条回复？',
            message: '将替换当前最后一条回复并重新生成，本次会重新发起一次 API 请求。',
            confirmText: '重新生成',
            variant: 'warning',
        });
        if (ok) await rerollLast();
    };

    const rerollLast = async () => {
        if (isTyping) return;
        setTurnFailure(null);
        setIsTyping(true);
        try {
            const aiContent = await onReroll();
            const { observation: obs, rest } = extractObservation(aiContent, { lenient: observeEnabled, custom: char.dateObserve?.custom });
            if (hasObservation(obs)) setObservation(obs);
            const items = parseDialogue(rest, 'normal');
            setDialogueBatch(items);
            setDialogueQueue(items);
            if (items.length > 0) processNextDialogue(items[0], items.slice(1));
        } catch(e: any) {
            showTurnFailure(e, true);
        } finally {
            setIsTyping(false);
        }
    };

    // 挂起：父组件卸载时从 snapshotRef 取走这一份，回来时作为 initialState 交回。
    if (snapshotRef) snapshotRef.current = {
        dialogueQueue, dialogueBatch, currentText, currentSpriteKey,
        activeSkinSetId: char.activeSkinSetId, isNovelMode, timestamp: Date.now(), peekStatus,
        ...(observation ? { observation } : {}),
        lastAssistantContent, showingOpening: isShowingOpening, draftInput: input,
    };

    // 挂起前发出去的那次回复还在路上：等它落定再放开输入（父组件会刷新记录，新回复由上面的同步接着播）。
    // 画面开着时才接上的（失败之后回复又到了）走同一条路：先撤掉失败原因，以眼前这条为准，读到不一样的才播。
    const mountedTurnRef = useRef(pendingTurn);
    useEffect(() => {
        if (!pendingTurn) return;
        if (pendingTurn !== mountedTurnRef.current) {
            restoredAssistantRef.current = lastAssistantContent;
            setTurnFailure(null);
            setIsTyping(true);
            setResumedTurnSettled(false);
        }
        let alive = true;
        pendingTurn.finally(() => {
            if (!alive) return;
            setIsTyping(false);
            setResumedTurnSettled(true);
        }).catch(error => { if (alive) showTurnFailure(error, restoredTurn === 'reroll'); });
        return () => { alive = false; };
    }, [pendingTurn]);

    // Message Touch Logic (Robust version for scrollable lists)
    const handleMsgTouchStart = (e: React.TouchEvent | React.MouseEvent, msg: Message) => {
        if (!isNovelMode) return;
        // If already in batch select mode, don't start a new long press timer
        if (isBatchSelectMode) return;
        if ('touches' in e) {
            touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        } else {
            touchStartRef.current = { x: e.clientX, y: e.clientY };
        }

        longPressTimer.current = setTimeout(() => {
                setSelectedMessage(msg);
            setModalType('options');
        }, 600);
    };

    const handleMsgTouchMove = (e: React.TouchEvent | React.MouseEvent) => {
        if (!longPressTimer.current || !touchStartRef.current) return;
        
        let clientX, clientY;
        if ('touches' in e) {
            clientX = e.touches[0].clientX;
            clientY = e.touches[0].clientY;
        } else {
            clientX = e.clientX;
            clientY = e.clientY;
        }

        const dx = Math.abs(clientX - touchStartRef.current.x);
        const dy = Math.abs(clientY - touchStartRef.current.y);

        // If moved more than 10px, assume scrolling and cancel long press
        if (dx > 10 || dy > 10) {
            if (longPressTimer.current) clearTimeout(longPressTimer.current);
            longPressTimer.current = null;
        }
    };

    const handleMsgTouchEnd = () => {
        if (longPressTimer.current) clearTimeout(longPressTimer.current);
        longPressTimer.current = null;
    };

    const toggleSelectedMsg = (id: number) => {
        setSelectedMsgIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const exitBatchMode = () => {
        setIsBatchSelectMode(false);
        setSelectedMsgIds(new Set());
    };

    const handleBatchDelete = async () => {
        if (selectedMsgIds.size === 0) return;
        const ok = await requestConfirm({
            title: `删除选中的 ${selectedMsgIds.size} 条记录？`,
            message: '删除后无法恢复。',
            confirmText: '确认删除',
            variant: 'danger',
        });
        if (!ok) return;
        await onDeleteMessages(Array.from(selectedMsgIds));
        exitBatchMode();
    };

    // Determine if we can reroll (last message is assistant)
    const canReroll = messages.length > 0 && messages[messages.length - 1].role === 'assistant';
    /** 输入框空着、上一句还没得到回复：发送键显示为「重试」 */
    const canRetry = !input.trim() && !isTyping && !!(pendingRetryText || getPendingReplyText(messages));
    const showInputGuide = !inputGuideSeen && !inputVisible && !showMenu && !showSettings && !offerChoices && !isTyping;

    // 立绘表一张都没有时，pickFallbackSprite 回落到头像且不带情绪键
    // 立绘加载失败时走同一条回落；换表情或重新进入见面会重新加载
    const spriteIsAvatarFallback = !!currentSprite && !currentSpriteKey && currentSprite === char.avatar;
    const avatarOnly = char.dateAvatarOnly === true;
    const showAvatar = avatarOnly || ((spriteIsAvatarFallback || spriteFailed) && !bgImage);

    return (
        <div className={`h-full w-full relative bg-black overflow-hidden font-sans select-none ${decoratedReading ? 'meeting-reading' : ''}`} data-reading-preset={readingStyle.id} data-statusbar-tone={(isNovelMode && lightReading) || showSettings ? undefined : 'light'} onPointerDownCapture={() => { if (voiceEnabled && apiConfig.ttsProvider === 'elevenlabs') streamingVoice.prime(); }} onClick={handleScreenClick}><style>{readingCss}</style>
            <div className="sully-side-inset absolute inset-x-0 bottom-28 z-[105] pointer-events-auto">
                <StreamingVoiceBar state={streamingVoice.state} onStop={stopDateStream} />
            </div>
            
            {/* Background Layer */}
            <div 
                className={`absolute inset-0 bg-cover bg-center transition-opacity duration-300 motion-reduce:transition-none ${isNovelMode ? 'opacity-30' : 'opacity-80'}`}
                style={{ backgroundImage: bgImageUrl ? `url(${JSON.stringify(bgImageUrl)})` : 'none' }}
            ></div>

            {/* 菜单 / 输入上下叠在最右列，不压住阅读模式批量操作栏。 */}
            <div className="absolute top-0 right-0 p-4 pt-12 pr-[max(1rem,var(--safe-right,0px))] z-[100] flex flex-col items-end gap-2 pointer-events-auto short:max-h-full short:flex-row-reverse short:items-start short:pb-[max(0.5rem,var(--safe-bottom,0px))]">
                <div className="flex items-start gap-3">
                    <div className="flex flex-col gap-2">
                        <button aria-label={showMenu ? '收起见面菜单' : '打开见面菜单'} onClick={(e) => { e.stopPropagation(); setShowMenu(prev => !prev); setShowVoiceLangPicker(false); }} className={`w-10 h-10 rounded-full flex items-center justify-center border transition-all shadow-lg active:scale-95 ${showMenu ? 'bg-white text-black border-white' : 'bg-black/30 backdrop-blur-md border-white/20 text-white hover:bg-white/20'}`}>
                            {showMenu ? (
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
                            ) : (
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M6.75 12a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0ZM12.75 12a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0ZM18.75 12a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0Z" /></svg>
                            )}
                        </button>
                        <div className="relative">
                        {showInputGuide && <span id={inputGuideId} role="status" className="date-input-hint">点击此处展开输入框</span>}
                        <button
                            disabled={isTyping}
                            onClick={(e) => { e.stopPropagation(); if (inputVisible) { setShowInputBox(false); setChoicesOpen(false); } else setShowInputBox(true); setShowMenu(false); setShowVoiceLangPicker(false); }}
                            className={`w-10 h-10 rounded-full flex items-center justify-center border transition-all shadow-lg active:scale-95 ${showInputGuide ? 'date-input-discovery' : ''} ${inputVisible ? 'bg-primary-fill border-primary-fill text-on-primary' : 'bg-black/30 backdrop-blur-md border-white/20 text-white hover:bg-white/20'}`}
                            aria-describedby={showInputGuide ? inputGuideId : undefined}
                            title={inputVisible ? '收起输入框' : '展示输入框'}
                            aria-label={inputVisible ? '收起输入框' : '展示输入框'}
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M7.5 8.25h9m-9 3H12m-9.75 1.51c0 1.6 1.123 2.994 2.707 3.227 1.129.166 2.27.293 3.423.379.35.026.67.21.865.501L12 21l2.755-4.133a1.14 1.14 0 0 1 .865-.501 48.172 48.172 0 0 0 3.423-.379c1.584-.233 2.707-1.626 2.707-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0 0 12 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018Z" /></svg>
                        </button>
                        </div>
                    </div>
                </div>

                {showMenu && (
                    <div className="flex flex-col items-end gap-1.5 animate-fade-in short:self-stretch short:overflow-y-auto short:overscroll-contain no-scrollbar short:[&>*]:shrink-0" onClick={(e) => e.stopPropagation()}>
                        {!isTyping && canReroll && (
                            <button onClick={() => { setShowMenu(false); setShowVoiceLangPicker(false); handleRerollClick(); }} className="h-9 px-3.5 rounded-full flex items-center gap-2 text-xs font-bold border shadow-lg active:scale-95 transition-all bg-black/40 backdrop-blur-md border-white/15 text-white hover:bg-white/20">
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" /></svg>
                                重新生成
                            </button>
                        )}

                        {/* 语音：未开启时点击直接开启并展开语种；开启时点击展开/收起语种选择（含关闭项） */}
                        <button onClick={() => {
                                if (voiceEnabled) {
                                    setShowVoiceLangPicker(prev => !prev);
                                } else {
                                    updateCharacter(char.id, { dateVoiceEnabled: true });
                                    addToast('语音已开启', 'info');
                                    setShowVoiceLangPicker(true);
                                }
                            }}
                            className={`h-9 px-3.5 rounded-full flex items-center gap-2 text-xs font-bold border shadow-lg active:scale-95 transition-all backdrop-blur-md ${voiceEnabled ? 'bg-white/20 border-white/30 text-white' : 'bg-black/40 border-white/15 text-white/60 hover:bg-white/20'}`}>
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4">
                                {voiceEnabled
                                    ? <path strokeLinecap="round" strokeLinejoin="round" d="M19.114 5.636a9 9 0 0 1 0 12.728M16.463 8.288a5.25 5.25 0 0 1 0 7.424M6.75 8.25l4.72-4.72a.75.75 0 0 1 1.28.53v15.88a.75.75 0 0 1-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.009 9.009 0 0 1 2.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75Z" />
                                    : <path strokeLinecap="round" strokeLinejoin="round" d="M17.25 9.75 19.5 12m0 0 2.25 2.25M19.5 12l2.25-2.25M19.5 12l-2.25 2.25m-10.5-6 4.72-4.72a.75.75 0 0 1 1.28.53v15.88a.75.75 0 0 1-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.009 9.009 0 0 1 2.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75Z" />}
                            </svg>
                            语音{voiceEnabled ? (voiceLang ? ` · ${voiceLanguageLabel(voiceLang)}` : ' · 开') : ' · 关'}
                        </button>
                        {voiceEnabled && showVoiceLangPicker && (
                            <div className="flex flex-wrap justify-end gap-2 max-w-[240px] short:pr-1 animate-fade-in">
                                <p className="w-full rounded-xl bg-black/50 px-3 py-2 text-xs leading-relaxed text-white/90">语种用于新回复；旧台词没有对应译文时朗读原文。已生成的语音可直接重播。</p>
                                {VOICE_LANGUAGE_OPTIONS.map(opt => (
                                    <button key={opt.value} onClick={() => { updateCharacter(char.id, { dateVoiceLang: opt.value }); trackEvent('设置见面语音语种', { 语种: voiceLanguageAnalyticsValue(opt.value) }); setShowVoiceLangPicker(false); }}
                                        className={`relative before:absolute before:content-[''] h-7 px-2.5 rounded-full text-xs font-bold transition-all active:scale-95 whitespace-nowrap ${voiceLang === opt.value ? 'before:-inset-1 bg-white/30 text-white shadow-md' : 'before:-inset-[5px] bg-black/50 backdrop-blur-md text-white/90 border border-white/10'}`}>
                                        {opt.label}
                                    </button>
                                ))}
                                <button onClick={() => { updateCharacter(char.id, { dateVoiceEnabled: false }); setShowVoiceLangPicker(false); addToast('语音已关闭', 'info'); }}
                                    className="relative before:absolute before:-inset-[5px] before:content-[''] h-7 px-2.5 rounded-full text-xs font-bold transition-all active:scale-95 whitespace-nowrap bg-red-500/50 text-white border border-red-300/40 shadow-md">
                                    关闭语音
                                </button>
                            </div>
                        )}

                        <button onClick={() => { setIsNovelMode(!isNovelMode); exitBatchMode(); setShowMenu(false); setShowVoiceLangPicker(false); }} className="h-9 px-3.5 rounded-full flex items-center gap-2 text-xs font-bold border shadow-lg active:scale-95 transition-all bg-black/40 backdrop-blur-md border-white/15 text-white hover:bg-white/20">
                            {isNovelMode ? (
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H3.75A1.5 1.5 0 0 0 2.25 6v12a1.5 1.5 0 0 0 1.5 1.5Zm10.5-11.25h.008v.008h-.008V8.25Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z" /></svg>
                            ) : (
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25" /></svg>
                            )}
                            {isNovelMode ? '立绘模式' : '阅读模式'}
                        </button>

                        {isNovelMode && lightReading && !isBatchSelectMode && (
                            <button onClick={() => { setIsBatchSelectMode(true); setShowMenu(false); setShowVoiceLangPicker(false); }} className="h-9 px-3.5 rounded-full flex items-center gap-2 text-xs font-bold border shadow-lg active:scale-95 transition-all bg-black/40 backdrop-blur-md border-white/15 text-white hover:bg-white/20">
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" /></svg>
                                多选删除
                            </button>
                        )}

                        {/* 观测协议 OBSERVE 开关：开启后回复带「时间/地点/状态/细节」全息 HUD */}
                        <button onClick={() => {
                                const next = !observeEnabled;
                                updateCharacter(char.id, { dateObserve: { ...char.dateObserve, enabled: next } });
                                addToast(next ? '观测已开启 · 下条回复生效' : '观测已关闭', 'info');
                                setShowMenu(false); setShowVoiceLangPicker(false);
                            }}
                            className={`h-9 px-3.5 rounded-full flex items-center gap-2 text-xs font-bold border shadow-lg active:scale-95 transition-all backdrop-blur-md ${observeEnabled ? 'bg-cyan-400/20 border-cyan-300/40 text-cyan-50' : 'bg-black/40 border-white/15 text-white/60 hover:bg-white/20'}`}>
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z" /><path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" /></svg>
                            观测{observeEnabled ? ' · 开' : ' · 关'}
                        </button>

                        <button onClick={() => { setShowSettings(true); setShowMenu(false); setShowVoiceLangPicker(false); }} className="h-9 px-3.5 rounded-full flex items-center gap-2 text-xs font-bold border shadow-lg active:scale-95 transition-all bg-black/40 backdrop-blur-md border-white/15 text-white hover:bg-white/20">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.24-.438.613-.431.992a6.759 6.759 0 0 1 0 2.555c-.007.378.138.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.212 1.281c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 0 1 0-2.555c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281Z" /><path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" /></svg>
                            布置场景
                        </button>

                        <button onClick={() => { setShowMenu(false); setShowVoiceLangPicker(false); onExit(); }} className="h-9 px-3.5 rounded-full flex items-center gap-2 text-xs font-bold border shadow-lg active:scale-95 transition-all bg-red-500/70 backdrop-blur-md border-white/20 text-white hover:bg-red-600">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0 0 13.5 3h-6a2.25 2.25 0 0 0-2.25 2.25v13.5A2.25 2.25 0 0 0 7.5 21h6a2.25 2.25 0 0 0 2.25-2.25V15M12 9l-3 3m0 0 3 3m-3-3h12.75" /></svg>
                            离开
                        </button>
                    </div>
                )}
            </div>

            {/* 观测协议 OBSERVE — 立绘模式悬浮 HUD（左上角，独立查看可放大） */}
            {observeEnabled && !isNovelMode && hasObservation(observation) && (
                <div className="absolute top-0 left-0 p-4 pt-12 pl-[max(1rem,var(--safe-left,0px))] z-[90] pointer-events-none short-kb:hidden">
                    <div className="pointer-events-auto">
                        <ObserveHUD observation={observation!} variant="hud" charName={char.name} config={char.dateObserve} />
                    </div>
                </div>
            )}

            {/* Novel Mode View */}
            {isNovelMode && (
                <div ref={novelScrollRef} onScroll={onReadingScroll} style={{ overflowAnchor: 'none', paddingBottom: readingBottom }} className={`meeting-reading-page absolute inset-0 z-20 overflow-y-auto no-scrollbar pt-24 pb-32 pl-[max(2rem,var(--safe-left,0px))] pr-[max(2rem,var(--safe-right,0px))] mask-image-gradient overscroll-contain ${lightReading ? 'bg-[#faf8f5]' : 'bg-black/90 backdrop-blur-sm'}`} onClick={(e) => { e.stopPropagation(); if (showMenu) { setShowMenu(false); setShowVoiceLangPicker(false); return; } setShowInputBox(true); }}>
                    <div ref={novelContentRef} className="min-h-full flex flex-col justify-end">
                        {voiceEnabled && apiConfig.ttsProvider === 'elevenlabs' && <button className="self-center mb-4 rounded-full border border-emerald-300/40 bg-white/90 px-4 py-2 text-xs text-emerald-800" onClick={event => {
                            event.stopPropagation(); stopDateStream();
                            const chosen = messages.filter(message => message.role === 'assistant' && (!isBatchSelectMode || selectedMsgIds.has(message.id)));
                            const source = isBatchSelectMode ? chosen : chosen.slice(-1);
                            const script = source.map(message => extractObservation(message.content || '', { lenient: observeEnabled, custom: char.dateObserve?.custom }).rest)
                                .map(body => buildDateReadingScript(body, voiceLang, preserveAudioTags)).join('\n\n');
                            if (script.trim()) void speakDateText(script, undefined, 'reading');
                            else addToast('请先选择有正文的角色消息', 'info');
                        }}>{isBatchSelectMode ? '连续朗读所选内容' : '朗读最新一段'}</button>}
                        <div className="max-w-2xl mx-auto animate-fade-in space-y-6">
                            {isBatchSelectMode && (
                                <div className="meeting-batch-toolbar sticky top-0 z-20 flex flex-col items-center gap-2 bg-white/90 border border-stone-200 rounded-xl px-3 py-2 text-xs text-stone-700">
                                    <span>已选 {selectedMsgIds.size} 条</span>
                                    <div className="flex justify-center gap-3">
                                        <button
                                            onClick={(e) => { e.stopPropagation(); exitBatchMode(); }}
                                            className="min-h-[44px] min-w-[64px] px-4 py-2 rounded-full bg-stone-200 text-stone-600"
                                        >完成</button>
                                        <button
                                            onClick={(e) => { e.stopPropagation(); handleBatchDelete(); }}
                                            disabled={selectedMsgIds.size === 0}
                                            className="min-h-[44px] min-w-[64px] px-4 py-2 rounded-full bg-red-500 text-white disabled:opacity-40"
                                        >删除</button>
                                    </div>
                                </div>
                            )}
                            {visibleSessionMessages.length === 0 && peekStatus && (() => {
                                const { observation: peekObs, rest: peekBody } = extractObservation(peekStatus, { lenient: observeEnabled, custom: char.dateObserve?.custom });
                                return (
                                    <>
                                        {observeEnabled && hasObservation(peekObs) && (
                                            <div className="max-w-md mx-auto mb-6"><ReadingObservation reading={decoratedReading} lightSurface={!!lightReading} observation={peekObs} variant="card" charName={char.name} config={char.dateObserve} /></div>
                                        )}
                                        <div className={`meeting-prose italic text-center text-sm mb-8 px-4 ${lightReading ? 'text-stone-400' : 'text-slate-200/50'}`}>
                                            {cleanTextForDisplay(peekBody).split('\n').map((line, idx) => line.trim() && <p key={idx} className="whitespace-pre-wrap leading-relaxed tracking-wide my-2">{line}</p>)}
                                        </div>
                                    </>
                                );
                            })()}
                            {(!historyReachedEnd || historyError) && (
                                <div className="flex flex-col items-center gap-2">
                                    {historyError && <p role="alert" className="text-xs text-rose-400">{historyError}</p>}
                                    <button disabled={historyLoading} onClick={e => { e.stopPropagation(); void onLoadMoreHistory?.(); }}
                                        className={`px-4 py-2 rounded-full text-xs font-bold border disabled:opacity-50 ${lightReading ? 'bg-stone-100 text-stone-500 border-stone-200' : 'bg-white/10 text-white/60 border-white/10'}`}>
                                        {historyLoading ? '正在读取…' : historyError ? '重试读取记录' : '加载更早见面记录'}
                                    </button>
                                </div>
                            )}
                            {readingMessages.map(({ msg, userText, msgObs, readingLines }) => (
                                <div
                                    key={msg.id}
                                    data-date-message-id={msg.id}
                                    style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 240px' }}
                                    className={`group relative rounded-xl transition-colors -mx-4 px-4 py-2 ${isBatchSelectMode ? 'pl-10' : ''} ${lightReading ? 'active:bg-stone-100' : 'active:bg-white/5'}`}
                                    onClick={(e) => {
                                        if (!isBatchSelectMode) return;
                                        e.stopPropagation();
                                        toggleSelectedMsg(msg.id);
                                    }}
                                    onTouchStart={(e) => handleMsgTouchStart(e, msg)}
                                    onTouchEnd={handleMsgTouchEnd}
                                    onTouchMove={handleMsgTouchMove}
                                    onMouseDown={(e) => handleMsgTouchStart(e, msg)}
                                    onMouseUp={handleMsgTouchEnd}
                                    onMouseMove={handleMsgTouchMove}
                                    onMouseLeave={handleMsgTouchEnd}
                                    onContextMenu={(e) => { e.preventDefault(); if (!isBatchSelectMode) { setSelectedMessage(msg); setModalType('options'); } }}
                                >
                                    {isBatchSelectMode && (
                                        <div className={`absolute left-0 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full border-2 flex items-center justify-center ${selectedMsgIds.has(msg.id) ? 'bg-primary-fill border-primary-fill' : 'bg-white border-stone-300'}`}>
                                            {selectedMsgIds.has(msg.id) && <span className="text-on-primary text-[10px]">✓</span>}
                                        </div>
                                    )}
                                    {msg.role === 'user' ? (() => {
                                        return (
                                        <div className="flex min-w-0 items-start justify-end gap-3">
                                            <p
                                                className={`meeting-prose min-w-0 flex-1 whitespace-pre-wrap font-serif text-[16px] text-right leading-loose tracking-wide italic pr-4 ${lightReading ? 'text-stone-400 border-r-2 border-stone-300/50' : 'text-slate-400 border-r-2 border-slate-600/50'}`}
                                            >{userText} <span className="meeting-user-label text-[10px] uppercase font-sans not-italic ml-2 opacity-50">{userProfile.name}</span></p>
                                            {!decoratedReading && char.dateReadingShowAvatars && (
                                                <ReadingAvatar
                                                    src={userProfile.perCharAvatars?.[char.id] || userProfile.avatar}
                                                    name={userProfile.name}
                                                    light={!!lightReading}
                                                />
                                            )}
                                        </div>
                                        ); })() : (() => {
                                        // 观测协议：从这条回复里剥出观测块，正文上方渲染独立卡片，正文本身不显示块文本
                                        return (
                                        <div className="flex min-w-0 items-start gap-3">
                                            {!decoratedReading && char.dateReadingShowAvatars && (
                                                <ReadingAvatar src={char.avatar} name={char.name} light={!!lightReading} />
                                            )}
                                            <div className="min-w-0 flex-1">
                                                {observeEnabled && hasObservation(msgObs) && (
                                                    <ReadingObservation reading={decoratedReading} lightSurface={!!lightReading} observation={msgObs} variant="card" charName={char.name} config={char.dateObserve} />
                                                )}
                                                {readingLines.map(({ cleanLine, lineIsDialogue, joinsNarration, lineKey, parsedVoiceLine, dialogueText, voiceTarget }, idx) => {
                                                if (!cleanLine) return null;
                                                const isOpeningMsg = msg.metadata?.isOpening === true;
                                                return (
                                                    <div
                                                        key={idx}
                                                        className={`flex items-start gap-1 ${joinsNarration ? 'mb-1' : 'mb-4'} last:mb-0`}
                                                        onClick={(e) => {
                                                            if (!voiceFavoriteLongPressTriggered.current) return;
                                                            e.stopPropagation();
                                                            voiceFavoriteLongPressTriggered.current = false;
                                                        }}
                                                        onTouchStart={voiceEnabled && lineIsDialogue && !isOpeningMsg ? (e) => startDateVoiceLongPress(e, voiceTarget) : undefined}
                                                        onTouchMove={voiceEnabled && lineIsDialogue && !isOpeningMsg ? endDateVoiceLongPress : undefined}
                                                        onTouchEnd={voiceEnabled && lineIsDialogue && !isOpeningMsg ? endDateVoiceLongPress : undefined}
                                                        onMouseDown={voiceEnabled && lineIsDialogue && !isOpeningMsg ? (e) => e.stopPropagation() : undefined}
                                                        onContextMenu={voiceEnabled && lineIsDialogue && !isOpeningMsg ? (e) => { e.preventDefault(); e.stopPropagation(); void openDateVoiceFavorite(voiceTarget); } : undefined}
                                                    >
                                                        <p
                                                            className={`meeting-prose flex-1 whitespace-pre-wrap font-serif text-[18px] text-justify leading-loose tracking-wide pl-4 ${lightReading ? 'text-stone-700 border-l-2 border-stone-200' : 'text-slate-200 drop-shadow-md border-l-2 border-white/10'}`}
                                                        >{cleanLine}</p>
                                                        {/* Voice button: only for dialogue lines, not opening */}
                                                        {voiceEnabled && lineIsDialogue && !isOpeningMsg && (
                                                            <button
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    if (voiceFavoriteLongPressTriggered.current) { voiceFavoriteLongPressTriggered.current = false; return; }
                                                                    handleNovelLinePlay(lineKey, dialogueText, parsedVoiceLine.voiceEmotion);
                                                                }}
                                                                onTouchStart={(e) => startDateVoiceLongPress(e, voiceTarget)}
                                                                onTouchMove={endDateVoiceLongPress}
                                                                onTouchEnd={endDateVoiceLongPress}
                                                                onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); void openDateVoiceFavorite(voiceTarget); }}
                                                                title="播放；长按可收藏"
                                                                className={`relative before:absolute before:-inset-1.5 before:content-[''] shrink-0 mt-2 w-7 h-7 rounded-full flex items-center justify-center transition-all active:scale-90 select-none ${
                                                                    novelPlayingId === lineKey
                                                                        ? (lightReading ? 'bg-emerald-100 text-emerald-600' : 'bg-emerald-500/20 text-emerald-300')
                                                                        : (lightReading ? 'bg-stone-100 text-stone-400 hover:bg-stone-200' : 'bg-white/5 text-white/40 hover:bg-white/10')
                                                                }`}
                                                            >
                                                                {novelVoiceLoading.has(lineKey) ? (
                                                                    <svg className="animate-spin h-3 w-3" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path></svg>
                                                                ) : novelPlayingId === lineKey ? (
                                                                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3"><path d="M5.75 3a.75.75 0 0 0-.75.75v12.5c0 .414.336.75.75.75h1.5a.75.75 0 0 0 .75-.75V3.75A.75.75 0 0 0 7.25 3h-1.5ZM12.75 3a.75.75 0 0 0-.75.75v12.5c0 .414.336.75.75.75h1.5a.75.75 0 0 0 .75-.75V3.75a.75.75 0 0 0-.75-.75h-1.5Z" /></svg>
                                                                ) : (
                                                                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3"><path d="M6.3 2.84A1.5 1.5 0 0 0 4 4.11v11.78a1.5 1.5 0 0 0 2.3 1.27l9.344-5.891a1.5 1.5 0 0 0 0-2.538L6.3 2.841Z" /></svg>
                                                                )}
                                                            </button>
                                                        )}
                                                    </div>
                                                );
                                                })}
                                            </div>
                                        </div>
                                        ); })()}
                                    {getSARSurface(msg) && (
                                        <div className="sar-date-speech-control" style={{ color: lightReading ? '#57534e' : '#cbd5e1' }}>
                                            <SARSpeechSwitch truth={sarTruthMessageIds.has(msg.id)} moduleTitle={msg.metadata?.sarModuleSurface?.moduleTitle}
                                                onToggle={() => setSarTruthMessageIds(previous => {
                                                    const next = new Set(previous);
                                                    if (next.has(msg.id)) next.delete(msg.id); else next.add(msg.id);
                                                    return next;
                                                })} />
                                        </div>
                                    )}
                                </div>
                            ))}
                            {choicesReady && !offerChoices && !inputVisible && !isBatchSelectMode && (
                                <button type="button" className={`min-h-11 px-4 rounded-full border text-sm ${lightReading ? 'border-stone-300 text-stone-700' : 'border-white/30 text-white'}`}
                                    onClick={event => { event.stopPropagation(); setChoicesOpen(true); }}>查看行动建议</button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Visual Mode View */}
            {!isNovelMode && (
                <>
                    <div className="absolute inset-x-0 bottom-0 h-[90%] flex items-end justify-center pointer-events-none z-10 overflow-hidden">
                        {/* 没有立绘时回落到的是方形头像，按立绘铺满半屏会变成一张巨大的头像图；改成对话框上方的圆形头像 */}
                        {showAvatar && char.avatar && (
                            <TokenImg value={char.avatar} hideOnError alt="" className="mb-64 w-36 h-36 short:mb-48 short:h-[calc(100%-13rem)] short:max-h-36 short:w-auto short:aspect-square short-kb:hidden rounded-full object-cover ring-4 ring-white/20 shadow-[0_10px_30px_rgba(0,0,0,0.5)]"
                                style={{ transform: `translate(${spriteConfig.x}%, ${spriteConfig.y}%) scale(${spriteConfig.scale})` }} />
                        )}
                        {!avatarOnly && !spriteIsAvatarFallback && currentSprite && <TokenImg value={currentSprite} hideOnError onError={() => setSpriteFailed(true)} alt="" className="max-h-full max-w-full object-contain drop-shadow-[0_10px_20px_rgba(0,0,0,0.5)] transition-all duration-300 origin-bottom" style={{ filter: showInputBox ? 'brightness(1)' : (isTextAnimating ? 'brightness(1.05)' : 'brightness(1)'), transform: `translate(${spriteConfig.x}%, ${spriteConfig.y}%) scale(${isTextAnimating ? spriteConfig.scale * 1.02 : spriteConfig.scale})` }} />}
                    </div>
                    {!isTyping && (
                        <div className="absolute inset-x-0 bottom-8 z-30 flex justify-center">
                            <div
                                className="date-dialogue-surface p-6 min-h-[140px] animate-slide-up hover:bg-black/70 cursor-pointer"
                                onTouchStart={voiceEnabled && !isTextAnimating && !isShowingOpening && isDialogueLine(galShownText) ? (e) => startDateVoiceLongPress(e, resolveCurrentDateVoiceTarget()) : undefined}
                                onTouchMove={voiceEnabled && !isTextAnimating && !isShowingOpening && isDialogueLine(galShownText) ? endDateVoiceLongPress : undefined}
                                onTouchEnd={voiceEnabled && !isTextAnimating && !isShowingOpening && isDialogueLine(galShownText) ? endDateVoiceLongPress : undefined}
                                onContextMenu={voiceEnabled && !isTextAnimating && !isShowingOpening && isDialogueLine(galShownText) ? (e) => { e.preventDefault(); e.stopPropagation(); void openDateVoiceFavorite(resolveCurrentDateVoiceTarget()); } : undefined}
                            >
                                <div className="absolute -top-3 left-6 flex items-center gap-2">
                                    <div className="bg-white/90 text-black px-4 py-1 rounded-sm text-xs font-bold tracking-widest uppercase shadow-[0_4px_10px_rgba(0,0,0,0.3)] transform -skew-x-12">{char.name}</div>
                                    {/* Voice play button next to name */}
                                    {voiceEnabled && !isTextAnimating && !isShowingOpening && isDialogueLine(galShownText) && (
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                if (voiceFavoriteLongPressTriggered.current) { voiceFavoriteLongPressTriggered.current = false; return; }
                                                handleGalVoiceToggle();
                                            }}
                                            onTouchStart={(e) => startDateVoiceLongPress(e, resolveCurrentDateVoiceTarget())}
                                            onTouchMove={endDateVoiceLongPress}
                                            onTouchEnd={endDateVoiceLongPress}
                                            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); void openDateVoiceFavorite(resolveCurrentDateVoiceTarget()); }}
                                            title="播放；长按可收藏"
                                            className={`relative before:absolute before:-inset-2 before:content-[''] w-6 h-6 rounded-full flex items-center justify-center transition-all active:scale-90 ${dateVoicePlaying ? 'bg-white/30 text-white/90' : 'bg-white/10 text-white/40 hover:bg-white/20'}`}
                                        >
                                            {galVoiceLoading ? (
                                                <svg className="animate-spin h-3 w-3" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path></svg>
                                            ) : dateVoicePlaying ? (
                                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3"><path d="M5.75 3a.75.75 0 0 0-.75.75v12.5c0 .414.336.75.75.75h1.5a.75.75 0 0 0 .75-.75V3.75A.75.75 0 0 0 7.25 3h-1.5ZM12.75 3a.75.75 0 0 0-.75.75v12.5c0 .414.336.75.75.75h1.5a.75.75 0 0 0 .75-.75V3.75a.75.75 0 0 0-.75-.75h-1.5Z" /></svg>
                                            ) : (
                                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3"><path d="M6.3 2.84A1.5 1.5 0 0 0 4 4.11v11.78a1.5 1.5 0 0 0 2.3 1.27l9.344-5.891a1.5 1.5 0 0 0 0-2.538L6.3 2.841Z" /></svg>
                                            )}
                                        </button>
                                    )}
                                </div>
                                {currentSarPair && (
                                    <div className="sar-date-gal-speech-control">
                                        <SARSpeechSwitch truth={sarVisualTruth} moduleTitle={currentSarPair.moduleTitle}
                                            onToggle={() => setSarVisualTruth(value => !value)} />
                                    </div>
                                )}
                                <DateDialogueText ref={dialogueTextRef} text={displayTextForLine(currentText)} overrideText={galShownText === currentText ? undefined : displayTextForLine(galShownText)} onAnimatingChange={setIsTextAnimating} />
                                {!isTextAnimating && dialogueQueue.length > 0 && <div className="absolute bottom-3 right-4 animate-bounce opacity-70"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5 text-white"><path fillRule="evenodd" d="M12.53 16.28a.75.75 0 0 1-1.06 0l-7.5-7.5a.75.75 0 0 1 1.06-1.06L12 14.69l6.97-6.97a.75.75 0 1 1 1.06 1.06l-7.5 7.5Z" clipRule="evenodd" /></svg></div>}
                                {!isTextAnimating && dialogueQueue.length === 0 && dialogueBatch.length > 0 && <div className="absolute bottom-3 right-4 opacity-80 text-xs text-white flex items-center gap-1 animate-pulse"><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-3 h-3"><path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" /></svg>重播</div>}
                            </div>
                        </div>
                    )}
                </>
            )}

            {offerChoices && !showSettings && !showMenu && <DateActionOverlay choices={actionChoices} light={lightReading} onSelect={chooseAction} onClose={() => setChoicesOpen(false)} />}

            {/* Input Layer */}
            <div className={`absolute flex justify-center ${expandedInput && inputVisible ? 'inset-0 z-[120] items-center bg-black/40 pointer-events-auto' : 'inset-x-0 bottom-0 z-40 pointer-events-none'} transition-opacity duration-150 ${isTyping || inputVisible ? 'opacity-100' : 'opacity-0'}`}
                onClick={expandedInput ? (e) => { e.stopPropagation(); setExpandedInput(false); inputFieldRef.current?.focus({ preventScroll: true }); } : undefined}>
                {isTyping && <span role="status" className="sr-only">{retryNotice}</span>}
                {isTyping && onStopGeneration && (
                    <button type="button" aria-label="停止生成" onClick={event => {
                        event.stopPropagation();
                        if (onStopGeneration()) {
                            setShowInputBox(true);
                            addToast('已停止生成', 'info');
                        }
                    }} className="absolute bottom-4 mb-[env(safe-area-inset-bottom)] z-50 pointer-events-auto flex items-center gap-3 rounded-full bg-black/80 backdrop-blur-md border border-white/20 shadow-2xl px-5 h-11 text-white text-xs font-bold whitespace-nowrap active:scale-95">
                        {retryNotice ? <span aria-hidden="true">{retryNotice}</span> : <span className="flex gap-1 motion-safe:animate-pulse" aria-hidden="true"><i className="w-1 h-1 rounded-full bg-current" /><i className="w-1 h-1 rounded-full bg-current" /><i className="w-1 h-1 rounded-full bg-current" /></span>}
                        <span className="w-2.5 h-2.5 rounded-sm bg-current" aria-hidden="true" />停止生成
                    </button>
                )}
                {inputVisible && (
                    <div className={`date-dialogue-surface date-composer${lightReading ? ' date-composer--light' : ''}${expandedInput ? ' date-composer--expanded' : ''}`}
                        role={expandedInput ? 'dialog' : undefined} aria-modal={expandedInput ? true : undefined} aria-label={expandedInput ? '展开输入框' : undefined}
                        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => {
                            if (!expandedInput) return;
                            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setExpandedInput(false); inputFieldRef.current?.focus({ preventScroll: true }); }
                            if (e.key !== 'Tab') return;
                            const fields = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), textarea:not(:disabled)'));
                            const index = fields.indexOf(document.activeElement as HTMLElement);
                            if (e.shiftKey && index <= 0) { e.preventDefault(); fields.at(-1)?.focus(); }
                            else if (!e.shiftKey && (index < 0 || index === fields.length - 1)) { e.preventDefault(); fields[0]?.focus(); }
                        }}>
                        <div className="date-composer__tools">
                            {choicesReady && !offerChoices && <button type="button" aria-label="重新选择行动建议" onClick={() => { setExpandedInput(false); setChoicesOpen(true); }}>
                                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M4 8a6 6 0 1 1 0 5M4 3v5h5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" /></svg>重新选择
                            </button>}
                            <button type="button" className="date-composer__close" aria-label="收起输入草稿" onClick={() => { setShowInputBox(false); setChoicesOpen(false); }}>
                                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m5 8 5 5 5-5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                            </button>
                        </div>
                        <GenerationStatus tone={lightReading ? 'light' : 'dark'} layout="inline" className="mb-2"
                            generation={{ running: false, label: '', failure: turnFailure?.failure ?? null, stop: () => {}, dismiss: () => setTurnFailure(null) }}
                            onRetry={canRetry && !turnFailure?.reroll ? undefined /* 输入框旁的键此时就是「重试」 */
                                : () => void (turnFailure?.reroll ? rerollLast() : submitTurn(undefined, true))} />
                        <div className="date-composer__row">
                        <textarea ref={inputFieldRef} aria-label="见面输入" value={input} onChange={(e) => setInput(e.target.value)} placeholder={isTyping ? "等待回应…" : "如果留空，则继续当前剧情"} disabled={isTyping} className="date-composer__input" autoFocus={showInputBox && !offerChoices} />
                        <div className="date-composer__actions">
                            <button type="button" className="date-composer__expand" aria-label={expandedInput ? '缩小输入框' : '展开输入框'} aria-expanded={expandedInput} title={expandedInput ? '缩小输入框' : '展开输入框'} onClick={() => { setExpandedInput(value => !value); inputFieldRef.current?.focus({ preventScroll: true }); }}>
                                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d={expandedInput ? 'M3 8h5V3M8 8 3 3m14 9h-5v5m0-5 5 5' : 'M8 3H3v5m0-5 5 5m4 9h5v-5m0 5-5-5'} stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                            </button>
                            <button onClick={handleSend} disabled={isTyping} className="date-composer__send">
                                {input.trim() ? '发送' : canRetry ? '重试' : '继续'}
                            </button>
                        </div>
                        </div>

                    </div>
                )}
            </div>

            {/* Settings measures its visible height on mount. A translateY entrance
                animation here would measure the offscreen position and lock it at 0. */}
            {showSettings && (
                <div className="absolute inset-0 z-[200] bg-white text-slate-800">
                    <DateSettings char={char} experience={experience} onExperienceChange={onExperienceChange} onBack={() => setShowSettings(false)} />
                </div>
            )}

            <VoiceFavoriteActionSheet
                open={!!voiceFavoriteTarget}
                favorited={voiceFavoriteSaved}
                busy={voiceFavoriteBusy}
                title="见面语音"
                preview={voiceFavoriteTarget?.originalText}
                onToggle={() => void toggleDateVoiceFavorite()}
                onClose={() => { if (!voiceFavoriteBusy) setVoiceFavoriteTarget(null); }}
            />

            {/* Exit Modal */}

            {/* Message Options Modal */}
            <Modal isOpen={modalType === 'options'} title="操作" onClose={() => setModalType('none')}>
                <div className="space-y-3">
                    <button onClick={() => {
                        if (selectedMessage) {
                            setIsBatchSelectMode(true);
                            setSelectedMsgIds(new Set([selectedMessage.id]));
                        }
                        setModalType('none');
                    }} className="w-full py-3 bg-slate-50 text-slate-700 font-medium rounded-2xl">多选</button>
                    <button onClick={() => {
                        if (selectedMessage) {
                            const clean = (selectedMessage.content || '').replace(/\[.*?\]/g, '').trim();
                            navigator.clipboard.writeText(clean).then(() => addToast('已复制', 'success')).catch(() => addToast('复制失败', 'error'));
                        }
                        setModalType('none');
                    }} className="w-full py-3 bg-slate-50 text-slate-700 font-medium rounded-2xl">复制文本</button>
                    <button onClick={() => { onEditMessage(selectedMessage!); setModalType('none'); }} className="w-full py-3 bg-slate-50 text-slate-700 font-medium rounded-2xl">编辑内容</button>
                    <button onClick={async () => {
                        const target = selectedMessage;
                        setModalType('none');
                        if (!target) return;
                        const ok = await requestConfirm({
                            title: '删除此见面记录？',
                            message: '删除后无法恢复。',
                            confirmText: '确认删除',
                            variant: 'danger',
                        });
                        if (ok) onDeleteMessage(target);
                    }} className="w-full py-3 bg-red-50 text-red-500 font-medium rounded-2xl">删除记录</button>
                </div>
            </Modal>
            <div style={{ display: 'contents' }} onClick={e => e.stopPropagation()}>{confirmDialog}</div>
        </div>
    );
};

export default DateSession;

function ReadingObservation({reading,...props}: React.ComponentProps<typeof ObserveHUD> & {reading:boolean}) {
    return reading ? <details onClick={event => event.stopPropagation()} className="mb-4 text-xs" style={{ color: 'var(--meeting-muted, #64748b)' }}><summary className="cursor-pointer py-2">场景信息</summary><ObserveHUD {...props}/></details> : <ObserveHUD {...props}/>;
}
