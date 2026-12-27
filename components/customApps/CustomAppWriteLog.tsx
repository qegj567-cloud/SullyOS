// 应用管理详情页里的「写入记录」：这个 App 写回主应用的每一笔，可以查看原文、逐笔撤销。设计见 docs/custom-apps.md「写入记录与撤销」。
// 内容原文来自 App，只当纯文本显示。撤销会删数据，先确认；收不回的部分按目标查 writeLog.ts 的表写进确认框。
import React, { useEffect, useRef, useState } from 'react';
import { useOS } from '../../context/OSContext';
import type { ConfirmRequestOptions } from '../../hooks/useConfirmDialog';
import type { CustomAppSummary } from '../../utils/customApps/installed';
import { listCustomAppWrites, undoCustomAppWrite } from '../../utils/customApps/writes';
import { describeWriteRecord, formatWriteTime, showWriteLog, WRITE_UNDO_LOSSES } from '../../utils/customApps/writeLog';
import type { CustomAppWriteRecord } from '../../utils/customApps/types';
import { trackCustomAppWriteLogViewed, trackCustomAppWriteUndo } from '../../utils/customAppAnalytics';

const PAGE_SIZE = 20;
// 超过这个长度或有换行才给「展开」：两行放得下的不用点
const LONG_CONTENT = 60;

const tag = 'rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-500';

interface Props {
  app: CustomAppSummary;
  requestConfirm(options: ConfirmRequestOptions): Promise<boolean>;
}

const CustomAppWriteLog: React.FC<Props> = ({ app, requestConfirm }) => {
  const { characters, addToast } = useOS();
  // null：还在读；'failed'：没读出来
  const [records, setRecords] = useState<CustomAppWriteRecord[] | null | 'failed'>(null);
  const [version, setVersion] = useState(0);
  const [shown, setShown] = useState(PAGE_SIZE);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  // 上一次撤销没删掉的条数，只在这一页上记着；数据本身留在记录的 effects 里，再点一次只重试它们
  const [leftovers, setLeftovers] = useState<Record<string, number>>({});
  const [undoing, setUndoing] = useState<string | null>(null);
  // 进一次详情页只报一次查看，撤销后重读列表不算
  const viewReported = useRef(false);

  useEffect(() => {
    let alive = true;
    listCustomAppWrites(app.id).then((list) => {
      if (!alive) return;
      setRecords(list);
      if (list.length > 0 && !viewReported.current) {
        viewReported.current = true;
        trackCustomAppWriteLogViewed();
      }
    }, () => { if (alive) setRecords('failed'); });
    return () => { alive = false; };
  }, [app.id, version]);

  const characterName = (id: string | undefined) => (id === undefined ? '' : characters.find((item) => item.id === id)?.name ?? '已删除的角色');

  const describe = (record: CustomAppWriteRecord) => describeWriteRecord(record, app.writePurposes, characterName(record.characterId));

  const toggle = (id: string) => setExpanded((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const undo = async (record: CustomAppWriteRecord) => {
    const loss = WRITE_UNDO_LOSSES[record.target];
    const confirmed = await requestConfirm({
      title: '撤销此写入？',
      message: (
        <>
          将删除已写入的 {record.effects.length} 条内容。
          {loss && <span className="mt-2 block">{loss}</span>}
        </>
      ),
      confirmText: '撤销',
    });
    if (!confirmed) return;
    setUndoing(record.id);
    try {
      const result = await undoCustomAppWrite(record.id);
      trackCustomAppWriteUndo(record.target, result.ok ? 'done' : 'partial');
      setLeftovers((current) => {
        const next = { ...current };
        if (result.ok) delete next[record.id];
        else next[record.id] = result.failed.length;
        return next;
      });
    } catch {
      trackCustomAppWriteUndo(record.target, 'failed');
      addToast('撤销失败，请稍后再试', 'error');
    } finally {
      setUndoing(null);
      setVersion((n) => n + 1);
    }
  };

  if (!showWriteLog(app.permissions.includes('write'), Array.isArray(records) ? records.length : undefined)) return null;

  const renderRecord = (record: CustomAppWriteRecord) => {
    const where = describe(record);
    const open = expanded.has(record.id);
    const long = record.content.length > LONG_CONTENT || record.content.includes('\n');
    const leftover = leftovers[record.id];
    return (
      <li key={record.id} className="border-t border-slate-100 pt-3 first:border-t-0 first:pt-0">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-slate-700">{record.purposeLabel}</p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-500">{formatWriteTime(record.createdAt)}</span>
              <span className={tag}>{record.trigger === 'auto' ? '自动' : '手动'}</span>
              <span className={tag}>{record.asked ? '已确认' : '未询问'}</span>
            </div>
            {where && <p className="mt-1 break-words text-xs text-slate-500">{where}</p>}
          </div>
          {record.undoneAt !== undefined ? (
            <span className="shrink-0 pt-0.5 text-xs font-bold text-slate-500">已撤销</span>
          ) : record.cannotUndo ? (
            // 迁入为独立用户时编号没能对上：拿旧编号删会找不到数据、误报成功，所以不给撤销
            <span className="shrink-0 pt-0.5 text-xs font-bold text-slate-500">迁入后不能撤销</span>
          ) : (
            <button
              onClick={() => void undo(record)}
              disabled={undoing !== null}
              className="relative before:absolute before:-inset-x-1 before:-inset-y-2 before:content-[''] shrink-0 rounded-full bg-red-50 px-3 py-1 text-xs font-bold text-red-600 active:scale-95 transition-transform disabled:opacity-40"
            >
              {undoing === record.id ? '撤销中…' : leftover ? '重试' : '撤销'}
            </button>
          )}
        </div>
        {leftover > 0 && record.undoneAt === undefined && <p className="mt-1 text-xs text-red-600">还有 {leftover} 条未删除</p>}
        <p
          className={`mt-2 whitespace-pre-wrap break-words rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600 ${
            open ? 'max-h-72 overflow-y-auto' : 'line-clamp-2'
          } ${record.undoneAt !== undefined ? 'opacity-60' : ''}`}
        >
          {record.content}
        </p>
        {long && (
          <button onClick={() => toggle(record.id)} aria-expanded={open} className="relative before:absolute before:-inset-x-2 before:-top-1.5 before:-bottom-3.5 before:content-[''] mt-1 text-xs font-bold text-slate-500 active:opacity-60">
            {open ? '收起' : '展开'}
          </button>
        )}
      </li>
    );
  };

  return (
    <section className="rounded-2xl bg-white border border-slate-100 p-4">
      <h2 className="mb-2 text-xs font-bold text-slate-500">写入记录</h2>
      {records === null ? (
        <p className="text-sm text-slate-500">…</p>
      ) : records === 'failed' ? (
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-slate-500">读取失败</p>
          <button onClick={() => setVersion((n) => n + 1)} className="shrink-0 rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600 active:scale-95 transition-transform">重试</button>
        </div>
      ) : records.length === 0 ? (
        <p className="text-sm text-slate-500">暂无写入记录</p>
      ) : (
        <>
          <ul className="space-y-3">{records.slice(0, shown).map(renderRecord)}</ul>
          {records.length > shown && (
            <button onClick={() => setShown((n) => n + PAGE_SIZE)} className="mt-3 w-full rounded-xl bg-slate-100 py-2 text-xs font-bold text-slate-600 active:scale-[0.98] transition-transform">
              显示更多
            </button>
          )}
        </>
      )}
    </section>
  );
};

export default CustomAppWriteLog;
