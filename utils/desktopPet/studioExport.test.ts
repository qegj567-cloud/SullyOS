import {resolve} from 'node:path';
import {afterEach,expect,it,vi} from 'vitest';
import {shareStudioFile} from '../../components/desktopPet/PetStudio';

const {share,action}=vi.hoisted(()=>({share:vi.fn(),action:vi.fn()}));
vi.mock('../shareExport',()=>({shareOrDownloadBlob:share}));
vi.mock('./actions',()=>({petEvent:action}));
afterEach(()=>{vi.unstubAllGlobals();vi.clearAllMocks();});

const report=vi.fn();
const png=new Blob(['fixture'],{type:'image/png'});
const json=new Blob(['{}'],{type:'application/json'});

async function embeddedEditor(){
    vi.stubGlobal('window',{});
    vi.stubGlobal('location',new URL('https://studio.example.invalid/canary/?embed=desktop-pet'));
    vi.stubGlobal('parent',{postMessage(data:unknown,origin:string,ports:MessagePort[]){
        expect(origin).toBe(location.origin);
        void shareStudioFile(new MessageEvent('message',{data,ports}),report);
    }});
    return import(resolve('public/like520/vector-studio/studioExport.js').replaceAll('\\','/'));
}

it('shares the PNG via the host and sends the actual result back to the editor',async()=>{
    const {exportStudioFile}=await embeddedEditor();
    share.mockResolvedValueOnce('cancelled').mockResolvedValueOnce('shared').mockRejectedValueOnce(Error('private'));
    const send=()=>exportStudioFile('portrait',png,'桌宠透明立绘.png');
    expect(await send()).toBe('cancelled');
    expect(action).not.toHaveBeenCalled();
    expect(await send()).toBe('shared');
    expect(share).toHaveBeenCalledWith({blob:png,fileName:'桌宠透明立绘.png',nativeChunked:true});
    await expect(send()).rejects.toThrow('导出失败');
    expect(action.mock.calls).toEqual([['导出透明立绘'],['立绘导出失败']]);
    expect(JSON.stringify(report.mock.calls)).not.toContain('private');
});

it('checks file kind, content type and extension before sharing and supports legacy exports',async()=>{
    const {exportStudioFile}=await embeddedEditor();
    share.mockResolvedValue('downloaded');
    await expect(exportStudioFile('project',png,'分片造型.json')).rejects.toThrow();
    await expect(exportStudioFile('__proto__',json,'unknown.json')).rejects.toThrow();
    expect(share).not.toHaveBeenCalled();
    expect(await exportStudioFile('closet',json,'../outside.json')).toBe('downloaded');
    await expect(exportStudioFile('artwork',png,'伪装.json')).rejects.toThrow();
    await expect(exportStudioFile('artwork',json,'素材包-海风.json')).resolves.toBe('downloaded');
    const drawing=new Blob(['<svg/>'],{type:'image/svg+xml;charset=utf-8'});
    await exportStudioFile('drawing',drawing,'unsafe.html');
    for(const type of ['vector_pet_bundle','vector_pet_style']){
        await shareStudioFile(new MessageEvent('message',{data:{type,blob:json}}),report);
    }
    expect(share.mock.calls.map(([options])=>options.fileName)).toEqual(['衣柜收藏.json','素材包-海风.json','手绘素材.svg','造型和衣柜.json','单件款式.json']);
    expect(action).not.toHaveBeenCalled();
});
