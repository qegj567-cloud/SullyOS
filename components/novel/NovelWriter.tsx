import { ContextBuilder } from '../../utils/context';
import { taskMaxTokens } from '../../utils/outputLimit';
import { twemojiUrl } from '../../utils/twemoji';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { NovelBook, NovelSegment, CharacterProfile, UserProfile } from '../../types';
import {
    NOVEL_THEMES, GenerationOptions, extractWritingTags,
    analyzeWriterPersonaSimple, generateWriterPersonaDeep,
    buildPrompt, parsePersonaMarkdown
} from '../../utils/novelUtils';
import Modal from '../os/Modal';
import BackButton from '../os/BackButton';
import { useConfirmDialog, type ConfirmRequestOptions } from '../../hooks/useConfirmDialog';
import { useOS } from '../../context/OSContext';
import { readAssistantMessage } from '../../utils/assistantThinking';
import { requestCompletion } from '../../utils/chatCompletion';
import { getGenerationState } from '../../utils/generationRuns';
import { useGeneration } from '../../hooks/useGeneration';
import GenerationStatus from '../os/GenerationStatus';
import { DB, type NovelUpdate } from '../../utils/db';
import { PencilSimple } from '@phosphor-icons/react';
import { injectMemoryPalace } from '../../utils/memoryPalace/pipeline';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL } from '../character/CharacterGroupFilter';
import { getLocalDateKey } from '../../utils/localDate';
import TokenImg from '../os/TokenImg';
import OverflowRow from '../os/OverflowRow';
import { useSegmentMenuGesture } from './useSegmentMenuGesture';

/** 一次续写请求，留着供重试。用户那段写进书稿后（userSaved）以书稿里的为准：改过用新的，删掉的不带、也不写回。 */
interface WriteRequest {
    charId: string;
    userPrompt: string;
    options: GenerationOptions;
    userSegment?: NovelSegment;
    userSaved?: boolean;
    /** 重新生成时要换掉的旧段落，新段落到手后才替换 */
    replaceIds?: ReadonlySet<string>;
}
// 按书稿留在模块里：离开写作页后请求照常跑，回来仍能重试、仍能看到还没归档的总结
const lastWrites = new Map<string, WriteRequest>();
/** tailId：总结时本章的最后一段，对不上说明之后又有改动；edited：用户手动改过，不自动重新生成 */
const summaryDrafts = new Map<string, { text: string; tailId?: string; edited?: boolean }>();

interface NovelWriterProps {
    activeBook: NovelBook;
    updateNovel: (id: string, updates: NovelUpdate) => Promise<void>;
    characters: CharacterProfile[];
    userProfile: UserProfile;
    apiConfig: any;
    onBack: () => void;
    updateCharacter: (id: string, updates: Partial<CharacterProfile> | ((prev: CharacterProfile) => Partial<CharacterProfile>)) => void | Promise<void>;
    collaborators: CharacterProfile[];
    setTargetCharId: (id: string) => void;
    targetCharId: string | null;
    onOpenSettings: () => void;
}

/** 创作人格档案按分区卡片显示（档案原文是 Markdown，不直接露出来） */
export const PersonaSections: React.FC<{ sections: ReturnType<typeof parsePersonaMarkdown> }> = ({ sections }) => (
    <>
        {sections.map((sec, idx) => (
            <div key={idx} className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm">
                <div className="flex items-center gap-2 mb-2 pb-2 border-b border-slate-100"><span className="text-base">{sec.icon}</span><h4 className="text-sm font-bold text-slate-800">{sec.title}</h4></div>
                <div className="space-y-1.5">{sec.content.map((line, lIdx) => <p key={lIdx} className="text-sm text-slate-600 leading-relaxed">{line}</p>)}</div>
            </div>
        ))}
    </>
);

// Extracted Component: PersonaPanel
// Moving this outside ensures React doesn't re-mount it on every render of parent, preserving scroll state.
interface PersonaPanelProps {
    char: CharacterProfile;
    userProfile: UserProfile;
    targetCharId: string | null;
    requestConfirm: (req: ConfirmRequestOptions) => Promise<boolean>;
    addToast: (msg: string, type: 'success' | 'error' | 'info') => void;
    apiConfig: any;
    updateCharacter: (id: string, updates: Partial<CharacterProfile>) => void | Promise<void>;
}

const PersonaPanel: React.FC<PersonaPanelProps> = ({
    char, userProfile, targetCharId, requestConfirm, addToast, apiConfig, updateCharacter
}) => {
    const rawPersona = char.writerPersona || analyzeWriterPersonaSimple(char);
    const sections = parsePersonaMarkdown(rawPersona);
    const [isEditing, setIsEditing] = useState(false);
    const [draft, setDraft] = useState('');
    const analysis = useGeneration(`novel:persona:${char.id}`);
    const analyze = async () => {
        const persona = await analysis.run('正在分析写作风格', gen => generateWriterPersonaDeep(char, userProfile, apiConfig, updateCharacter, gen));
        if (persona) addToast('风格已更新', 'success');
    };

    // 切换共创者时退出编辑，避免草稿写进另一个角色
    useEffect(() => { setIsEditing(false); }, [char.id]);

    const saveDraft = async () => {
        if (!draft.trim()) { addToast('档案内容不能为空', 'error'); return; }
        try {
            await updateCharacter(char.id, { writerPersona: draft.trim(), writerPersonaGeneratedAt: Date.now() });
        } catch (error) {
            console.warn('[Novel] 创作档案保存失败', error);
            addToast('创作档案保存失败，请重试', 'error');
            return;
        }
        setIsEditing(false);
        addToast('创作档案已保存', 'success');
    };

    if (isEditing) {
        return (
            <div className="bg-gradient-to-b from-slate-50 to-white border-b border-black/5 overflow-hidden">
                <div className="max-h-[45vh] short:max-h-[38vh] short-kb:max-h-20 short-kb:py-1 overflow-y-auto p-4 overscroll-contain">
                    <textarea value={draft} onChange={e => setDraft(e.target.value)} className="w-full h-56 bg-white border border-slate-200 rounded-2xl p-3 text-sm leading-relaxed resize-none outline-none focus:border-slate-400" />
                    <button onClick={() => setDraft(analyzeWriterPersonaSimple(char))} className="min-h-[40px] text-xs text-slate-500 underline mt-1">重置为自动分析</button>
                </div>
                <div className="px-4 py-3 border-t border-slate-100 bg-white/80 flex gap-2">
                    <button onClick={() => setIsEditing(false)} className="flex-1 bg-slate-100 text-slate-500 py-2.5 rounded-xl text-sm font-bold active:scale-95 transition-transform">取消</button>
                    <button onClick={saveDraft} className="flex-1 bg-slate-800 text-white py-2.5 rounded-xl text-sm font-bold active:scale-95 transition-transform">保存</button>
                </div>
            </div>
        );
    }

    return (
        <div className="bg-gradient-to-b from-slate-50 to-white border-b border-black/5 overflow-hidden">
            <div className="max-h-[45vh] short:max-h-[38vh] overflow-y-auto p-4 space-y-3 overscroll-contain">
                {sections.length === 0 ? <div className="text-center py-8 text-slate-500 text-sm">暂无详细风格数据<br/><span className="text-xs">点击下方按钮生成</span></div> :
                    <PersonaSections sections={sections} />
                }
            </div>
            <GenerationStatus generation={analysis} onRetry={() => { void analyze(); }} layout="inline" className="mx-4 mb-2" />
            <div className="px-4 py-3 border-t border-slate-100 bg-white/80 flex gap-2">
                <button onClick={() => { setDraft(rawPersona); setIsEditing(true); }} disabled={analysis.running} className="flex-1 bg-white border border-slate-200 text-slate-600 py-2.5 rounded-xl text-sm font-bold transition-all active:scale-95 hover:bg-slate-50 disabled:opacity-50">手动编辑</button>
                <button onClick={async () => {
                    if(!targetCharId) return; 
                    const confirmed = await requestConfirm({
                        title: '重新生成风格',
                        message: '确定要重新分析该角色的写作人格吗？此操作将消耗一定量的 Token。',
                        variant: 'info',
                        confirmText: '重新生成',
                    });
                    if (!confirmed) return;
                    void analyze();
                }} disabled={analysis.running} className="flex-1 bg-gradient-to-r from-indigo-500 to-purple-500 hover:from-indigo-600 hover:to-purple-600 text-white py-2.5 rounded-xl text-sm font-bold transition-all flex items-center justify-center gap-2 shadow-sm disabled:opacity-50">
                    深度分析写作风格
                </button>
            </div>
        </div>
    );
};

const NovelWriter: React.FC<NovelWriterProps> = ({ 
    activeBook, updateNovel, characters, userProfile, 
    apiConfig, onBack, updateCharacter, collaborators,
    targetCharId, setTargetCharId, onOpenSettings
}) => {
    const { addToast, characterGroups } = useOS();
    const activeTheme = useMemo(() => NOVEL_THEMES.find(t => t.id === activeBook.coverStyle) || NOVEL_THEMES[0], [activeBook.coverStyle]);
    
    // State
    const [genOptions, setGenOptions] = useState<GenerationOptions>({ write: true, comment: false, analyze: false });
    const [inputText, setInputText] = useState('');
    const writing = useGeneration(`novel:write:${activeBook.id}`);
    const isTyping = writing.running;
    const segments = activeBook.segments;
    const [lastTokenUsage, setLastTokenUsage] = useState<number | null>(null);
    const [isStyleExpanded, setIsStyleExpanded] = useState(false);

    // Modals & Dialogs
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [menuSegment, setMenuSegment] = useState<NovelSegment | null>(null);
    const segmentMenuGesture = useSegmentMenuGesture<NovelSegment>(setMenuSegment);
    const [editingSegment, setEditingSegment] = useState<NovelSegment | null>(null);
    const [editSegmentContent, setEditSegmentContent] = useState('');
    const { requestConfirm, confirmDialog } = useConfirmDialog();
    
    // Summary States
    const [showSummaryModal, setShowSummaryModal] = useState(false);
    const [summaryContent, setSummaryText] = useState(summaryDrafts.get(activeBook.id)?.text ?? '');
    const setSummaryContent = (text: string) => {
        setSummaryText(text);
        if (text) summaryDrafts.set(activeBook.id, { tailId: segments[segments.length - 1]?.id, ...summaryDrafts.get(activeBook.id), text, edited: true });
        else summaryDrafts.delete(activeBook.id);
    };
    const summaryGen = useGeneration(`novel:summary:${activeBook.id}`, {
        onSettled: outcome => { if (outcome === 'done') setSummaryText(summaryDrafts.get(activeBook.id)?.text ?? ''); },
    });
    const [isArchiving, setIsArchiving] = useState(false);
    const [showHistoryModal, setShowHistoryModal] = useState(false);
    const [readingChapterIndex, setReadingChapterIndex] = useState<number | null>(null);

    // 历史章节多选转发（选中的是章节总结段落的 id）
    const [selectedChapterIds, setSelectedChapterIds] = useState<Set<string>>(new Set());
    const [showForwardModal, setShowForwardModal] = useState(false);
    const [forwardTargets, setForwardTargets] = useState<Set<string>>(new Set());
    const [forwardGroupId, setForwardGroupId] = useState(GROUP_FILTER_ALL);
    const [isForwarding, setIsForwarding] = useState(false);

    const scrollRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (scrollRef.current && !isEditModalOpen) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [segments.length, isTyping, !!writing.failure, isEditModalOpen]);

    const chapterCount = useMemo(() => segments.filter(s => s.focus === 'chapter_summary').length + 1, [segments]);
    const targetChar = characters.find(c => c.id === targetCharId);
    const canReroll = segments.length > 0 && segments[segments.length - 1].authorId !== 'user';

    const displaySegments = useMemo(() => {
        let lastSummaryIdx = -1;
        for (let i = segments.length - 1; i >= 0; i--) {
            if (segments[i].focus === 'chapter_summary') { lastSummaryIdx = i; break; }
        }
        return segments.slice(lastSummaryIdx + 1);
    }, [segments]);

    const historicalSummaries = useMemo(() => {
        return segments.filter(s => s.focus === 'chapter_summary');
    }, [segments]);

    // Compute full chapter content list for reading mode
    const chapterContentList = useMemo(() => {
        const chapters: { title: string; segments: NovelSegment[]; summary: string }[] = [];
        const summaryIndices: number[] = [];
        segments.forEach((s, i) => { if (s.focus === 'chapter_summary') summaryIndices.push(i); });

        for (let ci = 0; ci < summaryIndices.length; ci++) {
            const start = ci === 0 ? 0 : summaryIndices[ci - 1] + 1;
            const end = summaryIndices[ci];
            const chapterSegs = segments.slice(start, end).filter(s => s.type === 'story');
            chapters.push({
                title: `第 ${ci + 1} 章`,
                segments: chapterSegs,
                summary: segments[summaryIndices[ci]].content
            });
        }
        return chapters;
    }, [segments]);

    // --- Actions ---

    // 在最新正文上追加或修改目标段落，续写返回时不覆盖等待期间的手动编辑。
    const saveBook = async (edit: (current: NovelSegment[]) => NovelSegment[]) => {
        try {
            await updateNovel(activeBook.id, book => ({ segments: edit(book.segments) }));
        } catch (error) {
            throw new Error('正文保存失败。请重试。', { cause: error });
        }
    };
    const saveSegments = async (edit: (current: NovelSegment[]) => NovelSegment[]) => {
        try {
            await saveBook(edit);
            return true;
        } catch (error) {
            console.warn('[Novel] 正文保存失败', error);
            addToast('正文保存失败，请重试', 'error');
            return false;
        }
    };

    const runWriting = async (request: WriteRequest) => {
        if (getGenerationState(`novel:write:${activeBook.id}`).status === 'running') return;
        const { options, userSegment, replaceIds = new Set<string>() } = request;
        const char = characters.find(c => c.id === request.charId);
        if (!char) { addToast('该角色已不存在，请重新选择', 'error'); return; }
        lastWrites.set(activeBook.id, request);
        const isRetry = !!request.userSaved;
        const userPrompt = isRetry ? segments.find(s => s.id === userSegment?.id)?.content ?? '' : request.userPrompt;
        setLastTokenUsage(null);

        const usage = await writing.run('正在写作', async gen => {
            if (userSegment && !isRetry) {
                await saveBook(current => [...current, userSegment]);
                request.userSaved = true;
                setInputText(current => current === userPrompt ? '' : current);
            }
            const contextSegments = segments.filter(s => !replaceIds.has(s.id));
            if (userSegment && !isRetry) contextSegments.push(userSegment);

            const allSummaries = contextSegments.filter(s => s.focus === 'chapter_summary');
            let currentChapterStart = 0;
            if (allSummaries.length > 0) {
                const lastSummary = allSummaries[allSummaries.length - 1];
                currentChapterStart = contextSegments.findIndex(s => s.id === lastSummary.id) + 1;
            }
            const currentChapterSegs = contextSegments.slice(currentChapterStart).filter(s => s.role === 'writer' || s.type === 'story');
            
            let storyContext = '';
            if (allSummaries.length > 0) {
                storyContext += '【前情回顾 / Chapter Recaps】\n';
                allSummaries.forEach((summary, idx) => storyContext += `\n第${idx + 1}章总结：\n${summary.content}\n`);
                storyContext += '\n---\n\n【当前章节 / Current Chapter】\n';
            } else {
                storyContext += '【当前章节 / Current Chapter】\n';
            }
            
            currentChapterSegs.forEach(s => {
                const authorName = s.authorId === 'user' ? userProfile.name : (characters.find(c => c.id === s.authorId)?.name || 'AI');
                storyContext += `\n[${authorName}]: ${s.content}\n`;
            });

            const prompt = await buildPrompt(char, userProfile, activeBook, userPrompt, storyContext, options, contextSegments, characters);
            // Sampling is a writing-task default, not inferred from the user's personality.
            const temperature = 0.85;

            // 召回结果只挂在本次请求的副本上：角色对象上不存召回，也不能读别处留下的旧值。
            const recallChar = { ...char, memoryPalaceInjection: '', roomPlatesInjection: '' };
            await injectMemoryPalace(recallChar, undefined, activeBook.title, userProfile.name);

            const data = await requestCompletion(apiConfig, {
                messages: (await ContextBuilder.buildCharacterRequest({ scene: 'apps.novel', char: recallChar, user: userProfile }, [{ role: "user", content: prompt }])), temperature, max_tokens: taskMaxTokens(apiConfig, 8000),
            }, { appId: 'novel', appName: '一起写小说', charId: char.id, charName: char.name, purpose: '小说共写生成' }, gen.signal);
            let content = readAssistantMessage(data.choices?.[0]?.message).content.trim();
            if (!content) throw new Error('模型未返回正文。请重试，或更换模型。');
            const originalRaw = content; 
            content = content.replace(/```json\n?/g, '').replace(/```\n?/g, '');
            const jsonMatch = content.match(/\{[\s\S]*\}/);
            if (jsonMatch) content = jsonMatch[0];
            
            let res;
            try { res = JSON.parse(content); } catch (e) { res = { writer: { content: originalRaw } }; }

            const newAiSegments: NovelSegment[] = [];
            const baseTime = Date.now();

            if (res.analysis && (res.analysis.critique || res.analysis.reaction)) {
                newAiSegments.push({ id: `seg-${baseTime}-a`, role: 'analyst', type: 'analysis', authorId: char.id, content: res.analysis.critique || JSON.stringify(res.analysis), focus: res.analysis.focus, meta: { reaction: res.analysis.reaction }, timestamp: baseTime + 1 });
            }
            if (res.writer && res.writer.content) {
                newAiSegments.push({ id: `seg-${baseTime}-w`, role: 'writer', type: 'story', authorId: char.id, content: res.writer.content, meta: { ...(res.meta || {}), technique: res.writer.technique, mood: res.writer.mood }, timestamp: baseTime + 2 });
            }
            if (res.comment && res.comment.content) {
                newAiSegments.push({ id: `seg-${baseTime}-c`, role: 'commenter', type: 'discussion', authorId: char.id, content: res.comment.content, timestamp: baseTime + 3 });
            }

            if (!newAiSegments.length) throw new Error('模型返回的内容格式有误。请重试，或更换模型。');
            gen.commit();
            await saveBook(current => {
                const at = current.findIndex(s => replaceIds.has(s.id));
                const kept = current.filter(s => !replaceIds.has(s.id));
                return at < 0 ? [...kept, ...newAiSegments] : [...kept.slice(0, at), ...newAiSegments, ...kept.slice(at)];
            });
            return data.usage?.total_tokens as number | undefined;
        });
        if (usage) setLastTokenUsage(usage);
    };

    const handleSend = async () => {
        if (!targetCharId) { addToast('请先选择一个角色', 'error'); return; }
        const text = inputText.trim();
        await runWriting({
            charId: targetCharId, userPrompt: inputText, options: genOptions,
            userSegment: text ? { id: `seg-${Date.now()}`, role: 'writer', type: 'story', authorId: 'user', content: inputText, timestamp: Date.now() } : undefined,
        });
    };

    const handleReroll = async () => {
        if (!targetCharId) return;
        const selectedChar = characters.find(c => c.id === targetCharId);
        if (!selectedChar) return;

        let newSegments = [...segments];
        let deletedCount = 0;
        while (newSegments.length > 0) {
            const last = newSegments[newSegments.length - 1];
            if (last.authorId !== 'user') { newSegments.pop(); deletedCount++; } else { break; }
        }
        if (deletedCount === 0) { addToast('暂无可重随的 AI 内容', 'info'); return; }
        const confirmed = await requestConfirm({
            title: '重新生成最后一段？',
            message: `${selectedChar.name} 将重新生成，新内容会替换末尾的 ${deletedCount} 段 AI 内容。`,
            confirmText: '重新生成',
            variant: 'warning',
        });
        if (!confirmed) return;
        void runWriting({ charId: selectedChar.id, userPrompt: '', options: genOptions, replaceIds: new Set(segments.slice(newSegments.length).map(s => s.id)) });
    };

    const handleEditSegment = (seg: NovelSegment) => {
        setEditingSegment(seg);
        setEditSegmentContent(seg.content);
        setIsEditModalOpen(true);
    };

    const saveSegmentEdit = async () => {
        if (!editingSegment) return;
        if (!await saveSegments(current => current.map(s => s.id === editingSegment.id ? { ...s, content: editSegmentContent } : s))) return;
        setIsEditModalOpen(false);
        setEditingSegment(null);
    };

    const handleDeleteSegment = async (id: string) => {
        const confirmed = await requestConfirm({
            title: '删除此段落？',
            message: '删除后无法恢复。',
            confirmText: '删除',
            variant: 'danger',
        });
        if (!confirmed) return;
        await saveSegments(current => current.filter(s => s.id !== id));
    };

    // Chapter Summary Logic
    const summaryOutdated = !!summaryContent && summaryDrafts.get(activeBook.id)?.tailId !== segments[segments.length - 1]?.id;
    const openChapterSummary = () => {
        setShowSummaryModal(true);
        const draft = summaryDrafts.get(activeBook.id);
        if (!summaryGen.failure && (!summaryContent || (summaryOutdated && !draft?.edited))) void generateChapterSummary();
    };

    const regenerateChapterSummary = async () => {
        if (summaryContent.trim() && !await requestConfirm({
            title: '重新生成章节总结？',
            message: '生成成功后，将替换当前的总结内容。',
            confirmText: '重新生成',
            variant: 'warning',
        })) return;
        void generateChapterSummary();
    };

    const generateChapterSummary = () => summaryGen.run('正在回顾本章节内容', async gen => {
        let startIndex = 0;
        let lastSummaryIdx = -1;
        for (let i = segments.length - 1; i >= 0; i--) {
            if (segments[i].focus === 'chapter_summary') { lastSummaryIdx = i; break; }
        }
        if (lastSummaryIdx !== -1) startIndex = lastSummaryIdx + 1;
        
        const currentChapterSegs = segments.slice(startIndex).filter(s => s.type === 'story' || s.role === 'writer');
        const chapterText = currentChapterSegs.map(s => s.content).join('\n\n');

        if (!chapterText.trim()) throw new Error('本章内容不足，无法生成总结。');

        const existingSummaries = segments.filter(s => s.focus === 'chapter_summary');
        const prevSummaryContext = existingSummaries.length > 0
            ? `\n### 前章摘要参考（保持一致性）\n${existingSummaries.map((s, i) => `第${i+1}章：${s.content.substring(0, 300)}`).join('\n')}\n`
            : '';

        const prompt = `### 任务：章节归档总结
小说：《${activeBook.title}》
世界观：${activeBook.worldSetting || '未设定'}
${prevSummaryContext}
### 当前章节正文
${chapterText.substring(0, 200000)}

### 总结要求
请为上述章节内容生成一份**高质量归档总结**，满足以下要求：

1. **剧情轨迹**：按时间顺序梳理本章发生的所有关键事件，不遗漏任何主线或支线转折点。
2. **角色动态**：记录每个出场角色的行为、态度变化、关系发展。特别注意角色之间的互动和情感变化。
3. **氛围与基调**：描述本章的整体氛围（例如：紧张、温馨、悬疑），以及氛围的转折点。
4. **重要信息**：标记所有可能影响后续剧情的伏笔、承诺、悬念、新设定等。
5. **场景与环境**：记录关键场景的地点、时间、环境特征。
6. **写作格式**：使用清晰的结构化格式（可以分段或使用标记），让后续章节的AI仅凭此总结就能无缝衔接创作。

请直接输出总结内容，不需要JSON格式。`;
        const summaryChar = targetChar || (collaborators.length === 1 ? collaborators[0] : undefined);
        const data = await requestCompletion(apiConfig, { messages: [{ role: "user", content: prompt }] }, {
            appId: 'novel',
            appName: '一起写小说',
            ...(summaryChar ? { charId: summaryChar.id, charName: summaryChar.name } : {}),
            purpose: '小说章节总结',
        }, gen.signal);
        const summary = readAssistantMessage(data.choices?.[0]?.message).content.trim();
        if (!summary) throw new Error('模型未返回正文。请重试，或更换模型。');
        gen.commit();
        summaryDrafts.set(activeBook.id, { text: summary, tailId: segments[segments.length - 1]?.id });
    });

    const confirmChapterSummary = async () => {
        if (!summaryContent.trim()) return;
        const summarySeg: NovelSegment = { id: `seg-summary-${Date.now()}`, role: 'analyst', type: 'analysis', authorId: 'system', content: summaryContent, focus: 'chapter_summary', timestamp: Date.now(), meta: { reaction: '本章结束', suggestion: '新章节开始' } };
        setIsArchiving(true);
        const saved = await saveSegments(current => [...current, summarySeg]);
        setIsArchiving(false);
        if (!saved) return;
        
        const currentDate = getLocalDateKey();
        const chapterNum = chapterCount;
        const collabNames = collaborators.map(c => c.name).join('、');

        const memoryWrites: Promise<void>[] = [];
        for (const cId of activeBook.collaboratorIds) {
            const char = characters.find(c => c.id === cId);
            if (char) {
                const memory = { id: `mem-${Date.now()}-${Math.random()}`, date: currentDate, summary: `与${collabNames}一起为《${activeBook.title}》创作了第${chapterNum}章，已完成归档。`, mood: 'creative' };
                memoryWrites.push(Promise.resolve(updateCharacter(char.id, prev => ({ memories: [...(prev.memories || []), memory] }))));
            }
        }
        setShowSummaryModal(false);
        setSummaryContent('');
        try {
            await Promise.all(memoryWrites);
            addToast('章节已归档，记忆已同步', 'success');
        } catch (error) {
            console.warn('[Novel] 章节归档写入角色记忆失败', error);
            addToast('章节已归档，角色记忆保存失败', 'error');
        }
    };

    // --- 历史章节多选 → 转发到聊天 ---
    const toggleSelectChapter = (id: string) => {
        setSelectedChapterIds(prev => {
            const n = new Set(prev);
            n.has(id) ? n.delete(id) : n.add(id);
            return n;
        });
    };

    const allChaptersSelected = historicalSummaries.length > 0 && selectedChapterIds.size === historicalSummaries.length;
    const toggleSelectAllChapters = () => {
        setSelectedChapterIds(allChaptersSelected ? new Set() : new Set(historicalSummaries.map(s => s.id)));
    };

    const openForwardModal = () => {
        if (selectedChapterIds.size === 0) { addToast('请先选择要转发的章节', 'error'); return; }
        // 默认勾上共创者——他们是最需要"记得这本书"的人
        setForwardTargets(new Set(activeBook.collaboratorIds.filter(id => characters.some(c => c.id === id))));
        setForwardGroupId(GROUP_FILTER_ALL);
        setShowForwardModal(true);
    };

    // 把选中的章节归档打包成 novel_card，写进每个目标角色的聊天上下文，
    // 让角色在聊天里"读过"这本一起写的书（与 TRPG trpg_card 同一套机制）
    const handleForwardChapters = async () => {
        if (selectedChapterIds.size === 0 || forwardTargets.size === 0) return;
        setIsForwarding(true);
        try {
            const chapters = historicalSummaries
                .map((s, i) => ({ seg: s, index: i + 1 }))
                .filter(c => selectedChapterIds.has(c.seg.id))
                .map(c => ({ index: c.index, summary: c.seg.content }));
            const novel = {
                bookTitle: activeBook.title,
                subtitle: activeBook.subtitle || '',
                bookSummary: activeBook.summary || '',
                userName: userProfile.name,
                collaboratorNames: collaborators.map(c => c.name),
                chapters,
                count: chapters.length,
            };
            const targets = characters.filter(c => forwardTargets.has(c.id));
            for (const t of targets) {
                await DB.saveMessage({
                    charId: t.id,
                    role: 'user',
                    type: 'novel_card',
                    content: `[笔友会小说]《${activeBook.title}》${chapters.length > 1 ? `${chapters.length} 章归档` : `第 ${chapters[0].index} 章归档`}`,
                    metadata: { novel },
                });
            }
            addToast(`已转发到 ${targets.length} 位角色的聊天`, 'success');
            setShowForwardModal(false);
            setSelectedChapterIds(new Set());
        } catch (e: any) {
            addToast(`转发失败: ${e.message}`, 'error');
        } finally {
            setIsForwarding(false);
        }
    };

    return (
        <div className={`sully-side-inset h-full w-full flex flex-col font-serif ${activeTheme.bg} transition-colors duration-500 relative`}>
            {confirmDialog}

            {/* Header */}
            {/* Removed 'sticky top-0' to fix layout overlap. It is now a standard flex child. */}
            <div
                className={`sully-side-bleed flex flex-col short-kb:hidden border-b border-black/5 shrink-0 z-20 backdrop-blur-md ${activeTheme.bg}/90 transition-all`}
                data-statusbar-tone={activeTheme.id === 'midnight' ? 'light' : undefined}
                style={{ paddingTop: 'var(--chrome-top)' }}
            >
                <div className="h-16 short:h-11 flex items-center justify-between px-4 pt-2 short:pt-0">
                    <BackButton onClick={onBack} className={activeTheme.text} />
                    <button type="button" title="编辑设定" aria-label={`编辑设定 · ${activeBook.title}`} className="flex min-w-0 flex-col items-center py-1 px-2 active:opacity-70 transition-opacity" onClick={onOpenSettings}>
                        <span className={`flex items-center gap-1 max-w-full font-bold text-base ${activeTheme.text}`}>
                            <span className="truncate max-w-[150px]">{activeBook.title}</span>
                            <PencilSimple size={15} className="shrink-0" />
                        </span>
                        <span className="flex items-center gap-2">
                            <span className={`text-[11px] opacity-80 ${activeTheme.text}`}>第 {chapterCount} 章</span>
                            {!!lastTokenUsage && <span className={`text-[10px] px-1.5 py-0.5 rounded opacity-80 font-mono border border-current ${activeTheme.text}`} title="上一轮用量">{lastTokenUsage} tok</span>}
                        </span>
                    </button>
                    <div className="flex items-center gap-1">
                        <button onClick={() => setShowHistoryModal(true)} className={`p-2 rounded-full hover:bg-black/5 transition-colors ${activeTheme.text}`} title="历史章节"><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25" /></svg></button>
                        <button onClick={openChapterSummary} disabled={isTyping} className={`p-2 rounded-full hover:bg-black/5 transition-colors ${activeTheme.text}`} title="结束本章"><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 0 0 2.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 0 0-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75 2.25 2.25 0 0 0-.1-.664m-5.8 0A2.251 2.251 0 0 1 13.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25ZM6.75 12h.008v.008H6.75V12Zm0 3h.008v.008H6.75V15Zm0 3h.008v.008H6.75V18Z" /></svg></button>
                    </div>
                </div>
                <OverflowRow className="px-4 pb-3 short:pb-1.5 flex gap-3 overflow-x-auto no-scrollbar" arrowClassName={activeTheme.id === 'midnight' ? 'text-white/70' : undefined}>
                    {collaborators.map(c => (
                        <button key={c.id} onClick={() => setTargetCharId(c.id)} className={`flex items-center gap-2 px-3 py-1.5 rounded-full border transition-all relative ${targetCharId === c.id ? 'bg-slate-800 text-white border-slate-800' : `bg-white/50 border-black/5 hover:bg-white ${activeTheme.id === 'midnight' ? 'text-slate-900' : 'text-slate-600'}`}`}>
                            <TokenImg value={c.avatar} className="w-6 h-6 rounded-full object-cover" />
                            <span className="text-xs font-bold whitespace-nowrap">{c.name}</span>
                            {c.writerPersona && <span className="absolute -top-1 -right-1 w-2 h-2 bg-purple-500 rounded-full border border-white"></span>}
                        </button>
                    ))}
                </OverflowRow>
            </div>

            {/* Style Bar (Non-sticky to prevent overlap) */}
            <div className={`peer/style sully-side-bleed z-10 short-kb:pt-[var(--chrome-top)] short-kb:[&:not(:focus-within)]:pt-0 ${activeTheme.bg}/95 backdrop-blur-md border-b border-black/5 shadow-sm`}>
                <div className="px-4 py-2 short:py-1 flex short-kb:hidden items-center justify-between">
                    <div className="flex items-center gap-3 overflow-x-auto no-scrollbar flex-1 mr-4">
                        <div className="flex items-center gap-2 shrink-0">
                            {targetChar && <TokenImg value={targetChar.avatar} className="w-6 h-6 rounded-full object-cover" />}
                            <span className={`text-xs font-bold ${activeTheme.text}`}>{targetChar?.name ? `${targetChar.name}的风格` : '未选择角色'}</span>
                        </div>
                        <div className="flex-1 flex gap-2 overflow-x-auto no-scrollbar">
                            {targetChar && extractWritingTags(targetChar).slice(0, 3).map((tag, idx) => {
                                let colorClass = "bg-indigo-50 text-indigo-700 border-indigo-100";
                                if (['快节奏','慢节奏','节奏'].some(k => tag.includes(k))) colorClass = "bg-blue-50 text-blue-700 border-blue-100";
                                if (['冷峻','温情','治愈','燃','致郁'].some(k => tag.includes(k))) colorClass = "bg-pink-50 text-pink-700 border-pink-100";
                                if (['对话','心理','白描','意识流'].some(k => tag.includes(k))) colorClass = "bg-amber-50 text-amber-700 border-amber-100";
                                return <span key={idx} className={`px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap border ${colorClass}`}>{tag}</span>;
                            })}
                        </div>
                    </div>
                    <button onClick={() => setIsStyleExpanded(!isStyleExpanded)} className="relative before:absolute before:inset-x-0 before:-inset-y-2 before:content-[''] shrink-0 text-xs bg-white border border-slate-200 px-2 py-1 rounded-full hover:bg-slate-50 text-slate-600 flex items-center gap-1 transition-colors">详情 <span className={`transform transition-transform ${isStyleExpanded ? 'rotate-180' : ''}`}>▼</span></button>
                </div>
                {/* 里面有输入框：正在这里打字时不能跟着收起，否则键盘会立刻关掉 */}
                <div className={`transition-all duration-300 ease-out overflow-hidden short-kb:overflow-y-auto short-kb:[&:not(:focus-within)]:hidden ${isStyleExpanded ? 'max-h-[60vh] opacity-100' : 'max-h-0 opacity-0'}`}>
                    {targetChar ? <PersonaPanel 
                        char={targetChar} 
                        userProfile={userProfile}
                        targetCharId={targetCharId}
                        requestConfirm={requestConfirm}
                        addToast={addToast}
                        apiConfig={apiConfig}
                        updateCharacter={updateCharacter}
                    /> : <div className={`p-4 text-center text-xs opacity-80 ${activeTheme.text}`}>请先选择一个角色</div>}
                </div>
            </div>

            {/* Content Stream */}
            <div className="flex-1 overflow-y-auto p-4 space-y-6 no-scrollbar pb-40 short:pb-24" ref={scrollRef}>
                {displaySegments.length === 0 && <div className={`text-center py-20 opacity-80 ${activeTheme.text}`}><p className="text-sm italic font-serif">第 {chapterCount} 章<br/>提笔写下新的开始...</p></div>}
                {displaySegments.map(seg => {
                    const isUser = seg.authorId === 'user';
                    const char = !isUser ? characters.find(c => c.id === seg.authorId) : null;
                    const role = seg.role || (seg.type === 'story' ? 'writer' : (seg.type === 'analysis' ? 'analyst' : 'commenter'));
                    // 触屏上不选字、不弹系统气泡菜单，长按留给段落菜单（同聊天气泡）；电脑上照常拖选
                    const menuProps = {
                        ...segmentMenuGesture(seg),
                        style: { WebkitTouchCallout: 'none' } as React.CSSProperties,
                    };
                    const touchNoSelect = '[@media(hover:none)]:select-none';

                    if (role === 'writer') return (
                        <div key={seg.id} {...menuProps} className={`p-6 rounded-sm shadow-sm leading-loose text-justify text-[17px] relative transition-all ${touchNoSelect} ${activeTheme.paper} ${activeTheme.text} ${isUser ? 'border-l-4 border-slate-300' : ''}`}>
                            <div className="absolute -top-3 left-4 bg-white/90 border border-black/5 px-2 py-0.5 rounded text-[11px] font-sans font-bold uppercase tracking-wider text-slate-600 shadow-sm flex items-center gap-1.5">
                                {isUser ? null : <TokenImg value={char?.avatar} className="w-3 h-3 rounded-full object-cover" />}<span>{isUser ? '我' : char?.name} 执笔</span>{!isUser && seg.meta?.mood && <span className="bg-slate-100 px-1.5 rounded text-[11px] text-slate-600 normal-case">{seg.meta.mood}</span>}
                            </div>
                            <div className="whitespace-pre-wrap">{seg.content}</div>
                        </div>
                    );
                    if (role === 'commenter') return (
                        <div key={seg.id} className={`flex gap-3 max-w-[85%] font-sans ml-auto flex-row-reverse animate-slide-up group relative`}>
                            <div className="w-8 h-8 rounded-full overflow-hidden shrink-0 border-2 border-white shadow-sm mt-1"><TokenImg value={isUser ? userProfile.avatar : char?.avatar} className="w-full h-full object-cover" /></div>
                            <div {...menuProps} className={`p-3 rounded-xl text-sm shadow-sm relative bg-[#fff9c4] text-slate-700 transform rotate-1 border border-yellow-200/50 ${touchNoSelect}`}>{seg.content}</div>
                        </div>
                    );
                    if (role === 'analyst') return (
                        <div key={seg.id} {...menuProps} className={`mx-4 bg-gradient-to-br from-slate-50 to-blue-50/30 rounded-xl border border-slate-200 p-4 text-xs font-sans text-slate-600 shadow-sm relative ${touchNoSelect}`}>
                            <div className="flex items-center gap-2 mb-2 pb-2 border-b border-slate-200"><img src={twemojiUrl('1f9e0')} alt="" className="w-5 h-5" /><span className="font-bold text-slate-800">{char?.name} 的分析</span>{seg.focus && <span className="bg-blue-100 text-blue-700 px-2 py-0.5 rounded text-[11px] font-bold">{seg.focus}</span>}</div>
                            {seg.meta?.reaction && <div className="mb-2 pb-2 border-b border-dashed border-slate-200"><span className="text-slate-500 text-[11px] uppercase">第一反应</span><p className="text-sm font-bold text-slate-700 mt-0.5">"{seg.meta.reaction}"</p></div>}<p className="leading-relaxed whitespace-pre-wrap">{seg.content}</p>
                        </div>
                    );
                    return null;
                })}
                {isTyping && <div className="flex items-center justify-center gap-4 py-4"><div className="flex gap-2"><div className={`w-2 h-2 rounded-full ${activeTheme.button} animate-bounce`}></div><div className={`w-2 h-2 rounded-full ${activeTheme.button} animate-bounce delay-75`}></div><div className={`w-2 h-2 rounded-full ${activeTheme.button} animate-bounce delay-150`}></div></div><button onClick={writing.stop} disabled={!writing.canStop} className="min-h-[40px] rounded-xl bg-white px-4 font-sans text-xs font-bold text-slate-600 shadow-sm ring-1 ring-slate-200 disabled:invisible">停止</button></div>}
                {writing.failure && <GenerationStatus generation={writing} onRetry={() => { const last = lastWrites.get(activeBook.id); if (last) void runWriting(last); }} className="font-sans" />}
            </div>

            {/* Input */}
            <div className={`short:flex short:items-end short-kb:peer-[:focus-within]/style:hidden absolute bottom-0 left-0 w-full pl-[var(--safe-left,0px)] pr-[var(--safe-right,0px)] bg-white/95 backdrop-blur-xl border-t border-slate-200 z-30 transition-transform duration-300 font-sans shadow-[0_-5px_20px_rgba(0,0,0,0.05)] pb-safe`}>
                <div className="flex gap-2 px-4 py-2 short:shrink-0 short:py-4 short:pr-0 text-xs border-b border-slate-100 short:border-b-0 overflow-x-auto no-scrollbar">
                    <button onClick={() => setGenOptions({...genOptions, write: !genOptions.write})} className={`px-3 py-1.5 rounded-full text-xs font-bold border flex items-center gap-1.5 ${genOptions.write ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-500 border-slate-200'}`}>续写正文</button>
                    <button onClick={() => setGenOptions({...genOptions, comment: !genOptions.comment})} className={`px-3 py-1.5 rounded-full text-xs font-bold border flex items-center gap-1.5 ${genOptions.comment ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-500 border-slate-200'}`}>角色吐槽</button>
                    <button onClick={() => setGenOptions({...genOptions, analyze: !genOptions.analyze})} className={`px-3 py-1.5 rounded-full text-xs font-bold border flex items-center gap-1.5 ${genOptions.analyze ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-500 border-slate-200'}`}>深度分析</button>
                </div>
                <div className="p-3 short:flex-1 short:min-w-0 flex gap-2 items-end">
                    <textarea value={inputText} onChange={e => setInputText(e.target.value)} placeholder={genOptions.write ? (inputText.trim() ? "输入剧情大纲..." : "输入指令或留空AI续写...") : "输入讨论内容..."} className="flex-1 bg-slate-100 rounded-2xl px-4 py-3 text-sm text-slate-700 outline-none resize-none max-h-32 placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-slate-200 transition-all" rows={1} style={{ minHeight: '44px' }} />
                    {canReroll && !isTyping && !inputText.trim() && <button onClick={handleReroll} className={`w-11 h-11 rounded-full flex items-center justify-center text-slate-500 bg-slate-100 hover:bg-slate-200 active:scale-95 transition-all shrink-0`}><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" /></svg></button>}
                    <button onClick={handleSend} disabled={isTyping || (!inputText.trim() && !genOptions.write)} className={`w-11 h-11 rounded-full flex items-center justify-center text-white shadow-md active:scale-95 transition-all shrink-0 ${inputText.trim() || genOptions.write ? activeTheme.button : 'bg-slate-300'}`}><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5"><path d="M3.478 2.404a.75.75 0 0 0-.926.941l2.432 7.905H13.5a.75.75 0 0 1 0 1.5H4.984l-2.432 7.905a.75.75 0 0 0 .926.94 60.519 60.519 0 0 0 18.445-8.986.75.75 0 0 0 0-1.218A60.517 60.517 0 0 0 3.478 2.404Z" /></svg></button>
                </div>
            </div>

            {/* Modals */}
            <Modal isOpen={!!menuSegment} title="段落操作" onClose={() => setMenuSegment(null)}>
                <div className="space-y-2">
                    <button
                        onClick={() => { const seg = menuSegment; setMenuSegment(null); if (seg) handleEditSegment(seg); }}
                        className="w-full py-3 rounded-2xl bg-slate-100 text-slate-700 font-bold active:scale-[0.98] transition-transform"
                    >编辑</button>
                    <button
                        onClick={() => { const seg = menuSegment; setMenuSegment(null); if (seg) void handleDeleteSegment(seg.id); }}
                        className="w-full py-3 rounded-2xl bg-red-50 text-red-600 font-bold active:scale-[0.98] transition-transform"
                    >删除</button>
                </div>
            </Modal>
            <Modal isOpen={isEditModalOpen} title="编辑段落" onClose={() => setIsEditModalOpen(false)} footer={<button onClick={saveSegmentEdit} className="w-full py-3 bg-slate-800 text-white font-bold rounded-2xl">保存</button>}>
                <textarea value={editSegmentContent} onChange={e => setEditSegmentContent(e.target.value)} className="w-full h-48 bg-slate-100 rounded-xl p-3 text-sm resize-none focus:outline-none leading-relaxed" />
            </Modal>
            <Modal isOpen={showSummaryModal} title="章节总结" onClose={() => setShowSummaryModal(false)} footer={<button onClick={confirmChapterSummary} disabled={summaryGen.running || isArchiving || !summaryContent.trim()} className="w-full py-3 bg-indigo-500 text-white font-bold rounded-2xl shadow-lg disabled:opacity-40">确认归档并开启新章</button>}>
                <GenerationStatus generation={summaryGen} onRetry={() => { void generateChapterSummary(); }} layout="inline" className="mb-2" />
                {summaryOutdated && !summaryGen.running && <p className="mb-2 text-xs text-amber-700">此总结生成后，本章已有改动。</p>}
                <textarea value={summaryContent} onChange={e => setSummaryContent(e.target.value)} readOnly={summaryGen.running} className="w-full h-64 bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm resize-none focus:outline-none leading-relaxed" placeholder="章节总结" />
                {!summaryGen.running && !summaryGen.failure && <button onClick={() => { void regenerateChapterSummary(); }} className="mt-1 min-h-[40px] px-1 text-xs font-bold text-indigo-600">{summaryContent ? '重新生成' : '生成总结'}</button>}
            </Modal>
            <Modal isOpen={showHistoryModal} title="历史章节" onClose={() => { setShowHistoryModal(false); setSelectedChapterIds(new Set()); }}>
                {historicalSummaries.length > 0 && (
                    <div className="flex items-center justify-between mb-3 px-1">
                        <button onClick={toggleSelectAllChapters} className="relative before:absolute before:-inset-y-3 before:-inset-x-1 before:content-[''] text-xs font-bold text-slate-500 hover:text-slate-800 flex items-center gap-1.5 transition-colors">
                            <span className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${allChaptersSelected ? 'bg-indigo-500 border-indigo-500 text-white' : 'border-slate-300 bg-white'}`}>{allChaptersSelected && <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3"><path fillRule="evenodd" d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z" clipRule="evenodd" /></svg>}</span>
                            {allChaptersSelected ? '取消全选' : '全选'}
                        </button>
                        <button onClick={openForwardModal} disabled={selectedChapterIds.size === 0} className="text-xs bg-indigo-500 text-white px-3 py-1.5 rounded-lg font-bold shadow-sm hover:bg-indigo-600 disabled:opacity-40 disabled:cursor-not-allowed transition-all flex items-center gap-1">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3"><path d="M3.105 2.288a.75.75 0 0 0-.826.95l1.414 4.926A1.5 1.5 0 0 0 5.135 9.25h6.115a.75.75 0 0 1 0 1.5H5.135a1.5 1.5 0 0 0-1.442 1.086l-1.414 4.926a.75.75 0 0 0 .826.95 28.897 28.897 0 0 0 15.293-7.155.75.75 0 0 0 0-1.114A28.897 28.897 0 0 0 3.105 2.288Z" /></svg>
                            转发到聊天 ({selectedChapterIds.size})
                        </button>
                    </div>
                )}
                <div className="max-h-[55vh] overflow-y-auto space-y-4 p-1">
                    {historicalSummaries.length === 0 && <div className="text-center text-slate-500 py-4 text-xs">暂无历史章节</div>}
                    {historicalSummaries.map((s, i) => {
                        const selected = selectedChapterIds.has(s.id);
                        return (
                            <div key={s.id} onClick={() => toggleSelectChapter(s.id)} className={`p-4 rounded-xl border cursor-pointer transition-colors ${selected ? 'bg-indigo-50/70 border-indigo-200' : 'bg-slate-50 border-slate-100 hover:border-slate-200'}`}>
                                <div className="flex items-center justify-between mb-2">
                                    <div className="flex items-center gap-2">
                                        <span className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${selected ? 'bg-indigo-500 border-indigo-500 text-white' : 'border-slate-300 bg-white'}`}>{selected && <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3"><path fillRule="evenodd" d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z" clipRule="evenodd" /></svg>}</span>
                                        <div className="font-bold text-sm text-slate-700">第 {i + 1} 章</div>
                                    </div>
                                    <button onClick={(e) => { e.stopPropagation(); setReadingChapterIndex(i); setShowHistoryModal(false); }} className="relative before:absolute before:-inset-2 before:content-[''] text-xs bg-indigo-50 text-indigo-600 px-2.5 py-1 rounded-lg font-bold hover:bg-indigo-100 border border-indigo-100 transition-colors">阅读原文</button>
                                </div>
                                <div className="text-xs text-slate-600 leading-relaxed whitespace-pre-wrap line-clamp-4">{s.content}</div>
                            </div>
                        );
                    })}
                </div>
            </Modal>

            {/* 转发章节：选择目标角色（默认勾上共创者，也可以分享给圈外角色） */}
            <Modal isOpen={showForwardModal} title="转发章节到聊天" onClose={() => setShowForwardModal(false)} footer={
                <button onClick={handleForwardChapters} disabled={isForwarding || forwardTargets.size === 0} className="w-full py-3 bg-indigo-500 text-white font-bold rounded-2xl shadow-lg disabled:opacity-40 flex items-center justify-center gap-2">
                    {isForwarding ? <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div> 转发中...</> : `转发 ${selectedChapterIds.size} 章给 ${forwardTargets.size} 位角色`}
                </button>
            }>
                <p className="text-xs text-slate-500 mb-3">章节归档会进入所选角色的聊天记录，之后聊天时 Ta 就"读过"这本书了。共创者已默认勾选。</p>
                <CharacterGroupFilterBar characters={characters} groups={characterGroups} value={forwardGroupId} onChange={setForwardGroupId} className="mb-3" />
                <div className="max-h-[45vh] overflow-y-auto space-y-2 p-1">
                    {filterCharactersByGroup(characters, characterGroups, forwardGroupId).map(c => {
                        const checked = forwardTargets.has(c.id);
                        const isCollab = activeBook.collaboratorIds.includes(c.id);
                        return (
                            <button key={c.id} onClick={() => setForwardTargets(prev => { const n = new Set(prev); n.has(c.id) ? n.delete(c.id) : n.add(c.id); return n; })} className={`w-full flex items-center gap-3 p-3 rounded-xl border shadow-sm active:scale-[0.98] transition-all text-left ${checked ? 'bg-indigo-50/70 border-indigo-200' : 'bg-white border-slate-100 hover:border-slate-200'}`}>
                                <TokenImg value={c.avatar} className="w-9 h-9 rounded-full object-cover" />
                                <div className="flex-1 min-w-0">
                                    <div className="font-bold text-sm text-slate-700 flex items-center gap-2">{c.name}{isCollab && <span className="text-[10px] bg-amber-50 text-amber-700 border border-amber-100 px-1.5 py-0.5 rounded-full font-bold">共创者</span>}</div>
                                </div>
                                <span className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${checked ? 'bg-indigo-500 border-indigo-500 text-white' : 'border-slate-300 bg-white'}`}>{checked && <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3"><path fillRule="evenodd" d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z" clipRule="evenodd" /></svg>}</span>
                            </button>
                        );
                    })}
                </div>
            </Modal>

            {/* Chapter Reading Mode */}
            <Modal isOpen={readingChapterIndex !== null} title={chapterContentList[readingChapterIndex ?? 0]?.title || ''} onClose={() => setReadingChapterIndex(null)}>
                <div className="max-h-[70vh] overflow-y-auto space-y-4 p-1">
                    {readingChapterIndex !== null && chapterContentList[readingChapterIndex] && (
                        <>
                            {chapterContentList[readingChapterIndex].segments.map(seg => {
                                const isUser = seg.authorId === 'user';
                                const char = !isUser ? characters.find(c => c.id === seg.authorId) : null;
                                return (
                                    <div key={seg.id} className={`${activeTheme.paper} p-5 rounded-sm leading-loose text-justify text-[15px] ${activeTheme.text} ${isUser ? 'border-l-4 border-slate-300' : ''}`}>
                                        <div className="text-[11px] font-sans font-bold uppercase tracking-wider opacity-80 mb-2 flex items-center gap-1.5">
                                            {!isUser && char && <TokenImg value={char.avatar} className="w-3 h-3 rounded-full object-cover" />}
                                            <span>{isUser ? '我' : char?.name} 执笔</span>
                                        </div>
                                        <div className="whitespace-pre-wrap font-serif">{seg.content}</div>
                                    </div>
                                );
                            })}
                            <div className="bg-indigo-50 p-4 rounded-xl border border-indigo-100 mt-4">
                                <div className="text-[11px] font-bold text-indigo-600 uppercase mb-2">章节总结</div>
                                <div className="text-xs text-indigo-700 leading-relaxed whitespace-pre-wrap">{chapterContentList[readingChapterIndex].summary}</div>
                            </div>
                            <div className="flex justify-between pt-2">
                                <button onClick={() => setReadingChapterIndex(Math.max(0, (readingChapterIndex ?? 0) - 1))} disabled={readingChapterIndex === 0} className="text-xs text-slate-600 disabled:opacity-30 px-3 py-1.5 rounded-lg hover:bg-slate-100">← 上一章</button>
                                <button onClick={() => setReadingChapterIndex(Math.min(chapterContentList.length - 1, (readingChapterIndex ?? 0) + 1))} disabled={readingChapterIndex === chapterContentList.length - 1} className="text-xs text-slate-600 disabled:opacity-30 px-3 py-1.5 rounded-lg hover:bg-slate-100">下一章 →</button>
                            </div>
                        </>
                    )}
                </div>
            </Modal>
        </div>
    );
};

export default NovelWriter;
