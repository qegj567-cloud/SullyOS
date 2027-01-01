import { getPostOfficeBase } from './postOffice';
import { isBifangBase, SIGNAL_ARCHIVE_REVISION as revision } from './bifangConfig';
import { packageHas } from '../iosPackage';

/** 已经核对完成的身份；换了身份码、后端或归档版本就重新可认领。 */
const KEY = 'signal_ownership_recovery';

/** 本机还能认领的身份。没有身份、用自建后端、已经核对完成，或此版本不带诗集（docs/ios-package.md）时为空。 */
function claimableIdentity(): { device: string; base: string } | null {
    if (!packageHas('signalPoetry')) return null;
    try {
        const device = localStorage.getItem('vr_po_device') || '';
        const base = getPostOfficeBase();
        if (!device || device === 'dev-anonymous' || !isBifangBase(base)) return null;
        let done: any = null;
        try { done = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* 记录损坏当作还没核对过，重新核对没有副作用 */ }
        return done?.completed === true && done.device === device && done.base === base && done.revision === revision
            ? null : { device, base };
    } catch (error) {
        console.warn('[signal] 本机身份无法读取，不提供旧诗认领', error);
        return null;
    }
}

export const canClaimOldLines = (): boolean => claimableIdentity() !== null;

/**
 * 请彼方服务端向旧后端核实这台设备写过的诗句。rejected 是旧后端给了记录、但和诗集对不上
 * （归属冲突、正文不一致、标记不全），再等也不会成功；failed 是没拿到记录，可以稍后再试。
 * 旧后端已经不归项目控制，设备标识只能在用户点「认领旧诗句」时送出：不要在启动、读诗集或定时器里调用，失败也不自动重试。
 * 不上传角色名和本地署名记录。
 */
export async function claimOldLines(): Promise<'done' | 'rejected' | 'failed'> {
    const identity = claimableIdentity();
    if (!identity) return 'failed';
    const { device, base } = identity;
    try {
        const response = await fetch(`${base}/poem/recover-ownership`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ device }), signal: AbortSignal.timeout(20_000),
        });
        const result = await response.json();
        if (!response.ok || result?.ok !== true || result.completed !== true || result.revision !== revision) {
            console.warn('[signal] 旧诗认领未完成', { status: response.status, stage: result?.stage, legacyStatus: result?.legacyStatus });
            return result?.stage === 'validate-claims' ? 'rejected' : 'failed';
        }
    } catch (error) {
        console.warn('[signal] 旧诗认领请求失败', error);
        return 'failed';
    }
    try {
        // 请求途中可能导入了别的身份，只给当时那一个记完成。
        if (localStorage.getItem('vr_po_device') === device && getPostOfficeBase() === base) {
            localStorage.setItem(KEY, JSON.stringify({ device, base, revision, completed: true }));
        }
    } catch (error) { console.warn('[signal] 认领完成标记未保存，服务端已记完成', error); }
    return 'done';
}
