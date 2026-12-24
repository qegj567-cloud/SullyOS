import React, { useEffect, useState } from 'react';
import { openDB } from '../utils/db';
import {
  acknowledgeDatabaseLoss, checkDatabaseReadable, databaseFailure, pendingDatabaseLoss, subscribeDatabaseFailure, subscribeDatabaseLoss,
  type DatabaseFailure, type DatabaseLossSource,
} from '../utils/databaseHealth';
import { trackEvent } from '../utils/analytics';
import { IS_IOS_PACKAGE, IS_PACKAGED_APP } from '../utils/iosPackage';
import { HOST, REMOVE_APP } from '../utils/platformWording';
import DatabaseRescue from './DatabaseRescue';
import DatabaseDiagnosticDetails from './DatabaseDiagnosticDetails';
import { AUTO_BACKUP_LOCATION_TEXT } from './settings/AutoBackupOptions';
import Amsg2RescueGuidePage from './Amsg2RescueGuidePage';
import './DatabaseGuard.css';

const isDuplicateIndex = (failure: DatabaseFailure) => failure.message.includes('Index with the same ID already exists');
const isMissingFile = (failure: DatabaseFailure) => failure.name === 'NotReadableError' || /missing file|Affected record should be considered irrecoverable/i.test(failure.message);
/** 上报用的类型：由谓词选出的写死枚举，报错原文不出门（docs/analytics.md）。 */
const failureKind = (failure: DatabaseFailure) => isDuplicateIndex(failure) ? '索引冲突'
  : isMissingFile(failure) ? '文件缺失'
  : failure.name === 'QuotaExceededError' || /full disk|disk full/i.test(failure.message) ? '空间不足'
  : failure.message.includes('连接超时') ? '打开超时'
  : /被其他标签页占用|正被占用|open blocked/.test(failure.message) ? '被占用'
  : '其他';

export default function DatabaseGuard({ children, readiness }: { children: React.ReactNode; readiness?: Promise<void> }) {
  const [ready, setReady] = useState(false);
  const [failure, setFailure] = useState<DatabaseFailure | null>(null);
  // 主库被清空重建过、还没向用户交代：先说清楚再进桌面，不能让空库看起来像新装。
  const [loss, setLoss] = useState<DatabaseLossSource | null>(pendingDatabaseLoss);
  const [readingRescueGuide, setReadingRescueGuide] = useState(false);

  useEffect(() => {
    let active = true, failed = false, mounted = false;
    const fail = (error: unknown) => {
      if (!active) return;
      const next = databaseFailure(error);
      if (!failed) trackEvent('显示数据库故障页', { 时机: mounted ? '使用中' : '启动', 类型: failureKind(next) });
      failed = true;
      setFailure(next);
      setReady(false);
    };
    const unsubscribe = subscribeDatabaseFailure(fail);
    const syncLoss = () => { if (active) setLoss(pendingDatabaseLoss()); };
    const unsubscribeLoss = subscribeDatabaseLoss(syncLoss);
    syncLoss(); // 首次渲染到订阅之间发现的也补上
    void (readiness || checkDatabaseReadable(openDB)).then(() => {
      if (active && !failed) { mounted = true; setReady(true); }
    }, fail);
    return () => { active = false; unsubscribe(); unsubscribeLoss(); };
  }, [readiness]);

  useEffect(() => {
    if (loss) trackEvent('显示本机数据清空提示', { 依据: loss === 'reported' ? '浏览器报告' : '本机对账' });
  }, [loss]);

  if (loss && readingRescueGuide) return <Amsg2RescueGuidePage onBack={() => setReadingRescueGuide(false)} />;
  if (loss) {
    return <main className="database-guard">
      <section aria-labelledby="database-loss-title">
        <span className="database-guard-label">SULLYOS · 本地存档</span>
        <h1 id="database-loss-title">本机数据已被清空</h1>
        <p role="alert">{loss === 'reported' ? `${HOST}检测到本地数据库文件损坏并清空了它` : `此设备上的本地数据库已被${HOST}清空`}，聊天、角色和记忆已不在本机。应用没有执行过重置。</p>
        <ul>
          <li>有云端备份或备份文件：继续后在「设置 → 备份与恢复」恢复。</li>
          <li>恢复之前请勿上传新的云备份，空白存档会取代较早的备份。</li>
          <li>正在使用主动消息 2.0：恢复备份或重新连接后端之前，请先通过<button type="button" className="database-guard-link" onClick={() => {
            trackEvent('打开救援模式指引', { 位置: '数据清空提示' });
            setReadingRescueGuide(true);
          }}>救援模式</button>导出云端保留的近期消息。</li>
          {IS_IOS_PACKAGE && <li>「{AUTO_BACKUP_LOCATION_TEXT}」中保留了最近的完整备份。</li>}
          <li>设备存储空间不足时容易再次发生，恢复前请先释放空间。</li>
        </ul>
        <div className="database-guard-actions">
          {/* 刷新而不是原地挂载：使用中才发现时，页面里的后台模块还带着清空前的状态。 */}
          <button type="button" onClick={() => { acknowledgeDatabaseLoss(); location.reload(); }}>继续</button>
        </div>
        <DatabaseDiagnosticDetails initiallyOpen />
      </section>
    </main>;
  }

  if (ready && !failure) return <>{children}</>;
  // Keep a mounted marker for the pre-React startup watchdog while storage is checked silently.
  if (!failure) return <div hidden data-database-pending aria-busy="true" />;
  const duplicateIndex = isDuplicateIndex(failure);
  const missingFile = isMissingFile(failure);

  return <main className="database-guard">
    <section aria-labelledby="database-guard-title">
      <span className="database-guard-label">SULLYOS · 本地存档</span>
      <h1 id="database-guard-title">暂时无法读取本地数据</h1>
      {/* 安装包里数据在 App 自己的存储中，也没有网页更新可查，说法换成对 App 成立的。 */}
      <p role="alert">{IS_PACKAGED_APP ? `读取失败不代表数据已被清空。主界面已暂停加载，请勿${REMOVE_APP}。` : '读取失败不代表数据已被清空。主界面已暂停加载，请先保留当前浏览器和原访问网址。'}</p>
      {duplicateIndex && <p>{IS_PACKAGED_APP ? `系统报告数据库内部索引冲突。目前无法确认存档是否完整；${REMOVE_APP}无法保留原存档。` : '浏览器报告数据库内部索引冲突。目前无法确认存档是否完整；清理网站数据无法保留原存档。'}</p>}
      {missingFile && <p>{HOST}报告本地数据文件缺失，目前无法确认受损范围。可先在下方生成抢救备份，保存仍能读取的数据；已经丢失的文件无法保证恢复。</p>}
      <ul>
        <li>{IS_PACKAGED_APP ? `请勿${REMOVE_APP}，也请勿用空备份覆盖已有备份。` : '请勿卸载应用、清除网站数据或用空备份覆盖已有备份。'}</li>
        <li>{IS_PACKAGED_APP ? '可从后台彻底关闭 App 后重新打开' : '可关闭同站点的其他标签页与桌面入口，再重试'}；持续失败请先导出抢救备份并反馈诊断。</li>
      </ul>
      <div className="database-guard-actions">
        <button type="button" onClick={() => location.reload()}>重新读取</button>
        {!IS_PACKAGED_APP && <a href={`${import.meta.env.BASE_URL}recover.html`}>检查网页更新</a>}
      </div>
      <DatabaseRescue />
      <DatabaseDiagnosticDetails failure={failure} initiallyOpen />
    </section>
  </main>;
}
