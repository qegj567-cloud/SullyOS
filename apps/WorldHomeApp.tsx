/**
 * 「家园」—— 同世界观多角色共同生活的大世界。
 *
 * 三个视图：
 *   - list：世界列表 + 新建
 *   - edit：世界编辑器（世界观/模式/成员/居住安排/NPC/关系/离线 tick/API 覆盖）
 *   - world：大世界主视图（观测推进、拜访各家、关系条、NPC 动静、时间线）
 *
 * 视觉：游戏化——天空随剧情时间昼夜切换（白天暖阳/夜晚星空），小屋是带屋顶的
 * 村庄卡片，角色手机用真手机壳弹窗呈现（动态=信息流、私信=聊天气泡）。
 *
 * 演绎引擎跑在 OSContext 全局（WorldScheduler.onTrigger → runWorldEpisode），
 * 本组件只负责触发与观察——用户点完"观测"就算切去和别人私聊，演绎照样完成。
 */
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useOS } from '../context/OSContext';
import {
    Plus, GearSix, Trash, House, UsersThree,
    CaretRight, CaretDown, Sparkle, MapPin, DeviceMobile, X,
    MoonStars, SunHorizon, Heart, ChatCircleDots, Article, WifiHigh, BatteryFull, CellSignalFull,
    Lightning, NotePencil, PaperPlaneTilt, EyeSlash,
} from '@phosphor-icons/react';
import { DB } from '../utils/db';
import { getChibi } from '../utils/vrWorld/chibi';
import TokenImg from '../components/os/TokenImg';
import { WorldScheduler, toTickEntries } from '../utils/worldHome/scheduler';
import { getWorldProgress, isWorldRunning, injectWorldCard, mergeRelationshipEdits, retryWorldChapter } from '../utils/worldHome/engine';
import { worldTimeLabel, worldTzLabel, isNightWorld, houseOf, NARRATIVE_STYLES, buildNpcRollPrompt, parseRolledNpcs, realObserveTarget, clampRealClockToNow, migrateWorldDaySegs, SEGMENTS_PER_DAY } from '../utils/worldHome/prompts';
import { COMMON_TIMEZONES } from '../utils/timezone';
import { chapterDays, dueChapterClock, SIM_CHAPTER_DAYS, SIM_CHAPTER_CLOCKS } from '../utils/worldHome/chapters';
import { getWorldRetry, setWorldRetry, throwWorldIssue, WORLD_KEY_PREFIX, worldRunKey } from '../utils/worldHome/worldRuns';
import { generationText, useGeneration, useGenerationsSettled } from '../hooks/useGeneration';
import GenerationStatus from '../components/os/GenerationStatus';
import { dmThreadsOf, groupThreadOf } from '../utils/worldHome/threads';
import { safeFetchJson, extractContent } from '../utils/safeApi';
import { WORLD_API_KEY, WORLD_CUSTOM_STYLE_KEY } from '../utils/worldHome/localBackup';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL } from '../components/character/CharacterGroupFilter';
import { trackEvent } from '../utils/analytics';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import Switch from '../components/os/Switch';
import BackButton from '../components/os/BackButton';
import { useLocalBackHandler } from '../hooks/useLocalBackHandler';
import ApiSlotEditor from '../components/settings/ApiSlotEditor';
import { isBlankApiSlot, resolveAuxiliaryApi } from '../utils/apiSlots';
import { pickDialogueApi } from '../utils/characterApi';
import type { WorldProfile, WorldEpisode, WorldHomeMode, WorldTimeMode, WorldHouse, WorldThread, WorldChatMessage, WorldNarrativeStyle, CharacterProfile, WorldCharBeat, APIConfig, ApiPreset, DialogueApiConfig } from '../types';

/**
 * 家园里「生成内容」的可编辑/删除目标（手机里的动态/备忘/聊天）。
 * newText=null 表示删除；否则替换文本。
 *  - post/memo 落在 episode.beats[charId] 上（按 round 定位 episode）
 *  - msg 落在 world.threads[threadId].messages 上（按 msgId 定位）
 */
type WHEditTarget =
    | { type: 'post'; round: number; charId: string; idx: number }
    | { type: 'memo'; round: number; charId: string; idx: number }
    | { type: 'msg'; threadId: string; msgId: string }
    | { type: 'comment'; key: string; idx: number };

/** 自定义文风的本地收藏 / 家园全局 API 的 localStorage key —— 与备份工具共用同一组，避免漂移。 */
const CUSTOM_STYLE_KEY = WORLD_CUSTOM_STYLE_KEY;
const loadSavedStyles = (): string[] => {
    try { const s = localStorage.getItem(CUSTOM_STYLE_KEY); return s ? JSON.parse(s) : []; } catch { return []; }
};
const persistSavedStyles = (list: string[]) => {
    try { localStorage.setItem(CUSTOM_STYLE_KEY, JSON.stringify(list.slice(0, 12))); } catch { /* ignore */ }
};

/** 家园全局 API（所有世界共用一份；不设=跟随全局聊天默认）。存 localStorage，保留完整槽位与 presetId。 */
const loadWorldApi = (): DialogueApiConfig | null => {
    try {
        const s = localStorage.getItem(WORLD_API_KEY);
        const c = s ? (JSON.parse(s) as Partial<DialogueApiConfig>) : null;
        return c && !isBlankApiSlot(c) ? pickDialogueApi(c as DialogueApiConfig) : null;
    } catch { return null; }
};
const persistWorldApi = (cfg: DialogueApiConfig | null) => {
    try {
        if (cfg && !isBlankApiSlot(cfg)) localStorage.setItem(WORLD_API_KEY, JSON.stringify(pickDialogueApi(cfg)));
        else localStorage.removeItem(WORLD_API_KEY);
    } catch { /* ignore */ }
};

/** 家园全局 API 设置弹窗（所有世界共用）。 */
const WorldApiSettings: React.FC<{
    apiConfig: APIConfig;
    apiPresets: ApiPreset[];
    current: DialogueApiConfig | null;
    onChoose: (cfg: DialogueApiConfig | null) => void;
    onClose: () => void;
}> = ({ current, onChoose, onClose }) => {
    useLocalBackHandler(() => {
        onClose();
        return true;
    }, 80);

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={onClose}>
            <div className="w-full max-w-md bg-[#f6f2fb] rounded-3xl p-4 max-h-[82%] overflow-y-auto no-scrollbar shadow-2xl" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-3">
                    <h3 className="text-[15px] font-black text-slate-800 font-serif">家园 · API</h3>
                    <button onClick={onClose} aria-label="关闭" className="relative before:absolute before:-inset-1.5 before:content-[''] p-1.5 rounded-full hover:bg-black/5"><X size={16} weight="bold" className="text-slate-500" /></button>
                </div>
                <div className="bg-white rounded-2xl p-4 shadow-sm border border-violet-100">
                    <ApiSlotEditor
                        slotName="家园"
                        value={current}
                        onCommit={(next) => onChoose(next ?? null)}
                        followButtonLabel="跟随全局默认"
                        helperText="家园演绎调用较多，可在此为所有世界指定独立预设或自定义接口；未设置则跟随全局主对话 API。"
                        meta={{ appId: 'world_home', appName: '家园' }}
                    />
                </div>
            </div>
        </div>
    );
};

const genId = (p: string) => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

const MODE_INFO: Record<WorldHomeMode, { name: string; short: string; desc: string; badge: string }> = {
    light: { name: '轻度 · 以你为主', short: '以你为主', desc: '只是观察角色生活的一个切面。世界里 TA 依旧以你为最重要的人——和聊天里完全一致。', badge: 'bg-sky-400/90 text-sky-950' },
    medium: { name: '中度 · 你是一份子', short: '你是一份子', desc: '你是这个世界的普通一员，存在但不特殊，角色不围着你转。', badge: 'bg-amber-400/90 text-amber-950' },
    heavy: { name: '重度 · 无你世界', short: '无你世界', desc: '你不存在（或只是透明的幽灵）。角色之间自行生活，演绎中完全无视你。', badge: 'bg-rose-400/90 text-rose-950' },
};

const TIME_MODE_INFO: Record<WorldTimeMode, { name: string; short: string; desc: string; hint: string; badge: string }> = {
    real: {
        name: '真实时间', short: '真实时间',
        desc: '早/中/晚/凌晨跟着现实时钟走，演绎写回各角色的聊天与记忆，和你平时的聊天连成一体。',
        hint: '适合「真实系角色」——只能补当天错过的段，过了今天就补不回来；卡片自然不会刷屏。',
        badge: 'bg-emerald-400/90 text-emerald-950',
    },
    sim: {
        name: '模拟时间', short: '模拟时间',
        desc: '自定义起始日期，演绎不进记忆、留在家园里。每 20 天自动结一卷小说体总结并归档原文。',
        hint: '适合给 OC 们开小剧场图一乐——攒一段时间回来读一卷「这些天发生了什么」。',
        badge: 'bg-violet-400/90 text-violet-950',
    },
};

/** 全局动画 keyframes（云朵漂浮 / 星星闪烁 / 微光扫过）。 */
const GameStyles: React.FC = () => (
    <style>{`
        @keyframes wh-drift { 0% { transform: translateX(0); } 50% { transform: translateX(14px); } 100% { transform: translateX(0); } }
        @keyframes wh-twinkle { 0%, 100% { opacity: .9; } 50% { opacity: .25; } }
        @keyframes wh-bob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
        @keyframes wh-sheen { 0% { transform: translateX(-150%) skewX(-20deg); } 100% { transform: translateX(250%) skewX(-20deg); } }
        .wh-sheen::after { content: ''; position: absolute; top: 0; bottom: 0; width: 40%;
            background: linear-gradient(90deg, transparent, rgba(255,255,255,.35), transparent);
            animation: wh-sheen 2.8s ease-in-out infinite; }
    `}</style>
);

/** 夜空星星（纯 CSS，多层 radial-gradient）。 */
const starsBg = `radial-gradient(1.5px 1.5px at 12% 28%, #fff, transparent),
radial-gradient(1px 1px at 28% 62%, #ffeebb, transparent),
radial-gradient(1.5px 1.5px at 44% 18%, #fff, transparent),
radial-gradient(1px 1px at 58% 48%, #cfe2ff, transparent),
radial-gradient(2px 2px at 72% 24%, #fff, transparent),
radial-gradient(1px 1px at 84% 56%, #ffeebb, transparent),
radial-gradient(1.5px 1.5px at 92% 32%, #fff, transparent)`;

/** Q版小人（彼方捏人系统的 chibi，兜底头像）。 */
const ChibiFigure: React.FC<{ char: CharacterProfile; size?: number; bob?: boolean }> = ({ char, size = 56, bob }) => {
    const c = getChibi(char);
    if (!c.img) {
        return <div className="rounded-full bg-emerald-200/60 flex items-center justify-center text-emerald-800 font-bold" style={{ width: size, height: size }}>{char.name.slice(0, 1)}</div>;
    }
    return (
        <div className="flex flex-col items-center" style={{ width: size, animation: bob ? 'wh-bob 2.6s ease-in-out infinite' : undefined }}>
            <TokenImg
                value={c.img}
                alt={char.name}
                className={c.isFallback ? 'rounded-full object-cover' : 'object-contain'}
                style={{
                    width: size, height: size,
                    transform: `${c.flip ? 'scaleX(-1) ' : ''}scale(${c.isFallback ? 1 : c.scale})`,
                    transformOrigin: 'bottom center',
                    filter: 'drop-shadow(0 5px 6px rgba(0,0,0,.30))',
                }}
                draggable={false}
            />
        </div>
    );
};

// ============================================================
// 真手机弹窗：角色的手机（持久的——动态是历史信息流，私信/群聊是
// 跨轮累积的真实会话：A 发的和 B 的回应交替出现）
// ============================================================

/** 会话气泡流：自己右绿、对方左白带头像，剧情时间变化处插分隔条。点按某条气泡可编辑/删除。 */
const ThreadBubbles: React.FC<{
    thread: WorldThread;
    selfId: string;
    members: CharacterProfile[];
    npcs: WorldProfile['npcs'];
    showNames?: boolean;
    onPick?: (m: WorldChatMessage) => void;
}> = ({ thread, selfId, members, npcs, showNames, onPick }) => {
    const avatarOf = (id: string) => members.find(m => m.id === id)?.avatar;
    const emojiOf = (id: string) => npcs.find(n => n.id === id)?.emoji || '🙂';
    const isNpc = (id: string) => npcs.some(n => n.id === id);
    const els: React.ReactNode[] = [];
    let lastTime = '';
    thread.messages.forEach(m => {
        if (m.storyTime !== lastTime) {
            lastTime = m.storyTime;
            els.push(
                <div key={`div_${m.id}`} className="flex items-center gap-2 py-1">
                    <div className="flex-1 h-px bg-white/10" />
                    <span className="text-[10px] text-white/65 font-bold tracking-wider">{m.storyTime}</span>
                    <div className="flex-1 h-px bg-white/10" />
                </div>
            );
        }
        const mine = m.fromId === selfId;
        els.push(
            <div key={m.id} className={`flex items-end gap-1.5 ${mine ? 'justify-end' : 'justify-start'}`}>
                {!mine && (
                    avatarOf(m.fromId)
                        ? <TokenImg value={avatarOf(m.fromId)} className="w-[22px] h-[22px] rounded-full object-cover shrink-0" alt="" />
                        : <div className="w-[22px] h-[22px] rounded-full bg-white/15 flex items-center justify-center text-[11px] shrink-0">{isNpc(m.fromId) ? emojiOf(m.fromId) : m.fromName.slice(0, 1)}</div>
                )}
                <div className={`max-w-[78%] ${mine ? 'items-end' : 'items-start'} flex flex-col`}>
                    {!mine && showNames && <div className="text-[10px] text-white/70 font-bold mb-0.5 px-1">{m.fromName}{isNpc(m.fromId) ? ' · NPC' : ''}</div>}
                    <div role={onPick ? 'button' : undefined} onClick={onPick ? () => onPick(m) : undefined}
                        className={`px-2.5 py-1.5 text-xs leading-[1.5] shadow-sm ${onPick ? 'cursor-pointer active:opacity-80 transition-opacity' : ''} ${mine
                        ? 'rounded-2xl rounded-br-md bg-gradient-to-br from-emerald-400 to-emerald-500 text-white'
                        : 'rounded-2xl rounded-bl-md bg-white/95 text-slate-800'}`}>
                        {m.text}
                    </div>
                </div>
            </div>
        );
    });
    return <>{els}</>;
};

const PhoneModal: React.FC<{
    ownerId: string;
    world: WorldProfile;
    episodes: WorldEpisode[];
    members: CharacterProfile[];
    initialTab?: 'feed' | 'dm' | 'group' | 'memo';
    onClose: () => void;
    /** 编辑/删除生成内容（动态/备忘/聊天）；newText=null 表示删除 */
    onEditContent?: (target: WHEditTarget, newText: string | null) => void | Promise<void>;
}> = ({ ownerId, world, episodes, members, initialTab, onClose, onEditContent }) => {
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    const [tab, setTab] = useState<'feed' | 'dm' | 'group' | 'memo'>(initialTab || 'feed');
    const owner = members.find(m => m.id === ownerId);
    const ownerName = owner?.name || '?';
    const avatar = owner?.avatar;
    const dmThreads = dmThreadsOf(world, ownerId);
    const [dmOpenId, setDmOpenId] = useState<string | null>(null); // null = 看联系人列表；非空 = 进了某条会话
    const group = groupThreadOf(world);
    const latestBeat = episodes[0]?.beats.find(b => b.charId === ownerId);
    const nameById = (id: string) => members.find(m => m.id === id)?.name || world.npcs.find(n => n.id === id)?.name || '?';
    const avatarById = (id: string) => members.find(m => m.id === id)?.avatar;

    // 归档线：sim 模式结卷后，被卷进编年史的轮次（round ≤ 此值）不再在手机里展示
    const archivedClock = world.simSummarizedClock || 0;
    const archivedDays = Math.floor(archivedClock / 3);

    // 动态：跨轮聚合该角色发过的 posts（新的在上；归档的不再显示）。key 用于关联点赞/评论；round+idx 用于编辑/删除。
    const feed = useMemo(() => {
        const out: { storyTime: string; location: string; post: string; round: number; idx: number; key: string }[] = [];
        for (const ep of episodes) {
            if (ep.round <= archivedClock) continue;
            const b = ep.beats.find(x => x.charId === ownerId);
            (b?.phone?.posts || []).forEach((p, idx) => out.push({ storyTime: ep.storyTime, location: b!.location, post: p, round: ep.round, idx, key: `${ep.round}_${ownerId}_${idx}` }));
        }
        return out;
    }, [episodes, ownerId, archivedClock]);

    // 备忘录：跨轮聚合（私人，只有屏幕外的玩家翻得到；归档的不再显示）。round+idx 用于编辑/删除。
    const memos = useMemo(() => {
        const out: { storyTime: string; text: string; round: number; idx: number }[] = [];
        for (const ep of episodes) {
            if (ep.round <= archivedClock) continue;
            const b = ep.beats.find(x => x.charId === ownerId);
            (b?.memo || []).forEach((m, idx) => out.push({ storyTime: ep.storyTime, text: m, round: ep.round, idx }));
        }
        return out;
    }, [episodes, ownerId, archivedClock]);

    const dmCount = dmThreads.reduce((s, t) => s + t.messages.length, 0);
    const activeDm = dmOpenId ? dmThreads.find(t => t.id === dmOpenId) : undefined;

    // 动态/备忘翻页（每页 8）；私聊折叠（默认只看最近 30 条）
    const PER = 8;
    const [feedPage, setFeedPage] = useState(0);
    const [memoPage, setMemoPage] = useState(0);
    const FOLD = 50; // 私聊/群聊超过这么多条就折叠，避免一次渲染太多卡顿
    const [dmExpanded, setDmExpanded] = useState(false);
    const [groupExpanded, setGroupExpanded] = useState(false);
    useEffect(() => { setDmExpanded(false); }, [dmOpenId]);

    // 聊天像真手机一样：进会话/切到群聊默认落到底部（最新消息），不必从头往下滑
    const scrollRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if ((tab === 'dm' && dmOpenId) || tab === 'group') {
            const el = scrollRef.current;
            if (el) requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
        }
    }, [tab, dmOpenId, dmExpanded, groupExpanded]);

    // 编辑/删除某条生成内容的弹层
    const [editing, setEditing] = useState<{ target: WHEditTarget; text: string; title: string; canDelete: boolean } | null>(null);
    const [confirmDel, setConfirmDel] = useState(false);
    useEffect(() => { setConfirmDel(false); }, [editing]);
    const submitEdit = async (newText: string | null) => {
        if (editing && onEditContent) {
            await onEditContent(editing.target, newText);
            trackEvent('编辑角色手机里的内容', { action: newText === null ? 'delete' : 'edit' });
        }
        setEditing(null);
    };

    // 把手机内容（动态）转发到「和 ta 的聊天」里
    const [sharedKeys, setSharedKeys] = useState<Set<string>>(new Set());
    const shareToChat = async (key: string, text: string) => {
        try {
            await DB.saveMessage({ charId: ownerId, role: 'assistant', type: 'text', content: `【家园 · ${world.name}】${ownerName} 发了条动态：\n${text}` });
            setSharedKeys(prev => new Set(prev).add(key));
            trackEvent('转发角色动态到聊天');
        } catch { /* ignore */ }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm" data-statusbar-tone="light" onClick={onClose}>
            <div className="relative" onClick={e => e.stopPropagation()}>
                {/* 手机壳 */}
                <div className="w-[min(360px,92vw)] h-[min(760px,86vh)] short:h-[calc(var(--visual-viewport-height,100dvh)_-_1rem_-_var(--safe-bottom,0px))] rounded-[2.6rem] bg-gradient-to-b from-zinc-800 to-zinc-950 p-[7px] shadow-[0_24px_60px_rgba(0,0,0,.6),inset_0_1px_1px_rgba(255,255,255,.18)]">
                    <div className="relative w-full h-full rounded-[2.15rem] overflow-hidden flex flex-col" style={{ background: 'linear-gradient(170deg,#101426 0%,#1b2138 60%,#232a47 100%)' }}>
                        {/* 灵动岛 */}
                        <div className="absolute top-2 left-1/2 -translate-x-1/2 w-20 h-[18px] rounded-full bg-black z-20" />
                        {/* 状态栏 */}
                        <div className="pt-2.5 pb-1 px-5 flex items-center justify-between text-[9px] text-white/80 font-semibold shrink-0">
                            <span>{worldTimeLabel(world)}</span>
                            <span className="flex items-center gap-1"><CellSignalFull size={10} weight="fill" /><WifiHigh size={10} weight="bold" /><BatteryFull size={12} weight="fill" /></span>
                        </div>
                        {/* 机主栏 */}
                        <div className="px-4 pt-2 pb-3 flex items-center gap-2.5 shrink-0">
                            {avatar
                                ? <TokenImg value={avatar} className="w-9 h-9 rounded-2xl object-cover ring-2 ring-white/20" alt="" />
                                : <div className="w-9 h-9 rounded-2xl bg-white/15 flex items-center justify-center text-white font-bold">{ownerName.slice(0, 1)}</div>}
                            <div className="min-w-0">
                                <div className="text-[13px] font-bold text-white truncate">{ownerName} 的手机</div>
                                <div className="text-[11px] text-white/70">{latestBeat ? `${latestBeat.location} · ${latestBeat.mood}` : `${world.name} 居民`}</div>
                            </div>
                            <button onClick={onClose} aria-label="关闭" className="relative before:absolute before:-inset-2 before:content-[''] ml-auto p-1.5 rounded-full bg-white/10 text-white/70 active:scale-90"><X size={13} weight="bold" /></button>
                        </div>
                        {/* Tab */}
                        <div className="px-3 flex gap-1 shrink-0">
                            {([['feed', '动态', Article, feed.length], ['dm', '私信', ChatCircleDots, dmCount], ['group', '群聊', UsersThree, group?.messages.length || 0], ['memo', '备忘', NotePencil, memos.length]] as const).map(([id, label, Icon, count]) => (
                                <button key={id} onClick={() => { setTab(id); trackEvent('切换角色手机分区', { tab: id }); }}
                                    className={`flex-1 py-1.5 rounded-xl text-xs font-bold flex items-center justify-center gap-0.5 transition-colors ${tab === id ? 'bg-white text-slate-900' : 'bg-white/10 text-white/75'}`}>
                                    <Icon size={11} weight="bold" />{label}
                                    <span className={`text-[10px] px-1 rounded-full ${tab === id ? 'bg-slate-900/10' : 'bg-white/10'}`}>{count}</span>
                                </button>
                            ))}
                        </div>
                        {/* 内容 */}
                        <div ref={scrollRef} className="flex-1 overflow-y-auto no-scrollbar px-3.5 py-3 space-y-2">
                            {tab === 'feed' && (
                                feed.length === 0
                                    ? <div className="text-center text-xs text-white/65 pt-16">还没发过动态{archivedDays > 0 ? `（更早 ${archivedDays} 天已归档进编年史）` : ''}</div>
                                    : (() => {
                                        const pages = Math.max(1, Math.ceil(feed.length / PER));
                                        const p = Math.min(feedPage, pages - 1);
                                        return (<>
                                            {p === 0 && archivedDays > 0 && <div className="text-center text-[11px] text-white/65 pb-1">更早 {archivedDays} 天已归档进编年史</div>}
                                            {feed.slice(p * PER, p * PER + PER).map((f, i) => (
                                                <div key={i} className="rounded-2xl bg-white/95 p-3 shadow-sm">
                                                    <div className="flex items-center gap-2">
                                                        {avatar
                                                            ? <TokenImg value={avatar} className="w-6 h-6 rounded-full object-cover" alt="" />
                                                            : <div className="w-6 h-6 rounded-full bg-slate-200 flex items-center justify-center text-[10px] font-bold text-slate-600">{ownerName.slice(0, 1)}</div>}
                                                        <div>
                                                            <div className="text-[11px] font-bold text-slate-800 leading-none">{ownerName}</div>
                                                            <div className="text-[11px] text-slate-500 mt-0.5">{f.storyTime} · 来自{f.location}</div>
                                                        </div>
                                                    </div>
                                                    <p className="text-xs leading-[1.6] text-slate-700 mt-2 whitespace-pre-wrap">{f.post}</p>
                                                    {(() => {
                                                        const rx = world.feedReactions?.[f.key];
                                                        const done = sharedKeys.has(f.key);
                                                        return (<>
                                                            <div className="mt-2 pt-1.5 border-t border-slate-100 flex items-center gap-3 text-slate-400">
                                                                <span className="flex items-center gap-0.5 text-[11px] text-slate-500"><Heart size={11} weight={rx?.likes ? 'fill' : 'regular'} className={rx?.likes ? 'text-rose-400' : ''} /> {rx?.likes || 0}</span>
                                                                <span className="flex items-center gap-0.5 text-[11px] text-slate-500"><ChatCircleDots size={11} /> {rx?.comments.length || 0}</span>
                                                                {onEditContent && (
                                                                    <button onClick={() => setEditing({ target: { type: 'post', round: f.round, charId: ownerId, idx: f.idx }, text: f.post, title: '编辑动态', canDelete: true })}
                                                                        className="relative before:absolute before:-inset-x-1.5 before:-inset-y-2.5 before:content-[''] flex items-center gap-0.5 text-xs font-bold text-slate-500 active:scale-95">
                                                                        <NotePencil size={11} />编辑
                                                                    </button>
                                                                )}
                                                                <button onClick={() => !done && shareToChat(f.key, f.post)} disabled={done}
                                                                    className={`relative before:absolute before:-inset-x-1.5 before:-inset-y-2.5 before:content-[''] ml-auto flex items-center gap-0.5 text-xs font-bold ${done ? 'text-emerald-700' : 'text-sky-700 active:scale-95'}`}>
                                                                    <PaperPlaneTilt size={11} weight={done ? 'fill' : 'regular'} />{done ? '已发到聊天' : '发到聊天'}
                                                                </button>
                                                            </div>
                                                            {rx && rx.comments.length > 0 && (
                                                                <div className="mt-1.5 rounded-lg bg-slate-50 px-2.5 py-0.5">
                                                                    {rx.comments.map((c, ci) => (
                                                                        <div key={ci} className="group flex items-center gap-1 min-h-9">
                                                                            <p className="flex-1 text-xs leading-snug text-slate-600"><span className="font-bold text-slate-700">{c.from}</span>：{c.text}</p>
                                                                            {onEditContent && (
                                                                                <button onClick={async () => {
                                                                                    const ok = await requestConfirm({
                                                                                        title: `删除 ${c.from} 的评论？`,
                                                                                        message: '删除后无法恢复。',
                                                                                        confirmText: '确认删除',
                                                                                        variant: 'danger',
                                                                                    });
                                                                                    if (ok) await onEditContent({ type: 'comment', key: f.key, idx: ci }, null);
                                                                                }}
                                                                                    className="self-stretch px-3.5 -mr-2.5 flex items-center shrink-0 mt-px text-slate-500 active:text-rose-500 active:scale-90 transition" title="删除此评论">
                                                                                    <X size={11} weight="bold" />
                                                                                </button>
                                                                            )}
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            )}
                                                        </>);
                                                    })()}
                                                </div>
                                            ))}
                                            {pages > 1 && (
                                                <div className="flex items-center justify-center gap-3 pt-1">
                                                    <button onClick={() => setFeedPage(Math.max(0, p - 1))} disabled={p === 0} className="text-xs font-bold px-2.5 py-1 rounded-full bg-white/10 text-white/70 disabled:opacity-30">上一页</button>
                                                    <span className="text-[11px] text-white/70 tabular-nums">{p + 1}/{pages}</span>
                                                    <button onClick={() => setFeedPage(Math.min(pages - 1, p + 1))} disabled={p >= pages - 1} className="text-xs font-bold px-2.5 py-1 rounded-full bg-white/10 text-white/70 disabled:opacity-30">下一页</button>
                                                </div>
                                            )}
                                        </>);
                                    })()
                            )}
                            {tab === 'dm' && (
                                dmThreads.length === 0
                                    ? <div className="text-center text-xs text-white/65 pt-16">私信里还没有会话</div>
                                    : activeDm
                                        ? (() => {
                                            // 进了某条会话：顶部「← 联系人名」，下面是聊天内容
                                            const otherId = activeDm.memberIds.find(id => id !== ownerId) || '';
                                            const otherName = nameById(otherId);
                                            const folded = !dmExpanded && activeDm.messages.length > FOLD;
                                            const shownThread = folded ? { ...activeDm, messages: activeDm.messages.slice(-FOLD) } : activeDm;
                                            return (
                                                <div className="space-y-1.5">
                                                    <div className="flex items-center justify-between mb-1">
                                                        <button onClick={() => setDmOpenId(null)} className="relative before:absolute before:-inset-x-2 before:-top-3 before:-bottom-2 before:content-[''] flex items-center gap-1 text-xs font-bold text-white/80 active:scale-95 transition-transform">
                                                            <CaretRight size={12} weight="bold" className="rotate-180" />{otherName}
                                                        </button>
                                                        {onEditContent && <span className="text-xs text-white/65">点按消息可编辑/删除</span>}
                                                    </div>
                                                    {folded && (
                                                        <button onClick={() => setDmExpanded(true)} className="w-full text-xs font-bold py-1.5 rounded-full bg-white/10 text-white/75 active:scale-95 transition-transform">
                                                            展开更早的 {activeDm.messages.length - FOLD} 条
                                                        </button>
                                                    )}
                                                    <ThreadBubbles thread={shownThread} selfId={ownerId} members={members} npcs={world.npcs}
                                                        onPick={onEditContent ? m => setEditing({ target: { type: 'msg', threadId: activeDm.id, msgId: m.id }, text: m.text, title: '编辑私信', canDelete: true }) : undefined} />
                                                </div>
                                            );
                                        })()
                                        : (
                                            // 联系人列表：每个聊过的人一行，点进去看会话
                                            <div className="space-y-1.5">
                                                {dmThreads.map(t => {
                                                    const otherId = t.memberIds.find(id => id !== ownerId) || '';
                                                    const otherName = nameById(otherId);
                                                    const av = avatarById(otherId);
                                                    const isNpc = world.npcs.some(n => n.id === otherId);
                                                    const last = t.messages[t.messages.length - 1];
                                                    return (
                                                        <button key={t.id} onClick={() => setDmOpenId(t.id)}
                                                            className="w-full flex items-center gap-2.5 rounded-2xl bg-white/95 px-3 py-2.5 text-left active:scale-[0.98] transition-transform">
                                                            {av
                                                                ? <TokenImg value={av} className="w-9 h-9 rounded-full object-cover shrink-0" alt="" />
                                                                : <div className="w-9 h-9 rounded-full bg-slate-200 flex items-center justify-center text-[14px] shrink-0">{isNpc ? (world.npcs.find(n => n.id === otherId)?.emoji || '🙂') : otherName.slice(0, 1)}</div>}
                                                            <div className="min-w-0 flex-1">
                                                                <div className="flex items-center gap-1.5">
                                                                    <span className="text-[12.5px] font-bold text-slate-800 truncate">{otherName}</span>
                                                                    {isNpc && <span className="text-[10px] font-bold px-1 rounded bg-slate-100 text-slate-600 shrink-0">NPC</span>}
                                                                </div>
                                                                {last && <div className="text-xs text-slate-500 truncate">{last.fromId === ownerId ? '我：' : ''}{last.text}</div>}
                                                            </div>
                                                            <span className="text-[11px] text-slate-500 shrink-0">{t.messages.length}</span>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        )
                            )}
                            {tab === 'group' && (
                                !group || group.messages.length === 0
                                    ? <div className="text-center text-xs text-white/65 pt-16">群里还没人说话</div>
                                    : (() => {
                                        const folded = !groupExpanded && group.messages.length > FOLD;
                                        const shownGroup = folded ? { ...group, messages: group.messages.slice(-FOLD) } : group;
                                        return (
                                            <div className="space-y-1.5">
                                                <div className="text-center text-xs text-white/65 font-bold pb-1">「{group.name}」 · {group.memberIds.length} 人{world.npcs.length > 0 ? ` + ${world.npcs.length} NPC` : ''}{onEditContent ? ' · 点按消息可编辑/删除' : ''}</div>
                                                {folded && (
                                                    <button onClick={() => setGroupExpanded(true)} className="w-full text-xs font-bold py-1.5 rounded-full bg-white/10 text-white/75 active:scale-95 transition-transform">
                                                        展开更早的 {group.messages.length - FOLD} 条
                                                    </button>
                                                )}
                                                <ThreadBubbles thread={shownGroup} selfId={ownerId} members={members} npcs={world.npcs} showNames
                                                    onPick={onEditContent ? m => setEditing({ target: { type: 'msg', threadId: group.id, msgId: m.id }, text: m.text, title: '编辑群消息', canDelete: true }) : undefined} />
                                            </div>
                                        );
                                    })()
                            )}
                            {tab === 'memo' && (
                                memos.length === 0
                                    ? <div className="text-center text-xs text-white/65 pt-16">备忘录是空的</div>
                                    : (() => {
                                        const pages = Math.max(1, Math.ceil(memos.length / PER));
                                        const p = Math.min(memoPage, pages - 1);
                                        return (<>
                                            {memos.slice(p * PER, p * PER + PER).map((m, i) => (
                                                <div key={i} className="rounded-xl bg-amber-50/95 border-l-4 border-amber-300 px-3 py-2 shadow-sm"
                                                    style={{ transform: `rotate(${i % 2 === 0 ? '-0.4' : '0.4'}deg)` }}>
                                                    <div className="flex items-center gap-1.5">
                                                        <div className="text-[11px] text-amber-700 font-bold">{m.storyTime}</div>
                                                        {onEditContent && (
                                                            <button onClick={() => setEditing({ target: { type: 'memo', round: m.round, charId: ownerId, idx: m.idx }, text: m.text, title: '编辑备忘', canDelete: true })}
                                                                className="relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] ml-auto flex items-center gap-0.5 text-xs font-bold text-amber-700 active:scale-95">
                                                                <NotePencil size={10} />编辑
                                                            </button>
                                                        )}
                                                    </div>
                                                    <p className="text-xs leading-[1.55] text-amber-950 mt-0.5 whitespace-pre-wrap">{m.text}</p>
                                                </div>
                                            ))}
                                            {pages > 1 && (
                                                <div className="flex items-center justify-center gap-3 pt-1">
                                                    <button onClick={() => setMemoPage(Math.max(0, p - 1))} disabled={p === 0} className="text-xs font-bold px-2.5 py-1 rounded-full bg-white/10 text-white/70 disabled:opacity-30">上一页</button>
                                                    <span className="text-[11px] text-white/70 tabular-nums">{p + 1}/{pages}</span>
                                                    <button onClick={() => setMemoPage(Math.min(pages - 1, p + 1))} disabled={p >= pages - 1} className="text-xs font-bold px-2.5 py-1 rounded-full bg-white/10 text-white/70 disabled:opacity-30">下一页</button>
                                                </div>
                                            )}
                                        </>);
                                    })()
                            )}
                        </div>
                        {/* home indicator */}
                        <div className="pb-2 pt-1 flex justify-center shrink-0"><div className="w-24 h-1 rounded-full bg-white/30" /></div>

                        {/* 编辑/删除生成内容的底部弹层 */}
                        {editing && (
                            <div className="absolute inset-0 z-30 flex items-end short-kb:block short-kb:overflow-y-auto bg-black/40 backdrop-blur-[2px]" onClick={() => setEditing(null)}>
                                <div className="w-full rounded-t-3xl bg-[#f7f3ea] p-4 shadow-2xl" onClick={e => e.stopPropagation()}>
                                    <div className="flex items-center justify-between mb-2">
                                        <h4 className="text-[13px] font-black text-stone-800">{editing.title}</h4>
                                        <button onClick={() => setEditing(null)} aria-label="关闭" className="relative before:absolute before:-inset-[9px] before:content-[''] p-1 rounded-full hover:bg-black/5"><X size={15} weight="bold" className="text-stone-500" /></button>
                                    </div>
                                    <textarea autoFocus value={editing.text} onChange={e => setEditing(ed => ed ? { ...ed, text: e.target.value } : ed)} rows={4}
                                        className="w-full px-3 py-2 rounded-xl bg-white border border-stone-200 text-[12.5px] leading-relaxed text-stone-800 focus:outline-none focus:border-amber-400 resize-none" />
                                    <div className="flex items-center gap-2 mt-3">
                                        {editing.canDelete && (
                                            confirmDel ? (
                                                <button onClick={() => submitEdit(null)} className="relative before:absolute before:-inset-y-[5px] before:inset-x-0 before:content-[''] flex items-center gap-1 px-3 py-2 rounded-xl bg-rose-500 text-white text-[12px] font-bold active:scale-95 transition-transform">
                                                    <Trash size={13} weight="bold" />确认删除
                                                </button>
                                            ) : (
                                                <button onClick={() => setConfirmDel(true)} className="relative before:absolute before:-inset-y-[5px] before:inset-x-0 before:content-[''] flex items-center gap-1 px-3 py-2 rounded-xl bg-white border border-rose-200 text-rose-600 text-[12px] font-bold active:scale-95 transition-transform">
                                                    <Trash size={13} weight="bold" />删除
                                                </button>
                                            )
                                        )}
                                        <button onClick={() => setEditing(null)} className="ml-auto px-3 py-2 rounded-xl bg-white border border-stone-200 text-stone-500 text-[12px] font-bold active:scale-95 transition-transform">取消</button>
                                        <button onClick={() => submitEdit(editing.text.trim())} disabled={!editing.text.trim()}
                                            className="px-4 py-2 rounded-xl bg-stone-900 text-white text-[12px] font-bold disabled:opacity-40 active:scale-95 transition-transform">保存</button>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
            <div style={{ display: 'contents' }} onClick={e => e.stopPropagation()}>{confirmDialog}</div>
        </div>
    );
};

// ============================================================
// 编辑器
// ============================================================
/** 生成好、还没并进草稿的 NPC：等待时离开编辑页，回来再并入。 */
const rolledNpcs = new Map<string, WorldProfile['npcs']>();

const WorldEditor: React.FC<{
    draft: WorldProfile;
    characters: CharacterProfile[];
    /** 已解析的家园 API（全局家园设置 ?? 全局聊天默认），AI roll NPC 用 */
    apiConfig: APIConfig;
    addToast: (m: string, t?: any) => void;
    onSave: (w: WorldProfile) => void;
    onCancel: () => void;
    onDelete?: () => void;
}> = ({ draft, characters, apiConfig, addToast, onSave, onCancel, onDelete }) => {
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    const [w, setW] = useState<WorldProfile>(draft);
    const upd = (updates: Partial<WorldProfile>) => setW(prev => ({ ...prev, ...updates }));
    // 「住进这个世界的角色」多选的分组筛选（只影响显示哪些可选项，已选成员不受影响）
    const { characterGroups } = useOS();
    const [memberGroupId, setMemberGroupId] = useState<string>(GROUP_FILTER_ALL);
    const members = useMemo(() => w.memberIds.map(id => characters.find(c => c.id === id)).filter(Boolean) as CharacterProfile[], [w.memberIds, characters]);

    // AI roll NPC
    const takeRolled = useCallback(() => {
        const fresh = rolledNpcs.get(draft.id);
        if (!fresh) return;
        rolledNpcs.delete(draft.id);
        // 等待期间 NPC 仍可增删改，并进当前的名单
        setW(prev => ({ ...prev, npcs: [...prev.npcs, ...fresh.filter(n => !prev.npcs.some(x => x.name === n.name))] }));
    }, [draft.id]);
    useEffect(takeRolled, [takeRolled]);
    const roll = useGeneration(`world:roll:${draft.id}`, { onSettled: takeRolled });
    const rollNpcs = async () => {
        const api = w.api?.baseUrl ? w.api : apiConfig;
        trackEvent('用 AI roll 出 NPC');
        const count = await roll.run('正在 roll NPC', async gen => {
            if (!api?.baseUrl) throw new Error('尚未配置可用的 API。请在家园 API 设置或系统设置中配置后重试。');
            const baseUrl = api.baseUrl.replace(/\/+$/, '');
            const data = await safeFetchJson(`${baseUrl}/chat/completions`, {
                method: 'POST', signal: gen.signal,
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${api.apiKey || 'sk-none'}` },
                body: JSON.stringify({
                    model: api.model,
                    messages: [{ role: 'user', content: buildNpcRollPrompt({
                        worldName: w.name || '这个世界',
                        worldview: w.worldview,
                        members: members.map(m => ({ name: m.name, persona: (m.description || m.systemPrompt || '').replace(/\s+/g, ' ').trim().slice(0, 200) })),
                        count: 3,
                        existingNames: w.npcs.map(n => n.name).filter(Boolean),
                    }) }],
                    temperature: 0.95, stream: false,
                }),
            }, 2, 0, { appName: '家园', purpose: `roll NPC · ${w.name || '新世界'}` });
            const rolled = parseRolledNpcs(extractContent(data), w.npcs.map(n => n.name));
            if (rolled.length === 0) throw new Error('这次没有 roll 出新的 NPC。请重试。');
            gen.commit();
            rolledNpcs.set(draft.id, rolled.map(n => ({ id: genId('npc'), name: n.name, persona: n.persona, emoji: n.emoji })));
            return rolled.length;
        });
        if (count) addToast(`roll 到 ${count} 个 NPC，可以再改`, 'success');
    };

    // 自定义文风收藏
    const [savedStyles, setSavedStyles] = useState<string[]>(loadSavedStyles);
    const saveCurrentStyle = () => {
        const txt = (w.narrativeStyleCustom || '').trim();
        if (!txt) return;
        const next = [txt, ...savedStyles.filter(s => s !== txt)].slice(0, 12);
        setSavedStyles(next); persistSavedStyles(next);
        addToast('文风已收藏，下次创建世界时可直接选用', 'success');
    };
    const removeSavedStyle = async (txt: string) => {
        const preview = txt.length > 24 ? `${txt.slice(0, 24)}…` : txt;
        const ok = await requestConfirm({
            title: '删除此收藏文风？',
            message: `「${preview}」将从常用文风中移除（不影响当前编辑区已填的文字）。`,
            confirmText: '确认删除',
            variant: 'danger',
        });
        if (!ok) return;
        const next = savedStyles.filter(s => s !== txt);
        setSavedStyles(next); persistSavedStyles(next);
    };

    const toggleMember = (id: string) => {
        if (w.memberIds.includes(id)) {
            upd({
                memberIds: w.memberIds.filter(m => m !== id),
                houses: w.houses.map(h => ({ ...h, residentIds: h.residentIds.filter(r => r !== id) })),
                relationships: w.relationships.filter(r => r.fromId !== id && r.toId !== id),
            });
        } else {
            upd({ memberIds: [...w.memberIds, id] });
        }
    };

    const toggleResident = (houseId: string, charId: string) => {
        upd({
            houses: w.houses.map(h => {
                if (h.id !== houseId) return { ...h, residentIds: h.residentIds.filter(r => r !== charId) };
                return h.residentIds.includes(charId)
                    ? { ...h, residentIds: h.residentIds.filter(r => r !== charId) }
                    : { ...h, residentIds: [...h.residentIds, charId] };
            }),
        });
    };

    // 成员两两关系（编辑用：每对展开成 A→B 和 B→A 两条有向边，可以不对等）
    const pairs = useMemo(() => {
        const out: { aId: string; bId: string; aName: string; bName: string }[] = [];
        for (let i = 0; i < members.length; i++) {
            for (let j = i + 1; j < members.length; j++) {
                out.push({ aId: members[i].id, bId: members[j].id, aName: members[i].name, bName: members[j].name });
            }
        }
        return out;
    }, [members]);

    const relOf = (fromId: string, toId: string) => w.relationships.find(r => r.fromId === fromId && r.toId === toId);
    const updRel = (fromId: string, toId: string, updates: { label?: string; value?: number }) => {
        const existing = relOf(fromId, toId);
        if (existing) {
            upd({ relationships: w.relationships.map(r => (r.fromId === fromId && r.toId === toId) ? { ...r, ...updates } : r) });
        } else {
            upd({ relationships: [...w.relationships, { fromId, toId, value: 0, ...updates }] });
        }
    };

    const inputCls = 'w-full px-3 py-2 rounded-xl bg-white/90 border border-stone-200 text-sm text-stone-800 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-200/50 transition-shadow';
    const sectionCls = 'bg-white/80 backdrop-blur rounded-2xl p-4 border border-stone-200/80 shadow-[0_2px_12px_rgba(60,50,30,.06)] space-y-2.5';
    const labelCls = 'text-xs font-black text-stone-500 uppercase';

    return (
        <div
            className="flex-1 overflow-y-auto no-scrollbar px-4 pt-3 space-y-3"
            style={{ paddingBottom: 'calc(7rem + var(--safe-bottom, 0px))', boxSizing: 'border-box' }}
        >
            <div className={sectionCls}>
                <div className={labelCls}>世界名字</div>
                <input className={inputCls} value={w.name} onChange={e => upd({ name: e.target.value })} placeholder="比如：栗子镇" />
                <div className={labelCls}>世界观（这个世界是什么样的、大家以什么身份生活）</div>
                <textarea className={`${inputCls} h-28 resize-none`} value={w.worldview} onChange={e => upd({ worldview: e.target.value })}
                    placeholder="一个海边小镇，大家是多年的老邻居。镇上有一家面包店和一座旧灯塔……" />
            </div>

            <div className={sectionCls}>
                <div className={labelCls}>时间模式（世界开始后不可改，先想清楚）{w.storyClock > 0 && <span className="ml-1 whitespace-nowrap text-stone-500 normal-case tracking-normal font-medium">· 已开始，锁定</span>}</div>
                {(Object.keys(TIME_MODE_INFO) as WorldTimeMode[]).map(tm => {
                    const on = (w.timeMode || 'real') === tm;
                    const locked = w.storyClock > 0;
                    return (
                        <button key={tm} disabled={locked && !on} onClick={() => {
                            if (locked) return;
                            if (tm === 'sim' && !w.simStartDate) {
                                const now = new Date();
                                upd({ timeMode: tm, simStartDate: { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() } });
                            } else {
                                upd({ timeMode: tm });
                            }
                            trackEvent('选择世界时间模式', { timeMode: tm });
                        }}
                            className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-all disabled:opacity-40 ${on ? 'bg-stone-900 border-stone-900 text-white shadow-lg' : 'bg-white border-stone-200 text-stone-700'}`}>
                            <div className="text-[12px] font-bold flex items-center gap-2">
                                {TIME_MODE_INFO[tm].name}
                                {on && <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-black ${TIME_MODE_INFO[tm].badge}`}>已选</span>}
                            </div>
                            <div className={`text-xs mt-0.5 leading-snug ${on ? 'text-white/70' : 'text-stone-500'}`}>{TIME_MODE_INFO[tm].desc}</div>
                            <div className={`text-xs mt-1 leading-snug ${on ? 'text-amber-200/90' : 'text-amber-700'}`}>💡 {TIME_MODE_INFO[tm].hint}</div>
                        </button>
                    );
                })}
                {(w.timeMode || 'real') === 'sim' && (
                    <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-2.5 space-y-2">
                        <div className="text-xs font-bold text-violet-700">起始日期（模拟时间从这天开始走）</div>
                        <div className="flex items-center gap-1.5">
                            <input type="number" min={1} className="w-[72px] px-2 py-1 rounded-lg bg-white border border-violet-200 text-[12px] text-center"
                                value={w.simStartDate?.year ?? new Date().getFullYear()}
                                onChange={e => upd({ simStartDate: { year: parseInt(e.target.value, 10) || 1, month: w.simStartDate?.month ?? 1, day: w.simStartDate?.day ?? 1 } })} />
                            <span className="text-[12px] text-violet-600">年</span>
                            <input type="number" min={1} max={12} className="w-[52px] px-2 py-1 rounded-lg bg-white border border-violet-200 text-[12px] text-center"
                                value={w.simStartDate?.month ?? 1}
                                onChange={e => upd({ simStartDate: { year: w.simStartDate?.year ?? new Date().getFullYear(), month: Math.min(12, Math.max(1, parseInt(e.target.value, 10) || 1)), day: w.simStartDate?.day ?? 1 } })} />
                            <span className="text-[12px] text-violet-600">月</span>
                            <input type="number" min={1} max={31} className="w-[52px] px-2 py-1 rounded-lg bg-white border border-violet-200 text-[12px] text-center"
                                value={w.simStartDate?.day ?? 1}
                                onChange={e => upd({ simStartDate: { year: w.simStartDate?.year ?? new Date().getFullYear(), month: w.simStartDate?.month ?? 1, day: Math.min(31, Math.max(1, parseInt(e.target.value, 10) || 1)) } })} />
                            <span className="text-[12px] text-violet-600">日</span>
                        </div>
                        <div className="text-xs text-violet-700 leading-snug">每 {SIM_CHAPTER_DAYS} 天（{SIM_CHAPTER_CLOCKS} 次观测）自动结一卷：生成小说体总结 + 每个角色单方面视角，归档原文。不写入聊天与记忆。</div>
                    </div>
                )}
                {(w.timeMode || 'real') === 'real' && (
                    <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-2.5 space-y-2">
                        <div className="text-xs font-bold text-sky-700">世界所在时区（随时可改）</div>
                        <select className={inputCls} value={w.timezone || ''}
                            onChange={e => {
                                const tz = e.target.value || undefined;
                                const patch: Partial<WorldProfile> = { timezone: tz };
                                // 往西换时区会让世界的「现在」倒退，旧时钟落在未来 → 观测一路判"已追上现实"
                                // 直接卡死。这里顺手把时钟压回当下那一段。
                                const probe: WorldProfile = { ...w, timezone: tz };
                                if (clampRealClockToNow(probe)) patch.realClock = probe.realClock;
                                upd(patch);
                            }}>
                            <option value="">跟随本机时间（默认）</option>
                            {COMMON_TIMEZONES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                        </select>
                        <div className="text-xs text-sky-700 leading-snug">
                            每个世界使用统一时间：设置后，早/中/晚/凌晨的时段判定、离线运转的触发时刻，以及<b>每个成员</b>的「当前时间」均以此时区为准。
                            此设置会<b>覆盖</b>成员在「神经链接」中的自定义时区，以避免世界时间与角色时间冲突。
                        </div>
                    </div>
                )}
            </div>

            <div className={sectionCls}>
                <div className={labelCls}>模式（你在这个世界里的存在感）</div>
                {(Object.keys(MODE_INFO) as WorldHomeMode[]).map(m => (
                    <button key={m} onClick={() => { upd({ mode: m }); trackEvent('选择世界存在感模式', { mode: m }); }}
                        className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-all ${w.mode === m ? 'bg-stone-900 border-stone-900 text-white shadow-lg' : 'bg-white border-stone-200 text-stone-700'}`}>
                        <div className="text-[12px] font-bold flex items-center gap-2">
                            {MODE_INFO[m].name}
                            {w.mode === m && <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-black ${MODE_INFO[m].badge}`}>已选</span>}
                        </div>
                        <div className={`text-xs mt-0.5 leading-snug ${w.mode === m ? 'text-white/70' : 'text-stone-500'}`}>{MODE_INFO[m].desc}</div>
                    </button>
                ))}
            </div>

            <div className={sectionCls}>
                <div className={labelCls}>正文文风（每轮大段正文按这个写）</div>
                <div className="grid grid-cols-2 gap-1.5">
                    {(Object.keys(NARRATIVE_STYLES) as Exclude<WorldNarrativeStyle, 'custom'>[]).map(s => (
                        <button key={s} onClick={() => upd({ narrativeStyle: s })}
                            className={`text-left px-3 py-2 rounded-xl border transition-all ${(w.narrativeStyle || 'warm') === s ? 'bg-stone-900 border-stone-900 text-white shadow-md' : 'bg-white border-stone-200 text-stone-700'}`}>
                            <div className="text-[12px] font-bold">{NARRATIVE_STYLES[s].name}</div>
                            <div className={`text-xs mt-0.5 leading-snug line-clamp-2 ${(w.narrativeStyle || 'warm') === s ? 'text-white/75' : 'text-stone-500'}`}>{NARRATIVE_STYLES[s].guide.slice(0, 40)}…</div>
                        </button>
                    ))}
                </div>
                <button onClick={() => upd({ narrativeStyle: 'custom' })}
                    className={`w-full text-left px-3 py-2 rounded-xl border transition-all ${w.narrativeStyle === 'custom' ? 'bg-stone-900 border-stone-900 text-white shadow-md' : 'bg-white border-stone-200 text-stone-700'}`}>
                    <div className="text-[12px] font-bold">自定义文风</div>
                </button>
                {w.narrativeStyle === 'custom' && (
                    <div className="space-y-2">
                        <textarea className={`${inputCls} h-20 resize-none`} value={w.narrativeStyleCustom || ''}
                            onChange={e => upd({ narrativeStyleCustom: e.target.value })}
                            placeholder="描述你想要的文风：比如「古早港风言情，对白多，画面感强，带一点宿命感」" />
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-xs text-stone-500">收藏后，下次创建世界时可直接选用</span>
                            <button onClick={saveCurrentStyle} disabled={!(w.narrativeStyleCustom || '').trim()}
                                className="shrink-0 text-xs px-2.5 py-1 rounded-lg bg-stone-900 text-white font-bold flex items-center gap-1 disabled:opacity-40 active:scale-95 transition-transform">
                                <Heart size={11} weight="fill" />收藏此文风</button>
                        </div>
                        {savedStyles.length > 0 && (
                            <div className="flex flex-wrap gap-2.5 pt-0.5">
                                {savedStyles.map((s, i) => (
                                    <span key={i} className={`group flex items-center gap-2 max-w-full text-xs px-2 py-1 rounded-full border transition-all ${w.narrativeStyleCustom === s ? 'bg-stone-900 border-stone-900 text-white' : 'bg-white border-stone-200 text-stone-600'}`}>
                                        <button onClick={() => upd({ narrativeStyleCustom: s })} className="truncate max-w-[180px] text-left">{s.slice(0, 28)}{s.length > 28 ? '…' : ''}</button>
                                        <button onClick={() => void removeSavedStyle(s)} aria-label="删除此文风" className="relative before:absolute before:-inset-y-3 before:-left-2 before:-right-4 before:content-[''] opacity-70 hover:opacity-100 shrink-0"><X size={11} weight="bold" /></button>
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>
                )}
                <div className="pt-1">
                    <div className={`${labelCls} mb-1.5`}>叙述人称（大段正文怎么称呼自己）</div>
                    <div className="grid grid-cols-2 gap-1.5">
                        {([['first', '第一人称', '「我推开门…」'], ['third', '第三人称', `「${members[0]?.name || '名字'}推开门…」`]] as const).map(([p, name, hint]) => {
                            const on = (w.narrationPerson || 'first') === p;
                            return (
                                <button key={p} onClick={() => upd({ narrationPerson: p })}
                                    className={`px-2.5 py-2 rounded-xl border text-left transition-all ${on ? 'bg-stone-900 border-stone-900 text-white shadow-md' : 'bg-white border-stone-200 text-stone-700'}`}>
                                    <div className="text-[12px] font-bold">{name}</div>
                                    <div className={`text-xs mt-0.5 ${on ? 'text-white/75' : 'text-stone-500'}`}>{hint}</div>
                                </button>
                            );
                        })}
                    </div>
                </div>
            </div>

            <div className={sectionCls}>
                <div className={labelCls}>住进这个世界的角色（同一世界观的放一起）</div>
                {/* 分组筛选只影响下方显示哪些可选项，已选成员不会因为切组被移除 */}
                <CharacterGroupFilterBar characters={characters} groups={characterGroups}
                    value={memberGroupId} onChange={setMemberGroupId} />
                <div className="flex flex-wrap gap-2">
                    {filterCharactersByGroup(characters, characterGroups, memberGroupId).map(c => (
                        <button key={c.id} onClick={() => toggleMember(c.id)}
                            className={`flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full border transition-all ${w.memberIds.includes(c.id) ? 'bg-stone-900 border-stone-900 text-white shadow-md' : 'bg-white border-stone-200 text-stone-700'}`}>
                            <TokenImg value={c.avatar} className="w-6 h-6 rounded-full object-cover" alt="" />
                            <span className="text-[12px] font-semibold">{c.name}</span>
                        </button>
                    ))}
                </div>
                {characters.length === 0 && <div className="text-xs text-stone-500">暂无角色，请先前往「神经链接」创建</div>}
                {characters.length > 0 && filterCharactersByGroup(characters, characterGroups, memberGroupId).length === 0 &&
                    <div className="text-xs text-stone-500">该分组下暂无角色</div>}
            </div>

            <div className={sectionCls}>
                <div className="flex items-center justify-between gap-2">
                    <div className={labelCls}>居住安排（没分进小屋的成员独居）</div>
                    <button onClick={() => upd({ houses: [...w.houses, { id: genId('wh'), name: `小屋 ${w.houses.length + 1}`, residentIds: [] }] })}
                        className="shrink-0 whitespace-nowrap text-xs px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 font-bold flex items-center gap-1 border border-amber-200"><Plus size={12} weight="bold" />同居小屋</button>
                </div>
                {w.houses.map(h => (
                    <div key={h.id} className="rounded-xl border border-stone-200 bg-white p-2.5 space-y-2">
                        <div className="flex items-center gap-2">
                            <House size={14} className="text-amber-600 shrink-0" weight="fill" />
                            <input className="flex-1 px-2 py-1 rounded-lg bg-stone-50 border border-stone-100 text-[12px]" value={h.name}
                                onChange={e => upd({ houses: w.houses.map(x => x.id === h.id ? { ...x, name: e.target.value } : x) })} />
                            <button onClick={() => upd({ houses: w.houses.filter(x => x.id !== h.id) })} aria-label="移除小屋" className="relative before:absolute before:-top-2.5 before:-bottom-2 before:-left-2 before:-right-2.5 before:content-[''] p-1 text-stone-500"><X size={14} /></button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                            {members.map(m => (
                                <button key={m.id} onClick={() => toggleResident(h.id, m.id)}
                                    className={`text-xs px-2 py-1 rounded-full border ${h.residentIds.includes(m.id) ? 'bg-amber-500 border-amber-500 text-white' : 'bg-white border-stone-200 text-stone-600'}`}>
                                    {m.name}
                                </button>
                            ))}
                            {members.length === 0 && <span className="text-xs text-stone-500">先在上面选成员</span>}
                        </div>
                    </div>
                ))}
            </div>

            <div className={sectionCls}>
                <div className="flex items-center justify-between gap-2">
                    <div className={`${labelCls} [text-wrap:balance]`}>NPC（无记忆，只为撑世界观）</div>
                    <div className="flex items-center gap-1.5 shrink-0">
                        <button onClick={() => void rollNpcs()} disabled={roll.running}
                            className="text-xs px-2.5 py-1 rounded-lg bg-violet-100 text-violet-700 font-bold flex items-center gap-1 border border-violet-200 disabled:opacity-50 active:scale-95 transition-transform">
                            <Sparkle size={12} weight="fill" />{roll.running ? 'roll 中…' : 'AI roll'}</button>
                        <button onClick={() => upd({ npcs: [...w.npcs, { id: genId('npc'), name: '', persona: '', emoji: '🙂' }] })}
                            className="text-xs px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 font-bold flex items-center gap-1 border border-amber-200"><Plus size={12} weight="bold" />NPC</button>
                    </div>
                </div>
                <div className="text-xs text-stone-500 leading-snug -mt-1">AI roll：让模型读一遍世界观和角色们的人设，自动配几个贴合的配角，可再手动改。</div>
                <GenerationStatus generation={roll} onRetry={() => void rollNpcs()} layout="inline" />
                {w.npcs.map(n => (
                    <div key={n.id} className="rounded-xl border border-stone-200 bg-white p-2.5 space-y-1.5">
                        <div className="flex items-center gap-2">
                            <input className="w-10 px-1 py-1 rounded-lg bg-stone-50 border border-stone-100 text-center text-[14px]" value={n.emoji || ''} maxLength={2}
                                onChange={e => upd({ npcs: w.npcs.map(x => x.id === n.id ? { ...x, emoji: e.target.value } : x) })} />
                            <input className="flex-1 px-2 py-1 rounded-lg bg-stone-50 border border-stone-100 text-[12px]" value={n.name} placeholder="名字"
                                onChange={e => upd({ npcs: w.npcs.map(x => x.id === n.id ? { ...x, name: e.target.value } : x) })} />
                            <button onClick={() => upd({ npcs: w.npcs.filter(x => x.id !== n.id) })} aria-label="移除 NPC" className="relative before:absolute before:-top-2.5 before:-bottom-1.5 before:-left-2 before:-right-2.5 before:content-[''] p-1 text-stone-500"><X size={14} /></button>
                        </div>
                        <input className="w-full px-2 py-1 rounded-lg bg-stone-50 border border-stone-100 text-[12px]" value={n.persona} placeholder="一句话人设（面包店老板娘，热心肠爱塞吃的）"
                            onChange={e => upd({ npcs: w.npcs.map(x => x.id === n.id ? { ...x, persona: e.target.value } : x) })} />
                    </div>
                ))}
            </div>

            {pairs.length > 0 && (
                <div className={sectionCls}>
                    <div className={labelCls}>初始关系（有向：两边可以不对等，比如单恋/单方面死对头；演绎会各自调整）</div>
                    {pairs.map(p => (
                        <div key={`${p.aId}_${p.bId}`} className="rounded-xl border border-stone-200 bg-white p-2.5 space-y-2.5">
                            {([[p.aId, p.bId, p.aName, p.bName], [p.bId, p.aId, p.bName, p.aName]] as const).map(([fromId, toId, fromName, toName]) => {
                                const rel = relOf(fromId, toId);
                                return (
                                    <div key={`${fromId}_${toId}`} className="space-y-1.5">
                                        <div className="flex items-center gap-2">
                                            <span className="text-[12px] font-bold text-stone-700 shrink-0">{fromName} → {toName}</span>
                                            <input className="flex-1 min-w-0 px-2 py-0.5 rounded-lg bg-stone-50 border border-stone-100 text-xs" placeholder={`${fromName} 眼中的关系（挚友/单恋/死对头…）`}
                                                value={rel?.label || ''} onChange={e => updRel(fromId, toId, { label: e.target.value })} />
                                            <span className={`text-[11px] font-bold w-8 text-right ${(rel?.value ?? 0) < 0 ? 'text-rose-600' : 'text-amber-700'}`}>{rel?.value ?? 0}</span>
                                        </div>
                                        <input type="range" min={-100} max={100} value={rel?.value ?? 0} className="w-full accent-amber-500"
                                            onChange={e => updRel(fromId, toId, { value: parseInt(e.target.value, 10) })} />
                                    </div>
                                );
                            })}
                        </div>
                    ))}
                </div>
            )}

            {(w.timeMode || 'real') === 'real' && (
                <div className={sectionCls}>
                    <div className={labelCls}>记忆与聊天</div>
                    <div className="flex items-center justify-between gap-3">
                        <span className="text-[12px] text-stone-700">将此世界发生的事同步至与角色的聊天和记忆</span>
                        <Switch size="sm" checked={w.injectToChat !== false} onChange={next => upd({ injectToChat: next })} aria-label="同步至聊天和记忆" />
                    </div>
                    <div className="text-xs text-stone-500 leading-snug">世界靠你主动「观测」推进一段（早/午/晚/凌晨四段时光流逝），需要的时候来点一下就行。</div>
                </div>
            )}

            {onDelete && (
                <button onClick={onDelete} className="w-full py-2.5 rounded-2xl border border-red-200 bg-white/70 text-red-600 text-[12px] font-bold flex items-center justify-center gap-1.5">
                    <Trash size={14} weight="bold" />删除此世界（包括演绎历史）
                </button>
            )}

            {/* 用量提示：一次观测 ≈ 角色数 + 1 次 API（NPC 引擎 1 次 + 每个角色各 1 次） */}
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3 text-xs leading-relaxed text-amber-800">
                ⚠️ 每次「观测」约调用 <b>{Math.max(1, w.memberIds.length)}+1</b> 次 API（{w.memberIds.length} 个角色各 1 次 + NPC 世界引擎 1 次{w.timeMode === 'sim' ? '，每 20 天结卷时另加 1 次' : ''}）。角色越多，用量越高，请留意；建议在右上角 <b>齿轮</b> 中为家园单独配置<b>更轻量、低价的 API</b>。
            </div>

            {/* 渐变底色铺满整宽、跟编辑页的淡紫底接上；按钮本身仍限宽居中 */}
            <div
                className="fixed short-kb:static bottom-0 left-0 right-0 p-3 bg-gradient-to-t from-[#f7f2fb] via-[#f7f2fb]/95 to-transparent"
                style={{ paddingBottom: 'calc(0.75rem + var(--safe-bottom, 0px))' }}
            >
                <div className="flex gap-2.5 max-w-md mx-auto">
                <button onClick={onCancel} className="flex-1 py-2.5 rounded-2xl bg-white border border-stone-200 text-stone-600 text-[13px] font-bold shadow-sm">取消</button>
                <button
                    onClick={() => {
                        const cleaned: WorldProfile = {
                            ...w,
                            name: w.name.trim() || '未命名世界',
                            npcs: w.npcs.filter(n => n.name.trim()),
                            api: w.api?.baseUrl?.trim() ? w.api : undefined,
                            updatedAt: Date.now(),
                        };
                        onSave(cleaned);
                    }}
                    disabled={w.memberIds.length === 0}
                    className="flex-[2] py-2.5 rounded-2xl bg-stone-900 text-white text-[13px] font-bold disabled:opacity-40 shadow-lg">
                    保存世界
                </button>
                </div>
            </div>
            {confirmDialog}
        </div>
    );
};

/** 冲动决策卡：user 帮角色拿主意（写进 world.directives，下一轮以"心里的声音"注入）。 */
const ImpulseCard: React.FC<{
    impulse: { text: string; options?: string[] };
    existing?: { text: string };
    textMain: string;
    violet: string;
    onSend: (text: string) => void;
}> = ({ impulse, existing, textMain, violet, onSend }) => {
    const [custom, setCustom] = useState('');
    return (
        <div className="mt-2.5 rounded-xl border border-violet-400/40 bg-violet-400/10 p-2.5">
            <div className={`text-[11px] font-black tracking-wider flex items-center gap-1 ${violet}`}>
                <Sparkle size={10} weight="fill" />状态背后 · TA 此刻的冲动
            </div>
            <p className={`text-[12px] font-semibold mt-1 ${textMain}`}>{impulse.text}</p>
            {existing ? (
                <div className={`mt-1.5 text-xs leading-relaxed font-bold flex items-start gap-1 ${textMain}`}>
                    <PaperPlaneTilt size={12} weight="fill" className="shrink-0 mt-1" /><span>你的心声已传达：「{existing.text}」——下一轮生效</span>
                </div>
            ) : (
                <>
                    {impulse.options && impulse.options.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {impulse.options.map((o, i) => (
                                <button key={i} onClick={() => onSend(o)}
                                    className="text-xs font-bold px-2.5 py-1 rounded-full bg-violet-600 text-white active:scale-95 transition-transform">
                                    {o}
                                </button>
                            ))}
                        </div>
                    )}
                    <div className="mt-1.5 flex gap-1.5">
                        <input value={custom} onChange={e => setCustom(e.target.value)}
                            placeholder="或者，悄悄说点别的…"
                            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white/80 border border-violet-300/50 text-xs text-stone-800 focus:outline-none" />
                        <button disabled={!custom.trim()} onClick={() => { onSend(custom.trim()); setCustom(''); }} aria-label="发送"
                            className="relative before:absolute before:-inset-y-1 before:-left-0.5 before:-right-1 before:content-[''] px-2.5 rounded-lg bg-violet-500 text-white disabled:opacity-40 active:scale-95 transition-transform">
                            <PaperPlaneTilt size={13} weight="fill" />
                        </button>
                    </div>
                    <div className={`text-xs mt-1.5 opacity-80 ${textMain}`}>会化作"心里的声音"在下一轮影响 TA 的选择</div>
                </>
            )}
        </div>
    );
};

/**
 * 一个住户「这半天」的折叠卡。
 * 默认只露脸：小人 + 名字 + 心情 + 一行剧透；点开才翻出完整正文/时间轴/对话/备忘/状态，
 * 免得一展开小屋就被一整面墙的正文糊脸（更像翻一本小书的某一页）。
 */
const ResidentDayCard: React.FC<{
    char: CharacterProfile;
    beat?: WorldCharBeat;
    t: any;
    world: WorldProfile;
    onPhone: () => void;
    onDirective: (impulseText: string, text: string) => void;
    onReroll?: () => void;
    onInject?: () => void;
}> = ({ char, beat: b, t, world, onPhone, onDirective, onReroll, onInject }) => {
    const [open, setOpen] = useState(false);
    if (!b) {
        return (
            <div className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 ${t.panelSolid}`}>
                <ChibiFigure char={char} size={30} />
                <span className={`text-xs ${t.textSub}`}>{char.name} 这半天还没有故事</span>
                <button onClick={onPhone} className="ml-auto flex items-center gap-1 text-xs font-black px-2 py-1 rounded-lg bg-slate-900 text-white shadow active:scale-95 transition-transform shrink-0">
                    <DeviceMobile size={11} weight="fill" />手机
                </button>
            </div>
        );
    }
    const teaser = (b.timeline?.find(tl => tl.shared)?.event) || b.narrative.replace(/\s+/g, ' ').trim().slice(0, 30);
    const hasDirective = !!(world.directives || []).find(d => d.charId === b.charId);
    return (
        <div className={`rounded-xl border overflow-hidden ${t.panelSolid}`}>
            {/* 露脸条：可点开/收起 + 看手机 */}
            <div className="flex items-stretch">
                <button onClick={() => setOpen(o => !o)} className="flex-1 min-w-0 text-left flex items-center gap-2 px-2 py-2">
                    <div className="rounded-lg px-1 pt-1 shrink-0" style={{ background: t.lawnBg }}><ChibiFigure char={char} size={36} bob={open} /></div>
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                            <span className={`text-[12px] font-black ${t.textMain}`}>{b.charName}</span>
                            <span className={`text-[10px] whitespace-nowrap font-bold px-1.5 py-0.5 rounded-full bg-amber-400/20 ${t.amber} border border-amber-400/30`}>{b.mood}</span>
                            {b.impulse && <span className={`text-[10px] whitespace-nowrap font-black px-1.5 py-0.5 rounded-full bg-violet-400/20 ${t.violet} border border-violet-400/30 flex items-center gap-0.5`}><Sparkle size={8} weight="fill" />{hasDirective ? '心声已传' : '有心事'}</span>}
                        </div>
                        <div className={`text-[11px] truncate mt-0.5 flex items-center gap-1 ${t.textSub}`}>
                            <MapPin size={9} weight="fill" className="text-amber-500 shrink-0" /><span className="truncate">{b.location} · {teaser}{teaser.length >= 30 ? '…' : ''}</span>
                        </div>
                    </div>
                    {open ? <CaretDown size={14} className={`${t.textSub} self-center shrink-0`} /> : <CaretRight size={14} className={`${t.textSub} self-center shrink-0`} />}
                </button>
                <button onClick={onPhone} className={`shrink-0 px-3 flex items-center justify-center border-l ${t.divider}`} title="看 TA 的手机">
                    <DeviceMobile size={15} weight="fill" className="text-amber-500" />
                </button>
            </div>

            {open && (
                <div className={`px-2.5 pb-2.5 pt-1 border-t ${t.divider} space-y-2.5`}>
                    {/* 时间轴（shared=false 只有玩家看得到，标"没声张"） */}
                    {b.timeline && b.timeline.length > 0 && (
                        <div className={`mt-2 rounded-xl border p-2.5 ${t.chip}`}>
                            <div className="text-[11px] font-black tracking-wider opacity-80 mb-1.5">这半天的时间轴</div>
                            <div className="space-y-1.5">
                                {b.timeline.map((tl, i) => (
                                    <div key={i} className="flex gap-2 items-baseline">
                                        <span className={`text-[11px] font-black ${t.amber} w-9 shrink-0 text-right`}>{tl.time}</span>
                                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 translate-y-[-1px] ${tl.shared ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                                        <span className={`text-xs leading-snug ${t.textMain} opacity-85`}>
                                            <b>{tl.place}</b> · {tl.event}
                                            {!tl.shared && <span className={`ml-1 inline-flex items-center gap-0.5 text-[10px] font-black ${t.rose}`}><EyeSlash size={9} weight="bold" />没声张</span>}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                    {/* 正文：像翻开一页日记 */}
                    <div className={`rounded-xl border p-3 ${t.chip}`}>
                        <div className="text-[11px] font-black tracking-wider opacity-80 mb-1.5 flex items-center gap-1"><Article size={10} weight="fill" />TA 的这一天</div>
                        <div className="space-y-2">
                            {b.narrative.split(/\n+/).filter(Boolean).map((para, i) => (
                                <p key={i} className={`text-[12.5px] leading-[1.85] tracking-[0.01em] ${t.textMain} opacity-90`} style={{ textIndent: '2em' }}>{para}</p>
                            ))}
                        </div>
                    </div>
                    {b.dialogues && b.dialogues.length > 0 && (
                        <div className="space-y-1.5">
                            {b.dialogues.map((d, i) => (
                                <div key={i} className="rounded-lg border-l-2 border-amber-400/70 bg-amber-400/10 px-2.5 py-1.5">
                                    <div className={`text-[11px] font-black ${t.amber} mb-0.5`}>当面对 {d.with} 说</div>
                                    {d.lines.map((l, j) => <div key={j} className={`text-xs leading-[1.6] ${t.textMain} opacity-90`}>「{l}」</div>)}
                                </div>
                            ))}
                        </div>
                    )}
                    {/* 备忘录（私人，仅玩家可见） */}
                    {b.memo && b.memo.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                            {b.memo.map((m, i) => (
                                <div key={i} className="px-2.5 py-1.5 rounded-lg bg-amber-100 border border-amber-200 text-xs leading-snug text-amber-900 shadow-sm max-w-full"
                                    style={{ transform: `rotate(${i % 2 === 0 ? '-0.6' : '0.5'}deg)` }}>
                                    <NotePencil size={9} weight="fill" className="inline mr-1 text-amber-500" />{m}
                                </div>
                            ))}
                        </div>
                    )}
                    {/* 冲动 / 待决策（user 可帮忙拿主意） */}
                    {b.impulse && (
                        <ImpulseCard
                            impulse={b.impulse}
                            existing={(world.directives || []).find(d => d.charId === b.charId)}
                            textMain={t.textMain}
                            violet={t.violet}
                            onSend={text => onDirective(b.impulse!.text, text)}
                        />
                    )}
                    {b.statusPanel && (
                        <div className="grid grid-cols-2 gap-1.5">
                            {Object.entries(b.statusPanel).map(([k, v]) => (
                                <div key={k} className={`rounded-lg px-2 py-1.5 border ${t.chip}`}>
                                    <div className="flex justify-between text-[11px] font-bold opacity-80"><span>{k}</span><span>{String(v)}</span></div>
                                    {typeof v === 'number' && (
                                        <div className={`h-1 rounded-full mt-1 overflow-hidden ${t.barTrack}`}>
                                            <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, v))}%`, background: 'linear-gradient(90deg,#34d399,#fbbf24)' }} />
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                    {(onReroll || onInject) && (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            {onReroll && (
                                <button onClick={onReroll} className={`flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg border ${t.chip} active:scale-95 transition-transform`}>
                                    <Sparkle size={11} weight="fill" className="text-violet-500" />重演这一段
                                </button>
                            )}
                            {onInject && (
                                <button onClick={onInject} className={`flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg border ${t.chip} active:scale-95 transition-transform`} title="把这段观测补发到和 TA 的聊天里（重 roll 后保底用）">
                                    <PaperPlaneTilt size={11} weight="fill" className="text-sky-500" />发到聊天
                                </button>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

// ============================================================
// 大世界视图
// ============================================================
const WorldView: React.FC<{
    world: WorldProfile;
    characters: CharacterProfile[];
    onEdit: () => void;
    onWorldUpdated: () => void;
    onBack?: () => void;
    topSafe?: boolean;
}> = ({ world, characters, onEdit, onWorldUpdated, onBack, topSafe }) => {
    const { addToast, apiConfig } = useOS();
    const [episodes, setEpisodes] = useState<WorldEpisode[]>([]);
    const [progress, setProgress] = useState<{ done: number; total: number; charName?: string } | null>(
        () => getWorldProgress(world.id) ?? null
    );
    const [openHouseId, setOpenHouseId] = useState<string | null>(null);
    const [openEpisodeId, setOpenEpisodeId] = useState<string | null>(null);
    const [openChapterId, setOpenChapterId] = useState<string | null>(null);
    const [chapterPage, setChapterPage] = useState(0);
    const [seedPage, setSeedPage] = useState(0);
    const [phoneView, setPhoneView] = useState<{ ownerId: string; tab?: 'feed' | 'dm' | 'group' } | null>(null);
    const [rerollTarget, setRerollTarget] = useState<{ charId: string; charName: string } | null>(null);
    const [rerollDir, setRerollDir] = useState('');
    // 重写方向留到重演成功；换一名角色才清空
    const [rerollDirFor, setRerollDirFor] = useState('');
    const openReroll = (charId: string, charName: string) => {
        if (rerollDirFor !== charId) setRerollDir('');
        setRerollDirFor(charId);
        setRerollTarget({ charId, charName });
    };

    const members = useMemo(() => world.memberIds.map(id => characters.find(c => c.id === id)).filter(Boolean) as CharacterProfile[], [world.memberIds, characters]);
    const latest = episodes[0];
    // 氛围跟随"即将到来的那一段"：早/中=白天，晚=夜晚
    const isNight = isNightWorld(world);

    // sim（模拟时间）：章节进度 + 已结的卷
    const isSim = world.timeMode === 'sim';
    const chapters = useMemo(() => (world.chapters || []).slice().sort((a, b) => b.index - a.index), [world.chapters]);
    const { passed: daysIntoChapter, left: daysToNextChapter } = chapterDays(world);

    const loadEpisodes = useCallback(async () => {
        setEpisodes(await DB.getWorldEpisodes(world.id, 30));
    }, [world.id]);

    useEffect(() => { loadEpisodes(); }, [loadEpisodes]);

    // 用户点的观测、重演、补写；离线推进只有 progress，不能停
    const generation = useGeneration(worldRunKey(world.id), { onSettled: () => { void loadEpisodes(); } });
    const busy = generation.running || !!progress;

    useEffect(() => {
        const onStart = (e: any) => { if (e.detail?.worldId === world.id) setProgress({ done: 0, total: e.detail.total || members.length }); };
        const onBeat = (e: any) => { if (e.detail?.worldId === world.id) setProgress({ done: e.detail.done || 0, total: e.detail.total || members.length, charName: e.detail.charName }); };
        const onDone = (e: any) => { if (e.detail?.worldId === world.id) { setRerollDir(''); setRerollDirFor(''); } };
        // 中途出错的一轮也可能已存下一部分，所以在结束时统一刷新
        const onEnd = (e: any) => { if (e.detail?.worldId === world.id) { setProgress(null); loadEpisodes(); onWorldUpdated(); } };
        const onChapterStart = (e: any) => { if (e.detail?.worldId === world.id) addToast(`满 ${SIM_CHAPTER_DAYS} 天了，正在结第 ${e.detail.index} 卷…`, 'success'); };
        const onChapterDone = (e: any) => { if (e.detail?.worldId === world.id) { addToast(`第 ${e.detail.index} 卷总结好了，去翻翻这些天的故事`, 'success'); onWorldUpdated(); } };
        window.addEventListener('world-episode-start', onStart);
        window.addEventListener('world-beat-done', onBeat);
        window.addEventListener('world-episode-done', onDone);
        window.addEventListener('world-episode-end', onEnd);
        window.addEventListener('world-chapter-start', onChapterStart);
        window.addEventListener('world-chapter-done', onChapterDone);
        return () => {
            window.removeEventListener('world-episode-start', onStart);
            window.removeEventListener('world-beat-done', onBeat);
            window.removeEventListener('world-episode-done', onDone);
            window.removeEventListener('world-episode-end', onEnd);
            window.removeEventListener('world-chapter-start', onChapterStart);
            window.removeEventListener('world-chapter-done', onChapterDone);
        };
    }, [world.id, members.length, loadEpisodes, onWorldUpdated, addToast]);

    const observe = () => {
        if (busy || isWorldRunning(world.id)) { addToast('这一轮还在演绎中', 'error'); return; }
        if (members.length === 0) { addToast('这个世界还没有住进角色', 'error'); return; }
        // 真实时间：跟着现实早/中/晚走，已追上现实就先等等（过去错过的当天可补、隔天补不了）
        if (world.timeMode !== 'sim' && !realObserveTarget(world)) {
            addToast('已经跟上现实时间啦——等过了这一段（早/中/晚/凌晨）再来观测', 'info');
            return;
        }
        WorldScheduler.triggerNow(world.id);
        trackEvent('触发一轮世界观测');
        addToast(world.timeMode === 'sim' ? '观测开始——世界推进一段（早/中/晚/凌晨），可以先去做别的' : '观测开始——演绎现实中刚过去的这一段，可以先去做别的', 'success');
    };

    // 单个角色重 roll（仅对最新一轮）：派发事件给 OSContext 用完整 deps 重演这一拍
    const doReroll = (charId: string, charName: string, direction: string) => {
        if (busy || isWorldRunning(world.id)) { addToast('还在演绎中，稍等', 'error'); return; }
        if (!latest) { addToast('还没有可重演的一轮', 'error'); return; }
        window.dispatchEvent(new CustomEvent('world-reroll-request', { detail: { worldId: world.id, charId, episodeId: latest.id, direction: direction.trim() || undefined } }));
        trackEvent('重演某个角色这一段');
        setRerollTarget(null);
    };

    const retry = getWorldRetry(world.id);
    const dueChapter = (dueChapterClock(world) ?? 0) / SIM_CHAPTER_CLOCKS;
    const retryChapter = () => {
        setWorldRetry(world.id, { kind: 'chapter' });
        void generation.run('正在补写总结', async gen => throwWorldIssue(world.id, await retryWorldChapter({ world, characters, apiConfig, gen })));
    };
    const retryRun = retry.kind === 'npc' ? undefined
        : retry.kind === 'chapter' ? retryChapter
        : retry.kind === 'reroll' ? () => doReroll(retry.charId, retry.charName, retry.direction || '')
        : observe;
    const failureLead = retry.kind === 'npc' ? '这一段已经演完，只是镇上的人没有动静。'
        : retry.kind === 'chapter' ? `这一段已经演完，第 ${dueChapter} 卷总结还没写成。原文都在，下次观测时会再补。`
        : retry.kind === 'reroll' ? (latest?.failedCharIds?.includes(retry.charId)
            ? `${retry.charName} 这一段还是没演出来。` : `${retry.charName} 这一段没有重演成，原来的记录还在。`)
        : undefined;
    const hasMissing = !!latest?.failedCharIds?.length;

    // 手动补发漏掉的观测卡片；重演会自动原地同步已有卡片。
    const injectBeatToChat = async (charId: string) => {
        if (!latest) { addToast('还没有可发送的观测', 'error'); return; }
        const beat = latest.beats.find(b => b.charId === charId);
        if (!beat) { addToast('这一轮 TA 还没演出来', 'error'); return; }
        try {
            await injectWorldCard(world, beat, latest.round, latest.storyTime);
            trackEvent('补发观测到聊天');
            addToast(`已把这段观测发到和 ${beat.charName} 的聊天里`, 'success');
        } catch {
            addToast('发送失败，请稍后再试', 'error');
        }
    };

    // 拜访视图的住房编排：配置的小屋 + 没分配的成员各自独居
    const visitHouses = useMemo(() => {
        const out: { house: WorldHouse; residents: CharacterProfile[] }[] = [];
        for (const h of world.houses) {
            const residents = h.residentIds.map(id => members.find(m => m.id === id)).filter(Boolean) as CharacterProfile[];
            if (residents.length > 0) out.push({ house: h, residents });
        }
        for (const m of members) {
            if (!houseOf(world, m.id)) out.push({ house: { id: `solo_${m.id}`, name: `${m.name} 的小屋`, residentIds: [m.id] }, residents: [m] });
        }
        return out;
    }, [world, members]);

    const beatOf = (charId: string): WorldCharBeat | undefined => latest?.beats.find(b => b.charId === charId);
    const nameOf = (id: string) => members.find(m => m.id === id)?.name || world.npcs.find(n => n.id === id)?.name || '?';

    /** 修改世界并刷新（决策/伏笔引爆都走这里）。 */
    const mutateWorld = async (change: (latest: WorldProfile) => Partial<WorldProfile>) => {
        await DB.updateWorld(world.id, latest => ({ ...change(latest), updatedAt: Date.now() }));
        onWorldUpdated();
    };

    /** 编辑/删除手机里的生成内容（动态/备忘落 episode；私聊/群聊落 world.threads）。newText=null 表示删除。 */
    const applyContentEdit = async (target: WHEditTarget, newText: string | null) => {
        if (target.type === 'comment') {
            // 朋友圈评论删除：feedReactions[key].comments 按下标删一条；删空了就把整条反应去掉
            await mutateWorld(latest => {
                const rx = latest.feedReactions?.[target.key];
                if (!rx) return {};
                const comments = rx.comments.filter((_, i) => i !== target.idx);
                const fr = { ...latest.feedReactions };
                if (comments.length === 0 && !rx.likes) delete fr[target.key];
                else fr[target.key] = { ...rx, comments };
                return { feedReactions: fr };
            });
            addToast('已删除', 'success');
            return;
        }
        if (target.type === 'post' || target.type === 'memo') {
            const ep = episodes.find(e => e.round === target.round);
            if (!ep) return;
            const committed = await DB.commitWorldEpisode(world.id, ep.id, (latest, stored) => {
                const beat = stored?.beats.find(b => b.charId === target.charId);
                if (!stored || !beat) return null;
                const list = [...((target.type === 'post' ? beat.phone?.posts : beat.memo) || [])];
                if (target.idx < 0 || target.idx >= list.length) return null;
                if (newText === null) list.splice(target.idx, 1);
                else list[target.idx] = newText;
                if (target.type === 'post' && newText === null && latest.feedReactions) {
                    // 该动态的点赞/评论按 idx 关联，删一条后把高位的往下挪一格
                    const fr = { ...latest.feedReactions };
                    const keyOf = (i: number) => `${target.round}_${target.charId}_${i}`;
                    delete fr[keyOf(target.idx)];
                    for (let i = target.idx + 1; i <= list.length; i++) {
                        if (fr[keyOf(i)]) { fr[keyOf(i - 1)] = fr[keyOf(i)]; delete fr[keyOf(i)]; }
                    }
                    latest.feedReactions = fr;
                }
                latest.updatedAt = Date.now();
                const newBeat = target.type === 'post' ? { ...beat, phone: { ...beat.phone, posts: list } } : { ...beat, memo: list };
                return { ...stored, beats: stored.beats.map(b => b === beat ? newBeat : b) };
            });
            if (!committed) return;
            await loadEpisodes();
            onWorldUpdated();
        } else {
            await mutateWorld(latest => ({
                threads: (latest.threads || []).map(tr => tr.id !== target.threadId ? tr : {
                    ...tr,
                    messages: newText === null
                        ? tr.messages.filter(m => m.id !== target.msgId)
                        : tr.messages.map(m => m.id === target.msgId ? { ...m, text: newText } : m),
                }),
            }));
        }
        addToast(newText === null ? '已删除' : '已更新', 'success');
    };

    const sendDirective = (charId: string, impulseText: string, text: string) => {
        const d = { id: `wd_${Date.now().toString(36)}`, charId, impulseText, text, createdRound: world.storyClock };
        void mutateWorld(latest => ({ directives: [...(latest.directives || []), d] }));
        trackEvent('给角色传一句心声');
        addToast('心声已传达，下一轮生效', 'success');
    };

    const armSeed = (seedId: string) => {
        void mutateWorld(latest => ({ seeds: (latest.seeds || []).map(s => s.id === seedId ? { ...s, status: 'armed' as const } : s) }));
        trackEvent('点燃一条伏笔');
        addToast('伏笔已点燃——下一轮观测时爆发', 'success');
    };

    const deleteSeed = (seedId: string) => {
        void mutateWorld(latest => ({ seeds: (latest.seeds || []).filter(s => s.id !== seedId) }));
        addToast('伏笔已删除', 'success');
    };
    // 长按删除：按住 ~550ms 弹确认框；手指移动超过 10px（在滚动）就取消，避免误删
    const [pendingSeed, setPendingSeed] = useState<{ id: string; charName: string; text: string } | null>(null);
    const seedPressRef = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
    const cancelSeedPress = () => { if (seedPressRef.current) { clearTimeout(seedPressRef.current.timer); seedPressRef.current = null; } };
    const startSeedPress = (e: React.PointerEvent, seed: { id: string; charName: string; text: string }) => {
        cancelSeedPress();
        const x = e.clientX, y = e.clientY;
        const timer = setTimeout(() => { cancelSeedPress(); setPendingSeed({ id: seed.id, charName: seed.charName, text: seed.text }); }, 550);
        seedPressRef.current = { timer, x, y };
    };
    const moveSeedPress = (e: React.PointerEvent) => {
        const s = seedPressRef.current;
        if (s && (Math.abs(e.clientX - s.x) > 10 || Math.abs(e.clientY - s.y) > 10)) cancelSeedPress();
    };

    // 主题 token：昼/夜两套
    const t = isNight ? {
        pageBg: 'linear-gradient(180deg,#11142a 0%,#171b35 30%,#1b2038 100%)',
        skyBg: 'linear-gradient(180deg,#0e1130 0%,#23284f 70%,#3b3866 100%)',
        panel: 'bg-white/[0.07] border-white/10 backdrop-blur',
        panelSolid: 'bg-[#1f2440]/90 border-white/10',
        textMain: 'text-indigo-50',
        textSub: 'text-indigo-200/70',
        // 强调色小字压在昼夜两套底上，各取一档才看得清
        amber: 'text-amber-300',
        rose: 'text-rose-300',
        violet: 'text-violet-300',
        textLabel: 'text-indigo-200/70',
        chip: 'bg-white/10 border-white/10 text-indigo-100',
        divider: 'border-white/10',
        roofBg: 'linear-gradient(135deg,#5a4d82 0%,#3f3560 100%)',
        lawnBg: 'linear-gradient(180deg,#2a2350 0%,#1b1838 100%)',
        barTrack: 'bg-white/10',
    } : {
        pageBg: 'linear-gradient(180deg,#e6def4 0%,#eee9f7 40%,#f6f2fb 100%)',
        skyBg: 'linear-gradient(180deg,#b3a6dd 0%,#cabfe8 55%,#e3def2 100%)',
        panel: 'bg-white/75 border-white/70 backdrop-blur shadow-[0_3px_14px_rgba(120,100,180,.1)]',
        panelSolid: 'bg-white/90 border-purple-200/60',
        textMain: 'text-[#3f3460]',
        textSub: 'text-[#6b569a]',
        amber: 'text-amber-800',
        rose: 'text-rose-700',
        violet: 'text-violet-700',
        textLabel: 'text-[#65518f]',
        chip: 'bg-white/80 border-purple-200/70 text-purple-900',
        divider: 'border-purple-200/60',
        roofBg: 'linear-gradient(135deg,#9a86c8 0%,#7d68ad 100%)',
        lawnBg: 'linear-gradient(180deg,#cdbfe8 0%,#b3a2d8 100%)',
        barTrack: 'bg-purple-200/70',
    };

    return (
        <div
            className="sully-side-inset -ml-[var(--safe-left,0px)] -mr-[var(--safe-right,0px)] flex-1 overflow-y-auto no-scrollbar"
            data-statusbar-tone={isNight ? 'light' : undefined}
            style={{
                background: t.pageBg,
                paddingTop: topSafe ? 'max(3rem, var(--chrome-top))' : undefined,
                paddingBottom: 'calc(6rem + var(--safe-bottom, 0px))',
                boxSizing: 'border-box',
            }}
        >
            {/* 伏笔删除确认（自定义弹窗，非原生） */}
            {pendingSeed && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 backdrop-blur-sm p-6" onClick={() => setPendingSeed(null)}>
                    <div className="w-full max-w-[300px] rounded-2xl bg-[#f6f2fb] shadow-2xl overflow-hidden" onClick={e => e.stopPropagation()}>
                        <div className="px-4 pt-4 pb-3">
                            <div className="text-[14px] font-black text-stone-800 flex items-center gap-1.5"><EyeSlash size={15} weight="fill" className="text-rose-400" />删除此伏笔？</div>
                            <p className="text-xs text-stone-500 leading-relaxed mt-2">
                                <span className="font-bold text-stone-700">{pendingSeed.charName}</span>：{pendingSeed.text.slice(0, 50)}{pendingSeed.text.length > 50 ? '…' : ''}
                            </p>
                            <p className="text-xs text-stone-500 mt-1.5">删除后该伏笔不会再爆发，且无法恢复。</p>
                        </div>
                        <div className="flex border-t border-stone-200">
                            <button onClick={() => setPendingSeed(null)} className="flex-1 py-2.5 text-[13px] font-bold text-stone-500 active:bg-black/5">取消</button>
                            <button onClick={() => { deleteSeed(pendingSeed.id); setPendingSeed(null); }} className="flex-1 py-2.5 text-[13px] font-bold text-rose-600 border-l border-stone-200 active:bg-rose-50">删除</button>
                        </div>
                    </div>
                </div>
            )}
            {rerollTarget && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 backdrop-blur-sm p-6" onClick={() => { setRerollTarget(null); setRerollDir(''); }}>
                    <div className="w-full max-w-[320px] rounded-2xl bg-[#f6f2fb] shadow-2xl overflow-hidden short:max-h-full short:overflow-y-auto" onClick={e => e.stopPropagation()}>
                        <div className="px-4 pt-4 pb-3">
                            <div className="text-[14px] font-black text-stone-800 flex items-center gap-1.5"><Sparkle size={15} weight="fill" className="text-violet-500" />重演 {rerollTarget.charName} 这一段</div>
                            <p className="text-xs text-stone-500 mt-1.5 leading-relaxed">会替换 TA 这一轮的剧情、发出的私信与群消息、伏笔及关系变化，并同步聊天里的观测卡片。其他人的这一段保持原样。可以给个重写方向（选填）。</p>
                            <textarea value={rerollDir} onChange={e => setRerollDir(e.target.value)} rows={3}
                                className="mt-2.5 w-full px-3 py-2 rounded-xl bg-white border border-stone-200 text-[12px] text-stone-800 focus:outline-none focus:border-violet-300 resize-none"
                                placeholder="比如：让 TA 这次主动去找 XX 摊牌 / 心情写得更低落些 / 别提工作的事…" />
                        </div>
                        <div className="flex border-t border-stone-200">
                            <button onClick={() => { setRerollTarget(null); setRerollDir(''); }} className="flex-1 py-2.5 text-[13px] font-bold text-stone-500 active:bg-black/5">取消</button>
                            <button onClick={() => doReroll(rerollTarget.charId, rerollTarget.charName, rerollDir)} className="flex-1 py-2.5 text-[13px] font-bold text-violet-600 border-l border-stone-200 active:bg-violet-50">重新生成</button>
                        </div>
                    </div>
                </div>
            )}
            {/* 本轮没演出来的角色：提示 + 可重 roll */}
            {latest && hasMissing && !busy && (
                <div className="mx-4 mt-3 rounded-2xl border border-rose-200 bg-rose-50/80 p-3">
                    <div className="text-xs font-bold text-rose-700">本轮有角色没演出来</div>
                    {retry.kind === 'beats' && generation.failure && (
                        <div role="alert" className="text-xs leading-relaxed text-rose-700 mt-1">{generation.failure.title}。{generation.failure.action}</div>
                    )}
                    <div className="flex flex-wrap gap-1.5 mt-2">
                        {latest.failedCharIds!.map(id => {
                            const c = members.find(m => m.id === id);
                            if (!c) return null;
                            return (
                                <button key={id} onClick={() => openReroll(id, c.name)}
                                    className="flex min-h-[40px] items-center gap-1 text-xs font-bold px-3 rounded-lg bg-rose-500 text-white active:scale-95 transition-transform">
                                    <Sparkle size={11} weight="fill" />重新生成 {c.name}
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}
            {generation.failure && !(retry.kind === 'beats' && hasMissing) && (
                <GenerationStatus generation={generation} onRetry={retryRun} tone={isNight ? 'dark' : 'light'} className="mx-4 mt-3"
                    text={{ lead: failureLead, ...(retry.kind === 'chapter' ? { retry: '补写总结' } : {}) }} />
            )}
            {/* ── 天空舞台：剧情时间 + 观测 ── */}
            <div className="relative mx-4 mt-3 rounded-3xl overflow-hidden shadow-[0_8px_30px_rgba(0,0,0,.18)]" style={{ background: t.skyBg }}>
                {isNight ? (
                    <>
                        <div className="absolute inset-0 pointer-events-none" style={{ backgroundImage: starsBg, animation: 'wh-twinkle 3.4s ease-in-out infinite' }} />
                        <div className="absolute top-4 right-6 w-10 h-10 rounded-full pointer-events-none"
                            style={{ background: '#f8f3d9', boxShadow: '0 0 24px 6px rgba(248,243,217,.45)', clipPath: 'circle(50%)' }}>
                            <div className="absolute -left-2 -top-1 w-9 h-9 rounded-full" style={{ background: '#23284f' }} />
                        </div>
                    </>
                ) : (
                    <>
                        <div className="absolute top-4 right-6 w-11 h-11 rounded-full pointer-events-none" style={{ background: 'radial-gradient(circle,#fff6d8 30%,#ffd76e 70%)', boxShadow: '0 0 30px 10px rgba(255,215,110,.45)' }} />
                        {/* 云飘在左上的小字后面，调淡到不吃字 */}
                        <div className="absolute top-7 left-6 w-16 h-5 rounded-full bg-white/30 blur-[2px] pointer-events-none" style={{ animation: 'wh-drift 7s ease-in-out infinite' }} />
                        <div className="absolute top-12 left-24 w-10 h-3.5 rounded-full bg-white/25 blur-[2px] pointer-events-none" style={{ animation: 'wh-drift 9s ease-in-out infinite reverse' }} />
                    </>
                )}
                <div className="relative px-4 pt-4 pb-4">
                    <div className="flex items-center gap-1.5">
                        {/* 返回放左上、和全站一致；天空底色日夜都会变，用带底色的圆形版保证看得见 */}
                        {onBack && <BackButton variant="solid" onClick={onBack} className="-ml-1 -my-1 mr-0.5" />}
                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-full tracking-wider ${MODE_INFO[world.mode].badge}`}>{MODE_INFO[world.mode].short}</span>
                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-full tracking-wider ${TIME_MODE_INFO[world.timeMode || 'real'].badge}`}>{TIME_MODE_INFO[world.timeMode || 'real'].short}</span>
                        {(world.offlineTickSlots?.length || 0) > 0 && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-black/25 text-white/85 tracking-wider">离线运转中</span>
                        )}
                    </div>
                    <div className="mt-2 flex items-end justify-between gap-3">
                        <div>
                            <div className="flex items-center gap-1.5 text-white" style={{ textShadow: '0 1px 6px rgba(60,40,110,.45)' }}>
                                {isNight ? <MoonStars size={15} weight="fill" /> : <SunHorizon size={15} weight="fill" />}
                                <span className="text-[11px] font-bold tracking-[0.2em]">{latest ? '当前时刻' : '世界尚未开始'}</span>
                            </div>
                            <div className="text-[22px] font-black text-white leading-tight font-serif" style={{ textShadow: '0 2px 10px rgba(0,0,0,.3)' }}>
                                {worldTimeLabel(world)}
                            </div>
                            {/* 设了世界时区就标出来：不然用户看到的段和自己手机时间对不上会以为是 bug */}
                            {worldTzLabel(world) && (
                                <div className="text-[11px] font-bold text-white/85 tracking-wide mt-0.5" style={{ textShadow: '0 1px 6px rgba(60,40,110,.45)' }}>🌐 {worldTzLabel(world)} 当地时间</div>
                            )}
                        </div>
                        <button onClick={observe} disabled={busy}
                            className="relative overflow-hidden wh-sheen shrink-0 px-4 py-2.5 rounded-2xl text-[12.5px] font-black tracking-wide text-amber-950 shadow-[0_6px_18px_rgba(255,180,60,.45)] disabled:opacity-60 active:scale-95 transition-transform"
                            style={{ background: 'linear-gradient(135deg,#ffd76e 0%,#ffb347 100%)' }}>
                            <span className="relative z-10 flex items-center gap-1.5"><Sparkle size={15} weight="fill" />{busy ? '演绎中…' : '观测 · 推进一段'}</span>
                        </button>
                    </div>
                    {busy && (
                        <div className="mt-3 rounded-xl bg-black/25 backdrop-blur px-3 py-2">
                            <div className="flex items-center justify-between gap-2 text-xs text-white/90 mb-1.5 font-semibold">
                                <span role="status" className="min-w-0 flex items-center gap-1"><span className="inline-block w-1.5 h-1.5 shrink-0 rounded-full bg-amber-300 animate-pulse" />{generationText(generation) || (progress?.charName ? `正在演绎 ${progress.charName} · ${progress.done + 1} / ${progress.total}` : '世界引擎运转中')}</span>
                                {generation.running && (
                                    <button type="button" onClick={generation.stop} disabled={!generation.canStop}
                                        className={`min-h-[40px] shrink-0 rounded-xl bg-white/15 px-3.5 text-[12px] font-bold text-white active:scale-95 transition-transform ${generation.canStop ? '' : 'invisible'}`}>停止</button>
                                )}
                            </div>
                            <div className="h-1.5 rounded-full bg-white/15 overflow-hidden">
                                <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.round(((progress?.done || 0) / Math.max(1, progress?.total || 1)) * 100)}%`, background: 'linear-gradient(90deg,#ffd76e,#ffb347)' }} />
                            </div>
                            <div className="text-xs text-white/80 mt-1.5">可以离开这个界面，演绎在后台继续{generation.running && members.length > 1 ? '；停止时保留已演完的部分' : ''}</div>
                        </div>
                    )}
                </div>
            </div>

            <div className="px-4 mt-4 space-y-4">
                {/* ── sim 模式：结卷进度 + 已归档的卷 ── */}
                {isSim && (
                    <div>
                        <div className={`text-[11px] font-black tracking-[0.25em] uppercase px-1 mb-2 flex items-center gap-1.5 ${t.textLabel}`}><Article size={11} weight="fill" />编年史 · 每 {SIM_CHAPTER_DAYS} 天一卷</div>
                        <div className={`rounded-2xl border p-3 ${t.panel}`}>
                            <div className="flex items-center justify-between mb-1.5">
                                <span className={`text-[11px] font-bold ${t.textMain}`}>本卷进度</span>
                                <span className={`text-[11px] ${t.textSub}`}>{daysToNextChapter > 0 ? `还有 ${daysToNextChapter} 天结第 ${chapters.length + 1} 卷` : '即将结卷'}</span>
                            </div>
                            <div className={`h-1.5 rounded-full overflow-hidden ${t.barTrack}`}>
                                <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.round((daysIntoChapter / SIM_CHAPTER_DAYS) * 100)}%`, background: 'linear-gradient(90deg,#a78bfa,#7c3aed)' }} />
                            </div>
                        </div>
                        {chapters.length > 0 && (() => {
                            const CH_PER = 5;
                            const chTotal = Math.max(1, Math.ceil(chapters.length / CH_PER));
                            const chPage = Math.min(chapterPage, chTotal - 1);
                            const shown = chapters.slice(chPage * CH_PER, chPage * CH_PER + CH_PER);
                            return (
                            <div className="space-y-2 mt-2.5">
                                {shown.map(ch => {
                                    const open = openChapterId === ch.id;
                                    return (
                                        <div key={ch.id} className={`rounded-2xl border overflow-hidden ${t.panel}`}>
                                            <button className="w-full text-left px-3 py-2.5 flex items-center gap-2" onClick={() => setOpenChapterId(open ? null : ch.id)}>
                                                <span className="text-[11px] font-black px-2 py-0.5 rounded-full bg-violet-400/90 text-violet-950 shrink-0">第 {ch.index} 卷</span>
                                                <span className={`text-[11px] truncate ${t.textSub}`}>{ch.fromLabel} ～ {ch.toLabel}</span>
                                                {open ? <CaretDown size={13} className={`${t.textSub} ml-auto shrink-0`} /> : <CaretRight size={13} className={`${t.textSub} ml-auto shrink-0`} />}
                                            </button>
                                            {open && (
                                                <div className={`px-3.5 pb-3 pt-0.5 border-t ${t.divider}`}>
                                                    <p className={`text-[12px] leading-[1.85] whitespace-pre-wrap mt-2 ${t.textMain}`}>{ch.synopsis}</p>
                                                    {ch.relationshipEval && (
                                                        <div className="mt-3">
                                                            <div className={`text-[11px] font-black tracking-wider flex items-center gap-1 ${t.textLabel}`}><Heart size={10} weight="fill" />关系走向</div>
                                                            <p className={`text-xs leading-[1.8] mt-1 ${t.textSub}`}>{ch.relationshipEval}</p>
                                                        </div>
                                                    )}
                                                    {ch.atmosphere && (
                                                        <div className={`mt-3 text-xs italic rounded-lg px-2.5 py-1.5 ${isNight ? 'bg-white/5 text-indigo-200/70' : 'bg-violet-50/70 text-violet-700'}`}>氛围：{ch.atmosphere}</div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                                {chTotal > 1 && (
                                    <div className="flex items-center justify-center gap-3 pt-1">
                                        <button onClick={() => setChapterPage(Math.max(0, chPage - 1))} disabled={chPage === 0} aria-label="上一页"
                                            className={`relative before:absolute before:-inset-1 before:content-[''] w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-30 active:scale-90 transition-all ${t.chip}`}><CaretRight size={13} className="rotate-180" weight="bold" /></button>
                                        <span className={`text-[11px] font-bold tabular-nums ${t.textSub}`}>{chPage + 1}/{chTotal}</span>
                                        <button onClick={() => setChapterPage(Math.min(chTotal - 1, chPage + 1))} disabled={chPage >= chTotal - 1} aria-label="下一页"
                                            className={`relative before:absolute before:-inset-1 before:content-[''] w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-30 active:scale-90 transition-all ${t.chip}`}><CaretRight size={13} weight="bold" /></button>
                                    </div>
                                )}
                            </div>
                            );
                        })()}
                    </div>
                )}

                {/* ── 邻里：各家小屋（去串门） ── */}
                <div>
                    <div className={`text-[11px] font-black tracking-[0.25em] uppercase px-1 mb-2 flex items-center gap-1.5 ${t.textLabel}`}><House size={11} weight="fill" />邻里 · 去串门</div>
                    <div className="space-y-2.5">
                        {visitHouses.map(({ house, residents }) => {
                            const open = openHouseId === house.id;
                            return (
                                <div key={house.id} className={`rounded-2xl border overflow-hidden ${t.panel}`}>
                                    <button className="w-full text-left" onClick={() => setOpenHouseId(open ? null : house.id)}>
                                        {/* 屋顶 */}
                                        <div className="h-2.5" style={{ background: t.roofBg }} />
                                        <div className="flex items-center gap-3 px-3 py-2.5">
                                            {/* 草坪上的小人 */}
                                            <div className="rounded-xl px-2 pt-1.5 flex items-end -space-x-3 shrink-0" style={{ background: t.lawnBg }}>
                                                {residents.map(r => <ChibiFigure key={r.id} char={r} size={46} bob={open} />)}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className={`text-[13.5px] font-black font-serif ${t.textMain}`}>{house.name}</div>
                                                <div className={`text-[11px] truncate mt-0.5 ${t.textSub}`}>
                                                    {residents.map(r => {
                                                        const b = beatOf(r.id);
                                                        return b ? `${r.name} · ${b.location}` : `${r.name} · 还没动静`;
                                                    }).join('　')}
                                                </div>
                                            </div>
                                            {open ? <CaretDown size={14} className={t.textSub} /> : <CaretRight size={14} className={t.textSub} />}
                                        </div>
                                    </button>
                                    {open && (
                                        <div className={`px-2.5 pb-2.5 pt-1 space-y-2 border-t ${t.divider}`}>
                                            {residents.map(r => (
                                                <ResidentDayCard
                                                    key={r.id}
                                                    char={r}
                                                    beat={beatOf(r.id)}
                                                    t={t}
                                                    world={world}
                                                    onPhone={() => { setPhoneView({ ownerId: r.id }); trackEvent('打开角色手机面板'); }}
                                                    onDirective={(impulseText, text) => sendDirective(r.id, impulseText, text)}
                                                    onReroll={latest?.beats.some(b => b.charId === r.id) ? () => openReroll(r.id, r.name) : undefined}
                                                    onInject={world.timeMode !== 'sim' && world.injectToChat !== false && latest?.beats.some(b => b.charId === r.id) ? () => injectBeatToChat(r.id) : undefined}
                                                />
                                            ))}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* ── 世界群聊（公共空间：成员 + NPC 都在里面冒泡） ── */}
                {(() => {
                    const group = groupThreadOf(world);
                    if (!group || group.messages.length === 0) return null;
                    const recent = group.messages.slice(-3);
                    return (
                        <button onClick={() => members[0] && setPhoneView({ ownerId: members[0].id, tab: 'group' })}
                            className={`w-full text-left rounded-2xl border p-3.5 ${t.panel} active:scale-[0.99] transition-transform`}>
                            <div className={`text-[11px] font-black tracking-[0.25em] uppercase flex items-center gap-1.5 mb-2 ${t.textLabel}`}>
                                <ChatCircleDots size={11} weight="fill" />「{group.name}」
                                <span className="ml-auto normal-case tracking-normal font-bold text-[11px] opacity-90">{group.messages.length} 条 · 点开看全部</span>
                            </div>
                            <div className="space-y-1">
                                {recent.map(m => (
                                    <div key={m.id} className={`text-xs leading-snug truncate ${t.textMain} opacity-85`}>
                                        <span className="font-bold">{m.fromName}：</span>{m.text}
                                    </div>
                                ))}
                            </div>
                        </button>
                    );
                })()}

                {/* ── 关系（有向：同一对上下两根，直观看出不对等） ── */}
                {world.relationships.length > 0 && (
                    <div className={`rounded-2xl border p-3.5 ${t.panel}`}>
                        <div className={`text-[11px] font-black tracking-[0.25em] uppercase flex items-center gap-1.5 mb-2.5 ${t.textLabel}`}><UsersThree size={11} weight="fill" />羁绊</div>
                        <div className="space-y-2.5">
                            {(() => {
                                // 同一对的两条有向边排到一起展示
                                const seen = new Set<string>();
                                const groups: { fwd: typeof world.relationships[0]; rev?: typeof world.relationships[0] }[] = [];
                                for (const r of world.relationships) {
                                    const key = [r.fromId, r.toId].sort().join('|');
                                    if (seen.has(key)) continue;
                                    seen.add(key);
                                    groups.push({ fwd: r, rev: world.relationships.find(x => x.fromId === r.toId && x.toId === r.fromId) });
                                }
                                return groups.map(({ fwd, rev }) => (
                                    <div key={`${fwd.fromId}_${fwd.toId}`} className={`rounded-xl border p-2.5 space-y-2 ${t.panelSolid}`}>
                                        {[fwd, rev].filter(Boolean).map(r => (
                                            <div key={`${r!.fromId}_${r!.toId}`}>
                                                <div className={`flex justify-between items-center text-[11px] ${t.textMain}`}>
                                                    <span className="font-bold flex items-center gap-1">
                                                        {nameOf(r!.fromId)} <CaretRight size={9} weight="bold" className="opacity-50" /> {nameOf(r!.toId)}
                                                        {r!.label && <span className={`text-[10px] font-black px-1.5 py-px rounded-full bg-rose-400/15 ${t.rose} border border-rose-400/25`}>{r!.label}</span>}
                                                    </span>
                                                    <span className={`font-black flex items-center gap-0.5 ${r!.value < 0 ? (isNight ? 'text-slate-400' : 'text-slate-500') : t.rose}`}><Heart size={10} weight="fill" />{r!.value}</span>
                                                </div>
                                                {/* 好感 -100~100：中点为 0，向右暖色=好感、向左冷色=负好感 */}
                                                <div className={`relative h-1.5 rounded-full overflow-hidden mt-1 ${t.barTrack}`}>
                                                    <div className="absolute top-0 bottom-0 left-1/2 w-px bg-black/20" />
                                                    <div className="absolute top-0 bottom-0 rounded-full transition-all"
                                                        style={r!.value >= 0
                                                            ? { left: '50%', width: `${(r!.value / 2)}%`, background: 'linear-gradient(90deg,#fb7185,#fbbf24)' }
                                                            : { right: '50%', width: `${(-r!.value / 2)}%`, background: 'linear-gradient(90deg,#64748b,#94a3b8)' }} />
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                ));
                            })()}
                        </div>
                    </div>
                )}

                {/* ── 伏笔栏：角色们瞒下的事（玩家上帝视角），点击引爆生成冲突 ── */}
                {(world.seeds || []).length > 0 && (
                    <div className={`rounded-2xl border p-3.5 ${t.panel}`}>
                        <div className={`text-[11px] font-black tracking-[0.25em] uppercase flex items-center gap-1.5 mb-2.5 ${t.textLabel}`}>
                            <EyeSlash size={11} weight="fill" />伏笔栏 · 只有你看得到<span className="text-xs normal-case tracking-normal font-medium opacity-90 ml-1">（长按删除）</span>
                        </div>
                        {(() => {
                            const activeSeeds = (world.seeds || []).filter(s => s.status !== 'resolved').slice().reverse();
                            const SEED_PER = 4;
                            const sTotal = Math.max(1, Math.ceil(activeSeeds.length / SEED_PER));
                            const sp = Math.min(seedPage, sTotal - 1);
                            const resolvedCount = (world.seeds || []).filter(s => s.status === 'resolved').length;
                            return (
                        <div className="space-y-2">
                            {activeSeeds.slice(sp * SEED_PER, sp * SEED_PER + SEED_PER).map(seed => (
                                <div key={seed.id} className={`rounded-xl border p-2.5 select-none ${seed.status === 'armed' ? 'border-rose-400/60 bg-rose-400/10' : t.panelSolid}`}
                                    onPointerDown={e => startSeedPress(e, seed)} onPointerMove={moveSeedPress} onPointerUp={cancelSeedPress} onPointerLeave={cancelSeedPress} onPointerCancel={cancelSeedPress}>
                                    <div className={`text-xs leading-snug ${t.textMain}`}>
                                        <span className="font-black">{seed.charName}</span>
                                        <span className={`text-[11px] ml-1.5 ${t.textSub}`}>{seed.storyTime} · 瞒着{seed.hideFrom.length > 0 ? seed.hideFrom.join('、') : '所有人'}</span>
                                    </div>
                                    <p className={`text-xs mt-1 ${t.textMain} opacity-90`}>{seed.text}</p>
                                    {seed.status === 'pending' ? (
                                        <button onClick={() => armSeed(seed.id)}
                                            className="mt-1.5 flex items-center gap-1 text-xs font-black px-2.5 py-1 rounded-lg bg-rose-500 text-white active:scale-95 transition-transform">
                                            <Lightning size={11} weight="fill" />引爆这个伏笔
                                        </button>
                                    ) : (
                                        <div className="mt-1.5 flex items-center gap-2">
                                            <span className={`text-xs font-black ${t.rose} flex items-center gap-1`}><Lightning size={11} weight="fill" />已点燃 · 下一轮爆发</span>
                                            <button onClick={observe} disabled={busy}
                                                className="text-xs font-black px-2.5 py-1 rounded-lg bg-rose-500 text-white disabled:opacity-40 active:scale-95 transition-transform">
                                                立即观测
                                            </button>
                                        </div>
                                    )}
                                </div>
                            ))}
                            {sTotal > 1 && (
                                <div className="flex items-center justify-center gap-3 pt-0.5">
                                    <button onClick={() => setSeedPage(Math.max(0, sp - 1))} disabled={sp === 0} aria-label="上一页"
                                        className={`relative before:absolute before:-inset-1.5 before:content-[''] w-7 h-7 rounded-full flex items-center justify-center disabled:opacity-30 active:scale-90 transition-all ${t.chip}`}><CaretRight size={12} className="rotate-180" weight="bold" /></button>
                                    <span className={`text-[11px] font-bold tabular-nums ${t.textSub}`}>{sp + 1}/{sTotal}</span>
                                    <button onClick={() => setSeedPage(Math.min(sTotal - 1, sp + 1))} disabled={sp >= sTotal - 1} aria-label="下一页"
                                        className={`relative before:absolute before:-inset-1.5 before:content-[''] w-7 h-7 rounded-full flex items-center justify-center disabled:opacity-30 active:scale-90 transition-all ${t.chip}`}><CaretRight size={12} weight="bold" /></button>
                                </div>
                            )}
                            {resolvedCount > 0 && (
                                <div className={`text-[11px] ${t.textSub}`}>
                                    已爆发：{(world.seeds || []).filter(s => s.status === 'resolved').slice(-3).map(s => `${s.charName}·${s.text.slice(0, 16)}…`).join(' / ')}
                                </div>
                            )}
                        </div>
                            );
                        })()}
                    </div>
                )}

                {/* ── 镇上的动静（NPC） ── */}
                {latest?.npcScene && (
                    <div className={`rounded-2xl border p-3.5 ${t.panel}`}>
                        <div className={`text-[11px] font-black tracking-[0.25em] uppercase flex items-center gap-1.5 mb-2 ${t.textLabel}`}>
                            <Sparkle size={11} weight="fill" />镇上的动静 · {latest.storyTime}
                        </div>
                        <p className={`text-[12px] leading-[1.7] whitespace-pre-wrap ${t.textMain} opacity-90`}>{latest.npcScene}</p>
                        {world.npcs.length > 0 && (
                            <div className="mt-2.5 flex flex-wrap gap-1.5">
                                {world.npcs.map(n => (
                                    <span key={n.id} className={`text-[11px] px-2 py-0.5 rounded-full border ${t.chip}`}>{n.emoji || '🙂'} {n.name}</span>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {/* ── 世界纪事（时间线） ── */}
                {episodes.length > 0 && (
                    <div>
                        <div className={`text-[11px] font-black tracking-[0.25em] uppercase px-1 mb-2 ${t.textLabel}`}>世界纪事</div>
                        <div className="space-y-2">
                            {episodes.map(ep => {
                                const open = openEpisodeId === ep.id;
                                return (
                                    <div key={ep.id} className={`rounded-2xl border overflow-hidden ${t.panel}`}>
                                        <button className="w-full flex items-center gap-2.5 p-3 text-left" onClick={() => setOpenEpisodeId(open ? null : ep.id)}>
                                            <div className="w-8 h-8 rounded-xl shrink-0 flex items-center justify-center font-black text-[11px] text-amber-950" style={{ background: 'linear-gradient(135deg,#ffd76e,#ffb347)' }}>
                                                {ep.observationNumber ?? ep.round}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className={`text-[12px] font-black font-serif ${t.textMain}`}>{ep.storyTime}
                                                    <span className={`text-[11px] font-normal ml-1.5 ${t.textSub}`}>{ep.trigger === 'tick' ? '离线推进' : '观测'} · {new Date(ep.createdAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                                                </div>
                                                {!open && <div className={`text-[11px] truncate mt-0.5 ${t.textSub}`}>{ep.summary}</div>}
                                            </div>
                                            {open ? <CaretDown size={14} className={`${t.textSub} shrink-0`} /> : <CaretRight size={14} className={`${t.textSub} shrink-0`} />}
                                        </button>
                                        {open && (
                                            <div className={`px-3 pb-3 space-y-2 border-t ${t.divider}`}>
                                                {ep.npcScene && <p className={`text-xs leading-relaxed italic whitespace-pre-wrap pt-2 ${t.textSub}`}>{ep.npcScene}</p>}
                                                {ep.beats.map(b => (
                                                    <div key={b.charId} className={`rounded-xl border p-2.5 ${t.panelSolid}`}>
                                                        <div className="flex items-center gap-2">
                                                            <span className={`text-[11px] font-black ${t.textMain}`}>{b.charName} · {b.location} · {b.mood}</span>
                                                            <button onClick={() => setPhoneView({ ownerId: b.charId })} aria-label="看 TA 的手机" className="relative before:absolute before:-inset-x-[11px] before:-inset-y-2.5 before:content-[''] ml-auto p-1 rounded-md bg-slate-900 text-white active:scale-90 shrink-0"><DeviceMobile size={11} weight="fill" /></button>
                                                        </div>
                                                        <div className="mt-1.5 space-y-1.5">
                                                            {b.narrative.split(/\n+/).filter(Boolean).map((para, i) => (
                                                                <p key={i} className={`text-xs leading-[1.75] ${t.textMain} opacity-85`} style={{ textIndent: '2em' }}>{para}</p>
                                                            ))}
                                                        </div>
                                                        {b.dialogues && b.dialogues.length > 0 && (
                                                            <div className="mt-2 space-y-1">
                                                                {b.dialogues.map((d, i) => (
                                                                    <div key={i} className="rounded-lg border-l-2 border-amber-400/70 bg-amber-400/10 px-2 py-1">
                                                                        <span className={`text-[11px] font-black ${t.amber}`}>对 {d.with}：</span>
                                                                        <span className={`text-xs ${t.textMain} opacity-85`}>{d.lines.map(l => `「${l}」`).join(' ')}</span>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}

                <button onClick={onEdit} className={`w-full py-2.5 rounded-2xl border text-[12px] font-bold flex items-center justify-center gap-1.5 ${t.panel} ${t.textSub}`}>
                    <GearSix size={14} weight="bold" />世界设置
                </button>
            </div>

            {/* 真手机弹窗 */}
            {phoneView && (
                <PhoneModal
                    ownerId={phoneView.ownerId}
                    world={world}
                    episodes={episodes}
                    members={members}
                    initialTab={phoneView.tab}
                    onClose={() => setPhoneView(null)}
                    onEditContent={applyContentEdit}
                />
            )}
        </div>
    );
};

// ============================================================
// 主组件
// ============================================================
const WorldHomeApp: React.FC<{ embedded?: boolean; launchWorldId?: string; onLaunchConsumed?: () => void; onFullscreen?: (full: boolean) => void }> = ({ embedded, launchWorldId, onLaunchConsumed, onFullscreen }) => {
    const { closeApp, characters, addToast, apiConfig, apiPresets } = useOS();
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    const [worlds, setWorlds] = useState<WorldProfile[]>([]);
    const [worldsLoaded, setWorldsLoaded] = useState(false);
    const appliedLaunch = useRef(false);
    const [view, setView] = useState<'list' | 'edit' | 'world'>('list');
    const [activeId, setActiveId] = useState<string | null>(null);
    const [draft, setDraft] = useState<WorldProfile | null>(null);
    // 家园全局 API（所有世界共用一份；不设=跟随全局聊天默认）
    const [worldApi, setWorldApi] = useState<DialogueApiConfig | null>(loadWorldApi);
    const [showApiSettings, setShowApiSettings] = useState(false);
    useEffect(() => {
        const sync = () => setWorldApi(loadWorldApi());
        window.addEventListener('sully:api-preset-updated', sync);
        return () => window.removeEventListener('sully:api-preset-updated', sync);
    }, []);
    const resolvedApi = useMemo(() => resolveAuxiliaryApi(worldApi, apiConfig, apiPresets), [worldApi, apiConfig, apiPresets]);

    const reload = useCallback(async () => {
        const all = await DB.getWorlds();
        // 旧存档（一天三段制）→ 四段制（含凌晨）一次性迁移并写回
        for (const w of all) {
            if (migrateWorldDaySegs(w)) await DB.saveWorld(w).catch(() => {});
        }
        setWorlds(all);
        setWorldsLoaded(true);
    }, []);
    useEffect(() => { reload(); }, [reload]);
    // 演绎途中可以退回世界列表，所以世界资料由这里按整类重读
    useGenerationsSettled(WORLD_KEY_PREFIX, reload);
    useEffect(() => {
        if (!worldsLoaded || !launchWorldId || appliedLaunch.current) return;
        appliedLaunch.current = true;
        if (worlds.some(world => world.id === launchWorldId)) { setActiveId(launchWorldId); setView('world'); }
        else addToast('该家园世界已不存在，请重新设置悬浮球槽位', 'error');
        onLaunchConsumed?.();
    }, [worldsLoaded, worlds, launchWorldId, addToast, onLaunchConsumed]);
    // 内嵌进「小小窝」时：开始玩（进世界/编辑）就让外层隐去三栏，回列表恢复
    useEffect(() => { if (embedded) onFullscreen?.(view !== 'list'); }, [embedded, view, onFullscreen]);

    const active = worlds.find(w => w.id === activeId) || null;

    const startCreate = () => {
        setDraft({
            id: genId('world'), name: '', worldview: '', mode: 'light', timeMode: 'real',
            memberIds: [], npcs: [], houses: [], relationships: [],
            offlineTickSlots: [], storyClock: 0, clockSegs: SEGMENTS_PER_DAY, injectToChat: true,
            createdAt: Date.now(), updatedAt: Date.now(),
        });
        setView('edit');
        trackEvent('新建家园世界');
    };

    const saveWorld = async (w: WorldProfile) => {
        const existing = worlds.some(item => item.id === w.id);
        if (existing && draft) {
            const patch = Object.fromEntries(Object.entries(w).filter(([key, value]) =>
                JSON.stringify(value) !== JSON.stringify((draft as any)[key]))) as Partial<WorldProfile>;
            await DB.updateWorld(w.id, latest => patch.relationships
                ? { ...patch, relationships: mergeRelationshipEdits(draft.relationships, w.relationships, latest.relationships) }
                : patch);
        } else await DB.saveWorld(w);
        // 调度表对账：所有世界的离线 tick 设置一起重建
        const all = await DB.getWorlds();
        WorldScheduler.reconcile(toTickEntries(all));
        setWorlds(all);
        setActiveId(w.id);
        setDraft(null);
        setView('world');
        addToast('世界已保存', 'success');
    };

    const deleteWorld = async (id: string) => {
        const target = worlds.find(w => w.id === id);
        const ok = await requestConfirm({
            title: `删除世界「${target?.name || '未命名世界'}」？`,
            message: '该世界及其全部演绎历史、角色手机记录都将一并删除，无法恢复。',
            confirmText: '确认删除',
            variant: 'danger',
        });
        if (!ok) return;
        await DB.deleteWorld(id);
        const all = await DB.getWorlds();
        WorldScheduler.reconcile(toTickEntries(all));
        setWorlds(all);
        setDraft(null);
        setActiveId(null);
        setView('list');
        addToast('世界已删除', 'success');
    };

    const headerTitle = view === 'edit' ? (draft && worlds.some(w => w.id === draft.id) ? '世界设置' : '创建世界')
        : view === 'world' ? (active?.name || '家园')
        : '家园';

    const goBack = () => {
        if (view === 'edit') { setDraft(null); setView(activeId && worlds.some(w => w.id === activeId) ? 'world' : 'list'); }
        else if (view === 'world') { setActiveId(null); setView('list'); }
        else closeApp();
    };

    // 世界视图的顶栏要压在深色页底上，配色跟着走
    const worldNight = view === 'world' && active ? isNightWorld(active) : false;
    const darkHeader = view === 'world' && worldNight;
    const headerBg = view === 'world'
        ? (worldNight ? '#11142a' : '#cfe7da')
        : '#f1ebf9';
    // 列表/编辑页用淡紫奇幻底，和「小小窝」选择页一致
    const pageBg = view === 'edit' || view === 'list' ? 'linear-gradient(180deg,#efe9f7 0%,#f4eff9 45%,#f7f2fb 100%)' : undefined;

    return (
        <div className="sully-side-inset h-full w-full flex flex-col" style={{ background: pageBg }}>
            <GameStyles />
            {/* 顶栏：内嵌进「小小窝」时，列表页只留齿轮/新建；进世界（正式开始玩）整条隐去做全屏，
                返回靠世界视图里的浮动返回键。 */}
            {!(embedded && view === 'world') && (
            <div className="sully-side-bleed short-kb:hidden shrink-0 sticky top-0 z-10" style={{ background: headerBg, paddingTop: embedded && view === 'list' ? undefined : 'var(--chrome-top)' }}>
            <div className={embedded ? `${view === 'list' ? 'h-12' : 'h-20'} flex items-end pb-3 px-4` : 'flex items-center px-4 py-3'}>
                <div className="flex items-center gap-2 w-full">
                    {!(embedded && view === 'list') && (
                        <>
                            <BackButton onClick={goBack} className={darkHeader ? 'text-indigo-100' : 'text-stone-800'} />
                            <h1 className={`text-xl font-black tracking-wide font-serif flex items-center gap-2 truncate ${darkHeader ? 'text-indigo-50' : 'text-stone-900'}`}>
                                {headerTitle}
                            </h1>
                        </>
                    )}
                    {view === 'list' && (
                        <div className="ml-auto flex items-center gap-0.5">
                            <button onClick={() => setShowApiSettings(true)} className="p-2 rounded-full hover:bg-black/5 active:scale-90 transition-transform" title="家园 API 设置">
                                <GearSix size={20} weight="bold" className="text-stone-800" />
                            </button>
                            <button onClick={startCreate} className="p-2 rounded-full hover:bg-black/5 active:scale-90 transition-transform">
                                <Plus size={20} weight="bold" className="text-stone-800" />
                            </button>
                        </div>
                    )}
                </div>
            </div>
            </div>
            )}

            {showApiSettings && (
                <WorldApiSettings
                    apiConfig={apiConfig}
                    apiPresets={apiPresets}
                    current={worldApi}
                    onChoose={cfg => { setWorldApi(cfg); persistWorldApi(cfg); }}
                    onClose={() => setShowApiSettings(false)}
                />
            )}

            {view === 'list' && (
                <div
                    className="flex-1 overflow-y-auto no-scrollbar -ml-[var(--safe-left,0px)] -mr-[var(--safe-right,0px)] pl-[calc(1rem+var(--safe-left,0px))] pr-[calc(1rem+var(--safe-right,0px))] pt-1 space-y-3"
                    style={{ paddingBottom: 'calc(6rem + var(--safe-bottom, 0px))', boxSizing: 'border-box' }}
                >
                    {/* 游戏封面横幅（淡紫梦幻：月亮 + 云霭 + 星点） */}
                    <div className="relative rounded-3xl overflow-hidden p-5 shadow-[0_10px_30px_rgba(120,100,180,.25)]" style={{ background: 'linear-gradient(150deg,#8e83c4 0%,#a99fd6 52%,#ada8dc 100%)' }}>
                        <div className="absolute inset-0 pointer-events-none" style={{ backgroundImage: starsBg, animation: 'wh-twinkle 4s ease-in-out infinite' }} />
                        {/* 月亮 */}
                        <div className="absolute top-5 right-7 w-12 h-12 rounded-full pointer-events-none" style={{ background: 'radial-gradient(circle at 38% 35%,#fbf7ff,#d9d2ee 70%)', boxShadow: '0 0 26px 6px rgba(255,255,255,.4)' }} />
                        {/* 云霭 */}
                        <div className="absolute -bottom-3 -left-4 w-40 h-16 rounded-full bg-white/30 blur-xl pointer-events-none" />
                        <div className="absolute bottom-2 right-6 w-28 h-12 rounded-full bg-white/20 blur-lg pointer-events-none" />
                        <div className="relative">
                            <div className="text-[9px] font-black tracking-[0.45em] text-white/70 uppercase">World · Home</div>
                            <div className="text-[26px] font-black text-white font-serif tracking-[0.18em] mt-1" style={{ textShadow: '0 2px 14px rgba(90,60,140,.45)' }}>家　园</div>
                            <p className="text-xs leading-[1.7] text-white mt-2" style={{ textShadow: '0 1px 6px rgba(60,40,110,.5)' }}>
                                把同一世界观的角色放进一个世界，让他们在你不看的时候慢慢生活。
                                每次<b className="text-amber-100">观测</b>，世界推进一段（早/中/晚/凌晨）——每个角色独立演绎，绝不上帝视角；
                                NPC 由世界引擎一口气演完。所有故事都会写回各自的聊天与记忆。
                            </p>
                        </div>
                    </div>

                    {worlds.map(w => {
                        const ms = w.memberIds.map(id => characters.find(c => c.id === id)).filter(Boolean) as CharacterProfile[];
                        const night = isNightWorld(w);
                        return (
                            <button key={w.id} onClick={() => { setActiveId(w.id); setView('world'); trackEvent('进入家园世界'); }}
                                className="w-full rounded-2xl overflow-hidden text-left shadow-[0_6px_18px_rgba(120,100,180,.18)] active:scale-[0.99] transition-transform border border-white/70">
                                {/* 世界缩略天空（淡紫梦幻） */}
                                <div className="relative h-14 flex items-end px-3.5 pb-1.5" style={{ background: night ? 'linear-gradient(180deg,#3a3566,#5b5590)' : 'linear-gradient(180deg,#b3a6dd,#d8d2ee)' }}>
                                    {night && <div className="absolute inset-0" style={{ backgroundImage: starsBg }} />}
                                    <div className="relative flex -space-x-3 items-end">
                                        {ms.slice(0, 5).map(m => <ChibiFigure key={m.id} char={m} size={42} />)}
                                    </div>
                                    <div className="absolute top-2 right-3 flex items-center gap-1">
                                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${TIME_MODE_INFO[w.timeMode || 'real'].badge}`}>{TIME_MODE_INFO[w.timeMode || 'real'].short}</span>
                                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${MODE_INFO[w.mode].badge}`}>{MODE_INFO[w.mode].short}</span>
                                    </div>
                                </div>
                                <div className="bg-white/90 px-3.5 py-2.5 flex items-center">
                                    <div className="min-w-0">
                                        <div className="text-[14px] font-black font-serif text-stone-800 truncate">{w.name}</div>
                                        <div className="text-[11px] text-stone-500 mt-0.5">
                                            {ms.length} 位角色{w.npcs.length > 0 ? ` · ${w.npcs.length} 个NPC` : ''} · {worldTimeLabel(w)}
                                        </div>
                                    </div>
                                    <CaretRight size={14} className="text-stone-400 shrink-0 ml-auto" />
                                </div>
                            </button>
                        );
                    })}
                    {worlds.length === 0 && (
                        <button onClick={startCreate} className="w-full rounded-2xl border-2 border-dashed border-stone-300 py-10 text-stone-500 text-[13px] font-bold flex flex-col items-center gap-2 bg-white/40">
                            <Plus size={24} weight="bold" />创建第一个世界
                        </button>
                    )}
                </div>
            )}

            {view === 'edit' && draft && (
                <WorldEditor
                    draft={draft}
                    characters={characters}
                    apiConfig={resolvedApi}
                    addToast={addToast}
                    onSave={saveWorld}
                    onCancel={goBack}
                    onDelete={worlds.some(w => w.id === draft.id) ? () => deleteWorld(draft.id) : undefined}
                />
            )}

            {view === 'world' && active && (
                <WorldView
                    world={active}
                    characters={characters}
                    onEdit={() => { setDraft(active); setView('edit'); }}
                    onWorldUpdated={reload}
                    // 独立打开时顶栏已有返回键，头图里不再放第二个
                    onBack={embedded ? goBack : undefined}
                    topSafe={!!embedded}
                />
            )}
            {confirmDialog}
        </div>
    );
};

export default WorldHomeApp;
