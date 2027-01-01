import type { APIConfig, CharacterProfile, DialogueApiConfig } from '../../types';
import { resolveAuxiliaryApi } from '../apiSlots';
import { SESSION_SPACE_ID } from '../userSpaces';
import { DB, openDB } from '../db';
import { isMessageSemanticallyRelevant } from '../messageFormat';
import { visitPrivateMessages } from '../privateMessagePages';
import { processNewMessagesWithAutoArchive } from './autoArchive';
import { startTimelineChecks } from './checkQueue';
import { getReliableMemoryPalaceHighWaterMark } from './highWaterMark';
import { hasRunnableMemoryPalaceLlm, resumeCheckAfterMemoryWork } from './pipeline';
import type { EmbeddingConfig } from './types';
import { resolveMemoryPalaceWaterline } from './waterline';

interface State {
    character: (id: string) => CharacterProfile | undefined;
    config: { embedding: EmbeddingConfig; lightLLM: DialogueApiConfig; manualMaintenance?: boolean };
    api: APIConfig;
    userName: string;
}

function automatic(c?: CharacterProfile) {
    return !!(c?.memoryPalaceEnabled && c.autoArchiveEnabled);
}

/** Cache counts, never messages. Deletion may overestimate the count. The
 * existing extraction pipeline always verifies the actual range before billing. */
export function createTimelineCheck(state: () => State) {
    const tails = new Map<string,{ waterline: number; through: number; count: number }>();
    return async (id: string): Promise<'done' | 'later'> => {
        const { character, config } = state();
        const char = character(id);
        if (!char || !automatic(char)) { tails.delete(id); return 'done'; }
        if (config.manualMaintenance) return 'later';
        const { hotZoneSize, bufferThreshold } = resolveMemoryPalaceWaterline(char.memoryPalaceWaterline);
        const required = hotZoneSize + bufferThreshold;
        const waterline = await getReliableMemoryPalaceHighWaterMark(id);
        const previous = tails.get(id);
        let count = previous?.waterline === waterline ? previous.count : 0;
        let through = previous?.waterline === waterline ? previous.through : waterline;
        const stop = new AbortController();
        await visitPrivateMessages(await openDB(), id, through, message => {
            through = Math.max(through, message.id);
            if (isMessageSemanticallyRelevant(message) && ++count >= required) stop.abort();
        }, stop.signal);
        if (count < required) {
            tails.set(id, { waterline, through, count });
            return 'done';
        }
        tails.delete(id);
        // Recheck the switch and credentials after yielding during a large read.
        const live = await DB.getCharacter(id);
        const { api, config: latest, userName } = state();
        if (!live || !automatic(live)) return 'done';
        const emb = latest.embedding;
        const llm = resolveAuxiliaryApi(latest.lightLLM, api);
        if (latest.manualMaintenance || !emb?.baseUrl || !emb.apiKey || !hasRunnableMemoryPalaceLlm(llm)) return 'later';
        const result = await processNewMessagesWithAutoArchive([], id, live.name, emb, llm, userName, false);
        if (result?.skipReason === 'lock') resumeCheckAfterMemoryWork(id);
        if (result?.skipReason === 'threshold' || result?.skipReason === 'hot_zone') return 'done';
        // A model returning no new memories can still complete a batch. A cloud
        // handoff, parse failure, held lock or failed vector write cannot.
        return result?.autoArchive && result.autoArchive.hideBeforeMessageId > waterline ? 'done' : 'later';
    };
}

export function installTimelineChecks(state: () => State) {
    const check = createTimelineCheck(state);
    return startTimelineChecks(id => automatic(state().character(id)), async id => {
        // Two tabs can resume the same pending marker. Serialize before reading
        // the authoritative waterline so the second one sees the first one's work.
        if (typeof navigator !== 'undefined' && navigator.locks?.request) {
            return await navigator.locks.request('sullyos:memory-check:' + SESSION_SPACE_ID + ':' + id, () => check(id));
        }
        return check(id);
    });
}
