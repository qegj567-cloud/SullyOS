// @vitest-environment jsdom
import {createElement} from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {CharacterProfile} from '../../types';
import StickerWorkshop from '../../components/character/StickerWorkshop';

const {share,portrait,action,pack}=vi.hoisted(()=>({
    share:vi.fn(),portrait:vi.fn(),action:vi.fn(),pack:vi.fn(),
}));
vi.mock('../../context/OSContext',()=>({useOS:()=>({})}));
vi.mock('../../components/character/StickerGrid',()=>({default:()=>null}));
vi.mock('./actions',()=>({petEvent:action}));
vi.mock('./runtime',async original=>({...await original<typeof import('./runtime')>(),
    loadPetRuntime:async()=>({exportPetPortrait:portrait})}));
vi.mock('./prepareReactions',()=>({prepareReactions:async()=>()=>document.createElement('canvas')}));
vi.mock('./stickers',()=>({drawReaction:async()=>new Blob(['apng'])}));
vi.mock('../emojiExport',()=>({prepareEmojiExport:pack}));
vi.mock('../shareExport',()=>({shareOrDownloadBlob:share}));

const host=document.createElement('div');
let root:ReturnType<typeof createRoot>;
function render(body:string){
    const project={figure:{body}};
    const char:CharacterProfile={id:'a',name:'梨',avatar:'',description:'',systemPrompt:'',memories:[],
        chibiStudio:{vectorPet:{project,img:'旧缩略图',updatedAt:1}}};
    flushSync(()=>root.render(createElement(StickerWorkshop,{char,standalone:true})));
    return project;
}
function click(label:string){
    const button=Array.from(host.querySelectorAll('button')).find(b=>b.textContent?.trim()===label)!;
    expect(button.disabled).toBe(false);
    flushSync(()=>button.click());
}
beforeEach(()=>{
    vi.resetAllMocks();
    vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(null);
    vi.stubGlobal('URL',class extends URL {
        static createObjectURL(){return 'blob:fixture';}
        static revokeObjectURL(){}
    });
    root=createRoot(host);
});
afterEach(()=>{root.unmount();vi.unstubAllGlobals();vi.restoreAllMocks();});

it.each(['original','01','02'])('素体 %s 无需勾选即可从工程重绘透明 PNG，取消不记成功或失败',async body=>{
    const project=render(body);
    const blob=new Blob(['image'],{type:'image/png'});
    portrait.mockResolvedValue(blob);
    share.mockResolvedValueOnce('cancelled').mockResolvedValueOnce('shared');
    click('导出透明立绘');
    await vi.waitFor(()=>expect(host.textContent).toContain('已取消分享'));
    expect(portrait).toHaveBeenCalledWith(project);
    expect(share).toHaveBeenCalledWith({blob,fileName:'桌宠透明立绘.png',shareTitle:'桌宠透明立绘',nativeChunked:true});
    expect(action).not.toHaveBeenCalled();
    expect(pack).not.toHaveBeenCalled();
    click('导出透明立绘');
    await vi.waitFor(()=>expect(host.textContent).toContain('已分享透明立绘'));
    expect(action.mock.calls).toEqual([['导出透明立绘']]);
});

it('多选导出 ZIP 使用分块系统分享，取消保留勾选，立绘失败不干扰再次导出',async()=>{
    const blob=new Blob(['zip'],{type:'application/zip'});
    pack.mockResolvedValue({blob,fileName:'表情包.zip'});
    share.mockResolvedValueOnce('cancelled').mockResolvedValueOnce('shared');
    portrait.mockRejectedValue(Error('私人路径'));
    render('01');
    click('全选本组');
    click('导出表情包');
    await vi.waitFor(()=>expect(host.textContent).toContain('已取消分享'));
    expect(action).not.toHaveBeenCalled();
    expect(share).toHaveBeenCalledWith({blob,fileName:'表情包.zip',nativeChunked:true,shareTitle:'梨的动态表情'});
    click('导出透明立绘');
    await vi.waitFor(()=>expect(host.textContent).toContain('立绘导出失败'));
    expect(host.textContent).not.toContain('私人路径');
    click('导出表情包');
    await vi.waitFor(()=>expect(host.textContent).toContain('已分享'));
    expect(pack.mock.calls[0][0].length).toBeGreaterThan(1);
    expect(pack.mock.calls[1][0]).toEqual(pack.mock.calls[0][0]);
    expect(action.mock.calls).toEqual([['立绘导出失败'],['导出表情']]);
});
