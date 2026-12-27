import { ContextBuilder } from '../utils/context';
import { loadCharacterContextMessages } from '../utils/chatContextRange';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useOS } from '../context/OSContext';
import { SongSheet, SongLine, SongComment, SongMood, SongGenre, SongAudio, RecordingProvider, SongTemplateSection, LyricCoWritingStyle, AppID } from '../types';
import {
    SONG_GENRES,
    SONG_MOODS,
    SECTION_LABELS,
    COVER_STYLES,
    SongPrompts,
    LYRIC_TEMPLATES,
    LYRIC_CO_WRITING_STYLES,
    LYRIC_STYLE_CATEGORIES,
    getLyricTemplate,
    getLyricCoWritingStyle,
    extractGeneratedLyricLine,
    type LyricStyleCategory,
} from '../utils/songPrompts';
import { injectMemoryPalace } from '../utils/memoryPalace/pipeline';
import { extractJson, extractContent } from '../utils/safeApi';
import { requestCompletion } from '../utils/chatCompletion';
import type { GenerationOutcome } from '../utils/generationRuns';
import { useGeneration } from '../hooks/useGeneration';
import GenerationStatus from '../components/os/GenerationStatus';
import { MIN_FIXED_OUTPUT_TOKENS } from '../utils/outputLimit';
import { DB } from '../utils/db';
import { putImageBlob, useBlobRefUrl, resolveRefToDataUrl } from '../utils/blobRef';
import { imageFailure } from '../hooks/useImagePicker';
import { processImageToBlob } from '../utils/file';
import {
    synthesizeSong,
    buildAceStepTags,
    buildAceStepLyrics,
    hashSongInputs,
    loadSongAudioBlob,
    generatePromptViaLLM,
    VOICE_PRESETS,
    type AceStepInput,
} from '../utils/aceStepApi';
import { recordingAvailability, selectedRecordingProvider } from '../utils/songRecording';
import { shareOrDownloadBlob } from '../utils/shareExport';
import {
    synthesizeSongMinimax,
    MiniMaxMusicAccessError,
    buildMinimaxMusicLyrics,
    hashMinimaxMusicInputs,
    type MinimaxMusicInput,
} from '../utils/minimaxMusic';
import { C as MusicC, Sparkle, CrossStar, GlassProgress, MetaChip } from './music/MusicUI';
import Modal from '../components/os/Modal';
import TokenImg from '../components/os/TokenImg';
import BackButton from '../components/os/BackButton';
import {
    Check, PencilSimple,
    Sparkle as SparkleP, Stop as StopIcon, Butterfly, Feather, Lightning, MicrophoneStage,
    MusicNotes, Wind, Cookie, UsersThree, Diamond, MusicNoteSimple,
    HeartStraight, UploadSimple, ChatCircleDots, BookOpenText, ArrowsClockwise,
    Plus, Trash,
} from '@phosphor-icons/react';
import { useMusic, type Song as MusicSong } from '../context/MusicContext';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL } from '../components/character/CharacterGroupFilter';
import { trackEvent } from '../utils/analytics';
import { useConfirmDialog } from '../hooks/useConfirmDialog';

// 自定义封面色调的初始值：取写歌页的樱粉、薰衣草、雾蓝，比纯红紫蓝柔和，又压得住封面上的白字
const DEFAULT_CUSTOM_COVER = { from: '#E79BB6', via: '#A78BCF', to: '#6F7FBF' } as const;

// --- Helper Components ---

// Phosphor icon map for voice presets — replaces flat emoji with weighted line art
const VOICE_ICONS: Record<string, React.ComponentType<any>> = {
    'auto':         SparkleP,
    'female-sweet': Butterfly,
    'female-soft':  Feather,
    'female-rock':  Lightning,
    'male-deep':    MicrophoneStage,
    'male-high':    MusicNotes,
    'male-soft':    Wind,
    'child':        Cookie,
    'duet':         UsersThree,
};

// Phosphor icon map for music providers (used in modal segmented picker)
const PROVIDER_ICONS: Record<RecordingProvider, React.ComponentType<any>> = {
    'minimax-paid': Diamond,
    'ace-step':     MusicNoteSimple,
};

const SectionBadge: React.FC<{ section: string; small?: boolean }> = ({ section, small }) => {
    const info = SECTION_LABELS[section] || { label: section, color: 'bg-stone-200/60 text-stone-600' };
    return (
        <span className={`${info.color} ${small ? 'text-[8px] px-1.5 py-0.5 tracking-wider' : 'text-[9px] px-2 py-0.5 tracking-wider'} rounded font-medium uppercase`}>
            {info.label}
        </span>
    );
};

type TimelineItem = { kind: 'line'; data: SongLine } | { kind: 'feedback'; data: { id: string; timestamp: number; reaction?: SongComment; details: SongComment[] } } | { kind: 'pending'; data: SongLine };

function mkLineItem(l: SongLine): TimelineItem { return { kind: 'line', data: l }; }
function mkLineItem2(group: { id: string; timestamp: number; reaction?: SongComment; details: SongComment[] }): TimelineItem { return { kind: 'feedback', data: group }; }
function mkPendingItem(l: SongLine): TimelineItem { return { kind: 'pending', data: l }; }

type LyricSlot = {
    index: number;
    section: SongLine['section'];
    chars: string;
    sectionOccurrence: number;
    lineInSection: number;
};

// SECTION_LABELS 声明成了 Record<string, …>，从它身上取出来的 key 只剩 string，
// 这里把段落 key 收窄回 SongLine['section']。实际用到的 key 就是这七个，
// 兜底沿用段落选择器的初始值 'verse'。
const toSectionKind = (value: string): SongLine['section'] => {
    switch (value) {
        case 'intro':
        case 'verse':
        case 'pre-chorus':
        case 'chorus':
        case 'bridge':
        case 'outro':
        case 'free':
            return value;
        default:
            return 'verse';
    }
};

type PaperTheme = {
    background: string;
    ink: string;
    muted: string;
    rule: string;
    accent: string;
    sheet: string;
};

const PAPER_THEMES: Record<string, PaperTheme> = {
    'kraft-paper': { background: '#ead7b6', ink: '#49392a', muted: '#6f5841', rule: 'rgba(113,82,51,.18)', accent: '#a6634a', sheet: 'rgba(255,248,232,.72)' },
    'old-photo':   { background: '#e9dfc8', ink: '#494137', muted: '#6a5f4e', rule: 'rgba(92,77,57,.16)', accent: '#a87958', sheet: 'rgba(255,252,239,.74)' },
    'ink-wash':    { background: '#dce0e2', ink: '#293136', muted: '#59646a', rule: 'rgba(42,53,60,.14)', accent: '#596d77', sheet: 'rgba(250,252,252,.72)' },
    'dried-rose':  { background: '#ead9d9', ink: '#543b42', muted: '#7a5861', rule: 'rgba(108,65,77,.14)', accent: '#a96679', sheet: 'rgba(255,248,248,.72)' },
    'midnight':    { background: '#1e2025', ink: '#f0e9df', muted: '#b7ada2', rule: 'rgba(255,255,255,.12)', accent: '#d8a9b8', sheet: 'rgba(34,37,43,.82)' },
    'linen':       { background: '#eeece6', ink: '#3f3d39', muted: '#68645d', rule: 'rgba(77,73,66,.13)', accent: '#827b91', sheet: 'rgba(255,255,252,.75)' },
    'tea-stain':   { background: '#eee0bd', ink: '#4d412f', muted: '#6d5a3c', rule: 'rgba(110,83,44,.15)', accent: '#a77645', sheet: 'rgba(255,249,229,.72)' },
    'forest':      { background: '#d9e1d8', ink: '#2f4033', muted: '#536553', rule: 'rgba(45,75,52,.14)', accent: '#668267', sheet: 'rgba(248,253,247,.72)' },
};

const getPaperTheme = (styleId: string): PaperTheme => {
    if (!styleId.startsWith('custom:')) return PAPER_THEMES[styleId] || PAPER_THEMES.linen;
    const palette = styleId.slice('custom:'.length).split('-');
    const from = palette[0] || '#f4c2cf';
    const via = palette[1] || '#cfc3e8';
    const to = palette[2] || '#9bcbf8';
    return {
        background: `linear-gradient(145deg, ${from} 0%, ${via} 52%, ${to} 100%)`,
        ink: '#2f2a38',
        muted: 'rgba(47,42,56,.76)',
        rule: 'rgba(47,42,56,.13)',
        accent: via,
        sheet: 'rgba(255,255,255,.68)',
    };
};

const buildLyricSlots = (song: SongSheet): LyricSlot[] => {
    const structure = song.lyricTemplate === 'custom'
        ? (song.customLyricTemplate || [])
        : getLyricTemplate(song.lyricTemplate).structure;
    const occurrences: Record<string, number> = {};
    const slots: LyricSlot[] = [];
    structure.forEach(section => {
        const occurrence = occurrences[section.section] || 0;
        occurrences[section.section] = occurrence + 1;
        for (let i = 0; i < section.lines; i++) {
            slots.push({
                index: slots.length,
                section: section.section,
                chars: section.chars,
                sectionOccurrence: occurrence,
                lineInSection: i,
            });
        }
    });
    return slots;
};

// --- Main App ---

// 按歌曲留在模块里，离开写作页再回来仍能重试、仍能看到结果
/** 最近一次讨论说的那条；saved 之后以歌曲里的为准，用户删掉的不再写回 */
const discussComments = new Map<string, { comment: SongComment; saved?: boolean }>();
/** 最近一次让搭档写的是哪一句，text 是当时那句的内容 */
const lineSlots = new Map<string, LyricSlot & { text: string }>();
/** 写好但还没用来出歌的风格描述 */
const promptDrafts = new Map<string, string>();

const SongwritingApp: React.FC = () => {
    const { closeApp, openApp, songs, addSong, updateSong, deleteSong, characters, apiConfig, addToast, userProfile, characterGroups } = useOS();
    const { addLocalSong, removeLocalSong, localAlbumSongs, playSong, current: currentMusicSong, markRegenerating } = useMusic();

    // Navigation
    const [view, setView] = useState<'shelf' | 'create' | 'partner' | 'write' | 'preview'>('shelf');
    const [activeSong, setActiveSong] = useState<SongSheet | null>(null);

    // Create Form State
    const [tempTitle, setTempTitle] = useState('');
    const [tempSubtitle, setTempSubtitle] = useState('');
    const [tempGenre, setTempGenre] = useState<SongGenre>('pop');
    const [tempMood, setTempMood] = useState<SongMood>('happy');
    const [tempLyricStyle, setTempLyricStyle] = useState<LyricCoWritingStyle>('adaptive');
    const [tempLyricStyleCategory, setTempLyricStyleCategory] = useState<LyricStyleCategory>('chinese');
    const [tempCollaboratorId, setTempCollaboratorId] = useState('');
    useAppShortcut(ShortcutAppID.Songwriting, intent => {
        if (intent.entryId === 'create') { setTempCollaboratorId(intent.characterId || ''); setView('create'); return; }
        const target = songs.find(song => song.id === intent.resourceId);
        setActiveSong(target || null); setLineDrafts({}); setWorkMode('notebook'); setView(target ? 'write' : 'shelf');
        if (intent.resourceId && !target) addToast('该乐谱已不存在，请重新设置槽位', 'error');
    });
    const [partnerGroupId, setPartnerGroupId] = useState(GROUP_FILTER_ALL); // 创作伙伴页的分组筛选
    const [tempCoverStyle, setTempCoverStyle] = useState(COVER_STYLES[0]?.id || 'dawn-blush');
    const [tempTemplate, setTempTemplate] = useState<string>('free');
    const [tempCustomSections, setTempCustomSections] = useState<SongTemplateSection[]>([
        { section: 'verse', lines: 4, chars: '8-12' },
        { section: 'chorus', lines: 4, chars: '6-10' },
    ]);
    const [showStructureBanner, setShowStructureBanner] = useState(true);
    const [customCoverFrom, setCustomCoverFrom] = useState<string>(DEFAULT_CUSTOM_COVER.from);
    const [customCoverVia, setCustomCoverVia] = useState<string>(DEFAULT_CUSTOM_COVER.via);
    const [customCoverTo, setCustomCoverTo] = useState<string>(DEFAULT_CUSTOM_COVER.to);

    // Write View State
    const [inputText, setInputText] = useState('');
    const [currentSection, setCurrentSection] = useState<SongLine['section']>('verse');
    const [lastTokenUsage, setLastTokenUsage] = useState<number | null>(null);
    const [showStructureGuide, setShowStructureGuide] = useState(false);
    const [showLyricStylePicker, setShowLyricStylePicker] = useState(false);
    const [lyricStyleCategory, setLyricStyleCategory] = useState<LyricStyleCategory>('chinese');
    const [expandedFeedbackIds, setExpandedFeedbackIds] = useState<Record<string, boolean>>({});
    const [workMode, setWorkMode] = useState<'notebook' | 'chat'>('notebook');
    const [lineDrafts, setLineDrafts] = useState<Record<number, string>>({});

    // Pending candidate lines (not yet committed to song)
    const [pendingLines, setPendingLines] = useState<SongLine[]>([]);

    // Modals
    const { requestConfirm, confirmDialog: confirmHookDialog } = useConfirmDialog({ portal: true });
    const [showPreviewModal, setShowPreviewModal] = useState(false);
    const [showShareModal, setShowShareModal] = useState(false);
    const [shareGroupId, setShareGroupId] = useState(GROUP_FILTER_ALL); // 分享乐谱弹窗的分组筛选（书架/预览两处共用同一弹窗语义）
    const [shareTargetCharId, setShareTargetCharId] = useState('');

    // ACE-Step audio synth (preview view)
    const [audioUrl, setAudioUrl] = useState<string | null>(null);
    const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);
    const [audioGenStatus, setAudioGenStatus] = useState<string>('');
    const [audioError, setAudioError] = useState<string | null>(null);
    const [unsavedTake, setUnsavedTake] = useState<Blob | null>(null);
    const audioAbortRef = useRef<AbortController | null>(null);
    // Track which song the current blob: URL belongs to so we can revoke it on switch
    const currentAudioOwnerRef = useRef<string | null>(null);
    // Voice preset (per-song, persisted in localStorage)
    const [voicePresetId, setVoicePresetIdState] = useState<string>('auto');
    // Unified "AI 出歌引导" modal — entry point now lives on the big button
    const [showCustomPrompt, setShowCustomPrompt] = useState(false);
    const [promptGuidance, setPromptGuidance] = useState('');
    const [promptDraft, setPromptDraft] = useState('');
    const [provider, setProvider] = useState<RecordingProvider | null>(null);
    const confirmingRecording = useRef<symbol | null>(null);
    // Custom shizuku-styled audio player state (replaces <audio controls>)
    const audioElRef = useRef<HTMLAudioElement | null>(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [playProgress, setPlayProgress] = useState(0);
    const [playDuration, setPlayDuration] = useState(0);
    // Cover confirm modal — opens between ❤︎ click and music-app jump
    type CoverMode = 'char' | 'user' | 'dual' | 'upload';
    const [showCoverConfirm, setShowCoverConfirm] = useState(false);
    const [coverMode, setCoverMode] = useState<CoverMode>('char');
    const [dualCoverUrl, setDualCoverUrl] = useState<string | null>(null);
    const [isBuildingDual, setIsBuildingDual] = useState(false);
    // 冷却已关闭 — 后端撑得住, 留 0 让所有 cooldownSecsLeft > 0 分支自然成 dead code。
    const COOLDOWN_MS = 0;
    const [cooldownSecsLeft, setCooldownSecsLeft] = useState(0);

    const scrollRef = useRef<HTMLDivElement>(null);
    const coverUploadRef = useRef<HTMLInputElement>(null);
    const uploadedCoverUrl = useBlobRefUrl(activeSong?.coverImage);

    // 模型返回时用来判断写作页是否还停在发起时的那首歌
    const activeSongIdRef = useRef<string | undefined>(undefined);
    activeSongIdRef.current = activeSong?.id;
    /** 界面和库里各自按最新的歌曲合并改动。patch 会各调用一次，编号和时间要在外面先取好。 */
    const patchSong = useCallback(async (id: string, patch: (song: SongSheet) => Partial<SongSheet>) => {
        setActiveSong(prev => prev?.id === id ? { ...prev, ...patch(prev) } : prev);
        await updateSong(id, patch);
    }, [updateSong]);

    // 各处生成按歌曲分开，离开写作页照常跑。结果由任务写库；结束时重新读库，发起它的可能是离开前的那份页面
    const songId = activeSong?.id ?? '';
    const refreshSong = async () => {
        const latest = (await DB.getAllSongs()).find(s => s.id === songId);
        if (latest) setActiveSong(prev => prev?.id === songId ? latest : prev);
    };
    const onSettled = (outcome: GenerationOutcome) => { if (outcome === 'done') void refreshSong(); };
    const discussGen = useGeneration(`song:discuss:${songId}`, { onSettled });
    const isTyping = discussGen.running;
    const lineGen = useGeneration(`song:line:${songId}`, { onSettled });
    /** 正在写、或上次没写成的是第几句 */
    const lineSlotIndex = lineGen.running || lineGen.failure ? lineSlots.get(songId)?.index ?? null : null;
    const reviewGen = useGeneration(`song:review:${songId}`, { onSettled });
    const promptGen = useGeneration(`song:prompt:${songId}`, {
        onSettled: outcome => { const draft = promptDrafts.get(songId); if (outcome === 'done' && draft) setPromptDraft(draft); },
    });

    // Long press for mobile delete
    const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const touchStartPos = useRef({ x: 0, y: 0 });
    const [longPressLineId, setLongPressLineId] = useState<string | null>(null);

    const handleLineTouchStart = useCallback((e: React.TouchEvent, lineId: string) => {
        touchStartPos.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        longPressTimerRef.current = setTimeout(() => {
            setLongPressLineId(lineId);
        }, 500);
    }, []);

    const handleLineTouchMove = useCallback((e: React.TouchEvent) => {
        if (!longPressTimerRef.current) return;
        const dx = Math.abs(e.touches[0].clientX - touchStartPos.current.x);
        const dy = Math.abs(e.touches[0].clientY - touchStartPos.current.y);
        if (dx > 10 || dy > 10) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
        }
    }, []);

    const handleLineTouchEnd = useCallback(() => {
        if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
        }
    }, []);

    // Computed
    const collaborator = useMemo(() => {
        if (!activeSong) return null;
        return characters.find(c => c.id === activeSong.collaboratorId) || null;
    }, [activeSong, characters]);

    const getCoverStyle = (styleId: string) => COVER_STYLES.find(s => s.id === styleId) || COVER_STYLES[0];

    const isCustomCoverStyle = (styleId: string) => styleId.startsWith('custom:');

    const buildCustomCoverStyleId = (from: string = customCoverFrom, via: string = customCoverVia, to: string = customCoverTo) => `custom:${from}-${via}-${to}`;

    const updateCustomCoverColor = (position: 'from' | 'via' | 'to', color: string) => {
        const nextFrom = position === 'from' ? color : customCoverFrom;
        const nextVia = position === 'via' ? color : customCoverVia;
        const nextTo = position === 'to' ? color : customCoverTo;

        if (position === 'from') setCustomCoverFrom(color);
        if (position === 'via') setCustomCoverVia(color);
        if (position === 'to') setCustomCoverTo(color);

        setTempCoverStyle(buildCustomCoverStyleId(nextFrom, nextVia, nextTo));
    };

    const getCoverVisual = (styleId: string): { textClass: string; className: string; style: React.CSSProperties } => {
        if (!isCustomCoverStyle(styleId)) {
            const preset = getCoverStyle(styleId);
            return { textClass: preset.text, className: `bg-gradient-to-br ${preset.gradient}`, style: {} };
        }

        const [, palette = ''] = styleId.split(':');
        const [from = '#FB7185', via = '#A855F7', to = '#2563EB'] = palette.split('-');
        return {
            textClass: 'text-white',
            className: '',
            style: {
                backgroundImage: `linear-gradient(135deg, ${from} 0%, ${via} 50%, ${to} 100%)`,
                backgroundColor: from,
            }
        };
    };

    const feedbackGroups = useMemo(() => {
        if (!activeSong) return [] as { id: string; timestamp: number; reaction?: SongComment; details: SongComment[] }[];
        const groups = new Map<string, { id: string; timestamp: number; reaction?: SongComment; details: SongComment[] }>();
        activeSong.comments.forEach((comment) => {
            const match = comment.id.match(/^cmt-(\d+)-/);
            const key = match?.[1] || comment.id;
            if (!groups.has(key)) groups.set(key, { id: key, timestamp: Number(key) || comment.timestamp, details: [] });
            const group = groups.get(key)!;
            if (comment.type === 'reaction' && !group.reaction) {
                group.reaction = comment;
            } else {
                group.details.push(comment);
            }
        });
        return [...groups.values()].sort((a, b) => a.timestamp - b.timestamp);
    }, [activeSong]);

    const toggleFeedback = (id: string) => {
        setExpandedFeedbackIds(prev => ({ ...prev, [id]: !prev[id] }));
    };

    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [activeSong?.lines, activeSong?.comments, pendingLines, isTyping]);

    // --- CRUD ---

    /** Step 1 → step 2: validate basics, then jump to partner-pick view. */
    const handleGoPartner = () => {
        if (!tempTitle.trim()) { addToast('请填写歌名', 'error'); return; }
        setView('partner');
    };

    const handleCreate = () => {
        if (!tempTitle.trim()) { addToast('请填写歌名', 'error'); return; }
        if (!tempCollaboratorId) { addToast('请选择一个角色作为创作伙伴', 'error'); return; }

        const newSong: SongSheet = {
            id: `song-${Date.now()}`,
            title: tempTitle,
            subtitle: tempSubtitle || undefined,
            genre: tempGenre,
            mood: tempMood,
            collaboratorId: tempCollaboratorId,
            lines: [],
            comments: [],
            status: 'draft',
            coverStyle: tempCoverStyle,
            createdAt: Date.now(),
            lastActiveAt: Date.now(),
            lyricTemplate: tempTemplate || 'free',
            lyricCoWritingStyle: tempLyricStyle,
            customLyricTemplate: tempTemplate === 'custom'
                ? tempCustomSections.map(section => ({ ...section }))
                : undefined,
        };
        addSong(newSong);
        setActiveSong(newSong);
        setWorkMode('notebook');
        setLineDrafts({});
        setView('write');
        trackEvent('进入乐谱写作模式', {
            genre: newSong.genre,
            mood: newSong.mood,
            template: newSong.lyricTemplate || 'free',
        });
        resetTempState();
    };

    const resetTempState = () => {
        setTempTitle(''); setTempSubtitle(''); setTempGenre('pop'); setTempMood('happy'); setTempLyricStyle('adaptive'); setTempLyricStyleCategory('chinese');
        setTempCollaboratorId(''); setTempCoverStyle(COVER_STYLES[0]?.id || 'dawn-blush');
        setCustomCoverFrom(DEFAULT_CUSTOM_COVER.from); setCustomCoverVia(DEFAULT_CUSTOM_COVER.via); setCustomCoverTo(DEFAULT_CUSTOM_COVER.to);
        setTempTemplate('free');
        setTempCustomSections([
            { section: 'verse', lines: 4, chars: '8-12' },
            { section: 'chorus', lines: 4, chars: '6-10' },
        ]);
    };

    const handleDeleteSong = async (id: string) => {
        const confirmed = await requestConfirm({
            title: '删除此歌曲？',
            message: '删除后无法恢复。',
            confirmText: '删除',
            variant: 'danger',
        });
        if (!confirmed) return;
        deleteSong(id);
        if (activeSong?.id === id) { setActiveSong(null); setView('shelf'); }
        addToast('已删除', 'success');
    };

    // --- AI Interaction ---

    /** 找搭档讨论。comment 是用户说的那条，按编号只写入一次，失败后用同一条重试。 */
    const discuss = async (request: { comment: SongComment; saved?: boolean }) => {
        if (!activeSong || !collaborator || discussGen.running) return;
        const { comment, saved } = request;
        if (saved && !activeSong.comments.some(c => c.id === comment.id)) { discussGen.dismiss(); return; }
        discussComments.set(activeSong.id, request);
        setLastTokenUsage(null);
        const userMessage = comment.content;
        const updatedSong = { ...activeSong, comments: [...activeSong.comments.filter(c => c.id !== comment.id), comment] };

        const usage = await discussGen.run('正在回复', async gen => {
            await patchSong(updatedSong.id, song => saved || song.comments.some(c => c.id === comment.id) ? {} : { comments: [...song.comments, comment] });
            request.saved = true;
            // Fetch recent 200 messages for context
            const recentMessages = await loadCharacterContextMessages(collaborator);
            const msgContext = recentMessages.map(m => ({
                role: m.role === 'user' ? 'user' : 'assistant',
                content: m.content
            }));

            await injectMemoryPalace(collaborator, undefined, `${updatedSong.title || ''} ${userMessage}`.trim() || undefined);
            const systemPrompt = (await SongPrompts.buildMentorSystemPrompt(collaborator, userProfile, updatedSong, msgContext));
            const userPrompt = SongPrompts.buildUserMessage(updatedSong, userMessage, currentSection)
                + '\n\n【请求类型】: discussion — 请用 discussion 格式回复，讨论创作方向和结构，不要提供示范歌词。';

            // Build messages array with recent chat context
            const apiMessages: { role: string; content: string }[] = [
                { role: 'system', content: systemPrompt },
            ];

            // Include last few song comments as conversation history
            const recentSongComments = updatedSong.comments.slice(-6);
            for (const c of recentSongComments) {
                apiMessages.push({
                    role: c.authorId === 'user' ? 'user' : 'assistant',
                    content: c.authorId === 'user'
                        ? c.content
                        : JSON.stringify({ type: 'feedback', reaction: c.content.substring(0, 50), feedback: c.content }),
                });
            }

            apiMessages.push({ role: 'user', content: userPrompt });

            const data = await requestCompletion(apiConfig, {
                messages: (await ContextBuilder.buildCharacterRequest({ scene: 'apps.songwriting', char: collaborator, user: userProfile }, apiMessages)),
                temperature: 0.8,
                max_tokens: MIN_FIXED_OUTPUT_TOKENS,
            }, { appId: 'songwriting', appName: '写歌', charId: collaborator.id, charName: collaborator.name, purpose: '写歌创作讨论' }, gen.signal);

            const rawContent = extractContent(data);
            if (!rawContent) throw new Error('模型未返回正文。请重试，或更换模型。');
            const parsed = extractJson(rawContent);

            const newComments: SongComment[] = [];
            const baseTime = Date.now();

            if (parsed) {
                // Add reaction as a comment
                if (parsed.reaction) {
                    newComments.push({
                        id: `cmt-${baseTime}-r`,
                        authorId: collaborator.id,
                        type: 'reaction',
                        content: parsed.reaction,
                        timestamp: baseTime,
                    });
                }

                // Type-specific handling
                if (parsed.type === 'feedback') {
                    if (parsed.feedback) {
                        newComments.push({
                            id: `cmt-${baseTime}-f`,
                            authorId: collaborator.id,
                            type: 'suggestion',
                            content: parsed.feedback,
                            timestamp: baseTime + 1,
                        });
                    }
                    if (parsed.teaching) {
                        newComments.push({
                            id: `cmt-${baseTime}-t`,
                            authorId: collaborator.id,
                            type: 'teaching',
                            content: parsed.teaching,
                            timestamp: baseTime + 2,
                        });
                    }
                    if (parsed.suggestion) {
                        newComments.push({
                            id: `cmt-${baseTime}-s`,
                            authorId: collaborator.id,
                            type: 'guidance',
                            content: parsed.suggestion,
                            timestamp: baseTime + 3,
                        });
                    }
                    if (parsed.encouragement) {
                        newComments.push({
                            id: `cmt-${baseTime}-e`,
                            authorId: collaborator.id,
                            type: 'praise',
                            content: parsed.encouragement,
                            timestamp: baseTime + 4,
                        });
                    }
                } else if (parsed.type === 'inspiration') {
                    if (parsed.example_lines && Array.isArray(parsed.example_lines)) {
                        const exampleCandidates: SongLine[] = [];
                        for (let i = 0; i < parsed.example_lines.length; i++) {
                            exampleCandidates.push({
                                id: `line-${baseTime}-ex${i}`,
                                authorId: collaborator.id,
                                content: parsed.example_lines[i],
                                section: currentSection,
                                annotation: '示范参考',
                                timestamp: baseTime + 10 + i,
                            });
                        }
                        gen.commit();
                        if (activeSongIdRef.current === updatedSong.id) setPendingLines(prev => [...prev, ...exampleCandidates]);
                    }
                    if (parsed.explanation) {
                        newComments.push({
                            id: `cmt-${baseTime}-exp`,
                            authorId: collaborator.id,
                            type: 'teaching',
                            content: parsed.explanation,
                            timestamp: baseTime + 5,
                        });
                    }
                    if (parsed.challenge) {
                        newComments.push({
                            id: `cmt-${baseTime}-ch`,
                            authorId: collaborator.id,
                            type: 'guidance',
                            content: parsed.challenge,
                            timestamp: baseTime + 6,
                        });
                    }
                } else if (parsed.type === 'discussion') {
                    if (parsed.content) {
                        newComments.push({
                            id: `cmt-${baseTime}-d`,
                            authorId: collaborator.id,
                            type: 'guidance',
                            content: parsed.content,
                            timestamp: baseTime + 1,
                        });
                    }
                    if (parsed.question) {
                        newComments.push({
                            id: `cmt-${baseTime}-q`,
                            authorId: collaborator.id,
                            type: 'guidance',
                            content: parsed.question,
                            timestamp: baseTime + 2,
                        });
                    }
                }
            } else {
                // Fallback: treat raw text as general feedback
                newComments.push({
                    id: `cmt-${baseTime}-raw`,
                    authorId: collaborator.id,
                    type: 'suggestion',
                    content: rawContent,
                    timestamp: baseTime,
                });
            }

            if (!newComments.length && parsed?.type !== 'inspiration') throw new Error('模型返回的内容格式有误。请重试，或更换模型。');
            gen.commit();
            await patchSong(updatedSong.id, song => ({ comments: [...song.comments, ...newComments] }));
            return data.usage?.total_tokens as number | undefined;
        });
        if (usage) setLastTokenUsage(usage);
    };

    const handleDiscuss = async () => {
        const text = inputText.trim();
        if (!text || isTyping) return;
        if (!collaborator) { addToast('创作伙伴已不存在，无法发送', 'error'); return; }
        trackEvent('找搭档讨论接下来怎么写');
        setInputText('');
        const timestamp = Date.now();
        await discuss({ comment: { id: `chat-user-${timestamp}`, authorId: 'user', type: 'reaction', content: text, timestamp } });
    };

    // --- Delete Line ---
    const handleDeleteLine = (lineId: string) => {
        if (!activeSong) return;
        void patchSong(activeSong.id, song => ({ lines: song.lines.filter(l => l.id !== lineId) }));
    };

    // --- Delete Feedback Group (comments) ---
    const handleDeleteFeedback = async (groupId: string) => {
        if (!activeSong) return;
        const confirmed = await requestConfirm({
            title: '删除此讨论消息？',
            message: '确定删除此创作讨论吗？删除后无法恢复。',
            confirmText: '删除',
            variant: 'danger',
        });
        if (!confirmed) return;
        // Remove all comments whose id starts with `cmt-{groupId}-`
        // 没得到回复的那条被删掉了，失败提示和重试一起收起
        if (discussComments.get(activeSong.id)?.comment.id === groupId) discussGen.dismiss();
        void patchSong(activeSong.id, song => ({
            comments: song.comments.filter(c => {
                const match = c.id.match(/^cmt-(\d+)-/);
                const key = match?.[1] || c.id;
                return key !== groupId;
            }),
        }));
    };

    // --- Accept / Dismiss Pending Lines ---
    const handleAcceptPending = (lineId: string) => {
        if (!activeSong) return;
        const line = pendingLines.find(l => l.id === lineId);
        if (!line) return;
        void patchSong(activeSong.id, song => ({ lines: [...song.lines, line] }));
        setPendingLines(prev => prev.filter(l => l.id !== lineId));
        trackEvent('采纳搭档写的一句歌词');
    };

    const handleDismissPending = (lineId: string) => {
        if (!activeSong) { setPendingLines(prev => prev.filter(l => l.id !== lineId)); return; }
        const line = pendingLines.find(l => l.id === lineId);
        if (!line) return;
        // Save as draft instead of discarding — it stays in the record, just not as a final lyric
        const draftLine: SongLine = { ...line, isDraft: true };
        void patchSong(activeSong.id, song => ({ lines: [...song.lines, draftLine] }));
        setPendingLines(prev => prev.filter(l => l.id !== lineId));
    };

    // --- Restore Draft Line to Active ---
    const handleRestoreDraft = (lineId: string) => {
        if (!activeSong) return;
        void patchSong(activeSong.id, song => ({ lines: song.lines.map(l => l.id === lineId ? { ...l, isDraft: false } : l) }));
    };

    // --- Edit Line ---
    const [editingLineId, setEditingLineId] = useState<string | null>(null);
    const [editLineContent, setEditLineContent] = useState('');

    const startEditLine = (line: SongLine) => {
        setEditingLineId(line.id);
        setEditLineContent(line.content);
    };

    const saveEditLine = () => {
        if (!activeSong || !editingLineId) return;
        void patchSong(activeSong.id, song => ({ lines: song.lines.map(l => l.id === editingLineId ? { ...l, content: editLineContent } : l) }));
        setEditingLineId(null);
    };

    const lineAtSlot = useCallback((song: SongSheet, slotIndex: number): SongLine | undefined => {
        const activeLines = song.lines.filter(line => !line.isDraft);
        return activeLines.find(line => line.slotIndex === slotIndex)
            || activeLines.find((line, fallbackIndex) => line.slotIndex === undefined && fallbackIndex === slotIndex);
    }, []);

    const saveNotebookLine = useCallback(async (
        slot: LyricSlot,
        content: string,
        authorId: string = 'user',
    ) => {
        if (!activeSong) return;
        const songId = activeSong.id;
        const nextContent = content.trim();
        const timestamp = Date.now();

        // 界面同步更新，先于下一次输入；生成返回时已换了歌，就只写回原来那首
        if (activeSongIdRef.current === songId) setLineDrafts(prev => ({ ...prev, [slot.index]: nextContent }));
        await patchSong(songId, song => {
            const existing = lineAtSlot(song, slot.index);
            let nextLines: SongLine[];

            if (!nextContent) {
                nextLines = existing
                    ? song.lines.filter(line => line.id !== existing.id)
                    : song.lines;
            } else if (existing) {
                nextLines = song.lines.map(line => line.id === existing.id
                    ? {
                        ...line,
                        content: nextContent,
                        authorId,
                        section: slot.section,
                        slotIndex: slot.index,
                        annotation: authorId === 'user' ? undefined : line.annotation,
                    }
                    : line);
            } else {
                nextLines = [
                    ...song.lines,
                    {
                        id: `line-${timestamp}-${slot.index}`,
                        authorId,
                        content: nextContent,
                        section: slot.section,
                        slotIndex: slot.index,
                        timestamp,
                    },
                ];
            }
            return {
                lines: [...nextLines].sort((a, b) => {
                    if (!!a.isDraft !== !!b.isDraft) return a.isDraft ? 1 : -1;
                    const aOrder = a.slotIndex ?? Number.MAX_SAFE_INTEGER;
                    const bOrder = b.slotIndex ?? Number.MAX_SAFE_INTEGER;
                    return aOrder === bOrder ? a.timestamp - b.timestamp : aOrder - bOrder;
                }),
            };
        });
    }, [activeSong, lineAtSlot, patchSong]);

    const handleGenerateNotebookLine = useCallback(async (slot: LyricSlot, isRetry = false) => {

        if (!activeSong || !collaborator || lineGen.running) return;
        const existingLine = (lineDrafts[slot.index] ?? lineAtSlot(activeSong, slot.index)?.content ?? '').trim();
        // 重试时那句还是发起时的样子就不再确认；用户后来自己写过，照样先问
        if (existingLine && !(isRetry && existingLine === lineSlots.get(activeSong.id)?.text)) {
            const confirmed = await requestConfirm({
                title: `重写第 ${slot.index + 1} 句歌词？`,
                message: `当前第 ${slot.index + 1} 句已有内容（「${existingLine.length > 24 ? `${existingLine.slice(0, 24)}…` : existingLine}」），重新生成后将被覆盖。`,
                confirmText: '重写',
                variant: 'warning',
            });
            if (!confirmed) return;
        }

        lineSlots.set(activeSong.id, { ...slot, text: existingLine });
        const written = await lineGen.run(`正在写第 ${slot.index + 1} 句`, async gen => {
            // Overlay any text that is still focused so C sees the complete notebook,
            // including edits that have not blurred yet.
            let snapshotLines = [...activeSong.lines];
            Object.entries(lineDrafts).forEach(([rawIndex, rawContent]) => {
                const index = Number(rawIndex);
                const content = rawContent.trim();
                if (!content) return;
                const existing = lineAtSlot({ ...activeSong, lines: snapshotLines }, index);
                const targetSlot = buildLyricSlots(activeSong)[index]
                    || { index, section: currentSection, chars: '不限', sectionOccurrence: 0, lineInSection: index };
                if (existing) {
                    snapshotLines = snapshotLines.map(line => line.id === existing.id
                        ? { ...line, content, section: targetSlot.section, slotIndex: index }
                        : line);
                } else {
                    snapshotLines.push({
                        id: `draft-context-${index}`,
                        authorId: 'user',
                        content,
                        section: targetSlot.section,
                        slotIndex: index,
                        timestamp: Date.now() + index,
                    });
                }
            });

            const snapshot = { ...activeSong, lines: snapshotLines };
            await injectMemoryPalace(
                collaborator,
                undefined,
                `${snapshot.title} 第${slot.index + 1}句 ${snapshot.lines.map(line => line.content).join(' ')}`.trim(),
            );
            const systemPrompt = (await SongPrompts.buildMentorSystemPrompt(collaborator, userProfile, snapshot, []));
            const existing = lineAtSlot(snapshot, slot.index);
            const request = [
                `请为歌词本的第 ${slot.index + 1} 句${existing ? '重新写一个版本' : '写一句歌词'}。`,
                `位置：${SECTION_LABELS[slot.section]?.label || slot.section}，建议字数：${slot.chars} 字。`,
                '你必须阅读上方整本歌词，承接前后语义与押韵。',
                '只返回 inspiration JSON，example_lines 必须恰好只有一句，不要修改其他句子。',
            ].join('\n');
            const userPrompt = SongPrompts.buildUserMessage(snapshot, request, slot.section);
            let generated: string | null = null;
            for (let attempt = 0; attempt < 2 && !generated; attempt += 1) {
                const retryInstruction = attempt === 0
                    ? ''
                    : '\n\n【格式纠错】上一次响应不是可用的单句歌词。重新输出一个完整 inspiration JSON；example_lines 只能包含一个纯歌词字符串，禁止输出截断 JSON、字段说明或额外正文。';
                if (attempt > 0) gen.progress('返回格式有误，正在重新请求');
                const data = await requestCompletion(apiConfig, {
                    messages: (await ContextBuilder.buildCharacterRequest({ scene: 'apps.songwriting', char: collaborator, user: userProfile }, [
                        { role: 'system', content: systemPrompt },
                        { role: 'user', content: userPrompt + retryInstruction },
                    ])),
                    temperature: attempt === 0 ? 0.9 : 0.65,
                    max_tokens: MIN_FIXED_OUTPUT_TOKENS,
                }, { appId: 'songwriting', appName: '写歌', charId: collaborator.id, charName: collaborator.name, purpose: '歌词合作填词' }, gen.signal);
                const raw = extractContent(data);
                generated = extractGeneratedLyricLine(raw);
            }
            if (!generated) throw new Error('连续两次未返回完整歌词，已拦截异常内容。请重试，或更换模型。');
            gen.commit();
            await saveNotebookLine(slot, generated, collaborator.id);
            return existing ? `第 ${slot.index + 1} 句已刷新` : `第 ${slot.index + 1} 句已生成`;
        });
        if (written) addToast(written, 'success');
    }, [
        activeSong, collaborator, lineGen, apiConfig, addToast, lineDrafts,
        lineAtSlot, currentSection, userProfile, saveNotebookLine, requestConfirm,
    ]);

    const updateCustomTemplateSection = (
        index: number,
        updates: Partial<SongTemplateSection>,
    ) => {
        setTempCustomSections(prev => prev.map((section, i) => i === index
            ? { ...section, ...updates }
            : section));
    };

    const updateActiveLyricStyle = async (style: LyricCoWritingStyle) => {
        if (!activeSong) return;
        const updated = { ...activeSong, lyricCoWritingStyle: style };
        setActiveSong(updated);
        await updateSong(updated.id, { lyricCoWritingStyle: style });
        addToast(`已切换为「${getLyricCoWritingStyle(style).label}」共创方式`, 'success');
    };

    // --- Completion ---
    const handleComplete = async () => {

        if (!activeSong || !collaborator) return;
        if (activeSong.lines.filter(l => !l.isDraft).length === 0) { addToast('歌曲暂无歌词', 'error'); return; }

        setShowPreviewModal(true);
        trackEvent('完成乐谱并让搭档点评');
        // 生成过的、正在写的、上次失败的都直接看，不重复请求
        if (!activeSong.completionReview && !reviewGen.running && !reviewGen.failure) void generateReview();
    };

    const regenerateReview = async () => {
        if (activeSong?.completionReview && !await requestConfirm({
            title: '重新写评语？',
            message: '生成成功后，将替换当前的评语。',
            confirmText: '重新写',
            variant: 'warning',
        })) return;
        void generateReview();
    };

    const generateReview = async () => {
        if (!activeSong || !collaborator) return;
        const song = activeSong;
        await reviewGen.run('正在写评语', async gen => {
            await injectMemoryPalace(
                collaborator,
                undefined,
                `${song.title} ${song.lines.map(line => line.content).join(' ')}`.trim(),
                userProfile.name,
            );
            const systemPrompt = (await SongPrompts.buildCompletionSystemPrompt(collaborator, userProfile));
            const prompt = SongPrompts.buildCompletionPrompt(collaborator, userProfile, song);
            const data = await requestCompletion(apiConfig, {
                messages: (await ContextBuilder.buildCharacterRequest({ scene: 'apps.songwriting', char: collaborator, user: userProfile }, [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: prompt },
                ])),
                temperature: 0.7,
                max_tokens: MIN_FIXED_OUTPUT_TOKENS,
            }, { appId: 'songwriting', appName: '写歌', charId: collaborator.id, charName: collaborator.name, purpose: '全曲完稿乐评' }, gen.signal);
            const completionReview = extractContent(data);
            if (!completionReview) throw new Error('模型未返回正文。请重试，或更换模型。');
            gen.commit();
            await patchSong(song.id, () => ({ completionReview }));
        });
    };

    const confirmComplete = async () => {
        if (!activeSong || !collaborator) return;
        const completed: SongSheet = {
            ...activeSong,
            status: 'completed',
            completedAt: Date.now(),
        };
        setActiveSong(completed);
        await updateSong(completed.id, { status: 'completed', completedAt: completed.completedAt });

        // Send system message to chat
        const genreInfo = SONG_GENRES.find(g => g.id === completed.genre);
        await DB.saveMessage({
            charId: collaborator.id,
            role: 'system',
            type: 'text',
            content: `[系统: ${userProfile.name} 和 ${collaborator.name} 一起完成了歌曲创作《${completed.title}》(${genreInfo?.label || completed.genre})]`,
        });

        reviewGen.stop();
        setShowPreviewModal(false);
        addToast('歌曲已完成！乐谱已保存', 'success');
        setView('shelf');
    };

    // --- Share to Chat as Card ---
    const handleShareToChat = async (charId: string) => {
        if (!activeSong) return;

        // Build lyrics text (exclude draft lines)
        let lyrics = '';
        let currentSec = '';
        for (const line of activeSong.lines.filter(l => !l.isDraft)) {
            if (line.section !== currentSec) {
                currentSec = line.section;
                const secInfo = SECTION_LABELS[currentSec];
                lyrics += `\n[${secInfo?.label || currentSec}]\n`;
            }
            lyrics += `${line.content}\n`;
        }

        const genreInfo = SONG_GENRES.find(g => g.id === activeSong.genre);
        const moodInfo = SONG_MOODS.find(m => m.id === activeSong.mood);

        const cardData = {
            songId: activeSong.id,
            title: activeSong.title,
            subtitle: activeSong.subtitle,
            genre: genreInfo?.label || activeSong.genre,
            genreIcon: genreInfo?.icon || '',
            mood: moodInfo?.label || activeSong.mood,
            moodIcon: moodInfo?.icon || '',
            coverStyle: activeSong.coverStyle,
            lyrics: lyrics.trim(),
            lineCount: activeSong.lines.filter(l => !l.isDraft).length,
            status: activeSong.status,
            completedAt: activeSong.completedAt,
        };

        await DB.saveMessage({
            charId,
            role: 'user',
            type: 'score_card',
            content: JSON.stringify(cardData),
            metadata: { scoreCard: cardData },
        });

        setShowShareModal(false);
        addToast('乐谱已分享到聊天', 'success');
        trackEvent('分享乐谱到聊天');
    };

    // --- Pause (just go back) ---
    const handlePause = () => {
        setView('shelf');
        setActiveSong(null);
        setPendingLines([]);
    };

    // --- ACE-Step audio synth (preview view) ---

    const available = useMemo(() => recordingAvailability(apiConfig), [apiConfig]);
    const readyProvider = selectedRecordingProvider(provider, available);
    const canRecord = !!readyProvider && cooldownSecsLeft === 0 && !!promptDraft.trim() && !isGeneratingAudio;
    const hasRecordingKey = available['minimax-paid'] || available['ace-step'];

    // Per-song voice preset persistence + reset provider on song switch
    const voicePresetStorageKey = (songId: string) => `ace-step:voice:${songId}`;
    useEffect(() => {
        if (!activeSong?.id) return;
        try {
            const stored = localStorage.getItem(voicePresetStorageKey(activeSong.id));
            setVoicePresetIdState(stored || 'auto');
        } catch {
            setVoicePresetIdState('auto');
        }
        setAudioError(null);
        setUnsavedTake(null);
    }, [activeSong?.id]);
    const setVoicePresetId = useCallback((id: string) => {
        setVoicePresetIdState(id);
        if (activeSong?.id) {
            try { localStorage.setItem(voicePresetStorageKey(activeSong.id), id); } catch { /* ignore */ }
        }
    }, [activeSong?.id]);

    // Cooldown ticker — reads last-fire timestamp from localStorage so cooldown
    // survives reloads. Free-plan sfworker protection: 60s between requests.
    const COOLDOWN_KEY = 'ace-step:last-fire-at';
    useEffect(() => {
        const tick = () => {
            try {
                const last = parseInt(localStorage.getItem(COOLDOWN_KEY) || '0', 10);
                if (!last) { setCooldownSecsLeft(0); return; }
                const remaining = Math.max(0, Math.ceil((last + COOLDOWN_MS - Date.now()) / 1000));
                setCooldownSecsLeft(remaining);
            } catch { setCooldownSecsLeft(0); }
        };
        tick();
        const id = setInterval(tick, 500);
        return () => clearInterval(id);
    }, []);

    // Hydrate previously rendered audio when entering preview, and revoke any
    // stale blob URL when switching songs / leaving the view.
    useEffect(() => {
        let cancelled = false;
        if (view !== 'preview' || !activeSong?.audio?.assetKey) {
            // Switching away — drop the URL we last created.
            if (audioUrl && currentAudioOwnerRef.current !== activeSong?.id) {
                URL.revokeObjectURL(audioUrl);
                setAudioUrl(null);
                currentAudioOwnerRef.current = null;
            }
            setAudioError(null);
            return;
        }
        // Already showing this song's audio — nothing to do.
        if (currentAudioOwnerRef.current === activeSong.id && audioUrl) return;

        const assetKey = activeSong.audio.assetKey;
        loadSongAudioBlob(assetKey).then(result => {
            if (cancelled || !result) return;
            const url = URL.createObjectURL(result.blob);
            setAudioUrl(url);
            currentAudioOwnerRef.current = activeSong.id;
        }).catch(() => { /* ignore — user can regenerate */ });

        return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [view, activeSong?.id, activeSong?.audio?.assetKey]);

    // Cancel any in-flight generation when the component unmounts or song changes.
    useEffect(() => {
        setIsGeneratingAudio(false);
        return () => {
            confirmingRecording.current = null;
            if (audioAbortRef.current) {
                audioAbortRef.current.abort();
                markRegenerating(null);
            }
            audioAbortRef.current = null;
        };
    }, [activeSong?.id]);

    /**
     * Run a synth with the given provider + style prompt string. Single source
     * of truth for both modal confirm and "重录" button.
     */
    const runSynth = async (providerArg: RecordingProvider, promptArg: string) => {
        if (!activeSong || !selectedRecordingProvider(providerArg, available)) return;

        // Cooldown gate — protects sfworker / MiniMax RPM
        if (cooldownSecsLeft > 0) {
            addToast(`冷却中，请等待 ${cooldownSecsLeft}s`, 'info');
            return;
        }

        const finalLines = activeSong.lines.filter(l => !l.isDraft);
        if (finalLines.length === 0) {
            addToast('歌词是空的，先写两句再来', 'error');
            return;
        }

        const styleStr = (promptArg || '').trim() || buildAceStepTags(activeSong, voicePresetId);

        // Stamp the cooldown immediately so a same-second double-tap is blocked
        try { localStorage.setItem(COOLDOWN_KEY, String(Date.now())); } catch { /* ignore */ }
        setCooldownSecsLeft(Math.ceil(COOLDOWN_MS / 1000));

        setIsGeneratingAudio(true);
        setAudioError(null);
        setAudioGenStatus('排队中…');
        const ctrl = new AbortController();
        audioAbortRef.current = ctrl;

        // Push regen state to MusicContext so MusicApp / MiniPlayer also show progress
        const localId = localSongIdFor(activeSong.id);
        const wasInAlbumBefore = localAlbumSongs.some(s => s.id === localId);
        markRegenerating(localId, '排队中…');

        const statusMap: Record<string, string> = {
            resolving: '查询模型版本…',
            starting: '模型冷启动中…',
            processing: '生成中…',
            downloading: '下载音频…',
            done: '完成',
            cached: '使用上次生成的版本',
        };

        let outcome: '成功' | '已取消' | '音乐权限受限' | '保存失败' | '失败' = '失败';
        trackEvent('确认出歌并开始生成', { provider: providerArg });
        try {
            let assetKey: string;
            let resultUrl: string;
            let resultMime: string;
            let resultBlob: Blob;
            let cached: boolean;
            let promptHash: string;

            // Wrap status callback so it updates BOTH local dock and global music app indicator
            const pushStatus = (s: string) => {
                if (audioAbortRef.current !== ctrl || ctrl.signal.aborted) return;
                const friendly = statusMap[s] || s;
                setAudioGenStatus(friendly);
                markRegenerating(localId, friendly);
            };

            if (providerArg === 'ace-step') {
                const lyrics = buildAceStepLyrics(activeSong.lines);
                const input: AceStepInput = { tags: styleStr, lyrics };
                const result = await synthesizeSong(input, apiConfig, {
                    signal: ctrl.signal,
                    onStatus: pushStatus,
                    forceRegenerate: true,
                    deferSave: true,
                });
                assetKey = result.assetKey;
                resultBlob = result.blob;
                resultUrl = result.url;
                resultMime = result.mimeType;
                cached = result.cached;
                promptHash = hashSongInputs(input);
            } else {
                const lyrics = buildMinimaxMusicLyrics(activeSong.lines);
                const input: MinimaxMusicInput = { model: 'music-2.6', prompt: styleStr, lyrics };
                const result = await synthesizeSongMinimax(input, apiConfig, {
                    signal: ctrl.signal,
                    onStatus: pushStatus,
                    forceRegenerate: true,
                    deferSave: true,
                });
                assetKey = result.assetKey;
                resultBlob = result.blob;
                resultUrl = result.url;
                resultMime = result.mimeType;
                cached = result.cached;
                promptHash = hashMinimaxMusicInputs(input);
            }

            const audioMeta: SongAudio = {
                assetKey,
                mimeType: resultMime,
                generatedAt: Date.now(),
                provider: providerArg,
                promptHash,
                tagsUsed: styleStr,
                lyricsLineCount: finalLines.length,
            };
            const changes = { audio: audioMeta, musicProvider: providerArg, aceStepCustomTags: styleStr };
            try {
                await updateSong(activeSong.id, changes, resultBlob);
            } catch {
                URL.revokeObjectURL(resultUrl);
                outcome = '保存失败';
                if (audioAbortRef.current === ctrl) {
                    setUnsavedTake(resultBlob);
                    setAudioError('录音已生成，但本机保存失败。请在离开本页前下载，避免重复付费。');
                }
                return;
            }
            outcome = '成功';
            if (audioAbortRef.current !== ctrl) {
                URL.revokeObjectURL(resultUrl);
                return;
            }
            if (audioUrl && currentAudioOwnerRef.current === activeSong.id) URL.revokeObjectURL(audioUrl);
            setUnsavedTake(null);
            setAudioUrl(resultUrl);
            currentAudioOwnerRef.current = activeSong.id;
            setActiveSong(prev => prev?.id === activeSong.id ? { ...prev, ...changes } : prev);
            addToast(cached ? '已使用之前生成的版本' : '歌曲生成完成！', 'success');

            // ── 默认 like 点亮 ── 一生成出来就自动加入「一起写的歌」相册，
            // 用 char 头像作默认封面。用户依然可以点 ❤︎ 改封面 / 移除 / 去音乐 App 听。
            const authorNames = [
                userProfile?.name || '我',
                collaborator?.name || 'AI',
            ].filter(Boolean).join(' & ');
            const localSong: MusicSong = {
                id: localId,
                name: activeSong.title || '未命名',
                artists: authorNames,
                album: '一起写的歌',
                albumPic: activeSong.coverImage || collaborator?.avatar || '',
                duration: audioMeta.durationSec ?? finalLines.length * 5,
                fee: 0,
                local: true,
                localAssetKey: audioMeta.assetKey,
                localMimeType: audioMeta.mimeType,
                localCoverStyle: activeSong.coverStyle,
                customAuthorCharIds: collaborator?.id ? [collaborator.id] : [],
                localLyrics: buildMinimaxMusicLyrics(activeSong.lines),
            };
            if (!await addLocalSong(localSong)) {
                addToast('音频已保存在写歌本，专辑同步失败，请稍后重试。', 'error');
                return;
            }

            // ── 如果音乐 App 此刻正在播这首歌（重录前的旧版本），自动重播新版本 ──
            // playSong 的本地分支会从 IndexedDB 重读 blob → 用户立即听到新版本，
            // 不用手动操作。
            if (wasInAlbumBefore && currentMusicSong?.id === localId) {
                playSong(localSong, { alsoSetQueue: false });
                addToast('音乐 App 已切换至新版本', 'info');
            }
        } catch (err: any) {
            if (audioAbortRef.current !== ctrl) {
                if (outcome !== '成功') outcome = '已取消';
            } else if (outcome === '成功') {
                addToast('音频已保存在写歌本，专辑同步失败，请稍后重试。', 'error');
            } else if (err?.name === 'AbortError') {
                outcome = '已取消';
                setAudioGenStatus('已取消');
            } else {
                if (err instanceof MiniMaxMusicAccessError) outcome = '音乐权限受限';
                const msg = err?.message || '录制失败，请检查服务配置。';
                setAudioError(msg);
                addToast(`歌曲生成失败：${msg.slice(0, 60)}`, 'error');
            }
        } finally {
            trackEvent('出歌生成结果', { provider: providerArg, 结果: outcome });
            if (audioAbortRef.current === ctrl) {
                setIsGeneratingAudio(false);
                audioAbortRef.current = null;
                markRegenerating(null);
            }
        }
    };

    const handleCancelGenerate = () => {
        audioAbortRef.current?.abort();
    };

    const downloadUnsavedTake = async () => {
        if (!unsavedTake) return;
        const ext = /wav/i.test(unsavedTake.type) ? 'wav' : /flac/i.test(unsavedTake.type) ? 'flac' : 'mp3';
        try {
            const result = await shareOrDownloadBlob({
                blob: unsavedTake, fileName: '本次录音.' + ext, nativeChunked: true,
                preferDownloadOnWeb: true, handlesFailure: true,
            });
            trackEvent('导出未保存录音', { 结果: result === 'cancelled' ? '取消' : '成功' });
            if (result !== 'cancelled') addToast(result === 'shared' ? '已分享录音' : '已开始下载录音', 'success');
        } catch {
            trackEvent('导出未保存录音', { 结果: '失败' });
            addToast('导出失败，录音仍在本页，可以重试。', 'error');
        }
    };

    // ── Shizuku-styled audio player wiring ──

    // Reset player state whenever the audio source changes (new render or song switch)
    useEffect(() => {
        setIsPlaying(false);
        setPlayProgress(0);
        setPlayDuration(0);
    }, [audioUrl]);

    const handleTogglePlay = useCallback(() => {
        const el = audioElRef.current;
        if (!el) return;
        if (el.paused) {
            el.play().catch(() => { /* autoplay can fail silently */ });
        } else {
            el.pause();
        }
    }, []);

    const handleSeek = useCallback((pct: number) => {
        const el = audioElRef.current;
        if (!el || !playDuration) return;
        el.currentTime = Math.max(0, Math.min(playDuration, pct * playDuration));
        setPlayProgress(el.currentTime);
    }, [playDuration]);

    const fmtTime = (s: number): string => {
        if (!isFinite(s) || s < 0) return '0:00';
        const m = Math.floor(s / 60);
        const sec = Math.floor(s % 60);
        return `${m}:${String(sec).padStart(2, '0')}`;
    };

    // ── Prompt modal: entry point + AI helper + confirm ──

    /** Open the unified "AI 出歌引导" modal — also the entry point for generation. */
    const openCustomPromptModal = () => {
        if (!activeSong) return;
        setProvider(selectedRecordingProvider(activeSong.musicProvider ?? activeSong.audio?.provider, available));
        // Pre-fill the editable tags with whatever would be sent right now
        const current = promptDrafts.get(activeSong.id) || activeSong.aceStepCustomTags || buildAceStepTags(activeSong, voicePresetId);
        setPromptDraft(current);
        setPromptGuidance('');
        setShowCustomPrompt(true);
        trackEvent('打开 AI 出歌引导弹窗');
    };

    /**
     * Modal "开始录制" — persist the final tags then kick off synth with them
     * passed directly (so we don't have to wait for state to flush).
     */
    const handleConfirmAndGenerate = async () => {
        if (!activeSong || !readyProvider || isGeneratingAudio || confirmingRecording.current) return;
        if (cooldownSecsLeft > 0) {
            addToast(`冷却中，请等待 ${cooldownSecsLeft}s`, 'info');
            return;
        }
        const tags = promptDraft.trim();
        if (!tags) {
            addToast('风格描述不能为空。', 'error');
            return;
        }
        const confirmation = Symbol();
        confirmingRecording.current = confirmation;
        try {
            await updateSong(activeSong.id, { aceStepCustomTags: tags });
            if (confirmingRecording.current !== confirmation) return;
            promptDrafts.delete(activeSong.id);
            setActiveSong(prev => prev?.id === activeSong.id ? { ...prev, aceStepCustomTags: tags } : prev);
            setShowCustomPrompt(false);
            await runSynth(readyProvider, tags);
        } catch {
            addToast('未能保存风格描述，请检查本机存储空间。', 'error');
        } finally {
            if (confirmingRecording.current === confirmation) confirmingRecording.current = null;
        }
    };

    const handleAiWritePrompt = async () => {
        if (!activeSong) return;
        const song = activeSong;
        trackEvent('让 AI 帮写出歌提示词');
        await promptGen.run('正在写风格描述', async gen => {
            // MiniMax 是中文模型 → 输出中文 natural-language prompt
            // ACE-Step 国外模型 → 输出英文 comma-separated tags
            const lang: 'en' | 'zh' = provider === 'ace-step' ? 'en' : 'zh';
            const generated = await generatePromptViaLLM(promptGuidance.trim(), song, apiConfig, collaborator, gen.signal, lang);
            gen.commit();
            promptDrafts.set(song.id, generated);
        });
    };

    /** Reset draft tags back to whatever the preset+genre+mood combo would be. */
    const handleResetCustomPrompt = () => {
        if (!activeSong) return;
        setPromptDraft(buildAceStepTags(activeSong, voicePresetId));
    };

    // ── 喜欢 → 加入「一起写的歌」专辑（同步到音乐 App） ──

    /** Stable synthetic song id derived from songId — avoids netease numeric collision. */
    const localSongIdFor = useCallback((songId: string): number => {
        // Use a hash of songId + a fixed negative offset to guarantee non-netease range
        let h = 0;
        for (let i = 0; i < songId.length; i++) {
            h = (Math.imul(31, h) + songId.charCodeAt(i)) | 0;
        }
        // Negative range is "free" — netease ids are positive 32/64-bit ints.
        return -1_000_000 - Math.abs(h);
    }, []);

    const isLikedToMusic = useMemo(() => {
        if (!activeSong) return false;
        const localId = localSongIdFor(activeSong.id);
        return localAlbumSongs.some(s => s.id === localId);
    }, [activeSong?.id, localAlbumSongs, localSongIdFor]);

    /** Compose user + char avatars side-by-side on canvas → data URL. */
    const buildDualCover = useCallback(async (charUrl: string, userUrl: string): Promise<string | null> => {
        try {
            // 头像可能是 blobref 令牌，令牌本身不是能加载的地址：直接喂给 Image 会加载
            // 失败，而失败被下面的 catch 收走，合影封面悄悄变成一张只有渐变的空白图。
            // 所以先解析成 data URL 再加载（非令牌原样返回，可以无条件调）。
            // 图已丢时解析结果是空串，此处抛出让调用方按「这张画不出来」处理。
            const loadImg = async (src: string) => {
                const url = await resolveRefToDataUrl(src);
                if (!url) throw new Error('avatar blob missing');
                return await new Promise<HTMLImageElement>((resolve, reject) => {
                    const img = new Image();
                    img.crossOrigin = 'anonymous';
                    img.onload = () => resolve(img);
                    img.onerror = () => reject(new Error('封面头像图片加载失败'));
                    img.src = url;
                });
            };
            const canvas = document.createElement('canvas');
            const SIZE = 400;
            canvas.width = SIZE; canvas.height = SIZE;
            const ctx = canvas.getContext('2d');
            if (!ctx) return null;

            // 樱粉 → 薰衣草 → 水蓝渐变背景
            const grad = ctx.createLinearGradient(0, 0, SIZE, SIZE);
            grad.addColorStop(0, '#f2b8c6');
            grad.addColorStop(0.5, '#c5b3e6');
            grad.addColorStop(1, '#9bcbf8');
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, SIZE, SIZE);

            // 半圆裁切左右两边 — 用户在左，char 在右
            const drawCircle = (img: HTMLImageElement, cx: number, cy: number, r: number) => {
                ctx.save();
                ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
                const ratio = Math.max(2 * r / img.width, 2 * r / img.height);
                const w = img.width * ratio; const h = img.height * ratio;
                ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
                ctx.restore();
                // 描边
                ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
                ctx.strokeStyle = 'rgba(255,255,255,0.85)';
                ctx.lineWidth = 5;
                ctx.stroke();
            };

            const tasks: Promise<HTMLImageElement | null>[] = [
                charUrl ? loadImg(charUrl).catch(() => null) : Promise.resolve(null),
                userUrl ? loadImg(userUrl).catch(() => null) : Promise.resolve(null),
            ];
            const [charImg, userImg] = await Promise.all(tasks);
            if (userImg) drawCircle(userImg, SIZE * 0.32, SIZE * 0.55, SIZE * 0.22);
            if (charImg) drawCircle(charImg, SIZE * 0.68, SIZE * 0.55, SIZE * 0.22);

            // 顶部小标题
            ctx.fillStyle = 'rgba(255,255,255,0.95)';
            ctx.font = 'bold 22px Georgia, "Noto Serif SC", serif';
            ctx.textAlign = 'center';
            ctx.fillText('一起写的歌', SIZE / 2, SIZE * 0.18);

            try {
                return canvas.toDataURL('image/jpeg', 0.85);
            } catch {
                // CORS taint — fallback null
                return null;
            }
        } catch {
            return null;
        }
    }, []);

    /** Open the manage-album-entry modal. Always opens regardless of liked state —
     *  for liked songs it lets you edit cover / remove / go listen; for unliked
     *  (user previously removed) it re-adds. */
    const handleSendToMusicApp = async () => {
        if (!activeSong || !activeSong.audio) {
            addToast('歌曲尚未生成', 'info');
            return;
        }
        // Prefer the user's artwork when this song already has one.
        setCoverMode(activeSong.coverImage ? 'upload' : 'char');
        setDualCoverUrl(null);
        setShowCoverConfirm(true);
    };

    const handleCoverUpload = async (file: File) => {
        if (!activeSong) return;
        if (!file.type.startsWith('image/')) {
            addToast('请选择图片文件', 'error');
            return;
        }
        if (file.size > 12 * 1024 * 1024) {
            addToast('图片请控制在 12MB 以内', 'error');
            return;
        }
        try {
            const coverImage = await putImageBlob(await processImageToBlob(file, { skipCompression: true }));
            const updated = { ...activeSong, coverImage };
            setActiveSong(updated);
            await updateSong(updated.id, { coverImage });
            setCoverMode('upload');
            addToast('封面已保存至歌词本', 'success');
        } catch (error) {
            addToast(imageFailure('歌曲封面', error, file), 'error');
        }
    };

    /** Remove the song from local album (un-like). Closes modal. */
    const handleRemoveFromAlbum = async () => {
        if (!activeSong) return;
        const confirmed = await requestConfirm({
            title: '移出「一起写的歌」？',
            message: `确定把《${activeSong.title || '未命名'}》从音乐 App 的「一起写的歌」专辑中移除吗？写歌本里的歌词和音频会保留。`,
            confirmText: '移除',
            variant: 'danger',
        });
        if (!confirmed) return;
        const localId = localSongIdFor(activeSong.id);
        if (!await removeLocalSong(localId)) {
            addToast('未能移出专辑，请稍后重试。', 'error');
            return;
        }
        setShowCoverConfirm(false);
        addToast('已从「一起写的歌」移除', 'info');
    };

    /** Step 2: confirm cover → actually add to album + play + jump to MusicApp. */
    const handleConfirmAddToAlbum = async () => {
        if (!activeSong || !activeSong.audio) return;

        const localId = localSongIdFor(activeSong.id);
        const authorNames = [
            userProfile?.name || '我',
            collaborator?.name || 'AI',
        ].filter(Boolean).join(' & ');

        // Resolve the chosen albumPic
        let albumPic = '';
        if (coverMode === 'char') {
            albumPic = collaborator?.avatar || '';
        } else if (coverMode === 'user') {
            albumPic = userProfile?.avatar || '';
        } else if (coverMode === 'dual') {
            // Reuse cached dual URL or build now
            if (dualCoverUrl) {
                albumPic = dualCoverUrl;
            } else {
                setIsBuildingDual(true);
                const built = await buildDualCover(collaborator?.avatar || '', userProfile?.avatar || '');
                setIsBuildingDual(false);
                albumPic = built || collaborator?.avatar || '';
            }
        } else if (coverMode === 'upload') {
            albumPic = activeSong.coverImage || collaborator?.avatar || '';
        }

        const durationSec = activeSong.audio.durationSec
            ?? Math.max(playDuration, 0)
            ?? 0;
        const lyricsText = buildMinimaxMusicLyrics(activeSong.lines);

        const localSong: MusicSong = {
            id: localId,
            name: activeSong.title || '未命名',
            artists: authorNames,
            album: '一起写的歌',
            albumPic,
            duration: durationSec,
            fee: 0,
            local: true,
            localAssetKey: activeSong.audio.assetKey,
            localMimeType: activeSong.audio.mimeType,
            localCoverStyle: activeSong.coverStyle,
            customAuthorCharIds: collaborator?.id ? [collaborator.id] : [],
            localLyrics: lyricsText,
        };
        if (!await addLocalSong(localSong, true)) {
            addToast('未能保存专辑和播放队列，请先备份后重试。', 'error');
            return;
        }
        trackEvent('把成品歌加进音乐 App 专辑');
        setShowCoverConfirm(false);
        addToast(`已加入「一起写的歌」专辑 ❤︎`, 'success');
        playSong(localSong, { alsoSetQueue: false });
        openApp(AppID.Music);
    };

    // Pre-compute the dual cover when user picks that mode for instant preview.
    useEffect(() => {
        if (coverMode !== 'dual' || dualCoverUrl || isBuildingDual) return;
        if (!collaborator?.avatar && !userProfile?.avatar) return;
        setIsBuildingDual(true);
        buildDualCover(collaborator?.avatar || '', userProfile?.avatar || '').then(url => {
            if (url) setDualCoverUrl(url);
            setIsBuildingDual(false);
        });
    }, [coverMode, collaborator?.avatar, userProfile?.avatar, dualCoverUrl, isBuildingDual, buildDualCover]);

    /** Apply a voice-preset chip click — overwrite the draft with new tag string. */
    const applyVoicePreset = (presetId: string) => {
        if (!activeSong) return;
        setVoicePresetId(presetId);
        setPromptDraft(buildAceStepTags(activeSong, presetId));
    };

    // ==================== RENDER ====================

    // --- Shelf View ---
    if (view === 'shelf') {
        const drafts = songs.filter(s => s.status === 'draft');
        const completed = songs.filter(s => s.status === 'completed');

        return (
            <div
                className="h-full w-full flex flex-col font-sans relative overflow-hidden"
                style={{ background: `linear-gradient(180deg, ${MusicC.bg} 0%, ${MusicC.bgDeep} 60%, ${MusicC.bgTint} 100%)` }}
            >
                {/* 装饰星星 */}
                <Sparkle size={9} color={MusicC.glow}    delay={0}   className="absolute top-20 left-6"   />
                <Sparkle size={7} color={MusicC.sakura}  delay={1.0} className="absolute top-44 right-8"  />
                <Sparkle size={6} color={MusicC.lavender} delay={0.6} className="absolute bottom-32 left-10" />
                <CrossStar size={8} color={MusicC.glow} delay={0.4} className="absolute bottom-20 right-7" solid={false} />

                {/* Header */}
                <div className="shrink-0 z-10 relative" style={{ paddingTop: 'var(--chrome-top)' }}>
                  <div className="flex items-center px-6 py-3">
                    <div className="flex justify-between items-center w-full">
                        <div style={{ color: MusicC.primary }}><BackButton onClick={closeApp} /></div>
                        <div className="text-center flex flex-col items-center">
                            <div className="flex items-center gap-2">
                                <Sparkle size={7} color={MusicC.glow} delay={0} />
                                <h1 className="text-[10px] tracking-[0.4em] uppercase" style={{ color: MusicC.faint, fontFamily: 'Georgia, serif' }}>Lyric</h1>
                                <Sparkle size={7} color={MusicC.sakura} delay={0.7} />
                            </div>
                            <p className="text-lg font-bold mt-0.5" style={{ color: MusicC.primary, fontFamily: 'Georgia, "Noto Serif SC", serif' }}>歌词手帖</p>
                        </div>
                        <button
                            onClick={() => { trackEvent('开始新建乐谱'); setView('create'); }}
                            className="p-2.5 rounded-full active:scale-95 transition-all"
                            style={{
                                background: `linear-gradient(135deg, ${MusicC.sakura}, ${MusicC.lavender})`,
                                color: 'white',
                                boxShadow: `0 3px 14px ${MusicC.sakura}55`,
                            }}
                            title="新建歌词本"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                        </button>
                    </div>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto px-5 pt-5 pb-8 space-y-7 no-scrollbar z-10">
                    {songs.length === 0 && (
                        <div className="flex flex-col items-center justify-center py-20 text-center px-8">
                            <div className="w-20 h-[2px] bg-stone-300/60 mb-8" />
                            <p className="text-base text-stone-500 leading-8" style={{ fontFamily: 'Georgia, "Noto Serif SC", serif' }}>
                                暂无歌曲
                            </p>
                            <p className="text-xs text-stone-500 mt-3 leading-6">
                                点击右上角的 +，开始第一本歌词手帖
                            </p>
                            <div className="w-20 h-[2px] bg-stone-300/60 mt-8" />
                            <button onClick={() => { trackEvent('开始新建乐谱'); setView('create'); }} className="mt-8 px-6 py-2.5 border border-stone-300 rounded text-sm text-stone-600 hover:bg-stone-100 active:scale-[0.98] transition-all">
                                开始写歌
                            </button>
                        </div>
                    )}

                    {/* Drafts */}
                    {drafts.length > 0 && (
                        <div>
                            <div className="flex items-center gap-3 mb-4 px-1">
                                <div className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                                <h2 className="text-[11px] font-medium text-stone-500 uppercase tracking-[0.2em]">草稿</h2>
                                <div className="flex-1 h-[1px] bg-stone-200/80" />
                            </div>
                            <div className="space-y-3">
                                {drafts.sort((a, b) => b.lastActiveAt - a.lastActiveAt).map(song => {
                                    const style = getCoverVisual(song.coverStyle);
                                    const char = characters.find(c => c.id === song.collaboratorId);
                                    const genreInfo = SONG_GENRES.find(g => g.id === song.genre);
                                    return (
                                        <div key={song.id} className="relative group">
                                            <div
                                                onClick={() => {
                                                    setActiveSong(song);
                                                    setLineDrafts({});
                                                    setWorkMode('notebook');
                                                    setView('write');
                                                }}
                                                className="flex items-stretch cursor-pointer active:scale-[0.99] transition-transform rounded-lg overflow-hidden border border-stone-200/80 bg-white shadow-sm"
                                            >
                                                {/* Mini cover spine */}
                                                <div className={`w-16 shrink-0 ${style.className} flex items-center justify-center`} style={style.style}>
                                                    <span className={`text-lg ${style.textClass}`}>{genreInfo?.icon || '♪'}</span>
                                                </div>
                                                <div className="flex-1 p-3.5 min-w-0">
                                                    <h3 className="font-semibold text-sm text-stone-700 truncate pr-7" style={{ fontFamily: 'Georgia, "Noto Serif SC", serif' }}>{song.title}</h3>
                                                    {song.subtitle && <p className="text-[11px] text-stone-500 truncate mt-0.5 italic">{song.subtitle}</p>}
                                                    <div className="flex items-center gap-2 mt-2 whitespace-nowrap">
                                                        <span className="text-[11px] text-stone-500">{genreInfo?.label}</span>
                                                        <span className="text-stone-300">·</span>
                                                        <span className="text-[11px] text-stone-500">{song.lines.filter(l => !l.isDraft).length} 行</span>
                                                        {song.lines.some(l => l.isDraft) && (
                                                            <span className="text-[11px] text-stone-500">{song.lines.filter(l => l.isDraft).length} 草稿</span>
                                                        )}
                                                        {char && (
                                                            <>
                                                                <span className="text-stone-300">·</span>
                                                                <span className="text-[11px] min-w-0 truncate text-stone-500">与 {char.name}</span>
                                                            </>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                            <button onClick={(e) => { e.stopPropagation(); handleDeleteSong(song.id); }} aria-label="删除" className="before:absolute before:-inset-2 before:content-[''] absolute top-2 right-2 bg-stone-100 text-stone-600 w-6 h-6 rounded-full flex items-center justify-center text-xs transition-colors hover:bg-red-50 hover:text-red-400">×</button>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* Completed */}
                    {completed.length > 0 && (
                        <div>
                            <div className="flex items-center gap-3 mb-4 px-1">
                                <div className="w-1.5 h-1.5 rounded-full bg-stone-400" />
                                <h2 className="text-[11px] font-medium text-stone-500 uppercase tracking-[0.2em]">已完成</h2>
                                <div className="flex-1 h-[1px] bg-stone-200/80" />
                            </div>
                            <div className="space-y-3">
                                {completed.sort((a, b) => (b.completedAt || b.lastActiveAt) - (a.completedAt || a.lastActiveAt)).map(song => {
                                    const style = getCoverVisual(song.coverStyle);
                                    const char = characters.find(c => c.id === song.collaboratorId);
                                    const genreInfo = SONG_GENRES.find(g => g.id === song.genre);
                                    const moodInfo = SONG_MOODS.find(m => m.id === song.mood);
                                    return (
                                        <div key={song.id} className="relative group">
                                            <div
                                                onClick={() => { setActiveSong(song); setView('preview'); }}
                                                className="flex items-stretch cursor-pointer active:scale-[0.99] transition-transform rounded-lg overflow-hidden border border-stone-200/80 bg-white shadow-sm"
                                            >
                                                <div className={`w-16 shrink-0 ${style.className} flex items-center justify-center`} style={style.style}>
                                                    <span className={`text-lg ${style.textClass}`}>{genreInfo?.icon || '♪'}</span>
                                                </div>
                                                <div className="flex-1 p-3.5 min-w-0">
                                                    <h3 className="font-semibold text-sm text-stone-700 truncate pr-7" style={{ fontFamily: 'Georgia, "Noto Serif SC", serif' }}>{song.title}</h3>
                                                    <div className="flex items-center gap-2 mt-1.5">
                                                        <span className="text-[11px] text-stone-500">{genreInfo?.label}</span>
                                                        <span className="text-stone-300">·</span>
                                                        <span className="text-[11px] text-stone-500">{moodInfo?.icon} {moodInfo?.label}</span>
                                                    </div>
                                                    <div className="flex items-center gap-2 mt-1">
                                                        {char && <TokenImg value={char.avatar} className="w-4 h-4 rounded-full object-cover" />}
                                                        <span className="text-[11px] text-stone-500">与 {char?.name} 创作</span>
                                                    </div>
                                                </div>
                                                <button
                                                    onClick={(e) => { e.stopPropagation(); setActiveSong(song); setShowShareModal(true); }}
                                                    className="p-3 text-stone-400 hover:text-stone-600 self-center transition-colors"
                                                    title="分享"
                                                >
                                                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M7.217 10.907a2.25 2.25 0 1 0 0 2.186m0-2.186c.18.324.283.696.283 1.093s-.103.77-.283 1.093m0-2.186 9.566-5.314m-9.566 7.5 9.566 5.314m0 0a2.25 2.25 0 1 0 3.935 2.186 2.25 2.25 0 0 0-3.935-2.186Zm0-12.814a2.25 2.25 0 1 0 3.933-2.185 2.25 2.25 0 0 0-3.933 2.185Z" /></svg>
                                                </button>
                                            </div>
                                            <button onClick={(e) => { e.stopPropagation(); handleDeleteSong(song.id); }} aria-label="删除" className="before:absolute before:-inset-2 before:content-[''] absolute top-2 right-12 bg-stone-100 text-stone-600 w-6 h-6 rounded-full flex items-center justify-center text-xs transition-colors hover:bg-red-50 hover:text-red-400">×</button>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>

                {/* Share Modal */}
                <Modal isOpen={showShareModal} title="分享乐谱" onClose={() => setShowShareModal(false)}>
                    <div className="space-y-2 max-h-[50vh] overflow-y-auto">
                        <p className="text-xs text-stone-500 mb-3">选择一个角色，以卡片形式把乐谱分享到聊天</p>
                        {/* 分组筛选（没建分组时不渲染），白底 Modal 走浅色 */}
                        <CharacterGroupFilterBar characters={characters} groups={characterGroups}
                            value={shareGroupId} onChange={setShareGroupId} className="mb-2" />
                        {filterCharactersByGroup(characters, characterGroups, shareGroupId).map(c => (
                            <button key={c.id} onClick={() => handleShareToChat(c.id)} className="w-full flex items-center gap-3 p-3 rounded-lg hover:bg-stone-50 border border-stone-100 transition-colors">
                                <TokenImg value={c.avatar} className="w-10 h-10 rounded-full object-cover" />
                                <span className="font-medium text-sm text-stone-700">{c.name}</span>
                            </button>
                        ))}
                    </div>
                </Modal>

                {confirmHookDialog}
            </div>
        );
    }

    // --- Create View ---
    if (view === 'create') {
        return (
            <div
                className="h-full w-full flex flex-col font-sans relative overflow-hidden"
                style={{ background: `linear-gradient(180deg, ${MusicC.bg} 0%, ${MusicC.bgDeep} 55%, ${MusicC.bgTint} 100%)` }}
            >
                {/* Floating background sparkles — purely decorative */}
                <Sparkle size={9} color={MusicC.glow}    delay={0}   className="absolute top-16 left-6"   />
                <Sparkle size={7} color={MusicC.sakura}  delay={1.2} className="absolute top-32 right-8"  />
                <Sparkle size={6} color={MusicC.lavender} delay={0.6} className="absolute top-52 left-12"  />
                <Sparkle size={8} color={MusicC.glow}    delay={1.8} className="absolute bottom-40 right-5" />
                <CrossStar size={9} color={MusicC.lavender} delay={0.4} className="absolute bottom-56 left-8" solid={false} />

                {/* Header — back + decorative title */}
                <div className="shrink-0 z-10 relative short-kb:hidden" style={{ paddingTop: 'var(--chrome-top)' }}>
                  <div className="h-16 flex items-center justify-between px-4">
                    <div style={{ color: MusicC.primary }}><BackButton onClick={() => setView('shelf')} /></div>
                    <div className="flex flex-col items-center">
                        <div className="flex items-center gap-2">
                            <Sparkle size={8} color={MusicC.glow} delay={0} />
                            <h2 className="text-sm font-bold tracking-[0.18em]" style={{ color: MusicC.primary, fontFamily: 'Georgia, "Noto Serif SC", serif' }}>新建手帖</h2>
                            <Sparkle size={8} color={MusicC.sakura} delay={0.8} />
                        </div>
                        <div className="text-[8.5px] tracking-[0.4em] mt-0.5" style={{ color: MusicC.faint, fontFamily: 'Georgia, serif' }}>— NEW PROJECT —</div>
                    </div>
                    <div className="w-9" />
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto px-5 pb-32 space-y-6 no-scrollbar relative z-10">
                    {/* 01 — 歌名 */}
                    <div className="space-y-2">
                        <div className="flex items-center gap-2 pl-1">
                            <span className="font-bold italic" style={{ fontFamily: 'Georgia, serif', color: MusicC.accent, fontSize: 18, letterSpacing: '0.05em' }}>01</span>
                            <CrossStar size={7} color={MusicC.glow} delay={0} />
                            <label className="text-[11px] font-bold" style={{ color: MusicC.primary }}>歌名</label>
                            <span className="text-[9px] tracking-[0.3em]" style={{ color: MusicC.faint, fontFamily: 'Georgia, serif' }}>SONG TITLE</span>
                        </div>
                        <div className="relative">
                            <input
                                value={tempTitle}
                                onChange={e => setTempTitle(e.target.value)}
                                placeholder="给本首歌取个名字吧～"
                                className="w-full rounded-2xl px-4 py-3 text-[13px] focus:outline-none transition-colors shizuku-glass"
                                style={{ color: MusicC.text, border: `1px solid ${MusicC.faint}40`, fontFamily: `'Noto Serif SC', Georgia, serif` }}
                            />
                            <PencilSimple size={14} weight="duotone" className="absolute right-4 top-1/2 -translate-y-1/2" style={{ color: MusicC.accent }} />
                        </div>
                    </div>

                    {/* 02 — 副标题 */}
                    <div className="space-y-2">
                        <div className="flex items-center gap-2 pl-1">
                            <span className="font-bold italic" style={{ fontFamily: 'Georgia, serif', color: MusicC.accent, fontSize: 18, letterSpacing: '0.05em' }}>02</span>
                            <CrossStar size={7} color={MusicC.sakura} delay={0.4} />
                            <label className="text-[11px] font-bold" style={{ color: MusicC.primary }}>副标题</label>
                            <span className="text-[9px] tracking-[0.3em]" style={{ color: MusicC.faint, fontFamily: 'Georgia, serif' }}>SUBTITLE</span>
                        </div>
                        <input
                            value={tempSubtitle}
                            onChange={e => setTempSubtitle(e.target.value)}
                            placeholder="这首歌想说什么呢？"
                            className="w-full rounded-2xl px-4 py-3 text-[13px] focus:outline-none transition-colors italic shizuku-glass"
                            style={{ color: MusicC.text, border: `1px solid ${MusicC.faint}40`, fontFamily: `'Noto Serif SC', Georgia, serif` }}
                        />
                    </div>

                    {/* 03 — 风格 */}
                    <div className="space-y-2">
                        <div className="flex items-center gap-2 pl-1">
                            <span className="font-bold italic" style={{ fontFamily: 'Georgia, serif', color: MusicC.accent, fontSize: 18, letterSpacing: '0.05em' }}>03</span>
                            <CrossStar size={7} color={MusicC.lavender} delay={0.7} />
                            <label className="text-[11px] font-bold" style={{ color: MusicC.primary }}>风格</label>
                            <span className="text-[9px] tracking-[0.3em]" style={{ color: MusicC.faint, fontFamily: 'Georgia, serif' }}>GENRE</span>
                        </div>
                        <div className="grid grid-cols-4 gap-1.5">
                            {SONG_GENRES.map(g => {
                                const active = tempGenre === g.id;
                                return (
                                    <button
                                        key={g.id}
                                        onClick={() => setTempGenre(g.id)}
                                        className="px-2 py-2 rounded-xl text-xs transition-all active:scale-95 flex items-center justify-center"
                                        style={active ? {
                                            background: `linear-gradient(135deg, ${MusicC.primary}, ${MusicC.accent})`,
                                            color: 'white',
                                            boxShadow: `0 3px 12px ${MusicC.glow}50`,
                                            border: '1px solid transparent',
                                            fontFamily: `'Noto Serif SC', Georgia, serif`,
                                        } : {
                                            background: 'rgba(255,255,255,0.7)',
                                            color: MusicC.primary,
                                            border: `1px solid ${MusicC.faint}50`,
                                            fontFamily: `'Noto Serif SC', Georgia, serif`,
                                        }}
                                    >
                                        <span className="font-medium tracking-wider">{g.label}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* 04 — 共创风格 */}
                    <div className="space-y-2">
                        <div className="flex items-center gap-2 pl-1">
                            <span className="font-bold italic" style={{ fontFamily: 'Georgia, serif', color: MusicC.accent, fontSize: 18, letterSpacing: '0.05em' }}>04</span>
                            <CrossStar size={7} color={MusicC.sakura} delay={0.4} />
                            <label className="text-[11px] font-bold" style={{ color: MusicC.primary }}>共创风格</label>
                            <span className="text-[9px] tracking-[0.24em]" style={{ color: MusicC.faint, fontFamily: 'Georgia, serif' }}>CO-WRITING</span>
                        </div>
                        <p className="text-xs tracking-tight pl-1" style={{ color: MusicC.muted }}>
                            决定合作角色写词和审词的方式，可与上方的音乐曲风自由搭配
                        </p>
                        <div
                            className="grid grid-cols-4 p-1 rounded-xl gap-1"
                            style={{ background: 'rgba(255,255,255,.52)', border: `1px solid ${MusicC.faint}35` }}
                        >
                            {LYRIC_STYLE_CATEGORIES.map(category => {
                                const active = tempLyricStyleCategory === category.id;
                                return (
                                    <button
                                        key={category.id}
                                        onClick={() => setTempLyricStyleCategory(category.id)}
                                        className="px-1 py-1.5 rounded-lg text-xs font-semibold transition-all truncate"
                                        style={active
                                            ? { color: 'white', background: MusicC.primary, boxShadow: `0 2px 8px ${MusicC.glow}35` }
                                            : { color: MusicC.muted }}
                                        title={category.label}
                                    >
                                        {category.shortLabel}
                                    </button>
                                );
                            })}
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                            {LYRIC_CO_WRITING_STYLES
                                .filter(style => style.category === 'adaptive' || style.category === tempLyricStyleCategory)
                                .map(style => {
                                const active = tempLyricStyle === style.id;
                                return (
                                    <button
                                        key={style.id}
                                        onClick={() => setTempLyricStyle(style.id)}
                                        className="px-2 py-2 rounded-xl text-xs font-medium transition-all active:scale-95 truncate"
                                        style={active ? {
                                            background: `linear-gradient(135deg, ${MusicC.sakura}, ${MusicC.lavender})`,
                                            color: 'white',
                                            boxShadow: `0 3px 12px ${MusicC.sakura}45`,
                                            border: '1px solid transparent',
                                        } : {
                                            background: 'rgba(255,255,255,0.7)',
                                            color: MusicC.primary,
                                            border: `1px solid ${MusicC.faint}50`,
                                        }}
                                        title={style.label}
                                    >
                                        {style.shortLabel}
                                    </button>
                                );
                            })}
                        </div>
                        <div
                            className="rounded-xl px-3 py-2.5 text-xs leading-relaxed"
                            style={{
                                color: MusicC.muted,
                                background: `linear-gradient(135deg, ${MusicC.glow}16, rgba(255,255,255,.55))`,
                                border: `1px solid ${MusicC.faint}40`,
                            }}
                        >
                            <span className="font-bold" style={{ color: MusicC.primary }}>
                                {getLyricCoWritingStyle(tempLyricStyle).label}
                            </span>
                            {' · '}
                            {getLyricCoWritingStyle(tempLyricStyle).desc}
                        </div>
                    </div>

                    {/* 05 — 情绪 */}
                    <div className="space-y-2">
                        <div className="flex items-center gap-2 pl-1">
                            <span className="font-bold italic" style={{ fontFamily: 'Georgia, serif', color: MusicC.accent, fontSize: 18, letterSpacing: '0.05em' }}>05</span>
                            <CrossStar size={7} color={MusicC.glow} delay={0.3} />
                            <label className="text-[11px] font-bold" style={{ color: MusicC.primary }}>情绪</label>
                            <span className="text-[9px] tracking-[0.3em]" style={{ color: MusicC.faint, fontFamily: 'Georgia, serif' }}>MOOD</span>
                        </div>
                        <div className="grid grid-cols-4 gap-1.5">
                            {SONG_MOODS.map(m => {
                                const active = tempMood === m.id;
                                return (
                                    <button
                                        key={m.id}
                                        onClick={() => setTempMood(m.id)}
                                        className="px-2 py-2 rounded-xl text-xs transition-all active:scale-95 flex items-center justify-center"
                                        style={active ? {
                                            background: `linear-gradient(135deg, ${MusicC.sakura}, ${MusicC.lavender})`,
                                            color: 'white',
                                            boxShadow: `0 3px 12px ${MusicC.sakura}50`,
                                            border: '1px solid transparent',
                                            fontFamily: `'Noto Serif SC', Georgia, serif`,
                                        } : {
                                            background: 'rgba(255,255,255,0.7)',
                                            color: MusicC.primary,
                                            border: `1px solid ${MusicC.faint}50`,
                                            fontFamily: `'Noto Serif SC', Georgia, serif`,
                                        }}
                                    >
                                        <span className="font-medium tracking-wider">{m.label}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* 06 — 歌词结构 */}
                    <div className="space-y-2">
                        <div className="flex items-center gap-2 pl-1">
                            <span className="font-bold italic" style={{ fontFamily: 'Georgia, serif', color: MusicC.accent, fontSize: 18, letterSpacing: '0.05em' }}>06</span>
                            <CrossStar size={7} color={MusicC.sakura} delay={0.9} />
                            <label className="text-[11px] font-bold" style={{ color: MusicC.primary }}>歌词结构</label>
                            <span className="text-[9px] tracking-[0.3em]" style={{ color: MusicC.faint, fontFamily: 'Georgia, serif' }}>LYRIC STRUCTURE</span>
                        </div>
                        <p className="text-xs pl-1" style={{ color: MusicC.muted }}>选择一个结构作为歌词骨架，之后可自由调整</p>
                        <div className="grid grid-cols-2 gap-2">
                            {LYRIC_TEMPLATES.map(t => {
                                const active = tempTemplate === t.id;
                                const totalLines = t.structure.reduce((sum, s) => sum + s.lines, 0);
                                return (
                                    <button
                                        key={t.id}
                                        onClick={() => setTempTemplate(t.id)}
                                        className="text-left p-3 rounded-2xl transition-all active:scale-[0.98] relative overflow-hidden"
                                        style={active ? {
                                            background: `linear-gradient(135deg, ${MusicC.glow}25, ${MusicC.sakura}15)`,
                                            border: `1.5px solid ${MusicC.accent}80`,
                                            boxShadow: `0 3px 14px ${MusicC.glow}30`,
                                        } : {
                                            background: 'rgba(255,255,255,0.7)',
                                            border: `1px solid ${MusicC.faint}40`,
                                        }}
                                    >
                                        <div className="flex items-center gap-1.5 mb-1">
                                            <span className="text-[14px] leading-none" style={{ color: active ? MusicC.accent : MusicC.primary, fontFamily: 'Georgia, serif' }}>{t.icon}</span>
                                            <span className="text-[12px] font-bold" style={{ color: MusicC.primary }}>{t.label}</span>
                                            {totalLines > 0 && (
                                                <span className="text-[11px] ml-auto" style={{ color: MusicC.muted }}>
                                                    {totalLines} 句
                                                </span>
                                            )}
                                        </div>
                                        <div className="text-xs leading-snug" style={{ color: MusicC.muted }}>
                                            {t.desc}
                                        </div>
                                    </button>
                                );
                            })}
                            <button
                                onClick={() => setTempTemplate('custom')}
                                className="text-left p-3 rounded-2xl transition-all active:scale-[0.98] relative overflow-hidden"
                                style={tempTemplate === 'custom' ? {
                                    background: `linear-gradient(135deg, ${MusicC.glow}25, ${MusicC.sakura}15)`,
                                    border: `1.5px solid ${MusicC.accent}80`,
                                    boxShadow: `0 3px 14px ${MusicC.glow}30`,
                                } : {
                                    background: 'rgba(255,255,255,0.7)',
                                    border: `1px solid ${MusicC.faint}40`,
                                }}
                            >
                                <div className="flex items-center gap-1.5 mb-1">
                                    <span className="text-[14px] leading-none" style={{ color: MusicC.accent }}>⌘</span>
                                    <span className="text-[12px] font-bold" style={{ color: MusicC.primary }}>高级自定义</span>
                                    <span className="text-[11px] ml-auto" style={{ color: MusicC.muted }}>
                                        {tempCustomSections.reduce((sum, section) => sum + section.lines, 0)} 句
                                    </span>
                                </div>
                                <div className="text-xs leading-snug" style={{ color: MusicC.muted }}>
                                    自定义段落、句数与每句字数
                                </div>
                            </button>
                        </div>
                        {tempTemplate === 'custom' && (
                            <div
                                className="mt-3 rounded-2xl px-3 py-3 space-y-2"
                                style={{ background: 'rgba(255,255,255,.58)', border: `1px solid ${MusicC.faint}45` }}
                            >
                                {tempCustomSections.map((section, index) => (
                                    <div key={`${section.section}-${index}`} className="grid grid-cols-[1fr_64px_76px_28px] gap-2 items-center">
                                        <select
                                            value={section.section}
                                            onChange={event => updateCustomTemplateSection(index, { section: event.target.value as SongLine['section'] })}
                                            className="min-w-0 rounded-lg bg-white/80 px-2 py-2 text-xs outline-none"
                                            style={{ color: MusicC.primary, border: `1px solid ${MusicC.faint}45` }}
                                        >
                                            {Object.entries(SECTION_LABELS)
                                                .filter(([key]) => key !== 'free')
                                                .map(([key, info]) => <option key={key} value={key}>{info.label}</option>)}
                                        </select>
                                        <label className="relative">
                                            <input
                                                type="number"
                                                min={1}
                                                max={16}
                                                value={section.lines}
                                                onChange={event => updateCustomTemplateSection(index, { lines: Math.max(1, Math.min(16, Number(event.target.value) || 1)) })}
                                                className="w-full rounded-lg bg-white/80 pl-2 pr-5 py-2 text-xs outline-none"
                                                style={{ color: MusicC.primary, border: `1px solid ${MusicC.faint}45` }}
                                            />
                                            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px]" style={{ color: MusicC.muted }}>句</span>
                                        </label>
                                        <input
                                            value={section.chars}
                                            onChange={event => updateCustomTemplateSection(index, { chars: event.target.value })}
                                            placeholder="如 7-10"
                                            className="w-full rounded-lg bg-white/80 px-2 py-2 text-xs outline-none"
                                            style={{ color: MusicC.primary, border: `1px solid ${MusicC.faint}45` }}
                                            aria-label="每句字数"
                                        />
                                        <button
                                            onClick={() => setTempCustomSections(prev => prev.filter((_, i) => i !== index))}
                                            disabled={tempCustomSections.length <= 1}
                                            className="relative before:absolute before:-inset-1.5 before:content-[''] w-7 h-7 rounded-full flex items-center justify-center disabled:opacity-25"
                                            style={{ color: MusicC.muted }}
                                            aria-label="删除段落"
                                        >
                                            <Trash size={13} />
                                        </button>
                                    </div>
                                ))}
                                <button
                                    onClick={() => setTempCustomSections(prev => [...prev, { section: 'verse', lines: 4, chars: '8-12' }])}
                                    className="w-full flex items-center justify-center gap-1.5 py-2 text-xs rounded-xl"
                                    style={{ color: MusicC.primary, border: `1px dashed ${MusicC.faint}70` }}
                                >
                                    <Plus size={12} /> 添加段落
                                </button>
                            </div>
                        )}
                    </div>
                </div>

                {/* "下一步" 大粉色游戏风按钮 */}
                <div
                    className="absolute bottom-0 left-0 w-full pl-[max(1.25rem,var(--safe-left,0px))] pr-[max(1.25rem,var(--safe-right,0px))] pt-4 pb-6 short:pt-2 short:pb-3 short-kb:hidden z-20"
                    style={{
                        background: `linear-gradient(to top, ${MusicC.bg}f5 60%, ${MusicC.bg}cc 90%, ${MusicC.bg}00 100%)`,
                    }}
                >
                    <button
                        onClick={handleGoPartner}
                        className="relative w-full rounded-[28px] py-4 short:py-2 font-bold tracking-[0.15em] text-white active:scale-[0.98] transition-transform overflow-hidden"
                        style={{
                            background: `linear-gradient(135deg, ${MusicC.sakura} 0%, ${MusicC.lavender} 100%)`,
                            boxShadow: `0 8px 28px ${MusicC.sakura}55, 0 0 60px ${MusicC.sakura}25, inset 0 1px 0 rgba(255,255,255,0.4)`,
                            fontFamily: 'Georgia, "Noto Serif SC", serif',
                        }}
                    >
                        {/* 装饰星星 */}
                        <Sparkle size={8}  color="#fff" delay={0}   className="absolute top-2 left-6  opacity-80" />
                        <Sparkle size={6}  color="#fff" delay={0.7} className="absolute bottom-3 left-12 opacity-70" />
                        <Sparkle size={7}  color="#fff" delay={1.4} className="absolute top-3 right-14 opacity-80" />
                        <CrossStar size={9} color="#fff" delay={0.5} className="absolute bottom-2 right-6" solid={false} />
                        {/* 移动高光 */}
                        <span className="absolute inset-0 pointer-events-none"
                            style={{
                                background: `linear-gradient(105deg, transparent 30%, rgba(255,255,255,0.28) 50%, transparent 70%)`,
                                backgroundSize: '200% 100%',
                                animation: 'shizuku-shimmer 4s ease-in-out infinite',
                            }} />
                        <span className="relative inline-flex flex-col items-center justify-center gap-0.5">
                            <span className="inline-flex items-center gap-2 text-[14px]">
                                下一步，选择你的创作伙伴
                                <MusicNotes size={16} weight="fill" />
                            </span>
                            <span className="text-[9px] tracking-[0.5em] opacity-80" style={{ fontFamily: 'Georgia, serif' }}>— NEXT STEP —</span>
                        </span>
                    </button>
                </div>
            </div>
        );
    }

    // --- Partner View (Step 2 of create flow) ---
    if (view === 'partner') {
        // 按分组筛出的伙伴候选（筛选只影响显示，已选中的 tempCollaboratorId 不受影响）
        const partnerChars = filterCharactersByGroup(characters, characterGroups, partnerGroupId);
        return (
            <div
                className="h-full w-full flex flex-col font-sans relative overflow-hidden"
                style={{ background: `linear-gradient(180deg, ${MusicC.bg} 0%, ${MusicC.bgDeep} 55%, ${MusicC.bgTint} 100%)` }}
            >
                {/* 装饰 */}
                <Sparkle size={9} color={MusicC.glow}    delay={0}   className="absolute top-14 right-6"  />
                <Sparkle size={7} color={MusicC.sakura}  delay={1.0} className="absolute top-36 left-7"   />
                <Sparkle size={6} color={MusicC.lavender} delay={0.5} className="absolute top-60 right-10" />
                <CrossStar size={8} color={MusicC.glow} delay={1.6} className="absolute bottom-48 left-6" solid={false} />
                <Sparkle size={8} color={MusicC.sakura}  delay={0.3} className="absolute bottom-32 right-12" />

                {/* Header */}
                <div className="shrink-0 z-10 relative" style={{ paddingTop: 'var(--chrome-top)' }}>
                  <div className="h-16 flex items-center justify-between px-4">
                    <div style={{ color: MusicC.primary }}><BackButton onClick={() => setView('create')} /></div>
                    <div className="flex flex-col items-center">
                        <div className="flex items-center gap-2">
                            <Sparkle size={8} color={MusicC.glow} delay={0} />
                            <h2 className="text-sm font-bold tracking-[0.18em]" style={{ color: MusicC.primary, fontFamily: 'Georgia, "Noto Serif SC", serif' }}>创作伙伴</h2>
                            <Sparkle size={8} color={MusicC.sakura} delay={0.8} />
                        </div>
                        <div className="text-[8.5px] tracking-[0.4em] mt-0.5" style={{ color: MusicC.faint, fontFamily: 'Georgia, serif' }}>— PARTNER —</div>
                    </div>
                    <div className="w-9" />
                  </div>
                </div>

                <p className="text-xs text-center pb-3 px-6 z-10 relative" style={{ color: MusicC.muted }}>选一个伙伴，陪你一起创作吧</p>

                <div className="flex-1 overflow-y-auto px-5 pb-32 space-y-5 no-scrollbar relative z-10">
                    {/* 分组筛选（没建分组时不渲染），浅色梦幻底 */}
                    <CharacterGroupFilterBar characters={characters} groups={characterGroups}
                        value={partnerGroupId} onChange={setPartnerGroupId} />
                    {/* Collaborator list */}
                    <div className="space-y-2">
                        {partnerChars.map(c => {
                            const active = tempCollaboratorId === c.id;
                            return (
                                <button
                                    key={c.id}
                                    onClick={() => setTempCollaboratorId(c.id)}
                                    className="w-full flex items-center gap-3 p-3 rounded-2xl transition-all active:scale-[0.99] relative overflow-hidden"
                                    style={active ? {
                                        background: `linear-gradient(135deg, ${MusicC.glow}28, ${MusicC.sakura}15)`,
                                        border: `1.5px solid ${MusicC.accent}90`,
                                        boxShadow: `0 4px 16px ${MusicC.glow}35`,
                                    } : {
                                        background: 'rgba(255,255,255,0.75)',
                                        border: `1px solid ${MusicC.faint}40`,
                                    }}
                                >
                                    <div className="relative shrink-0">
                                        <TokenImg value={c.avatar} className="w-12 h-12 rounded-2xl object-cover" />
                                        {active && <Sparkle size={9} color={MusicC.sakura} delay={0} className="absolute -top-1 -right-1" />}
                                    </div>
                                    <div className="text-left flex-1 min-w-0">
                                        <div className="font-bold text-[13px]" style={{ color: MusicC.primary }}>{c.name}</div>
                                        <div className="text-xs truncate leading-snug mt-0.5" style={{ color: MusicC.muted }}>{c.description || '将作为你的音乐共创搭档'}</div>
                                    </div>
                                    {active && (
                                        <div className="w-6 h-6 rounded-full flex items-center justify-center shrink-0"
                                            style={{ background: `linear-gradient(135deg, ${MusicC.primary}, ${MusicC.accent})`, color: 'white', boxShadow: `0 2px 8px ${MusicC.glow}60` }}>
                                            <Check size={11} weight="bold" />
                                        </div>
                                    )}
                                </button>
                            );
                        })}
                        {characters.length === 0 && (
                            <div className="rounded-2xl p-5 text-center" style={{ background: 'rgba(255,255,255,0.6)', border: `1px dashed ${MusicC.faint}80` }}>
                                <p className="text-[12px]" style={{ color: MusicC.muted }}>暂无可选角色，请先创建角色</p>
                            </div>
                        )}
                        {/* 有角色但当前分组筛后为空 */}
                        {characters.length > 0 && partnerChars.length === 0 && (
                            <div className="rounded-2xl p-5 text-center" style={{ background: 'rgba(255,255,255,0.6)', border: `1px dashed ${MusicC.faint}80` }}>
                                <p className="text-[12px]" style={{ color: MusicC.muted }}>该分组下暂无角色</p>
                            </div>
                        )}
                    </div>

                    {/* 纸张色调 */}
                    <div className="space-y-2 pt-1">
                        <div className="flex items-center gap-2 pl-1">
                            <CrossStar size={7} color={MusicC.glow} delay={0} />
                            <label className="text-[11px] font-bold" style={{ color: MusicC.primary }}>纸张色调</label>
                            <span className="text-[9px] tracking-[0.3em]" style={{ color: MusicC.faint, fontFamily: 'Georgia, serif' }}>PAPER TONE</span>
                        </div>
                        <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
                            {COVER_STYLES.map(s => {
                                const active = tempCoverStyle === s.id;
                                return (
                                    <div key={s.id} className="flex flex-col items-center gap-1 shrink-0">
                                        <button
                                            onClick={() => setTempCoverStyle(s.id)}
                                            className={`w-12 h-12 rounded-xl bg-gradient-to-br ${s.gradient} shrink-0 transition-all active:scale-95`}
                                            style={active ? {
                                                boxShadow: `0 0 0 2px ${MusicC.accent}, 0 4px 14px ${MusicC.glow}40`,
                                            } : {
                                                border: `1px solid ${MusicC.faint}60`,
                                                opacity: 0.85,
                                            }}
                                            title={s.label}
                                        />
                                        <span className="text-[10px]" style={{ color: active ? MusicC.primary : MusicC.muted }}>{s.label}</span>
                                    </div>
                                );
                            })}
                            <div className="flex flex-col items-center gap-1 shrink-0">
                                <button
                                    onClick={() => setTempCoverStyle(buildCustomCoverStyleId())}
                                    className="w-12 h-12 rounded-xl shrink-0 transition-all active:scale-95"
                                    style={isCustomCoverStyle(tempCoverStyle) ? {
                                        backgroundImage: `linear-gradient(135deg, ${customCoverFrom} 0%, ${customCoverVia} 50%, ${customCoverTo} 100%)`,
                                        boxShadow: `0 0 0 2px ${MusicC.accent}, 0 4px 14px ${MusicC.glow}40`,
                                    } : {
                                        backgroundImage: `linear-gradient(135deg, ${customCoverFrom} 0%, ${customCoverVia} 50%, ${customCoverTo} 100%)`,
                                        border: `1px solid ${MusicC.faint}60`,
                                        opacity: 0.85,
                                    }}
                                    title="自定义"
                                />
                                <span className="text-[10px]" style={{ color: isCustomCoverStyle(tempCoverStyle) ? MusicC.primary : MusicC.muted }}>自定义</span>
                            </div>
                        </div>
                    </div>

                    {/* 自定义色调 */}
                    <div className="space-y-2">
                        <div className="flex items-center gap-2 pl-1">
                            <CrossStar size={7} color={MusicC.sakura} delay={0.3} />
                            <label className="text-[11px] font-bold" style={{ color: MusicC.primary }}>自定义色调</label>
                            <span className="text-[9px] tracking-[0.3em]" style={{ color: MusicC.faint, fontFamily: 'Georgia, serif' }}>CUSTOM COLOR</span>
                        </div>
                        <div className="rounded-2xl p-4 shizuku-glass" style={{ border: `1px solid ${MusicC.faint}40` }}>
                            <div className="grid grid-cols-3 gap-3">
                                {([
                                    { label: '起点色', color: customCoverFrom, position: 'from' },
                                    { label: '中间色', color: customCoverVia, position: 'via' },
                                    { label: '终点色', color: customCoverTo,  position: 'to'   }
                                ] as const).map(item => (
                                    <label key={item.label} className="space-y-1.5">
                                        <span className="block text-[11px]" style={{ color: MusicC.muted }}>{item.label}</span>
                                        <div className="rounded-lg overflow-hidden" style={{ height: 28, background: item.color, border: `1px solid ${MusicC.faint}40`, boxShadow: `inset 0 1px 0 rgba(255,255,255,0.2)` }}>
                                            <input
                                                type="color"
                                                value={item.color}
                                                onChange={(e) => updateCustomCoverColor(item.position, e.target.value)}
                                                // 项目里没有可复用的自定义取色器，这里保留系统取色面板（色块本身是自己画的）；
                                                // 写歌页是浅色底，锁定浅色方案，深色主题下弹出的面板也不会突兀
                                                className="w-full h-full opacity-0 cursor-pointer [color-scheme:light]"
                                            />
                                        </div>
                                    </label>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>

                {/* "翻开新的第一页" 大紫色游戏风按钮 */}
                <div
                    className="absolute bottom-0 left-0 w-full pl-[max(1.25rem,var(--safe-left,0px))] pr-[max(1.25rem,var(--safe-right,0px))] pt-4 pb-6 short:pt-2 short:pb-3 z-20"
                    style={{
                        background: `linear-gradient(to top, ${MusicC.bg}f5 60%, ${MusicC.bg}cc 90%, ${MusicC.bg}00 100%)`,
                    }}
                >
                    <button
                        onClick={handleCreate}
                        disabled={!tempCollaboratorId}
                        className="relative w-full rounded-[28px] py-4 short:py-2 font-bold tracking-[0.15em] text-white active:scale-[0.98] transition-transform overflow-hidden disabled:opacity-50"
                        style={{
                            background: `linear-gradient(135deg, ${MusicC.primary} 0%, ${MusicC.accent} 55%, ${MusicC.lavender} 100%)`,
                            boxShadow: `0 8px 28px ${MusicC.glow}70, 0 0 70px ${MusicC.lavender}30, inset 0 1px 0 rgba(255,255,255,0.4)`,
                            fontFamily: 'Georgia, "Noto Serif SC", serif',
                        }}
                    >
                        <Sparkle size={8}  color="#fff" delay={0}   className="absolute top-2 left-7  opacity-80" />
                        <Sparkle size={6}  color="#fff" delay={0.7} className="absolute bottom-3 left-14 opacity-70" />
                        <CrossStar size={9} color="#fff" delay={0.4} className="absolute top-2 right-7" solid={false} />
                        <Sparkle size={7}  color="#fff" delay={1.4} className="absolute bottom-2 right-12 opacity-80" />
                        <span className="absolute inset-0 pointer-events-none"
                            style={{
                                background: `linear-gradient(105deg, transparent 30%, rgba(255,255,255,0.28) 50%, transparent 70%)`,
                                backgroundSize: '200% 100%',
                                animation: 'shizuku-shimmer 4s ease-in-out infinite',
                            }} />
                        <span className="relative inline-flex flex-col items-center justify-center gap-0.5">
                            <span className="inline-flex items-center gap-2 text-[14px]">
                                <Feather size={16} weight="fill" />
                                翻开新的第一页
                            </span>
                            <span className="text-[9px] tracking-[0.5em] opacity-80" style={{ fontFamily: 'Georgia, serif' }}>— LET'S BEGIN —</span>
                        </span>
                    </button>
                </div>
            </div>
        );
    }

    // --- Preview View (completed songs) ---
    if (view === 'preview' && activeSong) {
        const style = getCoverVisual(activeSong.coverStyle);
        const paper = getPaperTheme(activeSong.coverStyle);
        const genreInfo = SONG_GENRES.find(g => g.id === activeSong.genre);
        const moodInfo = SONG_MOODS.find(m => m.id === activeSong.mood);

        let currentSec = '';
        return (
            <div className="h-full w-full flex flex-col font-sans relative overflow-hidden" style={{ background: paper.background, color: paper.ink }}>
                {/* 横过来的手机上封面和歌词一起滚动；其余情况这层不参与布局 */}
                <div className="contents short:block short:flex-1 short:min-h-0 short:overflow-y-auto short:ml-[calc(-1*var(--safe-left,0px))] short:mr-[calc(-1*var(--safe-right,0px))] short:pl-[var(--safe-left,0px)] short:pr-[var(--safe-right,0px)] no-scrollbar">
                {/* Cover / Title Page */}
                {/* 自选色封面上的字固定白色，状态栏跟封面字一致 */}
                <div className={`${style.className} ${style.textClass} sully-side-bleed relative shrink-0 short:!min-h-0`} data-statusbar-tone={activeSong.coverStyle === 'midnight' || isCustomCoverStyle(activeSong.coverStyle) ? 'light' : undefined} style={{ ...style.style, minHeight: 'calc(220px + var(--chrome-top))', paddingTop: 'var(--chrome-top)' }}>
                    {/* 封面颜色由歌曲风格决定，返回键保留浅黑底圆保证看得见 */}
                    <div className="absolute left-6 z-10" style={{ top: 'calc(var(--chrome-top) + 1rem)' }}>
                        <BackButton onClick={() => { setView('shelf'); setActiveSong(null); }} className="bg-black/10" />
                    </div>
                    <button onClick={() => { setShowShareModal(true); }} className="absolute right-4 p-2 rounded-full bg-black/10 hover:bg-black/20 transition-colors z-10" style={{ top: 'calc(var(--chrome-top) + 1rem)' }}>
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M7.217 10.907a2.25 2.25 0 1 0 0 2.186m0-2.186c.18.324.283.696.283 1.093s-.103.77-.283 1.093m0-2.186 9.566-5.314m-9.566 7.5 9.566 5.314m0 0a2.25 2.25 0 1 0 3.935 2.186 2.25 2.25 0 0 0-3.935-2.186Zm0-12.814a2.25 2.25 0 1 0 3.933-2.185 2.25 2.25 0 0 0-3.933 2.185Z" /></svg>
                    </button>
                    {/* Album-style title layout */}
                    <div className="flex flex-col items-center justify-end h-full px-8 pb-8 pt-16 short:px-16 short:pt-4 short:pb-4">
                        <div className="w-12 h-[1px] bg-current opacity-20 mb-5 short:hidden" />
                        <h1 className="text-2xl font-semibold text-center leading-tight" style={{ fontFamily: 'Georgia, "Noto Serif SC", serif' }}>{activeSong.title}</h1>
                        {activeSong.subtitle && <p className="text-sm opacity-80 mt-2 italic text-center">{activeSong.subtitle}</p>}
                        <div className="flex items-center gap-3 mt-4 text-[11px] opacity-80">
                            <span>{genreInfo?.label}</span>
                            <span>·</span>
                            <span>{moodInfo?.label}</span>
                        </div>
                        {collaborator && (
                            <div className="flex items-center gap-2 mt-3 opacity-80">
                                <TokenImg value={collaborator.avatar} className="w-5 h-5 rounded-full object-cover" />
                                <span className="text-[11px]">与 {collaborator.name} 创作</span>
                            </div>
                        )}
                        <div className="w-12 h-[1px] bg-current opacity-20 mt-5 short:hidden" />
                    </div>
                </div>

                {/* Lyrics body — like a booklet page (draft lines excluded) */}
                <div className="flex-1 overflow-y-auto short:overflow-visible px-8 py-8 short:pt-5 no-scrollbar relative z-10 pb-44">
                    {activeSong.lines.filter(l => !l.isDraft).map(line => {
                        const showSection = line.section !== currentSec;
                        if (showSection) currentSec = line.section;
                        return (
                            <div key={line.id}>
                                {showSection && (
                                    <div className="mt-8 mb-4 first:mt-0 flex items-center gap-3">
                                        <div className="w-6 h-[1px]" style={{ background: paper.rule }} />
                                        <span className="text-[11px] uppercase tracking-[0.2em] font-medium" style={{ color: paper.muted }}>{SECTION_LABELS[line.section]?.label || line.section}</span>
                                        <div className="flex-1 h-[1px]" style={{ background: paper.rule }} />
                                    </div>
                                )}
                                <p className="text-[15px] leading-[2.2] py-0" style={{ color: paper.ink, fontFamily: 'Georgia, "Noto Serif SC", serif' }}>{line.content}</p>
                            </div>
                        );
                    })}
                    {/* End mark */}
                    <div className="flex justify-center mt-10 mb-4">
                        <div className="w-8 h-[1px]" style={{ background: paper.rule }} />
                    </div>
                </div>

                </div>

                {/* ─── Shizuku-themed AI 出歌 / Audio Dock ─── */}
                <div
                    className="absolute bottom-0 left-0 right-0 z-20 pb-safe pl-[var(--safe-left,0px)] pr-[var(--safe-right,0px)]"
                    style={{
                        background: `linear-gradient(to top, ${MusicC.bg}f8 60%, ${MusicC.bg}cc 90%, ${MusicC.bg}00 100%)`,
                        backdropFilter: 'blur(18px)',
                        WebkitBackdropFilter: 'blur(18px)',
                        borderTop: `1px solid ${MusicC.glow}25`,
                        boxShadow: `0 -8px 32px ${MusicC.glow}10`,
                    }}
                >
                    {/* Hidden audio element drives our custom shizuku player */}
                    {audioUrl && (
                        <audio
                            ref={audioElRef}
                            src={audioUrl}
                            onPlay={() => setIsPlaying(true)}
                            onPause={() => setIsPlaying(false)}
                            onLoadedMetadata={(e) => setPlayDuration((e.target as HTMLAudioElement).duration || 0)}
                            onTimeUpdate={(e) => setPlayProgress((e.target as HTMLAudioElement).currentTime || 0)}
                            onEnded={() => setIsPlaying(false)}
                            preload="metadata"
                            className="hidden"
                        />
                    )}

                    <div className="relative px-4 py-3.5">
                        {/* Floating sparkle decorations — pointer-none */}
                        <div className="pointer-events-none absolute inset-0 overflow-hidden">
                            <Sparkle size={9} className="absolute top-2 right-6" color={MusicC.glow} delay={0} />
                            <Sparkle size={7} className="absolute top-4 left-8" color={MusicC.sakura} delay={1.2} />
                            <Sparkle size={5} className="absolute bottom-3 right-1/3" color={MusicC.lavender} delay={0.6} />
                        </div>

                        {audioUrl && !isGeneratingAudio ? (
                            // ── State A: audio ready — shizuku mini player ──
                            <div className="relative flex items-center gap-3">
                                <div
                                    className="relative w-12 h-12 rounded-full shrink-0 flex items-center justify-center overflow-hidden"
                                    style={{
                                        background: `radial-gradient(circle at 35% 35%, ${MusicC.accent}, ${MusicC.primary})`,
                                        boxShadow: `0 4px 18px ${MusicC.glow}40, inset 0 1px 0 rgba(255,255,255,0.3)`,
                                        animation: isPlaying ? 'shizuku-vinyl 6s linear infinite' : 'none',
                                    }}
                                >
                                    <div
                                        className="absolute inset-1 rounded-full pointer-events-none"
                                        style={{ background: `repeating-radial-gradient(circle at center, transparent 0px, transparent 2px, rgba(255,255,255,0.08) 3px, transparent 4px)` }}
                                    />
                                    <div
                                        className="w-4 h-4 rounded-full"
                                        style={{
                                            background: `radial-gradient(circle at 30% 30%, white, ${MusicC.soft})`,
                                            boxShadow: `inset 0 1px 2px rgba(0,0,0,0.15)`,
                                        }}
                                    />
                                </div>

                                <div className="flex-1 min-w-0">
                                    {/* 横过来的手机够宽，两行并成一行，把高度让给歌词 */}
                                    <div className="contents short:flex short:items-center">
                                    <div className="flex items-center gap-1.5 mb-1 short:mb-1.5">
                                        <MetaChip>
                                            {activeSong.audio?.provider === 'ace-step'
                                                ? 'ACE-Step'
                                                : activeSong.audio?.provider === 'minimax-paid'
                                                    ? 'MiniMax'
                                                    : 'MiniMax · 旧版'}
                                        </MetaChip>
                                        {activeSong.audio?.generatedAt && (
                                            <span className="text-[10px] whitespace-nowrap" style={{ color: MusicC.muted, fontFamily: 'monospace' }}>
                                                {new Date(activeSong.audio.generatedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-3 mb-1.5 short:flex-1">
                                        <div className="flex-1" />
                                        {/* ❤︎ 喜欢 → 同步到音乐 App「一起写的歌」 */}
                                        <button
                                            onClick={handleSendToMusicApp}
                                            className="relative before:absolute before:-inset-1.5 before:content-[''] w-7 h-7 rounded-full transition-all active:scale-90 flex items-center justify-center shrink-0"
                                            style={isLikedToMusic ? {
                                                color: 'white',
                                                background: `linear-gradient(135deg, ${MusicC.sakura}, ${MusicC.lavender})`,
                                                boxShadow: `0 2px 10px ${MusicC.sakura}50`,
                                            } : {
                                                color: MusicC.sakura,
                                                background: `${MusicC.sakura}18`,
                                                border: `1px solid ${MusicC.sakura}40`,
                                            }}
                                            title={isLikedToMusic ? '已加入「一起写的歌」专辑' : '加入音乐 App'}
                                            aria-label={isLikedToMusic ? '已喜欢' : '喜欢'}
                                        >
                                            <HeartStraight size={12} weight={isLikedToMusic ? 'fill' : 'regular'} />
                                        </button>
                                        <button
                                            onClick={openCustomPromptModal}
                                            disabled={cooldownSecsLeft > 0}
                                            className="relative before:absolute before:-inset-x-1.5 before:-inset-y-2 before:content-[''] text-xs px-2 py-0.5 rounded-full transition-all active:scale-95 disabled:opacity-40"
                                            style={{
                                                color: MusicC.primary,
                                                background: `${MusicC.glow}15`,
                                                border: `1px solid ${MusicC.glow}30`,
                                            }}
                                            title={cooldownSecsLeft > 0 ? `冷却中 ${cooldownSecsLeft}s` : '换个版本'}
                                        >
                                            ↻ 重录{cooldownSecsLeft > 0 ? ` ${cooldownSecsLeft}s` : ''}
                                        </button>
                                    </div>
                                    </div>
                                    <GlassProgress
                                        progress={playProgress}
                                        duration={playDuration}
                                        fmtTime={fmtTime}
                                        onSeek={handleSeek}
                                    />
                                </div>

                                <button
                                    onClick={handleTogglePlay}
                                    className="w-11 h-11 rounded-full flex items-center justify-center shrink-0 active:scale-95 transition-transform relative"
                                    style={{
                                        background: `linear-gradient(135deg, ${MusicC.primary}, ${MusicC.accent})`,
                                        boxShadow: `0 4px 18px ${MusicC.glow}40, 0 0 40px ${MusicC.glow}15`,
                                        animation: isPlaying ? 'shizuku-glow 3s ease-in-out infinite' : 'none',
                                    }}
                                >
                                    {isPlaying ? (
                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="white"><path d="M6 5h4v14H6V5zm8 0h4v14h-4V5z" /></svg>
                                    ) : (
                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="white"><path d="M8 5v14l11-7L8 5z" /></svg>
                                    )}
                                    <div
                                        className="absolute inset-[-3px] rounded-full pointer-events-none"
                                        style={{ border: `1px solid rgba(255,255,255,0.25)` }}
                                    />
                                </button>
                            </div>
                        ) : isGeneratingAudio ? (
                            // ── State B: recording — multi-ring vinyl with deep glow ──
                            <div className="relative flex items-center gap-3.5 py-1.5">
                                {/* 三层叠唱片 — 外圈 conic 旋转 + 中层静止描边 + 内圈 emoji */}
                                <div className="relative w-14 h-14 shrink-0">
                                    {/* 外圈光晕 */}
                                    <div className="absolute pointer-events-none rounded-full"
                                        style={{
                                            inset: -6,
                                            background: `radial-gradient(circle, ${MusicC.glow}40, ${MusicC.sakura}20 50%, transparent 75%)`,
                                            filter: 'blur(8px)',
                                            animation: 'shizuku-glow 2.5s ease-in-out infinite',
                                        }}
                                    />
                                    {/* 旋转外环 */}
                                    <div className="absolute inset-0 rounded-full"
                                        style={{
                                            background: `conic-gradient(from 0deg, ${MusicC.primary}, ${MusicC.accent}, ${MusicC.sakura}, ${MusicC.lavender}, ${MusicC.primary})`,
                                            animation: 'shizuku-vinyl 2s linear infinite',
                                            boxShadow: `0 0 18px ${MusicC.glow}50`,
                                        }}
                                    />
                                    {/* 内核 */}
                                    <div className="absolute inset-[5px] rounded-full flex items-center justify-center"
                                        style={{
                                            background: `radial-gradient(circle at 35% 35%, white, ${MusicC.bg} 70%)`,
                                            border: `1px solid ${MusicC.glow}50`,
                                            boxShadow: `inset 0 2px 6px ${MusicC.glow}25, 0 1px 4px ${MusicC.primary}20`,
                                        }}
                                    >
                                        <span className="text-base" style={{ filter: `drop-shadow(0 1px 2px ${MusicC.primary}20)` }}>🎤</span>
                                    </div>
                                    {/* 浮游星芒 */}
                                    <CrossStar size={9} className="absolute -top-1 -right-1" color={MusicC.sakura} delay={0} />
                                    <Sparkle size={7} className="absolute -bottom-0.5 -left-1" color={MusicC.lavender} delay={0.7} />
                                </div>
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5">
                                        <div className="text-[14px] font-semibold tracking-wider" style={{ color: MusicC.primary, fontFamily: 'Georgia, "Noto Serif SC", serif' }}>
                                            正在录制
                                        </div>
                                        {/* 三个跳动的小点 */}
                                        <span className="flex gap-0.5">
                                            <span className="w-1 h-1 rounded-full" style={{ background: MusicC.accent, animation: 'shizuku-twinkle 1.2s ease-in-out infinite' }} />
                                            <span className="w-1 h-1 rounded-full" style={{ background: MusicC.accent, animation: 'shizuku-twinkle 1.2s ease-in-out 0.3s infinite' }} />
                                            <span className="w-1 h-1 rounded-full" style={{ background: MusicC.accent, animation: 'shizuku-twinkle 1.2s ease-in-out 0.6s infinite' }} />
                                        </span>
                                    </div>
                                    <div className="text-[11px] truncate mt-1 tracking-[0.1em]" style={{ color: MusicC.muted, fontFamily: `'Space Grotesk', monospace` }}>
                                        {audioGenStatus || '处理中'}
                                    </div>
                                </div>
                                <button
                                    onClick={handleCancelGenerate}
                                    className="relative before:absolute before:-inset-1 before:content-[''] text-xs px-3.5 py-2 rounded-full transition-all active:scale-95 shrink-0 shizuku-glass"
                                    style={{
                                        color: MusicC.muted,
                                        border: `1px solid ${MusicC.faint}40`,
                                    }}
                                >
                                    取消
                                </button>
                            </div>
                        ) : (
                            // ── State C: idle — single big shizuku button ──
                            <div className="relative flex flex-col items-center gap-1.5">
                                <button
                                    onClick={openCustomPromptModal}
                                    disabled={cooldownSecsLeft > 0}
                                    className="relative w-full py-3.5 rounded-2xl font-medium text-sm active:scale-[0.98] transition-all overflow-hidden disabled:cursor-not-allowed"
                                    style={{
                                        background: cooldownSecsLeft > 0
                                            ? `linear-gradient(135deg, ${MusicC.faint}80, ${MusicC.muted}50)`
                                            : `linear-gradient(135deg, ${MusicC.primary}, ${MusicC.accent})`,
                                        color: 'white',
                                        boxShadow: cooldownSecsLeft > 0
                                            ? 'none'
                                            : `0 4px 24px ${MusicC.glow}50, 0 0 60px ${MusicC.glow}20`,
                                        animation: cooldownSecsLeft > 0 ? 'none' : 'shizuku-glow 3.5s ease-in-out infinite',
                                    }}
                                >
                                    {cooldownSecsLeft === 0 && (
                                        <div
                                            className="absolute inset-0 pointer-events-none"
                                            style={{
                                                background: `linear-gradient(90deg, transparent 30%, rgba(255,255,255,0.25) 50%, transparent 70%)`,
                                                backgroundSize: '200% 100%',
                                                animation: 'shizuku-shimmer 3.5s ease-in-out infinite',
                                            }}
                                        />
                                    )}
                                    <span className="relative flex items-center justify-center gap-2.5 tracking-[0.15em]" style={{ fontFamily: 'Georgia, "Noto Serif SC", serif' }}>
                                        {cooldownSecsLeft > 0 ? (
                                            <>
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path fillRule="evenodd" d="M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25Zm-.75 5.25a.75.75 0 0 1 1.5 0v4.59l3.22 3.22a.75.75 0 1 1-1.06 1.06l-3.44-3.44a.75.75 0 0 1-.22-.53V7.5Z" clipRule="evenodd" /></svg>
                                                COOLING DOWN · {cooldownSecsLeft}s
                                            </>
                                        ) : (
                                            <>
                                                <span style={{ fontSize: 13 }}>✦</span>
                                                AI 生成歌曲
                                                <span style={{ fontSize: 13 }}>✦</span>
                                            </>
                                        )}
                                    </span>
                                </button>

                                {!audioError && <div className="text-xs tracking-[0.05em] text-center" style={{ color: MusicC.muted }}>
                                    先选服务和风格，确认后付费录制
                                </div>}
                            </div>
                        )}
                        {unsavedTake && !isGeneratingAudio && (
                            <button type="button" onClick={downloadUnsavedTake} className="w-full min-h-[44px] text-sm font-bold" style={{ color: MusicC.primary }}>
                                下载本次录音
                            </button>
                        )}
                        {audioError && (
                            <div role="alert" className="mt-2 max-h-24 overflow-auto break-words text-xs leading-relaxed text-center px-2" style={{ color: MusicC.danger }}>
                                {audioError}
                            </div>
                        )}
                    </div>
                </div>

                {/* Share Modal */}
                <Modal isOpen={showShareModal} title="分享乐谱" onClose={() => setShowShareModal(false)}>
                    <div className="space-y-2 max-h-[50vh] overflow-y-auto">
                        <p className="text-xs text-stone-500 mb-3">选择一个角色，将乐谱卡片发送至聊天</p>
                        {/* 分组筛选（没建分组时不渲染），白底 Modal 走浅色 */}
                        <CharacterGroupFilterBar characters={characters} groups={characterGroups}
                            value={shareGroupId} onChange={setShareGroupId} className="mb-2" />
                        {filterCharactersByGroup(characters, characterGroups, shareGroupId).map(c => (
                            <button key={c.id} onClick={() => handleShareToChat(c.id)} className="w-full flex items-center gap-3 p-3 rounded-lg hover:bg-stone-50 border border-stone-100 transition-colors">
                                <TokenImg value={c.avatar} className="w-10 h-10 rounded-full object-cover" />
                                <span className="font-medium text-sm text-stone-700">{c.name}</span>
                            </button>
                        ))}
                    </div>
                </Modal>

                {/* ─── 封面确认 Modal — 喜欢按钮 → 跳转音乐 App 之间的中间步骤 ─── */}
                <Modal isOpen={showCoverConfirm} title="选择歌曲封面" onClose={() => setShowCoverConfirm(false)}>
                    <div className="space-y-4">
                        {/* 封面大预览 */}
                        <div className="flex items-center justify-center">
                            <div
                                className="relative w-44 h-44 rounded-2xl overflow-hidden"
                                style={{
                                    boxShadow: `0 8px 32px ${MusicC.glow}50, inset 0 1px 0 rgba(255,255,255,0.5)`,
                                    border: `1px solid ${MusicC.glow}40`,
                                }}
                            >
                                {coverMode === 'char' && collaborator?.avatar && (
                                    <TokenImg value={collaborator.avatar} alt="" className="w-full h-full object-cover" />
                                )}
                                {coverMode === 'user' && userProfile?.avatar && (
                                    <TokenImg value={userProfile.avatar} alt="" className="w-full h-full object-cover" />
                                )}
                                {coverMode === 'dual' && (
                                    isBuildingDual ? (
                                        <div className="w-full h-full flex items-center justify-center"
                                            style={{ background: `linear-gradient(135deg, ${MusicC.sakura}, ${MusicC.lavender}, ${MusicC.glow})` }}>
                                            <div className="w-6 h-6 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                        </div>
                                    ) : dualCoverUrl ? (
                                        <img src={dualCoverUrl} alt="" className="w-full h-full object-cover" />
                                    ) : (
                                        <div className="w-full h-full flex items-center justify-center text-white text-xs"
                                            style={{ background: `linear-gradient(135deg, ${MusicC.sakura}, ${MusicC.lavender})` }}>
                                            合影封面
                                        </div>
                                    )
                                )}
                                {coverMode === 'upload' && (
                                    uploadedCoverUrl ? (
                                        <img src={uploadedCoverUrl} alt="" className="w-full h-full object-cover" />
                                    ) : (
                                        <button
                                            onClick={() => coverUploadRef.current?.click()}
                                            className="w-full h-full flex flex-col items-center justify-center gap-2"
                                            style={{ background: `linear-gradient(135deg, ${MusicC.bgDeep}, ${MusicC.soft})`, color: MusicC.primary }}
                                        >
                                            <UploadSimple size={24} />
                                            <span className="text-xs">上传图片</span>
                                        </button>
                                    )
                                )}
                                {/* 黑胶反光 */}
                                <div className="absolute inset-0 pointer-events-none"
                                    style={{ background: 'linear-gradient(45deg, transparent 40%, rgba(255,255,255,0.18) 50%, transparent 60%)' }} />
                            </div>
                        </div>

                        <input
                            ref={coverUploadRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={event => {
                                const file = event.target.files?.[0];
                                if (file) handleCoverUpload(file);
                                event.currentTarget.value = '';
                            }}
                        />

                        {/* 封面来源 */}
                        <div className="grid grid-cols-4 gap-2">
                            {([
                                { id: 'char' as CoverMode, label: collaborator?.name || '搭档', src: collaborator?.avatar || '' },
                                { id: 'user' as CoverMode, label: userProfile?.name || '我', src: userProfile?.avatar || '' },
                                { id: 'dual' as CoverMode, label: '合影', src: dualCoverUrl || '' },
                                { id: 'upload' as CoverMode, label: uploadedCoverUrl ? '我的图片' : '上传', src: uploadedCoverUrl || '' },
                            ]).map(opt => {
                                const active = opt.id === coverMode;
                                return (
                                    <button
                                        key={opt.id}
                                        onClick={() => {
                                            if (opt.id === 'upload' && !uploadedCoverUrl) {
                                                coverUploadRef.current?.click();
                                            } else {
                                                setCoverMode(opt.id);
                                                trackEvent('选择加入音乐 App 的封面样式', { coverMode: opt.id });
                                            }
                                        }}
                                        className="rounded-xl p-2 border transition-all active:scale-95 flex flex-col items-center gap-1"
                                        style={active ? {
                                            background: `linear-gradient(135deg, ${MusicC.primary}, ${MusicC.accent})`,
                                            color: 'white',
                                            borderColor: 'transparent',
                                            boxShadow: `0 3px 14px ${MusicC.glow}50`,
                                        } : {
                                            background: 'rgba(255,255,255,0.7)',
                                            color: MusicC.text,
                                            borderColor: `${MusicC.faint}50`,
                                        }}
                                    >
                                        <div className="w-12 h-12 rounded-lg overflow-hidden shrink-0"
                                            style={{
                                                border: `1.5px solid ${active ? 'rgba(255,255,255,0.6)' : `${MusicC.faint}50`}`,
                                            }}>
                                            {opt.src ? (
                                                <TokenImg value={opt.src} alt="" className="w-full h-full object-cover" />
                                            ) : (
                                                <div className="w-full h-full flex items-center justify-center"
                                                    style={{ background: `linear-gradient(135deg, ${MusicC.sakura}, ${MusicC.lavender})` }}>
                                                    {opt.id === 'dual' && (isBuildingDual ? (
                                                        <div className="w-3 h-3 border border-white border-t-transparent rounded-full animate-spin" />
                                                    ) : (
                                                        <SparkleP size={14} weight="fill" color="white" />
                                                    ))}
                                                    {opt.id === 'upload' && <UploadSimple size={16} color="white" />}
                                                </div>
                                            )}
                                        </div>
                                        <span className="text-[10px] font-medium leading-tight">{opt.label}</span>
                                    </button>
                                );
                            })}
                        </div>
                        {coverMode === 'upload' && uploadedCoverUrl && (
                            <button
                                onClick={() => coverUploadRef.current?.click()}
                                className="w-full text-xs py-1.5 underline underline-offset-4"
                                style={{ color: MusicC.muted }}
                            >
                                更换图片
                            </button>
                        )}

                        {/* 元信息 */}
                        <div className="rounded-xl px-3 py-2 text-xs leading-relaxed"
                            style={{
                                background: `linear-gradient(135deg, ${MusicC.glow}15, ${MusicC.sakura}10)`,
                                border: `1px solid ${MusicC.glow}25`,
                                color: MusicC.muted,
                            }}>
                            <div><span style={{ color: MusicC.primary }}>♪ </span>《{activeSong.title}》</div>
                            <div className="mt-0.5">作者：{userProfile?.name || '我'} & {collaborator?.name || 'AI'}</div>
                            <div className="mt-0.5">专辑：一起写的歌</div>
                        </div>

                        {/* 按钮 */}
                        <div className="flex gap-2">
                            {isLikedToMusic && (
                                <button
                                    onClick={handleRemoveFromAlbum}
                                    className="flex-1 py-3 rounded-xl text-xs font-medium tracking-wider transition-all active:scale-[0.98]"
                                    style={{
                                        background: 'rgba(255,255,255,0.7)',
                                        color: MusicC.danger,
                                        border: `1px solid ${MusicC.danger}40`,
                                    }}
                                >
                                    移除
                                </button>
                            )}
                            <button
                                onClick={handleConfirmAddToAlbum}
                                disabled={isBuildingDual && coverMode === 'dual'}
                                className="flex-[2] py-3 rounded-xl text-[12px] font-bold tracking-[0.18em] transition-all active:scale-[0.98] disabled:opacity-50 relative overflow-hidden"
                                style={{
                                    background: `linear-gradient(135deg, ${MusicC.sakura}, ${MusicC.lavender})`,
                                    color: 'white',
                                    boxShadow: `0 4px 18px ${MusicC.sakura}60, 0 0 50px ${MusicC.sakura}25`,
                                    fontFamily: 'Georgia, serif',
                                }}
                            >
                                ❤︎ {isLikedToMusic ? '保存并前往播放' : '加入并前往播放'}
                            </button>
                        </div>
                    </div>
                </Modal>

                {/* ─── Unified AI 出歌引导 Modal — shizuku theme ─── */}
                <Modal
                    isOpen={showCustomPrompt}
                    title="✦ 让 AI 把它唱出来"
                    onClose={() => setShowCustomPrompt(false)}
                    footer={
                        <>
                            <button
                                onClick={handleConfirmAndGenerate}
                                disabled={!canRecord}
                                className="w-full py-3.5 rounded-xl text-[12px] font-bold tracking-wider transition-all active:scale-[0.98] disabled:opacity-50 relative overflow-hidden"
                                style={{
                                    background: !canRecord
                                        ? `linear-gradient(135deg, ${MusicC.faint}, ${MusicC.muted})`
                                        : `linear-gradient(135deg, ${MusicC.primary} 0%, ${MusicC.accent} 60%, ${MusicC.lavender} 100%)`,
                                    color: 'white',
                                    boxShadow: !canRecord
                                        ? 'none'
                                        : `0 6px 22px ${MusicC.glow}70, 0 0 60px ${MusicC.lavender}30, inset 0 1px 0 rgba(255,255,255,0.35)`,
                                    fontFamily: 'Georgia, "Noto Serif SC", serif',
                                }}
                            >
                                {/* Moving sheen */}
                                {canRecord && (
                                    <span className="absolute inset-0 pointer-events-none"
                                        style={{
                                            background: `linear-gradient(105deg, transparent 30%, rgba(255,255,255,0.28) 50%, transparent 70%)`,
                                            backgroundSize: '200% 100%',
                                            animation: 'shizuku-shimmer 4s ease-in-out infinite',
                                        }} />
                                )}
                                <span className="relative inline-flex items-center justify-center gap-2">
                                    {cooldownSecsLeft > 0 ? (
                                        `冷却中 ${cooldownSecsLeft}s`
                                    ) : !readyProvider ? (
                                        hasRecordingKey ? '请选择录制服务' : '请先在设置中配置密钥'
                                    ) : !promptDraft.trim() ? '请填写风格描述' : (
                                        <>确认付费录制 · {readyProvider === 'ace-step' ? 'ACE-Step' : 'MiniMax'}</>
                                    )}
                                </span>
                            </button>
                        </>
                    }
                >
                    <div className="space-y-4">
                        {/* ── Provider picker — segmented ── */}
                        <div className="space-y-2">
                            <div className="flex items-center gap-2 pl-1">
                                <Sparkle size={8} color={MusicC.accent} delay={0.2} />
                                <label className="text-[11px] font-bold uppercase tracking-[0.2em]" style={{ color: MusicC.primary }}>选择录制服务</label>
                            </div>
                            {(() => {
                                const opts: { id: RecordingProvider; title: string; sub: string; available: boolean; needs: string }[] = [
                                    { id: 'minimax-paid', title: 'MiniMax', sub: '仅限已有音乐权限的付费用户', available: available['minimax-paid'], needs: 'MiniMax Key' },
                                    { id: 'ace-step', title: 'ACE-Step', sub: '由 Replicate 计费', available: available['ace-step'], needs: 'Replicate Token' },
                                ];
                                return (
                                    <div className="grid grid-cols-1 short:grid-cols-2 gap-1.5">
                                        {opts.map(opt => {
                                            const isActive = opt.id === readyProvider;
                                            const Ico = PROVIDER_ICONS[opt.id];
                                            return (
                                                <button
                                                    key={opt.id}
                                                    onClick={() => { setProvider(opt.id); trackEvent('切换出歌生成器', { provider: opt.id }); }}
                                                    aria-pressed={isActive}
                                                    disabled={!opt.available}
                                                    className="relative text-left p-2 rounded-xl border transition-all active:scale-95 disabled:cursor-not-allowed"
                                                    style={isActive ? {
                                                        background: `linear-gradient(135deg, ${MusicC.primary}, ${MusicC.accent})`,
                                                        color: 'white',
                                                        borderColor: 'transparent',
                                                        boxShadow: `0 3px 14px ${MusicC.glow}50`,
                                                    } : opt.available ? {
                                                        background: 'rgba(255,255,255,0.7)',
                                                        color: MusicC.text,
                                                        borderColor: `${MusicC.faint}50`,
                                                    } : {
                                                        background: 'rgba(0,0,0,0.03)',
                                                        color: MusicC.muted,
                                                        borderColor: `${MusicC.faint}30`,
                                                        opacity: 0.8,
                                                    }}
                                                >
                                                    <div className="flex items-center gap-1.5 mb-0.5">
                                                        <Ico size={14} weight={isActive ? 'fill' : 'duotone'} />
                                                        <span className="text-xs font-bold leading-none">{opt.title}</span>
                                                    </div>
                                                    <div className="text-xs opacity-80 leading-tight">{opt.sub}</div>
                                                    {!opt.available && (
                                                        <div className="text-xs mt-0.5 leading-tight" style={{ color: MusicC.danger }}>需填 {opt.needs}</div>
                                                    )}
                                                </button>
                                            );
                                        })}
                                    </div>
                                );
                            })()}
                            <p className="text-xs leading-relaxed pl-1" style={{ color: MusicC.muted }}>
                                MiniMax 已停用免费出歌，旧录音仍可播放。语音权限不代表有音乐权限。
                                {!available['minimax-paid'] && ' MiniMax Key 在「设置 → 语音与写歌 → 语音」填写。'}
                                {!available['ace-step'] && ' Replicate Token 在「设置 → 语音与写歌 → 写歌」填写。'}
                            </p>
                        </div>

                        {/* Section I — Quick voice preset chips */}
                        <div className="space-y-2">
                            <div className="flex items-center gap-2 pl-1">
                                <span className="font-bold italic" style={{ fontFamily: 'Georgia, serif', color: MusicC.accent, fontSize: 15, letterSpacing: '0.05em' }}>I</span>
                                <CrossStar size={7} color={MusicC.glow} delay={0} />
                                <label className="text-[11px] font-bold uppercase tracking-[0.25em]" style={{ color: MusicC.primary }}>快速选择声线</label>
                                <div className="flex-1 h-px" style={{ background: `linear-gradient(to right, ${MusicC.glow}55, transparent)` }} />
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                                {VOICE_PRESETS.map(preset => {
                                    const isActive = preset.id === voicePresetId;
                                    const Ico = VOICE_ICONS[preset.id] || SparkleP;
                                    return (
                                        <button
                                            key={preset.id}
                                            onClick={() => { applyVoicePreset(preset.id); trackEvent('选择声线预设', { preset: preset.id }); }}
                                            className="text-xs py-2.5 rounded-xl border transition-all active:scale-95 flex flex-col items-center justify-center gap-1 relative overflow-hidden"
                                            style={isActive ? {
                                                background: `linear-gradient(135deg, ${MusicC.primary}, ${MusicC.accent})`,
                                                color: 'white',
                                                borderColor: 'transparent',
                                                boxShadow: `0 3px 14px ${MusicC.glow}50`,
                                            } : {
                                                background: 'rgba(255,255,255,0.7)',
                                                color: MusicC.primary,
                                                borderColor: `${MusicC.faint}50`,
                                            }}
                                        >
                                            <Ico size={18} weight={isActive ? 'fill' : 'duotone'} />
                                            <span className="font-medium leading-tight">{preset.label}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Section II — Natural language guidance */}
                        <div className="space-y-2">
                            <div className="flex items-center gap-2 pl-1">
                                <span className="font-bold italic" style={{ fontFamily: 'Georgia, serif', color: MusicC.accent, fontSize: 15, letterSpacing: '0.05em' }}>II</span>
                                <CrossStar size={7} color={MusicC.sakura} delay={0.4} />
                                <label className="text-[11px] font-bold uppercase tracking-[0.25em]" style={{ color: MusicC.primary }}>或描述更细的风格</label>
                                <div className="flex-1 h-px" style={{ background: `linear-gradient(to right, ${MusicC.sakura}55, transparent)` }} />
                            </div>
                            <textarea
                                value={promptGuidance}
                                onChange={(e) => setPromptGuidance(e.target.value)}
                                placeholder="慵懒的爵士女声，钢琴和萨克斯为主，60bpm，雨夜的感觉…"
                                rows={3}
                                className="w-full rounded-xl px-3 py-2 text-[13px] focus:outline-none transition-colors resize-none shizuku-glass"
                                style={{
                                    color: MusicC.text,
                                    border: `1px solid ${MusicC.faint}50`,
                                    fontFamily: `'Noto Serif SC', Georgia, serif`,
                                }}
                            />
                            <button
                                onClick={handleAiWritePrompt}
                                disabled={promptGen.running}
                                className="w-full py-2.5 rounded-xl text-[12px] font-medium tracking-[0.15em] transition-all active:scale-[0.98] disabled:opacity-40 flex items-center justify-center gap-2 relative overflow-hidden"
                                style={{
                                    background: `linear-gradient(135deg, ${MusicC.lavender}, ${MusicC.sakura})`,
                                    color: 'white',
                                    boxShadow: `0 3px 14px ${MusicC.sakura}40`,
                                    fontFamily: 'Georgia, serif',
                                }}
                            >
                                <SparkleP size={14} weight="fill" />
                                {promptGuidance.trim()
                                    ? `让 AI 结合${collaborator?.name || '角色'}的气质改`
                                    : `让 AI 凭${collaborator?.name || '角色'}的气质写一段`}
                            </button>
                            <GenerationStatus generation={promptGen} onRetry={() => { void handleAiWritePrompt(); }} layout="inline" />
                            <p className="text-xs leading-relaxed pl-1" style={{ color: MusicC.muted }}>
                                AI 会结合{collaborator ? `「${collaborator.name}」的人设和` : ''}歌词起草风格描述，写好后可以再改。
                            </p>
                        </div>

                        {/* Section III — Final editable tag string */}
                        <div className="space-y-2">
                            <div className="flex items-center justify-between pl-1 gap-2">
                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                    <span className="font-bold italic shrink-0" style={{ fontFamily: 'Georgia, serif', color: MusicC.accent, fontSize: 15, letterSpacing: '0.05em' }}>III</span>
                                    <CrossStar size={7} color={MusicC.lavender} delay={0.8} />
                                    <label className="text-[11px] font-bold uppercase tracking-[0.25em] truncate" style={{ color: MusicC.primary }}>最终风格描述（发给 AI）</label>
                                </div>
                                <button
                                    onClick={handleResetCustomPrompt}
                                    className="relative before:absolute before:-left-2 before:-right-1.5 before:-top-3 before:-bottom-2.5 before:content-[''] shrink-0 text-xs underline transition-colors"
                                    style={{ color: MusicC.muted }}
                                >
                                    重置默认
                                </button>
                            </div>
                            <textarea
                                value={promptDraft}
                                onChange={(e) => setPromptDraft(e.target.value)}
                                readOnly={promptGen.running}
                                placeholder={provider === 'ace-step'
                                    ? 'female vocal, breathy, dreamy pop, soft piano, 75 bpm, c minor'
                                    : '女声, 气声, 梦幻流行, 钢琴轻柔, 黑胶噪点, 75bpm, c 小调'}
                                rows={3}
                                className="w-full rounded-xl px-3 py-2 text-[12px] font-mono focus:outline-none transition-colors resize-none"
                                style={{
                                    background: '#0d1418',
                                    color: '#9bcbf8',
                                    border: `1px solid ${MusicC.primary}40`,
                                }}
                            />
                            <p className="text-xs leading-relaxed pl-1" style={{ color: MusicC.muted }}>
                                {!readyProvider ? '选好服务后可按提示调整风格。' : readyProvider === 'ace-step'
                                    ? '逗号分隔的英文 tag。常用 vocal 类：female/male vocal、breathy/husky/sweet；风格：pop/rock/jazz/lo-fi；情绪：dreamy/upbeat/melancholy。'
                                    : '逗号分隔的中文描述（MiniMax 中文模型，推荐使用自然中文）。例：女声 / 气声 / 慵懒哼唱 / 爵士 / 钢琴 / 黑胶噪点 / 60bpm / e 小调。'}
                            </p>
                        </div>

                        <div
                            className="rounded-xl px-3 py-2 flex items-center gap-2 text-xs leading-relaxed"
                            style={{
                                background: `linear-gradient(135deg, ${MusicC.glow}15, ${MusicC.sakura}10)`,
                                border: `1px solid ${MusicC.glow}25`,
                                color: MusicC.muted,
                            }}
                        >
                            <Sparkle size={9} color={MusicC.accent} delay={0} />
                            <span>
                                录制费用以所选平台为准。{activeSong.audio && '重录成功后会替换当前录音。'}
                            </span>
                        </div>

                    </div>
                </Modal>
                {confirmHookDialog}
            </div>
        );
    }

    // --- Lyric notebook workspace ---
    if (view === 'write' && activeSong) {
        const genreInfo = SONG_GENRES.find(g => g.id === activeSong.genre);
        const coWritingStyle = getLyricCoWritingStyle(activeSong.lyricCoWritingStyle);
        const paper = getPaperTheme(activeSong.coverStyle);
        const fixedSlots = buildLyricSlots(activeSong);
        const activeLines = activeSong.lines
            .filter(line => !line.isDraft)
            .map((line, fallbackIndex) => ({ line, index: line.slotIndex ?? fallbackIndex }))
            .sort((a, b) => a.index - b.index);
        const isFreeNotebook = fixedSlots.length === 0;
        const nextFreeIndex = activeLines.length
            ? Math.max(...activeLines.map(item => item.index)) + 1
            : 0;
        const notebookSlots: LyricSlot[] = isFreeNotebook
            ? [
                ...activeLines.map(({ line, index }) => ({
                    index,
                    section: line.section,
                    chars: '不限',
                    sectionOccurrence: 0,
                    lineInSection: index,
                })),
                {
                    index: nextFreeIndex,
                    section: currentSection,
                    chars: '不限',
                    sectionOccurrence: 0,
                    lineInSection: nextFreeIndex,
                },
            ]
            : fixedSlots;
        const filledCount = notebookSlots.filter(slot => !!lineAtSlot(activeSong, slot.index)?.content.trim()).length;
        const discussionSuggestions = filledCount === 0
            ? [
                '先聊聊这首歌最想留下的一个画面',
                '一起定下叙述者是谁、在对谁说话',
                '这首歌的情绪应该从哪里走到哪里',
            ]
            : [
                '目前哪一句最像整首歌的核心',
                '副歌的 Hook 够不够集中、好记',
                '主歌有没有真的推进人物或事件',
                '相邻几句的字数和呼吸是否顺口',
                '现在的意象有没有跑出同一个世界',
                `当前${SECTION_LABELS[currentSection]?.label || '段落'}应该承担什么作用`,
                coWritingStyle.id === 'adaptive'
                    ? '这首歌更适合往哪一种写法继续'
                    : `这几句是否真的符合「${coWritingStyle.shortLabel}」的写法`,
            ];
        const discussionPlaceholder = `可以和 ${collaborator?.name || 'C'} 聊：${
            discussionSuggestions[(filledCount + activeSong.comments.length) % discussionSuggestions.length]
        }……`;
        const paperBackground = `radial-gradient(circle at 14% 10%, rgba(255,255,255,.24) 0 1px, transparent 1.5px), radial-gradient(circle at 80% 35%, rgba(70,55,45,.05) 0 1px, transparent 1.5px), ${paper.background}`;

        return (
            <div
                className="h-full w-full flex flex-col font-sans relative overflow-hidden transition-colors duration-500"
                style={{ background: paperBackground, color: paper.ink }}
            >
                <div
                    className="sully-side-bleed shrink-0 z-30 short-kb:hidden"
                    data-statusbar-tone={activeSong.coverStyle === 'midnight' ? 'light' : undefined}
                    style={{
                        paddingTop: 'var(--chrome-top)',
                        background: paper.sheet,
                        borderBottom: `1px solid ${paper.rule}`,
                        backdropFilter: 'blur(18px)',
                        WebkitBackdropFilter: 'blur(18px)',
                    }}
                >
                    <div className="h-14 short:h-11 flex items-center justify-between px-4">
                        <div style={{ color: paper.muted }}><BackButton onClick={handlePause} aria-label="返回歌词本书架" /></div>
                        <div className="text-center min-w-0 px-3">
                            <div className="font-semibold text-[15px] truncate max-w-[190px]" style={{ fontFamily: 'Georgia, "Noto Serif SC", serif' }}>
                                {activeSong.title}
                            </div>
                            <div className="text-[11px] tracking-[.1em] uppercase mt-0.5" style={{ color: paper.muted }}>
                                {genreInfo?.label} · {filledCount}/{isFreeNotebook ? Math.max(filledCount, 1) : notebookSlots.length} lines
                            </div>
                        </div>
                        <button
                            onClick={handleComplete}
                            className="px-3 py-1.5 rounded-full text-xs font-semibold active:scale-95 transition-transform"
                            style={{ color: paper.ink, border: `1px solid ${paper.rule}`, background: paper.sheet }}
                        >
                            收录
                        </button>
                    </div>

                    {/* 横过来的手机上搭档信息和模式切换并成一行 */}
                    <div className="contents short:flex short:items-center">
                    <div className="px-4 pb-3 short:pb-1.5 short:flex-1 short:min-w-0 flex items-center gap-3">
                        {collaborator && (
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                                <TokenImg value={collaborator.avatar} className="w-7 h-7 rounded-full object-cover" alt="" />
                                <div className="min-w-0">
                                    <div className="text-[11px] truncate" style={{ color: paper.muted }}>{collaborator.name} 正在看这本歌词</div>
                                    <div className="text-[11px] truncate opacity-90">{activeSong.subtitle || '每次只改你点到的那一句'}</div>
                                </div>
                            </div>
                        )}
                        <button
                            onClick={() => {
                                if (coWritingStyle.category !== 'adaptive') {
                                    setLyricStyleCategory(coWritingStyle.category);
                                }
                                setShowLyricStylePicker(prev => !prev);
                                setShowStructureGuide(false);
                            }}
                            className="text-xs px-2.5 py-1.5 rounded-full shrink-0"
                            style={{ color: paper.muted, border: `1px solid ${paper.rule}` }}
                            title="切换写歌词时采用的风格规则"
                        >
                            共创 · {coWritingStyle.shortLabel}
                        </button>
                        <button
                            onClick={() => {
                                setShowStructureGuide(prev => !prev);
                                setShowLyricStylePicker(false);
                            }}
                            className="text-xs px-2.5 py-1.5 rounded-full shrink-0"
                            style={{ color: paper.muted, border: `1px solid ${paper.rule}` }}
                        >
                            模板
                        </button>
                    </div>

                    <div className="px-4 pb-3 short:pb-1.5 short:w-64 short:shrink-0">
                        <div
                            className="grid grid-cols-2 p-1 rounded-2xl"
                            style={{ background: 'rgba(0,0,0,.055)' }}
                        >
                            <button
                                onClick={() => setWorkMode('notebook')}
                                className="flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-semibold transition-all duration-300"
                                style={workMode === 'notebook'
                                    ? { background: paper.sheet, color: paper.ink, boxShadow: '0 2px 10px rgba(0,0,0,.08)' }
                                    : { color: paper.muted }}
                            >
                                <BookOpenText size={14} weight={workMode === 'notebook' ? 'fill' : 'regular'} />
                                写歌词
                            </button>
                            <button
                                onClick={() => setWorkMode('chat')}
                                className="flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-semibold transition-all duration-300"
                                style={workMode === 'chat'
                                    ? { background: paper.sheet, color: paper.ink, boxShadow: '0 2px 10px rgba(0,0,0,.08)' }
                                    : { color: paper.muted }}
                            >
                                <ChatCircleDots size={14} weight={workMode === 'chat' ? 'fill' : 'regular'} />
                                讨论
                                {feedbackGroups.length > 0 && <span className="opacity-55">{feedbackGroups.length}</span>}
                            </button>
                        </div>
                    </div>
                    </div>
                </div>

                {showLyricStylePicker && (
                    <div
                        className="sully-side-bleed shrink-0 z-20 px-4 py-3 short:py-2 short-kb:hidden"
                        style={{ background: paper.sheet, borderBottom: `1px solid ${paper.rule}` }}
                    >
                        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-2">
                            {LYRIC_STYLE_CATEGORIES.map(category => {
                                const active = category.id === lyricStyleCategory;
                                return (
                                    <button
                                        key={category.id}
                                        onClick={() => setLyricStyleCategory(category.id)}
                                        className="shrink-0 px-2.5 py-1.5 rounded-full text-xs font-semibold transition-all"
                                        style={active
                                            ? { color: '#fff', background: paper.ink }
                                            : { color: paper.muted }}
                                    >
                                        {category.shortLabel}
                                    </button>
                                );
                            })}
                        </div>
                        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-2">
                            {LYRIC_CO_WRITING_STYLES
                                .filter(style => style.category === 'adaptive' || style.category === lyricStyleCategory)
                                .map(style => {
                                const active = style.id === coWritingStyle.id;
                                return (
                                    <button
                                        key={style.id}
                                        onClick={() => updateActiveLyricStyle(style.id)}
                                        className="shrink-0 px-3 py-1.5 rounded-full text-xs transition-all"
                                        style={active
                                            ? { color: '#fff', background: paper.accent, border: '1px solid transparent' }
                                            : { color: paper.muted, border: `1px solid ${paper.rule}` }}
                                    >
                                        {style.shortLabel}
                                    </button>
                                );
                            })}
                        </div>
                        <p className="text-xs leading-relaxed px-1" style={{ color: paper.muted }}>
                            <span className="font-semibold" style={{ color: paper.ink }}>{coWritingStyle.label}</span>
                            {' · '}
                            {coWritingStyle.desc}
                        </p>
                    </div>
                )}

                {showStructureGuide && (
                    <div
                        className="sully-side-bleed shrink-0 z-20 px-5 py-3 short:py-2 flex short-kb:hidden gap-2 overflow-x-auto no-scrollbar"
                        style={{ background: paper.sheet, borderBottom: `1px solid ${paper.rule}` }}
                    >
                        {isFreeNotebook ? (
                            <span className="text-xs" style={{ color: paper.muted }}>自由模板 · 随时添加新句</span>
                        ) : (
                            (activeSong.lyricTemplate === 'custom'
                                ? activeSong.customLyricTemplate || []
                                : getLyricTemplate(activeSong.lyricTemplate).structure
                            ).map((section, index) => (
                                <span
                                    key={`${section.section}-${index}`}
                                    className="shrink-0 px-2.5 py-1 rounded-full text-[11px]"
                                    style={{ color: paper.muted, border: `1px solid ${paper.rule}` }}
                                >
                                    {SECTION_LABELS[section.section]?.label} · {section.lines}句 × {section.chars}字
                                </span>
                            ))
                        )}
                    </div>
                )}

                {workMode === 'notebook' ? (
                    <div className="flex-1 overflow-y-auto no-scrollbar px-3.5 py-4 pb-10">
                        {isFreeNotebook && (
                            <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-3 px-1">
                                {Object.entries(SECTION_LABELS).map(([key, info]) => (
                                    <button
                                        key={key}
                                        onClick={() => setCurrentSection(toSectionKind(key))}
                                        className="shrink-0 px-2.5 py-1.5 rounded-full text-xs transition-all"
                                        style={currentSection === key
                                            ? { color: '#fff', background: paper.accent }
                                            : { color: paper.muted, border: `1px solid ${paper.rule}` }}
                                    >
                                        下一句 · {info.label}
                                    </button>
                                ))}
                            </div>
                        )}

                        <div
                            className="relative max-w-2xl mx-auto rounded-[24px] overflow-hidden"
                            style={{
                                background: paper.sheet,
                                boxShadow: '0 18px 50px rgba(54,43,37,.13), inset 0 1px 0 rgba(255,255,255,.45)',
                                border: `1px solid ${paper.rule}`,
                            }}
                        >
                            <div className="px-6 pt-7 pb-5 text-center">
                                <div className="text-[9px] tracking-[.42em] uppercase" style={{ color: paper.muted }}>lyric notebook</div>
                                <h2 className="text-[22px] mt-2 leading-tight" style={{ fontFamily: 'Georgia, "Noto Serif SC", serif' }}>{activeSong.title}</h2>
                                {activeSong.subtitle && <p className="text-[11px] mt-2 italic" style={{ color: paper.muted }}>{activeSong.subtitle}</p>}
                                <div className="w-10 h-px mx-auto mt-5" style={{ background: paper.rule }} />
                            </div>

                            <div className="px-4 pb-8">
                                {notebookSlots.map(slot => {
                                    const line = lineAtSlot(activeSong, slot.index);
                                    const value = lineDrafts[slot.index] ?? line?.content ?? '';
                                    const charCount = Array.from(value.trim()).length;
                                    const sectionStart = slot.lineInSection === 0;
                                    const isGenerating = lineGen.running && lineSlotIndex === slot.index;
                                    return (
                                        <div key={slot.index}>
                                            {sectionStart && (
                                                <div className="flex items-center gap-3 pt-5 pb-2 px-2">
                                                    <span className="text-[11px] tracking-[.16em] uppercase font-semibold" style={{ color: paper.muted }}>
                                                        {SECTION_LABELS[slot.section]?.label || slot.section}
                                                        {slot.sectionOccurrence > 0 ? ` ${slot.sectionOccurrence + 1}` : ''}
                                                    </span>
                                                    <div className="h-px flex-1" style={{ background: paper.rule }} />
                                                </div>
                                            )}
                                            <div
                                                className="group grid grid-cols-[28px_1fr_42px] gap-2 items-center px-2 min-h-[54px]"
                                                style={{ borderBottom: `1px solid ${paper.rule}` }}
                                            >
                                                <div className="text-[11px] tabular-nums text-center" style={{ color: paper.muted }}>
                                                    {String(slot.index + 1).padStart(2, '0')}
                                                </div>
                                                <div className="relative min-w-0">
                                                    <textarea
                                                        value={value}
                                                        onChange={event => setLineDrafts(prev => ({ ...prev, [slot.index]: event.target.value }))}
                                                        onBlur={() => {
                                                            if (value.trim() !== (line?.content || '').trim()) saveNotebookLine(slot, value, 'user');
                                                        }}
                                                        onKeyDown={event => {
                                                            if (event.key === 'Enter' && !event.shiftKey) {
                                                                event.preventDefault();
                                                                event.currentTarget.blur();
                                                            }
                                                        }}
                                                        readOnly={isGenerating}
                                                        rows={1}
                                                        placeholder={`第 ${slot.index + 1} 句 · ${slot.chars === '不限' ? '随心写' : `建议 ${slot.chars} 字`}`}
                                                        className="w-full bg-transparent resize-none outline-none py-4 pr-10 text-[15px] leading-6 placeholder:opacity-35"
                                                        style={{ color: paper.ink, fontFamily: 'Georgia, "Noto Serif SC", serif' }}
                                                        aria-label={`第 ${slot.index + 1} 句歌词`}
                                                    />
                                                    <span className="absolute right-0 bottom-1.5 text-[10px] leading-none tabular-nums" style={{ color: paper.muted }}>
                                                        {charCount}{slot.chars !== '不限' ? `/${slot.chars}` : ''}
                                                    </span>
                                                    {line && (
                                                        <span className="absolute right-0 top-1 text-[10px] max-w-[4.5rem] truncate leading-none" style={{ color: paper.muted }}>
                                                            {line.authorId === 'user' ? '我' : collaborator?.name || 'C'}
                                                        </span>
                                                    )}
                                                </div>
                                                <button
                                                    onClick={() => isGenerating ? lineGen.stop() : handleGenerateNotebookLine(slot)}
                                                    disabled={isGenerating ? !lineGen.canStop : lineGen.running}
                                                    className="relative w-9 h-9 rounded-full flex items-center justify-center active:scale-90 transition-all disabled:opacity-45 before:absolute before:-inset-1 before:content-['']"
                                                    style={{ color: paper.ink, border: `1px solid ${paper.rule}`, background: 'rgba(255,255,255,.24)' }}
                                                    title={isGenerating ? '停止' : line ? `让 ${collaborator?.name || 'C'} 重写第 ${slot.index + 1} 句` : `让 ${collaborator?.name || 'C'} 生成第 ${slot.index + 1} 句`}
                                                    aria-label={isGenerating ? '停止生成此句' : line ? '刷新此句' : '生成此句'}
                                                >
                                                    {isGenerating
                                                        ? <span className="relative flex h-full w-full items-center justify-center"><span aria-hidden="true" className="absolute inset-0 rounded-full border-2 border-current border-t-transparent opacity-50 motion-safe:animate-spin" /><StopIcon size={12} weight="fill" /></span>
                                                        : line
                                                            ? <ArrowsClockwise size={14} />
                                                            : <SparkleP size={14} weight="fill" />}
                                                </button>
                                            </div>
                                            {lineGen.failure && lineSlotIndex === slot.index && <GenerationStatus generation={lineGen} onRetry={() => { void handleGenerateNotebookLine(slot, true); }} layout="inline" className="my-2" />}
                                        </div>
                                    );
                                })}
                            </div>

                            <div className="px-6 pb-7 flex items-center justify-between text-xs gap-3" style={{ color: paper.muted }}>
                                <span>{collaborator?.name || 'C'} 会读到整本歌词，但只改你点到的句子</span>
                                <span className="shrink-0">{filledCount} 句已写</span>
                            </div>
                        </div>
                    </div>
                ) : (
                    <>
                        <div className="flex-1 overflow-y-auto no-scrollbar px-4 py-5 pb-28" ref={scrollRef}>
                            {feedbackGroups.length === 0 && (
                                <div className="h-full short:h-auto flex flex-col items-center justify-center text-center px-10 pb-16 short:pb-0">
                                    {collaborator && <TokenImg value={collaborator.avatar} className="w-14 h-14 rounded-full object-cover mb-5 short:mb-2 opacity-90" alt="" />}
                                    <p className="text-[14px]" style={{ fontFamily: 'Georgia, "Noto Serif SC", serif' }}>这里专心讨论，不会碰你的歌词</p>
                                    <p className="text-xs mt-2 leading-5" style={{ color: paper.muted }}>可以问结构、请点评、讨论押韵，写词请回到「写歌词」。</p>
                                </div>
                            )}
                            <div className="space-y-4 max-w-2xl mx-auto">
                                {feedbackGroups.map(group => {
                                    const lead = group.reaction || group.details[0];
                                    if (!lead) return null;
                                    const isUserMessage = lead.authorId === 'user';
                                    const details = group.details.filter(detail => detail.id !== lead.id);
                                    const expanded = !!expandedFeedbackIds[group.id];
                                    return (
                                        <div key={group.id} className={`group flex gap-2.5 ${isUserMessage ? 'justify-end' : 'justify-start'}`}>
                                            {!isUserMessage && collaborator && <TokenImg value={collaborator.avatar} className="w-7 h-7 rounded-full object-cover shrink-0 mt-1" alt="" />}
                                            <div className={`max-w-[82%] ${isUserMessage ? 'items-end' : 'items-start'} flex flex-col`}>
                                                <div
                                                    className={`px-4 py-3 text-[13px] leading-6 ${isUserMessage ? 'rounded-[18px_18px_5px_18px]' : 'rounded-[18px_18px_18px_5px]'}`}
                                                    style={isUserMessage
                                                        ? { background: paper.accent, color: '#fff' }
                                                        : { background: paper.sheet, color: paper.ink, border: `1px solid ${paper.rule}` }}
                                                >
                                                    <p className="whitespace-pre-wrap">{lead.content}</p>
                                                    {!isUserMessage && details.length > 0 && expanded && (
                                                        <div className="mt-3 pt-3 space-y-2" style={{ borderTop: `1px solid ${paper.rule}` }}>
                                                            {details.map(detail => (
                                                                <p key={detail.id} className="text-xs leading-5 whitespace-pre-wrap" style={{ color: paper.muted }}>{detail.content}</p>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                                <div className="flex items-center gap-2 mt-1.5 px-1">
                                                    {!isUserMessage && details.length > 0 && (
                                                        <button onClick={() => toggleFeedback(group.id)} className="relative before:absolute before:-inset-y-2.5 before:-left-1 before:-right-1 before:content-[''] text-xs" style={{ color: paper.muted }}>
                                                            {expanded ? '收起' : `展开 ${details.length} 条细节`}
                                                        </button>
                                                    )}
                                                    <button onClick={() => void handleDeleteFeedback(group.id)} className="relative before:absolute before:-inset-y-3 before:-left-1 before:-right-3 before:content-[''] text-xs opacity-100 sm:[@media(hover:hover)]:opacity-0 sm:[@media(hover:hover)]:group-hover:opacity-100 transition-opacity" style={{ color: paper.muted }}>删除</button>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                                {isTyping && (
                                    <div className="flex items-center gap-2.5">
                                        {collaborator && <TokenImg value={collaborator.avatar} className="w-7 h-7 rounded-full object-cover" alt="" />}
                                        <div className="px-4 py-3 rounded-[18px_18px_18px_5px] flex gap-1.5" style={{ background: paper.sheet, border: `1px solid ${paper.rule}` }}>
                                            {[0, 1, 2].map(index => <span key={index} className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ background: paper.muted, animationDelay: `${index * 90}ms` }} />)}
                                        </div>
                                        <button onClick={discussGen.stop} disabled={!discussGen.canStop} className="min-h-[40px] rounded-full px-4 text-[12px] disabled:invisible" style={{ color: paper.ink, border: `1px solid ${paper.rule}`, background: paper.sheet }}>停止</button>
                                    </div>
                                )}
                                {discussGen.failure && <GenerationStatus generation={discussGen} onRetry={() => { const last = discussComments.get(activeSong.id); if (last) void discuss(last); }} />}
                            </div>
                        </div>

                        <div
                            className="absolute bottom-0 left-0 right-0 z-30 pb-safe pl-[var(--safe-left,0px)] pr-[var(--safe-right,0px)]"
                            style={{ background: paper.sheet, borderTop: `1px solid ${paper.rule}`, backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)' }}
                        >
                            <div className="p-3 flex gap-2 items-end">
                                <textarea
                                    value={inputText}
                                    onChange={event => setInputText(event.target.value)}
                                    placeholder={discussionPlaceholder}
                                    rows={1}
                                    className="flex-1 rounded-2xl px-4 py-3 text-[13px] outline-none resize-none max-h-28 placeholder:opacity-45"
                                    style={{ minHeight: 44, background: paper.sheet, color: paper.ink, border: `1px solid ${paper.rule}` }}
                                    onKeyDown={event => {
                                        if (event.key === 'Enter' && !event.shiftKey) {
                                            event.preventDefault();
                                            handleDiscuss();
                                        }
                                    }}
                                />
                                <button
                                    onClick={handleDiscuss}
                                    disabled={isTyping || !inputText.trim()}
                                    className="w-11 h-11 rounded-full flex items-center justify-center shrink-0 active:scale-90 transition-transform disabled:opacity-35"
                                    style={{ background: paper.accent, color: '#fff' }}
                                    aria-label="发送讨论"
                                >
                                    <ChatCircleDots size={17} weight="fill" />
                                </button>
                            </div>
                        </div>
                    </>
                )}

                <Modal isOpen={showPreviewModal} title="完成创作" onClose={() => setShowPreviewModal(false)}>
                    <div className="space-y-4">
                        <div className="bg-stone-50 border border-stone-200 p-4 rounded-lg">
                            <h3 className="text-sm font-medium text-stone-600 mb-2">搭档评语</h3>
                            {activeSong.completionReview && <p className="mb-2 text-sm text-stone-500 leading-relaxed whitespace-pre-wrap" style={{ fontFamily: 'Georgia, "Noto Serif SC", serif' }}>{activeSong.completionReview}</p>}
                            <GenerationStatus generation={reviewGen} onRetry={() => { void generateReview(); }} />
                            {!reviewGen.running && !reviewGen.failure && <button onClick={() => { void regenerateReview(); }} className="min-h-[40px] text-xs font-medium text-stone-600 underline">{activeSong.completionReview ? '重新写评语' : '请搭档写评语'}</button>}
                        </div>
                        <p className="text-xs text-stone-500 leading-5">完成后歌曲将存为乐谱，同时在聊天中发送通知。你也可以随时把乐谱分享给其他角色。</p>
                        <button onClick={confirmComplete} className="w-full py-3 bg-stone-700 text-stone-50 font-medium rounded-lg text-sm">
                            完成并收录
                        </button>
                    </div>
                </Modal>
                {confirmHookDialog}
            </div>
        );
    }

    return null;
};

export default SongwritingApp;
import { useAppShortcut } from '../utils/appShortcutLaunch';
import { AppID as ShortcutAppID } from '../types';
