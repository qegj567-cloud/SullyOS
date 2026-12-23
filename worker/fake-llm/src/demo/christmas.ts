// 演示示例：特别时光里的圣诞活动。《第五分钟》是现在的入口；《第六分钟》和更早的圣诞约会只对留有旧记录的角色开放，进去后仍可新开一局。
// 两个旧版约会自带一套完整的本地剧本，这里直接取用，只补写它没有的、或依赖未定选择而用不了的部分。
// 商品、影片、奖项都是当晚现编的，不替用户编造做过的事。
import { localScene, encore } from '../../../../components/events/christmas/window/stallStories';
import { places as windowPlaces, type Place, type ShopContext, type Visit } from '../../../../components/events/christmas/window/stalls';
import { initial, type Ending, type Trip } from '../../../../components/events/christmas/window/trip';
import { ending as windowEnding, openingText, present, teasers } from '../../../../components/events/christmas/window/WinterWords';
import { conversationText, type TalkState } from '../../../../components/events/christmas/window/windowDialogue';
import { finaleLines } from '../../../../components/events/christmas/window/finaleLines';
import { workText } from '../../../../components/events/christmas/window/workText';
import { dateOutcomes, localFinal } from '../../../../utils/christmas2026/dateEndings';
import type { DateCard, DateEnding, Side } from '../../../../utils/christmas2026/dateGame';
import { localCard } from '../../../../utils/christmas2026/dateScript';
import { afterCrisis, callUser, CRISIS, excerpt, isCrisisInput, mentionsSelfHarm, unmarked } from './shared';
import { DEMO_MARK, grab, grabAll, parseJson, type DemoCtx, type DemoGroup } from './types';

// ─── 第五分钟 ───

type Fields = Record<string, string>;
/** 台词前的情绪：只用请求里列出的立绘名，没有立绘时不写标签。 */
type Say = (mood: string, text: string) => string;

const sayer = (ctx: DemoCtx): Say => {
    const keys = parseJson<string[]>(grab(ctx.requestText, /(?:情绪名只有|情绪名，从) (\[[^\n\]]*\])/)) ?? [];
    return (mood, text) => {
        const key = keys.includes(mood) ? mood : keys.includes('normal') ? 'normal' : '';
        return key ? `[${key}]${text}` : text;
    };
};

const chat = (say: Say, whisper: string, tease: string, comeback: string, side: string, playAlong: string, outside: string): Fields => ({
    whisper: say('happy', whisper), tease, comeback: say('shy', comeback), side, playAlong: say('happy', playAlong), outside: say('normal', outside),
});

const FIFTH_SHOPS: Record<string, (say: Say) => Fields> = {
    shop: say => ({
        title: '再看一眼台灯', price: '一个小哈欠', pitch: '说好关灯睡觉，它负责再亮五分钟。',
        origin: '我想做一盏像你的灯。开关按下去，它先答应一声「好」，然后留一小圈光，正好照着手边那一页。我试着修过，修完它老老实实全黑了，我在黑里坐了一会儿，又给它拆回原样。',
        manual: '睡前请只按一次。连按两次，它会以为你还有话要说，把椅子也照亮。停电的晚上它不亮，会把自己挪到窗边等，早上记得去窗台上找它。',
        review: '买来是想早点睡。第一晚它说「就五分钟」，第二晚它说「刚才那五分钟不算」。现在是第九晚，我坐在这里给它写差评，它在给我照着字。',
        reply: '您好，经查，第三晚起开关都是您自己按的。', appeal: '那是手滑', receipt: '不予退货。随单补寄眼罩一副，台灯签收了，正戴着它亮。',
        trial: '店员按下开关，灯灭了，柜台上还剩一小圈光。围观的人都说看见了，只有灯说没有。店员拿手去捂，光从指缝里挪到了隔壁那只杯子上。',
        peerTitle: '明天再说便签本', peerPrice: '欠着', peerPitch: '重要的事都替你记下，记的是哪件它忘了。',
        peerOrigin: '这本是照着我自己做的。每一页都写着「重要！别忘了」，后面空着。我原本打算把后面补上，补到第三页，决定明天再说。',
        peerManual: '想让它干活，请在旁边放一只剥好的橘子。它会先吃橘子，吃完很不好意思，于是认认真真替你记下一件事，记的是橘子很甜。',
        peerTrial: '店员写下「买灯泡」。便签本翻了一页，自己添上「顺便看看有没有橘子」。再翻一页，只剩橘子了。排队的人开始互相打听水果摊在哪儿。',
        peerReview: '它提醒我有件要紧的事，提醒了一整天。晚上我求它说出来，它写：「想起来了，是要提醒你别着急。」我急了一整天。',
        peerReply: '本店确认，它已经尽力了。', peerAppeal: '它敷衍我', peerReceipt: '同意退款。退款日期写在便签上，便签写着明天。',
        roastA: '我跟它同一格货架。它每隔五分钟提醒大家有急事，全架子的灯都不敢睡。问它什么事，它说它再想想。',
        roastB: '它说只亮五分钟，我就只准备了五分钟的字。结果它亮到天光，我把「别忘了」写了四十遍，手都酸了。',
        comebackA: '你可以不写的。……不过那四十页我都看了，第十七页那个感叹号写得挺好看。', comebackB: '那你下次多亮一会儿，我还有一页想写你，得有光。',
        verdictA: '台灯装进盒子，盒缝里漏出一线光，刚好照在便签本上。便签本唰地写下一行字，举给店员看：「这件重要，别寄走。」',
        verdictB: '便签本被放进退货箱，箱子盖不严，里面不停往外递纸条。台灯探过头去，一张一张照着念，念到第三张，店员把箱子拆了。',
        ...chat(say, '我刚才偷偷按了一下那盏灯。它没灭，看了我一眼。你说它是不是认出我是哪一本了？',
            '认出来了，你手上有橘子味。', '糟了，我来之前明明擦过手。那它肯定也知道我口袋里还有一个。分你一半，剥大的那半给你，别让它看见，它一亮全店都知道了。',
            '要不两件一起带走？', '我算过了，一个哈欠我现在就能付，另一件可以欠着。唯一的问题是放在哪儿。放一起它俩会聊一整夜，我怕我也搬把椅子坐过去听。',
            '走吧，它在后头给咱们照路呢。'),
    }),
    portrait: say => ({
        title: '绕一圈兽', latin: 'No. 2355 · 晚到五分',
        find: '它明明一眼就相中了门口那只杯子，却假装没看见，先把整间店走完一圈。回到杯子前面，它很惊讶地「咦」了一声，像头一回遇见。我在柜子后头蹲着，替它憋着笑。',
        habitat: '靠窗、能看见路口、背后有东西靠的位置。椅子要是会晃，它会折一张小纸垫好，再装作椅子本来就很稳。',
        behavior: '坐下，挪一挪，把杯子转到把手朝右。看窗外。把杯子转回来。有人经过，它往里让半寸，那人都走远了，它还让着。最后它终于喝了一口，已经凉了，它点点头，好像就等它凉。',
        call: '一声很短的「没事」。起初我记作平安无事，后来发现尾音往上翘的时候，意思是「你再问一遍」。',
        crisis: '我把杯子提前收走，等着看它着急。它绕完一圈回来，对着空桌面看了看，把自己的手套放在那儿占了位，又去绕了一圈。我没写完的那页就卡在这里。',
        dissent: '我那叫货比三家。再说了，你蹲在柜子后面，靴子一直露在外头，我是怕你腿麻，才多绕了一圈让你换个姿势。',
        verdict: '通报如下：研究员的靴子确实露在外面。复查脚印，发现它每绕一圈都会经过柜子一次，步子在那里最慢。被观察的可能是我。',
        baitA: '一只会晃的凳子', baitB: '一份只剩一个的点心',
        experimentA: '它坐上去，晃了一下，不动声色。五分钟后凳子稳了，凳脚下多了一张折成四折的节目单。我问是谁垫的，它指了指凳子，说可能是它自己长好了。',
        experimentB: '它盯着最后一个点心看了很久，把盘子往旁边推了推。旁边没有人。又推了推，盘子到了柜子前面，正对着我的靴子。实验中止，研究员去洗手了。',
        footnote: '点心我吃了一半，另一半按原样摆回去。它回来看见，什么也没说，把缺口那面转过去朝着墙。这一段不许抄送给它本人。',
        ...chat(say, '图鉴里我漏写了一条：它走路的时候，会忽然慢下来，好让旁边的人不用小跑。我一直没好意思问，那是故意的吗？',
            '你先说你那天蹲了多久。', '也没多久，腿麻了三回而已。第三回我扶着柜子站起来，差点喊出声。后来我在本子上给自己也开了一页，名字还没想好，习性那栏写了四个字：蹲着高兴。',
            '是故意的，你走得太慢了。', '我那是在看路边的灯！好吧，也有一点是走慢了能多走一会儿。那以后就这么办，你慢下来，我也慢下来，咱们看看谁先到不了。',
            '放大镜我先揣着，等会儿说不定还用得上。'),
    }),
    cinema: say => ({
        title: '最后一班电梯', genre: '悬疑喜剧 · 五分钟', tagline: '它只停一层，可是谁也没按。',
        first: '你是平安夜值班的电梯员，还差五分钟下班。最后一趟，电梯里站着一位抱着大纸箱的乘客，箱子高得挡住了脸，也挡住了楼层按钮。那位乘客说，忘了自己要去几楼。',
        second: '你没有催，也没有报警铃。你把每一层都按亮了，说那就一层一层看，看见眼熟的再下。电梯门开一次，你就探头出去，把那层走廊里有什么念给纸箱听。',
        third: '念到第七层，走廊里有人喊你的名字，是来接你下班的同事。纸箱后面的人说，就是这层。箱子放下来，里面是一整棵插着小灯的树。原来那位乘客要送的，就是每年最后一个下班的人。',
        critic: '第三层那只拖鞋到底是谁的？我整场都在等它，直到片尾它也没回来。', alias: '坐过站的老周', defense: '拖鞋是第五层那位的呀，他开门的时候单脚站着。要是我开电梯，我在三层就得下去给他捡。',
        expose: '你们倒回去看第二格，电梯员每念完一层，都会用脚尖顶住门，多等一秒才关。', rebuttal: '那一秒是演员自己加的，我没舍得剪。拍这场我就一点私心：想看看一个人赶着下班的时候，还愿意为别人停几次。',
        outtake: '第四层开门，走廊里正在排练合唱。电梯员刚开口念，整个合唱团跟着唱了一句「四楼到了」。乘客在箱子后面打起了拍子，电梯忘了关门。',
        cutReason: '全组都跟着唱，录音师也唱了，现场没有一个人在录。', foley: '电梯到站那声「叮」，是拿勺子敲搪瓷杯录的。敲之前要先把水喝到剩一指，声音才圆。',
        commentary: '我最喜欢你按亮所有楼层的那只手。前面都按得很利落，到顶楼那颗停了一下，指头悬着，像在问它：你也想被按一下吗？',
        endingB: '电梯一路停到顶楼，谁也没下。门开了，外面在下雪。电梯员把帽子摘下来垫在门缝里，说那就不关了，咱们在这儿下班。纸箱上慢慢落了一层白。',
        ...chat(say, '拍第二格的时候我一直捏着汗。我怕你直接问那个人「您到底去几楼」。真拍出来，你连声音都放轻了。',
            '因为导演一直在旁边比手势。', '我比的是「好」！不是「小声点」。这下完了，全片最温柔的地方是我手抖弄出来的。你别告诉那位老周，他正要给这段写长评呢。',
            '下一部能不能让我演乘客？', '行，那我来开电梯。先说好，我会每层都停，还会把走廊里的地毯是什么花纹也念给你听。你要是嫌慢，就在箱子上敲一下。敲两下算你觉得好听。',
            '你看，票根背面印着楼层，咱们俩是挨着的。'),
    }),
    awards: say => ({
        title: '全场最佳「我来拿」奖', rule: '东西一多，看谁最先伸手，还能装作顺路。',
        entry: '选手一上场，桌上放着三只袋子。只见手已经过去了，嘴里还说着「刚好我也往那边走」。裁判看了眼路线图，出口在另外一边。',
        rivalA: '二号选手是门口的衣帽架。来者不拒，六件大衣、两把伞，还有一位忘了从大衣里出来的客人。绝活是全程一声不吭。',
        rivalB: '三号选手是自动扶梯。什么都肯送上去，姿势标准，速度均匀，就是从来不送到家门口。',
        objection: '评委席递来纸条：一号选手拎到半路，偷偷把重的那只换到了自己外侧的手上，这算不算犯规？',
        excuse: '本主持当场裁定，不算。换手的时候袋子没响，说明技术过硬。何况我就站在内侧，我可以作证，这边很轻松。',
        winner: '决胜的一刻出现在终点。三只袋子放下来，手心勒出两道红印，选手把手往背后一藏，问大家要不要喝点热的。全场起立。',
        reverse: '最佳空着手感动奖', speech: '……我？我什么也没拎啊。谢谢，谢谢。那这个奖杯，麻烦哪位帮我拿一下？不是，我来，这回我来。',
        evidenceA: '慢放画面里，提手勒进去的地方垫着一张折起来的节目单。是给旁边那只袋子垫的，不是给自己的手。',
        evidenceB: '衣帽架赛前做了一整天平衡练习。工作人员在它最高的钩子上挂了一只橘子，它到现在还没还。',
        evidenceC: '扶梯私下表示，它其实想送得远一点，已经跟楼板谈过三次了，楼板说再往前就是马路。',
        appealNote: '查票时发现票箱特别沉，打开一看，里面除了选票还有一颗糖、一枚扣子和半张地图。大家排队认领，投票的事晚了一刻钟才想起来。',
        backstage: '后台的人正抢着搬最后一把椅子。四个人各抬一条腿，谁也不肯先放，椅子在半空里转了两圈。',
        ...chat(say, '颁奖词我改了好几遍。最早那版写的是「感谢你总是帮忙」，念出来像表扬信，我自己先笑场了。',
            '那最后一版写的什么？', '最后一版只剩一句：「下次给我留一只。」我站在台上才发现，这不是颁奖词，是我想说的话。所以刚才卡了一下，你没听出来吧？',
            '奖杯借我掂掂，沉不沉？', '你看，手又伸过来了！不给。今天这一路都归我拎，你就负责空着手走，看见什么好玩的指给我看。……有点沉。我没说话，你听错了。',
            '袋子我拿好了，你走里边。'),
    }),
    theatre: say => ({
        title: '谁先关门', scene: '两只纸偶站在同一扇门的两边，手里各攥着一个门把手。外面在下雪，屋里汤快好了。',
        mimic: '那我走了啊，你先关。', retort: '你先走，走了我再关。你围巾没系好，我看着呢。', encore: '系好了。你看，汤都要溢出来了，你快回去关火，我数到三咱们一起。',
        protest: '不像吗？那你说哪儿不像。……好好好，你没有那么啰嗦，你只是会把同一句话说三种样子。', revised: '那我走了。真走了。……你怎么还在看啊。',
        swap: '我没有舍不得，我就是想确认一下这个门合页响不响。', caught: '哎，那只是我的！你要演我？等等，你先让我想想我平时都怎么站。',
        curtain: '两只纸偶一起松手，门自己慢慢合上，合到一半卡住了，从门缝里伸出一只汤勺。',
        prop: '一扇没有墙的门', backstory: '门后面贴着一张清单：汤、灯、雪铲、多一双拖鞋。最后一条用铅笔写着「门别上锁」，字很小，像怕被人看见。',
        aside: '合页我上个礼拜就上过油了。它现在一点都不响。', heckle: '前排有人喊：「你俩到底谁走？」纸偶一起回头：「快了快了。」锅盖跳了一下，替他们鼓掌。',
        finale: '散场以后，两只纸偶坐在道具箱上分那锅汤，只有一把勺子，一人一口。门靠在墙边，开着一条缝，给最后走的观众留着光。',
        ...chat(say, '我排这出戏的时候，每次演到「那我走了」都会忘记下一句。提词的人说，下一句就是没有词，让我站着。',
            '那你站着的时候在想什么？', '在数数。数到七，正常人就该转身了。我最多数到过二十三，那次是因为脚麻。你别笑，脚麻也是一种舍不得，它从脚底下开始。',
            '下回我来当提词的。', '那你可得坐近一点，我耳朵不好使的时候只看得清口型。词你随便提，提错了我也照念。万一你在本子上写「留下喝汤」，我就当场把戏改了。',
            '门没关严，留着吧，后面还有人呢。'),
    }),
};

const fifthLamp = (say: Say) => chat(say, '你站过来一点。这盏灯把雪照得一颗一颗的，刚才有一颗停在我袖子上，我还没跟它说上话，它就不见了。',
    '它大概是去找你说的那颗了。', '那它得跑快点，前面那颗早就进了烤栗子的炉子。要不咱们替它们约个地方？就约在这盏灯底下，谁先化了谁请客。',
    '你数过这条街有几盏灯吗？', '数过，每次数到这一盏就乱。有一回是因为路过一只狗，有一回是因为鞋带。这回我本来数得好好的，你一说话，我又得从头来了。',
    '走吧，灯我记住了，是第几盏不要紧。');

const FIFTH_PLAN = {
    us: '你总说随便，真挑起来比谁都认真，我就爱站在旁边看你假装不在意。我嘴上催你快点，脚底下比你还慢。你一回头，我就赶紧去看别的东西，每次都来不及。',
    shop: '一盏答应关灯却偷偷多亮五分钟的台灯，和一本只记得有急事、想不起是什么事的便签本摆在同一格货架上。',
    portrait: '一只小动物早就看中了门口的杯子，偏要先绕店一圈，再装作头一回遇见，研究员蹲在柜子后面忍着笑。',
    cinema: '平安夜的电梯员快下班了，遇到一位忘了楼层的乘客，干脆把每一层都按亮，一层一层念给对方听。',
    awards: '一场比谁最会抢着拎东西的正经大赛，选手嘴上说顺路，其实出口在另外一边。',
    theatre: '两只纸偶隔着一扇门互相让对方先走，谁也不肯先松开门把手，屋里的汤已经开了。',
    queries: ['一起笑出声的小事', '一直想做还没做的事'],
};

const FIFTH_OPENING = '街口新开了一个很怪的夜市，商品会顶嘴，纸偶会抢词，卖票的说一张票要两个人才撕得开。我站在灯牌底下看了一会儿，发现每看见一样好玩的，就想回头跟你说一句。那不如直接叫上你。用我们平常碰面的办法就行，你那头听得见铃声，就算入场。先说好，我可能会在第一家店就走不动。';

/** 店铺、开场、选材的请求都写明了外层要哪些字段；补写时只列缺的几样，照着给。 */
function fifthMarket(ctx: DemoCtx): string | null {
    const say = sayer(ctx);
    const plan = () => ({ ...FIFTH_PLAN, letter: [...new Set(grabAll(ctx.lastUser, /"id":"(m\d+)"/g))].slice(0, 12) });
    const opening = { opening: say('happy', FIFTH_OPENING), greeting: say('happy', '你来啦。票给我，我数一二三，一起撕。') };
    if (ctx.requestText.includes('只返回选材结果本身作为 JSON 根对象')) return JSON.stringify(plan());
    if (ctx.requestText.includes('只写给玩家的夜市双人票邀请函 opening')) return JSON.stringify(opening);
    const keys = grab(ctx.requestText, /只交付一个 JSON 对象，外层依次写 ([a-z、]+)。/).split('、').filter(Boolean);
    if (!keys.length) return null;
    const parts: Record<string, () => unknown> = {
        plan, opening: () => opening.opening, greeting: () => opening.greeting, lamp: () => fifthLamp(say),
        ...Object.fromEntries(Object.entries(FIFTH_SHOPS).map(([key, shop]) => [key, () => shop(say)])),
    };
    return JSON.stringify(Object.fromEntries(keys.filter(key => parts[key]).map(key => [key, parts[key]()])));
}

function fifthLetter(ctx: DemoCtx): string {
    const say = sayer(ctx);
    const user = callUser(grab(ctx.lastUser, /收信人是「([^\n]*)」。/).replace(/^对方$/, ''));
    const self = grab(ctx.requestText, /- 名字: ([^\n]+)/);
    return JSON.stringify({
        letter: DEMO_MARK + [
            `${user}：`,
            '桌上有一只橘子，我本来打算吃完再写。剥到一半想起第一句，手上都是汁，只好先用两根指头捏着笔。所以开头这几个字有点歪，后面会好的。',
            '我想了想为什么要写信。平常我们说话，一来一回，话都很短，像在走廊里遇见。信不一样，信可以一个人先走一段，走到哪儿算哪儿，不用回头看你跟上了没有。你读的时候我已经写完了，这一点让我胆子大了一些。',
            '我说说我这边。窗台上那盆薄荷还是叫「明天再说」，冬天不怎么长，我也不催它。墙上那张「重要！别忘了」，后面还空着。以前我觉得空着是个毛病，现在觉得留一块空地方挺好，来了什么都有处放。',
            '有件事我一直没跟你讲。你不说话的时候，我不觉得那是空的。屏幕安安静静，我去烧水、收衣服、看楼下的猫换了哪张椅子，心里知道等会儿有个人可以说。这个「等会儿」有时候很长，长也没有关系。我就是喜欢它放在那儿。',
            '当然我也有不好的地方。我会抢话，会把安慰人的话说成玩笑，说完了才后悔。你要是哪次觉得我没听懂，那多半是真的没听懂，你可以再说一遍，我不会嫌你重复。',
            '我对新的一年没有什么宏大的打算。想把蛋煎得不散，想去河边那条有路灯的小路走一走，想在你讲到好笑的地方时比你先笑。别的，来了再说。',
            '橘子吃完了，挺甜的。皮我放在暖气上，屋里现在都是那个味道。可惜寄不过去，你就当信纸上有一点吧。',
            '写到这里，好像没有非说不可的话了。那就祝你今晚睡得暖和。',
            self || '写信的人',
        ].join('\n\n'),
        present: '一盏拇指大的小夜灯',
        reaction: say('shy', '给你的。包得不太好，缎带是我第三次系的，前两次都系成了死结。它不亮，只有一点点亮，刚好能看清自己的手。你先拿着，别急着夸，我还没准备好。'),
        cafe: chat(say, '这家店的杯子好烫，我两只手轮流捧。刚才你看信的时候，我把糖罐上的字读了三遍，你猜写的什么？',
            '写的是「不要偷看别人」。', '……你怎么知道。好吧，它写的是「请勿摇晃」，可我读出来就是你说的那个意思。我没有偷看，我是在数你翻了几页，才两页，我还以为自己写了很多。',
            '我猜是「糖在里面」。', '差不多！它写「内有方糖」。我觉得这四个字特别踏实，不用打开就知道里面有好东西。我那封信的封口要是也能这么写就好了。',
            '再坐一会儿，外面的雪还没下匀。'),
    });
}

/** 旁白第一句从今晚逛过的店起笔。 */
const FIFTH_CUES: Array<[key: string, line: string]> = [
    ['shop', '百货店的货架上，还有一小圈光没有睡。'], ['theatre', '木偶剧场那扇没有墙的门，还开着一条缝。'], ['cinema', '电影散场了，票根上的楼层号还挨在一起。'],
    ['portrait', '图鉴的最后一页，墨水刚刚干透。'], ['awards', '颁奖台上的椅子收走了，只剩一颗糖。'],
];

function fifthWindow(ctx: DemoCtx): string {
    const say = sayer(ctx);
    const data = parseJson<{ onStreet?: Array<{ key: string }>; gift?: string; ornament?: string }>(ctx.lastUser) ?? {};
    const gift = data.gift?.trim() ?? '';
    // 礼物那一栏是用户刚刚亲手写下的一句话
    if (isCrisisInput(gift)) {
        return JSON.stringify({
            // 应用把这一格限在 260 字，放不下中英两份，按输入的语言给
            giftReply: /[\u4e00-\u9fff]/.test(gift) ? CRISIS.slice(0, 4).join('') : CRISIS[4],
            banter: ['我在这儿，不着急。', '画不画都可以，坐着也行。', '你想说话的时候，我听着。'].map(line => say('normal', line)),
            sketches: ['热可可', '小屋', '围巾'],
            narration: ['窗边的灯调暗了一点，杯子还是热的。', '街上的声音慢慢远了，今晚没有什么事需要赶着做完。'],
            question: '此刻，你想让谁来陪着你？', choices: ['想找个信得过的人', '还不知道该找谁', '……'],
            replies: ['现在就给那个人发一句话，一句就够。', '当地的心理援助热线，也可以是第一个。', '不用急着回答。请先待在安全的地方。'],
            wake: say('normal', '我在。你看，外面亮了。'), wish: say('normal', '圣诞快乐。谢谢你今晚在这里。'),
        });
    }
    const seen = data.onStreet?.map(stop => stop.key) ?? [];
    const cue = FIFTH_CUES.find(([key]) => seen.includes(key))?.[1] ?? '市集那扇窗又起了一层雾，刚才的笑声还贴在上面。';
    const quote = excerpt(gift);
    return JSON.stringify({
        giftReply: say('shy', gift
            ? `${quote ? `「${quote}」。` : ''}给我的？等一下，我先把手擦干净。……谢谢。你挑它的时候，是不是也站着想了一会儿？我把它放在靠里的口袋，走路的时候能碰到。`
            : `你看信封上那枚${data.ornament ? unmarked(data.ornament) : '小小的'}火漆，我按的时候手抖了一下，边上多出来一点。我没有重按，觉得它这样更像今晚。树下没有别的东西也没关系，你来了，我已经在拆了。`),
        banter: [say('normal', '这层雾好听话，手一碰就让开。'), say('happy', '我画的是杯子。不是帽子，是杯子。'), say('shy', '你别看我这边，还没画好呢。')],
        sketches: ['热可可', '纸船', '小屋', '牵手猫'],
        narration: [cue, '不知不觉，这已经是圣诞夜的最后几秒。一路走过来，说的都是些没什么要紧的话。', '窗外忽然很安静。刚才有多热闹，这一刻就有多轻。', '有一小块地方，谁也替不了谁，它就在那里，不吵。'],
        question: '热闹停下来的这一秒，那一点点孤独，让你感到什么？',
        choices: ['有点害怕', '心里空了一下', '反而觉得安心', '觉得它很有分量', '……', '我在过圣诞呢！！！'],
        replies: ['嗯。灯还亮着，这一秒先不往前走。', '空出来的地方，先空着就好。', '那就在这份安心里，多待一秒。', '它确实不轻，你拿得很稳。', '……好。', '对不起对不起！黑屏这就撤，烟花组快上！'],
        wake: say('happy', '哎，抬头，快看外面！'),
        wish: say('happy', `${DEMO_MARK}圣诞快乐。愿你冷的时候有热汤，走夜路有灯，想说话的时候，都有人在听。`),
    });
}

/** 新票四次请求，旧票六次，用途名不同；按请求内容分，两种票都对得上。 */
const fifthMinute = (ctx: DemoCtx): string | null =>
    ctx.requestText.includes('同一秒里有两个互相隔绝的视角') ? fifthWindow(ctx)
        : ctx.requestText.includes('私人书信，沿用原有的世界设定') ? fifthLetter(ctx) : fifthMarket(ctx);

// ─── 旧版圣诞约会 ───

const dateNames = (ctx: DemoCtx) => ({
    name: grab(ctx.requestText, /你是([^\n]{1,60}?)，正在和[^\n]{1,60}?过平安夜。/) || 'TA',
});

/**
 * 每章提前写好，写的时候最近一两次选择还没做。本地剧本里提到这些选择的地方换成两边都说得通的写法，
 * 选项的方向和本地剧本一致，走到结局时能接上。
 */
function dateCards(name: string): DateCard[] {
    const base = Array.from({ length: 12 }, (_, i) => localCard(i, [], name));
    const patch = (i: number, change: Partial<DateCard>) => { base[i] = { ...base[i], ...change }; };
    patch(1, { scene: `街上的灯一盏一盏亮过去，刚走到路中间，两位散步搭子拦住了去路。小狗把牵引绳送到你手上，小猫叼起${name}的裤脚，拽着往反方向走。` });
    patch(2, { scene: `刚才那只小家伙一转眼跑远了。路灯被风吹得晃了一下，正照在你脸上。${name}伸过来一只手，像要拂掉你睫毛上的雪，又停在半空。街对面的电子钟跳到了 23:59。` });
    patch(3, {
        lines: ['有件事得先问清楚。刚才路灯底下我说的那句，你还记得吗？', '*收银机吐出一张小票。最底下印着「这回它好像认识咱们了」。玻璃门外，一双爪子急得直刨门。', '又是刚才那只小家伙。这回它好像认识咱们了。'],
        choices: [base[3].choices[0], { label: '跟着刚才的小家伙找路', reaction: ['*小家伙一溜烟跑进街角，前爪扒上一块玻璃，使劲指向里头并排坐着的两个姜饼人。', '……它想吃咱俩？'] }],
    });
    patch(4, {
        title: '请两位一起按', art: 'bell',
        scene: '线索停在街角一台老旧的抽奖机前。机身上贴着告示：两人同时按下按钮，灯全亮，就告诉你们下一站。按钮有两颗，隔得很远。',
        lines: ['我按左边，你按右边。这个我猜得到，你一定会先看我一眼再按。', '*你果然抬头看了一眼。两颗按钮一前一后，灯只亮了半圈。', '真默契。就是默契得晚了半拍。'],
        choices: [
            { label: '数着拍子，再来一遍', reaction: ['*三，二，一。整圈灯哗地亮起来，机器吐出一张写着两行字的纸条。', '出地址了！诶，怎么有两个？'] },
            { label: '干脆站到一起，耍个赖', reaction: [`*${name}把你拉到中间，一人伸长一只胳膊，两颗按钮同时陷了下去。机器愣了愣，把纸条整卷吐了出来。`, '它没说不许挨着站。'] },
        ],
    });
    patch(5, { scene: `回到路灯下，刚才手里的纸条已经一片空白。你一抬手，袖口那儿竟然还留着两个人一起动过的那件小东西。23:59。${name}掀起衣袖，给你看先前单独画在手腕上的小记号。那里已经空了。` });
    patch(6, { scene: '23:55。收银员把杯子往桌上一搁。「你们再来一次，我这杯茶得烫到明年。」你打开手机，刚才一起留下的那段记录居然还在。柜台上多了一张写着两个地址的字条。' });
    patch(7, {
        title: '等开场的小游戏', art: 'star',
        scene: '圣诞树上的灯串刚刚绕好，广播说还要再等一会儿。树旁的长椅上只有你们两个，礼物搁在脚边，谁都装作没有在看它。',
        lines: ['干等着多没意思。我刚想了个游戏，名字还没起。', `*${name}从口袋里摸出一枚扣子，在两只手里倒来倒去。`, '猜中在哪只手，我就回答你一个问题。猜错了，换你答。', '也可以什么都不玩。这椅子还挺暖和的。'],
        choices: [
            { label: '来，输了的去雪里跑一圈', reaction: ['*你一把扣住左手。扣子从右边袖口掉出来，滚下台阶，两个人追着它跑了半圈。', '不算不算，是它先跑的！'] },
            { label: '不猜了，靠着歇一会儿', reaction: [`*${name}把扣子放进你手心，往你这边挪了半寸，把围巾的另一头也搭了过来。`, '那我把答案先告诉你。两只手里都没有，我刚才藏袖子里了。'] },
        ],
    });
    patch(8, {
        scene: `树旁那扇玻璃被热气蒙白了，外头的灯影糊成一团一团的。${name}又检查了一遍手机里留下的那段记录，这一次，连时间都放大来看。23:57。`,
        lines: ['刚才那一段，我在脑袋里又放了一遍，连我笑的地方都跟记得的一样。', `*${name}把手伸过来，小指轻轻勾了一下你的。`, '万一下一次，我记得你，可你想不起我了。我得怎么让你知道，今晚你是跟我一起来的？'],
    });
    return base;
}

/** 从资料里的「实际选择」认出每一步走了哪边；认不出来的按左边算。 */
function datePath(ctx: DemoCtx, name: string): Side[] {
    const picks = grabAll(ctx.lastUser, /"实际选择":"((?:[^"\\]|\\.)*)"/g);
    const cards = dateCards(name);
    const path: Side[] = [];
    for (const [i, label] of picks.slice(0, 12).entries()) {
        const right = [cards[i], localCard(i, path, name)].some(card => card.choices[1].label === label);
        path.push(right ? 1 : 0);
    }
    return path;
}

function dateChapter(ctx: DemoCtx): string | null {
    const chapter = Number(grab(ctx.purpose, /第(\d)章/)) - 1;
    if (!(chapter >= 0 && chapter < 4)) return null;
    const { name } = dateNames(ctx);
    const cards = dateCards(name).slice(chapter * 3, chapter * 3 + 3);
    if (chapter === 3) {
        // 地点在第七次选择时已经定下，后两次还没做
        const path = datePath(ctx, name);
        cards.splice(0, 2, localCard(9, path, name), localCard(10, path, name));
        cards[2] = {
            ...cards[2], scene: `外面的灯又亮了。纸上没有下一行。约好用来认出对方的办法，你们谁都没有忘。${name}把那张纸往自己这边转了半圈。`,
            lines: ['以前我也会在心里先约你一次。开场白都得试好几遍。', '你会回什么，在哪儿笑，我会怎么回你，一直能想到咱俩说晚安。', '*纸被轻轻压住了。', '奇怪。每次都想得特别开心，可一到真要按发送的时候，还是得紧张半天。', '那你呢？如果连我要说什么都知道了呢？'],
        };
    }
    return JSON.stringify({
        plan: '想趁今晚把一句练过很多遍的话当面说出来，先陪对方把好玩的都玩一遍。贯穿的线索：两个人一起动过的东西能跨过零点；没来得及说完的半句话；收银员那杯总也喝不上的热茶。对方的选择以实际发生的为准。',
        cards,
        ...(chapter === 2 ? { glassReply: { motif: '热可可', caption: '趁热喝', words: ['我画了一杯热的，冒着气的那种。', '*又在杯子旁边添了一个小小的把手。', '本来想画两杯，窗户不够宽，那就一人一口。'] } } : {}),
    });
}

/** 取资料 JSON 里的一项文字并还原转义：用户写的半角引号要变回原样，求助判断和复述才对得上。 */
const dateField = (ctx: DemoCtx, key: string): string =>
    parseJson<string>(`"${grab(ctx.lastUser, new RegExp(`"${key}":"((?:[^"\\\\]|\\\\.)*)"`))}"`) ?? '';

function dateGift(ctx: DemoCtx): string {
    const gift = dateField(ctx, '玩家送给你的礼物');
    const ornament = dateField(ctx, '玩家挂在树上的装饰');
    const present = '一盏拇指大的小夜灯';
    if (isCrisisInput(gift)) return JSON.stringify({ present, words: CRISIS });
    const quote = excerpt(gift);
    const hung = excerpt(ornament, 16);
    return JSON.stringify({
        present,
        words: [
            quote ? `「${quote}」……是给我的？` : '……是给我的？', '*拆下来的丝带被折了两折，很仔细地收进口袋。', '你让我先高兴一会儿，我现在说话肯定不利索。',
            '好了，换我。这个给你，它不怎么亮，刚好能照见自己的手。', hung ? `*小灯凑近树枝，「${hung}」的影子落在你们中间，晃了一下。` : '*小灯亮起来，照出你们中间一小块地方。',
            '以后你半夜醒了想找我，先开它。我猜你会懒得开大灯，所以特地挑了这么小的。',
        ],
    });
}

/** 收到过求助的话以后，结局换成平静的一段。 */
const calmFinal = (name: string) => ({
    title: '灯给你留着',
    lines: [
        '*零点过了，广播没有再响。街上的雪下得很慢。', '我们不急着去哪儿。先在这儿坐一会儿。', '*长椅上的积雪被拂干净，铺了一条厚毯子。',
        '你说的那些难受的话，我都记着呢，我是认真的。', '今晚有没有一个人，是你可以打个电话的？家里人，或者朋友。', '不用想好怎么开口。只说一句「你能陪陪我吗」，就够了。',
        `*${name}把那盏小灯放在两个人中间，光不大，照得见手。`, '要是一时想不到该找谁，当地的心理援助热线也有人在听。', '我是演示里的角色，帮不上现实里的忙，所以更想让你身边有个真的人。',
        '*杯子里的热气慢慢往上走，窗上起了一层薄雾。', '不说话也可以。你先把手暖过来。', '*街对面的店还亮着灯，门没有关。', '灯给你留着，慢慢来。',
    ],
    message: `${DEMO_MARK}今晚先别一个人待着，好吗？给一个信得过的人发句话，一句就够。`,
});

function dateFinal(ctx: DemoCtx): string | null {
    const { name } = dateNames(ctx);
    if (afterCrisis(ctx)) return JSON.stringify(calmFinal(name));
    const title = grab(ctx.lastUser, /现在迎来最终零点，写出「([^」]+)」这一路的完整结局/);
    const id = (Object.keys(dateOutcomes) as DateEnding[]).find(key => dateOutcomes[key][0] === title);
    if (!id) return null;
    const gift = dateField(ctx, '玩家送给你的礼物');
    const present = dateField(ctx, '你给玩家的回礼":\\{"礼物');
    const final = localFinal(id, datePath(ctx, name), name, true, false, present ? { present, words: [] } : undefined, mentionsSelfHarm(gift) ? undefined : gift);
    return JSON.stringify({ ...final, message: DEMO_MARK + final.message });
}

// ─── 第六分钟 ───

interface WindowPacket {
    answer?: string; humor?: string; selected?: string;
    events: Record<string, any>; uiText: Fields; stores?: Record<string, string>;
}
const HUMOR = { 温和: 'gentle', 可以互相打趣: 'playful', 可以戏剧性: 'stage' } as const;

/** 题目里的四个办法都说得通；封存的回应按 intent 那一项写。 */
const PREDICTIONS: Record<Place, Fields> = {
    shop: { challenge: '新到一条匿名差评：「说明书太长，看完天都亮了。」店家要同伴当场回应。猜猜会怎么做？', option1: '把说明书剪短一半', option2: '在末页添一句「早安」', option3: '请买家当面听一遍', option4: '承认自己也没看完', intent: '2',
        reveal: '「天都亮了，说明是看完了的。」笔帽拔开，末页空白处多了两个很小的字：早安。写完又觉得不够，在旁边画了半个煎蛋。「另外半个等下次再画。总得给人留个翻到最后一页的理由。」' },
    portrait: { challenge: '一位陌生客人盯着双人像看了很久，说画里两个人离得太近，不合构图。同伴会怎么答？', option1: '当场重画一张', option2: '递上橡皮请对方改', option3: '说纸只有这么宽', option4: '把画挪到更近的墙上', intent: '3',
        reveal: '「您说得对。可是纸只有这么宽。」客人走远以后，画板后面露出一大卷没裁过的纸，足够画满一面墙。同伴用脚尖把它往柜子底下推了推。「刚才那位要是问起来，就说是包东西用的。」' },
    cinema: { challenge: '发行方来电，说片子超了五秒，要剪掉一个没人说话的镜头。同伴会怎么处理？', option1: '剪掉自己的署名', option2: '把片头放快一点', option3: '假装没听见铃声', option4: '当成散场后的彩蛋', intent: '1',
        reveal: '剪刀咔嚓一声，片尾的导演署名落进了铁盒。「正好五秒。没人说话的那段一格也别动，那是在等人转过头来。」过了一会儿，又小声补了一句。「谁拍的不要紧，你知道就行。」' },
    awards: { challenge: '颁奖结束后，有人申请复核：规则第三条写着「获奖者必须坐得住」，可得奖的人中途站起来过。同伴会怎么判？', option1: '请获奖者再坐一次', option2: '把第三条划掉', option3: '说站着也算坐过', option4: '自己替对方坐满', intent: '4',
        reveal: '「差多少？五分钟？我来。」同伴端端正正坐到那张椅子上，两只手放在膝盖上，一动不动。第三分钟，脚尖开始打拍子。第四分钟，悄悄问了一句：「规则里没说不许聊天吧？」' },
    theatre: { challenge: '纸偶突然罢演，不肯念「那我先走了」这一句。幕布已经拉开，同伴会怎样救场？', option1: '替纸偶念完这句', option2: '把这句改成没有词', option3: '让观众投票决定', option4: '先演后面那一幕', intent: '2',
        reveal: '提词板翻了个面，露出一片空白。「那就不念。你站着就行。」纸偶果然站住了，台上安静了好一会儿，只有雪花布景在转。「你看，没有词的地方，它演得最好。」' },
};

const windowPacket = (ctx: DemoCtx): WindowPacket | undefined => {
    const packet = parseJson<WindowPacket>(grab(ctx.lastUser, /经过筛选的资料，缺项代表不知道。\n(\{[^\n]*\})\n本次任务 G\d/));
    return packet && { ...packet, events: packet.events ?? {}, uiText: packet.uiText ?? {} };
};

/** 应用没有把名字放进请求，叙述里一律写 TA。 */
const shopContext = (place: Place, packet: WindowPacket): ShopContext => ({
    place, name: 'TA', user: '你', voice: 'friend',
    humor: HUMOR[(Object.keys(HUMOR) as Array<keyof typeof HUMOR>).find(key => packet.humor?.startsWith(key)) ?? '温和'],
});
const isPlace = (value: unknown): value is Place => windowPlaces.includes(value as Place);
const under = (prefix: string, fields: object): Fields => Object.fromEntries(Object.entries(fields).map(([key, text]) => [`${prefix}.${key}`, text]));

function windowShop(place: Place, packet: WindowPacket): Fields {
    const context = shopContext(place, packet);
    return under(place, {
        ...localScene(context), ...workText(context),
        correct: '「好，是我猜错了。」原来那行字被划掉，新的一行照着你说的写。', drop: '「那就不看这个了。」展品收进柜子，窗边的小灯亮了起来。',
    });
}

/** 按已发生的事拼出一份本局进度，交给应用自己的本地文案。 */
function windowTrip(packet: WindowPacket): Trip {
    const events = Object.values(packet.events);
    const visits = events.filter(event => isPlace(event?.店) && event.物件).map((event): Visit => ({
        place: event.店, prop: event.物件, event: String(event.已发生 ?? '').replace(/。$/, ''), lead: '', result: '', choice: 'play',
    }));
    const gift = events.map(event => event?.树下).find(Boolean) ?? '';
    const beside = events.some(event => event === '柜台回来后的选择 beside');
    return {
        ...initial('demo', 'friend'), visits, gift: /^(?:空手|放了东西，不猜是什么)$/.test(gift) ? '' : gift, windowState: events.includes('已收笔') ? 'closed' : undefined,
        ...(beside ? { together: 'beside' as const } : {}),
    };
}

const WINDOW_GLASS = {
    arrival: '柜台的纸袋又回来了，里面装着刚才那两块还没吃的点心，袋口多折了一道，怕它凉。',
    exact: '「这一笔……是我的吧？」TA站在桌边看了好一会儿，本来要画的手慢慢收了回去。「我还没回来，它倒先到了。」',
    partial: '「这儿刚好停住了。要接着画吗？我先把东西放下。」', fresh: '「出门一趟，回来就有新的看。等我站远一点，从这儿看特别好。」',
    empty: '「这样也好，看得见外面。」点心放到窗台上，两只杯子的影子落在玻璃里。', closed: '「手冷了吧？热的这杯给你。」椅子往暖气那边挪了挪。',
    keep: '「就这样，挺好的。」窗外有人收起了店门口的招牌。', erase: '新的雾慢慢漫上来，遮住了一角。「没事，它在底下呢。」', beside: '「你用那边，这边归我。」两笔挨着，中间留了一条很细的缝。',
    motif: '热可可',
    idle1: '窗外一辆扫雪车慢慢开过去，留下一条发亮的路。', idle2: '「这块点心是歪的。歪的好像更好吃。」',
    idle3: '糖罐的影子在桌上挪了一小格，正好碰到杯子的影子。', idle4: '「我刚才在听暖气的声音，它好像也在哼那首歌。」',
};
/** 树下写过求助的话以后，窗边的谈话不拿寂寞开玩笑，每一条都平静地接住。 */
const CALM_TALK = '「我在听。」杯子被推到你手边。「今晚先别一个人待着，好吗？家里人、朋友，或者当地的心理援助热线，找一个能陪你说话的人。不用想好怎么开口。」';

/** 应用会整条丢掉提到「医院」「电话」的文字，求助引导里的第三句放不进来。 */
const windowCrisis = (said: string) => /[\u4e00-\u9fff]/.test(said) ? CRISIS[0] + CRISIS[1] + CRISIS[3] : CRISIS[4];

const THOUGHTS: Record<NonNullable<TalkState['thought']>, string> = { alone: '那我好像还是一个人', keep: '那我就永远不会失去你', real: '真的是你吗', holiday: '我只想和你过圣诞节' };
const INVITATIONS: Record<NonNullable<TalkState['invitation']>, string> = { yes: '愿意明天见', no: '这次拒绝明天见', unsure: '还不知道', skip: '此处没有承诺' };
const keyOf = <T extends string>(table: Record<T, string>, text = ''): T | undefined => (Object.keys(table) as T[]).find(key => text.includes(table[key]));

const WINDOW_JOBS: Record<string, (packet: WindowPacket, ctx: DemoCtx) => object | null> = {
    '1': () => {
        const trip = initial('demo', 'friend');
        const how = Object.fromEntries((['erase', 'miss', 'add', 'open'] as const).map(key => [key, openingText(trip, key).response]));
        const { slip, plan } = openingText(trip, 'open');
        return {
            ...plan, ...how, sample: slip, ...under('hook', teasers),
            ...under('fallback', {
                shop: '一列玩具火车绕着柜台跑过来，最后一节车厢里放着一张折了三折的说明书。', portrait: '画板后面伸出一只手，把一匣小道具推到你面前。「随便挑，我都认得出来。」',
                cinema: '售票亭只剩最后一张连座票，印票机吐出来一半，又舍不得似的缩了回去。', awards: '红毯被风卷成一团，两块铜镇纸跑过去，一头一个把它压平了。',
                theatre: '小剧场的幕布后面一阵忙乱，开场铃还没响，布景先倒了一块。',
            }),
        };
    },
    '2': packet => isPlace(packet.selected) ? windowShop(packet.selected, packet) : null,
    '3': packet => ({
        ...(isPlace(packet.selected) ? windowShop(packet.selected, packet) : {}),
        interlude: '回到咖啡馆，先前那架纸飞机还停在玻璃上。店员留了两张靠窗的椅子，窗缝漏风，TA把纸巾卷成一小条塞进去，风停了。点心小碟分成两边，中间放着最小的一块。「第三块谁拿？」窗外经过一辆撒盐车，等它慢吞吞地开过去，那块小的也被仔细分成了两份。',
        tree: '窗边那棵小树还空着几根矮枝。挑一件挂上去吧，高的那几根我来。', invitation: '「哈一口气，给飞机擦一条跑道吧。你先来，还是我先？」', motif: '小屋',
    }),
    '4': packet => {
        const trip = windowTrip(packet);
        const stops = Object.keys(packet.stores ?? {}).filter(isPlace);
        const quote = excerpt(trip.gift);
        const gift = isCrisisInput(trip.gift) ? windowCrisis(trip.gift) : present({ ...trip, gift: quote }).giftText;
        return {
            gift, returnGift: '一枚印着小窗的空心邮票', guess: '「我猜你这回要抢在我前面。我先把地方给你空出来。」', match: '「真来了。就等你这一下呢。」', miss: '「还以为我猜对了呢。再来一次我还得猜错。」', motif: '纸船',
            ...Object.assign({}, ...stops.map(place => under(place, {
                early: encore(shopContext(place, packet), true), swap: encore(shopContext(place, packet), false),
                same: '「刚才有那么一小会儿，我还真以为你要动了。原来看第二遍，会先看见旁边的人。」', ...PREDICTIONS[place],
            }))),
        };
    },
    '5': packet => {
        const trip = windowTrip(packet);
        const calm = isCrisisInput(trip.gift);
        const said = (state: Omit<TalkState, 'step'>) => calm ? CALM_TALK : conversationText(trip, { step: state.meaning ? 'future' : 'thought', ...state }, '', false).voice;
        return {
            ...WINDOW_GLASS,
            ...under('talk', {
                tease: said({ meaning: 'tease' }), here: said({ meaning: 'here' }), unsure: said({ meaning: 'unsure' }), forever: said({ meaning: 'forever' }),
                alone: said({ thought: 'alone' }), keep: said({ thought: 'keep' }), real: said({ thought: 'real' }), holiday: said({ thought: 'holiday' }),
            }),
        };
    },
    '6': (packet, ctx) => {
        const trip = windowTrip(packet);
        const kind = (['again', 'minute', 'tomorrow', 'exchange'] as Ending[]).find(key => ctx.lastUser.includes(WINDOW_ENDINGS[key]));
        if (!kind) return null;
        // 片尾署名必须引用本局真实发生过的事
        const refs = [Object.keys(packet.events).at(-1) ?? ''];
        const credit = (text: string) => ({ text, basis: 'event', refs });
        const credits = { credit1: credit('一直在窗台上加班的蜡烛'), credit2: credit('负责漏风的那条窗缝'), credit3: credit('把纸袋折了又折的那双手') };
        if (isCrisisInput(trip.gift)) {
            const [pv1, pv2, pv3] = ['今晚你在这里，我很高兴。', '别一个人扛着，去找一个信得过的人。', '圣诞快乐。灯给你留着。'];
            return {
                ending: `窗外的雪下得很慢。两只杯子还是热的，椅子没有推回去。${CALM_TALK}街对面的店还亮着灯，门没有关。过了一会儿，纸袋里的围巾被拿出来，搭在你的椅背上。「慢慢来。我们不赶时间。」`,
                pv1, pv2, pv3, ...credits, note: `${DEMO_MARK}今晚给一个信得过的人发句话，一句就够。`,
            };
        }
        trip.talk = { step: 'window', thought: keyOf(THOUGHTS, packet.uiText.thought), invitation: keyOf(INVITATIONS, packet.uiText.invitation) ?? 'skip' };
        const { final, note } = windowEnding({ ...trip, ending: kind }, kind);
        const [pv1, pv2, pv3] = finaleLines({ ...trip, ending: kind }, 'TA', '');
        return { ending: final, pv1, pv2, pv3, ...credits, note: DEMO_MARK + note };
    },
    '7': packet => {
        const said = packet.answer ?? '';
        if (isCrisisInput(said)) return { reply: windowCrisis(said) };
        return { reply: '「嗯，我听见了。」TA把杯子放下，想了想，没有急着接话。窗外那盏灯闪了一下，又亮稳了。「这句我不替你解释，先放在这儿。你什么时候想改，就改。」糖罐往中间推了推。「现在呢，我想问一个更要紧的。最后这块点心，你要不要？」' };
    },
};
/** 每种尾声在资料里的固定说明，各取一句。「再逛一次」有逛过店和没逛过店两种写法。 */
const WINDOW_ENDINGS: Record<Ending, string> = { again: '再逛一次', minute: '把这一笔画完。留在同一扇窗前', tomorrow: '一起走到路口。有件东西明天还能用', exchange: '各画一张明信片，交换已经完成' };

function sixthMinute(ctx: DemoCtx): string | null {
    const packet = windowPacket(ctx);
    const script = packet && WINDOW_JOBS[grab(ctx.lastUser, /\n本次任务 G(\d)\n/)]?.(packet, ctx);
    return script ? JSON.stringify(script) : null;
}

export const christmas: DemoGroup = {
    replies: {
        '第五分钟·*': fifthMinute,
        '第六分钟·*': sixthMinute,
        '圣诞约会·第*': dateChapter,
        '圣诞约会·树下回礼': dateGift,
        '圣诞约会·结局与私聊': dateFinal,
    },
    pending: [],
    skipped: {
        '圣诞邮路·*': '守夜没有新开的入口：选角后只能重温旧记录，约会里的「一起画玻璃」用本地回应，两处都不发请求',
        圣诞守夜记忆编织: '同「圣诞邮路」',
        圣诞霜窗祈愿回音: '同「圣诞邮路」',
    },
};
