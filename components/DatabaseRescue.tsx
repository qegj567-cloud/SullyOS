import React, { useState } from 'react';
import { trackEvent } from '../utils/analytics';
import { IS_IOS_PACKAGE } from '../utils/iosPackage';
import type { DatabaseRescueResult } from '../utils/databaseRescueExport';
import type { RescueExportOptions } from '../utils/userSpaceBackup';
import { useLocalBackHandler } from '../hooks/useLocalBackHandler';
import Modal from './os/Modal';

// 只有数据库故障页使用默认的全空间抢救。设置页沿用这一次本地导出的范围和密钥选择。
interface RescueProps {
  settings?: { options: RescueExportOptions; onClose: () => void };
}

export default function DatabaseRescue({ settings }: RescueProps) {
  const [rescuing, setRescuing] = useState(false);
  const [rescueProgress, setRescueProgress] = useState('');
  const [rescueResult, setRescueResult] = useState<DatabaseRescueResult | null>(null);
  const [rescueError, setRescueError] = useState('');
  const [savingFile, setSavingFile] = useState(false);
  const [saveStatus, setSaveStatus] = useState('');

  const handleStartRescue = async () => {
    if (rescuing) return;
    setRescuing(true);
    setRescueError('');
    setRescueResult(null);
    setSaveStatus('');
    setRescueProgress('正在扫描本地数据库…');
    try {
      const { exportDamagedDatabaseRescue } = await import('../utils/databaseRescueExport');
      const result = await exportDamagedDatabaseRescue(setRescueProgress, settings?.options);
      setRescueResult(result);
      setRescueProgress('');
      trackEvent('导出数据库抢救备份', { 结果: '成功' });
    } catch (error) {
      const msg = error instanceof Error && error.message ? error.message : String(error || '未知错误');
      setRescueError(`抢救导出未能完成：${msg}`);
      setRescueProgress('');
      trackEvent('导出数据库抢救备份', { 结果: '失败' });
    } finally {
      setRescuing(false);
    }
  };

  const handleSaveRescueFile = async () => {
    if (!rescueResult || savingFile) return;
    setSavingFile(true);
    setSaveStatus('');
    try {
      const { shareOrDownloadBlob } = await import('../utils/shareExport');
      const outcome = await shareOrDownloadBlob({
        blob: rescueResult.blob,
        fileName: rescueResult.fileName,
        shareTitle: 'SullyOS 紧急抢救备份',
        nativeChunked: true,
      });
      if (outcome === 'shared') {
        setSaveStatus('已拉起系统分享。请确认文件已保存，并保留原存档和旧备份。');
        trackEvent('保存数据库抢救备份', { 结果: '已分享' });
      } else if (outcome === 'downloaded') {
        setSaveStatus('已开始下载抢救备份。请确认下载完成，并保留原存档和旧备份。');
        trackEvent('保存数据库抢救备份', { 结果: '已下载' });
      } else {
        setSaveStatus('已取消保存，可再次保存这份抢救备份。');
        trackEvent('保存数据库抢救备份', { 结果: '取消' });
      }
    } catch (error) {
      const msg = error instanceof Error && error.message ? error.message : String(error || '保存失败');
      setSaveStatus(`保存失败：${msg}`);
      trackEvent('保存数据库抢救备份', { 结果: '失败' });
    } finally {
      setSavingFile(false);
    }
  };

  const busy = rescuing || savingFile;
  const close = () => { if (!busy) settings?.onClose(); };
  useLocalBackHandler(() => { close(); return true; }, 35, !!settings);

  const primaryButton = settings ? 'flex-1 rounded-xl bg-primary text-white py-3 font-bold disabled:opacity-50' : undefined;
  const action = rescueResult ? (
    <button type="button" onClick={handleSaveRescueFile} disabled={busy}
      className={primaryButton ?? 'database-guard-primary'}>
      {savingFile ? '正在调起保存…' : '保存抢救备份 (.zip)'}
    </button>
  ) : (
    <button type="button" onClick={handleStartRescue} disabled={busy}
      className={primaryButton}>
      {rescuing ? '正在抢救打包…' : '生成抢救备份包'}
    </button>
  );
  const status = <>
    {rescueProgress && <p role="status">{rescueProgress}</p>}
    {rescueError && <p role="alert" className="database-guard-rescue-error">{rescueError}</p>}
    {rescueResult && <p role="status" className="database-guard-rescue-summary">{rescueResult.summaryText}</p>}
    {saveStatus && <p role="status">{saveStatus}</p>}
  </>;

  if (settings) {
    const { scope, includeApiKeys } = settings.options;
    return <Modal isOpen title={rescueResult || rescuing ? '本地抢救备份' : '部分本地数据读取失败'} onClose={close} footer={
      <div className="flex gap-2 w-full text-sm">
        <button type="button" className="rounded-xl bg-slate-100 text-slate-600 px-4 py-3 font-bold disabled:opacity-50"
          onClick={close} disabled={busy}>关闭</button>
        {action}
      </div>
    }>
      <div className="space-y-3 text-sm leading-relaxed text-slate-700 break-words">
        {!rescueResult && !rescuing && <p>本次备份未完成。{IS_IOS_PACKAGE
          ? '请彻底关闭 App 后重新打开再试。'
          : '请关闭本站的其他标签页和桌面入口，重新打开后再试。'}保留旧备份，先别清除数据或卸载。</p>}
        {status}
        <p>抢救包会整合<strong>{scope === 'all' ? '所有用户' : '当前用户'}</strong>可读取的聊天、角色、设置和媒体。读不到的记录可能被跳过，请查看包内报告，先迁入独立用户核对，避免覆盖原存档。</p>
        <p className="rounded-xl bg-slate-50 p-3 text-xs leading-relaxed">
          {includeApiKeys ? '含明文 API 密钥' : '不含 API 密钥'}，不含主动消息 2.0 的后端连接。<strong>文件含私人数据，请勿发给他人。</strong>
        </p>
      </div>
    </Modal>;
  }

  return <div className="database-guard-rescue" aria-labelledby="database-guard-rescue-title">
    <h2 id="database-guard-rescue-title">紧急抢救导出备份</h2>
    <p>逐条扫描本机所有用户的聊天、角色、记忆与素材，跳过仍无法读取的记录，不修改原存档。文件含明文 API 密钥，请勿发给他人。</p>
    <div className="database-guard-rescue-actions">
      {action}
      {rescueResult && <button type="button" onClick={handleStartRescue} disabled={busy}>重新生成</button>}
    </div>
    {status}
  </div>;
}
