import { describe, expect, it } from 'vitest';
import {
    isDisposableLocalKey, isLocalDocumentKey, isObsoleteMusicCacheKey, parseLegacyCreatorDraftKey,
} from './localDocumentKeys';

describe('用户空间中的逻辑键分类', () => {
    it('迁移配置、作品、阅读状态和待交付内容，保留其原有备份资格', () => {
        for (const key of [
            'os_api_config', 'os_api_presets', 'os_user_location_privacy_v1',
            'space_selection:aetheros.mcp.servers', 'space_selection:os_realtime_config',
            'sully_chrome_css_presets_v1', 'sully_music_state_v1', 'sully_music_local_album_v1',
            'sully-beauty-author-session-v1', 'sully-beauty-usage-v1',
            'os_theme', 'chat_draft_char-id', 'groupchat_draft_123', 'collaboration_draft_session-1', 'like520_cc_draft_k_vr:123',
            'vr_user_bm_book1', 'vr_sar_simulations_v1', 'signal_my_authorship',
            'signal_my_lines', 'os_pending_diary_writes', 'amsg2_cloud_gen_pending_v1:123',
            'os_conversation_engagement_v2:123', 'os_mp_recall_receipts_123', 'tama_board_fg_123',
            'sullyos.devDebug.sarExpressionReview.v1.123', 'ace-step:voice:example',
            'room_custom_assets', 'bank_custom_furniture_assets_v1', 'spark_user_bg', 'spark_social_profile',
            'vr_world_api', 'vr_world_api_log', 'os_app_locks_v1', 'mp_digestRounds_one', 'mp_lastDigest_one',
        ]) {
            expect(isLocalDocumentKey(key), key).toBe(true);
            expect(isDisposableLocalKey(key), key).toBe(false);
        }
    });

    it('可重建的接口结果和设备日志迁到文档库，但不参与备份', () => {
        for (const key of [
            'os_available_models', 'os_vision_available_models', 'sullyos_endpoint_models_v1',
            'sullyos_weather_widget_cache_v1', 'sullyos_notice_custom_app_catalog_v1',
            'user_holidays_v1_2026', 'ace-step:version:host', 'push_last_subscribe_failure_v1',
            'instant_push_trace_log_v1', 'sullyos.devDebug.log.v1', 'sullyos.devDebug.log.v1.other',
            'amsg2_native_apns_avatars_v1',
        ]) {
            expect(isDisposableLocalKey(key), key).toBe(true);
            expect(isLocalDocumentKey(key), key).toBe(true);
            expect(isObsoleteMusicCacheKey(key), key).toBe(false);
        }
    });

    it('启动诊断和过时的音乐缓存不进入文档库或备份，只清理音乐缓存', () => {
        for (const key of [
            'sully_db_open_diagnostics_v1', 'sully_db_open_checkpoint_v2_default',
            'sully_db_open_diagnostics_v2_u_a', 'mp_vector_compact_scan_v1',
            'sully_music_api_cache_v1', 'sully_char_lyric_meta_v1', 'sully_char_lyric_v1_123',
        ]) {
            expect(isDisposableLocalKey(key), key).toBe(true);
            expect(isLocalDocumentKey(key), key).toBe(false);
            expect(isObsoleteMusicCacheKey(key), key).toBe(/^(sully_char_|sully_music_)/.test(key));
        }
    });

    it('保留同步运行标记，拒绝按关键词猜测未知键', () => {
        for (const key of [
            'sully_space:u_other:os_api_config', 'sully_space:u_other:sully_music_api_cache_v1',
            'mp_lastMsgId_alice', 'sullyos.devDebug.log.v10', 'sully_music_api_cache_v11',
            'my_cache', 'custom_log', 'user_token', 'like520_cc_draft', '',
        ]) {
            expect(isDisposableLocalKey(key), key).toBe(false);
            expect(isLocalDocumentKey(key), key).toBe(false);
        }
    });
});

it('旧捏人器草稿只剥离非默认空间前缀，保留角色名中的冒号和换行符', () => {
    expect(parseLegacyCreatorDraftKey('like520_cc_draft_k_u_a-A9_1:char:小\n白')).toEqual({
        spaceId: 'u_a-A9_1', key: 'like520_cc_draft_char_小\n白',
    });
    expect(parseLegacyCreatorDraftKey('like520_cc_draft_k_u_1:user:小:白')).toEqual({
        spaceId: 'u_1', key: 'like520_cc_draft_user_小:白',
    });
    expect(parseLegacyCreatorDraftKey('like520_cc_draft_k_u_1:vr_123')).toEqual({
        spaceId: 'u_1', key: 'like520_cc_draft_k_vr_123',
    });
    for (const key of ['like520_cc_draft_char_u_1:a', 'like520_cc_draft_k_vr:001',
        'like520_cc_draft_k_u_:a', 'sully_space:u_a:like520_cc_draft_k_u_b:evil']) {
        expect(parseLegacyCreatorDraftKey(key)).toBeNull();
    }
});
