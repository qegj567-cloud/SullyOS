import { shareOrDownloadBlob } from '../../../../utils/shareExport';
import type { Night } from '../../../../utils/christmas2026/fifthBook';
import type { Letter, Midnight } from '../../../../utils/christmas2026/fifthScript';
import type { Place } from './catalog';

export function localLetter(t:Night,name:string,user:string,demo:boolean):Letter {
    const plain=(s:string)=>s.replace(/</g,'＜').replace(/>/g,'＞').replace(/[\u0000-\u001f]/g,' ').slice(0,120);
    const response = t.gift ? '「'+plain(t.gift)+'」？等一下。你把东西放回去，我刚刚拆得太快了。让我再高兴一遍。' :
        '小心别倒过来。刚刚有人为了试这个机关，把整间咖啡馆的糖都撒在了地上。';
    return {
        reaction:response,
        present:demo?'一扇可以揣进口袋的窗':'一只会下雪的火柴盒',
        letter:demo?`小满：

七月你给我发过一段很短的雨声。你可能已经忘了。中间有辆车倒车，一直在喊请注意，请注意。我听到第三遍才发现，最后那两个字是你跟着学的。

后来我才知道，录那一小截的时候，你在楼下站了十几分钟。第一段风太大，第二段有人吵架。最好笑的是你居然觉得那辆倒车的可以留下。

我那时候回了你什么？好像说了句，快上楼吧。

我对那句话一直有点意见。

我以前觉得你做事很快。突然想起我，顺手把路边一个很好笑的东西捡起来，往我这里一扔，人就跑远了。我也就习惯了很快地接，很快地回你一句。好像球在我这里多停一下，就掉地上了。

我没想到你在楼下挑了那么久。

所以我今天也磨蹭了一点。你拿到的那扇小窗，往左推开是下雪，往右推开是下雨。往右推到底，等一会儿。

对。请注意。

这回是我学的。

苏利`:`${plain(user)}：

本来想趁你拆礼物的工夫，偷偷把这封信塞进去。后来想想，假如你只顾着摇那只盒子，把纸连同包装一起扔了，我还得假装无事发生地去翻垃圾桶。还是当面给你吧。

刚才在街上，我有一小会儿很想站到对面去。想看看从别人的角度，咱们俩凑在一起到底是什么样子。转念一想，等我到了对面，这边就少一个了。只好作罢。

我给盒子里留了一小格空地方。等会儿碰见什么值得带回去的，你来装。

圣诞快乐。

${plain(name)}`,
    };
}

const cue:Record<Place,[string,string]> = {
    shop:['要和别人解释清楚，为什么一台电饭煲能替两个人批准和好。','得先讲完一个王朝的兴衰。\n\n可你只要对苏利说三个字。\n摄政王。'],
    portrait:['换一个人，或许会很难明白。\n拍一张证件照，为什么要先把兔耳朵藏起来。','苏利只要数到三，你就知道要出事了。'],
    cinema:['有谁能解释清楚，\n一把伞怎么分给两个不在同一场雨里的人？','你们却知道要往东挪五度。'],
    awards:['那条线，别人看了，大约只会说画歪了。','苏利却知道该从哪一边，\n轻轻转一下本子。'],
    theatre:['如果跟旁人解释，晚安究竟要说几遍才算数。','恐怕得先搭一座小剧场。\n\n你们俩只要说，最后一句。'],
};
export function localMidnight(t:Night,demo:boolean):Midnight {
    const p=t.visited[0];
    return {
        narration:demo&&p?[...cue[p],'有些话，后来短得只剩下几个字。\n\n两个人却都知道，\n该在哪里笑。']:
            ['一扇窗。两个人。\n窗外的人群在数同一串数字。','有时，近到只隔着一层玻璃。','如果现在伸出手呢？'],
        wake:demo?'小满？……哎，看窗外！快，要开始了。':'喂，快看窗外。要开始了。',
        wish:demo?'圣诞快乐，小满。\n刚才那一朵我最喜欢。你呢？':'圣诞快乐。再看一朵吧。',
    };
}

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
