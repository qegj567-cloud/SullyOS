import { createIndependentUserRemap } from '../../utils/independentUserRemap';

/** 把整份内存数据一次过一遍「迁入为新用户」的改编号，供测试核对规则；规则本身在 utils/independentUserRemap.ts。 */
export function remapIndependentUser(
    tables: Record<string, any[]>, collabTables: Record<string, any[]>, local: Record<string, string>,
    blobIds: Map<string, string>,
): { tables: Record<string, any[]>; collabTables: Record<string, any[]>; local: Record<string, string> } {
    const remap = createIndependentUserRemap(blobIds);
    for (const char of tables.characters || []) remap.noteCharacter(char.id);
    for (const story of tables.story_theaters || []) remap.noteStory(story);
    for (const row of [...(tables.memory_nodes || []), ...(tables.memory_vectors || [])]) remap.noteMemory(row);
    remap.finish();
    const nextTables: Record<string, any[]> = Object.create(null);
    for (const [store, rows] of Object.entries(tables)) nextTables[store] = rows.map(row => remap.row(store, row)).filter(row => row !== null);
    return { tables: nextTables, collabTables: remap.collabRow(collabTables), local: remap.local(local) };
}
