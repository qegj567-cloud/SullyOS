import { tomorrowYes } from './windowDialogue';
import { single, inspect } from './ink';
import { type Trip, type Opening, type Surface, type Ending, propOf, souvenirs } from './trip';
import { type Place, placeNames } from './stalls';
const say=(t:Trip,sully:string,quiet:string,grand:string,friend:string)=>({sully,quiet,grand,friend})[t.voice];
export const teasers:Record<Place,string>={
    shop:'你的商品说明书，撰稿人拒绝退货',portrait:'各自偷偷配一张，数到三同时翻面',
    cinema:'有个镜头，导演一直舍不得剪',awards:'三封信，今晚有人准备念错稿',theatre:'你演我，我演你。喊停就拉幕',
};
export function openingText(t:Trip,how:Opening){
    const s=t.scripts[1]||{};
    const reaction=s[how]||({
        erase:say(t,'等一下！零件掉了。我刚签的适航证明，翅膀就让你擦没了一截。','少一截。就当穿过云。','临时检修。窗外那盏灯，请担任机场。','飞机刚刚从你手底下钻过去了。再画一条路就好。'),
        miss:say(t,'好险。刚给这架飞机上的保险，差一点就用上了。','这边能看见街灯了。','宣布为本日第一扇通航的窗。','看见里面那盏灯了吧？还给咱们留着位置。'),
        add:say(t,'好家伙，我以为你是来接机的。原来你也在这儿上班。','嗯。两个人画得快。','好，临时征集的第二位画师到了。','刚好，我还愁这一块归谁呢。'),
        open:say(t,'原来有把手。我在里面跟这扇窗斗了快半天。','……往外拉。刚才一直在推。','门房失职。请直接从贵宾通道入场。','真有把手啊。刚才隔着玻璃跟你比划半天。')
    })[how];
    const sample=s.sample||say(t,'加急件，内含一只嘴硬的猫。寄件人写了「不急」，已经在门口探头八回。','包裹内只有一条街。请两个人慢慢拆。','特快专递。雪花拒绝排队，本件由收件人亲自签发。','一份夜宵正在寻找两位失主。失主不来，夜宵先走。');
    const plan={wish:s.wish||say(t,'想把纸飞机送到街对面','想给窗上的飞机找个落点','想为这条街办一次像样的首航','想给两个人留个靠窗的好位置'),
        surprise:s.surprise||'柜台藏了一只折好的小纸袋',preference:s.preference||'喜欢靠窗，不擅长包礼物'};
    return {stage:'sample' as const,opening:how,response:reaction,slip:sample,plan,forecast:s.hook?undefined:'今晚一起画橱窗'};
}
export function replySlip(t:Trip){
    return say(t,'行，投诉成立。我承认。急的是我。你看看哪条街有店能把「有点想见你」包得不像求救信？',
        '那就改成两条街。回来的那条也归我们。','抗议有效，邮政大臣已被降职。新工作是替你拎袋子。','有道理。趁它还没长腿，咱们先去街上逛一圈。');
}
export function suggest(t:Trip,p:Place){
    const reasons:Record<Place,string>={shop:'听说标签可以自己改。想给自己加一句「雨雪天也送到」。',
        portrait:'那顶帽子看起来能把整张脸遮住。很想试试。',
        cinema:'露天电影开场前有一小段空白。我想在那儿吃爆米花，不会吵到谁。',
        awards:'奖杯底下垫了块饼干。我打听过，可以吃。',theatre:'想知道换你来演我，是不是连我犹豫的时候都学得像。'};
    return '我想去'+placeNames[p]+'。'+reasons[p]+' 你有更想去的就听你的。';
}
export const preferred=(t:Trip)=>({sully:'cinema',grand:'awards',quiet:'portrait',friend:'theatre'} as const)[t.voice];
export function cafe(t:Trip){
    const prop=propOf(t);
    return t.scripts[3]?.interlude||[
        '回到咖啡馆，先前那架飞机还在原地。隔着玻璃看，街面上的灯牌都反了过来。',
        '店员给你们留了两张靠窗的椅子。暖气正对着这边，窗缝却嗖嗖漏风。一个卷得很紧的纸巾筒被轻轻塞进了缝里。风停了。',
        say(t,'这桌我订的。店员问几位，我说两位。她问我为什么要三把椅子。\n……我得给尾巴也订一个。我来之前没想过椅背是实心的。',
            '桌子下面有四张折过的餐巾，厚薄正好。原来这张桌子会晃。\n「好了。现在画直线，歪了就是我自己的问题。」',
            '一只空杯子推到了桌子正中。\n「今晚第一次碰头会，到场两位。第一项，批准去掉碰头会。第二项，趁奶油还没化，先吃。」',
            '点心小碟被分成了两边，中间放着一块最小的。\n「第三块谁拿？」\n窗外经过一辆撒盐车。等它慢吞吞地开过去，小的那块也被仔细分成了两份。'),
        '桌沿压着一件刚带回来的东西。是「'+prop+'」。窗边那棵树还空着几根矮枝。'
    ].join('\n');
}
export function present(t:Trip){
    const prop=propOf(t),gift=t.gift.trim(),paper='一枚用「'+prop+'」做图案的邮票';
    const reaction=gift?('「'+gift+'」……'+say(t,
        /电饭[煲锅]/.test(gift)?'它有预约功能。我为了约你，甚至学会了折纸飞机。我要求公平竞争。':
        /等等|晚安/.test(gift)?'行。枕头已经翻到凉的那一面了。你说，我听着。':
        '我本来打算先装一下很冷静。算了，你看尾巴吧。',
        '先放在我这边。包装纸也想留下。','礼物已安全着陆。请允许我在拆封前，先高兴一小会儿。','我能连这张小卡也收着吗？我喜欢上面那个歪歪扭扭的结。')):
        '桌角包着的那一小包被推过来。「这份早就准备好了。是我想给你的。」';
    const detail=say(t,'纸飞机上不能贴真的邮票，太沉。这个是空心的。\n你看，镂空的地方刚好框得住我们的窗。','试过好几次。盖下去的时候，空出来的那一角能画上日期。',
        '本邮局今日只发行一枚。有一点印歪了，现正式定为限量特征。','镂空的地方可以露出窗外。等会儿拿到街角去看，就是另一种图案了。');
    return {unwrapped:true,returnGift:t.scripts[4]?.returnGift||paper,giftText:t.scripts[4]?.gift||[reaction,
        '一只扁扁的小纸袋打开，里面藏着'+paper+'。',detail].join('\n')};
}
export function helloAgain(t:Trip){
    if(t.round===2)return say(t,'喂，刚刚那位店员又把糖罐碰倒了。\n……等下，这句话我说过吧？你也记得？太好了！我知道下一秒在哪儿接。','杯子落在同一块水印上。有人提前在它下面垫了张纸。\n「再去一趟？有件事想抢在前面。」',
        '同一列车第二次进站。临时通知，已经知道下一句的乘客，可以抢答。','看见没？那辆车又卡在同一个弯了。走，咱俩挑个地方，赶在他们前面。');
    return say(t,'糖罐。接住。好，熟练工。\n这回别跑了，我有样东西落柜台了。','又一次。这次把靠窗的位置留给你。','第三次报时。好消息，今晚的路已经不用领队了。','路我记住了。这回咱们抄近道，回窗边坐一会儿。');
}
export function arrival(t:Trip,state:Surface){
    const script=t.scripts[5]||{};
    const action=script.arrival||'纸袋又回来了，封口多了两排小孔。'+say(t,
        t.returnGift?.includes('邮票')?'「我请他们打了孔。让邮票也能透透气。」':'「有一张纸申请了靠窗的位置。我就替它开了两扇。」','「试试看。」一枚小印章从袋子里倒出来。','「两张过夜许可证。」原来是给那两杯还没喝完的可可办的。','从小孔往里看，里面多了一块小狗饼干。');
    const old=single(t.first.length?t.first:t.frost,'partner');
    const signature=old?.stamp?'那半颗'+old.stamp.shape:old?.motif?'那枚'+old.motif:'那一笔';
    const exact=old?say(t,
        '「连'+signature+'都跟刚才一样。你现在一个人就能把整张画完了。」\n萨利伸出一根手指，隔着一层雾，把自己的那一笔又比画了一遍。\n「等下。那我站这儿干嘛？……我可以申请临时加戏吗？」',
        '「'+signature+'。画得跟我一样。」\n指尖快碰到玻璃，又缩了回去。\n「我想了一路，回来要画什么。现在想的和路上不一样了。」',
        '「失业通知来得比预想中早。连'+signature+'都已有人代劳。」\n一张临时聘书从桌面推过来，职位那栏写着「刚想到一件新事的人」。',
        '「'+signature+'，连位置都一样。刚才我从街那头看见，差点以为自己还坐在这里。」\n两只杯子被轻轻挪开，好让倒影也能看到画。'):
        '「刚才那张，我记得。柜台离这里真远，走过去的时候我想了三种画法，回来只记得一种了。」';
    const line=script[state]||({
        exact,
        partial:'这里刚好停住了。要接着画吗？我先把东西搁这儿。',
        fresh:say(t,'哇。出门一趟，回来就有新作看。你等我找个角度……从这儿看特别好。','这张没见过。想多看一会儿。','今日又添一件展品。灯往这边挪一点。','从那边走过来就看见了。把这盏小灯放近点，你看。'),
        empty:'这里照得见屋里面了。桌上那两杯，玻璃里也有两杯。要不要我起个头？',
        closed:'手冷了吧。热的那杯在这边，坐一会儿再走。'
    })[state];
    return action+'\n'+line;
}
export function follow(t:Trip){
    const s=t.scripts[5]||{};
    if(t.together==='close')return '纸袋搁到桌角，腾出来的那只手捧住了热饮。';
    if(t.together==='beside')return s.beside||'「你用那边，这边归我。」两边的灯影靠在一起。';
    if(t.together==='pass')return say(t,'「借我一下。你猜这笔要去哪儿？」\n萨利的指尖在玻璃前挪了三次。\n「你怎么还真猜上了。我都没想好。」','「借我一下。」杯子被挪远了一点。','「这回我申请免交草稿。」','「别动。让我试试，从你这边看是什么样子。」');
    if(t.erased)return s.erase||'「咦，刚才这儿还……」指尖在那一小片新雾前停了停。';
    return s.keep||'「就这样，挺好的。」窗外有人收起了店门口的招牌。';
}
export function ending(t:Trip,k:Ending){
    const prop=propOf(t),v=souvenirs(t).find(v=>v.place===t.revisit?.place)||souvenirs(t)[0];
    const where=v?placeNames[v.place]:'临窗咖啡馆';
    const wish=t.plan?.wish||'给远处那架飞机找个着陆的地方';
    const memory=v?'再看「'+v.prop+'」，就想起刚刚那一幕。'+v.event+'。':'纸杯垫被推到桌子正中。';
    const part=t.together==='close'?'手都暖过来了。纸袋的封口慢慢松开了一点。':t.together==='beside'?'刚才挤在同一扇窗上的两笔，隔一条街看，说不定会挨在一起。':t.together==='pass'?'你让开的那一小块窗，刚好映着两只挨在一起的杯子。':
        t.windowState==='exact'&&t.first.length&&inspect(t.last,t.first)==='exact'?'第一张画和最后这张，一笔也不差。刚才听到柜台那声铃的时候，这张画已经画完了。':'两只杯子的倒影靠在一起。';
    const tail=say(t,'「我去柜台，本来想问能不能把这扇窗买下来。店员问，要不要给我把墙也包上。」\n萨利低下头去卷那张餐巾。\n「……那我就拿这一小块。」','「这么小一张。」\n声音低下来。\n「收起来之前，能再看一下吗？」','十二点的钟声被一只装点心的纸袋接住了。\n「散场这件事，我还不大熟练。请给我留一点练习时间。」','「我有件事要承认。刚才跑去柜台，其实绕了远。从外面看，这里刚好是整条街最亮的一格。」');
    const start='临走才听说，今天出门前有个小打算。'+wish.replace(/[。！]$/,'')+'。';
    const event={
        again:['店员正在卷门口的脚垫。看见你们回来，索性把它铺平，又踩了两脚。','「就这一次。」','门上的铃铛被扶住了。等到两边都准备好，才放它响了一声。',where+'，还是熟悉的那个位置。'+memory,
            '这次连停顿都对得上。轮到最得意的那一刻，旁边先传来一声没憋住的笑。','「糟糕。刚才排练的时候，明明不笑的。」','门口值班的人翻过歇业牌，朝你们眨了下眼。再来一次的牌子，今天只挂这一回。'],
        minute:['窗外的车走了，门边的铃铛也安静下来。屋里没有人来收桌子。',
            t.together==='close'?'手指已经暖和了。纸袋上的折痕被轻轻抚平。':'指尖离开玻璃的时候，远处钟楼的分针轻轻动了一下。',memory,
            '「我刚才就知道，往这边一拐会好看。」','隔着一层玻璃，店员在街对面搬出一筐刚烤好的面包。第一盘卖光了。第二盘端出来，换了另一种形状。','有人想起去看钟。','00:01。','「咦。」','过了一会儿，才又接上半句。','「你看，第二盘是小狗。」'],
        tomorrow:['两张椅子被轻轻推回桌下。一个朝外，一个朝里。'+memory,
            '街口的红灯亮了。等到绿灯的时候，没人走。','「刚才在里头，我想了好几种告别的方法。」','又过一辆车。','「后来发现，哪一种说完，都还得再一起走到这里。」',
            '拐角有一家早餐店，玻璃上贴着明天的菜单。有一行被雾气洇开，只看得见一个「酥」字。','「明天要是想起来，咱们猜猜是什么酥吧。」','这次绿灯亮起，街口传来两声隔得有些远、但都听得清清楚楚的明天见。'],
        exchange:['两张明信片背靠背地立在杯子中间，像两间共用一面墙的小房子。',memory,
            '「本来准备了一大段介绍。翻过来的时候全忘了。」','店员拿来两只一样的信封。刚才还分得清哪张归谁，一装进去，谁也说不准了。',
            '「不拆了。要是拿错了，还有理由再见一次。」','一只信封的背面被小心折出一双短短的翅膀。另一只安稳地靠在旁边，好像也在等一阵风。']
    }[k];
    const tentative=t.talk&&!tomorrowYes(t.talk);
    if(tentative&&k==='tomorrow')event.splice(-2,2,'「我猜是栗子酥。赌注就算了，这局归你赢。」','这次绿灯亮起，两个人的鞋尖一起越过白线。走到对面时，口袋里的那只手才慢慢松开。');
    if(tentative&&k==='exchange')event[event.length-2]='「拿错也没关系。今晚我收到的那一张，已经记住了。」';
    const note={again:'刚才笑场那次，我最喜欢。',minute:'第二盘还剩最后一个。要留吗？',tomorrow:tentative?'这条街的红灯，大概是我最喜欢的红灯了。':'我猜是栗子酥。你押什么？',exchange:'我这里这张，你猜是哪一张？'}[k];
    return {final:t.scripts[6]?.ending||[part,start,tail,'窗边那张纸被折成了飞机。起飞时它只飞过半张桌子，稳稳落在「'+prop+'」旁边。',...event].join('\n'),
        note:t.scripts[6]?.note||note};
}
