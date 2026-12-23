import { useSyncExternalStore } from 'react';
import { setSessionEntry, type SessionKeyedState } from '../../utils/sessionKeyedState';

/**
 * 一个窗口正在跑的那一轮的画面。存在模块里：关闭协同工作、切换角色或离开聊天后照常跑，回来接着显示。
 * 在跑 / 失败 / 停止由 utils/generationRuns.ts 管，这里只放它没有的两样。
 */
export interface CollaborationLiveTurn {
  /** 流式已收到的正文。 */
  text: string;
  /** 等新回复落库后才删的旧消息，生成期间不画，失败或停止后重新显示。 */
  replacedIds: ReadonlySet<string>;
}

let turns: SessionKeyedState<CollaborationLiveTurn> = {};
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const read = () => turns;

export function setLiveTurn(sessionId: string, turn: CollaborationLiveTurn | null): void {
  turns = setSessionEntry(turns, sessionId, turn);
  listeners.forEach(listener => listener());
}

export const useLiveTurns = (): SessionKeyedState<CollaborationLiveTurn> => useSyncExternalStore(subscribe, read, read);

/** 上一轮从哪条用户消息开始生成，失败处的重试用它找回原来的输入。 */
export const lastTurnUserMessage = new Map<string, string>();
