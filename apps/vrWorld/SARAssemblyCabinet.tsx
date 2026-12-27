import { SARFacilityGuide } from './SARFacilityGuide';
import { SARIdentityDetails } from './SARIdentityDetails';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useGeneration, useGenerationsSettled } from '../../hooks/useGeneration';
import GenerationStatus from '../../components/os/GenerationStatus';
import { BookOpen, CaretLeft, Check, CircleNotch, Eye, Fingerprint, Play, X } from '@phosphor-icons/react';
import type { APIConfig, CharacterProfile, CharacterGroup, GroupProfile, RealtimeConfig, SARCharacterCabinetNoteMeta, UserProfile } from '../../types';
import TokenImg from '../../components/os/TokenImg';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { DB } from '../../utils/db';
import { flushLocalDocuments } from '../../utils/localDocuments';
import { rewriteCabinetNote, saveCabinetNoteRevision } from '../../utils/vrWorld/sarCabinetNoteEdit';
import { trackEvent } from '../../utils/analytics';
import { SARCharacterPicker, SARPageNav } from './SARCharacterPicker';
import './sar-cabinet-library.css';
import { readSARSessionTheme, SARSimulationSession, type SARSessionTheme } from './SARSimulationSession';
import './sar-assembly-cabinet.css';
import {
    getSARModules,
    readSARGachaState,
    type SARModuleDefinition,
    type SARModulePool,
} from '../../utils/vrWorld/sarGacha';
import {
    forgeSARIdentityCard,
    deleteSARIdentityCard,
    SARIdentitySaveError,
    saveSARIdentityCard,
    readSARSimulationState,
    resolveSARWorldlineProfile,
    startSARSimulationRun,
    type SARIdentityCard,
    type SARSimulationRun,
} from '../../utils/vrWorld/sarSimulation';
import { IS_PACKAGED_APP } from '../../utils/iosPackage';

type CabinetView = 'assemble' | 'cards' | 'card' | 'note' | 'session';
type CabinetShelf = 'mine' | 'characters';
type CharacterCabinetNoteRecord = SARCharacterCabinetNoteMeta & { messageId: number };

const poolLabel = (pool: SARModulePool) => pool === 'variant'
    ? { cn: '异界异格', en: 'ISEKAI', empty: '选择异界异格' }
    : { cn: '异界坐标', en: 'WORLD', empty: '选择异界坐标' };

const CharacterPortrait: React.FC<{ char: Pick<CharacterProfile, 'name' | 'avatar'>; large?: boolean }> = ({ char, large }) => (
    <div className={`sarc-portrait ${large ? 'sarc-portrait--large' : ''}`}>
        {char.avatar
            ? <TokenImg value={char.avatar} className="sarc-portrait__image" alt={char.name} />
            : <span>{char.name.slice(0, 1)}</span>}
        <i />
    </div>
);

const ModuleSocket: React.FC<{
    pool: SARModulePool;
    module: SARModuleDefinition | null;
    onClick: () => void;
}> = ({ pool, module, onClick }) => {
    const label = poolLabel(pool);
    return (
        <button type="button" className={`sarc-socket ${module ? 'is-filled' : ''}`} onClick={onClick}>
            <span className="sarc-socket__corner sarc-socket__corner--tl" /><span className="sarc-socket__corner sarc-socket__corner--br" />
            <small>{label.en} SLOT</small>
            <div className="sarc-socket__glyph"><i /><i /><b /></div>
            <strong>{module?.title || label.empty}</strong>
            <span className="sarc-socket__group">{module?.group || label.cn}</span>
            <em>{module ? '已装载 · 点击更换' : 'EMPTY SOCKET'}</em>
        </button>
    );
};

const ModulePicker: React.FC<{
    pool: SARModulePool;
    collection: Record<string, number>;
    onChoose: (module: SARModuleDefinition) => void;
    onClose: () => void;
}> = ({ pool, collection, onChoose, onClose }) => {
    const modules = getSARModules(pool).filter(module => (collection[module.id] || 0) > 0);
    return (
        <div className="sarc-picker-backdrop" role="dialog" aria-modal="true" aria-label={`选择${poolLabel(pool).cn}`} onClick={onClose}>
            <section className="sarc-picker" onClick={event => event.stopPropagation()}>
                <header><div><small>{poolLabel(pool).en} COLLECTION</small><h2>装载{poolLabel(pool).cn}</h2></div><button type="button" onClick={onClose} aria-label="关闭模块选择"><X size={16} /></button></header>
                {modules.length ? (
                    <div className="sarc-picker__list">
                        {modules.map(module => (
                            <button type="button" key={module.id} onClick={() => onChoose(module)}>
                                <span className="sarc-picker__sigil"><i /><b /></span>
                                <span><small>{module.group}</small><strong>{module.title}</strong><em>{module.summary}</em></span>
                                <b>×{collection[module.id]}</b>
                            </button>
                        ))}
                    </div>
                ) : (
                    <div className="sarc-picker__empty"><div><i /><b /></div><h3>尚未收录模块</h3><p>先去扭蛋机抽取一枚{poolLabel(pool).cn}，再回来装入槽位。</p></div>
                )}
            </section>
        </div>
    );
};


const IdentityCardView: React.FC<{
    card: SARIdentityCard;
    actor?: CharacterProfile;
    run?: SARSimulationRun;
    onStartRun: () => void;
    onEnterRun: () => void;
    onAssemble: () => void;
    onDelete: () => Promise<void>;
    error?: string;
}> = ({ card, actor, run, onStartRun, onEnterRun, onAssemble, onDelete, error }) => {
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const worldline = resolveSARWorldlineProfile(card);
    return <main className="sarc-reader-card">
        <div className="sarc-card-reading">
            <div className="sarc-card-byline"><CharacterPortrait char={actor || { name: card.charName, avatar: '' }}/><span>{card.charName}<small>{worldline.worldName}</small></span></div>
            <h2>{card.profile.title}</h2><p className="sarc-card-logline">{card.profile.logline}</p>
            <section className="sarc-card-opening"><h3>故事的开头</h3><p>{card.profile.openingScene}</p><blockquote><span>{card.charName}</span>{card.profile.openingLine}</blockquote></section>
            <SARIdentityDetails card={card} />
            <p className="sarc-card-limit">一次故事最多五十次互动。你可以探索、陪伴，也可以只过眼前的生活。</p>
            <button type="button" className="sarc-card-another" onClick={onAssemble}>再铸一张异格</button>
            <button type="button" className="sarc-card-another" disabled={deleting} onClick={() => setConfirmDelete(true)}>{card.deletionPending ? '重试删除档案' : '删除此档案'}</button>
            {confirmDelete && <div className="sarc-delete-backdrop"><section role="alertdialog" aria-modal="true" aria-label="删除异格档案" className="sarc-delete-dialog">
                <h3>删除「{card.profile.title}」？</h3><p>此身份卡及其全部故事记录将一并删除，无法撤销。原角色、私聊及收藏的模块不受影响。</p>
                <button type="button" className="sarc-card-another" disabled={deleting} onClick={() => setConfirmDelete(false)}>取消</button>
                <button type="button" className="sarc-card-another" disabled={deleting} onClick={async () => { setDeleting(true); try { await onDelete(); } finally { setDeleting(false); } }}>{deleting ? '正在删除…' : '确认删除档案'}</button>
            </section></div>}
        </div>
        <footer className="sarc-card-start">{error && <p className="sarc-error" role="alert">{error}</p>}<button type="button" disabled={deleting || card.deletionPending} aria-label={!run?'进入故事':run.status==='active'?'继续故事':'重读这段故事'} onClick={run?onEnterRun:onStartRun}><Play size={16} weight="fill"/>{!run?'进入故事':run.status==='active'?'继续故事':'重读这段故事'}{run&&<small>{run.interactionsUsed} / {run.maxInteractions}</small>}</button></footer>
    </main>;
};

const shortDate = (timestamp: number) => new Date(timestamp).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });

const CabinetRecordsView: React.FC<{
    shelf: CabinetShelf; onShelfChange: (shelf: CabinetShelf) => void;
    characters: CharacterProfile[]; characterGroups: CharacterGroup[];
    selectedCharId: string; onSelectChar: (id: string) => void;
    cards: SARIdentityCard[]; runs: SARSimulationRun[]; notes: CharacterCabinetNoteRecord[]; notesLoading: boolean;
    notesError: string; onRetryNotes: () => void;
    onOpenCard: (card: SARIdentityCard) => void; onOpenNote: (note: CharacterCabinetNoteRecord) => void;
}> = ({ shelf, onShelfChange, characters, characterGroups, selectedCharId, onSelectChar, cards, runs, notes, notesLoading, notesError, onRetryNotes, onOpenCard, onOpenNote }) => {
    const selectedChar = characters.find(char => char.id === selectedCharId) || characters[0] || null;
    const selectedCards = useMemo(() => cards.filter(card => card.charId === selectedChar?.id), [cards, selectedChar?.id]);
    const selectedNotes = notes.filter(note => note.actorId === selectedChar?.id);
    const runsByCard = useMemo(() => {
        const index = new Map<string, SARSimulationRun[]>();
        for (const run of runs) index.set(run.cardId, [...(index.get(run.cardId) || []), run]);
        return index;
    }, [runs]);
    const counts = useMemo(() => {
        if (shelf !== 'mine') return undefined;
        const index = new Map<string, number>();
        for (const card of cards) index.set(card.charId, (index.get(card.charId) || 0) + 1);
        return index;
    }, [cards, shelf]);
    const [recordPage, setRecordPage] = useState(0);
    useEffect(() => setRecordPage(0), [shelf, selectedCharId]);
    const count = shelf === 'mine' ? selectedCards.length : selectedNotes.length;
    const pages = Math.max(1, Math.ceil(count / 6)), page = Math.min(recordPage, pages - 1);
    return <main className="sarc-records sarc-archive">
        <p className="sarc-library-lead">收好另一个世界的你们。</p>
        <div className="sarc-archive__switch" role="tablist" aria-label="选择柜子归属">
            <button type="button" role="tab" aria-selected={shelf === 'mine'} onClick={() => onShelfChange('mine')}><BookOpen size={16}/><span>我的史册</span></button>
            <button type="button" role="tab" aria-selected={shelf === 'characters'} onClick={() => onShelfChange('characters')}><Eye size={16}/><span>角色的随笔</span></button>
        </div>
        <SARCharacterPicker characters={characters} groups={characterGroups} selectedId={selectedCharId} onSelect={onSelectChar} counts={counts}/>
        {selectedChar && <header className="sarc-library-owner">
            <CharacterPortrait char={selectedChar}/><div><h2>{selectedChar.name}</h2><p>{shelf === 'mine' ? selectedCards.length + ' 张异格 · 每一张都能继续启程' : 'TA 自由活动时留下的异界随笔'}</p></div>
            <BookOpen size={23} weight="light"/>
        </header>}
        {shelf === 'mine' ? (selectedCards.length ? <div className="sarc-library-books">{selectedCards.slice(page * 6, (page + 1) * 6).map(card => {
            const cardRuns = runsByCard.get(card.id) || [];
            const run = cardRuns.find(item => item.status === 'active') || cardRuns[0];
            const status = !run ? '待启程' : run.status === 'active' ? run.interactionsUsed + '/50 · 异界中' : run.archiveReason === 'completed' ? '已返航' : '已封存';
            const worldline = resolveSARWorldlineProfile(card);
            return <button type="button" className="sarc-library-book" key={card.id} onClick={() => onOpenCard(card)}>
                <span className="sarc-library-spine" aria-hidden="true"><BookOpen size={20}/></span>
                <span className="sarc-library-book-text"><small>{worldline.worldName}</small><strong>{card.profile.title}</strong><em>{card.profile.logline || card.profile.steelSeal}</em><i>{status}{cardRuns.length > 0 && ' · ' + cardRuns.length + ' 卷'}</i></span>
                <span aria-hidden="true">↗</span>
            </button>;
        })}</div> : <div className="sarc-library-empty"><BookOpen size={32} weight="light"/><h3>故事还没翻开</h3><p>点右上角「铸造」，为{selectedChar?.name || '角色'}选好两枚芯片，写下第一个开场。</p></div>)
        : notesLoading ? <div className="sarc-library-empty" role="status"><CircleNotch className="animate-spin" size={24}/><p>正在打开这位角色的随笔…</p></div>
        : notesError ? <div className="sarc-library-empty" role="alert"><h3>随笔暂时没能打开</h3><p>{notesError}</p><button type="button" className="sarc-library-retry" onClick={onRetryNotes}>重新读取随笔</button></div>
        : selectedNotes.length ? <div className="sarc-character-notes">{selectedNotes.slice(page * 6, (page + 1) * 6).map(note => <button type="button" key={note.id} onClick={() => onOpenNote(note)}>
            <header><span>{shortDate(note.createdAt)} · 给 {note.targetName}</span></header><h3>{note.title}</h3><p>{note.variantTitle} × {note.storyTitle}</p><blockquote>“{note.highlight}”</blockquote>
        </button>)}</div> : <div className="sarc-library-empty"><Eye size={32} weight="light"/><h3>还没留下随笔</h3><p>{selectedChar?.name || '角色'}在自由活动中玩过芯片后，记录会收在这里。</p></div>}
        <SARPageNav page={page} pages={pages} onChange={setRecordPage} label="史册"/>
    </main>;
};

const NOTE_KEY_PREFIX = 'sar:note:';

const CharacterNoteView: React.FC<{ note: CharacterCabinetNoteRecord; actor?: CharacterProfile; api: APIConfig; user: UserProfile;
    onChanged: (note: CharacterCabinetNoteRecord) => void; onDeleted: () => void }> = ({ note, actor, api, user, onChanged, onDeleted }) => {
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    const [deleting, setDeleting] = useState(false);
    const [error, setError] = useState('');
    const rewriting = useGeneration(`${NOTE_KEY_PREFIX}${note.messageId}`, { onSettled: outcome => {
        if (outcome !== 'done') return;
        void DB.getMessageById(note.messageId).then(message => {
            const latest = message?.metadata?.sarCabinetNote;
            if (latest) onChanged({ ...note, ...latest });
        }).catch(cause => console.warn('[SAR] 随笔读取失败', cause));
    } });
    const busy = deleting || rewriting.running;
    const rewrite = async () => {
        if (!actor || busy) return;
        const done = await rewriting.run('正在重写这篇随笔', async gen => {
            const notes = await rewriteCabinetNote(actor, user, api, note, gen.signal);
            gen.commit();
            await saveCabinetNoteRevision(note.messageId, note, notes);
            return true;
        });
        if (done) trackEvent('重新生成彼方芯片随笔');
    };
    const confirmRewrite = async () => {
        if (busy) return;
        if (await requestConfirm({
            title: '重新生成随笔？',
            message: '将根据这次经历重新书写随笔，并覆盖当前已保存的随笔内容。',
            confirmText: '重新生成',
            variant: 'warning',
        })) void rewrite();
    };
    const remove = async () => {
        if (busy) return;
        if (!await requestConfirm({
            title: '删除此随笔？',
            message: '此随笔和聊天中对应的彼方活动卡将一并删除，无法恢复。',
            confirmText: '确认删除',
            variant: 'danger',
        })) return;
        setDeleting(true); setError('');
        try {
            await DB.deleteMessage(note.messageId);
            trackEvent('删除彼方芯片随笔');
            onDeleted();
        } catch (cause) { setError(cause instanceof Error ? cause.message : '操作失败，请重试。'); }
        finally { setDeleting(false); }
    };
    return (
    <main className="sarc-note-view">
        <article>
            <header>
                <CharacterPortrait char={actor || { name: note.actorName, avatar: '' }} large />
                <div><small>{shortDate(note.createdAt)} · CHARACTER CABINET NOTE</small><h2>{note.title}</h2><p>{note.actorName} 给 {note.targetName} 装上的一次临时异界事故</p></div>
            </header>
            <div className="sarc-note-view__chips"><span><small>异界异格</small><b>{note.variantTitle}</b></span><i>×</i><span><small>异界坐标</small><b>{note.storyTitle}</b></span></div>
            <blockquote>{note.highlight}</blockquote>
            <section><small>WHAT HAPPENED</small><h3>事情怎么变成这样的</h3><p>{note.story}</p></section>
            <section className="is-handwritten"><small>PRIVATE MARGIN NOTES</small><h3>{note.actorName} 留在柜子里的随笔</h3><p>{note.notes}</p></section>
            <div className="flex items-center gap-4 flex-wrap">
                <button type="button" className="sarc-library-retry" disabled={busy || !actor} onClick={() => void confirmRewrite()}>{busy ? '处理中…' : '重新生成随笔'}</button>
                <button type="button" className="relative before:absolute before:-inset-1 before:content-[''] px-2 py-2 text-sm" disabled={busy} onClick={() => void remove()}>删除随笔</button>
            </div>
            {error && <p role="alert">{error}</p>}
            <GenerationStatus generation={rewriting} onRetry={() => void rewrite()} layout="inline" className="mt-3" />
            <footer>这篇记录来自 {note.actorName} 自己的彼方自由活动，不属于与你的五十轮推演史册。</footer>
        </article>
        {confirmDialog}
    </main>
    );
};

/** 已经铸好、没存进史册的身份卡：离开陈列柜也留着，回来再存一次，刷新页面才会丢。 */
let unsavedForge: SARIdentitySaveError | null = null;

/** 上一次铸造选的角色和芯片：离开后回来，失败了还能原样重试。 */
let lastForge: { charId: string; variant: SARModuleDefinition; story: SARModuleDefinition } | null = null;

export const SARAssemblyCabinetOverlay: React.FC<{
    onClose: () => void;
    characters: CharacterProfile[];
    characterGroups?: CharacterGroup[];
    apiConfig: APIConfig;
    userProfile: UserProfile;
    groups: GroupProfile[];
    realtimeConfig?: RealtimeConfig;
}> = ({ onClose, characters, characterGroups = [], apiConfig, userProfile, groups, realtimeConfig }) => {
    const [view, setView] = useState<CabinetView>('cards');
    const [shelf, setShelf] = useState<CabinetShelf>('mine');
    const [selectedCharId, setSelectedCharId] = useState(lastForge?.charId || characters[0]?.id || '');
    const [variant, setVariant] = useState<SARModuleDefinition | null>(lastForge?.variant ?? null);
    const [story, setStory] = useState<SARModuleDefinition | null>(lastForge?.story ?? null);
    const [picker, setPicker] = useState<SARModulePool | null>(null);
    const [collection, setCollection] = useState<Record<string, number> | null>(null);
    const [error, setError] = useState('');
    const openUnsaved = () => {
        if (!unsavedForge) return;
        setActiveNote(null); setActiveCard(unsavedForge.card); setView('card');
        setError(unsavedForge.message + ` 身份卡尚未存进史册，${IS_PACKAGED_APP ? '关闭 App ' : '刷新页面'}后会丢失。请释放空间后点击进入故事重试保存，无需重新铸造。`);
    };
    // 推演、重写随笔时可能已经退回档案页或柜子，进度和随笔由这里按整类重读
    useGenerationsSettled('sar:', (key, outcome) => {
        setSimulationState(readSARSimulationState());
        if (outcome === 'done' && key.startsWith(NOTE_KEY_PREFIX)) setNotesRetry(value => value + 1);
    });
    const forging = useGeneration('sar:forge', { onSettled: () => { if (viewRef.current !== 'session') openUnsaved(); } });
    useEffect(() => {
        const pending = unsavedForge;
        if (!pending) return;
        // 上次离开时没存上，回来先再存一次，不用重新铸造
        void (async () => {
            saveSARIdentityCard(pending.card);
            await flushLocalDocuments();
            if (unsavedForge === pending) unsavedForge = null;
            setSimulationState(readSARSimulationState());
        })().catch(cause => { console.warn('[SAR] 身份卡补存失败', cause); openUnsaved(); });
        // 只在打开陈列柜时补存一次
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const loading = forging.running;
    // 铸造结束时人可能已经去翻别的档案，只有还在铸造台前才翻到新卡
    const viewRef = useRef(view);
    viewRef.current = view;
    const [simulationState, setSimulationState] = useState(() => readSARSimulationState());
    const [activeCard, setActiveCard] = useState<SARIdentityCard | null>(null);
    const [activeNote, setActiveNote] = useState<CharacterCabinetNoteRecord | null>(null);
    const [characterNotes, setCharacterNotes] = useState<CharacterCabinetNoteRecord[]>([]);
    const [notesLoading, setNotesLoading] = useState(true);
    const [notesError, setNotesError] = useState('');
    const [notesRetry, setNotesRetry] = useState(0);
    const [sessionTheme, setSessionTheme] = useState<SARSessionTheme>(readSARSessionTheme);
    const selectedChar = characters.find(char => char.id === selectedCharId) || null;
    const activeRun = activeCard ? (
        simulationState.runs.find(run => run.cardId === activeCard.id && run.status === 'active')
        || simulationState.runs.find(run => run.cardId === activeCard.id)
    ) : undefined;

    const openCard = (card: SARIdentityCard) => { setActiveCard(card); setActiveNote(null); setView('card'); };
    const openNote = (note: CharacterCabinetNoteRecord) => { setActiveNote(note); setActiveCard(null); setView('note'); };
    const openAssembly = () => { setView('assemble'); setActiveCard(null); setActiveNote(null); setError(''); };
    const openPicker = (pool: SARModulePool) => {
        // Both slots use the same non-consumable collection. Opening the archive
        // or reading a story should never deserialize the entire market for it.
        if (!collection) {
            try {
                setCollection(readSARGachaState().collection);
                setError('');
            } catch (cause) {
                setError(cause instanceof Error ? cause.message : '芯片收藏暂时无法读取，请重试。');
                return;
            }
        }
        setPicker(pool);
    };

    useEffect(() => {
        if (shelf !== 'characters' || view !== 'cards' || !selectedCharId) return;
        let alive = true, revision = 0;
        const loadNotes = async () => {
            const request = ++revision;
            setNotesLoading(true); setCharacterNotes([]); setNotesError('');
            try {
                // Only the opened cabinet is queried. Dozens of characters no longer fan out into dozens of DB reads.
                const messages = await DB.getVRCardsByCharId(selectedCharId);
                const notes = messages.flatMap(message => {
                    const note = message.metadata?.sarCabinetNote as SARCharacterCabinetNoteMeta | undefined;
                    return note?.id && note.actorId === selectedCharId ? [{ ...note, messageId: message.id }] : [];
                });
                if (alive && request === revision) setCharacterNotes(notes.sort((a, b) => b.createdAt - a.createdAt));
            } catch {
                if (alive && request === revision) setNotesError('读取失败，请重试。已有记录不会因此被删除。');
            } finally { if (alive && request === revision) setNotesLoading(false); }
        };
        const refresh = () => { void loadNotes(); };
        refresh(); window.addEventListener('vr-session-done', refresh);
        return () => { alive = false; window.removeEventListener('vr-session-done', refresh); };
    }, [selectedCharId, shelf, view, notesRetry]);

    useEffect(() => {
        if (!characters.some(char => char.id === selectedCharId)) setSelectedCharId(characters[0]?.id || '');
    }, [characters, selectedCharId]);

    useEffect(() => {
        if (view === 'session') return;
        const target = window as Window & { render_game_to_text?: () => string; advanceTime?: (ms: number) => void };
        const renderState = () => JSON.stringify({
            mode: 'sar-cabinet',
            coordinateSystem: 'DOM viewport; origin top-left; x right; y down',
            visualSystem: 'restrained-moonstone-archive',
            view,
            shelf,
            selectedCharacter: characters.find(char => char.id === selectedCharId)?.name || null,
            userCards: simulationState.cards.filter(card => card.charId === selectedCharId).length,
            characterNotes: characterNotes.filter(note => note.actorId === selectedCharId).length,
            activeCard: activeCard?.profile.title || null,
            activeNote: activeNote?.title || null,
            notesLoading,
            surface: view === 'assemble' ? 'machine-dark' : 'archive-light',
        });
        const advanceTime = (_ms: number) => { /* DOM 过渡不需要独立时钟 */ };
        target.render_game_to_text = renderState;
        target.advanceTime = advanceTime;
        return () => {
            if (target.render_game_to_text === renderState) delete target.render_game_to_text;
            if (target.advanceTime === advanceTime) delete target.advanceTime;
        };
    }, [view, shelf, characters, selectedCharId, simulationState.cards, characterNotes, activeCard, activeNote, notesLoading, sessionTheme]);

    const forge = async () => {
        if (!selectedChar || !variant || !story || loading) return;
        // 上一张还没存上时先处理它，否则新的一张同样存不进去
        if (unsavedForge) { openUnsaved(); return; }
        lastForge = { charId: selectedChar.id, variant, story };
        setError('');
        const card = await forging.run('正在编译异世界坐标', async gen => {
            try { return await forgeSARIdentityCard({ char: selectedChar, variant, story, apiConfig, userProfile, groups, realtimeConfig, gen }); }
            catch (cause) {
                if (cause instanceof SARIdentitySaveError) unsavedForge = cause;
                throw cause;
            }
        });
        // 身份卡已经写好，只是没存上：由卡片页重试保存，不在铸造台再铸一次
        if (unsavedForge) { lastForge = null; forging.dismiss(); return; }
        if (!card) return;
        lastForge = null;
        if (viewRef.current === 'assemble') { setActiveCard(card); setView('card'); }
    };

    const startRun = () => {
        if (!activeCard) return;
        try {
            setError('');
            if (!readSARSimulationState().cards.some(card => card.id === activeCard.id)) saveSARIdentityCard(activeCard);
            startSARSimulationRun(activeCard.id);
            if (unsavedForge?.card.id === activeCard.id) unsavedForge = null;
            setSimulationState(readSARSimulationState());
            setView('session');
        } catch (cause: any) {
            setError(cause?.message || '人格实例启动失败');
        }
    };

    const deleteCard = async () => {
        if (!activeCard) return;
        setError('');
        if (unsavedForge?.card.id === activeCard.id) {
            unsavedForge = null;
            // 还没存进史册的，丢掉这一份就行
            if (!readSARSimulationState().cards.some(card => card.id === activeCard.id)) { setActiveCard(null); setView('cards'); return; }
        }
        try {
            setSimulationState(await deleteSARIdentityCard(activeCard.id));
            setActiveCard(null); setView('cards');
        } catch (cause: any) {
            const state = readSARSimulationState();
            setSimulationState(state);
            setActiveCard(state.cards.find(card => card.id === activeCard.id) || activeCard);
            setError((cause?.message || '删除失败') + '，请重试删除。');
        }
    };

    const handleBack = () => {
        if (view === 'cards') onClose();
        else if (view === 'session') setView('card');
        else { setView('cards'); setActiveCard(null); setActiveNote(null); setError(''); }
    };

    const headerTitle = view === 'session' ? '异世界推演'
        : view === 'card' ? '异格档案'
            : view === 'note' ? '角色随笔'
                : view === 'assemble' ? '异格铸造'
                    : shelf === 'mine' ? '我的异界史册' : '角色的柜子';
    const paperSurface = view !== 'assemble' && !(view === 'session' && sessionTheme === 'dark');

    return (
        <div className={`sully-side-inset sarc-root ${view === 'cards' ? 'is-archive-home' : ''} ${paperSurface ? 'is-paper-surface' : 'is-machine-surface'} ${view==='card'||view==='session'?'is-reading-surface':''}`} role="dialog" aria-modal="true" aria-label="SAR 异格陈列柜">
            <div className="sarc-grid-bg" />
            {view !== 'session' && <header className="sully-side-bleed sarc-header sar-facility-header" data-statusbar-tone={paperSurface ? undefined : 'light'}>
                <button type="button" onClick={handleBack} aria-label={view === 'cards' ? '离开异格陈列柜' : '返回异界史册'}>{view === 'cards' ? <X size={18} /> : <CaretLeft size={19} />}</button>
                <div><small>SAR ACTIVITY SPACE · CABINET</small><h1>{headerTitle}</h1></div>
                <button type="button" className="sarc-header__records" onClick={() => view === 'cards' ? openAssembly() : setView('cards')}><span>{view === 'cards' ? '＋' : simulationState.cards.length}</span><i>{view === 'cards' ? '铸造' : '史册'}</i></button>
                <SARFacilityGuide facility="cabinet"/>
            </header>}

            {view === 'session' && activeCard && activeRun ? <SARSimulationSession
                card={activeCard}
                run={activeRun}
                char={characters.find(char => char.id === activeCard.charId)}
                apiConfig={apiConfig}
                userProfile={userProfile}
                onRunChange={() => setSimulationState(readSARSimulationState())}
                onThemeChange={setSessionTheme}
                onBack={handleBack}
            /> : view === 'card' && activeCard ? <IdentityCardView key={activeCard.id} onDelete={deleteCard} card={activeCard} actor={characters.find(char => char.id === activeCard.charId)} error={error} run={activeRun} onStartRun={startRun} onEnterRun={() => setView('session')} onAssemble={openAssembly} /> : view === 'note' && activeNote ? <CharacterNoteView key={activeNote.id} note={activeNote} actor={characters.find(char => char.id === activeNote.actorId)} api={apiConfig} user={userProfile} onChanged={setActiveNote} onDeleted={() => { setActiveNote(null); setView('cards'); }} /> : view === 'cards' ? <CabinetRecordsView
                shelf={shelf} onShelfChange={setShelf} characters={characters} characterGroups={characterGroups} selectedCharId={selectedCharId} onSelectChar={setSelectedCharId}
                cards={simulationState.cards} runs={simulationState.runs} notes={characterNotes} notesLoading={notesLoading}
                notesError={notesError} onRetryNotes={() => setNotesRetry(value => value + 1)}
                onOpenCard={openCard} onOpenNote={openNote}
            /> : (
                <main className="sarc-main">
                    <section className="sarc-character-section">
                        <div className="sarc-section-label"><span>01</span><div><small>SELECT SUBJECT</small><h2>选择角色母体</h2></div></div>
                        <SARCharacterPicker characters={characters} groups={characterGroups} selectedId={selectedCharId} onSelect={setSelectedCharId}/>
                    </section>

                    <section className="sarc-assembly">
                        <div className="sarc-section-label"><span>02</span><div><small>COMPILE ISEKAI</small><h2>装入异界异格与异界坐标</h2></div></div>
                        <div className="sarc-assembly__core">
                            <div className="sarc-assembly__subject">
                                {selectedChar ? <CharacterPortrait char={selectedChar} large /> : <div className="sarc-subject-empty">?</div>}
                                <strong>{selectedChar?.name || '未选择角色'}</strong><small>IDENTITY SOURCE</small>
                            </div>
                            <div className="sarc-assembly__line sarc-assembly__line--left" /><div className="sarc-assembly__line sarc-assembly__line--right" />
                            <div className="sarc-assembly__slots"><ModuleSocket pool="variant" module={variant} onClick={() => openPicker('variant')} /><ModuleSocket pool="story" module={story} onClick={() => openPicker('story')} /></div>
                        </div>
                    </section>

                    <section className="sarc-start">
                        <div className="sarc-start__summary"><span>{selectedChar ? <><Check size={11} />角色已确认</> : '尚未选择角色'}</span><span>{variant && story ? <><Check size={11} />双槽已锁定</> : `${Number(!!variant) + Number(!!story)} / 2 槽位`}</span></div>
                        <button type="button" className={loading ? 'is-loading' : ''} disabled={!selectedChar || !variant || !story || loading} onClick={forge}>
                            {loading ? <><CircleNotch size={17} className="animate-spin" /> 正在编译异世界</> : <><Fingerprint size={17} /> 铸造异世界异格</>}
                            <small>{loading ? '正在写下开场' : '永久收藏 · 开始一段共同经历'}</small>
                        </button>
                        {error && <p className="sarc-error" role="alert">{error}</p>}
                        {forging.failure && <GenerationStatus generation={forging} onRetry={() => void forge()} tone="dark" className="mt-2" />}
                        <p>模块不会被消耗。一次生成角色身份、你的异界身份与故事开场。</p>
                    </section>
                </main>
            )}

            {picker && collection && <ModulePicker pool={picker} collection={collection} onClose={() => setPicker(null)} onChoose={module => { picker === 'variant' ? setVariant(module) : setStory(module); setPicker(null); }} />}
            {loading && view === 'assemble' && <div className="sarc-processing" aria-live="polite"><div className="sarc-processing__rings"><i /><i /><i /></div><span>正在编译异世界坐标</span><div className="sarc-processing__steps"><b>铸造双身份</b><b>写下开场</b><b>写入钢印</b></div><div className="mt-7 flex gap-3">
                <button type="button" onClick={forging.stop} disabled={!forging.canStop} className={`min-h-[40px] rounded-full border border-[#729ca9] px-5 text-[13px] text-[#c7dce2] ${forging.canStop ? '' : 'invisible'}`}>停止</button>
                <button type="button" onClick={() => setView('cards')} className="min-h-[40px] rounded-full border border-[#729ca9]/40 px-5 text-[13px] text-[#9fb9c1]">先去史册</button>
            </div><p className="mt-3 text-xs text-[#73919b]">可以先离开，完成后收进史册</p></div>}
            {view === 'cards' && !loading && unsavedForge && <button type="button" onClick={openUnsaved} className="fixed left-[max(1rem,var(--safe-left,0px))] right-[max(1rem,var(--safe-right,0px))] z-20 mx-auto min-h-[44px] max-w-md rounded-2xl bg-red-50 px-4 text-[13px] text-red-700 shadow-lg bottom-[calc(var(--safe-bottom,0px)+1rem)]">「{unsavedForge.card.profile.title}」尚未存进史册，点此查看</button>}
            {view === 'cards' && <GenerationStatus generation={forging} onRetry={openAssembly} text={{ retry: '返回铸造台' }} layout="inline" className="fixed left-[max(1rem,var(--safe-left,0px))] right-[max(1rem,var(--safe-right,0px))] z-20 mx-auto max-w-md shadow-lg bottom-[calc(var(--safe-bottom,0px)+1rem)]" />}
        </div>
    );
};
