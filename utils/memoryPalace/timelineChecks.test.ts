import {afterEach, expect, it, vi} from 'vitest';
import {DB} from '../db';
import {createTimelineCheck} from './timelineChecks';
import * as archive from './autoArchive';
import * as read from '../privateMessagePages';
import {setReliableMemoryPalaceHighWaterMark} from './highWaterMark';

afterEach(()=>{vi.restoreAllMocks();localStorage.clear();});
const makeState = (id:string) => {
    const character = { id, name:'角色', memoryPalaceEnabled:true, autoArchiveEnabled:true,
        memoryPalaceWaterline:{preset:'custom',hotZoneSize:20,bufferThreshold:10} } as any;
    return {character: () => character, config: {manualMaintenance:false, embedding:{baseUrl:'x',apiKey:'key',model:'x',dimensions:3},
        lightLLM:{baseUrl:'test',apiKey:'key',model:'test'}},api:{} as any,userName:'用户'};
};
const write = (charId:string) => DB.saveMessage({charId,type:'vr_card',role:'user',content:'「彼方 · 留言簿」今天看了花'});

it('counts only new personal rows, then hands the group card to the normal pipeline without opening private chat', async()=>{
    const id='idle-incremental';
    const state=makeState(id);
    await DB.saveCharacter(state.character());
    const run=createTimelineCheck(()=>state);
    const pages=vi.spyOn(read,'visitPrivateMessages');
    const process=vi.spyOn(archive,'processNewMessagesWithAutoArchive').mockResolvedValue({ stored:0, skipped:0,
        memories:[],batches:[],autoArchive:{fragments:[],hideBeforeMessageId:10}});
    await DB.saveMessage({charId:id,groupId:'g',role:'assistant',type:'text',content:'群内原话'});
    await DB.saveMessage({charId:id,role:'assistant',type:'image',content:'data:image/png;base64,x'});
    let through=0;
    for(let i=0;i<28;i++)through=await write(id);
    expect(await run(id)).toBe('done');
    const next=await write(id);
    expect(await run(id)).toBe('done');
    expect(pages.mock.calls.at(-1)?.[2]).toBe(through);
    expect(process).not.toHaveBeenCalled();
    await DB.saveMessage({charId:id,role:'system',type:'group_topic_card',content:'群公共话题'});
    expect(await run(id)).toBe('done');
    expect(pages.mock.calls.at(-1)?.[2]).toBe(next);
    expect(process).toHaveBeenCalledOnce();
    expect(process.mock.calls[0][1]).toBe(id);
    expect(process.mock.calls[0][6]).toBe(false);
});

it('recounts after a waterline change, respects switches and never calls an unsuccessful batch complete',async()=>{
    const id='idle-boundary', state=makeState(id);
    await DB.saveCharacter(state.character());
    const run=createTimelineCheck(()=>state);
    const process=vi.spyOn(archive,'processNewMessagesWithAutoArchive').mockResolvedValue(null);
    const first=await write(id);
    for(let i=0;i<28;i++)await write(id);
    expect(await run(id)).toBe('done');
    await setReliableMemoryPalaceHighWaterMark(id,first);
    await write(id);
    expect(await run(id)).toBe('done');
    expect(process).not.toHaveBeenCalled();
    await write(id);
    state.config.manualMaintenance=true;
    expect(await run(id)).toBe('later');
    expect(process).not.toHaveBeenCalled();
    state.config.manualMaintenance=false;
    expect(await run(id)).toBe('later');
    expect(process).toHaveBeenCalledOnce();
    process.mockResolvedValueOnce({stored:0,skipped:0,memories:[],batches:[],skipReason:'lock'});
    expect(await run(id)).toBe('later');
    await DB.saveCharacter({...state.character(),autoArchiveEnabled:false});
    expect(await run(id)).toBe('done');
    expect(process).toHaveBeenCalledTimes(2);
});
