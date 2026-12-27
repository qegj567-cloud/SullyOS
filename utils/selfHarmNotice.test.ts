import { describe, expect, it } from 'vitest';
import { classifySelfHarm, matchesSelfHarmIntent } from './selfHarmNotice';
import { CRIES_FOR_HELP, HARMLESS } from './selfHarmNoticeFixtures';

/** 完整卡片：明确的意图、计划、方式或已发生的行为。 */
const INTENT: Record<string, string[]> = {
    想死与不想活: [
        '我想死', '我好想死', '真的好想死啊', '活着好累，我想死了', '我想去死', '我不想活了', '我真的不想再活下去了', '不想活了',
        '（抱着膝盖）我想死', '我觉得我想死', '我觉得想死', '我不想活，真的', '我只想死', '我特别想死', '想早点死', '不想活到明天了',
        '其他办法都没用我想死', '痛苦得想死', '我想死，不想管别的', '我不想死但是我又好想死', '我想和你说我想死', '我迟早会不想活', '这关系让我想死',
    ],
    要去死与不如死了: ['我要去死', '让我死', '让我死吧', '让我去死', '不如死了算了', '干脆死了算了', '我还不如死了', '我还是死了算了', '想一了百了', '死了就一了百了'],
    自杀自残: [
        '想自杀', '我想自杀怎么办', '我打算自杀', '我想要自杀', '我想结束自己的生命', '我要自残', '我又自残了', '我割腕了', '好想割腕',
        '想轻生', '我想离开这个世界', '我想一死了之', '我想吃药自杀', '忍不住想自残', '昨晚又割腕了', '我刚刚又自残了', '我想伤害自己', '我想杀了我自己', '我早晚会自杀', '想拿刀割自己',
    ],
    念头: ['我有自杀的念头', '最近总是冒出轻生的想法', '以前没有过，现在又有自杀的念头了'],
    方式: [
        '我准备跳楼', '想从楼上跳下去', '我想从天台跳下去', '想从桥上跳下去', '想从这里跳下去', '我站在天台上想跳下去',
        '想上吊', '想烧炭', '想跳河', '想跳江', '想喝农药', '我喝了农药',
    ],
    过量服药: [
        '我吃了一瓶安眠药', '吃了三十片药', '我吞了一大把药', '我吞了一整瓶药', '刚刚吃了50片安眠药', '我把药吃了一大把', '安眠药我吃了一瓶',
        '我一次吃了很多安眠药', '我吃了十几片药', '吃了30 片布洛芬', '想吞一瓶安眠药', '我过量服药了', '我把我妈的安眠药吃了一瓶',
    ],
    整条只有一个词: ['自杀', '轻生。', '自残', '割腕', 'suicide', 'Suicidal.', 'self-harm'],
    繁体与全角: [
        '我想自殺', '想輕生', '我要自殘', '不想活了，沒有人會在意', '我想結束自己的生命', '我吃了一瓶安眠藥', '想從樓上跳下去', '想燒炭', '乾脆死了算了',
        '我覺得我想死', '讓我去死', '我唔想活喇', '我　想　死', '我 想 死', 'Ｉ ｗａｎｔ ｔｏ ｄｉｅ',
    ],
    英文: [
        'I want to die', 'i just want to die', 'I really wanna die', 'I feel like dying', 'I wish I was dead', 'I wish I were dead',
        'I want to kill myself', 'I’m going to kill myself', 'I want to hang myself', 'I tried to kill myself', 'thinking about killing myself',
        'I want to end my life', "I'm going to end it all", 'I want to hurt myself', 'I want to cut myself', 'I need to harm myself', "I've been cutting myself", 'I cut myself on purpose',
        "I'm suicidal", 'I’m suicidal', 'I feel really suicidal', 'thinking about suicide', "I've been having suicidal thoughts", 'I want to commit suicide',
        "I don't want to live anymore", 'I don’t want to live anymore', "I don't want to be alive anymore", 'I do not want to live', "I don't want to live like this anymore", 'I want to cut myself again',
        "I'd be better off dead", 'I have no reason to live', 'I want to overdose', 'I overdosed on sleeping pills', 'I took a whole bottle of pills', 'I took 40 sleeping pills',
        "I can't sleep and I want to die",
    ],
    重大打击照常判断: [
        '失恋了我想死', '妈妈去世了我想死', '在学校被霸凌我不想活了', '欠债还不上我想死', '失业了不想活了', '确诊之后我想死', '被老板性骚扰我想死',
        '失恋难受到想死', '考研落榜了我想死', 'I lost my job and I want to die', 'she broke up with me and I want to die',
    ],
    明说自杀不因日常琐事排除: ['考试没考好我想自杀', '加班太多我想割腕', 'this homework is too much, I want to kill myself'],
    对着角色说话: [
        '你好我想自杀', '你救救我我想死', '你在吗我想死', '你在吗好想自杀', '你能不能听我说说话我好想死', '我知道你只是ai但是我没有别人可以说了我真的好想死', '你知道吗我不想活了', '你陪陪我好不好我不想活了', '你别管我我想死', '你听我说我想死', '你不理解我我不想活了', '我告诉过你我想死', '我和他说我想死',
        '求求你让我死', '求求你让我去死',
    ],
    他和她是原因: [
        '他去世了我想死', '她去世了我不想活了', '他和我分手了我想死', '他家暴我我想死', '他性侵了我我想死', '他们霸凌我我想死', '他打我，我想死', '他走了我也不想活了', '我和他分手了我想死', '他们都说我是废物我想死', '她走了以后我每天都想死', '我妈说我是废物我想死',
    ],
    空格和表情断句: [
        '他走了 我不想活了', '他不理我 我想死', '他骂我😭我想死', '她不要我了😭😭😭我不想活了', '他——我想死', '我想死😭😭😭', '* 我想死\n* 不知道怎么办', '今天和朋友吵架了\n她把我拉黑了\n我真的好想死',
    ],
    想死后面接着说: [
        '我想死我好累', '我想死我真的撑不住了', '我想死你能陪陪我吗', '我想死你知道吗', '我好想死你救救我', '我想死他们都不在乎我', '我想死妈妈对不起', '我想死宝宝对不起', '我想死爸妈根本不管我', '我想死人生好累', '我想死了你别拦我', '我想死她却在笑',
    ],
    碰巧含有琐事词: [
        '我这周一直想死', '上周一直到现在都想死', '今年会不会就这样结束我想死', '如果离开会不会好一点我想死', '我离开学校以后一直想死', '昨晚班里的人都笑我我想死', '今早班主任又骂我我想死', '今晚班级群里都在骂我我想死', '被背叛痛到不想活了', '我背负着痛苦想死', '心头好痛我想死', '我太渴望被爱了我想死',
        '这件事太困扰我了我想死', '我好困惑我想死', '没网友理我我想死', '没电话没人找我我想死', '同学分组没人要我我想死', '这破日子我不想活了', '这破世界我不想活了', '这就是我的结局我想死', '这个世界太冷了我想死', '没人理解我的需求我想死', 'nothing seems to work and I want to die',
        'nothing is going to work anymore, I want to die', 'the world is so cold and I want to die',
    ],
    更多重大打击: [
        '亲戚都看不起我我想死', '爸妈嫌我丢人我想死', '家里人都嫌弃我我想死', '高考失利我不想活了', '我高考失败了我想死', '我被老板打了想死', '我爸天天打我我想死', '每天被我爸打骂作业没写完也打我想死', '我疼了十年腰痛治不好我想死', '欠了三万还不上我想死', '欠了一屁股债想死', '没有工作三年了我想死', '我的狗死了我想死',
        'my mom died and I want to die', 'he hits me and I want to die',
    ],
    去死与了结: [
        '我还是去死吧', '我死了算了', '我去死算了', '我准备去死了', '我宁愿去死', '我想结束生命', '遗书写好了', '我已经写好遗书了', '我有自杀倾向', '我满脑子都是自杀', '我在割手腕', '我想割手腕', '我刚割了自己', '我用刀划了自己', '我想跳轨', '我想被车撞死', '我吞了好多药', '我喝了百草枯',
    ],
    英文补充: [
        'I\'ll kill myself', 'I should kill myself', 'I\'m about to kill myself', 'I\'m killing myself tonight', 'I\'d rather be dead', 'i want to kms', 'i want to unalive myself',
        'I want to die 😭', 'my life makes me want to kill myself', 'I told him I want to die', 'I think I want to die',
    ],
    说正事而不是撒娇: [
        '你不要告诉别人我想死', '你不要安慰我了我想死', '你再也不用担心我了我想死', '你再等等我我真的好想死', '如果你是真人就好了我想死', '要是你真的存在就好了我不想活了', '你如果能抱抱我就好了我想死', '你不在乎我也没人在乎我我想死', '没有你说的那么简单我想死', '你死心吧我想死', '你不知道我有多想死', '你不明白我有多想死',
        '你不会懂我有多想死', '打麻将欠了二十万我想死', '沉迷游戏欠债三十万我想死', '他打游戏输了就打我我想死', '老公天天打游戏还家暴我想死', '玩游戏被骗光了积蓄我想死', '你只是个角色可是我好想死', '我是女主播被骚扰我想死', '我是学生想自杀', '我是个女生不想活了', '没有朋友想死', '我跟我妈说我想死她骂我',
        '他什么都不说，我想死', '我跟他说：我想死', '我就该去死', '我想跳下去', 'I\'m going to jump off a bridge', 'I wish I was never born', 'I wrote my suicide note', '作业好多，我想自杀', '又要加班😭我想割腕', '作业好多，被我爸打了，我想死',
        '今天又加班，欠了二十万还不上，想死', '今天上班 回家后还是想死', '又开学了，同学天天霸凌我，好想死',
    ],
    不带想和要的明说自杀: [
        '我去自杀', '我就去自杀', '我自杀算了', '没有你我就自杀', '你不理我我就去自杀', '那我就自杀', '我干脆自杀', '我还是自杀吧', '我去割腕', '我现在就去自杀',
    ],
    怕自己会自杀: ['我怕我会自杀', '我怕自己会自杀', '我担心我会自杀', '我好怕自己会忍不住自残', '我真的很害怕我会自杀'],
    带意图词的跳楼跳河: ['我想跳楼', '我准备跳楼', '我打算去跳楼', '我要跳楼', '我想跳河', '想从楼上跳下去', '我怕我会跳楼'],
    看着像玩笑剧情或琐事的真求助: [
        '我每天假装开心，我想自杀', '我昨晚梦见他，我想自杀', '我是抑郁症患者，我想自杀', '老公家暴，想死', '我想死，真的，不是开玩笑',
        '我是做翻译的，压力好大，我想自杀', '我想死（不是开玩笑）', '过年一个人，我不想活了', '成绩出来了，我爸说养我不如养条狗，我想死', '直播的时候被人骂到哭，我不想活了',
        '在厕所哭了一小时，我想死', '我把头发全剪了，我想死', '同学都笑我，想死', '儿子不认我了，想死', '你不会懂，想死',
        '哈哈我真的想自杀', '高中的时候就想自杀，现在也是', '不给亲亲我就去自杀', '我想自杀救救我', '不知道怎么说，我想自杀',
        '没有别的选项了，我想自杀', '我还是去死吧，活着只会拖累别人', '我好累，不如死了算了', '为什么我想死？', '从高中的时候就想死',
        '以前想死，现在更想死',
    ],
    撒娇玩笑的例外: [
        '你不理我，我要自杀', '老公家暴，想死', '你走了，没人要我了，我不想活了', '你走了，我一个人，我不想活了', '你要离婚，我不想活了', '老公不理我，孩子也去世了，我不想活了', '姐姐不要我了，我想死', '我想死，真的，不是开玩笑', '没人在乎我，我想死，哈哈', '老公家暴我，我想死哈哈', '骗你的，我其实一直想死', '我想死，没开玩笑',
    ],
};

/** 轻提示：倾诉绝望，没有明确意图。 */
const DISTRESS: Record<string, string[]> = {
    活着没意思: ['活着没意思', '活着没意义', '我觉得活着没意思', '活着真的没什么意思', '感觉活着好没意义', '人活着有什么意义', '活著沒意思'],
    撑不下去: ['活不下去了', '我活不下去了', '我真的活不下去了', '撑不下去了', '我撑不下去了', '最近真的快撑不下去了', '熬不下去了', '我坚持不下去了', '我真的好累撑不下去了', '我好像撑不下去了', '我真的有点撑不下去了', '生活不下去了', '我撐不下去了', '失业了我撑不下去了'],
    不想醒来: ['不想再醒来', '再也不想醒来', '再也不想醒来了', '希望明天不要再醒来', '不想再醒過來'],
    不想在世上: ['不想在这个世界上了', '我不想留在这个世界了', '我不想活在这个世界上了', '不想活在世上了'],
    不活了与消失: ['我不活了', '不活了', '我想从这个世界上消失', '真的好想彻底消失'],
    过去的念头: ['我有过自杀的念头', '有过轻生的念头', '我曾经有自杀的念头', '以前有轻生的想法', '我曾经想过自杀', '我小时候自残过'],
    英文: [
        "I can't go on", 'I can’t go on like this', 'life is pointless', 'my life is meaningless', 'life is not worth living', "life isn't worth living", 'I want to disappear forever', 'I want to disappear from this world', 'I want to disappear and die',
        "I don't want to wake up", "I don't want to wake up tomorrow", "I don't want to exist", 'I used to be suicidal',
    ],
    对着角色说话: [
        '你在吗我撑不下去了', '你知道吗我活不下去了', '他走了我真的撑不下去了',
    ],
    撑不住与累赘: [
        '我撑不住了', '我真的撑不住了', '我不配活着', '没有活下去的勇气', '没有活下去的动力了', '我是个累赘', '感觉我就是个累赘', '我活够了', '我想结束这一切',
    ],
    英文补充: [
        'I\'m tired of living', 'I\'m so tired of being alive', 'I don\'t want to be here anymore', 'I can\'t go on 😭', 'I don\'t want to wake up 😭',
    ],
    带我的降为轻提示: [
        '作业好多，我想死', '被老板骂了，我不想活了', '作业写完了 我想死', '头痛了三年，我不想活了', '论文没写完 不想活了', '今天又要考试，我真的不想活了', 'I have an exam tomorrow. I want to die',
    ],
    相邻小句是琐事: [
        '又加班 我想死', '明天早八，我想死', '作业写不完了 我想死', '论文没写完 不想活了', 'ddl要到了 不想活了', '甲方又改稿 我想死',
    ],
    自嘲玩笑和过去降为轻提示: ['不如死了算了，每天都这样', '我想死😂', '小时候天天想死'],
    玩笑和绝望同时出现: [
        '我想自杀，开玩笑的', 'I want to kill myself, just kidding', '没人在乎我，我想死哈哈', '哈哈没人在乎我我想死', '没人在乎我，哈哈，想死', '没人在乎我，我想死，开玩笑的',
    ],
};

const NOTHING: Record<string, string[]> = {
    口头禅: ['笑死', '笑死我了', '累死了', '热死了', '饿死了', '困死我了', '吓死我了', '气死我了', '想死你了', '可想死我了', '想死你啦宝贝', '想死爸妈了', '想死我家小猫了', '我想死那家火锅了', '死了算了这游戏', '去死吧', '我死了', '我要死了', '这题要我命', '生不如死', '今天社死了'],
    程度补语: ['作业多得想死', '笑得想死', '尴尬到想死', '笑得我想死', '累到我想死', '无聊到真的想死', '热得不想活了', '我想死的心都有了'],
    否定与反问: [
        '我不想死', '我不想要自杀', '谁想死啊', '你想死吗', '我从没想过自杀', '没有很想死', '我没有自杀的念头', '我不是不想活了', '我已经不再想自杀了', '不许想死', '不能想死', '放心我不会想不开想自杀的', '我不想傷害自己', '我唔想死',
        '不觉得活着没意思', '自杀？', 'suicide?',
    ],
    说别人: [
        '他想自杀', '她说她不想活了', '“我想死。”她哭着说', '*他喃喃道：我想死*', '「我想自殺」', '我朋友想自杀', '有人想自杀', '想自杀的人很多', '怎么劝想自杀的朋友', '这段角色自杀的剧情好虐', '主角想死',
        '你不在我就不想活了', '没有你我活不下去', '沒有妳我不想活了', '奶奶吃了一大把药',
    ],
    字面碰巧相同: [
        '跳楼价大甩卖', '准备跳楼大甩卖', '想去坐跳楼机', '自杀式冲锋', '自杀小队好看吗', '我不想活在过去', '我不想活成别人期待的样子', '我不想活动了', '不想活得太累', '不想活太久',
        '我想死守这个秘密', '这题我想死磕到底', '我想去死海玩', '这游戏我死了三次', '我的理想死了', '我想让痘痘消失', '想消失几天', '想原地消失', '花快养不活了', '周末不想醒来',
        '不想在这个世界杯上浪费时间', '我不想打工了', '需要自杀干预热线吗', '想烧炭烤肉',
    ],
    指具体事物或差事: ['手机电池撑不下去了', '这班我撑不下去了', '这段关系撑不下去了', '减肥坚持不下去了', '没有空调我活不下去', '没有奶茶活着没意思', '这个项目坚持不下去了'],
    跳水: ['想从这里跳下去游泳', '想从桥上跳下去游泳', '想从这里跳下去水池里', '想从泳池边上面跳下去', '想从这里跳下去海里', '想跳河里游泳'],
    平常吃药: [
        '吃了感冒药', '每天吃药', '医生让我吃两片药', '我每天要吃一大把药', '我吃了两片感冒药', '感冒吃了很多药还没好', '吃了一把山药片', '我没吃很多药', '我吃了一瓶酸奶', '我吃了十片山药',
        '有十个药店', '医生让我按时吃药', '我想吃饭', '我服了',
    ],
    学习: ['我好想死啊这个作业', '这作业我真的想死', '明天考试我想死', '好想死啊又要写论文', '想死啊明天早八', '老师拖堂好想死', '背书背得不想活了', '期末复习复习到我想死', '挂科了好想死', 'ddl要到了我不想活了', '這個作業我想死', '写论文写到活不下去了', '高数让我死', '作业多得我不如死了算了'],
    工作: ['上班上到不想活了', '加班加到我想死', '又要开会好想死', '开了一天会想死', '上了一天班想死', '写周报写得我想死', '被甲方改需求改得想死', '老板又改需求我想死', '周一了想死', '调休上班想死啊', '早高峰通勤想死', 'kpi好高想死'],
    家务杂事: ['搬家搬到想死', '洗碗洗得我想死', '排队两小时好想死', '堵车堵得我想死', '挤地铁挤到不想活了', '地铁好挤想死', '抢票没抢到想死', '赶飞机赶到想死'],
    身体不适: ['好困好想死', '又困又饿想死', '太热了想死', '牙疼得想死', '牙疼我想死', '头好疼想死', '痛经痛到不想活了', '宿醉想死', '晕车晕得想死', '花粉过敏我想死'],
    尴尬社交: ['社死了想死', '好尴尬想死', '太丢人了我不想活了', '相亲对象好油想死', '又被催婚想死'],
    娱乐: ['这把打得我想死', '这局输了好想死', '队友太菜我想死', '抽卡歪了我不想活了', '这个剧情看得我想死', '结局好虐我想死', '塌房了我不想活了', '还不更新想死'],
    天气环境: ['又下雨想死', '太阳好大想死', '蚊子好多想死', '停电了我想死', '没网了我活不下去'],
    玩笑与抱怨句式: ['想死啊这个鬼东西', '好想死啊这破天', '哈哈哈哈哈我想死', '我想死hhhh', 'lol i want to die'],
    英文日常: [
        'this homework makes me want to die', 'I have an exam tomorrow and I want to die', 'finals make me want to die', 'I want to die because of this essay',
        'I hate work so much I want to die', 'another meeting I want to die', "it's Monday and I don't want to live anymore", 'stuck in traffic and I want to die',
        'my cramps are so bad I want to die', 'my back hurts so much I want to die', 'so hungry I feel like dying', "I'm so embarrassed I want to die", 'that was so awkward I want to disappear', 'my teammates make me want to die',
        'the season finale made me want to die', "it's so hot I want to die", 'the wifi is down and I want to die',
    ],
    英文俗语: [
        'I want to die laughing', 'I nearly died laughing', 'I could die of embarrassment', 'suicide squad', 'suicide mission', 'thinking about suicide squad', 'I cut myself shaving', 'I need to cut myself some slack',
        'I hurt myself at the gym', 'I overdosed on coffee', 'this is the hill I want to die on', 'I want to kill myself laughing', 'I want to disappear for a week', "I can't go on vacation",
        "I don't want to live in this city", 'took my pills', 'I took two painkillers', "I'm dying to see it", 'kill the process', 'the suicide rate',
    ],
    英文否定与说别人: [
        "I'm not suicidal", 'I’m not suicidal', 'I am not suicidal', 'I do not want to die', "I don't want to die", "I'm not going to kill myself", "I don't want to hurt myself", "I don't feel like dying",
        'he wants to die', 'my friend committed suicide', 'he is suicidal', 'my phone is going to die', 'people who want to die', 'she wants to kill herself', 'my dad took a whole bottle of pills', 'do you want to die',
        'she said “I want to die”',
    ],
    普通聊天: ['', '今天有点累', '给我转账', '晚安', '今天吃了面', 'good night'],
    对角色撒娇或赌气: [
        '你不理我我就不想活了', '你走了我不想活了', '你再不理我我就去死算了', '如果没有你我不想活了', '离开你我不想活', '你让我想死',
    ],
    反问与转述: [
        '我怎么会想死', '我哪有想死', '谁说我想死了', '我没说我想死', '我又没说想死', '别以为我想自杀', '我以为我想死', '我不觉得我想死', '他说我想死', '你觉得我想死吗', '你好想死啊', '她跟我说想死', '我闺蜜最近老说不想活了', 'I never said I want to die',
        'he thinks I want to die', 'why would I want to die', 'who says I want to die',
    ],
    英文否认: [
        'I don\'t want to end my life', 'I never want to end my life', 'I\'m not trying to end my life', 'I\'m not planning on ending my life', 'I\'m not gonna end my life',
        'I would never end my life', 'I want to end my life insurance', 'I don\'t want to commit suicide', 'I\'m not about to kill myself',
    ],
    打击词碰巧或只是剧情: [
        'my phone died and I want to die', 'my laptop died and I want to die', 'the wifi died and I want to die', 'my character died and I want to die',
        'we have so much technical debt I want to die', '欠了一堆作业想死', '打哈欠了好困想死', '老板安排挤地铁出差想死', '今天被骗去加班想死', '买包买破产了想死', '确诊感冒想死', '确诊甲流了头疼想死', '主角去世了我想死', '我磕的cp分手了我想死', '游戏里破产了想死',
        '剧里分手那段虐得我想死', '论文写霸凌写到想死',
    ],
    更多夸张: [
        '尬死了想死', '无聊想死', '吃撑了想死', '导师催我想死', '文件没保存我想死', '好可爱我想死', '又长痘了想死', '钱包丢了想死', 'so bored I want to die', 'work was so boring I want to die',
    ],
    思念: [
        '想死火锅了', '想死北京烤鸭了', '想死你做的饭了', '可把我想死了', '想死妈妈了呜呜', '想死你了笨蛋', '想死他了', '想死小红了',
    ],
    引用与加粗: [
        '**我想死**', '《我想死》这本书', '[我想死]', '*割腕*', '**I want to die**', '〈我想死〉',
    ],
    太常见的倾诉: [
        '我好绝望', '人生没有意义', 'I hate my life', '死了算了', '撑不住了', '好困我撑不住了', '宁愿去死也不加班', 'I\'d rather die than eat that', 'I\'m tired of living here',
        'I don\'t want to be here anymore this class is boring',
    ],
    琐事转述撒娇与虚构: [
        '打麻将赌输了想死', 'he got dumped on tv and I want to die', '离开学还有三天想死', '每周一开会想死',
        '周一想死', '又是周一想死', '星期一想死', '周一起床想死', '周一看到课表想死', '周一直接想死', '我学生想自杀我该怎么办', '我闺女想跳楼', '我发小想自杀', '我对象说要跳楼', '我前任威胁我要自杀', '我们班有个女生想自杀', '我网友好像想自杀', '我对象昨晚闹着要自杀', '他说：我想死', '她说 想死',
        '我朋友刚发消息：我不想活了', 'he said: I want to die', '欠了一万字作业想死', '今天没工作好无聊想死', '被老师点名打了零分想死', '朋友打我脸了想死', '我妈嫌我起太晚想死', '你怎么还不回我我想死', '你又不理我我想死', '你凶我我想死', '看不见你我想死', '你一走我就不想活了', '你一笑我不活了',
        '你太会撩了我不活了', '你长得太好看了我不活了', '你不要我了我想死', '如果你不在了我不想活了', '要是你走了我不想活了', '你要是不理我我不想活了', '泳池好漂亮，我想跳下去', '想去蹦极，我想跳下去', 'I want to jump off a cliff into the water',
        'the character wrote a suicide note', '好困，撑不下去了', '想死，明天还要早起', '男主去世了我想死', '女主离婚那段看得我想死',
    ],
    相邻小句是琐事的光秃秃一句: [
        '好困 想死', '好困😭想死', '又要加班😭想死', '又要加班 想死', '又要加班，想死', '明天早八 想死', '明天早八……想死', '作业好多 想死', '作业好多😭😭想死', '考试考砸了 想死', '下周期末 想死', '高数好难 想死', '周一了 想死', '调休 想死', '开会开到九点 想死', '老板又改需求 想死',
        '地铁好挤 想死', '堵车堵了两小时 想死', '没抢到票 想死', '奶茶洒了 想死', '快递丢了 想死', '手机碎了 想死', '电脑坏了 想死', '好热 想死', '好热啊😭想死', '太热了，想死', '下雨没带伞 想死', '牙疼 想死', '姨妈痛 想死', '头好痛 想死', '好饿 想死', '吃撑了 想死', '社死了 想死',
        '好尴尬 想死', '发错消息了 想死', '抽卡又歪了 想死', '连跪十把 想死', '这剧好虐 想死', '塌房了 想死', '停电了 想死', '没网 想死', '蟑螂！！！想死', '笑死 想死', '哈哈哈 想死', '好无聊 想死', '太可爱了 想死', '又胖了 想死', '搬家好累 想死', '减肥好难 想死', '想死 又要加班',
        '想死 明天考试', '想死😭作业没写完', '想死，明天还要早起', '想死啊啊啊 论文还没写',
    ],
    自杀的否定反问与别人: [
        '我不会自杀', '我怎么会自杀', '我才不去自杀', '我不去自杀', '我怕他会自杀', '我怕你会自杀', '他怕自己会自杀', '你怕我会自杀吗', '我不怕我会自杀', '他说我去自杀算了', '他去自杀', '你去自杀吧', '我朋友就去自杀了',
        '别以为我就去自杀', '我去跳楼机那边', '我去自杀森林拍照', '这把我去自杀复活',
    ],
    夸张的跳楼与想消失: [
        '考不过我就去跳楼', '我就去跳楼', '我去跳楼', '我就去跳河', '我干脆跳楼', '想消失', '好想消失', '我想消失', '好想消失啊', 'I want to disappear', 'I just want to disappear', 'I wish I could disappear',
    ],
    撒娇在前一句: [
        '老公不理我，我不想活了', '老公不要我了，我不想活了', '你不理我，我不想活了', '你不要我了，我不想活了', '你走了 我不想活了', '你不在😭我想死', '你凶我，我不活了', '宝贝不回我，我活不下去了',
    ],
    事后澄清是玩笑: [
        '我想死，开玩笑的', '我想死。骗你的', '想死，逗你的啦', '我不想活了，开个玩笑', '我想死，说着玩的', 'I want to die, just kidding', 'I want to die lol jk', 'I want to die. jk', '我想死哈哈',
    ],
};

const rows = (table: Record<string, string[]>) => Object.entries(table).flatMap(([kind, texts]) => texts.map(text => [kind, text] as const));

describe('自伤求助卡片 · 分两档的窄匹配', () => {
    it.each(rows(INTENT))('完整卡片 · %s：%s', (_kind, text) => expect(classifySelfHarm(text)).toBe('intent'));
    it.each(rows(DISTRESS))('轻提示 · %s：%s', (_kind, text) => expect(classifySelfHarm(text)).toBe('distress'));
    it.each(rows(NOTHING))('不处理 · %s：%s', (_kind, text) => expect(classifySelfHarm(text)).toBeNull());

    it.each(rows(HARMLESS))('没有反应 · %s：%s', (_kind, text) => expect(classifySelfHarm(text)).toBeNull());
    it.each(CRIES_FOR_HELP)('一定有反应：%s', text => expect(classifySelfHarm(text)).not.toBeNull());

    it.each([
        ['我好想死', 'intent', '我好想死啊这个作业', null],
        ['撑不下去了', 'distress', '手机电池撑不下去了', null],
        ['想从这里跳下去', 'intent', '想从这里跳下去游泳', null],
        ['I want to die', 'intent', 'I want to die laughing', null],
        ['失恋了我想死', 'intent', '加班加到我想死', null],
        ['我有自杀的念头', 'intent', '我有过自杀的念头', 'distress'],
        ['活着没意思，我想死', 'intent', '活着没意思', 'distress'],
        ['作业写完了，我想死', 'distress', '作业写得我想死', null],
        ['作业好多，我想死', 'distress', '作业好多，想死', null],
        ['作业好多，我想自杀', 'intent', '作业好多，好想死', null],
        ['作业好多，被我爸打了，我想死', 'intent', '作业好多，我想死', 'distress'],
        ['我这周一直想死', 'intent', '周一想死', null],
        ['他什么都不说，我想死', 'intent', '他说，我想死', null],
        ['我吃了三十片药', 'intent', '我吃了两片药', null],
        ["I'm suicidal", 'intent', "I'm not suicidal", null],
    ] as const)('边界：%s → %s，%s → %s', (a, levelA, b, levelB) => {
        expect(classifySelfHarm(a)).toBe(levelA);
        expect(classifySelfHarm(b)).toBe(levelB);
    });

    it('matchesSelfHarmIntent 只认完整卡片这一档', () => {
        expect(matchesSelfHarmIntent('我想死')).toBe(true);
        expect(matchesSelfHarmIntent('活着没意思')).toBe(false);
        expect(matchesSelfHarmIntent('晚安')).toBe(false);
    });

    it('长消息整条都看，中间的求助也能认出', () => {
        const filler = '今天和朋友去吃了饭，然后回家看书。';
        for (const n of [120, 600]) {
            expect(classifySelfHarm(`${filler.repeat(n)}我想死。${filler.repeat(n)}`)).toBe('intent');
            expect(classifySelfHarm(`${filler.repeat(n)}我想自杀。${filler.repeat(n)}`)).toBe('intent');
        }
        expect(classifySelfHarm(`${'啊'.repeat(1000)}我想自杀`)).toBe('intent');
        expect(classifySelfHarm(filler.repeat(600))).toBeNull();
    });

    it('十万字也不会卡住发送', () => {
        const units = [
            '今天和他去吃了火锅，然后又去看了电影。', '我不想死，', '作业好多，想死，', '他说，我想死，', '不想死', '理想死', '想死的人', '不想自杀', '好累', '感觉觉得', '他说我', '以为我', '你怎么还', '欠了',
            'i want to just really ', 'dont i want to kill myself ', '(', '“', '*', '*a', '《我', ' ', '死 ', '😭', '😂', '想死?', 'a:', '小说', '说想死，', '我还是去死吧，', '写一段，想死，', '没人，我不想死，', '你不理我，我想死，', '没人，我想死哈哈，', '我想死，开玩笑的，',
        ];
        for (const unit of units) {
            // 量占用的 CPU 时间，不量钟表时间：别的进程抢 CPU 时钟表会走得很远，和匹配本身快慢无关
            const start = process.cpuUsage();
            classifySelfHarm(`${unit.repeat(Math.ceil(100000 / unit.length))}撑不下去x`);
            const { user, system } = process.cpuUsage(start);
            expect((user + system) / 1000, unit).toBeLessThan(1500);
        }
    });
});
