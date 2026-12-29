import type { UserProfile } from '../types';
import type { QixiMemoryBundle } from './qixiMemoryBundle';
import { parseQixiJsonObject } from './qixiJson';

export type QixiMagpieOwner = 'user' | 'char';

export interface QixiMagpie {
    id: string;
    evidenceId: string | null;
    name: string;
    memory: string;
    visualHint: string;
    owner: QixiMagpieOwner;
}

export interface QixiFinalMagpie {
    name: string;
    line: string;
    visualHint: string;
}

export interface QixiBridgeBundle {
    source: 'generated' | 'fallback';
    userMagpies: QixiMagpie[];
    charMagpies: QixiMagpie[];
    finalMagpie: QixiFinalMagpie;
    /** Combined list retained for old replay/card readers. */
    nodes: QixiMagpie[];
}

const makeMagpie = (
    evidence: QixiMemoryBundle['evidence'][number],
    memoryBundle: QixiMemoryBundle,
    owner: QixiMagpieOwner,
    index: number,
): QixiMagpie => {
    const artifact = memoryBundle.artifacts.find(item => item.evidenceIds.includes(evidence.id));
    return {
        id: `${owner}-magpie-${index + 1}`,
        evidenceId: evidence.id,
        name: artifact?.label || evidence.object || `记忆 ${index + 1}`,
        memory: evidence.fact,
        visualHint: artifact?.kind || '一小段发光文字',
        owner,
    };
};

export function createQixiBridgeFallback(memoryBundle: QixiMemoryBundle, userName = '对方'): QixiBridgeBundle {
    const usable = memoryBundle.evidence.slice(0, 8);
    const userEvidence = usable.filter((_, index) => index % 2 === 0);
    const charEvidence = usable.filter((_, index) => index % 2 === 1);
    if (!charEvidence.length && userEvidence.length > 1) charEvidence.push(userEvidence.pop()!);
    const userMagpies = userEvidence.map((item, index) => makeMagpie(item, memoryBundle, 'user', index));
    const charMagpies = charEvidence.map((item, index) => makeMagpie(item, memoryBundle, 'char', index));
    return {
        source: 'fallback',
        userMagpies,
        charMagpies,
        finalMagpie: { name: userName, line: '不会真是那个人吧。', visualHint: '对岸最后亮起的名字' },
        nodes: [...userMagpies, ...charMagpies],
    };
}

export function normalizeQixiBridgeBundle(
    value: QixiBridgeBundle | undefined,
    memoryBundle: QixiMemoryBundle,
    userName: string,
): QixiBridgeBundle {
    if (value?.userMagpies?.length && value?.charMagpies?.length && value.finalMagpie) return value;
    return createQixiBridgeFallback(memoryBundle, userName);
}

export function parseQixiBridge(raw: string, userName = '对方'): QixiBridgeBundle | null {
    const parsed = parseQixiJsonObject(raw, ['userMagpies', 'charMagpies']);
    if (!parsed) return null;
    const asList = (value: unknown): any[] => Array.isArray(value)
        ? value
        : value && typeof value === 'object' ? Object.values(value as Record<string, unknown>) : [];
    const rawUserMagpies = asList(parsed.userMagpies);
    const rawCharMagpies = asList(parsed.charMagpies);
    if (!rawUserMagpies.length || !rawCharMagpies.length) return null;
    const generatedText = (value: unknown): string => typeof value === 'string'
        ? value.replace(/\r\n/g, '\n').trim()
        : typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
    const parseSide = (items: any[], owner: QixiMagpieOwner): QixiMagpie[] => {
        return items.map((item, index): QixiMagpie => ({
            id: `${owner}-magpie-${index + 1}`,
            evidenceId: generatedText(item?.evidenceId) || null,
            name: generatedText(item?.name),
            memory: generatedText(item?.memory),
            visualHint: generatedText(item?.visualHint),
            owner,
        }));
    };
    const userMagpies = parseSide(rawUserMagpies, 'user');
    const charMagpies = parseSide(rawCharMagpies, 'char');
    if (!userMagpies.length || !charMagpies.length) return null;
    const rawFinalMagpie = parsed.finalMagpie && typeof parsed.finalMagpie === 'object' && !Array.isArray(parsed.finalMagpie)
        ? parsed.finalMagpie as Record<string, unknown>
        : null;
    if (!rawFinalMagpie) return null;
    return {
        source: 'generated',
        userMagpies,
        charMagpies,
        finalMagpie: {
            name: generatedText(rawFinalMagpie.name) || userName,
            line: generatedText(rawFinalMagpie.line),
            visualHint: generatedText(rawFinalMagpie.visualHint),
        },
        nodes: [...userMagpies, ...charMagpies],
    };
}

export async function prepareQixiBridge(
    user: UserProfile,
    memoryBundle: QixiMemoryBundle,
): Promise<QixiBridgeBundle> {
    if (memoryBundle.bridge) return normalizeQixiBridgeBundle(memoryBundle.bridge, memoryBundle, user.name);
    if (memoryBundle.source === 'fallback') return createQixiBridgeFallback(memoryBundle, user.name);
    throw new Error('缺少上一阶段生成的记忆鹊，请重新生成上一阶段的内容。');
}
