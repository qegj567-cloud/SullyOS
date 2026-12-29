/**
 * 手账的取材与版式工具
 *
 * - 取材：今天的日期、今天哪些角色和 user 有过对话
 * - 版式：composePageLayout 把各页片段排进固定的槽位，不调模型
 *
 * 内容由 handbookOrchestrator.ts 生成。
 */

import {
    CharacterProfile, UserProfile,
    HandbookPage, HandbookLayout, LayoutPlacement, LayoutRole,
} from '../types';
import { DB } from './db';
import { getLocalDayRange } from './localDate';

// 局部 seedFloat — composePageLayout 用 (不引用 components/ 避免 utils → components 反向依赖).
// FNV-1a + xorshift, 与 paper.tsx 里同名函数行为一致.
function seedFloat(seed: string, salt: number = 0): number {
    let h = ((salt | 0) + 0x811c9dc5) >>> 0;
    for (let i = 0; i < seed.length; i++) {
        h ^= seed.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995) >>> 0;
    h ^= h >>> 15;
    return (h >>> 0) / 0x100000000;
}

// ─── 工具：取一天范围 [start, end) 的 ms ───
function dayRange(date: string): { start: number; end: number } {
    return getLocalDayRange(date) || { start: 0, end: 0 };
}

// ─── 共用: 估高 ───────────────────────────────────────────

const PAGE_H_DEFAULT = 720;

/** 估计一张卡片的高度(% of page);chars + widthPct → est lines → est px → est %. */
function estHeightPctFromChars(chars: number, widthPct: number, pageHeight: number = PAGE_H_DEFAULT, role: 'main' | 'side' | 'corner' | 'margin' = 'main'): number {
    const charsPerLine = Math.max(8, Math.floor(widthPct * 0.16));
    const lines = Math.max(1, Math.ceil(chars / charsPerLine));
    const base = role === 'margin' ? 4 : role === 'corner' ? 6 : 9;
    return Math.min(60, lines * 3.4 + base);
}

/** 一片轮回的输出 — placement 比 LayoutPlacement 多带 pageNumber, 用来分组到不同 HandbookLayout */
interface PlacedPiece extends LayoutPlacement {
    pageNumber: number;
}

/** 工具: placedPieces[] → HandbookLayout[] (按 pageNumber 分组) */
function placedPiecesToLayouts(pieces: PlacedPiece[]): HandbookLayout[] {
    const byPage: Record<number, LayoutPlacement[]> = {};
    for (const p of pieces) {
        const k = p.pageNumber;
        if (!byPage[k]) byPage[k] = [];
        const { pageNumber: _pn, ...rest } = p;
        byPage[k].push(rest);
    }
    return Object.keys(byPage)
        .sort((a, b) => Number(a) - Number(b))
        .map(k => ({
            pageNumber: Number(k),
            placements: byPage[Number(k)],
            generatedAt: Date.now(),
        }));
}

export type LifestreamDepth = 'light' | 'medium' | 'deep';

// ─── 工具：今天日期字符串（本地时区）─────────────────────
export function getLocalDateStr(d: Date = new Date()): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

// ─── 探测：今天哪些角色和 user 有过对话 ───────────────────
export async function findCharactersWithChatToday(
    characters: CharacterProfile[],
    date: string,
): Promise<string[]> {
    const { start, end } = dayRange(date);
    const result: string[] = [];
    for (const c of characters) {
        try {
            const all = await DB.getMessagesByCharId(c.id, true);
            const hasUserMsg = all.some(m => m.timestamp >= start && m.timestamp < end && m.role === 'user');
            if (hasUserMsg) result.push(c.id);
        } catch {}
    }
    return result;
}

// 候选可写陪伴页的角色 = 全部角色（user 自己挑）。保留旧导出名以减小改动面。
export function pickLifestreamChars(characters: CharacterProfile[]): CharacterProfile[] {
    return characters.slice();
}

// ═══════════════════════════════════════════════════════════════════
// ─── 确定性版式引擎 (composePageLayout) ───────────────────────
// ═══════════════════════════════════════════════════════════════════
//
// 取代 LLM 排版 — 改成同步、可证、可 lint 的 pure function。
//
// 输入: 当日所有 page (含 fragments) + 角色表 + user 资料 + date 种子
// 输出: HandbookLayout[] (每张纸 placements 列表, 每片有确定 xPct/yPct/widthPct/role/isHero)
//
// 核心约束 (硬编码, LLM 碰不到):
//   1. 每页恰好 1 个 hero (isHero=true) — 字号最大、视觉最显眼
//   2. 每片只能落到某个固定槽 (slot) 里, x/w 由槽决定, y 自动堆叠
//   3. rotate 限制在 ±2 (主带 0, 角落 ±1.5)
//   4. 槽的 yStart/yEnd 自然产生 ≥ 25% 留白
//   5. 单片不会与前一片 bbox 重叠 (堆叠 + gap)
//   6. 装饰预算: 见 JournalCanvas (硬编码 ≤ 1 颗)
//
// 这个函数没有副作用、不调网络、不抛错 (内容空时返回 [])。

interface LayoutGenInput {
    date: string;
    pages: HandbookPage[];
    characters: CharacterProfile[];
    userProfile: UserProfile;
}

interface FlatPiece {
    pageId: string;
    fragmentId?: string;
    author: string;
    type: HandbookPage['type'];
    text: string;
    charCount: number;
}

function flattenPiecesForLayout(
    pages: HandbookPage[],
    userName: string,
    characters: CharacterProfile[],
): FlatPiece[] {
    const out: FlatPiece[] = [];
    for (const p of pages) {
        if (p.excluded) continue;
        const author = p.charId
            ? (characters.find(c => c.id === p.charId)?.name || '某角色')
            : userName;
        if (p.fragments && p.fragments.length > 0) {
            for (const f of p.fragments) {
                out.push({
                    pageId: p.id, fragmentId: f.id, author, type: p.type,
                    text: f.text, charCount: f.text.length,
                });
            }
        } else if (p.content && p.content.trim()) {
            out.push({
                pageId: p.id, author, type: p.type,
                text: p.content, charCount: p.content.length,
            });
        }
    }
    return out;
}

// ─── 模板定义 ────────────────────────────────────────────
//
// 每个模板 = 一组固定槽位 (slot)。槽位定义了 x / w / y 范围 / 容量 /
// 接受的 role。pieces 按规则分配到槽,槽内自上而下堆,溢出走 page 2。

type TemplateKind = 'A_journal' | 'B_split' | 'C_emotional' | 'D_dialogue';

interface SlotDef {
    id: string;
    xPct: number;
    widthPct: number;
    yStart: number;          // 起始 y%
    yEnd: number;            // 截止 y%, 超出去 page 2
    accepts: LayoutRole;     // 此槽接收的 role
    capacity?: number;       // 最多堆几片 (undefined = 直到 yEnd)
}

interface TemplateDef {
    slots: SlotDef[];
}

// 设计要点:
// - 主带 widthPct 76~85, 让正文像真实日记一样横贯纸面
// - 槽的总占比 < 75%, 自带留白
// - corner / margin 永远在角落, 不挤主区
const TEMPLATES: Record<TemplateKind, TemplateDef> = {
    // A · 日志 (默认): 一个长主带 + 右下角槽 + 左上 margin
    A_journal: {
        slots: [
            { id: 'main',   xPct: 7,  widthPct: 80, yStart: 4,  yEnd: 78, accepts: 'main' },
            { id: 'side',   xPct: 7,  widthPct: 80, yStart: 4,  yEnd: 78, accepts: 'side' },
            { id: 'corner', xPct: 56, widthPct: 38, yStart: 78, yEnd: 92, accepts: 'corner', capacity: 2 },
            { id: 'margin', xPct: 7,  widthPct: 36, yStart: 78, yEnd: 92, accepts: 'margin', capacity: 2 },
        ],
    },
    // B · 双栏: 左主带 + 右辅带 + 底通栏
    B_split: {
        slots: [
            { id: 'left',   xPct: 6,  widthPct: 44, yStart: 4,  yEnd: 80, accepts: 'main' },
            { id: 'right',  xPct: 53, widthPct: 42, yStart: 4,  yEnd: 80, accepts: 'side' },
            { id: 'corner', xPct: 6,  widthPct: 88, yStart: 82, yEnd: 92, accepts: 'corner', capacity: 1 },
            { id: 'margin', xPct: 75, widthPct: 20, yStart: 4,  yEnd: 16, accepts: 'margin', capacity: 1 },
        ],
    },
    // C · 情绪页 (内容少): 中央 hero + 上下小碎片
    C_emotional: {
        slots: [
            { id: 'hero',    xPct: 8,  widthPct: 84, yStart: 28, yEnd: 60, accepts: 'main',   capacity: 1 },
            { id: 'top',     xPct: 8,  widthPct: 84, yStart: 8,  yEnd: 24, accepts: 'side',   capacity: 1 },
            { id: 'corner',  xPct: 8,  widthPct: 84, yStart: 64, yEnd: 88, accepts: 'corner', capacity: 2 },
            { id: 'margin',  xPct: 70, widthPct: 24, yStart: 4,  yEnd: 18, accepts: 'margin', capacity: 1 },
        ],
    },
    // D · 对话流 (≥3 个作者): 左右交错带, 像聊天落在纸上
    D_dialogue: {
        slots: [
            { id: 'left',    xPct: 5,  widthPct: 56, yStart: 4,  yEnd: 90, accepts: 'main' },
            { id: 'right',  xPct: 38, widthPct: 56, yStart: 14, yEnd: 90, accepts: 'side' },
            { id: 'margin',  xPct: 76, widthPct: 20, yStart: 4,  yEnd: 14, accepts: 'margin', capacity: 1 },
        ],
    },
};

// ─── 模板选择 ────────────────────────────────────────────
//
// 不让 LLM 选 — 按内容形态确定:
//   - 总字数 < 100 OR 片数 ≤ 2  → C (情绪页, hero 大字)
//   - 不同作者 ≥ 3              → D (对话流)
//   - 不同作者 = 2 AND 片数 ≥ 4  → B (双栏)
//   - 其它                       → A (默认日志)
function pickTemplate(pieces: FlatPiece[]): TemplateKind {
    const totalChars = pieces.reduce((s, p) => s + p.charCount, 0);
    const authors = new Set(pieces.map(p => p.author));

    if (pieces.length <= 2 || totalChars < 100) return 'C_emotional';
    if (authors.size >= 3) return 'D_dialogue';
    if (authors.size === 2 && pieces.length >= 4) return 'B_split';
    return 'A_journal';
}

// ─── piece → role ────────────────────────────────────────
// 字数 + 内容形态决定 role, 不让 LLM 选
function pieceRole(piece: FlatPiece): LayoutRole {
    if (piece.charCount < 18) return 'margin';
    if (piece.charCount < 35) return 'corner';
    if (piece.charCount < 60) return 'side';
    return 'main';
}

// ─── 把 pieces 分配到 template 的 slot ────────────────────
//
// 规则:
//   1. 每片先算自己的 role
//   2. 找模板里 accepts 此 role 的槽,选一个还有容量的
//   3. 找不到匹配槽 → 退化到 main 槽 (永远存在)
//   4. 同作者的 pieces 尽量临近 (放进同一个槽队列)
function assignToSlots(
    pieces: FlatPiece[],
    template: TemplateDef,
): Record<string, FlatPiece[]> {
    const slotPieces: Record<string, FlatPiece[]> = {};
    template.slots.forEach(s => slotPieces[s.id] = []);

    // 同作者尽量临近: 按 (author, originalIndex) 稳定排序
    const indexed = pieces.map((p, i) => ({ piece: p, i }));
    indexed.sort((a, b) => {
        if (a.piece.author === b.piece.author) return a.i - b.i;
        return a.piece.author.localeCompare(b.piece.author);
    });

    for (const { piece } of indexed) {
        const role = pieceRole(piece);

        // 优先匹配 role 的槽
        let slot = template.slots.find(s =>
            s.accepts === role &&
            slotPieces[s.id].length < (s.capacity ?? 99)
        );

        // 找不到 → 降级
        if (!slot) {
            // 短句溢出去 corner / main
            const fallbacks: LayoutRole[] = role === 'margin'
                ? ['corner', 'side', 'main']
                : role === 'corner'
                ? ['side', 'main']
                : role === 'side'
                ? ['main']
                : ['side', 'corner'];
            for (const fb of fallbacks) {
                slot = template.slots.find(s =>
                    s.accepts === fb &&
                    slotPieces[s.id].length < (s.capacity ?? 99)
                );
                if (slot) break;
            }
        }

        // 兜底: 第一个槽
        if (!slot) slot = template.slots[0];
        slotPieces[slot.id].push(piece);
    }

    return slotPieces;
}

// ─── 槽内堆叠 → PlacedPiece[] ─────────────────────────────
//
// 在每个槽内自上而下堆,每片高度按字数估算,gap 3%。
// 超出 slot.yEnd → 翻到 page 2 的同槽 (page 2 槽位等同 page 1)。
// 最多 2 页, 第 3 页以后丢掉 (实测 user 一天的内容 < 30 片, 2 页够用)。
function stackInSlots(
    slotPieces: Record<string, FlatPiece[]>,
    template: TemplateDef,
    seedKey: string,
): PlacedPiece[] {
    const placed: PlacedPiece[] = [];
    const GAP_Y = 3;

    for (const slot of template.slots) {
        const items = slotPieces[slot.id] || [];
        if (items.length === 0) continue;

        let pageNumber = 1;
        let y = slot.yStart;

        for (const piece of items) {
            const role = slot.accepts;
            const h = estHeightPctFromChars(
                piece.charCount, slot.widthPct, PAGE_H_DEFAULT,
                role === 'main' || role === 'side' ? 'main' : role,
            );

            // 溢出 → 翻页
            if (y + h > slot.yEnd) {
                pageNumber++;
                if (pageNumber > 2) break;
                y = slot.yStart;
            }

            const seed = piece.fragmentId ?? piece.pageId ?? seedKey;
            // rotate: main 永远 0, side ±0.6, corner ±1.5, margin ±2
            const rotateRange = role === 'main' ? 0
                : role === 'side' ? 0.6
                : role === 'corner' ? 1.5
                : 2;
            const rotate = rotateRange === 0 ? 0
                : Math.round(((seedFloat(seed, 9) - 0.5) * 2 * rotateRange) * 10) / 10;

            placed.push({
                pageId: piece.pageId,
                fragmentId: piece.fragmentId,
                xPct: slot.xPct,
                yPct: y,
                widthPct: slot.widthPct,
                rotate,
                zIndex: 10,
                role,
                pageNumber,
            });

            y += h + GAP_Y;
        }
    }

    return placed;
}

// ─── lint: hero 选定 ──────────────────────────────────────
// 每页选 1 个 hero — 优先 main 中字数最长, 没 main 就最长 side
function lintHero(layouts: HandbookLayout[], pieces: FlatPiece[]): void {
    const charById = new Map<string, number>();
    pieces.forEach(p => charById.set(p.fragmentId ?? p.pageId, p.charCount));

    for (const lay of layouts) {
        let hero: LayoutPlacement | undefined;
        let heroChars = -1;

        // 第一轮: 找最长的 main
        for (const pl of lay.placements) {
            if (pl.role !== 'main') continue;
            const c = charById.get(pl.fragmentId ?? pl.pageId) ?? 0;
            if (c > heroChars) { hero = pl; heroChars = c; }
        }

        // 第二轮兜底: 没有 main 就找最长的 side
        if (!hero) {
            for (const pl of lay.placements) {
                if (pl.role !== 'side') continue;
                const c = charById.get(pl.fragmentId ?? pl.pageId) ?? 0;
                if (c > heroChars) { hero = pl; heroChars = c; }
            }
        }

        // 还没有就拿 placements[0]
        if (!hero && lay.placements.length > 0) hero = lay.placements[0];

        // 标记 isHero, 保证一页只一个
        for (const pl of lay.placements) pl.isHero = (pl === hero);
    }
}

// ─── 主入口 ──────────────────────────────────────────────
export function composePageLayout(input: LayoutGenInput): HandbookLayout[] {
    const userName = input.userProfile.name || '我';
    const pieces = flattenPiecesForLayout(input.pages, userName, input.characters);
    if (pieces.length === 0) return [];

    const templateKind = pickTemplate(pieces);
    const template = TEMPLATES[templateKind];
    const slotPieces = assignToSlots(pieces, template);
    const placed = stackInSlots(slotPieces, template, input.date);

    // 漏片兜底: 如果某片没被分配 (capacity 不够 + 翻页溢出), 强行塞到 main 槽 page 2 末尾
    const placedKeys = new Set(placed.map(p => p.fragmentId ?? `pg:${p.pageId}`));
    const missing = pieces.filter(p => !placedKeys.has(p.fragmentId ?? `pg:${p.pageId}`));
    if (missing.length > 0) {
        const mainSlot = template.slots.find(s => s.accepts === 'main') || template.slots[0];
        let y = mainSlot.yStart;
        for (const piece of missing) {
            const h = estHeightPctFromChars(piece.charCount, mainSlot.widthPct, PAGE_H_DEFAULT, 'main');
            placed.push({
                pageId: piece.pageId,
                fragmentId: piece.fragmentId,
                xPct: mainSlot.xPct,
                yPct: Math.min(85, y),
                widthPct: mainSlot.widthPct,
                rotate: 0,
                zIndex: 10,
                role: 'main',
                pageNumber: 2,
            });
            y += h + 3;
        }
    }

    const layouts = placedPiecesToLayouts(placed);
    lintHero(layouts, pieces);
    return layouts;
}

