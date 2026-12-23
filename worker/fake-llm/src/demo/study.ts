// 演示示例：生活记录、存钱罐、自习室、交换日记、攻略本、TRPG、笔友会、写歌。
import { DEMO_MARK, grab, grabAll, parseJson, rotate, type DemoCtx, type DemoGroup, type DemoReply } from './types';
import { afterCrisis, callUser, CRISIS, excerpt, isCrisisInput, pickQuotes, quoteList, unmarked } from './shared';

/** 把 {名字} 换成实际内容。 */
const fill = (text: string, vars: Record<string, string>): string => text.replace(/\{(\w+)\}/g, (raw, key) => vars[key] ?? raw);

/** 回显当场的输入或教材：压成一行，太长就截断，不清洗。会留下来的内容用 quoted。 */
const clip = (text: string, max: number): string => {
    const line = text.replace(/\s+/g, ' ').trim();
    return line.length > max ? `${line.slice(0, max)}…` : line;
};

/** 摘进引号里的原话，清洗规则同 excerpt（标签、网址、隐私和求助语句都不摘）。不该摘的返回空串，调用处要有不带引文的说法。 */
const quoted = (text: string, max: number): string => excerpt(text.replace(/[*#]/g, ''), max).replace(/[。；，]$/, '');

/** 用户写了不要什么。 */
const NEGATED = /不要|不想|不用|不需要|不能|没有|(?:^|[^特分区级类性离])别(?![人的处致])|拒绝|避免|\b(?:no|not|without|dont|don't)\b/i;

const CRISIS_TEXT = CRISIS.join('\n\n');
/** 只传用户本次亲手输入的话。教材、歌词本、正文、世界观、备注、以前的记录都不过这一道，见 docs/fake-llm.md「自伤求助」。 */
const inCrisis = (said: string): boolean => isCrisisInput(said);

// ─── 存钱罐 ───

const GUESTBOOK_PAGES: Array<{ own: string; guests: Array<[name: string, content: string]> }> = [
    {
        own: '{dish}我尝了，甜度刚好，盘子也摆得好看。就是{staff}盯着我吃完全程，压力有点大。下次给我留靠窗的位置，我自己带书来。',
        guests: [
            ['戴墨镜的可颂帮小弟', '老大派我来打探情报。情报是：很好吃。我申请多打探几天。'],
            ['窗台上的麻雀', '啾。（翻译：第三桌掉的饼干屑质量稳定，建议保持。）'],
            ['赶末班车的上班族', '进门本来只想躲五分钟，结果坐到了打烊。{staff}给我续了三次热水，一次都没催。'],
            ['隔壁店的烘焙师', '只是路过，绝对不是来偷师的。顺便问一句，那个酥皮是怎么做到不塌的？'],
        ],
    },
    {
        own: '又来了。{staff}今天把小票叠成了纸飞机，正好落在我的杯子里，我决定不告诉店长。{dish}还是老味道，看在这个份上，我原谅它了。',
        guests: [
            ['熬夜写稿的常客', '凌晨的灵感一半来自咖啡，另一半来自吧台后面团子打呼噜的节奏。'],
            ['甜党代表', '在此郑重声明：{dish}多加一勺糖才是正统，咸党请移步对面。'],
            ['咸党代表', '回楼上：我就坐在你对面，我没有移步，我还点了第二份。'],
            ['带小孩的爷爷', '孙女说这里的服务员是圆的，我以为她乱讲。原来是真的圆。'],
        ],
    },
    {
        own: '来的路上看见云压得很低，想着店里应该没什么人，结果排队排到门口。生意不错嘛。{staff}手忙脚乱的样子我拍下来了，条件是请我一份{dish}。',
        guests: [
            ['数硬币的小学生', '我存了一个星期，刚好够买半份。{staff}说半份也送小饼干，我决定再存一个星期。'],
            ['自称美食评论家的橘猫', '服务五星，椅子四星，阳光五星。扣掉的一星是因为不让我上料理台。'],
            ['修水管的师傅', '水管修好了，不收钱，换了一份{dish}。这单我赚了。'],
            ['靠窗第二桌', '楼上那只猫刚才踩了我的键盘，这条留言有一半是它写的。'],
        ],
    },
    {
        own: '这页留言我从头看到尾，吵架的那几位可以坐一桌，我做东。至于{staff}，辛苦了，围裙反了，但是没有人舍得提醒你。',
        guests: [
            ['围裙观察员', '反着穿怎么了，反着穿口袋在里面，可以藏糖。'],
            ['迷路的快递员', '导航把我带到这里三次了，第三次我决定听它的，坐下来喝一杯。'],
            ['收集杯垫的大学生', '杯垫背面居然每张都有不一样的涂鸦，我已经集到第七张，求交换！'],
            ['不愿透露姓名的可丽饼', '我听说昨晚有团子拿我的同伴当被子盖。暖和吗？'],
        ],
    },
];

/** 私聊里刚回过求助引导时用，不开玩笑。 */
const CALM_GUESTBOOK: (typeof GUESTBOOK_PAGES)[number] = {
    own: '路过，进来坐了一会儿。店里很安静，{staff}把灯调暗了一点。靠窗的位置留着，想来的时候随时可以来。',
    guests: [
        ['靠窗第二桌', '点了一杯温水，坐了很久，没有人催。谢谢。'],
        ['修水管的师傅', '门口的灯修好了，晚上会一直亮着。'],
        ['带书来的客人', '看完了半本书，剩下的明天再来。'],
        ['隔壁店的烘焙师', '多做了一份{dish}，放在吧台上，谁想吃都可以拿。'],
    ],
};

/** utils/bank/cafeGuestbook.ts buildGuestbookPrompt：一条本人留言加四条客人跟帖。 */
function guestbook(ctx: DemoCtx): string {
    const visitor = parseJson<string>(grab(ctx.requestText, /\{ "authorName": ("(?:[^"\\]|\\.)*"), "content": "你的留言正文"/)) ?? '今天的访客';
    const vars = {
        staff: grab(ctx.requestText, /一群圆滚滚的幻想糯米团子：([^、。\n]+)/) || '三花团子',
        dish: grab(ctx.requestText, /当前本店招牌单：([^、。\n]+)/) || '今日特供的布丁',
    };
    const page = afterCrisis(ctx) ? CALM_GUESTBOOK : rotate(ctx, GUESTBOOK_PAGES);
    return JSON.stringify([
        { authorName: visitor, content: fill(page.own, vars), isChar: true },
        ...page.guests.map(([authorName, content]) => ({ authorName: fill(authorName, vars), content: fill(content, vars), isChar: false })),
    ], null, 2);
}

/** 从上往下取第一个对上的类别。 */
const BILL_KINDS: Array<[category: string, label: string, words: RegExp]> = [
    ['health', '健康', /医|药|体检|看病|牙|诊|健身|瑜伽/],
    ['transport', '出行', /车|地铁|公交|加油|停车|机票|高铁|打的/],
    ['bills', '固定账单', /话费|水费|电费|燃气|水电|房租|网费|宽带|会员|订阅|物业/],
    ['education', '学习', /书|课|学习|培训|考试|文具|打印/],
    ['entertainment', '娱乐', /游戏|电影|演出|展|唱|玩|门票|桌游/],
    ['food', '吃喝', /饭|餐|吃|外卖|食|奶茶|咖啡|早|午|晚|火锅|烧烤|面|饮|水果|零食|蛋糕|菜|粥|茶/],
    ['shopping', '购物', /买|购|商场|超市|衣|鞋|包|日用|礼物|快递/],
];

/** components/bank/BankAnalytics.tsx：每条备注归一类，再写两三句点评。备注要原样当键。 */
function billReview(ctx: DemoCtx): string {
    const items = [...ctx.requestText.matchAll(/^- (.*): ([^\d\s-]*)([\d.,]+)$/gm)]
        .map(([, note, currency, amount]) => ({ note, currency, amount: Number(amount.replace(/,/g, '')) || 0 }));
    const period = grab(ctx.requestText, /用轻松的语气评价(.+?)的消费习惯/) || '这段时间';
    const kindOf = (note: string) => BILL_KINDS.find(([, , words]) => words.test(note));
    const categories = Object.fromEntries(items.map(({ note }) => [note, kindOf(note)?.[0] ?? 'other']));
    if (!items.length) return JSON.stringify({ categories, summary: `${period}还没有支出记录，钱包安静得像在午睡。记下第一笔，再来看它的变化吧。` });

    const totals = new Map<string, number>();
    for (const { note, amount } of items) {
        const label = kindOf(note)?.[1] ?? '零碎开销';
        totals.set(label, (totals.get(label) ?? 0) + amount);
    }
    const [topLabel, topTotal] = [...totals].sort((a, b) => b[1] - a[1])[0];
    const total = items.reduce((sum, item) => sum + item.amount, 0);
    const biggest = items.reduce((max, item) => (item.amount > max.amount ? item : max));
    const share = total > 0 ? Math.round((topTotal / total) * 100) : 0;
    const top = quoted(biggest.note, 16);
    const single = top ? `单笔最大的是「${top}」` : '最大的一笔已经标在明细里';
    const rest = items.length - 1;
    const biggestShare = total > 0 ? Math.round((biggest.amount / total) * 100) : 0;
    const summary = items.length === 1
        ? `${period}记了 1 笔支出${top ? `：「${top}」` : ''}，归在「${topLabel}」。只有一笔，还看不出习惯，多记几天再来看会更有意思。`
        : rotate(ctx, [
            `${period}一共 ${items.length} 笔支出，「${topLabel}」占了 ${share}%，是当之无愧的主角。${single}，占全部的 ${biggestShare}%，另外 ${rest} 笔分走了剩下的 ${100 - biggestShare}%。`,
            `翻完${period}的 ${items.length} 笔账，结论是：钱主要去了「${topLabel}」那边（${share}%）。${single}。想省一点的话，可以先从占比最高的这一类看起。`,
            `${period}的账本读起来很有生活气息：${items.length} 笔支出里，「${topLabel}」稳居第一，占 ${share}%。${single}。每一笔都记下来了，月底回头看会很清楚。`,
        ]);
    return JSON.stringify({ categories, summary }, null, 2);
}

// ─── 自习室 ───

interface Fact { term: string; link: string; body: string; fromMaterial?: boolean }
/** 英文原文配英文句号。 */
const stop = (body: string) => (/[a-z)]$/i.test(body) ? '.' : '。');
const factSentence = (fact: Fact) => `${fact.term}${fact.link}${fact.body}`;

/** 教材里抽不出够用的说法时补上的学习方法，一条出一道题。最多 15 题，正好够。 */
const STUDY_FACTS: Fact[] = [
    ['检索练习', '合上书、凭记忆把内容说一遍的复习方式'],
    ['间隔重复', '把复习分散到几天里、每次隔得更久一点的安排'],
    ['交错练习', '把几种题型混在一起做、先判断再下笔的练法'],
    ['遗忘曲线', '描述记忆随时间变淡快慢的一条曲线'],
    ['类比', '用熟悉的事物说明陌生事物的方法'],
    ['反例', '用来说明一句话并不总是成立的例子'],
    ['定义', '说明一个词指什么、不指什么的句子'],
    ['归纳', '从许多具体例子里找出共同规律的思路'],
    ['演绎', '从一般规则出发、推到具体情形的思路'],
    ['变量', '在一次讨论里可以取不同值的量'],
    ['对照', '只改动一个条件、其余保持不变的比较方法'],
    ['推论', '从已经成立的结论再往前走一步得到的结论'],
    ['错题本', '按错误原因归类、方便日后重做的记录'],
    ['预习', '上课前先浏览一遍、记下疑问的准备'],
    ['复述', '用自己的话把一段内容重新讲出来的练习'],
].map(([term, body]) => ({ term, link: '是', body }));

/** 选择题里一眼能排除的干扰项。 */
const SILLY_OPTIONS = ['一种只在考试前一晚才起作用的口诀', '教材封面上的装饰花纹', '每一页页码的排列顺序', '老师用来点名的顺序表'];

/** 判断题、误区一类的小节标题或评语：附近的句子可能是错的，不能当成教材的说法来引用。 */
const DOUBTFUL = /误区|误解|错误|谬误|判断|辨析|纠错|正误|是否|对吗|对不对|不正确|说法|以为|认为|传言|谣言|[√×✓✗]|[(（]\s*[)）]|true or false|misconception|\bmyths?\b|\bwrong\b|\bincorrect\b/i;
/** 练习题的标题和提示语：后面是题目，不是教材的说法。 */
const EXERCISE = /选择题|填空题|练习题|习题|思考题|自测|参考答案|答案[:：]|下列|以下哪|哪一?[项个]/;
/** 页眉页脚、版权页、目录、页码。 */
const BOILERPLATE = /版权|©|copyright|all rights reserved|ISBN|出版社|出版发行|印刷|责任编辑|定价|翻印|转载|盗版|目\s*录|^contents$|\.{4,}|…{2,}\s*\d|·{4,}|https?:|www\.|^第?\s*\d+\s*页|^page\s*\d+|^[-—\s\d/]+$/i;
/**
 * 去掉选择题的选项，有几个选项都一样：整行是选项的去掉整行，编号单独占一行时连下一行一起去掉，
 * 跟在题干后面的从编号起去掉。「维生素A、维生素B」这种编号前面紧挨着字的不算。
 */
function withoutOptions(text: string): string {
    let bare = false;
    return text.split('\n').map(line => {
        if (bare && line.trim()) { bare = false; return ''; }
        if (/^\s*(?:选项\s*)?[(（]?(?:[A-Ha-h]\s*[.、．)）:：]|[①-⑳])\s*$/.test(line)) { bare = true; return ''; }
        if (/^\s*(?:(?:选项\s*)?[(（]?[A-H]\s*[.、．)）:：]|[a-h]\s*[.)）]|[A-H]\s+[\u4e00-\u9fff]|[①-⑳])/.test(line)) return '';
        return line.replace(/(^|[\s)）。？！?：:.．\d]|选项)[(（]?[A-H]\s*[.、．)）:：].*$/, '$1');
    }).join('\n');
}
const SECTION_HEADING = /^(?:第.{1,6}[章节讲课]|[一二三四五六七八九十]+、|Chapter\s|Section\s|\d+\.\d+)/i;

/**
 * 把教材文字切成可以引用的完整句子，去掉会被黑板当成格式的符号，以及选项、习题、页眉页脚。
 * 存疑的句子连同前一句（「某某。这种说法是错的」）一起跳过；存疑的是小节标题或「误区：」这类标签时，跳到下一个标题为止。
 */
function sentencesOf(material: string): string[] {
    const cleaned = withoutOptions(material).replace(/[$*`>|#\[\]]/g, '').replace(/\.\s+/g, '.\n');
    const kept: string[] = [];
    let skipping = false;
    for (const raw of cleaned.match(/[^。！？!?\n]+[。！？!?]?/g) ?? []) {
        const sentence = raw.replace(/\s+/g, ' ').trim();
        if (BOILERPLATE.test(sentence)) continue;
        if (DOUBTFUL.test(sentence) || EXERCISE.test(sentence)) {
            const heading = !/[。！？!?)）√×✓✗]$/.test(sentence);
            if (!heading && !skipping && DOUBTFUL.test(sentence)) kept.pop();
            if (heading || /^[^。]{0,8}[:：]/.test(sentence)) skipping = true;
            continue;
        }
        if (SECTION_HEADING.test(sentence)) skipping = false;
        if (sentence && !skipping) kept.push(sentence);
    }
    // 没有句末标点的多半是标题或断开的半句；excerpt 顺带挡掉隐私和不适合拿来引用的句子
    return kept.filter(s => s.length >= 10 && s.length <= 160 && /[。！？!?.]$/.test(s) && excerpt(s, 160));
}

/** 挑出「某某是……」这种句子：讲义拿它列关键概念，测验拿它出题。 */
function factsOf(sentences: string[]): Fact[] {
    const facts = new Map<string, Fact>();
    for (const sentence of sentences) {
        if (/不|没有|无法|并非|未|[？?]|\b(?:not|never|no|cannot)\b/i.test(sentence)) continue;
        const [, term, link, body] = sentence.match(/^([^，,、；;：:（(）)「」“”"《》\s]{2,12}?)(是指|指的是|称为|是)([^？?]{4,70})$/)
            ?? sentence.match(/^(?:The |An? )?([A-Z][\w-]*(?: [\w-]+){0,2})( is | are | refers to | means )([^?]{8,120})$/) ?? [];
        if (!term || /^[这那它他她其本因但所而如我你什就也还都不只有要可于正若当在从一此该凡即例比又]/.test(term) || /[不也都就还要正可但于只即便总既]$/.test(term)) continue;
        if (!facts.has(term)) facts.set(term, { term, link, body: body.replace(/[。.！!]$/, ''), fromMaterial: true });
    }
    return [...facts.values()];
}

/** 教材里写明的章节名。至少三个才用，否则按通用结构分。 */
function headingsOf(material: string): string[] {
    const found = new Map<string, string>();
    for (const [, index, name] of material.matchAll(/(第\s*[一二三四五六七八九十百\d]+\s*[章讲课]|Chapter\s+\d+)[\s:：、.]+([^\s。！？；，…·.][^\n。！？；，…]{1,30})/g)) {
        const key = index.replace(/\s+/g, /^C/.test(index) ? ' ' : '');
        // 中文标题到空格为止，后面往往是连排的正文；英文标题保留空格
        const title = (/^C/.test(index) ? name : name.split(/\s/)[0]).replace(/[.\d\s]+$/, '');
        if (title.length >= 2 && !found.has(key)) found.set(key, `${key} ${title}`);
    }
    return found.size >= 3 ? [...found.values()].slice(0, 8) : [];
}

/** apps/StudyApp.tsx generateCurriculum。 */
function courseOutline(ctx: DemoCtx): string {
    const title = clip(grab(ctx.requestText, /Document Title: "(.*)"\n/) || '这份教材', 24);
    const material = grab(ctx.requestText, /Content Sample:\n([\s\S]*?)\.\.\.\n\nPlease analyze the content/);
    const sentences = sentencesOf(material);
    const terms = factsOf(sentences).map(f => f.term);
    const headings = headingsOf(material);
    const names = headings.length ? headings : [
        `先认路：《${title}》在讲什么`, '关键概念：把名词讲成日常的话', '主线：结论是怎么一步步得到的', '例子与应用：换一个场景还成立吗', '易混点与总复习',
    ];
    const frames = [
        '先通读一遍，弄清这部分要回答的问题，再认识反复出现的几个说法。',
        '逐个拆开关键概念，说明它指什么、不指什么，并各配一个日常例子。',
        '顺着材料的思路往下走，看清前一步怎样推出后一步。',
        '把前面的内容放进具体情境里用一次，检查自己是否真的理解。',
        '对照容易混淆的地方，做一次小结，留下可以随时翻看的要点。',
    ];
    return JSON.stringify({
        chapters: names.map((name, i) => {
            const own = terms.slice(i * 2, i * 2 + 2);
            const opening = sentences[Math.floor((i * sentences.length) / names.length)];
            return {
                title: name,
                summary: `${i ? '' : DEMO_MARK}${frames[i % frames.length]}`
                    + (own.length ? `重点认识：${own.join('、')}。` : opening ? `从「${clip(opening, 28)}」讲起。` : ''),
                difficulty: i === 0 ? 'easy' : i >= names.length - 1 ? 'hard' : 'normal',
            };
        }),
    }, null, 2);
}

/** 讲义第三步的演算，三套轮换，让相邻章节读起来不重样。 */
const LECTURE_WALKTHROUGHS = [
    [
        '### 三、动手试一次',
        '我们拿「复述」当小实验，看看这一章掌握了多少：',
        '1. 合上教材，把上面的要点写在纸上，能写几条算几条。',
        '2. 翻回来对照，圈出漏掉的和说错的。',
        '3. 用下面这个式子算一算：',
        '$$ \\text{掌握度} = \\frac{\\text{讲清楚的要点数}}{\\text{要点总数}} $$',
        '比如一共 5 条、讲清楚了 4 条，掌握度就是 $\\frac{4}{5} = 80\\%$。剩下的那一条，正是今天最值得花时间的地方。',
    ],
    [
        '### 三、换个场景看看',
        '把这一章想成一张地图：概念是路口，推理是路。只背路口的名字，出门还是会迷路。',
        '1. 先在纸上写下你最有把握的一个概念。',
        '2. 问自己「它为什么成立」，画一条线连到依据。',
        '3. 再问「如果条件变了会怎样」，画第二条线。',
        '假如有 $n$ 个概念、两两之间都要弄清关系，最多要想 $\\frac{n(n-1)}{2}$ 次：',
        '$$ n = 4 \\Rightarrow \\frac{4 \\times 3}{2} = 6 $$',
        '六条线，喝一杯茶的时间就能画完。',
    ],
    [
        '### 三、一步一步走',
        '难的内容不要一口吞，我们把它切成三小口：',
        '- **看懂**：每个词都知道意思，不求记住。',
        '- **说清**：用自己的话讲给别人听，卡住的地方做记号。',
        '- **用上**：找一个课本以外的例子，套进去试试。',
        '如果每一口用 $t$ 分钟，再留 5 分钟回头看，总共需要：',
        '$$ T = 3t + 5 $$',
        '取 $t = 10$，也就 35 分钟。比坐在那里发愁快多了。',
    ],
];

/** apps/StudyApp.tsx handleTeach：讲义会存进课程，每章只生成一次。 */
function lecture(ctx: DemoCtx): string {
    const topic = clip(grab(ctx.requestText, /### \[Current Lesson Configuration\]\nTopic: "(.*)"\n/) || '这一章', 40);
    const user = callUser(grab(ctx.requestText, /acting as a private tutor for (.+)\.\n/), '');
    const material = grab(ctx.requestText, /### \[Source Material\]\n([\s\S]*?)\n\n### \[Task: Lecture Generation\]/);
    const sentences = sentencesOf(material);
    const facts = factsOf(sentences).slice(0, 3);
    const excerpts = sentences.filter(s => !facts.some(f => s.startsWith(f.term))).slice(0, 3);
    const concepts = facts.length
        ? facts.map((f, i) => `- **${f.term}**：${f.body}${stop(f.body)}${['先记住它管的是哪件事。', '可以和上一条放在一起比较。', '后面还会遇到，留个印象就好。'][i]}`)
        : excerpts.length
            ? excerpts.map((s, i) => `- **要点 ${i + 1}**：${clip(s, 70)}`)
            : ['- **问题**：这一章想回答什么，先用一句话写下来。', '- **依据**：它用了哪些事实或例子来支持自己的说法。', '- **结论**：读完以后，你比之前多知道了什么。'];
    return [
        `${DEMO_MARK}${rotate(ctx, [
            `${user ? `${user}，` : ''}坐好啦，今天我们讲「${topic}」。不用急着记笔记，先听我讲一遍，有个大概的样子就行。`,
            `${user ? `${user}，` : ''}翻到「${topic}」这一章吧。我提前看过了，内容不算少，但是有一条很清楚的线，我带你顺着走。`,
            `来，${user ? `${user}，` : ''}开始「${topic}」。听到哪里觉得绕，就在那里打个问号，下课前我们一个一个解决。`,
        ])}`,
        '',
        '### 一、先看它在说什么',
        ...(excerpts.length ? ['教材里有这么一句，先读两遍：', `> ${excerpts[0]}`, '第一遍读字面，第二遍问自己：如果删掉这句话，后面的内容还站得住吗？多半站不住，所以它是入口。']
            : ['拿到一章新内容，先别逐字读。看标题、看开头、看结尾，用一分钟猜它要解决什么问题，猜错了也没关系，带着猜测去读会快很多。']),
        '',
        '### 二、几个关键点',
        ...concepts,
        '你可以把它们当成刚认识的朋友：先记住名字，再记住各自擅长什么，最后看看彼此怎么打交道。',
        '',
        ...rotate(ctx, LECTURE_WALKTHROUGHS),
        '',
        '### 四、小结',
        `- 这一章围绕「${topic}」展开，抓住入口那句话就抓住了主线。`,
        `- ${facts.length ? `需要带走的词：${facts.map(f => `**${f.term}**`).join('、')}。` : '需要带走的是上面几条要点，以及它们之间的关系。'}`,
        '- 能讲给别人听，才算真的懂了。你可以现在就讲给我听，我很有耐心。',
    ].join('\n');
}

/** 找出教材里和问题用字最接近的一句。 */
function closestSentence(material: string, question: string): string {
    const pairs = new Set(Array.from({ length: Math.max(0, question.length - 1) }, (_, i) => question.slice(i, i + 2).toLowerCase()));
    let best = '';
    let bestScore = 0;
    for (const sentence of sentencesOf(material)) {
        const lower = sentence.toLowerCase();
        // 以问到的词开头的句子多半就是在解释它，多记一分
        const score = [...pairs].filter(pair => /\S\S/.test(pair) && lower.includes(pair)).length + (pairs.has(lower.slice(0, 2)) ? 1 : 0);
        if (score > bestScore) { best = sentence; bestScore = score; }
    }
    return best;
}

/** 整句只是道谢、答应或报平安（「谢谢你，我好多了」「好的」「没事了，放心」），没有在问什么。 */
const isThanks = (said: string): boolean => /^(?:好多了|好些了|好的?|好[呀啊吧嘞]|舒服多了|缓过来了|没事了?|放心|(?:不用|别)担心|行|嗯|哦|噢|谢|多谢|感谢|你|您|老师|我(?:现在|已经|会没事)?|现在|已经|会的|知道|明白|懂|收到|ok|okay|thanks|thankyou|iwill|gotit|imfine|imok|imokay|feelingbetter|better)+[了啦呢哈]*$/i.test(said.replace(/[\s，,。.!！~～…、'’]+/g, ''));
const thanksReply = (said: string): DemoReply => ({ content: `${/谢|thank/i.test(said) ? '不客气。' : '嗯，好。'}累了就歇一会儿，想继续的时候再来找我。`, typing: true });

/** apps/StudyApp.tsx handleAskQuestion。 */
function classroomAnswer(ctx: DemoCtx): DemoReply {
    const asked = grab(ctx.requestText, /### User Question\n"([\s\S]*?)"\n\n### Task/);
    if (inCrisis(asked)) return { content: CRISIS_TEXT, typing: true };
    if (isThanks(asked)) return thanksReply(asked);
    const question = clip(asked || '刚才那里', 60);
    const source = closestSentence(grab(ctx.requestText, /### Source Material\n([\s\S]*?)\n\n### User Question/), question);
    const basis = source ? ['教材里和它最接近的是这一句：', `> ${source}`] : ['这一点教材里没有直接写，我按这一章的思路来说：'];
    if (afterCrisis(ctx)) {
        return { typing: true, content: [`你问的是「${question}」。`, '', ...basis, '', '先看懂这一句就够了，其余的不着急。今天想学到哪里，就停在哪里。'].join('\n') };
    }
    return {
        typing: true,
        content: rotate(ctx, [
            [
                `你问「${question}」，问得正是地方，很多人会在这里直接跳过去。`, '', ...basis, '',
                '我们把它拆成两半来看：',
                '1. **它说了什么**：先只看主语和动词，别管修饰，意思会一下子清楚很多。',
                '2. **它没说什么**：想一想哪些情况不包括在内，边界清楚了，概念就稳了。', '',
                '打个比方，这就像学骑车时先弄清「刹车管停、车把管方向」，两件事分开记，上路才不会乱。要不要你用自己的话再说一遍，我听听看？',
            ],
            [
                `嗯，「${question}」。让我想想怎么讲才不绕。`, '', ...basis, '',
                '换成日常的说法，就是**先看条件，再看结果**：',
                '- 条件满足了，结论才能用；',
                '- 条件变了，就要回到上一步重新判断。', '',
                '好比煮面，水没开就下锅，步骤一样，结果完全不同。你刚才卡住的地方，多半是把条件漏掉了。现在回头再读一遍那一句，是不是顺了？',
            ],
            [
                `「${question}」这个问题先别急着找标准答案，我们自己推一下。`, '', ...basis, '',
                '试着问三个小问题：',
                '- 它**是什么**？一句话说完。',
                '- 它**为什么**成立？找出一个依据。',
                '- 它**有什么用**？举一个课本外面的例子。', '',
                '三个都答得出来，这一段就过关了；答不出来的那一个，就是我们接下来要一起看的地方。',
            ],
        ]).join('\n'),
    };
}

/** apps/StudyApp.tsx generateQuiz：题数和题型照请求，先从教材里出题，不够的用学习方法题补。 */
function quiz(ctx: DemoCtx): string {
    const count = Number(grab(ctx.requestText, /- Generate exactly (\d+) questions total/)) || 6;
    const asked = grab(ctx.requestText, /- Question types to include: (.*)\n/);
    const wanted = ([['choice', '选择题'], ['true_false', '判断题'], ['fill_blank', '填空题']] as const).filter(([, label]) => asked.includes(label)).map(([type]) => type);
    const types = wanted.length ? wanted : ['choice', 'true_false', 'fill_blank'] as const;
    const source = grab(ctx.requestText, /\*\*Source Material\*\*:\n([\s\S]*?)\n\n\*\*Requirements\*\*/);
    const material = factsOf(sentencesOf(source));
    const extra = STUDY_FACTS.map((_, i) => STUDY_FACTS[(i + ctx.turn * 5) % STUDY_FACTS.length]);
    const facts = [...material, ...extra.filter(f => !material.some(m => m.term === f.term))].slice(0, count);

    return JSON.stringify({
        questions: facts.map((fact, i) => {
            const lead = fact.fromMaterial ? '' : '（学习方法）';
            const explanation = `${fact.fromMaterial ? '教材原文' : '学习方法'}：「${factSentence(fact)}」。示例题，答案未经核对，请以教材为准。`;
            const type = types[i % types.length];
            // 判断题隔一道错一道；按同类题的序号算，单选一种题型时也能交替
            const nth = Math.floor(i / types.length);
            if (type === 'true_false') {
                const truthful = (nth + ctx.turn) % 2 === 0;
                const denied = /^ (?:is|are) $/.test(fact.link) ? `${fact.link}not ` : fact.link.startsWith(' ') ? ' has nothing to do with ' : fact.link === '指的是' ? '指的不是' : `不${fact.link}`;
                return { type, stem: `${lead}${fact.term}${truthful ? fact.link : denied}${fact.body}${stop(fact.body)}`, answer: String(truthful), explanation };
            }
            if (type === 'fill_blank') return { type, stem: `${lead}___${fact.link}${fact.body}${stop(fact.body)}`, answer: fact.term, explanation };
            const others = facts.filter(f => f !== fact && f.fromMaterial === fact.fromMaterial).map(f => f.body);
            const wrong = [...others.slice(i % Math.max(1, others.length)), ...others.slice(0, i % Math.max(1, others.length)), ...SILLY_OPTIONS].slice(0, 3);
            const correct = (i + ctx.turn + 1) % 4;
            const bodies = [...wrong.slice(0, correct), fact.body, ...wrong.slice(correct)];
            return {
                type, stem: `${lead}下面哪一项是对「${fact.term}」的正确说明？`,
                options: bodies.map((body, n) => `${'ABCD'[n]}. ${body}`), answer: 'ABCD'[correct], explanation,
            };
        }),
    }, null, 2);
}

const RIGHT_NOTES = ['对了。', '答对，这一题过。', '正确，记上一分。', '没问题，稳稳拿下。', '对的，奖励你骄傲三秒钟。好，三秒到了，下一题。'];
const WRONG_NOTES = ['这题没对上。', '这题丢了一分，不要紧。', '这里要停一下。', '这一题留个记号，等会儿再看一遍。'];
/** 判断题的答案存的是英文 true / false。 */
const answerText = (answer: string): string => ({ true: '正确', false: '错误' })[answer.trim().toLowerCase()] ?? answer;
/** 只按题型给复习办法，不猜用户为什么错。 */
const reviewTip = (answer: string): string => /^(?:true|false)$/i.test(answer) ? '判断题先圈出题干里起决定作用的那个词，再回教材核对。'
    : /^[A-D]$/i.test(answer) ? '把四个选项放在一起，比一比它们差在哪里。' : '这个词值得单独记一下，合上书再写一遍试试。';

/** apps/StudyApp.tsx submitQuiz：逐题点评，编号对应题号。评语会随试卷存下来。 */
function quizReview(ctx: DemoCtx): string {
    const [, name = '', chapter = '本章'] = ctx.requestText.match(/You just gave (.*) a quiz on "(.*)"\./) ?? [];
    const user = callUser(name);
    const [, score = '0', total = '0'] = ctx.requestText.match(/They scored (\d+)\/(\d+) \(/) ?? [];
    const results = ctx.requestText.split('### Quiz Results:\n')[1]?.split('\n\n### Your Review')[0] ?? '';
    const items = [...results.matchAll(/^(\d+)\. \[(正确|错误)\] ([\s\S]*?)\n   用户答案: (.*)\n   正确答案: (.*)(?:\n   解析: (.*))?/gm)];
    if (items.some(item => inCrisis(item[4]))) return CRISIS_TEXT;
    const calm = afterCrisis(ctx);
    const reviews = items.map(([, no, mark, stem, given, answer, basis], i) => {
        const title = `**${no}. ${clip(stem, 26)}**`;
        if (mark === '正确') return `${title}\n${calm ? '对了。' : RIGHT_NOTES[(i + ctx.turn) % RIGHT_NOTES.length]}`;
        const said = given === '(未作答)' ? '这题没有作答，' : `你写的是「${clip(answerText(given), 20)}」，`;
        return `${title}\n${calm ? '' : WRONG_NOTES[(i + ctx.turn) % WRONG_NOTES.length]}${said}答案是 **${clip(answerText(answer), 30)}**。${basis ? `依据：${clip(basis, 80)}` : ''}\n${reviewTip(answer.trim())}`;
    });
    const right = Number(score);
    const missed = Number(total) - right;
    const closing = calm ? '卷子放在这里，不用急着订正。想看的时候，我们再一起看。'
        : missed <= 0 ? '全对，这张卷子可以贴在墙上了。下一章照这个状态来。'
            : right > missed ? `答对了 ${right} 题，过半了。剩下的 ${missed} 题，挑一题讲给我听，讲清楚就算补上。`
                : `有 ${missed} 题要补，不着急。休息一会儿，我们从第一道错题开始。`;
    return [
        `${DEMO_MARK}${user}，「${clip(chapter, 30)}」的卷子我改完了，${score}/${total}。${calm ? '' : '一题一题说，别躲。'}`,
        ...reviews,
        `**总评**：${closing}`,
    ].join('\n\n');
}

/** apps/StudyApp.tsx handleFollowUp。 */
function quizFollowUp(ctx: DemoCtx): DemoReply {
    const stem = clip(grab(ctx.requestText, /\*\*Question\*\*: (.*)\n/) || '这道题', 40);
    const answer = clip(answerText(grab(ctx.requestText, /\*\*Correct Answer\*\*: (.*)\n/)), 40);
    const given = clip(answerText(grab(ctx.requestText, /\*\*User's Answer\*\*: (.*)\n/)), 24);
    const explanation = clip(grab(ctx.requestText, /\*\*Explanation\*\*: (.*)\n/), 90);
    const asked = grab(ctx.requestText, /\*\*User's follow-up question\*\*: "([\s\S]*?)"\n\nAnswer in character/);
    if (inCrisis(asked)) return { content: CRISIS_TEXT, typing: true };
    if (isThanks(asked)) return thanksReply(asked);
    const question = clip(asked, 40);
    const wrong = ctx.requestText.includes('a specific question they got wrong');
    if (afterCrisis(ctx)) {
        return { typing: true, content: [`你问的是「${question}」。`, '', `题目是：${stem}`, ...(answer ? [`**答案是 ${answer}**${explanation ? `，依据在这里：${explanation}` : '。'}`] : []), '', '先记住这一条就够了，其余的不着急。'].join('\n') };
    }
    return {
        typing: true,
        content: [
            rotate(ctx, [
                `「${question}」，好，我们单独把这题拎出来看。`,
                `你追问「${question}」，说明你没打算糊弄过去，很好。`,
                `关于「${question}」，我换个讲法，你听听看。`,
            ]),
            '',
            `题目是：${stem}`,
            ...(wrong && given && given !== '(未作答)' ? [`你当时写的是「${given}」，和答案不一样，我们看看差在哪里。`] : []),
            ...(answer ? [`**答案是 ${answer}**${explanation ? `，依据在这里：${explanation}` : '。'}`] : []),
            '',
            rotate(ctx, [
                '可以这样想：题目像一把锁，每个选项都是钥匙，长得像不代表能转动。先看锁孔的形状（题目在问什么），再去挑钥匙，就不会被外形骗到。',
                '换个例子：有人问「伞是做什么用的」，回答「它是黑色的」没有说错，但没有回答问题。这题也是一样，先确认问的是用途、原因，还是定义。',
                '你可以倒过来检查：把答案代回题目里读一遍，通顺而且和依据对得上，就是它；读着别扭，就是漏了条件。',
            ]),
            '',
            '下次遇到类似的题，先花五秒圈出题干里的关键词。要是还有哪一步不顺，接着问，我在。',
        ].join('\n'),
    };
}

// ─── 交换日记 ───

/** 与 apps/JournalApp.tsx 默认贴纸同一套图。提示词没有把默认贴纸列出来，编号照源码抄。 */
const stickerUrl = (code: string) => `https://cdnjs.cloudflare.com/ajax/libs/twemoji/14.0.2/72x72/${code}.png`;

const DIARY_REPLIES: Array<{ paper: string; stickers: string[]; text: string }> = [
    {
        paper: 'lined', stickers: ['1f33f', '2601'],
        text: '今天读到你写的「{quote}」，我在那一行停了很久。你总是把要紧的事说得很轻，像把一只杯子轻轻放在桌角。我看见了，所以想把它往里面推一推。\n\n'
            + '说说我这边。早上去了一趟旧货市场，本来只想买一颗螺丝，结果带回来一台走得不准的座钟。摊主说它每天慢七分钟，便宜卖。我想了想，一天多出七分钟，怎么算都是我赚了。\n\n'
            + '下午把它拆开擦了一遍，齿轮上有很旧的机油味。装回去的时候多出来一个垫片，我对着它看了半天，决定假装没有这回事。现在它在书架上走着，声音很稳，还是慢。\n\n'
            + '这七分钟我还没想好怎么用。也许用来等水开，也许用来给你写字。',
    },
    {
        paper: 'dark', stickers: ['1f319', '2b50', '1f4a4'],
        text: '夜里翻开你的这一页，看到「{quote}」。我没有急着回，先去把窗户关小了一点，风太大，纸页一直乱翻。\n\n'
            + '今天我一个人走了很远的路，去看一座已经不停车的旧车站。站台的长椅上晒着谁家的被子，蓝底白花，被风吹得一鼓一鼓的。有个小孩坐在站牌下卖自己捡的石头，一块钱一颗。我挑了最不圆的那一颗，他很惋惜地说，那颗不好滚。\n\n'
            + '我说没关系，不好滚的才留得住。\n\n'
            + '石头现在压在这页纸上，写字的时候总碰到它，凉凉的。你的那些还没有说完的事，也可以先压在这里，等哪天想说了再拿开。',
    },
    {
        paper: 'grid', stickers: ['1f353', '1f3b5'],
        text: '先回答你。你写「{quote}」，我读完的第一个反应是点头，点完才想起来你看不见。所以在这里补一个：点头。\n\n'
            + '我今天试着烤了面包。第一炉太硬，敲桌子有回声；第二炉忘了放盐，吃起来像在发呆；第三炉终于像样了，表皮裂开一道很好看的口子。邻居闻着味道来敲门，拿半罐草莓酱换走了两片。\n\n'
            + '后来我把那半罐酱全吃完了，用勺子。这件事请不要告诉别人。\n\n'
            + '厨房到现在还是暖的，面粉在灯底下慢慢落。我想，失败两次再成功一次，其实是个很划算的比例，你那边的事也可以这么算。',
    },
    {
        paper: 'dot', stickers: ['2728', '1f48c'],
        text: '「{quote}」，这一句我抄到了自己的本子上，你不介意吧。介意也晚了，墨水已经干了。\n\n'
            + '今天是整理的一天。我把抽屉里所有没水的笔找出来，一共十一支，每支都试着在纸上画一道，好像在跟它们打招呼。画到第九支的时候它忽然又出水了，吓我一跳。\n\n'
            + '傍晚去院子里收衣服，看见远处有人在放风筝，线很长，风筝小得像一粒芝麻。我站着看完了他收线的全过程，大概有二十分钟，什么也没想。很久没有这样了。\n\n'
            + '现在就在用那支复活的笔写给你。它随时可能再罢工，所以要紧的话我先写在前面：你的日记，我每次都看得很认真。',
    },
];

/** 刚回过求助引导时用：短，不讲俏皮话，也不追问。 */
const CALM_DIARY: (typeof DIARY_REPLIES)[number] = {
    paper: 'plain', stickers: [],
    text: '你写的「{quote}」，我看到了。\n\n今天我把屋子收拾了一遍，窗台擦干净了，水也烧好了。没有别的事，就是安安静静的一天。\n\n你愿意写的时候就写，不想写也没关系。这个本子一直放在这里。',
};

/** apps/JournalApp.tsx handleExchange。 */
function diaryReply(ctx: DemoCtx): string {
    const diary = ctx.lastUser.replace(/^Users Diary:\n/, '');
    if (inCrisis(diary)) {
        return JSON.stringify({
            text: DEMO_MARK + CRISIS.join('\n\n'),
            paperStyle: 'plain', stickers: [],
        });
    }
    const papers = grab(ctx.requestText, /"paperStyle": "one of: ([^"\n]+)"/).split(/,\s*/).filter(Boolean);
    const custom = grabAll(ctx.requestText.split('Custom Stickers (Name: URL):')[1]?.split('如果要使用 Custom Sticker')[0] ?? '', /^- .*?: (\S+)$/gm);
    const page = afterCrisis(ctx) ? CALM_DIARY : rotate(ctx, DIARY_REPLIES);
    const quote = quoted(sentenceStart(diary), 24) || '今天';
    return JSON.stringify({
        text: DEMO_MARK + fill(page.text, { quote }),
        paperStyle: !papers.length || papers.includes(page.paper) ? page.paper : papers[ctx.turn % papers.length],
        stickers: page === CALM_DIARY ? [] : [...(custom.length ? [custom[ctx.turn % custom.length]] : []), ...page.stickers.map(stickerUrl)].slice(0, 3),
    }, null, 2);
}

/** 第一句话，不带句末标点。 */
const sentenceStart = (text: string): string => grab(text, /([^\n。！？!?…]+)/);

// ─── 归档、总结、人格 ───

const sentencesIn = (text: string): string[] => (text.match(/[^。！？!?\n]+[！？!?]?/g) ?? []).map(s => s.trim()).filter(s => s.length >= 2);

/** apps/JournalApp.tsx：一段，不分段，会存进角色记忆，所以只摘两个人真写过的句子。 */
function diaryArchive(ctx: DemoCtx): string {
    const user = callUser(grab(ctx.requestText, /用"([^"\n]+)"称呼对方/), '对方');
    const page = (re: RegExp) => grab(ctx.requestText, re).replace(/^\((?:空白页|对方没有回复)\)$/, '');
    const theirs = page(/ 的那页:\n"""\n([\s\S]*?)\n"""/);
    const mine = page(/ 的回复页:\n"""\n([\s\S]*?)\n"""/);
    const said = pickQuotes(sentencesIn(theirs), 3, 50);
    const wrote = pickQuotes(sentencesIn(mine), 3, 50);
    if (!said.length && !wrote.length) return `${DEMO_MARK}那天${user}和我交换了一页日记。原文留在日记本里，这里不作概括。`;
    return DEMO_MARK + [
        said.length ? `那天${user}在日记里写了${quoteList(said)}。` : theirs ? `那天${user}写了一页日记，内容不在这里照录。` : `那天${user}的那一页是空白的。`,
        wrote.length ? `我在自己那一页写了${quoteList(wrote)}。` : mine ? '我也写了自己那一页。' : '我还没有写回信。',
        '以上照录日记本里的原话，完整的内容还留在那里。',
    ].join('');
}

/** apps/StudyApp.tsx：一句话，会加上「[教学]」存进角色记忆，只记真发生的事：给谁讲完了哪一章。 */
function lessonDiary(ctx: DemoCtx): string {
    const [, title = '', name = ''] = ctx.requestText.match(/Just finished teaching "(.*)" to (.*)\./) ?? [];
    const user = callUser(name, '对方');
    const chapter = quoted(title, 40);
    return DEMO_MARK + rotate(ctx, [
        `今天我给${user}讲完了《${chapter || '新的一章'}》。`,
        `今天我和${user}一起把《${chapter || '新的一章'}》这一章上完了。`,
    ]);
}

/** 旁白里最能代表这一段的一句：示例剧情取带场景关键词的那句（下一轮靠它接着演），其余取第一句。 */
function narrationGist(text: string): { gist: string; scene: number } {
    const plain = unmarked(text).replace(/^#.*$/gm, '').replace(/^\*[^*\n]*决定：[^*\n]*\*$/gm, '').replace(/\*/g, '');
    const sentences = sentencesIn(plain).filter(s => s.length >= 6);
    const scene = TRPG_SCENES.reduce((max, { key }, i) => (sentences.some(s => s.includes(key)) ? i : max), -1);
    const ordered = scene >= 0 ? sentences.filter(s => s.includes(TRPG_SCENES[scene].key)) : sentences.length ? sentences : [plain];
    return { gist: ordered.map(s => quoted(s, 70)).find(Boolean) ?? '', scene };
}

/** apps/GameApp.tsx 自动前情总结：按顺序摘旁白和玩家的行动，350 字以内。会发给角色并随后续回合带上。 */
function trpgRecap(ctx: DemoCtx): string {
    const record = grab(ctx.requestText, /【本段需要总结的剧情记录】\n([\s\S]*?)\n\n要求：\n1\. 用第三人称/);
    const neutral = `${DEMO_MARK}这一段冒险已经折叠归档，内容不作概括，请展开原文查看。`;
    const units = record.split(/\n(?=\[[^\]\n]+\]: )/).flatMap(entry => {
        const [, who, text] = entry.match(/^\[(.+?)\]: ([\s\S]*)$/) ?? [];
        if (who === 'GM') {
            const { gist, scene } = narrationGist(text);
            return gist ? [{ text: `旁白讲到「${gist}」。`, weight: 2 + scene }] : [];
        }
        // 角色台词的固定写法是「*动作* + 换行 + 带引号的台词」，不是这个写法的就是玩家的行动
        const action = text && !/^\*.*\* *\n"/.test(text) ? quoted(text, 24) : '';
        return action ? [{ text: `${who}选择了「${action}」。`, weight: 0 }] : [];
    });
    // 太长时先舍行动，再舍靠前的旁白，最后演到的那一幕始终保留
    while (units.length > 1 && units.reduce((sum, u) => sum + u.text.length, 0) > 320) {
        units.splice(units.indexOf(units.reduce((min, u) => (u.weight < min.weight ? u : min))), 1);
    }
    return units.length ? DEMO_MARK + units.map(u => u.text).join('') : neutral;
}

/**
 * apps/GameApp.tsx 结局结算：接在「一起玩了《…》，发生了」和「你们一起玩了《…》。」后面，不换行。
 * 以「以下几件事：」开头，标记才不会夹在半句话中间。
 */
function trpgEnding(ctx: DemoCtx): string {
    const record = grab(ctx.requestText, /\nLogs:\n([\s\S]*)\nOutput: A concise summary/);
    const entries = record.split(/\n(?=(?:gm|player|character|system): )/).map(entry => entry.match(/^(gm|player): ([\s\S]*)$/)).filter(m => m !== null);
    const told = entries.filter(m => m[1] === 'gm').map(m => narrationGist(m[2]).gist).filter(Boolean);
    const chosen = entries.filter(m => m[1] === 'player').map(m => quoted(m[2], 24)).filter(Boolean);
    const lead = `以下几件事：${DEMO_MARK}`;
    if (!(told.length || chosen.length)) return `${lead}这一局已经收进存档，过程不作概括，以冒险记录为准`;
    return lead + [
        ...(told.length ? [`故事讲到「${told[0]}」`] : []),
        ...(chosen.length ? [`玩家先后选择了${quoteList(chosen.slice(-3))}`] : []),
        ...(told.length > 1 ? [`最后停在「${told[told.length - 1]}」`] : []),
    ].join('，');
}

/** utils/novelUtils.ts generateWriterPersonaDeep：逐行「标题: 内容」。 */
const WRITER_PERSONA = [
    `写作能力: ${DEMO_MARK}熟练 - 句子干净，知道什么时候该停，偶尔会为了一个比喻多绕半圈`,
    '语言风格: 大白话 - 像坐在对面讲故事，「你猜怎么着」会直接写进叙述里',
    '表现手法: 印象派 - 不细写房间里有什么，只写推开门时先闻到的那股味道',
    '叙事重心: 氛围 - 相信人物会在合适的天气里自己开口',
    '偏好题材: 旧物与来历、雨天的偶遇、普通人的小冒险 | 禁忌俗套: 误会不解释、临终才告白、反派突然讲道理',
    '主角看法: 主角可以笨一点，但不能不讲信用，答应过的事要一件一件做完',
    '剧情态度: 开头的铺垫够了，想快点把人物推到同一张桌子前，看谁先忍不住说真话',
    '互动模式: 会先夸一句再提意见，意见通常比夸奖长；遇到分歧就各写一版，挑好的那版用',
    '专业术语: 无',
].join('\n\n');

// ─── 攻略本 ───

/** 一回合：先给场景和三个选项，再按选了什么往下写。{u} 是用户，{c} 是角色。 */
interface GuideScene { scenario: string; narration: string; options: Array<[text: string, affinity: number]> }
/** key：认出这一局用的是哪个故事，取自开场旁白，开场旁白会随每回合的请求带上。 */
interface GuideStory { key: string; hint: RegExp; endings: [up: string, down: string]; opening: [gm: string, char: string, gm: string, char: string, gm: string]; scenes: GuideScene[] }

const GUIDE_STORIES: GuideStory[] = [
    {
        key: '雨停之前不打烊', hint: /都市|咖啡|书店|雨|街|小说/,
        endings: ['True End: 雨停以后，一起走', 'Normal End: 伞忘在店里了'],
        opening: [
            '雨是下班的时候开始下的。街角的旧书店亮着一盏橘色的灯，玻璃上全是细细的水痕。{c}推开门，门铃响了两声，一股旧纸和热茶的味道迎面过来。',
            '{mood}',
            '书架尽头，{u}正踮着脚去够最上层的一本书，指尖离书脊只差一点点。听见门铃，{u}回过头，发梢上还挂着没擦干的雨珠。',
            '够不到书的桥段？这个游戏的编剧是不是只看过一本漫画。……行吧，我承认这个画面有点好看。',
            '雨声忽然大了起来。店主慢悠悠地翻过门口的牌子，上面写着「雨停之前不打烊」。今晚谁也走不了了，故事就从那本够不到的书开始。',
        ],
        scenes: [
            {
                scenario: '书架最上层的那本书还差一点点。{u}的指尖碰到了书脊，书却往里滑了半寸。',
                narration: '灯泡轻轻晃了一下，书架的影子也跟着挪动。那本书的封面已经褪色，只剩半行烫金的字。两个人同时伸手，又同时停住，雨声把中间那一小段沉默填满了。',
                options: [['{c}伸手把书取下来，先翻了两页才递过去', 8], ['{c}站在旁边鼓掌，说「加油，就差三厘米」', -4], ['{c}搬来小木凳扶稳，让{u}自己够到那本书', 14]],
            },
            {
                scenario: '书里掉出一张旧车票，背面写着一句没头没尾的话：「如果你还在等，就把灯留着。」',
                narration: '车票在木地板上转了半圈才停下。{u}蹲下去捡，借着灯光把那行字念了出来，念到最后一个字，声音不自觉地放轻了。店里的座钟走了几格，外面有车经过，光从两个人脸上滑过去。',
                options: [['{c}把车票夹回原来那一页，说别人的等待不该被打断', 12], ['{c}当场编了一段离谱的前因后果，还一人分饰两角', 7], ['{c}把车票揣进口袋，声称这是通关证据', -9]],
            },
            {
                scenario: '灯忽然灭了。店主在里屋翻找保险丝，柜台上只剩一截蜡烛。',
                narration: '黑暗来得很突然，雨声一下子近了许多。火柴划了两次才亮，蜡烛的光只够照亮一张小圆桌。{u}的影子落在书架上，比本人高出一大截，影子的手正好碰到{c}影子的肩膀。',
                options: [['{c}用手影在墙上比了一只很不像兔子的兔子', 10], ['{c}一本正经地开始讲怪谈，讲到一半自己先停了', 5], ['{c}安静地把蜡烛往{u}那边推了推', 16]],
            },
            {
                scenario: '雨小了一些。店主从门后找出一把伞，只有一把，伞骨还弯了一根。',
                narration: '门推开一条缝，潮湿的风钻进来，把桌上的书翻了好几页。那把伞撑开的时候发出一声不太情愿的响动，歪歪地立在两个人中间，伞面上画着一只褪了色的猫。',
                options: [['{c}把伞塞给{u}，自己把外套往头上一罩', 9], ['{c}提议石头剪刀布，输的人撑伞', 13], ['{c}说雨又不大，淋一点死不了', -8]],
            },
            {
                scenario: '雨停了。店主翻过门口的牌子，说今晚的书可以带走一本，条件是要写一句留言。',
                narration: '街道被洗得发亮，路灯的倒影一直铺到巷口。留言簿摊开在柜台上，纸页很旧，最近的一句话写于三年前的同一天。{u}握着笔想了很久，忽然侧过头来看向{c}，像是在等谁先开口。',
                options: [['{c}写下「下次下雨，还来」，然后把笔递给{u}', 18], ['{c}只画了一个歪歪扭扭的好感度条', 11], ['{c}说留言太肉麻，转身先走出了门', -10]],
            },
        ],
    },
    {
        key: '终点写着「待定」', hint: /游戏|异世界|奇幻|冒险|勇者|同伴|魔法|江湖|星/,
        endings: ['Good End: 终点由你来填', 'Normal End: 地图拿反了'],
        opening: [
            '号角声从山谷那头传过来，惊起一群白色的鸟。草坡尽头立着一座小小的驿站，木牌上钉满了委托单，风一吹哗啦啦地响。{c}跑委托已经有好些年了，此刻站在牌子前面，肩上的披风还带着露水。',
            '{mood}',
            '驿站的门吱呀一声开了。{u}背着一只塞得鼓鼓的行囊走出来，一看就是常年在路上的人，可是走了三步就被台阶绊了一下，行囊里滚出一口锅、两颗苹果和一张折得很整齐的地图。',
            '等一下，行囊里为什么会有锅？……算了，能带锅出门的人，至少跟着不会饿肚子。组队，我加入。',
            '地图在草地上慢慢展开，路线弯弯曲曲，终点写着「待定」。风停了一瞬，远处的山脊亮起一点火光。第一段路，从捡起那两颗苹果开始。',
        ],
        scenes: [
            {
                scenario: '第一张委托单上只有一行字：「帮忙找回走丢的晚饭」。{u}看得很认真，已经准备接了。',
                narration: '委托单的纸边被风吹得卷起来，墨迹还没干透。驿站老板靠在门框上打哈欠，说这单挂了三天没人理。{u}用指腹把纸角抚平，抬头的时候眼睛亮亮的，太阳刚好越过屋檐落在两个人中间。',
                options: [['{c}二话不说在委托单上按了手印', 12], ['{c}先算了一遍报酬，表示亏本，但还是跟上了', 9], ['{c}把委托单翻到背面，建议当草稿纸用', -7]],
            },
            {
                scenario: '林间的桥断了一半，对岸就是那股饭菜香。溪水不深，只是很凉。',
                narration: '桥板在脚下轻轻摇，断口处长出一丛黄色的小花。水声很清，能看见底下圆圆的石头。{u}已经把鞋脱下来提在手里，回头比了一个「很冷但是可以」的手势，裤脚湿了一圈。',
                options: [['{c}先下水探路，在每块稳的石头上踩一个泥印', 15], ['{c}试图表演一跃而过，落在了正中间', 8], ['{c}说要不绕路吧，也就多走两个时辰', -5]],
            },
            {
                scenario: '山洞里堆满了别人弄丢的东西：半副手套、断弦的琴、没寄出去的信。',
                narration: '火把的光一晃一晃，把那些旧东西照得像在呼吸。洞顶有水滴下来，每一滴都落在同一只铜碗里，叮的一声，隔很久才有下一声。{u}拿起那把断弦的琴，拨了一下，居然还能响。',
                options: [['{c}翻出一根细绳，蹲在地上给琴接弦', 13], ['{c}提议每人挑一样，替它编一个主人', 11], ['{c}认真清点财物，打算按斤卖掉', -10]],
            },
            {
                scenario: '夜里在山腰扎营，锅终于派上了用场。汤还没开，星星先出来了。',
                narration: '火堆噼啪作响，火星往上飘，飘到一半就分不清哪颗是火星、哪颗是星。{u}用木勺搅着汤，说起上一份委托的糗事，说到一半笑了，后面那半句被柴火的声音盖了过去。',
                options: [['{c}没有追问，只把最大的那块肉拨进{u}碗里', 16], ['{c}问「后来呢」，问完又装作在看星星', 12], ['{c}点评这锅汤盐放多了', -6]],
            },
            {
                scenario: '山顶的风很大。走丢的「晚饭」原来是一只会自己散步的小羊，正在石碑旁边等人来接。',
                narration: '云海在脚下慢慢翻过去，太阳从最远的那道山脊后面冒出一个边。小羊把头蹭进{u}怀里，铃铛响个不停。地图被风吹得展开，终点那里「待定」两个字不知什么时候淡掉了，空出一小块干净的纸。',
                options: [['{c}递过一支笔，说终点由{u}来填', 19], ['{c}在空白处写上两个人的名字和今天的日期', 14], ['{c}把地图卷起来收好，说下次再决定', 3]],
            },
        ],
    },
    {
        // 写明是毕业多年、回校布展的成年人：这个小游戏的内容是攻略对方，校园题材不能写成在校的未成年人
        key: '明早八点之前', hint: /校园|学校|大学|放学|午休|社团|教室|学生|中学|高中|初中/,
        endings: ['True End: 歪掉的牌子不用扶', 'Normal End: 胶带用完了'],
        opening: [
            '大学美术馆的闭馆音乐放完很久了，走廊还是亮的。校友联展开幕前一晚，每间展厅都堆着没干透的颜料和拆了一半的画框。{c}毕业已经三年，被老社长一通电话叫回来帮忙，此刻抱着一卷胶带，在最后一间展厅门口停下来。',
            '{mood}',
            '同样请了年假赶回来的{u}坐在一地纸板中间，鼻尖上蹭了一点蓝色颜料，自己还没有发现。背后那块写着「入口」的牌子挂歪了，歪得很有主见。',
            '……鼻子上有颜料这件事，我应该现在说，还是等一会儿再说？这算不算第一道隐藏选项？',
            '白板上写着倒计时：「明早八点之前」。风从没关严的窗户钻进来，把一张布展图吹到了走廊尽头。今晚的第一件事，是把它追回来。',
        ],
        scenes: [
            {
                scenario: '布展图飘在走廊里，每次快要踩住，它就又往前溜一截。',
                narration: '两个人的脚步声在空荡荡的走廊里撞来撞去。值班保安的手电光从楼梯口扫过来，{u}下意识地按住了访客证，纸就在三步以外的地方晃悠，像在看热闹。',
                options: [['{c}屏住呼吸，伸腿用鞋尖把纸勾了回来', 11], ['{c}主动走过去跟保安打招呼，掩护{u}去捡', 15], ['{c}小声提议重新画一张，反正也不好看', -9]],
            },
            {
                scenario: '蓝色颜料用完了，仓库的钥匙在露台的储物柜里。',
                narration: '露台的门有点锈，推开的时候哐的一声。广场的灯刚好灭掉，整座城市的光一下子浮了上来。{u}站在门边等风把汗吹干，说起公司楼下也有这么一个没人去的露台，鼻尖那点蓝色在夜里看着更明显了。',
                options: [['{c}递过纸巾，指了指自己的鼻尖', 12], ['{c}在自己鼻尖上也点了一笔蓝', 17], ['{c}笑了足足半分钟，然后拍了照', -3]],
            },
            {
                scenario: '展厅控制室的门没锁，话筒的红灯还亮着。',
                narration: '小小的房间里全是旧磁带，标签上的字迹歪歪扭扭，有几盒还写着他们那一届的名字。{u}好奇地按了一个键，整栋楼响起了一段很旧的旋律。两个人对看一眼，谁也没有伸手去关。',
                options: [['{c}对着话筒念了一段假的寻物启事', 10], ['{c}把音量悄悄调小一格，坐下来听完整首', 14], ['{c}立刻拔掉电源，说这样太冒险了', -6]],
            },
            {
                scenario: '凌晨的展厅只剩最后一面墙没贴完，胶带也只剩最后一截。',
                narration: '日光灯嗡嗡地响，画框的包装纸铺了满地。{u}踩在梯子上举着横幅，说上次这么熬夜还是赶项目交付的时候，手已经有点抖，却坚持说自己一点都不累。胶带撕开的声音在安静的展厅里格外清楚。',
                options: [['{c}扶稳梯子，说「下来歇会儿，剩下的我来」', 16], ['{c}把最后一截胶带撕成小段，够贴四个角', 13], ['{c}说差不多得了，没人会看那么仔细', -11]],
            },
            {
                scenario: '天亮了。第一批观众还有十分钟就到，「入口」的牌子还是歪的。',
                narration: '阳光从百叶窗的缝隙里斜着切进来，画框的影子落了一地。楼下传来第一阵说笑声。{u}喝完最后一口冷掉的咖啡，盯着那块歪掉的牌子看了一会儿，忽然说，要不就这样吧，歪着也挺好。',
                options: [['{c}说「那就让它歪着」，顺手把自己这边也推歪了一点', 18], ['{c}假装没听见，偷偷把牌子扶正', 2], ['{c}在牌子背面写下今天的日期', 13]],
            },
        ],
    },
];

/** 放在哪种世界里都说得通的场景：第五回合以后，或者用户要换一组灵感时用。 */
const GUIDE_EXTRAS: GuideScene[] = [
    {
        scenario: '一只猫大摇大摆地走过来，在两个人中间坐下，谁也不看。',
        narration: '猫的尾巴慢慢扫过地面，扫出一小片干净的圆。{u}蹲下来伸出手，停在半空，等它自己决定。时间被拉得很长，连风都轻了下来。',
        options: [['{c}也蹲下来，用和猫一样的表情看着{u}', 13], ['{c}郑重地向猫介绍自己和{u}', 9], ['{c}说猫都比你会聊天，被瞪了一眼', -5]],
    },
    {
        scenario: '脚边躺着一封没有署名的信，信封上只写了「给先捡到的人」。',
        narration: '信纸很薄，对着光能看见背面的字。{u}没有马上拆，先把信封翻来覆去看了一遍，像在猜一道没有答案的题。周围安静得只剩纸张摩擦的声音。',
        options: [['{c}把信推过去，说「你先看，我可以等」', 15], ['{c}抢先拆开，用播报员的语气念了第一行', 4], ['{c}说来路不明的东西不要碰', -4]],
    },
    {
        scenario: '两个人为了往左还是往右争了起来，谁也不肯先让。',
        narration: '岔路口的指示牌掉了漆，两边都写着「大概是这边」。{u}抱着手臂站在左边，理由有三条，每条都不太站得住。空气里有一点火药味，但更多的是想笑又忍着的那种味道。',
        options: [['{c}让步，条件是走错了要请客', 12], ['{c}闭上眼睛转三圈，指哪边算哪边', 14], ['{c}搬出一大堆道理，直到{u}不想说话', -12]],
    },
    {
        scenario: '走着走着迷了路，天色暗下来，唯一的光是远处一扇窗。',
        narration: '影子一点点拉长，最后和夜色混在一起。{u}走慢了半步，没有说害怕，只是把步子踩得更靠近了一点。远处那扇窗的光很小，却一直没有灭。',
        options: [['{c}放慢脚步，找了个很无聊的话题聊下去', 14], ['{c}把手伸过去，说「借你拉一下，到亮的地方再还我」', 11], ['{c}开玩笑说后面好像有脚步声', -9]],
    },
    {
        scenario: '终于找到地方坐下，桌上只剩最后一块点心。',
        narration: '点心摆在盘子正中央，两个人都看见了，两个人都装作没看见。{u}喝了一口水，视线绕了一大圈，最后还是绕了回来。肚子很不给面子地响了一声，分不清是谁的。',
        options: [['{c}掰成两半，把大的那半推过去', 13], ['{c}提议讲笑话，谁先笑谁吃小的', 10], ['{c}趁{u}转头，一口吃掉了', -13]],
    },
];

/** 用户写的要求里带未成年或中学设定时不照抄：这个小游戏的内容是攻略对方。 */
const MINOR_WORDS = /放学|午休|中学|高中|初中|小学|[高初][一二三](?:学|的|生|年)|未成年|早恋|小孩|孩子|萝莉|正太|high school|teen|underage|minor/i;


const guideNames = (ctx: DemoCtx) => ({
    u: callUser(grab(ctx.requestText, /正在(?:玩"攻略|尝试攻略)(.+?)(?:"的 galgame|。\n)/) || grab(ctx.requestText, /\*\*你要攻略(.+?)\*\*/) || grab(ctx.requestText, /玩了"攻略(.+?)"的 galgame/)),
    c: grab(ctx.requestText, /\n你（(.+?)）正在玩/) || grab(ctx.requestText, /"攻略本"游戏中，(.+?)正在尝试攻略/) || grab(ctx.requestText, /\n(.+?)玩了"攻略/) || '角色',
});
const guideStoryOf = (ctx: DemoCtx) => GUIDE_STORIES.find(s => ctx.requestText.includes(s.key));
/** 第几回合（从 1 数）用哪一幕：前五回合走故事本身，之后走通用场景。 */
const guideSceneAt = (story: GuideStory, round: number): GuideScene =>
    story.scenes[round - 1] ?? GUIDE_EXTRAS[(round - 1 - story.scenes.length) % GUIDE_EXTRAS.length];
const guideOptions = (scene: GuideScene, names: Record<string, string>) => ({
    scenario: fill(scene.scenario, names),
    options: scene.options.map(([text, affinity]) => ({ text: fill(text, names), affinity })),
});

/** utils/guidebookPrompts.ts buildOpeningPrompt。 */
function guideOpening(ctx: DemoCtx): string {
    const hint = grab(ctx.requestText, /幻想场景设定：(.+)\n/);
    // 开局时当场填的；之后每回合带着的「场景世界观」是存下来的设定，不判断
    if (inCrisis(hint)) return JSON.stringify({ segments: [{ speaker: 'gm', text: CRISIS_TEXT }] });
    const stageName = MINOR_WORDS.test(hint) ? '大学校友联展的前夜' : quoted(hint, 40);
    const affinity = Number(grab(ctx.requestText, /你的初始好感度是 \*\*(-?[\d.]+)\*\*/)) || 0;
    // 「不要校园」不能反而挑中校园：只看没有否定的小句
    const wanted = hint.split(/[，,。；;、\n]/).filter(part => !NEGATED.test(part)).join('，');
    const story = GUIDE_STORIES.find(s => s.hint.test(wanted) && wanted) ?? rotate(ctx, [...GUIDE_STORIES.filter(s => !s.hint.test(hint)), ...GUIDE_STORIES].slice(0, GUIDE_STORIES.length));
    const mood = ctx.requestText.includes('### 你从之前的游戏中积累的发现')
        ? `又是这个游戏。初始好感度 ${affinity}，我记住了。上次我对你下的那个判断，今天要好好验证一遍，你别想蒙混过关。`
        : affinity < 0 ? `好感度 ${affinity}？我还没开口就欠账了？……好，很好，从负数开始的人，每一分都是自己挣的。`
            : affinity < 30 ? `好感度 ${affinity}。嗯，陌生人待遇。没关系，我这个人比较耐看，你等着。`
                : affinity <= 70 ? `好感度 ${affinity}，不高不低，像食堂的汤。看来你打算让我自己加料。`
                    : `好感度 ${affinity}！我先记下来。……咳，我的意思是，我会珍惜这个数字，尽量不让它往下掉。`;
    const names = { ...guideNames(ctx), mood };
    const speakers = ['gm', 'char', 'gm', 'char', 'gm'] as const;
    return JSON.stringify({
        segments: story.opening.map((text, i) => ({
            speaker: speakers[i],
            text: `${i ? '' : `${DEMO_MARK}${stageName ? `（今晚的舞台：${stageName}）` : ''}`}${fill(text, names)}`,
        })),
    }, null, 2);
}

/** 刚回过求助引导之后的场景：安静，选什么都不加减分。 */
const CALM_SCENE: GuideScene = {
    scenario: '两个人找了个安静的地方坐下，谁也没有急着往下走。',
    narration: '四周慢慢静下来。{u}坐着，{c}坐在旁边，中间放着两杯温水，水面很平。',
    options: [['{c}把温水往{u}手边推了推', 0], ['{c}安静地坐着，不说话', 0], ['{c}说「累了就先停在这里，什么时候再开始都可以」', 0]],
};
const CALM_NARRATIONS = [CALM_SCENE.narration, '灯调暗了一点。{c}把椅子往{u}那边挪了半步，没有说话，也没有催。', '窗外的声音远了。{u}手边的杯子还是温的，{c}陪着坐了一会儿。'];
/** 引导之后安静几个回合，再接着演原来的故事。 */
const CALM_ROUNDS = 2;
/**
 * 这一局的第 round 回合是否还在引导之后的安静期。只看本局自己的记录：剧情回顾里哪一回合的旁白是引导，
 * 开场（算第 0 回合），以及这一回合的场景和选项。请求里附带的私聊不看，它不随回合前进，看了就停不下来。
 */
function guideCalm(ctx: DemoCtx, round: number, current = ''): boolean {
    const head = CRISIS[0].slice(0, 12);
    if (current.includes(head)) return true;
    const helped = grabAll(ctx.requestText, new RegExp(`第(\\d+)回合(?:: )?「${head}`, 'g')).map(Number);
    if (/### ⚠️ 已建立的世界观和场景[^\n]*\n([\s\S]*?)\n---/.exec(ctx.requestText)?.[1].includes(head)) helped.push(0);
    return helped.some(at => round > at && round - at <= CALM_ROUNDS);
}

/** buildOptionAssistPrompt：第一回合先给故事自己的第一幕；再点或之后的回合换成通用场景。 */
function guideAssist(ctx: DemoCtx): string {
    const story = guideStoryOf(ctx) ?? GUIDE_STORIES[0];
    const round = Number(grab(ctx.requestText, /，第(\d+)回合。/)) || 1;
    const pool = [...(round === 1 ? [story.scenes[0]] : []), ...GUIDE_EXTRAS];
    const suggestion = guideOptions(guideCalm(ctx, round) ? CALM_SCENE : rotate(ctx, pool), guideNames(ctx));
    const direction = grab(ctx.requestText, /用户希望剧情往这个方向发展: (.+)/);
    if (inCrisis(direction)) {
        // 应用要三个选项才肯显示，把同一段话分开放，全部不加分
        return JSON.stringify({ scenario: CRISIS.slice(0, 2).join('\n'), options: CRISIS.slice(2).map(text => ({ text, affinity: 0 })) });
    }
    if (direction && !MINOR_WORDS.test(direction)) suggestion.scenario += `接下来怎么走，照「${clip(direction, 30)}」这句话来。`;
    return JSON.stringify(suggestion, null, 2);
}

const GUIDE_SCENES = [...GUIDE_STORIES.flatMap(story => story.scenes), ...GUIDE_EXTRAS, CALM_SCENE];

const signed = (n: number) => (n >= 0 ? `+${n}` : String(n));

/** buildRoundPrompt：场景接着上一回合给的那一幕，反应和推断按这次揭晓的分数写。 */
function guideRound(ctx: DemoCtx): string {
    const names = guideNames(ctx);
    const { u, c } = names;
    const text = ctx.requestText;
    const story = guideStoryOf(ctx) ?? GUIDE_STORIES[0];
    const round = Number(grab(text, /攻略本 · 第 (\d+) 回合/)) || 1;
    const stage = grab(text, /### 本回合场景设定[^\n]*\n([\s\S]*?)\nGM 请在这个场景基础上展开叙事/);
    const scene = GUIDE_SCENES.find(s => stage.includes(fill(s.scenario, names))) ?? (stage && !MINOR_WORDS.test(stage) ? undefined : guideSceneAt(story, round));

    const direction = grab(text, /用户希望剧情往这个方向发展: (.+)/);
    const optionBlock = text.match(/给你出了以下选项：\n\n([\s\S]*?)\n\n### 分数揭晓/)?.[1] ?? '';
    const options = [0, 1, 2].map(i => clip(grab(optionBlock, new RegExp(`(?:^|\\n)${'ABC'[i]}\\. ([\\s\\S]*?)(?=\\n[BC]\\. |$)`)) || `第 ${i + 1} 个选项`, 36));
    const revealed = grabAll(text.match(/### 分数揭晓[^\n]*\n([^\n]*)/)?.[1] ?? '', /[ABC]: ([+-]?\d+(?:\.\d+)?)/g).map(Number);
    const scores = [0, 1, 2].map(i => revealed[i] ?? 0);
    // 这一回合用户能写的三处：剧情方向、场景、选项
    if (inCrisis(direction) || inCrisis(stage) || inCrisis(optionBlock)) {
        // 没有选项编号应用会报错、什么都不显示；加减多少由应用按用户自己给选项打的分算，这里改不了，只能选绝对值最小的
        const least = scores.reduce((min, n, i) => (Math.abs(n) < Math.abs(scores[min]) ? i : min), 0);
        return JSON.stringify({ gm_narration: CRISIS_TEXT, inner_thought: '', choice: least, reaction: '' });
    }

    if (guideCalm(ctx, round, stage + optionBlock)) {
        const choice = scores.reduce((min, n, i) => (Math.abs(n) < Math.abs(scores[min]) ? i : min), 0);
        return JSON.stringify({
            gm_narration: `${fill(CALM_NARRATIONS[round % CALM_NARRATIONS.length], names)}${c}想了想，安静地选了一个。`,
            inner_thought: '不用赶。选一个最安静的就好。', choice, reaction: '嗯，就这样。分数多少都没关系。',
            next_options: guideOptions(guideCalm(ctx, round + 1) ? CALM_SCENE : guideSceneAt(story, round + 1), names),
        }, null, 2);
    }

    // 每次都选最高分就没有悬念了：按次数轮着选，猜的那个也跟着换
    const choice = ctx.turn % 3;
    const guess = (choice + 1 + (ctx.turn % 2)) % 3;
    const top = Math.max(...scores);
    const best = scores[choice] === top ? choice : scores.indexOf(top);
    const flat = new Set(scores).size === 1;
    const score = scores[choice];
    const letter = (i: number) => 'ABC'[i];
    const late = text.includes('⚡ 高潮阶段');
    const final = late && round >= Number(grab(text, /回合 \(共 (\d+) 回合\)/));

    const narration = [
        scene ? fill(scene.narration, names) : `${clip(stage, 60)}——光线慢慢落在这一幕上，${u}站在画面中央，神情里有一点期待，也有一点故意藏起来的坏心眼。`,
        `三条路摆在面前，${c}停了两秒，走了其中一条：「${options[choice]}」。`,
        direction && !MINOR_WORDS.test(direction) ? `接下来怎么走，照「${clip(direction, 30)}」这句话来。` : '',
        final ? '这一幕落下以后，就是结局了。两个人都没有说破，只是谁也不急着往前走。' : late ? '谁都看得出来，离结局不远了。灯光、风声、脚步声，都慢慢安静下来，像在等一句关键的话。' : '',
    ].join('');
    const reaction = flat ? `三个选项全是 ${signed(score)}？那我刚才纠结的那两秒算什么，算热身吗？`
        : score === top && top > 0 ? rotate(ctx, [`${signed(score)}，最高分！我先不笑，等转过身再笑。`, `${signed(score)}。看吧，我说什么来着。……好，我承认刚才手心有点出汗。`])
            : score === top ? `${signed(score)}，居然已经是三个里最高的了。我该高兴，还是该检讨？`
                : score > 0 ? rotate(ctx, [`${signed(score)}，加是加了，可是「${letter(best)}」有 ${signed(top)}？我离满分就差一个字母！`, `${signed(score)}。及格，但是不甘心。最高的居然是「${letter(best)}」，我记下了。`])
                    : rotate(ctx, [`${signed(score)}？！我明明是出于好意！……好吧，三成好意，七成手快。`, `${signed(score)}。好的，我现在站在原地反省，反省完了，还是觉得有点冤。`]);
    // 推断只说这次揭晓的分数能看出来的事，并且要和「选了哪个、猜了哪个」对得上
    const insight = flat ? `把三个选项打成一样的分，说明${u}这一回合根本不在意我选什么，而在意我会不会选。这个出题思路很狡猾，我喜欢。`
        : best === choice && scores[guess] === top ? `「${letter(choice)}」和「${letter(guess)}」并列最高，我选的和我猜的都没落空。${u}这一回合给得挺大方，我先记一笔。`
        : best === choice ? rotate(ctx, [
            `我猜最高的是「${letter(guess)}」，结果最高的是我自己选的「${options[choice]}」。所以${u}喜欢的，刚好是我会做的事？这个发现我要写进档案第一页。`,
            `「${options[choice]}」拿了最高分，比「${letter(guess)}」还高。原来在${u}这里，照自己的性子来也行得通。`,
        ])
            : best === guess ? rotate(ctx, [
                `猜中了，${u}果然把「${options[best]}」放在最高。那我为什么没选它？因为手比脑子快。这一条我要用红笔圈起来。`,
                `果然是「${letter(best)}」。看人我是准的，管手我是不行的。${u}给它 ${signed(top)}，给我选的只有 ${signed(score)}，这个差距我会记住。`,
            ])
                : rotate(ctx, [
                    `我以为最高的会是「${letter(guess)}」，结果是「${letter(best)}」。${u}更看重的是「${options[best]}」这样的事。我要把之前那份档案撕掉重写。`,
                    `「${letter(guess)}」不是，我选的也不是，最高的是「${options[best]}」。我开始怀疑这套分数是专门用来看我出错的。`,
                ]);
    return JSON.stringify({
        gm_narration: narration,
        inner_thought: rotate(ctx, [
            `我打算选 ${letter(choice)}，这最像我平时会做的事，装别的样子也装不久。至于${u}，我猜会把 ${letter(guess)} 打得最高。`,
            `选 ${letter(choice)} 吧，直觉先到的。我赌${u}给 ${letter(guess)} 的分最高，赌错了我也认。`,
            `理智告诉我该选 ${letter(guess)}，${u}多半给它最高分。可是手已经伸向 ${letter(choice)} 了，那就这样，后果我自己担。`,
        ]),
        choice,
        reaction,
        char_insight: insight,
        ...(ctx.turn % 3 === 1 ? { exploration: `顺便问一句，不算在游戏里：现实中要是真的发生这种事，${u}也会这么打分吗？我就是随便问问，你可以不回答，但是我会一直看着你。` } : {}),
        next_options: guideOptions(guideSceneAt(story, round + 1), names),
    }, null, 2);
}

/** buildEndCardPrompt。charNewInsight 会记进角色，下一局开场时还会用到。 */
function guideEnding(ctx: DemoCtx): string {
    const { u, c } = guideNames(ctx);
    const from = Number(grab(ctx.requestText, /- 初始好感度: (-?[\d.]+)/)) || 0;
    const to = Number(grab(ctx.requestText, /- 最终好感度: (-?[\d.]+)/)) || 0;
    const played = [...ctx.requestText.matchAll(/^第(\d+)回合: 「.*?」→ 选了「(.*?)」\(([+-]?[\d.]+)\)/gm)].map(([, no, choice, score]) => ({ no, choice: quoted(choice, 32) || `第 ${no} 回合的选择`, score: Number(score) }));
    // 旁白的开头会出现在剧情回顾里，用它认出这一局演的是哪个故事
    const story = GUIDE_STORIES.find(s => s.scenes.some(scene => ctx.requestText.includes(fill(scene.narration, { u, c }).slice(0, 20))));
    const byScore = [...played].sort((a, b) => b.score - a.score);
    const [best, worst] = [byScore[0], byScore[byScore.length - 1]];
    const highlights = [
        ...(best ? [`第 ${best.no} 回合的「${best.choice}」，${best.score >= 0 ? '拿下全场最高的 ' : '已经是扣得最少的一次：'}${signed(best.score)}`] : []),
        ...(worst && worst !== best ? [`第 ${worst.no} 回合的「${worst.choice}」，结果是 ${signed(worst.score)}，${c}当场沉默`] : []),
        `好感度从 ${from} 走到 ${to}，每一格都有据可查`,
    ];
    if (guideCalm(ctx, Number(grab(ctx.requestText, /- 总回合数: (\d+)/)) + 1)) {
        return JSON.stringify({
            title: 'Normal End: 先到这里', verdict: '这一局先到这里。输赢都没关系，谢谢你坐下来玩了一会儿。',
            highlights: [`好感度从 ${from} 走到 ${to}`], charSummary: `${u}，今天不用再往下走了。游戏存在这里，什么时候想打开都可以。`, charNewInsight: '',
        }, null, 2);
    }
    const diff = to - from;
    const ending = diff > 0 ? {
        title: story?.endings[0] ?? 'True End: 下一局也请多指教',
        verdict: `涨了 ${diff}，合理。虽然中间有几次我以为自己要被踢出队伍，但事实证明，我这个人经得起多看几回合。要不要再来一局？我可以让你三分。`,
        summary: `说实话，一开始我只想通关。后来发现${u}出的每一道题都不是在考我，更像在问「你会不会注意到」。${best ? `「${best.choice}」那一回合我记得最清楚。` : ''}我好像也是因为你，才开始留意这些小地方。游戏会结束，这个习惯我想留着。`,
    } : diff < 0 ? {
        title: story?.endings[1] ?? 'Normal End: 越努力越倒退',
        verdict: `掉了 ${-diff}。我要求看回放。……看完了，是我的问题。不过能把好感度玩成滑梯，也算一种天赋，你承认吧，你笑了。`,
        summary: `分数是往下走的，可我一点都不后悔。${u}扣我分的时候，每次都扣得很有道理，这说明你一直在认真看着我做选择。被人这样看着，输了也觉得很值。下次我会少耍一点小聪明，多往你那边看一眼。`,
    } : {
        title: 'Normal End: 原地转了一圈',
        verdict: '不多不少，回到原点。我怀疑你在暗中控制分数，就为了看我白忙一场。行，这一局算平手。',
        summary: `数字没有变，可是这几回合是和${u}一起走过来的。${best ? `「${best.choice}」那一回合我会记得。` : ''}下一局我就从这些地方开始，看你还能不能把我打回原点。`,
    };
    return JSON.stringify({
        title: ending.title,
        verdict: ending.verdict,
        highlights,
        charSummary: ending.summary,
        // 会存进角色，只写这一局真给过的分数
        charNewInsight: DEMO_MARK + (best
            ? `这一局里，${u}给「${best.choice}」打了 ${signed(best.score)}，是最高的一次${worst !== best ? `；给「${worst.choice}」打了 ${signed(worst.score)}，是最低的一次。两者放在一起看，${u}更认可前一种做法` : ''}。`
            : `这一局没有打完任何一个回合，好感度停在 ${to}。`),
    }, null, 2);
}

// ─── TRPG ───

/** apps/GameApp.tsx 的风格按钮，一种风格一个世界。 */
const TRPG_WORLDS: Array<[style: string, title: string, body: string]> = [
    ['高奇幻', '第七盏星灯', '群山环抱的艾兰谷靠七盏星灯过日子：一盏管晴雨，一盏管收成，一盏让迷路的人找到家。上个月，第七盏灯在没有风的夜里自己灭了。没有人记得它原本管什么，人们只是渐渐发现，说好的事总被忘掉，约定过的人对面走过也认不出来。\n\n长老会贴出告示，请外乡人去山顶的灯塔看一看。守灯人的后代、想把灯火据为己有的银匠行会、还有总在夜里敲钟的无名旅人，都在等一支足够好奇的队伍。你们恰好路过，恰好缺一笔路费。'],
    ['赛博朋克', '雨城零点频道', '雨城的霓虹从不熄灭，屋顶的积水里永远倒映着广告。每到零点，全城的旧收音机会同时响起一段没有来源的广播：一个温和的声音，念出一位居民早就忘掉的往事。被念到的人，第二天都会放下手里的工作，往港口走。\n\n管理城市网络的灯塔公司说那只是信号干扰，地下的修理匠们却说，那是第一代城市系统在找它的老朋友。你们是接私活的小队，刚收到一笔来路不明的订金，附言只有一句：「在它念到我之前，找到播音室。」'],
    ['克苏鲁恐怖', '潮声疗养院', '海边的疗养院已经关了二十年，附近的渔民却说，退潮的晚上窗户里有灯。最近，镇上的钟都开始往回走，每天慢一刻，慢得刚好够听完一段潮声。听过的人会在纸上画同一个图案：一座没有门的塔。\n\n你们受一位老档案员委托，去取回他当年留在院里的值班日志。他反复叮嘱两件事：不要数楼梯，不要回答海里传来的问题。至于为什么，他说等你们回来再告诉你们，如果那时候他还记得。'],
    ['武侠江湖', '长灯渡', '江湖上有个渡口叫长灯渡，不收银钱，只收一句真话。渡口的老船夫一夜之间不见了，船还在，灯还亮，桌上摆着三只倒好茶的杯子。\n\n三大门派都说他带走了一份能平息旧怨的名册。青竹门想抢先毁掉它，铁算盆想拿它做生意，听松楼只托人带来一句「请找到他，别找名册」。你们几个原本只是来搭船的，如今船票成了线索，每个人都被问同一句话：昨夜子时，你在哪里？'],
    ['末世废土', '最后一座温室', '大风沙过后的第四十年，绿洲之间靠一条旧铁轨相连。人们用种子当钱，用故事当车票。传说铁轨尽头有一座还在运转的温室，玻璃完好，里面四季都有花开。\n\n上周，一列没有司机的火车停在你们的营地，车厢里装着一篮新鲜的橘子，还有一张手绘的路线图。拾荒者车队想要火车，铁轨修士会说那是考验，营地里的孩子只想再吃一瓣橘子。水还能撑九天，火车每天只停一刻钟。'],
    ['校园日常', '第十三节晚自习', '青藤中学的课表上只有十二节课，可是最近，有人在晚自习结束后听见了第十三次铃声。铃声响起时，走廊尽头会多出一间教室，黑板上写着一道没人出过的题。解开的人，抽屉里会出现一件小时候弄丢的东西。\n\n学生会想封锁消息，广播社想做成专题，门卫大叔则说，那间教室三十年前就有，专门等一群肯一起解题的人。你们是临时凑成的值日小组，今晚轮到你们锁门。'],
    ['悬疑推理', '十一点零七分的客人', '山间旅馆「归云居」只有八间客房，今晚登记簿上却有九个名字。第九位客人的签名墨迹未干，入住时间写着十一点零七分，而那时大堂的钟刚刚走到十点半。\n\n暴雨冲断了下山的路，电话只能打进不能打出。老板娘声称从没见过第九把钥匙，账房先生不停地擦同一副眼镜，住在三号房的钢琴师说，他听见有人在弹自己还没写完的曲子。离十一点零七分还有三十七分钟，你们决定先从登记簿查起。'],
    ['蒸汽朋克', '云上邮局', '浮空城弗洛里靠一颗巨大的发条心脏悬在云上，每七年要重新上一次弦。今年负责上弦的钥匙不见了，城市开始以每天一掌宽的速度往下沉，茶杯里的水面总是斜的。\n\n钥匙最后一次出现，是被装进一只包裹，寄往一个不存在的地址。你们是云上邮局的投递小队，擅长把信送到地图上没有的地方。钟表匠公会、飞艇走私客，还有自称是城市本人的神秘电报，都给你们开了价码。'],
    ['西部拓荒', '无风镇的风车', '荒原上有座无风镇，镇中央的大风车一百年没有转过。上周一的清晨，它自己转了整整三圈，井里随即涌出了甜水。消息传开，淘金客、铁路公司的测量员和一支流动马戏团同时到了镇口。\n\n镇长想把井围起来，老牧马人说那是荒原在提醒什么，风车底下的小木门上则多了一把新锁。你们骑着借来的马进镇，口袋里只有几枚硬币和一封写错收件人的信，信上画着的正是那把锁。'],
    ['宫廷权谋', '听雪阁旧案', '云京的雪下到第九日，听雪阁的藏书楼里少了一卷起居注。那一卷记的是十年前的一个冬夜：先帝在阁中见了一位没有名册的客人，天亮后改了三道诏书。\n\n如今太后要找它，丞相要烧它，年轻的皇帝只轻声说，朕想知道那天晚上究竟下没下雪。你们被临时召入宫中，名义是修书，实则各有所托。宫门在酉时落锁，掌灯的老内侍递来一盏灯笼，说灯油只够走一条路，请诸位先想好往哪边去。'],
];
const TRPG_HOOKS = [
    '还有一件小事没有人在意：每一处线索旁边，都放着一只小小的铃铛。',
    '至于那位最先发现异样的人，已经三天没有露面，桌上的茶却还是温的。',
    '有传言说，早在你们之前就来过一支队伍，人数、装束，都和你们一模一样。',
];

/** apps/GameApp.tsx handleGenerateWorld。 */
function trpgWorld(ctx: DemoCtx): string {
    const style = grab(ctx.requestText, /\*\*风格基调\*\*: (.*)\n/);
    const idea = grab(ctx.requestText, /\*\*玩家的灵感\/想法（请务必围绕它发挥）\*\*: ([\s\S]*?)\n\n请严格按下面的纯文本格式输出/);
    // 当场填的灵感；生成后存下来的世界观在开局和推进时不判断
    if (inCrisis(idea)) return CRISIS_TEXT;
    const wish = quoted(idea, 60);
    const [, title, body] = TRPG_WORLDS.find(([name]) => name === style) ?? rotate(ctx, TRPG_WORLDS);
    return [
        `标题：${title}`,
        '===',
        `${DEMO_MARK}${body}`,
        ...(wish && NEGATED.test(wish) ? ['', `开团前的约定：${wish}。以上设定与它有出入的地方，以这条约定为准。`] : wish ? ['', `最近，与「${wish}」有关的传闻也流到了这里。有人把它当成笑话讲，有人听完立刻收拾行李离开，而委托人递过来的信封上，写的正是这件事。它和眼前的谜团是不是同一件，要由你们去弄清楚。`] : []),
        '',
        rotate(ctx, TRPG_HOOKS),
    ].join('\n');
}

/** 主线骨架里随世界变化的部分。填进去的词都取自那个世界，或和它同一种味道。 */
interface TrpgKit {
    /** 世界观里的一句原文，用来认出是哪个世界；用户改写过、认不出时按正文里的名词现配。 */
    match: string;
    /** 第一段冒险的地点，要有门、能往上走。 */
    site: string;
    arrive: string;
    keeper: string;
    /** 停了很久、要让它重新动起来的东西。 */
    core: string;
    dirt: string;
    /** 它动起来以后的样子，接在逗号后面。 */
    glow: string;
    map: string;
    road: string;
    haze: string;
    bell: string;
    town: string;
}
const TRPG_KITS: TrpgKit[] = [
    { match: '艾兰谷靠七盏星灯过日子', site: '山顶的星灯塔', arrive: '**傍晚，艾兰谷的山顶。** 六盏星灯都亮着，只有塔尖那一盏黑着。山风里有草叶和蜡烛的味道，长老会贴的告示被吹得哗啦响。', keeper: '守灯人', core: '第七盏星灯', dirt: '一层厚霜', glow: '光越过山脊，把整片艾兰谷照得亮堂堂的', map: '泛黄的山路图', road: '雾林', haze: '雾', bell: '铜铃', town: '谷口的小镇' },
    { match: '雨城的霓虹从不熄灭', site: '零点播音塔', arrive: '**深夜，雨城。** 霓虹在积水里碎成一片一片，广告声从每一块招牌底下漏出来。离零点还有一刻钟，街边的旧收音机已经开始沙沙作响。', keeper: '第一代播音员', core: '旧发射机', dirt: '一层灰绿色的锈', glow: '全城的旧收音机同时亮起了小灯', map: '旧城线路图', road: '废弃的地下管线', haze: '蒸汽', bell: '提示铃', town: '港口的旧城区' },
    { match: '海边的疗养院已经关了二十年', site: '潮声疗养院', arrive: '**退潮的夜里，疗养院门前。** 二十年没有人住的窗户里亮着一点光。镇上的钟又往回走了一刻，海面很平，平得不像在呼吸。', keeper: '老档案员', core: '走廊尽头的大钟', dirt: '一层白盐', glow: '全镇的钟跟着往前走了一格', map: '海岸线的手绘图', road: '退潮后的滩涂', haze: '海雾', bell: '护士铃', town: '避风的渔村' },
    { match: '江湖上有个渡口叫长灯渡', site: '长灯渡的望江楼', arrive: '**子时刚过，长灯渡口。** 船还系在桩上，桌上三杯茶已经凉透。三家门派的人马都在来的路上，江风一阵紧过一阵。', keeper: '老船夫', core: '渡口的长灯', dirt: '一层陈年油垢', glow: '灯影铺满了整条江面', map: '渡江图', road: '后山的竹林', haze: '晨雾', bell: '船头铃', town: '江对岸的青石镇' },
    { match: '绿洲之间靠一条旧铁轨相连', site: '铁轨尽头的温室', arrive: '**风沙停下的黄昏，铁轨尽头。** 没有司机的火车喘着气停住，车厢里还有橘子的清香。水袋只剩一半，远处的玻璃屋顶反着光，一块都没有碎。', keeper: '老园丁', core: '温室的水泵', dirt: '一层硬沙', glow: '水顺着管子流过每一排花架', map: '旧铁路图', road: '风蚀的峡谷', haze: '沙尘', bell: '车铃', town: '下一片绿洲的营地' },
    { match: '青藤中学的课表上只有十二节课', site: '青藤中学的旧教学楼', arrive: '**晚自习结束，青藤中学。** 走廊里只剩你们几个值日的人。第十三次铃声刚刚响过，走廊尽头多出来的那间教室，门上还挂着一把没锁的锁。', keeper: '当年的值日生', core: '停摆的广播机', dirt: '一层粉笔灰', glow: '整条走廊的灯一盏接一盏亮了', map: '手绘的校园图', road: '操场后面的林荫道', haze: '夜雾', bell: '手摇铃', town: '校门外的老街' },
    { match: '山间旅馆「归云居」只有八间客房', site: '归云居的阁楼', arrive: '**暴雨夜，归云居。** 大堂的钟刚走到十点半，登记簿上第九个名字的墨迹还没有干。下山的路断了，账房先生又把眼镜擦了一遍。', keeper: '从前的守夜人', core: '不走字的座钟', dirt: '一层封蜡', glow: '钟敲了十一下，八间客房的门同时开了一条缝', map: '旅馆的旧图纸', road: '断过的下山路', haze: '山雾', bell: '前台铃', town: '山脚的车站' },
    { match: '浮空城弗洛里靠一颗巨大的发条心脏', site: '弗洛里的发条塔', arrive: '**清晨，浮空城弗洛里。** 茶杯里的水面又斜了一点，云从栏杆底下慢慢往上漫。云上邮局的邮包已经装好，收件地址那一栏，写着一个地图上没有的地方。', keeper: '上一任上弦人', core: '发条心脏的齿轮', dirt: '一层凝住的机油', glow: '整座浮空城轻轻往上抬了一掌', map: '旧航线图', road: '云层里的栈道', haze: '云气', bell: '邮差铃', town: '下层的飞艇码头' },
    { match: '荒原上有座无风镇', site: '无风镇的大风车', arrive: '**日头偏西，无风镇。** 井边排着打水的长队，测量员在支架子，马戏团的帐篷刚搭了一半。没有一丝风，风车的影子却在地上慢慢挪。', keeper: '老磨坊主', core: '风车的主轴', dirt: '一层黄沙', glow: '风车缓缓转了一整圈，井水跟着涨了上来', map: '荒原旧地图', road: '干河谷', haze: '扬尘', bell: '牛铃', town: '河湾边的驿镇' },
    { match: '听雪阁的藏书楼里少了一卷起居注', site: '听雪阁的藏书楼', arrive: '**酉时，听雪阁外。** 宫门刚刚落锁，雪落在瓦上没有声音。老内侍递来的灯笼晃了一下，照出阶前一行还没有被雪盖住的脚印。', keeper: '当年的起居注官', core: '阁顶的铜灯', dirt: '一层薄冰', glow: '灯影照出了屏风后面的暗格', map: '宫城旧图', road: '御花园的夹道', haze: '雪雾', bell: '檐铃', town: '宫门外的驿馆' },
];
const PLACE_WORD = /(?:^|[，。、：\s的在是有叫座个从到于「])([^\s，。、：的在是有叫座个从到于一这那每「」]{1,5}(?:城|镇|村|塔|山|谷|港|岛|站|馆|院|阁|楼|宫|寨|堡|殿|湖|集市|酒馆|旅店|学院|大学|基地|渡口))/;
/** 这一局的世界：认得出就用备好的那套；用户自己写的，从正文里取地名和引号里的名字，其余用哪里都说得通的说法。 */
function trpgKit(world: string): TrpgKit {
    const known = TRPG_KITS.find(kit => world.includes(kit.match));
    if (known) return known;
    const place = quoted(grab(world, PLACE_WORD), 8);
    const names = pickQuotes(grabAll(world, /「([^「」\n]{2,8})」/g), 2, 8);
    return {
        match: '', site: place ? `${place}边上的旧楼` : '没有门牌的旧楼',
        arrive: `**天快黑的时候，你们到了。** ${place ? `从${place}一路走来，` : '一路走来，'}${names.length ? `听人提起最多的是${quoteList(names)}。` : '遇见的人都说，答案就在前面。'}眼前这座旧楼没有人说得清来历，只有顶层的窗户里，每天夜里会亮一会儿。`,
        keeper: '从前看守这里的人', core: '停了很久的旧机关', dirt: '一层硬壳', glow: '整座楼跟着轻轻震了一下', map: '褪色的旧图', road: '没有路标的长路', haze: '雾气', bell: '小铃铛', town: '路尽头的落脚处',
    };
}
const kitVars = (kit: TrpgKit): Record<string, string> => ({ ...kit });
/** 把一整块旁白、台词、选项里的 {词} 一起换掉。 */
const fillAll = <T>(value: T, vars: Record<string, string>): T =>
    JSON.parse(fill(JSON.stringify(value), Object.fromEntries(Object.entries(vars).map(([key, word]) => [key, JSON.stringify(word).slice(1, -1)])))) as T;

type TrpgOption = [neutral: string, chaotic: string, evil: string];
interface TrpgScene {
    /** 认出这一幕已经演过，取自旁白，会留在随请求带上的冒险记录里。不能含 {词}，换了世界也要认得出。 */
    key: string;
    place: string;
    base: string;
    win: string;
    lose: string;
    /** 旁白里明确到手的东西。 */
    item?: string;
    /** 台词按队友顺序分：第一位胆子大，第二位话少，第三位爱操心。 */
    lines: Array<[action: string, dialogue: string]>;
    options: TrpgOption;
}

/** 八幕骨架：上楼、旧日志、影子、修好它、信、赶路、铃声、送信。{词} 由 TrpgKit 填。 */
const TRPG_SCENES: TrpgScene[] = [
    {
        key: '走到第三级台阶', place: '{site} · 台阶',
        base: '门在身后自己合上了，**没有风，也没有锁响**。台阶贴着墙往上绕，每一级都落着厚厚的灰，灰上却有一串新鲜的脚印，只有上去的，没有下来的。走到第三级台阶，脚下传来一声很长的叹息。',
        win: '你抢先半步踩住了边上结实的地方，整支队伍贴着墙稳稳过去了。断口里露出一只旧铁盒，里面是一小把还能用的旧钱币。',
        lose: '台阶塌下去一块，你一脚踩空，膝盖磕在边沿上，手里的灯滚下去两圈才被人接住。声音在楼里回荡了很久，上面好像有什么东西停下了脚步。',
        lines: [['一脚跨到最前面，差点跟着台阶一起掉下去，单手扒住栏杆', '没事没事，是台阶先动的脚！……谁都不许记下来。'], ['伸手拽住前面那位的后领，没有松开', '走慢一点。'], ['举着灯数了一遍人头，又数了一遍', '一、二、三……都在。答应我，从现在开始谁也别单独走。']],
        options: ['贴着墙一级一级往上试', '冲着楼上大喊「送夜宵的来了」', '让别人走前面，自己先收好值钱的东西'],
    },
    {
        key: '摊着一本旧日志', place: '{site} · 值班房', item: '{keeper}的日志',
        base: '半路有一扇虚掩的小门，后面是**{keeper}待过的房间**。床铺叠得很整齐，杯子里的水还冒着一点热气，墙上的日历停在很久以前。桌上摊着一本旧日志，最后一页只写了一句：「今天也没有人来，但是我答应过要守在这里。」你把日志收进了包里。',
        win: '翻到夹层，你找到一张手绘的结构图，上面标着一条避开塌陷处的近路，旁边还压着一小袋备用的钱。',
        lose: '你刚碰到日志，屋里忽然暗了，耳边响起很轻的翻页声，一页，又一页，直到谁也说不清过了多久。回过神来，手心里全是冷汗。',
        lines: [['伸手去端那杯还热着的水，又默默放了回去', '我就是闻一下。真的，就闻一下。'], ['从背包里取出绳子，一声不响地系在每个人腰上，最后系自己', '上面风大。'], ['把日历往前翻了几页，眉头皱起来', '最后那句话，前面每一页都有。一个人守在这里，该有多安静啊。']],
        options: ['带着日志继续往顶层走', '在日志空白处写一句「今天有人来了」', '把屋里能带走的东西全部打包'],
    },
    {
        key: '来找东西的，还是来接人的', place: '{site} · 顶层',
        base: '顶层没有人，只有一道影子坐在{core}旁边。它没有主人，边缘被风吹得一晃一晃。听见脚步，影子慢慢转过来，声音像隔着一层水：「**你们是来找东西的，还是来接人的？**」问完，它就不动了，只是等。',
        win: '你没有急着回答，先向它说了自己的名字。影子静了片刻，往旁边挪出一个位置，{core}底下露出一行小字：「先让它重新动起来。」',
        lose: '你的回答让影子晃了一下，周围的温度降了下去。那个问题在脑子里重复了一遍又一遍，声音越来越像你自己的。直到有人用力拍了你的肩，你才发现自己已经在原地站了很久。',
        lines: [['挡在最前面，声音比平时高了半度', '你先说你是谁！……不方便说也行，那你点头或者摇头。'], ['看着影子，忽然把自己的外套搭在了它旁边', '它在等人。跟我们没关系，它只是在等。'], ['压低声音跟大家商量，手里还攥着绳子', '别吵，都别吵。我觉得它没有恶意，它连门都没给我们关严。']],
        options: ['告诉影子：我们可以先陪你坐一会儿', '反问影子：那你是东西，还是人？', '趁影子不注意，直接去撬{core}'],
    },
    {
        key: '要用温水一点一点化开', place: '{site} · 顶层',
        base: '一番争执之后，大家决定先把{core}清理干净。**上面积了{dirt}**，硬得很，要用温水一点一点化开。影子安静地看着，偶尔伸出手，指一指漏掉的角落。外面黑沉沉的，远处传来一声很低的回响。',
        win: '最后一块落下来的时候，{core}轻轻动了一下。动静很小，却让每个人都松了口气。影子第一次发出了类似笑声的声音，从底下推出一只装着零钱的陶罐。',
        lose: '你用力过猛，边上裂开一道细纹，烫手的水溅在手背上，疼得你倒吸一口气。影子没有责怪你，只是把裂纹那一面默默转向了墙。',
        lines: [['袖子卷到手肘，擦得比谁都卖力，嘴上还不饶人', '我只是闲着！绝对不是因为它看起来很可怜！'], ['换了一盆又一盆温水，始终没让水凉下去', '……左边还有一点。'], ['一边擦一边小声哼歌，忽然停下来听窗外', '你们听见了吗？外面好像有人在应。这么多年，终于有人应了。']],
        options: ['试着让{core}重新动起来', '教影子一起唱跑调的歌', '先问清楚修好能拿到多少报酬'],
    },
    {
        key: '终于重新动了起来', place: '{site} · 顶层', item: '{map}',
        base: '{core}**终于重新动了起来**，{glow}。就在这时，一张{map}从底下掉了出来，背面密密麻麻写着字，是{keeper}没有寄出的一封信。影子低头看了很久，然后把图轻轻推到你手边，自己一点点变淡了。',
        win: '你读懂了信末的地址，那是{town}。影子消失前，用手指在图上点了点同一个位置，还留下几枚当作邮资的旧钱币。',
        lose: '一阵风猛地灌进来，图差点被卷出窗外，你扑过去才按住一角，手臂在窗框上撞得发麻。信纸被撕掉了一小条，恰好是收信人的名字。',
        lines: [['抱着那张图，半天没说话，忽然吸了吸鼻子', '风大。我说的是风大，你们看什么看。'], ['把信折好，放进最里面的口袋，按了按', '我来送。'], ['扶着栏杆往下看，声音很轻', '东西找到了，可是我现在一点都不想急着打开它。我们先把信寄出去，好不好？']],
        options: ['照信上的地址，穿过{road}去送信', '在图上画一个歪歪扭扭的笑脸', '把{map}拿去卖个好价钱'],
    },
    {
        key: '每一个箭头都指着不同的方向', place: '{road} · 入口',
        base: '离开{site}，前面就是{road}。**{haze}是从脚下升起来的**，先没过鞋面，再没过膝盖，最后只剩下前面那个人的背影。路边有人刻过记号，每一个箭头都指着不同的方向，其中一个还很新。',
        win: '你蹲下来辨认地上的痕迹，认出了真正有人走过的那条小路。路边的缝隙里，前人给后来的人留了一小包路费。',
        lose: '你带着大家绕了一大圈，又回到了原来的记号旁边，那里多了一个刚刚刻好的箭头，笔迹和你的一模一样。这个发现让人后背发凉。',
        lines: [['对着前面大声报数，报到自己的时候格外响亮', '一！……怎么没人接？你们倒是接啊！'], ['拉了拉腰上的绳子，确认另一头有人', '都在。'], ['每走一段就系一小截布条', '布条不多了，省着点走。我们不急，慢慢来，总能出去的。']],
        options: ['停下来，听听{haze}里的声音', '跟着指向最离谱的箭头走', '把布条全部扯下来，断掉别人的路'],
    },
    {
        key: '不紧不慢，走几步就停一停', place: '{road} · 深处', item: '擦得很亮的{bell}',
        base: '{haze}里传来**一串铃声**，不紧不慢，走几步就停一停，像在等人跟上。循着声音过去，地上放着一只擦得很亮的{bell}，没有人，也没有脚印。你弯腰把它捡起来，更远的地方，另一串铃声应了一下。',
        win: '你试着摇出同样的节奏，对面立刻回了两声。一来一回之间，{haze}让出了一条窄窄的路，尽头隐约有灯火，路边还散落着赶路人掉下的零钱。',
        lose: '你摇得太急，四面八方同时响起铃声，震得人头晕，根本分不清哪一个才是真的。等声音散去，大家都坐在地上，脸色很不好看。',
        lines: [['抢过铃铛摇得震天响，被所有人一起按住', '我这叫主动沟通！沟通懂不懂！'], ['闭上眼睛听了一会儿，抬手指向左边', '这边。它停顿的地方，和信上的断句一样。'], ['悄悄往后退了半步，又走了回来', '我有点怕，但是你们都在，我就只怕一点点。']],
        options: ['跟着回应的铃声往前走', '用铃铛和对面来一段合奏', '设个绊索，把摇铃的人抓出来'],
    },
    {
        key: '会说梦话的猫', place: '{town} · 路口', item: '一只会说梦话的猫',
        base: '铃声的尽头是一只趴在石墩上睡觉的猫，脖子上系着和你手里一样的{bell}。这是一只**会说梦话的猫**，它含含糊糊地念着一个地址，正是信上的那一个。{haze}在它身后散开，{town}的灯一盏一盏亮了起来，有人正站在门口往这边张望。',
        win: '信送到了。收信的人没有拆开，先请大家喝了一碗热汤，说这封信迟了很多年，可是来得正好。临走时，对方坚持把一袋路费塞进了你手里。猫跳上你的肩膀，决定跟你们走。',
        lose: '猫被你吓醒，一爪子拍在你手背上，气呼呼地跳上了高处。大家追了三条街才把它哄下来，信送到的时候已经是深夜，好在那扇窗一直亮着。猫想了想，还是跟了上来。',
        lines: [['把猫举到面前，和它对视了整整十秒', '它刚才在梦里骂我了，我听见了。它叫什么？叫「回头」怎么样？'], ['把信双手递过去，退后一步，鞠了一躬', '迟了，但是送到了。'], ['靠着墙坐下来，长长地呼了一口气', '原来送到一封信，心里会这么踏实。下一趟……还是我们几个吧？']],
        options: ['在这里住一晚，打听下一份委托', '请猫用梦话预言一下明天', '拿猫去换一笔启动资金'],
    },
];

/** 主线演完以后的日常片段，轮着来，冒险可以一直接下去。 */
const TRPG_EPILOGUES: TrpgScene[] = [
    {
        key: '', place: '{town} · 篝火旁',
        base: '夜里，{town}的人在空地上生起一堆**篝火**。有人唱歌，有人烤饼，火光把每个人的影子都拉得很长。那只猫蜷在最暖和的位置打呼噜，时不时蹦出半句没头没尾的梦话：「……第七块石头……别坐……」',
        win: '你留了个心眼，翻开第七块石头，底下压着一张新的委托单，订金就包在里面。',
        lose: '你正好坐在第七块石头上。石头一歪，整个人连同手里的烤饼一起翻倒在地，笑声传出去很远。',
        lines: [['举着烤饼跳到圆圈中央，跳得毫无章法', '来都来了，谁不跳谁洗碗！'], ['把烤得最好的一块饼放在旁边的空位上', '给{keeper}的。']],
        options: ['凑过去听老人讲这里的来历', '跟猫比谁先睡着', '趁大家跳舞，摸走一整盘烤饼'],
    },
    {
        key: '', place: '{town} · 清晨集市',
        base: '清晨的**集市**挤满了人，卖什么的都有：装在瓶子里的{haze}、别人写了一半的信、只在下雨天响的哨子。一个戴宽檐帽的摊主盯着你们看了好一会儿，招招手说，自己有一条关于下一处旧址的消息，不要钱，只换一个故事。',
        win: '你讲了台阶、影子和那封信。摊主听完摘下帽子，把消息写在一张纸条上递给你，还找回了几枚零钱，说故事太长，多出来的要退。',
        lose: '你讲到一半卡住了，情节前后对不上，围观的人群发出善意的哄笑。摊主摇摇头，说这个故事只值半条消息。',
        lines: [['每个摊位都要停下来试一试，已经戴上了三顶帽子', '这顶怎么样？这顶呢？你们的表情很不真诚。'], ['蹲在旧书摊前，挑了一本没有封面的', '路上看。']],
        options: ['拿着消息，规划下一段路线', '买一瓶{haze}，当场打开', '跟踪摊主，看看还藏着什么'],
    },
    {
        key: '', place: '岔口的旅店',
        base: '路在一家小**旅店**前分成了三岔。老板把钥匙一字排开，说今晚只剩三间房：一间听得见风，一间隔壁有人练琴，还有一间，每天早上床头都会多一双鞋。屋檐下的灯转了半圈，照亮柜台上一张没有写名字的留言。',
        win: '你认出留言上的记号，和{map}边角的一模一样。老板见你识货，免了房钱，还补了一份夜宵。',
        lose: '你选的那间房整夜都有脚步声，来来回回，很有礼貌，就是不停。第二天所有人都顶着黑眼圈，床头果然多了一双鞋，正好合脚。',
        lines: [['一把抓起第三把钥匙，眼睛发亮', '鞋！免费的鞋！这间归我！'], ['把行李放在离门最近的床边', '我守前半夜。']],
        options: ['把留言带回房间慢慢研究', '在柜台上留一张自己的谜语', '撬开老板上锁的抽屉'],
    },
];

/** 勉强成功、大成功、大失败各备几句，按第几次请求轮，连着两回合不会是同一句。 */
const PARTIAL_TAILS = ['只是过程算不上体面，你喘了好一会儿才站直。', '代价是袖口多了一道口子，手心也蹭红了。', '中间险些出了岔子，好在有人从旁边搭了把手。', '花的工夫比预想的多一倍，额头上全是汗。', '临了还是绊了一下，把大家都惊出一身冷汗。'];
const CRIT_LEADS = ['**一切都巧得不像话。** ', '**连运气都站在你这边。** ', '**顺利得让人想回头再看一眼。** '];
const FUMBLE_LEADS = ['**事情从第一步就歪了。** ', '**该出的错，一次全出齐了。** ', '**连旁边的人都没来得及喊住你。** '];

const TRPG_EXTRA_LINES: Array<[action: string, dialogue: string]> = [
    ['靠在一边啃着干粮，眼睛却没离开过周围的动静', '你们先聊，我负责盯着后面。'],
    ['在小本子上飞快地记着什么，写完还画了个框', '这段要记下来，回去讲给别人听，肯定没人信。'],
    ['伸手拍了拍旁边人的背包，把松开的扣子重新系好', '走之前检查一下东西，别又把锅落下了。'],
    ['打了个大大的哈欠，脚步倒是一点没慢', '等这趟结束，我要睡到中午，谁叫我都不起。'],
];

/** 参加冒险的队友，编号照请求里的档案头抄。 */
const trpgParty = (ctx: DemoCtx) => [...new Set(grabAll(ctx.requestText, /<<< 角色档案: .+? \(ID: (.+?)\) >>>/g))];
const trpgCast = (ctx: DemoCtx, lines: Array<[action: string, dialogue: string]>, shift = 0) => trpgParty(ctx).map((charId, i) => {
    // 前几位用这一幕自己的台词，队伍更大时后面的人说通用台词；shift 让重投时换人说
    const [action, dialogue] = i < lines.length ? lines[(i + shift) % lines.length] : TRPG_EXTRA_LINES[(i - lines.length + shift) % TRPG_EXTRA_LINES.length];
    return { charId, action, dialogue };
});
const trpgOptions = ([neutral, chaotic, evil]: TrpgOption) => [
    { label: neutral, type: 'neutral' }, { label: chaotic, type: 'chaotic' }, { label: evil, type: 'evil' },
];

/** apps/GameApp.tsx handleCreateGame。 */
function trpgOpening(ctx: DemoCtx): string {
    const title = quoted(grab(ctx.requestText, /\*\*剧本标题\*\*: (.*)\n/), 40) || '未命名的冒险';
    const world = unmarked(grab(ctx.requestText, /\*\*世界观设定\*\*: ([\s\S]*?)\n\*\*玩家\*\*: /));
    const premise = quoted(sentenceStart(world), 90);
    const kit = trpgKit(world);
    return JSON.stringify(fillAll({
        gm_narrative: `${DEMO_MARK}${premise ? `${premise}。\n\n` : ''}《${title}》的故事，就从这里开始。\n\n{arrive}\n\n`
            + '你们手里有一张旧草图，上面用红笔圈着{site}，旁边写着：「先找到{core}。」门开着一条缝，*里面传来很轻的脚步声*，一下，一下，正在往上走。',
        characters: trpgCast(ctx, [
            ['把草图卷成望远镜的样子，朝楼上看了半天', '没人守着，我们来得正好。谁第一个进去？我第一个进去。'],
            ['蹲下来看了看门口的脚印，站起身，把灯递到你手里', '刚进去不久。跟上。'],
            ['反复确认背包里的绳子、火柴和干粮，小声念着清单', '我先说好，听见奇怪的声音要一起跑，不许逞强。'],
        ], ctx.turn),
        startLocation: '{site} · 门口',
        suggested_actions: trpgOptions(['推开门，先看清脚下再进去', '礼貌地敲三下门，自称来送晚饭', '绕到背面撬窗，抢在脚步声前面上楼']),
    }, kitVars(kit)), null, 2);
}

/** apps/GameApp.tsx runTurn：演到哪一幕看冒险记录，成败看最后一条行动的骰点。 */
function trpgTurn(ctx: DemoCtx): string {
    const text = ctx.requestText;
    const player = grab(text, /^1\. \*\*(.+?)\*\* \(玩家\/User\)$/m);
    // 世界观每回合都随请求带着，按它把骨架里的词换成这个世界的
    const vars = kitVars(trpgKit(grab(text, /\*\*当前剧本\*\*: ([\s\S]*?)\n\*\*当前场景\*\*: /)));
    const log = text.match(/### 冒险记录 \(Recent Log\)\n([\s\S]*?)\n\n### (?:本回合判定|判定模式|GM 指令)/)?.[1] ?? '';
    // 玩家的行动总在记录最末尾，可能有好几行，整段都要看
    const entries = log.split(/\n(?=\[[^\]\n]+\](?: 〔D20=[^〕]*〕)?: )/);
    const said = entries.filter(entry => entry.startsWith(`[${player}]`)).pop() ?? '';
    if (inCrisis(said.replace(/^\[.+?\](?: 〔[^〕]*〕)?: /, ''))) {
        return JSON.stringify({ gm_narrative: CRISIS_TEXT, characters: [], hpChange: 0, sanityChange: 0, goldChange: 0, suggested_actions: [] });
    }
    // 只数本局记录里引导之后玩家又走了几步，三步以后回到主线。角色档案里附带的私聊不看，它不随回合前进
    const helpedAt = entries.map(entry => entry.startsWith('[GM]') && entry.includes(CRISIS[0])).lastIndexOf(true);
    if (helpedAt >= 0 && entries.slice(helpedAt).filter(entry => entry.startsWith(`[${player}]`)).length <= 3) {
        // 不推进主线、不动数值；想继续的时候，主线从原来那一幕接着演
        return JSON.stringify({
            gm_narrative: rotate(ctx, [
                '风小下来了。大家在避风的地方坐下，有人把火生起来，有人把水烧上。地图收进了包里，谁也没有催着往前走。',
                '夜很安静。火堆的光刚好照到每个人脚边，毯子不多，挤一挤也够。要去的地方还在那里，不会跑。',
                '天色一点点亮起来。水开了，热气往上飘。路还在那里，今天走不走都可以。',
            ]),
            characters: trpgCast(ctx, [['在旁边坐下，把火拨旺了一点', '不急，我们都在。'], ['递过来一杯热水', '先喝点水。'], ['把毯子搭在你肩上', '累了就歇着，想走的时候再说。']], 0),
            hpChange: 0, sanityChange: 0, goldChange: 0,
            suggested_actions: trpgOptions(['坐下来休息一会儿', '和大家说说话', '今天先到这里']).map(option => ({ ...option, type: 'neutral' })),
        }, null, 2);
    }
    if (text.includes('[GAME OVER TRIGGER]')) {
        return JSON.stringify(fillAll({
            gm_narrative: '四周，暗了下来。\n\n你听见同伴在喊你的名字，声音越来越远，像隔着很深的水。最后一刻，有一道没有主人的影子托住了你，把所有人送回了门口。\n\n醒来的时候天已经亮了，{site}安安静静地立在那里。**这一次的冒险，到这里为止。** 草图还在手里，红圈旁边多了一行新的字：「歇一歇，再来。」',
            characters: trpgCast(ctx, [['灰头土脸地坐在地上，把最后一块干粮掰开分给大家', '输了就输了，人都在就行。下次我还第一个进去。'], ['往火堆里添了一根柴', '睡吧，我看着。'], ['一边拍掉衣角的灰一边掉眼泪，又忍不住笑了', '你们吓死我了……回去谁也不许再提这件事。']], ctx.turn),
            newLocation: '{site} · 营地',
            hpChange: 50, sanityChange: 50, goldChange: 0,
            suggested_actions: trpgOptions(['休整一晚，明天再出发', '对着{site}挥挥手，约它下次再来', '怪草图不准，当场要求退款']),
        }, vars), null, 2);
    }

    const last = [...log.matchAll(/^\[(.+?)\](?: 〔D20=(\d+)\/[^〕]*〕)?: (.+)$/gm)].filter(m => m[1] === player).pop();
    const action = clip(last?.[3] ?? '', 40);
    // 没有骰点就是关了骰子，按约定直接成功
    const roll = Number(last?.[2] ?? 15);
    const success = roll >= 15;
    const partial = !success && roll >= 8;

    // 只看这一局的前情和记录：以前玩过的总结会留在角色记忆里，看整份请求会一开局就跳到后面
    const recap = grab(text, /### 前情提要 \(Story So Far\)\n([\s\S]*?)\n\n### 冒险记录/);
    const found = TRPG_SCENES.reduce((max, scene, i) => ((recap + log).includes(scene.key) ? i + 1 : max), 0);
    // 旧记录折叠了、前情里又没写到哪一幕时才看当前地点：重投只回退记录、不回退地点，平时看它会多跳一幕
    const played = found || (recap ? TRPG_SCENES.findIndex(scene => fill(scene.place, vars) === grab(text, /\*\*当前场景\*\*: (.*)\n/)) + 1 : 0);
    const scene = fillAll(TRPG_SCENES[played] ?? rotate(ctx, TRPG_EPILOGUES), vars);
    // 顺着玩时偏移不变，队友各说各的；重投同一幕时次数多出来，台词换人说
    const shift = (((ctx.turn - played) % 3) + 3) % 3;
    const result = [
        roll === 20 ? rotate(ctx, CRIT_LEADS) : roll === 1 ? rotate(ctx, FUMBLE_LEADS) : '',
        success ? scene.win : partial ? `${scene.win}${rotate(ctx, PARTIAL_TAILS)}` : scene.lose,
    ].join('');
    const ambient = ['', '头顶传来一声很轻的响动，很快又没了。', '不知从哪里飘来一点热汤的味道，闻着反而让人安心。'][shift];
    return JSON.stringify({
        gm_narrative: `${action && !action.startsWith('[System') ? `*${callUser(player)}决定：${action.replace(/\*/g, '')}*\n\n` : ''}${scene.base}\n\n${result}${ambient}`,
        characters: trpgCast(ctx, scene.lines, shift),
        newLocation: scene.place,
        hpChange: roll === 1 ? -15 : success ? 0 : partial ? -4 : -10,
        sanityChange: roll === 1 ? -10 : success ? 2 : partial ? 0 : -6,
        goldChange: roll === 20 ? 30 : success ? 15 : partial ? 8 : 0,
        ...(scene.item ? { newItem: scene.item } : {}),
        suggested_actions: trpgOptions(scene.options),
    }, null, 2);
}

// ─── 笔友会 ───

/** 每段都能单独接在任何故事后面。{a} {b} 是书里的主角；recap 给章节总结用。key 在正文和 recap 里都有，靠它认出写过的段落。 */
interface NovelPiece { key: string; content: string; technique: string; mood: string; suggestion: string; recap: string; relation: string; thread: string; place: string }
const NOVEL_PIECES: NovelPiece[] = [
    {
        key: '修伞的摊子',
        content: '雨来得没有一点商量的余地。{a}冲进屋檐底下的时候，鞋里已经灌满了水，走一步响一声。\n\n'
            + '屋檐下早就有人了。{b}蹲在修伞的摊子前面，手里捏着一根弯掉的伞骨，正跟摊主讨价还价。摊主伸出五根手指，{b}按下去两根，摊主又弹起来一根。\n\n'
            + '「四块。」摊主说。\n\n「四块，外加你告诉我这伞是谁落下的。」\n\n'
            + '{a}本来在拧袖子，听到这句，手停住了。那把伞{a}认得。伞柄上缠着一圈红线，线头打了个死结，是{a}三天前亲手缠的，缠得很丑。\n\n'
            + '摊主慢吞吞地擤了擤鼻子：「一个姑娘，说会有人来取。」他抬起下巴，朝{a}这边点了点，「还说，来的人鞋里会有水。」\n\n'
            + '{b}回过头，视线从{a}的脸落到那双还在冒水的鞋上，又慢慢移回来。\n\n'
            + '「你欠我四块钱。」{b}把伞递过来，「还欠我一个解释。解释可以先赊着，钱不行。」\n\n'
            + '{a}把所有口袋翻了一遍，翻出三块钱和半张湿透的船票。\n\n'
            + '雨更大了，屋檐的水连成了一道帘子。摊主把凳子往里挪了挪，给两个人腾出一块干的地方，低头继续敲他的伞骨，叮，叮，叮。船票上的字正在一个一个化开，再不说，就要看不清了。',
        technique: '用讨价还价带出线索，让物件替人物说话', mood: '潮湿、带一点好笑的紧张', suggestion: '可以写写船票上的目的地，或者那位留下伞的姑娘',
        recap: '{a}躲雨时在修伞的摊子前遇到{b}，发现摊上正是自己缠过红线的那把伞，留伞的人早就料到他会来。',
        relation: '{a}与{b}因为一把伞重新扯上关系：一个欠钱，一个讨解释，彼此都没有说破。', thread: '留伞的姑娘是谁；半张船票要去哪里。', place: '大雨中的屋檐下，修伞摊旁',
    },
    {
        key: '灶上的水开了三遍',
        content: '灶上的水开了三遍，{a}还是没有把茶泡下去。\n\n'
            + '{b}坐在桌子对面，把那封信翻过来，又翻过去。信封是空的，这一点两个人进门的时候就知道了。可是谁也没有提。\n\n'
            + '「空的也算信。」{b}说。\n\n「空的只能算信封。」\n\n'
            + '{b}没有争，伸手把信封撑开，凑近了闻一闻，然后递过来。{a}皱着眉头接住，也闻了一下。墨水味，樟脑味，最底下还有一点很淡的橘子皮的味道，淡得要等上一会儿才肯出来。\n\n'
            + '这个味道{a}很熟。小时候家里的抽屉都放橘子皮，说是防虫，其实是因为有个人爱吃橘子，又舍不得扔皮。\n\n'
            + '{a}把信封放下，站起来，走到灶边，把第四次开起来的水提下来。壶盖在抖，手没有抖。水汽扑上来，糊住了灶边那扇小窗。\n\n'
            + '「他还活着。」{a}背对着桌子说。\n\n'
            + '{b}没有接话，只把两个杯子摆正，又从柜子里拿出第三个，擦干净，放在空着的那一边。\n\n'
            + '热水冲下去，茶叶翻了几个身，沉到杯底。三杯茶，三缕热气，屋里谁也没有再说话。门外那条路空荡荡的，天快黑了，有人在喊孩子回家吃饭。',
        technique: '以气味推动回忆，用动作代替情绪', mood: '安静、克制，底下有东西在翻动', suggestion: '第三杯茶等的那个人，可以晚一点再出场',
        recap: '灶上的水开了三遍，{a}与{b}对着一只空信封沉默；{a}从残留的橘子皮气味里认出，那个以为早已不在的人还活着。',
        relation: '{b}没有追问，只多摆了一只杯子，{a}第一次在别人面前露出软处。', thread: '寄来空信封的人身在何处；为什么不写一个字。', place: '傍晚的旧屋厨房',
    },
    {
        key: '八个站台',
        content: '车站只有八个站台，票上印的是九。\n\n'
            + '{a}把票举到窗口，售票员看了一眼，头也不抬地说：「往前走，走到头。」\n\n「走到头是墙。」\n\n「那就再走两步。」\n\n'
            + '{b}在旁边啃着一个冷掉的包子，听完点了点头，居然真的拎起箱子就往前走。{a}追上去，压低声音：「你信？」\n\n'
            + '「不信。」{b}把最后一口塞进嘴里，「但是我想看看那堵墙长什么样。」\n\n'
            + '墙就是墙。灰的，刷过好几遍，角落里用粉笔画着一扇门，门把手画得特别认真，还打了高光。画的人大概怕别人看不懂，在旁边写了两个字：请推。\n\n'
            + '后面有人在催检票，广播念错了一个城市的名字，又念了一遍，还是错的，念的人干脆清了清嗓子，不念了。\n\n'
            + '{b}伸出手，在粉笔门上推了一下。\n\n掌心沾了一层白灰，墙没有动。{b}低头看看手，正要笑，忽然停住了。\n\n'
            + '{a}也听见了。墙的另一边，有人不紧不慢地敲了三下，然后问：「几位？」\n\n'
            + '两个人对看了一眼。箱子的滚轮在地上轻轻转了半圈，自己往前滑过去，抵在了那扇画出来的门上。\n\n'
            + '{a}咽了一下口水，听见自己的声音说：「两位。」',
        technique: '一本正经地写荒唐事，让对白带着节奏走', mood: '轻快、古怪，结尾收紧', suggestion: '推开门之后的第一眼，建议先写声音或者温度',
        recap: '{a}与{b}拿着写有第九个站台的车票，走到只有八个站台的尽头，对着粉笔画的门报出「两位」，墙后有人应答。',
        relation: '{b}嘴上不信却先动手，{a}嘴上怀疑却替两个人答了话，默契比之前深了一层。', thread: '墙后面是谁；车票是谁安排的。', place: '车站尽头的灰墙前',
    },
    {
        key: '桥底下那条船',
        content: '桥底下那条船漏水，漏得很有规律，数到二十就要往外舀一瓢。\n\n'
            + '{a}负责舀，{b}负责划。划了半天，对岸的树还是那几棵。\n\n'
            + '「你是不是在原地打转？」\n\n「水在动，我没动，这叫以静制动。」\n\n'
            + '{a}把瓢往船底一磕，溅了{b}一脸。{b}抹了把脸，桨往水里重重一插，船头总算歪歪扭扭地调过去，擦着一丛芦苇往前蹿了一大截，惊起两只灰扑扑的水鸟。\n\n'
            + '他们都没有提昨天吵的那一架。架是为了一件小事吵的，小到今天谁也不好意思先说。{b}的袖口还裂着，是昨天摔门的时候挂的，{a}早就看见了，一早在口袋里揣了针线，一直没找到机会拿出来。\n\n'
            + '船走到河心，风忽然没了，四周静得能听见水从木板缝里钻进来的声音。{a}握着瓢，盯着脚边那一小滩水慢慢变大，谁也没有开口。\n\n'
            + '「十九。」{b}说。\n\n「什么？」\n\n「二十。该舀了。」\n\n'
            + '{a}愣了一下，笑出声来，弯腰舀了一瓢水泼出去。原来划船的那个人也一直在数。\n\n'
            + '「袖子伸过来。」{a}说，「船别停，我缝我的，你划你的。」',
        technique: '用重复的计数做节拍，把和好藏进动作里', mood: '拌嘴里带着暖意', suggestion: '靠岸以后可以让第三个人出场，打破刚刚和好的气氛',
        recap: '{a}与{b}划着桥底下那条船过河，船一路漏水；两人谁也没提昨天的争吵，却在一起数数舀水时悄悄和好。',
        relation: '前一天的争执翻了篇，{a}在船上替{b}缝好了裂开的袖口。', thread: '他们为什么急着过河；对岸有谁在等。', place: '漏水的小船上，河心',
    },
];

const NOVEL_ANALYSIS = [
    { reaction: '先放下笔，我看了两遍。', focus: '节奏与留白', critique: '{quote}停在这里很聪明，没有急着解释，读的人自然会往下追。唯一想挑的是人物进门以后动作有点密，每一下都写到了，反而看不清哪一下最要紧。留一个就够，剩下的让读者自己补。' },
    { reaction: '嗯，有意思，比我想的走得远。', focus: '人物的说话方式', critique: '{quote}让我听见了这个人的声音，这一点很难得。不过两个人开口的腔调还可以再拉开一些：一个说半句，一个说满句，吵起来才好看。下一段我来试试，你帮我盯着别写过头。' },
    { reaction: '你是不是故意把线索藏在这儿的？', focus: '伏笔', critique: '{quote}埋得正好，不显眼，但是我看见了。建议别太早收，至少再让它安静两场戏。还有，场景换得有点快，中间差一个落脚的地方，哪怕只是一杯凉掉的水。' },
];
const CALM_ANALYSIS = { reaction: '我读完了。', focus: '上一段', critique: '先照原样留着，不急着改。想接着写，就从你最想写的那个画面开始；想停，就停在这里。' };
const NOVEL_COMMENTS = [
    '写完了。中间有一句我改了四遍，最后又改回第一遍，不许问是哪一句。你看完先别急着夸，先告诉我，你猜到结尾了没有？',
    '这段我写得有点得意，提前承认。要是你觉得哪里太绕，直接划掉，我不心疼。……骗你的，会心疼，但是我可以忍。',
    '我故意在这里停下，把球踢给你。下一段轮到你了，给他们一点好日子过，或者别给，都听你的。',
];

/** 用户刚说过求助的话之后用的一段：没有悬念，也不逗趣。 */
const CALM_PIECE: NovelPiece = {
    key: '灯一直留着',
    content: '傍晚的时候风停了。{a}把门虚掩着，灯一直留着，光从门缝里漏出来，落在台阶上，窄窄的一条。\n\n'
        + '{b}回来得比平时晚一些，鞋底沾着湿泥，在垫子上慢慢蹭干净。两个人都没有先说话。桌上有粥，盖着碗，揭开来还冒着热气。\n\n'
        + '「吃一点？」\n\n「嗯。」\n\n'
        + '勺子碰在碗边，声音很轻。{a}把咸菜往对面推了推，又起身添了一次水。炉子上的壶刚刚响过，屋里比外面暖和许多，玻璃上起了一层薄薄的雾。\n\n'
        + '{b}吃得很慢，吃完以后把碗推到一边，趴在桌上歇着。{a}没有收碗，也没有问今天怎么了，只把椅子挪近了一点，拿起没补完的那件衣服，接着昨天的针脚往下缝。\n\n'
        + '过了很久，{b}闷闷地说：「灯不用给我留那么晚。」\n\n「不费什么。」{a}说，「它亮着，我也看得见针。」\n\n'
        + '外面有人走过去，脚步声由近到远，后来就听不见了。衣服缝到袖口，还剩短短一截线。{a}把线头咬断，将衣服搭在{b}背上，坐回原来的位置。\n\n'
        + '夜还长，谁也不赶时间。灯芯跳了一下，又稳稳地亮着。',
    technique: '只写动作和器物，不解释心情', mood: '安静、暖和', suggestion: '不急着往下写，停在这里也可以',
    recap: '傍晚{b}回来得晚，{a}的灯一直留着；两个人喝了粥，安静地坐了很久。',
    relation: '{a}没有追问，只陪在旁边；{b}在灯下歇了下来。', thread: '没有留下新的悬念。', place: '夜里亮着灯的屋子',
};
const ALL_NOVEL_PIECES = [...NOVEL_PIECES, CALM_PIECE];
/** 上文里用户自己写的段落，从旧到新。应用把每段写成「[作者名]: 正文」；点评和引导气泡不在里面。 */
function userPassages(prompt: string): string[] {
    const user = grab(prompt, /你正在与 \*\*(.+?)\*\* \(用户\) 合作/);
    const story = prompt.match(/# 上文回顾\n([\s\S]*?)\n小说：《/)?.[1] ?? '';
    return story.split(/\n(?=\[[^\]\n]+\]: )/).filter(entry => user && entry.startsWith(`[${user}]: `)).map(entry => entry.slice(user.length + 4).trim());
}

/** 书里填了主角就用主角，没填就用两个备用名字。 */
function novelNames(prompt: string) {
    const [a = '林榆', b = '阿柚'] = grabAll(prompt.match(/主要角色：\n([\s\S]*?)\n\n---/)?.[1] ?? '', /^- (.+?) \(/gm).filter(name => name.length <= 12);
    return { a, b: b === a ? '来人' : b };
}

/** utils/novelUtils.ts buildPrompt：分析、正文、吐槽，请求里要哪块给哪块。 */
function novelWrite(ctx: DemoCtx): string {
    const prompt = ctx.lastUser;
    const names = novelNames(prompt);
    const instruction = grab(prompt, /# 用户指令\n([\s\S]*?)\n\n---/).replace(/^\[用户未输入[\s\S]*/, '');
    // 只给对话气泡，不写进正文
    if (inCrisis(instruction)) return JSON.stringify({ comment: { content: CRISIS_TEXT } });
    // 引导气泡不会随下一次请求带来，只能看用户最近写的两段里有没有求助的话（写了指令时，那句指令就是最新一段）
    const calm = afterCrisis(ctx) || userPassages(prompt).slice(-2).some(inCrisis);
    // 书里已经有的段落不再出，重写时换下一段
    const fresh = NOVEL_PIECES.filter(p => !prompt.includes(p.key));
    const piece = calm && !prompt.includes(CALM_PIECE.key) ? CALM_PIECE : rotate(ctx, fresh.length ? fresh : NOVEL_PIECES);
    const written = quoted(sentenceStart(instruction), 22);
    const analysis = calm ? CALM_ANALYSIS : rotate(ctx, NOVEL_ANALYSIS);
    return JSON.stringify({
        ...(prompt.includes('"analysis": {') ? { analysis: { ...analysis, critique: fill(analysis.critique, { quote: written ? `「${written}」` : '上一段的结尾' }) } } : {}),
        ...(prompt.includes('"writer": {') ? { writer: { content: DEMO_MARK + fill(piece.content, names), technique: piece.technique, mood: piece.mood } } : {}),
        ...(prompt.includes('"comment": {') ? { comment: { content: (calm ? '这一段我先放在这里，不急着往下写。你想改、想停都可以。' : rotate(ctx, NOVEL_COMMENTS)) + (prompt.includes('必须有"喵"') ? '喵。' : '') } } : {}),
        meta: { tone: piece.mood, suggestion: piece.suggestion },
    }, null, 2);
}

/** 章节总结的请求里没有主角名单：照这段原文第一次提到主角的上下文，从正文里认回名字。 */
function namesIn(chapter: string, piece: NovelPiece) {
    const find = (slot: 'a' | 'b') => {
        const [before, after] = piece.content.split(`{${slot}}`);
        // 这几个字里只有汉字、标点和换行，直接拼进正则不用转义
        return grab(chapter, new RegExp(`${before.split('}').pop()!.slice(-6)}(.{1,20}?)${after.split('{')[0].slice(0, 6)}`));
    };
    return { a: find('a') || '主角', b: find('b') || '同伴' };
}

/** components/novel/NovelWriter.tsx 章节归档：按正文顺序走一遍，示例段落给对应的梗概，其余一律摘原句，不推断人物和伏笔。 */
function novelSummary(ctx: DemoCtx): string {
    const book = grab(ctx.requestText, /\n小说：《(.*)》\n/) || '这本书';
    const chapter = grab(ctx.requestText, /### 当前章节正文\n([\s\S]*?)\n\n### 总结要求/);
    const paragraphs = unmarked(chapter).split(/\n+/).map(p => p.trim()).filter(Boolean);

    const pieces = ALL_NOVEL_PIECES.filter(p => chapter.includes(p.key)).map(p => {
        const names = namesIn(chapter, p);
        return { recap: fill(p.recap, names), relation: fill(p.relation, names), mood: p.mood, thread: p.thread, place: p.place, lines: new Set(fill(p.content, names).split(/\n+/)) };
    });
    const events: string[] = [];
    const written: number[] = [];
    for (const paragraph of paragraphs) {
        const piece = pieces.find(p => p.lines.has(paragraph));
        const line = piece ? '' : quoted(paragraph, 60);
        if (line) written.push(events.push(`正文写到「${line}」`) - 1);
        else if (piece && !events.includes(piece.recap)) events.push(piece.recap);
    }
    // 自己写的段落多时均匀留 8 句，头尾都在
    const keep = new Set(written.length <= 8 ? written : Array.from({ length: 8 }, (_, i) => written[Math.round((i * (written.length - 1)) / 7)]));
    const ending = quoted(paragraphs[paragraphs.length - 1] ?? '', 40);
    const kept = events.filter((_, i) => keep.has(i) || !written.includes(i));
    const todo = '- 示例只摘录原文，这一项请自行补充。';
    const listed = (items: string[]) => [...items.map(item => `- ${item}`), ...(written.length || !items.length ? [todo] : [])];
    return [
        `${DEMO_MARK}《${book}》本章归档`,
        '', '【剧情轨迹】', ...(kept.length ? kept.map((e, i) => `${i + 1}. ${e}`) : [todo]),
        '', '【角色动态】', ...listed(pieces.map(p => p.relation)),
        '', '【氛围与基调】', ...listed(pieces.map(p => p.mood)),
        '', '【伏笔与悬念】', ...listed([...pieces.map(p => p.thread), ...(ending ? [`本章停在「${ending}」`] : [])]),
        '', '【场景与环境】', ...listed(pieces.map(p => p.place)),
    ].join('\n');
}

// ─── 写歌 ───

/** 自己写的歌词，按段落分。每段内部押同一个韵，按顺序取就能连成一首。 */
const LYRICS = {
    verse: [
        '傍晚的风翻过第二道墙', '你把影子折好放进行囊', '面馆的灯比星星先亮', '我们分一碗热腾腾的汤',
        '公交慢吞吞绕过河旁', '你说下一站要靠着窗', '旧单车铃铛轻轻地响', '惊动一只猫跳上了房',
        '雨停在晾衣绳的中央', '袖口还留着橘子的香', '你走路总踩着砖缝唱', '跑调的地方最像晴朗',
        '楼下的花店收了摊档', '剩一支雏菊送给路旁', '日历撕到最薄的一张', '背面写满没寄的地方',
    ],
    chorus: [
        '慢一点也没关系', '我在路口等着你', '把今天唱成一句', '留一半明天继续',
        '晚一点也没关系', '灯还为你亮到底', '把口袋装满天气', '走到哪都有歌曲',
        '跑调也没有关系', '你一笑就算谜底', '让脚步踩着节拍去', '回头我还在这里',
    ],
    bridge: ['如果路灯忽然都熄灭', '就听彼此呼吸的音阶', '地图上没有画的街', '我们用脚步补完整页', '说好谁都不许先告别'],
    outro: ['歌停了街还醒着', '我们哼着往回走着', '最后那盏灯也笑着'],
    long: [
        '闹钟响了三遍我才跟枕头谈好散场', '牙刷还叼着半截梦话站在镜子中央', '楼下阿姨的豆浆比天气预报更爽朗', '一杯的热气能撑过一整个上午的忙',
        '地铁把所有人的困意压成同一个形状', '我在耳机里偷偷给今天换一种声响', '键盘敲出的鼓点没人听我自己鼓掌', '午休的十分钟够我在脑子里去趟远方',
        '有人问我走这么慢哪天才能追得上', '我说慢的人才看得清路边花开几行', '别拿你的刻度来量我口袋里的锋芒', '我把昨天的碎念全部押进这一趟',
        '失眠的夜里写的句子白天拿来晾', '晒干以后每一个字都有太阳的重量', '朋友打来电话说晚上老地方不见不散', '这就是我全部的理想简单又响亮',
    ],
};
const ALL_LYRICS = Object.values(LYRICS).flat();
/** 段落的显示名 → 从哪一组里取。没有单独写的段落借用相近的。 */
const LYRIC_SECTIONS: Record<string, keyof typeof LYRICS> = { 主歌: 'verse', 副歌: 'chorus', 导歌: 'bridge', 桥段: 'bridge', 尾声: 'outro', '前奏/引入': 'outro', 自由段落: 'verse' };

/** 歌词本里还没有的句子，先按段落和建议字数挑，挑不出来再放宽。 */
function freshLyrics(ctx: DemoCtx, section: string, chars: string): string[] {
    const [min = 1, max = min] = (chars.match(/\d+/g) ?? []).map(Number);
    const fits = (line: string) => !/\d/.test(chars) || (line.length >= min && line.length <= max);
    const own = LYRICS[LYRIC_SECTIONS[section] ?? 'verse'];
    const unused = (lines: string[]) => lines.filter(line => !ctx.lastUser.includes(line));
    return [unused(own).filter(fits), unused(ALL_LYRICS).filter(fits), unused(own), unused(ALL_LYRICS)].find(lines => lines.length)
        // 全部用过以后接着轮换，不停在第一句
        ?? own.map((_, i) => own[(i + ctx.turn) % own.length]);
}

/** apps/SongwritingApp.tsx handleGenerateNotebookLine：只给一句，接着歌词本往下写。 */
function lyricLine(ctx: DemoCtx): string {
    const section = grab(ctx.lastUser, /\n位置：(.+?)，建议字数：/);
    const [line] = freshLyrics(ctx, section, grab(ctx.lastUser, /，建议字数：(.*?) 字。/));
    return JSON.stringify({
        type: 'inspiration',
        reaction: rotate(ctx, ['这一句交给我，我哼了两遍才下笔。', '有了，你先念一遍试试顺不顺口。', '我想让它短一点，把气口留出来。']),
        example_lines: [line],
        explanation: section === '副歌' ? '副歌要好记，所以用了平常说话的句子，尾音落在开口小的韵上，方便重复。' : '用一个看得见的小动作接住上文，尾音沿用同一个韵，唱的时候不用换气。',
        challenge: '',
    }, null, 2);
}

/** handleSendToAI：灵感、讨论、点评三种请求，格式各不相同。 */
function songTalk(ctx: DemoCtx): string {
    const title = grab(ctx.requestText, /\n- 歌名：《(.*?)》/) || '这首歌';
    const mood = grab(ctx.requestText, /\n- 情绪：(\S+)/) || '现在的';
    const section = grab(ctx.lastUser, /【本轮所在段落】\n(.+?)：/) || '主歌';
    const task = grab(ctx.lastUser, /【本轮唯一任务】\n([\s\S]*?)\n\n请先基于整本歌词完成内部检查/);
    if (inCrisis(task)) return JSON.stringify({ type: 'discussion', reaction: CRISIS_TEXT });
    const said = clip(task, 40);
    const calm = afterCrisis(ctx);
    if (ctx.lastUser.includes('【请求类型】: inspiration')) {
        const lines = freshLyrics(ctx, section, '').slice(0, section === '副歌' ? 4 : 2);
        if (calm) return JSON.stringify({ type: 'inspiration', reaction: '先看这几句，不合适就放着。', example_lines: lines, explanation: '每句只写一个看得见的东西，写到哪里停都可以。', challenge: '' });
        return JSON.stringify({
            type: 'inspiration',
            reaction: rotate(ctx, ['卡住了？来，我先扔几块石头，你踩着过河。', '别盯着空白看，越看越白。先听听这几句。', '我脑子里刚好有个画面，借你用。']),
            example_lines: lines,
            explanation: rotate(ctx, [
                `《${title}》想要${mood}的感觉，我就没有直接写心情，而是写看得见的东西：灯、风、手里的动作。读的人会自己把心情补上去，比说出来更有劲。`,
                `${section}在这里的任务是把画面立住，所以每句只放一个细节，尾音押同一个韵。你可以先整句拿去用，再把里面的物件换成你自己见过的。`,
                '这几句字数接近、停顿的位置也一样，唱起来不会抢拍。真正的钩子藏在最后两个字，换词的时候尽量保住它。',
            ]),
            challenge: rotate(ctx, ['轮到你了：写一句今天真的看见过的东西，别带任何形容词。', '试着接下一句，只许用动词开头，看看会跑到哪里去。', '挑一句你最喜欢的，把里面的地点换成你家楼下。']),
        }, null, 2);
    }
    if (ctx.lastUser.includes('【请求类型】: discussion')) {
        if (calm) return JSON.stringify({ type: 'discussion', reaction: '我在听。', content: '这首歌不用今天写完。现在的几句先留着，等你想写的时候，我们再决定往哪边走。', question: '' });
        return JSON.stringify({
            type: 'discussion',
            reaction: rotate(ctx, [`你说「${said || '接下来怎么写'}」，我也正想聊这个。`, `「${said || '接下来怎么写'}」，嗯，这一步值得慢一点想。`, `关于「${said || '接下来怎么写'}」，我有两个想法，都不太安分。`]),
            content: rotate(ctx, [
                `方向一：让《${title}》停在一个晚上，从进门写到关灯，时间短，细节就能写得很密，代价是副歌要更用力才能拉开。方向二：跨过四季，每段主歌换一个季节，副歌不变，画面丰富，但每段只能分到一两笔。以现在${mood}的底色，我偏向第一种，抓得住人。`,
                `先看${section}的分量。方向一是在这里加一个转折，让说话的人承认一件没说出口的事，后面的副歌就有了新的意思。方向二是保持平静，把转折留给桥段，听感更顺，不过前半首会比较平。如果你想让人听第二遍，我选第一个。`,
                `我建议先定一个「物件」当主角，比如一把钥匙、一盏灯，让它在每一段出现一次，意思一次比一次重，这样不用解释，听的人自己会懂。另一种做法是用同一句话开头、每次接不同的后半句，好记，但要小心写成口号。`,
            ]),
            question: rotate(ctx, [`这首歌里说话的那个人，最后是留下来，还是走了？`, '你希望别人听完以后，嘴里还哼着哪几个字？', '如果只能留下一个画面当封面，你会选哪一个？']),
        }, null, 2);
    }
    if (calm) return JSON.stringify({ type: 'feedback', reaction: '这一句我看到了。', feedback: '先照原样留着，不急着改。', teaching: '', suggestion: '想继续的时候，再往下接一句就好。', encouragement: '' });
    return JSON.stringify({
        type: 'feedback',
        reaction: rotate(ctx, ['我把这句读了两遍。', '这一句有你的味道，一看就不是抄来的。', '嗯，我把椅子往前挪了一点。']),
        feedback: rotate(ctx, [
            `「${said || '这一句'}」最亮的是它说得很具体，听的人能马上看见画面。要注意的是句子中段稍微挤了一点，唱快了容易吞字，可以拿掉一个不影响意思的词。`,
            `「${said || '这一句'}」的口气很自然，像真的有人在说话，放在${section}里站得住。问题在结尾，最后一个字是闭口音，情绪刚起来就关上了，换个开口的字会更舒展。`,
            `我喜欢「${said || '这一句'}」里那点不肯明说的劲。只是它和前后的关系还不够清楚，听的人会慢半拍才跟上，补一个小小的承接就好。`,
        ]),
        teaching: rotate(ctx, ['写长句的时候，把最重要的词放在换气之后的第一个位置，它会自己亮起来。', '押韵不用句句到位，隔一句押一次，耳朵反而更期待下一次。', '形容词减半，动词加倍，画面就会动起来。']),
        suggestion: rotate(ctx, [`先保留这句的画面，把字数压短两个字，再接一句回应它的${section}。`, '用手打着拍子念三遍，哪里绊住舌头，就改哪里。', '试着把「我」去掉重写一版，看看是不是更有余味。']),
        encouragement: rotate(ctx, [`《${title}》的骨架已经出来了，这一句可以留在最终版里。`, '你能写出这种细节，说明你平时真的有在看。继续，我跟着。', '改到这里已经比上一版松弛很多了，保持这个呼吸。']),
    }, null, 2);
}

/** SongPrompts.buildCompletionPrompt：三四句话，引用歌词本里真有的句子。 */
function songReview(ctx: DemoCtx): DemoReply {
    const title = grab(ctx.lastUser, /歌名：《(.*?)》\n/) || '这首歌';
    const user = callUser(grab(ctx.lastUser, /的口吻对(.+?)说3-4句话/), '');
    const lines = [...ctx.lastUser.matchAll(/^第(\d+)句.*?(?:用户写|C 写)）?：(.+)$/gm)].map(([, , content]) => quoted(content, 24)).filter(Boolean);
    const first = lines[Math.floor(lines.length / 3)] ?? lines[0];
    const last = lines[lines.length - 1];
    const quote = first ? `「${first}」` : '开头那几个字';
    if (afterCrisis(ctx)) return { typing: true, content: `《${title}》写完了，我从头到尾读了一遍。${quote}这里，我多停了一会儿。先存着吧，不用再改什么${user ? `，${user}` : ''}，想看的时候它一直在。` };
    const blanks = grab(ctx.lastUser, /，空(\d+)句）】/);
    const gap = Number(blanks) > 0 ? `还有 ${blanks} 句空着，我不催，但是空在那里会让情绪断一下，哪天补上就更完整了。` : '';
    return {
        typing: true,
        content: rotate(ctx, [
            `我最喜欢${quote}这一句，不用解释，画面自己就走过来了。整首从头到尾用的是同一种光线，唱起来气口也顺，到${last ? `「${last}」` : '结尾'}收住，刚刚好。${gap || '真要挑，就是中段可以再狠一点，让人心里咯噔一下，后面才更想听。'}《${title}》是你的歌，${user ? `${user}，` : ''}我只是坐在旁边，听它一点点长出来，这件事我会记很久。`,
            `《${title}》写完了，我先安静了一会儿。${quote}放在那个位置真好，像有人忽然把灯拧亮。前后两段互相照应，读一遍就能记住，这很难得。${gap || '第二段有一处字数偏挤，换气的时候会有点赶，减一个字就好。'}好了，签名吧${user ? `，${user}` : ''}，写大一点，这是你的作品。`,
            `${user ? `${user}，` : ''}你自己可能没发现，${quote}里藏着整首歌的钩子，后面每一句都在往它那里走。结构很稳，情绪是慢慢推上去的，没有硬喊。${gap || '最后一句如果再轻半分，余味会更长。'}今晚我打算把歌词再读一遍才睡，别笑，这是我对《${title}》最诚实的评价。`,
        ]),
    };
}

/** 曲风和情绪 → 编曲标签。中文、英文各一份，对应两种出歌服务。 */
const STYLE_TAGS: Record<string, { zh: string; en: string; bpm: number }> = {
    流行: { zh: '清爽流行, 明亮钢琴, 木吉他扫弦, 轻快鼓组', en: 'bright pop, upright piano, strummed acoustic guitar, tight drums', bpm: 104 },
    摇滚: { zh: '另类摇滚, 失真电吉他, 重型底鼓, 贝斯推进', en: 'alternative rock, distorted electric guitar, heavy kick drum, driving bass', bpm: 132 },
    抒情: { zh: '慢板抒情, 钢琴, 弦乐铺底, 鼓刷轻扫', en: 'slow ballad, grand piano, warm string pad, brushed drums', bpm: 70 },
    说唱: { zh: '旋律说唱, 808 重低音, 拍手采样, 短促踩镲', en: 'melodic rap, 808 bass, clap samples, crisp hi-hats', bpm: 92 },
    民谣: { zh: '民谣, 指弹木吉他, 口琴, 木箱鼓', en: 'folk, fingerpicked acoustic guitar, harmonica, cajon', bpm: 88 },
    电子: { zh: '合成器流行, 模拟合成贝斯, 霓虹琶音, 四拍底鼓', en: 'synth pop, analog synth bass, neon arpeggio, four on the floor', bpm: 122 },
    爵士: { zh: '爵士, 钢琴, 立式贝斯, 萨克斯', en: 'jazz, piano, upright bass, saxophone', bpm: 84 },
    'R&B': { zh: '节奏布鲁斯, 电钢琴, 慵懒律动, 圆润贝斯', en: 'r&b, electric piano, laid-back groove, round bass', bpm: 78 },
    自由: { zh: '独立流行, 木琴点缀, 环境音铺底, 松散鼓点', en: 'indie pop, marimba accents, ambient texture, loose drums', bpm: 96 },
};
const MOOD_TAGS: Record<string, { zh: string; en: string }> = {
    快乐: { zh: '跳跃感, 拍手和声, c 大调', en: 'bouncy, handclap harmonies, c major' },
    忧伤: { zh: '克制, 空旷混响, a 小调', en: 'restrained, spacious reverb, a minor' },
    浪漫: { zh: '温暖, 贴耳轻唱, f 大调', en: 'warm, close-mic whisper, f major' },
    愤怒: { zh: '咬字用力, 粗粝质感, e 小调', en: 'gritty delivery, rough texture, e minor' },
    放松: { zh: '松弛, 午后阳光感, g 大调', en: 'relaxed, sunny afternoon haze, g major' },
    史诗: { zh: '层层推进, 宽广合唱, d 小调', en: 'slow build, wide choir, d minor' },
    怀旧: { zh: '黑胶噪点, 旧收音机质感, g 小调', en: 'vinyl crackle, old radio texture, g minor' },
    梦幻: { zh: '漂浮感, 绵长回声, e 大调', en: 'floating, long shimmering delay, e major' },
};
/** 提示里常见的中文说法 → 英文标签。 */
const HINT_EN: Array<[RegExp, string]> = [
    [/女声/, 'female vocal'], [/男声/, 'male vocal'], [/对唱/, 'duet vocals'], [/合唱/, 'choir'], [/童声/, 'child-like vocal'], [/慵懒/, 'lazy croon'], [/沙哑/, 'husky voice'],
    [/钢琴/, 'piano'], [/萨克斯/, 'saxophone'], [/吉他/, 'guitar'], [/小提琴/, 'violin'], [/大提琴/, 'cello'], [/鼓/, 'drums'], [/贝斯/, 'bass'], [/口琴/, 'harmonica'], [/古筝/, 'guzheng'], [/笛/, 'bamboo flute'], [/弦乐/, 'strings'],
    [/古风/, 'chinese traditional'], [/爵士/, 'jazz'], [/摇滚/, 'rock'], [/民谣/, 'folk'], [/电子/, 'electronic'], [/说唱/, 'rap'], [/抒情/, 'ballad'],
    [/雨/, 'rainy ambience'], [/夜/, 'late-night mood'], [/海/, 'ocean waves'], [/冷/, 'cold tone'], [/伤感|难过|悲/, 'melancholic'], [/开心|快乐|欢快/, 'joyful'], [/温柔|温暖/, 'tender'], [/梦/, 'dreamy'],
];

/** 用户说不要的东西 → 中英文标签里要去掉的字样。 */
const AVOID: Array<[asked: RegExp, tags: RegExp]> = [
    [/鼓|打击|节拍|drum|percussion/i, /鼓|踩镲|拍手|drum|kick|hi-hat|cajon|clap|four on the floor|808/i],
    [/贝斯|低音|\bbass\b/i, /贝斯|低音|bass/i],
    [/吉他|guitar/i, /吉他|guitar/i], [/钢琴|piano/i, /钢琴|piano/i], [/萨克斯|sax/i, /萨克斯|sax/i], [/口琴|harmonica/i, /口琴|harmonica/i], [/木琴|marimba/i, /木琴|marimba/i],
    [/弦乐|提琴|string/i, /弦乐|提琴|string|violin|cello/i], [/合成|电子|电音|synth|electronic/i, /合成|电子|琶音|synth|arpeggio|electronic/i],
    [/女声|female/i, /女声|female/i], [/男声|(?:^|\s)male/i, /男声|(?:^|\s)male/i], [/合唱|和声|choir|harmon/i, /合唱|和声|choir|harmonies/i],
    [/人声|唱歌|演唱|vocal/i, /声$|唱|讲述|气声|颤|呼吸|vocal|vibrato|delivery|breath|whisper|choir|harmonies|咬字/i],
    [/说唱|\brap\b/i, /说唱|\brap\b/i], [/摇滚|\brock\b/i, /摇滚|\brock\b/i], [/爵士|jazz/i, /爵士|jazz/i], [/民谣|folk/i, /民谣|folk/i], [/流行|\bpop\b/i, /流行|\bpop\b/i], [/抒情|慢歌|ballad/i, /抒情|ballad/i],
    [/混响|回声|reverb|echo/i, /混响|回声|reverb|delay/i], [/噪|noise|hiss/i, /噪|crackle|hiss/i],
];
/** 把提示拆成想要的和不要的：「钢琴，不要鼓和贝斯，吉他也不要」。 */
function splitHint(hint: string): { wanted: string[]; avoided: string[] } {
    const wanted: string[] = [];
    const avoided: string[] = [];
    for (const clause of hint.replace(/特别/g, '很').split(/[,，、。;；!！\n]+/)) {
        const [, before, after] = clause.match(/^(.*?)(?:不要|不想要?|不用|不需要|不加|没有|去掉|去除|避免|别(?:用|加|要|有|放)?|\b(?:no|not|without|don'?t)\b)(.*)$/i) ?? [];
        if (before === undefined) { wanted.push(clause); continue; }
        // 「鼓就不要了」「吉他也不要」：否定词后面没东西，说的是前面那个
        const rest = after.replace(/^(?:有|用|加|要)|[了啊吧\s]+$/g, '').trim();
        if (rest) avoided.push(rest);
        (rest && !/[也都就]\s*$/.test(before) ? wanted : avoided).push(before.replace(/[也都就但]\s*$/, ''));
    }
    return { wanted, avoided: avoided.filter(part => part.trim()) };
}

/** utils/aceStepApi.ts generatePromptViaLLM：一行 8～15 个标签，用户写明的要求排在最前面，说了不要的一律不出现。 */
function styleTags(ctx: DemoCtx): string {
    const text = ctx.lastUser;
    const zh = text.includes('输出一行中文标签');
    const request = grab(text, /【用户的中文 hint】\n([\s\S]*?)\n\n现在按【两条铁律】/).replace(/^\(用户没填[\s\S]*/, '');
    // 应用只取第一行填进风格描述框
    if (inCrisis(request)) return CRISIS.join(' ');
    const { wanted, avoided } = splitHint(request);
    const hint = wanted.join('，');
    const banned = AVOID.filter(([word]) => avoided.some(part => word.test(part))).map(([, tags]) => tags);
    const allowed = (tag: string) => !banned.some(re => re.test(tag)) && !avoided.some(part => tag.includes(part));
    const asked = hint.split(/[,，\s]+|和(?![声弦])|以及/)
        .map(part => part.replace(/^(?:我)?(?:想要|要|来点|来一?首|加点|带点|有点|一点)/, '').replace(/(?:的感觉|的氛围|一点|一些|的)$/, '').trim())
        .filter(part => part && part.length <= 12 && !part.startsWith('像') && !/^\d+\s*bpm$/i.test(part));
    // 提示里点名了曲风就跟提示走，不再混进这首歌原来的曲风
    const genre = Object.keys(STYLE_TAGS).find(name => hint.includes(name)) ?? grab(text, /- 用户选风格：(.+)/);
    const style = (allowed(genre) && STYLE_TAGS[genre]) || STYLE_TAGS.自由;
    const mood = MOOD_TAGS[grab(text, /- 用户选情绪：(.+)/)] ?? MOOD_TAGS.放松;
    const bpm = grab(hint, /(\d{2,3})\s*bpm/i) || grab(text, /- BPM：(\d+)/) || String(style.bpm);
    const key = grab(text, /- 调：(.+)/);
    const lang = zh ? 'zh' : 'en';
    const instrumental = /人声|唱歌|演唱|vocal/i.test(avoided.join(' '));
    const voices = (zh ? [['气声女声', '尾音轻颤'], ['温润男声', '讲述感'], ['近距离人声', '呼吸清晰']] : [['breathy female vocal', 'soft vibrato'], ['warm male vocal', 'storytelling delivery'], ['intimate vocal', 'audible breath']])
        .filter(voice => voice.every(allowed));
    const base = [
        ...(zh ? asked : HINT_EN.filter(([word]) => word.test(hint)).map(([, tag]) => tag)),
        ...(instrumental ? [zh ? '纯器乐' : 'instrumental'] : /声|唱|vocal/i.test(hint) || !voices.length ? [] : rotate(ctx, voices)),
        ...style[lang].split(', '), ...mood[lang].split(', '),
        rotate(ctx, zh ? ['磁带底噪', '室内混响', '渐强副歌'] : ['lo-fi tape hiss', 'room reverb', 'swelling chorus']),
    ];
    const tags = [...new Set(base)].filter(tag => allowed(tag) && (!key || !/ (?:大调|小调|major|minor)$/.test(tag)));
    // 去掉的多了就用不涉及具体乐器的说法补够
    for (const spare of zh ? ['柔和动态', '干净混音', '宽阔声场', '细腻质感', '自然留白', '平稳推进'] : ['soft dynamics', 'clean mix', 'wide stereo image', 'fine texture', 'natural decay', 'steady build']) {
        if (tags.length < 8) tags.push(spare);
    }
    return [...tags.slice(0, key ? 13 : 14), ...(key ? [key] : []), `${bpm}${zh ? 'bpm' : ' bpm'}`].join(', ');
}

export const study: DemoGroup = {
    replies: {
        咖啡馆访客留言: guestbook,
        账单消费点评: billReview,
        拆分教材大纲: courseOutline,
        生成章节讲义: lecture,
        课堂提问答疑: classroomAnswer,
        生成随堂测验: quiz,
        测验批改评语: quizReview,
        错题追问讲解: quizFollowUp,
        交换日记回信: diaryReply,
        攻略本开篇: guideOpening,
        攻略本灵感建议: guideAssist,
        攻略本剧情推进: guideRound,
        攻略本结局结算: guideEnding,
        跑团世界观生成: trpgWorld,
        跑团开局: trpgOpening,
        跑团回合推进: trpgTurn,
        小说共写生成: novelWrite,
        小说章节总结: novelSummary,
        写歌创作讨论: songTalk,
        歌词合作填词: lyricLine,
        全曲完稿乐评: songReview,
        编曲风格标签生成: styleTags,
        日记归档总结: diaryArchive,
        结课辅导日记: lessonDiary,
        跑团前情总结: trpgRecap,
        跑团结局结算: trpgEnding,
        生成写手文风设定: () => WRITER_PERSONA,
    },
    pending: [],
    skipped: {
        饮食营养估算: '由 utils/lifeAiParser.ts 自己处理，不发请求：文字估算给带标记的示例，图片不识别并提示手动填写',
        包装营养成分表与条码识读: '由 utils/lifeAiParser.ts 自己处理，不发请求：图片不识别，提示手动填写',
        运动健康截图识别: '由 utils/lifeAiParser.ts 自己处理，不发请求：图片不识别，提示手动填写',
        跟练视频拆解: '由 utils/lifeAiParser.ts 自己处理，不发请求：图片不识别，提示手动填写',
        跟练文本整理: '由 utils/lifeAiParser.ts 自己处理，不发请求：给带标记的示例',
        手账排版编排: '手账没有入口',
        日记手账生成: '手账没有入口',
        生活流手账生成: '手账没有入口',
        音乐人格生成: '只在网易云页面调用，iOS 包不带',
    },
};
