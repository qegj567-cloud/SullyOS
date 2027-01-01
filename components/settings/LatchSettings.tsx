import React, { useEffect, useState } from 'react';
import { useOS } from '../../context/OSContext';
import { INSTALLED_APPS } from '../../constants';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { FIELD_CLASS, FIELD_LABEL_CLASS, INLINE_BUTTON_CLASS, ROW_SUB_CLASS, ROW_TITLE_CLASS } from '../os/fieldStyles';
import { releaseAllAppLocksByUser, syncPhoneLock } from '../../utils/appLockActions';
import { trackLatchAllowSite, trackLatchConnect, trackLatchDisconnect } from '../../utils/appLockAnalytics';
import { IS_IOS_PACKAGE, IS_PACKAGED_APP } from '../../utils/iosPackage';
import { allowLatchSite, fetchMissingSiteLists, LatchError } from '../../utils/latch';
import { activeLatch, connectLatch, disconnectLatch, parseLatchKey, refreshLatchPresets, useLatchConnection } from '../../utils/latchConnection';

const APP_STORE_URL = 'https://apps.apple.com/app/id6841789282';
const SECONDARY_BUTTON = 'px-4 py-2.5 rounded-2xl bg-slate-100 text-slate-600 text-sm font-medium text-center active:scale-[0.98] transition disabled:opacity-40 disabled:active:scale-100';

const HINT = 'text-xs leading-relaxed text-slate-500';

/** 这个网页的域名。安装包没有，本机和 IP 地址加不进域名白名单。 */
const siteHost = (): string | null => {
    const host = window.location.hostname;
    return IS_PACKAGED_APP || !host.includes('.') || /^[\d.]+$/.test(host) ? null : host;
};

const connectError = (error: unknown): string => {
    const code = error instanceof LatchError ? error.code : '';
    if (code === 'invalid_key') return '密钥无效，请在 Latch 中重新复制';
    return code === 'no_response' ? '无法连接 Latch，请检查网络后重试' : 'Latch 返回错误，请稍后重试';
};

/** 「应用锁」里的 Latch 连接：连接后角色可以锁定手机。行为见 docs/app-lock.md「锁手机」。 */
export default function LatchSettings() {
    const { characters, userProfile, addToast } = useOS();
    const { requestConfirm, confirmDialog } = useConfirmDialog();
    const connection = useLatchConnection();
    const [input, setInput] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    /** 还没放行这个网站的白名单；null 是还不知道。 */
    const [missingLists, setMissingLists] = useState<string[] | null>(null);
    const host = siteHost();
    const key = connection?.key;

    const checkSite = async (): Promise<string[] | null> => {
        const presets = await refreshLatchPresets();
        const access = activeLatch();
        if (!host || !presets || !access) return null;
        return fetchMissingSiteLists(access, presets, host);
    };
    useEffect(() => {
        if (!key) return;
        // 打开这一页、刚连接上时核对手机锁：要解除的那把先得列出来
        void syncPhoneLock();
        let current = true;
        checkSite().then(
            lists => { if (current) setMissingLists(lists); },
            cause => console.warn('[latch] 未能查询网站白名单', cause),
        );
        return () => { current = false; };
    }, [key]);

    const connect = async () => {
        setError('');
        const parsed = parseLatchKey(input);
        if (!parsed) {
            setError('密钥格式有误');
            trackLatchConnect('format');
            return;
        }
        setBusy(true);
        try {
            await connectLatch(parsed);
            setInput('');
            trackLatchConnect();
        } catch (cause) {
            console.warn('[latch] 连接失败', cause);
            setError(connectError(cause));
            trackLatchConnect(cause);
        } finally {
            setBusy(false);
        }
    };

    const disconnect = async () => {
        const ok = await requestConfirm({
            title: '断开 Latch？',
            message: '断开后角色无法锁定手机，角色设置的手机锁定将同时结束。重新连接时需再次填写密钥。',
            confirmText: '断开连接',
            variant: 'warning',
        });
        if (!ok) return;
        setBusy(true);
        trackLatchDisconnect();
        try {
            const { phone } = await releaseAllAppLocksByUser({ characters, apps: INSTALLED_APPS, userProfile, phoneOnly: true });
            if (phone === 'locked') addToast('已断开连接，但未能结束手机上的锁定，到期后自动解除', 'error');
            if (phone === 'unknown') addToast('已断开连接，但未能向 Latch 确认手机是否仍被角色锁定', 'error');
        } catch (cause) {
            console.warn('[latch] 断开时的聊天记录写入失败', cause);
            addToast('已断开连接，但聊天记录写入失败', 'error');
        } finally {
            disconnectLatch();
            setMissingLists(null);
            setBusy(false);
        }
    };

    const allowSite = async () => {
        setBusy(true);
        try {
            const lists = await checkSite();
            const access = activeLatch();
            if (!lists || !access || !host) throw new LatchError('no_response');
            await allowLatchSite(access, lists, host);
            setMissingLists([]);
            trackLatchAllowSite(true);
        } catch (cause) {
            console.warn('[latch] 加入网站白名单失败', cause);
            trackLatchAllowSite(false);
            addToast(cause instanceof LatchError && cause.code === 'sites_limit_reached'
                ? 'Latch 的网站白名单已满，需移除部分网站后才能加入'
                : '加入白名单失败，请检查 Latch 连接后重试', 'error');
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="border-t border-slate-100 pt-3 space-y-3">
            <div className="text-xs font-bold text-slate-500">锁定手机</div>

            {connection && (
                <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                        <span className={ROW_TITLE_CLASS}>Latch</span>
                        <span className={`${ROW_SUB_CLASS} break-words`}>
                            {connection.invalid ? '密钥已失效，请重新填写' : connection.presets.length ? `白名单预设：${connection.presets.join('、')}` : '已连接'}
                        </span>
                    </div>
                    <button type="button" disabled={busy} onClick={disconnect} className={INLINE_BUTTON_CLASS}>断开连接</button>
                </div>
            )}

            {(!connection || connection.invalid) && (
                <>
                    {!connection && <p className={HINT}>连接 Latch 后，角色可以锁定 iPhone 和 iPad，仅保留白名单中的 App 和网站。</p>}
                    <label className="block">
                        <span className={FIELD_LABEL_CLASS}>Latch 密钥</span>
                        <input type="password" autoComplete="off" value={input} onChange={e => { setInput(e.target.value); setError(''); }}
                            placeholder="密钥或 MCP 网址" className={FIELD_CLASS} />
                        {error && <span role="alert" className="block mt-1.5 mx-1 text-xs text-red-600">{error}</span>}
                    </label>
                    <div className="flex gap-2">
                        <a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer" className={`${SECONDARY_BUTTON} flex-1`}>前往 App Store</a>
                        <button type="button" disabled={busy || !input.trim()} onClick={connect}
                            className="flex-1 px-4 py-2.5 rounded-2xl bg-primary-fill text-on-primary text-sm font-medium active:scale-[0.98] transition disabled:opacity-40 disabled:active:scale-100">
                            {busy ? '正在连接' : '连接'}
                        </button>
                    </div>
                </>
            )}

            {connection && !connection.invalid && host && (missingLists?.length === 0
                ? <p className={HINT}>当前网站已在 Latch 的白名单中</p>
                : <button type="button" disabled={busy} onClick={allowSite} className={`${SECONDARY_BUTTON} w-full break-all`}>将 {host} 加入 Latch 白名单</button>)}
            {connection && !connection.invalid && IS_IOS_PACKAGE && <p className={HINT}>请在 Latch 的白名单中勾选糯米机，手机锁定时仍可打开。</p>}
            {confirmDialog}
        </div>
    );
}
