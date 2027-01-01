import { afterEach, expect, it, vi } from 'vitest';
import { DB } from '../db';
import { claimTimelineCheck, MEMORY_CHECKS_KEY, noteTimelineWrite, resumeTimelineCheck, startTimelineChecks } from './checkQueue';

let stop: () => void;
afterEach(() => { stop?.(); localStorage.clear(); vi.useRealTimers(); vi.restoreAllMocks(); });

it('wakes only after committed private writes and deduplicates delivery ids, not group speech or disabled characters', async () => {
    const check = vi.fn(async () => 'done' as const);
    const card = {charId:'a',role:'system',type:'group_topic_card',content:'摘要'} as const;
    stop=startTimelineChecks(id=>id==='a',check);
    await DB.saveMessage({...card,groupId:'g'});
    await DB.saveMessage({...card,charId:'b'});
    await DB.saveMessage({...card,type:'image'});
    expect(localStorage.getItem(MEMORY_CHECKS_KEY)).toBeNull();
    await DB.saveMessageOnce('unique-card',card);
    await DB.saveMessage({...card,type:'vr_card'});
    expect(localStorage.getItem(MEMORY_CHECKS_KEY)).toContain('"a"');
    expect(localStorage.getItem(MEMORY_CHECKS_KEY)).not.toContain('摘要');
    stop();
    vi.useFakeTimers();
    stop=startTimelineChecks(()=>true,check);
    await vi.advanceTimersByTimeAsync(4000);
    expect(check).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledWith('a');
    expect(localStorage.getItem(MEMORY_CHECKS_KEY)).toBeNull();
    vi.useRealTimers();
    await DB.saveMessageOnce('unique-card',card);
    expect(localStorage.getItem(MEMORY_CHECKS_KEY)).toBeNull();
});

it('coalesces, runs serially and preserves a write arriving during extraction', async () => {
    vi.useFakeTimers();
    let release!: () => void;
    const waiting = new Promise<void>(r=>{release=r;});
    const check = vi.fn(async (id:string) => { if(id==='a') await waiting; return 'done' as const; });
    stop=startTimelineChecks(()=>true,check);
    for(let i=0;i<30;i++) noteTimelineWrite('a');
    noteTimelineWrite('b');
    await vi.advanceTimersByTimeAsync(2000);
    expect(check.mock.calls).toEqual([['a']]);
    noteTimelineWrite('a');
    await vi.advanceTimersByTimeAsync(3000);
    expect(check).toHaveBeenCalledOnce();
    release();
    await vi.advanceTimersByTimeAsync(4000);
    expect(check.mock.calls).toEqual([['a'],['b'],['a']]);
    expect(vi.getTimerCount()).toBe(0);
});

it('lets an existing foreground check take over without clearing a later write', async () => {
    vi.useFakeTimers();
    const check = vi.fn(async () => 'done' as const);
    stop=startTimelineChecks(()=>true,check);
    noteTimelineWrite('a');
    noteTimelineWrite('b');
    const doneA=claimTimelineCheck('a');
    const doneB=claimTimelineCheck('b');
    noteTimelineWrite('b');
    doneA?.(); doneB?.();
    await vi.advanceTimersByTimeAsync(5000);
    expect(check.mock.calls).toEqual([['b']]);
    expect(localStorage.getItem(MEMORY_CHECKS_KEY)).toBeNull();
});

it('does not poll on failures, resumes on a completion or a new commit, and drops disabled jobs',async()=>{
    vi.useFakeTimers();
    let enabled=true;
    const check=vi.fn(async()=> 'later' as const);
    stop=startTimelineChecks(()=>enabled,check);
    noteTimelineWrite('a');
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(check).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    expect(localStorage.getItem(MEMORY_CHECKS_KEY)).toContain('"a"');
    resumeTimelineCheck('a');
    await vi.advanceTimersByTimeAsync(4000);
    expect(check).toHaveBeenCalledTimes(2);
    enabled=false;
    resumeTimelineCheck('a');
    await vi.advanceTimersByTimeAsync(4000);
    expect(check).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem(MEMORY_CHECKS_KEY)).toBeNull();
});
