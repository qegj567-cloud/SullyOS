import type { Message, StoryTheaterEntry, StoryWorldFact } from '../types';
import { runMemoryTransaction, txRequest } from './memoryPalace/db';
import { storyTheaterThreadId } from './storyTheater';
import { factId, storyWorldFacts, worldEdits } from './storyWorld';

/** Manual corrections belong to the floor visible at save time. Do not copy a
 * whole state snapshot onto that floor or resurrect facts removed upstream. */
export async function saveStoryWorld(entry: StoryTheaterEntry, history: Message[], draft: StoryWorldFact[]) {
    const before = storyWorldFacts(entry, history);
    const edits = worldEdits(before, draft);
    let result!: StoryTheaterEntry;
    await runMemoryTransaction(['story_theaters', 'messages'], async tx => {
        const stories = tx.objectStore('story_theaters'), messages = tx.objectStore('messages');
        const fresh: StoryTheaterEntry | undefined = await txRequest(stories.get(entry.id));
        if (!fresh || fresh.writesToCharacterMemory) throw new Error('只能修改当前虚构剧情的世界状态');
        const rows: Message[] = await txRequest(messages.index('charId_source').getAll([storyTheaterThreadId(entry.id), 'story_theater']));
        const last = rows.at(-1);
        if (last?.id !== history.at(-1)?.id || last?.content !== history.at(-1)?.content ||
            JSON.stringify(before) !== JSON.stringify(storyWorldFacts(fresh, rows))) {
            throw new Error('剧情或世界状态已变更，请重新打开剧情后再编辑');
        }
        result = { ...fresh, updatedAt: Date.now() };
        if (!last) result.initialWorld = edits.length ? storyWorldFacts({ ...fresh, initialWorld: draft }, []) : before;
        else {
            const prior: StoryWorldFact[] = Array.isArray(last.metadata.theaterWorldManual) ? last.metadata.theaterWorldManual : [];
            const updates = new Map([...prior, ...edits].filter(fact => fact?.topic && fact.key).map(fact => [factId(fact), fact]));
            messages.put({ ...last, metadata: { ...last.metadata, theaterWorldManual: [...updates.values()], theaterWorldIncomplete: false } });
        }
        stories.put(result);
    });
    return result;
}
