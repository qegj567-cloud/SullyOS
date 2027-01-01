// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import DecemberTicket from '../components/settings/receipts/DecemberTicket';
import { paintPreview, routes, ticketPortraits } from '../components/settings/receipts/ticketPrint';
import * as petRuntime from './desktopPet/runtime';
import { trackEvent } from './analytics';
import { shareOrDownloadBlob } from './shareExport';
import type { CharacterProfile } from '../types';

vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('./shareExport', () => ({ shareOrDownloadBlob: vi.fn(async () => 'downloaded') }));
vi.mock('./blobRef', () => ({ resolveRefToDataUrl: async () => 'data:image/png;base64,AA==', useBlobRefUrl: (v:string)=>v }));

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks(); });

it.each([1, 2, 3])('keeps tall ears inside the decoded image and hands on the sill for %i passengers', async count => {
    const posed: SVGSVGElement[] = [];
    const ledge = 221.85;
    const bounds = { x: 122, y: ledge - 276, width: 230, height: 400 };
    const postcardPose = async (host: Element) => {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.dataset.ledge = String(ledge / 472);
        svg.getBBox = () => bounds as DOMRect;
        host.append(svg);
        posed.push(svg);
        return svg;
    };
    vi.spyOn(petRuntime, 'loadPetRuntime').mockResolvedValue({ postcardPose } as unknown as Awaited<ReturnType<typeof petRuntime.loadPetRuntime>>);
    vi.stubGlobal('URL', class extends URL {
        static createObjectURL = () => 'blob:portrait';
        static revokeObjectURL = vi.fn();
    });
    vi.stubGlobal('Image', class { src=''; async decode() {} });
    const people = await ticketPortraits({ kind:'pet', portraits:Array(count).fill({}) });
    const drawImage = vi.fn();
    const ctx = { drawImage, save:vi.fn(), restore:vi.fn(), measureText:()=>({width:10}), fillText:vi.fn(),
        setTransform:vi.fn(), clearRect:vi.fn(), scale:vi.fn(), beginPath:vi.fn(), roundRect:vi.fn(), clip:vi.fn() };
    const canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    const plate = new Image();
    paintPreview(canvas, { plates:{ face:plate, plate, route:routes[0] }, people, pets:true,
        signature:'旅客', names:[], note:'', month:'202612' }, 860);
    expect(posed).toHaveLength(count);
    posed.forEach((svg, i) => {
        const [x, y, w, h] = svg.getAttribute('viewBox')!.split(' ').map(Number);
        const [, left, top, width, height] = drawImage.mock.calls[i+1];
        expect(y).toBeLessThan(bounds.y);
        expect(x).toBeLessThan(bounds.x);
        expect(x + w).toBeGreaterThan(bounds.x + bounds.width);
        expect(width/w).toBeCloseTo(height/h);
        expect(top + (bounds.y - y) * height/h).toBeGreaterThan(74);
        expect(top + (ledge - y) * height/h).toBeCloseTo(308);
        expect(left).toBeGreaterThanOrEqual(40);
        expect(left + width).toBeLessThanOrEqual(451);
        expect(svg.isConnected).toBe(false);
    });
});

it.each(['202611','202612'] as const)('changes routes locally without reusing the last export or tracking text (%s)', async month => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const revoke = vi.fn();
    vi.stubGlobal('URL', class extends URL {
        static createObjectURL = () => 'blob:preview';
        static revokeObjectURL = revoke;
    });
    const imageSizes: number[][] = [];
    const draw = vi.fn();
    const ctx = { fillText: draw, arc:vi.fn(), stroke:vi.fn(), measureText: (s:string) => ({width:s.length*17}), scale:vi.fn(), setTransform:vi.fn(), clearRect:vi.fn(), translate:vi.fn(), save:vi.fn(),
        restore:vi.fn(), drawImage:vi.fn(), beginPath:vi.fn(), roundRect:vi.fn(), clip:vi.fn(), rotate:vi.fn(), fill:vi.fn() };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    const png = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function(this:HTMLCanvasElement, done) {
        imageSizes.push([this.width,this.height]);
        done(new Blob(['fixture'], {type:'image/png'}));
    });
    vi.stubGlobal('Image', class { naturalWidth=56; naturalHeight=56; src=''; async decode() {} });
    HTMLDialogElement.prototype.showModal = function(){this.open=true;};
    HTMLDialogElement.prototype.close = function(){this.open=false;};
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
        const characters: CharacterProfile[] = Array.from({length:302}, (_,i)=>({
            id:String(i),name:'旅客'+i,avatar:'',description:'',systemPrompt:'',memories:[],sprites:{chibi:'test.png'},
        }));
        await act(async()=>root.render(React.createElement(DecemberTicket, { characters, name:'仅供本机署名', memo:'私人寄语', month, onClose:vi.fn() })));
        const tabs = host.querySelectorAll<HTMLButtonElement>('.express-routes button');
        const click = (el:HTMLButtonElement) => act(async()=>{el.click();});
        const primary = () => host.querySelector<HTMLButtonElement>('footer button')!;
        const note = () => host.querySelector('textarea')!.value;
        expect(tabs).toHaveLength(4);
        expect(note()).toContain('一分钟');
        const proof = host.querySelector<HTMLButtonElement>('.express-proof')!;
        const painted = draw.mock.calls.length;
        await click(host.querySelector<HTMLButtonElement>('.express-hints button')!);
        expect(host.querySelector('.express-address')?.textContent).toContain('SullyOS 2026 十二月打赏纪念');
        await click(proof);
        expect(host.querySelector('.express-art')?.getAttribute('data-side')).toBe('back');
        act(()=>{ proof.dispatchEvent(new KeyboardEvent('keydown', {bubbles:true,key:'ArrowLeft'})); });
        expect(host.querySelector('.express-art')?.getAttribute('data-side')).toBe('front');
        await click(host.querySelector<HTMLButtonElement>('header button')!);
        expect(host.querySelector('.express-address')).toBeNull();
        expect(draw.mock.calls.length).toBe(painted);
        expect(png).not.toHaveBeenCalled();
        expect(host.querySelector('select')).toBeNull();
        const button = (text:string) => host.querySelector<HTMLButtonElement>('[aria-label="'+text+'"]')!;
        await click(button('选择合影成员'));
        const roster = () => host.querySelectorAll('.express-roster > button');
        expect(roster()).toHaveLength(24);
        await click(button('旅客0'));
        const query = host.querySelector<HTMLInputElement>('input[type=search]')!;
        await act(async()=>{
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(query,'旅客301');
            query.dispatchEvent(new Event('input',{bubbles:true}));
        });
        expect(roster()).toHaveLength(1);
        await click(button('旅客301'));
        await click(button('清空搜索'));
        expect(button('旅客1').disabled).toBe(true);
        await click(primary());
        expect(host.querySelectorAll('.express-passengers .settings-select')).toHaveLength(3);
        await click(host.querySelectorAll<HTMLButtonElement>('[aria-label="车票署名"] button')[1]);
        expect(draw).toHaveBeenCalledWith('仅供本机署名 × 旅客0 × 旅客301',520,126,300);
        await click(button('展开编辑车票寄语'));
        expect(host.querySelector('dialog[aria-label="全屏编辑车票寄语"]')?.hasAttribute('open')).toBe(true);
        await click(host.querySelector<HTMLButtonElement>('.receipt-note-full button')!);
        expect(document.activeElement).toBe(button('展开编辑车票寄语'));
        await click(tabs[1]);
        expect(note()).toContain('雪');
        await click(host.querySelectorAll<HTMLButtonElement>('.express-note button')[1]);
        await click(tabs[2]);
        expect(note()).toBe('私人寄语');
        expect(draw).toHaveBeenCalledWith('2026 . ' + month.slice(4),523,359);
        expect(trackEvent).not.toHaveBeenCalled();
        await click(primary());
        expect(primary().textContent).toBe('保存纪念海报');
        expect(host.querySelector('.express-result img')?.getAttribute('src')).toBe('blob:preview');
        expect(ctx.rotate).toHaveBeenCalledWith(-2.25 * Math.PI / 180);
        expect(ctx.rotate).toHaveBeenCalledWith(1.95 * Math.PI / 180);
        vi.mocked(shareOrDownloadBlob).mockResolvedValueOnce('cancelled');
        await click(primary());
        expect(shareOrDownloadBlob).toHaveBeenCalledWith(expect.objectContaining({
            fileName:'SullyOS-'+month+'-灯火到站-纪念海报.png',nativeChunked:true,
        }));
        expect(host.querySelector('.express-result img')).toBeTruthy();
        expect(host.querySelector('footer [role=status]')).toBeNull();
        await click(host.querySelector<HTMLButtonElement>('header button')!);
        expect(revoke).toHaveBeenCalledWith('blob:preview');
        expect(document.activeElement).toBe(primary());
        await click(tabs[3]);
        expect(primary().textContent).toBe('生成车票图片');
        expect(note()).toBe('私人寄语');
        await click(host.querySelectorAll<HTMLButtonElement>('[aria-label="图片排版"] button')[1]);
        expect(host.querySelector('.express-art')?.getAttribute('data-side')).toBe('front');
        await click(primary());
        expect(primary().textContent).toBe('保存正反面合图');
        await click(primary());
        expect(png).toHaveBeenCalledTimes(2);
        expect(imageSizes).toEqual([[2000,2500],[1720,1680]]);
        expect(shareOrDownloadBlob).toHaveBeenCalledWith(expect.objectContaining({fileName:'SullyOS-'+month+'-水族夜行.png',nativeChunked:true}));
        expect(vi.mocked(trackEvent).mock.calls).toEqual([
            ['制作投喂小票',{结果:'生成成功'}], ['制作投喂小票',{结果:'取消分享'}],
            ['制作投喂小票',{结果:'生成成功'}], ['制作投喂小票',{结果:'浏览器下载'}],
        ]);
    } finally { act(()=>root.unmount()); host.remove(); }
});
