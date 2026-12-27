import React, { useEffect, useState } from 'react';
import type { Task } from '../../types';
import { getLocalDateKey } from '../../utils/localDate';
import { matchesSearch } from '../../utils/textSearch';
import SearchField from '../os/SearchField';

export const PAGE_SIZE = 24;
export function ContractPager({page, count, onPage}: {page:number; count:number; onPage:(n:number)=>void}) {
    const pages = Math.ceil(count / PAGE_SIZE);
    if (pages < 2) return null;
    return <nav aria-label="翻页" className="tc-pager">
        <button disabled={page === 0} onClick={()=>onPage(page-1)}>‹ 上一页</button>
        <span>第 {page+1} / {pages} 页</span>
        <button disabled={page+1 >= pages} onClick={()=>onPage(page+1)}>下一页 ›</button>
    </nav>;
}

export default function ContractChronicle({tasks, renderTask, focusId, onFocused}: {onFocused?:()=>void; focusId?:string; tasks: Task[]; renderTask:(t:Task)=>React.ReactNode}) {
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(0);
    useEffect(() => {
        if (!focusId) return;
        const index = tasks.findIndex(t=>t.id===focusId);
        if (index>=0) { setSearch(''); setPage(Math.floor(index/PAGE_SIZE)); }
    },[focusId, tasks]);
    const filtered = tasks.filter(t=>matchesSearch(t.title, search));
    const current = Math.min(page, Math.max(0,Math.ceil(filtered.length/PAGE_SIZE)-1));
    useEffect(()=>{
        if (!focusId) return;
        const row = document.getElementById('time-contract-quest-'+focusId);
        if (row) { row.scrollIntoView?.({block:'center'}); row.focus({preventScroll:true}); onFocused?.(); }
    },[current,focusId,onFocused]);
    let month = '';
    return <section className="tc-chronicle-card">
        <header className="tc-chronicle-toggle">
            <strong>履约册</strong><span>已共同履约 {tasks.length} 项　· 拆封 {tasks.filter(t=>t.pactKind==='capsule').length} 封</span>
        </header>
        <div>{(tasks.length > 20 || search) && <SearchField className="tc-search-field" inputClassName="tc-search" aria-label="搜索履约册" placeholder="搜索约定" value={search}
            onChange={value=>{setSearch(value); setPage(0);}} />}
            {filtered.slice(current*PAGE_SIZE,(current+1)*PAGE_SIZE).map(t=>{
                const date = getLocalDateKey(new Date(t.completedAt ?? t.createdAt));
                const next = date.slice(0,7);
                const heading = month !== next; month = next;
                return <React.Fragment key={t.id}>{heading && <h3 className="tc-chronicle-month">{next.slice(0,4)} 年 {Number(next.slice(5))} 月</h3>}
                    <div className="tc-chronicle-entry"><small>已履约 · {date.slice(5).replace('-', '.')}</small>{renderTask(t)}</div></React.Fragment>;
            })}
            {!filtered.length && <p className="tc-empty">{tasks.length ? '未找到匹配的约定' : '完成的约定会收在这里'}</p>}
            <ContractPager page={current} count={filtered.length} onPage={setPage} />
        </div>
    </section>;
}
