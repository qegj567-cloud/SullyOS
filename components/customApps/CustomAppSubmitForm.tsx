// 应用内送审里要上传文件的两个表单：送审新版本、更换宣传图。设计见 docs/custom-apps.md「在应用里送审」。
// 包先用和导入同一套规则在本机验一遍，不合规的当场写明，不上传。填的内容只在这一页里，离开就没有了，所以离开前先问。
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CaretRight, Plus, X } from '@phosphor-icons/react';
import { DB } from '../../utils/db';
import { formatBytes } from '../../utils/format';
import { trackCustomAppSubmission } from '../../utils/customAppAnalytics';
import { useInstalledCustomApps, type CustomAppSummary } from '../../utils/customApps/installed';
import { readCustomAppPackage } from '../../utils/customApps/package';
import { buildCustomAppPackageExport } from '../../utils/customApps/packageExport';
import { customAppInstallLink } from '../../utils/customApps/review';
import {
  CustomAppSubmitError, countCharacters, isCredentialError, prepareCustomAppScreenshot, runCustomAppUploadJob,
  type CustomAppSubmitOverview, type CustomAppUploadJob, type CustomAppUploadProgress, type MyCustomApp,
} from '../../utils/customApps/submit';
import type { CustomAppPackage } from '../../utils/customApps/types';
import type { ConfirmRequestOptions } from '../../hooks/useConfirmDialog';
import { useImagePicker } from '../../hooks/useImagePicker';
import { useImageViewer } from '../os/ImageViewer';
import { MODAL_PRIMARY_BUTTON_CLASS, MODAL_SECONDARY_BUTTON_CLASS } from '../os/Modal';
import { CALLOUT_DANGER_CLASS, CALLOUT_INFO_CLASS, CARD_CLASS, CARD_TITLE_CLASS, FIELD_CLASS, FIELD_HELP_CLASS, INLINE_BUTTON_CLASS, ROW_CLASS, ROW_SUB_CLASS, ROW_TITLE_CLASS } from '../os/fieldStyles';
import CustomAppIcon from './CustomAppIcon';

/** 送审页交给各子页的东西。 */
export interface SubmitPageContext {
  credential: string;
  overview: CustomAppSubmitOverview | null;
  requestConfirm(options: ConfirmRequestOptions): Promise<boolean>;
  addToast(message: string, type: 'success' | 'error' | 'info'): void;
  /** 凭证失效：换成身份确认页，这一页的内容留着，确认完接着用。 */
  onCredentialLost(error: unknown): void;
  /** 登记「离开前要不要问」；返回 false 就留在这一页。 */
  setLeaveGuard(guard: (() => Promise<boolean>) | null): void;
  /** 提交成功：还在这一页的回到首页，已经离开的只刷新。 */
  onSubmitted(stillHere: boolean): void;
  /** 离开之后才失败的，用提示条说；说不清送没送达的不能说成没送成。 */
  onLateFailure(error: unknown, uncertain: boolean): void;
  /** 回首页看结果。 */
  onHome(): void;
}

/** 底部操作栏和滚动区的下边距：让开系统的底部安全区。 */
export const SUBMIT_BOTTOM_STYLE: React.CSSProperties = { paddingBottom: 'calc(var(--safe-bottom, 0px) + 1rem)' };

/** 重试时才会遇到的两种结果，后端的说法是写给 Discord 的，这里换成界面上能照着做的。其余照后端给的说。 */
const RETRY_RESULT_TEXT: Record<string, string> = {
  already_reviewed: '此版本已通过审核，无需重新送审',
  upload_changed: '提交的内容与上次不一致，请重新上传',
};
const errorCode = (error: unknown): string => (error instanceof CustomAppSubmitError ? error.code : '');
export const submitErrorText = (error: unknown): string => RETRY_RESULT_TEXT[errorCode(error)] ?? (error instanceof Error && error.message ? error.message : '操作失败，请重试');

type Run = { phase: 'idle' } | CustomAppUploadProgress | { phase: 'failed'; error: unknown; uncertain: boolean };

/** 一次上传加提交。失败后不改内容直接重试，用的是同一张凭单；改了内容就 reset，下次重新要凭单。 */
function useUploadRun(ctx: SubmitPageContext) {
  const [run, setRun] = useState<Run>({ phase: 'idle' });
  const controller = useRef<AbortController | null>(null);
  const job = useRef<CustomAppUploadJob | null>(null);
  const phase = useRef<Run['phase']>('idle');
  const alive = useRef(true);
  const latest = useRef(ctx);
  latest.current = ctx;
  const update = (next: Run) => { phase.current = next.phase; if (alive.current) setRun(next); };

  // 离开这一页：还在传的停下，算取消。已经发出提交的收不回来，等它自己走完、照常记结果
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; if (phase.current === 'uploading') controller.current?.abort(); };
  }, []);

  const start = async (make: () => CustomAppUploadJob) => {
    if (controller.current) return;
    const own = new AbortController();
    controller.current = own;
    const current = job.current ??= make();
    trackCustomAppSubmission(current.kind, 'started');
    try {
      await runCustomAppUploadJob(latest.current.credential, current, own.signal, update);
      trackCustomAppSubmission(current.kind, 'done');
      update({ phase: 'idle' });
      latest.current.onSubmitted(alive.current);
    } catch (error) {
      if (own.signal.aborted) {
        trackCustomAppSubmission(current.kind, 'cancelled');
        update({ phase: 'idle' });
        return;
      }
      trackCustomAppSubmission(current.kind, 'failed', error instanceof CustomAppSubmitError ? error.code : undefined);
      if (!(error instanceof CustomAppSubmitError)) console.warn('[customApps submit] 提交失败', error);
      update({ phase: 'failed', error, uncertain: !!current.uncertain });
      if (!alive.current) latest.current.onLateFailure(error, !!current.uncertain);
      else if (isCredentialError(error)) latest.current.onCredentialLost(error);
    } finally {
      controller.current = null;
    }
  };
  return {
    run,
    phase,
    start,
    cancel: () => controller.current?.abort(),
    isUncertain: () => !!job.current?.uncertain,
    // 正在跑的、说不清收没收下的不能换凭单
    reset: () => { if (controller.current || job.current?.uncertain) return; job.current = null; if (phase.current === 'failed') update({ phase: 'idle' }); },
  };
}
type UploadRun = ReturnType<typeof useUploadRun>;

/** 离开前问一句：正在传的会取消，提交已经发出的会照常走完，填了没交的会丢。 */
function useLeaveGuard(ctx: SubmitPageContext, upload: UploadRun, dirty: boolean) {
  const { phase } = upload;
  useEffect(() => {
    const ask = async () => {
      if (phase.current === 'uploading') {
        if (!await ctx.requestConfirm({ title: '取消上传？', message: '文件尚未上传完成，离开后此次送审将取消。', confirmText: '取消上传', cancelText: '继续上传', variant: 'warning' })) return false;
        // 问的时候上传没有停：可能已经开始提交、取消不了，也可能已经有了结果，留下来看
        const now = phase.current as Run['phase'];
        if (now === 'committing') ctx.addToast('文件已上传完成，正在提交', 'info');
        return now === 'uploading';
      }
      if (phase.current === 'committing') {
        const yes = await ctx.requestConfirm({ title: '离开此页面？', message: '提交将继续进行，结果可在送审记录中查看。填写的内容不会保留。', confirmText: '离开', cancelText: '留在此页', variant: 'warning' });
        // 问的时候已经有结果的不再离开：失败的留下来看原因，成功的已经回到首页
        return yes && (phase.current as Run['phase']) === 'committing';
      }
      if (upload.isUncertain()) return ctx.requestConfirm({ title: '离开此页面？', message: '此次提交可能已送达，请在送审记录中确认。填写的内容不会保留。', confirmText: '离开', variant: 'warning' });
      return ctx.requestConfirm({ title: '放弃填写的内容？', message: '内容尚未提交，离开后不会保留。', confirmText: '放弃', variant: 'warning' });
    };
    ctx.setLeaveGuard(dirty ? ask : null);
    return () => ctx.setLeaveGuard(null);
  }, [dirty]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** 底部：提交按钮、上传进度、失败原因与重试，同一时间只有一种。 */
const RunFooter: React.FC<{ upload: UploadRun; label: string; disabled: boolean; reading: boolean; hint?: string; onSubmit: () => void; onRetry: () => void; onHome: () => void }> = ({ upload, label, disabled, reading, hint, onSubmit, onRetry, onHome }) => {
  const { run } = upload;
  const error = run.phase === 'failed' ? run.error : null;
  const fingerprint = error instanceof CustomAppSubmitError ? error.fingerprint : undefined;
  const [copied, setCopied] = useState('');
  const copy = (value: string) => void (navigator.clipboard?.writeText(value) ?? Promise.reject()).then(() => setCopied('已复制安装链接'), () => setCopied('复制失败'));
  return (
    <div className="sully-side-bleed short-kb:hidden shrink-0 border-t border-slate-100 bg-white p-4" style={SUBMIT_BOTTOM_STYLE}>
      {run.phase === 'uploading' ? (
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p role="status" className="text-sm font-semibold text-slate-700">正在上传 {run.percent}%</p>
            <div role="progressbar" aria-label="上传进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={run.percent} className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${run.percent}%` }} />
            </div>
          </div>
          <button type="button" onClick={upload.cancel} className={INLINE_BUTTON_CLASS}>取消</button>
        </div>
      ) : run.phase === 'committing' ? (
        <p role="status" className="py-3.5 text-center text-sm font-semibold text-slate-700">正在提交，可能需要几分钟</p>
      ) : run.phase === 'failed' ? (
        <>
          <p role="alert" className={errorCode(error) === 'already_reviewed' ? CALLOUT_INFO_CLASS : CALLOUT_DANGER_CLASS}>
            {submitErrorText(run.error)}
            {run.uncertain && '\n此次提交可能已送达。请重试以确认结果，重试不会重复送审。'}
          </p>
          <div className="mt-3 flex gap-3">
            {run.uncertain && <button type="button" onClick={onHome} className={MODAL_SECONDARY_BUTTON_CLASS}>查看送审记录</button>}
            {fingerprint
              ? <button type="button" onClick={() => copy(customAppInstallLink(fingerprint))} className={MODAL_PRIMARY_BUTTON_CLASS}>复制安装链接</button>
              : <button type="button" onClick={onRetry} disabled={reading} className={MODAL_PRIMARY_BUTTON_CLASS}>{errorCode(error) === 'upload_changed' ? '重新上传' : '重试'}</button>}
          </div>
          {copied && <p role="status" className="mt-2 text-center text-xs text-slate-500">{copied}</p>}
        </>
      ) : (
        <>
          {hint && <p className="mb-2 text-center text-xs font-bold text-red-600">{hint}</p>}
          <button type="button" onClick={onSubmit} disabled={disabled} className={MODAL_PRIMARY_BUTTON_CLASS}>{label}</button>
        </>
      )}
    </div>
  );
};

interface Shot { blob: Blob; url: string }

/** 选宣传图：最多几张，点开看大图，箭头往前挪一位。 */
function useScreenshots(limits: { screenshots: number; screenshotBytes: number }, onEdit: () => void) {
  const [shots, setShots] = useState<Shot[]>([]);
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), []);
  const [error, setError] = useState('');
  const picker = useImagePicker('App 宣传图', async (file) => {
    setError('');
    const blob = await prepareCustomAppScreenshot(file, limits.screenshotBytes);
    const url = URL.createObjectURL(blob);
    urls.current.push(url);
    onEdit();
    setShots((list) => (list.length < limits.screenshots ? [...list, { blob, url }] : list));
  }, { onError: setError });
  const { show, viewer } = useImageViewer();
  const edit = (change: (list: Shot[]) => Shot[]) => { onEdit(); setShots(change); };
  const field = (locked: boolean) => (
    <>
      {locked && shots.length === 0 && <p className="text-sm text-slate-500">未添加</p>}
      <div className="flex flex-wrap gap-3">
        {shots.map((shot, index) => (
          <div key={shot.url} className="relative">
            <button type="button" onClick={() => show(shots.map((item, i) => ({ sources: [item.url], name: `宣传图 ${i + 1}` })), index)} aria-label={`查看第 ${index + 1} 张宣传图`} className="block h-36 w-24 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
              <img src={shot.url} alt="" className="h-full w-full object-contain" />
            </button>
            {!locked && (
              <>
                <button type="button" onClick={() => edit((list) => list.filter((item) => item !== shot))} aria-label={`移除第 ${index + 1} 张宣传图`} className="absolute -right-2 -top-2 grid h-10 w-10 place-items-center"><span className="grid h-6 w-6 place-items-center rounded-full bg-slate-700 text-white"><X size={12} weight="bold" /></span></button>
                {index > 0 && <button type="button" onClick={() => edit((list) => { const next = [...list]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next; })} aria-label={`将第 ${index + 1} 张宣传图前移`} className="absolute -bottom-1 -left-1 grid h-10 w-10 place-items-center"><span className="grid h-6 w-6 place-items-center rounded-full bg-white text-slate-600 shadow ring-1 ring-slate-200"><ArrowLeft size={12} weight="bold" /></span></button>}
              </>
            )}
          </div>
        ))}
        {!locked && shots.length < limits.screenshots && (
          <button type="button" onClick={picker.open} disabled={picker.reading} aria-label="添加宣传图" className="grid h-36 w-24 place-items-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-slate-500 disabled:opacity-50"><Plus size={22} /></button>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-xs font-bold text-red-600">{error}</p>}
      {picker.input}
      {viewer}
    </>
  );
  return { shots, field, reading: picker.reading };
}

interface PickedPackage {
  blob: Blob;
  pkg: CustomAppPackage;
  iconCustomized: boolean;
  /** 进来时自动带上的，不是用户在这一页选的。 */
  auto?: boolean;
}

/** 把已装的 App 或「App 制作」的作品打成包。打完再按导入的规则读一遍，读出来的就是审核人会看到的。 */
async function packInstalled(app: Parameters<typeof buildCustomAppPackageExport>[0], iconCustomized: boolean): Promise<PickedPackage> {
  const { blob } = await buildCustomAppPackageExport(app);
  return { blob, pkg: await readCustomAppPackage(blob), iconCustomized };
}

export const CustomAppPackageForm: React.FC<{
  ctx: SubmitPageContext;
  /** 从「App 制作」带来的包。 */
  initialPackage?: CustomAppPackage;
  /** 从自己的 App、退回的送审进来：本机装着同标识的未审 App 就先选上它。 */
  appId?: string;
  initialNotes?: string;
}> = ({ ctx, initialPackage, appId, initialNotes = '' }) => {
  const { overview } = ctx;
  const { apps } = useInstalledCustomApps();
  const candidates = apps.filter((app) => app.source === 'file');
  const [picked, setPicked] = useState<PickedPackage | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [notes, setNotes] = useState(initialNotes);
  const upload = useUploadRun(ctx);
  const limits = overview?.limits ?? { packageBytes: Infinity, screenshots: 4, screenshotBytes: 5 * 1024 * 1024, notes: 500, description: 300 };
  const { shots, field: shotField, reading: readingShot } = useScreenshots(limits, upload.reset);
  const fileRef = useRef<HTMLInputElement>(null);
  const autoPicked = useRef(false);

  const pick = async (load: () => Promise<PickedPackage>) => {
    setReading(true);
    setError('');
    try {
      const next = await load();
      if (next.blob.size > limits.packageBytes) throw new Error(`App 包最多 ${Math.floor(limits.packageBytes / 1024 / 1024)} MB`);
      upload.reset();
      setPicked(next);
    } catch (caught) {
      console.warn('[customApps submit] 读取要送审的包失败', caught);
      setError(caught instanceof Error && /[\u4e00-\u9fff]/.test(caught.message) ? caught.message : 'App 包读取失败');
    } finally {
      setReading(false);
    }
  };
  const pickInstalled = (app: CustomAppSummary, auto = false) => pick(async () => {
    const row = await DB.getCustomApp(app.id);
    if (!row) throw new Error('此 App 已被卸载');
    return { ...await packInstalled(row, app.iconCustomized), auto };
  });
  const pickFile = (file?: File) => {
    if (fileRef.current) fileRef.current.value = '';
    // 先读进内存：上传可能隔一会儿才开始或重试，原文件那时不一定还在
    if (file) void pick(async () => {
      const pkg = await readCustomAppPackage(file);
      return { blob: new Blob([await file.arrayBuffer()], { type: 'application/zip' }), pkg, iconCustomized: false };
    });
  };
  useEffect(() => {
    if (initialPackage) { autoPicked.current = true; void pick(async () => ({ ...await packInstalled(initialPackage, false), auto: true })); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const matching = appId ? candidates.find((app) => app.id === appId) : undefined;
  useEffect(() => {
    if (!matching || autoPicked.current) return;
    autoPicked.current = true;
    void pickInstalled(matching, true);
  }, [matching]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = upload.run;
  const running = run.phase === 'uploading' || run.phase === 'committing';
  const locked = running || (run.phase === 'failed' && run.uncertain);
  // 自动带上的包和更新内容再进来还有，不算填写过；已经过审的没有要保留的
  const settled = run.phase === 'failed' && errorCode(run.error) === 'already_reviewed';
  useLeaveGuard(ctx, upload, !settled && (locked || (!!picked && !picked.auto) || (!!notes.trim() && notes !== initialNotes) || shots.length > 0));

  const quotaFull = !!overview && overview.today.used >= overview.today.limit;
  const notesLength = countCharacters(notes);
  const notesTooLong = notesLength > limits.notes;
  const manifest = picked?.pkg.manifest;
  const existing = overview?.apps.find((app) => app.appId === manifest?.id);
  const pendingVersion = overview?.submissions.find((item) => item.kind === 'package' && item.status === 'pending' && item.appId === manifest?.id);

  const start = () => void upload.start(() => ({ kind: 'package', appId: manifest!.id, notes, package: picked!.blob, screenshots: shots.map((shot) => shot.blob) }));
  const submit = async () => {
    if (!picked) return;
    const confirmed = await ctx.requestConfirm({
      title: '提交审核？',
      message: <span className="block space-y-2 text-left">
        <span className="block">App 包（含源码）和宣传图将交由审核人查看。</span>
        <span className="block">审核通过后，任何人均可凭链接下载此 App，宣传图和更新内容将公开显示。</span>
        {existing?.autoPublish && <span className="block">此版本审核通过后，将自动发布到官方 Discord 社区的论坛。</span>}
        {pendingVersion && <span className="block">正在审核的 {pendingVersion.version} 版将自动作废。</span>}
      </span>,
      confirmText: '提交',
      variant: 'info',
    });
    if (confirmed) start();
  };

  return (
    <>
      <input ref={fileRef} type="file" accept=".zip,application/zip" className="hidden" tabIndex={-1} aria-hidden="true" onChange={(event) => pickFile(event.target.files?.[0])} />
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
        {picked && manifest ? (
          <section className={`${CARD_CLASS} py-4`}>
            <div className="flex items-center gap-3">
              <CustomAppIcon name={manifest.name} icon={picked.pkg.icon} className="w-14 h-14 rounded-2xl text-2xl" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-base font-semibold text-slate-800">{manifest.name}</p>
                <p className="mt-0.5 truncate text-xs text-slate-500">{manifest.author} · v{manifest.version} · {formatBytes(picked.blob.size) || '0 B'}</p>
                <p className="mt-0.5 truncate text-xs text-slate-500">{manifest.id}</p>
              </div>
              {!locked && <button type="button" onClick={() => { upload.reset(); setPicked(null); }} className={INLINE_BUTTON_CLASS}>更换</button>}
            </div>
            {manifest.description.trim() && <p className="mt-3 whitespace-pre-wrap break-words text-sm text-slate-600">{manifest.description}</p>}
            {picked.iconCustomized && <p className={`${FIELD_HELP_CLASS} !mx-0`}>送审使用 App 包内的原图标，不含自行更换的图标。</p>}
          </section>
        ) : (
          <section className={`${CARD_CLASS} py-4`}>
            <h2 className={CARD_TITLE_CLASS}>选择 App</h2>
            {candidates.length > 0 && (
              <div className="mt-2">
                {candidates.map((app) => (
                  <button key={app.id} type="button" onClick={() => void pickInstalled(app)} disabled={reading} className={`${ROW_CLASS} disabled:opacity-50`}>
                    <CustomAppIcon name={app.name} icon={app.icon} className="w-9 h-9 rounded-xl text-sm" />
                    <span className="min-w-0 flex-1"><span className={`${ROW_TITLE_CLASS} truncate`}>{app.name}</span><span className={`${ROW_SUB_CLASS} truncate`}>v{app.version}</span></span>
                    <CaretRight size={16} className="shrink-0 text-slate-400" />
                  </button>
                ))}
              </div>
            )}
            <button type="button" onClick={() => fileRef.current?.click()} disabled={reading} className={`${MODAL_SECONDARY_BUTTON_CLASS} mt-3`}>{reading ? '正在读取…' : '选择 .zip 文件'}</button>
          </section>
        )}
        {error && <p role="alert" className={CALLOUT_DANGER_CLASS}>{error}</p>}
        <section className={`${CARD_CLASS} py-4`}>
          <h2 className={`${CARD_TITLE_CLASS} mb-3`}>更新内容（选填）</h2>
          <textarea value={notes} onChange={(event) => { upload.reset(); setNotes(event.target.value); }} disabled={locked} rows={4} aria-label="更新内容" aria-invalid={notesTooLong || undefined} className={`${FIELD_CLASS} resize-none`} />
          <p className={`mt-1.5 text-right text-xs ${notesTooLong ? 'font-bold text-red-600' : 'text-slate-500'}`}>{notesLength} / {limits.notes}</p>
        </section>
        <section className={`${CARD_CLASS} py-4`}>
          <h2 className={`${CARD_TITLE_CLASS} mb-3`}>宣传图（选填，最多 {limits.screenshots} 张）</h2>
          {shotField(locked)}
          {!!existing?.screenshots.length && <p className={`${FIELD_HELP_CLASS} !mx-0`}>不添加时沿用现有的 {existing.screenshots.length} 张；添加后，审核通过时整组替换。</p>}
        </section>
      </div>
      <RunFooter upload={upload} label="提交审核" disabled={!picked || notesTooLong || reading || readingShot || quotaFull} reading={reading || readingShot} hint={quotaFull ? `今日送审次数已用完（每日 ${overview!.today.limit} 次）` : undefined}
        onSubmit={() => void submit()} onRetry={start} onHome={ctx.onHome} />
    </>
  );
};

export const CustomAppScreenshotsForm: React.FC<{ ctx: SubmitPageContext; app: MyCustomApp }> = ({ ctx, app }) => {
  const upload = useUploadRun(ctx);
  const limits = ctx.overview?.limits ?? { screenshots: 4, screenshotBytes: 5 * 1024 * 1024 };
  const { shots, field, reading } = useScreenshots(limits, upload.reset);
  const { run } = upload;
  const locked = run.phase === 'uploading' || run.phase === 'committing' || (run.phase === 'failed' && run.uncertain);
  useLeaveGuard(ctx, upload, shots.length > 0);
  const start = () => void upload.start(() => ({ kind: 'screenshots', appId: app.appId, notes: '', screenshots: shots.map((shot) => shot.blob) }));
  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
        <section className={`${CARD_CLASS} py-4`}>
          <h2 className={`${CARD_TITLE_CLASS} mb-3`}>新的宣传图（最多 {limits.screenshots} 张）</h2>
          {field(locked)}
        </section>
        <p className={CALLOUT_INFO_CLASS}>审核通过后整组替换现有宣传图，并公开显示。不占用每日送审次数。</p>
      </div>
      <RunFooter upload={upload} label="提交审核" disabled={shots.length === 0 || reading} reading={reading} onSubmit={start} onRetry={start} onHome={ctx.onHome} />
    </>
  );
};
