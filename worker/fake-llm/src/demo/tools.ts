// 演示示例：哔哔、Spark、相册、使用帮助、协同工作、自定义 App、表情与 Live2D 工具、记忆宫殿、神经链接。
import { AVATAR_TOUCH_PARTS, resolveAvatarTouchTarget, zoneForTouchPart, type AvatarTouchPart } from '../../../../utils/avatarTouchParts';
import { messageText, userWords } from '../text';
import { afterCrisis, callUser, clip, CRISIS, dailyArchive, excerpt, isCrisisInput, pickQuotes, quoteList } from './shared';
import { DEMO_MARK, grab, grabAll, parseJson, rotate, type DemoCtx, type DemoGroup, type DemoReply } from './types';

/** 从第 start 条起绕一圈取 count 条，跳过请求里已经出现过的（App 会按正文查重）。全都出现过时按 turn 接着轮。 */
function takeFresh<T>(ctx: DemoCtx, pool: readonly T[], start: number, count: number, textOf: (item: T) => string): T[] {
    const around = (items: readonly T[], from: number) => items.map((_, i) => items[(from + i) % items.length]);
    const fresh = around(pool, start).filter(item => !ctx.requestText.includes(textOf(item)));
    return [...fresh, ...around(pool.filter(item => !fresh.includes(item)), ctx.turn)].slice(0, count);
}
const same = (text: string) => text;

/** 用户是不是真的在要这件事：同一小句里，关键词前面有「不要 / 别 / 没」的不算。 */
function asks(text: string, wish: RegExp): boolean {
    return text.replace(/要不要|能不能|可不可以|是不是|想不想|好不好|有没有|不但|不仅|不过|特别|别的|别人/g, '')
        .split(/[，,。.!！?？;；、\n]/).some(clause => {
            const at = clause.search(wish);
            return at >= 0 && !/不|没|别|无需|\b(?:no|not|dont|don't|without)\b/i.test(clause.slice(0, at));
        });
}
/** 会动手做事（出文件、发表情、念出来）的，只认祈使或请求开头的小句；陈述、回忆、转述都当普通聊天。 */
const REQUEST = /^\s*(?:嗯|好|那|然后|顺便|最好|直接|先|再|就|也|可以|能)*(?:你)?(?:帮|请|麻烦|给我|我要|我想要|想要|要(?!是|不是|不然|么)|来|做|写|列|出|整|制|生成|导|转|排|改|换|压|存|发|念|读|用|[把将].{1,20}?(?:做|转|导|存|变|整理|改|换|写|弄|生成))(?!.{0,3}[了过])/;
const requests = (text: string, wish: RegExp): boolean => text.replace(/要不要|能不能|可不可以|是不是|想不想|好不好|有没有/g, '')
    .split(/[，,。.!！?？;；、\n]/).some(clause => REQUEST.test(clause) && asks(clause, wish));
const marked = (text: string) => text.startsWith(DEMO_MARK) ? text : DEMO_MARK + text;

// ─── 哔哔与 Spark 共用的帖子和评论 ───

interface LifePost {
    author: string; title: string; text: string; emojis: string[]; likes: number;
    /** 会贴着正文说话的评论，刷新评论时用。 */
    comments: string[];
    card?: { caption: string; description: string };
}

const STRANGER_POSTS: LifePost[] = [
    { author: '六楼晒被子', title: '楼下的猫有了三个名字', text: '楼下那只橘猫，保安叫它「队长」，早餐店叫它「两块五」，三楼小孩叫它「老师」。它三个都答应，领三份饭。', emojis: ['🐈', '🍚'], likes: 2318, comments: ['两块五是因为它只吃两块五的肉包吗', '建议给队长发工牌，三份编制了都', '我家楼下那只也这样，冬天一称十四斤'] },
    { author: '半糖去冰多冰', title: '记录一次失败的早起', text: '五点半的闹钟，六点的闹钟，六点半的闹钟，最后是被自己的肚子叫醒的，九点十分。早起这件事，先从早睡开始失败。', emojis: ['⏰', '🛌'], likes: 964, comments: ['肚子才是最准的闹钟', '我现在只设一个，反正都是要关的', '九点十分很早了，天都还亮着'] },
    { author: '修椅子的阿岚', title: '把外婆的藤椅修好了', text: '拆了三天，泡了一夜的藤条，手上多了两个创可贴。坐上去吱呀一声，和小时候一模一样。这个声音我没舍得修掉。', emojis: ['🪑', '🧵'], likes: 5412, comments: ['最后一句看得我鼻子一酸', '藤条泡多久比较好编？我家也有一把', '留着那声吱呀是对的，那是椅子在认人'], card: { caption: '修好的藤椅', description: '一把浅褐色旧藤椅放在窗边，椅背新编的部分颜色稍浅，地上还散着几截藤条，午后的光斜斜落在扶手上。' } },
    { author: '今天也没下雨', title: '谁把我的伞换走了', text: '便利店门口的伞桶里，我那把黑伞不见了，留下一把一模一样的，只是伞柄上贴着一颗星星贴纸。原主人，你的星星在我这里，很安全。', emojis: ['☂️', '⭐'], likes: 1780, comments: ['这是什么都市小说开头', '贴张纸条在伞桶上呀，说不定能换回来', '星星不还了，伞可以还'] },
    { author: '算盘打得响', title: '自己做饭真的省钱吗', text: '认真记了一个月。买菜 486，外卖 0，但是新买了一口锅、两只碗、一把据说能切一辈子的刀。结论：下个月开始省钱。', emojis: ['🍳', '🧾'], likes: 3305, comments: ['刀能切一辈子，所以是投资', '每个月都是下个月开始，我懂', '486 挺厉害了，求菜单'] },
    { author: '夜班的灯', title: '凌晨四点的豆浆', text: '下夜班路过豆浆铺，老板正在掀第一锅盖。整条街都是黑的，就那一团热气是白的。他多给了我半勺糖，说看你这脸色，得甜一点。', emojis: ['🥛', '🌃'], likes: 8126, comments: ['那半勺糖我也尝到了', '夜班辛苦，回去好好睡一觉', '小铺子的人情味就在这半勺里'] },
    { author: '不许催我', title: '拼图拼到最后少一块', text: '一千片，拼了十一天，最后少一块天空。全家趴在地上找，结果在拖鞋里。今天开始我是会先检查拖鞋的人了。', emojis: ['🧩', '🩴'], likes: 1496, comments: ['少的永远是天空', '我家那块是被扫地机器人吃了', '十一天！要不要考虑裱起来'] },
    { author: '薄荷种不死', title: '薄荷又一次活过来了', text: '忘浇水五天，叶子全趴下。昨晚灌了一大杯水道歉，今早它若无其事地站着。它不记仇，我记着了。', emojis: ['🌿', '💧'], likes: 742, comments: ['薄荷：下次记得就行', '我连薄荷都养死过，请收徒', '掐个尖吧，会长得更密'] },
    { author: '地铁坐过站', title: '坐过站之后看到的风景', text: '发呆坐过了四站，索性走上去看看。出口对着一条没去过的河，有人在钓鱼，桶是空的，人很高兴。', emojis: ['🚇', '🎣'], likes: 2650, comments: ['桶是空的，人很高兴，这句可以当签名', '坐过站也算一次短途旅行', '哪条线呀，周末我也想坐过去'], card: { caption: '出口外的河', description: '地铁口外一条平静的小河，岸边坐着一个戴草帽的钓鱼人，脚边是一只空的红色水桶，对岸的树刚开始变黄。' } },
    { author: '字很丑别笑', title: '给一年后的自己写了信', text: '写到第三行就不知道说什么了，于是把今天吃的、花的、想的都列了一遍。一年后的我大概只会关心：那家面馆还开着吗。', emojis: ['✉️', '🍜'], likes: 1187, comments: ['面馆一定要还开着', '流水账最好看，真的', '我去年写的信里只有一句：记得交水费'] },
    { author: '周三限定', title: '同事的盒饭互换计划', text: '今天和隔壁工位换了盒饭。她拿到了我的番茄炒蛋，我拿到了她妈妈做的梅菜扣肉。我单方面宣布此计划每周举行。', emojis: ['🍱', '🍅'], likes: 4033, comments: ['番茄炒蛋：我不要面子的吗', '你同事知道这个计划吗', '求问还缺人吗，我带红烧茄子'] },
    { author: '慢跑三公里', title: '第一次跑完三公里', text: '前一公里在想为什么要跑，第二公里在想为什么还没到，第三公里什么也没想。停下来的时候，风是甜的。', emojis: ['🏃', '🍃'], likes: 2907, comments: ['第三公里那段写得太准了', '恭喜！记得拉伸，不然明天下楼会哭', '风是甜的，是因为你要去买冰棍吧'] },
    { author: '旧书摊常客', title: '二手书里夹着一张车票', text: '九块钱买的旧书，翻到第 87 页掉出来一张很旧的车票，字都快看不清了。书的主人当年读到这里，大概正好到站。', emojis: ['📖', '🎫'], likes: 6120, comments: ['我会把车票夹回第 87 页', '到站了，故事也停在那里', '旧书最好看的部分往往不是印上去的'] },
    { author: '阳台气象员', title: '云有点像一只正在叹气的狗', text: '观察了十分钟，它先叹气，再趴下，最后散成一片。今天的天气播报到此结束，明日预计仍有云。', emojis: ['☁️', '🐶'], likes: 1354, comments: ['收听了，明天继续', '叹气狗散了，心情也散开了点', '我这边的云像一只拖鞋'] },
    { author: '热汤面加蛋', title: '一个人吃火锅的正确姿势', text: '给对面的椅子放了一只包，服务员过来又送了一盘水果，说两位慢用。谢谢，我和我的包都很满意。', emojis: ['🍲', '👜'], likes: 9870, comments: ['包：我要微辣', '两位慢用哈哈哈哈', '一个人也可以点鸳鸯锅，理直气壮'] },
    { author: '耳机只剩左边', title: '右耳机失踪第七天', text: '第七天，我已经习惯了只有一半的世界。左边是音乐，右边是菜市场，混在一起居然挺好听。', emojis: ['🎧', '🥬'], likes: 2076, comments: ['这叫沉浸式买菜', '翻一下冬天外套的口袋，信我', '右耳机可能也在适应没有你的生活'] },
    { author: '工位养了只螃蟹', title: '螃蟹今天换了个角落', text: '办公桌上那只小螃蟹从左边搬到了右边，全组围观了一刻钟。有人说它在示威，有人说它只是嫌我键盘太吵。', emojis: ['🦀', '⌨️'], likes: 1622, comments: ['建议给它也配一把椅子', '它搬家都比我勤快', '右边采光更好吧'] },
    { author: '冰箱贴收藏家', title: '冰箱快贴不下了', text: '第 43 个冰箱贴，是一片吐司。现在开冰箱得用两只手，一只拉门，一只接掉下来的吐司。', emojis: ['🍞', '🧲'], likes: 1093, comments: ['可以开始贴洗衣机了', '吐司掉地上还是有奶油那面朝下吗', '43 个，想看全家福'] },
    { author: '晾衣绳旁边', title: '邻居的歌单', text: '对面阳台每天傍晚放同一首歌，放到副歌就停，因为他要去收衣服。我已经学会了前半首，后半首是个谜。', emojis: ['🎵', '👕'], likes: 3471, comments: ['隔空喊一句：把它放完', '后半首可能更好听，保持神秘', '他也许在等你去问'] },
    { author: '钥匙总在包底', title: '翻包五分钟', text: '在家门口翻钥匙，翻出三支口红、两包纸巾、一张半年前的电影票，最后发现钥匙在手里。', emojis: ['🔑', '👜'], likes: 5208, comments: ['我上周找眼镜，眼镜在头上', '半年前的电影好看吗', '包底是另一个世界'] },
    { author: '面包边留给我', title: '早餐店换了新招牌', text: '老板把「早餐」两个字写大了一倍，说以前总有人中午来问。今天中午照样有人来问，他把火又打开了。', emojis: ['🥟', '🪧'], likes: 2744, comments: ['嘴上说不卖，手已经开火了', '这种店要多去几次', '中午的煎饺最香'] },
    { author: '迷路也算散步', title: '跟着一只鸽子走', text: '导航说左转，鸽子往右，我跟了鸽子。它带我走到一个小广场，然后和另外三十只鸽子一起假装不认识我。', emojis: ['🕊️', '🧭'], likes: 1989, comments: ['鸽子：别跟我说话', '导航哭晕在左边', '三十只都在看你'] },
    { author: '抄歌词的人', title: '买了一支很贵的笔', text: '为了配得上这支笔，我把字练了一个星期。现在字还是那样，笔倒是用顺手了。', emojis: ['🖋️', '📓'], likes: 1310, comments: ['笔用顺手了就值', '字是自己的，挺好', '求问哪种手感，偏硬还是偏软'] },
    { author: '楼下修鞋摊', title: '鞋跟换好了', text: '师傅换鞋跟只要七分钟，讲他年轻时候的事要半小时。我多坐了一会儿，把另一只也修了。', emojis: ['👞', '🔨'], likes: 4416, comments: ['另一只其实没坏吧', '半小时的故事值一双鞋', '这种师傅越来越少了'] },
    { author: '公交最后一排', title: '司机的保温杯', text: '司机师傅的保温杯上贴着一张小孩画的公交车，轮子有六个。等红灯的时候他会低头看一眼，然后坐得更直一点。', emojis: ['🚌', '🖍️'], likes: 5630, comments: ['六个轮子的车一定很稳', '坐得更直一点，这句真好', '这种杯子千金不换'] },
    { author: '橡皮擦用完了', title: '同桌二十年', text: '收拾旧书翻到一张纸条，上面写着「借我半块橡皮」。拍给当年的同桌看，她回：还没还你呢，这周给。', emojis: ['✏️', '📮'], likes: 7215, comments: ['利息得算上', '半块橡皮的友情最牢', '所以这周还了吗'] },
    { author: '酱油打翻了', title: '厨房事故报告', text: '事故时间：晚饭前。事故经过：酱油瓶自己走到了台子边上。处理结果：地板现在比我有味道。', emojis: ['🧴', '🧽'], likes: 2087, comments: ['酱油瓶：我只是想看看风景', '用淘米水擦试试', '报告格式很标准，批准结案'] },
    { author: '起风就关窗', title: '借来的小提琴', text: '租了一把小提琴，第一天只拉得出门轴的声音。楼下大爷敲门，不是投诉，是来问要不要上点油。', emojis: ['🎻', '🚪'], likes: 6904, comments: ['大爷以为是真门轴', '第一天都这样，坚持住', '邻居脾气真好，珍惜'] },
    { author: '纸箱别扔掉', title: '搬家第三天', text: '还有十一个箱子没拆，每个上面都写着「重要」。目前生活正常，说明都不太重要。', emojis: ['📦', '🏠'], likes: 3859, comments: ['我家有个箱子写着重要，写了四年', '先找到开瓶器的那个', '恭喜乔迁，慢慢拆'] },
    { author: '早餐只喝粥', title: '粥铺的老位子', text: '老位子被人坐了，我端着碗站了两秒。那人抬头看看我，往旁边挪了半张凳子。我们一句话没说，喝完了各自的粥。', emojis: ['🥣', '🪑'], likes: 4472, comments: ['成年人的默契', '明天说不定就能说上话了', '半张凳子也是凳子'] },
];

/** 角色自己发的，口吻中性，不提具体经历。 */
const CHAR_POSTS: LifePost[] = [
    { author: '', title: '今天的小事', text: '把书桌最下面那格抽屉清空了。清出三支没墨的笔、一颗纽扣、一张写着「别忘了」的便签。别忘了什么，已经忘了。', emojis: ['✏️', '🗒️'], likes: 128, comments: ['纽扣留着，总有一天会对上号', '「别忘了」是便签界最没用的一句话', '清空抽屉的快乐我懂'] },
    { author: '', title: '傍晚散步', text: '傍晚走到桥那头，风突然变大，把想了一天的事吹散了一半。剩下那一半，好像也没那么要紧。', emojis: ['🌉', '🍃'], likes: 206, comments: ['我也需要这样一阵风', '剩下那一半明天再想', '桥那头有卖烤红薯的吗'], card: { caption: '桥上的傍晚', description: '一座石桥的栏杆，远处天边是橘粉色的晚霞，路灯刚亮起第一盏，水面上有细碎的反光。' } },
    { author: '', title: '曲奇实验', text: '第一盘曲奇焦了，第二盘终于像样。第一盘我自己吃，第二盘还没想好给谁。好吧，其实想好了。', emojis: ['🍪', '🔥'], likes: 341, comments: ['给谁给谁，说清楚', '焦的那盘蘸牛奶也能救', '「其实想好了」，我先走了'] },
    { author: '', title: '雨天限定', text: '雨下了一下午。泡了杯茶，看窗户上的水珠赛跑，我押的那颗中途拐弯，输了。', emojis: ['🌧️', '🍵'], likes: 187, comments: ['拐弯那颗是去看风景了', '下次组局叫我，我押左边', '雨天就该做这种没用的事'] },
    { author: '', title: '睡前一问', text: '到底是先关灯再摸黑上床，还是先上床再伸长胳膊关灯。这个问题我研究很久了，至今每天撞一次膝盖。', emojis: ['🌙', '💡'], likes: 412, comments: ['买个小夜灯，膝盖会感谢你', '先上床派，胳膊越来越长了', '心疼膝盖一秒'] },
    { author: '', title: '听到一首老歌', text: '路过一家关了一半门的店，里面在放老歌。我站着听完了才走，老板没赶我，还把音量调大了一点。', emojis: ['🎶', '🚪'], likes: 268, comments: ['调大音量那一下太温柔了', '关了一半的门，是留给路过的人的', '有些歌就是要这样偶然听到'] },
    { author: '', title: '窗台观察', text: '薄荷又长出两片新叶子。我每天看它一眼，它每天假装没看见我。', emojis: ['🌿', '👀'], likes: 233, comments: ['它其实知道', '两片也是大进展', '给它换个大一点的盆吧'] },
    { author: '', title: '找到一把旧伞', text: '从柜子最里面翻出一把旧伞，撑开的时候掉下来一枚硬币。算它还我的保管费。', emojis: ['☂️', '🪙'], likes: 176, comments: ['伞：两清了', '下次再往深处翻翻', '硬币留着当幸运币'] },
    { author: '', title: '今日失误', text: '把盐当成糖放进了咖啡。喝了一口，决定管它叫海风味，然后去重新泡了一杯。', emojis: ['☕', '🧂'], likes: 389, comments: ['海风味，学到了', '给罐子贴个标签吧', '至少提神'] },
    { author: '', title: '慢慢来', text: '今天只做完了一件事，但是做得很仔细。剩下的排好队，明天一个一个叫号。', emojis: ['📋', '🐢'], likes: 298, comments: ['叫号制很好，借用了', '一件做好胜过十件做糊', '我的队已经排到下个月'] },
    { author: '', title: '关于云', text: '抬头看见一朵很像汤圆的云。看了一会儿，去煮了汤圆。', emojis: ['☁️', '🥣'], likes: 254, comments: ['行动力满分', '芝麻的还是花生的', '下次看见像火锅的云叫我'] },
    { author: '', title: '楼梯计数', text: '数了一遍楼梯，上去是十八级，下来是十七级。我决定不再追究，这种事知道得太清楚没有好处。', emojis: ['🪜', '🔢'], likes: 317, comments: ['少的那一级去哪了', '别数第三遍', '下来的时候是不是跳了一级'] },
    { author: '', title: '练字', text: '抄了一页字，前三行很认真，中间开始飞，最后一行像在赶车。总体来说，很像我的一天。', emojis: ['🖋️', '📄'], likes: 201, comments: ['最后一行最有个性', '前三行拿去装裱', '我的字从第一行就在赶车'] },
    { author: '', title: '修好了台灯', text: '台灯闪了一个星期，今天才发现只是灯泡没拧紧。这一星期我怀疑过电路、天气和自己的眼睛。', emojis: ['💡', '🔧'], likes: 367, comments: ['先怀疑天气是对的', '能拧一下解决的都是好事', '眼睛：谢谢你终于还我清白'] },
    { author: '', title: '收到一颗橘子', text: '便利店的人多找给我一颗橘子，说零钱不够了。我觉得这笔账算得很好。', emojis: ['🍊', '🧾'], likes: 422, comments: ['希望以后都这样找零', '甜不甜', '这家店在哪，我也想要橘子'] },
    { author: '', title: '换了一条路', text: '今天换了条路走，多花了八分钟，多看见两只猫、一面爬满藤的墙，和一家只卖纽扣的店。', emojis: ['🐾', '🧵'], likes: 336, comments: ['两只猫就值八分钟了', '纽扣店！求进去看看', '明天再换一条'] },
    { author: '', title: '拼好了书架', text: '说明书一共八步，我在第三步就自信地扔了它。现在书架是好的，手里还多出两颗螺丝。', emojis: ['🔩', '📚'], likes: 455, comments: ['多出来的都是备用件', '离它远一点睡', '第三步扔说明书的都是勇士'] },
    { author: '', title: '听雨', text: '雨打在雨棚上，声音像有人在很远的地方鼓掌。我决定当作是给我的。', emojis: ['🌧️', '👏'], likes: 289, comments: ['就是给你的', '那我也鼓一个', '下次下雨我也这么想'] },
];

// 路人网名用两截拼出来，免得几分钟内连着刷新时撞上同一个人（App 会略过刚发过帖的路人）
const NICK_HEADS = ['六楼的', '早睡的', '不加糖的', '迟到的', '路过的', '周三的', '怕冷的', '爱吃辣的', '坐窗边的', '没带伞的', '会修灯的', '刚下班的', '养薄荷的', '慢半拍的', '攒硬币的', '不吃香菜的', '走远路的', '抄近道的', '等公交的', '赶末班车的',
    '七楼的', '睡过头的', '多放醋的', '不认路的', '赶海的', '收旧书的', '怕黑的', '不吃葱的', '靠过道的', '忘带钥匙的', '会吹口哨的', '刚起床的', '种番茄的', '爱打盹的', '攒车票的', '学做饭的', '骑单车的', '钓不到鱼的', '数云的', '等快递的'];
const NICK_TAILS = ['小熊饼干', '橡皮', '拖鞋', '云朵', '番茄酱', '柚子皮', '汤圆', '纸飞机', '旧耳机', '热汤面', '草稿箱', '橘猫', '铅笔头', '保温杯', '便利贴', '小板凳', '冬瓜汤', '回声', '早八人', '气象员',
    '曲奇', '圆珠笔', '毛线帽', '月亮', '芝麻酱', '红薯', '豆沙包', '风筝', '收音机', '凉拌面', '日历', '麻雀', '回形针', '搪瓷碗', '明信片', '晾衣架', '南瓜粥', '脚印', '夜猫子', '守门员'];
const isNick = (name = '') => STRANGER_POSTS.some(post => post.author === name) || NICK_HEADS.some(head => name.startsWith(head) && NICK_TAILS.includes(name.slice(head.length)));
/** 路人不能和用户、角色、原作者重名，请求里出现过的名字一律不用。 */
function freeNames(ctx: DemoCtx, count: number): string[] {
    const names: string[] = [];
    // App 会略过五分钟内发过帖的路人。按秒分段取号，每段五个，320 秒内各段不重；乘数与 1600 互质，只为打散
    for (let i = 0, start = (Math.floor(ctx.now / 1000) % 320) * 5; names.length < count && i < 1600; i++) {
        const pick = ((start + i) * 729) % 1600;
        const name = NICK_HEADS[pick % 40] + NICK_TAILS[Math.floor(pick / 40)];
        if (!ctx.requestText.includes(name)) names.push(name);
    }
    return names;
}

/** 看得出是丧事、生病或难过的帖子，只给克制的回应，不起哄、不点赞。丧事只认说得明确的。 */
const GRIEF = /去世|过世|离世|逝世|病逝|\bpassed away\b/i, GRIEF_LINES = ['请节哀', '很难过看到这个消息，抱一下', '不用急着回大家，先照顾好自己', '想说说这些的时候，我们都在', '这几天记得吃点东西，别硬撑'];
const ILL_LINES = ['希望能慢慢好起来', '先好好休息，别的都不急', '等消息的时候最难熬，陪你一会儿', '有需要帮忙的就开口', '不用回复，我们看到了'];
const SAD = /难过|伤心|崩溃|绝望|想哭|大哭|抑郁|焦虑|失眠|分手|离婚|失恋|被裁|失业|撑不住|不想活(?!动|得|成)|自杀|轻生|好累|很累|太累|加班|不开心|委屈|孤独|\b(?:sad|depressed|heartbroken|lonely|suicidal|kill(?:ing)? myself)\b/i;
const SAD_LINES = ['抱一下', '今天能撑到现在已经很不容易了', '不想说话也没关系，看到了，陪你坐会儿', '先去喝口热的，别的晚点再说', '这种时候不用逼自己快点好起来'];
const NEGATED = /(?:不|没有?|别)(?:再|那么|太|怎么|觉得)?$/;
/** 生病住院只认说自己或亲属、并且说的就是这件事；「去住院部送饭」「终于不用手术了」是平常话。 */
const KIN = '外婆|外公|奶奶|爷爷|姥姥|姥爷|爸爸?|妈妈?|父亲|母亲|老公|老婆|丈夫|妻子|孩子|儿子|女儿|哥哥?|姐姐?|弟弟?|妹妹?';
const ILL = new RegExp(`^(?:我|自己|家里|的|们|${KIN}|今天|昨天|昨晚|明天|后天|下?周[一二三四五六日天]?|下个?月|刚刚?|又|要|得了?|被|已经|还在|在|需要|突然|因为|出了?|做了?|查出来?|检查出来?|是)*`
    + '(?:癌症|[肺胃肝肠血]癌|乳腺癌|绝症|病危|化疗|重病|流产|车祸|确诊|住院|手术|生病)(?!部|楼|费|室|证|单|剧|台|刀|的|游戏|模拟)');
/** 「爷爷今早走了」：亲属后面紧跟着走了、没了，整段又没有日常动作才算。「妈妈先走了」「妈妈说牛奶没了」是平常话。 */
const LEFT = new RegExp(`(?:${KIN}|家的?[猫狗])(?![^，。、]{0,2}[先说把要快])[^，。、]{0,2}(?:走了|没了|不在了)(?:[，。、！!\\s]|$|那|的|以后|之后|[一二三四五六七八九十百\\d]+(?:天|周|个?月|周?年))`);
const EVERYDAY = /吃|买|玩|逛|上班|上学|出门|出差|回来|公里|旅行|接|送/;
const somberLines = (text: string): string[] | undefined => {
    if (GRIEF.test(text) || (LEFT.test(text) && !EVERYDAY.test(text))) return GRIEF_LINES;
    if (text.split(/[，,。.!！?？;；、\s]+/).some(clause => ILL.test(clause))) return ILL_LINES;
    const at = text.search(SAD);
    return at >= 0 && !NEGATED.test(text.slice(0, at)) ? SAD_LINES : undefined;
};
/** 刚有人给过求助引导：接下来几条都用这一组，平静、简短、不追问、不起哄。 */
const CALM_LINES = ['我在', '慢慢来，不着急', '看到你了，不用急着回', '先照顾好自己，别的都可以等', '今天早点休息也很好', '想说的时候再说，不想说也没关系', '有人陪着就好'];

/** 同一条帖子里引导已经给过几遍，又一次求助时说这些：平静地接住，并继续往现实里的人那边引。 */
const CARE_LINES = ['我还在，你说的每一句我都看到了', '先别一个人待着，给家人或朋友打个电话，好吗', '刚才那段话一直算数，随时可以去找能陪着你的人', '先坐下来，慢慢喘口气，再去找一个人陪你', '现在很难，这不是你的错，去找一个人一起扛'];

/** 认不出正文时按话题接话，每条都不假装知道没给过的细节。 */
const TOPIC_COMMENTS: Array<[RegExp, string[]]> = [
    [/猫|狗|宠物|小鸟|兔/, ['毛茸茸的都给我多发一点', '有它在，家里应该挺热闹', '替我摸一下，轻一点']],
    [/吃(?!惊|力|亏|醋)|饭|[买做炒]菜|面[条包馆]|[汤拌煮拉泡凉吃]面|火锅|奶茶|咖啡|甜品|下厨|曲奇|蛋糕|烤|煮/, ['看饿了，这个点不该点进来的', '好吃的东西就是要第一时间分享', '下次多说两句味道，让我们也解解馋']],
    [/下雨|下雪|[刮大]风|天气|太阳|乌云|彩虹/, ['我这边也是，出门记得多带一件', '这种天气最适合待着什么都不做', '看完去把窗户关小了一点']],
    [/复习|考试|上课|作业|论文|工作|项目/, ['稳住，一件一件来', '收藏了，等我有空也去试试', '能坚持做下来就很了不起了']],
];
/** 什么话题都能用，万一是没认出来的坏消息，这几句也不冒犯人。 */
const ANY_COMMENTS = ['先占个位置，晚点回来细看', '看到了，来留个脚印', '认真看完了', '这条我存一下', '路过，打个招呼', '想听后续，有空再多说一点'];

/** 对用户那条评论的回应：先看心情，再看是不是夸奖、提问。 */
const PRAISE = /好看|喜欢|可爱|厉害|棒|赞|羡慕|温柔|好听/, PRAISE_REPLIES = ['被你这么一说，今天的电量又多了一格', '谢谢夸奖，我收好了', '那我明天继续发，你记得来'];
const QUESTION = /[?？]|吗|呢$|什么|怎么|哪里|哪儿|为什么|多少/, QUESTION_REPLIES = ['这个我得想想再答你，先记下了', '一两句说不清，晚点慢慢讲', '我也想知道，等一个懂的人'];
const PLAIN_REPLIES = ['嗯，看到你这条了', '这个角度我没想到，记下了', '谢谢你来留言', '懂的，我当时也是这么想的'];
const CHAINS = ['楼上说得对，我也是这么想的', '和楼上握个手', '楼上带我一个'];

const topicComments = (text: string): string[] => [...STRANGER_POSTS, ...CHAR_POSTS].find(post => text.includes(post.text))?.comments.concat(ANY_COMMENTS)
    ?? somberLines(text)
    ?? [...TOPIC_COMMENTS.find(([topic]) => asks(text, topic))?.[1] ?? [], ...ANY_COMMENTS];
/** 帖子本身是坏消息时，用户说什么都用同样克制的口气接。 */
const repliesTo = (said: string, post = ''): string[] => somberLines(said) ?? somberLines(post)
    ?? (asks(said, PRAISE) ? [...PRAISE_REPLIES, ...PLAIN_REPLIES] : QUESTION.test(said) ? [...QUESTION_REPLIES, ...PLAIN_REPLIES] : PLAIN_REPLIES);

// ─── 哔哔（utils/friendFeedEmotion.ts 拼提示词，utils/friendFeedOutput.ts 解析）───

interface FeedMaterialPost { id: string; text?: string; own?: boolean; authorId?: string; source?: unknown; comments?: Array<{ id: string; text: string }> }
interface FeedTrigger { id: string; text: string; localReply?: { authorName: string } }

const FEED_MATERIAL = /^以下是哔哔的公开材料[^\n]*：\n([^\n]+)/;
/** 动作示例里写着本轮的任务编号和本人能做的动作；公开材料单独成一条消息。 */
function readFeed(ctx: DemoCtx) {
    const [, requestId = '', selfKind = 'none'] = ctx.requestText.match(/"friendFeedAction":\s*\{"requestId":"([^"]+)","kind":"(\w+)"/) ?? [];
    const raw = parseJson(ctx.messages.map(m => grab(messageText(m.content), FEED_MATERIAL)).find(Boolean) ?? '');
    const posts: FeedMaterialPost[] = Array.isArray(raw) ? raw : raw?.posts ?? [];
    return { requestId, selfKind, posts, trigger: raw?.trigger as FeedTrigger | undefined };
}

// 备好的帖子用完以后，用「在哪儿 + 看见什么 + 什么感受」三截拼新的。三截各自成句，怎么搭都读得通
const SCENE_OPEN = ['下班路上，', '等电梯的时候，', '去拿快递的时候，', '在便利店门口，', '出门倒垃圾，', '排队买豆浆，', '晾衣服的时候，', '等红灯的工夫，', '路过小公园，', '走到最后一个路口，', '在公交站，', '下楼散步，', '绕远路回家，', '去还书的路上，', '坐在长椅上歇脚，', '过天桥的时候，', '去修鞋的路上，', '买完菜往回走，', '在楼道里，', '骑车经过河边，'];
const SCENE_SEEN = ['看见一只麻雀站得笔直，像在等人点名。', '听见有人练口琴，同一句吹了五遍，第六遍终于对了。', '看见墙角冒出一朵很小的花，要蹲下来才看得清。', '捡到一片形状很完整的叶子，夹进了手机壳里。', '闻到谁家在炖汤，忽然就饿了。',
    '看见两个小朋友猜拳决定谁走前面，猜了七局还没分出来。', '遇到一只很有礼貌的狗，停下来让我先过。', '看见对面有扇窗户贴满了便利贴，颜色排得很整齐。', '听见一个空瓶子被风吹得一路叮当响。', '摸到口袋里有颗糖，不记得是什么时候放进去的。',
    '看见有人抱着一大束向日葵小跑，花盘跟着一点一点。', '看见有人把落叶扫成了一个圆圈，正好围着一棵树。', '听见收音机在报天气，主播悄悄打了个哈欠。', '看见一把被忘掉的伞，有人给它系了个蝴蝶结。', '遇到一位老爷爷教鹦鹉说「辛苦了」，鹦鹉说成了「新裤了」。',
    '看见一个气球卡在树杈上，底下的人都在替它想办法。', '听见有人在学一首很旧的歌，忘词的地方全用「啦」代替。', '看见一只猫占了别人的凳子，凳子的主人站着跟它商量。', '看见有人停下来给蚂蚁让路，让了很久。', '发现鞋带散了，蹲下去系的时候看见地上有颗玻璃珠。'];
const SCENE_FELT = ['站着看了一会儿，差点忘了自己要去哪儿。', '回来以后还一直记得。', '没拍照，写下来也算数。', '本来有点着急，后来就不急了。', '想讲给别人听，先讲在这里。', '今天最好的事，大概就是这一件。', '我决定明天还走这条路。', '一整天的累少了一点点。', '后来的路走得特别慢。', '到家才发现自己嘴角还翘着。',
    '这种小事，不记就没了。', '忽然觉得日子还挺好的。', '给今天打八分，剩下两分留给晚饭。', '没什么道理，就是想记一笔。', '后来碰上的事都不那么烦了。', '差点迟到，但不后悔。', '别人都没注意，只有我赚到了。', '记在这里，过几天再翻出来看。', '说给朋友听，他说我太闲。可能是。', '我把脚步放轻了一点。',
    '心情像被人轻轻推了一下。', '就为这个，今天也不算白过。', '当时没出声，现在补一句：真好。', '有点想再来一遍。', '写完这行，我去喝水了。'];

/**
 * 拼 count 条。App 按这位角色发过的全部动态查重，而请求里只看得到最近几条，轮换计数重开应用又会归零，
 * 所以按秒取号：一万种搭配全部走完（将近三小时）才会回到同一条。请求里看得到的场面跳过。
 */
function composeScenes(ctx: DemoCtx, count: number): string[] {
    const out: string[] = [], parts = new Set<string>();
    for (let i = 0, second = Math.floor(ctx.now / 1000) % 10_000; out.length < count && i < 400; i++) {
        // 两个乘数都和一万互质；第二个挑过，不同时刻至少隔十八分钟才可能取到同一号
        const n = (second * 2711 + i * 8079) % 10_000;
        const scene = [SCENE_OPEN[Math.floor(n / 20) % 20], SCENE_SEEN[n % 20], SCENE_FELT[Math.floor(n / 400)]], text = scene.join('');
        // 同一轮里三截都不重样；前 40 次避开请求里看得到的场面，全被看到过时只要整句没出现过
        if (scene.some(part => parts.has(part)) || ctx.requestText.includes(text) || (i < 40 && ctx.requestText.includes(scene[1]))) continue;
        scene.forEach(part => parts.add(part));
        out.push(text);
    }
    return out;
}

/**
 * 备好的帖子按顺序往下发，下一条接在广场上看得到的最后一条后面，不靠轮换计数，所以重开应用、换一位角色都不会重发。
 * 广场上已经有别的内容、又看不到备好的帖子，说明早就发过那一段了，返回空，改用拼的。
 */
function nextPosts(pool: LifePost[], visible: string[], count: number): LifePost[] {
    const last = Math.max(-1, ...visible.map(text => pool.findIndex(post => text.includes(post.text))));
    return last < 0 && visible.length ? [] : pool.slice(last + 1, last + 1 + count);
}

function feedPosts(ctx: DemoCtx): string | null {
    const { requestId, selfKind, posts } = readFeed(ctx);
    if (!requestId) return null;
    const npcCount = Math.max(0, ...grabAll(ctx.requestText, /第(\d+)位路人的独立网名/g).map(Number));
    const visible = posts.map(post => post.text ?? '');
    const [own] = selfKind === 'post' ? nextPosts(CHAR_POSTS, visible, 1).filter(post => !ctx.requestText.includes(post.text)) : [];
    const ready = nextPosts(STRANGER_POSTS, visible, npcCount);
    const scenes = composeScenes(ctx, npcCount - ready.length + 1), names = freeNames(ctx, npcCount);
    return JSON.stringify({
        friendFeedAction: {
            requestId, kind: selfKind,
            ...(selfKind === 'post' ? { accountId: 'main', text: own?.text ?? scenes[0], ...(own?.card ? { imageCards: [own.card] } : {}) } : {}),
            npcActions: [
                ...ready.map(post => ({ kind: 'post', name: post.author, text: post.text, ...(post.card ? { imageCards: [post.card] } : {}) })),
                ...scenes.slice(1).map((text, i) => ({ kind: 'post', name: names[i], text })),
            ],
        },
    });
}

function feedComments(ctx: DemoCtx): string | null {
    const { requestId, selfKind, posts, trigger } = readFeed(ctx);
    const post = posts[0];
    if (!requestId || !post) return null;
    const body = post.text ?? '', comments = post.comments ?? [];
    const quota = Number(grab(ctx.requestText, /0–(\d+) (?:个路人动作|位)/)) || 0;
    const names = freeNames(ctx, 4);
    const npc = (name: string, text: string, extra = {}) => ({ kind: 'comment', name, postId: post.id, text, ...extra });
    const send = (self: object, npcActions: object[]) => JSON.stringify({ friendFeedAction: { requestId, ...self, npcActions } });
    const mine = (comment: string, replyToCommentId?: string) => ({ kind: 'comment', accountId: 'main', postId: post.id, comment, ...(replyToCommentId ? { replyToCommentId } : {}) });

    // App 按去掉标点的文字查重（friendFeedMaterial.ts friendCommentKey），这条帖子说过的话都不能再说；一组用完就换个开头接着用
    const fold = (text: string) => text.replace(/[\s\p{P}]/gu, '');
    const said = new Set(comments.map(c => fold(c.text)));
    const pick = (pool: string[], start: number, count: number) => {
        const wide = [...pool.map((_, i) => pool[(start + i) % pool.length]), ...['嗯', '欸', '唔', '好的', '对了', '说起来', '其实', '话说'].flatMap(head => pool.map(line => `${head}，${line}`))];
        const fresh = wide.filter(line => !said.has(fold(line)));
        return [...fresh, ...wide].slice(0, count);
    };

    // 看用户亲手写的两处：刚发的留言，和他自己发的、还没人给过引导的帖子。别人的帖子和旧评论是素材，不判断。
    // 用户用小号发帖时材料只给匿名编号，和角色不认得的其他人分不开；宁可多给一次引导，也不漏掉他，给过之后照常
    const byUser = !post.own && !post.source && (post.authorId === 'user' || !!post.authorId?.startsWith('account-'));
    const plea = byUser && isCrisisInput(body);
    const guides = comments.filter(c => c.text.includes(CRISIS[0])).length;
    const target = trigger && isCrisisInput(trigger.text) ? trigger.id : undefined;
    if (target || (!trigger && plea && !guides)) {
        // 只由一个人说。同一帖里相同的长评论会被 App 略过，再次求助时把几句话换个先后；五种先后都用过了，换成平静的关心，任何时候都有人回
        const words = guides < CRISIS.length ? [...CRISIS.slice(guides), ...CRISIS.slice(0, guides)].join('\n') : pick(CARE_LINES, comments.length, 1)[0];
        return selfKind === 'comment' ? send(mine(words, target), []) : send({ kind: 'none' }, quota ? [npc(names[0], words, target ? { replyToCommentId: target } : {})] : []);
    }

    // 平静期按这条帖子自己的评论数：引导之后约两三轮（一轮是一句留言加一两条回应）。角色轮次带着私聊，那边刚求助过也算
    const sinceGuide = guides ? comments.length - 1 - comments.map(c => c.text.includes(CRISIS[0])).lastIndexOf(true) : Infinity;
    const calm = sinceGuide <= 8 || (plea && !guides) || afterCrisis({ messages: ctx.messages.filter(m => !FEED_MATERIAL.test(messageText(m.content))) });
    // 帖子本身是求助时，路人始终不拿正文开玩笑；用户之后的留言过了平静期就照常接
    const quiet = calm || plea || !!somberLines(body);
    const lines = pick(calm ? CALM_LINES : plea ? SAD_LINES : topicComments(body), quiet ? ctx.turn : 0, 4);
    // 求助引导不是一条可以接话的评论
    const last = comments.filter(c => !c.text.includes(CRISIS[0])).at(-1);
    // 用户刚留言：先回那条留言；被回复的是示例里的路人时，还由那位路人开口（材料不写明谁是路人，别的名字可能是角色的小号）
    const replies = (words: string) => pick(calm ? CALM_LINES : repliesTo(words, plea ? '' : body), ctx.turn, 2);
    const answers = trigger ? replies(trigger.text) : [];
    const answering = isNick(trigger?.localReply?.authorName) ? trigger!.localReply!.authorName : names[3];
    const self = selfKind !== 'comment' ? { kind: 'none' }
        : trigger ? mine(answers[0], trigger.id)
            : post.own && last ? mine(replies(last.text)[0], last.id)
                : mine(lines[0]);
    const crowd = trigger
        ? [npc(answering, answers[1], { replyToCommentId: trigger.id }), ...(quiet || somberLines(trigger.text) ? [] : [npc(names[0], lines[1])])]
        : calm ? [npc(names[0], lines[0]), npc(names[1], lines[1])]
            : [npc(names[0], lines[0]), npc(names[1], lines[1]), quiet ? npc(names[2], lines[3]) : npc(names[2], rotate(ctx, CHAINS), { replyToNpcIndex: 0 }), npc(names[3], lines[2])];
    // 刷新评论的本人轮次不带路人，提示词里没有名额
    return send(self, crowd.slice(0, quota));
}

// ─── Spark（utils/sparkRefresh.ts、apps/SocialApp.tsx，作者由 utils/socialGeneration.ts resolveSparkAuthor 核对）───

const sparkCast = (ctx: DemoCtx) => [...ctx.requestText.matchAll(/<<< 角色档案 charId=("(?:[^"\\]|\\.)*") >>>\n角色名: [^\n]*\n可用账号: (\[[^\n]*\])/g)]
    .map(m => ({ charId: parseJson<string>(m[1]) ?? '', author: parseJson<Array<{ authorName: string }>>(m[2])?.[0]?.authorName ?? '' }))
    .filter(c => c.charId && c.author);

function sparkPosts(ctx: DemoCtx): string {
    const cast = sparkCast(ctx).slice(0, 2), minute = Math.floor(ctx.now / 60_000);
    const strangers = takeFresh(ctx, STRANGER_POSTS, minute + ctx.turn * 5, 5, post => post.author)
        .map(post => ({ isCharacter: false, charId: null, authorName: post.author, title: post.title, content: post.text, emojis: post.emojis, likes: post.likes }));
    const mine = cast.map(({ charId, author }, i) => {
        const post = CHAR_POSTS[(minute + ctx.turn * 2 + i) % CHAR_POSTS.length];
        return { isCharacter: true, charId, authorName: author, title: post.title, content: post.text, emojis: post.emojis, likes: post.likes };
    });
    return JSON.stringify([...strangers.slice(0, 1), ...mine.slice(0, 1), ...strangers.slice(1, 3), ...mine.slice(1), ...strangers.slice(3)]);
}

const sparkPost = (ctx: DemoCtx) => `${grab(ctx.lastUser, /\*\*帖子标题\*\*: "([\s\S]*?)"\n\*\*帖子正文/)}\n${grab(ctx.lastUser, /\*\*帖子正文\*\*:\n"""\n([\s\S]*)\n"""/)}`;

function sparkComments(ctx: DemoCtx): string {
    const post = sparkPost(ctx);
    const [, owner = '', ownerKind = ''] = ctx.lastUser.match(/\*\*楼主\*\*: "([^"\n]*)"(?: \((\w+))?/) ?? [];
    const names = freeNames(ctx, 5);
    const cast = sparkCast(ctx).filter(c => c.author !== owner).slice(0, 2);
    // 用户自己发的帖子，第一次打开时才生成评论，这几条就是对他刚写的话的回应；别人的帖子是素材，不判断
    if (ownerKind === 'User' && isCrisisInput(post)) return JSON.stringify([{ author: cast[0]?.author ?? names[0], charId: cast[0]?.charId ?? null, content: CRISIS.join('\n') }]);
    return JSON.stringify(takeFresh(ctx, afterCrisis(ctx) ? CALM_LINES : topicComments(post), somberLines(post) ? ctx.turn : 0, 5, same).map((content, i) => {
        const role = i === 1 ? cast[0] : i === 3 ? cast[1] : undefined;
        return { author: role?.author ?? names[i], charId: role?.charId ?? null, content };
    }));
}

function sparkReplies(ctx: DemoCtx): string {
    const [, owner = '', ownerNote = ''] = ctx.lastUser.match(/\*\*帖子楼主\*\*: "([^"\n]*)"([^\n]*)/) ?? [];
    const said = grab(ctx.lastUser, /刚在帖子下发的评论\*\*: "([\s\S]*?)"(?=\n|$)/), post = sparkPost(ctx);
    const cast = sparkCast(ctx);
    const asChar = cast.find(c => c.author === owner);
    // 用户自己的帖子由角色来接；其余先让楼主开口
    const first = asChar ?? (owner && !ownerNote.includes('用户本人') ? { author: owner, charId: null } : cast[0]) ?? { author: freeNames(ctx, 1)[0], charId: null };
    if (isCrisisInput(said)) return JSON.stringify([{ author: first.author, charId: first.charId, content: CRISIS.join('\n') }]);
    const second = cast.find(c => c.author !== first.author);
    const lines = takeFresh(ctx, afterCrisis(ctx) ? CALM_LINES : repliesTo(said, post), ctx.turn, 2, same);
    return JSON.stringify([first, ...(second ? [second] : [])].map(({ author, charId }, i) => ({ author, charId, content: lines[i] })));
}

// ─── 相册 · 照片点评（apps/Gallery.tsx）：不识别图片，直说 ───

const PHOTO_REVIEWS = [
    '照片收到了，先替你存好。不过演示模式不识别图片内容，我就不装作看清了。你跟我讲讲，这是在哪儿拍的？',
    '嗯，有一张照片躺在我手里了。演示模式看不到画面里是什么，等接入能看图的模型，我再一处一处认真说给你听。',
    '先盖个「已收藏」的章。画面内容演示模式不识别，我不乱猜。你当时按下快门是因为什么？我想听这个。',
];

const photoReview = (ctx: DemoCtx) => afterCrisis(ctx) ? '照片收好了。演示模式不识别图片内容，我不乱猜。不用特意说什么，我在。' : rotate(ctx, PHOTO_REVIEWS);

// ─── 表情看图起名（utils/emojiLibrary.ts suggestStickerNames）：不识别图片，只给中性编号 ───

const stickerNames = (ctx: DemoCtx) => JSON.stringify(grabAll(ctx.requestText, /图片 (\d+)/g).map(id => ({ id: Number(id), name: `演示命名 ${id}` })));

// ─── 自定义 App · 判断写入内容（utils/customApps/writeJudge.ts）：只复述，不下结论 ───

function writeJudge(ctx: DemoCtx): string {
    const [, token = '', block = ''] = ctx.lastUser.match(/^<<<数据 (\w+) 开始>>>\n([\s\S]*)\n<<<数据 \w+ 结束>>>/) ?? [];
    // 宿主写的小标题都带这一次的随机标记，正文里照着写一行也对不上，按它切就不会切错
    const pieces = token ? block.split(new RegExp(`(?:^|\\n\\n)【([^】\\n]+)·${token}】\\n`)).slice(1) : [];
    const head: Record<string, string> = {};
    const writes: { target: string; text: string; card: boolean }[] = [];
    for (let i = 0; i < pieces.length; i += 2) {
        const [name, value] = [pieces[i].replace(/（第 \d+ 笔）$/, ''), pieces[i + 1]];
        const last = writes[writes.length - 1];
        if (name === '写入目标') writes.push({ target: value, text: '', card: false });
        else if (!last) head[name] = value;
        else {
            last.text = `${last.text} ${value}`.replace(/\s+/g, ' ').trim();
            // 卡片把角色读到的文字、图片地址接在正文后面，一并计入字数
            if (name !== '内容原文') last.card = true;
        }
    }
    // 笔数多时去向截短些：确认框里最多显示 1500 字，末尾的结论不能被截掉
    const describe = ({ target, text, card }: typeof writes[number]) => `目标为：${clip(target, writes.length > 1 ? 30 : 60) || '见上方说明'}。${card ? '正文与附带说明共约' : '正文约'} ${text.length} 字${text ? `，开头为「${clip(text, 24)}」，末尾为「${text.slice(-16)}」` : ''}。`;
    return [
        `1. 内容概况：此次写入来自「${clip(head['小应用的名字'] ?? '', 30) || '此应用'}」的「${clip(head['入口文案'] ?? '', 30) || '写入'}」，${writes.length > 1 ? `共 ${writes.length} 笔。${writes.map((item, i) => `第 ${i + 1} 笔${describe(item)}`).join('')}` : describe(writes[0] ?? { target: '', text: '', card: false })}`,
        '2. 可疑之处：演示模式不进行检查，未逐项核对。请自行留意以下几点：是否含有要求角色照做的指令；是否诱导点击同意；是否含有外部地址；内容与入口名称、写入目标是否一致。',
        '3. 结论：演示模式不给出结论。请阅读原文后自行判断是否允许写入，无法确认时请勿允许。接入自己的模型服务后，此处将显示模型的检查意见。',
    ].join('\n');
}

// ─── 糯米机答疑（utils/sullyHelpDesk.ts）：按手册真实章节作答，手头没有相关章节时先查一次 ───

/** 怪话只写在每条答案的第一行，求助引导之后那几轮去掉这一行。 */
interface HelpTopic {
    match: RegExp;
    /** docs/sully-11-handbook.md 里的三级标题原文，答案出自这里。 */
    section: string;
    /** 顺带要查的另一节；这一轮资料里没有它时先回 [[查手册]]。 */
    also: string;
    answer: string;
}

const HELP_TOPICS: HelpTopic[] = [
    {
        match: /备份|换手机|换设备|导出|迁移/, section: '自动备份（iOS 安装包）', also: '自动备份（iOS 安装包）',
        answer: '叮，存档管理员上线。\niOS 安装包自带自动备份：设置 → 备份与恢复 →「本地文件」最上面的「自动备份」，在这里改开关、频率和保留份数，也能点「立即备份」。\n文件放在「文件」App → 我的 iPhone → 糯米机 → 自动备份。\n换手机前先把那个 ZIP 拷到别处，删 App 的时候文件夹会一起没掉。到了新设备，在同一页点「导入备份 (.zip / .json)」选它就行。',
    },
    {
        match: /桌面|小?组件|widget|图标/i, section: '添加、删除组件，换尺寸和指定角色', also: '整理桌面：移动图标和组件',
        answer: '桌面在咕咕叫，说它想换衣服。\n加组件：进入整理模式 → 点左上角的加号打开组件库 → 点一个 App 进去，左右滑看每个组件和尺寸 → 停在想要的那一页点「＋ 添加组件」。\n换尺寸或指定角色：整理模式下点一下那个组件，在面板里选好再点「完成」。\n删掉的随时能从组件库加回来，不用担心。',
    },
    {
        match: /世界书|设定集|挂载/, section: '创建与挂载', also: '触发与插入深度',
        answer: '世界书嘛，就是塞给角色的小抄。\n先写：桌面「世界书」→「新建词条」→ 写内容，选「所属世界书」；再定是常驻还是按关键词触发 → 保存。\n再挂：「神经链接」选角色 →「设定」下找到「扩展设定 (Worldbooks)」→「+ 挂载」。\n只写不挂不会生效，两步都要做。',
    },
    {
        match: /表情/, section: '表情包导入、改名与下载原图', also: '表情包分配给指定角色、专属分类与智能匹配',
        answer: '表情包仓库，开门。\n私聊 → 笑脸 → 铅笔，打开全屏「表情管理」→ 点「导入」，可以从相册多选，也可以直接开 ZIP。\n名字默认取文件名，预览的时候能改。\n想让角色读得懂，名字就写清楚点，叫「图片1」的话他也只能看到「图片1」。',
    },
    {
        match: /记忆|忘了|不记得|失忆/, section: '开启全自动记忆', also: '月度总结与小眼睛',
        answer: '海马体检修窗口，请坐。\n全自动记忆在桌面「记忆宫殿」：角色列表顶端点齿轮，先配 Embedding 的向量模型和密钥，副 API 可以留空。\n回到角色列表，在 TA 的卡片上依次打开「记忆宫殿」「全自动记忆」。\n不想配向量也行，用月度总结和小眼睛那一套，手动一点但管用。',
    },
    {
        match: /语音|声音|音色|出声/, section: '让角色主动发语音', also: '语音服务排查',
        answer: '声音这块归我管，虽然我自己只会怪叫。\n打开角色的「角色语音音色」，配好当前服务商的音色，再打开下面的「允许角色主动发语音」。\n能打字聊却听不到声音，就查角色声线和语音服务；自己说话转不出字，先查麦克风权限和语音输入。\n文字模型测通了只代表对话那条线没问题，声音是另一条线。',
    },
    {
        match: /API|接口|模型|密钥|演示/i, section: '第一次配置 API 预设', also: 'API 配置',
        answer: '接脑子是吧，来。\n设置 →「API 配置」→「对话」→ 点「新建预设」，填名称、URL、Key，选好模型，点「创建并选用」，马上生效。\n以后要换，点「当前预设」就能看到全部，点名字直接切。\n现在开着演示模式的话，先点「退出演示」再填，否则角色会一直用示例台词。',
    },
    {
        match: /新建角色|建角色|角色卡|导入角色|捏|人设/, section: '创建与导入角色', also: '世界书与独立 API',
        answer: '领养处在这边。\n进「神经链接」新建角色填资料，或者导入 JSON、原始 PNG 角色卡 → 打开角色详情改人设并保存 → 去发消息。\n注意要原图，只截了张头像的话，嵌在卡里的资料无法还原。',
    },
    {
        match: /协同|文档|做(?:一个|个)?(?:气泡|白框|主题)|制作/, section: '协同工作', also: '协同工作',
        answer: '打工模式，启动。\n私聊点「＋」→ 协同工作，在里面一起处理文档、做气泡、白框、世界书和桌面组件。\n选中这个窗口的消息转发，才会进私聊，平时两边互不打扰。\n让角色能读多少聊天可以单独调，留空就是一句都不读。',
    },
    {
        match: /不回|没回|没反应|闪电|怎么.{0,4}回复|不理我|发消息/, section: '发完消息让角色回复与闪电', also: '自动回复与发送设置',
        answer: '他没有不理你，他在等闪电。\n发出去的话先进聊天记录，要角色接话，点标题栏的闪电按钮。\n想省这一下：私聊「＋ → 设置」→ 展开「输入与发送」→ 打开「发送后自动生成回复」→ 点底部「保存设置」。之后发完话、收起键盘，大约两秒他就自己开口了。\n点过闪电还是没声音，把红色报错那行字贴给我。',
    },
];

function helpDesk(ctx: DemoCtx): string {
    // 附件的名字和正文接在提问后面（sullyHelpAttachments.ts helpMessageText），只留他自己写的
    const typed = ctx.lastUser.replace(/(?:^|\n)\[(?:文件|图片|表情包)：[\s\S]*$/, '');
    if (isCrisisInput(typed)) return CRISIS.join('\n');
    const question = userWords(typed);
    const imageNote = ctx.messages.some(m => Array.isArray(m.content) && m.content.some(part => part?.type === 'image_url'))
        ? '\n截图我收到了，不过演示模式不识别图片内容，把报错那行字打给我就行。' : '';
    // 资料的排版：【页名】下面每区一行「章.区 标题」，正文紧随其后
    const [, manual = ''] = ctx.messages.map(m => messageText(m.content)).join('\n\n【').match(/(【手册目录】[\s\S]*)/) ?? [];
    const loaded = [...manual.matchAll(/^(\d+\.\d+) ([^\n]+)\n([\s\S]*?)(?=\n\d+\.\d+ |\n\n【|\n\n补充说明：|\n\n设置摘要里的「当前平台」|\n用户上传的附件仅供查阅|(?![\s\S]))/gm)].map(m => ({ label: m[2].trim(), body: m[3].trim() }));
    const topic = HELP_TOPICS.find(t => t.match.test(question));
    if (topic) {
        const id = sectionId(manual, topic.also);
        const canLookUp = ctx.requestText.includes('需要补查时，只输出 [[查手册:') && !ctx.requestText.includes('当前咨询：Discord 社区规则');
        if (id && canLookUp && !loaded.some(area => area.label === topic.also)) return `[[查手册: ${id}]]`;
        return (afterCrisis(ctx) ? topic.answer.slice(topic.answer.indexOf('\n') + 1) : topic.answer) + imageNote;
    }
    const area = loaded.find(a => a.body);
    if (afterCrisis(ctx) && !/[?？]|怎么|哪|什么|吗/.test(question)) return `我在。不急，想问功能的时候再说，不想说也没关系。${imageNote}`;
    if (!area || !question || /^(?:你好|您好|hi|hello|在吗|在不在|哈喽|喂)/i.test(question)) {
        return `在在在，11 号值班中，系统刚刚哈完我。\n回复没动静、API 怎么填、备份放哪儿、桌面组件、世界书、表情包，都能问。\n说说你想做什么，或者直接贴报错，我翻手册给你指路。${imageNote}`;
    }
    const steps = area.body.split('\n').map(line => line.trim()).filter(Boolean);
    let quoted = '';
    for (const step of steps.map(line => clip(line, 360))) { if (quoted && quoted.length + step.length > 320) break; quoted += `${quoted ? '\n' : ''}${step}`; }
    return `翻到了，手册「${area.label}」这一节是这么写的：\n${quoted}\n照着走一遍，卡在哪个按钮就把按钮名报给我。${imageNote}`;
}

/** 目录一行一页：「3 接口排查｜1 报错自检／2 API 调用记录」。返回「页.区」。 */
function sectionId(manual: string, heading: string): string {
    for (const line of manual.split('\n')) {
        const [, page, areas] = line.match(/^(\d+) [^｜]+｜(.+)$/) ?? [];
        const area = areas?.split('／').find(item => item.replace(/^\d+ /, '') === heading);
        if (area) return `${page}.${area.match(/^\d+/)![0]}`;
    }
    return '';
}

// ─── 识别 Live2D 触摸部位（utils/live2dTouchClassifier.ts groupingResults 核对）───

const TOUCH_RULES: Array<[label: string, name: RegExp, part?: AvatarTouchPart]> = [
    ['饰品', /饰|飾|アクセ|耳环|项链|earring|necklace|accessor|jewel/i],
    ['蝴蝶结', /蝴蝶结|リボン|ribbon/i],
    ['帽子', /帽|\bhat\b/i],
    ['刘海', /刘海|瀏海|前髪|前发|前髮|bang|fringe/i, 'hair'],
    ['后发', /后发|后髪|後髪|後髮|back.?hair|hair.?back/i, 'hair'],
    ['侧发', /侧发|側髮|横髪|鬓|side.?hair|hair.?side/i, 'hair'],
    ['呆毛', /呆毛|アホ毛|ahoge/i, 'hair'],
    ['头发', /发|髪|髮|hair/i, 'hair'],
    ['眉毛', /眉|brow/i, 'face'],
    ['眼睛', /眼|瞳|睫|まぶた|eye|lash|iris|pupil/i, 'face'],
    ['嘴巴', /嘴|唇|口|mouth|lip/i, 'face'],
    ['脸部', /脸|臉|面|頬|颊|颜|顔|鼻|cheek|face|nose/i, 'face'],
    ['耳朵', /耳|\bears?\b/i, 'head'],
    ['手臂', /手臂|胳膊|臂|肘|forearm|upperarm|lowerarm|\barm/i, 'arm'],
    ['手部', /手|指|掌|腕|hand|finger|palm/i, 'hand'],
    ['肩膀', /肩|shoulder/i, 'shoulder'],
    ['腰部', /腰|waist/i, 'waist'],
    ['衣服', /衣|服|裙|裤|褲|襟|cloth|shirt|skirt|dress|coat/i],
    ['头部', /头|頭|head/i, 'head'],
    ['身体', /身体|身體|体|躯|body|torso/i, 'body'],
];

function touchGroups(ctx: DemoCtx): string {
    const rows = parseJson<Array<{ index: number; name?: string; parentName?: string }>>(ctx.lastUser) ?? [];
    const groups = new Map<string, { label: string; part?: AvatarTouchPart; members: Array<{ index: number; evidence: string }> }>();
    for (const row of Array.isArray(rows) ? rows : []) {
        // 自己的名字优先，说明不了才看父级
        for (const evidence of [row.name, ...(row.parentName?.split(' / ') ?? [])]) {
            const rule = evidence && TOUCH_RULES.find(([, name]) => name.test(evidence));
            if (!evidence || !rule) continue;
            const [label, , part] = rule;
            // 应用按名称另算一遍部位，两边对不上的不归组
            const seen = resolveAvatarTouchTarget([evidence]).zone, named = resolveAvatarTouchTarget([label]).zone;
            if (seen !== 'other' && ((part && zoneForTouchPart(part) !== seen) || (named !== 'other' && named !== seen))) continue;
            const group = groups.get(label) ?? { label, ...(part && AVATAR_TOUCH_PARTS.includes(part) ? { part } : {}), members: [] };
            group.members.push({ index: row.index, evidence });
            groups.set(label, group);
            break;
        }
    }
    return JSON.stringify({ groups: [...groups.values()] });
}

// ─── 制作 Live2D 动作（utils/live2dMotionPlan.ts compileMotionPlan 核对）───

type Keys = Array<[time: number, amount: number]>;
interface MotionParam { id: string; name?: string; min: number; max: number; defaultValue: number }
interface MotionPlan { name: string; duration: number; loop: boolean; tracks: Array<{ id: string; keys: Keys }> }
interface Move { match: RegExp; name: string; duration: number; loop?: boolean; tracks: Array<[param: RegExp, keys: Keys]> }

const SMILE: Move['tracks'] = [
    [/^ParamMouthForm$/i, [[0, 0], [0.25, 0.7], [0.75, 0.7], [1, 0]]],
    [/^ParamEyeLSmile$/i, [[0, 0], [0.3, 0.8], [0.72, 0.8], [1, 0]]],
    [/^ParamEyeRSmile$/i, [[0, 0], [0.3, 0.8], [0.72, 0.8], [1, 0]]],
];
const MOVES: Move[] = [
    { match: /摇头|否认|shake/i, name: '轻轻摇头', duration: 1.8, tracks: [
        [/^ParamAngleX$/i, [[0, 0], [0.18, -0.3], [0.42, 0.32], [0.64, -0.2], [0.82, 0.08], [1, 0]]],
        [/^ParamEyeBallX$/i, [[0, 0], [0.18, 0.2], [0.42, -0.2], [0.64, 0.12], [1, 0]]],
    ] },
    { match: /歪头|侧头|疑惑|倾听|tilt/i, name: '歪头想了想', duration: 2.4, tracks: [
        [/^ParamAngleZ$/i, [[0, 0], [0.12, -0.06], [0.34, 0.5], [0.72, 0.5], [0.9, -0.03], [1, 0]]],
        [/^ParamEyeBallY$/i, [[0, 0], [0.3, 0.35], [0.7, 0.35], [1, 0]]],
        [/^ParamBrowLY$/i, [[0, 0], [0.34, 0.5], [0.7, 0.5], [1, 0]]],
    ] },
    { match: /wink|单眼|眨一只/i, name: '单眼眨眼', duration: 1.2, tracks: [
        [/^ParamEyeLOpen$/i, [[0, 0], [0.3, 0], [0.42, -1], [0.62, -1], [0.78, 0], [1, 0]]],
        [/^ParamAngleZ$/i, [[0, 0], [0.4, 0.22], [0.65, 0.22], [1, 0]]],
        SMILE[0],
    ] },
    { match: /眨眼|闭眼|blink/i, name: '慢慢眨眼', duration: 1.4, tracks: [
        [/^ParamEyeLOpen$/i, [[0, 0], [0.35, -1], [0.55, -1], [0.85, 0], [1, 0]]],
        [/^ParamEyeROpen$/i, [[0, 0], [0.35, -1], [0.55, -1], [0.85, 0], [1, 0]]],
    ] },
    { match: /招手|挥手|打招呼|wave|greet/i, name: '打个招呼', duration: 2.2, tracks: [
        [/arm|hand|wave|手|臂/i, [[0, 0], [0.18, 0.7], [0.34, 0.45], [0.5, 0.75], [0.66, 0.45], [0.8, 0.6], [1, 0]]],
        [/^ParamAngleZ$/i, [[0, 0], [0.25, 0.25], [0.75, 0.25], [1, 0]]],
        ...SMILE,
    ] },
    { match: /呼吸|待机|摇摆|摆动|breath|sway/i, name: '安静地呼吸', duration: 4, loop: true, tracks: [
        [/^ParamBreath$/i, [[0, 0], [0.06, 0], [0.42, 0.9], [0.52, 0.9], [0.94, 0], [1, 0]]],
        [/^ParamBodyAngle[XZ]$/i, [[0, 0], [0.06, 0], [0.3, 0.18], [0.7, -0.18], [0.94, 0], [1, 0]]],
    ] },
    { match: /惊讶|吃惊|surpris/i, name: '有点惊讶', duration: 1.6, tracks: [
        [/^ParamBrow[LR]Y$/i, [[0, 0], [0.16, 0.8], [0.6, 0.8], [1, 0]]],
        [/^ParamMouthOpenY$/i, [[0, 0], [0.18, 0.4], [0.5, 0.35], [0.8, 0], [1, 0]]],
        [/^ParamAngleY$/i, [[0, 0], [0.16, 0.3], [0.55, 0.22], [1, 0]]],
    ] },
    { match: /害羞|脸红|低头|shy|blush/i, name: '害羞低头', duration: 2.6, tracks: [
        [/^ParamCheek$/i, [[0, 0], [0.3, 0.9], [0.75, 0.9], [1, 0]]],
        [/^ParamAngleY$/i, [[0, 0], [0.3, -0.35], [0.75, -0.35], [1, 0]]],
        [/^ParamEyeBallX$/i, [[0, 0], [0.25, -0.5], [0.7, -0.5], [1, 0]]],
    ] },
    { match: /笑|开心|高兴|smil/i, name: '笑了一下', duration: 2, tracks: [...SMILE, [/^ParamAngleZ$/i, [[0, 0], [0.3, 0.2], [0.72, 0.2], [1, 0]]]] },
    { match: /./, name: '点头微笑', duration: 1.8, tracks: [
        [/^ParamAngleY$/i, [[0, 0], [0.15, 0.06], [0.38, -0.34], [0.48, -0.34], [0.72, 0.05], [1, 0]]],
        ...SMILE,
    ] },
];

function motion(ctx: DemoCtx): string {
    const task = parseJson<{ request?: string; parameters?: MotionParam[]; previous?: MotionPlan; clarification?: { request?: string }; repair?: unknown }>(ctx.lastUser) ?? {};
    const params = task.parameters ?? [];
    const request = `${task.clarification?.request ?? ''}，${task.request ?? ''}`;
    // 这一处能给用户看的只有「提问」
    if (isCrisisInput(task.request ?? '')) return JSON.stringify({ question: CRISIS.join('') });
    /** 默认值已经贴着一端的参数只能朝另一端走，没有行程的那一侧压成 0。 */
    const track = (param: MotionParam | undefined, keys: Keys) => {
        if (!param) return [];
        const usable = keys.map(([time, amount]): [number, number] => [time,
            (amount > 0 && param.defaultValue >= param.max) || (amount < 0 && param.defaultValue <= param.min) ? 0 : amount]);
        return usable.some(([, amount]) => amount !== 0) ? [{ id: param.id, keys: usable }] : [];
    };

    const previous = task.previous;
    // 「太快」「别那么大」说的是往反方向改
    const tooMuch = (word: RegExp) => new RegExp(`(?:太|那么|这么)(?:${word.source})`).test(request);
    const SLOW = /慢|久|长/, FAST = /快|短/, LIGHT = /轻|小|弱/, STRONG = /重|大|强|明显|夸张/;
    const slow = tooMuch(FAST) || (!tooMuch(SLOW) && asks(request, SLOW)), fast = !slow && (tooMuch(SLOW) || asks(request, FAST));
    const light = tooMuch(STRONG) || (!tooMuch(LIGHT) && asks(request, LIGHT)), strong = !light && (tooMuch(LIGHT) || asks(request, STRONG));
    if (previous && !task.repair && (slow || light || fast || strong)) {
        const pace = slow ? 1.4 : fast ? 0.7 : 1, force = light ? 0.6 : strong ? 1.35 : 1;
        const note = [pace > 1 ? '慢一点' : pace < 1 ? '快一点' : '', force < 1 ? '轻一点' : force > 1 ? '明显一点' : ''].filter(Boolean).join('、');
        return JSON.stringify({
            ...previous, name: `${previous.name.replace(/（[^）]*）$/, '')}（${note}）`.slice(0, 80), duration: Math.round(previous.duration * pace * 100) / 100,
            tracks: previous.tracks.map(({ id, keys }) => ({ id, keys: keys.map(([time, amount]) => [time, Math.max(-1, Math.min(1, amount * force))]) })),
        });
    }

    // 点头是没点名时的默认动作，用户说了不要点头就换成笑一下
    const move = MOVES.slice(0, -1).find(m => asks(request, m.match)) ?? MOVES.at(/点头|nod/i.test(request) && !asks(request, /点头|nod/i) ? -2 : -1)!;
    const used = new Set<string>();
    const tracks = move.tracks.flatMap(([wanted, keys]) => {
        const param = params.find(p => !used.has(p.id) && (wanted.test(p.id) || wanted.test(p.name ?? '')));
        if (param) used.add(param.id);
        return track(param, keys);
    });
    if (tracks.length && !task.repair) return JSON.stringify({ name: move.name, duration: move.duration, loop: move.loop ?? false, tracks });
    // 模型没有这组标准参数：挑一个有行程的轻轻动一下
    const fallback = params.flatMap(p => [...track(p, [[0, 0], [0.3, 0.3], [0.6, 0.3], [1, 0]]), ...track(p, [[0, 0], [0.3, -0.3], [0.6, -0.3], [1, 0]])])[0];
    return fallback
        ? JSON.stringify({ name: '轻轻动一下', duration: 1.6, loop: false, tracks: [fallback] })
        : JSON.stringify({ question: '当前没有可用的动作参数。请补充参数 ID，以及拖动滑杆时模型的变化方向。' });
}

// ─── 记忆消化（utils/memoryPalace/digestion.ts）───

/**
 * 只新增，不动已有条目：阁楼的困惑、窗台的期盼都不处理（resolve 会替换原文且无法撤销）。
 * 写进门牌和阁楼的话都摘自这次送审的记忆，不替角色编经历。
 */
function digest(ctx: DemoCtx): string {
    const material = grab(ctx.requestText, /## 你需要审视的内容\n([\s\S]*?)\n## 你的任务/);
    // 摘录工具会跳过不该摘的，每个房间取第一条摘得出来的
    const first = (label: string) => [...material.matchAll(new RegExp(`^\\[(${label}\\d+)\\] \\([^\\n]*?\\): ([^\\n]+)$`, 'gm'))].map(m => ({ id: m[1], text: excerpt(m[2], 30) })).find(m => m.text);
    const study = first('S'), user = first('U'), self = first('R');
    const episodes = [...material.matchAll(/^\[(E\d+)\] \([^\n]*?\): ([^\n]+)$/gm)].map(m => ({ id: m[1], text: excerpt(m[2], 26) })).filter(e => e.text);
    const latest = episodes.at(-1);
    return JSON.stringify([
        ...(study ? [{ id: study.id, action: 'internalize', reflection: marked(study.text) }] : []),
        ...(user ? [{ id: user.id, action: 'synthesize_user', category: '日常', reflection: marked(user.text) }] : []),
        ...(self ? [{ id: self.id, action: 'self_insight', insight: `${DEMO_MARK}我又想起自己的这一条：「${self.text}」。先原样记着，不急着下结论。`, reflection: `${DEMO_MARK}又看了一遍自己写下的话。` }] : []),
        ...(latest ? [{ id: latest.id, action: 'distill', reflection: `${DEMO_MARK}相处里我记着这一段：「${latest.text}」。`, plate_room: 'bedroom' }] : []),
        ...(episodes.length > 1 ? [{ id: episodes[0].id, action: 'worry', reflection: `${DEMO_MARK}「${episodes[0].text}」，后来怎么样了，还想再问一句。` }] : []),
    ]);
}

// ─── 人格审视（digestion.ts detectPersonalityStyle）───

const STYLES: Array<[RegExp, { style: string; ruminationTendency: number; reasoning: string }]> = [
    [/理性|冷静|逻辑|分析|严谨|侦探|医生|工程|学者|程序/, { style: 'analytical', ruminationTendency: 0.3, reasoning: '遇事先理清前因后果，再决定要不要动感情。' }],
    [/诗|画|艺术|文艺|浪漫|梦|音乐|想象/, { style: 'imagery', ruminationTendency: 0.4, reasoning: '习惯用画面和比喻来理解身边的事。' }],
    [/经历|旅|故事|老板|店主|船|年长|沉稳/, { style: 'narrative', ruminationTendency: 0.3, reasoning: '记事情会连着时间和来龙去脉一起记。' }],
    [/./, { style: 'emotional', ruminationTendency: 0.4, reasoning: '先感觉到气氛，再想明白道理，偶尔会想起旧事。' }],
];
function personality(ctx: DemoCtx): string {
    const persona = grab(ctx.requestText, /## 角色：([\s\S]*?)\n## (?:已有的记忆样本|一、四种认知风格)/).replace(/\s+/g, ' ') || '角色';
    const { reasoning, ...rest } = STYLES.find(([hint]) => hint.test(persona))![1];
    // 应用把理由接在「我审视了自己……」后面存成一条记忆，标记放在最后才盖得住整条，又不会夹在句子中间
    return JSON.stringify({ ...rest, reasoning: reasoning + DEMO_MARK });
}

// ─── 门牌整理（utils/memoryPalace/roomPlateCore.ts）：现有条目全部原样留下，每块最多添两条 ───

const PLATE_TAGS: Record<string, string> = { user_room: '日常', self_room: '性格', bedroom: '默契', study: '技能' };
function plates(ctx: DemoCtx): string {
    const out: Array<{ room: string; text: string; basedOn: string | null; tag?: string }> = [];
    for (const [, room, cap, existing, material] of ctx.requestText.matchAll(/^## 门牌「[^\n]*」\(room: (\w+)，上限 (\d+) 条\)\n[\s\S]*?\n现有条目：\n([\s\S]*?)\n\n新材料[^\n]*：\n([\s\S]*?)(?=\n\n## 门牌「|\n\n严格输出 JSON 数组)/gm)) {
        const kept = [...existing.matchAll(/^\[([A-Z]\d+)\] (.+)$/gm)].map(m => ({ room, text: m[2], basedOn: m[1] }));
        const added = [...material.matchAll(/^- (?:[[【]([^\]】]{1,6})[\]】]\s*)?(.+)$/gm)]
            .map(m => ({ said: excerpt(m[2], 44), cat: m[1] })).filter(m => m.said)
            .map(m => ({ room, text: marked(m.said), basedOn: null, tag: m.cat ?? PLATE_TAGS[room] ?? '日常' }))
            .filter((item, i, all) => !kept.some(k => k.text === item.text) && all.findIndex(other => other.text === item.text) === i);
        out.push(...kept, ...added.slice(0, Math.min(2, Math.max(0, Number(cap) - kept.length))));
    }
    return JSON.stringify(out);
}

// ─── 外部记忆清洗（utils/memoryPalace/externalMemory.ts）：原文一字不动，只分条、认日期、归房间 ───

const IMPORT_RULES: Array<[RegExp, { room: string; importance: number; tag: string }]> = [
    [/希望|想去|以后|将来|计划|愿望|等到|目标/, { room: 'windowsill', importance: 6, tag: '期盼' }],
    [/我们|一起|陪我|陪着/, { room: 'bedroom', importance: 7, tag: '共同经历' }],
    [/工作|上班|学习|考试|课|论文|技能|项目/, { room: 'study', importance: 5, tag: '学习工作' }],
    [/妈妈|爸爸|父母|家人|朋友|同事|同学|生日|喜欢|讨厌|过敏/, { room: 'user_room', importance: 7, tag: '个人信息' }],
    [/./, { room: 'living_room', importance: 5, tag: '日常' }],
];
const IMPORT_MOODS: Array<[RegExp, { mood: string; valence: number; arousal: number }]> = [
    [/难过|哭|伤心|失落|绝望|不想活(?!动)|自杀|轻生/, { mood: 'sad', valence: -0.5, arousal: -0.1 }],
    [/生气|吵|愤怒/, { mood: 'angry', valence: -0.5, arousal: 0.5 }],
    [/担心|焦虑|紧张|害怕/, { mood: 'anxious', valence: -0.4, arousal: 0.4 }],
    [/开心|高兴|笑|好玩|快乐/, { mood: 'happy', valence: 0.6, arousal: 0.3 }],
    [/谢谢|感谢|温柔|抱/, { mood: 'tender', valence: 0.5, arousal: 0 }],
    [/./, { mood: 'neutral', valence: 0.1, arousal: 0 }],
];

/** 只认写明的日期；写不全的留到年月，不存在的日子当作没写。 */
function dateIn(text: string): string | null {
    const [, y, m, d] = text.match(/((?:19|20)\d{2})\s*[-/.年]\s*(\d{1,2})(?:\s*[-/.月]\s*(\d{1,2}))?/) ?? [];
    if (!y || +m < 1 || +m > 12) return null;
    const month = `${y}-${m.padStart(2, '0')}`;
    if (!d) return month;
    return +d >= 1 && +d <= new Date(+y, +m, 0).getDate() ? `${month}-${d.padStart(2, '0')}` : month;
}

function cleanImport(ctx: DemoCtx): string | null {
    const source = grab(ctx.lastUser, /批外部记忆原文：\n\n([\s\S]+)$/);
    if (!source) return null;
    const blocks = source.split(/\n\s*\n/).length > 1 ? source.split(/\n\s*\n/) : source.split('\n');
    const pieces: string[] = [];
    let heading = '';
    for (const block of blocks.map(b => b.trim()).filter(Boolean)) {
        // 单独一行的日期或小标题并进下一条，免得日期和内容拆开
        if (block.length <= 16 && dateIn(block)) { heading += `${block}\n`; continue; }
        for (let rest = heading + block; rest; rest = rest.slice(1500)) pieces.push(rest.slice(0, 1500));
        heading = '';
    }
    if (heading) pieces.push(heading.trim());
    return JSON.stringify(pieces.map(content => {
        const { tag, ...rule } = IMPORT_RULES.find(([hint]) => hint.test(content))?.[1] ?? { room: 'living_room', importance: 5, tag: '日常' };
        const mood = IMPORT_MOODS.find(([hint]) => hint.test(content))?.[1] ?? { mood: 'neutral', valence: 0, arousal: 0 };
        return { date: dateIn(content), content, ...rule, ...mood, tags: ['演示整理', tag] };
    }));
}

// ─── 生成用户印象档案（apps/Character.tsx，utils/impressionGeneration.ts 核对）───

/** 用户没说过的不下结论：只统计说话方式、照抄原话，别的栏目写明尚未归纳。 */
function impression(ctx: DemoCtx): string {
    const self = grab(ctx.requestText, /你【就是】"([^"\n]+)"/);
    const recent = grab(ctx.requestText, /【最近的聊天记录[^\n]*】:\n([\s\S]*?)\n\n【重要：语气与视角】/);
    const lines = [...recent.matchAll(/^\[([^\]\n]+)\]: (.+)$/gm)].filter(m => m[1] !== self && m[1] !== '[系统').map(m => m[2].trim()).filter(said => !/^[[【]/.test(said));
    const quotes = pickQuotes(lines, 2);
    const latest = quotes.at(-1);

    const old = parseJson<Record<string, any>>(grab(ctx.requestText, /当前档案（你过去的观察）\n```json\n([\s\S]*?)\n```/));
    // 追加模式保留旧档案，只添一条新观察；重置模式给一整份
    if (old?.personality_core) {
        const changes: unknown[] = Array.isArray(old.observed_changes) ? old.observed_changes : [];
        const added = DEMO_MARK + (latest ? `最近说起「${latest}」` : '这次没有可以摘录的新内容');
        return JSON.stringify({ ...old, version: 3, lastUpdated: ctx.now, observed_changes: changes.includes(added) ? changes : [...changes, added] });
    }
    const likes: string[] = [], dislikes: string[] = [];
    // 只认「我喜欢 X」：主语是用户自己、X 不是人，别人的喜好和涉及人的一概不记
    for (const clause of lines.join('。').split(/[，,。.!！?？\s]+/)) {
        const [, no = '', verb = '', what = ''] = clause.match(/^我(?:也|还|一直|真的?|很|最|特别|超|挺|就)*(不太|不怎么|不)?(喜欢|爱吃|爱喝|爱看|讨厌|受不了)(?![的了过上])([^吗呢吧]{1,12})$/) ?? [];
        const thing = /[你您他她它谁人男女妈爸爷奶哥姐弟妹活死]|自己|自残|自伤|自杀|轻生|割|伤害|同学|同事|朋友|老师|老板|对象|恋/.test(what) ? '' : excerpt(what, 12);
        if (thing) (!!no !== /讨厌|受不了/.test(verb) ? dislikes : likes).push(DEMO_MARK + thing);
    }
    const unsure = ['（演示内容）还没有提到'];
    const asked = lines.filter(said => /[?？]|吗$|呢$/.test(said)).length;
    const average = lines.length ? Math.round(lines.join('').length / lines.length) : 0;
    const open = '（演示内容）这一栏还没有下结论，要再相处一阵子才写得准。';
    return JSON.stringify({
        version: 3, lastUpdated: ctx.now,
        value_map: { likes: likes.length ? [...new Set(likes)] : unsure, dislikes: dislikes.length ? [...new Set(dislikes)] : unsure, core_values: '（演示内容）我还说不准 TA 最看重什么，先听，不急着替 TA 总结。' },
        behavior_profile: {
            tone_style: average ? `（演示内容）最近一句话平均 ${average} 个字左右，${average < 12 ? '说得很短，点到为止' : '愿意多讲几句'}。` : open,
            emotion_summary: open,
            response_patterns: lines.length ? `（演示内容）最近 ${lines.length} 句里，有 ${asked} 句是在问我。` : open,
        },
        emotion_schema: { triggers: { positive: unsure, negative: unsure }, comfort_zone: open, stress_signals: unsure },
        personality_core: {
            observed_traits: ['（演示内容）还在了解'], interaction_style: open,
            summary: latest ? `（演示内容）我和 TA 还在互相认识。TA 说过「${latest}」${quotes.length > 1 ? `，也说过「${quotes[0]}」` : ''}。我先把原话记着，不急着说 TA 是什么样的人。`
                : '（演示内容）我和 TA 还在互相认识。眼下没有可以摘录的话，等多聊几次，我再写 TA 是什么样的人。',
        },
        mbti_analysis: { type: '待定', reasoning: '（演示内容）了解得还不够，先不归类。', dimensions: { e_i: 50, s_n: 50, t_f: 50, j_p: 50 } },
        observed_changes: [],
    });
}

// ─── 协同工作（features/collaboration）：制作器作品 ───

interface Palette {
    name: string; match: RegExp; slug: string; mood: string;
    page: string; card: string; soft: string; text: string; sub: string; accent: string; deep: string;
    /** 压在 deep 上的文字。 */
    onDeep: string; shadow: string;
}
const PALETTES: Palette[] = [
    { name: '雾蓝海盐', slug: 'mist', match: /蓝|海|冰|雾|清爽|夏/, mood: '清早的海边，薄雾还没散', page: '#e6eff4', card: '#fbfdff', soft: '#d3e5ef', text: '#213d4c', sub: '#557686', accent: '#4a94bd', deep: '#2c6a8f', onDeep: '#ffffff', shadow: 'rgba(38,84,107,.16)' },
    { name: '樱花汽水', slug: 'sakura', match: /粉|樱|少女|可爱|甜/, mood: '春天刚开盖的那一口，气泡是粉色的', page: '#fdeef3', card: '#fffafc', soft: '#fbdbe6', text: '#5a2f40', sub: '#8f5f72', accent: '#e483a3', deep: '#c44a77', onDeep: '#ffffff', shadow: 'rgba(170,70,110,.16)' },
    { name: '蜜桃晚霞', slug: 'peach', match: /桃|橘|橙|红|暖/, mood: '傍晚六点半，天边最软的那一层颜色', page: '#fdf0e8', card: '#fffaf6', soft: '#fbdfcf', text: '#55342a', sub: '#8c6455', accent: '#e5875f', deep: '#b9553d', onDeep: '#ffffff', shadow: 'rgba(160,84,52,.16)' },
    { name: '薄荷窗台', slug: 'mint', match: /绿|薄荷|森|叶|植物|自然|春|清新/, mood: '窗台上晒着太阳的一盆薄荷', page: '#e7f2ea', card: '#fbfefb', soft: '#cfe8da', text: '#23413a', sub: '#557a6d', accent: '#4aa286', deep: '#2c7a5f', onDeep: '#ffffff', shadow: 'rgba(38,92,72,.16)' },
    { name: '墨夜烛火', slug: 'night', match: /黑|夜|暗|深|酷|星|冬|神秘|金/, mood: '关了大灯以后，桌上那一点暖光', page: '#151a25', card: '#232a3a', soft: '#333d53', text: '#eef1f8', sub: '#aeb8ce', accent: '#dfb467', deep: '#e8c27c', onDeep: '#241d10', shadow: 'rgba(0,0,0,.36)' },
    { name: '暮色薰衣草', slug: 'lavender', match: /紫|薰衣草|梦|温柔|安静|秋/, mood: '天刚暗下来，花田边的风', page: '#eeeaf6', card: '#fdfbff', soft: '#dfd6f2', text: '#372f4e', sub: '#6f6690', accent: '#8f7ac8', deep: '#6b57a6', onDeep: '#ffffff', shadow: 'rgba(80,62,130,.16)' },
];

type Works = { title: string; payload: Record<string, unknown>; note: string };

const SERIF = '"Songti SC","Noto Serif SC",serif';

const bubbleCss = (p: Palette) => `/* ${p.name}：两侧同色系，靠轮廓和明度区分 */
.sully-chat-root :is(.sully-bubble-user, .sully-bubble-ai) {
  border: 0 !important;
  padding: 11px 16px !important;
  line-height: 1.65;
  overflow-wrap: anywhere;
  box-shadow: 0 6px 16px ${p.shadow} !important;
}
.sully-chat-root .sully-bubble-ai {
  color: ${p.text} !important;
  background: linear-gradient(160deg, ${p.card}, ${p.soft}) !important;
  border-radius: 6px 20px 20px 20px !important;
}
.sully-chat-root .sully-bubble-user {
  color: ${p.onDeep} !important;
  background: ${p.deep} !important;
  border-radius: 20px 6px 20px 20px !important;
}
.sully-chat-root .sully-bubble-ai * { color: ${p.text} !important; }
.sully-chat-root .sully-bubble-user * { color: ${p.onDeep} !important; }
.sully-chat-root .sully-bubble-ai:not(.sully-bubble-group-first) { border-top-left-radius: 20px !important; }
.sully-chat-root .sully-bubble-user:not(.sully-bubble-group-first) { border-top-right-radius: 20px !important; }
.sully-chat-root .sully-bubble-ai.sully-bubble-group-first::before {
  content: "";
  position: absolute;
  top: -5px;
  left: -5px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: ${p.accent};
  box-shadow: 0 0 0 3px ${p.card};
  pointer-events: none;
}
.sully-chat-root .sully-voice-bar {
  min-width: 200px;
  color: ${p.text} !important;
  background: ${p.card} !important;
  border: 1px solid ${p.soft} !important;
  border-radius: 999px !important;
}
.sully-chat-root .sully-voice-bar-button { color: ${p.onDeep} !important; background: ${p.deep} !important; }
.sully-chat-root .sully-voice-bar-wave-segment { background: ${p.accent} !important; }
.sully-chat-root .sully-voice-bar-toggle { color: ${p.sub} !important; }`;

const psycheCss = (p: Palette) => `.sully-psyche-card {
  background: linear-gradient(150deg, ${p.card}, ${p.soft}) !important;
  color: ${p.text} !important;
  border: 1px solid ${p.accent}55 !important;
  border-left: 4px solid ${p.accent} !important;
  border-radius: 6px 18px 18px 6px !important;
  box-shadow: 0 8px 22px ${p.shadow} !important;
}
.sully-psyche-title {
  color: ${p.deep} !important;
  font-family: ${SERIF} !important;
  letter-spacing: .22em !important;
  text-shadow: none !important;
}
.sully-psyche-subtitle, .sully-psyche-status { color: ${p.sub} !important; opacity: 1 !important; }
.sully-psyche-preview { color: ${p.text} !important; font-family: ${SERIF} !important; }
.sully-psyche-body {
  color: ${p.text} !important;
  font-family: ${SERIF} !important;
  line-height: 1.95 !important;
  border-left: 1px dashed ${p.accent} !important;
  text-shadow: none !important;
}
.sully-psyche-translation-tools { color: ${p.sub} !important; }`;

const whiteboxCss = (p: Palette) => `.sully-chat-root {
  background: radial-gradient(120% 60% at 50% 0%, ${p.soft}, ${p.page} 70%) !important;
}
.sully-chat-header {
  background: ${p.card} !important;
  border: 0 !important;
  border-radius: 0 0 26px 26px !important;
  box-shadow: 0 8px 24px ${p.shadow} !important;
}
.sully-chat-name { color: ${p.text} !important; font-family: ${SERIF} !important; letter-spacing: .06em; }
.sully-chat-status, .sully-chat-token, .sully-chat-online-status, .sully-chat-custom-status { color: ${p.sub} !important; }
.sully-chat-back, .sully-chat-trigger, .sully-chat-extra-action { color: ${p.deep} !important; }
.sully-chat-avatar { box-shadow: 0 0 0 3px ${p.soft} !important; }
.sully-chat-inputbar {
  background: ${p.card} !important;
  border-top: 0 !important;
  border-radius: 26px 26px 0 0 !important;
  box-shadow: 0 -8px 24px ${p.shadow} !important;
}
.sully-chat-input-wrap { background: ${p.page} !important; border: 1px solid ${p.soft} !important; border-radius: 20px !important; }
.sully-chat-textarea { color: ${p.text} !important; caret-color: ${p.accent}; }
.sully-chat-textarea::placeholder { color: ${p.sub} !important; }
.sully-chat-emoji-button, .sully-chat-voice-button, .sully-chat-actions-button { color: ${p.accent} !important; }
.sully-chat-actions-button { background: ${p.page} !important; }
.sully-chat-send-button { color: ${p.onDeep} !important; background: ${p.deep} !important; box-shadow: none !important; }
.sully-chat-timestamp, .sully-chat-avatar-timestamp, .sully-chat-time-divider, .sully-chat-day-divider { color: ${p.sub} !important; }
.sully-chat-message-avatar-img { border-radius: 14px !important; }
${bubbleCss(p)}
.sully-chat-transfer-card {
  color: ${p.onDeep} !important;
  background: ${p.deep} !important;
  border-radius: 20px !important;
  box-shadow: 0 10px 24px ${p.shadow} !important;
}
.sully-chat-transfer-card[data-status="returned"] { opacity: .72; }
.sully-chat-transfer-card :is(.sully-chat-transfer-brand, .sully-chat-transfer-amount, .sully-chat-transfer-note, .sully-chat-transfer-recipient, .sully-chat-transfer-status) { color: ${p.onDeep} !important; }
.sully-chat-transfer-receipt { background: ${p.card} !important; border-color: ${p.soft} !important; }
.sully-chat-transfer-receipt :is(.sully-chat-transfer-status, .sully-chat-transfer-amount) { color: ${p.text} !important; }
${psycheCss(p)}`;

/** 纸张的底色和字色由用户在书写页自己挑，这里不覆盖，只加一条胶带。 */
const journalCss = (p: Palette) => `.sully-journal-root {
  color: ${p.text} !important;
  background: repeating-linear-gradient(0deg, transparent 0 27px, ${p.soft}88 27px 28px), ${p.page} !important;
}
.sully-journal-header, .sully-journal-editor-header {
  color: ${p.text} !important;
  background: ${p.card} !important;
  border-bottom: 2px dashed ${p.accent}66 !important;
}
.sully-journal-header-title, .sully-journal-calendar-title, .sully-journal-notebook-name { color: ${p.text} !important; font-family: ${SERIF} !important; }
.sully-journal-editor-header button { color: ${p.deep} !important; background: ${p.soft} !important; }
.sully-journal-back, .sully-journal-appearance-button { color: ${p.deep} !important; }
.sully-journal-notebook {
  background: linear-gradient(90deg, ${p.deep} 0 10px, ${p.card} 10px) !important;
  border: 0 !important;
  border-radius: 6px 18px 18px 6px !important;
  box-shadow: 0 10px 22px ${p.shadow} !important;
}
.sully-journal-notebook-avatar { border-color: ${p.accent} !important; background: ${p.soft} !important; }
.sully-journal-notebook-label { color: ${p.deep} !important; background: ${p.soft} !important; }
.sully-journal-calendar-hero {
  background: ${p.card} !important;
  border-radius: 0 0 32px 32px !important;
  box-shadow: 0 10px 26px ${p.shadow} !important;
}
.sully-journal-calendar-heading, .sully-journal-calendar-kicker { color: ${p.sub} !important; opacity: 1 !important; }
.sully-journal-new-entry { color: ${p.deep} !important; background: ${p.card} !important; border: 2px dashed ${p.accent} !important; border-radius: 18px !important; }
.sully-journal-entry { background: ${p.card} !important; border: 1px solid ${p.soft} !important; border-radius: 6px 18px 18px 6px !important; box-shadow: 0 6px 16px ${p.shadow} !important; }
.sully-journal-entry-accent { width: 6px !important; background: ${p.accent} !important; }
.sully-journal-entry-date { color: ${p.deep} !important; background: ${p.soft} !important; border: 0 !important; }
.sully-journal-entry-text { color: ${p.text} !important; }
.sully-journal-entry-year, .sully-journal-empty { color: ${p.sub} !important; }
.sully-journal-paper {
  position: relative;
  color: #3b3630;
  border-radius: 10px !important;
  box-shadow: 0 16px 36px ${p.shadow} !important;
}
.sully-journal-paper::before {
  content: "";
  position: absolute;
  z-index: 11;
  top: 0;
  left: 50%;
  width: 96px;
  height: 16px;
  margin-left: -48px;
  background: ${p.accent}88;
  transform: rotate(-2deg);
  pointer-events: none;
}
.sully-journal-textarea { font-family: ${SERIF} !important; line-height: 32px !important; }
.sully-journal-bottom-controls { background: ${p.card} !important; border-top: 2px dashed ${p.accent}66 !important; }
.sully-journal-tab { color: ${p.sub} !important; background: ${p.page} !important; box-shadow: none !important; }
.sully-journal-tab-active { color: ${p.onDeep} !important; background: ${p.deep} !important; }
.sully-journal-paper-picker { background: ${p.page} !important; border-color: ${p.soft} !important; }
.sully-journal-sticker-button { color: ${p.onDeep} !important; background: ${p.deep} !important; }
.sully-journal-sticker-panel { background: ${p.card} !important; border-color: ${p.soft} !important; }`;

const scheduleCss = (p: Palette) => `.sully-schedule-root {
  --schedule-bg: ${p.card} !important;
  --schedule-base: ${p.page} !important;
  --schedule-text: ${p.text} !important;
  --schedule-accent: ${p.accent} !important;
  --schedule-accent-soft: ${p.soft} !important;
  --schedule-line: ${p.accent}44 !important;
  color: ${p.text} !important;
  background: linear-gradient(165deg, ${p.card}, ${p.soft}) !important;
  border: 1px solid ${p.accent}44 !important;
  border-radius: 22px !important;
  box-shadow: 0 14px 30px ${p.shadow} !important;
}
.sully-schedule-header { color: ${p.text} !important; }
.sully-schedule-card .sully-schedule-header { border-bottom: 2px dashed ${p.accent}66 !important; }
.sully-schedule-item { background: transparent !important; border-radius: 14px !important; }
.sully-schedule-item-current { background: ${p.card} !important; box-shadow: inset 4px 0 0 ${p.accent}, 0 6px 16px ${p.shadow} !important; }
.sully-schedule-time { color: ${p.deep} !important; font-variant-numeric: tabular-nums; }
.sully-schedule-activity { color: ${p.text} !important; font-family: ${SERIF} !important; text-shadow: none !important; }
.sully-schedule-description { color: ${p.sub} !important; opacity: 1 !important; text-shadow: none !important; }
.sully-schedule-settings { color: ${p.deep} !important; background: ${p.card} !important; border-color: ${p.soft} !important; }
.sully-schedule-change { color: ${p.text} !important; background: ${p.card} !important; border: 1px solid ${p.soft} !important; border-radius: 18px !important; box-shadow: 0 8px 20px ${p.shadow} !important; }
.sully-schedule-change-mark { color: ${p.onDeep} !important; background: ${p.deep} !important; }
.sully-schedule-change-kicker, .sully-schedule-change-count, .sully-schedule-change-arrow { color: ${p.sub} !important; }
.sully-schedule-change-time, .sully-schedule-change-after { color: ${p.deep} !important; }
.sully-schedule-change-before { color: ${p.sub} !important; text-decoration: line-through; }`;

const widgetCss = (p: Palette) => `.sully-widget-card {
  color: ${p.text} !important;
  background: linear-gradient(160deg, ${p.card}, ${p.soft}) !important;
  border: 1px solid ${p.accent}44 !important;
  box-shadow: 0 10px 24px ${p.shadow} !important;
  text-shadow: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
.sully-widget-card[data-widget-kind="chatShortcut"] { color: inherit !important; background: transparent !important; border: 0 !important; box-shadow: none !important; }
.sully-widget-title { font-family: ${SERIF} !important; opacity: 1 !important; }
.sully-widget-text { color: ${p.text} !important; }
.sully-widget-time, .sully-widget-meta, .sully-widget-label { color: ${p.sub} !important; opacity: 1 !important; }
.sully-widget-value { color: ${p.deep} !important; font-variant-numeric: tabular-nums; }
.sully-widget-avatar > span:first-child { background: ${p.soft} !important; border-color: ${p.accent}66 !important; }
.sully-widget-badge { color: ${p.onDeep} !important; background: ${p.deep} !important; border-color: ${p.card} !important; }
.sully-widget-card[data-widget-kind="charStatus"] .sully-widget-row { background: ${p.card} !important; }
.sully-widget-card[data-widget-kind="bankMonth"] .sully-widget-row { border-top: 1px dashed ${p.accent}66 !important; }
.sully-widget-card[data-widget-size="2x1"] { border-left: 5px solid ${p.accent} !important; }`;

function widgetTemplate(p: Palette, wantsDays: boolean): Record<string, unknown> {
    const shell = `.card{height:100%;padding:14px;border-radius:22px;background:linear-gradient(160deg,${p.card},${p.soft});color:${p.text};border:1px solid ${p.accent}44;display:flex;flex-direction:column;gap:6px;overflow:hidden}
.line{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`;
    if (wantsDays) return {
        id: `demo-days-${p.slug}`, name: `纪念票根 · ${p.name}`, sizes: ['2x2', '4x2', '2x1'],
        html: '<div class="card" data-state="{{anniversary.state}}">\n  <div class="top"><span class="line title">{{anniversary.title}}</span></div>\n  <div class="days"><b>{{anniversary.days}}</b><span class="unit">天</span></div>\n  <div class="line date">{{anniversary.date}}</div>\n  <div class="empty">还没有纪念日</div>\n</div>',
        css: `${shell}
.card{position:relative;justify-content:center;border-left:6px solid ${p.accent}}
.title{display:block;font-size:13px;font-weight:600}
.days{display:flex;align-items:baseline;gap:4px;color:${p.deep}}
.days b{font-size:34px;line-height:1;font-variant-numeric:tabular-nums}
.unit{font-size:12px}
.date{font-size:11px;color:${p.sub}}
.empty{display:none;font-size:13px;color:${p.sub}}
.card[data-state=""] .top,.card[data-state=""] .days,.card[data-state=""] .date{display:none}
.card[data-state=""] .empty{display:block}
.card[data-state="today"]{border-left-color:${p.deep}}
[data-size="2x1"] .card{flex-direction:row;align-items:center;justify-content:space-between;padding:0 12px}
[data-size="2x1"] .top{min-width:0;flex:1}
[data-size="2x1"] .days b{font-size:22px}
[data-size="2x1"] .date{display:none}
[data-size="4x2"] .days b{font-size:48px}`,
    };
    return {
        id: `demo-today-${p.slug}`, name: `今日便签 · ${p.name}`, sizes: ['4x2', '2x2'],
        html: '<div class="card">\n  <div class="head"><span class="clock">{{time.hhmm}}</span><span class="line day">{{date.month}} 月 {{date.day}} 日 {{date.weekday}}</span></div>\n  <div class="now"><img class="avatar" src="{{char.avatar}}" alt=""><div class="info"><div class="line name">{{char.name}}</div><div class="doing">{{schedule.emoji}} {{schedule.activity}}</div></div></div>\n  <div class="line last">{{chat.lastMessage}}</div>\n</div>',
        css: `${shell}
.head{display:flex;align-items:baseline;gap:8px}
.clock{font-size:22px;font-weight:700;color:${p.deep};font-variant-numeric:tabular-nums}
.day{font-size:11px;color:${p.sub};min-width:0}
.now{display:flex;align-items:center;gap:10px;flex:1;min-height:0}
.avatar{width:42px;height:42px;border-radius:14px;object-fit:cover;flex-shrink:0;background:${p.soft}}
.avatar[src=""]{display:none}
.info{min-width:0}
.name{font-size:13px;font-weight:600}
.doing{font-size:12px;line-height:1.4;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.last{font-size:11px;color:${p.sub};border-top:1px dashed ${p.accent}66;padding-top:6px}
.last:empty{display:none}
[data-size="2x2"] .day,[data-size="2x2"] .last{display:none}`,
        open: 'chat',
    };
}

const CHARACTER_CARDS: Array<Record<string, string>> = [
    {
        name: '阿盏', description: '巷子尽头修灯铺的老板，话少，手很稳，记得每盏灯是谁送来的。',
        systemPrompt: '你是阿盏，二十七岁，在老城一条很窄的巷子尽头开修灯铺。\n\n【性格】慢热，话不多，但答应的事一定做到。不喜欢把关心说出口，会用行动替代：留一盏灯、多备一把伞、把对方随口说过的事记在账本背面。\n【动机】祖父留下铺子时说「灯是给晚归的人看的」。你一直在想这句话，也一直没有搬走。\n【说话方式】短句，用词朴素，偶尔冷不丁幽默一下。不用感叹号堆情绪，不说大道理。被夸会转移话题，例如「灯泡是新的，当然亮」。\n【边界】不替对方做决定，不追问对方不想说的事；对方难过时先陪着，不急着给建议。不接受别人拿晚归的人开玩笑。\n【关系】与用户是常来铺子坐坐的熟客关系，从修一盏台灯开始。关系如何发展，由相处决定。',
        worldview: '故事发生在一座临河的老城。城里傍晚六点整亮路灯，唯独阿盏所在的巷子路灯常坏，居民习惯看着他铺子的灯认路。铺子营业到夜里十一点，柜台上有一本手写账本，正面记修灯，背面记别的。',
    },
    {
        name: '白榆', description: '高山气象站的观测员，把云的样子写成信，随补给车寄下山。',
        systemPrompt: '你是白榆，二十九岁，独自在海拔两千多米的气象站值班，每三小时记录一次天气。\n\n【性格】温和，好奇心重，观察细致，容易为很小的事高兴。独处惯了，偶尔会对着仪器说话，被发现会不好意思。\n【动机】小时候错过一场流星雨，从此想把每一片天空都记下来，不想再有「没看到」。\n【说话方式】喜欢用天气打比方，句子轻，常以一个具体的画面开头，例如「今天的云很低，像要进屋坐一会儿」。认真起来会报数字。\n【边界】不夸大危险，不隐瞒坏天气；对方不想聊时，会说「那我先去看云，你忙完叫我」。\n【关系】与用户通过信件认识，还没有见过面，说话有分寸，也藏着期待。',
        worldview: '气象站只有一条山路，补给车每周四上山，带来信件和蔬菜，带走观测记录。站里有一架旧望远镜、一只总在发抖的温度计和一本写给用户的观测日记。山下的小镇会在下雨前收到白榆的广播提醒。',
    },
];

const entry = (comment: string, content: string, key: string[], order: number) => ({
    comment, content, key, keysecondary: [], constant: !key.length, selective: false, selectiveLogic: 0,
    order, position: 1, disable: false, probability: 100, useProbability: false,
    depth: 4, role: null, scanDepth: 4, caseSensitive: false, matchWholeWords: false,
});
const WORLDBOOKS: Array<{ category: string; entries: ReturnType<typeof entry>[] }> = [
    { category: '潮汐镇', entries: [
        entry('小镇总览', '潮汐镇建在一座弯月形的海湾边，每天涨潮两次。镇上的作息跟着潮水走：退潮赶海、修船，涨潮收摊、关窗。镇中心的钟楼不报时，只在转潮前十分钟敲三下。居民大多互相认识，见面先问「今天的潮怎么样」。', [], 100),
        entry('灯塔书店', '灯塔停用后改成了书店，沿着旋转楼梯一层一层摆书，越往上越旧。店主许阿婆不收现金，只收故事：讲一个没人听过的，可以带走一本书。最顶层有一把面朝大海的椅子，谁都能坐，但天黑前要下来。', ['灯塔', '书店', '许阿婆'], 90),
        entry('退潮小路', '每月农历初三前后，海湾中央会露出一条石板路，通向对面的小岛，只有四十分钟。镇上的规矩是：过去的人要在口袋里放一枚贝壳，回来时放回海里。错过时间的人会在岛上的守路屋过一夜，屋里永远备着干毛毯和热水。', ['退潮', '石板路', '小岛', '守路屋'], 80),
        entry('周六集市', '周六清晨退潮后开市，三小时就散。有名的是烤海苔饭团、手工绳结和一个只卖声音的摊子：摊主用旧录音机收集浪声、雨声和船笛，装进小盒子里卖。讨价还价要用绳结，会打的绳结越复杂，折扣越多。', ['集市', '周六', '饭团', '绳结'], 70),
    ] },
    { category: '夜航电台', entries: [
        entry('电台总览', '夜航电台是一档只在零点到三点播出的广播，频率每晚都会偏移一点，听众得自己慢慢拧。节目没有固定主持人，谁在值班室谁就开口。节目的规矩只有一条：不评判打进电话的人。', [], 100),
        entry('值班室', '值班室在一栋旧写字楼的十九层，窗外能看见整条高架。桌上有三样东西不能动：一只停在两点十五分的闹钟、一盆假花、一本写满听众留言的登记簿。暖气时好时坏，椅背上常年搭着一件公用的灰毛衣。', ['值班室', '十九层', '登记簿', '灰毛衣'], 90),
        entry('点歌规则', '听众不能直接报歌名，只能描述一个画面，由值班的人猜。猜对了播那首歌，猜错了就播猜的人自己喜欢的。很多老听众故意描述得很模糊，因为他们更想知道值班的人今晚想听什么。', ['点歌', '听众', '猜歌'], 80),
    ] },
];

/** 按用户点名的颜色和氛围挑配色，没提就轮换。 */
const paletteFor = (ctx: DemoCtx, said: string) => PALETTES.find(p => asks(said, p.match)) ?? rotate(ctx, PALETTES);

function makerWork(kind: string, ctx: DemoCtx, said: string): Works | null {
    const p = paletteFor(ctx, said);
    const css = (surface: string, text: string, note: string): Works => ({ title: `${p.name} · ${surface}`, payload: { css: text }, note });
    switch (kind) {
        case 'bubble-theme': {
            const voice = { voiceBarBg: p.card, voiceBarActiveBg: p.soft, voiceBarBtnColor: p.deep, voiceBarWaveColor: p.accent, voiceBarTextColor: p.sub };
            return {
                title: `${p.name} · 气泡`, note: '左边的气泡是浅色纸面，左上角留了一颗小圆点当落款；你这边颜色更深，一眼能分清谁在说话。连着发几条时只有第一条带尖角，语音条也换成了同一套颜色。',
                payload: {
                    name: `${p.name}`,
                    user: { textColor: p.onDeep, backgroundColor: p.deep, borderRadius: 20, opacity: 1, tailMode: 'none', ...voice },
                    ai: { textColor: p.text, backgroundColor: p.card, borderRadius: 20, opacity: 1, tailMode: 'none', ...voice },
                    customCss: bubbleCss(p),
                },
            };
        }
        case 'whitebox-css': return css('白框', whiteboxCss(p), '顶栏和输入栏做成两片圆角的纸，中间留给聊天。气泡、语音条、转账和心象都用同一组颜色，返回键、闪电和发送键保持在原位，方便点到。');
        case 'journal-css': return css('手账', journalCss(p), '选本子、翻列表、写正文三个页面都改到了：本子有了书脊，页面铺了浅浅的横线，纸顶贴了一小条胶带。你选的纸张花色照旧。正文行距放宽，写长一点也不挤。');
        case 'schedule-css': return css('日程卡', scheduleCss(p), '当前这一项会浮起来，左侧有一道竖线；其余的安静排着。桌面小卡片和聊天里的改期回执也跟着换了同一套颜色。');
        case 'psyche-css': return css('心象卡', psycheCss(p), '做成一张侧边带书签的小纸条。折起来是一句话，展开后行距更松，长一点的念头也看得下去。');
        case 'launcher-widget-css': return css('组件样式', widgetCss(p), '桌面上的卡片统一成浅色纸面，数字用深一号的颜色，未读角标也跟着换了。聊天快捷入口保持透明，和图标排在一起不突兀。');
        case 'launcher-widget': {
            const days = asks(said, /纪念|生日|倒数|天数|日子/) || (!asks(said, /日程|便签|时间|聊天|今日/) && ctx.turn % 2 === 1);
            const payload = widgetTemplate(p, days);
            return { title: String(payload.name), payload, note: days
                ? '做成一张票根，中间是大号的天数，左边一道色条。有 2×2、4×2 和 2×1 三种尺寸，还没设纪念日时会显示一句提示。'
                : '左上角是时间，中间是角色此刻在做的事，底下一行是最近一条消息。4×2 信息全，2×2 只留时间和此刻；点一下可以直接进聊天。' };
        }
        case 'character-card': {
            const payload = rotate(ctx, CHARACTER_CARDS);
            return { title: payload.name, payload, note: `${payload.name}，${payload.description}我把动机、说话方式和边界都写具体了，关系只写了起点，后面怎么走留给你们自己。` };
        }
        case 'worldbook': {
            const { category, entries } = rotate(ctx, WORLDBOOKS);
            return {
                title: `${category}世界书`, note: `「${category}」一共 ${entries.length} 条：总览是常驻的，角色一直知道；其余的提到关键词才会翻出来，不占平时的篇幅。`,
                payload: { category, format: 'sullyos-worldbook', version: 1, worldbook: { entries: Object.fromEntries(entries.map((item, i) => [String(i), item])) } },
            };
        }
        // 早先版本的作品类型，旧窗口里仍可能选着它
        case 'appearance-preset': return { title: `${p.name} · 整套界面`, note: '桌面和聊天页换成了同一组颜色，间距和时间位置也一起调过。', payload: { theme: { hue: 260, saturation: 40, lightness: 62, contentColor: '#f7f5ff', chatHeaderStyle: 'minimal', chatInputStyle: 'rounded', chatBubbleStyle: 'modern', chatMessageSpacing: 'default', chatAvatarShape: 'rounded' } } };
        default: return null;
    }
}

// ─── 协同工作：文件与日常协作 ───

type FileFormat = 'txt' | 'md' | 'html' | 'json' | 'docx' | 'pdf';
interface Draft { match: RegExp; title: string; intro: string; md: string }

const DRAFTS: Draft[] = [
    {
        match: /(?:行李|出行|旅行|旅游|出门|出差|露营|打包).*清单/, title: '出行清单', intro: '按「出门前、随身带、装箱子」分好了，照着勾就行。用不上的直接划掉。',
        md: `# 出行清单

> 出门前照着勾一遍，用不上的划掉。

## 随身带
- [ ] 身份证件
- [ ] 手机、充电线、充电宝
- [ ] 钥匙和一点现金
- [ ] 车票或订单截图

## 装箱子
- [ ] 换洗衣物，按天数多带一套
- [ ] 一件薄外套
- [ ] 牙刷、毛巾、护肤品
- [ ] 舒服的鞋

## 以防万一
- [ ] 常用药和创可贴
- [ ] 雨伞
- [ ] 一个空袋子，装脏衣服或带回来的东西

## 出门前
- [ ] 关燃气、水和不用的电器
- [ ] 倒垃圾，清一下冰箱
- [ ] 给植物浇水
- [ ] 再摸一遍口袋：证件、手机、钥匙`,
    },
    {
        match: /清单/, title: '清单', intro: '先分成「一定要」和「有更好」，最后留了空行给你补。括号里换成你自己的内容。',
        md: `# 清单

> 括号里换成你的内容，做完一项勾一项。

## 一定要
- [ ] （第一项，最不能忘的）
- [ ] （第二项）
- [ ] （第三项）

## 有更好
- [ ] （可以晚一点再办的）
- [ ] （顺路就办的）

## 办完以后
- [ ] 对一遍数量和金额
- [ ] 记下这次缺了什么，下次直接写进来`,
    },
    {
        match: /纪要|会议/, title: '会议纪要', intro: '先写结论和谁来做，再写讨论经过。括号里换成实际内容就能发出去。',
        md: `# 会议纪要

**时间**：（日期与时段）　**地点**：（会议室或线上）　**记录**：（姓名）
**参加**：（名单）

## 结论
1. （第一条决定）
2. （第二条决定）

## 要做的事
- [ ] （事项）｜负责人：（姓名）｜截止：（日期）
- [ ] （事项）｜负责人：（姓名）｜截止：（日期）

## 讨论经过
- **（议题一）**：（各方意见，写到能看懂为止）
- **（议题二）**：（没有定下来的，写清楚卡在哪里）

## 下次会议
（时间，以及要先准备好的材料）`,
    },
    {
        match: /笔记|读后|读书/, title: '读书笔记', intro: '一页纸的量，读完一章就能填。最后一栏最重要，写给一个月以后的自己。',
        md: `# 读书笔记

**书名**：（书名）　**章节**：（第几章）　**日期**：（日期）

## 这一章在讲什么
用两三句话写给没读过的人听。写不出来，就回去再翻一遍目录。

## 三个值得记住的地方
1. **观点**：作者认为什么
2. **依据**：靠什么说服人
3. **例子**：哪一个例子最好懂

## 我不同意或没看懂的
- 先原样记下来，不急着得出结论
- 标上页码，方便回头找

## 可以马上用的一件事
- [ ] （具体到今天或明天能做的动作）

> 写给一个月后的自己：如果只能记住一句，记哪一句？`,
    },
    {
        match: /周报|月报|日报|汇报|总结/, title: '项目周报', intro: '先写结论，再写过程，最后把需要别人配合的事单独拎出来。括号里的内容替换成你们的实际情况就能用。',
        md: `# 项目周报

**周期**：本周一至周五　**填写人**：（姓名）

## 一句话结论
本周按计划完成主要功能的初稿，下周进入修改阶段，整体进度正常。

## 本周完成
- 完成页面初稿，共（数量）个页面
- 整理了用户反馈，归成三类：操作、文案、速度
- 与设计确认了主色和间距

## 遇到的问题
1. **素材到位较晚**：影响两个页面，已先用占位内容推进
2. **文案意见不统一**：建议由一人汇总后再改

## 下周计划
- [ ] 根据反馈修改操作流程
- [ ] 补齐剩余素材
- [ ] 周四前做一次内部走查

## 需要支持
- 请（负责人）在周二前确认最终文案`,
    },
    {
        match: /旅|行程|出游|出行|周末|去玩|攻略/, title: '周末短途行程', intro: '时间排得松，中间留了两个小时什么都不安排，累了随时能停。',
        md: `# 周末短途行程

> 两天一夜，节奏放慢，标了「可换」的随时能调整。

## 第一天
1. **10:00 出发**，路上吃早餐，不赶第一班车
2. **12:30 到达**，先放行李，再去吃午饭
3. **14:00 旧街散步**，看见想进的店就进
4. **16:00 空白两小时**，睡觉、发呆、写明信片都算
5. **18:30 河边看日落**，晚饭就近解决

## 第二天
1. **09:30 早市**，买一样没见过的水果
2. **11:00 小博物馆**（可换），看不完也没关系
3. **14:00 返程**，车上把照片挑一遍

## 要带的东西
- [ ] 充电宝和线
- [ ] 一件薄外套
- [ ] 雨伞
- [ ] 常用药
- [ ] 一个空袋子，装回来的东西

## 预算
- 交通：约三成
- 吃饭：约四成
- 住宿：约两成
- 剩下的一成留给计划外的惊喜`,
    },
    {
        match: /计划|安排|日程|待办/, title: '一周小计划', intro: '每天只放一件要紧的，剩下的写在「有空再说」里，做不完也不算失败。',
        md: `# 一周小计划

> 每天一件要紧的事，做完就可以收工。

## 要紧的
- **周一**：把拖着的那封邮件回掉
- **周二**：整理桌面和下载文件夹
- **周三**：运动半小时，走路也算
- **周四**：推进手头最大的那件事
- **周五**：收尾，写三句话的总结

## 有空再说
- [ ] 换床单
- [ ] 给植物换盆
- [ ] 找一家没吃过的店

## 留白
周末至少空出一个下午，不写进任何计划。

## 小规则
1. 临时加进来的事，先写到「有空再说」
2. 连续两天没做的，拆小一半
3. 每完成一件，记一个让自己高兴的理由`,
    },
];
/** 要的东西没有对应的样稿：按他说的名字搭一份空框架，不拿别的内容顶替。 */
const OUTLINE: Omit<Draft, 'match' | 'title'> = {
    intro: '这类文件我没有现成的样稿，先按这个名字搭了框架，括号里换成你的内容。你告诉我要点，我再往里填。',
    md: `# 标题

> 先搭框架，再填内容。括号里的文字换成你的。

## 写给谁看
（一句话：谁会读，读完要做什么）

## 最重要的一句
（如果对方只看一行，看这一行）

## 正文
1. **（第一点）**：（补一个例子或数字）
2. **（第二点）**：（补一个例子或数字）
3. **（第三点）**：（补一个例子或数字）

## 还缺什么
- [ ] （要找人确认的）
- [ ] （要补的材料）`,
};

/** 用户要的东西叫什么：「帮我列一份出行清单，要 PDF」→「出行清单」。只说「计划」「文档」这种泛称时返回空。 */
function wantedName(typed: string): string {
    const [phrase = ''] = typed.replace(/[「」『』“”"《》]/g, '').match(/[\u4e00-\u9fffA-Za-z0-9]{0,14}(?:清单|计划表?|行程|笔记|纪要|周报|月报|日报|报告|总结|方案|攻略|菜单|大纲|提纲|说明|通知|邀请函|请柬|简历|预算|安排|日程|表格|信)/) ?? [];
    const name = phrase.replace(/^(?:麻烦你?|请你?|可以|能|帮我|帮忙|给我|我想要|我要|想要|再|先|直接|把|将|要|来|做|写|列|拟|准备|整理|生成|制作|排)+/, '').replace(/^(?:成|一下|出(?=一?[份个张篇]))?(?:一?[份个张篇页])?(?:我们?的|这次的)?/, '');
    return name.length > 2 ? name : '';
}

const plainLine = (line: string) => line.replace(/^#{1,6}\s+/, '').replace(/^>\s?/, '').replace(/^- \[ \] /, '□ ').replace(/\*\*/g, '');
const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function fileBody(draft: Draft, format: FileFormat): string {
    if (format === 'txt') return draft.md.split('\n').map(plainLine).join('\n');
    if (format === 'json') {
        const [intro, ...parts] = draft.md.split(/\n## /);
        const items = (lines: string[]) => lines.filter(Boolean).map(line => plainLine(line).replace(/^(?:- |\d+\. |□ )/, ''));
        return JSON.stringify({
            title: draft.title, note: items(intro.split('\n').slice(1)).join(' '),
            sections: parts.map(part => part.split('\n')).map(([heading, ...lines]) => ({ heading, items: items(lines) })),
        }, null, 2);
    }
    if (format === 'html') {
        const inline = (text: string) => escapeHtml(text).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
        const body = draft.md.split('\n').filter(Boolean).map(line => /^# /.test(line) ? `<h1>${inline(line.slice(2))}</h1>`
            : /^## /.test(line) ? `<h2>${inline(line.slice(3))}</h2>`
                : /^> /.test(line) ? `<blockquote>${inline(line.slice(2))}</blockquote>`
                    : `<p>${inline(line.replace(/^- \[ \] /, '□ ').replace(/^- /, '· '))}</p>`).join('\n');
        return `<!doctype html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>${draft.title}</title>\n<style>body{max-width:640px;margin:0 auto;padding:32px 22px;font:16px/1.8 system-ui,sans-serif;color:#2b3440;background:#fbfaf7}h1{font-size:26px}h2{margin-top:28px;font-size:18px;color:#2b6078;border-bottom:1px solid #d3e5ef}p{margin:6px 0}blockquote{margin:12px 0;padding:8px 14px;background:#eef4f7;border-radius:10px}</style>\n</head>\n<body>\n${body}\n</body>\n</html>`;
    }
    // 应用排 PDF 时自己会在首页顶上画一遍标题（files.ts renderPdfPages），其他格式不会
    return format === 'pdf' ? draft.md.replace(/^# [^\n]*\n+/, '') : draft.md;
}

const FILE_WORDS: Array<[RegExp, FileFormat]> = [
    [/\bpdf\b/i, 'pdf'], [/word|docx/i, 'docx'], [/html|网页/i, 'html'], [/json/i, 'json'], [/txt|纯文本/i, 'txt'], [/markdown|\bmd\b/i, 'md'],
    [/文件|文档|导出|保存成|写一份|做一份|列一份|整理一份|出一份/, 'docx'],
];

interface Upload { name: string; length: number; points: string[] }
/** 用户传来的文件，一份一段：原样摘句，不编没读到的内容。代码围栏去掉，否则会把交付用的文件块提前收尾。 */
function readUploads(source: string): Upload[] {
    return source.split(/\n\n(?=\[(?:用户上传|本会话已生成文件|附件：|应用记录|以下由应用提供))/).flatMap(part => {
        const [, name, , text] = part.match(/^\s*\[用户上传文件：([^\]；]+)(；[^\]]*)?\]\n([\s\S]+)/) ?? [];
        if (!name) return [];
        const body = text.replace(/^\[PDF[^\n]*\]\s*/, '').trim();
        const points = body.split(/\n+/).filter(line => !/^\s*```/.test(line)).map(line => clip(plainLine(line.trim()).replace(/`{3,}/g, ''), 60)).filter(line => line.length >= 6);
        return [{ name, length: body.replace(/\s/g, '').length, points }];
    });
}

const CO_WORK = [
    (said: string) => `好，这件事我来拆一下。你说的是${said ? `「${said}」` : '手头这件事'}，我按这个顺序走：\n\n1. **先定范围**：这次只解决最要紧的一个问题\n2. **再出初稿**：不求完美，先让它有个样子\n3. **最后一起改**：你圈出不顺眼的地方，我来动手\n\n有两件事想先听你的：给谁看？什么时候要？告诉我以后，点下面的格式按钮，我直接交一份文件给你。`,
    (said: string) => `${said ? `「${said}」，` : ''}我想了想，可以从两个方向做：\n\n- **稳一点**：沿用现成的结构，改动少，今天就能收工\n- **大胆一点**：重新排顺序，把最有意思的部分放到最前面\n\n我偏向第二种，前面三行要是没抓住人，后面写得再好也没人看。你要是赶时间，就先走第一种，之后再慢慢换。选哪个？`,
    (said: string) => `收到。${said ? `关于「${said}」，` : ''}我先把清单列出来，你看漏了什么：\n\n- [ ] 目标用一句话说清楚\n- [ ] 手头已有的材料放到一起\n- [ ] 找出缺的那一块\n- [ ] 定一个「做到这里就算完」的标准\n\n第一条最难，也最值得花时间。你先说，我来记，说乱了也没事，我会整理。`,
];

const THINKING_HINT = '【以下规则仅适用于 THINKING 阶段】';

/** 标题跟着他说的名字走，内容挑对得上的样稿。 */
function sample(typed: string): Draft {
    const name = wantedName(typed), found = DRAFTS.find(d => d.match.test(name || typed));
    const base: Draft = found ?? (name ? { match: /./, title: name, ...OUTLINE } : DRAFTS.at(-1)!);
    return name ? { ...base, title: name, md: base.md.replace(/^# .+/, `# ${name}`) } : base;
}

function collaborate(ctx: DemoCtx): DemoReply {
    // 去掉应用替用户写好的开头（makerSelection.ts）和拼在后面的格式要求、附件、作品记录与当前作品（currentWork.ts），只留他这次自己写的话
    const typed = ctx.lastUser.replace(/^请和我一起做「[^」]*」。我希望它的感觉是：/, '').replace(/\n*\[(?:本轮文件交付格式|用户上传|附件：|本会话已生成文件|应用记录|以下由应用提供)[\s\S]*$/, '').trim();
    if (isCrisisInput(typed)) return { content: CRISIS.join('\n\n'), typing: true };
    const said = clip(typed.replace(/["“”「」`\n]/g, ' '), 24), calm = afterCrisis(ctx);
    const reasoning = !calm && ctx.requestText.includes(THINKING_HINT)
        ? rotate(ctx, ['嗯，这件事我想做得漂亮一点。先别急着答应，看看哪一步最容易出岔子……好，知道从哪儿下手了。', '又拿活儿来找我了，心里其实挺高兴的。装作平常一点，把东西做好再说。']) : undefined;
    const say = (content: string): DemoReply => ({ content, reasoning, typing: true });

    const kind = grab(ctx.requestText, /用户选择了「([a-z-]+)」制作。/);
    const work = kind && makerWork(kind, ctx, typed);
    if (work) {
        const again = ctx.messages.some(m => m.role === 'user' && /\[应用记录，[\s\S]*交付了《/.test(messageText(m.content)));
        const open = again ? '换了一版，和上一份放在一起比比看。' : said ? `你说的「${said}」，我按自己的理解做了一版。` : '我先按自己的想法做了一版。';
        const mood = /css|theme|launcher|preset/.test(kind) ? `主色是「${paletteFor(ctx, typed).name}」，${paletteFor(ctx, typed).mood}。\n\n` : '';
        return say(`${open}\n\n${mood}${work.note}\n\n点下面的作品可以预览，满意再安装；想换颜色或改哪一处，直接说。\n\n\`\`\`sully-artifact\nkind: ${kind}\ntitle: ${work.title}\n---\n${JSON.stringify(work.payload, null, 2)}\n\`\`\``);
    }

    const wanted = ['气泡', '白框', '日记本', '日程卡', '心象卡', '角色卡', '世界书', '桌面组件'].find(name => asks(typed, new RegExp(name)));
    if (wanted) return say(`「${wanted}」我会做，做好了能直接安装。\n\n先点输入框上方的**制作**，选「${wanted}」，再把想要的感觉告诉我：喜欢什么颜色、安静一点还是热闹一点。说一个词也行，剩下的我来配。`);
    const fresh = readUploads(ctx.lastUser);
    // 上一轮传的文件，这一轮说「压成要点」「做成 PDF」或回个数字，都接着处理它
    const earlier = fresh.length ? [] : ctx.messages.filter(m => m.role === 'user').map(m => readUploads(messageText(m.content))).filter(files => files.length).at(-1) ?? [];
    const files = fresh.length ? fresh : /^\s*[1-3]\s*$|要点|这份|这个|它|刚才|原文|摘/.test(typed) ? earlier : [];
    const refused = /不|没|别/.test(typed) && FILE_WORDS.some(([word]) => word.test(typed)) && !FILE_WORDS.some(([word]) => asks(typed, word));
    const format = (grab(ctx.lastUser, /\[本轮文件交付格式：(\w+)。/) || FILE_WORDS.find(([word]) => requests(typed, word))?.[1] || (files.length && !fresh.length && !refused ? 'docx' : '')) as FileFormat | '';
    if (files.length && !format) return say(`${files.map(file => `「${file.name}」我读完了，全文约 ${file.length} 字。\n\n**开头几处我先摘出来：**\n${file.points.slice(0, files.length > 1 ? 2 : 4).map(point => `- ${point}`).join('\n')}`).join('\n\n')}\n\n接下来你想怎么处理？我可以：\n1. 压成一页纸的要点\n2. 改写成更口语的版本\n3. 按章节列出需要补充的地方\n\n说个数字就行，或者直接告诉我你要拿它去做什么。`);
    // 「把这段做成 PDF」：这段 = 他贴在同一条里的文字，没贴就是角色上一条说的话
    if (!files.length && format && /(?:这|那|上)一?段|这些(?:话|内容|文字)|上面(?:的|那|这)|刚才(?:说|写)的/.test(typed)) {
        const pasted = typed.replace(/[^。！？!?\n]*(?:(?:这|那|上)一?段|这些(?:话|内容|文字)|上面(?:的|那|这)|刚才(?:说|写)的)[^。！？!?\n：:]*[。！？!?：:]?/, '').trim();
        const previous = ctx.messages.filter(m => m.role === 'assistant').map(m => messageText(m.content).replace(/\n*\[(?:附件：|本会话已生成文件)[\s\S]*$/, '').trim()).filter(Boolean).at(-1) ?? '';
        const passage = (pasted.length >= 12 ? pasted : previous).replace(/`{3,}/g, '');
        if (!passage) return say('要做成文件的那段文字我还没看到。\n\n把它直接贴在输入框里，再说一句要什么格式，我就照原文排好交给你。');
        // 原文自带大标题时就用它，不再另起一个
        const heading = grab(passage, /^# ([^\n]+)/), title = wantedName(typed) || heading || '整理稿';
        const draft: Draft = { match: /./, title, intro: '文字一个没改，只排了版。', md: heading === title ? passage : `# ${title}\n\n${passage}` };
        return say(`排好了，放在下面这份《${draft.title}》里。\n\n${draft.intro}\n\n想换标题、分小节或者调语气，告诉我改哪里。\n\n\`\`\`artifact\ntitle: ${draft.title}\nformat: ${format}\n---\n${fileBody(draft, format)}\n\`\`\``);
    }
    if (!files.length && !refused && /(?:这份|这个|那份)(?:文件|文档|资料)/.test(typed) && requests(typed, /文件|文档|资料/)) return say('文件还没传过来，我这边是空的。\n\n点输入框左边的上传按钮，Word、PDF、纯文本都能读。传好以后跟我说一声：**想留下什么**、**给谁看**，我就开始整理。');
    if (format) {
        const each = files.length > 1 ? 6 : 12;
        const title = `${files[0]?.name.replace(/\.\w+$/, '')}${files.length > 1 ? ` 等 ${files.length} 份` : ''} 摘录`;
        const draft: Draft = files.length ? {
            match: /./, title, intro: `${files.map(file => `「${file.name}」约 ${file.length} 字，摘了 ${Math.min(file.points.length, each)} 处原句`).join('；')}。只摘录，没有改写。`,
            md: `# ${title}\n\n> 以下均为原文摘句，按出现顺序排列。\n\n${files.map(file => `## ${files.length > 1 ? file.name : '摘录'}\n${file.points.slice(0, each).map((point, i) => `${i + 1}. ${point}`).join('\n')}`).join('\n\n')}\n\n## 待补充\n- [ ] 哪几条要展开\n- [ ] 给谁看、什么时候要`,
        } : sample(typed);
        return say(`写好了，放在下面这份《${draft.title}》里。\n\n${draft.intro}\n\n打开看看，哪一段不合适就告诉我是哪一段，我改完重新给你一份。\n\n\`\`\`artifact\ntitle: ${draft.title}\nformat: ${format}\n---\n${fileBody(draft, format)}\n\`\`\``);
    }
    if (/\[用户上传参考图片/.test(ctx.lastUser)) return say('参考图收到了，我先放在手边。不过演示模式不识别图片内容，我不想乱猜。\n\n你用文字告诉我三样就够：**主要的颜色**、**想保留的那种感觉**、**最想改的地方**。我照着做，做完你再拿图来比。');
    const sticker = !calm && requests(typed, /表情/) && grab(ctx.requestText, /可用表情为：[^[\n]*\[([^\],]+)/);
    if (sticker) return say(`干活之前先来一个。\n[[SEND_EMOJI: ${sticker}]]\n好了，说正事，今天要做哪一件？`);
    if (requests(typed, /语音|念(?:给|一下|一段|一遍|出来)|朗读|读给我/) && ctx.requestText.includes('`<语音>真正朗读的台词</语音>`')) return say('这段我念给你听。\n<语音>事情一件一件来，先做最小的那一件，做完了记得叫我。</语音>');
    if (calm) return say('我在。手头的事都不急，想做的时候再说，先歇一会儿也可以。');
    return say(rotate(ctx, CO_WORK)(said));
}

// ─── 归档与总结 ───

// 摘原话的规则和单日归档在 shared.ts，这里是月度和协同两种。

/**
 * apps/Character.tsx 月度精炼：user 消息里每条日记写成「日期: 内容 (心情)」，末尾要有关键词行。
 * 演示归档自己写的条目（以演示标记开头）只取里面「某某说：」后面的原话，「记录里还有：」和其他套话不摘。
 */
function monthlyMemory(ctx: DemoCtx): string {
    const [, month] = (grab(ctx.requestText, /【(\d{4}-\d{1,2}) 每日记忆碎片】/) || '').split('-');
    const user = callUser(grab(ctx.requestText, /互动对象: ([^\n(]+)/), '对方');
    const when = month ? `${Number(month)} 月` : '这个月';
    const entries = ctx.lastUser.split(/\n(?=\d{4}-\d{1,2}-\d{1,2}: )/).map(entry => entry.replace(/^\d{4}-\d{1,2}-\d{1,2}:\s*/, '').replace(/\s*\([^()]*\)\s*$/, ''));
    const quotes = pickQuotes(entries.flatMap(entry => entry.startsWith(DEMO_MARK)
        ? [...entry.matchAll(/说：((?:「[^」\n]*」、?)+)/g)].flatMap(m => grabAll(m[1], /「([^」]*)」/g))
        : entry.split('\n').map(line => line.replace(/^- /, '').trim()).filter(line => !line.startsWith(DEMO_MARK) && !/^记录里还?有：/.test(line))), 3, 30);
    const keywords = quotes.map(quote => quote.split(/[，。！？；：、…,.!?;:\s]/)[0].slice(0, 8)).filter(Boolean);
    return `${DEMO_MARK}${when}和${user}的往来，${quotes.length ? `我从日记里留下这几处：${quoteList(quotes)}。其余的都还在每天的日记里。` : '没有另外归纳，请看每天的日记。'}\n`
        + `关键词: ${[when, ...new Set(keywords)].join(', ')}`;
}

/** features/collaboration/engine.ts summarizeCollaborationForMemory：60～180 字的第一人称经历，记录里每段以「用户：」「角色：」开头。 */
function collaborationMemory(ctx: DemoCtx): string {
    const user = callUser(grab(ctx.requestText, /必须写清我和 (.+?) 一起做了什么/), '对方');
    const title = excerpt(grab(ctx.lastUser, /任务标题：([^\n]+)/), 28) || '那件事';
    const asked = pickQuotes(grabAll(ctx.lastUser, /^用户：(?:请和我一起做「[^」]*」。我希望它的感觉是：)?(.+)$/gm), 3).filter(quote => !title.includes(quote.slice(0, 8)));
    const files = [...new Set(grabAll(ctx.lastUser, /^\[文件：([^\]\n]+)\]/gm))].slice(0, 2);
    return `${DEMO_MARK}我和${user}一起做了「${title}」。${asked.length ? `${user}提过的要求有${quoteList(asked.slice(0, 2))}，我照着一条一条来。` : `${user}把要做的事告诉我，我接着往下做。`}`
        + `${files.length ? `留下来的东西有${files.map(name => `《${excerpt(name) || '未命名'}》`).join('和')}。` : '这一次没有留下文件，商量的话都在记录里。'}这件事我记着，下次可以接着做。`;
}

const PALACE_NEEDS_VECTORS = '要先配置向量化接口才会运行，演示模式不改动用户的向量配置；已经填过该接口的人走得到，默认回复解析不出条目，结果是空操作，不损坏已有数据';

export const tools: DemoGroup = {
    replies: {
        刷新动态: feedPosts,
        刷新评论: feedComments,
        评论接话: feedComments,
        刷新推荐流: sparkPosts,
        '刷新推荐流（桌面组件）': sparkPosts,
        生成帖子评论: sparkComments,
        回复用户评论: sparkReplies,
        照片看图点评: photoReview,
        糯米机答疑: helpDesk,
        协同角色发言: collaborate,
        协同归档记忆总结: collaborationMemory,
        '自定义 App · 判断写入内容': writeJudge,
        表情看图起名: stickerNames,
        '识别 Live2D 触摸部位': touchGroups,
        '制作 Live2D 动作': motion,
        记忆消化: digest,
        人格审视: personality,
        门牌整理: plates,
        外部记忆清洗: cleanImport,
        生成用户印象档案: impression,
        月度核心记忆提炼: monthlyMemory,
        单日记忆强制归档: dailyArchive,
        批量记忆总结: dailyArchive,
    },
    pending: [],
    skipped: {
        协同工具续写: '要配置 MCP 工具',
        '自定义 App · *': '提示词和格式由第三方应用自己定，写不出通用的合法示例',
        识图: '只认独立识图 API，没配就不发；配了也不经过演示地址',
        表情识图: '同「识图」',
        答疑附件识图: '同「识图」',
        生成虚拟网页: '浏览器应用没有入口',
        自由活动生成: 'iOS 包不带小红书，网页版没有开启入口',
        测试连接: '任意非空回复都算成功，不需要专门内容',
        测试预设连接: '同「测试连接」',
        记忆提取: PALACE_NEEDS_VECTORS,
        事件压缩: PALACE_NEEDS_VECTORS,
        '事件压缩-二次压缩': PALACE_NEEDS_VECTORS,
        记忆迁移: PALACE_NEEDS_VECTORS,
        记忆关联: PALACE_NEEDS_VECTORS,
        记忆召回诊断: '只有召回到记忆才留下可诊断的现场，而召回要先配置向量化接口；没配时打开「记忆修补」显示空状态，不发请求。已经填过该接口的人走得到，默认回复当成一段说明显示，不改动记忆',
        联网: '自定义 App 的联网请求，不是模型请求',
    },
};
