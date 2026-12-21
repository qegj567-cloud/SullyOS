import { useEffect, useRef } from 'react';
import { useOS } from '../context/OSContext';
import { useOSStatus } from '../context/osStatus';
import {
    abortAutoBackup, isAutoBackupSupported, runAutoBackup,
    settleInterruptedAutoBackup, subscribeAutoBackup, type ExportToNativeFile,
} from '../utils/autoBackup';
import { readAutoBackupState } from '../utils/autoBackupState';

/** 冷启动后等这么久再开始，不和启动时的读库抢。 */
const BOOT_DELAY_MS = 5000;

/**
 * 把 exportSystem 接成自动备份用的导出：整合备份、全部用户、写原生文件（不出声）。
 * 带不带后端连接和 API 密钥跟手动导出一样，由 exportSystem 读备份偏好里的两个开关。
 */
export function useAutoBackupExport(): ExportToNativeFile {
    const { exportSystem } = useOS();
    const ref = useRef(exportSystem);
    ref.current = exportSystem;
    return useRef<ExportToNativeFile>((target, signal) => ref.current('full', {
        userScope: 'all',
        nativeFile: target,
        signal,
    })).current;
}

/**
 * 自动备份的触发（PhoneShell 挂一次）：数据读好、回到前台、改了设置时看看到没到点。
 * 设置弹窗看过之前不跑，免得用户还没来得及关就开始了。别的备份或恢复正在进行时不开始，已经在跑的让路。
 */
export function useAutoBackup(): void {
    const { isDataLoaded } = useOS();
    const exportToFile = useAutoBackupExport();
    const busy = useOSStatus(s => s.sysOperation.status === 'processing');
    const busyRef = useRef(busy);
    busyRef.current = busy;

    useEffect(() => {
        if (busy) abortAutoBackup();
    }, [busy]);

    useEffect(() => {
        if (!isAutoBackupSupported() || !isDataLoaded) return;
        settleInterruptedAutoBackup();
        const tryRun = () => {
            if (document.visibilityState !== 'visible' || busyRef.current) return;
            if (!readAutoBackupState().setupDialogSeen) return;
            void runAutoBackup(exportToFile, '自动');
        };
        const timer = window.setTimeout(tryRun, BOOT_DELAY_MS);
        document.addEventListener('visibilitychange', tryRun);
        const unsubscribe = subscribeAutoBackup(tryRun);
        return () => {
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', tryRun);
            unsubscribe();
        };
    }, [isDataLoaded, exportToFile]);
}
