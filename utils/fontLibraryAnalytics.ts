/**
 * 字体库的统计口径（docs/analytics.md「管理已导入字体」等条目）。
 * 属性只用这里写死的档位和字面量，不报字体名、文件大小原值或报错原文。
 */
export const fontCountBucket = (count: number): string =>
    count <= 0 ? '0' : count === 1 ? '1' : count <= 3 ? '2-3' : count <= 9 ? '4-9' : '10+';

const MB = 1024 * 1024;
export const fontBytesBucket = (bytes: number): string =>
    bytes < 10 * MB ? '<10MB' : bytes < 50 * MB ? '10-50MB' : bytes < 200 * MB ? '50-200MB' : '200MB+';

/** 失败原因按错误类型映射成固定值，认不出的报「其他」。 */
export const fontFailureReason = (error: unknown): string =>
    typeof DOMException !== 'undefined' && error instanceof DOMException
        ? (error.name === 'QuotaExceededError' ? '空间不足' : '数据库')
        : '其他';
