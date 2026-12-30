import React, { useEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Phone, PhoneDisconnect } from '@phosphor-icons/react';
import { useOS } from '../../context/OSContext';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { AppID } from '../../types';
import { findAppLock, readAppLockSettings, readAppLocks } from '../../utils/appLock';
import { isImageValue, useBlobRefUrl } from '../../utils/blobRef';
import { INCOMING_CALL_EVENT, settleCharInvite, type IncomingCallOffer } from '../../utils/charInvites';
import { trackIncomingCallOutcome, type IncomingCallOutcome } from '../../utils/charInviteAnalytics';
import { useModalOpenMarker } from '../../utils/modalOpenMarker';
import { playRingtoneOnce } from '../../utils/whiteboxSound';
import { warmApp } from '../os/appPreload';

export const RING_MS = 30_000;
const RING_CYCLE_MS = 2_600;
/** 话说出口超过这么久才送到手机（离线补收、推送晚到），就不再响铃，只留「未接来电」。 */
export const RING_FRESH_MS = 2 * 60_000;

/**
 * 角色来电的全屏响铃（docs/character-invites.md）。常驻外壳，在哪个 App 里都会响。
 * 卡片存下时就是「未接来电」，这里只在用户接听或拒接时改状态，不响和没接到都不用再写一次。
 */
export default function IncomingCallHost({ companionActive }: { companionActive: boolean }) {
    const { characters, activeApp, suspendedCall, startCallWithChar } = useOS();
    const [offer, setOffer] = useState<IncomingCallOffer | null>(null);

    const reasonNotToRing = (next: IncomingCallOffer): IncomingCallOutcome | null => {
        if (Date.now() - next.spokenAt > RING_FRESH_MS) return 'late';
        if (document.visibilityState !== 'visible') return 'hidden';
        if (offer || suspendedCall || companionActive || [AppID.Call, AppID.Date, AppID.Companion].includes(activeApp)) return 'busy';
        const now = Date.now();
        const locks = readAppLocks();
        if (findAppLock(locks, 'app', AppID.Call, now)
            || (readAppLockSettings().chatAlsoCall && findAppLock(locks, 'chat', next.charId, now))) return 'locked';
        return null;
    };
    const latest = useRef(reasonNotToRing);
    latest.current = reasonNotToRing;

    useEffect(() => {
        const onOffer = async (event: Event) => {
            const next = (event as CustomEvent<IncomingCallOffer>).detail;
            // 先把电话页加载好再响：点「接听」时要在同一次点按里挂载它并解锁声音，iOS 才肯播放稍后合成的语音。
            let reason = latest.current(next);
            if (!reason) {
                try { await warmApp(AppID.Call); } catch (error) {
                    console.warn('[incomingCall] 电话页加载失败，这通来电不响铃', error);
                    reason = 'unavailable';
                }
            }
            reason ??= latest.current(next);
            if (reason) { trackIncomingCallOutcome(reason); return; }
            // 收起键盘，不然接听键被挡住
            (document.activeElement as HTMLElement | null)?.blur?.();
            setOffer(next);
        };
        window.addEventListener(INCOMING_CALL_EVENT, onOffer);
        return () => window.removeEventListener(INCOMING_CALL_EVENT, onOffer);
    }, []);

    useEffect(() => {
        if (!offer) return;
        const ring = () => {
            if (document.visibilityState !== 'visible') return;
            playRingtoneOnce();
            try { navigator.vibrate?.([350, 200, 350]); } catch { /* 部分内核在用户没碰过页面时会抛错，不震动即可 */ }
        };
        ring();
        const cycle = window.setInterval(ring, RING_CYCLE_MS);
        const timeout = window.setTimeout(() => { trackIncomingCallOutcome('timeout'); setOffer(null); }, RING_MS);
        return () => { window.clearInterval(cycle); window.clearTimeout(timeout); };
    }, [offer]);

    const char = offer ? characters.find(item => item.id === offer.charId) : undefined;
    const open = !!offer && !!char;
    useModalOpenMarker(open);
    // 返回键不替用户决定接不接
    useLocalBackHandler(() => true, 9500, open);
    const avatarUrl = useBlobRefUrl(isImageValue(char?.avatar) ? char?.avatar : undefined);

    if (!offer || !char) return null;

    const accept = () => {
        trackIncomingCallOutcome('accepted');
        flushSync(() => { setOffer(null); startCallWithChar({ charId: offer.charId, messageId: offer.messageId, origin: 'incoming' }); });
    };
    const decline = () => {
        trackIncomingCallOutcome('declined');
        setOffer(null);
        void settleCharInvite(offer.charId, offer.messageId, 'declined');
    };

    return createPortal(
        <div role="alertdialog" aria-modal="true" aria-labelledby="incoming-call-name" data-testid="incoming-call"
            className="fixed inset-0 z-[10000] flex flex-col items-center justify-between gap-6 overflow-y-auto bg-[#14121c] text-white select-none"
            style={{
                paddingTop: 'calc(var(--safe-top, 0px) + clamp(1.5rem, 14vmin, 6rem))',
                paddingBottom: 'calc(var(--safe-bottom, 0px) + clamp(1.25rem, 10vmin, 4rem))',
                paddingLeft: 'var(--safe-left, 0px)', paddingRight: 'var(--safe-right, 0px)',
            }}>
            <div className="flex w-full flex-col items-center gap-3 px-8 text-center">
                <div className="relative h-28 w-28 short:h-20 short:w-20">
                    <span className="absolute inset-0 rounded-full bg-white/20 animate-ping motion-reduce:animate-none" aria-hidden />
                    <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-white/10 text-4xl">
                        {avatarUrl
                            ? <img src={avatarUrl} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                            : (!isImageValue(char.avatar) && char.avatar) || Array.from(char.name)[0]}
                    </div>
                </div>
                <div id="incoming-call-name" className="mt-3 w-full truncate text-2xl font-semibold short:mt-0">{char.name}</div>
                <div className="text-sm text-white/70">来电</div>
            </div>
            <div className="flex w-full max-w-xs shrink-0 items-start justify-between px-6">
                <button type="button" onClick={decline} className="flex flex-col items-center gap-2 text-xs text-white/80">
                    <span className="flex h-16 w-16 items-center justify-center rounded-full bg-red-500 text-white transition-transform active:scale-95"><PhoneDisconnect size={28} weight="fill" /></span>
                    拒绝
                </button>
                <button type="button" onClick={accept} className="flex flex-col items-center gap-2 text-xs text-white/80">
                    <span className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500 text-white transition-transform active:scale-95"><Phone size={28} weight="fill" /></span>
                    接听
                </button>
            </div>
        </div>,
        document.body,
    );
}
