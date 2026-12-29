/**
 * Memory Dive (记忆潜行) — 类型定义
 *
 * 交互式 RPG 探索模式：用户在像素小屋中与角色一起探索记忆。
 * 退出后角色不记得发生过什么，但用户会获得一个临时 buff。
 */

import type { MemoryRoom } from '../../utils/memoryPalace/types';

/** 潜行阶段 */
export type DivePhase = 'intro' | 'exploring' | 'outro';

// ─── 对话系统 ────────────────────────────────────────────

export interface DiveDialogue {
  id: string;
  speaker: 'character' | 'narrator' | 'user_choice';
  text: string;
  /** 用户选项（仅 speaker === 'user_choice' 时有值） */
  choices?: DiveChoice[];
  timestamp: number;
}

export interface DiveChoice {
  id: string;
  text: string;
  /** 选择后对 buff 的影响 */
  buffEffect?: Partial<DiveBuffValues>;
  /** 标记特殊行为 */
  action?: 'comfort' | 'question' | 'observe' | 'leave' | 'unlock';
}

// ─── Buff 系统 ───────────────────────────────────────────

export interface DiveBuffValues {
  empathy: number;    // 共情 — 倾听、安慰时累积
  trust: number;      // 信任 — 尊重角色意愿、不强行查看
  insight: number;    // 洞察 — 提问、探索细节
  bond: number;       // 羁绊 — 一起回忆美好时刻
}

export type BuffType = keyof DiveBuffValues;

export interface DiveBuff {
  type: BuffType;
  label: string;
  value: number;
  icon: string;
  description: string;
}

export const BUFF_META: Record<BuffType, { label: string; icon: string; description: string }> = {
  empathy: { label: '共情', icon: '💗', description: '你认真倾听了TA的记忆' },
  trust:   { label: '信任', icon: '🤝', description: '你尊重了TA的边界' },
  insight: { label: '洞察', icon: '🔍', description: '你发现了隐藏的细节' },
  bond:    { label: '羁绊', icon: '✨', description: '你们一起重温了珍贵的回忆' },
};

// ─── 整体潜行会话 ────────────────────────────────────────

export interface DiveSession {
  phase: DivePhase;
  currentRoom: MemoryRoom;
  /** 玩家在房间中的位置 (%) */
  playerPos: { x: number; y: number };
  /** 角色在房间中的位置 (%) */
  charPos: { x: number; y: number };
  /** 对话历史 */
  dialogues: DiveDialogue[];
  /** 累积 buff 值 */
  buffValues: DiveBuffValues;
  /** 已访问的房间列表 */
  visitedRooms: MemoryRoom[];
}

// ─── 房间剧本（一次 LLM 预生成整房间的探访） ──────────

/** 单个 beat 中的用户选项 —— 每个选项都有独立的角色反应 */
export interface DiveScriptChoice {
  id: string;
  /** 用户的选项文本 */
  text: string;
  /** 行为类型：用于 buff 计算 */
  action?: DiveChoice['action'];
  /** 显式 buff 影响 */
  buffEffect?: Partial<DiveBuffValues>;
  /** 选后角色的独立回应（character 台词；可多段用 \n\n 分隔） */
  reaction: string;
  /** 可选：这条反应之后额外的环境旁白（比如"灯光轻轻晃了一下"） */
  reactionNarrator?: string;
}

/** 房间剧本中的一段戏 */
export interface DiveBeat {
  /** 角色此刻说的一段话 */
  charLine: string;
  /** 可选：说话前的环境旁白 */
  narratorLine?: string;
  /** 3 个反应选项，每个都带独立回应 */
  choices: DiveScriptChoice[];
}

/** 一个房间从进场到离场的完整剧本 */
export interface RoomScript {
  /** 进房间的环境旁白（可选） */
  introNarrator?: string;
  /** 房间里的几段戏，默认 3 */
  beats: DiveBeat[];
  /** 离开房间的环境旁白（可选） */
  closingNarrator?: string;
  /** 可选：离开时浮现的一句话，作为记忆的余味 */
  finalMoodHint?: string;
  /** LLM 建议的下一个房间 */
  nextRoom?: MemoryRoom;
}

// ─── 结算 ────────────────────────────────────────────────

export interface DiveResult {
  visitedRooms: MemoryRoom[];
  totalDialogues: number;
  buffs: DiveBuff[];
}
