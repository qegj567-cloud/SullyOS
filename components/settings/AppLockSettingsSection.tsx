import React, { useEffect, useState } from 'react';
import { useOS } from '../../context/OSContext';
import { INSTALLED_APPS } from '../../constants';
import { useDisabledApps } from '../../utils/disabledApps';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import Switch from '../os/Switch';
import Checkbox from '../os/Checkbox';
import { appLockTargetLabel, isPhoneLockHere, listLockableApps, readAppLockSettings, useAppLocks, writeAppLockSettings, type AppLock, type AppLockSettings } from '../../utils/appLock';
import { releaseAllAppLocksByUser } from '../../utils/appLockActions';
import { trackAppLockReleaseAll } from '../../utils/appLockAnalytics';
import { listUserSpaces, spaceDisplayName } from '../../utils/userSpaces';
import LatchSettings from './LatchSettings';

const SwitchRow: React.FC<{ label: string; checked: boolean; disabled?: boolean; onChange: (next: boolean) => void }> = ({ label, checked, disabled, onChange }) => (
    <div className={`flex items-center justify-between gap-3 ${disabled ? 'opacity-40' : ''}`}>
        <span className="text-sm text-slate-600">{label}</span>
        <Switch aria-label={label} checked={checked} disabled={disabled} onChange={onChange} />
    </div>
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
    // 停用的应用不列出，已有的勾选留着，重新启用后照旧
    const disabledApps = useDisabledApps();
    const lockableApps = listLockableApps(INSTALLED_APPS).filter(app => !disabledApps.has(app.id));
    // 剩余时间按分钟显示，一分钟刷新一次够用；只在有锁、面板开着时跑。
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        if (!locks.length) return;
        setNow(Date.now());
        const timer = window.setInterval(() => setNow(Date.now()), 60_000);
        return () => window.clearInterval(timer);
    }, [locks]);

    const [releasing, setReleasing] = useState(false);

    const save = (patch: Partial<AppLockSettings>) => {
        const next = { ...settings, ...patch };
        setSettings(next);
        writeAppLockSettings(next);
    };
    const toggleApp = (id: string) =>
        save({ apps: settings.apps.includes(id) ? settings.apps.filter(a => a !== id) : [...settings.apps, id] });
    const selectedCount = lockableApps.filter(app => settings.apps.includes(app.id)).length;

    /**
     * 谁锁的。手机锁可能来自别的用户空间，那里的角色在这里查不到，写用户的名字；也可能来自共用同一把
     * Latch 密钥的另一份糯米机，本机查不到角色不等于已经删除。
     */
    const lockerName = (lock: AppLock): string => {
        const space = lock.kind === 'phone' && !isPhoneLockHere(lock) ? listUserSpaces().find(item => item.id === lock.spaceId) : undefined;
        if (space) return `用户「${spaceDisplayName(space)}」的角色`;
        const here = lock.kind !== 'phone' || isPhoneLockHere(lock);
        const name = here ? characters.find(c => c.id === lock.byCharId)?.name : undefined;
        return name || (lock.kind === 'phone' ? '其他角色' : '已删除的角色');
    };

    const releaseAll = async () => {
        const ok = await requestConfirm({
            title: '解除全部应用锁？',
            message: `所有角色设置的锁${locks.some(l => l.kind === 'phone') ? '将立即解除，手机上的锁定同时结束' : '将立即解除'}，并在各自的聊天中留下一条记录。`,
            confirmText: '全部解除',
            variant: 'warning',
        });
        if (!ok) return;
        const lockCount = locks.length;
        setReleasing(true);
        try {
            const { phone } = await releaseAllAppLocksByUser({ characters, apps: INSTALLED_APPS, userProfile });
            trackAppLockReleaseAll(lockCount, phone === 'locked' ? 'phone-still-locked' : 'done');
            if (phone === 'locked') addToast('糯米机中的锁已解除，手机仍处于锁定状态，请检查 Latch 连接后重试', 'error');
        } catch (error) {
            console.error('[应用锁] 一键解除后的聊天记录写入失败', error);
            trackAppLockReleaseAll(lockCount, 'notes-failed');
            addToast('锁已解除，但聊天记录写入失败', 'error');
        } finally {
            setReleasing(false);
        }
    };

    return (
        <div className="space-y-4">
            <p className="text-xs text-slate-500 leading-relaxed">请先在角色资料页为对应角色打开「应用锁」，TA 才能锁定下方勾选的内容。</p>

            <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                    <div className="text-xs font-bold text-slate-500">可锁定的 App</div>
                    <div className="flex items-center text-xs text-slate-500">
                        <button type="button" disabled={selectedCount === lockableApps.length} onClick={() => save({ apps: [...new Set([...settings.apps, ...lockableApps.map(app => app.id)])] })}
                            className="px-2 py-1.5 rounded-lg active:bg-slate-100 disabled:opacity-40">全选</button>
                        <button type="button" disabled={selectedCount === 0} onClick={() => save({ apps: [] })}
                            className="px-2 py-1.5 rounded-lg active:bg-slate-100 disabled:opacity-40">全不选</button>
                    </div>
                </div>
                {/* 整块按钮当点击区：原生小勾选框加文字标签行高只有 20px，手机上容易点到相邻那一格 */}
                <div className="grid grid-cols-2 gap-2">
                    {lockableApps.map(app => {
                        const on = settings.apps.includes(app.id);
                        return (
                            <button key={app.id} type="button" aria-pressed={on} onClick={() => toggleApp(app.id)}
                                className={`min-h-11 px-3 rounded-xl border flex items-center gap-2 text-left text-sm min-w-0 touch-manipulation transition-colors ${on ? 'bg-primary/5 border-primary text-slate-700' : 'bg-white border-slate-200 text-slate-500'}`}>
                                <Checkbox checked={on} />
                                <span className="truncate">{app.name}</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            <div className="border-t border-slate-100 pt-3 space-y-4">
                <SwitchRow label="联系人聊天窗口" checked={settings.chat} onChange={chat => save({ chat })} />
                <div className="pl-3 space-y-4">
                    <SwitchRow label="同时锁定电话" checked={settings.chatAlsoCall} disabled={!settings.chat} onChange={chatAlsoCall => save({ chatAlsoCall })} />
                    <SwitchRow label="同时锁定见面" checked={settings.chatAlsoDate} disabled={!settings.chat} onChange={chatAlsoDate => save({ chatAlsoDate })} />
                </div>
            </div>

            <LatchSettings />

            {locks.length > 0 && (
                <div className="border-t border-slate-100 pt-3 space-y-2">
                    <div className="text-xs font-bold text-slate-500">正在生效</div>
                    {locks.map(lock => (
                        <div key={`${lock.byCharId}:${lock.kind}:${lock.targetId}`} className="flex items-center justify-between gap-3 text-sm">
                            <span className="min-w-0 truncate text-slate-600">
                                {appLockTargetLabel(lock, { characters, apps: INSTALLED_APPS })}
                                <span className="text-slate-500"> · {lockerName(lock)}</span>
                            </span>
                            <span className="shrink-0 text-xs text-slate-500 tabular-nums">剩余 {formatMinutesLeft(lock.until - now)}</span>
                        </div>
                    ))}
                </div>
            )}

            <div className={locks.length > 0 ? '' : 'border-t border-slate-100 pt-4'}>
            <button type="button" disabled={!locks.length || releasing} onClick={releaseAll}
                className="w-full py-2.5 rounded-2xl bg-slate-100 text-slate-600 text-sm font-medium active:scale-[0.98] transition disabled:opacity-40 disabled:active:scale-100">
                一键解除
            </button>
            </div>
            {confirmDialog}
        </div>
    );
}
