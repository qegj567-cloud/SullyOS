import { expect, it } from 'vitest';
import { backupExportFailureReason } from './backupFailureAnalytics';

const wrapped = (cause: unknown) => new Error('导出失败: PRIVATE_小明', { cause });

it.each([
    [wrapped(new DOMException('x', 'QuotaExceededError')), '打包', '空间不足'],
    [new Error('The volume is out of space.'), '保存', '空间不足'],
    [wrapped(new RangeError('Array buffer allocation failed')), '打包', '内存不足'],
    [wrapped(new DOMException('Failed to read large IndexedDB value', 'UnknownError')), '打包', '大块数据无法读取'],
    [wrapped(new DOMException('x', 'InvalidStateError')), '打包', '数据库或文件读写'],
    [wrapped(new Error('当前浏览器无法使用磁盘临时文件，不能生成超过 256 MiB 的备份。')), '打包', '没有磁盘临时文件'],
    [wrapped(new Error('写出的备份大小不符（应为 2 字节，实际 1 字节）。')), '打包', '写出大小不符'],
    [wrapped(new TypeError('x is not a function')), '打包', '程序错误'],
    [new DOMException('x', 'NotAllowedError'), '保存', '系统拒绝保存'],
    [new Error('PRIVATE_小明'), '保存', '其他'],
    [undefined, '打包', '其他'],
] as const)('%s 在%s阶段归为「%s」', (error, stage, reason) => {
    expect(backupExportFailureReason(error, stage)).toBe(reason);
});
