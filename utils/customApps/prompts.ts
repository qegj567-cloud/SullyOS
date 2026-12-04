// 自定义 App 等用户答复的确认：挑角色、授权、调模型、碰到保险上限。设计见 docs/custom-apps.md「开放接口」「调模型」。
//
// 这里只是一份模块级的待答列表。界面（调模型的胶囊画在 PhoneShell，其余几种盖在运行页上）订阅它来画，
// 用户点了以后调 answerCustomAppPrompt。全部画在宿主这一层，App 够不着，也点不了。
import { useSyncExternalStore } from 'react';
import type { CustomAppCharacterPermission, CustomAppGrantRequest, CustomAppHostUi } from './hostApi';
import { PROMPT_TIMEOUT_MS } from './limits';
import type { CustomAppModelPurpose } from './types';

export type CustomAppPrompt =
  /** bundle：挑了就一起授权的按角色权限。required：启动前的必需项，不给就不启动。 */
  | { kind: 'pick'; bundle: CustomAppCharacterPermission[]; required: boolean }
  | { kind: 'grant'; request: CustomAppGrantRequest; required: boolean }
  | { kind: 'model'; purpose: CustomAppModelPurpose; characterId?: string }
  | { kind: 'over-limit'; limit: 'rate' | 'daily' };

/** 每种确认的答复；dismissed 是没人答时的结果（超时、App 被关掉），一律等于拒绝。 */
interface PromptAnswers {
  pick: string | null;
  grant: boolean;
  model: 'once' | 'session' | 'deny' | 'timeout';
  'over-limit': boolean;
}
const DISMISSED: PromptAnswers = { pick: null, grant: false, model: 'deny', 'over-limit': false };

/** 发起确认的 App。名字和图标来自不可信的包，界面上只当文本显示、图标只进 <img src>。 */
export interface CustomAppPromptOwner {
  id: string;
  name: string;
  icon: string;
}

export interface PendingCustomAppPrompt {
  id: number;
  app: CustomAppPromptOwner;
  prompt: CustomAppPrompt;
}

export interface CustomAppPromptsSnapshot {
  /** 按发起的先后排。 */
  prompts: PendingCustomAppPrompt[];
  /** 有 App 在调模型，或者刚调完没几秒。状态栏据此亮指示。 */
  modelActive: boolean;
}

/** 请求结束后指示再亮这么久，一闪而过的调用也看得见。 */
const MODEL_INDICATOR_LINGER_MS = 3_000;

let snapshot: CustomAppPromptsSnapshot = { prompts: [], modelActive: false };
const listeners = new Set<() => void>();
const settlers = new Map<number, (answer: unknown) => void>();
let nextId = 1;
let busyCount = 0;
let lingerTimer: ReturnType<typeof setTimeout> | undefined;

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
  publish({ prompts: snapshot.prompts.filter((item) => item.id !== id) });
  resolve(answer);
}

/** 界面在用户点了之后调。已经答过、超时或 App 已关掉的 id 不起作用。 */
export function answerCustomAppPrompt<K extends CustomAppPrompt['kind']>(pending: PendingCustomAppPrompt & { prompt: { kind: K } }, answer: PromptAnswers[K]): void {
  settle(pending.id, answer);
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
 */
export function createCustomAppPromptUi(app: CustomAppPromptOwner, notify: (text: string) => void): CustomAppHostUi & { dispose(): void } {
  const mine = new Set<number>();
  let busy = false;
  let disposed = false;

  const ask = <K extends CustomAppPrompt['kind']>(prompt: CustomAppPrompt & { kind: K }): Promise<PromptAnswers[K]> => {
    if (disposed) return Promise.resolve(DISMISSED[prompt.kind]);
    const id = nextId++;
    return new Promise<PromptAnswers[K]>((resolve) => {
      // 只有调模型的胶囊不挡操作，可能一直没人理；其余几种是盖住 App 的弹窗，用户总得点一下。
      const timer = prompt.kind === 'model' ? setTimeout(() => settle(id, 'timeout'), PROMPT_TIMEOUT_MS) : undefined;
      mine.add(id);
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
    confirmGrant: (request, required) => ask({ kind: 'grant', request, required }),
    confirmModel: (request) => ask({ kind: 'model', ...request }),
    confirmOverLimit: (limit) => ask({ kind: 'over-limit', limit }),
    notifyAutoLimit: () => notify(`「${app.name}」今天自动调模型的次数用完了`),
    setModelBusy: (next) => { if (!disposed) setBusy(next); },
    dispose() {
      disposed = true;
      for (const id of [...mine]) settle(id, DISMISSED[snapshot.prompts.find((item) => item.id === id)!.prompt.kind]);
      setBusy(false);
    },
  };
}
