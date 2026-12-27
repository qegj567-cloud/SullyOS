/**
 * 使用用户空间视图里的逻辑键。这里仅决定存放位置与可再生数据的备份例外。
 * 密钥、授权、已读、待交付和去重记录仍按各自的备份规则处理。
 * 不能按名称中是否含有 cache、log、token 等片段推断内容可丢弃。
 */

/** 旧版同源 iframe 绕过用户空间视图，把空间编号拼进了草稿键。 */
export function parseLegacyCreatorDraftKey(key: string): { spaceId: string; key: string } | null {
    const match = /^like520_cc_draft_k_(u_[a-zA-Z0-9_-]+):/.exec(key);
    if (!match) return null;
    // 未指定 draftKey 的 520 活动旧格式为「空间:模式:名字」，统一成默认用户的格式，
    // 这样把个人备份迁入独立用户后，同一个角色仍能按名字找到草稿。
    const suffix = key.slice(match[0].length);
    const logical = /^(char|user):/.test(suffix) ? suffix.replace(':', '_') : 'k_' + suffix;
    return { spaceId: match[1], key: 'like520_cc_draft_' + logical };
}

// 音乐响应和歌词改用内存缓存。用户自己的合辑和播放队列另有持久记录。
export function isObsoleteMusicCacheKey(key: string): boolean {
    return key === 'sully_music_api_cache_v1'
        || key === 'sully_char_lyric_meta_v1'
        || key.startsWith('sully_char_lyric_v1_');
}

// 可重新拉取的条目和本机诊断记录。模型名单只来自 /models，手填模型在各自配置中。
const cachedDocuments = new Set([
    'os_available_models', 'os_vision_available_models', 'sullyos_endpoint_models_v1',
    'sullyos_weather_widget_cache_v1', 'sullyos_notice_custom_app_catalog_v1',
    'sullyos_notice_custom_app_review_list_v1',
    'instant_push_trace_log_v1', 'sullyos.devDebug.log.v1', 'push_last_subscribe_failure_v1',
    'amsg2_native_apns_avatars_v1', // 只记录已同步到本机通知扩展的头像指纹
]);

const cachedPrefixes = ['sullyos.devDebug.log.v1.', 'user_holidays_v1_', 'ace-step:version:'];

function isCachedDocument(key: string): boolean {
    return cachedDocuments.has(key) || cachedPrefixes.some(prefix => key.startsWith(prefix));
}

/** 各种导出和恢复共用。数据库打不开时也要能记下启动诊断，因此这几类诊断单独留在浏览器。 */
export function isDisposableLocalKey(key: string): boolean {
    return isObsoleteMusicCacheKey(key) || isCachedDocument(key)
        || key === 'sully_db_open_diagnostics_v1'
        || key.startsWith('sully_db_open_diagnostics_v2_')
        || key.startsWith('sully_db_open_checkpoint_v2_')
        || key === 'mp_vector_compact_scan_v1';
}

const documents = new Set([
    // 全局配置与选择范围。共有字段和各面具自己的选择分别保存。
    'os_api_config', 'os_api_presets', 'os_memory_palace_config', 'os_remote_vector_config',
    'os_cloud_backup_config', 'os_realtime_config', 'os_user_location_privacy_v1',
    'aetheros.mcp.servers', 'space_selection:aetheros.mcp.servers',
    'space_selection:os_realtime_config', 'space_selection:os_user_location_privacy_v1',
    'check_phone_api', 'study_api_config', 'world_home_api', 'push_vapid_v1',
    'aetheros.luckin.mcpToken', 'aetheros.mcd.mcpToken',
    'sully_proxy_worker_url', 'sully_proxy_worker_url_v1', 'sullyos_custom_app_proxy_v1', 'browser_brave_key',
    'sully_firecrawl_api_key', 'sully_firecrawl_api_key_v1', 'sully_video_parse_key_v1',
    'sully:tikhub:key:v1', 'qqBridge:wsUrl', 'qqBridge:token', 'qqBridge:whitelist',
    'os_xhs_spider_v3_session', 'sullyos_dev_fake_llm_v1',

    // 用户作品、配置和外观。旧白框收藏还要交给编辑器做内容迁移。
    'sully_music_cfg_v1', 'sully_music_local_album_v1', 'sully_music_state_v1',
    'os_theme', 'sullyos_system_style_state_v1', 'sully_chrome_css_presets_v1', 'acnh_wallpaper_backup',
    'sully_navigation_ball_appearance_v1', 'sully_navigation_ball_slots_v1',
    'tama_style_v2', 'mg_style_v1', 'tama_board_img', 'tama_board_fg',
    'sully.home.photo-look-library.v1', 'sully.home.photo-lettering.v1',
    'sully_story_theater_appearance_v1', 'sully-call-fake-camera-image-v1',
    'sully-call-preferences-v1', 'sully-beauty-author-identity-v1',
    'sully-beauty-author-session-v1', 'sully-beauty-author-defaults-v1',
    'sully-beauty-usage-v1', 'sully-beauty-repo-status-v1',
    'sullyos_notice_custom_app_model_usage_v1', 'sullyos_notice_custom_app_revoke_ack_v1',

    // 内容、模板和活动进度。vr_fishing_market_v1 由 marketStore 单独核对迁入。
    'chat_archive_prompts', 'character_refine_prompts', 'study_tutor_presets',
    'os_pending_diary_writes', 'os_dream_collection', 'world_custom_styles',
    'os_char_groups_expanded', 'os_app_lock_settings_v1', 'os_app_locks_v1', 'os_disabled_apps_v1', 'spark_char_handles',
    'vr_sar_club_state_v1', 'vr_sar_simulations_v1', 'vr_sar_gacha_state_v1',
    'vr_sar_module_shop_v1', 'vr_sar_club_v1', 'vr_sar_gacha_v1',
    'vr_po_base', 'vr_po_admin_token', 'signal_my_authorship', 'signal_my_lines', 'signal_whisper',
    'vr_schedules', 'vr_last_fire', 'vr_fail_streak', 'world_tick_slots', 'world_tick_fired',
    'vr_last_fire_map', 'world_home_schedules', 'world_home_last_fire_map',

    // 「导入中」标记和恢复后的云端清理标记。恢复动第一张表之前要确定它们已经落盘：浏览器攒一阵才把
    // localStorage 写进磁盘，整个进程被结束时会丢，而那时主库可能已经换了一半。
    'sullyos_import_in_progress_v1', 'amsg2_owner_check_after_import',

    // 旧应用数据先腾出浏览器空间，交给相应的旧版导入器核对并迁入正式表。
    'room_custom_assets', 'bank_custom_furniture_assets_v1', 'spark_user_bg', 'spark_social_profile',
    'vr_world_api', 'vr_world_api_log',
]);

const documentPrefixes = [
    'chat_draft_', 'groupchat_draft_', 'like520_cc_draft_',
    'chat_translate_subtitle_', 'chat_translate_style_', 'chat_translate_lang_',
    'chat_translate_source_lang_', 'chat_translate_enabled_', 'chat_translate_expanded_',
    'os_mp_recall_receipts_', 'os_conversation_engagement_v2:', 'sully_last_innerstate_',
    'mp_digestRounds_', 'mp_lastDigest_',
    'amsg2_cloud_gen_pending_v1:', 'sullyos_qixi_memory_bundle_v', 'sullyos_qixi_dual_layer_v',
    'sullyos.devDebug.sarExpressionReview.v1.', 'vr_user_bm_', 'ace-step:voice:',
    'tama_board_img_', 'tama_board_fg_',
];

/**
 * 页面首次读取前由文档库装入。启动选择、协议、数据库升级用到的记忆水位、
 * 跨页锁和只作诊断的中断留痕留在原处。未登记的键不擅自搬动。
 */
export function isLocalDocumentKey(key: string): boolean {
    return documents.has(key) || isCachedDocument(key) || documentPrefixes.some(prefix => key.startsWith(prefix));
}

/** 写进报错日志的键名。前缀后面可能是角色名或编号，日志会发给别人看，所以只留登记过的部分。 */
export function localDocumentLabel(key: string): string {
    if (documents.has(key) || cachedDocuments.has(key)) return key;
    const prefix = [...documentPrefixes, ...cachedPrefixes].find(item => key.startsWith(item));
    return prefix ? prefix + '…' : '未登记的键';
}

/** 输入框里还没发出的文字。各种备份都原样进出，不解析、不置空。 */
export const isChatDraft = (key: string) => /^(?:group)?chat_draft_.+/.test(key);
