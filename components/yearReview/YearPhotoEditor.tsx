import React, { lazy, Suspense, useMemo, useRef, useState } from 'react';
import { withSelfPet, SELF_PET_ID } from '../../utils/desktopPet/self';
import { usePetLooks } from '../../utils/desktopPet/usePetLooks';
import { loadPetRuntime } from '../../utils/desktopPet/runtime';
import { useOS } from '../../context/OSContext';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { shelf } from '../../utils/figureShelf';
import { petPortrait, photoMembers, type PhotoFigure, type PhotoSlot, type YearPhoto } from '../../utils/yearReview/photo';
import { YEAR_REVIEW_YEAR } from '../../utils/yearReview/opening';
import { trackEvent } from '../../utils/analytics';
import BackButton from '../os/BackButton';
import { YearReviewMusicButton } from './YearReviewMusic';
import YearPhotoScene, { FigureImage } from './YearPhotoScene';

const Studio = lazy(() => import('../desktopPet/PetStudio').then(m => ({ default: m.PetStudio })));

export function PhotoButton({ photo, onOpen }: { photo: YearPhoto; onOpen: () => void }) {
    const members = photoMembers(photo);
    return <button type="button" aria-label="年度合影" onClick={() => {
        trackEvent('打开年度合影');
        onOpen();
    }} className="flex h-11 shrink-0 items-center gap-1 whitespace-nowrap px-2 font-semibold text-[#526346]">
        {members.length ? <span className="flex -space-x-1">{members.map(({ slot, figure }) =>
            <span key={slot} className="flex h-7 w-7 items-center justify-center"><FigureImage figure={figure} /></span>)}</span> : <>
            <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
                <path d="M3 6.5h4l2-3h6l2 3h4a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7.5a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/>
            </svg>形象
        </>}
    </button>;
}

export default function YearPhotoEditor({ photo, preferredId, opening, onApply, onCancel }: {
    photo: YearPhoto; preferredId: string; opening?: boolean;
    onApply: (next: YearPhoto) => void; onCancel: () => void;
}) {
    const { characters, userProfile } = useOS();
    const [slot, setSlot] = useState<PhotoSlot>('user');
    const [creating, setCreating] = useState(false);
    const [draft, setDraft] = useState(photo);
    const [custom, setCustom] = useState<YearPhoto>(() => Object.fromEntries(
        photoMembers(photo).filter(({ figure }) => figure.look.label === '本次造型').map(({ slot, figure }) => [slot, figure]),
    ));
    const [preparing, setPreparing] = useState(false);
    const [error, setError] = useState('');
    const request = useRef(0);
    const partner = characters.find(c => c.id === preferredId);
    const owners = useMemo(() => partner ? [partner] : [], [partner]);
    const [user, char] = useMemo(() => shelf({ characters: owners, userProfile }), [owners, userProfile]);
    const roster = useMemo(() => withSelfPet(owners, userProfile), [owners, userProfile]);
    const { characters: dressed, loading } = usePetLooks(roster);
    const self = dressed.find(c => c.id === SELF_PET_ID)!;
    const other = dressed.find(c => c.id === preferredId);
    const pets = { user: petPortrait(self), char: other && petPortrait(other) };
    const person = slot === 'user' ? user : char;
    const owner = slot === 'user' ? self : other;
    // 只在首次进入时试穿已有桌宠。主动选过「不出镜」后，异步加载的造型也不能把它选回来。
    const defaults: YearPhoto = {};
    if (opening && !Object.keys(photo).length) {
        if (pets.user?.look.src) defaults.user = pets.user;
        if (pets.char?.look.src) defaults.char = pets.char;
    }
    const current = { ...defaults, ...draft };
    const selected = current[slot];
    const pet = pets[slot];
    const made = custom[slot];
    const back = () => { if (creating) setCreating(false); else onCancel(); return true; };
    useLocalBackHandler(back, 22);

    async function choose(figure?: PhotoFigure) {
        const attempt = ++request.current;
        setError('');
        setPreparing(false);
        if (figure?.project && !figure.look.src) {
            setPreparing(true);
            try {
                const runtime = await loadPetRuntime();
                const src = await runtime.exportPetThumbnail(figure.project);
                if (attempt !== request.current) return;
                if (!src) throw Error('empty portrait');
                figure = { ...figure, look: { ...figure.look, src } };
            } catch (error) {
                console.error('[YearReview] 合影造型载入失败', error);
                if (attempt === request.current) setError('造型没能载入，请重试或换一套。');
                return;
            } finally {
                if (attempt === request.current) setPreparing(false);
            }
        }
        setDraft(prev => ({ ...prev, [slot]: figure }));
    }

    function finish(next: YearPhoto) {
        const hasPhoto = !!(next.user || next.char);
        trackEvent('确认年度合影', { 状态: hasPhoto ? '有形象' : '无形象' });
        onApply(next);
    }

    if (creating && owner && person) {
        const base = made?.project ? { ...owner, chibiStudio: { ...owner.chibiStudio, vectorPet: {
            project: made.project, img: made.look.src, updatedAt: 0,
        } } } : owner;
        return <div className="yr-studio relative h-full">
            <Suspense fallback={<p role="status" className="p-6 text-center">正在打开造型室…</p>}>
                <Studio char={base} close={() => { setCreating(false); setError(''); }} report={setError}
                    onUse={async project => {
                        const runtime = await loadPetRuntime();
                        const src = await runtime.exportPetThumbnail(project);
                        if (!src) throw Error('empty portrait');
                        const figure = { id: person.id, name: person.name, project, look: { label: '本次造型', src } };
                        setCustom(prev => ({ ...prev, [slot]: figure }));
                        void choose(figure);
                        setCreating(false);
                    }} />
            </Suspense>
            {error && <button type="button" role="alert" onClick={() => setError('')}
                className="absolute inset-x-5 top-16 rounded-xl bg-white p-3 text-sm text-slate-700 shadow">{error}</button>}
        </div>;
    }

    function figureButton(figure: PhotoFigure) {
        const active = selected?.id === figure.id && selected.look.label === figure.look.label;
        return <button type="button" key={figure.look.label} aria-pressed={active} className="yr-option"
            aria-label={figure.name + ' ' + figure.look.label} onClick={() => choose(figure)}>
            <span className="yr-swatch"><FigureImage figure={figure} lazy /></span>
            {figure.look.label}
        </button>;
    }

    return <div className="yr-editor flex h-full flex-col text-slate-700" style={{ paddingTop: 'var(--chrome-top)' }}>
        <header className="flex h-12 shrink-0 items-center justify-between px-4">
            <BackButton onClick={back} aria-label="返回" className="text-slate-600" />
            <div className="ml-auto"><YearReviewMusicButton /></div>
            {opening && <button type="button" className="h-11 px-2 text-sm text-slate-600" onClick={() => finish({})}>跳过</button>}
        </header>
        <div className="min-h-0 flex-1 no-scrollbar overflow-y-auto px-6 pb-2">
            <div className="yr-year"><span>✦</span>{YEAR_REVIEW_YEAR}<span>✦</span></div>
            <h1 className="mb-4 mt-1 text-center text-[26px] font-bold tracking-wide text-slate-800">选择你们的形象</h1>
            <YearPhotoScene photo={current} />
            <div className="yr-tabs mb-3 mt-2 flex border-b border-[#dce2da]">
                {(['user', 'char'] as const).map(key =>
                    <button key={key} type="button" aria-pressed={slot === key} onClick={() => { setSlot(key); setError(''); }} disabled={preparing}
                        className={'h-12 min-w-0 flex-1 truncate border-b-2 px-1 text-sm font-semibold ' + (slot === key ? 'border-[#66735a] text-[#42533d]' : 'border-transparent text-slate-500')}>
                        {key === 'user' ? '我的形象' : (char?.name || '角色') + ' 的形象'}{current[key] && <span aria-hidden="true" className="ml-1">✓</span>}
                    </button>)}
            </div>
            <div className="grid grid-cols-3 gap-2.5">
                {pet && figureButton(pet)}
                {made && figureButton(made)}
                {owner && <button type="button" className="yr-option" disabled={preparing} onClick={() => { setError(''); setCreating(true); }}>
                    <span className="yr-swatch"><svg aria-hidden="true" width="29" height="29" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 26l2-7L22 4q2-2 4 0l2 2q2 2 0 4L13 25Zm2-7 6 6m6-18 6 6M7 4v8M3 8h8m13 11v9m-4-4.5h8"/>
                    </svg></span>{made ? '再捏一捏' : '现在捏一个'}
                </button>}
                <button type="button" className="yr-option" aria-pressed={!selected} onClick={() => choose()}>
                    <span className="yr-swatch"><svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="12" cy="12" r="9"/><path d="M5.5 18.5 18.5 5.5"/></svg></span>
                    不出镜
                </button>
                {person?.looks.map(look => figureButton({ id: person.id, name: person.name, look }))}
            </div>
            {(loading || preparing) && <p role="status" className="mt-3 text-center text-sm">正在准备桌宠形象…</p>}
            {error && <p role="alert" className="mt-3 text-center text-sm text-red-700">{error}</p>}
        </div>
        <footer className="shrink-0 px-6 pt-2" style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 18px)' }}>
            <p className="mb-2 text-center text-xs leading-5 text-slate-500">形象只用于这次年报，不会替换原来的桌宠。</p>
            <button type="button" disabled={preparing} className="h-[50px] w-full rounded-[18px] bg-[#596c50] font-bold text-white disabled:opacity-50"
                onClick={() => finish(current)}>{opening ? '一起翻开 ' + YEAR_REVIEW_YEAR : '完成'}</button>
        </footer>
    </div>;
}
