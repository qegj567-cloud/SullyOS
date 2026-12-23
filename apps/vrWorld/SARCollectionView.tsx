import { trackChristmasFeature, trackSARFeature } from '../../utils/sarAnalytics';
import { trackHalloweenFeature } from '../../utils/octoberAnalytics';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Bell, BookOpen, CaretDown, CaretLeft, CaretRight, Check, Cpu, Fish, MagnifyingGlass, PawPrint, Snowflake, Stack, Train, Users } from '@phosphor-icons/react';
import type { FishingMarketState, MarketActor } from '../../utils/vrWorld/fishingMarket';
import { sarCollectionEntries, sarCollectionProgress, type SARCollectionCategory, type SARCollectionEntry } from '../../utils/vrWorld/sarCollection';
import { FishArt, FishAtlasArt } from './FishArt';
import { SARFamiliarityRoster } from './SARFamiliarityRoster';
import { SARExclusiveKeepsakes } from './SARExclusiveKeepsakes';
import type { FamiliarityNpc } from '../../utils/vrWorld/sarFamiliarity/types';
import { HalloweenCandyArt } from './KanataHalloween';
import { HALLOWEEN_COSTUMES } from '../../utils/vrWorld/kanataHalloween';
import type { HolidayTalk } from '../../utils/vrWorld/kanataHolidayScenes';
import { KanataHolidayDialogue } from './KanataHolidayDialogue';
import { ChristmasTicket } from './ChristmasTicket';
import TokenImg from '../../components/os/TokenImg';
import SearchField from '../../components/os/SearchField';
import { matchesSearch } from '../../utils/textSearch';
import { ChristmasPhotoPrint } from './ChristmasPhotoPrint';
import { CHRISTMAS_COSTUMES } from '../../utils/vrWorld/kanataChristmas';
import { ChristmasOutfit } from './KanataOutfits';
import aivenChibi from '../../assets/sar/aiven-chibi.png';

const Icons = { fish: Fish, dinosaur: PawPrint, chip: Stack, module: Cpu, halloween: BookOpen, christmas: Snowflake };
const PAGE_SIZE = 12;
function CollectionArt({ entry, size = 56, npcEnabled }: { entry: SARCollectionEntry; size?: number; npcEnabled: boolean }) {
    const Icon = Icons[entry.category];
    if (entry.photo) return <TokenImg value={entry.photo} alt="" style={{ width: size * 1.8, transform: 'rotate(-5deg)' }}/>;
    const christmasOutfit = CHRISTMAS_COSTUMES.find(c => c.id === entry.id);
    if (christmasOutfit) return <span className="kanata-xmas-swatch" style={{ width: size * 1.95, opacity: entry.collected ? 1 : .35 }}>
        {npcEnabled && <img alt="" src={aivenChibi} style={{ clipPath: christmasOutfit.clip }}/>}
        <ChristmasOutfit costume={christmasOutfit}/>
    </span>;
    if (entry.collected && entry.memory?.holiday === 'christmas') {
        if (entry.memory.phase === 'prelude') return <Train size={size} weight="duotone"/>;
        if (entry.memory.phase === 'eve') return <Bell size={size} weight="duotone"/>;
        return entry.memory.npc === 'caian' ? <ChristmasTicket width={size * 1.85}/> : <FishArt speciesId="christmas-dinosaur" size={size + 28}/>;
    }
    const costume = HALLOWEEN_COSTUMES.find(c => c.id === entry.id);
    if (costume) return <img src={`${import.meta.env.BASE_URL}kanata-halloween/${costume.file}`} alt={entry.title} style={{ width:size+28,height:size+28,objectFit:'contain',filter:entry.collected?undefined:'grayscale(1)',opacity:entry.collected?1:.35 }}/>;
    if (entry.category === 'halloween' && entry.tag === '糖果') return <span style={{opacity:entry.collected?1:.3}}><HalloweenCandyArt id={entry.id} size={size+20}/></span>;
    return entry.speciesId ? <FishAtlasArt speciesId={entry.speciesId} halloweenHat={entry.halloweenHat} christmasHat={entry.christmasHat} size={size + 28} silhouette={!entry.collected}/> : <Icon size={size} weight={entry.collected ? 'duotone' : 'thin'}/>;
}
export function SARCollectionView({ market, owner, actors, onOwnerChange, onClose, backRef, onOpenFamiliarity, npcEnabled = true }: {
    npcEnabled?: boolean;
    market: FishingMarketState; owner: MarketActor; actors: MarketActor[]; onOwnerChange: (id: string) => void; onClose: () => void;
    backRef: React.MutableRefObject<(() => boolean) | null>;
    onOpenFamiliarity?: (npc: FamiliarityNpc, sceneId?: string) => void;
}) {
    const [requestedSection, setSection] = useState<'collection' | 'roster' | 'keepsakes'>('collection');
    const [replay, setReplay] = useState<HolidayTalk | null>(null);
    const section = npcEnabled ? requestedSection : 'collection';
    useEffect(() => { if (!npcEnabled) { setSection('collection'); setKeepsakeTitle(null); } }, [npcEnabled]);
    useEffect(() => { if (section !== 'keepsakes') trackSARFeature(section); }, [section]);
    const keepsakeBack = useRef<(() => boolean) | null>(null);
    const [keepsakeTitle,setKeepsakeTitle]=useState<string|null>(null);
    const [category, setCategory] = useState<SARCollectionCategory | null>(null);
    useEffect(() => {
        if (category === 'halloween') trackHalloweenFeature('collection');
        if (category === 'christmas') trackChristmasFeature('collection');
    }, [category]);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [query, setQuery] = useState('');
    const [filter, setFilter] = useState<'all' | 'collected' | 'missing'>('all');
    const [page, setPage] = useState(0);
    const scroll = useRef<HTMLElement>(null);
    const headerBack=useRef<HTMLButtonElement>(null);
    const entries = useMemo(() => sarCollectionEntries(market, owner.id, npcEnabled), [market, owner.id, npcEnabled]);
    const progress = sarCollectionProgress(entries);
    const current = progress.find(item => item.id === category);
    useEffect(() => {
        if (category && !current) setCategory(null);
        if (!npcEnabled) setReplay(null);
    }, [category, !!current, npcEnabled]);
    const selected = entries.find(item => item.id === selectedId);
    const matches = entries.filter(item => item.category === category && (filter === 'all' || item.collected === (filter === 'collected')) && matchesSearch(`${item.title} ${item.tag} ${item.season || ''} ${item.halloweenHat ? '万圣帽 万圣节帽子' : ''} ${item.christmasHat ? '圣诞帽 圣诞节帽子' : ''}`, query));
    const pageSize = category === 'christmas' ? 15 : PAGE_SIZE;
    const pages = Math.max(1, Math.ceil(matches.length / pageSize)), currentPage = Math.min(page, pages - 1);
    const shown = matches.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
    const collected = entries.filter(item => item.collected).length;
    const goBack = () => {
        if (replay) { setReplay(null); return true; }
        if (section === 'keepsakes' && keepsakeBack.current?.()) return true;
        if (section !== 'collection') return false;
        if (selectedId) { setSelectedId(null); return true; }
        if (category) { setCategory(null); return true; }
        return false;
    };
    useEffect(() => { backRef.current = goBack; return () => { backRef.current = null; }; }, [selectedId, category, section, replay]);
    useEffect(() => { setSelectedId(null); setQuery(''); setFilter('all'); setPage(0); }, [owner.id, category]);
    useEffect(() => { setPage(0); }, [query, filter]);
    useEffect(() => { if (scroll.current) scroll.current.scrollTop = 0; }, [category, selectedId, currentPage, owner.id]);
    // Replacing a grid removes its focused button; keep Escape/Tab inside the dialog.
    useEffect(() => { headerBack.current?.focus({ preventScroll: true }); }, [category, selectedId, keepsakeTitle]);
    useEffect(() => {
        if (section !== 'collection' || replay) return;
        const target = window as Window & { render_game_to_text?: () => string };
        const render = () => JSON.stringify({ mode: 'sar-collection', ownerId: owner.id, category, selectedId, progress, page: currentPage + 1, pages, filter, entries: shown.map(({ id, title, collected, owned }) => ({ id, title, collected, owned })) });
        target.render_game_to_text = render;
        return () => { if (target.render_game_to_text === render) delete target.render_game_to_text; };
    }, [owner.id, category, selectedId, market, query, filter, currentPage, section, replay]);
    const chipProgress = (tag: string) => { const chips = entries.filter(entry => entry.category === 'chip' && entry.tag === tag); return `${chips.filter(entry => entry.collected).length} / ${chips.length}`; };

    return <>
        {replay && npcEnabled && <KanataHolidayDialogue {...replay} userName={actors.find(a => a.id === 'user')?.name || '我'} replay onClose={() => setReplay(null)}/>}
        <header className="sar-hub-header"><button ref={headerBack} type="button" onClick={() => { if (!goBack()) onClose(); }} aria-label={section==='keepsakes'&&keepsakeTitle?'返回专属纪念':section==='collection'&&selected?'返回分类图鉴':section==='collection'&&category?'返回图鉴总览':'返回随身仓库'}><ArrowLeft size={21}/></button><div><small>SAR · COLLECTION</small><h2>{section==='keepsakes'&&keepsakeTitle?keepsakeTitle:section==='collection'&&selected?selected.title:section==='collection'&&current?`${current.title}图鉴`:'收集图鉴'}</h2></div></header>
        <nav className="sar-collection-sections" aria-label="图鉴页面">
            <button type="button" aria-current={section==='collection'?'page':undefined} onClick={()=>setSection('collection')}><BookOpen size={16} weight={section==='collection'?'fill':'regular'}/>收藏</button>
            {npcEnabled && <><button type="button" aria-current={section==='keepsakes'?'page':undefined} onClick={()=>setSection('keepsakes')}><BookOpen size={16} weight={section==='keepsakes'?'fill':'regular'}/>专属纪念</button>
            <button type="button" aria-current={section==='roster'?'page':undefined} onClick={()=>setSection('roster')}><Users size={16} weight={section==='roster'?'fill':'regular'}/>名册</button></>}
        </nav>
        {section==='roster'?<SARFamiliarityRoster onOpenScene={(npc,sceneId)=>onOpenFamiliarity?.(npc,sceneId)}/>:section==='keepsakes'?<SARExclusiveKeepsakes market={market} backRef={keepsakeBack} onDetailChange={setKeepsakeTitle}/>:<>
        <main ref={scroll} className="sar-hub-warehouse sar-collection">
            <div className="sar-hub-owner"><span>正在查看</span><label><select aria-label="图鉴主人" value={owner.id} onChange={event => onOwnerChange(event.target.value)}>{actors.map(actor => <option key={actor.id} value={actor.id}>{actor.name}</option>)}</select><CaretDown size={16}/></label></div>
            {selected ? <article className="sar-collection-entry">
                {selected.photo ? <ChristmasPhotoPrint image={selected.photo} collected/> :
                    <div className={`sar-collection-large-art ${selected.collected ? 'is-collected' : ''}`}><CollectionArt entry={selected} size={100} npcEnabled={npcEnabled}/></div>}
                <div className="sar-collection-entry-status">{selected.collected ? <Check size={15}/> : <BookOpen size={15}/>}<span>{selected.collected ? '已收录' : '尚未收录'} · {selected.tag}{selected.season && ' · ' + selected.season}</span></div>
                <p>{selected.description}</p>
                {(selected.halloweenHat || selected.christmasHat) && <p>现有装扮 · {[selected.halloweenHat && '万圣帽', selected.christmasHat && '圣诞帽'].filter(Boolean).join('、')}</p>}
                <div className="sar-collection-source"><strong>获得方式</strong><p>{selected.source}</p></div>
                {selected.collected && selected.memory && <button type="button" className="sar-hub-setting-action" onClick={() => setReplay(selected.memory || null)}>重看{current?.title}对话</button>}
                {selected.collected && !selected.memory && !selected.photo && selected.tag !== '装扮' && <p className="sar-collection-owned">当前持有 {selected.owned} 件{selected.owned === 0 ? ' · 已用掉或转出，收集记录保留' : ''}</p>}
            </article> : !category ? <>
                <div className="sar-collection-total"><BookOpen size={29} weight="light"/><div><p><strong>{collected}</strong><span>/ {entries.length} 种</span></p><small>已经收录的相遇</small></div></div>
                <div className="sar-collection-categories">{progress.map(item => { const Icon = Icons[item.id]; return <button type="button" key={item.id} aria-label={`${item.title}图鉴 · 已收录 ${item.collected} / ${item.total} 种`} onClick={() => setCategory(item.id)}>
                    <span className={`sar-collection-category-icon is-${item.id}`}><Icon size={29} weight="duotone"/></span><div><span><strong>{item.title}</strong><small>{item.collected} / {item.total}</small></span><p>{item.description}</p><i role="progressbar" aria-label={`${item.title}收集进度`} aria-valuemin={0} aria-valuemax={item.total} aria-valuenow={item.collected}><b style={{ width: `${item.total ? item.collected / item.total * 100 : 0}%` }}/></i></div><CaretRight size={16}/>
                </button>; })}</div>
                <p className="sar-hub-muted sar-collection-footnote">同一种物品只点亮一次。用掉或转让后，收录记录仍会留下。</p>
            </> : <>
                <div className="sar-collection-category-progress"><strong>{current?.collected}<small> / {current?.total} 种已收录</small></strong>{category === 'chip' && <span>变体 {chipProgress('变体芯片')} · 故事 {chipProgress('故事芯片')}</span>}</div>
                {category === 'chip' && owner.id !== 'user' && <p className="sar-hub-muted">角色短篇演绎使用的临时芯片不计入永久收集。</p>}
                <div className="sar-collection-controls"><label><MagnifyingGlass size={16}/><SearchField icon={false} className="flex-1 self-stretch" inputClassName="h-full" aria-label="搜索图鉴" placeholder={category === 'fish' ? '搜名称、帽子、冬季或稀有度' : '找一找…'} value={query} onChange={setQuery}/></label><select aria-label="图鉴收录状态" value={filter} onChange={event => setFilter(event.target.value as typeof filter)}><option value="all">全部</option><option value="collected">已收录</option><option value="missing">未收录</option></select></div>
                {shown.length ? <div className="sar-hub-items">{shown.map(entry => <button type="button" key={entry.id} className={`sar-hub-item sar-collection-item ${entry.collected ? 'is-collected' : 'is-missing'}`} onClick={() => setSelectedId(entry.id)} aria-label={`${entry.title} · ${entry.collected ? '已收录' : '尚未收录'}`}>
                    <span className={`sar-hub-item-art is-${entry.category}`}><CollectionArt entry={entry} size={35} npcEnabled={npcEnabled}/>{entry.collected && <Check className="sar-collection-tick" size={14}/>}</span><strong>{entry.title}</strong><small>{entry.category === 'fish' ? [entry.season ? '冬季' : '', entry.tag].filter(Boolean).join(' · ') : entry.collected ? '已收录' : '尚未收录'}</small>
                </button>)}</div> : <p className="sar-collection-no-results">{query.trim() ? '未找到匹配的条目。' : filter === 'missing' ? '这一类已经集齐了。' : '还没有收录这类物品。'}</p>}
                {pages > 1 && <nav className="sar-collection-pages" aria-label="图鉴翻页"><button type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)} aria-label="上一页图鉴"><CaretLeft size={16}/></button><span>{currentPage + 1} / {pages}</span><button type="button" disabled={currentPage === pages - 1} onClick={() => setPage(currentPage + 1)} aria-label="下一页图鉴"><CaretRight size={16}/></button></nav>}
            </>}
        </main></> }
    </>;
}
