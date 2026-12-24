import { loadCharacterContextMessages } from '../utils/chatContextRange';
import stardust from '../assets/textures/stardust.png';
import cubes from '../assets/textures/cubes.png';

import React, { useState, useEffect, useRef } from 'react';
import { useOS } from '../context/OSContext';
import { DB } from '../utils/db';
import { GameSession, GameTheme, CharacterProfile, GameLog, GameActionOption, GameSummary } from '../types';
import { ContextBuilder } from '../utils/context';
import { extractContent, extractJson } from '../utils/safeApi';
import { injectMemoryPalace } from '../utils/memoryPalace/pipeline';
import { trackEvent } from '../utils/analytics';
import Modal from '../components/os/Modal';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL } from '../components/character/CharacterGroupFilter';
import { Planet, RocketLaunch, Lightning, LockSimple, DiceFive, Toolbox, FloppyDisk, ArrowsClockwise, DoorOpen } from '@phosphor-icons/react';
import TokenImg from '../components/os/TokenImg';
import BackButton from '../components/os/BackButton';
import Switch from '../components/os/Switch';
import { swallowLiftClick } from '../components/novel/useSegmentMenuGesture';
import { displayGameLocation } from '../components/game/gameLocation';
import { MIN_FIXED_OUTPUT_TOKENS } from '../utils/outputLimit';
import { requestCompletion } from '../utils/chatCompletion';
import { dismissGeneration, getGenerationState, runGeneration, stopGeneration, type GenerationTurn } from '../utils/generationRuns';
import { useGeneration } from '../hooks/useGeneration';
import GenerationStatus from '../components/os/GenerationStatus';

// --- Themes Configuration (Enhanced) ---
const GAME_THEMES: Record<GameTheme, { bg: string, text: string, accent: string, font: string, border: string, cardBg: string, gradient: string, optionNormal: string, optionChaotic: string, optionEvil: string }> = {
    fantasy: {
        bg: 'bg-[#1a120b]',
        text: 'text-[#e5e5e5]',
        accent: 'text-[#fbbf24]',
        font: 'font-serif',
        border: 'border-[#78350f]',
        cardBg: 'bg-[#2a2018]',
        gradient: 'from-[#451a03] to-[#1a120b]',
        optionNormal: 'bg-[#451a03] border-[#78350f] text-[#fbbf24]',
        optionChaotic: 'bg-[#78350f] border-[#b45309] text-[#fcd34d]',
        optionEvil: 'bg-[#3f0f0f] border-[#7f1d1d] text-[#fca5a5]'
    },
    cyber: {
        bg: 'bg-[#020617]',
        text: 'text-[#94a3b8]',
        accent: 'text-[#22d3ee]',
        font: 'font-mono',
        border: 'border-[#1e293b]',
        cardBg: 'bg-[#0f172a]/80',
        gradient: 'from-[#0f172a] to-[#020617]',
        optionNormal: 'bg-[#0f172a] border-[#1e293b] text-[#22d3ee]',
        optionChaotic: 'bg-[#1e1b4b] border-[#4338ca] text-[#a78bfa]',
        optionEvil: 'bg-[#450a0a] border-[#7f1d1d] text-[#fca5a5]'
    },
    horror: {
        bg: 'bg-[#0f0000]',
        text: 'text-[#d4d4d8]',
        accent: 'text-[#ef4444]',
        font: 'font-serif',
        border: 'border-[#450a0a]',
        cardBg: 'bg-[#2b0e0e]',
        gradient: 'from-[#450a0a] to-[#000000]',
        optionNormal: 'bg-[#2b0e0e] border-[#450a0a] text-[#d4d4d8]',
        optionChaotic: 'bg-[#3f1d1d] border-[#7f1d1d] text-[#fda4af]',
        optionEvil: 'bg-[#450a0a] border-[#991b1b] text-[#ef4444]'
    },
    modern: {
        bg: 'bg-slate-50',
        text: 'text-slate-700',
        accent: 'text-blue-600',
        font: 'font-sans',
        border: 'border-slate-200',
        cardBg: 'bg-white',
        gradient: 'from-slate-100 to-white',
        optionNormal: 'bg-white border-slate-200 text-slate-600',
        optionChaotic: 'bg-yellow-50 border-yellow-200 text-yellow-700',
        optionEvil: 'bg-red-50 border-red-200 text-red-700'
    }
};

// 每累积这么多条「未归档日志」就触发一次自动总结
const AUTO_SUMMARY_THRESHOLD = 20;
// 自动总结失败后，再过这么多回合才重试
const SUMMARY_RETRY_TURNS = 10;
// 自动总结后保留最近这么多条日志不折叠，保证阅读与剧情连贯
const KEEP_RECENT_AFTER_SUMMARY = 4;
// AI 世界观生成的可选风格
const WORLD_STYLES = ['高奇幻', '赛博朋克', '克苏鲁恐怖', '武侠江湖', '末世废土', '校园日常', '悬疑推理', '蒸汽朋克', '西部拓荒', '宫廷权谋'];

// 鲁棒解析 AI 世界观生成结果。
// 兼容三种情况：① 期望的「标题：xxx === 正文」分隔格式；② 模型不听话仍吐 JSON
// （含被截断的残缺 JSON）；③ 完全无结构的纯文本。任何情况都不把脏标记露给用户。
const parseWorldGen = (raw: string): { title: string; worldSetting: string } => {
    let text = raw.trim();
    // 去掉可能的代码块围栏
    text = text.replace(/^```[a-zA-Z]*\s*/, '').replace(/```\s*$/, '').trim();

    let title = '';
    let worldSetting = '';

    // 情况②：看起来像 JSON（即使被截断）—— 用正则抠字段，不依赖 JSON.parse
    if (/"?worldSetting"?\s*:/.test(text) || /^\s*\{/.test(text)) {
        const tMatch = text.match(/"?title"?\s*:\s*"((?:[^"\\]|\\.)*)"/);
        // worldSetting 可能未闭合（被截断），所以允许匹配到结尾。失败兜底：从 worldSetting": " 之后切到末尾，剥掉可能的尾闭合符号。
        const wMatch = text.match(/"?worldSetting"?\s*:\s*"((?:[^"\\]|\\.)*?)(?:"\s*[},]|"\s*$|$)/);
        if (tMatch) title = tMatch[1];
        if (wMatch) {
            worldSetting = wMatch[1];
        } else {
            // 极端情况（尾部孤反斜杠等导致整段 wMatch 直接 null）：粗暴 slice 把 worldSetting": " 之后的尾巴当原文，杜绝 title 抠到但正文空的回归。
            const tailIdx = text.search(/"?worldSetting"?\s*:\s*"/);
            if (tailIdx >= 0) {
                worldSetting = text.slice(tailIdx).replace(/^"?worldSetting"?\s*:\s*"/, '').replace(/\\?"?\s*\}?\s*$/, '');
            }
        }
        // 还原被转义的字符：单次扫描，避免 `\\n`（被转义的反斜杠 + 字面 n）被先一步替换成 `\` + 换行。\\uXXXX 也顺手解码。
        const unescape = (s: string) => s
            .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
            .replace(/\\(["\\nt])/g, (_, c) => c === 'n' ? '\n' : c === 't' ? '\t' : c);
        title = unescape(title);
        worldSetting = unescape(worldSetting);
        // 只在 worldSetting 真抠到时早退，否则继续落到下面的原文 parser——避免 title 抠到、正文空时返回半截结果。
        if (worldSetting) return { title: title.trim(), worldSetting: worldSetting.trim() };
    }

    // 情况①：分隔符格式
    const titleMatch = text.match(/^\s*(?:标题|title)\s*[:：]\s*(.+)$/im);
    if (titleMatch) {
        title = titleMatch[1].trim().replace(/^[《"']|[》"']$/g, '');
        text = text.replace(titleMatch[0], '').trim();
    }
    // 去掉分隔线与可能的「世界观/正文」标签
    text = text.replace(/^\s*[=\-—]{2,}\s*$/m, '').trim();
    text = text.replace(/^\s*(?:世界观设定|世界观|正文|lore)\s*[:：]?\s*/i, '').trim();

    worldSetting = text;
    return { title: title.trim(), worldSetting: worldSetting.trim() };
};

// 投掷一颗 D20
const rollD20 = () => Math.floor(Math.random() * 20) + 1;
// 把骰点结果翻译成成功度描述，供 GM 判定
const rollFlavor = (n: number) => {
    if (n === 20) return '大成功(Critical Success)';
    if (n === 1) return '大失败(Critical Failure)';
    if (n >= 15) return '成功(Success)';
    if (n >= 8) return '勉强(Partial)';
    return '失败(Failure)';
};

// --- Markdown Renderer Component ---
const GameMarkdown: React.FC<{ content: string, theme: any, customStyle?: { fontSize: number, color: string } }> = ({ content, theme, customStyle }) => {
    // Helper: Parse Inline Styles (**bold**, *italic*, `code`)
    const parseInline = (text: string) => {
        const parts = text.split(/(\*\*.*?\*\*|\*.*?\*|`.*?`)/g);
        return parts.map((part, i) => {
            if (part.startsWith('**') && part.endsWith('**')) {
                return <strong key={i} className={`font-bold ${theme.accent}`}>{part.slice(2, -2)}</strong>;
            }
            if (part.startsWith('*') && part.endsWith('*')) {
                return <em key={i} className="italic opacity-70 text-[95%] mx-0.5">{part.slice(1, -1)}</em>;
            }
            if (part.startsWith('`') && part.endsWith('`')) {
                return <code key={i} className="bg-black/20 px-1 py-0.5 rounded font-mono text-[0.9em] opacity-90 mx-0.5">{part.slice(1, -1)}</code>;
            }
            return <span key={i}>{part}</span>;
        });
    };

    // Split by newlines to handle blocks
    const lines = content.split('\n');
    
    // Dynamic Style Object
    const styleObj = {
        fontSize: customStyle ? `${customStyle.fontSize}px` : undefined,
        color: customStyle?.color || undefined
    };

    return (
        <div className="space-y-[0.5em] text-justify leading-relaxed" style={styleObj}>
            {lines.map((line, i) => {
                const trimmed = line.trim();
                if (!trimmed) return <div key={i} className="h-[0.5em]"></div>;
                
                // Headers (Relative sizing)
                if (trimmed.startsWith('### ')) return <h3 key={i} className={`text-[1.1em] font-bold uppercase tracking-wider mt-[0.5em] mb-[0.2em] opacity-90 ${theme.accent}`}>{trimmed.slice(4)}</h3>;
                if (trimmed.startsWith('## ')) return <h3 key={i} className="text-[1.25em] font-bold mt-[0.6em] mb-[0.3em] opacity-95">{trimmed.slice(3)}</h3>;
                if (trimmed.startsWith('# ')) return <h3 key={i} className="text-[1.5em] font-black mt-[0.8em] mb-[0.5em] text-center border-b border-current pb-2 opacity-90">{trimmed.slice(2)}</h3>;
                
                // Blockquotes
                if (trimmed.startsWith('> ')) return <div key={i} className="border-l-2 border-current pl-3 py-1 my-2 italic opacity-70 text-[0.9em] bg-black/5 rounded-r">{parseInline(trimmed.slice(2))}</div>;
                
                // Lists
                if (trimmed.startsWith('- ') || trimmed.startsWith('• ')) {
                    return <div key={i} className="flex gap-2 pl-1"><span className={`opacity-50 ${theme.accent}`}>•</span><span>{parseInline(trimmed.slice(2))}</span></div>;
                }

                // Numbered list
                const numMatch = trimmed.match(/^(\d+)\.\s+(.*)/);
                if (numMatch) {
                    return <div key={i} className="flex gap-2 pl-1"><span className={`font-mono opacity-60 ${theme.accent}`}>{numMatch[1]}.</span><span>{parseInline(numMatch[2])}</span></div>;
                }

                // Separator
                if (trimmed === '---' || trimmed === '***') {
                    return <div key={i} className="h-px bg-current opacity-20 my-[1em]"></div>;
                }

                // Standard Paragraph
                return <div key={i}>{parseInline(trimmed)}</div>;
            })}
        </div>
    );
};

const turnKey = (gameId: string) => `game:turn:${gameId}`;
const summaryKey = (gameId: string) => `game:summary:${gameId}`;
const archiveKey = (gameId: string) => `game:archive:${gameId}`;
// 留在模块里：离开后生成照常跑，回来仍能重试、仍能取到结果
/** 最近一次开团填的内容 */
let createRequest: { title: string; world: string; theme: GameTheme; playerIds: string[]; diceDisabled: boolean; archiveMode: 'auto' | 'manual' } | null = null;
/** 没能写进存档的玩家行动：重试时重新提交它，而不是重推更早的一轮 */
const unsavedActions = new Map<string, string>();
/** 自动总结失败后还要隔几回合再试，免得接口有问题时每回合多花一次请求 */
const summaryCooldown = new Map<string, number>();
/** 归档写到一半没写完的：总结不再重新请求，已经写进聊天的角色不再写。lastLogId 变了说明又玩过，重新总结 */
const archiveProgress = new Map<string, { lastLogId?: string; createdAt: number; summary: string; sentTo: Set<string> }>();

/** 进度被回退、重置或删除：停掉按旧进度跑的，收起对着旧进度的失败提示和重试 */
const forgetRuns = (gameId: string) => {
    stopGeneration(turnKey(gameId));
    stopGeneration(summaryKey(gameId));
    for (const key of [turnKey, summaryKey, archiveKey]) dismissGeneration(key(gameId));
    unsavedActions.delete(gameId);
    summaryCooldown.delete(gameId);
    archiveProgress.delete(gameId);
};
/** 生成好还没填进表单的世界观；base 是发起时表单里的正文 */
let generatedWorld: { title: string; worldSetting: string; base: string } | null = null;

const GameApp: React.FC = () => {
    const { closeApp, characters, userProfile, apiConfig, addToast, updateCharacter, characterGroups } = useOS();
    const { requestConfirm, confirmDialog } = useConfirmDialog();
    const [view, setView] = useState<'lobby' | 'create' | 'play'>('lobby');
    const [games, setGames] = useState<GameSession[]>([]);
    const [activeGame, setActiveGame] = useState<GameSession | null>(null);
    const [lobbyPage, setLobbyPage] = useState(0); // 存档大厅分页（每页 5 条）
    
    // Creation State
    const [newTitle, setNewTitle] = useState('');
    const [newWorld, setNewWorld] = useState('');
    const [newTheme, setNewTheme] = useState<GameTheme>('fantasy');
    const [selectedPlayers, setSelectedPlayers] = useState<Set<string>>(new Set());
    const [playerGroupId, setPlayerGroupId] = useState(GROUP_FILTER_ALL); // 邀请队友的分组筛选
    // 世界观 AI 辅助生成
    const [worldStyle, setWorldStyle] = useState<string>('高奇幻');
    const [worldIdea, setWorldIdea] = useState('');        // 用户额外给的灵感/想法（可选）
    // 新游戏玩法设置
    const [newDiceDisabled, setNewDiceDisabled] = useState(false);            // 关闭骰子（默认每次直接成功）
    const [newArchiveMode, setNewArchiveMode] = useState<'auto' | 'manual'>('auto');
    const [showArchiveHelp, setShowArchiveHelp] = useState(false);            // 归档模式问号说明

    // Play State
    const [userInput, setUserInput] = useState('');
    const [showArchived, setShowArchived] = useState(false);    // 已归档剧情折叠展开
    const [expandedSummaries, setExpandedSummaries] = useState<Set<string>>(new Set()); // 每段总结对应原文的展开状态
    // 长按多选 → 转发到聊天
    const [selectMode, setSelectMode] = useState(false);
    const [selectedLogIds, setSelectedLogIds] = useState<Set<string>>(new Set());
    const [isForwarding, setIsForwarding] = useState(false);
    const [lastRoll, setLastRoll] = useState<number | null>(null); // 最近一次自动骰点结果（瞬时展示）
    const [lastTokenUsage, setLastTokenUsage] = useState<{prompt?: number, completion?: number, total: number} | null>(null);
    const [totalTokensUsed, setTotalTokensUsed] = useState(0);
    
    const activeGameIdRef = useRef<string | null>(null);
    activeGameIdRef.current = activeGame?.id ?? null;
    const viewRef = useRef(view);
    viewRef.current = view;
    /** 按库中最新的存档修改，界面只在还停在这一局时更新。存档已删除或 update 返回 null 时不写入。 */
    const patchGame = async (id: string, update: (current: GameSession) => GameSession | null) => {
        const saved = await DB.updateGame(id, update);
        if (saved && activeGameIdRef.current === id) setActiveGame(saved);
        return saved;
    };

    // 结果由生成任务写库；结束时重新读库刷新，发起它的可能是离开前的那份页面
    const refreshGames = async () => {
        const list = await loadGames();
        setActiveGame(prev => prev && (list.find(g => g.id === prev.id) ?? prev));
    };
    const onSettled = () => { void refreshGames(); };
    const activeGameId = activeGame?.id ?? '';
    const turnGen = useGeneration(turnKey(activeGameId), { onSettled });
    const isTyping = turnGen.running;
    useGeneration(summaryKey(activeGameId), { onSettled });
    const archiveGen = useGeneration(archiveKey(activeGameId));
    const createGen = useGeneration('game:create', { onSettled });
    const worldGen = useGeneration('game:world', { onSettled: outcome => { if (outcome === 'done') takeGeneratedWorld(); } });

    const takeGeneratedWorld = () => {
        if (!generatedWorld) return;
        const { title, worldSetting, base } = generatedWorld;
        generatedWorld = null;
        // 等待期间改过世界观的，两份都留着，由用户取舍
        setNewWorld(current => current === base || !current.trim() ? worldSetting : `${current}\n\n${worldSetting}`);
        if (title) setNewTitle(current => current.trim() ? current : title);
        addToast('世界观已生成，可继续编辑', 'success');
    };
    useEffect(() => { takeGeneratedWorld(); }, []);

    // [FIX] Use Container Ref instead of Element Ref for safer scrolling
    const logsContainerRef = useRef<HTMLDivElement>(null);

    // 长按删除存档卡片
    const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    // 长按日志进入多选
    const logPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    // UI Toggles
    const [showSystemMenu, setShowSystemMenu] = useState(false);
    const [showTools, setShowTools] = useState(false); // Default hidden
    const [showParty, setShowParty] = useState(true);  // Default visible
    const [uiSettings, setUiSettings] = useState<{fontSize: number, color: string}>({ fontSize: 14, color: '' });

    // SAN Lock: Sync from activeGame on load
    const [sanityLocked, setSanityLocked] = useState(false);
    useEffect(() => {
        if (activeGame) setSanityLocked(!!activeGame.sanityLocked);
    }, [activeGame?.id]);

    // 每次回到大厅都重读存档列表：列表若停在打开 App 那一刻，再点进去会拿旧进度继续玩，下一轮整份写库就把中间的进度盖掉
    // 人在大厅时后台回合或自动总结写完库，那两处也会重读
    useEffect(() => {
        if (view === 'lobby') loadGames();
    }, [view]);

    // 删除/新增存档后，把页码钳制在有效范围内
    const LOBBY_PAGE_SIZE = 5;
    useEffect(() => {
        const maxPage = Math.max(0, Math.ceil(games.length / LOBBY_PAGE_SIZE) - 1);
        if (lobbyPage > maxPage) setLobbyPage(maxPage);
    }, [games.length, lobbyPage]);

    // [FIX] Updated Auto-scroll logic: Use scrollTop on container
    useEffect(() => {
        if (view === 'play' && logsContainerRef.current) {
            // Use setTimeout to ensure render is complete, allowing smooth scroll to new bottom
            setTimeout(() => {
                if (logsContainerRef.current) {
                    logsContainerRef.current.scrollTo({
                        top: logsContainerRef.current.scrollHeight,
                        behavior: 'smooth'
                    });
                }
            }, 100);
        }
    }, [activeGame?.logs, view, isTyping, !!turnGen.failure]);

    const loadGames = async () => {
        const list = await DB.getAllGames();
        setGames(list.sort((a,b) => b.lastPlayedAt - a.lastPlayedAt));
        return list;
    };

    // --- Helper: Robust API Call ---
    const fetchGameAPI = async (gen: GenerationTurn, prompt: string, maxTokens: number = 8000, members: CharacterProfile[] = [], purpose: string = '跑团回合推进') => {
        const history = [{ role: 'user', content: '请按上述要求继续本轮游戏。' }];
        const messages = members.length ? ContextBuilder.buildGroupWorldbookRequest({ scene: 'apps.trpg', members, user: userProfile, history, scanMessages: [{ role: 'user', content: prompt }],
            render: (slots, turns) => [{ role: 'system', content: slots.before + prompt + slots.after }, ...turns],
        }) : [{ role: 'user', content: prompt }];
        const json = await requestCompletion(apiConfig, { messages, temperature: 0.9, max_tokens: maxTokens, stream: false }, {
            appId: 'game',
            appName: '跑团桌游',
            ...(members.length === 1 ? { charId: members[0].id, charName: members[0].name } : {}),
            purpose,
        }, gen.signal);

        if (json.usage?.total_tokens) {
            const usage = {
                prompt: json.usage.prompt_tokens || undefined,
                completion: json.usage.completion_tokens || undefined,
                total: json.usage.total_tokens
            };
            setLastTokenUsage(usage);
            setTotalTokensUsed(prev => prev + json.usage.total_tokens);
        }

        return json;
    };

    // --- Helper: Build Synchronized Context (Neural Link) ---
    const buildSyncContext = async (players: CharacterProfile[]) => {
        let fullContext = "";

        // [优化] 多人同场时，把"用户档案 / 共有世界观 / 被多名角色挂载的世界书"提取到顶部
        // 只铺一次，避免每个角色块里重复贴同一份世界书（去重，省 token 也防串台）。
        const sharedScene = ContextBuilder.buildGroupSharedScene(players.map(p => ({ ...p, mountedWorldbooks: [] })), userProfile, [], 'apps.trpg');
        if (sharedScene.text) {
            fullContext += `${sharedScene.text}\n`;
        }

        for (const p of players) {
            // 1. Base Context (Identity & Worldview)
            // false 仅省略传统详细日志，向量召回由核心上下文统一注入。
            await injectMemoryPalace(p);
            const core = (await ContextBuilder.buildCoreContext({ ...p, mountedWorldbooks: [] }, userProfile, false, undefined, {
                skipUserProfile: true,
                skipWorldview: sharedScene.worldviewIsShared,
                skipWorldbookIds: sharedScene.sharedWorldbookIds,
            }, { worldbookScene: 'apps.trpg' }));
            fullContext += `\n<<< 角色档案: ${p.name} (ID: ${p.id}) >>>\n本档案中的记忆仅属于 ${p.name}，不得挪用为其他角色的经历。\n${core}\n<<< ${p.name} 的角色档案结束 >>>\n`;

            // 2. Neural Link: Private Chat Sync
            try {
                const msgs = await loadCharacterContextMessages(p);
                const privateMsgs = msgs.filter(m => !m.groupId); // Only private chats (Neural Link needs full history)
                
                const lastMsg = privateMsgs[privateMsgs.length - 1];
                const now = Date.now();
                let status = "普通";
                let gapDesc = "未知";
                
                if (lastMsg) {
                    const diffMins = (now - lastMsg.timestamp) / 1000 / 60;
                    if (diffMins < 60) {
                        gapDesc = `刚刚 (${Math.floor(diffMins)}分钟前)`;
                        status = "热恋/熟络 (Hot)";
                    } else if (diffMins < 24 * 60) {
                        gapDesc = `今天 (${Math.floor(diffMins/60)}小时前)`;
                        status = "正常 (Normal)";
                    } else {
                        const days = Math.floor(diffMins / (24 * 60));
                        gapDesc = `${days}天前`;
                        status = "疏远 (Cold)";
                    }
                    
                    // Get last 8 messages for context
                    const recentLog = privateMsgs.slice(-8).map(m => 
                        `[${m.role === 'user' ? 'Me' : p.name}]: ${m.content.substring(0, 40).replace(/\n/g, ' ')}`
                    ).join('\n');
                    
                    fullContext += `
=== 神经链接 (Neural Link): 私聊记忆同步 ===
该角色与玩家的【私聊状态】：${gapDesc}
关系温度: ${status}
最近私聊话题 (作为后台记忆，不要直接复述，但要影响你的态度):
${recentLog}

【GM强制指令 (Meta Instruction)】: 
1. **打破第四面墙**: 允许角色表现出“正在和用户一起玩游戏”的意识。
2. **关系继承**: 
   - 如果状态是"Hot"，跑团时要更有默契，可以吐槽“刚才私聊时你不是这么说的”。
   - 如果状态是"Cold"，跑团时可以表现得生疏、傲娇或抱怨“好久不见怎么突然拉我来冒险”。
   - **绝对禁止**像陌生人一样对待玩家。你们是老相识。
=====================================\n`;
                } else {
                    fullContext += `[神经链接: 无私聊记录] (视为初次见面)\n`;
                }
            } catch (e) {
                console.error("Sync failed for", p.name, e);
            }
            fullContext += `<<< 档案结束 >>>\n`;
        }
        return fullContext;
    };

    // --- AI 世界观生成 (帮想不出剧本的用户起一个设定) ---
    const handleGenerateWorld = async () => {
        // 只报白名单里的固定风格；用户额外填的灵感是自由文本，一个字都不带
        trackEvent('用 AI 生成世界观', { style: WORLD_STYLES.includes(worldStyle) ? worldStyle : '其他' });
        const base = newWorld;
        await worldGen.run(`正在生成「${worldStyle}」世界`, async gen => {
            // [鲁棒性] 改用带分隔符的纯文本格式而非 JSON——即使被截断也能干净解析；
            // 不再限制字数，给足 token 防止半路砍断。
            const prompt = `你是一位资深的 TRPG（桌面跑团）剧本设计师。请按照指定风格，原创一个适合开团的世界观设定。
**风格基调**: ${worldStyle}
${worldIdea.trim() ? `**玩家的灵感/想法（请务必围绕它发挥）**: ${worldIdea.trim()}` : ''}

请严格按下面的纯文本格式输出，**不要用 JSON，不要代码块，不要额外说明**：

标题：<一个有吸引力的剧本标题>
===
<世界观正文。请写充分、生动，篇幅自由不设上限，包含：时代/地点背景与基调氛围、当前世界的核心矛盾或危机、玩家小队的处境与初始目标钩子、一两个可探索的悬念或势力。留足玩家发挥空间，不要写死结局。>`;

            const data = await fetchGameAPI(gen, prompt, 6000, [], '跑团世界观生成');
            const raw = (extractContent(data) || '').trim();
            const parsed = parseWorldGen(raw);
            if (!parsed.worldSetting) throw new Error('模型未返回世界观。请重试，或更换模型。');
            gen.commit();
            generatedWorld = { ...parsed, base };
        });
    };

    // --- Creation Logic ---
    const handleCreateGame = async () => {

        if (!newTitle.trim() || !newWorld.trim() || selectedPlayers.size === 0) {
            addToast('请填写完整信息并选择至少一名角色', 'error');
            return;
        }
        
        await createGame({ title: newTitle, world: newWorld, theme: newTheme, playerIds: Array.from(selectedPlayers), diceDisabled: newDiceDisabled, archiveMode: newArchiveMode });
    };

    const createGame = async (request: NonNullable<typeof createRequest>) => {
        createRequest = request;
        const { title: newTitle, world: newWorld, theme: newTheme, diceDisabled: newDiceDisabled, archiveMode: newArchiveMode } = request;
        const created = await createGen.run('正在生成序章', async gen => {
            const tempId = `game-${Date.now()}`;
            const players = characters.filter(c => request.playerIds.includes(c.id));
            
            // Build Context with Sync
            const playerContext = await buildSyncContext(players);

            // Generate Prologue Prompt
            const prompt = `### TRPG 序章生成 (Game Start)
**剧本标题**: ${newTitle}
**世界观设定**: ${newWorld}
**玩家**: ${userProfile.name}
**队友**: ${players.map(p => p.name).join(', ')}

### 角色数据 (包含私聊记忆)
${playerContext}

### 任务
你现在是 **Game Master (GM)**。请为这个冒险故事生成一个**精彩的开场 (Prologue)**。
1. **剧情描述**: 描述这个世界正在发生什么、小队所处的环境与正在逼近的事件。**先有世界，再有人**——开场不要围着玩家转，而是把舞台和危机铺开。
2. **角色反应**: 简要描述队友们的初始状态或第一句台词。请**务必**参考【神经链接】中的私聊状态来决定他们的态度；同时让每个角色展现**自己的性格与目的**，而不是一上来就众星捧月地讨好玩家。
3. **初始选项**: 给出三个玩家可以采取的行动选项${newDiceDisabled ? '（本场未启用骰子，玩家行动默认顺利成功，选项可以是各种有趣的方向）' : '（每个选项玩家执行时都会自动骰 D20 判定，因此选项应是"有成败风险的尝试"而非必然成功的动作）'}。

### 一致性自检 (Consistency Check)
输出前，请在心里核对：每个角色的台词/行为是否**只**来自 TA 自己的"角色档案"（性格、记忆、印象）？严禁把某个角色的记忆、口癖或人设安到另一个角色身上（防止"串台"）。

### 输出格式 (Strict JSON)
{
  "gm_narrative": "序章剧情描述...",
  "characters": [
    { "charId": "角色ID", "action": "初始动作", "dialogue": "第一句台词" }
  ],
  "startLocation": "起始地点名称",
  "suggested_actions": [
    { "label": "选项1 (中立/正直/推进剧情)", "type": "neutral" },
    { "label": "选项2 (乐子人/搞怪/出其不意)", "type": "chaotic" },
    { "label": "选项3 (邪恶/激进/贪婪)", "type": "evil" }
  ]
}`;

            const data = await fetchGameAPI(gen, prompt, 8000, players, '跑团开局');
            const rawContent = extractContent(data);
            if (!rawContent) throw new Error('模型未返回正文。请重试，或更换模型。');

            // Robust JSON extraction: handles code fences, trailing commas, extra prose
            const res = extractJson(rawContent);

            const initialLogs: GameLog[] = [];

            if (res) {
                // Structured response - use parsed JSON
                initialLogs.push({
                    id: 'init-gm',
                    role: 'gm',
                    content: `### 序章 · ${newTitle}\n\n${res.gm_narrative || '冒险开始了...'}`,
                    timestamp: Date.now()
                });

                if (Array.isArray(res.characters)) {
                    for (const charAct of res.characters) {
                        const char = players.find(p => p.id === charAct.charId || p.name === charAct.charId);
                        if (char) {
                            initialLogs.push({
                                id: `init-char-${char.id}`,
                                role: 'character',
                                speakerName: char.name,
                                content: `*${charAct.action || ''}* \n"${charAct.dialogue || ''}"`,
                                timestamp: Date.now()
                            });
                        }
                    }
                }
            } else {
                // JSON parse completely failed - use raw text as GM narrative anyway
                console.warn('[GameApp] JSON extraction failed, using raw text as narrative');
                initialLogs.push({
                    id: 'init-gm',
                    role: 'gm',
                    content: `### 序章 · ${newTitle}\n\n${rawContent}`,
                    timestamp: Date.now()
                });
            }

            const newGame: GameSession = {
                id: tempId,
                title: newTitle,
                theme: newTheme,
                worldSetting: newWorld,
                playerCharIds: request.playerIds,
                logs: initialLogs,
                status: {
                    location: res?.startLocation || '',
                    health: 100,
                    sanity: 100,
                    gold: 0,
                    inventory: []
                },
                suggestedActions: res?.suggested_actions || [],
                diceDisabled: newDiceDisabled,
                archiveMode: newArchiveMode,
                createdAt: Date.now(),
                lastPlayedAt: Date.now()
            };

            gen.commit();
            await DB.saveGame(newGame);
            createRequest = null;
            trackEvent('创建冒险开团', {
                theme: newTheme,
                dice: newDiceDisabled ? '关' : '开',
                archiveMode: newArchiveMode,
            });
            return newGame;
        });
        if (!created) return;
        // Reset form
        setNewTitle('');
        setNewWorld('');
        setWorldIdea('');
        setNewDiceDisabled(false);
        setNewArchiveMode('auto');
        setSelectedPlayers(new Set());
        // 已离开新建页的不拉回来，存档在大厅里
        if (viewRef.current === 'create') {
            setActiveGame(created);
            setView('play');
        } else {
            addToast(`《${created.title}》的序章已生成`, 'success');
        }
    };

    // --- SAN Lock Toggle ---
    const toggleSanityLock = async () => {
        const newVal = !sanityLocked;
        setSanityLocked(newVal);
        if (activeGame) {
            await patchGame(activeGame.id, current => ({ ...current, sanityLocked: newVal }));
            addToast(newVal ? 'SAN 值已锁定' : 'SAN 值已解锁', 'info');
        }
        trackEvent('切换 SAN 值锁定', { state: newVal ? '锁定' : '解锁' });
    };

    // --- Dice Toggle (关闭后行动不再自动骰 D20) ---
    const toggleDice = async () => {
        if (!activeGame) return;
        const newDisabled = !activeGame.diceDisabled;
        await patchGame(activeGame.id, current => ({ ...current, diceDisabled: newDisabled }));
        addToast(newDisabled ? '已关闭骰子，行动不再骰点' : '已开启骰子', 'info');
        trackEvent('切换骰子判定', { state: newDisabled ? '关' : '开' });
    };

    // --- Gameplay Logic ---
    // 同一局同一时间只推演一轮，由 runGeneration 按 key 上锁。
    // 重新推演时 baseGame 是截到最后一次行动为止的存档，replaceIds 是要换掉的旧旁白，新内容到手后才替换。
    const handleAction = async (actionText: string, isReroll: boolean = false, baseGame?: GameSession, replaceIds: ReadonlySet<string> = new Set()) => {
        const game = baseGame ?? activeGame;
        if (!game) return;
        const finalGame = await runGeneration(turnKey(game.id), 'GM 正在计算结果', gen => runTurn(gen, game, actionText, isReroll, replaceIds));
        if (finalGame) await runAutoSummaryIfNeeded(finalGame);
    };

    const runTurn = async (gen: GenerationTurn, initialGame: GameSession, actionText: string, isReroll: boolean, replaceIds: ReadonlySet<string>) => {
        let game = initialGame;
        let contextLogs = game.logs;
        const previousOptions = game.suggestedActions;
        let currentRoll: number | null = null;

        if (!isReroll) {
            const isSystemAction = actionText.startsWith('[System');
            // [优化] 每个玩家行动默认自动骰一颗 D20（不再需要主动点骰子）。
            // 系统消息不骰点；用户在设置里关闭骰子时也不骰点。
            if (!isSystemAction && actionText.trim() && !game.diceDisabled) {
                currentRoll = rollD20();
                setLastRoll(currentRoll);
                addToast(`D20 = ${currentRoll} · ${rollFlavor(currentRoll)}`, 'info');
            }

            // Standard Action: Append user log
            const userLog: GameLog = {
                id: `log-${Date.now()}`,
                role: isSystemAction ? 'system' : 'player',
                speakerName: userProfile.name,
                content: actionText,
                timestamp: Date.now(),
                diceRoll: currentRoll ? { result: currentRoll, max: 20 } : undefined
            };

            unsavedActions.set(game.id, actionText);
            const saved = await patchGame(game.id, current => ({
                ...current, logs: [...current.logs, userLog], lastPlayedAt: Date.now(), suggestedActions: [], // Clear options while thinking
            }));
            if (!saved) throw new Error('存档已不存在。');
            unsavedActions.delete(game.id);
            game = saved;
            contextLogs = saved.logs;
        }
        // 这一轮接在哪条记录后面：写回时它已不在存档里，说明进度被重置或回退过
        const anchorId = contextLogs[contextLogs.length - 1]?.id;

        setUserInput('');
        setLastTokenUsage(null);

        try {
            // 2. Build Context WITH RELATIONSHIP SYNC
            const players = characters.filter(c => game.playerCharIds.includes(c.id));
            const playerContext = await buildSyncContext(players);

            // 3. Build Status Warning
            let statusWarning = "";
            if (game.status.health <= 30) statusWarning += "\n[WARNING: LOW HP] 玩家濒临死亡，请描述极度的虚弱、伤痛、视野模糊或濒死体验。\n";
            if (game.status.sanity <= 30) statusWarning += "\n[WARNING: LOW SAN] 玩家理智崩溃中，请描述疯狂、幻听、幻视或不可名状的恐惧。\n";
            
            let gameOverTrigger = "";
            if (game.status.health <= 0 || game.status.sanity <= 0) {
                gameOverTrigger = "\n[GAME OVER TRIGGER] 玩家的生命值或理智值已归零。请生成一个悲惨或疯狂的结局 (Bad Ending)，结束本次冒险。\n";
            }

            // [优化] 历史记录：已归档的旧剧情用「前情提要」总结代替，未归档日志保留原文，
            //   并把每条玩家行动的骰点结果一并喂给 GM 用于判定（之前 GM 根本看不到骰点）。
            const serializeLog = (l: GameLog) => {
                const who = l.role === 'gm' ? 'GM' : (l.speakerName || 'System');
                const dice = l.diceRoll ? ` 〔D20=${l.diceRoll.result}/${rollFlavor(l.diceRoll.result)}〕` : '';
                return `[${who}]${dice}: ${l.content}`;
            };
            const summaries = game.summaries || [];
            const recapBlock = summaries.length > 0
                ? `### 前情提要 (Story So Far)\n${summaries.map((s, i) => `【第${i + 1}段】${s.content}`).join('\n\n')}\n\n`
                : '';
            const activeLogText = contextLogs.filter(l => !l.archived).map(serializeLog).join('\n');

            // 当前这步行动的判定提示：开了骰子按 D20 裁定；关了骰子默认直接成功
            const rollInstruction = currentRoll
                ? `\n### 本回合判定\n玩家这次行动掷出了 **D20 = ${currentRoll}（${rollFlavor(currentRoll)}）**。请据此裁定行动的成败与代价：20=出乎意料的大成功，1=灾难性大失败，高分顺利、低分受挫。让结果自然融入叙事，不要直接复述数字。\n`
                : (game.diceDisabled
                    ? `\n### 判定模式\n本场冒险未启用骰子，玩家的行动默认视为顺利成功（除非剧情逻辑上明显不可能）。请直接推进正向结果，不要用随机失败打断节奏。\n`
                    : '');

            const prompt = `### TRPG 跑团模式: ${game.title}
**当前剧本**: ${game.worldSetting}
**当前场景**: ${displayGameLocation(game.status.location) || '未定'}
**队伍资源**:
- HP: ${game.status.health}%
- SAN: ${game.status.sanity || 100}%
- GOLD: ${game.status.gold || 0}
- 物品: ${game.status.inventory.join(', ') || '空'}

${statusWarning}
${gameOverTrigger}

### 冒险小队 (The Party)
1. **${userProfile.name}** (玩家/User)
${players.map(p => `2. **${p.name}** (ID: ${p.id}) - 你的队友`).join('\n')}

### 角色档案 & 神经链接 (Character Sheets & Neural Links)
${playerContext}

${recapBlock}### 冒险记录 (Recent Log)
${activeLogText}
${rollInstruction}
### GM 指令 (Game Master Instructions)
你现在是这场跑团游戏的 **主持人 (GM)**。
**现在的状态**：这是一群真实的朋友（基于神经链接中的私聊关系）在一起玩跑团游戏。

**请遵循以下法则**：
1. **全员「入戏」 (Roleplay First)**:
   - 队友们是活生生的冒险者，但同时也带着私聊时的记忆和情感。
   - **拒绝机械感**: 他们应该主动观察环境、吐槽现状、互相开玩笑。
   - **私聊影响 (关键)**: 请根据【神经链接】中的“关系温度”和“最近话题”来调整每个角色的反应。
   - **队内互动**: 队友之间也可以有互动（比如A吐槽B的计划）。

2. **去玩家中心 · 让世界自己转 (关键)**:
   - **拒绝修罗场**: 队友们不是来讨好/争抢玩家的 NPC。不要让所有人都把注意力黏在玩家身上、抢着对玩家示好。
   - **各有所图**: 每个角色都带着**自己的目的、立场和情绪**行动，可以分歧、可以自顾自做事、可以暂时忽略玩家。
   - **因地制宜**: 同一个角色在战斗、社交、独处、危机等不同环境下应表现出**不同侧面**，而非一套反应走到底。
   - **剧情自驱**: 世界有自己的节奏——即使玩家什么都不做，也会有事件发生、势力推进、NPC 行动。主动推动主线。

3. **硬核 GM 风格**:
   - **制造冲突**: 不要让旅途一帆风顺。安排陷阱、突发战斗、尴尬的社交场面、或者道德困境。
   - **环境描写**: 描述光影、气味、声音，营造沉浸感。
   - **骰点判定**: 严格依据【本回合判定】的 D20 结果裁定成败，骰得低就要有真实代价。
   - **Markdown 排版**: 请在 \`gm_narrative\` 和 \`dialogue\` 中**积极使用 Markdown**。例如：使用 **加粗** 强调重点，使用 *斜体* 描述动作。

4. **生成选项 (Action Options)**:
   - 请根据当前局势，为玩家提供 3 个可选的行动建议（玩家选择后都会自动骰 D20，因此选项应是有成败风险的尝试）。

### 一致性自检 (Consistency Check)
输出前请最后核对一遍：每个角色的台词、记忆、口癖、性格是否**严格来自 TA 各自的"角色档案"**？绝不能把一个角色的记忆/人设/经历安到另一个角色身上（防止"串台"）。如发现串台，请改正后再输出。

### 输出格式 (Strict JSON)
请仅输出 JSON，不要包含 Markdown 代码块。
{
  "gm_narrative": "GM的剧情描述 (支持Markdown)...",
  "characters": [
    { 
      "charId": "角色ID (必须对应上方列表)", 
      "action": "动作描述", 
      "dialogue": "台词" 
    }
  ],
  "newLocation": "新地点 (可选)",
  "hpChange": 0,
  "sanityChange": 0,
  "goldChange": 0,
  "newItem": "获得物品 (可选)",
  "suggested_actions": [
    { "label": "选项1文本", "type": "neutral" },
    { "label": "选项2文本", "type": "chaotic" },
    { "label": "选项3文本", "type": "evil" }
  ]
}`;

            const data = await fetchGameAPI(gen, prompt, 8000, players, '跑团回合推进');
            const rawContent = extractContent(data);
            if (!rawContent) throw new Error('模型未返回正文。请重试，或更换模型。');

            // Robust JSON extraction
            const res = extractJson(rawContent);

            const newLogs: GameLog[] = [];

            if (res) {
                // Structured response - use parsed JSON
                if (res.gm_narrative) {
                    newLogs.push({
                        id: `gm-${Date.now()}`,
                        role: 'gm',
                        content: res.gm_narrative,
                        timestamp: Date.now()
                    });
                }

                if (Array.isArray(res.characters)) {
                    for (const charAct of res.characters) {
                        const char = players.find(p => p.id === charAct.charId || p.name === charAct.charId);
                        if (char) {
                            const combinedContent = `*${charAct.action || ''}* \n"${charAct.dialogue || ''}"`;
                            newLogs.push({
                                id: `char-${Date.now()}-${Math.random()}`,
                                role: 'character',
                                speakerName: char.name,
                                content: combinedContent,
                                timestamp: Date.now()
                            });
                        }
                    }
                }
            } else {
                // JSON parse completely failed - still show the raw text as GM narrative
                console.warn('[GameApp] JSON extraction failed, using raw text as narrative');
                newLogs.push({
                    id: `gm-${Date.now()}`,
                    role: 'gm',
                    content: rawContent,
                    timestamp: Date.now()
                });
            }

            if (!newLogs.length) throw new Error('模型返回的内容中没有剧情。请重试，或更换模型。');
            gen.commit();

            // 接到最新的存档后面：数值按这一轮的变化量加减，等待期间切换的骰子、SAN 锁保留
            const finalGame = await patchGame(game.id, current => {
                // 推演期间这局被重置或回退过：结果是按旧进度算的，写回会把清掉的内容复活，直接作废
                if (anchorId && !current.logs.some(l => l.id === anchorId)) return null;
                const status = { ...current.status };
                if (res?.newLocation) status.location = res.newLocation;
                if (res?.hpChange) status.health = Math.max(0, Math.min(100, (status.health || 100) + res.hpChange));
                if (res?.sanityChange && !current.sanityLocked) status.sanity = Math.max(0, Math.min(100, (status.sanity || 100) + res.sanityChange));
                if (res?.goldChange) status.gold = Math.max(0, (status.gold || 0) + res.goldChange);
                if (res?.newItem) status.inventory = [...status.inventory, res.newItem];
                return {
                    ...current,
                    logs: [...current.logs.filter(l => !replaceIds.has(l.id)), ...newLogs],
                    status,
                    suggestedActions: res?.suggested_actions || [],
                };
            });
            if (!finalGame) throw new Error('存档内容已变更，本次结果未写入。');
            return finalGame;
        } catch (e) {
            // 没推演成（失败或停止）：行动已记下，把行动建议放回来
            if (!isReroll && previousOptions?.length) {
                await patchGame(game.id, current => current.logs[current.logs.length - 1]?.id === anchorId ? { ...current, suggestedActions: previousOptions } : null)
                    .catch(error => console.warn('[GameApp] 行动建议没有放回存档', error));
            }
            throw e;
        }
    };

    // --- 自动总结 (每累积 AUTO_SUMMARY_THRESHOLD 条未归档日志触发一次) ---
    // 把旧剧情压缩成小说式「前情提要」，归档折叠原文（不删除），并把总结小卡片
    // 发送到参与角色的记忆与聊天上下文里。
    const runAutoSummaryIfNeeded = async (game: GameSession) => {
        const nonArchived = game.logs.filter(l => !l.archived);
        if (nonArchived.length < AUTO_SUMMARY_THRESHOLD) return;

        // 保留最近 KEEP_RECENT_AFTER_SUMMARY 条不折叠，保证连贯
        const toArchive = nonArchived.slice(0, nonArchived.length - KEEP_RECENT_AFTER_SUMMARY);
        if (toArchive.length < 6) return; // 太少不值得总结

        // 后台进行，不挡操作。失败只留日志，隔 SUMMARY_RETRY_TURNS 回合再试
        const cooldown = summaryCooldown.get(game.id) ?? 0;
        if (cooldown > 1) { summaryCooldown.set(game.id, cooldown - 1); return; }
        summaryCooldown.delete(game.id);
        const key = summaryKey(game.id);
        await runGeneration(key, '正在总结前文', async gen => {
            const players = characters.filter(c => game.playerCharIds.includes(c.id));
            const playerNames = players.map(p => p.name).join('、');
            const prevRecap = (game.summaries || []).map((s, i) => `【第${i + 1}段】${s.content}`).join('\n');

            const logText = toArchive.map(l => {
                const who = l.role === 'gm' ? 'GM' : (l.speakerName || 'System');
                return `[${who}]: ${l.content}`;
            }).join('\n');

            const prompt = `你是一位擅长写小说的记录者。请把下面这段 TRPG 跑团剧情，总结成一段**连贯、生动、像小说梗概一样**的前情提要。
${prevRecap ? `\n【已有前情（仅供衔接，不要重复）】\n${prevRecap}\n` : ''}
【本段需要总结的剧情记录】
${logText}

要求：
1. 用第三人称叙述，包含【起因 → 经过 → 结果】的来龙去脉。
2. 重点写清楚**人物之间的关系变化与各自的处境/情绪**（谁和谁更近了/起了冲突/暴露了什么）。
3. 控制在 200~350 字，文笔流畅，不要分点罗列，不要写"总结如下"之类的开场白。

直接输出总结正文：`;

            const data = await fetchGameAPI(gen, prompt, MIN_FIXED_OUTPUT_TOKENS, players, '跑团前情总结');
            const summaryText = (extractContent(data) || '').trim();
            if (!summaryText) throw new Error('模型未返回正文'); // 没有总结就不折叠原文

            const newSummary: GameSummary = {
                id: `sum-${Date.now()}`,
                content: summaryText,
                logCount: toArchive.length,
                logIds: toArchive.map(l => l.id),
                createdAt: Date.now(),
            };

            gen.commit();
            // 折叠归档原文（标记 archived，不删除）
            const archiveIds = new Set(toArchive.map(l => l.id));
            const updated = await patchGame(game.id, current =>
                // 要折叠的原文少了或已经折叠过，说明存档变过，这份总结对不上
                current.logs.filter(l => archiveIds.has(l.id) && !l.archived).length !== archiveIds.size ? null : {
                    ...current,
                    logs: current.logs.map(l => archiveIds.has(l.id) ? { ...l, archived: true } : l),
                    summaries: [...(current.summaries || []), newSummary],
                });
            if (!updated) return;

            // 归档模式决定是否把总结推送到角色 chatapp。
            // 'auto' 推送；'manual'（含旧存档无此字段者）不推送，仅手动归档时才送。
            if (updated.archiveMode === 'auto') {
                const now = new Date();
                const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
                const cardLine = `和【${playerNames}】一起玩《${game.title}》TRPG，${summaryText}`;
                for (const p of players) {
                    const mem = {
                        id: `mem-${Date.now()}-${Math.random()}`,
                        date: dateStr,
                        summary: cardLine,
                        mood: 'fun'
                    };
                    await updateCharacter(p.id, prev => ({ memories: [...(prev.memories || []), mem] }));
                    await DB.saveMessage({
                        charId: p.id,
                        role: 'system',
                        type: 'text',
                        content: `[TRPG 进度卡: 你正和${playerNames}玩《${game.title}》。${summaryText}]`
                    });
                }
                addToast('已自动总结并归档（已同步到角色聊天）', 'success');
            } else {
                addToast('已自动总结并归档前文', 'success');
            }
        });
        if (getGenerationState(key).status === 'failed') summaryCooldown.set(game.id, SUMMARY_RETRY_TURNS);
    };

    const handleReroll = async () => {
        if (!activeGame || isTyping) return;
        
        // Find index of last user/system action
        const logs = activeGame.logs;
        let lastUserIndex = -1;
        for (let i = logs.length - 1; i >= 0; i--) {
            if (logs[i].role === 'player' || logs[i].role === 'system') {
                lastUserIndex = i;
                break;
            }
        }

        if (lastUserIndex === -1) {
            addToast('暂无可重新推演的内容。', 'info');
            return;
        }

        // 上次没推演成时后面没有旁白可换，直接重试，不用确认
        const replaceIds = new Set(logs.slice(lastUserIndex + 1).map(l => l.id));
        if (replaceIds.size && !await requestConfirm({
            title: '重新生成上一轮？',
            message: '新的旁白与角色行动生成后，将替换上一轮的内容。',
            confirmText: '重新生成',
            variant: 'warning',
        })) return;

        // 推演只看到最后一次行动为止；旧的那轮留在存档和界面上，新内容到手才替换
        const rolledBackGame = { ...activeGame, logs: logs.slice(0, lastUserIndex + 1) };
        trackEvent('重新推演上一段剧情');
        await handleAction("", true, rolledBackGame, replaceIds);
    };

    const retryTurn = () => {
        const action = activeGame && unsavedActions.get(activeGame.id);
        void (action === undefined || action === null ? handleReroll() : handleAction(action));
    };

    const handleRollbackLog = async (index: number) => {
        if (!activeGame) return;
        if (!await requestConfirm({
            title: '回退到此条记录？',
            message: '此操作将删除该条记录之后的所有内容，但不会自动重置 HP / 物品状态，请手动调整。',
            confirmText: '确认回退',
            variant: 'danger',
        })) return;
        
        const keepUntil = activeGame.logs[index]?.id;
        forgetRuns(activeGame.id);
        await patchGame(activeGame.id, current => ({ ...current, logs: current.logs.slice(0, current.logs.findIndex(l => l.id === keepUntil) + 1) }));
        addToast('时间回溯成功', 'success');
        trackEvent('回退剧情到某条记录');
    };

    const handleRestart = async () => {
        if (!activeGame) return;
        if (!await requestConfirm({
            title: '重置当前游戏？',
            message: '当前游戏的全部进度、剧情记录与背包状态都将被清空，无法恢复。',
            confirmText: '确认重置',
            variant: 'danger',
        })) return;

        const initialLog: GameLog = {
            id: 'init',
            role: 'gm',
            content: `欢迎来到 "${activeGame.title}"。\n世界观载入中...\n${activeGame.worldSetting}`,
            timestamp: Date.now()
        };

        const resetGame: GameSession = {
            ...activeGame,
            logs: [initialLog],
            // 漏清 summaries 会让旧前情提要继续显示在「已归档剧情」并被注入下一轮 GM prompt → 串档。一并清掉 UI 展开状态。
            summaries: [],
            status: {
                location: '',
                health: 100,
                sanity: 100,
                gold: 0,
                inventory: []
            },
            suggestedActions: [],
            lastPlayedAt: Date.now()
        };

        forgetRuns(activeGame.id);
        await DB.saveGame(resetGame);
        setActiveGame(resetGame);
        setShowArchived(false);
        setExpandedSummaries(new Set());
        setShowSystemMenu(false);
        addToast('游戏已重置', 'success');
        trackEvent('重置本局冒险');
    };

    // "Leave" just goes back to lobby (Auto-save is handled by DB calls in handleAction)
    const handleLeave = () => {
        setActiveGame(null);
        setView('lobby');
        setShowSystemMenu(false);
    };

    const handleArchiveAndQuit = async () => {
        if (!activeGame) return;
        setShowSystemMenu(false);
        const gameId = activeGame.id;
        const archived = await archiveGen.run('正在传递记忆', async gen => {
            const players = characters.filter(c => activeGame.playerCharIds.includes(c.id));
            const playerNames = players.map(p => p.name).join('、');
            const lastLogId = activeGame.logs[activeGame.logs.length - 1]?.id;
            let progress = archiveProgress.get(gameId);
            if (!progress || progress.lastLogId !== lastLogId) {
                // Increase log context for summary
                const logText = activeGame.logs.slice(-30).map(l => `${l.role}: ${l.content}`).join('\n');
            
                const prompt = `Task: Summarize the key events of this TRPG session into a short clause (what happened).
Game: ${activeGame.title}
Logs:
${logText}
Output: A concise summary in Chinese (e.g. "探索了地牢并击败了史莱姆"). No preamble.`;

                const data = await fetchGameAPI(gen, prompt, 8000, players, '跑团结局结算');
                const text = extractContent(data);
                if (!text) throw new Error('模型未返回正文。请重试，或更换模型。');
                progress = { lastLogId, createdAt: Date.now(), summary: text.replace(/[。\.]$/, ''), sentTo: new Set() }; // Remove trailing dot
            }
            gen.commit();
            archiveProgress.set(gameId, progress);
            const { summary, createdAt, sentTo } = progress;

            // Format: 【角色名们】和【用户名】一起玩了xxx，发生了xxxx
            const memoryContent = `【${playerNames}】和【${userProfile.name}】一起玩了《${activeGame.title}》，发生了${summary}`;
            
            // Format: YYYY-MM-DD
            const now = new Date();
            const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

            for (const p of players) {
                // 1. Inject into Memory
                const mem = {
                    id: `mem-${createdAt}-${gameId}-${p.id}`,
                    date: dateStr,
                    summary: memoryContent,
                    mood: 'fun'
                };
                // 写库失败时内存里可能已经有这条，按编号去重；重存一次即可补上
                await updateCharacter(p.id, prev => ({ memories: [...(prev.memories || []).filter(m => m.id !== mem.id), mem] }));

                // 2. Inject into Context via System Message
                if (sentTo.has(p.id)) continue;
                await DB.saveMessage({
                    charId: p.id,
                    role: 'system',
                    type: 'text',
                    content: `[TRPG 归档提醒: 刚刚你们一起玩了《${activeGame.title}》。${summary}。]`
                });
                sentTo.add(p.id);
            }
            archiveProgress.delete(gameId);
            return true;
        });
        if (!archived) return;
        addToast('记忆传递完成 (Chat & Memory)', 'success');
        trackEvent('归档冒险并写进角色记忆');
        if (viewRef.current === 'play' && activeGameIdRef.current === gameId) {
            setView('lobby');
            setActiveGame(null);
        }
    };

    // --- 长按多选日志 → 转发到聊天 ---
    const startLogPress = (logId: string) => {
        if (selectMode) return;
        cancelLogPress();
        logPressTimer.current = setTimeout(() => {
            if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(30);
            setSelectMode(true);
            setSelectedLogIds(new Set([logId]));
        }, 500);
    };
    const cancelLogPress = () => {
        if (logPressTimer.current) { clearTimeout(logPressTimer.current); logPressTimer.current = null; }
    };
    const toggleSelectLog = (logId: string) => {
        setSelectedLogIds(prev => {
            const n = new Set(prev);
            n.has(logId) ? n.delete(logId) : n.add(logId);
            return n;
        });
    };
    const exitSelectMode = () => {
        setSelectMode(false);
        setSelectedLogIds(new Set());
    };

    // 把选中的剧情打包成 trpg_card，转发进每个参与角色的聊天上下文
    const handleForwardToChat = async () => {
        if (!activeGame || selectedLogIds.size === 0) return;
        setIsForwarding(true);
        try {
            const players = characters.filter(c => activeGame.playerCharIds.includes(c.id));
            // 按剧情原顺序取选中的日志（排除纯系统占位）
            const selected = activeGame.logs.filter(l => selectedLogIds.has(l.id) && l.role !== 'system');
            const excerpt = selected.map(l => ({
                role: l.role,
                speaker: l.role === 'gm' ? 'GM' : (l.speakerName || (l.role === 'player' ? userProfile.name : '')),
                text: l.content,
            }));
            const trpg = {
                gameTitle: activeGame.title,
                theme: activeGame.theme,
                userName: userProfile.name,
                partyNames: players.map(p => p.name),
                excerpt,
                count: excerpt.length,
            };
            for (const p of players) {
                await DB.saveMessage({
                    charId: p.id,
                    role: 'user',
                    type: 'trpg_card',
                    content: `[TRPG游戏片段]《${activeGame.title}》`,
                    metadata: { trpg },
                });
            }
            addToast(`已转发到 ${players.length} 位角色的聊天`, 'success');
            trackEvent('转发剧情片段到聊天');
            exitSelectMode();
        } catch (e: any) {
            addToast(`转发失败: ${e.message}`, 'error');
        } finally {
            setIsForwarding(false);
        }
    };

    const requestDeleteGame = async (id: string) => {
        if (!await requestConfirm({
            title: '删除存档？',
            message: '此存档的剧情记录和进度将一并删除，无法恢复。',
            confirmText: '删除',
            variant: 'danger',
        })) return;
        forgetRuns(id);
        await DB.deleteGame(id);
        setGames(prev => prev.filter(g => g.id !== id));
        addToast('存档已删除', 'success');
        trackEvent('删除跑团存档');
    };

    const handleDeleteGame = (e: React.MouseEvent, id: string) => {
        e.stopPropagation();
        void requestDeleteGame(id);
    };

    // 长按卡片删除：按住约 550ms 触发删除确认；抬手带出的 click 被吞掉，既不进存档也不会点到确认框上
    const startLongPress = (id: string, pointerId: number) => {
        cancelLongPress();
        longPressTimer.current = setTimeout(() => {
            swallowLiftClick(pointerId);
            if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(30);
            void requestDeleteGame(id);
        }, 550);
    };
    const cancelLongPress = () => {
        if (longPressTimer.current) {
            clearTimeout(longPressTimer.current);
            longPressTimer.current = null;
        }
    };
    const handleCardOpen = (g: GameSession) => {
        setActiveGame(g);
        setView('play');
        trackEvent('打开存档继续冒险');
    };

    // --- Renderers ---

    // 1. Lobby View (Redesigned)
    if (view === 'lobby') {
        return (
            <div className="h-full w-full bg-[#0a0a0a] flex flex-col font-sans relative overflow-hidden">
                {/* Ambient Background */}
                <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-indigo-900/20 via-slate-900/50 to-black z-0"></div>
                <div className="absolute inset-0 z-0 opacity-20" style={{ backgroundImage: `url("${stardust}")` }}></div>

                {/* Header */}
                <div className="shrink-0 z-10" data-statusbar-tone="light" style={{ paddingTop: 'var(--chrome-top)' }}>
                    <div className="flex items-center justify-between px-6 py-3">
                        <BackButton onClick={closeApp} className="text-white/70" />
                        <span className="font-black tracking-[0.2em] text-xl text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-pink-600">TRPG ADVENTURE</span>
                        <button onClick={() => setView('create')} className="w-10 h-10 rounded-full bg-white/10 backdrop-blur-md flex items-center justify-center text-white border border-white/10 shadow-lg active:scale-95 transition-all hover:bg-white/20">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                        </button>
                    </div>
                </div>

                {/* Games Grid */}
                <div className="px-6 pt-6 pb-2 flex-1 overflow-y-auto no-scrollbar z-10 space-y-4">
                    <GenerationStatus generation={createGen} onRetry={() => { if (createRequest) void createGame(createRequest); }} layout="inline" tone="dark" />
                    {games.length === 0 && (
                        <div className="flex flex-col items-center justify-center h-64 text-slate-500 gap-4">
                            <div className="w-20 h-20 rounded-full bg-white/5 flex items-center justify-center border border-white/5 animate-pulse"><Planet size={48} className="text-indigo-400" /></div>
                            <div className="text-center space-y-1.5">
                                <p className="text-sm font-bold text-white/70 tracking-wider">还没有冒险</p>
                                <p className="text-xs text-white/60">点右上角的 + 创建一个世界，邀请角色一起跑团</p>
                            </div>
                        </div>
                    )}
                    {games.slice(lobbyPage * LOBBY_PAGE_SIZE, lobbyPage * LOBBY_PAGE_SIZE + LOBBY_PAGE_SIZE).map(g => {
                        const themeStyle = GAME_THEMES[g.theme] || GAME_THEMES.fantasy;
                        const lightCard = g.theme === 'modern';
                        return (
                            <div
                                key={g.id}
                                onClick={() => handleCardOpen(g)}
                                onPointerDown={(e) => startLongPress(g.id, e.pointerId)}
                                onPointerUp={cancelLongPress}
                                onPointerLeave={cancelLongPress}
                                onPointerCancel={cancelLongPress}
                                onContextMenu={(e) => e.preventDefault()}
                                className={`relative overflow-hidden rounded-2xl p-5 cursor-pointer group active:scale-[0.98] transition-all border border-white/5 hover:border-white/20 shadow-lg select-none`}
                            >
                                {/* Card Background */}
                                <div className={`absolute inset-0 bg-gradient-to-br ${themeStyle.gradient} opacity-80 group-hover:opacity-100 transition-opacity`}></div>
                                <div className="absolute inset-0 opacity-10" style={{ backgroundImage: `url("${cubes}")` }}></div>
                                
                                <div className="relative z-10 flex flex-col gap-2">
                                    <div className="flex justify-between items-start">
                                        <h3 className={`font-bold text-lg leading-tight font-serif ${lightCard ? 'text-slate-800' : 'text-white drop-shadow-md'}`}>{g.title}</h3>
                                        <span className={`text-[11px] px-2 py-0.5 rounded border uppercase font-mono tracking-wider ${lightCard ? 'border-slate-400 text-slate-700 bg-white/60' : 'border-white/20 text-white/80 bg-black/20'}`}>{g.theme}</span>
                                    </div>
                                    
                                    <p className={`text-xs line-clamp-2 leading-relaxed italic font-serif border-l-2 pl-2 ${lightCard ? 'text-slate-700 border-slate-400' : 'text-white/60 border-white/20'}`}>
                                        "{g.worldSetting}"
                                    </p>
                                    
                                    <div className="flex justify-between items-end mt-2 pt-2 border-t border-white/10">
                                        <div className="flex -space-x-2">
                                            {characters.filter(c => g.playerCharIds.includes(c.id)).map(c => (
                                                <TokenImg key={c.id} value={c.avatar} className="w-8 h-8 rounded-full border-2 border-black/50 object-cover shadow-sm" />
                                            ))}
                                        </div>
                                        <div className={`text-[11px] font-mono ${lightCard ? 'text-slate-700' : 'text-white/60'}`}>
                                            {new Date(g.lastPlayedAt).toLocaleDateString()}
                                        </div>
                                    </div>
                                </div>

                                {/* 只给鼠标用：触屏长按卡片删除；悬停才出现的按钮会让 iOS 吃掉第一次点按 */}
                                <button onClick={(e) => handleDeleteGame(e, g.id)} className="hidden [@media(hover:hover)]:block absolute top-2 right-2 p-2 text-white/20 hover:text-red-400 z-20 opacity-0 group-hover:opacity-100 transition-opacity">
                                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4"><path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" /></svg>
                                </button>
                            </div>
                        );
                    })}
                </div>

                {/* Pager (每页 5 条) */}
                {games.length > LOBBY_PAGE_SIZE && (() => {
                    const totalPages = Math.ceil(games.length / LOBBY_PAGE_SIZE);
                    return (
                        <div className="flex items-center justify-center gap-4 px-6 pb-[calc(1rem+var(--safe-bottom,0px))] pt-2 shrink-0 z-10">
                            <button
                                onClick={() => setLobbyPage(p => Math.max(0, p - 1))}
                                disabled={lobbyPage === 0}
                                className="w-9 h-9 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-white/70 active:scale-95 transition-all disabled:opacity-25 hover:bg-white/10"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" /></svg>
                            </button>
                            <div className="flex items-center gap-1.5">
                                {Array.from({ length: totalPages }).map((_, i) => (
                                    <button
                                        key={i}
                                        onClick={() => setLobbyPage(i)}
                                        className={`relative before:absolute before:-inset-x-[3px] before:-inset-y-[17px] before:content-[''] rounded-full transition-all ${i === lobbyPage ? 'w-5 h-1.5 bg-purple-400' : 'w-1.5 h-1.5 bg-white/25 hover:bg-white/40'}`}
                                    />
                                ))}
                            </div>
                            <button
                                onClick={() => setLobbyPage(p => Math.min(totalPages - 1, p + 1))}
                                disabled={lobbyPage >= totalPages - 1}
                                className="w-9 h-9 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-white/70 active:scale-95 transition-all disabled:opacity-25 hover:bg-white/10"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" /></svg>
                            </button>
                        </div>
                    );
                })()}

                {confirmDialog}
            </div>
        );
    }

    // 2. Create View
    if (view === 'create') {
        const THEME_META: Record<GameTheme, { label: string; en: string; gradient: string }> = {
            fantasy: { label: '奇幻', en: 'FANTASY', gradient: 'from-amber-700 to-orange-900' },
            cyber: { label: '赛博', en: 'CYBER', gradient: 'from-cyan-600 to-indigo-900' },
            horror: { label: '恐怖', en: 'HORROR', gradient: 'from-red-800 to-black' },
            modern: { label: '现代', en: 'MODERN', gradient: 'from-sky-500 to-slate-700' },
        };
        const canStart = newTitle.trim() && newWorld.trim() && selectedPlayers.size > 0;
        const playerChars = filterCharactersByGroup(characters, characterGroups, playerGroupId); // 邀请队友：按分组筛选后的候选
        return (
            <div className="h-full w-full bg-[#0a0a0a] text-white flex flex-col font-sans relative overflow-hidden">
                {/* Ambient Background */}
                <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-indigo-900/30 via-slate-900/40 to-black z-0"></div>
                <div className="absolute inset-0 z-0 opacity-20" style={{ backgroundImage: `url("${stardust}")` }}></div>

                {/* Header */}
                <div className="shrink-0 z-10 short-kb:hidden" data-statusbar-tone="light" style={{ paddingTop: 'var(--chrome-top)' }}>
                    <div className="flex items-center px-5 py-3">
                        <BackButton onClick={() => setView('lobby')} className="text-white/70" />
                        <span className="font-black tracking-[0.15em] text-base ml-1 mb-1 text-transparent bg-clip-text bg-gradient-to-r from-purple-300 to-pink-500">创建新世界</span>
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto px-5 pb-6 space-y-5 z-10 no-scrollbar">
                    {/* 剧本标题 */}
                    <div>
                        <label className="text-[11px] font-bold text-white/60 uppercase tracking-wider block mb-2">剧本标题</label>
                        <input value={newTitle} onChange={e => setNewTitle(e.target.value)} className="w-full bg-white/5 border border-white/10 rounded-2xl px-4 py-3.5 text-sm text-white placeholder-white/25 focus:border-purple-400/60 focus:bg-white/10 outline-none transition-all" placeholder="例如：勇者斗恶龙" />
                    </div>

                    {/* 世界观设定 */}
                    <div>
                        <label className="text-[11px] font-bold text-white/60 uppercase tracking-wider block mb-2">世界观设定 (Lore)</label>
                        <textarea value={newWorld} onChange={e => setNewWorld(e.target.value)} className="w-full h-36 bg-white/5 border border-white/10 rounded-2xl px-4 py-3.5 text-sm leading-relaxed text-white placeholder-white/25 focus:border-purple-400/60 focus:bg-white/10 outline-none resize-none transition-all" placeholder="描述你的世界... 也可使用下方的 AI 生成" />

                        {/* AI 世界观生成面板 */}
                        <div className="mt-3 rounded-2xl p-4 bg-gradient-to-br from-purple-500/10 to-pink-500/5 border border-purple-400/20 backdrop-blur-sm">
                            <div className="flex items-center gap-2 mb-3">
                                <span className="w-1 h-3.5 rounded-full bg-gradient-to-b from-purple-400 to-pink-400"></span>
                                <span className="text-xs font-bold text-purple-200">AI 辅助编写</span>
                            </div>

                            {/* 风格选择 */}
                            <div className="grid grid-cols-4 gap-1.5 mb-3">
                                {WORLD_STYLES.map(s => (
                                    <button
                                        key={s}
                                        onClick={() => setWorldStyle(s)}
                                        className={`px-1 py-2 rounded-lg text-xs font-medium border transition-all active:scale-95 ${worldStyle === s ? 'bg-purple-500 text-white border-purple-400 shadow-lg shadow-purple-500/30' : 'bg-white/5 text-white/60 border-white/10 hover:bg-white/10'}`}
                                    >{s}</button>
                                ))}
                            </div>

                            {/* 额外灵感输入 (可选) */}
                            <input
                                value={worldIdea}
                                onChange={e => setWorldIdea(e.target.value)}
                                className="w-full bg-black/30 border border-white/10 rounded-xl px-3 py-2.5 text-xs text-white placeholder-white/25 focus:border-purple-400/60 outline-none transition-all mb-3"
                                placeholder="补充想法 (可选，如：主角是失忆的赏金猎人)"
                            />

                            <button
                                onClick={handleGenerateWorld}
                                disabled={worldGen.running}
                                className="w-full text-xs font-bold py-2.5 rounded-xl bg-gradient-to-r from-purple-500 to-pink-500 text-white active:scale-95 transition-transform flex items-center justify-center gap-2 disabled:opacity-60 shadow-lg shadow-purple-500/20"
                            >
                                生成世界观
                            </button>
                            <GenerationStatus generation={worldGen} onRetry={() => { void handleGenerateWorld(); }} layout="inline" tone="dark" className="mt-2" />
                        </div>
                    </div>

                    {/* 画风主题 */}
                    <div>
                        <label className="text-[11px] font-bold text-white/60 uppercase tracking-wider block mb-2">画风主题</label>
                        <div className="grid grid-cols-4 gap-2">
                            {(['fantasy', 'cyber', 'horror', 'modern'] as GameTheme[]).map(t => {
                                const meta = THEME_META[t];
                                const active = newTheme === t;
                                return (
                                    <button key={t} onClick={() => setNewTheme(t)} className={`relative overflow-hidden rounded-xl py-4 flex flex-col items-center gap-0.5 border transition-all active:scale-95 ${active ? 'border-white/60 ring-1 ring-white/40' : 'border-white/10'}`}>
                                        <div className={`absolute inset-0 bg-gradient-to-br ${meta.gradient} ${active ? 'opacity-90' : 'opacity-40'} transition-opacity`}></div>
                                        <span className="relative text-sm font-bold tracking-wide">{meta.label}</span>
                                        <span className="relative text-[8px] font-mono tracking-[0.2em] opacity-70">{meta.en}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* 玩法设置 */}
                    <div>
                        <label className="text-[11px] font-bold text-white/60 uppercase tracking-wider block mb-2">玩法设置</label>
                        <div className="rounded-2xl border border-white/10 bg-white/5 divide-y divide-white/10">
                            {/* 骰子开关 */}
                            <div className="flex items-center justify-between p-4">
                                <div className="flex flex-col">
                                    <span className="text-sm font-medium flex items-center gap-1.5"><DiceFive size={16} weight="fill" /> 骰子判定 (D20)</span>
                                    <span className="text-xs text-white/60 mt-0.5">{newDiceDisabled ? '已关闭：行动默认直接成功' : '开启：每次行动自动骰点定成败'}</span>
                                </div>
                                <button
                                    onClick={() => setNewDiceDisabled(v => !v)}
                                    role="switch"
                                    aria-checked={!newDiceDisabled}
                                    className={`relative before:absolute before:-inset-y-2 before:inset-x-0 before:content-[''] w-12 h-6 rounded-full transition-colors shrink-0 ${newDiceDisabled ? 'bg-white/15' : 'bg-emerald-500'}`}
                                >
                                    <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${newDiceDisabled ? '' : 'translate-x-6'}`}></span>
                                </button>
                            </div>

                            {/* 归档模式 */}
                            <div className="p-4">
                                <div className="flex items-center gap-1.5 mb-2.5">
                                    <span className="text-sm font-medium">归档模式</span>
                                    <button onClick={() => setShowArchiveHelp(v => !v)} className="relative before:absolute before:-inset-3 before:content-[''] w-4 h-4 rounded-full border border-white/30 text-white/70 text-[11px] leading-none flex items-center justify-center hover:bg-white/10 transition-colors">?</button>
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        onClick={() => setNewArchiveMode('auto')}
                                        className={`rounded-xl p-2.5 text-left border transition-all active:scale-95 ${newArchiveMode === 'auto' ? 'border-purple-400 bg-purple-500/15' : 'border-white/10 bg-white/5'}`}
                                    >
                                        <div className="text-xs font-bold">自动归档</div>
                                        <div className="text-xs text-white/60 mt-0.5 leading-snug">满20条总结，并同步到角色聊天</div>
                                    </button>
                                    <button
                                        onClick={() => setNewArchiveMode('manual')}
                                        className={`rounded-xl p-2.5 text-left border transition-all active:scale-95 ${newArchiveMode === 'manual' ? 'border-purple-400 bg-purple-500/15' : 'border-white/10 bg-white/5'}`}
                                    >
                                        <div className="text-xs font-bold">手动归档</div>
                                        <div className="text-xs text-white/60 mt-0.5 leading-snug">满20条总结，不同步到角色聊天</div>
                                    </button>
                                </div>
                                {showArchiveHelp && (
                                    <div className="mt-2.5 text-xs text-white/70 leading-relaxed bg-black/30 rounded-xl p-3 space-y-1.5 border border-white/10">
                                        <p>两种模式都会<b className="text-white/70">每满 20 条剧情自动总结一次</b>，总结会一直保留在游戏的前情提要里，GM 也会一直记得。区别只在于：</p>
                                        <p><b className="text-purple-300">自动归档</b>：每次总结会<b className="text-white/70">立即同步到参与角色的聊天 App</b>（角色会"记得"和你跑过团）。</p>
                                        <p><b className="text-purple-300">手动归档</b>：自动总结<b className="text-white/70">不会</b>同步到角色的聊天，仅当你在菜单中点击「归档记忆并退出」时，才会将整段经历同步到角色聊天。</p>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* 邀请玩家 */}
                    <div>
                        <label className="text-[11px] font-bold text-white/60 uppercase tracking-wider block mb-2 flex items-center justify-between">
                            <span>邀请队友</span>
                            {selectedPlayers.size > 0 && <span className="text-purple-300 normal-case font-mono">已选 {selectedPlayers.size} 人</span>}
                        </label>
                        {characters.length === 0 ? (
                            <p className="text-xs text-white/60 py-4 text-center bg-white/5 rounded-xl border border-white/10">暂无角色，请先创建角色</p>
                        ) : (
                            <>
                            {/* 分组筛选（没建分组时不渲染）：只影响可选项的显示，不影响已勾选队友 */}
                            <CharacterGroupFilterBar characters={characters} groups={characterGroups} dark value={playerGroupId} onChange={setPlayerGroupId} className="mb-2.5" />
                            {playerChars.length === 0 ? (
                                <p className="text-xs text-white/60 py-4 text-center bg-white/5 rounded-xl border border-white/10">该分组暂无角色</p>
                            ) : (
                            <div className="grid grid-cols-4 gap-3">
                                {playerChars.map(c => {
                                    const sel = selectedPlayers.has(c.id);
                                    return (
                                        <div key={c.id} onClick={() => { const s = new Set(selectedPlayers); if(s.has(c.id)) s.delete(c.id); else s.add(c.id); setSelectedPlayers(s); }} className={`flex flex-col items-center p-2 rounded-2xl border cursor-pointer transition-all active:scale-95 ${sel ? 'border-purple-400 bg-purple-500/15' : 'border-white/5 hover:bg-white/5'}`}>
                                            <div className="relative">
                                                <TokenImg value={c.avatar} className={`w-12 h-12 rounded-full object-cover transition-all ${sel ? 'ring-2 ring-purple-400 ring-offset-2 ring-offset-[#0a0a0a]' : 'opacity-80'}`} />
                                                {sel && <div className="absolute -bottom-0.5 -right-0.5 w-4 h-4 bg-purple-500 rounded-full flex items-center justify-center border-2 border-[#0a0a0a]"><svg viewBox="0 0 20 20" fill="currentColor" className="w-2.5 h-2.5 text-white"><path fillRule="evenodd" d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z" clipRule="evenodd" /></svg></div>}
                                            </div>
                                            <span className={`text-[11px] mt-2 truncate w-full text-center font-medium ${sel ? 'text-purple-200' : 'text-white/60'}`}>{c.name}</span>
                                        </div>
                                    );
                                })}
                            </div>
                            )}
                            </>
                        )}
                    </div>
                </div>

                {/* 底部开始按钮 */}
                <div className="p-4 short:py-2 short:pb-[max(0.5rem,var(--safe-bottom,0px))] short-kb:hidden pb-[calc(1rem+var(--safe-bottom,0px))] border-t border-white/5 bg-black/40 backdrop-blur-md z-10">
                    <GenerationStatus generation={createGen} onRetry={() => { void handleCreateGame(); }} layout="inline" tone="dark" className="mb-3" />
                    <button
                        onClick={handleCreateGame}
                        disabled={createGen.running || !canStart}
                        className={`w-full py-3.5 font-bold rounded-2xl shadow-lg active:scale-95 transition-all flex items-center justify-center gap-2 ${canStart ? 'bg-gradient-to-r from-purple-500 to-pink-500 text-white shadow-purple-500/30' : 'bg-white/10 text-white/30'}`}
                    >
                        <RocketLaunch size={18} /> 开始冒险
                    </button>
                </div>
            </div>
        );
    }

    // 3. Play View
    if (!activeGame) return null;
    const theme = GAME_THEMES[activeGame.theme];
    const activePlayers = characters.filter(c => activeGame.playerCharIds.includes(c.id));

    // [FIX] Changed from absolute inset-0 to h-full relative to fix overscroll and height layout issues
    return (
        <div className={`h-full w-full relative flex flex-col ${theme.bg} ${theme.text} ${theme.font} transition-colors duration-500 overflow-hidden`}>
            
            {/* Header */}
            <div className={`sully-side-bleed border-b ${theme.border} shrink-0 bg-opacity-90 backdrop-blur z-20 relative short-kb:hidden`} data-statusbar-tone={activeGame.theme === 'modern' ? undefined : 'light'} style={{ paddingTop: 'var(--chrome-top)' }}>
                <div className="flex items-center justify-between px-4 py-3 short:py-1">
                    <div className="flex items-center gap-2">
                        <BackButton onClick={handleLeave} />
                        <div className="flex flex-col mb-0.5">
                            <span className="font-bold text-sm tracking-wide line-clamp-1 max-w-[150px]">{activeGame.title}</span>
                            <div className="flex items-center gap-2">
                                {displayGameLocation(activeGame.status.location) && (
                                    <span className="text-[11px] opacity-80 flex items-center gap-1">
                                        <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse"></span>
                                        {displayGameLocation(activeGame.status.location)}
                                    </span>
                                )}
                                {/* token 用量只在这里显示一处：本局累计 */}
                                {lastTokenUsage && <span className="text-[10px] opacity-80 font-mono inline-flex items-center gap-0.5"><Lightning size={10} weight="fill" />{totalTokensUsed} tok</span>}
                            </div>
                        </div>
                    </div>

                    <div className="flex gap-1 mb-1">
                        {/* Toggle Party HUD */}
                        <button onClick={() => setShowParty(!showParty)} className={`p-2 rounded ${activeGame.theme === 'modern' ? 'hover:bg-black/5' : 'hover:bg-white/10'} active:scale-95 transition-transform ${showParty ? theme.accent : 'opacity-50'}`}>
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-6 h-6"><path strokeLinecap="round" strokeLinejoin="round" d="M18 18.72a9.094 9.094 0 0 0 3.741-.479 3 3 0 0 0-4.682-2.72m.94 3.198.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0 1 12 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 0 1 6 18.719m12 0a5.971 5.971 0 0 0-.941-3.197m0 0A5.995 5.995 0 0 0 12 12.75a5.995 5.995 0 0 0-5.058 2.772m0 0a3 3 0 0 0-4.681 2.72 8.986 8.986 0 0 0 3.74.477m.94-3.197a5.971 5.971 0 0 0-.94 3.197M15 6.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm6 3a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Zm-13.5 0a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Z" /></svg>
                        </button>
                        <button onClick={() => { setShowSystemMenu(true); trackEvent('打开跑团系统菜单'); }} className={`p-2 -mr-2 rounded ${activeGame.theme === 'modern' ? 'hover:bg-black/5' : 'hover:bg-white/10'} active:scale-95 transition-transform`}>
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-6 h-6"><path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" /></svg>
                        </button>
                    </div>
                </div>
            </div>

            {/* --- NEW: Party HUD (Collapsible) --- */}
            {showParty && (
                <div className={`sully-side-bleed flex gap-4 p-3 short:py-1 short-kb:!hidden overflow-x-auto no-scrollbar border-b ${theme.border} ${activeGame.theme === 'modern' ? 'bg-slate-100/90' : 'bg-black/20'} backdrop-blur-sm z-10 shrink-0 animate-slide-down`}>
                    {/* User Avatar */}
                    <div className="relative group shrink-0">
                        <TokenImg value={userProfile.avatar} className={`w-10 h-10 short:w-7 short:h-7 rounded-full border-2 ${activeGame.theme === 'modern' ? 'border-slate-300' : 'border-white/20'} object-cover shadow-sm`} />
                        <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 bg-black/60 text-white text-[10px] px-1.5 rounded-full backdrop-blur-sm whitespace-nowrap">我</div>
                    </div>
                    {/* Teammates */}
                    {activePlayers.map(p => (
                        <div key={p.id} className="relative group shrink-0 cursor-pointer active:scale-95 transition-transform">
                            <TokenImg value={p.avatar} className={`w-10 h-10 short:w-7 short:h-7 rounded-full border-2 ${activeGame.theme === 'modern' ? 'border-slate-300 group-hover:border-slate-400' : 'border-white/20 group-hover:border-white/50'} object-cover shadow-sm transition-colors`} />
                            <div className="absolute inset-0 rounded-full ring-2 ring-transparent group-hover:ring-green-400/50 transition-all"></div>
                            {/* Simple Status Indicator (Green Dot) */}
                            <div className={`absolute bottom-0 right-0 w-2.5 h-2.5 bg-green-500 rounded-full border-2 ${activeGame.theme === 'modern' ? 'border-white' : 'border-black/50'} shadow-sm animate-pulse`}></div>
                        </div>
                    ))}
                </div>
            )}

            {/* Stats HUD */}
            <div className={`sully-side-bleed px-4 py-2 short:py-1 short-kb:hidden border-b ${theme.border} ${activeGame.theme === 'modern' ? 'bg-white/80' : 'bg-black/10'} backdrop-blur-sm z-10 shrink-0`}>
                <div className="grid grid-cols-3 gap-2">
                    <div className={`flex flex-col short:flex-row short:justify-center short:gap-2 items-center rounded p-1 short:py-0 border ${activeGame.theme === 'modern' ? 'bg-red-50 border-red-200' : 'bg-red-500/20 border-red-500/30'}`}>
                        <span className={`text-[11px] font-bold uppercase ${activeGame.theme === 'modern' ? 'text-red-700' : 'text-red-300'}`}>HP (生命)</span>
                        <span className={`text-xs font-mono font-bold ${activeGame.theme === 'modern' ? 'text-red-700' : 'text-red-100'}`}>{activeGame.status.health || 100}</span>
                    </div>
                    <div
                        onClick={toggleSanityLock}
                        className={`flex flex-col short:flex-row short:justify-center short:gap-2 items-center rounded p-1 short:py-0 border cursor-pointer active:scale-95 transition-all ${activeGame.theme === 'modern' ? `bg-blue-50 ${sanityLocked ? 'border-blue-500 ring-1 ring-blue-400/50' : 'border-blue-200'}` : `bg-blue-500/20 ${sanityLocked ? 'border-blue-400 ring-1 ring-blue-400/50' : 'border-blue-500/30'}`}`}
                    >
                        <span className={`text-[11px] font-bold uppercase flex items-center gap-1 ${activeGame.theme === 'modern' ? 'text-blue-600' : 'text-blue-300'}`}>
                            SAN (理智) {sanityLocked && <LockSimple size={10} weight="fill" className={`${activeGame.theme === 'modern' ? 'text-blue-500' : 'text-blue-400'} inline`} />}
                        </span>
                        <span className={`text-xs font-mono font-bold ${activeGame.theme === 'modern' ? 'text-blue-700' : 'text-blue-100'}`}>{activeGame.status.sanity || 100}</span>
                    </div>
                    <div className={`flex flex-col short:flex-row short:justify-center short:gap-2 items-center rounded p-1 short:py-0 border ${activeGame.theme === 'modern' ? 'bg-amber-50 border-amber-200' : 'bg-yellow-500/20 border-yellow-500/30'}`}>
                        <span className={`text-[11px] font-bold uppercase ${activeGame.theme === 'modern' ? 'text-amber-700' : 'text-yellow-300'}`}>GOLD (金币)</span>
                        <span className={`text-xs font-mono font-bold ${activeGame.theme === 'modern' ? 'text-amber-800' : 'text-yellow-100'}`}>{activeGame.status.gold || 0}</span>
                    </div>
                </div>
            </div>

            {/* Stage / Log Area */}
            <div 
                ref={logsContainerRef} // [FIX] Attach Ref to scrollable container
                className="flex-1 overflow-y-auto p-4 space-y-6 no-scrollbar relative animate-fade-in"
            >
                {/* 已归档剧情 (自动总结后折叠灰显，不删除) */}
                {(activeGame.logs.some(l => l.archived) || (activeGame.summaries && activeGame.summaries.length > 0)) && (() => {
                    const archivedLogs = activeGame.logs.filter(l => l.archived);
                    const summaries = activeGame.summaries || [];
                    // 把每段总结与它覆盖的原文对应起来：优先用 logIds，旧总结回退为按 logCount 顺序切分
                    let cursor = 0;
                    const groups = summaries.map((s, si) => {
                        let logs: GameLog[];
                        if (s.logIds && s.logIds.length) {
                            const idset = new Set(s.logIds);
                            logs = archivedLogs.filter(l => idset.has(l.id));
                        } else {
                            logs = archivedLogs.slice(cursor, cursor + s.logCount);
                        }
                        cursor += logs.length;
                        return { summary: s, logs, index: si };
                    });
                    const covered = new Set(groups.flatMap(g => g.logs.map(l => l.id)));
                    const orphanLogs = archivedLogs.filter(l => !covered.has(l.id));

                    const renderLogs = (logs: GameLog[]) => (
                        <div className={`pl-3 border-l-2 ${theme.border} space-y-1.5 mt-2`}>
                            {logs.map((log, li) => (
                                <div key={log.id || li} className="text-sm leading-relaxed break-words" data-game-archived-log={log.id}>
                                    <span className="font-bold opacity-70">{log.role === 'gm' ? 'GM' : (log.speakerName || 'System')}: </span>
                                    <GameMarkdown content={log.content} theme={theme} />
                                </div>
                            ))}
                        </div>
                    );

                    return (
                        <div className="my-2">
                            <button
                                onClick={() => setShowArchived(v => !v)}
                                className={`w-full text-xs py-2 px-3 rounded-lg border border-dashed ${theme.border} opacity-80 hover:opacity-100 transition-opacity flex items-center justify-center gap-2 font-mono`}
                            >
                                已归档 {archivedLogs.length} 条剧情 · {summaries.length} 段前情提要 {showArchived ? '（点击折叠）' : '（点击展开）'}
                            </button>
                            {showArchived && (
                                <div className="mt-3 space-y-4">
                                    {groups.map(g => {
                                        const open = expandedSummaries.has(g.summary.id);
                                        return (
                                            <div key={g.summary.id} className="space-y-2">
                                                {/* 该段原文（默认折叠，可展开） */}
                                                <button
                                                    onClick={() => setExpandedSummaries(prev => { const n = new Set(prev); n.has(g.summary.id) ? n.delete(g.summary.id) : n.add(g.summary.id); return n; })}
                                                    className={`relative before:absolute before:inset-x-0 before:-inset-y-2.5 before:content-[''] w-full text-left text-xs font-mono opacity-80 hover:opacity-90 transition-opacity flex items-center gap-1.5`}
                                                >
                                                    <span>{open ? '▾' : '▸'}</span>
                                                    <span>第 {g.index + 1} 段 · 完整原文 {g.logs.length} 条 {open ? '' : '(点击展开)'}</span>
                                                </button>
                                                {open && <div>{renderLogs(g.logs)}</div>}
                                                {/* 原文下面就是这段的总结 */}
                                                <div className={`p-4 rounded-lg border ${theme.border} ${theme.cardBg} text-xs italic leading-relaxed opacity-80`}>
                                                    <div className="text-[11px] font-bold uppercase tracking-widest mb-1 not-italic opacity-90">前情提要 · 第 {g.index + 1} 段</div>
                                                    <GameMarkdown content={g.summary.content} theme={theme} />
                                                </div>
                                            </div>
                                        );
                                    })}
                                    {/* 尚未被总结覆盖的归档原文（极少见，做个兜底） */}
                                    {orphanLogs.length > 0 && (
                                        <div className="opacity-50">{renderLogs(orphanLogs)}</div>
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })()}

                {activeGame.logs.map((log, i) => {
                    if (log.archived) return null; // 归档日志在上方折叠区块渲染
                    const isGM = log.role === 'gm';
                    const isSystem = log.role === 'system';
                    const isCharacter = log.role === 'character';
                    const charInfo = isCharacter ? activePlayers.find(p => p.name === log.speakerName) : null;

                    let inner: React.ReactNode;
                    if (isSystem) {
                        inner = (
                            <div className="flex flex-col items-center my-4 animate-fade-in gap-1 group">
                                <span className="text-xs opacity-80 border-b border-dashed border-current pb-0.5 font-mono">{log.content}</span>
                                <button onClick={() => handleRollbackLog(i)} className={`relative before:absolute before:-top-1 before:-bottom-5 before:-inset-x-2 before:content-[''] text-xs ${activeGame.theme === 'modern' ? 'text-red-600' : 'text-red-400'} [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 transition-opacity hover:underline`}>回退到此处</button>
                            </div>
                        );
                    } else if (isGM) {
                        inner = (
                            <div className="animate-fade-in my-4 group relative">
                                <div className={`p-5 rounded-lg border-2 ${theme.border} ${theme.cardBg} shadow-sm relative mx-auto w-full text-sm`}>
                                    <div className="absolute -top-3 left-4 bg-inherit px-2 text-[10px] font-bold uppercase tracking-widest opacity-80 border border-inherit rounded">Game Master</div>
                                    <GameMarkdown content={log.content} theme={theme} customStyle={uiSettings} />
                                </div>
                                <button onClick={() => handleRollbackLog(i)} className={`before:absolute before:-top-1 before:-bottom-4 before:-inset-x-1 before:content-[''] relative ml-auto mt-1 block text-xs px-2 py-0.5 rounded [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 transition-opacity ${activeGame.theme === 'modern' ? 'bg-red-100 text-red-700 hover:bg-red-200' : 'bg-red-900/50 text-red-200 hover:bg-red-800'}`}>Rollback</button>
                            </div>
                        );
                    } else if (isCharacter && charInfo) {
                        inner = (
                            <div className="flex gap-3 animate-slide-up group relative">
                                <TokenImg value={charInfo.avatar} className={`w-10 h-10 rounded-full object-cover border ${theme.border} shrink-0 mt-1`} />
                                <div className="flex flex-col max-w-[85%]">
                                    <span className="text-[11px] font-bold opacity-80 mb-1 ml-1">{charInfo.name}</span>
                                    <div className={`px-4 py-2 rounded-2xl rounded-tl-none text-sm ${theme.cardBg} border ${theme.border} shadow-sm relative`}>
                                        <GameMarkdown content={log.content} theme={theme} customStyle={uiSettings} />
                                    </div>
                                    <button onClick={() => handleRollbackLog(i)} className={`relative before:absolute before:-top-1 before:-bottom-5 before:-inset-x-2 before:content-[''] self-start mt-1 text-xs ${activeGame.theme === 'modern' ? 'text-red-600' : 'text-red-400'} [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 transition-opacity hover:underline`}>回退</button>
                                </div>
                            </div>
                        );
                    } else {
                        // Player (User) Log
                        inner = (
                            <div className="flex flex-col items-end animate-slide-up group relative">
                                <div className="flex items-center gap-2 mb-1">
                                    <span className={`text-[11px] font-bold opacity-80`}>{log.speakerName}</span>
                                    {log.diceRoll && (
                                        <span className={`text-[11px] px-1.5 rounded font-mono ${activeGame.theme === 'modern' ? 'bg-amber-100 text-amber-700' : 'bg-white/20 text-yellow-500'}`}>
                                            <DiceFive size={12} weight="fill" className="inline" /> {log.diceRoll.result}
                                        </span>
                                    )}
                                </div>
                                <div className={`px-4 py-2 rounded-2xl rounded-tr-none text-sm bg-orange-600 text-white shadow-md max-w-[85%]`}>
                                    {log.content}
                                </div>
                                <button onClick={() => handleRollbackLog(i)} className={`relative before:absolute before:-top-1 before:-bottom-5 before:-inset-x-2 before:content-[''] mt-1 text-xs ${activeGame.theme === 'modern' ? 'text-red-600' : 'text-red-400'} [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 transition-opacity hover:underline`}>回退</button>
                            </div>
                        );
                    }

                    const selected = selectedLogIds.has(log.id);
                    return (
                        <div
                            key={log.id || i}
                            onPointerDown={() => startLogPress(log.id)}
                            onPointerUp={cancelLogPress}
                            onPointerLeave={cancelLogPress}
                            onPointerCancel={cancelLogPress}
                            onClick={() => { if (selectMode) toggleSelectLog(log.id); }}
                            onContextMenu={(e) => { if (selectMode) e.preventDefault(); }}
                            className={`relative ${selectMode ? `cursor-pointer rounded-xl px-1 transition-all ${selected ? 'ring-2 ring-purple-400 bg-purple-500/10' : activeGame.theme === 'modern' ? 'hover:bg-slate-900/[0.04]' : 'hover:bg-white/[0.03]'}` : ''}`}
                        >
                            {selectMode && (
                                <div className={`absolute left-0 top-1/2 -translate-y-1/2 z-30 w-5 h-5 rounded-full border-2 flex items-center justify-center ${selected ? 'bg-purple-500 border-purple-400' : activeGame.theme === 'modern' ? 'border-slate-400 bg-white/90' : 'border-white/40 bg-black/40'}`}>
                                    {selected && <svg viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3 text-white"><path fillRule="evenodd" d="M16.7 5.3a1 1 0 0 1 0 1.4l-7.5 7.5a1 1 0 0 1-1.4 0l-3.5-3.5a1 1 0 1 1 1.4-1.4l2.8 2.79 6.8-6.79a1 1 0 0 1 1.4 0Z" clipRule="evenodd"/></svg>}
                                </div>
                            )}
                            <div className={selectMode ? 'pointer-events-none select-none pl-5' : ''}>
                                {inner}
                            </div>
                        </div>
                    );
                })}
                {isTyping && (
                    <div className="flex items-center gap-3 pl-2">
                        <span role="status" className="text-xs opacity-80 animate-pulse font-mono">GM 正在计算结果...</span>
                        <button onClick={turnGen.stop} disabled={!turnGen.canStop} className={`min-h-[40px] rounded-xl border ${theme.border} px-4 text-xs font-bold active:scale-95 transition-transform disabled:invisible`}>停止</button>
                    </div>
                )}
                {turnGen.failure && <GenerationStatus generation={turnGen} onRetry={retryTurn} tone={activeGame.theme === 'modern' ? 'light' : 'dark'} text={{ lead: 'GM 掉线了。' }} />}
                <GenerationStatus generation={archiveGen} onRetry={() => { void handleArchiveAndQuit(); }} layout="inline" tone={activeGame.theme === 'modern' ? 'light' : 'dark'} />
                
                {/* [FIX] Removed logsEndRef usage */}
            </div>

            {/* 多选转发操作栏 */}
            {selectMode && (
                <div className={`p-4 short:pt-2 pb-[calc(1rem+var(--safe-bottom,0px))] short:pb-[max(0.5rem,var(--safe-bottom,0px))] border-t ${theme.border} ${activeGame.theme === 'modern' ? 'bg-white/95' : 'bg-black/50'} backdrop-blur shrink-0 z-20 flex items-center gap-3 animate-slide-down`}>
                    <button onClick={exitSelectMode} className={`px-4 h-11 rounded-xl border text-sm font-bold active:scale-95 transition-transform ${activeGame.theme === 'modern' ? 'border-slate-300 text-slate-600' : 'border-white/15 text-white/70'}`}>取消</button>
                    <span className={`text-xs flex-1 text-center ${activeGame.theme === 'modern' ? 'text-slate-600' : 'text-white/70'}`}>已选 {selectedLogIds.size} 条 · 长按可多选剧情</span>
                    <button
                        onClick={handleForwardToChat}
                        disabled={selectedLogIds.size === 0 || isForwarding}
                        className="px-5 h-11 rounded-xl bg-gradient-to-r from-purple-500 to-pink-500 text-white text-sm font-bold active:scale-95 transition-transform disabled:opacity-40 flex items-center gap-2 shadow-lg shadow-purple-500/20"
                    >
                        {isForwarding ? <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div> 转发中...</> : '转发到聊天'}
                    </button>
                </div>
            )}

            {/* Controls */}
            {/* 底部 pb-[calc(1rem+var(--safe-bottom,0px))] 让内容避开 home 条（--safe-bottom 见 index.html，iOS PWA 下有 JS probe 兜底）*/}
            <div className={`sully-side-bleed p-4 short:pt-2 pb-[calc(1rem+var(--safe-bottom,0px))] short:pb-[max(0.5rem,var(--safe-bottom,0px))] border-t ${theme.border} bg-opacity-90 backdrop-blur shrink-0 z-20 transition-colors duration-500 ${selectMode ? 'hidden' : ''}`}>
                
                {/* AI Suggested Options Area */}
                {activeGame.suggestedActions && activeGame.suggestedActions.length > 0 && !isTyping && (
                    <div className={`flex gap-2 mb-3 short:mb-1.5 overflow-x-auto no-scrollbar pb-1 short:pb-0 short-kb:!hidden ${showTools ? 'short:hidden' : ''}`}>
                        {activeGame.suggestedActions.map((opt, idx) => {
                            let styleClass = theme.optionNormal;
                            if (opt.type === 'chaotic') styleClass = theme.optionChaotic;
                            if (opt.type === 'evil') styleClass = theme.optionEvil;
                            
                            return (
                                <button 
                                    key={idx} 
                                    onClick={() => handleAction(opt.label)}
                                    className={`flex-1 min-w-[100px] text-xs p-2 short:py-1 rounded-lg border ${styleClass} hover:opacity-80 active:scale-95 transition-all text-left leading-tight shadow-sm`}
                                >
                                    <span className="block short:inline short:mr-1.5 font-bold opacity-90 uppercase text-[10px] mb-0.5 tracking-wider">{opt.type}</span>
                                    {opt.label}
                                </button>
                            );
                        })}
                    </div>
                )}

                {/* Collapsible Action Toolbar — 快捷动作 (执行时自动骰 D20) */}
                {showTools && (
                    <div className="flex flex-wrap short:flex-nowrap gap-2 mb-3 short:mb-1.5 short-kb:!hidden animate-fade-in items-center">
                        <span className={`text-xs opacity-80 flex items-center gap-1 basis-full short:basis-auto short:shrink-0 ${activeGame.diceDisabled ? 'opacity-80 line-through' : theme.accent}`}>
                            <DiceFive size={16} weight="fill" /> {activeGame.diceDisabled ? '骰子已关' : '自动骰点'}
                            {!activeGame.diceDisabled && lastRoll !== null && <span className="font-mono font-bold no-underline">上次 {lastRoll}</span>}
                        </span>
                        {['调查', '攻击', '交涉', '潜行', '逃跑'].map(action => (
                            <button key={action} disabled={isTyping} onClick={() => handleAction(action)} className={`flex-1 px-3 py-2 rounded border ${theme.border} ${activeGame.theme === 'modern' ? 'hover:bg-slate-100' : 'hover:bg-white/10'} text-xs font-bold transition-colors active:scale-95 disabled:opacity-40`}>{action}</button>
                        ))}
                    </div>
                )}

                <div className="flex gap-2 items-end">
                    {/* Toggle Tools Button */}
                    <button 
                        onClick={() => setShowTools(!showTools)}
                        className={`p-3 h-12 short:h-10 short:py-2 rounded-xl border ${theme.border} ${activeGame.theme === 'modern' ? 'hover:bg-slate-100' : 'hover:bg-white/10'} active:scale-95 transition-transform flex items-center justify-center ${showTools ? (activeGame.theme === 'modern' ? 'bg-slate-200/80' : 'bg-white/20') : ''}`}
                    >
                        <Toolbox size={22} />
                    </button>

                    {/* Reroll Button (Context Sensitive) */}
                    {!isTyping && activeGame.logs.length > 0 && (
                        <button 
                            onClick={() => { void handleReroll(); }}
                            className={`p-3 h-12 short:h-10 short:py-2 rounded-xl border ${theme.border} ${activeGame.theme === 'modern' ? 'hover:bg-slate-100' : 'hover:bg-white/10'} active:scale-95 transition-transform flex items-center justify-center`}
                            title="重新生成上一轮"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5 opacity-70"><path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" /></svg>
                        </button>
                    )}

                    <textarea 
                        value={userInput} 
                        onChange={e => setUserInput(e.target.value)} 
                        // Removed onKeyDown Enter submission
                        placeholder="你打算做什么..." 
                        className={`flex-1 border ${theme.border} rounded-xl px-3 py-3 short:py-2.5 outline-none text-sm resize-none h-12 short:h-10 leading-tight transition-colors ${activeGame.theme === 'modern' ? 'bg-white text-slate-800 placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-blue-200' : 'bg-black/20 placeholder-opacity-30 placeholder-current focus:bg-black/40'}`}
                    />
                    <button onClick={() => handleAction(userInput)} disabled={isTyping} className={`${theme.accent} font-bold text-sm px-4 h-12 short:h-10 rounded-xl active:scale-95 transition-all flex items-center justify-center disabled:opacity-40 ${activeGame.theme === 'modern' ? 'bg-blue-50 hover:bg-blue-100' : 'bg-white/10 hover:bg-white/20'}`}>
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M6 12 3.269 3.125A59.769 59.769 0 0 1 21.485 12 59.768 59.768 0 0 1 3.27 20.875L5.999 12Zm0 0h7.5" /></svg>
                    </button>
                </div>
            </div>

            {/* System Menu Modal */}
            <Modal isOpen={showSystemMenu} title="系统菜单" onClose={() => setShowSystemMenu(false)}>
                {/* 菜单项多，按钮压成紧凑高度，让整块在常见屏高下一屏放得下，不必滚到底才看见最后一项 */}
                <div className="space-y-3">
                    {/* UI Settings */}
                    <div className="bg-slate-100 p-3 rounded-xl space-y-3">
                        <div className="text-xs text-slate-600 font-bold">阅读设置</div>
                        <div className="flex items-center gap-3">
                            <span className="text-xs text-slate-600 w-8">字号</span>
                            <input 
                                type="range" 
                                min="12" 
                                max="24" 
                                step="1"
                                value={uiSettings.fontSize} 
                                onChange={e => setUiSettings({...uiSettings, fontSize: parseInt(e.target.value)})} 
                                className="flex-1 h-1.5 bg-slate-300 rounded-lg appearance-none cursor-pointer accent-orange-500" 
                            />
                            <span className="text-xs font-mono text-slate-600 w-6 text-right">{uiSettings.fontSize}</span>
                        </div>
                        <div className="flex items-center gap-3">
                            <span className="text-xs text-slate-600 w-8">颜色</span>
                            {/* 全站没有自定义取色器，这里沿用原生的；只露出一块色块，并钉住浅色 color-scheme，弹出的系统面板跟白底菜单一致 */}
                            <input 
                                type="color" 
                                value={uiSettings.color || '#e5e5e5'} 
                                onChange={e => setUiSettings({...uiSettings, color: e.target.value})} 
                                aria-label="文字颜色"
                                className="w-9 h-7 shrink-0 rounded-lg cursor-pointer bg-white border border-slate-200 p-0.5 [color-scheme:light] [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-none [&::-webkit-color-swatch]:rounded-md [&::-moz-color-swatch]:border-none [&::-moz-color-swatch]:rounded-md" 
                            />
                            <span className="flex-1 text-xs font-mono text-slate-600">{uiSettings.color ? uiSettings.color.toUpperCase() : '跟随主题'}</span>
                            <button onClick={() => { setUiSettings({ fontSize: 14, color: '' }); trackEvent('恢复默认阅读外观'); }} className="px-3 py-1 bg-white border border-slate-200 text-slate-500 text-xs rounded-lg active:scale-95 transition-transform shrink-0">恢复默认</button>
                        </div>
                    </div>

                    {/* 玩法设置 */}
                    <div className="bg-slate-100 p-3 rounded-xl">
                        <div className="text-xs text-slate-600 font-bold mb-2">玩法设置</div>
                        <div className="flex items-center justify-between gap-3">
                            <div className="flex flex-col">
                                <span className="text-sm text-slate-700 font-medium flex items-center gap-1.5"><DiceFive size={16} weight="fill" /> 骰子判定 (D20)</span>
                                <span className="text-xs text-slate-600 mt-0.5">{activeGame.diceDisabled ? '已关闭：行动默认直接成功' : '开启：每次行动自动骰点定成败'}</span>
                            </div>
                            <Switch checked={!activeGame.diceDisabled} onChange={toggleDice} aria-label="骰子判定" />
                        </div>
                    </div>

                    <button onClick={handleArchiveAndQuit} className="w-full py-2.5 bg-emerald-500 text-white text-sm font-bold rounded-xl flex items-center justify-center gap-2 active:scale-95 transition-transform">
                        <FloppyDisk size={16} /> 归档记忆并退出
                    </button>
                    <div className="flex gap-2">
                        <button onClick={handleLeave} className="flex-1 py-2.5 bg-slate-100 text-slate-600 text-sm font-bold rounded-xl flex items-center justify-center gap-1.5 active:scale-95 transition-transform">
                            <DoorOpen size={16} /> 暂时离开
                        </button>
                        <button onClick={handleRestart} className="flex-1 py-2.5 bg-red-50 text-red-500 text-sm font-bold rounded-xl flex items-center justify-center gap-1.5 active:scale-95 transition-transform">
                            <ArrowsClockwise size={16} /> 重置游戏
                        </button>
                    </div>
                </div>
            </Modal>

            {confirmDialog}
        </div>
    );
};

export default GameApp;
