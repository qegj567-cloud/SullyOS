import BackupProgressDialog from '../components/settings/BackupProgressDialog';
import DatabaseRescue from '../components/DatabaseRescue';
import { isLargeValueReadError } from '../utils/indexedDbRead';
import type { RescueExportOptions } from '../utils/userSpaceBackup';
import AutoBackupSettings from '../components/settings/AutoBackupSettings';
import { isAutoBackupSupported } from '../utils/autoBackup';
import { ApiInput, ApiTextarea, ApiSecretInput } from '../components/settings/ApiInput';
import { listUserSpaces } from '../utils/userSpaces';
import { errorDetails } from '../utils/errorSelfCheck';
import { BackupMissingAssetsNotice } from '../components/BackupMissingAssetsNotice';
import type { BackupMissingAsset } from '../utils/backupMissingAssets';
import { backupErrorForLog, BackupImportCancelledError, isBackupImportCancelled, restoreFailureReason } from '../utils/backupImportPolicy';
import { readRememberedBeautyAuthor, type BeautyAuthorConflict } from '../utils/beautyAuthorBackup';
import type { BackupRestorePlan, CharacterChange } from '../utils/backupRestorePlan';
import { readBackupPreferences, updateBackupPreferences } from '../utils/backupPreferences';
import {CharacterWeatherCities} from '../components/settings/CharacterAwarenessSettings';
import {cleanCharacterWeatherCities} from '../utils/characterWeather';
import NavigationBallSettings from '../components/settings/NavigationBallSettings';
import AmsgTabBar from '../components/settings/AmsgTabBar';
import '../components/settings/amsgSettings.css';
import { settingsShortcutSection } from '../utils/floatingSettings';
import { FloatingSettingsContext, requestSettingsFocus, useSettingsFocus } from '../utils/settingsNavigation';
import ApiSlotEditor from '../components/settings/ApiSlotEditor';
import VoiceProviderCards from '../components/settings/VoiceProviderCards';
import VoicePromptEditor from '../components/settings/VoicePromptEditor';
import DialogueApiFields from '../components/settings/DialogueApiFields';
import DemoModelRow from '../components/settings/DemoModelRow';
import { pickDialogueApi } from '../utils/characterApi';
import { isVisionApiReady } from '../utils/visionApi';
import { llmApiType, normalizeLlmBaseUrl, type LlmApiType } from '../utils/llmEndpoint';
import { fetchLlm } from '../utils/anthropicApi';
import ModelPicker from '../components/settings/ModelPicker';
import { buildModelPickerView } from '../utils/modelPickerView';

import { useFirstUseGuideStep } from '../utils/firstUseGuide';
import React, { useState, useRef, useEffect, useMemo, useCallback, useSyncExternalStore } from 'react';
import { useOS } from '../context/OSContext';
import { useOSStatus } from '../context/osStatus';
import { Capacitor } from '@capacitor/core';
import { extractContent, safeResponseJson } from '../utils/safeApi';
import { extractModelIds, normalizeModelIds } from '../utils/modelList';
import { shareOrDownloadBlob } from '../utils/shareExport';
import { rememberRevertedStyle, systemCssText } from '../utils/systemStyleState';
import { releaseBackupBlob } from '../utils/backupArchive';
import { isAnalyticsConfigured, isAnalyticsEnabled, setAnalyticsEnabled, trackEvent } from '../utils/analytics';
import { isUsageReminderEnabled, setUsageReminderEnabled } from '../utils/usageReminder';
import { ProviderConsentList } from '../components/os/ProviderConsentCard';
import '../components/settings/realtimeSettings.css';
import SettingsDetailPage from '../components/settings/SettingsDetailPage';
import Modal, { MODAL_DANGER_BUTTON_CLASS, MODAL_PRIMARY_BUTTON_CLASS } from '../components/os/Modal';
import BackButton from '../components/os/BackButton';
import Switch from '../components/os/Switch';
import Checkbox from '../components/os/Checkbox';
import SegmentedControl from '../components/os/SegmentedControl';
import { FIELD_CLASS, FIELD_LABEL_CLASS, FIELD_HELP_CLASS, SECTION_HEADING_CLASS, COLLAPSE_ROW_CLASS } from '../components/os/fieldStyles';
import ChoiceMark from '../components/settings/ChoiceMark';
import SpeechModelField from '../components/settings/SpeechModelField';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import UserHolidaySettings from '../components/settings/UserHolidaySettings';
import UserLocationSettings, { awarenessSections, USER_LOCATION_PAGE_TITLES, getUserLocationParentPage, type UserLocationSettingsPage } from '../components/settings/UserLocationSettings';
import { useLocalBackHandler } from '../hooks/useLocalBackHandler';
import { ActiveMsgSettingsEntry, ActiveMsgSettingsPages, type AmsgSettingsPage } from '../components/settings/ActiveMsgSettings';
import { loadUserLocationConfig, type UserLocationConfig } from '../utils/userLocationPrivacy';
import { saveUserLocationConfig } from '../utils/userLocation';
import { consumeHolidaySettings, hasHolidaySettingsRequest, type UserHolidayConfig } from '../utils/userHolidays';
import { NotionManager, FeishuManager, RealtimeContextManager } from '../utils/realtimeContext';
import { normalizeFreeWeatherSource } from '../utils/realtimeWorldCore';
import WeatherSourceSettings from '../components/settings/WeatherSourceSettings';
import { XhsMcpClient } from '../utils/xhsMcpClient';
import { describeLiteTest, reportXhsFailure } from '../utils/xhsShareRead';
import { classifyXhsFailure } from '../utils/xhsDiagnostics';
import { resolveXhsDeploymentMode } from '../utils/xhsMcpConfig';
import { IS_IOS_PACKAGE, IS_PACKAGED_APP, packageHas } from '../utils/iosPackage';
import { getMcdToken, setMcdToken as saveMcdToken, isMcdEnabled, setMcdEnabled as saveMcdEnabled, testMcdConnection, resetMcdSession } from '../utils/mcdMcpClient';
import { getLuckinToken, setLuckinToken as saveLuckinToken, isLuckinEnabled, setLuckinEnabled as saveLuckinEnabled, testLuckinConnection, resetLuckinSession } from '../utils/luckinMcpClient';
import { consumeProxyWorkerSettingsFocus, getProxyWorkerUrl, setProxyWorkerUrl, DEFAULT_PROXY_WORKER } from '../utils/proxyWorker';
import { VOICE_ACTING_GUIDE } from '../utils/minimaxTts';
import { DEFAULT_FISH_MODEL, FISH_S3_VOICE_ACTING_GUIDE, FISH_VOICE_ACTING_GUIDE, fishS3DirectionsActive, isFishS3Model } from '../utils/fishAudioTts';
import { DoubaoSpeechSettings, useDoubaoSpeechDraft } from '../components/settings/DoubaoSpeechSettings';
import { COMPANION_VIDEO_PROVIDERS, videoProfilePatch, type CompanionVideoProvider } from '../utils/companion/videoProviders';
import { CompanionVideoSettings } from '../components/companion/CompanionVideoSettings';
import DecisionModelSettings from '../components/settings/DecisionModelSettings';
import { FishVoiceTest } from '../components/companion/FishVoiceTest';
import {
    DEFAULT_ELEVENLABS_MODEL,
    getElevenLabsVoiceActingGuide,
    isElevenLabsV4Model,
} from '../utils/elevenLabsTts';
import { getDateVoiceGuide } from '../utils/datePrompts';
import { Sun, Newspaper, NotePencil, Notebook, Book, ForkKnife, Coffee, PlugsConnected, CaretDown } from '@phosphor-icons/react';
import { loadMcpServers } from '../utils/mcpClient';
import { syncAmsgToolConfig, syncAmsgToolConfigAndPrompts } from '../utils/amsgStateSync';
import { useCommitApiConfig } from '../hooks/useCommitApiConfig';
import { ActiveMsgClient } from '../utils/activeMsgClient';
import { ActiveMsgStore } from '../utils/activeMsgStore';
import {
    AMSG_CRON_TRIGGER_EVENT,
    AMSG_GLOBAL_CONFIG_EVENT,
    isAmsg2GloballyEnabled,
    isAmsg2WorkerActive,
    isCloudCronPaused,
} from '../utils/amsgGlobalGate';
import { flushAmsg2AfterReenable, setAmsg2GlobalEnabled } from '../utils/amsgGlobalSwitch';
import VersionInfo from '../components/settings/VersionInfo';
import LegalAboutLinks from '../components/legal/LegalAboutLinks';
import { SelfHarmHelpSection } from '../components/chat/SelfHarmNoticeCard';
import Amsg2RescueGuidePage from '../components/Amsg2RescueGuidePage';
import { createPortal } from 'react-dom';
import DevDebugAboutRow from '../components/settings/DevDebugAboutRow';
import SullySupportEntry, { SupportIcon } from '../components/settings/SullySupportEntry';
import ApiCallLogModal from '../components/settings/ApiCallLogModal';
import AppLockSettingsSection from '../components/settings/AppLockSettingsSection';
import RelaySettingsSection from '../components/settings/RelaySettings';
import WebCacheControl from '../components/settings/WebCacheControl';
import McpConnectionConsole from '../components/settings/McpConnectionConsole';
import { DB } from '../utils/db';
import { getBackupReminderState, markBackupDone, setBackupReminderIntervalDays, subscribeToBackupDone, daysSinceLastBackup, BACKUP_REMINDER_MIN_DAYS, BACKUP_REMINDER_MAX_DAYS } from '../utils/backupReminder';
import {
    createAvatarModelBackup,
    getAvatarModelBackupInventory,
    restoreAvatarModelBackup,
    type AvatarModelBackupInventory,
    type AvatarModelBackupProgress,
} from '../utils/avatarModelBackup';
import { normalizeApiBaseUrl, normalizeApiCredential, normalizeApiModel } from '../utils/apiConfigNormalize';
import { configFromPreset, findActivePresetId, presetDiffersFromConfig, type PresetSwitchPatch } from '../utils/apiPresetSwitch';
import type { APIConfig, CharacterProfile, TtsProvider, SttProvider } from '../types';
import { AppID } from '../types';
import { appShortcutLaunch } from '../utils/appShortcutLaunch';
import {
    STT_PROVIDER_OPTIONS,
      isSttProviderConfigured,
    resolveSttProvider,
    getSttProviderLabel,
} from '../utils/speechToText';
import { describeImageWithVisionApi, VISION_API_TEST_IMAGE_DATA_URL, visionApiConfigFromPreset } from '../utils/visionApi';
import {
    FIRECRAWL_API_KEYS_URL,
    getFirecrawlApiKey,
    getFirecrawlCreditUsage,
    setFirecrawlApiKey,
    type FirecrawlCreditUsage,
} from '../utils/firecrawl';

const SullySupportPage = React.lazy(() => import('../components/settings/SullySupportPage'));
const UsageStatsPage = React.lazy(() => import('../components/settings/UsageStatsPage'));
import UsageLoading from '../components/settings/UsageLoading';

// hot_news（news.orz.ai）可选热榜平台。key 必须与 API 的 ?platform= 完全一致。
const HOTNEWS_PLATFORM_OPTIONS: { key: string; label: string }[] = [
    { key: 'weibo', label: '微博' },
    { key: 'zhihu', label: '知乎' },
    { key: 'baidu', label: '百度' },
    { key: 'bilibili', label: 'B站' },
    { key: 'douyin', label: '抖音' },
    { key: 'jinritoutiao', label: '今日头条' },
    { key: 'tieba', label: '贴吧' },
    { key: 'hupu', label: '虎扑' },
    { key: 'douban', label: '豆瓣' },
    { key: 'tskr', label: '36氪' },
    { key: 'juejin', label: '掘金' },
    { key: 'sspai', label: '少数派' },
    { key: 'vtex', label: 'V2EX' },
    { key: 'github', label: 'GitHub' },
    { key: 'hackernews', label: 'Hacker News' },
    { key: 'sina_finance', label: '新浪财经' },
    { key: 'eastmoney', label: '东方财富' },
    { key: 'xueqiu', label: '雪球' },
    { key: 'cls', label: '财联社' },
    { key: 'tenxunwang', label: '腾讯网' },
];

// Firecrawl「方舟计划」：实现、额度检测和抓取降级链全部保留，默认不向用户展示配置入口。
// 需要重新启用时只改为 true。
const SHOW_FIRECRAWL_ARK_UI = false;
const VISION_MODEL_LIST_STORAGE_KEY = 'os_vision_available_models';

const readStoredVisionModels = (): string[] => {
    try {
        return normalizeModelIds(JSON.parse(localStorage.getItem(VISION_MODEL_LIST_STORAGE_KEY) || '[]'));
    } catch {
        return [];
    }
};

// 用户版 MCP 教程（自包含，写给用户和他们的 AI 助手看的）。静态部署的站点
// 看不到仓库内文档，所以帮助弹窗只能跳 GitHub 的 blob 页。
const MCP_USER_GUIDE_URL = 'https://github.com/qegj567-cloud/SullyOS/blob/master/docs/mcp-user-guide.md';
const PROXY_WORKER_SOURCE_URL = 'https://github.com/qegj567-cloud/SullyOS/blob/master/worker/index.js';

const formatBackupBytes = (bytes: number): string => {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / 1024 / 1024).toFixed(bytes >= 100 * 1024 * 1024 ? 0 : 1)} MB`;
};

/**
 * 设置大板块的折叠外壳：默认收起，标题行常显、点击开合；
 * actions 放右侧动作（配置按钮 / 状态 chip / 问号），点击不触发开合。
 */
const SettingsSection: React.FC<{
    icon: React.ReactNode;
    title: string;
    badge?: React.ReactNode;
    actions?: React.ReactNode;
    sectionProps?: Record<string, any>;
    /** 被外部定位时先调用，用来切到目标所在的页签；detail 是定位请求带的子目标（比如 API 配置的 'logs'） */
    onFocusRequest?: (detail?: string) => void;
    onServiceFocus?: (target: string, provider?: string) => void;
    children: React.ReactNode;
}> = ({ icon, title, badge, actions, sectionProps, onFocusRequest, onServiceFocus, children }) => {
    const floating = React.useContext(FloatingSettingsContext);
    const guideStep = useFirstUseGuideStep();
    const [open, setOpen] = useState(() => title === 'API 配置' && guideStep === 0);
    const sectionRef = useRef<HTMLElement>(null);
    const [focusRequest, setFocusRequest] = useState(0);
    useSettingsFocus(title === 'API 配置' ? 'api' : title === '备份与恢复' ? 'backup' : undefined, detail => {
        onFocusRequest?.(detail); setOpen(true); setFocusRequest(value => value + 1);
    });
    const detailSelector = useRef('');
    const focusDetail = (selector: string) => {
        detailSelector.current = selector;
        setOpen(true); setFocusRequest(value => value + 1);
    };
    useSettingsFocus(title === 'API 配置' ? 'video' : undefined, provider => { onServiceFocus?.('video', provider); focusDetail('[data-companion-video]'); });
    useSettingsFocus(title === 'API 配置' ? 'vision' : undefined, () => { onServiceFocus?.('vision'); focusDetail('[data-vision-settings]'); });
    const focusVoice = (target: 'stt' | 'voice', provider?: string) => {
        onServiceFocus?.(target, provider);
        const platform = provider === 'minimax' || provider === 'fishaudio' || provider === 'elevenlabs';
        focusDetail(platform ? `[data-voice-provider="${provider}"]` : target === 'voice' ? '[data-role-voice]' : provider === 'doubao' ? '[data-doubao-stt]' : '[data-stt-settings]');
    };
    useSettingsFocus(title === '语音与写歌' ? 'voice' : undefined, provider => focusVoice('voice', provider));
    useSettingsFocus(title === '语音与写歌' ? 'stt' : undefined, provider => focusVoice('stt', provider));
    useEffect(() => {
        if (!focusRequest) return;
        if (detailSelector.current) {
            const detail = sectionRef.current?.querySelector<HTMLElement>(detailSelector.current);
            detailSelector.current = '';
            if (detail instanceof HTMLDetailsElement) detail.open = true;
            detail?.scrollIntoView({ block: 'start' });
            return;
        }
        const restore = sectionRef.current?.querySelector<HTMLButtonElement>('[data-amsg-backup-restore]');
        if (restore) { restore.scrollIntoView({ block: 'center' }); restore.focus({ preventScroll: true }); }
        else sectionRef.current?.scrollIntoView({ block: 'start' });
    }, [focusRequest]);
    useEffect(() => {
        const reveal = () => { if (title === 'API 配置' && guideStep === 0) setOpen(true); };
        reveal();
        window.addEventListener('sully:guide-navigate', reveal);
        return () => window.removeEventListener('sully:guide-navigate', reveal);
    }, [guideStep, title]);
    useEffect(() => {
        if (floating?.entry === 'stt') sectionRef.current?.querySelector('[data-stt-settings]')?.scrollIntoView({ block: 'start' });
    }, [floating?.entry]);
    if (floating) return <section ref={sectionRef} className="rounded-2xl bg-white p-4" {...sectionProps}>
        {(badge || actions) && <div className="mb-3 flex items-center justify-end gap-2">{badge}{actions}</div>}
        {children}
    </section>;
    return (
        <section {...sectionProps} ref={sectionRef} className="bg-[#fffefe] rounded-3xl p-5 shadow-[0_8px_24px_rgba(15,23,42,0.05)] border border-slate-200/80">
            <div className={`flex items-center justify-between gap-2 ${open ? 'mb-4' : ''}`}>
                <button type="button" onClick={() => setOpen(v => !v)} className="relative before:absolute before:-left-2 before:right-0 before:-inset-y-2.5 before:content-[''] flex items-center gap-2 flex-1 min-w-0 text-left">
                    {icon}
                    <h2 className="text-sm font-semibold text-slate-600 tracking-wider">{title}</h2>
                    {badge}
                    {/* 展开箭头和「主动消息 2.0」的跳转箭头都靠行尾，位置一致，形状区分原地展开和进入新页 */}
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className={`ml-auto w-3 h-3 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
                    </svg>
                </button>
                {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
            </div>
            {open && children}
        </section>
    );
};

/** 卡片内的页签：同类设置合进一张卡片，用页签切换，避免设置页平铺过长 */
function SettingsTabs<T extends string>({ prefix, label, tabs, selected, onSelect, children }: {
    prefix: string; label: string; tabs: { id: T; label: string }[]; selected: T; onSelect: (id: T) => void; children: React.ReactNode;
}) {
    const floating = React.useContext(FloatingSettingsContext);
    if (floating) prefix = `floating-${prefix}`;
    return <>
        <div className="mb-4"><AmsgTabBar tabs={tabs} selected={selected} onSelect={id => onSelect(id as T)} label={label} prefix={prefix} /></div>
        <div role="tabpanel" id={`${prefix}-panel-${selected}`} aria-labelledby={`${prefix}-tab-${selected}`}>{children}</div>
    </>;
}

let mcpToolConfigSyncTimer: ReturnType<typeof setTimeout> | null = null;
let pendingMcpToolConfigSync: (() => void) | null = null;

const runMcpToolConfigSync = () => {
    const sync = pendingMcpToolConfigSync;
    mcpToolConfigSyncTimer = null;
    pendingMcpToolConfigSync = null;
    // 上传本身的失败重试与底账在 syncAmsgToolConfig 里（见 amsgStateSync），这儿只管节流。
    sync?.();
};

/**
 * MCP 卡片没有「保存」按钮，改一个字就落盘一次；直接每次都上云就变成一次按键一个请求。
 * 攒到停手 800ms 再传一次，中途继续改就顺延。
 */
const scheduleMcpToolConfigSync = (sync: () => void) => {
    pendingMcpToolConfigSync = sync;
    if (mcpToolConfigSyncTimer) clearTimeout(mcpToolConfigSyncTimer);
    mcpToolConfigSyncTimer = setTimeout(runMcpToolConfigSync, 800);
};

/** 关掉 MCP 设置就别让那 800ms 继续吊着了，攒着的改动当场传上去。 */
const flushMcpToolConfigSync = () => {
    if (!mcpToolConfigSyncTimer) return;
    clearTimeout(mcpToolConfigSyncTimer);
    runMcpToolConfigSync();
};

const cancelMcpToolConfigSync = () => {
    if (mcpToolConfigSyncTimer) {
        clearTimeout(mcpToolConfigSyncTimer);
        mcpToolConfigSyncTimer = null;
    }
    pendingMcpToolConfigSync = null;
};

const awarenessGroups = [
  { label: '环境感知', pages: ['location', 'weather', 'holidays'] },
  // iOS 包不带小红书（docs/ios-package.md）
  { label: '资讯动态', pages: packageHas('xiaohongshu') ? ['news', 'xhs'] as const : ['news'] as const },
  { label: '外部服务', pages: ['notion', 'feishu', 'orders'] },
] as const;

function PresetNameButton({ onHold, onClick, ...props }: React.ComponentProps<'button'> & { onHold: () => void }) {
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const held = useRef(false);
    const start = useRef({ x: 0, y: 0 });
    const cancel = () => clearTimeout(timer.current);
    useEffect(() => cancel, []);
    return <button {...props} type="button"
        onPointerDown={event => {
            if (event.button !== 0) return;
            cancel();
            held.current = false;
            start.current = { x: event.clientX, y: event.clientY };
            timer.current = setTimeout(() => { held.current = true; onHold(); }, 550);
        }}
        onPointerMove={event => {
            if (Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > 10) cancel();
        }}
        onPointerUp={cancel} onPointerCancel={cancel} onPointerLeave={cancel}
        onContextMenu={event => event.preventDefault()}
        onClick={event => {
            if (!held.current || event.detail === 0) onClick?.(event);
            held.current = false;
        }} />;
}


const Settings: React.FC = () => {
  const backupClockStart = useRef(0);
  const floating = React.useContext(FloatingSettingsContext);
  const entry = floating?.entry;
  const section = entry && settingsShortcutSection(entry);
  const {
      apiConfig, updateApiConfig, closeApp, availableModels, setAvailableModels,
      theme, updateTheme, resetAppearance,
      exportSystem, importSystem, addToast, showError, resetSystem, updateCharacter,
      apiPresets, addApiPreset, updateApiPreset, removeApiPreset,
      realtimeConfig, updateRealtimeConfig, // 实时感知配置
      // 改工具凭据时要连云端提示词一起刷（见 syncAmsgToolConfigAndPrompts）
      characters, characterGroups, groups, userProfile,
      cloudBackupConfig, updateCloudBackupConfig,
      cloudBackupToWebDAV, cloudRestoreFromWebDAV, listCloudBackups,
      openApp,
  } = useOS();
  const sysOperation = useOSStatus(s => s.sysOperation);
  const { requestConfirm, requestChoice, confirmDialog } = useConfirmDialog();
  
  const [localKey, setLocalKey] = useState(apiConfig.apiKey);
  const [localUrl, setLocalUrl] = useState(apiConfig.baseUrl);
  const [localApiType, setLocalApiType] = useState<LlmApiType>(llmApiType(apiConfig));
  const [localModel, setLocalModel] = useState(String(apiConfig.model || ''));
  const [localStream, setLocalStream] = useState<boolean>(apiConfig.stream === true);
  const [localMaxTokens, setLocalMaxTokens] = useState(apiConfig.maxTokens ?? 8000);
  const [localTemperature, setLocalTemperature] = useState<number>(
    typeof apiConfig.temperature === 'number' ? apiConfig.temperature : 0.85
  );
  const [localVisionEnabled, setLocalVisionEnabled] = useState(apiConfig.visionApi?.enabled === true);
  const [localVisionUrl, setLocalVisionUrl] = useState(apiConfig.visionApi?.baseUrl || '');
  const [localVisionKey, setLocalVisionKey] = useState(apiConfig.visionApi?.apiKey || '');
  const [localVisionModel, setLocalVisionModel] = useState(apiConfig.visionApi?.model || '');
  const [availableVisionModels, setAvailableVisionModels] = useState<string[]>(readStoredVisionModels);
  const [selectedVisionPresetId, setSelectedVisionPresetId] = useState<string | null>(null);
  const [visionStatusMsg, setVisionStatusMsg] = useState('');
  const [testingVisionApi, setTestingVisionApi] = useState(false);
  const [visionTestResult, setVisionTestResult] = useState<string | null>(null);
  const [localMiniMaxKey, setLocalMiniMaxKey] = useState(apiConfig.minimaxApiKey || '');
  const [localMiniMaxGroupId, setLocalMiniMaxGroupId] = useState(apiConfig.minimaxGroupId || '');
  const [localMiniMaxRegion, setLocalMiniMaxRegion] = useState<'domestic' | 'overseas'>(
    apiConfig.minimaxRegion === 'overseas' ? 'overseas' : 'domestic'
  );
  const [localAceStepKey, setLocalAceStepKey] = useState(apiConfig.aceStepApiKey || '');
  const [localTtsProvider, setLocalTtsProvider] = useState<TtsProvider>(
    apiConfig.ttsProvider === 'fishaudio' || apiConfig.ttsProvider === 'elevenlabs'
      ? apiConfig.ttsProvider
      : 'minimax'
  );
  const doubaoSpeech = useDoubaoSpeechDraft(apiConfig.companionStt);
  const [localSttProvider, setLocalSttProvider] = useState<APIConfig['sttProvider']>(apiConfig.sttProvider);
  const [localFishKey, setLocalFishKey] = useState(apiConfig.fishAudioApiKey || '');
  const [localFishModel, setLocalFishModel] = useState(apiConfig.fishAudioModel || DEFAULT_FISH_MODEL);
  const [localElevenLabsKey, setLocalElevenLabsKey] = useState(apiConfig.elevenLabsApiKey || '');
  const [localElevenLabsModel, setLocalElevenLabsModel] = useState(apiConfig.elevenLabsModel || DEFAULT_ELEVENLABS_MODEL);
  const [localElevenLabsStability, setLocalElevenLabsStability] = useState(apiConfig.elevenLabsStability ?? 0.5);
  const [localElevenLabsSimilarityBoost, setLocalElevenLabsSimilarityBoost] = useState(apiConfig.elevenLabsSimilarityBoost ?? 0.8);
  const [localElevenLabsStyle, setLocalElevenLabsStyle] = useState(apiConfig.elevenLabsStyle ?? 0);
  const [localElevenLabsUseSpeakerBoost, setLocalElevenLabsUseSpeakerBoost] = useState(apiConfig.elevenLabsUseSpeakerBoost === true);
  // 自定义语音表演指南（留空 → 用内置默认）。按服务商分别保存。
  const [localVoicePromptMinimax, setLocalVoicePromptMinimax] = useState(apiConfig.voicePrompts?.minimax || '');
  const [localVoicePromptFish, setLocalVoicePromptFish] = useState(apiConfig.voicePrompts?.fishaudio || '');
  const [localVoicePromptElevenLabs, setLocalVoicePromptElevenLabs] = useState(apiConfig.voicePrompts?.elevenlabs || '');
  const [localVoicePromptDate, setLocalVoicePromptDate] = useState(apiConfig.voicePrompts?.dateVoice || '');
  const [showAceStepGuide, setShowAceStepGuide] = useState(false);
  const [otherStatusMsg, setOtherStatusMsg] = useState('');
  // 高级设置（流式/温度）默认折叠 — 大多数用户不需要碰
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [isLoadingVisionModels, setIsLoadingVisionModels] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [newPresetGroup, setNewPresetGroup] = useState('');
  const [editPresetGroup, setEditPresetGroup] = useState('');
  // 就地编辑某条预设：只改预设本身；改的正好是当前生效那条时，生效配置一并跟着走
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  // 保存前在用某条预设、保存后跟它对不上了：记下是哪条和刚存的配置，弹窗问要不要存回去
  const [presetWriteback, setPresetWriteback] = useState<{ presetId: string; config: PresetSwitchPatch } | null>(null);
  const [editPresetName, setEditPresetName] = useState('');
  const [editPresetUrl, setEditPresetUrl] = useState('');
  const [editPresetApiType, setEditPresetApiType] = useState<LlmApiType>('openai');
  const [editPresetKey, setEditPresetKey] = useState('');
  const [editPresetModel, setEditPresetModel] = useState('');
  const [editPresetStream, setEditPresetStream] = useState(false);
  const [editPresetTemperature, setEditPresetTemperature] = useState(0.85);
  const [editPresetMaxTokens, setEditPresetMaxTokens] = useState(8000);
  const [copyingPreset, setCopyingPreset] = useState(false);
  
  // UI States
  const [showSupport, setShowSupport] = useState(false);
  const [supportLanding, setSupportLanding] = useState<'report' | 'payment' | undefined>();
  const supportEntryRef = useRef<HTMLButtonElement>(null);
  const supportWasOpen = useRef(false);
  useSettingsFocus('support', detail => {
      // iOS 包不带打赏入口：打赏须走应用内购买（docs/ios-package.md）。
      if (!packageHas('tipping')) return;
      supportEntryRef.current?.scrollIntoView({ block: 'center' });
      trackEvent('打开打赏 Sully', { 入口: '更新提醒' });
      setSupportLanding(detail === 'report' || detail === 'payment' ? detail : undefined);
      setShowSupport(true);
  });
  // 导出、恢复等任务进行中不响应返回，离开页面会中断任务；确认框和悬浮面板各有自己的处理。
  useLocalBackHandler(() => true, 100, !floating && sysOperation.status === 'processing');
  useLocalBackHandler(() => { setShowSupport(false); return true; }, 30, showSupport);
  useEffect(() => {
      if (!showSupport && supportWasOpen.current) supportEntryRef.current?.focus({ preventScroll: true });
      supportWasOpen.current = showSupport;
  }, [showSupport]);
  const [showUsage, setShowUsage] = useState(false);
  // 从找存储的两个入口进来，直接落在「存储用量」页签
  const [usageTab, setUsageTab] = useState<'stats' | 'storage'>('stats');
  const openUsage = (entrance: '设置' | '备份与恢复' | '存储空间组件') => {
      trackEvent('打开使用情况', { 入口: entrance });
      setUsageTab(entrance === '设置' ? 'stats' : 'storage');
      setShowUsage(true);
  };
  useSettingsFocus('usage', () => openUsage('存储空间组件'));
  // 存储用量面板「导入的字体」一行的「管理」：打开外观并滚到全局字体
  const manageFonts = () => {
      appShortcutLaunch.request({ appId: AppID.Appearance, entryId: 'fonts' });
      openApp(AppID.Appearance);
  };
  const [showModelModal, setShowModelModal] = useState(false);
  // 打开模型弹窗那一刻的模型名：点 × 关掉时退回它，只有「确定」/点选列表才算数。
  const modelBeforePickerRef = useRef('');
  const [showVisionModelModal, setShowVisionModelModal] = useState(false);
  const [visionModelFilter, setVisionModelFilter] = useState('');
  const [showExportModal, setShowExportModal] = useState(false); // Used for completion now
  // 网页先开弹窗再拉分享面板；面板里取消后弹窗改成未保存的样子，只留手动下载链接补救。
  const [exportSaveCancelled, setExportSaveCancelled] = useState(false);
  const [rescueOptions, setRescueOptions] = useState<RescueExportOptions | null>(null);
  const [exportController, setExportController] = useState<AbortController | null>(null);
  const [exportMissingAssets, setExportMissingAssets] = useState<BackupMissingAsset[]>([]);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resetting, setResetting] = useState(false);
  /** 云端没清干净时停在这里：本地还一个字节都没动，等用户决定重试还是照样重置。 */
  const [resetCloudFailure, setResetCloudFailure] = useState<{ workerUrl: string; detail: string } | null>(null);
  const [showPresetModal, setShowPresetModal] = useState(false);
  const [holidaySettingsFocus] = useState(() => !floating && hasHolidaySettingsRequest());
  useEffect(() => { if (holidaySettingsFocus) consumeHolidaySettings(); }, [holidaySettingsFocus]);
  const [showRealtimeModal, setShowRealtimeModal] = useState(holidaySettingsFocus || entry === 'location');
  const [showMcpModal, setShowMcpModal] = useState(false);
  const [showMcpHelp, setShowMcpHelp] = useState(false);
  const [showCloudModal, setShowCloudModal] = useState(false);
  const [showGithubModal, setShowGithubModal] = useState(false);
  const [showCloudRestoreModal, setShowCloudRestoreModal] = useState(false);
  const [cloudBackupFiles, setCloudBackupFiles] = useState<import('../types').CloudBackupFile[]>([]);
  const [cloudBackupListState, setCloudBackupListState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [cloudBackupListError, setCloudBackupListError] = useState('');
  const [cloudTestResult, setCloudTestResult] = useState<string>('');
  const [cloudTesting, setCloudTesting] = useState(false);
  const [avatarModelInventory, setAvatarModelInventory] = useState<AvatarModelBackupInventory | null>(null);
  const [avatarModelBackupBusy, setAvatarModelBackupBusy] = useState(false);
  const [avatarModelBackupProgress, setAvatarModelBackupProgress] = useState<AvatarModelBackupProgress | null>(null);

  // 「该备份啦」提醒频率（1~30 天）。改动即落 localStorage（backupReminder 模块自管持久化）。
  const [backupReminderDays, setBackupReminderDays] = useState<number>(() => getBackupReminderState().intervalDays);
  const backupDaysAgo = useSyncExternalStore(subscribeToBackupDone, daysSinceLastBackup, daysSinceLastBackup);
  const hasJournalAppearanceOverride = Boolean(
    theme.journalAppearance
    && ((theme.journalAppearance.preset || 'original') !== 'original'
      || theme.journalAppearance.customCss?.trim())
  );

  const [resettingAppearance, setResettingAppearance] = useState(false);
  // 还原初始外观会清掉主题、壁纸、图标等整套外观，不属于「界面被挡住时脱困」的急救按钮，
  // 和同卡片另外两项一样先弹确认框（docs/destructive-confirmations.md 第三节）。
  const handleAppearanceEmergencyReset = async () => {
    const ok = await requestConfirm({
      title: '还原为初始外观？',
      message: '主题色、壁纸、字体、应用图标、桌面小组件和装饰贴纸将全部还原为初始状态。已保存的外观预设不会被删除。',
      confirmText: '还原',
    });
    if (!ok) return;
    setResettingAppearance(true);
    trackEvent('使用外观急救', { 操作: '还原初始外观' });
    try { await resetAppearance(); }
    finally { setResettingAppearance(false); }
  };
  // 一键还原全部「聊天白框自定义 CSS」：清掉全局 + 每个角色自带的。
  // 兼作救援：单角色的坏 CSS 把聊天界面整崩、进不去该角色设置时，从这里一键全清即可恢复。
  const resetAllChromeCss = async () => {
    const ok = await requestConfirm({
      title: '还原全部聊天白框美化？',
      message: '将清除全局与所有角色的聊天白框 CSS，聊天记录、角色设定与预设收藏均会保留。',
      confirmText: '还原',
    });
    if (!ok) return;
    trackEvent('使用外观急救', { 操作: '还原全部聊天白框' });
    let n = 0;
    if (theme.chatChromeCustomCss) { updateTheme({ chatChromeCustomCss: '' }); n++; }
    (characters || []).forEach((c: any) => {
      if (c?.chromeCustomCss) { updateCharacter(c.id, { chromeCustomCss: '' } as any); n++; }
    });
    addToast(n ? `已还原 ${n} 处聊天白框美化` : '暂无需要还原的白框美化', n ? 'success' : 'info');
  };

  // 只撤掉系统样式，不动壁纸、图标等其他外观。确认弹窗由守护样式保证可见（components/os/SystemStyleLayer.tsx）。
  const systemStyle = systemCssText(theme.systemCustomCss), hasSystemStyle = !!systemStyle.trim();
  const resetSystemStyle = async () => {
    const ok = await requestConfirm({
      title: '还原系统样式？',
      message: '将清除已保存的系统样式，桌面、底栏、状态栏、锁屏等界面恢复为默认外观。壁纸、图标与聊天美化不受影响。',
      confirmText: '还原',
    });
    if (!ok) return;
    trackEvent('使用外观急救', { 操作: '还原系统样式' });
    try { await updateTheme({ systemCustomCss: undefined }); }
    catch (error) { console.error('[systemStyle] 还原系统样式失败', error); addToast('系统样式还原失败，请重试', 'error'); return; }
    rememberRevertedStyle(systemStyle);
    addToast('系统样式已还原', 'success');
  };

  const handleJournalAppearanceEmergencyReset = async () => {
    const ok = await requestConfirm({
      title: '重置交换日记美化？',
      message: '将清除交换日记的自定义样式与 CSS，恢复原版样式。',
      confirmText: '重置',
    });
    if (!ok) return;
    trackEvent('使用外观急救', { 操作: '重置交换日记美化' });
    await updateTheme({ journalAppearance: undefined });
    addToast('已从系统设置还原交换日记原版样式', 'success');
  };

  // Cloud backup local config state (WebDAV)
  const [cbUrl, setCbUrl] = useState(cloudBackupConfig.webdavUrl);
  const [cbUsername, setCbUsername] = useState(cloudBackupConfig.username);
  const [cbPassword, setCbPassword] = useState(cloudBackupConfig.password);
  const [cbPath, setCbPath] = useState(cloudBackupConfig.remotePath || '/SullyBackup/');

  useEffect(() => {
      if (!showCloudModal) return;
      setCbUrl(cloudBackupConfig.webdavUrl);
      setCbUsername(cloudBackupConfig.username);
      setCbPassword(cloudBackupConfig.password);
      setCbPath(cloudBackupConfig.remotePath || '/SullyBackup/');
  }, [showCloudModal, cloudBackupConfig.webdavUrl, cloudBackupConfig.username, cloudBackupConfig.password, cloudBackupConfig.remotePath]);

  // GitHub local state
  const [ghToken, setGhToken] = useState(cloudBackupConfig.githubToken || '');
  const [ghRepo, setGhRepo] = useState(cloudBackupConfig.githubRepo || 'sully-backup');
  // 安全默认：旧版曾把代理默认打开。现在旧配置一律视为未重新确认，只有在
  // 新版说明下手动开启过（consentVersion=1）才保持勾选。
  const [ghUseProxy, setGhUseProxy] = useState(
      cloudBackupConfig.githubUseProxy === true && cloudBackupConfig.githubProxyConsentVersion === 1
  );
  const [ghShowAdvanced, setGhShowAdvanced] = useState(false);
  const [ghTesting, setGhTesting] = useState(false);
  const [ghRelayAsk, setGhRelayAsk] = useState(false);
  const [ghTestResult, setGhTestResult] = useState<string>('');

  // 主代理 Worker 地址（联网搜索 / 备份代理 / Notion / 飞书 / MCD·瑞幸 MCP / 网页抓取 / 小红书 Lite / 音乐都走它）。
  // 入口刻意低调：默认折叠，普通用户不需要碰，开箱即用。
  const [focusProxyConfigOnMount] = useState(() => !floating && consumeProxyWorkerSettingsFocus());
  const [proxyWorkerInput, setProxyWorkerInput] = useState(getProxyWorkerUrl());
  const [showProxyConfig, setShowProxyConfig] = useState(focusProxyConfigOnMount);
  const proxyConfigSectionRef = useRef<HTMLElement | null>(null);
  const [analyticsEnabled, setAnalyticsEnabledState] = useState(() => isAnalyticsEnabled());
  const [usageReminderOn, setUsageReminderOn] = useState(isUsageReminderEnabled);
  const [firecrawlKeyInput, setFirecrawlKeyInput] = useState(getFirecrawlApiKey);
  const [firecrawlUsage, setFirecrawlUsage] = useState<FirecrawlCreditUsage | null>(null);
  const [firecrawlChecking, setFirecrawlChecking] = useState(false);
  const [firecrawlCheckResult, setFirecrawlCheckResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
      if (!focusProxyConfigOnMount || !showProxyConfig) return;
      const frame = window.requestAnimationFrame(() => {
          proxyConfigSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      return () => window.cancelAnimationFrame(frame);
  }, [focusProxyConfigOnMount, showProxyConfig]);

  // 每次打开实时感知面板时查余额，不消耗抓取 credit。失败不影响其他配置。
  useEffect(() => {
      if (!showRealtimeModal) return;
      const key = getFirecrawlApiKey();
      if (!key) return;
      let active = true;
      setFirecrawlChecking(true);
      getFirecrawlCreditUsage(key)
          .then(usage => {
              if (!active) return;
              setFirecrawlUsage(usage);
              setFirecrawlCheckResult({ ok: true, text: 'Firecrawl 已连接' });
          })
          .catch((error: any) => {
              if (!active) return;
              setFirecrawlUsage(null);
              setFirecrawlCheckResult({ ok: false, text: error?.message || 'Firecrawl 连接失败' });
          })
          .finally(() => { if (active) setFirecrawlChecking(false); });
      return () => { active = false; };
  }, [showRealtimeModal]);

  // 实时感知配置的本地状态
  const [rtWeatherEnabled, setRtWeatherEnabled] = useState(realtimeConfig.weatherEnabled);
  const [rtUserLocation, setRtUserLocation] = useState<UserLocationConfig>(() => { try { return loadUserLocationConfig(); } catch { return { enabled: false, regions: [] }; } });
  const [rtUserLocationPage, setRtUserLocationPage] = useState<UserLocationSettingsPage>(holidaySettingsFocus ? 'holidays' : 'location');
  const [rtUserLocationBusy, setRtUserLocationBusy] = useState(false);
  useSettingsFocus('location', () => {
      setRtUserLocationPage('location');
      setShowRealtimeModal(true);
  });
  const primaryAwarenessPage = rtUserLocationPage === 'location' || rtUserLocationPage in awarenessSections;
  const awarenessGroup = awarenessGroups.find(group => group.pages.some(id => id === rtUserLocationPage)) ?? awarenessGroups[0];
  const resetRealtimeDraftFromSaved = () => {
      setRtWeatherEnabled(realtimeConfig.weatherEnabled);
      setRtUserLocation(() => { try { return loadUserLocationConfig(); } catch { return { enabled: false, regions: [] }; } });
      setRtUserHolidays({ ...(realtimeConfig.userHolidays || { enabled: false, countryCode: '' }) });
      setRtWeatherKey(realtimeConfig.weatherApiKey);
      setRtWeatherFreeSource(normalizeFreeWeatherSource(realtimeConfig.weatherFreeSource));
      setRtWeatherCities(cleanCharacterWeatherCities(realtimeConfig.weatherCities));
      setRtWeatherCity(realtimeConfig.weatherCity);
      setRtNewsEnabled(realtimeConfig.newsEnabled);
      setRtNewsApiKey(realtimeConfig.newsApiKey || '');
      setRtNewsPlatforms(realtimeConfig.newsPlatforms || ['weibo', 'zhihu', 'baidu', 'bilibili', 'douyin']);
      setRtNotionEnabled(realtimeConfig.notionEnabled);
      setRtNotionKey(realtimeConfig.notionApiKey);
      setRtNotionDbId(realtimeConfig.notionDatabaseId);
      setRtNotionNotesDbId(realtimeConfig.notionNotesDatabaseId || '');
      setRtFeishuEnabled(realtimeConfig.feishuEnabled);
      setRtFeishuAppId(realtimeConfig.feishuAppId);
      setRtFeishuAppSecret(realtimeConfig.feishuAppSecret);
      setRtFeishuBaseId(realtimeConfig.feishuBaseId);
      setRtFeishuTableId(realtimeConfig.feishuTableId);
      setRtXhsEnabled(realtimeConfig.xhsEnabled);
      const storedUrl = realtimeConfig.xhsMcpConfig?.serverUrl || '';
      const storedMode = resolveXhsDeploymentMode(realtimeConfig.xhsMcpConfig, `${getProxyWorkerUrl()}/api`);
      const isLoc = storedMode === 'local';
      setRtXhsMcpEnabled(realtimeConfig.xhsMcpConfig?.enabled || false);
      setRtXhsMode(isLoc ? 'local' : 'lite');
      setRtXhsLocalUrl(isLoc ? storedUrl : 'http://localhost:18060/mcp');
      setRtXhsNickname(realtimeConfig.xhsMcpConfig?.loggedInNickname || '');
      setRtXhsUserId(realtimeConfig.xhsMcpConfig?.loggedInUserId || '');
      setRtXhsCookie(realtimeConfig.xhsMcpConfig?.cookie || '');
      setRtXhsPlatform(realtimeConfig.xhsMcpConfig?.platform);
  };
  const closeRealtimePage = () => {
      if (rtUserLocationBusy) return;
      if (!primaryAwarenessPage) setRtUserLocationPage(getUserLocationParentPage(rtUserLocationPage));
      else {
          resetRealtimeDraftFromSaved();
          setShowRealtimeModal(false);
          if (entry === 'location') floating?.close();
      }
  };
  const [rtUserHolidays, setRtUserHolidays] = useState<UserHolidayConfig>(() => ({ ...(realtimeConfig.userHolidays || { enabled: false, countryCode: '' }), ...(holidaySettingsFocus ? { enabled: true } : {}) }));
  const [rtWeatherKey, setRtWeatherKey] = useState(realtimeConfig.weatherApiKey);
  const [rtWeatherFreeSource, setRtWeatherFreeSource] = useState(() => normalizeFreeWeatherSource(realtimeConfig.weatherFreeSource));
  const [rtWeatherCities, setRtWeatherCities] = useState(()=>cleanCharacterWeatherCities(realtimeConfig.weatherCities));
  const [rtWeatherCity, setRtWeatherCity] = useState(realtimeConfig.weatherCity);
  const [rtNewsEnabled, setRtNewsEnabled] = useState(realtimeConfig.newsEnabled);
  const [rtNewsApiKey, setRtNewsApiKey] = useState(realtimeConfig.newsApiKey || '');
  const [rtBraveOpen, setRtBraveOpen] = useState(false);
  const [elevenAdvancedOpen, setElevenAdvancedOpen] = useState(false);
  const [rtNewsPlatforms, setRtNewsPlatforms] = useState<string[]>(realtimeConfig.newsPlatforms || ['weibo', 'zhihu', 'baidu', 'bilibili', 'douyin']);
  const [rtNotionEnabled, setRtNotionEnabled] = useState(realtimeConfig.notionEnabled);
  const [rtNotionKey, setRtNotionKey] = useState(realtimeConfig.notionApiKey);
  const [rtNotionDbId, setRtNotionDbId] = useState(realtimeConfig.notionDatabaseId);
  const [rtNotionNotesDbId, setRtNotionNotesDbId] = useState(realtimeConfig.notionNotesDatabaseId || '');
  const [rtFeishuEnabled, setRtFeishuEnabled] = useState(realtimeConfig.feishuEnabled);
  const [rtFeishuAppId, setRtFeishuAppId] = useState(realtimeConfig.feishuAppId);
  const [rtFeishuAppSecret, setRtFeishuAppSecret] = useState(realtimeConfig.feishuAppSecret);
  const [rtFeishuBaseId, setRtFeishuBaseId] = useState(realtimeConfig.feishuBaseId);
  const [rtFeishuTableId, setRtFeishuTableId] = useState(realtimeConfig.feishuTableId);
  const [rtXhsEnabled, setRtXhsEnabled] = useState(realtimeConfig.xhsEnabled);
  // lite 模式走中心配置的主代理 worker（/api 是 worker/index.js 里的 XHSLite 桥）。
  // 用户改了「自定义网络代理」，lite 模式自动跟着切到新 worker。
  const XHS_LITE_URL = `${getProxyWorkerUrl()}/api`;
  const XHS_RISK_TEXT = '使用提示：Lite 通过网页接口连接小红书，平台规则变化时可能出现登录失效或功能暂时不可用。建议先用小号体验，并在发布或互动前确认内容。';
  const XHS_COOKIE_GUIDE = [
    '【获取小红书 cookie 教程】',
    '1. 用电脑浏览器(Chrome/Edge)登录实际分配给你的站点：www.xiaohongshu.com 或 www.rednote.com',
    '2. 按 F12 打开开发者工具，切换至「Network/网络」标签',
    '3. 刷新页面，点击列表最上方的「explore」(document 类型，发送至当前网站的主请求)',
    '4. 右侧切换至「Headers/标头」，向下滚动至「Request Headers/请求标头」',
    '5. 找到以 cookie: 开头的一行(内容较长)',
    '6. 复制其后的完整内容：可打开 Request Headers 右侧的「Raw」开关以纯文本方式选取，或右键点击该值选择 Copy value，或选中后按 Ctrl+C',
    '7. 确认内容中包含 a1= 和 web_session= 两个必需字段，粘贴至「小红书 Lite」的 cookie 输入框',
    'Lite 会自动判断该 Cookie 属于国内小红书还是全球 RedNote，无需手动补充 gid、bRequestId 等随站点变化的字段。',
    '注意：请勿使用 Console 的 document.cookie，该方式无法获取 web_session(httpOnly)。cookie 会在数天~数周后过期，失效后请重新复制。',
  ].join('\n');
  const _xhsCfgUrl = realtimeConfig.xhsMcpConfig?.serverUrl || '';
  // 部署模式与协议分开保存：本地 Skills 和云端 Lite 都是 /api，不能再凭路径判断。
  const _xhsStoredMode = resolveXhsDeploymentMode(realtimeConfig.xhsMcpConfig, XHS_LITE_URL);
  const _xhsIsLocal = _xhsStoredMode === 'local';
  const [rtXhsMcpEnabled, setRtXhsMcpEnabled] = useState(realtimeConfig.xhsMcpConfig?.enabled || false);
  const [rtXhsMode, setRtXhsMode] = useState<'lite' | 'local'>(_xhsIsLocal ? 'local' : 'lite');
  const [rtXhsLocalUrl, setRtXhsLocalUrl] = useState(_xhsIsLocal ? _xhsCfgUrl : 'http://localhost:18060/mcp');
  const [rtXhsNickname, setRtXhsNickname] = useState(realtimeConfig.xhsMcpConfig?.loggedInNickname || '');
  const [rtXhsUserId, setRtXhsUserId] = useState(realtimeConfig.xhsMcpConfig?.loggedInUserId || '');
  const [rtXhsCookie, setRtXhsCookie] = useState(realtimeConfig.xhsMcpConfig?.cookie || '');
  const [showRtXhsCookie, setShowRtXhsCookie] = useState(false);
  const [rtXhsPlatform, setRtXhsPlatform] = useState<'xhs' | 'rednote' | undefined>(realtimeConfig.xhsMcpConfig?.platform);
  const [rtXhsGuideOpen, setRtXhsGuideOpen] = useState(false);
  const [rtTestStatuses, setRtTestStatuses] = useState<Record<string, string>>({});
  const [xhsTestLink, setXhsTestLink] = useState('');
  const [xhsTesting, setXhsTesting] = useState(false);
  const xhsTestRun = useRef(0);
  useEffect(() => {
      xhsTestRun.current++;
      setXhsTesting(false);
      setXhsTestLink('');
      setRtTestStatuses(previous => ({ ...previous, 'xhs-lite': '' }));
  }, [rtXhsCookie, rtXhsMcpEnabled, rtXhsMode, XHS_LITE_URL, showRealtimeModal]);
  const renderRtTestStatus = (key: string) => {
      const status = rtTestStatuses[key];
      return status ? <div role="status" aria-live="polite" className={`p-3 rounded-xl text-xs font-medium whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${status.includes('成功') ? 'bg-emerald-100 text-emerald-700' : status.includes('失败') || status.includes('错误') ? 'bg-red-100 text-red-600' : 'bg-slate-100 text-slate-600'}`}>{status}</div> : null;
  };

  // 麦当劳 MCP (token / 启用态都直接存 localStorage, 不进 realtimeConfig)
  const [mcdToken, setMcdTokenState] = useState(() => getMcdToken());
  const [mcdEnabled, setMcdEnabledState] = useState(() => isMcdEnabled());
  const [mcdTestStatus, setMcdTestStatus] = useState('');
  const [mcdTesting, setMcdTesting] = useState(false);

  // 瑞幸 MCP (与麦当劳同构)
  const [luckinToken, setLuckinTokenState] = useState(() => getLuckinToken());
  const [luckinEnabled, setLuckinEnabledState] = useState(() => isLuckinEnabled());
  const [luckinTestStatus, setLuckinTestStatus] = useState('');
  const [luckinTesting, setLuckinTesting] = useState(false);

  const [amsgPage, setAmsgPage] = useState<AmsgSettingsPage | null>(entry === 'amsg2' ? 'config' : null);
  const amsgEntryFocus = useRef<HTMLElement | null>(null);
  const amsgWasOpen = useRef(false);
  useEffect(() => {
      if (!amsgPage && amsgWasOpen.current) amsgEntryFocus.current?.focus({ preventScroll: true });
      amsgWasOpen.current = Boolean(amsgPage);
  }, [amsgPage]);
  const openAmsgPage = (page: AmsgSettingsPage) => {
      amsgEntryFocus.current = document.activeElement as HTMLElement | null;
      if (page === 'config' || page === 'overview') trackEvent('打开主动消息2.0配置');
      setAmsgPage(page);
  };
  useSettingsFocus('amsg2', () => openAmsgPage('config'));
  const [amsgGlobalConfig, setAmsgGlobalConfig] = useState<{ workerUrl: string; enabled?: boolean; initializedAt?: number } | null>(null);
  const [amsgGlobalToggling, setAmsgGlobalToggling] = useState(false);
  const [amsgCloudCronPaused, setAmsgCloudCronPaused] = useState(false);

  useEffect(() => {
      if (entry && entry !== 'amsg2') return;
      let alive = true;
      void ActiveMsgStore.getGlobalConfig()
          .then((cfg) => { if (alive) setAmsgGlobalConfig(cfg); })
          .catch(() => {});
      const onGlobalCfg = (ev: Event) => {
          const detail = (ev as CustomEvent).detail;
          if (detail) {
              setAmsgGlobalConfig(detail);
              // 总开关已落盘为暂停时，立即冲刷 800ms 防抖内的 MCP 改动——syncAmsgToolConfig 在暂停态下
              // 仅写 localStorage 底账、零网络请求，这样重新开启后不会漏同步。
              if (!isAmsg2GloballyEnabled(detail)) flushMcpToolConfigSync();
          }
      };
      const onCronChanged = (ev: Event) => {
          const detail = (ev as CustomEvent<{ enabled?: boolean }>).detail;
          if (detail && typeof detail.enabled === 'boolean') {
              setAmsgCloudCronPaused(!detail.enabled);
          }
      };
      window.addEventListener(AMSG_GLOBAL_CONFIG_EVENT, onGlobalCfg);
      window.addEventListener(AMSG_CRON_TRIGGER_EVENT, onCronChanged);
      return () => {
          alive = false;
          window.removeEventListener(AMSG_GLOBAL_CONFIG_EVENT, onGlobalCfg);
          window.removeEventListener(AMSG_CRON_TRIGGER_EVENT, onCronChanged);
      };
  }, [entry]);

  useEffect(() => {
      if (!amsgGlobalConfig?.initializedAt || !isAmsg2WorkerActive(amsgGlobalConfig)) {
          setAmsgCloudCronPaused(false);
          return;
      }
      let alive = true;
      void ActiveMsgClient.getCronTriggerState({ share: true }).then((state) => {
          if (alive) setAmsgCloudCronPaused(isCloudCronPaused(state));
      });
      return () => { alive = false; };
  }, [amsgGlobalConfig?.workerUrl, amsgGlobalConfig?.initializedAt, amsgGlobalConfig?.enabled, amsgPage]);

  const handleToggleAmsg2Global = async (next: boolean) => {
      if (amsgGlobalToggling) return;
      setAmsgGlobalToggling(true);
      try {
          const result = await setAmsg2GlobalEnabled(next, {
              characters,
              userProfile,
              groups,
              realtimeConfig,
              apiConfig,
          });
          if (!result.ok) {
              addToast(
                  result.errorMessage || '网络波动，未成功开启主动消息 2.0，请稍后重试。',
                  'error',
              );
              return;
          }
          if (!next) {
              addToast(
                  result.cronNotice || '已暂停主动消息 2.0，云端连接与角色配置均已保留。',
                  result.cronNotice ? 'info' : 'success',
              );
          } else {
              addToast(
                  result.cronNotice || '已恢复主动消息 2.0。',
                  result.cronNotice ? 'info' : 'success',
              );
          }
      } finally {
          setAmsgGlobalToggling(false);
      }
  };
  const [exportUserScope, setExportUserScope] = useState<'current' | 'all'>('current');
  // 卡片内页签：备份默认打开已在用的那一侧
  const [backupTab, setBackupTab] = useState<'local' | 'cloud'>(() => cloudBackupConfig.enabled ? 'cloud' : 'local');
  const [apiTab, setApiTab] = useState<'chat' | 'vision' | 'video' | 'decision' | 'logs'>(entry === 'vision' || entry === 'video' ? entry : 'chat');
  const [videoFocus, setVideoFocus] = useState<CompanionVideoProvider>();
  const [voiceFocus, setVoiceFocus] = useState<{ provider?: TtsProvider }>();
  // 语音转文字列表里豆包那一行的「配置」展开没有（豆包的 Key 单独填，其余几家沿用角色语音引擎里的 Key）
  const [doubaoSttOpen, setDoubaoSttOpen] = useState(false);
  const [voiceTab, setVoiceTab] = useState<'voice' | 'song'>('voice');
  const [extensionTab, setExtensionTab] = useState<'realtime' | 'mcp'>('realtime');
  /**
   * 文件导出带不带主动消息 2.0 的后端连接；个人云备份始终携带完整连接。
   *
   * 默认不带。备份是会被分享出去的，带上就等于把自己那台 Worker 的钥匙一起发了：
   * 对方的 App 会静默连上来，把 ta 的 API 凭据和聊天上下文写进你的 D1，而 ta 手里的
   * 主密钥能解开你那台机器上所有的密文。换设备恢复自己的备份才需要它。
   */
  const [exportBackendConnection, setExportBackendConnection] = useState(() => readBackupPreferences().includeBackendConnection);
  /** 文件导出带不带 API 密钥；默认带，个人云备份始终带。登记的字段见 utils/backupSecrets.ts。 */
  const [exportApiKeys, setExportApiKeys] = useState(() => readBackupPreferences().includeApiKeys);

  // 模型选择 Modal 的过滤 + 公共前缀（memo 掉，避免每次 Settings 重渲染都重算）
  const visionModelPickerView = useMemo(
      () => buildModelPickerView(availableVisionModels, visionModelFilter),
      [visionModelFilter, availableVisionModels],
  );

  // For web download link
  const [downloadUrl, setDownloadUrl] = useState<string>('');
  const [downloadFileName, setDownloadFileName] = useState('Sully_Backup.zip');
  // 用 ref 跟住当前的 object URL，关弹窗 / 重新导出 / 卸载时都能 revoke 到最新那个，
  // 不受 state 闭包过期影响。
  const downloadUrlRef = useRef<string>('');
  const recordManualBackupRef = useRef<(() => void) | null>(null);
  const revokeDownloadUrl = useCallback(() => {
      if (downloadUrlRef.current) {
          URL.revokeObjectURL(downloadUrlRef.current);
          downloadUrlRef.current = '';
      }
      setDownloadUrl('');
  }, []);
  useEffect(() => () => {
      if (downloadUrlRef.current) URL.revokeObjectURL(downloadUrlRef.current);
  }, []);

  const [statusMsg, setStatusMsg] = useState('');
  const [testingApi, setTestingApi] = useState(false);
  const [testApiResult, setTestApiResult] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const independentImportInputRef = useRef<HTMLInputElement>(null);
  const [rescueGuideOpen, setRescueGuideOpen] = useState(false);
  useLocalBackHandler(() => { setRescueGuideOpen(false); return true; }, 30, rescueGuideOpen);
  const avatarModelBackupInputRef = useRef<HTMLInputElement>(null);
  const avatarModelScanId = useRef(0);
  const refreshAvatarModelInventory = useCallback(async () => {
      const scanId = ++avatarModelScanId.current;
      try {
          const inventory = await getAvatarModelBackupInventory();
          if (scanId === avatarModelScanId.current) setAvatarModelInventory(inventory);
      } catch (error) {
          console.warn('[Settings] 读取模型备份清单失败', error);
      }
  }, []);
  // 清单会重读角色和自定义模型。普通设置、悬浮入口、外部定位都等「本地文件」实际展开再扫描。
  const attachAvatarModelSection = useCallback((node: HTMLDivElement | null) => {
      if (node) void refreshAvatarModelInventory();
      else avatarModelScanId.current++;
  }, [refreshAvatarModelInventory]);

  // 把已保存的配置同步进上面这些输入框。
  //
  // 三个区块（主 API / 识图 / 其他）各同步各的，依赖写到具体字段值上——**不能**整个
  // apiConfig 当依赖：updateApiConfig 每次都返回新对象，那样在识图区点一下保存，
  // 主 API 这边还没保存的输入就被悄悄冲回旧值了，而且界面上完全看不出来。
  useEffect(() => {
      setLocalUrl(apiConfig.baseUrl);
      setLocalApiType(llmApiType(apiConfig));
      setLocalKey(apiConfig.apiKey);
      setLocalModel(String(apiConfig.model || ''));
      setLocalStream(apiConfig.stream === true);
      setLocalMaxTokens(apiConfig.maxTokens ?? 8000);
      setLocalTemperature(typeof apiConfig.temperature === 'number' ? apiConfig.temperature : 0.85);
  }, [apiConfig.baseUrl, apiConfig.apiKey, apiConfig.model, apiConfig.stream, apiConfig.temperature, apiConfig.maxTokens, apiConfig.apiType]);

  useEffect(() => {
      setLocalVisionEnabled(apiConfig.visionApi?.enabled === true);
  }, [apiConfig.visionApi?.enabled]);
  useEffect(() => {
      setLocalVisionUrl(apiConfig.visionApi?.baseUrl || '');
      setLocalVisionKey(apiConfig.visionApi?.apiKey || '');
      setLocalVisionModel(apiConfig.visionApi?.model || '');
  }, [apiConfig.visionApi?.baseUrl || '', apiConfig.visionApi?.apiKey || '', apiConfig.visionApi?.model || '']);

  useEffect(() => {
      setLocalMiniMaxKey(apiConfig.minimaxApiKey || '');
      setLocalMiniMaxGroupId(apiConfig.minimaxGroupId || '');
      setLocalMiniMaxRegion(apiConfig.minimaxRegion === 'overseas' ? 'overseas' : 'domestic');
      setLocalAceStepKey(apiConfig.aceStepApiKey || '');
      setLocalTtsProvider(
          apiConfig.ttsProvider === 'fishaudio' || apiConfig.ttsProvider === 'elevenlabs'
              ? apiConfig.ttsProvider
              : 'minimax'
      );
      setLocalSttProvider(apiConfig.sttProvider);
      setLocalFishKey(apiConfig.fishAudioApiKey || '');
      setLocalFishModel(apiConfig.fishAudioModel || DEFAULT_FISH_MODEL);
      setLocalElevenLabsKey(apiConfig.elevenLabsApiKey || '');
      setLocalElevenLabsModel(apiConfig.elevenLabsModel || DEFAULT_ELEVENLABS_MODEL);
      setLocalElevenLabsStability(apiConfig.elevenLabsStability ?? 0.5);
      setLocalElevenLabsSimilarityBoost(apiConfig.elevenLabsSimilarityBoost ?? 0.8);
      setLocalElevenLabsStyle(apiConfig.elevenLabsStyle ?? 0);
      setLocalElevenLabsUseSpeakerBoost(apiConfig.elevenLabsUseSpeakerBoost === true);
      setLocalVoicePromptMinimax(apiConfig.voicePrompts?.minimax || '');
      setLocalVoicePromptFish(apiConfig.voicePrompts?.fishaudio || '');
      setLocalVoicePromptElevenLabs(apiConfig.voicePrompts?.elevenlabs || '');
      setLocalVoicePromptDate(apiConfig.voicePrompts?.dateVoice || '');
  }, [
      apiConfig.minimaxApiKey, apiConfig.minimaxGroupId, apiConfig.minimaxRegion, apiConfig.aceStepApiKey,
      apiConfig.ttsProvider, apiConfig.sttProvider, apiConfig.fishAudioApiKey, apiConfig.fishAudioModel,
      apiConfig.elevenLabsApiKey, apiConfig.elevenLabsModel, apiConfig.elevenLabsStability,
      apiConfig.elevenLabsSimilarityBoost, apiConfig.elevenLabsStyle, apiConfig.elevenLabsUseSpeakerBoost,
      apiConfig.voicePrompts?.minimax, apiConfig.voicePrompts?.fishaudio,
      apiConfig.voicePrompts?.elevenlabs, apiConfig.voicePrompts?.dateVoice,
  ]);

  // 当前生效的是哪条预设 —— 按已保存的配置反查，不额外记状态。
  // 这样刷新、手改 URL、导入备份之后，界面上的「使用中」永远等于请求真的会发去哪。
  const activePresetId = useMemo(
      () => findActivePresetId(apiPresets, apiConfig),
      [apiPresets, apiConfig.baseUrl, apiConfig.apiKey, apiConfig.model],
  );

  /**
   * 把一份配置真正切过去。保存按钮和点预设走的是同一条路——除了写进全局配置，
   * 还要把已排程的主动消息凭据一起换掉，否则聊天换了、后台任务还拿旧 Key 打请求。
   */
  const commitApiConfig = useCommitApiConfig();

  /**
   * 点预设 = 直接切过去并生效，没有「载入了但还没保存」的中间状态。
   * 上面的输入框由 apiConfig 同步 effect 自己跟上，不在这里手动塞。
   * MiniMax / AceStep 那些不归预设管：一个人通常只有一个语音账号，换 LLM 不该动它。
   */
  const applyPreset = (preset: typeof apiPresets[0]) => {
      // 已经在用这条也照切：「使用中」只看 URL/Key/Model 三件套，温度、流式可能被手调过，
      // 再点一下的语义就是「整套回到这条预设存的样子」。
      commitApiConfig(configFromPreset(preset));
      addToast(`已切换到「${preset.name}」，立即生效`, 'success');
  };

  const openEditPreset = (preset: typeof apiPresets[0]) => {
      setCopyingPreset(false);
      const isActive = activePresetId === preset.id;
      setEditingPresetId(preset.id);
      setEditPresetName(preset.name);
      setEditPresetGroup(preset.group || '');
      setEditPresetUrl(preset.config.baseUrl || '');
      setEditPresetApiType(llmApiType(preset.config));
      setEditPresetKey(preset.config.apiKey || '');
      setEditPresetModel(preset.config.model || '');
      setEditPresetMaxTokens(isActive ? localMaxTokens : (preset.config.maxTokens ?? localMaxTokens));
      // 当前正在使用的预设要接住主表单里刚改的高级设置：用户点铅笔再点保存即可写回，
      // 不必猜还要额外按一次「用当前配置填入」。非当前/老预设则读取自身，缺字段才回退。
      setEditPresetStream(
          isActive ? localStream : (typeof preset.config.stream === 'boolean' ? preset.config.stream : localStream),
      );
      setEditPresetTemperature(
          isActive
              ? localTemperature
              : (typeof preset.config.temperature === 'number' ? preset.config.temperature : localTemperature),
      );
  };

  const handleUpdatePreset = () => {
      const preset = apiPresets.find(item => item.id === editingPresetId);
      if (!preset) return;
      const name = editPresetName.trim();
      if (!name) {
          addToast('预设名称不能为空', 'error');
          return;
      }
      const nextConfig = {
          ...preset.config,
          baseUrl: normalizeLlmBaseUrl(normalizeApiBaseUrl(editPresetUrl), editPresetApiType),
          apiType: editPresetApiType,
          apiKey: normalizeApiCredential(editPresetKey),
          model: normalizeApiModel(editPresetModel),
          stream: editPresetStream,
          temperature: editPresetTemperature,
          maxTokens: editPresetMaxTokens,
      };
      if (copyingPreset) {
          addApiPreset(name, nextConfig, editPresetGroup);
          trackEvent('保存 API 预设副本');
          setEditingPresetId(null);
          addToast(`已保存副本「${name}」`, 'success');
          return;
      }
      // 「正在用的就是这条」要在改之前问，改完值就对不上了
      const wasActive = activePresetId === preset.id;
      updateApiPreset(preset.id, name, nextConfig, editPresetGroup);
      // 改的正好是当前生效那条 → 生效配置跟着走，否则界面写着新 Key、请求还在用旧的
      if (wasActive) commitApiConfig(configFromPreset({ ...preset, name, config: nextConfig }));
      setEditingPresetId(null);
      addToast(wasActive ? `「${name}」已更新，当前配置同步生效` : `「${name}」已更新`, 'success');
  };

  const copyEditedPreset = () => {
      const base = (editPresetName.trim() || 'API 预设') + ' 副本';
      const names = new Set(apiPresets.map(preset => preset.name));
      let name = base;
      for (let n = 2; names.has(name); n++) name = `${base} ${n}`;
      setEditPresetName(name);
      setCopyingPreset(true);
  };

  const deleteEditedPreset = async () => {
      const preset = apiPresets.find(item => item.id === editingPresetId);
      if (!preset) return;
      const ok = await requestConfirm({
          title: `确定删除预设「${preset.name}」？`,
          message: '删除后需要重新填写配置才能加回。',
          confirmText: '确认删除',
      });
      if (!ok) return;
      removeApiPreset(preset.id);
      trackEvent('删除 API 预设');
      setEditingPresetId(null);
      addToast(`已删除预设「${preset.name}」`, 'success');
  };

  const handleSavePreset = () => {
      if (!newPresetName.trim()) {
          addToast('请输入预设名称', 'error');
          return;
      }
      addApiPreset(newPresetName, {
        baseUrl: normalizeLlmBaseUrl(normalizeApiBaseUrl(localUrl), localApiType),
        apiType: localApiType,
        apiKey: normalizeApiCredential(localKey),
        model: normalizeApiModel(localModel),
        stream: localStream,
        temperature: localTemperature,
        maxTokens: localMaxTokens,
      }, newPresetGroup);
      setNewPresetName('');
      setNewPresetGroup('');
      setShowPresetModal(false);
      addToast('预设已保存', 'success');
  };

  /**
   * 保存下面这份表单 = 改「当前生效的配置」，**不会**顺手覆盖任何一条预设。
   * 想把改动存回预设，走预设那排的铅笔（弹窗里可一键填入当前配置）。
   *
   * modelOverride：模型弹窗里刚选定的模型。setLocalModel 要到下一次渲染才生效，
   * 选完立刻保存时得把它直接递进来，不然存进去的还是选之前那个。
   */
  const handleSaveApi = (modelOverride?: string) => {
    const nextConfig = {
      apiKey: normalizeApiCredential(localKey),
      baseUrl: normalizeLlmBaseUrl(normalizeApiBaseUrl(localUrl), localApiType),
      apiType: localApiType,
      model: normalizeApiModel(modelOverride ?? localModel),
      stream: localStream,
      temperature: localTemperature,
      maxTokens: localMaxTokens,
    };
    // 「是不是来自某条预设」要在保存之前问，存完值就对不上了
    const sourcePreset = apiPresets.find(preset => preset.id === activePresetId);
    setLocalKey(nextConfig.apiKey);
    setLocalUrl(nextConfig.baseUrl);
    setLocalModel(nextConfig.model);
    commitApiConfig(nextConfig);
    setStatusMsg('配置已保存');
    setTimeout(() => setStatusMsg(''), 2000);
    if (sourcePreset && presetDiffersFromConfig(sourcePreset, nextConfig)) {
      setPresetWriteback({ presetId: sourcePreset.id, config: nextConfig });
    }
  };

  // 把刚保存的当前配置写回它原来那条预设。当前配置已经生效了，这里只动预设。
  const confirmPresetWriteback = () => {
    setPresetWriteback(null);
    if (!presetWriteback) return;
    const preset = apiPresets.find(item => item.id === presetWriteback.presetId);
    if (!preset) return;  // 弹窗开着的时候这条被删了
    updateApiPreset(preset.id, preset.name, { ...preset.config, ...presetWriteback.config });
    addToast(`已存回预设「${preset.name}」`, 'success');
  };

  // 模型弹窗：选定即保存生效（连同表单里的 URL / Key 一起，跟「保存配置」同一条路），
  // 不留「弹窗里点了确定、其实还没保存」的中间状态。× 关掉 = 放弃这次挑选。
  const openModelPicker = () => {
    modelBeforePickerRef.current = localModel;
    setShowModelModal(true);
  };

  const cancelModelPicker = () => {
    setLocalModel(modelBeforePickerRef.current);
    setShowModelModal(false);
  };

  const confirmModelPicker = (model: string) => {
    setLocalModel(model);
    setShowModelModal(false);
    handleSaveApi(model);
  };

  const handleSaveVisionApi = (enabled = localVisionEnabled) => {
    const nextVisionApi = {
      enabled,
      baseUrl: normalizeApiBaseUrl(localVisionUrl),
      apiKey: normalizeApiCredential(localVisionKey),
      model: normalizeApiModel(localVisionModel),
    };
    if (nextVisionApi.enabled && (!nextVisionApi.baseUrl || !nextVisionApi.apiKey || !nextVisionApi.model)) {
      addToast('开启识图 API 前，请填写完整的 URL、Key 和 Model', 'error');
      return;
    }
    setLocalVisionUrl(nextVisionApi.baseUrl);
    setLocalVisionKey(nextVisionApi.apiKey);
    setLocalVisionModel(nextVisionApi.model);
    updateApiConfig({ visionApi: nextVisionApi });
    setVisionStatusMsg(nextVisionApi.enabled ? '识图 API 已接入' : '已关闭，沿用原有识图方式');
    setTimeout(() => setVisionStatusMsg(''), 2200);
  };

  const handleToggleVisionApi = () => {
    const enabled = !localVisionEnabled;
    setLocalVisionEnabled(enabled);
    if (!enabled) {
      updateApiConfig({ visionApi: {
        baseUrl: '', apiKey: '', model: '', ...apiConfig.visionApi, enabled: false,
      } });
      setVisionStatusMsg('已关闭，沿用原有识图方式');
      setTimeout(() => setVisionStatusMsg(''), 2200);
    } else if (apiConfig.visionApi?.baseUrl && apiConfig.visionApi?.model) {
      updateApiConfig({ visionApi: { ...apiConfig.visionApi, enabled: true } });
      setVisionStatusMsg('识图 API 已接入');
      setTimeout(() => setVisionStatusMsg(''), 2200);
    } else {
      setVisionStatusMsg('请选择预设或填写完整的识图 API，自动保存后接入');
      setTimeout(() => setVisionStatusMsg(''), 2600);
    }
  };

  const loadVisionApiPreset = (preset: typeof apiPresets[0]) => {
    const next = visionApiConfigFromPreset(preset);
    setSelectedVisionPresetId(preset.id);
    setLocalVisionEnabled(true);
    setLocalVisionUrl(next.baseUrl);
    setLocalVisionKey(next.apiKey);
    setLocalVisionModel(next.model);
    setVisionTestResult(null);
    setVisionStatusMsg(`已载入预设：${preset.name}`);
    setTimeout(() => setVisionStatusMsg(''), 2200);
    addToast(`已将「${preset.name}」填入识图 API，保存后生效`, 'info');
  };

  const fetchVisionModels = async () => {
    const baseUrl = normalizeApiBaseUrl(localVisionUrl);
    const apiKey = normalizeApiCredential(localVisionKey);
    if (!baseUrl) { setVisionStatusMsg('请先填写识图 URL'); return; }
    setIsLoadingVisionModels(true);
    setVisionStatusMsg('正在拉取识图模型...');
    setVisionTestResult(null);
    try {
      const response = await fetch(`${baseUrl}/models`, {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const models = extractModelIds(await safeResponseJson(response));
      if (models.length === 0) {
        setVisionStatusMsg('模型列表为空或格式不兼容');
        return;
      }
      setAvailableVisionModels(models);
      try { localStorage.setItem(VISION_MODEL_LIST_STORAGE_KEY, JSON.stringify(models)); } catch { /* ignore */ }
      if (!models.includes(normalizeApiModel(localVisionModel))) {
        setLocalVisionModel(models[0]);
        setSelectedVisionPresetId(null);
      }
      setVisionStatusMsg(`获取到 ${models.length} 个识图模型`);
      setVisionModelFilter('');
      setShowVisionModelModal(true);
    } catch (error: any) {
      console.error('Fetch Vision Models Error', error);
      setVisionStatusMsg(`拉取失败${error?.message ? `：${error.message}` : ''}`);
    } finally {
      setIsLoadingVisionModels(false);
    }
  };

  const handleTestVisionApi = async () => {
    const config = {
      enabled: true,
      baseUrl: normalizeApiBaseUrl(localVisionUrl),
      apiKey: normalizeApiCredential(localVisionKey),
      model: normalizeApiModel(localVisionModel),
    };
    if (!config.baseUrl || !config.apiKey || !config.model) {
      setVisionTestResult('❌ 请先填写完整的 URL、Key 和 Model');
      return;
    }
    setTestingVisionApi(true);
    setVisionTestResult(null);
    try {
      const description = await describeImageWithVisionApi(VISION_API_TEST_IMAGE_DATA_URL, config, {
        appId: 'settings',
        appName: '设置',
        purpose: '测试连接',
      });
      setVisionTestResult(`✅ 识图成功 — ${description.slice(0, 80)}`);
      trackEvent('测试识图 API', { result: '成功' });
    } catch (error: any) {
      console.error('Test Vision API Error', error);
      setVisionTestResult(`❌ 识图失败：${error?.message || '未知错误'}`);
      trackEvent('测试识图 API', { result: '失败' });
    } finally {
      setTestingVisionApi(false);
    }
  };

  const buildOtherApiConfig = (overrides: Partial<APIConfig> = {}): Partial<APIConfig> => ({
      minimaxApiKey: localMiniMaxKey,
      minimaxGroupId: localMiniMaxGroupId,
      minimaxRegion: localMiniMaxRegion,
      aceStepApiKey: localAceStepKey,
      ttsProvider: localTtsProvider,
      sttProvider: localSttProvider,
      fishAudioApiKey: localFishKey,
      fishAudioModel: localFishModel,
      elevenLabsApiKey: localElevenLabsKey,
      elevenLabsModel: localElevenLabsModel,
      elevenLabsStability: localElevenLabsStability,
      elevenLabsSimilarityBoost: localElevenLabsSimilarityBoost,
      elevenLabsStyle: localElevenLabsStyle,
      elevenLabsUseSpeakerBoost: localElevenLabsUseSpeakerBoost,
      voicePrompts: {
        minimax: localVoicePromptMinimax.trim() ? localVoicePromptMinimax : undefined,
        fishaudio: localVoicePromptFish.trim() ? localVoicePromptFish : undefined,
        elevenlabs: localVoicePromptElevenLabs.trim() ? localVoicePromptElevenLabs : undefined,
        dateVoice: localVoicePromptDate.trim() ? localVoicePromptDate : undefined,
      },
      ...overrides,
  });

  const draftSttLookupConfig: Partial<APIConfig> = {
      ...apiConfig,
      minimaxApiKey: localMiniMaxKey,
      fishAudioApiKey: localFishKey,
      elevenLabsApiKey: localElevenLabsKey,
      ttsProvider: localTtsProvider,
      sttProvider: localSttProvider,
  };

  const voiceAutoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const voiceDirtyRef = useRef(false);
  const latestOtherBuilderRef = useRef(buildOtherApiConfig);
  latestOtherBuilderRef.current = buildOtherApiConfig;

  const commitOtherApisNow = (overrides: Partial<APIConfig> = {}) => {
    if (voiceAutoSaveTimerRef.current) {
      clearTimeout(voiceAutoSaveTimerRef.current);
      voiceAutoSaveTimerRef.current = null;
    }
    voiceDirtyRef.current = false;
    updateApiConfig(buildOtherApiConfig(overrides));
    setOtherStatusMsg('已自动保存');
    setTimeout(() => setOtherStatusMsg(''), 1800);
  };

  const scheduleOtherApisAutoSave = (overrides: Partial<APIConfig> = {}) => {
    voiceDirtyRef.current = true;
    if (voiceAutoSaveTimerRef.current) clearTimeout(voiceAutoSaveTimerRef.current);
    voiceAutoSaveTimerRef.current = setTimeout(() => {
      voiceAutoSaveTimerRef.current = null;
      voiceDirtyRef.current = false;
      updateApiConfig(latestOtherBuilderRef.current(overrides));
      setOtherStatusMsg('已自动保存');
      setTimeout(() => setOtherStatusMsg(''), 1800);
    }, 600);
  };

  useEffect(() => {
    return () => {
      if (voiceAutoSaveTimerRef.current) {
        clearTimeout(voiceAutoSaveTimerRef.current);
        voiceAutoSaveTimerRef.current = null;
      }
      if (voiceDirtyRef.current) {
        voiceDirtyRef.current = false;
        updateApiConfig(latestOtherBuilderRef.current());
      }
    };
  }, []);

  const renderVoicePrompt = (
    key: keyof NonNullable<APIConfig['voicePrompts']>, title: string, hint: string,
    value: string, setValue: (text: string) => void, template: string,
  ) => (
    <VoicePromptEditor title={title} hint={hint} value={value} template={template}
      onChange={text => { setValue(text); scheduleOtherApisAutoSave(); }}
      onBlur={() => commitOtherApisNow()}
      onApply={text => {
        setValue(text);
        commitOtherApisNow({ voicePrompts: { ...buildOtherApiConfig().voicePrompts, [key]: text || undefined } });
      }} />
  );

  const handleSaveOtherApis = () => commitOtherApisNow();

  // 选「谁来做语音生成」立即落库——不需要再点下面的保存。
  // 连同当前「语音与写歌」草稿一起提交（与保存按钮同一份 payload）：一是即时生效，
  // 二是避免 [apiConfig] 同步 effect 把刚填、还没保存的 Key 草稿冲掉。
  const selectTtsProvider = (provider: TtsProvider) => {
    setLocalTtsProvider(provider);
    updateApiConfig(buildOtherApiConfig({ ttsProvider: provider }));
    const providerLabel = provider === 'fishaudio' ? '鱼声 Fish' : provider === 'elevenlabs' ? 'ElevenLabs' : 'MiniMax';
    addToast(`语音生成已切换至 ${providerLabel}`, 'success');
  };

  const selectSttProvider = (provider: SttProvider) => {
    if (!isSttProviderConfigured(provider, draftSttLookupConfig)) {
      const opt = STT_PROVIDER_OPTIONS.find(o => o.id === provider);
      addToast(opt?.keyHint || '请先在上方填写对应平台的 API Key', 'error');
      return;
    }
    setLocalSttProvider(provider);
    updateApiConfig(buildOtherApiConfig({ sttProvider: provider }));
    addToast(`语音转文字已切换至 ${getSttProviderLabel(provider)}`, 'success');
  };

  // 选鱼声模型：立即落库（同上，连带草稿一起提交，避免被同步 effect 冲掉）。
  const selectFishModel = (model: string) => {
    setLocalFishModel(model);
    updateApiConfig(buildOtherApiConfig({ fishAudioModel: model }));
  };

  // ElevenLabs 模型会改变可用的语音标签，因此和鱼声模型一样立即落库。
  const selectElevenLabsModel = (model: string) => {
    setLocalElevenLabsModel(model);
    updateApiConfig(buildOtherApiConfig({ elevenLabsModel: model }));
  };

  const fetchModels = async () => {
    const baseUrl = normalizeLlmBaseUrl(normalizeApiBaseUrl(localUrl), localApiType);
    const apiKey = normalizeApiCredential(localKey);
    if (!baseUrl) { setStatusMsg('请先填写 URL'); return; }
    setIsLoadingModels(true);
    setStatusMsg('正在连接...');
    try {
        const response = await fetchLlm(`${baseUrl}/models`, {
            __sullySettingsModelBase: baseUrl,
            method: 'GET',
            headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' }
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await safeResponseJson(response);
        // Support common OpenAI-compatible and nested gateway response formats.
        const models = extractModelIds(data);
        if (models.length > 0) {
            setAvailableModels(models);
            openModelPicker();
            // 还没填过模型才顺手预选第一个；手填的名字不在列表里也照样保留
            //（不少中转的 /models 列不全），换不换由用户在弹窗里定。
            if (!localModel.trim()) setLocalModel(models[0]);
            setStatusMsg(`获取到 ${models.length} 个模型`);
        } else { setStatusMsg('模型列表为空或格式不兼容'); }
    } catch (error: any) {
        console.error(error);
        setStatusMsg(`连接失败${error?.message ? `：${error.message}` : ''}`);
    } finally {
        setIsLoadingModels(false);
    }
  };

  // 一键清理「幽灵表情包」残留：先 dryRun 扫描，弹确认后才真正删。
  // 残留的来历：旧版本删角色不会级联清理表情分类，只对已删角色可见的专属分类
  // 会卡在数据库里——单聊面板看不到（也删不掉），群聊面板却能看到。
  const [isCleaningResidue, setIsCleaningResidue] = useState(false);
  const handleCleanupResidue = async () => {
      if (isCleaningResidue) return;
      setIsCleaningResidue(true);
      try {
          const validIds = (await DB.getAllCharacters()).map(c => c.id);
          const scan = await DB.cleanupEmojiResidue(validIds, { dryRun: true });
          if (scan.removedCategories.length === 0 && scan.fixedCategories.length === 0 && scan.removedEmojiCount === 0) {
              addToast('未发现表情包残留 ✨', 'success');
              return;
          }
          const lines = [
              scan.removedCategories.length > 0 ? `• 删除 ${scan.removedCategories.length} 个失效专属分类：${scan.removedCategories.map(c => `「${c.name}」`).join('、')}` : '',
              scan.removedEmojiCount > 0 ? `• 删除 ${scan.removedEmojiCount} 个随分类失效/无主的表情` : '',
              scan.fixedCategories.length > 0 ? `• 修复 ${scan.fixedCategories.length} 个分类里指向已删角色的绑定：${scan.fixedCategories.map(c => `「${c.name}」`).join('、')}` : '',
          ].filter(Boolean).join('\n');
          const ok = await requestConfirm({
              title: '清理无主表情分类？',
              message: (
                  <div className="space-y-2">
                      <p>扫描到以下残留（角色已删除，但表情包仍保留）：</p>
                      <div className="whitespace-pre-line text-xs text-slate-600 bg-slate-50 rounded-xl p-2.5">{lines}</div>
                      <p className="text-xs text-red-600">此操作不可撤销。</p>
                  </div>
              ),
              confirmText: '确认清理',
          });
          if (!ok) return;
          const report = await DB.cleanupEmojiResidue(validIds);
          addToast(`清理完成：删除 ${report.removedCategories.length} 个分类、${report.removedEmojiCount} 个表情${report.fixedCategories.length > 0 ? `，修复 ${report.fixedCategories.length} 处绑定` : ''}`, 'success');
      } catch (err) {
          console.error('[Settings] 表情包残留清理失败', err);
          addToast('清理失败，请重试', 'error');
      } finally {
          setIsCleaningResidue(false);
      }
  };

  const handleExport = async (mode: 'text_only' | 'media_only' | 'full') => {
      const includesSettings = mode !== 'media_only';
      // 媒体包不含设置，带不带密钥无从谈起，不报这一项。
      trackEvent('导出本地备份', { scope: mode, ...(includesSettings ? { API密钥: exportApiKeys ? '带' : '不带' } : {}) });
      try {
          // 二次确认：整包备份（full / text_only）默认包含 API 密钥等设置——这是预期行为，
          // 但绝不能发给别人。media_only 不含密钥和聊天文字，仍有名字、相册和聊天图片，如实说明。
          const includesKeys = includesSettings && exportApiKeys;
          const includesBackend = includesSettings && exportBackendConnection;
          const msg = includesKeys && includesBackend
              ? '该导出数据包含了明文密钥，以及主动消息 2.0 的后端连接（Worker 地址与主密钥）。获得此文件的人可以连接你的 Worker，请勿发送给任何人'
              : includesKeys
              ? '该导出数据包含了明文密钥，请勿发送给任何人'
              : includesBackend
              ? '该导出数据包含主动消息 2.0 的后端连接（Worker 地址与主密钥）。获得此文件的人可以连接你的 Worker，请勿发送给任何人'
              : includesSettings
              ? '该导出数据不含 API 密钥，但包含聊天记录等个人数据'
              : '此媒体包不含 API 密钥和聊天文字，但包含用户名、角色名、头像、相册与聊天图片等个人内容';
          // 作者码和密码丢了无法找回：带走时说明文件里有，不带时提醒另行保存
          const author = includesSettings && packageHas('beautySubmission') && readRememberedBeautyAuthor()
              ? includesKeys ? '文件包含美化作者身份（作者码与密码）。' : '文件不包含美化作者身份（作者码与密码），请另行保存。' : '';
          const warn = includesKeys || includesBackend;
          const ok = await requestConfirm({
              title: warn ? '导出前安全提醒' : includesSettings ? '确认导出' : '确认导出媒体包',
              message: author ? <div className="space-y-2"><p>{msg}</p><p>{author}</p></div> : msg,
              confirmText: '继续导出',
              cancelText: '取消',
              variant: warn ? 'warning' : 'info',
          });
          if (!ok) {
              trackEvent('取消导出前的密钥确认', { mode });
              return;
          }

          // Trigger export (Context handles loading state UI)
          setExportMissingAssets([]);
          const controller = new AbortController();
          backupClockStart.current = performance.now();
          setExportController(controller);
          let blob: Blob;
          try {
              blob = await exportSystem(mode, { userScope: exportUserScope, onMissingAssets: setExportMissingAssets, signal: controller.signal });
          } catch (error) {
              // 只在打包读取失败后提供自救入口。取消、保存失败和云端任务不进入抢救流程。
              if (controller.signal.aborted || !isLargeValueReadError(error)) throw error;
              trackEvent('导出备份失败', { mode });
              setRescueOptions({ scope: exportUserScope, includeApiKeys: includesKeys });
              return;
          } finally {
              backupClockStart.current = 0;
              setExportController(null);
          }
          // Bind completion to this particular ZIP, including its manual download link.
          let recorded = false;
          const recordBackupOnce = () => {
              if (recorded) return;
              recorded = true;
              markBackupDone();
          };
          
          const fileName = `Sully_Backup_${mode}_${new Date().toISOString().slice(0, 10)}.zip`;
          if (!Capacitor.isNativePlatform()) {
              // 网页额外保留一条手动下载链接，作为浏览器禁用文件分享/自动下载时的最终救援。
              if (downloadUrlRef.current) URL.revokeObjectURL(downloadUrlRef.current);
              const url = URL.createObjectURL(blob);
              downloadUrlRef.current = url;
              recordManualBackupRef.current = recordBackupOnce;
              setDownloadUrl(url);
              setDownloadFileName(fileName);
              setExportSaveCancelled(false);
              setShowExportModal(true);
          }
          try {
              const result = await shareOrDownloadBlob({
                  blob, fileName, shareTitle: 'Sully Backup', nativeChunked: true, systemBackup: true,
              });
              // 原生壳的系统备份取消也报已交出，走到这里的取消只来自网页分享面板，能确定没保存下来。
              if (result === 'cancelled') setExportSaveCancelled(true);
              else recordBackupOnce();
          } finally {
              if (Capacitor.isNativePlatform()) await releaseBackupBlob(blob).catch(error => console.warn('[backup] 临时文件清理失败', error));
          }
      } catch (e: any) {
          if (e?.name === 'AbortError') { addToast('已取消导出', 'info'); return; }
          // 只报导出档位，错误文案是动态串不能进属性
          trackEvent('导出备份失败', { mode });
          addToast(e.message, 'error');
      }
  };

  // 本地导入和云端恢复共用。备份里带着后端地址时问一句：程序分不清这份文件是自己的
  // 还是别人的（换新设备时用户 id 本来就对不上），只有拿着文件的人知道，所以把话问出去。
  // 「仅导入数据」继续恢复；返回、关闭和离开页面都不是选择，整个恢复取消。
  const confirmBackendRestore = async (addresses: string[], replacesWorker: boolean) => {
      const choice = await askBackendRestore(addresses, replacesWorker);
      if (choice === 'cancel') throw new BackupImportCancelledError();
      return choice === 'confirm';
  };
  const askBackendRestore = (addresses: string[], replacesWorker: boolean) => requestChoice({
      title: '连接备份中的后端？',
      message: (
          <div className="space-y-2">
              {/* 地址可能有很多条，放在说明后面，免得把决定怎么选的话挤到滚动区外 */}
              <p>如果此备份由你本人导出，请选择「连接后端」。</p>
              <p>如果此备份由他人提供，请选择「仅导入数据」。连接后，你的 API 密钥、登录凭据和聊天记录可能发送到对方的服务器。</p>
              {replacesWorker && <p>连接后，本机现有主动消息后端的连接信息与主密钥将被替换。主密钥未另行保存的，原后端上已加密的数据将无法解密。</p>}
              <p className="text-xs text-slate-500">选择「仅导入数据」时，以下后端的地址与密钥保留本机现有的设置，其他数据照常导入。</p>
              <div className="font-mono text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 break-all text-slate-700 space-y-1">{addresses.map(address => <p key={address}>{address}</p>)}</div>
          </div>
      ),
      confirmText: '连接后端',
      alternativeText: '仅导入数据',
      variant: 'warning',
  });

  const confirmBeautyAuthorRestore = async ({ local, backup }: BeautyAuthorConflict) => {
      const choice = await requestChoice({
          title: '保留本机的美化作者身份？',
          message: (
              <div className="space-y-2">
                  <p>{backup === local ? '备份与本机的美化作者身份作者码相同，密码不同。' : '备份与本机的美化作者身份不同。'}</p>
                  <div className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-700 space-y-1">
                      <p>本机：<span className="font-mono break-all">{local}</span></p>
                      <p>备份：<span className="font-mono break-all">{backup}</span></p>
                  </div>
                  <p>选择「使用备份中的」后，本机现有的作者码与密码将被替换，未另行保存则无法找回。</p>
              </div>
          ),
          confirmText: '保留本机的',
          alternativeText: '使用备份中的',
          variant: 'info',
      });
      if (choice === 'cancel') throw new BackupImportCancelledError();
      return choice === 'alternative';
  };

  const confirmCanaryRestore = () => requestConfirm({
      title: '恢复来自 canary 的备份？',
      message: (
          <div className="space-y-2">
              <p>此备份导出自 <b>canary 测试通道</b>，而当前正在运行正式版。</p>
              <p>如果备份里包含尚未合并进正式版的新功能字段，恢复后这些新字段可能暂时不显示或被忽略；确认不兼容的实验改动会在写入前自动拦截。</p>
              <p className="text-xs text-slate-500">确定继续在正式版恢复此备份吗？</p>
          </div>
      ),
      confirmText: '继续恢复',
      cancelText: '取消',
      variant: 'warning',
  });

  const confirmLegacyEmotionApi = () => requestConfirm({
      title: '情绪 API 需要重新配置',
      message: (
          <div className="space-y-2">
              <p>此备份导出自旧版本，角色各自的情绪 API 恢复后不再生效。</p>
              <p>情绪 API 现为全局设置，恢复后可在聊天的日程面板里重新配置「情绪 / 意识流 API」；未配置时使用主对话 API。</p>
          </div>
      ),
      confirmText: '继续恢复',
      cancelText: '取消',
      variant: 'warning',
  });

  /**
   * 本地导入和云端恢复共用：包的格式读出来之后问一次。多用户备份按包里的用户编号恢复，动到的不一定是当前用户，
   * 所以逐个列出会覆盖和新建的用户。
   */
  const confirmRestore = (source: string, plan: BackupRestorePlan) => {
      const media = plan.kind === 'media' || plan.kind === 'current' && plan.mode === 'media_only';
      // 名单可能很长，只列前几个，其余写总数
      const list = (names: string[]) => { const named = names.filter(Boolean); return named.length > 8 ? `${named.slice(0, 8).join('、')} 等 ${names.length} 个` : named.join('、') || `${names.length} 个`; };
      const line = (label: string, names: string[]) => names.length > 0 && <p className="break-words">{label}：<b>{list(names)}</b></p>;
      const changes = (change: CharacterChange, user = '') => <>
          {change.unrelated && <p className="break-words font-bold text-red-600">备份中的角色与{user || '当前用户'}在本机的角色全部不同，此备份可能不属于同一位用户。</p>}
          {change.removed && line(`${user}恢复后将清除的本机角色`, change.removed)}
      </>;
      const textOnly = <p>此备份仅含文字，本机现有的图片、音频与字体不受影响，表情、贴纸、装扮等图片素材与相册照片同样保留；备份中没有的角色、聊天等文字记录会连同其中的图片一并清除。仍缺少的图片可再导入同一时间导出的媒体备份补回。</p>;
      const cloud = 'clearsCloud' in plan && plan.clearsCloud && <p>恢复后本机不存在的角色，其主动消息的云端任务与数据会一并清除。多台设备共用同一后端时，仅存在于其他设备的角色也会受影响。</p>;
      if (media) return requestConfirm({
          title: '用媒体备份补充图片？',
          message: (
              <div className="space-y-2">
                  <p className="break-words">备份文件：{source}</p>
                  {plan.kind === 'media' && <>
                      {line('将补充图片的用户', plan.fill)}
                      {line('不在本机、将跳过的用户', plan.skip)}
                      {plan.untouched !== undefined && <p className="break-words">备份不包含当前用户「{plan.untouched}」，当前用户的数据不受影响。</p>}
                  </>}
                  {plan.missing && line('不在本机、图片将跳过的角色', plan.missing)}
                  <p>{'patched' in plan && plan.patched
                      ? '仅补充空缺的图片与素材，不覆盖现有图片和文字，不新建用户。'
                      : '此备份由旧版本导出：同一角色的头像、立绘与装扮会替换为备份中的内容，不新建用户。'}</p>
              </div>
          ),
          confirmText: '确认导入',
          variant: 'warning',
      });
      if (plan.kind !== 'spaces') return requestConfirm({
          title: '用备份文件覆盖当前数据？',
          message: (
              <div className="space-y-2">
                  <p className="break-words">将导入「{source}」并覆盖当前用户空间数据（主动消息 2.0 救援文件会自动迁入独立用户；如需保留现有数据，请取消并改用「从其他网址 / App 迁入独立用户」）。</p>
                  {plan.kind === 'current' && changes(plan)}
                  {plan.kind === 'current' && plan.mode === 'text_only' && textOnly}
                  {cloud}
              </div>
          ),
          confirmText: '确认覆盖',
          variant: 'danger',
      });
      const covering = plan.overwrite.length > 0;
      return requestConfirm({
          title: covering ? '用备份文件覆盖用户数据？' : '从备份文件恢复用户？',
          message: (
              <div className="space-y-2">
                  <p className="break-words">备份文件：{source}</p>
                  {line('将覆盖的用户', plan.overwrite.map(user => user.backupName ? `${user.name}（备份中的名字：${user.backupName}）` : user.name))}
                  {plan.overwrite.some(user => user.backupName) && <p>名字不同的用户，恢复后使用备份中的名字。</p>}
                  {plan.overwrite.map((user, index) => <React.Fragment key={index}>{changes(user, `「${user.name}」`)}</React.Fragment>)}
                  {line('将新建的用户', plan.create)}
                  {plan.leaves && <p className="break-words">备份不包含当前用户「{plan.leaves.current}」，当前用户的数据不受影响。恢复完成后将切换到「{plan.leaves.next}」。</p>}
                  {covering && plan.mode === 'text_only' && textOnly}
                  {plan.sharedSettings && <p>API 配置等各用户共用的设置会替换为备份中的内容{plan.clearsSettings && '，备份中没有的会清除'}。</p>}
                  {cloud}
              </div>
          ),
          confirmText: covering ? '确认覆盖' : '确认恢复',
          variant: covering ? 'danger' : 'warning',
      });
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>, asNewUsers = false) => {
      const file = e.target.files?.[0];
      if (importInputRef.current) importInputRef.current.value = '';
      if (independentImportInputRef.current) independentImportInputRef.current.value = '';
      if (!file) return;

      // Pass the File object directly to importSystem
      try {
          await importSystem(file, { asNewUsers, confirmRestore: plan => confirmRestore(file.name, plan), confirmBackendRestore, confirmBeautyAuthorRestore, confirmCanaryRestore, confirmLegacyEmotionApi });
      } catch (err: any) {
          if (isBackupImportCancelled(err)) return; // 失败原因已由 importSystem 记进日志
          // 只上报归类后的固定枚举：报错原文（可能含文件路径/内容片段）只留在 console
          const rawMessage = String(err?.message || '');
          trackEvent('导入备份失败', {
              source: file.name.toLowerCase().endsWith('.zip') ? 'zip' : 'json',
              reason:
                  /无效的文件格式/.test(rawMessage) ? 'invalid_file_format'
                  : /缺少 data\.json/.test(rawMessage) ? 'missing_data_json'
                  : /manifest\.json 解析失败/.test(rawMessage) ? 'bad_manifest'
                  : /JSON 格式错误/.test(rawMessage) ? 'json_syntax'
                  : restoreFailureReason(err) ?? 'other',
          });
          const details = errorDetails(err);
          showError('导入失败', details, undefined, backupErrorForLog(err, details));
          addToast('导入失败，错误信息已展开', 'error');
      }
  };

  const deliverStandaloneBackup = async (blob: Blob, fileName: string, shareTitle: string) => {
      setExportMissingAssets([]);
      recordManualBackupRef.current = null; // 模型备份不算系统备份
      if (!Capacitor.isNativePlatform()) {
          if (downloadUrlRef.current) URL.revokeObjectURL(downloadUrlRef.current);
          const url = URL.createObjectURL(blob);
          downloadUrlRef.current = url;
          setDownloadUrl(url);
          setDownloadFileName(fileName);
          setExportSaveCancelled(false);
          setShowExportModal(true);
      }
      const result = await shareOrDownloadBlob({ blob, fileName, shareTitle, nativeChunked: true });
      if (result === 'cancelled') setExportSaveCancelled(true);
      return result;
  };

  const handleAvatarModelExport = async () => {
      if (avatarModelBackupBusy) return;
      setAvatarModelBackupBusy(true);
      setAvatarModelBackupProgress({ phase: 'scan', done: 0, total: 1, label: '正在读取本地模型…' });
      try {
          const blob = await createAvatarModelBackup(setAvatarModelBackupProgress);
          const fileName = `Sully_Models_${new Date().toISOString().slice(0, 10)}_${Date.now()}.zip`;
          // 取消时弹窗已经说了「备份保存中断」，不再弹一条相反的成功提示
          if (await deliverStandaloneBackup(blob, fileName, 'Sully 模型备份') !== 'cancelled') {
              addToast(`模型备份已生成（${formatBackupBytes(blob.size)}）`, 'success');
          }
      } catch (error: any) {
          const details = errorDetails(error);
          showError('模型备份导出失败', details);
          addToast(error?.message || '模型备份导出失败', 'error');
      } finally {
          setAvatarModelBackupBusy(false);
          setAvatarModelBackupProgress(null);
          void refreshAvatarModelInventory();
      }
  };

  const handleAvatarModelImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files || []);
      if (!files.length || avatarModelBackupBusy) return;
      setAvatarModelBackupBusy(true);
      let restored = 0;
      let skipped = 0;
      let restoredBytes = 0;
      const restoredModels = new Map<string, Pick<CharacterProfile, 'videoAvatar' | 'videoAvatarWardrobe'>>();
      try {
          for (let fileIndex = 0; fileIndex < files.length; fileIndex++) {
              const file = files[fileIndex];
              const result = await restoreAvatarModelBackup(file, progress => {
                  setAvatarModelBackupProgress({
                      ...progress,
                      label: files.length > 1 ? `[${fileIndex + 1}/${files.length}] ${progress.label}` : progress.label,
                  });
              }, (character, model) => {
                  restored++;
                  restoredBytes += model.byteLength;
                  restoredModels.set(character.id, { videoAvatar: character.videoAvatar, videoAvatarWardrobe: character.videoAvatarWardrobe });
              });
              skipped += result.skipped;
          }
          await refreshAvatarModelInventory();
          addToast(
              skipped > 0
                  ? `已恢复 ${restored} 个模型，跳过 ${skipped} 个未找到的角色`
                  : `已顺序恢复 ${restored} 个模型（${formatBackupBytes(restoredBytes)}）`,
              skipped > 0 ? 'info' : 'success',
          );
      } catch (error: any) {
          const details = errorDetails(error);
          showError('模型备份导入失败', details);
          addToast(restored > 0 ? `已恢复 ${restored} 个模型后中断` : '模型备份导入失败', 'error');
      } finally {
          for (const [id, models] of restoredModels) updateCharacter(id, models);
          setAvatarModelBackupBusy(false);
          setAvatarModelBackupProgress(null);
          if (avatarModelBackupInputRef.current) avatarModelBackupInputRef.current.value = '';
      }
  };
  // Cloud Backup Handlers
  const handleTestCloudConnection = async () => {
      setCloudTesting(true);
      setCloudTestResult('');
      try {
          const { testConnection } = await import('../utils/webdavClient');
          const tempConfig = { ...cloudBackupConfig, webdavUrl: cbUrl, username: cbUsername, password: cbPassword, remotePath: cbPath };
          const result = await testConnection(tempConfig);
          setCloudTestResult(result.ok ? `✓ ${result.message}` : `✗ ${result.message}`);
          // 失败原因收敛成固定几类，地址/账号/密码与原始报错都不上报
          if (result.ok) {
              trackEvent('测试 WebDAV 连接', { result: '成功' });
          } else {
              const m = result.message || '';
              trackEvent('测试 WebDAV 连接', {
                  result: '失败',
                  failure_kind:
                      /认证失败|权限不足/.test(m) ? 'auth_401'
                      : /无法(?:自动)?创建/.test(m) ? 'dir_missing_uncreatable'
                      : /服务器返回|网关异常|HTTP \d{3}/.test(m) ? 'http_status'
                      : 'network_error',
              });
          }
      } catch (e: any) {
          trackEvent('测试 WebDAV 连接', { result: '失败', failure_kind: 'network_error' });
          setCloudTestResult(`✗ ${e.message}`);
      }
      setCloudTesting(false);
  };

  const handleSaveCloudConfig = () => {
      updateCloudBackupConfig({
          enabled: true,
          provider: 'webdav',
          webdavUrl: cbUrl, username: cbUsername, password: cbPassword,
          remotePath: cbPath,
      });
      addToast('云端备份配置已保存', 'success');
      setShowCloudModal(false);
  };

  // 保存 / 恢复主代理 Worker 地址
  // 主动消息那边的搜索、Notion、飞书全经这个地址转发（tool_config.proxyWorkerUrl），
  // 所以改完必须把 tool_config 重传一次——不然云端还指着旧地址，角色到点的工具全静默失灵。
  const handleSaveProxyWorker = () => {
      const raw = proxyWorkerInput.trim();
      if (raw && !/^https?:\/\//i.test(raw)) {
          addToast('地址必须以 http:// 或 https:// 开头', 'error');
          trackEvent('代理地址格式被拒');
          return;
      }
      setProxyWorkerUrl(raw);                 // 传空 / 默认地址 → 自动回落默认
      const applied = getProxyWorkerUrl();
      setProxyWorkerInput(applied);
      // 上云那份的 proxyWorkerUrl 是现算的（读 getProxyWorkerUrl），所以要在生效之后再传。
      syncAmsgToolConfig(realtimeConfig);
      if (applied === DEFAULT_PROXY_WORKER) trackEvent('恢复默认代理 Worker', { via: 'save-empty' });
      addToast(applied === DEFAULT_PROXY_WORKER ? '已恢复为默认 Worker' : 'Worker 地址已保存', 'success');
  };

  const handleResetProxyWorker = () => {
      setProxyWorkerUrl('');
      setProxyWorkerInput(getProxyWorkerUrl());
      syncAmsgToolConfig(realtimeConfig);
      trackEvent('恢复默认代理 Worker', { via: 'reset-button' });
      addToast('已恢复为默认 Worker', 'info');
  };

  const handleCheckFirecrawl = async () => {
      const key = firecrawlKeyInput.trim();
      if (!key) {
          setFirecrawlApiKey('');
          setFirecrawlUsage(null);
          setFirecrawlCheckResult({ ok: false, text: '请先填写 Firecrawl API Key' });
          return;
      }
      setFirecrawlChecking(true);
      setFirecrawlCheckResult(null);
      try {
          const usage = await getFirecrawlCreditUsage(key);
          setFirecrawlApiKey(key);
          setFirecrawlKeyInput(key);
          setFirecrawlUsage(usage);
          setFirecrawlCheckResult({ ok: true, text: 'Key 有效，网页读取已启用' });
          addToast('Firecrawl 已连接', 'success');
      } catch (error: any) {
          setFirecrawlUsage(null);
          setFirecrawlCheckResult({ ok: false, text: error?.message || 'Firecrawl 连接失败' });
      } finally {
          setFirecrawlChecking(false);
      }
  };

  const handleClearFirecrawl = () => {
      setFirecrawlApiKey('');
      setFirecrawlKeyInput('');
      setFirecrawlUsage(null);
      setFirecrawlCheckResult(null);
      addToast('已停用 Firecrawl，网页读取将继续使用原有方式', 'info');
  };

  const handleCloudBackup = async (mode: 'text_only' | 'full') => {
      try { await cloudBackupToWebDAV(mode); } catch { /* toast handled in context */ }
  };

  const handleOpenCloudRestore = async () => {
      setShowCloudRestoreModal(true);
      setCloudBackupFiles([]);
      setCloudBackupListState('loading');
      setCloudBackupListError('');
      try {
          const files = await listCloudBackups();
          setCloudBackupFiles(files);
          setCloudBackupListState('ready');
          trackEvent('加载云端备份列表', { provider: cloudBackupConfig.provider === 'github' ? 'github' : 'webdav', result: '成功' });
      } catch (error: any) {
          const message = error?.message || '获取云端备份列表失败';
          setCloudBackupListError(message);
          setCloudBackupListState('error');
          trackEvent('加载云端备份列表', { provider: cloudBackupConfig.provider === 'github' ? 'github' : 'webdav', result: '失败' });
          addToast(message, 'error');
      }
  };

  const handleCloudRestore = async (file: import('../types').CloudBackupFile) => {
      if (file.status === 'incomplete') {
          addToast(file.statusMessage || '此备份上传未完成，暂时无法恢复', 'error');
          return;
      }
      const ok = await requestConfirm({
          title: '下载云端备份？',
          message: `将下载「${file.name}」${file.size > 0 ? `（${(file.size / 1024 / 1024).toFixed(1)} MB）` : ''}。下载完成后列出恢复内容，并再次确认。`,
          confirmText: '下载',
          variant: 'info',
      });
      if (!ok) return;
      setShowCloudRestoreModal(false);
      try {
          await cloudRestoreFromWebDAV(file, { confirmRestore: plan => confirmRestore(file.name, plan), confirmBackendRestore, confirmBeautyAuthorRestore, confirmCanaryRestore, confirmLegacyEmotionApi });
      } catch (err: any) {
          if (isBackupImportCancelled(err)) return;
          // 只区分「下载阶段」还是「导入阶段」，报错原文只进 showError / console
          trackEvent('从云端恢复失败', {
              provider: cloudBackupConfig.provider === 'github' ? 'github' : 'webdav',
              stage: /^恢复失败/.test(String(err?.message || '')) ? 'import' : 'download',
          });
          const details = errorDetails(err);
          showError('云端恢复失败', details, undefined, backupErrorForLog(err, details));
      }
  };

  // GitHub backup handlers — single "测试并连接" button does verify-token +
  // ensure-repo, persists owner/login on success so users never type 'owner'.
  const handleTestGithub = async () => {
      if (!ghToken.trim()) {
          trackEvent('测试并连接 GitHub', { result: '失败', failure_stage: 'no_token' });
          setGhTestResult('✗ 请先粘贴 Token');
          return;
      }
      // 网页里直连 GitHub 传不了附件（GitHub 的附件服务器不回应网页的跨域请求，见 docs/backup-pipeline.md
      // 「平台事实」），令牌测试却能通过。所以连接前先把中转问清楚：中转要用户点头才开，不点头就不连，连上也用不了。
      if (!ghUseProxy && !Capacitor.isNativePlatform()) {
          setGhRelayAsk(true);
          return;
      }
      await connectGithub(ghUseProxy);
  };

  const acceptGithubRelay = () => {
      setGhRelayAsk(false);
      handleGithubProxyToggle(true);
      void connectGithub(true);
  };

  const declineGithubRelay = () => {
      setGhRelayAsk(false);
      trackEvent('测试并连接 GitHub', { result: '失败', failure_stage: 'relay_declined' });
      setGhTestResult('✗ 未开启中转，网页中的 GitHub 备份无法运行，保持关闭');
  };

  const connectGithub = async (useProxy: boolean) => {
      setGhTesting(true);
      setGhTestResult('');
      try {
          const { testConnection } = await import('../utils/githubClient');
          const result = await testConnection({
              ...cloudBackupConfig,
              githubToken: ghToken.trim(),
              githubRepo: ghRepo.trim() || 'sully-backup',
              githubUseProxy: useProxy,
              githubProxyConsentVersion: useProxy ? 1 : undefined,
          });
          setGhTestResult(result.ok ? `✓ ${result.message}` : `✗ ${result.message}`);
          // 失败时只报卡在哪一步：token 校验没过 → 没有 login，仓库准备没过 → 有 login
          trackEvent('测试并连接 GitHub', result.ok
              ? { result: '成功' }
              : { result: '失败', failure_stage: result.login ? 'ensure_repo' : 'verify_token' });
          if (result.ok && result.login) {
              updateCloudBackupConfig({
                  enabled: true,
                  provider: 'github',
                  githubToken: ghToken.trim(),
                  githubOwner: result.login,
                  githubRepo: ghRepo.trim() || 'sully-backup',
                  githubUseProxy: useProxy,
                  githubProxyConsentVersion: useProxy ? 1 : undefined,
              });
          }
      } catch (e: any) {
          trackEvent('测试并连接 GitHub', { result: '失败', failure_stage: 'exception' });
          setGhTestResult(`✗ ${e?.message || '连接失败'}`);
      }
      setGhTesting(false);
  };

  const handleGithubProxyToggle = (enabled: boolean) => {
      setGhUseProxy(enabled);
      // 勾选本身就是用户对中转的明确同意，立即持久化。旧行为只有再次完成
      // “测试并连接”才保存，用户可能勾完直接关闭，实际上传仍在走直连。
      updateCloudBackupConfig({
          githubUseProxy: enabled,
          githubProxyConsentVersion: enabled ? 1 : undefined,
      });
      trackEvent('切换 GitHub 备份线路', { route: enabled ? 'cloudflare_worker' : 'direct' });
      addToast(
          enabled ? '已改用应用内 Cloudflare 中转，下次备份立即生效'
              : Capacitor.isNativePlatform() ? '已改为直连 GitHub 附件域名'
              : '已关闭中转。网页里 GitHub 备份将无法运行，重新勾选即可恢复',
          'info',
      );
  };

  const handleDisableCloud = () => {
      trackEvent('关闭云端备份', { provider: cloudBackupConfig.provider === 'github' ? 'github' : 'webdav' });
      updateCloudBackupConfig({ enabled: false });
      setShowCloudModal(false);
      setShowGithubModal(false);
      addToast('云端备份已关闭', 'info');
  };

  // One-click provider switch — if the target provider was already configured
  // before, just flip the 'provider' field and show a toast. Otherwise open
  // the setup modal. Critically: switching does NOT touch the other side's
  // saved credentials, so old WebDAV users keep their old backups visible
  // when they switch back.
  const switchToGithub = () => {
      trackEvent('切换云端备份服务商', { to: 'github' });
      if (cloudBackupConfig.githubToken && cloudBackupConfig.githubOwner) {
          updateCloudBackupConfig({ provider: 'github' });
          addToast(`已切换到 GitHub @${cloudBackupConfig.githubOwner}`, 'success');
      } else {
          setShowGithubModal(true);
      }
  };
  const switchToWebDAV = () => {
      trackEvent('切换云端备份服务商', { to: 'webdav' });
      if (cloudBackupConfig.webdavUrl && cloudBackupConfig.username) {
          updateCloudBackupConfig({ provider: 'webdav' });
          addToast('已切换回 WebDAV，旧备份仍保留', 'success');
      } else {
          setShowCloudModal(true);
      }
  };

  // 重置会先清云端再删本地，清云端要发几个请求，所以按钮得自己顶着「进行中」。
  // 顺利的话页面直接刷新，下面这些 setState 都执行不到。
  const confirmReset = async () => {
      setResetting(true);
      try {
          const result = await resetSystem();
          if (result.status === 'cloud-cleanup-failed') {
              setShowResetConfirm(false);
              setResetCloudFailure({ workerUrl: result.workerUrl, detail: result.detail });
          } else if (result.status === 'failed') {
              setShowResetConfirm(false);
          }
      } finally {
          setResetting(false);
      }
  };

  /** 云端没清干净，用户仍然要重置：这一次不再拦，能清多少算多少。 */
  const confirmResetAnyway = async () => {
      setResetting(true);
      try {
          setResetCloudFailure(null);
          await resetSystem({ force: true });
      } finally {
          setResetting(false);
      }
  };

  // 保存实时感知配置
  const handleSaveUserLocation = () => {
      try { saveUserLocationConfig(rtUserLocation); return true; }
      catch (error: any) { addToast(error?.message || '定位配置未保存', 'error'); return false; }
  };
  const handleSaveRealtimeConfig = () => {
      if (rtUserHolidays.enabled && !rtUserHolidays.countryCode) { addToast('请选择生活所在的国家／地区，或关闭节假日感知', 'error'); return; }
      if (!handleSaveUserLocation()) return;
      const updates = {
          weatherEnabled: rtWeatherEnabled,
          userHolidays: { ...rtUserHolidays, introChoice: rtUserHolidays.enabled ? 'configured' as const : 'declined' as const },
          weatherApiKey: rtWeatherKey,
          weatherFreeSource: rtWeatherFreeSource,
          weatherCity: rtWeatherCity.trim(),
          weatherCities: cleanCharacterWeatherCities(rtWeatherCities),
          newsEnabled: rtNewsEnabled,
          newsApiKey: rtNewsApiKey,
          newsPlatforms: rtNewsPlatforms,
          notionEnabled: rtNotionEnabled,
          notionApiKey: rtNotionKey,
          notionDatabaseId: rtNotionDbId,
          notionNotesDatabaseId: rtNotionNotesDbId || undefined,
          feishuEnabled: rtFeishuEnabled,
          feishuAppId: rtFeishuAppId,
          feishuAppSecret: rtFeishuAppSecret,
          feishuBaseId: rtFeishuBaseId,
          feishuTableId: rtFeishuTableId,
          // iOS 包不带小红书：不写这两项，导入的小红书配置原样留在存储里（docs/ios-package.md）。
          ...(packageHas('xiaohongshu') ? {
          xhsEnabled: rtXhsEnabled,
          xhsMcpConfig: {
              enabled: rtXhsMcpEnabled,
              mode: rtXhsMode,
              serverUrl: rtXhsMode === 'lite' ? XHS_LITE_URL : rtXhsLocalUrl,
              cookie: rtXhsMode === 'lite' ? (rtXhsCookie.trim() || undefined) : undefined,
              platform: rtXhsMode === 'lite' ? rtXhsPlatform : undefined,
              loggedInNickname: rtXhsNickname || undefined,
              loggedInUserId: rtXhsUserId || undefined,
              userXsecToken: realtimeConfig.xhsMcpConfig?.userXsecToken,
          }
          } : {}),
      };
      updateRealtimeConfig(updates);
      RealtimeContextManager.clearCache();
      const nextRealtimeConfig = { ...realtimeConfig, ...updates };
      // 云端凭据 + 按配置裁剪过的提示词一起刷，否则角色到点会照着旧提示词调已关掉的工具。
      syncAmsgToolConfigAndPrompts(nextRealtimeConfig, { characters, userProfile, groups });
      addToast('实时感知配置已保存', 'success');
      setShowRealtimeModal(false);
      if (entry === 'location') floating?.close();
  };

  // 测试Notion连接
  const testNotionApi = async () => {
      const setRtTestStatus = (value: string) => setRtTestStatuses(previous => ({ ...previous, notion: value }));
      if (!rtNotionKey || !rtNotionDbId) {
          setRtTestStatus('请填写 Notion API Key 和 Database ID');
          return;
      }
      setRtTestStatus('正在测试 Notion 连接...');
      try {
          const result = await NotionManager.testConnection(rtNotionKey, rtNotionDbId);
          trackEvent('测试 Notion 连接', { result: result.success ? 'ok' : 'failed' });
          setRtTestStatus(result.message);
      } catch (e: any) {
          trackEvent('测试 Notion 连接', { result: 'network-error' });
          setRtTestStatus(`网络错误: ${e.message}`);
      }
  };

  // 测试飞书连接
  const testFeishuApi = async () => {
      const setRtTestStatus = (value: string) => setRtTestStatuses(previous => ({ ...previous, feishu: value }));
      if (!rtFeishuAppId || !rtFeishuAppSecret || !rtFeishuBaseId || !rtFeishuTableId) {
          setRtTestStatus('请填写飞书 App ID、App Secret、多维表格 ID 和数据表 ID');
          return;
      }
      setRtTestStatus('正在测试飞书连接...');
      try {
          const result = await FeishuManager.testConnection(rtFeishuAppId, rtFeishuAppSecret, rtFeishuBaseId, rtFeishuTableId);
          trackEvent('测试飞书连接', { result: result.success ? 'ok' : 'failed' });
          setRtTestStatus(result.message);
      } catch (e: any) {
          trackEvent('测试飞书连接', { result: 'network-error' });
          setRtTestStatus(`网络错误: ${e.message}`);
      }
  };

  // 测试小红书 Bridge 连接
  const testXhsMcp = async () => {
      if (xhsTesting) return;
      const statusKey = rtXhsMode === 'lite' ? 'xhs-lite' : 'xhs-local';
      const setRtTestStatus = (value: string) => setRtTestStatuses(previous => ({ ...previous, [statusKey]: value }));
      const urlToUse = rtXhsMode === 'lite' ? XHS_LITE_URL : rtXhsLocalUrl;
      const cookieToUse = rtXhsMode === 'lite' ? (rtXhsCookie.trim() || undefined) : undefined;
      if (!urlToUse) {
          setRtTestStatus('请填写服务器 URL');
          return;
      }
      if (rtXhsMode === 'lite' && !cookieToUse) {
          setRtTestStatus('请先粘贴小红书 cookie');
          return;
      }
      const lite = rtXhsMode === 'lite';
      if (lite) setShowRtXhsCookie(false);
      const run = ++xhsTestRun.current;
      const start = performance.now();
      setXhsTesting(true);
      setRtTestStatus(lite ? '正在检查代理和登录状态…' : '正在连接...');
      try {
          const result = await XhsMcpClient.testConnection(
              urlToUse,
              cookieToUse,
              undefined,
              lite,
          );
          if (run !== xhsTestRun.current) return;
          if (lite) {
              if (result.loggedIn && xhsTestLink.trim()) {
                  setRtTestStatus('代理 · 已连通\n账号 · 已登录\n笔记 · 正在读取…');
              }
              const status = await describeLiteTest(result, urlToUse, xhsTestLink, start, cookieToUse || '');
              if (run !== xhsTestRun.current) return;
              setRtTestStatus(status);
              setXhsTestLink('');
          }
          if (result.connected) {
              // 昵称 / 用户 ID / xsecToken 一律不带
              trackEvent('测试小红书桥接连接', { mode: lite ? 'lite' : 'local', result: 'connected',
                  ...(lite && { 登录: result.loggedIn ? '已登录' : '校验未通过' }) });
              if (lite && !result.loggedIn) return;
              if (lite) XhsMcpClient.setCookie(cookieToUse);
              const toolCount = result.tools?.length || 0;
              const tokenInfo = result.xsecToken ? ' | xsecToken 已获取' : '';
              const platformInfo = result.platform ? ` | 平台: ${result.platform === 'rednote' ? 'RedNote' : '小红书'}` : '';
              const loginInfo = result.loggedIn
                  ? `${platformInfo} | ${result.nickname ? `账号: ${result.nickname}` : '已登录'}${result.userId ? ` (ID: ${result.userId})` : ''}${tokenInfo}`
                  : ' | 未登录，请检查 cookie 或登录小红书';
              if (!lite) setRtTestStatus(`连接成功! ${toolCount} 个功能可用${loginInfo}`);
              // 自动填充：只在用户未手动填写时覆盖
              if (result.nickname && !rtXhsNickname) setRtXhsNickname(result.nickname);
              if (result.userId && !rtXhsUserId) setRtXhsUserId(result.userId);
              setRtXhsPlatform(result.platform);
              const xhsUpdates = {
                  xhsMcpConfig: {
                      enabled: rtXhsMcpEnabled,
                      mode: rtXhsMode,
                      serverUrl: urlToUse,
                      cookie: cookieToUse,
                      platform: result.platform,
                      loggedInNickname: rtXhsNickname || result.nickname,
                      loggedInUserId: rtXhsUserId || result.userId,
                      userXsecToken: result.xsecToken,
                  }
              };
              updateRealtimeConfig(xhsUpdates);
              const nextConfig = { ...realtimeConfig, ...xhsUpdates };
              syncAmsgToolConfigAndPrompts(nextConfig, { characters, userProfile, groups });
          } else {
              trackEvent('测试小红书桥接连接', { mode: rtXhsMode === 'lite' ? 'lite' : 'local', result: 'failed' });
              if (!lite) setRtTestStatus(`连接失败: ${result.error}`);
          }
      } catch (e: any) {
          if (run !== xhsTestRun.current) return;
          trackEvent('测试小红书桥接连接', { mode: rtXhsMode === 'lite' ? 'lite' : 'local', result: 'network-error' });
          setRtTestStatus(`连接测试失败，${reportXhsFailure('连接测试', classifyXhsFailure(e), start)}`);
      } finally {
          if (run === xhsTestRun.current) setXhsTesting(false);
      }
  };

  // 麦当劳 MCP: 改 token / 启用态即时落 localStorage 并同步主动消息 2.0 云端工具配置
  const handleMcdTokenChange = (v: string) => {
      setMcdTokenState(v);
      saveMcdToken(v);
      resetMcdSession();
      setMcdTestStatus('');
      scheduleMcpToolConfigSync(() => syncAmsgToolConfig(realtimeConfig));
  };
  const handleMcdEnabledChange = (v: boolean) => {
      setMcdEnabledState(v);
      saveMcdEnabled(v);
      if (!v) resetMcdSession();
      syncAmsgToolConfig(realtimeConfig);
  };
  const testMcdApi = async () => {
      if (!mcdToken.trim()) { setMcdTestStatus('请先填写 MCP Token'); return; }
      setMcdTesting(true);
      setMcdTestStatus('正在连接麦当劳 MCP...');
      try {
          const r = await testMcdConnection();
          if (r.ok) {
              trackEvent('测试点单 MCP 连接', { provider: 'mcdonalds', result: 'ok' });
              const names = (r.tools || []).map(t => t.name).slice(0, 6).join(', ');
              setMcdTestStatus(`✅ ${r.message}${names ? `\n工具: ${names}${(r.tools || []).length > 6 ? ' ...' : ''}` : ''}`);
          } else {
              trackEvent('测试点单 MCP 连接', { provider: 'mcdonalds', result: 'failed' });
              setMcdTestStatus(`❌ ${r.message}`);
          }
      } catch (e: any) {
          trackEvent('测试点单 MCP 连接', { provider: 'mcdonalds', result: 'exception' });
          setMcdTestStatus(`❌ ${e?.message || String(e)}`);
      } finally {
          setMcdTesting(false);
      }
  };

  // 瑞幸 MCP (与麦当劳同构)
  const handleLuckinTokenChange = (v: string) => {
      setLuckinTokenState(v);
      saveLuckinToken(v);
      resetLuckinSession();
      setLuckinTestStatus('');
      scheduleMcpToolConfigSync(() => syncAmsgToolConfig(realtimeConfig));
  };
  const handleLuckinEnabledChange = (v: boolean) => {
      setLuckinEnabledState(v);
      saveLuckinEnabled(v);
      if (!v) resetLuckinSession();
      syncAmsgToolConfig(realtimeConfig);
  };
  const testLuckinApi = async () => {
      if (!luckinToken.trim()) { setLuckinTestStatus('请先填写 MCP Token'); return; }
      setLuckinTesting(true);
      setLuckinTestStatus('正在连接瑞幸 MCP...');
      try {
          const r = await testLuckinConnection();
          if (r.ok) {
              trackEvent('测试点单 MCP 连接', { provider: 'luckin', result: 'ok' });
              const names = (r.tools || []).map(t => t.name).slice(0, 6).join(', ');
              setLuckinTestStatus(`✅ ${r.message}${names ? `\n工具: ${names}${(r.tools || []).length > 6 ? ' ...' : ''}` : ''}`);
          } else {
              trackEvent('测试点单 MCP 连接', { provider: 'luckin', result: 'failed' });
              setLuckinTestStatus(`❌ ${r.message}`);
          }
      } catch (e: any) {
          trackEvent('测试点单 MCP 连接', { provider: 'luckin', result: 'exception' });
          setLuckinTestStatus(`❌ ${e?.message || String(e)}`);
      } finally {
          setLuckinTesting(false);
      }
  };

  return (
    <div className="sully-system-ui h-full w-full bg-[#f3f4f8] flex flex-col font-light relative isolate">

      {/* GLOBAL PROGRESS OVERLAY */}
      {sysOperation.status === 'processing' && (
          <div className="absolute inset-0 z-50 bg-black/60 flex items-center justify-center animate-fade-in" data-statusbar-tone="light">
              {backupClockStart.current > 0 || sysOperation.importProgress ? <BackupProgressDialog
                  startedAt={backupClockStart.current}
                  importProgress={sysOperation.importProgress} message={sysOperation.message} progress={sysOperation.progress}
                  onCancel={exportController ? () => {
                      trackEvent('取消正在打包的本地备份');
                      exportController.abort();
                      setExportController(null);
                      addToast('正在停止导出…', 'info');
                  } : undefined}
              /> : <div className="relative bg-white px-6 pt-10 pb-6 rounded-3xl shadow-2xl flex flex-col items-center gap-4 w-64">
                  <div className="w-12 h-12 border-4 border-slate-200 border-t-primary rounded-full animate-spin"></div>
                  <div className="text-sm font-bold text-slate-700 text-center leading-relaxed whitespace-pre-wrap break-words max-w-full">{sysOperation.message}</div>
                  {sysOperation.progress > 0 && (
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div className="h-full bg-primary transition-all duration-300" style={{ width: `${sysOperation.progress}%` }}></div>
                      </div>
                  )}
                  {/* 手机系统会挂起离开太久的页面并中止写库，恢复和导出都会因此失败 */}
                  <div className="text-xs text-slate-500 text-center leading-relaxed">请停留在此页面，离开时间过长会被系统中断</div>
              </div>}
          </div>
      )}

      {/* Header */}
      {!floating && <div className="sully-side-bleed short-kb:hidden bg-[#fffefe] border-b border-slate-200 shrink-0 z-10 sticky top-0" style={{ paddingTop: 'var(--chrome-top)' }} {...(showSupport || amsgPage || showRealtimeModal || showUsage ? { inert: '' } : {})} aria-hidden={Boolean(showSupport || amsgPage || showRealtimeModal || showUsage) || undefined}>
        <div className="flex items-center px-4 py-3">
        <div className="flex items-center gap-2 w-full">
            <BackButton onClick={closeApp} className="text-slate-600" />
            <h1 className="text-xl font-medium text-slate-700 tracking-wide">系统设置</h1>
        </div>
        </div>
      </div>}

      <div className={floating ? 'flex-1 overflow-y-auto overscroll-contain p-2' : 'flex-1 overflow-y-auto p-5 space-y-6 no-scrollbar pb-20'} {...(showSupport || amsgPage || showRealtimeModal || showUsage ? { inert: '' } : {})} aria-hidden={Boolean(showSupport || amsgPage || showRealtimeModal || showUsage) || undefined}>

        {!floating && <NavigationBallSettings characters={characters} loadWorlds={() => DB.getWorlds()} />}
        {/* 外观救急入口统一放在设置顶部，无需进入已被错误 CSS 遮住的聊天或日记。 */}
        {(!entry || section === 'appearance') && <SettingsSection
            title="外观恢复"
            badge={hasJournalAppearanceOverride
                ? <span className="text-[11px] bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full font-bold shrink-0">日记美化已启用</span>
                : undefined}
            icon={
                <div className="p-2 bg-slate-100 rounded-xl text-slate-600">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.7} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M11.42 15.17 17.25 21a2.12 2.12 0 0 0 3-3l-5.84-5.84M11.42 15.17l2.83-2.83M11.42 15.17l-4.68 4.68a2.121 2.121 0 0 1-3-3l6.59-6.59m4.08 1.9 2.83-2.83m0 0 1.5-1.5a2.121 2.121 0 0 0-3-3l-1.5 1.5m3 3-3-3m-3.91 3.91-4.95-4.95a2.121 2.121 0 0 0-3 3l4.95 4.95" /></svg>
                </div>
            }
        >
            <p className="text-xs text-slate-500 leading-relaxed">
                如果交换日记的自定义 CSS 遮挡返回键、设置键或导致其无法点击，可在此处直接清除日记主题与 CSS，不影响日记内容。
            </p>
            <button
                type="button"
                disabled={!hasJournalAppearanceOverride}
                onClick={handleJournalAppearanceEmergencyReset}
                className="mt-3 w-full rounded-xl bg-red-600 px-4 py-3 text-xs font-bold text-white transition active:scale-[.98] disabled:bg-slate-100 disabled:text-slate-400"
            >
                {hasJournalAppearanceOverride ? '重置交换日记美化' : '交换日记当前为原版'}
            </button>
            <div className="mt-4 border-t border-slate-100 pt-4">
                <p className="text-xs text-slate-500 leading-relaxed">聊天白框 CSS 导致界面异常、无法进入角色设置时，还原全局及全部角色的白框美化，其他聊天外观设置不受影响。</p>
                <button type="button"
                    onClick={() => void resetAllChromeCss()}
                    className="mt-3 w-full rounded-xl bg-red-600 px-4 py-3 text-xs font-bold text-white transition active:scale-[.98]">
                    一键还原全部聊天白框美化（救援）
                </button>
            </div>
            <div className="mt-4 border-t border-slate-100 pt-4">
                <p className="text-xs text-slate-500 leading-relaxed">系统样式导致桌面、底栏、状态栏或锁屏显示异常时，可在此处清除，其他外观设置不受影响。</p>
                <button type="button" disabled={!hasSystemStyle}
                    onClick={() => void resetSystemStyle()}
                    className="mt-3 w-full rounded-xl bg-red-600 px-4 py-3 text-xs font-bold text-white transition active:scale-[.98] disabled:bg-slate-100 disabled:text-slate-400">
                    {hasSystemStyle ? '还原系统样式' : '暂无系统样式'}
                </button>
            </div>
            <div className="mt-4 border-t border-slate-100 pt-4">
                <p className="text-xs text-slate-500 leading-relaxed">在不同版本之间反复导入预设导致图标错乱时，可将主题色、壁纸、字体、应用图标、桌面小组件、装饰贴纸全部还原为初始状态。已保存的外观预设不会被删除。</p>
                <button type="button" onClick={() => void handleAppearanceEmergencyReset()} disabled={resettingAppearance}
                    className="mt-3 w-full rounded-xl bg-red-600 px-4 py-3 text-xs font-bold text-white transition active:scale-[.98] disabled:opacity-50">
                    {resettingAppearance ? '正在还原…' : '还原为初始外观'}
                </button>
            </div>

        </SettingsSection>}
        
        {/* 数据备份区域 */}
        {(!entry || section === 'backup') && <SettingsSection
            // 名字保持「备份与恢复」：提醒弹窗、文档和救援页（Worker 内）都写着「设置 → 备份与恢复」
            title="备份与恢复"
            onFocusRequest={() => setBackupTab('local')}
            icon={
                <div className="p-2 bg-slate-100 rounded-xl text-slate-600">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M20.25 6.375c0 2.278-3.694 4.125-8.25 4.125S3.75 8.653 3.75 6.375m16.5 0c0-2.278-3.694-4.125-8.25-4.125S3.75 4.097 3.75 6.375m16.5 0v11.25c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125V6.375m16.5 0v3.75m-16.5-3.75v3.75m16.5 0v3.75C20.25 16.153 16.556 18 12 18s-8.25-1.847-8.25-4.125v-3.75m16.5 0c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125" /></svg>
                </div>
            }
        >
            <SettingsTabs prefix="settings-backup" label="备份方式" selected={backupTab} onSelect={setBackupTab}
                tabs={[{ id: 'local', label: '本地文件' }, { id: 'cloud', label: '云端' }]}>
            {backupTab === 'local' ? <>
            {/* 自动备份目前只有 iOS 安装包有，见 docs/auto-backup.md */}
            {isAutoBackupSupported() && <AutoBackupSettings />}
            {listUserSpaces().length > 1 && <fieldset className="mb-1"><legend className={FIELD_LABEL_CLASS}>选择导出范围</legend><SegmentedControl aria-label="导出范围" value={exportUserScope} onChange={setExportUserScope} options={[{ value: 'current', label: '当前用户' }, { value: 'all', label: '所有用户' }]} /><p className={FIELD_HELP_CLASS}>导出样式在下方选择。共享素材仅打包一次。</p></fieldset>}
            <BackupMissingAssetsNotice items={exportMissingAssets} />

            <div className="flex items-center gap-3 py-3">
                <span className="min-w-0 flex-1 text-sm font-medium text-slate-700">导出文件包含 API 密钥</span>
                <Switch size="sm" aria-label="导出文件包含 API 密钥" checked={exportApiKeys}
                    onChange={next => setExportApiKeys(updateBackupPreferences({ includeApiKeys: next }).includeApiKeys)} />
            </div>
            <div className="flex items-start gap-3 border-t border-slate-100 py-3">
                <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-slate-700">导出文件包含主动消息 2.0 的后端连接</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">
                        供本人更换设备时使用。开启此项后，导出文件将包含后台地址、密钥和原用户身份。云端备份会自动包含这些信息。
                        <span className="font-bold text-red-600">包含此连接的备份请勿分享给他人</span>
                        ，获得文件的人可以连接你的 Worker，并解密其中的聊天记录。
                    </span>
                </span>
                <Switch size="sm" className="mt-0.5" aria-label="导出文件包含主动消息 2.0 的后端连接" checked={exportBackendConnection}
                    onChange={next => setExportBackendConnection(updateBackupPreferences({ includeBackendConnection: next }).includeBackendConnection)} />
            </div>

            <p className="mb-4 border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-500">文字与完整备份也包含真实定位设置（地图 Key、隐藏地点、可见角色），以及字幕设置和已导入字体，请仅自己保管。设备实时位置不会导出。</p>
            <div className="mb-3">
                <button onClick={() => handleExport('full')} className="w-full py-4 bg-primary-fill text-on-primary hover:bg-primary-fill-focus rounded-xl text-xs font-bold active:scale-95 transition-all flex flex-col items-center gap-2 relative overflow-hidden mb-3">
                    <div className="absolute top-0 right-0 px-1.5 py-0.5 bg-white/20 text-[11px] rounded-bl-lg font-bold">完整</div>
                    <div className="p-2 bg-white/20 rounded-full"><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M20.25 7.5l-.625 10.632a2.25 2.25 0 0 1-2.247 2.118H6.622a2.25 2.25 0 0 1-2.247-2.118L3.75 7.5m8.25 3v6.75m0 0-3-3m3 3 3-3M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125Z" /></svg></div>
                    <span>整合导出 (文字+媒体)</span>
                </button>
            </div>

            <p className="text-xs text-slate-500 px-1 mb-3 text-center">以下为分步导出，适合低配设备分次备份</p>

            <div className="grid grid-cols-2 gap-3 mb-3">
                <button onClick={() => handleExport('text_only')} className="py-4 bg-slate-100 rounded-xl text-xs font-bold text-slate-600 active:scale-95 transition-all flex flex-col items-center gap-2 relative overflow-hidden">
                    <div className="p-2 bg-white rounded-full text-slate-500"><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z" /></svg></div>
                    <span>纯文字备份</span>
                </button>
                 <button onClick={() => handleExport('media_only')} className="py-4 bg-slate-100 rounded-xl text-xs font-bold text-slate-600 active:scale-95 transition-all flex flex-col items-center gap-2">
                    <div className="p-2 bg-white rounded-full text-slate-500"><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H3.75A1.5 1.5 0 0 0 2.25 6v12a1.5 1.5 0 0 0 1.5 1.5Zm10.5-11.25h.008v.008h-.008V8.25Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z" /></svg></div>
                    <span>媒体与美化素材</span>
                </button>
            </div>

            <div className="grid grid-cols-1 gap-3 mb-3">
                 <button type="button" data-amsg-backup-restore onClick={() => importInputRef.current?.click()} className="py-4 bg-slate-100 rounded-xl text-xs font-bold text-slate-600 active:scale-95 transition-all flex flex-col items-center gap-2 cursor-pointer">
                    <div className="p-2 bg-white rounded-full text-slate-500"><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" /></svg></div>
                    <span>导入备份 (.zip / .json)</span>
                </button>
            </div>
            <div className="mb-4">
                <input type="file" ref={importInputRef} className="hidden" accept=".json,.zip" onChange={handleImport} />
                <button onClick={() => independentImportInputRef.current?.click()} className="w-full flex items-center gap-3 py-3 text-left active:opacity-60">
                    <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-slate-700">从其他网址 / App 迁入独立用户</span>
                        <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">建议使用整合备份，自动新建用户并保留聊天、记忆和素材。共用当前系统设置，主动消息和离开后消息需重新开启。</span>
                    </span>
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="m9 6 6 6-6 6" /></svg>
                </button>
                <input type="file" ref={independentImportInputRef} aria-label="迁入独立用户备份" className="hidden" accept=".json,.zip" onChange={event => handleImport(event, true)} />
                <button type="button" onClick={() => { trackEvent('打开救援模式指引', { 位置: '设置' }); setRescueGuideOpen(true); }} className="w-full flex items-center gap-3 border-t border-slate-100 py-3 text-left active:opacity-60">
                    <span className="min-w-0 flex-1 text-sm font-medium text-slate-700">主动消息 2.0 救援模式指引</span>
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="m9 6 6 6-6 6" /></svg>
                </button>
                {rescueGuideOpen && createPortal(<Amsg2RescueGuidePage onBack={() => setRescueGuideOpen(false)} />, document.body)}
            </div>

            <p className="mb-4 border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-500">
                • <b>整合导出</b>: 一次性导出文字、图片媒体与角色使用的 VRM / Live2D 模型，相同的文件只保存一份。<br/>
                • <b>纯文字备份</b>: 包含所有聊天记录、角色设定、剧情数据，不含图片、音频与字体（减小体积）。恢复时本机现有的图片、音频与字体保留。<br/>
                • <b>媒体与美化素材</b>: 导出相册、表情包、聊天图片、头像、主题气泡、壁纸、图标等图片资源，以及角色使用的 VRM / Live2D 模型和外观配置。<br/>
                • <b>活动与哔哔</b>: 万圣节收集、装扮选择、恐龙箱庭、哔哔正文与设置、家园串门和秘密记录随纯文字/整合备份保存；哔哔上传配图随媒体/整合备份保存，补导媒体不覆盖正文或活动进度。<br/>
                • <b>装扮与搭配</b>: 整合/媒体备份包含桌面主题、聊天装扮、搭配收藏、旧气泡及实际素材，并保留来源权限{packageHas('beautySubmission') ? '、角色搭配和投稿更新绑定' : '和角色搭配'}。纯文字备份不能完整恢复美化。<br/>
                {packageHas('beautySubmission') && <>• <b>作者数据迁移</b>: 纯文字/整合备份还包含 Repo 状态、美化偏好和引导记录；已在作者页开启“记住作者身份”时，也携带作者码与密码。导入后恢复这些数据，不会自动登录或投稿。<br/></>}
                • <b>语音范围</b>: 整合/媒体备份仅包含已收藏语音，以及 Live2D 开机、触摸预设实际引用的语音；未收藏的聊天、通话等临时语音不会导出。<br/>
                • 兼容旧版 JSON 备份文件的导入。
            </p>

            <div ref={attachAvatarModelSection} data-testid="avatar-model-backup-section" className="mb-5 border-y border-slate-100 py-4">
                <div className="mb-2 flex items-center justify-between gap-3">
                    <div>
                        <h3 className="text-xs font-bold text-slate-700">视频模型 · 单独备份</h3>
                        <p className="mt-0.5 text-xs text-slate-500">整合备份与媒体备份已包含模型，此处可单独备份当前用户的 VRM / Live2D</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-500">
                        {avatarModelInventory
                            ? `${avatarModelInventory.availableCount} 个 · ${formatBackupBytes(avatarModelInventory.totalBytes)}`
                            : '正在扫描…'}
                    </span>
                </div>

                {avatarModelInventory && avatarModelInventory.models.length > 0 && (
                    <div className="mb-3 divide-y divide-slate-100 border-y border-slate-100">
                        {avatarModelInventory.models.map(model => (
                            <div key={model.characterId} className="flex items-center justify-between gap-3 py-2">
                                <div className="min-w-0">
                                    <p className="truncate text-xs font-semibold text-slate-600">{model.characterName}</p>
                                    <p className="truncate text-[11px] uppercase tracking-wide text-slate-500">{model.format} · {model.fileName}</p>
                                </div>
                                <span className={`shrink-0 text-xs ${model.available ? 'font-medium text-slate-500' : 'font-bold text-red-600'}`}>
                                    {model.available ? formatBackupBytes(model.byteLength) : '文件缺失'}
                                </span>
                            </div>
                        ))}
                    </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                    <button
                        type="button"
                        onClick={handleAvatarModelExport}
                        disabled={avatarModelBackupBusy || !avatarModelInventory?.availableCount}
                        className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary-fill px-3 text-xs font-bold text-on-primary hover:bg-primary-fill-focus transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="h-4 w-4"><path strokeLinecap="round" strokeLinejoin="round" d="M12 16.5V3.75m0 0 4.5 4.5M12 3.75l-4.5 4.5M3.75 15v4.125c0 .621.504 1.125 1.125 1.125h14.25c.621 0 1.125-.504 1.125-1.125V15" /></svg>
                        导出模型包
                    </button>
                    <button
                        type="button"
                        onClick={() => avatarModelBackupInputRef.current?.click()}
                        disabled={avatarModelBackupBusy}
                        className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-slate-100 px-3 text-xs font-bold text-slate-600 transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="h-4 w-4"><path strokeLinecap="round" strokeLinejoin="round" d="M12 7.5v12m0 0 4.5-4.5M12 19.5 7.5 15M3.75 9V4.875c0-.621.504-1.125 1.125-1.125h14.25c.621 0 1.125.504 1.125 1.125V9" /></svg>
                        顺序导入
                    </button>
                    <input
                        ref={avatarModelBackupInputRef}
                        type="file"
                        accept=".zip,application/zip"
                        multiple
                        className="hidden"
                        onChange={handleAvatarModelImport}
                    />
                </div>

                {avatarModelBackupProgress && (
                    <div className="mt-3" aria-live="polite">
                        <div className="mb-1.5 flex items-center justify-between gap-3 text-xs text-primary-text">
                            <span className="truncate">{avatarModelBackupProgress.label}</span>
                            <span className="shrink-0 font-bold">
                                {Math.min(100, Math.round((avatarModelBackupProgress.done / Math.max(1, avatarModelBackupProgress.total)) * 100))}%
                            </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                            <div
                                className="h-full rounded-full bg-primary transition-[width] duration-200"
                                style={{ width: `${Math.min(100, Math.round((avatarModelBackupProgress.done / Math.max(1, avatarModelBackupProgress.total)) * 100))}%` }}
                            />
                        </div>
                    </div>
                )}

                <p className="mt-3 text-xs leading-relaxed text-slate-500">
                    一个 ZIP 可以包含多个角色模型。恢复时请先导入上方普通数据，再导入模型包；系统会逐个读取、逐个写入。一次选择多个模型包时，也会按选择顺序处理。
                </p>
                {avatarModelInventory && avatarModelInventory.missingCount > 0 && (
                    <p className="mt-2 text-xs leading-relaxed text-red-600">
                        有 {avatarModelInventory.missingCount} 个角色的模型文件已丢失，需重新导入模型后才能导出。
                    </p>
                )}
            </div>
            </> : <>
            {!cloudBackupConfig.enabled ? (
                <div className="space-y-3 py-2">
                    <p className="text-xs text-slate-500 leading-relaxed text-center text-balance">
                        将备份上传至你自己的云端，更换或遗失设备后仍可恢复。<br/>
                        大文件推荐 <b>GitHub</b>（自动分片上传）。
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                        <button
                            onClick={() => { trackEvent('连接云端备份服务商', { provider: 'github' }); setShowGithubModal(true); }}
                            className="py-3 px-2 bg-primary-fill text-on-primary hover:bg-primary-fill-focus rounded-xl text-xs font-bold active:scale-95 transition-all flex flex-col items-center gap-1.5 relative"
                        >
                            <span className="absolute top-1 right-1.5 text-[11px] bg-white/25 px-1.5 py-0.5 rounded-full font-bold">推荐</span>
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5"><path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.203 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0022 12.017C22 6.484 17.522 2 12 2z" /></svg>
                            <span>GitHub</span>
                            <span className="text-xs font-normal">大文件自动分片</span>
                        </button>
                        <button
                            onClick={() => { trackEvent('连接云端备份服务商', { provider: 'webdav' }); setShowCloudModal(true); }}
                            className="py-3 px-2 bg-slate-100 text-slate-600 rounded-xl text-xs font-bold active:scale-95 transition-all flex flex-col items-center gap-1.5"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15a4.5 4.5 0 004.5 4.5H18a3.75 3.75 0 001.332-7.257 3 3 0 00-3.758-3.848 5.25 5.25 0 00-10.233 2.33A4.502 4.502 0 002.25 15z" /></svg>
                            <span>WebDAV</span>
                            <span className="text-xs text-slate-500 font-normal">日本/NAS · 需网络代理工具</span>
                        </button>
                    </div>
                </div>
            ) : (
                <div className="space-y-3">
                    <div className={`flex items-center justify-between rounded-xl px-3 py-2 bg-slate-100`}>
                        <div className="flex items-center gap-2">
                            <div className="w-2 h-2 bg-green-400 rounded-full animate-pulse" />
                            <span className="text-xs text-slate-600 font-medium">
                                已连接 · {cloudBackupConfig.provider === 'github'
                                    ? `GitHub${cloudBackupConfig.githubOwner ? ` (@${cloudBackupConfig.githubOwner})` : ''}`
                                    : 'WebDAV'}
                            </span>
                        </div>
                        <button
                            onClick={() => cloudBackupConfig.provider === 'github' ? setShowGithubModal(true) : setShowCloudModal(true)}
                            className="text-xs font-medium text-primary-text"
                        >
                            修改配置
                        </button>
                    </div>

                    {/* Quick link to the GitHub releases page so the user knows
                        where their backups physically live and can browse /
                        delete them on github.com directly if they want. */}
                    {cloudBackupConfig.provider === 'github' && cloudBackupConfig.githubOwner && (
                        <a
                            href={`https://github.com/${cloudBackupConfig.githubOwner}/${cloudBackupConfig.githubRepo || 'sully-backup'}/releases`}
                            target="_blank" rel="noopener noreferrer"
                            className="block text-center text-xs text-slate-500 hover:text-slate-800 underline-offset-2 hover:underline transition-colors"
                        >
                            🔗 在 GitHub 上查看备份 (github.com/{cloudBackupConfig.githubOwner}/{cloudBackupConfig.githubRepo || 'sully-backup'}/releases) ↗
                        </a>
                    )}

                    {/* Switch-provider hint — shown to existing users so the
                        new GitHub option is discoverable from the connected
                        state, not only on the first-time setup screen. If the
                        other provider was previously configured, the click is
                        a one-shot flip; old credentials and backups stay put. */}
                    {cloudBackupConfig.provider !== 'github' ? (
                        <>
                            <button
                                onClick={switchToGithub}
                                className="w-full py-2 bg-slate-100 text-slate-600 rounded-xl text-xs font-bold active:scale-95 transition-all flex items-center justify-center gap-2"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5"><path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.203 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0022 12.017C22 6.484 17.522 2 12 2z" /></svg>
                                <span>{cloudBackupConfig.githubToken ? '切换到 GitHub' : '使用 GitHub 备份（大文件自动分片）'}</span>
                            </button>
                            <p className="text-xs text-slate-500 text-center">
                                WebDAV 上的旧备份不受影响，可随时切回。
                            </p>
                        </>
                    ) : (
                        <button
                            onClick={switchToWebDAV}
                            className="w-full py-1.5 text-xs text-slate-500 hover:text-primary-text transition-colors"
                        >
                            {cloudBackupConfig.webdavUrl ? '切换回 WebDAV →' : '改用 WebDAV 备份 →'}
                        </button>
                    )}
                    {cloudBackupConfig.lastBackupTime && (
                        <p className="text-xs text-slate-500 text-center">
                            上次备份: {new Date(cloudBackupConfig.lastBackupTime).toLocaleString('zh-CN')}
                            {cloudBackupConfig.lastBackupSize && ` (${(cloudBackupConfig.lastBackupSize / 1024 / 1024).toFixed(1)} MB)`}
                        </p>
                    )}

                    <p className="text-xs leading-relaxed text-slate-500" data-cloud-backup-amsg-note>
                        个人云备份会包含主动消息 2.0 的后台连接、全局开关和角色设置，以及真实定位设置，无需额外勾选。恢复后，新设备的通知和定位权限仍需授权；备份请仅自己保管。
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                        <button
                            onClick={() => handleCloudBackup('text_only')}
                            className="py-3 bg-slate-100 rounded-xl text-xs font-bold text-slate-600 active:scale-95 transition-all flex flex-col items-center gap-1"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 text-slate-500"><path strokeLinecap="round" strokeLinejoin="round" d="M12 16.5V9.75m0 0l3 3m-3-3l-3 3M6.75 19.5a4.5 4.5 0 01-1.41-8.775 5.25 5.25 0 0110.233-2.33 3 3 0 013.758 3.848A3.752 3.752 0 0118 19.5H6.75z" /></svg>
                            <span>备份到云端</span>
                            <span className="text-xs text-slate-500">(纯文字)</span>
                        </button>
                        <button
                            onClick={() => handleCloudBackup('full')}
                            className="py-3 bg-slate-100 rounded-xl text-xs font-bold text-slate-600 active:scale-95 transition-all flex flex-col items-center gap-1"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 text-slate-500"><path strokeLinecap="round" strokeLinejoin="round" d="M12 16.5V9.75m0 0l3 3m-3-3l-3 3M6.75 19.5a4.5 4.5 0 01-1.41-8.775 5.25 5.25 0 0110.233-2.33 3 3 0 013.758 3.848A3.752 3.752 0 0118 19.5H6.75z" /></svg>
                            <span>备份到云端</span>
                            <span className="text-xs text-slate-500">(完整)</span>
                        </button>
                    </div>

                    <button
                        onClick={handleOpenCloudRestore}
                        className="w-full py-3 bg-slate-100 rounded-xl text-xs font-bold text-slate-600 active:scale-95 transition-all flex items-center justify-center gap-2"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 text-slate-500"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9.75v6.75m0 0l-3-3m3 3l3-3m-8.25 6a4.5 4.5 0 01-1.41-8.775 5.25 5.25 0 0110.233-2.33 3 3 0 013.758 3.848A3.752 3.752 0 0118 19.5H6.75z" /></svg>
                        从云端恢复
                    </button>
                </div>
            )}

            <p className="text-xs text-slate-500 px-1 mt-3 mb-4 leading-relaxed">
                备份始终存放在你自己的 WebDAV 或 GitHub 账号中，项目不建立用户备份数据库。
                网页里 WebDAV 和 GitHub 都因跨域限制需要中转；GitHub 的中转在连接时征求你的同意后才开启。
            </p>
            </>}
            </SettingsTabs>
            {/* 以下本地、云端共用：存储用量入口、网页缓存、提醒与维护。存储用量面板在「使用情况」页，悬浮球浮窗里也从这一行打开 */}
            <button type="button" onClick={() => openUsage('备份与恢复')} className="mb-4 w-full py-3 border-y border-slate-100 flex items-center justify-between gap-2 text-left active:opacity-60">
                <span className="text-sm font-medium text-slate-700">存储用量</span>
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="m9 6 6 6-6 6" /></svg>
            </button>
            <WebCacheControl />
            {/* 备份提醒频率：糯米机数据只在本机，隔 N 天没导出会弹一次提醒 */}
            <div className="mb-4 border-b border-slate-100 pb-4">
                <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-medium text-slate-700">备份提醒频率</span>
                    <span className="text-xs font-bold text-primary-text">每 {backupReminderDays} 天</span>
                </div>
                <input
                    type="range"
                    min={BACKUP_REMINDER_MIN_DAYS}
                    max={BACKUP_REMINDER_MAX_DAYS}
                    step={1}
                    value={backupReminderDays}
                    onChange={e => {
                        const v = parseInt(e.target.value, 10);
                        setBackupReminderDays(v);
                        setBackupReminderIntervalDays(v);
                    }}
                    className="w-full accent-primary"
                />
                <div className="flex justify-between text-[11px] text-slate-500 mt-1 px-0.5">
                    <span>{BACKUP_REMINDER_MIN_DAYS} 天</span>
                    <span>{BACKUP_REMINDER_MAX_DAYS} 天</span>
                </div>
                <p className="text-xs text-slate-500 mt-2 leading-relaxed">
                    超过此天数未导出时，将弹窗提醒一次。
                    {backupDaysAgo == null
                        ? ' 你尚未导出过备份。'
                        : ` 上次备份是在 ${backupDaysAgo} 天前。`}
                </p>
            </div>

            <button onClick={handleCleanupResidue} disabled={isCleaningResidue} className="w-full py-3 mb-2 bg-slate-100 text-slate-600 rounded-xl text-xs font-bold flex items-center justify-center gap-2 active:scale-95 transition-all disabled:opacity-50">
                {isCleaningResidue ? '正在扫描…' : '一键清理表情包残留'}
            </button>
            <p className="text-xs text-slate-500 px-1 mb-4 leading-relaxed">
                清理已删除角色遗留的表情包：角色删除后，其专属分类不在单聊表情面板中显示，但仍会出现在群聊面板中。扫描后先列出结果，确认后才会删除。
            </p>

            <button onClick={() => setShowResetConfirm(true)} className="w-full py-3 bg-red-600 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2">
                格式化系统 (出厂设置)
            </button>
        </SettingsSection>}


        {/* AI 连接设置区域 */}
        {(!entry || section === 'api') && <SettingsSection
            title="API 配置"
            onServiceFocus={(target, provider) => {
                setApiTab(target === 'video' ? 'video' : 'vision');
                if (provider && Object.hasOwn(COMPANION_VIDEO_PROVIDERS, provider)) setVideoFocus(provider as CompanionVideoProvider);
            }}
            sectionProps={{ 'data-guide': 'api' }}
            icon={
                <div className="p-2 bg-slate-100 rounded-xl text-slate-600">
                   <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M13.19 8.688a4.5 4.5 0 0 1 1.242 7.244l-4.5 4.5a4.5 4.5 0 0 1-6.364-6.364l1.757-1.757m13.35-.622 1.757-1.757a4.5 4.5 0 0 0-6.364-6.364l-4.5 4.5a4.5 4.5 0 0 0 1.242 7.244" />
                    </svg>
                </div>
            }
            onFocusRequest={detail => setApiTab(detail === 'logs' ? 'logs' : 'chat')}
        >
            <SettingsTabs prefix="settings-api" label="API 类型" selected={apiTab} onSelect={setApiTab}
                tabs={[{ id: 'chat', label: '对话' }, { id: 'vision', label: '识图' }, { id: 'video', label: '视频理解' }, { id: 'decision', label: '决策模型' }, { id: 'logs', label: 'API 调用记录' }]}>
            {apiTab === 'chat' ? (
              <div className="api-connection-compact">
                <ApiSlotEditor
                  slotName="主对话"
                  allowFollow={false}
                  showCreatePresetHeaderButton
                  source="设置页"
                  value={pickDialogueApi(apiConfig)}
                  onCommit={(next) => {
                    if (!next) return;
                    commitApiConfig({
                      ...next,
                      presetId: next.presetId,
                      presetFp: next.presetFp,
                    });
                  }}
                  helperText="选择预设立即生效；修改预设会同时更新所有使用它的位置。"
                  meta={{ appId: 'settings', appName: '设置' }}
                />
                <DemoModelRow />
                <p className="text-xs text-slate-500 leading-relaxed break-words pl-1">
                  当前使用独立模型的角色为：{characters.filter(c => c.dialogueApi).map(c => c.name).join('、') || '暂无'}
                </p>
              </div>
            ) : apiTab === 'video' ? <div data-companion-video><CompanionVideoSettings key={videoFocus} initialProvider={videoFocus} api={apiConfig}
              saveVideoApi={config => updateApiConfig(videoProfilePatch(apiConfig, config))}/></div> : apiTab === 'decision' ? <DecisionModelSettings /> : apiTab === 'logs' ? <ApiCallLogModal embedded isOpen onClose={() => setApiTab('chat')} /> : (
              <div data-vision-settings className="api-connection-compact">
                <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-slate-700">接入独立识图 API
                        {/* 接入状态放面板里，不进页签名：页签栏一行放不下会把右边的页签挤出屏幕 */}
                        <span className={`ml-2 text-xs font-normal ${isVisionApiReady(apiConfig.visionApi) ? 'text-emerald-700' : 'text-slate-500'}`}>{isVisionApiReady(apiConfig.visionApi) ? '已接入' : '未接入'}</span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                        适用于 DeepSeek 等不支持识图的主模型。
                      </p>
                    </div>
                    <Switch aria-label="接入独立识图 API" checked={localVisionEnabled} onChange={() => handleToggleVisionApi()} />
                </div>

                <p className="text-xs text-slate-500 leading-relaxed border-t border-slate-100 pt-2.5">
                  开启后，每张聊天图片仅由此处的视觉模型识别一次，并将结果写为
                  <span className="font-semibold text-slate-600"> [图片：模型看到的内容] </span>
                  再发送至主 API；之后聊天和重新生成时直接复用，不会重复识图扣费。关闭时沿用原有的图片发送方式。
                </p>

                <div className={localVisionEnabled ? 'opacity-100' : 'opacity-60'}>
                  <ApiSlotEditor
                    slotName="独立识图"
                    allowFollow={false}
                    source="设置页"
                    value={apiConfig.visionApi ? pickDialogueApi(apiConfig.visionApi) : { baseUrl: '', apiKey: '', model: '' }}
                    onCommit={(next) => {
                      if (!next) return;
                      setLocalVisionEnabled(true);
                      updateApiConfig({
                        visionApi: {
                          enabled: true,
                          apiType: next.apiType,
                          baseUrl: next.baseUrl,
                          apiKey: next.apiKey,
                          model: next.model,
                          stream: next.stream,
                          reasoningEffort: next.reasoningEffort,
                          presetId: next.presetId,
                          presetFp: next.presetFp,
                        },
                      });
                      setVisionStatusMsg('识图 API 已自动保存并接入');
                      setTimeout(() => setVisionStatusMsg(''), 2200);
                    }}
                    customTestRunner={async (slot) => {
                      const description = await describeImageWithVisionApi(
                        VISION_API_TEST_IMAGE_DATA_URL,
                        {
                          enabled: true,
                          apiType: slot.apiType,
                          baseUrl: slot.baseUrl,
                          apiKey: slot.apiKey,
                          model: slot.model,
                          stream: slot.stream,
                          reasoningEffort: slot.reasoningEffort,
                        },
                        { appId: 'settings', appName: '设置', purpose: '测试连接' },
                      );
                      trackEvent('测试识图 API', { result: '成功' });
                      return `识图成功 — ${description.slice(0, 80)}`;
                    }}
                    helperText="测试连接会发送一张内置图片，验证模型是否具备识图能力。"
                    meta={{ appId: 'settings', appName: '设置' }}
                  />
                </div>
                {visionStatusMsg && (
                  <div className="text-xs leading-relaxed text-center text-primary-text bg-primary/10 px-3 py-2 rounded-xl">{visionStatusMsg}</div>
                )}
              </div>
            )}
            </SettingsTabs>
        </SettingsSection>}

        {/* 语音与写歌 — 非 LLM 类 API，不会跟随预设切换 */}
        {(!entry || section === 'audio') && <SettingsSection
            title="语音与写歌"
            onServiceFocus={(_, provider) => {
                setVoiceTab('voice');
                setVoiceFocus({ provider: provider === 'minimax' || provider === 'fishaudio' || provider === 'elevenlabs' ? provider : undefined });
                if (provider === 'doubao') setDoubaoSttOpen(true);
            }}
            icon={
                <div className="p-2 bg-slate-100 rounded-xl text-slate-600">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 9V4.5M9 9H4.5M9 9 3.75 3.75M9 15v4.5M9 15H4.5M9 15l-5.25 5.25M15 9h4.5M15 9V4.5M15 9l5.25-5.25M15 15h4.5M15 15v4.5m0-4.5 5.25 5.25" />
                    </svg>
                </div>
            }
        >
            <p className="text-xs text-slate-500 mb-4 leading-relaxed pl-1">
                语音 / 写歌等非 LLM 类 API。这些设置 <span className="font-semibold text-slate-700">不会随预设切换</span>，通常只配置一次。
            </p>

            <SettingsTabs prefix="settings-voice" label="语音与写歌" selected={voiceTab} onSelect={setVoiceTab}
                tabs={[{ id: 'voice', label: '语音' }, { id: 'song', label: '写歌' }]}>
            <div className="space-y-4">
                {voiceTab === 'voice' ? <>
                <div data-role-voice/><VoiceProviderCards requested={voiceFocus} selected={localTtsProvider} onSelect={selectTtsProvider} panels={{
                    fishaudio: (
                        <div className="group">
                            <label className={FIELD_LABEL_CLASS}>鱼声 Fish Audio Key</label>
                            <ApiSecretInput name="fish-api-key" value={localFishKey} onApply={next => { setLocalFishKey(next); commitOtherApisNow({ fishAudioApiKey: next }); }} placeholder="Fish Audio API Key（fish.audio 控制台签发）" className={`${FIELD_CLASS} font-mono`} />
                            <p className={FIELD_HELP_CLASS}>在 <a href="https://fish.audio/zh-CN/developers/" target="_blank" rel="noopener noreferrer" className="py-2.5 text-primary-text hover:underline font-semibold">fish.audio 开发者页</a> 获取 Key（<span className="text-amber-700 font-medium">需网络代理工具</span>）。角色音色在「角色 → 语音」中填写 reference_id。静态网页环境会在合成时通过网络 Worker 转发 Key 与待合成文字，项目不主动留存。</p>

                            <SpeechModelField provider="fishaudio" value={localFishModel} onChange={selectFishModel} />
                            <p className={FIELD_HELP_CLASS}>
                                {localFishModel === 's3-pro-free' ? '合理使用限额内免费，语速固定。' : '使用前请核对官方计费。'}
                                选择后自动保存。在「角色 → 语音」中单独选择过模型时，以角色设置为准。
                            </p>
                            {isFishS3Model(localFishModel) && (
                                <div className="mt-3 flex items-center justify-between gap-3 pl-1">
                                    <div>
                                        <div className="text-sm font-medium text-slate-700">S3 表演指引</div>
                                        <p className="text-xs text-slate-500 mt-0.5">角色改用自由描述的语气指示和局部语气标签，合成时原样保留</p>
                                    </div>
                                    <Switch aria-label="S3 表演指引" checked={apiConfig.fishS3Directions !== false} onChange={next => {
                                        updateApiConfig(buildOtherApiConfig({ fishS3Directions: next }));
                                        trackEvent('切换鱼声S3表演指引', { 状态: next ? '开' : '关' });
                                    }} />
                                </div>
                            )}
                            <div className="mt-3">{renderVoicePrompt('fishaudio', '鱼声语音提示词', '聊天和电话使用鱼声时的语音表演指南。',
                                localVoicePromptFish, setLocalVoicePromptFish,
                                fishS3DirectionsActive({ ...apiConfig, fishAudioModel: localFishModel }) ? FISH_S3_VOICE_ACTING_GUIDE : FISH_VOICE_ACTING_GUIDE)}</div>
                        </div>
                    ),
                    minimax: (
                        <>
                            <div className="group">
                                <label className={FIELD_LABEL_CLASS}>MiniMax 服务器</label>
                                <SegmentedControl
                                    aria-label="MiniMax 服务器"
                                    value={localMiniMaxRegion}
                                    onChange={region => { setLocalMiniMaxRegion(region); commitOtherApisNow({ minimaxRegion: region }); }}
                                    options={[{ value: 'domestic', label: '国服' }, { value: 'overseas', label: '海外' }]}
                                />
                                <p className={FIELD_HELP_CLASS}>
                                    {localMiniMaxRegion === 'overseas'
                                        ? '海外站（api.minimax.io）— 请使用海外账号签发的 Key。'
                                        : '国服（api.minimaxi.com）— 默认，适配国内账号。'}
                                </p>
                            </div>

                            <div className="group">
                                <label className={FIELD_LABEL_CLASS}>MiniMax Key (可选)</label>
                                <ApiSecretInput name="minimax-api-secret" value={localMiniMaxKey} onApply={next => { setLocalMiniMaxKey(next); commitOtherApisNow({ minimaxApiKey: next }); }} placeholder="MiniMax API Secret（可留空）" className={`${FIELD_CLASS} font-mono`} />
                                <p className={FIELD_HELP_CLASS}>填写后，MiniMax 听写、角色语音和同地区的同行官方视频接口均可使用。视频已填写专用 Key 时，优先使用专用 Key。可在「角色 → 语音」中刷新合成模型。写歌另需已有的音乐接口权限。</p>
                            </div>

                            <div className="group">
                                <label className={FIELD_LABEL_CLASS}>MiniMax Group ID (可选)</label>
                                <ApiInput type="text" value={localMiniMaxGroupId} onChange={(e) => { setLocalMiniMaxGroupId(e.target.value); scheduleOtherApisAutoSave({ minimaxGroupId: e.target.value }); }} onBlur={() => commitOtherApisNow()} placeholder="group_id（部分账号/模型需要）" className={`${FIELD_CLASS} font-mono`} />
                                <p className={FIELD_HELP_CLASS}>如控制台提供了 group_id，请在此处填写；该值会写入 TTS 请求体和代理日志。</p>
                            </div>
                            {renderVoicePrompt('minimax', 'MiniMax 语音提示词', '聊天和电话使用 MiniMax 时的语音表演指南。',
                                localVoicePromptMinimax, setLocalVoicePromptMinimax, VOICE_ACTING_GUIDE)}
                        </>
                    ),
                    elevenlabs: (
                        <div className="group">
                            <label className={FIELD_LABEL_CLASS}>ElevenLabs API Key</label>
                            <ApiSecretInput
                                name="elevenlabs-api-key"
                                value={localElevenLabsKey}
                                onApply={next => { setLocalElevenLabsKey(next); commitOtherApisNow({ elevenLabsApiKey: next }); }}
                                placeholder="ElevenLabs API Key"
                                className={`${FIELD_CLASS} font-mono`}
                            />
                            <p className={FIELD_HELP_CLASS}>
                                在 <a href="https://elevenlabs.io/app/settings/api-keys" target="_blank" rel="noopener noreferrer" className="py-2.5 text-primary-text hover:underline font-semibold">ElevenLabs API Keys</a> 创建。听写和角色语音共用此 Key，同时使用时请授权语音转文字和文字转语音。角色音色在「角色 → 语音」填写 Voice ID。网页端合成经项目代理转发，不写入服务端存储。
                            </p>

                            <SpeechModelField provider="elevenlabs" value={localElevenLabsModel}
                                apiKey={localElevenLabsKey} onChange={selectElevenLabsModel} />
                            <p className={FIELD_HELP_CLASS}>
                                选中即保存。v4 和 v4 Turbo 支持 Audio Tags，已有自定义指南会保留。新型号的语音标签、多人配音等能力以实际适配为准。
                            </p>
                            {isElevenLabsV4Model(localElevenLabsModel) && (
                                <p className={FIELD_HELP_CLASS}>
                                    v4 只支持稳定度与相似度；角色语速、风格强度、Speaker Boost 和 SSML 不生效，请用 Audio Tags 控制节奏与表演。当前播放需等待整段音频生成完成；跨语言时会采用目标语言的自然发音。
                                </p>
                            )}

                            <div className="mt-3 border-t border-slate-100">
                                <button type="button" aria-expanded={elevenAdvancedOpen} onClick={() => setElevenAdvancedOpen(open => !open)} className={`${COLLAPSE_ROW_CLASS} select-none`}>
                                    声音参数（高级）
                                    <CaretDown size={16} aria-hidden="true" className={`shrink-0 text-slate-400 transition-transform ${elevenAdvancedOpen ? 'rotate-180' : ''}`} />
                                </button>
                                {elevenAdvancedOpen && <div className="pb-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    {([
                                        ['稳定度', localElevenLabsStability, setLocalElevenLabsStability],
                                        ['相似度', localElevenLabsSimilarityBoost, setLocalElevenLabsSimilarityBoost],
                                        ['风格强度', localElevenLabsStyle, setLocalElevenLabsStyle],
                                    ] as const).filter(([label]) => !isElevenLabsV4Model(localElevenLabsModel) || label !== '风格强度').map(([label, value, setter]) => (
                                        <label key={label} className="text-xs text-slate-500">
                                            <span className="flex justify-between mb-1"><span>{label}</span><span className="font-mono">{value.toFixed(2)}</span></span>
                                            <input
                                                type="range"
                                                min="0"
                                                max="1"
                                                step="0.05"
                                                value={value}
                                                onChange={(e) => { setter(Number(e.target.value)); scheduleOtherApisAutoSave(); }}
                                                onMouseUp={() => commitOtherApisNow()}
                                                onTouchEnd={() => commitOtherApisNow()}
                                                className="w-full accent-primary"
                                            />
                                        </label>
                                    ))}
                                    {!isElevenLabsV4Model(localElevenLabsModel) && <div className="flex items-center justify-between gap-3 text-xs text-slate-500 sm:col-span-2">
                                        <span>Speaker Boost（更贴近原音色，可能增加少量延迟）</span>
                                        <Switch size="sm" aria-label="Speaker Boost" checked={localElevenLabsUseSpeakerBoost}
                                            onChange={next => { setLocalElevenLabsUseSpeakerBoost(next); commitOtherApisNow({ elevenLabsUseSpeakerBoost: next }); }} />
                                    </div>}
                                </div>}
                            </div>
                            <div>{renderVoicePrompt('elevenlabs', 'ElevenLabs 语音提示词', '聊天和电话使用 ElevenLabs 时的语音表演指南。内置模板随模型切换。',
                                localVoicePromptElevenLabs, setLocalVoicePromptElevenLabs, getElevenLabsVoiceActingGuide(localElevenLabsModel))}</div>
                        </div>
                    ),
                }} />

                {/* 通话语音转文字（你开口说话 → 转文字）—— 可与角色发声平台自由搭配，填了 Key 才能选对应平台。
                    排法与上面的角色语音引擎一致：一行一家；豆包的 Key 单独填，所以只有它那行带「配置」。 */}
                <div className="border-t border-slate-100 pt-4">
                    <div data-stt-settings className={SECTION_HEADING_CLASS}>语音转文字 · 通话麦克风</div>
                    <p className="mt-1 mb-1 text-xs leading-relaxed text-slate-500">
                        MiniMax、鱼声、ElevenLabs 沿用上方同一平台的 Key，豆包在下方单独配置。通话麦克风和角色发声可使用不同平台。
                    </p>
                    <div className="divide-y divide-slate-100">
                        {STT_PROVIDER_OPTIONS.map((opt) => {
                            const configured = isSttProviderConfigured(opt.id, draftSttLookupConfig);
                            const active = resolveSttProvider(draftSttLookupConfig) === opt.id;
                            const isDoubao = opt.id === 'doubao';
                            return (
                                <div key={opt.id}>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            aria-pressed={active}
                                            // 豆包还没填 Key 时，点这一行直接展开它的配置，不弹「请先填写」
                                            onClick={() => isDoubao && !configured ? setDoubaoSttOpen(true) : selectSttProvider(opt.id)}
                                            className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 py-2 text-left"
                                        >
                                            <ChoiceMark checked={active} />
                                            <span className="min-w-0 flex-1">
                                                <span className={`block text-sm font-semibold ${configured ? 'text-slate-800' : 'text-slate-500'}`}>{opt.label}</span>
                                                <span className="block text-xs leading-relaxed text-slate-500">{opt.desc}</span>
                                            </span>
                                            {!configured && !isDoubao && <span className="shrink-0 text-xs text-slate-500">未填 Key</span>}
                                        </button>
                                        {isDoubao && (
                                            <button type="button" aria-label={`${doubaoSttOpen ? '收起' : '配置'} ${opt.label}`} aria-expanded={doubaoSttOpen}
                                                onClick={() => setDoubaoSttOpen(open => !open)}
                                                className="flex min-h-11 shrink-0 items-center gap-1 pl-2 text-xs font-medium text-slate-600">
                                                {doubaoSttOpen ? '收起' : '配置'}
                                                <CaretDown aria-hidden="true" size={13} className={doubaoSttOpen ? 'rotate-180' : ''} />
                                            </button>
                                        )}
                                    </div>
                                    {isDoubao && (
                                        <div data-doubao-stt hidden={!doubaoSttOpen} className="pb-4 pl-[30px]">
                                            {doubaoSttOpen && <DoubaoSpeechSettings form={doubaoSpeech} save={config => {
                                                const provider = config.apiKey ? 'doubao' : localSttProvider === 'doubao' ? 'browser' : localSttProvider;
                                                setLocalSttProvider(provider);
                                                commitOtherApisNow({ companionStt: config, sttProvider: provider });
                                                doubaoSpeech.reset();
                                                addToast(config.apiKey ? '已保存，电话和同行均使用豆包识别' : '已移除豆包语音 Key', 'success');
                                            }}/>}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>

                {renderVoicePrompt('dateVoice', '见面（约会）语音提示词', '所有引擎共用这份见面指南。留空时按当前引擎和模型使用内置模板。',
                    localVoicePromptDate, setLocalVoicePromptDate, getDateVoiceGuide(localTtsProvider, localElevenLabsModel))}

                </> : <>
                <div className="group">
                    <div className={FIELD_LABEL_CLASS}>写歌 · MiniMax</div>
                    <p className={FIELD_HELP_CLASS}>免费出歌已停用。付费录制仅限已有音乐接口权限的老用户，沿用「语音 → MiniMax」的 Key。遇到 2153 请先向平台确认权限，充值不保证开通。已存的作品仍可播放。</p>
                </div>
                <div className="group">
                    <div className="flex items-end justify-between">
                        <label className={FIELD_LABEL_CLASS}>写歌 · Replicate Token (可选)</label>
                        <button
                            type="button"
                            onClick={() => setShowAceStepGuide(v => !v)}
                            className="relative before:absolute before:-inset-x-2 before:-top-3.5 before:-bottom-1.5 before:content-[''] mb-1.5 text-xs font-semibold text-primary-text active:scale-95 transition-all flex items-center gap-1"
                        >
                            {showAceStepGuide ? '收起' : '如何获取'}
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={`w-3 h-3 transition-transform ${showAceStepGuide ? 'rotate-180' : ''}`}>
                                <path fillRule="evenodd" d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z" clipRule="evenodd" />
                            </svg>
                        </button>
                    </div>
                    <ApiSecretInput name="ace-step-api-token" value={localAceStepKey} onApply={next => { setLocalAceStepKey(next); commitOtherApisNow({ aceStepApiKey: next }); }} placeholder="r8_xxx（用于写歌 App 通过 ACE-Step 生成整首歌曲）" className={`${FIELD_CLASS} font-mono`} />
                    <p className={FIELD_HELP_CLASS}>ACE-Step 录制按 Replicate 的实际用量计费。确认录制时，Token、歌词与风格参数会通过网络 Worker 转发给 Replicate，项目不主动留存。</p>

                    {showAceStepGuide && (
                        <div className="mt-3 rounded-2xl overflow-hidden bg-slate-50 animate-slide-down">
                            <div className="px-4 pt-3.5 pb-2 flex items-center gap-2 border-b border-slate-200/60">
                                <div className="w-7 h-7 rounded-lg bg-white flex items-center justify-center text-base">🎤</div>
                                <div className="flex-1">
                                    <div className="text-xs font-bold text-slate-700">两步获取 Replicate Token</div>
                                    <div className="text-xs text-slate-500">用于 ACE-Step 生成歌曲</div>
                                </div>
                            </div>
                            <div className="px-4 py-3 space-y-2.5">
                                <div className="flex gap-2.5">
                                    <span className="shrink-0 w-5 h-5 rounded-full bg-primary-fill text-on-primary text-[11px] font-bold flex items-center justify-center mt-0.5">1</span>
                                    <div className="flex-1 min-w-0">
                                        <div className="text-xs text-slate-700 font-medium">注册 Replicate 账号</div>
                                        <p className="text-xs text-slate-500 leading-relaxed mt-0.5">推荐使用 GitHub 一键登录，无需邮箱验证。</p>
                                        <a
                                            href="https://replicate.com/signin"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 mt-1.5 text-xs font-semibold text-primary-text active:scale-95 transition-all px-2 py-1 rounded-lg bg-white"
                                        >
                                            打开注册页
                                        </a>
                                    </div>
                                </div>
                                <div className="flex gap-2.5">
                                    <span className="shrink-0 w-5 h-5 rounded-full bg-primary-fill text-on-primary text-[11px] font-bold flex items-center justify-center mt-0.5">2</span>
                                    <div className="flex-1 min-w-0">
                                        <div className="text-xs text-slate-700 font-medium">复制 API Token</div>
                                        <p className="text-xs text-slate-500 leading-relaxed mt-0.5">登录后访问 Account → API Tokens，复制以 <span className="font-mono text-slate-700">r8_</span> 开头的 Token。</p>
                                        <a
                                            href="https://replicate.com/account/api-tokens"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 mt-1.5 text-xs font-semibold text-primary-text active:scale-95 transition-all px-2 py-1 rounded-lg bg-white"
                                        >
                                            打开 Token 页
                                        </a>
                                    </div>
                                </div>
                                <div className="mt-2 pt-2.5 border-t border-slate-200/60 flex gap-2 items-start">
                                    <span className="text-sm leading-none mt-0.5">💡</span>
                                    <p className="text-xs text-slate-500 leading-relaxed">
                                        填写 Token 并点击「应用」，再到写歌预览页点击「AI 生成歌曲」。选好服务并确认费用后才会开始录制。
                                    </p>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
                </>}
            </div>
            </SettingsTabs>

            <div className="mt-4 text-xs text-slate-500 pl-1 flex items-center justify-between">
                <span>语音与写歌各项修改自动保存生效</span>
                {otherStatusMsg && <span className="text-emerald-700 font-semibold">{otherStatusMsg}</span>}
            </div>
        </SettingsSection>}

        {/* 扩展连接：实时感知（天气、热点等真实世界信息）和 MCP（外部工具服务器）都是把外部信息接进对话，合在一张卡片里用页签切换 */}
        {(!entry || section === 'extensions') && <SettingsSection
            title="扩展连接"
            icon={
                <div className="p-2 bg-slate-100 rounded-xl text-slate-600">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 21a9.004 9.004 0 0 0 8.716-6.747M12 21a9.004 9.004 0 0 1-8.716-6.747M12 21c2.485 0 4.5-4.03 4.5-9S14.485 3 12 3m0 18c-2.485 0-4.5-4.03-4.5-9S9.515 3 12 3m0 0a8.997 8.997 0 0 1 7.843 4.582M12 3a8.997 8.997 0 0 0-7.843 4.582m15.686 0A11.953 11.953 0 0 1 12 10.5c-2.998 0-5.74-1.1-7.843-2.918m15.686 0A8.959 8.959 0 0 1 21 12c0 .778-.099 1.533-.284 2.253m0 0A17.919 17.919 0 0 1 12 16.5c-3.162 0-6.133-.815-8.716-2.247m0 0A9.015 9.015 0 0 1 3 12c0-1.605.42-3.113 1.157-4.418" />
                    </svg>
                </div>
            }
        >
            <SettingsTabs prefix="settings-extension" label="扩展连接" selected={extensionTab} onSelect={setExtensionTab}
                tabs={[{ id: 'realtime', label: '实时感知' }, { id: 'mcp', label: 'MCP' }]}>
            {extensionTab === 'realtime' ? <>
            <p className="text-xs text-slate-500 mb-3 leading-relaxed">
                让AI角色感知真实世界：天气、新闻热点、当前时间。角色可以根据天气表达关心，或谈论近期热点话题。
            </p>

            {/* 图标和实时感知页里各项的线性图标保持一致；开启态统一用主题色 */}
            <div className={`grid ${packageHas('xiaohongshu') ? 'grid-cols-5' : 'grid-cols-4'} gap-2 text-center`}>
                {([
                    { label: '天气', on: realtimeConfig.weatherEnabled, Icon: Sun },
                    { label: '新闻', on: realtimeConfig.newsEnabled, Icon: Newspaper },
                    { label: 'Notion', on: realtimeConfig.notionEnabled, Icon: NotePencil },
                    { label: '飞书', on: realtimeConfig.feishuEnabled, Icon: Notebook },
                    ...(packageHas('xiaohongshu') ? [{ label: '小红书', on: realtimeConfig.xhsEnabled, Icon: Book }] : []),
                ]).map(({ label, on, Icon }) => (
                    <div key={label} className={`py-3 rounded-xl text-xs font-bold ${on ? 'bg-primary/10 text-primary-text' : 'bg-slate-50 text-slate-500'}`}>
                        <Icon size={20} weight={on ? 'fill' : 'regular'} className="mx-auto mb-1" />
                        {label}
                    </div>
                ))}
            </div>
            <button onClick={() => { trackEvent('打开实时感知配置'); setRtUserLocationPage('location'); setShowRealtimeModal(true); }} className="mt-4 w-full py-3 bg-primary-fill text-on-primary hover:bg-primary-fill-focus rounded-xl text-xs font-bold active:scale-95 transition-transform">
                配置实时感知
            </button>
            </> : <>
            <p className="text-xs text-slate-500 leading-relaxed">
                连接标准 MCP 服务器，让聊天可以调用资料库、搜索、笔记或智能家居等工具。
            </p>
            <p className="text-xs text-slate-500 mt-2 leading-relaxed border-l-2 border-slate-200 pl-2">
                需要自行准备 Streamable HTTP 服务；不配置不会影响内置 Sully、记忆或普通聊天。
            </p>
            {(() => {
                const list = loadMcpServers();
                if (!list.length) return null;
                const on = list.filter(s => s.enabled && s.tools?.length);
                const toolCount = on.reduce((n, s) => n + (s.tools?.length || 0), 0);
                return (
                    <p className="text-xs text-slate-500 mt-2">
                        已配置 {list.length} 个服务器 · {on.length} 个启用中{toolCount ? ` · 共 ${toolCount} 个工具` : ''}
                    </p>
                );
            })()}
            <div className="mt-4 flex gap-2">
                <button
                    onClick={() => { trackEvent('打开「MCP 是什么」说明弹窗'); setShowMcpHelp(true); }}
                    className="flex-1 py-3 rounded-xl bg-slate-100 text-xs font-bold text-slate-600 active:scale-95 transition-transform"
                >MCP 是什么？</button>
                <button onClick={() => { trackEvent('打开MCP工具服务器配置'); setShowMcpModal(true); }} className="flex-1 py-3 bg-primary-fill text-on-primary hover:bg-primary-fill-focus rounded-xl text-xs font-bold active:scale-95 transition-transform">
                    管理服务器
                </button>
            </div>
            </>}
            </SettingsTabs>
        </SettingsSection>}

        {!floating && <>
        <button type="button" className="amsg-settings-entry" onClick={() => openUsage('设置')}>
            <span className="amsg-entry-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M10.5 6a7.5 7.5 0 1 0 7.5 7.5h-7.5V6Z" /><path strokeLinecap="round" strokeLinejoin="round" d="M13.5 10.5H21A7.5 7.5 0 0 0 13.5 3v7.5Z" /></svg></span>
            <span className="min-w-0 flex-1 text-left text-sm font-semibold text-slate-600 tracking-wider">使用情况</span>
            <svg className="amsg-entry-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="m9 6 6 6-6 6" /></svg>
        </button>

        <ActiveMsgSettingsEntry onOpen={openAmsgPage} connected={Boolean(amsgGlobalConfig?.initializedAt && amsgGlobalConfig.workerUrl?.trim())} enabled={amsgGlobalConfig?.workerUrl?.trim() ? isAmsg2GloballyEnabled(amsgGlobalConfig) : undefined} cronPaused={amsgCloudCronPaused} toggling={amsgGlobalToggling} onToggle={next => void handleToggleAmsg2Global(next)} />

        <SettingsSection
            title="大陆连接优化"
            icon={
                <div className="p-2 bg-slate-100 rounded-xl text-slate-600">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M7.5 21 3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" /></svg>
                </div>
            }
        >
            <RelaySettingsSection />
        </SettingsSection>

        {/* 自定义网络代理 — 刻意低调的高级入口。默认折叠，不主动指引基本发现不了。
            普通用户无需配置：默认走作者部署的公共 Worker，所有功能开箱即用。 */}
        {!showProxyConfig ? (
            <button
                onClick={() => setShowProxyConfig(true)}
                className="w-full text-center text-xs text-slate-500 hover:text-slate-600 py-1 transition-colors"
            >
                · 自定义网络代理 ·
            </button>
        ) : (
            <section ref={proxyConfigSectionRef} className="scroll-mt-4 bg-white/60 rounded-2xl p-4 border border-slate-100">
                <div className="flex items-center justify-between mb-2">
                    <h2 className="text-xs font-semibold text-slate-500">自定义网络代理 (Worker)</h2>
                    <button onClick={() => { setShowProxyConfig(false); setProxyWorkerInput(getProxyWorkerUrl()); }} className="relative before:absolute before:-inset-x-3 before:-inset-y-3 before:content-[''] text-xs text-slate-500">收起</button>
                </div>

                <div className="text-xs text-slate-600 bg-slate-50 rounded-xl px-3 py-2.5 mb-3 leading-relaxed">
                    <b>一般无需修改。</b>默认地址负责静态网页环境中需要跨域转发的联网功能；
                    GitHub 备份仍默认直连，仅在备份设置中手动开启中转后才会使用 Worker。
                    如果你部署了自己的 <b>worker/index.js</b>，可在此处更换为自己的实例。
                </div>

                <div className="mb-3 rounded-xl bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-600">
                    <p className="mb-1.5 font-bold">部署自己的 Worker</p>
                    <ol className="space-y-1">
                        <li><b>1.</b> 在 Cloudflare 控制台进入 Workers &amp; Pages，新建一个 Worker。</li>
                        <li><b>2.</b> 打开并复制完整的 <a href={PROXY_WORKER_SOURCE_URL} target="_blank" rel="noreferrer" className="py-2.5 font-bold underline underline-offset-2">worker/index.js 源码</a>，替换编辑器里的默认代码，然后部署。</li>
                        <li><b>3.</b> 复制部署得到的 <b>https://xxx.workers.dev</b> 地址，粘贴到下方并保存。</li>
                    </ol>
                </div>

                <ApiInput
                    type="text"
                    value={proxyWorkerInput}
                    onChange={(e) => setProxyWorkerInput(e.target.value)}
                    placeholder={DEFAULT_PROXY_WORKER}
                    className={`${FIELD_CLASS} mb-2`}
                />

                <div className="grid grid-cols-2 gap-2">
                    <button onClick={handleResetProxyWorker} className="py-2 bg-slate-100 rounded-xl text-xs font-bold text-slate-600 active:scale-95 transition-transform">
                        恢复默认
                    </button>
                    <button onClick={handleSaveProxyWorker} className="py-2 bg-primary-fill text-on-primary hover:bg-primary-fill-focus rounded-xl text-xs font-bold active:scale-95 transition-transform">
                        保存
                    </button>
                </div>

                <p className="text-xs text-slate-500 px-1 mt-2 leading-relaxed">
                    仅填写域名（如 <b>{DEFAULT_PROXY_WORKER}</b>），请勿包含 /search、/webdav、/api 等路径。
                    联网搜索 / 备份代理 / Notion / 飞书 / 点单 / 网页抓取{packageHas('xiaohongshu') ? ' / 小红书 Lite' : ''}{packageHas('neteaseMusic') ? ' / 音乐' : ''} 均会使用此处填写的 Worker。
                    {packageHas('neteaseMusic') && '（音乐播放器中另有独立的地址输入框，单独填写后以该地址为准。）'}
                </p>
            </section>
        )}

        <SettingsSection
            title="应用锁"
            icon={
                <div className="p-2 bg-slate-100 rounded-xl text-slate-600">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z" /></svg>
                </div>
            }
        >
            <AppLockSettingsSection />
        </SettingsSection>

        {/* 连续使用提醒只在 iOS 安装包里有，见 docs/in-use-notices.md */}
        {IS_IOS_PACKAGE && <SettingsSection
            title="使用提醒"
            icon={
                <div className="p-2 bg-slate-100 rounded-xl text-slate-600">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" /></svg>
                </div>
            }
        >
            <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                    <span className="text-sm font-bold text-slate-600">连续使用提醒</span>
                    <p className="text-xs text-slate-500 leading-relaxed mt-1">连续使用每满 2 小时提醒一次</p>
                </div>
                <Switch aria-label="连续使用提醒" checked={usageReminderOn} onChange={next => {
                    setUsageReminderOn(next);
                    setUsageReminderEnabled(next);
                }} />
            </div>
        </SettingsSection>}

        {/* 求助提示只在 iOS 安装包里有，见 docs/in-use-notices.md */}
        {IS_IOS_PACKAGE && <SettingsSection
            title="心理援助"
            icon={
                <div className="p-2 bg-slate-100 rounded-xl text-slate-600">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12Z" /></svg>
                </div>
            }
        >
            <SelfHarmHelpSection />
        </SettingsSection>}

        {/* 发送前同意只在 iOS 安装包里生效，见 docs/in-use-notices.md */}
        {IS_IOS_PACKAGE && <SettingsSection
            title="模型服务商"
            icon={
                <div className="p-2 bg-slate-100 rounded-xl text-slate-600">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M6 12 3.269 3.125A59.769 59.769 0 0 1 21.485 12 59.768 59.768 0 0 1 3.27 20.875L5.999 12Zm0 0h7.5" /></svg>
                </div>
            }
        >
            <ProviderConsentList addToast={addToast} />
        </SettingsSection>}

        {/* ───────── 使用统计 ─────────
            只在配了统计环境变量的构建里显示。自部署实例本来就一个统计请求都不发，
            给个关不掉也没东西可关的开关只会更让人犯嘀咕。 */}
        {isAnalyticsConfigured() && (
        <SettingsSection
            title="使用统计"
            icon={
                <div className="p-2 bg-slate-100 rounded-xl text-slate-600">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 0 1 3 19.875v-6.75ZM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V8.625ZM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V4.125Z" />
                    </svg>
                </div>
            }
        >
            <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-bold text-slate-600">参与使用统计</span>
                    <Switch aria-label="参与使用统计" checked={analyticsEnabled} onChange={next => {
                        setAnalyticsEnabledState(next);
                        setAnalyticsEnabled(next);
                    }} />
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                    仅统计页面打开和功能使用的次数，以及记忆条数 / 角色数所在的区间。
                    {!IS_PACKAGED_APP && ' 网页版另外记录此设备打开页面的耗时（由浏览器测量，单位为毫秒），安装包不记录此项。 '}
                    不收集你和角色的任何对话、记忆、设定，不收集你输入的任何文字，不收集 API 和 MCP 配置。
                </p>
                <p className="text-xs text-slate-500 leading-relaxed">
                    SullyOS·糯米机 的功能较多，统计数据用于了解哪些功能实际被使用、用户在配置时的哪一步遇到困难，
                    以便优先改进常用的功能。
                    关闭后不影响任何功能。
                </p>
                <p className="text-xs text-slate-500 leading-relaxed">
                    {IS_PACKAGED_APP ? '关闭后立即停止发送，下次启动起不再连接统计服务器。安装包与网页版发送同一套事件，如需核实，可在电脑上打开网页版查看每个请求的内容。' : <>
                    浏览器已开启 Do Not Track 时，无论此开关是否打开都不会统计。
                    关闭后立即停止发送，下次启动起不再连接统计服务器。如需核实，可在网页版按 F12 打开 Network 面板，
                    每个请求的内容均可在你自己的浏览器中查看；安装包发送的是同一套事件。</>}
                </p>
                {IS_IOS_PACKAGE && <p className="text-xs text-slate-500 leading-relaxed">
                    例外：在美国地区的 App Store 正式版中，求助卡片出现的次数不受此开关控制，每次出现均会上报，
                    内容仅为「出现了一次」。美国部分州的法律要求统计并公布此次数。
                </p>}
            </div>
        </SettingsSection>
        )}

        <SettingsSection
            title="关于"
            icon={
                <div className="p-2 bg-slate-100 rounded-xl text-slate-600">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="m11.25 11.25.041-.02a.75.75 0 0 1 1.063.852l-.708 2.836a.75.75 0 0 0 1.063.853l.041-.021M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-3.75h.008v.008H12V8.25Z" /></svg>
                </div>
            }
        >
            <LegalAboutLinks />
            {IS_IOS_PACKAGE && <DevDebugAboutRow />}
        </SettingsSection>

        {/* 打赏入口放在设置卡片之后，免得把应用锁、关于这些设置项隔开 */}
        {packageHas('tipping') && <SullySupportEntry ref={supportEntryRef} onOpen={() => { trackEvent('打开打赏 Sully', { 入口: '设置' }); setSupportLanding(undefined); setShowSupport(true); }} />}

        <VersionInfo />
        </>}

      </div>

      {showSupport && packageHas('tipping') && <React.Suspense fallback={
          <section className="sully-support support-page" aria-label="打赏 Sully" onKeyDown={event => {
              if (event.key === 'Escape') { event.stopPropagation(); setShowSupport(false); }
          }}><div className="support-loading"><header className="support-header"><button autoFocus className="header-back" type="button" onClick={() => setShowSupport(false)} aria-label="返回设置"><SupportIcon name="back" /></button><h1>打赏 Sully</h1><span /></header><p role="status">猫猫正在准备小票…</p></div></section>
      }><SullySupportPage key={supportLanding} initialReport={supportLanding === 'report'} initialPayment={supportLanding === 'payment'} characterGroups={characterGroups} characters={characters} userProfile={userProfile} onClose={() => setShowSupport(false)} /></React.Suspense>}

      {/* Cloud Config Modal */}
      {/* 取消和保存放进弹窗底栏，替掉通用弹窗自带的「关闭」，避免两个退出入口叠在一起 */}
      <Modal isOpen={showCloudModal} title="云端备份配置" onClose={() => setShowCloudModal(false)} footer={<button onClick={handleSaveCloudConfig} disabled={!cbUrl || !cbUsername || !cbPassword} className={MODAL_PRIMARY_BUTTON_CLASS}>保存配置</button>}>
          <div className="space-y-4 p-1">
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3">
                  <p className="text-xs text-amber-800 leading-relaxed">
                      <b>🪜 需要网络代理工具</b><br/>
                      InfiniCloud 是日本的服务，国内直连通常无法打开注册页，也无法同步备份。<b>注册和之后每次同步都需要保持网络代理工具开启</b>，否则会连接失败或超时。
                  </p>
              </div>
              <div className="bg-slate-50 rounded-xl p-3">
                  <p className="text-xs text-slate-600 leading-relaxed">
                      <b>快速上手 (InfiniCloud, 免费 20GB):</b><br/>
                      1. 注册 <a href="https://infini-cloud.net/" target="_blank" rel="noopener noreferrer" className="py-2.5 text-primary-text underline font-bold">infini-cloud.net ↗</a>（邮箱验证）<br/>
                      2. 登录后 <b>My Page</b> 最底 → 勾选 <b>Turn on Apps Connection</b><br/>
                      3. 顶栏 <b>Apps</b> → 复制 <b>WebDAV URL</b> / <b>Connection ID</b> / <b>Apps Password</b><br/>
                      4. 用户名填 <b>Connection ID</b>（不是邮箱），密码填 <b>Apps Password</b>
                  </p>
              </div>
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3">
                  <p className="text-xs text-amber-800 leading-relaxed">
                      <b>⚠️ Apps Password ≠ 登录密码</b><br/>
                      <b>Apps Password</b> 是 <b>Apps</b> 页面里显示在 <b>WebDAV URL</b>、<b>Connection ID</b> <b>下方</b>的一串<b>可复制</b>的应用专用密码，向下滚动即可看到。请将其复制粘贴至上方的"密码"输入框，使用账号登录密码会返回 401 错误。
                  </p>
              </div>
              <div>
                  <label className={FIELD_LABEL_CLASS}>WebDAV 地址</label>
                  <ApiInput type="url" value={cbUrl} onChange={(e) => setCbUrl(e.target.value)} placeholder="https://xxx.infini-cloud.net/dav/" className={FIELD_CLASS} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                  <div>
                      <label className={FIELD_LABEL_CLASS}>用户名</label>
                      <ApiInput type="text" value={cbUsername} onChange={(e) => setCbUsername(e.target.value)} placeholder="邮箱或用户名" className={FIELD_CLASS} />
                  </div>
                  <div>
                      <label className={FIELD_LABEL_CLASS}>密码</label>
                      <ApiSecretInput value={cbPassword} onApply={next => setCbPassword(next)} placeholder="应用专用密码" className={FIELD_CLASS} />
                  </div>
              </div>
              <div>
                  <label className={FIELD_LABEL_CLASS}>备份目录</label>
                  <ApiInput type="text" value={cbPath} onChange={(e) => setCbPath(e.target.value)} placeholder="/SullyBackup/" className={FIELD_CLASS} />
              </div>
              <button onClick={handleTestCloudConnection} disabled={cloudTesting || !cbUrl || !cbUsername || !cbPassword} className="w-full py-2.5 bg-slate-100 rounded-xl text-xs font-bold text-slate-600 disabled:opacity-40">
                  {cloudTesting ? '测试中...' : '测试连接'}
              </button>
              {cloudTestResult && (
                  <p className={`text-xs leading-relaxed text-center font-medium ${cloudTestResult.startsWith('✓') ? 'text-emerald-700' : 'text-red-600'}`}>{cloudTestResult}</p>
              )}
              {cloudBackupConfig.enabled && (
                  <button onClick={() => { trackEvent('关闭云端备份', { provider: cloudBackupConfig.provider === 'github' ? 'github' : 'webdav' }); updateCloudBackupConfig({ enabled: false }); setShowCloudModal(false); addToast('云端备份已关闭', 'info'); }} className="w-full py-2 text-xs text-red-600 font-medium">关闭云端备份</button>
              )}
          </div>
      </Modal>

      {/* GitHub Backup Modal — minimum-input flow: paste a token, we figure
          out owner via /user and auto-create a private 'sully-backup' repo. */}
      {/* 底栏只留一个「关闭」出口；已连接时旁边放断开 */}
      <Modal isOpen={showGithubModal} title="GitHub 备份" onClose={() => setShowGithubModal(false)} footer={cloudBackupConfig.enabled && cloudBackupConfig.provider === 'github' ? (
          <button onClick={handleDisableCloud} className={MODAL_DANGER_BUTTON_CLASS}>断开 GitHub</button>
      ) : undefined}>
          <div className="space-y-4 p-1">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                  <p className="text-xs text-slate-700 leading-relaxed">
                      <b>三步连接 GitHub：</b><br/>
                      ① 点击下方按钮，前往 GitHub 创建 Token<br/>
                      ② 复制 Token，返回并粘贴至下方输入框<br/>
                      ③ 点击 <b>测试并连接</b> — 将自动创建私有仓库 <code className="bg-white px-1 rounded">{ghRepo || 'sully-backup'}</code>
                  </p>
                  <p className="text-xs text-slate-500 leading-relaxed border-t border-slate-200 pt-2">
                      <b>连接成功不代表上传一定成功。</b> GitHub 网页、账号接口和 ZIP 附件上传分别使用
                      <code className="mx-0.5 bg-white px-1 rounded">github.com</code>、
                      <code className="mx-0.5 bg-white px-1 rounded">api.github.com</code>、
                      <code className="mx-0.5 bg-white px-1 rounded">uploads.github.com</code>。
                      {IS_PACKAGED_APP ? '不同网络和网络代理工具分流可能仅接管其中一部分，因此可能出现“其他功能正常但上传失败”或“开启网络代理工具后反而无法连接”。' : '不同网络、网络代理工具分流和 iOS PWA 可能仅接管其中一部分，因此可能出现“网页可以打开但上传失败”或“开启网络代理工具后反而无法连接”。'}
                  </p>
              </div>

              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3">
                  <p className="text-xs text-amber-800 leading-relaxed">
                      <b>⚠️ 在 GitHub 页面仅需修改一处:</b><br/>
                      将 <b>Expiration</b>(有效期)下拉框 <b>从 90天 改为 No expiration</b>（永不过期）。
                      否则 Token 将在 90 天后过期，备份会因 401 错误失败。<br/>
                      其他选项无需修改：Note 已填写「Sully 备份」，<b>repo</b> 权限已勾选，
                      滚动至页面底部，点击绿色 <b>Generate token</b> 即可。
                  </p>
              </div>

              <a
                  href="https://github.com/settings/tokens/new?scopes=repo&description=Sully%20%E5%A4%87%E4%BB%BD"
                  target="_blank" rel="noopener noreferrer"
                  onClick={() => trackEvent('跳去 GitHub 创建 Token')}
                  className="block w-full py-3 bg-slate-100 text-slate-600 rounded-xl text-xs font-bold text-center active:scale-95 transition-all"
              >
                  ① 前往 GitHub 创建 Token ↗
              </a>

              <div>
                  <label className={FIELD_LABEL_CLASS}>② Personal Access Token</label>
                  <ApiSecretInput
                      value={ghToken}
                      onApply={next => setGhToken(next)}
                      placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
                      className={`${FIELD_CLASS} font-mono`}
                  />
                  <p className={FIELD_HELP_CLASS}>
                      Token 保存在本机配置中。GitHub 默认直连；在网页中备份和恢复都需要在下方高级选项开启应用内中转（GitHub 的附件服务器不允许网页直接上传和下载，与网络代理工具无关）。中转本身也需要你的网络能够连接，开启后仍无法传输时，请开启网络代理工具后重试。
                      仅在你手动开启后，Token 才会随 GitHub 请求经过所选 Worker，项目不会主动留存。
                  </p>
              </div>

              <button
                  onClick={handleTestGithub}
                  disabled={ghTesting || !ghToken.trim()}
                  className="w-full py-3 bg-primary-fill text-on-primary hover:bg-primary-fill-focus rounded-xl text-xs font-bold active:scale-95 transition-all disabled:opacity-40"
              >
                  {ghTesting ? '连接中...' : '③ 测试并连接'}
              </button>
              {ghTestResult && (
                  <p className={`text-xs leading-relaxed text-center font-medium ${ghTestResult.startsWith('✓') ? 'text-emerald-700' : 'text-red-600'}`}>
                      {ghTestResult}
                  </p>
              )}
              {ghTestResult.startsWith('✓') && cloudBackupConfig.githubOwner && (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 space-y-1.5">
                      <p className="text-xs text-emerald-800 font-medium">
                          🎉 备份将上传至:
                      </p>
                      <a
                          href={`https://github.com/${cloudBackupConfig.githubOwner}/${cloudBackupConfig.githubRepo || 'sully-backup'}/releases`}
                          target="_blank" rel="noopener noreferrer"
                          className="block text-xs text-emerald-700 font-mono break-all underline hover:text-emerald-900"
                      >
                          github.com/{cloudBackupConfig.githubOwner}/{cloudBackupConfig.githubRepo || 'sully-backup'}/releases ↗
                      </a>
                      <p className="text-xs text-emerald-700 leading-relaxed">
                          每次备份会创建一个新的 release（带时间戳）。如需查看 / 删除旧备份，请前往此网址。
                      </p>
                  </div>
              )}

              <button
                  onClick={() => { if (!ghShowAdvanced) trackEvent('展开 GitHub 高级选项'); setGhShowAdvanced(v => !v); }}
                  className="relative before:absolute before:inset-x-0 before:-inset-y-2.5 before:content-[''] w-full text-xs text-slate-500 underline-offset-2 hover:underline"
              >
                  {ghShowAdvanced ? '收起高级选项 ▲' : '高级选项 ▼'}
              </button>
              {ghShowAdvanced && (
                  <div className="space-y-3 bg-slate-50 rounded-xl p-3">
                      <div>
                          <label className={FIELD_LABEL_CLASS}>备份仓库名</label>
                          <ApiInput
                              type="text"
                              value={ghRepo}
                              onChange={(e) => setGhRepo(e.target.value)}
                              placeholder="sully-backup"
                              className={`${FIELD_CLASS} font-mono`}
                          />
                          <p className={FIELD_HELP_CLASS}>不存在会自动创建为私有仓库。</p>
                      </div>
                      <div className="flex items-center justify-between gap-3 text-xs text-slate-600">
                          <span>应用内 Cloudflare 中转（与手机 / 电脑的网络代理工具无关）</span>
                          <Switch size="sm" aria-label="应用内 Cloudflare 中转" checked={ghUseProxy} onChange={next => handleGithubProxyToggle(next)} />
                      </div>
                      <p className="text-xs text-slate-500 leading-relaxed">
                          <b>{`当前线路：${IS_PACKAGED_APP ? 'App' : '浏览器'} → ${ghUseProxy ? 'Cloudflare Worker → GitHub。' : 'GitHub 直连。'}`}</b>
                          开关状态会立即保存，不必重新连接。系统网络代理工具可能因{IS_PACKAGED_APP ? '规则分流或节点' : '规则分流、节点或 PWA 未接管'}而遗漏
                          <code className="mx-0.5 bg-white px-1 rounded">uploads.github.com</code>；应用内中转是另一条独立线路，也可能被某些网络拦截。
                      </p>
                      <p className="text-xs text-slate-500 leading-relaxed">
                          中转只负责转发，备份仍存放在你的 GitHub 私有仓库；项目不建立备份数据库，也不主动留存 Token 或备份文件。
                          大于 32MB 时会自动分片，并在全部完成后发布。
                      </p>
                  </div>
              )}

          </div>
      </Modal>

      {/* Cloud Restore Modal */}
      <Modal
          isOpen={ghRelayAsk}
          title="需要开启应用内中转"
          onClose={declineGithubRelay}
          footer={
              <button onClick={acceptGithubRelay} className={MODAL_PRIMARY_BUTTON_CLASS}>开启中转并连接</button>
          }
      >
          <div className="space-y-3 text-sm text-slate-600 leading-relaxed">
              <p>在网页中，GitHub 备份需经过应用内的 Cloudflare 中转才能运行。GitHub 存放附件的服务器不允许网页直接上传和下载，与网络、网络代理工具无关。</p>
              <p>开启后，Token 和备份文件会经过所选 Worker 转发，项目不会主动留存。</p>
              <p>中转仅用于让网页能够传输，能否成功仍取决于你的网络能否连接中转；无法传输时，请开启网络代理工具后重试。</p>
              <p className="text-xs text-slate-500">如不开启，此功能无法运行，将保持关闭。</p>
          </div>
      </Modal>

      <Modal isOpen={showCloudRestoreModal} title="从云端恢复" onClose={() => setShowCloudRestoreModal(false)}>
          <div className="space-y-2 p-1">
              {cloudBackupListState === 'loading' ? (
                  <div className="text-center py-8"><p className="text-xs text-slate-500">正在加载云端备份列表...</p></div>
              ) : cloudBackupListState === 'error' ? (
                  <div className="text-center py-7 px-3 space-y-3">
                      <p className="text-xs text-red-600 leading-relaxed">{cloudBackupListError || '获取云端备份列表失败'}</p>
                      <button onClick={handleOpenCloudRestore} className="px-4 py-2 rounded-xl bg-primary-fill text-on-primary hover:bg-primary-fill-focus text-xs font-bold">重新加载</button>
                  </div>
              ) : cloudBackupListState === 'ready' && cloudBackupFiles.length === 0 ? (
                  <div className="text-center py-8"><p className="text-xs text-slate-500">云端暂无备份</p></div>
              ) : (
                  <>
                      <p className="text-xs text-slate-500 mb-2">选择要恢复的备份文件:</p>
                      <div className="max-h-[50vh] overflow-y-auto space-y-2">
                          {cloudBackupFiles.map((file, i) => file.status === 'incomplete' ? (
                              <div key={file.href || i} className="w-full p-3 bg-amber-50/70 border border-amber-200 rounded-xl text-left">
                                  <div className="flex items-start justify-between gap-2">
                                      <p className="text-xs text-slate-700 font-medium truncate">{file.name}</p>
                                      <span className="shrink-0 px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-[11px] font-bold">上传未完成</span>
                                  </div>
                                  <p className="text-xs text-amber-700 mt-1 leading-relaxed">{file.statusMessage || '附件不完整，无法恢复'}</p>
                                  <div className="flex items-center justify-between gap-3 mt-2">
                                      <span className="text-xs text-slate-500">{file.lastModified ? new Date(file.lastModified).toLocaleString('zh-CN') : '未知时间'}</span>
                                      {cloudBackupConfig.provider === 'github' && cloudBackupConfig.githubOwner && (
                                          <a
                                              href={`https://github.com/${cloudBackupConfig.githubOwner}/${cloudBackupConfig.githubRepo || 'sully-backup'}/releases`}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] text-xs text-amber-700 font-semibold hover:underline"
                                          >前往 GitHub 查看 ↗</a>
                                      )}
                                  </div>
                              </div>
                          ) : (
                              <button key={file.href || i} onClick={() => handleCloudRestore(file)} className="w-full p-3 bg-white border border-slate-200 rounded-xl text-left hover:bg-slate-50 transition-colors active:scale-[0.98]">
                                  <p className="text-xs text-slate-700 font-medium truncate">{file.name}</p>
                                  <div className="flex items-center gap-3 mt-1">
                                      <span className="text-xs text-slate-500">{file.lastModified ? new Date(file.lastModified).toLocaleString('zh-CN') : '未知时间'}</span>
                                      <span className="text-xs text-slate-500">{file.size > 0 ? `${(file.size / 1024 / 1024).toFixed(1)} MB` : ''}</span>
                                  </div>
                              </button>
                          ))}
                      </div>
                  </>
              )}
          </div>
      </Modal>

      {/* API 调用记录页面 */}

      {rescueOptions && <DatabaseRescue settings={{ options: rescueOptions, onClose: () => setRescueOptions(null) }} />}

      {/* 强制导出 Modal */}
      <Modal isOpen={showExportModal} title="备份下载" onClose={() => { revokeDownloadUrl(); setShowExportModal(false); }}>
          <div className="space-y-4 text-center py-4">
              {exportSaveCancelled ? (
                  <div className="w-16 h-16 bg-amber-100 text-amber-500 rounded-full flex items-center justify-center mx-auto mb-2">
                      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-8 h-8"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z" /></svg>
                  </div>
              ) : (
                  <div className="w-16 h-16 bg-green-100 text-green-500 rounded-full flex items-center justify-center mx-auto mb-2">
                      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-8 h-8"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" /></svg>
                  </div>
              )}
              <p className="text-sm font-bold text-slate-700">{exportSaveCancelled ? '备份保存中断' : '备份文件已生成！'}</p>
              <div className="text-left"><BackupMissingAssetsNotice items={exportMissingAssets} /></div>
              {!exportSaveCancelled && <p className="text-xs text-slate-500">{IS_PACKAGED_APP ? '如果没有自动保存，请点击下方链接。' : '如果浏览器没有自动下载，请点击下方链接。'}</p>}
              {downloadUrl && <a href={downloadUrl} download={downloadFileName} onClick={() => recordManualBackupRef.current?.()} className="text-primary-text text-sm underline block py-2">点击手动下载 .zip</a>}
          </div>
      </Modal>

      {/* 使用情况：浮窗模式下也挂在这里，从「备份与恢复」的存储用量一行打开时盖住浮窗内容 */}
      <SettingsDetailPage isOpen={showUsage} title="使用情况" onClose={() => setShowUsage(false)}>
          <React.Suspense fallback={<UsageLoading text="正在打开" />}>
              <UsageStatsPage initialTab={usageTab} onManageFonts={manageFonts} />
          </React.Suspense>
      </SettingsDetailPage>

      {/* 实时感知全屏设置 */}
      <SettingsDetailPage className="realtime-design" sectionLabel="实时感知"
          isOpen={showRealtimeModal}
          title={primaryAwarenessPage ? '实时感知' : USER_LOCATION_PAGE_TITLES[rtUserLocationPage]}
          navigation={primaryAwarenessPage && <nav aria-label="感知分类" className="realtime-groups">
              {awarenessGroups.map(group => <button type="button" key={group.label} disabled={rtUserLocationBusy}
                  aria-current={group === awarenessGroup ? 'page' : undefined}
                  onClick={() => { if (group !== awarenessGroup) setRtUserLocationPage(group.pages[0]); }}>
                  {group.label}
              </button>)}
          </nav>}
          onClose={closeRealtimePage}
          footer={primaryAwarenessPage
              ? <button disabled={rtUserLocationBusy} onClick={handleSaveRealtimeConfig} className={MODAL_PRIMARY_BUTTON_CLASS}>保存配置</button>
              : <button disabled={rtUserLocationBusy} onClick={() => { if (rtUserLocationPage === 'about' || handleSaveUserLocation()) setRtUserLocationPage(getUserLocationParentPage(rtUserLocationPage)); }} className={MODAL_PRIMARY_BUTTON_CLASS}>{rtUserLocationPage === 'about' ? '返回真实定位' : '保存并返回'}</button>}
      >
          <div key={rtUserLocationPage} className={primaryAwarenessPage ? "h-full overflow-y-auto overscroll-contain" : ""}><div className={primaryAwarenessPage ? "amsg-detail-content space-y-5" : "space-y-5"}>
              {primaryAwarenessPage && <nav aria-label={awarenessGroup.label + '功能'} className="realtime-items">
                  {awarenessGroup.pages.map(id => <button key={id} type="button" disabled={rtUserLocationBusy}
                      aria-current={id === rtUserLocationPage ? 'page' : undefined}
                      onClick={() => setRtUserLocationPage(id)}>{id === 'location' ? '定位' : awarenessSections[id]}</button>)}
              </nav>}
              <div className="realtime-card space-y-3">
              {rtUserLocationPage === 'holidays' && <UserHolidaySettings value={rtUserHolidays} onChange={setRtUserHolidays} />}
              {!(rtUserLocationPage in awarenessSections) && <UserLocationSettings hideBack characters={characters} value={rtUserLocation} onChange={setRtUserLocation} onSave={handleSaveUserLocation} page={rtUserLocationPage} onNavigate={setRtUserLocationPage} onBusyChange={setRtUserLocationBusy} userName={userProfile.name} />}
              {rtUserLocationPage === 'weather' && <>
              {/* 天气配置 */}
              <div className="space-y-3">
                  <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                          <Sun size={20} weight="fill" />
                          <span className="text-sm font-bold text-slate-700">天气感知</span>
                      </div>
                      <Switch aria-label="启用天气感知" checked={rtWeatherEnabled} onChange={next => setRtWeatherEnabled(next)} />
                  </div>
                  {rtWeatherEnabled && (
                      <div className="space-y-2">
                          <div>
                              <label className={FIELD_LABEL_CLASS}>OpenWeatherMap API Key（可选）</label>
                              <ApiSecretInput value={rtWeatherKey} onApply={next => setRtWeatherKey(next)} className={`${FIELD_CLASS} font-mono`} placeholder="留空可选免费源 1 / 2，无需注册" />
                          </div>
                          <div>
                              <label className={FIELD_LABEL_CLASS}>默认天气城市</label>
                              <ApiInput type="text" value={rtWeatherCity} onChange={e => setRtWeatherCity(e.target.value)} className={FIELD_CLASS} placeholder="北京 / Beijing / Shanghai" />
                          </div>
                          <WeatherSourceSettings city={rtWeatherCity} apiKey={rtWeatherKey} value={rtWeatherFreeSource} onChange={setRtWeatherFreeSource}
                              onTestResult={ok => trackEvent('测试天气数据源连接', { result: ok ? 'ok' : 'failed' })} />
                          <CharacterWeatherCities characters={characters} value={rtWeatherCities} defaultCity={rtWeatherCity} onChange={setRtWeatherCities}/>
                      </div>
                  )}
              </div>

              </>}
              {rtUserLocationPage === 'news' && <>
              {/* 新闻配置 */}
              <div className="space-y-3">
                  <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                          <Newspaper size={20} weight="fill" />
                          <span className="text-sm font-bold text-slate-700">新闻热点</span>
                      </div>
                      <Switch aria-label="启用新闻感知" checked={rtNewsEnabled} onChange={next => setRtNewsEnabled(next)} />
                  </div>
                  {rtNewsEnabled && (
                      <div className="space-y-2">
                          <p className="text-xs text-slate-500">默认主源：中文多平台热榜（免鉴权，聊天时角色会自动捕捉热点）。选择要关注的平台：</p>
                          <div className="flex flex-wrap gap-1.5">
                              {HOTNEWS_PLATFORM_OPTIONS.map(p => {
                                  const active = rtNewsPlatforms.includes(p.key);
                                  return (
                                      <button
                                          key={p.key}
                                          type="button"
                                          onClick={() => setRtNewsPlatforms(prev => prev.includes(p.key) ? prev.filter(k => k !== p.key) : [...prev, p.key])}
                                          className={`text-xs px-2.5 py-1 rounded-full font-bold transition-colors active:scale-95 ${active ? 'bg-primary-fill text-on-primary' : 'bg-white/80 text-slate-500 border border-slate-200'}`}
                                      >
                                          {p.label}
                                      </button>
                                  );
                              })}
                          </div>
                          {rtNewsPlatforms.length === 0 && (
                              <p className="text-xs text-red-600">未选择任何平台时，将使用 Brave / Hacker News。</p>
                          )}
                          <div className="border-t border-slate-200/50 pt-2 mt-1">
                              <button type="button" aria-expanded={rtBraveOpen} onClick={() => setRtBraveOpen(open => !open)} className="relative before:absolute before:inset-x-0 before:-inset-y-2.5 before:content-[''] w-full text-left text-xs font-bold text-slate-500 select-none flex items-center gap-1.5">
                                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" aria-hidden="true" className={`w-3 h-3 text-slate-400 shrink-0 transition-transform ${rtBraveOpen ? 'rotate-180' : ''}`}><path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" /></svg>
                                  Brave Search（备用源 · <span className="text-red-600">不建议配置</span>）
                              </button>
                              {rtBraveOpen && <div className="mt-2 space-y-1.5">
                                  <p className="text-xs text-slate-500 leading-relaxed">
                                      上方的中文热榜比 Brave 更适合国内场景，<b className="text-slate-700">通常无需配置此项</b>。
                                      此项仅在热榜完全无法获取时作为英文备用源，配置后可能覆盖中文热点，建议留空。
                                  </p>
                                  <ApiSecretInput value={rtNewsApiKey} onApply={next => setRtNewsApiKey(next)} className={`${FIELD_CLASS} font-mono`} placeholder="（不建议）brave.com/search/api" />
                                  <p className="text-xs text-slate-500">仅在中文热榜获取失败时启用；均不可用时，使用 Hacker News（英文）。</p>
                              </div>}
                          </div>
                      </div>
                  )}
              </div>

              {/* Firecrawl 网页读取：方舟计划默认隐藏，代码与降级能力保留。 */}
              {SHOW_FIRECRAWL_ARK_UI && (
              <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                          <PlugsConnected size={20} weight="fill" className="text-amber-600 shrink-0" />
                          <div className="min-w-0">
                              <span className="text-sm font-bold text-amber-800">Firecrawl 网页读取</span>
                              <p className="text-xs text-amber-700">网页分享抓取增强 · 可选</p>
                          </div>
                      </div>
                      <a
                          href={FIRECRAWL_API_KEYS_URL}
                          target="_blank"
                          rel="noreferrer"
                          className="shrink-0 text-xs bg-white border border-amber-200 text-amber-700 px-2.5 py-1.5 rounded-full font-bold"
                      >
                          前往免费注册 ↗
                      </a>
                  </div>

                  <p className="text-xs text-amber-800 leading-relaxed">
                      在聊天中粘贴普通网页时，如原有方式提取失败，会自动使用 Firecrawl 读取动态页面；仍失败时，使用 Jina 与 Worker 读取，额度耗尽不影响分享。免费计划目前每月约 1,000 页。
                  </p>

                  {!firecrawlKeyInput.trim() && (
                      <ol className="rounded-xl border border-amber-200/80 bg-white/70 px-3 py-2 text-xs text-amber-900 leading-relaxed space-y-1">
                          <li><b>1.</b> 点击“前往免费注册”，在 Firecrawl 注册或登录。</li>
                          <li><b>2.</b> 进入 API Keys，创建并复制一个以 <b>fc-</b> 开头的 Key。</li>
                          <li><b>3.</b> 返回此处粘贴，点击“保存并检查额度”。</li>
                      </ol>
                  )}

                  <ApiSecretInput
                      value={firecrawlKeyInput}
                      onApply={next => {
                          setFirecrawlKeyInput(next);
                          setFirecrawlCheckResult(null);
                          setFirecrawlUsage(null);
                      }}
                      className={`${FIELD_CLASS} font-mono`}
                      placeholder="fc-..."
                  />

                  <div className="grid grid-cols-2 gap-2">
                      <button
                          type="button"
                          onClick={handleClearFirecrawl}
                          disabled={firecrawlChecking || !firecrawlKeyInput}
                          className="py-2 bg-slate-100 text-slate-600 text-xs font-bold rounded-xl disabled:opacity-40 active:scale-95 transition-transform"
                      >
                          清除
                      </button>
                      <button
                          type="button"
                          onClick={() => void handleCheckFirecrawl()}
                          disabled={firecrawlChecking}
                          className="py-2 bg-primary-fill text-on-primary hover:bg-primary-fill-focus text-xs font-bold rounded-xl disabled:opacity-50 active:scale-95 transition-transform"
                      >
                          {firecrawlChecking ? '检查中…' : '保存并检查额度'}
                      </button>
                  </div>

                  {firecrawlUsage && (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 leading-relaxed">
                          <b>剩余 {firecrawlUsage.remainingCredits.toLocaleString()} / {firecrawlUsage.planCredits.toLocaleString()} credits</b>
                          {firecrawlUsage.billingPeriodEnd && (
                              <span> · {new Date(firecrawlUsage.billingPeriodEnd).toLocaleDateString('zh-CN')} 刷新</span>
                          )}
                      </div>
                  )}
                  {firecrawlCheckResult && !firecrawlUsage && (
                      <p className={`text-xs leading-relaxed ${firecrawlCheckResult.ok ? 'text-emerald-700' : 'text-red-600'}`}>
                          {firecrawlCheckResult.ok ? '✓ ' : '✗ '}{firecrawlCheckResult.text}
                      </p>
                  )}

                  <p className="text-xs text-slate-500 leading-relaxed">
                      Key 仅保存在当前设备，并由设备直接连接 Firecrawl，不经过项目 Worker。请求明确关闭 Firecrawl 页面缓存；请勿分享需要登录的私密链接。
                  </p>
              </div>
              )}

              </>}
              {rtUserLocationPage === 'notion' && <>
              {/* Notion 配置 */}
              <div className="space-y-3">
                  <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                          <NotePencil size={20} weight="fill" />
                          <span className="text-sm font-bold text-slate-700">Notion 日记</span>
                      </div>
                      <Switch aria-label="启用Notion" checked={rtNotionEnabled} onChange={next => setRtNotionEnabled(next)} />
                  </div>
                  {rtNotionEnabled && (
                      <div className="space-y-2">
                          <div>
                              <label className={FIELD_LABEL_CLASS}>Notion Integration Token</label>
                              <ApiSecretInput value={rtNotionKey} onApply={next => setRtNotionKey(next)} className={`${FIELD_CLASS} font-mono`} placeholder="ntn_... 或 secret_..." />
                          </div>
                          <div>
                              <label className={FIELD_LABEL_CLASS}>Database ID</label>
                              <ApiInput type="text" value={rtNotionDbId} onChange={e => setRtNotionDbId(e.target.value)} className={`${FIELD_CLASS} font-mono`} placeholder="从数据库URL复制" />
                          </div>
                          <button onClick={testNotionApi} className="w-full py-2 bg-slate-100 text-slate-600 text-xs font-bold rounded-xl active:scale-95 transition-transform">测试Notion连接</button>
                          {renderRtTestStatus('notion')}
                          <div className="border-t border-slate-200/50 pt-2 mt-2">
                              <label className={FIELD_LABEL_CLASS}>笔记数据库 ID（可选）</label>
                              <ApiInput type="text" value={rtNotionNotesDbId} onChange={e => setRtNotionNotesDbId(e.target.value)} className={`${FIELD_CLASS} font-mono`} placeholder="用户日常笔记的数据库ID" />
                              <p className="text-xs text-slate-500 leading-relaxed mt-1">
                                  填写后，角色会偶尔看到你的笔记标题，并提及你写的内容。留空则不启用。
                              </p>
                          </div>
                          <p className="text-xs text-slate-500 leading-relaxed">
                               1. 在 <a href="https://www.notion.so/my-integrations" target="_blank" className="underline">Notion开发者</a> 创建Integration（新版 Token 以 ntn_ 开头，旧版以 secret_ 开头，均可使用）<br/>
                               2. 创建一个日记数据库，添加"Name"(标题)和"Date"(日期)属性<br/>
                               3. 在数据库右上角菜单中 Connect 你的 Integration<br/>
                               Token 保存在本机配置中；启用后，所选数据库的请求会由网络 Worker 转发，项目不主动留存日记内容。
                          </p>
                      </div>
                  )}
              </div>

              </>}
              {rtUserLocationPage === 'feishu' && <>
              {/* 飞书配置 (中国区替代) */}
              <div className="space-y-3">
                  <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                          <Notebook size={20} weight="fill" />
                          <span className="text-sm font-bold text-slate-700">飞书日记</span>
                          <span className="text-[11px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-full">中国区</span>
                      </div>
                      <Switch aria-label="启用飞书" checked={rtFeishuEnabled} onChange={next => setRtFeishuEnabled(next)} />
                  </div>
                  {rtFeishuEnabled && (
                      <div className="space-y-2">
                          <p className="text-xs text-slate-500 leading-relaxed">
                              Notion 的中国区替代方案，无需网络代理工具。使用飞书多维表格存储日记。
                          </p>
                          <div>
                              <label className={FIELD_LABEL_CLASS}>飞书 App ID</label>
                              <ApiInput type="text" value={rtFeishuAppId} onChange={e => setRtFeishuAppId(e.target.value)} className={`${FIELD_CLASS} font-mono`} placeholder="cli_xxxxxxxx" />
                          </div>
                          <div>
                              <label className={FIELD_LABEL_CLASS}>飞书 App Secret</label>
                              <ApiSecretInput value={rtFeishuAppSecret} onApply={next => setRtFeishuAppSecret(next)} className={`${FIELD_CLASS} font-mono`} placeholder="xxxxxxxxxxxxxxxx" />
                          </div>
                          <div>
                              <label className={FIELD_LABEL_CLASS}>多维表格 App Token</label>
                              <ApiInput type="text" value={rtFeishuBaseId} onChange={e => setRtFeishuBaseId(e.target.value)} className={`${FIELD_CLASS} font-mono`} placeholder="从多维表格URL中获取" />
                          </div>
                          <div>
                              <label className={FIELD_LABEL_CLASS}>数据表 Table ID</label>
                              <ApiInput type="text" value={rtFeishuTableId} onChange={e => setRtFeishuTableId(e.target.value)} className={`${FIELD_CLASS} font-mono`} placeholder="tblxxxxxxxx" />
                          </div>
                           <button onClick={testFeishuApi} className="w-full py-2 bg-slate-100 text-slate-600 text-xs font-bold rounded-xl active:scale-95 transition-transform">测试读取连接</button>
                          {renderRtTestStatus('feishu')}
                           <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-700">
                               测试不会新增记录，仅验证凭据、读取权限和 Table ID。读取成功但写入提示 Forbidden，说明缺少新增记录权限。
                           </p>
                           <p className="text-xs text-slate-500 leading-relaxed">
                                1. 在 <a href="https://open.feishu.cn/app" target="_blank" className="underline">飞书开放平台</a> 创建企业自建应用，获取 App ID 和 Secret<br/>
                                2. 开通「查看、评论、编辑和管理多维表格」权限，创建并发布新版本，完成管理员审批<br/>
                                3. 在目标多维表格的「添加文档应用」中加入该应用，并授予可编辑权限（已开启高级权限时，还需允许新增记录）<br/>
                                4. 添加字段: 标题(文本)、内容(文本)、日期(日期)、心情(文本)、角色(文本)<br/>
                                5. 从多维表格 URL 中获取 App Token 和 Table ID<br/>
                                App Secret 保存在本机配置中；启用后，多维表格请求会由网络 Worker 转发，项目不主动留存表格内容。
                           </p>
                      </div>
                  )}
              </div>

              </>}
              {rtUserLocationPage === 'xhs' && <>
              {/* 小红书 Lite (云端) */}
              <div className="space-y-3">
                  <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                          <Book size={20} weight="fill" />
                          <span className="text-sm font-bold text-slate-700">小红书 Lite</span>
                          <span className="text-[11px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-full">推荐</span>
                      </div>
                      <Switch aria-label="启用小红书 Lite" checked={rtXhsMcpEnabled && rtXhsMode === 'lite'} onChange={async next => {
                          if (next) {
                              const ok = await requestConfirm({
                                  title: '启用小红书 Lite 风险提示',
                                  message: XHS_RISK_TEXT,
                                  confirmText: '确认开启',
                                  variant: 'warning',
                              });
                              if (!ok) return;
                              setRtXhsMcpEnabled(true); setRtXhsEnabled(true); setRtXhsMode('lite');
                          } else {
                              setRtXhsMcpEnabled(false); setRtXhsEnabled(false);
                          }
                      }} />
                  </div>
                  {rtXhsMcpEnabled && rtXhsMode === 'lite' && (
                      <div className="space-y-2">
                          <p className="text-xs text-slate-500 leading-relaxed">
                              无需电脑或扫码：粘贴一次小红书 / RedNote cookie，即可搜索、浏览、查看详情及互动；国内小红书还支持发帖(带图)。地址已内置，无需填写。
                          </p>
                          <p className="text-xs text-amber-700 leading-relaxed bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5">{XHS_RISK_TEXT}</p>
                          <div>
                              <div className="flex items-center justify-between mb-1">
                                  <label className={FIELD_LABEL_CLASS}>小红书 Cookie</label>
                                  {rtXhsCookie.trim() && showRtXhsCookie ? (
                                      <button type="button" onClick={() => setShowRtXhsCookie(false)} className="relative before:absolute before:-inset-x-3 before:-top-3.5 before:-bottom-2.5 before:content-[''] text-xs font-medium text-primary-text">
                                          隐藏
                                      </button>
                                  ) : null}
                              </div>
                              {rtXhsCookie.trim() && !showRtXhsCookie ? (
                                  <div className={`${FIELD_CLASS} flex items-center justify-between`}>
                                      <span>已填写（{rtXhsCookie.trim().length} 字符，已隐藏防截屏泄露）</span>
                                      <button type="button" onClick={() => setShowRtXhsCookie(true)} className="relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] text-xs font-bold text-primary-text shrink-0 ml-2">显示 / 编辑</button>
                                  </div>
                              ) : (
                                  <ApiTextarea
                                      value={rtXhsCookie}
                                      onFocus={() => setShowRtXhsCookie(true)}
                                      onChange={e => {
                                          const next = e.target.value;
                                          setRtXhsCookie(next);
                                          setRtXhsPlatform(undefined);
                                          setShowRtXhsCookie(Boolean(next.trim()));
                                      }}
                                      rows={2}
                                      className={`${FIELD_CLASS} font-mono resize-y`}
                                      placeholder="a1=...; web_session=...; （从浏览器登录后复制完整 cookie）"
                                  />
                              )}
                          </div>
                          <label className="block space-y-1">
                              <span className={FIELD_LABEL_CLASS}>测试笔记（可选）</span>
                              <input value={xhsTestLink} disabled={xhsTesting} autoComplete="off" spellCheck={false}
                                  onChange={e => {
                                      setXhsTestLink(e.target.value);
                                      setRtTestStatuses(previous => ({ ...previous, 'xhs-lite': '' }));
                                  }}
                                  placeholder="粘贴笔记链接或分享文案" className={FIELD_CLASS} />
                          </label>
                          <p className="text-xs leading-relaxed text-slate-500">留空只检查代理和登录。填入后会读取这篇笔记，不保存测试链接，也不发到聊天。</p>
                          <button type="button" disabled={xhsTesting} onClick={testXhsMcp} className="w-full py-2.5 bg-slate-100 text-slate-600 text-xs font-bold rounded-xl active:scale-95 transition-transform disabled:opacity-60">
                              {xhsTesting ? '测试中…' : xhsTestLink.trim() ? '测试连接并读取笔记' : '测试连接'}
                          </button>
                          {renderRtTestStatus('xhs-lite')}
                          {rtTestStatuses['xhs-lite']?.includes('失败') && (
                              <p className="text-xs leading-relaxed text-slate-500">设置底部的「本次运行错误记录」可查看失败步骤和耗时。反馈时只截对应错误，别发账号、Cookie 或分享链接。</p>
                          )}
                          <div className="grid grid-cols-2 gap-2">
                              <div>
                                  <label className={FIELD_LABEL_CLASS}>小红书昵称</label>
                                  <ApiInput value={rtXhsNickname} onChange={e => setRtXhsNickname(e.target.value)} className={FIELD_CLASS} placeholder="测试连接后自动获取" />
                              </div>
                              <div>
                                  <label className={FIELD_LABEL_CLASS}>用户 ID</label>
                                  <ApiInput value={rtXhsUserId} onChange={e => setRtXhsUserId(e.target.value)} className={`${FIELD_CLASS} font-mono`} placeholder="自动获取" />
                              </div>
                          </div>
                          <div>
                              <button type="button" onClick={() => { if (!rtXhsGuideOpen) trackEvent('展开获取 cookie 教程'); setRtXhsGuideOpen(v => !v); }} className="relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] text-xs font-bold text-primary-text underline">📖 点击获取 cookie 教程 {rtXhsGuideOpen ? '▲' : '▼'}</button>
                              {rtXhsGuideOpen && (
                                  <div className="mt-1 bg-white/70 rounded-lg p-2 space-y-1.5">
                                      <pre className="text-xs text-slate-600 whitespace-pre-wrap font-sans leading-relaxed">{XHS_COOKIE_GUIDE}</pre>
                                      <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(XHS_COOKIE_GUIDE); trackEvent('复制 cookie 教程文本', { result: 'copied' }); addToast('教程已复制，可粘贴给其他 AI 咨询', 'success'); } catch { trackEvent('复制 cookie 教程文本', { result: 'clipboard-failed' }); addToast('复制失败，请长按手动选择', 'error'); } }} className="w-full py-1.5 bg-slate-100 text-slate-600 text-xs font-bold rounded-lg active:scale-95 transition-transform">复制教程</button>
                                  </div>
                              )}
                          </div>
                          <p className="text-xs text-slate-500 leading-relaxed bg-slate-100/60 rounded-lg px-2 py-1.5">
                              使用说明：Cookie 保存在本机配置中；使用 Lite 时会随请求发送到网络 Worker，用于登录校验和接口签名，当前开源 Worker 不主动留存。建议使用小号，并在退出账号或 Cookie 失效后及时更新。
                          </p>
                      </div>
                  )}
              </div>
              <div className="space-y-3 border-t border-slate-200 pt-3 text-slate-600">
                  <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                          <Book size={20} weight="fill" />
                          <span className="text-sm font-bold text-slate-700">旧版本地接入 · MCP / Skills</span>
                      </div>
                      <Switch aria-label="启用旧版本地服务" checked={rtXhsMcpEnabled && rtXhsMode === 'local'} onChange={next => { if (next) { setRtXhsMcpEnabled(true); setRtXhsEnabled(true); setRtXhsMode('local'); } else { setRtXhsMcpEnabled(false); setRtXhsEnabled(false); } }} />
                  </div>
                  {rtXhsMcpEnabled && rtXhsMode === 'local' && (
                      <div className="space-y-2">
                          <p className="text-xs text-slate-500 leading-relaxed">
                              供已有本地服务的用户继续使用。首次接入请选择上方的小红书 Lite。
                          </p>
                          <div>
                              <label className={FIELD_LABEL_CLASS}>服务器 URL</label>
                              <ApiInput value={rtXhsLocalUrl} onChange={e => setRtXhsLocalUrl(e.target.value)} className={`${FIELD_CLASS} font-mono`} placeholder="http://localhost:18060/mcp" />
                          </div>
                          <button onClick={testXhsMcp} className="w-full py-2 bg-slate-100 text-slate-600 text-xs font-bold rounded-xl active:scale-95 transition-transform">测试连接</button>
                          {renderRtTestStatus('xhs-local')}
                          <div className="grid grid-cols-2 gap-2">
                              <div>
                                  <label className={FIELD_LABEL_CLASS}>小红书昵称</label>
                                  <ApiInput value={rtXhsNickname} onChange={e => setRtXhsNickname(e.target.value)} className={FIELD_CLASS} placeholder="手动填写" />
                              </div>
                              <div>
                                  <label className={FIELD_LABEL_CLASS}>用户 ID</label>
                                  <ApiInput value={rtXhsUserId} onChange={e => setRtXhsUserId(e.target.value)} className={`${FIELD_CLASS} font-mono`} placeholder="可选，用于查看主页" />
                              </div>
                          </div>
                          <p className="text-xs text-slate-500 leading-relaxed">
                              <b>MCP 模式:</b> 下载 xiaohongshu-mcp + 运行脚本，URL 填 http://localhost:18060/mcp（代理则 18061/mcp）<br/>
                              <b>Skills 模式:</b> URL 填 http://localhost:18061/api（需 Python + xhs-bridge.mjs，额外支持视频/长文）<br/>
                              系统按 URL 结尾自动判断（/mcp 或 /api）。
                          </p>
                      </div>
                  )}
              </div>
              </>}
              {rtUserLocationPage === 'orders' && <>
              {/* 麦当劳 MCP */}
              <div className="space-y-3">
                  <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                          <ForkKnife size={20} weight="fill" />
                          <span className="text-sm font-bold text-slate-700">麦当劳</span>
                          <span className="text-[11px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-full">官方 MCP</span>
                      </div>
                      <Switch aria-label="启用麦当劳" checked={mcdEnabled} onChange={next => handleMcdEnabledChange(next)} />
                  </div>
                  {mcdEnabled && (
                      <div className="space-y-2">
                          <p className="text-xs text-slate-500 leading-relaxed">
                              启用后，在聊天中点击 + 号 → 第二页 → 麦当劳，发送"麦请求"激活，角色即可为你查询菜单和门店、点麦乐送/到店取餐/团餐、积分兑券、查询活动。
                          </p>
                          <div>
                              <label className={FIELD_LABEL_CLASS}>MCP Token (个人)</label>
                              <ApiSecretInput value={mcdToken} onApply={next => handleMcdTokenChange(next)} className={`${FIELD_CLASS} font-mono`} placeholder="前往 open.mcd.cn/mcp 申请" />
                          </div>
                          <button onClick={testMcdApi} disabled={mcdTesting} className="w-full py-2 bg-slate-100 text-slate-600 text-xs font-bold rounded-xl active:scale-95 transition-transform disabled:opacity-60">
                              {mcdTesting ? '测试中…' : '测试连接'}
                          </button>
                          {mcdTestStatus && (
                              <div className={`p-2 rounded-lg text-xs whitespace-pre-line leading-relaxed ${mcdTestStatus.startsWith('✅') ? 'bg-emerald-50 text-emerald-700' : mcdTestStatus.startsWith('❌') ? 'bg-red-50 text-red-600' : 'bg-slate-50 text-slate-600'}`}>
                                  {mcdTestStatus}
                              </div>
                          )}
                          <p className="text-xs text-slate-500 leading-relaxed">
                              1. 访问 <a href="https://open.mcd.cn/mcp" target="_blank" className="underline">open.mcd.cn/mcp</a> 用麦当劳账号登录申请 Token<br/>
                              2. Token 保存在本机配置中；使用点单功能时会随 MCP 请求由网络 Worker 转发，项目不主动留存<br/>
                              3. 下单类操作涉及真实支付，角色会先复述清单，待你确认后再下单<br/>
                              4. 仅中国大陆 (不含港澳台)
                          </p>
                      </div>
                  )}
              </div>

              <hr className="border-slate-200" />
              {/* 瑞幸 MCP */}
              <div className="space-y-3">
                  <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                          <Coffee size={20} weight="fill" />
                          <span className="text-sm font-bold text-slate-700">瑞幸咖啡</span>
                          <span className="text-[11px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-full">官方 MCP</span>
                      </div>
                      <Switch aria-label="启用瑞幸" checked={luckinEnabled} onChange={next => handleLuckinEnabledChange(next)} />
                  </div>
                  {luckinEnabled && (
                      <div className="space-y-2">
                          <p className="text-xs text-slate-500 leading-relaxed">
                              启用后，在聊天中点击 + 号 → 第二页 → 瑞一杯，发送"瑞一杯"激活，角色即可为你查询门店、搜索咖啡、选择规格、下单到店自提、查询取餐码。
                          </p>
                          <div>
                              <label className={FIELD_LABEL_CLASS}>MCP Token (个人)</label>
                              <ApiSecretInput value={luckinToken} onApply={next => handleLuckinTokenChange(next)} className={`${FIELD_CLASS} font-mono`} placeholder="前往 open.lkcoffee.com 登录后复制" />
                          </div>
                          <button onClick={testLuckinApi} disabled={luckinTesting} className="w-full py-2 bg-slate-100 text-slate-600 text-xs font-bold rounded-xl active:scale-95 transition-transform disabled:opacity-60">
                              {luckinTesting ? '测试中…' : '测试连接'}
                          </button>
                          {luckinTestStatus && (
                              <div className={`p-2 rounded-lg text-xs whitespace-pre-line leading-relaxed ${luckinTestStatus.startsWith('✅') ? 'bg-emerald-50 text-emerald-700' : luckinTestStatus.startsWith('❌') ? 'bg-red-50 text-red-600' : 'bg-slate-50 text-slate-600'}`}>
                                  {luckinTestStatus}
                              </div>
                          )}
                          <p className="text-xs text-slate-500 leading-relaxed">
                              1. 访问 <a href="https://open.lkcoffee.com" target="_blank" className="underline">open.lkcoffee.com</a> 用瑞幸账号登录，复制 Token（有效期约 1 个月）<br/>
                              2. Token 保存在本机配置中；使用点单功能时会随 MCP 请求由网络 Worker 转发，项目不主动留存<br/>
                              3. 下单类操作涉及真实支付，角色会先复述清单，待你确认后再下单<br/>
                              4. 上游需经 Worker 代理 (/mcp/luckin)，请确保已部署最新 worker
                          </p>
                      </div>
                  )}
              </div>
              </>}
              </div>
          </div></div>
      </SettingsDetailPage>

      {/* 通用 MCP 管理（从实时感知里独立出来） */}
      <Modal isOpen={showMcpModal} title="MCP" onClose={() => { setShowMcpModal(false); flushMcpToolConfigSync(); }}>
          <div className="space-y-4">
              <McpConnectionConsole addToast={addToast} onMcpConfigChanged={() => {
                  // MCP 配置变更只需重传 tool_config：提示词块与 tools 数组由 worker 在 fire 时
                  // 从 tool_config 现场生成（见 mcpFireCore），不经过 fire_pack，没有陈旧问题，
                  // 所以不用像实时感知那样连提示词一起刷（syncAmsgToolConfigAndPrompts）。
                  // 这一份尤其不能传丢：删掉的服务器要是没同步上去，worker 半夜还会带着
                  // 旧 token 去直连它。重试和底账由 syncAmsgToolConfig 负责。
                  scheduleMcpToolConfigSync(() => syncAmsgToolConfig(realtimeConfig));
              }} />
          </div>
      </Modal>

      {/* MCP 帮助 Modal —— 面向完全不懂 MCP 的用户，讲清用途与部署方式 */}
      <Modal isOpen={showMcpHelp} title="MCP 是什么？" onClose={() => setShowMcpHelp(false)}>
          <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
              <div className="bg-slate-50 rounded-xl p-3 space-y-1.5">
                  <p className="font-bold text-slate-700">MCP 工具服务器</p>
                  <p>
                      MCP（Model Context Protocol）是一套开放协议。接入资料库、联网搜索、笔记或智能家居后，
                      Sully 可以在聊天中调用它们。MCP 配置不会覆盖角色设定、关系或记忆。
                  </p>
              </div>
              <div className="bg-slate-50 rounded-xl p-3 space-y-1.5">
                  <p className="font-bold text-slate-700">🏠 为什么需要自行准备服务器？</p>
                  <p>
                      SullyOS·糯米机 的核心前端可以静态部署，也没有强制所有 MCP 流量经过项目方的中央代理。
                      URL 和凭据默认保存在本机，工具服务器需自行准备，可选择以下任一方式：
                  </p>
                  <p>
                      ☁️ <b>使用现有的云端 MCP 服务</b>：由服务方提供公网 https 地址（可能还有 Token），填入配置即可。<br/>
                      🖥️ <b>在自己的电脑上运行</b>：{IS_PACKAGED_APP ? '需配置内网穿透（如 Cloudflare Tunnel），再填写穿透后的 https 地址。' : <>电脑上的浏览器直接填写 <code className="bg-white/80 px-1 rounded">http://localhost:端口</code>；
                      如需在手机上使用，还需配置内网穿透（如 Cloudflare Tunnel）。</>}<br/>
                      🚀 <b>自行部署到云端</b>：VPS / Cloudflare / Zeabur 等，任何设备随时可用。
                  </p>
              </div>
              <div className="bg-amber-50/60 rounded-xl p-3 space-y-1.5">
                  <p className="font-bold text-amber-700">🚧 测试连接报「Failed to fetch」？</p>
                  <p>
                      通常是{IS_PACKAGED_APP ? ' ' : '浏览器的 '}CORS 跨域限制所致。如可修改服务器，请在服务器端配置 CORS；
                      如无法修改，请在配置中填写「代理 URL」：可在本地运行代理，或将仓库中的 Worker 代理部署至你自己的
                      Cloudflare 账号，具体步骤见教程。
                  </p>
              </div>
              <div className="space-y-2">
                  <a
                      href={MCP_USER_GUIDE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => trackEvent('跳转 MCP 完整教程')}
                      className="block w-full py-2.5 bg-primary-fill text-on-primary hover:bg-primary-fill-focus text-center text-xs font-bold rounded-xl active:scale-95 transition-transform"
                  >📖 打开完整教程（含部署示例）</a>
                  <button
                      type="button"
                      onClick={async () => {
                          const text = `请阅读这份教程，然后一步一步教我把 MCP 工具服务器接入 SullyOS·糯米机。先问清楚我想接什么工具、准备部署在哪（云端/本地电脑/本地+内网穿透），再给对应路线的步骤：\n${MCP_USER_GUIDE_URL}`;
                          try { await navigator.clipboard.writeText(text); trackEvent('复制 MCP 部署指引给 AI', { result: 'copied' }); addToast('已复制，请粘贴给你的 AI', 'success'); }
                          catch { trackEvent('复制 MCP 部署指引给 AI', { result: 'clipboard-failed' }); addToast('复制失败，请手动复制教程链接', 'error'); }
                      }}
                      className="w-full py-2.5 bg-slate-100 text-slate-600 text-xs font-bold rounded-xl active:scale-95 transition-transform"
                  >🤖 复制链接给你的 AI，由其协助部署</button>
                  <p className="text-xs text-slate-500 text-center">教程内容完整，任何 AI 助手阅读后均可协助你完成部署。</p>
              </div>
          </div>
      </Modal>

      {/* 确认重置 Modal */}
      <Modal
          isOpen={showResetConfirm}
          title="系统警告"
          onClose={() => { if (!resetting) setShowResetConfirm(false); }}
          footer={
              <button onClick={confirmReset} disabled={resetting} className={MODAL_DANGER_BUTTON_CLASS}>{resetting ? '清理中…' : '确认格式化'}</button>
          }
      >
          <div className="flex flex-col items-center gap-3 py-2">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-12 h-12 text-red-500"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" /></svg>
              <p className="text-center text-sm text-slate-600 font-medium">
                  这将<span className="text-red-600 font-bold">永久删除所有用户空间</span>的角色、聊天记录、共享素材和系统设置，且无法恢复！
              </p>
              <p className="text-center text-xs text-slate-500">
                  主动消息 2.0 保存在云端的定时任务、角色上下文和 API 凭据也会一并清除。
              </p>
          </div>
      </Modal>

      {/* 云端没清干净：本地还一个字节都没动，让用户决定 */}
      <Modal
          isOpen={!!resetCloudFailure}
          title="云端数据未完全清除"
          onClose={() => setResetCloudFailure(null)}
          footer={
              <button onClick={confirmResetAnyway} disabled={resetting} className={MODAL_DANGER_BUTTON_CLASS}>{resetting ? '清理中…' : '仍然重置'}</button>
          }
      >
          <div className="flex flex-col gap-3 py-2 text-sm text-slate-600">
              <p>{resetCloudFailure?.detail}。本地数据尚未改动，请检查网络和 Worker 连接后重试。</p>
              <p className="text-xs text-slate-500 break-all">
                  Worker 地址：{resetCloudFailure?.workerUrl}
              </p>
              <p className="text-xs text-red-600">
                  如仍然重置，本地数据将被清空，而云端未清除的定时任务仍会按时运行并消耗你的 API 额度。重置后本地不再保存连接信息，只能前往 Cloudflare 后台手动删除该 D1 数据库。
              </p>
          </div>
      </Modal>

      {amsgPage && <ActiveMsgSettingsPages
        initialPage={amsgPage}
        onClose={() => { setAmsgPage(null); if (entry === 'amsg2') floating?.close(); }}
        onRestoreBackup={() => {
            // This is explicit navigation to restore, not a return to the AMSG entry.
            amsgEntryFocus.current = null;
            setAmsgPage(null);
            if (floating) floating.open('backup');
            else requestSettingsFocus('backup');
        }}
        addToast={addToast}
        realtimeConfig={realtimeConfig}
        characters={characters}
        characterGroups={characterGroups}
        characterSettings={{ apiConfig, userProfile, groups, onSave: (id, updater) => updateCharacter(id, previous => ({ activeMsg2Config: updater(previous.activeMsg2Config) })) }}
        onToggleGlobalEnabled={handleToggleAmsg2Global}
        onReenabledAfterConnect={() => void flushAmsg2AfterReenable({ characters, userProfile, groups, realtimeConfig, apiConfig })}
      />}

      {confirmDialog}
    </div>
  );
};

// Initialise editable drafts only after persisted settings have been restored.
export default function SettingsEntry() {
    const { isDataLoaded } = useOS();
    return isDataLoaded ? <Settings /> : <div role="status">正在读取设置…</div>;
}
