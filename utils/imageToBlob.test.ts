// @vitest-environment jsdom
import {Blob as NodeBlob} from 'node:buffer';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {isAnimatedImage,processImageToBlob} from './file';
const output=new Blob(['compressed'],{type:'image/jpeg'});
let revoke:ReturnType<typeof vi.fn>;let encode:ReturnType<typeof vi.fn>;let calls:string[];
beforeEach(() => {
    calls=[];revoke=vi.fn(); encode=vi.fn((callback:BlobCallback) => callback(output));
    Object.defineProperty(URL,'createObjectURL',{configurable:true,value:vi.fn(() => 'blob:input')});
    Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:revoke});
    vi.stubGlobal('FileReader',class {constructor(){throw new Error('base64 conversion must not run');}});
    vi.stubGlobal('Image',class {width=1200;height=1600;onload?:()=>void;set src(_value:string){queueMicrotask(() => this.onload?.());}});
    vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:vi.fn(()=>calls.push('draw')),fillRect:vi.fn(()=>calls.push('fill'))} as any);
    vi.spyOn(HTMLCanvasElement.prototype,'toBlob').mockImplementation(encode);
    vi.spyOn(HTMLCanvasElement.prototype,'toDataURL').mockImplementation(() => {throw new Error('base64 encoding must not run');});
});
afterEach(() => {vi.restoreAllMocks();vi.unstubAllGlobals();});
it('decodes through a temporary URL and compresses straight to Blob with existing chat settings', async () => {
    const file=new File(['original'],'photo.png',{type:'image/png'});
    expect(await processImageToBlob(file,{maxWidth:600,quality:0.6,forceJpeg:true})).toBe(output);
    const canvas=encode.mock.contexts[0] as HTMLCanvasElement;
    expect([canvas.width,canvas.height]).toEqual([450,600]);
    expect(encode).toHaveBeenCalledWith(expect.any(Function),'image/jpeg',0.6);
    expect(revoke).toHaveBeenCalledWith('blob:input');
});
it('keeps original GIF bytes and preserves PNG format when JPEG is not requested', async () => {
    const gif=new File(['GIF89a'],'a.gif',{type:'image/gif'});
    expect(await processImageToBlob(gif)).toBe(gif);expect(URL.createObjectURL).not.toHaveBeenCalled();
    await processImageToBlob(new File(['png'],'a.png',{type:'image/png'}));
    expect(encode).toHaveBeenCalledWith(expect.any(Function),'image/png',0.85);
});
it('releases its URL if decoding or encoding fails', async () => {
    encode.mockImplementation((callback:BlobCallback) => callback(null));
    const file=new File(['broken'],'a.png',{type:'image/png'});
    await expect(processImageToBlob(file)).rejects.toThrow('压缩失败');
    vi.stubGlobal('Image',class {onerror?:()=>void;set src(_value:string){queueMicrotask(() => this.onerror?.());}});
    await expect(processImageToBlob(file)).rejects.toThrow('加载失败');
    expect(revoke).toHaveBeenCalledTimes(2);
});

it('转 JPEG 先垫白再画图，透明处不会变黑；保持 PNG 时不垫', async () => {
    const png=new File(['png'],'a.png',{type:'image/png'});
    await processImageToBlob(png,{forceJpeg:true});expect(calls).toEqual(['fill','draw']);
    calls=[];await processImageToBlob(png);expect(calls).toEqual(['draw']);
});
it('认得出 GIF、APNG 和动态 WebP，静态图不误判', async () => {
    const chunk=(name:string,size=0)=>[0,0,0,size,...Buffer.from(name),...Array(size+4).fill(0)];
    const png=(...names:string[])=>new NodeBlob([new Uint8Array([137,80,78,71,13,10,26,10,...chunk('IHDR',13),...names.flatMap(name=>chunk(name))])],{type:'image/png'}) as unknown as Blob;
    const webp=(kind:string,flags:number)=>new NodeBlob([new Uint8Array([...Buffer.from('RIFF'),0,0,0,0,...Buffer.from('WEBP'+kind),10,0,0,0,flags,0,0,0])],{type:'image/webp'}) as unknown as Blob;
    expect(await isAnimatedImage(new Blob(['x'],{type:'image/gif'}))).toBe(true);
    expect(await isAnimatedImage(png('acTL','IDAT'))).toBe(true);
    expect(await isAnimatedImage(png('IDAT'))).toBe(false);
    expect(await isAnimatedImage(webp('VP8X',0x12))).toBe(true);
    expect(await isAnimatedImage(webp('VP8X',0x10))).toBe(false);
    expect(await isAnimatedImage(webp('VP8 ',0x02))).toBe(false);
});

it('存原图前先试着打开：能打开的原样返回，打不开的报错', async () => {
    const file=new File(['x'],'a.jpg',{type:'image/jpeg'});
    expect(await processImageToBlob(file,{skipCompression:true})).toBe(file);expect(encode).not.toHaveBeenCalled();
    vi.stubGlobal('Image',class {onerror?:()=>void;set src(_value:string){queueMicrotask(() => this.onerror?.());}});
    await expect(processImageToBlob(file,{skipCompression:true})).rejects.toThrow('图片加载失败');
});
