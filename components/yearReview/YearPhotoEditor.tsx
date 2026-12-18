import React, { lazy, Suspense, useMemo, useRef, useState } from 'react';
import { withSelfPet, SELF_PET_ID } from '../../utils/desktopPet/self';
import { usePetLooks } from '../../utils/desktopPet/usePetLooks';
import { loadPetRuntime } from '../../utils/desktopPet/runtime';
import { useOS } from '../../context/OSContext';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { shelf, type Look } from '../../utils/figureShelf';
import { petPortrait, photoMembers, type PhotoFigure, type PhotoSlot, type YearPhoto } from '../../utils/yearReview/photo';
import { trackEvent } from '../../utils/analytics';
import BackButton from '../os/BackButton';
import YearPhotoScene, { FigureImage } from './YearPhotoScene';

const Creator = lazy(async () => {
    const { CreatorIframe, isSullyChar, sullyPresets } = await import('../Like520Event');
    return { default: ({ char, ...props }: React.ComponentProps<typeof CreatorIframe> & { char?: Parameters<typeof isSullyChar>[0] }) => {
        const sully = !!char && isSullyChar(char);
        return <CreatorIframe {...props} temporary isSully={sully} presets={sully ? sullyPresets() : undefined} />;
    } };
});

const tabs = { user: '我的形象', char: '角色形象', pet: '桌宠' };
const option = (active: boolean) => 'yr-option flex min-w-0 flex-col items-center justify-center rounded-2xl border-2 px-1 py-2 text-xs font-semibold ' +
    (active ? 'border-[#66735a] bg-[#eef1ea] text-[#42533d]' : 'border-transparent bg-white text-slate-600');

export function PhotoButton({ photo, compact, onOpen }: { photo: YearPhoto; compact?: boolean; onOpen: () => void }) {
    const members = photoMembers(photo);
    const thumbnails = members.map(({ slot, figure }) =>
        <span key={slot} className={compact ? 'flex h-7 w-7 items-center justify-center' : 'flex h-10 w-10 items-center justify-center'}>
            <FigureImage figure={figure} />
        </span>);
    return <button type="button" aria-label="年度合影" onClick={() => {
        trackEvent('打开年度合影');
        onOpen();
    }} className={compact ? 'ml-auto flex h-11 items-center gap-1 px-2 font-semibold text-[#526346]' :
        'flex min-h-14 w-full shrink-0 items-center gap-3 border-y border-slate-200 py-2 text-sm font-semibold text-slate-700'}>
        {compact && members.length ? <span className="flex -space-x-1">{thumbnails}</span> : <>
        <svg aria-hidden="true" width={compact ? 17 : 21} height={compact ? 17 : 21} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
            <path d="M3 6.5h4l2-3h6l2 3h4a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7.5a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/>
        </svg>
        {compact ? '合影' : <>
            年度合影
            <span className="ml-auto flex items-center text-xs font-normal text-slate-500">
                {members.length ? thumbnails : '可选'}
            </span>
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="m5 2 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.6"/></svg>
        </>}
        </>}
    </button>;
}

export default function YearPhotoEditor({ photo, preferredId, onApply, onCancel }: {
    photo: YearPhoto; preferredId?: string; onApply: (next: YearPhoto) => void; onCancel: () => void;
}) {
    const { characters, userProfile } = useOS();
    const [draft, setDraft] = useState(photo);
    const [slot, setSlot] = useState<PhotoSlot>('user');
    const [creating, setCreating] = useState(false);
    const [custom, setCustom] = useState<Record<string, Look>>(() => Object.fromEntries(
        photoMembers(photo).filter(({ figure }) => figure.look.label === '临时形象')
            .map(({ figure }) => [figure.id, figure.look]),
    ));
    const [user, ...people] = useMemo(() => shelf({ characters, userProfile }), [characters, userProfile]);
    const [personId, setPersonId] = useState(photo.char?.id ?? 'char-' + preferredId);
    const person = slot === 'user' ? user : people.find(p => p.id === personId) ?? people[0];
    const roster = useMemo(() => withSelfPet(characters, userProfile), [characters, userProfile]);
    const { characters: dressed, loading } = usePetLooks(roster);
    const pets = useMemo(() => dressed.map(petPortrait).filter((p): p is PhotoFigure => !!p), [dressed]);
    const owner = person?.isUser ? SELF_PET_ID : person?.id.slice('char-'.length);
    const costume = pets.find(p => p.id === owner && p.look.label === '桌宠');
    const request = useRef(0);
    const [preparing, setPreparing] = useState(false);
    const [error, setError] = useState(false);
    const selected = draft[slot];
    const hasPhoto = !!(draft.user || draft.char || draft.pet);
    // 旧存档可只有工程没有缩略图。只为点选的这一只补图，保证保存图片时能还原。
    async function choose(figure?: PhotoFigure) {
        const current = ++request.current;
        setError(false);
        setPreparing(false);
        if (figure?.project && !figure.look.src) {
            setPreparing(true);
            try {
                const runtime = await loadPetRuntime();
                const src = await runtime.exportPetThumbnail(figure.project);
                if (current !== request.current) return;
                if (!src) throw Error('empty portrait');
                figure = { ...figure, look: { ...figure.look, src } };
            } catch {
                if (current === request.current) setError(true);
                return;
            } finally {
                if (current === request.current) setPreparing(false);
            }
        }
        setDraft(prev => ({ ...prev, [slot]: figure }));
    }
    const back = () => { if (creating) setCreating(false); else onCancel(); return true; };
    useLocalBackHandler(back, 22);
    const looks = person ? [...person.looks, ...(custom[person.id] ? [custom[person.id]] : [])] : [];

    function figureButton(figure: PhotoFigure) {
        const active = selected?.id === figure.id && (selected.look.src === figure.look.src || (!!figure.project && selected.project === figure.project)) && selected.look.label === figure.look.label;
        return <button type="button" key={figure.id + ':' + figure.look.label} aria-pressed={active}
            aria-label={figure.name + ' ' + figure.look.label}
            className={option(active)} onClick={() => choose(figure)}>
            <span className="flex h-16 w-full items-center justify-center"><FigureImage figure={figure} lazy /></span>
            <span className="mt-1 max-w-full truncate">{slot === 'pet' ? figure.name : figure.look.label}</span>
            {slot === 'pet' && <span className="mt-1 text-[10px] font-normal">{figure.look.label}</span>}
        </button>;
    }

    return <div className="flex h-full flex-col bg-[#f5f6f4] text-slate-700" style={{ paddingTop: 'var(--chrome-top)' }}>
        <header className="flex h-12 shrink-0 items-center gap-1 px-4">
            <BackButton onClick={back} aria-label="返回" className="text-slate-600" />
            <h1 className="m-0 text-lg font-bold">{creating ? '临时捏人' : '年度合影'}</h1>
        </header>
        {creating && person ? <div className="relative min-h-0 flex-1">
            <Suspense fallback={<p role="status" className="text-center">正在打开捏人器…</p>}>
                <Creator mode={person.isUser ? 'user' : 'char'} charName={person.name}
                    char={characters.find(c => 'char-' + c.id === person.id)}
                    title={'给' + person.name + '捏个合影形象'} subtitle="年度合影"
                    savedState={selected?.id === person.id ? selected.look.state : custom[person.id]?.state}
                    onConfirm={result => {
                        const look = { label: '临时形象', src: result.transparentDataUrl || result.dataUrl, state: result.state };
                        setCustom(prev => ({ ...prev, [person.id]: look }));
                        choose({ id: person.id, name: person.name, look });
                        setCreating(false);
                    }} />
            </Suspense>
        </div> : <>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-2">
                <YearPhotoScene photo={draft} />
                <div className="sticky top-0 z-10 mb-4 flex border-b border-slate-200 bg-[#f5f6f4] pt-2">
                    {(Object.keys(tabs) as PhotoSlot[]).map(key =>
                        <button key={key} type="button" aria-pressed={slot === key} onClick={() => { setSlot(key); setError(false); }} disabled={preparing}
                            className={'h-12 flex-1 border-b-2 text-sm font-semibold ' + (slot === key ? 'border-[#66735a] text-[#42533d]' : 'border-transparent text-slate-500')}>
                            {tabs[key]}{draft[key] && <span aria-hidden="true" className="ml-1 text-[#66735a]">✓</span>}
                        </button>)}
                </div>
                {slot === 'char' && person && <label className="mb-4 flex items-center gap-3 text-sm font-semibold">
                    角色
                    <select aria-label="合影角色" value={person.id} onChange={e => {
                        const next = people.find(p => p.id === e.target.value);
                        if (!next) return;
                        setPersonId(next.id);
                        const pet = pets.find(p => 'char-' + p.id === next.id && p.look.label === '桌宠');
                        const look = custom[next.id] ?? next.looks[0];
                        if (pet && !custom[next.id]) void choose({ ...pet, id: next.id });
                        else void choose(look ? { id: next.id, name: next.name, look } : undefined);
                    }}
                        className="h-11 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-base text-slate-700 [color-scheme:light]">
                        {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                </label>}
                <div className="grid grid-cols-3 gap-2.5">
                    <button type="button" className={option(!selected)} aria-pressed={!selected} onClick={() => choose()}>
                        <span className="flex h-16 items-center"><svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="12" cy="12" r="9"/><path d="M5.5 18.5 18.5 5.5"/></svg></span>
                        <span className="mt-1">不出镜</span>
                    </button>
                    {slot === 'pet' ? pets.map(figureButton) : person && <>
                        {costume && figureButton({ ...costume, id: person.id })}
                        {looks.map(look => figureButton({ id: person.id, name: person.name, look }))}
                        <button type="button" className={option(false)} disabled={preparing} onClick={() => setCreating(true)}>
                            <span aria-hidden="true" className="flex h-16 items-center text-2xl font-normal">＋</span>
                            <span className="mt-1">临时捏人</span>
                        </button>
                    </>}
                </div>
                {(loading || preparing) && <p role="status" className="mt-4 text-sm text-slate-500">正在准备桌宠形象…</p>}
                {error && <p role="alert" className="mt-4 text-sm text-red-700">这套造型没能载入，请重新选择或换一套。</p>}
                {slot === 'pet' && !loading && !pets.length && <p className="mt-4 text-sm text-slate-500">还没有桌宠形象，可以先去「随行桌宠」给自己或角色捏一个。</p>}
                {slot === 'char' && !person && <p className="mt-4 text-sm text-slate-500">还没有可选的角色。</p>}
            </div>
            <footer className="shrink-0 px-6 pt-3" style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 20px)' }}>
                <p className="mb-3 text-center text-xs text-slate-500">合影只用于本次封面和汇总卡，可随图保存。</p>
                <button type="button" disabled={preparing} className="disabled:opacity-50 h-[52px] w-full rounded-[18px] bg-[#66735a] font-bold text-white" onClick={() => {
                    trackEvent('确认年度合影', { 状态: hasPhoto ? '有形象' : '无形象' });
                    onApply(draft);
                }}>完成</button>
            </footer>
        </>}
    </div>;
}
