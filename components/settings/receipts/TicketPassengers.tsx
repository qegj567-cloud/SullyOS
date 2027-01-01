import React, { useDeferredValue, useMemo, useState } from 'react';
import { Check, Plus, X } from '@phosphor-icons/react';
import type { FigureOwners, Person } from '../../../utils/figureShelf';
import { matchesSearch } from '../../../utils/textSearch';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL } from '../../character/CharacterGroupFilter';
import SearchField from '../../os/SearchField';
import TokenImg from '../../os/TokenImg';

const PAGE = 24;

export function PassengerAvatar({ person }: { person: Person }) {
    return <span className="ticket-avatar" aria-hidden="true">{Array.from(person.name)[0]}
        {person.avatar && <TokenImg value={person.avatar} loading="lazy" hideOnError alt="" />}
    </span>;
}

export default function TicketPassengers({ owners, people, initial, onApply }: {
    owners: FigureOwners; people: Person[]; initial: string[]; onApply: (ids: string[]) => void;
}) {
    const [ids,setIds] = useState(initial);
    const [query,setQuery] = useState('');
    const [group,setGroup] = useState(GROUP_FILTER_ALL);
    const [page,setPage] = useState(0);
    const search = useDeferredValue(query);
    const { characters = [], characterGroups = [] } = owners;
    const results = useMemo(() => {
        const members = new Set(filterCharactersByGroup(characters,characterGroups,group).map(c => 'char-'+c.id));
        return people.filter(p => (p.isUser || members.has(p.id)) && matchesSearch(p.isUser ? p.name+' 我自己' : p.name, search));
    }, [characters,characterGroups,people,group,search]);
    const selected = ids.map(id => people.find(p=>p.id===id)).filter((p):p is Person=>!!p);
    const pages = Math.ceil(results.length / PAGE);
    function toggle(id: string) {
        setIds(prev => prev.includes(id) ? prev.filter(key=>key!==id) : prev.length<3 ? [...prev,id] : prev);
    }
    return <>
        <div className="express-picker">
            <div className="express-seats" aria-label="已选成员">
                {[0,1,2].map(i => {
                    const person = selected[i];
                    return person ? <button key={person.id} type="button" onClick={()=>toggle(person.id)} aria-label={'移除'+person.name}>
                        <PassengerAvatar person={person}/><span>{person.name}</span><X size={12} weight="bold"/>
                    </button> : <span key={i}>空位 {i+1}</span>;
                })}
            </div>
            <SearchField aria-label="搜索角色" placeholder="搜索角色" dismissOutside inputClassName="" value={query}
                onChange={value=>{setQuery(value);setPage(0);}}/>
            <CharacterGroupFilterBar characters={characters} groups={characterGroups} className="express-filter"
                value={group} onChange={value=>{setGroup(value);setPage(0);}} />
        </div>
        <div className="express-roster overflow-y-auto" key={JSON.stringify([group,search,page])}>
            <p>{ids.length===3 ? '已坐满，点上方的名字可移除。' : '包括自己共选 1–3 人，按点选顺序入座。'}</p>
            {results.slice(page*PAGE,(page+1)*PAGE).map(person=>{
                const pos=ids.indexOf(person.id);
                return <button type="button" key={person.id} aria-pressed={pos>=0} aria-label={person.name+(person.isUser?'（我）':'')}
                    disabled={pos<0 && ids.length===3} onClick={()=>toggle(person.id)}>
                    <PassengerAvatar person={person}/><span>{person.name}</span>
                    {person.isUser && <small>我</small>}
                    {pos>=0 ? <b><Check size={15} weight="bold"/>0{pos+1}</b> : <Plus size={17}/>}
                </button>;
            })}
            {!results.length && <p role="status">没有找到匹配的角色。{group!==GROUP_FILTER_ALL &&
                <button type="button" onClick={()=>{setGroup(GROUP_FILTER_ALL);setPage(0);}}>查看全部分组</button>}</p>}
        </div>
        {pages>1 && <nav className="express-pages" aria-label="角色翻页">
            <button type="button" disabled={!page} onClick={()=>setPage(page-1)}>上一页</button>
            <span>{page+1} / {pages}　·　{results.length} 人</span>
            <button type="button" disabled={page+1>=pages} onClick={()=>setPage(page+1)}>下一页</button>
        </nav>}
        <footer><button className="feeding-primary" type="button" disabled={!selected.length}
            onClick={()=>onApply(selected.map(p=>p.id))}>确认合影 · {selected.length}/3</button></footer>
    </>;
}
