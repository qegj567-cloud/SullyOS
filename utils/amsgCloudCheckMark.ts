/**
 * 恢复备份后待做的云端清理（做法见 amsgAfterRestore.ts）。单独成文件、不引任何模块：故障页在应用挂载前就要用到。
 *
 * 值是恢复那一刻连着的 Worker 地址，各用户空间共用：恢复后打开的可能是另一个用户。
 * 有这个标记，就表示本机的角色名单是一次完整恢复的结果，可以拿去清云端。名单不再可信时要当场作废：
 * 又一次恢复开始写库、主库被浏览器清空重建。
 * 存在本机文档库（localDocumentKeys.ts）：文档库装入之前作废不了，启动时发现的清空重建由 appEntry 等装入之后再作废。
 */
export const AMSG_OWNER_CHECK_AFTER_IMPORT_LS_KEY = 'amsg2_owner_check_after_import';

export const readCloudCheck = (): string | null => {
  try { return localStorage.getItem(AMSG_OWNER_CHECK_AFTER_IMPORT_LS_KEY); } catch { return null; } // 读不了就不清理
};

export const discardCloudCheck = (): void => {
  try { localStorage.removeItem(AMSG_OWNER_CHECK_AFTER_IMPORT_LS_KEY); }
  catch (error) { console.warn('[amsg2] 云端清理标记没有作废', error); }
};
