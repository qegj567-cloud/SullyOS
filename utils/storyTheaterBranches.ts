import type { Message, StoryTheaterArchive, StoryTheaterEntry } from '../types';
import { runMemoryTransaction, txRequest as read } from './memoryPalace/db';
import { notifyMemoryNodesChanged } from './memoryPalace/nodeChanges';
import type { EventBox, MemoryLink, MemoryNode, MemoryVector } from './memoryPalace/types';
import { currentStoryAnchor } from './storyChronology';
import { makeStoryTheaterId, storyTheaterThreadId } from './storyTheater';
import { startStepTrace, type StepTraceWriter } from './taskTrace';

type ForkProgress = (step: string, done: number, total: number) => void;

const familyId = (entry: StoryTheaterEntry) => entry.branch?.rootId || entry.id;

export function getStoryBranchFamily(entry: StoryTheaterEntry, all: StoryTheaterEntry[]): StoryTheaterEntry[] {
    if (entry.writesToCharacterMemory) return [];
    const root = familyId(entry);
    return all.filter(item => !item.writesToCharacterMemory && familyId(item) === root)
        .sort((a, b) => Number(b.id === root) - Number(a.id === root)
            || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

/** Only a contiguous, identifiable archive prefix can be hidden in the child.
 * An older vector archive has no per-batch node IDs. Cutting into an old story
 * must expose its original floors rather than importing possibly later memories. */
function sharedArchives(entry: StoryTheaterEntry, prefix: number[], atTip: boolean): StoryTheaterArchive[] {
    let offset = 0;
    const shared: StoryTheaterArchive[] = [];
    for (const archive of entry.archives || []) {
        if (archive.messageCount <= 0) break;
        const end = offset + archive.messageCount - 1;
        if (prefix[offset] !== archive.fromMessageId || prefix[end] !== archive.toMessageId) break;
        if (archive.strategy === 'vector' && !archive.memoryNodeIds && !atTip) break;
        shared.push(archive);
        offset = end + 1;
    }
    return shared;
}

async function copyFloors(tx: IDBTransaction, prefix: number[], parent: StoryTheaterEntry, entryId: string, lastArchivedId: number, progress: ForkProgress) {
    const store = tx.objectStore('messages');
    const mapping = new Map<number, number>();
    const chronology: Pick<Message, 'metadata'>[] = [];
    const targetThread = storyTheaterThreadId(entryId);
    async function copy(row: Message, index: number) {
        if (row.groupId || (row.metadata?.theaterId && row.metadata.theaterId !== parent.id)) {
            throw new Error('所选前情包含不属于本剧情的楼层');
        }
        const { id, replyTo, metadata, ...message } = row;
        chronology.push({ metadata: {
            theaterInheritedFloor: metadata?.theaterInheritedFloor,
            theaterStoryDate: metadata?.theaterStoryDate,
            theaterFollowingAnchor: metadata?.theaterFollowingAnchor,
        } });
        const nextMetadata = { ...metadata, theaterId: entryId, theaterInheritedFloor: true };
        if (parent.branch?.storyDate && index + 1 === parent.branch.forkFloor && metadata?.theaterInheritedFloor) {
            nextMetadata.theaterFollowingAnchor = parent.branch.storyDate;
        }
        delete nextMetadata.theaterMirrorIds;
        delete nextMetadata.theaterCentralId;
        if (id > lastArchivedId) {
            delete nextMetadata.theaterArchived;
            delete nextMetadata.theaterArchiveStrategy;
        }
        const replyId = replyTo && mapping.get(replyTo.id);
        const next = await read(store.add({
            ...message, charId: targetThread, metadata: nextMetadata,
            ...(replyTo && replyId ? { replyTo: { ...replyTo, id: replyId } } : {}),
        }));
        mapping.set(id, Number(next));
    }
    // Queue small groups of reads/inserts so long phone stories do not need a
    // disk round-trip per floor or keep the entire prose in JS memory.
    const pageSize = 24;
    for (let start = 0; start < prefix.length; start += pageSize) {
        const rows: Message[] = await Promise.all(prefix.slice(start, start + pageSize).map(id => read(store.get(id))));
        const writes: Promise<void>[] = [];
        for (const [index, row] of rows.entries()) {
            if (row.replyTo && !mapping.has(row.replyTo.id)) await Promise.all(writes);
            writes.push(copy(row, start + index));
        }
        await Promise.all(writes);
        progress('复制剧情原文', start + rows.length, prefix.length);
    }
    return { mapping, storyDate: currentStoryAnchor(parent, chronology) };
}

/** Clone only provenance-checked leaves. If a box includes material after the
 * fork, its shared leaves return to independent recall, without its later synopsis. */
async function copyMemories(tx: IDBTransaction, sourceThread: string, targetThread: string,
    archives: StoryTheaterArchive[], atTip: boolean, messages: Map<number, number>, progress: ForkProgress) {
    const vectorArchives = archives.filter(archive => archive.strategy === 'vector');
    const nodeIds = new Map<string, string>();
    if (!vectorArchives.length) return nodeIds;
    const nodes = tx.objectStore('memory_nodes'), vectors = tx.objectStore('memory_vectors');
    const boxes = tx.objectStore('event_boxes'), links = tx.objectStore('memory_links');
    const legacyTip = atTip && vectorArchives.some(archive => !archive.memoryNodeIds);
    const sharedIds = new Set(vectorArchives.flatMap(archive => archive.memoryNodeIds ?? []));
    const [sourceNodes, sourceBoxes]: [MemoryNode[], EventBox[]] = await Promise.all([
        atTip ? read(nodes.index('charId').getAll(sourceThread))
            : Promise.all([...sharedIds].map(id => read<MemoryNode | undefined>(nodes.get(id))))
                .then(matches => matches.filter((node): node is MemoryNode => node?.charId === sourceThread)),
        atTip ? read(boxes.index('charId').getAll(sourceThread)) : [],
    ]);
    const byId = new Map(sourceNodes.map(node => [node.id, node]));
    const selected = sourceNodes.filter(node => !node.isBoxSummary && (legacyTip || sharedIds.has(node.id)));
    for (const node of selected) nodeIds.set(node.id, makeStoryTheaterId());
    const boxIds = new Map<string, string>();
    // Historical boxes can acquire later edits, tags and compressed summaries.
    // Preserve complete boxes at the tip; historical forks keep their provenanced leaves.
    for (const box of atTip ? sourceBoxes : []) {
        const members = [...box.liveMemoryIds, ...box.archivedMemoryIds];
        if (!members.length || members.some(id => !nodeIds.has(id))) continue;
        if (box.summaryNodeId) {
            const summary = byId.get(box.summaryNodeId);
            if (!summary?.isBoxSummary || summary.eventBoxId !== box.id) continue;
            if (!nodeIds.has(summary.id)) { selected.push(summary); nodeIds.set(summary.id, makeStoryTheaterId()); }
        }
        boxIds.set(box.id, makeStoryTheaterId());
    }
    for (const box of sourceBoxes) {
        const id = boxIds.get(box.id);
        if (!id) continue;
        boxes.add({ ...box, id, charId: targetThread, predecessorBoxId: boxIds.get(box.predecessorBoxId || '') || null,
            summaryNodeId: nodeIds.get(box.summaryNodeId || '') || null,
            liveMemoryIds: box.liveMemoryIds.map(member => nodeIds.get(member)!),
            archivedMemoryIds: box.archivedMemoryIds.map(member => nodeIds.get(member)!),
        });
    }
    for (const [index, node] of selected.entries()) {
        const id = nodeIds.get(node.id)!;
        const vector: MemoryVector | undefined = await read(vectors.get(node.id));
        const hasVector = !!vector && (!vector.charId || vector.charId === sourceThread);
        const boxId = boxIds.get(node.eventBoxId || '') || null;
        const anchor = node.relativeTimeAnchor;
        const next: MemoryNode = { ...node, id, charId: targetThread, embedded: hasVector,
            sourceId: nodeIds.get(node.sourceId || '') || null, eventBoxId: boxId,
            archived: !!boxId && !!node.archived, isBoxSummary: !!boxId && !!node.isBoxSummary,
            relativeTimeAnchor: anchor && { ...anchor, messageId: messages.get(anchor.messageId ?? 0) },
        };
        nodes.add(next);
        if (hasVector) vectors.add({ ...vector, charId: targetThread, memoryId: id });
        const outgoing: MemoryLink[] = await read(links.index('sourceId').getAll(node.id));
        for (const link of outgoing) {
            const targetId = nodeIds.get(link.targetId);
            if (targetId) links.add({ ...link, id: makeStoryTheaterId(), sourceId: id, targetId });
        }
        progress('复制本分支的记忆', index + 1, selected.length);
    }
    return nodeIds;
}

/** The snapshot has no live references into the parent's thread, vector partition
 * or boxes. Deleting either branch never mutates the other's history. */
export async function forkStoryBranch(options: {
    entryId: string;
    afterMessageId: number | null;
    name: string;
    storyDate?: string;
}): Promise<StoryTheaterEntry> {
    const name = options.name.trim();
    if (!name) throw new Error('请填写分支名称');
    let child!: StoryTheaterEntry;
    const started = Date.now();
    let trace: StepTraceWriter | undefined;
    const progress: ForkProgress = (step, done, total) => {
        if (!trace && Date.now() - started < 3000) return;
        trace ??= startStepTrace('storyFork');
        trace.step(step, done, total, '条');
    };
    await runMemoryTransaction(['story_theaters', 'messages', 'memory_nodes', 'memory_vectors', 'memory_links', 'event_boxes'], async tx => {
        const stories = tx.objectStore('story_theaters');
        const parent: StoryTheaterEntry | undefined = await read(stories.get(options.entryId));
        if (!parent || parent.writesToCharacterMemory) throw new Error('只能从已有的虚构剧情创建分支');
        const sourceThread = storyTheaterThreadId(parent.id);
        const keys = await read(tx.objectStore('messages').index('charId_source').getAllKeys([sourceThread, 'story_theater']));
        const story = keys.map(Number);
        const end = options.afterMessageId
            ? story.indexOf(options.afterMessageId) + 1 : 0;
        if (options.afterMessageId && !end) throw new Error('分叉点已经发生变化，请重新选择楼层');
        const prefix = story.slice(0, end);
        const atTip = end === story.length;
        const id = makeStoryTheaterId();
        const shared = sharedArchives(parent, prefix, atTip);
        const floors = await copyFloors(tx, prefix, parent, id, shared[shared.length - 1]?.toMessageId ?? 0, progress);
        const messages = floors.mapping;
        const nodeIds = await copyMemories(tx, sourceThread, storyTheaterThreadId(id), shared, atTip, messages, progress);
        const now = Date.now();
        const storyDate = options.storyDate?.trim() || floors.storyDate;
        const openingDate = currentStoryAnchor(parent, []);
        child = {
            ...parent, id, createdAt: now, updatedAt: now, writesToCharacterMemory: false, carryCharacterMemory: parent.carryCharacterMemory === true,
            branch: { rootId: familyId(parent), parentId: parent.id, name, forkFloor: end,
                ...(storyDate ? { storyDate } : {}), ...(openingDate ? { openingDate } : {}) },
            archives: shared.map(archive => ({
                ...archive, id: makeStoryTheaterId(), fromMessageId: messages.get(archive.fromMessageId)!,
                toMessageId: messages.get(archive.toMessageId)!,
                ...(archive.memoryNodeIds ? { memoryNodeIds: archive.memoryNodeIds.flatMap(id => nodeIds.get(id) ?? []) } : {}),
            })),
        };
        delete child.pendingArchiveReview;
        stories.add(child);
    }).finally(() => trace?.clear());
    // New partition: its text index is built lazily on first recall from durable nodes.
    notifyMemoryNodesChanged(storyTheaterThreadId(child.id));
    return child;
}
