// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import type {CharacterProfile} from '../../types';
import {androidPetSizeDp,renderAndroidPetFrames} from './androidFrames';
import * as runtime from './runtime';
import {stagePet,type PetState} from './state';

const character=(body:string)=>({
    id:'test',avatar:'data:image/png;base64,avatar',
    chibiStudio:{vectorPet:{project:{figure:{body}},img:'data:image/png;base64,thumbnail'}},
} as unknown as CharacterProfile);

afterEach(()=>{
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

it.each(['01','02'])('分片 %s 取景含留白，画面每个绘图单位与应用内相差不超过半个 dp 的取整',body=>{
    const char=character(body);
    for(const px of [52,62,82,106,140]){
        const dp=androidPetSizeDp(char,px);
        expect(Number.isInteger(dp)).toBe(true);
        expect(Math.abs(dp-544*px*1.05*3.5/788)).toBeLessThanOrEqual(.5);
    }
    expect(androidPetSizeDp(char,999)).toBe(360);
    expect(androidPetSizeDp(char,-1)).toBe(40);
    expect(androidPetSizeDp(char,NaN)).toBe(androidPetSizeDp(char,82));
});

it('原版造型与切换为静态手办的造型均沿用应用内静态尺寸',()=>{
    const still=stagePet(character('01'),{stillIds:['test']} as PetState);
    expect(androidPetSizeDp(still,82)).toBe(86);
    expect(androidPetSizeDp(character('original'),82)).toBe(86);
});

function canvas(label:string,visible=true,size=256){
    const data=new Uint8ClampedArray([0,0,0,visible?255:0]);
    return {width:size,height:size,getContext:()=>({getImageData:()=>({data})}),
        toDataURL:()=>`data:image/png;base64,${label}`} as unknown as HTMLCanvasElement;
}

function mockRuntime(render:ReturnType<typeof vi.fn>){
    vi.spyOn(runtime,'loadPetRuntime').mockResolvedValue({
        renderPetPoses:render,
    } as unknown as Awaited<ReturnType<typeof runtime.loadPetRuntime>>);
}

it('完整动作组直接传给安卓，贴边和蹲起不改变待机的比例与坐标',async()=>{
    const names=['idle','blink','happy','lift','wave','touchIn','touchOut','pat','patAlt','land','landUp',
        'liftAlt','waveAlt','peek','peekOut','hideChat','hideOut','dizzy',
        'think','stretch','jump','walk','walkAlt','point','doze','hideTap',
        ...['lift','wave','walk','pat'].flatMap(name=>[1,2,3,5,6,7].map(i=>name+i))];
    const render=vi.fn().mockResolvedValue(Object.fromEntries(names.map(key=>[key,canvas(key)])));
    mockRuntime(render);
    const char=character('02');
    expect(await renderAndroidPetFrames(char)).toEqual(Object.fromEntries(names.map(key=>[key,key])));
    expect(render).toHaveBeenCalledWith(char.chibiStudio!.vectorPet!.project,{size:256,units:544,bottomCut:244,dense:true,encodeFrame:expect.any(Function)});
});

it.each([[624,576],[480,480],[384,384],[192,256],[NaN,256]])('高清边长 %s 时统一贴边取景比例，并保持所有动作采样',async(requested,size)=>{
    const render=vi.fn().mockImplementation(async(_,options)=>{
        const frames:Record<string,string>={};
        for(const pose of ['idle',...runtime.PET_POSES])
            frames[pose]=await options.encodeFrame(canvas(pose,true,options.size));
        return frames;
    });
    mockRuntime(render);
    const poses=await renderAndroidPetFrames(character('01'),true,requested);
    expect(Object.keys(poses)).toHaveLength(98);
    expect(render).toHaveBeenCalledOnce();
    expect(render.mock.calls[0][1]).toMatchObject({size,units:544,bottomCut:244*size/256,dense:true});
    for(const name of ['lift','pat','wave','walk']){
        expect(Object.keys(poses).filter(pose=>pose.startsWith(name))).toHaveLength(name==='lift'||name==='pat'?24:16);
    }
});

it.each([1,13])('高清 PNG 单帧或总量超预算时保留完整动作并降低分辨率，场景 %s',async(count)=>{
    const render=vi.fn().mockImplementation(async(_,options)=>{
        if(options.size===384)return {idle:canvas('idle',true,384),lift_1:canvas('lift_1',true,384)};
        const value='a'.repeat(1024*1024+(count===1?1:0));
        for(let i=0;i<count;i++)await options.encodeFrame(canvas(value,true,options.size));
        return {idle:'unexpected'};
    });
    mockRuntime(render);
    expect(await renderAndroidPetFrames(character('01'),true,624)).toEqual({idle:'idle',lift_1:'lift_1'});
    expect(render.mock.calls.map(([,options])=>[options.size,options.dense])).toEqual([[576,true],[384,true]]);
});

it('高帧数编码失败后先重试八帧组，低内存模式直接生成八帧组',async()=>{
    const render=vi.fn().mockRejectedValueOnce(new Error('out of canvas memory'))
        .mockResolvedValue({idle:canvas('idle'),wave:canvas('wave')});
    mockRuntime(render);
    expect(await renderAndroidPetFrames(character('01'))).toEqual({idle:'idle',wave:'wave'});
    expect(await renderAndroidPetFrames(character('01'),false)).toEqual({idle:'idle',wave:'wave'});
    expect(render.mock.calls.map(call=>call[1].dense)).toEqual([true,false,false]);
});

it('自定义造型偶有透明动作时保留其他有效帧',async()=>{
    mockRuntime(vi.fn().mockResolvedValue({idle:canvas('idle'),peek:canvas('hidden',false),wave:canvas('wave')}));
    expect(await renderAndroidPetFrames(character('01'))).toEqual({idle:'idle',wave:'wave'});
});

it('繁忙 WebView 即使一直不给 toBlob 空闲回调也能完成，首帧先让出输入机会',async()=>{
    const idle=canvas('stand'),blink=canvas('blink');
    const never=vi.fn();
    idle.toBlob=blink.toBlob=never;
    const order:string[]=[];
    const encode=idle.toDataURL;
    idle.toDataURL=()=>{order.push('encode');return encode();};
    mockRuntime(vi.fn().mockResolvedValue({idle,blink}));
    setTimeout(()=>order.push('input'),0);
    expect(await renderAndroidPetFrames(character('02'))).toEqual({idle:'stand',blink:'blink'});
    expect(never).not.toHaveBeenCalled();
    expect(order).toEqual(['input','encode']);
});

it('旧造型素材失效后，缩略图回退仍对齐应用内分片画布',async()=>{
    mockRuntime(vi.fn().mockRejectedValue(new Error('missing layer')));
    vi.stubGlobal('Image',class {
        src='';
        naturalWidth=256;
        naturalHeight=128;
        decode=async()=>{};
    });
    const drawImage=vi.fn();
    const ctx={drawImage,getImageData:()=>({data:new Uint8ClampedArray([0,0,0,255])})};
    vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation((()=>ctx) as unknown as HTMLCanvasElement['getContext']);
    vi.spyOn(HTMLCanvasElement.prototype,'toBlob').mockImplementation(callback=>callback(null));
    vi.spyOn(HTMLCanvasElement.prototype,'toDataURL').mockReturnValue('data:image/png;base64,still');
    expect(await renderAndroidPetFrames(character('01'))).toEqual({idle:'still'});
    const [img,x,y,w,h]=drawImage.mock.calls[0];
    expect(img.src).toBe('data:image/png;base64,thumbnail');
    expect(w).toBeCloseTo(256*472/544);
    expect(h).toBeCloseTo(w/2);
    expect(x+w/2).toBeCloseTo(128);
    expect(y+h/2).toBeCloseTo(128);
});
