import { getLocalDateKey } from '../localDate';
import { addCatchToState, type FishingMarketState } from './fishingMarket';
import type { SARDialogueSpeaker } from './sarClub';
import { isChristmasPhotoRef } from './kanataChristmasMedia';

export type ChristmasCostumePart = 'hat' | 'beard' | 'cape' | 'tree';
export interface ChristmasCostume {
    id: string;
    name: string;
    parts: readonly ChristmasCostumePart[];
    clip?: string;
}
export const CHRISTMAS_COSTUMES: readonly ChristmasCostume[] = [
    { id: 'santa-hat', name: '圣诞红帽', parts: ['hat'] },
    { id: 'santa-beard', name: '圣诞老爷爷', parts: ['hat', 'beard'] },
    { id: 'santa-cape', name: '蝴蝶结披肩', parts: ['cape'] },
    { id: 'santa-suit', name: '圣诞小披风', parts: ['hat', 'cape'] },
    { id: 'santa-tree', name: '会走路的圣诞树', parts: ['tree'], clip: 'ellipse(25% 22% at 50% 52%)' },
];

export const CHRISTMAS_PHASES = ['prelude', 'eve', 'christmas'] as const;
export type ChristmasPhase = typeof CHRISTMAS_PHASES[number];
export const CHRISTMAS_TITLES = { prelude: '圣诞筹备', eve: '平安夜', christmas: '圣诞节' } as const;
export const CHRISTMAS_EVE = '2026-12-24';

/** This event follows the player's wall clock, including the noon change on the 24th. */
export function christmasPhase(now = new Date()): ChristmasPhase | null {
    const day = getLocalDateKey(now);
    if (day === '2026-12-25') return 'christmas';
    if (day === CHRISTMAS_EVE && now.getHours() >= 12) return 'eve';
    return day >= '2026-12-21' && day <= CHRISTMAS_EVE ? 'prelude' : null;
}

export interface KanataChristmasState {
    version: 1;
    // Existing saves already use completed for the two Christmas Day gift receipts.
    completed: SARDialogueSpeaker[];
    // The final print is immutable and independent of later costume or character edits.
    photo?: string;
    prelude?: SARDialogueSpeaker[];
    eve?: SARDialogueSpeaker[];
    // Early saves have only receipts. A null selection means the player took the outfit off.
    costumes?: Record<string, string | null>;
    collectedCostumes?: string[];
}

export const isKanataChristmas = (day = getLocalDateKey()) => day >= '2026-12-20' && day <= '2026-12-25';

export function christmasCompleted(event: KanataChristmasState | undefined, phase: ChristmasPhase): readonly SARDialogueSpeaker[] {
    return event?.[phase === 'christmas' ? 'completed' : phase] ?? [];
}

export function validateChristmas(value: KanataChristmasState) {
    const known = (id: unknown) => CHRISTMAS_COSTUMES.some(costume => costume.id === id);
    const valid = (ids: unknown) => Array.isArray(ids) && ids.every(id => id === 'caian' || id === 'aiven')
        && new Set(ids).size === ids.length;
    if (!value || value.version !== 1 || !valid(value.completed)
        || (value.photo !== undefined && (!isChristmasPhotoRef(value.photo) || value.completed.length !== 2))
        || (value.prelude !== undefined && !valid(value.prelude))
        || (value.eve !== undefined && !valid(value.eve))
        || (value.costumes !== undefined && (!value.costumes || typeof value.costumes !== 'object'
            || Array.isArray(value.costumes) || Object.values(value.costumes).some(id => id !== null && !known(id))))
        || (value.collectedCostumes !== undefined && (!Array.isArray(value.collectedCostumes)
            || !value.collectedCostumes.every(known) || new Set(value.collectedCostumes).size !== value.collectedCostumes.length))) {
        throw new Error('圣诞节收藏无法读取，请先备份。原存档已保留。');
    }
}

export function assignChristmasCostume(state: FishingMarketState, actorId: string, mode: 'initial' | 'change' | 'remove', at = Date.now(), random = Math.random): FishingMarketState {
    if (!isKanataChristmas(getLocalDateKey(new Date(at)))) return state;
    const event = state.kanataChristmas;
    const costumes = event?.costumes ?? {};
    const previous = Object.prototype.hasOwnProperty.call(costumes, actorId) ? costumes[actorId] : undefined;
    if ((mode === 'initial' && previous !== undefined) || (mode === 'remove' && previous === null)) return state;
    const choices = CHRISTMAS_COSTUMES.filter(costume => costume.id !== previous);
    const selected = mode === 'remove' ? null : choices[Math.min(choices.length - 1, Math.max(0, Math.floor(random() * choices.length)))].id;
    const collected = event?.collectedCostumes ?? [];
    return { ...state, kanataChristmas: {
        ...event, version: 1, completed: event?.completed ?? [],
        costumes: { ...costumes, [actorId]: selected },
        collectedCostumes: selected && !collected.includes(selected) ? [...collected, selected] : collected,
    } };
}

export function finishChristmasDialogue(state: FishingMarketState, npc: SARDialogueSpeaker, userName: string, at = Date.now(),
    phase = christmasPhase(new Date(at))): FishingMarketState {
    // A conversation started before noon must never finish the next episode or grant its gift.
    if (!phase || phase !== christmasPhase(new Date(at))) return state;
    const completed = christmasCompleted(state.kanataChristmas, phase);
    if (completed.includes(npc)) return state;
    if (phase !== 'christmas') return { ...state, kanataChristmas: {
        version: 1, completed: [], ...state.kanataChristmas, [phase]: [...completed, npc],
    } };
    const next = npc === 'aiven' ? addCatchToState(state, {
        id: 'kanata-christmas-2026-bell-dino', speciesId: 'christmas-dinosaur', ownerId: 'user', ownerName: userName,
        caughtAt: at, origin: { kind: 'gift', actorId: 'aiven', actorName: '艾文', at },
        weather: 'snow', weatherLabel: '圣诞节的礼物', weatherSource: 'simulated', sizeCm: 12, quality: 3,
    }) : state;
    return { ...next, kanataChristmas: { ...next.kanataChristmas, version: 1, completed: [...completed, npc] } };
}
