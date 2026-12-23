import { plainChatText } from '../../utils/chatPlainText';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    CaretLeft,
    CaretRight,
    CaretDown,
    DownloadSimple,
    ChatCircleDots,
    Image,
    MagnifyingGlass,
    Pause,
    Play,
    Trash,
    Waveform,
    X,
} from '@phosphor-icons/react';
import {
    CONTENT_FAVORITES_CHANGED_EVENT,
    listContentFavorites,
    removeContentFavoriteById,
    resolveContentFavorite,
    type ContentFavorite,
    type ChatContentFavorite,
    type ResolvedContentFavorite,
} from '../../utils/contentFavorites';
import {
    VOICE_FAVORITES_CHANGED_EVENT,
    getVoiceFavoriteBlob,
    listVoiceFavorites,
    removeVoiceFavoriteById,
    voiceFavoriteSourceLabel,
    type VoiceFavorite,
    type VoiceFavoriteSource,
} from '../../utils/voiceFavorites';
import { normalizeChatSearchText, searchableChatMessageText } from '../../utils/chatMessageSearch';
import TokenImg from '../os/TokenImg';
import { useImageViewer } from '../os/ImageViewer';
import { shareOrDownloadBlob } from '../../utils/shareExport';
import { trackEvent } from '../../utils/analytics';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';

const PAGE_SIZE = 10;
type FavoriteTab = 'chat' | 'voice' | 'image';
type SearchTab = 'all' | 'chat' | 'voice';
type VoiceSourceFilter = 'all' | VoiceFavoriteSource;
type Favorite = ContentFavorite | VoiceFavorite;

// 群聊快照的 charId 是发言人，不能把整段群聊当成该角色的私聊。
const ownerKey = (item: Favorite) => 'groupId' in item && item.groupId ? 'group:' + item.groupId : 'char:' + item.charId;

function favoriteOwners(items: Favorite[]) {
    const owners = new Map<string, Favorite>();
    for (const item of items) {
        const key = ownerKey(item);
        const previous = owners.get(key);
        if (!previous || previous.favoritedAt < item.favoritedAt) owners.set(key, item);
    }
    const sorted = [...owners].sort(([, a], [, b]) => a.charName.localeCompare(b.charName, 'zh-CN') || b.favoritedAt - a.favoritedAt);
    let ordinal = 0;
    return sorted.map(([key, item], i) => {
        const name = item.charName;
        ordinal = sorted[i - 1]?.[1].charName === name ? ordinal + 1 : 1;
        const duplicate = ordinal > 1 || sorted[i + 1]?.[1].charName === name;
        return { key, label: (key.startsWith('group:') ? '群聊 · ' : '') + name + (duplicate ? '（' + ordinal + '）' : '') };
    });
}

interface FavoritesPortalProps {
    inline?: boolean;
    onClose: () => void;
    /** groupId 有值时原消息在群聊里。 */
    onJumpToMessage?: (charId: string, messageId: number, groupId?: string) => void;
}

const voiceFilters: Array<{ value: VoiceSourceFilter; label: string }> = [
    { value: 'all', label: '全部' },
    { value: 'chat', label: '聊天' },
    { value: 'call', label: '通话' },
    { value: 'companion', label: '同行' },
    { value: 'date', label: '见面' },
];

const timeFormatter = new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
});

const formatTime = (timestamp: number) => timeFormatter.format(new Date(timestamp));

const viewerImages = (values: string[]) => values.map(value => ({ sources: [value], name: '收藏图片' }));

const messageTypeLabel = (type?: string): string => ({
    text: '文字',
    voice: '语音消息',
    emoji: '表情',
    transfer: '转账',
    social_card: '动态卡片',
    xhs_card: '小红书卡片',
    music_card: '音乐卡片',
    webpage_card: '网页卡片',
    life_card: '生活记录',
    app_shortcut_card: '应用快捷方式',
}[type || ''] || '聊天消息');

const FavoritesPortal: React.FC<FavoritesPortalProps> = ({ onClose, onJumpToMessage, inline=false }) => {
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: !inline });
    const [tab, setTab] = useState<FavoriteTab>('chat');
    const [contentItems, setContentItems] = useState<ContentFavorite[]>([]);
    const [voiceItems, setVoiceItems] = useState<VoiceFavorite[]>([]);
    const [resolvedItems, setResolvedItems] = useState<Record<string, ResolvedContentFavorite>>({});
    const [voiceFilter, setVoiceFilter] = useState<VoiceSourceFilter>('all');
    const [searchOpen, setSearchOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [searchTab, setSearchTab] = useState<SearchTab>('all');
    const [owner, setOwner] = useState('');
    const [searchHydrating, setSearchHydrating] = useState(false);
    const [page, setPage] = useState(0);
    const [loading, setLoading] = useState(true);
    const [resolving, setResolving] = useState(false);
    const [playingId, setPlayingId] = useState<string | null>(null);
    const [audioError, setAudioError] = useState<string | null>(null);
    const [exportingVoice, setExportingVoice] = useState<string | null>(null);
    const exportInFlight = useRef(false);
    const { show, viewer } = useImageViewer();
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const objectUrlRef = useRef<string | null>(null);

    const refresh = useCallback(async () => {
        try {
            const [content, voices] = await Promise.all([
                listContentFavorites(),
                listVoiceFavorites(),
            ]);
            setContentItems(content);
            setVoiceItems(voices);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void refresh();
        window.addEventListener(CONTENT_FAVORITES_CHANGED_EVENT, refresh);
        window.addEventListener(VOICE_FAVORITES_CHANGED_EVENT, refresh);
        return () => {
            window.removeEventListener(CONTENT_FAVORITES_CHANGED_EVENT, refresh);
            window.removeEventListener(VOICE_FAVORITES_CHANGED_EVENT, refresh);
        };
    }, [refresh]);

    useEffect(() => () => {
        audioRef.current?.pause();
        if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    }, []);

    const owners = useMemo(() => favoriteOwners([...contentItems, ...voiceItems]), [contentItems, voiceItems]);
    useEffect(() => {
        if (owner && !owners.some(option => option.key === owner)) setOwner('');
    }, [owner, owners]);
    const scopedContent = useMemo(() => owner ? contentItems.filter(item => ownerKey(item) === owner) : contentItems, [contentItems, owner]);
    const chatItems = useMemo(() => scopedContent.filter(item => item.kind === 'chat'), [scopedContent]);
    const imageItems = useMemo(() => scopedContent.filter(item => item.kind === 'image'), [scopedContent]);
    const normalizedSearchQuery = normalizeChatSearchText(searchQuery);
    const searchActive = !!normalizedSearchQuery;
    const activeTab = searchActive ? searchTab : tab;
    const searchedChatItems = useMemo(() => {
        if (!normalizedSearchQuery) return chatItems;
        return chatItems.filter(item => {
            const resolved = resolvedItems[item.id];
            const resolvedMessage = resolved && 'message' in resolved ? resolved.message : null;
            const message = resolvedMessage || item.snapshot;
            if (message?.type === 'emoji') return false;
            const searchableText = normalizeChatSearchText([
                item.charName,
                messageTypeLabel(message?.type),
                searchableChatMessageText(message),
            ].join('\n'));
            return searchableText.includes(normalizedSearchQuery);
        });
    }, [chatItems, normalizedSearchQuery, resolvedItems]);
    const searchedVoices = useMemo(() => voiceItems.filter(item => {
        if (owner && ownerKey(item) !== owner) return false;
        return !normalizedSearchQuery || [item.charName, item.originalText, item.spokenText, item.translation, voiceFavoriteSourceLabel(item.source)]
            .some(text => text && normalizeChatSearchText(text).includes(normalizedSearchQuery));
    }), [voiceItems, owner, normalizedSearchQuery]);
    const activeItems = useMemo<Favorite[]>(() => {
        if (activeTab === 'chat') return searchedChatItems;
        if (activeTab === 'image') return imageItems;
        if (activeTab === 'voice') return voiceFilter === 'all' ? searchedVoices : searchedVoices.filter(item => item.source === voiceFilter);
        return [...searchedChatItems, ...searchedVoices].sort((a, b) => b.sourceTimestamp - a.sourceTimestamp || b.favoritedAt - a.favoritedAt);
    }, [activeTab, searchedChatItems, imageItems, searchedVoices, voiceFilter]);
    const pageCount = Math.max(1, Math.ceil(activeItems.length / PAGE_SIZE));
    const visibleItems = activeItems.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);

    useEffect(() => {
        setPage(0);
        setAudioError(null);
    }, [activeTab, voiceFilter, owner]);

    useEffect(() => {
        setPage(0);
    }, [normalizedSearchQuery]);

    useEffect(() => {
        if (page >= pageCount) setPage(Math.max(0, pageCount - 1));
    }, [page, pageCount]);

    useEffect(() => {
        const favorites = visibleItems.filter((item): item is ContentFavorite => 'kind' in item);
        if (!favorites.length) { setResolving(false); return; }
        let cancelled = false;
        setResolving(true);
        Promise.all(favorites.map(resolveContentFavorite)).then(results => {
            if (cancelled) return;
            setResolvedItems(previous => {
                const next = { ...previous };
                results.forEach(result => { next[result.favorite.id] = result; });
                return next;
            });
        }).finally(() => {
            if (!cancelled) setResolving(false);
        });
        return () => { cancelled = true; };
    }, [activeTab, page, visibleItems.map(item => item.id).join('|')]);

    useEffect(() => {
        if (!searchActive) {
            setSearchHydrating(false);
            return;
        }
        const unresolvedLegacyItems = chatItems.filter(item => !item.snapshot && !resolvedItems[item.id]);
        if (!unresolvedLegacyItems.length) {
            setSearchHydrating(false);
            return;
        }
        let cancelled = false;
        setSearchHydrating(true);
        Promise.all(unresolvedLegacyItems.map(resolveContentFavorite)).then(results => {
            if (cancelled) return;
            setResolvedItems(previous => {
                const next = { ...previous };
                results.forEach(result => { next[result.favorite.id] = result; });
                return next;
            });
        }).finally(() => {
            if (!cancelled) setSearchHydrating(false);
        });
        return () => { cancelled = true; };
    }, [searchActive, chatItems]);

    const stopPlayback = useCallback(() => {
        audioRef.current?.pause();
        setPlayingId(null);
        if (objectUrlRef.current) {
            URL.revokeObjectURL(objectUrlRef.current);
            objectUrlRef.current = null;
        }
    }, []);

    const playVoice = async (item: VoiceFavorite) => {
        setAudioError(null);
        if (playingId === item.id) {
            stopPlayback();
            return;
        }
        stopPlayback();
        const blob = await getVoiceFavoriteBlob(item.id);
        if (!blob) {
            setAudioError('该收藏的音频文件缺失，请返回来源重新收藏。');
            return;
        }
        const url = URL.createObjectURL(blob);
        objectUrlRef.current = url;
        const audio = audioRef.current || new Audio();
        audioRef.current = audio;
        audio.src = url;
        audio.onended = stopPlayback;
        audio.onerror = () => {
            stopPlayback();
            setAudioError('音频暂时无法播放。');
        };
        try {
            await audio.play();
            setPlayingId(item.id);
        } catch {
            stopPlayback();
            setAudioError('浏览器阻止了播放，请再次点击。');
        }
    };

    const confirmUnfavorite = () => requestConfirm({
        title: '取消收藏此内容？',
        message: '取消后如果原消息已删除或来自通话/见面，收藏中保留的快照与音频将无法恢复。',
        confirmText: '取消收藏',
    });

    const removeVoice = async (item: VoiceFavorite) => {
        if (!(await confirmUnfavorite())) return;
        if (playingId === item.id) stopPlayback();
        await removeVoiceFavoriteById(item.id);
        setVoiceItems(previous => previous.filter(candidate => candidate.id !== item.id));
    };

    const removeContent = async (item: ContentFavorite) => {
        if (!(await confirmUnfavorite())) return;
        await removeContentFavoriteById(item.id);
        setContentItems(previous => previous.filter(candidate => candidate.id !== item.id));
        setResolvedItems(previous => {
            const next = { ...previous };
            delete next[item.id];
            return next;
        });
    };

    const tabs: Array<{ value: FavoriteTab | SearchTab; label: string; count: number; icon: React.ReactNode }> = [
        { value: 'chat', label: '聊天', count: searchedChatItems.length, icon: <ChatCircleDots size={16} weight="fill" /> },
        { value: 'voice', label: '语音', count: searchedVoices.length, icon: <Waveform size={16} weight="bold" /> },
    ];
    if (searchActive) tabs.unshift({ value: 'all', label: '全部', count: searchedChatItems.length + searchedVoices.length, icon: <MagnifyingGlass size={16} /> });
    else tabs.push({ value: 'image', label: '图片', count: imageItems.length, icon: <Image size={16} weight="fill" /> });

    const renderChat = (item: ChatContentFavorite) => {
        const resolved = resolvedItems[item.id];
        const resolvedMessage = resolved && 'message' in resolved ? resolved.message : null;
        const message = resolvedMessage || item.snapshot || null;
        const sourceAvailable = !!(resolved && 'sourceAvailable' in resolved && resolved.sourceAvailable);
        const missing = !!resolved && !message;
        const photos = item.conversation?.filter(entry => entry.type === 'image' && entry.content) ?? [];
        if (item.conversation?.length) return (
            <article key={item.id} className="favorite-row py-4 border-b border-slate-900/10">
                <div className="flex items-start gap-2">
                    <details className="group min-w-0 flex-1">
                        <summary className="cursor-pointer text-sm text-slate-800">
                            <span className="font-bold">{item.charName}</span>
                            <span className="ml-2 text-xs text-violet-700">{item.groupId ? '群聊' : '对话'} · {item.conversation.length} 条</span>
                            <time className="block mt-1 text-[10px] text-slate-500">{formatTime(item.sourceTimestamp)}</time>
                            <p className="mt-2 whitespace-pre-wrap break-words line-clamp-3 group-open:hidden">{plainChatText(item.snapshot?.content)}</p>
                            <span className="block mt-2 text-xs text-violet-600 group-open:hidden">展开查看对话</span>
                            <span className="hidden mt-2 text-xs text-violet-600 group-open:block">收起对话</span>
                        </summary>
                        <ol className="mt-3 space-y-3">
                            {item.conversation.map(entry => <li key={entry.messageId} className={`rounded-xl p-3 ${entry.role === 'user' ? 'ml-4 bg-violet-50' : 'mr-4 bg-slate-100'}`}>
                                <div className="text-[10px] text-slate-500">{entry.senderName} · {formatTime(entry.timestamp)}</div>
                                {entry.type === 'image' ? (entry.content ? <button type="button" aria-label="查看大图" className="mt-2 block max-w-full cursor-zoom-in" onClick={() => show(viewerImages(photos.map(photo => photo.content)), photos.indexOf(entry))}><TokenImg value={entry.content} alt="收藏对话中的图片" className="max-w-full max-h-80 object-contain rounded-lg" /></button> : <p className="mt-2 text-xs text-slate-400">图片未包含在此备份中</p>)
                                    : <p className="mt-1 text-sm whitespace-pre-wrap break-words">{plainChatText(entry.content) || '（无文字内容）'}</p>}
                            </li>)}
                        </ol>
                        {sourceAvailable && onJumpToMessage && <button type="button" className="mt-3 text-xs text-violet-600" onClick={() => onJumpToMessage(item.charId, item.messageId, item.groupId)}>跳回原聊天</button>}
                    </details>
                    <button type="button" onClick={() => void removeContent(item)} className="shrink-0 w-9 h-9 grid place-items-center rounded-full text-slate-400 active:text-rose-500" aria-label="取消收藏"><Trash size={16} /></button>
                </div>
            </article>
        );
        return (
            <article key={item.id} className="favorite-row flex gap-3 py-4 border-b border-slate-900/10">
                <button
                    type="button"
                    disabled={!sourceAvailable || !onJumpToMessage}
                    onClick={() => sourceAvailable && onJumpToMessage?.(item.charId, item.messageId, item.groupId)}
                    className="min-w-0 flex-1 text-left disabled:cursor-default"
                >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-slate-500">
                        <span className="max-w-[60%] truncate font-bold text-slate-700">{item.charName}{item.senderName && ` · ${item.senderName}`}</span>
                        <span className="whitespace-nowrap px-1.5 py-0.5 rounded bg-violet-100 text-violet-700">{messageTypeLabel(message?.type)}</span>
                        <time>{formatTime(item.sourceTimestamp)}</time>
                    </div>
                    {message ? (
                        <p className="mt-2 text-[14px] leading-6 text-slate-800 whitespace-pre-wrap break-words line-clamp-4">
                            {plainChatText(message.content) || '（无文字内容）'}
                        </p>
                    ) : missing ? (
                        <p className="mt-2 text-[12px] text-rose-500">旧版收藏没有可恢复的内容</p>
                    ) : (
                        <p className="mt-2 text-[12px] text-slate-400">正在读取原消息…</p>
                    )}
                    {resolved && message && !sourceAvailable && <p className="mt-2 text-[10px] font-bold text-amber-700">原消息已删除 · 内容由收藏保留</p>}
                    {sourceAvailable && onJumpToMessage && <p className="mt-2 text-[10px] font-bold text-violet-600">点按跳回原聊天</p>}
                </button>
                <button type="button" onClick={() => void removeContent(item)} className="self-start shrink-0 w-9 h-9 grid place-items-center rounded-full text-slate-400 active:bg-rose-50 active:text-rose-500" aria-label="取消收藏">
                    <Trash size={16} />
                </button>
            </article>
        );
    };

    const downloadVoice = async (item: VoiceFavorite) => {
        if (exportInFlight.current) return;
        exportInFlight.current = true;
        setExportingVoice(item.id);
        setAudioError(null);
        try {
            const blob = await getVoiceFavoriteBlob(item.id);
            if (!blob?.size) throw new Error('该收藏的音频文件缺失，请返回来源重新收藏。');
            const mime = blob.type.split(';')[0].toLowerCase();
            const ext = ({ 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/x-wav': 'wav',
                'audio/wave': 'wav', 'audio/ogg': 'ogg', 'audio/webm': 'webm', 'audio/wav': 'wav', 'audio/aac': 'aac', 'audio/flac': 'flac' } as Record<string, string>)[mime] ?? 'audio';
            const name = item.charName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 64) || '角色';
            const result = await shareOrDownloadBlob({ blob, fileName: `${name}_收藏语音_${item.sourceTimestamp}.${ext}`,
                nativeChunked: true, preferDownloadOnWeb: true });
            if (result !== 'cancelled') trackEvent('下载收藏音频');
        } catch (cause) { setAudioError(cause instanceof Error ? cause.message : '音频保存失败，请重试。'); }
        finally { exportInFlight.current = false; setExportingVoice(null); }
    };

    const renderVoice = (item: VoiceFavorite) => {
        const primary = item.originalText || item.spokenText || '';
        const showTranslation = item.translation && item.translation.trim() !== primary.trim();
        const showSpoken = item.spokenText && item.spokenText.trim() !== primary.trim()
            && (!showTranslation || (searchActive && item.spokenText !== item.translation && normalizeChatSearchText(item.spokenText).includes(normalizedSearchQuery)));
        const active = playingId === item.id;
        return (
            <article key={item.id} className="favorite-row flex gap-3 py-4 border-b border-slate-900/10">
                <button type="button" onClick={() => void playVoice(item)} className={`mt-0.5 shrink-0 w-11 h-11 grid place-items-center rounded-full transition-colors ${active ? 'bg-amber-500 text-white' : 'bg-slate-800 text-white active:bg-slate-700'}`} aria-label={active ? '暂停' : '播放'}>
                    {active ? <Pause size={17} weight="fill" /> : <Play size={17} weight="fill" className="ml-0.5" />}
                </button>
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-slate-500">
                        <span className="max-w-[60%] truncate font-bold text-slate-700">{item.charName}</span>
                        <span className="whitespace-nowrap px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">{voiceFavoriteSourceLabel(item.source)}</span>
                        <time>{formatTime(item.sourceTimestamp)}</time>
                    </div>
                    <p className="mt-2 text-[14px] leading-6 text-slate-800 whitespace-pre-wrap break-words">{primary || '（无文字）'}</p>
                    {showTranslation && <p className="mt-1 text-[12px] leading-5 text-slate-500 whitespace-pre-wrap break-words"><span className="mr-1.5 text-[10px] font-bold text-amber-700">翻译</span>{item.translation}</p>}
                    {showSpoken && <p className="mt-1 text-[12px] leading-5 text-slate-500 whitespace-pre-wrap break-words"><span className="mr-1.5 text-[10px] font-bold text-amber-700">语音</span>{item.spokenText}</p>}
                    <button type="button" disabled={!!exportingVoice} className="mt-1 inline-flex items-center gap-1.5 py-2 text-xs text-slate-600" onClick={() => void downloadVoice(item)}>
                        <DownloadSimple size={15} />{exportingVoice === item.id ? '正在准备音频…' : '下载音频'}
                    </button>
                </div>
                <button type="button" onClick={() => void removeVoice(item)} className="self-start shrink-0 w-9 h-9 grid place-items-center rounded-full text-slate-400 active:bg-rose-50 active:text-rose-500" aria-label="取消收藏">
                    <Trash size={16} />
                </button>
            </article>
        );
    };

    const favoriteImageUrl = (item: Favorite) => {
        const resolved = resolvedItems[item.id];
        return resolved && 'imageUrl' in resolved ? resolved.imageUrl : null;
    };
    const openFavoriteImage = (id: string) => {
        const shown = visibleItems.filter(favoriteImageUrl);
        show(viewerImages(shown.map(item => favoriteImageUrl(item)!)), shown.findIndex(item => item.id === id));
    };

    const renderImages = () => (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 py-3">
            {visibleItems.map(item => {
                if (!('kind' in item) || item.kind !== 'image') return null;
                const resolved = resolvedItems[item.id];
                const imageUrl = favoriteImageUrl(item);
                const reference = resolved && 'reference' in resolved ? resolved.reference : null;
                const ready = !!resolved;
                return (
                    <article key={item.id} className="relative rounded-2xl overflow-hidden bg-white border border-slate-900/10 shadow-sm">
                        <button type="button" disabled={!imageUrl} aria-label={imageUrl ? '查看大图' : undefined} onClick={() => openFavoriteImage(item.id)} className="block w-full aspect-square bg-slate-100 disabled:cursor-default">
                            {imageUrl ? (
                                <TokenImg value={imageUrl} alt="收藏图片" className="w-full h-full object-cover" loading="lazy" />
                            ) : (
                                <span className="h-full grid place-items-center px-4 text-center text-[11px] leading-5 text-slate-400">
                                    {ready ? '原图片已删除或未随备份恢复' : '正在读取原图片…'}
                                </span>
                            )}
                        </button>
                        <div className="p-2.5 pr-10">
                            <div className="truncate text-[11px] font-bold text-slate-700">{item.charName}</div>
                            <div className="mt-0.5 text-[9px] text-slate-400">{formatTime(item.sourceTimestamp)} · {reference?.source === 'gallery' ? '相册引用' : reference?.source === 'chat' ? '聊天引用' : '收藏保留'}</div>
                            {reference?.source === 'chat' && onJumpToMessage && (
                                <button type="button" onClick={() => onJumpToMessage(reference.charId, reference.messageId, reference.groupId)} className="mt-1.5 text-[10px] font-bold text-violet-600">查看原聊天</button>
                            )}
                        </div>
                        <button type="button" onClick={() => void removeContent(item)} className="absolute right-1.5 bottom-1.5 w-8 h-8 grid place-items-center rounded-full bg-white/90 text-slate-400 shadow-sm active:text-rose-500" aria-label="取消收藏">
                            <Trash size={14} />
                        </button>
                    </article>
                );
            })}
        </div>
    );

    const emptyText = activeTab === 'chat'
        ? '长按消息可单条收藏，也可进入多选，将一段对话合并收藏。'
        : activeTab === 'voice'
            ? '在聊天、通话或见面中长按语音，即可收藏到此处。'
            : '在聊天或相册中收藏图片；此处仅保存引用，不复制图片。';

    const portal = (
        <div className="favorites-root">
            <style>{`
                .favorites-root { position: fixed; inset: 0; z-index: 1650; overflow: hidden; color: #172033; background: #f4f1eb; font-family: ui-sans-serif, system-ui, -apple-system, "PingFang SC", sans-serif; animation: favoritesEnter .22s ease-out both; }
                .favorites-shell { height: 100%; max-width: 760px; margin: 0 auto; display: flex; flex-direction: column; }
                .favorites-list { scrollbar-width: none; }
                .favorites-list::-webkit-scrollbar { display: none; }
                .favorite-row { animation: favoriteRowEnter .18s ease both; }
                @keyframes favoritesEnter { from { opacity: 0; } to { opacity: 1; } }
                @keyframes favoriteRowEnter { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: translateY(0); } }
                @media (prefers-reduced-motion: reduce) { .favorites-root, .favorite-row { animation: none !important; } }
            `}</style>
            <div className="favorites-shell px-4 sm:px-7">
                <header className="shrink-0 pt-[max(16px,env(safe-area-inset-top))] pb-3 border-b border-slate-900/10">
                    <div className="flex items-center justify-between gap-2 h-12">
                        <button type="button" onClick={onClose} className="shrink-0 w-10 h-10 grid place-items-center rounded-full text-slate-600 active:bg-black/5" aria-label="关闭收藏">
                            <X size={21} weight="bold" />
                        </button>
                        <div className="min-w-0 flex items-center justify-center gap-2">
                            <h1 className="shrink-0 text-[17px] font-bold tracking-[.12em]">收藏</h1>
                            <label className={`relative flex min-w-0 items-center gap-1 h-9 rounded-full px-3 text-xs font-bold ${owner ? 'bg-violet-100 text-violet-800' : 'bg-white/80 text-slate-600'} focus-within:ring-2 focus-within:ring-violet-300`}>
                                <span className="truncate">{owners.find(option => option.key === owner)?.label || '全部角色'}</span>
                                <CaretDown className="shrink-0" size={12} weight="bold" />
                                <select aria-label="按角色筛选收藏" value={owner} onChange={event => {
                                    setOwner(event.target.value);
                                    if (event.target.value) trackEvent('按角色筛选收藏');
                                }} className="absolute inset-0 h-full w-full cursor-pointer opacity-0 bg-white text-slate-900 [color-scheme:light]">
                                    <option value="">全部角色</option>
                                    {owners.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}
                                </select>
                            </label>
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                if (searchOpen) {
                                    setSearchOpen(false);
                                    setSearchQuery('');
                                } else {
                                    setSearchOpen(true);
                                    trackEvent('打开收藏搜索');
                                }
                            }}
                            className={`shrink-0 w-10 h-10 grid place-items-center rounded-full transition-colors ${searchOpen ? 'bg-violet-100 text-violet-700' : 'text-slate-600 active:bg-black/5'}`}
                            aria-label={searchOpen ? '关闭收藏搜索' : '搜索收藏'}
                            aria-pressed={searchOpen}
                        >
                            <MagnifyingGlass size={21} weight="bold" />
                        </button>
                    </div>
                    {searchOpen && (
                        <div className="mt-2">
                            <div className="relative">
                                <MagnifyingGlass size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                                <input
                                    autoFocus
                                    type="search"
                                    value={searchQuery}
                                    onChange={event => {
                                        if (!searchActive) setSearchTab(tab === 'voice' ? 'voice' : 'all');
                                        setSearchQuery(event.target.value);
                                    }}
                                    placeholder="搜索聊天、语音原文或译文"
                                    className="w-full h-10 rounded-xl border border-slate-900/10 bg-white/80 pl-9 pr-10 text-[12px] text-slate-800 outline-none placeholder:text-slate-400 focus:border-violet-300 focus:bg-white"
                                    aria-label="搜索聊天和语音收藏"
                                />
                                {searchQuery && (
                                    <button type="button" onClick={() => setSearchQuery('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 grid place-items-center rounded-full text-slate-400 active:bg-black/5" aria-label="清空收藏搜索">
                                        <X size={14} weight="bold" />
                                    </button>
                                )}
                            </div>
                            {searchHydrating && <p className="mt-1.5 px-1 text-[10px] text-slate-500">正在补读旧版收藏…</p>}
                        </div>
                    )}
                    <div className="grid grid-cols-3 gap-1.5 mt-2 rounded-2xl bg-slate-900/5 p-1" role="tablist" aria-label="收藏分类">
                        {tabs.map(option => (
                            <button key={option.value} type="button" role="tab" aria-selected={activeTab === option.value} onClick={() => {
                                if (searchActive && option.value !== 'image') setSearchTab(option.value);
                                else if (option.value !== 'all') setTab(option.value);
                            }} className={`h-9 rounded-xl flex items-center justify-center gap-1.5 text-[11px] font-bold transition-colors ${activeTab === option.value ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500'}`}>
                                {option.icon}<span>{option.label}</span><span className="text-[9px] opacity-60">{option.count}</span>
                            </button>
                        ))}
                    </div>
                    {activeTab === 'voice' && (
                        <div className="flex items-center justify-center gap-1 mt-2" role="tablist" aria-label="按语音来源筛选">
                            {voiceFilters.map(option => (
                                <button type="button" key={option.value} onClick={() => setVoiceFilter(option.value)} className={`px-2.5 py-1 rounded-full text-[10px] font-bold transition-colors ${voiceFilter === option.value ? 'bg-slate-800 text-white' : 'text-slate-500 active:bg-black/5'}`}>{option.label}</button>
                            ))}
                        </div>
                    )}
                </header>

                <main className="favorites-list flex-1 min-h-0 overflow-y-auto">
                    {loading ? (
                        <div className="h-full grid place-items-center text-sm text-slate-400">正在整理收藏…</div>
                    ) : searchActive && searchHydrating && visibleItems.length === 0 ? (
                        <div className="h-full min-h-64 grid place-items-center text-center px-8 text-sm text-slate-400">正在补读旧版收藏…</div>
                    ) : visibleItems.length === 0 ? (
                        <div className="h-full min-h-64 grid place-items-center text-center px-8">
                            <div>
                                {searchActive ? <MagnifyingGlass size={34} className="mx-auto text-slate-300" /> : tab === 'chat' ? <ChatCircleDots size={34} className="mx-auto text-slate-300" /> : tab === 'voice' ? <Waveform size={34} className="mx-auto text-slate-300" /> : <Image size={34} className="mx-auto text-slate-300" />}
                                <p className="mt-4 break-words text-sm font-bold text-slate-500">{searchActive ? `未找到“${searchQuery.trim()}”` : `暂无${tab === 'chat' ? '聊天收藏' : tab === 'voice' ? '语音' : '图片'}`}</p>
                                <p className="mt-1.5 text-xs leading-5 text-slate-400">{owner || (activeTab === 'voice' && voiceFilter !== 'all') ? '请切换角色或放宽筛选条件。' : searchActive ? '请缩短关键词，或更换为更具体的词。' : emptyText}</p>
                            </div>
                        </div>
                    ) : activeTab === 'image' ? renderImages() : visibleItems.map(item =>
                        !('kind' in item) ? renderVoice(item) : item.kind === 'chat' ? renderChat(item) : null
                    )}
                    {resolving && activeTab !== 'voice' && <div className="py-2 text-center text-[10px] text-slate-400">正在核对原始内容…</div>}
                </main>

                {audioError && <div className="shrink-0 py-2 text-center text-[11px] text-rose-600">{audioError}</div>}
                <footer className="shrink-0 min-h-[62px] pb-[max(12px,env(safe-area-inset-bottom))] pt-2 border-t border-slate-900/10 flex items-center justify-between">
                    <button type="button" disabled={page === 0} onClick={() => setPage(value => Math.max(0, value - 1))} className="w-10 h-10 grid place-items-center rounded-full text-slate-600 disabled:opacity-20 active:bg-black/5" aria-label="上一页"><CaretLeft size={18} weight="bold" /></button>
                    <span className="text-[11px] tabular-nums text-slate-500">第 {page + 1} / {pageCount} 页 · {searchActive ? `共 ${activeItems.length} 条` : `每页 ${PAGE_SIZE} 条`}</span>
                    <button type="button" disabled={page >= pageCount - 1} onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))} className="w-10 h-10 grid place-items-center rounded-full text-slate-600 disabled:opacity-20 active:bg-black/5" aria-label="下一页"><CaretRight size={18} weight="bold" /></button>
                </footer>
            </div>
        </div>
    );

    return (
        <>
            {inline ? portal : createPortal(portal, document.body)}
            {confirmDialog}
            {viewer}
        </>
    );
};

export default FavoritesPortal;
