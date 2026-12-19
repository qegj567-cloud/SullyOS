import path from 'node:path';
import {expect, it} from 'vitest';

const studio = path.resolve('public/like520/vector-studio');
const load = () => import(path.join(studio, 'personalCloset.js').split(path.sep).join('/'));
const saved = (kind: 'item'|'outfit') => ({
    id: crypto.randomUUID(),
    record: {name: '同名', version: 1, kind, figure: {
        clothes: kind === 'item' ? {coat: 'cloth-254'} : {coat: 'cloth-254', bottom: 'cloth-197'},
        edits: {'cloth-254:whole': {texture: 'data:image/png;base64,eA=='}}, trims: [],
    }},
});
const rows = (space: string) => new Promise<{id: string; data: string}[]>((resolve, reject) => {
    const open = indexedDB.open('AetherOS_Data__' + space);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
        const db = open.result;
        const read = db.transaction('assets').objectStore('assets').getAll();
        db.close();
        read.onsuccess = () => resolve(read.result);
        read.onerror = () => reject(read.error);
    };
});

it.each(['item','outfit'] as const)('删除 %s 只移除该用户空间的目标记录及其贴图，原备份可恢复', async kind => {
    const {pinClosetSpace, mergeCloset, visitCloset, deleteClosetRecord} = await load();
    const a = 'u_a_' + kind, b = 'u_b_' + kind;
    const target = saved(kind), other = saved(kind === 'item' ? 'outfit' : 'item');
    pinClosetSpace(b);
    await mergeCloset([target, other]);
    pinClosetSpace(a);
    await mergeCloset([target, other]);
    const snapshot: {id: string; record: unknown}[] = [];
    await visitCloset((id: string, record: unknown) => snapshot.push({id, record}));
    const before = await rows(a);
    expect(before).toHaveLength(4);
    const row = before.find(r => r.id === 'vector_closet_v1_' + target.id)!;
    await expect(deleteClosetRecord({...row, data: '{}'})).rejects.toThrow(/已变更/);
    expect(await rows(a)).toEqual(before);
    await deleteClosetRecord(row);
    expect(await rows(a)).toEqual(before.filter(r => r.id.includes(other.id)));
    expect(await rows(b)).toEqual(before);
    await expect(deleteClosetRecord(row)).rejects.toThrow(/已变更/);
    expect(await mergeCloset(snapshot)).toBe(1);
    expect(await rows(a)).toEqual(before);
});
