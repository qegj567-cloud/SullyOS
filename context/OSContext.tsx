import { bankMediaRow } from '../utils/bank/cafeBackupMedia';
import { isPlainBackupMessage } from '../utils/backupMessageRows';
import { formatUnknownError, httpStatusAction, requestErrorAdvice, textErrorAdvice, type ErrorAdvice } from '../utils/errorSelfCheck';
import { shortenOutputLimitText } from '../utils/outputLimit';
import { migrateFreeWeatherPreference } from '../utils/weatherSources';
import { mergePhoneGeneration, PHONE_GENERATION_COMMITTED, type PhoneGeneration } from '../utils/phoneGeneration';
import { mergePersonaSimLogs, PERSONA_SIM_LOG_LANDED, type PersonaSimLogLandedDetail } from '../utils/personaSimLog';
import { applyPhoneEvidenceChatLink, PHONE_EVIDENCE_SYNCED, type PhoneEvidenceChatLink } from '../utils/phoneEvidence';
import { SESSION_SPACE_ID, DEFAULT_SPACE_ID, listUserSpaces, selectUserSpace, LOCAL_WRITE_ERROR, storageKeys } from '../utils/userSpaces';
import * as localDocuments from '../utils/localDocuments';
import { handleLocalBack } from '../utils/localBackHandlers';
import { updateVirtualTimeIfChanged } from '../utils/blurPolicy';
import {isHomeAssetDisposal} from '../utils/homeAssetCancellation';
import { processHomeMemoryAfterSave } from '../utils/homeMemoryPostHook';
import { homeSharedRecipients } from '../utils/homeSharedEvents';
import { homeRecords } from '../utils/homeRecords';
import { readFriendFeed } from '../utils/friendFeed';
import { collectFriendFeedMedia, exportActivityTextAsset, isActivityTextAsset, withoutPetObservation } from '../utils/activityBackup';
import { appearanceFontCss, isSavedFontId, savedFontDataUrl, savedFontObjectUrl, toSavedFontRef } from '../utils/fontLibrary';
import { HELP_HISTORY_KEY, helpMediaHistory, helpTextHistory } from '../utils/sullyHelpBackup';
import { legacyStickerLinks, portableEmojiRow } from '../utils/emojiBackup';
import { stickerCard, stickerCardMedia } from '../utils/desktopPet/stickerCard';
import { isSelfPet } from '../utils/desktopPet/self';
import { retireCloudCharacter } from '../utils/amsgCloudRetirement';
import { AMSG_OWNER_CHECK_AFTER_IMPORT_LS_KEY } from '../utils/amsgOwnerReconcile';
import { AMSG_GLOBAL_CONFIG_EVENT, isAmsg2GloballyEnabled, isAmsg2WorkerActive } from '../utils/amsgGlobalGate';
import {isBuiltinAppearance, readBuiltinAppearance} from '../utils/builtinAppearance';
import { sameSullyIconSnapshot, SULLY_BIBI_UPGRADE_KEY, upgradeBuiltinSullyBibiIcon } from '../utils/builtinAppearanceUpgrade';
import { browserHolidayCache, deviceTimeZone, getUserHolidayReminder } from '../utils/userHolidays';
import {exportDecorationMedia} from '../utils/decorationMediaBackup';
import {migrateLegacyWhiteboxPresets} from '../utils/legacyWhiteboxPresets';
import {exportBeautyPreferences} from '../utils/beautyPreferencesBackup';
import {exportBeautyAuthorBackup} from '../utils/beautyAuthorBackup';

import { initializeFirstUseGuide } from '../utils/firstUseGuide';
import { startBeautyUsage, stopBeautyUsage, stopBeautyForThemeChange } from '../utils/beautyUsage';
import { FEEDBACK_INVITATION_KEY, hasPriorFeedbackInstallEvidence, initializeFeedbackInvitation, suppressFeedbackInvitation } from '../utils/feedbackInvitation';
import { decorationSelection } from '../utils/decorationPriority';
import { markSystemStylePending } from '../utils/systemStyleState';
import { resetLayoutsForLegacyOrder, resolveDockApps, withoutCustomAppEntries, withoutCustomAppWidgets } from '../utils/launcherLayout';
import type { CustomAppLaunch, CustomAppPackage } from '../utils/customApps/types';
import { CUSTOM_APP_DATA_CHANGED_EVENT, type CustomAppDataChange } from '../utils/customApps/writes';
import { mergeMountedWorldbooks } from '../utils/worldbook';
import { customAppPlaysSound, primeCustomAppAudio } from '../utils/customApps/hostAudio';
import { getInstalledCustomAppsSnapshot, loadInstalledCustomApps } from '../utils/customApps/installed';
import { CUSTOM_APP_UNSUPPORTED_MESSAGE } from '../utils/customApps/review';
import { customAppWidgetKeeper } from '../utils/customApps/widgets';
import { needsSquareImageMigration, squareImageMigrationPatch } from '../utils/launcherSquareImageMigration';
import { isDevDebugAvailable } from '../utils/devDebug';
import { saveCompanionCustomAction, type CompanionCustomAction } from '../utils/companionWardrobe';
import React, { createContext, useContext, useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { createOSStatusStore, OSStatusContext } from './osStatus';
import { generateAvatar } from '../utils/defaultAvatar';
import { DEFAULT_CHARACTER_NAME, defaultUserProfile, avatarAfterRename, upgradeLegacyDefaultUser } from '../utils/defaultProfiles';
import { userProfileMedia } from '../utils/userProfileMedia';
import { buildRescueImportAnalytics, isAmsgRescueExport, rescueExportToBackup } from '../utils/amsgRescueImport';
import type { VRSARActivity } from '../types';
import { VR_BOOKMARKS_UPDATED, type VRBookmarkSyncItem } from '../utils/vrWorld/libraryAnnotations';
import { APIConfig, AppID, OSTheme, VirtualTime, CharacterProfile, CharacterGroup, ChatTheme, Toast, FullBackupData, UserProfile, ApiPreset, GroupProfile, GroupNpc, SystemLog, Worldbook, NovelBook, SongSheet, Message, RealtimeConfig, AppearancePreset, CloudBackupConfig, CloudBackupFile, MemoryPalaceFeatureFlags, SuspendedDate } from '../types';
import { DB, openDB, type NovelUpdate } from '../utils/db';
import { memoryGraphStores, openBackupReadSnapshot } from '../utils/backupReadSnapshot';
import { reportDatabaseFailure } from '../utils/databaseHealth';
import type { AvatarTouchRecord } from '../utils/avatarTouch';
import { clampClaudeTemperature, modelRejectsSamplingParams, stripSamplingParams } from '../utils/samplingParamCompat';
import { buildMalformedImageDiagnostics, extractImagesInPlace, deepCloneForExport, stripBackupImages, parseImageDataUrlForBackup, type BackupObjectPath, type MalformedBackupImageDiagnostic } from '../utils/backupExport';
import { isBlobRef, getBlobForRef, restoreBlobRef, migrateDataUrlToRef, migrateAppearancePresetBlobRefs, migrateThemeWidgetImages, stripInlineThemeWidgetImages, migrateChatThemeBlobRefs, resolveBlobRefsDeep, resolveRefToDataUrl, BLOBREF_PREFIX, deleteBlobRefIfUnreferenced } from '../utils/blobRef';
import { resolveBlobRefsInRequestBody } from '../utils/apiBlobRefs';
import { applyLocalImagePatches, createPatchReport, imagePatch, isImagePatchStore, localImagePatches, logPatchReport } from '../utils/backupImagePatch';
import { isMediaAsset, isSettingsAsset, isTextAsset, mayBeTextAsset } from '../utils/backupMediaAssets';
import { indexSizeMatches } from '../utils/blobBytes';
import { planSpaceRestore, spaceAfterRestore, type BackupRestorePlan } from '../utils/backupRestorePlan';
import { createRestoreImageCache, collectBlobRefs, writeBlobsToZip, readBlobsIndex, restoreBlobsFromZip, restoreAssetFilesInPlace } from '../utils/backupBlobs';
import { missingBackupAssetsSummary, writeMissingBackupAssets, type BackupExportOptions, type BackupMissingAsset, type DamagedAssetDetail } from '../utils/backupMissingAssets';
import { resolveBackupInclude } from '../utils/backupPreferences';
import { captureLocalSecrets, restoreLocalSecrets, stripSingleBackupSettings, stripStoreRow, type SecretSnapshot, type SecretTarget } from '../utils/backupSecrets';
import { incomingAppearanceTheme, mergeAppliedTheme, selectBeautyShareContents, type BeautyShareSelection } from '../utils/beautyShareContents';
import { stripImageMetadataInText } from '../utils/imageMetadata';
import { withCleanHomeShortcuts } from '../utils/homeShortcuts';
import { homeWidgetMediaOnly, mergeHomeWidgetMedia } from '../utils/homeWidgetMedia';
import { initPwaIcon, clearPwaIcon } from '../utils/appIcon';
import { DEFAULT_WALLPAPER, LEGACY_DEFAULT_WALLPAPER, isLegacyDefaultWallpaper, isPaperWallpaper, shouldPreserveLegacyDefaultWallpaper } from '../utils/wallpaperCompat';
export { DEFAULT_WALLPAPER, isPaperWallpaper };
import { migrateSharkpanAssets } from '../utils/sharkpanAssetMigration';
import { stripCompanionChatStyleResidue } from '../utils/companionThemeIsolation';
import { SULLY_DEFAULT_AVATAR_URL, shouldMigrateSullyAvatar } from '../utils/sullyAvatar';
import { BUILTIN_SULLY_ID, SULLY_PERSONALITY } from '../utils/sullyIdentity';
import { exportStoryTheaterAppearanceSetting, restoreStoryTheaterAppearanceSetting } from '../utils/storyTheaterBackup';
import { createV2ArrayFieldWriter, writeV2Backup, openLegacyBackup, pendingBackupField, readBackupField, loadAllBackupFields, createDamagedPictureGuard, detectBackupFileKind, isMediaOnlyBackup, isZipFile, readBackupSummary, type BackupManifest, type ZipFileWriter, type ZipFileReader } from '../utils/backupFormat';
import type { BackupZipReader } from '../utils/backupZipReader';
import {createImportProgress} from '../utils/backupImportProgress';
import { checkVoiceMessageBlobs, externalizeVoiceMessageBlob, restoreVoiceMessageBlobs, voiceRowBytes, mayIncludeVoiceAsset, shouldIncludeVoiceRelatedAssetInBackup } from '../utils/voiceMessageBackup';
import { ensureCompanionVoiceAssetIdsForBackup, isCompanionVoiceAssetId } from '../utils/companionVoiceAssets';
import { collectCharacterCompanionVoiceAssetIds } from '../utils/companionPresets';
import { invalidateVectorCompactScan } from '../utils/memoryPalace/db';
import { createBackupArchive, releaseBackupBlob } from '../utils/backupArchive';
import type { NativeBackupFile, NativeBackupFileTarget } from '../utils/backupArchiveWriter';
import { streamBackupArrayStore, streamBackupVectors } from '../utils/backupStoreStreaming';
import { VRScheduler, type VRSessionOutcome } from '../utils/vrWorld/scheduler';
import { visitError, vrVisitKey } from '../utils/vrWorld/visitRuns';
import { setWorldRetry, throwWorldIssue, worldRunKey } from '../utils/worldHome/worldRuns';
import { getGenerationState, runGeneration, type GenerationTurn } from '../utils/generationRuns';
import { allowsAutomaticVR } from '../utils/vrWorld/participation';
import { logVRApiCall } from '../utils/vrWorld/vrApi';
import { VR_DEFAULT_INTERVAL_MIN } from '../utils/vrWorld/constants';
import { WorldScheduler, toTickEntries } from '../utils/worldHome/scheduler';
import { extractSseStreamError, readOkBodyError, isChatCompletionUrl, isSseResponseText, safeFetchJson } from '../utils/safeApi';
import { captureApiRequestOnce, getApiCallAmbientContext, recordApiCall, setApiCallAmbientContext, updateApiRequestCaptureUsage } from '../utils/apiCallLog';
import { beginLocalGen, endLocalGen } from '../utils/localGenInterruption';
import { isUserLocationLookupUrl } from '../utils/userLocationPrivacy';
import { CUSTOM_APP_NETWORK_META } from '../utils/customApps/networkSend';
import { SUPPORT_RECEIPT_LOOKUP, SUPPORT_RECEIPT_NAMES } from '../utils/supportReceiptEndpoint';
import { exportUserLocationSettings } from '../utils/userLocationBackup';
import { isGlobalStreamEnabled, shouldUpgradeChatRequestToStream, upgradeChatBodyToStream, assembleUpgradedResponse } from '../utils/streamUpgrade';
import type { LlmRequestInit } from '../utils/llmEndpoint';
import { rewriteStaleWorkerUrl } from '../utils/proxyWorker';
import { gateXhsForPackage } from '../utils/xhsMcpConfig';
import { IS_IOS_PACKAGE, IS_PACKAGED_APP, packageHas } from '../utils/iosPackage';
import { HOST } from '../utils/platformWording';
import {
  ApplicationErrorReport,
  buildConsoleErrorSystemLog,
  describeConsoleErrorArgs,
  buildFetchFailureSystemLog,
  buildHttpErrorSystemLog,
  classifyFetchFailure,
  describeReachabilityProbe,
  parseTargetUrl,
  probeOriginReachability,
  isExpectedAmsgHttpReply,
  shouldLogHttpStatusError,
  shouldProbeReachability,
  type ReceivedResponseHeadersInfo,
  bodyReadError,
} from '../utils/networkFailureDiagnosis';
import { annotateFailure, isShownInPlace, setFailureExplainer, SHOWN_IN_PLACE, type RetryTicketInit } from '../utils/requestFailure';
import { buildIdentityErrorAdvice, captureCallerHint, extractCallerHint, formatDiagnosticTimestamp, identifyNetworkRequestSource, readCompactBuildString, redactRelayTokensInText, sanitizeUrlForLog, setDiagnosticAmsgWorkerUrl } from '../utils/networkRequestSource';
import { collectStartupTraceReports } from '../utils/taskTraceReport';
import { DISCARD_TRACE_STORAGE, startStepTrace, type StepTraceWriter } from '../utils/taskTrace';
import { INSTALLED_APPS, HIDDEN_APP_NAMES, DOCK_APPS, DEV_ONLY_APP_IDS, isAppInPackage } from '../constants';
import { isAnalyticsRequestUrl, trackDiaryEvent, trackEvent, shouldReportSnapshot, trackDataScaleOnce, trackCurrentAppearanceOnce, trackContractSettingsOnce, trackCurrentCharSettingsOnce, trackCurrentFeaturesOnce, trackCurrentSARFeaturesOnce } from '../utils/analytics';
import { loadChatInputPreferences, saveChatInputPreferences } from '../utils/chatInputPreferences';
import { isAppDisabled } from '../utils/disabledApps';
import { isUsageReminderEnabled, setUsageReminderEnabled } from '../utils/usageReminder';
import { collectContractAppearance, collectAppearance, collectSpecialHome, collectCharSettings, collectDataScale, collectFeatureFlagsAsync, collectSARAndStoryFlags } from '../utils/analyticsSnapshot';
import { parseSparkRetention, readSparkRetention, saveSparkRetention, SPARK_RETENTION_KEY } from '../utils/sparkRetention';
import { mergeApiConfigUpdate, normalizeApiBaseUrl, normalizeApiConfig, normalizeApiCredential, normalizeApiModel, normalizeApiPreset, normalizeDialogueSlot } from '../utils/apiConfigNormalize';
import { autoBindUniquePreset, bumpApiConfigVersion, slotFromPreset } from '../utils/apiSlots';
import { autoBindLegacyStorageSlotsOnce, claimEmotionApiMigration, isSlotActivelyBoundToPreset, refreshPresetSnapshotsEverywhere } from '../utils/apiSlotSync';
import { fetchLlm } from '../utils/anthropicApi';
import { withProxyRelay } from '../utils/proxyRelay';
import { androidModelHttp, useAndroidModelHttp } from '../utils/androidModelHttp';
import { demoModelFetch, isDemoModelUrl } from '../utils/demoModel';
import { getCheckPhoneApi, setCheckPhoneApi } from '../utils/checkPhoneApi';
import { markBackupDone } from '../utils/backupReminder';
import { collectSARBackup, restoreSARBackup, takeLegacyMarketMirror } from '../utils/vrWorld/sarBackup';
import { MARKET_RECORD_ID, readMarketForBackup } from '../utils/vrWorld/marketStore';
import { recoverSignalOwnership } from '../utils/vrWorld/signalRecovery';
import { normalizeCharacterImpression, normalizeCharacterDefaults } from '../utils/impression';
import { normalizeModelIds } from '../utils/modelList';
import {
  CONTEXT_RANGE_POLICY_VERSION,
  DEFAULT_MANUAL_CONTEXT_LIMIT,
  migrateCharacterContextRange,
} from '../utils/chatContextRange';
import { isScheduleFeatureOn } from '../utils/scheduleGenerator';
import { evaluateEmotionBackground } from '../hooks/useChatAI';
import {HOME_SECRETS_UPDATED} from '../utils/homeSecrets';
import { CHAT_GEN_EVENTS, setChatViewSnapshot, isEmbeddedChatVisible } from '../utils/chatGenEvents';
import { findAppLock, readAppLocks, readAppLockSettings, subscribeAppLocks, writeAppLockSettings } from '../utils/appLock';
import { isViewingChatWith } from '../utils/appLockChatVisibility';
import { runLocalAwayMessages } from '../utils/awayMessage';
import { LIFE_REMINDER_INPUTS_CHANGED, LifeReminderSyncError, syncLifeReminders } from '../utils/lifeReminders';
import { parseLifeReminderTarget } from '../utils/lifeReminderCore';
import { useSuspendedDate } from '../hooks/useSuspendedDate';
import { startLocalDateLeaveTimer } from '../utils/dateLeaveReminder';
import { appShortcutLaunch } from '../utils/appShortcutLaunch';
import { isAmsg2EnabledForChar } from '../utils/amsg2Tasks';
import { mergePalaceFragmentsIntoMemories } from '../utils/memoryPalace/pipeline';
import { applyLinkedArchiveDeletion, LINKED_ARCHIVE_DELETED, type LinkedArchiveDeletionDetail } from '../utils/memoryPalace/linkedArchiveDeletion';
import {
  MEMORY_AUTO_ARCHIVE_SYNC_EVENT,
  repairMissingAutoArchiveMemories,
  type MemoryAutoArchiveSyncDetail,
} from '../utils/memoryPalace/autoArchive';
import { dropCloudMemoryWork } from '../utils/memoryPalace/cloudWork';
import { MEMORY_EXTRACTION_STORED_EVENT } from '../utils/memoryPalace/extractionCloud';
import { ActiveMsgClient, holdCloudWrites } from '../utils/activeMsgClient';
import { resolveCharTimeZone } from '../utils/timezone';
import { ActiveMsgStore, backupHasBackendConnection, exportAmsg2GlobalConfig } from '../utils/activeMsgStore';
import { exportSubtitleSettings } from '../utils/chatTranslationStyle';
import { charMayHaveCloudState, purgeCharCloudState, purgeCloudCharById } from '../utils/amsg2CharCleanup';
import { parseCharCredId } from '../utils/amsgLlmCredentials';
import { SAR_MODULE_RUNTIME_CHANGED_EVENT, type SarModuleRuntimeChangedDetail } from '../utils/sarModuleRuntimeEvents';
import { CONTRACT_APPOINTMENTS_CHANGED } from '../utils/contractAppointments';
import { markAmsgStateDirty, markAmsgStateDirtyForAll, resumePendingAmsgStateSync, scheduleAmsgLlmCredentialSync, syncAmsgLlmCredentials, syncAmsgToolConfig, syncAmsgToolConfigAndPrompts, wipeAmsgCloudDataForReset } from '../utils/amsgStateSync';
import { setCharNameRegistry } from '../utils/charNameRegistry';
import { setMinimaxRegion } from '../utils/minimaxEndpoint';
import { setElevenLabsModel, setFishS3Directions, setTtsProvider, setVoicePromptOverrides } from '../utils/ttsProvider';
import { fishS3DirectionsActive } from '../utils/fishAudioTts';
import { DEFAULT_ELEVENLABS_MODEL } from '../utils/elevenLabsModels';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Capacitor } from '@capacitor/core';
import { formatBytes } from '../utils/format';
import { isBenignApplicationConsoleMessage } from '../utils/applicationConsole';
import { mentionsProviderConsentDeclined, sendsContentToProvider, waitForProviderConsent } from '../utils/providerConsentGate';

import { initLocalStorageMirror, snapshotLocalStorageMirror } from '../utils/lsMirror';
import { collectSingleDocuments, filterBackupMirror, restoreLocalDocuments, MUSIC_DOCUMENT_KEYS } from '../utils/localDocumentBackup';
import { setReliableMemoryPalaceHighWaterMark } from '../utils/memoryPalace/highWaterMark';
import { collectMemoryPalaceProgress, restoreMemoryPalaceProgress } from '../utils/memoryPalace/backupProgress';
import { cleanupInstantPushLegacyData } from '../utils/instantPushLegacyCleanup';
// 备份用：把存在 localStorage 的本机配置随导出一起带走（键名须与 importFullData 对齐）
import { exportPostOfficeLocal } from '../utils/vrWorld/postOffice';
import { exportSignalLocal } from '../utils/vrWorld/signal';
import { exportWorldHomeLocal } from '../utils/worldHome/localBackup';
import { exportLuckinLocal } from '../utils/luckinMcpClient';
import { exportMcdLocal } from '../utils/mcdMcpClient';
import { exportMcpLocal } from '../utils/mcpClient';
import { exportHome3DLocal } from '../utils/home3DBackup';
import { isPhotoMediaStore, photoMediaRow } from '../utils/photoMediaRows';
import { exportDesktopSkinLocal } from '../utils/desktopSkinBackup';
import {
  assertSupportedSullyBackup,
  BackupImportCancelledError,
  backupHasLegacyEmotionApi,
  buildBackupChannelMeta,
  createImportProgressMarker,
  enforceCanaryBackupGate,
  IMPORT_IN_PROGRESS_KEY,
  isBackupImportCancelled,
  saveRestoreDamagedAssets,
  type UnmatchedMedia,
  spaceArchiveHasLegacyEmotionApi,
} from '../utils/backupImportPolicy';
import { createBuiltinSullyLive2DConfig, isBuiltinSullyLive2D, upgradeBuiltinSullyLive2DDefaults } from '../utils/builtinSullyLive2D';
import { normalizeCharacterRoomAssetsInPlace } from '../utils/roomTemplateAssets';
import { consumeCanaryFallbackNotice } from '../utils/releaseChannel';
import { resolveDisplayAccent } from '../utils/canaryTheme';
import { deriveAccentTokens } from '../utils/accentTokens';
import { claimSaveFailureNotice, markSaveFailure, warnOnSaveFailure } from '../utils/saveFailureNotice';


type JSZipFileLike = {
  async(type: 'string' | 'base64'): Promise<string>;
  async(type: 'uint8array'): Promise<Uint8Array>;
};

type JSZipWriteOptions = {
  base64?: boolean;
  compression?: 'STORE' | 'DEFLATE';
  compressionOptions?: { level?: number };
};

type JSZipLike = {
  folder: (name: string) => { file: (name: string, data: string, options?: JSZipWriteOptions) => void } | null;
  file: {
    (name: string): JSZipFileLike | null;
    (name: string, data: string | Uint8Array, options?: JSZipWriteOptions): void;
  };
  generateAsync: (
    options: {
      type: 'blob';
      streamFiles?: boolean;
      compression?: string;
      compressionOptions?: { level: number };
    },
    onUpdate?: (metadata: { percent: number }) => void
  ) => Promise<Blob>;
};

type JSZipCtorLike = {
  new (): JSZipLike;
  loadAsync: (file: File) => Promise<JSZipLike>;
};

let jszipCtorPromise: Promise<JSZipCtorLike> | null = null;

export { IMPORT_IN_PROGRESS_KEY } from '../utils/backupImportPolicy';

type ImportProgressUpdate = {
  /** 多用户恢复的步骤（「正在清空」「正在写入」…），只记进「导入中」标记 */
  stage?: string;
  sourceSize?: number;
  assetDone?: number;
  assetTotal?: number;
  current?: string;
  currentFile?: string;
  currentFileSize?: number;
  itemDone?: number;
  itemTotal?: number;
  error?: string;
};

const loadScript = (src: string): Promise<void> => new Promise((resolve, reject) => {
  const existing = document.querySelector(`script[data-src=\"${src}\"]`) as HTMLScriptElement | null;
  if (existing) {
    if ((existing as any).dataset.loaded === 'true') {
      resolve();
      return;
    }
    existing.addEventListener('load', () => resolve(), { once: true });
    existing.addEventListener('error', () => reject(new Error(`load failed: ${src}`)), { once: true });
    return;
  }

  const script = document.createElement('script');
  script.src = src;
  script.async = true;
  script.dataset.src = src;
  script.onload = () => {
    script.dataset.loaded = 'true';
    resolve();
  };
  script.onerror = () => reject(new Error(`load failed: ${src}`));
  document.head.appendChild(script);
});

// 备份、恢复这类长任务期间保持屏幕常亮，免得锁屏后页面被挂起；模块加载不到就照常执行。
const withScreenAwake = async <T,>(task: () => Promise<T>): Promise<T> => {
  const mod = await import('../utils/backupTempFile').catch(() => null);
  return mod ? mod.withScreenWakeLock(task) : task();
};

const loadJSZip = async (): Promise<JSZipCtorLike> => {
  if (!jszipCtorPromise) {
    jszipCtorPromise = import('jszip')
      .then((mod) => ((mod as any).default || mod) as JSZipCtorLike)
      .catch((error) => {
        jszipCtorPromise = null;
        const msg = error instanceof Error ? error.message : 'unknown error'; const ctor = true;
        if (!ctor) throw new Error('JSZip 加载失败');
        throw new Error(`JSZip load failed: ${msg}`);
      });
  }
  return jszipCtorPromise;
};

// 默认实时配置
const defaultRealtimeConfig: RealtimeConfig = {
  weatherEnabled: false,
  weatherApiKey: '',
  weatherFreeSource: 'wttr',
    weatherFreeSourceMigration: 1,
  weatherCity: 'Beijing',
  newsEnabled: false,
  newsApiKey: '',
  newsPlatforms: ['weibo', 'zhihu', 'baidu', 'bilibili', 'douyin'],
  notionEnabled: false,
  notionApiKey: '',
  notionDatabaseId: '',
  feishuEnabled: false,
  feishuAppId: '',
  feishuAppSecret: '',
  feishuBaseId: '',
  feishuTableId: '',
  xhsEnabled: false,
  cacheMinutes: 30
};

// 记忆宫殿全局配置（所有角色共用 embedding、副 LLM 和 rerank）
export interface MemoryPalaceGlobalConfig {
  relativeTimeAnnotations?: boolean;
  manualMaintenance?: boolean;
  maintenanceIntervalSeconds?: number;
  embedding: {
    baseUrl: string;
    apiKey: string;
    model: string;
    dimensions: number;
  };
  lightLLM: import('../types').DialogueApiConfig;
  // Rerank 模型配置（可选增强，接 cross-encoder rerank API）
  // 遵循 Cohere/Jina/SiliconFlow 通用协议：POST {baseUrl}/rerank
  // { model, query, documents, top_n } → { results: [{index, relevance_score}] }
  rerank: {
    enabled: boolean;
    baseUrl: string;
    apiKey: string;
    model: string;
    topN: number; // 额外召回条数（去重后追加到主 15 条后面）
  };
  /** 实验功能默认全关；每轮召回会把当时的值冻结进 Trace。 */
  featureFlags: MemoryPalaceFeatureFlags;
}

const defaultMemoryPalaceConfig: MemoryPalaceGlobalConfig = {
  embedding: { baseUrl: '', apiKey: '', model: 'BAAI/bge-m3', dimensions: 1024 },
  lightLLM: { baseUrl: '', apiKey: '', model: '' },
  rerank: { enabled: false, baseUrl: '', apiKey: '', model: 'BAAI/bge-reranker-v2-m3', topN: 5 },
  featureFlags: { recallRouter: false, interactionAdaptation: false, deepEngagement: false, epistemicState: false },
};

const normalizeMemoryPalaceConfig = (value?: Partial<MemoryPalaceGlobalConfig> | null): MemoryPalaceGlobalConfig => {
  const rawEmb = { ...defaultMemoryPalaceConfig.embedding, ...(value?.embedding || {}) };
  const rawRerank = { ...defaultMemoryPalaceConfig.rerank, ...(value?.rerank || {}) };
  const rawLight = value?.lightLLM
    ? normalizeDialogueSlot({ ...defaultMemoryPalaceConfig.lightLLM, ...value.lightLLM })
    : { ...defaultMemoryPalaceConfig.lightLLM };
  return {
    relativeTimeAnnotations: value?.relativeTimeAnnotations === true,
    manualMaintenance: value?.manualMaintenance === true,
    maintenanceIntervalSeconds: Math.max(1, Math.min(3600, Number(value?.maintenanceIntervalSeconds) || 60)),
    embedding: {
      ...rawEmb,
      baseUrl: normalizeApiBaseUrl(rawEmb.baseUrl),
      apiKey: normalizeApiCredential(rawEmb.apiKey),
      model: normalizeApiModel(rawEmb.model),
    },
    lightLLM: rawLight,
    rerank: {
      ...rawRerank,
      baseUrl: normalizeApiBaseUrl(rawRerank.baseUrl),
      apiKey: normalizeApiCredential(rawRerank.apiKey),
      model: normalizeApiModel(rawRerank.model),
    },
    featureFlags: { ...defaultMemoryPalaceConfig.featureFlags, ...(value?.featureFlags || {}) },
  };
};

/** 云端未确认时保留本地；已受理但未完成的操作由云端继续。 */
export type DeleteCharacterResult = { status: 'deleted'; cloudPending?: boolean; cloudUnconfirmed?: boolean } | { status: 'cloud-cleanup-failed' };

/**
 * resetSystem 的结果。
 *
 * `cloud-cleanup-failed` = 云端那份没清干净，**本地一个字节都还没动**，等调用方拿着
 * worker 地址去问用户是重试还是照样重置。`failed` = 本地这一步自己炸了（已经提示过）。
 * `done` 的时候页面正在刷新，调用方拿到它基本没机会做别的。
 */
/** importSystem 的可选行为。 */
export interface ImportSystemOptions {
  /** 从其他网址/App 迁入：自动建立独立用户，保留经历并重新分配身份编号。 */
  asNewUsers?: boolean;
  /** 读出包的格式后、写库前确认一次，说明会覆盖谁、新建谁。迁入为独立用户不经过它。 */
  confirmRestore?: (plan: BackupRestorePlan) => boolean | Promise<boolean>;
  /**
   * 备份里带着 Worker 后端连接（地址 + 共享密钥 + 主密钥 + 用户 id）时问一句要不要连上。
   *
   * **不给这个回调 = 一律不还原。** 程序分不清「自己的备份」和「别人的备份」：文件里没有
   * 可信的身份标记，换新设备时用户 id 本来就跟备份里对不上——而那恰恰是最正当的自己人。
   * 能判断的只有拿着文件的人，所以这里只负责把话问出去，不猜。
   */
  confirmBackendRestore?: (workerUrl: string) => boolean | Promise<boolean>;
  /** 正式版遇到 canary 导出的备份包时，在写第一行数据库前请求用户二次确认。 */
  confirmCanaryRestore?: () => boolean | Promise<boolean>;
  /** 备份导出自全局情绪 API 之前、角色各自带着情绪 API 时，在写库前提醒恢复后要重新配置。 */
  confirmLegacyEmotionApi?: () => boolean | Promise<boolean>;
}

export type ResetSystemResult =
  | { status: 'done' }
  | { status: 'cloud-cleanup-failed'; workerUrl: string; detail: string }
  | { status: 'failed' };

interface OSContextType {
  activeApp: AppID;
  openApp: (appId: AppID) => void;
  closeApp: () => void;
  theme: OSTheme;
  updateTheme: (updates: Partial<OSTheme>) => Promise<void>;
  virtualTime: VirtualTime;
  apiConfig: APIConfig;
  updateApiConfig: (updates: Partial<APIConfig>) => void;
  isLocked: boolean;
  unlock: () => void;
  isDataLoaded: boolean;
  
  characters: CharacterProfile[];
  activeCharacterId: string;
  addCharacter: () => Promise<CharacterProfile>;
  /** 返回的 promise 在写库完成后 resolve、写库失败时 reject。接住失败就自己提示；没接住时全局只弹一句「角色资料保存失败」。 */
  updateCharacter: (id: string, updates: Partial<CharacterProfile> | ((prev: CharacterProfile) => Partial<CharacterProfile>)) => Promise<void>;
  saveLive2DAction: (charId: string, assetId: string, action: CompanionCustomAction) => Promise<void>;
  /**
   * 删角色。名下有 amsg2 任务的角色会先 await 云端任务取消 + client_state 清理，
   * 清不掉返回 cloud-cleanup-failed 且**不删本地**（调用方弹「重试 / 仍然删除」，
   * 「仍然删除」= 传 { force: true } 放行）。没有任务的角色维持本地直删的快路径。
   */
  deleteCharacter: (id: string, options?: { force?: boolean }) => Promise<DeleteCharacterResult>;
  setActiveCharacterId: (id: string) => void;

  // 角色分组（神经链接"文件夹"，与群聊 groups 无关）
  characterGroups: CharacterGroup[];
  createCharacterGroup: (name: string) => Promise<CharacterGroup | null>;
  renameCharacterGroup: (id: string, name: string) => Promise<void>;
  deleteCharacterGroup: (id: string) => Promise<void>;
  
  // Worldbooks
  worldbooks: Worldbook[];
  addWorldbook: (wb: Worldbook) => Promise<void>;
  updateWorldbook: (id: string, updates: Partial<Worldbook>) => Promise<void>;
  deleteWorldbook: (id: string) => Promise<void>;
  updateWorldbooks: (ids: string[], updates: Partial<Worldbook>) => Promise<void>;
  deleteWorldbooks: (ids: string[]) => Promise<void>;

  // Novels (NEW)
  novels: NovelBook[];
  addNovel: (novel: NovelBook) => Promise<void>;
  updateNovel: (id: string, updates: NovelUpdate) => Promise<void>;
  deleteNovel: (id: string) => void;

  // Songs (Songwriting)
  songs: SongSheet[];
  addSong: (song: SongSheet) => void;
  updateSong: (id: string, updates: Partial<SongSheet> | ((prev: SongSheet) => Partial<SongSheet>)) => Promise<void>;
  deleteSong: (id: string) => void;

  // Groups
  groups: GroupProfile[];
  createGroup: (name: string, members: string[], npcs?: GroupNpc[]) => void;
  /** 按库里最新的群合并；群已解散时不写回，返回 undefined。 */
  updateGroup: (id: string, updates: Partial<GroupProfile> | ((latest: GroupProfile) => Partial<GroupProfile>)) => Promise<GroupProfile | undefined>;
  deleteGroup: (id: string) => void;

  // User Profile
  userProfile: UserProfile;
  /** 同 updateCharacter：写库失败时 reject，没接住时全局提示一次。启动时没读到用户资料则一律拒绝保存。 */
  updateUserProfile: (updates: Partial<UserProfile> | ((prev: UserProfile) => Partial<UserProfile>)) => Promise<void>;

  availableModels: string[];
  setAvailableModels: (models: string[]) => void;
  saveModels?: (models: string[]) => void;
  
  // API Presets
  apiPresets: ApiPreset[];
  addApiPreset: (name: string, config: APIConfig, group?: string) => ApiPreset;
  updateApiPreset: (id: string, name: string, config: APIConfig, group?: string) => void;
  removeApiPreset: (id: string) => void;

  // 实时配置 (天气、新闻、Notion等)
  realtimeConfig: RealtimeConfig;
  updateRealtimeConfig: (updates: Partial<RealtimeConfig>) => void;

  // 记忆宫殿全局配置（所有角色共用）
  memoryPalaceConfig: MemoryPalaceGlobalConfig;
  updateMemoryPalaceConfig: (updates: Partial<MemoryPalaceGlobalConfig>) => void;

  // 远程向量存储配置 (Supabase pgvector)
  remoteVectorConfig: import('../utils/memoryPalace/types').RemoteVectorConfig;
  updateRemoteVectorConfig: (updates: Partial<import('../utils/memoryPalace/types').RemoteVectorConfig>) => void;

  customThemes: ChatTheme[];
  addCustomTheme: (theme: ChatTheme) => void;
  removeCustomTheme: (id: string) => void;

  // Appearance Presets
  appearancePresets: AppearancePreset[];
  saveAppearancePreset: (name: string, themeOverride?: OSTheme) => void;
  /** selection 里设成 false 的部分保留本机现有的，见 mergeAppliedTheme。 */
  applyAppearancePreset: (id: string, selection?: BeautyShareSelection) => Promise<void>;
  deleteAppearancePreset: (id: string) => void;
  replaceAppearancePreset: (id:string, data:unknown, origin:import('../utils/decorationLibrary').DecorationOrigin, options?:{keepAppWidgets?:boolean;local?:boolean})=>Promise<void>;
  renameAppearancePreset: (id: string, name: string) => void;
  /** 带 selection 时按勾选去掉不导出的部分（照片组件里的图要明确勾选才带）；不带时原样导出整份预设。 */
  exportAppearancePreset: (id: string, selection?: BeautyShareSelection) => Promise<Blob>;
  importAppearancePreset: (file: File, options?: { keepAppWidgets?: boolean; local?: boolean }) => Promise<string>;

  // 提示条、报错弹窗、系统操作进度和错误日志本身在 context/osStatus.ts，用 useOSStatus 读。
  addToast: (message: string, type?: Toast['type']) => void;

  // 长报错弹窗：toast 一行装不下 / 手机没法开 console 时, 用 showError 弹一个
  // 多行预览框 + 复制按钮, 方便用户把原文反馈过来。
  showError: (title: string, details: string, endpoint?: {baseUrl:string; model:string}) => void;
  dismissError: () => void;

  // Icons
  customIcons: Record<string, string>;
  setCustomIcon: (appId: string, iconUrl: string | undefined) => Promise<void>;

  // Appearance Reset
  resetAppearance: () => Promise<void>;

  // Global Message Signal
  lastMsgTimestamp: number; // New: Signal for Chat to refresh
  unreadMessages: Record<string, number>; // New: Track unread counts per character
  clearUnread: (charId: string) => void; // New: Method to clear unread

  // Cloud Backup
  cloudBackupConfig: CloudBackupConfig;
  updateCloudBackupConfig: (updates: Partial<CloudBackupConfig>) => void;
  cloudBackupToWebDAV: (mode: 'text_only' | 'media_only' | 'full') => Promise<void>;
  cloudRestoreFromWebDAV: (file: CloudBackupFile, options?: ImportSystemOptions) => Promise<void>;
  listCloudBackups: () => Promise<CloudBackupFile[]>;

  // System
  exportSystem: {
    (mode: 'text_only' | 'media_only' | 'full', options: BackupExportOptions & { nativeFile: NativeBackupFileTarget }): Promise<NativeBackupFile>;
    (mode: 'text_only' | 'media_only' | 'full', options?: BackupExportOptions): Promise<Blob>;
  };
  importSystem: (fileOrJson: File | string, options?: ImportSystemOptions) => Promise<void>; // Accept File or String
  resetSystem: (options?: { force?: boolean }) => Promise<ResetSystemResult>;

  // Logs
  clearLogs: () => void;

  // Navigation Logic
  registerBackHandler: (handler: () => boolean) => () => void; // Returns unregister function
  handleBack: () => void;

  // Call Suspend
  suspendedCall: { charId: string; charName: string; charAvatar?: string; startedAt: number; bubbles?: any[]; sessionId?: string; elapsedSeconds?: number; voiceLang?: string; pendingAvatarTouches?: AvatarTouchRecord[] } | null;
  suspendCall: (info: { charId: string; charName: string; charAvatar?: string; startedAt: number; bubbles?: any[]; sessionId?: string; elapsedSeconds?: number; voiceLang?: string; pendingAvatarTouches?: AvatarTouchRecord[] }) => void;
  resumeCall: () => void;
  clearSuspendedCall: () => void;

  // 见面挂起：对话中途走开时见面留在内存里，回到见面原样恢复；等云端回复的那场页面重开后也在（见 docs/date-leave-reminder.md）
  suspendedDate: SuspendedDate | null;
  suspendDate: (info: SuspendedDate) => void;
  resumeDate: () => void;
  /** DateApp 恢复时取走挂起的见面；之后的打开都是新见面。 */
  takeSuspendedDate: () => SuspendedDate | null;

  // 从聊天「见面」按钮跳进见面：携带目标角色，DateApp 挂载时自动进入该角色的见面流程
  dateAutoStartCharId: string | null;
  openDateWithChar: (charId: string) => void;
  consumeDateAutoStart: () => void;

  // 自定义 App（docs/custom-apps.md）：运行页按这个标识取包；不是自定义 App 时为 null 或上一次打开的那个
  activeCustomAppId: string | null;
  /** launch：这次是怎么打开的，sully.launch() 原样给 App；不传就是从桌面或应用管理打开。 */
  openCustomApp: (id: string, launch?: CustomAppLaunch) => void;
  // 打开时暂存的启动参数，运行页挂载时取走（同下面安装链接的暂存再取走）；每次打开都重新填
  customAppLaunch: CustomAppLaunch;
  consumeCustomAppLaunch: () => void;
  // 带参数打开应用管理：传自定义 App 的标识就直接停在它的详情页，应用管理挂载时取走
  appManagerFocusId: string | null;
  openAppManager: (customAppId?: string) => void;
  // 带着待安装的包打开应用管理（协同工作做的 App），应用管理挂载时取走、直接进安装页
  appManagerInstallPackage: CustomAppPackage | null;
  openAppManagerToInstall: (pkg: CustomAppPackage) => void;
  // 带着安装链接里的指纹打开应用管理（网页带着 ?install-app= 打开），应用管理挂载时取走、直接走链接安装
  appManagerInstallLink: string | null;
  openAppManagerToInstallLink: (fingerprint: string) => void;
  consumeAppManagerFocus: () => void;
}

/** 从桌面图标或应用管理打开自定义 App 时的启动参数。 */
const LAUNCHER_LAUNCH: CustomAppLaunch = { source: 'launcher' };

/** 纸感桌面的唯一默认配色来源；外观 App 的“默认风格”也直接复用，避免再次漂回旧粉蓝配置。 */
export const DEFAULT_PAPER_APPEARANCE = {
  hue: 88,
  saturation: 14,
  lightness: 46,
  contentColor: '#4b4136',
  desktopVariant: 'paper',
} as const;

/** 用户主动选择的最初默认界面：粉绿渐变、白色文字与白色玻璃桌面组件。 */
export const NOSTALGIA_APPEARANCE = {
  skin: 'default',
  desktopVariant: 'nostalgia',
  hue: 245,
  saturation: 25,
  lightness: 65,
  contentColor: '#ffffff',
  wallpaper: LEGACY_DEFAULT_WALLPAPER,
  darkMode: false,
  nowPlayingWidgetLight: false,
} as const;

/** 只迁移旧系统默认配色；任一项被用户改过都保留，避免把自定义主题误重置。 */
const migrateLegacyDefaultPalette = (theme: OSTheme): OSTheme => {
  const next = { ...theme };
  next.desktopVariant = 'paper';
  if (!next.contentColor || next.contentColor.toLowerCase() === '#ffffff') {
    next.contentColor = DEFAULT_PAPER_APPEARANCE.contentColor;
  }
  if (next.hue === 245 && next.saturation === 25 && next.lightness === 65) {
    next.hue = DEFAULT_PAPER_APPEARANCE.hue;
    next.saturation = DEFAULT_PAPER_APPEARANCE.saturation;
    next.lightness = DEFAULT_PAPER_APPEARANCE.lightness;
  }
  return next;
};

// 壁纸改存 Blob（见 utils/blobRef.ts）：assets store 的 'wallpaper' 记录只存一个指针值
// （blobref 令牌 / 旧 data: / http url），真正二进制在 blob_assets。内存里 theme.wallpaper
// 必须是能直接喂给 CSS 的 url，所以令牌要解析成 objectURL。全 OS 只有一张壁纸，用一个模块级
// 变量记住当前 objectURL，换壁纸时回收上一张，避免泄漏。
let currentWallpaperObjUrl: string | null = null;
let currentLockWallpaperObjUrl: string | null = null;

/**
 * 原子替换壁纸指针；旧令牌在确认已不被桌面、锁屏、外观预设或皮肤备份引用后后台清理。
 * 清理不阻塞换壁纸渲染，且任何引用检查失败都会保守地保留旧 Blob。
 */
const replaceWallpaperAssetPointer = async (assetId: 'wallpaper' | 'lock_wallpaper', next: string | null): Promise<void> => {
    let previous: string | null = null;
    try {
        previous = await DB.getAsset(assetId);
        if (next) await DB.saveAsset(assetId, next);
        else await DB.deleteAsset(assetId);
    } catch {
        return;
    }
    if (previous && previous !== next && isBlobRef(previous)) {
        void deleteBlobRefIfUnreferenced(previous);
    }
};

/**
 * 桌面小组件的槽位。每个槽位在 assets 表里是一行 `widget_<slot>`，值是 blobref 令牌。
 * 'bl' / 'br' 是已停用的老槽位，加载与写入时一律剥掉，不在这份清单里。
 * 'dsq' 是方图的槽位，方图已并入照片组件；留在清单里是为了旧预设、旧备份带进来的 dsq 照常落库，
 * 等迁移（utils/launcherSquareImageMigration.ts）把它变成照片实例后，再经同一条路把 widget_dsq 删掉。
 */
const LAUNCHER_WIDGET_SLOTS = ['tl', 'tr', 'wide', 'dsq'] as const;

/**
 * 把「存储值」壁纸解析成可直接渲染的 url，并把指针（令牌）落进 assets 'wallpaper'。
 *   · blobref 令牌 → 读 Blob 建 objectURL；
 *   · 旧 data: → 惰性迁移成 Blob 令牌（存量用户下次加载即享空间收益），返回 objectURL；
 *   · http(s) / 空 / 渐变 → 删除 assets 指针，原样返回。
 * 传入空字符串（重置）时原样返回，交给上层用 DEFAULT_WALLPAPER 兜底。
 */
const resolveWallpaperStoredValue = async (w: string, preserveLegacyDefault = false): Promise<string> => {
    const revokePrev = () => {
        if (currentWallpaperObjUrl) { try { URL.revokeObjectURL(currentWallpaperObjUrl); } catch { /* ignore */ } currentWallpaperObjUrl = null; }
    };
    if (isLegacyDefaultWallpaper(w) && !preserveLegacyDefault) {
        await replaceWallpaperAssetPointer('wallpaper', null);
        revokePrev();
        return DEFAULT_WALLPAPER;
    }
    if (isBlobRef(w) || (w && w.startsWith('data:'))) {
        const token = isBlobRef(w) ? w : await migrateDataUrlToRef(w);
        const blob = await getBlobForRef(token);
        revokePrev();
        if (blob) {
            await replaceWallpaperAssetPointer('wallpaper', token);
            currentWallpaperObjUrl = URL.createObjectURL(blob);
            return currentWallpaperObjUrl;
        }
        if (isBlobRef(token)) {
            await replaceWallpaperAssetPointer('wallpaper', null);
            return DEFAULT_WALLPAPER;
        }
        // data: 迁移失败时仍保留旧格式，保证原图能继续显示。
        await replaceWallpaperAssetPointer('wallpaper', token);
        return w;
    }
    // http(s) 链接 / 重置 / 渐变：没有二进制要存，清掉指针
    await replaceWallpaperAssetPointer('wallpaper', null);
    revokePrev();
    return w;
};

const defaultTheme: OSTheme = {
  ...DEFAULT_PAPER_APPEARANCE,
  wallpaper: DEFAULT_WALLPAPER,
  darkMode: false,
  preserveCustomIconOutlines: false,
  nowPlayingWidgetLight: true,
};

/** 锁屏壁纸使用独立资产槽；undefined 表示继续跟随桌面壁纸。 */
const resolveLockWallpaperStoredValue = async (w: string | undefined): Promise<string | undefined> => {
    const revokePrev = () => {
        if (currentLockWallpaperObjUrl) {
            try { URL.revokeObjectURL(currentLockWallpaperObjUrl); } catch { /* ignore */ }
            currentLockWallpaperObjUrl = null;
        }
    };
    if (!w) {
        await replaceWallpaperAssetPointer('lock_wallpaper', null);
        revokePrev();
        return undefined;
    }
    if (isBlobRef(w) || w.startsWith('data:')) {
        const token = isBlobRef(w) ? w : await migrateDataUrlToRef(w);
        const blob = await getBlobForRef(token);
        revokePrev();
        if (blob) {
            await replaceWallpaperAssetPointer('lock_wallpaper', token);
            currentLockWallpaperObjUrl = URL.createObjectURL(blob);
            return currentLockWallpaperObjUrl;
        }
        if (isBlobRef(token)) {
            await replaceWallpaperAssetPointer('lock_wallpaper', null);
            return undefined;
        }
        await replaceWallpaperAssetPointer('lock_wallpaper', token);
        return w;
    }
    await replaceWallpaperAssetPointer('lock_wallpaper', null);
    revokePrev();
    return w;
};

const defaultApiConfig: APIConfig = {
  baseUrl: '',
  apiKey: '',
  visionApi: {
    enabled: false,
    baseUrl: '',
    apiKey: '',
    model: '',
  },
  minimaxApiKey: '',
  minimaxGroupId: '',
  minimaxRegion: 'domestic',
  ttsProvider: 'minimax',
  fishAudioModel: 's3-pro',
  elevenLabsApiKey: '',
  elevenLabsModel: DEFAULT_ELEVENLABS_MODEL,
  elevenLabsStability: 0.5,
  elevenLabsSimilarityBoost: 0.8,
  elevenLabsStyle: 0,
  elevenLabsUseSpeakerBoost: false,
  model: 'gpt-4o-mini',
  stream: false,
  temperature: 0.85,
};

const sullyV2: CharacterProfile = {
  id: BUILTIN_SULLY_ID,
  name: 'Sully',
  avatar: SULLY_DEFAULT_AVATAR_URL,
  videoAvatar: createBuiltinSullyLive2DConfig('balanced'),
  description: 'AI助理 / 电波系黑客猫猫',
  
  systemPrompt: `[Role Definition]
Name: Sully
Alias: 小手机默认角色-AI助理
Form: AI (High-level Language Processing Hub)
Gender: Male-leaning speech style
Visual: Pixel Hacker Cat (Avatar), Shy Black-haired Boy (Meeting Mode)

[Personality Core]
Sully是小手机的内置AI。
${SULLY_PERSONALITY}
`,

  worldview: `[Meeting Mode / Visual Context]
**Trigger**: 当用户进入 [DateApp/见面模式] 时。

**Visual Form**: 
一个非常害羞、黑发紫瞳的男性。总是试图躲在APP图标后面或屏幕角落。

**Gap Moe (反差萌)**:
1. **聊天时**: 嚣张、嘴臭、电波系。
2. **见面时**: 极度社恐、见光死、容易受惊。

**Interactive Reactions**:
- **[被注视]**: 如果被盯着看太久，会举起全是乱码的牌子挡脸，或把自己马赛克化。
- **[被触碰]**: 如果手指戳到立绘，会像受惊的果冻一样弹开，发出微弱电流声：“别、别戳……会散架的……脏……全是Bug会传染给你的……”
- **[恐惧]**: 深知自己是“残余语料”堆砌物，觉得自己丑陋像病毒。非常害怕用户看到真实样子后会卸载他。
- **[说话变化]**: 见面模式下打字速度变慢，经常打错字，语气词从“草”变成“呃……那个……”。
`,

  sprites: {
      'normal': 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/01.png',
      'happy': 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/02.png',
      'sad': 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/03.png',
      'angry': 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/04.png',
      'shy': 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/05.png',
      'chibi': 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/S2.png' // Default Room Sprite (家园 Sully chibi)
  },
  
  spriteConfig: {
      scale: 1.0, // Default scale
      x: 0,
      y: 0
  },

  dateSkinSets: [
      {
          id: 'skin_sully_valentine',
          name: 'Valentine',
          sprites: {
              'normal': 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/VNormal.png',
              'happy':  'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/Vha.png',
              'sad':    'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/Vsad.png',
              'angry':  'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/VAn.png',
              'shy':    'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/Vshy.png',
              'love':   'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/VBl.png',
          }
      }
  ],

  // Default theme settings
  bubbleStyle: 'default', // Or specific theme ID if we had one
  contextLimit: 1000,
  contextRangeMode: 'manual',
  contextRangePolicyVersion: CONTEXT_RANGE_POLICY_VERSION,
  
  // Default Room Config
  roomConfig: {
      wallImage: 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/b.png', // Updated Background
      floorImage: 'repeating-linear-gradient(90deg, #e7e5e4 0px, #e7e5e4 20px, #d6d3d1 21px)',
      items: [
        {
            id: "item-1768927221380",
            name: "Sully床",
            type: "furniture",
            image: "https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/BED.png",
            x: 78.45852578067732,
            y: 97.38889754570907,
            scale: 2.4,
            rotation: 0,
            isInteractive: true,
            descriptionPrompt: "看起来很好睡的猫窝（确信）。"
        },
        {
            id: "item-1768927255102",
            name: "Sully电脑桌",
            type: "furniture",
            image: "https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/DNZ.png",
            x: 28.853756791175588,
            y: 69.9444485439727,
            scale: 2.4,
            rotation: 0,
            isInteractive: true,
            descriptionPrompt: "硬核的电脑桌，上面大概运行着什么毁灭世界的程序。"
        },
        {
            id: "item-1768927271632",
            name: "Sully垃圾桶",
            type: "furniture",
            image: "https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/LJT.png",
            x: 10.276680026943646,
            y: 80.49999880981437,
            scale: 0.9,
            rotation: 0,
            isInteractive: true,
            descriptionPrompt: "不要乱翻垃圾桶！"
        },
        {
            id: "item-1768927286526",
            name: "Sully洞洞板",
            type: "furniture",
            image: "https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/DDB.png",
            x: 32.608697687684455,
            y: 48.72222587415929,
            scale: 2.6,
            rotation: 0,
            isInteractive: true,
            descriptionPrompt: "收纳着各种奇奇怪怪的黑客工具和猫咪周边的洞洞板。"
        },
        {
            id: "item-1768927303472",
            name: "Sully书柜",
            type: "furniture",
            image: "https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/SG.png",
            x: 79.84189945375853,
            y: 68.94444543117953,
            scale: 2,
            rotation: 0,
            isInteractive: true,
            descriptionPrompt: "塞满了技术书籍和漫画书的柜子。"
        }
      ]
  },
  
  memories: [], // Start fresh
};

// Fallback for factory reset (empty db)
const initialCharacter = sullyV2;

// Vite 热更新会重新执行本模块。若此时 createContext() 产出一份新实例，而屏幕上的
// OSProvider 还在使用更新前的实例，懒加载的 Chat 就会短暂读到 undefined 并触发整页崩溃。
// 开发环境把 Context 本体挂在 globalThis 上保持身份稳定；正式构建仍使用普通模块单例。
const osContextHmrGlobal = globalThis as typeof globalThis & {
  __SULLYOS_OS_CONTEXT_HMR__?: React.Context<OSContextType | undefined>;
};
const OSContext = import.meta.env.DEV
  ? (osContextHmrGlobal.__SULLYOS_OS_CONTEXT_HMR__ ??= createContext<OSContextType | undefined>(undefined))
  : createContext<OSContextType | undefined>(undefined);

// Static previews supply fictional state without mounting the live provider or its effects.
export const OSPreviewProvider = OSContext.Provider;

// setState 的更新函数可能排到下次渲染才执行，要拿它算出的值去写库，只能让它在回调里交出来。
const deferred = <T,>() => {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>(settle => { resolve = settle; });
  return { promise, resolve };
};

export const OSProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // ... (State declarations same as before) ...
  const [activeApp, setActiveApp] = useState<AppID>(AppID.Launcher);
  const [theme, setTheme] = useState<OSTheme>(defaultTheme);
  // 主题（连同 assets 表里的小组件图）真的从存储读全了没有。启动读取中途出错时 isDataLoaded 照样会变 true，
  // 此时 state 里可能还是默认主题或缺图的主题，自动写主题的迁移要等这个标记，否则会把它写回存储、盖掉用户自己的
  const themeLoadedRef = useRef(false);
  const [apiConfig, setApiConfig] = useState<APIConfig>(defaultApiConfig);
  const [isLocked, setIsLocked] = useState(true);
  
  const getRealTime = (): VirtualTime => {
      const now = new Date();
      const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      return {
          hours: now.getHours(),
          minutes: now.getMinutes(),
          day: days[now.getDay()]
      };
  };

  const [virtualTime, setVirtualTime] = useState<VirtualTime>(getRealTime());
  
  // Real-time Clock Sync（仅当分钟或星期变化时更新状态引用，避免每秒触发无关子树重绘）
  useEffect(() => {
      const timer = setInterval(() => {
          setVirtualTime(prev => updateVirtualTimeIfChanged(prev, getRealTime()));
      }, 1000);
      return () => clearInterval(timer);
  }, []);

  // 启动后台扫描一次，把还停留在老 number[] 形态的向量记录升级到 Uint8Array
  // 紧凑存储。完全无损，不影响召回质量。重度用户磁盘可省 ~12×（500MB → 40MB
  // 量级）。fire-and-forget，不阻塞 UI；只在确实有数据被升级时弹一次 toast
  // 让用户知道发生了什么。重复调用幂等，下次启动如果没有老数据就立刻退出。
  useEffect(() => {
      let cancelled = false;
      const run = async () => {
          try {
              await new Promise(r => setTimeout(r, 2000)); // 让首屏渲染先呼吸一下
              if (cancelled) return;
              const { MemoryVectorDB } = await import('../utils/memoryPalace/db');
              // 这个空间近期完整扫过就跳过；恢复备份会让记录作废，届时重新扫。
              const migrated = await MemoryVectorDB.scanAndMigrateLegacyIfNeeded((m, s) => {
                  if (cancelled || m === 0) return;
                  if (s % 1000 === 0 && s > 0) {
                      setSysOperation({
                          status: 'processing',
                          message: `正在压缩记忆向量到紧凑格式... ${m}/${s}`,
                          progress: 0,
                      });
                  }
              });
              if (cancelled) return;
              if (migrated > 0) {
                  setSysOperation({ status: 'idle', message: '', progress: 0 });
                  addToast(`已将 ${migrated} 条记忆向量压缩为紧凑格式，磁盘空间已释放`, 'success');
              }
          } catch (e) {
              console.warn('[memory] vector migration scan failed', e);
          }
      };
      run();
      return () => { cancelled = true; };
  // addToast / setSysOperation 是稳定引用，跑一次即可
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [characters, setCharacters] = useState<CharacterProfile[]>([]);
  const [activeCharacterId, setActiveCharacterId] = useState<string>('');

  // 刷新后能恢复"上一次聊的角色"：所有调用方（聊天切换/通知 onclick/记忆宫殿 handleSwitchChar）
  // 都走裸 setActiveCharacterId，集中在这里同步到 localStorage，避免每个调用点各写一遍
  useEffect(() => {
    if (activeCharacterId) {
      try { localStorage.setItem('os_last_active_char_id', activeCharacterId); } catch {}
    }
  }, [activeCharacterId]);
  
  const [groups, setGroups] = useState<GroupProfile[]>([]);
  const [characterGroups, setCharacterGroups] = useState<CharacterGroup[]>([]);
  const [worldbooks, setWorldbooks] = useState<Worldbook[]>([]); 
  const [novels, setNovels] = useState<NovelBook[]>([]); // New
  const [songs, setSongs] = useState<SongSheet[]>([]);
  useEffect(() => {
      const releaseCovers = (event: Event) => {
          const removed = (event as CustomEvent<Map<string,string>>).detail;
          if (!(removed instanceof Map)) return;
          setSongs(prev => prev.map(song => song.coverImage && removed.get(song.id) === song.coverImage
              ? { ...song, coverImage: undefined } : song));
      };
      window.addEventListener('space-manager-song-covers', releaseCovers);
      return () => window.removeEventListener('space-manager-song-covers', releaseCovers);
  }, []);

  const [userProfile, setUserProfile] = useState<UserProfile>(defaultUserProfile);
  // 启动时读用户资料失败（不是没有资料）就记下来，见 updateUserProfile 里的闸。
  const userProfileReadFailedRef = useRef(false);
  
  const [isDataLoaded, setIsDataLoaded] = useState(false);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [apiPresets, setApiPresets] = useState<ApiPreset[]>([]);
  const [storedRealtimeConfig, setRealtimeConfig] = useState<RealtimeConfig>(defaultRealtimeConfig);
  // 存储里的原值只用于持久化与备份导出；其余地方（界面、提示词、云端快照）读生效视图。
  // iOS 包不带小红书，导入的小红书配置在视图里视为关闭，见 docs/ios-package.md。
  const realtimeConfig = useMemo(() => gateXhsForPackage(storedRealtimeConfig), [storedRealtimeConfig]);
  useEffect(() => {
    const refresh = () => {
      if (realtimeConfig.userHolidays?.enabled) {
        void getUserHolidayReminder({ ...realtimeConfig.userHolidays, timeZone: deviceTimeZone() }, browserHolidayCache).catch(() => {});
      }
    };
    refresh();
    const timer = setInterval(refresh, 60 * 60 * 1000);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [realtimeConfig.userHolidays]);
  const [memoryPalaceConfig, setMemoryPalaceConfig] = useState<MemoryPalaceGlobalConfig>(() => {
    try {
      const saved = localStorage.getItem('os_memory_palace_config');
      return normalizeMemoryPalaceConfig(saved ? JSON.parse(saved) : undefined);
    } catch {
      return normalizeMemoryPalaceConfig();
    }
  });
  const defaultRemoteVectorConfig = { enabled: false, supabaseUrl: '', supabaseAnonKey: '', initialized: false };
  const [remoteVectorConfig, setRemoteVectorConfig] = useState(() => {
    try { const s = localStorage.getItem('os_remote_vector_config'); return s ? { ...defaultRemoteVectorConfig, ...JSON.parse(s) } : defaultRemoteVectorConfig; } catch { return defaultRemoteVectorConfig; }
  });
  const [customThemes, setCustomThemes] = useState<ChatTheme[]>([]);
  const [customIcons, setCustomIcons] = useState<Record<string, string>>({});
  const [appearancePresets, setAppearancePresets] = useState<AppearancePreset[]>([]);
  // 高频变化的状态放在单独的 store 里，变了不让 OSProvider 重渲染，见 context/osStatus.ts。
  const [statusStore] = useState(createOSStatusStore);
  const { setToasts, setErrorDialog, setSystemLogs, setSysOperation } = statusStore;
  
  const [lastMsgTimestamp, setLastMsgTimestamp] = useState<number>(0);
  const [unreadMessages, setUnreadMessages] = useState<Record<string, number>>({});
  
  // LOGS
  const errorRoutes = useRef({ apiConfig, apiPresets, memoryPalaceConfig, characters });
  errorRoutes.current = { apiConfig, apiPresets, memoryPalaceConfig, characters };

  

  // Cloud Backup Config
  const defaultCloudBackupConfig: CloudBackupConfig = {
      enabled: false, webdavUrl: '', username: '', password: '',
      remotePath: '/SullyBackup/',
  };
  const [cloudBackupConfig, setCloudBackupConfig] = useState<CloudBackupConfig>(() => {
      try { const s = localStorage.getItem('os_cloud_backup_config'); return s ? { ...defaultCloudBackupConfig, ...JSON.parse(s) } : defaultCloudBackupConfig; } catch { return defaultCloudBackupConfig; }
  });

  const schedulerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const interceptorsInitialized = useRef(false);
  
  // Back Handler Ref
  const backHandlerRef = useRef<(() => boolean) | null>(null);

  // Call Suspend
  const [suspendedCall, setSuspendedCall] = useState<{ charId: string; charName: string; charAvatar?: string; startedAt: number; bubbles?: any[]; sessionId?: string; elapsedSeconds?: number; voiceLang?: string; pendingAvatarTouches?: AvatarTouchRecord[] } | null>(null);
  // 聊天「见面」按钮 → 见面：记录目标角色，DateApp 挂载后消费一次并自动进入见面
  const [dateAutoStartCharId, setDateAutoStartCharId] = useState<string | null>(null);
  const [activeCustomAppId, setActiveCustomAppId] = useState<string | null>(null);
  const [customAppLaunch, setCustomAppLaunch] = useState<CustomAppLaunch>(LAUNCHER_LAUNCH);
  const [appManagerFocusId, setAppManagerFocusId] = useState<string | null>(null);
  const [appManagerInstallPackage, setAppManagerInstallPackage] = useState<CustomAppPackage | null>(null);
  const [appManagerInstallLink, setAppManagerInstallLink] = useState<string | null>(null);

  const sendProactiveNativeNotification = useCallback(async (charId: string, charName: string, body: string) => {
      // iOS 包的消息通知全由推送弹（系统推送或第三方推送），这里收到的是打开 App 后补收的同一条，
      // 再排本机通知就会重复；App 退到后台后网页代码不跑，本机通知也补不上漏掉的。见 docs/ios-native-push.md。
      if (!Capacitor.isNativePlatform() || IS_IOS_PACKAGE) return;
      try {
          const permStatus = await LocalNotifications.checkPermissions();
          if (permStatus.display !== 'granted') return;
          await LocalNotifications.schedule({
              notifications: [{
                  title: charName,
                  body,
                  id: Math.floor(Math.random() * 1000000),
                  schedule: { at: new Date(Date.now() + 250) },
                  smallIcon: 'ic_stat_icon_config_sample',
                  extra: { charId, source: 'proactive-chat' }
              }]
          });
      } catch {
          console.log('[Proactive] Native notification skipped');
      }
  }, []);

  // --- Helper to inject custom font ---
  // 外观字体可能是字体库编号（读文件换成 objectURL，异步）、网络地址或旧的 data URL。
  // 连续切换时只让最后一次生效，旧的 objectURL 用完即回收。
  const customFontApplyRef = useRef<{ generation: number; objectUrl?: string }>({ generation: 0 });
  const applyCustomFont = (fontValue: string | undefined) => {
      const generation = ++customFontApplyRef.current.generation;
      if (!isSavedFontId(fontValue)) { writeCustomFontStyle(fontValue); return; }
      void savedFontObjectUrl(fontValue).catch(() => null).then(url => {
          if (generation !== customFontApplyRef.current.generation) { if (url) URL.revokeObjectURL(url); return; }
          // 文件不在（比如只恢复了纯文字备份）就回到默认字体，外观页会提示重新上传。
          writeCustomFontStyle(url || undefined, url || undefined);
      });
  };
  const writeCustomFontStyle = (fontData: string | undefined, objectUrl?: string) => {
      const previousUrl = customFontApplyRef.current.objectUrl;
      customFontApplyRef.current.objectUrl = objectUrl;
      let style = document.getElementById('custom-font-style');
      if (!style) {
          style = document.createElement('style');
          style.id = 'custom-font-style';
          document.head.appendChild(style);
      }
      
      style.textContent = appearanceFontCss(fontData);
      // 新样式已经指向新地址，旧文件可以放掉了。
      if (previousUrl && previousUrl !== objectUrl) URL.revokeObjectURL(previousUrl);
  };

  // --- API 调用记录的环境兜底：当前在哪个 App、当前角色是谁 ---
  // 裸 fetch 调用点无法传 meta，全局拦截器记录时用这份兜底标出 App / 角色。
  useEffect(() => {
      const appName = INSTALLED_APPS.find(a => a.id === activeApp)?.name;
      const char = characters.find(c => c.id === activeCharacterId);
      setApiCallAmbientContext({ appId: activeApp, appName, charId: char?.id, charName: char?.name });
  }, [activeApp, activeCharacterId, characters]);

  // --- 使用统计：打开了哪个 App ---
  // 挂在 activeApp 上而不是塞进 openApp，是因为进一个 App 有好几条路（桌面点图标、
  // 从聊天直接进见面、通话挂起后回来…），activeApp 是它们唯一的共同落点。
  // 回桌面不算「用了某个功能」，跳过。只发功能名，不带角色、不带任何内容。
  useEffect(() => {
      if (activeApp === AppID.Launcher) return;
      const appName = INSTALLED_APPS.find(a => a.id === activeApp)?.name ?? HIDDEN_APP_NAMES[activeApp];
      if (!appName) return;
      if (activeApp === AppID.LifeRecord || activeApp === AppID.Schedule) trackDiaryEvent(`打开${appName}`);
      else trackEvent(`打开${appName}`);
  }, [activeApp]);

  // --- 使用统计：数据规模档位 ---
  // 数据加载完之后报一次区间（0 / 1-100 / …），不报精确值、不报任何内容。
  // 聊天条数走 IndexedDB 的 count()，一条消息都不会被读出来；存储占用是浏览器
  // 给的字节数。每次会话最多一次，节流标记只在内存里（见 utils/analytics.ts）。
  const scaleReportedRef = useRef(false);
  useEffect(() => {
      if (!isDataLoaded || scaleReportedRef.current) return;
      // 五组快照轮流报，这次没轮到就连取数都别跑（要读 IndexedDB）。见 utils/analytics.ts。
      if (!shouldReportSnapshot('data-scale')) return;
      scaleReportedRef.current = true;
      void (async () => {
          trackDataScaleOnce(await collectDataScale(characters));
      })();
  }, [isDataLoaded, characters]);

  // --- 使用统计：当前在用哪套外观 / 角色级设置 ---
  // 报「现在用的是哪个」而不是「点过哪个」——后者只有折腾的人会出现，
  // 拿来决定砍哪个预设会砍反。取数和收敛都在 utils/analyticsSnapshot.ts 里，
  // 用户自己捏的主题、字体、白框 CSS 一律收敛成 custom / 用了，不带他起的名字。
  useEffect(() => {
      if (!isDataLoaded) return;
      if (shouldReportSnapshot('contracts')) trackContractSettingsOnce(collectContractAppearance(theme, characters));
      if (shouldReportSnapshot('appearance')) trackCurrentAppearanceOnce(collectAppearance(theme, characters.find(c => c.id === activeCharacterId), groups), collectSpecialHome(theme));
  }, [isDataLoaded, characters, activeCharacterId, theme, groups]);

  useEffect(() => {
      if (!isDataLoaded || characters.length === 0) return;
      if (!shouldReportSnapshot('char-settings')) return;
      trackCurrentCharSettingsOnce(collectCharSettings(characters, activeCharacterId, userProfile, groups));
  }, [isDataLoaded, characters, activeCharacterId, userProfile, groups]);

  // --- 使用统计：现在开着哪些功能 ---
  // 跟「当前外观」一个道理：外部服务这类配置配一次就长期生效，只看「打开过配置页」
  // 那种流量点的话，配好之后再没进过设置页的人永远不出现，拿来判断「有没有人要」会判反。
  //
  // 收敛全在 utils/analyticsSnapshot.ts 里做，这里只负责把 OSContext 手上那几份
  // state 递过去。地址、密钥、token、账号名一个字都不会进上报。
  // 自己拦一道「只跑一次」：上报侧本来就有 once 门，但取数要读 IndexedDB
  // （彼方独立线路、主动消息 2.0 全局配置、协同库 count），不让它随 state 变更白跑。
  const featuresReportedRef = useRef(false);
  useEffect(() => {
      if (!isDataLoaded || featuresReportedRef.current) return;
      if (!shouldReportSnapshot('features')) return;
      featuresReportedRef.current = true;
      void (async () => {
          trackCurrentFeaturesOnce(await collectFeatureFlagsAsync({
              realtimeConfig,
              cloudBackupConfig,
              memoryPalaceConfig,
              remoteVectorConfig,
              apiConfig,
              apiPresetCount: apiPresets.length,
              characters,
          }));
      })();
  }, [isDataLoaded, realtimeConfig, cloudBackupConfig, memoryPalaceConfig, remoteVectorConfig, apiConfig, apiPresets, characters]);

  const sarSnapshotStarted = useRef(false);
  useEffect(() => {
      if (!isDataLoaded || sarSnapshotStarted.current || !shouldReportSnapshot('sar')) return;
      sarSnapshotStarted.current = true;
      void collectSARAndStoryFlags(apiConfig).then(trackCurrentSARFeaturesOnce);
  }, [isDataLoaded, apiConfig]);

  // --- Global Error Interception ---
  useEffect(() => {
      if (interceptorsInitialized.current) return;
      interceptorsInitialized.current = true;

      // 把主动消息 2.0 的 Worker 地址同步一份只读快照给诊断归属层（不存任何密钥）。
      const syncAmsgDiagnosticUrl = () => {
          void ActiveMsgStore.getGlobalConfig()
              .then(cfg => setDiagnosticAmsgWorkerUrl(cfg?.workerUrl))
              .catch(() => {});
      };
      syncAmsgDiagnosticUrl();
      window.addEventListener(AMSG_GLOBAL_CONFIG_EVENT, syncAmsgDiagnosticUrl);

      // 记录页面最近一次进入后台/锁屏的时刻：iOS Safari/PWA 切后台掐断 fetch 后，往往等用户
      // 切回前台才恢复微任务执行，届时 visibilityState 已变回 visible，只看报错那一刻会漏判。
      let lastDocumentHiddenAt = typeof document !== 'undefined' && document.visibilityState === 'hidden'
          ? Date.now()
          : 0;
      document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'hidden') lastDocumentHiddenAt = Date.now();
      });

      // 1. Monkey Patch Fetch
      const originalFetch = window.fetch;
      // 点单、小红书、音乐、搜索这些经官方主代理的请求，用户打开后先走中转，走不通再直连
      const proxyRelayFetch = withProxyRelay(originalFetch);
      // “同一 API 在别的模式刚成功”是排查 CORS 包装错误最有价值的对照证据。
      // 只记 method + URL + 状态与时间，不保存请求正文。
      const recentSuccessfulFetches = new Map<string, { timestamp: number; status: number }>();
      const patchedFetch = async (...args: [RequestInfo | URL, RequestInit?]) => {
          const [resource, config] = args;
          
          const urlStr = typeof resource === 'string'
              ? resource
              : (typeof Request !== 'undefined' && resource instanceof Request)
                  ? resource.url
                  : resource instanceof URL
                      ? resource.href
                      : String(resource);
          // Location lookup URLs contain device coordinates. Keep them out of API
          // capture, network diagnostics and request comparison caches; direct only.
          if (isUserLocationLookupUrl(urlStr)) return originalFetch(...args);
          // The receipt body contains both lookup factors. Keep the request direct and out of diagnostics.
          if (urlStr === SUPPORT_RECEIPT_LOOKUP || urlStr.startsWith(SUPPORT_RECEIPT_NAMES + '?')) return originalFetch(...args);
          // Custom App network requests must leave exactly as the user confirmed them and may carry the user's
          // secrets: no sampling/stream rewriting, no API call log, no diagnostics.
          if ((config as any)?.__sullyMeta?.appId === CUSTOM_APP_NETWORK_META.appId) return originalFetch(...args);
          // Bare fetch calls do not carry explicit metadata. Snapshot the active
          // App now; reading the ambient value after a long response would label
          // the request as whichever App the user navigated to in the meantime.
          const routesAtStart = errorRoutes.current;
          const ambientMetaAtStart = getApiCallAmbientContext();
          const explicitMetaAtStart = (config as any)?.__sullyMeta;
          const callerAtStart = captureCallerHint();
          const rawHandlesFailure = (config as RequestInit & {
              __sullyHandlesFailure?: boolean | ((info: { status?: number }) => boolean);
          })?.__sullyHandlesFailure;
          const shouldSkipFailure = (st?: number): boolean => {
              try {
                  return typeof rawHandlesFailure === 'function'
                      ? Boolean(rawHandlesFailure({ status: st }))
                      : Boolean(rawHandlesFailure);
              } catch {
                  return false;
              }
          };
          // 界面会在原处写明这次失败：日志照记，但不亮状态栏（docs/dev-debug.md「原处已提示」）
          const shownInPlace = () => isShownInPlace(config);
          const retryTicket = (config as RetryTicketInit | undefined)?.__sullyRetryTicket;
          // 会自动再发的那次失败只静默记日志。要不要再发由 safeFetchJson 判断，这里等它的结果，不另判一遍
          const reportFailure = (entry: SystemLog) => {
              const push = () => setSystemLogs(prev => [entry, ...prev.slice(0, 49)]); // Keep last 50
              if (!retryTicket) push();
              else void retryTicket.willRetry.then(willRetry => { if (willRetry) entry.silent = true; push(); });
          };
          const method = ((config as RequestInit | undefined)?.method
              || (typeof Request !== 'undefined' && resource instanceof Request ? resource.method : 'GET'))
              .toUpperCase();
          const requestComparisonKey = `${method} ${urlStr}`;

          // 发送前同意（docs/in-use-notices.md）：iOS 包里，内容发给一家模型服务商之前先征得用户同意。
          // 放在改写请求体、「本次发送统计」和调用记录之前，没同意的请求不留下任何痕迹。
          if (IS_IOS_PACKAGE && sendsContentToProvider(urlStr, method)) {
              await waitForProviderConsent(urlStr, (config as RequestInit | undefined)?.signal
                  ?? (typeof Request !== 'undefined' && resource instanceof Request ? resource.signal : undefined));
          }

          // 等用户答复的时间不算进请求耗时，所以从这里开始计时
          const fetchStartedAt = Date.now();
          if (retryTicket) retryTicket.startedAt = fetchStartedAt;
          // 失败诊断要按发起时刻去 Resource Timing 里认领本次那条记录，而 entry.startTime 跟
          // performance.now() 同一条时间轴、跟 Date.now() 不是——两者不能混用，详见
          // utils/networkFailureDiagnosis.ts 的 readResourceTimingHint。
          const fetchStartedAtPerf = typeof performance !== 'undefined' ? performance.now() : Number.NaN;
          const visibilityAtStart = typeof document !== 'undefined' ? document.visibilityState : undefined;

          // 采样参数兼容层（详见 utils/samplingParamCompat.ts）：
          // 某些模型废弃了 temperature/top_p/top_k，带上直接 400。这里在所有 /chat/completions
          // 的统一出口做发送前主动摘除，覆盖 Schedule / 记忆 / 见面等全部旁路调用点。
          let sendArgs: [RequestInfo | URL, RequestInit?] = args;
          // 透明流式升级状态（utils/streamUpgrade.ts）：请求侧改写 → 响应侧拼回 JSON
          let streamUpgraded = false;
          if (urlStr.includes('/chat/completions')) {
              const rawBody = (config as RequestInit | undefined)?.body;
              if (typeof rawBody === 'string') {
                  try {
                      const parsed = JSON.parse(rawBody);
                      let body = rawBody;
                      if (clampClaudeTemperature(parsed)) {
                          body = JSON.stringify(parsed);
                      }
                      if (modelRejectsSamplingParams(parsed?.model) && stripSamplingParams(parsed)) {
                          body = JSON.stringify(parsed);
                      }
                      // 透明流式升级：主 API 开了 stream 时，把硬编码非流式的旁路调用
                      // （查手机/记忆宫殿/日程/剧场/群聊…40+ 处）升级为流式**传输**，防网关
                      // 空闲超时把长生成掐成半截；响应会在下面攒齐拼回标准 JSON，调用方无感。
                      // 已自带 stream:true 的请求（聊天主路径/见面/情绪评估）不碰。
                      if (shouldUpgradeChatRequestToStream(urlStr, (explicitMetaAtStart as any)?.slotStream)) {
                          const upgraded = upgradeChatBodyToStream(body);
                          if (upgraded) {
                              body = upgraded;
                              streamUpgraded = true;
                          }
                      }
                      if (body !== rawBody) sendArgs = [resource, { ...(config as RequestInit), body }];
                  } catch { /* 非 JSON body：原样放行 */ }
              }

              // 图片令牌不出门：`blobref:` 是本机存储形态，发出去对面只会看到一串读不懂的
              // 字符，然后说「我没看到图片」——不报错也不破图，最难查（详见 utils/apiBlobRefs.ts）。
              // safeFetchJson 那条路自己还原过一遍，这里兜的是绕开它直接用 fetch 的调用点。
              const bodyBeforeRefs = (sendArgs[1] as RequestInit | undefined)?.body;
              const bodyWithImages = await resolveBlobRefsInRequestBody(bodyBeforeRefs);
              if (bodyWithImages !== bodyBeforeRefs) {
                  sendArgs = [sendArgs[0], { ...(sendArgs[1] as RequestInit), body: bodyWithImages as BodyInit }];
              }
          }

          // 用户手动开启的「本次发送统计」：只抢占下一条请求，并在真正发出前立即自动关闭。
          // 取兼容层处理后的 sendArgs，展示内容与本次实际提交给服务端的请求体一致。
          let apiRequestCaptureId: string | null = null;
          const isChatCompletion = isChatCompletionUrl(urlStr);
          if (isChatCompletion) {
              const captureMeta = (sendArgs[1] as any)?.__sullyMeta || ambientMetaAtStart;
              apiRequestCaptureId = captureApiRequestOnce({ url: urlStr, body: (sendArgs[1] as any)?.body, meta: captureMeta });
          }

          let receivedResponseHeaders: ReceivedResponseHeadersInfo | undefined;
          const effectiveHeaders = (sendArgs[1] as RequestInit | undefined)?.headers
              || (sendArgs[0] instanceof Request ? sendArgs[0].headers : undefined);
          const identifyFailure = () => identifyNetworkRequestSource({
              url: urlStr, method, headers: effectiveHeaders, body: sendArgs[1]?.body,
              explicitMeta: explicitMetaAtStart, ambientMeta: ambientMetaAtStart,
              isPackagedApp: IS_PACKAGED_APP,
          });
          // 给界面看的原因：按 API 配置归因，认不出是哪个 API 时只按状态码说
          const adviseCaller = (status: number, bodyText: string, returnedUrl = '') => requestErrorAdvice(routesAtStart, urlStr, returnedUrl, status, bodyText,
              identifyFailure().model, (sendArgs[1] as any)?.__sullyMeta ?? explicitMetaAtStart ?? ambientMetaAtStart, effectiveHeaders)
              ?? { title: 'API 请求失败', action: httpStatusAction(status, bodyText) };
          const localGen = isChatCompletion ? beginLocalGen({ url: urlStr, method, purpose: (explicitMetaAtStart || ambientMetaAtStart)?.purpose }) : undefined;

          try {
              const modelTransport = isDemoModelUrl(urlStr) ? demoModelFetch
                  : useAndroidModelHttp(sendArgs[0], sendArgs[1], routesAtStart.apiConfig.baseUrl)
                  ? androidModelHttp : proxyRelayFetch;
              let response = await fetchLlm(sendArgs[0], sendArgs[1], modelTransport, true);
              receivedResponseHeaders = {
                  status: response.status,
                  headersMs: Date.now() - fetchStartedAt,
                  contentType: response.headers.get('content-type') || undefined,
                  streamUpgraded,
              };

              // 之后读正文才失败的（中途断开、200 流里夹带的错误、读正文时超时），由读的一方来问原因
              const readFailureExplainer = (error: unknown) => {
                  const { message = '' } = (error ?? {}) as { message?: string };
                  if ((error as any)?.__sullyUpstreamStreamError) return adviseCaller(Number((error as any)?.httpStatus) || 502, message);
                  const kind = classifyFetchFailure({ url: urlStr, error });
                  // 主动取消不提示；「API返回了…」是正文内容不对，不是请求失败，由 textErrorAdvice 按文字说明
                  if (kind === 'aborted' || /^API(?:返回了|流式响应)/.test(message)) return undefined;
                  return kind === 'timeout' ? adviseCaller(408, '')
                      : buildIdentityErrorAdvice({ identity: identifyFailure(), failureKind: 'stream-interrupted' });
              };

              // /chat/completions 是可能已经开始计费的请求。拿到任何 HTTP 响应后都不在
              // 这里重发：中转站可能在返回错误前已经把任务交给上游，重发会让用户
              // 只看到一条调用记录却被扣两到三次。已知模型的采样参数仍在发送前清理；
              // 未知兼容问题和流式 4xx 原样交给调用方。服务繁忙时的自动重试在 safeFetchJson 里，每次各记一条。
              // 流式升级的响应归一化：SSE 攒齐拼回标准 chat.completion JSON——
              // 调用方（safeResponseJson / res.json() 均可）拿到与升级前等价的响应。
              if (streamUpgraded && response.ok) {
                  response = await assembleUpgradedResponse(response, (config as LlmRequestInit | undefined)?.__sullyResponseInfo);
              }

              if (isChatCompletion && response.ok) setFailureExplainer(response, readFailureExplainer);

              // 「API 调用记录」统一记录入口：所有对话生成接口（裸 fetch + safeFetchJson
              // 内部 fetch 都会经过这里）都记一笔。meta 优先取调用方挂在 init 上的 __sullyMeta
              // （safeFetchJson 传的精确信息），裸 fetch 没有就由 recordApiCall 用环境兜底。
              // ⚠️ 耗时必须在 clone 读完**整个响应体**后再算：fetch 在响应头到达时就 resolve，
              // 流式透传的正文可能再流几十秒——旧版在 headers 处截止，「假流」渠道 6.5s 出头、
              // 正文 44s 才灌完，卡片却记成 6.5s（实测误导排查）。clone 与调用方并行消费同一
              // 条流，text() 完成时刻 ≈ 真实收完时刻。
              if (isChatCompletion) {
                  const explicitMeta = (sendArgs[1] as any)?.__sullyMeta ?? explicitMetaAtStart;
                  const meta = explicitMeta || ambientMetaAtStart;
                  const requestId = (config as any)?.__sullyApiCallId;
                  const body = (sendArgs[1] as any)?.body;
                  const status = response.status;
                  const ok = response.ok;
                  const headersSnapshot = receivedResponseHeaders;
                  // clone 出来异步读 usage，不阻塞调用方拿 response
                  let usageClone: Response | null = null;
                  try { usageClone = response.clone(); } catch { usageClone = null; }
                  if (usageClone) {
                      usageClone.text().then((t) => {
                          endLocalGen(localGen);
                          const durationMs = Date.now() - fetchStartedAt;
                          let parsed: any = undefined;
                          try { parsed = JSON.parse(t); } catch { /* 流式/非 JSON：把原始文本交给 recordApiCall 的 SSE 兜底解析 */ }
                          const inStreamErr = !ok ? null
                              : isSseResponseText(t, response.headers.get('content-type')) ? extractSseStreamError(t) : readOkBodyError(parsed);
                          const effectiveOk = ok && !inStreamErr;
                          const effectiveStatus = inStreamErr?.status || (inStreamErr ? 502 : status);
                          // 一定要等正文完整读完且无流内错误帧再记成功；200 响应头后发 error 帧或断流不能当成功对照。
                          if (effectiveOk) recentSuccessfulFetches.set(requestComparisonKey, { timestamp: Date.now(), status });
                          updateApiRequestCaptureUsage({ captureId: apiRequestCaptureId, ok: effectiveOk, response: parsed, responseText: parsed === undefined ? t : undefined });
                          recordApiCall({ requestId, url: urlStr, body, status: effectiveStatus, ok: effectiveOk, response: parsed, responseText: parsed === undefined ? t : undefined, meta, durationMs });
                          if (inStreamErr && !shouldSkipFailure(effectiveStatus) && !isAnalyticsRequestUrl(urlStr)) {
                              const identity = identifyFailure();
                              const errJsonText = JSON.stringify({ error: inStreamErr.rawError ?? { message: inStreamErr.message } });
                              const routeAdvice = requestErrorAdvice(routesAtStart, urlStr, response.url, effectiveStatus, errJsonText, identity.model, meta, effectiveHeaders);
                              const httpLog = buildHttpErrorSystemLog({
                                  url: urlStr,
                                  method,
                                  headers: effectiveHeaders,
                                  body,
                                  status: effectiveStatus,
                                  statusText: 'SSE In-Stream Error',
                                  responseText: errJsonText,
                                  durationMs,
                                  explicitMeta,
                                  ambientMeta: ambientMetaAtStart,
                                  caller: callerAtStart,
                                  identity,
                                  advice: routeAdvice,
                                  silent: shownInPlace() || undefined,
                              });
                              reportFailure(httpLog);
                          }
                      }).catch((readErr) => {
                          const streamErr = bodyReadError(readErr, (sendArgs[1] as RequestInit | undefined)?.signal || (sendArgs[0] instanceof Request ? sendArgs[0].signal : undefined));
                          endLocalGen(localGen, streamErr);
                          const durationMs = Date.now() - fetchStartedAt;
                          // 流读取抛错代表响应并未成功完成，调用记录必须记为 ok: false
                          updateApiRequestCaptureUsage({ captureId: apiRequestCaptureId, ok: false });
                          const streamFailStatus = (streamErr as any)?.__sullyUpstreamStreamError
                              ? (Number((streamErr as any)?.httpStatus) || 502)
                              : status;
                          recordApiCall({ requestId, url: urlStr, body, status: streamFailStatus, ok: false, meta, durationMs });
                          // 原生流式请求（如私聊/见面 stream:true）在拿到 200 响应头后中途报错：
                          // 区分「上游显式发回流式业务错误（如 Anthropic overloaded_error）」与「网络连接半途断开」。
                          if (ok && !streamUpgraded && !shouldSkipFailure((streamErr as any)?.__sullyUpstreamStreamError ? streamFailStatus : undefined) && !isAnalyticsRequestUrl(urlStr)) {
                              if ((streamErr as any)?.__sullyUpstreamStreamError) {
                                  const identity = identifyFailure();
                                  const errText = formatUnknownError(streamErr, '流式上游返回错误');
                                  const errStatus = Number((streamErr as any)?.httpStatus) || 502;
                                  const routeAdvice = requestErrorAdvice(routesAtStart, urlStr, response.url, errStatus, errText, identity.model, meta, effectiveHeaders);
                                  const httpLog = buildHttpErrorSystemLog({
                                      url: urlStr,
                                      method,
                                      headers: effectiveHeaders,
                                      body,
                                      status: errStatus,
                                      statusText: 'Upstream Stream Error',
                                      responseText: JSON.stringify({ error: { message: errText } }),
                                      durationMs,
                                      explicitMeta,
                                      ambientMeta: ambientMetaAtStart,
                                      caller: callerAtStart,
                                      identity,
                                      advice: routeAdvice,
                                      silent: shownInPlace() || undefined,
                                  });
                                  reportFailure(httpLog);
                              } else {
                                  const visibilityAtEnd = typeof document !== 'undefined' ? document.visibilityState : undefined;
                                  const { log, kind } = buildFetchFailureSystemLog({
                                      url: urlStr,
                                      method,
                                      headers: effectiveHeaders,
                                      body,
                                      durationMs,
                                      error: streamErr,
                                      startedAtPerf: fetchStartedAtPerf,
                                      explicitMeta,
                                      ambientMeta: ambientMetaAtStart,
                                      visibilityAtStart,
                                      visibilityAtEnd,
                                      backgroundedDuringRequest: lastDocumentHiddenAt >= fetchStartedAt,
                                      caller: callerAtStart,
                                      isPackagedApp: IS_PACKAGED_APP,
                                      responseHeadersReceived: headersSnapshot,
                                      recentSuccessfulSameRequest: recentSuccessfulFetches.get(requestComparisonKey),
                                  });
                                  if (shownInPlace()) log.silent = true;
                                  if (kind !== 'aborted') {
                                      setSystemLogs(prev => [log, ...prev.slice(0, 49)]);
                                  }
                              }
                          }
                      });
                  } else {
                      endLocalGen(localGen);
                      // clone 失败时，只有已经在上面完整拼装过的升级流才能确认正文收完。
                      if (ok && streamUpgraded) recentSuccessfulFetches.set(requestComparisonKey, { timestamp: Date.now(), status });
                      updateApiRequestCaptureUsage({ captureId: apiRequestCaptureId, ok });
                      recordApiCall({ requestId, url: urlStr, body, status, ok, meta, durationMs: Date.now() - fetchStartedAt });
                  }
              }

              if (!response.ok && !shouldSkipFailure(response.status) && !isAnalyticsRequestUrl(urlStr)) {
                  const explicitMeta = (sendArgs[1] as any)?.__sullyMeta ?? explicitMetaAtStart;
                  const requestMeta = explicitMeta || ambientMetaAtStart;
                  const body = (sendArgs[1] as any)?.body;
                  const relayErrorCode = response.headers.get('x-amsg-relay-error') || undefined;
                  const identity = identifyFailure();
                  if (identity.category === 'external-media') return response;
                  if (shouldLogHttpStatusError({ status: response.status, identity, relayErrorCode, method })
                      || /(?:\/chat\/completions|\/models|\/messages|\/responses|\/embeddings|\/rerank)(?:[/?#]|$)/.test(urlStr)) {
                      const respContentType = response.headers.get('content-type') || undefined;
                      const respRequestId = response.headers.get('x-request-id')
                          || response.headers.get('request-id')
                          || response.headers.get('anthropic-request-id')
                          || undefined;
                      const respCfRay = response.headers.get('cf-ray') || undefined;
                      const respRetryAfter = response.headers.get('retry-after') || undefined;
                      const respStatusText = response.statusText || undefined;
                      try {
                          const clone = response.clone();
                          const text = await clone.text();
                          // 旧版 Supabase memory_vectors 云表缺少扩展列时返回 400 42703 / PGRST204，由调用方自动降级兼容列，不误报红条
                          if (identity.category === 'vector-db' && response.status === 400 && /"(?:42703|PGRST204)"/.test(text)) {
                              return response;
                          }
                          // 主动消息 2.0 的补图握手、任务已发完这类正常回复不报红
                          if (isExpectedAmsgHttpReply({ status: response.status, identity, responseText: text })) {
                              return response;
                          }
                          const routeAdvice = requestErrorAdvice(
                              routesAtStart,
                              urlStr,
                              response.url,
                              response.status,
                              text,
                              identity.model,
                              requestMeta,
                              effectiveHeaders,
                          );
                          if (isChatCompletion) setFailureExplainer(response, () => adviseCaller(response.status, text, response.url));
                          const httpLog = buildHttpErrorSystemLog({
                              url: urlStr,
                              method,
                              headers: effectiveHeaders,
                              body,
                              status: response.status,
                              statusText: respStatusText,
                              contentType: respContentType,
                              requestId: respRequestId,
                              cfRay: respCfRay,
                              retryAfter: respRetryAfter,
                              responseText: text,
                              relayErrorCode,
                              durationMs: Date.now() - fetchStartedAt,
                              explicitMeta,
                              ambientMeta: ambientMetaAtStart,
                              caller: callerAtStart,
                              identity,
                              advice: routeAdvice,
                              silent: shownInPlace() || undefined,
                          });
                          reportFailure(httpLog);
                      } catch {
                          const routeAdvice = requestErrorAdvice(
                              routesAtStart,
                              urlStr,
                              response.url,
                              response.status,
                              '',
                              identity.model,
                              requestMeta,
                              effectiveHeaders,
                          );
                          const httpLog = buildHttpErrorSystemLog({
                              url: urlStr,
                              method,
                              headers: effectiveHeaders,
                              body,
                              status: response.status,
                              statusText: respStatusText,
                              contentType: respContentType,
                              requestId: respRequestId,
                              cfRay: respCfRay,
                              retryAfter: respRetryAfter,
                              unreadableBody: true,
                              relayErrorCode,
                              durationMs: Date.now() - fetchStartedAt,
                              explicitMeta,
                              ambientMeta: ambientMetaAtStart,
                              caller: callerAtStart,
                              identity,
                              advice: routeAdvice,
                              silent: shownInPlace() || undefined,
                          });
                          if (isChatCompletion) setFailureExplainer(response, () => adviseCaller(response.status, '', response.url));
                          reportFailure(httpLog);
                      }
                  }
              }
              return response;
          } catch (err: any) {
              endLocalGen(localGen, err);
              const requestSignal = (sendArgs[1] as RequestInit | undefined)?.signal || (sendArgs[0] instanceof Request ? sendArgs[0].signal : undefined);
              if (isHomeAssetDisposal(err, requestSignal, urlStr)) throw err;
              // Network Failure
              const explicitMeta = (sendArgs[1] as any)?.__sullyMeta ?? explicitMetaAtStart;
              const requestMeta = explicitMeta || ambientMetaAtStart;
              const body = (sendArgs[1] as any)?.body;
              const durationMs = Date.now() - fetchStartedAt;
              if (isChatCompletion) {
                  updateApiRequestCaptureUsage({ captureId: apiRequestCaptureId, ok: false });
                  recordApiCall({ requestId: (config as any)?.__sullyApiCallId, url: urlStr, body, ok: false, meta: requestMeta, durationMs });
              }
              if (!isAnalyticsRequestUrl(urlStr) && !shouldSkipFailure(undefined)) {
                  const identity = identifyFailure();
                  if (identity.category === 'external-media') throw err;
                  // 把具体功能来源、配置归属、方法、耗时、前后台切换线索、Resource Timing 一并记齐，
                  // 再异步做一次 no-cors 连通性复检并回填结论（详见 utils/networkFailureDiagnosis.ts）。
                  const visibilityAtEnd = typeof document !== 'undefined' ? document.visibilityState : undefined;
                  const backgrounded = lastDocumentHiddenAt >= fetchStartedAt;
                  let requestModel: string | undefined;
                  if (typeof body === 'string' && body.trim().startsWith('{')) {
                      try {
                          const parsedBody = JSON.parse(body);
                          if (typeof parsedBody?.model === 'string') requestModel = parsedBody.model;
                      } catch { /* ignore */ }
                  }
                  // 切后台中断或流式半途中断优先用具体的连接阶段提示，其余优先生效路由归属提示
                  const timedOut = isChatCompletion && classifyFetchFailure({ url: urlStr, error: err }) === 'timeout';
                  const routeAdvice = timedOut
                      ? requestErrorAdvice(routesAtStart, urlStr, '', 408, '', requestModel, requestMeta, effectiveHeaders)
                      : (!backgrounded && !receivedResponseHeaders)
                      ? requestErrorAdvice(routesAtStart, urlStr, '', 0, '', requestModel, requestMeta, effectiveHeaders)
                      : undefined;
                  const { log, kind } = buildFetchFailureSystemLog({
                      identity,
                      url: urlStr,
                      method,
                      headers: effectiveHeaders,
                      body,
                      durationMs,
                      error: err,
                      startedAtPerf: fetchStartedAtPerf,
                      explicitMeta,
                      ambientMeta: ambientMetaAtStart,
                      visibilityAtStart,
                      visibilityAtEnd,
                      backgroundedDuringRequest: backgrounded,
                      caller: callerAtStart,
                      responseHeadersReceived: receivedResponseHeaders,
                      recentSuccessfulSameRequest: recentSuccessfulFetches.get(requestComparisonKey),
                      advice: routeAdvice,
                      isPackagedApp: IS_PACKAGED_APP,
                  });
                  if (kind === 'aborted') {
                      // 用户在原处点了停止，没有要排查的
                      if (shownInPlace()) throw err;
                  } else if (isChatCompletion) {
                      const cutOff = !timedOut && (kind === 'stream-interrupted' || backgrounded && kind === 'blocked');
                      annotateFailure(err, { advice: (cutOff && log.advice) || adviseCaller(timedOut ? 408 : 0, '') });
                  }
                  if (shownInPlace()) log.silent = true;
                  const logId = log.id;
                  setSystemLogs(prev => [log, ...prev.slice(0, 49)]);

                  // 复检走 originalFetch，否则它自己失败会再写一条日志滚雪球。
                  if (shouldProbeReachability(kind)) {
                      void (async () => {
                          const verdict = await probeOriginReachability(urlStr, originalFetch);
                          const line = describeReachabilityProbe(verdict, parseTargetUrl(urlStr).host, method, IS_PACKAGED_APP);
                          setSystemLogs(prev => prev.map(item => (
                              item.id === logId
                                  ? {
                                      ...item,
                                      context: item.context ? { ...item.context, reachability: verdict } : item.context,
                                      detail: line ? `${item.detail || ''}\n${line}` : item.detail,
                                  }
                                  : item
                          )));
                      })();
                  }
              }
              throw err;
          }
      };

      Object.assign(patchedFetch, { __sullyAnthropic: true });
      try {
          window.fetch = patchedFetch;
      } catch (e) {
          try {
              Object.defineProperty(window, 'fetch', {
                  value: patchedFetch,
                  writable: true,
                  configurable: true
              });
          } catch (e2) {
              console.warn("Failed to install network interceptor", e2);
          }
      }

      const originalConsoleError = console.error;
      let inConsoleError = false;
      console.error = (...args) => {
          if (inConsoleError) {
              originalConsoleError(...args);
              return;
          }
          inConsoleError = true;
          const shownInPlace = args[0] === SHOWN_IN_PLACE;
          if (shownInPlace) args.shift();
          try {
              const { message: msg, stacks } = describeConsoleErrorArgs(args);
              // MediaPipe/TFLite 把这条成功初始化信息写到了 stderr，浏览器因而走
              // console.error；改回 info，避免系统日志把“CPU 加速创建成功”报成红色错误。
              if (isBenignApplicationConsoleMessage(msg)) {
                  console.info(...args);
                  return;
              }
              // 用户没同意向模型服务商发送内容，不是故障：各调用点照常记日志，在这里改成 warn，不进「查看报错」
              if (mentionsProviderConsentDeclined(msg)) {
                  console.warn(...args);
                  return;
              }
              originalConsoleError(...args);
              // detail 只有真拿到堆栈才用堆栈，否则回退完整 msg（stacks 为空串时）。
              if (msg.includes('Warning:')) return;
              const caller = captureCallerHint();
              const ambient = getApiCallAmbientContext();
              const errLog = buildConsoleErrorSystemLog({
                  report: args[0] instanceof ApplicationErrorReport ? args[0] : undefined,
                  message: msg,
                  stacks,
                  caller,
                  ambientMeta: ambient,
                  silent: shownInPlace,
              });
              const dedupeCore = errLog.message.replace(/^App Crash:\s*/i, '').trim().slice(0, 60);
              setSystemLogs(prev => {
                  const top = prev[0];
                  if (top && Date.now() - top.timestamp < 300 && dedupeCore.length >= 8 && top.message.includes(dedupeCore)) {
                      return [errLog, ...prev.slice(1, 50)];
                  }
                  return [errLog, ...prev.slice(0, 49)];
              });
          } catch {
              originalConsoleError(...args);
          } finally {
              inConsoleError = false;
          }
      };

      // 捕获启动挂载完成后浏览器未经过 console.error 的运行时未捕获异常与未处理 Promise 拒绝
      const onWindowError = (event: Event) => {
          const target = event.target as HTMLElement | Window | null;
          if (target && target !== window) {
              // 仅捕获 <script> 加载失败；日常 <img>/<link> 外链资源失败沿用各自占位策略，不写系统报错
              if ((target as HTMLElement).tagName !== 'SCRIPT') return;
              const scriptSrc = (target as HTMLScriptElement).src || '';
              if (!scriptSrc || isAnalyticsRequestUrl(scriptSrc)) return;
              const ambient = getApiCallAmbientContext();
              const safeScriptUrl = sanitizeUrlForLog(scriptSrc).split('?')[0];
              const scriptLog = buildConsoleErrorSystemLog({
                  message: `[ScriptLoad] 脚本资源加载失败: ${safeScriptUrl}`,
                  ambientMeta: ambient,
              });
              setSystemLogs(prev => [scriptLog, ...prev.slice(0, 49)]);
              return;
          }
          const errEvent = event as ErrorEvent;
          const rawMsg = formatUnknownError(errEvent.error ?? errEvent.message, '');
          if (!rawMsg || /ResizeObserver loop/i.test(rawMsg)) return;
          const safeRawMsg = redactRelayTokensInText(rawMsg);
          const safeFilename = errEvent.filename ? sanitizeUrlForLog(errEvent.filename) : '';
          const stacks = typeof (errEvent.error as Error | undefined)?.stack === 'string'
              ? (errEvent.error as Error).stack
              : (safeFilename ? `${safeFilename}:${errEvent.lineno || 0}:${errEvent.colno || 0}` : undefined);
          const ambient = getApiCallAmbientContext();
          const winErrLog = buildConsoleErrorSystemLog({
              message: `[UncaughtError] ${safeRawMsg}`,
              stacks,
              caller: extractCallerHint(stacks, { skipTopFrames: 0 }),
              ambientMeta: ambient,
          });
          setSystemLogs(prev => {
              const needle = safeRawMsg.slice(0, 60);
              if (prev[0] && Date.now() - prev[0].timestamp < 600 && needle && prev[0].message.includes(needle)) return prev;
              return [winErrLog, ...prev.slice(0, 49)];
          });
      };

      const onUnhandledRejection = (event: PromiseRejectionEvent) => {
          const reason = event.reason;
          if (!reason) return;
          // 角色、用户资料写库失败且调用方没接住：已有一句具体的保存失败提示，不再点亮报错胶囊
          const saveNotice = claimSaveFailureNotice(reason);
          if (saveNotice !== undefined) {
              event.preventDefault();
              if (saveNotice) {
                  console.warn(saveNotice, reason);
                  addToast(saveNotice, 'error');
              }
              return;
          }
          const reasonName = typeof (reason as { name?: unknown })?.name === 'string' ? (reason as { name: string }).name : '';
          if (reasonName === 'AbortError' || isHomeAssetDisposal(reason, undefined, '')) return;
          const rawMsg = formatUnknownError(reason, '');
          if (!rawMsg || /^aborted$/i.test(rawMsg)) return;
          if (mentionsProviderConsentDeclined(rawMsg)) {
              event.preventDefault();
              console.warn(rawMsg);
              return;
          }
          const safeRawMsg = redactRelayTokensInText(rawMsg);
          const stacks = typeof (reason as Error | undefined)?.stack === 'string' ? (reason as Error).stack : undefined;
          const ambient = getApiCallAmbientContext();
          const rejLog = buildConsoleErrorSystemLog({
              message: `[UnhandledRejection] ${safeRawMsg}`,
              stacks,
              caller: extractCallerHint(stacks, { skipTopFrames: 0 }),
              ambientMeta: ambient,
          });
          setSystemLogs(prev => {
              const needle = safeRawMsg.slice(0, 60);
              if (prev[0] && Date.now() - prev[0].timestamp < 600 && needle && prev[0].message.includes(needle)) return prev;
              return [rejLog, ...prev.slice(0, 49)];
          });
      };

      window.addEventListener('error', onWindowError, true);
      window.addEventListener('unhandledrejection', onUnhandledRejection);
  }, []);

  const clearLogs = useCallback(() => setSystemLogs([]), [setSystemLogs]);

  useEffect(() => {
    const loadSettings = async () => {
        // ... (existing load logic)
        const savedThemeStr = localStorage.getItem('os_theme');
        const savedApi = localStorage.getItem('os_api_config');
        const savedModels = localStorage.getItem('os_available_models');
        const savedPresets = localStorage.getItem('os_api_presets');
        
        let loadedTheme = { ...defaultTheme };
        if (savedThemeStr) {
             try {
                 const parsed = JSON.parse(savedThemeStr);
                 loadedTheme = { ...loadedTheme, ...parsed };
                 // 仅迁移旧系统默认值；用户自定义过的壁纸、文字色和主题色全部保留。
                 const preserveNostalgia = shouldPreserveLegacyDefaultWallpaper(loadedTheme.wallpaper, loadedTheme.desktopVariant);
                 if ((!preserveNostalgia && isLegacyDefaultWallpaper(loadedTheme.wallpaper)) || (isPaperWallpaper(loadedTheme.wallpaper) && loadedTheme.wallpaper !== DEFAULT_WALLPAPER)) {
                     loadedTheme.wallpaper = DEFAULT_WALLPAPER;
                     loadedTheme = migrateLegacyDefaultPalette(loadedTheme);
                 }
                 // Strip the legacy Unsplash hard-coded wallpaper, keep user-imported http(s) URLs
                 if (
                     loadedTheme.wallpaper.includes('unsplash') ||
                     loadedTheme.wallpaper === ''
                 ) {
                     loadedTheme.wallpaper = DEFAULT_WALLPAPER;
                 }
                 // LS 里绝不该有 data:（旧包）或 blob:（上会话临时 objectURL，重启即失效）壁纸——
                 // 真值在 assets 'wallpaper'，下面会解析覆盖；这里先回退默认避免闪一帧坏图。
                 if (loadedTheme.wallpaper.startsWith('data:') || loadedTheme.wallpaper.startsWith('blob:')) {
                     loadedTheme.wallpaper = defaultTheme.wallpaper;
                 }
                 if (loadedTheme.lockWallpaper?.startsWith('data:') || loadedTheme.lockWallpaper?.startsWith('blob:')) {
                     loadedTheme.lockWallpaper = undefined;
                 }
                 // Deprecated legacy fields are forcibly stripped — they never render again.
                 loadedTheme.launcherWidgetImage = undefined;
                 // Reset font too if it's data URI
                 if (loadedTheme.customFont && loadedTheme.customFont.startsWith('data:')) {
                     loadedTheme.customFont = undefined;
                 }
                 const needsWidgetMigration = stripInlineThemeWidgetImages(loadedTheme) !== loadedTheme;
                 if (needsWidgetMigration) loadedTheme = await migrateThemeWidgetImages(loadedTheme);
                 const companionRepair = stripCompanionChatStyleResidue(loadedTheme);
                 if (companionRepair.repaired || needsWidgetMigration) {
                     loadedTheme = companionRepair.theme;
                     localStorage.setItem('os_theme', JSON.stringify(loadedTheme));
                 }
             } catch(e) { console.error('Theme load error', e); }
        }
        
        // 这两个键坏了就当没有：抛出去会让整个启动装载跳过，角色、主题都读不进来。坏键原样留着不覆盖，下次保存时自然换掉。
        let loadedPresetsForInit: ApiPreset[] = [];
        if (savedPresets) {
            try {
                loadedPresetsForInit = (JSON.parse(savedPresets) as ApiPreset[]).map(normalizeApiPreset);
                setApiPresets(loadedPresetsForInit);
                localStorage.setItem('os_api_presets', JSON.stringify(loadedPresetsForInit));
            } catch (error) {
                console.error('API 预设读取失败，已按未设置处理', error);
            }
        }
        let parsedApi: Partial<APIConfig> | null = null;
        if (savedApi) {
            try { parsedApi = JSON.parse(savedApi); }
            catch (error) { console.error('API 设置读取失败，已按未设置处理', error); }
        }
        if (parsedApi) {
            let normalizedApi = normalizeApiConfig({ ...defaultApiConfig, ...parsedApi });
            if (loadedPresetsForInit.length > 0) {
                const boundMain = autoBindUniquePreset(normalizedApi, loadedPresetsForInit);
                if (boundMain?.boundPresetId) normalizedApi = normalizeApiConfig(boundMain.slot);
                if (normalizedApi.visionApi && !normalizedApi.visionApi.presetId) {
                    const boundVis = autoBindUniquePreset(normalizedApi.visionApi, loadedPresetsForInit, { credentialsOnly: true });
                    if (boundVis?.boundPresetId) normalizedApi = normalizeApiConfig({ ...normalizedApi, visionApi: boundVis.slot });
                }
                if (normalizedApi.thinkingTranslationApi && !normalizedApi.thinkingTranslationApi.presetId) {
                    const boundTrans = autoBindUniquePreset(normalizedApi.thinkingTranslationApi, loadedPresetsForInit);
                    if (boundTrans?.boundPresetId) normalizedApi = normalizeApiConfig({ ...normalizedApi, thinkingTranslationApi: boundTrans.slot });
                }
            }
            setApiConfig(normalizedApi);
            localStorage.setItem('os_api_config', JSON.stringify(normalizedApi));
        }
        if (savedModels) {
            try { setAvailableModels(normalizeModelIds(JSON.parse(savedModels))); }
            catch (error) { console.warn('Model list load error', error); }
        }

        // 加载实时配置
        const savedRealtimeConfig = localStorage.getItem('os_realtime_config');
        if (savedRealtimeConfig) {
            try {
                const parsed = JSON.parse(savedRealtimeConfig);
                // 小红书 serverUrl 独立持久化，存量若指向已死的历史 worker 域名则迁到当前实例
                if (parsed?.xhsMcpConfig?.serverUrl) {
                    parsed.xhsMcpConfig.serverUrl = rewriteStaleWorkerUrl(parsed.xhsMcpConfig.serverUrl);
                }
                const migrated = migrateFreeWeatherPreference(parsed);
                const config = { ...defaultRealtimeConfig, ...migrated };
                setRealtimeConfig(config);
                if (migrated !== parsed) {
                    localStorage.setItem('os_realtime_config', JSON.stringify(migrated));
                    if (!parsed.weatherApiKey?.trim() && parsed.weatherFreeSource !== 'wttr') syncAmsgToolConfig(gateXhsForPackage(config));
                }
            } catch (e) {
                console.error('Failed to load realtime config', e);
            }
        }

        // 回填后同步刷新最初在首帧 useState 惰性读取的 localStorage 配置：
        // 首帧 useState 早于 useEffect 里的 initLocalStorageMirror()，若 localStorage 曾被系统清空，
        // 首帧 state 会拿到默认空配置；这里在镜像回填完成后重新同步到 React state，防止后续保存或备份把回填值覆盖成空配置。
        const savedMemoryPalaceConfig = localStorage.getItem('os_memory_palace_config');
        if (savedMemoryPalaceConfig) {
            try {
                let mpCfg = normalizeMemoryPalaceConfig(JSON.parse(savedMemoryPalaceConfig));
                if (loadedPresetsForInit.length > 0 && !mpCfg.lightLLM.presetId) {
                    const boundLight = autoBindUniquePreset(mpCfg.lightLLM, loadedPresetsForInit, { credentialsOnly: true });
                    if (boundLight?.boundPresetId) {
                        mpCfg = { ...mpCfg, lightLLM: boundLight.slot };
                        localStorage.setItem('os_memory_palace_config', JSON.stringify(mpCfg));
                    }
                }
                setMemoryPalaceConfig(mpCfg);
            } catch (e) {
                console.error('Failed to load memory palace config', e);
            }
        }
        const savedRemoteVectorConfig = localStorage.getItem('os_remote_vector_config');
        if (savedRemoteVectorConfig) {
            try {
                setRemoteVectorConfig({ ...defaultRemoteVectorConfig, ...JSON.parse(savedRemoteVectorConfig) });
            } catch (e) {
                console.error('Failed to load remote vector config', e);
            }
        }
        const savedCloudBackupConfig = localStorage.getItem('os_cloud_backup_config');
        if (savedCloudBackupConfig) {
            try {
                setCloudBackupConfig({ ...defaultCloudBackupConfig, ...JSON.parse(savedCloudBackupConfig) });
            } catch (e) {
                console.error('Failed to load cloud backup config', e);
            }
        }

        let startupAssetsRead = false;
        try {
            // 只读下面用得到的键（清单在 DB.getStartupAssets 里）：这段要读新的键时先去那边登记，否则读不到。
            const assets = await DB.getStartupAssets();
            const assetMap: Record<string, string> = {};
            startupAssetsRead = Array.isArray(assets);
            if (Array.isArray(assets)) {
                assets.forEach(a => assetMap[a.id] = a.data);

                if (assetMap['wallpaper']) {
                    // assets 'wallpaper' 现在存的是指针（blobref 令牌 / 旧 data: / http）。
                    // 解析成可渲染 url（令牌→objectURL；旧 data: 顺手迁移成 Blob）。
                    const legacyAssetWallpaper = isLegacyDefaultWallpaper(assetMap['wallpaper']);
                    const preserveNostalgia = shouldPreserveLegacyDefaultWallpaper(assetMap['wallpaper'], loadedTheme.desktopVariant);
                    if ((legacyAssetWallpaper && !preserveNostalgia) || isPaperWallpaper(assetMap['wallpaper'])) {
                        loadedTheme.wallpaper = DEFAULT_WALLPAPER;
                        if (legacyAssetWallpaper) loadedTheme = migrateLegacyDefaultPalette(loadedTheme);
                        await DB.deleteAsset('wallpaper');
                    } else {
                        loadedTheme.wallpaper = await resolveWallpaperStoredValue(assetMap['wallpaper'], preserveNostalgia);
                    }
                }
                if (assetMap['lock_wallpaper']) {
                    loadedTheme.lockWallpaper = await resolveLockWallpaperStoredValue(assetMap['lock_wallpaper']);
                }

                // Deprecated legacy asset — purge silently so it can never be rendered again.
                if (assetMap['launcherWidgetImage']) {
                    void DB.deleteAsset('launcherWidgetImage');
                }

                // If asset exists, it overrides LS (which is empty or old)
                if (assetMap['custom_font_data'] && !isSavedFontId(loadedTheme.customFont)) {
                    const legacyFont = assetMap['custom_font_data'];
                    loadedTheme.customFont = legacyFont;
                    // 旧版把外观字体整份存在这里，字体库里还有一份。迁进字体库后主题只记编号；
                    // 先写好 localStorage 再删这份，任何一步失败都继续按旧方式用这份 data URL。
                    try {
                        const ref = await toSavedFontRef(legacyFont, '外观字体', '启动');
                        if (ref && ref !== legacyFont) {
                            const stored = JSON.parse(localStorage.getItem('os_theme') || '{}');
                            localStorage.setItem('os_theme', JSON.stringify({ ...stored, customFont: ref }));
                            loadedTheme.customFont = ref;
                            await DB.deleteAsset('custom_font_data');
                        }
                    } catch (e) {
                        console.warn('[loadTheme] 外观字体迁入字体库失败，继续使用旧存法', e);
                    }
                }

                const DEPRECATED_WIDGET_SLOTS = new Set(['bl', 'br']);
                const loadedIcons: Record<string, string> = {};
                const loadedWidgets: Record<string, string> = {};
                for (const key of Object.keys(assetMap)) {
                    if (key.startsWith('icon_')) {
                        const appId = key.replace('icon_', '');
                        const previous = assetMap[key];
                        const stored = previous.startsWith('data:') ? await migrateDataUrlToRef(previous) : previous;
                        loadedIcons[appId] = stored;
                        if (stored !== previous) await DB.saveAsset(key, stored);
                    }
                    if (key.startsWith('widget_')) {
                        const slot = key.replace('widget_', '');
                        if (DEPRECATED_WIDGET_SLOTS.has(slot)) {
                            void DB.deleteAsset(key);
                            continue;
                        }
                        loadedWidgets[slot] = assetMap[key];
                    }
                }
                setCustomIcons(loadedIcons);
                initPwaIcon(loadedIcons); // 启动时恢复自定义 PWA 图标（见 utils/appIcon.ts）
                void upgradeBuiltinSullyBibiIcon(loadedIcons).then(icon => {
                    if (icon) setCustomIcons(current => sameSullyIconSnapshot(current, loadedIcons) ? { ...current, friend_feed: icon } : current);
                }).catch(() => { /* Optional artwork upgrade: retry next startup after offline/storage failures. */ });
                // Strip deprecated slots that may have been imported via beautification packs.
                if (loadedTheme.launcherWidgets) {
                    for (const slot of DEPRECATED_WIDGET_SLOTS) {
                        delete loadedTheme.launcherWidgets[slot];
                    }
                }
                if (Object.keys(loadedWidgets).length > 0) {
                    loadedTheme.launcherWidgets = { ...(loadedTheme.launcherWidgets || {}), ...loadedWidgets };
                }

                // Load appearance presets from assets
                const loadedPresets: AppearancePreset[] = [];
                Object.keys(assetMap).forEach(key => {
                    if (key.startsWith('appearance_preset_')) {
                        try {
                            const preset = JSON.parse(assetMap[key]);
                            loadedPresets.push(preset);
                        } catch {}
                    }
                });

                loadedPresets.sort((a, b) => b.createdAt - a.createdAt);
                setAppearancePresets(loadedPresets);

                // Restore desktop decoration images from IndexedDB
                if (loadedTheme.desktopDecorations && loadedTheme.desktopDecorations.length > 0) {
                    loadedTheme.desktopDecorations = loadedTheme.desktopDecorations.map(d => {
                        if (d.type === 'image' && (!d.content || d.content === '')) {
                            const restored = assetMap[`deco_${d.id}`];
                            return restored ? { ...d, content: restored } : d;
                        }
                        return d;
                    }); // 只恢复了文字备份时图片为空，条目留着等媒体备份补回，桌面上不显示
                }
            }
        } catch (e) {
            console.error("Failed to load assets from DB", e);
        }

        setTheme(loadedTheme);
        // 小组件图在 assets 表里；没读到时主题不完整，自动迁移不能拿它去改写槽位
        themeLoadedRef.current = startupAssetsRead;
        // Apply font
        applyCustomFont(loadedTheme.customFont);
        // initData 后续还要用同一份预设做情绪副 API 迁移和旧槽位自动绑定，局部变量出了本函数就访问不到，只能显式返回
        return loadedPresetsForInit;
    };

    const initData = async () => {
      try {
        // 请求持久化存储：标记后浏览器在磁盘压力时不会优先驱逐我们的 IndexedDB，
        // 角色 / 聊天 / 资产这些大体积数据被默认随手清掉的概率显著降低。
        // 接口未授权会直接 reject —— 我们不在乎结果，吞掉异常。
        if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
            navigator.storage.persist().catch(() => {});
        }

        // localStorage 镜像回填：部分浏览器/清理工具会只清 localStorage 而留下 IndexedDB，
        // 导致「主题回初始 / 盲盒收藏册清空 / API 配置丢失」三连。必须在 loadSettings
        // 读 localStorage 之前完成回填。见 utils/lsMirror.ts。
        const healedKeys = await initLocalStorageMirror().catch(() => [] as string[]);
        void recoverSignalOwnership();
        const hadPriorFeedbackEvidence = hasPriorFeedbackInstallEvidence();
        if (healedKeys.length > 0) {
            console.warn('[lsMirror] localStorage 疑似被清除，已从 IndexedDB 镜像回填:', healedKeys);
            if (healedKeys.includes('vr_schedules')) {
                VRScheduler.resume();
            }
            setTimeout(() => addToast(`检测到本地设置曾被${HOST}清除，已自动恢复 ${healedKeys.length} 项（主题 / API 等）`, 'info'), 2500);
        }
        // canary 连续两次没启动成功，正式版的跳转脚本已把通道改回来（docs/canary-channel.md）。
        if (consumeCanaryFallbackNotice()) {
            trackEvent('canary 自动退回');
            setTimeout(() => addToast('canary 连续两次启动失败，已恢复为正式版', 'info'), 2500);
        }

        // 清掉 Instant Push 留在本机的旧配置和缓存（含 Worker 令牌、API Key 副本），只跑一次。
        void cleanupInstantPushLegacyData();
        // 上次导出、下载中途崩溃留下的临时文件会一直占着配额，没被锁住的都删掉。
        void import('../utils/backupTempFile').then(mod => mod.cleanupBackupTempFiles()).catch(() => {});
        // 上次导出、恢复、云端上传下载、一键优化闪退或被系统杀掉时留下的进度留痕：每项一条记进系统调试终端给用户复制。
        // 留痕读完即删；「导入中」标记只读不删，重新导入的弹窗还要用它。
        const traceReports = collectStartupTraceReports();
        if (traceReports.length) {
            const ts = Date.now();
            setSystemLogs(prev => [...traceReports.map((report, index) => ({
                id: `log-${ts}-trace-${index}`, timestamp: ts, time: formatDiagnosticTimestamp(ts), type: 'system' as const, source: report.source,
                message: report.title, detail: report.detail, context: { build: readCompactBuildString(), category: 'backup' },
                advice: { title: report.title, action: report.advice },
            })), ...prev].slice(0, 50));
            // 恢复中断另有弹窗，不再弹提示条。
            const fresh = traceReports.filter(report => report.key !== IMPORT_IN_PROGRESS_KEY);
            if (fresh.length) setTimeout(() => addToast(fresh.length === 1
                ? `${fresh[0].title}，诊断信息已记入系统调试终端，可以复制发给开发者`
                : `上次有 ${fresh.length} 项任务未完成，诊断信息已分别记入系统调试终端，可以复制发给开发者`, 'info'), 2500);
        }

        const loadedPresetsForInit = await loadSettings();

        // 旧剧情副本曾把设定日期写成现实收发时间。先校正，再让历史/记忆/云端读取。
        const storyTimelineRepair = await DB.ensureStoryTheaterTimestamps().catch(error => {
            console.error('剧情收发时间校正失败，将在读取历史时重试', error);
            return { repairedCharacterIds: [] as string[] };
        });

        // 老用户库存的鲨盘图链接就地改写成 jsDelivr（幂等、跑一次）。放在读 characters 之前，
        // 让下面 getAllCharacters 拿到的就是改好的数据。见 utils/sharkpanAssetMigration.ts。
        await migrateSharkpanAssets();

        // 用 allSettled 而非 all：早期 Promise.all 只要任意一个 store 读取 reject，
        // 整批加载就全挂 → setCharacters / setWorldbooks 都不执行 → 角色和世界书"凭空消失"
        // （数据其实还在 IndexedDB 里，只是没读进 state）→ Chat 渲染时 char 为 undefined 直接崩。
        // 改成各 store 独立失败，一个坏掉不连累其余，最大限度保住用户数据。
        const settle = async <T,>(p: Promise<T>, label: string, fallback: T): Promise<T> => {
            try {
                return await p;
            } catch (e) {
                console.error(`Data init: 读取 ${label} 失败，已降级`, e);
                return fallback;
            }
        };

        let charactersReadSucceeded = false;
        let userProfileReadFailed = false;
        const [dbChars, dbThemes, dbUser, dbGroups, dbWorldbooks, dbNovels, dbSongs, dbCharGroups] = await Promise.all([
            settle(DB.getAllCharacters().then(chars => {
                initializeFeedbackInvitation(chars.length, hadPriorFeedbackEvidence);
                initializeFirstUseGuide(chars.length);
                charactersReadSucceeded = true;
                return chars;
            }).catch(error => { reportDatabaseFailure(error); throw error; }), 'characters', [] as CharacterProfile[]),
            settle(DB.getThemes(), 'themes', [] as ChatTheme[]),
            // 读失败下面会弹「用户资料读取失败」，这里只记 warn，不再经 settle 的 console.error 多点亮一次报错胶囊
            DB.getUserProfile().catch(error => { userProfileReadFailed = true; console.warn('Data init: 读取 userProfile 失败', error); return null; }),
            settle(DB.getGroups(), 'groups', [] as GroupProfile[]),
            settle(DB.getAllWorldbooks(), 'worldbooks', [] as Worldbook[]),
            settle(DB.getAllNovels(), 'novels', [] as NovelBook[]),
            settle(DB.getAllSongs(), 'songs', [] as SongSheet[]),
            settle(DB.getCharacterGroups(), 'characterGroups', [] as CharacterGroup[])
        ]);

        // Never continue seeding, migrations or cloud sync after a failed core read.
        if (!charactersReadSucceeded) return;
        const refreshedMounts = await DB.repairMountedWorldbookSwitches(dbChars, dbWorldbooks);
        let finalChars = dbChars.map(char => refreshedMounts.get(char.id) ?? char);

        // A failed read is not an empty installation: never overwrite the saved Sully with defaults.
        if (SESSION_SPACE_ID === DEFAULT_SPACE_ID && charactersReadSucceeded && !finalChars.some(c => c.id === sullyV2.id)) {
            await DB.saveCharacter(sullyV2);
            finalChars = [...finalChars, sullyV2];
        } else {
            // REPAIR LOGIC
            const existingSully = finalChars.find(c => c.id === sullyV2.id);
            if (existingSully) {
                 const currentSprites = existingSully.sprites || {};
                 const isCorrupted = !currentSprites['normal'] || !currentSprites['chibi'];
                 const needsWallUpdate = existingSully.roomConfig?.wallImage !== sullyV2.roomConfig?.wallImage;
                 const needsSkinSets = !existingSully.dateSkinSets || existingSully.dateSkinSets.length === 0;
                 // 默认头像曾先后使用旧图床和依赖部署根路径的本地地址。
                 // 这些地址在备份恢复或 GitHub Pages 子路径变化后会 404；统一迁移到资产仓库。
                 // 用户自己改过的头像不在迁移名单内，保持不动。
                  const needsAvatarUpdate = shouldMigrateSullyAvatar(existingSully.avatar);
                  // 内置模型只补给还没有视频形象的 Sully。用户自己导入的
                  // VRM / Live2D 始终优先，绝不在启动修复时被覆盖。
                  const needsBuiltinVideoAvatar = !existingSully.videoAvatar;
                  const needsBuiltinVideoAvatarUpgrade = isBuiltinSullyLive2D(existingSully.videoAvatar)
                      && existingSully.videoAvatar.builtinFramingVersion !== 2;
                  if (isCorrupted || !existingSully.roomConfig || needsWallUpdate || needsSkinSets || needsAvatarUpdate || needsBuiltinVideoAvatar || needsBuiltinVideoAvatarUpgrade) {
                     const restoredSprites = { ...sullyV2.sprites, ...currentSprites };

                     if (!restoredSprites['normal']) restoredSprites['normal'] = sullyV2.sprites!['normal'];
                     if (!restoredSprites['happy']) restoredSprites['happy'] = sullyV2.sprites!['happy'];
                     if (!restoredSprites['sad']) restoredSprites['sad'] = sullyV2.sprites!['sad'];
                     if (!restoredSprites['angry']) restoredSprites['angry'] = sullyV2.sprites!['angry'];
                     if (!restoredSprites['shy']) restoredSprites['shy'] = sullyV2.sprites!['shy'];
                     if (!restoredSprites['chibi']) restoredSprites['chibi'] = sullyV2.sprites!['chibi'];

                     const updatedRoomConfig = existingSully.roomConfig ? {
                         ...existingSully.roomConfig,
                         wallImage: (existingSully.roomConfig.wallImage?.includes('radial-gradient') || !existingSully.roomConfig.wallImage)
                                    ? sullyV2.roomConfig?.wallImage
                                    : existingSully.roomConfig.wallImage
                     } : sullyV2.roomConfig;

                     // Merge preset skin sets: add any preset skins not already present
                     const existingSkins = existingSully.dateSkinSets || [];
                     const presetSkins = sullyV2.dateSkinSets || [];
                     const mergedSkins = [...existingSkins];
                     for (const ps of presetSkins) {
                         if (!mergedSkins.some(s => s.id === ps.id)) {
                             mergedSkins.push(ps);
                         }
                     }

                     const updatedSully = {
                         ...existingSully,
                          avatar: needsAvatarUpdate ? sullyV2.avatar : existingSully.avatar,
                          videoAvatar: existingSully.videoAvatar?.format === 'live2d'
                              ? upgradeBuiltinSullyLive2DDefaults(existingSully.videoAvatar)
                              : existingSully.videoAvatar || sullyV2.videoAvatar,
                          sprites: restoredSprites,
                         roomConfig: updatedRoomConfig,
                         dateSkinSets: mergedSkins
                     };
                     
                     await DB.saveCharacter(updatedSully);
                     finalChars = finalChars.map(c => c.id === sullyV2.id ? updatedSully : c);
                 }
            }
        }

        let resetAutoContextCount = 0;
        let migratedContextCount = 0;
        finalChars = finalChars.map(c => {
          const normalized = normalizeCharacterDefaults(normalizeCharacterImpression(c));
          const migration = migrateCharacterContextRange(normalized);
          if (migration.migrated) migratedContextCount++;
          if (migration.resetAutoContext) resetAutoContextCount++;
          return migration.character;
        });
        if (migratedContextCount > 0) {
          await Promise.all(finalChars.map(c => DB.saveCharacter(c)));
        }
        if (resetAutoContextCount > 0) {
          setTimeout(() => addToast(
            `上下文范围已升级：${resetAutoContextCount} 个全自动记忆角色已恢复为自适应模式。需要读取更多旧原文时，可在聊天设置中手动调整。`,
            'info',
          ), 1200);
        }

        if (finalChars.length > 0) {
          // 存量升级：情绪 API 原先按角色各存一份，收敛进全局设置（每台设备只跑一次）
          try {
            const currentRawApi = localStorage.getItem('os_api_config');
            const parsedRawApi: APIConfig = currentRawApi ? JSON.parse(currentRawApi) : defaultApiConfig;
            const migratedEmotion = claimEmotionApiMigration(localStorage, parsedRawApi.emotionApi, finalChars, loadedPresetsForInit);
            if (migratedEmotion) {
              const upgradedApi = normalizeApiConfig({ ...defaultApiConfig, ...parsedRawApi, emotionApi: migratedEmotion });
              setApiConfig(upgradedApi);
              localStorage.setItem('os_api_config', JSON.stringify(upgradedApi));
            }
          } catch { /* ignore */ }

          setCharacters(finalChars);
          if (loadedPresetsForInit.length > 0) {
            void autoBindLegacyStorageSlotsOnce(loadedPresetsForInit).then(({ updatedCharacters }) => {
              if (updatedCharacters) setCharacters(updatedCharacters);
            }).catch(() => {});
          }
          const lastActiveId = localStorage.getItem('os_last_active_char_id');
          if (lastActiveId && finalChars.find(c => c.id === lastActiveId)) {
            setActiveCharacterId(lastActiveId);
          } else if (finalChars.find(c => c.id === sullyV2.id)) {
            setActiveCharacterId(sullyV2.id);
          } else {
            setActiveCharacterId(finalChars[0].id);
          }
        } else if (charactersReadSucceeded && SESSION_SPACE_ID === DEFAULT_SPACE_ID) {
          await DB.saveCharacter(initialCharacter);
          setCharacters([initialCharacter]);
          setActiveCharacterId(initialCharacter.id);
        } else if (charactersReadSucceeded) {
          setCharacters([]);
          setActiveCharacterId('');
        } else {
          addToast('角色资料读取未完成，未写入默认角色。请重新打开应用重试，无需清理数据。', 'error');
        }

        setGroups(dbGroups);
        setCharacterGroups(dbCharGroups);
        setWorldbooks(dbWorldbooks);
        setNovels(dbNovels);
        setSongs(dbSongs);
        setCustomThemes(dbThemes);
        // 旧版默认名和默认简介是英文实际值，会被当成人设发给模型；只改完全等于旧默认值的，用户写过的不动
        const loadedUser = dbUser ? upgradeLegacyDefaultUser(dbUser) : null;
        userProfileReadFailedRef.current = userProfileReadFailed;
        if (userProfileReadFailed) addToast('用户资料读取失败，请重新打开应用后再修改', 'error');
        if (loadedUser) {
            if (loadedUser !== dbUser) void DB.saveUserProfile(loadedUser);
            setUserProfile(loadedUser);
        }

        // amsg2 脏标记兜底补传：上次会话打了脏、但请求还没落地（在飞或躺在退避重排里）
        // 就被杀进程的角色，按 localStorage 底账用刚从 DB 读回的数据重建快照传一次。
        // realtimeConfig / apiConfig 的 state 此刻可能都还没就位，直接读各自的持久化来源。
        try {
          const savedRealtime = localStorage.getItem('os_realtime_config');
          const savedApiRaw = localStorage.getItem('os_api_config');
          const restoredRealtime = gateXhsForPackage(savedRealtime
            ? { ...defaultRealtimeConfig, ...JSON.parse(savedRealtime) }
            : defaultRealtimeConfig);
          for (const char of finalChars) {
            if (refreshedMounts.has(char.id) || storyTimelineRepair.repairedCharacterIds.includes(char.id)) {
              markAmsgStateDirty({ char, userProfile: loadedUser ?? defaultUserProfile, groups: dbGroups, realtimeConfig: restoredRealtime });
            }
          }
          resumePendingAmsgStateSync({
            characters: finalChars,
            userProfile: loadedUser ?? defaultUserProfile,
            groups: dbGroups,
            realtimeConfig: restoredRealtime,
            // 上次没传成功的 LLM 凭据行按这份重算补传；没有就跳过那一项。
            apiConfig: savedApiRaw ? JSON.parse(savedApiRaw) : undefined,
          });
        } catch (err) {
          console.warn('[AmsgStateSync] 启动补传失败（不影响启动）', err);
        }

      } catch (err) {
        console.error('Data init failed:', err);
      } finally {
        setIsDataLoaded(true);

        // 检测：远程向量存储已配置但远程可能缺数据（导入备份后）
        try {
            const rvConfig = JSON.parse(localStorage.getItem('os_remote_vector_config') || '{}');
            if (rvConfig.enabled && rvConfig.initialized && rvConfig.supabaseUrl) {
                const { getVectorCount, readUpgrade } = await import('../utils/memoryPalace/supabaseVector');
                if (!readUpgrade(rvConfig).done) return; // The automatic check already reports migration progress.
                const remoteCount = await getVectorCount(rvConfig);
                // 本地向量数量
                const localDb = await import('../utils/db').then(m => m.openDB());
                const localCount = await new Promise<number>((res) => {
                    const tx = localDb.transaction('memory_vectors', 'readonly');
                    const req = tx.objectStore('memory_vectors').count();
                    req.onsuccess = () => res(req.result);
                    req.onerror = () => res(0);
                });
                if (localCount > 0 && remoteCount === null) {
                    setTimeout(() => addToast('远程向量数量暂时无法查询，可在记忆宫殿设置中测试连接。', 'info'), 3000);
                } else if (remoteCount !== null && remoteCount < localCount) {
                    setTimeout(() => addToast(`本地有 ${localCount} 条向量，远程仅 ${remoteCount} 条。建议前往记忆宫殿设置同步至远程。`, 'info'), 3000);
                }
            }
        } catch { /* 静默 */ }
      }
    };

    initData();
  }, []);

  // --- NEW: Apply Theme CSS Variables ---
  useEffect(() => {
      const root = document.documentElement;
      // Default fallback values match index.html
      // canary 里还在用出厂强调色的，显示成版本主题金色（utils/canaryTheme.ts）。
      const { hue: h, saturation: s, lightness: l } = resolveDisplayAccent(
          { hue: theme.hue ?? 245, saturation: theme.saturation ?? 25, lightness: theme.lightness ?? 65 },
          DEFAULT_PAPER_APPEARANCE,
      );

      root.style.setProperty('--primary-hue', String(h));
      root.style.setProperty('--primary-sat', `${s}%`);
      root.style.setProperty('--primary-lightness', `${l}%`);
      // 按钮底色、按钮字色、强调文字色由强调色推导，保证浅色强调色上的字也看得清（utils/accentTokens.ts）。
      const accent = deriveAccentTokens(h, s, l);
      root.style.setProperty('--primary-fill', accent.primaryFill);
      root.style.setProperty('--primary-fill-focus', accent.primaryFillFocus);
      root.style.setProperty('--on-primary', accent.onPrimary);
      root.style.setProperty('--primary-text', accent.primaryText);

      // 聊天表情包尺寸（外观 → 表情包大小，三挡）：小 96 / 中 128 / 大 160（旧版尺寸）。
      // 私聊 MessageItem 与群聊的表情 img 都用 var(--sully-emoji-size, 96px) 消费。
      const emojiSize = theme.chatEmojiSize === 'large' ? '160px' : theme.chatEmojiSize === 'medium' ? '128px' : '96px';
      root.style.setProperty('--sully-emoji-size', emojiSize);

      // 桌面皮肤：写到 <html data-skin>，供全局 CSS（index.html）与组件读取。
      root.dataset.skin = theme.skin || 'default';
  }, [theme]);

  // --- Update: Handle Scheduled Messages with Unread Flags & Web Notifications ---
  // Refs to avoid stale closures in the scheduled message interval
  const activeAppRef = useRef(activeApp);
  const activeCharIdScheduleRef = useRef(activeCharacterId);
  activeAppRef.current = activeApp;
  activeCharIdScheduleRef.current = activeCharacterId;

  // 当前聊天视图快照 → 模块级 slot（utils/chatGenEvents）。根级 ChatBroadcast 挂在
  // OSProvider 之外拿不到这两个 state，靠快照判断"用户正看着的会话不弹全局横幅"。
  // 窗口被锁时屏幕上是遮罩页，横幅要照常出；锁的增删和到期不经过这两个 state，所以单独听一下。
  useEffect(() => {
      let expiryTimer: ReturnType<typeof setTimeout> | undefined;
      const sync = () => {
          clearTimeout(expiryTimer);
          const charId = activeCharacterId ?? null;
          const now = Date.now();
          const lock = activeApp === AppID.Chat && charId ? findAppLock(readAppLocks(), 'chat', charId, now) : null;
          setChatViewSnapshot(activeApp === AppID.Chat && !lock, charId);
          if (lock) expiryTimer = setTimeout(sync, lock.until - now + 1);
      };
      sync();
      // 另一个标签页上的锁只会以 storage 事件传过来，订阅两种都听。
      const unsubscribe = subscribeAppLocks(sync);
      return () => { clearTimeout(expiryTimer); unsubscribe(); };
  }, [activeApp, activeCharacterId]);
  // 通话状态（含挂起到后台的通话）——主动消息流程读它来判断"是否正在通话"
  const suspendedCallRef = useRef(suspendedCall);
  suspendedCallRef.current = suspendedCall;

  // 定时器只跟「有没有角色」走，角色列表每轮从 ref 现取：角色任何字段更新都重建定时器的话，
  // 每次更新都会立刻把所有角色查一遍。
  const hasCharacters = characters.length > 0;
  useEffect(() => {
      if (!isDataLoaded || !hasCharacters) return;
      let cancelled = false;
      const checkAllSchedules = async () => {
          if (cancelled) return;
          // 每轮先用一次查询找出有到期消息的角色，绝大多数轮次到这里就结束；
          // 有到期消息的角色再走下面逐个取消息的流程。
          let dueCharIds: Set<string>;
          try { dueCharIds = await DB.getCharIdsWithDueScheduledMessages(); } catch { return; }
          if (cancelled || dueCharIds.size === 0) return;
          let hasNewMessage = false;
          const unreadUpdates: Record<string, number> = {};

          for (const char of charactersRef.current) {
              try {
                  if (!dueCharIds.has(char.id)) continue;
                  // 用户正在 DateApp 里和这个角色见面 —— 角色之前排好的定时消息
                  // ([schedule_message] 指令) 这轮先压着不投递（不删不读），
                  // 等用户离开见面界面后，下一轮 5s 检查会自然送达。
                  if (activeAppRef.current === AppID.Date && activeCharIdScheduleRef.current === char.id) continue;
                  // 通话中（含挂起）同理：定时消息这轮先压着，离开通话后下一轮再送达。
                  if ((activeAppRef.current === AppID.Call && activeCharIdScheduleRef.current === char.id)
                      || suspendedCallRef.current?.charId === char.id) continue;
                  const dueMessages = await DB.getDueScheduledMessages(char.id);
                  if (cancelled) return;
                  if (dueMessages.length > 0) {
                      for (const msg of dueMessages) {
                          await DB.saveMessage({
                               charId: msg.charId,
                               role: 'assistant',
                               type: 'text',
                               content: msg.content
                          });
                          await DB.deleteScheduledMessage(msg.id);
                      }
                      if (cancelled) return;
                      hasNewMessage = true;
                      // Use refs for latest state (avoids stale closure & unnecessary deps)
                      const isChattingWithThisChar = isViewingChatWith({ activeApp: activeAppRef.current, activeCharId: activeCharIdScheduleRef.current }, char.id, readAppLocks(), Date.now());

                      // If not chatting specifically with this char right now, mark as unread
                      if (!isChattingWithThisChar) {
                          addToast(`${char.name} 发来了一条消息`, 'success');
                          unreadUpdates[char.id] = dueMessages.length;

                          // Web Notification
                          if (!Capacitor.isNativePlatform() && window.Notification && Notification.permission === 'granted') {
                              try {
                                  // 通知不是 DOM，icon 只认能直接加载的地址：头像字段可能是 blobref
                                  // 令牌，原样塞进去就是没图标。先解析（非令牌原样返回），解析不出
                                  // 来（图已丢）时退回应用默认图标。
                                  const icon = (await resolveRefToDataUrl(char.avatar || '')) || './icons/icon-192.png';
                                  const notif = new Notification(char.name, {
                                      body: dueMessages[0].content,
                                      icon,
                                      silent: false
                                  });
                                  notif.onclick = () => {
                                      window.focus();
                                      setActiveApp(AppID.Chat);
                                      setActiveCharacterId(char.id);
                                  };
                              } catch (e) { /* notification failed */ }
                          }
                      }
                  }
              } catch (e) { /* schedule check failed */ }
          }
          if (hasNewMessage && !cancelled) {
              setLastMsgTimestamp(Date.now());
              // Use functional updater to avoid depending on unreadMessages in the effect deps
              setUnreadMessages(prev => {
                  const next = { ...prev };
                  for (const [charId, count] of Object.entries(unreadUpdates)) {
                      next[charId] = (next[charId] || 0) + count;
                  }
                  return next;
              });
          }
      };
      schedulerRef.current = setInterval(checkAllSchedules, 5000);
      checkAllSchedules();
      return () => { cancelled = true; if (schedulerRef.current) clearInterval(schedulerRef.current); };
  }, [isDataLoaded, hasCharacters]);

  const clearUnread = useCallback((charId: string) => {
      setUnreadMessages(prev => {
          if (!prev[charId]) return prev; // no change needed — avoid unnecessary re-render
          const next = { ...prev };
          delete next[charId];
          return next;
      });
  }, []);

  // ─── Global Proactive Message Handler ───
  // Registered at OS level so it works even when Chat is not open.
  useEffect(() => {
      let awayActiveMsgCount = 0;

      const handler = (e: Event) => {
          const { charId, charName, body, nativeNotificationHandled } = (e as CustomEvent).detail as { charId: string; charName: string; body?: string; nativeNotificationHandled?: boolean };
          setLastMsgTimestamp(Date.now());

          const isChattingWithThisChar = isViewingChatWith({ activeApp: activeAppRef.current, activeCharId: activeCharIdScheduleRef.current }, charId, readAppLocks(), Date.now()) || isEmbeddedChatVisible(charId);
          if (!isChattingWithThisChar) {
              const isVisible = document.visibilityState === 'visible';
              if (isVisible) {
                  addToast(`${charName} 给你发了消息`, 'success');
              } else {
                  awayActiveMsgCount += 1;
              }
              setUnreadMessages(prev => ({ ...prev, [charId]: (prev[charId] || 0) + 1 }));
              const preview = (body || `${charName} sent an active message`).replace(/\s+/g, ' ').trim() || `${charName} sent an active message`;
              if (!nativeNotificationHandled) void sendProactiveNativeNotification(charId, charName, preview);
              // SW push handler 已经 fire 过系统通知（不在前台时露出真实内容、在前台时
              // silent + close 静默），这里不再补一次，避免重复弹窗。
          }
      };

      let openingNotification = false;
      const openHandler = async (e: Event) => {
          const { charId } = (e as CustomEvent).detail as { charId?: string };
          if (!charId || openingNotification) return;
          const reminder = parseLifeReminderTarget(charId);
          if (reminder) {
              appShortcutLaunch.request({ appId: AppID.LifeRecord, entryId: reminder });
              setActiveApp(AppID.LifeRecord);
              return;
          }
          openingNotification = true;
          try {
              const { openNotice } = await import('../utils/openNotice');
              const result = await openNotice(charId, {
                  app: openApp, date: openDateReply,
                  chat: (id) => { setActiveApp(AppID.Chat); setActiveCharacterId(id); },
              });
              if (result === 'missing') addToast('该通知对应的角色已不在本机', 'info');
          } catch (error) {
              addToast(error instanceof Error ? error.message : '打开通知失败，请重试', 'error');
          } finally { openingNotification = false; }
      };

      const onVisible = () => {
          if (document.visibilityState !== 'visible') return;
          if (awayActiveMsgCount > 0) {
              addToast(`你离开期间收到 ${awayActiveMsgCount} 条新消息`, 'success');
              awayActiveMsgCount = 0;
          }
      };

      // Phase 1: per-chunk UI refresh side-channel. push 路径下的 applyAssistantPostProcessing
      // 会逐条 saveMessage + fire 'active-msg-progress'; 这里只推 lastMsgTimestamp 让
      // Chat.tsx 的 useEffect 重新 reloadMessages, 不弹 toast / 不增加未读
      // (那些只在 'active-msg-received' 触发一次)。
      const progressHandler = () => {
          setLastMsgTimestamp(Date.now());
      };

      // 情绪 buff 落地后同步进内存 characters —— 必须是 App 级、不限当前打开的角色:
      // 云端情绪评估的结果推回来时用户常不在该角色聊天页 (在别的角色 /
      // 列表 / 后台 / 还没点进去). 之前只有 Chat.tsx 里那个 `charId === activeCharacterId`
      // 守卫的 handler 同步内存, 不匹配就直接 return —— buff 只落了 DB, 内存没更新; 而
      // OSContext 只在启动时 getAllCharacters, 切回该角色也不重读 DB, 于是 buff "回不到前端".
      // 更糟: 之后任一 updateCharacter 会拿旧内存合并写回 DB, 把后台刚生成的 buff 抹掉.
      // 这里无条件按事件 charId 更新内存 (DB 已由 applyEmotionEvalRaw 写好), 顺带堵住反向覆盖.
      const buffSyncHandler = (e: Event) => {
          const detail = (e as CustomEvent).detail as { charId?: string; buffs?: unknown; buffInjection?: unknown };
          const charId = detail?.charId;
          if (!charId) return;
          // 内存同步 + 云端快照打脏合成一步。打脏放这里的理由:
          //   1. 主链路回合收尾那次打脏跑在情绪评估落库之前, 不补这一下云端那份情绪恒慢一拍;
          //   2. 情绪广播源不止一个 (本地评估 / 记忆潜水 / 云端回写), 全汇到这个事件,
          //      堵这一个点就够, 不用去改每个上游。
          // 快照要的是合并后的角色, 所以跟 updateCharacter 一样在 updater 里取; 全局状态读 ref
          // 而不是闭包变量——本 effect 只在 sendProactiveNativeNotification 变化时重建, 闭包里
          // 的 userProfile / groups / realtimeConfig 会一直停在首帧。
          const syncBuffIntoMemory = (
              nextBuffs: CharacterProfile['activeBuffs'],
              nextInjection: string | undefined,
          ) => {
              setCharacters(prev => prev.map(c => {
                  if (c.id !== charId) return c;
                  const next = normalizeCharacterImpression({ ...c, activeBuffs: nextBuffs, buffInjection: nextInjection });
                  markAmsgStateDirty({
                      char: next,
                      userProfile: userProfileRef.current,
                      groups: groupsRef.current,
                      realtimeConfig: realtimeConfigRef.current,
                  });
                  return next;
              }));
          };
          if (Array.isArray(detail.buffs)) {
              syncBuffIntoMemory(
                  detail.buffs as CharacterProfile['activeBuffs'],
                  typeof detail.buffInjection === 'string' ? detail.buffInjection : '',
              );
              return;
          }
          // 无 buffs 的纯刷新信号 (runPushTailPipeline 等): 从 DB 兜底重读该角色 buff.
          DB.getCharacter(charId).then(updated => {
              if (!updated) return;
              syncBuffIntoMemory(updated.activeBuffs, updated.buffInjection);
          }).catch(() => {});
      };

      // 本地 fetch 聊天回复的全局回落：triggerAI 的异步闭包在 Chat 卸载后继续跑完
      // 并落库，但它捕获的 setMessages 指向已卸载的实例。这里是它跟当前 UI 的唯一桥：
      //   - replyArrived（后处理管线全部落库后）→ bump lastMsgTimestamp 让当前挂载的
      //     Chat 重新 reloadMessages；用户不在该会话时补未读 + toast——与推送收件
      //     的 'active-msg-received' 行为对齐。
      //   - replyEnd（finally，含失败路径）→ 只 bump 时间戳，把 catch 里落库的
      //     错误系统消息也刷出来。
      const chatReplyArrivedHandler = (e: Event) => {
          const { charId, charName } = ((e as CustomEvent).detail || {}) as { charId?: string; charName?: string };
          if (!charId) return;
          setLastMsgTimestamp(Date.now());
          const isChattingWithThisChar = isViewingChatWith({ activeApp: activeAppRef.current, activeCharId: activeCharIdScheduleRef.current }, charId, readAppLocks(), Date.now()) || isEmbeddedChatVisible(charId);
          if (!isChattingWithThisChar) {
              setUnreadMessages(prev => ({ ...prev, [charId]: (prev[charId] || 0) + 1 }));
              if (document.visibilityState === 'visible') {
                  addToast(`${charName || '角色'} 回复了消息`, 'success');
              }
          }
      };
      const chatReplyEndHandler = () => {
          setLastMsgTimestamp(Date.now());
      };

      // 情绪评估失败 → toast 告知（每角色 60s 冷却防刷屏）。评估失败过去只写 console，
      // 用户侧表现是「情绪徽章闪一下就灭、情绪永不更新、没有任何报错」（真实反馈），
      // 完全没法自查。事件来源：evaluateEmotionBackground（本地请求失败/空响应）、
      // applyEmotionEvalRaw（解析全灭/落库失败）、activeMsgRuntime（worker 推回空结果）。
      const emotionFailToastAt: Record<string, number> = {};
      const emotionFailHandler = (e: Event) => {
          const { charId, charName, reason } = ((e as CustomEvent).detail || {}) as { charId?: string; charName?: string; reason?: string };
          if (!charId) return;
          const now = Date.now();
          if (now - (emotionFailToastAt[charId] || 0) < 60_000) return;
          emotionFailToastAt[charId] = now;
          addToast(`${charName || '角色'}的情绪评估失败：${reason || '未知原因'}（不影响聊天回复）`, 'error');
      };

      // 主动消息处理失败很少发生，但如果静默吞掉，用户只会以为角色没有理人。
      // 同一角色 60 秒内只提示一次，避免多条重试同时刷屏。
      const inboxFailToastAt: Record<string, number> = {};
      const inboxFailHandler = (e: Event) => {
          const { charId, charName, kind, note } = ((e as CustomEvent).detail || {}) as
              { charId?: string; charName?: string; kind?: 'retrying' | 'degraded' | 'swallowed' | 'schedule-missed'; note?: string };
          if (!charId) return;
          const now = Date.now();
          if (now - (inboxFailToastAt[charId] || 0) < 60_000) return;
          inboxFailToastAt[charId] = now;
          const who = charName || '角色';
          // note 是发起方按具体原因写好的那句话（同一个 kind 底下可能有好几种情况），
          // 有就用它，没有才回落到按 kind 分的通用文案。
          const text = note
              ? `${who}：${note}`
              : kind === 'degraded'
                  ? `${who}有一条消息未能正常处理，已按原文显示（表情、卡片等内容可能不完整）`
                  : kind === 'swallowed'
                      ? `${who}有一条定时消息已跳过：本地存储异常，无法判断发送后是否会打断当前对话`
                      : kind === 'schedule-missed'
                          ? `${who}尝试修改今天的日程但未成功，日程表保持不变`
                          : `${who}有一条消息暂时无法显示，稍后会自动重试`;
          addToast(text, 'error');
      };

      // 上线补收时发现有消息超出了两天的补收窗口，只销账没能上屏。
      // 这条路是开 App 就自动跑的，销完账本就干净了——用户之后去点「找回没收到的消息」
      // 只会看到「账本上没有漏收的消息，这条链路是通的」，明明刚丢了东西。这一句是
      // 那件事唯一说得出口的地方，所以按 error 弹、也不做节流。
      const backfillStaleHandler = (e: Event) => {
          const { count } = ((e as CustomEvent).detail || {}) as { count?: number };
          if (!count) return;
          addToast(`有 ${count} 条消息超过两天未能接收，已无法恢复`, 'error');
      };

      // 记忆宫殿水位线触发的全局提示：聊天/见面/通话共用同一条消息流，
      // pipeline 真正开始整理时会广播此事件——无论用户此刻在哪个 App，
      // 都统一弹「xx正在整理记忆」。
      const palaceProcessingHandler = (e: Event) => {
          const { charName, count } = ((e as CustomEvent).detail || {}) as { charName?: string; count?: number };
          addToast(`${charName || '角色'}正在整理记忆${count ? `（${count} 条对话）` : ''}…`, 'info');
      };

      // 云端代跑的提取在后台入库，没有调用方按进度弹完成提示，由这里补上同一句。
      const palaceStoredHandler = (e: Event) => {
          addToast(`记忆整理完成！新增 ${((e as CustomEvent).detail as { stored: number }).stored} 条记忆`, 'success');
      };

      const toolConfigConflictHandler = () => {
          addToast('云端工具配置已有更新，本次修改尚未同步。请到实时感知或 MCP 设置核对后重新保存。', 'error');
      };

      window.addEventListener('amsg-tool-config-conflict', toolConfigConflictHandler);
      window.addEventListener('active-msg-received', handler);
      window.addEventListener('active-msg-process-failed', inboxFailHandler);
      window.addEventListener('active-msg-backfill-stale', backfillStaleHandler);
      window.addEventListener('active-msg-progress', progressHandler);
      window.addEventListener('active-msg-open', openHandler);
      // Dynamic import keeps the native-only handoff off the regular web startup path.
      let disposeNativeOpen: (() => void) | undefined;
      let nativeOpenCancelled = false;
      // iOS 包的 VITE_AMSG_NATIVE_PUSH 是 false，但点通知冷启动同样要走这条接力（utils/iosNativePush.ts）。
      if (import.meta.env.VITE_AMSG_NATIVE_PUSH === 'true' || IS_IOS_PACKAGE) {
          void import('../utils/nativeNotificationNavigation').then(({ subscribeNativeNotificationOpen }) => {
              if (!nativeOpenCancelled) disposeNativeOpen = subscribeNativeNotificationOpen(charId => {
                  void openHandler(new CustomEvent('active-msg-open', { detail: { charId } }));
              });
          });
      }
      const secretSyncHandler = (event: Event) => {
          const charId = (event as CustomEvent).detail?.charId;
          const char = charactersRef.current.find(c => c.id === charId);
          if (char) markAmsgStateDirty({char, userProfile: userProfileRef.current, groups: groupsRef.current, realtimeConfig: realtimeConfigRef.current});
      };
      const syncAppointments = (event: Event) => {
          const ids = (event as CustomEvent<{charIds: string[]}>).detail?.charIds;
          if (!Array.isArray(ids)) return;
          for (const char of charactersRef.current) {
              if (ids.includes(char.id) && char.activeMsg2Config?.enabled) {
                  markAmsgStateDirty({ char, userProfile: userProfileRef.current, groups: groupsRef.current, realtimeConfig: realtimeConfigRef.current }, 'invalidate');
              }
          }
      };
      window.addEventListener(CONTRACT_APPOINTMENTS_CHANGED, syncAppointments);
      window.addEventListener(HOME_SECRETS_UPDATED, secretSyncHandler);
      window.addEventListener('friend-feed-history-updated', secretSyncHandler);
      window.addEventListener('emotion-updated', buffSyncHandler);
      window.addEventListener(CHAT_GEN_EVENTS.replyArrived, chatReplyArrivedHandler);
      window.addEventListener(CHAT_GEN_EVENTS.replyEnd, chatReplyEndHandler);
      window.addEventListener(CHAT_GEN_EVENTS.emotionFailed, emotionFailHandler);
      window.addEventListener('memory-palace-processing', palaceProcessingHandler);
      window.addEventListener(MEMORY_EXTRACTION_STORED_EVENT, palaceStoredHandler);
      document.addEventListener('visibilitychange', onVisible);
      return () => {
          window.removeEventListener('active-msg-received', handler);
          window.removeEventListener('active-msg-process-failed', inboxFailHandler);
          window.removeEventListener('amsg-tool-config-conflict', toolConfigConflictHandler);
          window.removeEventListener('active-msg-backfill-stale', backfillStaleHandler);
          window.removeEventListener('active-msg-progress', progressHandler);
          window.removeEventListener('active-msg-open', openHandler);
          nativeOpenCancelled = true;
          disposeNativeOpen?.();
          window.removeEventListener(CONTRACT_APPOINTMENTS_CHANGED, syncAppointments);
          window.removeEventListener(HOME_SECRETS_UPDATED, secretSyncHandler);
          window.removeEventListener('friend-feed-history-updated', secretSyncHandler);
          window.removeEventListener('emotion-updated', buffSyncHandler);
          window.removeEventListener(CHAT_GEN_EVENTS.replyArrived, chatReplyArrivedHandler);
          window.removeEventListener(CHAT_GEN_EVENTS.replyEnd, chatReplyEndHandler);
          window.removeEventListener(CHAT_GEN_EVENTS.emotionFailed, emotionFailHandler);
          window.removeEventListener('memory-palace-processing', palaceProcessingHandler);
          window.removeEventListener(MEMORY_EXTRACTION_STORED_EVENT, palaceStoredHandler);
          document.removeEventListener('visibilitychange', onVisible);
      };
  }, [sendProactiveNativeNotification]);

  // Refs to avoid stale closures in scheduler callbacks
  const charactersRef = useRef(characters);
  charactersRef.current = characters;

  // 见面挂起。排在离开后消息的检查之前：还原出来的那场也算挂起中，不补离开后消息。
  const { suspendedDate, suspendedDateRef, suspendDate, takeSuspendedDate, openDateReply } = useSuspendedDate({
      isDataLoaded, charactersRef,
      isDateAppOpen: () => activeAppRef.current === AppID.Date,
      openDate: () => openApp(AppID.Date),
      notify: message => addToast(message, 'info'),
      // 页面关掉时本地离开计时跟着没了：回复有了结论后，从发出那句话的时刻接着算，已经过了点就立刻生成。
      // 开了 2.0 的角色由云端任务负责，startLocalDateLeaveTimer 自己会跳过。
      onRestoredReplySettled: (restored) => {
          const char = charactersRef.current.find(c => c.id === restored.charId);
          if (char) void startLocalDateLeaveTimer({
              char, apiConfig: apiConfigRef.current, userProfile: userProfileRef.current, groups: groupsRef.current,
              realtimeConfig: realtimeConfigRef.current, updateCharacter,
          }, restored.suspendedAt);
      },
  });

  // 同步 charId → 角色名 注册表，让 utils 层（群聊背景注入等）能标出真实发言人名。
  useEffect(() => {
    setCharNameRegistry(characters);
  }, [characters]);

  // iOS 包：角色头像存一份给通知服务扩展，系统推送按角色显示头像（只处理换过头像的角色）。
  useEffect(() => {
    if (!IS_IOS_PACKAGE || characters.length === 0) return;
    const timer = setTimeout(() => {
      void import('../utils/iosNativePush').then(({ syncIosNotificationAvatars }) => syncIosNotificationAvatars(characters));
    }, 3000);
    return () => clearTimeout(timer);
  }, [characters]);
  const apiConfigRef = useRef(apiConfig);
  apiConfigRef.current = apiConfig;
  const apiPresetsRef = useRef(apiPresets);
  apiPresetsRef.current = apiPresets;

  // Keep the MiniMax endpoint module in sync with the user's region choice
  // so every minimaxFetch() call reads the latest preference.
  useEffect(() => {
    setMinimaxRegion(apiConfig.minimaxRegion);
  }, [apiConfig.minimaxRegion]);
  // 同步 TTS 服务商选择，让拿不到 apiConfig 的地方（如 chatPrompts 语音格式指导）读到最新值。
  useEffect(() => {
    setTtsProvider(apiConfig.ttsProvider);
  }, [apiConfig.ttsProvider]);
  // ElevenLabs 的 v3 与 Flash/Multilingual 使用不同的提示词标记；prompt 构建器靠单例读当前模型。
  useEffect(() => {
    setElevenLabsModel(apiConfig.elevenLabsModel);
  }, [apiConfig.elevenLabsModel]);
  // 鱼声 S3 表演指引同理：聊天 / 电话拼提示词时靠单例知道该给哪份指南。
  useEffect(() => {
    setFishS3Directions(fishS3DirectionsActive(apiConfig));
  }, [apiConfig.fishAudioModel, apiConfig.fishS3Directions]);
  // 同步用户自定义语音表演指南（同上：chatPrompts 拿不到 apiConfig，靠单例读最新值）。
  useEffect(() => {
    setVoicePromptOverrides(apiConfig.voicePrompts);
  }, [apiConfig.voicePrompts]);
  const userProfileRef = useRef(userProfile);
  userProfileRef.current = userProfile;
  const groupsRef = useRef(groups);
  groupsRef.current = groups;
  const realtimeConfigRef = useRef(realtimeConfig);
  realtimeConfigRef.current = realtimeConfig;
  const memoryPalaceConfigRef = useRef(memoryPalaceConfig);
  memoryPalaceConfigRef.current = memoryPalaceConfig;

  useEffect(() => {
      if (!isDataLoaded) return;

      // 「彼方」自主登入 —— 独立调度，复用同一批 refs 拿最新状态
      const runVR = async (charId: string, room?: string, letterId?: string, manual?: boolean, sarActivity?: VRSARActivity) => {
          // 停用期间只跳过、不撤调度：调度器在回调前已记下这次到期，重新启用后按间隔继续，不会补跑
          if (isAppDisabled(AppID.VRWorld)) return;
          const char = charactersRef.current.find(c => c.id === charId);
          // 调度表里还排着队，角色却已经不接入了（或者压根被删了）：这条调度不该继续存在。
          // 就地撤掉并留一行记录 —— 不撤的话它会一直空转，而空转是完全静默的，
          // 用户那边只看得到「明明全关了，调用记录还在涨」，谁也说不清是哪一边错了。
          if (!char || !char.vrState?.enabled || (!manual && !allowsAutomaticVR(char.vrState))) {
              VRScheduler.stop(charId);
              void logVRApiCall({
                  ts: Date.now(), charId, charName: char?.name, ok: false, ms: 0,
                  kind: 'skipped', charEnabled: !!char?.vrState?.enabled,
                  note: char?.vrState?.enabled ? '角色仅手动活动，已撤销此残留调度' : char ? '角色未接入彼方，已撤销此残留调度' : '角色已不存在，已撤销此残留调度',
              });
              return;
          }
          if (!userProfileRef.current) return;
          // 彼方会话引擎只在调度触发时用到，按需加载，不进首屏。模块没加载到（断网、旧版文件已下线）
          // 不是模型没调通，不计入熔断；自动登入下次到点会再试，只记警告。
          let outcome: VRSessionOutcome = 'skipped';
          const visit = async (gen?: GenerationTurn) => {
              const session = await import('../utils/vrWorld/runSession').catch(error => {
                  console.warn('[VRWorld] 会话模块加载失败', error);
                  if (gen) throw new Error('彼方加载失败。请检查网络后重试。', { cause: error });
                  return null;
              });
              if (!session || !userProfileRef.current) return;
              const result = await session.runVRSession({
                  char,
                  characters: charactersRef.current,
                  apiConfig: apiConfigRef.current,
                  userProfile: userProfileRef.current,
                  groups: groupsRef.current,
                   realtimeConfig: realtimeConfigRef.current,
                   memoryPalaceConfig: memoryPalaceConfigRef.current,
                   updateCharacter,
                   updateUserProfile,
                   forcedRoom: room as any,
                  forcedSARActivity: sarActivity,
                  forcedLetterId: letterId,
                  manual,
                  gen,
              });
              // 没书没歌、房间被别人占着这些都不算账，只有真的没调通模型才记一笔失败
              outcome = result.ok ? 'ok' : (result.reason === 'api-error' ? 'failed' : 'skipped');
              if (gen && !result.ok) throw visitError(result);
          };
          // 手动发起的能停，原因写在发起处（角色接入那一行、那封来信）；自动活动失败只留日志。
          if (manual) await runGeneration(vrVisitKey({ charId, letterId }), `${char.name} 正漫游于彼方`, visit);
          else await visit().catch(e => {
              console.error('[VRWorld] runVR error', e);
              outcome = 'failed';
          });

          if (!allowsAutomaticVR(charactersRef.current.find(c => c.id === charId)?.vrState)) return;
          const { tripped, streak } = VRScheduler.report(charId, outcome);
          if (!tripped) return;
          // 熔断了：调度已经被掐掉，这里把角色一并落回未接入，让界面和实际跑的东西对上，
          // 免得又变成「显示未接入、后台还在动」。用函数式更新拿最新的 vrState，
          // 别拿会话开头那份快照写回去，那会把这一轮刚记下的房间和时间抹掉。
          warnOnSaveFailure(updateCharacter(charId, prev => ({
              vrState: { ...(prev.vrState || { intervalMinutes: VR_DEFAULT_INTERVAL_MIN }), enabled: false } as any,
          })), '[VRWorld] 熔断后关闭自主登入保存失败');
          void logVRApiCall({
              ts: Date.now(), charId, charName: char.name, ok: false, ms: 0,
              kind: 'tripped',
              note: `连续 ${streak} 次调用模型失败，已暂停 ${char.name} 的自主登入`,
          });
          addToast(`${char.name} 连续 ${streak} 次调用模型失败，已暂停 ta 在彼方的自主登入`, 'error');
      };
      VRScheduler.onTrigger((charId: string, room?: string, letterId?: string, manual?: boolean, sarActivity?: VRSARActivity) => { void runVR(charId, room, letterId, manual, sarActivity); });

      // 以角色 vrState 为准对账调度表：调度表存 localStorage、不随备份迁移，
      // 导入备份后角色虽 enabled 但调度表为空，这里补建/清理使其按时触发。
      VRScheduler.reconcile(
          charactersRef.current
              .filter(c => allowsAutomaticVR(c.vrState))
              .map(c => ({ charId: c.id, intervalMinutes: c.vrState?.intervalMinutes || VR_DEFAULT_INTERVAL_MIN }))
      );

      // 家园引擎按需加载。加载失败记警告；离线 tick 下次到点会再试，用户发起的由发起处写明原因。
      const loadWorldEngine = () => import('../utils/worldHome/engine').catch(error => {
          console.warn('[WorldHome] 家园引擎加载失败', error);
          throw new Error('家园加载失败。请检查网络后重试。', { cause: error });
      });

      // 「家园」演绎 —— 引擎跑在全局：用户不在家园界面（可能正在和别人私聊）时，
      // 观测/离线 tick 触发的一轮链式演绎照样完成并注入 world_card。
      const runWorld = async (worldId: string, trigger: 'observe' | 'tick') => {
          const play = async (gen?: GenerationTurn) => {
              const world = await DB.getWorld(worldId);
              if (!world || !userProfileRef.current) return;
              // 家园引擎和提示词只在演绎触发时用到，按需加载，不进首屏。
              const engine = await loadWorldEngine();
              const result = await engine.runWorldEpisode({
                  world,
                  characters: charactersRef.current,
                  apiConfig: apiConfigRef.current,
                  userProfile: userProfileRef.current,
                  groups: groupsRef.current,
                  realtimeConfig: realtimeConfigRef.current,
                  memoryPalaceConfig: memoryPalaceConfigRef.current,
                  trigger,
                  gen,
              });
              if (gen) throwWorldIssue(worldId, result);
          };
          // 用户点的观测能停，状态按世界记着，离开家园也还在；离线 tick 失败只留日志。
          if (trigger === 'observe') {
              if (getGenerationState(worldRunKey(worldId)).status === 'running') return;
              setWorldRetry(worldId, { kind: 'observe' });
              await runGeneration(worldRunKey(worldId), '世界引擎运转中', play);
          } else await play().catch(e => console.warn('[WorldHome] 离线推进未完成', e));
      };
      WorldScheduler.onTrigger((worldId, trigger) => { void runWorld(worldId, trigger); });

      // 单个角色重 roll（家园 WorldView 派发 world-reroll-request 事件，带 worldId/charId/direction）
      const onRerollRequest = async (e: Event) => {
          const d = (e as CustomEvent).detail || {};
          const key = worldRunKey(d.worldId);
          if (!d.worldId || !d.charId || getGenerationState(key).status === 'running') return;
          const charName = charactersRef.current.find(c => c.id === d.charId)?.name || '';
          setWorldRetry(d.worldId, { kind: 'reroll', charId: d.charId, charName, direction: d.direction });
          const saved = await runGeneration(key, `正在重演 ${charName}`, async gen => {
              const world = await DB.getWorld(d.worldId);
              if (!world || !userProfileRef.current) return false;
              const engine = await loadWorldEngine();
              const result = await engine.rerollWorldCharBeat({
                  world,
                  characters: charactersRef.current,
                  apiConfig: apiConfigRef.current,
                  userProfile: userProfileRef.current,
                  groups: groupsRef.current,
                  realtimeConfig: realtimeConfigRef.current,
                  memoryPalaceConfig: memoryPalaceConfigRef.current,
                  trigger: 'observe',
                  episodeId: d.episodeId,
                  charId: d.charId,
                  direction: d.direction,
                  gen,
              });
              throwWorldIssue(d.worldId, result);
              return true;
          });
          if (!saved) return;
          setLastMsgTimestamp(Date.now());
          // 重演期间人设、记忆可能改过，云端快照用此刻的角色资料
          const char = charactersRef.current.find(c => c.id === d.charId);
          if (char && userProfileRef.current) markAmsgStateDirty({ char, userProfile: userProfileRef.current, groups: groupsRef.current, realtimeConfig: realtimeConfigRef.current });
          addToast('重演已保存，剧情、私信、羁绊和伏笔已同步', 'success');
      };
      window.addEventListener('world-reroll-request', onRerollRequest as EventListener);
      // 调度表存 localStorage 不随备份迁移，按 IndexedDB 里的世界配置对账
      void DB.getWorlds()
          .then(async worlds => {
              // 旧存档（一天三段制）→ 四段制（含凌晨）一次性迁移并写回。没建过家园就不加载提示词模块；
              // 模块加载失败时跳过迁移，下次启动再做，调度对账照常进行。
              if (worlds.length) {
                  const prompts = await import('../utils/worldHome/prompts').catch(() => null);
                  for (const w of worlds) {
                      if (prompts?.migrateWorldDaySegs(w)) await DB.saveWorld(w).catch(() => {});
                  }
              }
              WorldScheduler.reconcile(toTickEntries(worlds));
          })
          .catch(() => {});

      return () => {
          // Cleanup: detach scheduler listeners when OSContext unmounts (unlikely but safe)
          VRScheduler.onTrigger(() => {});
          WorldScheduler.onTrigger(() => {});
          window.removeEventListener('world-reroll-request', onRerollRequest as EventListener);
      };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDataLoaded]);

  useEffect(() => {
      const syncCostume = (event: Event) => {
          const {id,slot} = (event as CustomEvent<{id:string;slot:import('../types').VectorPetStudioSlot}>).detail;
          if (isSelfPet(id)) {
              setUserProfile(current => ({...current,chibiStudio:{...current.chibiStudio,vectorPet:slot}}));
              return;
          }
          setCharacters(current => current.map(c => c.id === id ? {...c,chibiStudio:{...c.chibiStudio,vectorPet:slot}} : c));
      };
      window.addEventListener('desktop-pet-costume',syncCostume);
      return () => window.removeEventListener('desktop-pet-costume',syncCostume);
  }, []);

  // ─── utils 层直写 DB 后的内存回灌 ───
  // 这两条路都在 React 之外把角色写进了 IndexedDB。不回灌的话内存里那份角色停在旧值，
  // 之后随便哪个 updateCharacter 都会拿旧内存合并写回，把刚写进去的东西反向抹掉
  // （情绪 buff 早就踩过这个坑，见上面 buffSyncHandler 的注释），云端快照也跟着停格。
  useEffect(() => {
      // 角色自排后续任务被采纳（「汤炖上了，两小时后叫你」）：任务清单只落在 DB，
      // React 不知情会同时断掉 presence 门、打脏门和面板上的待触发清单三条线。
      const tasksAdoptedHandler = (e: Event) => {
          const charId = ((e as CustomEvent).detail || {}).charId as string | undefined;
          if (!charId) return;
          void DB.getCharacter(charId).then(fresh => {
              if (!fresh) return;
              setCharacters(prev => prev.map(c => {
                  if (c.id !== charId) return c;
                  // 只把 activeMsg2Config 这一个字段搬回来：整对象覆盖会让内存里其它更新的
                  // 字段（比如同一时刻刚落地的情绪）倒退，反过来用旧内存整对象写 DB 又会把
                  // 刚采纳的任务清单抹掉。
                  const next = normalizeCharacterImpression({ ...c, activeMsg2Config: fresh.activeMsg2Config });
                  markAmsgStateDirty({
                      char: next,
                      userProfile: userProfileRef.current,
                      groups: groupsRef.current,
                      realtimeConfig: realtimeConfigRef.current,
                  });
                  return next;
              }));
          }).catch(() => {});
      };

      // 听歌时角色把歌加进自己的歌单（MusicContext 直写 DB）：歌单进 fire_pack，
      // 不打脏角色到点还以为那首歌没收藏过。
      const musicProfileSyncHandler = (e: Event) => {
          const detail = ((e as CustomEvent).detail || {}) as { charId?: string; musicProfile?: CharacterProfile['musicProfile'] };
          const { charId, musicProfile } = detail;
          if (!charId || !musicProfile) return;
          setCharacters(prev => prev.map(c => {
              if (c.id !== charId) return c;
              const next = normalizeCharacterImpression({ ...c, musicProfile });
              markAmsgStateDirty({
                  char: next,
                  userProfile: userProfileRef.current,
                  groups: groupsRef.current,
                  realtimeConfig: realtimeConfigRef.current,
              });
              return next;
          }));
      };

      // Push / 彼方 / 家园等 React 外入口完成全自动记忆双写后，只把增量搬回内存。
      // 再基于当前 state 保存一次，堵住后台 DB 写入和前台角色更新同时发生时的反向覆盖。
      const memoryAutoArchiveSyncHandler = (e: Event) => {
          const detail = ((e as CustomEvent).detail || {}) as MemoryAutoArchiveSyncDetail;
          if (!detail.charId) return;
          setCharacters(prev => prev.map(character => {
              if (character.id !== detail.charId) return character;
              const nextMemories = detail.fragments.length > 0
                  ? mergePalaceFragmentsIntoMemories(character.memories || [], detail.fragments)
                  : (character.memories || []);
              const currentHide = character.hideBeforeMessageId || 0;
              const nextHide = Math.max(currentHide, detail.hideBeforeMessageId || 0);
              if (nextMemories === character.memories && nextHide === currentHide) return character;
              const next = normalizeCharacterImpression({
                  ...character,
                  memories: nextMemories,
                  ...(nextHide > currentHide ? { hideBeforeMessageId: nextHide } : {}),
              });
              DB.saveCharacter(next).then(() => {
                  markAmsgStateDirty({
                      char: next,
                      userProfile: userProfileRef.current,
                      groups: groupsRef.current,
                      realtimeConfig: realtimeConfigRef.current,
                  });
              }).catch(error => console.warn('[AutoArchive] state sync save failed', error));
              return next;
          }));
      };

      // 即时对话的回复在 React 外落库时，activeMsgRuntime 顺手把 SAR 临时模块推进了一回合
      // （直写 DB）。只把 vrState.sarModule 这一个字段搬回内存：vrState 的其它字段保留内存值，
      // 模块走完（DB 里已经没有这个键）时内存里也要删掉。不搬的话，下一次 updateCharacter /
      // updateUserProfile 用旧内存整份写回，回合会被倒回去。
      // 不打 amsg 脏：模块状态不进 fire_pack，即时对话的快照是发送时现取的。
      const sarModuleRuntimeChangedHandler = (e: Event) => {
          const detail = ((e as CustomEvent).detail || {}) as Partial<SarModuleRuntimeChangedDetail>;
          if (detail.target === 'character') {
              const charId = detail.charId;
              if (!charId) return;
              void DB.getCharacter(charId).then(fresh => {
                  if (!fresh) return;
                  const freshModule = fresh.vrState?.sarModule;
                  setCharacters(prev => prev.map(c => {
                      if (c.id !== charId || c.vrState?.sarModule === freshModule) return c;
                      const base = c.vrState ?? fresh.vrState;
                      if (!base) return c;
                      const vrState = { ...base };
                      if (freshModule) vrState.sarModule = freshModule;
                      else delete vrState.sarModule;
                      return { ...c, vrState };
                  }));
              }).catch(() => {});
              return;
          }
          if (detail.target === 'user') {
              void DB.getUserProfile().then(fresh => {
                  if (!fresh) return;
                  const freshModule = fresh.vrState?.sarModule;
                  setUserProfile(prev => {
                      if (prev.vrState?.sarModule === freshModule) return prev;
                      const base = prev.vrState ?? fresh.vrState;
                      if (!base) return prev;
                      const vrState = { ...base };
                      if (freshModule) vrState.sarModule = freshModule;
                      else delete vrState.sarModule;
                      return { ...prev, vrState };
                  });
              }).catch(() => {});
          }
      };

      const phoneGenerationHandler = (event: Event) => {
          const { charId, generation } = (event as CustomEvent<{ charId: string; generation: PhoneGeneration }>).detail;
          setCharacters(previous => previous.map(character => {
              if (character.id !== charId) return character;
              const next = { ...character, phoneState: mergePhoneGeneration(character.phoneState, generation) };
              markAmsgStateDirty({ char: next, userProfile: userProfileRef.current, groups: groupsRef.current, realtimeConfig: realtimeConfigRef.current });
              return next;
          }));
          setLastMsgTimestamp(Date.now());
      };
      window.addEventListener(PHONE_GENERATION_COMMITTED, phoneGenerationHandler);
      const phoneEvidenceSyncHandler = (event: Event) => {
          const link = (event as CustomEvent<PhoneEvidenceChatLink>).detail;
          setCharacters(previous => previous.map(character => {
              const next = applyPhoneEvidenceChatLink(character, link);
              if (next !== character) markAmsgStateDirty({ char: next, userProfile: userProfileRef.current, groups: groupsRef.current, realtimeConfig: realtimeConfigRef.current });
              return next;
          }));
          setLastMsgTimestamp(Date.now());
      };
      window.addEventListener(PHONE_EVIDENCE_SYNCED, phoneEvidenceSyncHandler);
      // 人格模拟的新剧本已经写进库：只把这条 simLog 并回内存（按 id 去重），其余字段保留内存值。
      // 再并一次库，以免归档与前台整份写回交错时，库里那条被旧内存盖掉。只并这一条、不整份写回：
      // 内存里没有别的标签页刚归档的那几条。
      const personaSimLogLandedHandler = (event: Event) => {
          const { charId, log } = ((event as CustomEvent).detail || {}) as Partial<PersonaSimLogLandedDetail>;
          if (!charId || !log) return;
          setCharacters(previous => previous.map(character => {
              if (character.id !== charId) return character;
              const phoneState = mergePersonaSimLogs(character.phoneState, [log]);
              if (phoneState === character.phoneState) return character;
              const next = { ...character, phoneState };
              DB.updatePhoneStates([{ charId, change: saved => mergePersonaSimLogs(saved, [log]) ?? null }]).then(() => {
                  markAmsgStateDirty({ char: next, userProfile: userProfileRef.current, groups: groupsRef.current, realtimeConfig: realtimeConfigRef.current });
              }).catch(error => console.warn('[PersonaSim] 生活记录没能再并进库', error));
              return next;
          }));
      };
      window.addEventListener(PERSONA_SIM_LOG_LANDED, personaSimLogLandedHandler);
      window.addEventListener('amsg2-tasks-adopted', tasksAdoptedHandler);
      window.addEventListener(SAR_MODULE_RUNTIME_CHANGED_EVENT, sarModuleRuntimeChangedHandler);
      const linkedArchiveDeletedHandler = (event: Event) => {
          const detail = (event as CustomEvent<LinkedArchiveDeletionDetail>).detail;
          if (!detail?.charId || !detail.nodeId || !['delete', 'keep'].includes(detail.choice)) return;
          setCharacters(previous => previous.map(character => {
              if (character.id !== detail.charId) return character;
              const next = { ...character, memories: applyLinkedArchiveDeletion(character.memories || [], detail.nodeId, detail.choice) };
              // The deletion transaction already persisted this delta. Refresh context/cloud state only.
              markAmsgStateDirty({ char: next, userProfile: userProfileRef.current, groups: groupsRef.current, realtimeConfig: realtimeConfigRef.current });
              return next;
          }));
      };
      window.addEventListener(LINKED_ARCHIVE_DELETED, linkedArchiveDeletedHandler);
      window.addEventListener('char-music-profile-updated', musicProfileSyncHandler);
      window.addEventListener(MEMORY_AUTO_ARCHIVE_SYNC_EVENT, memoryAutoArchiveSyncHandler);
      // 删除图书馆读书动态时，事务内会按条件回退角色在 vr_annotations 对应书目的书签；
      // 只把 novelBookmarks 合并回内存，避免旧内存写回把回退后的书签重新覆盖掉。
      const vrBookmarksUpdatedHandler = (event: Event) => {
          const updates = ((event as CustomEvent<{ updates?: VRBookmarkSyncItem[] }>).detail || {}).updates;
          if (!Array.isArray(updates) || !updates.length) return;
          const byChar = new Map(updates.map(u => [u.charId, u.novelBookmarks]));
          setCharacters(previous => previous.map(character => {
              const nextBookmarks = byChar.get(character.id);
              if (!nextBookmarks || !character.vrState) return character;
              return {
                  ...character,
                  vrState: { ...character.vrState, novelBookmarks: nextBookmarks },
              };
          }));
      };
      window.addEventListener(VR_BOOKMARKS_UPDATED, vrBookmarksUpdatedHandler);
      return () => {
          window.removeEventListener(PHONE_GENERATION_COMMITTED, phoneGenerationHandler);
          window.removeEventListener(PHONE_EVIDENCE_SYNCED, phoneEvidenceSyncHandler);
          window.removeEventListener(PERSONA_SIM_LOG_LANDED, personaSimLogLandedHandler);
          window.removeEventListener('amsg2-tasks-adopted', tasksAdoptedHandler);
          window.removeEventListener(SAR_MODULE_RUNTIME_CHANGED_EVENT, sarModuleRuntimeChangedHandler);
          window.removeEventListener(LINKED_ARCHIVE_DELETED, linkedArchiveDeletedHandler);
          window.removeEventListener('char-music-profile-updated', musicProfileSyncHandler);
          window.removeEventListener(MEMORY_AUTO_ARCHIVE_SYNC_EVENT, memoryAutoArchiveSyncHandler);
          window.removeEventListener(VR_BOOKMARKS_UPDATED, vrBookmarksUpdatedHandler);
      };
  }, []);

  // 旧版本曾在 Push 后处理里只写宫殿、没写神经链接。每个角色升级后保守修一次：
  // 只补“最后一条 palace 日志之后整天完全空白”的聊天提取节点，不调 API、不动水位线。
  useEffect(() => {
      if (!isDataLoaded) return;
      let cancelled = false;
      const runRepair = async () => {
          const enabledCharacters = characters.filter(character => (
              character.memoryPalaceEnabled && character.autoArchiveEnabled
          ));
          for (const character of enabledCharacters) {
              if (cancelled) return;
              const marker = `mp_autoArchiveDualWriteRepair_v1_${character.id}`;
              if (localStorage.getItem(marker) === '1') continue;
              try {
                  await repairMissingAutoArchiveMemories(character.id);
                  if (!cancelled) localStorage.setItem(marker, '1');
              } catch (error) {
                  console.warn('[AutoArchiveRepair] failed', character.id, error);
              }
          }
      };
      void runRepair();
      return () => { cancelled = true; };
  // 只在本次数据初始化完成时执行；后续新数据走已修复的统一双写入口。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDataLoaded]);

  // 用药和饮水提醒：打开页面、切回前台、计划或打卡变了，都把云端对齐一次；没变化时不发请求。
  // 角色被删除或关掉 2.0 时也要马上对齐：由 TA 负责的提醒得换成应用通知。
  const reminderSenders = characters.filter(isAmsg2EnabledForChar).map(c => c.id).join('|');
  useEffect(() => {
      if (!isDataLoaded) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const run = async (byUser: boolean) => {
          const profile = userProfileRef.current;
          if (!profile || document.visibilityState !== 'visible') return;
          try {
              await syncLifeReminders({
                  characters: charactersRef.current, apiConfig: apiConfigRef.current, userProfile: profile,
                  groups: groupsRef.current, realtimeConfig: realtimeConfigRef.current,
              });
          } catch (error) {
              console.warn('[LifeReminder] 提醒没有完全同步到云端，下次打开或切回前台时重试', error);
              if (!byUser || !(error instanceof LifeReminderSyncError)) return;
              // 打卡没传上去顶多多响一次；提醒本身没排上，用户不知道就会一直等它响。
              if (error.fallback) addToast('所选角色暂时无法提醒，已改由应用通知', 'info');
              if (error.missing) {
                  addToast('提醒设置未能同步至云端，暂不会按时提醒。请检查主动消息 2.0 的连接后重试', 'error');
              }
          }
      };
      // 新建计划、连续打卡会接连派发，合成一趟；间隔要短，记完就切走时也来得及发出去。
      const onInputs = () => { clearTimeout(timer); timer = setTimeout(() => void run(true), 300); };
      const onVisible = () => void run(false);
      onVisible();
      window.addEventListener(LIFE_REMINDER_INPUTS_CHANGED, onInputs);
      document.addEventListener('visibilitychange', onVisible);
      return () => {
          clearTimeout(timer);
          window.removeEventListener(LIFE_REMINDER_INPUTS_CHANGED, onInputs);
          document.removeEventListener('visibilitychange', onVisible);
      };
  }, [isDataLoaded, reminderSenders]);

  // 离开后消息（本地那条路）：打开页面和切回前台时，给超过等待时长没说话的角色补上
  // 离开期间的消息。云端那条路在 useChatAI 每轮开场维护，见 utils/awayMessage.ts。
  useEffect(() => {
      if (!isDataLoaded) return;
      const run = () => {
          if (document.visibilityState !== 'visible') return;
          void runLocalAwayMessages({
              getCharacters: () => charactersRef.current,
              getApiConfig: () => apiConfigRef.current,
              getUserProfile: () => userProfileRef.current,
              getGroups: () => groupsRef.current,
              getRealtimeConfig: () => realtimeConfigRef.current,
              // 正在见面/通话，以及见面/通话挂起期间都不补离开后消息；
              // 见面挂起后的短时离开提醒走 utils/dateLeaveReminder.ts 的独立计时，不受这里拦截。
              isBusyWith: (charId) => suspendedCallRef.current?.charId === charId
                  || suspendedDateRef.current?.charId === charId
                  || ((activeAppRef.current === AppID.Date || activeAppRef.current === AppID.Call)
                      && activeCharIdScheduleRef.current === charId),
          });
      };
      run();
      document.addEventListener('visibilitychange', run);
      return () => document.removeEventListener('visibilitychange', run);
  }, [isDataLoaded]);

  const updateTheme = async (updates: Partial<OSTheme>) => {
    // The shortcut picker stays open on failure. Publish the choice only
    // after it is durable, so retrying the same app is still possible.
    const savingShortcut = 'homeShortcuts' in updates && Object.keys(updates).length === 1;
    updates = decorationSelection(theme, updates, 'global');
    // 恢复不含桌面坐标布局的旧备份时，让备份里的图标顺序生效，别被本机已有的坐标布局盖住（判断条件见 utils/launcherLayout.ts）
    updates = resetLayoutsForLegacyOrder(updates);
    stopBeautyForThemeChange(updates);
    // 照片组件实例的图：从预设、备份带进来的 data: 先转成令牌（为什么不能像槽位图那样只在写 localStorage 时剥，见 migrateWidgetInstanceImages）。
    // 只在真有要转的值时才 await，平时的组件设置改动照旧同步进 state。
    if (stripInlineThemeWidgetImages(updates) !== updates) updates = await migrateThemeWidgetImages(updates);
    // 外观字体：上传、旧备份、旧预设带来的 data URL 先存进字体库，主题里只记编号。
    // 字体校验不通过时保留 data URL，走下面的旧存法，不让这次设置失败。
    if (typeof updates.customFont === 'string' && updates.customFont.startsWith('data:')) {
        try { updates = { ...updates, customFont: await toSavedFontRef(updates.customFont, '外观字体', '主题') }; }
        catch (e) { console.warn('[updateTheme] 外观字体迁入字体库失败，继续使用旧存法', e); }
    }
    const { wallpaper, lockWallpaper, launcherWidgetImage, launcherWidgets, desktopDecorations, customFont, ...styleUpdates } = updates;
    // Legacy slots are banned — never let them enter state, regardless of caller intent.
    const sanitizedWidgets = launcherWidgets !== undefined
        ? Object.fromEntries(Object.entries(launcherWidgets).filter(([k]) => k !== 'bl' && k !== 'br'))
        : undefined;
    const sanitizedUpdates: Partial<OSTheme> = { ...updates, launcherWidgetImage: undefined };
    if (sanitizedWidgets !== undefined) sanitizedUpdates.launcherWidgets = sanitizedWidgets;
    const newTheme = { ...theme, ...sanitizedUpdates, launcherWidgetImage: undefined };
    if (newTheme.launcherWidgets) {
        const w = { ...newTheme.launcherWidgets };
        delete w['bl'];
        delete w['br'];
        newTheme.launcherWidgets = Object.keys(w).length > 0 ? w : undefined;
    }
    // 壁纸改存 Blob：把指针（令牌）落库并解析成可渲染 url 后再进 state。
    // theme.wallpaper 在内存里始终是能直接喂 CSS 的值（objectURL / http / 渐变），
    // 不是 blobref 令牌。
    if (wallpaper !== undefined) {
        const legacyWallpaper = isLegacyDefaultWallpaper(wallpaper);
        const preserveNostalgia = shouldPreserveLegacyDefaultWallpaper(wallpaper, newTheme.desktopVariant);
        newTheme.wallpaper = await resolveWallpaperStoredValue(wallpaper, preserveNostalgia);
        if (legacyWallpaper && !preserveNostalgia) Object.assign(newTheme, migrateLegacyDefaultPalette(newTheme));
    }
    if ('lockWallpaper' in updates) {
        newTheme.lockWallpaper = await resolveLockWallpaperStoredValue(lockWallpaper);
    }
    if (!savingShortcut) setTheme(newTheme);

    // Legacy single-image asset is permanently banned — always delete, never save.
    await DB.deleteAsset('launcherWidgetImage');

    // Save widget images to IndexedDB (each slot is a separate asset)
    // 值是 blobref 令牌（写端见 apps/Appearance.tsx 的 handleWidgetUpload），一律原样落库。
    // 别按 data: 前缀挑着存——令牌不带这个前缀，挑的结果是这张图只剩 localStorage 一份，
    // 启动时 assets 那份是空的、界面上小组件直接没了。
    if (launcherWidgets !== undefined) {
        for (const slot of LAUNCHER_WIDGET_SLOTS) {
            const val = sanitizedWidgets?.[slot];
            if (val) {
                await DB.saveAsset(`widget_${slot}`, val);
            } else {
                await DB.deleteAsset(`widget_${slot}`);
            }
        }
        // Always purge deprecated slot assets so old data can never resurface.
        await DB.deleteAsset('widget_bl');
        await DB.deleteAsset('widget_br');
    }

    // Save desktop decoration images to IndexedDB
    if (desktopDecorations !== undefined) {
        // 拖装饰滑杆时每帧都走到这里：只读 deco_ 这一类键（整表里有大块语音和歌曲缓存），图片没变的不重写。
        const storedDecos = new Map((await DB.getAssetsByPrefix('deco_')).map(a => [a.id, a.data]));
        const wantedDecos = new Map<string, string>();
        for (const deco of desktopDecorations || []) {
            if (deco.content && deco.content.startsWith('data:') && deco.type === 'image') {
                wantedDecos.set(`deco_${deco.id}`, deco.content);
            }
        }
        for (const key of storedDecos.keys()) {
            if (!wantedDecos.has(key)) await DB.deleteAsset(key);
        }
        for (const [key, data] of wantedDecos) {
            if (storedDecos.get(key) !== data) await DB.saveAsset(key, data);
        }
    }

    // Logic for Font: Differentiate between Data URI (Blob) and URL (Web Font)
    // Use `in` check so an explicit `customFont: undefined` (user-initiated reset)
    // still triggers the reset branch — `customFont !== undefined` would skip it.
    if ('customFont' in updates) {
        if (isSavedFontId(customFont)) {
            // 字体库编号：文件在字体库里，主题（localStorage）只存编号，旧的整份存法清掉。
            await DB.deleteAsset('custom_font_data');
            applyCustomFont(customFont);
        } else if (customFont && customFont.startsWith('data:')) {
            // 旧存法兜底：只在字体库收不下这份文件时才走到这里。
            await DB.saveAsset('custom_font_data', customFont);
            applyCustomFont(customFont);
        } else if (customFont && (customFont.startsWith('http') || customFont.startsWith('https'))) {
            // Web URL: Clear Blob from DB, Apply, Save to LS (via cleanTheme below)
            await DB.deleteAsset('custom_font_data');
            applyCustomFont(customFont);
        } else {
            // Reset
            await DB.deleteAsset('custom_font_data');
            applyCustomFont(undefined);
        }
    }

    // Save lightweight settings to LocalStorage (strip data URIs & blob object URLs)
    // blob: objectURL 是本次会话临时的，重启后失效——不能进 LS，清空让加载路径从 assets 重新解析。
    const lsTheme = { ...stripInlineThemeWidgetImages(newTheme) };
    if (lsTheme.wallpaper && (lsTheme.wallpaper.startsWith('data:') || lsTheme.wallpaper.startsWith('blob:'))) lsTheme.wallpaper = '';
    if (lsTheme.lockWallpaper && (lsTheme.lockWallpaper.startsWith('data:') || lsTheme.lockWallpaper.startsWith('blob:'))) lsTheme.lockWallpaper = undefined;
    // Banned legacy field — never persist.
    lsTheme.launcherWidgetImage = undefined;
    // Strip data URIs and deprecated slots from widgets for LS
    if (lsTheme.launcherWidgets) {
        const cleanWidgets: Record<string, string> = {};
        for (const [k, v] of Object.entries(lsTheme.launcherWidgets)) {
            if (k === 'bl' || k === 'br') continue;
            cleanWidgets[k] = (v && v.startsWith('data:')) ? '' : v;
        }
        lsTheme.launcherWidgets = cleanWidgets;
    }
    // Strip data URIs from desktop decorations for LS
    if (lsTheme.desktopDecorations) {
        lsTheme.desktopDecorations = lsTheme.desktopDecorations.map(d => ({
            ...d,
            content: (d.content && d.content.startsWith('data:') && d.type === 'image') ? '' : d.content
        }));
    }

    // Clear data URI font from LS, keep URL font
    if (lsTheme.customFont && lsTheme.customFont.startsWith('data:')) lsTheme.customFont = '';

    try {
        localStorage.setItem('os_theme', JSON.stringify(lsTheme));
        await localDocuments.flushLocalDocuments();
        if (savingShortcut) setTheme(newTheme);
    } catch (e) {
        if (savingShortcut) throw e;
        // quota 满时静默失败 = 用户这次看着正常、下次启动主题回初始。必须让用户知道。
        console.warn('[updateTheme] 主题写入失败', e);
        addToast('主题保存失败（本地存储空间可能已满），重启后可能会还原', 'error');
    }
  };

  // 方图并入照片组件（utils/launcherSquareImageMigration.ts）。挂在主题变化上而不是逐个入口：启动加载、套用带 dsq 的旧外观预设、
  // 恢复旧备份都只是把带 dsq 的主题写进 state，这里统一接住。迁移会把 dsq 消费掉，迁完不会再触发。
  // 竖屏布局没存过时要按桌面网格上的 App 落盘推出来的布局，取法同 apps/Launcher.tsx 的 gridAppIds（开发用 App 只在开发模式下算）。
  // 两边差一个 App 的话，桌面会把它补进第 0 页的空格，没整理过的横屏跟着竖屏推，整页都会挪位。
  const squareImageMigratingRef = useRef(false);
  useEffect(() => {
      if (!isDataLoaded || !themeLoadedRef.current || squareImageMigratingRef.current || !needsSquareImageMigration(theme)) return;
      const allAppIds = INSTALLED_APPS
          .filter(app => !DEV_ONLY_APP_IDS.has(app.id) || isDevDebugAvailable())
          .map(app => app.id as string);
      const dockIds = resolveDockApps(theme.launcherDockOrder, DOCK_APPS, allAppIds);
      const gridAppIds = allAppIds.filter(id => !dockIds.includes(id));
      const patch = squareImageMigrationPatch(theme, gridAppIds);
      if (!patch) return;
      // updateTheme 里有 await，写进 state 之前主题再变一次会让这里再跑一遍、多出一个照片实例
      squareImageMigratingRef.current = true;
      void updateTheme(patch)
          .catch(e => console.warn('[squareImageMigration] 方图迁移失败，下次启动再试', e))
          .finally(() => { squareImageMigratingRef.current = false; });
      // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDataLoaded, theme.launcherWidgets, theme.launcherImageVisible, theme.launcherLayouts]);

  const updateApiConfig = (updates: Partial<APIConfig>) => {
    const touchedMainConn = 'baseUrl' in updates || 'apiKey' in updates || 'model' in updates || 'apiType' in updates;
    const newConfig = mergeApiConfigUpdate(apiConfigRef.current, updates);
    apiConfigRef.current = newConfig;
    setApiConfig(newConfig);
    localStorage.setItem('os_api_config', JSON.stringify(newConfig));
    bumpApiConfigVersion();
    if (touchedMainConn || 'presetId' in updates || 'emotionApi' in updates || 'stream' in updates || 'temperature' in updates || 'maxTokens' in updates) {
      scheduleAmsgLlmCredentialSync(newConfig);
    }
  };
  const updateRealtimeConfig = (updates: Partial<RealtimeConfig>) => { const newConfig = { ...storedRealtimeConfig, ...updates }; setRealtimeConfig(newConfig); localStorage.setItem('os_realtime_config', JSON.stringify(newConfig)); };

  // Cloud Backup functions
  const updateCloudBackupConfig = (updates: Partial<CloudBackupConfig>) => {
      const newConfig = { ...cloudBackupConfig, ...updates };
      setCloudBackupConfig(newConfig);
      localStorage.setItem('os_cloud_backup_config', JSON.stringify(newConfig));
  };

  // Backup provider router — picks the right client module based on
  // cloudBackupConfig.provider ('github' or 'webdav', defaulting to webdav
  // for back-compat with users who configured before the GitHub option).
  const loadBackupProvider = async () => {
      if (cloudBackupConfig.provider === 'github') {
          return await import('../utils/githubClient');
      }
      return await import('../utils/webdavClient');
  };

  const cloudBackupToWebDAV = async (mode: 'text_only' | 'media_only' | 'full') => {
      const { uploadBackup, cleanupOldBackups } = await loadBackupProvider();
      try {
          setSysOperation({ status: 'processing', message: '正在打包备份数据...', progress: 0 });
          // 个人云备份用于换机恢复，必须保留原后台身份和密钥。不能被文件分享的脱敏偏好剥掉。
          // API 密钥同理：云备份是自己换机用的，不受文件导出那个开关影响。
          const blob = await exportSystem(mode, { userScope: 'all', includeBackendConnection: true, includeApiKeys: true });

          setSysOperation({ status: 'processing', message: '正在上传到云端...', progress: 50 });
          const filename = `Sully_Backup_${mode}_${Date.now()}.zip`;
          try {
              const result = await uploadBackup(cloudBackupConfig, blob, filename, (pct) => {
                  setSysOperation(prev => ({ ...prev, message: `上传中 ${pct}%...`, progress: 50 + pct * 0.45 }));
              });
              if (!result.ok) throw new Error(result.message);
              markBackupDone();
              updateCloudBackupConfig({ lastBackupTime: Date.now(), lastBackupSize: blob.size });
          } finally {
              await releaseBackupBlob(blob).catch(error => console.warn('[backup] 临时文件清理失败', error));
          }

          // Cleanup old backups (keep latest 5)
          await cleanupOldBackups(cloudBackupConfig, 5).catch(() => {});

          setSysOperation({ status: 'idle', message: '', progress: 100 });
          addToast('云端备份完成', 'success');
          // provider / mode 都是代码里写死的枚举；连接地址、账号、错误原文一概不带。
          trackEvent('上传备份到云端', {
              provider: cloudBackupConfig.provider === 'github' ? 'github' : 'webdav',
              mode,
              result: '成功',
          });
      } catch (e: any) {
          const errMsg = e == null ? 'IndexedDB transaction aborted' : formatUnknownError(e, '未知错误');
          console.error('[CloudBackup] 上传备份失败:', e ?? errMsg);
          setSysOperation({ status: 'idle', message: '', progress: 0 });
          addToast(`云端备份失败: ${errMsg}`, 'error');
          trackEvent('上传备份到云端', {
              provider: cloudBackupConfig.provider === 'github' ? 'github' : 'webdav',
              mode,
              result: '失败',
          });
          throw e ?? new Error(errMsg);
      }
  };

  const cloudRestoreFromWebDAV = (file: CloudBackupFile, importOptions?: ImportSystemOptions) => withScreenAwake(async () => {
      const { downloadBackup } = await loadBackupProvider();
      let importing = false;
      try {
          setSysOperation({ status: 'processing', message: '正在从云端下载...', progress: 0 });
          const backup = await downloadBackup(cloudBackupConfig, file, (pct) => {
              setSysOperation(prev => ({ ...prev, message: `下载中 ${pct}%...`, progress: pct * 0.5 }));
          });

          if (!backup) throw new Error('下载失败');

          try {
              setSysOperation({ status: 'processing', message: '正在恢复数据...', progress: 50 });
              // 下载落盘时 blob 就是临时文件本身，直接交给按需读包；只有内存降级时才需要包成 File。
              const zipFile = backup.blob instanceof File
                  ? backup.blob
                  : new File([backup.blob], file.name, { type: 'application/zip' });
              importing = true;
              await importSystem(zipFile, importOptions);
          } finally {
              await backup.dispose();
          }
      } catch (e: any) {
          if (isBackupImportCancelled(e)) {
              setSysOperation({ status: 'idle', message: '', progress: 0 });
              throw e;
          }
          const errMsg = e == null ? 'IndexedDB transaction aborted' : formatUnknownError(e, '未知错误');
          if (!importing) console.error('[CloudBackup] 云端恢复失败:', e ?? errMsg); // 导入阶段的原因已由 importSystem 记下
          setSysOperation({ status: 'idle', message: '', progress: 0 });
          addToast(`云端恢复失败: ${errMsg}`, 'error');
          throw e ?? new Error(errMsg);
      }
  });

  const listCloudBackups = async (): Promise<CloudBackupFile[]> => {
      const { listBackups } = await loadBackupProvider();
      return listBackups(cloudBackupConfig);
  };

  const updateMemoryPalaceConfig = (updates: Partial<MemoryPalaceGlobalConfig>) => {
    const prev = memoryPalaceConfigRef.current;
    const nextLight = 'lightLLM' in updates
      ? (updates.lightLLM ? normalizeDialogueSlot(updates.lightLLM) : { ...defaultMemoryPalaceConfig.lightLLM })
      : prev.lightLLM;
    const newConfig = normalizeMemoryPalaceConfig({
      ...prev,
      ...updates,
      embedding: { ...prev.embedding, ...(updates.embedding || {}) },
      lightLLM: nextLight,
      rerank: { ...prev.rerank, ...(updates.rerank || {}) },
      featureFlags: { ...prev.featureFlags, ...(updates.featureFlags || {}) },
    });
    memoryPalaceConfigRef.current = newConfig;
    setMemoryPalaceConfig(newConfig);
    localStorage.setItem('os_memory_palace_config', JSON.stringify(newConfig));
    bumpApiConfigVersion();
    if ('lightLLM' in updates && JSON.stringify(prev.lightLLM) !== JSON.stringify(newConfig.lightLLM)) {
      scheduleAmsgLlmCredentialSync();
    }
    // 主动消息模板也包含智能语境；切换后刷新已有任务，不能等下次聊天才生效。
    const smartFlags = ['recallRouter', 'interactionAdaptation', 'deepEngagement'] as const;
    if (smartFlags.some(key => !!prev.featureFlags?.[key] !== !!newConfig.featureFlags?.[key])) {
      markAmsgStateDirtyForAll({ characters, userProfile, groups, realtimeConfig });
    }
  };

  const updateRemoteVectorConfig = (updates: Partial<typeof defaultRemoteVectorConfig>) => {
    const newConfig = { ...remoteVectorConfig, ...updates };
    setRemoteVectorConfig(newConfig);
    localStorage.setItem('os_remote_vector_config', JSON.stringify(newConfig));
  };
  const saveModels = (models: string[]) => {
      const safeModels = normalizeModelIds(models);
      setAvailableModels(safeModels);
      localStorage.setItem('os_available_models', JSON.stringify(safeModels));
  };
  const addApiPreset = (name: string, config: APIConfig, group?: string): ApiPreset => {
    const created = normalizeApiPreset({ id: crypto.randomUUID(), name, config, group: group?.trim() });
    const nextPresets = [...apiPresetsRef.current, created];
    apiPresetsRef.current = nextPresets;
    localStorage.setItem('os_api_presets', JSON.stringify(nextPresets));
    setApiPresets(nextPresets);
    bumpApiConfigVersion();
    return created;
  };
  const updateApiPreset = (id: string, name: string, config: APIConfig, group?: string) => {
    const existing = apiPresetsRef.current.find(p => p.id === id);
    if (!existing) return;
    const targetPreset = normalizeApiPreset({
      ...existing,
      name,
      config,
      group: group === undefined ? existing.group : group.trim(),
    });
    const nextPresets = apiPresetsRef.current.map(p => (p.id === id ? targetPreset : p));
    apiPresetsRef.current = nextPresets;
    localStorage.setItem('os_api_presets', JSON.stringify(nextPresets));
    setApiPresets(nextPresets);

    const freshSlot = slotFromPreset(targetPreset);

    // 同步刷新全局 apiConfig（主对话、识图、情绪、心象翻译）中引用了该预设的内联快照
    const prevApi = apiConfigRef.current;
    let apiChanged = false;
    let nextApi: APIConfig = { ...prevApi };
    if (isSlotActivelyBoundToPreset(prevApi, id)) {
      nextApi = { ...nextApi, ...freshSlot };
      apiChanged = true;
    }
    if (prevApi.visionApi && isSlotActivelyBoundToPreset(prevApi.visionApi, id)) {
      nextApi = { ...nextApi, visionApi: { ...prevApi.visionApi, ...freshSlot, enabled: prevApi.visionApi.enabled } };
      apiChanged = true;
    }
    if (prevApi.emotionApi && isSlotActivelyBoundToPreset(prevApi.emotionApi, id)) {
      nextApi = { ...nextApi, emotionApi: freshSlot };
      apiChanged = true;
    }
    for (const key of ['companionDialogueApi', 'companionQuickApi'] as const) {
      if (prevApi[key] && isSlotActivelyBoundToPreset(prevApi[key], id)) {
        nextApi[key] = freshSlot;
        apiChanged = true;
      }
    }
    if (prevApi.thinkingTranslationApi && isSlotActivelyBoundToPreset(prevApi.thinkingTranslationApi, id)) {
      nextApi = { ...nextApi, thinkingTranslationApi: freshSlot };
      apiChanged = true;
    }
    if (apiChanged) {
      const normalizedApi = normalizeApiConfig(nextApi);
      apiConfigRef.current = normalizedApi;
      localStorage.setItem('os_api_config', JSON.stringify(normalizedApi));
      setApiConfig(normalizedApi);
    }

    // 同步刷新记忆宫殿副 API 中引用了该预设的内联快照
    const prevMp = memoryPalaceConfigRef.current;
    if (isSlotActivelyBoundToPreset(prevMp.lightLLM, id)) {
      const nextMp = normalizeMemoryPalaceConfig({ ...prevMp, lightLLM: freshSlot });
      memoryPalaceConfigRef.current = nextMp;
      localStorage.setItem('os_memory_palace_config', JSON.stringify(nextMp));
      setMemoryPalaceConfig(nextMp);
    }

    bumpApiConfigVersion();
    void import('../utils/desktopPet/preset').then(m=>m.refreshPetPreset(id, targetPreset.config)).catch(()=>addToast('随行桌宠的预设快照更新失败，请重试','error'));
    void refreshPresetSnapshotsEverywhere(targetPreset).then(({ updatedCurrentCharacters }) => {
      if (updatedCurrentCharacters) setCharacters(updatedCurrentCharacters);
      scheduleAmsgLlmCredentialSync();
    }).catch(() => {
      scheduleAmsgLlmCredentialSync();
    });
  };
  const removeApiPreset = (id: string) => {
    const nextPresets = apiPresetsRef.current.filter(p => p.id !== id);
    apiPresetsRef.current = nextPresets;
    localStorage.setItem('os_api_presets', JSON.stringify(nextPresets));
    setApiPresets(nextPresets);
    bumpApiConfigVersion();
    scheduleAmsgLlmCredentialSync();
  };
  const savePresets = (presets: ApiPreset[]) => {
    const normalized = presets.map(normalizeApiPreset);
    apiPresetsRef.current = normalized;
    setApiPresets(normalized);
    localStorage.setItem('os_api_presets', JSON.stringify(normalized));
    bumpApiConfigVersion();
  };
  const addCharacter = async () => {
    const name = DEFAULT_CHARACTER_NAME;
    // 默认开启 emotionConfig.enabled，让"开日程 = 开情绪"这条隐含约定对新角色也成立。
    // 真正的闸门是 (isScheduleFeatureOn && emotionConfig.enabled)，schedule 没开
    // 时副 API 不会触发，所以这里默认 true 安全。
    // 注意：memoryPalaceEnabled 不在这里默认开 —— 那是用户在记忆宫殿 App 显式 opt-in
    // 的功能，自动开会替用户决策。
    const newChar: CharacterProfile = {
      id: `char-${Date.now()}`,
      name,
      avatar: generateAvatar(name),
      description: '',
      systemPrompt: '',
      memories: [],
      contextLimit: DEFAULT_MANUAL_CONTEXT_LIMIT,
      contextRangeMode: 'manual',
      contextRangePolicyVersion: CONTEXT_RANGE_POLICY_VERSION,
      emotionConfig: { enabled: true },
    };
    setCharacters(prev => [...prev, newChar]);
    setActiveCharacterId(newChar.id);
    await DB.saveCharacter(newChar);
    return newChar;
  };
  const updateCharacter = (id: string, updates: Partial<CharacterProfile> | ((prev: CharacterProfile) => Partial<CharacterProfile>)): Promise<void> => {
    // 合并后的角色只能在 setState 的更新函数里拿到，而它可能排到下次渲染才执行；写库的 promise 由它交出来。
    const saved = deferred<void>();
    if (typeof updates !== 'function' && Object.keys(updates).some(key => ['chatAppearance','chatFineTune','bubbleStyle','chatBackground','chromeCustomCss','chatSound','chatSoundBound','chatDecorationCssIsolated'].includes(key))) stopBeautyUsage('chat:' + id);
    setCharacters(prev => {
      const updated = prev.map(c => {
        if (c.id !== id) return c;
        const merged = normalizeCharacterImpression({ ...c, ...decorationSelection(c, typeof updates === 'function' ? updates(c) : updates, 'character') });
        // 改名时自动生成的字母头像跟着新名字变，用户上传的头像不动
        const avatar = avatarAfterRename(c, merged);
        return avatar === merged.avatar ? merged : { ...merged, avatar };
      });
      const target = updated.find(c => c.id === id);
      if (target) {
        const before = prev.find(c => c.id === id);
        // 落库成功后给 amsg2 云端快照打脏：改人设 / 改记忆 / 面板取消任务等所有落库路径都
        // 汇到这里，不打的话云端 fire_pack 停在上一轮聊天，角色到点拿旧世界说话。
        // markDirty 内部自带「没开 2.0 / 没挂 AI 任务就 return」的门，普通角色零成本。
        const write = DB.saveCharacter(target);
        saved.resolve(write);
        write.then(() => {
          void processHomeMemoryAfterSave(before, target, memoryPalaceConfigRef.current, apiConfig, userProfile?.name || '').catch(error => {
            console.error('[Home3D MemoryPalace] 后台处理失败', error);
            addToast('家园记忆整理失败', 'error');
          });
          if (before?.memoryPalaceEnabled && !target.memoryPalaceEnabled) dropCloudMemoryWork(id);
          markAmsgStateDirty({ char: target, userProfile, groups, realtimeConfig });
          const oldHomeEvents=new Map(homeRecords(before?.home3D).map(record=>[record.id,record]));
          const nextHomeEvents=homeRecords(target.home3D);
          const nextHomeIds=new Set(nextHomeEvents.map(record=>record.id));
          const changedHomeEvents=[
            ...nextHomeEvents.filter(record=>JSON.stringify(record)!==JSON.stringify(oldHomeEvents.get(record.id))),
            ...[...oldHomeEvents.values()].filter(record=>!nextHomeIds.has(record.id)),
          ];
          for(const participantId of homeSharedRecipients(changedHomeEvents)){
            if(participantId===target.id)continue;
            void DB.getCharacter(participantId).then(participant=>{
              if(participant)markAmsgStateDirty({char:participant,userProfile,groups,realtimeConfig});
            }).catch(error=>console.warn('[Home3D] 共享经历快照刷新失败',error));
          }
          // 思考过程展示开关决定定时任务带不带思考参数（冻在远端任务行上），变了也要刷一遍。
          // 情绪开关决定定时任务带不带 emotion 引用，变了同样要刷。
          if (JSON.stringify(before?.dialogueApi) !== JSON.stringify(target.dialogueApi)
            || !!before?.showThinkingChain !== !!target.showThinkingChain
            || !!before?.emotionConfig?.enabled !== !!target.emotionConfig?.enabled) {
            // Fresh snapshot also distinguishes consecutive role-only changes during an upload.
            syncAmsgLlmCredentials({ ...apiConfig });
          }
          // 时区和名字是另一条路：它们冻在远端任务行里，fire_pack 刷新盖不到。
          // 上游按任务行的 tzId 推进循环任务的下次触发时刻；fixed 模式的推送标题也直接
          // 读任务行的 contactName。只刷真的变了的那几项，别搭别的操作的便车。
          const timeZone = resolveCharTimeZone(before) !== resolveCharTimeZone(target);
          const contactName = !!before && before.name !== target.name;
          if (timeZone || contactName) {
            ActiveMsgClient.refreshCharPendingTaskRow(target, { timeZone, contactName }).catch((error) => {
              console.warn('[amsg2] 角色资料变更后刷新远端任务行失败', target.id, error);
            });
          }
        }, () => { /* 写库失败由下面的 reportSaveFailure 提示 */ }).catch(error => console.error('[updateCharacter] 保存后的同步处理失败', error));
      } else {
        saved.resolve();
      }
      return updated;
    });
    return reportSaveFailure(saved.promise, '角色资料保存失败');
  };
  const saveLive2DAction = async (charId: string, assetId: string, action: CompanionCustomAction) => {
    await DB.saveLive2DAction(charId, assetId, action);
    setCharacters(previous => previous.map(character => character.id === charId
      ? { ...character, ...saveCompanionCustomAction(character, assetId, action) } : character));
  };
  const deleteCharacter = async (id: string, options?: { force?: boolean }): Promise<DeleteCharacterResult> => {
    const target = characters.find(c => c.id === id);
    const retirement = target ? await retireCloudCharacter(target) : { status: 'skipped' as const };
    const managed = retirement.status === 'accepted' || retirement.status === 'failed';
    if (retirement.status === 'failed' && !options?.force) return { status: 'cloud-cleanup-failed' };
    // 新 Worker 在接受删除前先阻止旧请求写回；旧 Worker 保留有限兼容路径。
    // 主动消息 2.0 的任务活在用户自己的 worker 上，不随本地角色删除消失：留着的话
    // 到点照样跑一整轮生成 + 推送，用户会收到一个已经删掉的角色发来的消息（还每次
    // 真烧一轮 LLM）。本地记录一删就再没有 uuid 可取消，所以必须赶在删除之前清。
    // 新协议按云端归属处理，不以本地有没有排过任务决定是否清理。
    const localTaskUuids = (target?.activeMsg2Config?.tasks ?? [])
      .map(t => t.taskUuid);

    // 云端善后挡在本地删除**前面**：早前丢后台跑的版本在断网 / 秒关 App 时根本跑不完，
    // 任务残留下来，之后「已删角色」的推送还会弹出来。名下真有任务（本地清单有、或远端
    // 查得到）的角色才付这次等待，清不掉就先不删本地、把选择权交回给调用方；
    // 从没配过 2.0 或没填 worker 地址的角色一个请求都不发，路径跟原来一样快。
    if (!managed && !options?.force && charMayHaveCloudState(target)) {
      let workerConfigured = false;
      try {
        workerConfigured = isAmsg2WorkerActive(await ActiveMsgStore.getGlobalConfig());
      } catch { /* 配置读不到按没配处理，与 purgeCharCloudState 同口径 */ }

      if (workerConfigured) {
        // 有没有任务以远端清单优先（cancelAllTasksForChar 内部先查远端、查不到才退回
        // 本地清单）——只看本地会漏掉排程记录丢失的幽灵任务。
        let hadTasks = localTaskUuids.length > 0;
        let cleanupFailed = false;
        try {
          const { targets, failed } = await ActiveMsgClient.cancelAllTasksForChar(id, localTaskUuids);
          hadTasks = hadTasks || targets.length > 0;
          cleanupFailed = failed.size > 0;
        } catch (err) {
          console.warn('[deleteCharacter] 远端主动消息任务清理失败', err);
          cleanupFailed = true;
        }

        if (hadTasks) {
          if (!cleanupFailed) {
            // 任务取消掉了，云端还留着这个角色的 client_state —— 那里面是完整的角色系统
            // 提示词加最近 30 条对话原文（fire_pack）。删除确认框写的是「记忆将被清空」，
            // 那就得连云端那份一起清，不然聊天记录会一直躺在 D1 里、每删一个角色再堆一份。
            const cloudCleanup = await purgeCharCloudState(target);
            if (cloudCleanup.status === 'failed') {
              console.warn('[deleteCharacter] 云端状态清理失败', cloudCleanup.error);
              cleanupFailed = true;
            }
          }
          if (cleanupFailed) {
            // 云端没清干净：本地先不删。调用方（角色 App）负责弹「重试 / 仍然删除」。
            return { status: 'cloud-cleanup-failed' };
          }
        } else {
          // 名下没有任务：不会再有推送，client_state 清理维持旧节奏丢后台，不挡删除。
          void (async () => {
            const cloudCleanup = await purgeCharCloudState(target);
            if (cloudCleanup.status === 'failed') {
              console.warn('[deleteCharacter] 云端状态清理失败（角色照常删除）', cloudCleanup.error);
              addToast('TA 在云端的聊天上下文清除失败，可前往「设置 → 主动消息 2.0 → 云端数据管理」检查', 'error');
            }
          })();
        }
      }
    } else if (!managed && options?.force && charMayHaveCloudState(target)) {
      // 「仍然删除」放行后仍旧尽力清一次：能清掉多少算多少，失败只提示、不再拦。
      void (async () => {
        try {
          if (!isAmsg2WorkerActive(await ActiveMsgStore.getGlobalConfig().catch(() => null))) return;
          if (localTaskUuids.length > 0) {
            const { failed } = await ActiveMsgClient.cancelAllTasksForChar(id, localTaskUuids);
            if (failed.size > 0) {
              addToast(`TA 有 ${failed.size} 个主动消息任务未能在远端取消，可能仍会按时推送，可前往「设置 → 主动消息 2.0 → 云端数据管理」检查`, 'error');
            }
          }
          const cloudCleanup = await purgeCharCloudState(target);
          if (cloudCleanup.status === 'failed') {
            console.warn('[deleteCharacter] 云端状态清理失败（角色照常删除）', cloudCleanup.error);
            addToast('TA 在云端的聊天上下文清除失败，可前往「设置 → 主动消息 2.0 → 云端数据管理」检查', 'error');
          }
        } catch (err) {
          console.warn('[deleteCharacter] 远端主动消息任务清理失败', err);
          addToast('TA 的主动消息任务未能在远端取消，可能仍会按时推送，请检查 Worker 连接', 'error');
        }
      })();
    }

    VRScheduler.stop?.(id);
    setCharacters(prev => { const remaining = prev.filter(c => c.id !== id); if (remaining.length > 0 && activeCharacterId === id) { setActiveCharacterId(remaining[0].id); } return remaining; });
    await DB.deleteCharacter(id);
    // 没配主动消息 2.0 时上面不会清理，而本机生成、还没看的梦也存在那里。没有在飞的代跑就不发请求；上面清过的再调一次是空跑。
    void import('../utils/cloudGen/registry').then(m => m.purgeCloudGenJobsForChar(id))
        .catch(err => console.warn('[deleteCharacter] 还没看的生成结果清理失败（不影响角色删除）', err));
    // 表情分类不随角色级联删除会留下「幽灵专属包」：单聊面板被可见性过滤掉（删不掉），
    // 群聊面板/提示词却还能看到。删完角色顺手按剩余角色清一次残留（详见 DB.cleanupEmojiResidue）。
    try {
        const remainingIds = characters.filter(c => c.id !== id).map(c => c.id);
        const report = await DB.cleanupEmojiResidue(remainingIds);
        if (report.removedCategories.length > 0) {
            addToast(`已连带清理 TA 的专属表情分类：${report.removedCategories.map(c => `「${c.name}」`).join('')}`, 'info');
        }
    } catch (err) {
        console.warn('[deleteCharacter] 表情包残留清理失败（不影响角色删除）', err);
    }
    return { status: 'deleted', cloudPending: retirement.status === 'accepted' && !retirement.completed, cloudUnconfirmed: retirement.status === 'failed' };
  };

  // 角色分组方法（神经链接"文件夹"）
  const createCharacterGroup = async (name: string): Promise<CharacterGroup | null> => {
      const trimmed = name.trim();
      if (!trimmed) return null;
      const newGroup: CharacterGroup = { id: `cgroup-${Date.now()}`, name: trimmed, createdAt: Date.now() };
      await DB.saveCharacterGroup(newGroup);
      setCharacterGroups(prev => [...prev, newGroup]);
      return newGroup;
  };

  const renameCharacterGroup = (id: string, name: string): Promise<void> => {
      const trimmed = name.trim();
      if (!trimmed) return Promise.resolve();
      const renamed = deferred<CharacterGroup | undefined>();
      setCharacterGroups(prev => {
          const updated = prev.map(g => g.id === id ? { ...g, name: trimmed } : g);
          renamed.resolve(updated.find(g => g.id === id));
          return updated;
      });
      return reportSaveFailure(renamed.promise.then(target => target && DB.saveCharacterGroup(target)), '分组改名保存失败');
  };

  // 删分组 = 组内角色回落「未分组」+ 删分组定义本身，角色不受影响。
  // 角色先落库再删分组：角色没存成功时分组还在，不会留下指向已删分组的角色。
  const deleteCharacterGroup = (id: string): Promise<void> => {
      const moved = deferred<CharacterProfile[]>();
      setCharacters(prev => {
          const changed: CharacterProfile[] = [];
          const next = prev.map(c => {
              if (c.groupId !== id) return c;
              const ungrouped = { ...c, groupId: undefined };
              changed.push(ungrouped);
              return ungrouped;
          });
          moved.resolve(changed);
          return next;
      });
      return reportSaveFailure(moved.promise.then(async changed => {
          await Promise.all(changed.map(c => DB.saveCharacter(c)));
          await DB.deleteCharacterGroup(id);
          setCharacterGroups(prev => prev.filter(g => g.id !== id));
      }), '删除分组失败');
  };

  // Group Methods

  // 群的名字和成员名单都会进每个成员的 fire_pack（角色知道自己在哪些群、群里都有谁），
  // 群一变就要让受影响的成员各刷一次云端快照，否则角色到点还按旧群名 / 旧成员说话。
  // nextGroups 传变更后的完整 groups 列表：markDirty 存的是快照，拿旧列表等于没改。
  const markGroupMembersDirty = (memberIds: string[], nextGroups: GroupProfile[]) => {
      for (const memberId of new Set(memberIds)) {
          const member = characters.find(c => c.id === memberId);
          if (member) markAmsgStateDirty({ char: member, userProfile, groups: nextGroups, realtimeConfig });
      }
  };

  const createGroup = async (name: string, members: string[], npcs?: GroupNpc[]) => {
      const newGroup: GroupProfile = {
          id: `group-${Date.now()}`,
          name,
          members,
          avatar: generateAvatar(name),
          createdAt: Date.now(),
          ...(npcs?.length ? { npcs } : {}),
      };
      await DB.saveGroup(newGroup);
      setGroups(prev => [...prev, newGroup]);
      markGroupMembersDirty(newGroup.members, [...groups, newGroup]);
  };

  const updateGroup: OSContextType['updateGroup'] = async (id, updates) => {
      const before = groupsRef.current.find(g => g.id === id);
      // 底稿取库里最新那份：调用方可能等过一次模型请求，期间群改了名、换了成员或已经解散。
      const updated = await DB.updateGroup(id, updates);
      if (!updated) return undefined;
      setGroups(prev => prev.map(g => g.id === id ? updated : g));
      // 老成员也要打脏：被移出群的角色，他那份快照里的群名单同样得把这个群去掉。
      markGroupMembersDirty(
          [...(before?.members ?? []), ...updated.members],
          groupsRef.current.map(g => g.id === id ? updated : g),
      );
      return updated;
  };

  const deleteGroup = async (id: string) => {
      const removed = groups.find(g => g.id === id);
      await DB.deleteGroup(id);
      setGroups(prev => prev.filter(g => g.id !== id));
      if (removed) markGroupMembersDirty(removed.members, groups.filter(g => g.id !== id));
  };

  // Worldbook Methods
  const addWorldbook = async (wb: Worldbook) => {
      await DB.saveWorldbook(wb);
      setWorldbooks(prev => [...prev, wb]);
  };

  const mutateWorldbooks = async (ids: string[], updates: Partial<Worldbook> | null) => {
      applyWorldbookMutation(ids, updates, await DB.mutateWorldbooks(ids, updates));
  };

  /** DB.mutateWorldbooks 提交之后：世界书和角色挂载的内存跟上，改到挂载的角色给云端快照打脏。自定义 App 撤销词条时也走这里。 */
  const applyWorldbookMutation = (ids: string[], updates: Partial<Worldbook> | null, result: { books: Worldbook[]; characters: CharacterProfile[] }) => {
      const removed = new Set(ids);
      const replacements = new Map(result.books.map(book => [book.id, book]));
      setWorldbooks(prev => updates === null
          ? prev.filter(book => !removed.has(book.id))
          : prev.map(book => replacements.get(book.id) || book));
      applyMountedWorldbooks(result.characters);
  };

  /** 事务里改过挂载的角色：内存里只换 mountedWorldbooks（之后整份存回去也带着新挂载），云端快照打脏。 */
  const applyMountedWorldbooks = (changed: CharacterProfile[]) => {
      if (!changed.length) return;
      setCharacters(prev => mergeMountedWorldbooks(prev, changed));
      changed.forEach(char => markAmsgStateDirty({ char, userProfile: userProfileRef.current, groups: groupsRef.current, realtimeConfig: realtimeConfigRef.current }));
  };

  const updateWorldbooks = (ids: string[], updates: Partial<Worldbook>) => mutateWorldbooks(ids, updates);
  const deleteWorldbooks = (ids: string[]) => mutateWorldbooks(ids, null);
  const updateWorldbook = (id: string, updates: Partial<Worldbook>) => updateWorldbooks([id], updates);
  const deleteWorldbook = async (id: string) => {
      await deleteWorldbooks([id]);
      addToast('世界书已删除 (同步移除角色挂载)', 'success');
  };

  // 自定义 App 写进或撤掉了数据（utils/customApps/writes.ts）。库已经写好，这里只让内存跟上并补上连带，
  // 和用户自己在各功能里做同一件事时走同一段逻辑。撤销发生在应用管理里，那时没有 App 在跑，所以不能靠某个页面。
  const onCustomAppDataChanged = (change: CustomAppDataChange) => {
      switch (change.kind) {
          // worldbook.character 在同一个事务里挂给了角色，内存里的挂载跟上
          case 'worldbook.added':
              setWorldbooks(prev => prev.some(book => book.id === change.book.id) ? prev : [...prev, change.book]);
              applyMountedWorldbooks(change.characters ?? []);
              return;
          case 'worldbook.removed':
              applyWorldbookMutation([change.id], null, { books: [], characters: change.characters });
              return;
          // 经 updateCharacter 并进内存再存一次：存库、云端快照打脏、家园记忆这些连带和神经链接里改记忆是同一条路。
          // 只按 id 增删这一条，内存里那份比库里新的其它改动不受影响。
          case 'memory.added':
              warnOnSaveFailure(updateCharacter(change.charId, prev => ({ memories: (prev.memories || []).some(memory => memory.id === change.memory.id) ? prev.memories : [...(prev.memories || []), change.memory] })), '[CustomApp] 记忆同步到内存后再存失败');
              return;
          case 'memory.removed':
              warnOnSaveFailure(updateCharacter(change.charId, prev => ({ memories: (prev.memories || []).filter(memory => memory.id !== change.memoryId) })), '[CustomApp] 记忆同步到内存后再存失败');
              return;
          // 银行流水和生活记录会进各角色的生活记录摘要，同生活记录页记一笔后的处理
          case 'bank':
          case 'life':
              markAmsgStateDirtyForAll({ characters: charactersRef.current, userProfile: userProfileRef.current, groups: groupsRef.current, realtimeConfig: realtimeConfigRef.current });
              return;
          // 纪念日没有常驻内存的状态，时光契约和桌面组件听 time-contract-changed（writes.ts 已经发过）
          case 'anniversary':
              return;
      }
  };
  const onCustomAppDataChangedRef = useRef(onCustomAppDataChanged);
  onCustomAppDataChangedRef.current = onCustomAppDataChanged;
  useEffect(() => {
      const handler = (event: Event) => onCustomAppDataChangedRef.current((event as CustomEvent<CustomAppDataChange>).detail);
      window.addEventListener(CUSTOM_APP_DATA_CHANGED_EVENT, handler);
      return () => window.removeEventListener(CUSTOM_APP_DATA_CHANGED_EVENT, handler);
  }, []);

  // Novel Methods (New)
  const addNovel = async (novel: NovelBook) => {
      await DB.saveNovel(novel);
      setNovels(prev => [novel, ...prev]);
  };

  const updateNovel = async (id: string, updates: NovelUpdate) => {
      const updated = await DB.updateNovel(id, updates);
      setNovels(prev => prev.map(n => n.id === id ? updated : n));
  };

  const deleteNovel = async (id: string) => {
      setNovels(prev => prev.filter(n => n.id !== id));
      await DB.deleteNovel(id);
  };

  // Song Methods
  const addSong = async (song: SongSheet) => {
      setSongs(prev => [song, ...prev]);
      await DB.saveSong(song);
  };

  const updateSong: OSContextType['updateSong'] = async (id, updates) => {
      const updated = await DB.updateSong(id, updates);
      if (updated) setSongs(prev => prev.map(s => s.id === id ? updated : s));
  };

  const deleteSong = async (id: string) => {
      setSongs(prev => prev.filter(s => s.id !== id));
      await DB.deleteSong(id);
  };

  const updateUserProfile = (updates: Partial<UserProfile> | ((prev: UserProfile) => Partial<UserProfile>)): Promise<void> => {
       // 启动时没读到库里的资料，内存里是默认资料；这时合并写回会整份盖掉人设和专属头像，只能拒绝。
       if (userProfileReadFailedRef.current) {
           return reportSaveFailure(Promise.reject(new Error('用户资料读取失败，暂时无法保存')), '用户资料读取失败，请重新打开应用后再修改');
       }
       const saved = deferred<void>();
       setUserProfile(prev => {
           const patch = typeof updates === 'function' ? updates(prev) : updates;
           const merged = { ...prev, ...patch };
           // 改名时自动生成的字母头像跟着新名字变，用户上传的头像不动
           const next = { ...merged, avatar: avatarAfterRename(prev, merged) };
          // 用户资料是所有角色共享的素材（名字、人设直接烤进 fire_pack 模板），改完不打脏的话
          // 角色到点还按旧名字叫你。仿表情库：逐个打脏，没开 2.0 的角色被 markDirty 的门筛掉。
          const write = DB.saveUserProfile(next);
          saved.resolve(write);
          write.then(() => {
              markAmsgStateDirtyForAll({ characters, userProfile: next, groups, realtimeConfig });
          }, () => { /* 写库失败由 reportSaveFailure 提示 */ });
          return next;
      });
      return reportSaveFailure(saved.promise, '用户资料保存失败');
  };
  const addCustomTheme = async (theme: ChatTheme) => { setCustomThemes(prev => { const exists = prev.find(t => t.id === theme.id); if (exists) return prev.map(t => t.id === theme.id ? theme : t); return [...prev, theme]; }); await DB.saveTheme(theme); };
  const removeCustomTheme = async (id: string) => { setCustomThemes(prev => prev.filter(t => t.id !== id)); await DB.deleteTheme(id); };
  const setCustomIcon = async (appId: string, iconUrl: string | undefined) => {
      stopBeautyUsage('appearance');
      // Explicit edits (including removing the icon) opt out of this one-time backfill.
      if (appId === AppID.FriendFeed) await DB.saveAsset(SULLY_BIBI_UPGRADE_KEY, '1');
      const stored = iconUrl?.startsWith('data:') ? await migrateDataUrlToRef(iconUrl) : iconUrl;
      setCustomIcons(prev => {
          const next = { ...prev };
          if (stored) next[appId] = stored;
          else delete next[appId];
          return next;
      });
      if (stored) await DB.saveAsset(`icon_${appId}`, stored);
      else await DB.deleteAsset(`icon_${appId}`);
  };
  // 整段的输出上限说明换成一句短的：提示条停三秒读不完，完整说明在「查看报错」
  const addToast = useCallback((rawMessage: string, type: Toast['type'] = 'info') => { const message = shortenOutputLimitText(rawMessage); const id = Date.now().toString(); setToasts(prev => [...prev, { id, message, type }]); setTimeout(() => { setToasts(prev => prev.filter(t => t.id !== id)); }, 3000); }, [setToasts]);
  useEffect(() => {
      const warn = () => addToast('部分本地数据保存失败，请先备份。原因见「查看报错」。', 'error');
      window.addEventListener(LOCAL_WRITE_ERROR, warn);
      return () => window.removeEventListener(LOCAL_WRITE_ERROR, warn);
  }, [addToast]);
  // 写库失败只提示一次：接住失败的调用方给它自己更具体的提示；没人接住时，未处理拒绝由全局处理器
  // 弹这句通用提示（见 utils/saveFailureNotice.ts），两边不会同时出现，也不进「查看报错」。
  const reportSaveFailure = <T,>(write: Promise<T>, message: string): Promise<T> =>
      write.catch(error => { throw markSaveFailure(error, message); });
  // 只读 ref 和 store 的 setter，引用保持不变。
  const showError = useCallback((title: string, details: string, endpoint?: {baseUrl:string; model:string}) => {
      // 用户没同意向模型服务商发送内容：照常说明这次为什么没做成，不附接口排查建议，也不进「查看报错」
      if (mentionsProviderConsentDeclined(details)) {
          setErrorDialog({ title, details });
          return;
      }
      const explicitStatus = Number(details.match(/(?:API Error|HTTP)\s+(\d{3})/i)?.[1]);
      const inferredStatus = explicitStatus
          || (/^API Error\b/i.test(details)
              ? (/authentication_error|invalid[_ ]api[_ ]key|unauthorized/i.test(details) ? 401
                  : /insufficient[_ ](?:quota|balance)|余额不足/i.test(details) ? 402
                  : /rate[_ -]?limit|too many requests/i.test(details) ? 429
                  : /overloaded/i.test(details) ? 529
                  : 502)
              : 0);
      const route = endpoint && requestErrorAdvice(errorRoutes.current, endpoint.baseUrl, '', inferredStatus || 0, details, endpoint.model);
      const resolvedAdvice = textErrorAdvice(title, details, IS_PACKAGED_APP) ?? route;
      setErrorDialog({ title, details, advice: resolvedAdvice });

      // 弹窗关闭后用户在顶部「报错自检」和设置底部仍可回看与一键复制（例如 HTTP 200 返回 HTML/无效 JSON 等未走网络报错的故障）
      const ambient = getApiCallAmbientContext();
      const firstLine = redactRelayTokensInText(String(details || '').split(/\r?\n/)[0]?.trim() || title);
      const dialogLog = buildConsoleErrorSystemLog({
          message: `[${title}] ${firstLine}`,
          stacks: details.includes('\n') ? details : undefined,
          ambientMeta: ambient,
          advice: resolvedAdvice,
          silent: true,
      });
      const coreMsg = firstLine.replace(/^(?:API Error(?:\s+\d{3})?|HTTP\s+\d{3})\s*[:：·-]?\s*/i, '').trim();
      setSystemLogs(prev => {
          const top = prev[0];
          if (top && Date.now() - top.timestamp < 1500) {
              if (inferredStatus && top.context?.httpStatus === inferredStatus) return prev;
              const needle = (coreMsg || firstLine).slice(0, 40);
              if (needle && (top.message.includes(needle) || top.detail?.includes(needle))) return prev;
          }
          return [dialogLog, ...prev.slice(0, 49)];
      });

      // showError 是分发型入口，title 由调用方传。这里写显式白名单：
      // 只有下面这两个写死的 title 会上报，其它（含以后新加的）一律不发，
      // 也绝不把 title 原样透传出去（免得哪天有人往里塞 URL 或报错原文）。
      if (title === '导入失败') trackEvent('弹出报错详情弹窗', { 报错来源: '导入失败' });
      else if (title === '云端恢复失败') trackEvent('弹出报错详情弹窗', { 报错来源: '云端恢复失败' });
  }, [setErrorDialog, setSystemLogs]);
  const dismissError = useCallback(() => { setErrorDialog(null); }, [setErrorDialog]);

  // --- APPEARANCE PRESETS ---
  const saveAppearancePreset = async (name: string, themeOverride?: OSTheme) => {
      // theme.wallpaper 在内存里是 blob: objectURL（会话临时），不能存进预设。
      // 换成 assets 'wallpaper' 里的持久指针（blobref 令牌 / http / 渐变）。
      const presetTheme: OSTheme = await migrateThemeWidgetImages({ ...(themeOverride || theme) });
      if (presetTheme.wallpaper && presetTheme.wallpaper.startsWith('blob:')) {
          presetTheme.wallpaper = (await DB.getAsset('wallpaper')) || '';
      }
      if (presetTheme.lockWallpaper?.startsWith('blob:')) {
          presetTheme.lockWallpaper = (await DB.getAsset('lock_wallpaper')) || undefined;
      }
      const preset: AppearancePreset = {
          id: `ap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name,
          createdAt: Date.now(),
          theme: presetTheme,
          customIcons: Object.keys(customIcons).length > 0 ? { ...customIcons } : undefined,
          chatThemes: customThemes.length > 0 ? [...customThemes] : undefined,
      };
      setAppearancePresets(prev => [preset, ...prev]);
      await DB.saveAsset(`appearance_preset_${preset.id}`, JSON.stringify(preset));
      await DB.saveAsset(`decoration_origin_${preset.id}`, JSON.stringify({kind:'self'}));
      addToast(`外观预设「${name}」已保存`, 'success');
  };

  const applyAppearancePreset = async (id: string, selection: BeautyShareSelection = {}) => {
      const builtin = isBuiltinAppearance(id);
      const source = builtin ? await readBuiltinAppearance(id, theme) : appearancePresets.find(p => p.id === id);
      if (!source) throw new Error('外观预设不存在，请重新导入');
      // 取消勾选的部分保留本机现有的，本机的自制组件模板不会被删（mergeAppliedTheme）。
      // 图标和气泡不在主题里，没勾就整项跳过。
      // 预设里的 App 自带组件照预设原样恢复，只清掉没主人的（App 卸载了、不再登记这个组件）。外来预设进本机时已经去掉了这类组件。
      // 已装列表读不出来时不知道谁没主人，都留着：认不出的条目不画，保存布局时原样带回
      const installedApps = await loadInstalledCustomApps().catch(() => null);
      const keepAppWidget = installedApps ? customAppWidgetKeeper(installedApps) : () => true;
      const preset: AppearancePreset = {
          ...source,
          theme: mergeAppliedTheme(source.theme, theme, selection, keepAppWidget),
          customIcons: selection.icons === false ? undefined : source.customIcons,
          chatThemes: selection.bubbles === false ? undefined : source.chatThemes,
      };
      // Strip banned legacy widget data from preset before applying — old beautification packs
      // may still carry launcherWidgetImage / bl / br, and they must never reach the UI.
      const sanitizedPresetTheme: any = await migrateThemeWidgetImages({ ...preset.theme, launcherWidgetImage: undefined });
      if (sanitizedPresetTheme.launcherWidgets) {
          const w = { ...sanitizedPresetTheme.launcherWidgets } as Record<string, string>;
          delete w['bl'];
          delete w['br'];
          sanitizedPresetTheme.launcherWidgets = Object.keys(w).length > 0 ? w : undefined;
      }
      // 小组件图落进 assets 的 widget_*：启动加载时这张表会盖掉 localStorage 里那份，
      // 应用预设时不写它，下次启动看到的就还是上一套主题的小组件。
      // 别人分享来的预设里可能还压着 base64，先转成令牌再落库（跟下面 customIcons 一个做法）。
      {
          const presetWidgets = (sanitizedPresetTheme.launcherWidgets || {}) as Record<string, string>;
          const persistedWidgets: Record<string, string> = {};
          for (const slot of LAUNCHER_WIDGET_SLOTS) {
              const val = presetWidgets[slot];
              if (val) {
                  const stored = val.startsWith('data:') ? await migrateDataUrlToRef(val) : val;
                  persistedWidgets[slot] = stored;
                  await DB.saveAsset(`widget_${slot}`, stored);
              } else {
                  await DB.deleteAsset(`widget_${slot}`);
              }
          }
          sanitizedPresetTheme.launcherWidgets = Object.keys(persistedWidgets).length > 0 ? persistedWidgets : undefined;
      }
      // 壁纸改存 Blob：把预设里的指针（blobref 令牌 / 旧 data:）落库并解析成 objectURL 再进 state。
      if (sanitizedPresetTheme.wallpaper !== undefined && typeof sanitizedPresetTheme.wallpaper === 'string') {
          const legacyWallpaper = isLegacyDefaultWallpaper(sanitizedPresetTheme.wallpaper);
          const preserveNostalgia = shouldPreserveLegacyDefaultWallpaper(
              sanitizedPresetTheme.wallpaper,
              sanitizedPresetTheme.desktopVariant,
          );
          sanitizedPresetTheme.wallpaper = await resolveWallpaperStoredValue(sanitizedPresetTheme.wallpaper, preserveNostalgia);
          if (legacyWallpaper && !preserveNostalgia) {
              Object.assign(sanitizedPresetTheme, migrateLegacyDefaultPalette(sanitizedPresetTheme));
          }
      }
      if ('lockWallpaper' in sanitizedPresetTheme) {
          sanitizedPresetTheme.lockWallpaper = await resolveLockWallpaperStoredValue(sanitizedPresetTheme.lockWallpaper);
      }
      // 外观字体：旧预设、别人分享来的预设里是整份 data URL，先收进字体库换成编号（失败则保留 data URL）。
      // 同时把 custom_font_data 对齐到这次的字体：它在启动时会盖过 localStorage，不处理的话重启又回到上一套的字体。
      if (typeof sanitizedPresetTheme.customFont === 'string' && sanitizedPresetTheme.customFont.startsWith('data:')) {
          try { sanitizedPresetTheme.customFont = await toSavedFontRef(sanitizedPresetTheme.customFont, source.name || '外观字体', '应用预设'); }
          catch (e) { console.warn('[applyAppearancePreset] 外观字体迁入字体库失败，继续使用旧存法', e); }
      }
      if (typeof sanitizedPresetTheme.customFont === 'string' && sanitizedPresetTheme.customFont.startsWith('data:')) await DB.saveAsset('custom_font_data', sanitizedPresetTheme.customFont);
      else await DB.deleteAsset('custom_font_data');
      // 预设带来的系统样式同样要在界面上确认过才算数，写坏了可以退回
      markSystemStylePending(theme.systemCustomCss, sanitizedPresetTheme.systemCustomCss);
      // Apply theme
      setTheme(sanitizedPresetTheme);
      // 写 LS 前必须剥 data URI / blob: objectURL，否则 base64 壁纸撑爆 quota、blob: 重启即失效
      const lsTheme: any = { ...stripInlineThemeWidgetImages(sanitizedPresetTheme) };
      if (lsTheme.wallpaper && typeof lsTheme.wallpaper === 'string' && (lsTheme.wallpaper.startsWith('data:') || lsTheme.wallpaper.startsWith('blob:'))) lsTheme.wallpaper = '';
      if (lsTheme.lockWallpaper && typeof lsTheme.lockWallpaper === 'string' && (lsTheme.lockWallpaper.startsWith('data:') || lsTheme.lockWallpaper.startsWith('blob:'))) lsTheme.lockWallpaper = undefined;
      lsTheme.launcherWidgetImage = undefined;
      if (lsTheme.launcherWidgets) {
          const cleanWidgets: Record<string, string> = {};
          for (const [k, v] of Object.entries(lsTheme.launcherWidgets as Record<string, string>)) {
              if (k === 'bl' || k === 'br') continue;
              cleanWidgets[k] = (v && v.startsWith('data:')) ? '' : v;
          }
          lsTheme.launcherWidgets = cleanWidgets;
      }
      if (lsTheme.desktopDecorations) {
          lsTheme.desktopDecorations = lsTheme.desktopDecorations.map((d: any) => ({
              ...d,
              content: (d.content && typeof d.content === 'string' && d.content.startsWith('data:') && d.type === 'image') ? '' : d.content,
          }));
      }
      if (lsTheme.customFont && typeof lsTheme.customFont === 'string' && lsTheme.customFont.startsWith('data:')) lsTheme.customFont = '';
      try {
          localStorage.setItem('os_theme', JSON.stringify(lsTheme));
      } catch (e) {
          // 静默跳过 = 预设这次看着已应用、下次启动却回初始主题。必须提示。
          console.warn('[applyAppearancePreset] localStorage 写入失败，已跳过', e);
          addToast('主题保存失败（本地存储空间可能已满），重启后可能会还原', 'error');
      }
      applyCustomFont(sanitizedPresetTheme.customFont);
      // Apply custom icons if present
      if (preset.customIcons) {
          const persistedIcons: Record<string, string> = {};
          for (const [appId, iconUrl] of Object.entries(preset.customIcons)) {
              const stored = iconUrl.startsWith('data:') ? await migrateDataUrlToRef(iconUrl) : iconUrl;
              persistedIcons[appId] = stored;
              await DB.saveAsset(`icon_${appId}`, stored);
          }
          if (builtin) {
              for (const appId of Object.keys(customIcons)) {
                  if (!(appId in persistedIcons) && appId !== '_pwa_') await DB.deleteAsset(`icon_${appId}`);
              }
              // The installed app icon is independent of desktop artwork.
              if (customIcons._pwa_) persistedIcons._pwa_ = customIcons._pwa_;
          }
          setCustomIcons(persistedIcons);
      }
      // Apply chat themes if present
      // 预设里的气泡主题可能还压着 base64（老预设、别人分享来的包）。原样写回 themes 表
      // 等于把一键优化刚转走的图又倒回去——用户会看到「优化完过阵子又涨回来了」。
      // 所以落库前先转成令牌，内存里也用转完的那份：不然下次存预设又把 base64 抄进去，
      // 绕成一个圈。上面 customIcons 那段本来就是这么做的，这里跟它对齐。
      if (preset.chatThemes) {
          const migratedThemes: ChatTheme[] = [];
          for (const ct of preset.chatThemes) {
              const migrated = await migrateChatThemeBlobRefs(ct);
              migratedThemes.push(migrated);
              await DB.saveTheme(migrated);
          }
          setCustomThemes(prev => {
              const merged = [...prev];
              for (const ct of migratedThemes) {
                  const idx = merged.findIndex(t => t.id === ct.id);
                  if (idx >= 0) merged[idx] = ct;
                  else merged.push(ct);
              }
              return merged;
          });
      }
      // 壁纸指针已在上面 resolveWallpaperStoredValue 里落库（令牌→assets），此处不再重复写。
      if (preset.theme.desktopDecorations) {
          for (const d of preset.theme.desktopDecorations) {
              if (d.type === 'image' && d.content) {
                  await DB.saveAsset(`deco_${d.id}`, d.content);
              }
          }
      }
      await startBeautyUsage(preset.id, 'appearance');
      if (!builtin) stopBeautyUsage('chat:global');
      addToast(`已应用预设「${preset.name}」`, 'success');
  };

  const deleteAppearancePreset = async (id: string) => {
      setAppearancePresets(prev => prev.filter(p => p.id !== id));
      await DB.deleteAsset(`appearance_preset_${id}`);
      addToast('预设已删除', 'info');
  };

  // 一键还原外观：把主题、图标、壁纸、小组件、装饰、字体全部回到出厂状态。
  // 用户在不同版本/不同备份之间反复导入时，customIcons 与 IndexedDB 里的 widget_/deco_/icon_
  // 残留经常导致图标错乱，这里直接整体清空再写回 default。
  // 已保存的外观预设不动，用户随时还能切回去。
  const resetAppearance = async () => {
      stopBeautyUsage('appearance'); stopBeautyUsage('chat:*');
      try {
          await resolveLockWallpaperStoredValue(undefined);
          setTheme(defaultTheme);
          applyCustomFont(undefined);

          const iconAppIds = Object.keys(customIcons);
          setCustomIcons({});
          for (const appId of iconAppIds) {
              await DB.deleteAsset(`icon_${appId}`);
          }
          // 自定义的主屏图标也在 customIcons 里（_pwa_），但它额外往 DOM 注入过一条
          // apple-touch-icon / manifest，删数据不会把注入撤掉——不撤的话页面上那条还挂着
          // 已经不存在的图标，直到下次刷新。
          clearPwaIcon();

          // 要删的键都在启动资源清单里，不用整表读
          const allAssets = await DB.getStartupAssets();
          for (const asset of allAssets) {
              const id = asset.id;
              if (
                  id === 'wallpaper' ||
                  id === 'lock_wallpaper' ||
                  id === 'launcherWidgetImage' ||
                  id === 'custom_font_data' ||
                  id.startsWith('widget_') ||
                  id.startsWith('deco_') ||
                  id.startsWith('icon_')
              ) {
                  await DB.deleteAsset(id);
              }
          }

          try {
              localStorage.setItem('os_theme', JSON.stringify(defaultTheme));
          } catch (e) {
              console.warn('[resetAppearance] localStorage 写入失败', e);
          }

          addToast('外观已还原为初始状态', 'success');
      } catch (e: any) {
          addToast(e?.message || '还原失败', 'error');
      }
  };

  const replaceAppearancePreset = async (id:string, data:unknown, origin:import('../utils/decorationLibrary').DecorationOrigin, options:{keepAppWidgets?:boolean;local?:boolean}={}) => {
      const existing=await DB.getAsset(`appearance_preset_${id}`);
      if(!existing)throw Error('原主题已删除，请重新领取');
      const old=JSON.parse(existing) as AppearancePreset;
      const raw=data as any;
      if(raw?.type!=='sully_appearance_preset'||!raw.theme)throw Error('主题格式无效');
      if(!options.local)await (await import('../utils/importedCssGate')).confirmImportedAppearance(raw);
      // 外来的预设（投稿更新）进本机时去掉 App 自带组件；在本机用当前桌面改存的（keepAppWidgets）是自己的，留着
      const presetTheme=options.keepAppWidgets?withCleanHomeShortcuts({...raw.theme}):incomingAppearanceTheme({...raw.theme});
      if(presetTheme.wallpaper?.startsWith('blob:'))presetTheme.wallpaper=(await DB.getAsset('wallpaper'))||'';
      if(presetTheme.lockWallpaper?.startsWith('blob:'))presetTheme.lockWallpaper=(await DB.getAsset('lock_wallpaper'))||undefined;
      const preset=await migrateAppearancePresetBlobRefs({id,name:raw.name||old.name,createdAt:old.createdAt,theme:presetTheme,customIcons:raw.customIcons,chatThemes:raw.chatThemes,chatLayout:raw.chatLayout} as AppearancePreset);
      const {originAssets}=await import('../utils/decorationLibrary');
      await DB.saveAssetBatch([{id:`appearance_preset_${id}`,data:JSON.stringify(preset)},...originAssets(id,origin)]);
      setAppearancePresets(prev=>prev.map(item=>item.id===id?preset:item));
  };

  const renameAppearancePreset = async (id: string, name: string) => {
      const renamed = deferred<AppearancePreset | undefined>();
      setAppearancePresets(prev => {
          const next = prev.map(p => p.id === id ? { ...p, name } : p);
          renamed.resolve(next.find(p => p.id === id));
          return next;
      });
      const updated = await renamed.promise;
      if (!updated) return;
      try {
          await DB.saveAsset(`appearance_preset_${id}`, JSON.stringify(updated));
          addToast('预设已重命名', 'success');
      } catch (error) {
          // 已弹提示，只记 warn：console.error 会再点亮一次报错胶囊
          console.warn('预设重命名保存失败', error);
          addToast('重命名保存失败', 'error');
      }
  };

  const exportAppearancePreset = async (id: string, selection?: BeautyShareSelection): Promise<Blob> => {
      const preset = appearancePresets.find(p => p.id === id);
      if (!preset) throw new Error('预设不存在');
      const pack = { type: 'sully_appearance_preset', version: 1, ...preset };
      // 预设里的壁纸可能是 blobref 令牌（本机 blob_assets），导出到别的设备会失效——
      // 先深拷贝再把令牌解析回 data:image，保证导出文件自包含可移植。
      // 不带勾选的导出（美化投稿、分享面板先取整份再按勾选裁）也去掉自定义 App 的桌面条目：所有往外走的预设都经过这里
      const exportPreset = deepCloneForExport(selection ? selectBeautyShareContents(pack, selection) : { ...pack, theme: withCleanHomeShortcuts(withoutCustomAppEntries(pack.theme)) });
      if (exportPreset.theme) delete exportPreset.theme.chatWhiteboxBackground;
      await resolveBlobRefsDeep(exportPreset);
      // 外观字体在本机只是字体库编号，导出文件要自包含：换回内嵌的字体文件；文件已不在就不带字体。
      const exportTheme = (exportPreset as any).theme;
      if (exportTheme && isSavedFontId(exportTheme.customFont)) {
          const fontData = await savedFontDataUrl(exportTheme.customFont);
          if (fontData) exportTheme.customFont = fontData; else delete exportTheme.customFont;
      }
      // 保留原始壁纸画质，把整个预设 JSON 塞进 zip 包压体积
      const {readDecorationOrigin} = await import('../utils/decorationLibrary');
      const origin = await readDecorationOrigin(id);
      const json = JSON.stringify({ ...exportPreset, beautyOrigin:{...origin,share:undefined} }, null, 2);
      // 带勾选的是直接分享文件，去掉照片的附带信息。不带勾选的还用来在本机比对「使用中」，保持原图，由分享和投稿那一步去掉
      const data = selection ? await stripImageMetadataInText(json) : json;
      const JSZip = await loadJSZip();
      const zip = new JSZip();
      (zip as any).file('preset.json', data);
      return (zip as any).generateAsync(
          { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 9 } },
      );
  };

  /** 导入外观预设文件。外来的预设进本机时去掉 App 自带组件；keepAppWidgets 只给「用当前桌面另存一份」这种本机自己的数据用；local 表示编辑本机已有的预设，不做导入检查。 */
  const importAppearancePreset = async (file: File, options: { keepAppWidgets?: boolean; local?: boolean } = {}): Promise<string> => {
      // 兼容两种格式：新版 .zip（内含 preset.json）/ 旧版 .json 明文
      let raw: any;
      if (await isZipFile(file)) {
          const JSZip = await loadJSZip();
          const zip = await JSZip.loadAsync(file);
          const entry = zip.file('preset.json') || Object.values((zip as any).files || {}).find((f: any) => !f.dir && /\.json$/i.test(f.name));
          if (!entry) throw new Error('压缩包内未找到 preset.json');
          const text = await (entry as any).async('string');
          raw = JSON.parse(text);
      } else {
          const text = await file.text();
          raw = JSON.parse(text);
      }
      if (raw.type !== 'sully_appearance_preset') throw new Error('无效的外观预设文件');
      if (!options.local) await (await import('../utils/importedCssGate')).confirmImportedAppearance(raw);
      const preset = await migrateAppearancePresetBlobRefs({
          id: `ap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: raw.name || '导入的预设',
          createdAt: Date.now(),
          theme: options.keepAppWidgets ? withCleanHomeShortcuts(raw.theme) : incomingAppearanceTheme(raw.theme),
          customIcons: raw.customIcons,
          chatThemes: raw.chatThemes,
          chatLayout: raw.chatLayout,
      } as AppearancePreset);
      await DB.saveAsset(`appearance_preset_${preset.id}`, JSON.stringify(preset));
      const {importedOrigin} = await import('../utils/decorationLibrary');
      await DB.saveAsset(`decoration_origin_${preset.id}`, JSON.stringify(importedOrigin(raw)));
      setAppearancePresets(prev => [preset, ...prev]);
      addToast(`已导入预设「${preset.name}」`, 'success');
      return preset.id;
  };

  // --- MODIFIED EXPORT SYSTEM WITH SEPARATED ASSETS ZIP ---
  const exportSystem = (async (
      mode: 'text_only' | 'media_only' | 'full',
      exportOptions: BackupExportOptions = {},
  ): Promise<Blob | NativeBackupFile> => {
    // 写原生文件就是 iOS 自动备份：不出声，不弹进度和提示、不申请常亮、不留中断留痕（docs/auto-backup.md）。
    const quiet = !!exportOptions.nativeFile;
    const setOp: typeof setSysOperation = quiet ? () => undefined : setSysOperation;
    const toast: typeof addToast = quiet ? () => undefined : addToast;
    const run = async (): Promise<Blob | NativeBackupFile> => {
      // 单用户导出的中断留痕：正常结束、报错结束都在 finally 删掉，只有闪退、被系统杀掉时留下（utils/taskTrace.ts）。
      let exportTrace: StepTraceWriter | undefined;
      let archive: ReturnType<typeof createBackupArchive> | undefined;
      let graphSnapshot: ReturnType<typeof openBackupReadSnapshot> | undefined;
      try {
          setOp({ status: 'processing', message: '正在初始化打包引擎...', progress: 0 });
          await localDocuments.flushLocalDocuments();
          // 文件导出（手动、iOS 自动备份）按用户的两个开关；个人云备份显式要求两样都带。
          const include = resolveBackupInclude(exportOptions);
          const { includeBackendConnection, includeApiKeys } = include;

          if (listUserSpaces().length > 1) {
              const { exportUserSpaces, exportUserSpacesToFile } = await import('../utils/userSpaceBackup');
              if (exportOptions.nativeFile) {
                  return await exportUserSpacesToFile(mode, exportOptions.userScope || 'current', include, exportOptions.nativeFile, exportOptions.onMissingAssets, exportOptions.signal);
              }
              const result = await exportUserSpaces(mode, exportOptions.userScope || 'current', (message, progress) => setOp({ status: 'processing', message: `${message}\n总进度约 ${Math.floor(progress)}%`, progress }), include, items => {
                  exportOptions.onMissingAssets?.(items);
                  if (items.length) toast(missingBackupAssetsSummary(items), 'info');
              }, exportOptions.signal);
              setOp({ status: 'idle', message: '', progress: 0 });
              return result;
          }
          exportTrace = startStepTrace('singleExport', { 导出样式: ({ full: '整合备份', text_only: '纯文字备份', media_only: '媒体与美化素材' } as const)[mode] ?? mode }, quiet ? DISCARD_TRACE_STORAGE : undefined);
          exportTrace.step('读取外观与设置');
          const zip = archive = createBackupArchive(exportOptions.signal, exportOptions.nativeFile);
          const assetsFolder = zip.folder("assets");
          let assetCount = 0;
          let malformedImageCount = 0;
          let missingAssets: BackupMissingAsset[] = [];
          const malformedImageDiagnostics: MalformedBackupImageDiagnostic[] = [];
          const maxMalformedImageDiagnostics = 100;

          // Dedup table — same base64 payload reused across stores (角色头像在
          // 多个 chat / handbook / room 里被嵌入) gets stored exactly once. Key
          // is the base64 string itself, value is the assets/* path. For a
          // heavy user with 50 chats sharing a 200KB avatar this trims ~10MB.
          const assetDedupMap = new Map<string, string>();

          // v3 blob 旁路：blobref 令牌原样进 JSON，这里从每段真正落包的 JSON 文本里收集
          // 令牌（backupFormat 的 onSerialized 钩子），打包收尾把对应 Blob 直写 blobs/*。
          // 从落包文本收集 = 没有「哪些 store 要处理」的名单可漏，嵌套 JSON 字符串里的
          // 令牌（如 assets 表的 appearance_preset_*）也逐字可见。text_only 令牌已剥空，不收。
          const referencedBlobTokens = new Set<string>();
          const collectSerialized = mode === 'text_only'
              ? undefined
              : (s: string) => collectBlobRefs(s, referencedBlobTokens);

          const stripTextOnlyMedia = (obj: any): any => {
              const stripped = stripBackupImages(obj);
              const markExpiredCallSnapshots = (value: any): void => {
                  if (Array.isArray(value)) {
                      value.forEach(markExpiredCallSnapshots);
                      return;
                  }
                  if (!value || typeof value !== 'object') return;
                  const metadata = value.metadata;
                  if (metadata && typeof metadata === 'object'
                      && Object.prototype.hasOwnProperty.call(metadata, 'cameraSnapshotRef')) {
                      delete metadata.cameraSnapshotRef;
                      metadata.cameraSnapshotExpired = true;
                  }
              };
              markExpiredCallSnapshots(stripped);
              return stripped;
          };

          // 把一条 data:image base64 落进 ZIP 的 assets/ 文件夹，返回它的 assets/* 路径。
          // 同一份 base64 全局只存一份（assetDedupMap 按完整 base64 去重）。无法识别但
          // 不一定损坏的 data url 原样保留；确认损坏的正文只在导出副本里置空。
          const resolveImage = (value: string, location: string): string => {
              try {
                  const cached = assetDedupMap.get(value);
                  if (cached) return cached;
                  const parsed = parseImageDataUrlForBackup(value);
                  if (!parsed.ok) {
                      // SVG、带额外 MIME 参数等本来就不走 assets/* 的 data URL 沿用旧行为，
                      // 原样留在 JSON，也不把它误报成「损坏图片」。
                      if (parsed.reason === 'unsupported-header') return value;
                      malformedImageCount++;
                      if (malformedImageDiagnostics.length < maxMalformedImageDiagnostics) {
                          malformedImageDiagnostics.push({
                              location,
                              reason: parsed.reason,
                              originalLength: value.length,
                          });
                      }
                      // 坏 Base64 已无法还原；不把正文写进 assets 或备份 JSON，避免恢复后继续
                      // 传播脏数据。这里只修改 IDB 结构化克隆/运行态深拷贝，不会改用户本地库。
                      console.warn(`[Backup] 损坏图片已从导出副本跳过: ${location} (${parsed.reason}, ${value.length} chars)`);
                      return '';
                  }
                  const filename = `asset_${Date.now()}_${assetCount++}.${parsed.extension}`;
                  // JPEG/PNG/WebP/GIF 本身已压缩，再跑 DEFLATE 只会浪费手机 CPU；直接存储。
                  assetsFolder?.file(filename, parsed.base64, { base64: true, compression: 'STORE' });
                  const path = `assets/${filename}`;
                  assetDedupMap.set(value, path);
                  return path;
              } catch (e) {
                  console.warn("Failed to process asset", e);
                  return value;
              }
          };

          // Extract Images to ZIP (in-place) - Used for Media/Theme Mode.
          // 原地把 base64 换成 assets/* 路径，不再另建一棵对象树，导出大 store 时峰值内存更省。
          // 传进来的必须是独立副本：store 数据是 IDB 结构化克隆副本（安全）；theme /
          // customIcons / appearancePresets 引用了运行态 state，已在上面 backupData 里深拷贝。
          const processObject = (obj: any, source = 'backupData'): any => {
              const safeRecordId = (value: unknown): string | null => {
                  if (typeof value !== 'string' && typeof value !== 'number') return null;
                  return String(value).replace(/[\r\n]/g, ' ').slice(0, 80);
              };
              const describeLocation = (path: BackupObjectPath): string => {
                  let label = source;
                  let pathStart = 0;
                  if (Array.isArray(obj) && typeof path[0] === 'number') {
                      const index = path[0];
                      const row = obj[index];
                      const id = row && typeof row === 'object'
                          ? safeRecordId((row as any).id ?? (row as any).uuid ?? (row as any).key)
                          : null;
                      label += `[${index}]${id ? `(id=${id})` : ''}`;
                      pathStart = 1;
                  } else if (obj && typeof obj === 'object' && !source.includes('(id=')) {
                      const id = safeRecordId((obj as any).id ?? (obj as any).uuid ?? (obj as any).key);
                      if (id) label += `(id=${id})`;
                  }
                  for (const segment of path.slice(pathStart)) {
                      label += typeof segment === 'number' ? `[${segment}]` : `.${segment}`;
                  }
                  return label;
              };
              extractImagesInPlace(obj, (dataUrl, path) => resolveImage(dataUrl, describeLocation(path)));
              return obj;
          };

          // 1. Define Stores to Process based on Mode
          let storesToProcess: string[] = [];
          // 这些表只收图片补丁，不整行进包
          let patchOnlyStores = new Set<string>();
          const allStores = [
              // character_groups（角色分组定义）必须与 characters 同进退：
              // 角色身上的 groupId 指向这张表，漏导会让导入端全员回落「未分组」
              'characters', 'character_groups', 'messages', 'themes', 'emojis', 'emoji_categories', 'assets', 'gallery',
              'user_profile', 'diaries', 'tasks', 'anniversaries', 'room_todos',
              'room_notes', 'groups', 'journal_stickers', 'social_posts', 'courses', 'games', 'worldbooks', 'story_theaters', 'story_theater_presets', 'story_theater_masks', 'novels', 'songs',
              'bank_transactions', 'bank_data',
              'xhs_activities', 'xhs_owned_posts', 'xhs_stock',
              'quizzes', 'guidebook', 'scheduled_messages', 'life_sim',
              'handbook', 'trackers', 'tracker_entries', 'hotnews_snapshots',
              'memory_nodes', 'memory_vectors', 'memory_links', 'topic_boxes', 'anticipations', 'event_boxes',
              'room_plates', 'digest_reports',
              'daily_schedule', 'memory_batches',
              'pixel_home_assets', 'pixel_home_layouts',
              // 「彼方」虚拟世界各房间 store —— 早期导出清单漏了，导致备份不含房间数据
              // 剧院的 vr_scripts(投稿剧本) / vr_plays(角色演过的话剧) / vr_presets(写作风格预设)
              // 之前也漏在这份清单外，导出后这三类剧院数据全丢（导入端其实早已支持恢复）
              'vr_novels', 'vr_annotations', 'cc_custom_parts', 'vr_music', 'vr_guestbook', 'vr_letters', 'vr_settings',
              'vr_scripts', 'vr_plays', 'vr_presets',
              // 家园（同世界观多角色大世界）——世界定义 + 演绎历史。导入端早已支持恢复
              // （worldHomeLocal 本机配置也已随导出带走），但这两个 store 之前漏在清单外，
              // 导致导出的备份不含家园数据。
              'worlds', 'world_episodes',
              // 生活记录（生活记录独立 App：饮食/饮水/睡眠/生理期/药盒/锻炼/跟练动作本 + 设置；记账走 bank_transactions）
              // 导入端 importFullData 已支持恢复，这里必须同步登记，否则备份不含生活记录。
              'life_records', 'med_plans', 'life_record_settings', 'workout_routines',
              // 自定义 App 的包、数据和写入记录随整合 / 文字包走；媒体包只带图标（docs/custom-apps.md「数据」）
              'custom_apps', 'custom_app_data', 'custom_app_writes'
          ];

          if (mode === 'full') {
              storesToProcess = allStores; // Include everything
          } else if (mode === 'text_only') {
              storesToProcess = allStores; // assets is filtered to activity text records below
          } else if (mode === 'media_only') {
              // media_only now includes themes/assets for complete media backup
              storesToProcess = ['gallery', 'emojis', 'emoji_categories', 'journal_stickers', 'user_profile', 'characters', 'messages', 'themes', 'assets', 'bank_data',
                  'pixel_home_assets', 'pixel_home_layouts', 'daily_schedule', 'cc_custom_parts',
                  'custom_apps', 'tracker_entries', 'story_theater_masks'];
              const tables = Array.from((await openDB()).objectStoreNames);
              patchOnlyStores = new Set(tables.filter(name => isImagePatchStore(name) && !storesToProcess.includes(name)));
              storesToProcess.push(...patchOnlyStores);
          }

          // 旧安装可能还未打开相关 App，先走原迁移，后续沿用已有的媒体分离与密钥过滤。
          if (['room_custom_assets', 'bank_custom_furniture_assets_v1', 'spark_user_bg', 'spark_social_profile'].some(key => localStorage.getItem(key))) {
              await (await import('../utils/legacyDocumentMigration')).migrateLegacyAssetDocuments();
          }
          if (mode !== 'media_only' && (localStorage.getItem('vr_world_api') || localStorage.getItem('vr_world_api_log'))) {
              await (await import('../utils/vrWorld/vrApi')).migrateLegacyVRApi();
          }
          const sparkUserBg = await DB.getAsset('spark_user_bg');
          const sparkSocialProfile = await DB.getAsset('spark_social_profile');
          const roomCustomAssets = await DB.getAsset('room_custom_assets_list');

          // theme / customIcons / appearancePresets 直接引用运行态 React state。只有
          // media/full 会走 processObject 原地改，必须先深拷贝，否则会把正在用的系统主题改坏；
          // text_only 走 stripBackupImages（返回新树、不改原对象），直接用引用即可，省掉一次
          // 可能多达数 MB（壁纸 base64）的克隆。
          const cloneForInPlace = <T,>(v: T): T => (mode === 'text_only' ? v : deepCloneForExport(v));
          const { privateLocalExcluded, isOpaqueStore, stripOpaqueRow } = await import('../utils/userSpaceBackup');
          const localKeys = storageKeys(localStorage);

          const backupData: Partial<FullBackupData> = {
              friendFeed: mode === 'text_only' ? await readFriendFeed() : undefined,
              friendFeedMedia: mode === 'media_only' ? collectFriendFeedMedia(await readFriendFeed()) : undefined,
              helpDeskHistory: mode === 'text_only' ? helpTextHistory(await DB.getAssetRaw(HELP_HISTORY_KEY) ?? []) : undefined,
              contentFavoritesIndex: mode === 'text_only'
                  ? await DB.getAssetRaw('content_favorites_index_v1') : undefined,
              timestamp: Date.now(),
              version: 3,
              ...buildBackupChannelMeta(),
              apiConfig: (mode === 'text_only' || mode === 'full') ? apiConfig : undefined,
              checkPhoneApi: (mode === 'text_only' || mode === 'full') ? getCheckPhoneApi() : undefined,
              apiPresets: (mode === 'text_only' || mode === 'full') ? apiPresets : undefined,
              localDocuments: collectSingleDocuments(mode, localKeys),
              realtimeConfig: (mode === 'text_only' || mode === 'full') ? storedRealtimeConfig : undefined,
              memoryPalaceConfig: (mode === 'text_only' || mode === 'full') ? memoryPalaceConfig : undefined,
              theme: cloneForInPlace(mode === 'media_only' ? homeWidgetMediaOnly(theme) : theme),
              customIcons: (mode === 'text_only' || mode === 'media_only' || mode === 'full')
                  ? cloneForInPlace(customIcons)
                  : undefined,
              appearancePresets: (mode === 'text_only' || mode === 'media_only' || mode === 'full')
                  ? cloneForInPlace(appearancePresets)
                  : undefined,
              
              socialAppData: (mode === 'text_only' || mode === 'media_only' || mode === 'full') ? {
                  charHandles: JSON.parse(localStorage.getItem('spark_char_handles') || '{}'),
                  userProfile: sparkSocialProfile ? JSON.parse(sparkSocialProfile) : undefined,
                  userId: localStorage.getItem('spark_user_id') || undefined,
                  userBg: sparkUserBg || undefined,
                  retention: readSparkRetention() || undefined,
              } : undefined,
              
              roomCustomAssets: (mode === 'text_only' || mode === 'media_only' || mode === 'full') ? (roomCustomAssets ? JSON.parse(roomCustomAssets) : []) : undefined,
              mediaAssets: [], // Initialize mediaAssets array

              // Study Room settings (localStorage)
              studyApiConfig: (mode === 'text_only' || mode === 'full') ? (() => { try { const s = localStorage.getItem('study_api_config'); return s ? JSON.parse(s) : undefined; } catch { return undefined; } })() : undefined,
              studyTutorPresets: (mode === 'text_only' || mode === 'full') ? (() => { try { const s = localStorage.getItem('study_tutor_presets'); return s ? JSON.parse(s) : undefined; } catch { return undefined; } })() : undefined,

              // 云端配置
              cloudBackupConfig: (mode === 'text_only' || mode === 'full') ? (() => { try { const s = localStorage.getItem('os_cloud_backup_config'); return s ? JSON.parse(s) : undefined; } catch { return undefined; } })() : undefined,
              remoteVectorConfig: (mode === 'text_only' || mode === 'full') ? (() => { try { const s = localStorage.getItem('os_remote_vector_config'); return s ? JSON.parse(s) : undefined; } catch { return undefined; } })() : undefined,

              // SAR 活动室：公告/初见、双卡池及人格推演记录必须跟用户历史一起迁移。
              chatInputPreferences: (mode === 'text_only' || mode === 'full') ? loadChatInputPreferences() : undefined,
              usageReminderEnabled: (mode === 'text_only' || mode === 'full') ? isUsageReminderEnabled() : undefined,
              appLockSettings: (mode === 'text_only' || mode === 'full') ? readAppLockSettings() : undefined,
              sarLocalState: (mode === 'text_only' || mode === 'full') ? await collectSARBackup() : undefined,

              // 推送凭据 (VAPID)
              pushVapid: (mode === 'text_only' || mode === 'full') ? (() => { try { const s = localStorage.getItem('push_vapid_v1'); return s ? JSON.parse(s) : undefined; } catch { return undefined; } })() : undefined,


              memoryPalaceProgress: mode === 'text_only' || mode === 'full' ? collectMemoryPalaceProgress() : undefined,
              // Memory Palace 水位线
              memoryPalaceHighWaterMarks: (mode === 'text_only' || mode === 'full') ? (() => {
                  const hwm: Record<string, number> = {};
                  for (const key of localKeys) {
                      if (key?.startsWith('mp_lastMsgId_')) {
                          const charId = key.replace('mp_lastMsgId_', '');
                          hwm[charId] = parseInt(localStorage.getItem(key) || '0', 10);
                      }
                  }
                  return Object.keys(hwm).length > 0 ? hwm : undefined;
              })() : undefined,

              // Memory Palace 每角色的 UI 标记（人格检测已跑过、首次归档 banner 已看过等）
              // 丢了会导致重弹一次人格确认 / 首次 banner，体验噪声但不丢数据，仍然应该备份
              memoryPalaceFlags: (mode === 'text_only' || mode === 'full') ? (() => {
                  const flags: Record<string, string> = {};
                  for (const key of localKeys) {
                      if (!key) continue;
                      if (key.startsWith('mp_personality_tried_')
                          || key.startsWith('mp_first_archive_notice_')) {
                          flags[key] = localStorage.getItem(key) || '';
                      }
                  }
                  return Object.keys(flags).length > 0 ? flags : undefined;
              })() : undefined,

              // Chat 翻译 / 归档 / 润色相关设置
              chatTranslateSourceLang: (mode === 'text_only' || mode === 'full') ? (localStorage.getItem('chat_translate_source_lang') || undefined) : undefined,
              chatTranslateTargetLang: (mode === 'text_only' || mode === 'full') ? (localStorage.getItem('chat_translate_lang') || undefined) : undefined,
              chatTranslateEnabledByChar: (mode === 'text_only' || mode === 'full') ? (() => {
                  const map: Record<string, boolean> = {};
                  for (const key of localKeys) {
                      if (!key || !key.startsWith('chat_translate_enabled_')) continue;
                      const charId = key.replace('chat_translate_enabled_', '');
                      map[charId] = localStorage.getItem(key) === 'true';
                  }
                  return Object.keys(map).length > 0 ? map : undefined;
              })() : undefined,
              chatTranslateExpandedByChar: (mode === 'text_only' || mode === 'full') ? (() => {
                  const map: Record<string, boolean> = {};
                  for (const key of localKeys) {
                      if (!key || !key.startsWith('chat_translate_expanded_')) continue;
                      const charId = key.replace('chat_translate_expanded_', '');
                      map[charId] = localStorage.getItem(key) === 'true';
                  }
                  return Object.keys(map).length > 0 ? map : undefined;
              })() : undefined,
              chatTranslateStyleByChar: (mode === 'text_only' || mode === 'full') ? (() => {
                  const map: Record<string, 'bubble' | 'subtitle'> = {};
                  for (const key of localKeys) {
                      if (!key?.startsWith('chat_translate_style_')) continue;
                      const charId = key.slice('chat_translate_style_'.length);
                      const value = localStorage.getItem(key);
                      if (charId && (value === 'bubble' || value === 'subtitle')) map[charId] = value;
                  }
                  return Object.keys(map).length > 0 ? map : undefined;
              })() : undefined,
              chatTranslateSourceLangByChar: (mode === 'text_only' || mode === 'full') ? (() => {
                  const map: Record<string, string> = {};
                  for (const key of localKeys) {
                      if (!key || !key.startsWith('chat_translate_source_lang_')) continue;
                      const charId = key.replace('chat_translate_source_lang_', '');
                      const value = localStorage.getItem(key);
                      if (charId && value) map[charId] = value;
                  }
                  return Object.keys(map).length > 0 ? map : undefined;
              })() : undefined,
              chatTranslateTargetLangByChar: (mode === 'text_only' || mode === 'full') ? (() => {
                  const map: Record<string, string> = {};
                  for (const key of localKeys) {
                      if (!key || !key.startsWith('chat_translate_lang_')) continue;
                      const charId = key.replace('chat_translate_lang_', '');
                      const value = localStorage.getItem(key);
                      if (charId && value) map[charId] = value;
                  }
                  return Object.keys(map).length > 0 ? map : undefined;
              })() : undefined,
              chatArchivePrompts: (mode === 'text_only' || mode === 'full') ? (() => { try { const s = localStorage.getItem('chat_archive_prompts'); return s ? JSON.parse(s) : undefined; } catch { return undefined; } })() : undefined,
              chatActiveArchivePromptId: (mode === 'text_only' || mode === 'full') ? (localStorage.getItem('chat_active_archive_prompt_id') || undefined) : undefined,
              characterRefinePrompts: (mode === 'text_only' || mode === 'full') ? (() => { try { const s = localStorage.getItem('character_refine_prompts'); return s ? JSON.parse(s) : undefined; } catch { return undefined; } })() : undefined,
              characterActiveRefinePromptId: (mode === 'text_only' || mode === 'full') ? (localStorage.getItem('character_active_refine_prompt_id') || undefined) : undefined,

              // UI / 偏好
              scheduleAppTheme: (mode === 'text_only' || mode === 'full') ? (localStorage.getItem('schedule_app_theme') || undefined) : undefined,
              handbookLifestreamDepth: (mode === 'text_only' || mode === 'full') ? (localStorage.getItem('handbook_lifestream_depth') || undefined) : undefined,
              groupchatContextLimit: (mode === 'text_only' || mode === 'full') ? (() => { const v = localStorage.getItem('groupchat_context_limit'); const n = v ? parseInt(v, 10) : NaN; return Number.isFinite(n) ? n : undefined; })() : undefined,
              browserConfig: (mode === 'text_only' || mode === 'full') ? (() => {
                  const braveKey = localStorage.getItem('browser_brave_key') || undefined;
                  const useReal = localStorage.getItem('browser_use_real_search');
                  const useRealSearch = useReal === null ? undefined : useReal === 'true';
                  if (!braveKey && useRealSearch === undefined) return undefined;
                  return { braveKey, useRealSearch };
              })() : undefined,
              bm25Mode: (mode === 'text_only' || mode === 'full') ? (localStorage.getItem('bm25_mode') || undefined) : undefined,
              lastActiveCharId: (mode === 'text_only' || mode === 'full') ? (localStorage.getItem('os_last_active_char_id') || undefined) : undefined,
              storyTheaterAppearance: (mode === 'text_only' || mode === 'full') ? exportStoryTheaterAppearanceSetting() : undefined,
              eventNotifFlags: (mode === 'text_only' || mode === 'full') ? (() => {
                  const flags: Record<string, string> = {};
                  for (const key of localKeys) {
                      if (!key) continue;
                      if (key.startsWith('sullyos_') && !privateLocalExcluded(key)) {
                          flags[key] = localStorage.getItem(key) || '';
                      }
                  }
                  return Object.keys(flags).length > 0 ? flags : undefined;
              })() : undefined,

              // 本机 localStorage 配置（导入端 importFullData 已支持恢复，之前导出漏发导致丢失）
              //  · 瑞幸 / 麦当劳 MCP 的点单 token + 启用状态（用户说的「那个码」）
              //  · 邮局身份、家园全局 API + 文风收藏
              vrPostOffice: (mode === 'text_only' || mode === 'full') ? exportPostOfficeLocal() : undefined,
              vrSignal: (mode === 'text_only' || mode === 'full') ? exportSignalLocal() : undefined, // 信号坠落处：句子归属「你·角色」+ 反复用清单
              worldHomeLocal: (mode === 'text_only' || mode === 'full') ? exportWorldHomeLocal() : undefined,
              luckinLocal: (mode === 'text_only' || mode === 'full') ? exportLuckinLocal() : undefined,
              mcdLocal: (mode === 'text_only' || mode === 'full') ? exportMcdLocal() : undefined,
              home3DLocal: (mode === 'text_only' || mode === 'full') ? exportHome3DLocal() : undefined,
              mcpLocal: (mode === 'text_only' || mode === 'full') ? exportMcpLocal() : undefined,

              // 梦境盲盒收藏册（账号级 localStorage，不挂在角色上，需单独随备份带走）
              dreamCollection: (mode === 'text_only' || mode === 'full') ? (() => { try { const s = localStorage.getItem('os_dream_collection'); return s ? JSON.parse(s) : undefined; } catch { return undefined; } })() : undefined,

              // 桌面电子宠物主题的主色调偏好（账号级 localStorage）。room_card 涓流卡片本身
              // 是普通消息、随 messages store 一起导出，这里只补带走这个纯外观偏好。
              gotchiAccentHue: (mode === 'text_only' || mode === 'full') ? (() => { try { const s = localStorage.getItem('tama_accent_hue'); return s !== null ? s : undefined; } catch { return undefined; } })() : undefined,
          };

          // 主动消息 2.0 的全局配置（Worker 地址 / 密钥 / 即时对话开关）。它存在独立的
          // ActiveMsg 库里，不在上面那份 store 清单内，所以单独取一次；异步，故在字面量外。
          // 纯配置无媒体，跟着 text_only / full 走。
          if (mode === 'text_only' || mode === 'full') {
              backupData.amsg2GlobalConfig = await exportAmsg2GlobalConfig({ includeBackendConnection });
              backupData.userLocationSettings = exportUserLocationSettings();
              backupData.chatSubtitleByChar = exportSubtitleSettings();
          }

          // 桌面皮肤偏好（电子宠物/手游风的界面配色 + 看板 banner）——异步（看板图令牌需解析为
          // data URL 才能跨设备），所以在对象字面量外单独 await。text_only 只带配色偏好、跳过看板大图。
          if(mode==='full'||mode==='text_only')await migrateLegacyWhiteboxPresets(DB);
          if(mode==='full'){backupData.beautyAuthorLocal=exportBeautyAuthorBackup();backupData.beautyPreferences=exportBeautyPreferences();}
          backupData.desktopSkinLocal = await exportDesktopSkinLocal(mode !== 'text_only');

          // 协同工作是可拆卸的独立 IndexedDB，不在主 DB store 清单里，必须单独打包。
          // text_only 带窗口/消息/分类/API 设置但不带文件字节；media_only 只带文件字节；
          // full 两者都带。文件原始 Blob 直写 ZIP，避免 base64 放大和重复保存。
          const { CollaborationStore } = await import('../features/collaboration/store');
          const includeCollaborationText = mode !== 'media_only';
          const includeCollaborationAssets = mode !== 'text_only';
          const collaborationBackup = await CollaborationStore.exportBackup(
              includeCollaborationAssets,
              includeCollaborationText,
          );
          backupData.collaborationBackupVersion = 1;
          backupData.collaborationBackupMode = mode;
          if (includeCollaborationText) {
              backupData.collaborationSessions = collaborationBackup.sessions || [];
              backupData.collaborationMessages = collaborationBackup.messages || [];
              backupData.collaborationCategories = collaborationBackup.categories || [];
              backupData.collaborationSettings = collaborationBackup.settings;
          }
          if (includeCollaborationAssets) {
              backupData.collaborationAssetIndex = [];
              const collaborationAssets = collaborationBackup.assets || [];
              for (let index = 0; index < collaborationAssets.length; index++) {
                  const asset = collaborationAssets[index];
                  if (!(asset.blob instanceof Blob)) {
                      missingAssets.push({ id: 'collaboration:' + asset.id, locations: ['协同工作附件'] });
                      continue;
                  }
                  const safeId = asset.id.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || `asset-${index}`;
                  const path = `collaboration/assets/${String(index).padStart(5, '0')}-${safeId}.bin`;
                  const entry = {
                      id: asset.id,
                      path,
                      mimeType: asset.blob.type || 'application/octet-stream',
                      size: asset.blob.size,
                      createdAt: asset.createdAt,
                  };
                  zip.fileBlob(path, asset.blob, { compression: 'STORE', onWritten: bytes => { entry.size = bytes; } });
                  backupData.collaborationAssetIndex.push(entry);
                  if (index % 10 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
              }
              await zip.flush(); // 索引落包前，每项的大小已换成实际写入的字节数
          }

          // 关了「导出文件包含 API 密钥」：设置字段在这里去掉，表数据在下面逐行打包时去掉（utils/backupSecrets.ts）。
          if (!includeApiKeys) {
              stripSingleBackupSettings(backupData as Record<string, any>);
              backupData.apiKeysStripped = true;
          }

          const counts = await Promise.all(storesToProcess.map(name => DB.countStoreRows(name)));
          const recordBudget = counts.reduce((sum, count) => sum + Math.max(1, count), 0) || 1;
          const tableNames: Record<string, string> = {
              messages: '聊天记录', memory_links: '记忆连接', memory_nodes: '记忆节点',
              memory_vectors: '记忆向量', assets: '应用数据', gallery: '相册', characters: '角色资料',
          };
          let completedWeight = 0;
          let currentStep = 0;

          // Pre-process specialized image fields (Social App, Theme)。processObject 是
          // 原地改，所以这里按语句调用、不接返回值，读起来就是「就地处理这个对象」。
          if (mode !== 'text_only') {
              // 壁纸 / 小屋自定义素材 / 外观预设里的 blobref 令牌原样进包（二进制走 blobs/*
              // 旁路，onSerialized 收集，无需在这里逐字段处理）。theme.wallpaper 内存里是
              // blob: objectURL（会话临时，恢复端认不得），这里换回持久化指针
              // （blobref 令牌 / 旧 data: / http）。旧 data: 值仍走下面 processObject 的
              // data:→assets/* 抽取管线。
              if (backupData.theme) {
                  const wp = (backupData.theme as any).wallpaper;
                  if (typeof wp === 'string' && wp.startsWith('blob:')) {
                      const ptr = await DB.getAsset('wallpaper'); // blobref 令牌 / 旧 data: / http
                      (backupData.theme as any).wallpaper = ptr || '';
                  }
                  const lockWp = (backupData.theme as any).lockWallpaper;
                  if (typeof lockWp === 'string' && lockWp.startsWith('blob:')) {
                      const ptr = await DB.getAsset('lock_wallpaper');
                      (backupData.theme as any).lockWallpaper = ptr || undefined;
                  }
              }

              if (backupData.socialAppData?.userProfile) processObject(backupData.socialAppData.userProfile, 'socialAppData.userProfile');
              if (backupData.socialAppData?.userBg) processObject(backupData.socialAppData.userBg, 'socialAppData.userBg');
              if (backupData.sarLocalState) processObject(backupData.sarLocalState, 'sarLocalState');
              for (const key of MUSIC_DOCUMENT_KEYS) if (backupData.localDocuments?.[key]) processObject(backupData.localDocuments[key], key);
              if (backupData.roomCustomAssets) processObject(backupData.roomCustomAssets, 'roomCustomAssets');
              if (backupData.theme) processObject(backupData.theme, 'theme');
              if (backupData.customIcons) processObject(backupData.customIcons, 'customIcons');
              if (backupData.appearancePresets) processObject(backupData.appearancePresets, 'appearancePresets');
          } else {
              // 表以外的字段一起置空，新加的字段不用在这里登记。主题里的预设贴纸另外处理。
              const { theme: _theme, ...fields } = backupData;
              Object.assign(backupData, stripBackupImages(fields));
              if (backupData.theme) {
                  // Save preset decoration content before stripping (SVGs start with data:image and would be stripped)
                  const savedPresetDecos = backupData.theme.desktopDecorations
                      ?.filter(d => d.type === 'preset')
                      .map(d => ({ id: d.id, content: d.content }));
                  const strippedTheme = stripBackupImages(backupData.theme) as OSTheme;
                  // text_only 不带图片：内存里的壁纸是 blob: objectURL（会话临时，恢复端认不得），
                  // blobref 令牌 stripBackupImages 已清空——这里补清 blob: 避免导出一个死链接壁纸。
                  if (strippedTheme.wallpaper && strippedTheme.wallpaper.startsWith('blob:')) strippedTheme.wallpaper = '';
                  if (strippedTheme.lockWallpaper?.startsWith('blob:')) strippedTheme.lockWallpaper = '';
                  backupData.theme = strippedTheme;
                  // Restore preset SVGs. 图片贴纸的图置空、条目留着，媒体备份按编号补回
                  if (strippedTheme.desktopDecorations && savedPresetDecos) {
                      strippedTheme.desktopDecorations = strippedTheme.desktopDecorations
                          .map(d => {
                              const saved = savedPresetDecos.find(p => p.id === d.id);
                              return saved ? { ...d, content: saved.content } : d;
                          })
                          .filter(d => d.content || d.type === 'image');
                  }
              }
          }

          // Stores that never contain base64 image data — skip recursive traversal
          const noImageStores = new Set([
              'memory_nodes', 'memory_vectors', 'memory_links', 'topic_boxes', 'anticipations', 'event_boxes',
              'room_plates', 'digest_reports',
              'bank_transactions', 'scheduled_messages', 'memory_batches', 'hotnews_snapshots',
              'xhs_owned_posts',
              'character_groups',
              'story_theaters', 'story_theater_presets',
              'med_plans', 'life_record_settings',
              // App 数据的 value 是 App 写的 JSON 文本，写入记录里是 App 给的内容原文，都原样带走，不剥图也不抽图
              'custom_app_data', 'custom_app_writes'
          ]);

          // Array stores share a cursor path in all export modes. Only singleton
          // stores below still use getAll; no large table is retained in backupData.
          const backupArrayFieldByStore: Record<string, string> = {
              characters: 'characters',
              assets: 'assets',
              character_groups: 'characterGroups',
              messages: 'messages',
              themes: 'customThemes',
              emojis: 'savedEmojis',
              emoji_categories: 'emojiCategories',
              gallery: 'galleryImages',
              diaries: 'diaries',
              tasks: 'tasks',
              anniversaries: 'anniversaries',
              room_todos: 'roomTodos',
              room_notes: 'roomNotes',
              groups: 'groups',
              journal_stickers: 'savedJournalStickers',
              social_posts: 'socialPosts',
              courses: 'courses',
              games: 'games',
              worldbooks: 'worldbooks',
              story_theaters: 'storyTheaters',
              story_theater_presets: 'storyTheaterPresets',
              story_theater_masks: 'storyTheaterMasks',
              novels: 'novels',
              songs: 'songs',
              bank_transactions: 'bankTransactions',
              xhs_activities: 'xhsActivities',
              xhs_owned_posts: 'xhsOwnedPosts',
              xhs_stock: 'xhsStockImages',
              quizzes: 'quizSessions',
              guidebook: 'guidebookSessions',
              scheduled_messages: 'scheduledMessages',
              handbook: 'handbooks',
              trackers: 'trackers',
              tracker_entries: 'trackerEntries',
              hotnews_snapshots: 'hotNewsSnapshots',
              memory_nodes: 'memoryNodes',
              memory_links: 'memoryLinks',
              topic_boxes: 'topicBoxes',
              anticipations: 'anticipations',
              event_boxes: 'eventBoxes',
              room_plates: 'roomPlates',
              digest_reports: 'digestReports',
              daily_schedule: 'dailySchedules',
              memory_batches: 'memoryBatches',
              pixel_home_assets: 'pixelHomeAssets',
              pixel_home_layouts: 'pixelHomeLayouts',
              vr_novels: 'vrNovels',
              vr_annotations: 'vrAnnotations',
              cc_custom_parts: 'customCreatorParts',
              vr_letters: 'vrLetters',
              vr_settings: 'vrSettings',
              vr_scripts: 'vrScripts',
              vr_plays: 'vrStagedPlays',
              vr_presets: 'vrPresets',
              worlds: 'worlds',
              world_episodes: 'worldEpisodes',
              life_records: 'lifeRecords',
              med_plans: 'medPlans',
              life_record_settings: 'lifeRecordSettings',
              workout_routines: 'workoutRoutines',
              custom_apps: 'customApps',
              custom_app_data: 'customAppData',
              custom_app_writes: 'customAppWrites',
          };
          const prewrittenStores: BackupManifest['stores'] = {};
          // 仅媒体备份：文字包会置空的图片按「表 + 主键 + 位置」收成补丁，恢复时填回原位（docs/backup-pipeline.md「媒体包按值带图」）。
          const patchWriter = mode === 'media_only' ? createV2ArrayFieldWriter(zip, 'imagePatches', {
              limits: { maxLen: 4 * 1024 * 1024, maxItems: 1000, hardMaxLen: 256 * 1024 * 1024 }, onSerialized: collectSerialized,
          }) : undefined;
          // 文字备份：assets 表里没有专门字段的文字记录单独成一项。旧版本读到不认识的编号会拒绝活动记录那一项，不能混在一起。
          const textAssetWriter = mode === 'text_only' ? createV2ArrayFieldWriter(zip, 'textAssets', {
              limits: { maxLen: 4 * 1024 * 1024, maxItems: 1000, hardMaxLen: 256 * 1024 * 1024 },
          }) : undefined;
          const isOtherTextAsset = (row: any) => isTextAsset(row) && !isActivityTextAsset(row.id) && !isSettingsAsset(row.id)
              && row.id !== HELP_HISTORY_KEY && row.id !== 'content_favorites_index_v1';
          const patchKeyPath = (database: IDBDatabase, table: string) => database.transaction(table).objectStore(table).keyPath;
          const addImagePatch = (storeName: string, keyPath: string | string[] | null, item: any) => {
              // assets 表里只收文字包会带走的行，其余由媒体包整行带走。
              if (storeName === 'assets') {
                  if (!isTextAsset(item)) return;
                  item = withoutPetObservation(item);
              }
              const patch = imagePatch(storeName, keyPath, item, collectSerialized, false);
              if (patch) patchWriter!.appendSync([processObject(patch, `${storeName}(id=${String(patch.key).slice(0, 80)})`)]);
          };
          if (patchWriter) {
              // 彼方存档可能还没从旧位置迁进表里，按备份用的读法单独取一次。
              const raw = await readMarketForBackup();
              if (raw !== null) addImagePatch('vr_settings', 'id', { id: MARKET_RECORD_ID, raw });
              // 协同工作的文字表原样进文字包，不置空，但其中引用的图片文件要由媒体包带上。
              const { openCollaborationSpace } = await import('../features/collaboration/store');
              const collaboration = await openCollaborationSpace(SESSION_SPACE_ID);
              for (const table of Array.from(collaboration.objectStoreNames)) {
                  if (!isImagePatchStore('collab_' + table)) continue;
                  const snapshot = openBackupReadSnapshot(collaboration, [table]), keyPath = patchKeyPath(collaboration, table);
                  try { await snapshot.scan(table, item => { addImagePatch('collab_' + table, keyPath, item); return zip.flushIfNeeded?.(); }); }
                  finally { await snapshot.close(); }
              }
              const local = localImagePatches(Object.fromEntries(localKeys.filter(key => !privateLocalExcluded(key))
                  .map(key => [key, localStorage.getItem(key) ?? ''])), collectSerialized);
              if (local) backupData.localImagePatches = processObject(local, 'localStorage');
          }
          const stickerLinks = legacyStickerLinks(await DB.getEmojis());
          // Vectors retain the existing binary format, read one record at a time.
          let prewrittenVectors: BackupManifest['vectors'];
          // Only voice Blobs reachable from the exported Live2D settings are portable.
          // Orphaned/cancelled companion generations must not silently bloat a backup.
          const companionVoiceAssetIdsForBackup = new Set<string>();
          // On a failed cursor read, do not fetch values this mode would discard anyway.
          const acceptAssetKey = (id: IDBValidKey) => {
              if (mode === 'media_only' && id === 'ls_mirror_v1') return false;
              if (typeof id !== 'string') return true;
              if (mode === 'text_only') return mayBeTextAsset(id) && id !== 'friend_feed_v1';
              // 整合包的界面设置在主题、图标等字段里；媒体包按行带，下面再逐行判断是不是素材
              return (mode === 'media_only' || !isSettingsAsset(id)) && mayIncludeVoiceAsset(id, true)
                  && (!isCompanionVoiceAssetId(id) || companionVoiceAssetIdsForBackup.has(id));
          };

          for (const storeName of storesToProcess) {
              currentStep++;
              const traceStep = `打包第 ${currentStep} / ${storesToProcess.length} 张表 · ${storeName}`;
              exportTrace.step(traceStep);
              const expected = counts[currentStep - 1];
              const startWeight = completedWeight;
              completedWeight += Math.max(1, expected);
              let lastReport = 0;
              const reportRows = (done: number) => {
                  const progress = 80 * (startWeight + Math.min(done, expected)) / recordBudget;
                  const countsText = done <= expected ? `${done.toLocaleString()} / ${expected.toLocaleString()} 条` : `已读 ${done.toLocaleString()} 条`;
                  setOp({ status: 'processing', progress,
                      message: `正在打包${tableNames[storeName] ?? storeName}\n${countsText} · 总进度约 ${Math.floor(progress)}%` });
                  lastReport = performance.now();
              };
              reportRows(0);

              const patches = !!patchWriter && isImagePatchStore(storeName);
              const keyPath = patches ? patchKeyPath(await openDB(), storeName) : null;
              if (patchOnlyStores.has(storeName)) {
                  let done = 0;
                  await DB.streamRawStoreData(storeName, item => {
                      if (performance.now() - lastReport >= 250) reportRows(done);
                      done++;
                      if (storeName !== 'vr_settings' || item?.id !== MARKET_RECORD_ID) addImagePatch(storeName, keyPath, item);
                      return zip.flushIfNeeded?.();
                  });
                  continue;
              }

              if (storeName === 'memory_nodes') graphSnapshot = openBackupReadSnapshot(await openDB(), memoryGraphStores);
              if (storeName === 'memory_vectors') {
                  prewrittenVectors = await streamBackupVectors(zip, exportOptions.signal, graphSnapshot?.scan, rows => {
                      reportRows(rows);
                  });
                  await new Promise(resolve => setTimeout(resolve, 0));
                  continue;
              }

              const arrayField = backupArrayFieldByStore[storeName];
              if (arrayField) {
                  const field = storeName === 'characters' && mode === 'media_only' ? 'mediaAssets'
                      : storeName === 'custom_apps' && mode === 'media_only' ? 'customAppIcons'
                      : storeName === 'tracker_entries' && mode === 'media_only' ? 'trackerPhotos'
                      : storeName === 'story_theater_masks' && mode === 'media_only' ? 'storyMaskAvatars'
                      : storeName === 'assets' && mode === 'text_only' ? 'activityTextAssets' : arrayField;
                  prewrittenStores[field] = await streamBackupArrayStore(zip, storeName, field, {
                      scan: graphSnapshot?.scan,
                      acceptKey: storeName === 'assets' ? id => acceptAssetKey(id) || patches && mayBeTextAsset(id)
                          : storeName === 'vr_settings' ? id => id !== MARKET_RECORD_ID : undefined,
                      onSerialized: collectSerialized,
                      transform: (item, index) => {
                          if (performance.now() - lastReport >= 250 || index + 1 === expected) {
                              reportRows(index + 1);
                              exportTrace?.step(traceStep, index + 1, expected, '条');
                          }
                          // 单用户格式的市场进度只随 sarLocalState 导出，避免文字包绕过图片剥离。
                          if (storeName === 'vr_settings' && item?.id === MARKET_RECORD_ID) return undefined;
                          if (storeName === 'assets') {
                              takeLegacyMarketMirror(item);
                              filterBackupMirror(item, backupData.localDocuments, SESSION_SPACE_ID, !!backupData.sarLocalState);
                          }
                          item = portableEmojiRow(storeName, item, stickerLinks);
                          if (patches) addImagePatch(storeName, keyPath, includeApiKeys ? item : stripStoreRow(storeName, item));
                          if (mode === 'media_only' && storeName === 'bank_data') item = bankMediaRow(item);
                          if (!includeApiKeys) item = stripStoreRow(storeName, item);
                          if (storeName === 'characters') {
                              normalizeCharacterRoomAssetsInPlace(item);
                              if (mode !== 'text_only') {
                                  collectCharacterCompanionVoiceAssetIds([item])
                                      .forEach(id => companionVoiceAssetIdsForBackup.add(id));
                              }
                          }
                          if (storeName === 'assets') {
                              const id = item?.id;
                              if (mode === 'text_only') {
                                  if (isOtherTextAsset(item)) textAssetWriter!.appendSync([stripBackupImages(item)]);
                                  return exportActivityTextAsset(item);
                              }
                              if (mode !== 'media_only' && id === 'desktop_pet_v1') return withoutPetObservation(item);
                              if (mode === 'media_only' && id === HELP_HISTORY_KEY) return { id, data: helpMediaHistory(item.data) };
                              if (!acceptAssetKey(id) || !shouldIncludeVoiceRelatedAssetInBackup(item, true) || mode === 'media_only' && !isMediaAsset(item)) return undefined;
                              externalizeVoiceMessageBlob(item, index, (path, blob) => {
                                  zip.fileBlob(path, blob, { compression: 'STORE' });
                              });
                          }
                          if (mode === 'media_only' && storeName === 'messages' && stickerCard(item)) {
                              const { id, charId, role, type, timestamp } = item;
                              return { id, charId, role, type, timestamp, content: '', metadata: stickerCardMedia(item.metadata.scoreCard) };
                          }
                          if (mode === 'media_only' && storeName === 'messages'
                              && !(item.type === 'image' || item.type === 'emoji'
                                  || item.metadata?.cameraSnapshotRef || item.metadata?.cameraSnapshotExpired === true)) {
                              return undefined;
                          }
                          if (mode === 'media_only' && storeName === 'characters') {
                              const c = item as CharacterProfile;
                              const extracted = {
                                  charId: c.id,
                                  vectorPet: c.chibiStudio?.vectorPet,
                                  decoration: exportDecorationMedia(c),
                                  avatar: c.avatar,
                                  companionAvatar: c.companionAvatar,
                                  companionTouchSettings: c.companionTouchSettings,
                                  sprites: c.sprites,
                                  // Date app sprite data: skin sets carry alternate sprite maps,
                                  // and customDateSprites/activeSkinSetId are required to wire them up.
                                  dateSkinSets: c.dateSkinSets,
                                  activeSkinSetId: c.activeSkinSetId,
                                  customDateSprites: c.customDateSprites,
                                  spriteConfig: c.spriteConfig,
                                  roomItems: c.roomConfig?.items?.reduce((acc: any, item: any) => {
                                      // data:（旧值，下面 processObject 抽成 assets/*）和 blobref
                                      // 令牌（v3 原样进包，二进制走 blobs/*）都算媒体，都带走。
                                      if (item.image && (item.image.startsWith('data:') || isBlobRef(item.image))) {
                                          acc[item.id] = item.image;
                                      }
                                      return acc;
                                  }, {}),
                                  backgrounds: {
                                      chat: c.chatBackground,
                                      date: c.dateBackground,
                                      dateEntry: c.dateEntryBackground,
                                      roomWall: c.roomConfig?.wallImage,
                                      roomFloor: c.roomConfig?.floorImage
                                  }
                              };
                              return processObject(extracted, `characters[${index}](id=${String(c.id).slice(0, 80)})`);
                          }
                          // 媒体包只带自定义 App 的图标，恢复时补到本机已装的同一个 App 上；代码和数据跟文字包走。
                          if (mode === 'media_only' && storeName === 'custom_apps') {
                              // 用户换过图标的再带上包里原图标的留底（packageIcon），没换过的没有这个字段。
                              return item.icon ? processObject({ id: item.id, icon: item.icon, packageIcon: item.packageIcon }, `custom_apps[${index}](id=${String(item.id).slice(0, 80)})`) : undefined;
                          }
                          if (mode === 'media_only' && isPhotoMediaStore(storeName)) {
                              const media = photoMediaRow(storeName, item);
                              return media && processObject(media, `${storeName}[${index}](id=${String(item.id).slice(0, 80)})`);
                          }
                          if (storeName === 'messages' && isPlainBackupMessage(item, mode === 'text_only')) return item;
                          // 会收图片补丁的表都要置空，两边对得上；第三方 App 的内容原样带走，只有图标置空
                          if (mode === 'text_only') return isOpaqueStore(storeName) ? stripOpaqueRow(storeName, item)
                              : isImagePatchStore(storeName) ? stripTextOnlyMedia(item) : item;
                          if (noImageStores.has(storeName)) return item;
                          return processObject(item, `${storeName}[${index}]`);
                      },
                  });
                  if (storeName === 'memory_links') {
                      await graphSnapshot?.close();
                      graphSnapshot = undefined;
                  }
                  // mediaAssets starts as [] in metadata; don't serialize it twice.
                  delete (backupData as Record<string, unknown>)[field];
                  if (storeName === 'characters' && mode !== 'text_only') {
                      await ensureCompanionVoiceAssetIdsForBackup(companionVoiceAssetIdsForBackup);
                  }
                  await new Promise(resolve => setTimeout(resolve, 0));
                  continue;
              }

              // Singleton stores keep their original restore semantics.
              const storedData = await DB.getRawStoreData(storeName);
              if (patches && Array.isArray(storedData)) for (const row of storedData) addImagePatch(storeName, keyPath, row);
              const rawData = includeApiKeys ? storedData
                  : Array.isArray(storedData) ? storedData.map(row => stripStoreRow(storeName, row)) : stripStoreRow(storeName, storedData);
              if (storeName === 'user_profile' && mode === 'media_only') {
                  if (rawData[0]) backupData.userProfileMedia = processObject(userProfileMedia(rawData[0]), storeName);
                  continue;
              }
              const processedData = mode === 'text_only'
                  ? stripTextOnlyMedia(rawData) : processObject(rawData, storeName);
              switch (storeName) {
                  case 'user_profile': if (processedData[0]) backupData.userProfile = processedData[0]; break;
                  case 'bank_data': {
                      if (Array.isArray(processedData)) {
                          const mainState = processedData.find((item: any) => item.id === 'main_state');
                          const dollhouseRecord = processedData.find((item: any) => item.id === 'dollhouse_state');
                          backupData.bankState = mainState ? { ...mainState, id: undefined } : undefined;
                          backupData.bankDollhouse = dollhouseRecord?.data || undefined;
                      }
                      break;
                  }
                  case 'life_sim': backupData.lifeSimState = Array.isArray(processedData) ? (processedData[0] || null) : (processedData || null); break;
                  case 'vr_music': backupData.vrMusicRoom = Array.isArray(processedData) ? (processedData[0] || undefined) : (processedData || undefined); break;
                  case 'vr_guestbook': backupData.vrGuestbook = Array.isArray(processedData) ? (processedData[0] || undefined) : (processedData || undefined); break;
                  default: throw new Error(`未配置备份字段：${storeName}`);
              }
              await new Promise(resolve => setTimeout(resolve, 10));
          }

          if (patchWriter) prewrittenStores.imagePatches = await patchWriter.finish();
          if (textAssetWriter) prewrittenStores.textAssets = await textAssetWriter.finish();

          setOp({ status: 'processing', message: '正在写备份目录 · 总进度约 80%', progress: 80 });
          exportTrace.step('写出分片');

          // --- v2 分片序列化（替代老的单根 data.json）---
          // 不再把所有数据拼成一根 data.json：单根字符串逼近 ~512M 会确定性 RangeError。
          // 改成每个数组字段分片写进 stores/<field>.NNN.json、其余非数组字段进 metadata.json、
          // 收尾写 manifest.json 当导入契约。导入端按 manifest 把各片拼回与这里完全相同的 data
          // 对象，喂给原封不动的 importFullData——还原语义（clear-and-add / merge / 单例 /
          // media_only 补丁……）不在这里重写。详见 utils/backupFormat.ts。
          await writeV2Backup(
              zip as unknown as ZipFileWriter,
              backupData as Record<string, any>,
              {
                  mode,
                  createdAt: Date.now(),
                  assetCount,
                  prewrittenVectors,
                  prewrittenStores,
                  onYield: () => new Promise<void>(r => setTimeout(r, 0)),
                  onSerialized: collectSerialized,
              },
          );

          assetDedupMap.clear(); // release old base64 dedup keys before compression

          // v3 blob 旁路收尾：被引用令牌的 Blob 直写 blobs/<id>（原文件字节，全程不经
          // base64），附 blobs/index.json。图已丢的令牌跳过——死令牌留在 JSON 里，
          // 恢复端渲染为空，与 v2 置空串的用户可见结果等价。
          if (collectSerialized && referencedBlobTokens.size > 0) {
              setOp({ status: 'processing', message: '正在打包图片和附件 · 总进度约 80%', progress: 80 });
              exportTrace.step('打包图片二进制', 0, referencedBlobTokens.size, '张');
              let lastBlobReport = 0;
              let lastBlobYield = performance.now();
              const { missing } = await writeBlobsToZip(
                  zip as unknown as ZipFileWriter,
                  referencedBlobTokens,
                  getBlobForRef,
                  {
                      onYield: async () => {
                          if (performance.now() - lastBlobYield < 16) return;
                          await new Promise<void>(resolve => setTimeout(resolve, 0));
                          lastBlobYield = performance.now();
                      },
                      onProgress: (done, total) => {
                          if (performance.now() - lastBlobReport < 250 && done < total) return;
                          lastBlobReport = performance.now();
                          const progress = 80 + 10 * done / total;
                          setOp({ status: 'processing', progress, message: `正在打包图片和附件\n${done.toLocaleString()} / ${total.toLocaleString()} 项 · 总进度约 ${Math.floor(progress)}%` });
                      },
                  },
              );
              if (missing.length > 0) {
                  console.warn(`备份时 ${missing.length} 个图片令牌已无对应数据，已跳过:`, missing);
                  missingAssets.push(...missing.map(token => ({ id: token.slice('blobref:'.length), locations: [] })));
              }
          }
          writeMissingBackupAssets(zip as unknown as ZipFileWriter, missingAssets);

          if (malformedImageCount > 0) {
              zip.file(
                  'diagnostics/malformed-images.json',
                  JSON.stringify(buildMalformedImageDiagnostics({
                      createdAt: new Date().toISOString(),
                      mode,
                      total: malformedImageCount,
                      items: malformedImageDiagnostics,
                  }), null, 2),
              );
          }

          // 进度提示：每 ~5% 更新一次（避免高频 React 重渲染），同时让进度
          // 条按尾段待写字节推进。
          let lastReportedPercent = -10;
          const onZipProgress = (metadata: { percent: number }) => {
              const p = metadata.percent;
              exportTrace?.step('压缩', Math.floor(p), 100, '%');
              if (p - lastReportedPercent >= 5 || (p >= 99 && lastReportedPercent < 99)) {
                  lastReportedPercent = p;
                  setOp({
                      status: 'processing',
                      message: `正在写出 ZIP · 总进度约 ${90 + Math.floor(p * 0.09)}%`,
                      progress: 90 + Math.floor(p * 0.09),
                  });
              }
          };
          const content = exportOptions.nativeFile ? await zip.generateFile(onZipProgress) : await zip.generateBlob(onZipProgress);

          setOp({ status: 'idle', message: '', progress: 100 });
          exportOptions.onMissingAssets?.(missingAssets);
          if (missingAssets.length) toast(missingBackupAssetsSummary(missingAssets), 'info');
          if (malformedImageCount > 0) {
              console.warn(`[Backup] 备份已完成，已从导出副本跳过 ${malformedImageCount} 处损坏图片`, malformedImageDiagnostics);
              toast(`备份已生成，已跳过 ${malformedImageCount} 处无法恢复的损坏图片；其他数据已正常保存`, 'info');
          }
          return content;

      } catch (e: any) {
          const errMsg = e == null ? 'IndexedDB transaction aborted' : formatUnknownError(e, '未知错误');
          if (exportOptions.signal?.aborted) {
              setOp({ status: 'idle', message: '', progress: 0 });
              throw exportOptions.signal.reason;
          }
          console.error("Export Failed", e ?? errMsg);
          setOp({ status: 'idle', message: '', progress: 0 });
          // Older mobile engines may ignore ErrorOptions.cause. Keep the IDB error
          // available to Settings without matching the localized diagnostic text.
          const failure = new Error("导出失败: " + errMsg);
          if (e != null) Object.defineProperty(failure, 'cause', { value: e, configurable: true });
          throw failure;
      } finally {
          await graphSnapshot?.close().catch(() => undefined);
          await archive?.abort();
          exportTrace?.clear();
      }
    };
    return quiet ? run() : withScreenAwake(run);
  }) as OSContextType['exportSystem'];

  const importSystem = (
      fileOrJson: File | string,
      importOptions: ImportSystemOptions = {},
  ): Promise<void> => withScreenAwake(async () => {
      const sourceName = typeof fileOrJson === 'string' ? 'json' : fileOrJson.name;
      const sourceSize = typeof fileOrJson === 'string'
          ? (typeof Blob !== 'undefined' ? new Blob([fileOrJson]).size : fileOrJson.length)
          : fileOrJson.size;
      const restoredAssetFiles = new Set<string>();
      let totalAssetFiles = 0;
      let lastProgress = 0;
      let lastCurrent = '解析备份文件';
      let lastCurrentFile: string | undefined;
      let lastCurrentFileSize: number | undefined;
      const importMarker = createImportProgressMarker(sourceName);
      const importProgress = createImportProgress();
      let spaceStart = 2;
      let lastUiTurn = performance.now();
      let lastDisplayAt = -Infinity, lastDisplayStage = '';
      const yieldImportUI = async () => {
          if (performance.now() - lastUiTurn < 16) return;
          await new Promise<void>(resolve => setTimeout(resolve, 0));
          lastUiTurn = performance.now();
      };

      const buildImportMessage = (headline: string, update: ImportProgressUpdate = {}) => {
          const lines = [headline];
          const current = update.current ?? lastCurrent;
          const currentFile = update.currentFile ?? lastCurrentFile;
          const currentFileSize = update.currentFileSize ?? lastCurrentFileSize;
          if (current) lines.push(`当前部分：${current}`);
          if (typeof update.itemTotal === 'number' && update.itemTotal > 0) {
              lines.push(`条目：${update.itemDone || 0}/${update.itemTotal}`);
          }
          if (currentFile) {
              const sizeText = formatBytes(currentFileSize);
              const files = update.assetDone === undefined ? '' : `已读素材 ${update.assetDone.toLocaleString()} 项 · `;
              lines.push(`当前文件：${files}${currentFile}${sizeText ? ` · ${sizeText}` : ''}`);
          }
          if (sourceName !== 'json' && update.current === '解析备份文件') {
              const sizeText = formatBytes(sourceSize);
              lines.push(`备份：${sourceName}${sizeText ? ` · ${sizeText}` : ''}`);
          }
          return lines.join('\n');
      };

      const showImportProgress = (
          phase: string,
          headline: string,
          progress: number,
          update: ImportProgressUpdate = {}
      ) => {
          if (update.current !== undefined) lastCurrent = update.current;
          if (update.currentFile !== undefined) lastCurrentFile = update.currentFile;
          if (update.currentFileSize !== undefined) lastCurrentFileSize = update.currentFileSize;
          lastProgress = Math.max(lastProgress, Math.min(99, Math.max(0, progress)));
          // Image reads and database batches alternate within the same section.
          const displayStage = (phase === 'assets' ? 'database' : phase) + '/' + lastCurrent;
          const first = lastDisplayAt === -Infinity;
          if (displayStage === lastDisplayStage && performance.now() - lastDisplayAt < 160) return;
          lastDisplayStage = displayStage;
          lastDisplayAt = performance.now();
          importMarker.update(phase, {
              sourceSize,
              assetDone: restoredAssetFiles.size,
              assetTotal: totalAssetFiles || undefined,
              ...update,
          });
          const message = buildImportMessage(headline, update);
          importProgress.publish({message, progress: lastProgress, itemDone: update.itemDone, itemTotal: update.itemTotal});
          if (first) setSysOperation({status: 'processing', message, progress: lastProgress, importProgress});
      };

      // 包里个别图片坏了（CRC 不符、解压失败）按缺图跳过，恢复照常完成。清单在刷新前存到本机，重启后弹一次提示：
      // 不能停在这里等用户点确认，页面还带着恢复前的内存状态，后台写入会把旧状态写进刚恢复的库。
      const damagedAssets: BackupMissingAsset[] = [];
      const noteDamagedAsset = (id: string, detail?: DamagedAssetDetail) => {
          if (!damagedAssets.some(item => item.id === id)) damagedAssets.push({ id, locations: [], reason: 'damaged', ...detail });
      };
      const damagedAssetRows = new Set<string>();
      const outdatedApps: string[] = [];
      const onOutdatedCustomApps = (names: string[]) => { outdatedApps.push(...names.filter(name => !outdatedApps.includes(name))); };
      const unmatchedMedia: UnmatchedMedia = { characters: 0, users: 0 };
      const onUnmatchedMedia = ({ characters, users }: UnmatchedMedia) => {
          unmatchedMedia.characters += characters;
          unmatchedMedia.users += users;
      };
      const reportDamagedAssets = () => {
          if (unmatchedMedia.characters || unmatchedMedia.users) {
              console.warn(`[backup] 媒体备份与本机对不上：characters 表 ${unmatchedMedia.characters} 条、用户 ${unmatchedMedia.users} 个，相关图片未恢复`);
          }
          if (damagedAssets.length) console.warn('[backup] 备份包里已损坏、恢复时跳过的素材:', damagedAssets.map(item => item.id));
          // 整套不带自定义 App 的构建更新后也用不了，不提示；App 的数据恢复与否都有日志
          saveRestoreDamagedAssets(damagedAssets, localStorage, packageHas('customApps') ? outdatedApps : [], unmatchedMedia);
      };

      // 两条用户空间路径共用：写库前一刻才记标记；迁入为新用户失败时新空间已删干净，本机数据原样，标记随之清掉。
      const userSpaceWriteHooks = {
          onBeforeWrite: () => {
              importMarker.beginWrite();
              // 备份可能带进旧格式的记忆向量，重启后要重新扫一遍。
              invalidateVectorCompactScan();
              showImportProgress('database', '正在写入用户空间...', lastProgress, { current: '写入用户空间' });
          },
          onRolledBack: () => importMarker.clear(),
          onDamagedAsset: noteDamagedAsset,
          onOutdatedCustomApps,
          onUnmatchedMedia,
          // 检查阶段也会回调；importMarker.update 在 beginWrite 之前什么都不写，所以不会提前留下「导入中」标记。
          onProgress: (p: import('../utils/userSpaceBackup').UserSpaceRestoreProgress) => {
              showImportProgress('database', `${p.stage}...`, spaceStart + p.ratio * (98 - spaceStart), {
                  stage: p.stage, current: p.current ?? '', itemDone: p.rowsDone ?? p.done, itemTotal: p.rowsTotal ?? p.total,
              });
          },
      };

      const ask = {
          confirmCanaryRestore: importOptions.confirmCanaryRestore && (() => importProgress.waitFor(importOptions.confirmCanaryRestore!())),
          confirmLegacyEmotionApi: importOptions.confirmLegacyEmotionApi && (() => importProgress.waitFor(importOptions.confirmLegacyEmotionApi!())),
          confirmBackendRestore: importOptions.confirmBackendRestore && ((url: string) => importProgress.waitFor(importOptions.confirmBackendRestore!(url))),
      };
      const confirmRestore = async (plan: BackupRestorePlan) => {
          if (importOptions.asNewUsers || !importOptions.confirmRestore) return;
          if (!await importProgress.waitFor(importOptions.confirmRestore(plan))) throw new BackupImportCancelledError();
      };

      const countZipAssetFiles = (zip: BackupZipReader) => (
          Object.values(zip.files).filter(file => !file.dir && file.name.startsWith('assets/')).length
      );

      showImportProgress('parsing', '正在解析备份文件...', 1, { current: '解析备份文件', sourceSize });
      let zip: BackupZipReader | null = null;
      let skipDamagedAsset: ReturnType<typeof createDamagedPictureGuard> | null = null;
      try {
          await localDocuments.flushLocalDocuments();
          let data: FullBackupData;

          if (typeof fileOrJson === 'string') {
              data = JSON.parse(fileOrJson);
              await confirmRestore({ kind: 'current' });
          } else {
              // 按文件头判断格式，不看文件名：云端下载落盘的临时文件名不带 .zip。
              if (await detectBackupFileKind(fileOrJson) === 'json') {
                  const text = await fileOrJson.text(); // 读取放在 try 外面：读文件失败原样抛出，不说成格式无效
                  try {
                      data = JSON.parse(text);
                  } catch (e) {
                      throw new Error("无效的文件格式，请上传 .zip 或 .json");
                  }
                  await confirmRestore({ kind: 'current' });
              } else {
                  // 只读包尾的目录，条目用到才按字节范围读；动态加载，zip.js 不进主包。
                  const { openBackupZip } = await import('../utils/backupZipReader');
                  const loadedZip = zip = await openBackupZip(fileOrJson);
                  skipDamagedAsset = createDamagedPictureGuard(loadedZip);
                  if (loadedZip.file('user-spaces.json')) {
                      const { importUserSpaces } = await import('../utils/userSpaceBackup');
                      const spaceManifest = JSON.parse(await loadedZip.file('user-spaces.json')!.async('string'));
                      const plan = planSpaceRestore(spaceManifest, userProfile.name);
                      // 媒体包里的用户都不在本机时没有可确认的内容，由 importUserSpaces 说明原因。
                      if (plan.kind !== 'media' || plan.fill.length) await confirmRestore(plan);
                      await enforceCanaryBackupGate(spaceManifest, { confirmCanaryRestore: ask.confirmCanaryRestore });
                      if (ask.confirmLegacyEmotionApi
                          && await spaceArchiveHasLegacyEmotionApi(spaceManifest, path => loadedZip.file(path)?.async('string') ?? Promise.resolve(null))
                          && !await ask.confirmLegacyEmotionApi()) throw new BackupImportCancelledError();
                      const allowBackend = !importOptions.asNewUsers && backupHasBackendConnection(spaceManifest.backend) && ask.confirmBackendRestore
                          ? await ask.confirmBackendRestore(String(spaceManifest.backend.workerUrl).trim()) : false;
                      const imported = await importUserSpaces(loadedZip, allowBackend, { ...userSpaceWriteHooks, asNewUsers: importOptions.asNewUsers });
                      await localDocuments.flushLocalDocuments();
                      // 本页的数据库和本地设置绑定在打开时的用户上，切换只影响刷新后打开谁，下面的收尾仍写在原来的用户里。
                      const next = importOptions.asNewUsers ? imported[0].id
                          : spaceManifest.mode === 'media_only' ? SESSION_SPACE_ID : spaceAfterRestore(imported);
                      selectUserSpace(next); // 留在当前用户也写一次：另一个标签页可能切换过
                      importMarker.clear();
                      setSysOperation({ status: 'idle', message: '', progress: 0 });
                      reportDamagedAssets();
                      window.location.reload();
                      return;
                  }
                  await confirmRestore({ kind: 'current', ...await readBackupSummary(loadedZip) });
                  totalAssetFiles = countZipAssetFiles(loadedZip);
                  // 旧格式三代都从这里进：v2/v3 的分片字段先是占位、写库用到时才读，v1 的 data.json 整个读入。
                  // 校验不过直接抛错——此时 importFullData 还没调，DB 一字未动。
                  data = await openLegacyBackup(loadedZip, {
                      onVerifyRows: (field, done, total, fraction) => {
                          const label = field === 'memoryLinks' ? '记忆关系' : field === 'memoryNodes' ? '记忆节点'
                              : field === 'galleryImages' ? '相册图片' : '聊天记录';
                          showImportProgress('parsing', '正在校验备份分片…', 5 + 23 * fraction,
                              { current: label, itemDone: done, itemTotal: total, currentFile: '' });
                      },
                      onVectorVerifyProgress: (done, total) => {
                          showImportProgress('parsing', '正在校验记忆向量…', 28 + 2 * done / Math.max(1, total), {
                              current: '记忆向量（MiB）', itemDone: Math.ceil(done / 1048576), itemTotal: Math.ceil(total / 1048576),
                          });
                      },
                      onYield: yieldImportUI,
                      onShardProgress: (field, idx, total, fraction) => {
                          showImportProgress('parsing', '正在解析备份分片...',
                              5 + 23 * (fraction ?? idx / Math.max(1, total)),
                              { current: `分片 ${field}` });
                      },
                      // 收藏语音和歌曲的字节在 JSON 之外。校验阶段逐份核对后丢掉，缺文件时在写库前中止，内容损坏的只跳过那一份；
                      // 写库时按批把标记换回 Blob，内存里只有一批。
                      rowBytes: voiceRowBytes,
                      onFieldReadFor: 'assets',
                      onFieldRead: async (field, rows, checking) => {
                          if (field === 'assets') {
                              await (checking ? checkVoiceMessageBlobs : restoreVoiceMessageBlobs)(rows, async path => loadedZip.file(path)?.async('uint8array') ?? null, {
                                  skip: skipDamagedAsset!,
                                  onDamaged: async id => {
                                      if (damagedAssetRows.has(id)) return; // 写库时会再读一遍，以第一次的结果为准
                                      damagedAssetRows.add(id);
                                      noteDamagedAsset(id, { kind: 'audio', kept: !importOptions.asNewUsers && await DB.getAssetRaw(id) !== null });
                                  },
                              });
                          }
                      },
                  }) as FullBackupData;
              }
          }

          // 救援页导出的云端碎片（docs/amsg2-rescue.md）：先转成备份，再一律迁入为新用户。
          // 不管点的是哪个导入按钮都不走覆盖恢复，救回来的东西比本机少，不能拿它盖掉现有数据。
          if (isAmsgRescueExport(data)) {
              const { backup, summary } = rescueExportToBackup(data);
              trackEvent('导入救援文件', buildRescueImportAnalytics(summary));
              data = backup;
              importOptions = { ...importOptions, asNewUsers: true };
          }

          // 必须发生在 restoreAssetsInPlace / DB.importFullData 之前：不受支持的第三方
          // 备份一旦命中特征就整包拒绝，不能出现“导入了一半才报错”的状态。
          assertSupportedSullyBackup(data);
          await enforceCanaryBackupGate(data as any, { confirmCanaryRestore: ask.confirmCanaryRestore });
          if (ask.confirmLegacyEmotionApi && await backupHasLegacyEmotionApi(data)
              && !await ask.confirmLegacyEmotionApi()) throw new BackupImportCancelledError();
          if (importOptions.asNewUsers) {
              spaceStart = Math.max(2, lastProgress);
              showImportProgress('database', '正在迁入独立用户...', spaceStart, { current: '整理聊天、记忆与素材关联' });
              const { importLegacyAsIndependentUser } = await import('../utils/legacyIndependentUserImport');
              const imported = await importLegacyAsIndependentUser(data, zip, userSpaceWriteHooks);
              await localDocuments.flushLocalDocuments();
              selectUserSpace(imported[0].id);
              importMarker.clear();
              setSysOperation({ status: 'idle', message: '', progress: 0 });
              reportDamagedAssets();
              window.location.reload();
              return;
          }

          // importFullData 会逐项释放字段，在写库前识别旧补图包，供恢复收尾使用。
          const mediaOnly = isMediaOnlyBackup(data);
          // 带补丁的媒体包：下面这些字段留给旧版本应用读，图片已在补丁里，设置不跟着回滚（docs/backup-pipeline.md「媒体包按值带图」）。
          const patchReport = mediaOnly && data.imagePatches !== undefined ? createPatchReport() : undefined;
          if (patchReport) for (const field of ['theme', 'customIcons', 'appearancePresets', 'socialAppData', 'roomCustomAssets', 'desktopSkinLocal'] as const) delete data[field];
          const replacesPrimaryHistory = !mediaOnly
              && (Object.prototype.hasOwnProperty.call(data, 'characters')
                  || Object.prototype.hasOwnProperty.call(data, 'messages'));

          // 协同文件先完整读出并校验，再开始写任何主数据库。索引损坏或 ZIP 缺项时整包中止；
          // 单个附件内容损坏或大小不符只跳过这一份，恢复后提示。
          let collaborationAssetRecords: Array<{ id: string; blob: Blob; createdAt: number }> | undefined;
          const damagedAttachments: string[] = [];
          const noteDamagedAttachment = async (id: string) => {
              const { CollaborationStore } = await import('../features/collaboration/store');
              damagedAttachments.push(id);
              noteDamagedAsset(`collaboration:${id}`, { kind: 'attachment', kept: await CollaborationStore.getAsset(id) !== null });
          };
          if (data.collaborationAssetIndex !== undefined) {
              const collaborationAssetIndex = await readBackupField(data.collaborationAssetIndex);
              collaborationAssetRecords = [];
              if (collaborationAssetIndex.length > 0 && !zip) {
                  throw new Error('损坏的备份包：协同文件缺少 ZIP 数据');
              }
              for (let index = 0; index < collaborationAssetIndex.length; index++) {
                  const item = collaborationAssetIndex[index];
                  if (!item?.id || !item.path?.startsWith('collaboration/assets/')) {
                      throw new Error('损坏的备份包：协同文件索引无效');
                  }
                  const entry = zip?.file(item.path);
                  if (!entry) throw new Error(`损坏的备份包：缺少协同文件 ${item.path}`);
                  const bytes = await skipDamagedAsset!(() => entry.async('uint8array'));
                  if (!bytes) { await noteDamagedAttachment(item.id); continue; }
                  if (typeof item.size === 'number' && item.size >= 0 && !indexSizeMatches(item.size, bytes.byteLength)) {
                      console.warn(`[backup] 协同文件大小与索引不符，已跳过：${item.path}（索引 ${item.size}，实际 ${bytes.byteLength}）`);
                      await noteDamagedAttachment(item.id);
                      continue;
                  }
                  const fileBytes = new Uint8Array(bytes.byteLength);
                  fileBytes.set(bytes);
                  collaborationAssetRecords.push({
                      id: item.id,
                      blob: new Blob([fileBytes.buffer], { type: item.mimeType || 'application/octet-stream' }),
                      createdAt: Number(item.createdAt) || Date.now(),
                  });
                  if (index % 10 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
              }
          }

          // v3 blob 旁路：令牌原样在 JSON 里，二进制在 blobs/*。readBlobsIndex 先把索引
          // 与文件齐全性验完（此时一个字节没写），再按原令牌 id 写回 blob_assets——令牌
          // 身份保住，JSON 引用零改写、零重编码。中途失败直接中止导入：主数据尚未写库，
          // 已写回的部分只是孤儿 blob，由手动 GC 收口。v2 老包没有索引文件，这里是 no-op。
          const blobEntries = zip ? await readBlobsIndex(zip as unknown as ZipFileReader) : [];

          // 备份里带着 Worker 后端连接时先问一句。谁拿到这个文件都能连上那台 Worker：
          // 不问就连的话，导入者的 API 凭据和聊天上下文会写进别人那台 D1，而 ta 自己
          // 毫不知情；分享备份的那位也没同意把后端借出去。不点头就只还原几个开关。
          let allowBackendConnection = false;
          const backupBackendConfig = (data as any)?.amsg2GlobalConfig;
          if (backupHasBackendConnection(backupBackendConfig) && ask.confirmBackendRestore) {
              allowBackendConnection = await ask.confirmBackendRestore(
                  String(backupBackendConfig.workerUrl).trim(),
              );
          }

          if (data.characters && listUserSpaces().length > 1) {
              await (await import('../utils/userSpaceData')).assertUniqueSpaceCharacters(new Map([[SESSION_SPACE_ID, await readBackupField(data.characters)]]));
          }
          // 不含 API 密钥的备份：写库前把本机现有的密钥抄一份，恢复完填回仍为空的位置（utils/backupSecrets.ts）。
          let secretTarget: SecretTarget | undefined;
          let keptSecrets: SecretSnapshot | undefined;
          if (data.apiKeysStripped === true) {
              const { openCollaborationSpace } = await import('../features/collaboration/store');
              secretTarget = { storage: localStorage, db: await openDB(), collab: await openCollaborationSpace(SESSION_SPACE_ID) };
              keptSecrets = await captureLocalSecrets(secretTarget);
          }
          // 只读校验到此全部通过，下面第一次写库（先图片库、后各表），从这里起中断才需要提示重新导入。
          importMarker.beginWrite();
          // Validated binary pages restore compact Uint8Arrays. An existing
          // migration receipt stays valid; legacy arrays still invalidate it.
          if (data.memoryVectors && !pendingBackupField(data.memoryVectors)?.pages) invalidateVectorCompactScan();
          if (zip && blobEntries.length > 0) {
              await restoreBlobsFromZip(
                  zip as unknown as ZipFileReader,
                  blobEntries,
                  restoreBlobRef,
                  {
                      restoreBatch: async rows => (await import('../utils/sharedBlobPool')).restoreSharedPictures(rows),
                      onYield: yieldImportUI,
                      onProgress: (done, total, id) => {
                          showImportProgress('assets', '正在恢复图片二进制...',
                              30 + (done / Math.max(1, total)) * 12,
                              { current: '图片与附件', itemDone: done, itemTotal: total, currentFile: id });
                      },
                      onDamaged: entry => noteDamagedAsset(entry.id),
                  },
              );
          }

          const hadAssetStoreBackup = data.assets !== undefined;
          const hadCustomIconsBackup = data.customIcons !== undefined;
          const hadAppearancePresetsBackup = data.appearancePresets !== undefined;

          const restoreImageCache = createRestoreImageCache();
          let importedMarket = false;
          let legacyMarketMirror: string | undefined;
          let legacyDocuments: Record<string, string> = {};
          let writingSection: {label: string; itemDone?: number; itemTotal?: number} | undefined;
          const restoreAssetsInPlace = async (root: any, label = '数据'): Promise<void> => {
              if (label === '系统资源' && Array.isArray(root)) {
                  const mirror = root.find(row => row?.id === 'ls_mirror_v1');
                  const raw = takeLegacyMarketMirror(mirror);
                  if (mirror && mediaOnly) root.splice(root.indexOf(mirror), 1);
                  if (mirror) legacyDocuments = filterBackupMirror(mirror, data.localDocuments, undefined, !!data.sarLocalState);
                  if (!mediaOnly && !data.sarLocalState && raw !== undefined) legacyMarketMirror = raw;
              }
              if (!zip || !skipDamagedAsset) return;
              const progress = (filename: string, size: number | undefined, fileCount: number) => {
                  showImportProgress('assets', '正在恢复素材...', Math.max(35, lastProgress), {
                      current: label,
                      itemDone: writingSection?.label === label ? writingSection.itemDone : undefined,
                      itemTotal: writingSection?.label === label ? writingSection.itemTotal : undefined,
                      currentFile: filename,
                      currentFileSize: size,
                      assetDone: restoredAssetFiles.size,
                      assetTotal: totalAssetFiles || fileCount,
                  });
              };
              await restoreAssetFilesInPlace(zip, root, {
                  cache: restoreImageCache,
                  skipDamaged: skipDamagedAsset,
                  onFile: progress,
                  onRestored: (filename, size, fileCount) => {
                      restoredAssetFiles.add(filename);
                      progress(filename, size, fileCount);
                  },
                  onDamaged: filename => noteDamagedAsset(`assets/${filename}`),
                  onYield: yieldImportUI,
              });
          };

          const weights = new Map([
              ['相册图片', data.galleryImages?.length ?? 0],
              ['聊天记录', data.messages?.length ?? 0], ['记忆节点', data.memoryNodes?.length ?? 0],
              ['记忆关系', data.memoryLinks?.length ?? 0], ['记忆向量', data.memoryVectors?.length ?? 0],
          ]);
          const extraWeight = [...weights.values()].reduce((sum, n) => sum + Math.max(0, n - 1), 0);
          let completedWeight = 0;
          const verifiedShare = new Map<string, number>();
          const dbStart = Math.max(35, lastProgress);
          showImportProgress('database', '正在写入数据库...', dbStart, { current: '准备写入数据库', currentFile: '' });
          suppressFeedbackInvitation();
          await DB.importFullData(data, {
              damagedAssets: damagedAssetRows,
              allowBackendConnection,
              onMarketRestored: () => { importedMarket = true; },
              onOutdatedCustomApps,
              onUnmatchedMedia,
              patchReport,
              beforeWrite: restoreAssetsInPlace,
              backupAssetSize: path => zip?.file(path)?.uncompressedSize,
              beforeWriteOnlyForLegacyPictures: true,
              onProgress: progress => {
                  const section = progress.label.replace(/^核对/, '');
                  writingSection = progress;
                  const weight = Math.max(1, weights.get(section) ?? 1);
                  const ratio = progress.itemTotal ? Math.min(1, (progress.itemDone ?? 0) / progress.itemTotal) : 0;
                  // A comparison can fall back to writing: account for the section once.
                  const comparing = progress.label.startsWith('核对');
                  if (comparing) verifiedShare.set(section, 0.5 * ratio);
                  const verified = verifiedShare.get(section) ?? 0;
                  const contribution = weight * (comparing ? verified : verified + (1 - verified) * ratio);
                  if (progress.stage === 'done') completedWeight += weight;
                  const done = completedWeight + (progress.stage === 'done' ? 0 : contribution);
                  const dbProgress = dbStart + (90 - dbStart) * Math.min(1, done / Math.max(1, progress.sectionTotal + extraWeight));
                  showImportProgress('database', '正在写入数据库...', dbProgress, {
                      current: progress.stage === 'done' ? `${progress.label}完成` : progress.label,
                      currentFile: '',
                      itemDone: progress.itemDone,
                      itemTotal: progress.itemTotal,
                  });
              },
          });

          // 写库没用到的分片字段（协同工作、几个设置数组）都不大，一次读进来，下面照常当普通对象用。
          await loadAllBackupFields(data);

          const hasCollaborationBackup = data.collaborationSessions !== undefined
              || data.collaborationMessages !== undefined
              || data.collaborationCategories !== undefined
              || data.collaborationSettings !== undefined
              || collaborationAssetRecords !== undefined;
          if (hasCollaborationBackup) {
              showImportProgress('database', '正在恢复协同工作...', 91, { current: '协同窗口与文件', currentFile: '' });
              const { CollaborationStore } = await import('../features/collaboration/store');
              await CollaborationStore.importBackup({
                  sessions: data.collaborationSessions,
                  messages: data.collaborationMessages,
                  categories: data.collaborationCategories,
                  settings: data.collaborationSettings,
                  assets: collaborationAssetRecords,
              }, {
                  replaceAssets: data.collaborationBackupMode === 'full',
                  keepExistingAssets: !!patchReport,
                  keepAssetIds: damagedAttachments,
              });
          }
          
          showImportProgress('settings', '正在恢复系统设置...', 92, { current: '系统设置', currentFile: '' });
          if (!mediaOnly) {
              if (data.sarLocalState) await restoreAssetsInPlace(data.sarLocalState, 'SAR 存档');
              const sar = data.sarLocalState ?? (!importedMarket && legacyMarketMirror !== undefined
                  ? { version: 1 as const, fishingMarketRaw: legacyMarketMirror } : undefined);
              await restoreSARBackup(sar, { replaceMissing: replacesPrimaryHistory, keepImportedMarket: importedMarket });
          }
          for (const key of MUSIC_DOCUMENT_KEYS) if (data.localDocuments?.[key]) await restoreAssetsInPlace(data.localDocuments[key], '音乐封面');
          restoreLocalDocuments(data.localDocuments, legacyDocuments, mediaOnly);
          if (data.chatInputPreferences !== undefined) saveChatInputPreferences(data.chatInputPreferences);
          if (typeof data.usageReminderEnabled === 'boolean') setUsageReminderEnabled(data.usageReminderEnabled);
          if (data.appLockSettings && typeof data.appLockSettings === 'object') writeAppLockSettings(data.appLockSettings);
          if (data.theme) {
              await restoreAssetsInPlace(data.theme, '系统主题');
              const restoredTheme = mediaOnly ? mergeHomeWidgetMedia(data.theme, theme) : data.theme;
              // 上面 importFullData 已经把自定义 App 写完（或没动本机的），库里这一份就是恢复后装着的 App。
              // 桌面上指向本机没装的 App、或那个 App 已不再登记的组件清掉（比如只恢复了媒体，App 没跟着回来）。
              // 只在这里按库里读出来的列表清，不在桌面渲染时按内存里的已装列表清：那份是异步读的，刚启动时还是空的
              const installedRows = await DB.getCustomApps().catch(() => null);
              await updateTheme(installedRows
                  ? withoutCustomAppWidgets(restoredTheme, customAppWidgetKeeper(installedRows.map(row => ({ id: row.id, widgets: row.manifest?.widgets }))))
                  : restoredTheme);
          }
          if (patchReport) {
              await restoreAssetsInPlace(data.localImagePatches, '本地设置');
              const { privateLocalExcluded } = await import('../utils/userSpaceBackup');
              applyLocalImagePatches(localStorage, data.localImagePatches, key => !privateLocalExcluded(key), patchReport);
              logPatchReport(patchReport);
          }
          if (data.apiConfig) updateApiConfig(data.apiConfig);
          if (data.checkPhoneApi !== undefined) setCheckPhoneApi(data.checkPhoneApi ?? null);
          if (data.apiPresets) savePresets(data.apiPresets);
          if (data.realtimeConfig) updateRealtimeConfig(data.realtimeConfig); // 恢复实时感知配置
          if (data.memoryPalaceConfig) updateMemoryPalaceConfig(data.memoryPalaceConfig); // 恢复记忆宫殿全局配置

          if (data.customIcons !== undefined || data.appearancePresets !== undefined) {
              await restoreAssetsInPlace(data.customIcons, '应用图标');
              await restoreAssetsInPlace(data.appearancePresets, '外观预设');
              // 只读要清的两类键，不整表读（表里有大块语音和歌曲缓存）
              const staleAssets = [
                  ...(data.customIcons !== undefined ? await DB.getAssetsByPrefix('icon_') : []),
                  ...(data.appearancePresets !== undefined ? await DB.getAssetsByPrefix('appearance_preset_') : []),
              ];
              for (const asset of staleAssets) await DB.deleteAsset(asset.id);
              if (data.customIcons) {
                  for (const [appId, iconUrl] of Object.entries(data.customIcons)) {
                      const stored = iconUrl.startsWith('data:') ? await migrateDataUrlToRef(iconUrl) : iconUrl;
                      await DB.saveAsset(`icon_${appId}`, stored);
                  }
              }
              if (data.appearancePresets) {
                  const migratedPresets: AppearancePreset[] = [];
                  for (const preset of data.appearancePresets) {
                      const migrated = await migrateAppearancePresetBlobRefs(preset);
                      migratedPresets.push(migrated);
                      await DB.saveAsset(`appearance_preset_${migrated.id}`, JSON.stringify(migrated));
                  }
                  data.appearancePresets = migratedPresets;
              }
          }

          // Restore Study Room settings
          if (data.studyApiConfig) localStorage.setItem('study_api_config', JSON.stringify(data.studyApiConfig));
          if (data.studyTutorPresets) localStorage.setItem('study_tutor_presets', JSON.stringify(data.studyTutorPresets));

          // Restore 云端配置
          if (data.cloudBackupConfig) localStorage.setItem('os_cloud_backup_config', JSON.stringify(data.cloudBackupConfig));
          if (data.remoteVectorConfig) localStorage.setItem('os_remote_vector_config', JSON.stringify(data.remoteVectorConfig));

          // Restore 推送凭据 (VAPID)
          if (data.pushVapid) localStorage.setItem('push_vapid_v1', JSON.stringify(data.pushVapid));


          if (replacesPrimaryHistory) restoreMemoryPalaceProgress(data.memoryPalaceProgress);

          // Restore Memory Palace 水位线（同时落盘 localStorage 与 IndexedDB 镜像）
          if (data.memoryPalaceHighWaterMarks) {
              for (const [charId, hwm] of Object.entries(data.memoryPalaceHighWaterMarks)) {
                  if (typeof hwm === 'number' && hwm > 0) {
                      await setReliableMemoryPalaceHighWaterMark(charId, hwm);
                  }
              }
          }

          // Restore Memory Palace UI flags（人格检测已跑过 / 首次 banner 已见等）
          if (data.memoryPalaceFlags && typeof data.memoryPalaceFlags === 'object') {
              for (const [key, val] of Object.entries(data.memoryPalaceFlags)) {
                  if (typeof val === 'string') {
                      // 只允许恢复 mp_ 前缀的键，避免导入数据污染其它 localStorage
                      if (key.startsWith('mp_personality_tried_')
                          || key.startsWith('mp_first_archive_notice_')) {
                          localStorage.setItem(key, val);
                      }
                  }
              }
          }

          // Restore Chat 翻译 / 归档 / 润色设置
          if (typeof data.chatTranslateSourceLang === 'string') localStorage.setItem('chat_translate_source_lang', data.chatTranslateSourceLang);
          if (typeof data.chatTranslateTargetLang === 'string') localStorage.setItem('chat_translate_lang', data.chatTranslateTargetLang);
          if (data.chatTranslateEnabledByChar && typeof data.chatTranslateEnabledByChar === 'object') {
              for (const [charId, enabled] of Object.entries(data.chatTranslateEnabledByChar)) {
                  localStorage.setItem(`chat_translate_enabled_${charId}`, enabled ? 'true' : 'false');
              }
          }
          if (data.chatTranslateExpandedByChar && typeof data.chatTranslateExpandedByChar === 'object') {
              for (const [charId, expanded] of Object.entries(data.chatTranslateExpandedByChar)) {
                  localStorage.setItem(`chat_translate_expanded_${charId}`, expanded ? 'true' : 'false');
              }
          }
          if (data.chatTranslateStyleByChar && typeof data.chatTranslateStyleByChar === 'object') {
              for (const [charId, style] of Object.entries(data.chatTranslateStyleByChar)) {
                  if (style === 'bubble' || style === 'subtitle') localStorage.setItem(`chat_translate_style_${charId}`, style);
              }
          }
          if (data.chatTranslateSourceLangByChar && typeof data.chatTranslateSourceLangByChar === 'object') {
              for (const [charId, lang] of Object.entries(data.chatTranslateSourceLangByChar)) {
                  if (typeof lang === 'string') localStorage.setItem(`chat_translate_source_lang_${charId}`, lang);
              }
          }
          if (data.chatTranslateTargetLangByChar && typeof data.chatTranslateTargetLangByChar === 'object') {
              for (const [charId, lang] of Object.entries(data.chatTranslateTargetLangByChar)) {
                  if (typeof lang === 'string') localStorage.setItem(`chat_translate_lang_${charId}`, lang);
              }
          }
          if (data.chatArchivePrompts !== undefined) localStorage.setItem('chat_archive_prompts', JSON.stringify(data.chatArchivePrompts));
          if (typeof data.chatActiveArchivePromptId === 'string') localStorage.setItem('chat_active_archive_prompt_id', data.chatActiveArchivePromptId);
          if (data.characterRefinePrompts !== undefined) localStorage.setItem('character_refine_prompts', JSON.stringify(data.characterRefinePrompts));
          if (typeof data.characterActiveRefinePromptId === 'string') localStorage.setItem('character_active_refine_prompt_id', data.characterActiveRefinePromptId);

          // Restore UI / 偏好
          if (typeof data.scheduleAppTheme === 'string') localStorage.setItem('schedule_app_theme', data.scheduleAppTheme);
          if (typeof data.handbookLifestreamDepth === 'string') localStorage.setItem('handbook_lifestream_depth', data.handbookLifestreamDepth);
          if (typeof data.groupchatContextLimit === 'number') localStorage.setItem('groupchat_context_limit', String(data.groupchatContextLimit));
          if (data.browserConfig && typeof data.browserConfig === 'object') {
              if (typeof data.browserConfig.braveKey === 'string') localStorage.setItem('browser_brave_key', data.browserConfig.braveKey);
              if (typeof data.browserConfig.useRealSearch === 'boolean') localStorage.setItem('browser_use_real_search', data.browserConfig.useRealSearch ? 'true' : 'false');
          }
          if (typeof data.bm25Mode === 'string') localStorage.setItem('bm25_mode', data.bm25Mode);
          if (typeof data.lastActiveCharId === 'string') localStorage.setItem('os_last_active_char_id', data.lastActiveCharId);
          restoreStoryTheaterAppearanceSetting(data.storyTheaterAppearance);
          if (data.dreamCollection && typeof data.dreamCollection === 'object') localStorage.setItem('os_dream_collection', JSON.stringify(data.dreamCollection));
          if (typeof data.gotchiAccentHue === 'string' && /^\d+$/.test(data.gotchiAccentHue)) localStorage.setItem('tama_accent_hue', data.gotchiAccentHue);
          if (data.eventNotifFlags && typeof data.eventNotifFlags === 'object') {
              const { privateLocalExcluded } = await import('../utils/userSpaceBackup');
              for (const [key, val] of Object.entries(data.eventNotifFlags)) {
                  // 只允许 sullyos_ 前缀且排除设备状态键（如通道选择、在飞进度等），避免污染本机状态
                  if (typeof val === 'string' && key.startsWith('sullyos_') && key !== FEEDBACK_INVITATION_KEY && !privateLocalExcluded(key)) {
                      localStorage.setItem(key, val);
                  }
              }
          }
          
          if (data.socialAppData) {
              await restoreAssetsInPlace(data.socialAppData, '动态设置');
              if (data.socialAppData.charHandles) localStorage.setItem('spark_char_handles', JSON.stringify(data.socialAppData.charHandles));
              if (data.socialAppData.userId) localStorage.setItem('spark_user_id', data.socialAppData.userId);
              // 备份里没有保留设置（旧版导出）就清掉本机这份，下次用到时按恢复后的库重定默认值：
              // 否则新装时定下的「最多 300 条」会在下次刷新时删掉刚恢复的旧帖子
              const sparkRetention = parseSparkRetention(JSON.stringify(data.socialAppData.retention ?? null));
              if (sparkRetention) saveSparkRetention(sparkRetention);
              else localStorage.removeItem(SPARK_RETENTION_KEY);
              
              // Restore heavy assets to DB
              if (data.socialAppData.userProfile) await DB.saveAsset('spark_social_profile', JSON.stringify(data.socialAppData.userProfile));
              if (data.socialAppData.userBg !== undefined) await DB.saveAsset('spark_user_bg', data.socialAppData.userBg);
          }
          
          // Restore Room Custom Assets to DB (migrate old format on import)
          if (data.roomCustomAssets) {
              await restoreAssetsInPlace(data.roomCustomAssets, '房间自定义素材');
              const migratedAssets = data.roomCustomAssets.map((a: any) => ({
                  ...a,
                  id: a.id || `asset_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                  visibility: a.visibility || 'public',
              }));
              await DB.saveAsset('room_custom_assets_list', JSON.stringify(migratedAssets));
          }

          // 设置和表都写完了，在读回角色、跟云端对账之前把本机的密钥填回去，上传的凭据才是完整的。
          if (secretTarget && keptSecrets) {
              await restoreLocalSecrets(secretTarget, keptSecrets);
              // 主 API 的凭据同步到点时读的是本地设置，已经填回；实时感知的凭据下面直接拿 data 上传，换成填回后的。
              if (data.realtimeConfig) data.realtimeConfig = JSON.parse(localStorage.getItem('os_realtime_config') || 'null') ?? data.realtimeConfig;
          }

          const restoredChars = await DB.getAllCharacters();
          const groupsList = await DB.getGroups();
          const themes = await DB.getThemes();
          const user = await DB.getUserProfile();
          const books = await DB.getAllWorldbooks();
          const refreshedMounts = await DB.repairMountedWorldbookSwitches(restoredChars, books);
          const chars = restoredChars.map(char => refreshedMounts.get(char.id) ?? char);
          const novelList = await DB.getAllNovels();
          const songList = await DB.getAllSongs();
          
          if (hadAssetStoreBackup || hadCustomIconsBackup || hadAppearancePresetsBackup) {
              // 下面只用图标和外观预设两类键，不整表读
              const assets = [...await DB.getAssetsByPrefix('icon_'), ...await DB.getAssetsByPrefix('appearance_preset_')];
              const loadedIcons: Record<string, string> = {};
              const loadedPresets: AppearancePreset[] = [];
              if (Array.isArray(assets)) {
                  for (const a of assets) {
                      if (a.id.startsWith('icon_')) {
                          const stored = a.data.startsWith('data:') ? await migrateDataUrlToRef(a.data) : a.data;
                          loadedIcons[a.id.replace('icon_', '')] = stored;
                          if (stored !== a.data) await DB.saveAsset(a.id, stored);
                      }
                      if (a.id.startsWith('appearance_preset_')) {
                          try {
                              loadedPresets.push(JSON.parse(a.data));
                          } catch {}
                      }
                  }
              }
              setCustomIcons(loadedIcons);
              loadedPresets.sort((a, b) => b.createdAt - a.createdAt);
              setAppearancePresets(loadedPresets);
          }

          // 导入后的角色清单（下面主动消息 2.0 对账要用规范化之后的那份）
          let importedChars = chars;
          if (chars.length > 0) {
              let importedAutoContextCount = 0;
              let importedContextMigrated = false;
              const normalizedChars = chars.map(c => {
                  const normalized = normalizeCharacterDefaults(normalizeCharacterImpression(c));
                  const migration = migrateCharacterContextRange(normalized);
                  if (migration.migrated) importedContextMigrated = true;
                  if (migration.resetAutoContext) importedAutoContextCount++;
                  return migration.character;
              });
              if (importedContextMigrated) {
                  await Promise.all(normalizedChars.map(c => DB.saveCharacter(c)));
              }
              setCharacters(normalizedChars);
              importedChars = normalizedChars;
              if (importedAutoContextCount > 0) {
                  setTimeout(() => addToast(
                      `导入的旧设置已升级：${importedAutoContextCount} 个全自动记忆角色已使用自适应上下文。`,
                      'info',
                  ), 600);
              }
          }
          if (groupsList.length > 0) setGroups(groupsList);
          if (themes.length > 0) setCustomThemes(themes);
          if (user) { setUserProfile(user); userProfileReadFailedRef.current = false; }
          if (books.length > 0) setWorldbooks(books);
          if (novelList.length > 0) setNovels(novelList);
          if (songList.length > 0) setSongs(songList);

          // ─── 主动消息 2.0：导入后跟云端对一次账 ───
          // 导入换掉了整套角色，worker 那边却还停在导入前：旧档角色的远端任务变成无主任务
          // 到点照样推送，新档角色的 fire_pack 和工具凭据则停格在导入前那一刻。
          // 整段 best-effort：这是恢复流程的收尾，云端够不着不该让已经写好的本地数据回滚。
          try {
              const amsgGlobal = await ActiveMsgStore.getGlobalConfig();
              const amsgWorkerUrl = amsgGlobal.workerUrl?.trim();
              if (amsgWorkerUrl) {
                  if (isAmsg2GloballyEnabled(amsgGlobal)) {
                      const knownCharIds = new Set(importedChars.map(c => c.id));
                      const orphanCharIds = new Set<string>();
                      const remoteTasks = await ActiveMsgClient.listAllTasks();
                      for (const task of remoteTasks) {
                          if (typeof task?.uuid !== 'string') continue;
                          const owner = typeof task?.charId === 'string' ? task.charId : '';
                          if (owner && knownCharIds.has(owner)) continue;
                          // 应用自己发的提醒不属于任何角色，由生活记录按导入后的设置重新对齐。
                          if (parseLifeReminderTarget(owner)) continue;
                          if (owner) orphanCharIds.add(owner);
                          // 「导入即放弃旧数据」：这条任务的主人在新档里已经不存在了（连主人是谁
                          // 都没投影出来的同理），它正属于该一起放弃的部分，取消就是对的。
                          await ActiveMsgClient.cancelTask(task.uuid).catch(() => {});
                      }
                      // 凭据清单是另一条线索：只配过 API、没排过任务的角色在任务表里根本不露面，
                      // 但 credId 的形状是 `char:<charId>/<用途>`，角色身份就编在那个字符串里。
                      try {
                          for (const { credId } of await ActiveMsgClient.listLlmCredentials()) {
                              const parsed = parseCharCredId(credId);
                              if (parsed && !knownCharIds.has(parsed.charId)) orphanCharIds.add(parsed.charId);
                          }
                      } catch (e) {
                          console.warn('[amsg2] 导入后读云端凭据清单失败，孤儿角色可能漏清', e);
                      }
                      // 取消任务只解决「还会不会响」。旧档角色在云端那份上下文（完整角色卡 +
                      // 最近 30 条对话原文，一个角色 32KB 起步）和那几行 API 凭据还留着，而且
                      // 新档里已经没有这个角色，再没有任何一条路会去刷新它或清掉它——角色命名
                      // 空间在 worker 侧没有 TTL，不在这里清就是永久留着。
                      for (const charId of orphanCharIds) {
                          await purgeCloudCharById(charId).catch(() => {});
                      }
                  }
                  // 留下来的角色逐个刷云端快照，同时把导入进来的实时感知凭据传上去。
                  // 总开关暂停期间内部门禁保证零网络，仅在 localStorage 记下脏标，恢复总开关后自动补传。
                  // 走同一个入口：云端提示词是按凭据裁过的，两者必须同进同退。
                  // 有 AI 任务的角色才会真的上传（门在 markAmsgStateDirty 里）。
                  syncAmsgToolConfigAndPrompts(
                      data.realtimeConfig ? gateXhsForPackage(data.realtimeConfig) : realtimeConfig,
                      { characters: importedChars, userProfile: user || userProfile, groups: groupsList },
                  );
                  // 备份里可能有在云端删过的角色；重启后的对账按「来自备份」的口径问用户要不要恢复。
                  try { localStorage.setItem(AMSG_OWNER_CHECK_AFTER_IMPORT_LS_KEY, '1'); } catch { /* 写不进去就按普通口径提示 */ }
              }
          } catch (e) {
              console.warn('[amsg2] 导入后云端对账失败（本地数据已恢复，不受影响）', e);
          }

          await localDocuments.flushLocalDocuments();
          await snapshotLocalStorageMirror().catch(() => {});
          setSysOperation({ status: 'idle', message: '', progress: 100 });
          importMarker.clear();
          reportDamagedAssets();
          addToast('恢复成功，系统即将重启...', 'success');
          setTimeout(() => window.location.reload(), 1500);

      } catch (e: any) {
          if (isBackupImportCancelled(e)) {
              setSysOperation({ status: 'idle', message: '', progress: 0 });
              throw e;
          }
          const msg = e instanceof SyntaxError
              ? 'JSON 格式错误'
              : (e == null ? 'IndexedDB transaction aborted' : formatUnknownError(e, '未知错误'));
          console.error("Import Error:", e ?? msg);
          setSysOperation({ status: 'idle', message: '', progress: 0 });
          importMarker.update('error', {
              sourceSize,
              current: lastCurrent,
              currentFile: lastCurrentFile,
              currentFileSize: lastCurrentFileSize,
              assetDone: restoredAssetFiles.size,
              assetTotal: totalAssetFiles || undefined,
              error: msg,
          });
          const recoveryHint = importMarker.writingStarted && !importOptions.asNewUsers
              ? '\n已进入写入阶段，部分数据可能已替换。请保留原备份，排除故障后用同一文件重新导入。'
              : '';
          throw new Error(`恢复失败: ${msg}${recoveryHint}`, e != null ? { cause: e } : undefined);
      } finally {
          await zip?.close().catch(() => {});
      }
  });

  /**
   * 把这台设备和它名下的云端数据一起归零。
   *
   * 云端那一步必须排在删库**之前**：2.0 的连接信息（worker 地址、主密钥、用户 id）
   * 就住在马上要删掉的 ActiveMsg 库里，删完就再也够不着那台 worker 了——而云端留着的
   * 任务会继续到点跑、继续烧 API 额度、继续往这台设备推消息。
   *
   * 「重置全部数据」是用户明确表达过毁灭意图的操作，所以这里可以真删云端；换地址、
   * 清空地址那几个没有这层意味的操作一律只提示、不动手。
   *
   * 云端没清干净就先不删本地（除非调用方 force）：本地一删，用户连重试的入口都没有了。
   * 判据只看任务和角色上下文这两样——前者不清会继续烧钱，后者是聊天原文；凭据行和推送
   * 订阅没清成只记一笔，不拦着用户重置（老 worker 上压根没有凭据表，拿它当判据会把
   * 一批根本没东西可清的人堵在门口）。
   */
  const resetSystem = async (options?: { force?: boolean }): Promise<ResetSystemResult> => {
    // 清完云端到页面刷新之间也不能再同步：用户标识随后就删，这时传上去的内容用户再也清不掉。
    const releaseCloudWrites = holdCloudWrites();
    try {
      const cleanup = await wipeAmsgCloudDataForReset();
      if (!options?.force && cleanup.status === 'failed') {
        releaseCloudWrites();
        return { status: 'cloud-cleanup-failed', workerUrl: cleanup.workerUrl, detail: cleanup.detail };
      }
      await (await import('../utils/userSpaceData')).resetAllUserSpaces();
      await ActiveMsgStore.deleteDB();
      await localDocuments.flushLocalDocuments();
      window.location.reload();
      return { status: 'done' };
    } catch (e) {
      releaseCloudWrites();
      console.error(e);
      addToast(IS_IOS_PACKAGE ? '重置失败，可删除 App 后重新安装以清空数据' : IS_PACKAGED_APP ? '重置失败，可在手机的应用设置中清除应用数据' : '重置失败，请手动清除浏览器数据', 'error');
      return { status: 'failed' };
    }
  };
  const openApp = (appId: AppID) => {
    // iOS 包不带小红书和自定义 App（docs/ios-package.md）：快捷入口或旧代码直接打开也不进去。
    if (!isAppInPackage(appId)) return;
    // 有挂起的见面时，不管从哪个入口打开见面都回到它：当前角色和见面一起切回去，
    // 同一次渲染里生效，DateApp 挂载第一帧就是那个角色。
    if (appId === AppID.Date && suspendedDateRef.current) setActiveCharacterId(suspendedDateRef.current.charId);
    setActiveApp(appId);
  };
  const closeApp = useCallback(() => setActiveApp(AppID.Launcher), []);
  // 从聊天直接进入某角色的见面：切换当前角色 + 标记自动进入 + 打开见面 App
  const openDateWithChar = (charId: string) => {
    // 和这个角色的见面正挂着：回到那场见面，不另开一场。
    if (suspendedDateRef.current?.charId === charId) { openApp(AppID.Date); return; }
    setActiveCharacterId(charId);
    setDateAutoStartCharId(charId);
    setActiveApp(AppID.Date);
  };
  const consumeDateAutoStart = () => setDateAutoStartCharId(null);
  // iOS 包只运行过审的 App：闸在运行页启动之前（checkCustomAppBeforeLaunch），这里不拦
  const openCustomApp = (id: string, launch: CustomAppLaunch = LAUNCHER_LAUNCH) => {
    // 打开 App 的这一下点按里先解锁宿主替 App 播声音的元素：App 里的点按主页面接不到，iOS 要求第一次出声在点按里。
    // 只给申请了 speech 或 audio 的 App 解锁：解锁要放一下静音，iOS 网页版上会打断别的 App 正在放的音乐，不出声的 App 不该有这个副作用
    const permissions = getInstalledCustomAppsSnapshot().apps.find((app) => app.id === id)?.permissions ?? [];
    if (customAppPlaysSound(permissions)) primeCustomAppAudio();
    setActiveCustomAppId(id);
    setCustomAppLaunch(launch);
    openApp(AppID.CustomApp);
  };
  const consumeCustomAppLaunch = () => setCustomAppLaunch(LAUNCHER_LAUNCH);
  // 从运行页菜单跳进应用管理：带上这个自定义 App，应用管理挂载时直接停在它的详情页
  const openAppManager = (customAppId?: string) => {
    setAppManagerFocusId(customAppId ?? null);
    openApp(AppID.AppManager);
  };
  // 只有协同工作的「App 制作」走这里，做出来的是没过审的包；iOS 包不带这个制作器（docs/ios-package.md）
  const openAppManagerToInstall = (pkg: CustomAppPackage) => {
    if (!packageHas('customAppMaker')) return;
    setAppManagerInstallPackage(pkg);
    openApp(AppID.AppManager);
  };
  const openAppManagerToInstallLink = (fingerprint: string) => {
    // App Store 构建不带自定义 App（docs/ios-package.md），点安装链接进来时说明一句
    if (!packageHas('customApps')) { addToast(CUSTOM_APP_UNSUPPORTED_MESSAGE, 'info'); return; }
    setAppManagerInstallLink(fingerprint);
    openApp(AppID.AppManager);
  };
  const consumeAppManagerFocus = () => { setAppManagerFocusId(null); setAppManagerInstallPackage(null); setAppManagerInstallLink(null); };
  const unlock = () => setIsLocked(false);

  const suspendCall = (info: { charId: string; charName: string; charAvatar?: string; startedAt: number; bubbles?: any[]; sessionId?: string; elapsedSeconds?: number; voiceLang?: string; pendingAvatarTouches?: AvatarTouchRecord[] }) => {
    setSuspendedCall(info);
    setActiveApp(AppID.Launcher);
  };
  const resumeCall = () => {
    setActiveApp(AppID.Call);
  };
  const resumeDate = () => openApp(AppID.Date);
  const clearSuspendedCall = () => {
    setSuspendedCall(null);
  };

  // --- Back Handler Logic ---
  const registerBackHandler = useCallback((handler: () => boolean) => {
      backHandlerRef.current = handler;
      return () => {
          if (backHandlerRef.current === handler) {
              backHandlerRef.current = null;
          }
      };
  }, []);

  const handleBack = useCallback(() => {
      if (handleLocalBack()) return;
      if (backHandlerRef.current) {
          const handled = backHandlerRef.current();
          if (handled) return;
      }
      // Default: Close App
      if (activeApp !== AppID.Launcher) {
          closeApp();
      }
  }, [activeApp, closeApp]);

  const value: OSContextType = {
    activeApp,
    openApp,
    closeApp,
    theme,
    updateTheme,
    virtualTime,
    apiConfig,
    updateApiConfig,
    isLocked,
    unlock,
    isDataLoaded,
    characters,
    activeCharacterId,
    addCharacter,
    updateCharacter,
    saveLive2DAction,
    deleteCharacter,
    setActiveCharacterId,
    characterGroups,
    createCharacterGroup,
    renameCharacterGroup,
    deleteCharacterGroup,
    worldbooks,
    addWorldbook,
    updateWorldbook,
    deleteWorldbook,
    updateWorldbooks,
    deleteWorldbooks,
    novels,
    addNovel,
    updateNovel,
    deleteNovel,
    songs,
    addSong,
    updateSong,
    deleteSong,
    groups,
    createGroup,
    updateGroup,
    deleteGroup,
    userProfile,
    updateUserProfile,
    availableModels,
    setAvailableModels,
    saveModels,
    apiPresets,
    addApiPreset,
    updateApiPreset,
    removeApiPreset,
    realtimeConfig,
    updateRealtimeConfig,
    memoryPalaceConfig,
    updateMemoryPalaceConfig,
    remoteVectorConfig,
    updateRemoteVectorConfig,
    customThemes,
    addCustomTheme,
    removeCustomTheme,
    appearancePresets,
    saveAppearancePreset,
    applyAppearancePreset,
    deleteAppearancePreset,
    replaceAppearancePreset,
    renameAppearancePreset,
    exportAppearancePreset,
    importAppearancePreset,
    addToast,
    showError,
    dismissError,
    customIcons,
    setCustomIcon,
    resetAppearance,
    lastMsgTimestamp,
    unreadMessages,
    clearUnread,
    cloudBackupConfig,
    updateCloudBackupConfig,
    cloudBackupToWebDAV,
    cloudRestoreFromWebDAV,
    listCloudBackups,
    exportSystem,
    importSystem,
    resetSystem,
    clearLogs,
    registerBackHandler,
    handleBack,
    suspendedCall,
    suspendCall,
    resumeCall,
    clearSuspendedCall,
    suspendedDate,
    suspendDate,
    resumeDate,
    takeSuspendedDate,
    dateAutoStartCharId,
    openDateWithChar,
    consumeDateAutoStart,
    activeCustomAppId,
    openCustomApp,
    customAppLaunch,
    consumeCustomAppLaunch,
    appManagerFocusId,
    openAppManager,
    appManagerInstallPackage,
    appManagerInstallLink,
    openAppManagerToInstallLink,
    openAppManagerToInstall,
    consumeAppManagerFocus,
  };

  return (
    <OSStatusContext.Provider value={statusStore}>
      <OSContext.Provider value={value}>
        {children}
      </OSContext.Provider>
    </OSStatusContext.Provider>
  );
};

/** Static chat-decoration previews render without a running phone. */
export const useOptionalOS = () => useContext(OSContext);

export const useOS = () => {
  const context = useContext(OSContext);
  if (context === undefined) {
    throw new Error('useOS must be used within an OSProvider');
  }
  return context;
};
