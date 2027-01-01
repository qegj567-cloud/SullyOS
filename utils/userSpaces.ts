import { documentStorage, nativeLocalStorage, physicalKeys, initializeLocalDocuments } from './localDocuments';
import { registerStorageKeys, storageKeys } from './storageKeyList';
export { storageKeys };

/** Session-pinned storage boundary. A running page never follows another tab's selection. */
export const DEFAULT_SPACE_ID = 'default';
const CATALOG_KEY = 'sully_user_spaces_v1';
const ACTIVE_KEY = 'sully_active_user_space_v1';
const PREFIX = 'sully_space:';
export const SPACE_DELETIONS_KEY = 'sully_space_deletions_v1';
export interface UserSpace { id: string; name: string }
const raw = documentStorage;
if (raw) registerStorageKeys(raw, physicalKeys);
export const rawSpaceStorage = raw;
const deletionJournal = (): Record<string, { done?: boolean } | undefined> => JSON.parse(raw?.getItem(SPACE_DELETIONS_KEY) || '{}');
/** 有删除记录就算，包括已经删完的：旧标签页据此停止写入。 */
export const isUserSpaceDeleting = (id: string) => !!deletionJournal()[id];
/** 已经删完，本机没有这个用户了。 */
export const isUserSpaceDeleted = (id: string) => !!deletionJournal()[id]?.done;
export function assertUserSpaceAvailable(id: string) {
    if (isUserSpaceDeleting(id)) throw new Error('该用户正在删除，请在用户空间中继续完成删除');
}
/** An explicitly imported full backup may restore a deleted ID, never a half-finished deletion. */
export function prepareUserSpaceRestore(id: string, apply = false) {
    const journal = deletionJournal(), entry = journal[id];
    if (!entry) return;
    if (!entry.done) throw new Error('请先完成该用户的删除，再恢复备份');
    if (apply) { delete journal[id]; raw?.setItem(SPACE_DELETIONS_KEY, JSON.stringify(journal)); }
}
export const userSpaceSessionLock = (id: string) => `sully-user-space-session:${id}`;
const changeListeners = new Set<(key: string) => void>();
export function subscribeSpaceStorageChanges(listener: (key: string) => void) {
    changeListeners.add(listener); return () => { changeListeners.delete(listener); };
}
/**
 * 用户对外显示的名字：个人档案里的优先，其次是目录里的。
 * 默认空间的档案初始名字是「用户」，没改过就等于没起名，写「默认用户」；其他空间的名字都是用户自己填的，照原样。
 */
export function spaceDisplayName(space: Pick<UserSpace, 'id' | 'name'>, profileName?: unknown): string {
    const names = [profileName, space.name].map(name => typeof name === 'string' ? name.trim() : '').filter(Boolean);
    return names.find(name => space.id !== DEFAULT_SPACE_ID || name !== '用户') ?? '默认用户';
}
const validId = (id: unknown): id is string => typeof id === 'string' && /^(default|u_[a-zA-Z0-9_-]+)$/.test(id);

export function listUserSpaces(): UserSpace[] {
    const text = raw?.getItem(CATALOG_KEY);
    if (!text) return [{ id: DEFAULT_SPACE_ID, name: '默认用户' }];
    const entries = JSON.parse(text);
    if (!Array.isArray(entries) || !entries.length || entries.some(s => !validId(s?.id) || typeof s.name !== 'string')
        || new Set(entries.map(s => s.id)).size !== entries.length) throw new Error('用户空间目录损坏，请从备份恢复；原数据未改动');
    return entries;
}
export const SESSION_SPACE_ID = (() => {
    const id = raw?.getItem(ACTIVE_KEY) || DEFAULT_SPACE_ID;
    const spaces = listUserSpaces().filter(s => !isUserSpaceDeleting(s.id));
    return spaces.some(s => s.id === id) ? id : spaces[0]?.id || DEFAULT_SPACE_ID;
})();
export function spaceDatabaseName(base: string, id = SESSION_SPACE_ID): string {
    if (!validId(id)) throw new Error('无效的用户空间编号');
    return id === DEFAULT_SPACE_ID ? base : `${base}__${id}`;
}
export function saveUserSpaces(spaces: UserSpace[]) {
    if (!spaces.length || spaces.some(s => !validId(s.id) || !s.name.trim()) || new Set(spaces.map(s => s.id)).size !== spaces.length) throw new Error('无效的用户空间目录');
    raw?.setItem(CATALOG_KEY, JSON.stringify(spaces));
}
export function selectUserSpace(id: string) {
    assertUserSpaceAvailable(id);
    if (!listUserSpaces().some(s => s.id === id)) throw new Error('用户空间不存在');
    raw?.setItem(ACTIVE_KEY, id);
}

// System connection/preferences remain shared. Everything else is private by default.
const sharedKeys = new Set([
    // The boot gate and canary UI read these device-level channel states across spaces.
    'sullyos_release_channel', 'sullyos_canary_boot_attempts', 'sullyos_canary_fallback_notice', 'sullyos_channel_arrival',
    'sullyos_canary_welcomed', 'sullyos_canary_dot_hidden', 'sullyos_canary_changelog_seen',
    'amsg2_pending_llm_creds', 'amsg2_llm_cred_fingerprints', 'amsg2_pending_tool_config', 'amsg2_pending_tool_config_version', 'amsg2_state_clock_watermark',
    // 恢复备份后的云端对账标记：云端只有一份，恢复后可能切到别的用户，打开哪个用户都要能接着做。
    'amsg2_owner_check_after_import',
    // 救援模式警告跟着全局那一份 2.0 后台走，切用户空间不能让它消失。
    'amsg2_rescue_alert_v1',
    // 调试面板换假模型前的 API 备份：os_api_config 是全局的，备份也得全局，换了用户空间照样能换回来。
    'sullyos_dev_fake_llm_v1',
    // 「减弱模糊」是针对这台设备性能的选择，各空间共用；index.html 的内联脚本在首屏前按原键名直接读它。
    'sullyos_reduced_blur_v1',
    // iOS 自动备份的设置和状态：一份备份打包全部用户，设置也是这台设备的，不分空间（不进备份由 privateLocalExcluded 管）。
    'sullyos_auto_backup_v1',
    'os_api_config', 'os_api_presets', 'os_available_models', 'os_vision_available_models', 'sullyos_endpoint_models_v1', 'sullyos_emotion_api_migrated_v1', 'os_analytics', 'os_analytics_counted_on', 'os_memory_palace_config',
    'os_user_location_privacy_v1', 'os_remote_vector_config', 'os_cloud_backup_config', 'os_backup_preferences_v1', 'os_realtime_config',
    'sully_proxy_worker_url_v1', 'sullyos_custom_app_proxy_v1', 'sullyos_latch_v1', 'sullyos_phone_lock_v1', 'push_vapid_v1', 'study_api_config', 'check_phone_api',
    'sully_music_cfg_v1', 'os_first_use_memory_guide_v1', 'os_first_use_skip_vector_v1', 'os_first_use_main_api_for_memory_v1', 'sullyos_backup_reminder', 'os_thinking_help_seen_v1',
    'world_home_api', 'browser_brave_key', 'browser_use_real_search',
    'aetheros.mcp.servers', 'aetheros.mcp.useNativeTools', 'aetheros.mcp.allowCloudDestructive', 'aetheros.luckin.mcpToken',
    'aetheros.luckin.mcpEnabled', 'aetheros.mcd.mcpToken', 'aetheros.mcd.mcpEnabled',
    'sullyos_disclaimer_accepted',
    'sullyos_deployment_notice_v1_accepted', 'sullyos_user_holidays_intro_v1',
    'sullyos_real_location_intro_v1_seen', 'sullyos_navigation_ball_intro_v1_seen',
    'sullyos_chat_wardrobe_update_v2_seen', 'sullyos_chat_wardrobe_guide_v2_done',
    'sully_navigation_ball_enabled_v1', 'sully_navigation_ball_position_v1',
    'chat_archive_prompts', 'chat_active_archive_prompt_id', 'character_refine_prompts', 'character_active_refine_prompt_id',
    'study_tutor_presets', 'bm25_mode', 'chat_translate_source_lang', 'chat_translate_lang',
]);
export const isSharedSpaceKey = (key: string) => sharedKeys.has(key)
    || /(?:^|_)(?:api_config|api_key|proxy_url)$/.test(key)
    || /^(?:amsg2_(?:fcm|native|unified|cloud_generations:)|sullyos_(?:update_|notice_)|sully-beauty-author)/.test(key);
const privateKey = (id: string, key: string) => id === DEFAULT_SPACE_ID ? key : `${PREFIX}${id}:${key}`;
const isInternalKey = (key: string) => key.startsWith(PREFIX) || key === CATALOG_KEY || key === ACTIVE_KEY || key === SPACE_DELETIONS_KEY;

/** undefined = another space; null = origin-wide clear. */
export function spaceStorageEventKey(key: string | null, id = SESSION_SPACE_ID): string | null | undefined {
    if (key === null) return null;
    if (key === CATALOG_KEY || key === ACTIVE_KEY || key === SPACE_DELETIONS_KEY) return undefined;
    if (key.startsWith(PREFIX)) {
        const prefix = `${PREFIX}${id}:`;
        return key.startsWith(prefix) ? key.slice(prefix.length) : undefined;
    }
    return isSharedSpaceKey(key) || id === DEFAULT_SPACE_ID ? key : undefined;
}
/** Embedded creator documents bypass the parent's storage facade. */
export function spaceCreatorDraftKey(draft: string | undefined, mode: string, name?: string, id = SESSION_SPACE_ID): string | undefined {
    return id === DEFAULT_SPACE_ID ? draft : `${id}:${draft || `${mode}:${name || 'default'}`}`;
}

/**
 * MCP「适用聊天」的「暂不分配」：空数组一直表示全部聊天可用，所以谁都不能用要存这个保留标识。
 * 它不等于任何角色或群聊编号，前台、云端快照和 Worker 按普通绑定判断，结果都是不可用。
 */
export const MCP_UNASSIGNED_CHATS: readonly string[] = ['__space_unselected__'];

/** Per-space fields inside otherwise global settings. Explicit empty audiences never mean all. */
function splitSettings(key: string, input: any): { shared: any; private: any } | null {
    if (key === 'os_user_location_privacy_v1') {
        const { characterIds, ...shared } = input;
        return { shared, private: { characterIds: characterIds ?? null } };
    }
    if (key === 'os_realtime_config') {
        const { weatherCities, ...shared } = input;
        return { shared, private: { weatherCities: weatherCities || {} } };
    }
    if (key === 'aetheros.mcp.servers' && Array.isArray(input)) {
        return { shared: input.map(({ charIds, ...s }) => s), // 没写 charIds 就是全部聊天，要存成空数组：存 undefined 会被 JSON 丢掉，非默认空间读回来就成了暂不分配
            private: Object.fromEntries(input.map(s => [s.id, s.charIds ?? []])) };
    }
    return null;
}
const MCP_SERVERS_KEY = 'aetheros.mcp.servers';
/**
 * 别的空间要写进 MCP 服务器清单前，先固定默认空间的「适用聊天」。默认空间里没有记录的服务器按全部聊天读（旧数据就是这样存的），
 * 所以这次才出现的服务器要替它记成暂不分配；已有的服务器不动。其余空间没有记录时本来就是暂不分配，不用写。
 */
export function keepDefaultMcpChats(storage: Storage, next: string): void {
    const list = (value: string | null): any[] => { try { const parsed = JSON.parse(value || '[]'); return Array.isArray(parsed) ? parsed : []; } catch { return []; /* 清单损坏时当作没有服务器，原值由写入方处理 */ } };
    const current = list(storage.getItem(MCP_SERVERS_KEY));
    const own = storage.getItem(`space_selection:${MCP_SERVERS_KEY}`);
    const selection = own ? JSON.parse(own) : splitSettings(MCP_SERVERS_KEY, current)!.private;
    for (const { id } of list(next)) {
        if (!Object.hasOwn(selection, id) && !current.some(server => server.id === id)) selection[id] = MCP_UNASSIGNED_CHATS;
    }
    storage.setItem(`space_selection:${MCP_SERVERS_KEY}`, JSON.stringify(selection));
}

export function createSpaceStorage(storage: Storage, id: string): Storage {
    const changed = (key: string) => { if (id === SESSION_SPACE_ID) for (const listener of changeListeners) listener(key); };
    const keys = () => {
        const result: string[] = [];
        const prefix = `${PREFIX}${id}:`;
        for (const k of storageKeys(storage)) {
            if (isSharedSpaceKey(k)) result.push(k);
            else if (id === DEFAULT_SPACE_ID && !isInternalKey(k)) result.push(k);
            else if (id !== DEFAULT_SPACE_ID && k.startsWith(prefix)) result.push(k.slice(prefix.length));
        }
        return [...new Set(result)];
    };
    const view = {
        get length() { return keys().length; },
        key(index: number) { return keys()[index] ?? null; },
        getItem(key: string) {
            key = String(key);
            const value = storage.getItem(isSharedSpaceKey(key) ? key : privateKey(id, key));
            if (!value) return value;
            if (key === 'os_realtime_config' || key === 'aetheros.mcp.servers' || key === 'os_user_location_privacy_v1') {
                const parsed = JSON.parse(value);
                const own = storage.getItem(privateKey(id, `space_selection:${key}`));
                if (key === 'os_user_location_privacy_v1') {
                    const ids = own ? JSON.parse(own).characterIds : id === DEFAULT_SPACE_ID ? parsed.characterIds : [];
                    return JSON.stringify({ ...parsed, characterIds: ids === null ? undefined : ids });
                }
                if (key === 'os_realtime_config') return JSON.stringify({ ...parsed, weatherCities: own ? JSON.parse(own).weatherCities : id === DEFAULT_SPACE_ID ? parsed.weatherCities : {} });
                const selections = own ? JSON.parse(own) : null;
                return JSON.stringify(parsed.map((s: any) => ({ ...s, charIds: selections && Object.prototype.hasOwnProperty.call(selections, s.id) ? selections[s.id] : id === DEFAULT_SPACE_ID ? s.charIds : MCP_UNASSIGNED_CHATS })));
            }
            return value;
        },
        setItem(key: string, value: string) {
            assertUserSpaceAvailable(id);
            key = String(key); value = String(value);
            if (key === 'os_realtime_config' || key === 'aetheros.mcp.servers' || key === 'os_user_location_privacy_v1') {
                const parsed = JSON.parse(value), split = splitSettings(key, parsed);
                if (split) {
                    // Preserve legacy default-space selections before removing them from the global document.
                    if (id !== DEFAULT_SPACE_ID && key === MCP_SERVERS_KEY) keepDefaultMcpChats(storage, value);
                    else if (id !== DEFAULT_SPACE_ID && !storage.getItem(`space_selection:${key}`)) {
                        const old = storage.getItem(key);
                        if (old) { const legacy = splitSettings(key, JSON.parse(old)); if (legacy) storage.setItem(`space_selection:${key}`, JSON.stringify(legacy.private)); }
                    }
                    storage.setItem(privateKey(id, `space_selection:${key}`), JSON.stringify(split.private));
                    storage.setItem(key, JSON.stringify(split.shared)); changed(key); return;
                }
            }
            storage.setItem(isSharedSpaceKey(key) ? key : privateKey(id, key), value);
            changed(key);
        },
        removeItem(key: string) { storage.removeItem(isSharedSpaceKey(key) ? key : privateKey(id, key)); changed(key); },
        clear() { for (const key of keys()) if (!isSharedSpaceKey(key)) storage.removeItem(privateKey(id, key)); changed('*'); },
    };
    registerStorageKeys(view, keys);
    return view as Storage;
}
export const LOCAL_WRITE_ERROR = 'sully-local-write-error';
export function prepareSpaceDocuments(mirroredKeys: readonly string[], rescue = false) {
    return initializeLocalDocuments({
        prefix: PREFIX, space: SESSION_SPACE_ID, isShared: isSharedSpaceKey,
        mirrored: new Set(mirroredKeys),
        change(key, oldValue, newValue) {
            if (typeof window !== 'undefined') window.dispatchEvent(new StorageEvent('storage', {
                key, oldValue, newValue, storageArea: nativeLocalStorage,
            }));
        },
        failure(error, unsaved) {
            if (!unsaved) {
                console.warn('[LocalDocuments] 没读到其他页面的设置改动，本页继续使用现有的值', error);
                return;
            }
            // 提示条只说「没保存」，原因和涉及的键名进「查看报错」，否则远端用户报上来没有任何线索。
            const where = typeof document === 'undefined' ? '' : document.visibilityState === 'hidden' ? '（页面在后台）' : '（页面在前台）';
            console.error(`[LocalDocuments] 本机数据没有保存${where}：${unsaved.join('、')}`, error);
            if (typeof window !== 'undefined') window.dispatchEvent(new Event(LOCAL_WRITE_ERROR));
        },
    }, rescue);
}
export function installSpaceStorage() {
    if (typeof window === 'undefined' || !raw) return;
    // Hold a cross-tab lease for the page lifetime; deletion never races an open space.
    if (navigator.locks?.request) {
        void navigator.locks.request(userSpaceSessionLock(SESSION_SPACE_ID), { mode: 'shared' }, () =>
            new Promise<void>(() => { /* Released by the browser when this document is destroyed. */ }));
    }
    const view = createSpaceStorage(raw, SESSION_SPACE_ID);
    Object.defineProperty(window, 'localStorage', { configurable: true, value: view });
    const forwarded = new WeakSet<Event>();
    window.addEventListener('storage', event => {
        if (forwarded.has(event) || event.storageArea !== nativeLocalStorage) return;
        const key = spaceStorageEventKey(event.key);
        event.stopImmediatePropagation();
        if (key === undefined) return;
        const next = new StorageEvent('storage', { key, oldValue: event.oldValue, newValue: key && isSharedSpaceKey(key) ? view.getItem(key) : event.newValue, storageArea: nativeLocalStorage, url: event.url });
        forwarded.add(next); window.dispatchEvent(next);
    }, true);
}
/** Clear only this user's local data, keeping global settings and other users' drafts. */
export function clearUserSpaceLocal(id: string) {
    if (!raw) return;
    const keys = storageKeys(raw);
    for (const key of keys) {
        const own = id === DEFAULT_SPACE_ID
            ? !isInternalKey(key) && !isSharedSpaceKey(key) && !/^like520_cc_draft_k_u_[a-zA-Z0-9_-]+:/.test(key)
            : key.startsWith(`${PREFIX}${id}:`) || key.startsWith(`like520_cc_draft_k_${id}:`);
        if (own) raw.removeItem(key);
    }
    if (id === DEFAULT_SPACE_ID) for (const key of ['os_realtime_config', 'os_user_location_privacy_v1', 'aetheros.mcp.servers']) {
        const value = raw.getItem(key);
        if (value) { const split = splitSettings(key, JSON.parse(value)); if (split) raw.setItem(key, JSON.stringify(split.shared)); }
    }
}
export function readSpaceLocal(id: string): Record<string, string> {
    if (!raw) return {};
    const view = createSpaceStorage(raw, id);
    const data = Object.fromEntries(storageKeys(view).filter(k => !isSharedSpaceKey(k)).map(k => [k, view.getItem(k)!]));
    for (const key of ['os_realtime_config', 'aetheros.mcp.servers']) {
        const value = view.getItem(key);
        if (value) data[`space_selection:${key}`] = JSON.stringify(splitSettings(key, JSON.parse(value))!.private);
    }
    return data;
}
export function sharedSettingForBackup(key: string, value: string): string {
    if (key === 'os_realtime_config' || key === 'aetheros.mcp.servers') return JSON.stringify(splitSettings(key, JSON.parse(value))!.shared);
    return value;
}
export function writeSpaceLocal(id: string, data: Record<string, string>) {
    if (!raw) return;
    const view = createSpaceStorage(raw, id);
    for (const [k, v] of Object.entries(data)) {
        if (isInternalKey(k) || isSharedSpaceKey(k) || typeof v !== 'string') continue;
        view.setItem(k, v);
    }
}
