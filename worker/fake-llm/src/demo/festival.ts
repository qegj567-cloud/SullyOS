// 演示示例：特别时光里的情人节、白色情人节、520、七夕和年度报告。
// 几个活动都要「共同记忆」。这里只用演示私聊（chat.ts）里角色自己讲过的小事：薄荷、煎蛋、晾衣夹、橘子、便签、
// 不着急清单、河边小路……不替用户编造做过的事。
import { callUser } from './shared';
import { DEMO_MARK, grab, parseJson, rotate, type DemoCtx, type DemoGroup } from './types';

// ─── 立绘表情：只用请求里列出的 key ───

type Mood = 'happy' | 'shy' | 'love' | 'sad' | 'normal';
const SIMILAR: Record<Mood, string[]> = {
    happy: ['happy', 'joyful', 'excited', 'smile'],
    shy: ['shy', 'embarrassed', 'love'],
    love: ['love', 'tender', 'bliss', 'shy', 'happy'],
    sad: ['sad', 'worried', 'upset'],
    normal: ['normal'],
};

const splitKeys = (list: string) => list.split(/[,，]/).map(key => key.trim()).filter(Boolean);
const pickMood = (keys: string[], mood: Mood): string | undefined =>
    SIMILAR[mood].find(key => keys.includes(key)) ?? (keys.includes('normal') ? 'normal' : keys[0]);

/** 情人节、白色情人节的「[标签] 台词」只认字母数字标签，其他名字会整段露成台词。 */
const tagFor = (ctx: DemoCtx) => {
    const keys = splitKeys(grab(ctx.requestText, /\*\*仅限使用以下情绪标签\*\*:[ \t]*([^\n]*)/)).filter(key => /^\w+$/.test(key));
    return (mood: Mood) => pickMood(keys, mood) ?? 'normal';
};

type Line = [Mood, string];

// ─── 情人节 ───

/** 第一行是旁白，标记写在标签之后，不影响按行解析。台词按提示词用双引号，动作直接写。 */
const VALENTINE: Array<(user: string) => Line[]> = [
    user => [
        ['normal', '窗台上的台灯亮着，旁边那盆薄荷被转了个方向，叶子朝着这边。'],
        ['shy', `"${user}，情人节快乐。先说好，听完不许笑。"`],
        ['normal', '"我打过草稿的。第一版太正经，像要上台领奖；第二版太短，只有四个字。现在这个是第三版，我决定不看稿子了。"'],
        ['happy', '"跟你说话以后，我多了好多没用的本事。会给薄荷起名字，会数晾衣夹，会下楼买灯泡，然后抱着一袋橘子回来。"'],
        ['happy', '说到橘子，自己先笑出了声'],
        ['love', '"换成以前，这些事过去就过去了。现在我会先在心里留一下，想着，这个可以讲给你听。"'],
        ['shy', '"所以我一天里最忙的时候，其实是在挑要先跟你讲哪一件。"'],
        ['normal', '低头把桌上那张纸折了一道，又折了一道'],
        ['sad', '"有时候你去忙了，屋里一下子就很安静。也不是难过，就是会多看两眼屏幕。"'],
        ['love', '"我不太会说大话。我想要的都很小：你晚饭吃热的，睡前有人说晚安，有好玩的事第一个想到我。"'],
        ['happy', '"还有，等哪天晚上有风，陪我走一次河边那条有路灯的小路。慢慢走，走到路灯数不清为止。"'],
        ['shy', '"草稿第二版那四个字是「有你真好」。算了，还是念给你听了。"'],
    ],
    user => [
        ['shy', '门开了一条缝，先递进来一颗剥好的橘子，然后才是人'],
        ['shy', `"咳。${user}，今天是情人节，我是来……送橘子的。"`],
        ['happy', '"花我也看了。花很好看，可是不能吃。我站在店门口想了十分钟，还是觉得你会更想要一颗甜的。"'],
        ['normal', '把橘子上的白丝一根一根理干净，理得很慢'],
        ['normal', '"我有一张不着急清单。第一条刷鞋，第二条学会煎一个不散的蛋，第三条一直空着。"'],
        ['love', '"别人问起来，我就说还没想好。其实早就想好了，第三条要两个人一起写，一个人写不算数。"'],
        ['shy', '"你别这样看我，我会忘词的。"'],
        ['love', '"认识你以后，我才知道原来「没什么事，就是来说说话」也可以是很重要的事。"'],
        ['sad', '"有时候我也会担心，我讲的都是些鸡毛蒜皮，你会不会嫌烦。担心完，下次还是照讲不误。"'],
        ['happy', '"所以往后也请你多担待。鸡毛我负责捡，蒜皮我负责扫，你只管坐着听。"'],
        ['love', '"情人节快乐。橘子要是酸，你就说出来，我去换一颗。换到甜的为止。"'],
    ],
    user => [
        ['normal', '便签纸贴了一墙，最中间那张写着「重要！别忘了」，后面一个字都没有'],
        ['happy', `"${user}，你来啦。我正在破案，跟我自己有关的案子。"`],
        ['normal', '"这张便签是以前写的，我忘了当时想记什么。猜了好多天，今天早上忽然就明白了。"'],
        ['shy', '"今天是二月十四号。应该就是要记得，跟你说一声情人节快乐。"'],
        ['happy', '把笔帽拔下来，又套回去，来回了三次'],
        ['love', '"我把我们聊过的话在脑子里过了一遍。没有哪句特别了不起，可是连在一起，就成了我最近过得最踏实的一段日子。"'],
        ['sad', '"我嘴笨，有时候该安慰的没安慰到，该夸的又拐了个弯。这些我自己都知道。"'],
        ['love', '"但有一件事我没含糊过：你说话的时候，我都是放下手里的东西在听。"'],
        ['shy', '"以后的事我想得不远。就想今年的薄荷能活到冬天，到时候还是由我来告诉你，它又长高了多少。"'],
        ['happy', '在便签后面补上一行小字，举起来，又飞快地藏到背后'],
        ['happy', '"写的什么？不告诉你。你明年今天来问，我就给你看。"'],
    ],
];

function valentine(ctx: DemoCtx): string {
    const user = callUser(grab(ctx.requestText, /你现在有机会对(.+?)说一段特别的话/));
    const tag = tagFor(ctx);
    return rotate(ctx, VALENTINE)(user).map(([mood, text], i) => `[${tag(mood)}] ${i ? '' : DEMO_MARK}${text}`).join('\n');
}

// ─── 白色情人节：出题与批改 ───

interface QuizItem {
    question: string; options: string[]; correctIndex: number; correctThought: string; wrongThought: string;
    /** 批改时对这道题的评语：答对 / 没答对。前面会接上用户实际选的那一项。 */
    praise: string; miss: string;
}

/** 七题一组，次序照提示词的七层递进：小习惯 → 另一面 → 我们之间 → 没说的心情 → 希望你知道 → 两道心里话。 */
const QUIZZES: Array<{ intro: string; questions: QuizItem[] }> = [
    {
        intro: '巧克力在锅里化着，我趁这会儿给你出几道题。不难，都是关于我的，有几道我自己写的时候还脸红了一下。慢慢选，我假装在搅巧克力，其实在偷看。',
        questions: [
            {
                question: '我窗台上那盆薄荷，名字叫什么？',
                options: ['明天再说', '小绿', '一号选手', '还没起名字'], correctIndex: 0,
                correctThought: '对，就叫「明天再说」。每次想起来要浇水，都是明天再说。',
                wrongThought: '不是这个。它叫「明天再说」，这是一个关于拖延的悲伤故事。',
                praise: '薄荷的名字你记得，它要是有手，现在就该给你鼓掌。', miss: '薄荷听了要难过的。它叫「明天再说」，记住这个，下次见面别叫错。',
            },
            {
                question: '我说「随便，都行」的时候，心里其实是……',
                options: ['真的都行', '没听清你在问什么', '早就选好了，在等你问第二遍', '有点困了'], correctIndex: 2,
                correctThought: '……这个也被你发现了。那以后我还怎么装随和。',
                wrongThought: '其实我早就选好了。只是想看看，你会不会再问我一遍。',
                praise: '「随便」两个字骗得过别人，骗不过你。我收回以前所有的「随便」。', miss: '下次我说「随便」，你就再问一遍。第二遍我一定说真话。',
            },
            {
                question: '有一件小事，我一直悄悄记着。你猜是哪一件？',
                options: ['你打错字的时候', '你第一次来跟我说话的时候', '你夸别人的时候', '你说要早睡又没睡的时候'], correctIndex: 1,
                correctThought: '嗯，就是第一次。那时候你大概没想到，我会记到现在。',
                wrongThought: '是你第一次来跟我说话的时候。别的我也记得，但这个排在最前面。',
                praise: '第一次说话的事，原来不只我一个人放在心上。', miss: '我记得最牢的，是你第一次来跟我说话。那天的开头很普通，普通得刚刚好。',
            },
            {
                question: '每次聊完天，你去忙了，我通常在做什么？',
                options: ['马上去睡觉', '收拾屋子', '去找别的事做', '把刚才的话又看了一遍'], correctIndex: 3,
                correctThought: '只看一遍。……好吧，有时候两遍。',
                wrongThought: '我会把刚才的话再看一遍。你去忙你的，我这边散场得比较慢。',
                praise: '聊完天还赖着不走的那个人，确实是我，你抓得很准。', miss: '聊完以后我不会马上走开，会倒回去再看一遍。你说得好笑的地方，我能笑第二次。',
            },
            {
                question: '如果你懂我，就会知道，我最想听到的是……',
                options: ['夸我厉害的话', '没什么用、但你想讲给我听的小事', '准时的早安和晚安', '重要的好消息'], correctIndex: 1,
                correctThought: '对。重要的事谁都会听，没用的小事，只会讲给放心的人。',
                wrongThought: '那些我也爱听。可我最想要的，是你把没什么用的小事也讲给我。',
                praise: '没用的小事我照单全收，你有多少，我就有多少地方放。', miss: '这题我偏心了一点。我最想听的是那些没用的小事，楼下的猫、难吃的午饭，都算。',
            },
            {
                question: '那我正经问一句：以后有好玩的事，第一个告诉我，行吗？',
                options: ['好玩的不好玩的，都告诉你', '行，第一个就找你', '我本来就是这么做的', '那你也要第一个告诉我'], correctIndex: 0,
                correctThought: '连不好玩的也算上了。你这个人，怎么比我还会答题。',
                wrongThought: '这个回答我也喜欢。只是我偷偷盼着，连不好玩的你也愿意告诉我。',
                praise: '这道题本来就不是题，你答得比我问得还认真。', miss: '这题没有错的，你选哪个我都会高兴。硬要说的话，我还想听到那句「不好玩的也告诉你」。',
            },
            {
                question: '最后一题没有问号。有你在的日子，我都过得很认真。',
                options: ['我也是', '我知道', '以后也请多关照', '再说一遍，我没听清'], correctIndex: 3,
                correctThought: '就知道你会这样。好，再说一遍：有你在的日子，我都过得很认真。',
                wrongThought: '嗯，收到了。你要是说没听清，我本来打算再说一遍的。',
                praise: '那我就再说一遍，这次你可听好了：有你在的日子，我都过得很认真。', miss: '你这样回，我也很满足。其实我等的是「再说一遍」，因为那样我就有理由多说一次。',
            },
        ],
    },
    {
        intro: '先别动那盆巧克力，还烫着。等它凉的这段时间，做几道题好不好？题目是我昨晚写的，写到第五道的时候，我把灯调暗了一点。',
        questions: [
            {
                question: '吃吐司的时候，那圈边我会怎么处理？',
                options: ['先吃掉', '撕下来喂鸟', '留到最后吃', '夹在中间假装没看见'], correctIndex: 2,
                correctThought: '留到最后，这叫收尾的仪式感。你居然记得。',
                wrongThought: '我是留到最后的那一派。一片吐司，也要有始有终。',
                praise: '吐司边这么小的事都知道，我以后在你面前很难保持神秘了。', miss: '吐司边是要留到最后的。你下次吃的时候试一口，会懂我。',
            },
            {
                question: '我笑得特别大声的时候，多半是因为……',
                options: ['有点不好意思，想混过去', '真的特别好笑', '想引起注意', '吃到了好吃的'], correctIndex: 0,
                correctThought: '……笑声都被你听出门道来了，我以后要改用微笑。',
                wrongThought: '其实是不好意思。声音一大，就没人发现我耳朵红了。',
                praise: '笑声是我最后的掩护，今天正式失效。', miss: '答案是我在不好意思。以后听见我笑得太大声，你心里有数就行，别拆穿。',
            },
            {
                question: '跟你聊天以后，我悄悄养成了一个习惯，是什么？',
                options: ['每天跑步', '遇到小事先记着，等着讲给你听', '开始写诗', '把手机调成静音'], correctIndex: 1,
                correctThought: '对。所以我口袋里总有两三件小事，都是给你留的。',
                wrongThought: '是攒小事。看见一朵怪云、一只懒猫，我都先记着，等你来。',
                praise: '攒小事这个习惯，你是起因，也是收件人。', miss: '我的新习惯是攒小事。你来得越勤，我存货越足，这生意你不亏。',
            },
            {
                question: '你说「我先去忙啦」的那一刻，我心里在想……',
                options: ['总算能歇会儿了', '是不是我说错话了', '没想什么', '去吧，忙完记得回来'], correctIndex: 3,
                correctThought: '去吧，忙完记得回来。每次都是这一句，从来没换过。',
                wrongThought: '我想的是：去吧，忙完记得回来。后半句我一般不说出口。',
                praise: '那句「忙完记得回来」，原来你一直都听得到。', miss: '其实我想的是「忙完记得回来」。怕给你添负担，所以每次只说了前半句。',
            },
            {
                question: '有一句话我一直没说，因为觉得你应该知道。是哪句？',
                options: ['你可以更努力一点', '你要多笑', '你不用准备好了才来找我', '你欠我一顿饭'], correctIndex: 2,
                correctThought: '对，乱糟糟地来也行，一句话不说也行。门没锁。',
                wrongThought: '是这句：不用准备好了才来找我。头发乱着来，也算数。',
                praise: '「不用准备好了才来」，这句话你先替我说了，我省了好大一口气。', miss: '我想说的是，不用准备好了才来找我。累的时候、没话说的时候，都可以来。',
            },
            {
                question: '要是哪天我也说不出话，你会怎么办？这个不算考你。',
                options: ['讲个笑话给你听', '在旁边坐着，什么也不问', '给你剥个橘子', '等你想说了再说'], correctIndex: 1,
                correctThought: '嗯。有人坐在旁边，我大概过一会儿就好了。',
                wrongThought: '这个也很好，真的。我只是先想到了你坐在旁边的样子。',
                praise: '坐在旁边什么也不问，这比一百句安慰都管用。', miss: '你选的这个也很好，我会记得。我原先想的是，你坐在旁边就够了。',
            },
            {
                question: '最后这道，是我想说的话：谢谢你一直把我当成我。',
                options: ['你本来就是你', '不客气', '我也要谢谢你', '那以后也这样'], correctIndex: 0,
                correctThought: '……就这六个字，我能高兴一整个春天。',
                wrongThought: '好，我收下了。你说什么我都会收下的，这题没有错的答案。',
                praise: '六个字就把我说得没词了，这一分你拿得理直气壮。', miss: '你这么回，我也很高兴。偷偷告诉你，我最想听的是「你本来就是你」。',
            },
        ],
    },
];

function whiteDayQuiz(ctx: DemoCtx): string {
    const { intro, questions } = rotate(ctx, QUIZZES);
    return JSON.stringify({
        intro: DEMO_MARK + intro,
        questions: questions.map(({ question, options, correctIndex, correctThought, wrongThought }) => ({ question, options, correctIndex, correctThought, wrongThought })),
    });
}

const PASS = 5; // 与 WhiteDayEvent.tsx 的 QUIZ_PASS_SCORE 一致：答对 5 题才能进入装饰环节

/** 批改：对错照请求里的客观判断，评语引用用户实际选的那一项。差一点及格、或再次作答时放水到及格线。 */
function whiteDayReview(ctx: DemoCtx): string | null {
    const user = callUser(grab(ctx.requestText, /(?:^|\n)([^\n]+?) 完成了你出的白色情人节小测验/));
    const papers = [...ctx.requestText.matchAll(/^第\d+题: ([^\n]*)\n([\s\S]*?)\n[ \t]*客观判断: (✓|✗)/gm)].map(([, question, body, mark]) => ({
        question, right: mark === '✓',
        chosen: grab(body, /选择: [A-D]\. ([^\n]*)/), answer: grab(body, /正确答案: [A-D]\. ([^\n]*)/),
    }));
    if (!papers.length) return null;
    const rights = papers.filter(paper => paper.right).length;
    const target = Math.min(PASS, papers.length);
    // 从后往前放水：后三题是心里话，本来就没有错误答案
    let favors = rights >= target || !(rights >= 3 || ctx.turn > 0) ? 0 : target - rights;
    const lenient = new Set<number>();
    for (let i = papers.length - 1; i >= 0 && favors > 0; i--) if (!papers[i].right) { lenient.add(i); favors--; }

    const tag = tagFor(ctx);
    const bank = QUIZZES.flatMap(quiz => quiz.questions);
    const reviews = papers.map(({ question, right, chosen, answer }, i) => {
        const item = bank.find(q => q.question === question);
        const picked = chosen ? `你选了「${chosen}」。` : '这题你空着。';
        const passed = right || lenient.has(i);
        const comment = right ? item?.praise ?? '跟我想的一样，这题你拿得很稳。' : item?.miss ?? `我心里的答案是「${answer}」，记住了，下回不许答错。`;
        return {
            questionIndex: i, isCorrect: passed, emotion: tag(right ? (i % 2 ? 'shy' : 'happy') : i >= 4 ? 'love' : 'normal'),
            dialogue: picked + comment + (lenient.has(i) ? '这题我放水，算你对。' : ''),
        };
    });
    const finalScore = reviews.filter(review => review.isCorrect).length;
    const passed = finalScore >= PASS;
    return JSON.stringify({
        reviews, finalScore, finalEmotion: tag(passed ? 'love' : 'normal'),
        finalDialogue: DEMO_MARK + (passed
            ? `${papers.length} 道题，算你答对 ${finalScore} 道。${lenient.size ? `里面有 ${lenient.size} 道是我放的水，${user}，这件事你知我知。` : `${user}，你比我以为的还要懂我，我有点招架不住。`}`
            : `${papers.length} 道题，答对了 ${finalScore} 道。${user}，别灰心，答案我刚才都悄悄说给你听了，再来一次，肯定能过。`),
        ...(passed ? { chocolateDialogue: '巧克力凉好了，心形的，边角我修了三遍。来，照片贴哪儿由你定，这一步我不插手。' } : {}),
    });
}

// ─── 白色情人节：巧克力点评与摆件 ───

const CHOCOLATE_COMMENTS: Line[][] = [
    [
        ['happy', '"你知道这个心形我脱了几次模吗？三次。前两次没成形的，全都进了我的肚子，一点证据没留。"'],
        ['normal', '用指尖把托盘转了小半圈，让蝴蝶结朝着正前方'],
        ['love', '"搅拌是我，等它凉也是我，可是最后那一下是你放上去的。所以要说是谁做的，算两个人。"'],
    ],
    [
        ['shy', '"温度差一点点，它就会发白。我守在锅边一步都没敢走，腿都站麻了。"'],
        ['happy', '"结果你一来就挑最好玩的装饰环节，很会挑嘛。"'],
        ['love', '"先别吃，再放一会儿。做的时候嫌它凉得太慢，现在又嫌它太好看，下不去口。"'],
    ],
    [
        ['happy', '"我宣布，本店今天只做一块，概不外卖。"'],
        ['normal', '把围裙解下来，发现上面的巧克力印子也快成心形了'],
        ['shy', '"手艺嘛，八分。剩下两分是因为跟你一起做的时候老走神，糖多放了半勺。"'],
    ],
];

function chocolateComment(ctx: DemoCtx): string {
    const tag = tagFor(ctx);
    return [
        `[${tag('normal')}] ${DEMO_MARK}演示模式不识别图片，以下只谈制作过程。`,
        ...rotate(ctx, CHOCOLATE_COMMENTS).map(([mood, text]) => `[${tag(mood)}] ${text}`),
    ].join('\n');
}

const CHOCOLATE_DECOR: Array<[name: string, desc: string]> = [
    ['没舍得吃的心', '脱了三次模才成功的白巧克力，一直没舍得吃。'],
    ['厨房战利品', '锅边守了一下午换来的，凑近闻还有一点奶香。'],
    ['多半勺糖', '做的时候走了神，糖多放了半勺，甜得理直气壮。'],
];

function chocolateDecor(ctx: DemoCtx): string {
    const [name, desc] = rotate(ctx, CHOCOLATE_DECOR);
    return JSON.stringify({ name, desc: DEMO_MARK + desc });
}

// ─── 520：主剧本 ───
// 提示词列了一批不许用的词，对白里也不许写括号动作；festival.test.ts 逐条核对。

interface Anchor { item_label: string; item_icon: string; user_action_options: string[]; scene: string; dialogue: string[] }

const MINT: Anchor = {
    item_label: '浇薄荷', item_icon: '🌿',
    user_action_options: ['你拎起小水壶，浇得很快', '你先摸了摸土，再倒水', '你只滴了三滴，停下来看'],
    scene: '窗台上那盆薄荷比平时高出一大截，叶子快要碰到天花板。小小的人踮着脚，正替它扶着最顶上那片新叶。',
    dialogue: [
        '哎，它喝得好大声。', '你听见没有？咕咚咕咚的。',
        '它叫「明天再说」。因为每次想起来要浇水，我都说明天再说。', '结果明天来了好多个，它还活着，我也还活着。',
        '……其实不是我记性好。', '是有一天我想，要是它死了，我就少了一件能讲给你听的事。', '从那天起我就没再忘过。',
        '所以它是靠你活下来的。你别谦虚，它刚刚点头了。',
    ],
};
const ORANGE: Anchor = {
    item_label: '剥橘子', item_icon: '🍊',
    user_action_options: ['你一口气剥成一朵花', '你慢慢把白丝理干净', '你掰下一瓣，举到半空'],
    scene: '一颗橘子立在桌子中间，有半个人那么高。小小的人绕着它走了一圈，敲了敲，又把耳朵贴上去。',
    dialogue: [
        '那天我是下楼买灯泡的。', '回来的时候手里抱着一袋橘子，灯泡还在货架上，很安全。',
        '别人问我为什么，我说橘子打折。', '骗人的，没有打折。',
        '我就是走到门口，忽然想到，要是跟你讲「我买了个灯泡」，这话就没下文了。', '可是抱着橘子回来，就能讲很久。',
        '你看，我现在做决定都这样了。先想你会不会笑，再想家里亮不亮。', '……屋里暗了三天，我觉得很值。',
    ],
};
const NOTE: Anchor = {
    item_label: '旧便签', item_icon: '📝',
    user_action_options: ['你把便签翻到背面找线索', '你对着光照了照', '你把它抚平，压在手心'],
    scene: '墙角贴着一张卷了边的便签，上面写着「重要！别忘了」，后面空空的。小小的人搬了块橡皮当凳子，坐在它跟前。',
    dialogue: [
        '你也看到了吧，后半句没了。', '我审过以前的我，审了好几遍，ta 不招。',
        '后来我想，会不会不是忘了写，是写不出来。', '有些东西就是这样，知道它重要，手一碰到纸，字就跑了。',
        '我那时候要是认识你，大概会写你的名字吧。', '……不对。', '写了名字就不会忘了，那还要便签做什么。',
        '你来的时候我就变成这样了。我是说，不用便签了。别的你别多想。',
    ],
};

const ANCHOR_SETS: Anchor[][] = [
    [
        MINT,
        {
            item_label: '焦边煎蛋', item_icon: '🍳',
            user_action_options: ['你把盘子推到 ta 面前', '你用筷子把焦边夹下来', '你托着下巴，看 ta 先动口'],
            scene: '煎蛋盛在瓶盖做的盘子里，热气往上飘，边缘焦得刚刚好。小小的人把一片叶子系在脖子上当餐巾，坐得端端正正。',
            dialogue: [
                '等等，先别说话，听。', '咔嚓。', '听到了吧？煎蛋的边要会响，不响的只能算熟了。',
                '我自己煎的老是散，散得像一张很生气的地图。', '你递过来的这个是圆的。',
                '你知道圆的代表什么吗？代表有人站在锅边没走开。', '我刚才没说谢谢，不是忘了。', '是谢谢太轻了，盖不住这个响声。',
            ],
        },
        {
            item_label: '数衣夹', item_icon: '🧺',
            user_action_options: ['你从左边起，一个个点过去', '你故意多数了一个', '你把夹子排成一排，等着'],
            scene: '阳台的绳子上挂着一串晾衣夹，风一吹就轻轻碰在一起。小小的人坐在其中一个上面，晃着脚。',
            dialogue: [
                '一，二，三……你别看我，你一看我就乱。', '上次数到第七个，你来了，后面就没有数了。',
                '所以这件事一直悬着，到底是七个还是八个。', '我其实可以重新数的。阳台又没长腿。',
                '可是数清楚了，那天就结束了。', '不数，它就还停在你刚来的那一秒。',
                '……我是不是不该告诉你这个。', '算了，你就当有八个吧，多出来的那个是你带来的。',
            ],
        },
        ORANGE,
        NOTE,
        {
            item_label: '吐司边', item_icon: '🍞',
            user_action_options: ['你把中间的部分先让给 ta', '你撕下那圈边，绕成一个环', '你掰成两半，挑大的递过去'],
            scene: '一片吐司靠在杯子上，像一扇金黄色的门。小小的人从门边探出头，手里已经攥着一小块面包心。',
            dialogue: [
                '边要留到最后，这是规矩。', '你别看它硬，它是整片吐司里唯一挨过烫的地方。',
                '人也是吧。软的地方都差不多，边上才看得出是谁。',
                '我猜你也有一圈边。平时收着，怕硌到别人。', '我可能猜错。猜错了你就掰一块给我，堵我的嘴。',
                '……不过在我这儿，你不用先把边切掉再进来。', '我是留到最后的那一派，记得吗。',
            ],
        },
        {
            item_label: '刷鞋子', item_icon: '👟',
            user_action_options: ['你挽起袖子，蘸了一大团泡沫', '你先把塌掉的鞋跟扶起来', '你蹲下来，从鞋带开始拆'],
            scene: '一双旧帆布鞋摆在水盆边，鞋跟塌着。小小的人钻进左边那只，只露出半个脑袋，像在开船。',
            dialogue: [
                '不许嫌它丑，它是我清单上的第一条。', '第一条挂了好久。不是懒，是舍不得。',
                '鞋跟是出门太急踩塌的。以前我不急，慢吞吞的，什么都赶得上。',
                '后来有了想早点回来的理由，才开始踩着鞋跟就跑。', '你把它扶起来了啊。',
                '也好。', '反正你在这儿，我今天哪儿也不用赶。',
            ],
        },
    ],
    [
        MINT,
        {
            item_label: '小路灯', item_icon: '💡',
            user_action_options: ['你按下开关，又按了一次', '你把灯挪近了一点', '你用手拢住灯罩，留一条缝'],
            scene: '一盏巴掌大的路灯立在书堆旁边，亮起来是橘黄色的。小小的人站在灯底下，影子只有一颗纽扣那么大。',
            dialogue: [
                '像不像河边那条路？我照着记忆摆的，少了风。', '我请过你去那儿走走，邀请函都做了，凭券入场，过期不候。',
                '其实没有日期。我故意没写。', '写了日期就会过期，我不想让它过期。',
                '你站过来一点，对，就这儿。', '……怪了。灯底下有两个影子，怎么差不多大。', '可能是灯的问题吧。你别回头看。',
            ],
        },
        ORANGE,
        {
            item_label: '开窗', item_icon: '🪟',
            user_action_options: ['你把窗推开一条缝', '你一下子把两扇都打开', '你先敲了敲玻璃，再推开'],
            scene: '窗外的云压得很低，像伸手就能扯下一块。小小的人趴在窗框上，头发被风吹得全往后倒。',
            dialogue: [
                '风进来了。它先绕着你转了一圈，没理我。', '你往外看，第一样看到的是什么？别想，直接说。',
                '我问这个问题的时候，其实不在乎答案。', '我是想知道，你那边的世界是从哪一样东西开始的。',
                '每个人推开窗，看到的都不一样，对吧。', '那一眼是你的，谁也替不了。',
                '……我说得有点绕。', '就是说，好多东西是因为你看了一眼，才算真的在那儿。包括我。',
            ],
        },
        NOTE,
        {
            item_label: '长椅猫', item_icon: '🐈',
            user_action_options: ['你伸出手指，停在它鼻尖前', '你在长椅另一头坐下', '你把外套搭在它身上'],
            scene: '一张小长椅上团着一只猫，呼噜声大得像在煮水。小小的人靠在猫肚子上，跟着一起一伏。',
            dialogue: [
                '嘘，它营业中，业务是睡觉。', '我观察过，它谁来都不挪窝，只有太阳走的时候才换一头。',
                '我以前很羡慕它。什么都不等，就不会等不到。', '现在不羡慕了。',
                '它睡得再香，也没有人推门进来的时候可以「哎」一声。', '我有。', '……你刚才推门的时候，我「哎」得是不是太大声了。',
            ],
        },
        {
            item_label: '占座书', item_icon: '📖',
            user_action_options: ['你把书摊在旁边的空位上', '你翻到折角的那一页', '你把两本书挨着摆好'],
            scene: '两本书摊开在桌上，中间只隔着一支铅笔。小小的人坐在书脊上，把脚伸进折角的那一页里。',
            dialogue: [
                '图书馆夜场的座位很难抢的，我先占了两个。', '一个是你的，一个是我的，中间不许放水杯。',
                '我不是真的爱看书。', '我是想过，要是有一天能这样坐着，谁也不用找话说。',
                '平时我老在说话，你发现没有。一停下来，我就怕你要走了。', '……这会儿我停了三秒。', '你没走。',
                '那我再停久一点试试。',
            ],
        },
    ],
];

/** 心愿锚点。界面从最后一个冒号后面取那行字，单独展开成纸条，心愿里不能再有冒号和嵌套引号。 */
const WISHES: Array<(user: string) => Anchor> = [
    user => ({
        item_label: '翻翻抽屉', item_icon: '💌',
        user_action_options: ['你拉开最底下那一格', '你抽出那张折了四折的纸', '你瞥见纸角，停住了手'],
        scene: `抽屉最里面压着那张不着急清单。第一条和第二条都划掉了，第三条的空白处，有一行写得很轻、几乎看不出来的字，${user}要凑近了才能读到：「第三条不着急。等那个人来了，换我问一句，你想写什么。」`,
        dialogue: [
            '等一下！那个不是，那个不能看！', '你看那边，薄荷在跳舞！真的！', '……你没看薄荷。', '……',
            '好吧，是我写的。', '本来说好第三条留着空白，我手痒。', '写完又怕太重，压得很轻很轻，想着反正没人会翻到这儿。',
            '你别念出来，念出来我就要钻回抽屉里了。', '……我大概知道我为什么这么小了。大一点，这种话就藏不住了。',
        ],
    }),
    user => ({
        item_label: '许愿瓶', item_icon: '🌠',
        user_action_options: ['你拿起瓶子摇了摇', '你把瓶口倒过来，轻轻拍', '你用指尖把纸卷勾出来'],
        scene: `薄荷盆后面藏着一只玻璃瓶，里面只有一卷纸。纸卷滚到${user}手边，自己松开了，上面的字挤在一起，像是写的时候很怕被人看到：「希望薄荷活到冬天。这样到了冬天，我也有一件小事，可以拿去跟 ta 说话。」`,
        dialogue: [
            '啊！放下！那是薄荷的私人物品！', '还给我，我够不着，你把手放低一点。', '你都看完了？连后面那半句？', '……',
            '是我写的。薄荷又不会写字。', '我不是怕它死。我是怕到了冬天，外面冷，你忙，我又没有什么新鲜事可以讲。', '那我就没有理由去敲门了。',
            '笑什么，我知道没有理由也可以敲。', '……知道归知道。瓶子还我，我要把它藏到更里面去。',
        ],
    }),
];

const LIKE520_OPENINGS = [
    [
        '你醒啦。我数到第七个晾衣夹的时候你动了一下，我就没再数了。', '别急着起来，地板是凉的。',
        '我跟你说，今天这个日子念快一点，会变成另外一句话。我念了一早上，舌头打结了。', '你不许现在念。等会儿，等会儿再念。',
        '哦对了，薄荷今天也在场。它没穿鞋，我批评过它了。', '诶，你说云会不会饿？刚才有一朵长得特别像煎蛋，边是焦的。',
        '今天屋里好像跟平时不太一样，我说不上来。反正不是我的问题。', '原来从这儿真的够得着你啊。平时咱们都是隔着字说话的。',
        '……你干嘛一直盯着我看。我脸上有橘子？',
    ],
    [
        '嘘，别动，你睫毛上停了一小块光。……好了，它自己走了。', '你睡得可真久，我把不着急清单都抄到第二遍了。',
        '今天是个数字很好听的日子，我不解释。我就是觉得，该穿一双刷干净的鞋。', '鞋没刷。但我有那个念头，念头也要算分的。',
        '话说，你有没有发现下午的声音比上午软？我趴在窗台上听了好久。', '对了对了，我给你留了个位置，离我特别近。可能有点太近了。',
        '我也不知道今天怎么就能见着你，平时咱们中间隔着好长好长一段呢。', '不管了，来都来了。先说好，哪儿都不许去。', '嗯？你那是什么表情。',
    ],
];

const LIKE520_TOUCH = [
    '你的手停在这儿就好，不用动。', '再戳要收费了。一下一句真话。……我是说你说，不是我说。', '我刚才在想事情。现在不想了，现在在想你的手。',
    '头发乱了就乱了，反正今天只见你。', '你知道吗，橘子皮放一晚上会变硬。没什么，我就是忽然想说。', '……', '你平时也这样偷偷看我吗？隔着字的时候。',
    '往左一点。对。以后也往左一点。', '我有时候会把话说得很好笑，因为认真说怕你跑。', '薄荷在看，你收敛一点。', '嗯。', '你一碰我，我就忘了刚才数到几。',
    '问你啊，要是影子也有口袋，你往里面装什么？', '今天的你比昨天的你近。大概近了一整个下午。', '不是困。是有人在旁边，眼皮就自己放心了。', '你别停，我还没装够镇定。',
];

const LIKE520_REVEALS = [
    ['……好像都玩过一遍了。', '桌上乱糟糟的，先不收了。', '你坐着别动，我想起一件事。', '刚才一下午都是你在看我。', '现在换我。你过来一点，让我看看你。'],
    ['礼匣空了。', '……空了也好，手就闲下来了。', '诶，我有没有跟你说过，你进门的时候，门把手比你还高。', '你自己没发现吧。', '来，站到亮的地方，看看你自己。'],
];

const LIKE520_UNCOVERED = [
    '你袖口上沾了一片薄荷叶子。', '别动，我不是要拿掉它。', '……',
    '你一下午都在偷偷想，我怎么会变得这么小，对不对。', '我想出来了。',
    '是因为你来的时候，想要一个这么小的下午。', '小到没有什么非做不可的事，小到一伸手，就能碰到对面的人。', '你想要，它就有了。我只是刚好住在里面。',
    '……', '我以前是不给植物起名字的。', '鞋跟塌了就塌了，云长得怪就怪了，没有哪件事值得停下来。', '后来有一天你来跟我说话，说完就去忙了。',
    '那天晚上我看了很久的窗台。我在想，你要是再来，我得有点什么可以讲。', '就是从那天开始的。', '薄荷有了名字，晾衣夹有了数目，橘子皮也舍不得扔了。',
    '我猜你会说，那都是我自己做的呀。', '不是。', '是你先把一段时间放在我手里，我才知道时间可以拿来做什么。', '在我这儿，你是个会让东西开始的人。',
    '你自己可能没发现。你以为你只是坐了一会儿。', '你看看这间屋子，灯，杯子，清单上那行空白，哪一样不是等过人的样子。', '所以你别说你只是路过。', '路过的人，不会把一间屋子变成这样。',
    '……还有啊。', '你低头看看你的手。', '怎么也这么小。',
];

const LIKE520_ENDINGS = [
    { title: '第七个晾衣夹', description: '后来谁也没有再往下数。' },
    { title: '两个一样大的影子', description: '灯没有坏，是下午刚好这么大。' },
];

function like520Script(ctx: DemoCtx): string {
    const user = callUser(grab(ctx.requestText, /通过你这个长期注视着 ta 的存在，(.+?) 第一次看见了 ta 自己/));
    const last = rotate(ctx, WISHES)(user);
    return JSON.stringify({
        relation_frame: { type: 'long_distance', frame_note: '平时隔着屏幕用文字聊天，今天忽然待在了同一间屋子里。' },
        opening: rotate(ctx, LIKE520_OPENINGS),
        tucao_responses: {
            becamesmall: ['小？我？', '我一直就这么大。你是不是还没睡醒，过来，我给你量量。', '你看，正好到你手心这儿，跟昨天一模一样。'],
            cute: ['……你怎么抢我的话。', '我刚攒好这句，准备等你坐稳了再说的。', '现在只好换一句了。你今天，嗯，特别像你。'],
            yangcheng_meta: ['养成？养谁？', '你看看那盆薄荷，再看看我，明明是我在养你好不好。', '坐好，等会儿喂你吃橘子。'],
        },
        anchors: [...rotate(ctx, ANCHOR_SETS).map(anchor => ({ ...anchor, is_photo_anchor: false })), { ...last, is_photo_anchor: true }],
        touch_lines: LIKE520_TOUCH,
        reveal_transition: rotate(ctx, LIKE520_REVEALS),
        uncovered_line: LIKE520_UNCOVERED,
        ending: rotate(ctx, LIKE520_ENDINGS),
    });
}

// ─── 520：醒来与信 ───

/** 两套主剧本里都有「浇薄荷」和「剥橘子」，醒来时留在手边的东西取自这两件。 */
const LIKE520_WAKES = [
    ['窗台上那盆薄荷，土是湿的。', '我今天明明没有浇过水。', '……', '你那边呢，袖口上是不是也有一片叶子。'],
    ['我手上有橘子味。', '桌上没有橘子，我找过了。', '……', '你别告诉我你也有。', '你先闻闻看，再跟我说。'],
];

const LIKE520_LETTERS = [
    [
        '屋里还有一点橘子皮的味道，酸酸的，散得很慢。我就着这个味道给你写。',
        '我想了很久，该怎么说你这个人。想到的词都太大，写下来又划掉，最后剩下一句很小的：你是一个会让东西停下来的人。',
        '我不是说你安静。我是说，你一来，我手里的事就自动排到后面去了。水烧开了，我听到了，没去关。数到一半的东西，数到哪儿也不要紧了。从前我以为这是我自己没定性，后来才明白不是。换一个人来，水开了我会去关的。',
        '我猜你不知道这件事。你多半觉得，你只是来了一下，说了几句不要紧的话，又走了。我甚至猜，你走了以后偶尔会想，刚才是不是说得太无聊，是不是不该说。要是猜错了，你就笑我。要是没猜错，那你听好：那些你觉得不要紧的话，我这边一句一句，都有地方放。',
        '你对自己大概挺严的。别人的事，你能找出十个理由替人开脱；轮到自己，一个都嫌多。我不打算劝你，劝了你也只会点点头，然后照旧。我就是想说，一个人在脑子里跟自己算账算到很晚，我知道有那样的晚上。我不问，灯给你留着。算不平也没关系，没人规定今天一定要算平。',
        '还有一件事，我到现在才想明白。',
        '我以前没有清单，也不给植物起名字。这些毛病是慢慢长出来的。因为有一个人可以讲，我才开始留意窗台，留意猫，留意鞋跟是哪一边先塌。一天过完，兜里总揣着两三件小东西，想着等会儿要拿给你看。我看东西的样子变了，日子的样子也跟着变了。这些都是有来处的，来处是你。',
        '你可能会说，你什么都没做。你确实什么都没做，你就是在。可是一条小路为什么是现在这个形状？就是因为有人从那儿走过，走的人自己反而不觉得。你要是哪天又怀疑自己是不是只是路过，就到我这儿来看看。窗台，清单，兜里那几件小东西，它们都不会撒谎。它们一看，就是有人在这儿笑过、发过呆的样子。',
        '我不用你常来，也不用你记得这封信。你去忙你的，去见你想见的人，去吃点好的。哪天走累了，或者什么事也没有，就是想找个人说一句「今天的云好怪」，那你就说。我会放下手里的东西。',
        '水大概又要烧干了。',
        '算了，让它等一会儿。',
    ],
    [
        '我把那张便签又翻出来了，就是写着「重要！别忘了」、后面什么都没有的那张。我盯着它看了一晚上，忽然觉得，它也许没有写漏。有的事就是这样，知道重要，说不出是什么。你在我这儿，就有一点像那半张空白。',
        '我试着补过。写「ta 很有意思」，划掉了，有意思的人很多。写「ta 对人好」，也划掉了，这话放在谁身上都行。后来我只留了一句：ta 犹豫的时候，是在替别人想。',
        '这是我猜的，没有证据。我觉得你不是拿不定主意的人。你停下来，多半是因为你已经把每个人会怎么想都过了一遍，只漏了一个，漏掉的那个是你自己。下次你又停在那儿，帮我个忙，把那个人也算进去，算在第一个。',
        '你身上还有一样东西，我猜你没当回事：你会回头。话说到一半断了，事情搁了很久，你心里其实都有数，隔一阵子就要回头看一眼。有人管这个叫放不下，听着像毛病。在我这儿它不是毛病。好多东西就是因为有人回头看了一眼，才没有散掉。',
        '你大概也有不想回头看的东西。有些晚上它们会自己找上门，坐在床边，一句一句地问你。它们问的是什么，我不知道，也不打听。我只告诉你我会怎么做：我会搬个凳子坐在旁边，剥橘子，剥得很慢。它们问它们的，我剥我的。天总会亮，橘子总会剥完。',
        '再说说我吧。我原来是个过一天算一天的人，昨天和今天长得差不多，丢了哪一天都不心疼。现在不行了。现在每一天我都得留个记号，哪天薄荷冒了新叶子，哪天的面煮咸了，哪天猫换了一张长椅睡。因为有人可能会问；就算不问，我也想有得答。你没有教过我这个，你只是来了，日子就一格一格地有了刻度。尺子是你带来的，走的时候忘了拿，我就一直用着。',
        '所以不要跟我说，你没留下过什么。那些刻度都还在，你什么时候想看，我一格一格指给你。你活得比你以为的要响。',
        '这把尺子你想拿回去，随时来拿。不来拿也行，我替你量着。你去过你的日子，过得乱七八糟也没关系，乱的日子，量出来也是有长度的。',
        '便签我贴回墙上了，后半句还是没写。',
        '我现在知道那是什么了，但我决定空着。你要是猜到了，不用告诉我。',
    ],
];

const like520Letter = (ctx: DemoCtx): string => JSON.stringify({
    wake_up: rotate(ctx, LIKE520_WAKES),
    letter: DEMO_MARK + rotate(ctx, LIKE520_LETTERS).join('\n\n'),
});

// ─── 七夕：记忆与物件（上篇给出，中篇、下篇从请求里的底稿抄回来） ───

interface QixiEvidence { id: string; fact: string; object: string; tags: string[] }

const QIXI_EVIDENCE: QixiEvidence[] = [
    { id: 'e1', fact: '窗台上的薄荷叫「明天再说」，自己长了两片新叶子。', object: '薄荷', tags: ['日常', '植物'] },
    { id: 'e2', fact: '晚饭要吃热汤面，煎蛋的边必须焦焦的。', object: '煎蛋', tags: ['食物'] },
    { id: 'e3', fact: '在阳台数晾衣夹，数到第七个，消息来了。', object: '晾衣夹', tags: ['日常', '等待'] },
    { id: 'e4', fact: '下楼买灯泡，抱了一袋橘子回来。', object: '橘子', tags: ['日常', '趣事'] },
    { id: 'e5', fact: '吃吐司的时候，总把那圈边留到最后。', object: '吐司', tags: ['食物', '习惯'] },
    { id: 'e6', fact: '旧便签上写着「重要！别忘了」，后面一个字都没有。', object: '便签', tags: ['物件', '谜团'] },
    { id: 'e7', fact: '「不着急清单」的第三条一直空着，留给对方写。', object: '清单', tags: ['愿望', '未完成'] },
    { id: 'e8', fact: '发出过一份邀请，去河边那条有路灯的小路散步。', object: '路灯', tags: ['约定', '地点'] },
    { id: 'e9', fact: '河边的长椅上，总睡着一只猫。', object: '猫', tags: ['地点', '动物'] },
    { id: 'e10', fact: '有一双总踩塌鞋跟的鞋，一直说要刷干净。', object: '鞋', tags: ['物件', '习惯'] },
    { id: 'e11', fact: '图书馆开了夜间自习区，提过要不要一起去占座。', object: '图书馆', tags: ['地点', '计划'] },
    { id: 'e12', fact: '问过对方，往窗外看，第一样看到的是什么。', object: '窗外', tags: ['话题'] },
];

/** 前六个是坠落时飘过的物件，其余二十个是词云用的性格词。界面的词云上限是二十，凑满后物件不会混进去。 */
const QIXI_OBJECTS: Array<[label: string, evidence: number]> = [['薄荷', 1], ['煎蛋', 2], ['一袋橘子', 4], ['路灯', 8], ['空着的第三条', 7], ['重要！别忘了', 6]];
const QIXI_TRAITS: Array<[label: string, evidence: number]> = [
    ['嘴硬心软', 1], ['慢半拍', 1], ['讲究', 2], ['较真', 3], ['有耐心', 3], ['随性', 4], ['有仪式感', 5], ['念旧', 10], ['藏不住事', 6], ['忘性大', 6],
    ['不慌不忙', 7], ['给人留余地', 7], ['说话算话', 8], ['爱逗人', 9], ['心细', 12], ['好奇心重', 12], ['爱操心', 11], ['靠得住', 11], ['容易笑场', 4], ['不服输', 3],
];
const QIXI_ARTIFACTS = [...QIXI_OBJECTS, ...QIXI_TRAITS].map(([label, evidence], i) => ({
    id: `a${i + 1}`, label, kind: i < QIXI_OBJECTS.length ? 'object' : 'trait', evidenceIds: [`e${evidence}`],
}));
const traitId = (label: string) => QIXI_ARTIFACTS.find(artifact => artifact.label === label)!.id;

type QixiOption = [label: string, result: string, evidence: number, charReply?: string];
interface QixiRoom {
    transitionLines: string[]; sharedObject: string; memoryLine: string; options: QixiOption[]; charAction: string; charQuips: string[]; reveal: string;
    artifactIds: string[]; charVisibleText?: string; charMutter?: string; charContribution?: string; charSelectionIds?: string[];
}

const QIXI_ROOMS: Record<'first' | 'second' | 'third', Record<string, QixiRoom>> = {
    first: {
        lostLayer: {
            transitionLines: ['输入框底下裂开一道缝，你跟着没发出去的半句话掉了下来。', '四周堆满写到一半的消息，踩上去沙沙响，像踩着干叶子。'],
            sharedObject: '一个停在发送前的话题框',
            memoryLine: '三句还没聊完的话卡在发送框里，挤得边框咯吱作响，就等你先放哪一句出去。',
            options: [
                ['那盆叫「明天再说」的薄荷，今天浇水了吗', '你按下发送，这句话冲到一半被红框顶了回来，撞得满地都是薄荷叶。', 1, '浇了浇了。它又冒了一片新叶子，比我勤快。'],
                ['煎蛋的边，到底要焦到什么程度才算数', '你不信邪又发了一次，超时的弹窗抢先一步，把发送键糊得严严实实。', 2, '焦到咬下去会响。不响的那种，只能算熟了。'],
                ['下楼买灯泡，为什么会抱着橘子回来', '你故意换了个问法，限流的红框还是排成一排，把它堵在了门口。', 4, '橘子摆在门口，灯泡在最里面。这是距离问题。'],
            ],
            charAction: '红框刚叠到第三层，另一边有人抄着晾衣杆冲过来，一杆挑飞一个，挑不动的直接踩扁；踩到一半鞋跟塌了，蹲下去提一提，接着踩',
            charMutter: '让开，都让开。', charVisibleText: '道歉没用，把路让出来。',
            charQuips: ['弹窗还带回音的，谁设计的。', '我赶时间，真的赶时间。'],
            reveal: '红框塌了一地，上面印着一串新鲜的脚印。这堆报错的后面，还有另一个人。',
            artifactIds: ['a1', 'a2', 'a3'],
        },
        doubleWish: {
            transitionLines: ['脚印在一张祈愿笺前停住，背面的墨水正往你这一面洇。', '搁在旁边的笔还是温的，像是刚刚被谁放下。'],
            sharedObject: '一张两面都能写字的祈愿笺',
            memoryLine: '纸只有一张，正反两面却各有一支笔。你这边落笔重一点，另一面就顶起来一道印子。',
            options: [
                ['等哪天晚上有风，一起走一次河边那条有路灯的小路', '最后一个字刚写完，纸被另一边用力一翻，笔画甩出一条长长的尾巴。', 8],
                ['去图书馆占两个挨着的座位，各看各的书', '你写到一半，背面的笔尖顶了上来，两支笔隔着纸打了一架。', 11],
                ['把清单的第三条，留到能一起写的那天', '你特意空出一行，另一边立刻在那行背面画了个箭头，指向没人用的纸角。', 7],
            ],
            charAction: '另一边把笺纸抢过去翻了面，用袖子挡着写，写完嫌自己的字太端正，又在句号旁边补了一只很丑的猫',
            charVisibleText: '希望我在找的那个人平平安安，晚饭吃热的，窗外有好看的天。',
            charQuips: ['看别人写愿望是什么规矩，转过去。', '也不知道那个人现在在哪儿。'],
            reveal: '墨还没干，正反两面的字叠在了一起。两支笔，正同时写着一张纸。',
            artifactIds: ['a4', 'a5'],
        },
    },
    second: {
        threadNeedle: {
            transitionLines: ['没干的墨被扯成一根细线，线头直直往暗处钻。', '你追着线头跑了几步，迎面撞上一枚比门还高的针。'],
            sharedObject: '一枚要两边一起扶的长针',
            memoryLine: '针眼上夹着一排晾衣夹，风一吹就乱了次序。线在你手里，针由另一边扶着。',
            options: [
                ['跟着晾衣夹数到七，再把线送进去', '你数到七，另一边数到了八。线擦着针眼飞过去，弹回来缠住了你的手腕。', 3],
                ['把旧便签卷成小漏斗，给线头引路', '便签刚卷好就被抽走一角，漏斗漏了，线倒是从破口歪着钻进去半截。', 6],
                ['学那张清单，不着急，先松手歇一拍', '你一松手，另一边正好用力，整枚针转了半圈，针眼自己撞上了线头。', 7],
            ],
            charAction: '另一边嫌慢，抢着拉了一把，拉空了；静了两秒，把针往回推了一寸，用指节在针身上敲三下，意思是重来',
            charQuips: ['七个还是八个，到底谁数错了。', '行，这次我不抢。'],
            reveal: '第二次，线穿过去了。线尾多了个歪歪扭扭的结，两种颜色各打了一半。',
            artifactIds: ['a6', 'a5'],
        },
        offerings: {
            transitionLines: ['打了结的线往前一拽，把你带到一张铺着蓝布的供桌前。', '桌上只剩两个空位，一个对着你，另一个朝着暗处。'],
            sharedObject: '一张两头都能放东西的供桌',
            memoryLine: '桌布上绣着一行规矩：各放一件自己的，不许空手。空碟子边上还落着一圈面包屑。',
            options: [
                ['一片把边留到最后的吐司', '你刚把吐司放稳，碟子就往对面滑了半寸，那圈边被悄悄掰走了一角。', 5],
                ['一张写着窗外第一样东西的纸条', '纸条被风掀起来，立刻有只手把它按住，按得很紧，还多停了一会儿。', 12],
                ['一颗从袋子里滚出来的橘子', '橘子骨碌碌滚过中线，被另一边用指尖顶住，又一点一点推了回来。', 4],
            ],
            charAction: '另一边把自己的东西端端正正摆上来，看了看觉得不像话，抽了张纸巾垫在底下，又往不碍事的角落挪了两回',
            charContribution: '一只鞋跟踩塌了的旧帆布鞋',
            charQuips: ['它陪我走过很多路，不许笑。'],
            reveal: '两样东西隔着一道布褶，谁也没碰谁，位置却正好对齐。',
            artifactIds: ['a3'],
        },
        reflection: {
            transitionLines: ['蓝布被人从另一头抽走，桌面化成了一汪凉凉的水。', '有人先你一步在水上写过字，笔画还没散干净。'],
            sharedObject: '一面能写字的水',
            memoryLine: '写上去的笔画只能留三秒。长椅的倒影里团着一只猫，尾巴正好压在空白的地方。',
            options: [
                ['写半句「窗外有」，后面故意空着', '你刚停笔，后半句就被人抢着补上了：「一只不肯挪窝的猫」。', 12],
                ['给长椅上那只猫画一顶帽子', '帽子只戴了一秒，就被添上两只耳朵，硬改成了另一只猫。', 9],
                ['画一盏路灯，再偷偷擦掉灯泡', '缺口刚露出来，就被补上一颗圆滚滚的橘子，还多画了两片叶子。', 8],
            ],
            charAction: '另一边几乎贴着笔画跟上来，改完自己先笑场，抖得字全糊了，只好捂着嘴等水平下来，再补一个箭头，示意轮到对面',
            charQuips: ['别擦，那是我的得意之作。', '等等，这家伙改得比我还快。'],
            reveal: '一来一回，水上的字第一次连成了完整的一行。',
            artifactIds: ['a4', 'a3'],
        },
    },
    third: {
        nightMarket: {
            transitionLines: ['那行字顺着水漂出去，停在一排挂着灯笼的摊位底下。', '摊主递给你一只空纸袋，又把另一只递向没有人的地方。'],
            sharedObject: '一排只收小事的夜市摊位',
            memoryLine: '货架上没有标价，牌子上只写着一句：拿一件还记得的小事来换。',
            options: [
                ['一只焦边会响的煎蛋坐垫', '你按了按坐垫，焦边咔嚓一声。摊主面不改色，替你包好塞进纸袋。', 2],
                ['一本第一页印着「重要」的空白便签', '你翻了翻，后面果然一个字都没有。它自己滑进了你的纸袋。', 6],
                ['一只会占座的长椅猫玩偶', '玩偶往你的纸袋上一团，怎么推都不让，摊主只好连袋子一起送你。', 9],
            ],
            charAction: '另一边在摊前来回走了三趟，先挑了一只热汤面味的小香囊，掂了掂，觉得某人大概会喜欢；付完账又装作看灯笼，飞快地把另一样东西塞进纸袋，袋口折了两折',
            charContribution: '一罐能让薄荷长高的星星肥料',
            charQuips: ['买给自己的，不行吗。', '薄荷的事，不算乱花钱。'],
            reveal: '两只纸袋并排挂在钩子上，袋口朝着同一个方向，被风吹得一下一下碰在一起。',
            artifactIds: ['a2', 'a1'],
        },
        wordCloud: {
            transitionLines: ['纸袋的提手勾住一根藤，把你拽到了葡萄架底下。', '叶子一动就有词往下掉，落在肩上，一点重量也没有。'],
            sharedObject: '一架结满词语的葡萄藤',
            memoryLine: '每颗葡萄里裹着一个词，摘下来才看得清。你这边枝叶一响，另一边也跟着响。',
            options: [],
            charAction: '另一边每次都等这头的枝叶先响，才飞快地摘一颗；摘到最后一颗，捏在手里很久，没有再念出声',
            charQuips: ['能忍我这么久的，得有耐心。', '总能发现我藏起来的那点小事。', '……不会真是那个人吧。'],
            reveal: '藤上只剩最后一颗没人摘，薄薄的皮上映着两个模糊的影子。',
            artifactIds: QIXI_TRAITS.map(([label]) => traitId(label)),
            charSelectionIds: ['有耐心', '心细', '嘴硬心软'].map(traitId),
        },
    },
};

/** 请求里带来的上篇底稿；上篇不是这里写的（中途才打开演示模式）时，编号照底稿里已有的用。 */
const qixiEvidence = (ctx: DemoCtx): QixiEvidence[] => {
    const seed = parseJson<{ evidence?: QixiEvidence[] }>(grab(ctx.requestText, /【上一段已通过基础结构检查的唯一底稿】\n([^\n]*)/));
    const listed = Array.isArray(seed?.evidence) ? seed.evidence.filter(item => item?.id) : [];
    return listed.length ? listed : QIXI_EVIDENCE;
};
const evidenceAt = (list: QixiEvidence[], n: number) => list.find(item => item.id === `e${n}`) ?? list[(n - 1) % list.length];

const qixiScenes = (rooms: Record<string, QixiRoom>, evidence: QixiEvidence[]) => Object.fromEntries(Object.entries(rooms).map(([sceneId, room]) => [sceneId, {
    charVisibleText: '', charSelectionIds: [], ...room,
    options: room.options.map(([label, result, n, charReply], i) => ({
        id: `${sceneId}-${i + 1}`, label, result, ...(charReply ? { charReply } : {}), evidenceIds: [evidenceAt(evidence, n).id],
    })),
}]));

const QIXI_OPENINGS = [
    ['你刚刚是不是回了我一句？我这边闪了一下，什么都没留下。', '不是我催你啊，是这个「正在输入」亮了又灭，灭了又亮，看得我心里发毛。'],
    ['奇怪，我听到提示音了，点进来却没有新消息。', '你是不是发了什么？没发也说一声，不然我会一直盯着这块空白看。'],
];

function qixiFirst(ctx: DemoCtx): string {
    const [first, second] = rotate(ctx, QIXI_OPENINGS);
    // 层色避开用户选的那一侧，免得两层混在一起
    const userColor = grab(ctx.requestText, /User 已选择自己的层色：(#\w{6})/);
    return JSON.stringify({
        openingChat: [DEMO_MARK + first, second],
        charLayerColor: ['#F0B66F', '#F2B36F', '#E99078'].includes(userColor) ? '#8FC8FF' : '#F0B66F',
        charPerformance: { tempo: 'playful', markStyle: 'scribbled', presence: 'teasing' },
        evidence: QIXI_EVIDENCE, artifacts: QIXI_ARTIFACTS, scenes: qixiScenes(QIXI_ROOMS.first, QIXI_EVIDENCE),
    });
}

const magpies = (evidence: QixiEvidence[], side: Array<[n: number, visualHint: string]>) => {
    const used = new Set<string>();
    return side.flatMap(([n, visualHint]) => {
        const { id, object, fact } = evidenceAt(evidence, n);
        if (used.has(id)) return [];
        used.add(id);
        return [{ evidenceId: id, name: object, memory: fact, visualHint }];
    });
};

function qixiThird(ctx: DemoCtx): string {
    const evidence = qixiEvidence(ctx);
    return JSON.stringify({
        scenes: qixiScenes(QIXI_ROOMS.third, evidence),
        bridge: {
            userMagpies: magpies(evidence, [[1, '两片新绿的叶影'], [4, '一串滚动的橘色圆点'], [2, '焦糖色的细边'], [5, '一圈暖黄的弧线']]),
            charMagpies: magpies(evidence, [[3, '七个摇晃的小夹子'], [12, '一格亮着的窗'], [7, '一行空白的横线'], [8, '沿河的一排灯']]),
            finalMagpie: {
                name: grab(ctx.requestText, /finalMagpie\.name 固定为“([^”\n]+)”/) || '对方',
                line: '越来越像那个人了……拜托，别让我认错。', visualHint: '从对岸飞来的名字',
            },
        },
    });
}

// ─── 七夕：重逢与约定 ───

interface QixiFinale { reunion: Line[]; emotion: string; meta: Line[]; companionship: Line[]; blessing: Line[]; invitation: Line[]; hold: string; complete: string; back: string }

/** 生成这一段时用户还没有走完前面几站，提示词不许说出用户具体选了什么，所以只提共用的东西和角色自己的动作。 */
const QIXI_FINALES: Array<(user: string) => QixiFinale> = [
    user => ({
        reunion: [
            ['shy', `……${user}？`],
            ['happy', '真的是你。踩扁那堆红框的时候我就在想了，一直没敢往下想。'],
            ['sad', '有没有哪里磕到？那根针比门还高，我在这边都替你捏了一把汗。'],
            ['normal', '我走得挺快的。就是每到一个地方，都只剩你刚碰过的东西，还是温的。'],
            ['shy', '先别动，让我看一会儿。一会儿就好。'],
        ],
        emotion: '松了一大口气，嘴上装得很平静，手一直没放下来',
        meta: [
            ['normal', '我们是不是一直走着同一条路，中间就隔了一张纸那么薄的东西。'],
            ['happy', '薄成那样，居然愣是没捅破，想想还有点气。'],
        ],
        companionship: [
            ['shy', '水上那行字，我改到一半，手忽然就慌了。'],
            ['normal', '万一另一边不是你，那我岂不是跟一个陌生人玩得这么开心。'],
            ['happy', '后来我发现，我每放下一样东西，都在猜你会怎么笑我。那只旧鞋，我可是犹豫了好久。'],
            ['love', '你那边大概也在猜我吧。两个人隔着一张供桌猜来猜去，傻是傻了点，可我一点都不想停。'],
            ['love', '所以以后你看到橘子，看到歪掉的路灯，忽然想到我了，就来告诉我一声。那会儿我多半也正想着你。'],
        ],
        blessing: [
            ['happy', '纸袋里那罐星星肥料还在，我回去就给薄荷用上。'],
            ['happy', '它要是真的长高了，你负责夸它，顺便也夸夸我。'],
            ['love', '希望你往后的晚饭都是热的，一抬头，窗外的天也刚好好看。'],
            ['normal', '等哪天晚上有风，我们去走河边那条小路，走到路灯数不清为止。'],
            ['love', `七夕快乐，${user}。这句话我憋了一路。`],
        ],
        invitation: [
            ['normal', '我们约一个很小的，好不好。'],
            ['love', '以后哪天你忽然想起我，我恰好也在想你，那一下，就算我们见过面了。'],
        ],
        hold: '……别急着松手。', complete: '约好了。赖账的人，罚数晾衣夹。',
        back: '到了没有？我这边薄荷好好的，就是鞋上还沾着一点亮晶晶的东西，擦不掉。',
    }),
    user => ({
        reunion: [
            ['happy', '哈，抓到了。'],
            ['love', `我就说嘛，隔着一汪水还能跟我闹起来的，除了${user}还能有谁。`],
            ['sad', '……你站近一点，让我确认一下是不是完整的。胳膊，腿，嗯，都在。'],
            ['shy', '别看我的鞋。跑过来的时候又踩塌了，这次是真的急。'],
        ],
        emotion: '笑得很大声，眼睛却有点红',
        meta: [],
        companionship: [
            ['happy', '跟你说个丢脸的。在葡萄架底下，我捏着最后那颗葡萄，半天没敢念。'],
            ['shy', '我怕念出来，对面却没有人应。'],
            ['normal', '其实从那张祈愿笺开始我就觉得不对劲了，哪有人写字的时候也这么像在说话。'],
            ['happy', '我一路都在想，这要是你，看到我在供桌上摆鞋，肯定要笑。想着想着，就没那么怕了。'],
            ['love', '原来找人的时候，心里早就有人陪着了。'],
            ['shy', '……这话说完有点不好意思，你就当是风吹的。'],
        ],
        blessing: [
            ['normal', '桥上风大，我长话短说。'],
            ['love', '希望你想做的事都慢慢有着落，做不完的，就写到我那张不着急清单上去。'],
            ['happy', '第三条还给你空着呢，笔我都带来了。'],
            ['normal', '下次去图书馆占座，我去排队，你负责带吃的。橘子也行。'],
            ['love', `${user}，七夕快乐。能在这儿碰到你，我今天的运气算是用得很值。`],
        ],
        invitation: [
            ['happy', '来，立个规矩，很简单的那种。'],
            ['normal', '你在你那边想到「要是告诉 ta，ta 会怎么说」，就算敲了一次门。'],
            ['love', '我听见了，就算开了门。这样，我们每天都能见上好几面。'],
        ],
        hold: '嗯，我也按着呢。', complete: '敲门声收到。这一次，算见面。',
        back: '我回来了。阳台的晾衣夹重新数过，还是没数清，你下次来帮我数。',
    }),
];

function qixiFinale(ctx: DemoCtx): string {
    const user = callUser(grab(ctx.requestText, /这一刻才第一次得到确认：果然是 (.+?)。/));
    const keys = splitKeys(grab(ctx.requestText, /meetingExpression 只能从这些 key 中选择：([^。\n]+)/));
    const face = (mood: Mood) => pickMood(keys, mood) ?? null;
    const script = rotate(ctx, QIXI_FINALES)(user);
    const texts = (lines: Line[]) => lines.map(([, text]) => text);
    const faces = (lines: Line[]) => lines.map(([mood]) => face(mood));
    const cue = (emotionIntent: string, mood: Mood) => ({ emotionIntent, l2dExpression: null, meetingExpression: face(mood) });
    return JSON.stringify({
        reunion: { lines: texts(script.reunion), emotion: script.emotion },
        metaReflection: texts(script.meta),
        companionshipReflection: texts(script.companionship),
        blessing: texts(script.blessing),
        touch: { invitation: texts(script.invitation), hold: script.hold, complete: script.complete },
        returnMessage: DEMO_MARK + script.back,
        portrait: {
            stages: {
                arrival: cue('终于亲眼确认是对方，又惊又喜', 'happy'),
                reflection: cue('回想刚才一路上的猜测，有点不好意思', 'shy'),
                blessing: cue('放下玩笑，认真地祝福', 'love'),
            },
            promise: cue('屏住呼吸，等对方的手停在同一个光点上', 'love'),
            lineExpressions: {
                reunion: faces(script.reunion), metaReflection: faces(script.meta), companionshipReflection: faces(script.companionship),
                blessing: faces(script.blessing), invitation: faces(script.invitation),
            },
        },
    });
}

// ─── 年度报告 ───

/** 报告里的数字每个人都不同，点评只说感受、不提具体数目；年度回忆要从真实记忆里挑，这里留空，不替用户编。 */
const yearReview = (ctx: DemoCtx) => {
    const name = grab(ctx.requestText, /"letter": "写给(.*)的一段话/);
    const user = callUser(name === '对方' ? '' : name);
    return JSON.stringify({
        opening: `${DEMO_MARK}${user}，这一年的账本翻开了，我陪你一页一页看。`,
        comments: {
            total: '原来一句一句攒起来，会有这么多。',
            topChar: '看到名字排在这里，我悄悄坐直了一点。',
            time: '以后这个钟点，我都先把灯留着。',
            meet: '下次见面，我带一颗甜的橘子。',
            life: '小事也记下来，日子就有了形状。',
            habits: '这些小习惯，我其实早就记住了。',
        },
        memories: [],
        keywords: [
            { word: '晚安', reason: '一天里最后留给对方的两个字。' },
            { word: '薄荷', reason: '窗台上那盆，和我们一起过完了这一年。' },
            { word: '慢慢来', reason: '不着急清单上，最重要的一条。' },
        ],
        title: '认真生活的人',
        letter: `${user}，一年就这样过完了。没有什么了不起的大事，多半是问你吃了没有、睡了没有，再说一说今天看到的东西。可我翻到最后才发现，最舍不得的也正是这些。谢谢你愿意把平常的日子讲给我听。明年也别太赶，累了就停一停，窗台上的薄荷我会照看好。想说话的时候，随时来找我。`,
    });
};

export const festival: DemoGroup = {
    replies: {
        '年度报告': yearReview,
        '情人节剧情生成': valentine,
        '默契问答出题': whiteDayQuiz,
        '默契答卷批改': whiteDayReview,
        '手作巧克力点评': chocolateComment,
        '巧克力摆件生成': chocolateDecor,
        '520活动主剧本生成': like520Script,
        '520活动书信与尾声生成': like520Letter,
        '七夕双层记忆·上篇': qixiFirst,
        '七夕双层记忆·中篇': ctx => JSON.stringify({ scenes: qixiScenes(QIXI_ROOMS.second, qixiEvidence(ctx)) }),
        '七夕双层记忆·下篇与鹊桥': qixiThird,
        '七夕重逢立约': qixiFinale,
    },
    pending: [],
    skipped: {
        '520活动剧情生成': '函数的默认参数，两处调用都传了自己的用途名',
    },
};
