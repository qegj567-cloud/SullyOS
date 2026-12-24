import React, { useEffect, useState } from 'react';
import type { APIConfig, ApiPreset, DialogueApiConfig } from '../types';
import { describeDialogueApi, pickDialogueApi } from '../utils/characterApi';
import { ActiveMsgClient } from '../utils/activeMsgClient';
import { collectReproductionReport, startReproduction } from '../utils/amsgReproductionClient';
import { listDiagnosticRuns, updateDiagnosticRun, type DiagnosticRun } from '../utils/amsgReproductionStore';
import { shareOrDownloadBlob } from '../utils/shareExport';
import ApiSlotEditor from './settings/ApiSlotEditor';
import { resolveEffectiveSlot } from '../utils/apiSlots';
import { IS_PACKAGED_APP } from '../utils/iosPackage';

const field = 'w-full min-w-0 bg-white border border-slate-200/60 rounded-xl px-3 py-2.5 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-primary/30';
const button = 'px-3 py-2.5 rounded-xl text-xs font-bold active:scale-95 transition-transform disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40';
const statusLabel = { preparing: '准备中', scheduled: '已安排', uncertain: '未确认是否已安排', failed: '安排失败', cancelled: '已取消' };
const scenarioLabel = { background: '切到其他应用', locked: '锁屏', closed: IS_PACKAGED_APP ? '关闭 App' : '关闭浏览器', foreground: '留在前台' };
const observations = [['banner', '已弹出'], ['center-only', '仅在通知中心'], ['none', '未看到']] as const;
// 一条消息从云端到你眼前要走的路，按先后排。
const stages = [
  ['fire-start', '云端开始生成'], ['llm-output', 'AI 已生成'], ['push-accepted', '推送已发出'],
  ['sw-received', '手机已收到'], ['notification-resolved', '已请求系统显示通知'], ['page-received', '返回此页后收到消息'],
] as const;
type Report = Awaited<ReturnType<typeof collectReproductionReport>>;
// 已安排的任务过了这个窗口早就跑完了，再点取消云端只会回「不存在」，本机却被标成已取消。
const CANCEL_WINDOW_MS = 10 * 60_000;
const cancellable = (run: DiagnosticRun) => run.status === 'preparing' || run.status === 'uncertain'
  || (run.status === 'scheduled' && Date.now() < run.dueAt + CANCEL_WINDOW_MS);

export default function AmsgReproductionPanel({ apiConfig, apiPresets }: { apiConfig: APIConfig; apiPresets: ApiPreset[] }) {
  // 默认跟随全局；临时选择也保留预设绑定，开始测试时解析最新配置。
  const [apiOverride, setApiOverride] = useState<DialogueApiConfig | null>(null);
  const [editingApi, setEditingApi] = useState(false);
  const api = resolveEffectiveSlot(apiOverride ?? pickDialogueApi(apiConfig), apiPresets) ?? pickDialogueApi(apiConfig);
  const [scenario, setScenario] = useState<NonNullable<DiagnosticRun['scenario']>>('background');
  const [delay, setDelay] = useState(60);
  const [runs, setRuns] = useState<DiagnosticRun[]>([]);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [report, setReport] = useState<Report | null>(null);
  const current = runs.find(run => run.runId === selected) ?? runs[0];
  const shownReport = report?.run.runId === current?.runId ? report : null;

  const refreshLocal = async () => {
    const next = await listDiagnosticRuns();
    setRuns(next);
    return next;
  };
  useEffect(() => {
    void refreshLocal().catch(() => setNotice(`无法读取本机的测试记录，请检查${IS_PACKAGED_APP ? '设备剩余空间' : '浏览器存储是否可用'}。`));
    const visible = () => { if (document.visibilityState === 'visible') void refreshLocal().catch(() => {}); };
    document.addEventListener('visibilitychange', visible);
    return () => document.removeEventListener('visibilitychange', visible);
  }, []);

  const perform = async (operation: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setNotice('');
    try { await operation(); }
    catch (error) { setNotice(error instanceof Error ? error.message : '操作失败，请稍后重试。'); }
    finally { setBusy(false); await refreshLocal().catch(() => {}); }
  };
  const collect = async () => {
    if (!current) return null;
    const next = await collectReproductionReport(current.runId);
    setReport(next);
    return next;
  };

  return <section aria-label="测试推送" className="space-y-5 text-sm text-slate-700 leading-relaxed">
    <p className="text-xs text-slate-500 text-center">由 AI 实际发送一条测试消息，用于定位问题出现在哪一步。测试消息不会进入聊天和记忆。</p>

    <fieldset disabled={busy} className="min-w-0 space-y-3 disabled:opacity-60">
      <div className="rounded-3xl bg-slate-50 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-700">{apiOverride ? '本次测试使用单独选择的 API' : '使用设置中的 API'}</p>
            <p className="mt-0.5 text-xs text-slate-500 break-all">{describeDialogueApi(api)}</p>
          </div>
          <button type="button" aria-expanded={editingApi} onClick={() => setEditingApi(value => !value)} className="shrink-0 text-xs font-bold text-primary-text py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-lg">
            {editingApi ? '收起配置' : '更换 API'}
          </button>
        </div>
        {apiOverride && <button type="button" onClick={() => { setApiOverride(null); }} className="relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] mt-2 text-xs text-primary-text font-medium">恢复使用当前配置</button>}
        {editingApi && <div className="mt-3 space-y-3 border-t border-slate-200/60 pt-3">
          <ApiSlotEditor
            slotName="测试推送"
            value={apiOverride}
            onCommit={next => setApiOverride(next ?? null)}
            followButtonLabel="恢复使用当前配置"
            followSummary={`跟随全局 API：${describeDialogueApi(resolveEffectiveSlot(pickDialogueApi(apiConfig), apiPresets))}`}
            helperText="默认跟随全局 API。在此切换仅用于本次测试；编辑预设会同时更新所有使用它的位置。"
            meta={{ appId: 'settings', appName: '测试推送' }}
          />
        </div>}
      </div>

      <details className="group rounded-3xl bg-slate-50 px-4">
        <summary className="cursor-pointer flex items-center justify-between gap-3 text-xs list-none py-3">
          <span className="text-slate-600">{delay / 60} 分钟后发送，期间{scenarioLabel[scenario]}</span>
          <span className="text-primary-text font-bold">调整</span>
        </summary>
        <div className="grid gap-3 pb-4">
          <label className="block space-y-1.5"><span className="text-xs text-slate-500">等待期间的操作</span>
            <select className={field} value={scenario} onChange={event => setScenario(event.target.value as NonNullable<DiagnosticRun['scenario']>)}>
              {Object.entries(scenarioLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="block space-y-1.5"><span className="text-xs text-slate-500">发送时间</span>
            <select className={field} value={delay} onChange={event => setDelay(Number(event.target.value))}>
              <option value={60}>1 分钟后</option><option value={120}>2 分钟后</option><option value={300}>5 分钟后</option>
            </select>
          </label>
        </div>
      </details>

      <button type="button" className="w-full py-3 bg-primary-fill text-on-primary font-bold rounded-2xl active:scale-95 transition-transform disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2" onClick={() => void perform(async () => {
        const run = await startReproduction(api, scenario, delay);
        setSelected(run.runId); setReport(null);
        setNotice(`已安排，将于 ${new Date(run.dueAt).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })} 发送。请${scenarioLabel[scenario]}，等待两三分钟并留意通知，随后返回此页反馈结果。`);
      })}>{busy ? '处理中…' : '开始测试'}</button>
      <p className="text-xs text-slate-500 text-center">会消耗少量所选 API 的额度，最多输出 512 tokens。</p>
    </fieldset>

    {notice && <p role="status" className="rounded-2xl bg-primary/5 px-4 py-3 text-xs text-slate-600 whitespace-pre-wrap">{notice}</p>}

    {current && <div className="space-y-4 border-t border-slate-100 pt-5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-bold text-slate-700">本次测试</span>
        <select aria-label="测试记录" className="min-w-0 max-w-[65%] bg-transparent text-right text-xs text-slate-500 focus:outline-none" value={current.runId} onChange={event => { setSelected(event.target.value); setReport(null); }}>
          {runs.map(run => <option key={run.runId} value={run.runId}>{new Date(run.createdAt).toLocaleString('zh-CN', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} {statusLabel[run.status]}</option>)}
        </select>
      </div>
      {current.status === 'uncertain' && <p className="text-xs text-amber-700">云端可能已收到本次测试。请先查看进度或取消，请勿重新开始，以免重复消耗额度。</p>}

      <div className="rounded-3xl bg-slate-50 p-4">
        {shownReport ? <>
          <p className="text-xs text-slate-700 mb-3">{shownReport.summary}</p>
          <ol>
            {stages.map(([event, label], index) => {
              const reached = shownReport.events.some(entry => entry.event === event || (event === 'sw-received' && entry.event === 'native-received'));
              return <li key={event} className="relative flex items-center gap-3 pb-3 last:pb-0 text-xs">
                {index < stages.length - 1 && <span className="absolute left-[4.5px] top-3 bottom-0 w-px bg-slate-200" />}
                <span className={`relative w-2.5 h-2.5 rounded-full shrink-0 ${reached ? 'bg-emerald-500' : 'bg-white ring-1 ring-slate-300'}`} />
                <span className={reached ? 'text-slate-700' : 'text-slate-500'}>{label}</span>
              </li>;
            })}
          </ol>
          {Object.values(shownReport.collection).some(value => value === 'rejected') && <p className="mt-3 text-xs text-amber-700">部分记录未取得，已有的部分仍可导出。</p>}
        </> : <p className="text-xs text-slate-500 text-center">到点后点击「查看进度」，查看消息到达了哪一步。</p>}
      </div>

      <div className="space-y-2">
        <p className="text-xs text-slate-500">是否看到通知？</p>
        <div className="grid grid-cols-3 gap-2">
          {observations.map(([value, label]) => {
            const chosen = current.observation === value;
            return <button key={value} type="button" disabled={busy} aria-pressed={chosen} onClick={() => void perform(() => updateDiagnosticRun(current.runId, { observation: chosen ? 'unanswered' : value }))} className={`${button} ${chosen ? 'bg-primary-fill text-on-primary' : 'bg-slate-100 text-slate-600'}`}>{label}</button>;
          })}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button disabled={busy} type="button" className={`${button} flex-1 bg-primary/10 text-primary-text`} onClick={() => void perform(async () => {
          const result = await collect(); if (!result) return;
          const outcome = await shareOrDownloadBlob({ blob: new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }), fileName: `sullyos_amsg2_reproduction_${current.runId}.json` });
          setNotice(outcome === 'cancelled' ? '已取消导出。' : '诊断报告已导出，请发送给开发者。');
        })}>导出诊断报告</button>
        <button disabled={busy} type="button" className={`${button} bg-slate-100 text-slate-600`} onClick={() => void perform(async () => { await collect(); })}>查看进度</button>
        {cancellable(current) && <button disabled={busy} type="button" className={`${button} bg-slate-100 text-slate-600`} onClick={() => void perform(async () => {
          await ActiveMsgClient.cancelTask(current.taskUuid || current.runId);
          await updateDiagnosticRun(current.runId, { status: 'cancelled' });
          setNotice('已取消。如果推送已经发出，测试消息仍可能到达。');
        })}>取消</button>}
      </div>

      {!!current.messages?.length && <details className="text-xs text-slate-500"><summary className="cursor-pointer py-1">收到的测试消息（{current.messages.length} 段）</summary>{current.messages.map(message => <p className="mt-2 whitespace-pre-wrap text-slate-700" key={message.messageId}>{message.text}</p>)}</details>}
      <details className="text-xs text-slate-500"><summary className="cursor-pointer py-1">报告内容</summary>
        <p className="mt-2">报告包含设备环境、测试使用的模型、测试消息和每一步的记录，不含 API Key、完整订阅地址或平时的聊天内容。云端记录保留 7 天，本机保留最近 10 次。「已请求系统显示通知」不代表系统已实际显示，请以你看到的为准。</p>
        <p className="mt-2 break-all">{current.api.host} · {current.api.model}<br />测试编号：{current.runId}</p>
      </details>
    </div>}
  </section>;
}
