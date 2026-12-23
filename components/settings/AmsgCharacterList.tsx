import React, { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CharacterGroup, CharacterProfile } from '../../types';
import { isAmsg2EnabledForChar } from '../../utils/amsg2Tasks';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { filterCharactersByGroup, GROUP_FILTER_ALL, GROUP_FILTER_UNGROUPED, sortCharacterGroups } from '../character/CharacterGroupFilter';
import { CaretLeft, CaretRight } from '@phosphor-icons/react';
import SearchField from '../os/SearchField';
import { normalizeSearchText, searchTerms } from '../../utils/textSearch';
import { CARD_CLASS, CARD_HEADER_CLASS, CARD_META_CLASS, CARD_TITLE_CLASS, FIELD_CLASS, INLINE_BUTTON_CLASS, ROW_CLASS, ROW_SUB_CLASS, ROW_TITLE_CLASS } from '../os/fieldStyles';

const PAGE_SIZE = 12;

const CharacterRow = React.memo(function CharacterRow({ id, name, scheduleEnabled, instantDisabled, descriptionId, onConfigure }: {
  id: string;
  name: string;
  scheduleEnabled: boolean;
  instantDisabled: boolean;
  descriptionId: string;
  onConfigure?: (id: string) => void;
}) {
  return <button type="button" aria-label={`配置 ${name} 的主动消息`} aria-describedby={descriptionId} disabled={!onConfigure} onClick={() => onConfigure?.(id)} data-amsg-character-row="" className={`${ROW_CLASS} disabled:opacity-50`}>
    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-light text-base font-semibold text-primary-text" aria-hidden="true">{Array.from(name)[0] || '·'}</span>
    <span className="min-w-0 flex-1"><span className={`${ROW_TITLE_CLASS} [overflow-wrap:anywhere]`}>{name}</span><span id={descriptionId} className={`${ROW_SUB_CLASS} flex flex-wrap gap-x-1.5`}><span>主动消息：{scheduleEnabled ? '已启用' : '未启用'}<span aria-hidden="true"> ·</span></span><span>即时对话：{instantDisabled ? '单独关闭' : '跟随全局'}</span></span></span>
    <CaretRight size={16} aria-hidden="true" className="shrink-0 text-slate-400" />
  </button>;
});

function AmsgCharacterList({ characters, groups, active, onConfigure }: {
  characters: CharacterProfile[];
  groups: CharacterGroup[];
  active: boolean;
  onConfigure?: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const searching = query !== deferredQuery;
  const [group, setGroup] = useState(GROUP_FILTER_ALL);
  const [page, setPage] = useState(0);
  const prefix = useId();
  const search = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLDivElement>(null);
  const sortedGroups = useMemo(() => sortCharacterGroups(groups), [groups]);
  const knownGroups = useMemo(() => new Set(groups.map(item => item.id)), [groups]);
  const effectiveGroup = group === GROUP_FILTER_ALL || group === GROUP_FILTER_UNGROUPED || knownGroups.has(group) ? group : GROUP_FILTER_ALL;
  useEffect(() => {
    if (group !== effectiveGroup) { setGroup(effectiveGroup); setPage(0); }
  }, [group, effectiveGroup]);
  const groupCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const character of characters) {
      const key = character.groupId && knownGroups.has(character.groupId) ? character.groupId : GROUP_FILTER_UNGROUPED;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [characters, knownGroups]);
  // Normalize names once per character update, not for every typed letter.
  const names = useMemo(() => new Map(characters.map(character => [character.id, normalizeSearchText(character.name)])), [characters]);
  const candidates = useMemo(() => filterCharactersByGroup(characters, groups, effectiveGroup), [characters, groups, effectiveGroup]);
  const filtered = useMemo(() => {
    const words = searchTerms(deferredQuery);
    if (!words.length) return candidates;
    return candidates.filter(character => words.every(word => names.get(character.id)!.includes(word)));
  }, [candidates, names, deferredQuery]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  useEffect(() => { setPage(previous => Math.min(previous, pageCount - 1)); }, [pageCount]);
  const visible = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const isFiltered = effectiveGroup !== GROUP_FILTER_ALL || Boolean(deferredQuery.trim());
  const pageOptions = useMemo(() => Array.from({ length: pageCount }, (_, index) => <option key={index} value={index}>第 {index + 1} / {pageCount} 页</option>), [pageCount]);
  useLocalBackHandler(() => {
    if (document.activeElement !== search.current) return false;
    search.current?.blur();
    return true;
  }, 40, active);
  const goToPage = (next: number) => {
    setPage(next);
    heading.current?.scrollIntoView?.({ block: 'start' });
  };

  const pageButtonClass = 'grid size-11 place-items-center rounded-xl text-slate-500 hover:bg-slate-100 disabled:opacity-30';
  return <section className={CARD_CLASS} aria-label="角色设置" aria-busy={searching || undefined}>
    <div ref={heading} className={CARD_HEADER_CLASS}><h4 className={CARD_TITLE_CLASS}>当前用户的角色</h4><span className={CARD_META_CLASS}>{isFiltered ? `${filtered.length} / ${characters.length} 位` : `共 ${characters.length} 位`}</span></div>
    {characters.length > 0 && <div data-amsg-character-filters="" className="flex gap-2 pb-3">
      {groups.length > 0 && <div className="w-[44%] shrink-0"><select aria-label="角色分类" className={`${FIELD_CLASS} truncate !pl-3 !pr-2`} value={effectiveGroup} onChange={event => { setGroup(event.target.value); setPage(0); }}>
        <option value={GROUP_FILTER_ALL}>全部分类（{characters.length}）</option>
        {sortedGroups.map(item => <option key={item.id} value={item.id}>{item.name}（{groupCounts.get(item.id) ?? 0}）</option>)}
        <option value={GROUP_FILTER_UNGROUPED}>未分组（{groupCounts.get(GROUP_FILTER_UNGROUPED) ?? 0}）</option>
      </select></div>}
      <SearchField ref={search} className="flex-1" aria-label="搜索角色" placeholder="搜索角色" value={query} onChange={value => { setQuery(value); setPage(0); }} />
    </div>}
    {visible.map(character => <CharacterRow key={character.id} id={character.id} name={character.name} scheduleEnabled={isAmsg2EnabledForChar(character)}
        instantDisabled={character.activeMsg2Config?.instantChatEnabled === false} descriptionId={`${prefix}-${character.id}`} onConfigure={onConfigure} />)}
    {!visible.length && <div className="border-t border-slate-100 py-6 text-center text-[13px] text-slate-500">
      <p>{!characters.length ? '当前用户暂无角色，添加后可在此分别配置。' : deferredQuery.trim() ? '未找到匹配的角色' : '此分类暂无角色'}</p>
      {deferredQuery.trim() && effectiveGroup !== GROUP_FILTER_ALL && <button type="button" className={`${INLINE_BUTTON_CLASS} mt-2`} onClick={() => { setGroup(GROUP_FILTER_ALL); setPage(0); }}>显示全部</button>}
    </div>}
    {pageCount > 1 && <nav className="flex items-center justify-end gap-1 border-t border-slate-100 py-1.5" aria-label="角色分页">
      <button type="button" className={pageButtonClass} disabled={searching || currentPage === 0} onClick={() => goToPage(currentPage - 1)} aria-label="上一页角色"><CaretLeft size={16} aria-hidden="true" /></button>
      <label><span className="sr-only">角色页码</span><select aria-label="角色页码" className="min-h-[44px] max-w-[150px] bg-transparent px-1.5 text-xs text-slate-500" disabled={searching} value={currentPage} onChange={event => goToPage(Number(event.target.value))}>
        {pageOptions}
      </select></label>
      <button type="button" className={pageButtonClass} disabled={searching || currentPage === pageCount - 1} onClick={() => goToPage(currentPage + 1)} aria-label="下一页角色"><CaretRight size={16} aria-hidden="true" /></button>
    </nav>}
  </section>;
}

export default React.memo(AmsgCharacterList);
