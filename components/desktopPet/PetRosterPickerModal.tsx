import React, {useEffect, useMemo, useRef, useState} from 'react';
import {MagnifyingGlass, Sparkle, X} from '@phosphor-icons/react';
import type {CharacterGroup, CharacterProfile} from '../../types';
import {CharacterGroupFilterBar, GROUP_FILTER_ALL} from '../character/CharacterGroupFilter';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import {
    filterPetRoster,
    hasVectorCostume,
    sliceVirtualRoster,
    type RosterFilterTab,
} from '../../utils/desktopPet/rosterFilter';
import type {PetState} from '../../utils/desktopPet/state';
import {isSelfPet} from '../../utils/desktopPet/self';
import PetFigure from './PetFigure';

const ROW_HEIGHT = 72;
// Counting members scans the whole roster for each group. Scrolling the
// window or typing in the search box doesn't change those counts.
const RosterGroups = React.memo(CharacterGroupFilterBar);

export const PetRosterPickerModal: React.FC<{
    open: boolean;
    onClose: () => void;
    characters: CharacterProfile[];
    groups: CharacterGroup[];
    state: PetState;
    targetSlot: number | null;
    onToggleChar: (char: CharacterProfile) => void;
    onPickForSlot: (slotIndex: number, char: CharacterProfile) => void;
}> = ({open, onClose, characters, groups, state, targetSlot, onToggleChar, onPickForSlot}) => {
    const [query, setQuery] = useState('');
    const [tab, setTab] = useState<RosterFilterTab>('all');
    const [groupId, setGroupId] = useState<string>(GROUP_FILTER_ALL);
    const [scrollRow, setScrollRow] = useState(0);
    const [viewportH, setViewportH] = useState(380);
    const searchRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const dialogRef = useRef<HTMLDivElement>(null);

    React.useLayoutEffect(() => {
        if (!open) return;
        setScrollRow(0);
        if (listRef.current) listRef.current.scrollTop = 0;
    }, [open, tab, groupId, query]);

    useEffect(() => {
        if (!open || !listRef.current) return;
        // Focus the shell just once. Moving focus on every search keystroke
        // dismisses the on-screen keyboard and resizes the list again.
        dialogRef.current?.focus();
        setViewportH(listRef.current.clientHeight || 380);
        if (typeof ResizeObserver === 'undefined') return;
        const obs = new ResizeObserver(entries => {
            const h = entries[0]?.contentRect.height;
            if (h && h > 40) setViewportH(h);
        });
        obs.observe(listRef.current);
        return () => obs.disconnect();
    }, [open]);

    useLocalBackHandler(
        () => {
            if (document.activeElement === searchRef.current) {
                searchRef.current?.blur();
                return true;
            }
            onClose();
            return true;
        },
        75,
        open,
    );

    const vectorCount = useMemo(() => open ? characters.filter(hasVectorCostume).length : 0, [open, characters]);

    const filtered = useMemo(
        () => open ? filterPetRoster(characters, groups, state, {query, groupId, tab}) : [],
        [open, characters, groups, state, query, groupId, tab],
    );

    if (!open) return null;

    const virtual = sliceVirtualRoster(filtered.length, scrollRow * ROW_HEIGHT, viewportH, ROW_HEIGHT, 5);
    const visibleItems = filtered.slice(virtual.start, virtual.end);
    const slotOccupantId = targetSlot !== null ? state.active[targetSlot] : undefined;

    const filterTabs: Array<{id: RosterFilterTab; label: string; count?: number}> = [
        {id: 'all', label: '全部', count: characters.length},
        {id: 'active', label: '出勤中', count: state.active.length},
        {id: 'vector', label: '动态造型', count: vectorCount},
        {id: 'recent', label: '常玩'},
    ];

    return (
        <div
            className="pet-sheet-backdrop"
            role="presentation"
            onClick={e => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div
                ref={dialogRef}
                tabIndex={-1}
                role="dialog"
                aria-modal="true"
                aria-label={targetSlot !== null ? `为 ${targetSlot + 1} 号位挑选伙伴` : '管理出勤伙伴'}
                className="pet-sheet"
            >
                <header className="pet-sheet-head">
                    <div>
                        <h2>{targetSlot !== null ? `挑选 ${targetSlot + 1} 号位伙伴` : '出勤伙伴名册'}</h2>
                        <small>已出勤 {state.active.length} / 3 · 共 {characters.length} 位伙伴</small>
                    </div>
                    <button type="button" className="pet-icon-btn" onClick={onClose} aria-label="关闭伙伴名册">
                        <X size={18} weight="bold"/>
                    </button>
                </header>

                <div className="pet-search-bar">
                    <MagnifyingGlass size={16} aria-hidden="true"/>
                    <input
                        ref={searchRef}
                        type="search"
                        value={query}
                        onChange={e => setQuery(e.target.value)}
                        onKeyDown={e => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing) searchRef.current?.blur();
                        }}
                        placeholder="搜索自己、角色名或备注…"
                        aria-label="搜索角色"
                    />
                    {query && (
                        <button type="button" className="pet-search-clear" onClick={() => setQuery('')} aria-label="清空搜索词">
                            清空
                        </button>
                    )}
                </div>

                <div className="pet-chip-rail" role="tablist" aria-label="伙伴状态筛选">
                    {filterTabs.map(item => (
                        <button
                            type="button"
                            key={item.id}
                            role="tab"
                            aria-selected={tab === item.id}
                            aria-pressed={tab === item.id}
                            onClick={() => setTab(item.id)}
                        >
                            <span>{item.label}</span>
                            {item.count !== undefined && <small>{item.count}</small>}
                        </button>
                    ))}
                </div>

                {groups.length > 0 && (
                    <div className="pet-group-rail">
                        <RosterGroups
                            characters={characters}
                            groups={groups}
                            value={groupId}
                            onChange={setGroupId}
                        />
                    </div>
                )}

                <div
                    ref={listRef}
                    className="pet-virtual-list"
                    onScroll={e => setScrollRow(Math.floor(Math.max(0, e.currentTarget.scrollTop) / ROW_HEIGHT))}
                >
                    {filtered.length === 0 ? (
                        <div className="pet-empty-box">
                            <p>{query ? '没有找到匹配的角色，换个关键词试试吧。' : '当前筛选下还没有伙伴喔。'}</p>
                        </div>
                    ) : (
                        <div className="pet-virtual-spacer" style={{height: virtual.totalHeight}}>
                            <div className="pet-virtual-window" style={{transform: `translateY(${virtual.offsetY}px)`}}>
                                {visibleItems.map(c => {
                                    const activeIdx = state.active.indexOf(c.id);
                                    const isActive = activeIdx !== -1;
                                    const isVector = hasVectorCostume(c);
                                    const isSlotTarget = slotOccupantId === c.id;
                                    const full = !isActive && state.active.length >= 3 && targetSlot === null;

                                    return (
                                        <div className={'pet-row' + (isActive ? ' is-active' : '')} key={c.id} style={{height: ROW_HEIGHT}}>
                                            <div className="pet-person">
                                                <PetFigure char={c}/>
                                                <div className="pet-person-meta">
                                                    <b>{isSelfPet(c.id) && c.name!=='自己'?'自己 · '+c.name:c.name}</b>
                                                    <div className="pet-person-tags">
                                                        {isActive && <span className="pet-badge active">{activeIdx + 1}号出勤</span>}
                                                        {isVector ? (
                                                            <span className="pet-badge vector">
                                                                <Sparkle size={11} weight="fill"/> 动态矢量
                                                            </span>
                                                        ) : (
                                                            <span className="pet-badge subtle">{isSelfPet(c.id)?'可捏自己的造型':'手办形象'}</span>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                            {targetSlot !== null ? (
                                                <button
                                                    type="button"
                                                    className={isSlotTarget ? '' : 'pet-primary'}
                                                    disabled={isActive && !isSlotTarget}
                                                    onClick={() => {
                                                        if (isSlotTarget) onToggleChar(c);
                                                        else onPickForSlot(targetSlot, c);
                                                        onClose();
                                                    }}
                                                >
                                                    {isSlotTarget ? '休息' : isActive ? `已在${activeIdx + 1}号` : slotOccupantId ? '换上' : '加入'}
                                                </button>
                                            ) : (
                                                <button
                                                    type="button"
                                                    aria-pressed={isActive}
                                                    disabled={full}
                                                    onClick={() => onToggleChar(c)}
                                                >
                                                    {isActive ? '已出勤' : full ? '已满3位' : '加入'}
                                                </button>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
