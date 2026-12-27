import React, { useState } from 'react';
import type { Anniversary } from '../../types';
import { useOS } from '../../context/OSContext';
import { ContractPager, PAGE_SIZE } from './ContractChronicle';
import OverflowRow from '../os/OverflowRow';
import SearchField from '../os/SearchField';
import { matchesSearch } from '../../utils/textSearch';

export default function AnniversaryChoices({ events, children }: { events: Anniversary[]; children: (event: Anniversary) => React.ReactNode }) {
    const { characters } = useOS();
    const [query, setQuery] = useState('');
    const [role, setRole] = useState('');
    const [page, setPage] = useState(0);
    const searchable = events.length > 10;
    const ids = new Set(events.map(event => event.charId));
    const rows = searchable ? events.filter(e => (!role || e.charId === role) && matchesSearch(e.title, query)) : events;
    const current = Math.min(page, Math.max(0, Math.ceil(rows.length / PAGE_SIZE) - 1));
    return <>
        {searchable && (
            <div className="tc-choice-filter flex flex-col gap-2">
                <SearchField
                    inputClassName="tc-choice-search w-full min-h-[36px] rounded-xl border border-[#dfd7cb] bg-white px-3 py-1.5 text-xs text-[#4b3d37] placeholder:text-[#9c8e82] outline-none focus:border-[#688da8]"
                    aria-label="搜索小卡纪念日"
                    placeholder="搜索纪念日"
                    value={query}
                    onChange={value => { setQuery(value); setPage(0); }}
                />
                <OverflowRow role="group" aria-label="筛选纪念日角色" wrapperClassName="w-full" className="tc-choice-roles flex gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                    {[{ id: '', name: '全部角色' }, ...characters.filter(c => ids.has(c.id))].map(c => {
                        const selected = role === c.id;
                        return (
                            <button
                                type="button"
                                className={`shrink-0 rounded-full border px-3 py-1 text-xs transition-colors ${selected ? 'bg-[#4b4136] border-[#4b4136] text-white font-semibold' : 'bg-[#f8f5ef] border-[#e2dad0] text-[#685a49]'}`}
                                key={c.id}
                                aria-pressed={selected}
                                onClick={() => { setRole(c.id); setPage(0); }}
                            >
                                {c.name}
                            </button>
                        );
                    })}
                </OverflowRow>
            </div>
        )}
        {rows.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE).map(children)}
        {!rows.length && searchable && <small className="tc-choice-empty block py-3 text-center text-xs text-[#8a7a66]">未找到匹配的纪念日</small>}
        <ContractPager page={current} count={rows.length} onPage={setPage} />
    </>;
}
