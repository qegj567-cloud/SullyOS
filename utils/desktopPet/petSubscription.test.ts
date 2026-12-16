// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {eventName,notifyPetChange,usePetReader} from './petSubscription';
import type {PetState} from './state';

const open=new Set<Channel>();
class Channel {
    onmessage?:()=>void;
    constructor(readonly name:string){open.add(this);}
    postMessage(){
        for(const peer of open)if(peer!==this&&peer.name===this.name)peer.onmessage?.();
    }
    close(){open.delete(this);}
}
function createReader(read:()=>Promise<PetState|null>){
    const host=document.createElement('div'),root=createRoot(host);
    function View(){
        const {state,error}=usePetReader(read);
        return error||String(state?.coins??'');
    }
    return {host,mount:()=>root.render(createElement(View)),unmount:()=>root.unmount()};
}
beforeEach(()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    vi.stubGlobal('BroadcastChannel',Channel);
});
afterEach(()=>{vi.unstubAllGlobals();open.clear();});

it('每次写入在当前页和其他页各通知一次，最后一位读者离开后释放通道',async()=>{
    const read=vi.fn(async()=>null),another=vi.fn(async()=>null);
    const a=createReader(read),b=createReader(another);
    const remote=new Channel(eventName),receive=vi.fn();
    remote.onmessage=receive;
    try{
        await act(async()=>{a.mount();b.mount();});
        expect(open.size).toBe(2);
        await act(async()=>notifyPetChange());
        expect(receive).toHaveBeenCalledTimes(1);
        expect(read).toHaveBeenCalledTimes(2);
        expect(another).toHaveBeenCalledTimes(2);
        act(a.unmount);
        await act(async()=>remote.postMessage());
        expect(read).toHaveBeenCalledTimes(2);
        expect(another).toHaveBeenCalledTimes(3);
        expect(receive).toHaveBeenCalledTimes(1);
        act(b.unmount);
        expect(open.size).toBe(1);
        notifyPetChange();
        expect(open.size).toBe(1);
        expect(receive).toHaveBeenCalledTimes(2);
    }finally{remote.close();}
});

it('未提供跨页通道时仍同步本页，较早的异步结果不得覆盖新值',async()=>{
    vi.stubGlobal('BroadcastChannel',undefined);
    let resolve!:(value:PetState)=>void;
    const delayed=new Promise<PetState>(done=>{resolve=done;});
    const read=vi.fn(()=>Promise.resolve({coins:9} as PetState)).mockReturnValueOnce(delayed);
    const reader=createReader(read);
    try{
        await act(async()=>reader.mount());
        await act(async()=>notifyPetChange());
        expect(reader.host.textContent).toBe('9');
        await act(async()=>resolve({coins:1} as PetState));
        expect(reader.host.textContent).toBe('9');
        expect(read).toHaveBeenCalledTimes(2);
    }finally{act(reader.unmount);}
});
