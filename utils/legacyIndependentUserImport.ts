import { openBackupArchiveWriter, type BackupArchiveFile, type BackupArchiveWriter } from './backupArchiveWriter';
import { openBackupZip, type BackupZipReader } from './backupZipReader';
import { withoutPetObservation } from './activityBackup';
import { HELP_HISTORY_KEY, helpTextHistory } from './sullyHelpBackup';
import type { FullBackupData } from '../types';
import { blobToDataUrl } from './blobRef';
import { indexSizeMatches } from './blobBytes';
import { createRestoreImageCache, readBlobsIndex } from './backupBlobs';
import { assertBackupStillReadable, createDamagedPictureGuard, loadAllBackupFields, pendingBackupField, shardFileName } from './backupFormat';
import { restoreVoiceMessageBlobs } from './voiceMessageBackup';
import { restoreSARLocalBackup, takeLegacyMarketMirror } from './vrWorld/sarBackup';
import { documentEntries, filterBackupMirror, isChatDraft } from './localDocumentBackup';
import { LEGACY_MARKET_KEY, MARKET_RECORD_ID } from './vrWorld/marketStore';
import { canMigrateLocalKey } from './independentUserImport';
import { validatedProgressEntries } from './memoryPalace/backupProgress';
import { importUserSpaces, isOpaqueStore, mapOpaqueRow, writeSpaceVectorPage, type ImportUserSpacesOptions } from './userSpaceBackup';
import { STORY_THEATER_APPEARANCE_STORAGE_KEY } from './storyTheaterBackup';
import { USAGE_REMINDER_KEY } from './usageReminder';
import { APP_LOCK_SETTINGS_KEY } from './appLock';
import { SPARK_RETENTION_KEY } from './sparkRetention';
import { restoreDecorationMedia } from './decorationMediaBackup';
import { createLocalId } from './localId';

// Legacy v1/v2/v3 names → the same stores used by DB.importFullData.
const tableFields: Partial<Record<keyof FullBackupData, string>> = {
    characters: 'characters', characterGroups: 'character_groups', messages: 'messages', groups: 'groups',
    customThemes: 'themes', savedEmojis: 'emojis', emojiCategories: 'emoji_categories', savedJournalStickers: 'journal_stickers',
    assets: 'assets', galleryImages: 'gallery', diaries: 'diaries', tasks: 'tasks', anniversaries: 'anniversaries',
    roomTodos: 'room_todos', roomNotes: 'room_notes', socialPosts: 'social_posts', courses: 'courses', games: 'games',
    worldbooks: 'worldbooks', storyTheaters: 'story_theaters', storyTheaterPresets: 'story_theater_presets', storyTheaterMasks: 'story_theater_masks',
    novels: 'novels', songs: 'songs', quizSessions: 'quizzes', guidebookSessions: 'guidebook', scheduledMessages: 'scheduled_messages',
    bankTransactions: 'bank_transactions', xhsActivities: 'xhs_activities', xhsOwnedPosts: 'xhs_owned_posts', xhsStockImages: 'xhs_stock',
    memoryNodes: 'memory_nodes', memoryVectors: 'memory_vectors', memoryLinks: 'memory_links', topicBoxes: 'topic_boxes',
    anticipations: 'anticipations', eventBoxes: 'event_boxes', roomPlates: 'room_plates', digestReports: 'digest_reports', memoryBatches: 'memory_batches',
    dailySchedules: 'daily_schedule', handbooks: 'handbook', trackers: 'trackers', trackerEntries: 'tracker_entries',
    lifeRecords: 'life_records', medPlans: 'med_plans', lifeRecordSettings: 'life_record_settings', workoutRoutines: 'workout_routines', hotNewsSnapshots: 'hotnews_snapshots',
    vrNovels: 'vr_novels', vrAnnotations: 'vr_annotations', customCreatorParts: 'cc_custom_parts', vrScripts: 'vr_scripts',
    vrStagedPlays: 'vr_plays', vrPresets: 'vr_presets', vrLetters: 'vr_letters', vrSettings: 'vr_settings',
    worlds: 'worlds', worldEpisodes: 'world_episodes', pixelHomeAssets: 'pixel_home_assets', pixelHomeLayouts: 'pixel_home_layouts',
    customApps: 'custom_apps', customAppData: 'custom_app_data', customAppWrites: 'custom_app_writes',
    collaborationSessions: 'collab_sessions', collaborationMessages: 'collab_messages', collaborationCategories: 'collab_categories',
};

const pageLabels = { messages: '聊天记录', galleryImages: '相册图片', memoryNodes: '记忆节点', memoryLinks: '记忆关系', memoryVectors: '记忆向量' };
type PageField = keyof typeof pageLabels;
const PREPARE_SHARE = 0.15;
const IMAGE_PAGE_BYTES = 4 * 1024 * 1024;

// Ordinary legacy shards already contain JSON in the target schema. Only legacy ZIP
// pictures (including references inside serialized JSON) require a different payload.
function needsPacking(value: any): boolean {
    if (typeof value === 'string') return value.startsWith('assets/') ||
        (/^\s*[\[{]/.test(value) && (value.includes('assets') || value.includes('\\')));
    if (!value || typeof value !== 'object') return false;
    if (value instanceof Blob || value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return true;
    for (const key in value) if (Object.hasOwn(value, key) && needsPacking(value[key])) return true;
    return false;
}

/** Expose the old ZIP as a user-space archive, keeping the shared validation and ID remapping path. */
export async function importLegacyAsIndependentUser(data: FullBackupData, zip: any | null, hooks: Pick<ImportUserSpacesOptions, 'onBeforeWrite' | 'onRolledBack' | 'onDamagedAsset' | 'onOutdatedCustomApps' | 'onProgress'> = {}) {
    if (data.collaborationBackupMode === 'media_only' || !Array.isArray(data.characters)) {
        throw new Error('独立用户迁入需要整合或文字备份，媒体补图包不包含完整存档');
    }
    const paged = new Map<PageField, { pages: () => AsyncIterable<any[]>; count: number; fromShards: boolean }>();
    data = { ...data };
    for (const field of Object.keys(pageLabels) as PageField[]) {
        const rows = data[field];
        const pending = pendingBackupField(rows);
        if (pending?.pages) {
            paged.set(field, { pages: pending.pages, count: rows!.length, fromShards: true });
        } else if (!pending && field !== 'memoryVectors' && Array.isArray(rows) && rows.length) {
            // v1 JSON already lives in memory. Reuse its rows, without making a
            // second whole-table string or trusting unrelated files in this ZIP.
            paged.set(field, { pages: async function* () { yield rows; }, count: rows.length, fromShards: false });
        } else continue;
        delete data[field];
    }
    const totalRows = Array.from(paged.values()).reduce((sum, { count }) => sum + count, 0);
    let prepared = 0;
    const report = (current: string, done?: number, total?: number) => {
        hooks.onProgress?.({ stage: '正在整理', current, done, total,
            ratio: PREPARE_SHARE * Math.min(1, (prepared + (done || 0)) / Math.max(1, totalRows)), text: `正在整理 ${current}` });
    };
    report('用户资料与设置');
    await loadAllBackupFields(data);
    const files = new Map<string, string | Uint8Array | Blob>();
    const loadedPages = new Map<string, any[]>();
    const originalPaths = new Map<string, string>();
    let binaryCount = 0;
    const aliasBinary = (source: string) => {
        const path = `shared/legacy_${binaryCount++}.bin`; originalPaths.set(path, source); return path;
    };
    const addBinary = (bytes: Uint8Array | Blob) => {
        const path = `shared/legacy_${binaryCount++}.bin`; files.set(path, bytes); return path;
    };
    // 图片在包里坏了按缺图处理并上报；读文件失败、内存不足照常中止。
    const skipDamaged = zip ? createDamagedPictureGuard(zip) : null;
    const readPicture = async (path: string, id: string) => {
        const bytes = await skipDamaged!<any>(() => zip.file(path).async('uint8array'));
        if (bytes === null) hooks.onDamagedAsset?.(id);
        return bytes;
    };
    const imageCache = createRestoreImageCache();
    const pictures = new Map<string, { path: string; size: number } | null>();
    const encode = async (value: any, page?: { bytes: number }): Promise<any> => {
        if (value instanceof Blob) {
            if (page) page.bytes += value.size;
            return { __spaceBinary: addBinary(value), type: value.type };
        }
        if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
            const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
            if (page) page.bytes += bytes.byteLength;
            return { __spaceBinary: addBinary(bytes), arrayType: value.constructor.name };
        }
        if (typeof value === 'string') {
            if (/^\s*[\[{]/.test(value)) {
                let parsed: any;
                try { parsed = JSON.parse(value); } catch { /* Keep ordinary text. */ }
                if (parsed && typeof parsed === 'object') {
                    const next = await encode(parsed, page);
                    return JSON.stringify(next) === JSON.stringify(parsed) ? value : JSON.stringify(next);
                }
            }
            if (!value.startsWith('assets/')) return value;
            const cached = imageCache.get(value);
            if (!page && cached !== undefined) return cached;
            const file = zip?.file(value);
            // Legacy backups may already contain missing inline files; keep their original reference.
            // A prose string beginning with assets/ is not by itself proof of an image reference.
            if (!file) return value;
            const extension = value.split('.').pop()?.toLowerCase();
            const type = extension === 'jpg' || extension === 'jpeg' ? 'image/jpeg' : extension === 'gif' ? 'image/gif' : extension === 'webp' ? 'image/webp' : 'image/png';
            // Validate once against the original ZIP. A damaged legacy picture must
            // retain its old path. Never stage base64 or keep the file bytes here.
            if (page) {
                if (!pictures.has(value)) {
                    const bytes = await readPicture(value, value);
                    pictures.set(value, bytes ? { path: aliasBinary(value), size: bytes.byteLength } : null);
                }
                const entry = pictures.get(value);
                if (!entry) return value;
                page.bytes += entry.size;
                return { __spaceDataURL: entry.path, type, header: `data:${type};base64,` };
            }
            if (pictures.get(value) === null) return value;
            const bytes = await readPicture(value, value);
            if (!bytes) { pictures.set(value, null); return value; }
            const restored = await blobToDataUrl(new Blob([bytes], { type }));
            imageCache.put(value, restored); return restored;
        }
        if (Array.isArray(value)) { const out = []; for (const item of value) out.push(await encode(item, page)); return out; }
        if (value && typeof value === 'object') {
            const out: Record<string, any> = Object.create(null);
            for (const [key, item] of Object.entries(value)) out[key] = isChatDraft(key) ? item : await encode(item, page);
            return out;
        }
        return value;
    };
    if (zip && data.assets) await restoreVoiceMessageBlobs(data.assets, async path => zip.file(path)?.async('uint8array') ?? null);
    const tables: Record<string, any[]> = Object.create(null);
    for (const [field, store] of Object.entries(tableFields)) {
        const rows = (data as any)[field];
        if (rows === undefined) continue;
        if (!Array.isArray(rows)) throw new Error(`备份数据表无效：${field}`);
        tables[store] = rows;
    }
    if (data.mediaAssets) tables.characters = tables.characters.map(char => {
        const media = data.mediaAssets!.find(item => item.charId === char.id);
        if (!media) return char;
        return { ...char, ...Object.fromEntries(['avatar', 'companionAvatar', 'companionTouchSettings', 'sprites', 'dateSkinSets', 'activeSkinSetId', 'customDateSprites', 'spriteConfig']
            .filter(key => (media as any)[key] !== undefined).map(key => [key, (media as any)[key]])),
            ...restoreDecorationMedia(media.decoration),
            chatBackground: media.backgrounds?.chat || char.chatBackground, dateBackground: media.backgrounds?.date || char.dateBackground,
            dateEntryBackground: media.backgrounds?.dateEntry ?? char.dateEntryBackground,
            ...(char.roomConfig ? { roomConfig: { ...char.roomConfig, wallImage: media.backgrounds?.roomWall || char.roomConfig.wallImage,
                floorImage: media.backgrounds?.roomFloor || char.roomConfig.floorImage,
                items: char.roomConfig.items?.map((item: any) => ({ ...item, image: media.roomItems?.[item.id] || item.image })),
            } } : {}),
        };
    });
    if (data.userProfile) tables.user_profile = [{ ...data.userProfile, id: 'me' }];
    if (data.lifeSimState) tables.life_sim = [{ ...data.lifeSimState, id: 'main' }];
    if (data.vrMusicRoom) tables.vr_music = [{ ...data.vrMusicRoom, id: 'state' }];
    if (data.vrGuestbook) tables.vr_guestbook = [{ ...data.vrGuestbook, id: 'board' }];
    if (data.collaborationSettings) tables.collab_settings = [data.collaborationSettings];
    if (data.bankState || data.bankDollhouse) tables.bank_data = [
        ...(data.bankState ? [{ ...data.bankState, id: 'main_state' }] : []),
        ...(data.bankDollhouse ? [{ id: 'dollhouse_state', data: data.bankDollhouse }] : []),
    ];
    if (tables.memory_vectors) tables.memory_vectors = tables.memory_vectors.map(row => ({ ...row,
        vector: Array.isArray(row.vector) ? new Uint8Array(new Float32Array(row.vector).buffer) : row.vector,
    }));
    const assets = new Map((tables.assets || []).map(row => [row.id, row]));
    const saveAsset = (id: string, value: any, json = false) => { if (value !== undefined) assets.set(id, { id, data: json ? JSON.stringify(value) : value }); };
    for (const row of [...data.textAssets || [], ...data.activityTextAssets || []]) assets.set(row.id, row);
    if (data.helpDeskHistory !== undefined) saveAsset(HELP_HISTORY_KEY, helpTextHistory(data.helpDeskHistory));
    saveAsset('friend_feed_v1', data.friendFeed, true);
    saveAsset('content_favorites_index_v1', data.contentFavoritesIndex);
    saveAsset('spark_social_profile', data.socialAppData?.userProfile, true);
    saveAsset('spark_user_bg', data.socialAppData?.userBg);
    saveAsset('room_custom_assets_list', data.roomCustomAssets?.map(item => ({ ...item, id: item.id || createLocalId(), visibility: item.visibility || 'public' })), true);
    saveAsset('wallpaper', data.theme?.wallpaper);
    saveAsset('lock_wallpaper', data.theme?.lockWallpaper);
    for (const [id, image] of Object.entries(data.customIcons || {})) saveAsset(`icon_${id}`, image);
    for (const preset of data.appearancePresets || []) saveAsset(`appearance_preset_${preset.id}`, preset, true);
    for (const [charId, hwm] of Object.entries(data.memoryPalaceHighWaterMarks || {})) saveAsset(`mp_hwm_v1_${charId}`, { version: 1, charId, msgId: hwm, updatedAt: Date.now() });
    tables.assets = [...assets.values()].map(withoutPetObservation);

    const local: Record<string, string> = Object.create(null);
    const put = (key: string, value: unknown, json = false) => {
        if (value !== undefined && canMigrateLocalKey(key)) local[key] = json ? JSON.stringify(value) : String(value);
    };
    for (const field of ['vrPostOffice', 'vrSignal', 'worldHomeLocal', 'home3DLocal', 'desktopSkinLocal', 'memoryPalaceFlags', 'eventNotifFlags'] as const) {
        for (const [key, value] of Object.entries(data[field] || {})) if (typeof value === 'string') put(key, value);
    }
    for (const [key, value] of validatedProgressEntries(data.memoryPalaceProgress)) put(key, value);
    for (const [key, value] of Object.entries(data.beautyPreferences?.values || {})) put(key, value, typeof value !== 'string');
    const localFields: Partial<Record<keyof FullBackupData, string>> = {
        theme: 'os_theme', scheduleAppTheme: 'schedule_app_theme', handbookLifestreamDepth: 'handbook_lifestream_depth',
        groupchatContextLimit: 'groupchat_context_limit', lastActiveCharId: 'os_last_active_char_id',
        dreamCollection: 'os_dream_collection', gotchiAccentHue: 'tama_accent_hue',
        chatTranslateSourceLang: 'chat_translate_source_lang', chatTranslateTargetLang: 'chat_translate_lang',
        chatArchivePrompts: 'chat_archive_prompts', chatActiveArchivePromptId: 'chat_active_archive_prompt_id',
        characterRefinePrompts: 'character_refine_prompts', characterActiveRefinePromptId: 'character_active_refine_prompt_id',
        appLockSettings: APP_LOCK_SETTINGS_KEY,
    };
    for (const [field, key] of Object.entries(localFields)) {
        const value = (data as any)[field]; put(key, value, !!value && typeof value === 'object');
    }
    const perCharacterFields: Partial<Record<keyof FullBackupData, string>> = {
        memoryPalaceHighWaterMarks: 'mp_lastMsgId_', chatTranslateEnabledByChar: 'chat_translate_enabled_',
        chatTranslateExpandedByChar: 'chat_translate_expanded_', chatTranslateSourceLangByChar: 'chat_translate_source_lang_',
        chatTranslateStyleByChar: 'chat_translate_style_',
        chatTranslateTargetLangByChar: 'chat_translate_lang_',
    };
    for (const [field, prefix] of Object.entries(perCharacterFields)) for (const [id, value] of Object.entries((data as any)[field] || {})) put(prefix + id, value);
    for (const [id, value] of Object.entries(data.chatSubtitleByChar || {})) put('chat_translate_subtitle_' + id, value, true);
    put('spark_char_handles', data.socialAppData?.charHandles, true);
    put('spark_user_id', data.socialAppData?.userId);
    put(SPARK_RETENTION_KEY, data.socialAppData?.retention, true);
    put(STORY_THEATER_APPEARANCE_STORAGE_KEY, data.storyTheaterAppearance);
    // 开着是缺省（不存键），只有关掉才写 'off'，所以不能走上面 String(value) 的通用映射。
    if (data.usageReminderEnabled === false) put(USAGE_REMINDER_KEY, 'off');
    // 单人包显式的 SAR 存档优先，其次是表内记录（含清空标记）。只有更老的包才需要从镜像找回。
    const mirrored = takeLegacyMarketMirror(assets.get('ls_mirror_v1'));
    const documents = documentEntries(data.localDocuments);
    const fallback = filterBackupMirror(assets.get('ls_mirror_v1'), documents, undefined, !!data.sarLocalState);
    for (const [key, value] of Object.entries({ ...fallback, ...documents })) put(key, value);
    const market = tables.vr_settings?.find(row => row.id === MARKET_RECORD_ID);
    if (typeof market?.raw === 'string') local[LEGACY_MARKET_KEY] = market.raw;
    else if (!market && !data.sarLocalState && mirrored !== undefined) local[LEGACY_MARKET_KEY] = mirrored;
    restoreSARLocalBackup(data.sarLocalState, { replaceMissing: false, skipEmbeddedCommerce: true }, { getItem: key => local[key] ?? null, setItem: (key, value) => put(key, value), removeItem: key => { delete local[key]; } });
    const raw = local[LEGACY_MARKET_KEY];
    delete local[LEGACY_MARKET_KEY];
    if (raw !== undefined) {
        if (market) tables.vr_settings = tables.vr_settings.filter(row => row !== market);
        (tables.vr_settings ||= []).push({ id: MARKET_RECORD_ID, raw });
    }

    for (const asset of data.collaborationAssetIndex || []) {
        if (!asset.path?.startsWith('collaboration/assets/') || !zip?.file(asset.path)) throw new Error('备份协同文件缺失');
        const bytes = await readPicture(asset.path, `collaboration:${asset.id}`);
        if (!bytes) continue;
        if (!indexSizeMatches(asset.size, bytes.byteLength)) { hooks.onDamagedAsset?.(`collaboration:${asset.id}`, { kind: 'attachment' }); continue; }
        (tables.collab_assets ||= []).push({ id: asset.id, createdAt: asset.createdAt, blob: new Blob([bytes], { type: asset.mimeType }) });
    }
    const stores: Record<string, string[]> = Object.create(null);
    for (const [store, rows] of Object.entries(tables)) {
        const path = `spaces/default/${store}.0.json`;
        // 自定义 App 的包和数据除图标外原样带过去，理由见 userSpaceBackup.ts 的 OPAQUE_STORE_ASSET_FIELDS。
        const encoded = isOpaqueStore(store) ? await Promise.all(rows.map(row => mapOpaqueRow(store, row, encode))) : await encode(rows);
        files.set(path, JSON.stringify(encoded)); stores[store] = [path];
    }
    // The normal importer checks every shared file (CRC, length and conflicts)
    // before writing and reads it again later, directly from the original ZIP.
    const blobs = zip ? (await readBlobsIndex(zip)).map(entry => ({
        ...entry, path: aliasBinary(`blobs/${entry.id}`),
    })) : [];
    let staging: BackupArchiveWriter | undefined;
    const getWriter = async () => staging ??= await openBackupArchiveWriter({ onVerify: (done, total) => report(`临时文件（${Math.floor(100 * done / total)}%）`) });
    let staged: BackupArchiveFile | undefined, stagedZip: BackupZipReader | undefined;
    try {
        for (const [field, { pages, count, fromShards }] of paged) {
            const store = tableFields[field]!;
            const paths: string[] = stores[store] = [];
            const nextPath = () => `spaces/default/${store}.${paths.length}.json`;
            let index = 0, done = 0;
            report(pageLabels[field], 0, count);
            for await (const rows of pages()) {
                const source = shardFileName(field, index++);
                if (field === 'memoryVectors') {
                    const path = nextPath();
                    await writeSpaceVectorPage(await getWriter(), path, rows);
                    paths.push(path);
                } else if (fromShards && zip?.file(source) && !needsPacking(rows)) {
                    const path = nextPath();
                    originalPaths.set(path, source);
                    paths.push(path);
                } else {
                    // A tiny JSON page can point to hundreds of large images. Bound
                    // expansion during unpack by splitting on actual image bytes.
                    let group: any[] = [], bytes = 0, grouped = 0;
                    const flush = async () => {
                        const path = nextPath();
                        if (fromShards) {
                            const writer = await getWriter();
                            await writer.add(path, JSON.stringify(group), { compression: 'STORE' });
                        } else loadedPages.set(path, group);
                        paths.push(path);
                        grouped += group.length;
                        if (grouped < rows.length) report(pageLabels[field], done + grouped, count);
                        group = []; bytes = 0;
                    };
                    for (const row of rows) {
                        const size = { bytes: 0 };
                        const packed = needsPacking(row) ? await encode(row, size) : row;
                        if (!fromShards) size.bytes += (JSON.stringify(packed)?.length ?? 0) * 2;
                        if (group.length && (bytes + size.bytes > IMAGE_PAGE_BYTES || group.length >= 1024)) await flush();
                        group.push(packed); bytes += size.bytes;
                    }
                    if (group.length) await flush();
                }
                done += rows.length;
                report(pageLabels[field], done, count);
            }
            prepared += done;
        }
        if (staging) {
            staged = await staging.close();
            stagedZip = await openBackupZip(staged.blob);
        }
        files.set('user-spaces.json', JSON.stringify({ format: 'sully-user-spaces', version: paged.has('memoryVectors') ? 2 : 1,
            mode: data.collaborationBackupMode === 'text_only' ? 'text_only' : 'full',
            spaces: [{ id: 'default', name: data.userProfile?.name || '独立用户', local: await encode(local), stores }], settings: {}, blobs,
        }));
        const file = (path: string) => {
            // On a CRC error probe the real backup, not the synthetic manifest.
            if (path === 'manifest.json' && zip) return { async: () => assertBackupStillReadable(zip) };
            const source = originalPaths.get(path);
            if (source) return zip.file(source);
            const rows = loadedPages.get(path);
            if (rows) return { async: async () => JSON.stringify(rows) };
            if (!files.has(path)) return stagedZip?.file(path) ?? null;
            return {
                async: async (type: string) => {
                    const value = files.get(path)!;
                    if (value instanceof Blob) return type === 'string' ? value.text() : new Uint8Array(await value.arrayBuffer());
                    return type === 'string' ? typeof value === 'string' ? value : new TextDecoder().decode(value)
                        : typeof value === 'string' ? new TextEncoder().encode(value) : value;
                },
            };
        };
        return await importUserSpaces({ file }, false, { ...hooks, asNewUsers: true,
            onProgress: hooks.onProgress && (p => hooks.onProgress!({ ...p, ratio: PREPARE_SHARE + p.ratio * (1 - PREPARE_SHARE) })),
        });
    } finally {
        await stagedZip?.close();
        if (staged) await staged.dispose();
        else await staging?.abort();
    }
}
