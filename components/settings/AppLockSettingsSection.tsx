import React, { useEffect, useState } from 'react';
import { useOS } from '../../context/OSContext';
import { INSTALLED_APPS } from '../../constants';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { appLockTargetLabel, listLockableApps, readAppLockSettings, useAppLocks, writeAppLockSettings, type AppLockSettings } from '../../utils/appLock';
import { releaseAllAppLocksByUser } from '../../utils/appLockActions';
import { trackAppLockReleaseAll } from '../../utils/appLockAnalytics';

const Switch: React.FC<{ label: string; checked: boolean; disabled?: boolean; onChange: (next: boolean) => void }> = ({ label, checked, disabled, onChange }) => (
    <label className={`flex items-center justify-between gap-3 ${disabled ? 'opacity-40 pointer-events-none' : 'cursor-pointer'}`}>
        <span className="text-sm text-slate-600">{label}</span>
        <span className="relative inline-flex items-center shrink-0">
            <input type="checkbox" aria-label={label} checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} className="sr-only peer" />
            <span className="w-11 h-6 bg-slate-200 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-slate-500"></span>
        </span>
    </label>
);

const formatMinutesLeft = (ms: number) => {
    const minutes = Math.max(1, Math.ceil(ms / 60_000));
    return minutes >= 60 ? `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分` : `${minutes} 分钟`;
};

/** 设置里的「应用锁」：可锁名单、当前的锁、一键解除。行为见 docs/app-lock.md。 */
export default function AppLockSettingsSection() {
    const { characters, userProfile, addToast } = useOS();
    const { requestConfirm, confirmDialog } = useConfirmDialog();
    const [settings, setSettings] = useState<AppLockSettings>(readAppLockSettings);
    const locks = useAppLocks();
    const lockableApps = listLockableApps(INSTALLED_APPS);
    // 剩余时间按分钟显示，一分钟刷新一次够用；只在有锁、面板开着时跑。
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        if (!locks.length) return;
        setNow(Date.now());
        const timer = window.setInterval(() => setNow(Date.now()), 60_000);
        return () => window.clearInterval(timer);
    }, [locks]);

    const save = (patch: Partial<AppLockSettings>) => {
        const next = { ...settings, ...patch };
        setSettings(next);
        writeAppLockSettings(next);
    };
    const toggleApp = (id: string, on: boolean) =>
        save({ apps: on ? [...settings.apps.filter(a => a !== id), id] : settings.apps.filter(a => a !== id) });

    const releaseAll = async () => {
        const ok = await requestConfirm({
            title: '解除全部应用锁？',
            message: '所有角色设下的锁都会立刻解开，并在各自的聊天里留一条记录。',
            confirmText: '全部解除',
            variant: 'warning',
        });
        if (!ok) return;
        const lockCount = locks.length;
        try {
            await releaseAllAppLocksByUser({ characters, apps: lockableApps, userProfile });
            trackAppLockReleaseAll(lockCount, true);
        } catch {
            trackAppLockReleaseAll(lockCount, false);
            addToast('锁已解除，但聊天记录没写进去', 'error');
        }
    };

    return (
        <div className="space-y-4">
            <p className="text-xs text-slate-500 leading-relaxed">要先在角色资料页给具体角色打开「应用锁」，TA 才能锁下面勾选的内容。</p>

            <div className="space-y-2">
                <div className="text-xs font-bold text-slate-500">可以被锁的 App</div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                    {lockableApps.map(app => (
                        <label key={app.id} className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer min-w-0">
                            <input type="checkbox" checked={settings.apps.includes(app.id)} onChange={e => toggleApp(app.id, e.target.checked)} className="accent-slate-500 shrink-0" />
                            <span className="truncate">{app.name}</span>
                        </label>
                    ))}
                </div>
            </div>

            <div className="border-t border-slate-100 pt-3 space-y-3">
                <Switch label="联系人聊天窗口" checked={settings.chat} onChange={chat => save({ chat })} />
                <div className="pl-3 space-y-3">
                    <Switch label="同时拦电话" checked={settings.chatAlsoCall} disabled={!settings.chat} onChange={chatAlsoCall => save({ chatAlsoCall })} />
                    <Switch label="同时拦见面" checked={settings.chatAlsoDate} disabled={!settings.chat} onChange={chatAlsoDate => save({ chatAlsoDate })} />
                </div>
            </div>

            {locks.length > 0 && (
                <div className="border-t border-slate-100 pt-3 space-y-2">
                    <div className="text-xs font-bold text-slate-500">正在生效</div>
                    {locks.map(lock => (
                        <div key={`${lock.byCharId}:${lock.kind}:${lock.targetId}`} className="flex items-center justify-between gap-3 text-sm">
                            <span className="min-w-0 truncate text-slate-600">
                                {appLockTargetLabel(lock, { characters, apps: INSTALLED_APPS })}
                                <span className="text-slate-400"> · {characters.find(c => c.id === lock.byCharId)?.name || '已删除的角色'}</span>
                            </span>
                            <span className="shrink-0 text-xs text-slate-400 tabular-nums">还剩 {formatMinutesLeft(lock.until - now)}</span>
                        </div>
                    ))}
                </div>
            )}

            <button type="button" disabled={!locks.length} onClick={releaseAll}
                className="w-full py-2.5 rounded-2xl bg-slate-100 text-slate-600 text-sm font-medium active:scale-[0.98] transition disabled:opacity-40 disabled:active:scale-100">
                一键解除
            </button>
            {confirmDialog}
        </div>
    );
}
