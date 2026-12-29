// @vitest-environment jsdom
import React,{act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {StoryMemoryReceipt,StoryTheaterEntry} from '../types';
import StoryArchivePanel from '../components/date/story/StoryArchivePanel';
import {saveStoryCreationNotes} from './storyTheaterMemoryConversion';
import {convertStoryArchiveToMemory} from './storyRoleMemoryConversion';
import {withStoryReceipt} from './storySummaryBoxes';
import {shareOrDownloadBlob} from './shareExport';
import {regenerateStoryArchiveSummary,regenerateStoryVectorArchive,unpackLatestStoryArchive} from './storyTheaterArchive';
import {trackEvent} from './analytics';
import {dismissGeneration} from './generationRuns';
import {getStoryTask, runStoryTask} from './storyTasks';
vi.mock('@phosphor-icons/react',()=>({Archive:()=>null,ArrowClockwise:()=>null,ArrowLeft:()=>null,DownloadSimple:()=>null,SpinnerGap:()=>null,X:()=>null,MagnifyingGlass:()=>null}));
vi.mock('../context/OSContext',()=>({useOS:()=>({characters:[{id:'a',name:'阿泽',memoryPalaceEnabled:true},{id:'b',name:'小北',memoryPalaceEnabled:false}],userProfile:{name:'用户'},apiConfig:{baseUrl:'mock',model:'test'},memoryPalaceConfig:{lightLLM:{baseUrl:'mock',model:'test'},embedding:{}},addToast:vi.fn()})}));
vi.mock('../components/date/story/StoryTheaterTheme',()=>({StoryAppearanceButton:()=>null}));
vi.mock('./storyTheaterMemoryConversion',async original=>({...await original<any>(),saveStoryCreationNotes:vi.fn()}));
vi.mock('./storyRoleMemoryConversion',()=>({convertStoryArchiveToMemory:vi.fn()}));
vi.mock('./shareExport',()=>({shareOrDownloadBlob:vi.fn().mockResolvedValue('downloaded')}));
vi.mock('./analytics',()=>({trackEvent:vi.fn()}));
vi.mock('./storyTheaterArchive',async original=>({...await original<any>(),regenerateStoryArchiveSummary:vi.fn(),regenerateStoryVectorArchive:vi.fn(),resolveStoryVectorApis:()=>({embedding:{},llm:{}}),unpackLatestStoryArchive:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
let root:ReturnType<typeof createRoot>,host:HTMLDivElement,entry:StoryTheaterEntry;
beforeEach(()=>{
 sessionStorage.clear();
 vi.clearAllMocks();dismissGeneration('story-archive:story');entry={id:'story',title:'车站',characterIds:['a','b'],mask:{type:'user'},archives:[{id:'one',strategy:'summary',summary:'雨夜等待的完整摘要。',fromMessageId:1,toMessageId:5,messageCount:5,createdAt:1},{id:'two',strategy:'summary',summary:'第二幕一起回家。',fromMessageId:6,toMessageId:9,messageCount:4,createdAt:2}]} as StoryTheaterEntry;
 host=document.createElement('div');document.body.appendChild(host);root=createRoot(host);
});
afterEach(()=>{act(()=>root.unmount());host.remove();});
const button=(text:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent?.includes(text))!;
const exportedText=()=>new Promise<string>((resolve,reject)=>{
 const reader=new FileReader();
 reader.onload=()=>resolve(String(reader.result));
 reader.onerror=()=>reject(reader.error);
 reader.readAsText(vi.mocked(shareOrDownloadBlob).mock.calls[0][0].blob);
});
const confirmButton=(text:string)=>Array.from(document.body.querySelectorAll('[role="dialog"] button')).find(b=>b.textContent?.trim()===text) as HTMLButtonElement;

function mount(){function App(){const [value,setValue]=useState(entry);return React.createElement(StoryArchivePanel,{entry:value,userName:'小明',onUpdated:setValue,onBack:()=>{}});}act(()=>root.render(React.createElement(App)));}
it('校对拆成的事件独立勾选与导出；共用原文按批拆开',async()=>{
 entry.archives[1].reviewItems=[{id:'dream',storyDate:'梦中',content:'幻境见花。'},{id:'waking',storyDate:'次日',content:'破晓赴约。'}];
 mount();
 expect(host.querySelectorAll('input[type=checkbox]')).toHaveLength(3);
 act(()=>host.querySelector<HTMLInputElement>('[aria-label="选择事件盒 3"]')!.click());
 await act(async()=>button('导出选中').click());
 const content=await exportedText();
 expect(content).toContain('【次日】破晓赴约。');
 expect(content).not.toContain('幻境见花。');
 expect(host.querySelectorAll('[aria-label="拆开本批事件盒"]')).toHaveLength(1);
 expect(host.querySelector('[aria-label="重新总结事件盒 3"]')).toBeNull();
});
it('勾选与导出均不会直接写入角色记忆或创作纪念',async()=>{
 mount();expect(button('写创作纪念').disabled).toBe(true);
 expect(host.querySelector('input[type=date]')).toBeNull();
 expect(host.querySelector('select')).toBeNull();
 act(()=>host.querySelector<HTMLInputElement>('[aria-label="选择事件盒 1"]')!.click());
 await act(async()=>button('导出选中').click());
 const text=await exportedText();
 expect(text).toContain('雨夜等待');expect(text).not.toContain('第二幕');
 vi.mocked(shareOrDownloadBlob).mockResolvedValueOnce('cancelled');
 await act(async()=>button('导出选中').click());
 expect(host.textContent).toContain('已取消导出');
 expect(saveStoryCreationNotes).not.toHaveBeenCalled();
 expect(convertStoryArchiveToMemory).not.toHaveBeenCalled();
});
async function prepareNote(){
 mount();
 act(()=>host.querySelector<HTMLInputElement>('[aria-label="选择事件盒 1"]')!.click());
 act(()=>button('写创作纪念').click());
 const select=host.querySelector('select')!;
 expect(select.value).toBe('');expect(select.options[2].disabled).toBe(true);
 act(()=>{select.value='a';select.dispatchEvent(new Event('change',{bubbles:true}));});
 expect(button('核对并保存').disabled).toBe(true);
 const input=host.querySelector('textarea')!;
 act(()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,'共写片段');input.dispatchEvent(new Event('input',{bubbles:true}));});
 expect(host.textContent).toContain('剧情模式 · 创作纪念');
 await act(async()=>button('核对并保存').click());
 return input;
}
it('明确选择接收者、填写纪念与确认后才写，取消及失败保留草稿',async()=>{
 vi.mocked(saveStoryCreationNotes).mockRejectedValueOnce(new Error('网络不可用')).mockResolvedValueOnce(entry);
 const input=await prepareNote();
 await act(async()=>confirmButton('取消').click());
 expect(saveStoryCreationNotes).not.toHaveBeenCalled();
 await act(async()=>button('核对并保存').click());
 await act(async()=>confirmButton('确认保存纪念').click());
 expect(host.querySelector('[role=alert]')!.textContent).toContain('网络不可用');
 expect(input.value).toBe('共写片段');
 await act(async()=>button('核对并保存').click());
 await act(async()=>confirmButton('确认保存纪念').click());
 expect(saveStoryCreationNotes).toHaveBeenCalledWith(entry,expect.objectContaining({id:'a'}),[{source:expect.objectContaining({id:'one'}),note:'共写片段'}],{},undefined,expect.any(AbortSignal));
 expect(host.textContent).toContain('已保存 1 条创作纪念');
});
it('regenerates one box without selection or a memory date, disables actions while pending, and renders the saved summary',async()=>{
 let release!:(value:StoryTheaterEntry)=>void;
 vi.mocked(regenerateStoryArchiveSummary).mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
 mount();const regenerateButton=host.querySelector<HTMLButtonElement>('[aria-label="重新总结事件盒 1"]')!;
 await act(async()=>regenerateButton.click());
 expect(regenerateStoryArchiveSummary).not.toHaveBeenCalled();
 await act(async()=>confirmButton('重新总结').click());
 expect(regenerateStoryArchiveSummary).toHaveBeenCalledWith('story','one',expect.objectContaining({model:'test'}),expect.any(AbortSignal));
 expect(regenerateButton.disabled).toBe(true);expect(button('导出选中').disabled).toBe(true);expect(host.querySelector<HTMLButtonElement>('[aria-label="返回剧情"]')!.disabled).toBe(false);
 expect(saveStoryCreationNotes).not.toHaveBeenCalled();
 await act(async()=>release({...entry,archives:entry.archives.map(b=>b.id==='one'?{...b,summary:'已重新整理的剧情正文'}:b)}));
 expect(host.textContent).toContain('已重新整理的剧情正文');expect(host.textContent).toContain('第二幕一起回家');expect(regenerateButton.disabled).toBe(false);
});
it('retains summary after a failed regeneration, and exposes empty boxes for recovery',async()=>{
 entry.archives[1].summary='';vi.mocked(regenerateStoryArchiveSummary).mockRejectedValueOnce(new Error('模型未返回事件盒正文'));
 mount();expect(host.querySelector('[aria-label="重新总结事件盒 2"]')).not.toBeNull();
 await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="重新总结事件盒 1"]')!.click());
 await act(async()=>confirmButton('重新总结').click());
 expect(host.querySelector('[role="alert"]')!.textContent).toContain('未返回事件盒正文');expect(host.textContent).toContain('雨夜等待的完整摘要');
 expect(host.querySelector<HTMLButtonElement>('[aria-label="重新总结事件盒 1"]')!.disabled).toBe(false);
});
it('exposes unpack only on the latest summary box, respects confirmation cancel, and tracks only confirmed unpacks',async()=>{
 entry.archives[1]={...entry.archives[1],memoryConversions:{a:{date:'2026-09-02',convertedAt:5,destination:'palace',memoryIds:['m1'],skipped:0}}};
 vi.mocked(unpackLatestStoryArchive).mockResolvedValueOnce({
  entry:{...entry,archives:[entry.archives[0]]},
  removedArchive:entry.archives[1],
  restoredCount:4,
 });
 mount();
 expect(host.querySelector('[aria-label="拆开事件盒 1"]')).toBeNull();
 const unpackBtn=host.querySelector<HTMLButtonElement>('[aria-label="拆开事件盒 2"]')!;
 expect(unpackBtn).not.toBeNull();

 await act(async()=>unpackBtn.click());
 expect(document.body.textContent).toContain('阿泽');
 await act(async()=>confirmButton('取消').click());
 expect(unpackLatestStoryArchive).not.toHaveBeenCalled();
 expect(trackEvent).not.toHaveBeenCalled();

 await act(async()=>unpackBtn.click());
 await act(async()=>confirmButton('拆开还原').click());
 expect(unpackLatestStoryArchive).toHaveBeenCalledWith('story','two');
 expect(trackEvent).toHaveBeenCalledWith('拆开剧情事件盒',{入口:'事件盒页',类型:'事件盒',结果:'成功'});
 expect(host.querySelector('[aria-label="拆开事件盒 2"]')).toBeNull();
 expect(host.querySelector('[aria-label="拆开事件盒 1"]')).not.toBeNull();
});
it('最新一批是独立向量时可拆开，更早的事件盒需等它拆开；条目删空也能重新总结',async()=>{
 entry.archives.push({id:'vec',strategy:'vector',memoryNodeIds:['gone'],fromMessageId:10,toMessageId:14,messageCount:5,createdAt:3});
 mount();
 expect(host.querySelector('[aria-label="拆开事件盒 2"]')).toBeNull();
 expect(host.querySelector('[aria-label="拆开向量批次 1"]')).not.toBeNull();
 expect(host.querySelector<HTMLButtonElement>('[aria-label="重新总结向量批次 1"]')!.disabled).toBe(false);
 expect(host.querySelector<HTMLInputElement>('[aria-label="选择向量批次 1"]')!.disabled).toBe(false);
 act(()=>host.querySelector<HTMLInputElement>('[aria-label="选择向量批次 1"]')!.click());
 expect(button('写创作纪念').disabled).toBe(true);
 act(()=>button('转为角色记忆').click());
 chooseRecipient('a');
 expect(host.querySelector<HTMLInputElement>('[aria-label="选择向量批次 1"]')!.checked).toBe(false);
 expect(host.querySelector('[aria-label="向量批次 1 记忆日期"]')).toBeNull();
 expect(button('一键转为角色记忆').disabled).toBe(true);
});
it('多批重新总结逐批保存，中途失败时保留已完成的，重试只处理剩余批次',async()=>{
 entry.archives.push({id:'vec',strategy:'vector',memoryNodeIds:['n'],fromMessageId:10,toMessageId:14,messageCount:5,createdAt:3});
 const saved={...entry,archives:entry.archives.map(b=>b.id==='two'?{...b,summary:'第二幕新摘要'}:b)};
 vi.mocked(regenerateStoryArchiveSummary).mockResolvedValueOnce(saved);
 vi.mocked(regenerateStoryVectorArchive).mockRejectedValueOnce(new Error('HTTP 429')).mockResolvedValueOnce(saved);
 mount();
 for(const label of ['选择事件盒 2','选择向量批次 1'])act(()=>host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!.click());
 await act(async()=>(Array.from(host.querySelectorAll('footer button')).find(b=>b.textContent==='重新总结') as HTMLButtonElement).click());
 expect(document.body.textContent).toContain('重新总结选中的 2 批？');
 await act(async()=>confirmButton('重新总结').click());
 expect(host.textContent).toContain('第二幕新摘要');
 expect(host.textContent).toContain('已重新总结 1 批，其余未变更');
 expect(host.querySelector('[role="alert"]')).not.toBeNull();
 expect(host.querySelector<HTMLInputElement>('[aria-label="选择事件盒 2"]')!.checked).toBe(false);
 expect(host.querySelector<HTMLInputElement>('[aria-label="选择向量批次 1"]')!.checked).toBe(true);
 await act(async()=>button('重试').click());
 expect(regenerateStoryArchiveSummary).toHaveBeenCalledTimes(1);
 expect(regenerateStoryVectorArchive).toHaveBeenCalledTimes(2);
 expect(vi.mocked(regenerateStoryVectorArchive).mock.calls[1].slice(0,3)).toEqual(['story','vec',{embedding:{},llm:{},userName:'小明'}]);
});
it('停止创作纪念，取消向量化并保留选择和草稿',async()=>{
 vi.mocked(saveStoryCreationNotes).mockImplementationOnce(()=>new Promise(()=>{}));
 const input=await prepareNote();
 await act(async()=>confirmButton('确认保存纪念').click());
 const now=vi.spyOn(Date,'now').mockReturnValue(Date.now()+1000);
 try{await act(async()=>button('停止').click());}finally{now.mockRestore();}
 expect(vi.mocked(saveStoryCreationNotes).mock.calls[0][5]!.aborted).toBe(true);
 expect(host.querySelector('[role="alert"]')).toBeNull();
 expect(input.value).toBe('共写片段');
 act(()=>host.querySelector<HTMLButtonElement>('[aria-label="返回档案"]')!.click());
 expect(host.querySelector<HTMLInputElement>('[aria-label="选择事件盒 1"]')!.checked).toBe(true);
});

function chooseRecipient(id: string) {
    const select = host.querySelector<HTMLSelectElement>('[aria-label="接收记忆的角色"]')!;
    act(() => { select.value = id; select.dispatchEvent(new Event('change', { bubbles: true })); });
}

function setDate(label: string, date: string) {
    const input = host.querySelector<HTMLInputElement>('[aria-label="' + label + ' 记忆日期"]')!;
    act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, date);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
}

const convertMock = vi.mocked(convertStoryArchiveToMemory);
function saveConversion(options: Parameters<typeof convertStoryArchiveToMemory>[0]) {
    const { source, recipient, date, mode } = options;
    const receipt: StoryMemoryReceipt = {
        convertedAt: 10, date, destination: recipient.memoryPalaceEnabled ? 'palace' : 'neural',
        memoryIds: ['new-memory'], skipped: 0, ...(mode === 'real' ? { asRealPast: true } : {}),
    };
    entry = { ...entry, archives: entry.archives.map(batch => batch.id === source.batchId
        ? withStoryReceipt(batch, source.reviewItemId, recipient.id, 'memory', receipt) : batch) };
    return Promise.resolve({ entry, receipt, alreadyConverted: false });
}

it('重新总结占用时先处理冲突，转为角色记忆期间也保护当前剧情的归档', async () => {
    const controller = new AbortController();
    let finish!: () => void;
    const rewriting = runStoryTask('story', { kind: 'regenerate', label: '重新总结归档', stop: () => controller.abort() },
        () => new Promise<void>(resolve => {
            finish = resolve;
            controller.signal.addEventListener('abort', () => resolve(), { once: true });
        }));
    try {
        mount();
        act(() => host.querySelector<HTMLInputElement>('[aria-label="选择事件盒 1"]')!.click());
        act(() => button('转为角色记忆').click());
        chooseRecipient('a');
        setDate('事件盒 1', '2018-06-12');
        await act(async () => button('一键转为角色记忆').click());
        expect(document.body.textContent).toContain('正在重新总结归档');
        await act(async () => confirmButton('继续等待').click());
        expect(convertMock).not.toHaveBeenCalled();
        expect(controller.signal.aborted).toBe(false);

        convertMock.mockImplementationOnce(async options => {
            expect(getStoryTask('story')).toMatchObject({ kind: 'roleMemory', signal: options.signal });
            await expect(runStoryTask('story', { kind: 'floors', label: '拆开归档' }, async () => {})).rejects.toThrow('正在转为角色记忆');
            return saveConversion(options);
        });
        await act(async () => button('一键转为角色记忆').click());
        await act(async () => confirmButton('停止').click());
        expect(controller.signal.aborted).toBe(true);
        expect(convertMock).toHaveBeenCalledTimes(1);
        expect(host.textContent).toContain('已转为真实往事 · 2018-06-12');
        expect(getStoryTask('story')).toBeUndefined();
    } finally {
        finish();
        await rewriting;
    }
});

it.each(['失败', '停止'])('批量在第二盒%s后保留日期，未开宫殿也可只续跑剩余项', async outcome => {
    convertMock.mockImplementationOnce(saveConversion);
    if (outcome === '失败') convertMock.mockRejectedValueOnce(new Error('第二盒提取失败'));
    else convertMock.mockImplementationOnce(({ signal }) => new Promise((_, reject) =>
        signal!.addEventListener('abort', () => reject(new DOMException('已停止', 'AbortError')), { once: true })));
    convertMock.mockImplementationOnce(saveConversion);
    mount();
    act(() => button('全选').click());
    act(() => button('转为角色记忆').click());
    chooseRecipient('b');
    expect(host.textContent).toContain('存入神经链接');
    expect(button('一键转为角色记忆').disabled).toBe(true);
    setDate('事件盒 1', '2001-01-02');
    expect(button('一键转为角色记忆').disabled).toBe(true);
    setDate('事件盒 2', '2002-03-04');
    await act(async () => button('一键转为角色记忆').click());
    if (outcome === '停止') {
        const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
        try { await act(async () => button('停止').click()); } finally { clock.mockRestore(); }
        expect(convertMock.mock.calls[1][0].signal!.aborted).toBe(true);
    }
    expect(host.textContent).toContain('已转为真实往事 · 2001-01-02 · 1 条记忆');
    expect(host.querySelector('[aria-label="事件盒 1 记忆日期"]')).toBeNull();
    expect(host.querySelector<HTMLInputElement>('[aria-label="事件盒 2 记忆日期"]')!.value).toBe('2002-03-04');
    await act(async () => button(outcome === '失败' ? '重试未完成项' : '一键转为角色记忆').click());
    expect(convertMock.mock.calls.map(([o]) => [o.source.id, o.date, o.mode, o.recipient.id])).toEqual([
        ['one', '2001-01-02', 'real', 'b'], ['two', '2002-03-04', 'real', 'b'], ['two', '2002-03-04', 'real', 'b'],
    ]);
    expect(button('一键转为角色记忆').disabled).toBe(true);
    const results = vi.mocked(trackEvent).mock.calls.filter(([name]) => name === '转化剧情角色记忆').map(([, data]) => data);
    expect(results).toEqual(outcome === '失败' ? [{ 结果: '成功' }, { 结果: '失败' }, { 结果: '成功' }] : [{ 结果: '成功' }, { 结果: '成功' }]);
});

it('旧纪念可另存默认的真实往事，旧转化可另写纪念；只在点击转入后写入', async () => {
    const old: StoryMemoryReceipt = { date: '2000-01-01', convertedAt: 1, destination: 'palace', memoryIds: ['m'], skipped: 0 };
    entry.mask = { type: 'character', id: 'b' };
    entry.archives[0].memoryConversions = { a: { ...old, creationNote: true } };
    entry.archives[1].memoryConversions = { a: old };
    convertMock.mockImplementationOnce(saveConversion);
    mount();
    act(() => button('转为角色记忆').click());
    chooseRecipient('a');
    act(() => button('选择未转化').click());
    expect(host.querySelector('[aria-label="事件盒 2 记忆日期"]')).toBeNull();
    setDate('事件盒 1', '1999-12-31');
    expect(host.querySelector<HTMLInputElement>('[aria-label="作为虚构剧情"]')!.checked).toBe(false);
    expect(host.textContent).toContain('默认按真实往事转入');
    expect(host.textContent).toContain('本场扮演「小北」');
    expect(host.textContent).toContain('阿泽亲历或知晓的内容');
    expect(host.textContent).toContain('已转为剧情经历 · 2000-01-01');
    expect(convertMock).not.toHaveBeenCalled();
    await act(async () => button('一键转为角色记忆').click());
    expect(convertMock).toHaveBeenCalledWith(expect.objectContaining({ mode: 'real', userName: '用户', identityName: '小北', date: '1999-12-31' }));
    expect(host.textContent).toContain('已转为真实往事 · 1999-12-31');

    act(() => host.querySelector<HTMLButtonElement>('[aria-label="返回档案"]')!.click());
    expect(host.textContent).toContain('阿泽 · 真实往事 · 1999-12-31 · 1 条记忆');
    expect(host.textContent).toContain('阿泽 · 已存创作纪念 · 2000-01-01');
    expect(host.textContent).toContain('阿泽 · 剧情经历 · 2000-01-01 · 1 条记忆');
    act(() => host.querySelector<HTMLInputElement>('[aria-label="选择事件盒 2"]')!.click());
    act(() => button('写创作纪念').click());
    const select = host.querySelector('select')!;
    act(() => { select.value = 'a'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(host.querySelector('[aria-label="事件盒 1 摘记"]')).toBeNull();
    expect(host.querySelector('[aria-label="事件盒 2 摘记"]')).not.toBeNull();
});

it('勾选虚构剧情后换接收人也保留选择，使用同一按钮按剧情经历转入', async () => {
    convertMock.mockImplementationOnce(saveConversion);
    mount();
    act(() => host.querySelector<HTMLInputElement>('[aria-label="选择事件盒 1"]')!.click());
    act(() => button('转为角色记忆').click());
    chooseRecipient('a');
    act(() => host.querySelector<HTMLInputElement>('[aria-label="作为虚构剧情"]')!.click());
    chooseRecipient('b');
    expect(host.querySelector<HTMLInputElement>('[aria-label="作为虚构剧情"]')!.checked).toBe(true);
    expect(host.textContent).toContain('这是《车站》中的剧情经历');
    setDate('事件盒 1', '2010-05-21');
    expect(convertMock).not.toHaveBeenCalled();
    await act(async () => button('一键转为角色记忆').click());
    expect(convertMock).toHaveBeenCalledWith(expect.objectContaining({ mode: 'story', recipient: expect.objectContaining({ id: 'b' }), date: '2010-05-21' }));
    expect(host.textContent).toContain('已转为剧情经历 · 2010-05-21');
    expect(saveStoryCreationNotes).not.toHaveBeenCalled();
});

it('离开再打开归档保留待转入的角色、日期和虚构选择，成功的盒子只展示回执', async () => {
    convertMock.mockImplementationOnce(saveConversion).mockRejectedValueOnce(new Error('第二盒提取失败')).mockImplementationOnce(saveConversion);
    mount();
    act(() => button('全选').click());
    act(() => button('转为角色记忆').click());
    chooseRecipient('b');
    act(() => host.querySelector<HTMLInputElement>('[aria-label="作为虚构剧情"]')!.click());
    setDate('事件盒 1', '1901-02-03');
    setDate('事件盒 2', '1902-03-04');
    await act(async () => button('一键转为角色记忆').click());
    act(() => root.unmount());
    root = createRoot(host);
    mount();
    act(() => button('转为角色记忆').click());
    expect(host.querySelector<HTMLSelectElement>('[aria-label="接收记忆的角色"]')!.value).toBe('b');
    expect(host.querySelector<HTMLInputElement>('[aria-label="作为虚构剧情"]')!.checked).toBe(true);
    expect(host.querySelector('[aria-label="事件盒 1 记忆日期"]')).toBeNull();
    expect(host.querySelector<HTMLInputElement>('[aria-label="事件盒 2 记忆日期"]')!.value).toBe('1902-03-04');
    expect(convertMock).toHaveBeenCalledTimes(2);
    await act(async () => button('一键转为角色记忆').click());
    expect(convertMock.mock.calls.map(([o]) => [o.source.id, o.recipient.id, o.mode])).toEqual([
        ['one', 'b', 'story'], ['two', 'b', 'story'], ['two', 'b', 'story'],
    ]);
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="返回档案"]')!.click());
    act(() => button('转为角色记忆').click());
    expect(host.querySelector<HTMLSelectElement>('[aria-label="接收记忆的角色"]')!.value).toBe('');
});
