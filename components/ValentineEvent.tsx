import { loadCharacterContextMessages } from '../utils/chatContextRange';

/**
 * ValentineEvent.tsx
 * 情人节特别推送模块 (2026.2.14)
 *
 * 独立模块，不修改任何已有结构。
 * - 弹窗提示 → 查看 / 没兴趣 / 先检查API
 * - 特殊页面：向AI发送情人节提示词，DateApp风格立绘展示
 * - 对话存入 chat/date 通用上下文
 * - 降级入口：桌面第三页 "特别时光" app
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { MomentLobby, type MomentView } from './events/MomentLobby';
import { useOS } from '../context/OSContext';
import { DB } from '../utils/db';
import { ContextBuilder } from '../utils/context';
import { safeFetchJson, extractContent } from '../utils/safeApi';
import { useGeneration } from '../hooks/useGeneration';
import { getGenerationState } from '../utils/generationRuns';
import { AppID, CharacterProfile, SpecialMomentRecord } from '../types';
import { shareOrDownloadBlob } from '../utils/shareExport';
import TokenImg from './os/TokenImg';
import ApiSlotEditor from './settings/ApiSlotEditor';
import { pickDialogueApi } from '../utils/characterApi';
import { isImageValue } from '../utils/blobRef';
import { WhiteDaySession, isWhiteDayEventAvailable, WHITEDAY_RECORD_KEY } from './WhiteDayEvent';
import { Like520Session, isLike520EventAvailable, isLike520Past, LIKE520_RECORD_KEY } from './Like520Event';
import {
    QixiDemoSession,
    QIXI_DEMO_RECORD_KEY,
    QixiReplaySnapshot,
    QixiReturnPayload,
    QixiSessionMode,
} from './events/qixi/QixiDemoEvent';
import {
    ChristmasVigilSession,
    CHRISTMAS_RECORD_KEY,
    type ChristmasReplaySnapshot,
    type ChristmasReturnPayload,
} from './events/christmas/ChristmasVigilEvent';
import { CHRISTMAS_BUNDLE_STORAGE_PREFIX } from '../utils/christmas2026/prompts';
import type { ChristmasJourney } from '../utils/christmas2026/journey';
import { WindowSession } from './events/christmas/window/WindowSession';
import { FifthSession } from './events/christmas/fifth/FifthSession';
import { FifthPresence } from './events/christmas/fifth/FifthPresence';
import { fifthLaneOf, saveAlbum } from '../utils/christmas2026/fifthBook';
import { laneOf, saveBook } from './events/christmas/window/trip';
import { SESSION_SPACE_ID } from '../utils/userSpaces';
import { ChristmasDateSession } from './events/christmas/ChristmasDateSession';
import { saveDateBook } from '../utils/christmas2026/dateBook';
import {
    collectChristmasJourney, completedChristmasRecord, hasChristmasReplayRecord, readChristmasReplay, saveChristmasChatPair,
} from '../utils/christmas2026/records';
import { resolveCharacterUser } from '../utils/userPersona';
import { useLocalBackHandler } from '../hooks/useLocalBackHandler';
import { injectMemoryPalace } from '../utils/memoryPalace/pipeline';
import { markAmsgStateDirty } from '../utils/amsgStateSync';
import { createQixiChatMessagePair } from '../utils/qixiChatCard';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import { swallowLiftClick } from './novel/useSegmentMenuGesture';
import { trackEvent } from '../utils/analytics';
import { useAppShortcut } from '../utils/appShortcutLaunch';
import { isYearReviewOpen, YEAR_REVIEW_YEAR } from '../utils/yearReview/opening';

const YearReviewSession = React.lazy(() => import('./yearReview/YearReviewSession'));

// ============================================================
// 情人节立绘 Sprite 映射 (占位 emoji，等图片整理好后替换为图床URL)
// ============================================================
const VALENTINE_SPRITES: Record<string, string> = {
    happy:   'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/Vha.png',
    sad:     'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/Vsad.png',
    normal:  'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/VNormal.png',
    angry:   'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/VAn.png',
    shy:     'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/Vshy.png',
    love:    'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/VBl.png',
};

// localStorage keys
const VALENTINE_DISMISSED_KEY = 'sullyos_valentine_2026_dismissed';
const VALENTINE_COMPLETED_KEY = 'sullyos_valentine_2026_completed';
const VALENTINE_RECORD_KEY = 'valentine_2026';

// ============================================================
// 工具函数
// ============================================================

/** 判断今天是否是情人节 (2026-02-14) */
const isValentineDay = (): boolean => {
    const now = new Date();
    return now.getFullYear() === 2026 && now.getMonth() === 1 && now.getDate() === 14;
};

/** 判断是否应该显示弹窗 */
export const shouldShowValentinePopup = (): boolean => {
    if (!isValentineDay()) return false;
    try {
        if (localStorage.getItem(VALENTINE_DISMISSED_KEY)) return false;
        if (localStorage.getItem(VALENTINE_COMPLETED_KEY)) return false;
    } catch { /* ignore */ }
    return true;
};

/** 判断情人节活动是否当前可用（2026年2月） */
export const isValentineEventAvailable = (): boolean => {
    const now = new Date();
    return now.getFullYear() === 2026 && now.getMonth() === 1;
};

/** 判断情人节活动是否已过期（2026年2月之后，永久可回看） */
export const isValentinePast = (): boolean => {
    const now = new Date();
    return now.getFullYear() > 2026 || (now.getFullYear() === 2026 && now.getMonth() > 1);
};

// ============================================================
// 解析对话中的情绪标签
// ============================================================
interface ValentineDialogueLine {
    text: string;
    emotion: string;
}

export const parseValentineDialogue = (raw: string): ValentineDialogueLine[] => {
    if (!raw) return [];
    const lines = raw.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const results: ValentineDialogueLine[] = [];
    let currentEmotion = 'normal';

    for (const line of lines) {
        // Skip system noise
        if (line.startsWith('(') && line.endsWith(')')) continue;
        if (line.startsWith('[system') || line.startsWith('(system')) continue;

        const tagMatch = line.match(/^\[([a-zA-Z0-9_\-]+)\]\s*(.*)/);
        let content = line;

        if (tagMatch) {
            currentEmotion = tagMatch[1].toLowerCase();
            content = tagMatch[2];
        } else {
            const standaloneTag = line.match(/^\[([a-zA-Z0-9_\-]+)\]$/);
            if (standaloneTag) {
                currentEmotion = standaloneTag[1].toLowerCase();
                continue;
            }
        }
        if (content) {
            results.push({ text: content, emotion: currentEmotion });
        }
    }
    return results;
};

/** 判断是否为 Sully 角色 */
const isSullyChar = (char?: CharacterProfile): boolean => {
    if (!char) return false;
    return char.name.toLowerCase().includes('sully');
};

/** 获取角色实际可用的表情列表（用于 prompt） */
const getAvailableEmotions = (char: CharacterProfile): string[] => {
    if (isSullyChar(char)) {
        // Sully 使用情人节专属表情
        return Object.keys(VALENTINE_SPRITES);
    }
    // 其他角色：从 sprites 配置 + customDateSprites 获取实际可用表情
    const REQUIRED = ['normal', 'happy', 'angry', 'sad', 'shy'];
    const custom = char.customDateSprites || [];
    const available = [...REQUIRED, ...custom];
    // 只保留角色真正有立绘的
    if (char.sprites) {
        return available.filter(e => char.sprites![e]);
    }
    return available;
};

/** 获取情绪对应的立绘 */
const getSpriteForEmotion = (emotion: string, char?: CharacterProfile): { type: 'image' | 'emoji', value: string } => {
    if (!char) {
        return { type: 'emoji', value: VALENTINE_SPRITES['normal'] };
    }

    const isSully = isSullyChar(char);

    if (isSully) {
        // Sully: 优先情人节专属立绘占位，未来会替换为图床URL
        const valentineMap: Record<string, string> = {
            happy: 'happy', sad: 'sad', normal: 'normal',
            angry: 'angry', shy: 'shy', love: 'love',
            upset: 'angry', excited: 'happy', bliss: 'love',
            embarrassed: 'shy', joyful: 'happy', tender: 'love',
        };
        const mapped = valentineMap[emotion] || 'normal';
        const spriteUrl = VALENTINE_SPRITES[mapped];
        // 当占位emoji被替换为URL后，这里会自动识别为 image 类型
        if (isImageValue(spriteUrl)) {
            return { type: 'image', value: spriteUrl };
        }
        return { type: 'emoji', value: spriteUrl || VALENTINE_SPRITES['normal'] };
    }

    // 非 Sully 角色：使用角色自己的见面立绘（和 DateApp 一致）
    if (char.sprites) {
        const sprite = char.sprites[emotion] || char.sprites['normal'];
        if (sprite) {
            return { type: 'image', value: sprite };
        }
    }
    // 最终降级到头像
    return { type: 'image', value: char.avatar };
};

// ============================================================
// 情人节弹窗组件
// ============================================================
interface ValentinePopupProps {
    onView: () => void;
    onDismiss: () => void;
    onCheckApi: () => void;
}

export const ValentinePopup: React.FC<ValentinePopupProps> = ({ onView, onDismiss, onCheckApi }) => {
    return (
        <div className="fixed inset-0 z-[9998] flex items-center justify-center p-5 animate-fade-in">
            <div className="absolute inset-0 bg-black/50 backdrop-blur-md" />
            <div className="relative w-full max-w-sm bg-white/95 backdrop-blur-xl rounded-[2.5rem] shadow-2xl border border-pink-200/50 overflow-hidden animate-slide-up short:max-h-full short:overflow-y-auto">
                {/* 装饰性心形背景 */}
                <div className="absolute top-0 right-0 w-32 h-32 bg-gradient-to-bl from-pink-100/60 to-transparent rounded-bl-full pointer-events-none" />
                <div className="absolute bottom-0 left-0 w-24 h-24 bg-gradient-to-tr from-red-50/40 to-transparent rounded-tr-full pointer-events-none" />

                {/* Header */}
                <div className="pt-8 pb-4 short:pt-5 px-6 text-center relative">
                    <div className="text-4xl mb-3 short:hidden animate-bounce">💌</div>
                    <h2 className="text-lg font-extrabold text-slate-800">Sully好像有话对你说？</h2>
                    <p className="text-[11px] text-pink-400 mt-1.5 font-medium">2026 Valentine's Day Special</p>
                    <p className="text-[10px] text-slate-400 mt-2 leading-relaxed">想听其他角色的心声？可以在桌面「特别时光」中找到</p>
                </div>

                {/* Buttons */}
                <div className="px-6 pb-8 pt-2 short:pb-4 space-y-3 relative">
                    <button
                        onClick={onView}
                        className="w-full py-3.5 bg-gradient-to-r from-pink-500 to-rose-500 text-white font-bold rounded-2xl shadow-lg shadow-pink-200 active:scale-95 transition-transform text-sm flex items-center justify-center gap-2"
                    >
                        <span>查看</span>
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4"><path fillRule="evenodd" d="M3 10a.75.75 0 0 1 .75-.75h10.638L10.23 5.29a.75.75 0 1 1 1.04-1.08l5.5 5.25a.75.75 0 0 1 0 1.08l-5.5 5.25a.75.75 0 1 1-1.04-1.08l4.158-3.96H3.75A.75.75 0 0 1 3 10Z" clipRule="evenodd" /></svg>
                    </button>

                    <button
                        onClick={onCheckApi}
                        className="w-full py-3 bg-slate-100 text-slate-600 font-bold rounded-2xl active:scale-95 transition-transform text-sm"
                    >
                        我先检查API！
                    </button>

                    <button
                        onClick={onDismiss}
                        className="w-full py-2.5 text-slate-400 text-xs font-medium active:scale-95 transition-transform"
                    >
                        没兴趣
                    </button>
                </div>
            </div>
        </div>
    );
};

// ============================================================
// API 配置内联组件
// ============================================================
const InlineApiSetup: React.FC<{ onDone: () => void; onBack: () => void }> = ({ onDone, onBack }) => {
    const { apiConfig, updateApiConfig } = useOS();

    return (
        <div className="fixed inset-0 z-[9998] flex items-center justify-center p-5 animate-fade-in">
            <div className="absolute inset-0 bg-black/50 backdrop-blur-md" />
            <div className="relative w-full max-w-sm bg-white/95 backdrop-blur-xl rounded-[2.5rem] shadow-2xl border border-white/30 overflow-hidden animate-slide-up max-h-[85vh] flex flex-col">
                <div className="px-6 pt-6 pb-2 text-center shrink-0">
                    <div className="text-2xl mb-1">🔧</div>
                    <h3 className="text-lg font-bold text-slate-800">API 配置</h3>
                    <p className="text-[11px] text-slate-400 mt-1">配置完成后即可查看情人节特别推送</p>
                </div>

                <div className="px-6 py-4 overflow-y-auto no-scrollbar flex-1">
                    <div className="bg-white rounded-2xl p-4 text-slate-800 shadow-sm">
                        <ApiSlotEditor
                            slotName="节日活动"
                            allowFollow={false}
                            value={pickDialogueApi(apiConfig)}
                            onCommit={(next) => {
                                if (next) updateApiConfig(next);
                            }}
                            helperText="此处直接修改全局主对话 API，自动保存生效。"
                            meta={{ appId: 'event', appName: '节日活动' }}
                        />
                    </div>
                </div>

                <div className="px-6 pb-6 pt-2 flex gap-3 shrink-0">
                    <button onClick={onBack} className="flex-1 py-3 bg-slate-100 text-slate-500 font-bold rounded-2xl active:scale-95 transition-transform text-sm">
                        返回
                    </button>
                    <button onClick={onDone} className="flex-1 py-3 bg-gradient-to-r from-pink-500 to-rose-500 text-white font-bold rounded-2xl shadow-lg shadow-pink-200 active:scale-95 transition-transform text-sm">
                        前往查看 💌
                    </button>
                </div>
            </div>
        </div>
    );
};

// ============================================================
// 情人节特别页面 - 核心体验
// ============================================================
interface ValentineSessionProps {
    charId?: string; // 如果从"特别时光"app进入，可以指定角色
    onClose: () => void;
}

export const ValentineSession: React.FC<ValentineSessionProps> = ({ charId, onClose }) => {
    const { characters, characterGroups, activeCharacterId, apiConfig, userProfile, addToast, virtualTime, updateCharacter, groups, realtimeConfig } = useOS();
    const picker=useRef<MomentView>({});
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true, zIndex: 10010 });

    // 角色选择
    const [selectedCharId, setSelectedCharId] = useState<string>(charId || activeCharacterId || '');
    const [phase, setPhase] = useState<'select' | 'loading' | 'session'>(charId ? 'loading' : 'select');
    // 从角色卡片进来时先找已有记录；点「重新生成」进等待页时不找，否则会立刻跳回旧内容
    const loadExistingRef = useRef(true);
    const generation = useGeneration(`valentine:${selectedCharId}`, {
        onSettled: outcome => {
            if (phase !== 'loading') return;
            if (outcome === 'done') void showSavedMessage(selectedCharId);
            else if (outcome === 'stopped') setPhase(dialogueLines.length > 0 ? 'session' : 'select');
        },
    });

    // 对话状态
    const [dialogueLines, setDialogueLines] = useState<ValentineDialogueLine[]>([]);
    const [currentLineIndex, setCurrentLineIndex] = useState(0);
    const [displayedText, setDisplayedText] = useState('');
    const [isAnimating, setIsAnimating] = useState(false);
    const [currentEmotion, setCurrentEmotion] = useState('normal');
    const [fullContent, setFullContent] = useState('');

    const scrollRef = useRef<HTMLDivElement>(null);
    const recordRef = useRef<HTMLDivElement>(null);

    const char = characters.find(c => c.id === selectedCharId);

    // 立绘调整
    const [showSpriteSettings, setShowSpriteSettings] = useState(false);
    const [localSpriteScale, setLocalSpriteScale] = useState(char?.spriteConfig?.scale ?? 1);
    const [localSpriteX, setLocalSpriteX] = useState(char?.spriteConfig?.x ?? 0);
    const [localSpriteY, setLocalSpriteY] = useState(char?.spriteConfig?.y ?? 0);

    // 记录视图
    const [showRecord, setShowRecord] = useState(false);
    const [isExporting, setIsExporting] = useState(false);

    // 长按删除
    const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
    const handleDeleteRecord = async (cId: string) => {
        try {
            // 1. 删除角色上的 specialMomentRecords
            const targetChar = characters.find(c => c.id === cId);
            if (targetChar) {
                const updatedRecords = { ...(targetChar.specialMomentRecords || {}) };
                delete updatedRecords[VALENTINE_RECORD_KEY];
                updateCharacter(cId, { specialMomentRecords: updatedRecords });
            }
            // 2. 删除聊天记录中的情人节消息
            const msgs = await DB.getMessagesByCharId(cId);
            const valentineIds = msgs
                .filter(m => m.metadata?.valentineEvent)
                .map(m => m.id)
                .filter((id): id is number => id !== undefined);
            if (valentineIds.length > 0) {
                await DB.deleteMessages(valentineIds);
            }
            addToast(`已删除 ${targetChar?.name || ''} 的情人节记录`, 'success');
        } catch (e) {
            console.error('Delete valentine record failed:', e);
            addToast('删除失败', 'error');
        } finally {
            setDeleteTargetId(null);
        }
    };

    const hydrateSessionFromContent = (content: string) => {
        setFullContent(content);
        const lines = parseValentineDialogue(content);
        if (lines.length === 0) {
            setDialogueLines([{ text: content.replace(/\[.*?\]/g, '').trim(), emotion: 'normal' }]);
        } else {
            setDialogueLines(lines);
        }
        setCurrentLineIndex(0);
        setDisplayedText('');
        setPhase('session');
    };

    const loadExistingValentineRecord = async (cId: string): Promise<boolean> => {
        const targetChar = characters.find(c => c.id === cId);
        const persistentRecord = targetChar?.specialMomentRecords?.[VALENTINE_RECORD_KEY] as SpecialMomentRecord | undefined;

        if (persistentRecord?.content?.trim()) {
            hydrateSessionFromContent(persistentRecord.content);
            return true;
        }

        const msgs = await DB.getMessagesByCharId(cId);
        const lastValentineMsg = [...msgs]
            .reverse()
            .find(m => m.role === 'assistant' && m.type === 'text' && !!m.metadata?.valentineEvent && !!m.content?.trim());

        if (!lastValentineMsg) return false;

        const migratedRecord: SpecialMomentRecord = {
            content: lastValentineMsg.content,
            timestamp: lastValentineMsg.timestamp,
            source: 'migrated'
        };

        updateCharacter(cId, {
            specialMomentRecords: {
                ...(targetChar?.specialMomentRecords || {}),
                [VALENTINE_RECORD_KEY]: migratedRecord,
            }
        });

        hydrateSessionFromContent(lastValentineMsg.content);
        return true;
    };

    const showSavedMessage = async (cId: string) => {
        try {
            const saved = (await DB.getMessagesByCharId(cId)).filter(m => m.role === 'assistant' && m.metadata?.valentineEvent).pop();
            if (saved) hydrateSessionFromContent(saved.content);
            else setPhase('select');
        } catch (error) {
            console.error('Valentine record load failed:', error);
            setPhase('select');
        }
    };

    // 自动开始（如果已选角色）
    useEffect(() => {
        if (phase !== 'loading' || !selectedCharId) return;
        const loadExisting = loadExistingRef.current;
        loadExistingRef.current = true;
        if (!loadExisting) return;
        loadExistingValentineRecord(selectedCharId)
            .catch(error => { console.error('Valentine record load failed:', error); return false; })
            .then(found => {
                // 上一轮还在生成、或失败后还没处理：等待页和失败页照常显示，不另发一份
                if (!found && getGenerationState(`valentine:${selectedCharId}`).status === 'idle') void generateValentineMessage(selectedCharId);
            });
    }, [phase, selectedCharId]);

    // 打字机效果
    useEffect(() => {
        const currentLine = dialogueLines[currentLineIndex];
        if (!currentLine) return;

        setCurrentEmotion(currentLine.emotion);
        setIsAnimating(true);
        setDisplayedText('');
        let i = 0;
        const timer = setInterval(() => {
            setDisplayedText(currentLine.text.substring(0, i + 1));
            i++;
            if (i >= currentLine.text.length) {
                clearInterval(timer);
                setIsAnimating(false);
            }
        }, 30);
        return () => clearInterval(timer);
    }, [currentLineIndex, dialogueLines]);

    // 自动滚动
    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [displayedText]);

    /** 生成情人节特别消息 */
    const generateValentineMessage = (cId: string) => generation.run('正在准备要对你说的话', async gen => {
        const c = characters.find(ch => ch.id === cId);
        if (!c) throw new Error('未找到该角色。请重新选择。');
        if (!apiConfig.baseUrl || !apiConfig.apiKey) throw new Error('尚未配置 API。请在「设置」中填写后重试。');

        // 获取聊天历史摘要
        const msgs = await loadCharacterContextMessages(c);
        const recentMsgs = msgs.map(m => {
            const content = m.type === 'image' ? '[图片]' : m.content;
            return `${m.role}: ${content}`;
        }).join('\n');

        await injectMemoryPalace(c, undefined, '情人节 我们在一起的回忆');
        const characterContextInput = { char: c, user: userProfile, includeDetailedMemories: true };


        // 根据角色获取可用表情列表
        const availableEmotions = getAvailableEmotions(c);

        const valentinePrompt = `### 特别场景：情人节特别推送 (Valentine's Day Special)

当前日期: 2026年2月14日 情人节
当前时间: ${virtualTime.day} ${virtualTime.hours.toString().padStart(2, '0')}:${virtualTime.minutes.toString().padStart(2, '0')}

### 背景说明
今天是情人节。系统触发了一个特别推送功能，你现在有机会对${userProfile.name}说一段特别的话。
这是一个特殊的、温馨的时刻。

### 你的任务
请用你自己的方式，对${userProfile.name}说一段情人节特别的话。内容应包括：
1. **回顾**：回想你们认识以来的点点滴滴（参考聊天记录和记忆）
2. **感受**：表达你对这段关系的真实感受
3. **期待**：对未来的期待和心愿

### 重要提示
- 你和${userProfile.name}的关系不一定是恋人关系。请根据你们实际的互动历史和关系来表达。
- 可以是恋人的深情告白，也可以是好朋友的真挚感谢，或者是伙伴之间的温暖鼓励。
- 用你的性格和说话方式来表达，保持角色一致性。
- 内容可以稍微长一点，毕竟这是一年一次的特别时刻。
- 要真诚、有温度。

### 输出格式（视觉小说脚本模式）
使用情绪标签 + 对话内容的格式，一行一个节拍：
**仅限使用以下情绪标签**: ${availableEmotions.join(', ')}
格式示例:
[${availableEmotions.includes('shy') ? 'shy' : availableEmotions[0]}] "情人节快乐..."
[${availableEmotions.includes('happy') ? 'happy' : availableEmotions[0]}] 开心地笑了起来
[${availableEmotions.includes('bliss') ? 'bliss' : availableEmotions.includes('happy') ? 'happy' : availableEmotions[0]}] "能认识你真的太好了。"

禁止使用不在列表中的情绪标签。台词用双引号，动作直接写。`;

        const data = await safeFetchJson(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
            body: JSON.stringify({
                model: apiConfig.model,
                messages: (await ContextBuilder.buildCharacterRequest({ ...characterContextInput, scene: 'apps.valentine' }, [
                    { role: 'user', content: `[最近记录 (Previous Context)]:\n${recentMsgs}\n\n---\n\n${valentinePrompt}` }
                ])),
                temperature: 0.88
            }),
            signal: gen.signal,
        }, 0, 0, { appId: 'special-moments', appName: '情人节企划', charId: c.id, charName: c.name, purpose: '情人节剧情生成' });
        const content = extractContent(data);
        if (!content) throw new Error('模型返回内容为空。请重试。');
        gen.commit();

        // 保存到数据库（作为 date 来源，可被 chat 和 dateapp 读到上下文）
        await DB.saveMessage({
            charId: cId,
            role: 'user',
            type: 'text',
            content: '[系统] 情人节特别推送已触发。',
            metadata: { source: 'date', isOpening: true, valentineEvent: true }
        });
        await DB.saveMessage({
            charId: cId,
            role: 'assistant',
            type: 'text',
            content: content,
            metadata: { source: 'date', valentineEvent: true }
        });
        // 节日推送落进的是通用聊天历史，也是主动消息 2.0 云端快照的素材：
        // 落库点自己负责打脏，别指望下面那次 updateCharacter 顺带带上。
        markAmsgStateDirty({ char: c, userProfile, groups, realtimeConfig });

        updateCharacter(cId, prev => ({
            specialMomentRecords: {
                ...(prev.specialMomentRecords || {}),
                [VALENTINE_RECORD_KEY]: {
                    content,
                    timestamp: Date.now(),
                    source: 'generated'
                }
            }
        }));

        // 标记已完成
        try { localStorage.setItem(VALENTINE_COMPLETED_KEY, Date.now().toString()); } catch { /* */ }

    });

    /** 点击屏幕推进对话 */
    const handleScreenClick = (e: React.MouseEvent) => {
        if ((e.target as HTMLElement).closest('button, .control-zone')) return;

        if (isAnimating) {
            // 跳过动画
            const currentLine = dialogueLines[currentLineIndex];
            if (currentLine) {
                setDisplayedText(currentLine.text);
                setIsAnimating(false);
            }
            return;
        }

        // 下一行
        if (currentLineIndex < dialogueLines.length - 1) {
            setCurrentLineIndex(prev => prev + 1);
        }
    };

    /** 重新生成 */
    const handleRegenerate = async () => {
        if (!selectedCharId) return;
        if (phase !== 'loading' && (char?.specialMomentRecords?.[VALENTINE_RECORD_KEY] || dialogueLines.length > 0)) {
            const ok = await requestConfirm({
                title: '重新生成情人节特别心声？',
                message: '将重新调用 AI 生成一段新的情人节对话，并覆盖已保存的情人节记录。',
                confirmText: '确认重新生成',
                variant: 'warning',
            });
            if (!ok) return;
        }
        setShowRecord(false);
        if (phase !== 'loading') { loadExistingRef.current = false; setPhase('loading'); }
        void generateValentineMessage(selectedCharId);
    };

    /** 保存立绘配置 */
    const handleSaveSpriteConfig = () => {
        setShowSpriteSettings(false);
        if (selectedCharId) {
            updateCharacter(selectedCharId, {
                spriteConfig: { scale: localSpriteScale, x: localSpriteX, y: localSpriteY }
            });
        }
    };

    /** 导出记录为长图 */
    const handleExportImage = async () => {
        if (!recordRef.current || isExporting) return;
        setIsExporting(true);
        try {
            const mod = await import('html2canvas');
            const html2canvas = mod.default;
            const canvas = await html2canvas(recordRef.current, {
                backgroundColor: '#faf6f1',
                scale: 2,
                useCORS: true,
                logging: false,
            });
            const fileName = `valentine_${char?.name || 'record'}_2026.png`;

            const blob = await new Promise<Blob>((resolve, reject) => {
                canvas.toBlob(result => result ? resolve(result) : reject(new Error('长图生成失败')), 'image/png');
            });
            const result = await shareOrDownloadBlob({ blob, fileName, shareTitle: '特别时光 - 导出长图' });
            if (result === 'cancelled') return;
            addToast('导出成功', 'success');
        } catch (e: any) {
            console.error('Export failed:', e);
            addToast('导出失败，请截图保存', 'error');
        } finally {
            setIsExporting(false);
        }
    };

    // ----- 角色选择界面 -----
    if (phase === 'select') {
        return <div className="fixed inset-0 z-[9997]">
            <MomentLobby direct memory={picker} characters={characters} groups={characterGroups} current={activeCharacterId}
                close={onClose} onHold={swallowLiftClick} blocked={!!deleteTargetId} events={[{
                    kind:'valentine',caption:'',recordKey:VALENTINE_RECORD_KEY,
                    pick:id=>{setSelectedCharId(id);setPhase('loading');},
                    remove:async id=>{
                        setDeleteTargetId(id);
                        const name=characters.find(c=>c.id===id)?.name||'';
                        const ok=await requestConfirm({title:'删除情人节记录',message:'将删除「'+name+'」的情人节记录，包括存储的回忆和对应的聊天消息。此操作不可撤销。',confirmText:'删除',variant:'danger'});
                        if(ok)await handleDeleteRecord(id);
                        else setDeleteTargetId(null);
                    },
                }]}/>
            {confirmDialog}
        </div>;
    }

    // ----- 错误界面 -----
    if (phase === 'loading' && generation.failure) {
        return (
            <div className="fixed inset-0 z-[9997] bg-black flex flex-col items-center justify-center animate-fade-in p-8" data-statusbar-tone="light">
                <div role="alert" className="text-center max-w-sm">
                    <div className="text-4xl mb-4">😢</div>
                    <h2 className="text-white text-lg font-bold mb-2">{generation.failure.title}</h2>
                    <p className="text-slate-400 text-sm mb-6">{generation.failure.action}</p>
                    <div className="flex flex-col gap-3">
                        <button
                            onClick={() => void handleRegenerate()}
                            className="w-full py-3 bg-pink-500 text-white font-bold rounded-2xl active:scale-95 transition-transform"
                        >
                            重试
                        </button>
                        <button
                            onClick={() => { generation.dismiss(); setPhase(dialogueLines.length > 0 ? 'session' : 'select'); }}
                            className="w-full py-3 bg-slate-800 text-slate-300 font-bold rounded-2xl active:scale-95 transition-transform"
                        >
                            {dialogueLines.length > 0 ? '查看原来的内容' : '重新选择角色'}
                        </button>
                        <button
                            onClick={onClose}
                            className="w-full py-2 text-slate-500 text-sm active:scale-95 transition-transform"
                        >
                            返回
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    // ----- 加载界面 -----
    if (phase === 'loading') {
        return (
            <div className="fixed inset-0 z-[9997] bg-black flex flex-col items-center justify-center animate-fade-in" data-statusbar-tone="light">
                <div className="flex flex-col items-center gap-6">
                    <div className="relative">
                        <div className="w-20 h-20 rounded-full border-2 border-pink-500/20 flex items-center justify-center">
                            {char && <TokenImg value={char.avatar} className="w-16 h-16 rounded-full object-cover" alt="" />}
                        </div>
                        <div className="absolute inset-0 w-20 h-20 rounded-full border-2 border-transparent border-t-pink-400 animate-spin" />
                    </div>
                    <div className="text-center">
                        <p className="text-pink-300 text-sm font-light tracking-widest animate-pulse">
                            {char?.name} 正在准备要对你说的话...
                        </p>
                        <p className="text-pink-500/30 text-[10px] mt-2 tracking-wider">VALENTINE'S DAY 2026</p>
                    </div>
                    <div className="flex gap-3">
                        <button onClick={generation.stop} disabled={generation.canStop === false} className="disabled:invisible min-h-[40px] px-6 rounded-full bg-white/10 text-white/80 text-sm font-bold active:scale-95 transition-transform">停止</button>
                        <button onClick={onClose} className="min-h-[40px] px-6 rounded-full text-white/60 text-sm active:scale-95 transition-transform">返回</button>
                    </div>
                </div>

                {/* 装饰性浮动心形 */}
                <div className="absolute inset-0 pointer-events-none overflow-hidden">
                    {[...Array(6)].map((_, i) => (
                        <div
                            key={i}
                            className="absolute text-pink-500/10 animate-float"
                            style={{
                                left: `${15 + i * 15}%`,
                                top: `${60 + (i % 3) * 10}%`,
                                animationDelay: `${i * 0.5}s`,
                                animationDuration: `${3 + i * 0.5}s`,
                                fontSize: `${16 + i * 4}px`,
                            }}
                        >
                            ♥
                        </div>
                    ))}
                </div>
            </div>
        );
    }

    // ----- 正片：情人节特别对话界面 -----
    const currentLine = dialogueLines[currentLineIndex];
    const spriteInfo = getSpriteForEmotion(currentEmotion, char);
    const isLastLine = currentLineIndex >= dialogueLines.length - 1;
    const isFinished = isLastLine && !isAnimating;

    return (
        <div
            className="fixed inset-0 z-[9997] bg-black overflow-hidden select-none"
            data-statusbar-tone="light"
            onClick={handleScreenClick}
        >
            {/* 背景 */}
            <div className="absolute inset-0 bg-gradient-to-b from-[#1a0a1e] via-[#0d0a1a] to-[#0a0510] opacity-90" />

            {/* 装饰性粒子 */}
            <div className="absolute inset-0 pointer-events-none overflow-hidden">
                {[...Array(12)].map((_, i) => (
                    <div
                        key={i}
                        className="absolute rounded-full animate-float"
                        style={{
                            left: `${Math.random() * 100}%`,
                            top: `${Math.random() * 100}%`,
                            width: `${2 + Math.random() * 4}px`,
                            height: `${2 + Math.random() * 4}px`,
                            background: `rgba(${200 + Math.random() * 55}, ${100 + Math.random() * 80}, ${150 + Math.random() * 105}, ${0.15 + Math.random() * 0.2})`,
                            animationDelay: `${Math.random() * 5}s`,
                            animationDuration: `${4 + Math.random() * 4}s`,
                        }}
                    />
                ))}
            </div>

            {/* 顶部标题 */}
            <div className="absolute top-0 left-0 right-0 pt-14 text-center z-20">
                <div className="text-[10px] font-mono text-pink-400/40 tracking-[0.3em] uppercase mb-1 pointer-events-none">Valentine's Day Special</div>
                <h2 className="text-2xl font-light text-white/80 tracking-[0.2em] pointer-events-none">{char?.name}</h2>
                {/* 返回按钮 */}
                <button
                    onClick={(e) => { e.stopPropagation(); onClose(); }}
                    className="before:absolute before:-inset-[3px] before:content-[''] absolute top-14 left-4 w-9 h-9 flex items-center justify-center rounded-full bg-white/10 backdrop-blur-md border border-white/20 active:scale-90 transition-transform control-zone"
                    title="返回"
                >
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4 text-white/70">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
                    </svg>
                </button>
                {/* 立绘调整按钮 */}
                <button
                    onClick={(e) => { e.stopPropagation(); setShowSpriteSettings(s => !s); }}
                    className="before:absolute before:-inset-[3px] before:content-[''] absolute top-14 right-4 w-9 h-9 flex items-center justify-center rounded-full bg-white/10 backdrop-blur-md border border-white/20 active:scale-90 transition-transform control-zone"
                    title="调整立绘"
                >
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4 text-white/70">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28Z" />
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
                    </svg>
                </button>
            </div>

            {/* 立绘调整面板 */}
            {showSpriteSettings && (
                <div className="absolute top-28 right-4 z-50 control-zone animate-fade-in" onClick={(e) => e.stopPropagation()}>
                    <div className="bg-black/70 backdrop-blur-xl rounded-2xl border border-white/15 p-4 w-56 shadow-2xl">
                        <div className="flex items-center justify-between mb-3">
                            <span className="text-[11px] font-bold text-white/80 tracking-wide">立绘调整</span>
                            <button onClick={(e) => { e.stopPropagation(); handleSaveSpriteConfig(); }} className="relative before:absolute before:-inset-x-3 before:-inset-y-2.5 before:content-[''] text-xs text-pink-400 font-bold">完成</button>
                        </div>
                        <div className="space-y-3">
                            <div>
                                <div className="flex justify-between mb-1">
                                    <span className="text-[10px] text-white/50">大小</span>
                                    <span className="text-[10px] text-white/50 font-mono">{localSpriteScale.toFixed(1)}x</span>
                                </div>
                                <input type="range" min="0.3" max="3" step="0.1" value={localSpriteScale} onChange={(e) => setLocalSpriteScale(parseFloat(e.target.value))} className="w-full h-1 bg-white/20 rounded-full appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-pink-400" />
                            </div>
                            <div>
                                <div className="flex justify-between mb-1">
                                    <span className="text-[10px] text-white/50">水平位置</span>
                                    <span className="text-[10px] text-white/50 font-mono">{localSpriteX}%</span>
                                </div>
                                <input type="range" min="-50" max="50" step="1" value={localSpriteX} onChange={(e) => setLocalSpriteX(parseInt(e.target.value))} className="w-full h-1 bg-white/20 rounded-full appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-pink-400" />
                            </div>
                            <div>
                                <div className="flex justify-between mb-1">
                                    <span className="text-[10px] text-white/50">垂直位置</span>
                                    <span className="text-[10px] text-white/50 font-mono">{localSpriteY}%</span>
                                </div>
                                <input type="range" min="-50" max="50" step="1" value={localSpriteY} onChange={(e) => setLocalSpriteY(parseInt(e.target.value))} className="w-full h-1 bg-white/20 rounded-full appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-pink-400" />
                            </div>
                            <button onClick={(e) => { e.stopPropagation(); setLocalSpriteScale(1); setLocalSpriteX(0); setLocalSpriteY(0); }} className="w-full text-xs text-white/60 hover:text-white/60 py-1.5 transition-colors">
                                重置默认
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* 立绘区域 - 高度填满设备，等比缩放，多余宽度裁掉 */}
            <div className="absolute inset-0 overflow-hidden flex items-end justify-center z-10 pointer-events-none">
                {spriteInfo.type === 'image' ? (
                    <TokenImg
                        value={spriteInfo.value}
                        hideOnError
                        className="h-full w-auto max-w-none drop-shadow-[0_10px_30px_rgba(236,72,153,0.3)] transition-all duration-500"
                        style={{
                            transform: `scale(${localSpriteScale}) translate(${localSpriteX}%, ${localSpriteY}%)`,
                            objectFit: 'cover',
                        }}
                        alt=""
                    />
                ) : (
                    <div
                        className="text-[120px] drop-shadow-2xl transition-all duration-500 animate-pulse"
                        style={{ transform: `scale(${localSpriteScale}) translate(${localSpriteX}%, ${localSpriteY}%)` }}
                    >
                        {spriteInfo.value}
                    </div>
                )}
            </div>

            {/* 对话框。iOS 全屏时外壳比屏幕多画一段底部安全区（--standalone-safe-area-bottom），这里要连同安全区一起让开 */}
            <div className="absolute inset-x-0 z-30 flex justify-center pointer-events-none"
                style={{ bottom: 'max(2rem, calc(var(--safe-bottom) + var(--standalone-safe-area-bottom, 0px) + 0.75rem))' }}>
                <div className="w-[90%] max-w-lg pointer-events-auto">
                    {/* 主对话框 */}
                    <div className="bg-black/60 backdrop-blur-xl rounded-2xl border border-pink-500/20 p-6 min-h-[140px] shadow-[0_0_40px_rgba(236,72,153,0.1)] relative">
                        {/* 角色名标签 */}
                        <div className="absolute -top-3 left-6">
                            <div className="bg-gradient-to-r from-pink-500 to-rose-400 text-white px-4 py-1 rounded-sm text-xs font-bold tracking-widest uppercase shadow-lg transform -skew-x-12">
                                {char?.name}
                            </div>
                        </div>

                        {/* 对话文字 */}
                        <p className="text-white/90 text-[16px] leading-relaxed font-light tracking-wide drop-shadow-md mt-2 min-h-[60px]">
                            {displayedText}
                            {isAnimating && <span className="inline-block w-2 h-4 bg-pink-400/70 ml-1 animate-pulse align-middle" />}
                        </p>

                        {/* 继续提示 / 进度 */}
                        {!isAnimating && !isLastLine && (
                            <div className="absolute bottom-3 right-4 animate-bounce opacity-70">
                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5 text-pink-300">
                                    <path fillRule="evenodd" d="M12.53 16.28a.75.75 0 0 1-1.06 0l-7.5-7.5a.75.75 0 0 1 1.06-1.06L12 14.69l6.97-6.97a.75.75 0 1 1 1.06 1.06l-7.5 7.5Z" clipRule="evenodd" />
                                </svg>
                            </div>
                        )}

                        {/* 进度条 */}
                        <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-white/5 rounded-b-2xl overflow-hidden">
                            <div
                                className="h-full bg-gradient-to-r from-pink-500 to-rose-400 transition-all duration-500"
                                style={{ width: `${((currentLineIndex + 1) / dialogueLines.length) * 100}%` }}
                            />
                        </div>
                    </div>

                    {/* 结束后的操作按钮 */}
                    {isFinished && (
                        <div className="mt-4 flex gap-3 animate-fade-in control-zone">
                            <button
                                onClick={(e) => { e.stopPropagation(); setShowRecord(true); }}
                                className="flex-1 py-3 bg-white/10 backdrop-blur-md text-white/80 font-bold rounded-2xl border border-white/10 active:scale-95 transition-transform text-sm flex items-center justify-center gap-1.5"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z" /></svg>
                                查看记录
                            </button>
                            <button
                                onClick={(e) => { e.stopPropagation(); onClose(); }}
                                className="flex-1 py-3 bg-gradient-to-r from-pink-500 to-rose-500 text-white font-bold rounded-2xl shadow-lg shadow-pink-500/20 active:scale-95 transition-transform text-sm"
                            >
                                谢谢你
                            </button>
                        </div>
                    )}
                </div>
            </div>

            {/* 书信风格记录查看 */}
            {showRecord && (
                <div className="absolute inset-0 z-[60] flex flex-col bg-black/90 backdrop-blur-sm animate-fade-in" onClick={(e) => e.stopPropagation()}>
                    {/* 顶部工具栏 */}
                    <div className="shrink-0 flex items-center justify-between px-4 pt-12 pb-3">
                        <button onClick={() => setShowRecord(false)} className="relative before:absolute before:-inset-0.5 before:content-[''] p-2 rounded-full bg-white/10 active:scale-90 transition-transform">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5 text-white/80"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
                        </button>
                        <div className="flex items-center gap-2">
                            <button
                                onClick={() => void handleRegenerate()}
                                className="px-3 py-1.5 rounded-full bg-white/10 text-white/60 text-xs font-bold active:scale-95 transition-transform"
                            >
                                重新生成
                            </button>
                            <button
                                onClick={handleExportImage}
                                disabled={isExporting}
                                className="px-3 py-1.5 rounded-full bg-pink-500/80 text-white text-xs font-bold active:scale-95 transition-transform flex items-center gap-1 disabled:opacity-50"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-3.5 h-3.5"><path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" /></svg>
                                {isExporting ? '导出中...' : '导出长图'}
                            </button>
                        </div>
                    </div>

                    {/* 书信内容 - 可滚动 */}
                    <div className="flex-1 overflow-y-auto no-scrollbar px-4 pb-8">
                        <div ref={recordRef} className="max-w-md mx-auto rounded-xl overflow-hidden shadow-2xl">
                            {/* 信纸 */}
                            <div className="px-8 py-10 relative" style={{ backgroundColor: '#faf6f1' }}>
                                {/* 装饰性边框线 */}
                                <div className="absolute top-4 left-4 right-4 bottom-4 border border-rose-200/30 rounded-lg pointer-events-none" />
                                {/* 四角装饰 */}
                                <div className="absolute top-5 left-5 w-3 h-3 border-t border-l border-rose-300/40 rounded-tl-sm" />
                                <div className="absolute top-5 right-5 w-3 h-3 border-t border-r border-rose-300/40 rounded-tr-sm" />
                                <div className="absolute bottom-5 left-5 w-3 h-3 border-b border-l border-rose-300/40 rounded-bl-sm" />
                                <div className="absolute bottom-5 right-5 w-3 h-3 border-b border-r border-rose-300/40 rounded-br-sm" />

                                {/* 信头 */}
                                <div className="text-center mb-8 relative">
                                    <div className="text-3xl mb-3 opacity-80">&#x1F48C;</div>
                                    <h2 className="text-lg font-bold tracking-widest" style={{ color: '#8b5e6b', fontFamily: 'Georgia, serif' }}>Valentine's Day</h2>
                                    <p className="text-[11px] mt-1 tracking-[0.4em]" style={{ color: '#c4879a' }}>2026.2.14</p>
                                    <div className="flex justify-center gap-6 mt-4 text-[11px]" style={{ color: '#b8899a' }}>
                                        <span>To: <span className="font-medium" style={{ color: '#8b5e6b' }}>{userProfile.name}</span></span>
                                        <span>From: <span className="font-medium" style={{ color: '#8b5e6b' }}>{char?.name}</span></span>
                                    </div>
                                    <div className="w-20 h-px mx-auto mt-5" style={{ backgroundColor: '#d4a0b0', opacity: 0.4 }} />
                                </div>

                                {/* 信件正文 */}
                                <div className="space-y-3 mb-8 px-2">
                                    {dialogueLines.map((line, i) => {
                                        const text = line.text;
                                        const isQuoted = text.startsWith('"') || text.startsWith('\u201c') || text.startsWith('\u300c');
                                        return (
                                            <p key={i} className={isQuoted
                                                ? "text-[15px] leading-[2] tracking-wide"
                                                : "text-[13px] italic leading-[1.9] tracking-wide pl-3 border-l-2"
                                            } style={isQuoted
                                                ? { color: '#5c3a42' }
                                                : { color: '#b8899a', borderColor: 'rgba(200,150,170,0.3)' }
                                            }>
                                                {text}
                                            </p>
                                        );
                                    })}
                                </div>

                                {/* 信尾 */}
                                <div className="text-center mt-10">
                                    <div className="w-20 h-px mx-auto mb-5" style={{ backgroundColor: '#d4a0b0', opacity: 0.4 }} />
                                    <p className="italic text-[11px] tracking-wider" style={{ color: '#c4879a', fontFamily: 'Georgia, serif' }}>with love</p>
                                    <p className="font-medium text-sm mt-2 tracking-widest" style={{ color: '#8b5e6b' }}>{char?.name}</p>
                                    <p className="text-[10px] mt-3 tracking-[0.3em]" style={{ color: '#d4b0be' }}>VALENTINE'S DAY 2026</p>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            {confirmDialog}
        </div>
    );
};

// ============================================================
// 情人节主控制器 - 管理弹窗 → API设置 → 会话 的流转
// ============================================================
interface ValentineControllerProps {
    onClose: () => void;
}

export const ValentineController: React.FC<ValentineControllerProps> = ({ onClose }) => {
    const { characters } = useOS();
    const [stage, setStage] = useState<'popup' | 'api' | 'session'>('popup');

    // 找到 Sully 角色ID（弹窗直接进Sully）
    const sullyChar = characters.find(c => isSullyChar(c));
    const sullyId = sullyChar?.id || characters[0]?.id || '';

    const handleDismiss = () => {
        try { localStorage.setItem(VALENTINE_DISMISSED_KEY, Date.now().toString()); } catch { /* */ }
        onClose();
    };

    if (stage === 'popup') {
        return (
            <ValentinePopup
                onView={() => setStage('session')}
                onDismiss={handleDismiss}
                onCheckApi={() => setStage('api')}
            />
        );
    }

    if (stage === 'api') {
        return (
            <InlineApiSetup
                onDone={() => setStage('session')}
                onBack={() => setStage('popup')}
            />
        );
    }

    // 从弹窗进入时，直接给 Sully 的 charId，跳过角色选择
    return <ValentineSession charId={sullyId} onClose={onClose} />;
};

// ============================================================
// 特别时光 App（桌面第三页降级入口）
// ============================================================
export const SpecialMomentsApp: React.FC = () => {
    const presence = React.useContext(FifthPresence);
    const { foreground } = presence;
    const { closeApp, openApp, characters, characterGroups, activeCharacterId, setActiveCharacterId, addToast, updateCharacter, apiConfig, userProfile, groups, realtimeConfig } = useOS();
    const momentView=useRef<MomentView>({});
    const [lobbyKey, setLobbyKey] = useState(0);
    const [showSession, setShowSession] = useState(false);
    const [selectedCharId, setSelectedCharId] = useState<string>('');
    const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

    // White Day
    const [showWhiteDaySession, setShowWhiteDaySession] = useState(false);
    const [whiteDayCharId, setWhiteDayCharId] = useState<string>('');
    const [wdDeleteTargetId, setWdDeleteTargetId] = useState<string | null>(null);

    // 520
    const [show520Session, setShow520Session] = useState(false);
    const [like520CharId, setLike520CharId] = useState<string>('');
    const [l520DeleteTargetId, setL520DeleteTargetId] = useState<string | null>(null);

    // Qixi
    const [showQixiSession, setShowQixiSession] = useState(false);
    const [qixiCharId, setQixiCharId] = useState<string>('');
    const [qixiChoiceCharId, setQixiChoiceCharId] = useState<string>('');
    const [qixiSessionMode, setQixiSessionMode] = useState<QixiSessionMode>('fresh');
    const [qixiReplaySnapshot, setQixiReplaySnapshot] = useState<QixiReplaySnapshot | null>(null);

    // 《第五分钟》是默认入口。旧版约会与守夜只从已有记录进入。
    const [prior, setPrior] = useState<'window' | 'film'>();
    const [showChristmasSession, setShowChristmasSession] = useState(false);
    const [christmasCharId, setChristmasCharId] = useState<string>('');
    const [christmasChoiceCharId, setChristmasChoiceCharId] = useState<string>('');
    const [christmasReplaySnapshot, setChristmasReplaySnapshot] = useState<ChristmasReplaySnapshot | null>(null);
    const [xmasDeleteTargetId, setXmasDeleteTargetId] = useState<string | null>(null);

    // 年度报告：卡片点开，或者开场页「去看看」带着 entryId 'yearReview' 直接进（见下面的 useAppShortcut）
    const [showYearReview, setShowYearReview] = useState(false);
    const yearReview = showYearReview && (
        <React.Suspense fallback={<div className="h-full w-full bg-[#f5f6f4]" />}>
            <YearReviewSession onClose={() => setShowYearReview(false)} />
        </React.Suspense>
    );

    const { requestConfirm, confirmDialog } = useConfirmDialog();
    // 长按后先高亮被选中的角色，再弹统一确认框；取消时撤掉高亮。
    // 安卓长按会同时触发计时器和 contextmenu，连弹两次时前一次会被当成取消，
    // 只有最新一次才能撤高亮，否则高亮没了、松手的 click 会直接进活动
    const deleteAskSeq = useRef(0);
    const askDeleteRecord = async (cId: string, setTarget: (id: string | null) => void, title: string, what: string, onDelete: (id: string) => Promise<void>) => {
        const seq = ++deleteAskSeq.current;
        setTarget(cId);
        const name = characters.find(c => c.id === cId)?.name || '';
        const ok = await requestConfirm({ title, message: `将删除「${name}」的${what}此操作不可撤销。`, confirmText: '删除', variant: 'danger' });
        if (ok) await onDelete(cId);
        else if (seq === deleteAskSeq.current) setTarget(null);
    };

    // 入口沿用原来的开放范围。卡片标记按各活动日历单独计算。
    const visibility = useMemo(() => {
        const n = new Date();
        const later = n.getFullYear()>2026;
        return {
            christmas: { show: later || (n.getFullYear()===2026 && n.getMonth()===11) },
            like520: { show: isLike520EventAvailable() || isLike520Past() },
            whiteday: { show: isWhiteDayEventAvailable() || later || (n.getFullYear()===2026 && n.getMonth()>2) },
            valentine: { show: isValentineEventAvailable() || isValentinePast() },
            // 开放后一直留着，过了开场期也能回看和继续生成
            yearReview: isYearReviewOpen(),
        };
    }, []);

    useAppShortcut(AppID.SpecialMoments, (intent) => {
        if (intent.entryId === 'christmas' && visibility.christmas.show && !showChristmasSession) {
            momentView.current = { kind: 'christmas' };
            setLobbyKey(k => k + 1);
        }
        if (intent.entryId === 'yearReview') setShowYearReview(true);
    });

    const handleL520DeleteRecord = async (cId: string) => {
        try {
            const targetChar = characters.find(c => c.id === cId);
            if (targetChar) {
                const updated = { ...(targetChar.specialMomentRecords || {}) };
                delete updated[LIKE520_RECORD_KEY];
                updateCharacter(cId, { specialMomentRecords: updated });
            }
            const msgs = await DB.getMessagesByCharId(cId);
            const l520Ids = msgs
                .filter(m => m.metadata?.like520Event)
                .map(m => m.id)
                .filter((id): id is number => id !== undefined);
            if (l520Ids.length > 0) await DB.deleteMessages(l520Ids);
            addToast(`已删除 ${targetChar?.name || ''} 的 520 记录`, 'success');
        } catch {
            addToast('删除失败', 'error');
        } finally {
            setL520DeleteTargetId(null);
        }
    };

    const handleWdDeleteRecord = async (cId: string) => {
        try {
            const targetChar = characters.find(c => c.id === cId);
            if (targetChar) {
                const updated = { ...(targetChar.specialMomentRecords || {}) };
                delete updated[WHITEDAY_RECORD_KEY];
                updateCharacter(cId, { specialMomentRecords: updated });
            }
            addToast(`已删除 ${targetChar?.name || ''} 的白色情人节记录`, 'success');
        } catch {
            addToast('删除失败', 'error');
        } finally {
            setWdDeleteTargetId(null);
        }
    };

    const handleDeleteRecord = async (cId: string) => {
        try {
            const targetChar = characters.find(c => c.id === cId);
            if (targetChar) {
                const updatedRecords = { ...(targetChar.specialMomentRecords || {}) };
                delete updatedRecords[VALENTINE_RECORD_KEY];
                updateCharacter(cId, { specialMomentRecords: updatedRecords });
            }
            const msgs = await DB.getMessagesByCharId(cId);
            const valentineIds = msgs
                .filter(m => m.metadata?.valentineEvent)
                .map(m => m.id)
                .filter((id): id is number => id !== undefined);
            if (valentineIds.length > 0) {
                await DB.deleteMessages(valentineIds);
            }
            addToast(`已删除 ${targetChar?.name || ''} 的情人节记录`, 'success');
        } catch (e) {
            console.error('Delete valentine record failed:', e);
            addToast('删除失败', 'error');
        } finally {
            setDeleteTargetId(null);
        }
    };

    const closeChristmas = () => {
        setShowChristmasSession(false);
        setChristmasChoiceCharId('');
        setChristmasCharId('');
        setChristmasReplaySnapshot(null);
        setPrior(undefined);
    };
    useLocalBackHandler(() => {
        closeChristmas();
        return true;
    }, 20, foreground && (showChristmasSession || !!christmasChoiceCharId));

    const handleChristmasDeleteRecord = async (cId: string) => {
        try {
            const targetChar = characters.find(c => c.id === cId);
            const msgs = await DB.getMessagesByCharId(cId, true);
            const xmasIds = msgs
                .filter(m => m.metadata?.christmasEvent)
                .map(m => m.id)
                .filter((id): id is number => id !== undefined);
            if (xmasIds.length > 0) await DB.deleteMessages(xmasIds);
            await updateCharacter(cId, prev => {
                const records = { ...prev.specialMomentRecords };
                delete records[CHRISTMAS_RECORD_KEY];
                return { specialMomentRecords: records };
            });
            try {
                localStorage.removeItem(`${CHRISTMAS_BUNDLE_STORAGE_PREFIX}${cId}`);
            } catch { /* ignore */ }
            addToast(`已删除 ${targetChar?.name || ''} 的圣诞活动记录`, 'success');
        } catch {
            addToast('删除失败', 'error');
        } finally {
            setXmasDeleteTargetId(null);
        }
    };

    const handleChristmasCollectJourney = (journey: ChristmasJourney) => {
        if (!christmasCharId || christmasReplaySnapshot) return;
        updateCharacter(christmasCharId, prev => ({
            specialMomentRecords: {
                ...prev.specialMomentRecords,
                [CHRISTMAS_RECORD_KEY]: collectChristmasJourney(prev.specialMomentRecords?.[CHRISTMAS_RECORD_KEY], journey),
            },
        }));
    };

    const handleChristmasPersistRecord = (payload: ChristmasReturnPayload) => {
        if (christmasReplaySnapshot) return;
        if (!christmasCharId || !characters.some(c => c.id === christmasCharId)) throw new Error('守夜角色已不存在');
        return updateCharacter(christmasCharId, prev => ({
            specialMomentRecords: {
                ...prev.specialMomentRecords,
                [CHRISTMAS_RECORD_KEY]: completedChristmasRecord(prev.specialMomentRecords?.[CHRISTMAS_RECORD_KEY], payload),
            },
        }));
    };

    const handleChristmasReturnToChat = async (payload: Pick<ChristmasReturnPayload, 'card' | 'message'>) => {
        const targetChar = characters.find(c => c.id === christmasCharId);
        try {
            if (!targetChar) throw new Error('圣诞活动角色已不存在');
            await saveChristmasChatPair(christmasCharId, payload);
            markAmsgStateDirty({ char: targetChar, userProfile, groups, realtimeConfig });
            setActiveCharacterId(christmasCharId);
            closeChristmas();
            openApp(AppID.Chat);
        } catch (error) {
            console.error('[Christmas2026] return to chat failed:', error);
            addToast('圣诞活动消息保存失败，请再试一次', 'error');
            throw error;
        }
    };

    const openChristmasSession = (charId: string, snapshot: ChristmasReplaySnapshot | null = null) => {
        setPrior(undefined);
        setChristmasReplaySnapshot(snapshot);
        setChristmasChoiceCharId('');
        setChristmasCharId(charId);
        setShowChristmasSession(true);
    };

    const pickChristmasCharacter = (charId: string) => {
        const target = characters.find(c => c.id === charId);
        if (hasChristmasReplayRecord(target?.specialMomentRecords?.[CHRISTMAS_RECORD_KEY])) {
            setChristmasChoiceCharId(charId);
            return;
        }
        openChristmasSession(charId);
    };

    const handleQixiReturnToChat = async ({ message, card, replaySnapshot }: QixiReturnPayload) => {
        if (!qixiCharId) return;
        const targetChar = characters.find(c => c.id === qixiCharId);
        try {
            const existing = await DB.getMessagesByCharId(qixiCharId);
            const recent = existing.slice(-30);
            const cardAlreadySaved = recent.some(item => item.metadata?.qixiRunId === card.runId && item.metadata?.qixiEventCard === true);
            const messageAlreadySaved = recent.some(item => item.metadata?.qixiRunId === card.runId && item.metadata?.isReturnMessage === true);
            const timestamp = Date.now();
            const [cardMessage, privateMessage] = createQixiChatMessagePair(qixiCharId, card, message, timestamp);
            if (!cardAlreadySaved) {
                await DB.saveMessage(cardMessage);
            }
            if (!messageAlreadySaved) {
                await DB.saveMessage(privateMessage);
            }
            if (targetChar) {
                updateCharacter(qixiCharId, {
                    specialMomentRecords: {
                        ...(targetChar.specialMomentRecords || {}),
                        [QIXI_DEMO_RECORD_KEY]: {
                            content: message,
                            timestamp: Date.now(),
                            source: 'generated',
                            customData: { version: 8, completed: true, replaySnapshot, chatCard: card },
                        },
                    },
                });
            }
            setActiveCharacterId(qixiCharId);
            setShowQixiSession(false);
            setQixiCharId('');
            setQixiReplaySnapshot(null);
            openApp(AppID.Chat);
        } catch (error) {
            console.error('[Qixi] return to chat failed:', error);
            addToast('七夕消息保存失败，请重试', 'error');
            throw error;
        }
    };

    const openQixiSession = (charId: string, mode: QixiSessionMode) => {
        const target = characters.find(c => c.id === charId);
        const snapshot = target?.specialMomentRecords?.[QIXI_DEMO_RECORD_KEY]?.customData?.replaySnapshot as QixiReplaySnapshot | undefined;
        setQixiSessionMode(mode);
        setQixiReplaySnapshot(mode === 'replay' && snapshot?.version === 8 ? snapshot : null);
        setQixiChoiceCharId('');
        setQixiCharId(charId);
        setShowQixiSession(true);
    };

    const pickQixiCharacter = (charId: string) => {
        const target = characters.find(c => c.id === charId);
        if (target?.specialMomentRecords?.[QIXI_DEMO_RECORD_KEY]) {
            setQixiChoiceCharId(charId);
            return;
        }
        openQixiSession(charId, 'fresh');
    };

    const christmasChoice = christmasChoiceCharId ? characters.find(c => c.id === christmasChoiceCharId) : null;
    const availableReplay = readChristmasReplay(christmasChoice?.specialMomentRecords?.[CHRISTMAS_RECORD_KEY]?.customData?.replaySnapshot);
    const christmasChar = characters.find(c => c.id === christmasCharId);
    if (showChristmasSession && christmasChar && !christmasReplaySnapshot) {
        if (!prior) {
            const user = resolveCharacterUser(userProfile, christmasChar);
            const lane = fifthLaneOf(christmasChar, user);
            const record = christmasChar.specialMomentRecords?.[CHRISTMAS_RECORD_KEY];
            const old = record?.customData;
            const earlier = old?.windowV1?.[laneOf(christmasChar,user)] ? 'window' :
                old?.snowFilm || old?.dateBook ? 'film' : undefined;
            // 暂离后内容还在后台生成，这时打开年度报告只能盖在上面：卸掉它会中断已经计费的生成
            return <>
                <FifthPresence.Provider value={yearReview ? { ...presence, foreground: false } : presence}>
                    <div className="h-full w-full" style={yearReview ? { display: 'none' } : undefined}>
                        <FifthSession key={SESSION_SPACE_ID+christmasCharId+lane}
                            lane={lane} record={record} char={christmasChar} user={user} globalApi={apiConfig}
                            onSave={book=>updateCharacter(christmasCharId,prev=>({
                                specialMomentRecords:{...prev.specialMomentRecords,
                                    [CHRISTMAS_RECORD_KEY]:saveAlbum(prev.specialMomentRecords?.[CHRISTMAS_RECORD_KEY],lane,book)},
                            }))}
                            confirm={async(id,slot,retryCount)=>{
                                for (const delay of [40,140,400,1200]){
                                    await new Promise<void>(resolve=>window.setTimeout(resolve,delay));
                                    const stored=await DB.getCharacter(christmasCharId);
                                    const game=stored?.specialMomentRecords?.[CHRISTMAS_RECORD_KEY]?.customData?.fifth?.[lane]?.active;
                                    if(game?.id===id && game.online && !game.stopped && game.attempted?.includes(slot) && (game.retryCount||0)>=retryCount)return true;
                                }
                                return false;
                            }}
                            onReturn={handleChristmasReturnToChat}
                            onPrior={earlier?()=>setPrior(earlier):undefined}
                            onClose={closeChristmas}
                        />
                    </div>
                </FifthPresence.Provider>
                {yearReview}
            </>;
        }
        if(prior==='window'){
            const user = resolveCharacterUser(userProfile, christmasChar);
            const lane = laneOf(christmasChar, user);
            const old = christmasChar.specialMomentRecords?.[CHRISTMAS_RECORD_KEY]?.customData;
            return <WindowSession
                key={SESSION_SPACE_ID + lane}
                account={SESSION_SPACE_ID}
                char={christmasChar}
                user={user}
                globalApi={apiConfig}
                onSave={book => updateCharacter(christmasCharId, prev => ({
                    specialMomentRecords: {
                        ...prev.specialMomentRecords,
                        [CHRISTMAS_RECORD_KEY]: saveBook(prev.specialMomentRecords?.[CHRISTMAS_RECORD_KEY], lane, book),
                    },
                }))}
                confirm={async (id, slot) => {
                    try {
                        for (const delay of [40, 140, 400, 1200]) {
                            await new Promise<void>(resolve => window.setTimeout(resolve, delay));
                            const stored = await DB.getCharacter(christmasCharId);
                            const game = stored?.specialMomentRecords?.[CHRISTMAS_RECORD_KEY]?.customData?.windowV1?.[lane]?.active;
                            if (game?.id === id && game.online && !game.stopped && game.attempted?.includes(slot)) return true;
                        }
                    } catch { return false; }
                    return false;
                }}
                onPrior={old?.snowFilm || old?.dateBook ? () => setPrior('film') : undefined}
                onReturn={handleChristmasReturnToChat}
                onClose={closeChristmas}
            />;
        }
        return (
            <ChristmasDateSession
                confirmAttempt={async (runId,slot) => {
                    // 角色保存由父级在后台提交。确认这次调用已落盘，才允许向模型发送。
                    try {
                        for(const delay of [40,140,400,1200]){
                            await new Promise<void>(resolve=>window.setTimeout(resolve, delay));
                            const stored=await DB.getCharacter(christmasCharId);
                            const draft=stored?.specialMomentRecords?.[CHRISTMAS_RECORD_KEY]?.customData?.snowFilm?.draft;
                            if(draft?.id===runId && draft.attempted?.includes(slot))return true;
                        }
                    } catch { /* The local scenes are still playable. */ }
                    addToast('未能确认存档，已停止模型调用，接下来使用本地剧情。','error');
                    return false;
                }}
                key={christmasCharId}
                char={christmasChar}
                user={resolveCharacterUser(userProfile, christmasChar)}
                apiConfig={apiConfig}
                onSave={book => updateCharacter(christmasCharId, prev => ({
                    specialMomentRecords: {
                        ...prev.specialMomentRecords,
                        [CHRISTMAS_RECORD_KEY]: saveDateBook(prev.specialMomentRecords?.[CHRISTMAS_RECORD_KEY], book),
                    },
                }))}
                onReturn={handleChristmasReturnToChat}
                onClose={closeChristmas}
                onToast={addToast}
            />
        );
    }
    if (showChristmasSession && christmasChar) {
        return (
            <ChristmasVigilSession
                char={christmasChar}
                user={resolveCharacterUser(userProfile, christmasChar)}
                apiConfig={apiConfig}
                sessionMode={christmasReplaySnapshot ? 'replay' : 'fresh'}
                replaySnapshot={christmasReplaySnapshot}
                onClose={closeChristmas}
                onCollectJourney={handleChristmasCollectJourney}
                onPersistRecord={handleChristmasPersistRecord}
                onReturnToChat={handleChristmasReturnToChat}
                onToast={addToast}
            />
        );
    }

    const qixiChar = characters.find(c => c.id === qixiCharId);
    if (showQixiSession && qixiChar) {
        return (
            <QixiDemoSession
                char={qixiChar}
                user={userProfile}
                apiConfig={apiConfig}
                sessionMode={qixiSessionMode}
                replaySnapshot={qixiReplaySnapshot}
                onPortraitConfigSave={(spriteConfig) => {
                    updateCharacter(qixiChar.id, { spriteConfig });
                    addToast('七夕立绘位置已保存，并同步到见面模式', 'success');
                }}
                onClose={() => { setShowQixiSession(false); setQixiCharId(''); setQixiReplaySnapshot(null); }}
                onReturnToChat={handleQixiReturnToChat}
            />
        );
    }

    if (yearReview) return yearReview;

    if (showSession && selectedCharId) {
        return (
            <ValentineSession
                charId={selectedCharId}
                onClose={() => { setShowSession(false); setSelectedCharId(''); }}
            />
        );
    }

    if (showWhiteDaySession && whiteDayCharId) {
        return (
            <WhiteDaySession
                charId={whiteDayCharId}
                onClose={() => { setShowWhiteDaySession(false); setWhiteDayCharId(''); }}
            />
        );
    }

    if (show520Session && like520CharId) {
        return (
            <Like520Session
                charId={like520CharId}
                onClose={() => { setShow520Session(false); setLike520CharId(''); }}
            />
        );
    }

    return (
        <div className="h-full w-full">
            <MomentLobby key={lobbyKey} memory={momentView} characters={characters} groups={characterGroups} current={activeCharacterId}
                close={closeApp} onHold={swallowLiftClick} blocked={!!(christmasChoiceCharId||qixiChoiceCharId||xmasDeleteTargetId||wdDeleteTargetId||l520DeleteTargetId||deleteTargetId)}
                lead={visibility.yearReview && (
                    <button
                        type="button"
                        onClick={() => { trackEvent('打开年度报告', { 入口: '特别时光' }); setShowYearReview(true); }}
                        className="sm-annual"
                    >
                        <span>{YEAR_REVIEW_YEAR}</span>
                        <strong>年度报告</strong>
                        <span>你和糯米机的这一年</span>
                    </button>
                )}
                events={[
                    ...(visibility.christmas.show?[{
                        kind:'christmas' as const,
                        pastCaption:'重读一封信，或再去逛逛怪奇圣诞夜市。', caption:'今晚逛怪奇圣诞夜市。听说百货店把你俩一起上架了。',
                        recordKey:CHRISTMAS_RECORD_KEY, pick:pickChristmasCharacter,
                        remove:(id:string) => void askDeleteRecord(id, setXmasDeleteTargetId, '删除圣诞记录', '全部圣诞活动记录，包括不同身份的约会、信件、画作、旧版收藏和带回私聊的相关消息。', handleChristmasDeleteRecord),
                    }]:[]),
                    {kind:'qixi',
                        caption:'在星月之间，寻找也在找你的 TA。', recordKey:QIXI_DEMO_RECORD_KEY, pick:pickQixiCharacter},
                    ...(visibility.like520.show?[{
                        kind:'tiny' as const,
                        caption:'和小小的 TA 一起度过一个下午。', recordKey:LIKE520_RECORD_KEY,
                        pick:(id:string)=>{setLike520CharId(id);setShow520Session(true);},
                        remove:(id:string) => void askDeleteRecord(id, setL520DeleteTargetId, '删除 520 记录', '520 记录，包括所有相关的聊天消息。', handleL520DeleteRecord),
                    }]:[]),
                    ...(visibility.whiteday.show?[{
                        kind:'white' as const,
                        caption:'和 TA 一起做一块专属巧克力。', recordKey:WHITEDAY_RECORD_KEY,
                        pick:(id:string)=>{setWhiteDayCharId(id);setShowWhiteDaySession(true);},
                        remove:(id:string) => void askDeleteRecord(id, setWdDeleteTargetId, '删除白色情人节记录', '白色情人节记录。', handleWdDeleteRecord),
                    }]:[]),
                    ...(visibility.valentine.show?[{
                        kind:'valentine' as const,
                        caption:'听听那一天，TA 想对你说什么。', recordKey:VALENTINE_RECORD_KEY,
                        pick:(id:string)=>{setSelectedCharId(id);setShowSession(true);},
                        remove:(id:string) => void askDeleteRecord(id, setDeleteTargetId, '删除情人节记录', '情人节记录，包括存储的回忆和对应的聊天消息。', handleDeleteRecord),
                    }]:[]),
                ]}/>

            {christmasChoice && (
                <ChristmasReplayChoiceModal
                    charName={christmasChoice.name}
                    onReplay={availableReplay ? () => openChristmasSession(christmasChoiceCharId, availableReplay) : undefined}
                    onFresh={() => openChristmasSession(christmasChoiceCharId)}
                    onCancel={() => setChristmasChoiceCharId('')}
                />
            )}

            {qixiChoiceCharId && (
                <QixiReplayChoiceModal
                    charName={characters.find(c => c.id === qixiChoiceCharId)?.name || ''}
                    onReplay={() => openQixiSession(qixiChoiceCharId, 'replay')}
                    onFresh={() => openQixiSession(qixiChoiceCharId, 'fresh')}
                    onCancel={() => setQixiChoiceCharId('')}
                />
            )}

            {confirmDialog}
        </div>
    );
};

export const ChristmasReplayChoiceModal: React.FC<{
    charName: string;
    onReplay?: () => void;
    onFresh: () => void;
    onCancel: () => void;
}> = ({ charName, onReplay, onFresh, onCancel }) => (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-5 animate-fade-in">
        <button type="button" aria-label="关闭" className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={onCancel} />
        <div className="relative w-full max-w-xs rounded-2xl p-6 shadow-2xl border border-slate-700/80 text-left short:max-h-full short:overflow-y-auto" style={{ background: 'linear-gradient(175deg, #0d1525 0%, #152136 100%)', color: '#f3ece0' }}>
            <h3 className="text-lg font-semibold leading-snug" style={{ fontFamily: '"Noto Serif SC", "Songti SC", serif' }}>
                今晚想去哪里？
            </h3>
            <p className="text-xs mt-2 leading-relaxed" style={{ color: '#c3d0e4' }}>
                {onReplay ? `可以和 ${charName} 去约会，也可以重温《雪夜有回音》。旧守夜记录会保留。` : `${charName} 的旧守夜记录不完整，暂时无法回放。去约会也会保留原记录。`}
            </p>
            <div className="mt-5 space-y-2.5">
                <button
                    type="button"
                    data-christmas-entry-choice="fresh"
                    onClick={onFresh}
                    className="w-full py-3 px-4 rounded-xl text-left flex items-center justify-between transition-transform active:scale-98"
                    style={{ background: '#e9c27d', color: '#17130d' }}
                >
                    <span>
                        <b className="block text-sm font-semibold">去圣诞约会 · 第五分钟</b>
                        <small className="block text-xs opacity-80">开始或继续约会，保留旧守夜和邮戳</small>
                    </span>
                    <span aria-hidden="true">↗</span>
                </button>
                <button
                    type="button"
                    data-christmas-entry-choice="replay"
                    disabled={!onReplay}
                    onClick={onReplay}
                    className="w-full py-3 px-4 rounded-xl text-left flex items-center justify-between border border-slate-600/70 transition-transform active:scale-98 disabled:opacity-50"
                    style={{ background: 'rgba(216, 228, 245, 0.07)', color: '#dce6f4' }}
                >
                    <span>
                        <b className="block text-sm font-semibold">重温旧版守夜</b>
                        <small className="block text-xs opacity-80">{onReplay ? '不调用模型，可直达守夜窗或从头重看' : '旧记录不完整，无法重看'}</small>
                    </span>
                    <span aria-hidden="true">→</span>
                </button>
            </div>
            <button
                type="button"
                onClick={onCancel}
                className="relative before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] w-full mt-3 py-2 text-xs text-center"
                style={{ color: '#92a5bf' }}
            >
                先不推门
            </button>
        </div>
    </div>
);

export const QixiReplayChoiceModal: React.FC<{
    charName: string;
    onReplay: () => void;
    onFresh: () => void;
    onCancel: () => void;
}> = ({ charName, onReplay, onFresh, onCancel }) => (
    <div className="qixi-replay-modal" data-statusbar-tone="light">
        <button type="button" aria-label="关闭" className="qixi-replay-modal__scrim" onClick={onCancel} />
        <div className="qixi-replay-modal__panel">
            <div className="qixi-replay-modal__orbit" /><div className="qixi-replay-modal__glow" />
            <div className="qixi-replay-modal__content">
                <div className="qixi-replay-modal__eyebrow">QIXI · MEMORY FOUND</div>
                <h3>这场梦已经<br />留下过一次记录。</h3>
                <p>{charName} 的上一次星线还在。你想沿原来的内容重看，还是重新召回记忆生成新的一次？</p>
                <div className="qixi-replay-modal__choices">
                    <button type="button" data-qixi-entry-choice="replay" onClick={onReplay}>
                        <span><b>重看上一次</b><small>不调用模型，不重复写入私聊</small></span><i>→</i>
                    </button>
                    <button type="button" data-qixi-entry-choice="fresh" onClick={onFresh}>
                        <span><b>开始新的一次</b><small>重新召回并生成；旧记录会保留到新一次完成</small></span><i>↗</i>
                    </button>
                </div>
                <button type="button" onClick={onCancel} className="qixi-replay-modal__cancel">暂时不进入</button>
            </div>
        </div>
    </div>
);
