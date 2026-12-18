/**
 * 设置 → 备份与恢复里的「自动备份」（只有 iOS 安装包有）：三项设置、上次结果、现有文件、立即备份。
 * 恢复走原来的「导入备份」，从「文件」里选这里的 ZIP。设计见 docs/auto-backup.md。
 */
import React, { useCallback, useEffect, useState } from 'react';
import AutoBackupOptions, { AUTO_BACKUP_LOCATION_TEXT } from './AutoBackupOptions';
import { useOSStatus } from '../../context/osStatus';
import { useAutoBackupExport } from '../../hooks/useAutoBackup';
import {
    isAutoBackupRunning, listAutoBackupFiles, runAutoBackup, subscribeAutoBackup, updateAutoBackupSettings,
    type AutoBackupFileInfo,
} from '../../utils/autoBackup';
import { formatAutoBackupTime, readAutoBackupState } from '../../utils/autoBackupState';
import { formatBytes } from '../../utils/storageStats';

const AutoBackupSettings: React.FC = () => {
    const sysBusy = useOSStatus(s => s.sysOperation.status === 'processing');
    const exportToFile = useAutoBackupExport();
    const [state, setState] = useState(readAutoBackupState);
    const [running, setRunning] = useState(isAutoBackupRunning);
    const [files, setFiles] = useState<AutoBackupFileInfo[] | null>(null);

    const refresh = useCallback(() => {
        setState(readAutoBackupState());
        setRunning(isAutoBackupRunning());
        void listAutoBackupFiles().then(setFiles).catch(() => setFiles([]));
    }, []);
    useEffect(() => {
        refresh();
        return subscribeAutoBackup(refresh);
    }, [refresh]);

    const lastFailed = state.lastResult && state.lastResult !== '成功' && state.lastAttemptAt > state.lastSuccessAt;

    return (
        <div className="mb-4 p-3.5 bg-white border border-slate-200 rounded-xl">
            <AutoBackupOptions value={state} onChange={patch => setState(updateAutoBackupSettings(patch))} />

            <div className="mt-3 pt-3 border-t border-slate-100 space-y-1.5">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-600 shrink-0">上次备份</span>
                    <span className="text-slate-500 tabular-nums min-w-0 truncate">
                        {running ? '备份中…' : state.lastSuccessAt ? `${formatAutoBackupTime(state.lastSuccessAt)} · ${formatBytes(state.lastSize)}` : '无'}
                    </span>
                </div>
                {!running && lastFailed && (
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="font-bold text-slate-600 shrink-0">上次尝试</span>
                        <span className="text-amber-600 tabular-nums">{formatAutoBackupTime(state.lastAttemptAt)} · {state.lastResult}</span>
                    </div>
                )}
            </div>

            {files && files.length > 0 && (
                <ul className="mt-3 space-y-1">
                    {files.map(file => (
                        <li key={file.name} className="flex items-baseline justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                            <span className="min-w-0 truncate">{formatAutoBackupTime(file.time)}</span>
                            <span className="shrink-0">{formatBytes(file.size)}</span>
                        </li>
                    ))}
                </ul>
            )}
            <p className="mt-2 text-[10px] text-slate-400 leading-relaxed">{AUTO_BACKUP_LOCATION_TEXT}</p>

            <button type="button" disabled={running || sysBusy}
                onClick={() => { void runAutoBackup(exportToFile, '立即备份'); }}
                className="mt-3 w-full py-2.5 bg-slate-100 text-slate-600 rounded-xl text-xs font-bold active:scale-95 transition-all disabled:opacity-50">
                {running ? '备份中…' : '立即备份'}
            </button>
        </div>
    );
};

export default AutoBackupSettings;
