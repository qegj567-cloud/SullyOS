import React, { lazy, Suspense, useMemo, useState } from 'react';
import type { CharacterGroup, CharacterProfile, UserProfile } from '../../../types';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL } from '../../character/CharacterGroupFilter';
import SearchField from '../../os/SearchField';
import TokenImg from '../../os/TokenImg';
import { matchesSearch } from '../../../utils/textSearch';

const PortraitCreator = lazy(async () => {
    const { CreatorIframe, sullyPresets } = await import('../../Like520Event');
    return { default: (props: React.ComponentProps<typeof CreatorIframe>) =>
        <CreatorIframe {...props} temporary presets={props.isSully ? sullyPresets() : undefined} /> };
});

export interface FigureOwners { characters?: CharacterProfile[]; userProfile?: UserProfile; characterGroups?: CharacterGroup[] }
interface Look { label: string; src: string; state?: unknown }
export interface CastMember { id: string; name: string; look: Look }
export type CastStep = 'members' | 'looks' | 'creator';
interface Person { id: string; name: string; avatar?: string; looks: Look[]; isUser?: boolean }

function shelf(owners: FigureOwners): Person[] {
    const { userProfile: user, characters = [] } = owners;
    const look = (label: string, src?: string, state?: unknown): Look[] => src ? [{ label, src, state }] : [];
    const home = (owner?: UserProfile | CharacterProfile) => look('家园形象', owner?.chibiStudio?.home3D?.img, owner?.chibiStudio?.home3D?.state);
    return [
        { id:'user', name:user?.name || '我', avatar:user?.avatar, isUser:true, looks:[
            ...look('我的手办', user?.vrState?.chibi?.img, user?.vrState?.chibi?.state), ...home(user)] },
        ...characters.map(char => {
            const studio = char.chibiStudio;
            const record = char.specialMomentRecords?.like520_2026?.customData?.charChibi;
            return { id:'char-'+char.id, name:char.name, avatar:char.avatar, looks:[
                ...look('小小窝', char.sprites?.chibi, studio?.room?.state),
                ...look('彼方', char.vrState?.chibi?.img, studio?.vr?.state ?? char.vrState?.chibi?.state),
                ...look('特别时光', record?.dataUrl || studio?.like520?.img, record?.state ?? studio?.like520?.state),
                ...home(char)] };
        }),
    ];
}

export function ReceiptCastEditor({ owners, cast, step, setStep, onApply }: {
    owners: FigureOwners; cast: CastMember[]; step: CastStep; setStep: (step: CastStep) => void; onApply: (cast: CastMember[]) => void;
}) {
    const people = useMemo(() => shelf(owners), [owners.userProfile, owners.characters]);
    const [ids, setIds] = useState(() => cast.map(p => p.id));
    const [choices, setChoices] = useState<Record<string, Look>>(() => Object.fromEntries(cast.map(p => [p.id, p.look])));
    const [custom, setCustom] = useState<Record<string, Look>>(() => Object.fromEntries(cast.filter(p => p.look.label === '本票新形象').map(p => [p.id, p.look])));
    const [group, setGroup] = useState(GROUP_FILTER_ALL);
    const [query, setQuery] = useState('');
    const [creatorId, setCreatorId] = useState('');
    const selected = ids.map(id => people.find(p => p.id === id)).filter((p): p is Person => !!p);
    const chosen = (p: Person) => choices[p.id] ?? p.looks[0];
    const missing = selected.filter(p => !chosen(p));
    const characters = owners.characters ?? [];
    const groups = owners.characterGroups ?? [];
    const visible = new Set(filterCharactersByGroup(characters, groups, group)
        .filter(c => matchesSearch(c.name, query)).map(c => 'char-'+c.id));
    function toggle(id: string) {
        setIds(prev => prev.includes(id) ? prev.filter(v => v !== id) : prev.length < 5 ? [...prev,id] : prev);
    }
    function memberButton(p: Person) {
        const pos = ids.indexOf(p.id);
        return <button type="button" key={p.id} className="receipt-person" aria-pressed={pos >= 0}
            disabled={pos < 0 && selected.length >= 5} onClick={() => toggle(p.id)}>
            {p.avatar ? <TokenImg value={p.avatar} alt="" loading="lazy" /> : <b aria-hidden="true">{Array.from(p.name)[0]}</b>}
            <span>{p.name}</span><small>{pos >= 0 ? '已选 '+(pos+1) : '＋'}</small>
        </button>;
    }
    if (step === 'creator') {
        const p = people.find(p => p.id === creatorId);
        return p && <div className="receipt-creator"><Suspense fallback={<p role="status">正在打开捏人器…</p>}>
            <PortraitCreator mode={p.isUser ? 'user' : 'char'} charName={p.name} savedState={chosen(p)?.state}
                isSully={!p.isUser && p.name.toLowerCase().includes('sully')} title={'给'+p.name+'捏个合影形象'} subtitle="SULLYOS · GROUP PHOTO"
                onConfirm={r => {
                    const look = { label:'本票新形象', src:r.transparentDataUrl || r.dataUrl, state:r.state };
                    setCustom(prev => ({ ...prev, [p.id]:look })); setChoices(prev => ({ ...prev, [p.id]:look })); setStep('looks');
                }} />
        </Suspense></div>;
    }
    return <><div className="feeding-dialog-scroll receipt-editor">
        {step === 'members' ? <>
            <p>请选择 1–5 位合影成员，按点选顺序排列。</p>
            <h3>我自己</h3>{memberButton(people[0])}
            <h3>我的角色</h3>
            {characters.length > 1 && <CharacterGroupFilterBar className="receipt-group-filter" characters={characters} groups={groups} value={group} onChange={setGroup} />}
            {characters.length > 5 && <SearchField className="my-2" inputClassName="" aria-label="搜索角色" placeholder="搜索角色" value={query} onChange={setQuery} />}
            {people.filter(p => visible.has(p.id)).map(memberButton)}
            {!visible.size && <p>{!characters.length ? '当前用户空间暂无角色，可以拍摄单人照。' : query.trim() ? '未找到匹配的角色' : '暂无符合条件的角色。'}
                {query.trim() && group !== GROUP_FILTER_ALL && <button type="button" className="ml-2 min-h-[44px] underline" onClick={() => setGroup(GROUP_FILTER_ALL)}>显示全部</button>}</p>}
        </> : <>
            <p>{missing.length ? missing.map(p => p.name).join('、')+' 暂无合影形象，请先创建。' : '请为每位成员选择合影形象。'}</p>
            {selected.map(p => <section className="receipt-look" key={p.id}>
                <h3>{p.name}<small>{p.isUser ? '我' : '角色'}</small></h3>
                <div className="receipt-look-options">
                    {[...p.looks, ...(custom[p.id] ? [custom[p.id]] : [])].map(l =>
                        <button key={l.label} aria-pressed={chosen(p)?.label === l.label} onClick={() => setChoices(prev => ({ ...prev,[p.id]:l }))}>
                            <TokenImg value={l.src} alt="" /><span>{l.label}</span></button>)}
                    <button className="receipt-create" onClick={() => { setCreatorId(p.id); setStep('creator'); }}><b>＋</b>捏个形象</button>
                </div>
            </section>)}
        </>}
    </div><footer>{step === 'members'
        ? <button className="feeding-primary" disabled={!selected.length} onClick={() => setStep('looks')}>下一步：选择形象 · {selected.length}/5</button>
        : <button className="feeding-primary" disabled={!!missing.length || !selected.length} onClick={() => onApply(selected.map(p => ({ id:p.id, name:p.name, look:chosen(p)! })))}>加入小票合影</button>}</footer></>;
}
