
import React, { useState, useEffect, useCallback, useRef, useSyncExternalStore } from 'react';
import { twemojiUrl } from '../utils/twemoji';
import { useOS } from '../context/OSContext';
import { DB } from '../utils/db';
import { XhsActivityRecord, XhsOwnedPost } from '../types';
import { FREE_ROAM_KEY, getFreeRoamProgress, subscribeFreeRoamProgress, trackFreeRoam, XhsFreeRoamEngine } from '../utils/xhsFreeRoam';
import { useGeneration } from '../hooks/useGeneration';
import GenerationStatus from '../components/os/GenerationStatus';
import { XhsMcpClient, extractNotesFromMcpData, normalizeNote } from '../utils/xhsMcpClient';
import { collectOwnedPostsFromActivities } from '../utils/xhsFreeRoamOwnership';
import ConfirmDialog from '../components/os/ConfirmDialog';
import BackButton from '../components/os/BackButton';
import { trackEvent } from '../utils/analytics';
import { Book, PencilSimple, MagnifyingGlass, DeviceMobileCamera, ChatCircleDots, PushPin, Moon, House } from '@phosphor-icons/react';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL } from '../components/character/CharacterGroupFilter';
import TokenImg from '../components/os/TokenImg';

const TwemojiImg: React.FC<{ code: string; alt?: string; className?: string }> = ({ code, alt, className = 'w-4 h-4 inline-block' }) => (
  <img src={twemojiUrl(code)} alt={alt || ''} className={className} draggable={false} />
);

const ACTION_LABELS: Record<string, string> = {
    post: '发帖',
    browse: '刷首页',
    search: '搜索',
    comment: '评论',
    save_topic: '收藏话题',
    idle: '休息',
};

const ACTION_ICON_CODES: Record<string, string> = {
    post: '270d',
    browse: '1f4f1',
    search: '1f50d',
    comment: '1f4ac',
    save_topic: '1f4cc',
    idle: '1f634',
};

const ActionIcon: React.FC<{ type: string; className?: string }> = ({ type, className = 'w-5 h-5 inline-block' }) => {
    const code = ACTION_ICON_CODES[type] || '1f4dd';
    return <TwemojiImg code={code} className={className} />;
};

const RESULT_COLORS: Record<string, string> = {
    success: 'text-emerald-700 bg-emerald-50',
    failed: 'text-red-700 bg-red-50',
    skipped: 'text-slate-500 bg-slate-50',
};

const XhsFreeRoamApp: React.FC = () => {
    const { closeApp, addToast, characters, activeCharacterId, apiConfig, realtimeConfig, userProfile, characterGroups } = useOS();

    // 活动状态和过程存在模块里：离开再回来接着显示，也还能停
    const generation = useGeneration(FREE_ROAM_KEY);
    const isRunning = generation.running;
    const { charId: roamCharId, status, thinking, activities: liveActivities } = useSyncExternalStore(subscribeFreeRoamProgress, getFreeRoamProgress);

    // Character selector — default to activeCharacterId, but user can switch
    const [selectedCharId, setSelectedCharId] = useState<string>((isRunning || generation.failure ? roamCharId : '') || activeCharacterId || characters[0]?.id || '');
    useAppShortcut(ShortcutAppID.XhsFreeRoam, intent => {
        if (intent.characterId && !isRunning) setSelectedCharId(intent.characterId);
        setShowCharPicker(false); setViewMode('profile');
    });
    const [showCharPicker, setShowCharPicker] = useState(false);
    const [pickerGroupId, setPickerGroupId] = useState<string>(GROUP_FILTER_ALL); // 角色下拉选择器的分组筛选（须在组件顶层，勿移入 renderCharPicker）

    const char = characters.find(c => c.id === selectedCharId) || null;

    // State
    const [activities, setActivities] = useState<XhsActivityRecord[]>([]);
    const [ownedPosts, setOwnedPosts] = useState<XhsOwnedPost[]>([]);
    const [viewMode, setViewMode] = useState<'profile' | 'activity'>('profile');
    const [mcpStatus, setMcpStatus] = useState<'unknown' | 'connected' | 'error'>('unknown');
    const [showDetail, setShowDetail] = useState<XhsActivityRecord | null>(null);
    const [showOwnedPost, setShowOwnedPost] = useState<XhsOwnedPost | null>(null);
    const [claimCandidates, setClaimCandidates] = useState<ReturnType<typeof normalizeNote>[]>([]);
    const [showClaimPicker, setShowClaimPicker] = useState(false);
    const [claimLoading, setClaimLoading] = useState(false);
    const [confirmDialog, setConfirmDialog] = useState<{
        isOpen: boolean; title: string; message: string;
        variant: 'danger' | 'warning' | 'info'; onConfirm: () => void;
    } | null>(null);

    const scrollRef = useRef<HTMLDivElement>(null);

    const mcpUrl = realtimeConfig?.xhsMcpConfig?.serverUrl || '';
    const mcpEnabled = realtimeConfig?.xhsMcpConfig?.enabled || false;

    // Load history for selected character
    const loadActivities = useCallback(async () => {
        if (!char) { setActivities([]); setOwnedPosts([]); return; }
        const [allActivities, storedPosts] = await Promise.all([
            DB.getXhsActivities(char.id),
            DB.getXhsOwnedPosts(char.id),
        ]);
        const knownIds = new Set(storedPosts.map(post => post.noteId));
        const migrated = collectOwnedPostsFromActivities(allActivities)
            .filter(post => !knownIds.has(post.noteId));
        if (migrated.length > 0) {
            await Promise.all(migrated.map(post => DB.saveXhsOwnedPost(post)));
        }
        setActivities(allActivities.slice(0, 50));
        setOwnedPosts([...storedPosts, ...migrated].sort((a, b) => b.publishedAt - a.publishedAt));
    }, [char]);

    // 每完成一步就重读，停止后才返回的那一步也能显示出来
    useEffect(() => { loadActivities(); }, [loadActivities, liveActivities]);

    // Auto-scroll during activity
    useEffect(() => {
        if (scrollRef.current && isRunning) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [liveActivities, thinking, status, isRunning]);

    // Test MCP connection on mount
    useEffect(() => {
        if (!mcpEnabled || !mcpUrl) { setMcpStatus('unknown'); return; }
        XhsMcpClient.testConnection(mcpUrl).then(r => {
            setMcpStatus(r.connected ? 'connected' : 'error');
        }).catch(() => setMcpStatus('error'));
    }, [mcpEnabled, mcpUrl]);

    // Start free roam
    const handleStart = async () => {
        if (!char || isRunning) return;
        trackEvent('开始角色自由活动');
        const session = await generation.run('正在自由活动', gen =>
            XhsFreeRoamEngine.run(char, userProfile, apiConfig, realtimeConfig || {} as any, trackFreeRoam(char.id, gen.signal), gen.signal));
        if (session) addToast(`${char.name}的自由活动已结束`, 'success');
    };

    const handleClearHistory = () => {
        if (!char) return;
        setConfirmDialog({
            isOpen: true,
            title: '清除活动记录',
            message: `确定清除${char.name}的所有小红书活动记录吗？`,
            variant: 'danger',
            onConfirm: async () => {
                await DB.clearXhsActivities(char.id);
                setActivities([]);
                setConfirmDialog(null);
                addToast('记录已清除', 'success');
            }
        });
    };

    const handleLoadClaimCandidates = async () => {
        if (!char || claimLoading) return;
        const userId = realtimeConfig?.xhsMcpConfig?.loggedInUserId;
        if (!mcpEnabled || !mcpUrl || !userId) {
            addToast('请先在设置中连接小红书并获取登录用户 ID', 'error');
            return;
        }
        setClaimLoading(true);
        try {
            XhsMcpClient.setCookie(realtimeConfig?.xhsMcpConfig?.cookie);
            const result = await XhsMcpClient.getUserProfile(
                mcpUrl,
                userId,
                realtimeConfig?.xhsMcpConfig?.userXsecToken,
            );
            if (!result.success) throw new Error(result.error || '真实账号主页读取失败');
            const accountNotes = extractNotesFromMcpData(result.data).map(normalizeNote).filter(note => note.noteId);
            const claimedIds = new Set((await DB.getAllXhsOwnedPosts()).map(post => post.noteId));
            setClaimCandidates(accountNotes.filter(note => !claimedIds.has(note.noteId)));
            setShowClaimPicker(true);
        } catch (error: any) {
            addToast(error?.message || '读取真实账号帖子失败', 'error');
        } finally {
            setClaimLoading(false);
        }
    };

    const handleClaimPost = async (note: ReturnType<typeof normalizeNote>) => {
        if (!char || !note.noteId) return;
        const now = Date.now();
        await DB.saveXhsOwnedPost({
            id: `${char.id}:${note.noteId}`,
            characterId: char.id,
            noteId: note.noteId,
            title: note.title || '无标题',
            body: note.desc || '',
            publishedAt: now,
            updatedAt: now,
            xsecToken: note.xsecToken,
            likes: note.likes,
            collects: note.collects,
            commentCount: note.commentCount,
            shareCount: note.shareCount,
        });
        setClaimCandidates(previous => previous.filter(candidate => candidate.noteId !== note.noteId));
        await loadActivities();
        addToast(`已归入${char.name}的主页`, 'success');
    };

    const formatTime = (ts: number) => {
        const d = new Date(ts);
        const now = new Date();
        const isToday = d.toDateString() === now.toDateString();
        const time = `${d.getHours().toString().padStart(2,'0')}:${d.getMinutes().toString().padStart(2,'0')}`;
        if (isToday) return time;
        return `${d.getMonth()+1}/${d.getDate()} ${time}`;
    };

    // Character picker dropdown
    const renderCharPicker = () => {
        if (!showCharPicker) return null;
        return (
            <div className="fixed inset-0 z-50 bg-black/30" onClick={() => setShowCharPicker(false)}>
                <div className="absolute top-14 left-[max(1rem,var(--safe-left,0px))] right-[max(1rem,var(--safe-right,0px))] bg-white rounded-2xl shadow-xl border border-slate-100 overflow-hidden animate-fade-in" onClick={e => e.stopPropagation()}>
                    <div className="p-3 border-b border-slate-50">
                        <p className="text-xs font-bold text-slate-500">选择角色</p>
                        {/* 分组筛选（没建分组时不渲染），白底下拉走浅色 */}
                        <CharacterGroupFilterBar characters={characters} groups={characterGroups}
                            value={pickerGroupId} onChange={setPickerGroupId} className="mt-2" />
                    </div>
                    <div className="max-h-60 overflow-y-auto">
                        {filterCharactersByGroup(characters, characterGroups, pickerGroupId).map(c => (
                            <button
                                key={c.id}
                                onClick={() => { setSelectedCharId(c.id); setShowCharPicker(false); }}
                                className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors
                                    ${c.id === selectedCharId ? 'bg-rose-50' : 'active:bg-slate-50'}`}
                            >
                                {c.avatar ? (
                                    <TokenImg value={c.avatar} className="w-8 h-8 rounded-full object-cover" alt="" />
                                ) : (
                                    <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center text-xs font-bold text-slate-500">{c.name[0]}</div>
                                )}
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm font-medium text-slate-800 truncate">{c.name}</p>
                                    {c.description && <p className="text-[11px] text-slate-500 truncate">{c.description}</p>}
                                </div>
                                {c.id === selectedCharId && (
                                    <div className="w-2 h-2 rounded-full bg-rose-400" />
                                )}
                            </button>
                        ))}
                    </div>
                </div>
            </div>
        );
    };

    // No characters at all
    if (characters.length === 0) {
        return (
            <div className="h-full flex flex-col bg-gradient-to-b from-rose-50 to-white">
                <div className="sully-side-bleed flex items-center px-4 py-3 border-b border-slate-100" style={{ paddingTop: 'max(0.75rem, var(--chrome-top))' }}>
                    <BackButton onClick={closeApp} className="text-slate-600" />
                    <h1 className="text-base font-bold text-slate-800 ml-1">自由活动</h1>
                </div>
                <div className="flex-1 flex items-center justify-center">
                    <p className="text-sm text-slate-400">暂无角色，请先创建角色</p>
                </div>
            </div>
        );
    }

    // Activity detail modal
    const renderDetailModal = () => {
        if (!showDetail) return null;
        const a = showDetail;
        return (
            <div
                className="fixed inset-0 z-50 bg-black/40 flex items-end justify-center"
                style={{ paddingBottom: 'var(--safe-bottom)', paddingTop: 'var(--chrome-top)' }}
                onClick={() => setShowDetail(null)}
            >
                <div className="w-full max-w-lg bg-white rounded-t-3xl p-5 space-y-3 max-h-[75vh] overflow-y-auto animate-slide-up" onClick={e => e.stopPropagation()}>
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <ActionIcon type={a.actionType} className="w-5 h-5 inline-block" />
                            <span className="font-bold text-slate-800">{ACTION_LABELS[a.actionType] || a.actionType}</span>
                            <span className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${RESULT_COLORS[a.result]}`}>{a.result}</span>
                        </div>
                        <span className="text-xs text-slate-500">{formatTime(a.timestamp)}</span>
                    </div>

                    {/* Thinking */}
                    <div className="bg-violet-50 rounded-2xl p-3">
                        <p className="text-[11px] font-bold text-violet-600 mb-1">内心想法</p>
                        <p className="text-xs text-violet-700 leading-relaxed">{a.thinking}</p>
                    </div>

                    {/* Content details */}
                    {a.content.title && (
                        <div className="bg-slate-50 rounded-2xl p-3">
                            <p className="text-[11px] font-bold text-slate-500 mb-1">标题</p>
                            <p className="text-sm text-slate-800 font-medium">{a.content.title}</p>
                        </div>
                    )}
                    {a.content.body && (
                        <div className="bg-slate-50 rounded-2xl p-3">
                            <p className="text-[11px] font-bold text-slate-500 mb-1">正文</p>
                            <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-wrap">{a.content.body}</p>
                        </div>
                    )}
                    {a.content.tags && a.content.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                            {a.content.tags.map((t, i) => (
                                <span key={i} className="px-2 py-0.5 bg-red-50 text-red-700 text-[11px] rounded-full">#{t}</span>
                            ))}
                        </div>
                    )}
                    {a.content.keyword && (
                        <div className="bg-blue-50 rounded-2xl p-3">
                            <p className="text-[11px] font-bold text-blue-600 mb-1">搜索关键词</p>
                            <p className="text-sm text-blue-700">{a.content.keyword}</p>
                        </div>
                    )}

                    {/* Viewed notes */}
                    {a.content.notesViewed && a.content.notesViewed.length > 0 && (
                        <div className="space-y-1.5">
                            <p className="text-[11px] font-bold text-slate-500">浏览过的帖子</p>
                            {a.content.notesViewed.map((n, i) => (
                                <div key={i} className="bg-white border border-slate-100 rounded-xl p-2.5">
                                    <p className="text-xs font-medium text-slate-700">{n.title}</p>
                                    <p className="text-[11px] text-slate-500 mt-0.5">by {n.author} · {n.likes} likes</p>
                                    {n.desc && <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">{n.desc}</p>}
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Saved topics */}
                    {a.content.savedTopics && a.content.savedTopics.length > 0 && (
                        <div className="space-y-1.5">
                            <p className="text-[11px] font-bold text-amber-700">保存的话题</p>
                            {a.content.savedTopics.map((t, i) => (
                                <div key={i} className="bg-amber-50 border border-amber-100 rounded-xl p-2.5">
                                    <p className="text-xs font-medium text-amber-800">{t.title}</p>
                                    <p className="text-[11px] text-amber-700 mt-0.5">{t.desc}</p>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Comment */}
                    {a.content.commentText && (
                        <div className="bg-green-50 rounded-2xl p-3">
                            <p className="text-[11px] font-bold text-green-700 mb-1">评论内容</p>
                            <p className="text-xs text-green-700">{a.content.commentText}</p>
                            {a.content.commentTarget && (
                                <p className="text-[11px] text-green-700 mt-1">对「{a.content.commentTarget.title}」的评论</p>
                            )}
                        </div>
                    )}

                    {a.resultMessage && (
                        <p className="text-xs text-slate-500 text-center">{a.resultMessage}</p>
                    )}

                    {/* Delete single activity */}
                    <button
                        onClick={() => {
                            setConfirmDialog({
                                isOpen: true,
                                title: '删除此条记录',
                                message: `确定删除此${ACTION_LABELS[a.actionType] || '活动'}记录吗？`,
                                variant: 'danger',
                                onConfirm: async () => {
                                    await DB.deleteXhsActivity(a.id);
                                    setShowDetail(null);
                                    setConfirmDialog(null);
                                    await loadActivities();
                                    addToast('已删除', 'success');
                                }
                            });
                        }}
                        className="w-full py-3 rounded-xl text-xs font-medium text-red-700 bg-red-50 active:bg-red-100 transition-colors"
                    >
                        删除此条记录
                    </button>
                </div>
            </div>
        );
    };

    const renderOwnedPostModal = () => {
        if (!showOwnedPost) return null;
        const post = showOwnedPost;
        return (
            <div
                className="fixed inset-0 z-50 bg-black/40 flex items-end justify-center"
                style={{ paddingBottom: 'var(--safe-bottom)', paddingTop: 'var(--chrome-top)' }}
                onClick={() => setShowOwnedPost(null)}
            >
                <div className="w-full max-w-lg bg-white rounded-t-3xl px-5 pt-5 pb-6 max-h-[78vh] overflow-y-auto animate-slide-up" onClick={e => e.stopPropagation()}>
                    <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                            <p className="text-[11px] font-bold tracking-[0.16em] text-rose-600 uppercase">{char?.name}的笔记</p>
                            <h2 className="text-lg font-bold text-slate-900 mt-1 leading-snug">{post.title || '无标题'}</h2>
                        </div>
                        <button onClick={() => setShowOwnedPost(null)} className="relative before:absolute before:content-[''] before:-inset-y-2 before:inset-x-0 text-xs text-slate-500 px-2 py-1 active:text-slate-700">关闭</button>
                    </div>

                    <p className="text-sm text-slate-600 leading-7 whitespace-pre-wrap mt-5">{post.body || '（无正文）'}</p>

                    {post.tags && post.tags.length > 0 && (
                        <div className="flex flex-wrap gap-2 mt-4">
                            {post.tags.map(tag => <span key={tag} className="text-xs text-rose-600">#{tag}</span>)}
                        </div>
                    )}

                    <div className="grid grid-cols-3 gap-4 border-y border-slate-100 py-4 mt-6 text-center">
                        <div><p className="text-base font-bold text-slate-800">{post.likes || 0}</p><p className="text-[11px] text-slate-500">赞</p></div>
                        <div><p className="text-base font-bold text-slate-800">{post.collects || 0}</p><p className="text-[11px] text-slate-500">收藏</p></div>
                        <div><p className="text-base font-bold text-slate-800">{post.commentCount || 0}</p><p className="text-[11px] text-slate-500">评论</p></div>
                    </div>

                    <div className="mt-4 space-y-1 text-[11px] text-slate-500">
                        <p>发布于 {new Date(post.publishedAt).toLocaleString()}</p>
                        <p className="break-all">笔记编号：<span className="font-mono">{post.noteId}</span></p>
                    </div>
                </div>
            </div>
        );
    };

    const renderClaimPicker = () => {
        if (!showClaimPicker) return null;
        return (
            <div
                className="fixed inset-0 z-50 bg-black/40 flex items-end justify-center"
                style={{ paddingBottom: 'var(--safe-bottom)', paddingTop: 'var(--chrome-top)' }}
                onClick={() => setShowClaimPicker(false)}
            >
                <div className="w-full max-w-lg bg-white rounded-t-3xl max-h-[82vh] flex flex-col animate-slide-up" onClick={e => e.stopPropagation()}>
                    <div className="px-5 pt-5 pb-4 border-b border-slate-100">
                        <div className="flex items-start justify-between gap-4">
                            <div>
                                <h2 className="text-base font-bold text-slate-900">认领旧帖子</h2>
                                <p className="text-xs text-slate-500 mt-1">从共享真实账号中，选择由{char?.name || '该角色'}发布的帖子。</p>
                            </div>
                            <button onClick={() => setShowClaimPicker(false)} className="relative before:absolute before:content-[''] before:-inset-y-2 before:inset-x-0 text-xs text-slate-500 px-2 py-1 active:text-slate-700">关闭</button>
                        </div>
                    </div>

                    <div className="overflow-y-auto min-h-0">
                        {claimCandidates.length === 0 ? (
                            <div className="px-6 py-14 text-center">
                                <p className="text-sm font-medium text-slate-500">暂无可认领的帖子</p>
                                <p className="text-xs text-slate-500 mt-1">账号帖子可能已归属其他角色，或主页暂无笔记。</p>
                            </div>
                        ) : claimCandidates.map(note => (
                            <div key={note.noteId} className="px-5 py-4 border-b border-slate-100 flex items-start gap-4">
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm font-bold text-slate-800 line-clamp-2">{note.title || '无标题'}</p>
                                    {note.desc && <p className="text-[11px] text-slate-500 mt-1 leading-relaxed line-clamp-2">{note.desc}</p>}
                                    <p className="text-[11px] text-slate-500 font-mono mt-2 truncate">{note.noteId}</p>
                                </div>
                                <button
                                    onClick={() => handleClaimPost(note)}
                                    className="shrink-0 px-3 py-2 rounded-full bg-rose-600 text-white text-xs font-bold active:scale-95 transition-transform"
                                >
                                    归到主页
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        );
    };

    // Live activity panel (during run)
    const renderLivePanel = () => (
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-3 min-h-0">
            {/* Status */}
            <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span className="text-xs text-slate-600 font-medium">{status}</span>
            </div>

            {/* Thinking bubble */}
            {thinking && char && (
                <div className="bg-violet-50 rounded-2xl p-3 animate-fade-in">
                    <div className="flex items-center gap-1.5 mb-1">
                        {char.avatar && <TokenImg value={char.avatar} className="w-5 h-5 rounded-full object-cover" alt="" />}
                        <span className="text-[11px] font-bold text-violet-600">{char.name}在想...</span>
                    </div>
                    <p className="text-xs text-violet-700 leading-relaxed italic">"{thinking}"</p>
                </div>
            )}

            {/* Live activities */}
            {liveActivities.map((a, i) => (
                <div key={a.id || i} className="bg-white rounded-2xl border border-slate-100 p-3 space-y-1.5 animate-fade-in">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                            <ActionIcon type={a.actionType} className="w-4 h-4 inline-block" />
                            <span className="text-xs font-bold text-slate-700">{ACTION_LABELS[a.actionType]}</span>
                        </div>
                        <span className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${RESULT_COLORS[a.result]}`}>{a.result === 'success' ? '完成' : a.result === 'failed' ? '失败' : '跳过'}</span>
                    </div>
                    {a.content.title && <p className="text-xs text-slate-600">{a.content.title}</p>}
                    {a.content.keyword && <p className="text-xs text-slate-500">搜索: {a.content.keyword}</p>}
                    {a.resultMessage && <p className="text-xs text-slate-500">{a.resultMessage}</p>}
                </div>
            ))}

            {isRunning && liveActivities.length === 0 && !thinking && (
                <div className="flex flex-col items-center justify-center py-12 opacity-50">
                    <div className="w-8 h-8 border-2 border-rose-300 border-t-transparent rounded-full animate-spin" />
                    <p className="text-xs text-slate-500 mt-3">{char?.name || '角色'}正在活动中...</p>
                </div>
            )}
        </div>
    );

    const renderProfile = () => {
        const ownedNoteIds = new Set(ownedPosts.map(post => post.noteId));
        const successfulReplies = activities.filter(activity =>
            activity.actionType === 'comment'
            && activity.result === 'success'
            && !!activity.content.commentTarget?.noteId
            && ownedNoteIds.has(activity.content.commentTarget.noteId)
        ).length;

        return (
            <div className="flex-1 overflow-y-auto min-h-0 bg-white">
                <section className="px-5 pt-6 pb-5">
                    <div className="flex items-center gap-4">
                        {char?.avatar ? (
                            <TokenImg value={char.avatar} className="w-16 h-16 rounded-full object-cover ring-2 ring-rose-100" alt="" />
                        ) : (
                            <div className="w-16 h-16 rounded-full bg-rose-50 flex items-center justify-center text-xl font-bold text-rose-500 ring-2 ring-rose-100">
                                {char?.name?.[0] || '?'}
                            </div>
                        )}
                        <div className="min-w-0 flex-1">
                            <h2 className="text-xl font-bold text-slate-900 truncate">{char?.name || '角色'}</h2>
                            <p className="text-xs text-slate-500 mt-1">角色独立小红书主页</p>
                        </div>
                    </div>

                    <div className="flex items-end gap-8 mt-5">
                        <div><p className="text-lg font-bold text-slate-900">{ownedPosts.length}</p><p className="text-[11px] text-slate-500">发布</p></div>
                        <div><p className="text-lg font-bold text-slate-900">{successfulReplies}</p><p className="text-[11px] text-slate-500">已回复</p></div>
                    </div>

                    <p className="text-xs text-slate-500 leading-relaxed mt-4 border-l-2 border-rose-200 pl-3">
                        真实账号可以与其他角色共用；此处仅收录{char?.name || '该角色'}亲自发布的笔记。清除活动记录不会删除主页归属。
                    </p>
                    <button
                        onClick={handleLoadClaimCandidates}
                        disabled={claimLoading || !mcpEnabled}
                        className="relative before:absolute before:content-[''] before:-inset-y-2.5 before:inset-x-0 mt-4 text-xs font-medium text-rose-600 disabled:text-slate-300 active:opacity-60"
                    >
                        {claimLoading ? '正在读取真实账号…' : '从真实账号认领旧帖子 →'}
                    </button>
                </section>

                <div className="h-px bg-slate-100" />
                <div className="px-5 py-3 flex items-center justify-between">
                    <h3 className="text-xs font-bold text-slate-700">笔记</h3>
                    <span className="text-[11px] text-slate-500">按发布时间排序</span>
                </div>

                {ownedPosts.length === 0 ? (
                    <div className="px-6 py-14 text-center">
                        <PencilSimple size={36} weight="thin" className="text-slate-300 mx-auto" />
                        <p className="text-sm font-medium text-slate-500 mt-3">暂无已发布的笔记</p>
                        <p className="text-xs text-slate-500 mt-1 leading-relaxed">成功发帖后，笔记会自动显示在此处。</p>
                    </div>
                ) : (
                    <div className="grid grid-cols-2 gap-px bg-slate-100 border-y border-slate-100">
                        {ownedPosts.map(post => (
                            <button
                                key={post.id}
                                onClick={() => { setShowOwnedPost(post); trackEvent('打开角色小红书主页帖子'); }}
                                className="bg-white min-h-44 p-4 text-left flex flex-col active:bg-rose-50 transition-colors"
                            >
                                <div className="flex-1">
                                    <p className="text-sm font-bold text-slate-800 leading-snug line-clamp-3">{post.title || '无标题'}</p>
                                    {post.body && <p className="text-[11px] text-slate-500 leading-relaxed line-clamp-4 mt-2">{post.body}</p>}
                                </div>
                                <div className="pt-3 mt-3 border-t border-slate-50 flex items-center justify-between gap-2">
                                    <span className="text-[10px] text-slate-500">{formatTime(post.publishedAt)}</span>
                                    <span className="text-[10px] text-slate-500">♡ {post.likes || 0} · ◯ {post.commentCount || 0}</span>
                                </div>
                            </button>
                        ))}
                    </div>
                )}
            </div>
        );
    };

    // History list
    const renderHistory = () => (
        <div className="flex-1 overflow-y-auto px-4 py-2 space-y-2 min-h-0">
            {activities.length === 0 ? (
                <div className="flex flex-col items-center px-2 py-8 space-y-4">
                    <div className="text-center opacity-60">
                        <Book size={48} weight="fill" className="text-rose-400" />
                        <p className="text-sm text-slate-500 font-medium mt-2">{char?.name || '角色'}暂无自由活动记录</p>
                    </div>

                    <div className="w-full bg-white/80 rounded-2xl border border-slate-100 p-4 space-y-3">
                        <p className="text-xs font-bold text-slate-600">自由活动是什么？</p>
                        <p className="text-xs text-slate-500 leading-relaxed">
                            让{char?.name || '角色'}自主使用小红书，如同真实用户在浏览手机。
                            TA会根据自己的性格和最近的聊天内容决定活动内容。
                        </p>
                        <div className="space-y-1.5">
                            <p className="text-[11px] font-bold text-slate-500">TA可能会：</p>
                            <div className="grid grid-cols-2 gap-1.5">
                                {[
                                    { code: '270d', text: '发一条笔记' },
                                    { code: '1f50d', text: '搜索感兴趣的话题' },
                                    { code: '1f4f1', text: '浏览首页热门内容' },
                                    { code: '1f3e0', text: '查看自己的主页' },
                                    { code: '1f4ac', text: '回复自己帖子的评论' },
                                    { code: '1f634', text: '或者什么都不做' },
                                ].map((item, i) => (
                                    <div key={i} className="flex items-center gap-1 bg-slate-50 rounded-lg px-1.5 py-1.5">
                                        <TwemojiImg code={item.code} className="w-3.5 h-3.5 inline-block shrink-0" />
                                        <span className="text-xs text-slate-500">{item.text}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                        <div className="bg-rose-50 rounded-xl p-2.5">
                            <p className="text-xs text-rose-700 leading-relaxed">
                                活动结束后，{char?.name || '角色'}会记住看到的内容。下次聊天时，TA可能会主动与你分享在小红书上看到的有趣内容。
                            </p>
                        </div>
                    </div>

                    <p className="text-xs text-slate-500">点击下方按钮开始第一次自由活动</p>
                </div>
            ) : (
                activities.map(a => (
                    <button
                        key={a.id}
                        onClick={() => { setShowDetail(a); trackEvent('打开自由活动记录详情'); }}
                        className="w-full bg-white rounded-2xl border border-slate-100 p-3 text-left active:scale-[0.98] transition-transform"
                    >
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5">
                                <ActionIcon type={a.actionType} className="w-4 h-4 inline-block" />
                                <span className="text-xs font-bold text-slate-700">{ACTION_LABELS[a.actionType]}</span>
                                <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${RESULT_COLORS[a.result]}`}>{a.result}</span>
                            </div>
                            <span className="text-[11px] text-slate-500">{formatTime(a.timestamp)}</span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1 line-clamp-1">
                            {a.thinking.slice(0, 80)}
                        </p>
                        {a.content.title && (
                            <p className="text-[11px] text-rose-600 mt-0.5 line-clamp-1">{a.content.title}</p>
                        )}
                        {a.content.savedTopics && a.content.savedTopics.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1">
                                {a.content.savedTopics.map((t, i) => (
                                    <span key={i} className="text-[10px] bg-amber-50 text-amber-700 px-1.5 py-0.5 rounded-full">{t.title.slice(0, 10)}</span>
                                ))}
                            </div>
                        )}
                    </button>
                ))
            )}
        </div>
    );

    return (
        <div className="h-full flex flex-col bg-gradient-to-b from-rose-50 to-white">
            {/* Header */}
            <div className="sully-side-bleed flex items-center justify-between px-4 py-3 border-b border-slate-100 shrink-0" style={{ paddingTop: 'max(0.75rem, var(--chrome-top))' }}>
                <div className="flex items-center gap-2">
                    <BackButton onClick={closeApp} className="text-slate-600" />
                    {/* Character selector */}
                    <button
                        onClick={() => !isRunning && setShowCharPicker(true)}
                        className="flex items-center gap-2 active:opacity-70 transition-opacity"
                        disabled={isRunning}
                    >
                        {char?.avatar ? (
                            <TokenImg value={char.avatar} className="w-7 h-7 rounded-full object-cover border-2 border-rose-200" alt="" />
                        ) : (
                            <div className="w-7 h-7 rounded-full bg-rose-100 flex items-center justify-center text-xs font-bold text-rose-500 border-2 border-rose-200">
                                {char?.name?.[0] || '?'}
                            </div>
                        )}
                        <div>
                            <div className="flex items-center gap-1">
                                <h1 className="text-sm font-bold text-slate-800">{char?.name || '选择角色'}</h1>
                                {!isRunning && (
                                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-3 h-3 text-slate-400"><path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" /></svg>
                                )}
                            </div>
                            <p className="text-[11px] text-slate-500">{viewMode === 'profile' ? '角色主页' : '活动记录'}</p>
                        </div>
                    </button>
                </div>
                <div className="flex items-center gap-2">
                    {/* MCP status indicator */}
                    <div className={`w-2 h-2 rounded-full ${mcpStatus === 'connected' ? 'bg-emerald-400' : mcpStatus === 'error' ? 'bg-red-400' : 'bg-slate-300'}`} title={mcpStatus === 'connected' ? 'MCP已连接' : mcpStatus === 'error' ? 'MCP未连接' : '未检测'} />

                    {activities.length > 0 && !isRunning && viewMode === 'activity' && (
                        <button onClick={handleClearHistory} className="relative before:absolute before:content-[''] before:-inset-3 text-xs text-slate-500 active:text-red-400">
                            清除记录
                        </button>
                    )}
                </div>
            </div>

            {/* MCP not configured warning */}
            {!mcpEnabled && (
                <div className="mx-4 mt-3 short:mt-2 short:flex short:items-center short:gap-3 bg-amber-50 border border-amber-200 rounded-2xl p-3 short:py-1.5">
                    <p className="short:shrink-0 text-xs text-amber-700 font-medium">小红书 MCP 未开启</p>
                    <p className="text-xs text-amber-700 mt-1 short:mt-0">
                        请前往 设置 → 扩展连接 → 实时感知 → 小红书 MCP，开启并配置 Server URL。
                    </p>
                </div>
            )}

            {!isRunning && (
                <div className="sully-side-bleed shrink-0 flex border-b border-slate-100 bg-white px-4">
                    <button
                        onClick={() => setViewMode('profile')}
                        className={`flex-1 py-3 short:py-2.5 flex items-center justify-center gap-1.5 text-xs font-medium border-b-2 transition-colors ${viewMode === 'profile' ? 'text-rose-600 border-rose-400' : 'text-slate-500 border-transparent'}`}
                    >
                        <House size={15} weight={viewMode === 'profile' ? 'fill' : 'regular'} />
                        主页
                    </button>
                    <button
                        onClick={() => setViewMode('activity')}
                        className={`flex-1 py-3 short:py-2.5 flex items-center justify-center gap-1.5 text-xs font-medium border-b-2 transition-colors ${viewMode === 'activity' ? 'text-rose-600 border-rose-400' : 'text-slate-500 border-transparent'}`}
                    >
                        <Book size={15} weight={viewMode === 'activity' ? 'fill' : 'regular'} />
                        活动
                    </button>
                </div>
            )}

            {/* Main content */}
            {isRunning ? renderLivePanel() : viewMode === 'profile' ? renderProfile() : renderHistory()}

            {/* Bottom action area */}
            <div className="sully-side-bleed shrink-0 px-4 pb-5 pt-3 short:pb-2 short:pt-2 border-t border-slate-100 bg-white/80 backdrop-blur-sm">
                {!isRunning && roamCharId === char?.id && <GenerationStatus generation={generation} onRetry={handleStart} className="mb-3" text={{ lead: '自由活动已中断，完成的部分已保留。' }} />}
                <button
                    onClick={isRunning ? generation.stop : handleStart}
                    disabled={!isRunning && (!mcpEnabled || !char)}
                    className={`w-full py-3.5 short:py-2.5 rounded-2xl font-bold text-sm shadow-lg transition-all active:scale-[0.97]
                        ${isRunning
                            ? 'bg-slate-100 text-slate-600 shadow-none'
                            : (!mcpEnabled || !char)
                                ? 'bg-slate-100 text-slate-300 shadow-none cursor-not-allowed'
                                : 'bg-gradient-to-r from-rose-400 to-red-500 text-white shadow-rose-200'
                        }`}
                >
                    {isRunning ? (
                        <span className="flex items-center justify-center gap-2">
                            <div className="w-4 h-4 border-2 border-slate-300 border-t-transparent rounded-full animate-spin" />
                            活动中 · 停止
                        </span>
                    ) : (
                        <span className="flex items-center justify-center gap-2">
                            <Book size={18} weight="fill" />
                            {char ? `让${char.name}开始自由活动` : '请先选择角色'}
                        </span>
                    )}
                </button>
                <p className="text-xs text-amber-700 text-center mt-2 short:mt-1 leading-relaxed">
                    角色可能会评论无关用户的帖子，对真人造成困扰，请及时检查并清理不当评论
                </p>
            </div>

            {/* Modals */}
            {renderCharPicker()}
            {renderDetailModal()}
            {renderOwnedPostModal()}
            {renderClaimPicker()}
            {confirmDialog && (
                <ConfirmDialog
                    isOpen={confirmDialog.isOpen}
                    title={confirmDialog.title}
                    message={confirmDialog.message}
                    variant={confirmDialog.variant}
                    onConfirm={confirmDialog.onConfirm}
                    onCancel={() => setConfirmDialog(null)}
                />
            )}
        </div>
    );
};

export default XhsFreeRoamApp;
import { useAppShortcut } from '../utils/appShortcutLaunch';
import { AppID as ShortcutAppID } from '../types';
