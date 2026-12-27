// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import BeautySharePanel from '../components/share/BeautySharePanel';
const mocks=vi.hoisted(()=>({assets:new Map<string,string>(),request:vi.fn(),track:vi.fn(),session:{token:'test-token',authorCode:'test-author'} as any}));
vi.mock('./beautyShareClient',()=>({beautyRequest:mocks.request,readBeautySession:()=>mocks.session,saveBeautySession:vi.fn(),normalizeBeautyPackage:(v:unknown)=>v,readBeautyPackage:vi.fn(),downloadBeauty:vi.fn()}));
vi.mock('./db',()=>({DB:{getAsset:async(key:string)=>mocks.assets.get(key)||null,saveAsset:async(key:string,data:string)=>{mocks.assets.set(key,data);}}}));
vi.mock('./analytics',async importOriginal=>({...await importOriginal<object>(),trackEvent:mocks.track}));
vi.mock('./exportGuard',()=>({confirmExportSafety:async()=>true}));
vi.mock('../components/share/BeautyPresetPreview',()=>({default:({data}:any)=>React.createElement('p',{'data-preview':true},data.name)}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
HTMLDialogElement.prototype.showModal=vi.fn();HTMLDialogElement.prototype.close=vi.fn();
beforeEach(()=>{mocks.assets.clear();mocks.request.mockReset();mocks.track.mockClear();mocks.session={token:'test-token',authorCode:'test-author'};localStorage.clear();localStorage.setItem('sully-beauty-author-notice-v1','seen');localStorage.setItem('sully-beauty-author-defaults-v1',JSON.stringify({credit:'测试作者',platforms:['糯米机美化群']}));});
// 投稿前要算内容指纹（crypto.subtle.digest），结果在宏任务里回来，单个 act 不一定等得到：负载高时直接断言会偶发失败
const settle=(assertion:()=>void)=>vi.waitFor(async()=>{await act(async()=>{});assertion();});
const pack=()=>({name:'奶油气泡',format:'sullyos-chat-decoration',version:1,parts:{css:'.sully-chat-header{color:red}'}});
async function mount(read:()=>Promise<unknown>,bindingId?:string,readCurrent?:()=>Promise<unknown>,kind:'chat-decoration'|'appearance'='chat-decoration'){
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 await act(async()=>root.render(React.createElement(BeautySharePanel,{kind,surface:'author',defaultOpen:true,initialTab:'submit',sources:[{id:'one',bindingId,kind,name:'奶油气泡',read,readCurrent}],onReceive:async()=>{}})));
 // Opening the author surface reads its inventory; the assertions below track submission actions.
 mocks.request.mockClear();
 const click=async(label:string)=>act(async()=>{const button=Array.from(host.querySelectorAll('button')).find(b=>b.textContent?.startsWith(label));expect(button).toBeTruthy();button!.click();});
 return {host,click,close:async()=>{await act(async()=>root.unmount());host.remove();}};
}
it('opens the author inbox, refreshes reviewed letters and clears them on logout', async () => {
 const listing = {submissions: [], total: 0, offset: 0, nextOffset: null, pageSize: 12};
 mocks.request.mockResolvedValueOnce(listing);
 const ui = await mount(async () => pack());
 try {
  const empty = {repos: [], total: 0, offset: 0, nextOffset: null, pageSize: 12};
  mocks.request.mockResolvedValueOnce(empty);
  await ui.click('作者收件箱');
  expect(mocks.request).toHaveBeenCalledWith('/repo-inbox?offset=0', {token: 'test-token'});
  expect(ui.host.textContent).toContain('暂无 Repo');
  const letter = {id: 'first', workName: '云朵', signature: '读者', message: '喜欢这套配色', writtenAt: 12};
  mocks.request.mockResolvedValueOnce({...empty, repos: [letter], total: 1});
  await ui.click('刷新收件箱');
  expect(ui.host.querySelector('article')?.textContent).toContain(letter.message);
  expect(ui.host.textContent).toContain(letter.signature);
  mocks.request.mockResolvedValueOnce({ok: true});
  await ui.click('退出登录');
  expect(ui.host.textContent).not.toContain(letter.message);
  expect(ui.host.textContent).toContain('用投稿时的作者码和密码登录');
 } finally { await ui.close(); }
});
it('confirms a preview before identity or metadata, and allows choosing again',async()=>{
 mocks.session=null;const ui=await mount(async()=>pack());
 try{expect(ui.host.textContent).toContain('先看看');expect(ui.host.querySelector('input[type=password]')).toBeNull();await ui.click('确认并继续');expect(ui.host.textContent).toContain('已确认');expect(ui.host.querySelector('input[type=password]')).not.toBeNull();expect(mocks.request).not.toHaveBeenCalled();await ui.click('重新选择');expect(ui.host.textContent).toContain('确认并继续');expect(ui.host.querySelector('input[type=password]')).toBeNull();}finally{await ui.close();}
});
it('does not allow confirmation when preview loading fails',async()=>{
 const ui=await mount(async()=>{throw Error('素材已丢失');});
 try{expect(ui.host.textContent).toContain('素材已丢失');const next=Array.from(ui.host.querySelectorAll('button')).find(b=>b.textContent?.startsWith('确认并继续'));expect(next?.disabled).toBe(true);expect(mocks.request).not.toHaveBeenCalled();}finally{await ui.close();}
});
it('submits the confirmed snapshot and preserves it for retry after a failed upload',async()=>{
 const value=pack();const read=vi.fn(async()=>value);const ui=await mount(read);
 try{
  await ui.click('确认并继续');value.name='changed-after-confirmation';
  mocks.request.mockRejectedValueOnce(Error('暂时无法上传'));
  await ui.click('送交审核');await settle(()=>expect(ui.host.textContent).toContain('暂时无法上传'));expect(ui.host.textContent).toContain('已确认');
  mocks.request.mockResolvedValueOnce({}).mockResolvedValueOnce({submissions:[],offset:0,total:0,pageSize:12,nextOffset:null});
  await ui.click('送交审核');await settle(()=>expect(ui.host.textContent).toContain('作品已提交'));
  expect(mocks.request.mock.calls[1][1].body.package.name).toBe('奶油气泡');expect(read).toHaveBeenCalledTimes(1);expect(ui.host.textContent).toContain('作品已提交');
 }finally{await ui.close();}
});

it('投稿的照片不带拍摄信息；早先带着拍摄信息投稿的作品可以重新提交',async()=>{
 const image=(bytes:string)=>`data:image/jpeg;base64,${btoa(bytes)}`;
 const clean=image('\xff\xd8\xff\xd9');
 const value={...pack(),parts:{background:{image:image('\xff\xd8\xff\xe1\0\x05GPS\xff\xd9'),style:'plain'}}};
 const {beautyFingerprint}=await import('./beautySourceBinding');
 const item={id:'old',kind:'chat-decoration',status:'approved',metadata:{name:'奶油气泡',credit:'测试作者',platforms:['糯米机美化群'],contact:'',allowRemix:true,allowRedistribute:true,bugFeedback:'welcome',message:'',exportVersion:'test'},latestRevision:'r1',pendingRevision:null};
 const listing={submissions:[item],offset:0,total:1,pageSize:12,nextOffset:null};
 mocks.assets.set('beauty_binding_test-author_old',JSON.stringify({sourceId:'photo',kind:'chat-decoration',fingerprint:await beautyFingerprint(value,'chat-decoration'),revision:'r1'}));
 const ui=await mount(async()=>structuredClone(value),'photo');
 try{
  mocks.request.mockResolvedValueOnce({}).mockResolvedValue(listing);
  await ui.click('确认并继续');await ui.click('送交审核');
  await settle(()=>expect(ui.host.textContent).toContain('作品已提交'));
  expect(mocks.request.mock.calls[0][1].body.package.parts.background.image).toBe(clean);
  await ui.click('一键更新');
  await settle(()=>expect(document.body.textContent).toContain('检测到你的原始装扮已更新'));
 }finally{await ui.close();}
});

it('binds the submitted snapshot and sends a changed original only after confirmation',async()=>{
 const value={...pack(),parts:{...pack().parts,sound:{src:'https://example.com/private.mp3'}}};const ui=await mount(async()=>structuredClone(value),'stable-original',async()=>structuredClone(value));
 const item={id:'work',kind:'chat-decoration',status:'approved',metadata:{name:'奶油气泡',credit:'测试作者',platforms:['糯米机美化群'],contact:'',allowRemix:true,allowRedistribute:true,bugFeedback:'welcome',message:'',exportVersion:'test'},latestRevision:'r1',pendingRevision:null};
 const listing={submissions:[item],offset:0,total:1,pageSize:12,nextOffset:null};
 try{
  mocks.request.mockResolvedValueOnce({id:'work',revision:'r1'}).mockResolvedValueOnce(listing);
  await ui.click('确认并继续');
  await act(async()=>{const label=Array.from(ui.host.querySelectorAll('label')).find(x=>x.textContent?.includes('包含聊天提示音'));expect(label).toBeTruthy();label!.querySelector<HTMLElement>('[role=checkbox]')!.click();});
  await ui.click('送交审核');await settle(()=>expect(mocks.assets.get('beauty_binding_test-author_work')).toBeTruthy());
  expect(mocks.request.mock.calls[0][1].body.package.parts.sound).toBeUndefined();
  expect(value.parts.sound.src).toContain('private');
  const key='beauty_binding_test-author_work';expect(JSON.parse(mocks.assets.get(key)!)).toMatchObject({sourceId:'stable-original',revision:'r1',selection:{sound:false}});
  value.parts.sound.src='https://example.com/new-private.mp3';
  await ui.click('一键更新');await vi.waitFor(async()=>{await act(async()=>{});expect(ui.host.textContent).toContain('没有变化');});expect(mocks.request).toHaveBeenCalledTimes(2);
  value.parts.css='.sully-chat-header{color:blue}';await ui.click('一键更新');await vi.waitFor(async()=>{await act(async()=>{});expect(document.querySelector('dialog')).not.toBeNull();});
  expect(document.querySelector('dialog')?.textContent).toContain('原始装扮已更新');expect(mocks.request).toHaveBeenCalledTimes(2);
  value.parts.css='.sully-chat-header{color:green}';
  mocks.request.mockResolvedValueOnce({id:'work',revision:'r2'}).mockResolvedValueOnce({...listing,submissions:[{...item,latestRevision:'r2',pendingRevision:'r2',status:'pending'}]});
  await act(async()=>{Array.from(document.querySelectorAll('dialog button')).find(b=>b.textContent==='提交审核')!.dispatchEvent(new MouseEvent('click',{bubbles:true}));});
  await settle(()=>expect(JSON.parse(mocks.assets.get(key)!)).toMatchObject({revision:'r2'}));
  const post=mocks.request.mock.calls[2];expect(post[0]).toBe('/submissions/work');expect(post[1].body.expectedRevision).toBe('r1');expect(post[1].body.package.parts.css).toContain('blue');expect(post[1].body.package.parts.sound).toBeUndefined();
  expect(JSON.parse(mocks.assets.get(key)!)).toMatchObject({revision:'r2'});
  expect(Array.from(ui.host.querySelectorAll('button')).find(b=>b.textContent==='一键更新')?.disabled).toBe(true);
 }finally{await ui.close();}
});
it('does not guess an original for old submissions with no binding',async()=>{
 const ui=await mount(async()=>pack(),'stable');
 try{mocks.request.mockResolvedValueOnce({submissions:[{id:'old',kind:'chat-decoration',metadata:{name:'旧投稿'},latestRevision:'r1',status:'approved'}],offset:0,total:1,pageSize:12,nextOffset:null});await ui.click('我的提交');await ui.click('一键更新');expect(ui.host.textContent).toContain('本机没有关联');expect(mocks.request).toHaveBeenCalledTimes(1);expect(document.querySelector('dialog')).toBeNull();}finally{await ui.close();}
});

it('shows every structured section checked by default and submits only the author selection',async()=>{
 const value={...pack(),parts:{...pack().parts,layout:{chatAvatarShape:'square'},background:{image:'https://example.com/bg.png',style:'plain'},psyche:{styleId:'echo'},sound:{src:'bell'},bubbles:{name:'粉',user:{},ai:{}}}};
 const original=structuredClone(value);const ui=await mount(async()=>value);
 try{
  await ui.click('确认并继续');
  const checks=Array.from(ui.host.querySelectorAll('.beauty-share-contents [role=checkbox]'));
  expect(checks).toHaveLength(6);expect(checks.every(box=>box.getAttribute('aria-checked')==='true')).toBe(true);
  for(const text of ['包含聊天布局','包含聊天背景','包含心象'])await act(async()=>{Array.from(ui.host.querySelectorAll('label')).find(label=>label.textContent?.includes(text))!.querySelector<HTMLElement>('[role=checkbox]')!.click();});
  mocks.request.mockResolvedValueOnce({}).mockResolvedValueOnce({submissions:[],offset:0,total:0,pageSize:12,nextOffset:null});
  await ui.click('送交审核');await settle(()=>expect(mocks.request).toHaveBeenCalled());
  expect(Object.keys(mocks.request.mock.calls[0][1].body.package.parts).sort()).toEqual(['bubbles','css','sound']);expect(value).toEqual(original);
 }finally{await ui.close();}
});

it('confirms withdrawal, supports cancellation, and sends the exact pending revision',async()=>{
 const item={id:'work',kind:'chat-decoration',status:'pending',metadata:{name:'待审作品'},latestRevision:'r2',pendingRevision:'r2',publishedRevision:'r1',shareCode:'S-123456789ABC'};
 const listing={submissions:[item],offset:0,total:1,pageSize:12,nextOffset:null};
 mocks.request.mockResolvedValue(listing);const ui=await mount(async()=>pack());
 try{
  await ui.click('我的提交');mocks.request.mockClear();await ui.click('撤回本次提交');
  expect(document.querySelector('dialog')?.textContent).toContain('已上线版本和原分享码继续保留');expect(mocks.request).not.toHaveBeenCalled();
  await act(async()=>{Array.from(document.querySelectorAll('dialog button')).find(b=>b.textContent==='取消')!.dispatchEvent(new MouseEvent('click',{bubbles:true}));});
  expect(mocks.request).not.toHaveBeenCalled();expect(ui.host.textContent).toContain('人工审核中');
  await ui.click('撤回本次提交');
  mocks.request.mockResolvedValueOnce({withdrawn:true}).mockResolvedValueOnce({...listing,submissions:[{...item,status:'withdrawn',pendingRevision:null}]});
  await act(async()=>{Array.from(document.querySelectorAll('dialog button')).find(b=>b.textContent==='确认撤回')!.dispatchEvent(new MouseEvent('click',{bubbles:true}));});
  expect(mocks.request).toHaveBeenNthCalledWith(1,'/submissions/work/withdraw',{method:'POST',token:'test-token',body:{expectedRevision:'r2'}});
  expect(ui.host.textContent).toContain('已撤回');expect(ui.host.textContent).toContain('S-123456789ABC');expect(ui.host.textContent).not.toContain('撤回本次提交');
 }finally{await ui.close();}
});
it('shows withdrawal conflicts and refreshes rather than pretending to have withdrawn',async()=>{
 const item={id:'work',kind:'chat-decoration',status:'pending',metadata:{name:'待审作品'},latestRevision:'r2',pendingRevision:'r2'};
 const listing={submissions:[item],offset:0,total:1,pageSize:12,nextOffset:null};mocks.request.mockResolvedValue(listing);const ui=await mount(async()=>pack());
 try{
  await ui.click('我的提交');await ui.click('撤回本次提交');
  mocks.request.mockRejectedValueOnce(Error('这份提交已处理')).mockResolvedValueOnce({...listing,submissions:[{...item,status:'approved',pendingRevision:null}]});
  await act(async()=>{Array.from(document.querySelectorAll('dialog button')).find(b=>b.textContent==='确认撤回')!.dispatchEvent(new MouseEvent('click',{bubbles:true}));});
  expect(document.querySelector('dialog [role=alert]')?.textContent).toBe('这份提交已处理');expect(ui.host.textContent).toContain('审核通过');expect(ui.host.querySelector('article .beauty-status')?.textContent).toBe('审核通过');
 }finally{await ui.close();}
});

it('allows the same local original to be resubmitted after withdrawal',async()=>{
 const {beautyFingerprint}=await import('./beautySourceBinding');
 const value=pack(),fingerprint=await beautyFingerprint(value,'chat-decoration');
 const item={id:'work',kind:'chat-decoration',status:'withdrawn',metadata:{name:'奶油气泡',credit:'测试作者',platforms:['糯米机美化群'],contact:'',allowRemix:true,allowRedistribute:true,bugFeedback:'welcome',message:'',exportVersion:'test'},latestRevision:'r2',pendingRevision:null};
 const listing={submissions:[item],offset:0,total:1,pageSize:12,nextOffset:null};
 mocks.assets.set('beauty_binding_test-author_work',JSON.stringify({sourceId:'stable',kind:'chat-decoration',fingerprint,revision:'r2'}));
 mocks.request.mockResolvedValue(listing);const ui=await mount(async()=>value,'stable',async()=>value);
 try{
  await ui.click('我的提交');await ui.click('一键更新');
  await vi.waitFor(async()=>{await act(async()=>{});expect(document.querySelector('dialog')).not.toBeNull();});
  mocks.request.mockResolvedValueOnce({id:'work',revision:'r3'}).mockResolvedValueOnce({...listing,submissions:[{...item,status:'pending',pendingRevision:'r3',latestRevision:'r3'}]});
  await act(async()=>{Array.from(document.querySelectorAll('dialog button')).find(b=>b.textContent==='提交审核')!.dispatchEvent(new MouseEvent('click',{bubbles:true}));});
  await settle(()=>expect(ui.host.querySelector('article .beauty-status')?.textContent).toBe('人工审核中'));
  expect(mocks.request).toHaveBeenCalledWith('/submissions/work',expect.objectContaining({body:expect.objectContaining({expectedRevision:'r2'})}));
  expect(ui.host.querySelector('article .beauty-status')?.textContent).toBe('人工审核中');
 }finally{await ui.close();}
});
it('查找投稿：确认候选词的回车不搜，单独按回车才按框里的词搜一次',async()=>{
 const ui=await mount(async()=>pack());
 mocks.request.mockResolvedValue({submissions:[],offset:0,total:0,pageSize:12,nextOffset:null});
 try{
  await ui.click('我的提交');mocks.request.mockClear();
  const input=ui.host.querySelector<HTMLInputElement>('[aria-label="查找作品"]')!;
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'月光');input.dispatchEvent(new Event('input',{bubbles:true}));});
  const enter=(init:KeyboardEventInit)=>act(async()=>{input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,...init}));});
  await enter({isComposing:true});await enter({keyCode:229});
  expect(mocks.request).not.toHaveBeenCalled();
  await enter({});
  expect(mocks.request).toHaveBeenCalledTimes(1);
  expect(mocks.request.mock.calls[0][0]).toContain('q='+encodeURIComponent('月光'));
  expect(ui.host.textContent).toContain('未找到匹配的作品');
 }finally{await ui.close();}
});

describe('投稿前按领取的规则检查样式',()=>{
 const NESTED='{color:red;&:hover{color:blue}}';
 const listing={submissions:[],offset:0,total:0,pageSize:12,nextOffset:null};
 const importEvents=()=>mocks.track.mock.calls.filter(([name])=>/^(?:美化导入被拒|询问加载外部样式)$/.test(name));
 const submitted=()=>mocks.request.mock.calls.filter(([path,options])=>path.startsWith('/submissions')&&options?.method==='POST');
 beforeEach(()=>{vi.spyOn(console,'warn').mockImplementation(()=>{});});
 afterEach(()=>{vi.restoreAllMocks();});

 it.each([
  ['心象','.sully-psyche-card',(customCss:string)=>({parts:{psyche:{styleId:'custom',customCss}}})],
  ['气泡','.sully-bubble-ai',(customCss:string)=>({parts:{bubbles:{user:{},ai:{},customCss}}})],
  ['日程表','.sully-schedule-root',(customCss:string)=>({parts:{schedule:{preset:'original',customCss}}})],
 ] as const)('%s含嵌套规则时停下，写明原因和选择器',async(label,selector,make)=>{
  const ui=await mount(async()=>({...pack(),...make(selector+NESTED)}));
  try{
   await ui.click('确认并继续');mocks.request.mockResolvedValue(listing);await ui.click('送交审核');
   await settle(()=>expect(ui.host.querySelector('[role="alert"]')?.textContent).toBe(`他人将无法导入此作品，请修改后再分享。此${label}样式包含嵌套规则，无法导入：${selector}`));
   expect(submitted()).toEqual([]);expect(ui.host.textContent).toContain('已确认');expect(importEvents()).toEqual([]);
  }finally{await ui.close();}
 });

 it('外观预设同样检查；取消勾选有问题的部分后可以投稿',async()=>{
  const value={type:'sully_appearance_preset',version:1,name:'夜色',theme:{hue:1,journalAppearance:{preset:'original',customCss:'.sully-journal-root'+NESTED}}};
  const ui=await mount(async()=>value,undefined,undefined,'appearance');
  try{
   await ui.click('确认并继续');mocks.request.mockResolvedValue(listing);await ui.click('送交审核');
   await settle(()=>expect(ui.host.querySelector('[role="alert"]')?.textContent).toContain('此交换日记样式包含嵌套规则，无法导入：.sully-journal-root'));
   expect(submitted()).toEqual([]);
   await act(async()=>{Array.from(ui.host.querySelectorAll('label')).find(item=>item.textContent?.includes('包含交换日记'))!.querySelector<HTMLElement>('[role=checkbox]')!.click();});
   await ui.click('送交审核');await settle(()=>expect(ui.host.textContent).toContain('作品已提交'));
   expect(submitted()).toHaveLength(1);
  }finally{await ui.close();}
 });

 it('含 @import 时照常投稿，附上提示',async()=>{
  const ui=await mount(async()=>({...pack(),parts:{css:'@import "https://fonts.example/a.css"; .sully-chat-header{color:red}'}}));
  try{
   await ui.click('确认并继续');mocks.request.mockResolvedValue(listing);await ui.click('送交审核');
   await settle(()=>expect(ui.host.querySelector('[role="status"]')?.textContent).toMatch(/作品已提交.*来源：fonts\.example。$/));
   expect(submitted()).toHaveLength(1);expect(importEvents()).toEqual([]);
  }finally{await ui.close();}
 });

 it('一键更新在上传前同样停下',async()=>{
  const value={...pack(),parts:{psyche:{styleId:'custom',customCss:'.sully-psyche-card'+NESTED}}};
  const item={id:'work',kind:'chat-decoration',status:'approved',metadata:{name:'奶油气泡'},latestRevision:'r1',pendingRevision:null};
  mocks.assets.set('beauty_binding_test-author_work',JSON.stringify({sourceId:'stable',kind:'chat-decoration',fingerprint:'旧内容',revision:'r1'}));
  mocks.request.mockResolvedValue({...listing,submissions:[item],total:1});const ui=await mount(async()=>value,'stable');
  try{
   await ui.click('我的提交');await ui.click('一键更新');await settle(()=>expect(document.querySelector('dialog')).not.toBeNull());
   await act(async()=>{Array.from(document.querySelectorAll('dialog button')).find(b=>b.textContent==='提交审核')!.dispatchEvent(new MouseEvent('click',{bubbles:true}));});
   await settle(()=>expect(document.querySelector('dialog [role=alert]')?.textContent).toContain('此心象样式包含嵌套规则，无法导入：.sully-psyche-card'));
   expect(submitted()).toEqual([]);
  }finally{await ui.close();}
 });
});
