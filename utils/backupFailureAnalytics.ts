/** 手动导出备份失败的原因（docs/analytics.md「导出备份失败」）。只返回写死的字面量，报错原文不出去。 */
import { isLargeValueReadError } from './indexedDbRead';

/** stage：失败时在打包，还是文件已打好、正在保存或分享。 */
export function backupExportFailureReason(error: unknown, stage: '打包' | '保存'): string {
    if (isLargeValueReadError(error)) return '大块数据无法读取';
    // exportSystem 会在外面包一层中文说明，真正的错误在 cause 里。
    for (let depth = 0, current = error; depth < 5 && current && typeof current === 'object'; depth++) {
        const { name = '', message = '', cause } = current as { name?: string; message?: string; cause?: unknown };
        if (name === 'QuotaExceededError' || /no space left|out of space|disk full|ENOSPC|空间不足/i.test(message)) return '空间不足';
        if (name === 'RangeError' || /out of memory|allocation failed/i.test(message)) return '内存不足';
        if (/无法使用磁盘临时文件/.test(message)) return '没有磁盘临时文件';
        if (/写出的备份大小不符/.test(message)) return '写出大小不符';
        if (current instanceof DOMException) return stage === '打包' ? '数据库或文件读写' : '系统拒绝保存';
        if (name === 'TypeError' || name === 'ReferenceError') return '程序错误';
        current = cause;
    }
    return '其他';
}
