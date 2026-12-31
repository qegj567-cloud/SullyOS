
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Modal, { MODAL_DANGER_BUTTON_CLASS, MODAL_PRIMARY_BUTTON_CLASS, MODAL_SECONDARY_BUTTON_CLASS } from '../os/Modal';
import TokenImg from '../os/TokenImg';
import EmojiImage from './EmojiImage';
import { CharacterProfile, Message, EmojiCategory, DailySchedule, ScheduleSlot } from '../../types';
import ScheduleCard from '../schedule/ScheduleCard';
import EmotionSettingsPanel from './EmotionSettingsPanel';
import GenerationStatus from '../os/GenerationStatus';
import { hideContractActivity, scheduleActivityKey } from '../../utils/contractActivity';
import type { GenerationView } from '../../hooks/useGeneration';
import ChatInputSettings from './ChatInputSettings';
import ChatSettingsSection from './ChatSettingsSection';
import TranslationStylePicker from './TranslationStylePicker';
import TransferAmountInput from './TransferAmountInput';
import { DEFAULT_SUBTITLE_SETTINGS, type ChatTranslationStyle, type ChatTranslationMode, type ChatSubtitleSettings } from '../../utils/chatTranslationStyle';
import SubtitleSettingsDialog from './SubtitleSettingsDialog';
import SecretNote from './SecretNote';
import WaterlineCalibrationModal from './WaterlineCalibrationModal';
import type { ChatInputPreferences } from '../../utils/chatInputPreferences';
import { isTranslationLangPreset, normalizeTranslationLangLabel, TRANSLATION_LANG_MAX_LENGTH, TRANSLATION_LANG_PRESETS } from '../../utils/translationLang';
import type { ContextRangeMode, ContextRangeSnapshot } from '../../utils/chatContextRange';
import { trackEvent } from '../../utils/analytics';
import { CANTONESE_VOICE_SUPPORT_NOTE, VOICE_LANGUAGE_OPTIONS } from '../../utils/voiceLanguage';
import { formatChatFloor, locateChatFloor, readableChatMessageText } from '../../utils/chatMessageSearch';
import { packageHas } from '../../utils/iosPackage';
import Switch from '../os/Switch';
import SegmentedControl from '../os/SegmentedControl';
import { isScheduleManual } from '../../utils/scheduleFeature';
import { FIELD_CLASS } from '../os/fieldStyles';

interface ChatModalsProps {
    compactHome?: boolean;
    modalType: string;
    setModalType: (v: any) => void;
    // Data Props
    transferAmt: string;
    setTransferAmt: (v: string) => void;
    transferNote: string;
    setTransferNote: (v: string) => void;
    settingsContextLimit: number;
    setSettingsContextLimit: (v: number) => void;
    settingsContextRangeMode: ContextRangeMode;
    setSettingsContextRangeMode: (v: ContextRangeMode) => void;
    settingsHideSysLogs: boolean;
    setSettingsHideSysLogs: (v: boolean) => void;
    settingsInputPreferences: ChatInputPreferences;
    setSettingsInputPreferences: (value: ChatInputPreferences) => void;
    contextSuiteAnyEnabled: boolean;
    contextSuiteAllEnabled: boolean;
    onToggleContextSuite: () => void;
    editContent: string;
    setEditContent: (v: string) => void;
    
    // New Category Props
    newCategoryName: string;
    setNewCategoryName: (v: string) => void;
    onAddCategory: () => void;

    // Emoji rename Props
    newEmojiName: string;
    setNewEmojiName: (v: string) => void;
    onRenameEmoji: () => void;

    // Archive Props
    archivePrompts: {id: string, name: string, content: string}[];
    selectedPromptId: string;
    setSelectedPromptId: (id: string) => void;
    editingPrompt: {id: string, name: string, content: string} | null;
    setEditingPrompt: (p: any) => void;
    archiveGeneration?: GenerationView;

    // Selection Props
    selectedMessage: Message | null;
    selectedEmoji: {name: string, url: string} | null;
    selectedCategory: EmojiCategory | null;
    activeCharacter: CharacterProfile;
    allHistoryMessages?: Message[];
    historyLoaded?: boolean;
    onWaterlineSaved?: () => void;
    contextRangeSnapshot?: ContextRangeSnapshot;

    // Handlers
    onTransfer: () => void;
    onSaveSettings: () => void;
    onOpenHistorySearch?: () => void;
    onOpenHistoryCleanup?: () => void;
    onArchive: () => void;
    onCreatePrompt: () => void;
    onEditPrompt: () => void;
    onSavePrompt: () => void;
    onDeletePrompt: (id: string) => void;
    onSetHistoryStart: (id: number | undefined) => void;
    onRestoreAdaptiveContext?: () => void;
    onJumpToMessageInChat?: (id: number) => void;
    onEnterSelectionMode: () => void;
    onReplyMessage: () => void;
    onEditMessageStart: () => void;
    onConfirmEditMessage: () => void;
    onDeleteMessage: () => void;
    onCopyMessage: () => void;
    onCalibrateTurn?: () => void;
    onToggleMessageFavorite?: () => void;
    messageFavorited?: boolean;
    onDeleteEmoji: () => void;
    onDeleteCategory: () => void;
    onRenameCategory: () => void;
    onDownloadCategory: () => void;
    // Category Visibility
    allCharacters?: CharacterProfile[];
    onSaveCategoryVisibility?: (categoryId: string, allowedCharacterIds: string[] | undefined) => void;
    // Translation
    translationEnabled?: boolean;
    onToggleTranslation?: () => void;
    translationExpanded?: boolean;
    onSetTranslationMode?: (mode: ChatTranslationMode) => void;
    translationStyle?: ChatTranslationStyle;
    subtitleSettings?: ChatSubtitleSettings;
    appearanceFonts?: Array<{ name: string; source: string }>;
    /** 外观里正在用的字体在字体库里的编号；外观没用本地字体时为空。 */
    appearanceFontId?: string;
    onSetSubtitleSettings?: (settings: ChatSubtitleSettings) => void;
    translateSourceLang?: string;
    translateTargetLang?: string;
    onSetTranslateSourceLang?: (lang: string) => void;
    onSetTranslateLang?: (lang: string) => void;
    // XHS toggle
    xhsEnabled?: boolean;
    onToggleXhs?: () => void;
    // HTML mode
    htmlModeEnabled?: boolean;
    onToggleHtmlMode?: () => void;
    htmlModeCustomPrompt?: string;
    setHtmlModeCustomPrompt?: (v: string) => void;
    // Voice TTS
    chatVoiceEnabled?: boolean;
    chatVoiceAutoPlay?: boolean;
    onToggleChatVoiceAutoPlay?: () => void;
    chatVoiceLang?: string;
    onSetChatVoiceLang?: (lang: string) => void;
    // Voice generation from long-press
    onGenerateVoice?: () => void;
    voiceAvailable?: boolean; // true if char has voiceProfile configured
    onDownloadVoice?: () => void;
    voiceDownloadable?: boolean; // true if the selected message already has generated voice
    voiceCollectable?: boolean; // true for a generated voice or an unsynthesized <语音> message
    onToggleVoiceFavorite?: () => void;
    voiceFavorited?: boolean;
    // Schedule
    scheduleData?: DailySchedule | null;
    isScheduleGenerating?: boolean;
    /** 今天已有日程、角色正在回复：TA 可能在回复里改日程，这时用户不能改也不能重新生成。 */
    isReplyHoldingSchedule?: boolean;
    /** 用户自己点的那次重新生成：停止、失败原因和重试。 */
    scheduleGeneration?: GenerationView;
    onScheduleAdd?: (slot: ScheduleSlot) => Promise<boolean>;
    onScheduleEdit?: (index: number, slot: ScheduleSlot) => void;
    onScheduleDelete?: (index: number) => void;
    onScheduleReroll?: () => void;
    onScheduleCoverChange?: (dataUrl: string) => void;
    onScheduleStyleChange?: (style: 'lifestyle' | 'mindful') => void;
    onScheduleModeChange?: (mode: 'auto' | 'manual') => void;
    onPlayTheater?: (index: number) => void;
    // Schedule master toggle
    isScheduleFeatureEnabled?: boolean;
    onToggleScheduleFeature?: () => void;
    // Memory Palace force vectorize
    isMemoryPalaceEnabled?: boolean;
    vectorizeGeneration?: GenerationView;
    /** 待处理条数（排除热区的真实缓冲区口径）：null=未算出/未开弹窗，0=已全同步 */
    vectorizePendingCount?: number | null;
    retainRecentForVectorize?: boolean;
    setRetainRecentForVectorize?: (value: boolean) => void;
    vectorizeResult?: {
        processedMessages: number;
        storedMemories: number;
        retainedMessages: number;
        waterlineAlreadyAhead: boolean;
    } | null;
    onForceVectorize?: () => void;
    // Emotion (embedded under schedule modal, synced on/off with scheduleStyle)
    onSaveEmotion?: (config: { enabled: boolean }) => void;
    onClearBuffs?: () => void;
}

interface TranslationLanguagePickerProps {
    label: string;
    value?: string;
    tone: 'source' | 'target';
    inputPlaceholder: string;
    onSelect?: (lang: string) => void;
}

/** 聊天设置里的开关行：同一个弹窗里开关统一用全站滑动开关，不和勾选框、胶囊按钮混用。 */
const SettingSwitchRow: React.FC<{ label: string; checked?: boolean; onToggle?: () => void }> = ({ label, checked, onToggle }) => (
    <div className="flex items-center justify-between gap-3 sully-chat-dialog-item">
        <span className="text-xs font-bold text-slate-600 sully-chat-dialog-item-title">{label}</span>
        <Switch className="sully-chat-dialog-switch" size="sm" checked={!!checked} onChange={() => onToggle?.()} aria-label={label} />
    </div>
);

const TranslationLanguagePicker: React.FC<TranslationLanguagePickerProps> = ({
    label,
    value,
    tone,
    inputPlaceholder,
    onSelect,
}) => {
    const [customLang, setCustomLang] = useState('');
    const selectedClass = tone === 'source' ? 'bg-slate-700 text-white' : 'bg-primary-fill text-on-primary';
    const customSelected = !!value && !isTranslationLangPreset(value);
    const normalizedCustomLang = normalizeTranslationLangLabel(customLang);

    const applyCustomLang = () => {
        if (!normalizedCustomLang) return;
        onSelect?.(normalizedCustomLang);
        setCustomLang('');
    };

    return (
        <div>
            <label className="text-xs font-bold text-slate-500 mb-1.5 block sully-chat-dialog-label">{label}</label>
            <div className="flex flex-wrap gap-1.5">
                {TRANSLATION_LANG_PRESETS.map(lang => (
                    <button
                        type="button"
                        key={`${tone}-${lang}`}
                        onClick={() => onSelect?.(lang)}
                        data-selected={value === lang || undefined} className={`px-2.5 py-1 rounded-full text-xs font-bold transition-all ${value === lang ? selectedClass : 'bg-slate-100 text-slate-500'} sully-chat-dialog-choice`}
                    >
                        {lang}
                    </button>
                ))}
                {customSelected && (
                    <button
                        type="button"
                        onClick={() => value && onSelect?.(value)}
                        data-selected={customSelected || undefined} className={`max-w-full px-2.5 py-1 rounded-full text-xs font-bold transition-all truncate ${selectedClass} sully-chat-dialog-choice`}
                        title={value}
                    >
                        {value}
                    </button>
                )}
            </div>
            <div className="mt-2 flex gap-1.5">
                <input
                    value={customLang}
                    onChange={e => setCustomLang(e.target.value)}
                    onKeyDown={e => {
                        if (e.key === 'Enter') {
                            e.preventDefault();
                            applyCustomLang();
                        }
                    }}
                    maxLength={TRANSLATION_LANG_MAX_LENGTH}
                    placeholder={inputPlaceholder}
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[12px] text-slate-700 outline-none focus:border-primary sully-chat-dialog-input"
                />
                <button
                    type="button"
                    onClick={applyCustomLang}
                    disabled={!normalizedCustomLang}
                    className={`shrink-0 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all ${normalizedCustomLang ? selectedClass : 'bg-slate-100 text-slate-400'} sully-chat-dialog-action`}
                >
                    套用
                </button>
            </div>
        </div>
    );
};

const ChatModals: React.FC<ChatModalsProps> = ({
    modalType, setModalType, compactHome=false,
    transferAmt, setTransferAmt,
    transferNote, setTransferNote,
    settingsContextLimit, setSettingsContextLimit,
    settingsContextRangeMode, setSettingsContextRangeMode,
    settingsHideSysLogs, setSettingsHideSysLogs,
    settingsInputPreferences, setSettingsInputPreferences,
    contextSuiteAnyEnabled, contextSuiteAllEnabled, onToggleContextSuite,
    editContent, setEditContent,
    newCategoryName, setNewCategoryName, onAddCategory,
    newEmojiName, setNewEmojiName, onRenameEmoji,
    archivePrompts, selectedPromptId, setSelectedPromptId,
    editingPrompt, setEditingPrompt, archiveGeneration,
    selectedMessage, selectedEmoji, selectedCategory, activeCharacter,
    allHistoryMessages = [], historyLoaded, onWaterlineSaved,
    contextRangeSnapshot,
    onTransfer, onSaveSettings,
    onOpenHistorySearch, onOpenHistoryCleanup,
    onArchive, onCreatePrompt, onEditPrompt, onSavePrompt, onDeletePrompt,
    onSetHistoryStart, onRestoreAdaptiveContext, onJumpToMessageInChat, onEnterSelectionMode, onReplyMessage, onEditMessageStart, onConfirmEditMessage, onDeleteMessage, onCopyMessage, onCalibrateTurn, onToggleMessageFavorite, messageFavorited, onDeleteEmoji, onDeleteCategory, onRenameCategory, onDownloadCategory,
    allCharacters = [], onSaveCategoryVisibility,
    translationEnabled, onToggleTranslation, translationExpanded, onSetTranslationMode, translationStyle = 'bubble', subtitleSettings = DEFAULT_SUBTITLE_SETTINGS, onSetSubtitleSettings, translateSourceLang, translateTargetLang, onSetTranslateSourceLang, onSetTranslateLang,
    appearanceFonts, appearanceFontId, xhsEnabled, onToggleXhs,
    htmlModeEnabled, onToggleHtmlMode, htmlModeCustomPrompt, setHtmlModeCustomPrompt,
    chatVoiceEnabled, chatVoiceAutoPlay, onToggleChatVoiceAutoPlay, chatVoiceLang, onSetChatVoiceLang,
    onGenerateVoice, voiceAvailable, onDownloadVoice, voiceDownloadable, voiceCollectable, onToggleVoiceFavorite, voiceFavorited,
    scheduleData, isScheduleGenerating, isReplyHoldingSchedule, scheduleGeneration, onScheduleAdd, onScheduleEdit, onScheduleDelete, onScheduleReroll, onScheduleCoverChange,
    onScheduleStyleChange, onScheduleModeChange, onPlayTheater,
    isScheduleFeatureEnabled, onToggleScheduleFeature,
    isMemoryPalaceEnabled, vectorizeGeneration, vectorizePendingCount,
    retainRecentForVectorize, setRetainRecentForVectorize, vectorizeResult, onForceVectorize,
    onSaveEmotion, onClearBuffs,
}) => {
    const [visibilitySelection, setVisibilitySelection] = useState<Set<string>>(new Set());
    // 日程面板里已经写着「正在生成」，顶部的胶囊收起；关掉面板后还在跑的会再出现
    const generatingScheduleHere = modalType === 'schedule' && isScheduleFeatureEnabled && isScheduleGenerating ? activeCharacter?.id : undefined;
    useLayoutEffect(() => generatingScheduleHere ? hideContractActivity(scheduleActivityKey(generatingScheduleHere)) : undefined, [generatingScheduleHere]);
    const [subtitleSettingsOpen, setSubtitleSettingsOpen] = useState(false);
    const [historyPage, setHistoryPage] = useState(0);
    const [historyFloor, setHistoryFloor] = useState('');
    const [locatedFloor, setLocatedFloor] = useState<number | null>(null);
    const longPressTimerRef = useRef<number | null>(null);
    const longPressTriggeredRef = useRef(false);
    const HISTORY_PAGE_SIZE = 50;
    const LONG_PRESS_MS = 450;

    // 填写楼层只定位：翻到那一页并高亮，不改读取起点。停手再找，免得每打一位数字就跳一次。
    const historyManagerOpen = modalType === 'history-manager';
    useEffect(() => {
        if (historyManagerOpen) return;
        setHistoryPage(0);
        setHistoryFloor('');
    }, [historyManagerOpen]);
    const floorTarget = historyManagerOpen ? locateChatFloor(allHistoryMessages, historyFloor, HISTORY_PAGE_SIZE) : null;
    useEffect(() => {
        setLocatedFloor(null);
        if (!floorTarget) return;
        const timer = window.setTimeout(() => {
            setHistoryPage(floorTarget.page);
            setLocatedFloor(floorTarget.id);
        }, 300);
        return () => window.clearTimeout(timer);
    }, [floorTarget?.id, floorTarget?.page]);
    useEffect(() => {
        if (locatedFloor !== null) document.getElementById(`history-msg-${locatedFloor}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, [locatedFloor]);

    const startHistoryLongPress = (msgId: number) => {
        longPressTriggeredRef.current = false;
        if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = window.setTimeout(() => {
            longPressTriggeredRef.current = true;
            // Paper notes already show their original text here; never expose them in normal chat.
            if (allHistoryMessages.some(m => m.id === msgId && m.type === 'secret_note')) return;
            if (onJumpToMessageInChat) {
                setModalType('none');
                onJumpToMessageInChat(msgId);
            }
        }, LONG_PRESS_MS);
    };
    const cancelHistoryLongPress = () => {
        if (longPressTimerRef.current) {
            window.clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
        }
    };
    const handleHistoryItemClick = (msgId: number) => {
        if (longPressTriggeredRef.current) {
            longPressTriggeredRef.current = false;
            return;
        }
        // 范围内直接设置；范围外由上层直接提示先调整拉杆。
        onSetHistoryStart(msgId);
    };

    const openVisibilityModal = () => {
        if (selectedCategory) {
            setVisibilitySelection(new Set(selectedCategory.allowedCharacterIds || []));
            setModalType('category-visibility');
        }
    };

    const toggleVisibilityChar = (charId: string) => {
        setVisibilitySelection(prev => {
            const next = new Set(prev);
            if (next.has(charId)) next.delete(charId);
            else next.add(charId);
            return next;
        });
    };

    const handleSaveVisibility = () => {
        if (selectedCategory && onSaveCategoryVisibility) {
            const ids = Array.from(visibilitySelection);
            onSaveCategoryVisibility(selectedCategory.id, ids.length > 0 ? ids : undefined);
        }
        setModalType('none');
    };

    return (
        <>
            <Modal 
                isOpen={modalType === 'transfer'} className="sully-chat-transfer-compose" title="转账" chatDialog="transfer" onClose={() => setModalType('none')}
                footer={<button onClick={onTransfer} className={`${MODAL_PRIMARY_BUTTON_CLASS} sully-chat-dialog-primary`}>转账</button>}
            >
                <TransferAmountInput value={transferAmt} onChange={setTransferAmt} autoFocus />
                <input type="text" value={transferNote} onChange={e => setTransferNote(e.target.value)} maxLength={30} placeholder="添加转账留言（选填）" className="w-full bg-slate-100 text-slate-800 placeholder:text-slate-400 rounded-2xl px-5 py-3 text-sm mt-3 sully-chat-dialog-input" />
            </Modal>

            {/* New Category Modal */}
            <Modal 
                isOpen={modalType === 'add-category'} chatDialog="add-category" title="新建表情分类" onClose={() => setModalType('none')}
                footer={<button onClick={onAddCategory} className={`${MODAL_PRIMARY_BUTTON_CLASS} sully-chat-dialog-primary`}>创建</button>}
            >
                <input 
                    value={newCategoryName} 
                    onChange={e => setNewCategoryName(e.target.value)} 
                    placeholder="输入分类名称..." 
                    className="w-full bg-slate-100 rounded-2xl px-5 py-4 text-base font-bold focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all text-slate-700 sully-chat-dialog-input" 
                    autoFocus 
                />
            </Modal>

            <Modal 
                isOpen={modalType === 'chat-settings'} chatDialog="settings" title="聊天设置" onClose={() => setModalType('none')}
                footer={<button onClick={onSaveSettings} className={`${MODAL_PRIMARY_BUTTON_CLASS} sully-chat-dialog-primary`}>保存设置</button>}
            >
                {subtitleSettingsOpen && <SubtitleSettingsDialog key={activeCharacter.id} value={subtitleSettings} appearanceFonts={appearanceFonts} appearanceFontId={appearanceFontId} onChange={settings => onSetSubtitleSettings?.(settings)} onClose={() => setSubtitleSettingsOpen(false)} />}
                <div className="space-y-3">
                    <ChatSettingsSection title="输入与发送" summary="表情联想、回车与自动回复">
                        <ChatInputSettings value={settingsInputPreferences} onChange={setSettingsInputPreferences} />
                    </ChatSettingsSection>
                    <ChatSettingsSection title="消息显示" summary="系统日志显示设置">
                        <div className="pt-2 border-t border-slate-100">
                            <SettingSwitchRow label="隐藏系统日志" checked={settingsHideSysLogs} onToggle={() => setSettingsHideSysLogs(!settingsHideSysLogs)} />
                            <p className="text-xs text-slate-500 mt-2 leading-relaxed sully-chat-dialog-desc">
                                开启后隐藏见面/小程序等自动产生的灰色提示（转账、戳一戳、发图提示除外）。
                            </p>
                        </div>
                    </ChatSettingsSection>
                    <ChatSettingsSection title="上下文与记忆" summary="智能语境、原文范围与记忆整理">
                        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 sully-chat-dialog-item">
                            <div className="flex items-center gap-3">
                                <div className="min-w-0 flex-1">
                                    <div className="text-xs font-bold text-slate-700 sully-chat-dialog-item-title">智能语境</div>
                                    <p className="mt-1 text-xs leading-relaxed text-slate-500 sully-chat-dialog-item-desc">
                                        更准确地承接上下文、跟随交流节奏，并持续关注正在展开的事情。对所有私聊生效；配置决策模型后由其辅助判断，可在决策模型中关闭。
                                    </p>
                                    <p className={`mt-1.5 text-xs font-bold ${contextSuiteAllEnabled ? 'text-primary-text' : 'text-slate-500'} sully-chat-dialog-note`}>
                                        {contextSuiteAllEnabled
                                            ? '已开启'
                                            : contextSuiteAnyEnabled
                                                ? '旧版的部分能力仍在运行；关闭后可统一重新开启'
                                                : '已关闭，回复保持原有行为'}
                                    </p>
                                </div>
                                <Switch
                                    size="sm" className="sully-chat-dialog-switch"
                                    checked={contextSuiteAnyEnabled}
                                    onChange={() => onToggleContextSuite()}
                                    aria-label="智能语境"
                                />
                            </div>
                        </div>

                        <div>
                            {(activeCharacter.autoArchiveEnabled || activeCharacter.contextFollowsMemoryPalaceHwm) && settingsContextRangeMode === 'adaptive' ? (
                                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 sully-chat-dialog-section">
                                    <div className="flex items-start justify-between gap-3">
                                        <div>
                                            <div className="text-xs font-bold text-slate-700 sully-chat-dialog-section-title">
                                                {activeCharacter.autoArchiveEnabled ? '自适应全自动记忆中' : '原文范围跟随记忆水位线'}
                                            </div>
                                            <p className="text-xs text-slate-500 mt-1 leading-relaxed sully-chat-dialog-section-desc">
                                                已处理原文不再重复注入，更早内容通过向量记忆召回。非特殊需求请勿调整。
                                            </p>
                                            {activeCharacter.contextUserStartMessageId && (
                                                <p className="text-xs text-sky-700 mt-1.5 leading-relaxed sully-chat-dialog-note">
                                                    当前另有用户断点，实际原文范围会在自适应上限内进一步缩小。
                                                </p>
                                            )}
                                        </div>
                                        <div className="shrink-0 flex flex-col gap-1.5">
                                            <button
                                                type="button"
                                                onClick={() => setSettingsContextRangeMode('manual')}
                                                className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-600 sully-chat-dialog-action"
                                            >
                                                自定义范围
                                            </button>
                                            {activeCharacter.contextUserStartMessageId && (
                                                <button
                                                    type="button"
                                                    onClick={onRestoreAdaptiveContext}
                                                    className="px-3 py-1.5 rounded-xl bg-primary-fill text-xs font-bold text-on-primary sully-chat-dialog-action"
                                                >
                                                    一键还原
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            ) : (
                                <>
                                    <div className="flex items-center justify-between gap-2 mb-2">
                                        <label className="text-xs font-bold text-slate-500 uppercase sully-chat-dialog-label">上下文最大条数 ({settingsContextLimit})</label>
                                        {(activeCharacter.autoArchiveEnabled || activeCharacter.contextFollowsMemoryPalaceHwm) && (
                                            <button
                                                type="button"
                                                onClick={onRestoreAdaptiveContext}
                                                className="relative before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-[''] text-xs font-bold text-primary-text bg-primary/10 rounded-full px-2.5 py-1 sully-chat-dialog-action"
                                            >
                                                {activeCharacter.autoArchiveEnabled ? '一键恢复自适应' : '恢复水位跟随'}
                                            </button>
                                        )}
                                    </div>
                                    <input
                                        type="range"
                                        min="10"
                                        max="5000"
                                        step="10"
                                        value={settingsContextLimit}
                                        onChange={e => {
                                            setSettingsContextRangeMode('manual');
                                            setSettingsContextLimit(parseInt(e.target.value));
                                        }}
                                        className="w-full h-2 bg-slate-200 rounded-full appearance-none accent-primary sully-chat-dialog-slider"
                                    />
                                    <div className="flex justify-between text-[11px] text-slate-500 mt-1 sully-chat-dialog-note"><span>10 (省流)</span><span>5000 (最大范围)</span></div>
                                    {(activeCharacter.autoArchiveEnabled || activeCharacter.contextFollowsMemoryPalaceHwm) && (
                                        <p className="text-xs text-amber-700 mt-2 leading-relaxed sully-chat-dialog-note">
                                            自定义只改变 AI 可直接读取的原文范围，不会回退记忆宫殿水位线，也不会让旧消息重新向量化。
                                        </p>
                                    )}
                                </>
                            )}
                        </div>

                        {/* 时间感知 / 自定义时区 / 线下时间感知 已统一迁移至「神经链接」角色设定页 */}

                        <div className="pt-2 border-t border-slate-100">
                            <button onClick={() => setModalType('history-manager')} className="w-full py-2.5 bg-slate-50 text-xs text-slate-600 font-bold rounded-xl border border-slate-200 active:scale-95 transition-transform flex items-center justify-center gap-2 sully-chat-dialog-secondary">
                                查看原文范围 / 设置用户断点
                            </button>
                            <p className="text-xs leading-relaxed text-slate-500 mt-2 text-center sully-chat-dialog-desc">查看拉杆上限、记忆水位线，并可在最大范围内进一步缩小 AI 原文范围。</p>
                        </div>

                        {/* 记忆宫殿：一键向量化所有聊天记录 */}
                        {isMemoryPalaceEnabled && <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600 sully-chat-dialog-callout">
                            全自动记忆用户大部分时候无需操作下方的一键向量化等手动工具。日常聊天会按条件自动整理；这些并非常规操作，仅在明确了解用途与影响时使用。查看和修改记忆可前往「神经链接」中的角色记忆页。
                        </p>}
                        {isMemoryPalaceEnabled && onForceVectorize && (
                            <div className="pt-2 border-t border-slate-100">
                                <div className="mb-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-3 sully-chat-dialog-section">
                                    <SettingSwitchRow label="保留最近 10 条注入到上下文" checked={retainRecentForVectorize} onToggle={() => setRetainRecentForVectorize?.(!retainRecentForVectorize)} />
                                    <p className="mt-1 text-xs leading-relaxed text-slate-500 sully-chat-dialog-desc">不开启则处理到当前最后一条，已处理原文不再直接发送给模型。</p>
                                </div>
                                <button
                                    onClick={() => { setModalType('memory-vectorize-confirm'); if (!vectorizeGeneration?.running) trackEvent('一键把聊天存进记忆宫殿'); }}
                                    className="w-full py-2.5 bg-slate-50 text-xs text-slate-600 font-bold rounded-xl border border-slate-200 active:scale-95 transition-transform flex items-center justify-center gap-2 disabled:opacity-70 sully-chat-dialog-secondary"
                                >
                                    {(vectorizePendingCount != null && vectorizePendingCount > 0)
                                        ? `🏰 一键存入记忆宫殿 · 待处理 ${vectorizePendingCount} 条`
                                        : (vectorizePendingCount === 0)
                                            ? '🏰 同步原文范围 · 当前无待处理'
                                            : '🏰 一键将所有聊天存入记忆宫殿'}
                                </button>
                                <p className="text-xs text-slate-500 mt-2 text-center leading-relaxed sully-chat-dialog-desc">
                                    使用副 API 分批整理。正式开始前会再次说明影响，不会直接执行。
                                </p>
                            </div>
                        )}
                    </ChatSettingsSection>
                    <ChatSettingsSection title="翻译与语音" summary="消息语言、语音与自动播放">
                        {/* Translation Settings */}
                        <div className="pt-2 border-t border-slate-100">
                            <SettingSwitchRow label="消息翻译" checked={translationEnabled} onToggle={onToggleTranslation} />
                            <p className="text-xs text-slate-500 mt-1 leading-relaxed sully-chat-dialog-desc">
                                开启后，AI 消息自动翻译为「选」的语言显示，点「译」切换到目标语言。
                            </p>
                            {translationEnabled && (
                                <div className="mt-3 space-y-3">
                                    <TranslationLanguagePicker
                                        label="选（气泡显示语言）"
                                        value={translateSourceLang}
                                        tone="source"
                                        inputPlaceholder="自定义，如 粤语"
                                        onSelect={onSetTranslateSourceLang}
                                    />
                                    <TranslationLanguagePicker
                                        label="译（翻译目标语言）"
                                        value={translateTargetLang}
                                        tone="target"
                                        inputPlaceholder="自定义，如 中文（繁體）"
                                        onSelect={onSetTranslateLang}
                                    />
                                    <TranslationStylePicker value={translationExpanded ? translationStyle : 'collapsed'} onChange={onSetTranslationMode} />
                                    {translationExpanded && translationStyle === 'subtitle' && <button type="button" onClick={() => setSubtitleSettingsOpen(true)}
                                        className="flex min-h-11 w-full items-center justify-between border-t border-slate-100 py-2 text-left text-xs text-primary-text sully-chat-dialog-item">
                                        <span className="sully-chat-dialog-item-title">字幕设置与预览<span className="mt-0.5 block text-xs text-slate-500 sully-chat-dialog-item-desc">字号、颜色与字体</span></span><span aria-hidden="true" className="sully-chat-dialog-icon">›</span>
                                    </button>}
                                    {/* Preview */}
                                    <div className="text-xs text-center text-slate-500 bg-slate-50 rounded-lg py-2 sully-chat-dialog-callout">
                                        选<span className="font-bold text-slate-700">{translateSourceLang || '?'}</span> 译<span className="font-bold text-primary-text">{translateTargetLang || '?'}</span>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Voice TTS */}
                        <div className="pt-2 border-t border-slate-100">
                            <p className="text-xs leading-relaxed text-slate-500 sully-chat-dialog-desc">角色主动发语音可在「神经链接 → 角色语音音色」中开关。</p>
                            {chatVoiceEnabled && (
                                <div className="mt-3 pt-3 border-t border-slate-100">
                                    <SettingSwitchRow label="收到后自动播放" checked={chatVoiceAutoPlay} onToggle={onToggleChatVoiceAutoPlay} />
                                    <p className="text-xs text-slate-500 mt-1 leading-relaxed sully-chat-dialog-desc">
                                        开启后，收到消息时自动合成语音并播放。关闭时仍显示语音条，点击后才合成并播放，未播放的语音不消耗语音额度（也可点击「转文字」直接查看内容）。
                                    </p>
                                </div>
                            )}
                            {chatVoiceEnabled && (
                                <div className="mt-3">
                                    <label className="text-xs font-bold text-slate-500 mb-1.5 block sully-chat-dialog-label">语音语种</label>
                                    <div className="flex flex-wrap gap-1.5">
                                        {VOICE_LANGUAGE_OPTIONS.map(opt => (
                                            <button key={opt.value} onClick={() => onSetChatVoiceLang?.(opt.value)}
                                                data-selected={chatVoiceLang === opt.value || undefined} className={`px-2.5 py-1 rounded-full text-xs font-bold transition-all ${chatVoiceLang === opt.value ? 'bg-primary-fill text-on-primary' : 'bg-slate-100 text-slate-500'} sully-chat-dialog-choice`}>
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>
                                    {chatVoiceLang === 'yue' && <p className="text-xs leading-relaxed text-amber-700 mt-1.5 sully-chat-dialog-note">{CANTONESE_VOICE_SUPPORT_NOTE}</p>}
                                    {chatVoiceLang && <p className="text-xs leading-relaxed text-slate-500 mt-1.5 sully-chat-dialog-note">选择非默认语种时，AI 台词会先翻译再生成语音。</p>}
                                </div>
                            )}
                        </div>
                    </ChatSettingsSection>
                    <ChatSettingsSection title="扩展功能" summary={packageHas('xiaohongshu') ? '小红书与 HTML 卡片' : 'HTML 卡片'}>
                        {/* XHS Toggle；iOS 包不带小红书（docs/ios-package.md） */}
                        {packageHas('xiaohongshu') && <div className="pt-2 border-t border-slate-100">
                            <SettingSwitchRow label="小红书" checked={xhsEnabled} onToggle={onToggleXhs} />
                            <p className="text-xs text-slate-500 mt-2 leading-relaxed sully-chat-dialog-desc">
                                开启后，角色在聊天中可以搜索、浏览、发帖、评论小红书。需要在全局设置中配置 MCP 或 Cookie。
                            </p>
                        </div>}

                        {/* HTML 模块模式 */}
                        <div className="pt-2 border-t border-slate-100">
                            <SettingSwitchRow label="HTML 模块模式" checked={htmlModeEnabled} onToggle={onToggleHtmlMode} />
                            <p className="text-xs text-slate-500 mt-2 leading-relaxed sully-chat-dialog-desc">
                                开启后注入"用 [html]...[/html] 包裹的精美卡片"提示词，AI 会在合适场景输出邀请函 / 票据 / 通知等可视化模块。
                            </p>
                            {htmlModeEnabled && (
                                <div className="mt-3">
                                    <label className="text-xs font-bold text-slate-500 mb-1.5 block sully-chat-dialog-label">自定义提示词补充（追加在内置提示词之后，不会覆盖）</label>
                                    <textarea
                                        value={htmlModeCustomPrompt || ''}
                                        onChange={e => setHtmlModeCustomPrompt?.(e.target.value)}
                                        placeholder="比如：偏好暖色调 / 默认风格走 minimal 杂志感 / 票据类必须含二维码占位…"
                                        className="w-full h-28 bg-slate-50 text-slate-800 placeholder:text-slate-400 rounded-2xl p-3 text-[12px] resize-none border border-slate-200 focus:outline-none focus:border-primary/40 sully-chat-dialog-input"
                                    />
                                    <p className="text-xs text-slate-500 mt-1 sully-chat-dialog-note">留空则只使用内置提示词。</p>
                                </div>
                            )}
                        </div>
                    </ChatSettingsSection>
                    <ChatSettingsSection title="聊天记录" summary="查找，按范围清理或保留最近消息">
                        {onOpenHistorySearch && <button type="button" onClick={onOpenHistorySearch} className="w-full rounded-2xl border border-slate-200 bg-slate-50 py-3 text-sm font-bold text-slate-600 sully-chat-dialog-secondary">查找聊天记录</button>}
                        {onOpenHistoryCleanup && <div>
                            <button type="button" onClick={onOpenHistoryCleanup} className="w-full rounded-2xl border border-red-100 bg-red-50 py-3 text-sm font-bold text-red-600 sully-chat-dialog-danger">清理指定范围 / 保留最近 N 条</button>
                            <p className="mt-2 text-center text-xs text-slate-500 sully-chat-dialog-desc">按页选择记录，永久删除前需要两次确认。</p>
                        </div>}
                    </ChatSettingsSection>
                </div>
            </Modal>

            <Modal
                isOpen={modalType === 'memory-vectorize-confirm'} chatDialog="vectorize-confirm"
                title="确认存入记忆宫殿"
                onClose={() => setModalType('chat-settings')}
                footer={vectorizeGeneration && (vectorizeGeneration.running || vectorizeGeneration.failure) ? (
                    <GenerationStatus generation={vectorizeGeneration} onRetry={onForceVectorize} layout={vectorizeGeneration.running ? 'inline' : 'block'} className="w-full sully-chat-generation" />
                ) : (
                    <button type="button" onClick={onForceVectorize} className={`${MODAL_PRIMARY_BUTTON_CLASS} sully-chat-dialog-primary`}>确认开始</button>
                )}
            >
                <div className="space-y-3 text-sm text-slate-600 leading-relaxed">
                    <div className="rounded-2xl bg-emerald-50 border border-emerald-100 p-4 sully-chat-dialog-callout">
                        <p className="font-bold text-emerald-800 mb-2 sully-chat-dialog-section-title">确认后：</p>
                        <ul className="space-y-1.5 text-xs text-emerald-900/80 list-disc pl-4 sully-chat-dialog-desc">
                            <li>当前可处理的聊天内容会全部完成记忆整理。</li>
                            <li>{retainRecentForVectorize ? '最近 10 条原文继续注入聊天上下文。' : '已处理原文不再直接注入聊天上下文。'}</li>
                            <li>紫色水位线与橙色原文范围会同步，待处理统计从新水位重新开始。</li>
                            <li className="font-bold text-red-600">此功能并非常规操作，全自动模式下记忆宫殿会自动处理；如确需使用，请点击“确认开始”</li>
                        </ul>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-500 sully-chat-dialog-note">处理期间请保持应用打开，请勿清空聊天。中途停止或任何一批失败都不会移动水位线，可安全重试。</p>
                </div>
            </Modal>

            <Modal
                isOpen={modalType === 'memory-vectorize-result'} chatDialog="vectorize-result"
                title="记忆处理完成"
                onClose={() => { setModalType('none'); }}
            >
                <div className="space-y-3">
                    <div className="rounded-2xl bg-emerald-50 border border-emerald-100 p-4 text-center sully-chat-dialog-callout">
                        <div className="text-2xl mb-1 sully-chat-dialog-icon">✓</div>
                        <p className="text-sm font-bold text-emerald-800 sully-chat-dialog-section-title">当前聊天的记忆处理边界已同步</p>
                        <p className="text-xs text-emerald-700 mt-1 sully-chat-dialog-desc">
                            处理 {vectorizeResult?.processedMessages || 0} 条内容 · 新增 {vectorizeResult?.storedMemories || 0} 条长期记忆
                        </p>
                    </div>
                    <div className="rounded-2xl border border-slate-200 bg-white p-3.5 text-xs text-slate-600 leading-relaxed sully-chat-dialog-callout">
                        {(vectorizeResult?.retainedMessages || 0) > 0
                            ? <>最近 <b>{vectorizeResult?.retainedMessages}</b> 条原文会继续注入聊天上下文；更早的已处理原文不再重复注入。</>
                            : <>已处理原文不会再直接注入聊天上下文，更早内容改由记忆宫殿按需召回。</>}
                    </div>
                    <p className="text-xs leading-relaxed text-slate-500 text-center sully-chat-dialog-note">向量化待处理统计已经从新的水位线重新开始。</p>
                    {vectorizeResult?.waterlineAlreadyAhead && (
                        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl p-2.5 leading-relaxed sully-chat-dialog-callout">
                            最近 10 条此前已经处理过。为避免重复向量化，水位线没有回退，但这 10 条原文仍已按你的选择保留在上下文中。
                        </p>
                    )}
                </div>
            </Modal>

            {/* Archive Settings Modal */}
            <Modal isOpen={modalType === 'archive-legacy-warning'} chatDialog="archive-legacy" title="旧版记忆归档" onClose={() => setModalType('none')} footer={
                <button type="button" onClick={() => setModalType('archive-settings')} className={`${MODAL_SECONDARY_BUTTON_CLASS} sully-chat-dialog-secondary`}>仍要使用</button>
            }>
                <p className="text-sm leading-relaxed text-slate-600 sully-chat-dialog-desc">你已启用记忆宫殿。此功能属于旧版记忆系统，无需使用。</p>
            </Modal>

            <Modal isOpen={modalType === 'archive-settings'} chatDialog="archive-settings" title="记忆归档设置" onClose={() => setModalType('none')} footer={
                archiveGeneration && (archiveGeneration.running || archiveGeneration.failure)
                    ? <GenerationStatus generation={archiveGeneration} onRetry={onArchive} layout={archiveGeneration.running ? 'inline' : 'block'} className="w-full sully-chat-generation" text={{ retry: '继续归档', lead: '已归档的日期已保存，可从未完成的日期继续。' }} />
                    : <button onClick={onArchive} className={`${MODAL_PRIMARY_BUTTON_CLASS} sully-chat-dialog-primary`}>开始归档</button>
            }>
                <div className="space-y-4">
                    {(() => {
                        const palaceOn = !!(activeCharacter as any).memoryPalaceEnabled;
                        const autoOn = !!(activeCharacter as any).autoArchiveEnabled;
                        const activePrompt = archivePrompts.find(p => p.id === selectedPromptId);
                        const activeName = activePrompt?.name || '理性精炼 (Rational)';
                        if (palaceOn && autoOn) {
                            return (
                                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs text-emerald-800 leading-relaxed sully-chat-dialog-callout">
                                    ✅ <b>自动归档已开启</b>。记忆宫殿整理后，系统会按日期自动把聊天归档到"本月日度总结"。<br/>
                                    自动归档采用 <b>记忆宫殿内置风格</b>（保证向量检索质量稳定），
                                    下方模板<b>仅对此处的"开始归档"按钮生效</b>，在此更换风格不影响自动归档。
                                </div>
                            );
                        }
                        if (palaceOn && !autoOn) {
                            return (
                                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 leading-relaxed sully-chat-dialog-callout">
                                    ⚠️ 记忆宫殿已开启，但<b>自动归档未开启</b>：记忆宫殿仅在后台建立记忆，不会写入月度总结。<br/>
                                    如需自动写入，请前往 神经链接 → 角色 → 记忆宫殿开关下方的 <b>"📚 自动归档"</b>；
                                    或继续使用下方按钮，按当前选中的 <b>「{activeName}」</b> 风格手动归档。
                                </div>
                            );
                        }
                        return (
                            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-700 leading-relaxed sully-chat-dialog-callout">
                                📋 <b>纯手动模式</b>（未开启记忆宫殿）。下方按钮会按选中的
                                <b className="text-slate-900"> 「{activeName}」</b> 风格把聊天按天总结到"本月日度总结"。
                                归档不改变聊天原文的发送范围。如需缩小范围，请在「设置 → 上下文与记忆」中设置用户断点。
                            </div>
                        );
                    })()}
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 sully-chat-dialog-section">
                        <label className="text-xs font-bold text-slate-500 mb-2 block sully-chat-dialog-label">选择提示词模板</label>
                        <div className="flex flex-col gap-2">
                            {archivePrompts.map(p => {
                                const isSelected = selectedPromptId === p.id;
                                return (
                                <div key={p.id} onClick={() => setSelectedPromptId(p.id)} data-selected={isSelected || undefined} className={`p-3 rounded-lg border cursor-pointer flex items-center justify-between gap-1 ${isSelected ? 'bg-white border-primary shadow-sm ring-1 ring-primary' : 'bg-white/50 border-slate-200 hover:bg-white'} sully-chat-dialog-choice`}>
                                    <div className="flex items-center gap-2 min-w-0">
                                        <span className={`text-xs font-bold ${isSelected ? 'text-primary-text' : 'text-slate-600'} sully-chat-dialog-item-title`}>{p.name}</span>
                                    </div>
                                    <div className="flex shrink-0 gap-2">
                                        <button onClick={(e) => { e.stopPropagation(); setSelectedPromptId(p.id); onEditPrompt(); }} className="relative before:absolute before:-inset-y-1.5 before:-left-1.5 before:right-0 before:content-[''] text-xs text-slate-600 px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 sully-chat-dialog-action">编辑/查看</button>
                                        {!p.id.startsWith('preset_') && (
                                            <button onClick={(e) => { e.stopPropagation(); onDeletePrompt(p.id); }} className="relative before:absolute before:-inset-y-2 before:-left-2 before:-right-2 before:content-[''] text-xs text-red-600 hover:text-red-700 px-2 py-1 rounded hover:bg-red-50 sully-chat-dialog-danger">×</button>
                                        )}
                                    </div>
                                </div>
                                );
                            })}
                        </div>
                        <button onClick={onCreatePrompt} className="mt-3 w-full py-2 text-xs font-bold text-primary-text border border-dashed border-primary/40 rounded-lg hover:bg-primary/5 sully-chat-dialog-action">+ 新建自定义提示词</button>
                    </div>
                    <div className="text-xs text-slate-500 bg-slate-50 p-3 rounded-xl leading-relaxed sully-chat-dialog-callout">
                        • <b>理性精炼</b>: 适合生成条理清晰的事件日志，便于 AI 长期记忆检索。<br/>
                        • <b>日记风格</b>: 适合生成第一人称的角色日记，更有代入感和情感色彩。<br/>
                        • 支持变量: <code>{'${dateStr}'}</code>, <code>{'${char.name}'}</code>, <code>{'${userProfile.name}'}</code>, <code>{'${rawLog}'}</code>
                    </div>
                </div>
            </Modal>

            {/* Prompt Editor Modal */}
            <Modal isOpen={modalType === 'prompt-editor'} chatDialog="archive-prompt" title="编辑提示词" onClose={() => setModalType('archive-settings')} footer={<button onClick={onSavePrompt} className={`${MODAL_PRIMARY_BUTTON_CLASS} sully-chat-dialog-primary`}>保存预设</button>}>
                <div className="space-y-3">
                    <input 
                        value={editingPrompt?.name || ''} 
                        onChange={e => setEditingPrompt((prev: any) => prev ? {...prev, name: e.target.value} : null)}
                        placeholder="预设名称"
                        className="w-full px-4 py-2 bg-slate-100 rounded-xl text-sm font-bold text-slate-700 outline-none focus:ring-2 focus:ring-primary/20 sully-chat-dialog-input"
                    />
                    <textarea 
                        value={editingPrompt?.content || ''} 
                        onChange={e => setEditingPrompt((prev: any) => prev ? {...prev, content: e.target.value} : null)}
                        className="w-full h-64 bg-slate-100 text-slate-800 placeholder:text-slate-400 rounded-xl p-3 text-xs font-mono resize-none focus:outline-none focus:ring-2 focus:ring-primary/20 leading-relaxed sully-chat-dialog-input"
                        placeholder="输入提示词内容..."
                    />
                </div>
            </Modal>

            {modalType === 'memory-line-calibration' && isMemoryPalaceEnabled && onWaterlineSaved && (
                <WaterlineCalibrationModal key={activeCharacter.id} charId={activeCharacter.id} name={activeCharacter.name}
                    messages={allHistoryMessages} onClose={() => setModalType('history-manager')} onSaved={onWaterlineSaved} />
            )}

            {/* History Manager Modal */}
            <Modal
                isOpen={modalType === 'history-manager'} chatDialog="context-range" title="AI 原文读取范围" onClose={() => setModalType('none')}
                footer={<button onClick={() => onSetHistoryStart(undefined)} className={`${MODAL_SECONDARY_BUTTON_CLASS} sully-chat-dialog-secondary`}>清除用户断点</button>}
            >
                <div className="space-y-2 max-h-[50vh] overflow-y-auto no-scrollbar p-1">
                    <p className="text-xs leading-relaxed text-slate-500 text-center mb-2 sully-chat-dialog-desc"><b>短按</b>记录 = 设置用户断点（仅可缩小范围） · <b>长按</b>普通消息 = 跳转查看原文。秘密小纸条在此查看，每张占一条上下文。</p>
                    <div className="grid gap-2 mb-2">
                        <div className="bg-violet-50 border border-violet-200 rounded-xl p-2.5 text-xs text-violet-800 leading-relaxed sully-chat-dialog-callout">
                            <b>紫色 · 记忆宫殿水位线</b>：此前消息已经处理，不会因调整上下文再次向量化。
                            {isMemoryPalaceEnabled && onWaterlineSaved && <details className="mt-1">
                                <summary className="relative before:absolute before:-top-3 before:-bottom-1 before:inset-x-0 before:content-[''] cursor-pointer sully-chat-dialog-action">高级工具</summary>
                                <button type="button" disabled={!historyLoaded} className="mt-1 py-1 font-bold underline disabled:opacity-40 sully-chat-dialog-action" onClick={() => {
                                    trackEvent('手动线校准', { 结果: '打开' });
                                    setModalType('memory-line-calibration');
                                }}>手动线校准</button>
                            </details>}
                        </div>
                        <div className="bg-orange-50 border border-orange-200 rounded-xl p-2.5 text-xs text-orange-800 leading-relaxed sully-chat-dialog-callout">
                            <b>橙色 · 最大范围起点</b>：由{contextRangeSnapshot?.mode === 'adaptive' ? (activeCharacter.contextFollowsMemoryPalaceHwm ? '记忆水位线' : '全自动记忆') : `拉杆 ${settingsContextLimit} 条`}决定，用户断点不能越过它读取更早内容。
                            {contextRangeSnapshot?.mode === 'adaptive' && !contextRangeSnapshot.maxRangeStartMessageId && ' 当前水位线后为 0 条，因此列表中没有额外橙色起点。'}
                        </div>
                        {contextRangeSnapshot?.userStartMessageId && (
                            <div className="bg-sky-50 border border-sky-200 rounded-xl p-2.5 text-xs text-sky-800 leading-relaxed sully-chat-dialog-callout">
                                <b>蓝色 · 用户断点</b>：只在最大范围内进一步隐藏更早原文；被移动中的最大范围越过后会自动失效。
                            </div>
                        )}
                    </div>
                    <div className="sticky top-0 bg-white/95 backdrop-blur-sm z-10 pb-1.5 -mx-1 px-1">
                        <input type="text" value={historyFloor} onChange={e => setHistoryFloor(e.target.value)}
                            aria-label="楼层" placeholder="填写楼层，如 #12345" autoComplete="off" className={`${FIELD_CLASS} sully-chat-dialog-input`} />
                        {historyLoaded && historyFloor.trim() && !floorTarget && <p role="status" className="px-1 pt-1.5 text-xs text-slate-500 sully-chat-dialog-note">未找到该楼层</p>}
                    </div>
                    {(() => {
                        const reversed = allHistoryMessages.slice().reverse();
                        const totalPages = Math.max(1, Math.ceil(reversed.length / HISTORY_PAGE_SIZE));
                        const pageMessages = reversed.slice(historyPage * HISTORY_PAGE_SIZE, (historyPage + 1) * HISTORY_PAGE_SIZE);
                        const hwm = contextRangeSnapshot?.hwm || 0;
                        const maxCut = contextRangeSnapshot?.maxRangeStartMessageId;
                        const userCut = contextRangeSnapshot?.userStartMessageId;
                        const effectiveCut = contextRangeSnapshot?.effectiveStartMessageId;
                        return (<>
                            {reversed.length === 0 && (
                                <div className="text-xs text-slate-500 text-center py-4 sully-chat-dialog-note">暂无历史消息</div>
                            )}
                            {reversed.length > HISTORY_PAGE_SIZE && (
                                <div className="flex items-center justify-between px-1 py-1">
                                    <button onClick={() => setHistoryPage(p => Math.max(0, p - 1))} disabled={historyPage === 0} className={`px-3 py-1 text-xs rounded-lg ${historyPage === 0 ? 'text-slate-300' : 'text-primary-text hover:bg-primary/10'} sully-chat-dialog-action`}>上一页</button>
                                    <span className="text-xs text-slate-500 sully-chat-dialog-note">{historyPage + 1} / {totalPages}（共 {reversed.length} 条）</span>
                                    <button onClick={() => setHistoryPage(p => Math.min(totalPages - 1, p + 1))} disabled={historyPage >= totalPages - 1} className={`px-3 py-1 text-xs rounded-lg ${historyPage >= totalPages - 1 ? 'text-slate-300' : 'text-primary-text hover:bg-primary/10'} sully-chat-dialog-action`}>下一页</button>
                                </div>
                            )}
                            {pageMessages.map(m => {
                                const isWatermark = hwm === m.id;
                                const isMaxStart = maxCut === m.id;
                                const isUserStart = userCut === m.id;
                                const isHidden = !!(effectiveCut && m.id < effectiveCut);
                                const isVectorized = hwm > 0 && m.id <= hwm;
                                const cls = isUserStart
                                    ? 'bg-sky-50 border-sky-300 ring-1 ring-sky-300'
                                    : isMaxStart
                                        ? 'bg-orange-50 border-orange-300 ring-1 ring-orange-300'
                                        : isWatermark
                                            ? 'bg-violet-50 border-violet-300 ring-1 ring-violet-300'
                                            : isHidden
                                                ? 'bg-slate-50 border-slate-100 opacity-55'
                                                : 'bg-white border-slate-100 hover:bg-slate-50';
                                const contentClass = isHidden ? 'text-slate-400 line-through decoration-slate-300/70' : 'text-slate-500';
                                return (
                                    <div
                                        key={m.id}
                                        id={`history-msg-${m.id}`}
                                        onClick={() => handleHistoryItemClick(m.id)}
                                        onPointerDown={() => startHistoryLongPress(m.id)}
                                        onPointerUp={cancelHistoryLongPress}
                                        onPointerLeave={cancelHistoryLongPress}
                                        onPointerCancel={cancelHistoryLongPress}
                                        onContextMenu={(e) => e.preventDefault()}
                                        className={`p-3 rounded-xl border cursor-pointer text-xs flex gap-2 items-start transition-colors select-none ${cls} ${locatedFloor === m.id ? 'outline outline-2 outline-yellow-400' : ''} sully-chat-dialog-item`}
                                    >
                                        <div className="shrink-0 pt-0.5 text-slate-500"><span className="block font-mono whitespace-nowrap sully-chat-dialog-time">[{new Date(m.timestamp).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}]</span><span className="block text-[11px] text-slate-500 tabular-nums sully-chat-dialog-note">{formatChatFloor(m.id)}</span></div>
                                        <div className="flex-1 min-w-0">
                                            <div className="font-bold text-slate-600 mb-0.5 sully-chat-dialog-item-title">{m.type === 'secret_note' ? `${activeCharacter.name} · ${m.metadata?.source === 'home' ? '3D 小屋' : '聊天'}` : m.role === 'user' ? '我' : activeCharacter.name}</div>
                                            {m.type === 'secret_note' ? <SecretNote text={m.content}/> : <div className={`truncate ${contentClass} sully-chat-dialog-item-desc`}>{readableChatMessageText(m)}</div>}
                                        </div>
                                        <div className="flex flex-wrap justify-end gap-1 max-w-[42%]">
                                            {isWatermark && <span className="text-violet-600 font-bold text-[11px] bg-white px-1.5 rounded-full border border-violet-200 sully-chat-dialog-badge">水位线</span>}
                                            {isMaxStart && <span className="text-orange-700 font-bold text-[11px] bg-white px-1.5 rounded-full border border-orange-200 sully-chat-dialog-badge">最大范围</span>}
                                            {isUserStart && <span className="text-sky-700 font-bold text-[11px] bg-white px-1.5 rounded-full border border-sky-200 sully-chat-dialog-badge">用户断点</span>}
                                            {!isWatermark && !isMaxStart && !isUserStart && isHidden && <span className="text-slate-500 font-bold text-[11px] bg-white px-1.5 rounded-full border border-slate-200 sully-chat-dialog-badge">AI 不读原文</span>}
                                            {!isWatermark && !isMaxStart && !isUserStart && isVectorized && !isHidden && <span className="text-violet-600 font-bold text-[11px] bg-white px-1.5 rounded-full border border-violet-100 sully-chat-dialog-badge">已向量化</span>}
                                        </div>
                                    </div>
                                );
                            })}
                            {reversed.length > HISTORY_PAGE_SIZE && (
                                <div className="flex items-center justify-center px-1 pt-2">
                                    <span className="text-xs text-slate-500 sully-chat-dialog-note">{historyPage + 1} / {totalPages}</span>
                                </div>
                            )}
                        </>);
                    })()}
                </div>
            </Modal>

            <Modal isOpen={modalType === 'message-options'} chatDialog="message-options" title="消息操作" onClose={() => setModalType('none')}>
                <div className="space-y-3">
                    {onCalibrateTurn && <button onClick={onCalibrateTurn} className="w-full py-3 bg-primary/10 text-primary-text font-medium rounded-2xl sully-chat-dialog-item" data-chat-dialog-item="calibrate">对话校准</button>}
                    {compactHome?<button className="w-full py-3 rounded-2xl bg-amber-50 text-amber-800 sully-chat-dialog-item" data-chat-dialog-item="favorite" onClick={()=>{onToggleMessageFavorite?.();setModalType('none');}}>{messageFavorited?'取消收藏':'收藏此消息'}</button>:<>
                    <button onClick={onEnterSelectionMode} className="w-full py-3 bg-slate-50 text-slate-700 font-medium rounded-2xl active:bg-slate-100 transition-colors flex items-center justify-center gap-2 sully-chat-dialog-item" data-chat-dialog-item="select">
                        多选 / 批量删除
                    </button>
                    <button onClick={onReplyMessage} className="w-full py-3 bg-slate-50 text-slate-700 font-medium rounded-2xl active:bg-slate-100 transition-colors flex items-center justify-center gap-2 sully-chat-dialog-item" data-chat-dialog-item="reply">
                        引用 / 回复
                    </button>
                    {selectedMessage?.type === 'text' && (
                        <button onClick={onEditMessageStart} className="w-full py-3 bg-slate-50 text-slate-700 font-medium rounded-2xl active:bg-slate-100 transition-colors flex items-center justify-center gap-2 sully-chat-dialog-item" data-chat-dialog-item="edit">
                            编辑内容
                        </button>
                    )}
                    {selectedMessage?.type === 'text' && (
                        <button onClick={onCopyMessage} className="w-full py-3 bg-slate-50 text-slate-700 font-medium rounded-2xl active:bg-slate-100 transition-colors flex items-center justify-center gap-2 sully-chat-dialog-item" data-chat-dialog-item="copy">
                            复制文字
                        </button>
                    )}
                    {selectedMessage && onToggleMessageFavorite && (
                        <button onClick={() => { onToggleMessageFavorite(); setModalType('none'); }} className={`w-full py-3 font-medium rounded-2xl transition-colors flex items-center justify-center gap-2 ${messageFavorited ? 'bg-slate-50 text-primary-text active:bg-slate-100' : 'bg-slate-50 text-slate-700 active:bg-slate-100'} sully-chat-dialog-item`} data-chat-dialog-item="favorite">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill={messageFavorited ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.5} className="w-4 h-4 sully-chat-dialog-icon"><path strokeLinecap="round" strokeLinejoin="round" d="m11.48 3.499-2.13 4.316-4.763.692c-.963.14-1.348 1.323-.651 2.002l3.447 3.36-.814 4.744c-.165.96.842 1.691 1.703 1.238L12.532 17.6l4.26 2.24c.862.453 1.869-.278 1.704-1.238l-.814-4.744 3.447-3.36c.697-.679.312-1.862-.651-2.002l-4.763-.692-2.13-4.316c-.43-.873-1.675-.873-2.105.011Z" /></svg>
                            {messageFavorited
                                ? (selectedMessage.type === 'image' ? '取消收藏图片' : '取消收藏聊天消息')
                                : (selectedMessage.type === 'image' ? '收藏图片' : '收藏聊天消息')}
                        </button>
                    )}
                    {voiceAvailable && selectedMessage?.role === 'assistant' && selectedMessage?.type === 'text' && onGenerateVoice && (
                        <button onClick={() => { onGenerateVoice(); setModalType('none'); }} className="w-full py-3 bg-slate-50 text-slate-700 font-medium rounded-2xl active:bg-slate-100 transition-colors flex items-center justify-center gap-2 sully-chat-dialog-item" data-chat-dialog-item="make-voice">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4 sully-chat-dialog-icon"><path strokeLinecap="round" strokeLinejoin="round" d="M19.114 5.636a9 9 0 0 1 0 12.728M16.463 8.288a5.25 5.25 0 0 1 0 7.424M6.75 8.25l4.72-4.72a.75.75 0 0 1 1.28.53v15.88a.75.75 0 0 1-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.009 9.009 0 0 1 2.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75Z" /></svg>
                            转换语音
                        </button>
                    )}
                    {voiceDownloadable && onDownloadVoice && (
                        <button onClick={() => { onDownloadVoice(); setModalType('none'); }} className="w-full py-3 bg-slate-50 text-slate-700 font-medium rounded-2xl active:bg-slate-100 transition-colors flex items-center justify-center gap-2 sully-chat-dialog-item" data-chat-dialog-item="download-voice">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4 sully-chat-dialog-icon"><path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" /></svg>
                            下载语音
                        </button>
                    )}
                    {voiceCollectable && (selectedMessage?.role === 'assistant' || selectedMessage?.metadata?.userVoice === 'recorded') && onToggleVoiceFavorite && (
                        <button onClick={() => { onToggleVoiceFavorite(); setModalType('none'); }} className={`w-full py-3 font-medium rounded-2xl transition-colors flex items-center justify-center gap-2 ${voiceFavorited ? 'bg-slate-50 text-primary-text active:bg-slate-100' : 'bg-slate-50 text-slate-700 active:bg-slate-100'} sully-chat-dialog-item`} data-chat-dialog-item="favorite-voice">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill={voiceFavorited ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.5} className="w-4 h-4 sully-chat-dialog-icon"><path strokeLinecap="round" strokeLinejoin="round" d="m11.48 3.499-2.13 4.316-4.763.692c-.963.14-1.348 1.323-.651 2.002l3.447 3.36-.814 4.744c-.165.96.842 1.691 1.703 1.238L12.532 17.6l4.26 2.24c.862.453 1.869-.278 1.704-1.238l-.814-4.744 3.447-3.36c.697-.679.312-1.862-.651-2.002l-4.763-.692-2.13-4.316c-.43-.873-1.675-.873-2.105.011Z" /></svg>
                            {voiceFavorited ? '取消收藏语音' : '收藏语音'}
                        </button>
                    )}
                    <button onClick={onDeleteMessage} className="w-full py-3 bg-red-50 text-red-500 font-medium rounded-2xl active:bg-red-100 transition-colors flex items-center justify-center gap-2 sully-chat-dialog-item" data-chat-dialog-item="delete">
                        删除消息
                    </button>
                </>}</div>
            </Modal>
            
             <Modal
                isOpen={modalType === 'delete-emoji'} chatDialog="delete-emoji" title="删除表情包" onClose={() => setModalType('none')}
                footer={<button onClick={onDeleteEmoji} className={`${MODAL_DANGER_BUTTON_CLASS} sully-chat-dialog-danger`}>删除</button>}
            >
                <div className="flex flex-col items-center gap-4 py-2">
                    {Array.isArray(selectedEmoji) ? (
                        <div className="flex flex-wrap justify-center gap-2 max-h-48 overflow-y-auto no-scrollbar w-full px-2">
                            {selectedEmoji.map((e: any, idx: number) => (
                                <EmojiImage key={idx} value={e.url} className="w-16 h-16 object-contain rounded-xl border border-slate-200 sully-chat-dialog-image" />
                            ))}
                        </div>
                    ) : (
                        selectedEmoji && <EmojiImage value={selectedEmoji.url} className="w-24 h-24 object-contain rounded-xl border sully-chat-dialog-image" />
                    )}
                    <p className="text-center text-sm text-slate-500 sully-chat-dialog-desc">
                        {Array.isArray(selectedEmoji) ? `确定要删除选中的 ${selectedEmoji.length} 个表情包吗？` : "确定要删除此表情包吗？"}
                    </p>
                </div>
            </Modal>

            {/* Emoji Options Modal (shown on long-press) */}
            <Modal isOpen={modalType === 'emoji-options'} chatDialog="emoji-options" title="表情包操作" onClose={() => setModalType('none')}>
                <div className="flex flex-col items-center gap-4 py-1">
                    {selectedEmoji && !Array.isArray(selectedEmoji) && (
                        <div className="flex flex-col items-center gap-2">
                            <EmojiImage value={selectedEmoji.url} className="w-20 h-20 object-contain rounded-xl border border-slate-200 sully-chat-dialog-image" />
                            <span className="text-sm font-medium text-slate-600 max-w-[12rem] truncate sully-chat-dialog-item-title">{selectedEmoji.name}</span>
                        </div>
                    )}
                    <div className="w-full space-y-3">
                        <button
                            onClick={() => { if (selectedEmoji && !Array.isArray(selectedEmoji)) setNewEmojiName(selectedEmoji.name); setModalType('rename-emoji'); }}
                            className="w-full py-3 bg-slate-50 text-slate-700 font-medium rounded-2xl active:bg-slate-100 transition-colors flex items-center justify-center gap-2 sully-chat-dialog-item" data-chat-dialog-item="rename"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5 sully-chat-dialog-icon">
                                <path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125" />
                            </svg>
                            修改名称
                        </button>
                        <button
                            onClick={() => setModalType('delete-emoji')}
                            className="w-full py-3 bg-red-50 text-red-500 font-medium rounded-2xl active:bg-red-100 transition-colors flex items-center justify-center gap-2 sully-chat-dialog-item" data-chat-dialog-item="delete"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5 sully-chat-dialog-icon">
                                <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
                            </svg>
                            删除
                        </button>
                    </div>
                </div>
            </Modal>

            {/* Rename Emoji Modal */}
            <Modal
                isOpen={modalType === 'rename-emoji'} chatDialog="rename-emoji" title="修改表情包名称" onClose={() => setModalType('none')}
                footer={<button onClick={onRenameEmoji} className={`${MODAL_PRIMARY_BUTTON_CLASS} sully-chat-dialog-primary`}>保存</button>}
            >
                <input
                    value={newEmojiName}
                    onChange={e => setNewEmojiName(e.target.value)}
                    placeholder="输入表情包名称..."
                    className="w-full bg-slate-100 rounded-2xl px-5 py-4 text-base font-bold focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all text-slate-700 sully-chat-dialog-input"
                    autoFocus
                />
            </Modal>

            {/* Delete Category Modal */}
            <Modal
                isOpen={modalType === 'delete-category'} chatDialog="delete-category" title="删除分类" onClose={() => setModalType('none')}
                footer={<button onClick={onDeleteCategory} className={`${MODAL_DANGER_BUTTON_CLASS} sully-chat-dialog-danger`}>删除</button>}
            >
                <div className="py-4 text-center">
                    <p className="text-sm text-slate-600 sully-chat-dialog-desc">确定要删除分类 <br/><span className="font-bold">"{selectedCategory?.name}"</span> 吗？</p>
                    <p className="text-xs text-red-600 mt-2 sully-chat-dialog-note">注意：分类下的所有表情也将被删除！</p>
                </div>
            </Modal>

            <Modal isOpen={modalType === 'rename-category'} chatDialog="rename-category" title="重命名分类" onClose={() => setModalType('none')}
                footer={<button onClick={onRenameCategory} className={`${MODAL_PRIMARY_BUTTON_CLASS} sully-chat-dialog-primary`}>保存</button>}>
                <input value={newCategoryName} onChange={e => setNewCategoryName(e.target.value)} placeholder="输入分类名称" autoFocus className="w-full p-3 bg-slate-50 text-slate-800 placeholder:text-slate-400 rounded-xl sully-chat-dialog-input" />
            </Modal>
            {/* Category Options Modal (shown on long-press) */}
            <Modal isOpen={modalType === 'category-options'} chatDialog="category-options" title="分类操作" onClose={() => setModalType('none')}>
                <div className="space-y-3">
                    <button onClick={onDownloadCategory} className="w-full py-3 bg-slate-50 text-slate-700 rounded-2xl sully-chat-dialog-item" data-chat-dialog-item="export">导出整个分类</button>
                    {selectedCategory && !selectedCategory.isSystem && selectedCategory.id !== 'default' && <button onClick={() => { setNewCategoryName(selectedCategory.name); setModalType('rename-category'); }} className="w-full py-3 bg-slate-50 text-slate-700 rounded-2xl sully-chat-dialog-item" data-chat-dialog-item="rename">重命名分类</button>}
                    <button onClick={openVisibilityModal} className="w-full py-3 bg-slate-50 text-slate-700 font-medium rounded-2xl active:bg-slate-100 transition-colors flex items-center justify-center gap-2 sully-chat-dialog-item" data-chat-dialog-item="visibility">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5 sully-chat-dialog-icon">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z" />
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
                        </svg>
                        设置可见角色
                    </button>
                    {selectedCategory && !selectedCategory.isSystem && selectedCategory.id !== 'default' && (
                        <button onClick={() => setModalType('delete-category')} className="w-full py-3 bg-red-50 text-red-500 font-medium rounded-2xl active:bg-red-100 transition-colors flex items-center justify-center gap-2 sully-chat-dialog-item" data-chat-dialog-item="delete">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5 sully-chat-dialog-icon">
                                <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
                            </svg>
                            删除分类
                        </button>
                    )}
                </div>
            </Modal>

            {/* Category Visibility Modal */}
            <Modal
                isOpen={modalType === 'category-visibility'} chatDialog="category-visibility" title={`"${selectedCategory?.name}" 可见角色`} onClose={() => setModalType('none')}
                footer={<button onClick={handleSaveVisibility} className={`${MODAL_PRIMARY_BUTTON_CLASS} sully-chat-dialog-primary`}>保存设置</button>}
            >
                <div className="space-y-3">
                    <p className="text-xs text-slate-500 leading-relaxed sully-chat-dialog-desc">
                        选择哪些角色可以使用此表情分组。不勾选任何角色表示所有角色均可使用。
                    </p>
                    <div className="space-y-2 max-h-[40vh] overflow-y-auto no-scrollbar">
                        {allCharacters.map(c => (
                            <div
                                key={c.id}
                                onClick={() => toggleVisibilityChar(c.id)}
                                data-selected={visibilitySelection.has(c.id) || undefined} className={`flex items-center gap-3 p-3 rounded-2xl border cursor-pointer transition-all ${visibilitySelection.has(c.id) ? 'bg-primary/5 border-primary/30' : 'bg-white border-slate-100 hover:bg-slate-50'} sully-chat-dialog-item`}
                            >
                                <div data-selected={visibilitySelection.has(c.id) || undefined} className={`w-5 h-5 rounded-full border flex items-center justify-center transition-colors shrink-0 ${visibilitySelection.has(c.id) ? 'bg-primary-fill border-primary-fill' : 'bg-slate-100 border-slate-300'} sully-chat-dialog-check`}>
                                    {visibilitySelection.has(c.id) && <svg className="w-3 h-3 text-on-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>}
                                </div>
                                <TokenImg value={c.avatar} className="w-9 h-9 rounded-xl object-cover sully-chat-dialog-avatar" />
                                <div className="flex-1 min-w-0">
                                    <div className="font-bold text-sm text-slate-700 sully-chat-dialog-item-title">{c.name}</div>
                                    <div className="text-[11px] text-slate-500 truncate sully-chat-dialog-item-desc">{c.description}</div>
                                </div>
                            </div>
                        ))}
                    </div>
                    {visibilitySelection.size > 0 && (
                        <div className="text-xs text-center text-slate-500 bg-slate-50 rounded-lg py-2 sully-chat-dialog-callout">
                            已选 <span className="font-bold text-primary-text sully-chat-dialog-value">{visibilitySelection.size}</span> 个角色可使用此分组
                        </div>
                    )}
                </div>
            </Modal>

            <Modal
                isOpen={modalType === 'edit-message'} chatDialog="edit-message" title="编辑内容" onClose={() => setModalType('none')}
                footer={<button onClick={onConfirmEditMessage} className={`${MODAL_PRIMARY_BUTTON_CLASS} sully-chat-dialog-primary`}>保存</button>}
            >
                <textarea
                    value={editContent}
                    onChange={e => setEditContent(e.target.value)}
                    className="w-full h-32 bg-slate-100 text-slate-800 rounded-2xl p-4 resize-none focus:ring-1 focus:ring-primary/20 transition-all text-sm leading-relaxed sully-chat-dialog-input"
                />
            </Modal>

            {/* Schedule Modal */}
            <Modal
                isOpen={modalType === 'schedule'} chatDialog="schedule" title={`${activeCharacter?.name || '角色'}の日程/情绪`} onClose={() => setModalType('none')}
            >
                <div>
                    {/* 总开关：关闭时不调副 API、不生成日程、不注入情绪 buff */}
                    {onToggleScheduleFeature && (
                        <div className="mb-4 bg-slate-50 border border-slate-200 rounded-2xl p-3 sully-chat-dialog-item">
                            <div className="flex items-center justify-between">
                                <div className="flex-1 min-w-0 pr-3">
                                    <p className="text-xs font-bold text-slate-700 sully-chat-dialog-item-title">日程与情绪 Buff</p>
                                    <p className="text-xs text-slate-500 leading-relaxed mt-0.5 sully-chat-dialog-item-desc">
                                        {isScheduleFeatureEnabled
                                            ? '已开启：角色会有今日日程，并在聊天中带上当下情绪。'
                                            : '已关闭：不调用副 API，不生成日程，不注入情绪 buff。'}
                                    </p>
                                </div>
                                <Switch
                                    checked={!!isScheduleFeatureEnabled}
                                    onChange={onToggleScheduleFeature}
                                    aria-label="切换日程与情绪总开关" className="sully-chat-dialog-switch"
                                />
                            </div>
                        </div>
                    )}

                    {isScheduleFeatureEnabled && (
                        <>
                            {/* Schedule Style Selector */}
                            {onScheduleStyleChange && (
                                <div className="mb-4">
                                    {!activeCharacter?.scheduleStyle && (
                                        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 mb-3 sully-chat-dialog-callout">
                                            <p className="text-xs text-amber-700 font-bold mb-1 sully-chat-dialog-section-title">请选择日程风格</p>
                                            <p className="text-xs text-amber-700 leading-relaxed sully-chat-dialog-desc">
                                                不同风格会影响角色的内心独白生成方式。{!isScheduleManual(activeCharacter) && '选择后会自动重新生成今日日程。'}
                                            </p>
                                        </div>
                                    )}
                                    <div className="flex gap-2">
                                        <button
                                            onClick={() => onScheduleStyleChange('lifestyle')}
                                            disabled={isScheduleGenerating || isReplyHoldingSchedule}
                                            data-selected={(activeCharacter?.scheduleStyle || 'lifestyle') === 'lifestyle' || undefined} className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all border ${
                                                (activeCharacter?.scheduleStyle || 'lifestyle') === 'lifestyle'
                                                    ? 'bg-primary/10 border-primary/40 text-primary-text'
                                                    : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
                                            } sully-chat-dialog-choice`}
                                        >
                                            <span className="block text-sm mb-0.5 sully-chat-dialog-item-title">生活系</span>
                                            <span className="block break-keep text-xs font-normal sully-chat-dialog-item-desc">虚构日常 · 跑步做饭逛街</span>
                                        </button>
                                        <button
                                            onClick={() => onScheduleStyleChange('mindful')}
                                            disabled={isScheduleGenerating || isReplyHoldingSchedule}
                                            data-selected={activeCharacter?.scheduleStyle === 'mindful' || undefined} className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all border ${
                                                activeCharacter?.scheduleStyle === 'mindful'
                                                    ? 'bg-primary/10 border-primary/40 text-primary-text'
                                                    : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
                                            } sully-chat-dialog-choice`}
                                        >
                                            <span className="block text-sm mb-0.5 sully-chat-dialog-item-title">意识系</span>
                                            <span className="block break-keep text-xs font-normal sully-chat-dialog-item-desc">真实内心 · 不虚构不说谎</span>
                                        </button>
                                    </div>
                                </div>
                            )}

                            {onScheduleModeChange && (
                                <div className="mb-4">
                                    <p className="mb-1.5 text-xs font-bold text-slate-700 sully-chat-dialog-label">生成方式</p>
                                    <SegmentedControl
                                        className="sully-chat-dialog-choice-group" optionClassName="sully-chat-dialog-choice"
                                        aria-label="日程生成方式"
                                        options={[{ value: 'auto', label: '自动' }, { value: 'manual', label: '手动' }]}
                                        value={isScheduleManual(activeCharacter) ? 'manual' : 'auto'}
                                        onChange={onScheduleModeChange}
                                    />
                                    {!isScheduleManual(activeCharacter) && (
                                        <p className="mt-1.5 text-xs text-slate-500 leading-relaxed sully-chat-dialog-note">进入聊天时，若当天暂无日程则生成一次。</p>
                                    )}
                                </div>
                            )}

                            {scheduleGeneration && (scheduleGeneration.running || scheduleGeneration.failure) && (
                                <GenerationStatus generation={scheduleGeneration} onRetry={onScheduleReroll} layout={scheduleGeneration.running ? 'inline' : 'block'} className="mb-3 sully-chat-generation" />
                            )}
                            <ScheduleCard
                                schedule={scheduleData || null}
                                character={activeCharacter}
                                compact={false}
                                onAdd={onScheduleAdd}
                                onEdit={onScheduleEdit}
                                onDelete={onScheduleDelete}
                                onReroll={onScheduleReroll}
                                onCoverImageChange={onScheduleCoverChange}
                                onPlayTheater={onPlayTheater}
                                isGenerating={isScheduleGenerating}
                                locked={isScheduleGenerating || isReplyHoldingSchedule}
                            />
                            <p className="text-xs text-slate-500 text-center mt-3 leading-relaxed sully-chat-dialog-note">
                                {isScheduleGenerating ? '生成期间无法修改日程' : isReplyHoldingSchedule ? '角色回复期间无法修改日程' : '点击日程项可编辑 · 长按可删除'}
                            </p>

                            {/* 情绪 / 意识流 API — 与日程强制同步 */}
                            {activeCharacter && onSaveEmotion && onClearBuffs && (
                                <EmotionSettingsPanel
                                    char={activeCharacter}
                                    onSave={onSaveEmotion}
                                    onClearBuffs={onClearBuffs}
                                />
                            )}
                        </>
                    )}
                </div>
            </Modal>
        </>
    );
};

export default ChatModals;
