import { loadCharacterContextMessages } from '../chatContextRange';
import { ownOutputLimit, type OutputLimitSource } from '../outputLimit';
/**
 * 「家园」演绎引擎 —— 一轮"观测"的完整闭环。
 *
 * 成本模型（刻意不做真实时间常驻运行）：
 *   - 用户每次"观测"（手动推进）或每日有限次离线 tick 触发一轮演绎
 *   - 一轮 = 1 次 NPC 世界引擎调用（一口气演完所有 NPC，NPC 无记忆）
 *          + N 次角色调用（链式，每角色一次，确保没人开上帝视角）
 *   - 一轮推进半天剧情时间；"我不看的时候世界慢慢走，我一看就加速"
 *
 * 每个角色的调用复用聊天主链路 buildChatRequestPayload：
 *   ContextBuilder 人设 + 角色设定的私聊上下文条数 + 记忆宫殿
 *   （召回 query 注入"同世界其他角色"，让角色记得自己跟他们的过往）。
 *
 * 产出注入：每个成员的 1v1 聊天各落一条 world_card（可解析 metadata），
 * 与彼方 vr_card 同构，天然进入上下文与记忆管线。
 */

import type {
    CharacterProfile, UserProfile, GroupProfile, RealtimeConfig, APIConfig, DialogueApiConfig,
    WorldProfile, WorldEpisode, WorldCharBeat, WorldCardMeta, WorldRelationship, WorldSeed,
} from '../../types';
import { resolveAuxiliaryApi, resolveEffectiveSlot } from '../apiSlots';
import { resolveDialogueApi } from '../characterApi';
import type { GenerationTurn } from '../generationRuns';
import { isStillBusy, logShownInPlace } from '../requestFailure';
import { DB } from '../db';
import { recoverWorldProgress } from './episodeOrder';
import { buildChatRequestPayload } from '../chatRequestPayload';
import { safeFetchJson, extractContent } from '../safeApi';
import { withReasoningEffort } from '../reasoningEffort';
import { processNewMessagesWithAutoArchive } from '../memoryPalace/autoArchive';
import { getScheduleKnownToChar } from '../scheduleGenerating';
import {
    worldTimeLabel, buildWorldSystemAddendum, buildWorldCharTurn, buildNpcTurn,
    parseCharBeat, parseNpcScene, realObserveTarget, formatRealClock, migrateWorldDaySegs,
    alignCharToWorldClock,
} from './prompts';
import { ensureThreads, applyBeatToThreads, applyNpcGroupLines, applyNpcDms, npcInboxes } from './threads';
import { dueChapterClock, summarizeChapter, SIM_CHAPTER_CLOCKS } from './chapters';

interface MemoryConfigLike {
    embedding?: { baseUrl?: string; apiKey?: string; model?: string; dimensions?: number };
    lightLLM?: Partial<DialogueApiConfig> | null;
}

export interface WorldEpisodeDeps {
    world: WorldProfile;
    characters: CharacterProfile[];
    apiConfig: APIConfig;
    userProfile: UserProfile;
    groups: GroupProfile[];
    realtimeConfig?: RealtimeConfig;
    memoryPalaceConfig?: MemoryConfigLike;
    trigger: 'observe' | 'tick';
    /** 用户在等的这一轮：能停，进度和失败由发起处显示。离线推进不传，失败只留日志。 */
    gen?: GenerationTurn;
}

export interface WorldEpisodeResult {
    ok: boolean;
    reason?: string;
    error?: unknown;
    episode?: WorldEpisode;
    /** 这一段已保存，但有一步没成 */
    issue?: { kind: 'beats' | 'npc' | 'chapter'; error: unknown };
}

const genId = (p: string) => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
export interface WorldRunProgress { done: number; total: number; charName?: string }
const running = new Map<string, WorldRunProgress>();

/** 读家园全局 API（设置弹窗写入 localStorage 的 'world_home_api'；实时解析预设完整参数，不设返回 null）。 */
function readWorldHomeApiOverride(): DialogueApiConfig | null {
    try {
        const s = typeof localStorage !== 'undefined' ? localStorage.getItem('world_home_api') : null;
        const c = s ? (JSON.parse(s) as Partial<DialogueApiConfig>) : null;
        return resolveEffectiveSlot(c);
    } catch { return null; }
}

export function isWorldRunning(worldId: string): boolean {
    return running.has(worldId);
}

/** 正在演到第几位；没在演返回 undefined。界面离开再回来时用它接上进度。 */
export const getWorldProgress = (worldId: string): WorldRunProgress | undefined => running.get(worldId);

/** API 优先级：世界私有覆盖（旧数据）> 家园全局设置（localStorage）> 全局聊天默认 */
function resolveWorldApi(world: WorldProfile, apiConfig: APIConfig): { baseUrl: string; apiKey: string; model: string; reasoningEffort?: APIConfig['reasoningEffort'] } & OutputLimitSource | null {
    // 角色演绎是角色回复，没单独配置时连推理强度一起跟随主 API，所以不走 resolveAuxiliaryApi
    const api = resolveDialogueApi(apiConfig, null, world.api?.baseUrl ? world.api : readWorldHomeApiOverride());
    return api.baseUrl ? { baseUrl: api.baseUrl.replace(/\/+$/, ''), apiKey: api.apiKey || '', model: api.model, reasoningEffort: api.reasoningEffort, maxTokens: api.maxTokens, maxTokensSource: api.maxTokensSource } : null;
}

const dispatch = (name: string, detail: any) => {
    try { window.dispatchEvent(new CustomEvent(name, { detail })); } catch { /* SSR */ }
};

/**
 * 关系 delta 回填。关系有向：A 的演绎里"和 B 关系 +2"只代表 **A 对 B** 的好感变了，
 * B 对 A 怎么想由 B 自己的演绎轮决定——两边完全可以不对等。不存在的边按 50 起步。
 */
export function applyRelationshipDeltas(world: WorldProfile, beats: WorldCharBeat[], members: { id: string; name: string }[]): void {
    const idOf = (name: string) => members.find(m => m.name === name)?.id;
    for (const beat of beats) {
        for (const rd of beat.relationshipDeltas || []) {
            const otherId = idOf(rd.withName);
            if (!otherId || otherId === beat.charId) continue;
            let rel = world.relationships.find(r => r.fromId === beat.charId && r.toId === otherId);
            if (!rel) {
                // 没记录的边按「陌生中立」0 起步（不是凭空友善）
                rel = { fromId: beat.charId, toId: otherId, value: 0 };
                world.relationships.push(rel);
            }
            // 好感范围 -100 ~ +100（可为负 = 嫌隙/敌意）
            rel.value = Math.max(-100, Math.min(100, rel.value + rd.delta));
            // 重大转折时，角色对这段关系的看法（label）也会变
            if (rd.newLabel) rel.label = rd.newLabel;
        }
    }
}

/** 世界设置里改过的关系并回最新值：没改过的边沿用演绎写入的结果，改过的边只覆盖改动的字段。 */
export function mergeRelationshipEdits(before: WorldRelationship[], edited: WorldRelationship[], latest: WorldRelationship[]): WorldRelationship[] {
    const find = (list: WorldRelationship[], r: WorldRelationship) => list.find(x => x.fromId === r.fromId && x.toId === r.toId);
    const kept = latest.filter(r => find(edited, r) || !find(before, r)).map(r => {
        const was = find(before, r), now = find(edited, r);
        if (!now) return r;
        return { ...r, ...(now.value !== was?.value ? { value: now.value } : {}), ...(now.label !== was?.label ? { label: now.label } : {}) };
    });
    return [...kept, ...edited.filter(r => !find(latest, r))];
}

/**
 * 机械拼接本轮梗概（喂给下一轮所有人，不再额外烧一次 LLM）。
 * ⚠️ 只能用公开信息：shared 行程 + 位置。narrative/mood/secrets 是私人的，
 * 切进 summary 等于把瞒下的事广播给所有人，伏笔就废了。
 */
export function buildSummary(storyTime: string, beats: WorldCharBeat[], npcHooks: string[]): string {
    const parts = beats.map(b => {
        const sharedEvents = (b.timeline || []).filter(tl => tl.shared).map(tl => tl.event);
        return sharedEvents.length > 0
            ? `${b.charName}（${b.location}）：${sharedEvents.join('→')}`
            : `${b.charName} 主要在${b.location}`;
    });
    const hookPart = npcHooks.length > 0 ? ` ／镇上：${npcHooks.join('；')}` : '';
    return `${storyTime}：${parts.join(' ／ ')}${hookPart}`.slice(0, 1200);
}

/** 公开社交媒体：上一轮 + 本轮已演绎角色的动态（公开可见，传给每个角色）。 */
function collectRecentPosts(lastBeats: WorldCharBeat[], beatsSoFar: WorldCharBeat[]): { name: string; post: string }[] {
    const out: { name: string; post: string }[] = [];
    for (const b of [...lastBeats, ...beatsSoFar]) {
        for (const p of b.phone?.posts || []) out.push({ name: b.charName, post: p });
    }
    return out.slice(-10);
}

/** 动态去重用的归一化（去掉空白，避免「同一条只差换行/空格」漏判）。 */
const normalizePost = (s: string): string => s.replace(/\s+/g, '').trim();

/**
 * 把这一拍里和「最近动态」重复的 post 丢掉——模型偶尔会把上一轮的动态原样再发一遍，
 * 落库前先剔除，免得手机动态里同一条文案在不同时间反复刷屏。
 */
export function dropDuplicatePosts(beat: WorldCharBeat, recent: { post: string }[]): void {
    if (!beat.phone?.posts?.length) return;
    const seen = new Set(recent.map(r => normalizePost(r.post)));
    const kept: string[] = [];
    for (const p of beat.phone.posts) {
        const n = normalizePost(p);
        if (!n || seen.has(n)) continue;
        seen.add(n);
        kept.push(p);
    }
    beat.phone = { ...beat.phone, posts: kept };
}

/**
 * 把 beat 里瞒下的事收进伏笔栏（pending）。
 * 显式 secrets 优先；timeline 里 shared=false 但没写进 secrets 的条目自动补一条。
 */
export function collectSeeds(world: WorldProfile, beat: WorldCharBeat, round: number, storyTime: string): void {
    if (!world.seeds) world.seeds = [];
    const texts = new Set<string>();
    for (const s of beat.secrets || []) {
        texts.add(s.text);
        world.seeds.push({
            id: genId('seed'), charId: beat.charId, charName: beat.charName,
            text: s.text, hideFrom: s.hideFrom || [], round, storyTime, status: 'pending',
        });
    }
    for (const tl of beat.timeline || []) {
        if (tl.shared) continue;
        const text = `${tl.time} 在${tl.place}：${tl.event}`;
        // 已被显式 secrets 覆盖（粗匹配事件文本）就不重复
        if ([...texts].some(t => t.includes(tl.event.slice(0, 20)) || tl.event.includes(t.slice(0, 20)))) continue;
        world.seeds.push({
            id: genId('seed'), charId: beat.charId, charName: beat.charName,
            text, hideFrom: [], round, storyTime, status: 'pending',
        });
    }
    // 伏笔栏只留最近 30 条 pending/armed；resolved 留 20 条供回看
    const active = world.seeds.filter(s => s.status !== 'resolved').slice(-30);
    const resolved = world.seeds.filter(s => s.status === 'resolved').slice(-20);
    world.seeds = [...resolved, ...active];
}

/** 这名角色本轮会撞上的 armed 伏笔（当事人，或被瞒着的人）。 */
const exposedSeeds = (world: WorldProfile, charId: string, charName: string): WorldSeed[] =>
    (world.seeds || []).filter(seed => seed.status === 'armed'
        && (seed.charId === charId || seed.hideFrom.length === 0 || seed.hideFrom.includes(charName)));

/** 按 armed 伏笔为某角色生成"绕不开的事"注入文案。 */
const buildExposures = (seeds: WorldSeed[], charId: string): string[] => seeds.map(seed => seed.charId === charId
    ? `你之前瞒下的事（${seed.text}）这半天藏不住了——有人察觉了端倪，正面处理它带来的局面。`
    : `你发现/听说了 ${seed.charName} 一直瞒着的事：${seed.text}。这件事此刻摆在你面前，按你的性格去消化或对质。`);

/** 只把演到过的伏笔记为已爆发；其余（包括等待期间新点燃的）留给下一轮。 */
const resolveSeeds = (world: WorldProfile, exploded: WorldSeed[]): void => {
    const ids = new Set(exploded.map(seed => seed.id));
    for (const seed of world.seeds || []) if (ids.has(seed.id)) seed.status = 'resolved';
};

/** 空正文按失败处理，否则占位句会当成这半天的剧情存下来。 */
const requireReply = (data: any): string => {
    const content = extractContent(data);
    if (!content.trim()) throw new Error('模型没有返回正文。请重试。');
    return content;
};

/** 单个角色的 world_card 文本（注入本人的 1v1 聊天与记忆——本人的视角，含自己瞒的事）。 */
function buildCardContent(world: WorldProfile, storyTime: string, beat: WorldCharBeat): string {
    const lines = [
        `「家园 · ${world.name}」${storyTime}`,
        `${beat.charName} 在${beat.location}（${beat.mood}）`,
    ];
    if (beat.timeline?.length) {
        lines.push('这半天的行程：');
        for (const tl of beat.timeline) lines.push(`· ${tl.time} ${tl.place}：${tl.event}${tl.shared ? '' : '（没声张）'}`);
    }
    lines.push(beat.narrative);
    if (beat.memo?.length) {
        for (const m of beat.memo) lines.push(`备忘录：${m}`);
    }
    if (beat.impulse) lines.push(`心里的冲动：${beat.impulse.text}`);
    if (beat.dialogues?.length) {
        for (const d of beat.dialogues) lines.push(`当面对 ${d.with} 说：${d.lines.join(' / ')}`);
    }
    if (beat.phone?.posts?.length) {
        for (const p of beat.phone.posts) lines.push(`发了动态：${p}`);
    }
    if (beat.phone?.dms?.length) {
        for (const d of beat.phone.dms) lines.push(`给 ${d.to} 发消息：${d.lines.join(' / ')}`);
    }
    if (beat.phone?.group?.length) {
        lines.push(`在世界群聊里说：${beat.phone.group.join(' / ')}`);
    }
    return lines.join('\n');
}

/** 以纪事里的最新正文为准，只读本人经历，避免依赖尚未同步的聊天卡片/向量召回。 */
export function buildOwnWorldHistory(world: WorldProfile, episodes: WorldEpisode[], charId: string): string {
    const recent = episodes.filter(e => world.timeMode !== 'sim' || e.round > (world.simSummarizedClock || 0))
        .slice(0, 8).reverse();
    const entries = recent.flatMap(e => {
        const beat = e.beats.find(b => b.charId === charId);
        return beat ? [buildCardContent(world, e.storyTime, beat)] : [];
    });
    return entries.length ? '\n\n## 你在家园已经经历的事（当前有效版本）\n以下是你本人的经历和备忘录；如旧聊天卡片或回忆与此冲突，以这里为准。承接已有进展，不要重复演绎。\n' + entries.join('\n\n') : '';
}

/** 撤销本角色这一拍，再生成替代副作用；其他角色的消息、关系和伏笔保持原样。 */
export function rollbackWorldBeat(world: WorldProfile, episode: WorldEpisode, charId: string, members: { id: string; name: string }[]): void {
    const old = episode.beats.find(b => b.charId === charId);
    if (!old) return;
    for (const thread of world.threads || []) {
        thread.messages = thread.messages.filter(m => !(m.fromId === charId && m.round === episode.round && m.storyTime === episode.storyTime));
    }
    world.seeds = (world.seeds || []).filter(s => !(s.charId === charId && s.round === episode.round && s.storyTime === episode.storyTime));
    if (episode.relationshipsBefore) {
        world.relationships = [
            ...world.relationships.filter(r => r.fromId !== charId),
            ...episode.relationshipsBefore.filter(r => r.fromId === charId).map(r => ({ ...r })),
        ];
    } else {
        // 旧存档没有精确快照：只能撤销已知 delta；旧标签无法反推，清除失效标签。
        for (const delta of [...(old.relationshipDeltas || [])].reverse()) {
            const target = members.find(m => m.name === delta.withName)?.id;
            const rel = world.relationships.find(r => r.fromId === charId && r.toId === target);
            if (!rel) continue;
            rel.value = Math.max(-100, Math.min(100, rel.value - delta.delta));
            if (delta.newLabel && rel.label === delta.newLabel) delete rel.label;
        }
    }
}

/** 组装某一拍的 world_card metadata（与彼方 vr_card 同构，注入聊天 / 进记忆用）。 */
export function buildWorldCardMeta(world: WorldProfile, beat: WorldCharBeat, round: number, storyTime: string): WorldCardMeta {
    return {
        worldCard: true,
        worldId: world.id,
        worldName: world.name,
        mode: world.mode,
        round,
        storyTime,
        location: beat.location,
        mood: beat.mood,
        narrative: beat.narrative,
        statusPanel: beat.statusPanel,
        timeline: beat.timeline,
        memo: beat.memo,
        impulse: beat.impulse,
        phonePosts: beat.phone?.posts,
    };
}

/**
 * 演绎某角色时补注 ta 今天的**全天**日程（防行为冲突）。
 * 聊天主链路（buildChatRequestPayload）注入的日程只有「当前时段 + 下一个」，
 * 家园一拍演的是半天，只看当前时段不够——这里把整天蓝图给足。
 * 软参考：世界里的突发事件可以合理打断日程，但不许"没看见"就硬撞。
 * sim（虚拟时间）番外与真实日程无关，跳过。
 */
async function buildFullDayScheduleBlock(world: WorldProfile, char: CharacterProfile): Promise<string> {
    if ((world.timeMode ?? 'real') === 'sim') return '';
    try {
        const s = await getScheduleKnownToChar(char);
        if (!s?.slots?.length) return '';
        const lines = s.slots
            .map(x => `- ${x.startTime} ${x.activity}${x.location ? `（${x.location}）` : ''}`)
            .join('\n');
        return `\n\n## 你今天的日程表（既定安排）\n${lines}\n（演绎这半天时以此为参照，行为别和既定安排无故冲突；世界里的事件可以合理打断日程，但要有交代。）`;
    } catch {
        return '';
    }
}

/**
 * 把某一拍作为 world_card 注入这名角色的 1v1 聊天（进上下文与记忆）。
 * 自动演绎、单拍补发都走这里——保证格式一致，也方便 UI 做「手动发送保底」。
 */
export async function injectWorldCard(world: WorldProfile, beat: WorldCharBeat, round: number, storyTime: string): Promise<void> {
    // 演绎期间角色可能已删除，不给已删除的角色留聊天记录
    if (!await DB.getCharacter(beat.charId)) return;
    await DB.saveMessage({
        charId: beat.charId, role: 'assistant', type: 'world_card',
        content: buildCardContent(world, storyTime, beat),
        metadata: buildWorldCardMeta(world, beat, round, storyTime),
    });
}

/**
 * 一轮演绎。每演完一名角色就落库（剧情、线程、关系、时钟同事务），中途中断时这一轮停在已演完的部分：
 * 没演到的人列在 failedCharIds，与生成失败一样可以单独重演；剧情时钟已推进，下一次观测演下一段。
 */
export async function runWorldEpisode(deps: WorldEpisodeDeps): Promise<WorldEpisodeResult> {
    const { characters, apiConfig, userProfile, groups, realtimeConfig, memoryPalaceConfig, trigger, gen } = deps;
    const worldId = deps.world.id;

    if (running.has(worldId)) return { ok: false, reason: 'busy' };
    running.set(worldId, { done: 0, total: 1 });
    try {
        // 本轮的设定快照：等待期间的编辑下一轮才参与演绎，写回一律以库里最新的世界为准。
        const world = await DB.getWorld(worldId);
        if (!world) return { ok: false, reason: 'no-world' };
        const lastEpisodes = await DB.getWorldEpisodes(worldId, 8);

        // 旧存档（一天三段制）防御性迁移到四段制（含凌晨）：启动 sweep 可能还没跑完就被 tick 抢跑，
        // 这里原地换算，写回时对最新的世界再做一次。
        migrateWorldDaySegs(world);
        recoverWorldProgress(world, lastEpisodes);

        const members = world.memberIds
            .map(id => characters.find(c => c.id === id))
            .filter(Boolean) as CharacterProfile[];
        if (members.length === 0) return { ok: false, reason: 'no-members' };

        const api = resolveWorldApi(world, apiConfig);
        if (!api) return { ok: false, reason: 'no-api' };
        const { baseUrl } = api;

        // real 模式：演的那一段跟着真实时钟走，且只能补当天错过的段；已追上现实就没东西可演
        const realTarget = world.timeMode !== 'sim' ? realObserveTarget(world) : null;
        if (world.timeMode !== 'sim' && !realTarget) return { ok: false, reason: 'caught-up' };

        const storyTime = realTarget ? formatRealClock(realTarget) : worldTimeLabel(world);
        const round = world.storyClock + 1;
        // sim 模式：已结卷归档的原文不再喂；最新一卷的单视角总结 + 氛围作为上文
        const latestChapter = (world.chapters || [])[(world.chapters?.length || 0) - 1];
        // 线程容器就位：本轮所有消息（NPC 群聊冒泡 / 角色私聊与群聊）都即时落在 world.threads 上，
        // 链式后续角色构建上下文时直接读到——消息在同一轮内就完成传递。
        ensureThreads(world);
        dispatch('world-episode-start', { worldId: world.id, worldName: world.name, storyTime, total: members.length });

        // 给一点纵深：最近两轮的梗概都喂进去，世界才有"昨天"的概念。
        // sim 模式下，已归档（round ≤ simSummarizedClock）的原文不再喂——交给章节总结。
        const sinceClock = world.simSummarizedClock || 0;
        const summarySource = world.timeMode === 'sim'
            ? lastEpisodes.filter(e => e.round > sinceClock)
            : lastEpisodes;
        const lastSummary = summarySource.length > 0
            ? summarySource.slice(0, 2).reverse().map(e => e.summary).join('\n')
            : undefined;

        // NPC 引擎改到角色之后跑（见 ── 2.5 ──）：这样 NPC 能看到角色这一轮刚发的私聊/动态/
        // 群聊，当轮就回应。角色这一轮看到的「镇上动静」用上一轮 NPC 的产出——和角色彼此错一
        // 轮接话是一致的模型。本轮 NPC 的产出存进 episode、并在下一轮被角色接住。
        const lastNpcScene = lastEpisodes[0]?.npcScene;
        const lastNpcHooks = lastEpisodes[0]?.npcHooks || [];

        // ── 1. 链式角色演绎（每角色一次独立调用，后者能"看到"前者的公开行为） ──
        const memberNames = members.map(m => m.name);
        const lastBeats = lastEpisodes[0]?.beats || [];
        const armedSeeds = (world.seeds || []).filter(seed => seed.status === 'armed');
        const episodeId = genId('we');
        const pendingIds = (done: WorldCharBeat[]) => {
            const ids = members.filter(m => !done.some(b => b.charId === m.id)).map(m => m.id);
            return ids.length > 0 ? ids : undefined;
        };
        let episode: WorldEpisode | undefined;
        let beats: WorldCharBeat[] = [];
        // sim 模式不进记忆/聊天——演绎攒在家园里，靠每 20 天的结卷总结沉淀
        let entersMemory = false;
        let firstFailure: { error: unknown } | undefined;
        // 服务商一直忙时停下：没演到的人记为待补，NPC 和结卷也不再请求，已演完的照常保存
        let halted = false;
        /** 先报正在演谁，再发请求：done 是已演完的人数。 */
        const report = (stage: 'char' | 'npc', done: number, char?: CharacterProfile) => {
            running.set(worldId, { done, total: members.length, charName: char?.name });
            gen?.progress(char ? `正在演绎 ${char.name} · ${done + 1} / ${members.length}` : '镇上的人正在接话');
            dispatch('world-beat-done', { worldId, stage, charId: char?.id, charName: char?.name, done, total: members.length });
        };
        for (let i = 0; i < members.length; i++) {
            const char = members[i];
            report('char', i, char);
            try {
                const others = memberNames.filter(n => n !== char.name);
                // 与彼方同款的名字加权召回：让向量记忆召回"我和这些人的关系"，
                // 而不是被世界观情景词淹没。query = 当前世界的其他角色。
                const recallQueryHint = others.length > 0
                    ? [
                        `此刻在「${world.name}」共同生活的人：${others.join('、')}。`,
                        `${others.join(' ')} ${others.join(' ')}`,
                        `我对${others.join('、')}的印象、我和${others.join('、')}之间的关系与过往。`,
                    ].join('\n')
                    : undefined;

                const historyMsgs = await loadCharacterContextMessages(char);
                const contextLimit = Math.max(1, historyMsgs.length);
                // 家园内角色的当前时间与日程日期都必须对齐同一把世界钟。
                const worldChar = alignCharToWorldClock(world, char);
                const payload = await buildChatRequestPayload({
                    scene: 'apps.worldHome',
                    char: worldChar, userProfile, groups, emojis: [], categories: [],
                    historyMsgs, contextLimit, realtimeConfig, recallQueryHint,
                    recallEntryPoint: 'world_home',
                    // 家园可配独立 API（可能不支持视觉，image_url 会 400）→ 历史图片压平成文本占位
                    stripImages: true,
                });
                const systemPrompt = payload.systemPrompt
                    + buildWorldSystemAddendum(world, char, userProfile?.name || '')
                    + await buildFullDayScheduleBlock(world, worldChar);
                const directive = (world.directives || []).find(d => d.charId === char.id);
                // sim 模式：喂回这名角色自己的单视角总结 + 本卷氛围（绝不喂全知 synopsis）
                const priorChapter = (world.timeMode === 'sim' && latestChapter)
                    ? {
                        atmosphere: latestChapter.atmosphere,
                        charPerspective: latestChapter.perspectives.find(p => p.charId === char.id)?.text,
                    }
                    : undefined;
                const exposed = exposedSeeds(world, char.id, char.name);
                const turn = buildWorldCharTurn({
                    world, char, members, storyTime, round, lastSummary,
                    npcScene: lastNpcScene, npcHooks: lastNpcHooks, beatsSoFar: beats,
                    recentPosts: collectRecentPosts(lastBeats, beats),
                    exposures: buildExposures(exposed, char.id),
                    directive: directive ? { impulseText: directive.impulseText, text: directive.text } : undefined,
                    priorChapter,
                    userName: userProfile?.name || '',
                }) + buildOwnWorldHistory(world, lastEpisodes, char.id);

                const data = await safeFetchJson(`${baseUrl}/chat/completions`, {
                    method: 'POST', signal: gen?.signal,
                    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${api.apiKey || 'sk-none'}` },
                    body: JSON.stringify(withReasoningEffort({
                        model: api.model,
                        messages: [{ role: 'system', content: systemPrompt }, ...payload.cleanedApiMessages, { role: 'user', content: turn }],
                        temperature: 0.9, stream: false, ...ownOutputLimit(api),
                    }, api)),
                }, 2, 0, { appName: '家园', charId: char.id, charName: char.name, purpose: `演绎 · ${world.name}` });
                const beat = parseCharBeat(requireReply(data), char, memberNames, world.npcs.map(n => n.name));
                // 落库前剔除和最近动态重复的 post（上一轮 + 本轮已演绎角色）
                dropDuplicatePosts(beat, collectRecentPosts(lastBeats, beats));
                gen?.signal?.throwIfAborted();
                const committed = await DB.commitWorldEpisode(worldId, episodeId, (latest, stored) => {
                    migrateWorldDaySegs(latest);
                    const relationshipsBefore = latest.relationships.map(r => ({ ...r }));
                    applyBeatToThreads(latest, beat, members, round, storyTime);
                    // 瞒下的事落进伏笔栏（pending，等用户点击引爆）
                    collectSeeds(latest, beat, round, storyTime);
                    applyRelationshipDeltas(latest, [beat], members);
                    resolveSeeds(latest, exposed);
                    if (directive) latest.directives = (latest.directives || []).filter(d => d.id !== directive.id);
                    latest.storyClock = Math.max(latest.storyClock, round);
                    // real 模式：把世界的「现实段」推进到这次演的那一段
                    if (!stored && realTarget) latest.realClock = realTarget;
                    latest.updatedAt = Date.now();
                    const done = [...(stored?.beats || []), beat];
                    return {
                        ...stored,
                        id: episodeId, worldId, round, storyTime, trigger,
                        beats: done,
                        failedCharIds: pendingIds(done),
                        // 本人的旧关系取这一拍写入前的值，等待期间手动改过的好感不会在重演时被退回去
                        relationshipsBefore: stored?.relationshipsBefore
                            ? [...stored.relationshipsBefore.filter(r => r.fromId !== char.id), ...relationshipsBefore.filter(r => r.fromId === char.id)]
                            : relationshipsBefore,
                        summary: buildSummary(storyTime, done, []),
                        createdAt: Date.now(),
                    };
                });
                if (!committed) return { ok: false, reason: 'no-world' };
                episode = committed.episode;
                beats = episode.beats;
                // 该角色发出的私聊/群聊已落线程——后面还没演绎的角色这一轮就能收到并回应
                world.threads = committed.world.threads;
                entersMemory = world.timeMode !== 'sim' && committed.world.injectToChat !== false;
                if (entersMemory) {
                    try {
                        await injectWorldCard(world, beat, round, storyTime);
                    } catch (e) {
                        console.error(`[WorldHome] card inject failed for ${char.id}:`, e);
                    }
                }
            } catch (e) {
                // 停止：停在这名角色，已演完的保留，没演到的人与没演出来的一样待补
                if (gen?.signal.aborted) return { ok: false, reason: 'stopped', episode };
                // 单个角色失败不拖垮整轮——这半天 ta 只是没什么动静
                if (!gen) console.error(`[WorldHome] beat failed for ${char.id}:`, e);
                // 第一条由发起处显示并记日志，其余的在这里记
                else if (firstFailure) logShownInPlace(`[WorldHome] beat failed for ${char.id}`, e);
                firstFailure ??= { error: e };
                if (isStillBusy(e)) { halted = true; break; }
            }
        }

        if (!episode) return { ok: false, reason: 'all-beats-failed', error: firstFailure?.error };

        // ── 2.5 NPC 世界引擎（角色之后跑）：回应本轮角色发来的私聊、给本轮动态点赞/评论、群里冒泡 ──
        let npcParsed: ReturnType<typeof parseNpcScene> | undefined;
        let npcFailure: { error: unknown } | undefined;
        if (world.npcs.length > 0 && !halted) {
            report('npc', members.length);
            try {
                // 喂这一轮角色刚发的动态，让 NPC + 路人当轮就点赞评论
                const recentPostsForNpc = beats.flatMap(b =>
                    (b.phone?.posts || []).map((post, idx) => ({ ref: `${round}_${b.charId}_${idx}`, name: b.charName, post }))
                ).slice(0, 12);
                const npcData = await safeFetchJson(`${baseUrl}/chat/completions`, {
                    method: 'POST', signal: gen?.signal,
                    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${api.apiKey || 'sk-none'}` },
                    body: JSON.stringify({
                        model: api.model,
                        messages: [{ role: 'user', content: buildNpcTurn({ world, members, storyTime, lastSummary, chapterAtmosphere: latestChapter?.atmosphere, inboxes: npcInboxes(world), recentPosts: recentPostsForNpc }) }],
                        temperature: 0.9, stream: false, ...ownOutputLimit(api),
                    }),
                }, 2, 0, { appName: '家园', purpose: `NPC世界引擎 · ${world.name}` });
                npcParsed = parseNpcScene(requireReply(npcData));
                gen?.signal?.throwIfAborted();
            } catch (e) {
                if (gen?.signal.aborted) return { ok: false, reason: 'stopped', episode };
                npcFailure = { error: e };
                console.warn('[WorldHome] NPC engine failed:', e);
            }
        }

        // ── 3. 收尾落库：并入 NPC 的产出，补全梗概 ──
        const finished = await DB.commitWorldEpisode(worldId, episodeId, (latest, stored) => {
            if (!stored) return null;
            if (npcParsed) {
                // 群聊冒泡 + 回复成员私信（落线程，角色下一轮接住）
                applyNpcGroupLines(latest, npcParsed.groupLines, round, storyTime);
                applyNpcDms(latest, npcParsed.dms, members, round, storyTime);
                // 动态的点赞/评论（NPC + 路人）回填
                if (npcParsed.feedReactions.length > 0) {
                    latest.feedReactions = { ...(latest.feedReactions || {}) };
                    for (const r of npcParsed.feedReactions) latest.feedReactions[r.ref] = { likes: r.likes, comments: r.comments };
                }
            }
            // 所有人都演完了，与在场角色无关的 armed 伏笔也到此为止；有人没演出来时留着，重演还能撞上
            if (!stored.failedCharIds) resolveSeeds(latest, armedSeeds);
            latest.updatedAt = Date.now();
            const npcHooks = npcParsed?.hooks || [];
            return {
                ...stored,
                npcScene: npcParsed?.scene || undefined,
                npcHooks: npcHooks.length > 0 ? npcHooks : undefined,
                summary: buildSummary(storyTime, stored.beats, npcHooks),
                createdAt: Date.now(),
            };
        });
        if (!finished) return { ok: false, reason: 'no-world' };
        episode = finished.episode;

        // ── 3.5 sim 模式：攒满 20 天结一卷（小说体总结 + 各角色单视角，归档原文） ──
        const chapterFailure = halted ? undefined : await closeDueChapter(finished.world, members, api, gen);

        // ── 4. 角色卡片已随每一拍注入各自的 1v1 聊天（sim 模式不进记忆，跳过） ──
        if (entersMemory) {
            // 记忆管线（fire-and-forget，逐角色）
            try {
                const mpEmb = memoryPalaceConfig?.embedding;
                const mpLLM = resolveAuxiliaryApi(memoryPalaceConfig?.lightLLM, apiConfig);
                if (mpEmb?.baseUrl && mpEmb?.apiKey && mpLLM.baseUrl) {
                    for (const beat of beats) {
                        const char = members.find(m => m.id === beat.charId);
                        if (!char?.memoryPalaceEnabled) continue;
                        const recentMsgs = await DB.getRecentMessagesByCharId(char.id, 50);
                        void processNewMessagesWithAutoArchive(recentMsgs, char.id, char.name, mpEmb as any, mpLLM as any, userProfile?.name || '', false).catch(() => {});
                    }
                }
            } catch { /* 记忆失败不影响主流程 */ }
        }

        dispatch('world-episode-done', { worldId: world.id, episodeId: episode.id, storyTime, round: episode.round });
        return {
            ok: true, episode,
            issue: firstFailure ? { kind: 'beats', ...firstFailure }
                : chapterFailure ? { kind: 'chapter', ...chapterFailure }
                : npcFailure ? { kind: 'npc', ...npcFailure } : undefined,
        };
    } catch (err) {
        if (!gen) console.error('[WorldHome] episode error:', err);
        return { ok: false, reason: gen?.signal.aborted ? 'stopped' : 'error', error: err };
    } finally {
        running.delete(worldId);
        dispatch('world-episode-end', { worldId });
    }
}

/**
 * 攒满的一卷写成总结并归档原文。没有该结的卷、已写成或已停止都返回 undefined；
 * 没写成返回原因：原文和进度不动，下一次观测或手动补写时再来。
 */
async function closeDueChapter(
    world: WorldProfile, members: CharacterProfile[], api: { baseUrl: string; apiKey: string; model: string } & OutputLimitSource, gen?: GenerationTurn,
): Promise<{ error: unknown } | undefined> {
    const toClock = dueChapterClock(world);
    if (toClock === null) return undefined;
    try {
        const fromClock = toClock - SIM_CHAPTER_CLOCKS;
        const index = toClock / SIM_CHAPTER_CLOCKS;
        // 拉取本卷窗口内的原文（round 落在 (fromClock, toClock]）
        const episodes = (await DB.getWorldEpisodes(world.id, Infinity)).filter(e => e.round > fromClock && e.round <= toClock);
        gen?.progress(`正在写第 ${index} 卷总结`);
        dispatch('world-chapter-start', { worldId: world.id, index });
        const chapter = await summarizeChapter({
            world, members, episodes, api, fromClock, toClock,
            fromLabel: worldTimeLabel(world, fromClock),
            toLabel: worldTimeLabel(world, Math.max(fromClock, toClock - 1)),
            index, prevSynopsis: world.chapters?.at(-1)?.synopsis, signal: gen?.signal,
        });
        gen?.signal?.throwIfAborted();
        await DB.updateWorld(world.id, latest => ({
            chapters: [...(latest.chapters || []), chapter],
            simSummarizedClock: toClock,
            // 归档后清空手机里属于这 20 天的私聊/群聊 + 动态互动（已卷进编年史）
            threads: latest.threads?.map(t => ({ ...t, messages: t.messages.filter(m => m.round > toClock) })),
            feedReactions: latest.feedReactions && Object.fromEntries(
                Object.entries(latest.feedReactions).filter(([k]) => (parseInt(k.split('_')[0], 10) || 0) > toClock)
            ),
            updatedAt: Date.now(),
        }));
        dispatch('world-chapter-done', { worldId: world.id, index, chapterId: chapter.id });
    } catch (error) {
        if (gen?.signal.aborted) return undefined;
        console.warn('[WorldHome] close-chapter failed:', error);
        return { error };
    }
    return undefined;
}

/** 单独补写没写成的那一卷总结，不推进剧情。 */
export async function retryWorldChapter(deps: Pick<WorldEpisodeDeps, 'world' | 'characters' | 'apiConfig' | 'gen'>): Promise<WorldEpisodeResult> {
    const worldId = deps.world.id;
    if (running.has(worldId)) return { ok: false, reason: 'busy' };
    running.set(worldId, { done: 0, total: 1 });
    try {
        const world = await DB.getWorld(worldId);
        if (!world) return { ok: false, reason: 'no-world' };
        const api = resolveWorldApi(world, deps.apiConfig);
        if (!api) return { ok: false, reason: 'no-api' };
        const members = world.memberIds.map(id => deps.characters.find(c => c.id === id)).filter(Boolean) as CharacterProfile[];
        const failure = await closeDueChapter(world, members, api, deps.gen);
        return failure ? { ok: true, issue: { kind: 'chapter', ...failure } } : { ok: true };
    } catch (error) {
        return { ok: false, reason: 'error', error };
    } finally {
        running.delete(worldId);
        dispatch('world-episode-end', { worldId });
    }
}

/**
 * 单个角色重 roll：只重演某一轮里某个角色这一拍（用于本轮该角色生成失败、或用户想换个写法）。
 * - direction：用户给的「大致重写方向」，没有就完全重写。
 * - 仅重演最新观测；撤销旧拍副作用，再原子替换剧情、线程、伏笔、关系及聊天卡片。
 */
export async function rerollWorldCharBeat(
    deps: WorldEpisodeDeps & { episodeId: string; charId: string; direction?: string },
): Promise<WorldEpisodeResult> {
    const { characters, apiConfig, userProfile, groups, realtimeConfig, episodeId, charId, direction, gen } = deps;
    const worldId = deps.world.id;
    if (running.has(worldId)) return { ok: false, reason: 'busy' };
    running.set(worldId, { done: 0, total: 1 });
    try {
        const storedWorld = await DB.getWorld(worldId);
        if (!storedWorld) return { ok: false, reason: 'no-world' };
        const world = structuredClone(storedWorld);
        const members = world.memberIds.map(id => characters.find(c => c.id === id)).filter(Boolean) as CharacterProfile[];
        const char = members.find(m => m.id === charId);
        if (!char) return { ok: false, reason: 'no-char' };
        const memberNames = members.map(m => m.name);
        const api = resolveWorldApi(world, apiConfig);
        if (!api) return { ok: false, reason: 'no-api' };
        const { baseUrl } = api;

        const episodes = await DB.getWorldEpisodes(world.id, 30);
        const episode = episodes.find(e => e.id === episodeId);
        if (!episode) return { ok: false, reason: 'no-episode' };
        if (episodes[0]?.id !== episode.id) return { ok: false, reason: 'not-latest' };
        if (world.timeMode === 'sim' && episode.round <= (world.simSummarizedClock || 0)) return { ok: false, reason: 'archived' };
        const baseline = structuredClone(world);
        if (!episode.relationshipsBefore) {
            for (const oldBeat of episode.beats) rollbackWorldBeat(baseline, episode, oldBeat.charId, members);
        }
        const relationshipsBefore = episode.relationshipsBefore || baseline.relationships.map(r => ({ ...r }));
        // 用旧发言后第一条保留消息作锚点，避免重演把发起方挪到回复方后面。
        const insertBefore = new Map<string, string>();
        for (const thread of world.threads || []) {
            const replaced = (m: (typeof thread.messages)[number]) =>
                m.fromId === charId && m.round === episode.round && m.storyTime === episode.storyTime;
            const first = thread.messages.findIndex(replaced);
            if (first < 0) continue;
            const next = thread.messages.slice(first + 1).find(m => !replaced(m));
            if (next) insertBefore.set(thread.id, next.id);
        }
        rollbackWorldBeat(world, episode, charId, members);

        dispatch('world-episode-start', { worldId: world.id, worldName: world.name, storyTime: episode.storyTime, total: 1 });
        running.set(worldId, { done: 0, total: 1, charName: char.name });
        dispatch('world-beat-done', { worldId: world.id, stage: 'char', charId, charName: char.name, done: 0, total: 1 });
        const previousEpisodes = episodes.slice(1);
        const prevEp = previousEpisodes[0];
        const otherBeats = episode.beats.filter(b => b.charId !== charId);
        const others = memberNames.filter(n => n !== char.name);
        const recallQueryHint = others.length > 0
            ? `此刻在「${world.name}」共同生活的人：${others.join('、')}。\n我对${others.join('、')}的印象、我和${others.join('、')}之间的关系与过往。`
            : undefined;
        const historyMsgs = (await loadCharacterContextMessages(char)).filter(m => {
            const meta = m.metadata as WorldCardMeta | undefined;
            return !(meta?.worldId === world.id && meta.round === episode.round && meta.storyTime === episode.storyTime);
        });
        const contextLimit = Math.max(1, historyMsgs.length);
        const worldChar = alignCharToWorldClock(world, char);
        const payload = await buildChatRequestPayload({
            scene: 'apps.worldHome',
            char: worldChar, userProfile, groups, emojis: [], categories: [],
            historyMsgs, contextLimit, realtimeConfig, recallQueryHint,
            recallEntryPoint: 'world_home',
            // 同上：独立 API 可能不支持视觉 → 历史图片压平成文本占位
            stripImages: true,
        });
        const systemPrompt = payload.systemPrompt
            + buildWorldSystemAddendum(world, char, userProfile?.name || '')
            + await buildFullDayScheduleBlock(world, worldChar);
        const latestChapter = (world.chapters || [])[(world.chapters?.length || 0) - 1];
        const priorChapter = (world.timeMode === 'sim' && latestChapter)
            ? { atmosphere: latestChapter.atmosphere, charPerspective: latestChapter.perspectives.find(p => p.charId === char.id)?.text }
            : undefined;
        // 上次没演出来：心声和点燃的伏笔还在等着，这次带上并消费。已演过的一拍，新传的心声留给下一轮。
        const oldBeat = episode.beats.find(b => b.charId === charId);
        const directive = oldBeat ? undefined : (world.directives || []).find(d => d.charId === charId);
        const exposed = exposedSeeds(world, char.id, char.name);
        let turn = buildWorldCharTurn({
            world, char, members, storyTime: episode.storyTime, round: episode.round, lastSummary: prevEp?.summary,
            npcScene: episode.npcScene, npcHooks: episode.npcHooks, beatsSoFar: otherBeats,
            recentPosts: collectRecentPosts(prevEp?.beats || [], otherBeats),
            exposures: buildExposures(exposed, char.id),
            directive: directive ? { impulseText: directive.impulseText, text: directive.text } : undefined,
            priorChapter, userName: userProfile?.name || '',
        }) + buildOwnWorldHistory(world, previousEpisodes, char.id);
        turn += '\n\n本轮正在重演：这一时段你原来的剧情、备忘和发言已作废，不得把旧版本当作已经发生的经历；以此前有效纪事和本次重写方向继续。';
        if (direction && direction.trim()) {
            turn += `\n\n## 重写方向（用户希望这次往这个方向重演，请据此给出全新的一拍）\n${direction.trim()}`;
        }
        const data = await safeFetchJson(`${baseUrl}/chat/completions`, {
            method: 'POST', signal: gen?.signal,
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${api.apiKey || 'sk-none'}` },
            body: JSON.stringify(withReasoningEffort({
                model: api.model,
                messages: [{ role: 'system', content: systemPrompt }, ...payload.cleanedApiMessages, { role: 'user', content: turn }],
                temperature: 0.95, stream: false, ...ownOutputLimit(api),
            }, api)),
        }, 2, 0, { appName: '家园', charId: char.id, charName: char.name, purpose: `重演 · ${world.name}` });
        const beat = parseCharBeat(requireReply(data), char, memberNames, world.npcs.map(n => n.name));
        // 重演这一拍同样剔除和最近动态重复的 post
        dropDuplicatePosts(beat, collectRecentPosts(prevEp?.beats || [], otherBeats));

        const newBeats = oldBeat ? episode.beats.map(b => b.charId === charId ? beat : b) : [...episode.beats, beat];
        const stillFailed = (episode.failedCharIds || []).filter(id => id !== charId);
        const updatedEp: WorldEpisode = {
            ...episode,
            relationshipsBefore,
            beats: newBeats,
            failedCharIds: stillFailed.length > 0 ? stillFailed : undefined,
            summary: buildSummary(episode.storyTime, newBeats, episode.npcHooks || []),
        };

        // 重演会换掉这一拍的动态，但点赞/评论按 `round_charId_idx` 关联——不清掉旧反应，
        // 上一次的评论就会原样挂到新动态上（评论对不上号）。这里把这名角色这一轮的反应全抹掉；
        // 重演不再跑 NPC 引擎，新动态先没有互动也好过挂错评论。
        if (world.feedReactions) {
            const prefix = `${episode.round}_${charId}_`;
            const kept = Object.fromEntries(Object.entries(world.feedReactions).filter(([k]) => !k.startsWith(prefix)));
            if (Object.keys(kept).length !== Object.keys(world.feedReactions).length) {
                world.feedReactions = kept;
            }
        }

        applyBeatToThreads(world, beat, members, episode.round, episode.storyTime, insertBefore);
        if (!oldBeat) resolveSeeds(world, exposed);
        collectSeeds(world, beat, episode.round, episode.storyTime);
        applyRelationshipDeltas(world, [beat], members);
        const charExists = !!await DB.getCharacter(charId);
        gen?.commit();
        await DB.replaceWorldBeat(world, updatedEp, charId, {
            content: buildCardContent(world, episode.storyTime, beat),
            metadata: buildWorldCardMeta(world, beat, episode.round, episode.storyTime),
            insertIfMissing: charExists && world.timeMode !== 'sim' && world.injectToChat !== false,
        }, storedWorld, episode, directive?.id);
        dispatch('world-episode-done', { worldId: world.id, episodeId: updatedEp.id, storyTime: episode.storyTime, round: episode.round });
        return { ok: true, episode: updatedEp };
    } catch (err) {
        if (!gen) console.error('[WorldHome] reroll error:', err);
        return { ok: false, reason: gen?.signal.aborted ? 'stopped' : 'error', error: err };
    } finally {
        running.delete(worldId);
        dispatch('world-episode-end', { worldId });
    }
}
