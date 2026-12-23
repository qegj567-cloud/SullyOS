import { shareOrDownloadBlob } from '../../../../utils/shareExport';

const pageWidth=1080, gap=16, lineHeight=55;
const maxEdge=7900, maxPixels=12_000_000;

export async function printLetter(letter:string) {
    const c=document.createElement('canvas');
    const g=c.getContext('2d');
    if(!g)throw Error('canvas');
    const font='32px "Songti SC","SimSun",serif';
    g.font=font;
    const lines:string[]=[];
    const advances=new Map<string,number>();
    for(const para of letter.split(/\r\n?|\n/)){
        let buf='',width=0;
        for(const ch of para){
            let advance=advances.get(ch);
            if(advance===undefined){
                advance=g.measureText(ch).width;
                advances.set(ch,advance);
            }
            if(buf && width+advance>896){lines.push(buf);buf='';width=0;}
            buf+=ch;width+=advance;
        }
        lines.push(buf);
    }
    // 单张长图的字缩到约 19px 后开始并排分纸。让整图高度约为宽度的四倍，
    // 同时限制两边和总像素，避免超长信在手机上分配过大的画布。
    const pages=lines.length<=235 ? 1 : Math.ceil(Math.sqrt(lines.length*lineHeight/(4*pageWidth)));
    const rows=Math.ceil(lines.length/pages);
    const width=pages*pageWidth+(pages-1)*gap, height=340+rows*lineHeight;
    const scale=Math.min(1,maxEdge/Math.max(width,height),Math.sqrt(maxPixels/(width*height)));
    c.width=Math.floor(width*scale);c.height=Math.floor(height*scale);
    g.scale(c.width/width,c.height/height);
    if(pages>1){g.fillStyle='#cfb895';g.fillRect(0,0,width,height);}
    for(let page=0;page<pages;page++){
        const x=page*(pageWidth+gap);
        g.fillStyle='#faf2df';g.fillRect(x,0,pageWidth,height);
        g.strokeStyle='#b49466';g.strokeRect(x+40,40,1000,height-80);
        g.fillStyle='#92392b';g.font='26px Georgia,serif';
        g.fillText('SULLY    /    CHRISTMAS    2026                                       12   ·   24',x+92,125);
        g.fillStyle='#352f2c';g.font=font;
        const start=page*rows, end=Math.min(start+rows,lines.length);
        for(let i=start;i<end;i++)g.fillText(lines[i],x+92,225+(i-start)*lineHeight,896);
        g.font='24px serif';g.fillText('第五分钟   ✦   圣诞街邮局',x+92,height-85);
        if(pages>1){
            g.fillStyle='#92392b';g.font='26px Georgia,serif';g.textAlign='right';
            g.fillText(`${page+1} / ${pages}`,x+988,height-85);
            g.textAlign='left';
        }
    }
    const blob=await new Promise<Blob|null>(resolve=>c.toBlob(resolve,'image/png'));
    c.width=c.height=0;
    if(!blob)throw Error('image');
    return shareOrDownloadBlob({blob,fileName:'第五分钟-圣诞信.png',shareTitle:'第五分钟 · 圣诞信',nativeChunked:true});
}
