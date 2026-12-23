import {afterEach,expect,it,vi} from 'vitest';
import {shareOrDownloadBlob} from '../../../../utils/shareExport';
import {printLetter} from './keepsakes';

vi.mock('../../../../utils/shareExport',()=>({shareOrDownloadBlob:vi.fn()}));
const share=vi.mocked(shareOrDownloadBlob);

function mockPaper(encode=true){
    const text:{value:string;x:number;y:number;font:string}[]=[];
    const size={width:0,height:0};
    const g={
        font:'', scale:vi.fn(), fillRect:vi.fn(), strokeRect:vi.fn(),
        measureText:vi.fn(()=>({width:32})),
        fillText(value:string,x:number,y:number){text.push({value,x,y,font:this.font});},
    };
    const canvas={
        width:0,height:0,getContext:()=>g,
        toBlob(done:BlobCallback,type:string){
            size.width=this.width;size.height=this.height;
            done(encode?new Blob(['png'],{type}):null);
        },
    };
    vi.stubGlobal('document',{createElement:()=>canvas});
    return {text,size,g,body:()=>text.filter(line=>line.font.startsWith('32px'))};
}
afterEach(()=>{vi.unstubAllGlobals();share.mockReset();});

it('短信保留原信纸、日期、段落和署名，取消分享不报成功',async()=>{
    const paper=mockPaper();
    share.mockResolvedValue('cancelled');
    const letter='冬天，\r\n\r\n雪落下来了。\r\n云朵';
    expect(await printLetter(letter)).toBe('cancelled');
    expect(paper.size).toEqual({width:1080,height:560});
    expect(paper.text[0].value).toMatch(/SULLY.*12\s*·\s*24/);
    expect(paper.body().map(line=>line.value)).toEqual(letter.split('\r\n'));
    expect(paper.text.at(-1)?.value).toContain('圣诞街邮局');
    expect(paper.g.strokeRect).toHaveBeenCalledTimes(1);
});

it('六千字的连续正文沿用单张长图',async()=>{
    const paper=mockPaper();
    share.mockResolvedValue('downloaded');
    const letter='纸'.repeat(6000);
    expect(await printLetter(letter)).toBe('downloaded');
    expect(paper.g.strokeRect).toHaveBeenCalledTimes(1);
    expect(paper.size.height).toBeLessThanOrEqual(7900);
    expect(paper.body().map(line=>line.value).join('')).toBe(letter);
});

it.each([120,650])('长信 %i 段按从左到右逐页读完，合成一张 PNG，末页留下署名',async count=>{
    const paper=mockPaper();
    share.mockResolvedValue('shared');
    const letter=Array.from({length:count},(_,i)=>`（${i}）${'今天的天色有点晚。'.repeat(11)}`).join('\n')+'\n\n冬天🌙';
    expect(await printLetter(letter)).toBe('shared');
    expect(share).toHaveBeenCalledTimes(1);
    expect(share.mock.calls[0][0]).toMatchObject({
        blob:expect.objectContaining({type:'image/png'}),fileName:'第五分钟-圣诞信.png',nativeChunked:true,
    });
    const {width,height}=paper.size;
    expect(Math.max(width,height)).toBeLessThanOrEqual(7900);
    expect(width*height).toBeLessThanOrEqual(12_000_000);
    const pages=paper.g.strokeRect.mock.calls.length;
    expect(pages).toBeGreaterThan(1);
    expect(paper.text.filter(line=>line.value.includes('12   ·   24'))).toHaveLength(pages);
    expect(paper.text.filter(line=>line.value.includes('圣诞街邮局'))).toHaveLength(pages);
    expect(paper.text.filter(line=>/^\d+ \/ \d+$/.test(line.value)).map(line=>line.value))
        .toEqual(Array.from({length:pages},(_,i)=>`${i+1} / ${pages}`));
    const body=paper.body().sort((a,b)=>a.x-b.x||a.y-b.y);
    expect(new Set(body.map(line=>line.x)).size).toBe(pages);
    expect(body.map(line=>line.value).join('')).toBe(letter.replaceAll('\n',''));
    expect(body.at(-1)?.value).toBe('冬天🌙');
    expect(paper.g.measureText.mock.calls.length).toBeLessThan(40);
});

it('画布编码失败不发起分享',async()=>{
    mockPaper(false);
    await expect(printLetter('正文')).rejects.toThrow('image');
    expect(share).not.toHaveBeenCalled();
});
