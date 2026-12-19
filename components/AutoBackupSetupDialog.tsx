/**
 * iOS 安装包的自动备份设置弹窗：已经在用的和新装的用户各弹一次，确认后不再弹。
 * 在启动弹窗链里占「该备份啦」的位置，见 components/PhoneShell.tsx 和 docs/auto-backup.md。
 */
import React, { useState } from 'react';
import AutoBackupOptions, { AUTO_BACKUP_LOCATION_TEXT } from './settings/AutoBackupOptions';
import { useModalOpenMarker } from '../utils/modalOpenMarker';
import { readAutoBackupState, type AutoBackupSettings } from '../utils/autoBackupState';

const AutoBackupSetupDialog: React.FC<{ onConfirm: (settings: AutoBackupSettings) => void }> = ({ onConfirm }) => {
    useModalOpenMarker(true);
    const [settings, setSettings] = useState<AutoBackupSettings>(() => {
        const { enabled, intervalDays, keep } = readAutoBackupState();
        return { enabled, intervalDays, keep };
    });
    return (
        <div className="fixed inset-0 z-[9998] flex items-center justify-center p-5 animate-fade-in" role="dialog" aria-modal="true" aria-labelledby="auto-backup-setup-title">
            <div className="absolute inset-0 bg-black/40" />
            <div className="relative w-full max-w-sm bg-white rounded-3xl shadow-2xl overflow-hidden animate-slide-up">
                <div className="px-6 pt-6 pb-2 text-center">
                    <h2 id="auto-backup-setup-title" className="text-lg font-bold text-slate-800">自动备份</h2>
                    <p className="text-[11px] text-slate-400 mt-1">{AUTO_BACKUP_LOCATION_TEXT}</p>
                </div>
                <div className="px-6 py-4">
                    <AutoBackupOptions value={settings} onChange={patch => setSettings(prev => ({ ...prev, ...patch }))} />
                </div>
                <div className="px-6 pb-6 pt-1">
                    <button type="button" onClick={() => onConfirm(settings)}
                        className="w-full py-3 bg-primary-fill text-on-primary font-bold rounded-2xl active:scale-95 transition-transform text-sm">
                        完成
                    </button>
                </div>
            </div>
        </div>
    );
};

export default AutoBackupSetupDialog;
