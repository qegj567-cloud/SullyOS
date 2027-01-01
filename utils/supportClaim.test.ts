// @vitest-environment jsdom
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, expect, it, vi} from 'vitest';
import SupportReport from '../components/settings/receipts/SupportReport';
import {trackEvent} from './analytics';
import {isReceiptRequest, receiptUrl} from './supportReceiptEndpoint';
import {claimStamp, type ReceiptMonth} from './supportReceiptQuery';

vi.mock('./analytics', () => ({trackEvent:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks(); });

it('keeps only official claim, lookup and directory paths out of diagnostics', () => {
    for(const month of ['202611','202612'] as const) {
        for(const path of ['lookup','claim','names'] as const) {
            const url = receiptUrl(month,path) + (path==='names'?'?page=0':'');
            expect(isReceiptRequest(url)).toBe(true);
            expect(isReceiptRequest(url+'&debug=true')).toBe(false);
            expect(isReceiptRequest(url.replace('.com/', '.com.invalid/'))).toBe(false);
        }
    }
    expect(claimStamp('2026-12-31 23:59:01')).toBe('2026-12-31T23:59');
    expect(claimStamp('2026-11-31 23:59')).toBeUndefined();
    expect(claimStamp('2026-12-31 23:59')).toBe('2026-12-31T23:59');
});

function setAmount(host: HTMLElement, value: string) {
    const input = host.querySelector<HTMLInputElement>('input[inputmode=decimal]')!;
    act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);
        input.dispatchEvent(new Event('input',{bubbles:true}));
    });
}

function chooseTime(host: HTMLElement, month: ReceiptMonth) {
    const click = (selector: string) => act(() => host.querySelector<HTMLElement>(selector)!.click());
    click('.bill-trigger');
    const date = '2026-' + month.slice(4) + '-08';
    const wheels = host.querySelectorAll<HTMLElement>('.bill-wheel');
    expect(wheels).toHaveLength(3);
    expect(wheels[0].children).toHaveLength(month === '202611' ? 30 : 31);
    [date, '19', '05'].forEach((value, i) => {
        act(() => wheels[i].querySelector<HTMLElement>('[data-value="' + value + '"]')!.click());
        expect(wheels[i].getAttribute('aria-valuetext')).toBe(value);
    });
    click('.bill-clock-actions .feeding-primary');
    expect(host.querySelector('.bill-trigger')?.textContent).toContain('19:05');
}

it.each(['202611','202612'] as ReceiptMonth[])('requires a deliberate hold, chosen minute and amount for %s without leaking fields', async month => {
    const host=document.createElement('div');
    document.body.append(host);
    const root=createRoot(host);
    const page={version:'fixture-v',total:2,page:0,names:['重复署名','重复署名']};
    const api=vi.fn().mockResolvedValueOnce(Response.json(page)).mockResolvedValueOnce(Response.json({matched:false}))
        .mockResolvedValueOnce(Response.json({matched:true,index:0,memo:'wrong row',directory:page}))
        .mockResolvedValueOnce(Response.json({matched:true,index:1,memo:'good',directory:page}));
    vi.stubGlobal('fetch',api);
    HTMLDialogElement.prototype.showModal=function(){this.open=true;};
    HTMLDialogElement.prototype.close=function(){this.open=false;};
    Element.prototype.scrollIntoView=vi.fn();
    try {
        await act(async()=>root.render(React.createElement(SupportReport,{month,onClose:vi.fn()})));
        const name=host.querySelectorAll<HTMLButtonElement>('.feeding-claim-name')[1];
        vi.useFakeTimers();
        function pointer(type:string,x=10) {
            const event = new MouseEvent(type,{bubbles:true,clientX:x,clientY:15});
            Object.defineProperties(event,{isPrimary:{value:true},pointerId:{value:1}});
            name.dispatchEvent(event);
        }
        act(()=>{ pointer('pointerdown'); pointer('pointermove',35); vi.advanceTimersByTime(550); });
        expect(host.querySelector('dialog')).toBeNull();
        act(()=>{ pointer('pointerdown'); vi.advanceTimersByTime(520); });
        expect(host.querySelector('dialog')?.textContent).toContain('确认要认领这个署名吗？');
        expect(host.querySelector('dialog input')).toBeNull();
        act(()=>host.querySelector<HTMLButtonElement>('dialog footer button')!.click());
        expect(host.querySelector('dialog [role=alert]')).toBeNull();
        expect(api).toHaveBeenCalledTimes(1);
        expect(host.querySelector('dialog details, dialog input:not([inputmode=decimal])')).toBeNull();
        const submit = async () => act(async () => {
            host.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
        });
        await submit();
        expect(host.querySelector('[role=alert]')?.textContent).toContain('选择');
        chooseTime(host, month);
        await submit();
        expect(host.querySelector('[role=alert]')?.textContent).toContain('实付金额');
        setAmount(host,'0.000');
        await submit();
        expect(api).toHaveBeenCalledTimes(1);
        setAmount(host,'６．６６');
        await submit();
        expect(host.querySelector('[role=alert]')?.textContent).toContain('对不上');
        expect(api.mock.calls[1][0]).toBe(receiptUrl(month,'claim'));
        expect(JSON.parse(api.mock.calls[1][1].body)).toEqual({index:1,version:'fixture-v',stamp:'2026-'+month.slice(4)+'-08T19:05',zone:'Asia/Shanghai',cents:666});
        await submit();
        expect(host.querySelector('[role=alert]')?.textContent).toContain('已更新');
        await submit();
        expect(host.querySelector('dialog')).toBeNull();
        expect(host.querySelector('.feeding-hit small')?.textContent).toBe('002');
        expect(JSON.stringify(vi.mocked(trackEvent).mock.calls)).not.toMatch(/重复署名|fixture-v|2026-|wrong row|good|Shanghai|666/);
    } finally {act(()=>root.unmount()); host.remove();}
});

it.each(['202611','202612'] as const)('offers alternate lookup and missing-record help inside a failed claim (%s)', async month=>{
    const host=document.createElement('div');
    document.body.append(host);
    const root=createRoot(host);
    const page={version:'sample',total:1,page:0,names:['署名']};
    const api=vi.fn().mockResolvedValueOnce(Response.json(page)).mockResolvedValueOnce(Response.json({matched:false}));
    vi.stubGlobal('fetch',api);
    HTMLDialogElement.prototype.showModal=function(){this.open=true;};
    HTMLDialogElement.prototype.close=function(){this.open=false;};
    try {
        await act(async()=>root.render(React.createElement(SupportReport,{month,onClose:vi.fn()})));
        const click = (selector:string)=>act(()=>host.querySelector<HTMLButtonElement>(selector)!.click());
        click('.feeding-hold-hint button');
        chooseTime(host, month);
        setAmount(host, '6.66');
        await act(async()=>{host.querySelector('dialog form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});
        click('dialog .feeding-missing');
        expect(host.querySelector('dialog aside:not([hidden])')?.textContent).toContain('补发'+(month==='202612'?'车票':'小票'));
        click('dialog .feeding-method');
        expect(host.querySelector('dialog')).toBeNull();
        expect(host.textContent).toContain('原始留言前两个字');
        expect(api).toHaveBeenCalledTimes(2);
        expect(vi.mocked(trackEvent).mock.calls.filter(([name])=>name==='打开投喂小票查询')).toHaveLength(1);
    } finally {act(()=>root.unmount()); host.remove();}
});

it('checks both clues immediately for generated aliases and rejects ties without choosing a row', async () => {
    const host=document.createElement('div');
    document.body.append(host);
    const root=createRoot(host);
    const page={version:'fixture-v',total:2,page:0,names:['署名','小名']};
    const api=vi.fn().mockResolvedValueOnce(Response.json(page))
        .mockResolvedValueOnce(Response.json({matched:false,ambiguous:true}))
        .mockResolvedValueOnce(Response.json({matched:true,index:1,memo:'留言',directory:page}));
    vi.stubGlobal('fetch',api);
    HTMLDialogElement.prototype.showModal=function(){this.open=true;};
    HTMLDialogElement.prototype.close=function(){this.open=false;};
    Element.prototype.scrollIntoView=vi.fn();
    try {
        await act(async()=>root.render(React.createElement(SupportReport,{month:'202612',onClose:vi.fn()})));
        act(()=>host.querySelector<HTMLButtonElement>('.feeding-hold-hint button')!.click());
        expect(host.querySelector('dialog')?.textContent).toContain('找回我的小名');
        const submit=async()=>act(async()=>{host.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});
        chooseTime(host, '202612');
        setAmount(host,'6.65');
        await submit();
        const q={unsigned:true,stamp:'2026-12-08T19:05',zone:'Asia/Shanghai',cents:665};
        expect(JSON.parse(api.mock.calls[1][1].body)).toEqual(q);
        expect(host.querySelector('dialog [role=alert]')?.textContent).toContain('多笔未署名');
        expect(host.querySelector('.feeding-hit')).toBeNull();
        expect(host.querySelector('[role=alert]')?.textContent).not.toContain('补填');
        setAmount(host,'6.66');
        await submit();
        expect(JSON.parse(api.mock.calls[2][1].body)).toEqual({...q,cents:666});
        expect(host.querySelector('.feeding-hit strong')?.textContent).toBe('小名');
        expect(JSON.stringify(vi.mocked(trackEvent).mock.calls)).not.toMatch(/小名|2026-|留言|666|Shanghai/);
    } finally {act(()=>root.unmount()); host.remove();}
});
