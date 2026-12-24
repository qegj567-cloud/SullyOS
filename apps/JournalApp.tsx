import { loadCharacterContextMessages } from '../utils/chatContextRange';

import React, { useState, useEffect, useMemo, useRef, useDeferredValue } from 'react';
import { useOS } from '../context/OSContext';
import { DB } from '../utils/db';
import { CharacterProfile, DiaryEntry, StickerData, DiaryPage, MemoryFragment, type JournalAppearance } from '../types';
import { ContextBuilder } from '../utils/context';
import { processImage } from '../utils/file';
import Modal from '../components/os/Modal';
import TokenImg from '../components/os/TokenImg';
import { isImageValue } from '../utils/blobRef';
import { DEFAULT_STICKERS, placeReplyStickers, REPLY_STICKER_STRIP_TOP, stickerImageUrl } from '../utils/diaryStickers';
import { safeFetchJson, extractJson, extractContent } from '../utils/safeApi';
import { isTruncatedCompletionAtOutputLimit, MIN_FIXED_OUTPUT_TOKENS, outputLimitIncompleteMessage } from '../utils/outputLimit';
import { normalizeMessageContent } from '../utils/messageFormat';
import { injectMemoryPalace, ingestDiaryToPalace, resolveMemoryPalaceLlm, type DiaryIngestResult } from '../utils/memoryPalace/pipeline';
import { getRoomLabel } from '../utils/memoryPalace/types';
import { Sparkle, Archive } from '@phosphor-icons/react';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL } from '../components/character/CharacterGroupFilter';
import { trackEvent } from '../utils/analytics';
import JournalAppearanceButton, { JournalAppearanceStyle } from '../components/journal/JournalAppearanceEditor';
import JournalThemeArtwork from '../components/journal/JournalThemeArtwork';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import { warnOnSaveFailure } from '../utils/saveFailureNotice';
import { throwIfAborted } from '../utils/abortSignal';
import { runGeneration } from '../utils/generationRuns';
import { isProviderConsentDeclined } from '../utils/providerConsent';
import { useGeneration } from '../hooks/useGeneration';
import { recallRunInput, rememberRunInput } from '../utils/memoryRuns';
import GenerationStatus from '../components/os/GenerationStatus';
import BackButton from '../components/os/BackButton';
import SearchField from '../components/os/SearchField';
import SearchHighlight from '../components/os/SearchHighlight';
import { useKeptScroll } from '../hooks/useKeptScroll';
import { matchesSearch } from '../utils/textSearch';
import { findHitLine } from '../utils/searchHighlight';
import { twemojiUrl } from '../utils/twemoji';
import paperFibers from '../assets/textures/paper-fibers.png';

// --- Assets & Constants ---

const PAPER_STYLES = [
    { id: 'plain', name: '白纸', css: 'bg-white', text: 'text-slate-700' },
    { id: 'grid', name: '网格', css: 'bg-white', text: 'text-slate-700', style: { backgroundImage: 'linear-gradient(#e5e7eb 1px, transparent 1px), linear-gradient(90deg, #e5e7eb 1px, transparent 1px)', backgroundSize: '20px 20px' } },
    { id: 'dot', name: '点阵', css: 'bg-[#fffdf5]', text: 'text-slate-700', style: { backgroundImage: 'radial-gradient(#d1d5db 1px, transparent 1px)', backgroundSize: '20px 20px' } },
    { id: 'lined', name: '横线', css: 'bg-[#fefce8]', text: 'text-slate-700', style: { backgroundImage: 'repeating-linear-gradient(transparent, transparent 23px, #e5e7eb 23px, #e5e7eb 24px)' } },
    { id: 'dark', name: '夜空', css: 'bg-slate-800', text: 'text-white/90' },
    { id: 'pink', name: '少女', css: 'bg-pink-50', text: 'text-slate-700', style: { backgroundImage: 'radial-gradient(#fbcfe8 2px, transparent 2px)', backgroundSize: '30px 30px' } },
];

// 纸张按钮只有 32px，直接套整页的纹理只露出一两根线，四个按钮看起来一样；这里按比例缩小纹理当预览
const PAPER_SWATCH_PREVIEW: Record<string, React.CSSProperties> = {
    grid: { backgroundImage: 'linear-gradient(#cbd5e1 1px, transparent 1px), linear-gradient(90deg, #cbd5e1 1px, transparent 1px)', backgroundSize: '7px 7px', backgroundPosition: 'center' },
    dot: { backgroundImage: 'radial-gradient(#94a3b8 1px, transparent 1.2px)', backgroundSize: '6px 6px', backgroundPosition: 'center' },
    lined: { backgroundImage: 'repeating-linear-gradient(transparent, transparent 5px, #cbd5e1 5px, #cbd5e1 6px)' },
};

// 兜底：extractJson 都救不回来时，内容可能是「模型没按 JSON 写的散文」，也可能是
// 「破损到修不了的 JSON」。前者直接当正文用；后者不能把 { "text": "..." } 整段露出来。
// 这里做最后一层打捞：若内容像个带 text 字段的 JSON 对象，正则抠出 text 值并还原转义；
// 否则原样返回。
const salvageDiaryText = (raw: string): string => {
    const s = (raw || '').trim();
    if (!s.startsWith('{') || !/"text"\s*:/.test(s)) return s;
    const m = s.match(/"text"\s*:\s*"((?:\\.|[^"\\])*)"/);
    if (!m) return s;
    try {
        // 用 JSON.parse 还原 \n \" \\ 等转义，失败就手动替换常见转义
        return JSON.parse(`"${m[1]}"`);
    } catch {
        return m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
};

const DIARY_PAGE = 30;

// HELPER: Get local date string YYYY-MM-DD
const getLocalDateStr = () => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

const replyRunKey = (diaryId: string) => `journal:${diaryId}:reply`;
const archiveRunKey = (diaryId: string) => `journal:${diaryId}:archive`;

const JournalApp: React.FC = () => {
    const { closeApp, characters, activeCharacterId, apiConfig, addToast, userProfile, updateCharacter, memoryPalaceConfig, characterGroups, theme } = useOS();
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    // 预览草稿只活在当前 JournalApp 会话里，不写 theme/localStorage。状态放在
    // App 顶层，才能在选择页、列表页与书写页之间切换时继续预览同一套 CSS。
    const [previewJournalAppearance, setPreviewJournalAppearance] = useState<JournalAppearance | undefined>();
    const effectiveJournalAppearance = previewJournalAppearance || theme.journalAppearance;
    // 原本琥珀严格保留旧的单页结构；其它主题拥有各自的实体 / 设备版式。
    const effectiveJournalPreset = effectiveJournalAppearance?.preset || 'original';
    const journalUsesScrapbookLayout = effectiveJournalPreset !== 'original';
    // 主题和自写 CSS 会改几条栏的边框、外边距和定位，横屏时不再铺底（index.html 的 .sully-side-bleed）
    const journalOwnChrome = journalUsesScrapbookLayout || effectiveJournalAppearance?.customCss ? '' : undefined;
    // 「午夜记忆编辑器」的底栏是浅色，其余主题是深色
    const journalStatusStyle = effectiveJournalPreset === 'midnight'
        ? { tone: 'light', className: 'mx-4 mb-3' } as const
        : { tone: 'dark', className: 'mx-4 mb-3 !bg-[#3a3a3a] short:w-full short:mb-1.5' } as const;
    // 横屏把页签和工具按钮排成一行，正文多出一截高度。「午夜记忆编辑器」宽屏时底栏自己排成右侧一列，不参与
    const journalShortRow = effectiveJournalPreset === 'midnight'
        ? { bar: '', tabs: '' }
        : { bar: 'short:flex short:flex-wrap short:items-center', tabs: 'short:flex-1 short:min-w-0 short:mb-0 short:gap-2' };
    const journalLayoutClass = journalUsesScrapbookLayout
        ? ` sully-journal-designed sully-journal-theme-${effectiveJournalPreset}`
        : '';
    const journalAppearanceButtonProps = {
        previewAppearance: previewJournalAppearance,
        isPreviewing: Boolean(previewJournalAppearance),
        onStartPreview: setPreviewJournalAppearance,
        onCancelPreview: () => setPreviewJournalAppearance(undefined),
    };

    const [mode, setMode] = useState<'select' | 'calendar' | 'write'>('select');
    const [selectedChar, setSelectedChar] = useState<CharacterProfile | null>(null);
    const [journalGroupId, setJournalGroupId] = useState<string>(GROUP_FILTER_ALL); // 选日记本页的分组筛选
    const [diaries, setDiaries] = useState<DiaryEntry[]>([]);
    const diariesRef = useRef(diaries);
    diariesRef.current = diaries;
    const [currentEntry, setCurrentEntry] = useState<DiaryEntry | null>(null);
    const [selectedDate, setSelectedDate] = useState<string>(getLocalDateStr());
    // 生成要等很久，期间用户可能换了角色或翻到别的日记；结果回来时按这两个值判断界面还在不在原处
    const selectedCharIdRef = useRef<string | null>(null);
    selectedCharIdRef.current = selectedChar?.id ?? null;
    const currentEntryIdRef = useRef<string | null>(null);
    currentEntryIdRef.current = currentEntry?.id ?? null;


    const [diarySearch, setDiarySearch] = useState('');
    const [diaryLimit, setDiaryLimit] = useState(DIARY_PAGE);
    const diaryScroll = useKeptScroll(mode === 'calendar');
    const changeDiarySearch = (next: string) => {
        setDiarySearch(next);
        setDiaryLimit(DIARY_PAGE);
        diaryScroll.scrollToTop();
    };
    useEffect(() => { changeDiarySearch(''); }, [selectedChar?.id]);
    const deferredDiarySearch = useDeferredValue(diarySearch).trim();
    const listedDiaries = useMemo(() => {
        if (!deferredDiarySearch) return diaries.map(diary => ({ diary, hitPage: -1 }));
        // 依次是用户和角色的正文，hitPage 是命中处所在的那页
        return diaries.map(diary => ({ diary, pages: [diary.userPage.text, diary.charPage?.text || ''] }))
            .filter(({ pages }) => matchesSearch(pages.join(' '), deferredDiarySearch))
            .map(({ diary, pages }) => ({ diary, hitPage: findHitLine(pages, deferredDiarySearch) }));
    }, [diaries, deferredDiarySearch]);

    // Editor State
    // 状态跟着这一篇走：离开页面、翻到别的日记再回来，仍看得到在写、仍能停
    const refreshOpenDiary = () => { void reloadOpenDiary().catch(error => console.warn('[Journal] 日记刷新失败', error)); };
    const replyRun = useGeneration(replyRunKey(currentEntry?.id || ''), { onSettled: refreshOpenDiary });
    const archiveRun = useGeneration(archiveRunKey(currentEntry?.id || ''), { onSettled: refreshOpenDiary });
    const isThinking = replyRun.running;
    const [archiveResult, setArchiveResult] = useState<{
        date: string;
        charName: string;
        summary: string;
        summaryOrigin: 'palace_bullets' | 'prose_fallback';
        palace: DiaryIngestResult | null;
    } | null>(null);
    const [showStickerPanel, setShowStickerPanel] = useState(false);
    const [activeTab, setActiveTab] = useState<'user' | 'char'>('user'); // View Tab
    const [hideCharStickers, setHideCharStickers] = useState(false); // Toggle to hide char stickers
    
    // Sticker Interaction State
    const [draggingSticker, setDraggingSticker] = useState<string | null>(null);
    const [selectedStickerId, setSelectedStickerId] = useState<string | null>(null); // For resizing/deleting
    const [resizingSticker, setResizingSticker] = useState<string | null>(null);
    const paperRef = useRef<HTMLDivElement>(null);
    
    // Custom Stickers State (Separate from Chat Emojis)
    const [customStickers, setCustomStickers] = useState<{name: string, url: string}[]>([]);
    const [showImportModal, setShowImportModal] = useState(false);
    const [importText, setImportText] = useState('');
    const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    // --- Data Loading ---

    useEffect(() => {
        if (characters.length > 0 && activeCharacterId) {
            const initial = characters.find(c => c.id === activeCharacterId);
            if (initial) {
                setSelectedChar(initial);
                setMode('calendar');
                loadDiaries(initial.id);
            }
        }
        // Load custom stickers from new journal store
        DB.getJournalStickers().then(setCustomStickers);
    }, [activeCharacterId]);

    const loadDiaries = async (charId: string) => {
        const list = await DB.getDiariesByCharId(charId);
        setDiaries(list.sort((a, b) => b.date.localeCompare(a.date)));
    };

    /** 生成结束后按库里最新的刷新；编辑器里还没保存的正文、贴纸和信纸留着，只补后台写好的几项 */
    const reloadOpenDiary = async () => {
        const charId = selectedCharIdRef.current;
        if (!charId) return;
        const known = diariesRef.current.find(item => item.id === currentEntryIdRef.current);
        await loadDiaries(charId);
        const latest = (await DB.getDiariesByCharId(charId)).find(item => item.id === currentEntryIdRef.current);
        // 角色页只在后台真的写过新内容时才换：停止、失败、归档都没动它，编辑器里刚挪的贴纸要留着
        const rewritten = JSON.stringify(latest?.charPage) !== JSON.stringify(known?.charPage);
        if (latest) setCurrentEntry(prev => prev?.id === latest.id
            ? { ...prev, charPage: rewritten ? latest.charPage : prev.charPage, chatCardMessageId: latest.chatCardMessageId, isArchived: latest.isArchived } : prev);
    };

    const handleCharSelect = (char: CharacterProfile) => {
        setSelectedChar(char);
        setMode('calendar');
        loadDiaries(char.id);
    };
    useAppShortcut(ShortcutAppID.Journal, (intent, isCurrent) => {
        const target = characters.find(c => c.id === intent.characterId);
        setSelectedChar(target || null); setCurrentEntry(null); setDiaries([]);
        setMode(target ? 'calendar' : 'select');
        if (target) void DB.getDiariesByCharId(target.id).then(items => {
            if (isCurrent()) setDiaries(items.sort((a, b) => b.date.localeCompare(a.date)));
        }).catch(() => { if (isCurrent()) addToast('日记读取失败，请重试', 'error'); });
    });

    const openEntry = (date: string) => {
        const existing = diaries.find(d => d.date === date);
        if (existing) {
            setCurrentEntry(existing);
            // Default to char tab if they replied
            setActiveTab(existing.charPage ? 'char' : 'user');
        } else {
            // New Entry — 打 autoSync=true, 后续不在列表里显示手动归档按钮
            setCurrentEntry({
                id: `diary-${Date.now()}`,
                charId: selectedChar!.id,
                date: date,
                userPage: { text: '', paperStyle: 'grid', stickers: [] },
                timestamp: Date.now(),
                isArchived: false,
                autoSync: true,
            });
            setActiveTab('user');
        }
        setMode('write');
        setSelectedDate(date);
        setSelectedStickerId(null); // Reset selection
        trackEvent('进入日记书写页');
    };

    // --- Editor Logic ---

    const updatePage = (updates: Partial<DiaryEntry['userPage']>, side: 'user' | 'char' = 'user') => {
        if (!currentEntry) return;
        const targetPage = side === 'user' ? 'userPage' : 'charPage';
        
        // If char page doesn't exist yet, init it
        let pageData = currentEntry[targetPage] || { text: '', paperStyle: 'plain', stickers: [] };
        
        setCurrentEntry(prev => {
            if (!prev) return null;
            return {
                ...prev,
                [targetPage]: { ...pageData, ...updates }
            };
        });
    };

    const addSticker = (url: string) => {
        const side = activeTab;
        const targetPage = side === 'user' ? currentEntry?.userPage : currentEntry?.charPage;
        if (!targetPage && side === 'char') return;

        const newSticker: StickerData = {
            id: `st-${Date.now()}-${Math.random()}`,
            url,
            x: 50,
            y: 50,
            rotation: (Math.random() - 0.5) * 40,
            scale: 1.0 // Default scale
        };
        
        const currentStickers = targetPage?.stickers || [];
        updatePage({ stickers: [...currentStickers, newSticker] }, side);
        setShowStickerPanel(false);
        trackEvent('往日记页贴一张贴纸', { kind: DEFAULT_STICKERS.includes(url) ? 'default' : 'custom' });
    };

    const handleImportStickers = async () => {
        if (!importText.trim()) return;
        const lines = importText.split('\n');
        let count = 0;
        for (const line of lines) {
            const parts = line.split('--');
            if (parts.length >= 2) {
                const name = parts[0].trim();
                const url = parts.slice(1).join('--').trim();
                if (name && url) {
                    await DB.saveJournalSticker(name, url); // Changed Store
                    count++;
                }
            }
        }
        setCustomStickers(await DB.getJournalStickers()); // Changed Store
        setImportText('');
        setShowImportModal(false);
        addToast(`成功添加 ${count} 个贴纸`, 'success');
        trackEvent('导入自定义贴纸');
    };

    const handleDeleteStickerAsset = async (sticker: {name: string, url: string}) => {
        const ok = await requestConfirm({
            title: '删除贴纸素材',
            message: (
                <>
                    <img src={sticker.url} alt="" className="block w-16 h-16 object-contain rounded-lg bg-slate-100 border mb-2" />
                    确定要删除此贴纸素材吗？已用于日记的贴纸不受影响。
                </>
            ),
            confirmText: '删除',
            variant: 'danger',
        });
        if (!ok) return;
        await DB.deleteJournalSticker(sticker.name); // Changed Store
        setCustomStickers(prev => prev.filter(s => s.name !== sticker.name));
        addToast('贴纸已删除', 'success');
        trackEvent('删除一个自定义贴纸');
    };

    // 把一条 diary 序列化成 score_card payload（含纸张样式名等卡片显示需要的字段）
    const buildDiaryCardPayload = (entry: DiaryEntry, char: CharacterProfile) => {
        const userPaperName = PAPER_STYLES.find(p => p.id === entry.userPage.paperStyle)?.name || '白纸';
        const charPaperName = entry.charPage
            ? (PAPER_STYLES.find(p => p.id === entry.charPage!.paperStyle)?.name || '白纸')
            : '';
        return {
            type: 'diary_card',
            date: entry.date,
            charName: char.name,
            charAvatar: char.avatar || '',
            userName: userProfile.name,
            userText: entry.userPage.text,
            charText: entry.charPage?.text || '',
            userPaperStyle: entry.userPage.paperStyle,
            userPaperName,
            charPaperStyle: entry.charPage?.paperStyle || '',
            charPaperName,
            userStickerCount: entry.userPage.stickers?.length || 0,
            charStickerCount: entry.charPage?.stickers?.length || 0,
        };
    };

    // 把一条已有 charPage 的日记同步到聊天里（新建或更新 score_card）。
    // 没有 charPage → 不做任何事（单方面写的日记不进上下文，这是产品规则）。
    // 返回最终带 chatCardMessageId 的 entry，供调用方接着 setCurrentEntry/saveDiary。
    const syncDiaryCardToChat = async (entry: DiaryEntry, char: CharacterProfile): Promise<DiaryEntry> => {
        if (!entry.charPage) return entry;
        const cardData = buildDiaryCardPayload(entry, char);

        if (entry.chatCardMessageId) {
            try {
                await DB.updateMessage(entry.chatCardMessageId, JSON.stringify(cardData));
                await DB.updateMessageMetadata(entry.chatCardMessageId, prev => ({
                    ...(prev || {}),
                    scoreCard: cardData,
                    source: 'journal-exchange',
                }));
                return entry;
            } catch (e) {
                console.warn('🗒 [Journal] 已存在的卡片更新失败, 重新创建:', e);
            }
        }
        const newId = await DB.saveMessage({
            charId: char.id,
            role: 'system',
            type: 'score_card',
            content: JSON.stringify(cardData),
            metadata: { scoreCard: cardData, source: 'journal-exchange' },
        });
        return { ...entry, chatCardMessageId: newId };
    };

    const saveEntry = async (options: { silent?: boolean } = {}) => {
        if (!currentEntry || !selectedChar) return;
        // 若该日记已经在聊天里有卡片（char 回复过 + 自动发送过），保存时同步更新卡片
        let toSave = currentEntry;
        if (currentEntry.chatCardMessageId && currentEntry.charPage) {
            toSave = await syncDiaryCardToChat(currentEntry, selectedChar);
        }
        // 角色页和归档标记可能在编辑期间由后台写好，编辑器手上没有时沿用库里的
        const saved = await DB.updateDiary(toSave.id, latest => ({
            ...toSave,
            charPage: toSave.charPage ?? latest.charPage,
            chatCardMessageId: toSave.chatCardMessageId ?? latest.chatCardMessageId,
            isArchived: toSave.isArchived || latest.isArchived,
        }));
        if (!saved) await DB.saveDiary(toSave);
        if (toSave !== currentEntry) setCurrentEntry(toSave);
        await loadDiaries(toSave.charId);
        if (!options.silent) addToast('日记已保存', 'success');
    };

    const handleDeleteDiary = async (deletingDiary: DiaryEntry) => {
        if (!selectedChar) return;
        const ok = await requestConfirm({
            title: '删除日记',
            message: `确定删除 ${deletingDiary.date} 的日记吗？删除后无法恢复。`,
            confirmText: '删除',
            variant: 'danger',
        });
        if (!ok) return;
        // 同步删除聊天里的卡片（如果之前发过）
        if (deletingDiary.chatCardMessageId) {
            try { await DB.deleteMessage(deletingDiary.chatCardMessageId); }
            catch (e) { console.warn('🗒 [Journal] 卡片删除失败 (可能已不存在):', e); }
        }
        await DB.deleteDiary(deletingDiary.id);
        await loadDiaries(selectedChar.id);
        addToast('日记已删除', 'success');
        trackEvent('删除一篇日记');
    };

    // --- Interaction Logic (Move, Resize, Delete) ---

    // 1. Selection
    const selectSticker = (e: React.MouseEvent | React.TouchEvent, id: string) => {
        e.stopPropagation();
        setSelectedStickerId(id);
    };

    // 2. Remove Sticker from Page
    const removeStickerFromPage = (id: string) => {
        const targetPage = activeTab === 'user' ? currentEntry?.userPage : currentEntry?.charPage;
        if (!targetPage) return;
        const updated = targetPage.stickers.filter(s => s.id !== id);
        updatePage({ stickers: updated }, activeTab);
        setSelectedStickerId(null);
        trackEvent('从日记页撕掉一张贴纸');
    };

    // 3. Pointer Handlers (Move & Resize)
    const handlePointerDown = (e: React.PointerEvent, stickerId: string, action: 'move' | 'resize') => {
        // Allow editing on char page too now
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        
        if (action === 'move') {
            setDraggingSticker(stickerId);
            setSelectedStickerId(stickerId); // Select on drag start
        } else {
            setResizingSticker(stickerId);
        }
    };

    const handlePointerMove = (e: React.PointerEvent) => {
        if ((!draggingSticker && !resizingSticker) || !paperRef.current || !currentEntry) return;

        const rect = paperRef.current.getBoundingClientRect();
        
        const targetPage = activeTab === 'user' ? currentEntry.userPage : currentEntry.charPage;
        if (!targetPage) return;

        // Logic for Moving
        if (draggingSticker) {
            const x = ((e.clientX - rect.left) / rect.width) * 100;
            const y = ((e.clientY - rect.top) / rect.height) * 100;
            const clampedX = Math.max(0, Math.min(100, x));
            const clampedY = Math.max(0, Math.min(100, y));

            const updatedStickers = targetPage.stickers.map(s => 
                s.id === draggingSticker ? { ...s, x: clampedX, y: clampedY } : s
            );
            updatePage({ stickers: updatedStickers }, activeTab);
        }

        // Logic for Resizing
        if (resizingSticker) {
            const sticker = targetPage.stickers.find(s => s.id === resizingSticker);
            if (!sticker) return;

            // Simple scale logic based on distance from center of sticker (simulated by pointer position relative to paper)
            const dx = (e.clientX - rect.left) - (sticker.x / 100 * rect.width);
            const dy = (e.clientY - rect.top) - (sticker.y / 100 * rect.height);
            const dist = Math.sqrt(dx*dx + dy*dy);
            
            // Assume 50px is scale 1
            const newScale = Math.max(0.2, Math.min(3.0, dist / 40));
            
            const updatedStickers = targetPage.stickers.map(s => 
                s.id === resizingSticker ? { ...s, scale: newScale } : s
            );
            updatePage({ stickers: updatedStickers }, activeTab);
        }
    };

    const handlePointerUp = (e: React.PointerEvent) => {
        setDraggingSticker(null);
        setResizingSticker(null);
        e.currentTarget.releasePointerCapture(e.pointerId);
    };

    const handleBackgroundClick = () => {
        setSelectedStickerId(null); // Deselect when clicking background
    };

    // Long press handler for drawer items
    const handleDrawerTouchStart = (s: {name: string, url: string}) => {
        longPressTimer.current = setTimeout(() => {
            void handleDeleteStickerAsset(s);
        }, 600);
    };

    const handleDrawerTouchEnd = () => {
        if (longPressTimer.current) {
            clearTimeout(longPressTimer.current);
            longPressTimer.current = null;
        }
    };

    // --- AI Interaction ---

    const handleExchange = async (retry = false) => {

        if (!currentEntry || !selectedChar || !apiConfig.apiKey) {
            addToast('配置错误或内容为空', 'error');
            return;
        }
        if (!currentEntry.userPage.text.trim()) {
            addToast('请先写下今天的日记', 'info');
            return;
        }

        const isRewrite = Boolean(currentEntry.charPage);
        // 重试不再问一遍；失败之后又手改过角色页的，要重新确认
        const confirmedKey = `${replyRunKey(currentEntry.id)}:confirmed`;
        const currentPage = JSON.stringify(currentEntry.charPage);
        if (isRewrite && !(retry && recallRunInput(confirmedKey) === currentPage)) {
            const confirmed = await requestConfirm({
                title: '重新写角色日记？',
                message: '现有的角色日记回复与上面贴的贴纸将被覆盖。',
                confirmText: '重新写',
                variant: 'warning',
            });
            if (!confirmed) return;
        }
        rememberRunInput(confirmedKey, currentPage);
        trackEvent(isRewrite ? '重新生成角色日记' : '邀请角色交换日记');

        const label = isRewrite ? `正在请 ${selectedChar.name} 重新撰写日记` : `正在请 ${selectedChar.name} 写交换日记`;
        const written = await replyRun.run(label, async gen => {
            // 生成前仍要把用户页草稿落库，但这是重写流程的内部步骤，不能冒充用户
            // 主动点了“保存”。旧代码在这里直接 saveEntry()，于是循环按钮先弹“日记已保存”。
            await saveEntry({ silent: true });
            await gen.wait(injectMemoryPalace(selectedChar, undefined, currentEntry.userPage.text));
            const characterContextInput = { char: selectedChar, user: userProfile };
            let systemPrompt = '';

            const styleOptions = PAPER_STYLES.map(p => p.id).join(', ');
            const defaultStickers = DEFAULT_STICKERS.join(' ');
            const customStickerContext = customStickers.length > 0 
                ? `Custom Stickers (Name: URL): \n${customStickers.map(s => `- ${s.name}: ${s.url}`).join('\n')}`
                : '';

            // 这一篇之前同步到聊天的卡片里就是旧回复，重写时不能让模型照着它写
            const recentMsgs = (await gen.wait(loadCharacterContextMessages(selectedChar)))
                .filter(message => message.id !== currentEntry.chatCardMessageId);
            // 用统一的 normalizeMessageContent 把消息转成可读文本，绝不能直接塞 m.content：
            // score_card（含上一次交换日记同步进来的卡片）的 content 是整段 JSON，里面带
            // charAvatar 的 base64 data URL + 双方日记全文。重新生成时这张卡已在历史里，
            // 直接 dump 原始 content 会把 base64 头像和 JSON 结构整个灌进 prompt，
            // 造成 token 异常膨胀。normalize 后日记卡会被压成一行摘要，不再泄漏 base64/JSON。
            const recentContext = recentMsgs.map(m => {
                const content = normalizeMessageContent(m, selectedChar.name, userProfile.name);
                return `[${new Date(m.timestamp).toLocaleTimeString()}] ${m.role === 'user' ? 'User' : 'You'}: ${content}`;
            }).join('\n');

            systemPrompt += `### [Exchange Diary Mode Instructions]
你正在和用户进行【交换日记】互动。

### 关键：最近发生的互动 (Recent Context)
这是你们最近在聊天软件或见面时的对话记录。请**务必**阅读这些记录，并在日记中提及今天发生的具体事情（例如聊过的话题、去过的地方、用户发过的图片）。
不要只写空泛的回复，还要说一些用户不知道的，你自己没有说过的想法，和你自己独立于用户经历过的今天的事情。
[RECENT LOGS START]
${recentContext}
[RECENT LOGS END]

### 任务
1. 阅读用户今天的日记 (${currentEntry.date})。
2. 以你的角色口吻写一篇**回复日记**。
   - 首先结合上文的聊天记录，回应用户的内容。
   - 最重要的是分享你的生活，此条为必须项**务必说至少一件用户不知道的，你今天做的事情，尽量与用户无关！用户希望看到角色完全独立的一面**。
   - 语言风格在符合设定的基础上，应该更加书面化和诗意，不过一切以角色性格优先。
3. 选择适合你心情的信纸和贴纸。

### 关于贴纸 (Stickers)
你可以使用默认的 Emoji，也可以使用【Custom Stickers】。
${customStickerContext}
如果要使用 Custom Sticker，请将 URL 直接放入返回的 stickers 数组中。

### 输出格式 (必须是纯 JSON)
- 只输出这个 JSON 对象本身，前后不要有任何多余文字。
- text 是一个 JSON 字符串：内部的换行必须写成 \\n，引号必须写成 \\"，反斜杠必须写成 \\\\。**绝对不要**在字符串里直接放真实换行或未转义的引号，否则会解析失败。
Structure:
{
  "text": "日记正文第一段\\n\\n第二段...",
  "paperStyle": "one of: ${styleOptions}",
  "stickers": ["sticker1", "http://custom-sticker-url..."] (从默认列表或 Custom Stickers 中选0-3个)
}`;

            const data = await safeFetchJson(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
                method: 'POST',
                signal: gen.signal,
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
                body: JSON.stringify({
                    model: apiConfig.model,
                    messages: (await ContextBuilder.buildCharacterRequest({ ...characterContextInput, scene: 'apps.journal' }, [
                        { role: 'system', content: systemPrompt },
                        { role: 'user', content: `Users Diary:\n${currentEntry.userPage.text}` }
                    ])),
                    temperature: 0.85
                }),
            }, 0, 0, {
                appId: 'journal',
                appName: '交换日记',
                charId: selectedChar.id,
                charName: selectedChar.name,
                purpose: '交换日记回信',
            });
            let content = extractContent(data);
            // 空正文不能存成空白日记页，重写时会盖掉原来那一页
            if (!content) throw new Error('模型未返回日记正文。请重试，或更换模型。');
            content = content.replace(/```json/g, '').replace(/```/g, '').trim();
            
            // Claude 常返回未转义特殊字符（引号 / 反斜杠 / 换行）的 JSON，裸 JSON.parse 会炸。
            // 旧代码一炸就把整段原始 JSON（{ "text": ... } 带字面量 \n）直接塞进日记正文，
            // 这就是「交换日记掉格式」的现象。先走 extractJson 的多层容错；连它都解析不出来
            // （模型压根没按 JSON 写、直接写了散文）才把内容当纯文本兜底，兜底时再剥一层
            // 可能残留的 JSON 外壳，保证任何情况下都不会把 { "text": ... } 露给用户。
            let parsed: any = extractJson(content);
            if (!parsed || typeof parsed.text !== 'string') {
                parsed = { text: salvageDiaryText(content), paperStyle: 'plain', stickers: [] };
            }

            const charStickers = placeReplyStickers(parsed.stickers || []);

            const charPage: DiaryPage = {
                text: parsed.text || '',
                paperStyle: PAPER_STYLES.find(p => p.id === parsed.paperStyle)?.id || 'plain',
                stickers: charStickers
            };

            gen.commit();
            // 只补角色页：等待期间保存过的信纸、贴纸和归档标记都以库里最新的为准
            const updatedEntry = await DB.updateDiary(currentEntry.id, latest => ({ ...latest, charPage }));
            if (!updatedEntry) {
                addToast('日记已删除，角色回复未保存', 'info');
                return false;
            }
            // 自动发送 / 同步到聊天：char 有回复 → 卡片落地到对应角色的聊天历史。
            // 重交换（同一日记重新让 char 写回复）会复用已有 chatCardMessageId 走更新而不是再创建一条。
            const { chatCardMessageId } = await syncDiaryCardToChat(updatedEntry, selectedChar);
            if (chatCardMessageId !== updatedEntry.chatCardMessageId) {
                await DB.updateDiary(currentEntry.id, latest => ({ ...latest, chatCardMessageId }));
            }
            addToast(isRewrite ? '角色日记已重新写好 · 已同步至聊天' : '对方已回复 · 已同步至聊天', 'success');
            return true;
        });
        // 结果由 onSettled 按库里最新的刷新；翻到角色页只在用户还停在这本、这一篇时做
        const stillOnSameChar = selectedCharIdRef.current === selectedChar.id;
        if (written && stillOnSameChar && currentEntryIdRef.current === currentEntry.id) setActiveTab('char');
    };

    // 手动归档: 把一条日记总结成神经链接条目 (char.memories), 跟 chatapp 的自动归档对齐 —
    //   - 开了记忆宫殿: 走副 API extractMemoriesFromBuffer 一次提取多条 MemoryNode → 节点入宫,
    //     同一组节点 bullets 化拼成 MemoryFragment 写 char.memories (mood='diary_palace')。
    //     不再调主 API。神经链接里那条 bullets 跟宫殿节点严格一比一对应。
    //   - 没开记忆宫殿 / 副 API 缺失 / 副 API 没提取出: 回落主 API + 升级 prompt 出 150~300 字
    //     散文式总结 → 写 char.memories (mood='diary')。这条沿用老路径升级版。
    //
    // mood 用 'diary_palace' / 'diary' 跟 chatapp 自动归档的 'palace' 区分,
    // 避免被 mergePalaceFragmentsIntoMemories 误合并到当天聊天那条 palace bullets 里。
    // 召回链路不看 mood,只是元数据 / UI 徽章,所以两种 mood 都正常进 chat 上下文。
    const handleArchiveDiary = async (diary: DiaryEntry) => {
        if (!selectedChar || diary.isArchived) return;
        if (!apiConfig.apiKey) { addToast('请先配置主 API', 'error'); return; }
        if (!diary.userPage.text.trim() && !diary.charPage?.text?.trim()) {
            addToast('日记内容为空,无法归档', 'info');
            return;
        }

        trackEvent('归档日记进神经链接');

        // 主 API 散文式总结 — 当宫殿没开 / 副 API 缺失 / 提取为空时的 fallback
        const generateProseSummary = async (signal: AbortSignal): Promise<string> => {
            const characterContextInput = { char: selectedChar, user: userProfile };

            const charPart = diary.charPage?.text?.trim() || '(对方没有回复)';
            const prompt = `

### [系统指令: 交换日记归档]
当前任务: 把这篇【交换日记】(日期 ${diary.date}) 总结成一段对你 (${selectedChar.name}) 长期有效的记忆。

### 输入内容
${userProfile.name} 的那页:
"""
${diary.userPage.text || '(空白页)'}
"""

你 (${selectedChar.name}) 的回复页:
"""
${charPart}
"""

### 输出要求
1. **第一人称**: 全程用"我"称呼自己,用"${userProfile.name}"称呼对方,不要写成第三视角叙述。
2. **要点齐全**: 至少覆盖以下信息 (有就写,没有就跳过,不要生造):
   - ${userProfile.name} 那天的关键事件 / 心情 / 提到的人或物
   - 我对这些内容的反应、共鸣、或心里没说出口的想法
   - 我在自己那页里分享的、属于我自己的事
   - 如果出现任何承诺、约定、未解决的疑问,都要点名记录下来 (这些以后可能要兑现)
3. **细节胜过抽象**: 多说具体的事 (人名、地点、物件、当时的情绪),少用"我们度过了美好的一天"这种空话。
4. **篇幅**: 150~300 字之间的一段中文叙述,不要分段,不要列表,不要任何前缀和标题,直接出叙述。
`;
            const data = await safeFetchJson(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
                method: 'POST',
                signal,
                __sullyFixedOutputLimit: true,
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
                body: JSON.stringify({
                    model: apiConfig.model,
                    messages: (await ContextBuilder.buildCharacterRequest({ ...characterContextInput, scene: 'memory.summary' }, [{ role: 'user', content: prompt }])),
                    temperature: 0.4,
                    max_tokens: MIN_FIXED_OUTPUT_TOKENS,
                }),
            }, 0, 0, {
                appId: 'journal',
                appName: '交换日记',
                charId: selectedChar.id,
                charName: selectedChar.name,
                purpose: '日记归档总结',
            });
            // 半句总结不存：归档之后补不回来
            if (isTruncatedCompletionAtOutputLimit(data)) throw new Error(outputLimitIncompleteMessage(true));
            let s = extractContent(data);
            s = s.replace(/^["'「『]|["'」』]$/g, '').trim();
            if (!s) throw new Error('模型返回空内容。日记未归档，请重试。');
            return s;
        };

        const result = await runGeneration(archiveRunKey(diary.id), '正在归档日记', async gen => {
            // 总结用的是编辑器里的内容，先把它落库，归档标记才打在同一份上
            await saveEntry({ silent: true });
            // 1. 如果开了宫殿,先走副 API 一次提取,成败决定神经链接走哪条路径
            let palaceResult: DiaryIngestResult | null = null;
            if (selectedChar.memoryPalaceEnabled) {
                try {
                    palaceResult = await ingestDiaryToPalace(
                        selectedChar,
                        diary.date,
                        diary.userPage.text,
                        diary.charPage?.text || '',
                        { ...resolveMemoryPalaceLlm(memoryPalaceConfig?.lightLLM, apiConfig), signal: gen.signal },
                        userProfile.name,
                    );
                } catch (e: any) {
                    throwIfAborted(gen.signal);
                    if (isProviderConsentDeclined(e)) throw e;
                    console.warn('🏰 [Journal] 入宫失败:', e);
                    palaceResult = null;
                }
            } else {
                palaceResult = { status: 'palace_disabled' };
            }

            // 2. 决定神经链接那条的 summary / mood
            //    宫殿成功 (status==='done' 且 nodes 非空) → bullets 化, mood='diary_palace'
            //    其它一切情况 → 主 API 散文 fallback, mood='diary'
            let summary: string;
            let mood: string;
            let summaryOrigin: 'palace_bullets' | 'prose_fallback';
            if (palaceResult && palaceResult.status === 'done' && palaceResult.nodes.length > 0) {
                summary = palaceResult.nodes
                    .map(n => `- ${(n.content || '').replace(/\n/g, ' ').trim()}`)
                    .filter(line => line.length > 2)
                    .join('\n');
                mood = 'diary_palace';
                summaryOrigin = 'palace_bullets';
            } else {
                summary = await generateProseSummary(gen.signal);
                mood = 'diary';
                summaryOrigin = 'prose_fallback';
            }

            // 3. 神经链接 (char.memories): date 对齐到日记当天
            const newMem: MemoryFragment = {
                id: `mem-diary-${Date.now()}`,
                date: diary.date,
                summary,
                mood,
            };
            gen.commit();
            // 4. 记忆与归档标记同一事务落库：只标记没写记忆的话，这篇日记再也没有入口补归档
            if (!await DB.archiveDiary(diary.id, newMem)) {
                addToast('日记或角色已删除，或日记已归档，本次总结未保存', 'info');
                return undefined;
            }
            // 库里已经有了，这里把同一条并进内存里的最新资料，云端快照等连带也从这条路走
            warnOnSaveFailure(updateCharacter(selectedChar.id, latest => (
                (latest.memories || []).some(memory => memory.id === newMem.id) ? {} : { memories: [...(latest.memories || []), newMem] }
            )), '[Journal] 归档记忆同步到内存后再存失败');
            return { summary, summaryOrigin, palaceResult };
        });

        // 5. 弹窗展示归档全貌；已经换到别的日记本就不打扰
        if (result && selectedCharIdRef.current === selectedChar.id) {
            setArchiveResult({
                date: diary.date,
                charName: selectedChar.name,
                summary: result.summary,
                summaryOrigin: result.summaryOrigin,
                palace: result.palaceResult,
            });
        }
    };

    // --- Renderers ---

    const renderPage = (page: DiaryPage, side: 'user' | 'char') => {
        const style = PAPER_STYLES.find(s => s.id === page.paperStyle) || PAPER_STYLES[0];
        const isInteractive = true; // Always interactive now for editing

        return (
            <div 
                ref={side === activeTab ? paperRef : undefined}
                className={`sully-journal-paper sully-journal-paper-${side} relative w-full h-full shadow-md transition-all duration-300 overflow-hidden ${style.css} flex flex-col rounded-3xl touch-none`}
                style={{ ...style.style }}
                onPointerMove={isInteractive && side === activeTab ? handlePointerMove : undefined}
                onPointerUp={isInteractive && side === activeTab ? handlePointerUp : undefined}
                onPointerLeave={isInteractive && side === activeTab ? handlePointerUp : undefined}
                onClick={handleBackgroundClick}
            >
                {/* Content Container */}
                <div className="sully-journal-page-content flex-1 p-6 short:py-3 relative z-10 flex flex-col"
                    style={side === 'char' && !hideCharStickers && page.stickers.some(s => s.y > REPLY_STICKER_STRIP_TOP) ? { maxHeight: `${REPLY_STICKER_STRIP_TOP}%` } : undefined}>
                    <div className="sully-journal-page-meta flex short-kb:hidden justify-between items-center mb-4 pb-2 short:mb-1 short:pb-1 border-b border-black/5 shrink-0">
                        <span className={`sully-journal-page-title text-xs font-bold uppercase tracking-widest opacity-50 ${style.text}`}>
                            {side === 'user' ? 'MY DIARY' : 'REPLY'}
                        </span>
                        <span className={`sully-journal-page-date text-[10px] opacity-40 font-mono ${style.text}`}>
                            {currentEntry?.date}
                        </span>
                    </div>

                    <textarea 
                        value={page.text}
                        onChange={e => updatePage({ text: e.target.value }, side)}
                        placeholder={side === 'user' ? "记录今天发生的事情..." : "等待回复..."}
                        className={`sully-journal-textarea flex-1 w-full bg-transparent resize-none outline-none leading-loose text-[16px] font-normal ${style.text} placeholder:opacity-30 no-scrollbar`}
                        readOnly={isThinking} 
                    />
                </div>

                {/* Stickers Layer */}
                {/* Check Hide Flag for Char Side */}
                {!(side === 'char' && hideCharStickers) && page.stickers.map(s => {
                    const isSelected = selectedStickerId === s.id;
                    const scale = s.scale || 1.0;
                    
                    return (
                        <div 
                            key={s.id} 
                            onPointerDown={(e) => handlePointerDown(e, s.id, 'move')}
                            onClick={(e) => selectSticker(e, s.id)}
                            className={`sully-journal-sticker absolute text-6xl select-none drop-shadow-md z-20 cursor-move ${draggingSticker === s.id ? 'opacity-90' : ''} transition-transform`}
                            style={{ 
                                left: `${s.x}%`, 
                                top: `${s.y}%`, 
                                transform: `translate(-50%, -50%) rotate(${s.rotation}deg) scale(${scale})`,
                                border: isSelected ? '2px dashed #3b82f6' : 'none',
                                borderRadius: '8px',
                                padding: '4px'
                            }}
                        >
                            {isImageValue(s.url) ? (
                                <TokenImg value={stickerImageUrl(s.url)} className="w-20 h-20 object-contain pointer-events-none" draggable={false} />
                            ) : s.url}

                            {/* Controls for Selected Sticker */}
                            {isSelected && (
                                <>
                                    {/* Delete Button (Top Right) */}
                                    <div 
                                        className="before:absolute before:-top-3 before:-right-3 before:-bottom-1 before:-left-1 before:content-[''] absolute -top-3 -right-3 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center text-xs shadow-md cursor-pointer pointer-events-auto"
                                        onClick={(e) => { e.stopPropagation(); removeStickerFromPage(s.id); }}
                                    >×</div>
                                    
                                    {/* Resize Handle (Bottom Right) */}
                                    <div 
                                        className="absolute -bottom-2 -right-2 w-5 h-5 bg-blue-500 rounded-full border-2 border-white shadow-md cursor-nwse-resize pointer-events-auto"
                                        onPointerDown={(e) => handlePointerDown(e, s.id, 'resize')}
                                    ></div>
                                </>
                            )}
                        </div>
                    );
                })}
                
                {/* Paper Texture Overlay (Subtle) */}
                {/* 图片地址经变量交给类名，不直接写内联背景：美化 CSS 不加 !important 也能换掉这层纹理 */}
                <div className="sully-journal-texture absolute inset-0 bg-[image:var(--journal-paper-fibers)] opacity-10 pointer-events-none z-0 mix-blend-multiply"
                    style={{ '--journal-paper-fibers': `url("${paperFibers}")` } as React.CSSProperties}></div>
            </div>
        );
    };

    const renderEmptyCharPage = () => (
        <div className="sully-journal-empty w-full h-full bg-[#252525] rounded-3xl border border-white/5 flex flex-col items-center justify-center text-white/40 gap-4 p-8 short:gap-2 short:p-3 text-center">
            <div className="opacity-20 animate-pulse"><img src={twemojiUrl('1f48c')} alt="letter" className="w-12 h-12" /></div>
            {isThinking ? (
                <div className="space-y-2">
                    <p className="text-sm font-medium text-amber-500">对方正在阅读你的日记...</p>
                    <div className="flex justify-center gap-1">
                        <div className="w-1.5 h-1.5 bg-amber-500 rounded-full animate-bounce"></div>
                        <div className="w-1.5 h-1.5 bg-amber-500 rounded-full animate-bounce delay-100"></div>
                        <div className="w-1.5 h-1.5 bg-amber-500 rounded-full animate-bounce delay-200"></div>
                    </div>
                    <button onClick={replyRun.stop} className={`min-h-[40px] px-5 rounded-full bg-white/10 text-white text-xs font-bold active:scale-95 transition-all ${replyRun.canStop ? '' : 'invisible'}`}>停止</button>
                </div>
            ) : (
                <>
                    <p className="text-sm">写完今天的日记，<br/>邀请 {selectedChar?.name} 和你交换。</p>
                    <button
                        onClick={() => void handleExchange()}
                        className="px-6 py-3 bg-amber-500 hover:bg-amber-400 text-white text-sm font-bold rounded-full shadow-[0_0_20px_rgba(245,158,11,0.3)] active:scale-95 transition-all mt-2"
                    >
                        邀请 TA 交换日记
                    </button>
                    <GenerationStatus tone="dark" generation={replyRun} onRetry={() => void handleExchange(true)} className="w-full text-left" />
                </>
            )}
        </div>
    );

    // 归档结果弹窗: 让用户清楚知道生成了哪些内容、被送去了哪里
    const archiveResultModal = archiveResult ? (() => {
        const p = archiveResult.palace;
        const userName = userProfile.name || '我';
        // 宫殿状态文案
        let palaceStatus: { tone: 'on' | 'off' | 'warn' | 'fail'; title: string; detail: string } = { tone: 'off', title: '', detail: '' };
        if (!p) {
            palaceStatus = { tone: 'fail', title: '记忆宫殿 · 写入失败', detail: '本次未能写入记忆宫殿，日记已存入神经链接。' };
        } else if (p.status === 'palace_disabled') {
            palaceStatus = { tone: 'off', title: '记忆宫殿 · 未开启', detail: `${archiveResult.charName} 未开启记忆宫殿，本次已按基础方式存入神经链接。如需更详细的记忆，请在角色设置中开启"记忆宫殿"后再归档。` };
        } else if (p.status === 'lightllm_missing') {
            palaceStatus = { tone: 'warn', title: '记忆宫殿 · 副 API 未配置', detail: '记忆宫殿的后台模型尚未配置，本次已按基础方式存入神经链接。如需完整功能，请前往「设置」配置。' };
        } else if (p.status === 'embedding_missing') {
            palaceStatus = { tone: 'warn', title: '记忆宫殿 · 嵌入模型未配置', detail: '嵌入模型尚未配置，本次已按基础方式存入神经链接。如需完整功能，请前往「设置」配置。' };
        } else if (p.status === 'empty_input') {
            palaceStatus = { tone: 'warn', title: '记忆宫殿 · 内容为空', detail: '日记两页均无正文，没有可写入的内容。' };
        } else if (p.status === 'extracted_none') {
            palaceStatus = { tone: 'warn', title: '记忆宫殿 · 副 API 未提取到内容', detail: '此日记中未找到需要单独记录的内容，日记本身已存入神经链接。' };
        } else {
            palaceStatus = {
                tone: 'on',
                title: `记忆宫殿 · 已写入 ${p.stored} 条${p.skipped > 0 ? ` (另有 ${p.skipped} 条与已有记忆重复)` : ''}`,
                detail: '此日记已整理为以下记忆，之后聊到相关内容时角色会回想起来；日期按日记当天记录。',
            };
        }

        const palaceNodes = (p && p.status === 'done') ? p.nodes : [];

        return (
            <Modal
                isOpen={true}
                title={`已归档 · ${archiveResult.date}`}
                onClose={() => setArchiveResult(null)}
            >
                <div className="space-y-3 text-sm text-slate-700 leading-relaxed max-h-[60vh] overflow-y-auto no-scrollbar pr-1">
                    {/* 顶部一行: 数据流向示意 */}
                    {archiveResult.summaryOrigin === 'palace_bullets' ? (
                        <div className="rounded-xl bg-gradient-to-r from-emerald-50 to-purple-50 border border-emerald-200/60 px-3 py-2 text-xs text-slate-600">
                            ✓ 本次归档已同时写入 <b className="text-emerald-700">神经链接</b> 和 <b className="text-purple-700">记忆宫殿</b>,
                            两处使用 <b>同一组提取内容</b> —— 本次提取的记忆会一并存入神经链接。
                        </div>
                    ) : (
                        <div className="rounded-xl bg-emerald-50/70 border border-emerald-100 px-3 py-2 text-xs text-slate-600">
                            本次归档仅写入 <b className="text-emerald-700">神经链接</b>, 内容为主 API 生成的散文式总结。原因见下方"记忆宫殿"部分。
                        </div>
                    )}

                    {/* 神经链接 */}
                    <div className="rounded-2xl border border-emerald-100 bg-emerald-50/70 px-4 py-3 space-y-2">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-bold tracking-widest uppercase text-emerald-700">● 神经链接</span>
                            <span className="text-[11px] text-emerald-700">写入 1 条 · 日期 {archiveResult.date}</span>
                        </div>
                        <p className="text-[13px] text-slate-700 leading-relaxed whitespace-pre-wrap" style={{ fontFamily: archiveResult.summaryOrigin === 'palace_bullets' ? 'inherit' : 'ui-serif, Georgia, serif' }}>
                            {archiveResult.summary}
                        </p>
                        <p className="text-xs text-emerald-700">
                            ↑ 此条会显示在「{archiveResult.charName}」的本月详细记录中, 并随聊天上下文自动发送给模型。
                            {archiveResult.summaryOrigin === 'palace_bullets'
                                ? ' 每个要点对应下方记忆宫殿中的一个节点。'
                                : ''}
                        </p>
                    </div>

                    {/* 记忆宫殿 */}
                    <div className={`rounded-2xl border px-4 py-3 space-y-2 ${
                        palaceStatus.tone === 'on' ? 'border-purple-100 bg-purple-50/70'
                        : palaceStatus.tone === 'off' ? 'border-slate-100 bg-slate-50'
                        : palaceStatus.tone === 'warn' ? 'border-amber-100 bg-amber-50/70'
                        : 'border-red-100 bg-red-50/70'
                    }`}>
                        <div className={`text-xs font-bold tracking-widest uppercase ${
                            palaceStatus.tone === 'on' ? 'text-purple-700'
                            : palaceStatus.tone === 'off' ? 'text-slate-500'
                            : palaceStatus.tone === 'warn' ? 'text-amber-700'
                            : 'text-red-600'
                        }`}>
                            ◆ {palaceStatus.title}
                        </div>
                        <p className="text-[12px] text-slate-600">{palaceStatus.detail}</p>
                        {palaceNodes.length > 0 && (
                            <div className="space-y-1.5 pt-1">
                                {palaceNodes.map((n, i) => (
                                    <div key={i} className="rounded-xl bg-white/80 border border-purple-100 px-3 py-2">
                                        <div className="flex items-center gap-2 mb-1">
                                            <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-purple-100 text-purple-700">{getRoomLabel(n.room, userName)}</span>
                                            <span className="text-[11px] font-mono text-purple-700">重要度 {n.importance}/10</span>
                                            {n.mood && <span className="text-[11px] text-slate-500">· {n.mood}</span>}
                                        </div>
                                        <p className="text-[12px] text-slate-700 leading-snug">{n.content}</p>
                                        {n.tags?.length > 0 && (
                                            <div className="flex flex-wrap gap-1 mt-1.5">
                                                {n.tags.slice(0, 6).map((t, ti) => (
                                                    <span key={ti} className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">#{t}</span>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </Modal>
        );
    })() : null;

    if (mode === 'select') {
        return (
            <div data-sully-own-chrome={journalOwnChrome} className={`sully-journal-root sully-journal-select h-full w-full bg-amber-50 flex flex-col font-light${journalLayoutClass}`}>
                <JournalAppearanceStyle appearance={effectiveJournalAppearance} />
                {archiveResultModal}
                <JournalThemeArtwork preset={effectiveJournalPreset} scene="select" />
                <div className="sully-side-bleed sully-journal-header border-b border-amber-100 bg-amber-50/80 backdrop-blur-sm sticky top-0 z-20 shrink-0" data-statusbar-tone={effectiveJournalPreset === 'sakura' ? 'light' : undefined} style={{ paddingTop: 'var(--chrome-top)' }}>
                    <div className="h-12 px-6 flex items-center justify-between">
                        <BackButton onClick={closeApp} aria-label="返回桌面" className="sully-journal-back text-amber-900" />
                        <span className="sully-journal-header-title font-bold text-amber-900 text-lg tracking-wide">选择日记本</span>
                        <JournalAppearanceButton compact {...journalAppearanceButtonProps} />
                    </div>
                </div>
                
                {/* 分组筛选（没建分组时不渲染），浅色米黄底 */}
                <CharacterGroupFilterBar characters={characters} groups={characterGroups}
                    value={journalGroupId} onChange={setJournalGroupId} className="sully-journal-group-filter px-6 pt-4 shrink-0" />
                <div className="sully-journal-notebook-grid p-6 grid grid-cols-2 gap-5 overflow-y-auto pb-20 no-scrollbar">
                    {filterCharactersByGroup(characters, characterGroups, journalGroupId).map(c => (
                        <div key={c.id} onClick={() => handleCharSelect(c)} className="sully-journal-notebook aspect-[3/4] bg-white rounded-r-2xl rounded-l-md border-l-4 border-l-amber-800 shadow-[2px_4px_12px_rgba(0,0,0,0.08)] p-4 flex flex-col items-center justify-center gap-3 cursor-pointer active:scale-95 transition-all relative overflow-hidden group">
                            <div className="absolute inset-y-0 left-0 w-2 bg-gradient-to-r from-black/10 to-transparent"></div>
                            <div className="sully-journal-notebook-avatar w-16 h-16 rounded-full p-[2px] border border-amber-100 bg-amber-50">
                                <TokenImg value={c.avatar} className="w-full h-full rounded-full object-cover" />
                            </div>
                            <span className="sully-journal-notebook-name font-bold text-amber-900 text-sm">{c.name}</span>
                            <span className="sully-journal-notebook-label text-[9px] text-amber-600 bg-amber-50 px-2 py-1 rounded-full font-mono uppercase tracking-wide">Journal</span>
                        </div>
                    ))}
                </div>
                {confirmDialog}
            </div>
        );
    }

    if (mode === 'calendar' && selectedChar) {
        return (
            <div data-sully-own-chrome={journalOwnChrome} className={`sully-journal-root sully-journal-calendar h-full w-full bg-white flex flex-col font-light relative${journalLayoutClass}`}>
                <JournalAppearanceStyle appearance={effectiveJournalAppearance} />
                {archiveResultModal}
                <JournalThemeArtwork preset={effectiveJournalPreset} scene="calendar" />
                <div className="sully-journal-calendar-hero sully-side-bleed pb-6 px-6 bg-amber-500 shadow-lg shrink-0 rounded-b-[2rem] z-20" data-statusbar-tone={['original', 'letterpress', 'sakura'].includes(effectiveJournalPreset) ? 'light' : undefined} style={{ paddingTop: 'max(3rem, var(--chrome-top))' }}>
                    <div className="flex justify-between items-start mb-4">
                         <BackButton onClick={() => setMode('select')} aria-label="返回日记本选择" className="sully-journal-back text-white/80 hover:text-white" />
                         <JournalAppearanceButton tone="dark" compact {...journalAppearanceButtonProps} />
                    </div>
                    <div className="sully-journal-calendar-heading text-white">
                        <div className="sully-journal-calendar-kicker text-xs opacity-70 uppercase tracking-widest font-bold mb-1">Exchange Diary</div>
                        <div className="sully-journal-calendar-title text-3xl font-bold tracking-tight">{selectedChar.name}</div>
                    </div>
                </div>

                <div {...diaryScroll.listProps} className="sully-journal-calendar-list flex-1 overflow-y-auto p-5 pb-20 no-scrollbar">
                    <button onClick={() => openEntry(getLocalDateStr())} className="sully-journal-new-entry w-full py-5 mb-8 border-2 border-dashed border-amber-200 rounded-2xl text-amber-500 font-bold flex items-center justify-center gap-2 hover:bg-amber-50 active:scale-95 transition-all">
                        <span className="text-xl">+</span> 写今天的日记
                    </button>
                    
                    {/* 部分主题把这一层的 div 排成两列，所以搜索框和按钮另放一个 div 并占满整行 */}
                    {(diaries.length > 10 || diarySearch) && (
                        <div className="mb-4">
                            <SearchField value={diarySearch} onChange={changeDiarySearch} aria-label="搜索日记" placeholder="搜索日记" className="col-span-full" />
                            {deferredDiarySearch && !listedDiaries.length && <p className="col-span-full py-10 text-center text-sm text-slate-500">未找到匹配的日记</p>}
                        </div>
                    )}
                    <div className="space-y-4">
                        {listedDiaries.slice(0, diaryLimit).map(({ diary: d, hitPage }) => (
                            <div key={d.id} onClick={() => { openEntry(d.date); if (hitPage >= 0) setActiveTab(hitPage === 0 ? 'user' : 'char'); }} className="sully-journal-entry flex items-center gap-4 p-4 rounded-2xl bg-white border border-slate-100 shadow-sm active:scale-95 transition-all hover:shadow-md cursor-pointer relative overflow-hidden group">
                                <div className="sully-journal-entry-accent absolute left-0 top-0 bottom-0 w-1 bg-amber-400"></div>
                                <div className="sully-journal-entry-date w-14 h-14 bg-amber-50 rounded-xl flex flex-col items-center justify-center text-amber-800 shrink-0 border border-amber-100">
                                    <span className="text-[10px] font-bold opacity-60">{d.date.split('-')[1]}月</span>
                                    <span className="text-xl font-bold leading-none">{d.date.split('-')[2]}</span>
                                </div>
                                <div className="flex-1 min-w-0">
                                    {hitPage >= 0 ? (
                                        <p className="sully-journal-entry-text text-sm text-slate-700 line-clamp-2 font-medium">
                                            {hitPage === 1 && `${selectedChar.name}：`}
                                            <SearchHighlight snippet text={hitPage === 0 ? d.userPage.text : d.charPage!.text} query={deferredDiarySearch} />
                                        </p>
                                    ) : (
                                        <p className="sully-journal-entry-text text-sm text-slate-700 truncate font-medium">{d.userPage.text || '(空)'}</p>
                                    )}
                                    <div className="flex justify-between items-center mt-1">
                                        <p className="sully-journal-entry-year text-xs text-slate-400 font-mono">{d.date.split('-')[0]}</p>
                                        <div className="sully-journal-entry-badges flex gap-2">
                                            {d.charPage && <span className="px-2 py-0.5 bg-green-100 text-green-600 rounded-full text-[9px] font-bold">已回复</span>}
                                            {d.chatCardMessageId && <span className="px-2 py-0.5 bg-emerald-50 text-emerald-500 rounded-full text-[9px] font-bold">同步聊天</span>}
                                            {d.isArchived && <span className="px-2 py-0.5 bg-amber-100 text-amber-600 rounded-full text-[9px] font-bold">已归档</span>}
                                        </div>
                                    </div>
                                </div>
                                {/* 归档按钮统一移到了"点进日记后的右上角". 列表保留删除按钮, 不重复入口. */}
                                <button
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        void handleDeleteDiary(d);
                                    }}
                                    className="relative before:absolute before:-inset-1 before:content-[''] w-8 h-8 rounded-full text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors flex items-center justify-center"
                                    title="删除日记"
                                    aria-label="删除日记"
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-4 h-4">
                                        <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
                                    </svg>
                                </button>
                            </div>
                        ))}
                    </div>
                    {listedDiaries.length > diaryLimit && (
                        <div className="mt-4">
                            <button type="button" onClick={() => setDiaryLimit(limit => limit + DIARY_PAGE)} className="col-span-full w-full min-h-[44px] rounded-2xl border border-slate-100 bg-white text-sm font-medium text-slate-600 shadow-sm">加载更多</button>
                        </div>
                    )}
                </div>

                {confirmDialog}
            </div>
        );
    }

    // --- WRITE MODE ---
    return (
        <div data-sully-own-chrome={journalOwnChrome} className={`sully-journal-root sully-journal-write h-full w-full bg-[#1a1a1a] flex flex-col relative overflow-hidden${journalLayoutClass}`}>
            <JournalAppearanceStyle appearance={effectiveJournalAppearance} />
            {archiveResultModal}
            <JournalThemeArtwork preset={effectiveJournalPreset} scene="write" />

            {/* Editor Header */}
            <div className="sully-side-bleed sully-journal-editor-header short-kb:hidden bg-[#1a1a1a]/90 backdrop-blur-md text-white shrink-0 z-30" data-statusbar-tone="light" style={{ paddingTop: 'var(--chrome-top)' }}>
                <div className="h-12 short:h-10 px-4 flex items-center justify-between">
                    <BackButton onClick={() => setMode('calendar')} aria-label="返回日记列表" className="sully-journal-back text-white/60 hover:text-white" />
                    <div className="flex gap-3">
                        <JournalAppearanceButton tone="dark" compact {...journalAppearanceButtonProps} />
                        {/* Toggle Char Sticker Visibility Button */}
                        {activeTab === 'char' && (
                            <button
                                onClick={() => setHideCharStickers(!hideCharStickers)}
                                className={`p-2 rounded-full transition-colors ${hideCharStickers ? 'bg-red-500/20 text-red-400' : 'bg-white/10 text-white/60'}`}
                                title={hideCharStickers ? "显示贴纸" : "隐藏贴纸"}
                            >
                                {hideCharStickers ? (
                                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M3.98 8.223A10.477 10.477 0 0 0 1.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.451 10.451 0 0 1 12 4.5c4.756 0 8.773 3.162 10.065 7.498a10.522 10.522 0 0 1-4.293 5.774M6.228 6.228 3 3m3.228 3.228 3.65 3.65m7.894 7.894L21 21m-3.228-3.228-3.65-3.65m0 0a3 3 0 1 0-4.243-4.243m4.242 4.242L9.88 9.88" /></svg>
                                ) : (
                                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z" /><path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" /></svg>
                                )}
                            </button>
                        )}

                        {currentEntry?.chatCardMessageId && (
                            <div className="px-3 py-1 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 flex items-center gap-1.5" title="该日记已自动同步为聊天卡片">
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-3 h-3"><path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg>
                                已同步聊天
                            </div>
                        )}
                        {currentEntry?.isArchived && (
                            <div className="px-3 py-1 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 flex items-center gap-1.5" title="该日记已归档至神经链接">
                                <Archive size={11} weight="fill" />
                                已归档
                            </div>
                        )}
                        {/* 老日记 (本次更新前留下的, autoSync 未设) 且角色已回复 → 右上角出现归档按钮.
                            新日记走自动同步聊天那条线, 不显示这个按钮防止重复入库. */}
                        {currentEntry && !currentEntry.autoSync && currentEntry.charPage && !currentEntry.isArchived && (
                            <button
                                onClick={() => handleArchiveDiary(currentEntry)}
                                disabled={archiveRun.running}
                                className={`px-3 py-1.5 rounded-full text-xs font-bold shadow-lg transition-all flex items-center gap-1.5 ${archiveRun.running ? 'bg-amber-700/60 text-amber-200 cursor-wait' : 'bg-amber-500 text-white hover:bg-amber-400 active:scale-95'}`}
                                title={'将此旧日记归档至神经链接' + (selectedChar?.memoryPalaceEnabled ? ' / 记忆宫殿' : '')}
                            >
                                {archiveRun.running ? (
                                    <>
                                        <div className="w-3 h-3 border-2 border-amber-200/40 border-t-amber-100 rounded-full animate-spin"></div>
                                        归档中
                                    </>
                                ) : (
                                    <>
                                        <Archive size={12} weight="fill" />
                                        归档
                                    </>
                                )}
                            </button>
                        )}
                        <button onClick={() => { saveEntry(); trackEvent('保存日记'); }} className="px-4 py-1.5 bg-white/10 rounded-full text-xs font-bold hover:bg-white/20 active:scale-95 transition-transform">
                            保存
                        </button>
                    </div>
                </div>
            </div>

            {/* Main Page Area */}
            <div className={`sully-journal-editor-stage flex-1 relative w-full overflow-hidden flex flex-col ${journalOwnChrome === undefined ? 'short-kb:pt-[var(--chrome-top)]' : ''}`}>
                <div className={`flex-1 w-full mx-auto px-2 pb-4 pt-2 short:pb-2 short-kb:py-0 flex flex-col relative ${journalUsesScrapbookLayout ? 'max-w-5xl' : 'max-w-xl'}`}>
                    <div className="flex-1 relative rounded-3xl transition-all duration-500">
                        {journalUsesScrapbookLayout ? (
                            <div className="sully-journal-spread">
                                <div
                                    className={`sully-journal-spread-page sully-journal-spread-user ${activeTab === 'user' ? 'is-active' : 'is-inactive'}`}
                                    onPointerDownCapture={() => setActiveTab('user')}
                                >
                                    {currentEntry && renderPage(currentEntry.userPage, 'user')}
                                </div>
                                <div
                                    className={`sully-journal-spread-page sully-journal-spread-char ${activeTab === 'char' ? 'is-active' : 'is-inactive'}`}
                                    onPointerDownCapture={() => setActiveTab('char')}
                                >
                                    {currentEntry?.charPage ? renderPage(currentEntry.charPage, 'char') : renderEmptyCharPage()}
                                </div>
                            </div>
                        ) : (
                            <>
                                {activeTab === 'user' && currentEntry && renderPage(currentEntry.userPage, 'user')}
                                {activeTab === 'char' && (currentEntry?.charPage ? renderPage(currentEntry.charPage, 'char') : renderEmptyCharPage())}
                            </>
                        )}
                    </div>
                </div>
            </div>

            {/* Bottom Controls。short-kb:!hidden 带 ! 才压得过主题 CSS 给这一栏写的 display */}
            <div className={`sully-side-bleed sully-journal-bottom-controls shrink-0 bg-[#222] border-t border-white/5 pb-safe pt-2 short:pt-1.5 short-kb:!hidden z-30 ${journalShortRow.bar}`}>
                <div className={`sully-journal-tabs flex justify-center gap-4 mb-4 px-4 ${journalShortRow.tabs}`}>
                    <button 
                        onClick={() => { setActiveTab('user'); setSelectedStickerId(null); trackEvent('切换日记页标签', { page: 'user' }); }}
                        className={`sully-journal-tab ${activeTab === 'user' ? 'sully-journal-tab-active' : ''} flex-1 py-3 short:py-2 short:truncate rounded-2xl text-xs font-bold uppercase tracking-wider transition-all duration-300 relative overflow-hidden ${activeTab === 'user' ? 'bg-white text-black shadow-lg' : 'bg-white/5 text-white/40 hover:bg-white/10'}`}
                    >
                        My Diary
                    </button>
                    <button 
                        onClick={() => { setActiveTab('char'); setSelectedStickerId(null); trackEvent('切换日记页标签', { page: 'char' }); }}
                        className={`sully-journal-tab ${activeTab === 'char' ? 'sully-journal-tab-active' : ''} flex-1 py-3 short:py-2 short:truncate rounded-2xl text-xs font-bold uppercase tracking-wider transition-all duration-300 relative overflow-hidden ${activeTab === 'char' ? 'bg-amber-500 text-white shadow-lg shadow-amber-900/50' : 'bg-white/5 text-white/40 hover:bg-white/10'}`}
                    >
                        {selectedChar?.name || 'Partner'}
                        {currentEntry?.charPage && activeTab !== 'char' && <div className="absolute top-2 right-2 w-2 h-2 bg-green-500 rounded-full shadow-sm animate-pulse"></div>}
                    </button>
                </div>

                <div className="flex items-center justify-between px-6 pb-4 short:gap-3 short:pb-1.5">
                    <div className="sully-journal-paper-picker flex gap-3 bg-[#111] p-1.5 rounded-full border border-white/10">
                        {PAPER_STYLES.slice(0, 4).map(s => (
                            <button 
                                key={s.id} 
                                onClick={() => { updatePage({ paperStyle: s.id }, activeTab); trackEvent('切换日记纸张样式', { paperStyle: s.id }); }}
                                className={`sully-journal-paper-swatch w-8 h-8 rounded-full border border-white/10 transition-transform active:scale-90 ${s.css}`}
                                style={PAPER_SWATCH_PREVIEW[s.id]}
                                title={s.name}
                                aria-label={s.name}
                            ><i aria-hidden className="-m-[5px] block h-10 w-10" /></button>
                        ))}
                    </div>
                    
                    <div className="flex gap-3">
                        {activeTab === 'char' && currentEntry?.charPage && !isThinking && (
                            <button
                                onClick={() => void handleExchange()}
                                className="w-11 h-11 bg-white/10 text-white rounded-full flex items-center justify-center active:scale-90 transition-transform border border-white/5"
                                title="重新写角色日记"
                                aria-label="重新写角色日记"
                                data-testid="journal-rewrite-character-page"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" /></svg>
                            </button>
                        )}
                        
                        <button 
                            onClick={() => { setShowStickerPanel(!showStickerPanel); if (!showStickerPanel) trackEvent('打开贴纸面板'); }}
                            className={`sully-journal-sticker-button w-11 h-11 rounded-full flex items-center justify-center text-xl shadow-lg active:scale-90 transition-transform ${showStickerPanel ? 'bg-white text-black' : 'bg-gradient-to-br from-amber-400 to-orange-500 text-white'}`}
                        >
                            <Sparkle size={24} weight="fill" />
                        </button>
                    </div>
                </div>

                {showStickerPanel && (
                    <div className="sully-side-bleed sully-journal-sticker-panel bg-[#1a1a1a] border-t border-white/10 p-4 animate-slide-up h-48 short:h-[30dvh] short:flex-[1_0_100%] short:py-3 overflow-y-auto no-scrollbar">
                        <div className="grid grid-cols-6 gap-3">
                            <button onClick={() => { setShowImportModal(true); trackEvent('打开自定义贴纸导入弹窗'); }} className="flex items-center justify-center bg-white/10 rounded-xl border-2 border-dashed border-white/20 text-white/50 text-xl font-bold hover:bg-white/20 hover:text-white transition-all aspect-square">
                                +
                            </button>
                            {DEFAULT_STICKERS.map((s, i) => (
                                <button key={`def-${i}`} onClick={() => addSticker(s)} className="hover:scale-110 transition-transform p-2 bg-white/5 rounded-xl border border-white/5 flex items-center justify-center">
                                    <img src={stickerImageUrl(s)} alt="" className="w-8 h-8 object-contain pointer-events-none" />
                                </button>
                            ))}
                            {customStickers.map((s, i) => (
                                <button 
                                    key={`cust-${i}`} 
                                    onClick={() => addSticker(s.url)} 
                                    onTouchStart={() => handleDrawerTouchStart(s)}
                                    onTouchEnd={handleDrawerTouchEnd}
                                    onMouseDown={() => handleDrawerTouchStart(s)}
                                    onMouseUp={handleDrawerTouchEnd}
                                    onMouseLeave={handleDrawerTouchEnd}
                                    onContextMenu={(e) => { e.preventDefault(); void handleDeleteStickerAsset(s); }}
                                    className="p-2 bg-white/5 rounded-xl border border-white/5 flex items-center justify-center relative active:scale-95 transition-transform"
                                >
                                    <img src={s.url} className="w-8 h-8 object-contain pointer-events-none" />
                                </button>
                            ))}
                        </div>
                    </div>
                )}
                {/* 角色页空着、正显示在屏幕上时，状态写在那一页里，这里不重复。
                    放在最后：主题与自制美化的 CSS 按 nth-child 认上面几行 */}
                {(currentEntry?.charPage || (activeTab !== 'char' && !journalUsesScrapbookLayout)) && (
                    <GenerationStatus {...journalStatusStyle} layout="inline" generation={replyRun} onRetry={() => void handleExchange(true)} />
                )}
                <GenerationStatus {...journalStatusStyle} layout="inline" generation={archiveRun} onRetry={() => { if (currentEntry) void handleArchiveDiary(currentEntry); }} />
            </div>

            {/* Sticker Import Modal */}
            <Modal 
                isOpen={showImportModal} title="添加日记贴纸" onClose={() => setShowImportModal(false)}
                footer={<button onClick={handleImportStickers} className="w-full py-3 bg-slate-900 text-white font-bold rounded-2xl hover:bg-slate-800 transition-all">确认添加</button>}
            >
                <div className="space-y-3">
                    <p className="text-xs text-slate-500">格式：贴纸名称--图片URL (每行一个)</p>
                    <textarea 
                        value={importText} 
                        onChange={e => setImportText(e.target.value)} 
                        placeholder={`CoolCat--https://...\nHeart--https://...`}
                        className="w-full h-32 bg-slate-100 rounded-2xl p-4 text-sm resize-none focus:outline-none text-slate-700"
                    />
                </div>
            </Modal>

            {confirmDialog}
        </div>
    );
};

export default JournalApp;
import { useAppShortcut } from '../utils/appShortcutLaunch';
import { AppID as ShortcutAppID } from '../types';
