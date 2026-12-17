import type {CharacterGroup, CharacterProfile} from '../../types';
import {filterCharactersByGroup, GROUP_FILTER_ALL} from '../../components/character/CharacterGroupFilter';
import {characterRemark} from '../characterRemark';
import type {PetState} from './state';
import {isSelfPet} from './self';

export type RosterFilterTab = 'all' | 'active' | 'vector' | 'recent';

export function normalizeRosterQuery(query: string): string {
    return (query || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function hasVectorCostume(char: Pick<CharacterProfile, 'chibiStudio'>): boolean {
    return Boolean(char.chibiStudio?.vectorPet?.project);
}

export function filterPetRoster(
    characters: CharacterProfile[],
    groups: CharacterGroup[],
    state: Pick<PetState, 'active' | 'pets' | 'recentIds'>,
    options: {query?: string; groupId?: string; tab?: RosterFilterTab} = {},
): CharacterProfile[] {
    const groupId = options.groupId || GROUP_FILTER_ALL;
    const tab = options.tab || 'all';
    const tokens = normalizeRosterQuery(options.query || '').split(' ').filter(Boolean);

    let pool = filterCharactersByGroup(characters, groups, groupId);

    if (tab === 'active') {
        const activeSet = new Set(state.active);
        pool = pool.filter(c => activeSet.has(c.id));
    } else if (tab === 'vector') {
        pool = pool.filter(hasVectorCostume);
    } else if (tab === 'recent') {
        const order = new Map<string, number>();
        (state.recentIds || []).forEach((id, idx) => order.set(id, idx));
        Object.keys(state.pets || {}).forEach((id) => {
            if (!order.has(id)) order.set(id, 100 + order.size);
        });
        pool = pool
            .filter(c => order.has(c.id) || state.active.includes(c.id))
            .sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999));
    }

    if (tokens.length > 0) {
        pool = pool.filter(c => {
            const hay = normalizeRosterQuery([c.name, isSelfPet(c.id)?'自己 我 本人':characterRemark(c.description)].join(' '));
            return tokens.every(tok => hay.includes(tok));
        });
    }

    // Active companions gently float to the top when viewing 'all' without hiding original order.
    if (tab === 'all' && tokens.length === 0) {
        const activeRank = new Map(state.active.map((id, i) => [id, i]));
        return [...pool].sort((a, b) => {
            const ra = isSelfPet(a.id) ? -1 : activeRank.get(a.id) ?? 99;
            const rb = isSelfPet(b.id) ? -1 : activeRank.get(b.id) ?? 99;
            return ra - rb;
        });
    }
    return pool;
}

export interface VirtualSlice {
    start: number;
    end: number;
    offsetY: number;
    totalHeight: number;
}

/**
 * Fixed-height virtual windowing so 300–1000 characters never mount hundreds of avatar / blob decoders at once.
 */
export function sliceVirtualRoster(
    totalItems: number,
    scrollTop: number,
    viewportHeight: number,
    rowHeight = 68,
    overscan = 5,
): VirtualSlice {
    const safeTotal = Math.max(0, totalItems);
    const safeRow = Math.max(24, rowHeight);
    const safeView = Math.max(safeRow, viewportHeight || 420);
    const totalHeight = safeTotal * safeRow;
    if (safeTotal === 0) return {start: 0, end: 0, offsetY: 0, totalHeight: 0};
    const first = Math.max(0, Math.floor(Math.max(0, scrollTop) / safeRow) - overscan);
    const visibleCount = Math.ceil(safeView / safeRow) + overscan * 2;
    const end = Math.min(safeTotal, first + visibleCount);
    return {
        start: first,
        end,
        offsetY: first * safeRow,
        totalHeight,
    };
}
