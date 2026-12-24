
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useOS } from '../context/OSContext';
import { NovelBook, NovelProtagonist, CharacterProfile } from '../types';
import Modal, { MODAL_SECONDARY_BUTTON_CLASS } from '../components/os/Modal';
import BackButton from '../components/os/BackButton';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import { processImage } from '../utils/file';
import { NOVEL_THEMES, analyzeWriterPersonaSimple, parsePersonaMarkdown } from '../utils/novelUtils';
import NovelWriter, { PersonaSections } from '../components/novel/NovelWriter';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL } from '../components/character/CharacterGroupFilter';
import { Robot, MaskHappy, PenNib, Books, FolderOpen, PencilSimple } from '@phosphor-icons/react';
import { trackEvent } from '../utils/analytics';
import TokenImg from '../components/os/TokenImg';

const NovelApp: React.FC = () => {
    const { closeApp, novels, addNovel, updateNovel, deleteNovel, characters, updateCharacter, apiConfig, addToast, userProfile, worldbooks, characterGroups } = useOS();
    
    // Navigation State
    const [view, setView] = useState<'shelf' | 'create' | 'write' | 'settings' | 'library'>('shelf');
    const [activeBookId, setActiveBookId] = useState<string | null>(null);
    const activeBook = novels.find(book => book.id === activeBookId);
    const [settingsOrigin, setSettingsOrigin] = useState<'shelf' | 'write'>('shelf');
    const [activeTheme, setActiveTheme] = useState(NOVEL_THEMES[0]);
    const [saving, setSaving] = useState(false);
    const [processingCover, setProcessingCover] = useState(false);
    // 切换快捷入口、取消表单或重选封面后，丢弃上一张图片的异步结果。
    const formRevision = useRef(0);

    // Create / Settings Form
    const [tempTitle, setTempTitle] = useState('');
    const [tempSubtitle, setTempSubtitle] = useState('');
    const [tempSummary, setTempSummary] = useState('');
    const [tempWorld, setTempWorld] = useState('');
    const [selectedCollaborators, setSelectedCollaborators] = useState<Set<string>>(new Set());
    const [collabGroupId, setCollabGroupId] = useState(GROUP_FILTER_ALL); // 共创者选择的分组筛选
    const [tempProtagonists, setTempProtagonists] = useState<NovelProtagonist[]>([]);
    
    // Cover Image State
    const [coverInputUrl, setCoverInputUrl] = useState('');
    const [tempCoverImage, setTempCoverImage] = useState('');
    const fileInputRef = useRef<HTMLInputElement>(null);
    
    // Protagonist Modal State
    const [editingProtagonist, setEditingProtagonist] = useState<NovelProtagonist | null>(null);
    const [isProtagonistModalOpen, setIsProtagonistModalOpen] = useState(false);
    
    // Protagonist Import State
    const [isProtoImportOpen, setIsProtoImportOpen] = useState(false);
    const [importTab, setImportTab] = useState<'system' | 'history'>('system');

    // Worldbook Import Modal State
    const [isWorldbookModalOpen, setIsWorldbookModalOpen] = useState(false);

    // Persona View Modal State
    const [showPersonaModal, setShowPersonaModal] = useState(false);
    const [libraryPersonaChar, setLibraryPersonaChar] = useState<CharacterProfile | null>(null);
    const [libraryGroupId, setLibraryGroupId] = useState(GROUP_FILTER_ALL); // 角色库的分组筛选
    const [isEditingPersona, setIsEditingPersona] = useState(false);
    const [personaDraft, setPersonaDraft] = useState('');

    // 弹窗展示期间角色可能被 updateCharacter 更新（如保存档案后），始终从 characters 取最新数据
    const libraryChar = useMemo(() => libraryPersonaChar ? (characters.find(c => c.id === libraryPersonaChar.id) || libraryPersonaChar) : null, [libraryPersonaChar, characters]);

    const closePersonaModal = () => { setShowPersonaModal(false); setIsEditingPersona(false); };

    const startEditPersona = () => {
        if (!libraryChar) return;
        setPersonaDraft(libraryChar.writerPersona || analyzeWriterPersonaSimple(libraryChar));
        setIsEditingPersona(true);
    };

    const savePersonaDraft = () => {
        if (!libraryChar) return;
        if (!personaDraft.trim()) { addToast('档案内容不能为空', 'error'); return; }
        updateCharacter(libraryChar.id, { writerPersona: personaDraft.trim(), writerPersonaGeneratedAt: Date.now() });
        setIsEditingPersona(false);
        addToast('创作档案已保存', 'success');
        trackEvent('保存角色创作档案');
    };

    // Dialog
    const { requestConfirm, confirmDialog } = useConfirmDialog();

    // Writer State (Lifted slightly for init)
    const [targetCharId, setTargetCharId] = useState<string | null>(null);
    useAppShortcut(ShortcutAppID.Novel, intent => {
        resetTempState();
        setShowPersonaModal(false); setIsEditingPersona(false);
        if (intent.entryId === 'library') {
            const target = characters.find(c => c.id === intent.characterId);
            setView('library'); setLibraryPersonaChar(target || null); setShowPersonaModal(!!target);
        } else if (intent.entryId === 'create') setView('create');
        else {
            const target = novels.find(book => book.id === intent.resourceId);
            setActiveBookId(target?.id ?? null); setTargetCharId(null); setView(target ? 'write' : 'shelf');
            if (intent.resourceId && !target) addToast('此书稿已不存在，请重新设置槽位', 'error');
        }
    });

    // Helpers
    const getTheme = (styleId: string) => NOVEL_THEMES.find(t => t.id === styleId) || NOVEL_THEMES[0];

    const collaborators = useMemo(() => {
        if (!activeBook) return [];
        return characters.filter(c => activeBook.collaboratorIds.includes(c.id));
    }, [activeBook, characters]);

    const historyProtagonists = useMemo(() => {
        const all: NovelProtagonist[] = [];
        const seen = new Set<string>();
        novels.forEach(n => {
            n.protagonists.forEach(p => {
                const key = `${p.name}-${p.role}`;
                if (!seen.has(key)) { seen.add(key); all.push(p); }
            });
        });
        return all;
    }, [novels]);

    useEffect(() => {
        if (!collaborators.some(c => c.id === targetCharId)) {
            setTargetCharId(collaborators[0]?.id ?? null);
        }
    }, [collaborators, targetCharId]);

    // --- CRUD ---

    const handleEditBookSettings = (book: NovelBook, origin: 'shelf' | 'write') => {
        resetTempState();
        setSettingsOrigin(origin);
        setActiveBookId(book.id);
        setTempTitle(book.title);
        setTempSubtitle(book.subtitle || '');
        setTempSummary(book.summary || '');
        setTempWorld(book.worldSetting || '');
        setActiveTheme(getTheme(book.coverStyle));
        const cover = book.coverImage || '';
        setTempCoverImage(cover);
        setCoverInputUrl(/^https?:\/\//i.test(cover) ? cover : '');
        setSelectedCollaborators(new Set(book.collaboratorIds));
        setTempProtagonists(book.protagonists);
        setView('settings');
        trackEvent('打开小说设定页');
    };

    const handleSaveBook = async () => {
        if (saving || processingCover) return;
        if (!tempTitle.trim()) { addToast('请输入标题', 'error'); return; }
        const settings = {
            title: tempTitle.trim(), subtitle: tempSubtitle, summary: tempSummary,
            worldSetting: tempWorld, coverStyle: activeTheme.id, coverImage: coverInputUrl.trim() || tempCoverImage,
            collaboratorIds: Array.from(selectedCollaborators), protagonists: tempProtagonists,
        };
        const revision = formRevision.current;
        setSaving(true);
        try {
            if (view === 'create') {
                const now = Date.now();
                const id = `novel-${now}`;
                await addNovel({ ...settings, id, segments: [], createdAt: now, lastActiveAt: now });
                trackEvent('新建一本书稿');
                if (revision !== formRevision.current) return;
                setActiveBookId(id);
                setTargetCharId(null);
                setView('write');
            } else {
                if (!activeBook) throw new Error('书稿已不存在');
                await updateNovel(activeBook.id, settings);
                if (revision !== formRevision.current) return;
                setView(settingsOrigin);
                addToast('设定已更新', 'success');
            }
            resetTempState();
        } catch (error) {
            console.warn('[Novel] 书稿保存失败', error);
            if (revision === formRevision.current) {
                setSaving(false);
                addToast('书稿保存失败，请重试', 'error');
            }
        }
    };

    const resetTempState = () => {
        formRevision.current++;
        setSaving(false); setProcessingCover(false); setActiveTheme(NOVEL_THEMES[0]);
        setIsProtagonistModalOpen(false); setIsProtoImportOpen(false); setIsWorldbookModalOpen(false);
        setCollabGroupId(GROUP_FILTER_ALL);
        setTempTitle(''); setTempSubtitle(''); setTempSummary(''); setTempWorld(''); setSelectedCollaborators(new Set()); setTempProtagonists([]); setTempCoverImage(''); setCoverInputUrl('');
    };

    const handleDeleteBook = async (id: string) => {
        const confirmed = await requestConfirm({
            title: '删除此书稿？',
            message: '删除后无法恢复。',
            confirmText: '删除',
            variant: 'danger',
        });
        if (!confirmed) return;
        deleteNovel(id);
        if (activeBook?.id === id) setView('shelf');
        addToast('已删除', 'success');
        trackEvent('删除一本书稿');
    };

    // --- Cover Image Logic ---
    const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            e.target.value = '';
            const revision = ++formRevision.current;
            setProcessingCover(true);
            try {
                const base64 = await processImage(file, { maxWidth: 800, quality: 0.8 });
                if (revision !== formRevision.current) return;
                setCoverInputUrl('');
                setTempCoverImage(base64);
                trackEvent('上传书稿封面图');
            } catch (error) {
                console.warn('[Novel] 封面图处理失败', error);
                if (revision === formRevision.current) addToast('图片处理失败', 'error');
            } finally {
                if (revision === formRevision.current) setProcessingCover(false);
            }
        }
    };

    const handleCoverUrlBlur = () => { if (coverInputUrl) setTempCoverImage(coverInputUrl); };

    // --- Protagonist Management ---
    const openProtagonistEdit = (p?: NovelProtagonist) => {
        setEditingProtagonist(p || { id: `proto-${Date.now()}`, name: '', role: '主角', description: '' });
        setIsProtagonistModalOpen(true);
    };

    const saveProtagonist = () => {
        if (!editingProtagonist || !editingProtagonist.name.trim()) { addToast('角色名不能为空', 'error'); return; }
        setTempProtagonists(prev => {
            const exists = prev.find(p => p.id === editingProtagonist.id);
            return exists ? prev.map(p => p.id === editingProtagonist.id ? editingProtagonist : p) : [...prev, editingProtagonist];
        });
        setIsProtagonistModalOpen(false);
        setEditingProtagonist(null);
        trackEvent('保存一个剧中人');
    };

    const handleImportProtagonist = (p: {name: string, role?: string, description: string}) => {
        const newP: NovelProtagonist = { id: `proto-${Date.now()}-${Math.random()}`, name: p.name, role: p.role || '主角', description: p.description || '' };
        setTempProtagonists(prev => [...prev, newP]);
        setIsProtoImportOpen(false);
        addToast(`已导入角色: ${p.name}`, 'success');
        trackEvent('导入一个剧中人', { source: importTab });
    };

    const importWorldbook = (wb: any) => {
        const textToAppend = `\n\n【${wb.title}】\n${wb.content}`;
        setTempWorld(prev => (prev + textToAppend).trim());
        setIsWorldbookModalOpen(false);
        addToast(`已导入设定: ${wb.title}`, 'success');
        trackEvent('导入一条世界书设定');
    };

    const ProtagonistCard = ({ p, onDelete, onClick }: { p: NovelProtagonist, onDelete?: () => void, onClick?: () => void }) => (
        <div onClick={onClick} className="bg-white p-3 rounded-xl border border-slate-200 shadow-sm relative group cursor-pointer hover:border-slate-400 transition-colors">
            <div className="font-bold text-slate-800 text-sm flex justify-between pr-4"><span>{p.name}</span><span className="text-[11px] bg-slate-100 px-1.5 rounded text-slate-500 font-normal">{p.role}</span></div>
            <div className="text-xs text-slate-500 mt-1 line-clamp-2">{p.description || "暂无描述"}</div>
            {onDelete && <button onClick={(e) => { e.stopPropagation(); onDelete(); }} aria-label="删除" className="before:absolute before:-top-2.5 before:-right-2.5 before:-left-1 before:-bottom-1 before:content-[''] absolute top-1 right-1 w-5 h-5 flex items-center justify-center text-slate-500 hover:text-red-500 transition-colors">×</button>}
        </div>
    );

    // --- Renderers ---

    // 4. Character Library View
    if (view === 'library') {
        return (
            <div className="h-full w-full bg-slate-50 flex flex-col font-sans">
                <div className="sully-side-bleed bg-white/80 backdrop-blur-md border-b border-slate-200 shrink-0 sticky top-0 z-20" style={{ paddingTop: 'var(--chrome-top)' }}>
                    <div className="flex items-center px-6 py-3">
                    <div className="flex justify-between items-center w-full">
                        <BackButton onClick={() => setView('shelf')} className="text-slate-600" />
                        <span className="font-bold text-slate-800 text-lg tracking-wide">角色库</span>
                        <div className="w-8"></div>
                    </div>
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto p-6 space-y-8 no-scrollbar">
                    <section>
                        <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-4 flex items-center gap-2"><Robot size={14} /> 系统角色 (AI Collaborators)</h3>
                        {/* 分组筛选（没建分组时不渲染） */}
                        <CharacterGroupFilterBar characters={characters} groups={characterGroups} value={libraryGroupId} onChange={setLibraryGroupId} className="mb-4" />
                        <div className="grid grid-cols-2 gap-4">
                            {filterCharactersByGroup(characters, characterGroups, libraryGroupId).map(c => (
                                <div key={c.id} onClick={() => { setLibraryPersonaChar(c); setShowPersonaModal(true); }} className="bg-white p-4 rounded-2xl shadow-sm border border-slate-100 flex flex-col items-center gap-3 cursor-pointer hover:shadow-md transition-all active:scale-95">
                                    <TokenImg value={c.avatar} className="w-16 h-16 rounded-full object-cover border-2 border-slate-50" />
                                    <div className="text-center"><div className="font-bold text-slate-700 text-sm">{c.name}</div><div className="text-[11px] text-slate-500 mt-1 px-2 py-0.5 bg-slate-50 rounded-full">共创者</div></div>
                                </div>
                            ))}
                        </div>
                    </section>
                    <section>
                        <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-4 flex items-center gap-2"><MaskHappy size={14} /> 历史剧中人 (From History)</h3>
                        {historyProtagonists.length === 0 ? <div className="text-center py-8 text-slate-500 text-xs">暂无历史角色数据</div> : <div className="grid grid-cols-1 gap-3">{historyProtagonists.map((p, idx) => (<div key={idx} className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm"><div className="flex justify-between items-start mb-2"><span className="font-bold text-slate-800">{p.name}</span><span className="text-[11px] bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded border border-indigo-100">{p.role}</span></div><p className="text-xs text-slate-500 leading-relaxed line-clamp-3">{p.description || "暂无描述"}</p></div>))}</div>}
                    </section>
                </div>

                <Modal isOpen={showPersonaModal} title={libraryChar?.name || '角色风格'} onClose={closePersonaModal} footer={
                    isEditingPersona ? (<>
                        <button onClick={() => setIsEditingPersona(false)} className={`${MODAL_SECONDARY_BUTTON_CLASS} flex-1`}>取消</button>
                        <button onClick={savePersonaDraft} className="flex-1 py-3 bg-slate-800 text-white font-bold rounded-2xl active:scale-95 transition-transform">保存</button>
                    </>) : (
                        <button onClick={startEditPersona} className="w-full py-3 bg-indigo-50 text-indigo-600 font-bold rounded-2xl active:scale-95 transition-transform">编辑档案</button>
                    )
                }>
                    <div className="max-h-[60vh] overflow-y-auto space-y-4 p-1">
                        {libraryChar ? (
                            isEditingPersona ? (
                                <div className="space-y-2">
                                    <textarea value={personaDraft} onChange={e => setPersonaDraft(e.target.value)} className="w-full h-64 bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm leading-relaxed resize-none outline-none focus:border-slate-400 font-mono" />
                                    <button onClick={() => { setPersonaDraft(analyzeWriterPersonaSimple(libraryChar)); trackEvent('重置创作档案为自动分析'); }} className="min-h-[40px] text-xs text-slate-500 underline">重置为自动分析</button>
                                </div>
                            ) : (
                                (() => {
                                    const rawPersona = libraryChar.writerPersona || analyzeWriterPersonaSimple(libraryChar);
                                    const sections = parsePersonaMarkdown(rawPersona);
                                    // 手写的档案可能没有「标题: 内容」结构，拆不出分区时照原文显示
                                    return sections.length > 0
                                        ? <div className="space-y-3"><PersonaSections sections={sections} /></div>
                                        : <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 text-sm leading-relaxed text-slate-700 whitespace-pre-wrap">{rawPersona}</div>;
                                })()
                            )
                        ) : null}
                    </div>
                </Modal>
            </div>
        );
    }

    // 1. Shelf View
    if (view === 'shelf') {
        return (
            <div className="h-full w-full bg-slate-50 flex flex-col font-sans relative">
                {confirmDialog}
                <div className="sully-side-bleed bg-white/80 backdrop-blur-md z-20 shrink-0 border-b border-slate-100" style={{ paddingTop: 'var(--chrome-top)' }}>
                    <div className="flex items-center justify-between px-6 py-3">
                    <BackButton onClick={closeApp} className="text-slate-600" />
                    <span className="font-black text-2xl text-slate-800 tracking-tight">我的手稿</span>
                    <div className="flex gap-2">
                        <button onClick={() => { setView('library'); trackEvent('打开角色库'); }} className="w-10 h-10 bg-white text-slate-600 border border-slate-200 rounded-full flex items-center justify-center shadow-sm active:scale-95 transition-transform hover:bg-slate-50"><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z" /></svg></button>
                        <button onClick={() => { setView('create'); resetTempState(); trackEvent('打开新建书稿页'); }} className="w-10 h-10 bg-slate-900 text-white rounded-full flex items-center justify-center shadow-lg active:scale-95 transition-transform hover:bg-black"><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg></button>
                    </div>
                    </div>
                </div>
                {/* 行高按内容定：自动行高在总高超过一屏时会缩到卡片的最小高度，把卡片底部的按钮裁掉 */}
                <div className="p-6 grid grid-cols-2 auto-rows-max gap-5 overflow-y-auto pb-24">
                    {novels.map(book => {
                        const style = getTheme(book.coverStyle);
                        const wordCount = book.segments.reduce((acc, seg) => acc + (seg.type === 'story' ? seg.content.length : 0), 0);
                        const bgStyle = book.coverImage ? { backgroundImage: `url(${book.coverImage})`, backgroundSize: 'cover', backgroundPosition: 'center' } : {};
                        return (
                            <div key={book.id} onClick={() => { setActiveBookId(book.id); setTargetCharId(null); setView('write'); trackEvent('打开书稿写作页'); }} className="group relative aspect-auto min-h-[14rem] bg-white rounded-2xl shadow-sm hover:shadow-xl transition-all duration-300 overflow-hidden border border-slate-100 cursor-pointer flex flex-col">
                                <div className={`h-28 shrink-0 ${style.bg} relative p-4 flex flex-col justify-end`} style={bgStyle}>
                                    <div className={`absolute inset-0 ${book.coverImage ? 'bg-black/30' : ''}`}></div>
                                    <div className="relative z-10"><h3 className={`font-bold text-lg leading-tight line-clamp-2 ${book.coverImage ? 'text-white drop-shadow-md' : style.text}`}>{book.title}</h3>{book.subtitle && <p className={`text-[11px] font-bold opacity-80 uppercase tracking-wide truncate ${book.coverImage ? 'text-white' : style.text}`}>{book.subtitle}</p>}</div>
                                </div>
                                <div className="p-4 flex-1 flex flex-col justify-between">
                                    <p className="text-xs text-slate-500 line-clamp-3 leading-relaxed mb-3">{book.summary || '暂无简介...'}</p>
                                    <div className="flex items-center justify-between pt-3 border-t border-slate-50"><div className="flex -space-x-2">{characters.filter(c => book.collaboratorIds.includes(c.id)).map(c => (<TokenImg key={c.id} value={c.avatar} className="w-6 h-6 rounded-full border-2 border-white object-cover" />))}</div><span className="text-[11px] text-slate-500 font-mono bg-slate-50 px-2 py-0.5 rounded-full">{(wordCount/1000).toFixed(1)}k 字</span></div>
                                </div>
                                <button onClick={e => { e.stopPropagation(); handleEditBookSettings(book, 'shelf'); }} className="flex items-center justify-center gap-1.5 py-3 border-t border-slate-100 text-xs font-bold text-slate-600 hover:bg-slate-50">
                                    <PencilSimple size={14} /> 编辑设定
                                </button>
                                <button onClick={(e) => { e.stopPropagation(); handleDeleteBook(book.id); }} aria-label="删除" className="before:absolute before:-inset-2 before:content-[''] absolute top-2 right-2 w-6 h-6 flex items-center justify-center text-xs text-slate-500 hover:text-red-500 transition-colors bg-white/70 backdrop-blur rounded-full">×</button>
                            </div>
                        );
                    })}
                    {novels.length === 0 && <div className="col-span-2 flex flex-col items-center justify-center h-64 gap-3"><PenNib size={48} className="text-slate-300" /><span className="text-sm text-slate-500">暂无书稿</span><span className="text-xs text-slate-500">和角色轮流执笔，一起写一本小说</span></div>}
                </div>
            </div>
        );
    }

    // 从正文进入设定时保留写作页，未发送的输入和正在进行的续写不会被重置。
    const showWriter = view === 'write' || (view === 'settings' && settingsOrigin === 'write');
    return <>
        {showWriter && activeBook && (
            <div className="h-full w-full px-0" hidden={view !== 'write'}>
                <NovelWriter
                    key={activeBook.id}
                    activeBook={activeBook}
                    updateNovel={updateNovel}
                    characters={characters}
                    userProfile={userProfile}
                    apiConfig={apiConfig}
                    onBack={() => setView('shelf')}
                    updateCharacter={updateCharacter}
                    collaborators={collaborators}
                    targetCharId={targetCharId}
                    setTargetCharId={setTargetCharId}
                    onOpenSettings={() => handleEditBookSettings(activeBook, 'write')}
                />
            </div>
        )}
        {(view === 'create' || view === 'settings') && (
            <div className="h-full w-full bg-slate-50 flex flex-col font-sans relative">
                <div className="sully-side-bleed short-kb:hidden bg-white border-b border-slate-200 shrink-0 sticky top-0 z-20" style={{ paddingTop: 'var(--chrome-top)' }}>
                    <div className="h-16 flex items-center justify-between px-4">
                    <button disabled={saving} onClick={() => { resetTempState(); setView(view === 'create' ? 'shelf' : settingsOrigin); }} className="min-h-[40px] -ml-2 px-2 text-slate-500 text-sm">取消</button>
                    <span className="font-bold text-slate-800">{view === 'create' ? '新建书稿' : '小说设定'}</span>
                    <button disabled={saving || processingCover} onClick={handleSaveBook} className="bg-slate-800 text-white px-4 py-1.5 rounded-full text-xs font-bold shadow-md active:scale-95 transition-transform disabled:opacity-50">{saving ? '保存中' : processingCover ? '处理封面中' : '保存'}</button>
                    </div>
                </div>
                <fieldset disabled={saving} className="min-h-0 min-w-0 flex-1 overflow-y-auto p-6 space-y-8 pb-20 disabled:pointer-events-none">
                    <section className="space-y-4">
                        <input value={tempTitle} onChange={e => setTempTitle(e.target.value)} placeholder="书名" className="w-full text-2xl font-bold bg-transparent border-b border-slate-200 py-2 outline-none focus:border-slate-800 font-serif" />
                        <input value={tempSubtitle} onChange={e => setTempSubtitle(e.target.value)} placeholder="卷名/副标题" className="w-full text-sm font-bold bg-transparent border-b border-slate-200 py-2 outline-none focus:border-slate-800 text-slate-600" />
                        <textarea value={tempSummary} onChange={e => setTempSummary(e.target.value)} placeholder="一句话简介..." className="w-full h-20 bg-slate-100 rounded-xl p-3 text-sm resize-none outline-none" />
                        <div>
                            <label className="text-xs font-bold text-slate-500 uppercase mb-2 block">内页风格</label>
                            <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar">{NOVEL_THEMES.map(t => (<button key={t.id} onClick={() => setActiveTheme(t)} className={`w-12 h-16 rounded-md shadow-sm border-2 shrink-0 ${t.bg} ${activeTheme.id === t.id ? 'border-slate-800 scale-105' : 'border-transparent'}`}></button>))}</div>
                        </div>
                        <div>
                            <label className="text-xs font-bold text-slate-500 uppercase mb-2 block">自定义封面</label>
                            <div className="flex gap-3 items-center">
                                <div onClick={() => fileInputRef.current?.click()} className="w-16 h-24 bg-slate-100 rounded-md border-2 border-dashed border-slate-300 flex items-center justify-center cursor-pointer hover:border-slate-500 relative overflow-hidden">{tempCoverImage ? <img src={tempCoverImage} className="w-full h-full object-cover" /> : <span className="text-xs text-slate-400">+</span>}<input type="file" ref={fileInputRef} className="hidden" accept="image/*" onChange={handleCoverUpload} /></div>
                                <div className="flex-1 space-y-2"><input disabled={processingCover} value={coverInputUrl} onChange={e => setCoverInputUrl(e.target.value)} onBlur={handleCoverUrlBlur} placeholder="粘贴图片链接..." className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:border-slate-400" />{tempCoverImage && <button disabled={processingCover} onClick={() => { setTempCoverImage(''); setCoverInputUrl(''); }} className="min-h-[40px] text-xs text-red-600 underline">清除封面</button>}</div>
                            </div>
                        </div>
                    </section>
                    <section className="space-y-4">
                        <div className="flex justify-between items-center"><label className="text-xs font-bold text-slate-500 uppercase block">世界观设定</label><button onClick={() => { setIsWorldbookModalOpen(true); trackEvent('打开导入世界书弹窗'); }} className="relative before:absolute before:inset-x-0 before:-inset-y-2 before:content-[''] text-xs bg-indigo-50 text-indigo-600 px-2 py-1 rounded font-bold hover:bg-indigo-100 flex items-center gap-1"><Books size={12} /> 导入世界书</button></div>
                        <textarea value={tempWorld} onChange={e => setTempWorld(e.target.value)} placeholder="世界观设定..." className="w-full h-32 bg-white border border-slate-200 rounded-xl p-3 text-sm resize-none outline-none focus:border-slate-400" />
                    </section>
                    <section className="space-y-4">
                        <label className="text-xs font-bold text-slate-500 uppercase block">共创者</label>
                        {/* 分组筛选（没建分组时不渲染）：只影响可选项的显示，不影响已勾选共创者 */}
                        <CharacterGroupFilterBar characters={characters} groups={characterGroups} value={collabGroupId} onChange={setCollabGroupId} />
                        <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar">{filterCharactersByGroup(characters, characterGroups, collabGroupId).map(c => (<div key={c.id} onClick={() => { const s = new Set(selectedCollaborators); if(s.has(c.id)) s.delete(c.id); else s.add(c.id); setSelectedCollaborators(s); }} className="flex flex-col items-center gap-2 cursor-pointer"><TokenImg value={c.avatar} className={`w-12 h-12 rounded-full object-cover shadow-sm transition-opacity ${selectedCollaborators.has(c.id) ? '' : 'opacity-50 grayscale'}`} /><span className="text-[11px] font-bold text-slate-600">{c.name}</span></div>))}</div>
                    </section>
                    <section className="space-y-4">
                        <div className="flex justify-between items-center"><label className="text-xs font-bold text-slate-500 uppercase">剧中人</label><div className="flex gap-2"><button onClick={() => { setIsProtoImportOpen(true); trackEvent('打开导入剧中人弹窗'); }} className="relative before:absolute before:inset-x-0 before:-inset-y-2 before:content-[''] text-xs bg-indigo-50 text-indigo-600 px-2 py-1 rounded font-bold hover:bg-indigo-100 border border-indigo-100 flex items-center gap-1"><FolderOpen size={12} /> 导入</button><button onClick={() => openProtagonistEdit()} className="relative before:absolute before:inset-x-0 before:-inset-y-2 before:content-[''] text-xs bg-slate-100 px-2 py-1 rounded text-slate-600 hover:bg-slate-200 transition-colors">+ 添加</button></div></div>
                        <div className="grid grid-cols-2 gap-3">{tempProtagonists.map((p, idx) => (<ProtagonistCard key={p.id} p={p} onClick={() => openProtagonistEdit(p)} onDelete={() => setTempProtagonists(tempProtagonists.filter((_, i) => i !== idx))} />))}</div>
                    </section>
                </fieldset>
                <Modal isOpen={isProtagonistModalOpen} title="编辑角色" onClose={() => setIsProtagonistModalOpen(false)} footer={<button onClick={saveProtagonist} className="w-full py-3 bg-slate-800 text-white font-bold rounded-2xl">保存</button>}>{editingProtagonist && (<div className="space-y-4"><div><label className="text-xs font-bold text-slate-500 uppercase block mb-1">姓名</label><input value={editingProtagonist.name} onChange={e => setEditingProtagonist({...editingProtagonist, name: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-bold" /></div><div><label className="text-xs font-bold text-slate-500 uppercase block mb-1">定位</label><input value={editingProtagonist.role} onChange={e => setEditingProtagonist({...editingProtagonist, role: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm" placeholder="主角 / 反派" /></div><div><label className="text-xs font-bold text-slate-500 uppercase block mb-1">设定</label><textarea value={editingProtagonist.description} onChange={e => setEditingProtagonist({...editingProtagonist, description: e.target.value})} className="w-full h-32 bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm resize-none leading-relaxed" /></div></div>)}</Modal>
                <Modal isOpen={isProtoImportOpen} title="导入角色" onClose={() => setIsProtoImportOpen(false)}><div className="flex p-1 bg-slate-100 rounded-xl mb-3"><button onClick={() => setImportTab('system')} className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${importTab === 'system' ? 'bg-white shadow text-indigo-600' : 'text-slate-600'}`}>系统角色 (AI)</button><button onClick={() => setImportTab('history')} className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${importTab === 'history' ? 'bg-white shadow text-indigo-600' : 'text-slate-600'}`}>历史角色</button></div><div className="max-h-[50vh] overflow-y-auto no-scrollbar space-y-3 p-1">{importTab === 'system' && characters.map(c => (<button key={c.id} onClick={() => handleImportProtagonist({name: c.name, role: '客串', description: c.description})} className="w-full flex items-center gap-3 p-3 bg-white border border-slate-100 rounded-xl hover:border-indigo-200 shadow-sm active:scale-95 transition-all text-left"><TokenImg value={c.avatar} className="w-8 h-8 rounded-full object-cover" /><div className="flex-1 min-w-0"><div className="font-bold text-sm text-slate-700">{c.name}</div><div className="text-xs text-slate-500 truncate">{c.description}</div></div></button>))}{importTab === 'history' && historyProtagonists.map((p, idx) => (<button key={`hist-${idx}`} onClick={() => handleImportProtagonist(p)} className="w-full flex items-center gap-3 p-3 bg-white border border-slate-100 rounded-xl hover:border-indigo-200 shadow-sm active:scale-95 transition-all text-left"><div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-xs font-bold text-slate-500 border border-slate-200">{p.name[0]}</div><div className="flex-1 min-w-0"><div className="font-bold text-sm text-slate-700">{p.name}</div><div className="text-xs text-slate-500 truncate">{p.role} - {p.description || "无描述"}</div></div></button>))}</div></Modal>
                <Modal isOpen={isWorldbookModalOpen} title="导入世界书设定" onClose={() => setIsWorldbookModalOpen(false)}><div className="max-h-[50vh] overflow-y-auto no-scrollbar space-y-2 p-1">{worldbooks.map(wb => (<button key={wb.id} onClick={() => importWorldbook(wb)} className="w-full text-left p-3 rounded-xl border border-slate-100 hover:border-indigo-300 bg-white shadow-sm active:scale-95 transition-all"><div className="font-bold text-slate-700 text-sm">{wb.title}</div><div className="text-[11px] text-slate-500 mt-1">{wb.category || '未分类'}</div></button>))}</div></Modal>
            </div>
        )}
    </>;
};

export default NovelApp;
import { useAppShortcut } from '../utils/appShortcutLaunch';
import { AppID as ShortcutAppID } from '../types';
