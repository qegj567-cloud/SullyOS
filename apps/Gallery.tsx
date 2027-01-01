
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { taskMaxTokens } from '../utils/outputLimit';
import { useOS } from '../context/OSContext';
import { DB } from '../utils/db';
import { GalleryImage, CharacterProfile } from '../types';
import { resolveRefToDataUrl } from '../utils/blobRef';
import { readAssistantMessage, splitInlineThinking } from '../utils/assistantThinking';
import { safeFetchJson } from '../utils/safeApi';
import { useGeneration } from '../hooks/useGeneration';
import GenerationStatus from '../components/os/GenerationStatus';
import ConfirmDialog from '../components/os/ConfirmDialog';
import BackButton from '../components/os/BackButton';
import TokenImg from '../components/os/TokenImg';
import { trackEvent } from '../utils/analytics';
import { ImageStage } from '../components/os/ImageViewer';
import { DownloadSimple, Star } from '@phosphor-icons/react';
import {
    CONTENT_FAVORITES_CHANGED_EVENT,
    getContentFavoriteById,
    makeImageContentFavoriteId,
    removeContentFavoriteById,
    saveGalleryImageContentFavorite,
} from '../utils/contentFavorites';
import { favoriteFailureText } from '../utils/favoritesIndex';

const getCharGradient = (name: string): string => {
    const gradients = [
        'linear-gradient(to bottom right, #fb7185, #ec4899)',
        'linear-gradient(to bottom right, #a78bfa, #8b5cf6)',
        'linear-gradient(to bottom right, #60a5fa, #6366f1)',
        'linear-gradient(to bottom right, #22d3ee, #14b8a6)',
        'linear-gradient(to bottom right, #34d399, #22c55e)',
        'linear-gradient(to bottom right, #fbbf24, #f97316)',
        'linear-gradient(to bottom right, #f87171, #f43f5e)',
        'linear-gradient(to bottom right, #e879f9, #ec4899)',
    ];
    let hash = 0;
    for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
    return gradients[Math.abs(hash) % gradients.length];
};

function AlbumCover({ char, count }: { char: CharacterProfile; count: number }) {
    const [loaded, setLoaded] = useState(false);
    return (
        <div className="w-full relative rounded-3xl shadow-md overflow-hidden border border-white/60 bg-white" style={{ paddingBottom: '100%' }}>
            {!loaded && (
                <div style={{ backgroundImage: getCharGradient(char.name) }} className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <span className="text-white/60 text-5xl font-bold select-none drop-shadow-md">{char.name.charAt(0)}</span>
                </div>
            )}
            {char.avatar && (
                <TokenImg
                    value={char.avatar}
                    alt={char.name}
                    className={`absolute inset-0 w-full h-full object-cover group-hover:scale-105 ${loaded ? 'opacity-100' : 'opacity-0'}`}
                    loading="lazy"
                    decoding="async"
                    onLoad={() => setLoaded(true)}
                    onError={() => setLoaded(false)}
                />
            )}
            <div className="absolute bottom-0 left-0 right-0 px-3 pb-2.5 pt-6 bg-gradient-to-t from-black/60 to-transparent flex items-end justify-between">
                <span className="text-white text-sm font-bold drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]">{char.name}</span>
                {count > 0 && <span className="text-white/90 text-[10px] font-mono bg-black/40 backdrop-blur-sm px-2 py-0.5 rounded-full">{count}</span>}
            </div>
        </div>
    );
}

const Gallery: React.FC = () => {
    const { closeApp, characters, apiConfig, addToast } = useOS();
    const [view, setView] = useState<'albums' | 'grid' | 'detail'>('albums');
    const [activeCharId, setActiveCharId] = useState<string | null>(null);
    useAppShortcut(ShortcutAppID.Gallery, intent => {
        if (activeCharId !== intent.characterId) setImages([]);
        setSelectedImage(null); setActiveCharId(intent.characterId || null);
        setView(intent.characterId ? 'grid' : 'albums');
    });
    const [images, setImages] = useState<GalleryImage[]>([]);
    const [selectedImage, setSelectedImage] = useState<GalleryImage | null>(null);
    // 点评期间可以翻到别的照片，进行中的状态按照片记
    // 每张照片各自点评；离开相册再回来仍显示点评中，完成后重新读这个角色的照片
    const reviewGen = useGeneration(`gallery:review:${selectedImage?.id}`, {
        onSettled: outcome => {
            if (outcome !== 'done' || !activeCharId || !selectedImage) return;
            const id = selectedImage.id;
            void DB.getGalleryImages(activeCharId).then(list => {
                const fresh = list.find(img => img.id === id);
                if (fresh) applyReview(id, { review: fresh.review, reviewTimestamp: fresh.reviewTimestamp });
            }).catch(error => console.warn('[Gallery] 点评后重读照片失败', error));
        },
    });
    // 只更新点评：照片的其他字段以等待期间的最新值为准
    const applyReview = (id: string, review: Pick<GalleryImage, 'review' | 'reviewTimestamp'>) => {
        setSelectedImage(prev => prev?.id === id ? { ...prev, ...review } : prev);
        setImages(prev => prev.map(img => img.id === id ? { ...img, ...review } : img));
    };
    const [showChatContext, setShowChatContext] = useState(false);
    const [imageFavorited, setImageFavorited] = useState(false);

    // Long-press delete state
    const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [confirmDialog, setConfirmDialog] = useState<{ isOpen: boolean; title: string; message: string; variant: 'danger' | 'warning' | 'info'; confirmText: string; onConfirm: () => void; } | null>(null);

    // Album image counts
    const [albumCounts, setAlbumCounts] = useState<Record<string, number>>({});

    useEffect(() => {
        // Load image counts for all characters
        const loadCounts = async () => {
            const counts: Record<string, number> = {};
            for (const char of characters) {
                const imgs = await DB.getGalleryImages(char.id);
                counts[char.id] = imgs.length;
            }
            setAlbumCounts(counts);
        };
        if (view === 'albums') loadCounts();
    }, [characters, view]);

    useEffect(() => {
        if (activeCharId) {
            DB.getGalleryImages(activeCharId).then(imgs => {
                setImages(imgs.sort((a, b) => b.timestamp - a.timestamp));
            });
        }
    }, [activeCharId]);

    const handleCharClick = (id: string) => {
        setActiveCharId(id);
        setView('grid');
        trackEvent('打开角色相册');
    };

    const handleImageClick = (img: GalleryImage) => {
        setShowChatContext(false);
        setSelectedImage(img);
        setView('detail');
    };

    useEffect(() => {
        // 连续翻页时，上一张较晚读到的结果不能盖住当前这张
        let current = true;
        const refresh = async () => {
            try {
                const favorite = selectedImage && await getContentFavoriteById(makeImageContentFavoriteId(selectedImage.url));
                if (current) setImageFavorited(!!favorite);
            } catch (error) { console.warn('[Gallery] 收藏状态未刷新', error); }
        };
        setImageFavorited(false);
        void refresh();
        window.addEventListener(CONTENT_FAVORITES_CHANGED_EVENT, refresh);
        return () => { current = false; window.removeEventListener(CONTENT_FAVORITES_CHANGED_EVENT, refresh); };
    }, [selectedImage?.id]);

    const handleToggleImageFavorite = async () => {
        if (!selectedImage) return;
        const favoriteId = makeImageContentFavoriteId(selectedImage.url);
        try {
            // 星标由收藏变更事件刷新，这里不直接改：写完时可能已经翻到别的照片
            if (imageFavorited) {
                await removeContentFavoriteById(favoriteId);
                addToast('已取消收藏图片', 'info');
                return;
            }
            const charName = characters.find(character => character.id === selectedImage.charId)?.name || '未知角色';
            await saveGalleryImageContentFavorite(selectedImage, charName);
            addToast('已收藏图片（仅保存引用）', 'success');
            trackEvent('收藏相册图片');
        } catch (error) {
            console.warn('[Gallery] favorite image failed', error);
            addToast(favoriteFailureText(error, imageFavorited ? '取消收藏' : '收藏'), 'error');
        }
    };

    const handleBack = () => {
        if (view === 'grid') { setView('albums'); setActiveCharId(null); }
        else closeApp();
    };

    // Long-press handlers for album deletion
    const handleAlbumPressStart = useCallback((charId: string) => {
        longPressTimer.current = setTimeout(() => {
            const char = characters.find(c => c.id === charId);
            setConfirmDialog({
                isOpen: true,
                title: '删除相册',
                message: `确定要删除「${char?.name || ''}」的所有照片吗？此操作无法撤销。`,
                variant: 'danger',
                confirmText: '删除',
                onConfirm: async () => {
                    const imgs = await DB.getGalleryImages(charId);
                    for (const img of imgs) {
                        await DB.deleteGalleryImage(img.id);
                    }
                    setAlbumCounts(prev => ({ ...prev, [charId]: 0 }));
                    addToast('相册已清空', 'success');
                    trackEvent('清空一个角色的相册');
                    setConfirmDialog(null);
                }
            });
        }, 600);
    }, [characters, addToast]);

    const handleAlbumPressEnd = useCallback(() => {
        if (longPressTimer.current) {
            clearTimeout(longPressTimer.current);
            longPressTimer.current = null;
        }
    }, []);

    // Delete single image
    const handleDeleteImage = async () => {
        if (!selectedImage) return;
        setConfirmDialog({
            isOpen: true,
            title: '删除照片',
            message: '确定要删除此照片吗？',
            variant: 'danger',
            confirmText: '删除',
            onConfirm: async () => {
                await DB.deleteGalleryImage(selectedImage.id);
                setImages(prev => prev.filter(img => img.id !== selectedImage.id));
                setView('grid');
                setSelectedImage(null);
                addToast('照片已删除', 'success');
                trackEvent('删除一张照片');
                setConfirmDialog(null);
            }
        });
    };

    const handleReview = async () => {
        if (!selectedImage || !activeCharId) return;

        const char = characters.find(c => c.id === activeCharId);
        if (!char) return;

        trackEvent('让角色点评这张照片');
        const review = await reviewGen.run('正在看照片', async gen => {
            if (!apiConfig.apiKey) throw new Error('尚未配置 API。请在设置中填写后重试。');
            // Build context-aware prompt
            const chatContextStr = selectedImage.chatContext?.length
                ? `\n\nContext: This photo was shared during a conversation. Here's what was being discussed:\n${selectedImage.chatContext.join('\n')}\n\nIMPORTANT: Your comment should feel natural given the conversation context above. Do NOT say things that contradict or are completely unrelated to what was being talked about.`
                : '';

            const dateStr = selectedImage.savedDate
                ? `\nThis photo is from ${selectedImage.savedDate}.`
                : '';

            const systemContent = `You are ${char.name}. ${char.systemPrompt || 'You are a helpful assistant.'}
Task: The user sent you a photo. Comment on it briefly (1-3 sentences) based on your personality.${dateStr}${chatContextStr}
Style: Casual, conversational, strictly NO AI-assistant tone. React as if you received this on a chat app.
CRITICAL: Stay in character. If there's conversation context, your comment should naturally fit that context. Don't say anything that would be bizarre given what you two were just talking about.`;

            const photoUrl = await resolveRefToDataUrl(selectedImage.url);
            if (!photoUrl) throw new Error('未找到此照片的原图。');
            const payload = {
                model: apiConfig.model,
                messages: [
                    { role: 'system', content: systemContent },
                    {
                        role: 'user',
                        content: [
                            { type: 'text', text: "Look at this photo I sent you." },
                            {
                                type: 'image_url',
                                image_url: {
                                    url: photoUrl
                                }
                            }
                        ]
                    }
                ],
                max_tokens: taskMaxTokens(apiConfig, 8000),
                temperature: 0.7,
                stream: false
            };

            const data = await safeFetchJson(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${apiConfig.apiKey}`
                },
                body: JSON.stringify(payload),
                signal: gen.signal,
            }, 0, 0, { appId: 'gallery', appName: '相册', charId: char.id, charName: char.name, purpose: '照片看图点评' });
            const choice = data.choices?.[0];

            if (choice?.finish_reason === 'content_filter') {
                throw new Error('模型拒绝点评此照片，图片可能包含敏感内容。');
            }

            const reviewText = [readAssistantMessage(choice?.message).content, choice?.text, readAssistantMessage(choice?.delta).content]
                .filter((part): part is string => typeof part === 'string')
                .map(part => splitInlineThinking(part).content.trim())
                .find(Boolean);
            if (!reviewText) throw new Error('模型未返回点评正文，请更换模型后重新生成。');

            gen.commit();
            await DB.updateGalleryImageReview(selectedImage.id, reviewText);
            return { review: reviewText, reviewTimestamp: Date.now() };
        });
        if (review) applyReview(selectedImage.id, review);
    };

    // --- Sub-Components ---

    const renderAlbums = () => (
        <div className="grid grid-cols-2 gap-5 p-5 animate-fade-in">
            {characters.map(char => {
                const count = albumCounts[char.id] || 0;
                return (
                    <button
                        key={char.id}
                        onClick={() => handleCharClick(char.id)}
                        onTouchStart={() => handleAlbumPressStart(char.id)}
                        onTouchEnd={handleAlbumPressEnd}
                        onTouchCancel={handleAlbumPressEnd}
                        onMouseDown={() => handleAlbumPressStart(char.id)}
                        onMouseUp={handleAlbumPressEnd}
                        onMouseLeave={handleAlbumPressEnd}
                        className="flex flex-col gap-2.5 group active:scale-95 transition-all"
                    >
                        <AlbumCover key={char.avatar} char={char} count={count} />
                    </button>
                );
            })}
            {characters.length === 0 && <div className="col-span-2 text-center text-slate-400 py-16 text-xs">暂无角色相册</div>}
        </div>
    );

    const renderGrid = () => (
        <div className="flex-1 overflow-y-auto p-1.5 animate-fade-in">
            {images.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-slate-300 gap-3 py-20">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1} stroke="currentColor" className="w-14 h-14 opacity-40"><path strokeLinecap="round" strokeLinejoin="round" d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H3.75A1.5 1.5 0 0 0 2.25 6v12a1.5 1.5 0 0 0 1.5 1.5Zm10.5-11.25h.008v.008h-.008V8.25Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z" /></svg>
                    <span className="text-sm">暂无照片</span>
                </div>
            ) : (
                <div className="grid grid-cols-3 gap-1">
                    {images.map(img => (
                        <div key={img.id} onClick={() => handleImageClick(img)} className="aspect-square bg-slate-100 relative cursor-pointer overflow-hidden rounded-sm">
                            {/* 相册图存的是 blobref 令牌（见 utils/blobRef.ts），TokenImg 会解析成 objectURL；
                                旧的 base64 / http 图原样透传，两种都显示得出来 */}
                            <TokenImg value={img.url} className="w-full h-full object-cover hover:scale-105 transition-transform duration-300" loading="lazy" />
                            {img.review && <div className="absolute top-1.5 right-1.5 w-2 h-2 bg-primary rounded-full ring-2 ring-white shadow-sm"></div>}
                            {img.savedDate && <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/50 to-transparent px-1.5 pb-1 pt-3"><span className="text-[10px] text-white/80 font-mono">{img.savedDate}</span></div>}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );

    const renderDetail = () => {
        if (!selectedImage) return null;
        const at = images.findIndex(img => img.id === selectedImage.id);
        const album = at < 0 ? [selectedImage] : images;
        return <ImageStage images={album.map(img => ({ sources: [img.url], name: '相册照片' }))} index={Math.max(0, at)} onIndexChange={next => handleImageClick(album[next])}>{view => (
        <div className="sully-side-bleed flex flex-col h-full bg-black relative animate-fade-in">
            {/* Header */}
            <div className="absolute top-0 left-0 w-full p-4 flex justify-between items-start z-50 pointer-events-none" data-statusbar-tone="light" style={{ paddingTop: 'max(1rem, var(--chrome-top))' }}>
                <BackButton onClick={() => setView('grid')} variant="solid" className="pointer-events-auto" />
                <div className="flex items-center gap-2 pointer-events-auto">
                    <button onClick={() => void handleToggleImageFavorite()} className={`relative before:absolute before:-inset-1 before:content-[''] text-white backdrop-blur-md p-2 rounded-full active:scale-95 transition-transform border border-white/10 ${imageFavorited ? 'bg-amber-500/80' : 'bg-black/40 hover:bg-black/60'}`} aria-label={imageFavorited ? '取消收藏图片' : '收藏图片'}>
                        <Star size={20} weight={imageFavorited ? 'fill' : 'regular'} />
                    </button>
                    <button onClick={() => void view.save()} disabled={view.saving} className="relative before:absolute before:-inset-1 before:content-[''] text-white bg-black/40 backdrop-blur-md p-2 rounded-full active:scale-95 transition-transform hover:bg-black/60 border border-white/10 disabled:opacity-50" aria-label="保存图片">
                        <DownloadSimple size={20} />
                    </button>
                    <button onClick={handleDeleteImage} className="relative before:absolute before:-inset-1 before:content-[''] text-white bg-black/40 backdrop-blur-md p-2 rounded-full active:scale-95 transition-transform hover:bg-red-600/60 border border-white/10">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" /></svg>
                    </button>
                </div>
            </div>

            {/* Date badge */}
            <div className="absolute left-1/2 -translate-x-1/2 z-50 flex flex-col items-center gap-2 pointer-events-none" style={{ top: 'max(4rem, calc(var(--chrome-top) + 0.5rem))' }}>
                {selectedImage.savedDate && <span className="text-[11px] text-white/80 bg-black/40 backdrop-blur-sm px-3 py-1 rounded-full font-mono">{selectedImage.savedDate}</span>}
                {view.saveError && <p role="alert" className="whitespace-nowrap text-xs text-red-300 bg-black/70 px-3 py-1.5 rounded-full">保存失败，请重试</p>}
            </div>

            {/* Main Image */}
            <div className="flex-1 min-h-0 w-full flex bg-black relative overflow-hidden">{view.stage}</div>

            {/* Review & Context Section */}
            <div className="sully-side-bleed flex flex-col shrink-0 min-h-0 max-h-[60%] bg-[#161616] border-t border-white/10 z-40 pb-safe">
                {selectedImage.review ? (
                    <div className="flex flex-col min-h-0 p-4 animate-slide-up">
                        <div role="region" aria-label="照片点评" tabIndex={0} className="flex items-start gap-3 min-h-0 overflow-y-auto overscroll-contain touch-pan-y">
                            <TokenImg value={characters.find(c => c.id === activeCharId)?.avatar} className="w-9 h-9 rounded-full border border-white/20 object-cover shadow-sm" />
                            <div className="flex-1 min-w-0 [overflow-wrap:anywhere]">
                                <div className="text-xs font-bold text-white/70 mb-1.5 uppercase tracking-wide">{characters.find(c => c.id === activeCharId)?.name} 的点评</div>
                                <p className="text-[15px] text-white/90 leading-relaxed font-light select-text whitespace-pre-wrap">"{selectedImage.review}"</p>
                            </div>
                        </div>
                        <div className="shrink-0 flex justify-between items-center border-t border-white/5 pt-1 mt-2">
                            {selectedImage.chatContext && selectedImage.chatContext.length > 0 && (
                                <button onClick={() => setShowChatContext(!showChatContext)} className="relative before:absolute before:-inset-x-1 before:-inset-y-1.5 before:content-[''] text-xs text-white/70 hover:text-white/90 transition-colors flex items-center gap-1 px-2 py-1">
                                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-3 h-3"><path strokeLinecap="round" strokeLinejoin="round" d="M8.625 12a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H8.25m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H12m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 0 1-2.555-.337A5.972 5.972 0 0 1 5.41 20.97a5.969 5.969 0 0 1-.474-.065 4.48 4.48 0 0 0 .978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25Z" /></svg>
                                    {showChatContext ? '收起对话' : '当时的对话'}
                                </button>
                            )}
                            {!reviewGen.running && <button
                                onClick={() => {
                                    if (selectedImage.review) {
                                        setConfirmDialog({
                                            isOpen: true,
                                            title: '重新生成照片点评？',
                                            message: '当前的照片点评将被新的生成内容覆盖。',
                                            variant: 'warning',
                                            confirmText: '重新生成',
                                            onConfirm: () => {
                                                setConfirmDialog(null);
                                                void handleReview();
                                            },
                                        });
                                        return;
                                    }
                                    void handleReview();
                                }}
                                className="min-h-10 text-xs text-white/70 hover:text-primary transition-colors flex items-center gap-1 px-2 py-1 ml-auto"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-3 h-3"><path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" /></svg>
                                重新生成
                            </button>}
                        </div>
                        <GenerationStatus generation={reviewGen} onRetry={handleReview} layout="inline" tone="dark" className="shrink-0 mt-2" />
                        {/* Chat context expandable */}
                        {showChatContext && selectedImage.chatContext && (
                            <div className="mt-2 shrink-0 bg-white/5 rounded-xl p-3 space-y-1.5 max-h-[min(7rem,15dvh)] overflow-y-auto overscroll-contain [overflow-wrap:anywhere]">
                                <div className="text-[11px] text-white/60 uppercase tracking-wider mb-2 font-bold">拍照时的对话记录</div>
                                {selectedImage.chatContext.map((line, i) => (
                                    <div key={i} className="text-xs text-white/70 leading-relaxed">{line}</div>
                                ))}
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="min-h-0 overflow-y-auto overscroll-contain p-5 flex flex-col items-center gap-3">
                        {reviewGen.running || reviewGen.failure
                            ? <GenerationStatus generation={reviewGen} onRetry={handleReview} layout="inline" tone="dark" className="w-full max-w-sm" />
                            : <button
                            onClick={handleReview}
                            className="bg-white text-black px-6 py-3 rounded-full text-sm font-bold shadow-[0_0_20px_rgba(255,255,255,0.15)] active:scale-95 transition-transform flex items-center gap-2 hover:bg-slate-200"
                        >
                            让 TA 点评照片
                        </button>}
                        {selectedImage.chatContext && selectedImage.chatContext.length > 0 && (
                            <button onClick={() => setShowChatContext(!showChatContext)} className="relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] text-xs text-white/70 hover:text-white/90 transition-colors">
                                {showChatContext ? '收起对话记录' : '查看当时的对话'}
                            </button>
                        )}
                        {showChatContext && selectedImage.chatContext && (
                            <div className="w-full bg-white/5 rounded-xl p-3 space-y-1.5 max-h-40 overflow-y-auto">
                                <div className="text-[11px] text-white/60 uppercase tracking-wider mb-2 font-bold">拍照时的对话记录</div>
                                {selectedImage.chatContext.map((line, i) => (
                                    <div key={i} className="text-xs text-white/70 leading-relaxed">{line}</div>
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
        )}</ImageStage>;
    };

    return (
        <div className="h-full w-full bg-slate-50 flex flex-col font-light relative">
            <ConfirmDialog isOpen={!!confirmDialog} title={confirmDialog?.title || ''} message={confirmDialog?.message || ''} variant={confirmDialog?.variant} confirmText={confirmDialog?.confirmText} onConfirm={confirmDialog?.onConfirm || (() => setConfirmDialog(null))} onCancel={() => setConfirmDialog(null)} />

            {/* Header */}
            {view !== 'detail' && (
                <div className="sully-side-bleed bg-white/80 backdrop-blur-xl border-b border-slate-100/60 shrink-0 z-10 sticky top-0" style={{ paddingTop: 'var(--chrome-top)' }}>
                    <div className="h-16 flex items-center px-4">
                        <BackButton onClick={handleBack} className="text-slate-600" />
                        <h1 className="text-lg font-semibold text-slate-800 ml-2 tracking-tight">
                            {view === 'albums' ? '相册' : characters.find(c => c.id === activeCharId)?.name || '相册'}
                        </h1>
                        {view === 'grid' && <span className="text-xs text-slate-400 ml-2 font-mono">{images.length}</span>}
                    </div>
                </div>
            )}

            {view === 'albums' && <div className="flex-1 overflow-y-auto min-h-0">{renderAlbums()}</div>}
            {view === 'grid' && renderGrid()}
            {view === 'detail' && renderDetail()}
        </div>
    );
};

export default Gallery;
import { useAppShortcut } from '../utils/appShortcutLaunch';
import { AppID as ShortcutAppID } from '../types';
