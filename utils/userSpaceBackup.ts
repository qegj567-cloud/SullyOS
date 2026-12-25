import { bankMediaRow, restoreBankMedia } from './bank/cafeBackupMedia';
import { homeWidgetMediaOnly, mergeHomeWidgetMedia } from './homeWidgetMedia';
import { throwIfAborted } from './abortSignal';
import { ANDROID_BACKUP_SHARE_KEY, BACKUP_REMINDER_KEY, restoreBackupReminder } from './backupReminder';
import { isPlainBackupMessage, restoreGalleryMedia, restoreMessageMedia } from './backupMessageRows';
import { isUnreadableRecordError } from './characterSafetySnapshots';
import { isLargeValueReadError } from './indexedDbRead';
import { calibratedDeliveryPrefix } from './chatDeliveryReceipts';
import { hashBlob, dataUrlToBlob, blobToDataUrl } from '@rei-standard/blob-store';
import { DB, customAppDataRange, openSpaceDB } from './db';
import { mergeRestoredCustomAppIcon, remapMigratedCustomAppWrites, sanitizeRestoredCustomApps } from './customApps/restoredApps';
import { openBackupArchiveWriter, type BackupArchiveEntryData, type BackupArchiveEntryOptions, type BackupArchiveFile, type BackupArchiveWriter, type NativeBackupFile, type NativeBackupFileTarget } from './backupArchiveWriter';
import { approxRecordBytes, forEachSnapshotPage, forEachStorePage, PAGE_BYTE_BUDGET, type StorePage } from './backupPageReader';
import { memoryGraphStores, openBackupReadSnapshot, type BackupStoreScan } from './backupReadSnapshot';
import { restoreBackupTablePages } from './backupTableRestore';
import { writeBackupPage } from './backupPageWriter';
import { createExportTrace, type ExportTraceWriter } from './backupExportTrace';
import { DISCARD_TRACE_STORAGE, isTaskTraceKey } from './taskTrace';
import { isCloudGenStorageKey } from './cloudGen/types';
import { LOCAL_GEN_INFLIGHT_KEY } from './localGenInterruption';
import { CUSTOM_APP_RUNNING_KEY } from './customApps/running';
import { CUSTOM_APP_MODEL_USAGE_KEY } from './customApps/modelUsage';
import { RESTORE_DAMAGED_ASSETS_KEY, buildBackupChannelMeta, enforceCanaryBackupGate, isBackupImportCancelled, type UnmatchedMedia } from './backupImportPolicy';
import { AMSG_TASK_REFRESH_MARKS_KEY } from './amsgTaskRefreshMarks';
import { FEEDBACK_INVITATION_KEY } from './feedbackInvitation';
import { keepLocalBackends } from './backendAddresses';
import { clearDataMarks, isDataMarkKey } from './memoryPalace/backupProgress';
import { isPrivateLocationKey } from './userLocationPrivacy';
import { LEGAL_CONSENT_KEY } from './legalConsent';
import { SELF_HARM_BACKOFF_KEY } from './selfHarmNoticePolicy';
import { DATABASE_NOTICE_PREFIX } from './databaseHealth';
import { APP_LOCKS_KEY } from './appLock';
import { SCHEDULE_STOPPED_KEY } from './scheduleFeature';
import { AUTO_BACKUP_KEY } from './autoBackupState';
import { NAV_APPEARANCE_KEY } from './floatingSettings';
import { isCanaryDeviceStorageKey, type ReleaseChannel } from './releaseChannel';
import type { Emoji, OSTheme } from '../types';
import { collectBlobRefs } from './backupBlobs';
import { stripBackupImages } from './backupExport';
import { indexSizeMatches } from './blobBytes';
import { emptyThemeAsset, isMediaAsset, isTextAsset, mayBeTextAsset, readThemeSetting, MATERIAL_STORES, localStickers, restoreMaterials, absentCharacters } from './backupMediaAssets';
import { applyImagePatches, applyLocalImagePatches, createPatchReport, imagePatch, logPatchReport, isImagePatchStore, localImagePatches, type ImagePatch } from './backupImagePatch';
import { createDamagedPictureGuard, assertBackupStillReadable, BackupCorruptError } from './backupFormat';
import { spaceDisplayName, listUserSpaces, SESSION_SPACE_ID, readSpaceLocal, writeSpaceLocal, rawSpaceStorage, isSharedSpaceKey, saveUserSpaces, sharedSettingForBackup, createSpaceStorage, prepareUserSpaceRestore, assertUserSpaceAvailable, isUserSpaceDeleted, isUserSpaceDeleting, storageKeys, type UserSpace } from './userSpaces';
import { isDisposableLocalKey, parseLegacyCreatorDraftKey } from './localDocumentKeys';
import { flushLocalDocuments, prepareLocalDocumentsForSpaces } from './localDocuments';
import { collectLocalDocuments, documentEntries, filterBackupMirror, isChatDraft, isPortableDocument, mergeDiaryDrafts, musicCoverPatches, partitionCreatorDrafts, PENDING_DIARIES } from './localDocumentBackup';
import { exportAmsg2GlobalConfig, importAmsg2GlobalConfig } from './activeMsgStore';
import { openCollaborationSpace, deleteCollaborationSpace } from '../features/collaboration/store';
import { commitSpaceRows, persistSpaceCatalog, assertUniqueSpaceCharacters, clearSpaceTable, readSpaceRow, retryAfterSuspend } from './userSpaceData';
import { LEGACY_MARKET_KEY, MARKET_RECORD_ID, notifyMarketChange, refreshMarketStore } from './vrWorld/marketStore';
import { collectFriendFeedMedia, applyFriendFeedMedia, isActivityTextAsset, closetPictureOwner, withoutPetObservation } from './activityBackup';
import { restorePetMedia } from './desktopPet/media';
import { restoreUserProfileMedia, userProfileMedia } from './userProfileMedia';
import { stickerCard, stickerCardMedia } from './desktopPet/stickerCard';
import { isFontLibraryAsset } from './fontLibrary';
import { HELP_HISTORY_KEY, helpMediaHistory, helpTextHistory, restoreHelpMedia } from './sullyHelpBackup';
import { legacyStickerLinks, portableEmojiRow, patchEmojiOriginal } from './emojiBackup';
import { parseFriendFeed } from './friendFeed';
import { exportDecorationMedia, restoreDecorationMedia } from './decorationMediaBackup';
import { mayIncludeVoiceAsset, shouldIncludeVoiceRelatedAssetInBackup } from './voiceMessageBackup';
import { isCompanionVoiceAssetId } from './companionVoiceAssets';
import { collectCharacterCompanionVoiceAssetIds } from './companionPresets';
import { withSharedAssetLock } from './sharedAssetLock';
import { backupAssetField, backupAssetSource, recordMissingBackupAsset, missingBackupAssetFiles, type BackupMissingAsset, type DamagedAssetDetail } from './backupMissingAssets';
import { newImportedSpaceId, newImportedBlobId } from './independentUserImport';
import { createIndependentUserRemap } from './independentUserRemap';
import { fillPhotoMedia, isPhotoMediaStore, photoMediaRow } from './photoMediaRows';
import { exportUserLocationSettings, validateSpaceLocationBackup, type SpaceLocationBackup } from './userLocationBackup';
import { USER_LOCATION_STORAGE_KEY } from './userLocationPrivacy';
import type { BackupPreferences } from './backupPreferences';
import { captureLocalSecrets, fillLocalEntries, restoreLocalSecrets, stripLocalEntries, stripLocalSetting, stripLocalValue, stripStoreRow, type SecretTarget } from './backupSecrets';

type Mode = 'full' | 'text_only' | 'media_only';

function parseStoredTheme(raw: string | null | undefined): Partial<OSTheme> | undefined {
    if (!raw) return;
    try {
        const theme = JSON.parse(raw);
        if (theme && typeof theme === 'object' && !Array.isArray(theme)) return theme;
    } catch { /* 损坏的主题不参与媒体补图。 */ }
}
interface SpaceArchive {
    format: 'sully-user-spaces'; version: 1 | 2; mode: Mode;
    /** 旧包没有这一标记，缺失的个人作品和草稿不代表用户明确清空。 */
    localDocumentsVersion?: 1;
    releaseChannel?: ReleaseChannel;
    canaryOnly?: boolean;
    spaces: Array<UserSpace & {
        local: Record<string, string>; stores: Record<string, string[]>;
        /** 仅媒体包：按值收的图片补丁（docs/backup-pipeline.md「媒体包按值带图」）。旧版本不认识这个键，照常恢复 stores。 */
        imagePatches?: { local?: Record<string, unknown>; stores: Record<string, string[]>; /** 夹在正文、样式里的图片令牌：补丁不带这些文字，只跳过别的用户时要知道它们还有人用。 */ refs?: string[] };
    }>;
    settings: Record<string, string>;
    /** 导出时关了「导出文件包含 API 密钥」：登记过的密钥都是空的，恢复时保留本机已有的（utils/backupSecrets.ts）。 */
    apiKeysStripped?: boolean;
    backend?: Awaited<ReturnType<typeof exportAmsg2GlobalConfig>>;
    userLocation?: SpaceLocationBackup;
    blobs: Array<{ id: string; path: string; type: string; size: number }>;
    missingAssets?: BackupMissingAsset[];
}
const mediaStores = new Set(['characters', 'user_profile', 'themes', 'emojis', 'emoji_categories', 'journal_stickers', 'gallery', 'cc_custom_parts', 'pixel_home_assets', 'pixel_home_layouts', 'messages', 'assets', 'collab_assets', 'daily_schedule', 'anniversaries', 'life_records', 'workout_routines', 'tracker_entries', 'story_theater_masks', 'bank_data', 'custom_apps']);
// 自定义 App 的包、数据和写入记录里的内容原文是第三方写的任意文本（docs/custom-apps.md「数据」）。通用打包会把像 JSON 的字符串拆开重写、
// 在文字包里清空 data: / blobref: 开头的值，恢复时还会把 {"__spaceDate": …} 这类对象当成备份标记去还原或校验——
// App 存一条这样的数据就能改坏自己的数据，甚至让整份备份恢复失败。所以这几张表除图标外原样进出，
// 不经打包、检查、还原和迁入改编号，也不从中收集图片引用。
// 图标有两个字段：显示用的 icon，和用户换过图标时包里原图标的留底 packageIcon。
const OPAQUE_STORE_ASSET_FIELDS: Record<string, string[]> = { custom_apps: ['icon', 'packageIcon'], custom_app_data: [], custom_app_writes: [] };
export const isOpaqueStore = (store: string) => Object.hasOwn(OPAQUE_STORE_ASSET_FIELDS, store);
/** 原样表的一行进文字包：只有图标置空。 */
export const stripOpaqueRow = (store: string, row: any) => ({ ...row, ...Object.fromEntries(
    OPAQUE_STORE_ASSET_FIELDS[store].filter(field => row?.[field] !== undefined).map(field => [field, stripBackupImages(row[field])])) });
/** 原样表的一行：只有图标字段交给 map，其余字段不动。 */
export async function mapOpaqueRow(store: string, row: any, map: (value: any) => Promise<any>) {
    const fields = OPAQUE_STORE_ASSET_FIELDS[store].filter(field => row?.[field] !== undefined);
    if (!fields.length) return row;
    const mapped = { ...row };
    for (const field of fields) mapped[field] = await map(row[field]);
    return mapped;
}
/** 没有补丁的旧媒体包恢复哪些应用记录。 */
const legacyMediaAsset = (id: string) => !id.startsWith(calibratedDeliveryPrefix) && !isActivityTextAsset(id);
// 设置键默认进备份，只有这里登记的本机状态不带：漏带一个键，用户以为备份是全的，丢了就找不回；多带一个本机状态只是要排除一次。
// 导入中标记（(im|ex)port.*progress）、各项长任务的中断留痕（taskTrace.ts 的 isTaskTraceKey）、
// 云端生成和门牌整理的在飞登记（cloudGen/types.ts 的 isCloudGenStorageKey）和本机生成的在飞标记（localGenInterruption.ts）都是本机进度，不进备份。
// 恢复时跳过的坏图清单描述的是这台设备上一次恢复，重启提示一次就清掉，也不进备份。
// 调试面板换假模型前的 API 备份（utils/fakeLlmSwitch.ts）带着真 Key，只对这台设备上那次切换有意义。
// 「减弱模糊」开关（utils/blurPolicy.ts）是针对这台设备性能做的选择，换一台设备不该被带过去。
// canary 通道选择、启动计数、黄点与更新日志已读（utils/releaseChannel.ts 的 isCanaryDeviceStorageKey）属于当前设备通道状态，恢复备份不得改写本机通道。
// 记忆向量「已扫过」记录（utils/memoryPalace/db.ts）描述的是这台设备上的库，恢复到别处要重新扫。
// 使用统计的告知弹窗状态（utils/analytics.ts）记的是这台设备弹没弹过；带到另一台设备会让那边不告知就开始上报。
// 首次启动确认记录（utils/legalConsent.ts）是这台设备上的确认；新设备上的使用者要自己确认一次。
// 应用内锁当前的锁（utils/appLock.ts）是最长 24 小时的设备状态；可锁名单是用户设置，照常随备份走。
// 自定义 App 的「运行中」标记（utils/customApps/running.ts）记的是这台设备上次有没有正常退出，带到别的设备没有意义。
// 自定义 App 调模型的每日计数（utils/customApps/modelUsage.ts）记的是这台设备今天花了多少次，过一天就作废。
// 自定义 App 的审核名单和确认过的撤销（utils/customApps/reviewList.ts）是这台设备拉到的和点过的：名单下次拉取就有，
// 确认过的撤销恢复后再弹一次可以接受。写成字面量不引那个模块：它带着 iOS 包的判断，备份模块不该为两个键名牵进来；reviewList.test.ts 核对两边一致。
// 主动消息任务行的写入留底（utils/amsgTaskRefreshMarks.ts）记的是这台设备上次写成什么样，别的设备没写过，带过去没有意义。
// Apple 健康的开关（utils/appleHealth.ts）带着「发给角色」的同意，换一台设备要重新同意。写成字面量的理由同审核名单；appleHealth.test.ts 核对两边一致。
// 向模型服务商发送内容的同意（utils/providerConsent.ts）是这台设备上的确认，换一台设备要重新同意。写成字面量的理由同审核名单；providerConsentGate.test.ts 核对两边一致。
// 系统样式的待确认记录（utils/systemStyleState.ts）是这台设备上还没点「保留」的那一次，别的设备没有对应的操作可退回。写成字面量的理由同审核名单；systemStyleState.test.ts 核对两边一致。
// 求助卡片的退避记录（utils/selfHarmNoticePolicy.ts）和手动选的显示地区（utils/selfHarmRegion.ts）是这台设备上的状态。后一个写成字面量：那个模块带着原生插件；selfHarmNoticeSession.test.ts 核对两边一致。
// 应用内送审的登录凭证（utils/customApps/submit.ts）等同密码，7 天过期，重新登录即可。写成字面量的理由同审核名单；submit.test.ts 核对两边一致。
// 今天停止过日程生成的角色（utils/scheduleFeature.ts）记的是在这台设备上点过停止，过一天就作废。
// 主动消息 2.0 的 amsg 开头的键都是这台设备和它连着的 Worker 之间的往来：待发凭据和指纹、时钟水位、收件和清理进度、推送令牌、
// 总开关暂停的记录。用户设置在 ActiveMsg 库里，另有字段带走。例外照常带：用户手动暂停后台任务的记录，不带的话换设备后打开
// 总开关会把停掉的任务重新启动；断开过的 Worker 地址备忘，那边可能还有任务在跑。
//停止过的回复编号（utils/chatReplyCancellation.ts）同理。
// 彼方和家园的定时表（vr_schedules、world_tick_slots 等）由启动时按角色和家园的设置重建，新建的从现在起算；
// 带着旧的上次执行时间，恢复后会立刻把错过的都补一遍，连着调用模型。写歌的冷却时间同理。
// 请求捕获和调试开关是调试用的本机状态。信号坠落处的耳语取出即焚。小红书接口的熔断记录说的是这台设备刚才连得通不通。
// 美化作者的登录会话和设备编号属于这台设备，作者身份（编号和密码）照常带。反馈邀请按设备记。
// 旧版即时推送的清理标记说的是这台设备的旧表清过没有。
// 悬浮球外观包含用户选择的图片，只在本机当前用户空间使用，导出和恢复都跳过。
const AMSG_PORTABLE_KEYS = new Set(['amsg2_manual_paused_cron', 'amsg2_detached_workers_v1']);
const DEVICE_STATE_KEYS = new Set(['chat_stopped_reply_uuids_v1', 'vr_schedules', 'vr_last_fire', 'vr_fail_streak', 'world_tick_slots', 'world_tick_fired',
    'ace-step:last-fire-at', 'sully_api_request_capture_armed_v1', 'signal_whisper', 'os_xhs_spider_v3_circuit',
    'sully-beauty-author-session-v1', 'sully-beauty-repo-device', FEEDBACK_INVITATION_KEY, 'sullyos_instant_push_legacy_cleanup_v1']);
export const privateLocalExcluded = (key: string) => isDisposableLocalKey(key) || !!parseLegacyCreatorDraftKey(key) || key === NAV_APPEARANCE_KEY
    || isTaskTraceKey(key) || key.startsWith(DATABASE_NOTICE_PREFIX) || isCloudGenStorageKey(key) || isCanaryDeviceStorageKey(key) || key.startsWith('amsg') && !AMSG_PORTABLE_KEYS.has(key) || key.startsWith('sullyos.devDebug.') || DEVICE_STATE_KEYS.has(key) || key === APP_LOCKS_KEY || key === SCHEDULE_STOPPED_KEY || key === LOCAL_GEN_INFLIGHT_KEY || key === ANDROID_BACKUP_SHARE_KEY || key === RESTORE_DAMAGED_ASSETS_KEY || key === CUSTOM_APP_RUNNING_KEY || key === CUSTOM_APP_MODEL_USAGE_KEY || key === 'sullyos_notice_custom_app_review_list_v1' || key === 'sullyos_notice_custom_app_revoke_ack_v1' || key === 'sullyos_notice_custom_app_catalog_v1' || key === 'sullyos_notice_custom_app_submit_session_v1' || key === AMSG_TASK_REFRESH_MARKS_KEY || key === 'sullyos_dev_fake_llm_v1' || key === 'sullyos_reduced_blur_v1' || key === AUTO_BACKUP_KEY || key === 'sullyos_apple_health_v1' || key === 'sullyos_system_style_state_v1' || key === 'sullyos_weather_widget_cache_v1' || key === 'mp_vector_compact_scan_v1' || key === 'sullyos_notice_analytics_v1' || key === LEGAL_CONSENT_KEY || key === 'sullyos_notice_provider_consent_v1' || key === SELF_HARM_BACKOFF_KEY || key === 'sullyos_notice_self_harm_region_v1' || isPrivateLocationKey(key) || isDataMarkKey(key) || /user_spaces_catalog|(?:im|ex)port.*progress/i.test(key);
/** 把备份里的设置写回本机。包里没有的键保留本机的。两种格式都用它。 */
export function writeRestoredSettings(entries: Record<string, string>, storage: Pick<Storage, 'setItem' | 'removeItem'>): void {
    for (const [key, value] of Object.entries(entries)) {
        if (key === BACKUP_REMINDER_KEY) restoreBackupReminder(value);
        else storage.setItem(key, value);
        // 换了作者身份，本机原来那位的登录会话不能接着用
        if (key === 'sully-beauty-author-identity-v1') storage.removeItem('sully-beauty-author-session-v1');
    }
}
function modelMediaConfig(model: any) {
    if (model?.format !== 'live2d') return model;
    const { touchRegions, touchBindings, touchGroups, ...media } = model;
    if (Array.isArray(media.actions)) {
        if (media.actions.some((a: any) => a?.authoredMotion && a.id === media.activeWardrobeActionId)) delete media.activeWardrobeActionId;
        media.actions = media.actions.filter((a: any) => !a?.authoredMotion);
    }
    return media;
}

/** The model Blob is already repaired by assetId. Apply the saved model's media
 * settings only to its own slot. Locally authored motion curves travel with text backups. */
function restoreMatchingModelMedia(model: any, saved: any) {
    if (!model || !saved || model.assetId !== saved.assetId || model.format !== saved.format) return model;
    if (model.format !== 'live2d') return saved;
    const authored = Array.isArray(model.actions) ? model.actions.filter((a: any) => a?.authoredMotion) : [];
    const authoredIds = new Set(authored.map((action: any) => action.id));
    const savedActions = Array.isArray(saved.actions) ? saved.actions : [];
    return { ...saved,
        ...(authored.length ? { actions: [...savedActions.filter((a: any) => !authoredIds.has(a?.id)), ...authored] } : {}),
        ...(authoredIds.has(model.activeWardrobeActionId) ? { activeWardrobeActionId: model.activeWardrobeActionId } : {}),
        ...(model.touchRegions !== undefined ? { touchRegions: model.touchRegions } : {}),
        ...(model.touchBindings !== undefined ? { touchBindings: model.touchBindings } : {}),
        ...(model.touchGroups !== undefined ? { touchGroups: model.touchGroups } : {}),
    };
}

export function spaceMediaRow(store: string, row: any) {
    if (store === 'bank_data') return bankMediaRow(row);
    if (store === 'assets' && row.id === HELP_HISTORY_KEY) return { id: row.id, data: helpMediaHistory(row.data) };
    if (store === 'characters') {
        const keys = ['id', 'avatar', 'sprites', 'dateSkinSets', 'activeSkinSetId', 'customDateSprites', 'spriteConfig', 'chibiStudio', 'companionAvatar', 'companionTouchSettings', 'companionBackground', 'videoCallBackground', 'dateBackground', 'dateEntryBackground', 'roomConfig'];
        const homeKeys = ['version', 'assetVersion', 'roomSizeVersion', 'homePalette', 'rooms'];
        return { ...Object.fromEntries(keys.filter(k => row[k] !== undefined).map(k => [k, row[k]])),
            ...(row.videoAvatar ? { videoAvatar: modelMediaConfig(row.videoAvatar) } : {}),
            ...(Array.isArray(row.videoAvatarWardrobe) ? { videoAvatarWardrobe: row.videoAvatarWardrobe.map(modelMediaConfig) } : {}),
            ...restoreDecorationMedia(exportDecorationMedia(row)), ...(row.vrState?.chibi ? { vrState: { chibi: row.vrState.chibi } } : {}), ...(row.home3D ? { home3D: Object.fromEntries(homeKeys.filter(k => row.home3D[k] !== undefined).map(k => [k, row.home3D[k]])) } : {}) };
    }
    if (store === 'messages') return {
        id: row.id, charId: row.charId, groupId: row.groupId, role: row.role, timestamp: row.timestamp, type: row.type,
        content: row.type === 'image' || row.type === 'emoji' ? row.content : '',
        metadata: stickerCard(row) ? stickerCardMedia(row.metadata.scoreCard)
            : row.type === 'emoji' && row.metadata?.stickerName ? { stickerName: row.metadata.stickerName }
            : row.metadata?.cameraSnapshotRef || row.metadata?.cameraSnapshotExpired ? { cameraSnapshotRef: row.metadata.cameraSnapshotRef, cameraSnapshotExpired: row.metadata.cameraSnapshotExpired } : undefined,
    };
    if (store === 'user_profile') return { id: row.id, ...userProfileMedia(row) };
    if (store === 'daily_schedule' || store === 'anniversaries') return { id: row.id, coverImage: row.coverImage };
    if (store === 'life_records') return { id: row.id, photoRef: row.photoRef };
    if (isPhotoMediaStore(store)) return photoMediaRow(store, row);
    if (store === 'workout_routines') return { id: row.id, moves: Array.isArray(row.moves) ? row.moves.map((m: any) => ({ id: m.id, thumbRef: m.thumbRef, thumbRefs: m.thumbRefs })) : [] };
    // 媒体包只带自定义 App 的图标，补到本机已装的同一个 App 上；代码和数据跟文字包走，不随补图回滚。
    if (store === 'custom_apps') return { id: row.id, icon: row.icon, ...(row.packageIcon !== undefined ? { packageIcon: row.packageIcon } : {}) };
    if (store === 'assets' && row.id === 'friend_feed_v1') return { id: row.id, data: JSON.stringify(collectFriendFeedMedia(parseFriendFeed(row.data))) };
    return row;
}

/**
 * One ZIP for all spaces, written entry by entry into a temp file (docs/backup-pipeline.md「写入：顺序写进临时文件」)：
 * 每页按字节封页读出、打包、写进归档后才读下一页，内存里只有一页记录。
 * 交回的 Blob 是临时文件的一个切片，留到下一次多空间导出开始时才删（`<a download>` 没有完成信号），页面关闭后由启动清理收掉。
 */
export interface RescueExportOptions {
    scope: 'current' | 'all';
    includeApiKeys: boolean;
}
export interface RescueExportHooks {
    discoverSpaces?: () => Promise<UserSpace[]>;
    readBlob: (id: string) => Promise<Blob | null>;
    openMainDB: (space: UserSpace) => Promise<IDBDatabase | null>;
    openCollabDB: (space: UserSpace) => Promise<IDBDatabase | null>;
    forEachPage: (
        space: UserSpace,
        store: string,
        database: IDBDatabase,
        tableName: string,
        visit: (rows: any[], index: number, page: StorePage) => Promise<void> | void,
        options?: { preScan?: boolean; guard?: { total: number; label: string } },
    ) => Promise<void>;
    onUnreadableRow: (space: UserSpace, store: string, row: any, error: unknown) => void;
    onUnreadableBlob: (id: string, location: string | undefined, error: unknown) => void;
    onAuxiliaryError: (section: string, error: unknown) => void;
    extraFiles: (writtenRows: number) => Array<[name: string, text: string]>;
}

const vectorFields = new Set(['memoryId', 'charId', 'dimensions', 'model', 'vector']);
export async function writeSpaceVectorPage(zip: { add(name: string, data: BackupArchiveEntryData, options?: BackupArchiveEntryOptions): Promise<unknown> }, path: string, rows: any[]) {
    const blocks: BlobPart[] = [];
    const packed = [];
    for (const { vector, ...metadata } of rows) {
        if (!(vector instanceof Float32Array || vector instanceof Uint8Array) || vector.byteLength % 4 !== 0) {
            throw new Error('向量记录的二进制长度或类型无效');
        }
        blocks.push(vector.buffer instanceof ArrayBuffer
            ? new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength)
            : vector.slice());
        packed.push({ metadata, byteLength: vector.byteLength, float32: vector instanceof Float32Array });
    }
    await zip.add(path + '.bin', new Blob(blocks), { compression: 'STORE' });
    await zip.add(path, JSON.stringify({ vectorPage: 1, rows: packed }));
}

/** 不传 include 时：不带后端连接，带 API 密钥（与备份偏好的默认值一致）。 */
const DEFAULT_INCLUDE: BackupPreferences = { includeBackendConnection: false, includeApiKeys: true };

export async function exportUserSpaces(mode: Mode, scope: 'current' | 'all', onProgress?: (text: string, percent: number) => void, include: BackupPreferences = DEFAULT_INCLUDE, onMissingAssets?: (items: BackupMissingAsset[]) => void, signal?: AbortSignal): Promise<Blob> {
    return withSharedAssetLock('shared', async () => await exportUserSpacesUnderLease(mode, scope, onProgress, include, onMissingAssets, undefined, signal) as Blob);
}

/** 不出声地写进 App 的 Documents（iOS 自动备份，docs/auto-backup.md）：不留中断留痕，也不动上一次手动导出留着待保存的那份。 */
export async function exportUserSpacesToFile(mode: Mode, scope: 'current' | 'all', include: BackupPreferences, nativeFile: NativeBackupFileTarget, onMissingAssets?: (items: BackupMissingAsset[]) => void, signal?: AbortSignal): Promise<NativeBackupFile> {
    return withSharedAssetLock('shared', async () => await exportUserSpacesUnderLease(mode, scope, undefined, include, onMissingAssets, undefined, signal, nativeFile) as NativeBackupFile);
}

/** 设置页沿用所选用户和密钥开关，启动故障页默认抢救所有空间并带密钥。两者都不带后端连接。 */
export async function exportUserSpacesForRescue(rescue: RescueExportHooks, onProgress?: (text: string) => void, onMissingAssets?: (items: BackupMissingAsset[]) => void, options?: RescueExportOptions): Promise<Blob> {
    const include = { includeBackendConnection: false, includeApiKeys: options?.includeApiKeys ?? true };
    const run = async () => await exportUserSpacesUnderLease('full', options?.scope ?? 'all', onProgress, include, onMissingAssets, rescue) as Blob;
    // 保留素材共享锁；导出失败直接报告，不能绕过锁重复整个任务。
    return withSharedAssetLock('shared', run);
}
/** 上一次多空间导出的归档；下一次导出开始时释放。 */
let previousExport: BackupArchiveFile | undefined;
/** 只留总耗时超过这个值的表，几十张空表不刷屏。 */
const SLOW_TABLE_MS = 50;
type ExportTableStats = { space: string; store: string; pages: number; rows: number; ms: number; /** 最大一条记录的粗估字节数 */ maxRowBytes: number };
/** 上一次多空间导出的概况，调试面板用来在真机上确认写到了磁盘还是内存、多大、多久、慢在哪张表。 */
let lastExport: { onDisk: boolean; size: number; ms: number; entries: number; finishedAt: string; tables: ExportTableStats[] } | undefined;
export const lastUserSpaceExport = () => lastExport;

export type RestoreTableStats = { space: string; store: string; pages: number; rows: number; clearMs: number; readMs: number; unpackMs: number; writeMs: number };
/** 上一次多空间恢复的耗时概况。 */
export type UserSpaceRestoreStats = {
    startedAt: string; totalMs: number; ok: boolean; error?: { name: string; message: string };
    checkMs: number; checkReadMs: number; pictureCheckMs: number; pictureWriteMs: number; finishMs: number;
    retries: number; tables: RestoreTableStats[];
};
/** 恢复成功后页面会刷新，概况放 sessionStorage 才留得到调试面板里；不用 localStorage，免得多一个持久键。 */
const RESTORE_STATS_KEY = 'sully_debug_last_space_restore';
export function lastUserSpaceRestore(): UserSpaceRestoreStats | undefined {
    try {
        const text = sessionStorage.getItem(RESTORE_STATS_KEY);
        return text ? JSON.parse(text) : undefined;
    } catch { return undefined; }
}
function saveRestoreStats(stats: UserSpaceRestoreStats) {
    const slow = stats.tables.filter(t => t.clearMs + t.readMs + t.unpackMs + t.writeMs > SLOW_TABLE_MS);
    try {
        // 累计时用小数，存的时候再取整，免得上千页的舍入误差叠起来。
        sessionStorage.setItem(RESTORE_STATS_KEY, JSON.stringify({ ...stats, tables: slow }, (key, value) => typeof value === 'number' && key.endsWith('Ms') ? Math.round(value) : value));
    } catch { /* 写不进去只是少一份调试记录，恢复本身不受影响 */ }
}
const countRows = (db: IDBDatabase, table: string) => new Promise<number>((resolve, reject) => {
    const request = db.transaction(table).objectStore(table).count();
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
});
async function exportUserSpacesUnderLease(mode: Mode, scope: 'current' | 'all', onProgress: ((text: string, percent: number) => void) | undefined, include: BackupPreferences, onMissingAssets?: (items: BackupMissingAsset[]) => void, rescue?: RescueExportHooks, signal?: AbortSignal, nativeFile?: NativeBackupFileTarget): Promise<Blob | NativeBackupFile> {
    throwIfAborted(signal);
    if (!nativeFile) {
        const stale = previousExport;
        previousExport = undefined;
        await stale?.dispose();
    }
    const started = Date.now();
    let entries = 0;
    let written = 0;
    const zip = await openBackupArchiveWriter({ limitMemoryFallback: true, signal, nativeFile, onProgress: progress => { entries = progress.entries; written = progress.bytes; } });
    // 只有闪退、被系统杀掉这类走不到 finally 的情况会把留痕留下来。自动备份自己记「中断」，不留这份。
    const trace = createExportTrace({ mode, scope, onDisk: zip.onDisk, startedAt: started }, nativeFile ? DISCARD_TRACE_STORAGE : undefined);
    try {
        const file = await writeUserSpaces(zip, mode, scope, onProgress, include, trace, () => written, rescue);
        if (!('blob' in file.archive)) {
            onMissingAssets?.(file.missing);
            return file.archive;
        }
        previousExport = file.archive;
        lastExport = { onDisk: zip.onDisk, size: file.archive.size, ms: Date.now() - started, entries, finishedAt: new Date().toISOString(), tables: file.tables };
        onMissingAssets?.(file.missing);
        // WebKit 319985：落在磁盘上的文件直接上传会发出 0 字节，切片是绕法（不复制数据）。
        return file.archive.blob.slice(0, file.archive.size, 'application/zip');
    } catch (error) {
        await zip.abort().catch(() => undefined);
        throw error;
    } finally {
        trace.clear();
    }
}
// 只给已确认来自源 Blob 的错误加标记。归档写入也可能报 NotReadableError，不能按缺失素材跳过。
class RescueBlobReadError extends Error {}
async function writeUserSpaces(zip: BackupArchiveWriter<BackupArchiveFile | NativeBackupFile>, mode: Mode, scope: 'current' | 'all', onProgress: ((text: string, percent: number) => void) | undefined, { includeBackendConnection, includeApiKeys }: BackupPreferences, trace: ExportTraceWriter, writtenBytes: () => number, rescue?: RescueExportHooks) {
    /** 已写进包的文件和它的实际字节数。 */
    const files = new Map<string, number>(), refs = new Set<string>();
    const tableStats: ExportTableStats[] = [];
    const manifest: SpaceArchive = { format: 'sully-user-spaces', version: 1, localDocumentsVersion: 1, mode, ...buildBackupChannelMeta(), ...(includeApiKeys ? {} : { apiKeysStripped: true }), spaces: [], settings: {}, blobs: [] };
    let rescueRows = 0;
    const addBytes = async (blob: Blob): Promise<string> => {
        let hash: string;
        try { hash = await hashBlob(blob); }
        catch (error) {
            if (!rescue || !isUnreadableRecordError(error)) throw error;
            throw new RescueBlobReadError('素材内容无法读取', { cause: error });
        }
        const path = `shared/${hash.replace(/[^a-zA-Z0-9_-]/g, '')}.bin`;
        if (!files.has(path)) files.set(path, await zip.add(path, blob, { compression: 'STORE' }));
        return path;
    };
    const seenIds = new Set<string>();
    const missingAssets = new Map<string, BackupMissingAsset>();
    const readAsset = async (id: string, location?: string) => {
        if (!rescue) return DB.getBlobAsset(id);
        try { return await rescue.readBlob(id); }
        catch (error) {
            // 这里只处理独立读事务已确认的错误。ZIP 写盘、取消和配额异常必须向外抛。
            if (!isUnreadableRecordError(error) && !isLargeValueReadError(error)) throw error;
            rescue.onUnreadableBlob(id, location, error);
            recordMissingBackupAsset(missingAssets, id, location);
            return null;
        }
    };
    const addAsset = async (id: string, location?: string, blob?: Blob | null) => {
        if (missingAssets.has(id)) { recordMissingBackupAsset(missingAssets, id, location); return; }
        if (seenIds.has(id)) return;
        try {
            const data = blob ?? await readAsset(id, location);
            if (!data) { recordMissingBackupAsset(missingAssets, id, location); return; }
            const path = await addBytes(data);
            seenIds.add(id);
            manifest.blobs.push({ id, path, type: data.type, size: files.get(path)! });
        } catch (error) {
            if (!rescue || !(error instanceof RescueBlobReadError)) throw error;
            rescue.onUnreadableBlob(id, location, error.cause);
            recordMissingBackupAsset(missingAssets, id, location);
        }
    };
    const pack = async (value: any, key = '', location = ''): Promise<any> =>
        encode(mode === 'text_only' ? stripBackupImages(value, key) : value, key, location);
    const encode = async (value: any, key: string, location: string): Promise<any> => {
        if (isChatDraft(key) && typeof value === 'string') return value;
        if (value instanceof Date) return { __spaceDate: value.toISOString() };
        if (value instanceof Blob) return { __spaceBinary: await addBytes(value), type: value.type };
        if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
            const bytes = value instanceof ArrayBuffer ? value : value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
            return { __spaceBinary: await addBytes(new Blob([bytes as ArrayBuffer])), arrayType: value instanceof ArrayBuffer ? 'ArrayBuffer' : value.constructor.name };
        }
        if (typeof value === 'string') {
            if (/^\s*[\[{]/.test(value)) { try { return JSON.stringify(await encode(JSON.parse(value), key, location)); } catch (error) { if (!(error instanceof SyntaxError)) throw error; } }

            if (mode !== 'text_only' && /^data:[^,]*;base64,/.test(value)) {
                let blob: Blob | null = null;
                try { blob = dataUrlToBlob(value); }
                catch (error) {
                    if (!(error instanceof Error) || !['InvalidCharacterError', 'SyntaxError'].includes(error.name)) throw error;
                }
                if (!blob) {
                    if (!/^data:image\//i.test(value)) return value; // 解不开的当普通文字，原样带走
                    const id = 'damaged-inline-' + await hashBlob(new Blob([value]));
                    recordMissingBackupAsset(missingAssets, id, location);
                    missingAssets.get(id)!.reason = 'damaged';
                    return '';
                }
                return { __spaceDataURL: await addBytes(blob), type: blob.type, header: value.slice(0, value.indexOf(',') + 1) };
            }
            if (mode !== 'text_only') {
                const tokens = new Set<string>(); collectBlobRefs(value, tokens);
                for (const token of tokens) await addAsset(token.slice('blobref:'.length), location);
                if (key === 'assetId') {
                    const data = await readAsset(value, location);
                    if (data) await addAsset(value, location, data);
                }
            }
            return value;
        }
        if (Array.isArray(value)) { const out = []; for (const [index, item] of value.entries()) out.push(await encode(item, '', `${location} → 第 ${index + 1} 项`)); return out; }
        if (value && typeof value === 'object') {
            if (mode !== 'text_only' && (value.format === 'live2d' || value.format === 'vrm') && value.assetId && !value.builtIn) await addAsset(value.assetId, `${location} → 素材文件`);
            const out: Record<string, any> = Object.create(null);
            for (const [k, v] of Object.entries(value)) out[k] = await encode(v, k, `${location} → ${backupAssetField(k)}`);
            return out;
        }
        return value;
    };
    const targetSpaces = rescue?.discoverSpaces
        ? await rescue.discoverSpaces()
        : listUserSpaces().filter(s => scope === 'all' || s.id === SESSION_SPACE_ID);
    try {
        await flushLocalDocuments();
        await prepareLocalDocumentsForSpaces(targetSpaces.map(space => space.id));
    } catch (error) {
        if (!rescue) throw error;
        rescue.onAuxiliaryError('用户空间本机文档', error);
    }
    for (const [spaceIndex, listed] of targetSpaces.entries()) {
        const db = rescue ? await rescue.openMainDB(listed) : await openSpaceDB(listed.id);
        if (!db) continue;
        // 目录里当前用户的名字只在打开用户空间面板时同步，包里写个人档案里的，与界面显示一致。
        const space = rescue || listed.id !== SESSION_SPACE_ID ? listed
            : { ...listed, name: spaceDisplayName(listed, (await readSpaceRow(db, 'user_profile', 'me'))?.name) };
        const voiceIds = new Set<string>(), characterNames = new Map<string, string>();
        const acceptAssetKey = (id: IDBValidKey, as = mode) => typeof id !== 'string' || (as === 'text_only' ? mayBeTextAsset(id)
            : id !== 'ls_mirror_v1' && id !== 'user_spaces_catalog_v1'
                && mayIncludeVoiceAsset(id, true) && (!isCompanionVoiceAssetId(id) || voiceIds.has(id)));
        const acceptRow = (store: string, row: any, as = mode) => store !== 'assets'
            || acceptAssetKey(row.id, as) && (as === 'text_only' ? isTextAsset(row) : shouldIncludeVoiceRelatedAssetInBackup(row, true)
                // 咨询记录按附件核对，哔哔的动态留给旧版本应用读
                && (as === 'full' || row.id === HELP_HISTORY_KEY || row.id === 'friend_feed_v1' || isMediaAsset(row)));
        // 媒体包还要读文字包会带走的那些记录，收它们的图片补丁。
        const readsAssetKey = (id: IDBValidKey) => acceptAssetKey(id) || mode === 'media_only' && acceptAssetKey(id, 'text_only');
        const runPages = (store: string, database: IDBDatabase, tableName: string, visit: (rows: any[], index: number, page: StorePage) => Promise<void> | void, options?: { preScan?: boolean; guard?: { total: number; label: string } }) =>
            rescue ? rescue.forEachPage(space, store, database, tableName, visit, options) : forEachStorePage(database, tableName, visit, options?.guard, store === 'assets' ? readsAssetKey : undefined);
        // 表情和角色先各扫一遍，只留后面要用的几个字段，不整表留在内存里。
        const stickerRows: Array<Pick<Emoji, 'url' | 'backupSourceUrl'>> = [];
        if (db.objectStoreNames.contains('emojis')) await runPages('emojis', db, 'emojis', rows => {
            for (const row of rows) if (row?.url?.startsWith('blobref:')) stickerRows.push({ url: row.url, backupSourceUrl: row.backupSourceUrl });
        }, { preScan: true });
        const stickerLinks = legacyStickerLinks(stickerRows as Emoji[]);
        if (db.objectStoreNames.contains('characters')) await runPages('characters', db, 'characters', rows => {
            for (const id of collectCharacterCompanionVoiceAssetIds(rows)) voiceIds.add(id);
            for (const character of rows) if (character?.id) characterNames.set(character.id, character.name);
        }, { preScan: true });
        const storedLocal = readSpaceLocal(space.id);
        let mirror: any;
        if (db.objectStoreNames.contains('assets')) {
            try {
                mirror = await readSpaceRow(db, 'assets', 'ls_mirror_v1');
                Object.assign(storedLocal, filterBackupMirror(mirror, storedLocal, space.id));
            } catch (error) {
                if (!rescue) throw error;
                rescue.onAuxiliaryError(`用户「${space.name}」旧镜像`, error);
            }
        }
        const spaceLocal = Object.fromEntries(Object.entries(storedLocal).filter(([k]) => !privateLocalExcluded(k) && (mode !== 'media_only' || /^(os_theme|tama_style|companion_frame|companion_layout|mg_style)/.test(k))));
        if (mode === 'media_only') Object.assign(spaceLocal, documentEntries(collectLocalDocuments(mode, storedLocal)));
        // 未在新版打开过的空间可能只有旧键或镜像。不能借用当前会话的彼方缓存，也不把整份存档塞进清单。
        const legacyMarket = storedLocal[LEGACY_MARKET_KEY] ?? mirror?.data?.data?.[LEGACY_MARKET_KEY];
        mirror = undefined;
        delete spaceLocal[LEGACY_MARKET_KEY];
        let hasMarket = false;
        if (mode === 'media_only' && spaceLocal.os_theme) {
            const theme = parseStoredTheme(spaceLocal.os_theme);
            if (theme) spaceLocal.os_theme = JSON.stringify(homeWidgetMediaOnly(theme));
        }
        const rawLocal = includeApiKeys ? spaceLocal : stripLocalEntries(spaceLocal);
        let packedLocal: Record<string, any> = rawLocal;
        try {
            packedLocal = await pack(rawLocal, '', backupAssetSource(space.name, 'local'));
        } catch (error) {
            if (!rescue || !(error instanceof RescueBlobReadError)) throw error;
            rescue.onAuxiliaryError(`用户「${space.name}」本地设置`, error.cause);
        }
        const entry: SpaceArchive['spaces'][number] = { ...space, local: packedLocal, stores: {} };
        const embedded = new Set<string>();
        const collectRefs = (text: string) => collectBlobRefs(text, refs);
        const collectEmbedded = (text: string) => { collectRefs(text); collectBlobRefs(text, embedded); };
        if (mode === 'media_only') {
            const local = localImagePatches(Object.fromEntries(Object.entries(storedLocal)
                .filter(([key]) => !privateLocalExcluded(key) && key !== LEGACY_MARKET_KEY)), collectEmbedded);
            entry.imagePatches = { stores: {}, ...(local && { local: await pack(local, '', backupAssetSource(space.name, 'local')) }) };
            collectRefs(JSON.stringify(entry.imagePatches));
        }
        /** 把一页记录里的图片收成补丁。rows 与文字包带走的是同一份，只是还没置空图片。 */
        const writeImagePatches = async (store: string, keyPath: string | string[] | null, rows: any[]) => {
            const patches = [];
            for (const row of rows) {
                const patch = imagePatch(store, keyPath, row, collectEmbedded);
                if (patch) patches.push(await pack(patch, '', backupAssetSource(space.name, store, row, characterNames)));
            }
            if (!patches.length) return;
            const paths = entry.imagePatches!.stores[store] ||= [];
            const path = `spaces/${space.id}/patch_${store}.${paths.length}.json`, text = JSON.stringify(patches);
            collectRefs(text);
            await zip.add(path, text);
            paths.push(path);
        };
        const collaboration = rescue ? await rescue.openCollabDB(space) : await openCollaborationSpace(space.id);
        const dbSources: Array<readonly [string, IDBDatabase]> = collaboration ? [['', db], ['collab_', collaboration]] : [['', db]];
        // 表同样默认进备份：遍历库里实际有的表，新加的表不用登记就带上，只排除走共享素材的图片池和本机调用记录。
        // 媒体包整行带走 mediaStores 里的表，其余的表只收图片补丁。
        const carriesRows = (store: string) => mode !== 'media_only' || mediaStores.has(store);
        // 文字包不带协同附件：整张表都是文件，置空后只剩编号。
        const eligible = (store: string) => store !== 'blob_assets' && store !== 'api_call_log' && (mode !== 'text_only' || store !== 'collab_assets')
            && (carriesRows(store) || isImagePatchStore(store));
        const tableCount = dbSources.reduce((sum, [prefix, database]) =>
            sum + Array.from(database.objectStoreNames).filter(name => eligible(prefix + name)).length, 0);
        let tableIndex = 0;
        /** 一行在包里的样子，图片还没置空、二进制还没外置。 */
        const portableRow = (store: string, stored: any, as = mode) => {
            const filtered = includeApiKeys ? stored : stripStoreRow(store, stored);
            const row = store === 'assets' ? withoutPetObservation(filtered) : filtered;
            const value = as === 'media_only' ? spaceMediaRow(store, row)
                : as === 'text_only' && store === 'assets' && row.id === HELP_HISTORY_KEY ? { id: row.id, data: helpTextHistory(row.data) } : row;
            return portableEmojiRow(store, value, stickerLinks);
        };
        const readTable = async (prefix: string, database: IDBDatabase, tableName: string, scan?: BackupStoreScan, snapshotTotal?: number) => {
            const store = prefix + tableName;
            if (!eligible(store)) return;
            const position = tableIndex++;
            const paths: string[] = [];
            if (carriesRows(store)) entry.stores[store] = paths;
            const { keyPath } = database.transaction(tableName).objectStore(tableName);
            // 按字节封页，总页数事先不知道，进度用已读 / 总条数表达。
            const total = snapshotTotal ?? (rescue ? await countRows(database, tableName).catch(() => 0) : await countRows(database, tableName));
            const started = performance.now();
            let read = 0, maxRowBytes = 0;
            trace.table(space.name, store, total);
            const writePage = async (page: any[], index: number, info: StorePage) => {
                read += page.length;
                maxRowBytes = Math.max(maxRowBytes, info.maxRowBytes);
                trace.pageRead(info);
                const fraction = total ? Math.min(1, read / total) : 0;
                const percent = 85 * (spaceIndex + (position + fraction) / tableCount) / targetSpaces.length;
                onProgress?.(`正在读取 ${space.name} · ${store}（${read.toLocaleString()}${total ? ` / ${total.toLocaleString()}` : ''} 条）`, percent);
                const readable = page.filter(r => r && typeof r === 'object');
                if (mode === 'media_only' && isImagePatchStore(store)) {
                    await writeImagePatches(store, keyPath, readable.filter(r => acceptRow(store, r, 'text_only')).map(r => {
                        if (store === 'vr_settings' && r.id === MARKET_RECORD_ID) hasMarket = true;
                        return portableRow(store, r, 'text_only');
                    }));
                    if (!carriesRows(store)) { trace.written(writtenBytes()); trace.pageWritten(); return; }
                }
                const rows = readable.filter(r => acceptRow(store, r))
                    .filter(r => mode !== 'media_only' || store !== 'bank_data' || r.id === 'main_state' || r.id === 'dollhouse_state')
                    .filter(r => mode !== 'media_only' || (store !== 'daily_schedule' && store !== 'anniversaries') || r.coverImage)
                    .filter(r => mode !== 'media_only' || store !== 'life_records' || r.photoRef)
                    .filter(r => mode !== 'media_only' || !isPhotoMediaStore(store) || photoMediaRow(store, r))
                    .filter(r => mode !== 'media_only' || store !== 'workout_routines' || (Array.isArray(r.moves) && r.moves.some((m: any) => m?.thumbRef || m?.thumbRefs?.length)))
                    .filter(r => mode !== 'media_only' || store !== 'custom_apps' || r.icon)
                    .filter(r => mode !== 'media_only' || store !== 'messages' || r.type === 'image' || r.type === 'emoji' || stickerCard(r) || r.metadata?.cameraSnapshotRef || r.metadata?.cameraSnapshotExpired);
                const path = `spaces/${space.id}/${store}.${index}.json`;
                // Extensions may contain Dates, nested media or binary fields; the regular
                // packer preserves their tags and references.
                if (store === 'memory_vectors' && rows.length && rows.every(row =>
                    (row.vector instanceof Uint8Array || row.vector instanceof Float32Array) && Object.keys(row).every(key => vectorFields.has(key)))) {
                    await writeSpaceVectorPage(zip, path, rows);
                    if (rescue) rescueRows += rows.length;
                    manifest.version = 2;
                    paths.push(path);
                    trace.written(writtenBytes()); trace.pageWritten();
                    return;
                }
                const processed = [];
                for (const stored of rows) {
                    if (store === 'vr_settings' && stored.id === MARKET_RECORD_ID) hasMarket = true;
                    try {
                        const portable = portableRow(store, stored);
                        if (isOpaqueStore(store)) {
                            const location = backupAssetSource(space.name, store, stored, characterNames);
                            processed.push(await mapOpaqueRow(store, portable, field => pack(field, '', location)));
                            continue;
                        }
                        processed.push(store === 'messages' && isPlainBackupMessage(portable, mode === 'text_only', true)
                            ? portable : await pack(portable, '', backupAssetSource(space.name, store, stored, characterNames)));
                    } catch (error) {
                        if (!rescue || !(error instanceof RescueBlobReadError)) throw error;
                        rescue.onUnreadableRow(space, store, stored, error.cause);
                    }
                }
                const text = JSON.stringify(processed);
                if (!isOpaqueStore(store)) collectBlobRefs(text, refs);
                await zip.add(path, text); paths.push(path);
                if (rescue) rescueRows += processed.length;
                trace.written(writtenBytes()); trace.pageWritten();
            };
            if (scan) await forEachSnapshotPage(scan, tableName, writePage);
            else await runPages(store, database, tableName, writePage, { guard: rescue ? undefined : { total, label: `${space.name} · ${store}` } });
            const ms = performance.now() - started;
            if (ms > SLOW_TABLE_MS) tableStats.push({ space: space.name, store, pages: paths.length, rows: read, ms: Math.round(ms), maxRowBytes });
        };
        for (const [prefix, database] of dbSources) {
            const graph: string[] = !prefix && !rescue && mode !== 'media_only'
                ? memoryGraphStores.filter(table => database.objectStoreNames.contains(table)) : [];
            for (const table of Array.from(database.objectStoreNames)) {
                if (!graph.includes(table)) await readTable(prefix, database, table);
            }
            if (graph.length) {
                const totals = await Promise.all(graph.map(table => countRows(database, table)));
                const snapshot = openBackupReadSnapshot(database, graph);
                try {
                    for (const [i, table] of graph.entries()) await readTable(prefix, database, table, snapshot.scan, totals[i]);
                } finally { await snapshot.close(); }
            }
        }
        if (!hasMarket) {
            const raw: unknown = legacyMarket;
            if (typeof raw === 'string' && mode === 'media_only') {
                await writeImagePatches('vr_settings', 'id', [{ id: MARKET_RECORD_ID, raw }]);
            } else if (typeof raw === 'string') {
                const paths = entry.stores.vr_settings ||= [];
                const path = `spaces/${space.id}/vr_settings.${paths.length}.json`;
                const row = { id: MARKET_RECORD_ID, raw };
                try {
                    const text = JSON.stringify([await pack(row, '', backupAssetSource(space.name, 'vr_settings', row, characterNames))]);
                    collectBlobRefs(text, refs);
                    await zip.add(path, text); paths.push(path);
                    if (rescue) rescueRows++;
                } catch (error) {
                    if (!rescue || !(error instanceof RescueBlobReadError)) throw error;
                    rescue.onUnreadableRow(space, 'vr_settings', row, error.cause);
                }
            }
        }
        if (entry.imagePatches && embedded.size) entry.imagePatches.refs = [...embedded];
        collectBlobRefs(JSON.stringify(entry.local), refs); manifest.spaces.push(entry);
    }
    if (rescue && !manifest.spaces.length) {
        throw new Error('未能打开任何本地用户数据库，底层存储目录本身可能已不可访问');
    }
    if (mode !== 'media_only' && rawSpaceStorage) {
        for (const key of storageKeys(rawSpaceStorage)) {
            if (!isSharedSpaceKey(key) || privateLocalExcluded(key)) continue;
            const value = sharedSettingForBackup(key, rawSpaceStorage.getItem(key)!);
            const kept = includeApiKeys ? value : stripLocalValue(key, value);
            if (kept !== undefined) manifest.settings[key] = kept;
        }
    }
    onProgress?.('正在打包共享素材', 85);
    trace.written(writtenBytes()); trace.assets();
    if (mode !== 'text_only') {
        let done = 0, lastReport = 0;
        for (const ref of refs) {
            await addAsset(ref.slice('blobref:'.length));
            done++;
            if (performance.now() - lastReport >= 250 || done === refs.size) {
                onProgress?.(`正在打包共享素材（${done.toLocaleString()} / ${refs.size.toLocaleString()} 项）`, 85 + 10 * done / refs.size);
                lastReport = performance.now();
            }
        }
    }
    if (mode !== 'media_only') {
        try {
            manifest.backend = await exportAmsg2GlobalConfig({ includeBackendConnection });
        } catch (error) {
            if (!rescue) throw error;
            rescue.onAuxiliaryError('主动消息本地配置', error);
        }
    }
    if (mode !== 'media_only' && rawSpaceStorage) {
        for (const space of manifest.spaces) {
            try {
                const config = exportUserLocationSettings(createSpaceStorage(rawSpaceStorage, space.id));
                if (!config) continue;
                const { characterIds, ...located } = config;
                const settings = includeApiKeys ? located : stripLocalSetting(USER_LOCATION_STORAGE_KEY, located);
                if (!settings) continue; // 去掉 Key 就用不了的定位设置整份不带，见 backupSecrets.ts
                manifest.userLocation ??= { settings, audiences: {} };
                manifest.userLocation.audiences[space.id] = characterIds ?? null;
            } catch (error) {
                if (!rescue) throw error;
                rescue.onAuxiliaryError(`用户「${space.name}」定位配置`, error);
            }
        }
    }
    const missing = [...missingAssets.values()];
    if (missing.length) manifest.missingAssets = missing;
    for (const [name, text] of missingBackupAssetFiles(missing)) await zip.add(name, text);
    if (rescue) {
        for (const [name, text] of rescue.extraFiles(rescueRows)) await zip.add(name, text);
    }
    onProgress?.('正在写出 ZIP', 99);
    await zip.add('user-spaces.json', JSON.stringify(manifest));
    return { archive: await zip.close(), missing, tables: tableStats };
}

export type ImportUserSpacesOptions = {
    asNewUsers?: boolean;
    /** Called once every read-only check has passed, right before the first database write. */
    onBeforeWrite?: () => void;
    /** asNewUsers only: the failed attempt's new users were removed completely, so existing data is as before. */
    onRolledBack?: () => void;
    /** A picture whose bytes are corrupt inside the archive was skipped like a missing one; the rest still restores. */
    onDamagedAsset?: (id: string, detail?: DamagedAssetDetail) => void;
    /** 要求更新版本应用的自定义 App 没有恢复，参数是它们的名字。 */
    onOutdatedCustomApps?: (names: string[]) => void;
    /** 不含密钥的备份里地址与本机不同，这几类设置的密钥没有填回。 */
    onUnfilledSecrets?: (labels: string[]) => void;
    /** 媒体包里带着图片、本机却没有对应记录的角色数和用户数。 */
    onUnmatchedMedia?: (unmatched: UnmatchedMedia) => void;
    /** 每页、图片和大表写入批次均有进度；检查阶段也会回调，这时还没写库。 */
    onProgress?: (progress: UserSpaceRestoreProgress) => void;
    /** 正式版遇到 canary 导出的备份时，在写第一行数据库前请求用户确认。 */
    confirmCanaryRestore?: () => boolean | Promise<boolean>;
    /** 测试用：显式指定当前运行通道（默认读 RELEASE_CHANNEL）。 */
    currentChannel?: ReleaseChannel;
};
export type UserSpaceRestoreProgress = {
    /** 阶段，如「正在检查」「正在清空」「正在写入图片」「正在收尾」 */
    stage: string;
    /** 「用户 · 表」，图片和收尾阶段没有 */
    current?: string;
    /** 有 current 时是第几页 / 共几页，图片阶段是第几张 / 共几张 */
    done?: number; total?: number;
    /** 聊天、图库和记忆表有预检得出的总行数。页号不等于已写完的行数。 */
    rowsDone?: number; rowsTotal?: number;
    /** 总体完成度 0–1，按检查一遍 + 写一遍的页数加图片数估算，单调不减 */
    ratio: number;
    /** 拼好的一行，如「正在写入 小明 · memory_links（第 37 / 1000 页）」 */
    text: string;
};

/** Every check runs before the first write; tables are then written page by page without rollback (see importUserSpacesUnderLease). */
export async function importUserSpaces(zip: any, allowBackendConnection = false, options: ImportUserSpacesOptions = {}): Promise<UserSpace[]> {
    return withSharedAssetLock('exclusive', async () => {
        const created: string[] = [];
        const started = performance.now();
        const stats: UserSpaceRestoreStats = { startedAt: new Date().toISOString(), totalMs: 0, ok: false, checkMs: 0, checkReadMs: 0, pictureCheckMs: 0, pictureWriteMs: 0, finishMs: 0, retries: 0, tables: [] };
        try {
            const restored = await importUserSpacesUnderLease(zip, allowBackendConnection, options.asNewUsers === true, created, options, stats);
            stats.ok = true;
            return restored;
        }
        catch (error) {
            if (isBackupImportCancelled(error)) throw error;
            // 只留错误类型和文案，不带堆栈和任何记录内容。
            const thrown = error as { name?: unknown; message?: unknown } | undefined;
            stats.error = { name: String(thrown?.name ?? 'Error'), message: String(thrown?.message ?? error) };
            let cleanedUp = true;
            // Only IDs allocated by this attempt can be removed. Existing spaces are never rollback targets.
            if (created.length) {
                for (const id of created) {
                    try {
                        await deleteCollaborationSpace(id);
                        await DB.deleteDB(id);
                        if (rawSpaceStorage) {
                            const view = createSpaceStorage(rawSpaceStorage, id);
                            for (const key of Object.keys(readSpaceLocal(id))) view.removeItem(key);
                            await flushLocalDocuments();
                        }
                    } catch (cleanupError) { cleanedUp = false; console.warn('迁入临时用户清理未完成', cleanupError); }
                }
                const catalog = listUserSpaces();
                if (catalog.some(space => created.includes(space.id))) {
                    saveUserSpaces(catalog.filter(space => !created.includes(space.id)));
                    try { await persistSpaceCatalog(); } catch { cleanedUp = false; /* Preserve the original failure. */ }
                }
            }
            if (options.asNewUsers && cleanedUp) options.onRolledBack?.();
            throw error;
        } finally {
            stats.totalMs = performance.now() - started;
            saveRestoreStats(stats);
        }
    });
}

const SHARED_PATH = /^shared\/[a-zA-Z0-9_-]+\.bin$/;
/** 本机专属、导出时被滤掉的 assets 行，替换模式清表时补回（与导出的过滤条件对应）。 */
const LOCAL_ONLY_ASSETS = ['ls_mirror_v1', 'user_spaces_catalog_v1'];
/** 没有补丁的旧媒体包里，要和本机已有行合并的表；其余媒体表按行覆盖写入。 */
const MEDIA_MERGE_STORES = new Set(['emojis', 'characters', 'user_profile', 'assets', 'daily_schedule', 'anniversaries', 'life_records', 'workout_routines', 'tracker_entries', 'story_theater_masks', 'custom_apps']);
/** 带补丁的媒体包仍按行恢复的表：素材按编号补缺，附件只补缺的，自定义 App 的图标要重新核对审核状态。 */
const isPatchedMediaStore = (store: string) => MATERIAL_STORES.has(store) || store === 'custom_apps';
/** 整行就是一份文件的表：歌曲、录音、收藏语音和协同附件。 */
const FILE_STORES = new Set(['assets', 'collab_assets']);
const ARRAY_TYPES = { Float32Array, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array };
type SpaceTable = { store: string; table: string; collab: boolean; paths: string[]; rowCount: number; plainOrderedGraph: boolean; orderedMessages: boolean };

/**
 * 按 docs/backup-pipeline.md「恢复：逐页写库」的顺序恢复，内存里任何时候最多一页记录：
 * 1. 整体检查：每一页读一遍、验完就丢（存在、CRC、能解析、编号合法、引用的条目在包里），同时只取角色编号做跨空间冲突检查；
 * 2. 迁入为新用户时，同一遍扫描顺带记下旧编号，扫完再分配新编号；
 * 3. 共享图片：先逐张核对（读得到、大小、编号冲突），再按小批写入，只增不覆盖；
 * 4. 逐空间、逐表：清空并补回本机专属行（同一事务），再逐页 读取 → 解包 → 一个事务写一页；
 * 5. 行内缺图、坏图在写那一页时按缺图规则跳过。
 * 中途失败时已写的表是新数据、没写到的是旧数据，不回滚；onBeforeWrite 在第一次写库前才调用。
 */
async function importUserSpacesUnderLease(zip: any, allowBackendConnection: boolean, asNewUsers: boolean, created: string[], options: ImportUserSpacesOptions, stats: UserSpaceRestoreStats): Promise<UserSpace[]> {
    const { onBeforeWrite, onDamagedAsset, onProgress } = options;
    const checkStarted = performance.now();
    await flushLocalDocuments();
    const manifest = JSON.parse(await zip.file('user-spaces.json').async('string')) as SpaceArchive;
    if (manifest.format !== 'sully-user-spaces' || ![1, 2].includes(manifest.version) || !['full', 'text_only', 'media_only'].includes(manifest.mode)
        || !Array.isArray(manifest.spaces) || !manifest.spaces.length || !Array.isArray(manifest.blobs)) throw new Error('用户空间备份格式无效');
    await enforceCanaryBackupGate(manifest, {
        currentChannel: options.currentChannel,
        confirmCanaryRestore: options.confirmCanaryRestore,
    });
    const mediaOnly = manifest.mode === 'media_only';
    if (asNewUsers && mediaOnly) throw new Error('独立用户迁入需要整合或文字备份，媒体补图包不包含完整存档');
    // 媒体包只补本机已有的记录。本机没有的用户（从未有过，或已经删完）没有可补的位置，整个跳过；删到一半的仍要先删完。
    const absent = new Set<string>();
    if (mediaOnly) {
        const local = new Set(listUserSpaces().map(space => space.id));
        for (const space of manifest.spaces) {
            if (!space?.id || isUserSpaceDeleted(space.id) || !local.has(space.id) && !isUserSpaceDeleting(space.id)) absent.add(space?.id);
        }
        if (absent.size === manifest.spaces.length) throw new Error('媒体备份中的用户不在本机，请先导入对应的文字备份。通过「从其他网址 / App 迁入独立用户」新建的用户编号已更换，不能用此媒体备份补图。');
    }
    const spaces = manifest.spaces.filter(space => !absent.has(space?.id));
    const patchStores = (space: SpaceArchive['spaces'][number]) => mediaOnly && space?.imagePatches?.stores || {};
    // 进度按「检查一遍 + 写一遍」的总页数加图片数（核对、写入各一遍）估算，最后留一格给收尾。
    const pageTotal = spaces.reduce((sum, space) => sum + [space?.stores || {}, patchStores(space)].flatMap(stores => Object.values(stores))
        .reduce((n, paths) => n + (Array.isArray(paths) ? paths.length : 0), 0), 0);
    let blobTotal = manifest.blobs.length;
    const unitTotal = 2 * pageTotal + 2 * blobTotal + 1;
    let unit = 0;
    const report = (stage: string, current?: string, done?: number, total?: number, rowsDone?: number, rowsTotal?: number) => {
        if (!onProgress) return;
        const count = total === undefined ? '' : current ? `（第 ${done} / ${total} 页）` : `（${done} / ${total}）`;
        onProgress({ stage, current, done, total, rowsDone, rowsTotal, ratio: Math.min(1, unit / unitTotal), text: `${stage}${current ? ` ${current}` : ''}${count}` });
    };
    const retry = <T,>(write: () => Promise<T>) => retryAfterSuspend(write, () => { stats.retries++; });
    const blobIds = new Map<string, string>(asNewUsers ? manifest.blobs.map(entry => [entry.id, newImportedBlobId()]) : []);
    const occupiedSpaceIds = new Set(listUserSpaces().map(space => space.id));
    if (asNewUsers && indexedDB.databases) for (const database of await indexedDB.databases()) {
        const match = /^(?:AetherOS_Data|SullyOS_Collaboration)__(u_[a-zA-Z0-9_-]+)$/.exec(database.name || '');
        if (match) occupiedSpaceIds.add(match[1]);
    }
    const unique = new Set<string>();
    // 图片在包里坏了（CRC 不符、解压失败）按缺图跳过并上报；读文件失败、内存不足不是包坏了，照常中止。
    const skipDamaged = createDamagedPictureGuard(zip);
    const readPicture = async (path: string, id: string) => {
        const bytes = await skipDamaged<any>(() => zip.file(path).async('uint8array'));
        if (bytes === null) onDamagedAsset?.(id);
        return bytes;
    };
    // 写库阶段重读的条目在检查阶段都校验通过过，这时读出错多半是文件被收回或移走，先按文件失效确认一次。
    const rereadFailed = async (error: unknown): Promise<never> => {
        if (error instanceof BackupCorruptError) await assertBackupStillReadable(zip);
        throw error;
    };
    const reread = <T,>(read: () => Promise<T>): Promise<T> => read().catch(rereadFailed);
    const unpack = async (v: any): Promise<any> => {
        if (ArrayBuffer.isView(v)) return v;
        if (typeof v === 'string' && /^\s*[\[{]/.test(v)) {
            try {
                const parsed = JSON.parse(v), next = await unpack(parsed);
                return JSON.stringify(next) === JSON.stringify(parsed) ? v : JSON.stringify(next);
            }
            catch (error) { if (!(error instanceof SyntaxError)) throw error; }
        }
        if (v?.__spaceDataURL) {
            if (!SHARED_PATH.test(v.__spaceDataURL) || !zip.file(v.__spaceDataURL) || typeof v.header !== 'string' || !/^data:[^,]*;base64,$/.test(v.header)) throw new Error('备份内嵌素材无效');
            const bytes = await readPicture(v.__spaceDataURL, v.__spaceDataURL);
            if (!bytes) return ''; // 与文字备份里被剥掉的图片同形
            if (bytes instanceof Uint8Array && bytes.byteLength <= PAGE_BYTE_BUDGET) {
                const encode = (bytes as Uint8Array & { toBase64?: () => string }).toBase64;
                if (typeof encode === 'function') return v.header + encode.call(bytes);
            }
            const url = await blobToDataUrl(new Blob([bytes], { type: v.type || '' }));
            return v.header + url.slice(url.indexOf(',') + 1);
        }
        if (v?.__spaceDate) { const date = new Date(v.__spaceDate); if (!Number.isFinite(date.getTime())) throw new Error('备份日期无效'); return date; }
        if (v?.__spaceBinary) {
            if (!SHARED_PATH.test(v.__spaceBinary) || !zip.file(v.__spaceBinary)) throw new Error('备份二进制文件缺失');
            const bytes = await reread<any>(() => zip.file(v.__spaceBinary).async('uint8array'));
            if (v.arrayType) {
                if (v.arrayType === 'ArrayBuffer') return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
                if (!Object.hasOwn(ARRAY_TYPES, v.arrayType)) throw new Error('备份向量类型无效');
                return new ARRAY_TYPES[v.arrayType as keyof typeof ARRAY_TYPES](bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
            }
            return new Blob([bytes], { type: v.type || '' });
        }
        if (Array.isArray(v)) return Promise.all(v.map(unpack));
        if (v && typeof v === 'object') { const out: any = Object.create(null); for (const [k, value] of Object.entries(v)) out[k] = await unpack(value); return out; }
        return v;
    };
    // 检查阶段只确认引用合法、条目存在；向量损坏要在写库前整体拒绝，附件、歌曲和录音只跳过损坏的那份，所以都读一遍核对 CRC 后丢掉。
    async function readRows(path: string, store: string, text: string): Promise<any[]> {
        const page = JSON.parse(text);
        if (Array.isArray(page)) return page;
        if (store !== 'memory_vectors' || page?.vectorPage !== 1 || !Array.isArray(page.rows)) throw new Error('备份分片不是数组');
        const entry = zip.file(path + '.bin');
        if (!entry) throw new Error('备份缺少向量二进制页');
        let expected = 0;
        for (const item of page.rows) {
            if (typeof item?.metadata?.memoryId !== 'string' || !item.metadata.memoryId || typeof item.float32 !== 'boolean'
                || !Number.isSafeInteger(item.byteLength) || item.byteLength < 0 || item.byteLength % 4) throw new Error('备份向量页索引无效');
            expected += item.byteLength;
        }
        if (!Number.isSafeInteger(expected) || entry.uncompressedSize !== undefined && entry.uncompressedSize !== expected) {
            throw new Error('备份向量页长度不一致');
        }
        const bytes: Uint8Array = await entry.async('uint8array');
        if (bytes.length !== expected) throw new Error('备份向量页长度不一致');
        let offset = 0;
        return page.rows.map((item: any) => {
            const vector = bytes.slice(offset, offset + item.byteLength);
            offset += item.byteLength;
            return { ...item.metadata, vector: item.float32 ? new Float32Array(vector.buffer) : vector };
        });
    }
    // Plain JSON graphs are common. Encoded fields and JSON-in-strings must
    // still run the original recursive validation and unpacking.
    const plainGraphValue = (value: any): boolean => {
        if (typeof value === 'string') return !/^\s*[\[{]/.test(value);
        if (!value || typeof value !== 'object') return true;
        if (value.__spaceBinary || value.__spaceDate || value.__spaceDataURL) return false;
        return Object.values(value).every(plainGraphValue);
    };
    const checkedBinaries = new Set<string>();
    const checkPacked = async (v: any): Promise<void> => {
        if (ArrayBuffer.isView(v)) return;
        if (typeof v === 'string') {
            if (!/^\s*[\[{]/.test(v)) return;
            let parsed: any;
            try { parsed = JSON.parse(v); } catch (error) { if (!(error instanceof SyntaxError)) throw error; return; }
            return checkPacked(parsed);
        }
        if (!v || typeof v !== 'object') return;
        if (v.__spaceDataURL) {
            if (!SHARED_PATH.test(v.__spaceDataURL) || !zip.file(v.__spaceDataURL) || typeof v.header !== 'string' || !/^data:[^,]*;base64,$/.test(v.header)) throw new Error('备份内嵌素材无效');
            return;
        }
        if (v.__spaceDate) { if (!Number.isFinite(new Date(v.__spaceDate).getTime())) throw new Error('备份日期无效'); return; }
        if (v.__spaceBinary) {
            if (!SHARED_PATH.test(v.__spaceBinary) || !zip.file(v.__spaceBinary)) throw new Error('备份二进制文件缺失');
            if (v.arrayType && v.arrayType !== 'ArrayBuffer' && !Object.hasOwn(ARRAY_TYPES, v.arrayType)) throw new Error('备份向量类型无效');
            if (!checkedBinaries.has(v.__spaceBinary)) {
                const readStarted = performance.now();
                await zip.file(v.__spaceBinary).async('uint8array'); checkedBinaries.add(v.__spaceBinary);
                stats.checkReadMs += performance.now() - readStarted;
            }
            return;
        }
        for (const item of Array.isArray(v) ? v : Object.values(v)) await checkPacked(item);
    };
    const userLocation = !asNewUsers && !mediaOnly
        ? validateSpaceLocationBackup(manifest.userLocation, manifest.spaces.map(space => space.id)) : undefined;

    // 1–2. 整体检查 + 迁入时的编号扫描。
    const prepared = [];
    partitionCreatorDrafts(spaces);
    // 有用户被跳过时，只恢复其余用户用得到的图片，不留没人引用的文件。
    const wanted = absent.size ? new Set<string>() : undefined;
    const noteWanted = (text: string) => {
        if (!wanted) return;
        const refs = new Set<string>();
        collectBlobRefs(text, refs);
        for (const ref of refs) wanted.add(ref.slice('blobref:'.length));
        for (const [, id] of text.matchAll(/assetId\\*":\\*"([a-zA-Z0-9_:.-]+)/g)) wanted.add(id);
    };
    const unmatched: UnmatchedMedia = { characters: 0, users: absent.size };
    const hasPicture = (row: any) => /blobref:|"data:|__spaceDataURL/.test(JSON.stringify(row));
    for (const storedSpace of spaces) {
        if (!storedSpace?.local || Array.isArray(storedSpace.local) || typeof storedSpace.local !== 'object') throw new Error('用户空间目录无效');
        const space = { ...storedSpace, local: Object.create(null) as Record<string, string> };
        for (const [key, value] of Object.entries(storedSpace.local)) {
            if (!privateLocalExcluded(key)) space.local[key] = isChatDraft(key) && typeof value === 'string' ? value : await unpack(value);
        }
        if (!/^(default|u_[a-zA-Z0-9_-]+)$/.test(space.id) || unique.has(space.id) || typeof space.name !== 'string' || !space.name.trim() || !space.stores || !space.local || Array.isArray(space.local) || typeof space.local !== 'object' || Object.values(space.local).some(value => typeof value !== 'string')) throw new Error('用户空间目录无效');
        unique.add(space.id);
        const sourceId = space.id;
        if (asNewUsers) {
            space.id = newImportedSpaceId();
            if (occupiedSpaceIds.has(space.id)) throw new Error('新用户编号冲突，请重试迁入');
            occupiedSpaceIds.add(space.id); created.push(space.id); space.name = `${space.name}（迁入）`;
        }
        if (mediaOnly) assertUserSpaceAvailable(space.id);
        else prepareUserSpaceRestore(space.id);
        await prepareLocalDocumentsForSpaces([space.id]);
        const db = await openSpaceDB(space.id), collaboration = await openCollaborationSpace(space.id);
        const remap = asNewUsers ? createIndependentUserRemap(blobIds) : undefined;
        const charIds: string[] | undefined = space.stores.characters ? [] : undefined;
        const tables: SpaceTable[] = [], damagedRows = new Set<string>(), damagedPatches = new Set<string>();
        const patches: Array<{ store: string; table: string; collab: boolean; paths: string[] }> = [];
        noteWanted(JSON.stringify([storedSpace.local, storedSpace.imagePatches?.local, storedSpace.imagePatches?.refs]));
        for (const [store, paths] of Object.entries(patchStores(storedSpace))) {
            const collab = store.startsWith('collab_'), table = collab ? store.slice(7) : store;
            if (!Array.isArray(paths)) throw new Error('备份图片补丁无效');
            // 更新的版本才有的表，或这一版改由别的途径恢复的表：没有可填的位置，跳过。
            if (!isImagePatchStore(store) || !(collab ? collaboration : db).objectStoreNames.contains(table)) { unit += paths.length; continue; }
            for (const [index, path] of paths.entries()) {
                report('正在检查', `${space.name} · ${store}`, index + 1, paths.length); unit++;
                if (typeof path !== 'string' || !path.startsWith(`spaces/${sourceId}/patch_${store}.`) || !/^spaces\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_]+\.\d+\.json$/.test(path) || !zip.file(path)) throw new Error('备份分片缺失');
                const text = await zip.file(path).async('string');
                noteWanted(text);
                const rows = await readRows(path, store, text);
                for (const row of rows) {
                    if (!row || typeof row !== 'object' || row.store !== store || row.key === undefined) throw new Error('备份图片补丁无效');
                    if (await skipDamaged(async () => { await checkPacked(row); return true; })) continue;
                    damagedPatches.add(JSON.stringify([store, row.key]));
                    onDamagedAsset?.(`${store}:${row.key}`);
                }
            }
            patches.push({ store, table, collab, paths });
        }
        let hasMarket = false;
        let legacyMarket = space.local[LEGACY_MARKET_KEY];
        delete space.local[LEGACY_MARKET_KEY];
        for (const [store, paths] of Object.entries(space.stores)) {
            const collab = store.startsWith('collab_'), storage = collab ? collaboration : db, table = collab ? store.slice(7) : store;
            // 表只增不删（停用的旧表也留着建表），本机没有这张表就是备份出自更新的版本，提示先更新 App。
            if (!storage.objectStoreNames.contains(table)) throw new Error('此备份来自更新的版本，请先将 App 更新到最新版后再导入');
            if (store === 'blob_assets' || !Array.isArray(paths) || mediaOnly && !mediaStores.has(store)) throw new Error('备份数据表无效');
            const { keyPath, autoIncrement } = storage.transaction(table).objectStore(table);
            const graph = store === 'memory_links' || store === 'memory_nodes';
            let plainOrderedGraph = !remap && !mediaOnly && graph;
            let orderedMessages = !remap && !mediaOnly && store === 'messages';
            let previousMessageId = -Infinity;
            let previousId: string | undefined;
            let rowCount = 0;
            for (const [index, path] of paths.entries()) {
                report('正在检查', `${space.name} · ${store}`, index + 1, paths.length); unit++;
                if (!path.startsWith(`spaces/${sourceId}/${store}.`) || !/^spaces\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_]+\.\d+\.json$/.test(path) || !zip.file(path)) throw new Error('备份分片缺失');
                const readStarted = performance.now();
                const text = await zip.file(path).async('string');
                stats.checkReadMs += performance.now() - readStarted;
                noteWanted(text);
                const rows = await readRows(path, store, text);
                rowCount += rows.length;
                for (const row of rows) {
                    if (!row || typeof row !== 'object') throw new Error('备份记录无效');
                    if (store === 'vr_settings' && row.id === MARKET_RECORD_ID) {
                        if (hasMarket || row.raw !== null && typeof row.raw !== 'string') throw new Error('彼方存档记录无效');
                        hasMarket = true;
                    }
                    if (store === 'assets' && row.id === 'ls_mirror_v1' && !mediaOnly) {
                        const mirrored = row.data?.data?.[LEGACY_MARKET_KEY];
                        if (legacyMarket === undefined && typeof mirrored === 'string') legacyMarket = await unpack(mirrored);
                        for (const [key, value] of Object.entries(filterBackupMirror(row, space.local))) {
                            space.local[key] = isChatDraft(key) ? value : await unpack(value);
                        }
                    }
                    const field = (key: string) => { const value = key.split('.').reduce((value, part) => value?.[part], row); return value?.__spaceDate ? new Date(value.__spaceDate) : value; };
                    const key = Array.isArray(keyPath) ? keyPath.map(field) : field(String(keyPath));
                    try { if (key !== undefined || !autoIncrement) indexedDB.cmp(key, key); }
                    catch { throw new Error(`备份记录编号无效：${store}`); }
                    const plain = (graph || store === 'messages') && plainGraphValue(row);
                    if (plainOrderedGraph) {
                        plainOrderedGraph = typeof row.id === 'string' && (previousId === undefined || row.id > previousId)
                            && plain;
                        previousId = row.id;
                    }
                    if (orderedMessages) {
                        orderedMessages = typeof row.id === 'number' && Number.isFinite(row.id) && row.id > previousMessageId;
                        previousMessageId = row.id;
                    }
                    if (isOpaqueStore(store)) await mapOpaqueRow(store, row, async field => { await checkPacked(field); return field; });
                    else if (FILE_STORES.has(store)) {
                        // 附件、歌曲和录音坏了只跳过这一份，恢复后提示；读文件失败、内存不足照常中止。
                        if (!await skipDamaged(async () => { await checkPacked(row); return true; })) {
                            damagedRows.add(JSON.stringify([store, row.id]));
                            // 本机已有的那份会留着；迁入为新用户时空间是新的，自然没有
                            const kept = await readSpaceRow(storage, table, row.id) !== undefined;
                            onDamagedAsset?.(store === 'assets' ? row.id : `collaboration:${row.id}`, { kind: store === 'assets' ? 'audio' : 'attachment', kept });
                        }
                    } else if (!plain) await checkPacked(row);
                    if (store === 'characters') { charIds!.push(row.id); remap?.noteCharacter(row.id); }
                    if (store === 'story_theaters') remap?.noteStory(row);
                    if (store === 'memory_nodes' || store === 'memory_vectors') remap?.noteMemory(row);
                }
            }
            tables.push({ store, table, collab, paths, rowCount, plainOrderedGraph, orderedMessages });
        }
        remap?.finish();
        if (remap) space.local = remap.local(space.local);
        // 替换时只在需要阻止旧档复活时标记清空。没玩过的空间不额外生成存档。
        let market;
        if (!mediaOnly && !hasMarket) {
            const needsClear = legacyMarket === undefined && !asNewUsers && (
                rawSpaceStorage && createSpaceStorage(rawSpaceStorage, space.id).getItem(LEGACY_MARKET_KEY) !== null
                || (await readSpaceRow(db, 'assets', 'ls_mirror_v1'))?.data?.data?.[LEGACY_MARKET_KEY] !== undefined
                || !space.stores.vr_settings && await readSpaceRow(db, 'vr_settings', MARKET_RECORD_ID) !== undefined
            );
            if (legacyMarket !== undefined || needsClear) {
                const fallback = { id: MARKET_RECORD_ID, raw: legacyMarket ?? null };
                market = remap ? remap.row('vr_settings', fallback) : fallback;
            }
        }
        prepared.push({ space, db, collaboration, tables, damagedRows, damagedPatches, patches, remap, market, charIds: charIds?.map(id => ({ id: remap?.newId(id) ?? id })) });
    }
    await assertUniqueSpaceCharacters(new Map(prepared.filter(p => p.charIds).map(p => [p.space.id, p.charIds!])));
    stats.checkMs = performance.now() - checkStarted;

    // 3. 只有 ZIP 目录与清单大小相符的小图能并行。旧读取器缺少大小、异常索引和大图走单张路径。
    function* pictureBatches(entries: SpaceArchive['blobs']) {
        for (let start = 0; start < entries.length;) {
            let end = start, total = 0;
            while (end < entries.length && end - start < 4) {
                const entry = entries[end];
                if (!entry || !SHARED_PATH.test(entry.path) || !Number.isSafeInteger(entry.size) || entry.size < 0
                    || total + entry.size > 1024 * 1024 || zip.file(entry.path)?.uncompressedSize !== entry.size) break;
                total += entry.size;
                end++;
            }
            if (end === start) end++;
            yield entries.slice(start, end);
            start = end;
        }
    }
    // 文件失效、内存不足、大小不符、编号冲突都在第一次写库前暴露。等读取全部落定后按清单顺序处理错误。
    const pictureCheckStarted = performance.now();
    const pictures: SpaceArchive['blobs'] = [];
    let checked = 0;
    const wantedBlobs = wanted ? manifest.blobs.filter(entry => wanted.has(entry?.id)) : manifest.blobs;
    blobTotal = wantedBlobs.length;
    if (blobTotal) report('正在核对图片', undefined, 0, blobTotal);
    for (const batch of pictureBatches(wantedBlobs)) {
        const checks = await Promise.allSettled(batch.map(async entry => {
            if (!entry || !/^[a-zA-Z0-9_:.-]+$/.test(entry.id) || !SHARED_PATH.test(entry.path) || !zip.file(entry.path)) throw new Error('共享素材索引无效');
            // 损坏时要重读清单确认源文件可用。按顺序确认，避免同时加载多份清单。
            let bytes: Uint8Array<ArrayBuffer>;
            try { bytes = await zip.file(entry.path).async('uint8array'); }
            catch (error) { return { error }; }
            if (!indexSizeMatches(entry.size, bytes.byteLength)) throw new Error('共享素材文件不完整');
            const id = blobIds.get(entry.id) || entry.id;
            const existing = await DB.getBlobAsset(id);
            if (!existing) return { id, path: entry.path, type: entry.type, size: bytes.byteLength };
            if (!indexSizeMatches(existing.size, bytes.byteLength) || await hashBlob(existing) !== await hashBlob(new Blob([bytes], { type: entry.type }))) {
                throw new Error('素材编号冲突，未覆盖本机素材');
            }
            return undefined; // 本机已有同一份文件
        }));
        for (const [index, check] of checks.entries()) {
            if (check.status === 'rejected') throw check.reason;
            if (check.value && 'error' in check.value) {
                const { error } = check.value;
                await skipDamaged(() => Promise.reject(error));
                onDamagedAsset?.(batch[index].id);
            } else if (check.value) pictures.push(check.value);
            unit++;
            report('正在核对图片', undefined, ++checked, blobTotal);
        }
    }
    stats.pictureCheckMs = performance.now() - pictureCheckStarted;

    // 不含 API 密钥的备份：写库前把这些用户在本机现有的密钥抄一份，写完填回仍为空的位置。迁入为新用户不填，
    // 新空间里不该出现本机其他用户的密钥。
    const secretTargets: SecretTarget[] = !asNewUsers && manifest.apiKeysStripped === true
        ? prepared.map(({ space, db, collaboration }) => ({ storage: rawSpaceStorage && createSpaceStorage(rawSpaceStorage, space.id), db, collab: collaboration }))
        : [];
    const keptSecrets = [];
    for (const target of secretTargets) keptSecrets.push(await captureLocalSecrets(target));

    onBeforeWrite?.();
    const pictureWriteStarted = performance.now();
    let written = 0;
    if (pictures.length) report('正在写入图片', undefined, 0, pictures.length);
    for (const batch of pictureBatches(pictures)) {
        const reads = await Promise.allSettled(batch.map(async picture => {
            const bytes: Uint8Array<ArrayBuffer> = await zip.file(picture.path).async('uint8array');
            if (bytes.byteLength !== picture.size) throw new Error('共享素材文件不完整');
            return { id: picture.id, blob: new Blob([bytes], { type: picture.type }) };
        }));
        if (reads.length > 1 && reads.every(read => read.status === 'fulfilled')) {
            const { restoreSharedPictures } = await import('./sharedBlobPool');
            const rows = reads.map(read => read.value);
            await retry(() => restoreSharedPictures(rows));
            for (const _ of rows) { unit++; report('正在写入图片', undefined, ++written, pictures.length); }
        } else {
            // 重读失败时，仍按原顺序写到失败那张为止，不能越过坏条目。
            for (const read of reads) {
                if (read.status === 'rejected') return rereadFailed(read.reason);
                await retry(() => DB.putBlobAsset(read.value.id, read.value.blob));
                unit++; report('正在写入图片', undefined, ++written, pictures.length);
            }
        }
    }
    stats.pictureWriteMs = performance.now() - pictureWriteStarted;
    // 本机已有、核对时跳过的图片不再写，这些格子直接算完成。
    unit = pageTotal + 2 * blobTotal;

    // 4–5. 逐空间、逐表、逐页写入。
    const mergeMediaRow = async (db: IDBDatabase, store: string, row: any) => {
        const existing = await new Promise<any>((resolve, reject) => { const req = db.transaction(store).objectStore(store).get(store === 'emojis' ? row.name : row.id); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
        if (store === 'emojis') return patchEmojiOriginal(existing, row);
        if (store === 'assets') {
            const parent = closetPictureOwner(row.id);
            if (parent) return new Promise<any>((resolve, reject) => {
                const req = db.transaction(store).objectStore(store).getKey(parent);
                req.onsuccess = () => resolve(req.result ? row : null);
                req.onerror = () => reject(req.error);
            });
            if (row.id === HELP_HISTORY_KEY) return existing ? { id: row.id, data: restoreHelpMedia(existing.data, row.data) } : null;
            if (row.id === 'friend_feed_v1') return { id: row.id, data: JSON.stringify(applyFriendFeedMedia(parseFriendFeed(existing?.data ?? null), JSON.parse(row.data))) };
            return legacyMediaAsset(row.id) ? row : null;
        }
        if (store === 'workout_routines') {
            if (!existing || !Array.isArray(existing.moves) || !Array.isArray(row.moves)) return null;
            const images = new Map<string, any>(row.moves.map((m: any) => [m.id, m]));
            return { ...existing, moves: existing.moves.map((move: any) => {
                const saved = images.get(move.id);
                if (saved?.thumbRefs?.length) return { ...move, thumbRefs: saved.thumbRefs, thumbRef: saved.thumbRefs[0] };
                if (saved?.thumbRef && !move.thumbRefs?.some(Boolean)) return { ...move, thumbRef: saved.thumbRef };
                return move;
            }) };
        }
        if (!existing) {
            if (store === 'characters' && hasPicture(row)) unmatched.characters++;
            return null;
        }
        if (isPhotoMediaStore(store)) return fillPhotoMedia(existing, photoMediaRow(store, row));
        // 图标算在包的指纹里，图标变了要重新核对审核状态
        if (store === 'custom_apps') return mergeRestoredCustomAppIcon(existing, spaceMediaRow(store, row));
        const media = spaceMediaRow(store, row);
        if (store === 'user_profile') return restoreUserProfileMedia(existing, media);
        if (store === 'characters' && media.chibiStudio) {
            const { vectorPet: incoming, ...other } = media.chibiStudio;
            const vectorPet = restorePetMedia(existing.chibiStudio?.vectorPet, incoming);
            media.chibiStudio = { ...existing.chibiStudio, ...other, ...(vectorPet && { vectorPet }) };
        }
        if (store === 'characters' && (media.videoAvatar || media.videoAvatarWardrobe)) {
            const saved = [media.videoAvatar, ...(media.videoAvatarWardrobe || [])].filter(Boolean);
            const local = [existing.videoAvatar, ...(existing.videoAvatarWardrobe || [])].filter(Boolean);
            if ([...saved, ...local].some(model => model.format === 'live2d')) {
                const byAsset = new Map(saved.map(model => [model.assetId, model]));
                delete media.videoAvatar;
                delete media.videoAvatarWardrobe;
                if (existing.videoAvatar) media.videoAvatar = restoreMatchingModelMedia(existing.videoAvatar, byAsset.get(existing.videoAvatar.assetId));
                if (existing.videoAvatarWardrobe) media.videoAvatarWardrobe = existing.videoAvatarWardrobe.map((model: any) => restoreMatchingModelMedia(model, byAsset.get(model.assetId)));
            }
        }
        return { ...existing, ...media, ...(store === 'characters' && row.vrState ? { vrState: { ...existing.vrState, chibi: row.vrState.chibi } } : {}), ...(store === 'characters' && row.home3D ? { home3D: { ...existing.home3D, ...row.home3D } } : {}) };
    };
    const patchReport = createPatchReport();
    for (const { space, db, collaboration, tables, damagedRows, damagedPatches, patches, remap, market, charIds } of prepared) {
        // 带补丁的媒体包只走补丁、素材表和自定义 App 的图标，其余媒体表留给旧版本应用读。
        const patched = mediaOnly && space.imagePatches !== undefined;
        const absent = patched ? await absentCharacters(db, (charIds ?? []).map(({ id }) => id)) : [];
        const stickers = patched ? await localStickers(db) : undefined;
        const view = rawSpaceStorage && createSpaceStorage(rawSpaceStorage, space.id);
        if (!mediaOnly) prepareUserSpaceRestore(space.id, true);
        const droppedCustomAppIds = new Set<string>();
        for (const { store, table, collab, paths, rowCount, plainOrderedGraph, orderedMessages } of tables) {
            if (mediaOnly && !patched && store === 'emoji_categories' // 旧规则不新建表情，分类跟着本机已有的表情走
                || patched && !isPatchedMediaStore(store)) { unit += paths.length; continue; }
            const storage = collab ? collaboration : db, current = `${space.name} · ${store}`;
            const timing: RestoreTableStats = { space: space.name, store, pages: paths.length, rows: 0, clearMs: 0, readMs: 0, unpackMs: 0, writeMs: 0 };
            stats.tables.push(timing);
            const startUnit = unit;
            const rowsTotal = rowCount && (store === 'messages' || store === 'gallery' || (memoryGraphStores as readonly string[]).includes(store))
                ? rowCount : undefined;
            let page = 0, rowsDone = 0;
            const startPage = (index: number) => {
                page = index + 1;
                report('正在写入', current, page, paths.length, rowsTotal ? rowsDone : undefined, rowsTotal);
                if (!rowsTotal) unit++;
            };
            // 预检已数过行，读入最后一页并不表示写完。挂起重试可能重报同一批，不能倒退。
            const reportRows = (count: number) => {
                if (!rowsTotal || count <= rowsDone) return;
                rowsDone = Math.min(count, rowsTotal);
                unit = startUnit + paths.length * rowsDone / rowsTotal;
                report('正在写入', current, page, paths.length, rowsDone, rowsTotal);
            };
            if (plainOrderedGraph || orderedMessages) {
                async function* orderedPages() {
                    for (const [index, path] of paths.entries()) {
                        startPage(index);
                        const since = performance.now();
                        const text = await reread<string>(() => zip.file(path).async('string'));
                        const rows = await readRows(path, store, text);
                        timing.readMs += performance.now() - since;
                        if (orderedMessages) {
                            // 旧图解包后再计体积，超大行独写。以 [ 或 { 开头的正文也会进
                            // unpack，不能让每个这样的气泡都打断整批、单开一次写事务。
                            let batch: any[] = [], bytes = 0;
                            let started = performance.now();
                            for (let i = 0; i < rows.length; i++) {
                                const row = plainGraphValue(rows[i]) ? rows[i] : await unpack(rows[i]);
                                rows[i] = undefined;
                                const size = 2 * approxRecordBytes(row);
                                if (batch.length && bytes + size > PAGE_BYTE_BUDGET) {
                                    timing.unpackMs += performance.now() - started;
                                    yield batch;
                                    started = performance.now();
                                    batch = []; bytes = 0;
                                }
                                batch.push(row);
                                bytes += size;
                                if (batch.length === 512 || bytes >= PAGE_BYTE_BUDGET) {
                                    timing.unpackMs += performance.now() - started;
                                    yield batch;
                                    started = performance.now();
                                    batch = []; bytes = 0;
                                }
                            }
                            timing.unpackMs += performance.now() - started;
                            if (batch.length) yield batch;
                        } else yield rows;
                    }
                }
                const started = performance.now();
                await restoreBackupTablePages(storage, table, orderedPages(), true, count => { timing.rows = count; reportRows(count); }, retry);
                timing.writeMs = performance.now() - started - timing.readMs - timing.unpackMs;
                continue;
            }
            let replaceOnCommit = !mediaOnly;
            // 包里损坏的那几份，本机有的话留着
            const keepRows = [...(store === 'assets' ? LOCAL_ONLY_ASSETS : []),
                ...[...damagedRows].map(key => JSON.parse(key) as [string, string]).filter(([from]) => from === store).map(([, id]) => id)];
            for (const [index, path] of paths.entries()) {
                startPage(index);
                let since = performance.now();
                const text = await reread<string>(() => zip.file(path).async('string'));
                timing.readMs += performance.now() - since; since = performance.now();
                let parsed = await readRows(path, store, text);
                if (FILE_STORES.has(store)) parsed = parsed.filter(row => !damagedRows.has(JSON.stringify([store, row.id])));
                if (store === 'assets') for (const row of parsed) filterBackupMirror(row, space.local);
                let rows: any[];
                if (isOpaqueStore(store)) rows = await Promise.all(parsed.map((row: any) => mapOpaqueRow(store, row, unpack)));
                else if (store === 'messages' || store === 'memory_links' || store === 'memory_nodes') {
                    // 迁入和乱序页也只对带封装的行做异步解包，编号仍在下面统一改写。
                    rows = parsed.every(plainGraphValue) ? parsed : await Promise.all(parsed.map(row => plainGraphValue(row) ? row : unpack(row)));
                } else rows = await unpack(parsed);
                if (store === 'assets') rows = mediaOnly ? rows.filter(row => row.id !== 'ls_mirror_v1') : rows.map(withoutPetObservation);
                if (remap && !isOpaqueStore(store)) rows = rows.map(row => collab ? remap.collabRow(row) : remap.row(store, row)).filter(Boolean);
                if (replaceOnCommit && store === 'vr_settings' && market) rows.push(market);
                // 写入记录不经通用改写，它记着的角色和数据编号单独跟着换，撤销时才找得到迁过来的数据。
                if (remap && store === 'custom_app_writes') rows = remapMigratedCustomAppWrites(rows, remap.reference);
                if (mediaOnly && MEDIA_MERGE_STORES.has(store) && !(patched && store !== 'custom_apps')) rows = (await Promise.all(rows.map(row => mergeMediaRow(db, store, row)))).filter(Boolean);
                // 包的行先过一遍清洗（utils/customApps/restoredApps.ts）；媒体包只补本机行的图标，不经过这里。
                if (!mediaOnly && store === 'custom_apps') {
                    const { apps, droppedIds, outdatedNames } = sanitizeRestoredCustomApps(rows);
                    rows = apps;
                    if (outdatedNames.length) options.onOutdatedCustomApps?.(outdatedNames);
                    for (const id of droppedIds) droppedCustomAppIds.add(id);
                }
                timing.unpackMs += performance.now() - since; since = performance.now();
                if (rows.length) {
                    if (patched && MATERIAL_STORES.has(store)) {
                        await retry(() => restoreMaterials(storage, store, table, rows, { theme: view && readThemeSetting(view), absent, stickers, report: patchReport }));
                    } else if (mediaOnly && store === 'bank_data') {
                        await retry(() => new Promise<void>((resolve, reject) => {
                            const tx = storage.transaction(table, 'readwrite');
                            for (const row of rows) restoreBankMedia(tx.objectStore(table), row);
                            tx.oncomplete = () => resolve();
                            tx.onabort = () => reject(tx.error);
                        }));
                    } else if (mediaOnly && store === 'messages') {
                        await retry(() => restoreMessageMedia(storage, rows));
                    } else if (mediaOnly && store === 'gallery') {
                        await retry(() => restoreGalleryMedia(storage, rows));
                    } else if (replaceOnCommit && FILE_STORES.has(store)) {
                        await retry(() => clearSpaceTable(storage, table, keepRows, rows));
                    } else if ((memoryGraphStores as readonly string[]).includes(table)) {
                        await retry(() => writeBackupPage(storage, table, rows, replaceOnCommit, done => reportRows(timing.rows + done)));
                    } else {
                        await retry(() => commitSpaceRows(storage, { [table]: rows }, replaceOnCommit));
                    }
                    replaceOnCommit = false;
                }
                timing.writeMs += performance.now() - since;
                timing.rows += rows.length;
                reportRows(timing.rows);
            }
            if (replaceOnCommit) await retry(() => clearSpaceTable(storage, table, keepRows,
                store === 'vr_settings' && market ? [market] : []));
        }
        const emptyRow = emptyThemeAsset(view && readThemeSetting(view));
        for (const { store, table, collab, paths } of patches) for (const [index, path] of paths.entries()) {
            report('正在写入', `${space.name} · ${store}`, index + 1, paths.length); unit++;
            const packed = await readRows(path, store, await reread<string>(() => zip.file(path).async('string')));
            const rows = await unpack(packed.filter(row => !damagedPatches.has(JSON.stringify([store, row.key])))) as ImagePatch[];
            await retry(() => applyImagePatches(collab ? collaboration : db, table, rows, patchReport, store === 'assets' ? emptyRow : undefined));
        }
        if (market && !space.stores.vr_settings) await retry(() => commitSpaceRows(db, { vr_settings: [market] }));
        // 被丢掉的 App，它的数据和写入记录也删掉；这两张表在包里排在包之前，所以等整个空间写完再删。
        if (droppedCustomAppIds.size) await retry(() => new Promise<void>((resolve, reject) => {
            const hasWrites = db.objectStoreNames.contains('custom_app_writes');
            const tx = db.transaction(hasWrites ? ['custom_app_data', 'custom_app_writes'] : 'custom_app_data', 'readwrite');
            for (const id of droppedCustomAppIds) {
                tx.objectStore('custom_app_data').delete(customAppDataRange(id));
                if (!hasWrites) continue;
                const cursorRequest = tx.objectStore('custom_app_writes').index('appId').openCursor(IDBKeyRange.only(id));
                cursorRequest.onsuccess = () => {
                    const cursor = cursorRequest.result;
                    if (!cursor) return;
                    cursor.delete();
                    cursor.continue();
                };
            }
            tx.oncomplete = () => resolve();
            tx.onerror = tx.onabort = () => reject(tx.error || new Error('删除自定义 App 数据失败'));
        }));
        // 没同意连接包里的后端：地址与本机不同的不写，本机的也不清
        const allowed: Record<string, string> = !asNewUsers && !allowBackendConnection && view ? keepLocalBackends(space.local, view) : space.local;
        const packed = Object.fromEntries(Object.entries(allowed).filter(([key]) => !privateLocalExcluded(key) && (!mediaOnly || !patched && /^(os_theme|tama_style|companion_frame|companion_layout|mg_style)/.test(key))));
        const local = mediaOnly ? packed : fillLocalEntries(packed, keptSecrets[secretTargets.findIndex(target => target.db === db)], key => !isSharedSpaceKey(key) && !privateLocalExcluded(key));
        if (mediaOnly && view) Object.assign(local, musicCoverPatches(space.local, view));
        if (!mediaOnly && view) {
            if (local[PENDING_DIARIES] !== undefined) local[PENDING_DIARIES] = mergeDiaryDrafts(local[PENDING_DIARIES], view.getItem(PENDING_DIARIES));
            // 旧备份只有缓存时不删除本机文档。覆盖同名项时直接写新值，避免先删旧值。
            clearDataMarks(view);
            const replaceLocal = manifest.localDocumentsVersion === 1 || Object.keys(local).length > 0;
            for (const key of Object.keys(readSpaceLocal(space.id))) {
                if (key === PENDING_DIARIES || Object.hasOwn(local, key) || privateLocalExcluded(key) || Object.hasOwn(space.local, key) && !Object.hasOwn(allowed, key)) continue;
                if (manifest.localDocumentsVersion !== 1 && isPortableDocument(key)) continue;
                if (replaceLocal || key === LEGACY_MARKET_KEY) view.removeItem(key);
            }
        }
        if (mediaOnly && 'os_theme' in local) {
            const incoming = parseStoredTheme(local.os_theme);
            const stored = rawSpaceStorage && createSpaceStorage(rawSpaceStorage, space.id).getItem('os_theme');
            if (incoming) local.os_theme = JSON.stringify(mergeHomeWidgetMedia(incoming, parseStoredTheme(stored) ?? {}));
            else delete local.os_theme;
        }
        writeSpaceLocal(space.id, local);
        if (mediaOnly && view) applyLocalImagePatches(view, await unpack(space.imagePatches?.local),
            key => !privateLocalExcluded(key) && !isSharedSpaceKey(key), patchReport);
        await flushLocalDocuments();
        if (!mediaOnly) {
            if (space.id === SESSION_SPACE_ID) await refreshMarketStore();
            else notifyMarketChange(space.id);
        }
    }
    report('正在收尾');
    const finishStarted = performance.now();
    logPatchReport(patchReport);
    unmatched.characters += patchReport.missingCharacters.size;
    if (unmatched.characters || unmatched.users) options.onUnmatchedMedia?.(unmatched);
    const catalog = listUserSpaces();
    // 媒体包只补图片，不新增用户，也不改用户名字。
    if (!mediaOnly) for (const { space } of prepared) {
        const index = catalog.findIndex(s => s.id === space.id);
        if (index < 0) catalog.push({ id: space.id, name: space.name }); else catalog[index] = { id: space.id, name: space.name };
    }
    if (!mediaOnly) { saveUserSpaces(catalog); await persistSpaceCatalog(); }
    if (!asNewUsers && !mediaOnly) await importAmsg2GlobalConfig(manifest.backend, { allowBackendConnection });
    if (!asNewUsers && !mediaOnly && rawSpaceStorage) writeRestoredSettings(fillLocalEntries(Object.fromEntries(Object.entries(allowBackendConnection ? manifest.settings || {} : keepLocalBackends(manifest.settings || {}, rawSpaceStorage))
        .filter(([key, value]) => isSharedSpaceKey(key) && !privateLocalExcluded(key) && typeof value === 'string')), keptSecrets[0], key => isSharedSpaceKey(key) && !privateLocalExcluded(key)), rawSpaceStorage);
    if (userLocation && rawSpaceStorage) {
        for (const { space } of prepared) {
            const audience = userLocation.audiences[space.id];
            createSpaceStorage(rawSpaceStorage, space.id).setItem(USER_LOCATION_STORAGE_KEY, JSON.stringify({
                ...userLocation.settings, ...(audience === null ? {} : { characterIds: audience }),
            }));
        }
        // Invalidate any lookup/cache in the current page while keeping its own audience intact.
        (await import('./userLocation')).invalidateUserLocationContext();
    }
    for (const [index, target] of secretTargets.entries()) await restoreLocalSecrets(target, keptSecrets[index]);
    const unfilled = [...new Set(keptSecrets.flatMap(kept => [...kept.unfilled]))];
    if (unfilled.length) options.onUnfilledSecrets?.(unfilled);
    await flushLocalDocuments();
    stats.finishMs = performance.now() - finishStarted;
    return prepared.map(({ space }) => ({ id: space.id, name: space.name }));
}
