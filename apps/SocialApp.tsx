
import React, { useState, useEffect, useRef } from 'react';
import { twemojiUrl } from '../utils/twemoji';
import { useOS } from '../context/OSContext';
import { DB } from '../utils/db';
import { CharacterProfile, SocialPost, SocialComment, SubAccount, SocialAppProfile } from '../types';
import { buildSparkCommentHistory, resolveSparkAuthor, selectSparkParticipants } from '../utils/socialGeneration';
import { processImageToBlob } from '../utils/file';
import { migrateDataUrlToRef, putImageBlob } from '../utils/blobRef';
import { useImagePicker } from '../hooks/useImagePicker';
import { useCropPicker } from '../components/os/ImageCropDialog';
import Modal, { MODAL_DANGER_SOFT_BUTTON_CLASS } from '../components/os/Modal';
import BackButton from '../components/os/BackButton';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import { extractContent, safeFetchJson } from '../utils/safeApi';
import { dismissGeneration, runGeneration, stopGeneration } from '../utils/generationRuns';
import { useGeneration } from '../hooks/useGeneration';
import GenerationStatus from '../components/os/GenerationStatus';
import { abortSparkRefresh, addSparkComments, buildSparkContext, buildSparkMessages, codepointToEmoji, getRandomStyle, refreshSparkFeed, safeParseJSON, SPARK_COMMENTS_ADDED_EVENT, SPARK_POSTS_ADDED_EVENT, SPARK_REFRESH_KEY, useSparkRefreshing, type SparkCommentsAdded } from '../utils/sparkRefresh';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL } from '../components/character/CharacterGroupFilter';
import { House, User, Package, Warning } from '@phosphor-icons/react';
import { mergeSocialComments, prependUniqueSocialPosts, updateSocialPost, visibleSocialPostTags } from '../utils/socialFeedMerge';
import { trackEvent } from '../utils/analytics';
import TokenImg from '../components/os/TokenImg';
import { loadSparkRetention, pruneSparkPosts, saveSparkRetention, selectSparkPostsToPrune, sparkKeepDaysLabel, sparkMaxPostsLabel, sparkPruneCountBucket, SPARK_KEEP_DAYS_OPTIONS, SPARK_MAX_POSTS_OPTIONS, SPARK_POSTS_REMOVED_EVENT, type SparkRetention } from '../utils/sparkRetention';
import { SPARK_PROFILE_STATS, sparkPostShareText, sparkProfileShare, sparkProfileShareText } from '../utils/sparkShare';
import { markAmsgStateDirty } from '../utils/amsgStateSync';
import GroupAvatar from '../components/character/GroupAvatar';


const commentsKey = (postId?: string) => `spark:comments:${postId}`;
const replyKey = (postId?: string) => `spark:reply:${postId}`;
const NO_API = '尚未配置 API。请在设置中填写后重试。';

const STICKER_OPTIONS = [
    { code: '2728', label: 'sparkles' },
    { code: '1f388', label: 'balloon' },
    { code: '1f3a8', label: 'palette' },
    { code: '1f4f7', label: 'camera' },
    { code: '1f3b5', label: 'music' },
    { code: '1f3ae', label: 'game' },
    { code: '1f354', label: 'burger' },
    { code: '1f3d6-fe0f', label: 'beach' },
    { code: '1f4a4', label: 'sleep' },
    { code: '1f4a1', label: 'idea' },
];

// --- Constants & Styles ---
const BRAND_COLOR = '#ff2442'; // Premium Red

// --- Icons ---

const Icons = {
    Heart: ({ filled, onClick, className }: { filled?: boolean, onClick?: (e: any) => void, className?: string }) => (
        <svg onClick={onClick} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill={filled ? BRAND_COLOR : "none"} stroke={filled ? BRAND_COLOR : "currentColor"} strokeWidth={2} className={`transition-transform active:scale-75 cursor-pointer ${className || "w-6 h-6"}`}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12Z" />
        </svg>
    ),
    Star: ({ filled, onClick, className }: { filled?: boolean, onClick?: (e: any) => void, className?: string }) => (
        <svg onClick={onClick} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill={filled ? "#fbbf24" : "none"} stroke={filled ? "#fbbf24" : "currentColor"} strokeWidth={2} className={`transition-transform active:scale-75 cursor-pointer ${className || "w-6 h-6"}`}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M11.48 3.499a.562.562 0 0 1 1.04 0l2.125 5.111a.563.563 0 0 0 .475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 0 0-.182.557l1.285 5.385a.562.562 0 0 1-.84.61l-4.725-2.885a.563.563 0 0 0-.586 0L6.982 20.54a.562.562 0 0 1-.84-.61l1.285-5.386a.563.563 0 0 0-.182-.557l-4.204-3.602a.563.563 0 0 1 .321-.988l5.518-.442a.563.563 0 0 0 .475-.345L11.48 3.5Z" />
        </svg>
    ),
    Share: ({ className, onClick }: { className?: string, onClick?: () => void }) => (
        <svg onClick={onClick} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className={className || "w-6 h-6"}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M7.217 10.907a2.25 2.25 0 1 0 0 2.186m0-2.186c.18.324.283.696.283 1.093s-.103.77-.283 1.093m0-2.186 9.566-5.314m-9.566 7.5 9.566 5.314m0 0a2.25 2.25 0 1 0 3.935 2.186 2.25 2.25 0 0 0-3.935-2.186Zm0-12.814a2.25 2.25 0 1 0 3.933-2.185 2.25 2.25 0 0 0-3.933 2.185Z" />
        </svg>
    ),
    ChatBubble: ({ className }: { className?: string }) => (
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className={className || "w-6 h-6"}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 20.25c4.97 0 9-3.694 9-8.25s-4.03-8.25-9-8.25S3 7.444 3 12c0 2.104.859 4.023 2.273 5.48.432.447.74 1.04.586 1.641a4.483 4.483 0 0 1-.923 1.785A5.969 5.969 0 0 0 6 21c1.282 0 2.47-.402 3.445-1.087.81.22 1.668.337 2.555.337Z" />
        </svg>
    ),
    Plus: ({ className }: { className?: string }) => (
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className={className || "w-6 h-6"}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
        </svg>
    ),
    Pencil: ({ className, onClick }: { className?: string, onClick?: () => void }) => (
        <svg onClick={onClick} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={className || "w-4 h-4"}>
            <path d="m5.433 13.917 1.262-3.155A4 4 0 0 1 7.58 9.42l6.92-6.918a2.121 2.121 0 0 1 3 3l-6.92 6.918c-.383.383-.84.685-1.343.886l-3.154 1.262a.5.5 0 0 1-.65-.65Z" />
            <path d="M3.5 5.75c0-.69.56-1.25 1.25-1.25H10A.75.75 0 0 0 10 3H4.75A2.75 2.75 0 0 0 2 5.75v9.5A2.75 2.75 0 0 0 4.75 18h9.5A2.75 2.75 0 0 0 17 15.25V10a.75.75 0 0 0-1.5 0v5.25c0 .69-.56 1.25-1.25 1.25h-9.5c-.69 0-1.25-.56-1.25-1.25v-9.5Z" />
        </svg>
    )
};

// --- Main App ---

const SocialApp: React.FC = () => {
    const { closeApp, characters, updateCharacter, apiConfig, addToast, userProfile, groups, characterGroups, realtimeConfig } = useOS();
    const { requestConfirm, confirmDialog } = useConfirmDialog();
    const [feed, setFeed] = useState<SocialPost[]>([]);
    // Modes: 'home' (Feed) | 'me' (Profile) | 'create' (Modal Overlay)
    const [activeTab, setActiveTab] = useState<'home' | 'me'>('home');
    useAppShortcut(ShortcutAppID.Social, intent => { setSelectedPost(null); setIsCreateOpen(false); setShowSettings(false); setActiveTab(intent.entryId === 'me' ? 'me' : 'home'); });
    const [isCreateOpen, setIsCreateOpen] = useState(false); 
    
    const [selectedPost, setSelectedPost] = useState<SocialPost | null>(null);
    // 刷新和桌面「Spark 热帖」组件共用一把锁，组件在后台刷新时这里也显示转圈
    const isRefreshing = useSparkRefreshing();
    const refreshGen = useGeneration(SPARK_REFRESH_KEY);
    // 当前打开的帖子各自的评论、回复生成状态
    const commentsGen = useGeneration(commentsKey(selectedPost?.id));
    const replyGen = useGeneration(replyKey(selectedPost?.id));
    
    // Post Creation State
    const [newPostTitle, setNewPostTitle] = useState('');
    const [newPostContent, setNewPostContent] = useState('');
    const [newPostEmoji, setNewPostEmoji] = useState('2728');

    // Comment Input State
    const [commentInput, setCommentInput] = useState('');

    // Settings / Handle Management
    const [showSettings, setShowSettings] = useState(false);
    const [characterHandles, setCharacterHandles] = useState<Record<string, SubAccount[]>>({});
    const [identityGroupId, setIdentityGroupId] = useState(GROUP_FILTER_ALL); // 身份管理弹窗的角色分组筛选
    const [retention, setRetention] = useState<SparkRetention | null>(null); // 帖子保留设置，读出来之前不显示

    // Sharing State
    const [sharing, setSharing] = useState<'post' | 'profile' | null>(null); // 选人面板正在分享什么
    const [shareGroupId, setShareGroupId] = useState(GROUP_FILTER_ALL); // 选人面板的角色分组筛选

    // Profile Sub-tab
    const [profileTab, setProfileTab] = useState<'notes' | 'collects'>('notes');

    // User Custom Profile State (Local - Decoupled from Global UserProfile)
    const [socialProfile, setSocialProfile] = useState<SocialAppProfile>({
        name: userProfile.name,
        avatar: userProfile.avatar,
        bio: '这个人很懒，什么都没写。'
    });
    const [userSparkId, setUserSparkId] = useState('95279527');
    const [userBgImage, setUserBgImage] = useState('');
    const [isEditingId, setIsEditingId] = useState(false);
    

    // Refs
    const commentsEndRef = useRef<HTMLDivElement>(null);
    const detailScrollRef = useRef<HTMLDivElement>(null);
    const prevCommentCountRef = useRef(0); // Track comment count to prevent initial jump
    const feedRef = useRef<SocialPost[]>([]);
    const mountedRef = useRef(true);

    // 离开 Spark 不中断生成：结果照常落库，回来能看到
    useEffect(() => {
        mountedRef.current = true;
        return () => { mountedRef.current = false; };
    }, []);

    useEffect(() => {
        DB.getSocialPosts().then(posts => {
            if (posts.length > 0) {
                const sorted = posts.sort((a,b) => b.timestamp - a.timestamp);
                // IndexedDB can be slow on mobile. If the user already created
                // something while this read was pending, keep that live version.
                const liveIds = new Set(feedRef.current.map(post => post.id));
                const next = [...feedRef.current, ...sorted.filter(post => !liveIds.has(post.id))];
                feedRef.current = next;
                setFeed(next);
            }
        });
        
        // Load User Config & Social Profile from DB assets and LocalStorage (hybrid migration)
        const loadAssets = async () => {
            const savedUserId = localStorage.getItem('spark_user_id');
            // Try load from DB first
            const dbBg = await DB.getAsset('spark_user_bg');
            const dbProfileStr = await DB.getAsset('spark_social_profile');
            
            // Fallback to localStorage if DB missing (Legacy migration)
            const lsBg = localStorage.getItem('spark_user_bg');
            const lsProfileStr = localStorage.getItem('spark_social_profile');

            if (savedUserId) setUserSparkId(savedUserId);
            
            if (dbBg) {
                setUserBgImage(dbBg);
            } else if (lsBg) {
                // Migrate to DB
                setUserBgImage(lsBg);
                await DB.saveAsset('spark_user_bg', lsBg);
                localStorage.removeItem('spark_user_bg');
            }
            
            let loadedProfile = null;
            if (dbProfileStr) {
                try { loadedProfile = JSON.parse(dbProfileStr); } catch(e) {}
            } else if (lsProfileStr) {
                try { loadedProfile = JSON.parse(lsProfileStr); } catch(e) {}
                // Migrate to DB
                if (loadedProfile) {
                    await DB.saveAsset('spark_social_profile', lsProfileStr!);
                    localStorage.removeItem('spark_social_profile');
                }
            }

            if (loadedProfile) {
                setSocialProfile(loadedProfile);
            } else {
                // Initial fallback to global user profile only once
                setSocialProfile({
                    name: userProfile.name,
                    avatar: userProfile.avatar,
                    bio: userProfile.bio || '这个人很懒，什么都没写。'
                });
            }
        };
        loadAssets();

        // Load Handles
        const savedHandles = localStorage.getItem('spark_char_handles');
        let initialHandles: Record<string, SubAccount[]> = {};
        if (savedHandles) {
            try { initialHandles = JSON.parse(savedHandles); } catch(e) {}
        }
        
        // Ensure every character has at least one default handle
        characters.forEach(c => {
            if (!initialHandles[c.id] || initialHandles[c.id].length === 0) {
                initialHandles[c.id] = [{ 
                    id: 'default', 
                    handle: c.socialProfile?.handle || c.name, 
                    note: '主账号' 
                }];
            }
        });
        setCharacterHandles(initialHandles);

    }, [characters.length]);

    // 第一次打开时顺便定下保留设置的默认值（库里已有帖子的老用户是不限）
    useEffect(() => {
        loadSparkRetention().then(next => { if (mountedRef.current) setRetention(next); });
    }, []);

    // 保留清理删掉的帖子从列表里拿掉，正开着的那条也关掉
    useEffect(() => {
        const onRemoved = (event: Event) => {
            const removed = new Set((event as CustomEvent<string[]>).detail || []);
            const next = feedRef.current.filter(post => !removed.has(post.id));
            feedRef.current = next;
            setFeed(next);
            setSelectedPost(current => (current && removed.has(current.id) ? null : current));
        };
        window.addEventListener(SPARK_POSTS_REMOVED_EVENT, onRemoved);
        return () => window.removeEventListener(SPARK_POSTS_REMOVED_EVENT, onRemoved);
    }, []);

    // 刷新（这里或桌面组件发起的）生成的新帖子已经落库，只并进列表
    useEffect(() => {
        const onAdded = (event: Event) => {
            const next = prependUniqueSocialPosts(feedRef.current, (event as CustomEvent<SocialPost[]>).detail || []);
            feedRef.current = next;
            setFeed(next);
        };
        // 发起生成的可能是已经关掉的那份 Spark，评论以事件为准并进来
        const onComments = (event: Event) => {
            const { postId, comments } = (event as CustomEvent<SparkCommentsAdded>).detail;
            updatePostInFeed(postId, current => ({ ...current, comments: mergeSocialComments(current.comments || [], comments) }));
        };
        window.addEventListener(SPARK_POSTS_ADDED_EVENT, onAdded);
        window.addEventListener(SPARK_COMMENTS_ADDED_EVENT, onComments);
        return () => {
            window.removeEventListener(SPARK_POSTS_ADDED_EVENT, onAdded);
            window.removeEventListener(SPARK_COMMENTS_ADDED_EVENT, onComments);
        };
    }, []);

    // Save Handles to LocalStorage whenever updated
    useEffect(() => {
        if (Object.keys(characterHandles).length > 0) {
            localStorage.setItem('spark_char_handles', JSON.stringify(characterHandles));
        }
    }, [characterHandles]);

    // FIX: Only scroll to bottom if comment count INCREASES, not on initial load
    // This prevents the "jumping" behavior when opening a post
    useEffect(() => {
        if (selectedPost) {
            const currentCount = selectedPost.comments.length;
            if (currentCount > prevCommentCountRef.current) {
                // New comment added: only scroll the internal detail panel.
                // Avoid scrollIntoView(), which can scroll outer containers and shift the whole app layout.
                const detailScroller = detailScrollRef.current;
                if (detailScroller) {
                    detailScroller.scrollTo({
                        top: detailScroller.scrollHeight,
                        behavior: 'smooth'
                    });
                }
            }
            prevCommentCountRef.current = currentCount;
        } else {
            prevCommentCountRef.current = 0; // Reset
        }
    }, [selectedPost?.comments.length]);

    // --- Helpers ---

    const addSubAccount = (charId: string) => {
        const newAcct: SubAccount = {
            id: `sub-${Date.now()}`,
            handle: '新马甲',
            note: '身份备注'
        };
        setCharacterHandles(prev => ({
            ...prev,
            [charId]: [...(prev[charId] || []), newAcct]
        }));
        trackEvent('给角色添加一个马甲');
    };

    const updateSubAccount = (charId: string, acctId: string, field: keyof SubAccount, value: string) => {
        setCharacterHandles(prev => ({
            ...prev,
            [charId]: prev[charId].map(a => a.id === acctId ? { ...a, [field]: value } : a)
        }));
    };

    const deleteSubAccount = async (charId: string, acctId: string) => {
        const acct = (characterHandles[charId] || []).find(a => a.id === acctId);
        const ok = await requestConfirm({
            title: `删除角色马甲「${acct?.handle || ''}」？`,
            message: '删除后会立即从列表移除并保存。',
            confirmText: '删除',
            variant: 'danger',
        });
        if (!ok) return;
        setCharacterHandles(prev => ({
            ...prev,
            [charId]: (prev[charId] || []).filter(a => a.id !== acctId)
        }));
    };

    // 改保留设置：会马上删掉帖子的先确认删几条，不删任何帖子的直接存
    const changeRetention = async (next: SparkRetention) => {
        if (!retention || (next.maxPosts === retention.maxPosts && next.keepDays === retention.keepDays)) return;
        let count: number;
        try {
            // 按库算，不按列表算：列表可能还没读完，少算了就会在下次刷新时不经确认删掉
            count = selectSparkPostsToPrune(await DB.getSocialPosts(), next, Date.now(), socialProfile.name).length;
        } catch {
            addToast('读取帖子失败，设置未更改', 'error');
            return;
        }
        if (count > 0) {
            const ok = await requestConfirm({
                title: `删除 ${count} 条帖子？`,
                message: `改为「最多保留 ${sparkMaxPostsLabel(next.maxPosts)} · 保存 ${next.keepDays ? sparkKeepDaysLabel(next.keepDays) : '不限时'}」后，将立即删除 ${count} 条较早的帖子及其评论，删除后无法恢复。收藏的帖子和你发布的帖子不会删除。`,
                confirmText: '删除',
                variant: 'danger',
            });
            if (!ok) return;
        }
        try {
            saveSparkRetention(next);
            setRetention(next);
            if (!count) return;
            const removed = await pruneSparkPosts(socialProfile.name, next);
            if (removed > 0) {
                addToast(`已删除 ${removed} 条帖子`, 'success');
                trackEvent('按保留设置删除 Spark 帖子', { 条数: sparkPruneCountBucket(removed) });
            }
        } catch {
            addToast('清理帖子失败', 'error');
        }
    };

    const renderRetentionRow = <T extends number>(label: string, options: readonly T[], value: T, labelOf: (option: T) => string, pick: (option: T) => void) => (
        <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 w-14 shrink-0">{label}</span>
            <div className="flex-1 grid grid-cols-4 gap-1">
                {options.map(option => (
                    <button key={option} onClick={() => pick(option)} className={`py-1.5 rounded-lg text-xs font-bold transition-colors ${option === value ? 'bg-[#ff2442] text-white' : 'bg-slate-50 text-slate-500 active:bg-slate-100'}`}>{labelOf(option)}</button>
                ))}
            </div>
        </div>
    );

    const userBgPicker = useImagePicker('Spark 主页背景', async file => {
        // 背景图存二进制：assets 行里只留 blobref 令牌，渲染走 TokenImg。
        // 旧令牌不主动删（同一张图可能被别处引用），交给孤儿 GC。
        const blob = await processImageToBlob(file, { skipCompression: true });
        const ref = await putImageBlob(blob);
        await DB.saveAsset('spark_user_bg', ref);
        setUserBgImage(ref);
        addToast('背景图已更新', 'success');
    });

    const socialAvatarPicker = useCropPicker('Spark 头像', async blob => {
        // 头像同样只存令牌；这里改的是 socialProfile 内存态，
        // 落库在 saveUserProfileChanges（点「保存资料」时整个 JSON 写回）。
        const ref = await putImageBlob(blob);
        setSocialProfile(prev => ({ ...prev, avatar: ref }));
        trackEvent('更换 Spark 头像');
    }, { round: true });

    const saveUserProfileChanges = async () => {
        localStorage.setItem('spark_user_id', userSparkId);
        // Save Profile to DB Assets（avatar 是 blobref 令牌，二进制在 IndexedDB）
        await DB.saveAsset('spark_social_profile', JSON.stringify(socialProfile));
        setIsEditingId(false);
        addToast('主页资料已保存 (仅在 Spark 生效)', 'success');
    };

    const prependPostsToFeed = (newPosts: SocialPost[]) => {
        const next = prependUniqueSocialPosts(feedRef.current, newPosts);
        feedRef.current = next;
        setFeed(next);
        // Only persist the new batch. Re-saving the request's stale feed snapshot
        // could erase comments or user posts that arrived while it was running.
        Promise.all(newPosts.map(p => DB.saveSocialPost(p))).catch(console.error);
    };

    const updatePostInFeed = (postId: string, updater: (post: SocialPost) => SocialPost): SocialPost | undefined => {
        const result = updateSocialPost(feedRef.current, postId, updater);
        if (!result.post) return undefined;
        feedRef.current = result.feed;
        setFeed(result.feed);
        setSelectedPost(current => (current?.id === postId ? result.post! : current));
        DB.saveSocialPost(result.post).catch(console.error);
        return result.post;
    };

    const removePostFromFeed = (postId: string) => {
        const next = feedRef.current.filter(p => p.id !== postId);
        feedRef.current = next;
        setFeed(next);
        setSelectedPost(current => (current?.id === postId ? null : current));
    };

    // --- AI Logic (Updated for Multi-Handle) ---
    const buildGenerationContext = (participants: CharacterProfile[]) =>
        buildSparkContext(participants, userProfile, { socialProfile, characterHandles });

    const buildGenerationMessages = (members: CharacterProfile[], context: string, prompt: string) =>
        buildSparkMessages(members, userProfile, context, prompt);

    const handleRefresh = async () => {
        // 新帖子由 SPARK_POSTS_ADDED_EVENT 并进列表；null = 另一边正在刷新或已取消
        const newPosts = await refreshGen.run('正在获取新动态', gen => refreshSparkFeed({
            apiConfig, characters, userProfile, identity: { socialProfile, characterHandles }, source: 'app',
            signal: gen.signal, onCommit: () => { gen.commit(); },
        }));
        if (newPosts) addToast('首页已刷新', 'success');
    };

    const generateComments = async (post: SocialPost) => {

        if (!post) return;
        const livePost = feedRef.current.find(item => item.id === post.id) || post;
        if (livePost.comments.length > 0) {
            // 已经有评论（如失败后用户自己发了一条），不再自动生成，上次的失败提示一并撤掉
            dismissGeneration(commentsKey(post.id));
            return;
        }
        post = livePost;
        await runGeneration(commentsKey(post.id), '正在生成评论', async gen => {
            if (!apiConfig.apiKey) throw new Error(NO_API);
            const shuffledChars = [...characters].sort(() => 0.5 - Math.random());
            const selectedChars = selectSparkParticipants(post, shuffledChars, characterHandles);
            const context = await buildGenerationContext(selectedChars);
            
            let authorType = "Stranger";
            if (post.authorType === 'user') authorType = "User";
            else if (post.authorType === 'character' && post.authorCharId) {
                const c = characters.find(ch => ch.id === post.authorCharId);
                if (c) authorType = `Character "${c.name}"`;
            } else if (!post.authorType) {
                // Legacy fallback for posts saved before authorType was tracked.
                if (post.authorName === socialProfile.name) authorType = "User";
                else {
                    const c = characters.find(ch => {
                        const handles = characterHandles[ch.id] || [];
                        return handles.some(h => h.handle === post.authorName);
                    });
                    if (c) authorType = `Character "${c.name}"`;
                }
            }

            const prompt = `### 任务: 模拟社交APP评论区
**帖子来源**: "Spark" 社区
**楼主**: "${post.authorName}" (${authorType})
**帖子标题**: "${post.title}"
**帖子正文**:
"""
${post.content || '(楼主没写正文)'}
"""

请基于上面的【标题 + 正文】生成 4-6 条评论，评论要切实回应正文里提到的内容，不要只对着标题空泛地说。混合使用 **选定角色** 和 **随机路人**。
角色评论时，请选择一个符合语境的马甲身份。

### 禁令
- **绝对禁止** 生成 \`author\` 等于或近似 "${socialProfile.name}" (用户) 的评论。
- 路人评论的 \`author\` 必须是全新的网名，绝对不能与上方【角色身份库】中列出的任何马甲网名重合。

### 输出格式 (JSON Array)
[
  { "author": "网名 (Handle) 或 路人昵称", "charId": "角色ID或null", "content": "评论内容..." }
]`;
            const data = await safeFetchJson(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
                body: JSON.stringify({ model: apiConfig.model, messages: buildGenerationMessages(selectedChars, context, prompt), temperature: 0.8 }),
                signal: gen.signal,
            }, 0, 0, { appId: 'social', appName: 'Spark', purpose: '生成帖子评论' });
            const json = safeParseJSON(extractContent(data));
            if (!json.length) throw new Error('模型返回的内容格式有误。请重试。');
            const comments: SocialComment[] = json
                .flatMap((c: any) => {
                    const author = resolveSparkAuthor(c, selectedChars, characters, characterHandles, [socialProfile.name, userProfile.name]);
                    if (!author || typeof c.content !== 'string' || !c.content.trim()) return [];
                    const authorName = author.name;
                    let avatar = `https://api.dicebear.com/7.x/notionists/svg?seed=${authorName}`;
                    const char = author.character;
                    if (char) avatar = char.avatar;
                    return [{
                        id: `cmt-${Math.random()}`,
                        authorName: authorName,
                        authorAvatar: avatar,
                        content: c.content || '...',
                        likes: Math.floor(Math.random() * 100),
                        isCharacter: !!char,
                        authorType: char ? 'character' : 'stranger',
                        authorCharId: char?.id,
                    } as SocialComment];
                });
            if (!comments.length) throw new Error('模型返回的评论身份不匹配，未添加评论。请重试。');
            gen.commit();
            await addSparkComments(post.id, comments);
        });
    };

    // 回应帖子里用户的最后一条评论。评论在发起前已经存下，重试直接再调一次，不重复写入
    const generateRepliesToUser = async (target: SocialPost) => {
        const post = feedRef.current.find(item => item.id === target.id) || target;
        const userContent = post.comments.filter(c => c.authorType === 'user').at(-1)?.content;
        if (!userContent) return;
        const count = await runGeneration(replyKey(post.id), '正在生成回复', async gen => {
            if (!apiConfig.apiKey) throw new Error(NO_API);
            const selectedChars = selectSparkParticipants(post, [...characters].sort(() => 0.5 - Math.random()), characterHandles);
            const context = await buildGenerationContext(selectedChars);

            // Tell the model who actually wrote the post — if it's the user themselves, replies
            // need to make sense as people responding to the user's own note (not strangers).
            let postAuthorInfo = `"${post.authorName}"`;
            if (post.authorType === 'user') postAuthorInfo += ' (用户本人)';
            else if (post.authorType === 'character' && post.authorCharId) {
                const c = characters.find(ch => ch.id === post.authorCharId);
                if (c) postAuthorInfo += ` (角色 ${c.name} 的马甲)`;
            } else if (post.authorName === socialProfile.name) {
                postAuthorInfo += ' (用户本人)';
            }

            const prompt = `### 任务: 回复用户的评论
**帖子楼主**: ${postAuthorInfo}
**帖子标题**: "${post.title}"
**帖子正文**:
"""
${post.content || '(楼主没写正文)'}
"""
**用户 "${socialProfile.name}" 刚在帖子下发的评论**: "${userContent}"
**已有评论对话（最后一条可能就是上述新评论，不要重复回复旧内容）**:
${buildSparkCommentHistory(post)}

请基于楼主帖子的【标题 + 正文】+ 用户的评论上下文，生成 1-3 条对用户这条评论的回复，要扣题，不能脱离正文凭空发挥。
优先由楼主或正在对话的角色回复；只能使用本次角色档案中的身份。

### 禁令
- **绝对禁止** \`author\` 等于或近似 "${socialProfile.name}" (用户自己)。回复必须来自其他人。

### 输出格式 (JSON Array)
[
  { "author": "网名 (Handle)", "charId": "角色ID或null", "content": "回复内容..." }
]`;
            const data = await safeFetchJson(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
                body: JSON.stringify({ model: apiConfig.model, messages: buildGenerationMessages(selectedChars, context, prompt), temperature: 0.8 }),
                signal: gen.signal,
            }, 0, 0, { appId: 'social', appName: 'Spark', purpose: '回复用户评论' });
            const json = safeParseJSON(extractContent(data));
            if (!json.length) throw new Error('模型返回的内容格式有误。请重试。');
            const newReplies: SocialComment[] = json
                .flatMap((c: any) => {
                    const author = resolveSparkAuthor(c, selectedChars, characters, characterHandles, [socialProfile.name, userProfile.name]);
                    if (!author || typeof c.content !== 'string' || !c.content.trim()) return [];
                    const authorName = author.name;
                    let avatar = `https://api.dicebear.com/7.x/notionists/svg?seed=${authorName}`;
                    const char = author.character;
                    if (char) avatar = char.avatar;
                    return [{
                        id: `cmt-reply-${Date.now()}-${Math.random()}`,
                        authorName: authorName,
                        authorAvatar: avatar,
                        content: `回复 @${socialProfile.name}: ${c.content}`,
                        likes: Math.floor(Math.random() * 10),
                        isCharacter: !!char,
                        authorType: char ? 'character' : 'stranger',
                        authorCharId: char?.id,
                    } as SocialComment];
                });
            if (!newReplies.length) throw new Error('模型返回的回复身份不匹配，未添加回复。请重试。');
            gen.commit();
            // 帖子在等待期间被删除时没有可写回的地方
            return await addSparkComments(post.id, newReplies) ? newReplies.length : 0;
        });
        if (count) addToast(`收到 ${count} 条新回复`, 'info');
    };

    // members 是能看到这张卡片的角色。选中即关闭面板，免得连点发出两张
    const handleShare = async (address: { charId: string; groupId?: string }, members: string[]) => {
        const kind = sharing;
        const target = address.groupId ? '群聊' : '私聊';
        setSharing(null);
        try {
            if (kind === 'post' && selectedPost) {
                const content = sparkPostShareText(selectedPost, name => name === socialProfile.name ? `${name} (用户)` : name);
                await DB.saveMessage({ ...address, role: 'user', type: 'social_card', content, metadata: { post: selectedPost } });
                trackEvent('分享帖子到聊天', { 对象: target });
            } else if (kind === 'profile') {
                const share = sparkProfileShare(socialProfile, userSparkId);
                // 早期资料里的头像可能还是整张 base64，消息里只存图片引用
                if (share.avatar?.startsWith('data:')) share.avatar = await migrateDataUrlToRef(share.avatar);
                await DB.saveMessage({ ...address, role: 'user', type: 'social_profile_card', content: sparkProfileShareText(share), metadata: { sparkProfile: share } });
                trackEvent('分享 Spark 主页到聊天', { 对象: target });
            } else return;
            // 主动消息 2.0 的云端快照带着私聊历史和群聊背景，内容变了要重新上传
            for (const char of characters) if (members.includes(char.id)) markAmsgStateDirty({ char, userProfile, groups, realtimeConfig });
            addToast('分享成功', 'success');
        } catch (error) {
            console.error('[Spark] 分享到聊天失败', { kind, target }, error);
            addToast('分享失败', 'error');
        }
    };

    const handleCreatePost = () => {
        if (!newPostContent.trim()) return;
        const post: SocialPost = {
            id: `user-post-${Date.now()}`,
            authorName: socialProfile.name, // Use Local Identity
            authorAvatar: socialProfile.avatar, // Use Local Identity
            title: newPostTitle || '无标题',
            content: newPostContent,
            // Sticker selector stores twemoji codepoints (eg "2728"); convert to the real emoji char
            // so that the feed/detail views render an emoji instead of the raw codepoint text.
            images: [codepointToEmoji(newPostEmoji)],
            likes: 0,
            isCollected: false,
            isLiked: false,
            comments: [],
            timestamp: Date.now(),
            tags: [],
            bgStyle: getRandomStyle().bg,
            authorType: 'user',
        };
        prependPostsToFeed([post]);
        setNewPostContent(''); setNewPostTitle(''); 
        setIsCreateOpen(false); // Close Modal
        setActiveTab('home'); 
        addToast('发布成功', 'success');
    };

    const handleDeletePost = async (postId: string) => {
        const ok = await requestConfirm({
            title: '删除此帖子？',
            message: '帖子及所有评论删除后不可恢复。',
            confirmText: '删除',
            variant: 'danger',
        });
        if (!ok) return;
        // 库里删掉了才从列表拿走；失败只提示这一句，不再进「查看报错」
        try {
            await DB.deleteSocialPost(postId);
        } catch (error) {
            console.warn('[Spark] 删帖失败', error);
            addToast('删除失败，请重试', 'error');
            return;
        }
        removePostFromFeed(postId);
        addToast('帖子已删除', 'success');
        trackEvent('删除一条帖子');
    };
    const handleLike = (e: any, post: SocialPost) => {
        e.stopPropagation();
        updatePostInFeed(post.id, current => ({
            ...current,
            isLiked: !current.isLiked,
            likes: current.isLiked ? current.likes - 1 : current.likes + 1,
        }));
        trackEvent('点赞一条帖子', { action: post.isLiked ? 'unlike' : 'like' });
    };
    
    const handleSendComment = async () => { 
        if (!selectedPost || !commentInput.trim()) return; 
        if (commentsGen.running || replyGen.running) return;

        const userComment: SocialComment = {
                id: `cmt-user-${Date.now()}`,
                authorName: socialProfile.name, // Use Local Identity
                authorAvatar: socialProfile.avatar, // Use Local Identity
                content: commentInput.trim(),
                likes: 0,
                isCharacter: false,
                authorType: 'user' as const,
        };
        const updatedPost = updatePostInFeed(selectedPost.id, current => ({
            ...current,
            comments: mergeSocialComments(current.comments || [], [userComment]),
        }));
        if (!updatedPost) return;
        setCommentInput(''); 
        commentsGen.dismiss();
        await generateRepliesToUser(updatedPost); 
    };

    const handleOpenPost = (post: SocialPost) => {
        const livePost = feedRef.current.find(item => item.id === post.id) || post;
        if (selectedPost && selectedPost.id !== post.id) stopGeneration(commentsKey(selectedPost.id));
        setSelectedPost(livePost);
        generateComments(livePost);
    };

    const handleClosePost = () => {
        // 评论区是打开帖子时自动生成的，关掉帖子就是不看了；用户自己发的评论仍等回复
        commentsGen.stop();
        setSelectedPost(null);
    };

    const handleClearFeed = async () => {
        const ok = await requestConfirm({
            title: '清空全部动态？',
            message: '将永久清空全部推荐流动态，包括你自己发布的笔记和收藏的帖子！',
            confirmText: '确认清空',
            variant: 'danger',
        });
        if (!ok) return;
        // 桌面组件发起的刷新也一起停掉，免得清空后又冒出一批。评论和回复找不到帖子就不写，不用逐个停
        abortSparkRefresh();
        // 库里清空了才清列表、提示成功；失败只提示这一句，不再进「查看报错」
        try {
            await DB.clearSocialPosts();
        } catch (error) {
            console.warn('[Spark] 清空推荐流失败', error);
            addToast('清空失败，请重试', 'error');
            return;
        }
        feedRef.current = [];
        setFeed([]);
        setSelectedPost(null);
        setShowSettings(false);
        addToast('推荐流已清空', 'success');
        trackEvent('清空 Spark 推荐流');
    };

    // --- Renderers ---

    // 1. Feed Item (Glassmorphism)
    const renderFeedItem = (post: SocialPost) => (
        <div key={post.id} onClick={() => handleOpenPost(post)} className="min-w-0 bg-white/70 backdrop-blur-md rounded-2xl overflow-hidden shadow-sm hover:shadow-lg transition-all cursor-pointer active:scale-[0.98] border border-white/50 relative group">
            <div className="aspect-[4/5] short:max-h-[55dvh] w-full flex items-center justify-center relative overflow-hidden" style={{ background: post.bgStyle }}>
                {/* Decorative Overlay for "Premium" look */}
                <div className="absolute inset-0 bg-white/5 backdrop-blur-[1px]"></div>
                <div className="relative z-10 text-6xl drop-shadow-xl filter saturate-150 transform transition-transform group-hover:scale-110 duration-500">{codepointToEmoji(post.images[0])}</div>
                {post.title && (
                    <div className="absolute bottom-0 left-0 w-full p-4 bg-gradient-to-t from-black/50 via-black/20 to-transparent">
                        <h3 className="text-white font-bold text-sm line-clamp-2 drop-shadow-md leading-tight">{post.title}</h3>
                    </div>
                )}
            </div>
            <div className="p-3">
                <div className="flex justify-between items-center gap-2">
                    <div className="flex flex-1 items-center gap-2 min-w-0">
                        <TokenImg value={post.authorAvatar} className="w-5 h-5 rounded-full object-cover shrink-0 ring-1 ring-white/50" />
                        <span className="text-[11px] text-slate-700 truncate font-medium">{post.authorName}</span>
                    </div>
                    <button type="button" aria-label={post.isLiked ? '取消点赞' : '点赞'} onClick={(e) => handleLike(e, post)} className="relative flex shrink-0 items-center gap-1 text-slate-400 group-hover:text-slate-600 transition-colors before:absolute before:-inset-y-3 before:-left-2 before:-right-3 before:content-['']">
                        <Icons.Heart filled={post.isLiked} className="w-4 h-4" />
                        <span className="text-[11px] text-slate-500 font-medium">{post.likes}</span>
                    </button>
                </div>
            </div>
            {/* 触屏常显，只在有鼠标时才悬停浮现：悬停才出现的按钮会让 iOS 把第一次点按当成悬停，帖子要点两次才打开 */}
            <button onClick={(e) => { e.stopPropagation(); void handleDeletePost(post.id); }} className="before:absolute before:content-[''] before:-inset-2 absolute top-2 right-2 z-20 w-6 h-6 bg-black/20 text-white rounded-full flex items-center justify-center text-xs backdrop-blur-md [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 transition-opacity hover:bg-red-500/80">×</button>
        </div>
    );

    // 2. Detail Overlay (Glassmorphism)
    // FIX: Using a fixed container for backdrop to prevent layout gaps.
    // REMOVED 'key={selectedPost.id}' to prevent re-mounting jitter.
    // SEPARATED scrollable container from animation wrapper.
    const renderDetail = () => {
        if (!selectedPost) return null;
        return (
            <div 
                className="absolute inset-0 z-[60] h-full w-full bg-white/90 backdrop-blur-xl flex flex-col"
            >
                {/* 
                   Animation Wrapper. 
                   We want the whole overlay content to slide up. 
                   We ensure this doesn't re-render on state changes like comments.
                */}
                <div className="sully-side-inset flex-1 w-full h-full flex flex-col animate-slide-up relative overflow-hidden">
                    {/* Header —— 自理安全区：--chrome-top 让开刘海和 SullyOS 状态栏（非刘海设备保底 12px） */}
                    <div className="sully-side-bleed short-kb:!hidden flex items-center justify-between px-4 bg-white/60 backdrop-blur-xl border-b border-white/20 shrink-0 relative z-20" style={{ paddingTop: 'max(12px, var(--chrome-top))', paddingBottom: '12px' }}>
                        <BackButton onClick={handleClosePost} className="text-slate-800" />
                        <div className="flex items-center gap-2">
                            <TokenImg value={selectedPost.authorAvatar} className="w-8 h-8 rounded-full object-cover border border-white/50" />
                            <span className="text-sm font-bold text-slate-800">{selectedPost.authorName}</span>
                        </div>
                        <button onClick={() => { setSharing('post'); trackEvent('打开分享帖子面板'); }} className="p-2 -m-2 active:opacity-60"><Icons.Share className="w-6 h-6 text-slate-800 cursor-pointer hover:text-[#ff2442]" /></button>
                    </div>

                    {/* Scrollable Area */}
                    <div ref={detailScrollRef} className="flex-1 overflow-y-auto no-scrollbar pb-24">
                        {/* Main Visual */}
                        <div className="w-full aspect-square short:max-h-[60dvh] flex items-center justify-center text-[8rem] relative overflow-hidden" style={{ background: selectedPost.bgStyle }}>
                            <div className="absolute inset-0 bg-gradient-to-b from-transparent to-black/10"></div>
                            {/* Removed animate-bounce-slow to prevent reflow jitter */}
                            <div className="relative z-10 drop-shadow-2xl filter saturate-125">{codepointToEmoji(selectedPost.images[0])}</div>
                        </div>

                        <div className="p-6 space-y-4">
                            <h1 className="text-2xl font-black text-slate-900 leading-snug tracking-tight">{selectedPost.title}</h1>
                            <p className="text-[15px] text-slate-700 leading-relaxed whitespace-pre-wrap font-light">{selectedPost.content}</p>
                            
                            <div className="flex gap-2 flex-wrap pt-2">
                                {visibleSocialPostTags(selectedPost).map(t => <span key={t} className="text-xs font-bold text-blue-600 bg-blue-50/50 backdrop-blur-sm border border-blue-100 px-2.5 py-1 rounded-full">#{t}</span>)}
                            </div>
                            <div className="text-xs text-slate-500 font-medium border-b border-slate-100/50 pb-6">{new Date(selectedPost.timestamp).toLocaleDateString()}</div>
                        </div>

                        {/* Comments Section */}
                        <div className="px-6 pb-6">
                            <div className="text-sm font-bold text-slate-800 mb-6 flex items-center gap-2">
                                <span>共 {selectedPost.comments.length} 条评论</span>
                            </div>
                            
                            <div className="space-y-6">
                                {selectedPost.comments.length === 0 && !commentsGen.running && !commentsGen.failure && <div className="text-center text-slate-500 text-xs py-10">快来抢沙发...</div>}
                                {selectedPost.comments.map(c => (
                                    <div key={c.id} className="flex gap-3 animate-fade-in group">
                                        <TokenImg value={c.authorAvatar} className="w-9 h-9 rounded-full object-cover shrink-0 border border-slate-100" />
                                        <div className="flex-1">
                                            <div className="flex justify-between items-start">
                                                <span className={`text-xs font-bold ${c.isCharacter ? 'text-slate-800' : 'text-slate-500'}`}>{c.authorName}</span>
                                                <div className="flex items-center gap-1 text-slate-400 cursor-pointer hover:text-[#ff2442]">
                                                    <Icons.Heart filled={false} className="w-3.5 h-3.5" />
                                                    <span className="text-[11px] text-slate-500">{c.likes}</span>
                                                </div>
                                            </div>
                                            <p className="text-[13px] text-slate-700 mt-0.5 leading-normal font-light">{c.content}</p>
                                        </div>
                                    </div>
                                ))}
                                <GenerationStatus generation={commentsGen} onRetry={() => void generateComments(selectedPost)} />
                                <GenerationStatus generation={replyGen} onRetry={() => void generateRepliesToUser(selectedPost)} layout="inline" />
                                <div ref={commentsEndRef} />
                            </div>
                        </div>
                    </div>

                    {/* Bottom Input Bar - Absolute to sit on top of scroll area at bottom */}
                    <div className="absolute bottom-0 left-0 w-full pb-[var(--safe-bottom,0px)] z-30 pointer-events-none">
                         <div className="pointer-events-auto h-16 bg-white/80 backdrop-blur-xl border-t border-white/40 pl-[max(1rem,var(--safe-left,0px))] pr-[max(1rem,var(--safe-right,0px))] flex items-center justify-between gap-4 shadow-[0_-4px_20px_rgba(0,0,0,0.03)]">
                            <div className="flex-1 bg-slate-100/50 rounded-full px-5 py-2.5 flex items-center gap-2 focus-within:bg-white focus-within:ring-1 focus-within:ring-slate-200 transition-all border border-transparent focus-within:border-slate-200">
                                <input 
                                    value={commentInput}
                                    onChange={(e) => setCommentInput(e.target.value)}
                                    onKeyDown={(e) => e.key === 'Enter' && handleSendComment()}
                                    placeholder="说点什么..."
                                    className="bg-transparent text-sm w-full outline-none text-slate-800 placeholder:text-slate-400 disabled:opacity-50"
                                />
                                {commentInput.trim() && <button disabled={commentsGen.running || replyGen.running} onClick={handleSendComment} className="relative before:absolute before:content-[''] before:-inset-y-2.5 before:-inset-x-2 shrink-0 text-[#ff2442] font-bold text-sm animate-fade-in disabled:opacity-40">发送</button>}
                            </div>
                            <div className="flex gap-5 text-slate-600 shrink-0 items-center">
                                <button type="button" aria-label={selectedPost.isLiked ? '取消点赞' : '点赞'} onClick={(e) => handleLike(e, selectedPost)} className="relative flex flex-col items-center gap-0.5 before:absolute before:-inset-x-2 before:inset-y-0 before:content-['']">
                                    <Icons.Heart filled={selectedPost.isLiked} className="w-6 h-6" />
                                    <span className="text-[10px] font-medium">{selectedPost.likes}</span>
                                </button>
                                <button type="button" aria-label={selectedPost.isCollected ? '取消收藏' : '收藏'} onClick={() => { updatePostInFeed(selectedPost.id, current => ({ ...current, isCollected: !current.isCollected })); trackEvent('收藏一条帖子', { action: selectedPost.isCollected ? 'uncollect' : 'collect' }); }} className="relative flex flex-col items-center gap-0.5 before:absolute before:-inset-x-2 before:inset-y-0 before:content-['']">
                                    <Icons.Star filled={selectedPost.isCollected} className="w-6 h-6" />
                                    <span className="text-[10px] font-medium">{selectedPost.isCollected ? '已收藏' : '收藏'}</span>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        );
    };

    return (
        // Main Container with Premium Gradient Background
        <div className="h-full w-full bg-gradient-to-br from-rose-50 via-slate-50 to-teal-50 flex flex-col font-sans relative text-slate-900 overflow-hidden">
            
            {/* --- Modals (Settings, Share) --- */}
            {/* 整个弹窗只用 Modal 自己的一层滚动；「完成」放进 footer，替掉 Modal 默认的「关闭」，只留一个出口 */}
            <Modal isOpen={showSettings} title="管理" onClose={() => setShowSettings(false)} footer={<button onClick={() => void handleClearFeed()} className={MODAL_DANGER_SOFT_BUTTON_CLASS}>清空推荐流</button>}>
                <div className="space-y-6">
                    <div className="space-y-6 px-1">
                        <p className="text-xs text-slate-500 bg-slate-50 p-2 rounded-lg">
                            为角色添加“马甲”。AI 发帖时会根据内容选择合适的身份。
                        </p>
                        {/* 分组筛选（没建分组时不渲染） */}
                        <CharacterGroupFilterBar characters={characters} groups={characterGroups} value={identityGroupId} onChange={setIdentityGroupId} className="!mt-3 -mx-1 px-1" />
                        {filterCharactersByGroup(characters, characterGroups, identityGroupId).map(c => (
                            <div key={c.id} className="space-y-3 pb-4 border-b border-slate-50">
                                <div className="flex items-center gap-2">
                                    <TokenImg value={c.avatar} className="w-6 h-6 rounded-full object-cover" />
                                    <span className="text-sm font-bold text-slate-700">{c.name}</span>
                                    <button onClick={() => addSubAccount(c.id)} className="relative before:absolute before:content-[''] before:-inset-y-1.5 before:inset-x-0 ml-auto text-xs bg-[#ff2442] text-white px-2 py-1 rounded-full shadow-sm active:scale-95 transition-transform">+ 添加马甲</button>
                                </div>
                                
                                <div className="space-y-2 pl-4 border-l-2 border-slate-100">
                                    {(characterHandles[c.id] || []).map((acct) => (
                                        <div key={acct.id} className="bg-white p-3 rounded-xl border border-slate-100 shadow-sm space-y-2 relative group">
                                            <div className="flex gap-2">
                                                <div className="flex-1">
                                                    <label className="text-xs text-slate-500 uppercase font-bold">网名</label>
                                                    <input 
                                                        value={acct.handle} 
                                                        onChange={(e) => updateSubAccount(c.id, acct.id, 'handle', e.target.value)} 
                                                        className="w-full text-sm font-bold text-slate-800 border-b border-dashed border-slate-200 focus:border-[#ff2442] outline-none py-1" 
                                                    />
                                                </div>
                                                <button 
                                                    onClick={() => void deleteSubAccount(c.id, acct.id)}
                                                    className="relative before:absolute before:content-[''] before:inset-y-0 before:-left-2 before:-right-4 text-slate-500 hover:text-red-400 p-1"
                                                    title="删除"
                                                >
                                                    ×
                                                </button>
                                            </div>
                                            <div>
                                                <label className="text-xs text-slate-500 uppercase font-bold">备注</label>
                                                <input 
                                                    value={acct.note} 
                                                    onChange={(e) => updateSubAccount(c.id, acct.id, 'note', e.target.value)} 
                                                    placeholder="例如: 吐槽号 / 认真模式"
                                                    className="w-full text-xs text-slate-500 bg-slate-50 rounded px-2 py-1 focus:bg-white transition-colors outline-none" 
                                                />
                                            </div>
                                        </div>
                                    ))}
                                    {(characterHandles[c.id]?.length || 0) === 0 && (
                                        <div className="text-xs text-red-600 italic flex items-center gap-1"><Warning size={12} weight="bold" /> 请至少保留一个身份</div>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                    {retention && (
                        <div className="space-y-2 pt-3 border-t border-slate-100">
                            <div className="text-sm font-bold text-slate-700">帖子保留</div>
                            {renderRetentionRow('最多保留', SPARK_MAX_POSTS_OPTIONS, retention.maxPosts, sparkMaxPostsLabel, maxPosts => void changeRetention({ ...retention, maxPosts }))}
                            {renderRetentionRow('保存时长', SPARK_KEEP_DAYS_OPTIONS, retention.keepDays, sparkKeepDaysLabel, keepDays => void changeRetention({ ...retention, keepDays }))}
                            <p className="text-xs leading-relaxed text-slate-500">每次刷新后清理较早的帖子，满足任一条件即清理。收藏的帖子和你发布的帖子不会清理，也不计入条数。</p>
                        </div>
                    )}
                </div>
            </Modal>

            <Modal isOpen={!!sharing} title={sharing === 'profile' ? '分享主页' : '分享帖子'} onClose={() => setSharing(null)}>
                {/* 分组筛选（没建分组时不渲染） */}
                <CharacterGroupFilterBar characters={characters} groups={characterGroups} value={shareGroupId} onChange={setShareGroupId} className="mb-1 px-2" />
                <div className="grid grid-cols-4 gap-4 p-2">
                    {filterCharactersByGroup(characters, characterGroups, shareGroupId).map(c => (
                        <button key={c.id} onClick={() => handleShare({ charId: c.id }, [c.id])} className="flex flex-col items-center gap-2 group">
                            <TokenImg value={c.avatar} className="w-12 h-12 rounded-full object-cover border border-slate-100 group-active:scale-90 transition-transform" />
                            <span className="text-[10px] text-slate-600 truncate w-full text-center">{c.name}</span>
                        </button>
                    ))}
                </div>
                {groups.length > 0 && (<>
                    <h4 className="mt-3 px-2 text-xs font-bold text-slate-500">群聊</h4>
                    <div className="grid grid-cols-4 gap-4 p-2">
                        {groups.map(g => (
                            <button key={g.id} onClick={() => handleShare({ charId: 'user', groupId: g.id }, g.members)} className="flex flex-col items-center gap-2 group">
                                <span className="block w-12 h-12 rounded-2xl overflow-hidden border border-slate-100 group-active:scale-90 transition-transform"><GroupAvatar group={g} characters={characters} /></span>
                                <span className="text-[10px] text-slate-600 truncate w-full text-center">{g.name}</span>
                            </button>
                        ))}
                    </div>
                </>)}
            </Modal>

            {/* --- Create Post Modal (Full Screen Overlay) --- */}
            {isCreateOpen && (
                <div className="sully-side-inset absolute inset-0 z-50 bg-white flex flex-col short-kb:!block short-kb:!overflow-y-auto animate-slide-up">
                    {/* Create Header —— 自理安全区：外层扛 chrome-top + 背景，内层保持 h-14 内容栏（同主栏，避开 border-box 吃 padding） */}
                    <div className="sully-side-bleed sticky short-kb:!static top-0 z-20 bg-white border-b border-slate-50" style={{ paddingTop: 'var(--chrome-top)' }}>
                        <div className="h-14 flex items-center justify-between px-4">
                            <button onClick={() => setIsCreateOpen(false)} className="relative before:absolute before:content-[''] before:-inset-1.5 text-slate-600 text-sm font-bold px-2 py-1">取消</button>
                            <span className="text-sm font-bold text-slate-800">发布笔记</span>
                            <button
                                onClick={handleCreatePost}
                                disabled={!newPostContent.trim()}
                                className={`px-4 py-1.5 rounded-full text-xs font-bold text-white transition-all ${newPostContent.trim() ? 'bg-[#ff2442] shadow-md shadow-red-200' : 'bg-slate-200 text-slate-400'}`}
                            >
                                发布
                            </button>
                        </div>
                    </div>

                    {/* Create Content */}
                    <div className="flex-1 overflow-y-auto no-scrollbar p-6">
                        <input 
                            value={newPostTitle} 
                            onChange={e => setNewPostTitle(e.target.value)} 
                            placeholder="填写标题会有更多赞哦~" 
                            className="text-xl font-black placeholder:text-slate-300 outline-none mb-4 w-full" 
                        />
                        <textarea 
                            value={newPostContent} 
                            onChange={e => setNewPostContent(e.target.value)} 
                            placeholder="分享你此刻的想法..." 
                            className="w-full h-auto min-h-[200px] resize-none outline-none text-base leading-relaxed placeholder:text-slate-300 font-medium" 
                        />
                        
                        {/* Sticker Selector - Flowing after text */}
                        <div className="mt-4 pt-4 border-t border-slate-50">
                            <p className="text-xs font-bold text-slate-500 uppercase mb-2">添加心情贴纸</p>
                            <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar">
                                {STICKER_OPTIONS.map(sticker => (
                                    <button
                                        key={sticker.code}
                                        onClick={() => setNewPostEmoji(sticker.code)}
                                        className={`w-12 h-12 rounded-xl border flex items-center justify-center transition-all shrink-0 ${newPostEmoji === sticker.code ? 'border-[#ff2442] bg-red-50' : 'border-slate-100'}`}
                                    >
                                        <img src={twemojiUrl(sticker.code)} alt={sticker.label} className="w-7 h-7" />
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* --- Main Feed View --- */}
            <div className={`flex-col h-full ${selectedPost || isCreateOpen ? 'hidden' : 'flex'}`}>
                
                {/* Top Nav - Glass —— 自理安全区：外层扛 chrome-top + 背景（无固定高度，padding 正常撑开到刘海/灵动岛下），
                    内层保持 h-11 内容栏、文字居中。不能把 paddingTop 直接加到 h-11 上：border-box 会把 padding 吃进
                    固定高度，content-box 塌成 0，文字被挤到白条下沿、跨在白/渐变交界上被劈开。sticky 必须留在外层。 */}
                <div className="sully-side-bleed short-kb:!hidden sticky top-0 z-30 bg-white/60 backdrop-blur-xl border-b border-white/20" style={{ paddingTop: 'var(--chrome-top)' }}>
                    <div className="h-11 flex items-center justify-between px-4">
                        <BackButton onClick={closeApp} className="text-slate-800" />
                        <div className="flex gap-6 text-base font-bold text-slate-300">
                            <button className={`${activeTab === 'home' ? 'text-slate-800 scale-110 border-b-2 border-[#ff2442] pb-1' : 'hover:text-slate-500'} transition-all`} onClick={() => { setActiveTab('home'); trackEvent('切换 Spark 主标签', { tab: 'home' }); }}>发现</button>
                            <button className={`${activeTab === 'me' ? 'text-slate-800 scale-110 border-b-2 border-[#ff2442] pb-1' : 'hover:text-slate-500'} transition-all`} onClick={() => { setActiveTab('me'); trackEvent('切换 Spark 主标签', { tab: 'me' }); }}>我的</button>
                        </div>
                        <button onClick={() => { setShowSettings(true); trackEvent('打开身份管理面板'); }} className="relative before:absolute before:content-[''] before:-inset-2.5 text-slate-800 font-bold text-sm">管理</button>
                    </div>
                </div>

                {/* Content Area */}
                <div className="flex-1 overflow-y-auto no-scrollbar">
                    
                    {activeTab === 'home' && (
                        <div className="p-2 min-h-full">
                            {/* Refresh Button - Above Posts */}
                            <div className="flex items-center justify-center py-3">
                                {isRefreshing || refreshGen.failure ? (
                                    // 桌面组件自动刷新时没有 refreshGen，也能在这里停
                                    <GenerationStatus layout="inline" className="w-full max-w-sm" onRetry={handleRefresh}
                                        generation={{ ...refreshGen, running: isRefreshing, label: '正在获取新动态', canStop: refreshGen.running ? refreshGen.canStop : true, stop: refreshGen.running ? refreshGen.stop : abortSparkRefresh }} />
                                ) : (
                                    <button onClick={handleRefresh} className="px-6 py-2 bg-white/80 backdrop-blur-md rounded-full text-xs font-bold text-slate-500 shadow-sm border border-white hover:text-[#ff2442] active:scale-95 transition-all">
                                        点击刷新推荐流
                                    </button>
                                )}
                            </div>
                            {/* 完整卡片占一个网格单元，避免多栏分片与 backdrop-filter/裁切组合丢失作者栏。 */}
                            <div className="grid grid-cols-2 items-start gap-x-2 gap-y-3 pb-24">
                                {feed.map(post => renderFeedItem(post))}
                            </div>
                        </div>
                    )}

                    {activeTab === 'me' && (
                        <div className="min-h-full bg-white/80 backdrop-blur-xl animate-fade-in">
                            {/* Profile Header (Enhanced) */}
                            <div className="relative group">
                                <div className="h-40 w-full overflow-hidden bg-slate-200 relative cursor-pointer" onClick={userBgPicker.open}>
                                    {userBgImage ? (
                                        <TokenImg value={userBgImage} className="w-full h-full object-cover" />
                                    ) : (
                                        <TokenImg value={userProfile.avatar} className="w-full h-full object-cover blur-2xl opacity-60 scale-125" />
                                    )}
                                    <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                        <span className="text-white text-xs font-bold bg-black/30 px-3 py-1 rounded-full backdrop-blur-md">更换背景</span>
                                    </div>
                                </div>
                                
                                <div className="px-6 relative -mt-12 flex justify-between items-end">
                                    {/* Social Avatar - Clickable to change */}
                                    <div className="w-24 h-24 rounded-full p-1 bg-white/90 backdrop-blur-md shadow-lg relative group cursor-pointer" onClick={socialAvatarPicker.open}>
                                        <TokenImg value={socialProfile.avatar} className="w-full h-full rounded-full object-cover" />
                                        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/20 rounded-full">
                                            <span className="text-white text-[10px] font-bold">更换</span>
                                        </div>
                                    </div>

                                    <div className="flex gap-2 mb-2">
                                        <button onClick={() => { setIsEditingId(!isEditingId); if(isEditingId) saveUserProfileChanges(); }} className="px-4 py-1.5 rounded-full border border-slate-200/60 bg-white/50 backdrop-blur-sm text-xs font-bold text-slate-600 hover:bg-white transition-colors">
                                            {isEditingId ? '保存资料' : '编辑资料'}
                                        </button>
                                        {/* 编辑中的内容还没保存，先不提供分享 */}
                                        {!isEditingId && <button aria-label="分享主页" onClick={() => { setSharing('profile'); trackEvent('打开分享 Spark 主页面板'); }} className="relative before:absolute before:-inset-1.5 before:content-[''] p-1.5 rounded-full border border-slate-200/60 bg-white/50 backdrop-blur-sm text-slate-600 hover:bg-white transition-colors"><Icons.Share className="w-4 h-4" /></button>}
                                    </div>
                                </div>
                            </div>
                            
                            <div className="px-6 pt-4 pb-6">
                                {isEditingId ? (
                                    <input 
                                        value={socialProfile.name} 
                                        onChange={e => setSocialProfile({...socialProfile, name: e.target.value})}
                                        className="text-2xl font-black text-slate-800 bg-slate-100/50 px-2 rounded outline-none border-b border-dashed border-slate-300 w-full mb-1"
                                    />
                                ) : (
                                    <h2 className="text-2xl font-black text-slate-800">{socialProfile.name}</h2>
                                )}

                                <div className="flex items-center gap-2 mt-1">
                                    <span className="text-xs text-slate-500">Spark 号：</span>
                                    {isEditingId ? (
                                        <input 
                                            value={userSparkId} 
                                            onChange={e => setUserSparkId(e.target.value)} 
                                            className="text-xs font-mono text-slate-600 bg-slate-100 px-1 rounded outline-none border-b border-primary w-24"
                                        />
                                    ) : (
                                        <span className="text-xs text-slate-500 font-mono">{userSparkId}</span>
                                    )}
                                </div>
                                
                                {isEditingId ? (
                                    <textarea 
                                        value={socialProfile.bio} 
                                        onChange={e => setSocialProfile({...socialProfile, bio: e.target.value})}
                                        className="w-full mt-3 text-sm text-slate-600 bg-slate-50 p-2 rounded-lg outline-none resize-none border border-slate-200 focus:border-primary/50"
                                        rows={3}
                                        placeholder="填写你的个人简介..."
                                    />
                                ) : (
                                    socialProfile.bio?.trim()
                                        ? <p className="text-sm text-slate-600 mt-3 leading-relaxed font-light">{socialProfile.bio}</p>
                                        : <p className="text-sm text-slate-400 mt-3">暂无简介</p>
                                )}

                                <div className="flex gap-6 mt-5 bg-white/40 p-4 rounded-2xl border border-white/50 shadow-sm">
                                    {SPARK_PROFILE_STATS.map(([key, label, fallback]) => (
                                        <div key={key} className="text-center">
                                            {isEditingId ? (
                                                <input
                                                    value={socialProfile[key] ?? ''}
                                                    onChange={e => setSocialProfile({ ...socialProfile, [key]: e.target.value })}
                                                    placeholder={fallback}
                                                    aria-label={label}
                                                    maxLength={12}
                                                    className="block w-16 text-center font-bold text-slate-800 placeholder:text-slate-300 bg-slate-100/50 rounded outline-none border-b border-dashed border-slate-300"
                                                />
                                            ) : (
                                                <span className="block font-bold text-slate-800">{socialProfile[key]?.trim() || fallback}</span>
                                            )}
                                            <span className="text-[11px] text-slate-500">{label}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Sticky Tabs */}
                            <div className="sticky top-0 bg-white/90 backdrop-blur-md z-10 border-b border-slate-100 flex">
                                <button onClick={() => { setProfileTab('notes'); trackEvent('切换个人主页子标签', { tab: 'notes' }); }} className={`flex-1 py-3 text-sm font-bold transition-colors ${profileTab === 'notes' ? 'text-slate-900 border-b-2 border-[#ff2442]' : 'text-slate-400'}`}>笔记</button>
                                <button onClick={() => { setProfileTab('collects'); trackEvent('切换个人主页子标签', { tab: 'collects' }); }} className={`flex-1 py-3 text-sm font-bold transition-colors ${profileTab === 'collects' ? 'text-slate-900 border-b-2 border-[#ff2442]' : 'text-slate-400'}`}>收藏</button>
                            </div>

                            <div className="p-2 min-h-[300px] bg-slate-50/50 pb-24">
                                <div className="columns-2 gap-2 space-y-2">
                                    {feed.filter(p => profileTab === 'notes' ? (p.authorType === 'user' || (!p.authorType && p.authorName === socialProfile.name)) : p.isCollected).map(post => (
                                        <div key={post.id} onClick={() => handleOpenPost(post)} className="break-inside-avoid bg-white rounded-xl overflow-hidden shadow-sm border border-slate-100 cursor-pointer">
                                            <div className="aspect-[4/5] short:max-h-[55dvh] w-full flex items-center justify-center text-4xl" style={{ background: post.bgStyle }}>{codepointToEmoji(post.images[0])}</div>
                                            <div className="p-3">
                                                <h4 className="text-xs font-bold text-slate-800 line-clamp-2 leading-tight">{post.title}</h4>
                                                <div className="flex justify-between items-center mt-2">
                                                    <div className="flex items-center gap-1"><TokenImg value={post.authorAvatar} className="w-3 h-3 rounded-full" /><span className="text-[10px] text-slate-500 truncate w-14">{post.authorName}</span></div>
                                                    <div className="flex items-center gap-0.5 text-slate-400"><Icons.Heart filled={post.isLiked} className="w-3 h-3" /><span className="text-[10px] text-slate-500">{post.likes}</span></div>
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                                {feed.filter(p => profileTab === 'notes' ? (p.authorType === 'user' || (!p.authorType && p.authorName === socialProfile.name)) : p.isCollected).length === 0 && (
                                    <div className="flex flex-col items-center justify-center py-20 text-slate-400 gap-2">
                                        <Package size={48} className="text-slate-300" />
                                        <span className="text-xs">空空如也</span>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                {/* Bottom Navigation - Floating Glass Island (Only shown when not creating) */}
                <div className="absolute bottom-6 short-kb:hidden left-1/2 -translate-x-1/2 w-[90%] h-16 bg-white/80 backdrop-blur-2xl rounded-full shadow-[0_8px_32px_rgba(0,0,0,0.12)] border border-white/50 flex items-center justify-around z-40">
                    <button onClick={() => { setActiveTab('home'); trackEvent('切换 Spark 主标签', { tab: 'home' }); }} className={`text-sm font-medium flex flex-col items-center justify-center gap-0.5 transition-all w-12 h-12 rounded-full ${activeTab === 'home' ? 'text-slate-900 bg-white shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}>
                        <House size={24} weight={activeTab === 'home' ? 'fill' : 'regular'} />
                    </button>
                    <button onClick={() => { setIsCreateOpen(true); trackEvent('打开发布笔记面板'); }} className="w-12 h-12 bg-[#ff2442] text-white rounded-full flex items-center justify-center shadow-lg shadow-red-200 active:scale-95 transition-transform text-2xl font-light -mt-6 border-4 border-white/50">+</button>
                    <button onClick={() => { setActiveTab('me'); trackEvent('切换 Spark 主标签', { tab: 'me' }); }} className={`text-sm font-medium flex flex-col items-center justify-center gap-0.5 transition-all w-12 h-12 rounded-full ${activeTab === 'me' ? 'text-slate-900 bg-white shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}>
                        <User size={24} />
                    </button>
                </div>
            </div>

            {selectedPost && renderDetail()}
            {userBgPicker.input}
            {socialAvatarPicker.element}
            {confirmDialog}
        </div>
    );
};

export default SocialApp;
import { useAppShortcut } from '../utils/appShortcutLaunch';
import { AppID as ShortcutAppID } from '../types';
