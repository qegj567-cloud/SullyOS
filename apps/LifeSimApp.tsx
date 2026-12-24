import { ContextBuilder, type CharacterContextInput } from '../utils/context';
import { loadCharacterContextMessages } from '../utils/chatContextRange';
/**
 * LifeSimApp — 都市模拟人生 · 2026现代版
 * 核心体验：看角色操控都市居民，制造都市Drama，离线回来发现整栋楼翻天覆地
 */

import React, { useState, useEffect, useCallback } from 'react';
import { useOS } from '../context/OSContext';
import {
    LifeSimState, SimAction, SimActionType, SimEventType,
    CharacterProfile, SimNPC, APIConfig, DialogueApiConfig,
} from '../types';
import { resolveAuxiliaryApi } from '../utils/apiSlots';
import {
    createNewLifeSimState, createNPC, applyAddNPC,
    applyTriggerEvent, settlePendingEffects, advanceTurn, checkGameOver,
    getChaosLabel, deepClone, migrateLifeSimState, advanceTimeOfDay,
    getTodayFestival, SEASON_INFO, TIME_INFO, WEATHER_INFO,
} from '../utils/lifeSimEngine';
import {
    buildCharTurnSystemPrompt, formatRecentChatForSim, buildUserActionDescription, CharDecision, normalizeCharDecision,
    buildWorldDramaPlannerPrompt, normalizeWorldDramaDecision, buildFallbackWorldDramaDecision,
} from '../utils/lifeSimPrompts';
import { materializeStoryAttachments } from '../utils/lifeSimStoryAttachments';
import { createLifeSimResetCardData } from '../utils/lifeSimChatCard';
import { buildFallbackLifeSimSessionSummary, buildLifeSimSessionSummaryPrompt } from '../utils/lifeSimSessionSummary';
import { getLifeSimToneEmoji } from '../utils/lifeSimTone';
// Offline simulation removed — random events didn't match the theme
import { extractJson, extractContent } from '../utils/safeApi';
import { requestCompletion } from '../utils/chatCompletion';
import { throwIfAborted } from '../utils/abortSignal';
import { dismissGeneration, getGenerationState, stopGeneration, type GenerationTurn } from '../utils/generationRuns';
import { generationText, useGeneration } from '../hooks/useGeneration';
import GenerationStatus from '../components/os/GenerationStatus';
import { trackEvent } from '../utils/analytics';
import TokenImg from '../components/os/TokenImg';
import { DB } from '../utils/db';
import { injectMemoryPalace } from '../utils/memoryPalace/pipeline';
import {
    Buildings, ArrowCounterClockwise, Gear, Star, Hourglass,
    MaskHappy, UserPlus, Eye, UsersThree, MaskSad, HeartHalf, Lightning,
} from '@phosphor-icons/react';
import { twemojiUrl } from '../utils/twemoji';

// Twemoji helper: converts an emoji string to a bundled Twemoji <img> tag
function emojiToCodepoint(emoji: string): string {
    const codepoints: string[] = [];
    for (const cp of emoji) {
        const hex = cp.codePointAt(0)?.toString(16);
        if (hex && hex !== 'fe0f') codepoints.push(hex);
    }
    return codepoints.join('-');
}
function TwemojiImg({ emoji, size = 16, className = '' }: { emoji: string; size?: number; className?: string }) {
    const cp = emojiToCodepoint(emoji);
    return <img src={twemojiUrl(cp)} alt={emoji} width={size} height={size} className={`inline-block ${className}`} style={{ verticalAlign: 'middle' }} draggable={false} />;
}

// 子组件
import WorldMap from './lifesim/WorldMap';
import NPCGrid from './lifesim/NPCGrid';
import DramaFeed from './lifesim/DramaFeed';
import RelationsTab from './lifesim/RelationsTab';
import ActionPanel, { StirAction, AddNpcAction } from './lifesim/ActionPanel';
import NarrativeReplayOverlay from './lifesim/ReplayOverlay';
// OfflineRecapOverlay removed
import GameOverOverlay from './lifesim/GameOverOverlay';
import LifeSimSettingsPanel from './lifesim/LifeSimSettingsPanel';
import NPCEditorPanel from './lifesim/NPCEditorPanel';
import ResetCityDialog from './lifesim/ResetCityDialog';

// ── 常量 ────────────────────────────────────────────────────────

const CHAR_TURN_COUNT_RANGE = [1, 3] as const;
const MAIN_PLOT_WATCH_CHANCE = 0.45;
const genId = () => Math.random().toString(36).slice(2, 10);

// ── API调用 ──────────────────────────────────────────────────────

async function callCharAI(
    apiConfig: { baseUrl: string; apiKey: string; model: string },
    systemPrompt: string,
    signal: AbortSignal,
    characterContext?: Omit<CharacterContextInput, 'scene'>,
): Promise<string> {
    return extractContent(await requestCompletion(apiConfig, {
        messages: characterContext
            ? (await ContextBuilder.buildCharacterRequest({ ...characterContext, scene: 'apps.lifeSim' }, [{ role: 'user', content: systemPrompt }]))
            : [{ role: 'user', content: systemPrompt }],
        temperature: 0.85, max_tokens: 8192, stream: false,
        response_format: { type: 'json_object' },
    }, { appName: '都市人生', purpose: '剧情生成' }, signal));
}

// 回合在离开页面后照常走完，写回最新的城市；只有重置或停止才作废
const TURN_KEY = 'lifesim:turn';
/** 上次失败的是主线剧情（重试时重写主线）；否则是角色回合，从 charQueue 里剩下的角色接着走 */
let mainPlotPending = false;
/** 小结卡片发到一半没发完的：小结不再重新请求，已发过的角色不再发。城市或回合变了就作废 */
let archiveProgress: { city: number; turn: number; summary: string; sentTo: Set<string> } | null = null;

// ── 主组件 ──────────────────────────────────────────────────────

const LifeSimApp: React.FC = () => {
    const { apiConfig, apiPresets, characters, userProfile, closeApp, addToast } = useOS();

    const [gameState, setGameState] = useState<LifeSimState | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [showReplay, setShowReplay] = useState(false);
    const [replayIndex, setReplayIndex] = useState(0);
    const [showGameOver, setShowGameOver] = useState(false);
    const [festivalAnnounce, setFestivalAnnounce] = useState<string>('');
    const [showSettings, setShowSettings] = useState(false);
    const [showResetDialog, setShowResetDialog] = useState(false);
    const [editingNpc, setEditingNpc] = useState<SimNPC | null>(null);

    const [activeTab, setActiveTab] = useState<'npcs'|'drama'|'relations'>('npcs');
    const [actionPanel, setActionPanel] = useState<'none'|'stir'|'add'>('none');

    // ── 初始化 ──────────────────────────────────────────────────

    useEffect(() => {
        async function init() {
            setIsLoading(true);
            try {
                let saved = await DB.getLifeSimState();
                if (saved) {
                    saved = await DB.updateLifeSimState(current => {
                        const s = migrateLifeSimState(current);
                        // 应用被整个关掉时没走完的回合：没有在跑的生成，标记留着也不会有人清
                        if (s.isProcessingCharTurn && getGenerationState(TURN_KEY).status !== 'running') {
                            s.isProcessingCharTurn = false;
                            s.currentActorId = 'user';
                            s.charQueue = [];
                        }
                        s.lastActiveTimestamp = Date.now();
                        return s;
                    });
                }
                if (saved) {
                    setGameState(saved);
                    // 离开期间走完的回合，回来后接着看回放
                    if (getGenerationState(TURN_KEY).status !== 'running') showOutcome(saved);
                } else {
                    const newState = createNewLifeSimState();
                    newState.lastActiveTimestamp = Date.now();
                    setGameState(newState);
                    await DB.saveLifeSimState(newState);
                }
            } finally {
                setIsLoading(false);
            }
        }
        init();
    }, []);

    useEffect(() => {
        const onPresetUpdated = () => {
            void DB.getLifeSimState().then((fresh) => {
                if (!fresh) return;
                setGameState((prev) => (prev ? { ...prev, independentApiConfig: fresh.independentApiConfig } : prev));
            });
        };
        window.addEventListener('sully:api-preset-updated', onPresetUpdated);
        return () => window.removeEventListener('sully:api-preset-updated', onPresetUpdated);
    }, []);

    const saveState = useCallback(async (s: LifeSimState) => {
        s.lastActiveTimestamp = Date.now();
        setGameState(s);
        await DB.saveLifeSimState(s);
    }, []);

    /** 按库中最新的城市修改，界面跟着更新。update 返回 null（城市已重置、回合已变）时不写入。 */
    const updateState = useCallback(async (update: (current: LifeSimState) => LifeSimState | null) => {
        const next = await DB.updateLifeSimState(current => {
            const updated = update(current);
            return updated && { ...updated, lastActiveTimestamp: Date.now() };
        });
        if (next) setGameState(next);
        return next;
    }, []);

    const showOutcome = (state: LifeSimState) => {
        if (state.replayPending?.length) { setReplayIndex(0); setShowReplay(true); }
        if (state.gameOver) setShowGameOver(true);
    };
    const refreshCity = async () => {
        const latest = await DB.getLifeSimState();
        if (latest) setGameState(latest);
        return latest;
    };
    const turnGen = useGeneration(TURN_KEY, {
        onSettled: async outcome => {
            // 停在当前角色：已完成的行动都在，剩下的角色本回合不再行动
            if (outcome === 'stopped') {
                await updateState(current => current.isProcessingCharTurn
                    ? { ...current, isProcessingCharTurn: false, currentActorId: 'user', charQueue: [] } : null);
            }
            const latest = await refreshCity();
            if (latest) showOutcome(latest);
        },
    });
    const archiveGen = useGeneration('lifesim:archive', { onSettled: () => { void refreshCity(); } });
    // 轮到下一名角色时，把上一名刚写进库的行动显示出来（回合可能是离开前的那份页面发起的）
    useEffect(() => { if (turnGen.running) void refreshCity(); }, [turnGen.label]);

    /** 一次只推进一个回合，以库中最新的城市作起点。 */
    const runUserTurn = useCallback((label: string, run: (gen: GenerationTurn, state: LifeSimState) => Promise<void>) => turnGen.run(label, async gen => {
        const latest = await DB.getLifeSimState();
        if (!latest) throw new Error('城市数据无法读取。请重新打开应用。');
        await run(gen, latest);
    }), [turnGen.run]);

    const resolveParticipantCharIds = useCallback((state: LifeSimState | null) => {
        const allIds = characters.filter(char => !!char.id).map(char => char.id);
        if (!state || state.participantCharIds === undefined) return allIds;
        const validIds = new Set(allIds);
        return state.participantCharIds.filter(id => validIds.has(id));
    }, [characters]);

    const getParticipatingCharacters = useCallback((state: LifeSimState | null) => {
        const allowedIds = new Set(resolveParticipantCharIds(state));
        return characters.filter(char => !!char.id && allowedIds.has(char.id));
    }, [characters, resolveParticipantCharIds]);

    const resolveLifeSimApiConfig = useCallback((state: LifeSimState | null | undefined): APIConfig => {
        const slot = state?.useIndependentApiConfig ? (state.independentApiConfig as DialogueApiConfig | undefined) : undefined;
        return resolveAuxiliaryApi(slot, apiConfig, apiPresets);
    }, [apiConfig, apiPresets]);

    const planMainPlot = useCallback(async (state: LifeSimState, signal: AbortSignal) => {
        const fallback = buildFallbackWorldDramaDecision(state);
        const resolvedApiConfig = resolveLifeSimApiConfig(state);
        if (!resolvedApiConfig?.baseUrl || !resolvedApiConfig?.model) return fallback;

        const raw = await callCharAI({ baseUrl: resolvedApiConfig.baseUrl, apiKey: resolvedApiConfig.apiKey, model: resolvedApiConfig.model },
            buildWorldDramaPlannerPrompt(userProfile, state, state.actionLog), signal
        );
        let rawJson = extractJson(raw);
        if (Array.isArray(rawJson)) rawJson = rawJson[0];
        const normalized = normalizeWorldDramaDecision(rawJson);
        return {
            ...fallback,
            ...normalized,
            attachments: normalized.attachments.length > 0 ? normalized.attachments : fallback.attachments,
        };
    }, [resolveLifeSimApiConfig, userProfile]);

    const applyMainPlot = (state: LifeSimState, decision: ReturnType<typeof buildFallbackWorldDramaDecision>) => {
        const fallback = buildFallbackWorldDramaDecision(state);
        const involvedNpcIds = decision.involvedNpcIds
            .filter(id => state.npcs.some(npc => npc.id === id))
            .slice(0, 4);
        const fallbackNpcIds = fallback.involvedNpcIds.slice(0, 4);
        const finalNpcIds = involvedNpcIds.length > 0 ? involvedNpcIds : fallbackNpcIds;
        const actionResult = applyTriggerEvent(
            state,
            decision.eventType,
            finalNpcIds,
            decision.eventDescription || fallback.eventDescription
        );

        const mainPlotAction: SimAction = {
            id: genId(),
            turnNumber: state.turnNumber,
            actor: '主线编剧室',
            actorAvatar: '🎬',
            actorId: 'story',
            type: 'TRIGGER_EVENT',
            headline: decision.headline || fallback.headline,
            description: decision.eventDescription || fallback.eventDescription,
            immediateResult: decision.immediateResult || actionResult.immediateResult,
            narrative: decision.narrative || fallback.narrative,
            reasoning: decision.narrative?.innerThought || fallback.narrative.innerThought,
            storyKind: 'main_plot',
            involvedNpcIds: finalNpcIds,
            attachments: materializeStoryAttachments(decision.attachments.length > 0 ? decision.attachments : fallback.attachments),
            timestamp: Date.now(),
        };

        return {
            newState: {
                ...actionResult.newState,
                actionLog: [...actionResult.newState.actionLog, mainPlotAction],
            },
            mainPlotAction,
        };
    };

    // ── 结束回合 ────────────────────────────────────────────────

    const finalizeTurn = useCallback(async (
        baseState: LifeSimState,
        options?: {
            replaySeed?: SimAction[];
            skipCharTurns?: boolean;
            captureNonCharReplay?: boolean;
        }
    ) => {
        const replayActions: SimAction[] = [...(options?.replaySeed || [])];
        const captureReplay = !!options?.captureNonCharReplay;
        const pushReplay = (action: SimAction) => {
            if (captureReplay) replayActions.push(action);
        };

        const { newState: s1, events, festival } = advanceTimeOfDay(baseState);
        let s = deepClone(s1);

        for (const ev of events) {
            const sysAction: SimAction = {
                id: genId(), turnNumber: s.turnNumber,
                actor: '时光', actorAvatar: '', actorId: 'system',
                type: 'DO_NOTHING', description: ev, immediateResult: ev, storyKind: 'system', timestamp: Date.now(),
            };
            s.actionLog = [...s.actionLog, sysAction];
            pushReplay(sysAction);
        }

        if (festival) {
            setFestivalAnnounce(`${festival.name}：${festival.description}`);
            setTimeout(() => setFestivalAnnounce(''), 4000);
        }


        const settled = settlePendingEffects(s);
        s = settled.newState;
        for (const ev of settled.events) {
            const sysAction: SimAction = {
                id: genId(), turnNumber: s.turnNumber,
                actor: '连锁', actorAvatar: '', actorId: 'system',
                type: 'TRIGGER_EVENT', description: ev, immediateResult: ev, storyKind: 'system', timestamp: Date.now(),
            };
            s.actionLog = [...s.actionLog, sysAction];
            pushReplay(sysAction);
        }

        const { over, reason } = checkGameOver(s);
        if (over) {
            s.gameOver = true;
            s.gameOverReason = reason;
            s.replayPending = replayActions;
            await saveState(s);
            setActionPanel('none');
            if (replayActions.length > 0) { setShowReplay(true); setReplayIndex(0); }
            setShowGameOver(true);
            return { state: s, replayActions, shouldRunCharTurns: false };
        }

        if (options?.skipCharTurns) {
            s.charQueue = [];
            s.currentActorId = 'user';
            s = advanceTurn(s);
            s.replayPending = replayActions;
            await saveState(s);
            setActionPanel('none');
            if (replayActions.length > 0) { setShowReplay(true); setReplayIndex(0); }
            return { state: s, replayActions, shouldRunCharTurns: false };
        }

        const participantIds = new Set(resolveParticipantCharIds(baseState));
        const availableChars = characters.filter(c => c.id && participantIds.has(c.id));
        const charCount = Math.floor(
            Math.random() * (CHAR_TURN_COUNT_RANGE[1] - CHAR_TURN_COUNT_RANGE[0] + 1)
        ) + CHAR_TURN_COUNT_RANGE[0];
        const shuffled = [...availableChars].sort(() => Math.random() - 0.5);
        const charQueue = shuffled.slice(0, charCount).map(c => c.id);
        s.charQueue = charQueue;
        s.currentActorId = charQueue[0] || 'user';
        s = advanceTurn(s);

        if (charQueue.length === 0) {
            s.replayPending = replayActions;
            await saveState(s);
            setActionPanel('none');
            if (replayActions.length > 0) { setShowReplay(true); setReplayIndex(0); }
            return { state: s, replayActions, shouldRunCharTurns: false };
        }

        await saveState(s);
        setActionPanel('none');
        return { state: s, replayActions, shouldRunCharTurns: true };
    }, [characters, resolveParticipantCharIds, saveState]);

    // ── CHAR回合引擎 ──────────────────────────────────────────

    const runCharTurns = useCallback(async (gen: GenerationTurn, initialState: LifeSimState, seededReplayActions: SimAction[] = []) => {

        if (!userProfile) return;
        const city = initialState.createdAt;
        let turn = initialState.turnNumber;
        const replayActions: SimAction[] = [...seededReplayActions];
        const resolvedApiConfig = resolveLifeSimApiConfig(initialState);
        const canUseApi = !!(resolvedApiConfig?.baseUrl && resolvedApiConfig?.model);

        for (const [index, charId] of initialState.charQueue.entries()) {
            throwIfAborted(gen.signal);
            const char = characters.find(c => c.id === charId);
            if (!char) continue;
            const s = await updateState(current => current.createdAt === city && current.turnNumber === turn
                ? { ...current, isProcessingCharTurn: true, currentActorId: charId, replayPending: replayActions } : null);
            if (!s) return; // 城市已重置
            gen.progress(`${char.name} 正在思考……`);

            const decide = async (): Promise<CharDecision> => {
                if (canUseApi) {
                    const rawMessages = await loadCharacterContextMessages(char);
                    const chatHistory = formatRecentChatForSim(
                        rawMessages as any, char.name, userProfile.name || '你', rawMessages.length
                    );
                    await injectMemoryPalace(char, undefined, chatHistory || undefined);
                    const systemPrompt = buildCharTurnSystemPrompt(char, userProfile, chatHistory, s, s.actionLog);
                    const raw = await callCharAI(
                        { baseUrl: resolvedApiConfig.baseUrl, apiKey: resolvedApiConfig.apiKey, model: resolvedApiConfig.model },
                        systemPrompt, gen.signal, { char, user: userProfile }
                    );

                    let rawJson = extractJson(raw);
                    if (Array.isArray(rawJson)) rawJson = rawJson[0];
                    if (!rawJson) throw new Error('模型返回的内容无法解析。请重试，或更换模型。');
                    const decision = normalizeCharDecision(rawJson);
                    if (decision.action.type === 'DO_NOTHING' && rawJson?.type && rawJson.type !== 'DO_NOTHING')
                        console.warn('[LifeSim] 无法识别的行动类型，按跳过处理:', rawJson.type);
                    return decision;
                } else {
                    return {
                        action: { type: 'DO_NOTHING' },
                        narrative: {
                            innerThought: `${char.name}决定先嗑着瓜子围观一轮，看看局面会不会自己炸开。`,
                            dialogue: '',
                            commentOnWorld: '没接上外部AI的时候，这座城也会自己慢慢酝酿戏剧。',
                            emotionalTone: 'amused',
                        },
                        reactionToUser: '你先继续折腾，我在旁边看戏。',
                    };
                }
            };
            let decision: CharDecision;
            try {
                decision = await gen.wait(decide());
            } catch (error) {
                throwIfAborted(gen.signal);
                // 失败不写成剧情：轮回到用户，剩下的角色留在队列里，重试时从这名角色接着走
                await updateState(current => current.createdAt === city && current.turnNumber === turn
                    ? { ...current, isProcessingCharTurn: false, currentActorId: 'user', charQueue: initialState.charQueue.slice(index) } : null);
                throw error;
            }

            // 决策落在最新的城市上：思考期间改过的设置和住户资料保留
            const turnActions: SimAction[] = [];
            const next = await updateState(current => {
                if (current.createdAt !== city || current.turnNumber !== turn || !current.isProcessingCharTurn || current.currentActorId !== charId) return null;
                const actionResult = executeCharDecision(current, decision, char);
                let state = actionResult.newState;
                turnActions.push({
                    id: genId(), turnNumber: state.turnNumber,
                    actor: char.name, actorAvatar: char.avatar, actorId: char.id,
                    type: decision.action.type as SimActionType,
                    description: buildCharActionDescription(char.name, decision),
                    immediateResult: actionResult.immediateResult,
                    narrative: decision.narrative || undefined,
                    reasoning: decision.narrative?.innerThought || undefined,
                    reactionToUser: decision.reactionToUser || undefined,
                    storyKind: 'character_drama',
                    timestamp: Date.now(),
                });

                // 结算 pending effects
                const settled = settlePendingEffects(state);
                state = settled.newState;
                for (const ev of settled.events) {
                    turnActions.push({
                        id: genId(), turnNumber: state.turnNumber,
                        actor: '系统', actorAvatar: '', actorId: 'system',
                        type: 'TRIGGER_EVENT', description: ev, immediateResult: ev, storyKind: 'system', timestamp: Date.now(),
                    });
                }

                state = advanceTurn({ ...state, actionLog: [...state.actionLog, ...turnActions], replayPending: [...replayActions, ...turnActions] });
                const { over, reason } = checkGameOver(state);
                return over ? { ...state, gameOver: true, gameOverReason: reason } : state;
            });
            if (!next) return;
            replayActions.push(...turnActions);
            turn = next.turnNumber;
            if (next.gameOver) break;
        }

        await updateState(current => current.createdAt === city && current.turnNumber === turn
            ? { ...current, charQueue: [], isProcessingCharTurn: false, currentActorId: 'user', replayPending: replayActions } : null);
    }, [characters, resolveLifeSimApiConfig, updateState, userProfile]);

    // ── 用户行动：搅局 ──────────────────────────────────────────

    const handleStir = useCallback((action: StirAction) => runUserTurn('正在搅局', async (gen, gameState) => {
        mainPlotPending = false;
        const userActor = userProfile?.name || '你';
        const result = applyTriggerEvent(gameState, action.eventType, action.involvedNpcIds, action.eventDesc);
        const actionDesc = buildUserActionDescription('TRIGGER_EVENT', userActor, {
            eventType: action.eventType, eventDesc: action.eventDesc,
        });

        const simAction: SimAction = {
            id: genId(), turnNumber: gameState.turnNumber,
            actor: userActor, actorAvatar: userProfile?.avatar || '',
            actorId: 'user', type: 'TRIGGER_EVENT',
            description: actionDesc, immediateResult: result.immediateResult, timestamp: Date.now(),
        };
        let s = { ...result.newState, actionLog: [...result.newState.actionLog, simAction] };

        const { over, reason } = checkGameOver(s);
        if (over) {
            s.gameOver = true; s.gameOverReason = reason;
            await saveState(s); setShowGameOver(true); setActionPanel('none'); return;
        }

        const turnResult = await finalizeTurn(s);
        if (turnResult.shouldRunCharTurns) {
            await runCharTurns(gen, turnResult.state, turnResult.replayActions);
        }
    }), [runUserTurn, userProfile, saveState, finalizeTurn, runCharTurns]);

    // ── 用户行动：加人 ──────────────────────────────────────────

    const handleAddNpc = useCallback((action: AddNpcAction) => runUserTurn('正在拉人', async (gen, gameState) => {
        mainPlotPending = false;
        const userActor = userProfile?.name || '你';
        const npc = createNPC(action.name, action.emoji, action.personalities);
        const result = applyAddNPC(gameState, npc, action.familyId);
        const targetFamily = gameState.families.find(f => f.id === action.familyId);
        const actionDesc = buildUserActionDescription('ADD_NPC', userActor, {
            npcName: npc.name, npcEmoji: npc.emoji, npcPersonality: npc.personality,
            targetFamilyName: targetFamily?.name,
        });

        const simAction: SimAction = {
            id: genId(), turnNumber: gameState.turnNumber,
            actor: userActor, actorAvatar: userProfile?.avatar || '',
            actorId: 'user', type: 'ADD_NPC',
            description: actionDesc, immediateResult: result.immediateResult, timestamp: Date.now(),
        };
        let s = { ...result.newState, actionLog: [...result.newState.actionLog, simAction] };

        const turnResult = await finalizeTurn(s);
        if (turnResult.shouldRunCharTurns) {
            await runCharTurns(gen, turnResult.state, turnResult.replayActions);
        }
    }), [runUserTurn, userProfile, saveState, finalizeTurn, runCharTurns]);

    // ── 看戏（随机旁观角色戏 / 主线戏） ────────────────────────

    const watchAction = (state: LifeSimState): SimAction => ({
        id: genId(), turnNumber: state.turnNumber,
        actor: userProfile?.name || '你', actorAvatar: userProfile?.avatar || '',
        actorId: 'user', type: 'DO_NOTHING',
        description: buildUserActionDescription('DO_NOTHING', userProfile?.name || '你', {}), immediateResult: '你选择了吃瓜围观……', timestamp: Date.now(),
    });

    const playMainPlot = async (gen: GenerationTurn, gameState: LifeSimState) => {
        mainPlotPending = true;
        gen.progress('主线编剧室正在加戏...');
        const simAction = watchAction(gameState);
        const decision = await gen.wait(planMainPlot({ ...gameState, actionLog: [...gameState.actionLog, simAction] }, gen.signal));
        // 等待期间可能改过设置或住户，也可能已重置：以库中最新的城市为准
        const latest = await gen.wait(DB.getLifeSimState());
        if (!latest || latest.createdAt !== gameState.createdAt || latest.turnNumber !== gameState.turnNumber) return;
        mainPlotPending = false;
        const { newState, mainPlotAction } = applyMainPlot({ ...latest, actionLog: [...latest.actionLog, simAction] }, decision);
        const { over, reason } = checkGameOver(newState);
        if (over) {
            await saveState({ ...newState, gameOver: true, gameOverReason: reason, replayPending: [mainPlotAction] });
            setActionPanel('none');
            return;
        }
        await finalizeTurn(newState, { replaySeed: [mainPlotAction], skipCharTurns: true, captureNonCharReplay: true });
    };

    const handleWatch = () => runUserTurn('正在吃瓜围观', async (gen, gameState) => {
        trackEvent('吃瓜围观推进一轮');
        if (Math.random() < MAIN_PLOT_WATCH_CHANCE) return playMainPlot(gen, gameState);
        mainPlotPending = false;
        const turnResult = await finalizeTurn({ ...gameState, actionLog: [...gameState.actionLog, watchAction(gameState)] });
        if (turnResult.shouldRunCharTurns) await runCharTurns(gen, turnResult.state, turnResult.replayActions);
    });

    const retryTurn = () => runUserTurn('正在重试', async (gen, state) => {
        if (mainPlotPending) await playMainPlot(gen, state);
        else await runCharTurns(gen, state);
    });

    // ── CHAR决策执行 ──────────────────────────────────────────

    function executeCharDecision(state: LifeSimState, decision: CharDecision, char: CharacterProfile) {
        const act = decision.action;
        try {
            switch (act.type) {
                case 'ADD_NPC': {
                    const npc = createNPC(act.newNpcName || `${char.name}的小人`, act.newNpcEmoji || '', act.newNpcPersonality || ['神秘']);
                    const targetId = act.targetFamilyId && state.families.find(f => f.id === act.targetFamilyId) ? act.targetFamilyId : state.families[0]?.id;
                    if (!targetId) return { newState: state, immediateResult: '没有可用的家庭。' };
                    return applyAddNPC(state, npc, targetId);
                }
                case 'TRIGGER_EVENT': {
                    const involved = (act.involvedNpcIds || []).filter(id => state.npcs.find(n => n.id === id));
                    const fallback = state.npcs.slice(0, 2).map(n => n.id);
                    return applyTriggerEvent(state, act.eventType || 'gossip', involved.length ? involved : fallback, act.eventDescription || '发生了一些事');
                }
                default: return { newState: state, immediateResult: '……什么都没发生。' };
            }
        } catch { return { newState: state, immediateResult: '操作失败了，有点尴尬。' }; }
    }

    function buildCharActionDescription(charName: string, decision: CharDecision): string {
        const act = decision.action;
        const narr = decision.narrative;
        const toneEmoji = getLifeSimToneEmoji(narr?.emotionalTone);
        const tone = toneEmoji ? ` ${toneEmoji}` : '';
        switch (act.type) {
            case 'ADD_NPC': return `${charName}${tone}往游戏里捏了个叫"${act.newNpcEmoji}${act.newNpcName}"的小人`;
            case 'TRIGGER_EVENT': return `${charName}${tone}在游戏里制造了${act.eventType}事件：${act.eventDescription || '…'}`;
            default: return `${charName}${tone}看了看游戏，这轮跳过了`;
        }
    }

    // ── 设置 / 编辑 / 结算重置 ────────────────────────────────

    const handleToggleParticipantChar = useCallback(async (charId: string) => {
        await updateState(current => {
            const currentIds = resolveParticipantCharIds(current);
            return {
                ...current,
                participantCharIds: currentIds.includes(charId) ? currentIds.filter(id => id !== charId) : [...currentIds, charId],
            };
        });
    }, [resolveParticipantCharIds, updateState]);

    const handleSelectAllParticipantChars = useCallback(async () => {
        const nextIds = characters.filter(char => !!char.id).map(char => char.id);
        await updateState(current => ({ ...current, participantCharIds: nextIds }));
    }, [characters, updateState]);

    const handleClearParticipantChars = useCallback(async () => {
        await updateState(current => ({ ...current, participantCharIds: [] }));
    }, [updateState]);

    const handleSaveLifeSimApiSettings = useCallback(async (next: DialogueApiConfig | undefined) => {
        await updateState(current => ({
            ...current,
            useIndependentApiConfig: Boolean(next),
            independentApiConfig: next ? { ...next } : undefined,
        }));
    }, [updateState]);

    const handleSaveNpcEdits = useCallback(async (updates: Partial<SimNPC>) => {
        if (!editingNpc) return;
        await updateState(current => ({
            ...current,
            npcs: current.npcs.map(npc => (
                npc.id === editingNpc.id
                    ? { ...npc, ...updates, personality: updates.personality || npc.personality }
                    : npc
            )),
        }));
        setEditingNpc(null);
    }, [editingNpc, updateState]);

    const resetGame = useCallback(async (options?: {
        preserveParticipantCharIds?: string[];
        preserveUseIndependentApiConfig?: boolean;
        preserveIndependentApiConfig?: LifeSimState['independentApiConfig'];
    }) => {
        const newState = createNewLifeSimState();
        newState.lastActiveTimestamp = Date.now();
        if (options?.preserveParticipantCharIds) {
            newState.participantCharIds = [...options.preserveParticipantCharIds];
        }
        if (options?.preserveUseIndependentApiConfig !== undefined) {
            newState.useIndependentApiConfig = options.preserveUseIndependentApiConfig;
        }
        if (options?.preserveIndependentApiConfig) {
            newState.independentApiConfig = { ...options.preserveIndependentApiConfig };
        }
        setShowGameOver(false);
        setShowReplay(false);
        setActionPanel('none');
        setFestivalAnnounce('');
        setShowResetDialog(false);
        setShowSettings(false);
        setEditingNpc(null);
        await saveState(newState);
        // 新城市不带上一座城的失败提示、重试和没发完的卡片
        stopGeneration(TURN_KEY);
        dismissGeneration(TURN_KEY);
        dismissGeneration('lifesim:archive');
        mainPlotPending = false;
        archiveProgress = null;
    }, [saveState]);

    const handleArchiveAndReset = useCallback(async () => {
        if (!gameState) return;

        const participantIds = resolveParticipantCharIds(gameState);
        const participantChars = getParticipatingCharacters(gameState);
        const participantNames = participantChars.map(char => char.name);
        const fallbackSummary = buildFallbackLifeSimSessionSummary(userProfile?.name || '用户', participantNames, gameState.actionLog).slice(0, 300);
        const mainPlots = gameState.actionLog.filter(action => action.storyKind === 'main_plot');
        const resolvedApiConfig = resolveLifeSimApiConfig(gameState);

        await archiveGen.run('正在生成城市小结', async gen => {
            const previous = archiveProgress?.city === gameState.createdAt && archiveProgress.turn === gameState.turnNumber ? archiveProgress : null;
            let summary = previous?.summary ?? fallbackSummary;
            const canUseApi = !!(userProfile && resolvedApiConfig?.baseUrl && resolvedApiConfig?.model);

            if (!previous && canUseApi && userProfile) {
                const raw = await callCharAI({ baseUrl: resolvedApiConfig.baseUrl, apiKey: resolvedApiConfig.apiKey, model: resolvedApiConfig.model },
                    buildLifeSimSessionSummaryPrompt(userProfile, participantNames, gameState.actionLog), gen.signal
                );
                let rawJson = extractJson(raw);
                if (Array.isArray(rawJson)) rawJson = rawJson[0];
                const aiSummary = String(rawJson?.summary || rawJson?.content || rawJson?.text || '').replace(/\s+/g, ' ').trim();
                if (aiSummary) summary = aiSummary.slice(0, 300);
            }

            // 等待期间城市已从别处重置，不再重复发卡片和重置
            if ((await DB.getLifeSimState())?.createdAt !== gameState.createdAt) return;
            gen.commit();
            const { sentTo } = archiveProgress = previous ?? { city: gameState.createdAt, turn: gameState.turnNumber, summary, sentTo: new Set() };

            for (const char of participantChars) {
                if (sentTo.has(char.id)) continue;
                const cardData = createLifeSimResetCardData({
                    summary,
                    headline: mainPlots[0]?.headline || mainPlots[mainPlots.length - 1]?.headline,
                    userName: userProfile?.name || '用户',
                    participantNames,
                    charName: char.name,
                    charAvatar: char.avatar,
                    mainPlotCount: mainPlots.length,
                    turnCount: gameState.turnNumber,
                });

                await DB.saveMessage({
                    charId: char.id,
                    role: 'system',
                    type: 'score_card',
                    content: JSON.stringify(cardData),
                    metadata: { scoreCard: cardData, source: 'lifesim-reset' },
                });
                sentTo.add(char.id);
            }

            await resetGame({
                preserveParticipantCharIds: participantIds,
                preserveUseIndependentApiConfig: gameState.useIndependentApiConfig,
                preserveIndependentApiConfig: gameState.independentApiConfig,
            });
        });
    }, [gameState, archiveGen.run, getParticipatingCharacters, resetGame, resolveLifeSimApiConfig, resolveParticipantCharIds, userProfile]);

    const handleDirectReset = useCallback(async () => {
        if (!gameState) return;
        const participantIds = resolveParticipantCharIds(gameState);
        await resetGame({
            preserveParticipantCharIds: participantIds,
            preserveUseIndependentApiConfig: gameState.useIndependentApiConfig,
            preserveIndependentApiConfig: gameState.independentApiConfig,
        });
    }, [gameState, resetGame, resolveParticipantCharIds]);

    const nextReplay = () => {
        if (!gameState) return;
        if (replayIndex < (gameState.replayPending?.length ?? 0) - 1) {
            setReplayIndex(i => i + 1);
        } else {
            void updateState(current => ({ ...current, replayPending: [] }));
            setShowReplay(false);
        }
    };

    // ── 渲染 ─────────────────────────────────────────────────

    if (isLoading) {
        return (
            <div className="h-full flex items-center justify-center" style={{ background: '#c4c0d4' }}>
                <div className="text-center">
                    <div className="retro-window mx-auto" style={{ width: 200, padding: 0 }}>
                        <div className="retro-titlebar"><span>loading...</span><span className="retro-dots">···</span></div>
                        <div className="p-4 text-center">
                            <Buildings size={36} weight="duotone" className="mb-2 mx-auto" style={{ color: '#6b5b95' }} />
                            <p style={{ color: '#4f4275', fontSize: 12, fontWeight: 700 }}>城市加载中…</p>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    if (!gameState) return null;

    const isMainPlotThinking = turnGen.running && !gameState.isProcessingCharTurn;
    const isUserTurn = !turnGen.running && !archiveGen.running;
    const { label: chaosLabel } = getChaosLabel(gameState.chaosLevel);
    const season = gameState.season ?? 'spring';
    const si = SEASON_INFO[season];
    const ti = TIME_INFO[gameState.timeOfDay ?? 'morning'];
    const wi = WEATHER_INFO[gameState.weather ?? 'sunny'];
    const todayFestival = getTodayFestival(gameState);
    const participantChars = getParticipatingCharacters(gameState);
    const activeThinkingChar = participantChars.find(char => char.id === gameState.currentActorId) || null;

    // Retro OS palette based on season
    const seasonPalette: Record<string, { bg: string; accent: string; titlebar: string; windowBg: string; ink: string }> = {
        spring: { bg: '#d4cfe8', accent: '#8b7bb8', titlebar: '#a594d0', windowBg: '#eeeaf6', ink: '#4a3d70' },
        summer: { bg: '#c8dce8', accent: '#5b8fa8', titlebar: '#7badc4', windowBg: '#e8f0f6', ink: '#2d566b' },
        fall: { bg: '#e4d5c8', accent: '#a87b5b', titlebar: '#c49a78', windowBg: '#f4ede6', ink: '#6b4427' },
        winter: { bg: '#d0d4e0', accent: '#7878a0', titlebar: '#9898b8', windowBg: '#eaebf2', ink: '#45456a' },
    };
    const pal = seasonPalette[season] || seasonPalette.spring;
    const topSafePadding = 'max(12px, var(--chrome-top))';

    const TAB_LABELS: Record<string, string> = { npcs: '住户.exe', drama: '动态.log', relations: '关系.dat' };

    return (
        <div className="h-full w-full max-w-full flex flex-col overflow-hidden select-none" style={{ background: pal.bg, overflowX: 'hidden' }}>

            {/* ── Retro OS global styles ── */}
            <style>{`
                .retro-window {
                    background: ${pal.windowBg};
                    border: 2px solid ${pal.accent};
                    border-radius: 6px;
                    box-shadow: 3px 3px 0px rgba(0,0,0,0.15), inset 0 0 0 1px rgba(255,255,255,0.5);
                    overflow: hidden;
                }
                .retro-titlebar {
                    background: linear-gradient(180deg, ${pal.titlebar}, ${pal.accent});
                    color: white;
                    font-size: 10px;
                    font-weight: 700;
                    padding: 3px 8px;
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    letter-spacing: 0.03em;
                    user-select: none;
                }
                .retro-titlebar .retro-dots {
                    display: flex; gap: 3px;
                }
                .retro-titlebar .retro-dot {
                    width: 10px; height: 10px; border-radius: 2px;
                    border: 1px solid rgba(0,0,0,0.2);
                    display: inline-flex; align-items: center; justify-content: center;
                    font-size: 8px; line-height: 1; cursor: pointer;
                }
                .retro-titlebar .retro-dot:hover { filter: brightness(1.1); }
                .retro-btn {
                    background: ${pal.windowBg};
                    border: 2px solid ${pal.accent};
                    border-radius: 4px;
                    box-shadow: 2px 2px 0px rgba(0,0,0,0.1), inset 0 1px 0 rgba(255,255,255,0.6);
                    color: ${pal.ink};
                    font-size: 12px;
                    font-weight: 700;
                    padding: 5px 12px;
                    cursor: pointer;
                    transition: all 0.1s;
                }
                .retro-btn:active {
                    box-shadow: inset 1px 1px 2px rgba(0,0,0,0.2);
                    transform: translate(1px, 1px);
                }
                .retro-btn-primary {
                    background: linear-gradient(180deg, ${pal.titlebar}, ${pal.accent});
                    color: white;
                    border-color: ${pal.accent};
                }
                .retro-divider {
                    height: 2px;
                    background: linear-gradient(90deg, transparent, ${pal.accent}40, transparent);
                }
                .retro-inset {
                    background: rgba(0,0,0,0.05);
                    border: 1px solid rgba(0,0,0,0.1);
                    border-radius: 3px;
                    box-shadow: inset 1px 1px 3px rgba(0,0,0,0.08);
                }
                .retro-tag {
                    background: ${pal.windowBg};
                    border: 1px solid ${pal.accent}50;
                    border-radius: 3px;
                    padding: 1px 5px;
                    font-size: 10px;
                    font-weight: 600;
                    color: ${pal.ink};
                }
                .no-scrollbar::-webkit-scrollbar { display: none; }
                .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
            `}</style>

            {/* ── 顶部状态栏 (retro taskbar) ── */}
            <div className="sully-side-bleed flex-shrink-0" style={{
                background: `linear-gradient(180deg, ${pal.titlebar}ee, ${pal.accent}dd)`,
                paddingTop: topSafePadding,
                borderBottom: `2px solid ${pal.accent}`,
                boxShadow: '0 2px 4px rgba(0,0,0,0.15)',
            }}>
                <div className="flex items-center gap-2 px-3 py-2" style={{ minHeight: 46 }}>
                    {/* Start button */}
                    <button onClick={closeApp}
                        className="flex items-center gap-1 px-2 py-0.5 rounded"
                        style={{
                            background: 'rgba(255,255,255,0.2)',
                            border: '1px solid rgba(255,255,255,0.3)',
                            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.3)',
                            fontSize: 13, fontWeight: 700, color: 'white',
                            minHeight: 40, minWidth: 66, padding: '0 12px',
                            touchAction: 'manipulation',
                            WebkitTapHighlightColor: 'transparent',
                        }}>
                        <Buildings size={16} weight="fill" /> 返回
                    </button>

                    <div className="flex-1" />

                    {/* Compact info chips */}
                    <div className="flex items-center gap-1.5" style={{ fontSize: 11, color: 'rgba(255,255,255,0.95)', fontWeight: 700 }}>
                        <TwemojiImg emoji={si.emoji} size={13} />
                        <span>{si.zh}</span>
                        <span style={{ color: 'rgba(255,255,255,0.4)' }}>|</span>
                        <TwemojiImg emoji={ti.emoji} size={13} />
                        <span>{ti.zh}</span>
                        <span style={{ color: 'rgba(255,255,255,0.4)' }}>|</span>
                        <TwemojiImg emoji={wi.emoji} size={13} />
                        <span>{wi.zh}</span>
                    </div>

                    <div className="flex-1" />

                    {/* Turn & chaos compact */}
                    <div className="flex items-center gap-1.5">
                        <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.82)', fontWeight: 700, fontFamily: 'monospace' }}>
                            R{gameState.turnNumber} D{gameState.day ?? 1}
                        </span>
                        <button
                            onClick={() => { trackEvent('打开城市设置面板'); setShowSettings(true); }}
                            className="flex items-center justify-center relative"
                            style={{
                                width: 44, height: 44, borderRadius: 7,
                                background: 'rgba(255,255,255,0.2)',
                                border: '1px solid rgba(255,255,255,0.3)',
                                fontSize: 12, color: 'white',
                                touchAction: 'manipulation',
                                WebkitTapHighlightColor: 'transparent',
                            }}>
                            <Gear size={16} weight="bold" />
                            <span style={{
                                position: 'absolute',
                                right: 3,
                                bottom: 3,
                                fontSize: 10,
                                fontWeight: 700,
                                background: 'rgba(0,0,0,0.28)',
                                borderRadius: 999,
                                padding: '0 4px',
                            }}>
                                {participantChars.length}
                            </span>
                        </button>
                        <button
                            onClick={() => setShowResetDialog(true)}
                            className="flex items-center justify-center"
                            style={{
                                width: 44, height: 44, borderRadius: 7,
                                background: 'rgba(255,255,255,0.2)',
                                border: '1px solid rgba(255,255,255,0.3)',
                                fontSize: 12, color: 'white',
                                touchAction: 'manipulation',
                                WebkitTapHighlightColor: 'transparent',
                            }}>
                            <ArrowCounterClockwise size={16} weight="bold" />
                        </button>
                    </div>
                </div>
            </div>

            {/* ── Festival banner (compact) ── */}
            {(todayFestival || festivalAnnounce) && (
                <div className="sully-side-bleed flex-shrink-0 text-center py-1 px-2" style={{
                    background: `linear-gradient(90deg, ${pal.titlebar}cc, ${pal.accent}cc)`,
                    fontSize: 11, fontWeight: 700, color: 'white', letterSpacing: '0.05em',
                }}>
                    {todayFestival ? <><TwemojiImg emoji={todayFestival.emoji} size={11} /> {todayFestival.name}</> : festivalAnnounce}
                </div>
            )}

            {/* 横过来的手机放不下地图和标签窗口，这一段整体滚动，顶栏和行动按钮不动；其余情况这层不参与布局 */}
            <div className="contents short:flex short:flex-col short:flex-1 short:min-h-0 short:overflow-y-auto short:overflow-x-hidden short:*:shrink-0">
            {/* ── 地图窗口 ── */}
            <div className="flex-shrink-0 mx-2 mt-2 retro-window">
                <div className="retro-titlebar">
                    <span>cityview.exe — {si.zh}季 Y{gameState.year ?? 1}</span>
                    <span className="retro-dots">
                        <span className="retro-dot" style={{ background: '#fbbf24' }}>─</span>
                        <span className="retro-dot" style={{ background: '#86efac' }}>□</span>
                    </span>
                </div>
                <WorldMap gameState={gameState} />
            </div>

            {/* ── Chaos meter (compact retro bar) ── */}
            <div className="flex items-center gap-2 mx-2 mt-1.5 px-2 py-1 retro-inset" style={{ borderRadius: 4 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: pal.ink, minWidth: 32 }}>{chaosLabel}</span>
                <div className="flex-1 h-2 rounded-sm overflow-hidden" style={{ background: 'rgba(0,0,0,0.08)', border: `1px solid ${pal.accent}30` }}>
                    <div className="h-full transition-all duration-700 ease-out" style={{
                        width: `${gameState.chaosLevel}%`,
                        background: gameState.chaosLevel > 70
                            ? 'linear-gradient(90deg, #e05070, #d060a0)'
                            : `linear-gradient(90deg, ${pal.titlebar}, ${pal.accent})`,
                        borderRadius: 1,
                    }} />
                </div>
                <span style={{ fontSize: 11, fontWeight: 700, color: pal.ink, fontFamily: 'monospace' }}>{gameState.chaosLevel}</span>
            </div>

            {/* ── Turn status (compact) ── */}
            {(turnGen.running || isUserTurn) && (
                <div className="mx-2 mt-1 px-2 py-1 flex items-center gap-1.5" style={{
                    fontSize: 12, fontWeight: 600,
                    color: turnGen.running ? '#553a80' : '#2f5540',
                    background: turnGen.running ? 'rgba(139,107,184,0.1)' : 'rgba(91,139,107,0.1)',
                    borderRadius: 4,
                    border: `1px solid ${turnGen.running ? 'rgba(139,107,184,0.2)' : 'rgba(91,139,107,0.2)'}`,
                }}>
                    {turnGen.running ? (
                        <><Gear size={12} weight="bold" className="animate-spin" /> {generationText(turnGen)}</>
                    ) : (
                        <><Star size={12} weight="fill" /> 你的回合</>
                    )}
                </div>
            )}

            {(participantChars.length > 0 || isMainPlotThinking) && (
                <div className="mx-2 mt-1 px-2 py-1.5 retro-inset" style={{ borderRadius: 4 }}>
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                        {isMainPlotThinking && (
                            <div style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 6,
                                padding: '4px 8px',
                                borderRadius: 999,
                                border: '1px solid rgba(184,108,61,0.35)',
                                background: 'rgba(184,108,61,0.12)',
                                color: '#6a4023',
                                fontSize: 11,
                                fontWeight: 700,
                                flexShrink: 0,
                            }}>
                                <span style={{ fontSize: 14 }}>🎬</span>
                                <span>主线编剧室</span>
                            </div>
                        )}

                        {participantChars.map(char => {
                            const isActive = gameState.isProcessingCharTurn && gameState.currentActorId === char.id;
                            return (
                                <div
                                    key={char.id}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 6,
                                        padding: '4px 8px',
                                        borderRadius: 999,
                                        border: isActive ? '1px solid rgba(139,107,184,0.5)' : '1px solid rgba(0,0,0,0.08)',
                                        background: isActive ? 'rgba(139,107,184,0.14)' : 'rgba(255,255,255,0.55)',
                                        color: isActive ? '#553a80' : '#5f5f66',
                                        fontSize: 11,
                                        fontWeight: isActive ? 700 : 600,
                                        boxShadow: isActive ? '0 0 0 1px rgba(139,107,184,0.15) inset' : 'none',
                                        flexShrink: 0,
                                        transition: 'all 0.18s ease',
                                    }}>
                                    <TokenImg
                                        value={char.avatar}
                                        alt={char.name}
                                        style={{
                                            width: 20,
                                            height: 20,
                                            borderRadius: 999,
                                            objectFit: 'cover',
                                            boxShadow: isActive ? '0 0 0 2px rgba(139,107,184,0.22)' : 'none',
                                        }}
                                    />
                                    <span>{char.name}</span>
                                    {isActive && (
                                        <span style={{
                                            width: 6,
                                            height: 6,
                                            borderRadius: '50%',
                                            background: '#8b6bb8',
                                            boxShadow: '0 0 10px rgba(139,107,184,0.45)',
                                        }} />
                                    )}
                                </div>
                            );
                        })}
                    </div>
                    {(activeThinkingChar || isMainPlotThinking) && (
                        <div style={{ marginTop: 5, fontSize: 12, color: '#544b60', fontWeight: 700 }}>
                            {isMainPlotThinking
                                ? generationText(turnGen)
                                : `${activeThinkingChar?.name || '角色'} 正在思考…`}
                        </div>
                    )}
                </div>
            )}

            {/* ── Content window with tabs ── */}
            <div className="flex-1 flex flex-col min-h-0 short:min-h-[180px] mx-2 mt-1.5 mb-1 retro-window overflow-hidden" style={{ minWidth: 0 }}>
                {/* Retro tab bar as titlebar */}
                <div className="retro-titlebar" style={{ padding: 0 }}>
                    {([
                        ['npcs', '住户', UsersThree],
                        ['drama', '动态', MaskSad],
                        ['relations', '关系', HeartHalf],
                    ] as const).map(([tab, label, Icon]) => (
                        <button key={tab} onClick={() => { trackEvent('切换城市面板标签', { tab }); setActiveTab(tab as any); }}
                            className="flex items-center gap-1 px-3 py-2"
                            style={{
                                fontSize: 12, fontWeight: 700,
                                color: activeTab === tab ? pal.ink : 'white',
                                background: activeTab === tab ? pal.windowBg : 'transparent',
                                borderRight: `1px solid ${pal.accent}40`,
                                borderBottom: activeTab === tab ? `2px solid ${pal.windowBg}` : '2px solid transparent',
                                marginBottom: activeTab === tab ? -2 : 0,
                                borderRadius: activeTab === tab ? '4px 4px 0 0' : 0,
                            }}>
                            <Icon size={11} weight="bold" /> {TAB_LABELS[tab]}
                        </button>
                    ))}
                    <div className="flex-1" />
                </div>
                <div className="flex-1 overflow-y-auto overflow-x-hidden no-scrollbar" style={{ background: pal.windowBg, minWidth: 0 }}>
                    {activeTab === 'npcs' && <NPCGrid gameState={gameState} onLongPressNpc={setEditingNpc} />}
                    {activeTab === 'drama' && <DramaFeed gameState={gameState} />}
                    {activeTab === 'relations' && <RelationsTab gameState={gameState} />}
                </div>
            </div>
            </div>

            {/* ── 生成状态：停止、失败原因与重试 ── */}
            <GenerationStatus generation={archiveGen} onRetry={() => { void handleArchiveAndReset(); }} layout="inline" className="mx-2 mb-1" />
            {turnGen.failure && (
                <GenerationStatus generation={turnGen} onRetry={() => { void retryTurn(); }} layout="inline" className="mx-2 mb-1"
                    text={{ lead: mainPlotPending ? '主线编剧室卡壳了。' : `${characters.find(char => char.id === gameState.charQueue[0])?.name || '角色'}这回合没能行动。` }} />
            )}
            {turnGen.running && (
                <div className="flex-shrink-0 px-2 pb-2 pt-1" style={{ paddingBottom: 'max(8px, var(--safe-bottom, 0px))' }}>
                    <button onClick={turnGen.stop} disabled={!turnGen.canStop} className="retro-btn w-full min-h-[40px]">停止</button>
                </div>
            )}

            {/* ── Bottom action bar (retro buttons) ── */}
            {isUserTurn && (
                <div className="flex-shrink-0 flex gap-2 px-2 pb-2 pt-1"
                    style={{ paddingBottom: 'max(8px, var(--safe-bottom, 0px))' }}>
                    <button onClick={() => setActionPanel('stir')}
                        className="flex-1 retro-btn retro-btn-primary flex items-center justify-center gap-1"
                        style={{ padding: '7px 8px' }}>
                        <MaskHappy size={13} weight="bold" /> 搅局
                    </button>
                    <button onClick={() => setActionPanel('add')}
                        className="flex-1 retro-btn retro-btn-primary flex items-center justify-center gap-1"
                        style={{ padding: '7px 8px', background: `linear-gradient(180deg, #7badc4, #5b8fa8)` }}>
                        <UserPlus size={13} weight="bold" /> 拉人
                    </button>
                    <button onClick={handleWatch}
                        className="flex-1 retro-btn flex items-center justify-center gap-1"
                        style={{ padding: '7px 8px' }}>
                        <Eye size={13} weight="bold" /> 吃瓜
                    </button>
                </div>
            )}

            {/* ── 行动面板 ── */}
            {actionPanel !== 'none' && isUserTurn && (
                <ActionPanel
                    gameState={gameState}
                    mode={actionPanel}
                    onStir={handleStir}
                    onAdd={handleAddNpc}
                    onClose={() => setActionPanel('none')}
                />
            )}

            {showSettings && (
                <LifeSimSettingsPanel
                    characters={characters}
                    selectedCharIds={resolveParticipantCharIds(gameState)}
                    apiPresets={apiPresets}
                    useIndependentApiConfig={!!gameState.useIndependentApiConfig}
                    independentApiConfig={gameState.independentApiConfig}
                    onToggleChar={handleToggleParticipantChar}
                    onSelectAll={handleSelectAllParticipantChars}
                    onSelectNone={handleClearParticipantChars}
                    onSaveApiSettings={handleSaveLifeSimApiSettings}
                    onClose={() => setShowSettings(false)}
                />
            )}

            {editingNpc && (
                <NPCEditorPanel
                    npc={editingNpc}
                    onSave={handleSaveNpcEdits}
                    onClose={() => setEditingNpc(null)}
                />
            )}

            {/* ── 回放弹窗 ── */}
            {showReplay && gameState.replayPending && gameState.replayPending.length > 0 && (
                <NarrativeReplayOverlay
                    actions={gameState.replayPending}
                    currentIndex={replayIndex}
                    onNext={nextReplay}
                />
            )}

            {/* ── 游戏结束 ── */}
            {showGameOver && (
                <GameOverOverlay reason={gameState.gameOverReason} onRestart={() => setShowResetDialog(true)} />
            )}

            {/* 置底渲染 + GameOverOverlay z-[45]，确保游戏结束时点重建城市能正常弹出重置确认框 */}
            {showResetDialog && (
                <ResetCityDialog
                    participantCount={participantChars.length}
                    mainPlotCount={gameState.actionLog.filter(action => action.storyKind === 'main_plot').length}
                    generation={archiveGen}
                    onCancel={() => setShowResetDialog(false)}
                    onArchiveAndReset={handleArchiveAndReset}
                    onDirectReset={handleDirectReset}
                />
            )}
        </div>
    );
};

export default LifeSimApp;
