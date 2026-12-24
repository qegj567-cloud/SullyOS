import { saveCompanionCustomAction, type CompanionCustomAction } from './companionWardrobe';
import { syncContractNote, appointmentIndex, readContractRecords, writeCalendarRecord } from './contractCalendarStore';
import { stripContractSlots } from './contractAppointments';
import { prepareScheduleWrite, readScheduleCover } from './scheduleCover';
import { putMessageVoice, readMessageVoice, deleteMessageVoice, type TtsAudioSource, type StoredMessageVoice } from './messageVoiceStorage';
import { spaceDatabaseName, SESSION_SPACE_ID, DEFAULT_SPACE_ID, createSpaceStorage, rawSpaceStorage, listUserSpaces, assertUserSpaceAvailable } from './userSpaces';
import { clearEmojiOriginals } from './emojiOriginals';
import { openBackupReadSnapshot } from './backupReadSnapshot';
import { restoreBankMedia } from './bank/cafeBackupMedia';
import { openLegacyMessageRows, prepareMessageBatches, restoreMessageMedia, restoreGalleryMedia } from './backupMessageRows';
import { restoreBackupTablePages } from './backupTableRestore';
import { writeBackupPage } from './backupPageWriter';
import { approxRecordBytes, PAGE_BYTE_BUDGET } from './backupPageReader';
import { BUILTIN_SULLY_ID } from './sullyIdentity';
import { patchEmojiOriginal } from './emojiBackup';
import { withSharedAssetLock, canCoordinateAssetDeletion } from './sharedAssetLock';
import { readLocalCursor } from './localRead';
import { isLargeValueReadError, readStoreByKey } from './indexedDbRead';
import { isRecordableLifeDate } from './localDate';
import { isSameCoreModel } from './apiCallLog';
import { restorePetMedia } from './desktopPet/media';
import { restoreUserProfileMedia } from './userProfileMedia';
import { legacyStickerGroupOwner, stickerGroupFor } from './desktopPet/stickerCard';
import { applyFriendFeedMedia, collectFriendFeedMedia, isActivityTextAsset, closetPictureOwner, withoutPetObservation } from './activityBackup';
import { isFontLibraryAsset } from './fontLibrary';
import { HELP_HISTORY_KEY, helpTextHistory, restoreHelpMedia } from './sullyHelpBackup';
import { forgetDatabase, noteDatabaseCreated, noteDatabaseOpened, reportDatabaseFailure } from './databaseHealth';
import { trackEvent } from './analytics';
import { notifyLifeReminderInputs } from './lifeReminderEvents';
import {
    deleteCharacterSafetySnapshots,
    deleteSpaceSafetySnapshots,
    isUnreadableRecordError,
    recoverCharacterFromSafetySnapshot,
    scheduleCharacterSafetySnapshot,
    seedMissingCharacterSafetySnapshots,
    writeCharacterSafetySnapshotNow,
} from './characterSafetySnapshots';
import { associateDatabaseOpen, beginDatabaseOpen, recordDatabaseOpen } from './databaseOpenDiagnostics';
import {migrateLegacyWhiteboxPresets} from './legacyWhiteboxPresets';
import { storageKeys } from './storageKeyList';
import { filterBackupMirror } from './localDocumentBackup';
import {restoreDecorationMedia} from './decorationMediaBackup';
import {exportBeautyPreferences,importBeautyPreferences} from './beautyPreferencesBackup';
import {exportBeautyAuthorBackup,importBeautyAuthorBackup} from './beautyAuthorBackup';
import { toMountedWorldbook, upsertMountedWorldbooks, worldbookSwitchesDiffer } from './worldbook';
import { persistCharacterWithHomeMessages } from './homeMessageBridge';
import { buildPhoneEvidenceChatCard, phoneEvidenceDeliveryId, applyPhoneEvidenceChatLink, PHONE_EVIDENCE_SYNCED } from './phoneEvidence';
import { mergePhoneGeneration, PHONE_GENERATION_COMMITTED, type PhoneGeneration, type PhoneStateStep } from './phoneGeneration';
import { calibratedDeliveryKey } from './chatDeliveryReceipts';
import {deleteLinkedSecretNotes, announceSecretNotesChanged} from './secretNote';
import { stripLeakedAttrs } from './vrWorld/leakedAttrs';
import {
    announceLibraryDeletionEffects,
    applyLibraryCardDeletionsInTx,
    isLibraryVRCard,
    restoreLibraryCardSources,
    stripDanglingAnnotationTargets,
    syncAnnotationToLibraryCard,
    VR_ANNOTATIONS_UPDATED,
} from './vrWorld/libraryAnnotations';
import { ensureStoryTimelineRepair, invalidateStoryTimelineRepair } from './storyTheaterTimeline';

import { orderWorldEpisodes } from './worldHome/episodeOrder';
import type { InstalledCustomApp, CustomAppDataRecord, CustomAppWriteRecord } from './customApps/types';
import { mergeRestoredCustomAppIcon, sanitizeRestoredCustomApps } from './customApps/restoredApps';
import { fillPhotoMedia } from './photoMediaRows';



import {
    CharacterProfile, ChatTheme, Message, UserProfile,
    Task, Anniversary, DiaryEntry, RoomTodo, RoomNote, DailySchedule,
    GalleryImage, FullBackupData, GroupProfile, SocialPost, StudyCourse, GameSession, Worldbook, NovelBook, Emoji, EmojiCategory,
    BankTransaction, SavingsGoal, BankFullState, DollhouseState, XhsStockImage, XhsActivityRecord, XhsOwnedPost, SongSheet, QuizSession, GuidebookSession,
    LifeSimState, HandbookEntry, Tracker, TrackerEntry, HotNewsSnapshot,
    LifeRecord, MedPlan, LifeRecordSettings, WorkoutRoutine, CharacterGroup,
    VRWorldNovel, VRLibraryCategory, VRNovelAnnotation, CustomCreatorPart, VRMusicRoomState, VRGuestbookState, VRScript, VRStagedPlay, VRLetter,
    WorldProfile, WorldEpisode, StoryTheaterEntry, StoryTheaterPreset, StoryTheaterMask
} from '../types';
import { exportPostOfficeLocal, importPostOfficeLocal } from './vrWorld/postOffice';
import { exportSignalLocal, importSignalLocal } from './vrWorld/signal';
import { exportLuckinLocal, importLuckinLocal } from './luckinMcpClient';
import { exportMcdLocal, importMcdLocal } from './mcdMcpClient';
import { exportMcpLocal, importMcpLocal } from './mcpClient';
import { exportHome3DLocal, importHome3DLocal, HOME3D_LOCAL_KEYS } from './home3DBackup';
import { exportAmsg2GlobalConfig, importAmsg2GlobalConfig } from './activeMsgStore';
import { exportUserLocationSettings, importUserLocationSettings } from './userLocationBackup';
import { exportSubtitleSettings, importSubtitleSettings } from './chatTranslationStyle';
import { validateUserLocationConfig } from './userLocationPrivacy';
import { exportWorldHomeLocal, importWorldHomeLocal } from './worldHome/localBackup';
import { exportDesktopSkinLocal, importDesktopSkinLocal } from './desktopSkinBackup';
import { isMediaOnlyBackup, pendingBackupField, readBackupField } from './backupFormat';
import { legacyPictureBytes } from './backupBlobs';
import { applyImagePatches, isImagePatchStore, pickImages, type ImagePatch } from './backupImagePatch';
import type { UnmatchedMedia } from './backupImportPolicy';
import { MARKET_RECORD_ID, updateMarketRaw } from './vrWorld/marketStore';
import { editLibrary, VR_LIBRARY_RECORD, type LibraryEdit } from './vrWorld/library';
import { IS_PACKAGED_APP } from './iosPackage';
import { RELOAD } from './platformWording';

const DB_NAME = spaceDatabaseName('AetherOS_Data');
// v67：两条并行线各自用掉了 v65/v66（A线: blob_assets + 生活记录；B线: room_plates 门牌 + digest_reports 消化日志），
// 合并后统一推到 67——建表全部走幂等的 if(!contains)，任一侧的 v66 老库升级时都会补齐缺的那组表。
// v68：character_groups 角色分组（神经链接"文件夹"，见 types.ts CharacterGroup）。
// v69：见面·剧情条目与糯米机原生预设。正文继续复用 messages 表，避免再造会话存储。
// v70：剧场面具箱（原创人物面具）；角色面具仍只存 characterId，不复制神经链接资料。
// v71：角色小红书伪主页；发帖归属与可删除的自由活动日志分离。
// v72: home projection reads only home-source rows, never scans private-chat history.
// v73: direct home-turn lookups for incremental journal writes.
// v74: merge master delivery lookup with both home indexes, including existing v73 databases.
// v75：桌面组件只读用得到的那一点——courses/games 加 widgetDigest 覆盖索引，guidebook 加 charId_lastPlayedAt，
//      memory_nodes 加 charId_pinnedUntil（见 docs/launcher-widgets.md「取数规则」）。都是在已有表上建索引，老数据照常可读。
// v76：只索引用户明确排入角色日程的记录。未关联和待确认的记录没有索引项。
// v78：生活记录独立 App 新增 workout_routines（跟练动作本）。
// v79：自定义 App（custom_apps 已安装的包，custom_app_data 各 App 自己的键值数据，见 docs/custom-apps.md）。
//      有的测试库在更早的版本号上就建了这两张表，所以建表和建索引都按「不存在才建」写，不看 oldVersion。
// v80：自定义 App 的写入记录 custom_app_writes（每笔写入一行，按 appId 建索引，见 docs/custom-apps.md「写入记录与撤销」）。
// v81：api_call_log 改成一次调用一行并加 usageDigest 索引；旧的整份记录 'log' 和 'usage-daily' 升级时直接删掉（见 docs/api-call-log.md「存储」）。
const DB_VERSION = 81;

const STORE_CHARACTERS = 'characters';
const STORE_CHAR_GROUPS = 'character_groups'; // 角色分组定义（角色通过 groupId 指向；与群聊 groups 无关）
const STORE_MESSAGES = 'messages';
const STORE_EMOJIS = 'emojis';
const STORE_EMOJI_CATEGORIES = 'emoji_categories'; 
const STORE_THEMES = 'themes';
const STORE_ASSETS = 'assets';
const STORE_BLOB_ASSETS = 'blob_assets'; // 图片二进制 Blob 存储（key=生成 id，value={id, blob}）；壁纸/小屋等图片改存 Blob 而非 base64，省 ~33% 空间且不占 JS 堆。见 utils/blobRef.ts
const STORE_SCHEDULED = 'scheduled_messages'; 
const STORE_GALLERY = 'gallery';
const STORE_USER = 'user_profile'; 
const STORE_DIARIES = 'diaries';
const STORE_TASKS = 'tasks'; 
const STORE_ANNIVERSARIES = 'anniversaries';
const STORE_ROOM_TODOS = 'room_todos'; 
const STORE_ROOM_NOTES = 'room_notes'; 
const STORE_GROUPS = 'groups'; 
const STORE_JOURNAL_STICKERS = 'journal_stickers';
const STORE_SOCIAL_POSTS = 'social_posts';
const STORE_COURSES = 'courses';
const STORE_GAMES = 'games';
const STORE_WORLDBOOKS = 'worldbooks'; 
const STORE_NOVELS = 'novels';
export type NovelUpdate = Partial<NovelBook> | ((book: NovelBook) => Partial<NovelBook>);
const STORE_BANK_TX = 'bank_transactions';
const STORE_BANK_DATA = 'bank_data';
const STORE_XHS_STOCK = 'xhs_stock';
const STORE_XHS_ACTIVITIES = 'xhs_activities';
const STORE_XHS_OWNED_POSTS = 'xhs_owned_posts';
const STORE_SONGS = 'songs';
const STORE_QUIZZES = 'quizzes';
const STORE_GUIDEBOOK = 'guidebook';
const STORE_LIFE_SIM = 'life_sim';
const STORE_DAILY_SCHEDULE = 'daily_schedule';
const STORE_HANDBOOK = 'handbook'; // 跨角色聚合手账，每天一条 entry，id = 'YYYY-MM-DD'
const STORE_TRACKERS = 'trackers';                // 手账打卡 tracker 定义
const STORE_TRACKER_ENTRIES = 'tracker_entries';  // tracker 每日打卡数据
const STORE_HOTNEWS = 'hotnews_snapshots';        // 分时段热点快照（全角色共享，key=日期#时段）
const STORE_VR_NOVELS = 'vr_novels';              // 虚拟世界「彼方」全局小说库（所有角色共享原文）
const STORE_VR_ANNOTATIONS = 'vr_annotations';    // 虚拟世界小说批注（per-segment per-char，可互相吐槽）
const STORE_CC_PARTS = 'cc_custom_parts';         // 捏脸系统自定义部件（开发模式追加，注入捏人器）
const STORE_VR_MUSIC = 'vr_music';                // 听歌房共享状态（单例 nowPlaying + 循环队列）
const STORE_VR_GUESTBOOK = 'vr_guestbook';        // 留言簿共享版聊墙（单例 messages）
const STORE_VR_SCRIPTS = 'vr_scripts';            // 剧院·投稿剧本库（每份剧本一条）
const STORE_VR_PLAYS = 'vr_plays';                // 剧院·历史舞台剧（每场演出一条）
const STORE_VR_PRESETS = 'vr_presets';            // 剧院·用户自定义写作风格预设（key 为主键）
const STORE_VR_LETTERS = 'vr_letters';            // 邮局信件（本地存档 + 待寄出/待回复队列）
const STORE_VR_SETTINGS = 'vr_settings';          // 彼方设置单例：独立 API（id='api'）+ 调用记录（id='apilog'）
const STORE_API_CALL_LOG = 'api_call_log';        // 全局 API 调用记录：一次调用一行（主键=调用 id，保留近 5 天）+ 抓包单例 'one-shot-capture'
const STORE_WORLDS = 'worlds';                    // 家园·世界定义（成员/NPC/居住/关系/模式）
const STORE_WORLD_EPISODES = 'world_episodes';    // 家园·演绎历史（每轮一条，index worldId）
const STORE_LIFE_RECORDS = 'life_records';        // 生活记录：饮食/饮水/睡眠/生理期/药盒打卡/锻炼（记账走 bank_transactions）
const STORE_MED_PLANS = 'med_plans';              // 药盒计划（每天几点吃什么药）
const STORE_LIFE_SETTINGS = 'life_record_settings'; // 生活记录设置单例（id='main'：周期长度/关注营养指标等）
const STORE_WORKOUT_ROUTINES = 'workout_routines'; // 跟练动作本（视频抽帧/AI 拆解的动作清单与时长）
const STORE_STORY_THEATERS = 'story_theaters';       // 见面·剧情条目（消息用 story-theater:${id}）
const STORE_STORY_THEATER_PRESETS = 'story_theater_presets'; // 糯米机原生剧情预设
const STORE_STORY_THEATER_MASKS = 'story_theater_masks'; // 剧场原创人物面具
const STORE_CUSTOM_APPS = 'custom_apps';           // 自定义 App：已安装的包（主键 id = manifest.id）
const STORE_CUSTOM_APP_DATA = 'custom_app_data';   // 自定义 App 自己的键值数据（主键 [appId, key]）
const STORE_CUSTOM_APP_WRITES = 'custom_app_writes'; // 自定义 App 写回主应用的记录（主键 id，索引 appId）

// API 调用记录：保留近 5 天，超期丢弃；再加一个硬上限，防止失控的循环调用把存储塞爆
const API_CALL_LOG_MAX_AGE_MS = 5 * 24 * 60 * 60 * 1000;
const API_CALL_LOG_MAX_ENTRIES = 5000;

// ─── 桌面组件用的摘要（docs/launcher-widgets.md「取数规则」） ───
// 课程带整本教材原文、跑团带全部日志，单条记录就很大。保存时顺手算一份几十字的摘要放在记录自己身上，
// 再在摘要上建索引：读索引键（openKeyCursor）就拿到了要显示的字段，记录本身一行都不读。
// 摘要跟记录同生同灭，备份、恢复、删除都不会让它和正文对不上；缺摘要的旧记录由读的一方补一次。
// 改了摘要里的字段就换个字段名和索引名，让旧摘要整体失效重算，不要原地改顺序。
export const WIDGET_DIGEST_INDEX = 'widgetDigest';
/** [最近学习时间, 课程名, 当前章节名, 总进度 0–100, 当前章节序号, 章节总数] */
export type CourseWidgetDigest = [number, string, string, number, number, number];
/** [最近游玩时间, 标题, 主题, HP, SAN, 金币, 地点, 最后一句 GM 台词] */
export type GameWidgetDigest = [number, string, string, number, number, number, string, string];
/** 某一天的 API 调用汇总，读的时候从调用记录的 usageDigest 索引键现算。 */
export interface ApiUsageDay { calls: number; failures: number; tokens: number }
/**
 * API 调用记录每行带的摘要，索引同名。调用记录页的合计、模型不符和桌面「API 用量」都只读索引键。
 * [时间, 已顶替, 生成中, 失败, 总 Token, 输入 Token, 输出 Token, 模型不符]，是否类的记 0 / 1。
 */
export const API_CALL_DIGEST_INDEX = 'usageDigest';
export type ApiCallUsageDigest = [number, number, number, number, number, number, number, number];

// 索引键只收数字和字符串，NaN、undefined 会让这条记录整个不进索引
const digestNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : 0;
const digestText = (value: unknown, max = 60) => typeof value === 'string' ? value.trim().slice(0, max) : '';

/** 一段话的第一句（到句末标点或换行为止），太长截断。 */
export function firstSentence(text: string, max = 60): string {
    const flat = text.replace(/[*_#>`]/g, '').trim();
    const match = flat.match(/^[^\n。！？!?…]*[。！？!?…]*/);
    const sentence = (match?.[0] || flat).trim();
    return sentence.length > max ? `${sentence.slice(0, max)}…` : sentence;
}

export function courseWidgetDigest(course: StudyCourse, studiedAt: number): CourseWidgetDigest {
    const chapters = Array.isArray(course.chapters) ? course.chapters : [];
    const index = Math.min(Math.max(0, digestNumber(course.currentChapterIndex)), Math.max(0, chapters.length - 1));
    return [digestNumber(studiedAt), digestText(course.title), digestText(chapters[index]?.title), Math.min(100, Math.max(0, Math.round(digestNumber(course.totalProgress)))), index, chapters.length];
}

export function gameWidgetDigest(game: GameSession): GameWidgetDigest {
    const logs = Array.isArray(game.logs) ? game.logs : [];
    let gmLine = '';
    for (let i = logs.length - 1; i >= 0; i--) {
        if (logs[i]?.role === 'gm' && typeof logs[i].content === 'string' && logs[i].content.trim()) { gmLine = firstSentence(logs[i].content); break; }
    }
    const status = game.status || ({} as GameSession['status']);
    return [digestNumber(game.lastPlayedAt), digestText(game.title), digestText(game.theme, 20), digestNumber(status.health), digestNumber(status.sanity), digestNumber(status.gold), digestText(status.location), gmLine];
}

/** 被顶替的那轮没有自己的请求，日用量不算一次调用；还在生成的不算失败。口径与调用记录页一致。 */
function apiCallUsageDigest(entry: any): ApiCallUsageDigest {
    const flag = (value: unknown) => value ? 1 : 0;
    const mismatch = typeof entry.model === 'string' && typeof entry.backendModel === 'string' && !!entry.backendModel
        && entry.backendModel !== entry.model && !isSameCoreModel(entry.model, entry.backendModel);
    return [digestNumber(entry.timestamp), flag(entry.superseded), flag(entry.pending), flag((!entry.ok || entry.outputLimit) && !entry.pending),
        digestNumber(entry.totalTokens), digestNumber(entry.promptTokens), digestNumber(entry.completionTokens), flag(mismatch)];
}

/** 写一行调用记录。没有时间或已过期的不落库：例如第一笔已被裁掉后才到的结算补丁（不带 timestamp），落下去就进不了时间索引、永远剪不掉。 */
function putApiCallRow(store: IDBObjectStore, row: any): void {
    if (!Number.isFinite(row.timestamp) || row.timestamp < Date.now() - API_CALL_LOG_MAX_AGE_MS) { store.delete(row.id); return; }
    store.put({ ...row, usageDigest: apiCallUsageDigest(row) });
}

/** 每个写入事务末尾：按时间索引删掉超过 5 天的，再按条数上限从最旧删。 */
function pruneApiCallLog(store: IDBObjectStore): void {
    // canary 与正式版同网址共用数据库：还在 v80 的版本打开 v81 库时走不带版本号的兜底，会继续写旧的整份记录。master 也升到 81 之后删掉这两句
    store.delete('log');
    store.delete('usage-daily');
    const index = store.index(API_CALL_DIGEST_INDEX);
    const expired = index.openKeyCursor(IDBKeyRange.upperBound([Date.now() - API_CALL_LOG_MAX_AGE_MS]));
    expired.onsuccess = () => {
        const cursor = expired.result;
        if (cursor) { store.delete(cursor.primaryKey); cursor.continue(); return; }
        const count = index.count();
        count.onsuccess = () => {
            let excess = count.result - API_CALL_LOG_MAX_ENTRIES;
            if (excess <= 0) return;
            const oldest = index.openKeyCursor();
            oldest.onsuccess = () => {
                const row = oldest.result;
                if (!row || excess-- <= 0) return;
                store.delete(row.primaryKey);
                row.continue();
            };
        };
    };
}

async function writeApiCallLog(label: string, work: (store: IDBObjectStore) => void): Promise<void> {
    const db = await openDB();
    if (!db.objectStoreNames.contains(STORE_API_CALL_LOG)) return;
    const tx = db.transaction(STORE_API_CALL_LOG, 'readwrite');
    const store = tx.objectStore(STORE_API_CALL_LOG);
    work(store);
    pruneApiCallLog(store);
    return transactionDone(tx, label);
}

export interface ScheduledMessage {
    id: string;
    charId: string;
    content: string;
    dueAt: number;
    createdAt: number;
}

// Built-in Presets
const SULLY_CATEGORY_ID = 'cat_sully_exclusive';
export const SULLY_PRESET_EMOJIS = [
    { name: 'Sully晚安', url: 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/night.png', categoryId: SULLY_CATEGORY_ID },
    { name: 'Sully无语', url: 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/w.png', categoryId: SULLY_CATEGORY_ID },
    { name: 'Sully偷看', url: 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/see.png', categoryId: SULLY_CATEGORY_ID },
    { name: 'Sully打气', url: 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/fight.png', categoryId: SULLY_CATEGORY_ID },
    { name: 'Sully生气', url: 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/an.png', categoryId: SULLY_CATEGORY_ID },
    { name: 'Sully疑惑', url: 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/sDN.png', categoryId: SULLY_CATEGORY_ID },
    { name: 'Sully道歉', url: 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/sorry.png', categoryId: SULLY_CATEGORY_ID },
    { name: 'Sully等你消息', url: 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/wait.png', categoryId: SULLY_CATEGORY_ID },
];

// 单例连接缓存。openDB 原本每次调用都新开一条 IDB 连接, 既不复用也不 close ——
// 在记忆管线 (hybridSearch / touchAccess 等) 并发读写下会瞬间堆出几十条 AetherOS_Data
// 连接, 撑爆 Chromium 底层 backing store; 一旦底层报错, 整个 origin 的 IndexedDB
// (含 Service Worker 的 dedupe / inbox 库) 可能跟着开不了或被强关, 推送消息因此确认超时。
// 改成复用同一条连接, 并在连接被外部失效 (另一 tab 升级版本 / 浏览器强制关闭) 时
// 清掉缓存, 下次 openDB 自动重开 —— 一处改, 全部 ~165 个调用点受益。
/**
 * 召回结果与门牌只对算出它们的那一次请求有效，进出数据库都剥掉。
 * 很多 App 直接在共享的角色对象上跑召回，随后的任意一次保存会把这份结果写进库，
 * 下次加载后别的入口（含主动消息打包）会把几周前、别处话题的召回当成当前记忆。
 * 读的时候也剥，是为了让库里已经存下的旧值一并作废。
 */
const withoutRuntimeRecall = <T extends CharacterProfile | undefined>(character: T): T => {
    if (!character || (!('memoryPalaceInjection' in character) && !('roomPlatesInjection' in character))) return character;
    const { memoryPalaceInjection: _recall, roomPlatesInjection: _plates, ...rest } = character;
    return rest as T;
};

/** 和新消息同事务失效镜像，防止后台把刚清掉的旧水位重新恢复。 */
export function clearStaleMemoryMirror(transaction: IDBTransaction, charId: string, newId: number): void {
    const assets = transaction.objectStore(STORE_ASSETS);
    const key = `mp_hwm_v1_${charId}`;
    const request = assets.get(key);
    request.onsuccess = () => {
        const mirror = request.result?.data;
        const hwm = typeof mirror === 'number' ? mirror : Number(mirror?.msgId);
        if (Number.isFinite(hwm) && hwm >= newId) assets.delete(key);
    };
}

/** 一个自定义 App 在 custom_app_data 里的那一段。数组键排在字符串之后，所以 [appId, []] 是这一段的上界。 */
export const customAppDataRange = (appId: string) => IDBKeyRange.bound([appId], [appId, []]);

const requestResult = <T,>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
});

/**
 * 写事务提交后才 resolve：只等请求成功的话，调用方紧接着读可能还读到旧值，事务中止也发现不了。
 * DB 里的写函数都要等提交（配额不足时 iOS 会中止事务，不等就成了「界面说已保存、库里没有」），
 * dbWriteDurability.test.ts 有源码守卫。
 */
const transactionDone = (tx: IDBTransaction, label: string) => new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    // 事务中止时，还没完成的请求先冒泡一个 error 事件，这时 tx.error 可能还是 null，取请求自己的错误
    tx.onerror = (event) => reject(tx.error || (event.target as IDBRequest | null)?.error || new Error(`${label} failed`));
    tx.onabort = () => reject(tx.error || new Error(`${label} aborted`));
});

/** 长时间等待之后的写回：同一事务里读库中最新的一行再合并。行已删除或 update 返回 null 时不写入，返回 null。 */
const updateStoredRow = async <T,>(storeName: string, id: string, update: (current: T) => T | null, label: string): Promise<T | null> => {
    const db = await openDB();
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const request = store.get(id);
    let updated: T | null = null;
    let failure: unknown;
    request.onsuccess = () => {
        try {
            updated = request.result ? update(request.result) : null;
            if (updated) store.put(updated);
        } catch (error) {
            failure = error;
            tx.abort();
        }
    };
    await transactionDone(tx, label).catch(error => { throw failure ?? error; });
    return updated;
};

/** watchLoss：只有本页所在空间的主库参与「被清空重建」的识别，跨空间打开别人的库不算。 */
function makeSpaceOpener(DB_NAME: string, watchLoss: boolean) {
 let dbPromise: Promise<IDBDatabase> | null = null;
 const open = (): Promise<IDBDatabase> => {
  if (dbPromise) return dbPromise;

  const promise = new Promise<IDBDatabase>((resolve, reject) => {
    const diagnosticRequest = beginDatabaseOpen(DB_VERSION);
    const openVersions = { requestedVersion: DB_VERSION, requestId: diagnosticRequest };
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    // onblocked 不是终态: 它先 reject, 但底层 open request 还活着, 等占用方关闭后仍会
    // 触发 onsuccess。用 settled 标记 promise 已 settle, 让那条迟到的连接被 close 掉而
    // 不是泄漏成一条没人持有、却能 block 后续升级/删库的孤儿连接。
    // 清缓存一律先比对 dbPromise === promise: onclose/onerror 等都是异步回调, 期间若已
    // 重开并缓存了新 promise, 陈旧连接的回调不能误清新单例 (否则又凭空多开一条连接)。
    let settled = false;
    const openTimer = setTimeout(() => {
        recordDatabaseOpen('open-timeout', openVersions);
        settled = true;
        if (dbPromise === promise) dbPromise = null;
        reject(new Error(`本地数据库连接超时，请${IS_PACKAGED_APP ? RELOAD : '关闭其他糯米机页面'}后重试；无需清理数据`));
    }, 20_000);

    request.onerror = () => {
        if (settled) return;
        const err = request.error;
        // 版本回退兜底: 浏览器里已存在「比当前 build 的 DB_VERSION 更高」的版本时
        // (用户先跑过更新的 build / 另一个 tab 升过级 / SW 缓存了更新的 bundle),
        // 带 DB_VERSION 打开会抛 VersionError("lower version than existing")。
        // 旧逻辑直接 reject → 整个 origin 的 IndexedDB 读写全挂: SYSTEM ERROR、
        // 美化(themes 存在库里)读不出来、线下(LifeSim)进不去。其实更高版本的 store
        // 只是当前 schema 的超集, 不带版本号打开就能连到现有版本、读写完全兼容,
        // 不需要也不能降级建表。所以这里回退到「不带版本号 open」一次而不是报死。
        if (err?.name === 'VersionError') {
            recordDatabaseOpen('versionless-fallback', openVersions, err);
            console.warn('[DB] open VersionError —— 现有版本高于当前 build, 回退到不带版本号打开');
            // Keep the timeout active until the versionless request settles.
            // 原 request 已终结 (VersionError 后不会再 onsuccess)，由 fallback 负责结算。
            const fb = indexedDB.open(DB_NAME); // 不带版本号 = 连到现有(更高)版本, 不触发 upgrade
            fb.onsuccess = () => {
                const db = fb.result;
                if (settled) { db.close(); return; }
                clearTimeout(openTimer);
                associateDatabaseOpen(db, diagnosticRequest, DB_VERSION);
                recordDatabaseOpen('open-ready', { ...openVersions, actualVersion: db.version });
                // 与正常路径一致地挂上失效自愈回调 (另一 tab 升级 / 浏览器强关连接)。
                db.onversionchange = () => {
                    recordDatabaseOpen('version-change', { ...openVersions, actualVersion: db.version });
                    db.close();
                    if (dbPromise === promise) dbPromise = null;
                };
                db.onclose = () => {
                    recordDatabaseOpen('connection-closed', { ...openVersions, actualVersion: db.version });
                    if (dbPromise === promise) dbPromise = null;
                };
                resolve(db);
            };
            fb.onerror = () => {
                if (settled) return;
                clearTimeout(openTimer);
                recordDatabaseOpen('open-error', openVersions, fb.error);
                settled = true;
                console.error("DB Open Error (versionless fallback):", fb.error);
                if (dbPromise === promise) dbPromise = null;
                reject(fb.error);
            };
            return;
        }
        clearTimeout(openTimer);
        recordDatabaseOpen('open-error', openVersions, err);
        console.error("DB Open Error:", err);
        if (dbPromise === promise) dbPromise = null; // 打开失败别把 rejected promise 缓存住
        settled = true;
        reject(err);
    };

    request.onsuccess = () => {
        clearTimeout(openTimer);
        const db = request.result;
        // 已经 reject 过 (onblocked / onerror): 这条迟到的连接没人接收, 直接 close,
        // 否则它开着会 block 后续的版本升级 / deleteDatabase。
        if (settled) {
            try { db.close(); } catch { /* ignore */ }
            return;
        }
        associateDatabaseOpen(db, diagnosticRequest, DB_VERSION);
        recordDatabaseOpen('open-ready', { ...openVersions, actualVersion: db.version });
        // 另一个 tab 触发版本升级时必须主动 close 让位, 否则对方 open 会被 block;
        // 顺手清缓存, 下次 openDB 重开到新版本。
        db.onversionchange = () => {
            recordDatabaseOpen('version-change', { ...openVersions, actualVersion: db.version });
            db.close();
            if (dbPromise === promise) dbPromise = null;
        };
        // Chromium 因 backing store 出错等原因强制关闭连接时触发 —— 清缓存自愈,
        // 避免后续操作一直复用一条已死的连接。
        //
        // 已知残余 (有意不修): onclose 是异步派发的, 强关到回调跑之间, 命中这条 fast-path
        // 的调用方会拿到将死连接, 其 db.transaction() 同步抛 InvalidStateError —— 当次操作
        // 失败, 但下一次调用就自愈。主库这 ~165 个调用点全是记忆管线 / UI 读写, 失败是
        // 瞬时且会自然重试的 (不丢数据), 不值得为它给每个调用点铺事务级重试 (要全覆盖得上
        // 共享 runTx 层并迁移所有 DB.* 方法, 是独立大重构)。SW inbox 那条路径不一样: 同样
        // 的竞态会让 push 静默丢失 → 主线程超时, 所以那边 (worker/sw-keep-alive.ts 的
        // withInboxTx) 单独补了「InvalidStateError 清缓存重开一次」的事务级兜底。
        db.onclose = () => {
            recordDatabaseOpen('connection-closed', { ...openVersions, actualVersion: db.version });
            if (dbPromise === promise) dbPromise = null;
        };
        resolve(db);
    };

    request.onblocked = () => {
        clearTimeout(openTimer);
        recordDatabaseOpen('open-blocked', openVersions);
        // 另一个 tab 仍持有旧版本连接, 升级被挡。清缓存 + reject, 别让调用方无限挂着;
        // 与 activeMsgStore / sw-keep-alive 的 openDB 一致, 对方 tab 关闭后下次调用可重试。
        console.warn('[DB] open blocked —— 另一个 tab 仍持有旧版本连接未关闭');
        if (dbPromise === promise) dbPromise = null;
        settled = true;
        reject(new Error(IS_PACKAGED_APP ? '本机数据库正被占用，请重新打开 App 后重试' : '本机数据库被其他标签页占用，请关闭其他标签页后重试'));
    };

    request.onupgradeneeded = (event) => {
      // A legitimate schema migration may be slow; never cancel it halfway.
      clearTimeout(openTimer);
      const db = (event.target as IDBOpenDBRequest).result;
      const upgradeVersions = { ...openVersions, fromVersion: event.oldVersion, actualVersion: db.version };
      recordDatabaseOpen('upgrade-started', upgradeVersions);
      // 主库从零建出来时，对一下它以前是否存在过（docs/backup-pipeline.md「主库被清空重建时的提示」）。
      // dataLoss 是 Chromium 的非标准属性，整个网址只在清库后的第一次打开上出现一次，
      // 常被别的库先拿走，所以以本机登记为准、它只作补充。
      if (watchLoss && event.oldVersion === 0) {
          const source = noteDatabaseCreated(DB_NAME, (event as IDBVersionChangeEvent & { dataLoss?: string }).dataLoss === 'total');
          if (source) recordDatabaseOpen(source === 'reported' ? 'data-loss-reported' : 'data-loss', upgradeVersions);
      }
      const upgradeTransaction = request.transaction!;
      upgradeTransaction.addEventListener('complete', () => recordDatabaseOpen('upgrade-committed', upgradeVersions));
      upgradeTransaction.addEventListener('abort', () => recordDatabaseOpen('upgrade-aborted', upgradeVersions, upgradeTransaction.error));

      const createStore = (name: string, options?: IDBObjectStoreParameters) => {
          if (!db.objectStoreNames.contains(name)) {
              db.createObjectStore(name, options);
          }
      };

      createStore(STORE_CHARACTERS, { keyPath: 'id' });
      createStore(STORE_CHAR_GROUPS, { keyPath: 'id' }); // v68: 角色分组

      if (!db.objectStoreNames.contains(STORE_MESSAGES)) {
        const msgStore = db.createObjectStore(STORE_MESSAGES, { keyPath: 'id', autoIncrement: true });
        msgStore.createIndex('charId', 'charId', { unique: false });
        msgStore.createIndex('groupId', 'groupId', { unique: false }); 
      } else {
          const msgStore = (event.target as IDBOpenDBRequest).transaction?.objectStore(STORE_MESSAGES);
          if (msgStore && !msgStore.indexNames.contains(STORE_MESSAGES) && !msgStore.indexNames.contains('groupId')) {
              try {
                  msgStore.createIndex('groupId', 'groupId', { unique: false });
              } catch (e) { console.log('Index already exists'); }
          }
      }

      // v62: messages 加 [charId, type] 复合索引。彼方动态按 (charId, 'vr_card') 直取 vr_card，
      // 成本只跟 vr_card 条数相关，跟总消息量无关——上万条聊天的用户也不必把整段历史 getAll
      // 进内存再筛。没有 type 字段的老消息不会进此索引，正好不影响（我们只查 vr_card）。
      try {
          const msgStore = (event.target as IDBOpenDBRequest).transaction?.objectStore(STORE_MESSAGES);
          if (msgStore && !msgStore.indexNames.contains('charId_type')) {
              msgStore.createIndex('charId_type', ['charId', 'type'], { unique: false });
          }
      } catch (e) { console.log('charId_type index migration skipped', e); }

      const messageStore = (event.target as IDBOpenDBRequest).transaction!.objectStore(STORE_MESSAGES);
      if (!messageStore.indexNames.contains('charId_source')) {
          messageStore.createIndex('charId_source', ['charId', 'metadata.source'], { unique: false });
      }

      if (!messageStore.indexNames.contains('charId_homeTurn')) {
          messageStore.createIndex('charId_homeTurn', ['charId', 'metadata.homeTurnId'], { unique: false });
      }

      const deliveryStore = (event.target as IDBOpenDBRequest).transaction!.objectStore(STORE_MESSAGES);
      if (!deliveryStore.indexNames.contains('charId_deliveryId')) {
          deliveryStore.createIndex('charId_deliveryId', ['charId', 'metadata.deliveryId'], { unique: false });
      }

      createStore(STORE_EMOJIS, { keyPath: 'name' });
      createStore(STORE_EMOJI_CATEGORIES, { keyPath: 'id' });

      createStore(STORE_THEMES, { keyPath: 'id' });
      createStore(STORE_ASSETS, { keyPath: 'id' });
      createStore(STORE_BLOB_ASSETS, { keyPath: 'id' }); // v65: 图片二进制 Blob 存储
      
      if (!db.objectStoreNames.contains(STORE_SCHEDULED)) {
        const schedStore = db.createObjectStore(STORE_SCHEDULED, { keyPath: 'id' });
        schedStore.createIndex('charId', 'charId', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_GALLERY)) {
          const galleryStore = db.createObjectStore(STORE_GALLERY, { keyPath: 'id' });
          galleryStore.createIndex('charId', 'charId', { unique: false });
      }

      createStore(STORE_USER, { keyPath: 'id' });
      
      if (!db.objectStoreNames.contains(STORE_DIARIES)) {
          const diaryStore = db.createObjectStore(STORE_DIARIES, { keyPath: 'id' });
          diaryStore.createIndex('charId', 'charId', { unique: false });
      }
      
      createStore(STORE_TASKS, { keyPath: 'id' });
      createStore(STORE_ANNIVERSARIES, { keyPath: 'id' });

      if (!db.objectStoreNames.contains(STORE_ROOM_TODOS)) {
          db.createObjectStore(STORE_ROOM_TODOS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_ROOM_NOTES)) {
          const notesStore = db.createObjectStore(STORE_ROOM_NOTES, { keyPath: 'id' });
          notesStore.createIndex('charId', 'charId', { unique: false });
      }

      createStore(STORE_GROUPS, { keyPath: 'id' });
      createStore(STORE_JOURNAL_STICKERS, { keyPath: 'name' });
      createStore(STORE_SOCIAL_POSTS, { keyPath: 'id' });
      createStore(STORE_COURSES, { keyPath: 'id' });
      createStore(STORE_GAMES, { keyPath: 'id' }); 
      createStore(STORE_WORLDBOOKS, { keyPath: 'id' }); 
      createStore(STORE_NOVELS, { keyPath: 'id' });

      createStore(STORE_VR_NOVELS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_VR_ANNOTATIONS)) {
          const vrAnnStore = db.createObjectStore(STORE_VR_ANNOTATIONS, { keyPath: 'id' });
          vrAnnStore.createIndex('novelId', 'novelId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_CC_PARTS)) {
          const ccStore = db.createObjectStore(STORE_CC_PARTS, { keyPath: 'id' });
          ccStore.createIndex('categoryKey', 'categoryKey', { unique: false });
      }
      createStore(STORE_VR_MUSIC, { keyPath: 'id' });
      createStore(STORE_VR_GUESTBOOK, { keyPath: 'id' });
      createStore(STORE_VR_SCRIPTS, { keyPath: 'id' });
      createStore(STORE_VR_PLAYS, { keyPath: 'id' });
      createStore(STORE_VR_PRESETS, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(STORE_VR_LETTERS)) {
          const ltStore = db.createObjectStore(STORE_VR_LETTERS, { keyPath: 'id' });
          ltStore.createIndex('box', 'box', { unique: false });
      }
      createStore(STORE_VR_SETTINGS, { keyPath: 'id' });
      createStore(STORE_API_CALL_LOG, { keyPath: 'id' });

      // v63: 家园（同世界观多角色大世界）
      createStore(STORE_WORLDS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_WORLD_EPISODES)) {
          const weStore = db.createObjectStore(STORE_WORLD_EPISODES, { keyPath: 'id' });
          weStore.createIndex('worldId', 'worldId', { unique: false });
      }

      createStore(STORE_BANK_TX, { keyPath: 'id' });
      createStore(STORE_BANK_DATA, { keyPath: 'id' });
      createStore(STORE_XHS_STOCK, { keyPath: 'id' });

      if (!db.objectStoreNames.contains(STORE_XHS_ACTIVITIES)) {
          const xhsActStore = db.createObjectStore(STORE_XHS_ACTIVITIES, { keyPath: 'id' });
          xhsActStore.createIndex('characterId', 'characterId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_XHS_OWNED_POSTS)) {
          const ownedPostStore = db.createObjectStore(STORE_XHS_OWNED_POSTS, { keyPath: 'id' });
          ownedPostStore.createIndex('characterId', 'characterId', { unique: false });
          ownedPostStore.createIndex('noteId', 'noteId', { unique: false });
      }

      createStore(STORE_SONGS, { keyPath: 'id' });
      createStore(STORE_QUIZZES, { keyPath: 'id' });
      createStore(STORE_GUIDEBOOK, { keyPath: 'id' });
      createStore(STORE_LIFE_SIM, { keyPath: 'id' });
      createStore(STORE_DAILY_SCHEDULE, { keyPath: 'id' });
      createStore(STORE_HANDBOOK, { keyPath: 'id' });

      createStore(STORE_TRACKERS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_TRACKER_ENTRIES)) {
          const teStore = db.createObjectStore(STORE_TRACKER_ENTRIES, { keyPath: 'id' });
          teStore.createIndex('trackerId', 'trackerId', { unique: false });
          teStore.createIndex('date', 'date', { unique: false });
      }

      // v65: 生活记录（档案 App）
      if (!db.objectStoreNames.contains(STORE_LIFE_RECORDS)) {
          const lrStore = db.createObjectStore(STORE_LIFE_RECORDS, { keyPath: 'id' });
          lrStore.createIndex('date', 'date', { unique: false });
          lrStore.createIndex('module', 'module', { unique: false });
      }
      createStore(STORE_MED_PLANS, { keyPath: 'id' });
      createStore(STORE_LIFE_SETTINGS, { keyPath: 'id' });
      createStore(STORE_WORKOUT_ROUTINES, { keyPath: 'id' });
      createStore(STORE_STORY_THEATERS, { keyPath: 'id' });
      createStore(STORE_STORY_THEATER_PRESETS, { keyPath: 'id' });
      createStore(STORE_STORY_THEATER_MASKS, { keyPath: 'id' });
      // v79: 自定义 App。数据表按复合主键存，按 App 取一段用 [appId] ~ [appId, []] 的键范围，不需要另建索引。
      createStore(STORE_CUSTOM_APPS, { keyPath: 'id' });
      createStore(STORE_CUSTOM_APP_DATA, { keyPath: ['appId', 'key'] });
      // v80: 写入记录。同样只看「有没有」：表在、索引缺的库也补上。
      if (!db.objectStoreNames.contains(STORE_CUSTOM_APP_WRITES)) {
          db.createObjectStore(STORE_CUSTOM_APP_WRITES, { keyPath: 'id' }).createIndex('appId', 'appId', { unique: false });
      } else {
          const writesStore = upgradeTransaction.objectStore(STORE_CUSTOM_APP_WRITES);
          if (!writesStore.indexNames.contains('appId')) writesStore.createIndex('appId', 'appId', { unique: false });
      }

      createStore(STORE_HOTNEWS, { keyPath: 'id' });

      // ─── Memory Palace (记忆宫殿) stores ───
      if (!db.objectStoreNames.contains('memory_nodes')) {
          const mnStore = db.createObjectStore('memory_nodes', { keyPath: 'id' });
          mnStore.createIndex('charId', 'charId', { unique: false });
          mnStore.createIndex('room', 'room', { unique: false });
          mnStore.createIndex('embedded', 'embedded', { unique: false });
          mnStore.createIndex('boxId', 'boxId', { unique: false }); // deprecated，保留索引兼容旧数据
          mnStore.createIndex('eventBoxId', 'eventBoxId', { unique: false });
      } else {
          // Migration: 为已有 memory_nodes 表补建 eventBoxId 索引（v47 新增）
          const mnStore = (event.target as IDBOpenDBRequest).transaction?.objectStore('memory_nodes');
          if (mnStore && !mnStore.indexNames.contains('eventBoxId')) {
              try { mnStore.createIndex('eventBoxId', 'eventBoxId', { unique: false }); }
              catch (e) { console.log('memory_nodes eventBoxId index migration skipped'); }
          }
      }

      if (!db.objectStoreNames.contains('memory_vectors')) {
          const mvStore = db.createObjectStore('memory_vectors', { keyPath: 'memoryId' });
          mvStore.createIndex('charId', 'charId', { unique: false });
      } else {
          // Migration: add charId index to existing memory_vectors store
          const mvStore = (event.target as IDBOpenDBRequest).transaction?.objectStore('memory_vectors');
          if (mvStore && !mvStore.indexNames.contains('charId')) {
              try { mvStore.createIndex('charId', 'charId', { unique: false }); } catch (e) { console.log('memory_vectors charId index migration skipped'); }
          }
      }

      if (!db.objectStoreNames.contains('memory_links')) {
          const mlStore = db.createObjectStore('memory_links', { keyPath: 'id' });
          mlStore.createIndex('sourceId', 'sourceId', { unique: false });
          mlStore.createIndex('targetId', 'targetId', { unique: false });
      }

      if (!db.objectStoreNames.contains('memory_batches')) {
          const mbStore = db.createObjectStore('memory_batches', { keyPath: 'id' });
          mbStore.createIndex('charId', 'charId', { unique: false });
      }

      if (!db.objectStoreNames.contains('topic_boxes')) {
          const tbStore = db.createObjectStore('topic_boxes', { keyPath: 'id' });
          tbStore.createIndex('charId', 'charId', { unique: false });
          tbStore.createIndex('status', 'status', { unique: false });
      }

      if (!db.objectStoreNames.contains('anticipations')) {
          const antStore = db.createObjectStore('anticipations', { keyPath: 'id' });
          antStore.createIndex('charId', 'charId', { unique: false });
          antStore.createIndex('status', 'status', { unique: false });
      }

      // ─── EventBox（事件盒，v47 新增） ───────────────
      if (!db.objectStoreNames.contains('event_boxes')) {
          const ebStore = db.createObjectStore('event_boxes', { keyPath: 'id' });
          ebStore.createIndex('charId', 'charId', { unique: false });
      }

      // ─── 房间门牌（v65 新增，情景→语义固化层） ───────
      if (!db.objectStoreNames.contains('room_plates')) {
          const rpStore = db.createObjectStore('room_plates', { keyPath: 'id' });
          rpStore.createIndex('charId', 'charId', { unique: false });
      }

      // ─── 消化日志（v66 新增，认知消化可回看记录） ─────
      if (!db.objectStoreNames.contains('digest_reports')) {
          const drStore = db.createObjectStore('digest_reports', { keyPath: 'id' });
          drStore.createIndex('charId', 'charId', { unique: false });
      }

      // ─── v48 一次性强制清空记忆宫殿（EventBox 体系，旧 boxId 数据不兼容） ───
      //     oldVersion === 0 = 全新安装，没东西可清
      //     oldVersion >= 48 = 已经清过，跳过
      //     0 < oldVersion < 48 = 现有用户升级 → 清一次
      const oldVersion = event.oldVersion || 0;
      if (oldVersion > 0 && oldVersion < 48) {
          const upgradeTx = (event.target as IDBOpenDBRequest).transaction;
          const MP_STORES_TO_CLEAR = [
              'memory_nodes', 'memory_vectors', 'memory_links',
              'memory_batches', 'topic_boxes', 'anticipations', 'event_boxes',
          ];
          let cleared = 0;
          for (const name of MP_STORES_TO_CLEAR) {
              if (db.objectStoreNames.contains(name) && upgradeTx) {
                  try {
                      upgradeTx.objectStore(name).clear();
                      cleared++;
                  } catch (e) {
                      console.warn(`[DB v48 wipe] skip ${name}:`, e);
                  }
              }
          }
          // 同步清理 localStorage 里的高水位标记
          let hwmCleared = 0;
          try {
              const toRemove: string[] = [];
              const spaceId = DB_NAME === 'AetherOS_Data' ? DEFAULT_SPACE_ID : DB_NAME.slice('AetherOS_Data__'.length);
              const storage = rawSpaceStorage ? createSpaceStorage(rawSpaceStorage, spaceId) : localStorage;
              for (const key of storageKeys(storage)) {
                  if (key && key.startsWith('mp_lastMsgId_')) toRemove.push(key);
              }
              for (const key of toRemove) { storage.removeItem(key); hwmCleared++; }
          } catch { /* ignore */ }
          console.log(`🗑️ [DB v48] 一次性清空完成：${cleared} 个 store，${hwmCleared} 个高水位（oldVersion=${oldVersion}）`);
      }

      // v75：桌面组件的取数索引。在已有表上补建，老库升级时浏览器顺着已有记录建好；
      // 取不出合法键的记录（没有 pinnedUntil、旧课程没有 widgetDigest）只是不进索引，不会让升级失败。
      const ensureIndex = (storeName: string, indexName: string, keyPath: string | string[]) => {
          const store = upgradeTransaction.objectStore(storeName);
          if (!store.indexNames.contains(indexName)) store.createIndex(indexName, keyPath, { unique: false });
      };
      ensureIndex(STORE_TASKS, appointmentIndex, 'appointment.charId');
      ensureIndex(STORE_ANNIVERSARIES, 'charId', 'charId');
      ensureIndex(STORE_ANNIVERSARIES, appointmentIndex, 'appointment.charId');
      ensureIndex(STORE_COURSES, WIDGET_DIGEST_INDEX, 'widgetDigest');
      ensureIndex(STORE_GAMES, WIDGET_DIGEST_INDEX, 'widgetDigest');
      ensureIndex(STORE_GUIDEBOOK, 'charId_lastPlayedAt', ['charId', 'lastPlayedAt']);
      ensureIndex('memory_nodes', 'charId_pinnedUntil', ['charId', 'pinnedUntil']);

      // v81：调用记录改成一次调用一行。旧的整份记录（'log'）和按天汇总直接丢掉，不搬：搬要在升级事务里读整份记录，
      // 读挂了升级中止，库就打不开。先删再建索引，建索引要把表里每行读一遍，不能让它去读那条好几 MB 的旧记录。
      const callLog = upgradeTransaction.objectStore(STORE_API_CALL_LOG);
      if (!callLog.indexNames.contains(API_CALL_DIGEST_INDEX)) {
          callLog.delete('usage-daily');
          callLog.delete('log').onsuccess = () => callLog.createIndex(API_CALL_DIGEST_INDEX, 'usageDigest', { unique: false });
      }

      // ─── Pixel Home（像素家园）stores ───────────────
      if (!db.objectStoreNames.contains('pixel_home_assets')) {
          const phaStore = db.createObjectStore('pixel_home_assets', { keyPath: 'id' });
          phaStore.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('pixel_home_layouts')) {
          const phlStore = db.createObjectStore('pixel_home_layouts', { keyPath: ['charId', 'roomId'] });
          phlStore.createIndex('charId', 'charId', { unique: false });
      }
    };
  });

  dbPromise = promise;
  // Notify the app guard even when a background caller catches the rejection.
  void promise.then(() => { if (watchLoss) noteDatabaseOpened(DB_NAME); }, reportDatabaseFailure);
  return promise;
};

 return { open, close: async () => { if (dbPromise) { try { (await dbPromise).close(); } finally { dbPromise = null; } } } };
}
const spaceOpeners = new Map<string, ReturnType<typeof makeSpaceOpener>>();
export function openSpaceDB(id: string): Promise<IDBDatabase> {
 let opener = spaceOpeners.get(id);
 if (!opener) { opener = makeSpaceOpener(spaceDatabaseName('AetherOS_Data', id), id === SESSION_SPACE_ID); spaceOpeners.set(id, opener); }
 return opener.open();
}
export const openDB = () => { assertUserSpaceAvailable(SESSION_SPACE_ID); return openSpaceDB(SESSION_SPACE_ID); };

/**
 * 家园关系条读时迁移：早期格式是无序对 {aId,bId}（双方共用一个数值），
 * 现为有向 {fromId,toId}（你对ta ≠ ta对你）。旧边拆成两条对称有向边，数值/关系名照抄，
 * 之后各自的演绎会让两边自然分化。
 */
const normalizeWorldRelationships = (world: WorldProfile): WorldProfile => {
    const rels = world.relationships || [];
    if (!rels.some((r: any) => r.aId !== undefined)) return world;
    const out: WorldProfile['relationships'] = [];
    const has = (fromId: string, toId: string) => out.some(r => r.fromId === fromId && r.toId === toId);
    for (const r of rels as any[]) {
        if (r.aId !== undefined && r.bId !== undefined) {
            if (!has(r.aId, r.bId)) out.push({ fromId: r.aId, toId: r.bId, label: r.label, value: r.value ?? 50 });
            if (!has(r.bId, r.aId)) out.push({ fromId: r.bId, toId: r.aId, label: r.label, value: r.value ?? 50 });
        } else if (r.fromId !== undefined && r.toId !== undefined && !has(r.fromId, r.toId)) {
            out.push(r);
        }
    }
    return { ...world, relationships: out };
};

const seededSafetySpaces = new Set<string>();
function queueIdleSafetySeed(db: IDBDatabase, spaceId: string, characters: readonly CharacterProfile[]) {
    if (!characters.length || seededSafetySpaces.has(spaceId)) return;
    seededSafetySpaces.add(spaceId);
    // 空闲回调可能晚于删除或覆盖导入，重新读取当前行；旧连接关闭后不重开已删除的库。
    const run = () => {
        void (async () => {
            try {
                const current = await new Promise<CharacterProfile[]>((resolve, reject) => {
                    const req = db.transaction(STORE_CHARACTERS, 'readonly').objectStore(STORE_CHARACTERS).getAll();
                    req.onsuccess = () => resolve(req.result || []);
                    req.onerror = () => reject(req.error);
                });
                await seedMissingCharacterSafetySnapshots(spaceId, current);
            } catch { /* 故障或已关闭的库不补基线 */ }
        })();
    };
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(run, { timeout: 5000 });
    } else {
        setTimeout(run, 1500);
    }
}

function writeHealedCharacterRow(db: IDBDatabase, character: CharacterProfile): Promise<void> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_CHARACTERS, 'readwrite');
        tx.objectStore(STORE_CHARACTERS).put(character);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('角色档案自愈写回失败'));
    });
}

function readSingleCharacterIsolated(db: IDBDatabase, key: IDBValidKey): Promise<{ ok: true; value: CharacterProfile | undefined } | { ok: false; error: unknown }> {
    return new Promise(resolve => {
        try {
            const tx = db.transaction(STORE_CHARACTERS, 'readonly');
            const req = tx.objectStore(STORE_CHARACTERS).get(key);
            req.onsuccess = () => resolve({ ok: true, value: req.result });
            req.onerror = event => {
                event.preventDefault();
                resolve({ ok: false, error: req.error });
            };
            tx.onabort = () => resolve({ ok: false, error: tx.error || req.error });
        } catch (error) {
            resolve({ ok: false, error });
        }
    });
}

async function healAllCharactersOnReadFailure(db: IDBDatabase, spaceId: string, originalError: unknown): Promise<CharacterProfile[]> {
    const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
        const req = db.transaction(STORE_CHARACTERS, 'readonly').objectStore(STORE_CHARACTERS).getAllKeys();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error || originalError);
    });
    const characters: CharacterProfile[] = [];
    let healedCount = 0;
    for (const rawKey of keys) {
        const single = await readSingleCharacterIsolated(db, rawKey);
        if (single.ok) {
            if (single.value) characters.push(withoutRuntimeRecall(single.value));
            continue;
        }
        if (!isUnreadableRecordError(single.error)) throw single.error || originalError;
        const recovered = await recoverCharacterFromSafetySnapshot(spaceId, String(rawKey));
        if (!recovered) {
            trackEvent('自动恢复损坏角色档案', { 结果: '无快照' });
            throw single.error || originalError;
        }
        const cleaned = withoutRuntimeRecall(recovered);
        await writeHealedCharacterRow(db, cleaned);
        characters.push(cleaned);
        healedCount++;
    }
    if (healedCount > 0) trackEvent('自动恢复损坏角色档案', { 结果: '成功' });
    return characters;
}

// 只有用药和饮水记录会影响提醒，别的条目不必惊动那条链路。
const isReminderRecord = (record: LifeRecord): boolean => record.module === 'med' || record.module === 'water';

export const DB = {
  deleteDB: async (spaceId = SESSION_SPACE_ID): Promise<void> => {
      // 删库前先关掉单例连接, 否则这条还开着的连接会 block 掉 deleteDatabase。
      await spaceOpeners.get(spaceId)?.close();
      spaceOpeners.delete(spaceId);
      seededSafetySpaces.delete(spaceId);
      await clearEmojiOriginals(spaceId);
      await deleteSpaceSafetySnapshots(spaceId);
      return new Promise((resolve, reject) => {
          const name = spaceDatabaseName('AetherOS_Data', spaceId);
          const req = indexedDB.deleteDatabase(name);
          // 应用自己删的库，之后从零重建不算数据丢失。
          req.onsuccess = () => { forgetDatabase(name); resolve(); };
          req.onerror = () => reject(req.error);
          req.onblocked = () => reject(new Error(IS_PACKAGED_APP ? '本机数据库正被占用，请重新打开 App 后重试重置' : '请关闭其他 SullyOS 标签页后重试重置'));
      });
  },

  getCharacter: async (id: string): Promise<CharacterProfile | undefined> => {
    const db = await openDB();
    try {
      return await new Promise<CharacterProfile | undefined>((resolve, reject) => {
        const request = db.transaction(STORE_CHARACTERS, 'readonly').objectStore(STORE_CHARACTERS).get(id);
        request.onsuccess = () => resolve(withoutRuntimeRecall(request.result));
        request.onerror = () => reject(request.error);
      });
    } catch (error) {
      if (!isUnreadableRecordError(error)) throw error;
      const recovered = await recoverCharacterFromSafetySnapshot(SESSION_SPACE_ID, id);
      if (!recovered) {
        trackEvent('自动恢复损坏角色档案', { 结果: '无快照' });
        throw error;
      }
      const cleaned = withoutRuntimeRecall(recovered);
      await writeHealedCharacterRow(db, cleaned);
      trackEvent('自动恢复损坏角色档案', { 结果: '成功' });
      return cleaned;
    }
  },

  getAllCharacters: async (): Promise<CharacterProfile[]> => {
    const db = await openDB();
    try {
      const characters = await new Promise<CharacterProfile[]>((resolve, reject) => {
        const transaction = db.transaction(STORE_CHARACTERS, 'readonly');
        const store = transaction.objectStore(STORE_CHARACTERS);
        const request = store.getAll();
        request.onsuccess = () => resolve((request.result || []).map(withoutRuntimeRecall));
        request.onerror = () => reject(request.error);
      });
      queueIdleSafetySeed(db, SESSION_SPACE_ID, characters);
      return characters;
    } catch (error) {
      if (!isUnreadableRecordError(error)) throw error;
      const healed = await healAllCharactersOnReadFailure(db, SESSION_SPACE_ID, error);
      queueIdleSafetySeed(db, SESSION_SPACE_ID, healed);
      return healed;
    }
  },

  saveCharacter: async (character: CharacterProfile): Promise<void> => {
    const db = await openDB();
    const cleaned = withoutRuntimeRecall(character);
    await persistCharacterWithHomeMessages(db, cleaned, clearStaleMemoryMirror);
    scheduleCharacterSafetySnapshot(SESSION_SPACE_ID, cleaned);
  },

  /** A remote generation can finish after the user has switched outfits. Read and patch the owning model in one transaction. */
  saveLive2DAction: async (charId: string, assetId: string, action: CompanionCustomAction): Promise<void> => {
    const db = await openDB();
    let updated: CharacterProfile | undefined;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CHARACTERS, 'readwrite');
      const store = tx.objectStore(STORE_CHARACTERS);
      const request = store.get(charId);
      request.onsuccess = () => {
        const character: CharacterProfile | undefined = request.result;
        if (!character) return;
        const patch = saveCompanionCustomAction(character, assetId, action);
        if (!patch.videoAvatar && !patch.videoAvatarWardrobe) return;
        updated = { ...character, ...patch };
        store.put(updated);
      };
      tx.oncomplete = () => updated ? resolve() : reject(new Error('角色或模型已移除，无法保存此动作'));
      tx.onerror = () => reject(tx.error || new Error('动作保存失败'));
      tx.onabort = () => reject(tx.error || new Error('动作保存中断'));
    });
    if (updated) scheduleCharacterSafetySnapshot(SESSION_SPACE_ID, withoutRuntimeRecall(updated));
  },

  /** An asynchronous evaluation updates only emotion fields, never its stale home/history snapshot. */
  saveCharacterEmotion: async (charId: string, activeBuffs: CharacterProfile['activeBuffs'], buffInjection: string): Promise<void> => {
    const db = await openDB();
    let updated: CharacterProfile | undefined;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CHARACTERS, 'readwrite');
      const store = tx.objectStore(STORE_CHARACTERS), get = store.get(charId);
      get.onsuccess = () => {
        if (get.result) {
          updated = { ...get.result, activeBuffs, buffInjection };
          store.put(updated);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('情绪保存失败'));
    });
    if (updated) scheduleCharacterSafetySnapshot(SESSION_SPACE_ID, withoutRuntimeRecall(updated));
  },

  /**
   * Rewrites only activeMsg2Config.tasks, reading and writing in one transaction, so a push
   * landing mid-edit cannot overwrite memories or settings the user saved in between.
   * `next` runs inside the transaction and must be synchronous; returning null skips the write.
   * Like saveCharacterEmotion it skips the home-record bridge, which is fine since tasks are outside home3D.
   * Resolves true when a row was written.
   */
  patchCharacterActiveMsgTasks: async (
    charId: string,
    next: (existing: NonNullable<NonNullable<CharacterProfile['activeMsg2Config']>['tasks']>) => NonNullable<CharacterProfile['activeMsg2Config']>['tasks'] | null,
  ): Promise<boolean> => {
    const db = await openDB();
    let updated: CharacterProfile | undefined;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CHARACTERS, 'readwrite');
      const store = tx.objectStore(STORE_CHARACTERS), get = store.get(charId);
      get.onsuccess = () => {
        const current: CharacterProfile | undefined = get.result;
        if (!current) return;
        const tasks = next(current.activeMsg2Config?.tasks ?? []);
        if (!tasks) return;
        updated = withoutRuntimeRecall({
          ...current,
          activeMsg2Config: { ...(current.activeMsg2Config ?? { enabled: false }), tasks },
        });
        store.put(updated);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('任务清单保存失败'));
    });
    if (updated) scheduleCharacterSafetySnapshot(SESSION_SPACE_ID, updated);
    return !!updated;
  },

  /**
   * 后台长任务改角色的几个字段：在一个事务里重读库里最新那份交给 apply，只写它改出来的结果。
   * 任务开始时读的那份整份写回会盖掉期间落库的记忆、情绪和设置。apply 回 null = 不用写。
   */
  patchCharacter: async (charId: string, apply: (fresh: CharacterProfile) => CharacterProfile | null): Promise<CharacterProfile | null> => {
    const db = await openDB();
    let updated: CharacterProfile | null = null;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CHARACTERS, 'readwrite');
      const store = tx.objectStore(STORE_CHARACTERS), get = store.get(charId);
      get.onsuccess = () => {
        if (!get.result) return;
        updated = apply(get.result);
        if (updated) store.put(updated);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('角色保存失败'));
    });
    if (updated) scheduleCharacterSafetySnapshot(SESSION_SPACE_ID, withoutRuntimeRecall(updated));
    return updated;
  },

  ensureStoryTheaterTimestamps: async () => ensureStoryTimelineRepair(await openDB()),

  ensureHomeContextMessages: async (charId: string): Promise<void> => {
    const db = await openDB();
    const migrated = await new Promise<boolean>((resolve, reject) => {
      const request = db.transaction(STORE_CHARACTERS, 'readonly').objectStore(STORE_CHARACTERS).get(charId);
      request.onsuccess = () => resolve(!request.result || request.result.homeContextBridgeVersion === 3);
      request.onerror = () => reject(request.error);
    });
    if (!migrated) await persistCharacterWithHomeMessages(db, charId, clearStaleMemoryMirror);
  },

  deleteCharacter: async (id: string): Promise<void> => {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE_CHARACTERS, 'readwrite');
      transaction.objectStore(STORE_CHARACTERS).delete(id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('角色删除失败'));
    });
    await deleteCharacterSafetySnapshots(SESSION_SPACE_ID, id);
  },

  // ---- 角色分组（神经链接"文件夹"，与群聊 groups 无关）----

  getCharacterGroups: async (): Promise<CharacterGroup[]> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      if (!db.objectStoreNames.contains(STORE_CHAR_GROUPS)) {
        resolve([]);
        return;
      }
      const transaction = db.transaction(STORE_CHAR_GROUPS, 'readonly');
      const request = transaction.objectStore(STORE_CHAR_GROUPS).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
  },

  saveCharacterGroup: async (group: CharacterGroup): Promise<void> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_CHAR_GROUPS, 'readwrite');
      transaction.objectStore(STORE_CHAR_GROUPS).put(group);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('saveCharacterGroup aborted'));
    });
  },

  // 只删分组定义。组内角色的 groupId 回落由 OSContext.deleteCharacterGroup 负责
  // （角色 state 在 context 里，这里改了 DB 不改 state 会出现"删组后角色还挂在幽灵组里"）。
  deleteCharacterGroup: async (id: string): Promise<void> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_CHAR_GROUPS, 'readwrite');
      transaction.objectStore(STORE_CHAR_GROUPS).delete(id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  },

  /**
   * 获取角色的私聊消息。
   * @param includeProcessed 是否包含已被记忆宫殿处理的消息（默认 false，即自动过滤）。
   *                         记忆归档、批量总结等需要完整历史的场景应传 true。
   */
  getMessagesByCharId: async (charId: string, includeProcessed: boolean = false, sealHomeActions: boolean = false): Promise<Message[]> => {
    const db = await openDB();
    await ensureStoryTimelineRepair(db);
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_MESSAGES, sealHomeActions ? 'readwrite' : 'readonly');
      const store = transaction.objectStore(STORE_MESSAGES);
      const index = store.index('charId');
      const request = index.getAll(IDBKeyRange.only(charId));
      let snapshot: Message[] = [];
      request.onsuccess = () => {
          let results = (request.result || []).filter((m: Message) => !m.groupId);
          // A one-shot archive includes the tail. Freeze its home action segments
          // in the same transaction as the snapshot, before any LLM/network wait.
          if (sealHomeActions) for (const message of results) {
              if (message.metadata?.source === 'home' && message.metadata?.homeContextKind === 'actions' && !message.metadata.homeContextSealed) {
                  message.metadata = { ...message.metadata, homeContextSealed: true };
                  store.put(message);
              }
          }
          // 记忆宫殿：过滤已处理的消息（高水位标记之前的），用向量记忆替代
          if (!includeProcessed) {
              try {
                  const hwm = parseInt(localStorage.getItem(`mp_lastMsgId_${charId}`) || '0', 10);
                  if (hwm > 0) {
                      results = results.filter((m: Message) => m.id > hwm);
                  }
              } catch {}
          }
          snapshot = results;
      };
      request.onerror = () => reject(request.error);
      transaction.oncomplete = () => resolve(snapshot);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('聊天历史快照未能完成'));
    });
  },

  /** 补收去重覆盖完整私聊历史（含已归档部分），只收集本次需要核对的消息 ID。 */
  findPersistedActiveMessageIds: async (charId: string, messageIds: string[]): Promise<Set<string>> => {
    const remaining = new Set(messageIds.filter(Boolean));
    const found = new Set<string>();
    if (remaining.size === 0) return found;
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction([STORE_MESSAGES, STORE_ASSETS], 'readonly');
      for (const id of remaining) {
        const receipt = transaction.objectStore(STORE_ASSETS).getKey(calibratedDeliveryKey(charId, id));
        receipt.onsuccess = () => { if (receipt.result !== undefined) { remaining.delete(id); found.add(id); } };
      }
      const request = transaction.objectStore(STORE_MESSAGES).index('charId')
        .openCursor(IDBKeyRange.only(charId), 'prev');
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        const message = cursor.value as Message;
        const id = message.metadata?.activeMsg2?.messageId;
        if (!message.groupId && remaining.delete(id)) found.add(id);
        if (remaining.size > 0) cursor.continue();
      };
      request.onerror = () => reject(request.error);
      transaction.oncomplete = () => resolve(found);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('补收历史核对未能完成'));
    });
  },

  /**
   * 某个角色的聊天条数。走 charId 索引的 count()，**一条消息都不会被读出来**，
   * IndexedDB 只回一个数字。使用统计的规模档位用它，别拿 getMessagesByCharId
   * 去 length ——那会把整段聊天记录读进内存。
   */
  countMessagesByCharId: async (charId: string): Promise<number> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_MESSAGES, 'readonly');
      const request = transaction.objectStore(STORE_MESSAGES).index('charId').count(IDBKeyRange.only(charId));
      request.onsuccess = () => resolve(request.result || 0);
      request.onerror = () => reject(request.error);
    });
  },

  /**
   * 消息表某个索引下有多少条，同样只走 count()，不读行。
   * 不给 key 数的是索引里的全部：没有该字段的消息不进索引，所以 groupId 索引的总数就是群消息数。
   */
  countMessagesByIndex: async (indexName: string, key?: IDBValidKey): Promise<number> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_MESSAGES, 'readonly');
      const index = transaction.objectStore(STORE_MESSAGES).index(indexName);
      const request = key === undefined ? index.count() : index.count(IDBKeyRange.only(key));
      request.onsuccess = () => resolve(request.result || 0);
      request.onerror = () => reject(request.error);
    });
  },

  /**
   * 消息表按主键每 size 个编号一段，给出每段现有行数和最大编号，只走主键、不读行。
   * 使用统计（utils/usageStats.ts）拿它判断哪一段变过。游标落进一段后直接跳到下一段开头，
   * 编号中间的大片空洞不会逐段空转。表不存在时按空处理。
   */
  getMessageSegmentFingerprints: async (size: number): Promise<{ segment: number; count: number; maxId: number }[]> => {
    const db = await openDB();
    if (!db.objectStoreNames.contains(STORE_MESSAGES)) return [];
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_MESSAGES, 'readonly');
      const store = transaction.objectStore(STORE_MESSAGES);
      const segments: { segment: number; count: number; maxId: number }[] = [];
      const cursorRequest = store.openKeyCursor();
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        // 数字键排在字符串键前面，遇到非数字键就到头了
        if (!cursor || typeof cursor.key !== 'number') return;
        const segment = Math.floor(cursor.key / size);
        const range = IDBKeyRange.bound(segment * size, (segment + 1) * size, false, true);
        const entry = { segment, count: 0, maxId: cursor.key };
        segments.push(entry);
        const countRequest = store.count(range);
        countRequest.onsuccess = () => { entry.count = countRequest.result || 0; };
        const lastRequest = store.openKeyCursor(range, 'prev');
        lastRequest.onsuccess = () => { if (lastRequest.result) entry.maxId = lastRequest.result.key as number; };
        cursor.continue((segment + 1) * size);
      };
      transaction.oncomplete = () => resolve(segments);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('getMessageSegmentFingerprints aborted'));
    });
  },

  /**
   * 按主键读一页消息：编号大于 afterId、小于 beforeId，最多 limit 条，升序。
   * 不看记忆水位线，表里有的都读出来。表不存在时返回空页。
   */
  getMessagesInIdRange: async (afterId: number, beforeId: number, limit: number): Promise<Message[]> => {
    const db = await openDB();
    if (!db.objectStoreNames.contains(STORE_MESSAGES)) return [];
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_MESSAGES, 'readonly');
      const request = transaction.objectStore(STORE_MESSAGES).getAll(IDBKeyRange.bound(afterId, beforeId, true, true), limit);
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
  },

  // Performance: Load only the most recent N messages for a character
  getRecentMessagesByCharId: async (charId: string, limit: number, includeProcessed: boolean = false, beforeId?: number): Promise<Message[]> => {
    const db = await openDB();
    await ensureStoryTimelineRepair(db);
    const hwm = includeProcessed ? 0 : (() => {
        try { return parseInt(localStorage.getItem(`mp_lastMsgId_${charId}`) || '0', 10) || 0; } catch { return 0; }
    })();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_MESSAGES, 'readonly');
      const store = transaction.objectStore(STORE_MESSAGES);
      const index = store.index('charId');
      const collected: Message[] = [];
      const cursorReq = index.openCursor(IDBKeyRange.only(charId), 'prev');
      cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (cursor && beforeId !== undefined && Number(cursor.primaryKey) >= beforeId) {
              if (Number(cursor.primaryKey) > beforeId) cursor.continuePrimaryKey(charId, beforeId);
              else cursor.continue();
              return;
          }
          // Duplicate charId index keys are ordered by primary message ID. Once the reverse
          // cursor reaches the archive boundary, every remaining row is archived too. Do not
          // scan years of history just because the unarchived tail contains fewer than limit.
          if (cursor && collected.length < limit && (includeProcessed || Number(cursor.primaryKey) > hwm)) {
              const m = cursor.value as Message;
              if (!m.groupId && (includeProcessed || m.id > hwm)) collected.push(m);
              cursor.continue();
          } else {
              resolve(collected.reverse());
          }
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
  },

  // DateApp 等按来源展示的轻量历史读取：走 [charId, metadata.source] 复合索引倒序扫，
  // 只反序列化目标 source 的消息，不会把该角色其余聊天（含图片/base64消息）逐条读进内存。
  getRecentMessagesByCharIdAndSource: async (charId: string, source: string, limit: number, beforeId?: number): Promise<Message[]> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_MESSAGES, 'readonly');
      const store = transaction.objectStore(STORE_MESSAGES);
      const index = store.index('charId_source');
      const indexKey = [charId, source];
      const collected: Message[] = [];
      const cursorReq = index.openCursor(IDBKeyRange.only(indexKey), 'prev');
      cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (cursor && collected.length < limit) {
              // Index duplicates are ordered by message primary key. Seek straight to
              // the page boundary instead of deserializing every newer message again.
              if (beforeId !== undefined && Number(cursor.primaryKey) >= beforeId) {
                  if (Number(cursor.primaryKey) > beforeId) cursor.continuePrimaryKey(indexKey, beforeId);
                  else cursor.continue();
                  return;
              }
              const m = cursor.value as Message;
              if (!m.groupId) collected.push(m);
              cursor.continue();
          } else {
              resolve(collected.reverse());
          }
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
  },

  // 彼方动态专用：捞某角色全部 vr_card，不受"最近 N 条窗口"、记忆宫殿高水位
  // （mp_lastMsgId）、归档隐藏起点（char.hideBeforeMessageId）影响。
  // 这些机制只管「LLM 上下文能否看到」；彼方动态是用户自己的浏览界面，
  // 只要消息还在 IndexedDB 里就应当永远可见——哪怕它早被新聊天挤出聊天取数窗口、
  // 或被归档标记为「对 AI 隐藏」。（清空聊天会真删消息，删掉就没了——那是预期行为。）
  //
  // 性能：走 [charId, type] 复合索引直取 vr_card，成本只跟该角色 vr_card 条数相关，
  // 跟总消息量无关——上万条聊天的用户也不会把整段历史读进内存。
  getVRCardsByCharId: async (charId: string, limit?: number, accept: (message: Message) => boolean = () => true): Promise<Message[]> => {
    const db = await openDB();
    const indexed = db.transaction(STORE_MESSAGES, 'readonly').objectStore(STORE_MESSAGES).indexNames.contains('charId_type');
    return readLocalCursor<Message>(db, STORE_MESSAGES, {
      index: indexed ? 'charId_type' : 'charId',
      query: IDBKeyRange.only(indexed ? [charId, 'vr_card'] : charId),
      direction: limit === undefined && indexed ? 'next' : 'prev',
      limit: limit ?? (indexed ? undefined : 80),
      accept: m => !m.groupId && m.type === 'vr_card' && m.metadata?.vrCard && accept(m),
    });
  },

  getCompanionMessages: async (charId: string, sessionId?: string): Promise<Message[]> => {
    const db = await openDB();
    const indexed = db.transaction(STORE_MESSAGES).objectStore(STORE_MESSAGES).indexNames.contains('charId_deliveryId');
    return readLocalCursor<Message>(db, STORE_MESSAGES, {
      index: indexed ? 'charId_deliveryId' : 'charId',
      query: indexed ? IDBKeyRange.bound([charId, sessionId ? 'companion:' + sessionId + ':' : 'companion:'],
        [charId, sessionId ? 'companion:' + sessionId + ';' : 'companion;'], false, true) : IDBKeyRange.only(charId),
      accept: m => !m.groupId && m.metadata?.source === 'companion' && typeof m.metadata.companionSessionId === 'string'
        && (!sessionId || m.metadata.companionSessionId === sessionId),
      map: m => sessionId ? m : { ...m, content: m.content.slice(0, 64) },
    });
  },

  /** Legacy market deduplication only needs IDs, never retain every card body. */
  getVRMarketEventIds: async (charId: string): Promise<string[]> => {
    const db = await openDB();
    const indexed = db.transaction(STORE_MESSAGES, 'readonly').objectStore(STORE_MESSAGES).indexNames.contains('charId_type');
    return readLocalCursor<string>(db, STORE_MESSAGES, {
      index: indexed ? 'charId_type' : 'charId',
      query: IDBKeyRange.only(indexed ? [charId, 'vr_card'] : charId),
      accept: m => !m.groupId && m.type === 'vr_card' && m.metadata?.vrCard && typeof m.metadata.marketEventId === 'string',
      map: m => m.metadata.marketEventId,
    });
  },

  // UI 的可见性判断只需要 ID；游标逐条丢弃正文，避免把图片和全量聊天留在内存。
  getPrivateMessageRefs: async (charId: string, limit: number, afterId = 0): Promise<Pick<Message, 'id' | 'groupId'>[]> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_MESSAGES, 'readonly');
      const refs: Pick<Message, 'id' | 'groupId'>[] = [];
      const req = tx.objectStore(STORE_MESSAGES).index('charId').openCursor(IDBKeyRange.only(charId), 'prev');
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor || Number(cursor.primaryKey) <= afterId || refs.length >= limit) {
          resolve(refs.reverse());
          return;
        }
        const message = cursor.value as Message;
        if (!message.groupId) refs.push({ id: message.id });
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
      tx.onabort = () => reject(tx.error || new Error('消息读取中断'));
    });
  },

  // UI 读取不受记忆水位影响。先按展示范围筛选，再凑满 N 条，避免见面/通话占满窗口。
  // totalCount 仍是廉价的索引计数上限；游标已取尽时，调用方用实际展示条数替代它。
  getRecentMessagesWithCount: async (charId: string, limit: number, accept?: (message: Message) => boolean): Promise<{ messages: Message[], totalCount: number }> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_MESSAGES, 'readonly');
      const store = transaction.objectStore(STORE_MESSAGES);
      const index = store.index('charId');
      const countReq = index.count(IDBKeyRange.only(charId));
      countReq.onsuccess = () => {
          const totalCount = countReq.result;
          // Use reverse cursor to only collect the last N messages
          const collected: Message[] = [];
          const cursorReq = index.openCursor(IDBKeyRange.only(charId), 'prev');
          cursorReq.onsuccess = () => {
              const cursor = cursorReq.result;
              if (cursor && collected.length < limit) {
                  const m = cursor.value as Message;
                  if (!m.groupId && (!accept || accept(m))) collected.push(m);
                  cursor.continue();
              } else {
                  resolve({ messages: collected.reverse(), totalCount });
              }
          };
          cursorReq.onerror = () => reject(cursorReq.error);
      };
      countReq.onerror = () => reject(countReq.error);
    });
  },

  // Get all messages for a character from a given message ID onward (for hideBeforeMessageId)
  getMessagesFromId: async (charId: string, fromId: number): Promise<{ messages: Message[], totalCount: number }> => {
    const db = await openDB();
    await ensureStoryTimelineRepair(db);
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_MESSAGES, 'readonly');
      const store = transaction.objectStore(STORE_MESSAGES);
      const index = store.index('charId');
      const collected: Message[] = [];
      const cursorReq = index.openCursor(IDBKeyRange.only(charId), 'prev');
      cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (cursor && Number(cursor.primaryKey) >= fromId) {
              const m = cursor.value as Message;
              if (!m.groupId && m.id >= fromId) {
                  collected.push(m);
              }
              cursor.continue();
          } else {
              resolve({ messages: collected.reverse(), totalCount: collected.length });
          }
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
  },

  savePhoneGeneration: async (charId: string, generation: PhoneGeneration, appName: string): Promise<void> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['characters', STORE_MESSAGES, STORE_ASSETS], 'readwrite');
      const characters = tx.objectStore('characters'), messages = tx.objectStore(STORE_MESSAGES);
      const read = characters.get(charId);
      let failure: unknown, committed: PhoneGeneration, firstId = Infinity;
      read.onsuccess = () => {
        try {
          const character = read.result as CharacterProfile | undefined;
          if (!character) throw new Error('角色已不存在，本次生成未保存');
          const existingIds = new Set(character.phoneState?.records?.map(record => record.id));
          committed = { ...generation, records: generation.records.filter(record => !existingIds.has(record.id)).map(record => ({ ...record })) };
          const persist = () => characters.put({ ...character, phoneState: mergePhoneGeneration(character.phoneState, committed) });
          if (character.phoneState?.sendToChat === false || !committed.records.length) { persist(); return; }
          let remaining = committed.records.length;
          for (const record of committed.records) {
            const card = buildPhoneEvidenceChatCard(record, appName);
            const add = messages.add({ charId, role: 'assistant', type: 'phone_card', content: card.content, metadata: card.metadata, timestamp: record.timestamp });
            add.onsuccess = () => {
              try {
                record.systemMessageId = add.result as number;
                firstId = Math.min(firstId, record.systemMessageId);
                clearStaleMemoryMirror(tx, charId, record.systemMessageId);
                if (--remaining === 0) persist();
              } catch (error) { failure = error; tx.abort(); }
            };
          }
        } catch (error) { failure = error; tx.abort(); }
      };
      tx.oncomplete = () => {
        try {
          const key = `mp_lastMsgId_${charId}`;
          if (Number(localStorage.getItem(key)) >= firstId) localStorage.removeItem(key);
        } catch { /* Durable data is already committed. */ }
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PHONE_GENERATION_COMMITTED, { detail: { charId, generation: committed } }));
        resolve();
      };
      tx.onerror = () => reject(failure || tx.error);
      tx.onabort = () => reject(failure || tx.error || new Error('手机记录未保存，请重试'));
    });
  },

  /**
   * 在一个事务里依次修改几个角色的手机内容，要么都写上，要么都不写。change 拿到库里最新的手机状态，返回 null 表示要改的对象已不在：
   * 第一步返回 null 时整次放弃、返回 false；后面的步骤返回 null 只跳过自己。角色已删除按返回 null 处理。
   */
  updatePhoneStates: async (steps: PhoneStateStep[]): Promise<boolean> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('characters', 'readwrite');
      const store = tx.objectStore('characters');
      let failure: unknown, applied = false;
      const next = (index: number) => {
        if (index >= steps.length) return;
        const read = store.get(steps[index].charId);
        read.onsuccess = () => {
          try {
            const character = read.result as CharacterProfile | undefined;
            const phoneState = character && steps[index].change(character.phoneState);
            if (phoneState) store.put({ ...character, phoneState });
            else if (index === 0) return;
            applied = true;
            next(index + 1);
          } catch (error) { failure = error; tx.abort(); }
        };
      };
      next(0);
      tx.oncomplete = () => resolve(applied);
      tx.onerror = tx.onabort = () => reject(failure || tx.error || new Error('手机内容未保存。请重试。'));
    });
  },

  /** 记录仍在但私聊卡片已删时可补发；查重、卡片、关联编号在一个事务中提交。 */
  syncPhoneEvidenceToChat: async (charId: string, recordId: string, appName: string): Promise<{ messageId: number; inserted: boolean }> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['characters', STORE_MESSAGES, STORE_ASSETS], 'readwrite');
      const characters = tx.objectStore('characters'), messages = tx.objectStore(STORE_MESSAGES);
      let result: { messageId: number; inserted: boolean }, failure: unknown;
      const fail = (error: unknown) => { failure = error; tx.abort(); };
      const read = characters.get(charId);
      read.onsuccess = () => {
        const character = read.result as CharacterProfile | undefined;
        const record = character?.phoneState?.records?.find(item => item.id === recordId);
        if (!character || !record) { fail(new Error('角色或该手机记录已不存在，无法同步')); return; }
        const deliveryId = phoneEvidenceDeliveryId(record.id);
        const isLinkedCard = (message?: Message) => message && message.charId === charId && !message.groupId
          && message.type === 'phone_card' && (!message.metadata?.deliveryId || message.metadata.deliveryId === deliveryId);
        const link = (messageId: number, inserted: boolean) => {
          try {
            result = { messageId, inserted };
            if (record.systemMessageId !== messageId) characters.put(applyPhoneEvidenceChatLink(character, { charId, recordId, messageId }));
            if (inserted) clearStaleMemoryMirror(tx, charId, messageId);
          } catch (error) { fail(error); }
        };
        const findOrCreate = () => {
          const indexed = messages.indexNames.contains('charId_deliveryId');
          const cursor = messages.index(indexed ? 'charId_deliveryId' : 'charId').openCursor(IDBKeyRange.only(indexed ? [charId, deliveryId] : charId));
          cursor.onsuccess = () => {
            const row = cursor.result;
            if (row) {
              if (row.value.metadata?.deliveryId === deliveryId && isLinkedCard(row.value)) { link(row.value.id, false); return; }
              row.continue(); return;
            }
            try {
              const card = buildPhoneEvidenceChatCard(record, appName);
              const add = messages.add({ charId, role: 'assistant', type: 'phone_card', ...card,
                // 补的是原记录，不把发生时间改成补发时刻。
                timestamp: Number.isFinite(record.timestamp) && record.timestamp > 0 ? record.timestamp : Date.now() });
              add.onsuccess = () => link(add.result as number, true);
            } catch (error) { fail(error); }
          };
        };
        if (record.systemMessageId) {
          const previous = messages.get(record.systemMessageId);
          previous.onsuccess = () => {
            if (isLinkedCard(previous.result)) link(previous.result.id, false);
            else findOrCreate();
          };
        } else findOrCreate();
      };
      tx.oncomplete = () => {
        if (result.inserted) {
          try {
            const key = `mp_lastMsgId_${charId}`;
            if (Number(localStorage.getItem(key)) >= result.messageId) localStorage.removeItem(key);
          } catch { /* Durable data is already committed. */ }
        }
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PHONE_EVIDENCE_SYNCED, { detail: { charId, recordId, messageId: result.messageId } }));
        resolve(result);
      };
      tx.onerror = () => reject(failure || tx.error);
      tx.onabort = () => reject(failure || tx.error || new Error('同步失败，请重试'));
    });
  },

  saveMessage: async (msg: Omit<Message, 'id' | 'timestamp'> & { timestamp?: number }, voice?: StoredMessageVoice): Promise<number> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE_MESSAGES, STORE_ASSETS], 'readwrite');
        const store = transaction.objectStore(STORE_MESSAGES);
        const timestamp = typeof msg.timestamp === 'number' ? msg.timestamp : Date.now();
        const { timestamp: _ignored, ...payload } = msg;
        const request = store.add({ ...payload, timestamp });
        request.onsuccess = () => {
            const id = request.result as number;
            clearStaleMemoryMirror(transaction, msg.charId, id);
            if (voice) putMessageVoice(transaction.objectStore(STORE_ASSETS), id, voice);
        };
        // request 成功后事务仍可能回滚。主动消息通知和定时任务销账都必须等提交。
        transaction.oncomplete = () => {
            const newId = request.result as number;
            if (msg.metadata?.source === 'story_theater_memory' && msg.metadata.theaterTimestampVersion !== 1) invalidateStoryTimelineRepair(db);
            // 水位线自愈：新消息的自增 id 必然大于既有一切消息 id，也就必然大于水位线
            // （水位线本身是某条旧消息的 id）。出现 newId ≤ 水位线，说明水位与消息
            // ID 序列不一致（例如清库/恢复后的残留）。镜像已在同事务内清理，提交后
            // 再清本地值，避免新消息从 AI 上下文消失（请求只剩 system → 上游 400）。
            try {
                const staleKeys = [`mp_lastMsgId_${msg.charId}`];
                if (msg.groupId) staleKeys.push(`mp_lastMsgId_group_${msg.groupId}`);
                for (const key of staleKeys) {
                    const hwm = parseInt(localStorage.getItem(key) || '0', 10) || 0;
                    if (hwm >= newId) localStorage.removeItem(key);
                }
            } catch { /* localStorage 不可用时静默跳过 */ }
            resolve(newId);
        };
        request.onerror = () => reject(request.error);
        transaction.onerror = () => reject(transaction.error || new Error('消息未能保存'));
        transaction.onabort = () => reject(transaction.error || new Error('消息未能保存'));
    });
  },

  /** One persisted message per logical delivery, including retries after a tab closes. */
  saveMessageOnce: async (deliveryId: string, msg: Omit<Message, 'id' | 'timestamp'> & { timestamp?: number }): Promise<number> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_MESSAGES, STORE_ASSETS], 'readwrite');
      const store = tx.objectStore(STORE_MESSAGES);
      let savedId = 0;
      let inserted = false;
      const indexed = store.indexNames.contains('charId_deliveryId');
      const cursorRequest = store.index(indexed ? 'charId_deliveryId' : 'charId').openCursor(
        IDBKeyRange.only(indexed ? [msg.charId, deliveryId] : msg.charId), 'prev',
      );
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (cursor) {
          if (cursor.value.metadata?.deliveryId === deliveryId) { savedId = cursor.value.id; return; }
          cursor.continue(); return;
        }
        const request = store.add({ ...msg, timestamp: msg.timestamp ?? Date.now(), metadata: { ...msg.metadata, deliveryId } });
        request.onsuccess = () => {
          savedId = request.result as number;
          inserted = true;
          clearStaleMemoryMirror(tx, msg.charId, savedId);
        };
      };
      tx.oncomplete = () => {
        if (inserted) {
          try {
            for (const key of [`mp_lastMsgId_${msg.charId}`, ...(msg.groupId ? [`mp_lastMsgId_group_${msg.groupId}`] : [])]) {
              if (parseInt(localStorage.getItem(key) || '0', 10) >= savedId) localStorage.removeItem(key);
            }
          } catch { /* message was committed even if browser preferences are unavailable */ }
        }
        resolve(savedId);
      };
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('消息未能保存'));
    });
  },

  updateMessage: async (id: number, content: string): Promise<void> => {
    const db = await openDB();
    const transaction = db.transaction([STORE_MESSAGES, STORE_ASSETS], 'readwrite');
    const store = transaction.objectStore(STORE_MESSAGES);
    
    // 同 saveAsset：等事务落盘再 resolve。put 发完就 resolve 的话，配额不足
    // （iOS Safari 常见）时改写静默丢失，界面上还是新内容、库里却是旧的。
    return new Promise((resolve, reject) => {
        const req = store.get(id);
        req.onsuccess = () => {
            const data = req.result as Message;
            if (data) {
                if (data.content !== content) deleteMessageVoice(transaction.objectStore(STORE_ASSETS), id);
                data.content = content;
                store.put(data);
            } else {
                reject(new Error('Message not found'));
            }
        };
        req.onerror = () => reject(req.error);
        transaction.oncomplete = () => resolve();
        // 不挂 onerror：事务里的子请求报错时 transaction.error 还是 null，等 onabort 拿到真正的原因再 reject。
        transaction.onabort = () => reject(transaction.error || new Error('updateMessage transaction aborted'));
    });
  },

  getMessageById: async (id: number): Promise<Message | null> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_MESSAGES, 'readonly');
      const request = transaction.objectStore(STORE_MESSAGES).get(id);
      request.onsuccess = () => resolve((request.result as Message | undefined) || null);
      request.onerror = () => reject(request.error);
    });
  },

  findImageMessageByUrl: async (charId: string, url: string): Promise<Message | null> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_MESSAGES, 'readonly');
      const request = transaction.objectStore(STORE_MESSAGES).index('charId').openCursor(IDBKeyRange.only(charId));
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          resolve(null);
          return;
        }
        const message = cursor.value as Message;
        if (!message.groupId && message.type === 'image' && message.content === url) {
          resolve(message);
          return;
        }
        cursor.continue();
      };
      request.onerror = () => reject(request.error);
    });
  },

  updateMessageMetadata: async (id: number, updater: (prev: any) => any): Promise<void> => {
    const db = await openDB();
    const transaction = db.transaction(STORE_MESSAGES, 'readwrite');
    const store = transaction.objectStore(STORE_MESSAGES);

    return new Promise((resolve, reject) => {
        const req = store.get(id);
        req.onsuccess = () => {
            const data = req.result as Message | undefined;
            if (data) {
                (data as any).metadata = updater((data as any).metadata);
                store.put(data);
            } else {
                reject(new Error('Message not found'));
            }
        };
        req.onerror = () => reject(req.error);
        transactionDone(transaction, 'updateMessageMetadata').then(resolve, reject);
    });
  },

  deleteMessage: async (id: number): Promise<void> => {
    await DB.deleteMessages([id]);
  },

  deleteMessages: async (ids: number[]): Promise<void> => {
      if (!ids.length) return;
      const { preserveContentFavoritesBeforeMessageDeletion } = await import('./contentFavorites');
      await preserveContentFavoritesBeforeMessageDeletion({ ids });
      const db = await openDB();
      const storeNames = [STORE_MESSAGES, STORE_ASSETS];
      const hasAnnStore = db.objectStoreNames.contains(STORE_VR_ANNOTATIONS);
      const hasCharStore = db.objectStoreNames.contains(STORE_CHARACTERS);
      if (hasAnnStore) storeNames.push(STORE_VR_ANNOTATIONS);
      if (hasCharStore) storeNames.push(STORE_CHARACTERS);
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(storeNames, 'readwrite');
          const store = transaction.objectStore(STORE_MESSAGES);
          const assetStore = transaction.objectStore(STORE_ASSETS);
          const annStore = hasAnnStore ? transaction.objectStore(STORE_VR_ANNOTATIONS) : null;
          const charStore = hasCharStore ? transaction.objectStore(STORE_CHARACTERS) : null;
          const uniqueIds = Array.from(new Set(ids));
          const deletedMessages: Message[] = [];
          let effects: ReturnType<typeof applyLibraryCardDeletionsInTx> | null = null;
          let remaining = uniqueIds.length;

          for (const id of uniqueIds) {
              const req = store.get(id);
              req.onsuccess = () => {
                  const msg = req.result as Message | undefined;
                  if (msg) {
                      deletedMessages.push(msg);
                      deleteLinkedSecretNotes(store, msg);
                  }
                  deleteMessageVoice(assetStore, id);
                  store.delete(id);
                  if (--remaining === 0 && deletedMessages.length > 0) {
                      effects = applyLibraryCardDeletionsInTx(annStore, charStore, deletedMessages, { rewindBookmarks: true });
                  }
              };
          }

          transaction.oncomplete = () => {
              if (effects) {
                  for (const char of effects.changedCharacters) {
                      scheduleCharacterSafetySnapshot(SESSION_SPACE_ID, withoutRuntimeRecall(char));
                  }
                  announceLibraryDeletionEffects(effects);
              }
              announceSecretNotesChanged();
              resolve();
          };
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error || new Error('deleteMessages aborted'));
      });
  },

  clearMessages: async (charId: string): Promise<void> => {
    const { preserveContentFavoritesBeforeMessageDeletion } = await import('./contentFavorites');
    await preserveContentFavoritesBeforeMessageDeletion({ charId });
    const db = await openDB();
    const hasAnnStore = db.objectStoreNames.contains(STORE_VR_ANNOTATIONS);
    const storeNames = hasAnnStore
        ? [STORE_MESSAGES, STORE_ASSETS, STORE_VR_ANNOTATIONS]
        : [STORE_MESSAGES, STORE_ASSETS];
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(storeNames, 'readwrite');
      const store = transaction.objectStore(STORE_MESSAGES);
      const assetStore = transaction.objectStore(STORE_ASSETS);
      const annStore = hasAnnStore ? transaction.objectStore(STORE_VR_ANNOTATIONS) : null;
      const index = store.index('charId');
      const request = index.openCursor(IDBKeyRange.only(charId));
      const deletedMessages: Message[] = [];
      let effects: ReturnType<typeof applyLibraryCardDeletionsInTx> | null = null;

      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) {
            const m = cursor.value as Message;
            if (!m.groupId) {
                deletedMessages.push(m);
                deleteMessageVoice(assetStore, m.id);
                store.delete(cursor.primaryKey);
            }
            cursor.continue();
        } else if (deletedMessages.length > 0) {
            effects = applyLibraryCardDeletionsInTx(annStore, null, deletedMessages, { rewindBookmarks: false });
        }
      };
      request.onerror = () => reject(request.error);
      transaction.oncomplete = () => {
          if (effects) announceLibraryDeletionEffects(effects);
          announceSecretNotesChanged(charId);
          resolve();
      };
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('clearMessages aborted'));
    });
  },

  getGroups: async (): Promise<GroupProfile[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_GROUPS)) return [];
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_GROUPS, 'readonly');
          const store = transaction.objectStore(STORE_GROUPS);
          const request = store.getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  saveGroup: async (group: GroupProfile): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_GROUPS, 'readwrite');
      transaction.objectStore(STORE_GROUPS).put(group);
      return transactionDone(transaction, 'saveGroup');
  },

  /** 在同一事务里读最新的群资料再合并；群已解散时不写，返回 undefined。 */
  updateGroup: async (id: string, updates: Partial<GroupProfile> | ((latest: GroupProfile) => Partial<GroupProfile>)): Promise<GroupProfile | undefined> =>
      (await updateStoredRow<GroupProfile>(STORE_GROUPS, id, latest => ({ ...latest, ...(typeof updates === 'function' ? updates(latest) : updates), id }), 'updateGroup')) ?? undefined,

  deleteGroup: async (id: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_GROUPS, 'readwrite');
      transaction.objectStore(STORE_GROUPS).delete(id);
      return transactionDone(transaction, 'deleteGroup');
  },

  getGroupMessages: async (groupId: string): Promise<Message[]> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_MESSAGES, 'readonly');
          const store = transaction.objectStore(STORE_MESSAGES);
          const index = store.index('groupId');
          const request = index.getAll(IDBKeyRange.only(groupId));
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  getRecentGroupMessagesWithCount: async (groupId: string, limit: number): Promise<{ messages: Message[], totalCount: number }> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_MESSAGES, 'readonly');
          const store = transaction.objectStore(STORE_MESSAGES);
          const index = store.index('groupId');
          const countReq = index.count(IDBKeyRange.only(groupId));
          countReq.onsuccess = () => {
              const totalCount = countReq.result;
              const collected: Message[] = [];
              const cursorReq = index.openCursor(IDBKeyRange.only(groupId), 'prev');
              cursorReq.onsuccess = () => {
                  const cursor = cursorReq.result;
                  if (cursor && collected.length < limit) {
                      collected.push(cursor.value as Message);
                      cursor.continue();
                  } else {
                      resolve({ messages: collected.reverse(), totalCount });
                  }
              };
              cursorReq.onerror = () => reject(cursorReq.error);
          };
          countReq.onerror = () => reject(countReq.error);
      });
  },

  getSocialPosts: async (): Promise<SocialPost[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_SOCIAL_POSTS)) return [];
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_SOCIAL_POSTS, 'readonly');
          const store = transaction.objectStore(STORE_SOCIAL_POSTS);
          const request = store.getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  saveSocialPost: async (post: SocialPost): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_SOCIAL_POSTS, 'readwrite');
      transaction.objectStore(STORE_SOCIAL_POSTS).put(post);
      return transactionDone(transaction, 'saveSocialPost');
  },

  /** 按库里最新的那份改一条帖子；帖子已被删除返回 undefined，不写回。 */
  updateSocialPost: async (id: string, update: (post: SocialPost) => SocialPost): Promise<SocialPost | undefined> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_SOCIAL_POSTS, 'readwrite');
      const store = transaction.objectStore(STORE_SOCIAL_POSTS);
      let next: SocialPost | undefined;
      const request = store.get(id);
      request.onsuccess = () => {
          if (!request.result) return;
          next = update(request.result as SocialPost);
          store.put(next);
      };
      await transactionDone(transaction, 'updateSocialPost');
      return next;
  },

  deleteSocialPost: async (id: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_SOCIAL_POSTS, 'readwrite');
      transaction.objectStore(STORE_SOCIAL_POSTS).delete(id);
      return transactionDone(transaction, 'deleteSocialPost');
  },

  /** 一个事务删一批帖子（Spark 帖子保留清理用），评论在帖子行里，跟着一起删。 */
  deleteSocialPosts: async (ids: string[]): Promise<void> => {
      if (ids.length === 0) return;
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_SOCIAL_POSTS, 'readwrite');
          const store = transaction.objectStore(STORE_SOCIAL_POSTS);
          for (const id of ids) store.delete(id);
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error || new Error('deleteSocialPosts aborted'));
      });
  },

  clearSocialPosts: async (): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_SOCIAL_POSTS, 'readwrite');
      transaction.objectStore(STORE_SOCIAL_POSTS).clear();
      return transactionDone(transaction, 'clearSocialPosts');
  },

  getEmojis: async (): Promise<Emoji[]> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_EMOJIS, 'readonly');
      const store = transaction.objectStore(STORE_EMOJIS);
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
  },

  saveEmoji: async (name: string, url: string, categoryId?: string): Promise<void> => {
    const db = await openDB();
    // 同 saveAsset：等事务真正落盘并把失败抛出去。发完 put 就返回的话，配额不足
    // （iOS Safari 常见）时写入静默丢失，「一键优化」还会照报「已转 N 张」。
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_EMOJIS, 'readwrite');
      transaction.objectStore(STORE_EMOJIS).put({ name, url, categoryId });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('saveEmoji transaction aborted'));
    });
  },

  deleteEmoji: async (name: string): Promise<void> => {
    const db = await openDB();
    const transaction = db.transaction(STORE_EMOJIS, 'readwrite');
    transaction.objectStore(STORE_EMOJIS).delete(name);
    return transactionDone(transaction, 'deleteEmoji');
  },

  // A scan may be older than a re-import or a move in another tab.
  deleteScannedEmojis: async (items: Emoji[]): Promise<number> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_EMOJIS, 'readwrite');
          const store = tx.objectStore(STORE_EMOJIS);
          let removed = 0;
          for (const item of items) {
              const request = store.get(item.name);
              request.onsuccess = () => {
                  const current: Emoji | undefined = request.result;
                  if (current && current.url === item.url && current.categoryId === item.categoryId) {
                      store.delete(item.name);
                      removed++;
                  }
              };
          }
          tx.oncomplete = () => resolve(removed);
          tx.onabort = () => reject(tx.error || new Error('清除失败，请重试'));
      });
  },

  // 表情包重命名: name 是主键, 改名 = 删旧键 + 写新键 (保留 url / categoryId)。
  // 新名为空、与旧名相同、或已被占用都会抛错, 让调用方提示用户。
  renameEmoji: async (oldName: string, newName: string, expectedUrl?: string): Promise<void> => {
    const trimmed = newName.trim();
    if (!trimmed) throw new Error('表情包名称不能为空');
    if (trimmed === oldName) return;
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_EMOJIS, 'readwrite');
      const store = tx.objectStore(STORE_EMOJIS);
      const getReq = store.get(oldName);
      getReq.onsuccess = () => {
        const record = getReq.result as Emoji | undefined;
        if (!record || (expectedUrl !== undefined && record.url !== expectedUrl)) { reject(new Error('原表情已变更，请重新选择')); return; }
        const dupReq = store.get(trimmed);
        dupReq.onsuccess = () => {
          if (dupReq.result) { reject(new Error('已存在同名表情包')); return; }
          store.delete(oldName);
          store.put({ ...record, name: trimmed });
        };
        dupReq.onerror = () => reject(dupReq.error);
      };
      getReq.onerror = () => reject(getReq.error);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  },

  getEmojiCategories: async (): Promise<EmojiCategory[]> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          if (!db.objectStoreNames.contains(STORE_EMOJI_CATEGORIES)) {
              resolve([]);
              return;
          }
          const transaction = db.transaction([STORE_EMOJI_CATEGORIES, STORE_CHARACTERS], 'readonly');
          const store = transaction.objectStore(STORE_EMOJI_CATEGORIES);
          const request = store.getAll();
          request.onsuccess = () => {
              // Show the current default even for already-received packs. Keep
              // this read-only, so a concurrent manual rename cannot be lost.
              request.result.forEach((group: EmojiCategory, i) => {
                  const id = legacyStickerGroupOwner(group);
                  if (!id) return;
                  const owner = transaction.objectStore(STORE_CHARACTERS).get(id);
                  owner.onsuccess = () => {
                      if (owner.result) request.result[i] = stickerGroupFor(owner.result, group);
                  };
              });
          };
          transaction.oncomplete = () => resolve(request.result);
          transaction.onabort = () => reject(transaction.error);
      });
  },

  saveEmojiCategory: async (category: EmojiCategory): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_EMOJI_CATEGORIES, 'readwrite');
      transaction.objectStore(STORE_EMOJI_CATEGORIES).put(category);
      await new Promise<void>((resolve, reject) => {
          transaction.oncomplete = () => resolve();
          transaction.onabort = () => reject(transaction.error);
      });
  },

  deleteEmojiCategory: async (id: string): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction([STORE_EMOJI_CATEGORIES, STORE_EMOJIS], 'readwrite');
      tx.objectStore(STORE_EMOJI_CATEGORIES).delete(id);
      const emojiStore = tx.objectStore(STORE_EMOJIS);
      const request = emojiStore.getAll();
      request.onsuccess = () => {
          const allEmojis = request.result as Emoji[];
          allEmojis.forEach(e => {
              if (e.categoryId === id) {
                  emojiStore.delete(e.name);
              }
          });
      };
      return new Promise((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
      });
  },

  // 「幽灵表情包」清理：删角色不会级联清理表情分类，导致只对已删角色可见的
  // 专属分类在单聊面板里被过滤掉（看不到也删不掉），却仍会出现在群聊表情面板
  // 和 AI 提示词里。按「现存角色 id 白名单」做三件事：
  //   1. 分类绑定里指向已删角色的 id → 剔除（部分失效只修绑定，不动表情）
  //   2. 剔除后一个角色都不剩的非系统分类 → 整个删除，连同分类下所有表情
  //   3. categoryId 指向已不存在分类的表情 → 删除（无主表情）
  // dryRun=true 只扫描统计、不落库，供 UI 做「先扫描再确认」。
  cleanupEmojiResidue: async (
      validCharacterIds: string[],
      options: { dryRun?: boolean } = {}
  ): Promise<{
      removedCategories: { id: string; name: string }[];
      fixedCategories: { id: string; name: string }[];
      removedEmojiCount: number;
  }> => {
      const validIds = new Set(validCharacterIds);
      const [categories, emojis] = await Promise.all([DB.getEmojiCategories(), DB.getEmojis()]);

      const removedCategories: { id: string; name: string }[] = [];
      const fixedCategories: EmojiCategory[] = [];
      for (const cat of categories) {
          if (!cat.allowedCharacterIds || cat.allowedCharacterIds.length === 0) continue; // 全员可见，不动
          const alive = cat.allowedCharacterIds.filter(cid => validIds.has(cid));
          if (alive.length === cat.allowedCharacterIds.length) continue; // 绑定全部有效
          if (alive.length === 0 && !cat.isSystem) {
              removedCategories.push({ id: cat.id, name: cat.name });
          } else {
              // 系统分类绑定全失效时也走这里：清空绑定回落「全员可见」，绝不删系统分类
              fixedCategories.push({ ...cat, allowedCharacterIds: alive });
          }
      }

      const removedCatIds = new Set(removedCategories.map(c => c.id));
      const remainingCatIds = new Set(categories.map(c => c.id).filter(id => !removedCatIds.has(id)));
      const emojisToDelete = emojis.filter(e => e.categoryId && !remainingCatIds.has(e.categoryId));

      if (!options.dryRun && (removedCategories.length || fixedCategories.length || emojisToDelete.length)) {
          const db = await openDB();
          const tx = db.transaction([STORE_EMOJI_CATEGORIES, STORE_EMOJIS], 'readwrite');
          const catStore = tx.objectStore(STORE_EMOJI_CATEGORIES);
          const emojiStore = tx.objectStore(STORE_EMOJIS);
          removedCategories.forEach(c => catStore.delete(c.id));
          fixedCategories.forEach(c => catStore.put(c));
          emojisToDelete.forEach(e => emojiStore.delete(e.name));
          await new Promise<void>((resolve, reject) => {
              tx.oncomplete = () => resolve();
              tx.onerror = () => reject(tx.error);
              tx.onabort = () => reject(tx.error);
          });
      }

      return {
          removedCategories,
          fixedCategories: fixedCategories.map(c => ({ id: c.id, name: c.name })),
          removedEmojiCount: emojisToDelete.length,
      };
  },

  initializeEmojiData: async (): Promise<void> => {
      const cats = await DB.getEmojiCategories();
      // 巧妙利用 UI 强制保留 default 分类的特性：
      // 只要初始化过一次，cats.length 至少为 1（必然包含 default）。
      // 只有全量清空的首次安装，cats.length 才为 0。这样无需 localStorage 即可避免内置分类无限复活。
      if (cats.length === 0) {
          await DB.saveEmojiCategory({ id: 'default', name: '默认', isSystem: true });
          // 去掉 isSystem 标记，允许用户在 UI 里直接删除此分类
          await DB.saveEmojiCategory({ id: SULLY_CATEGORY_ID, name: 'Sully 专属', isSystem: false, allowedCharacterIds: [BUILTIN_SULLY_ID] });
          const db = await openDB();
          const tx = db.transaction(STORE_EMOJIS, 'readwrite');
          const store = tx.objectStore(STORE_EMOJIS);
          SULLY_PRESET_EMOJIS.forEach(emoji => store.put({...emoji,builtIn:true}));
          await new Promise(resolve => { tx.oncomplete = resolve; });
          return;
      }
      // 老用户的「Sully 专属」建时没绑角色，所有角色都看得到。只补绑从没改过可见范围的那份：
      // 表情管理改过范围都会写下 personalOnly，凭它认出用户自己的选择，不覆盖。
      // Sully 已被删掉的不绑，免得分类凭空消失；以后删 Sully 时由 cleanupEmojiResidue 连分类一起清。
      const sullyCategory = cats.find(c => c.id === SULLY_CATEGORY_ID);
      if (!sullyCategory || sullyCategory.allowedCharacterIds !== undefined || sullyCategory.personalOnly !== undefined) return;
      const sully = await DB.getCharacter(BUILTIN_SULLY_ID).catch(() => undefined);
      if (sully) await DB.saveEmojiCategory({ ...sullyCategory, allowedCharacterIds: [BUILTIN_SULLY_ID] });
  },

  getThemes: async (): Promise<ChatTheme[]> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_THEMES, 'readonly');
      const store = transaction.objectStore(STORE_THEMES);
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
  },

  saveTheme: async (theme: ChatTheme): Promise<void> => {
    const db = await openDB();
    // 同 saveAsset：等事务落盘，配额不足时把错误抛给调用方，别让主题「保存成功」是假的。
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_THEMES, 'readwrite');
      transaction.objectStore(STORE_THEMES).put(theme);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('saveTheme transaction aborted'));
    });
  },

  deleteTheme: async (id: string): Promise<void> => {
    const db = await openDB();
    const transaction = db.transaction(STORE_THEMES, 'readwrite');
    transaction.objectStore(STORE_THEMES).delete(id);
    return transactionDone(transaction, 'deleteTheme');
  },

  getAllAssets: async (): Promise<{id: string, data: string}[]> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_ASSETS, 'readonly');
      const store = transaction.objectStore(STORE_ASSETS);
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
  },

  /**
   * 启动时装载桌面外观用到的那几类资源：壁纸、锁屏壁纸、自定义字体、图标、小组件、外观预设、桌面装饰。
   * assets 表里还存着语音、语音合成缓存、歌曲缓存等大块数据，开机用不到，所以按键名和键前缀取，不整表读。
   * 返回顺序与整表读取一致（按键排序）。启动逻辑要读新的键时，在下面两份清单里登记。
   */
  getStartupAssets: async (): Promise<{id: string, data: string}[]> => {
    const exactKeys = ['wallpaper', 'lock_wallpaper', 'launcherWidgetImage', 'custom_font_data'];
    const prefixes = ['icon_', 'widget_', 'appearance_preset_', 'deco_'];
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_ASSETS, 'readonly');
      const store = transaction.objectStore(STORE_ASSETS);
      const rows: {id: string, data: string}[] = [];
      for (const key of exactKeys) {
        const request = store.get(key);
        request.onsuccess = () => { if (request.result) rows.push(request.result); };
      }
      for (const prefix of prefixes) {
        // 上界取「前缀末位字符加一」，正好圈住所有以该前缀开头的键，一个不多一个不少。
        const upper = prefix.slice(0, -1) + String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1);
        const request = store.getAll(IDBKeyRange.bound(prefix, upper, false, true));
        request.onsuccess = () => { for (const row of request.result) rows.push(row); };
      }
      transaction.oncomplete = () => resolve(rows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('读取启动资源失败'));
    });
  },

  getAsset: async (id: string): Promise<string | null> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_ASSETS, 'readonly');
          const store = transaction.objectStore(STORE_ASSETS);
          const request = store.get(id);
          request.onsuccess = () => resolve(request.result?.data || null);
          request.onerror = () => reject(request.error);
      });
  },

  saveAsset: async (id: string, data: string): Promise<void> => {
    const db = await openDB();
    // 等事务真正落盘并把失败抛出去：旧实现发完 put 就返回，配额不足（iOS Safari 常见）
    // 时写入静默丢失，调用方还以为保存成功了。
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(STORE_ASSETS, 'readwrite');
        transaction.objectStore(STORE_ASSETS).put({ id, data });
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error || new Error('IndexedDB transaction aborted'));
    });
  },

  // Commit a preset together with its provenance so a failed save cannot advance its version.
  saveAssetBatch: async (entries: Array<{id:string;data:string}>): Promise<void> => {
    const db=await openDB();
    return new Promise((resolve,reject)=>{
      const transaction=db.transaction(STORE_ASSETS,'readwrite');
      const store=transaction.objectStore(STORE_ASSETS);
      for(const entry of entries)store.put(entry);
      transaction.oncomplete=()=>resolve();
      transaction.onerror=()=>reject(transaction.error);
      transaction.onabort=()=>reject(transaction.error||new Error('Asset batch aborted'));
    });
  },

  getAssetRaw: async (id: string): Promise<any | null> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_ASSETS, 'readonly');
          const store = transaction.objectStore(STORE_ASSETS);
          const request = store.get(id);
          request.onsuccess = () => resolve(request.result?.data ?? null);
          request.onerror = () => reject(request.error);
      });
  },

  getMessageVoice: async (id: number): Promise<StoredMessageVoice | null> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ASSETS);
      readMessageVoice(tx.objectStore(STORE_ASSETS), id, resolve);
      tx.onabort = () => reject(tx.error);
    });
  },

  // Other callers can synthesize the same request concurrently with a chat.
  // Keep the first durable take stable for every message that references it.
  cacheTtsIfMissing: async (id: string, data: { blob: Blob; createdAt: number }): Promise<void> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ASSETS, 'readwrite');
      const store = tx.objectStore(STORE_ASSETS);
      const read = store.get(id);
      read.onsuccess = () => {
        if (!(read.result?.data?.blob instanceof Blob)) store.put({ id, data });
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  },

  /** A late TTS response cannot attach old audio to an edited or replaced bubble. */
  saveMessageVoiceIfCurrent: async (message: Message, data: StoredMessageVoice, source?: TtsAudioSource): Promise<boolean> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_MESSAGES, STORE_ASSETS], 'readwrite');
      let matched = false;
      const read = tx.objectStore(STORE_MESSAGES).get(message.id);
      read.onsuccess = () => {
        const row = read.result as Message | undefined;
        if (row?.charId !== message.charId || row.type !== message.type || row.content !== message.content) return;
        matched = true;
        putMessageVoice(tx.objectStore(STORE_ASSETS), message.id, data, source);
      };
      tx.oncomplete = () => resolve(matched);
      tx.onabort = () => reject(tx.error || new Error('语音缓存保存失败'));
    });
  },

  saveAssetRaw: async (id: string, data: any): Promise<void> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_ASSETS, 'readwrite');
          transaction.objectStore(STORE_ASSETS).put({ id, data });
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error || new Error('saveAssetRaw transaction aborted'));
      });
  },

  deleteAsset: async (id: string): Promise<void> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_ASSETS, 'readwrite');
      const store = transaction.objectStore(STORE_ASSETS);
      const voice = /^voice_msg_(\d+)$/.exec(id);
      if (voice) deleteMessageVoice(store, Number(voice[1]));
      else store.delete(id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('deleteAsset aborted'));
    });
  },

  /** 只读键名、不读值，按前缀列出 assets 表里的键。字体库对账用：单个字体文件动辄十几 MB，不能为了数个数整条读出来。 */
  listAssetKeys: async (prefix: string): Promise<string[]> => {
    const db = await openDB();
    // 上界取「前缀末位字符加一」，正好圈住所有以该前缀开头的键。
    const upper = prefix.slice(0, -1) + String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1);
    return new Promise((resolve, reject) => {
      const request = db.transaction(STORE_ASSETS, 'readonly').objectStore(STORE_ASSETS)
        .getAllKeys(IDBKeyRange.bound(prefix, upper, false, true));
      request.onsuccess = () => resolve((request.result as IDBValidKey[]).filter((key): key is string => typeof key === 'string'));
      request.onerror = () => reject(request.error);
    });
  },

  /** 同一个事务里写入并删除若干 assets 行：删文件和改索引要么一起生效，要么都不生效。 */
  commitAssetChanges: async (puts: Array<{id: string; data: string}>, deletes: string[]): Promise<void> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_ASSETS, 'readwrite');
      const store = transaction.objectStore(STORE_ASSETS);
      for (const entry of puts) store.put(entry);
      for (const id of deletes) store.delete(id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('Asset changes aborted'));
    });
  },

  // ─── Blob 资源（图片二进制，见 utils/blobRef.ts）───────────────
  // IndexedDB 原生支持存 Blob（结构化克隆），比 base64 省 ~33% 空间、不占 JS 堆，
  // 读出后用 URL.createObjectURL 渲染即可。旧库（<v65）可能还没有此 store，读操作做空兜底。
  getBlobAsset: async (id: string): Promise<Blob | null> => (await import('./sharedBlobPool')).readSharedBlob(id),
  putBlobAsset: async (id: string, blob: Blob): Promise<void> => (await import('./sharedBlobPool')).storeSharedBlob(id, blob),

  deleteBlobAsset: async (id: string): Promise<void> => {
    await withSharedAssetLock('exclusive', async () => {
      // Pool records are implementation details, never public deletion handles.
      if (id.startsWith('pool_') || !canCoordinateAssetDeletion() && listUserSpaces().length > 1) return;
      const { isSharedAssetReferenced } = await import('./spaceAssets');
      if (await isSharedAssetReferenced(id)) return;
      await (await import('./sharedBlobPool')).removeSharedBlob(id);
    });
  },

  // 上面那个入口的批量版，给孤儿回收用（utils/blobGc.ts）：一批候选只把全部用户空间复查一遍。
  // 守卫与单张入口逐条相同（pool_ 不删；多用户且无法跨页面协调时不删；仍被引用的不删）。
  // 「复查 + 删除」必须待在同一把独占锁里：挡的是别的页面在两者之间写入引用。
  // 复查中途出错直接上抛，此时一张都还没删。返回真正删掉的 id。
  deleteUnreferencedBlobAssets: async (ids: readonly string[]): Promise<string[]> =>
    withSharedAssetLock('exclusive', async () => {
      const candidates = [...new Set(ids)].filter(id => !id.startsWith('pool_'));
      if (!candidates.length || !canCoordinateAssetDeletion() && listUserSpaces().length > 1) return [];
      const referenced = await (await import('./spaceAssets')).findReferencedSharedAssets(candidates);
      const doomed = candidates.filter(id => !referenced.has(id));
      if (!doomed.length) return [];
      const db = await openSpaceDB(DEFAULT_SPACE_ID);
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_BLOB_ASSETS, 'readwrite'), table = tx.objectStore(STORE_BLOB_ASSETS);
        // 与 sharedBlobPool.removeSharedBlob 同义，只是整批共用一趟游标：先删各自的行，
        // 行若是别名，它指向的共享文件只有在剩下的行里再没有别名指着时才删。
        const orphaned = new Set<string>();
        let left = doomed.length;
        for (const id of doomed) {
          const req = table.get(id);
          req.onsuccess = () => {
            if (req.result?.sharedBlobId) orphaned.add(req.result.sharedBlobId);
            table.delete(id);
            if (--left || !orphaned.size) return;
            const cursor = table.openCursor();
            cursor.onsuccess = () => {
              const row = cursor.result;
              if (row) { orphaned.delete(row.value?.sharedBlobId); row.continue(); }
              else for (const canonical of orphaned) table.delete(canonical);
            };
          };
        }
        tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error || new Error('deleteUnreferencedBlobAssets aborted'));
      });
      return doomed;
    }),

  // 只列 blobRef 命名空间的 id（img_ 存量 / b_ SDK 新生成）。blob_assets 是混用表，
  // GC 的世界观必须限制在自己的前缀内；今后往这张表加新 id 族时不得使用这两个前缀。
  listBlobAssetIds: async (): Promise<string[]> => {
      const db = await openSpaceDB(DEFAULT_SPACE_ID);
      if (!db.objectStoreNames.contains(STORE_BLOB_ASSETS)) return [];
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_BLOB_ASSETS, 'readonly');
          const store = transaction.objectStore(STORE_BLOB_ASSETS);
          const request = store.getAllKeys();
          request.onsuccess = () => {
              const keys = request.result || [];
              resolve(keys.filter((k): k is string =>
                  typeof k === 'string' && (k.startsWith('img_') || k.startsWith('b_'))
              ));
          };
          request.onerror = () => reject(request.error);
      });
  },

  // 按主键升序分页读一个 store 的行（afterKey 传 null 从头开始）。给 GC 的引用面
  // 枚举用（utils/blobGc.ts）：async generator 每次 yield 都会挂起、IDB 事务撑不过
  // 挂起，游标没法跨 yield 拿着用，只能每批开一个新的 readonly 事务。
  // 注意：枚举失败必须把错误抛出去——GC 的安全阀靠它整轮放弃，吞错静默返回空
  // 等于「这张表没有引用」，会把活图当孤儿删掉。
  getStoreRowsPage: async (
      storeName: string,
      afterKey: IDBValidKey | null,
      limit: number,
  ): Promise<{ rows: unknown[]; lastKey: IDBValidKey | null }> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(storeName)) return { rows: [], lastKey: null };
      return new Promise<{ rows: unknown[]; lastKey: IDBValidKey | null }>((resolve, reject) => {
          const transaction = db.transaction(storeName, 'readonly');
          const store = transaction.objectStore(storeName);
          const range = afterKey === null ? undefined : IDBKeyRange.lowerBound(afterKey, true);
          // 同一事务里 getAll + getAllKeys：行给引用扫描，键尾巴当下一页的起点。
          const rowsRequest = store.getAll(range, limit);
          const keysRequest = store.getAllKeys(range, limit);
          let rows: unknown[] | null = null;
          let keys: IDBValidKey[] | null = null;
          const maybeResolve = () => {
              if (rows !== null && keys !== null) {
                  resolve({ rows, lastKey: keys.at(-1) ?? null });
              }
          };
          rowsRequest.onsuccess = () => { rows = rowsRequest.result || []; maybeResolve(); };
          keysRequest.onsuccess = () => { keys = keysRequest.result || []; maybeResolve(); };
          rowsRequest.onerror = () => reject(rowsRequest.error);
          keysRequest.onerror = () => reject(keysRequest.error);
          transaction.onabort = () => reject(transaction.error || new Error('getStoreRowsPage aborted'));
      }).catch(async error => {
          if (!isLargeValueReadError(error)) throw error;
          // 引用扫描把短页当作表尾，重读必须覆盖原页。单条读失败也要中止，不能漏掉活图。
          const { rows, last, done } = await readStoreByKey(db, storeName, afterKey ?? undefined, limit);
          if (!done && rows.length < limit) throw error;
          return { rows, lastKey: last ?? null };
      });
  },

  // 数一张表有多少行，不读行里的内容。给「优化资源存储」算进度条总数用
  // （utils/storageOptimize.ts）：那几张表加起来能有几十 MB，只为算个总数就整表读进内存太亏，
  // count() 只回行数，代价跟表里存了多大的图基本无关。
  // 表不存在时返回 0，跟 getStoreRowsPage 的空页兜底一个口径：没有这张表 = 没有行。
  countStoreRows: async (storeName: string): Promise<number> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(storeName)) return 0;
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(storeName, 'readonly');
          const request = transaction.objectStore(storeName).count();
          request.onsuccess = () => resolve(request.result || 0);
          request.onerror = () => reject(request.error);
          transaction.onabort = () => reject(transaction.error || new Error('countStoreRows aborted'));
      });
  },

  /**
   * 通用整行写回（引用改写用，见 utils/blobDedupe.ts）。传进来的必须是从同一张表读出、
   * 原地改过的行——引用面那 7 张表都是 inline keyPath，put(row) 自带主键，不会另起新行。
   * 一页一个事务：中途失败时先前提交的页不回滚，但引用改写是幂等的（同一份 mapping
   * 再跑一遍结果相同），重跑即可补齐。
   */
  putStoreRows: async (storeName: string, rows: unknown[]): Promise<void> => {
      if (rows.length === 0) return;
      const db = await openDB();
      if (!db.objectStoreNames.contains(storeName)) return;
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(storeName, 'readwrite');
          const store = transaction.objectStore(storeName);
          for (const row of rows) store.put(row as any);
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error || new Error(`putStoreRows(${storeName}) aborted`));
      });
  },

  getJournalStickers: async (): Promise<{name: string, url: string}[]> => {
    const db = await openDB();
    if (!db.objectStoreNames.contains(STORE_JOURNAL_STICKERS)) return [];
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_JOURNAL_STICKERS, 'readonly');
      const store = transaction.objectStore(STORE_JOURNAL_STICKERS);
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
  },

  saveJournalSticker: async (name: string, url: string): Promise<void> => {
    const db = await openDB();
    const transaction = db.transaction(STORE_JOURNAL_STICKERS, 'readwrite');
    transaction.objectStore(STORE_JOURNAL_STICKERS).put({ name, url });
    return transactionDone(transaction, 'saveJournalSticker');
  },

  deleteJournalSticker: async (name: string): Promise<void> => {
    const db = await openDB();
    const transaction = db.transaction(STORE_JOURNAL_STICKERS, 'readwrite');
    transaction.objectStore(STORE_JOURNAL_STICKERS).delete(name);
    return transactionDone(transaction, 'deleteJournalSticker');
  },

  saveGalleryImage: async (img: GalleryImage): Promise<void> => {
      const db = await openDB();
      // 同 saveAsset：等事务落盘并把失败抛出去，配额不足时不再静默丢图。
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_GALLERY, 'readwrite');
          transaction.objectStore(STORE_GALLERY).put(img);
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error || new Error('saveGalleryImage transaction aborted'));
      });
  },

  getGalleryImages: async (charId?: string): Promise<GalleryImage[]> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_GALLERY, 'readonly');
          const store = transaction.objectStore(STORE_GALLERY);
          let request;
          if (charId) {
              const index = store.index('charId');
              request = index.getAll(IDBKeyRange.only(charId));
          } else {
              request = store.getAll();
          }
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  getGalleryImageById: async (id: string): Promise<GalleryImage | null> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_GALLERY, 'readonly');
          const request = transaction.objectStore(STORE_GALLERY).get(id);
          request.onsuccess = () => resolve((request.result as GalleryImage | undefined) || null);
          request.onerror = () => reject(request.error);
      });
  },

  findGalleryImageBySourceMessageId: async (charId: string, messageId: number): Promise<GalleryImage | null> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_GALLERY, 'readonly');
          const request = transaction.objectStore(STORE_GALLERY).index('charId').openCursor(IDBKeyRange.only(charId));
          request.onsuccess = () => {
              const cursor = request.result;
              if (!cursor) {
                  resolve(null);
                  return;
              }
              const image = cursor.value as GalleryImage;
              if (image.sourceMessageId === messageId) {
                  resolve(image);
                  return;
              }
              cursor.continue();
          };
          request.onerror = () => reject(request.error);
      });
  },

  findGalleryImageByUrl: async (charId: string, url: string): Promise<GalleryImage | null> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_GALLERY, 'readonly');
          const request = transaction.objectStore(STORE_GALLERY).index('charId').openCursor(IDBKeyRange.only(charId));
          request.onsuccess = () => {
              const cursor = request.result;
              if (!cursor) {
                  resolve(null);
                  return;
              }
              const image = cursor.value as GalleryImage;
              if (image.url === url) {
                  resolve(image);
                  return;
              }
              cursor.continue();
          };
          request.onerror = () => reject(request.error);
      });
  },

  updateGalleryImageReview: async (id: string, review: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_GALLERY, 'readwrite');
      const store = transaction.objectStore(STORE_GALLERY);
      return new Promise((resolve, reject) => {
          const req = store.get(id);
          req.onsuccess = () => {
              const data = req.result as GalleryImage;
              if (data) {
                  data.review = review;
                  data.reviewTimestamp = Date.now();
                  store.put(data);
              } else reject(new Error('Image not found'));
          };
          req.onerror = () => reject(req.error);
          transactionDone(transaction, 'updateGalleryImageReview').then(resolve, reject);
      });
  },

  deleteGalleryImage: async (id: string): Promise<void> => {
      const { preserveContentFavoritesBeforeGalleryDeletion } = await import('./contentFavorites');
      await preserveContentFavoritesBeforeGalleryDeletion({ ids: [id] });
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_GALLERY, 'readwrite');
          transaction.objectStore(STORE_GALLERY).delete(id);
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error || new Error('deleteGalleryImage aborted'));
      });
  },

  // --- XHS Stock Images ---
  getXhsStockImages: async (): Promise<XhsStockImage[]> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_XHS_STOCK, 'readonly');
          const request = transaction.objectStore(STORE_XHS_STOCK).getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  saveXhsStockImage: async (img: XhsStockImage): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_XHS_STOCK, 'readwrite');
      transaction.objectStore(STORE_XHS_STOCK).put(img);
      return transactionDone(transaction, 'saveXhsStockImage');
  },

  deleteXhsStockImage: async (id: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_XHS_STOCK, 'readwrite');
      transaction.objectStore(STORE_XHS_STOCK).delete(id);
      return transactionDone(transaction, 'deleteXhsStockImage');
  },

  updateXhsStockImageUsage: async (id: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_XHS_STOCK, 'readwrite');
      const store = transaction.objectStore(STORE_XHS_STOCK);
      return new Promise((resolve, reject) => {
          const req = store.get(id);
          req.onsuccess = () => {
              const data = req.result as XhsStockImage;
              if (data) {
                  data.usedCount = (data.usedCount || 0) + 1;
                  data.lastUsedAt = Date.now();
                  store.put(data);
              } else reject(new Error('Stock image not found'));
          };
          req.onerror = () => reject(req.error);
          transactionDone(transaction, 'updateXhsStockImageUsage').then(resolve, reject);
      });
  },

  // --- XHS Activities (Free Roam) ---
  saveXhsActivity: async (activity: XhsActivityRecord): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_XHS_ACTIVITIES, 'readwrite');
      transaction.objectStore(STORE_XHS_ACTIVITIES).put(activity);
      return transactionDone(transaction, 'saveXhsActivity');
  },

  getXhsActivities: async (characterId: string, limit?: number): Promise<XhsActivityRecord[]> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_XHS_ACTIVITIES, 'readonly');
          const store = transaction.objectStore(STORE_XHS_ACTIVITIES);
          const index = store.index('characterId');
          const request = index.getAll(IDBKeyRange.only(characterId));
          request.onsuccess = () => {
              let results = (request.result || []) as XhsActivityRecord[];
              results.sort((a, b) => b.timestamp - a.timestamp);
              if (limit) results = results.slice(0, limit);
              resolve(results);
          };
          request.onerror = () => reject(request.error);
      });
  },

  getAllXhsActivities: async (): Promise<XhsActivityRecord[]> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_XHS_ACTIVITIES, 'readonly');
          const request = transaction.objectStore(STORE_XHS_ACTIVITIES).getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  deleteXhsActivity: async (id: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_XHS_ACTIVITIES, 'readwrite');
      transaction.objectStore(STORE_XHS_ACTIVITIES).delete(id);
      return transactionDone(transaction, 'deleteXhsActivity');
  },

  clearXhsActivities: async (characterId: string): Promise<void> => {
      const activities = await DB.getXhsActivities(characterId);
      const db = await openDB();
      const transaction = db.transaction(STORE_XHS_ACTIVITIES, 'readwrite');
      const store = transaction.objectStore(STORE_XHS_ACTIVITIES);
      for (const a of activities) {
          store.delete(a.id);
      }
      return transactionDone(transaction, 'clearXhsActivities');
  },

  // --- XHS Character Profiles (durable ownership, independent from activity history) ---
  saveXhsOwnedPost: async (post: XhsOwnedPost): Promise<void> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_XHS_OWNED_POSTS)) return;
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_XHS_OWNED_POSTS, 'readwrite');
          tx.objectStore(STORE_XHS_OWNED_POSTS).put(post);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || new Error('保存角色小红书帖子失败'));
          tx.onabort = () => reject(tx.error || new Error('保存角色小红书帖子被中止'));
      });
  },

  getXhsOwnedPosts: async (characterId: string): Promise<XhsOwnedPost[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_XHS_OWNED_POSTS)) return [];
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_XHS_OWNED_POSTS, 'readonly');
          const request = tx.objectStore(STORE_XHS_OWNED_POSTS).index('characterId').getAll(IDBKeyRange.only(characterId));
          request.onsuccess = () => {
              const posts = (request.result || []) as XhsOwnedPost[];
              posts.sort((a, b) => b.publishedAt - a.publishedAt);
              resolve(posts);
          };
          request.onerror = () => reject(request.error || tx.error);
      });
  },

  getAllXhsOwnedPosts: async (): Promise<XhsOwnedPost[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_XHS_OWNED_POSTS)) return [];
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_XHS_OWNED_POSTS, 'readonly');
          const request = tx.objectStore(STORE_XHS_OWNED_POSTS).getAll();
          request.onsuccess = () => resolve((request.result || []) as XhsOwnedPost[]);
          request.onerror = () => reject(request.error || tx.error);
      });
  },

  saveScheduledMessage: async (msg: ScheduledMessage): Promise<void> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_SCHEDULED, 'readwrite');
          transaction.objectStore(STORE_SCHEDULED).put(msg);
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error || new Error('定时消息未能保存'));
          transaction.onabort = () => reject(transaction.error || new Error('定时消息未能保存'));
      });
  },

  getDueScheduledMessages: async (charId: string): Promise<ScheduledMessage[]> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_SCHEDULED, 'readonly');
          const store = transaction.objectStore(STORE_SCHEDULED);
          const index = store.index('charId');
          const request = index.getAll(IDBKeyRange.only(charId));
          request.onsuccess = () => {
              const all = request.result as ScheduledMessage[];
              const now = Date.now();
              const due = all.filter(m => m.dueAt <= now);
              resolve(due);
          };
          request.onerror = () => reject(request.error);
      });
  },

  /** 一次查询找出此刻有到期定时消息的角色。轮询先看这个集合，只对其中的角色再逐个取消息。 */
  getCharIdsWithDueScheduledMessages: async (): Promise<Set<string>> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const request = db.transaction(STORE_SCHEDULED, 'readonly').objectStore(STORE_SCHEDULED).getAll();
          request.onsuccess = () => {
              const now = Date.now();
              resolve(new Set((request.result as ScheduledMessage[]).filter(m => m.dueAt <= now).map(m => m.charId)));
          };
          request.onerror = () => reject(request.error);
      });
  },

  deleteScheduledMessage: async (id: string): Promise<void> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_SCHEDULED, 'readwrite');
          transaction.objectStore(STORE_SCHEDULED).delete(id);
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error || new Error('定时消息未能删除'));
          transaction.onabort = () => reject(transaction.error || new Error('定时消息未能删除'));
      });
  },

  saveUserProfile: async (profile: UserProfile): Promise<void> => {
      const db = await openDB();
      return new Promise((resolve,reject)=>{
          const transaction=db.transaction(STORE_USER,'readwrite'),store=transaction.objectStore(STORE_USER),request=store.get('me');
          request.onsuccess=()=>{
              // 桌宠造型和 3D 衣柜各自独立保存。旧档案表单不能覆盖造型室刚写入的工程。
              const vectorPet=request.result?.chibiStudio?.vectorPet;
              store.put({...profile,wardrobeOutfits:request.result?.wardrobeOutfits??profile.wardrobeOutfits,
                  ...(vectorPet && {chibiStudio:{...profile.chibiStudio,vectorPet}}),id:'me'});
          };
          transaction.oncomplete=()=>resolve();transaction.onerror=transaction.onabort=()=>reject(transaction.error);
      });
  },

  /** Wardrobe is edited independently of profile forms; merge within one transaction. */
  updateWardrobeOutfits: async (update:(items:NonNullable<UserProfile['wardrobeOutfits']>)=>NonNullable<UserProfile['wardrobeOutfits']>):Promise<NonNullable<UserProfile['wardrobeOutfits']>> => {
      const db=await openDB();
      return new Promise((resolve,reject)=>{
          const tx=db.transaction(STORE_USER,'readwrite'),store=tx.objectStore(STORE_USER),request=store.get('me');
          let items:NonNullable<UserProfile['wardrobeOutfits']>=[],failure:unknown;
          request.onsuccess=()=>{try{const profile=request.result??{id:'me',name:'我',avatar:'',bio:''};items=update(profile.wardrobeOutfits??[]);store.put({...profile,wardrobeOutfits:items});}catch(e){failure=e;tx.abort();}};
          tx.oncomplete=()=>resolve(items);tx.onerror=tx.onabort=()=>reject(failure??tx.error);
      });
  },

  getUserProfile: async (): Promise<UserProfile | null> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_USER, 'readonly');
          const store = transaction.objectStore(STORE_USER);
          const request = store.get('me');
          request.onsuccess = () => {
              if (request.result) {
                  const { id, ...profile } = request.result;
                  resolve(profile as UserProfile);
              } else {
                  resolve(null);
              }
          };
          request.onerror = () => reject(request.error);
      });
  },

  getDiariesByCharId: async (charId: string): Promise<DiaryEntry[]> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_DIARIES, 'readonly');
          const store = transaction.objectStore(STORE_DIARIES);
          const index = store.index('charId');
          const request = index.getAll(IDBKeyRange.only(charId));
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  saveDiary: async (diary: DiaryEntry): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_DIARIES, 'readwrite');
      transaction.objectStore(STORE_DIARIES).put(diary);
      return transactionDone(transaction, 'saveDiary');
  },

  /** 读最新的日记再改，只写 patch 改出来的部分；日记已被删时不写，返回 null。 */
  updateDiary: async (id: string, patch: (current: DiaryEntry) => DiaryEntry): Promise<DiaryEntry | null> =>
      updateStoredRow<DiaryEntry>(STORE_DIARIES, id, patch, 'updateDiary'),

  /**
   * 归档一篇日记：记忆并进角色、日记打上归档标记，在同一个事务里一起成败。
   * 日记或角色已不存在、日记已归档过时两边都不写，返回 null。
   */
  archiveDiary: async (diaryId: string, memory: CharacterProfile['memories'][number]): Promise<DiaryEntry | null> => {
      const db = await openDB();
      const transaction = db.transaction([STORE_DIARIES, STORE_CHARACTERS], 'readwrite');
      const diaries = transaction.objectStore(STORE_DIARIES), characters = transaction.objectStore(STORE_CHARACTERS);
      const readDiary = diaries.get(diaryId);
      let archived: DiaryEntry | null = null;
      let character: CharacterProfile | undefined;
      readDiary.onsuccess = () => {
          const diary: DiaryEntry | undefined = readDiary.result;
          if (!diary || diary.isArchived) return;
          const readCharacter = characters.get(diary.charId);
          readCharacter.onsuccess = () => {
              if (!readCharacter.result) return;
              const current = withoutRuntimeRecall(readCharacter.result);
              character = { ...current, memories: [...(current.memories || []), memory] };
              archived = { ...diary, isArchived: true };
              characters.put(character);
              diaries.put(archived);
          };
      };
      await transactionDone(transaction, 'archiveDiary');
      if (character) scheduleCharacterSafetySnapshot(SESSION_SPACE_ID, character);
      return archived;
  },

  deleteDiary: async (id: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_DIARIES, 'readwrite');
      transaction.objectStore(STORE_DIARIES).delete(id);
      return transactionDone(transaction, 'deleteDiary');
  },

  getContractRecords: async (charId: string) => readContractRecords(await openDB(), charId),

  getAllTasks: async (): Promise<Task[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_TASKS)) return [];
      
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_TASKS, 'readonly');
          const store = transaction.objectStore(STORE_TASKS);
          const request = store.getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  saveTask: async (task: Task, expected?: Task): Promise<void> =>
      writeCalendarRecord(await openDB(), 'tasks', task.id, task, undefined, expected),

  saveContractTask: async (task: Task, expected?: Task, replay = false, stamp?: { timestamp?: number; metadata?: Message['metadata'] }): Promise<void> =>
      writeCalendarRecord(await openDB(), 'tasks', task.id, task, replay ? 'insert-only' : undefined, expected, stamp ?? {}),

  saveTaskWitness: async (original: Task, text?: string, charId?: string, _content?: string): Promise<boolean> => {
      if (charId && charId !== (original.appointment?.charId || original.supervisorId)) return false;
      return syncContractNote(await openDB(), original, text);
  },

  deleteTask: async (id: string): Promise<void> =>
      writeCalendarRecord(await openDB(), 'tasks', id),

  getAllAnniversaries: async (id?: string): Promise<Anniversary[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_ANNIVERSARIES)) return [];

      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_ANNIVERSARIES, 'readonly');
          const store = transaction.objectStore(STORE_ANNIVERSARIES);
          const request = store.getAll(id);
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  getCharacterAnniversaries: async (charId: string): Promise<Anniversary[]> => {
      const db = await openDB();
      const store = db.transaction(STORE_ANNIVERSARIES).objectStore(STORE_ANNIVERSARIES);
      const indexed = store.indexNames.contains('charId');
      const request = indexed ? store.index('charId').getAll(charId) : store.getAll();
      return new Promise((resolve, reject) => {
          request.onsuccess = () => resolve(indexed ? request.result : request.result.filter(row => row.charId === charId));
          request.onerror = () => reject(request.error);
      });
  },

  saveAnniversary: async (anniversary: Anniversary, preserveThought = false, expected?: Anniversary): Promise<void> =>
      writeCalendarRecord(await openDB(), 'anniversaries', anniversary.id, anniversary, preserveThought ? 'preserve-thought' : undefined, expected),

  addChatCalendarEvent: async (anniversary: Anniversary): Promise<void> =>
      writeCalendarRecord(await openDB(), 'anniversaries', anniversary.id, anniversary, 'insert-only'),

  saveAnniversaryThought: async (original: Anniversary, text?: string): Promise<boolean> =>
      syncContractNote(await openDB(), original, text),

  deleteAnniversary: async (id: string): Promise<void> =>
      writeCalendarRecord(await openDB(), 'anniversaries', id),

  getRoomTodo: async (charId: string, date: string): Promise<RoomTodo | null> => {
      const db = await openDB();
      const id = `${charId}_${date}`;
      return new Promise((resolve, reject) => {
          if (!db.objectStoreNames.contains(STORE_ROOM_TODOS)) { resolve(null); return; }
          const transaction = db.transaction(STORE_ROOM_TODOS, 'readonly');
          const store = transaction.objectStore(STORE_ROOM_TODOS);
          const req = store.get(id);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => reject(req.error);
      });
  },

  saveRoomTodo: async (todo: RoomTodo): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_ROOM_TODOS, 'readwrite');
      transaction.objectStore(STORE_ROOM_TODOS).put(todo);
      return transactionDone(transaction, 'saveRoomTodo');
  },

  getRoomNotes: async (charId: string): Promise<RoomNote[]> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          if (!db.objectStoreNames.contains(STORE_ROOM_NOTES)) { resolve([]); return; }
          const transaction = db.transaction(STORE_ROOM_NOTES, 'readonly');
          const store = transaction.objectStore(STORE_ROOM_NOTES);
          const index = store.index('charId');
          const request = index.getAll(IDBKeyRange.only(charId));
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  saveRoomNote: async (note: RoomNote): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_ROOM_NOTES, 'readwrite');
      transaction.objectStore(STORE_ROOM_NOTES).put(note);
      return transactionDone(transaction, 'saveRoomNote');
  },

  deleteRoomNote: async (id: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_ROOM_NOTES, 'readwrite');
      transaction.objectStore(STORE_ROOM_NOTES).delete(id);
      return transactionDone(transaction, 'deleteRoomNote');
  },

  // ─── Daily Schedule (角色日程表) ───
  getDailySchedule: async (charId: string, date: string): Promise<DailySchedule | null> => {
      const db = await openDB();
      const id = `${charId}_${date}`;
      return new Promise((resolve, reject) => {
          if (!db.objectStoreNames.contains(STORE_DAILY_SCHEDULE)) { resolve(null); return; }
          const transaction = db.transaction(STORE_DAILY_SCHEDULE, 'readonly');
          const store = transaction.objectStore(STORE_DAILY_SCHEDULE);
          const req = store.get(id);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => reject(req.error);
      });
  },

  saveDailySchedule: async (projection: DailySchedule): Promise<void> => {
      if (!projection.generatedAt) return; // 只有确认约定，还没有当天的生成记录
      const schedule = stripContractSlots(projection);
      const db = await openDB();
      const put = await prepareScheduleWrite(db, schedule);
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_DAILY_SCHEDULE, 'readwrite');
          put(transaction.objectStore(STORE_DAILY_SCHEDULE));
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error);
      });
  },

  /** 在同一事务里按库中最新的日程修改；日程已不存在或 update 返回 null 时不写入，返回 null。 */
  updateDailySchedule: async (charId: string, date: string, update: (current: DailySchedule) => DailySchedule | null): Promise<DailySchedule | null> => {
      const db = await openDB();
      const tx = db.transaction(STORE_DAILY_SCHEDULE, 'readwrite');
      const store = tx.objectStore(STORE_DAILY_SCHEDULE);
      const request = store.get(`${charId}_${date}`);
      let updated: DailySchedule | null = null;
      request.onsuccess = () => {
          updated = request.result ? update(request.result) : null;
          if (updated) store.put(updated);
      };
      await transactionDone(tx, 'updateDailySchedule');
      return updated;
  },

  deleteDailySchedule: async (charId: string, date: string): Promise<void> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_DAILY_SCHEDULE)) return;
      const transaction = db.transaction(STORE_DAILY_SCHEDULE, 'readwrite');
      transaction.objectStore(STORE_DAILY_SCHEDULE).delete(`${charId}_${date}`);
      return transactionDone(transaction, 'deleteDailySchedule');
  },

  // ─── 热点快照 (分时段，全角色共享) ───
  getHotNewsSnapshot: async (id: string): Promise<HotNewsSnapshot | null> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          if (!db.objectStoreNames.contains(STORE_HOTNEWS)) { resolve(null); return; }
          const transaction = db.transaction(STORE_HOTNEWS, 'readonly');
          const req = transaction.objectStore(STORE_HOTNEWS).get(id);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => reject(req.error);
      });
  },

  saveHotNewsSnapshot: async (snapshot: HotNewsSnapshot): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_HOTNEWS, 'readwrite');
      transaction.objectStore(STORE_HOTNEWS).put(snapshot);
      return transactionDone(transaction, 'saveHotNewsSnapshot');
  },

  // 拿最近一次快照（按 fetchedAt 倒序），失败兜底与 App 展示用
  getLatestHotNewsSnapshot: async (): Promise<HotNewsSnapshot | null> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          if (!db.objectStoreNames.contains(STORE_HOTNEWS)) { resolve(null); return; }
          const transaction = db.transaction(STORE_HOTNEWS, 'readonly');
          const req = transaction.objectStore(STORE_HOTNEWS).getAll();
          req.onsuccess = () => {
              const all = (req.result || []) as HotNewsSnapshot[];
              if (all.length === 0) { resolve(null); return; }
              all.sort((a, b) => b.fetchedAt - a.fetchedAt);
              resolve(all[0]);
          };
          req.onerror = () => reject(req.error);
      });
  },

  // 清理过期快照（保留最近 N 条），避免无限堆积
  pruneHotNewsSnapshots: async (keep = 12): Promise<void> => {
      const db = await openDB();
      return new Promise((resolve) => {
          if (!db.objectStoreNames.contains(STORE_HOTNEWS)) { resolve(); return; }
          const transaction = db.transaction(STORE_HOTNEWS, 'readwrite');
          const store = transaction.objectStore(STORE_HOTNEWS);
          const req = store.getAll();
          req.onsuccess = () => {
              const all = (req.result || []) as HotNewsSnapshot[];
              all.sort((a, b) => b.fetchedAt - a.fetchedAt);
              all.slice(keep).forEach(s => store.delete(s.id));
          };
          // 清理是顺手的，失败了下次再清，不往外抛
          transactionDone(transaction, 'pruneHotNewsSnapshots').then(resolve, () => resolve());
      });
  },

  getScheduleCoverImage: async (charId: string) => readScheduleCover(await openDB(), charId),

  // ─── Handbook (手账) ───
  getHandbook: async (date: string): Promise<HandbookEntry | null> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          if (!db.objectStoreNames.contains(STORE_HANDBOOK)) { resolve(null); return; }
          const transaction = db.transaction(STORE_HANDBOOK, 'readonly');
          const store = transaction.objectStore(STORE_HANDBOOK);
          const req = store.get(date);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => reject(req.error);
      });
  },

  getAllHandbooks: async (): Promise<HandbookEntry[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_HANDBOOK)) return [];
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_HANDBOOK, 'readonly');
          const store = transaction.objectStore(STORE_HANDBOOK);
          const req = store.getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
      });
  },

  saveHandbook: async (entry: HandbookEntry): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_HANDBOOK, 'readwrite');
      transaction.objectStore(STORE_HANDBOOK).put(entry);
      return transactionDone(transaction, 'saveHandbook');
  },

  deleteHandbook: async (date: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_HANDBOOK, 'readwrite');
      transaction.objectStore(STORE_HANDBOOK).delete(date);
      return transactionDone(transaction, 'deleteHandbook');
  },

  // ─── Trackers (手账打卡引擎) ───
  getAllTrackers: async (): Promise<Tracker[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_TRACKERS)) return [];
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_TRACKERS, 'readonly');
          const req = tx.objectStore(STORE_TRACKERS).getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
      });
  },

  saveTracker: async (tracker: Tracker): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction(STORE_TRACKERS, 'readwrite');
      tx.objectStore(STORE_TRACKERS).put(tracker);
      return transactionDone(tx, 'saveTracker');
  },

  deleteTracker: async (id: string): Promise<void> => {
      const db = await openDB();
      // 同时删掉该 tracker 的所有 entries
      const tx = db.transaction([STORE_TRACKERS, STORE_TRACKER_ENTRIES], 'readwrite');
      tx.objectStore(STORE_TRACKERS).delete(id);
      const teStore = tx.objectStore(STORE_TRACKER_ENTRIES);
      const idx = teStore.index('trackerId');
      const req = idx.openCursor(IDBKeyRange.only(id));
      req.onsuccess = () => {
          const cursor = req.result;
          if (cursor) { cursor.delete(); cursor.continue(); }
      };
      return transactionDone(tx, 'deleteTracker');
  },

  getTrackerEntriesByTracker: async (trackerId: string): Promise<TrackerEntry[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_TRACKER_ENTRIES)) return [];
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_TRACKER_ENTRIES, 'readonly');
          const idx = tx.objectStore(STORE_TRACKER_ENTRIES).index('trackerId');
          const req = idx.getAll(IDBKeyRange.only(trackerId));
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
      });
  },

  getTrackerEntry: async (trackerId: string, date: string): Promise<TrackerEntry | null> => {
      // 复合查询:用 tracker 索引,客户端再过滤 date(简单且足够快)
      const all = await DB.getTrackerEntriesByTracker(trackerId);
      return all.find(e => e.date === date) || null;
  },

  saveTrackerEntry: async (entry: TrackerEntry): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction(STORE_TRACKER_ENTRIES, 'readwrite');
      tx.objectStore(STORE_TRACKER_ENTRIES).put(entry);
      return transactionDone(tx, 'saveTrackerEntry');
  },

  deleteTrackerEntry: async (id: string): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction(STORE_TRACKER_ENTRIES, 'readwrite');
      tx.objectStore(STORE_TRACKER_ENTRIES).delete(id);
      return transactionDone(tx, 'deleteTrackerEntry');
  },

  // ─── 生活记录（档案 App：生理期 / 药盒 / 锻炼；记账走 bank_transactions） ───
  getAllLifeRecords: async (): Promise<LifeRecord[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_LIFE_RECORDS)) return [];
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_LIFE_RECORDS, 'readonly');
          const req = tx.objectStore(STORE_LIFE_RECORDS).getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
      });
  },

  getLifeRecordById: async (id: string): Promise<LifeRecord | null> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_LIFE_RECORDS)) return null;
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_LIFE_RECORDS, 'readonly');
          const req = tx.objectStore(STORE_LIFE_RECORDS).get(id);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => reject(req.error);
      });
  },

  saveLifeRecord: async (record: LifeRecord): Promise<void> => DB.saveLifeRecords([record]),

  saveLifeRecords: async (records: LifeRecord[]): Promise<void> => {
      if (records.some(record => !isRecordableLifeDate(record.date))) throw new Error('请选择今天或更早的记录日期');
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_LIFE_RECORDS, 'readwrite');
          const store = tx.objectStore(STORE_LIFE_RECORDS);
          for (const record of records) store.put(record);
          tx.oncomplete = () => {
              if (records.some(isReminderRecord)) notifyLifeReminderInputs();
              resolve();
          };
          tx.onabort = () => reject(tx.error || new Error('生活记录保存失败'));
      });
  },

  /** 原位修改，拒绝用旧表单复活已经删除或被否决的记录。拆餐与原餐同事务。 */
  editLifeRecord: async (original: LifeRecord, next: LifeRecord, second?: LifeRecord): Promise<void> => {
      if (original.id !== next.id || original.module !== next.module || !isRecordableLifeDate(next.date)
          || (second && (next.module !== 'diet' || second.module !== 'diet' || second.date !== next.date))) {
          throw new Error('请核对条目和日期');
      }
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_LIFE_RECORDS, 'readwrite');
          const store = tx.objectStore(STORE_LIFE_RECORDS);
          const req = store.get(original.id);
          req.onsuccess = () => {
              if (JSON.stringify(req.result) !== JSON.stringify(original) || req.result.reviewStatus === 'rejected') {
                  tx.abort();
                  return;
              }
              store.put(next);
              if (second) store.add(second);
          };
          tx.oncomplete = () => {
              if (isReminderRecord(next)) notifyLifeReminderInputs();
              resolve();
          };
          tx.onabort = () => reject(tx.error || new Error('记录已变更，请重新打开核对'));
      });
  },

  /** 账本与角色代记镜像同时修改，原交易编号继续用于卡片撤销。 */
  editLifeTransaction: async (original: BankTransaction, next: BankTransaction, mirror?: LifeRecord) => {
      if (original.id !== next.id || !isRecordableLifeDate(next.dateStr) || (mirror && mirror.bankTxId !== next.id)) {
          throw new Error('请核对账目和日期');
      }
      const db = await openDB();
      return new Promise<void>((resolve, reject) => {
          const tx = db.transaction([STORE_BANK_TX, STORE_LIFE_RECORDS], 'readwrite');
          const ledger = tx.objectStore(STORE_BANK_TX);
          const req = ledger.get(original.id);
          req.onsuccess = () => {
              if (JSON.stringify(req.result) !== JSON.stringify(original)) { tx.abort(); return; }
              ledger.put(next);
              if (!mirror) return;
              const records = tx.objectStore(STORE_LIFE_RECORDS);
              const linked = records.get(mirror.id);
              linked.onsuccess = () => {
                  if (linked.result?.bankTxId !== next.id || linked.result.reviewStatus === 'rejected') { tx.abort(); return; }
                  records.put({ ...linked.result, date: next.dateStr, kind: next.type || 'expense',
                      payload: { ...linked.result.payload, amount: next.amount, note: next.note } });
              };
          };
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error || new Error('账目已变更，请重新打开核对'));
      });
  },

  deleteLifeRecord: async (id: string): Promise<void> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_LIFE_RECORDS, 'readwrite');
          tx.objectStore(STORE_LIFE_RECORDS).delete(id);
          tx.oncomplete = () => { notifyLifeReminderInputs(); resolve(); };
          tx.onabort = () => reject(tx.error || new Error('生活记录删除失败'));
      });
  },

  // Replace only the reviewed day's active boundaries. A simultaneous edit must be shown again.
  correctPeriodDay: async (date: string, expectedIds: string[], replacement: LifeRecord | null, append = false): Promise<void> => {
      if (!isRecordableLifeDate(date) || (replacement && (replacement.date !== date ||
          replacement.module !== 'period' || !['start', 'end'].includes(replacement.kind)))) throw new Error('经期记录日期或类型有误');
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_LIFE_RECORDS, 'readwrite');
          const store = tx.objectStore(STORE_LIFE_RECORDS);
          const query = store.index('date').getAll(date);
          let conflict = false;
          query.onsuccess = () => {
              const active = (query.result as LifeRecord[]).filter(r => r.module === 'period' && r.reviewStatus !== 'rejected');
              const expected = new Set(expectedIds);
              if (active.length !== expected.size || active.some(r => !expected.has(r.id))) {
                  conflict = true;
                  tx.abort();
                  return;
              }
              if (!append) for (const row of active) store.delete(row.id);
              if (replacement) store.add(replacement);
          };
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(conflict ? new Error('当天的记录已发生变动，请重新核对') : tx.error || new Error('经期更正未保存'));
      });
  },

  getAllMedPlans: async (): Promise<MedPlan[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_MED_PLANS)) return [];
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_MED_PLANS, 'readonly');
          const req = tx.objectStore(STORE_MED_PLANS).getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
      });
  },

  saveMedPlan: async (plan: MedPlan): Promise<void> => {
      const db = await openDB();
      return new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE_MED_PLANS, 'readwrite');
          tx.objectStore(STORE_MED_PLANS).put(plan);
          tx.oncomplete = () => { notifyLifeReminderInputs(); resolve(); };
          tx.onabort = () => reject(tx.error || new Error('保存失败'));
      });
  },

  deleteMedPlan: async (id: string): Promise<void> => {
      const db = await openDB();
      return new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE_MED_PLANS, 'readwrite');
          tx.objectStore(STORE_MED_PLANS).delete(id);
          tx.oncomplete = () => { notifyLifeReminderInputs(); resolve(); };
          tx.onabort = () => reject(tx.error || new Error('保存失败'));
      });
  },

  getLifeRecordSettings: async (): Promise<LifeRecordSettings | null> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_LIFE_SETTINGS)) return null;
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_LIFE_SETTINGS, 'readonly');
          const req = tx.objectStore(STORE_LIFE_SETTINGS).get('main');
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => reject(req.error);
      });
  },

  // 周目标失焦与快捷计划保存可能紧接发生，事务内按字段合并，避免旧快照回写。
  patchLifeRecordSettings: async (patch: Partial<LifeRecordSettings>): Promise<LifeRecordSettings> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_LIFE_SETTINGS, 'readwrite');
          const store = tx.objectStore(STORE_LIFE_SETTINGS);
          const req = store.get('main');
          let next: LifeRecordSettings;
          req.onsuccess = () => {
              next = { ...req.result, ...patch, id: 'main' };
              store.put(next);
          };
          tx.oncomplete = () => { notifyLifeReminderInputs(); resolve(next); };
          tx.onabort = () => reject(tx.error || new Error('设置保存失败'));
      });
  },

  saveLifeRecordSettings: async (settings: LifeRecordSettings): Promise<void> => {
      const db = await openDB();
      return new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE_LIFE_SETTINGS, 'readwrite');
          tx.objectStore(STORE_LIFE_SETTINGS).put({ ...settings, id: 'main' });
          tx.oncomplete = () => { notifyLifeReminderInputs(); resolve(); };
          tx.onabort = () => reject(tx.error || new Error('保存失败'));
      });
  },

  getAllWorkoutRoutines: async (): Promise<WorkoutRoutine[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_WORKOUT_ROUTINES)) return [];
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_WORKOUT_ROUTINES, 'readonly');
          const req = tx.objectStore(STORE_WORKOUT_ROUTINES).getAll();
          req.onsuccess = () => resolve((req.result || []).sort((a: WorkoutRoutine, b: WorkoutRoutine) => (b.updatedAt || 0) - (a.updatedAt || 0)));
          req.onerror = () => reject(req.error);
      });
  },

  saveWorkoutRoutine: async (routine: WorkoutRoutine): Promise<void> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_WORKOUT_ROUTINES, 'readwrite');
          tx.objectStore(STORE_WORKOUT_ROUTINES).put(routine);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
      });
  },

  deleteWorkoutRoutine: async (id: string): Promise<void> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_WORKOUT_ROUTINES, 'readwrite');
          tx.objectStore(STORE_WORKOUT_ROUTINES).delete(id);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
      });
  },

  getAllCourses: async (): Promise<StudyCourse[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_COURSES)) return [];
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_COURSES, 'readonly');
          const store = transaction.objectStore(STORE_COURSES);
          const request = store.getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  saveCourse: async (course: StudyCourse): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_COURSES, 'readwrite');
      // 自习室每次保存都是在学（换章节、生成讲义、学完一章），保存时间就是「最近学习时间」
      transaction.objectStore(STORE_COURSES).put({ ...course, widgetDigest: courseWidgetDigest(course, Date.now()) });
      return transactionDone(transaction, 'saveCourse');
  },

  updateCourse: (id: string, update: (current: StudyCourse) => StudyCourse | null): Promise<StudyCourse | null> =>
      updateStoredRow<StudyCourse>(STORE_COURSES, id, current => {
          const next = update(current);
          return next && { ...next, widgetDigest: courseWidgetDigest(next, Date.now()) };
      }, 'updateCourse'),

  deleteCourse: async (id: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_COURSES, 'readwrite');
      transaction.objectStore(STORE_COURSES).delete(id);
      return transactionDone(transaction, 'deleteCourse');
  },

  // --- Quiz / Practice Book ---
  getAllQuizzes: async (): Promise<QuizSession[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_QUIZZES)) return [];
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_QUIZZES, 'readonly');
          const store = transaction.objectStore(STORE_QUIZZES);
          const request = store.getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  saveQuiz: async (quiz: QuizSession): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_QUIZZES, 'readwrite');
      transaction.objectStore(STORE_QUIZZES).put(quiz);
      return transactionDone(transaction, 'saveQuiz');
  },

  updateQuiz: (id: string, update: (current: QuizSession) => QuizSession | null): Promise<QuizSession | null> =>
      updateStoredRow<QuizSession>(STORE_QUIZZES, id, update, 'updateQuiz'),

  deleteQuiz: async (id: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_QUIZZES, 'readwrite');
      transaction.objectStore(STORE_QUIZZES).delete(id);
      return transactionDone(transaction, 'deleteQuiz');
  },

  getAllGames: async (): Promise<GameSession[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_GAMES)) return [];
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_GAMES, 'readonly');
          const store = transaction.objectStore(STORE_GAMES);
          const request = store.getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  saveGame: async (game: GameSession): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_GAMES, 'readwrite');
      transaction.objectStore(STORE_GAMES).put({ ...game, widgetDigest: gameWidgetDigest(game) });
      return transactionDone(transaction, 'saveGame');
  },

  updateGame: (id: string, update: (current: GameSession) => GameSession | null): Promise<GameSession | null> =>
      updateStoredRow<GameSession>(STORE_GAMES, id, current => {
          const next = update(current);
          return next && { ...next, widgetDigest: gameWidgetDigest(next) };
      }, 'updateGame'),

  deleteGame: async (id: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_GAMES, 'readwrite');
      transaction.objectStore(STORE_GAMES).delete(id);
      return transactionDone(transaction, 'deleteGame');
  },

  getAllWorldbooks: async (): Promise<Worldbook[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_WORLDBOOKS)) return [];
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_WORLDBOOKS, 'readonly');
          const store = transaction.objectStore(STORE_WORLDBOOKS);
          const request = store.getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  saveWorldbook: async (book: Worldbook): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_WORLDBOOKS, 'readwrite');
      transaction.objectStore(STORE_WORLDBOOKS).put(book);
      return transactionDone(transaction, 'saveWorldbook');
  },

  deleteWorldbook: async (id: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_WORLDBOOKS, 'readwrite');
      transaction.objectStore(STORE_WORLDBOOKS).delete(id);
      return transactionDone(transaction, 'deleteWorldbook');
  },

  // Read current records and update the library + mounted caches atomically.
  // Never loop updateWorldbook with a captured React character snapshot.
  mutateWorldbooks: async (ids: string[], updates: Partial<Worldbook> | null | 'refreshMounts'): Promise<{ books: Worldbook[]; characters: CharacterProfile[] }> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const tx = db.transaction([STORE_WORLDBOOKS, STORE_CHARACTERS], 'readwrite');
          const library = tx.objectStore(STORE_WORLDBOOKS);
          const charactersStore = tx.objectStore(STORE_CHARACTERS);
          const targets = new Set(ids);
          const books: Worldbook[] = [];
          const changedCharacters: CharacterProfile[] = [];
          const request = library.getAll();
          request.onsuccess = () => {
              for (const book of request.result as Worldbook[]) {
                  if (!targets.has(book.id)) continue;
                  if (updates === null) library.delete(book.id);
                  else if (updates === 'refreshMounts') books.push(book);
                  else {
                      const next = { ...book, ...updates, id: book.id, createdAt: book.createdAt, updatedAt: Date.now() };
                      books.push(next);
                      library.put(next);
                  }
              }
              const replacements = new Map(books.map(book => [book.id, toMountedWorldbook(book)]));
              const chars = charactersStore.getAll();
              chars.onsuccess = () => {
                  for (const char of chars.result as CharacterProfile[]) {
                      const mounted = char.mountedWorldbooks || [];
                      if (updates === 'refreshMounts' && !mounted.some(entry => worldbookSwitchesDiffer(entry, replacements.get(entry.id)))) continue;
                      if (!mounted.some(book => updates === null ? targets.has(book.id) : replacements.has(book.id))) continue;
                      const next = { ...char, mountedWorldbooks: updates === null
                          ? mounted.filter(book => !targets.has(book.id))
                          : mounted.map(book => replacements.get(book.id) || book) };
                      changedCharacters.push(next);
                      charactersStore.put(next);
                  }
              };
          };
          tx.oncomplete = () => {
              for (const char of changedCharacters) scheduleCharacterSafetySnapshot(SESSION_SPACE_ID, withoutRuntimeRecall(char));
              resolve({ books, characters: changedCharacters });
          };
          tx.onerror = () => reject(tx.error || new Error('世界书保存失败'));
          tx.onabort = () => reject(tx.error || new Error('世界书保存已撤销'));
      });
  },

  // 新增一条世界书并挂给一个角色：库和这个角色的挂载缓存在同一个事务里写，角色读的是事务里的最新一份。
  // 角色不在了整笔不写，返回 null；否则返回改过的角色，调用方据此只把 mountedWorldbooks 并进内存。
  addWorldbookMounted: async (book: Worldbook, charId: string): Promise<CharacterProfile | null> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const tx = db.transaction([STORE_WORLDBOOKS, STORE_CHARACTERS], 'readwrite');
          const charactersStore = tx.objectStore(STORE_CHARACTERS);
          let changed = null as CharacterProfile | null;
          const request = charactersStore.get(charId);
          request.onsuccess = () => {
              const char = request.result as CharacterProfile | undefined;
              if (!char) return;
              changed = { ...char, mountedWorldbooks: upsertMountedWorldbooks(char.mountedWorldbooks, [book]) };
              tx.objectStore(STORE_WORLDBOOKS).put(book);
              charactersStore.put(changed);
          };
          tx.oncomplete = () => {
              if (changed) scheduleCharacterSafetySnapshot(SESSION_SPACE_ID, withoutRuntimeRecall(changed));
              resolve(changed);
          };
          tx.onerror = () => reject(tx.error || new Error('世界书保存失败'));
          tx.onabort = () => reject(tx.error || new Error('世界书保存已撤销'));
      });
  },

  // At startup and after restore these two lists are already in memory. Only open a
  // write transaction when a matching library entry and its mounted switches disagree.
  repairMountedWorldbookSwitches: async (chars: CharacterProfile[], books: Worldbook[]): Promise<Map<string, CharacterProfile>> => {
      const byId = new Map(books.map(book => [book.id, book]));
      const stale = new Set<string>();
      const candidates = new Set<string>();
      for (const char of chars) {
          for (const entry of char.mountedWorldbooks || []) {
              if (worldbookSwitchesDiffer(entry, byId.get(entry.id))) {
                  stale.add(entry.id);
                  candidates.add(char.id);
              }
          }
      }
      if (!stale.size) return new Map<string, CharacterProfile>();
      const refreshed = await DB.mutateWorldbooks([...stale], 'refreshMounts');
      const current = new Map(refreshed.characters.map(char => [char.id, withoutRuntimeRecall(char)]));
      // Another tab may already have repaired the row before our transaction.
      for (const id of candidates) if (!current.has(id)) {
          const char = await DB.getCharacter(id);
          if (char) current.set(id, char);
      }
      return current;
  },

  // --- 见面 · 剧情剧场 ---
  getStoryTheaters: async (): Promise<StoryTheaterEntry[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_STORY_THEATERS)) return [];
      return new Promise((resolve, reject) => {
          const request = db.transaction(STORE_STORY_THEATERS, 'readonly').objectStore(STORE_STORY_THEATERS).getAll();
          request.onsuccess = () => resolve((request.result || []).sort((a: StoryTheaterEntry, b: StoryTheaterEntry) => b.updatedAt - a.updatedAt));
          request.onerror = () => reject(request.error);
      });
  },

  saveStoryTheater: async (entry: StoryTheaterEntry): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_STORY_THEATERS, 'readwrite');
      transaction.objectStore(STORE_STORY_THEATERS).put(entry);
      return new Promise((resolve, reject) => {
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error || new Error('saveStoryTheater aborted'));
      });
  },

  deleteStoryTheater: async (id: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_STORY_THEATERS, 'readwrite');
      transaction.objectStore(STORE_STORY_THEATERS).delete(id);
      return new Promise((resolve, reject) => {
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error || new Error('deleteStoryTheater aborted'));
      });
  },

  getStoryTheaterPresets: async (): Promise<StoryTheaterPreset[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_STORY_THEATER_PRESETS)) return [];
      return new Promise((resolve, reject) => {
          const request = db.transaction(STORE_STORY_THEATER_PRESETS, 'readonly').objectStore(STORE_STORY_THEATER_PRESETS).getAll();
          request.onsuccess = () => resolve((request.result || []).sort((a: StoryTheaterPreset, b: StoryTheaterPreset) => b.updatedAt - a.updatedAt));
          request.onerror = () => reject(request.error);
      });
  },

  saveStoryTheaterPreset: async (preset: StoryTheaterPreset): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_STORY_THEATER_PRESETS, 'readwrite');
      transaction.objectStore(STORE_STORY_THEATER_PRESETS).put(preset);
      return new Promise((resolve, reject) => {
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error || new Error('saveStoryTheaterPreset aborted'));
      });
  },

  deleteStoryTheaterPreset: async (id: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_STORY_THEATER_PRESETS, 'readwrite');
      transaction.objectStore(STORE_STORY_THEATER_PRESETS).delete(id);
      return transactionDone(transaction, 'deleteStoryTheaterPreset');
  },

  getStoryTheaterMasks: async (): Promise<StoryTheaterMask[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_STORY_THEATER_MASKS)) return [];
      return new Promise((resolve, reject) => {
          const request = db.transaction(STORE_STORY_THEATER_MASKS, 'readonly').objectStore(STORE_STORY_THEATER_MASKS).getAll();
          request.onsuccess = () => resolve((request.result || []).sort((a: StoryTheaterMask, b: StoryTheaterMask) => b.updatedAt - a.updatedAt));
          request.onerror = () => reject(request.error);
      });
  },

  saveStoryTheaterMask: async (mask: StoryTheaterMask): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_STORY_THEATER_MASKS, 'readwrite');
      transaction.objectStore(STORE_STORY_THEATER_MASKS).put(mask);
      return new Promise((resolve, reject) => {
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error || new Error('saveStoryTheaterMask aborted'));
      });
  },

  deleteStoryTheaterMask: async (id: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_STORY_THEATER_MASKS, 'readwrite');
      transaction.objectStore(STORE_STORY_THEATER_MASKS).delete(id);
      return transactionDone(transaction, 'deleteStoryTheaterMask');
  },

  // ─── 自定义 App（docs/custom-apps.md「数据」）──────────────────
  // 数据表的方法都只按传进来的 appId 取自己那一段，没有跨 App 读写的入口。

  getCustomApps: async (): Promise<InstalledCustomApp[]> => {
      const db = await openDB();
      return requestResult(db.transaction(STORE_CUSTOM_APPS, 'readonly').objectStore(STORE_CUSTOM_APPS).getAll());
  },

  getCustomApp: async (id: string): Promise<InstalledCustomApp | undefined> => {
      const db = await openDB();
      return requestResult(db.transaction(STORE_CUSTOM_APPS, 'readonly').objectStore(STORE_CUSTOM_APPS).get(id));
  },

  saveCustomApp: async (app: InstalledCustomApp): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction(STORE_CUSTOM_APPS, 'readwrite');
      tx.objectStore(STORE_CUSTOM_APPS).put(app);
      return transactionDone(tx, 'saveCustomApp');
  },

  /** 卸载：包、它的全部数据和写入记录在同一个事务里删，不会留下没有主人的数据。写进主应用的数据留着。 */
  deleteCustomApp: async (id: string): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction([STORE_CUSTOM_APPS, STORE_CUSTOM_APP_DATA, STORE_CUSTOM_APP_WRITES], 'readwrite');
      tx.objectStore(STORE_CUSTOM_APPS).delete(id);
      tx.objectStore(STORE_CUSTOM_APP_DATA).delete(customAppDataRange(id));
      const cursorRequest = tx.objectStore(STORE_CUSTOM_APP_WRITES).index('appId').openCursor(IDBKeyRange.only(id));
      cursorRequest.onsuccess = () => {
          const cursor = cursorRequest.result;
          if (!cursor) return;
          cursor.delete();
          cursor.continue();
      };
      return transactionDone(tx, 'deleteCustomApp');
  },

  saveCustomAppWrite: async (record: CustomAppWriteRecord): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction(STORE_CUSTOM_APP_WRITES, 'readwrite');
      tx.objectStore(STORE_CUSTOM_APP_WRITES).put(record);
      return transactionDone(tx, 'saveCustomAppWrite');
  },

  getCustomAppWrite: async (id: string): Promise<CustomAppWriteRecord | undefined> => {
      const db = await openDB();
      return requestResult(db.transaction(STORE_CUSTOM_APP_WRITES, 'readonly').objectStore(STORE_CUSTOM_APP_WRITES).get(id));
  },

  getCustomAppWrites: async (appId: string): Promise<CustomAppWriteRecord[]> => {
      const db = await openDB();
      return requestResult(db.transaction(STORE_CUSTOM_APP_WRITES, 'readonly').objectStore(STORE_CUSTOM_APP_WRITES).index('appId').getAll(IDBKeyRange.only(appId)));
  },

  /** 在同一个事务里读出一笔写入记录、改完写回；记录不在就什么都不做，返回 false。 */
  updateCustomAppWrite: async (id: string, change: (record: CustomAppWriteRecord) => CustomAppWriteRecord): Promise<boolean> => {
      const db = await openDB();
      const tx = db.transaction(STORE_CUSTOM_APP_WRITES, 'readwrite');
      const store = tx.objectStore(STORE_CUSTOM_APP_WRITES);
      let found = false;
      const request = store.get(id);
      request.onsuccess = () => {
          if (!request.result) return;
          found = true;
          store.put(change(request.result));
      };
      await transactionDone(tx, 'updateCustomAppWrite');
      return found;
  },

  getCustomAppData: async (appId: string, key: string): Promise<CustomAppDataRecord | undefined> => {
      const db = await openDB();
      return requestResult(db.transaction(STORE_CUSTOM_APP_DATA, 'readonly').objectStore(STORE_CUSTOM_APP_DATA).get([appId, key]));
  },

  putCustomAppData: async (record: CustomAppDataRecord): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction(STORE_CUSTOM_APP_DATA, 'readwrite');
      tx.objectStore(STORE_CUSTOM_APP_DATA).put(record);
      return transactionDone(tx, 'putCustomAppData');
  },

  deleteCustomAppData: async (appId: string, key: string): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction(STORE_CUSTOM_APP_DATA, 'readwrite');
      tx.objectStore(STORE_CUSTOM_APP_DATA).delete([appId, key]);
      return transactionDone(tx, 'deleteCustomAppData');
  },

  listCustomAppDataKeys: async (appId: string): Promise<string[]> => {
      const db = await openDB();
      const keys = await requestResult(db.transaction(STORE_CUSTOM_APP_DATA, 'readonly').objectStore(STORE_CUSTOM_APP_DATA).getAllKeys(customAppDataRange(appId)));
      return keys.map(key => (key as [string, string])[1]);
  },

  clearCustomAppData: async (appId: string): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction(STORE_CUSTOM_APP_DATA, 'readwrite');
      tx.objectStore(STORE_CUSTOM_APP_DATA).delete(customAppDataRange(appId));
      return transactionDone(tx, 'clearCustomAppData');
  },

  /** 这个 App 全部记录的 size 之和。用游标逐条累加，配额上限是几百 MB，不整段读进内存。 */
  getCustomAppDataUsage: async (appId: string): Promise<number> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          let used = 0;
          const request = db.transaction(STORE_CUSTOM_APP_DATA, 'readonly').objectStore(STORE_CUSTOM_APP_DATA).openCursor(customAppDataRange(appId));
          request.onsuccess = () => {
              const cursor = request.result;
              if (!cursor) return resolve(used);
              used += (cursor.value as CustomAppDataRecord).size;
              cursor.continue();
          };
          request.onerror = () => reject(request.error);
      });
  },

  getAllNovels: async (): Promise<NovelBook[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_NOVELS)) return [];
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_NOVELS, 'readonly');
          const store = transaction.objectStore(STORE_NOVELS);
          const request = store.getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  // 续写可能在编辑设定期间完成。始终从同一读写事务取最新书稿，只合并本次改动。
  updateNovel: async (id: string, updates: NovelUpdate): Promise<NovelBook> => {
      const db = await openDB();
      const tx = db.transaction(STORE_NOVELS, 'readwrite');
      const store = tx.objectStore(STORE_NOVELS);
      const request = store.get(id);
      let updated: NovelBook | undefined;
      request.onsuccess = () => {
          const current: NovelBook | undefined = request.result;
          if (!current) return;
          const patch = typeof updates === 'function' ? updates(current) : updates;
          updated = { ...current, ...patch, id, lastActiveAt: Date.now() };
          store.put(updated);
      };
      await transactionDone(tx, 'updateNovel');
      if (!updated) throw new Error('书稿已不存在');
      return updated;
  },

  saveNovel: async (novel: NovelBook): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_NOVELS, 'readwrite');
      transaction.objectStore(STORE_NOVELS).put(novel);
      return transactionDone(transaction, 'saveNovel');
  },

  deleteNovel: async (id: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_NOVELS, 'readwrite');
      transaction.objectStore(STORE_NOVELS).delete(id);
      return transactionDone(transaction, 'deleteNovel');
  },

  // --- VR World 「彼方」 全局小说库 ---
  getVRLibraryCategories: async (): Promise<VRLibraryCategory[]> => {
      const db = await openDB();
      const rows = await readLocalCursor<{ categories?: VRLibraryCategory[] }>(db, STORE_VR_SETTINGS, { query: VR_LIBRARY_RECORD, limit: 1 });
      return rows[0]?.categories || [];
  },

  editVRLibrary: async (edit: LibraryEdit): Promise<void> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const tx = db.transaction([STORE_VR_SETTINGS, STORE_VR_NOVELS], 'readwrite');
          const settings = tx.objectStore(STORE_VR_SETTINGS), books = tx.objectStore(STORE_VR_NOVELS);
          const categoryRequest = settings.get(VR_LIBRARY_RECORD), novelRequest = books.getAll();
          let ready = 0;
          let failure: unknown;
          const apply = () => {
              if (++ready !== 2) return;
              try {
                  const result = editLibrary(categoryRequest.result?.categories || [], novelRequest.result || [], edit);
                  settings.put({ id: VR_LIBRARY_RECORD, categories: result.categories });
                  for (const novel of result.changed) books.put(novel);
              } catch (error) { failure = error; tx.abort(); }
          };
          categoryRequest.onsuccess = apply;
          novelRequest.onsuccess = apply;
          tx.oncomplete = () => resolve();
          tx.onerror = tx.onabort = () => reject(failure || tx.error || new Error('书库分类保存失败'));
      });
  },

  getVRNovelSummaries: async (): Promise<import('../types').VRWorldNovelSummary[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_VR_NOVELS)) return [];
      return readLocalCursor<import('../types').VRWorldNovelSummary>(db, STORE_VR_NOVELS, {
          map: (book: VRWorldNovel) => {
              if (!book || !Array.isArray(book.segments)) throw new Error('书库中有无法读取的旧书目，请保留备份后重试');
              const { segments, ...metadata } = book;
              return { ...metadata, segmentCount: segments.length };
          },
      });
  },

  getVRNovel: async (id: string): Promise<VRWorldNovel | undefined> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_VR_NOVELS, 'readonly');
          const request = tx.objectStore(STORE_VR_NOVELS).get(id);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
          tx.onabort = () => reject(tx.error || new Error('书籍读取中断'));
      });
  },

  getVRNovels: async (): Promise<VRWorldNovel[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_VR_NOVELS)) return [];
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_VR_NOVELS, 'readonly');
          const request = transaction.objectStore(STORE_VR_NOVELS).getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  saveVRNovel: async (novel: VRWorldNovel): Promise<void> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_VR_NOVELS, 'readwrite');
          transaction.objectStore(STORE_VR_NOVELS).put(novel);
          transaction.oncomplete = () => resolve();
          transaction.onerror = transaction.onabort = () => reject(transaction.error || new Error('书籍保存失败'));
      });
  },

  deleteVRNovel: async (id: string): Promise<void> => {
      const db = await openDB();
      // 删书时连带删掉这本书的全部批注
      const annIds: string[] = await new Promise((resolve) => {
          if (!db.objectStoreNames.contains(STORE_VR_ANNOTATIONS)) return resolve([]);
          const tx = db.transaction(STORE_VR_ANNOTATIONS, 'readonly');
          const idx = tx.objectStore(STORE_VR_ANNOTATIONS).index('novelId');
          const req = idx.getAll(id);
          req.onsuccess = () => resolve((req.result || []).map((a: VRNovelAnnotation) => a.id));
          req.onerror = () => resolve([]);
      });
      const tx = db.transaction([STORE_VR_NOVELS, STORE_VR_ANNOTATIONS], 'readwrite');
      tx.objectStore(STORE_VR_NOVELS).delete(id);
      const annStore = tx.objectStore(STORE_VR_ANNOTATIONS);
      for (const aid of annIds) annStore.delete(aid);
      return transactionDone(tx, 'deleteVRNovel');
  },

  // --- VR World 小说批注 ---
  restoreVRLibraryCardSources: async (id: number, charId: string): Promise<{ message?: Message; restored: boolean }> => {
      const db = await openDB();
      const tx = db.transaction([STORE_MESSAGES, STORE_VR_NOVELS, STORE_VR_ANNOTATIONS], 'readwrite');
      const store = tx.objectStore(STORE_MESSAGES);
      const request = store.get(id);
      const result: { message?: Message; restored: boolean } = { restored: false };
      request.onsuccess = () => {
          const card = request.result as Message | undefined;
          if (!isLibraryVRCard(card) || card.charId !== charId || card.role !== 'assistant' || card.groupId) return;
          if (card.metadata.readingTotalSegments !== undefined) { result.message = card; return; }
          const book = tx.objectStore(STORE_VR_NOVELS).get(card.metadata.novelId!);
          book.onsuccess = () => {
              if (!book.result) return;
              const notes = tx.objectStore(STORE_VR_ANNOTATIONS).index('novelId').getAll(card.metadata.novelId!);
              notes.onsuccess = () => {
                  const updated = restoreLibraryCardSources(card, book.result, notes.result);
                  if (updated) { store.put(updated); result.message = updated; result.restored = true; }
              };
          };
      };
      await transactionDone(tx, 'restoreVRLibraryCardSources');
      return result;
  },

  getVRAnnotations: async (novelId?: string): Promise<VRNovelAnnotation[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_VR_ANNOTATIONS)) return [];
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_VR_ANNOTATIONS, 'readonly');
          const store = transaction.objectStore(STORE_VR_ANNOTATIONS);
          const request = novelId ? store.index('novelId').getAll(novelId) : store.getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  saveVRAnnotation: async (annotation: VRNovelAnnotation): Promise<void> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_VR_ANNOTATIONS, 'readwrite');
          transaction.objectStore(STORE_VR_ANNOTATIONS).put(annotation);
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error || new Error('批注保存失败'));
      });
  },

  deleteVRAnnotation: async (id: string): Promise<void> => {
      await DB.editVRAnnotation(id, null);
  },

  /** 编辑或删除书内单条批注，并同步对应读书动态卡片的摘要与悬空回应引用。 */
  editVRAnnotation: async (id: string, content: string | null): Promise<void> => {
      const cleaned = content === null ? null : stripLeakedAttrs(content).trim();
      if (cleaned !== null && !cleaned) throw new Error('批注内容不能为空');
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_VR_ANNOTATIONS)) return;
      let touchedNovelId: string | undefined;
      await new Promise<void>((resolve, reject) => {
          const hasMsgStore = db.objectStoreNames.contains(STORE_MESSAGES);
          const tx = db.transaction(
              hasMsgStore ? [STORE_VR_ANNOTATIONS, STORE_MESSAGES] : [STORE_VR_ANNOTATIONS],
              'readwrite',
          );
          const annStore = tx.objectStore(STORE_VR_ANNOTATIONS);
          const msgStore = hasMsgStore ? tx.objectStore(STORE_MESSAGES) : null;
          const getReq = annStore.get(id);
          getReq.onsuccess = () => {
              const before = getReq.result as VRNovelAnnotation | undefined;
              if (!before) return;
              touchedNovelId = before.novelId;
              if (cleaned === null) {
                  annStore.delete(id);
                  const novelAnnsReq = annStore.index('novelId').getAll(before.novelId);
                  novelAnnsReq.onsuccess = () => {
                      const all = (novelAnnsReq.result || []) as VRNovelAnnotation[];
                      for (const item of stripDanglingAnnotationTargets(all, new Set([id]))) {
                          annStore.put(item);
                      }
                  };
              } else {
                  annStore.put({ ...before, content: cleaned });
              }

              if (msgStore && msgStore.indexNames.contains('charId_type')) {
                  const cardsReq = msgStore.index('charId_type').getAll(IDBKeyRange.only([before.authorId, 'vr_card']));
                  cardsReq.onsuccess = () => {
                      for (const card of (cardsReq.result || []) as Message[]) {
                          const updatedCard = syncAnnotationToLibraryCard(card, before, cleaned);
                          if (updatedCard) msgStore.put(updatedCard);
                      }
                  };
              }
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || new Error('批注保存失败'));
          tx.onabort = () => reject(tx.error || new Error('批注保存已取消'));
      });
      if (touchedNovelId && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent(VR_ANNOTATIONS_UPDATED, {
              detail: { novelIds: [touchedNovelId], annotationId: id },
          }));
      }
  },

  // --- 捏脸系统自定义部件 ---
  getCustomCreatorParts: async (): Promise<CustomCreatorPart[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_CC_PARTS)) return [];
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_CC_PARTS, 'readonly');
          const request = transaction.objectStore(STORE_CC_PARTS).getAll();
          request.onsuccess = () => resolve((request.result || []).sort((a: CustomCreatorPart, b: CustomCreatorPart) => a.createdAt - b.createdAt));
          request.onerror = () => reject(request.error);
      });
  },

  saveCustomCreatorPart: async (part: CustomCreatorPart): Promise<void> => {
      const db = await openDB();
      // 同 saveAsset：等事务落盘并把失败抛出去，配额不足时不再静默丢部件。
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_CC_PARTS, 'readwrite');
          transaction.objectStore(STORE_CC_PARTS).put(part);
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error || new Error('saveCustomCreatorPart transaction aborted'));
      });
  },

  deleteCustomCreatorPart: async (id: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_CC_PARTS, 'readwrite');
      transaction.objectStore(STORE_CC_PARTS).delete(id);
      return transactionDone(transaction, 'deleteCustomCreatorPart');
  },

  // --- 听歌房共享状态（单例 id='state'） ---
  getVRMusicRoom: async (): Promise<VRMusicRoomState | null> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_VR_MUSIC)) return null;
      return new Promise((resolve) => {
          const transaction = db.transaction(STORE_VR_MUSIC, 'readonly');
          const request = transaction.objectStore(STORE_VR_MUSIC).get('state');
          request.onsuccess = () => resolve(request.result || null);
          request.onerror = () => resolve(null);
      });
  },

  saveVRMusicRoom: async (state: VRMusicRoomState): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_VR_MUSIC, 'readwrite');
      transaction.objectStore(STORE_VR_MUSIC).put({ ...state, id: 'state' });
      return transactionDone(transaction, 'saveVRMusicRoom');
  },

  // --- 留言簿共享状态（单例 id='board'） ---
  getVRGuestbook: async (): Promise<VRGuestbookState | null> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_VR_GUESTBOOK)) return null;
      return new Promise((resolve) => {
          const transaction = db.transaction(STORE_VR_GUESTBOOK, 'readonly');
          const request = transaction.objectStore(STORE_VR_GUESTBOOK).get('board');
          request.onsuccess = () => resolve(request.result || null);
          request.onerror = () => resolve(null);
      });
  },

  saveVRGuestbook: async (state: VRGuestbookState): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_VR_GUESTBOOK, 'readwrite');
      // 不限存储条数：留言墙已支持每 50 条翻页，旧留言全部保留可翻看
      const messages = state.messages || [];
      transaction.objectStore(STORE_VR_GUESTBOOK).put({ ...state, id: 'board', messages });
      return transactionDone(transaction, 'saveVRGuestbook');
  },

  /** Atomic append: concurrent visitors and system announcements cannot replace each other. */
  appendVRGuestbookMessages: async (messages: VRGuestbookState['messages']): Promise<void> => {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_VR_GUESTBOOK, 'readwrite');
      const store = tx.objectStore(STORE_VR_GUESTBOOK);
      const request = store.get('board');
      request.onsuccess = () => {
        const board: VRGuestbookState = request.result || { id: 'board', messages: [], updatedAt: 0 };
        const ids = new Set(board.messages.map(m => m.id));
        const fresh = messages.filter(m => { if (ids.has(m.id)) return false; ids.add(m.id); return true; });
        if (fresh.length) store.put({ ...board, messages: [...board.messages, ...fresh], updatedAt: Date.now() });
      };
      tx.oncomplete = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event('vr-guestbook-updated')); resolve(); };
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('留言未能保存'));
    });
  },

  clearVRGuestbook: async (): Promise<void> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_VR_GUESTBOOK)) return;
      const transaction = db.transaction(STORE_VR_GUESTBOOK, 'readwrite');
      transaction.objectStore(STORE_VR_GUESTBOOK).put({ id: 'board', messages: [], updatedAt: Date.now() });
      return transactionDone(transaction, 'clearVRGuestbook');
  },

  /** Edit/delete against the latest board, without replacing concurrent posts. */
  editVRGuestbookMessage: async (id: string, content: string | null): Promise<void> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_VR_GUESTBOOK, 'readwrite');
          const store = tx.objectStore(STORE_VR_GUESTBOOK);
          const request = store.get('board');
          request.onsuccess = () => {
              const board = request.result as VRGuestbookState | undefined;
              if (!board) return;
              const messages = content === null
                  ? board.messages.filter(m => m.id !== id)
                  : board.messages.map(m => m.id === id ? { ...m, content } : m);
              store.put({ ...board, messages, updatedAt: Date.now() });
          };
          tx.oncomplete = () => {
              if (typeof window !== 'undefined') window.dispatchEvent(new Event('vr-guestbook-updated'));
              resolve();
          };
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
      });
  },

  // --- 剧院·投稿剧本库 ---
  getVRScripts: async (): Promise<VRScript[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_VR_SCRIPTS)) return [];
      return new Promise((resolve) => {
          const request = db.transaction(STORE_VR_SCRIPTS, 'readonly').objectStore(STORE_VR_SCRIPTS).getAll();
          request.onsuccess = () => resolve((request.result || []).sort((a: VRScript, b: VRScript) => b.createdAt - a.createdAt));
          request.onerror = () => resolve([]);
      });
  },
  saveVRScript: async (script: VRScript): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction(STORE_VR_SCRIPTS, 'readwrite');
      tx.objectStore(STORE_VR_SCRIPTS).put(script);
      return transactionDone(tx, 'saveVRScript');
  },
  updateVRScript: (id: string, update: (current: VRScript) => VRScript | null): Promise<VRScript | null> =>
      updateStoredRow<VRScript>(STORE_VR_SCRIPTS, id, update, 'updateVRScript'),
  deleteVRScript: async (id: string): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction(STORE_VR_SCRIPTS, 'readwrite');
      tx.objectStore(STORE_VR_SCRIPTS).delete(id);
      return transactionDone(tx, 'deleteVRScript');
  },

  // --- 剧院·历史舞台剧 ---
  getVRStagedPlays: async (): Promise<VRStagedPlay[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_VR_PLAYS)) return [];
      return new Promise((resolve) => {
          const request = db.transaction(STORE_VR_PLAYS, 'readonly').objectStore(STORE_VR_PLAYS).getAll();
          request.onsuccess = () => resolve((request.result || []).sort((a: VRStagedPlay, b: VRStagedPlay) => b.createdAt - a.createdAt));
          request.onerror = () => resolve([]);
      });
  },
  saveVRStagedPlay: async (play: VRStagedPlay): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction(STORE_VR_PLAYS, 'readwrite');
      tx.objectStore(STORE_VR_PLAYS).put(play);
      return transactionDone(tx, 'saveVRStagedPlay');
  },
  deleteVRStagedPlay: async (id: string): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction(STORE_VR_PLAYS, 'readwrite');
      tx.objectStore(STORE_VR_PLAYS).delete(id);
      return transactionDone(tx, 'deleteVRStagedPlay');
  },

  // --- 剧院·用户自定义写作风格预设 ---
  getVRPresets: async (): Promise<any[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_VR_PRESETS)) return [];
      return new Promise((resolve) => {
          const request = db.transaction(STORE_VR_PRESETS, 'readonly').objectStore(STORE_VR_PRESETS).getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => resolve([]);
      });
  },
  saveVRPreset: async (preset: { key: string; name: string; prompt: string; blurb?: string }): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction(STORE_VR_PRESETS, 'readwrite');
      tx.objectStore(STORE_VR_PRESETS).put(preset);
      return transactionDone(tx, 'saveVRPreset');
  },
  deleteVRPreset: async (key: string): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction(STORE_VR_PRESETS, 'readwrite');
      tx.objectStore(STORE_VR_PRESETS).delete(key);
      return transactionDone(tx, 'deleteVRPreset');
  },

  // --- 邮局信件 ---
  getVRLetters: async (): Promise<VRLetter[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_VR_LETTERS)) return [];
      const letters = await readLocalCursor<VRLetter>(db, STORE_VR_LETTERS);
      return letters.sort((a, b) => b.createdAt - a.createdAt);
  },

  saveVRLetter: async (letter: VRLetter): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_VR_LETTERS, 'readwrite');
      transaction.objectStore(STORE_VR_LETTERS).put(letter);
      return transactionDone(transaction, 'saveVRLetter');
  },

  updateVRLetter: (id: string, update: (current: VRLetter) => VRLetter | null): Promise<VRLetter | null> =>
      updateStoredRow<VRLetter>(STORE_VR_LETTERS, id, update, 'updateVRLetter'),

  saveVRLetters: async (letters: VRLetter[]): Promise<void> => {
      if (letters.length === 0) return;
      const db = await openDB();
      const transaction = db.transaction(STORE_VR_LETTERS, 'readwrite');
      const store = transaction.objectStore(STORE_VR_LETTERS);
      for (const l of letters) store.put(l);
      return new Promise((resolve, reject) => {
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
      });
  },

  deleteVRLetter: async (id: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_VR_LETTERS, 'readwrite');
      transaction.objectStore(STORE_VR_LETTERS).delete(id);
      return transactionDone(transaction, 'deleteVRLetter');
  },

  // --- 家园（世界定义 + 演绎历史）---
  getWorlds: async (): Promise<WorldProfile[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_WORLDS)) return [];
      return new Promise((resolve, reject) => {
          const request = db.transaction(STORE_WORLDS, 'readonly').objectStore(STORE_WORLDS).getAll();
          request.onsuccess = () => resolve((request.result || []).map(normalizeWorldRelationships).sort((a: WorldProfile, b: WorldProfile) => b.updatedAt - a.updatedAt));
          request.onerror = () => reject(request.error);
      });
  },

  getWorld: async (id: string): Promise<WorldProfile | null> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_WORLDS)) return null;
      return new Promise((resolve, reject) => {
          const request = db.transaction(STORE_WORLDS, 'readonly').objectStore(STORE_WORLDS).get(id);
          request.onsuccess = () => resolve(request.result ? normalizeWorldRelationships(request.result) : null);
          request.onerror = () => reject(request.error);
      });
  },

  saveWorld: async (world: WorldProfile): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction(STORE_WORLDS, 'readwrite');
      tx.objectStore(STORE_WORLDS).put(world);
      return new Promise((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
      });
  },

  /** Apply UI changes against the latest persisted world without rolling back engine progress. */
  updateWorld: async (id: string, patch: Partial<WorldProfile> | ((current: WorldProfile) => Partial<WorldProfile>)): Promise<void> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_WORLDS, 'readwrite');
          const store = tx.objectStore(STORE_WORLDS);
          const request = store.get(id);
          request.onsuccess = () => {
              if (!request.result) return;
              const current = request.result as WorldProfile;
              store.put({ ...current, ...(typeof patch === 'function' ? patch(current) : patch), id });
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
      });
  },

  deleteWorld: async (id: string): Promise<void> => {
      const db = await openDB();
      // 连带删掉该世界的全部演绎历史
      const tx = db.transaction([STORE_WORLDS, STORE_WORLD_EPISODES], 'readwrite');
      tx.objectStore(STORE_WORLDS).delete(id);
      const epStore = tx.objectStore(STORE_WORLD_EPISODES);
      const cursorReq = epStore.index('worldId').openCursor(IDBKeyRange.only(id));
      cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (cursor) { cursor.delete(); cursor.continue(); }
      };
      return new Promise((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
      });
  },

  getWorldEpisodes: async (worldId: string, limit: number = 30): Promise<WorldEpisode[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_WORLD_EPISODES)) return [];
      return new Promise((resolve, reject) => {
          const index = db.transaction(STORE_WORLD_EPISODES, 'readonly').objectStore(STORE_WORLD_EPISODES).index('worldId');
          const request = index.getAll(IDBKeyRange.only(worldId));
          request.onsuccess = () => {
              const all = orderWorldEpisodes(request.result || []);
              resolve(all.slice(0, limit));
          };
          request.onerror = () => reject(request.error);
      });
  },

  /**
   * 演绎进度与界面编辑共用的写回：同一事务里读最新的世界和这段纪事，交给 apply 原地修改世界并返回纪事。
   * 世界已删除或 apply 返回 null 时两边都不写，返回 null。
   */
  commitWorldEpisode: async (
      worldId: string, episodeId: string,
      apply: (world: WorldProfile, episode: WorldEpisode | undefined) => WorldEpisode | null,
  ): Promise<{ world: WorldProfile; episode: WorldEpisode } | null> => {
      const db = await openDB();
      const tx = db.transaction([STORE_WORLDS, STORE_WORLD_EPISODES], 'readwrite');
      const worlds = tx.objectStore(STORE_WORLDS);
      const episodes = tx.objectStore(STORE_WORLD_EPISODES);
      let committed: { world: WorldProfile; episode: WorldEpisode } | null = null;
      let failure: unknown;
      const worldRequest = worlds.get(worldId);
      const episodeRequest = episodes.get(episodeId);
      episodeRequest.onsuccess = () => {
          if (!worldRequest.result) return;
          try {
              const world = normalizeWorldRelationships(worldRequest.result);
              const episode = apply(world, episodeRequest.result);
              if (!episode) return;
              const { observationNumber: _displayOnly, ...stored } = episode;
              worlds.put(world);
              episodes.put(stored);
              committed = { world, episode };
          } catch (error) {
              failure = error;
              tx.abort();
          }
      };
      await transactionDone(tx, 'commitWorldEpisode').catch(error => { throw failure ?? error; });
      return committed;
  },

  /** 重演的正文与副作用同事务提交；请求期间的世界编辑不被旧快照覆盖。 */
  replaceWorldBeat: async (
      world: WorldProfile, episode: WorldEpisode, charId: string,
      card: { content: string; metadata: Message['metadata']; insertIfMissing: boolean },
      expectedWorld: WorldProfile, expectedEpisode: WorldEpisode,
      consumedDirectiveId?: string,
  ): Promise<void> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const tx = db.transaction([STORE_WORLDS, STORE_WORLD_EPISODES, STORE_MESSAGES], 'readwrite');
          const worlds = tx.objectStore(STORE_WORLDS);
          const episodes = tx.objectStore(STORE_WORLD_EPISODES);
          const messages = tx.objectStore(STORE_MESSAGES);
          let failure: Error | undefined;
          const abort = () => { failure = new Error('重演期间家园记录已变化，请重新重演'); tx.abort(); };
          const request = worlds.get(world.id);
          request.onsuccess = () => {
              const current = request.result as WorldProfile | undefined;
              const fields = ['storyClock', 'threads', 'seeds', 'relationships', 'feedReactions'] as const;
              if (!current || fields.some(key => JSON.stringify(current[key]) !== JSON.stringify(expectedWorld[key]))) { abort(); return; }
              worlds.put({ ...current, threads: world.threads, seeds: world.seeds, relationships: world.relationships, feedReactions: world.feedReactions,
                  ...(consumedDirectiveId ? { directives: (current.directives || []).filter(d => d.id !== consumedDirectiveId) } : {}), updatedAt: Date.now() });
          };
          const epRequest = episodes.get(episode.id);
          epRequest.onsuccess = () => {
              if (!epRequest.result || JSON.stringify(epRequest.result.beats) !== JSON.stringify(expectedEpisode.beats)) { abort(); return; }
              const { observationNumber: _display, ...stored } = episode;
              episodes.put(stored);
          };
          let found = false;
          const cursorRequest = messages.index('charId').openCursor(IDBKeyRange.only(charId));
          cursorRequest.onsuccess = () => {
              const cursor = cursorRequest.result;
              if (cursor) {
                  const message = cursor.value as Message;
                  const meta = message.metadata as any;
                  if (message.type === 'world_card' && meta?.worldId === world.id && meta.round === episode.round && meta.storyTime === episode.storyTime) {
                      found = true;
                      cursor.update({ ...message, content: card.content, metadata: card.metadata });
                  }
                  cursor.continue();
              } else if (!found && card.insertIfMissing) {
                  messages.add({ charId, role: 'assistant', type: 'world_card', content: card.content, metadata: card.metadata, timestamp: Date.now() });
              }
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(failure || tx.error);
          tx.onabort = () => reject(failure || tx.error || new Error('重演保存失败'));
      });
  },

  saveWorldEpisode: async (episode: WorldEpisode): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction(STORE_WORLD_EPISODES, 'readwrite');
      const { observationNumber: _displayOnly, ...stored } = episode;
      tx.objectStore(STORE_WORLD_EPISODES).put(stored);
      return new Promise((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
      });
  },

  // --- 彼方独立 API + 调用记录（vr_settings 单例 store）---
  getVRApiConfig: async (): Promise<any | null> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_VR_SETTINGS)) return null;
      return new Promise((resolve) => {
          const tx = db.transaction(STORE_VR_SETTINGS, 'readonly');
          const req = tx.objectStore(STORE_VR_SETTINGS).get('api');
          req.onsuccess = () => resolve(req.result?.config ?? null);
          req.onerror = () => resolve(null);
      });
  },

  saveVRApiConfig: async (config: any | null): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction(STORE_VR_SETTINGS, 'readwrite');
      tx.objectStore(STORE_VR_SETTINGS).put({ id: 'api', config: config ?? null });
      return transactionDone(tx, 'saveVRApiConfig');
  },

  getVRApiLog: async (): Promise<any[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_VR_SETTINGS)) return [];
      return new Promise((resolve) => {
          const tx = db.transaction(STORE_VR_SETTINGS, 'readonly');
          const req = tx.objectStore(STORE_VR_SETTINGS).get('apilog');
          req.onsuccess = () => resolve(req.result?.entries ?? []);
          req.onerror = () => resolve([]);
      });
  },

  setVRApiLog: async (entries: any[]): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction(STORE_VR_SETTINGS, 'readwrite');
      tx.objectStore(STORE_VR_SETTINGS).put({ id: 'apilog', entries: (entries || []).slice(0, 120) });
      return transactionDone(tx, 'setVRApiLog');
  },

  appendVRApiLog: async (entry: any): Promise<void> => {
      const db = await openDB();
      const read = (): Promise<any[]> => new Promise((resolve) => {
          const tx = db.transaction(STORE_VR_SETTINGS, 'readonly');
          const req = tx.objectStore(STORE_VR_SETTINGS).get('apilog');
          req.onsuccess = () => resolve(req.result?.entries ?? []);
          req.onerror = () => resolve([]);
      });
      const cur = await read();
      cur.unshift(entry);
      const tx = db.transaction(STORE_VR_SETTINGS, 'readwrite');
      tx.objectStore(STORE_VR_SETTINGS).put({ id: 'apilog', entries: cur.slice(0, 120) });
      return transactionDone(tx, 'appendVRApiLog');
  },

  clearVRApiLog: async (): Promise<void> => {
      const db = await openDB();
      const tx = db.transaction(STORE_VR_SETTINGS, 'readwrite');
      tx.objectStore(STORE_VR_SETTINGS).put({ id: 'apilog', entries: [] });
      return transactionDone(tx, 'clearVRApiLog');
  },

  // --- 全局 API 调用记录（api_call_log：一次调用一行，主键 = 调用 id）---
  // 写一次调用只读写这一行；过期和超量在同一个写入事务里按 usageDigest 索引剪掉。
  /** 近 5 天的记录，新的在前；offset / limit 用于分页，只读这一页的行。 */
  getApiCallLog: async (offset = 0, limit = API_CALL_LOG_MAX_ENTRIES): Promise<any[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_API_CALL_LOG)) return [];
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_API_CALL_LOG, 'readonly');
          const store = tx.objectStore(STORE_API_CALL_LOG);
          const rows: any[] = [];
          const keys = store.index(API_CALL_DIGEST_INDEX).openKeyCursor(IDBKeyRange.lowerBound([Date.now() - API_CALL_LOG_MAX_AGE_MS]), 'prev');
          let skipped = offset <= 0;
          let requested = 0;
          keys.onsuccess = () => {
              const cursor = keys.result;
              if (cursor && !skipped) { skipped = true; cursor.advance(offset); return; }
              if (!cursor || requested++ >= limit) return;
              // 同一事务里的请求按发出顺序完成，结果顺序就是游标顺序
              store.get(cursor.primaryKey).onsuccess = (event) => { const row = (event.target as IDBRequest).result; if (row) rows.push(row); };
              cursor.continue();
          };
          tx.oncomplete = () => resolve(rows);
          tx.onerror = () => reject(tx.error || new Error('getApiCallLog failed'));
          tx.onabort = () => reject(tx.error || new Error('getApiCallLog aborted'));
      });
  },

  /** 近 5 天全部记录的条数与 Token 合计，只读索引键。 */
  getApiCallLogSummary: async (): Promise<{ count: number; totalTokens: number; promptTokens: number; completionTokens: number; modelMismatch: boolean }> => {
      const summary = { count: 0, totalTokens: 0, promptTokens: 0, completionTokens: 0, modelMismatch: false };
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_API_CALL_LOG)) return summary;
      return new Promise((resolve, reject) => {
          const request = db.transaction(STORE_API_CALL_LOG, 'readonly').objectStore(STORE_API_CALL_LOG)
              .index(API_CALL_DIGEST_INDEX).openKeyCursor(IDBKeyRange.lowerBound([Date.now() - API_CALL_LOG_MAX_AGE_MS]));
          request.onsuccess = () => {
              const cursor = request.result;
              if (!cursor) { resolve(summary); return; }
              const [, , , , total, prompt, completion, mismatch] = cursor.key as ApiCallUsageDigest;
              summary.count += 1;
              summary.totalTokens += total;
              summary.promptTokens += prompt;
              summary.completionTokens += completion;
              summary.modelMismatch ||= mismatch === 1;
              cursor.continue();
          };
          request.onerror = () => reject(request.error);
      });
  },

  /** 同 id 合并：后到的一笔只补非空字段，云端已拆分的逐次记录不被迟到的整轮笔覆盖。 */
  appendApiCallLog: async (entry: any): Promise<void> => {
      if (!entry?.id) return;
      return writeApiCallLog('appendApiCallLog', store => {
          const request = store.get(entry.id);
          request.onsuccess = () => {
              const existing = request.result;
              if (!existing) { putApiCallRow(store, entry); return; }
              // A delayed pending/legacy aggregate must not overwrite an already split model call.
              const metadataKeys = ['appId', 'appName', 'charId', 'charName', 'model', 'baseUrl', 'presetName', 'promptBreakdown'];
              const defined = Object.fromEntries(Object.entries(entry).filter(([key, value]) =>
                  value !== undefined && (existing.cloudCallIndex == null || entry.cloudCallIndex != null || metadataKeys.includes(key))));
              putApiCallRow(store, { ...existing, ...defined, id: existing.id });
              if (existing.cloudCallIndex === 1 && entry.cloudCallIndex == null) {
                  // Pending registration can finish after a very fast cloud response. Its local API
                  // attribution belongs to every request, but the captured input belongs only to #1.
                  const { promptBreakdown: _firstInput, ...attribution } = defined;
                  const siblings = store.openCursor(IDBKeyRange.bound(`${existing.id}:call:`, `${existing.id}:call:\uffff`));
                  siblings.onsuccess = () => {
                      const cursor = siblings.result;
                      if (!cursor) return;
                      putApiCallRow(store, { ...cursor.value, ...attribution });
                      cursor.continue();
                  };
              }
          };
      });
  },

  /** 云端一轮回来后用实际的逐次请求整行替换挂起记录：同一事务里读母行、逐行写。 */
  replaceApiCallRows: async (parentId: string, build: (parent: any | undefined) => any[]): Promise<void> => {
      return writeApiCallLog('replaceApiCallRows', store => {
          const request = store.get(parentId);
          request.onsuccess = () => { for (const row of build(request.result)) putApiCallRow(store, row); };
      });
  },

  /** 抓包行 'one-shot-capture' 不在索引里，清空调用记录时留着。 */
  clearApiCallLog: async (): Promise<void> => {
      return writeApiCallLog('clearApiCallLog', store => {
          const keys = store.index(API_CALL_DIGEST_INDEX).openKeyCursor();
          keys.onsuccess = () => {
              const cursor = keys.result;
              if (!cursor) return;
              store.delete(cursor.primaryKey);
              cursor.continue();
          };
      });
  },

  // --- 下一次 LLM 请求完整抓包（同 store 独立单例，永远只保留一份）---
  getApiRequestCapture: async (): Promise<any | null> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_API_CALL_LOG)) return null;
      return new Promise((resolve) => {
          const tx = db.transaction(STORE_API_CALL_LOG, 'readonly');
          const req = tx.objectStore(STORE_API_CALL_LOG).get('one-shot-capture');
          req.onsuccess = () => resolve(req.result?.capture ?? null);
          req.onerror = () => resolve(null);
      });
  },

  saveApiRequestCapture: async (capture: any): Promise<void> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_API_CALL_LOG)) return;
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_API_CALL_LOG, 'readwrite');
          tx.objectStore(STORE_API_CALL_LOG).put({ id: 'one-shot-capture', capture });
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || new Error('saveApiRequestCapture transaction failed'));
          tx.onabort = () => reject(tx.error || new Error('saveApiRequestCapture transaction aborted'));
      });
  },

  patchApiRequestCapture: async (captureId: string, patch: Record<string, unknown>): Promise<boolean> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_API_CALL_LOG)) return false;
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_API_CALL_LOG, 'readwrite');
          const store = tx.objectStore(STORE_API_CALL_LOG);
          const req = store.get('one-shot-capture');
          let updated = false;
          req.onsuccess = () => {
              const current = req.result?.capture;
              if (!current || current.id !== captureId) return;
              store.put({ id: 'one-shot-capture', capture: { ...current, ...patch } });
              updated = true;
          };
          req.onerror = () => reject(req.error || new Error('patchApiRequestCapture read failed'));
          tx.oncomplete = () => resolve(updated);
          tx.onerror = () => reject(tx.error || new Error('patchApiRequestCapture transaction failed'));
          tx.onabort = () => reject(tx.error || new Error('patchApiRequestCapture transaction aborted'));
      });
  },

  clearApiRequestCapture: async (): Promise<void> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_API_CALL_LOG)) return;
      return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_API_CALL_LOG, 'readwrite');
          tx.objectStore(STORE_API_CALL_LOG).delete('one-shot-capture');
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || new Error('clearApiRequestCapture transaction failed'));
          tx.onabort = () => reject(tx.error || new Error('clearApiRequestCapture transaction aborted'));
      });
  },

  // 导入备份用：直接写回一条 vr_settings 原始记录（{id, ...}）。
  saveVRSettingRecord: async (record: any): Promise<void> => {
      if (!record || !record.id) return;
      if (record.id === MARKET_RECORD_ID) {
          await updateMarketRaw(() => record.raw);
          return;
      }
      const db = await openDB();
      const tx = db.transaction(STORE_VR_SETTINGS, 'readwrite');
      tx.objectStore(STORE_VR_SETTINGS).put(record);
      return transactionDone(tx, 'saveVRSettingRecord');
  },

  // --- BANK / PET APP LOGIC ---
  getBankState: async (): Promise<BankFullState | null> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          if (!db.objectStoreNames.contains(STORE_BANK_DATA)) { resolve(null); return; }
          const transaction = db.transaction(STORE_BANK_DATA, 'readonly');
          const store = transaction.objectStore(STORE_BANK_DATA);
          const req = store.get('main_state');
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => reject(req.error);
      });
  },

  saveBankState: async (state: BankFullState): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_BANK_DATA, 'readwrite');
      // Strip dollhouse from the main state save (dollhouse is saved separately)
      const { dollhouse: _dh, ...shopWithoutDollhouse } = (state.shop || {}) as any;
      const cleanState = { ...state, shop: shopWithoutDollhouse };
      transaction.objectStore(STORE_BANK_DATA).put({ ...cleanState, id: 'main_state' });
      return new Promise((resolve, reject) => {
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
      });
  },

  // Dollhouse state saved separately (same pattern as RoomApp's per-character roomConfig)
  getBankDollhouse: async (): Promise<DollhouseState | null> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          if (!db.objectStoreNames.contains(STORE_BANK_DATA)) { resolve(null); return; }
          const transaction = db.transaction(STORE_BANK_DATA, 'readonly');
          const store = transaction.objectStore(STORE_BANK_DATA);
          const req = store.get('dollhouse_state');
          req.onsuccess = () => resolve(req.result?.data || null);
          req.onerror = () => reject(req.error);
      });
  },

  saveBankDollhouse: async (state: DollhouseState): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_BANK_DATA, 'readwrite');
      transaction.objectStore(STORE_BANK_DATA).put({ id: 'dollhouse_state', data: state });
      return new Promise((resolve, reject) => {
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
      });
  },

  getAllTransactions: async (): Promise<BankTransaction[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_BANK_TX)) return [];
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_BANK_TX, 'readonly');
          const store = transaction.objectStore(STORE_BANK_TX);
          const request = store.getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  saveTransaction: async (txData: BankTransaction): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_BANK_TX, 'readwrite');
      transaction.objectStore(STORE_BANK_TX).put(txData);
      return transactionDone(transaction, 'saveTransaction');
  },

  deleteTransaction: async (id: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_BANK_TX, 'readwrite');
      transaction.objectStore(STORE_BANK_TX).delete(id);
      return transactionDone(transaction, 'deleteTransaction');
  },

  // --- Songs (Songwriting App) ---
  getAllSongs: async (): Promise<SongSheet[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_SONGS)) return [];
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_SONGS, 'readonly');
          const store = transaction.objectStore(STORE_SONGS);
          const request = store.getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  saveSong: async (song: SongSheet): Promise<void> => {
      const db = await openDB();
      // 同 saveAsset：等事务落盘并把失败抛出去，配额不足时不再静默丢歌。
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_SONGS, 'readwrite');
          transaction.objectStore(STORE_SONGS).put(song);
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error || new Error('saveSong transaction aborted'));
      });
  },

  /** 在同一个事务里读最新值再合并；歌曲已删除时不写回，返回 undefined。 */
  updateSong: async (id: string, updates: Partial<SongSheet> | ((prev: SongSheet) => Partial<SongSheet>)): Promise<SongSheet | undefined> => {
      const db = await openDB();
      const tx = db.transaction(STORE_SONGS, 'readwrite');
      const store = tx.objectStore(STORE_SONGS);
      const request = store.get(id);
      let updated: SongSheet | undefined;
      request.onsuccess = () => {
          const current: SongSheet | undefined = request.result;
          if (!current) return;
          updated = { ...current, ...(typeof updates === 'function' ? updates(current) : updates), id, lastActiveAt: Date.now() };
          store.put(updated);
      };
      await transactionDone(tx, 'updateSong');
      return updated;
  },

  deleteSong: async (id: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_SONGS, 'readwrite');
      transaction.objectStore(STORE_SONGS).delete(id);
  },

  // --- Guidebook (攻略本) ---
  getAllGuidebookSessions: async (): Promise<GuidebookSession[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_GUIDEBOOK)) return [];
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_GUIDEBOOK, 'readonly');
          const store = transaction.objectStore(STORE_GUIDEBOOK);
          const request = store.getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  saveGuidebookSession: async (session: GuidebookSession): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_GUIDEBOOK, 'readwrite');
      transaction.objectStore(STORE_GUIDEBOOK).put(session);
      return transactionDone(transaction, 'saveGuidebookSession');
  },

  updateGuidebookSession: (id: string, update: (current: GuidebookSession) => GuidebookSession | null): Promise<GuidebookSession | null> =>
      updateStoredRow<GuidebookSession>(STORE_GUIDEBOOK, id, update, 'updateGuidebookSession'),

  deleteGuidebookSession: async (id: string): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_GUIDEBOOK, 'readwrite');
      transaction.objectStore(STORE_GUIDEBOOK).delete(id);
      return transactionDone(transaction, 'deleteGuidebookSession');
  },

  // ── LifeSim (模拟人生) ────────────────────────────────────
  getLifeSimState: async (): Promise<LifeSimState | null> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(STORE_LIFE_SIM)) return null;
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_LIFE_SIM, 'readonly');
          const request = transaction.objectStore(STORE_LIFE_SIM).get('main');
          request.onsuccess = () => resolve(request.result || null);
          request.onerror = () => reject(request.error);
      });
  },

  saveLifeSimState: async (state: LifeSimState): Promise<void> => {
      const db = await openDB();
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(STORE_LIFE_SIM, 'readwrite');
          transaction.objectStore(STORE_LIFE_SIM).put({ ...state, id: 'main' });
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
      });
  },

  updateLifeSimState: (update: (current: LifeSimState) => LifeSimState | null): Promise<LifeSimState | null> =>
      updateStoredRow<LifeSimState>(STORE_LIFE_SIM, 'main', update, 'updateLifeSimState'),

  clearLifeSimState: async (): Promise<void> => {
      const db = await openDB();
      const transaction = db.transaction(STORE_LIFE_SIM, 'readwrite');
      transaction.objectStore(STORE_LIFE_SIM).clear();
      return transactionDone(transaction, 'clearLifeSimState');
  },

  getRawStoreData: async (storeName: string): Promise<any[]> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(storeName)) return [];
      return new Promise((resolve, reject) => {
          const transaction = db.transaction(storeName, 'readonly');
          const store = transaction.objectStore(storeName);
          const request = store.getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
      });
  },

  /**
   * 在同一个只读事务中逐条消费。分片写入可以返回 Promise，完成后才继续读下一行。
   */
  streamRawStoreData: async (
      storeName: string,
      onItem: (item: any) => unknown,
      acceptKey?: (key: IDBValidKey) => boolean,
  ): Promise<void> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(storeName)) return;
      const snapshot = openBackupReadSnapshot(db, [storeName]);
      try { await snapshot.scan(storeName, onItem, acceptKey); } finally { await snapshot.close(); }
  },

  /**
   * 游标分批读整表：每攒够 batchSize 条回调一次 onBatch(batch)，回调内消费完即释放，
   * 绝不像 getRawStoreData 那样把整表一次性 getAll 进内存。导出大 store 时用它，把读取
   * 峰值从「整个 store」降到「一个 batch」。
   *
   * 实现要点——每批一个独立 readonly 事务，按主键升序续读（顺序与 getAll 完全一致）：
   * IDB 事务在控制权回到事件循环、且没有挂起请求时会自动提交关闭。onBatch 可能是 async
   * （要 await 写分片 / 让出主线程），await 必然跨过这个提交点把事务关掉，之后再 cursor
   * .continue() 就会抛 TransactionInactiveError。所以这里先在一个事务内用游标攒满一批、
   * 让事务自然关闭，await onBatch 消费完，再用 lowerBound(lastKey, true) 开下一个事务从
   * 断点续读。这是 memoryPalace/db.ts 的 scanAndMigrateLegacy 同款分批事务做法。
   *
   * ⚠ 一致性语义（接进导出前必读）：分批跨多个事务 ≠ getAll 的单事务快照。store 静止时
   * 两者结果一致；但若批次之间有并发写入，key 大于断点的新记录会被带进来、已扫过 key 上的
   * 增删改会漏掉或读到陈旧值——拼出来的可能是内部不一致的 store。getRawStoreData 的单次
   * getAll 至少是「每个 store 自带一致快照」。所以把本函数接进备份导出时，必须先保证导出
   * 期间 store 静止（暂停写入 / 加导出锁），否则要接受「活动中导出 = 尽力而为快照」并补一条
   * 批间改动的回归测试。当前备份导出仍走 getRawStoreData，未用本函数，此约束留给后续接入时兑现。
   */
  getStoreDataChunked: async (
      storeName: string,
      onBatch: (batch: any[]) => void | Promise<void>,
      batchSize = 200,
  ): Promise<void> => {
      const db = await openDB();
      if (!db.objectStoreNames.contains(storeName)) return;

      let lastKey: IDBValidKey | null = null;
      for (;;) {
          const { batch, newLastKey, done } = await new Promise<{
              batch: any[]; newLastKey: IDBValidKey | null; done: boolean;
          }>((resolve, reject) => {
              const tx = db.transaction(storeName, 'readonly');
              const store = tx.objectStore(storeName);
              const range = lastKey !== null ? IDBKeyRange.lowerBound(lastKey, true) : undefined;
              const req = store.openCursor(range);
              const collected: any[] = [];
              let bLast: IDBValidKey | null = lastKey;
              let bDone = false;
              req.onsuccess = () => {
                  const cursor = req.result;
                  if (!cursor) { bDone = true; return; } // 走到末尾
                  if (collected.length >= batchSize) return; // 攒够这批，停 continue 等事务关闭
                  collected.push(cursor.value);
                  bLast = cursor.primaryKey;
                  cursor.continue();
              };
              req.onerror = () => reject(req.error);
              tx.oncomplete = () => resolve({ batch: collected, newLastKey: bLast, done: bDone });
              tx.onerror = () => reject(tx.error || new Error('getStoreDataChunked tx failed'));
              tx.onabort = () => reject(tx.error || new Error('getStoreDataChunked tx aborted'));
          });

          if (batch.length > 0) await onBatch(batch);
          lastKey = newLastKey;
          if (done) break;
      }
  },

  exportFullData: async (
      options: { includeBackendConnection?: boolean } = {},
  ): Promise<Partial<FullBackupData>> => {
      await migrateLegacyWhiteboxPresets(DB);
      await (await import('./legacyDocumentMigration')).migrateLegacyAssetDocuments();
      await (await import('./vrWorld/vrApi')).migrateLegacyVRApi();
      const db = await openDB();
      await ensureStoryTimelineRepair(db);
      
      const getAllFromStore = (storeName: string): Promise<any[]> => {
          if (!db.objectStoreNames.contains(storeName)) {
              return Promise.resolve([]);
          }
          return new Promise((resolve) => {
              const tx = db.transaction(storeName, 'readonly');
              const store = tx.objectStore(storeName);
              const req = store.getAll();
              req.onsuccess = () => resolve(req.result || []);
              req.onerror = () => resolve([]); 
          });
      };

      const [characters, characterGroups, messages, themes, emojis, emojiCategories, assets, galleryImages, userProfiles, diaries, tasks, anniversaries, roomTodos, roomNotes, groups, journalStickers, socialPosts, courses, games, worldbooks, storyTheaters, storyTheaterPresets, storyTheaterMasks, novels, bankTx, bankData, xhsActivities, xhsOwnedPosts, xhsStockImages, songs, quizzes, guidebookSessions, scheduledMessages, lifeSimStates, handbooks, trackers, trackerEntries, hotNewsSnapshots, vrNovels, vrAnnotations, customCreatorParts, vrMusic, vrGuestbook, vrScripts, vrStagedPlays, vrPresets, vrLetters, vrSettings, worlds, worldEpisodes, lifeRecords, medPlans, lifeRecordSettings, customApps, customAppData, customAppWrites, workoutRoutines] = await Promise.all([
          getAllFromStore(STORE_CHARACTERS),
          getAllFromStore(STORE_CHAR_GROUPS),
          getAllFromStore(STORE_MESSAGES),
          getAllFromStore(STORE_THEMES),
          getAllFromStore(STORE_EMOJIS),
          getAllFromStore(STORE_EMOJI_CATEGORIES),
          getAllFromStore(STORE_ASSETS),
          getAllFromStore(STORE_GALLERY),
          getAllFromStore(STORE_USER),
          getAllFromStore(STORE_DIARIES),
          getAllFromStore(STORE_TASKS),
          getAllFromStore(STORE_ANNIVERSARIES),
          getAllFromStore(STORE_ROOM_TODOS),
          getAllFromStore(STORE_ROOM_NOTES),
          getAllFromStore(STORE_GROUPS),
          getAllFromStore(STORE_JOURNAL_STICKERS),
          getAllFromStore(STORE_SOCIAL_POSTS),
          getAllFromStore(STORE_COURSES),
          getAllFromStore(STORE_GAMES),
          getAllFromStore(STORE_WORLDBOOKS),
          getAllFromStore(STORE_STORY_THEATERS),
          getAllFromStore(STORE_STORY_THEATER_PRESETS),
          getAllFromStore(STORE_STORY_THEATER_MASKS),
          getAllFromStore(STORE_NOVELS),
          getAllFromStore(STORE_BANK_TX),
          getAllFromStore(STORE_BANK_DATA),
          getAllFromStore(STORE_XHS_ACTIVITIES),
          getAllFromStore(STORE_XHS_OWNED_POSTS),
          getAllFromStore(STORE_XHS_STOCK),
          getAllFromStore(STORE_SONGS),
          getAllFromStore(STORE_QUIZZES),
          getAllFromStore(STORE_GUIDEBOOK),
          getAllFromStore(STORE_SCHEDULED),
          getAllFromStore(STORE_LIFE_SIM),
          getAllFromStore(STORE_HANDBOOK),
          getAllFromStore(STORE_TRACKERS),
          getAllFromStore(STORE_TRACKER_ENTRIES),
          getAllFromStore(STORE_HOTNEWS),
          getAllFromStore(STORE_VR_NOVELS),
          getAllFromStore(STORE_VR_ANNOTATIONS),
          getAllFromStore(STORE_CC_PARTS),
          getAllFromStore(STORE_VR_MUSIC),
          getAllFromStore(STORE_VR_GUESTBOOK),
          getAllFromStore(STORE_VR_SCRIPTS),
          getAllFromStore(STORE_VR_PLAYS),
          getAllFromStore(STORE_VR_PRESETS),
          getAllFromStore(STORE_VR_LETTERS),
          getAllFromStore(STORE_VR_SETTINGS),
          getAllFromStore(STORE_WORLDS),
          getAllFromStore(STORE_WORLD_EPISODES),
          getAllFromStore(STORE_LIFE_RECORDS),
          getAllFromStore(STORE_MED_PLANS),
          getAllFromStore(STORE_LIFE_SETTINGS),
          getAllFromStore(STORE_CUSTOM_APPS),
          getAllFromStore(STORE_CUSTOM_APP_DATA),
          getAllFromStore(STORE_CUSTOM_APP_WRITES),
          getAllFromStore(STORE_WORKOUT_ROUTINES),
      ]);

      // Personal backups retain the whole profile, including Chibi/3D slots.
      // Sharing-card privacy filtering must not be applied to a device backup.
      const userProfile = userProfiles.length > 0 ? { ...userProfiles[0] } : undefined;
      if (userProfile) delete userProfile.id;

      const mainState = bankData.find((d: any) => d.id === 'main_state');
      const dollhouseRecord = bankData.find((d: any) => d.id === 'dollhouse_state');

      filterBackupMirror(assets.find(row => row.id === 'ls_mirror_v1'));
      return {
          characters, characterGroups, messages, customThemes: themes, savedEmojis: emojis, emojiCategories, assets: assets.map(withoutPetObservation), galleryImages, userProfile, diaries, tasks, anniversaries, roomTodos, roomNotes, groups, savedJournalStickers: journalStickers, socialPosts, courses, games, worldbooks, storyTheaters, storyTheaterPresets, storyTheaterMasks, novels,
          bankState: mainState ? { ...mainState, id: undefined } : undefined,
          bankDollhouse: dollhouseRecord?.data || undefined,
          bankTransactions: bankTx,
          xhsActivities,
          xhsOwnedPosts,
          xhsStockImages,
          songs,
          quizSessions: quizzes,
          guidebookSessions,
          scheduledMessages,
          lifeSimState: lifeSimStates[0] || null,
          handbooks,
          trackers,
          trackerEntries,
          lifeRecords,
          medPlans,
          lifeRecordSettings,
          workoutRoutines,
          hotNewsSnapshots,
          vrNovels,
          vrAnnotations,
          customCreatorParts,
          vrMusicRoom: vrMusic && vrMusic.length ? vrMusic[0] : undefined,
          vrGuestbook: vrGuestbook && vrGuestbook.length ? vrGuestbook[0] : undefined,
          vrScripts,
          vrStagedPlays,
          vrPresets,
          vrLetters,
          vrSettings,
          vrPostOffice: exportPostOfficeLocal(), // 邮局本机配置（身份/后端地址，存 localStorage）
          vrSignal: exportSignalLocal(),         // 信号坠落处本机记录（句子归属「你·角色」+ 反复用清单，存 localStorage）
          worlds,
          worldEpisodes,
          customApps,
          customAppData,
          customAppWrites,
          worldHomeLocal: exportWorldHomeLocal(), // 家园本机配置：全局 API + 文风收藏（存 localStorage）
          luckinLocal: exportLuckinLocal(),       // 瑞幸 token + 启用状态（存 localStorage）
          mcdLocal: exportMcdLocal(),             // 麦当劳 token + 启用状态（存 localStorage）
          home3DLocal: exportHome3DLocal(),
          mcpLocal: exportMcpLocal(),             // 通用 MCP 服务器配置（存 localStorage）
          amsg2GlobalConfig: await exportAmsg2GlobalConfig(options), // 主动消息 2.0 全局配置（存独立的 ActiveMsg 库；后端连接默认不带走）
          userLocationSettings: exportUserLocationSettings(),
          chatSubtitleByChar: exportSubtitleSettings(),
          beautyAuthorLocal: exportBeautyAuthorBackup(),
          beautyPreferences: exportBeautyPreferences(),
          desktopSkinLocal: await exportDesktopSkinLocal(), // 桌面皮肤：界面配色 + 看板 banner（看板图令牌解析为 data URL）
      };
  },

  importFullData: async (
      data: FullBackupData,
      options: {
          onMarketRestored?: () => void;
          /** 要求更新版本应用的自定义 App 没有恢复，参数是它们的名字。 */
          onOutdatedCustomApps?: (names: string[]) => void;
          /** 媒体包里带着图片、本机却没有对应记录的角色数。 */
          onUnmatchedMedia?: (unmatched: UnmatchedMedia) => void;
          beforeWrite?: (root: any, label: string) => Promise<void>;
          beforeWriteOnlyForLegacyPictures?: boolean;
          backupAssetSize?: (path: string) => number | undefined;
          onProgress?: (progress: {
              label: string;
              stage: 'start' | 'items' | 'done';
              sectionDone: number;
              sectionTotal: number;
              itemDone?: number;
              itemTotal?: number;
          }) => void;
          /**
           * 让备份里带的 Worker 地址 / 密钥 / 用户 id 落地。默认不落：导入者未必知道
           * 这份文件是谁的，静默连上去的话，ta 的 API 凭据和聊天上下文会写进别人那台 D1。
           */
          allowBackendConnection?: boolean;
      } = {}
  ): Promise<void> => {
      const db = await openDB();
      invalidateStoryTimelineRepair(db);
      
      const availableStores = [
          STORE_CHARACTERS, STORE_CHAR_GROUPS, STORE_MESSAGES, STORE_THEMES, STORE_EMOJIS, STORE_EMOJI_CATEGORIES,
          STORE_ASSETS, STORE_GALLERY, STORE_USER, STORE_DIARIES,
          STORE_TASKS, STORE_ANNIVERSARIES, STORE_ROOM_TODOS, STORE_ROOM_NOTES,
          STORE_GROUPS, STORE_JOURNAL_STICKERS, STORE_SOCIAL_POSTS, STORE_COURSES, STORE_GAMES, STORE_WORLDBOOKS, STORE_STORY_THEATERS, STORE_STORY_THEATER_PRESETS, STORE_STORY_THEATER_MASKS, STORE_NOVELS, STORE_SONGS,
          STORE_BANK_TX, STORE_BANK_DATA,
          STORE_XHS_ACTIVITIES, STORE_XHS_OWNED_POSTS, STORE_XHS_STOCK,
          STORE_QUIZZES,
          STORE_GUIDEBOOK,
          STORE_SCHEDULED,
          STORE_LIFE_SIM,
          STORE_DAILY_SCHEDULE,
          STORE_HANDBOOK,
          STORE_TRACKERS,
          STORE_TRACKER_ENTRIES,
          STORE_LIFE_RECORDS,
          STORE_MED_PLANS,
          STORE_LIFE_SETTINGS,
          STORE_WORKOUT_ROUTINES,
          STORE_HOTNEWS,
          STORE_VR_NOVELS, STORE_VR_ANNOTATIONS, STORE_CC_PARTS, STORE_VR_MUSIC, STORE_VR_GUESTBOOK, STORE_VR_SCRIPTS, STORE_VR_PLAYS, STORE_VR_PRESETS, STORE_VR_LETTERS, STORE_VR_SETTINGS,
          STORE_WORLDS, STORE_WORLD_EPISODES,
          'memory_nodes', 'memory_vectors', 'memory_links', 'topic_boxes', 'anticipations', 'event_boxes',
          'room_plates', 'digest_reports',
          'memory_batches', 'pixel_home_assets', 'pixel_home_layouts',
          STORE_CUSTOM_APPS, STORE_CUSTOM_APP_DATA, STORE_CUSTOM_APP_WRITES,
      ].filter(name => db.objectStoreNames.contains(name));

      const hasStore = (storeName: string) => availableStores.includes(storeName);

      const waitForTransaction = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
          tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
      });

      const withStore = async (storeName: string, writer: (store: IDBObjectStore) => void): Promise<void> => {
          if (!hasStore(storeName)) return;
          const tx = db.transaction(storeName, 'readwrite');
          try {
              writer(tx.objectStore(storeName));
          } catch (err) {
              try { tx.abort(); } catch { /* ignore */ }
              throw err;
          }
          await waitForTransaction(tx);
      };

      const getAllFromStore = async <T,>(storeName: string): Promise<T[]> => {
          if (!hasStore(storeName)) return [];
          return new Promise((resolve, reject) => {
              const tx = db.transaction(storeName, 'readonly');
              const request = tx.objectStore(storeName).getAll();
              request.onsuccess = () => resolve(request.result as T[]);
              request.onerror = () => reject(request.error || tx.error);
              tx.onerror = () => reject(tx.error || new Error('IndexedDB read failed'));
              tx.onabort = () => reject(tx.error || new Error('IndexedDB read aborted'));
          });
      };

      const mediaOnly = isMediaOnlyBackup(data);
      // Reject a broken privacy circle before writing any restored data; never silently drop protection.
      const userLocationSettings = !mediaOnly && data.userLocationSettings !== undefined
          ? validateUserLocationConfig(data.userLocationSettings) : undefined;
      // Older media archives included entire text records from assets. Recover
      // their pictures only; never roll a user's current history back with them.
      if (mediaOnly && !data.friendFeedMedia) {
          const legacy = data.friendFeed ?? (await readBackupField(data.assets))?.find(a => a.id === 'friend_feed_v1')?.data;
          if (legacy) {
              const { parseFriendFeed } = await import('./friendFeed');
              data.friendFeedMedia = collectFriendFeedMedia(parseFriendFeed(typeof legacy === 'string' ? legacy : JSON.stringify(legacy)));
          }
      }
      const plannedSections = [
          userLocationSettings !== undefined,
          !mediaOnly && data.chatSubtitleByChar !== undefined,
          data.characters !== undefined || data.mediaAssets !== undefined,
          data.characterGroups !== undefined,
          data.messages !== undefined,
          data.customThemes !== undefined,
          data.savedEmojis !== undefined,
          !mediaOnly && data.emojiCategories !== undefined,
          data.assets !== undefined,
          data.friendFeed !== undefined && !mediaOnly,
          data.activityTextAssets !== undefined && !mediaOnly,
          data.helpDeskHistory !== undefined && !mediaOnly,
          data.friendFeedMedia !== undefined,
          data.savedJournalStickers !== undefined,
          data.galleryImages !== undefined,
          data.diaries !== undefined,
          data.tasks !== undefined,
          data.anniversaries !== undefined,
          data.roomTodos !== undefined,
          data.roomNotes !== undefined,
          data.groups !== undefined,
          data.socialPosts !== undefined,
          data.courses !== undefined,
          data.games !== undefined,
          data.worldbooks !== undefined,
          data.storyTheaters !== undefined,
          data.storyTheaterPresets !== undefined,
          data.storyTheaterMasks !== undefined,
          data.novels !== undefined,
          !mediaOnly && data.songs !== undefined,
          data.quizSessions !== undefined,
          data.guidebookSessions !== undefined,
          data.scheduledMessages !== undefined,
          data.lifeSimState !== undefined,
          data.bankTransactions !== undefined,
          data.xhsActivities !== undefined,
          data.xhsOwnedPosts !== undefined,
          data.xhsStockImages !== undefined,
          data.memoryNodes !== undefined,
          data.memoryVectors !== undefined,
          data.memoryLinks !== undefined,
          data.topicBoxes !== undefined,
          data.anticipations !== undefined,
          data.eventBoxes !== undefined,
          data.roomPlates !== undefined,
          data.digestReports !== undefined,
          data.memoryBatches !== undefined,
          data.dailySchedules !== undefined,
          data.handbooks !== undefined,
          data.trackers !== undefined,
          data.trackerEntries !== undefined,
          data.lifeRecords !== undefined,
          data.medPlans !== undefined,
          data.lifeRecordSettings !== undefined,
          data.workoutRoutines !== undefined,
          data.hotNewsSnapshots !== undefined,
          data.vrNovels !== undefined,
          data.vrAnnotations !== undefined,
          data.customCreatorParts !== undefined,
          data.vrMusicRoom !== undefined,
          data.vrGuestbook !== undefined,
          data.vrScripts !== undefined,
          data.vrStagedPlays !== undefined,
          data.vrPresets !== undefined,
          data.vrLetters !== undefined,
          data.vrPostOffice !== undefined,
          data.worlds !== undefined,
          data.worldEpisodes !== undefined,
          data.worldHomeLocal !== undefined,
          data.home3DLocal !== undefined,
          data.luckinLocal !== undefined,
          data.mcdLocal !== undefined,
          data.pixelHomeAssets !== undefined,
          data.pixelHomeLayouts !== undefined,
          !mediaOnly && data.customApps !== undefined,
          !mediaOnly && data.customAppData !== undefined,
          !mediaOnly && data.customAppWrites !== undefined,
          data.customAppIcons !== undefined,
          data.trackerPhotos !== undefined,
          data.storyMaskAvatars !== undefined,
          mediaOnly && data.imagePatches !== undefined,
          data.userProfile !== undefined || (mediaOnly && data.userProfileMedia !== undefined),
          data.bankState !== undefined || data.bankDollhouse !== undefined,
      ];
      const sectionTotal = Math.max(1, plannedSections.filter(Boolean).length);
      let sectionDone = 0;

      const report = (
          label: string,
          stage: 'start' | 'items' | 'done',
          itemDone?: number,
          itemTotal?: number
      ) => {
          options.onProgress?.({
              label,
              stage,
              sectionDone,
              sectionTotal,
              itemDone,
              itemTotal,
          });
      };

      const runSection = async (
          label: string,
          present: boolean,
          work: () => Promise<void>,
          itemTotal?: number
      ) => {
          if (!present) return;
          report(label, 'start', 0, itemTotal);
          await work();
          sectionDone += 1;
          report(label, 'done', itemTotal, itemTotal);
      };

      const beforeWrite = async (root: any, label: string, restoreAssets: boolean) => {
          if (!restoreAssets || root === undefined || root === null) return;
          if (!options.beforeWrite) return;
          await options.beforeWrite(root, label);
      };

      const clearStore = async (storeName: string) => {
          await withStore(storeName, store => {
              store.clear();
          });
      };

      // 分片包里的字段先是占位，轮到这一段才读进 data，处理完照旧置空，同一时刻只有一个字段在内存里。
      const loaded = async <T,>(value: T): Promise<T> => {
          const pending = pendingBackupField(value);
          return pending ? ((data as any)[pending.field] = await pending.read()) as T : value;
      };

      /** 逐条写库的小表用：读入后先把 assets/ 路径展开回内嵌图片。 */
      const hydrated = async <T,>(value: T[], label: string): Promise<T[]> => {
          const rows = await loaded(value);
          await beforeWrite(rows, label, true);
          return rows;
      };

      const putItems = async (
          storeName: string,
          items: any[] | undefined | null,
          label: string,
          restoreAssets = true,
          previous = 0,
          reportTotal = items?.length ?? 0,
          replace = false,
      ) => {
          if (!hasStore(storeName) || !items) return;
          items = await loaded(items);
          let clearOnCommit = replace;

          // Large media can expand into data URLs. Plain tables need fewer disk commits.
          const CHUNK_SIZE = restoreAssets ? 50 : 512;
          const total = items.length;
          for (let next = 0; next < total;) {
              const i = next;
              let end = Math.min(i + CHUNK_SIZE, total);
              // 内嵌图片在包里是 assets/ 路径，写库前要展开回 data URL。按值认，不靠调用方声明这张表有没有图。
              let hydrate = restoreAssets;
              let bytes = 0;
              for (let pos = i; pos < end; pos++) {
                  // Count the expanded UTF-16 payload before opening any image.
                  const pictures = legacyPictureBytes(items[pos], path => options.backupAssetSize?.(path));
                  const size = 2 * approxRecordBytes(items[pos]) + pictures;
                  if (pos > i && bytes + size > PAGE_BYTE_BUDGET) { end = pos; break; }
                  bytes += size;
                  if (pictures) hydrate = true;
              }
              next = end;
              const chunk = items.slice(i, end).filter(Boolean);
              if (chunk.length === 0) {
                  report(label, 'items', previous + end, reportTotal);
                  continue;
              }
              await beforeWrite(chunk, label, hydrate);
              if (mediaOnly && storeName === STORE_MESSAGES) {
                  await restoreMessageMedia(db, chunk);
              } else if (mediaOnly && storeName === STORE_GALLERY) {
                  await restoreGalleryMedia(db, chunk);
              } else await writeBackupPage(db, storeName, chunk, clearOnCommit);
              clearOnCommit = false;
              if (storeName === STORE_CHARACTERS) {
                  for (const char of chunk) {
                      if (replace) await writeCharacterSafetySnapshotNow(SESSION_SPACE_ID, withoutRuntimeRecall(char), Date.now(), true);
                      else scheduleCharacterSafetySnapshot(SESSION_SPACE_ID, withoutRuntimeRecall(char));
                  }
              }
              for (let j = i; j < end; j++) {
                  (items as any[])[j] = undefined;
              }
              report(label, 'items', previous + end, reportTotal);
          }
          if (clearOnCommit) await clearStore(storeName);
      };

      const clearAndAdd = async (
          storeName: string,
          items: any[] | undefined | null,
          label: string,
          restoreAssets = true
      ) => {
          if (!hasStore(storeName) || items === undefined || items === null) return;
          const pending = pendingBackupField(items);
          const pages = pending?.pages;
          if (storeName === 'memory_nodes' || storeName === 'memory_links' || (storeName === 'memory_vectors' && pages)) {
              // A v1 JSON file is already in memory. Never put it through the generic
              // 50-row/media loop; retain its original order and duplicate-key semantics.
              const records = pages ? items : await loaded(items);
              async function* arrayPages() {
                  for (let i = 0; i < records.length; i += 1024) yield records.slice(i, i + 1024);
              }
              await restoreBackupTablePages(db, storeName, pages ? pages() : arrayPages(), pending?.orderedRows === true,
                  done => report(label, 'items', done, records.length));
              return;
          }
          if (pages) {
              const total = items.length;
              let first = true;
              let written = 0;
              for await (const page of pages()) {
                  await writeBackupPage(db, storeName, page, first, done => report(label, 'items', written + done, total));
                  first = false;
                  written += page.length;
                  report(label, 'items', written, total);
              }
              if (first) await clearStore(storeName);
              return;
          }
          items = await loaded(items); // 先读到手再清表，读失败时旧数据还在
          await putItems(storeName, items, label, restoreAssets, 0, items.length, true);
      };

      const mergeStore = async (
          storeName: string,
          items: any[] | undefined | null,
          label: string,
          restoreAssets = true
      ) => {
          if (!hasStore(storeName) || !items || items.length === 0) return;
          await putItems(storeName, items, label, restoreAssets);
      };

      const applyMediaToChar = (c: CharacterProfile, media: NonNullable<FullBackupData['mediaAssets']>[number]): CharacterProfile => {
          return {
              ...c,
              ...(c.chibiStudio?.vectorPet && {chibiStudio:{...c.chibiStudio,vectorPet:restorePetMedia(c.chibiStudio.vectorPet,media.vectorPet)}}),
              avatar: media.avatar || c.avatar,
              companionAvatar: media.companionAvatar || c.companionAvatar,
              companionTouchSettings: media.companionTouchSettings || c.companionTouchSettings,
              sprites: media.sprites || c.sprites,
              dateSkinSets: media.dateSkinSets || c.dateSkinSets,
              activeSkinSetId: media.activeSkinSetId || c.activeSkinSetId,
              customDateSprites: media.customDateSprites || c.customDateSprites,
              spriteConfig: media.spriteConfig || c.spriteConfig,
              chatBackground: media.backgrounds?.chat || c.chatBackground,
              dateBackground: media.backgrounds?.date || c.dateBackground,
              dateEntryBackground: media.backgrounds?.dateEntry ?? c.dateEntryBackground,
              roomConfig: c.roomConfig ? {
                  ...c.roomConfig,
                  wallImage: media.backgrounds?.roomWall || c.roomConfig.wallImage,
                  floorImage: media.backgrounds?.roomFloor || c.roomConfig.floorImage,
                  items: c.roomConfig.items.map(item => {
                      const img = media.roomItems?.[item.id];
                      return img ? { ...item, image: img } : item;
                  })
              } : c.roomConfig,
              ...restoreDecorationMedia(media.decoration),
          } as CharacterProfile;
      };

      const hasCharacterBackup = !mediaOnly && Array.isArray(data.characters);

      await runSection('角色资料', data.characters !== undefined || data.mediaAssets !== undefined, async () => {
          await loaded(data.characters);
          await loaded(data.mediaAssets);
          if (hasCharacterBackup && data.characters) {
              if (data.mediaAssets) {
                  await beforeWrite(data.mediaAssets, '角色媒体', true);
                  const mediaAssets = data.mediaAssets;
                  data.characters = data.characters.map(c => {
                      const media = mediaAssets.find(m => m.charId === c.id);
                      return media ? applyMediaToChar(c, media) : c;
                  });
              }
              const restoredIds = new Set<string>(data.characters.filter(Boolean).map(char => char.id));
              await clearAndAdd(STORE_CHARACTERS, data.characters, '角色资料', true);
              await deleteSpaceSafetySnapshots(SESSION_SPACE_ID, restoredIds);
          } else if (data.mediaAssets && hasStore(STORE_CHARACTERS)) {
              await beforeWrite(data.mediaAssets, '角色媒体', true);
              const mediaAssets = data.mediaAssets;
              const existingChars = await getAllFromStore<CharacterProfile>(STORE_CHARACTERS);
              const existingIds = new Set(existingChars.map(c => c.id));
              const unmatched = mediaAssets.filter(media => !existingIds.has(media.charId) && pickImages(media) !== undefined).length;
              if (unmatched) options.onUnmatchedMedia?.({ characters: unmatched, users: 0 });
              if (existingChars.length > 0) {
                  const updatedChars = existingChars.map(c => {
                      const media = mediaAssets.find(m => m.charId === c.id);
                      return media ? applyMediaToChar(c, media) : c;
                  });
                  await putItems(STORE_CHARACTERS, updatedChars, '角色资料', false);
              }
          }
          data.characters = undefined;
          data.mediaAssets = undefined;
      }, data.characters?.length || data.mediaAssets?.length || 0);

      await runSection('角色分组', data.characterGroups !== undefined, async () => {
          await mergeStore(STORE_CHAR_GROUPS, data.characterGroups, '角色分组', false);
          data.characterGroups = undefined;
      }, data.characterGroups?.length || 0);

      await runSection('聊天记录', data.messages !== undefined, async () => {
          if (!hasStore(STORE_MESSAGES)) return;
          try {
              const isPatchMode = !hasCharacterBackup;
              const total = data.messages?.length ?? 0;
              const pending = pendingBackupField(data.messages);
              const source = pending?.pages
                  ? { pages: pending.pages, orderedRows: pending.orderedRows }
                  : await openLegacyMessageRows(await loaded(data.messages) || []);
              const batches = prepareMessageBatches(source.pages(),
                  mediaOnly ? undefined : batch => beforeWrite(batch, '聊天记录', true),
                  options.beforeWriteOnlyForLegacyPictures, options.backupAssetSize);
              if (!isPatchMode) {
                  await restoreBackupTablePages(db, STORE_MESSAGES, batches, source.orderedRows === true,
                      n => report('聊天记录', 'items', n, total));
              } else {
                  let done = 0;
                  for await (const batch of batches) {
                      if (mediaOnly) await putItems(STORE_MESSAGES, batch, '聊天记录', true, done, total);
                      else await writeBackupPage(db, STORE_MESSAGES, batch);
                      done += batch.length;
                      report('聊天记录', 'items', done, total);
                  }
              }
              data.messages = undefined;
          } finally {
              // 分批导入中途失败也可能已覆盖旧记录；中途读取建立的缓存必须作废。
              invalidateStoryTimelineRepair(db);
          }
      }, data.messages?.length || 0);

      await runSection('聊天主题', data.customThemes !== undefined, async () => {
          await mergeStore(STORE_THEMES, data.customThemes, '聊天主题', true);
          data.customThemes = undefined;
      }, data.customThemes?.length || 0);
      await runSection('表情包', data.savedEmojis !== undefined, async () => {
          if (mediaOnly) {
              const rows = (await loaded(data.savedEmojis)) || [];
              await beforeWrite(rows, '表情包', true);
              await withStore(STORE_EMOJIS, store => {
                  for (const row of rows) {
                      const read = store.get(row.name);
                      read.onsuccess = () => { const next = patchEmojiOriginal(read.result,row); if (next) store.put(next); };
                  }
              });
          } else await mergeStore(STORE_EMOJIS, data.savedEmojis, '表情包', true);
          data.savedEmojis = undefined;
      }, data.savedEmojis?.length || 0);
      await runSection('表情分类', !mediaOnly && data.emojiCategories !== undefined, async () => {
          await mergeStore(STORE_EMOJI_CATEGORIES, data.emojiCategories, '表情分类', false);
          data.emojiCategories = undefined;
      }, data.emojiCategories?.length || 0);
      await runSection('系统资源', data.assets !== undefined, async () => {
          await loaded(data.assets);
          filterBackupMirror(data.assets?.find(row => row.id === 'ls_mirror_v1'));
          if (mediaOnly) {
              const history = data.assets?.find(a => a.id === HELP_HISTORY_KEY);
              if (history) await withStore(STORE_ASSETS, store => {
                  const current = store.get(HELP_HISTORY_KEY);
                  current.onsuccess = () => {
                      if (current.result) store.put({ id: HELP_HISTORY_KEY, data: restoreHelpMedia(current.result.data, history.data) });
                  };
              });
              const images = (data.assets || []).filter(a => closetPictureOwner(a.id));
              // The ZIP contains assets/* paths. Expand only one small batch, before
              // opening its transaction, without retaining decoded pictures in data.assets.
              for (let i = 0; i < images.length; i += 50) {
                  const batch = images.slice(i, i + 50).map(row => ({ ...row }));
                  await beforeWrite(batch, '系统资源', true);
                  await withStore(STORE_ASSETS, store => {
                      for (const image of batch) {
                          if (typeof image.data !== 'string' || image.data.startsWith('assets/')) continue;
                          const parent = store.get(closetPictureOwner(image.id)!);
                          parent.onsuccess = () => { if (parent.result) store.put(image); };
                      }
                  });
              }
              await mergeStore(STORE_ASSETS, (data.assets || []).filter(a => a.id !== HELP_HISTORY_KEY && !isActivityTextAsset(a.id) && !closetPictureOwner(a.id)), '系统资源', true);
          } else await clearAndAdd(STORE_ASSETS, (data.assets || []).map(withoutPetObservation), '系统资源', true);
          data.assets = undefined;
      }, data.assets?.length || 0);
      await runSection('客服咨询记录', data.helpDeskHistory !== undefined && !mediaOnly, async () => {
          await DB.saveAssetRaw(HELP_HISTORY_KEY, helpTextHistory(data.helpDeskHistory!));
      });
      await runSection('活动文字记录', data.activityTextAssets !== undefined && !mediaOnly, async () => {
          const records = (await loaded(data.activityTextAssets))!;
          // 旧版纯文字备份把字体库也放在这一节，照样收下；字体不算这一节的子集，不会因此删掉本机已有的字体。
          if (!Array.isArray(records) || records.some(a => !a || typeof a.id !== 'string'
              || !(isActivityTextAsset(a.id) || isFontLibraryAsset(a.id)) || a.id === 'friend_feed_v1' || typeof a.data !== 'string')) {
              throw new Error('活动文字备份格式不正确');
          }
          // A present section replaces its own subset, including an empty one.
          // Other assets (pictures, themes, and the separately restored feed) survive.
          await withStore(STORE_ASSETS, store => {
              const keys = store.getAllKeys();
              keys.onsuccess = () => {
                  for (const key of keys.result) if (typeof key === 'string' && key !== 'friend_feed_v1' && isActivityTextAsset(key)) store.delete(key);
                  for (const item of records) store.put(withoutPetObservation(item));
              };
          });
          data.activityTextAssets = undefined;
      });
      await runSection('好友圈', data.friendFeed !== undefined && !mediaOnly, async () => {
          const {FRIEND_FEED_KEY, parseFriendFeed} = await import('./friendFeed');
          const state = parseFriendFeed(JSON.stringify(data.friendFeed));
          await DB.saveAsset(FRIEND_FEED_KEY, JSON.stringify(state));
      });
      await runSection('哔哔图片', data.friendFeedMedia !== undefined, async () => {
          const { FRIEND_FEED_KEY, parseFriendFeed } = await import('./friendFeed');
          const current = parseFriendFeed(await DB.getAsset(FRIEND_FEED_KEY));
          const state = applyFriendFeedMedia(current, data.friendFeedMedia!);
          await DB.saveAsset(FRIEND_FEED_KEY, JSON.stringify(state));
          data.friendFeedMedia = undefined;
      });
      await runSection('聊天收藏', data.contentFavoritesIndex != null, async () => {
          await DB.saveAssetRaw('content_favorites_index_v1', await readBackupField(data.contentFavoritesIndex)); // 旧版索引是裸数组，会被分片
      });
      await runSection('日记贴纸', data.savedJournalStickers !== undefined, async () => {
          await mergeStore(STORE_JOURNAL_STICKERS, data.savedJournalStickers, '日记贴纸', true);
          data.savedJournalStickers = undefined;
      }, data.savedJournalStickers?.length || 0);

      await runSection('相册图片', data.galleryImages !== undefined, async () => {
          const pages = pendingBackupField(data.galleryImages)?.pages;
          if (pages && hasStore(STORE_GALLERY)) {
              // Do not collect all album shards. Keep the initial clear atomic
              // with the first write, including empty leading archive pages.
              let replace = !mediaOnly;
              let done = 0;
              for await (const page of pages()) {
                  if (!page.length) continue;
                  await putItems(STORE_GALLERY, page, '相册图片', true, done, data.galleryImages!.length, replace);
                  replace = false;
                  done += page.length;
              }
              if (replace) await clearStore(STORE_GALLERY);
          } else if (mediaOnly) await mergeStore(STORE_GALLERY, data.galleryImages, '相册图片');
          else await clearAndAdd(STORE_GALLERY, data.galleryImages, '相册图片', true);
          data.galleryImages = undefined;
      }, data.galleryImages?.length || 0);
      await runSection('日记', data.diaries !== undefined, async () => {
          await clearAndAdd(STORE_DIARIES, data.diaries, '日记', true);
          data.diaries = undefined;
      }, data.diaries?.length || 0);
      await runSection('任务', data.tasks !== undefined, async () => {
          await clearAndAdd(STORE_TASKS, data.tasks, '任务', false);
          data.tasks = undefined;
      }, data.tasks?.length || 0);
      await runSection('纪念日', data.anniversaries !== undefined, async () => {
          await clearAndAdd(STORE_ANNIVERSARIES, data.anniversaries, '纪念日', false);
          data.anniversaries = undefined;
      }, data.anniversaries?.length || 0);
      await runSection('房间待办', data.roomTodos !== undefined, async () => {
          await clearAndAdd(STORE_ROOM_TODOS, data.roomTodos, '房间待办', false);
          data.roomTodos = undefined;
      }, data.roomTodos?.length || 0);
      await runSection('房间便签', data.roomNotes !== undefined, async () => {
          await clearAndAdd(STORE_ROOM_NOTES, data.roomNotes, '房间便签', false);
          data.roomNotes = undefined;
      }, data.roomNotes?.length || 0);
      await runSection('群聊资料', data.groups !== undefined, async () => {
          await clearAndAdd(STORE_GROUPS, data.groups, '群聊资料', true);
          data.groups = undefined;
      }, data.groups?.length || 0);
      await runSection('动态帖子', data.socialPosts !== undefined, async () => {
          await clearAndAdd(STORE_SOCIAL_POSTS, data.socialPosts, '动态帖子', true);
          data.socialPosts = undefined;
      }, data.socialPosts?.length || 0);
      await runSection('学习课程', data.courses !== undefined, async () => {
          await clearAndAdd(STORE_COURSES, data.courses, '学习课程', false);
          data.courses = undefined;
      }, data.courses?.length || 0);
      await runSection('游戏记录', data.games !== undefined, async () => {
          await clearAndAdd(STORE_GAMES, data.games, '游戏记录', false);
          data.games = undefined;
      }, data.games?.length || 0);
      await runSection('世界书', data.worldbooks !== undefined, async () => {
          await clearAndAdd(STORE_WORLDBOOKS, data.worldbooks, '世界书', false);
          data.worldbooks = undefined;
      }, data.worldbooks?.length || 0);
      await runSection('剧情剧场', data.storyTheaters !== undefined, async () => {
          await clearAndAdd(STORE_STORY_THEATERS, data.storyTheaters, '剧情剧场', false);
          data.storyTheaters = undefined;
      }, data.storyTheaters?.length || 0);
      await runSection('剧情预设', data.storyTheaterPresets !== undefined, async () => {
          await clearAndAdd(STORE_STORY_THEATER_PRESETS, data.storyTheaterPresets, '剧情预设', false);
          data.storyTheaterPresets = undefined;
      }, data.storyTheaterPresets?.length || 0);
      await runSection('剧场面具箱', data.storyTheaterMasks !== undefined, async () => {
          await clearAndAdd(STORE_STORY_THEATER_MASKS, data.storyTheaterMasks, '剧场面具箱', true);
          data.storyTheaterMasks = undefined;
      }, data.storyTheaterMasks?.length || 0);
      await runSection('小说', data.novels !== undefined, async () => {
          await clearAndAdd(STORE_NOVELS, data.novels, '小说', false);
          data.novels = undefined;
      }, data.novels?.length || 0);
      await runSection('彼方小说库', data.vrNovels !== undefined, async () => {
          await clearAndAdd(STORE_VR_NOVELS, data.vrNovels, '彼方小说库', false);
          data.vrNovels = undefined;
      }, data.vrNovels?.length || 0);
      await runSection('彼方批注', data.vrAnnotations !== undefined, async () => {
          await clearAndAdd(STORE_VR_ANNOTATIONS, data.vrAnnotations, '彼方批注', false);
          data.vrAnnotations = undefined;
      }, data.vrAnnotations?.length || 0);
      await runSection('捏脸自定义部件', data.customCreatorParts !== undefined, async () => {
          // restoreAssets=true：部件 src/shadowSrc 是 data:image，media/full 导出时被抽进 zip，
          // 导入必须经 beforeWrite 把 assets/*.png 路径还原回 base64，否则部件图裂成死链。
          await clearAndAdd(STORE_CC_PARTS, data.customCreatorParts, '捏脸自定义部件', true);
          data.customCreatorParts = undefined;
      }, data.customCreatorParts?.length || 0);
      await runSection('听歌房', data.vrMusicRoom !== undefined, async () => {
          await beforeWrite(data.vrMusicRoom, '听歌房', true);
          if (hasStore(STORE_VR_MUSIC) && data.vrMusicRoom) await DB.saveVRMusicRoom(data.vrMusicRoom);
          data.vrMusicRoom = undefined;
      }, 1);
      await runSection('留言簿', data.vrGuestbook !== undefined, async () => {
          await beforeWrite(data.vrGuestbook, '留言簿', true);
          if (hasStore(STORE_VR_GUESTBOOK) && data.vrGuestbook) await DB.saveVRGuestbook(data.vrGuestbook);
          data.vrGuestbook = undefined;
      }, 1);
      await runSection('剧院剧本', data.vrScripts !== undefined, async () => {
          if (hasStore(STORE_VR_SCRIPTS) && Array.isArray(data.vrScripts)) for (const s of await hydrated(data.vrScripts, '剧院剧本')) await DB.saveVRScript(s);
          data.vrScripts = undefined;
      }, data.vrScripts?.length || 0);
      await runSection('历史舞台剧', data.vrStagedPlays !== undefined, async () => {
          if (hasStore(STORE_VR_PLAYS) && Array.isArray(data.vrStagedPlays)) for (const p of await hydrated(data.vrStagedPlays, '历史舞台剧')) await DB.saveVRStagedPlay(p);
          data.vrStagedPlays = undefined;
      }, data.vrStagedPlays?.length || 0);
      await runSection('剧院预设', data.vrPresets !== undefined, async () => {
          if (hasStore(STORE_VR_PRESETS) && Array.isArray(data.vrPresets)) for (const p of await hydrated(data.vrPresets, '剧院预设')) await DB.saveVRPreset(p);
          data.vrPresets = undefined;
      }, data.vrPresets?.length || 0);
      await runSection('邮局信件', data.vrLetters !== undefined, async () => {
          await clearAndAdd(STORE_VR_LETTERS, data.vrLetters, '邮局信件', false);
          data.vrLetters = undefined;
      }, data.vrLetters?.length || 0);
      await runSection('彼方设置', data.vrSettings !== undefined, async () => {
          if (hasStore(STORE_VR_SETTINGS) && Array.isArray(data.vrSettings)) {
              for (const rec of await hydrated(data.vrSettings, '彼方设置')) {
                  if (rec?.id === MARKET_RECORD_ID && mediaOnly) continue;
                  await DB.saveVRSettingRecord(rec);
                  if (rec?.id === MARKET_RECORD_ID) options.onMarketRestored?.();
              }
          }
          data.vrSettings = undefined;
      }, data.vrSettings?.length || 0);
      await runSection('邮局身份', data.vrPostOffice !== undefined, async () => {
          importPostOfficeLocal(data.vrPostOffice);
          data.vrPostOffice = undefined;
      }, 1);
      await runSection('信号坠落处', data.vrSignal !== undefined, async () => {
          importSignalLocal(data.vrSignal);
          data.vrSignal = undefined;
      }, 1);
      await runSection('家园世界', data.worlds !== undefined, async () => {
          await clearAndAdd(STORE_WORLDS, data.worlds, '家园世界', false);
          data.worlds = undefined;
      }, data.worlds?.length || 0);
      await runSection('家园演绎历史', data.worldEpisodes !== undefined, async () => {
          await clearAndAdd(STORE_WORLD_EPISODES, data.worldEpisodes, '家园演绎历史', false);
          data.worldEpisodes = undefined;
      }, data.worldEpisodes?.length || 0);
      await runSection('家园本机配置', data.worldHomeLocal !== undefined, async () => {
          importWorldHomeLocal(data.worldHomeLocal); // 全局 API + 文风收藏
          data.worldHomeLocal = undefined;
      }, 1);
      await runSection('瑞幸配置', data.luckinLocal !== undefined, async () => {
          importLuckinLocal(data.luckinLocal); // token + 启用状态
          data.luckinLocal = undefined;
      }, 1);
      await runSection('麦当劳配置', data.mcdLocal !== undefined, async () => {
          importMcdLocal(data.mcdLocal); // token + 启用状态
          data.mcdLocal = undefined;
      }, 1);
      await runSection('3D 家园本机偏好', data.home3DLocal !== undefined, async () => {
          importHome3DLocal(data.home3DLocal);
          // Imported assets may contain an older localStorage mirror. Do not let
          // the next startup resurrect preferences explicitly reset by this backup.
          const mirror = await DB.getAssetRaw('ls_mirror_v1');
          if (mirror?.data && typeof mirror.data === 'object' && !Array.isArray(mirror.data)) {
              const values = {...mirror.data};
              for (const key of HOME3D_LOCAL_KEYS) delete values[key];
              await DB.saveAssetRaw('ls_mirror_v1', {...mirror, data: {...values, ...exportHome3DLocal()}});
          }
          data.home3DLocal = undefined;
      });

      await runSection('MCP 服务器配置', data.mcpLocal !== undefined, async () => {
          importMcpLocal(data.mcpLocal); // 用户自配的 MCP 服务器列表
          data.mcpLocal = undefined;
      }, 1);
      await runSection('主动消息配置', data.amsg2GlobalConfig !== undefined, async () => {
          // 必须在 OSContext 那段「导入后跟云端对一次账」之前落地：那段的第一道门是
          // 「本机有没有 Worker 地址」，地址还没写回去的话它会整段跳过，旧档角色留在
          // 云端的无主任务就没人取消，等用户手填回地址时照样到点推送。
          await importAmsg2GlobalConfig(
              data.amsg2GlobalConfig,
              { allowBackendConnection: options.allowBackendConnection },
          );
          data.amsg2GlobalConfig = undefined;
      }, 1);
      await runSection('真实定位设置', userLocationSettings !== undefined, async () => {
          await importUserLocationSettings(userLocationSettings);
          data.userLocationSettings = undefined;
      }, 1);
      await runSection('外挂字幕设置', !mediaOnly && data.chatSubtitleByChar !== undefined, async () => {
          importSubtitleSettings(data.chatSubtitleByChar);
          data.chatSubtitleByChar = undefined;
      }, 1);
      await runSection('美化偏好', data.beautyPreferences !== undefined, async () => {
          importBeautyPreferences(data.beautyPreferences);data.beautyPreferences=undefined;
      });
      await runSection('美化作者身份', data.beautyAuthorLocal !== undefined, async () => {
          importBeautyAuthorBackup(data.beautyAuthorLocal);data.beautyAuthorLocal=undefined;
      });
      await runSection('桌面皮肤偏好', data.desktopSkinLocal !== undefined, async () => {
          await importDesktopSkinLocal(data.desktopSkinLocal); // 界面配色 + 看板 banner（data URL→本机 blob）
          data.desktopSkinLocal = undefined;
      }, 1);
      await runSection('歌曲', !mediaOnly && data.songs !== undefined, async () => {
          await clearAndAdd(STORE_SONGS, data.songs, '歌曲', false);
          data.songs = undefined;
      }, data.songs?.length || 0);
      await runSection('练习本', data.quizSessions !== undefined, async () => {
          await clearAndAdd(STORE_QUIZZES, data.quizSessions, '练习本', false);
          data.quizSessions = undefined;
      }, data.quizSessions?.length || 0);
      await runSection('攻略本', data.guidebookSessions !== undefined, async () => {
          await clearAndAdd(STORE_GUIDEBOOK, data.guidebookSessions, '攻略本', false);
          data.guidebookSessions = undefined;
      }, data.guidebookSessions?.length || 0);
      await runSection('定时消息', data.scheduledMessages !== undefined, async () => {
          await clearAndAdd(STORE_SCHEDULED, data.scheduledMessages || [], '定时消息', false);
          data.scheduledMessages = undefined;
      }, data.scheduledMessages?.length || 0);
      await runSection('人生模拟', data.lifeSimState !== undefined, async () => {
          if (!hasStore(STORE_LIFE_SIM)) return;
          await beforeWrite(data.lifeSimState, '人生模拟', true);
          await withStore(STORE_LIFE_SIM, store => {
              store.clear();
              if (data.lifeSimState) {
                  store.put({ ...data.lifeSimState, id: 'main' });
              }
          });
          data.lifeSimState = undefined;
      }, data.lifeSimState ? 1 : 0);
      await runSection('银行流水', data.bankTransactions !== undefined, async () => {
          await clearAndAdd(STORE_BANK_TX, data.bankTransactions, '银行流水', false);
          data.bankTransactions = undefined;
      }, data.bankTransactions?.length || 0);
      await runSection('小红书活动', data.xhsActivities !== undefined, async () => {
          await clearAndAdd(STORE_XHS_ACTIVITIES, data.xhsActivities, '小红书活动', false);
          data.xhsActivities = undefined;
      }, data.xhsActivities?.length || 0);
      await runSection('角色小红书主页', data.xhsOwnedPosts !== undefined, async () => {
          await clearAndAdd(STORE_XHS_OWNED_POSTS, data.xhsOwnedPosts, '角色小红书主页', false);
          data.xhsOwnedPosts = undefined;
      }, data.xhsOwnedPosts?.length || 0);
      await runSection('小红书图库', data.xhsStockImages !== undefined, async () => {
          await clearAndAdd(STORE_XHS_STOCK, data.xhsStockImages, '小红书图库', true);
          data.xhsStockImages = undefined;
      }, data.xhsStockImages?.length || 0);

      // Memory Palace (记忆宫殿)
      await runSection('记忆节点', data.memoryNodes !== undefined, async () => {
          await clearAndAdd('memory_nodes', data.memoryNodes, '记忆节点', false);
          data.memoryNodes = undefined;
      }, data.memoryNodes?.length || 0);
      await runSection('记忆向量', data.memoryVectors !== undefined, async () => {
          if (!data.memoryVectors || !hasStore('memory_vectors')) {
              data.memoryVectors = undefined;
              return;
          }
          if (pendingBackupField(data.memoryVectors)?.pages) {
              await clearAndAdd('memory_vectors', data.memoryVectors, '记忆向量', false);
              data.memoryVectors = undefined;
              return;
          }
          await loaded(data.memoryVectors);
          await clearStore('memory_vectors');
          const CHUNK_SIZE = 50;
          const total = data.memoryVectors.length;
          for (let i = 0; i < total; i += CHUNK_SIZE) {
              const end = Math.min(i + CHUNK_SIZE, total);
              const chunk = data.memoryVectors.slice(i, end).filter(Boolean).map((v: any) => {
                  if (!v || !v.vector || !Array.isArray(v.vector)) return v;
                  const f32 = new Float32Array(v.vector);
                  return { ...v, vector: new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength) };
              });
              await withStore('memory_vectors', store => {
                  chunk.forEach((item: any) => store.put(item));
              });
              for (let j = i; j < end; j++) {
                  (data.memoryVectors as any[])[j] = undefined;
              }
              report('记忆向量', 'items', end, total);
          }
          data.memoryVectors = undefined;
      }, data.memoryVectors?.length || 0);
      await runSection('记忆关系', data.memoryLinks !== undefined, async () => {
          await clearAndAdd('memory_links', data.memoryLinks, '记忆关系', false);
          data.memoryLinks = undefined;
      }, data.memoryLinks?.length || 0);
      await runSection('话题盒', data.topicBoxes !== undefined, async () => {
          await clearAndAdd('topic_boxes', data.topicBoxes, '话题盒', false);
          data.topicBoxes = undefined;
      }, data.topicBoxes?.length || 0);
      await runSection('期待事项', data.anticipations !== undefined, async () => {
          await clearAndAdd('anticipations', data.anticipations, '期待事项', false);
          data.anticipations = undefined;
      }, data.anticipations?.length || 0);
      await runSection('事件盒', data.eventBoxes !== undefined, async () => {
          await clearAndAdd('event_boxes', data.eventBoxes, '事件盒', false);
          data.eventBoxes = undefined;
      }, data.eventBoxes?.length || 0);
      await runSection('房间门牌', data.roomPlates !== undefined, async () => {
          await clearAndAdd('room_plates', data.roomPlates, '房间门牌', false);
          data.roomPlates = undefined;
      }, data.roomPlates?.length || 0);
      await runSection('消化日志', data.digestReports !== undefined, async () => {
          await clearAndAdd('digest_reports', data.digestReports, '消化日志', false);
          data.digestReports = undefined;
      }, data.digestReports?.length || 0);
      await runSection('记忆批次', data.memoryBatches !== undefined, async () => {
          await clearAndAdd('memory_batches', data.memoryBatches, '记忆批次', false);
          data.memoryBatches = undefined;
      }, data.memoryBatches?.length || 0);

      // 角色日程表（每日日程 + 意识流）
      await runSection('每日程', data.dailySchedules !== undefined, async () => {
          await clearAndAdd(STORE_DAILY_SCHEDULE, data.dailySchedules, '每日程', false);
          data.dailySchedules = undefined;
      }, data.dailySchedules?.length || 0);

      // 手账（跨角色聚合留痕本）
      await runSection('手账', data.handbooks !== undefined, async () => {
          await clearAndAdd(STORE_HANDBOOK, data.handbooks, '手账', false);
          data.handbooks = undefined;
      }, data.handbooks?.length || 0);

      // 手账 Tracker（健康/生活打卡引擎）
      await runSection('打卡项目', data.trackers !== undefined, async () => {
          await clearAndAdd(STORE_TRACKERS, data.trackers, '打卡项目', false);
          data.trackers = undefined;
      }, data.trackers?.length || 0);
      await runSection('打卡记录', data.trackerEntries !== undefined, async () => {
          // 旧的打卡照片是 base64，导出时抽成了 assets/ 文件，要还原回来
          await clearAndAdd(STORE_TRACKER_ENTRIES, data.trackerEntries, '打卡记录', true);
          data.trackerEntries = undefined;
      }, data.trackerEntries?.length || 0);

      // 生活记录（档案 App：生理期/药盒/锻炼 + 药盒计划 + 设置）
      await runSection('生活记录', data.lifeRecords !== undefined, async () => {
          await clearAndAdd(STORE_LIFE_RECORDS, data.lifeRecords, '生活记录', false);
          data.lifeRecords = undefined;
      }, data.lifeRecords?.length || 0);
      await runSection('药盒计划', data.medPlans !== undefined, async () => {
          await clearAndAdd(STORE_MED_PLANS, data.medPlans, '药盒计划', false);
          data.medPlans = undefined;
      }, data.medPlans?.length || 0);
      await runSection('生活记录设置', data.lifeRecordSettings !== undefined, async () => {
          await clearAndAdd(STORE_LIFE_SETTINGS, data.lifeRecordSettings, '生活记录设置', false);
          data.lifeRecordSettings = undefined;
      }, data.lifeRecordSettings?.length || 0);
      await runSection('跟练动作本', data.workoutRoutines !== undefined, async () => {
          await clearAndAdd(STORE_WORKOUT_ROUTINES, data.workoutRoutines, '跟练动作本', false);
          data.workoutRoutines = undefined;
      }, data.workoutRoutines?.length || 0);

      // 热点快照（全角色共享缓存）
      await runSection('热点快照', data.hotNewsSnapshots !== undefined, async () => {
          await clearAndAdd(STORE_HOTNEWS, data.hotNewsSnapshots, '热点快照', false);
          data.hotNewsSnapshots = undefined;
      }, data.hotNewsSnapshots?.length || 0);

      // Pixel Home（小屋像素界面）
      await runSection('像素小屋素材', data.pixelHomeAssets !== undefined, async () => {
          await clearAndAdd('pixel_home_assets', data.pixelHomeAssets, '像素小屋素材', true);
          data.pixelHomeAssets = undefined;
      }, data.pixelHomeAssets?.length || 0);
      await runSection('像素小屋布局', data.pixelHomeLayouts !== undefined, async () => {
          await clearAndAdd('pixel_home_layouts', data.pixelHomeLayouts, '像素小屋布局', false);
          data.pixelHomeLayouts = undefined;
      }, data.pixelHomeLayouts?.length || 0);

      // 自定义 App：包和数据随整合 / 文字包整表恢复。图标是内嵌图片，整合包里被抽成 assets/*，
      // 要经 beforeWrite 还原；数据表只有 JSON 文本，不走素材还原。
      // 媒体包只带图标，补到本机已装、id 相同的 App 上：恢复一个旧媒体包不能把 App 的代码和数据回滚。
      // 包的行先过一遍清洗（utils/customApps/restoredApps.ts）；被丢掉的 App，它的数据也不入库。
      let droppedCustomAppIds = new Set<string>();
      await runSection('自定义 App', !mediaOnly && data.customApps !== undefined, async () => {
          const rows = await loaded(data.customApps);
          if (Array.isArray(rows)) {
              const { apps, droppedIds, outdatedNames } = sanitizeRestoredCustomApps(rows);
              droppedCustomAppIds = droppedIds;
              if (outdatedNames.length) options.onOutdatedCustomApps?.(outdatedNames);
              await clearAndAdd(STORE_CUSTOM_APPS, apps, '自定义 App', true);
          }
          data.customApps = undefined;
      }, data.customApps?.length || 0);
      await runSection('自定义 App 数据', !mediaOnly && data.customAppData !== undefined, async () => {
          const rows = await loaded(data.customAppData);
          await clearAndAdd(STORE_CUSTOM_APP_DATA, Array.isArray(rows) ? rows.filter(row => !droppedCustomAppIds.has(row?.appId)) : rows, '自定义 App 数据', false);
          data.customAppData = undefined;
      }, data.customAppData?.length || 0);
      // 写入记录是文字，和 App 数据一样原样恢复；被丢掉的 App 的记录也不入库。
      await runSection('自定义 App 写入记录', !mediaOnly && data.customAppWrites !== undefined, async () => {
          const rows = await loaded(data.customAppWrites);
          await clearAndAdd(STORE_CUSTOM_APP_WRITES, Array.isArray(rows) ? rows.filter(row => !droppedCustomAppIds.has(row?.appId)) : rows, '自定义 App 写入记录', false);
          data.customAppWrites = undefined;
      }, data.customAppWrites?.length || 0);
      await runSection('自定义 App 图标', data.customAppIcons !== undefined, async () => {
          const icons = (await loaded(data.customAppIcons) || []).filter(item => typeof item?.id === 'string' && typeof item.icon === 'string');
          if (hasStore(STORE_CUSTOM_APPS) && icons.length) {
              await beforeWrite(icons, '自定义 App 图标', true);
              const iconById = new Map(icons.map(item => [item.id, item]));
              // 用户换过图标的，包里原图标的留底跟着一起补；图标算在包的指纹里，变了要重新核对审核状态。
              const patched = (await getAllFromStore<InstalledCustomApp>(STORE_CUSTOM_APPS))
                  .filter(app => iconById.has(app.id))
                  .map(app => mergeRestoredCustomAppIcon(app, iconById.get(app.id)!));
              await putItems(STORE_CUSTOM_APPS, patched, '自定义 App 图标', false);
          }
          data.customAppIcons = undefined;
      }, data.customAppIcons?.length || 0);

      for (const [field, storeName, label] of [
          ['trackerPhotos', STORE_TRACKER_ENTRIES, '打卡照片'],
          ['storyMaskAvatars', STORE_STORY_THEATER_MASKS, '剧场人物头像'],
      ] as const) {
          await runSection(label, data[field] !== undefined, async () => {
              const media: Array<{ id: string }> = await loaded(data[field]) || [];
              if (hasStore(storeName) && media.length) {
                  await beforeWrite(media, label, true);
                  const byId = new Map(media.map(row => [row?.id, row]));
                  const patched = (await getAllFromStore<{ id: string }>(storeName)).filter(row => byId.has(row.id))
                      .map(row => fillPhotoMedia(row, byId.get(row.id)));
                  await putItems(storeName, patched, label, false);
              }
              data[field] = undefined;
          }, data[field]?.length || 0);
      }

      const profile = mediaOnly ? data.userProfileMedia ?? data.userProfile : data.userProfile;
      await runSection('用户资料', profile !== undefined, async () => {
          if (!hasStore(STORE_USER)) return;
          await beforeWrite(profile, '用户资料', true);
          await withStore(STORE_USER, store => {
              if (mediaOnly) {
                  if (!profile) return;
                  const request = store.get('me');
                  request.onsuccess = () => {
                      if (request.result) store.put(restoreUserProfileMedia(request.result, profile));
                  };
                  return;
              }
              store.clear();
              if (data.userProfile) {
                  store.put({ ...data.userProfile, id: 'me' });
              }
          });
          data.userProfile = undefined;
          data.userProfileMedia = undefined;
      }, profile ? 1 : 0);

      await runSection('银行状态', data.bankState !== undefined || data.bankDollhouse !== undefined, async () => {
          if (!hasStore(STORE_BANK_DATA)) return;
          await beforeWrite([data.bankState, data.bankDollhouse], '银行状态', true);
          await withStore(STORE_BANK_DATA, store => {
              if (mediaOnly) {
                  if (data.bankState) restoreBankMedia(store, { ...data.bankState, id: 'main_state' });
                  if (data.bankDollhouse) restoreBankMedia(store, { id: 'dollhouse_state', data: data.bankDollhouse });
                  return;
              }
              store.clear();
              if (data.bankState) {
                  store.put({ ...data.bankState, id: 'main_state' });
              }
              if (data.bankDollhouse) {
                  store.put({ id: 'dollhouse_state', data: data.bankDollhouse });
              }
          });
          data.bankState = undefined;
          data.bankDollhouse = undefined;
      }, (data.bankState ? 1 : 0) + (data.bankDollhouse ? 1 : 0));
      // 上面的媒体字段写完再按值补一遍，此时仍空着的位置才会被填上。按展开后的图片体积分批，每批一个事务。
      await runSection('图片补丁', mediaOnly && data.imagePatches !== undefined, async () => {
          const source = data.imagePatches!, total = source.length;
          const pages = pendingBackupField(source)?.pages ?? (async function* () { yield await loaded(source); });
          let done = 0, collaboration: IDBDatabase | undefined;
          for await (const batch of prepareMessageBatches(pages(), rows => beforeWrite(rows, '图片补丁', true), true, options.backupAssetSize)) {
              for (let i = 0; i < batch.length;) {
                  const { store } = batch[i] as ImagePatch;
                  let end = i + 1;
                  while (end < batch.length && batch[end].store === store) end++;
                  if (isImagePatchStore(store)) {
                      const collab = store.startsWith('collab_');
                      if (collab) collaboration ??= await (await import('../features/collaboration/store')).openCollaborationSpace(SESSION_SPACE_ID);
                      await applyImagePatches(collab ? collaboration! : db, collab ? store.slice('collab_'.length) : store, batch.slice(i, end));
                  }
                  i = end;
              }
              report('图片补丁', 'items', done += batch.length, total);
          }
          data.imagePatches = undefined;
      }, data.imagePatches?.length || 0);
      // 导入会覆盖相同 ID 的旧记录，不能复用导入前或中途建立的校正缓存。
      invalidateStoryTimelineRepair(db);
      await ensureStoryTimelineRepair(db);
  },

  /**
   * 只读 assets 表里某个前缀下的条目（按键排序）。这张表还存着语音、语音合成和歌曲缓存，
   * 整表读一次能有几百 MB，只要一类键时用这个。
   */
  getAssetsByPrefix: async (prefix: string): Promise<{id: string, data: string}[]> => {
    const db = await openDB();
    // 上界取「前缀末位字符加一」，正好圈住所有以该前缀开头的键。
    const upper = prefix.slice(0, -1) + String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1);
    return new Promise((resolve, reject) => {
      const request = db.transaction(STORE_ASSETS, 'readonly').objectStore(STORE_ASSETS)
        .getAll(IDBKeyRange.bound(prefix, upper, false, true));
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
  }
};
