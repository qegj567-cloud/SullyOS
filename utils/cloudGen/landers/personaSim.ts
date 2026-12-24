/**
 * 人格模拟的代跑落地。
 *
 * 校验与本机直连共用 validatePersonaScriptResponse：截断、被安全策略拦下、解析不了、结尾不是 end
 * 都按失败收尾，报的错与本机一字不差。通过的照本机的样子归档进 phoneState.simLogs。
 *
 * 落地常在 React 之外（重开页面后补收），归档和同步回内存都由 archivePersonaSimLog 做。
 */

import { openNoticeTarget } from '../../openNotice';
import {
    archivePersonaSimLog,
    createPersonaSimLog,
    PERSONA_SIM_CLOUD_FAILED,
    validatePersonaScriptResponse,
} from '../../personaSimLog';
import { personaSimStore } from '../../personaSimStore';
import { claimCloudGenSave, dismissCloudGenJob, updateCloudGenJob } from '../registry';
import type { CloudGenLander } from '../types';

/** 入口交任务时存进登记表的上下文；logId 在落地后补上，重开页面时指示条靠它显示「就绪」。 */
export interface PersonaSimCloudContext {
    mode: 'daily' | 'event';
    theme: string;
    logId?: string;
}

export const lander: CloudGenLander = {
    async land(response, record) {
        const ctx = (record.context || {}) as Partial<PersonaSimCloudContext>;
        const mode = ctx.mode === 'event' ? 'event' : 'daily';
        const theme = typeof ctx.theme === 'string' ? ctx.theme : '';

        let script;
        try {
            script = validatePersonaScriptResponse(response);
        } catch (error) {
            // 内容本身不合格，重来多少次都一样：按失败收尾（results.ts 标失败并调 onFailed 走失败提示）。
            return { failed: { code: 'invalid-output', message: error instanceof Error ? error.message : '演出生成失败' } };
        }

        if (!claimCloudGenSave(record.jobId)) return 'discarded';
        // id 跟着 job 走：落地中途断掉、结果再来一次也只留一条。
        const log = { ...createPersonaSimLog(script, mode, theme), id: `sim-${record.jobId}` };
        if (!await archivePersonaSimLog(record.charId, log)) return 'discarded';
        personaSimStore.rememberCloudScript(record.jobId, script);
        updateCloudGenJob(record.jobId, { context: { mode, theme, logId: log.id } satisfies PersonaSimCloudContext });
        return 'landed';
    },

    async onFailed(record) {
        // 失败提示走全局指示条（与本机失败同一句），之后不用再提。判丢的留在登记表里，结果晚到还能落地。
        dismissCloudGenJob(record.jobId);
        window.dispatchEvent(new CustomEvent(PERSONA_SIM_CLOUD_FAILED, { detail: { charId: record.charId } }));
    },

    open(record, openApp) {
        openNoticeTarget({ kind: 'check-phone', charId: record.charId, type: 'persona' }, openApp);
    },
};
