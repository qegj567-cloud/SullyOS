import type { AivenExpression, CaianExpression } from './sarArt';
import type { SARDialogueLine, SARDialogueSpeaker } from './sarClub';
import type { ChristmasPhase } from './kanataChristmas';

export type KanataHoliday = 'halloween' | 'christmas';
export type HolidayTalk = { holiday: KanataHoliday; npc: SARDialogueSpeaker; phase?: ChristmasPhase };
type HolidayScene = {
    lines: SARDialogueLine[];
} & (
    | { choices: { text: string; next: string }[] }
    | { next: string }
    | { end: 'reward' | 'withdraw' }
);
export type HolidayScenes = Record<string, HolidayScene>;

const c = (text: string, expression: CaianExpression = 'normal'): SARDialogueLine => ({ speaker: 'caian', text, expression });
const a = (text: string, expression: AivenExpression = 'normal'): SARDialogueLine => ({ speaker: 'aiven', text, expression });

const aboutActivities = { text: '怎么最近彼方都没什么新活动了？', next: 'finals' };

// The detour rejoins the host's original ending. It never records the player's answer.
function finalsScenes(next: 'ticket' | 'end'): HolidayScenes {
    return {
        finals: {
            lines: [
                a('快期末了。我们俩都在复习。'),
                c('有在做啊！我昨晚还给艾文发了两页策划呢。', 'embarrassed'),
                a('第二页是复习提纲。'),
                c('……在那儿？！', 'curious'),
                c('我找了一晚上！', 'Enduring Pain'),
                c('你呢？最近也要考试吗？', 'curious'),
            ],
            choices: [
                { text: '我已经上班了。', next: 'work' },
                { text: '我也快期末了，一起加油！', next: 'class' },
                { text: '我在准备高考。', next: 'gaokao' },
            ],
        },
        work: {
            lines: [
                c('真好啊，下了班就不用复习了。', 'happy'),
                a('也没寒假了。'),
                c('……', 'Enduring Pain'),
                c('你先坐，我给你拿个靠垫。', 'warm'),
            ], next,
        },
        class: {
            lines: [
                c('来来来，手叠上来！', 'happy'),
                a('……我也要？'),
                c('当然！一、二、三——', 'happy'),
                a('都会考。'),
                c('呸呸呸！是「考的都会」！', 'embarrassed'),
                a('……考的都会。', 'shy'),
                c('蒙的全对！', 'happy'),
            ], next,
        },
        gaokao: {
            lines: [
                c('高考？！', 'curious'),
                c('………………………………', 'serious'),
                a('你刚才还想约人家通宵打游戏。'),
                c('我还没开口呢！', 'embarrassed'),
                c('……那你可得悠着点啊。', 'shy'),
                c('我高三那会儿，困得笔都拿不稳了，还非要再写张卷子。', 'warm'),
                a('第一空就填错了。'),
                c('……我把名字写在班级那栏了。', 'avoidant'),
                c('等你考完来找我玩啊！我请你吃雪糕。', 'happy'),
            ], next,
        },
    };
}

export function halloweenScenes(npc: SARDialogueSpeaker, name: string): HolidayScenes {
    return npc === 'caian' ? {
        ...finalsScenes('end'),
        start: { lines: [c('万圣夜快乐！！', 'happy'), c('发现了吗？大家都穿着可爱的衣服！', 'curious')], choices: [{ text: '我不喜欢', next: 'dislike' }, { text: '好耶！', next: 'end' }, { text: '不给糖就捣蛋！', next: 'end' }, aboutActivities] },
        dislike: { lines: [c('诶？？不过万圣节吗？', 'embarrassed')], choices: [{ text: '嗯', next: 'withdraw' }, { text: '开玩笑的', next: 'end' }] },
        withdraw: { lines: [c(`那我把活动撤下了哦！既然${name}不喜欢的话，我们应该尊重重要成员的意见！`, 'serious')], end: 'withdraw' },
        end: { lines: [c('这是你的糖果，拿好哦！', 'happy')], end: 'reward' },
    } : {
        start: { lines: [a('……'), a('……幽灵不会说话')], choices: [{ text: '不给糖就捣蛋！', next: 'end' }, { text: '……', next: 'end' }, { text: '为什么你们的立绘没有万圣节装扮？', next: 'portrait' }] },
        portrait: { lines: [a('……………………'), a('据说真正的管理员没有档期'), a('不能再说了', 'shy')], choices: [{ text: '继续', next: 'end' }] },
        end: { lines: [a('……你或许会喜欢', 'happy')], end: 'reward' },
    };
}

function christmasPrelude(npc: SARDialogueSpeaker, name: string): HolidayScenes {
    return npc === 'caian' ? {
        start: {
            lines: [
                c('快，帮我按住这头！', 'curious'),
                a('当心卷尺弹回去。'),
                c('茶几到窗户……一米四！', 'happy'),
                c('你说，够开趟火车了吧？', 'curious'),
            ],
            choices: [
                { text: '够，先试个车！', next: 'test' },
                { text: '走两步就到了吧？', next: 'walk' },
                { text: '有学生票吗？', next: 'student' },
            ],
        },
        test: {
            lines: [
                c('上车上车！就坐那张沙发。', 'happy'),
                c('艾文，推！'),
                a('……你先从沙发上下来。'),
                c('我也想坐啊！', 'embarrassed'),
            ], next: 'trip',
        },
        walk: {
            lines: [
                c('你走两步试试？', 'curious'),
                c('一、二……'),
                a('到了。'),
                c('……你倒是走慢点啊，我还没报站呢！', 'Enduring Pain'),
            ], next: 'trip',
        },
        student: {
            lines: [
                c('有！凭学生证半价！', 'happy'),
                a('原价呢？'),
                c('免费。'),
                a('……那我买全票。'),
            ], next: 'trip',
        },
        trip: {
            lines: [
                c('我暑假就想约你们一起坐火车出去玩了。', 'shy'),
                c('结果光挑日子就挑到了十二月……', 'avoidant'),
                c(`${name}，圣诞节来一趟呗。`, 'warm'),
                c('我给你留个靠窗的！', 'happy'),
            ], end: 'reward',
        },
    } : {
        start: {
            lines: [
                a('……钓到一顶帽子。'),
                a('你看，刚好能给大拇指戴。', 'interested'),
                a('……等等。帽子底下还有东西。'),
            ],
            choices: [
                { text: '（把帽子扶正）', next: 'lift' },
                { text: '是不是哪条鱼的帽子掉了？', next: 'fish' },
                { text: '你好，帽子先生。', next: 'hello' },
            ],
        },
        lift: {
            lines: [a('往上抬一点。'), a('嗯，就这样。'), a('现在它能看见你了。', 'happy')],
            next: 'dino',
        },
        fish: {
            lines: [a('我也以为是。'), a('刚才挨个看了一遍。', 'interested'), a('……都戴着。')],
            next: 'dino',
        },
        hello: {
            lines: [a('……你好。', 'shy'), c('艾文，你还给它配音啊？', 'curious'), a('帽子自己说的。')],
            next: 'dino',
        },
        dino: {
            lines: [
                a('是只白色的霸王龙。橡皮泥捏的。', 'interested'),
                c('哎，小红帽！来给我的圣诞特快检票呗？', 'happy'),
                a('……刚上岸就要上班？'),
                a(`${name}，递张纸巾给我。它脚上还滴着水呢。`, 'shy'),
            ], end: 'reward',
        },
    };
}

function christmasEve(npc: SARDialogueSpeaker, name: string): HolidayScenes {
    return npc === 'caian' ? {
        start: {
            lines: [
                c('花生，瓜子，矿泉水——前面的乘客，腿收一下！', 'happy'),
                a('……他推的是我的椅子。'),
                c('借我用一下嘛，就你这把有轮子。', 'embarrassed'),
                c('呃，瓜子没有。苹果吃吗？我会切小兔子！', 'curious'),
            ],
            choices: [
                { text: '来只小兔子。', next: 'rabbit' },
                { text: '能切成霸王龙吗？', next: 'rex' },
                { text: '一个苹果多少钱？', next: 'price' },
            ],
        },
        rabbit: {
            lines: [
                c('好嘞！耳朵这么一掰……哎？', 'curious'),
                a('耳朵掉了。'),
                c('……要不咱吃小海豹？', 'shy'),
            ], next: 'break',
        },
        rex: {
            lines: [
                c('……别砸场子啊！', 'embarrassed'),
                a('把兔子倒过来。耳朵当腿。', 'interested'),
                c('那手呢？', 'curious'),
                a('有。凑近点看。'),
            ], next: 'break',
        },
        price: {
            lines: [
                c('说声平安夜快乐就给你一个！', 'happy'),
                a('平安夜快乐。平安夜快乐。平安夜快乐。'),
                c('你要吃三个啊？', 'curious'),
                a('一人一个。你也有。', 'happy'),
            ], next: 'break',
        },
        break: {
            lines: [
                c('哎，挪挪，毯子分我一点。'),
                a('不卖了？'),
                c('就俩客人，还都坐这儿了。我卖给谁啊？', 'warm'),
                c(`来，${name}，苹果碰一下。平安夜快乐！`, 'happy'),
            ], end: 'reward',
        },
    } : {
        start: {
            lines: [
                a('……帮我找一下恐龙。'),
                a('白的，戴红帽子。刚才还在我手上。', 'sad'),
                c('……那你围巾上这截尾巴是谁的？', 'curious'),
            ],
            choices: [
                { text: '（把围巾扒开一点）', next: 'peek' },
                { text: '这位客人，查房了。', next: 'hotel' },
                { text: '（悄悄把尾巴也塞进去）', next: 'tuck' },
            ],
        },
        peek: {
            lines: [a('……找到了。'), a('好像多绕了一圈。', 'shy'), a('嗯。这样能露个头。')],
            next: 'lights',
        },
        hotel: {
            lines: [a('……请勿打扰。'), c('这么早就睡啦？', 'curious'), a('嗯。明天要早起检票。')],
            next: 'lights',
        },
        tuck: {
            lines: [a('……'), a('我没看见。'), a('再往里塞一点。尾巴尖还在外面。', 'happy')],
            next: 'lights',
        },
        lights: {
            lines: [
                a('凯恩，关一下顶灯。'),
                c('哎，玻璃上也有棵圣诞树！', 'happy'),
                a('嗯。还有我们三个。'),
                a('……那儿还露着半顶小红帽。', 'interested'),
                a('……四个。', 'happy'),
                a(`平安夜快乐，${name}。`, 'shy'),
            ], end: 'reward',
        },
    };
}

// Each half of the same train ride can be played first. Neither requires the other gift.
export function christmasScenes(npc: SARDialogueSpeaker, name: string, phase: ChristmasPhase = 'christmas'): HolidayScenes {
    if (phase === 'prelude') return christmasPrelude(npc, name);
    if (phase === 'eve') return christmasEve(npc, name);
    return npc === 'caian' ? {
        ...finalsScenes('ticket'),
        start: {
            lines: [
                c('稍等！先别坐！', 'curious'),
                c('……好了。欢迎乘坐彼方圣诞特快！', 'happy'),
                a('他把沙发横过来了。'),
                c('这样咱们仨就都靠窗了啊！', 'embarrassed'),
            ],
            choices: [
                { text: '这趟车开去哪儿？', next: 'where' },
                { text: '我来晚了吗？', next: 'late' },
                { text: '（帮忙给沙发配音）呜——', next: 'whistle' },
                aboutActivities,
            ],
        },
        where: {
            lines: [c('从茶几这儿一直开到窗边！', 'happy'), a('全程一米四。'), c('……回来还有一米四呢！', 'embarrassed')],
            next: 'ticket',
        },
        late: {
            lines: [c('没啊，正好！', 'happy'), a('他把发车时间擦了好几遍。'), c('……铅笔印还看得出来吗？', 'shy')],
            next: 'ticket',
        },
        whistle: {
            lines: [c('哇！再来一次！', 'happy'), a('……呜。', 'shy'), c('艾文？！', 'curious')],
            next: 'ticket',
        },
        ticket: {
            lines: [
                c(`来，${name}，这是你的车票。`, 'warm'),
                c('发车时间那一栏，我写的是「等你坐好」。', 'shy'),
                c('哎，你俩给我留点地方！我也要坐！', 'happy'),
                c('圣诞快乐！', 'warm'),
            ],
            end: 'reward',
        },
    } : {
        start: {
            lines: [a('脚抬一下。'), a('……检票员要过去。', 'interested'), a('往下看。戴红帽子的那只霸王龙。')],
            choices: [
                { text: '它的手够得着我的票吗？', next: 'arms' },
                { text: '没带票怎么办？', next: 'fare' },
                { text: '（轻轻碰一下小铃铛）', next: 'bell' },
            ],
        },
        arms: {
            lines: [a('够不着。'), a('票递到它嘴边就行。', 'interested'), c('哎！怎么咬了一排洞啊！', 'embarrassed'), a('……它又不能只用一颗牙。')],
            next: 'home',
        },
        fare: {
            lines: [a('摸摸它的头就行。'), c('什么时候改的规矩？', 'curious'), a('刚刚。', 'happy')],
            next: 'home',
        },
        bell: {
            lines: [a('叮。', 'shy'), c('咦？橡皮泥捏的铃铛也会响？', 'curious'), a('……不会。'), a('刚才是我。', 'shy')],
            next: 'home',
        },
        home: {
            lines: [
                a('好了。它下班了。'),
                a('给你。连围巾一起。', 'happy'),
                a('带它回家的时候，记得把尾巴也裹进去。', 'interested'),
                a(`……圣诞快乐，${name}。`, 'shy'),
            ],
            end: 'reward',
        },
    };
}
