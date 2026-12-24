import React, { useEffect, useRef, useState } from 'react';
import SettingsDetailPage from './SettingsDetailPage';
import Modal, { MODAL_DANGER_BUTTON_CLASS } from '../os/Modal';
import {
  CALLOUT_DANGER_CLASS, CALLOUT_WARNING_CLASS, CARD_CLASS, CARD_HEADER_CLASS, CARD_TITLE_CLASS, COLLAPSE_ROW_CLASS, FIELD_CLASS,
  INLINE_BUTTON_CLASS, ROW_CLASS, ROW_SUB_CLASS, ROW_TITLE_CLASS,
} from '../os/fieldStyles';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import ConfirmDialog from '../os/ConfirmDialog';
import Checkbox from '../os/Checkbox';
import { AmsgIcon } from './AmsgArtwork';
import type { CharacterProfile } from '../../types';
import { ActiveMsgClient } from '../../utils/activeMsgClient';
import { ActiveMsgStore } from '../../utils/activeMsgStore';
import {
  CloudDataError, CLOUD_RESOURCE_LABELS, cloudResourceIdentity, describeCloudOperation, mergeCloudResourcePage, readCloudPageSummary,
  type CloudDataSession, type CloudResource, type CloudResourceType, type CloudDataGap,
  type CloudDataSummary, type CloudCleanupPlan, type CloudCleanupOperation, type CloudOwner, type CloudOwnerState,
} from '../../utils/amsgCloudData';
import { collectCloudInventory, formatCloudSize, type CloudInventory } from '../../utils/amsgCloudInventory';
import { pendingCloudRetirements, retireCloudCharacter } from '../../utils/amsgCloudRetirement';
import { readDetachedWorkers } from '../../utils/amsgDetachedWorkers';
import { AMSG_GLOBAL_CONFIG_EVENT, isAmsg2GloballyEnabled } from '../../utils/amsgGlobalGate';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  characters: CharacterProfile[];
  addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

// 卡片里的一条记录（不是「标题 + 右侧控件」那种行，所以不用 ROW_CLASS 的最小高度）。
const LIST_ROW_CLASS = 'border-t border-slate-100 py-3 first:border-t-0';
// 行内的删除按钮：危险层（红底白字），尺寸和 INLINE_BUTTON_CLASS 一致。
const INLINE_DANGER_BUTTON_CLASS = 'inline-flex min-h-[36px] shrink-0 items-center justify-center rounded-xl bg-red-600 px-3 text-[13px] font-bold text-white transition-colors hover:bg-red-700 disabled:opacity-40';
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
const ownerKey = (owner: CloudOwner) => JSON.stringify([owner.type, owner.id]);
const RESOURCE_STATUS_LABELS: Record<string, string> = { pending: '待处理', running: '处理中', processing: '处理中', completed: '已完成', failed: '失败', acked: '已接收', delivered: '已送达', registered: '已登记', unreadable: '内容无法读取', 'orphan-chunks': '未清理完的缓存碎片' };
const resourceStatus = (status: string) => RESOURCE_STATUS_LABELS[status] ?? status;
const localDate = (time: number | null) => time == null ? '更新时间未知' : new Date(time).toLocaleString();

const Gaps: React.FC<{ gaps: CloudDataGap[] }> = ({ gaps }) => gaps.length ? (
  <div className={`${CALLOUT_WARNING_CLASS} space-y-1`} role="status">
    <p className="font-semibold">部分数据尚未确认，不能据此判断云端已清空</p>
    {gaps.map((gap, index) => <p key={`${gap.source}:${gap.code}:${index}`}>{gap.message}</p>)}
  </div>
) : null;

/** 以服务端资源为清单；本地角色只补充身份提示。清理状态留在服务端，不随关页丢失。 */
const AmsgCloudDataModal: React.FC<Props> = ({ isOpen, onClose, characters, addToast }) => {
  const [knownCharacters, setKnownCharacters] = useState(characters);
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void import('../../utils/userSpaceCloudSettings').then(module => module.allSpaceCharacters()).then(all => {
      if (!cancelled) setKnownCharacters(all);
    }).catch(() => { /* Cloud identities remain available if local storage cannot be read. */ });
    return () => { cancelled = true; };
  }, [isOpen, characters]);
  const [session, setSession] = useState<CloudDataSession | null>(null);
  const [resources, setResources] = useState<CloudResource[]>([]);
  const [summary, setSummary] = useState<CloudDataSummary | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [gaps, setGaps] = useState<CloudDataGap[]>([]);
  const [complete, setComplete] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<CloudResourceType | ''>('');
  const [selectedOwner, setSelectedOwner] = useState<CloudOwner | null>(null);
  const [knownOwners, setKnownOwners] = useState<CloudOwnerState[]>([]);
  const [ownerState, setOwnerState] = useState<CloudOwnerState | null>(null);
  const [operations, setOperations] = useState<CloudCleanupOperation[]>([]);
  const [plan, setPlan] = useState<CloudCleanupPlan | null>(null);
  const [restore, setRestore] = useState<CloudOwner | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [unsupported, setUnsupported] = useState(false);
  const [legacy, setLegacy] = useState<CloudInventory | null>(null);
  const [operationError, setOperationError] = useState('');
  const [pendingRetirements, setPendingRetirements] = useState<Array<{ id: string; name: string }>>([]);
  const [lookupId, setLookupId] = useState('');
  const [detached, setDetached] = useState<string[]>([]);
  const [globallyPaused, setGloballyPaused] = useState(false);
  const [pausedWorkerUrl, setPausedWorkerUrl] = useState('');
  const epoch = useRef(0);
  const executing = useRef(false);
  const requestId = useRef('');

  const loadResources = async (current: CloudDataSession, options: { type?: CloudResourceType; owner?: CloudOwner; cursor?: string }, requestEpoch: number, includeSummary = false) => {
    const page = await current.listResources({ ...options, limit: 50 });
    if (epoch.current !== requestEpoch) return;
    setResources(previous => options.cursor ? mergeCloudResourcePage(previous, page.resources) : page.resources);
    setCursor(page.nextCursor);
    setComplete(page.complete);
    setGaps(previous => options.cursor ? [...previous, ...page.gaps] : page.gaps);
    if (includeSummary) {
      try {
        const pageSummary = await readCloudPageSummary(current, page);
        if (epoch.current === requestEpoch) setSummary(pageSummary);
      } catch (failure) {
        if (epoch.current === requestEpoch) setGaps(previous => [...previous, { source: 'summary', code: 'READ_FAILED', message: errorText(failure) }]);
      }
    }
  };

  const open = async () => {
    const requestEpoch = ++epoch.current;
    setBusy(true); setComplete(false); setGaps([]); setPendingRetirements([]); setError(''); setUnsupported(false); setLegacy(null); setSession(null);
    setResources([]); setSelected(new Set()); setFilter(''); setSelectedOwner(null); setOwnerState(null); setKnownOwners([]);
    setSummary(null); setOperations([]); setOperationError(''); setPlan(null); setRestore(null); setCursor(null);
    setGloballyPaused(false); setPausedWorkerUrl('');
    try {
      const globalConfig = await ActiveMsgStore.getGlobalConfig();
      if (epoch.current !== requestEpoch) return;
      if (globalConfig.workerUrl?.trim() && globalConfig.userId) {
        try {
          setPendingRetirements(pendingCloudRetirements({ workerUrl: globalConfig.workerUrl, userId: globalConfig.userId }));
        } catch {
          setError('本机的未确认请求记录无法读取，云端清单仍可查看和管理。');
        }
      }
      if (!isAmsg2GloballyEnabled(globalConfig)) {
        setGloballyPaused(true);
        setPausedWorkerUrl(globalConfig.workerUrl?.trim() || '');
        return;
      }
      const current = await ActiveMsgClient.openCloudDataSession();
      if (epoch.current !== requestEpoch) return;
      setSession(current);
      try { setPendingRetirements(pendingCloudRetirements(current)); }
      catch { setError('本机的未确认请求记录无法读取，云端清单仍可查看和管理。'); }
      const results = await Promise.allSettled([
        loadResources(current, {}, requestEpoch, true), current.listOperations(), current.listOwners(),
      ]);
      if (epoch.current !== requestEpoch) return;
      if (results[0].status === 'rejected') setError(errorText(results[0].reason));
      if (results[1].status === 'fulfilled') {
        setOperations(results[1].value.operations);
        if (!results[1].value.complete) setOperationError('最近清理记录未能完整读取，请刷新记录重试。');
      } else setOperationError(errorText(results[1].reason));
      if (results[2].status === 'fulfilled') {
        const directory = results[2].value; setKnownOwners(directory.owners);
        if (!directory.complete || directory.gaps.length) setGaps(previous => [...previous, { source: 'owners', code: 'INCOMPLETE', message: '角色目录尚未完整读取，已停用角色可能暂未列出。' }, ...directory.gaps]);
      } else { const message = errorText(results[2].reason); setGaps(previous => [...previous, { source: 'owners', code: 'READ_FAILED', message }]); }
    } catch (failure) {
      if (epoch.current !== requestEpoch) return;
      setUnsupported(failure instanceof CloudDataError && failure.code === 'CLOUD_DATA_UNSUPPORTED');
      setError(errorText(failure));
    } finally { if (epoch.current === requestEpoch) setBusy(false); }
  };

  useEffect(() => {
    if (isOpen) {
      setDetached(readDetachedWorkers().map(row => row.url));
      void open();
      const onGlobalCfg = () => { void open(); };
      window.addEventListener(AMSG_GLOBAL_CONFIG_EVENT, onGlobalCfg);
      return () => {
        epoch.current += 1;
        window.removeEventListener(AMSG_GLOBAL_CONFIG_EVENT, onGlobalCfg);
      };
    }
    return () => { epoch.current += 1; };
  }, [isOpen]);

  // 只轮询未结束操作的轻量记录；不会按时扫描整个数据库。
  const pendingIds = operations.filter(operation => operation.status === 'pending' || operation.status === 'running').map(operation => operation.id).join('|');
  useEffect(() => {
    if (!isOpen || !session || !pendingIds) return;
    let cancelled = false;
    let polling = false;
    const timer = setInterval(async () => {
      if (polling) return;
      polling = true;
      try {
        const updates = await Promise.allSettled(pendingIds.split('|').map(id => session.getOperation(id)));
        if (cancelled) return;
        const successful = updates.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
        setOperations(previous => previous.map(operation => successful.find(update => update.id === operation.id) ?? operation));
        if (updates.some(result => result.status === 'rejected')) setOperationError('暂时无法读取部分清理进度，云端操作不会因此取消。');
        else setOperationError('');
      } finally { polling = false; }
    }, 4000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [isOpen, session, pendingIds]);

  const refresh = async (nextFilter = filter, nextOwner = selectedOwner, nextCursor?: string) => {
    if (!session || busy) return;
    const requestEpoch = ++epoch.current;
    setBusy(true); setError('');
    if (!nextCursor) { setResources([]); setCursor(null); setSelected(new Set()); }
    setFilter(nextFilter); setSelectedOwner(nextOwner); setOwnerState(null);
    try {
      await loadResources(session, { ...(nextFilter ? { type: nextFilter } : {}), ...(nextOwner ? { owner: nextOwner } : {}), ...(nextCursor ? { cursor: nextCursor } : {}) }, requestEpoch, !nextCursor);
      if (nextOwner) {
        const state = await session.getOwner(nextOwner);
        if (epoch.current === requestEpoch) setOwnerState(state);
      } else setOwnerState(null);
    } catch (failure) { if (epoch.current === requestEpoch) setError(errorText(failure)); }
    finally { if (epoch.current === requestEpoch) setBusy(false); }
  };

  const preview = async (owner?: CloudOwner) => {
    if (!session || executing.current) return;
    executing.current = true; setBusy(true); setError('');
    try {
      const next = await session.prepare(owner ? { mode: 'retire-owner', owner } : { mode: 'purge', resourceIds: [...selected] });
      requestId.current = crypto.randomUUID();
      setPlan(next);
    } catch (failure) { setError(errorText(failure)); }
    finally { executing.current = false; setBusy(false); }
  };

  const execute = async () => {
    if (!session || !plan || executing.current) return;
    executing.current = true; setBusy(true); setError('');
    try {
      const operation = await session.start(plan, requestId.current);
      setOperations(previous => [operation, ...previous.filter(row => row.id !== operation.id)]);
      setPlan(null); setSelected(new Set());
      addToast(operation.status === 'failed' ? '清理未完成，请查看下面的失败原因。' : describeCloudOperation(operation).complete ? '云端已确认清理完成。' : '清理已交给云端，可在最近清理中查看进度。', operation.status === 'failed' ? 'error' : 'info');
    } catch (failure) { setError(errorText(failure)); }
    finally { executing.current = false; setBusy(false); }
  };

  const restoreOwner = async () => {
    if (!session || !restore || executing.current) return;
    executing.current = true; setBusy(true);
    try {
      await session.restoreOwner(restore);
      setRestore(null);
      addToast('已允许此角色重新写入云端，旧数据和旧任务不会恢复。', 'success');
      await open();
    } catch (failure) { setRestore(null); setError(errorText(failure)); }
    finally { executing.current = false; setBusy(false); }
  };

  const retryRetirement = async (character: { id: string; name: string }) => {
    if (busy || executing.current) return;
    executing.current = true; setBusy(true);
    try {
      const result = await retireCloudCharacter(character, session ?? undefined);
      if (result.status === 'failed') { setError(result.detail); return; }
      if (result.status !== 'accepted') { setError('当前连接尚无法确认完整清理，请更新 Worker 后重试。'); return; }
      addToast(result.completed ? '云端清理完成。' : '云端已受理，可在最近清理中查看进度。', 'info');
      await open();
    } finally { executing.current = false; setBusy(false); }
  };

  const readLegacy = async () => {
    setBusy(true);
    try { setLegacy(await collectCloudInventory(characters)); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  };

  const refreshOperations = async () => {
    if (!session) return;
    try {
      const result = await session.listOperations(); setOperations(result.operations);
      setOperationError(result.complete ? '' : '清理记录尚未完整读取。');
    } catch (failure) { setOperationError(errorText(failure)); }
  };

  const owners = [...new Map([
    ...knownOwners.filter(state => state.owner.type === 'character').map(state => state.owner),
    ...resources.flatMap(row => row.owner?.type === 'character' ? [row.owner] : []),
    ...operations.flatMap(row => row.owner?.type === 'character' ? [row.owner] : []),
    ...(selectedOwner ? [selectedOwner] : []),
  ].map(owner => [ownerKey(owner), owner])).values()];
  const close = () => { if (!executing.current) onClose(); };
  useLocalBackHandler(() => { if (!busy) { setPlan(null); setRestore(null); setError(''); } return true; }, 60, isOpen && Boolean(plan || restore));
  const allGaps = [...gaps, ...(summary?.gaps ?? []), ...(summary && !summary.complete && !summary.gaps.length ? [{ source: 'summary', code: 'INCOMPLETE', message: '云端汇总尚未确认完整。' }] : [])];

  return <>
    <SettingsDetailPage isOpen={isOpen} hidden={Boolean(plan || restore)} title="云端数据管理" onClose={close} footer={session ? (
      // 左上返回就是关闭，底部只留「预览清理」，一个面板只留一个出口
      <button type="button" disabled={busy || !selected.size} onClick={() => void preview()} className={MODAL_DANGER_BUTTON_CLASS}>预览清理 ({selected.size})</button>
    ) : undefined}>
      <div className="space-y-4 text-xs leading-[18px]">
        <p className="mx-1 text-[13px] leading-5 text-slate-600">其他设备可能仍在使用，请按实际需要选择。</p>
        {globallyPaused && (
          <div role="status" className={`${CALLOUT_WARNING_CLASS} space-y-1.5`}>
            <p className="font-semibold">主动消息 2.0 总开关已暂停</p>
            <p>要查看或清理云端清单，请先在设置中恢复总开关。</p>
            {pausedWorkerUrl ? <p className="break-all text-xs text-orange-700">已保存连接：{pausedWorkerUrl}</p> : null}
          </div>
        )}
        {globallyPaused && !!pendingRetirements.length && (
          <div className={`${CALLOUT_WARNING_CLASS} space-y-2`}>
            <p className="font-semibold">本机待补送的删除请求</p>
            <p>以下角色在暂停期间已在本地删除，恢复总开关后会自动补送云端停用清理。</p>
            {pendingRetirements.map(character => (
              <div key={character.id} className="flex items-center justify-between gap-2">
                <span className="min-w-0 break-all">{character.name}（{character.id}）</span>
                <button type="button" disabled className={INLINE_BUTTON_CLASS}>待恢复后补送</button>
              </div>
            ))}
          </div>
        )}
        {error && <div role="alert" className={CALLOUT_DANGER_CLASS}>{error}<div className="mt-2"><button type="button" className={INLINE_BUTTON_CLASS} disabled={busy} onClick={() => void open()}>重新连接</button></div></div>}
        {busy && <p role="status" className="mx-1 text-slate-500">正在向云端确认…</p>}
        {unsupported && <div className={`${CALLOUT_WARNING_CLASS} space-y-2`}><p>旧版清单不包含所有结果和未知归属数据，仅供参考。完整管理需要更新 Worker。</p><button type="button" className={INLINE_BUTTON_CLASS} disabled={busy} onClick={() => void readLegacy()}>查看旧版有限清单</button></div>}
        {legacy && <div className={CARD_CLASS}>{[...legacy.live, ...legacy.orphans].map(row => <div key={row.charId} className={LIST_ROW_CLASS}><p className={ROW_TITLE_CLASS}>{row.local?.name ?? '本机未关联角色'}</p><p className="break-all text-slate-500">{row.charId}</p><p className="text-slate-600">{row.taskCount} 个任务，{row.credPurposes.length} 项凭据</p></div>)}{legacy.gaps.map(gap => <p key={gap.kind} className={`${LIST_ROW_CLASS} text-orange-700`}>{gap.message}</p>)}{legacy.globals.map(row => <p key={row.namespace} className={`${LIST_ROW_CLASS} break-all text-slate-600`}>{row.namespace}：{formatCloudSize(row.usage.byteSize)}</p>)}</div>}
        {session && <>
          <div className={`${CARD_CLASS} pb-4`}>
            <div className={ROW_CLASS}><span className="min-w-0 flex-1"><span className={ROW_TITLE_CLASS}>当前连接</span><span className={`${ROW_SUB_CLASS} break-all`}>{session.workerUrl}</span></span></div>
            {summary && <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-100 py-3 text-[13px] text-slate-600">{summary.counts.map(row => <span key={row.type}>{CLOUD_RESOURCE_LABELS[row.type]} <b className="text-slate-700">{row.count}</b></span>)}</div>}
            <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-4">
              <select aria-label="数据类别" value={filter} disabled={busy} onChange={event => void refresh(event.target.value as CloudResourceType | '')} className={`${FIELD_CLASS} min-w-0`}><option value="">所有类别</option>{Object.entries(CLOUD_RESOURCE_LABELS).map(([type, label]) => <option key={type} value={type}>{label}</option>)}</select>
              <select aria-label="角色归属" value={selectedOwner ? ownerKey(selectedOwner) : ''} disabled={busy} onChange={event => void refresh(filter, owners.find(owner => ownerKey(owner) === event.target.value) ?? null)} className={`${FIELD_CLASS} min-w-0`}><option value="">所有归属</option>{owners.map(owner => <option key={ownerKey(owner)} value={ownerKey(owner)}>{owner.label ?? owner.id}</option>)}</select>
            </div>
            <details className="amsg-details mt-2"><summary className={COLLAPSE_ROW_CLASS}>按角色 ID 查找（包括已停用角色）<AmsgIcon name="chevron" className="amsg-details-chevron" /></summary><div className="mt-1 flex gap-2"><input aria-label="角色 ID" value={lookupId} onChange={event => setLookupId(event.target.value)} placeholder="完整角色 ID" className={`${FIELD_CLASS} min-w-0 flex-1`} /><button type="button" disabled={busy || !lookupId.trim()} className={`${INLINE_BUTTON_CLASS} min-h-[44px]`} onClick={() => void refresh('', { type: 'character', id: lookupId.trim() })}>查询</button></div></details>
          </div>
          <Gaps gaps={allGaps} />
          {!!pendingRetirements.length && <div className={`${CALLOUT_WARNING_CLASS} space-y-2`}><p className="font-semibold">本机尚未确认受理的删除请求</p>{pendingRetirements.map(character => <div key={character.id} className="flex items-center justify-between gap-2"><span className="min-w-0 break-all">{character.name}（{character.id}）</span><button type="button" disabled={busy} className={INLINE_BUTTON_CLASS} onClick={() => void retryRetirement(character)}>重试删除</button></div>)}</div>}
          {selectedOwner && <div className={`${CARD_CLASS} space-y-3 py-4`}><p className="break-all text-[13px] font-semibold text-slate-700">{selectedOwner.label ?? '未命名角色'}：{selectedOwner.id}</p>{ownerState?.retired ? <p className="text-red-700">云端已停用此角色，旧请求不能重新写入。</p> : null}<div className="flex flex-wrap gap-2"><button type="button" disabled={busy} className={INLINE_DANGER_BUTTON_CLASS} onClick={() => void preview(selectedOwner)}>彻底移除云端数据</button>{ownerState?.complete && <button type="button" disabled={busy} className={INLINE_BUTTON_CLASS} onClick={() => setRestore(selectedOwner)}>{ownerState.retired ? '允许重新使用' : '在本机重新连接'}</button>}</div></div>}
          <div className={CARD_CLASS}>
            <div className={CARD_HEADER_CLASS}><span className="min-w-0 text-[13px] text-slate-600">已加载 {resources.length} 项{cursor ? '，还有更多' : complete ? '' : '，清单未确认完整'}</span><button type="button" className={INLINE_BUTTON_CLASS} disabled={busy} onClick={() => void refresh()}>重新清点</button></div>
            {resources.length > 0 && <div className="flex gap-2 border-t border-slate-100 py-3"><button type="button" className={INLINE_BUTTON_CLASS} disabled={busy} onClick={() => setSelected(new Set(resources.map(row => row.id)))}>选中已加载项</button><button type="button" className={INLINE_BUTTON_CLASS} disabled={busy} onClick={() => setSelected(new Set())}>取消选择</button></div>}
            {resources.map(row => {
              const identity = cloudResourceIdentity(row, knownCharacters);
              return <Checkbox key={row.id} checked={selected.has(row.id)} disabled={busy} onChange={() => setSelected(previous => { const next = new Set(previous); if (next.has(row.id)) next.delete(row.id); else next.add(row.id); return next; })} className="w-full gap-3 rounded-none border-t border-slate-100 py-3" label={
                <span className="block min-w-0"><span className={`${ROW_TITLE_CLASS} break-words`}>{identity.name}</span><span className="block break-all text-xs text-slate-500">{identity.detail}{row.owner?.type === 'character' ? identity.local ? '（本机有关联）' : '（本机未关联）' : ''}</span><span className="mt-1 block break-all text-slate-600">{CLOUD_RESOURCE_LABELS[row.type]}：{row.label}</span><span className="block text-xs text-slate-500">{row.byteSize == null ? '大小未知' : formatCloudSize(row.byteSize)} · {localDate(row.updatedAt)}{row.status ? ` · ${resourceStatus(row.status)}` : ''}</span></span>
              } />;
            })}
            {!busy && resources.length === 0 && <p className="border-t border-slate-100 py-4 text-center text-slate-500">{complete && !allGaps.length ? '该范围内暂无云端数据。' : '当前没有可显示的记录，清单仍待确认。'}</p>}
            {cursor && <div className="border-t border-slate-100 py-3"><button type="button" className={`${INLINE_BUTTON_CLASS} w-full`} disabled={busy} onClick={() => void refresh(filter, selectedOwner, cursor)}>继续加载</button></div>}
          </div>
          <section className={CARD_CLASS}><div className={CARD_HEADER_CLASS}><h4 className={CARD_TITLE_CLASS}>最近清理</h4><button type="button" className={INLINE_BUTTON_CLASS} onClick={() => void refreshOperations()}>刷新记录</button></div><p className={`${LIST_ROW_CLASS} text-slate-500`}>后续批次由 Worker 的定时触发继续处理；若暂停了后台任务，请先恢复。</p>{operationError && <p role="alert" className="pb-3 text-orange-700">{operationError}</p>}
            {operations.map(operation => {
              const result = describeCloudOperation(operation);
              return <div key={operation.id} className={`${LIST_ROW_CLASS} space-y-1`}><p className={result.complete ? 'font-semibold text-primary-text' : 'font-semibold text-slate-700'}>{result.label}{operation.owner ? ` · ${operation.owner.label ?? operation.owner.id}` : ''}</p><p className="text-slate-500">已删 {result.deleted}，剩余 {result.remaining}，失败 {result.failed}</p>{operation.counts.map(row => <p key={row.type} className="text-xs text-slate-500">{CLOUD_RESOURCE_LABELS[row.type]}：已删 {row.deleted} / 剩余 {row.remaining} / 失败 {row.failed}</p>)}{operation.errors.map((item, index) => <p key={index} className="break-words text-red-700">{item.message}</p>)}<p className="break-all text-xs text-slate-500">{operation.id}</p>{operation.owner?.type === 'character' && <button type="button" className="relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] text-xs font-semibold text-primary-text" disabled={busy} onClick={() => void refresh('', operation.owner)}>查看此角色</button>}</div>;
            })}
            {!operations.length && !operationError && <p className={`${LIST_ROW_CLASS} text-slate-500`}>暂无清理记录。</p>}
          </section>
        </>}
        {!!detached.length && <details className="amsg-details border-t border-slate-100 text-slate-500"><summary className={COLLAPSE_ROW_CLASS}>此前断开的 Worker<AmsgIcon name="chevron" className="amsg-details-chevron" /></summary><p className="pb-2">当前清单不包含这些连接。如需管理，请在配置中重新连接对应地址。</p>{detached.map(url => <p key={url} className="break-all">{url}</p>)}</details>}
      </div>
    </SettingsDetailPage>
    <Modal isOpen={isOpen && !!plan} title={plan?.mode === 'retire-owner' ? '确认彻底移除' : '确认清理范围'} onClose={() => { if (!busy) { setPlan(null); setError(''); } }} footer={<button type="button" disabled={busy || !plan?.complete || !!plan.gaps.length} onClick={() => void execute()} className={MODAL_DANGER_BUTTON_CLASS}>{busy ? '正在提交…' : plan?.mode === 'retire-owner' ? '彻底移除' : '清理'}</button>}>
      {plan && <div className="space-y-3 text-xs leading-relaxed text-slate-600"><p>以下范围由云端确认，共 {plan.count} 项。</p>{plan.counts.map(row => <p key={row.type}>{CLOUD_RESOURCE_LABELS[row.type]}：{row.count} 项</p>)}{!!plan.resources.length && <details className="amsg-details"><summary className={COLLAPSE_ROW_CLASS}>查看具体数据<AmsgIcon name="chevron" className="amsg-details-chevron" /></summary><div className="mt-2 max-h-48 space-y-2 overflow-y-auto">{plan.resources.map(resource => <p key={resource.id} className="break-all">{cloudResourceIdentity(resource, characters).name} · {CLOUD_RESOURCE_LABELS[resource.type]}：{resource.label}</p>)}</div></details>}<p className="break-all">当前连接：{session?.workerUrl}</p>{plan.owner && <p className="break-all">归属：{plan.owner.label ?? plan.owner.id}（{plan.owner.id}）</p>}<p className="font-semibold text-red-700">{plan.mode === 'retire-owner' ? '先停用此角色，再清除执行时它名下的全部云端数据。之后必须明确允许重新使用，才可继续上传；已发出的通知无法撤回。归属未知的记录需要单独检查。' : '仅删除预览中选定的数据，不会删除本地记录。后续聊天可能重新上传；清除上下文或凭据可能使相关任务失败。'}</p>{plan.impacts.map((impact, index) => <p key={index}>{impact}</p>)}<Gaps gaps={plan.gaps} /><p>已清除的数据无法撤销。</p>{error && <p role="alert" className="text-red-700">{error}</p>}</div>}
    </Modal>
    <ConfirmDialog isOpen={isOpen && !!restore} title="允许重新写入云端" message={`允许「${restore?.label ?? '此角色'}」（${restore?.id ?? ''}）在此设备上重新使用云端。旧数据和旧任务不会恢复，也不会重新接受删除前的旧请求。`} confirmText={busy ? '处理中…' : '允许'} onConfirm={() => void restoreOwner()} onCancel={() => { if (!busy) setRestore(null); }} />
  </>;
};

export default AmsgCloudDataModal;
