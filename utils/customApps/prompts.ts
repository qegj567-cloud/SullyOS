// 自定义 App 等用户答复的确认：挑角色、选图片、授权、调模型（对话、识图、语音合成）、写入、联网、碰到保险上限，以及写入确认上的「让 AI 判断」。
// 拒绝一次写入后顶部出一颗「已拒绝 · 举报」的小胶囊，点了打开举报面板（utils/customApps/report.ts）。
// 设计见 docs/custom-apps.md「开放接口」「调模型」「写入」。
//
// 这里只是一份模块级的待答列表。界面（调模型的胶囊画在 PhoneShell，其余几种盖在运行页上）订阅它来画，
// 用户点了以后调 answerCustomAppPrompt。全部画在宿主这一层，App 够不着，也点不了。
import { useSyncExternalStore } from 'react';
import type { CustomAppCharacterPermission, CustomAppGrantRequest, CustomAppHostEvent, CustomAppHostUi, CustomAppPickManyOptions, CustomAppWriteConfirm, RESTORE_HELD_GRANTS } from './hostApi';
import { PROMPT_TIMEOUT_MS } from './limits';
import type { CustomAppNetworkPreview } from './network';
import { HostApiError, ModelOutputTruncatedError } from './protocol';
import type { ErrorAdvice } from '../errorSelfCheck';
import { describeGenerationError } from '../generationRuns';
import { markSignalShownInPlace } from '../requestFailure';
import type { RejectedCustomAppWrite } from './report';
import type { CustomAppModelKind, CustomAppModelPurpose, CustomAppNetworkSecret, CustomAppPickedImage } from './types';

export type CustomAppPrompt =
  /** bundle：挑了就一起授权的按角色权限。required：启动前的必需项，不给就不启动。restorable：弹窗里另有「沿用上次的授权」。 */
  | { kind: 'pick'; bundle: CustomAppCharacterPermission[]; required: boolean; restorable?: boolean }
  /** 一次挑几个。offer：用户可以另外勾上、对这几位一起授权的项。 */
  | ({ kind: 'pick-many' } & CustomAppPickManyOptions)
  | { kind: 'grant'; request: CustomAppGrantRequest; required: boolean; restorable?: boolean }
  /** batch：一次问好几位角色，每位一次，这时没有 characterId。canSkip：识图、语音合成的胶囊上有没有「不再提醒」，只有过审的 App 有。对话不带这一项。 */
  | { kind: 'model'; purpose: CustomAppModelPurpose; characterId?: string; batch?: string[]; canSkip?: boolean }
  /** sully.images.pick() 的选图弹窗：用户在这里点「选择图片」才拉起系统的文件选择器。 */
  | { kind: 'image' }
  | ({ kind: 'write' } & CustomAppWriteConfirm)
  /** 联网缺密钥，请用户填。 */
  | { kind: 'network-secret'; secret: CustomAppNetworkSecret }
  /** 第一次连这个主机。 */
  | { kind: 'network-host'; host: string }
  /** 带填值的联网请求，preview 里的密钥已经盖住。 */
  | { kind: 'network-request'; label: string; preview: CustomAppNetworkPreview }
  | { kind: 'over-limit'; limit: 'rate' | 'daily'; modelKind: CustomAppModelKind };

/** 每种确认的答复；DISMISSED 是没人答时的结果（超时、App 被关掉），一律等于拒绝。写入和联网单记一个值，只为统计上和用户拒绝分开。 */
interface PromptAnswers {
  pick: string | null | typeof RESTORE_HELD_GRANTS;
  image: CustomAppPickedImage | null;
  grant: boolean | typeof RESTORE_HELD_GRANTS;
  'pick-many': { ids: string[]; extra: CustomAppCharacterPermission[] } | null;
  model: 'once' | 'session' | 'always' | 'deny' | 'timeout';
  write: 'allow' | 'always' | 'deny' | 'dismissed';
  'network-secret': string | null;
  'network-host': 'allow' | 'deny' | 'dismissed';
  'network-request': 'once' | 'session' | 'deny' | 'dismissed';
  'over-limit': boolean;
}
const DISMISSED: PromptAnswers = { pick: null, 'pick-many': null, image: null, grant: false, model: 'deny', write: 'dismissed', 'network-secret': null, 'network-host': 'dismissed', 'network-request': 'dismissed', 'over-limit': false };

/** 发起确认的 App。名字和图标来自不可信的包，界面上只当文本显示、图标只进 <img src>。 */
export interface CustomAppPromptOwner {
  id: string;
  name: string;
  icon: string;
}

/**
 * 写入确认上「让 AI 判断」的进度。running 时确认框默认收成顶部的小胶囊，App 照常能用；
 * 点胶囊展开（expanded）后确认框回来、显示等待，判断照常跑。truncated：空回复且结束原因是达到输出上限。
 */
export type CustomAppWriteJudgeState =
  | { state: 'running'; expanded?: boolean }
  | { state: 'done'; text: string }
  | { state: 'failed'; truncated?: boolean; failure?: ErrorAdvice };

export interface PendingCustomAppPrompt {
  id: number;
  app: CustomAppPromptOwner;
  prompt: CustomAppPrompt;
  /** 写入确认才可能有。 */
  judge?: CustomAppWriteJudgeState;
}

/**
 * 运行页接上的判断请求，用用户自己的对话接口。
 * 不经 hostApi：不占这个 App 的调模型次数，也不亮「正在调模型」的指示，App 调不到也看不到结果。
 */
export interface CustomAppWriteJudge {
  /** 有没有可用的对话接口；没有时不显示「让 AI 判断」。 */
  available(): boolean;
  run(request: CustomAppWriteConfirm, signal: AbortSignal): Promise<string>;
}

/** 用户亲手拒绝的一次写入，带着去举报。run 区分同一个 App 的不同次运行。 */
export interface CustomAppRejectedWrite extends RejectedCustomAppWrite {
  app: CustomAppPromptOwner;
  run: number;
}

export interface CustomAppPromptsSnapshot {
  /** 按发起的先后排。 */
  prompts: PendingCustomAppPrompt[];
  /** 有 App 在调模型，或者刚调完没几秒。状态栏据此亮指示。 */
  modelActive: boolean;
  /** 最近一次调模型失败的原因，顶部显示到用户关掉、这个 App 再次调模型或关掉为止。 */
  modelFailure?: { app: CustomAppPromptOwner; run: number; modelKind: CustomAppModelKind; failure: ErrorAdvice };
  /** 刚拒绝的写入，顶部显示「已拒绝 · 举报」，几秒后自己消失。 */
  rejectedWrite?: CustomAppRejectedWrite;
  /** 用户点了胶囊上的「举报」，运行页据此打开举报面板。 */
  reportWrite?: CustomAppRejectedWrite;
}

/** 自动触发的次数用完时提示里的说法。 */
const AUTO_LIMIT_TEXT: Record<CustomAppModelKind, string> = { chat: '自动调用模型', vision: '自动识图', speech: '自动合成语音' };

/** 请求结束后指示再亮这么久，一闪而过的调用也看得见。 */
const MODEL_INDICATOR_LINGER_MS = 3_000;
/** 「已拒绝 · 举报」胶囊停留的时间。 */
export const REJECTED_WRITE_PILL_MS = 6_000;

let snapshot: CustomAppPromptsSnapshot = { prompts: [], modelActive: false };
const listeners = new Set<() => void>();
const settlers = new Map<number, (answer: unknown) => void>();
/** 写入确认的 id → 能用的判断请求。 */
const writeJudges = new Map<number, CustomAppWriteJudge>();
/** 正在跑的判断，同一时间最多一个。 */
const judgeRuns = new Map<number, AbortController>();
/** 发起写入确认的那次运行：答复时用来判断这一次要不要出举报胶囊；track 是这次运行的使用统计。 */
interface WriteRunState {
  run: number;
  offered: Set<string>;
  track?: (event: CustomAppHostEvent) => void;
}
/** 写入确认的 id → 发起它的那次运行。 */
const writeRuns = new Map<number, WriteRunState>();
let nextId = 1;
let nextRun = 1;
let busyCount = 0;
let lingerTimer: ReturnType<typeof setTimeout> | undefined;
let rejectedTimer: ReturnType<typeof setTimeout> | undefined;

function publish(change: Partial<CustomAppPromptsSnapshot>) {
  snapshot = { ...snapshot, ...change };
  for (const listener of listeners) listener();
}

export function subscribeCustomAppPrompts(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const getCustomAppPromptsSnapshot = (): CustomAppPromptsSnapshot => snapshot;
export const useCustomAppPrompts = (): CustomAppPromptsSnapshot =>
  useSyncExternalStore(subscribeCustomAppPrompts, getCustomAppPromptsSnapshot, getCustomAppPromptsSnapshot);

function settle(id: number, answer: unknown) {
  const resolve = settlers.get(id);
  if (!resolve) return;
  settlers.delete(id);
  // 结算了还在跑的判断就没人看了。用户答复时 answerCustomAppPrompt 已先中止并记过，走到这里的只会是 App 关掉了
  const running = judgeRuns.get(id);
  if (running) {
    running.abort();
    const prompt = snapshot.prompts.find((item) => item.id === id)?.prompt;
    if (prompt?.kind === 'write') writeRuns.get(id)?.track?.({ type: 'write-judge', target: prompt.purpose.target, result: 'closed' });
  }
  judgeRuns.delete(id);
  writeJudges.delete(id);
  writeRuns.delete(id);
  publish({ prompts: snapshot.prompts.filter((item) => item.id !== id) });
  resolve(answer);
}

/** 界面在用户点了之后调。已经答过、超时或 App 已关掉的 id 不起作用。 */
export function answerCustomAppPrompt<K extends CustomAppPrompt['kind']>(pending: PendingCustomAppPrompt & { prompt: { kind: K } }, answer: PromptAnswers[K]): void {
  const runState = writeRuns.get(pending.id);
  const prompt: CustomAppPrompt = pending.prompt;
  // 判断过的确认，记下判断之后用户最终怎么答：这是「让 AI 判断」有没有帮上忙的指标
  const judged = snapshot.prompts.find((item) => item.id === pending.id)?.judge;
  if (runState && judged && judged.state !== 'running') {
    runState.track?.({ type: 'write-judged-answer', judge: judged.state, allowed: answer !== 'deny' });
  }
  // 展开后没等判断完就答复了：请求已经发出、结果用不上
  const running = judgeRuns.get(pending.id);
  if (running && prompt.kind === 'write') {
    judgeRuns.delete(pending.id);
    running.abort();
    runState?.track?.({ type: 'write-judge', target: prompt.purpose.target, result: 'answered' });
  }
  settle(pending.id, answer);
  // 只有用户亲手拒绝的才出举报胶囊；App 关掉时的结算不经过这里。
  // 同一个入口每次运行最多出一次：自动触发的入口被拒后本来就不再问，用户点出来的反复拒绝也不反复打扰。
  if (prompt.kind !== 'write' || answer !== 'deny' || !runState || runState.offered.has(prompt.purpose.id)) return;
  runState.offered.add(prompt.purpose.id);
  clearTimeout(rejectedTimer);
  const count = prompt.items.length;
  const text = prompt.items.map((item, index) => (count > 1 ? `【第 ${index + 1} 笔，共 ${count} 笔】\n${item.text}` : item.text)).join('\n\n');
  publish({ rejectedWrite: { app: pending.app, purpose: prompt.purpose, text, run: runState.run } });
  runState.track?.({ type: 'report-pill' });
  rejectedTimer = setTimeout(() => publish({ rejectedWrite: undefined }), REJECTED_WRITE_PILL_MS);
}

/** 点了胶囊上的「举报」：胶囊收起，运行页打开举报面板。 */
export function openCustomAppWriteReport(rejected: CustomAppRejectedWrite): void {
  if (snapshot.rejectedWrite !== rejected) return;
  clearTimeout(rejectedTimer);
  publish({ rejectedWrite: undefined, reportWrite: rejected });
}

export function dismissCustomAppModelFailure(): void {
  if (snapshot.modelFailure) publish({ modelFailure: undefined });
}

/** 宿主错误里带着的原始错误换成说明。原始报错不显示：里面可能有账号信息。 */
function describeHostFailure(error: unknown): ErrorAdvice | null {
  return describeGenerationError((error as { cause?: unknown } | null)?.cause ?? error);
}

export function closeCustomAppWriteReport(): void {
  if (snapshot.reportWrite) publish({ reportWrite: undefined });
}

function setJudge(id: number, judge: CustomAppWriteJudgeState | undefined) {
  if (!snapshot.prompts.some((item) => item.id === id)) return;
  publish({ prompts: snapshot.prompts.map((item) => (item.id === id ? { ...item, judge } : item)) });
}

/** 这条写入确认上能不能点「让 AI 判断」。 */
export function canJudgeCustomAppWrite(pending: PendingCustomAppPrompt): boolean {
  return pending.prompt.kind === 'write' && pending.judge?.state !== 'running' && !!writeJudges.get(pending.id)?.available();
}

/** 用户点了「让 AI 判断」。确认框收成胶囊，判断完（成功或失败）再弹回来，由用户决定。 */
export function startCustomAppWriteJudge(pending: PendingCustomAppPrompt): void {
  const judge = writeJudges.get(pending.id);
  if (!judge || pending.prompt.kind !== 'write' || judgeRuns.size > 0 || !judge.available()) return;
  const { kind: _kind, ...request } = pending.prompt;
  const controller = new AbortController();
  markSignalShownInPlace(controller.signal);
  const runState = writeRuns.get(pending.id);
  judgeRuns.set(pending.id, controller);
  setJudge(pending.id, { state: 'running' });
  // 答复了、App 关掉了，这次的结果都不要了
  const finish = (result: CustomAppWriteJudgeState & { state: 'done' | 'failed' }) => {
    if (judgeRuns.get(pending.id) !== controller) return;
    judgeRuns.delete(pending.id);
    setJudge(pending.id, result);
    runState?.track?.({ type: 'write-judge', target: request.purpose.target, result: result.state });
  };
  Promise.resolve()
    .then(() => judge.run(request, controller.signal))
    .then(
      (text) => finish(text.trim() ? { state: 'done', text } : { state: 'failed' }),
      (error) => {
        const failure = describeHostFailure(error) ?? undefined;
        finish(error instanceof ModelOutputTruncatedError ? { state: 'failed', truncated: true } : { state: 'failed', ...(failure ? { failure } : {}) });
      },
    );
}

/**
 * 判断期间点了胶囊（expanded）或确认框上的「收起」（!expanded）。判断照常跑：展开只是让用户边看边等，
 * 不等结果直接答复时才中止。收起时判断完，确认框照常自己弹回来。
 */
export function setCustomAppWriteJudgeExpanded(pending: PendingCustomAppPrompt, expanded: boolean): void {
  if (judgeRuns.has(pending.id)) setJudge(pending.id, expanded ? { state: 'running', expanded } : { state: 'running' });
}

/** 返回键在盖住 App 的确认框上的答复：取消 / 拒绝。 */
const BACK_ANSWERS = { pick: null, 'pick-many': null, image: null, grant: false, write: 'deny', 'network-secret': null, 'network-host': 'deny', 'network-request': 'deny', 'over-limit': false } as const;

/** 确认框上按了返回键：判断中（这时确认框是展开着的）是收起、判断照常跑，其余等于取消 / 拒绝。 */
export function backCustomAppPrompt(pending: PendingCustomAppPrompt): void {
  if (pending.prompt.kind === 'model') return;
  if (judgeRuns.has(pending.id)) setCustomAppWriteJudgeExpanded(pending, false);
  else answerCustomAppPrompt(pending as never, BACK_ANSWERS[pending.prompt.kind] as never);
}

function setModelBusy(busy: boolean) {
  busyCount = Math.max(0, busyCount + (busy ? 1 : -1));
  clearTimeout(lingerTimer);
  if (busyCount > 0) {
    if (!snapshot.modelActive) publish({ modelActive: true });
  } else {
    lingerTimer = setTimeout(() => publish({ modelActive: false }), MODEL_INDICATOR_LINGER_MS);
  }
}

/**
 * 给一个正在运行的 App 造它的确认界面。运行页卸载时必须调 dispose：
 * App 没有后台，人走了胶囊还挂着的话，点同意也没有对象可调。
 * track 是这次运行的使用统计，「让 AI 判断」和举报胶囊的经过从这里报。
 */
export function createCustomAppPromptUi(
  app: CustomAppPromptOwner,
  notify: (text: string) => void,
  judge?: CustomAppWriteJudge,
  track?: (event: CustomAppHostEvent) => void,
): CustomAppHostUi & { dispose(): void } {
  const mine = new Set<number>();
  const runState: WriteRunState = { run: nextRun++, offered: new Set<string>(), track };
  let busy = false;
  let disposed = false;

  const ask = <K extends CustomAppPrompt['kind']>(prompt: CustomAppPrompt & { kind: K }): Promise<PromptAnswers[K]> => {
    if (disposed) return Promise.resolve(DISMISSED[prompt.kind]);
    const id = nextId++;
    return new Promise<PromptAnswers[K]>((resolve) => {
      // 只有调模型的胶囊不挡操作，可能一直没人理；其余几种是盖住 App 的弹窗，用户总得点一下。
      const timer = prompt.kind === 'model' ? setTimeout(() => settle(id, 'timeout'), PROMPT_TIMEOUT_MS) : undefined;
      mine.add(id);
      if (prompt.kind === 'write') {
        writeRuns.set(id, runState);
        if (judge) writeJudges.set(id, judge);
      }
      settlers.set(id, (answer) => {
        clearTimeout(timer);
        mine.delete(id);
        resolve(answer as PromptAnswers[K]);
      });
      publish({ prompts: [...snapshot.prompts, { id, app, prompt }] });
    });
  };

  const setBusy = (next: boolean) => {
    if (busy === next) return;
    busy = next;
    setModelBusy(next);
  };

  return {
    pickCharacter: (options) => ask({ kind: 'pick', ...options }),
    pickCharacters: (options) => ask({ kind: 'pick-many', ...options }),
    pickImage: () => ask({ kind: 'image' }),
    confirmGrant: (request, required, restorable) => ask({ kind: 'grant', request, required, ...(restorable ? { restorable } : {}) }),
    confirmModel: (request) => ask({ kind: 'model', ...request }),
    confirmWrite: (request) => ask({ kind: 'write', ...request }),
    askNetworkSecret: (secret) => ask({ kind: 'network-secret', secret }),
    confirmNetworkHost: (host) => ask({ kind: 'network-host', host }),
    confirmNetworkRequest: (request) => ask({ kind: 'network-request', ...request }),
    confirmOverLimit: (limit, modelKind) => ask({ kind: 'over-limit', limit, modelKind }),
    notifyAutoLimit: (modelKind) => notify(`「${app.name}」今天${AUTO_LIMIT_TEXT[modelKind]}的次数已用完`),
    setModelBusy: (next) => {
      if (disposed) return;
      if (next && snapshot.modelFailure?.run === runState.run) dismissCustomAppModelFailure();
      setBusy(next);
    },
    notifyModelFailed(modelKind, error) {
      // 只写请求没成的；没授权、没登记这类是 App 自己的用法问题
      if (disposed || !(error instanceof HostApiError) || (error.code !== 'model_failed' && error.code !== 'output_limit')) return;
      const failure = describeHostFailure(error);
      if (failure) publish({ modelFailure: { app, run: runState.run, modelKind, failure } });
    },
    dispose() {
      disposed = true;
      for (const id of [...mine]) settle(id, DISMISSED[snapshot.prompts.find((item) => item.id === id)!.prompt.kind]);
      setBusy(false);
      if (snapshot.modelFailure?.run === runState.run) dismissCustomAppModelFailure();
      // App 关掉了，这次运行的举报胶囊和面板一起收掉
      const ours = (item?: CustomAppRejectedWrite) => item?.run === runState.run;
      if (ours(snapshot.rejectedWrite)) clearTimeout(rejectedTimer);
      if (ours(snapshot.rejectedWrite) || ours(snapshot.reportWrite)) {
        publish({
          rejectedWrite: ours(snapshot.rejectedWrite) ? undefined : snapshot.rejectedWrite,
          reportWrite: ours(snapshot.reportWrite) ? undefined : snapshot.reportWrite,
        });
      }
    },
  };
}
