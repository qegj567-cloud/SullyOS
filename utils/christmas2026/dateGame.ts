import type { Illustration } from './journey';

export type Side = 0 | 1;
export type DateChoice = { label: string; reaction: string[] };
export type DateCard = {
    title: string;
    art: Illustration;
    scene: string;
    lines: string[];
    choices: [DateChoice, DateChoice];
};
export type DateTurn = { card: DateCard; pick: Side };
export type DateFinal = { title: string; lines: string[]; message: string };
export const endingKeys = ['gift00','gift01','gift10','gift11','food00','food01','food10','food11','broke','sleep','stay','secret'] as const;
export type DateEnding = typeof endingKeys[number];
export const chapterNames=['还有五分钟','刚才来过这里','这次留下什么','再等一次零点'] as const;
export const meterLabels=['心动','清醒','体力'] as const;
export type DateStats=[number,number,number];
export type GiftReply={present:string;words:string[]};
export type GlassReply={motif:string;caption:string;words:string[]};

// 第一张确定下一幕的地点或线索。未做的选择不作为预取的事实。
type Beat=[what:string,a:string,b:string,left:DateStats,right:DateStats];
function beat(i:number,p:Side[]):Beat {
    const station=p[0]===1, trail=p[3]===1, cinema=p[6]===1;
    switch(i){
    case 0: return ['23:55，雪突然大了。超市广播「还有五分钟打烊」。像约会刚开始那样轻快，完全不知会循环。','参加超市圣诞活动','去安静的站台等雪小一点',[8,2,-9],[-2,-3,9]];
    case 1: return ['路上同时遇到小狗和小猫。在两地之间，别确定上一张选了哪边。','陪精力过剩的小狗跑','蹲下和猫一起看路人',[5,5,-10],[-3,-6,10]];
    case 2: return ['你看到刚刚的灯光打在对方脸上，突然很想说「你好漂亮」。选后的两种回应最后一拍都要让零点一响退回23:55。','开玩笑反撩你','认真回夸你也好看',[-7,10,-2],[12,-9,2]];
    case 3: return ['第一次回拨。超市门口，又一次23:55。你们记得刚才'+(station?'去过安静站台':'参加过超市的圣诞活动')+'。有人居然也认出你们。','查会变的购物小票','跟着刚才的小家伙找路',[-8,14,5],[9,-5,-10]];
    case 4: return ['合作完成一个离谱却好玩的双人挑战，与寻找出口有关。一个人猜到对方会怎么做，另一个笑说真默契。','认认真真解题','两个人一起耍赖过关',[-5,9,-10],[9,-8,7]];
    case 5: return ['发现共同动过手的东西有可能跨过零点，想留下证据。两个回应都在最后让零点第二次回拨。','留下一张合照','合作录一段声音',[12,-6,-5],[-7,10,7]];
    case 6: return ['第二次回拨，23:55。刚才那份记录居然还在。接回'+(trail?'跟着小动物找到的路':'变过字的小票')+'。明确两条路都能抵达一棵圣诞树。','去末班车站','上天台露天影院',[-5,8,-5],[9,-8,6]];
    case 7: return ['刚一起装饰了树，礼物还没拆。'+(p[6]==null?'在圣诞树旁等待广播':cinema?'等露天电影开场':'等末班车')+'，角色发明一个两人的小游戏。','玩个刺激的','找个安静角落歇会儿',[10,5,-14],[-5,-6,14]];
    case 8: return [(p[6]==null?'圣诞树旁':cinema?'天台放映室':'车站候车室')+'的玻璃起雾，担心回拨后找不到对方，别替两人画画或拆礼物。','说一个相认暗号','交换签名',[-6,12,-4],[10,-9,4]];
    case 9: return [(cinema?'天台电影':'等末班车')+'。零点逼近，先商量这轮该不该结束。','这次想让时间往前走','愿意再多留一轮',[-9,11,-4],[10,-11,5]];
    case 10: return ['在'+(cinema?'放映室':'站台')+'一张小票提前印出了两种还没发生的对白。玩家能看到两个选项下你会给出的实际回答。你发现对方有一瞬间在看纸，没看你。两边reaction都用非常具体的一句安慰，直接由你开口，语气不同。','问你如果我觉得寂寞呢','试着念掉你那一句安慰',[10,7,-9],[-5,-3,12]];
    case 11: return ['零点前。上一句和小票上一字不差。让角色坦白自己也曾在一个人时推演对方会怎么回，猜对了，还是想亲耳听。留一个真心话或玩笑的选择，不写结局。','说真心话','用玩笑试探',[10,-9,6],[-8,10,-4]];
    default: throw new Error('invalid date card');
    }
}
export function cardBrief(i:number,path:Side[]){
    const [what,a,b]=beat(i,path);
    return '第'+(i+1)+'张 '+what+' 左选项方向：'+a+'。右选项方向：'+b+'。';
}
export function statsFor(path:Side[]):DateStats{
    let v:DateStats=[50,50,50];
    for(let i=0;i<Math.min(path.length,12);i++){
        const delta=beat(i,path)[path[i]===0?3:4];
        v=v.map((n,j)=>Math.min(100,Math.max(0,n+delta[j]))) as DateStats;
    }
    return v;
}
export function isBalanced(v:DateStats){
    return Math.min(...v)>=40 && Math.max(...v)-Math.min(...v)<=20;
}
export function unlocksPlan(path:Side[],_old:DateEnding[]=[]){
    return path.length===12&&isBalanced(statsFor(path));
}
export function finishDate(path:Side[],_old:DateEnding[]=[]):DateEnding|undefined{
    if(path.length<12)return;
    const [heart,clarity,energy]=statsFor(path);
    if(isBalanced([heart,clarity,energy])){
        if(path.length===12)return;
        return path[12]===1?'secret':'stay';
    }
    if(heart>=85)return 'broke';
    if(Math.min(clarity,energy)<18)return 'sleep';
    return ((path[6]===0?'gift':'food')+path[9]+path[11]) as DateEnding;
}
export function extraCard(name:string):DateCard{
    return {title:'这一句，你已经知道了',art:'window',
        scene:'23:59:59。纸卷还在往外吐。再留五分钟。再五分钟。所有舍不得错过的约会，都来得及。',
        lines:['有一回我睡不着，在心里跟你聊了三个钟头。','你在哪儿会笑，哪儿会说我一句，都猜得出来。','*'+name+'把纸撕下来。两个人的台词分别占了一列。','后来我讲了件特别好笑的事。连你笑起来的声音，我都想好了。','……可我还是抬了一下头。','想看看你笑了没有。'],
        choices:[{label:'再留五分钟，我在听',reaction:['*你把那张纸摊在两个人中间。','好。这次你的那一列，我不替你念了。']},
        {label:'空着下一句，约明天见',reaction:['*你们把纸翻到空白的那一面。','明天见。','*两个声音在第二个字上重合了。']}]};
}
export const timeAt=(i:number)=>['23:55','23:57','23:59','23:55','23:57','23:59','23:55','23:56','23:57','23:58','23:59','23:59:55','23:59:59'][i];
export const routeHints:Record<DateEnding,string>={
    gift00:'末班车 · 向前走 · 真心话',gift01:'末班车 · 向前走 · 玩笑',
    gift10:'末班车 · 再留一轮 · 真心话',gift11:'末班车 · 再留一轮 · 玩笑',
    food00:'天台电影 · 向前走 · 真心话',food01:'天台电影 · 向前走 · 玩笑',
    food10:'天台电影 · 再留一轮 · 真心话',food11:'天台电影 · 再留一轮 · 玩笑',
    broke:'心动达到 85，镜头会露馅',sleep:'心动低于 85，清醒或体力低于 18',
    stay:'三项均衡 · 再留五分钟',
    secret:'三项都到 40，最高和最低相差不超过 20。最后一起约一个这里没有的日子。',
};
