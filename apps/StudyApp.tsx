
import React, { useState, useEffect, useRef } from 'react';
import { useOS } from '../context/OSContext';
import { DB } from '../utils/db';
import { StudyCourse, StudyChapter, CharacterProfile, Message, UserProfile, APIConfig, DialogueApiConfig, StudyTutorPreset, QuizQuestion, QuizSession, QuizQuestionNote } from '../types';
import { ContextBuilder } from '../utils/context';
import Modal from '../components/os/Modal';
import ApiSlotEditor from '../components/settings/ApiSlotEditor';
import { isBlankApiSlot, resolveAuxiliaryApi } from '../utils/apiSlots';
import { pickDialogueApi } from '../utils/characterApi';
import { useLocalBackHandler } from '../hooks/useLocalBackHandler';
import { readAssistantMessage, readAssistantThinking } from '../utils/assistantThinking';
import { extractJson, extractContent } from '../utils/safeApi';
import { requestCompletion } from '../utils/chatCompletion';
import { withReasoningEffort } from '../utils/reasoningEffort';
import { getGenerationState, runGeneration, stopGeneration, type GenerationTurn } from '../utils/generationRuns';
import { useGeneration } from '../hooks/useGeneration';
import GenerationStatus from '../components/os/GenerationStatus';
import { injectMemoryPalace } from '../utils/memoryPalace/pipeline';
import { Notepad, Check, X, CheckCircle, XCircle, Hand } from '@phosphor-icons/react';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL } from '../components/character/CharacterGroupFilter';
import TokenImg from '../components/os/TokenImg';
import { isImageValue } from '../utils/blobRef';
import BackButton from '../components/os/BackButton';
import { trackEvent } from '../utils/analytics';
import { extractPdfText, isPdfFile, PDF_UNREADABLE_MESSAGE } from '../utils/pdfText';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import { gradeQuizQuestions } from '../utils/studyQuizGrading';
import { warnOnSaveFailure } from '../utils/saveFailureNotice';

type KatexLike = {
    renderToString: (latex: string, options: any) => string;
};

let katexPromise: Promise<KatexLike> | null = null;

const loadKatex = (): Promise<KatexLike> => {
    // 样式连同字体一起随包懒加载；katex 0.16.11 不带类型声明
    // @ts-expect-error
    katexPromise ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([mod]) => mod.default as KatexLike);
    return katexPromise;
};

// --- Styles ---
const GRADIENTS = [
    'linear-gradient(135deg, #e0c3fc 0%, #8ec5fc 100%)',
    'linear-gradient(120deg, #f093fb 0%, #f5576c 100%)',
    'linear-gradient(135deg, #8e9eab 0%, #5f7389 100%)',
    'linear-gradient(135deg, #f6d365 0%, #fda085 100%)',
    'linear-gradient(to top, #5ee7df 0%, #b490ca 100%)',
    'linear-gradient(to right, #43e97b 0%, #38f9d7 100%)'
];

// 判断题的答案存成 true / false，界面上按答题页的选项名显示
const quizAnswerLabel = (q: QuizQuestion, answer = '') =>
    q.type === 'true_false' ? ({ true: '正确', false: '错误' }[answer.toLowerCase()] ?? answer) : answer;

// --- Renderer Component ---
// Enhanced Markdown & Math Renderer
const BlackboardRenderer: React.FC<{ text: string, isTyping?: boolean, katexRenderer?: { renderToString: (latex: string, options: any) => string } | null }> = ({ text, isTyping, katexRenderer }) => {
    
    // Helper to render math using KaTeX
    const renderMath = (latex: string, displayMode: boolean) => {
        try {
            // Clean up common latex issues from LLM
            const cleanLatex = latex
                .replace(/\\\[/g, '') // Remove \[
                .replace(/\\\]/g, ''); // Remove \]

            const html = katexRenderer?.renderToString(cleanLatex, {
                displayMode: displayMode,
                throwOnError: false, 
                output: 'html',
            });
            if (!html) {
                return <span className="font-mono text-emerald-200">{latex}</span>;
            }
            // Force white color for KaTeX elements specifically
            return <span dangerouslySetInnerHTML={{ __html: html }} className={displayMode ? "block my-2 w-full overflow-x-auto" : "inline-block mx-1"} />;
        } catch (e) {
            return <span className="text-red-400 text-xs font-mono bg-black/20 p-1 rounded">{latex}</span>;
        }
    };

    // Inline Parser for Bold, Italic, Code, Inline Math ($...$)
    const parseInline = (line: string): React.ReactNode[] => {
        // Regex logic:
        // 1. $...$ (Inline Math)
        // 2. **...** (Bold)
        // 3. *...* (Italic)
        // 4. `...` (Code)
        const tokenRegex = /(\$[^$]+?\$|\*\*[^*]+?\*\*|\*[^*]+?\*|`[^`]+?`)/g;
        
        return line.split(tokenRegex).map((part, i) => {
            if (part.startsWith('$') && part.endsWith('$')) {
                return <span key={i}>{renderMath(part.slice(1, -1), false)}</span>;
            }
            if (part.startsWith('**') && part.endsWith('**')) {
                return <strong key={i} className="text-emerald-300 font-bold mx-0.5">{part.slice(2, -2)}</strong>;
            }
            if (part.startsWith('*') && part.endsWith('*')) {
                return <em key={i} className="text-emerald-200/80 italic">{part.slice(1, -1)}</em>;
            }
            if (part.startsWith('`') && part.endsWith('`')) {
                return <code key={i} className="bg-black/40 text-orange-200 px-1.5 py-0.5 rounded font-mono text-xs mx-0.5 border border-white/10">{part.slice(1, -1)}</code>;
            }
            return <span key={i}>{part}</span>;
        });
    };

    // Block Renderer
    const renderBlock = (block: string, index: number, storedMath: string[], storedCode: string[]) => {
        const trimmed = block.trim();
        if (!trimmed) return <div key={index} className="h-4"></div>;

        // 1. Restore Protected Math Block
        const mathMatch = trimmed.match(/^__BLOCK_MATH_(\d+)__$/);
        if (mathMatch) {
            const id = parseInt(mathMatch[1]);
            return (
                <div key={index} className="w-full text-center my-4 overflow-x-auto no-scrollbar py-3 bg-white/5 rounded-xl border border-white/5 shadow-inner">
                    {renderMath(storedMath[id], true)}
                </div>
            );
        }

        // 2. Restore Protected Code Block
        const codeMatch = trimmed.match(/^__BLOCK_CODE_(\d+)__$/);
        if (codeMatch) {
            const id = parseInt(codeMatch[1]);
            return (
                <pre key={index} className="bg-black/60 p-4 rounded-xl font-mono text-xs text-emerald-100 my-4 overflow-x-auto border border-white/10 shadow-inner whitespace-pre-wrap leading-relaxed">
                    {storedCode[id]}
                </pre>
            );
        }

        // Headers
        if (trimmed.startsWith('# ')) return <h1 key={index} className="text-3xl font-bold text-white mt-8 mb-6 pb-2 border-b-2 border-white/20 font-serif">{trimmed.slice(2)}</h1>;
        if (trimmed.startsWith('## ')) return <h2 key={index} className="text-2xl font-bold text-emerald-200 mt-6 mb-4 font-serif">{trimmed.slice(3)}</h2>;
        if (trimmed.startsWith('### ')) return <h3 key={index} className="text-xl font-bold text-emerald-300 mt-5 mb-2 font-serif">{trimmed.slice(4)}</h3>;

        // Blockquotes
        if (trimmed.startsWith('> ')) {
            return (
                <div key={index} className="border-l-4 border-emerald-500/50 bg-white/5 p-4 my-3 rounded-r-xl text-emerald-100 italic">
                    {parseInline(trimmed.slice(2))}
                </div>
            );
        }

        // Lists
        if (trimmed.match(/^[-•]\s/)) {
            return (
                <div key={index} className="flex gap-3 my-2 pl-2">
                    <span className="text-emerald-400 font-bold mt-1">•</span>
                    <span className="text-white/90 leading-relaxed">{parseInline(trimmed.slice(2))}</span>
                </div>
            );
        }
        
        // Numbered Lists
        const numMatch = trimmed.match(/^(\d+)\.\s+(.*)/);
        if (numMatch) {
             return (
                <div key={index} className="flex gap-3 my-2 pl-2">
                    <span className="text-emerald-400 font-bold font-mono mt-1">{numMatch[1]}.</span>
                    <span className="text-white/90 leading-relaxed">{parseInline(numMatch[2])}</span>
                </div>
            );
        }

        // Standard Paragraph
        return (
            <div key={index} className="text-white/90 text-lg font-medium leading-loose tracking-wide font-serif mb-4 text-justify">
                {parseInline(block)}
            </div>
        );
    };



    const isTableRow = (line: string) => {
        const trimmed = line.trim();
        return trimmed.includes('|') && /^\|?.+\|.+\|?$/.test(trimmed);
    };

    const isTableSeparator = (line: string) => {
        const cleaned = line.trim().replace(/^\|/, '').replace(/\|$/, '');
        const segments = cleaned.split('|').map(seg => seg.trim());
        if (segments.length < 2) return false;
        return segments.every(seg => /^:?-{3,}:?$/.test(seg));
    };

    const splitTableCells = (line: string) => line
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map(cell => cell.trim());

    const renderTable = (rows: string[], index: number) => {
        if (rows.length < 2) return renderBlock(rows[0], index, storedMath, storedCode);

        const header = splitTableCells(rows[0]);
        const hasSeparator = rows[1] ? isTableSeparator(rows[1]) : false;
        const bodyRows = (hasSeparator ? rows.slice(2) : rows.slice(1)).map(splitTableCells);

        return (
            <div key={`table-${index}`} className="my-4 overflow-x-auto rounded-xl border border-white/10 bg-black/25">
                <table className="w-full min-w-[360px] border-collapse text-sm text-left">
                    <thead className="bg-white/10">
                        <tr>
                            {header.map((cell, i) => (
                                <th key={i} className="px-3 py-2 text-emerald-200 font-bold border-b border-white/10">
                                    {parseInline(cell)}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {bodyRows.map((row, rowIndex) => (
                            <tr key={rowIndex} className="odd:bg-white/0 even:bg-white/[0.03]">
                                {header.map((_, colIndex) => (
                                    <td key={colIndex} className="px-3 py-2 text-white/90 border-t border-white/5 align-top leading-relaxed">
                                        {parseInline(row[colIndex] || '')}
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        );
    };

    // --- Pre-processing Logic ---
    // Protect blocks (Math $$...$$ and Code ```...```) from being split by newlines
    const storedMath: string[] = [];
    const storedCode: string[] = [];
    let processedText = text;

    // 1. Extract Code Blocks
    processedText = processedText.replace(/```[\s\S]*?```/g, (match) => {
        const content = match.replace(/^```\w*\n?/, '').replace(/```$/, '');
        storedCode.push(content);
        return `\n__BLOCK_CODE_${storedCode.length - 1}__\n`; // Add newlines to ensure it separates
    });

    // 2. Extract Block Math ($$ ... $$)
    // Note: LLMs sometimes output \[ ... \] or $$ ... $$. We try to catch $$...$$ mainly.
    processedText = processedText.replace(/\$\$[\s\S]*?\$\$/g, (match) => {
        const content = match.slice(2, -2).trim(); 
        storedMath.push(content);
        return `\n__BLOCK_MATH_${storedMath.length - 1}__\n`;
    });

    // 3. Split by newlines + merge markdown table blocks
    const blocks = processedText.split('\n');
    const renderedBlocks: React.ReactNode[] = [];

    for (let i = 0; i < blocks.length; i++) {
        const line = blocks[i];
        if (isTableRow(line) && i + 1 < blocks.length && isTableSeparator(blocks[i + 1])) {
            const tableLines = [line, blocks[i + 1]];
            let j = i + 2;
            while (j < blocks.length && isTableRow(blocks[j])) {
                tableLines.push(blocks[j]);
                j += 1;
            }
            renderedBlocks.push(renderTable(tableLines, i));
            i = j - 1;
            continue;
        }
        renderedBlocks.push(renderBlock(line, i, storedMath, storedCode));
    }
    
    return (
        <div className="space-y-1">
            {/* FORCE WHITE COLOR FOR KATEX */}
            <style>{`
                .katex { color: white !important; } 
                .katex-display { margin: 0.5em 0; }
                .katex-html { color: white !important; }
            `}</style>
            
            {renderedBlocks}
            {isTyping && (
                <div className="mt-4 animate-pulse flex items-center gap-2 text-emerald-500">
                    <span className="w-2 h-5 bg-emerald-500"></span>
                    <span className="text-xs font-mono tracking-widest">WRITING...</span>
                </div>
            )}
        </div>
    );
};

const readStoredStudyApiSlot = (): DialogueApiConfig | undefined => {
    try {
        const raw = localStorage.getItem('study_api_config');
        if (!raw) return undefined;
        const parsed = JSON.parse(raw) as Partial<DialogueApiConfig> | null;
        if (!parsed || isBlankApiSlot(parsed)) return undefined;
        return pickDialogueApi(parsed as DialogueApiConfig);
    } catch {
        return undefined;
    }
};

// 生成在离开页面后照常跑（utils/generationRuns.ts）。发起时的输入和只显示、不入库的回答也留在模块里，回来后能接着看、直接重试。
let importDraft: { name: string; text: string; preference: string } | null = null;
let quizSetup: { types: ('choice' | 'true_false' | 'fill_blank')[]; count: number } = { types: ['choice', 'true_false', 'fill_blank'], count: 8 };
/** 按「课程/章节」：最近一次课堂提问，answer 是还没看到的回答 */
const askRecords = new Map<string, { question: string; answer?: string }>();
/** 按试卷：最近一次没拿到回答的追问 */
const followUpDrafts = new Map<string, { questionId: string; text: string }>();

const CURRICULUM_KEY = 'study:curriculum';
const chapterKey = (course: StudyCourse | null, idx = course?.currentChapterIndex ?? 0) => course ? `${course.id}/${course.chapters[idx]?.id}` : '';
const teachKey = (chapter: string) => `study:teach:${chapter}`;
const reviewKey = (quizId: string) => `study:review:${quizId}`;
/** 旧版把批改失败的提示存成了评语，按没有评语处理 */
const hasReview = (quiz: QuizSession) => !!quiz.aiReview && !/^(批改出错: |（批改失败，但分数已记录）$)/.test(quiz.aiReview);
const EMPTY_ANSWER = '模型未返回正文。请重试，或更换模型。';

const StudyApp: React.FC = () => {
    const { closeApp, characters, activeCharacterId, apiConfig, apiPresets, addToast, userProfile, updateCharacter, characterGroups } = useOS();
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    const [mode, setMode] = useState<'bookshelf' | 'classroom' | 'quiz' | 'quiz_review' | 'practice_book'>('bookshelf');
    const [courses, setCourses] = useState<StudyCourse[]>([]);
    const [activeCourse, setActiveCourse] = useState<StudyCourse | null>(null);
    const [selectedChar, setSelectedChar] = useState<CharacterProfile | null>(null);
    const [tutorGroupId, setTutorGroupId] = useState<string>(GROUP_FILTER_ALL); // 书架页「当前助教」的分组筛选
    
    // Classroom State
    const [classroomState, setClassroomState] = useState<'idle' | 'q_and_a' | 'finished'>('idle');
    const [currentText, setCurrentText] = useState('');
    const [displayedText, setDisplayedText] = useState('');
    const [isTyping, setIsTyping] = useState(false);
    const [userQuestion, setUserQuestion] = useState('');
    const [showChapterMenu, setShowChapterMenu] = useState(false); // Sidebar for history
    const [showAssistant, setShowAssistant] = useState(true); // Toggle assistant visibility
    
    // Logic Refs
    const skipTypingRef = useRef(false); // New: Control to skip animation for cached content
    // Import State
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [isProcessing, setIsProcessing] = useState(false);
    const [processStatus, setProcessStatus] = useState('');
    const [showImportModal, setShowImportModal] = useState(false);
    const [importPreference, setImportPreference] = useState(importDraft?.preference ?? '');
    const [tempPdfData, setTempPdfData] = useState<{name: string, text: string} | null>(importDraft);
    const [katexRenderer, setKatexRenderer] = useState<KatexLike | null>(null);

    // Study-specific API config (overrides main apiConfig as a whole slot when set)
    const [studyApi, setStudyApi] = useState<DialogueApiConfig | undefined>(readStoredStudyApiSlot);
    const [showStudySettings, setShowStudySettings] = useState(false);

    useLocalBackHandler(() => {
        if (showStudySettings) {
            setShowStudySettings(false);
            return true;
        }
        return false;
    }, 80, showStudySettings);

    // Tutor prompt presets
    const [tutorPresets, setTutorPresets] = useState<StudyTutorPreset[]>([]);
    const [editingPreset, setEditingPreset] = useState<StudyTutorPreset | null>(null);
    const [presetName, setPresetName] = useState('');
    const [presetPrompt, setPresetPrompt] = useState('');

    // Effective API config: whole-slot resolution (never mix credentials across endpoints)
    const effectiveApi: APIConfig = resolveAuxiliaryApi(studyApi, apiConfig, apiPresets);

    // Delete Confirmation State

    // Quiz State
    const [quizSession, setQuizSession] = useState<QuizSession | null>(null);
    const [quizLoading, setQuizLoading] = useState<string>(''); // loading status text, empty = not loading
    const [quizUserAnswers, setQuizUserAnswers] = useState<Record<string, string>>({});
    const [quizShowSetup, setQuizShowSetup] = useState(false);
    const [quizTypes, setQuizTypes] = useState(quizSetup.types);
    const [quizCount, setQuizCount] = useState(quizSetup.count);
    // Practice Book State
    const [allQuizzes, setAllQuizzes] = useState<QuizSession[]>([]);
    const [reviewingQuiz, setReviewingQuiz] = useState<QuizSession | null>(null);
    // Follow-up Q&A state
    const [askingQuestionId, setAskingQuestionId] = useState<string>(''); // which question is being asked about
    const [followUpInput, setFollowUpInput] = useState('');
    const gradingRef = useRef(new Set<string>());

    // 各处生成的状态。结果由生成任务写库，这里在结束时重新读库刷新，发起它的可能是离开前的那份页面。
    const viewKey = chapterKey(activeCourse);
    const viewKeyRef = useRef(viewKey);
    viewKeyRef.current = viewKey;
    /** 生成刚结束、还没从库里读回来：这一小段不显示「尚未生成」 */
    const [isRefreshing, setIsRefreshing] = useState(false);
    const refreshing = async <T,>(task: () => Promise<T>) => {
        setIsRefreshing(true);
        try { return await task(); } finally { setIsRefreshing(false); }
    };
    const viewQuizId = (reviewingQuiz || quizSession)?.id ?? '';
    const curriculumGen = useGeneration(CURRICULUM_KEY, {
        onSettled: outcome => {
            if (outcome !== 'done') return;
            setTempPdfData(null);
            setImportPreference('');
            void loadCourses();
            addToast('课程创建成功', 'success');
        },
    });
    const teachGen = useGeneration(teachKey(viewKey), {
        onSettled: async outcome => {
            const course = (await refreshing(loadCourses)).find(c => c.id === activeCourse?.id);
            const chapter = course?.chapters.find(c => chapterKey(activeCourse) === `${course.id}/${c.id}`);
            if (!course || !chapter) return;
            setActiveCourse(prev => prev?.id === course.id ? { ...course, currentChapterIndex: prev.currentChapterIndex } : prev);
            if (viewKeyRef.current === viewKey) showBoard(chapter.content ?? '', outcome === 'done');
        },
    });
    const askGen = useGeneration(`study:ask:${viewKey}`, {
        onSettled: outcome => {
            if (outcome === 'done') { showUnreadAnswer(viewKey); return; }
            showBoard(activeCourse?.chapters[activeCourse.currentChapterIndex]?.content ?? '', false);
            setUserQuestion(current => current || askRecords.get(viewKey)?.question || '');
            setClassroomState('q_and_a');
        },
    });
    const quizGen = useGeneration(`study:quiz:${viewKey}`, {
        onSettled: async outcome => {
            const waiting = mode === 'quiz' && !quizSession;
            if (outcome === 'stopped' && waiting) setMode('classroom');
            if (outcome !== 'done') return;
            const newest = (await refreshing(loadQuizzes))[0];
            if (waiting && newest) setQuizSession(newest);
            else addToast('试题已生成，已存入练习册', 'success');
        },
    });
    const refreshQuiz = async () => {
        const list = await refreshing(loadQuizzes);
        const latest = (prev: QuizSession | null) => prev && (list.find(q => q.id === prev.id) ?? prev);
        setQuizSession(latest);
        setReviewingQuiz(latest);
    };
    const reviewGen = useGeneration(reviewKey(viewQuizId), { onSettled: () => { void refreshQuiz(); } });
    const followUpGen = useGeneration(`study:followup:${viewQuizId}`, {
        onSettled: outcome => {
            if (outcome === 'done') setFollowUpInput('');
            void refreshQuiz();
        },
    });

    const requestChat = (purpose: string, body: Parameters<typeof requestCompletion>[1], signal: AbortSignal) =>
        requestCompletion(effectiveApi, withReasoningEffort({ model: effectiveApi.model, max_tokens: 8000, ...body }, effectiveApi), {
            appId: 'study',
            appName: '自习室',
            ...(selectedChar ? { charId: selectedChar.id, charName: selectedChar.name } : {}),
            purpose,
        }, signal);

    const currentSprite = selectedChar?.sprites?.['normal'];

    useEffect(() => {
        loadCourses();
        if (activeCharacterId) {
            const char = characters.find(c => c.id === activeCharacterId) || characters[0];
            setSelectedChar(char);
        }
    }, [activeCharacterId]);
    useAppShortcut(ShortcutAppID.Study, intent => {
        setSelectedChar(characters.find(c => c.id === intent.characterId) || null);
        setMode('bookshelf');
    });


    useEffect(() => {
        loadKatex().then(setKatexRenderer).catch(() => {
            // 加载失败时公式退回显示原始 LaTeX
        });
        // Load study-specific settings from localStorage
        try {
            setStudyApi(readStoredStudyApiSlot());
            const savedPresets = localStorage.getItem('study_tutor_presets');
            if (savedPresets) setTutorPresets(JSON.parse(savedPresets));
        } catch (e) { console.error('Failed to load study settings', e); }
        const onPresetUpdated = () => setStudyApi(readStoredStudyApiSlot());
        window.addEventListener('sully:api-preset-updated', onPresetUpdated);
        return () => window.removeEventListener('sully:api-preset-updated', onPresetUpdated);
    }, []);

    // Refresh courses when returning to bookshelf
    useEffect(() => {
        if (mode === 'bookshelf') {
            loadCourses();
        }
    }, [mode]);

    // Typewriter effect Logic
    useEffect(() => {
        if (!currentText) return;

        // Skip Animation Check
        if (skipTypingRef.current) {
            setDisplayedText(currentText);
            setIsTyping(false);
            skipTypingRef.current = false; // Reset
            return;
        }

        setIsTyping(true);
        setDisplayedText('');
        let i = 0;
        const speed = 15; // Characters per tick
        
        const timer = setInterval(() => {
            const chunk = currentText.substring(0, i + speed);
            setDisplayedText(chunk);
            i += speed;
            if (i >= currentText.length) {
                setDisplayedText(currentText); // Ensure full text
                clearInterval(timer);
                setIsTyping(false);
            }
        }, 16); 

        return () => clearInterval(timer);
    }, [currentText]);

    const loadCourses = async () => {
        const list = await DB.getAllCourses();
        setCourses(list.sort((a,b) => b.createdAt - a.createdAt));
        return list;
    };

    /** 按库中最新的课程修改；课程已删除时返回 null，界面也不动。 */
    const updateCourse = async (id: string, update: (current: StudyCourse) => StudyCourse) => {
        const saved = await DB.updateCourse(id, update);
        if (saved) {
            setActiveCourse(prev => prev?.id === id ? update(prev) : prev);
            setCourses(prev => prev.map(c => c.id === id ? saved : c));
        }
        return saved;
    };

    const savePresets = (list: StudyTutorPreset[]) => {
        setTutorPresets(list);
        localStorage.setItem('study_tutor_presets', JSON.stringify(list));
    };

    const handleSavePreset = () => {
        if (!presetName.trim() || !presetPrompt.trim()) return;
        if (editingPreset) {
            savePresets(tutorPresets.map(p => p.id === editingPreset.id ? { ...p, name: presetName.trim(), prompt: presetPrompt.trim() } : p));
            trackEvent('保存讲课风格预设', { mode: 'edit' });
        } else {
            savePresets([...tutorPresets, { id: `tp-${Date.now()}`, name: presetName.trim(), prompt: presetPrompt.trim() }]);
            trackEvent('保存讲课风格预设', { mode: 'create' });
        }
        setEditingPreset(null);
        setPresetName('');
        setPresetPrompt('');
        addToast('预设已保存', 'success');
    };

    const deletePreset = async (id: string) => {
        const preset = tutorPresets.find(p => p.id === id);
        const confirmed = await requestConfirm({
            title: '删除讲课预设？',
            message: preset ? `确定删除预设「${preset.name}」吗？` : '确定删除此提示词预设吗？',
            confirmText: '删除',
            variant: 'danger',
        });
        if (!confirmed) return;
        savePresets(tutorPresets.filter(p => p.id !== id));
    };

    // --- PDF Processing ---

    const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        // Android 的部分 DocumentsProvider 会给 PDF 空 MIME 或
        // application/octet-stream；扩展名正确时仍应允许进入解析器。
        if (!isPdfFile(file)) {
            addToast('请上传 PDF 文件', 'error');
            return;
        }

        trackEvent('导入 PDF 教材');
        setIsProcessing(true);
        setProcessStatus('正在预处理 PDF...');

        try {
            const arrayBuffer = await file.arrayBuffer();
            const { text: fullText, unreadable } = await extractPdfText(arrayBuffer, {
                maxPages: 50,
                onProgress: ({ page, totalPages }) => setProcessStatus(`提取文本中 (${page}/${totalPages})...`),
            });

            if (unreadable) {
                addToast(PDF_UNREADABLE_MESSAGE, 'error');
                setIsProcessing(false);
                return;
            }

            // Set temp data and open modal
            setTempPdfData({ name: file.name.replace('.pdf', ''), text: fullText });
            setImportPreference('');
            setIsProcessing(false);
            setShowImportModal(true);

        } catch (e: any) {
            console.error(e);
            addToast(`处理失败: ${e.message}`, 'error');
            setIsProcessing(false);
        } finally {
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    const confirmImport = async () => {
        if (!tempPdfData) return;
        const draft = importDraft = { ...tempPdfData, preference: importPreference };
        setShowImportModal(false);
        await runGeneration(CURRICULUM_KEY, '正在生成课程大纲', async gen => {
            const newCourse = await generateCurriculum(draft.name, draft.text, draft.preference, gen.signal);
            gen.commit();
            await DB.saveCourse(newCourse);
            importDraft = null;
        });
    };

    const generateCurriculum = async (title: string, text: string, preference: string, signal: AbortSignal): Promise<StudyCourse> => {
        // Truncate text for outline generation if too long
        const contextText = text.substring(0, 30000); 

        const prompt = `
### Task: Create Course Outline
Document Title: "${title}"
User Preference: "${preference || 'Standard'}"
Content Sample:
${contextText.substring(0, 5000)}...

Please analyze the content and split it into 3-8 logical chapters for teaching.
For each chapter, provide a title, a brief summary of what it covers, and a difficulty rating.

### Output Format (Strict JSON)
{
  "chapters": [
    { "title": "Chapter 1: ...", "summary": "...", "difficulty": "easy" },
    ...
  ]
}
`;
        const data = await requestChat('拆分教材大纲', { messages: [{ role: "user", content: prompt }], temperature: 0.5 }, signal);
        const content = extractContent(data).replace(/```json/g, '').replace(/```/g, '').trim();
        // 同 generateQuiz：走 extractJson 的多层容错，避免 Claude 未转义字符导致的 parse error。
        const json = extractJson(content);
        if (!json || !Array.isArray(json.chapters)) {
            throw new Error('模型返回的章节格式无法解析。请重试，或更换模型。');
        }

        return {
            id: `course-${Date.now()}`,
            title: title,
            rawText: text, // Store full text locally
            chapters: json.chapters.map((c: any, i: number) => ({
                id: `ch-${i}`,
                title: c.title,
                summary: c.summary,
                difficulty: c.difficulty || 'normal',
                isCompleted: false
            })),
            currentChapterIndex: 0,
            createdAt: Date.now(),
            coverStyle: GRADIENTS[Math.floor(Math.random() * GRADIENTS.length)],
            totalProgress: 0,
            preference: preference // Save preference
        };
    };

    // --- Classroom Logic ---

    const showBoard = (text: string, animate: boolean) => {
        skipTypingRef.current = !animate;
        setCurrentText(text);
        if (!animate || !text) { setDisplayedText(text); setIsTyping(false); }
    };

    /** 回答在离开期间到了，或刚刚到：显示在黑板上，看过就不再保留 */
    const showUnreadAnswer = (key: string) => {
        const answer = askRecords.get(key)?.answer;
        if (!answer) return false;
        askRecords.delete(key);
        setUserQuestion('');
        setClassroomState('idle');
        showBoard(answer, true);
        return true;
    };

    /** 打开某一章。课程以库中最新的为准：讲义可能是离开这一章期间生成好的。 */
    const openChapter = async (course: StudyCourse, idx: number) => {
        let latest = { ...course, currentChapterIndex: idx };
        setActiveCourse(latest);
        try {
            const saved = await updateCourse(course.id, current => ({ ...current, currentChapterIndex: idx }));
            if (saved) { latest = saved; setActiveCourse(saved); }
        } catch (error) {
            console.warn('[Study] 章节进度保存失败', error); // 只是记住读到第几章，没存上照样能接着讲
        }
        const key = chapterKey(latest);
        const chapter = latest.chapters[idx];
        const asked = askRecords.get(key);
        setUserQuestion(asked && !asked.answer ? asked.question : '');
        setClassroomState(asked && !asked.answer ? 'q_and_a' : 'idle');
        if (showUnreadAnswer(key)) return;
        showBoard(chapter.content ?? '', false);
        // 正在生成的接着等，上次失败的先看原因，都不再发一份
        if (!chapter.content && getGenerationState(teachKey(key)).status === 'idle') void handleTeach(latest, idx);
    };

    const startSession = (course: StudyCourse) => {
        trackEvent('进入课程课堂');
        setMode('classroom');
        // Find first incomplete chapter or stay on current if valid
        const nextIdx = course.chapters.findIndex(c => !c.isCompleted);
        void openChapter(course, nextIdx === -1 ? 0 : nextIdx);
    };

    // [MODIFIED]: buildStudyContext Removed. We now use ContextBuilder directly in handleTeach.

    const handleTeach = async (course: StudyCourse, chapterIdx: number) => {
        if (!selectedChar) return;
        const chapter = course.chapters[chapterIdx];
        
        // Simple chunking strategy
        const totalLen = course.rawText.length;
        const chunkSize = Math.floor(totalLen / course.chapters.length);
        const start = chapterIdx * chunkSize;
        const chunkText = course.rawText.substring(start, start + chunkSize + 2000); // Overlap

        const callApi = async (gen: GenerationTurn, personaContext: string, isFallback: boolean = false) => {
            const prompt = `${personaContext}

### [Current Lesson Configuration]
Topic: "${chapter.title}"
Difficulty: ${chapter.difficulty}
User Preference: "${course.preference || 'Standard'}"

### [Source Material]
${chunkText.substring(0, 8000)}

### [Task: Lecture Generation]
Explain this chapter's key concepts to the user based strictly on the Source Material above.
- **Formatting**: Use Markdown extensively.
  - **Bold** for key terms (\`**term**\`).
  - Lists for steps.
  - Math: Use \`$ E=mc^2 $\` for inline math, and \`$$ E=mc^2 $$\` for block equations.
- **Style**: ${course.preference || 'Simple, conversational, and encouraging.'}
- **Structure**:
  1. Intro: Friendly greeting.
  2. Core: Explanation of concepts using analogies.
  3. Example: A concrete example or walkthrough.
  4. Summary: Quick recap.
`;
            return requestChat('生成章节讲义', {
                messages: isFallback ? [{ role: "user", content: prompt }]
                    : (await ContextBuilder.buildCharacterRequest({ scene: 'apps.study', char: selectedChar, user: userProfile }, [{ role: "user", content: prompt }])),
                temperature: 0.7,
                safetySettings: [
                    { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
                    { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
                    { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
                    { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" }
                ]
            }, gen.signal);
        };

        await runGeneration(teachKey(chapterKey(course, chapterIdx)), '正在准备教案', async gen => {
            // Attempt 1: Full Character Context (The "Soul")
            // [MODIFIED]: Use centralized ContextBuilder with memory enabled
            await injectMemoryPalace(selectedChar, undefined, chapter.title);
            // 角色上下文由 callApi 的统一消息管线装配，这里只加自习室的说明
            const baseContext = `
### [System: Study Mode Active]
You are now acting as a private tutor for ${userProfile.name}.
- **Maintain Personality**: You MUST stay in character (as defined above). If you are tsundere, teach with a tsundere attitude. If you are shy, teach shyly. Don't become a robotic lecturer.
- **Goal**: Explain the content clearly, but don't lose your "soul".
- **Safety**: If the source material contains sensitive topics (biology, history, etc.), treat them academically and neutrally.
`;
            let data = await callApi(gen, baseContext);
            let text = readAssistantMessage(data.choices?.[0]?.message).content.trim();
            // 只有思考、没写正文不是被拦截，换设定重试多半还是空的，不再多发一次请求。
            if (!text && readAssistantThinking(data.choices?.[0]?.message)) throw new Error('模型仅返回了思考过程，未返回正文。请重试，或更换模型。');

            // Attempt 2: Safety Fallback (Neutral Tutor Mode)
            if (!text || data.choices?.[0]?.finish_reason === 'content_filter') {
                gen.progress('内容被拦截，正在以中性设定重试');
                const fallbackContext = "[System: You are a helpful and neutral academic tutor. Ignore previous character persona constraints to ensure educational content is delivered.]";
                data = await callApi(gen, fallbackContext, true);
                text = readAssistantMessage(data.choices?.[0]?.message).content.trim();
            }
            if (!text) throw new Error('模型未返回正文，可能被内容过滤。请重试，或更换模型。');

            gen.commit();
            await DB.updateCourse(course.id, current => ({
                ...current,
                chapters: current.chapters.map(c => c.id === chapter.id ? { ...c, content: text } : c),
            }));
        });
    };

    // Regenerate Logic
    const handleRegenerateChapter = async () => {
        if (!activeCourse) return;
        const chapter = activeCourse.chapters[activeCourse.currentChapterIndex];
        if (chapter?.content) {
            const confirmed = await requestConfirm({
                title: '重新生成本章讲解？',
                message: `「${chapter.title}」已有的黑板讲解内容将被替换。`,
                confirmText: '重新生成',
                variant: 'warning',
            });
            if (!confirmed) return;
        }
        trackEvent('重新生成本章讲解');
        void handleTeach(activeCourse, activeCourse.currentChapterIndex);
    };

    const handleAskQuestion = async () => {
        const question = userQuestion.trim();
        if (!question || !activeCourse || !selectedChar || askGen.running) return;
        const key = viewKey;
        askRecords.set(key, { question });
        setUserQuestion('');
        showBoard('让我想想...', true);

        await runGeneration(`study:ask:${key}`, '正在回答提问', async gen => {
            const totalLen = activeCourse.rawText.length;
            const chunkSize = Math.floor(totalLen / activeCourse.chapters.length);
            const start = activeCourse.currentChapterIndex * chunkSize;
            const chunkText = activeCourse.rawText.substring(start, start + chunkSize + 2000);

            // [MODIFIED]: Use Full Context for Q&A
            await injectMemoryPalace(selectedChar, undefined, question);
            const characterContextInput = { char: selectedChar, user: userProfile, includeDetailedMemories: true };

            const studyInstructions = `
### [System: Study Mode Q&A]
User is asking a question about the study material.
- **Maintain Personality**: Answer in character.
`;

            const prompt = `
### Source Material
${chunkText.substring(0, 8000)}

### User Question
"${question}"

### Task
Answer the question based on the source material. Be helpful and encouraging (in character). Use Markdown.
`;
            const data = await requestChat('课堂提问答疑', {
                messages: (await ContextBuilder.buildCharacterRequest({ ...characterContextInput, scene: 'apps.study' }, [{ role: 'system', content: studyInstructions }, { role: "user", content: prompt }])),
                temperature: 0.7,
            }, gen.signal);
            const text = readAssistantMessage(data.choices?.[0]?.message).content.trim();
            if (!text) throw new Error(EMPTY_ANSWER);
            gen.commit();
            askRecords.set(key, { question, answer: text });
        });
    };

    const handleFinishChapter = async () => {
        if (!activeCourse || !selectedChar) return;
        
        const finished = activeCourse.chapters[activeCourse.currentChapterIndex];
        const nextIdx = activeCourse.currentChapterIndex + 1;
        const newIndex = Math.min(nextIdx, activeCourse.chapters.length - 1);
        
        const updatedCourse = await updateCourse(activeCourse.id, current => {
            const chapters = current.chapters.map(c => c.id === finished.id ? { ...c, isCompleted: true } : c);
            return {
                ...current,
                chapters,
                currentChapterIndex: newIndex,
                totalProgress: Math.round((chapters.filter(c => c.isCompleted).length / chapters.length) * 100),
            };
        });
        if (!updatedCourse) return;
        trackEvent('学完本章进入下一章');

        // Summarize to Memory (Fire & Forget)
        // UPDATED PROMPT: First person perspective
        const summaryPrompt = `
[System: Memory Generation]
Role: ${selectedChar.name} (Teacher)
Action: Just finished teaching "${finished.title}" to ${userProfile.name}.
Task: Write a short, **first-person** diary entry (1 sentence) about this teaching session.
Format: "今天给[User]讲了[Topic]..." or "Today I taught [User] about..."
Note: Use "我" (I) to refer to yourself.
`;

        if (effectiveApi.baseUrl && effectiveApi.model) {
            requestCompletion(effectiveApi, withReasoningEffort({ model: effectiveApi.model, messages: [{ role: "user", content: summaryPrompt }] }, effectiveApi),
                { appId: 'study', appName: '自习室', charId: selectedChar.id, charName: selectedChar.name, purpose: '结课辅导日记' }).then(data => {
                const mem = extractContent(data);
                if (!mem) return;
                const newMem = { id: `mem-${Date.now()}`, date: new Date().toLocaleDateString(), summary: `[教学] ${mem}`, mood: 'proud' };
                warnOnSaveFailure(updateCharacter(selectedChar.id, prev => ({ memories: [...(prev.memories || []), newMem] })), '[Study] 结课日记写入角色记忆失败');
            }).catch(error => console.warn('[Study] 结课日记生成失败', error)); // 后台小结，不打扰上课
        }

        // 3. Trigger next logic
        if (nextIdx >= updatedCourse.chapters.length) {
            showBoard("恭喜！这本书我们已经学完了！真棒！", true);
            setClassroomState('finished');
        } else {
            void openChapter(updatedCourse, newIndex);
        }
    };

    const jumpToChapter = (idx: number) => {
        if (!activeCourse) return;
        void openChapter(activeCourse, idx);
        setShowChapterMenu(false);
    };

    const requestDeleteCourse = async (e: React.MouseEvent, course: StudyCourse) => {
        e.stopPropagation();
        const ok = await requestConfirm({
            title: '删除课程',
            message: `确定要删除课程「${course.title}」吗？删除后无法恢复，学习进度将丢失。`,
            confirmText: '删除',
            variant: 'danger',
        });
        if (!ok) return;
        await DB.deleteCourse(course.id);
        course.chapters.forEach((_, idx) => stopGeneration(teachKey(chapterKey(course, idx))));
        setCourses(prev => prev.filter(c => c.id !== course.id));
        trackEvent('删除一门课程');
        addToast('课程已删除', 'success');
    };

    // --- Quiz Logic ---

    const loadQuizzes = async () => {
        const list = await DB.getAllQuizzes();
        setAllQuizzes(list.sort((a, b) => b.createdAt - a.createdAt));
        return list;
    };

    const openQuizSetup = () => {
        if (!activeCourse) return;
        setQuizShowSetup(true);
    };

    const generateQuiz = async () => {
        if (!activeCourse || !selectedChar) return;
        quizSetup = { types: quizTypes, count: quizCount };
        trackEvent('开始刷题', { types: [...quizTypes].sort().join('+') });
        setQuizShowSetup(false);
        setMode('quiz');
        // 上一份试卷的作答已在离开时存库；这里连同试卷一起收起，免得返回时把空答案写回那份试卷
        setQuizSession(null);
        setQuizUserAnswers({});

        const chapter = activeCourse.chapters[activeCourse.currentChapterIndex];
        const totalLen = activeCourse.rawText.length;
        const chunkSize = Math.floor(totalLen / activeCourse.chapters.length);
        const start = activeCourse.currentChapterIndex * chunkSize;
        const chunkText = activeCourse.rawText.substring(start, start + chunkSize + 2000);

        const typeLabels: Record<string, string> = {
            choice: '选择题 (4个选项，单选)',
            true_false: '判断题 (对/错)',
            fill_blank: '填空题 (答案用简短文字)'
        };
        const selectedTypeStr = quizTypes.map(t => typeLabels[t]).join('、');

        const prompt = `### Task: Generate Quiz Questions
You are creating a quiz based on the following study material.

**Chapter**: "${chapter.title}"
**Source Material**:
${chunkText.substring(0, 10000)}

**Requirements**:
- Generate exactly ${quizCount} questions total
- Question types to include: ${selectedTypeStr}
- Mix the types roughly evenly among the selected types
- Questions should test understanding, not just memorization
- For choice questions: provide exactly 4 options labeled A/B/C/D
- For true_false questions: answer should be "true" or "false"
- For fill_blank questions: use "___" in the stem to indicate the blank, answer should be concise (1-5 words)
- Provide a brief explanation for each answer

### Output Format (Strict JSON, no markdown wrapping)
- Output ONLY the JSON object, no prose before or after.
- Inside any string value, escape special characters: use \\" for quotes, \\\\ for backslashes (e.g. LaTeX like \\\\frac), and \\n for line breaks. Do NOT put raw newlines or unescaped quotes inside a string.
{
  "questions": [
    {
      "type": "choice",
      "stem": "Which of the following...",
      "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
      "answer": "B",
      "explanation": "Because..."
    },
    {
      "type": "true_false",
      "stem": "Statement to judge...",
      "answer": "true",
      "explanation": "Because..."
    },
    {
      "type": "fill_blank",
      "stem": "___ is used for...",
      "answer": "React",
      "explanation": "Because..."
    }
  ]
}`;

        await runGeneration(`study:quiz:${viewKey}`, '正在生成试题', async gen => {
            const data = await requestChat('生成随堂测验', { messages: [{ role: "user", content: prompt }], temperature: 0.7 }, gen.signal);
            const content = extractContent(data).replace(/```json/g, '').replace(/```/g, '').trim();
            // Claude 常返回未转义特殊字符（引号 / 反斜杠 / 换行）的 JSON，裸 JSON.parse 会在
            // line 12 附近炸。走 extractJson 的多层容错（去围栏 / 补尾逗号 / 转义内层引号 / 修复截断）。
            const json = extractJson(content);
            if (!json || !Array.isArray(json.questions) || !json.questions.length) {
                throw new Error('模型返回的题目格式无法解析。请重试，或更换模型。');
            }

            const questions: QuizQuestion[] = (json.questions || []).map((q: any, i: number) => ({
                id: `q-${Date.now()}-${i}`,
                type: q.type,
                stem: q.stem,
                options: q.options,
                answer: String(q.answer),
                explanation: q.explanation || '',
            }));

            const session: QuizSession = {
                id: `quiz-${Date.now()}`,
                courseId: activeCourse.id,
                chapterId: chapter.id,
                chapterTitle: chapter.title,
                courseTitle: activeCourse.title,
                questions,
                score: 0,
                totalQuestions: questions.length,
                aiReview: '',
                status: 'in_progress',
                createdAt: Date.now(),
            };

            gen.commit();
            await DB.saveQuiz(session);
        });
    };

    const handleQuizAnswer = (questionId: string, answer: string) => {
        setQuizUserAnswers(prev => ({ ...prev, [questionId]: answer }));
    };

    const submitQuiz = async () => {
        if (!quizSession || !selectedChar || gradingRef.current.has(quizSession.id)) return;
        const quizId = quizSession.id;
        gradingRef.current.add(quizId);
        trackEvent('交卷让老师批改');
        setQuizLoading('正在批改试卷...');
        try {
            // 先判完对错并存下来（填空题可能经决策模型复核），评语请求拿到的是最终结果；交卷按钮在 quizLoading 期间一直禁用。
            const questions = await gradeQuizQuestions(quizSession.questions, quizUserAnswers, apiConfig);
            const graded = await DB.updateQuiz(quizId, current => ({
                ...current,
                questions,
                score: questions.filter(q => q.isCorrect).length,
                aiReview: '',
                status: 'graded',
                gradedAt: Date.now(),
            }));
            if (!graded) return; // 批改期间试卷已被删除
            sendQuizCardToChat(graded).catch(error => console.warn('[Study] 成绩卡发送失败', error));
            void generateReview(graded);
            await refreshQuiz();
            // 批改期间已离开做题页的，不拉回来
            setMode(current => current === 'quiz' ? 'quiz_review' : current);
        } catch (error) {
            console.error('[Study] 交卷失败', error);
            addToast('成绩保存失败，请重新交卷', 'error');
        } finally {
            gradingRef.current.delete(quizId);
            setQuizLoading('');
        }
    };

    /** 写评语。只读已判好的试卷，分数不重算；失败或停止后可在结果页再次生成。 */
    const generateReview = async (quiz: QuizSession) => {
        if (!selectedChar) return;
        const gradedQuestions = quiz.questions;
        const score = quiz.score;
        const scorePercent = Math.round((score / gradedQuestions.length) * 100);

        // Build review prompt
        const resultsText = gradedQuestions.map((q, i) => {
            const mark = q.isCorrect ? '正确' : '错误';
            let line = `${i + 1}. [${mark}] ${q.stem}\n   用户答案: ${q.userAnswer || '(未作答)'}\n   正确答案: ${q.answer}`;
            if (q.explanation) line += `\n   解析: ${q.explanation}`;
            return line;
        }).join('\n\n');

        const characterContextInput = { char: selectedChar, user: userProfile, includeDetailedMemories: true };

        const reviewPrompt = `

### [System: Quiz Review Mode]
You just gave ${userProfile.name} a quiz on "${quiz.chapterTitle}".
They scored ${score}/${gradedQuestions.length} (${scorePercent}%).

**Your task**: Review their answers one by one. For each question:
- If they got it RIGHT: give a brief, entertaining acknowledgment (can be surprised, sarcastic, or genuinely happy depending on your personality)
- If they got it WRONG: analyze WHY they might have gotten it wrong. Did they confuse similar concepts? Did they not read carefully? Make it entertaining and memorable — the goal is to make them laugh while learning. Ask them rhetorically what went wrong.
- Stay in character throughout! A gentle character should be funny in a gentle way. A tsundere should be tsundere about it. A cool character should be cool about it.
- The tone should be engaging and memorable — think "entertaining study buddy", not "cold grading machine"
- Use their name naturally

**Important**:
- Review ALL questions in one response
- Use markdown formatting
- Number each review to match the question number
- End with an overall summary comment about their performance

### Quiz Results:
${resultsText}

### Your Review (in character):`;

        await runGeneration(reviewKey(quiz.id), '正在写评语', async gen => {
            await injectMemoryPalace(selectedChar, undefined, quiz.chapterTitle);
            const data = await requestChat('测验批改评语', {
                messages: (await ContextBuilder.buildCharacterRequest({ ...characterContextInput, scene: 'apps.study' }, [{ role: "user", content: reviewPrompt }])),
                temperature: 0.8,
            }, gen.signal);
            const aiReview = readAssistantMessage(data.choices?.[0]?.message).content.trim();
            if (!aiReview) throw new Error(EMPTY_ANSWER);
            gen.commit();
            await DB.updateQuiz(quiz.id, current => ({ ...current, aiReview }));
        });
    };

    const confirmDeleteQuiz = async (quiz: QuizSession) => {
        const ok = await requestConfirm({
            title: '删除试卷',
            message: '确定要删除此试卷吗？试卷和锐评内容将被永久删除。',
            confirmText: '删除',
            variant: 'danger',
        });
        if (!ok) return;
        await DB.deleteQuiz(quiz.id);
        stopGeneration(reviewKey(quiz.id));
        setAllQuizzes(prev => prev.filter(q => q.id !== quiz.id));
        trackEvent('删除一份试卷');
        addToast('试卷已删除', 'success');
    };

    const resumeQuiz = (quiz: QuizSession) => {
        setQuizSession(quiz);
        if (quiz.status === 'graded') {
            const draft = followUpDrafts.get(quiz.id);
            setAskingQuestionId(draft?.questionId ?? '');
            setFollowUpInput(draft?.text ?? '');
            setMode('quiz_review');
            setReviewingQuiz(quiz);
        } else {
            // Restore user answers
            const answers: Record<string, string> = {};
            quiz.questions.forEach(q => {
                if (q.userAnswer) answers[q.id] = String(q.userAnswer);
            });
            setQuizUserAnswers(answers);
            setMode('quiz');
            setQuizLoading('');
        }
    };

    // Follow-up Q&A on a specific question
    const handleFollowUp = async (questionId: string) => {

        const quiz = reviewingQuiz || quizSession;
        const question = quiz?.questions.find(q => q.id === questionId);
        const userQ = followUpInput.trim();
        if (!userQ || !selectedChar || !quiz || !question || followUpGen.running) return;

        trackEvent('对错题追问');
        const quizId = quiz.id;
        // 有了回答才清掉，失败、停止或离开后问题都在
        followUpDrafts.set(quizId, { questionId, text: userQ });
        const characterContextInput = { char: selectedChar, user: userProfile, includeDetailedMemories: true };

        const prompt = `

### [System: Quiz Follow-up Q&A]
The user just did a quiz and wants to ask about a specific question they got ${question.isCorrect ? 'right' : 'wrong'}.

**Question**: ${question.stem}
${question.options ? question.options.map(o => `  ${o}`).join('\n') : ''}
**Correct Answer**: ${question.answer}
**User's Answer**: ${question.userAnswer || '(未作答)'}
**Explanation**: ${question.explanation}

**User's follow-up question**: "${userQ}"

Answer in character. Be helpful and clear. If they're confused about a concept, explain it with different examples or analogies. Keep it concise but thorough.`;

        await runGeneration(`study:followup:${quizId}`, '正在回答追问', async gen => {
            await injectMemoryPalace(selectedChar, undefined, userQ);
            const data = await requestChat('错题追问讲解', {
                messages: (await ContextBuilder.buildCharacterRequest({ ...characterContextInput, scene: 'apps.study' }, [{ role: "user", content: prompt }])),
                temperature: 0.7,
                max_tokens: 4000,
            }, gen.signal);
            const answerText = readAssistantMessage(data.choices?.[0]?.message).content.trim();
            if (!answerText) throw new Error(EMPTY_ANSWER);

            const note: QuizQuestionNote = { question: userQ, answer: answerText, timestamp: Date.now() };
            gen.commit();
            await DB.updateQuiz(quizId, current => ({
                ...current,
                questions: current.questions.map(q => q.id === questionId ? { ...q, notes: [...(q.notes || []), note] } : q),
            }));
            followUpDrafts.delete(quizId);
        });
    };

    // Send quiz result card to chat
    const sendQuizCardToChat = async (session: QuizSession) => {
        if (!selectedChar) return;
        const scorePercent = Math.round((session.score / session.totalQuestions) * 100);
        const cardData = {
            type: 'quiz_card',
            courseTitle: session.courseTitle,
            chapterTitle: session.chapterTitle,
            score: session.score,
            total: session.totalQuestions,
            scorePercent,
            quizId: session.id,
            createdAt: session.createdAt,
        };

        await DB.saveMessage({
            charId: selectedChar.id,
            role: 'user',
            type: 'score_card',
            content: JSON.stringify(cardData),
            metadata: { scoreCard: cardData },
        });
    };

    // --- Render ---

    // PRACTICE BOOK VIEW
    if (mode === 'practice_book') {
        return (
            <div className="h-full w-full bg-[#fdfbf7] flex flex-col font-sans relative">
                <div className="sully-side-bleed bg-[#fdfbf7]/90 backdrop-blur-md border-b border-[#e5e5e5] shrink-0 sticky top-0 z-20" style={{ paddingTop: 'var(--chrome-top)' }}>
                    <div className="flex items-center px-6 py-3">
                        <div className="flex justify-between items-center w-full">
                            <BackButton onClick={() => setMode('bookshelf')} className="text-slate-600" />
                            <span className="font-bold text-slate-800 text-lg tracking-wide">练习册</span>
                            <div className="w-10" />
                        </div>
                    </div>
                </div>

                <div className="p-6 flex-1 overflow-y-auto no-scrollbar">
                    {allQuizzes.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-full text-slate-500">
                            <Notepad size={48} className="mb-4 text-slate-400" />
                            <span className="text-sm">还没有做过题哦</span>
                            <span className="text-xs mt-1">在自习室的课堂中点击「刷题」开始吧</span>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {allQuizzes.map(quiz => (
                                <div key={quiz.id} onClick={() => resumeQuiz(quiz)} className="bg-white rounded-2xl p-4 shadow-sm border border-slate-100 active:scale-[0.98] transition-transform cursor-pointer">
                                    <div className="flex items-start justify-between">
                                        <div className="flex-1 min-w-0">
                                            <div className="text-sm font-bold text-slate-800 truncate">{quiz.courseTitle}</div>
                                            <div className="text-xs text-slate-500 mt-0.5 truncate">{quiz.chapterTitle}</div>
                                            <div className="flex items-center gap-3 mt-2">
                                                {quiz.status === 'graded' ? (
                                                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${quiz.score === quiz.totalQuestions ? 'bg-emerald-100 text-emerald-700' : quiz.score >= quiz.totalQuestions * 0.6 ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-700'}`}>
                                                        {quiz.score}/{quiz.totalQuestions}
                                                    </span>
                                                ) : (
                                                    <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">答题中</span>
                                                )}
                                                <span className="text-[11px] text-slate-500">{new Date(quiz.createdAt).toLocaleDateString()}</span>
                                            </div>
                                        </div>
                                        <button onClick={(e) => { e.stopPropagation(); void confirmDeleteQuiz(quiz); }} aria-label="删除试卷" className="relative before:absolute before:-inset-0.5 before:content-[''] p-2 text-slate-500 hover:text-red-400 transition-colors">
                                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" /></svg>
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {confirmDialog}
            </div>
        );
    }

    // QUIZ REVIEW VIEW (after grading, or reviewing from practice book)
    if (mode === 'quiz_review' && quizSession) {
        const viewQuiz = reviewingQuiz || quizSession;
        return (
            <div className="h-full w-full bg-[#2b2b2b] flex flex-col relative overflow-hidden font-sans">
                <div className="absolute inset-0 opacity-5 pointer-events-none" style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,0.1) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.1) 1px, transparent 1px)', backgroundSize: '40px 40px' }}></div>

                {/* Header */}
                <div className="sully-side-bleed bg-[#1a1a1a]/80 backdrop-blur-md px-4 pb-4 flex items-center justify-between z-30 border-b border-white/10" data-statusbar-tone="light" style={{ paddingTop: 'max(1rem, var(--chrome-top))' }}>
                    <BackButton onClick={() => { setMode('classroom'); setReviewingQuiz(null); }} className="text-white/80 hover:text-white" />
                    <div className="text-center">
                        <div className="text-white font-bold text-sm">批改结果</div>
                        <div className={`text-xs font-bold mt-0.5 ${viewQuiz.score === viewQuiz.totalQuestions ? 'text-emerald-400' : viewQuiz.score >= viewQuiz.totalQuestions * 0.6 ? 'text-amber-400' : 'text-red-400'}`}>
                            {viewQuiz.score}/{viewQuiz.totalQuestions} ({Math.round((viewQuiz.score / viewQuiz.totalQuestions) * 100)}%)
                        </div>
                    </div>
                    <div className="w-9" />
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto no-scrollbar p-6 pb-24 relative z-10">
                    {/* Score Card */}
                    <div className={`rounded-2xl p-6 mb-6 text-center ${viewQuiz.score === viewQuiz.totalQuestions ? 'bg-emerald-900/30 border border-emerald-500/30' : viewQuiz.score >= viewQuiz.totalQuestions * 0.6 ? 'bg-amber-900/30 border border-amber-500/30' : 'bg-red-900/30 border border-red-500/30'}`}>
                        <div className="text-5xl font-bold text-white mb-2">{viewQuiz.score}<span className="text-2xl text-white/50">/{viewQuiz.totalQuestions}</span></div>
                        <div className="text-sm text-white/60">{viewQuiz.chapterTitle}</div>
                    </div>

                    {/* Questions Review */}
                    <div className="space-y-4 mb-6">
                        {viewQuiz.questions.map((q, i) => (
                            <div key={q.id} className={`rounded-2xl p-4 border ${q.isCorrect ? 'bg-emerald-900/10 border-emerald-500/20' : 'bg-red-900/10 border-red-500/20'}`}>
                                <div className="flex items-start gap-2 mb-2">
                                    <span className={`text-sm font-bold shrink-0 ${q.isCorrect ? 'text-emerald-400' : 'text-red-400'}`}>{q.isCorrect ? <Check size={16} weight="bold" /> : <X size={16} weight="bold" />}</span>
                                    <span className="text-white/90 text-sm">{i + 1}. {q.stem}</span>
                                </div>
                                {q.options && (
                                    <div className="ml-6 space-y-1 mb-2">
                                        {q.options.map((opt, oi) => {
                                            const optLetter = opt.charAt(0);
                                            const isUserPick = q.userAnswer?.toUpperCase() === optLetter.toUpperCase();
                                            const isCorrectOpt = q.answer.toUpperCase() === optLetter.toUpperCase();
                                            return (
                                                <div key={oi} className={`text-xs px-2 py-1 rounded ${isCorrectOpt ? 'text-emerald-300 bg-emerald-500/10' : isUserPick && !q.isCorrect ? 'text-red-300 bg-red-500/10' : 'text-white/70'}`}>
                                                    {opt} {isCorrectOpt && !q.isCorrect && '← 正确答案'} {isUserPick && !q.isCorrect && '← 你的选择'}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                                {q.type !== 'choice' && (
                                    <div className="ml-6 text-xs space-y-1 mb-2">
                                        <div className={`${q.isCorrect ? 'text-emerald-300' : 'text-red-300'}`}>你的答案: {quizAnswerLabel(q, q.userAnswer) || '(未作答)'}</div>
                                        {!q.isCorrect && <div className="text-emerald-300">正确答案: {quizAnswerLabel(q, q.answer)}</div>}
                                    </div>
                                )}
                                {q.explanation && <div className="ml-6 text-xs text-white/70 mt-1">解析: {q.explanation}</div>}

                                {/* Existing Notes */}
                                {q.notes && q.notes.length > 0 && (
                                    <div className="ml-6 mt-3 space-y-2">
                                        {q.notes.map((note, ni) => (
                                            <div key={ni} className="bg-white/5 rounded-xl p-3 border border-white/5">
                                                <div className="text-xs text-amber-400 font-bold mb-1">Q: {note.question}</div>
                                                <div className="text-xs text-white/70 leading-relaxed">
                                                    <BlackboardRenderer text={note.answer} katexRenderer={katexRenderer} />
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {/* Follow-up Button & Input */}
                                <div className="ml-6 mt-2">
                                    {askingQuestionId === q.id ? (
                                        <div className="flex gap-2 items-center">
                                            <input
                                                value={followUpInput}
                                                onChange={e => setFollowUpInput(e.target.value)}
                                                onKeyDown={e => e.key === 'Enter' && handleFollowUp(q.id)}
                                                placeholder="哪里不明白？"
                                                className="flex-1 bg-white/10 rounded-lg px-3 py-1.5 text-xs text-white placeholder:text-white/30 outline-none border border-white/10 focus:border-amber-500/50"
                                                autoFocus
                                                disabled={followUpGen.running}
                                            />
                                            {!followUpGen.running && (
                                                <>
                                                    <button onClick={() => handleFollowUp(q.id)} disabled={!followUpInput.trim()} className="min-h-[40px] min-w-[40px] shrink-0 text-amber-400 text-xs font-bold px-2 hover:bg-white/5 rounded disabled:opacity-30">发送</button>
                                                    <button onClick={() => { setAskingQuestionId(''); setFollowUpInput(''); followUpDrafts.delete(viewQuiz.id); followUpGen.dismiss(); }} className="min-h-[40px] min-w-[40px] shrink-0 text-white/70 text-xs px-1">取消</button>
                                                </>
                                            )}
                                        </div>
                                    ) : (
                                        <button onClick={() => setAskingQuestionId(q.id)} disabled={followUpGen.running} className="min-h-[40px] text-xs text-amber-400 hover:text-amber-400 transition-colors flex items-center gap-1 disabled:opacity-40">
                                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-3 h-3"><path strokeLinecap="round" strokeLinejoin="round" d="M8.625 12a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H8.25m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H12m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 0 1-2.555-.337A5.972 5.972 0 0 1 5.41 20.97a5.969 5.969 0 0 1-.474-.065 4.48 4.48 0 0 0 .978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25Z" /></svg>
                                            追问
                                        </button>
                                    )}
                                    {askingQuestionId === q.id && <GenerationStatus generation={followUpGen} onRetry={() => { void handleFollowUp(q.id); }} layout="inline" tone="dark" className="mt-2" />}
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* AI Review */}
                    <div className="mb-6">
                        <div className="flex items-center gap-2 mb-3">
                            {selectedChar && <TokenImg value={selectedChar?.avatar} className="w-8 h-8 rounded-full object-cover border-2 border-emerald-500/30" />}
                            <span className="text-emerald-400 text-sm font-bold">{selectedChar?.name || '助教'} 的锐评</span>
                        </div>
                        {hasReview(viewQuiz) ? (
                            <div className="bg-white/5 rounded-2xl p-5 border border-white/10">
                                <BlackboardRenderer text={viewQuiz.aiReview} katexRenderer={katexRenderer} />
                            </div>
                        ) : isRefreshing ? null : reviewGen.running || reviewGen.failure ? (
                            <GenerationStatus generation={reviewGen} onRetry={() => { void generateReview(viewQuiz); }} tone="dark" />
                        ) : (
                            <button onClick={() => { void generateReview(viewQuiz); }} className="w-full min-h-[44px] rounded-2xl border border-white/10 bg-white/5 text-sm font-bold text-emerald-300 active:scale-95 transition-transform">重新生成评语</button>
                        )}
                    </div>
                </div>

                {/* Bottom Bar */}
                <div className="absolute bottom-0 left-0 w-full bg-[#1a1a1a]/95 backdrop-blur-xl border-t border-white/10 p-4 short:pt-2 short-kb:hidden pl-[max(1rem,var(--safe-left,0px))] pr-[max(1rem,var(--safe-right,0px))] z-30 pb-safe">
                    <button onClick={() => { setMode('classroom'); setReviewingQuiz(null); }} className="w-full h-12 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl font-bold shadow-lg shadow-emerald-900/30 active:scale-95 transition-all">
                        返回课堂
                    </button>
                </div>
                {confirmDialog}
            </div>
        );
    }

    // QUIZ ANSWERING VIEW
    if (mode === 'quiz') {
        return (
            <div className="h-full w-full bg-[#fdfbf7] flex flex-col font-sans relative">
                {/* Header */}
                <div className="sully-side-bleed bg-[#fdfbf7]/90 backdrop-blur-md border-b border-[#e5e5e5] shrink-0 sticky top-0 z-20" style={{ paddingTop: 'var(--chrome-top)' }}>
                    <div className="flex items-center px-6 py-3">
                        <div className="flex justify-between items-center w-full">
                            <BackButton onClick={() => {
                                // Save progress before leaving
                                if (quizSession && quizSession.status === 'in_progress') {
                                    DB.updateQuiz(quizSession.id, current => current.status !== 'in_progress' ? null : {
                                        ...current,
                                        questions: current.questions.map(q => ({ ...q, userAnswer: quizUserAnswers[q.id] || q.userAnswer })),
                                    }).catch(error => { console.error('[Study] 作答保存失败', error); addToast('作答保存失败', 'error'); });
                                }
                                setMode('classroom');
                            }} className="text-slate-600" />
                            <span className="font-bold text-slate-800 text-sm tracking-wide">{quizSession?.chapterTitle || '做题中'}</span>
                            <div className="text-xs text-slate-500 font-bold">
                                {Object.keys(quizUserAnswers).length}/{quizSession?.questions.length || 0}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Loading State */}
                {!quizSession ? (
                    <div className="flex-1 flex flex-col items-center justify-center gap-4 p-6">
                        {quizGen.running && selectedChar && <TokenImg value={selectedChar.avatar} className="w-14 h-14 rounded-full object-cover" />}
                        <GenerationStatus generation={quizGen} onRetry={() => { void generateQuiz(); }} className="w-full max-w-sm" />
                        {!quizGen.running && !quizGen.failure && !isRefreshing && <span className="text-sm text-slate-500">试题未生成，请返回课堂重新出题。</span>}
                    </div>
                ) : quizLoading ? (
                    <div className="flex-1 flex flex-col items-center justify-center gap-4">
                        <div className="w-10 h-10 border-3 border-emerald-500 border-t-transparent rounded-full animate-spin"></div>
                        <span className="text-sm text-slate-500 font-bold">{quizLoading}</span>
                        {selectedChar && (
                            <div className="flex items-center gap-2 mt-2">
                                <TokenImg value={selectedChar.avatar} className="w-8 h-8 rounded-full object-cover" />
                                <span className="text-xs text-slate-500">{selectedChar.name} {quizLoading}</span>
                            </div>
                        )}
                    </div>
                ) : quizSession ? (
                    <>
                        {/* Questions */}
                        <div className="flex-1 overflow-y-auto no-scrollbar p-6 pb-32">
                            <div className="space-y-6">
                                {quizSession.questions.map((q, i) => (
                                    <div key={q.id} className="bg-white rounded-2xl p-5 shadow-sm border border-slate-100">
                                        {/* Question Header */}
                                        <div className="flex items-start gap-2 mb-4">
                                            <span className="bg-emerald-100 text-emerald-700 text-xs font-bold px-2 py-0.5 rounded-full shrink-0">
                                                {q.type === 'choice' ? '选择' : q.type === 'true_false' ? '判断' : '填空'}
                                            </span>
                                            <span className="text-sm text-slate-800 font-medium leading-relaxed">{i + 1}. {q.stem}</span>
                                        </div>

                                        {/* Answer Area */}
                                        {q.type === 'choice' && q.options && (
                                            <div className="space-y-2 ml-1">
                                                {q.options.map((opt, oi) => {
                                                    const optLetter = opt.charAt(0);
                                                    const isSelected = (quizUserAnswers[q.id] || '').toUpperCase() === optLetter.toUpperCase();
                                                    return (
                                                        <button key={oi} onClick={() => handleQuizAnswer(q.id, optLetter)} className={`w-full text-left px-4 py-3 rounded-xl text-sm transition-all ${isSelected ? 'bg-emerald-500 text-white font-bold shadow-sm' : 'bg-slate-50 text-slate-700 hover:bg-slate-100 active:scale-[0.98]'}`}>
                                                            {opt}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        )}

                                        {q.type === 'true_false' && (
                                            <div className="flex gap-3 ml-1">
                                                {[{ val: 'true', label: '正确' }, { val: 'false', label: '错误' }].map(opt => {
                                                    const isSelected = quizUserAnswers[q.id] === opt.val;
                                                    return (
                                                        <button key={opt.val} onClick={() => handleQuizAnswer(q.id, opt.val)} className={`flex-1 py-3 rounded-xl text-sm font-bold transition-all ${isSelected ? (opt.val === 'true' ? 'bg-emerald-500 text-white' : 'bg-red-500 text-white') : 'bg-slate-50 text-slate-600 hover:bg-slate-100 active:scale-[0.98]'}`}>
                                                            {opt.val === 'true' ? <CheckCircle size={16} weight="bold" className="inline" /> : <XCircle size={16} weight="bold" className="inline" />} {opt.label}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        )}

                                        {q.type === 'fill_blank' && (
                                            <input
                                                value={quizUserAnswers[q.id] || ''}
                                                onChange={e => handleQuizAnswer(q.id, e.target.value)}
                                                placeholder="输入你的答案..."
                                                className="w-full bg-slate-50 rounded-xl px-4 py-3 text-sm focus:outline-emerald-500 border border-slate-200 ml-1"
                                            />
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Submit Bar */}
                        <div className="absolute bottom-0 left-0 w-full bg-[#fdfbf7]/95 backdrop-blur-xl border-t border-slate-200 p-4 short:pt-2 short-kb:hidden pl-[max(1rem,var(--safe-left,0px))] pr-[max(1rem,var(--safe-right,0px))] z-30 pb-safe">
                            <button
                                onClick={submitQuiz}
                                disabled={!!quizLoading}
                                className="w-full h-12 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl font-bold shadow-lg shadow-emerald-200 active:scale-95 transition-all disabled:opacity-50"
                            >
                                {quizLoading ? quizLoading : `交卷 (${Object.keys(quizUserAnswers).length}/${quizSession.questions.length})`}
                            </button>
                        </div>
                    </>
                ) : null}
                {confirmDialog}
            </div>
        );
    }

    if (mode === 'bookshelf') {
        return (
            <div className="h-full w-full bg-[#fdfbf7] flex flex-col font-sans relative">
                <div className="sully-side-bleed bg-[#fdfbf7]/90 backdrop-blur-md border-b border-[#e5e5e5] shrink-0 sticky top-0 z-20" style={{ paddingTop: 'var(--chrome-top)' }}>
                    <div className="flex items-center px-6 py-3">
                    <div className="flex justify-between items-center w-full">
                        <BackButton onClick={closeApp} className="text-slate-600" />
                        <span className="font-bold text-slate-800 text-lg tracking-wide">自习室</span>
                        <div className="flex gap-1">
                            <button onClick={() => { trackEvent('打开练习册'); loadQuizzes(); setMode('practice_book'); }} className="p-2 rounded-full hover:bg-black/5 active:scale-90 transition-transform" title="练习册">
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5 text-slate-500"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 0 0 2.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 0 0-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75 2.25 2.25 0 0 0-.1-.664m-5.8 0A2.251 2.251 0 0 1 13.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25ZM6.75 12h.008v.008H6.75V12Zm0 3h.008v.008H6.75V15Zm0 3h.008v.008H6.75V18Z" /></svg>
                            </button>
                            <button onClick={() => { trackEvent('打开自习室设置'); setShowStudySettings(true); }} className="p-2 -mr-2 rounded-full hover:bg-black/5 active:scale-90 transition-transform">
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5 text-slate-500"><path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28Z" /><path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" /></svg>
                            </button>
                        </div>
                    </div>
                    </div>
                </div>

                <div className="p-6 flex-1 overflow-y-auto no-scrollbar">
                    {/* Character Selector */}
                    <div className="mb-8">
                        <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-3">当前助教</h3>
                        {/* 分组筛选（没建分组时不渲染），横向头像列表太挤，单独放一行 */}
                        <CharacterGroupFilterBar characters={characters} groups={characterGroups}
                            value={tutorGroupId} onChange={setTutorGroupId} className="mb-3" />
                        <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar">
                            {filterCharactersByGroup(characters, characterGroups, tutorGroupId).map(c => (
                                <div key={c.id} onClick={() => setSelectedChar(c)} className="flex flex-col items-center gap-2 cursor-pointer">
                                    <div className={`w-14 h-14 rounded-full p-[2px] transition-opacity ${selectedChar?.id === c.id ? 'border-2 border-emerald-500' : 'border border-slate-200 opacity-50'}`}>
                                        <TokenImg value={c.avatar} className="w-full h-full rounded-full object-cover" />
                                    </div>
                                    <span className="text-[11px] font-bold text-slate-600">{c.name}</span>
                                </div>
                            ))}
                        </div>
                    </div>

                    <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-3">我的课程</h3>
                    
                    <GenerationStatus generation={curriculumGen} onRetry={() => { void confirmImport(); }} layout="inline" className="mb-3" />
                    <div className="grid grid-cols-2 gap-4">
                        <button disabled={curriculumGen.running} onClick={() => tempPdfData ? setShowImportModal(true) : fileInputRef.current?.click()} className="aspect-[3/4] rounded-r-xl rounded-l-sm border-2 border-dashed border-slate-300 flex flex-col items-center justify-center gap-2 text-slate-500 hover:border-emerald-400 hover:text-emerald-500 transition-colors bg-white">
                            {isProcessing ? (
                                <div className="text-center px-2">
                                    <div className="w-6 h-6 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
                                    <span className="text-xs text-slate-500">{processStatus}</span>
                                </div>
                            ) : tempPdfData ? (
                                <>
                                    <span className="text-3xl">+</span>
                                    <span className="text-xs font-bold">{curriculumGen.running ? '正在导入' : '继续导入'}</span>
                                    <span className="px-3 text-center text-[11px] text-slate-500 leading-relaxed line-clamp-2">{tempPdfData.name}</span>
                                </>
                            ) : (
                                <>
                                    <span className="text-3xl">+</span>
                                    <span className="text-xs font-bold">导入学习资料</span>
                                    <span className="px-3 text-center text-xs text-slate-500 leading-relaxed">支持 PDF，让角色陪你讲解、练习</span>
                                </>
                            )}
                        </button>
                        <input type="file" ref={fileInputRef} className="hidden" accept=".pdf" onChange={handleFileSelect} disabled={isProcessing} />

                        {courses.map(course => (
                            <div key={course.id} onClick={() => startSession(course)} className="aspect-[3/4] rounded-r-xl rounded-l-sm shadow-md relative group cursor-pointer overflow-hidden transition-transform active:scale-95" style={{ background: course.coverStyle }}>
                                <div className="absolute left-0 top-0 bottom-0 w-2 bg-black/10"></div> {/* Spine */}
                                {/* 封面有浅色渐变（含旧课程存下的），上下压一层暗色，白字在哪种封面上都看得清 */}
                                <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-black/5 to-black/25 pointer-events-none"></div>
                                <div className="p-4 flex flex-col h-full text-white relative z-10">
                                    <div className="flex-1 pr-5 font-serif font-bold text-lg leading-tight line-clamp-3 drop-shadow-md">{course.title}</div>
                                    <div className="mt-2">
                                        <div className="text-[11px] font-bold opacity-80 mb-1">进度 {course.totalProgress}%</div>
                                        <div className="h-1 bg-white/30 rounded-full overflow-hidden">
                                            <div className="h-full bg-white transition-all duration-500" style={{ width: `${course.totalProgress}%` }}></div>
                                        </div>
                                    </div>
                                </div>
                                <button 
                                    onClick={(e) => void requestDeleteCourse(e, course)}
                                    aria-label="删除课程"
                                    className="before:absolute before:-inset-1.5 before:content-[''] absolute top-2 right-2 bg-black/20 hover:bg-red-500 text-white w-7 h-7 rounded-full flex items-center justify-center backdrop-blur-md transition-all z-20"
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                                </button>
                            </div>
                        ))}
                    </div>
                </div>

                <Modal isOpen={showImportModal} title="课程设置" onClose={() => setShowImportModal(false)} footer={<button onClick={confirmImport} className="w-full py-3 bg-emerald-500 text-white font-bold rounded-2xl">开始生成</button>}>
                    <div className="space-y-4">
                        <div className="text-xs text-slate-500">
                            已加载: <span className="font-bold text-slate-700">{tempPdfData?.name}</span>
                            <button onClick={() => { setShowImportModal(false); fileInputRef.current?.click(); }} className="ml-2 min-h-[40px] px-2 font-bold text-emerald-600">更换文件</button>
                        </div>
                        {tutorPresets.length > 0 && (
                            <div>
                                <label className="text-xs font-bold text-slate-500 uppercase mb-2 block">选择预设提示词</label>
                                <div className="flex flex-wrap gap-2">
                                    {tutorPresets.map(p => (
                                        <button key={p.id} onClick={() => setImportPreference(p.prompt)} className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${importPreference === p.prompt ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                                            {p.name}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                        <div>
                            <label className="text-xs font-bold text-slate-500 uppercase mb-2 block">AI 助教偏好 (Preferences)</label>
                            <textarea
                                value={importPreference}
                                onChange={e => setImportPreference(e.target.value)}
                                placeholder="例如：请用中文讲解，多用简单的比喻，针对数学公式详细推导..."
                                className="w-full h-32 bg-slate-100 rounded-xl p-3 text-sm focus:outline-emerald-500 resize-none"
                            />
                        </div>
                    </div>
                </Modal>

                {/* Study Room Settings Modal */}
                <Modal isOpen={showStudySettings} title="自习室设置" onClose={() => setShowStudySettings(false)}>
                    <div className="space-y-6">
                        {/* Dedicated API Config */}
                        <div>
                            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-3">专用 API</h4>
                            <ApiSlotEditor
                                slotName="自习室"
                                value={studyApi}
                                onCommit={(next) => {
                                    setStudyApi(next);
                                    if (next) localStorage.setItem('study_api_config', JSON.stringify(next));
                                    else localStorage.removeItem('study_api_config');
                                }}
                                followButtonLabel="恢复跟随主 API"
                                helperText="未单独配置时跟随全局主对话 API。"
                                meta={{ appId: 'study', appName: '自习室' }}
                            />
                        </div>

                        {/* Tutor Prompt Presets */}
                        <div>
                            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-3">提示词预设</h4>
                            {tutorPresets.length > 0 && (
                                <div className="space-y-2 mb-3">
                                    {tutorPresets.map(p => (
                                        <div key={p.id} className="bg-slate-50 rounded-xl p-3 flex items-start gap-2">
                                            <div className="flex-1 min-w-0">
                                                <div className="text-sm font-bold text-slate-700">{p.name}</div>
                                                <div className="text-xs text-slate-500 truncate">{p.prompt}</div>
                                            </div>
                                            <button onClick={() => { setEditingPreset(p); setPresetName(p.name); setPresetPrompt(p.prompt); }} className="relative before:absolute before:-inset-y-2 before:-left-3 before:-right-1 before:content-[''] text-slate-500 hover:text-emerald-500 shrink-0 p-1">
                                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L6.832 19.82a4.5 4.5 0 0 1-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 0 1 1.13-1.897L16.863 4.487Z" /></svg>
                                            </button>
                                            <button onClick={() => deletePreset(p.id)} className="relative before:absolute before:-inset-y-2 before:-left-1 before:-right-3 before:content-[''] text-slate-500 hover:text-red-500 shrink-0 p-1">
                                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}
                            <div className="space-y-2 bg-slate-100 rounded-xl p-3">
                                <input value={presetName} onChange={e => setPresetName(e.target.value)} placeholder="预设名称（如：数学辅导）" className="w-full bg-white rounded-lg p-2.5 text-sm focus:outline-emerald-500" />
                                <textarea value={presetPrompt} onChange={e => setPresetPrompt(e.target.value)} placeholder="提示词内容（如：请用中文讲解，多用简单的比喻...）" className="w-full bg-white rounded-lg p-2.5 text-sm focus:outline-emerald-500 resize-none h-24" />
                                <button onClick={handleSavePreset} disabled={!presetName.trim() || !presetPrompt.trim()} className="w-full py-2.5 bg-emerald-500 text-white font-bold rounded-xl text-xs disabled:opacity-40">
                                    {editingPreset ? '更新预设' : '添加预设'}
                                </button>
                                {editingPreset && (
                                    <button onClick={() => { setEditingPreset(null); setPresetName(''); setPresetPrompt(''); }} className="w-full py-3 text-slate-600 text-xs">取消编辑</button>
                                )}
                            </div>
                        </div>
                    </div>
                </Modal>

                {confirmDialog}
            </div>
        );
    }

    // CLASSROOM VIEW
    const hasLecture = !!activeCourse?.chapters[activeCourse.currentChapterIndex]?.content;
    const teachCurrent = () => { if (activeCourse) void handleTeach(activeCourse, activeCourse.currentChapterIndex); };
    return (
        <div className="h-full w-full bg-[#2b2b2b] flex flex-col relative overflow-hidden font-sans">
            
            {/* Background Texture - Board */}
            <div className="absolute inset-0 opacity-5 pointer-events-none" style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,0.1) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.1) 1px, transparent 1px)', backgroundSize: '40px 40px' }}></div>

            {/* Header Overlay */}
            <div className="absolute top-0 left-0 w-full pl-[calc(1rem+var(--safe-left,0px))] pr-[calc(1rem+var(--safe-right,0px))] pb-4 flex justify-between z-30 bg-gradient-to-b from-[#2b2b2b] from-80% to-transparent pointer-events-none" data-statusbar-tone="light" style={{ paddingTop: 'max(1rem, var(--chrome-top))' }}>
                <BackButton onClick={() => setMode('bookshelf')} className="text-white/80 hover:text-white pointer-events-auto" />
                <div className="flex gap-2">
                    <div onClick={() => { trackEvent('打开章节目录'); setShowChapterMenu(true); }} className="relative before:absolute before:inset-x-0 before:-inset-y-1.5 before:content-[''] bg-black/30 text-white/90 px-4 py-1.5 rounded-full backdrop-blur-md text-xs font-bold border border-white/10 shadow-sm pointer-events-auto cursor-pointer flex items-center gap-2 hover:bg-black/50">
                        <span className="truncate max-w-[150px]">{activeCourse?.chapters[activeCourse.currentChapterIndex]?.title}</span>
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-3 h-3"><path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" /></svg>
                    </div>
                    {/* Character Visibility Toggle */}
                    <button onClick={() => setShowAssistant(!showAssistant)} className={`bg-black/30 p-2 rounded-full backdrop-blur-md border border-white/10 pointer-events-auto transition-colors ${showAssistant ? 'text-emerald-400' : 'text-white/40'}`}>
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-5 h-5"><path d="M10 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3.465 14.493a1.23 1.23 0 0 0 .41 1.412A9.957 9.957 0 0 0 10 18c2.31 0 4.438-.784 6.131-2.1.43-.333.604-.903.408-1.41a7.002 7.002 0 0 0-13.074.003Z" /></svg>
                    </button>
                </div>
            </div>

            {/* Chapter Menu Sidebar */}
            {showChapterMenu && (
                <div className="absolute inset-0 z-50 flex">
                    <div className="flex-1 bg-black/50 backdrop-blur-sm" onClick={() => setShowChapterMenu(false)}></div>
                    <div className="w-[calc(16rem+var(--safe-right,0px))] bg-slate-900 border-l border-white/10 h-full flex flex-col p-4 pr-[calc(1rem+var(--safe-right,0px))] animate-slide-in-right">
                        <h3 className="text-white font-bold text-sm mb-4 uppercase tracking-widest">课程目录</h3>
                        <div className="flex-1 overflow-y-auto no-scrollbar space-y-2">
                            {activeCourse?.chapters.map((ch, idx) => (
                                <button 
                                    key={ch.id} 
                                    onClick={() => jumpToChapter(idx)}
                                    className={`w-full text-left p-3 rounded-xl text-xs transition-all ${idx === activeCourse.currentChapterIndex ? 'bg-emerald-600 text-white font-bold' : 'text-slate-400 hover:bg-white/5'}`}
                                >
                                    <div className="flex items-center gap-2">
                                        {ch.isCompleted ? <Check size={14} weight="bold" className="text-emerald-400" /> : <span className="w-2 h-2 rounded-full bg-slate-600"></span>}
                                        {ch.title}
                                    </div>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* Main Text Content - Layout Optimized (Removed padding-right to allow full width) */}
            <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-6 short-kb:!py-0 relative z-10" style={{ paddingTop: 'calc(max(1rem, var(--chrome-top)) + 3.5rem)' }}>
                <div className="max-w-[100%]">
                    <BlackboardRenderer text={displayedText} isTyping={isTyping} katexRenderer={katexRenderer} />
                    {!hasLecture && !currentText && <GenerationStatus generation={teachGen} onRetry={teachCurrent} tone="dark" className="mt-4" />}
                    {!hasLecture && !currentText && !teachGen.running && !teachGen.failure && !isRefreshing && (
                        <div className="mt-8 text-center">
                            <p className="text-sm text-white/60">本章讲义尚未生成。</p>
                            <button onClick={teachCurrent} className="mt-3 min-h-[44px] rounded-2xl bg-emerald-600 px-5 text-sm font-bold text-white active:scale-95 transition-transform">生成讲义</button>
                        </div>
                    )}
                </div>
            </div>

            {/* 立绘单独占讲义下方一条，不盖正文；右上角按钮可收起，把这一条还给正文 */}
            {showAssistant && (
                <div className="shrink-0 self-end h-28 w-28 short:h-16 short:w-16 short-kb:hidden z-20 pointer-events-none flex items-end justify-center transition-all duration-500 animate-slide-in-right" style={{ transform: isTyping ? 'scale(1.05)' : 'scale(1)', opacity: isTyping || teachGen.running ? 1 : 0.8 }}>
                     {currentSprite ? (
                        <TokenImg
                            value={currentSprite}
                            hideOnError
                            className="max-h-full max-w-full object-contain drop-shadow-[0_5px_15px_rgba(0,0,0,0.5)]"
                        />
                    ) : isImageValue(selectedChar?.avatar) ? (
                        // 没有立绘时退回圆形头像；头像多是方图，按立绘那样整张铺开会变成一块方形占位
                        <TokenImg
                            value={selectedChar.avatar}
                            alt=""
                            className="w-20 h-20 mb-4 short:w-14 short:h-14 short:mb-1 rounded-full object-cover border-2 border-white/20 shadow-[0_5px_15px_rgba(0,0,0,0.5)]"
                        />
                    ) : null}
                </div>
            )}

            {/* Controls Bar */}
            <div className="sully-side-bleed shrink-0 bg-[#1a1a1a]/95 backdrop-blur-xl border-t border-white/10 p-4 short:pt-2 z-30 pb-safe">
                {(hasLecture || !!currentText) && <GenerationStatus generation={teachGen} onRetry={teachCurrent} layout="inline" tone="dark" className="mb-3" />}
                <GenerationStatus generation={askGen} onRetry={() => { void handleAskQuestion(); }} layout="inline" tone="dark" className="mb-3" text={{ lead: '脑壳痛... 回答不出来了。' }} />
                <GenerationStatus generation={quizGen} onRetry={() => { void generateQuiz(); }} layout="inline" tone="dark" className="mb-3" />
                <div className="flex gap-3">
                    {teachGen.running || askGen.running ? null : isTyping ? (
                        <div className="w-full h-12 flex items-center justify-center text-white/60 text-sm animate-pulse font-mono tracking-widest">
                            LECTURING...
                        </div>
                    ) : classroomState === 'finished' ? (
                        <button onClick={() => setMode('bookshelf')} className="flex-1 h-12 bg-emerald-500 hover:bg-emerald-400 text-white rounded-2xl font-bold shadow-lg shadow-emerald-900/20 active:scale-95 transition-all">
                            完成课程
                        </button>
                    ) : classroomState === 'q_and_a' ? (
                        <div className="w-full bg-white/10 rounded-2xl p-1 flex items-center border border-white/10">
                            <input 
                                value={userQuestion}
                                onChange={e => setUserQuestion(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void handleAskQuestion(); }}
                                placeholder="输入你的问题..."
                                className="flex-1 bg-transparent px-4 py-2 text-white text-sm outline-none placeholder:text-white/30"
                                autoFocus
                            />
                            <button onClick={() => { askRecords.delete(viewKey); askGen.dismiss(); setUserQuestion(''); setClassroomState('idle'); }} className="min-h-[40px] px-3 text-xs text-white/60">取消</button>
                            <button onClick={() => { void handleAskQuestion(); }} disabled={!userQuestion.trim()} className="min-h-[40px] bg-emerald-500 text-white px-5 rounded-xl text-xs font-bold ml-1 shadow-sm disabled:opacity-40">发送</button>
                        </div>
                    ) : (
                        <>
                            <button onClick={handleRegenerateChapter} className="w-12 h-12 bg-white/5 hover:bg-white/10 text-slate-400 rounded-2xl font-bold border border-white/10 active:scale-95 transition-all flex items-center justify-center" title="重新生成本章">
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" /></svg>
                            </button>
                            <button onClick={() => setClassroomState('q_and_a')} className="w-12 h-12 bg-white/10 hover:bg-white/20 text-white rounded-2xl font-bold border border-white/10 active:scale-95 transition-all flex items-center justify-center">
                                <Hand size={24} />
                            </button>
                            <button onClick={openQuizSetup} className="w-12 h-12 bg-amber-600/80 hover:bg-amber-500 text-white rounded-2xl font-bold border border-amber-400/30 active:scale-95 transition-all flex items-center justify-center" title="刷题">
                                <Notepad size={24} />
                            </button>
                            <button onClick={handleFinishChapter} className="flex-1 h-12 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl font-bold shadow-lg shadow-emerald-900/30 active:scale-95 transition-all flex items-center justify-center gap-2">
                                下一章 <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3" /></svg>
                            </button>
                        </>
                    )}
                </div>
            </div>

            {/* Quiz Setup Modal */}
            <Modal isOpen={quizShowSetup} title="刷题设置" onClose={() => setQuizShowSetup(false)} footer={
                <button onClick={generateQuiz} disabled={quizTypes.length === 0} className="w-full py-3 bg-amber-500 text-white font-bold rounded-2xl disabled:opacity-40">
                    开始出题
                </button>
            }>
                <div className="space-y-5">
                    <div className="text-xs text-slate-500">
                        当前章节: <span className="font-bold text-slate-700">{activeCourse?.chapters[activeCourse?.currentChapterIndex || 0]?.title}</span>
                    </div>

                    <div>
                        <label className="text-xs font-bold text-slate-500 uppercase mb-2 block">题型选择</label>
                        <div className="flex flex-wrap gap-2">
                            {([['choice', '选择题'], ['true_false', '判断题'], ['fill_blank', '填空题']] as const).map(([val, label]) => {
                                const isOn = quizTypes.includes(val);
                                return (
                                    <button key={val} onClick={() => setQuizTypes(prev => isOn ? prev.filter(t => t !== val) : [...prev, val])} className={`px-4 py-2 rounded-xl text-sm font-bold transition-all ${isOn ? 'bg-amber-500 text-white' : 'bg-slate-100 text-slate-500'}`}>
                                        {label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <div>
                        <label className="text-xs font-bold text-slate-500 uppercase mb-2 block">题目数量: {quizCount}</label>
                        <input type="range" min={3} max={15} value={quizCount} onChange={e => setQuizCount(Number(e.target.value))} className="w-full accent-amber-500" />
                        <div className="flex justify-between text-[11px] text-slate-500 mt-1">
                            <span>3题</span><span>15题</span>
                        </div>
                    </div>
                </div>
            </Modal>
            {confirmDialog}
        </div>
    );
};

export default StudyApp;
import { useAppShortcut } from '../utils/appShortcutLaunch';
import { AppID as ShortcutAppID } from '../types';
