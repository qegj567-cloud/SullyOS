import { shareOrDownloadBlob } from '../../../../utils/shareExport';

export async function printLetter(letter:string) {
    const c=document.createElement('canvas');
    const g=c.getContext('2d');
    if(!g)throw Error('canvas');
    const font='32px "Songti SC","SimSun",serif';
    g.font=font;
    const lines:string[]=[];
    for(const para of letter.split('\n')){
        let buf='',width=0;
        for(const ch of para){
            const advance=g.measureText(ch).width;
            if(width+advance>896){lines.push(buf);buf='';width=0;}
            buf+=ch;width+=advance;
        }
        lines.push(buf);
    }
    const height=340+lines.length*55;
    const scale=Math.min(1,7900/height);
    c.width=Math.round(1080*scale);c.height=Math.ceil(height*scale);
    g.scale(scale,scale);
    g.fillStyle='#faf2df';g.fillRect(0,0,1080,height);
    g.strokeStyle='#b49466';g.strokeRect(40,40,1000,height-80);
    g.fillStyle='#92392b';g.font='26px Georgia,serif';g.fillText('SULLY    /    CHRISTMAS    2026                                       12   ·   25',92,125);
    g.fillStyle='#352f2c';g.font=font;
    lines.forEach((s,i)=>g.fillText(s,92,225+i*55));
    g.font='24px serif';g.fillText('第五分钟   ✦   圣诞街邮局',92,height-85);
    const blob=await new Promise<Blob|null>(resolve=>c.toBlob(resolve,'image/png'));
    if(!blob)throw Error('image');
    return shareOrDownloadBlob({blob,fileName:'第五分钟-圣诞信.png',shareTitle:'第五分钟 · 圣诞信'});
}
