import React, { useEffect, useState } from 'react';
import { useOS } from '../../context/OSContext';
import { INSTALLED_APPS } from '../../constants';
import { AppID } from '../../types';
import { appLockTargetLabel, findAppLock, useAppLocks, type AppLock } from '../../utils/appLock';
import { isImageValue, useBlobRefUrl } from '../../utils/blobRef';
import { trackAppLockScreenShown, trackAppLockVisitLocker } from '../../utils/appLockAnalytics';

const formatRemaining = (ms: number) => {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(total / 3600), m = Math.floor(total / 60) % 60, s = total % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
};

/**
 * 被锁的 App / 聊天窗口换成的遮罩页（docs/app-lock.md「锁住之后」）。
 * 到期后由调用方的 useAppLocks() 换回正常页面，这里的倒计时只管显示。
 * 显式浅底深字：它可能出现在聊天装扮根节点之外，不能继承外层主题（docs/chat-decoration.md）。
 */
export default function AppLockScreen({ lock, onBack, compact }: { lock: AppLock; onBack?: () => void; compact?: boolean }) {
    const { characters, setActiveCharacterId, openApp, closeApp } = useOS();
    const locks = useAppLocks();
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, []);
    // 每撞上一个被锁的目标报一次；倒计时刷新、换成另一把锁着同一目标的锁都不重报。
    useEffect(() => { trackAppLockScreenShown(lock.kind); }, [lock.kind, lock.targetId]);

    const locker = characters.find(c => c.id === lock.byCharId);
    const avatarUrl = useBlobRefUrl(isImageValue(locker?.avatar) ? locker?.avatar : undefined);
    const lockerName = locker?.name || '已删除的角色';
    const target = appLockTargetLabel(lock, { characters, apps: INSTALLED_APPS });
    // 上锁的角色自己的窗口也锁着时，「去找 TA」只会撞上另一张遮罩页。
    const canVisit = !!locker && !findAppLock(locks, 'chat', locker.id, now);

    return (
        <div className={`flex flex-col items-center justify-center h-full bg-[#f1f5f9] text-slate-800 text-center ${compact ? 'px-5 gap-2' : 'px-8 gap-3'}`}>
            <div className={`${compact ? 'w-14 h-14 text-xl' : 'w-20 h-20 text-3xl'} rounded-full overflow-hidden bg-slate-200 flex items-center justify-center text-slate-500 shadow-sm`}>
                {avatarUrl
                    ? <img src={avatarUrl} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                    : (locker && !isImageValue(locker.avatar) && locker.avatar) || Array.from(lockerName)[0]}
            </div>
            <div className="text-slate-700 text-sm font-semibold">{lockerName} 锁了「{target}」</div>
            {lock.note && <div className="max-w-xs rounded-2xl bg-white px-4 py-2.5 text-xs text-slate-600 leading-relaxed shadow-sm break-words">{lock.note}</div>}
            <div className={`${compact ? 'text-2xl' : 'text-4xl'} font-light tabular-nums text-slate-800 tracking-wide`}>{formatRemaining(lock.until - now)}</div>
            {canVisit && (
                <button onClick={() => { trackAppLockVisitLocker(lock.kind); setActiveCharacterId(locker.id); openApp(AppID.Chat); }} className="mt-2 px-4 py-2 rounded-full bg-slate-800 text-white text-xs">
                    去找 {locker.name}
                </button>
            )}
            <button onClick={onBack ?? closeApp} className="px-4 py-2 text-slate-500 text-xs">{onBack ? '返回' : '返回桌面'}</button>
            <div className="text-[10px] text-slate-400">可在「设置 › 应用锁」里解除</div>
        </div>
    );
}
