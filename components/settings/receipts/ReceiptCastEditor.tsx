import React, { lazy, Suspense, useMemo, useState } from 'react';
import type { CharacterGroup, CharacterProfile, UserProfile } from '../../../types';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL } from '../../character/CharacterGroupFilter';
import TokenImg from '../../os/TokenImg';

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
        .filter(c => c.name.toLowerCase().includes(query.trim().toLowerCase())).map(c => 'char-'+c.id));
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
            <p>谁来拍这张合影？可以选 1–5 位，按点选顺序站好。</p>
            <h3>我自己</h3>{memberButton(people[0])}
            <h3>我的角色</h3>
            {characters.length > 1 && <CharacterGroupFilterBar className="receipt-group-filter" characters={characters} groups={groups} value={group} onChange={setGroup} />}
            {characters.length > 5 && <input aria-label="搜索角色名" placeholder="搜索角色名" value={query} onChange={e => setQuery(e.target.value)} />}
            {people.filter(p => visible.has(p.id)).map(memberButton)}
            {!visible.size && <p>{characters.length ? '这里没有符合条件的角色。' : '当前用户空间还没有角色，也可以给自己拍张单人照。'}</p>}
        </> : <>
            <p>{missing.length ? missing.map(p => p.name).join('、')+' 还没有合影形象，先捏一个就能入镜。' : '成员到齐了。挑好每个人的形象，就可以合影啦。'}</p>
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
        ? <button className="feeding-primary" disabled={!selected.length} onClick={() => setStep('looks')}>选好了，挑形象 · {selected.length}/5</button>
        : <button className="feeding-primary" disabled={!!missing.length || !selected.length} onClick={() => onApply(selected.map(p => ({ id:p.id, name:p.name, look:chosen(p)! })))}>加入小票合影</button>}</footer></>;
}
