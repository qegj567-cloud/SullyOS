import { afterEach, expect, it, vi } from 'vitest';
import type {Message} from '../../types';
import {openDB} from '../db';
import {commitSpaceRows} from '../userSpaceData';
import {groupTopicPendingCount, planGroupTopicBatch, readGroupTopicWindow} from './topicBoxes';

afterEach(() => vi.restoreAllMocks());

it('uses exactly the full-history group boundaries, including manual, mixed media, gaps and overflow batches', async () => {
    const db = await openDB();
    const rows = Array.from({length: 1750}, (_,i): Message => ({
        id: i + 1, charId:'c', groupId:i%19 ? 'g' : 'other', timestamp:3000-i,
        role:'assistant', type:i%9 ? 'text':'emoji', content:'消息'+i,
    })).filter(m => m.id !== 901);
    await commitSpaceRows(db, {messages:rows});
    const original = rows.filter(m=>m.groupId==='g');
    const full = vi.spyOn(IDBIndex.prototype,'getAll');
    for (const through of [0,1050,1440,1500,1701,1800]) {
        for (const mode of ['count','auto','manual'] as const) {
            const {pendingCount,batch} = await readGroupTopicWindow(db,'g',through,mode);
            expect(pendingCount).toBe(groupTopicPendingCount(original,through));
            expect(batch).toEqual(mode==='count'?null:planGroupTopicBatch(original,through,mode==='manual'));
        }
    }
    expect(full).not.toHaveBeenCalled();
});

it('does not fetch the archived prefix and preserves the 299/300 boundary',async()=>{
    const db=await openDB();
    const rows = Array.from({length:2300},(_,i):Message=>({
        id:10001+i, charId:'c', groupId:'large', role:'user', type:'text',content:'ok',timestamp:i,
    }));
    await commitSpaceRows(db,{messages:rows});
    const pages=vi.spyOn(IDBObjectStore.prototype,'getAll');
    const cursors=vi.spyOn(IDBCursor.prototype,'continue');
    const read=await readGroupTopicWindow(db,'large',12000,'auto');
    expect(read.batch?.messages).toEqual(rows.slice(2000,2100));
    expect((await readGroupTopicWindow(db,'large',12001,'auto')).batch).toBeNull();
    for (const [range,limit] of pages.mock.calls) {
        expect((range as IDBKeyRange).lower).toBeGreaterThan(12000);
        expect(limit).toBeLessThanOrEqual(128);
    }
    expect(cursors.mock.calls.length).toBeLessThan(130);
});
