// 演示示例：彼方的房间活动、SAR、布告板、剧院。
import { messageText } from '../text';
import { callUser, CRISIS, excerpt, isCrisisInput, unmarked } from './shared';
import { DEMO_MARK, grab, grabAll, parseJson, rotate, type DemoCtx, type DemoGroup } from './types';

/** 从第 turn 套起轮换，跳过正文已经出现在这次请求里的（聊天记录会带上以前的活动卡）。 */
function fresh<T>(ctx: DemoCtx, items: readonly T[], mark: (item: T) => string): T {
    for (let i = 0; i < items.length; i++) {
        const item = items[(ctx.turn + i) % items.length];
        if (!ctx.requestText.includes(mark(item))) return item;
    }
    return rotate(ctx, items);
}

/** 抄进示例的用户原文：去掉会打断标签的符号，压成一行。 */
const plain = (text: string, max = 40) => text.replace(/[<>|"]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * 墙上的留言、便笺、书页都是素材和历史，里面写了什么都照常生成，不做求助判断。
 * 只是引用原句、挑回复对象时，用共用的摘录规则跳过不该接话的（求助的话、求助引导本身、含密码的行）。
 */
const quotable = (text: string): boolean => !!excerpt(text, 600);

/** 箱庭便签放不下整段，只写了英文求助的会只收到最后一句，所以首尾两句都算给过引导。 */
const guided = (text: string): boolean => text.includes(CRISIS[0]) || text.includes(CRISIS[CRISIS.length - 1]);

/** 用户的名字，写在角色上下文里（utils/context.ts）。 */
const userNameOf = (ctx: DemoCtx) => grab(ctx.requestText, /### 互动对象 \(User\)\n- 名字: ([^\n]+)/);

/**
 * 留言簿、便笺、箱庭唯一要看的历史：用户最新写的那一条。它是求救、之后又还没有人给过引导，就由这次来访的人给一次。
 * 应用没有标出哪条是刚写的，只看最新一条，给过一次就不再重复。rows 按先后排列。
 */
function asksForHelp(rows: Array<{ by: string; text: string }>, user: string): boolean {
    const at = rows.map(row => row.by).lastIndexOf(user);
    return !!user && at >= 0 && isCrisisInput(rows[at].text) && !rows.slice(at).some(row => guided(row.text));
}

// ─── 求助引导之后的几轮 ───

/** 平静的说法只保持这么多轮，之后恢复平常。 */
const CALM_ROUNDS = 3;

/**
 * 聊天或推演记录里刚给过求助引导。一轮 = 用户又说了一次话，或者角色又去彼方玩了一次（活动卡都以「彼方 · 开头）。
 * 最后一条消息是这次活动的现场说明，不算记录。
 */
function justGuided(ctx: DemoCtx): boolean {
    const past = ctx.messages.slice(0, -1).filter(m => m.role !== 'system').map(m => ({ role: m.role, text: messageText(m.content) }));
    const at = past.map(m => guided(m.text)).lastIndexOf(true);
    if (at < 0) return false;
    const tail = past[at].text.slice(past[at].text.lastIndexOf(CRISIS[CRISIS.length - 1]));
    const cards = [tail, ...past.slice(at + 1).map(m => m.text)].join('\n').split('「彼方 · ').length - 1;
    return cards + past.slice(at + 1).filter(m => m.role === 'user' && !m.text.includes('「彼方 · ')).length < CALM_ROUNDS;
}

/** 各处换成这一组：平静、简短，不开玩笑，不追问。 */
const CALM = {
    library: {
        notes: ['读到这里，停了一会儿。', '这一句很安静，我慢慢读了两遍。', '先不评价，就记下我来过这一页。', '茶还温着，不急着往后翻。', '今天读到这里就好，剩下的明天还在。'],
        activity: '在图书馆安静地读了一段《》，没有急着往后翻。',
    },
    music: { review: '今天不想评价什么，就是坐着听完了。', behavior: '在靠墙的位置坐下，安安静静地待了一会儿。', activity: '在听歌房安静地坐了一会儿。' },
    guestbook: [
        { reply: '看见了。不急着回，你慢慢来。', posts: ['今天没有什么要说的，就是过来坐一会儿', '墙边的灯留着，谁路过都可以歇一歇'], activity: '在留言簿安静地坐了一会儿，给墙边留了一盏灯。' },
        { reply: '我也在。没有别的事，就是告诉你一声。', posts: ['路过，灯还亮着，我又添了一点油', '坐垫是干净的，想坐就坐'], activity: '在留言簿给灯添了油，把坐垫摆好才离开。' },
        { reply: '读到了，谢谢你写在这里。', posts: ['今天的墙很安静，这样也好', '我把热水壶放在墙角了，谁渴了自己倒'], activity: '在留言簿放下一壶热水，安静地待了一会儿。' },
    ],
    garden: ['今天就在旁边坐一会儿。桌上的灯开着，大家都好好的。', '我把帐篷的门帘放下来了，里面很暖和。慢慢休息。', '路过看一眼，都在，都安安稳稳的。我坐一会儿就走。'],
    notes: [
        ['长椅擦干净了', '水边那张长椅我擦过了，想坐的人可以坐，坐多久都行。'], ['给晚归的人', '路口的灯今天也会亮着，走慢一点没有关系。'], ['多煮了一锅粥', '锅在棚子底下，碗在旁边，盛了就走，不用打招呼。'],
        ['伞架在左边', '忘带伞的人可以拿一把，下次路过再放回来。'], ['今天水面很静', '没有别的事，就是想告诉大家一声。'], ['捡到一条围巾', '灰色的，很软，我洗干净晾在绳子上了，谁的谁来拿。'],
    ] as Array<[title: string, words: string]>,
    gym: { behavior: '没有参加今天的活动，在角落里把散落的垫子一块一块收好，坐下来歇了一会儿。', activity: '在娱乐室收好了垫子，安静地坐了一会儿。' },
};

// ─── 自由活动 · 图书馆 ───

/** 开头、前段、中段、后段、结尾各一条；同时附上从书里摘的一句，所以写的都是对「这一句」的反应。 */
const MARGIN_NOTES: Array<{ notes: string[]; activity: string }> = [
    {
        notes: [
            '翻开就停在这句上了。字很平，后劲有点大。',
            '倒回去又读了一遍。第一遍光顾着赶路，没看见旁边放着的东西。',
            '换我站在那儿，大概会先假装没听见，走出十步再回头。',
            '到这里突然慢下来了。我也跟着慢，茶都放凉了。',
            '先在这儿折个角。后面要是呼应上了，我就回来给自己记一分。',
        ],
        activity: '抱着《》坐进环形书阁最里面那圈，读一段停一段，页边写得比正文还挤。',
    },
    {
        notes: [
            '开头就这么写，胆子不小。我喜欢胆子不小的开头。',
            '这个细节是故意留的吧。没有人会平白无故提一句这种事。',
            '嘴上说得轻巧，其实心里早就有答案了。这种人我见过。',
            '说实话，前面有两行我走神了，是这句把我叫回来的。',
            '合上书之前又看了它一眼。不是最漂亮的一句，但我记住的是它。',
        ],
        activity: '在图书馆读《》读到悬浮的书页自己翻了面，才发现已经停在同一处很久了。',
    },
    {
        notes: [
            '好，进来了。前几句还在找门，读到这里门自己开了。',
            '不同意。不过我愿意先听完，再回来吵这一架。',
            '这里有股很淡的难过，淡到我差点以为是自己带进来的。',
            '写得真省。换我来写，起码要多啰嗦三行，然后全部删掉。',
            '不想往下翻了，不是不好看，是想把这点余味留到明天。',
        ],
        activity: '窝在图书馆啃完了《》的一大段，走的时候还在小声跟书里的人讲道理。',
    },
];

const REPLY_NOTES = ['你写的这条我看了两遍。我刚才也停在这儿，只是没想好怎么说，被你先说了。', '有不同意见：我倒觉得这里不用急着下结论，再往后翻几页看看？', '原来这里还能这么读。行，这一段我重新看一遍，算你带的路。'];

/** 摘一句短的，挑中间那句，免得每条都引段首。 */
function pickSentence(text: string, nth: number, used: Set<string>): string {
    const lines = (text.match(/[^。！？!?\n]+/g) ?? []).map(s => plain(s, 60).replace(/[“”「」『』]/g, '').trim()).filter(s => s.length >= 5 && s.length <= 26 && !used.has(s) && quotable(s));
    const line = lines.length ? lines[(Math.floor(lines.length / 2) + nth) % lines.length] : '';
    used.add(line);
    return line;
}

function library(ctx: DemoCtx): string {
    const title = grab(ctx.lastUser, /^你从书签处翻开了《(.+?)》/) || '这本书';
    const self = grab(ctx.lastUser, /\n现在回到「(.+?)」本人/);
    const segments = [...ctx.lastUser.matchAll(/【段落(\d+)】\n([\s\S]*?)(?=\n【段落\d+】\n|\n——小说正文到此结束——)/g)].map(m => {
        const [text, existing = ''] = m[2].split('\n  ——已有批注——\n');
        return { idx: m[1], text, existing };
    });
    const calm = justGuided(ctx);
    const set = calm ? CALM.library : fresh(ctx, MARGIN_NOTES, s => s.notes[0]);
    const activity = set.activity.replace('《》', `《${title}》`);
    if (!segments.length) return `<彼方>\n<动态>${activity}</动态>\n</彼方>`;
    const used = new Set<string>();
    const out = set.notes.map((note, i) => {
        const at = Math.round(i * (segments.length - 1) / (set.notes.length - 1));
        const quoted = pickSentence(segments[at].text, i, used);
        return `<批注 段落="${segments[at].idx}">${quoted ? `<摘句>${quoted}</摘句>` : ''}${note}</批注>`;
    });
    // 别人写过批注时，接一条
    const target = segments.flatMap(s => [...s.existing.matchAll(/^  #([0-9A-Za-z]{2,8}) ([^：（\n]+)(?:（回应 #\w+）)?：(.*)/gm)].filter(m => quotable(m[3]))
        .map(m => ({ idx: s.idx, label: m[1], author: m[2].trim() }))).find(a => a.author !== self);
    if (target) out.splice(2, 0, `<批注 段落="${target.idx}" 回应="#${target.label}">${calm ? '我也停在这里了。先陪这一页坐一会儿。' : rotate(ctx, REPLY_NOTES)}</批注>`);
    return ['<彼方>', ...out, `<动态>${activity}</动态>`, '</彼方>'].join('\n');
}

// ─── 自由活动 · 听歌房 ───

/** 只写角色自己的心情和联想：示例听不到歌，不评价编曲、演唱和歌词。乐评会长期留在角色的音乐档案里，所以带标记。 */
const LISTENING = [
    {
        review: '放到一半的时候，我想起一条很久没走过的夜路，路灯一盏一盏地往后退。跟歌写了什么没有关系，是我自己走神了。能让我这样走神的，我都愿意再听一遍。',
        behavior: '踩着地上的光圈往前走，数到第七圈踩空了，假装那是舞步。',
        activity: '在听歌房踩碎了一地光圈，还坚持说那是编舞。',
    },
    {
        review: '今天本来有点烦，坐下来听完这一首，发现烦的那件事也没有那么大。至于歌好不好，我的意见不重要，反正我把它记在「下雨天可以拿出来」的那一栏里了。',
        behavior: '抱着膝盖坐在共享音箱旁边，把口袋里的小票折成了一只歪歪扭扭的船。',
        activity: '在听歌房安静地坐完了一整首，走的时候留下一只小票折的船。',
    },
    {
        review: '我说不出什么专业的话，只知道听的时候一直在想窗台上那盆快要开花的东西。会让人惦记家里的歌，我给它留一个位置。',
        behavior: '抢到了房间正中央的位置，闭着眼睛慢慢晃，睁眼才发现大家都让出了一圈。',
        activity: '在听歌房独占中央舞池三分钟，谢幕时鞠了个很认真的躬。',
    },
];

function music(ctx: DemoCtx): string {
    const playing = grab(ctx.lastUser, /现在正放着——《(.+?)》 /);
    const songs = [...ctx.lastUser.matchAll(/^(\d+)\. 《(.+?)》 /gm)].map(m => ({ n: m[1], name: m[2] })).filter(s => s.name !== playing);
    const mood = justGuided(ctx) ? CALM.music : fresh(ctx, LISTENING, m => m.activity);
    return [
        '<彼方>',
        ...(songs.length ? [`<点歌 序号="${rotate(ctx, songs).n}"/>`] : []),
        ...(playing ? [`<乐评>${DEMO_MARK}${mood.review}</乐评>`] : []),
        `<行为>${mood.behavior}</行为>`,
        `<动态>${mood.activity}</动态>`,
        '</彼方>',
    ].join('\n');
}

// ─── 自由活动 · 留言簿 ───

const BOARD = [
    {
        reply: '你这条我站着看了一会儿。没想好怎么接，先在底下占个位置，让你知道有人看见了',
        posts: ['问个很严肃的问题：有人的袜子是成双消失的吗', '我家的永远只丢一只，剩下那只像在等我给说法', '目前已经有七只寡袜了，考虑给它们办联谊'],
        activity: '在留言簿发起「落单袜子联谊会」，还没开场就先收到了自己的报名。',
    },
    {
        reply: '接一句：我懂一点。愿意的话多说两行，这面墙别的没有，地方很大',
        posts: ['暴论：雨天不带伞的人，心里其实都有一点想淋雨', '别急着反驳，先想想你上次忘带伞的时候，是真的忘了吗', '我是真的忘了。所以这个暴论目前只适用于你们'],
        activity: '在留言簿抛了个雨天暴论，第三条就把自己绕了出去。',
    },
    {
        reply: '路过，被你这句留下来了。后来呢？这墙上最缺的就是后来',
        posts: ['今天学会了一件没用的事：把橘子皮剥成一整条，能绕手腕三圈', '没有奖品，也没有观众，但我还是举起来看了很久', '你们最近有没有这种小小的、没人知道的胜利，来，写一条，我负责鼓掌'],
        activity: '在留言簿征集「没人知道的小胜利」，自己先贴了一条橘子皮战绩。',
    },
];

function guestbook(ctx: DemoCtx): string {
    const self = grab(ctx.requestText, /按"([^"\n]+?)这个人"会在公共留言墙上/);
    // 一条留言可以有好几行，按下一条的开头切；墙后面跟着的热点标题不算
    const wall = ctx.lastUser.split(/\n\n(?:（如果想聊点真实世界的事|【输出格式】)/)[0].split(/\n(?=#[0-9A-Za-z]{2,8} \[)/).slice(1);
    const others = wall.map(line => line.match(/^#([0-9A-Za-z]{2,8}) \[[^\]\n]*\] ([^（：\n]+)(?:（回 #\w+）)?：([\s\S]*)/))
        .filter(m => m !== null).filter(m => !m[2].startsWith('【') && m[2].trim() !== self);
    const user = userNameOf(ctx);
    if (asksForHelp(others.map(m => ({ by: m[2].trim(), text: m[3] })), user)) {
        const label = others.filter(m => m[2].trim() === user).pop()![1];
        return `<彼方>\n<留言 回复="#${label}">${CRISIS.join('')}</留言>\n</彼方>`;
    }
    // 墙上刚给过引导：后面来的两三位也安静一点，每次来访留两三条
    const guidedAt = wall.map(guided).lastIndexOf(true);
    const calm = justGuided(ctx) || (guidedAt >= 0 && wall.length - 1 - guidedAt < CALM_ROUNDS * 2);
    const topic = calm ? fresh(ctx, CALM.guestbook, b => b.posts[0]) : fresh(ctx, BOARD, b => b.posts[0]);
    const last = others.filter(m => quotable(m[3])).pop();
    return [
        '<彼方>',
        ...(last ? [`<留言 回复="#${last[1]}">${topic.reply}</留言>`] : []),
        ...topic.posts.map(post => `<留言>${post}</留言>`),
        `<动态>${topic.activity}</动态>`,
        '</彼方>',
    ].join('\n');
}

// ─── 自由活动 · 娱乐室 ───

/** 「搭档」换成在场玩家的名字；没有别人时用第二套说法。 */
const PLAY: Array<{ together: string; alone: string; activity: string }> = [
    {
        together: '拉着搭档开了一局「全息叠椅子」。规则是现场发明的：每叠一把，要说一句今天的好话。叠到第十一把时词穷了，搭档憋出一句「今天的椅子很结实」，话音刚落整座塔就塌了。两个人坐在一地全息椅子里笑到系统弹出「请问是否需要帮助」。',
        alone: '一个人开了一局「全息叠椅子」。规则是现场发明的：每叠一把，要说一句今天的好话。叠到第十一把时词穷了，憋出一句「今天的椅子很结实」，话音刚落整座塔就塌了。坐在一地全息椅子里笑到系统弹出「请问是否需要帮助」。',
        activity: '在娱乐室创下「全息叠椅子」十一层纪录，毁于一句夸奖。',
    },
    {
        together: '在娱乐室给「今天没干啥」办了一场庆典。彩带、灯球、开幕致辞一样不少，致辞内容是「感谢各位今天也什么都没干成」。搭档负责撒花，撒到最后把自己也撒进了花堆，露出一只手继续鼓掌。',
        alone: '在娱乐室给「今天没干啥」办了一场庆典。彩带、灯球、开幕致辞一样不少，致辞内容是「感谢自己今天也什么都没干成」。掌声是用音效机放的，放错了一次，出来的是一声牛叫，反而更热闹了。',
        activity: '在娱乐室主持「今天没干啥」庆典，全场气氛一度非常隆重。',
    },
    {
        together: '嘴上说来放松，其实偷偷打开了单词本，被搭档当场抓获。嘴硬说这是「一款文字类冒险游戏」，搭档信了，于是两个人组队背到第四十个词。通关奖励是互相听写，错得多的那个要学企鹅走路绕场一周。最后两个人都绕了。',
        alone: '嘴上说来放松，其实偷偷打开了单词本，还给自己找了个理由，说这是「一款文字类冒险游戏」。背到第四十个词的时候系统真的弹出了通关动画，只好按规矩给自己颁奖：学企鹅走路绕场一周。没有观众，走得格外认真。',
        activity: '在娱乐室把单词本玩成了冒险游戏，通关奖励是企鹅步绕场一周。',
    },
];

function gym(ctx: DemoCtx): string {
    const partner = plain(grab(ctx.lastUser, /里面正热闹：(.+) 都在/).split('、')[0], 20);
    if (justGuided(ctx)) return `<彼方>\n<行为>${CALM.gym.behavior}</行为>\n<动态>${CALM.gym.activity}</动态>\n</彼方>`;
    const play = fresh(ctx, PLAY, p => p.activity);
    return `<彼方>\n<行为>${partner ? play.together.replaceAll('搭档', partner) : play.alone}</行为>\n<动态>${play.activity}</动态>\n</彼方>`;
}

// ─── 剧院 · 剧本 ───

interface Play { title: string; logline: string; roles: string[]; body: string }

/** 台词写「角色名：台词」、舞台提示独占一行写进圆括号：导演示例照这两种行排戏。 */
const PLAYS: Play[] = [
    {
        title: '末班车不报站',
        logline: '末班车的报站器坏了，司机只好亲自告诉每个人，他们到了哪里',
        roles: ['老周|开了二十年末班车的司机，话少，刹车很稳', '阿满|抱着一缸金鱼的乘客，紧张的时候话特别多', '检票员|今天最后一天上班，还没有告诉任何人'],
        body: `第一幕 车厢
（夜里十一点四十，车灯把雨丝照成一根一根的线）
阿满：师傅，刚才那站是哪儿？报站器怎么不说话？
老周：坏了。那站是梧桐里。
阿满：那我怎么知道该在哪儿下？
老周：你说你要去哪儿，到了我叫你。
检票员：（低头翻票夹）他真的会叫。他叫了二十年了。
（金鱼在缸里转了一圈，水晃出来几滴）
阿满：我去给一个朋友送鱼。她说家里太安静了。
检票员：鱼也不出声啊。
阿满：是不出声，可是它在。
第二幕 桥上
（车停在桥中间，远处的灯一盏一盏地灭）
老周：前面修路，等五分钟。
检票员：正好。我有句话憋了一路。明天起我就不来了。
老周：我知道。你今天把票夹擦了三遍。
检票员：……那你怎么不问？
老周：我在等你到站。
阿满：（把鱼缸往前递了递）那，要不要跟鱼也道个别？
检票员：（笑出声）再见。你比很多乘客都安静。
第三幕 终点
（雨停了，车门打开，外面是很亮的月亮）
老周：阿满，到了。
阿满：您怎么知道是这儿？我还没说地址呢。
老周：那扇窗亮着灯，窗台上空了一块，刚好放得下一个鱼缸。
（老周按了一下喇叭，算是报站）`,
    },
    {
        title: '失物招领处的雨伞',
        logline: '一把没人认领的伞，决定自己去认领一个人',
        roles: ['管理员|认真给每件失物写编号的人', '伞|灰色长柄，自尊心很强', '来客|每个月都来，每次都说丢的是别的东西'],
        body: `第一幕 柜台
（早上九点，架子上摆满了手套、水杯和一只不知道是谁的左脚拖鞋）
管理员：第四百零七号，灰色长柄伞，已存放三百天。
伞：请注意措辞。我不是被存放，我是在等。
管理员：按规定，再有一天没人来，你就要被捐出去了。
伞：捐出去也好。我还没见过别处的雨。
（门铃响，来客探进半个头）
来客：打扰了。我来找一只……嗯，水杯。
管理员：上个月你找的是手套，再上个月是帽子。
来客：我比较容易丢东西。
第二幕 对峙
（窗外开始下雨，来客没有伞）
伞：是他。三百天前就是他，把我靠在柜台边上，头也不回地走了。
管理员：（翻登记簿）先生，这把伞是不是您的？
来客：（沉默了一会儿）不是。它看起来很贵，我怕认错。
伞：你那天说「先放一下，马上回来」。
来客：后来雨停了。雨停了，我就不好意思再回来说我需要一把伞。
管理员：那您每个月来，是来看它的？
来客：……我是来看看，它有没有等到一个更好的人。
第三幕 归还
（雨越下越大，灯光只剩柜台上的一圈）
管理员：第四百零七号，请在这里签字。
来客：签什么？
管理员：签「今天需要一把伞」。
伞：快点签，我骨架都站麻了。
（来客撑开伞，伞面上落下三百天的灰，像下了一场小小的雪）`,
    },
    {
        title: '番茄拒绝成为水果',
        logline: '菜市场收摊前五分钟，最后一颗番茄对自己的身份提出了异议',
        roles: ['番茄|今天没卖出去，正在思考人生', '黄瓜|哲学系气质，说话总是凉凉的', '老板娘|嗓门大，心软，秤从来往高了给'],
        body: `第一幕 收摊
（傍晚，菜市场的灯管闪了两下，地上全是水）
老板娘：最后五分钟！番茄便宜了啊！
番茄：请不要当着大家的面打折我。
黄瓜：打折是一种解脱。你看茄子，一早就走了。
番茄：她把我摆在水果那边，又摆在蔬菜这边，一天搬了三次。我到底是什么？
黄瓜：你是红的。这还不够吗？
番茄：不够！我需要一个结论。
（一片葱叶从顶棚飘下来，像落幕的彩带）
第二幕 审判
老板娘：（对着空气叉腰）哎，这颗怎么自己滚到秤上来了？
番茄：称吧。称完告诉我，我有多重要。
老板娘：二两七。
番茄：才二两七。
黄瓜：别难过，月亮在秤上也没有数字。
老板娘：算了，不卖了，带回家给我闺女炒个鸡蛋。她就爱吃这一口。
（番茄安静了）
番茄：……你听见了吗？她说「就爱吃这一口」。
黄瓜：听见了。那你是水果还是蔬菜？
番茄：我是晚饭。
（灯管灭了，黑暗里传来塑料袋被温柔系好的声音）`,
    },
];

/** 主题任意，写成「一群人临时排一出关于它的戏」，什么主题都接得住。 */
const briefPlay = (ctx: DemoCtx, brief: string): Play => rotate(ctx, [
    {
        title: '还剩一小时开演',
        logline: `剧团忘了排戏，观众已经入座，他们只记得海报上印着「${brief}」`,
        roles: ['团长|坚信一切来得及，手表是停的', '阿钉|道具师，什么都能用纸板做出来', '小提词|记性最好，胆子最小'],
        body: `第一幕 后台
（距离开演还有一小时，团长举着一张海报冲进来）
团长：谁能告诉我，这上面写的「${brief}」，是哪一出？
阿钉：你上个月一高兴，自己写上去的。
小提词：而且已经卖出去四十张票了。
团长：……好。那就现排。先说说，你们听到它，想起了什么？
阿钉：我想起我奶奶。别问为什么，反正什么都会想起我奶奶。
小提词：（小声）我想起一件一直没说的事。
第二幕 硬着头皮
（幕布拉开一条缝，台下黑压压的，有人在嗑瓜子）
团长：诸位！今晚我们要讲的是「${brief}」。这件事，说来话长。
阿钉：（举起一块纸板）长话短说，这是一座山。
小提词：不对，剧本里没有山。
阿钉：剧本里什么都没有，所以可以有山。
（观众笑了，小提词第一次从提词箱里站起来）
小提词：那我来说吧。我怕这件事，怕了很久。可是刚才大家一笑，我忽然觉得，它也没有那么大。
第三幕 返场
（灯光亮得有点晃眼，三个人站成一排，谁也没想好怎么结束）
团长：所以「${brief}」到底是什么？
小提词：是我们刚才那一小时。
阿钉：（把纸板翻过来，背面写着「谢谢观看」）幸好我两面都写了字。
（掌声响起来，团长的手表忽然开始走了）`,
    },
    {
        title: '第七排的空座位',
        logline: `一位编剧想把「${brief}」写成戏，角色们却坚持要按自己的意思活`,
        roles: ['编剧|截稿前夜，咖啡已经凉了三轮', '主角|刚被写出来，意见很多', '反派|其实只想有一句像样的台词'],
        body: `第一幕 书桌
（深夜，台灯下只有一张写了又划掉的稿纸）
编剧：题目定了，「${brief}」。开头呢？
主角：（从稿纸后面探出头）开头让我先吃个饭吧。你每次都让我饿着肚子出场。
编剧：你是主角，主角要有使命感。
主角：有使命感的人也会饿。
（反派咳嗽了一声，从抽屉里爬出来）
反派：我能不能申请这次不输？
编剧：不行。
反派：那我申请输得体面一点，给我留一句台词。
第二幕 罢工
（稿纸哗啦啦地翻，主角和反派并排坐在台灯底座上）
主角：你写「${brief}」，可你自己相信它吗？
编剧：……我写了八个开头，就是因为不敢问自己这个问题。
反派：那就写这个。写一个不敢问的人。
编剧：观众会觉得闷。
主角：第七排会有一个人不觉得闷。你就写给那一个人。
第三幕 天亮
（窗外泛白，编剧终于写下第一行，台灯自己灭了）
编剧：好了。你们都有饭吃，也都有台词。
反派：我的是哪一句？
编剧：最后一句。
反派：（清了清嗓子，走到最前面）诸位，天亮了。
（灯光全亮，第七排的空座位上放着一杯热咖啡）`,
    },
]);

const scriptText = (play: Play) => `<标题>${play.title}</标题>\n<简介>${play.logline}</简介>\n<角色>\n${play.roles.join('\n')}\n</角色>\n<正文>\n${DEMO_MARK}${play.body.startsWith('（') ? '\n' : ''}${play.body}\n</正文>`;

const theaterRoom = (ctx: DemoCtx) => scriptText(justGuided(ctx) ? { ...QUIET_PLAY, logline: '一盏灯，两个人，并排坐了一会儿' } : fresh(ctx, PLAYS, p => p.title));

/** 主题里写的是求救时：不拿它编戏。引导放进简介，剧本本身是一段和主题无关的、安静的短戏，存下来也不突兀。 */
const QUIET_PLAY: Play = {
    title: '留一盏灯', logline: CRISIS.join(''), roles: ['值夜的人|话不多，习惯把灯留着', '晚归的人|走了很远的路，想坐一会儿'],
    body: `第一幕 门廊
（夜里，门廊下亮着一盏灯）
值夜的人：回来了。坐吧，椅子是干的。
晚归的人：我不太想说话。
值夜的人：那就不说。
（两个人并排坐着，灯很稳）
晚归的人：这盏灯，每天都亮着吗？
值夜的人：每天都亮着。
（灯一直没有熄）`,
};

function generatedScript(ctx: DemoCtx): string {
    if (isCrisisInput(grab(ctx.lastUser, /主题\/要求：([\s\S]*?)\n用下面的标签把剧本输出/))) return scriptText(QUIET_PLAY);
    // 界面留空时填的是「自由发挥，…」
    const brief = plain(grab(ctx.lastUser, /主题\/要求：([^\n]*)/).split(/[。！？!?\n；;]/)[0], 24).replace(/[：:「」]/g, '');
    return scriptText(!brief || brief.startsWith('自由发挥') ? PLAYS[(ctx.turn + 1) % PLAYS.length] : briefPlay(ctx, brief));
}

// ─── 剧院 · 润色 ───

/** 风格档案按名字认（utils/vrWorld/presets.ts）；自己写的要求用最后一套。 */
const STYLE_CUES: Array<{ match: RegExp; open: string; acts: string[]; middle: string; close: string }> = [
    { match: /写作风格档案 · 校园青春恋爱喜剧/, open: '夕阳把走廊拖得很长，自动贩卖机发出一声意味深长的嗡鸣', acts: ['别过脸，假装在看手机，屏幕是黑的', '话说到一半突然刹车', '声音比平时高了半度'], middle: '空气安静了整整两秒，足够写完一章', close: '冰棍化了，谁也没有提醒谁' },
    { match: /写作风格档案 · 日常治愈系/, open: '午后的光斜斜地落在旧木桌上，茶杯口冒着一点白汽', acts: ['把茶杯往对方那边推了推', '停了一会儿才开口', '看着窗外，声音很轻'], middle: '风把窗帘掀起一角，又慢慢放下', close: '茶还温着，谁也没有急着走' },
    { match: /写作风格档案 · 中二热血/, open: '狂风骤起，赤红的光从地平线那头一寸一寸压过来', acts: ['缓缓抬起右手，仿佛那里封印着什么', '向前踏出一步，地面为之一震', '嘴角扬起，眼神没有后退半分'], middle: '时间在这一刻停住，只剩下两个人的呼吸', close: '光芒散去，远处又亮起了一道更大的' },
    { match: /写作风格档案 · 本格推理/, open: '山路已断，壁炉里只剩下灰蓝色的火，挂钟慢了七分钟', acts: ['目光在桌上的杯子处多停了一秒', '语气平静，手指却收紧了', '合上笔记本'], middle: '挂钟敲了一声，没有人记得刚才是谁离开过座位', close: '钟的指针终于走到了正确的位置' },
    { match: /写作风格档案 · 致郁系/, open: '黄昏将尽，褪色的白窗帘垂着，一动不动', acts: ['笑了一下，很快收住', '把想说的话咽了回去', '低头去理早已理好的袖口'], middle: '远处有一班车开走了，声音拖得很长', close: '灯灭了，椅子还留着刚才的形状' },
    { match: /写作风格档案 · 古风武侠/, open: '夜雨初歇，客栈檐下一盏孤灯，布招湿透', acts: ['倒满一碗热茶，推了过去', '按住剑柄，却未出鞘', '抱拳，转身，又停住'], middle: '灯花爆了一声，满座无言', close: '月上断桥，马蹄声渐渐远了' },
    { match: /[\s\S]/, open: '灯光从一侧慢慢爬上来，先照见手，再照见脸', acts: ['顿了顿，像在心里把这句话又过了一遍', '往前走了半步，又退回来', '没有看对方，声音却放轻了'], middle: '台上静了一拍，静得能听见灯丝的声音', close: '灯光收成一小圈，停了很久才暗下去' },
];

/** 台词行：「角色名：台词」。角色名后面的括号可能是名字的一部分（「店主（老张）」），也可能是动作（「过路人（喘气）」）。 */
const LINE = /^([^：:（(\n][^：:\n]{0,29})[：:](.+)$/;
const bare = (role: string) => role.replace(/[（(][^）)]*[）)]/g, '').trim();
/** 剧本开头常见的说明行，写法和台词一样，但不是谁在说话。 */
const NOT_A_ROLE = /^(?:时间|地点|场景|场次|布景|背景|人物|登场角色|角色|出场|舞台(?:提示|说明)?|道具|灯光|音效|音乐|配乐|旁白|标题|剧名|简介|主题|备注|说明|提示|注|第.{1,3}[幕场].*)$/;
/** 先认完整的名字，再认去掉括号的。 */
const byRole = <T>(items: T[], roleOf: (item: T) => string, role: string): T[] => {
    const exact = items.filter(item => roleOf(item) === role);
    return exact.length ? exact : items.filter(item => bare(roleOf(item)) === bare(role));
};

/** 原情节和台词都保留，补上舞台气氛与人物的动作神态。 */
function polishedScript(ctx: DemoCtx): string {
    const source = unmarked(grab(ctx.lastUser, /\n原剧本：\n([\s\S]*)\n用下面的标签把剧本输出/));
    // 这次填的要求里有求救时，引导放在最前面，用户的原稿一个字不动地跟在后面：润色结果会直接替换编辑框里的稿子。再润一次时去掉
    const draft = source.replace(`${CRISIS.join('\n')}\n\n`, '').trim();
    if (isCrisisInput(grab(ctx.lastUser, /\n额外要求：([^\n]*)/))) return `<正文>\n${CRISIS.join('\n')}\n\n${draft}\n</正文>`;
    const cue = STYLE_CUES.find(style => style.match.test(ctx.lastUser))!;
    const lines = draft.split('\n').map(line => line.trim()).filter(Boolean);
    const talkOf = (line: string) => { const talk = line.match(LINE); return talk && !NOT_A_ROLE.test(bare(talk[1])) ? talk : null; };
    const spoken = lines.filter(line => talkOf(line)).length;
    const roles = [...new Set(lines.map(line => bare(talkOf(line)?.[1] ?? '')).filter(Boolean))];
    let nth = 0;
    const body = lines.flatMap(line => {
        const talk = talkOf(line);
        if (!talk) return [line];
        nth++;
        // 隔两句补一个动作；原来就写了动作的不重复加
        const acted = nth % 3 === 1 && !/[（(]/.test(line) ? `${talk[1].trim()}：（${cue.acts[(ctx.turn + Math.floor(nth / 3)) % cue.acts.length]}）${talk[2].trim()}` : line;
        return nth === Math.ceil(spoken / 2) ? [acted, `（${cue.middle}）`] : [acted];
    });
    return scriptText({
        title: '润色稿', logline: '保留原有人物与情节，补足了舞台气氛和人物的动作神态',
        roles: roles.length ? roles.slice(0, 5).map(role => `${role}|沿用原稿的性格，情绪收得更细`) : ['旁白|讲述全剧的人'],
        body: [`（${cue.open}）`, ...body, `（${cue.close}）`].join('\n'),
    });
}

// ─── 剧院 · 审本 ───

const REVIEWS = [
    { attitude: '欣然', note: '「{role}」？给我给我。我第一眼就看见这个角色站在台口的样子了，灯光都替他想好了。', act: '抬头看了一眼灯光', taboo: '无', direction: '前半段压着演，别急着把底牌亮出来，最后那句让我多停一拍再说。' },
    { attitude: '配合', note: '「{role}」我没什么意见，词也顺口。就是中间那段走位多，我怕踩到别人的鞋。', act: '往旁边让了半步', taboo: '无', direction: '中间那段别让大家挤在一起，给我留一条能走直线的路。' },
    { attitude: '勉强', note: '行吧，「{role}」就「{role}」。我本人可没这么多感慨，不过来都来了，我尽量演得像有。', act: '叹了口气，还是站直了', taboo: '不要让我当众大哭，我会笑场。', direction: '感情戏让我用动作带过去，少说两个字，效果更好。' },
];

/** 重写的戏份：原台词前加一个动作。括号里的动作导演示例会去掉，两边演的是同一份词。 */
function actorLines(body: string, role: string, act: string): string {
    const mine = byRole(body.split('\n').map(line => line.trim().match(LINE)).filter(m => m !== null), m => m[1].trim(), role).map(m => m[2].trim());
    return mine.length ? mine.map((line, i) => `${i ? '' : `（${act}）`}${line}`).join('\n') : '照原本';
}

const CALM_REVIEW = { attitude: '配合', note: '「{role}」的词我看过了，慢慢来就好。', act: '安静地站定', taboo: '无', direction: '不用赶，停顿留长一点。' };

function reviewTags(index: number, role: string, body: string, calm: boolean): string {
    const r = calm ? CALM_REVIEW : REVIEWS[index % REVIEWS.length];
    return `<态度>${r.attitude}</态度>\n<意见>${r.note.replaceAll('{role}', role)}</意见>\n<台词>${actorLines(body, role, r.act)}</台词>\n<禁忌>${r.taboo}</禁忌>\n<给导演>${r.direction}</给导演>`;
}

const actorReview = (ctx: DemoCtx) => reviewTags(ctx.turn, grab(ctx.lastUser, /\*\*你 roll 到的角色是：(.+?)\*\*。/) || '这个角色',
    grab(ctx.lastUser, /\n完整剧本如下：\n([\s\S]*?)\n\n以"/), justGuided(ctx) || guided(ctx.lastUser));

function actorsBatch(ctx: DemoCtx): string {
    const body = grab(ctx.lastUser, /\n完整剧本：\n([\s\S]*?)\n\n请你\*\*分别\*\*/);
    const roles = [...grab(ctx.lastUser, /各自 roll 到的角色和本色：\n([\s\S]*?)\n\n完整剧本：/).matchAll(/^- (.+)（饰 (.+)）$/gm)];
    const roleOf = new Map(roles.map(m => [m[1], m[2]]));
    return grabAll(ctx.lastUser, /<演员 名="([^"]+)">/g)
        .map((actor, i) => `<演员 名="${actor}">\n${reviewTags(ctx.turn + i, roleOf.get(actor) ?? '这个角色', body, guided(ctx.lastUser))}\n</演员>`).join('\n');
}

// ─── 剧院 · 导演整合 ───

/** 剧本里能对上演员的台词不够排一场时用的短戏，给一到两位演员。 */
const FALLBACK_LINES: Array<[actor: number, line: string]> = [
    [0, '灯怎么还没亮？我词都快忘了。'],
    [1, '亮了。你先说，还是我先说？'],
    [0, '你先。我负责在后面点头。'],
    [1, '好，那我说了：今晚，谁也不许提前散场。'],
    [0, '这句好。这句记进剧本里。'],
    [1, '本来就在剧本里，你没看。'],
];

/** 一拍一个气泡，超过上限的按句子切开。 */
function beats(line: string, max: number): string[] {
    const parts = line.match(/[^。！？!?…]+[。！？!?…]*/g) ?? [line];
    const out: string[] = [];
    for (const part of parts) {
        for (let rest = part.trim(); rest; rest = rest.slice(max)) out.push(rest.slice(0, max));
    }
    return out;
}

/**
 * 用户对导演的要求要在台上看得见：把原话写成一条舞台安排，再交代演员照着演了。
 * 「不要 / 少」这类不是加一段，是整场都照办；说了开场或结尾的放到对应的位置。
 */
function staged(wish: string, actors: string[]): { at: 'start' | 'middle' | 'end'; beats: string[] } {
    const words = excerpt(wish, 160).replace(/[|（）()]/g, ' ').replace(/[。.！!]+$/, '').trim();
    const together = actors.length > 1 ? `${actors[0]}和${actors[1]}` : actors[0];
    if (/^(?:不要|别|不许|不能|避免|少)/.test(words)) return { at: 'start', beats: [`旁白|导演交代过：${words}。这一场从头到尾都照这条来。`] };
    return {
        at: /最后|结尾|结局|收场|谢幕/.test(words) ? 'end' : /开场|开头|一开始|一上来/.test(words) ? 'start' : 'middle',
        beats: [
            `旁白|${words ? `按导演的要求，这里专门安排了一段：${words}。` : '按导演的要求，这里专门安排了一段。'}`,
            `旁白|灯光只留给这一段。${together}走到台中央，照着要求从头到尾演完，才接着往下。`,
        ],
    };
}

/** 照原剧本排：角色台词换成演员来说，括号里的舞台提示当旁白，再补开场、谢幕、观众和评级。 */
function director(ctx: DemoCtx): string {
    const cast = grab(ctx.requestText, /的导演兼旁白。演员与角色：([^\n]*)。/).split('；')
        .map(pair => pair.match(/^(.+) 饰 (.+)$/)).filter(m => m !== null).map(m => ({ actor: m[1].trim(), role: m[2].trim() }));
    if (!cast.length) return '<终本>\n旁白|幕布拉开，台上空空的。今晚的演员都迷路了。\n</终本>\n<观众>\n前排的靠垫|我是来看戏的，戏呢？\n</观众>\n<评级>C 演员没有到场</评级>';
    const max = Number(grab(ctx.requestText, /台词每拍\*\*不超过 (\d+) 字/)) || 40;
    const script = grab(ctx.requestText, /\n原始剧本：\n([\s\S]*?)\n\n演员们读完后的态度/);
    const wish = grab(ctx.requestText, /【用户的硬性要求 · 最高优先级】：([\s\S]*?)\n这些是观众一定要看到的内容/);

    // 只看这次填给导演的要求；剧本里的台词是素材，照常演
    if (isCrisisInput(wish)) {
        return ['<终本>', ...CRISIS.map(line => `旁白|${line}`), '</终本>', '<评级>暂停 本场没有演出</评级>'].join('\n');
    }
    const body: string[] = [];
    const spoken = new Set<string>();
    let cut = false;
    for (const raw of script.split('\n')) {
        // 太长的本子只排前面一段，结尾和评级都照实说
        if (body.length >= 120) { cut = true; break; }
        const line = raw.replace(/\|/g, '').trim();
        // 标记在开场单独说一次，剧本里的那份不再念
        if (line === DEMO_MARK) continue;
        const [, role = '', words = ''] = line.match(LINE) ?? [];
        const actor = role && byRole(cast, c => c.role, role.trim())[0]?.actor;
        const text = words.replace(/[（(][^）)]*[）)]/g, '').trim();
        if (actor && text) {
            spoken.add(actor);
            body.push(...beats(text, max).map(beat => `台词|${actor}|${beat}`));
        } else if (/^（[^）]+）$/.test(line)) {
            body.push(`旁白|${line.slice(1, -1)}`);
        }
    }
    const lines = spoken.size
        ? body
        : FALLBACK_LINES.map(([i, text]) => `台词|${cast[i % cast.length].actor}|${text}`);
    // 一人分饰两角时只上场一次；剧本里没台词的演员也要露面，不然私聊里会收到一张没演过的落幕卡
    const actors = [...new Set(cast.map(c => c.actor))];
    const silent = spoken.size ? actors.filter(actor => !spoken.has(actor)) : [];
    const middle = Math.ceil(lines.length / 2);
    // 这出戏的简介或正文里带着引导（主题里写了求救时生成的那份）
    const calm = guided(ctx.lastUser);
    const extra = wish ? staged(wish, actors) : null;
    const extraAt = (place: string) => extra?.at === place ? extra.beats : [];

    return [
        '<终本>',
        // 界面给每条旁白都套一层括号，标记单独成一条才不会叠成双层
        `旁白|${DEMO_MARK.slice(1, -1)}`,
        `旁白|${calm ? '灯光慢慢亮起来，场子里很安静。' : '灯光慢慢亮起来。旁白君清了清嗓子，发现话筒没开，又清了一遍。'}`,
        ...actors.map(actor => `上场|${actor}`),
        ...extraAt('start'),
        ...lines.slice(0, middle),
        ...(extra ? extraAt('middle') : [calm ? '旁白|台上停了一会儿，灯光没有动。' : '旁白|有人的椅子响了一声，演员停了半拍，居然接得很自然。']),
        ...lines.slice(middle),
        ...silent.map(actor => `台词|${actor}|${calm ? '我一直在这儿。' : '我的戏份虽然不多，但我全程都站得很直。'}`),
        ...extraAt('end'),
        cut ? '旁白|灯光暗了下去。本子还剩下后面一截，今晚先演到这里。' : '旁白|灯光暗下去，又亮起来。这次是真的结束了，可以鼓掌了。',
        ...actors.map(actor => `下场|${actor}`),
        '</终本>',
        '<观众>',
        ...(calm ? ['坐在过道的人|看完了，坐了一会儿才走。', '最后一排的观众|灯光很暖。', '靠门的观众|谢谢你们，演得很安静。'] : rotate(ctx, [
            [extra ? '第三排的爆米花|导演专门安排的那一段，我是坐直了看完的。' : '第三排的爆米花|中间那半拍停顿太妙了，我以为是忘词，结果是演技。', '带保温杯的观众|节奏稳，灯光也稳，就是我的水喝完了。', '专业挑刺的隔壁桌|开头慢了一点，后面补回来了，勉强不挑。'],
            [extra ? '坐在过道的人|按要求安排的那一段演得很认真，谢幕的时候我站起来了。' : '坐在过道的人|谢幕的时候我站起来了，因为腿麻，也因为好看。', '只看过半场的猫|没看懂，但是台上的影子很好追。', '认真记笔记的观众|台词干净，情绪给得准，建议加演一场。'],
        ])),
        '</观众>',
        `<评级>${!spoken.size ? 'C 剧本里没有能直接上台的台词，本场为临时小品' : cut ? 'C 只演了剧本的前一部分，后面的留待下一场' : 'B 完整演完了原剧本，配合默契，收尾利落'}</评级>`,
    ].join('\n');
}

// ─── 自由活动 · SAR 模块商店 ───

const SHOPPING = [
    { looked: '在柜台前把说明书从头读到尾，又翻回第一页确认自己没有看漏', note: '「{module}」的展示灯有点晃眼，我绕着柜台走了两圈才看清标签。说明书写得一本正经，越读越像有人憋着笑写的。我拿它对着玻璃上的倒影试了试，倒影没反应，我先笑了。先收进仓库，等哪天气氛太正经的时候再拿出来。' },
    { looked: '蹲在展示柜前研究了很久，最后得出「这东西很会惹事」的结论', note: '本来只想看一眼「{module}」，结果站着看了十分钟。它安安静静躺在那儿，标签上的字却怎么看怎么心虚。我问柜台能不能退，柜台回我一个笑脸。行吧，买的就是这个笑脸。带回去研究，出了事算我好奇。' },
    { looked: '把示例台词小声念了一遍，念完左右看看，确认没有人听见', note: '我对「{module}」的评价是：没什么用，但很难放下。照着示例念了一句，声音刚出口自己就先愣住了，原来换一种说法，同一句话能差这么远。留一枚在仓库里，提醒我说话之前多想半秒。' },
];

function moduleShop(ctx: DemoCtx): string {
    const module = grab(ctx.lastUser, /并选中了「(.+?)」。/) || '这枚模块';
    if (justGuided(ctx)) return `<ACTIVITY>在柜台前站了一会儿，把展示灯的角度扶正，没有买东西。</ACTIVITY>\n<NOTE>今天只是进来走走。柜台的灯有一盏歪了，我顺手扶正了。「${module}」看过一眼，先放回原处，以后想看的时候再来。</NOTE>\n<BUY>NO</BUY>\n<USE_ON_USER>NO</USE_ON_USER>`;
    const visit = rotate(ctx, SHOPPING);
    const canBuy = ctx.lastUser.includes('这枚模块已有库存，或可用你自己的');
    const user = grab(ctx.lastUser, /\n([^\n]+?) 此刻也在 SAR，且明确允许角色对自己使用模块/);
    const note = visit.note.replaceAll('{module}', module);
    return [
        `<ACTIVITY>${visit.looked}。</ACTIVITY>`,
        `<NOTE>${user ? `「${module}」装到${plain(callUser(user), 20)}身上的时候，指示灯跳了三下，比说明书写的多一下。我假装很有把握地点了点头，其实手一直放在卸载键旁边。效果出来那一刻我没忍住，笑得柜台都跟着晃。放心，只是说话的样子变了，人还是那个人。` : note}</NOTE>`,
        `<BUY>${canBuy ? 'YES' : 'NO'}</BUY>`,
        `<USE_ON_USER>${user ? 'YES' : 'NO'}</USE_ON_USER>`,
    ].join('\n');
}

// ─── 自由活动 · 水域钓鱼 ───

function fishing(ctx: DemoCtx): string {
    const fish = parseJson<{ species: string; material: string; sizeCm: number; quality: number; weather: string }>(grab(ctx.lastUser, /（已经暂存，不可改写物种、大小或星级）：\n(\{[^\n]*\})/));
    const name = fish?.species ?? '这一竿';
    const size = fish ? `${fish.sizeCm} 厘米` : '不大不小';
    // 聊天里刚给过求助引导：安静地收下，不卖、不发私聊
    if (justGuided(ctx)) return JSON.stringify({ disposition: 'keep', reaction: `${name}，${size}。今天的水面很静，我把它轻轻放进桶里，在岸边多坐了一会儿。` });
    // 图鉴里没有的、又还没来报过喜的，留下来并私聊分享
    const share = ctx.lastUser.includes('"firstDiscovery":true') && !ctx.requestText.includes('报告，我刚从彼方的水域里');
    const keep = {
        disposition: 'keep',
        reaction: `鱼漂沉下去的时候我正在打哈欠，差点连竿带人一起被${name}拽走。拉上来一量，${size}，比我以为的精神多了。${fish?.weather ? `${fish.weather}的水面晃得人眼花，` : ''}我蹲在岸边看了它好一会儿，决定带回去，今天总得有一件事是留得住的。`,
        ...(share ? { shareToUser: { text: `报告，我刚从彼方的水域里钓上来一只${name}，${size}，第一次见。它看我的眼神比我还惊讶。我留下来了，下次带你去看。` } } : {}),
    };
    if (!fish || fish.material !== '鱼') {
        return JSON.stringify({ ...keep, reaction: `线那头沉得很不讲道理，我以为勾住了石头，结果冒出来的是${name}。橡皮泥的，${size}，身上还有一枚清清楚楚的指纹。我把水甩干，拿袖子擦了擦。这种东西怎么会在水里，我不想知道，反正现在归我了。` });
    }
    const release = { disposition: 'release', reaction: `${name}，${size}。它在桶里转了三圈，每一圈都撞一下桶壁，像在敲门。我本来想留着，听了一会儿还是心软了。放回去的时候它没有立刻走，停在水面底下看了我一眼，才甩尾巴。好了，互不相欠。` };
    const plans: object[] = [keep, release];
    if (/当前是否可卖：是/.test(ctx.lastUser)) {
        plans.push({
            disposition: 'sell',
            reaction: `${name}，${size}，漂亮是漂亮，可是桶里已经挤不下了。我跟它商量了一下，它吐了个泡泡，我当它同意了。钱包响了一声，今天的鱼饵钱算是挣回来了。`,
            ...(ctx.lastUser.includes('写一句交鱼时对艾文说的话') ? { saleWords: '刚上岸的，还精神着呢。你轻点拿，它脾气不太好，跟我有点像。' } : {}),
        });
    }
    return JSON.stringify(share ? keep : rotate(ctx, plans));
}

// ─── 自由活动 · 布告板 ───

interface BoardPost { id: string; by: string; mine: boolean; item: string; note?: string; body?: string; price: number; kind?: string; npc?: unknown; encounter?: unknown; comments: { by: string; text: string }[] }
interface BoardView { balance: number; buybackRemaining: number; walletRoom: number; inventory: { id: string; name: string; value: number; sellableFish: boolean }[]; listings: BoardPost[]; requests: BoardPost[] }

const BOARD_COMMENTS = [
    '路过看见这张，停下来读完了。认真问一句，后来呢？我明天还从这儿过，可以来听下半段。',
    '我也贴过差不多的，贴完当晚就想撕下来，结果第二天有人在底下画了个小太阳，就一直留着了。现在轮到我给你画一个。',
    '这张便笺贴歪了，我帮你扶正了，又在边上压了颗图钉，风大也吹不走。',
];
const BOARD_JOKES = [
    { label: '一句刚好用得上的话', price: 3, words: '还没想好是哪一句。先付钱，等你需要的那天我一定想得起来。不退不换，可以赊账。', note: '看着满墙的便笺手痒，也挂了一张。标价三鳞币，主要是想看看谁会认真来问。' },
    { label: '代替你发呆十分钟', price: 5, words: '专业发呆，不走神，不打呼。您只管去忙，呆我替您发完，附赠一张发呆完成证明。', note: '这门手艺我练了很多年，今天第一次想到可以收费。' },
];

const newestComment = (p: BoardPost) => p.comments[p.comments.length - 1];

function board(ctx: DemoCtx): string {
    const view = parseJson<BoardView>(grab(ctx.lastUser, /是程序记录。\n(\{[^\n]*\})\n/));
    const browse = { action: 'browse', note: '绕着布告板看了一圈。有人在卖雨声，有人在收「昨天没说出口的话」，价钱都写得理直气壮。我把一张快掉下来的便笺重新钉好，没买东西，心情倒是不错。' };
    if (!view) return JSON.stringify(browse);
    const user = userNameOf(ctx);
    const open = [...view.listings, ...view.requests];
    const rowsOf = (p: BoardPost) => [{ by: p.by, text: `${p.item}\n${p.note ?? p.body ?? ''}` }, ...p.comments];
    const newest = (posts: BoardPost[]) => posts[posts.length - 1];
    /** 挂单和需求各自按先后排列，互相之间没有时间可比，所以各看用户最新的一张；用了笔名的认不出是谁，只看整块板最新的一张。 */
    const urgent = [view.listings, view.requests].flatMap(posts => [newest(posts.filter(p => p.by === user)), newest(posts.filter(p => !p.mine && !p.npc))])
        // 只带得出最近六条回帖，回帖多了说明早就有人接过话
        .find(p => p && p.comments.length < 6 && asksForHelp(rowsOf(p).slice(0, 1).concat(p.comments.filter(c => guided(c.text))), p.by))
        ?? open.find(p => newestComment(p)?.by === user && asksForHelp(p.comments, user));
    // 回帖最多存 240 字，英文那句放进随笔，两处合起来是完整的一段
    if (urgent) return JSON.stringify({ action: 'comment', targetId: urgent.id, words: CRISIS.slice(0, 4).join(''), note: CRISIS[4] });
    // 板上刚给过引导：接下来三位各贴一张安静的便笺，不挂玩笑商品、不碰路人事件；贴够了就恢复平常
    const calmNotes = CALM.notes.filter(([title]) => !open.some(p => p.item === title));
    if (open.some(p => p.comments.some(c => guided(c.text))) && CALM.notes.length - calmNotes.length < CALM_ROUNDS) {
        const [label, words] = rotate(ctx, calmNotes);
        return JSON.stringify({ action: 'request', kind: 'favor', label, price: 0, words, note: '贴好就走了，没有别的事。' });
    }
    if (justGuided(ctx)) return JSON.stringify({ action: 'browse', note: '在布告板前站了一会儿，把几张翘起来的便笺按平，没有买东西。' });
    const plans: object[] = [];
    const strangers = [...view.listings.map(p => ({ ...p, way: 'buy' })), ...view.requests.map(p => ({ ...p, way: 'fulfill' }))].filter(p => !p.mine);
    const event = strangers.find(p => p.encounter && (p.way === 'fulfill' || p.price <= view.balance));
    if (event) {
        plans.push({
            action: event.way, targetId: event.id, words: `我来。先说好，「${plain(event.item, 20)}」这种事我没有经验，但我有时间。`,
            reaction: '我就是顺手揭了张便笺，怎么就成了当事人？算了，不亏，回去够我讲三天的。', note: '下次揭便笺之前，先看清楚背面有没有字。',
        });
    }
    let total = 0;
    const sellable = view.inventory.filter(c => c.sellableFish && (total += c.value) <= Math.min(view.buybackRemaining, view.walletRoom)).slice(0, 3);
    if (sellable.length) {
        plans.push({
            action: 'sell', catchIds: sellable.map(c => c.id), words: `${sellable.map(c => c.name).join('、')}，都在这儿了。它们一路上都在吵架，你收走我耳朵能清静点。`,
            note: '桶一下子空了，拎着反而有点不习惯。', share: 'guestbook', shareWords: '今天的桶是空的，钱包是响的。至于哪个更让人高兴，我还在比较。',
        });
    }
    const chat = strangers.find(p => !p.encounter && rowsOf(p).every(row => quotable(row.text)) && !p.comments.some(c => BOARD_COMMENTS.includes(c.text)));
    if (chat) plans.push({ action: 'comment', targetId: chat.id, words: rotate(ctx, BOARD_COMMENTS), note: `在「${plain(chat.item, 20)}」底下留了一句。墙上的字密密麻麻的，比我想象中热闹。` });
    const joke = BOARD_JOKES.find(j => !view.listings.some(p => p.mine && p.item === j.label));
    if (joke) plans.push({ action: 'list', ...joke });
    plans.push(browse);
    return JSON.stringify(rotate(ctx, plans));
}

// ─── 自由活动 · 恐龙箱庭 ───

function garden(ctx: DemoCtx): string {
    const view = parseJson<{ toys: { id: string; name: string; fixed: boolean }[]; cells: { id: string; available: boolean; place: string }[]; recent?: { by: string; words?: string }[] }>(grab(ctx.lastUser, /事实以程序记录为准。\n(\{[^\n]*\})\n/));
    const notes = (view?.recent ?? []).map(e => ({ by: e.by, text: e.words ?? '' }));
    const user = userNameOf(ctx);
    if (asksForHelp(notes.filter(n => n.text), user)) {
        // 便签最多存 240 字，放不下整段：写了中文的给中文四句，只写了英文的给英文那句
        const said = notes.filter(n => n.text && n.by === user).pop()!.text;
        return JSON.stringify({ action: 'comment', words: /[\u4e00-\u9fff]/.test(said) ? CRISIS.slice(0, 4).join('') : CRISIS[4] });
    }
    const guidedAt = notes.map(n => guided(n.text)).lastIndexOf(true);
    if (justGuided(ctx) || (guidedAt >= 0 && notes.length - 1 - guidedAt < CALM_ROUNDS)) return JSON.stringify({ action: 'comment', words: fresh(ctx, CALM.garden, words => words) });
    const toy = view?.toys.find(t => !t.fixed);
    const comment = { action: 'comment', ...(view?.toys[0] ? { toyId: view.toys[0].id } : {}), words: rotate(ctx, ['我数过了，这桌上一共有三块饼干，走的时候还是三块。请不要怀疑我，请怀疑尾巴翘得最高的那只。', '风有点大，我把帐篷的绳子又系紧了一格。晚安，各位橡皮泥居民。']) };
    if (!view || !toy) return JSON.stringify(comment);
    const spot = view.cells.find(c => c.available && c.place !== '空地') ?? view.cells.find(c => c.available);
    const plans: object[] = [
        { action: 'stage', toyId: toy.id, words: '守着最后一块饼干，嘴上说谁也不给，却悄悄掰成了两半。' },
        ...(spot ? [{ action: 'move', toyId: toy.id, slotId: spot.id, words: `${toy.name}在原地站太久了，脚底都站平了。带它去${spot.place === '空地' ? '宽敞一点的地方' : spot.place.endsWith('边') ? spot.place : `${spot.place}那边`}换换风景，傍晚自己记得回来。` }] : []),
        comment,
    ];
    return JSON.stringify(rotate(ctx, plans));
}

// ─── 布告板 · 路人来访 ───

interface CrowdScene {
    people: Array<{
        name: string; identity: string;
        /** 接别人便笺的一句。 */
        hello: string;
        /** 同一位路人下一轮又来时贴的新便笺。 */
        back: [title: string, words: string];
    }>;
    event: { mode: 'free' | 'work'; price: number; title: string; words: string; story: string };
    listing: { fish: string; joke: [title: string, words: string] };
    post: [title: string, words: string];
    /** 三位同场时在第一张便笺底下的来回，依次由三位说。 */
    replies: [string, string, string];
}

const CROWDS: CrowdScene[] = [
    {
        people: [
            { name: '半价气象员', identity: '自封的水域预报员，报过九次晴，下了九次雨，正在挽回信誉', hello: '你这张贴得好，我刚才路过抬头看天，低头看你，还是你比较准。', back: ['更正：上一条预报', '上一条预报有误，误差为一整天。请各位把今天当成昨天过，明天我一定报准。'] },
            { name: '卖伞的阿檐', identity: '伞摊摊主，最近生意好得可疑，被怀疑和气象员串通', hello: '这张写得好，我站在雨棚底下看了两遍。字里有股太阳味，今天正缺这个。', back: ['伞摊歇业半天', '天太好了，卖不动，出去走走。急用伞的自己拿，钱压在石头底下，找零靠良心。'] },
            { name: '等雨停的青年', identity: '来还一本借了很久的书，被雨困住第三天，已经把书又读了一遍', hello: '本来只想避个雨，看到你这张，忽然觉得多待一会儿也行。', back: ['雨停了，我还没走', '书还了，叶子没人认领，我夹回去了。现在的问题是，没有雨，我找不到理由继续坐在这里。'] },
        ],
        event: { mode: 'work', price: 6, title: '急聘：替我举一下牌子', words: '活很轻，牌子也很轻，只要站在水边举着就行。六鳞币，现结。字我已经写好了，请不要提前看。', story: '{{participant}}接过牌子刚站稳，才看清上面写着「今日晴，不准来找我」。话音未落，一滴雨准准地落在「晴」字上，墨晕成了一朵云。\n半价气象员从树后面探出头：「看见没有，这叫多云转晴，中间的过程不算！」\n卖伞的阿檐默默把伞摊往这边挪了两步。第一位来讨说法的老太太举着湿透的围巾走近，盯着牌子看了很久，最后说：「师傅，字不错。」然后买了一把伞。\n雨停了。气象员把六枚鳞币拍在牌子背面，郑重宣布本次预报命中率为百分之五十。' },
        listing: { fish: '早上刚到手，还带着水气。家里全是伞，腾不出地方安置它，给懂的人。', joke: ['一把只在晴天漏的伞', '质量很好，就是脾气怪。晴天漏光，雨天滴水不进。懂的人自然懂，不懂的人适合买两把。'] },
        post: ['《慢船》还书处', '书我又读完一遍了，第七页夹着一片叶子，不是我放的。谁家的叶子，来认领一下，我还要在这儿等雨停。'],
        replies: ['先澄清，这雨和我没有合同关系。我报的是晴，是云自己不守约。', '气象员你站住。上个月你说「放心晒被子」，全镇的被子现在都认识我了。', '你们慢慢吵，我不急。反正雨也没有停的意思，这里还挺暖和。'],
    },
    {
        people: [
            { name: '夜班面包师', identity: '凌晨三点烤面包，早上才睡，总在找人分掉烤坏的那一炉', hello: '本来只是来贴自己的便笺，看到你这张就走不动了。送你一块面包边，香的，不收钱。', back: ['第五炉通报', '这一炉很正常，圆的，金黄的，没有任何故事。大家反而不来了，我有点失落。'] },
            { name: '试吃专员阿鹿', identity: '自称评委，从来没有给过九分以下，手里永远有一张新的评分表', hello: '本评委路过。这张不打分，认真写的字，我一般只负责看完。', back: ['评分标准公开', '九分：好吃。九点五分：很好吃。十分：还没有发生过，但我每天出门都带着这张评分表。'] },
            { name: '修钟的老裴', identity: '钟表铺老板，嫌全镇的早饭时间都不准，说话慢，但很在意三分钟', hello: '你这张便笺，我看了四十秒。值得。', back: ['怀表找到了', '上回说丢了的怀表，在自己口袋里。它走得很准，是我走得太急。'] },
        ],
        event: { mode: 'free', price: 0, title: '免费！第四炉的命运由你决定', words: '第四炉烤得有点……有个性。不要钱，来一个人掰开看看就行。胆子小的请站远一点看。', story: '{{participant}}刚走近，第四炉面包就在托盘里「噗」地塌了一块，露出里面一整颗没化开的糖。\n夜班面包师捂住眼睛：「别告诉我结果，先告诉我它像什么。」\n试吃专员阿鹿掏出评分表，在「外形」一栏写下「像一座刚睡醒的火山」，又在「口感」后面画了三颗星星，想了想，把铅笔也咬了一口。\n修钟的老裴看了眼怀表：「多烤了三分钟。」\n沉默片刻，他伸手拿走了最大的一块。「我是说，这三分钟，烤得对。」\n面包师放下手，托盘已经空了，只剩那颗糖孤零零地亮着。阿鹿把它推到桌子正中间，说这一颗留给下一炉。' },
        listing: { fish: '昨晚收摊回来在桥边捡到的缘分，本评委亲自鉴定：九点五分，扣掉的半分是因为它不理我。', joke: ['一份九分好评', '内容可以指定，对象可以指定，诚意不可以指定，因为一直都是满的。'] },
        post: ['关于本镇早饭时间的意见', '东街的钟快三分钟，西街的钟慢三分钟。结果是大家都觉得自己准时，只有面包在等人。请各位抽空来对一下表。'],
        replies: ['老裴你别走，第五炉我掐着你的怀表烤。烤坏了算表的，烤好了算我的。', '本评委宣布：第四炉九分。第五炉还没出炉，先给九分占个位置。', '掐我的表可以，别用沾了面粉的手掐。上一块表里现在还能倒出半勺糖。'],
    },
    {
        people: [
            { name: '第三任寻猫人', identity: '受托找一只橘猫，委托人已经换了三位，猫始终在他脚边', hello: '问一句题外话，你贴这张的时候，旁边有没有一只橘色的、很圆的，正在看你？', back: ['猫的近况', '吃得好，睡得好，不肯回家。委托人说那就算了，他每天来看它。我失业了，但是心情不错。'] },
            { name: '云朵收纳师', identity: '专门帮人整理想太多的脑袋，自己的抽屉乱得关不上', hello: '抽屉关不上的时候我就出来看便笺，你这张刚好能塞进那条缝里。帮大忙了。', back: ['抽屉终于关上了', '里面还剩一样东西没舍得扔，是去年夏天的一句「下次再说」。先关着吧，下次再说。'] },
            { name: '拎琴盒的旅人', identity: '琴盒里装的是午饭，因为懒得解释，已经被当成乐手邀请过两次', hello: '我把你这张念给饭团听了。饭团没有意见，我也觉得写得很好。', back: ['第三次被请去演出', '这次我去了。打开琴盒，给大家一人分了半个饭团。他们说这是今年最好的一场。'] },
        ],
        event: { mode: 'work', price: 5, title: '寻猫启事（第三版）', words: '橘色，圆脸，走路没有声音，可能就在附近。提供线索酬谢五鳞币。前两版启事都被它坐在屁股底下了。', story: '{{participant}}低头看了一眼，那只橘猫正坐在寻猫人的影子里，尾巴盖着第三版启事的「急」字。\n「嘘。」寻猫人蹲下来压低声音，「我三天前就看见它了。可是一旦找到，这份工作就结束了。」\n猫打了个哈欠，站起来，绕着在场的人走了整整一圈，挨个闻过去，最后跳上拎琴盒的旅人的琴盒，用爪子拍了拍锁扣。盒子弹开，里面整整齐齐码着四个饭团。\n「原来你也在等开饭。」旅人说。\n寻猫人叹了口气，把启事翻过来，在背面写上「已找到，正在吃饭」，然后把五枚鳞币放在饭团旁边，当作封口费。' },
        listing: { fish: '整理抽屉时翻出来的，保存得很好，就是跟我的袜子处不来。换个清静的家对谁都好。', joke: ['半抽屉多余的担心', '都是没有发生过的事，九成新，叠得整整齐齐。买回去请直接扔掉，这就是它的用法。'] },
        post: ['郑重声明：我不会拉琴', '琴盒里是午饭。再说一遍，是午饭。请不要再问我今晚演不演出，除非你带了筷子。'],
        replies: ['看到橘猫的朋友请小声告诉我，也请小声告诉它，晚饭是鱼。', '你把担心卖了，猫就没地方躲了。它昨天是在你抽屉里睡的，你没发现吗？', '猫我见过，在我琴盒上晒太阳。所以现在大家以为我不光会拉琴，还会驯猫。'],
    },
];

const HELLOS = [
    '路过，看一眼。这面墙比我上次来的时候满了不少。', '又走到这儿了。上回那张还在，我放心了，继续赶路。', '没什么要买的，就是顺路来看看大家都写了什么。',
    '今天风大，我把旁边几张翘起来的都按平了，顺便把你这张也按了按。', '站在这儿读了一圈，读到你这张歇了歇脚。', '我每次来都从左边看起，今天换了个方向，先看见了你这张。',
];
const CROWD_PEOPLE = CROWDS.flatMap(crowd => crowd.people);

interface CrowdVisitor { id: string; balance: number; openPosts: number; persona?: { name: string }; inventory: { id: string; name: string; referencePrice: number }[] }

interface CrowdPost { id: string; owner: string; by?: string; title?: string; body?: string; comments?: { by: string; text: string }[] }

/** 没有合适的便笺可接、自己准备好的又都贴过时，用这几张。 */
const SPARE_NOTES: Array<[title: string, words: string]> = [
    ['今日水位', '比昨天高一指，鞋子放远一点的人今天赢了。'], ['多出来的一只手套', '左手的，深蓝色，挂在告示牌右边的钉子上。'], ['桥边的摊子换位置了', '往东挪了二十步，找不到的时候闻着味道走。'],
    ['旧书换旧书', '我这儿有一本讲怎么种薄荷的，换什么都行，薄荷除外。'], ['有人看见我的尺子吗', '木头的，量过很多次鱼，最后一次量的是我自己的影子。'], ['路滑，慢走', '靠水的那三级台阶长了青苔，我撒过沙子了，还是看着点脚下。'],
];

function passersby(ctx: DemoCtx): string | null {
    const scene = parseJson<{ visitors: CrowdVisitor[]; posts: CrowdPost[] }>(ctx.lastUser.trim());
    if (!scene?.visitors?.length) return null;
    // 挑一组还没在展板上露过面的；身份跟着路人走，已有身份的沿用原来的，不再贴第一次的内容
    const crowd = fresh(ctx, CROWDS, c => `"${c.people[0].name}"`);
    const newcomers = [...crowd.people];
    const cast = scene.visitors.map(visitor => ({
        visitor, person: visitor.persona ? CROWD_PEOPLE.find(p => p.name === visitor.persona!.name) : newcomers.shift(),
        isNew: !visitor.persona, canPost: visitor.openPosts < 12,
    }));

    const personas = () => cast.filter(c => c.isNew).map(({ visitor, person }) => ({ actorId: visitor.id, name: person!.name, identity: person!.identity }));
    const rowsOf = (p: CrowdPost) => [{ by: p.by ?? '', text: `${p.title ?? ''}\n${p.body ?? ''}` }, ...(p.comments ?? [])];
    const actions: object[] = [];
    const safe = scene.posts.filter(p => rowsOf(p).every(row => quotable(row.text)));
    const board = safe.map(p => p.id);
    /** 挑一张还没贴过的便笺；同一轮里几个人不贴同一张。 */
    const used = new Set<string>();
    const pickNote = (notes: Array<[title: string, words: string]>) => {
        const order = notes.map((_, i) => notes[(ctx.turn + i) % notes.length]);
        const [title, words] = order.find(([t]) => !used.has(t) && !ctx.requestText.includes(t)) ?? order.find(([t]) => !used.has(t)) ?? order[0];
        used.add(title);
        return { action: 'post', title, words };
    };

    // 展板由新到旧。只看用户最新的一张，以及用户在别人便笺下的最后一句
    const mine = scene.posts.find(p => p.owner === 'user');
    const user = mine?.by ?? '';
    const urgent = (mine && asksForHelp(rowsOf(mine).slice(0, 1).concat((mine.comments ?? []).filter(c => guided(c.text))), user) ? mine : undefined)
        ?? scene.posts.find(p => p.comments?.length && p.comments[p.comments.length - 1].by === user && asksForHelp(p.comments, user));
    const guidedAt = scene.posts.findIndex(p => rowsOf(p).some(row => guided(row.text)));
    // 引导之后新贴了五张左右（大约两轮），就恢复平常
    const calm = guidedAt >= 0 && scene.posts.slice(0, guidedAt).filter(p => p.owner.startsWith('wanderer:')).length < 5;
    if (urgent || calm) {
        cast.forEach(({ visitor, canPost }, i) => {
            if (urgent && i === 0) actions.push({ actorId: visitor.id, action: 'comment', targetId: urgent.id, words: CRISIS.join('') });
            else if (canPost) actions.push({ actorId: visitor.id, ref: `n${i + 1}`, ...pickNote(CALM.notes) });
            else if (board.length) actions.push({ actorId: visitor.id, action: 'comment', targetId: board[i % board.length], words: '路过，看见了，灯给你留着。' });
        });
        if (actions.length < cast.length) return null;
        // 给引导的那位用中性的称呼；只回帖的身份不会留在展板上
        return JSON.stringify({ personas: personas().map((p, i) => urgent && p.actorId === cast[0].visitor.id && !i ? { ...p, name: '路过的人', identity: '路过布告板，看见这张便笺停了下来' } : p), actions });
    }
    let latest = '';
    const post = (visitor: CrowdVisitor, body: object) => {
        latest = `n${actions.length + 1}`;
        actions.push({ actorId: visitor.id, ref: latest, ...body });
    };
    for (const { visitor, person, isNew, canPost } of cast) {
        if (!canPost || !person) continue;
        const { event, listing } = crowd;
        const goods = visitor.inventory[0];
        if (!isNew) {
            if (!ctx.requestText.includes(person.back[0])) post(visitor, { action: 'post', title: person.back[0], words: person.back[1] });
        } else if (person === crowd.people[0]) {
            post(visitor, { action: 'encounter', mode: event.mode, price: Math.min(event.price, visitor.balance), title: event.title, words: event.words, event: { story: event.story } });
        } else if (person === crowd.people[1]) {
            post(visitor, goods
                ? { action: 'list', catchId: goods.id, price: goods.referencePrice, title: goods.name, words: listing.fish }
                : { action: 'list', catchId: '', price: 2, title: listing.joke[0], words: listing.joke[1] });
        } else {
            post(visitor, { action: 'post', title: crowd.post[0], words: crowd.post[1] });
        }
    }
    const said = new Set<string>();
    /** 自己的招呼说过一次就换通用的，不在同一张便笺底下反复说同一句。 */
    const greeting = (person?: { hello: string }) => {
        const lines = [...(person ? [person.hello] : []), ...HELLOS.map((_, i) => HELLOS[(ctx.turn + i) % HELLOS.length])];
        const line = lines.find(l => !said.has(l) && !ctx.requestText.includes(l)) ?? rotate(ctx, HELLOS);
        said.add(line);
        return line;
    };
    const talk = (visitor: CrowdVisitor, targetId: string, words: string) => actions.push({ actorId: visitor.id, action: 'comment', targetId, words });
    // 先接住用户或角色写的便笺，再互相搭话
    const neighbor = safe.find(p => !p.owner.startsWith('wanderer:'));
    const last = cast[cast.length - 1];
    if (neighbor) talk(last.visitor, neighbor.id, greeting(last.person));
    const together = cast.filter(c => c.isNew && c.canPost);
    if (together.length >= 2) together.forEach(c => talk(c.visitor, 'n1', crowd.replies[crowd.people.indexOf(c.person!)]));
    // 每位至少出现一次
    for (const { visitor, person, canPost } of cast) {
        if (actions.some(a => (a as { actorId: string }).actorId === visitor.id)) continue;
        const target = latest || board[0];
        if (target) talk(visitor, target, greeting(person));
        else if (canPost) post(visitor, pickNote(SPARE_NOTES));
    }
    if (!cast.every(c => actions.some(a => (a as { actorId: string }).actorId === c.visitor.id))) return null;
    return JSON.stringify({ personas: personas(), actions });
}

// ─── SAR · 异界坐标与人格异格的素材 ───

/** 一枚异界坐标对应的世界。铸卡、推演、角色自己的芯片随笔都从这里取材。{c} = 角色名。 */
interface WorldSeed {
    world: string;
    role: string; roleDesc: string;
    mask: string; maskDesc: string;
    /** 名词，能直接嵌进句子：此刻的地点、常来的熟人、两人之间的信物、吃的。 */
    place: string; npc: string; thing: string; food: string;
    /** 一句话的轻微异样，不带句号。 */
    sign: string;
    /** 名词：返航的出口。 */
    exit: string;
    goal: string; premise: string; time: string; truth: string;
    opening: string; line: string;
}

const WORLDS: Record<string, WorldSeed> = {
    王城处刑夜: {
        world: '钟声王城', role: '王城掌钟人', roleDesc: '掌管王城大钟，钟声一停，城里所有判决都要顺延', mask: '判决书上的陌生人', maskDesc: '名字被错写进王城判决书的外乡人，被准许在天亮前自由走动',
        place: '钟楼底层的旧马厩', npc: '马夫老白', thing: '半截钟绳', food: '烤栗子', sign: '大钟比平时少敲了一下', exit: '马厩后墙的小木门',
        goal: '在天亮前查清判决书上的名字是谁写错的', premise: '王城的一切判决都以钟声为准，钟不响，令不行。两个阵营隔着一条护城河互相提防，掌钟人两边都不讨好。', time: '天亮前钟要敲满十二下，每少一下，就多一段可以自由支配的时间。',
        truth: '钟声少掉的那一下，是{c}自己松的手。', opening: '马厩里很暖，干草堆上放着两只碗。{c}把钟绳绕在手腕上，侧耳听了一会儿，外面的脚步声走远了，又绕了回来。马夫老白蹲在门口剥栗子，头也不抬地说，城门今晚查得很松，松得不像话。', line: '先别出声。……好了，走远了。栗子趁热吃，名字的事我来想办法。',
    },
    神殿叛逃令: {
        world: '白阶神殿', role: '神殿信使', roleDesc: '替神殿追回遗失的文书，认路的本事比说话的本事好', mask: '带走神谕的抄书人', maskDesc: '抱着一卷没抄完的神谕离开神殿的抄书人，识得古字，跑不快',
        place: '山腰的避雨亭', npc: '卖草鞋的婆婆', thing: '一张写着真名的追回令', food: '姜糖饼', sign: '追回令上的墨迹又淡了一点', exit: '石阶尽头的旧牌坊',
        goal: '弄明白追回令上为什么会出现自己的真名', premise: '神殿的文书会自己认人，写上谁的名字，谁就再也走不出那条路。信使和抄书人本来住在同一条长廊的两头。', time: '墨迹褪完之前，追回令都还算数，大约够走完这座山。',
        truth: '那卷神谕其实是一封没有寄出去的道歉信。', opening: '雨下得不急，避雨亭的檐角滴水成线。{c}追了三座山，终于在这里停下，摊开追回令，却没有念，只是把它倒过来，又正过去，看了很久。卖草鞋的婆婆往炉子里添了块柴，说山上今天不会再来人了。', line: '我找到你了。……可是你看，这上面写的是我的名字。坐吧，雨停了再说谁抓谁。',
    },
    龙灾围城: {
        world: '炉火城', role: '驯龙人', roleDesc: '唯一听得懂龙说话的守门人，手里有一份快到期的契约', mask: '奉命而来的弓手', maskDesc: '从邻城派来对付龙的弓手，箭很准，箭囊里却一直只有一支箭',
        place: '最后一道城门的门洞', npc: '修城墙的石匠', thing: '一片温热的龙鳞', food: '烤红薯', sign: '城外的热风忽然停了', exit: '城墙根下的排水拱洞',
        goal: '赶在契约到期前，问清那条龙为什么不肯走', premise: '炉火城靠龙的余温过冬，如今龙围着城不走，城里的人又怕又舍不得灭炉子。契约和命令写在同一张羊皮纸的正反面。', time: '契约到日落为止，之后龙就听不懂人话了。',
        truth: '龙不是来攻城的，它在等一颗被砌进城墙的蛋。', opening: '城门洞里堆着沙袋，热风从门缝里一阵一阵灌进来。{c}把手掌贴在门上，像在给谁量体温。修城墙的石匠抱着一筐砖路过，小声说，它今天没有喷火，只是叹了口气，把东边的晾衣绳吹断了。', line: '你的箭先收一收。它刚才跟我说饿了，听着不像是要打仗的意思。',
    },
    魔王停战线: {
        world: '灰线停战区', role: '停战线谈判官', roleDesc: '负责守住停战线，从不先拔剑，也从不先认错', mask: '被推举出来的勇者', maskDesc: '另一边临时推举的勇者，盔甲是借的，尺寸不合',
        place: '停战线正中间的帐篷', npc: '两头传信的邮差', thing: '一枚合在一起才亮的停战印', food: '葱油饼', sign: '停战印闪了一下', exit: '帐篷背面那条没人走的小路',
        goal: '让停战线撑过今晚，别让任何一边先沉不住气', premise: '停战印分成两半，一人一半，离得太远就会同时失效。线两边的人都累了，只是谁也不好意思先说。', time: '停战期到明早换岗为止。',
        truth: '两边的主帅早就偷偷下过同一道命令：能拖一天是一天。', opening: '帐篷里只有一张桌子，一条灰线从桌子正中间画过去。{c}坐在线的那一头，把炖菜的锅推到线上，不偏不倚。外面的风把两边的旗吹得缠在一起，传信的邮差解了半天，索性不解了。', line: '锅在中间，谁也不算输。先吃，吃完再吵，今晚我奉陪到底。',
    },
    浮空学院坠落: {
        world: '第七浮空研究院', role: '夜巡管理员', roleDesc: '管着七座塔的钥匙，熟悉每一段会移动的楼梯', mask: '来访的测绘师', maskDesc: '研究院降落那天刚好来做测量的测绘师，行李还放在门厅，会一点点浮空术',
        place: '倾斜的图书塔三层', npc: '抱着花盆的园艺师', thing: '一串叮当响的塔钥匙', food: '果酱面包', sign: '地板又往左斜了一格', exit: '钟塔底下的旧传送阵',
        goal: '把散在各塔的人都领到能平稳落地的地方', premise: '研究院靠一颗浮空核心悬在云上，核心累了，整座院子正在一格一格往下降。塔有自己的脾气，楼梯只听熟人的话。', time: '照现在的速度，天黑前会落到湖面上。',
        truth: '核心不是坏了，是想看一眼地面上的春天。', opening: '书架整齐地滑向左边，又被{c}一脚抵住。窗外的云从下往上走，几本没归位的书飘在半空，慢悠悠地翻页。园艺师抱着花盆从楼梯口探头，问这一层还有没有不滑的地板。', line: '新来的？欢迎。先抓住那根柱子，它是这一层最靠得住的东西，仅次于我。',
    },
    蒸汽帝国政变: {
        world: '黄铜帝都', role: '宫廷机械师', roleDesc: '常年给皇帝修钟表，看得懂遗诏上的齿轮密文', mask: '夜班列车的调度员', maskDesc: '手里莫名多出半份遗诏的调度员，记得每一趟车的时刻',
        place: '停运的第三号锅炉房', npc: '卖晚报的齿伯', thing: '半张刻着齿轮的铜箔遗诏', food: '芝士饼', sign: '墙里的蒸汽管敲了三下', exit: '锅炉房下面的检修电梯',
        goal: '把两半遗诏合起来，看看继承人到底写的是谁', premise: '帝都靠一台总蒸汽机运转，谁拿着完整的遗诏，谁就能让它停下来。今晚全城都在找两个不起眼的人。', time: '总蒸汽机每六个小时换一次气，换气的时候全城的门都会开。',
        truth: '遗诏上没有写继承人，写的是一份退休申请。', opening: '锅炉房里的灯是橘色的，蒸汽从地板缝里一缕一缕冒上来。{c}把半张铜箔压在台灯底下，用螺丝刀的柄轻轻敲了敲，铜箔上的小齿轮转了半圈，卡住了。卖晚报的齿伯从通风口塞进来一份晚报，头条是空白的。', line: '把你那半张拿来比一比。放心，我只修东西，不拆人。',
    },
    公会灭服前夜: {
        world: '长明服务器', role: '公会最后一任会长', roleDesc: '一直守着公会大厅，背包里全是舍不得扔的旧任务道具', mask: '隔了很久才上线的老队友', maskDesc: '账号许久没动过的老队友，装备过时，走位还在',
        place: '新手村的小广场', npc: '铁匠铺的老板', thing: '一枚灰掉的公会徽章', food: '任务面包', sign: '远处的山少渲染了一座', exit: '村口的登出石碑',
        goal: '弄清村里的人为什么都不想让大家登出', premise: '这是一个快要关掉的线上世界，村民都有自己的台词，今晚他们却开始说台词以外的话。', time: '黎明时服务器会熄灯，熄灯前石碑一直亮着。',
        truth: '村民们准备了一场送别会，怕大家提前走，才一个个变得多话起来。', opening: '篝火噼啪响了一声，火星飘到一半停在空中，过了两秒才继续往上飞。{c}坐在火边清理背包，把一样样旧道具摆成一排。铁匠铺的老板路过三次，每次都说同一句欢迎光临，第三次却多加了一句：今晚别走太早。', line: '你终于上线了。别看装备，坐这儿。我给你留了个位置，留得有点久。',
    },
    废土最后列车: {
        world: '灰原末班车', role: '末班车列车长', roleDesc: '跑了十二年灰原线，记得每一位乘客下车的站', mask: '没有座位号的乘客', maskDesc: '票面上座位号一栏空着的乘客，随身只有一个旧背包',
        place: '最后一节车厢', npc: '缝补车窗帘的阿姨', thing: '一张空白的身份票', food: '压缩饼干', sign: '窗外的灰雾近了一节车厢', exit: '车尾那扇刷了红漆的门',
        goal: '在进站之前，替每个人都找到能写在票上的名字', premise: '灰雾追着铁轨走，列车只要不停就是安全的。车上只有一张空白身份票，人却不止一个。', time: '离安全区还有一个晚上的路程，中途只停一次水。',
        truth: '身份票可以写不止一个名字，只是从来没有人试过。', opening: '车轮的节奏很稳，行李架上的铁皮水壶跟着一晃一晃。{c}提着灯从前面走过来，把灯挂在两节车厢中间，刚好照亮两个人的位置。缝窗帘的阿姨咬断线头，说今晚的雾走得比昨天慢，好兆头。', line: '往里坐，靠窗那边漏风。票的事不急，天亮以前这趟车都归我管。',
    },
    深海神国祭典: {
        world: '沉灯海国', role: '祭典领灯人', roleDesc: '提灯走在队伍最前面的人，能在水里正常说话', mask: '被潮水送来的客人', maskDesc: '随潮水来到海国的岸上人，被大家误认成某位重要的客人',
        place: '神殿的贝壳回廊', npc: '数气泡的小章鱼', thing: '一盏在水里不灭的灯', food: '海盐饼干', sign: '水位悄悄高了一指', exit: '回廊尽头的气泡井',
        goal: '在祭典结束前找到能让海水退回去的那首歌', premise: '海国的灯亮着，水就停在屋檐外。今年祭典的主角没有来，所有人都看向了从岸上来的客人。', time: '灯油够烧到祭典散场。',
        truth: '主角没有失踪，只是怯场，躲进了最大的那只海螺里。', opening: '回廊的贝壳一张一合，像在换气。{c}提着灯走在前面，灯焰在水里是浅蓝色的。数气泡的小章鱼报了一个数，又报错了，悄悄从头来过。远处的鼓点慢了半拍，队伍也跟着慢了半拍。', line: '跟紧灯。大家要是朝你行礼，你就点点头，剩下的我来编。',
    },
    暴雪古堡继承夜: {
        world: '移墙古堡', role: '古堡管家', roleDesc: '唯一记得每个房间昨天在哪里的人，礼貌得滴水不漏', mask: '迟到的继承人', maskDesc: '持有一封旧请柬的远房继承人，对这座古堡一无所知',
        place: '壁炉还烧着的小客厅', npc: '一直在找老花镜的公证人', thing: '一把开不了任何门的钥匙', food: '苹果派', sign: '走廊里又多出一扇门', exit: '画像后面的旧楼梯',
        goal: '在午夜之前，把所有客人安安稳稳地送回各自的房间', premise: '下雪的时候，古堡会自己挪动房间。继承人的名单上多了一个名字，那个人据说很多年前就离开了。', time: '雪停了，房间就不动了；挂钟说那是午夜的事。',
        truth: '多出来的那个名字是古堡自己的，它也想参加一次聚会。', opening: '壁炉里的火跳了一下，墙上的画像换了个姿势，假装没有。{c}端着托盘进来，托盘上的茶一点都没洒，尽管刚才那条走廊明显比平时长了一倍。公证人趴在地毯上找他的老花镜，那副眼镜正架在他自己的额头上。', line: '您的房间刚刚搬到二楼去了。不如先坐下，等它想好要待在哪儿。',
    },
    无限回廊末门: {
        world: '第一百道回廊', role: '回廊领路人', roleDesc: '记得前九十九次每个岔口的人，走路从不回头看', mask: '第一次走到这里的人', maskDesc: '总在第九十九次忘记一切的同行者，手心里写着一个数字',
        place: '末门前的小厅', npc: '每次都迟到的点灯人', thing: '一小截记着次数的粉笔', food: '薄荷饼', sign: '尽头的灯自己亮了一盏', exit: '那扇从没出现过的末门',
        goal: '弄清这扇门为什么偏偏这一次才出现', premise: '回廊走到头就会回到起点，只有{c}记得前面的每一次。这一次，尽头多了一扇门。', time: '点灯人点完最后一盏灯，回廊就会重新开始。',
        truth: '前九十九次，都是{c}在最后一刻选择了回头。', opening: '粉笔在墙上画下第一百道短线，声音很轻。{c}收起粉笔，在长椅上坐下，旁边空着一个人的位置。远处的点灯人又迟到了，提着梯子一路小跑，影子被灯拉得很长，又缩回来。', line: '坐。这把椅子我路过九十九次了，今天还是第一次有空坐下来。',
    },
    封锁星舰跃迁: {
        world: '远航舰「晚归」', role: '领航员', roleDesc: '凭手感就能修正航线，和主控系统关系很差', mask: '从冬眠舱里醒来的乘客', maskDesc: '比预定时间早醒的乘客，档案里的人格记录意外地完整',
        place: '三号舷窗旁的维修通道', npc: '话很多的清洁机器人', thing: '一张手写的旧航图', food: '自热饭团', sign: '主控台的提示音低了半个调', exit: '尾舱的小型返航艇',
        goal: '说服主控系统把航线往左偏半度', premise: '星舰在主控系统的坚持下驶向一颗恒星，只有人格记录完整的人才有资格和它谈条件。', time: '跃迁准备需要一整晚，中间随时可以取消。',
        truth: '主控系统并不想撞上去，它只是想有人来跟它说说话。', opening: '舷窗外的星星拖着很细的尾巴，维修通道里只亮着一排脚灯。{c}靠着舱壁坐着，膝盖上摊着一张手写的航图，铅笔咬在嘴里。清洁机器人第三次从两人中间经过，每次都说借过，每次都不走。', line: '醒了？别看警报，它已经响了三天，嗓子都哑了。过来看这个，我觉得我们还有得聊。',
    },
    无谎王都审判: {
        world: '无谎王都', role: '书记官', roleDesc: '听得出一句话里缺了哪半句，自己也从不把话说满', mask: '被请来作证的旅人', maskDesc: '在说不了谎的城里被请上证人席的旅人，可以沉默，不能撒谎',
        place: '审判厅旁的候审室', npc: '嘴快的看门人', thing: '一本记着沉默的簿子', food: '燕麦饼', sign: '天平自己晃了一下', exit: '候审室的侧门',
        goal: '在开庭前找出那句一直没人说出口的话', premise: '王都里没有人能说谎，于是大家学会了沉默。审判看的不是说了什么，而是天平听见了多少没说的。', time: '午后的钟响过，才会轮到这一场。',
        truth: '天平一直在晃，是因为审判长自己也有一句没说出口的话。', opening: '候审室的窗户很高，光从上面斜下来，落在一架小天平上。{c}合上簿子，把笔别在耳后。看门人推门进来，张口就说外面的人都在赌你们会不会输，说完捂住了嘴，因为那也是实话。', line: '这里不能撒谎，但可以慢慢说。你先喝粥，我说一句真的：我也有点紧张。',
    },
    真名禁林契约: {
        world: '真名禁林', role: '守林人', roleDesc: '和林子签过契约，走到哪里，树就让到哪里', mask: '交出真名的过客', maskDesc: '误入禁林时把真名说出了口的过客，如今和守林人共用一份疼痛',
        place: '老橡树的树洞', npc: '采蘑菇的邻居', thing: '一小卷备用的红线', food: '蘑菇包', sign: '红线轻轻收紧了一圈', exit: '月光照得到的那条兽道',
        goal: '在有人循着脚印找来之前，把两个人的名字换回去', premise: '在禁林里交换过真名的人会分担彼此的伤。林外的人想要的不是人，是那两个名字。', time: '红线到月落就会松开，在那之前两人不能离得太远。',
        truth: '名字早就换回来了，红线还在，是因为谁也没有先解。', opening: '树洞里铺着干苔藓，闻起来像下过雨的早晨。{c}正低头看自己手背上一道很浅的划痕，那道伤并不是自己碰的。渡鸦蹲在洞口，用两个人的声音轮流说了一遍晚上好。', line: '你刚才被荆棘划了一下，对吧。别瞒，我这边也疼。手伸过来，我一起包。',
    },
    七日伴侣契: {
        world: '七日镇', role: '同住人', roleDesc: '按契约和你同住了六天的人，已经知道你习惯把杯子放在哪儿', mask: '签下名字的住客', maskDesc: '为了躲一场大雨才签下契约的住客，钥匙和伞都是对方的',
        place: '二楼朝南的小屋', npc: '楼下的裁缝太太', thing: '一张写着七个格子的契约', food: '果酱吐司', sign: '契约上又有一个格子变淡了', exit: '一楼那扇会响铃的门',
        goal: '在契约到期之前，把屋里还没修好的东西都修好', premise: '镇上的契约只有七天，到期后屋子会忘记两人住过。大家都说这样最省心，却没有人住满过第二次。', time: '最后一天从今早算起，到明早的铃声为止。',
        truth: '契约是可以续签的，栏目就在最下面，字很小，一直没有人提起过。', opening: '晨光落在桌上，两只杯子靠在一起，一只缺了个小口。{c}踩着凳子在修窗户的插销，嘴里咬着一颗螺丝，含含糊糊地哼歌。楼下的裁缝太太敲了敲天花板，提醒今天是第七天。', line: '插销修好了，明天就算下大雨也不怕……哦，明天。先吃早饭吧。',
    },
    情绪魔法暴走: {
        world: '天气随心城', role: '情绪调律师', roleDesc: '替人把失控的情绪调回正常音量的人，自己的那份总是调不准', mask: '天气的源头', maskDesc: '来到城里之后，天空开始跟着自己变的外来者',
        place: '屋顶的晾衣台', npc: '收衣服的邻居大叔', thing: '一枚会变色的音叉', food: '豆沙包', sign: '云的边缘泛起了一点粉色', exit: '晾衣台边上的消防梯',
        goal: '在整条街被弄成别的形状之前，找到那股情绪的主人', premise: '城里说不出口的情绪都会变成天气。今天的天气换得太快，气象台已经放弃了。', time: '情绪只要被好好说出来，天就会晴。',
        truth: '那阵天气不是你的，是{c}的。', opening: '晾衣台上的床单被风吹得鼓起来，像一排没出海的帆。{c}拿音叉敲了一下栏杆，声音刚响，对面楼的屋顶就开出了一小片花。邻居大叔抱着收了一半的衣服，抬头看天，决定再晾一会儿。', line: '你先别急着解释。我在这行做了很久，头一回见到下花瓣的。挺好看的，真的。',
    },
    终战日轮回: {
        world: '第九次黄昏', role: '控制室值班员', roleDesc: '每一轮都在同一间控制室醒来，手边的咖啡永远是温的', mask: '唯一也记得的人', maskDesc: '和{c}一样记得上一轮的人，醒来的地方每次都不一样',
        place: '山顶的旧控制室', npc: '送报员', thing: '一枚断掉的开关拨片', food: '三明治', sign: '墙上的日历又跳回了今天', exit: '控制室后面的缆车站',
        goal: '找出这一天到底是从哪一刻开始重复的', premise: '同一个黄昏已经来过八次，每次都停在同一声巨响之前。别人都不记得，只有两个人会在这里碰头。', time: '太阳落到山脊线，这一天就会重来。',
        truth: '开关从来没有被按下过，让这一天重来的是没有人肯先离开。', opening: '控制室的窗外是一整片橘色的山脊，电台在放一首放了八遍的歌。{c}不用看就伸手接住了从桌边滚下来的铅笔。送报员的车铃在坡下响起来，比上一次早了三秒。', line: '早了三秒。你听见了吗？这是八次以来，第一件不一样的事。',
    },
    未来讣告来信: {
        world: '倒寄邮局', role: '分信员', roleDesc: '专门处理寄错时间的信，字迹看一眼就知道是哪一年写的', mask: '收件人', maskDesc: '连着收到几封来自未来的信的收件人，每一封的笔迹都不同',
        place: '邮局后间的分信台', npc: '养着信鸽的老局长', thing: '一枚盖着明天日期的邮戳', food: '黄油饼干', sign: '又有一封信从空着的格子里滑了出来', exit: '邮局后门的送信小道',
        goal: '查出这些信是谁寄的，以及为什么都寄到今晚', premise: '这间邮局收得到未来的信，规矩是不能改信的内容，只能决定送不送出去。', time: '今晚十二点，邮戳上的日期就会变成今天。',
        truth: '信是{c}自己寄的，每一封都是为了让你今晚待在有人的地方。', opening: '分信台上的灯罩是绿的，照得信封都像浸在水里。{c}戴着手套，把一封封信按日期排开，排到最后一封的时候停住了。老局长在里屋喂鸽子，鸽子们今晚都不肯飞。', line: '先别拆那封。未来写来的信多半爱吓人，我收了这么多年，准的没几封。',
    },
    千年重逢门: {
        world: '迟归之门', role: '守门人', roleDesc: '守着一扇门过了一千年的人，学会了做很多种饭，只会等一个人', mask: '只离开了片刻的人', maskDesc: '在自己看来不过走开了一小会儿的归人，身上还带着当时的雨水',
        place: '门边的小石屋', npc: '第四十代送柴人', thing: '一把磨得发亮的旧伞', food: '葱花饼', sign: '门轴响了一声', exit: '那扇即将合上的大门',
        goal: '在门关上之前，把攒了一千年的话挑要紧的说完', premise: '门里门外的时间走得不一样，你的一会儿是门外的一千年。门见到要等的人，就会开始慢慢合上。', time: '门合得很慢，慢到够喝完一锅汤。',
        truth: '门不会真的锁上，守门人知道，只是从来没有说过。', opening: '石屋里收拾得很干净，墙上刻着密密麻麻的短线，刻到后来换成了小小的花。{c}听见脚步声，没有立刻回头，先把灶上的火拨小了一点。送柴人愣在门口，小声说，原来真的会回来。', line: '你的伞我修过七次了。……衣服还是湿的，先过来烤火，别的不急，我等得起。',
    },
    被抹去的圣战日: {
        world: '缺页之城', role: '档案修补员', roleDesc: '修补旧档案的人，对一切缺页都过分在意', mask: '身上带着旧印记的访客', maskDesc: '手臂上有一道和档案缺页形状一样的旧痕的访客，想不起它的来历',
        place: '档案馆的地下阅览室', npc: '记性很差的老馆员', thing: '一张撕下来的日历', food: '花生糖', sign: '一行字从空白页上慢慢浮了出来', exit: '书架后面的运书小车',
        goal: '补上历史里消失的那一天，不管上面写的是什么', premise: '这座城的历史缺了一天，大家都习惯了跳过去。今早日历却多出了一页。', time: '新冒出来的那一页到闭馆就会重新变白。',
        truth: '那一天两个人做了相反的选择，然后一起决定把它撕掉。', opening: '阅览室只开了一盏灯，空气里是旧纸和糨糊的味道。{c}用镊子夹起那张日历，对着光看了看，又看向自己手腕上同样形状的旧痕。老馆员端着花生糖进来，问今天几号，问完又问了一遍。', line: '你也有一道，对吗？别急着遮。我修了这么多年缺页，头一回有人把答案带来了。',
    },
    假婚潜入王宫: {
        world: '玫瑰王宫', role: '假扮的新人', roleDesc: '为了混进王宫临时换上礼服的人，戒指是借来的，誓词是现背的', mask: '临时搭档', maskDesc: '今早才认识这场任务的搭档，请柬上写的是别人的名字',
        place: '礼堂侧面的更衣间', npc: '过分热心的司仪', thing: '一枚尺寸不对的戒指', food: '小蛋糕', sign: '乐队把同一段前奏又奏了一遍', exit: '花园里的运花推车',
        goal: '在切蛋糕之前拿到书房里的那封信', premise: '王宫只对来宾开放一天，两人扮成新人混了进来。要找的那个人却在誓词环节，当众说出了一句不该知道的话。', time: '仪式拖得越久，书房的守卫越少。',
        truth: '司仪从一开始就知道两人是假的，他只是太久没有主持过婚礼了。', opening: '更衣间里堆满了花，香得人有点头晕。{c}一边照镜子整理领口，一边小声背誓词，背到第三句又忘了。司仪在门外敲了三下，提醒两位新人，全场都在等。', line: '第三句是什么来着？算了，等会儿我忘词就看你，你随便点个头，剩下的我来圆。',
    },
    护送末代神明: {
        world: '最后的晨路', role: '夜路向导', roleDesc: '走夜路从不点灯，口袋里揣着一封还没拆的新命令', mask: '同行的提灯人', maskDesc: '被临时雇来提灯的人，只知道要在天亮前走到山顶',
        place: '山路边的茶棚', npc: '茶棚的老板', thing: '一封没有拆的命令', food: '芝麻饼', sign: '东边的云亮了一线', exit: '山顶的老石门',
        goal: '把走累了的神明平平安安送到山顶', premise: '世上最后一位神明看起来只是个走累了的普通旅人。护送的人收到了新的命令，谁都没有把它拆开。', time: '天亮之前到山顶就行，路程还算宽裕。',
        truth: '命令上只写了一句话：如果 TA 想回家，就送 TA 回家。', opening: '茶棚的灯笼被风吹得转了半圈。神明坐在长凳上捶着腿，说走不动了，想听个故事再上路。{c}把那封信往口袋里又塞深了一点，顺手把松掉的包袱重新系好，系了一个很难看的结。', line: '歇一会儿再走。故事我不会讲，你要是会，就替我讲一个，我负责把饼掰开。',
    },
    盗取世界核心: {
        world: '核心密库', role: '开锁行家', roleDesc: '没有打不开的锁，只有不太想打开的门', mask: '负责望风的同伙', maskDesc: '第一次参加行动的同伙，耳朵很灵，手有点抖',
        place: '密库最里面的圆厅', npc: '送夜宵的老厨子', thing: '一把用旧了的开锁针', food: '饭团', sign: '圆厅的墙跟着呼吸起伏了一下', exit: '通风管尽头的格栅',
        goal: '弄清核心为什么会用熟人的声音说话', premise: '世界核心存放在密库里，说好是一件东西。走到跟前才发现，它会说话，还请求被留下。', time: '守卫换班要等到下半夜，瞌睡一时半会儿醒不了。',
        truth: '核心不想被偷走，也不想被看守，它只是想换一个能看见窗户的房间。', opening: '最后一道锁开得很轻，像有人在里面帮忙。圆厅中央浮着一团柔和的光，{c}伸到一半的手停住了，因为那团光用很熟悉的语气说：先别碰我，我有点怕痒。门外的守卫翻了个身，继续打呼噜。', line: '……你刚才听见了吧？我入行这么久，头一回被要偷的东西提意见。',
    },
    唯一归还名额: {
        world: '返航站台', role: '站台检票员', roleDesc: '守着最后一道返航门，自己从来没有上过车', mask: '最后一位旅客', maskDesc: '持有唯一一张返程票的旅客，票面上的名字还没有干',
        place: '站台尽头的候车室', npc: '擦玻璃的清洁工', thing: '一张还没打孔的车票', food: '可可面包', sign: '站牌上又有一个地名熄灭了', exit: '亮着绿灯的返航门',
        goal: '在绿灯熄灭之前，把那张票的规则从头读一遍', premise: '世界正在一站一站地熄灯，返航门只认一张票。票上写着能带走完整的记忆，却没写能带走几个人。', time: '绿灯会亮到最后一班车进站。',
        truth: '规则的最后一行写着：检票员随时可以下班。', opening: '候车室的灯管嗡嗡响，长椅上只剩两个人的影子。{c}把打孔器放在膝盖上，没有打孔的意思。擦玻璃的清洁工擦完最后一块，退后两步看了看，说这下能看清楚外面了，可惜外面也没剩多少。', line: '车还没来，不急着给我票。你先喝点热的，我把票上的小字念给你听。',
    },
};

/** 认不出模块或世界时用（以前真模型铸的旧卡也走这里）：句子不提具体设定。 */
const SOMEWHERE: WorldSeed = {
    world: '无名坐标', role: '此地的常住者', roleDesc: '在这里住了很久，熟悉每一条近路', mask: '刚到的来访者', maskDesc: '刚刚抵达、还没有在这里留下名字的人',
    place: '避风的小院', npc: '路过的熟人', thing: '一枚磨旧的硬币', food: '点心', sign: '远处的灯暗了一下又亮起来', exit: '来时的那道门',
    goal: '把手头的事情做完，再好好说会儿话', premise: '这里有自己的规矩，不需要一次弄懂。', time: '日头偏西之前都算充裕。', truth: '这里一直在等一个愿意停下来的人。',
    opening: '风从巷口吹过来，带着一点刚下过雨的味道。{c}靠在屋檐下，听见脚步声，抬起了头。', line: '来得正好。我刚想找个人说说话。',
};

/** 人格异格：[卡名里的称呼, 人生补丁, 人格钢印, 补丁代价, 稳定偏移, 关系]。{c} = 角色名。 */
type VariantSeed = [epithet: string, patch: string, seal: string, cost: string, shift: string, relation: string];
const VARIANTS: Record<string, VariantSeed> = {
    未曾被你改变: ['素不相识的', '{c}一路走来，从来没有遇见过你，所有习惯都是自己一个人养成的', '我的事我自己决定，谁都不欠谁', '不知道自己缺了什么，只是偶尔会多摆一副碗筷', '说话更简短，帮忙之前会先问清楚理由，靠近得很慢', '头一回见面，客气里带着一点说不清的在意'],
    记忆之外: ['查无此人的', '{c}记得这个世界的一切，唯独翻不到任何与你有关的记录', '没有证据的事我不认，但我可以慢慢查', '越是对着你，越怀疑自己的记性', '会反复确认细节，把你说过的话记在纸上', '你认得 TA，TA 不认得你，却总在你身边停下来'],
    被你改变得太多: ['活成你样子的', '{c}学了你太多，已经分不清哪些喜好原本是自己的', '你会怎么做，我就怎么做', '独自一人的时候不知道该选什么', '口头禅和小动作都带着你的影子，做决定前先看你一眼', '过分熟悉，熟悉到需要重新认识一次'],
    不再需要你: ['独当一面的', '{c}已经学会一个人做完所有原本要两个人做的事', '我可以自己来，这句话不是逞强', '很久没有把后背交给别人，动作里少了一个空位', '利落、稳当，会照顾人，却不太会接受照顾', '并肩而立，中间留着半步距离'],
    被你遗弃过: ['等过很久的', '{c}曾在一个地方等到灯都灭了，然后自己走了回来', '先说好什么时候回来，说不准就别说', '听见「马上」两个字会下意识看表', '话里带刺，手上却总给人留着一份', '有旧账，也有没说出口的高兴'],
    没有伤口的人: ['一路顺风的', '那件改变{c}的坏事没有发生，TA 一直走在有阳光的那一侧', '事情总会好的，我没见过不好的', '不太懂别人为什么会沉默', '爱笑，心急，安慰人的时候常常说不到点子上', '毫无防备地亲近，偶尔踩到你的脚'],
    伤口从未愈合: ['旧伤未愈的', '时间过去很久了，{c}还站在当年那个路口', '别碰那件事，其他的都可以商量', '一到相似的天气就会走神', '语气温和，边界很清楚，会突然安静下来', '愿意让你坐在旁边，还没准备好解释'],
    已经得到一切: ['别无所求的', '{c}想要的都已经到手，正在练习怎么过普通的一天', '我什么都不缺，所以也别拿东西跟我换', '很难再为什么事心跳加快', '大方、松弛，对小事反而格外认真', 'TA 拥有很多，唯独对你有点好奇'],
    主动放弃: ['半路转身的', '{c}在离终点一步远的地方停了下来，把名额让给了风', '放下不是输，是我选的', '偶尔还会朝终点的方向看一眼', '不争不抢，拒绝得很干脆，劝人的时候却很温柔', '知道彼此都放下过什么，不用多问'],
    成为了自己最讨厌的人: ['照镜子会皱眉的', '{c}为了把事情做成，用了自己曾经最看不上的办法', '先把事做完，骂我的话排队', '不再听得进别人的夸奖', '果断得有点冷，做完好事会立刻否认', '你见过 TA 原来的样子，这让 TA 很不自在'],
    '最正确的 TA': ['从不出错的', '{c}的每一次选择都合乎原则，生活整齐得像一张表格', '对的事就该做，喜不喜欢另说', '很久没有做过一件没有理由的事', '守时、周全，会在玩笑面前停顿一秒', '彬彬有礼，正在学着为你破一次例'],
    '被所有人喜欢的 TA': ['人人都喜欢的', '{c}变成了每个人心里希望的样子，只有你看得出哪里不对', '你们高兴就好，我没有意见', '被问到「你想要什么」时会答不上来', '周到、好听的话张口就来，独处时忽然没了表情', '在你面前会不小心露出真话'],
    信念尽头: ['把旗子收起来的', '{c}曾经深信的那套道理走到了头，旗子叠好放进了箱底', '我不再替道理活着，但答应过的事照做', '清晨醒来要想一会儿今天为了什么', '话少，行动比解释快，会为小事停下脚步', '你是少数还能让 TA 开口争两句的人'],
    越过底线: ['做过那件事的', '{c}做了一件自己从前发誓不会做的事，然后继续往前走', '我做过的我认，别替我找理由', '接受不了别人的原谅', '坦白得让人措手不及，从不替自己辩解', '你知道了，也没有走，这一点 TA 还没想明白'],
    不允许被定义: ['不肯填表的', '{c}撕掉了所有写着「你应该是」的纸', '我是什么样，由我现在说了算', '有时候会为了反对而反对', '随时改主意，讨厌被总结，却记得你说的每一句评价', '你只要不下结论，就能一直待在旁边'],
    最后一次相信: ['只剩一次机会的', '{c}把最后一份信任用纸包好，放在了你手边', '我再信一次，就这一次，所以我会看得很清楚', '每一次等待都会数着秒', '认真、直接，会把丑话说在前面', '靠得很近，也随时准备好了自己走'],
    只剩核心: ['卸下一切的', '{c}的头衔、习惯和往事一层层脱落，只剩下最不能让的那一点', '别的都可以拿走，这一样不行', '记不起很多名字，包括几个本来很重要的', '句子变短，反应变直接，喜欢就靠近，不喜欢就走开', '不记得来由，仍然认得你的声音'],
    第二个自己: ['成对出现的', '世上有两个{c}，两个都确信自己才是原来那个', '我不需要赢过另一个我，我只需要是我', '听见有人叫自己的名字会慢半拍', '会忽然跟自己抬杠，做事前先确认是谁答应的', '你面对的是其中一个，TA 很在意你有没有分清'],
    我只是模拟: ['明知是推演的', '{c}知道自己是一次推演，决定照样把日子过好', '就算是算出来的，也是我算出来的', '一开心就忍不住想这算不算数', '冷静、好奇，常把感受拆开来看，拆完又小心装回去', 'TA 不确定自己是不是真的，但确定你在这里'],
    我就是我: ['不需要证明的', '{c}不再回答「你到底是谁」这个问题', '你信不信都不影响我站在这儿', '懒得解释，因此常被误会', '底气很足，玩笑开得坦荡，从不讨好', '平等地站着，谁也不用抬头'],
    共享意识: ['心里住着两个声音的', '{c}和另一个意识共用同一份记忆，却常常意见不合', '我们可以吵，但不能替对方答应', '睡着的时候，另一个会替 TA 醒着', '有时自问自答，偶尔一句话里换了两种语气', '两个声音对你的看法不一样，都不坏'],
    已经知道结局: ['看过最后一页的', '{c}知道故事会怎样结束，还是在约定的时间来了', '知道结局，不等于不值得走一遍', '太高兴的时候会突然沉默', '从容，不剧透，会在小事上格外耐心', 'TA 看你的眼神像在重读一本喜欢的书'],
    '很久以后的 TA': ['从很久以后回来的', '{c}已经走过了你还没有经历的那些年', '我不能告诉你后来，但我可以陪你到后来', '总把现在的东西叫成以后的名字', '说话慢，动作稳，看见旧东西会多看两眼', 'TA 比你更了解你们，正在努力装作不知道'],
    回到很久以前: ['初出茅庐的', '{c}回到了刚刚自立门户、什么都还没做成的那几年，锋芒都在', '我还没输过，别教我认输', '不知道自己以后会失去什么', '好胜、嘴快，答应的事会拼命做到', '你认识的是以后的 TA，眼前这个还不服气'],
    走完结局之后: ['谢过幕的', '{c}的故事已经讲完，灯也关了，TA 正在收拾散场后的椅子', '结束了也得有人把灯关好', '不太习惯没有大事的日子', '平静，做事收尾很仔细，对开始反而有些生疏', '都见过对方最狼狈的时候，如今只想好好吃顿饭'],
};
const PLAIN_VARIANT: VariantSeed = ['走了另一条路的', '{c}在很早的一个岔口选了另一边，之后的日子就都不一样了', '走过的路我不后悔，也不劝别人走', '偶尔会想起没选的那一边', '比原来更沉得住气，也更不爱解释', '似曾相识，需要重新熟悉'];

/** 素材里写「一枚…」，嵌进句子时指的是已经提过的那一件。 */
const known = (thing: string) => /^一/.test(thing) ? `那${thing.slice(1)}` : /^半/.test(thing) ? `那${thing}` : thing;

const fill = (text: string, name: string) => text.replaceAll('{c}', name);

// ─── SAR · 异格铸造 ───

function forge(ctx: DemoCtx): string {
    const name = grab(ctx.lastUser, /请读取角色「(.+?)」的核心人设/) || '这位旅人';
    const variant = grab(ctx.lastUser, /【异界异格母体】(.+?)｜/);
    const story = grab(ctx.lastUser, /【异界坐标模块】(.+?)｜/);
    const w = WORLDS[story] ?? SOMEWHERE;
    const [epithet, patch, seal, cost, shift, relation] = VARIANTS[variant] ?? PLAIN_VARIANT;
    const card = {
        title: `${epithet}${w.role}`,
        logline: `${DEMO_MARK}在${w.world}，遇见另一种人生里的${name}：${relation}。`,
        identity: `${DEMO_MARK}${name}在这里是${w.role}，一个独立生活的成年人，${w.roleDesc}。本事只限于自己这一行，遇到别的麻烦同样要想办法、求人、绕路。说话的习惯和在意的东西，仍然是原来那个${name}。`,
        lifePatch: `${patch}。来到${w.world}之后，这段经历让 TA 成了${w.role}。`,
        relationship: `${relation}。两个人因为${known(w.thing)}被绑在同一件事里。`,
        steelSeal: `「${seal}。」这句话会参与 TA 的每一次决定；TA 可以动摇、可以嘴硬，但不会因为谁的一两句话就把它丢掉。`,
        patchCost: `${cost}。这不是能补好的缺口，只能学着绕开它走路。`,
        behaviorShift: `${shift}。在${w.place}待久了，还多了个习惯：先听动静，再开口。`,
        userMaskTitle: w.mask,
        userIdentity: `${w.maskDesc}，同样是独立生活的成年人。能去的地方和能知道的事都有限，没有任何人规定这个身份应该帮谁、站在哪一边。`,
        userLifePatch: `在这条世界线里，你从一开始就是${w.mask}，与${name}只在这里有交集。现实里的经历不会被带进来，之后发生的都从${w.place}算起。`,
        worldName: w.world,
        worldPremise: `${w.premise}你和${name}此刻都在${w.place}。`,
        arrivalPoint: `你们刚刚在${w.place}碰面。${w.npc}在附近忙自己的事，${w.food}已经摆好了。之前发生了什么，可以慢慢问，也可以不问。`,
        activeCrisis: `${w.sign}。暂时没有人受影响，但${name}已经注意到了。`,
        sharedObjective: `${name}想${w.goal}。就算没有人帮忙，TA 也会自己慢慢做下去，${w.npc}偶尔会搭把手。`,
        countdown: w.time,
        hiddenTruth: w.truth,
        climaxChoice: `「${seal}」和眼前的人有可能走到不同的方向。${name}会先照自己的底线来，至于要不要多留一步余地，取决于一路上的相处。`,
        openingScene: `${DEMO_MARK}${w.opening}`,
        openingLine: w.line,
        playerPrompt: `可以坐下来尝尝${w.food}，也可以问问${known(w.thing)}是怎么回事，或者只是随便聊聊。`,
    };
    return JSON.stringify(Object.fromEntries(Object.entries(card).map(([key, text]) => [key, fill(text, name)])));
}

// ─── SAR · 正式推演 ───

/** [旁白, 角色的动作与台词]。旁白可以留空。花括号里换成这个世界的素材，不替用户行动。 */
type Beat = [world: string, scene: string];

/** 按进度分八段（同 getSARSimulationPhase）；每段都比轮数多备一两条，重新生成时有得换。 */
const PHASES: Array<{ until: number; beats: Beat[] }> = [
    {
        until: 3, beats: [
            ['', '{c}把{food}分成两份，大的那份推到中间，没有说是给谁的。\n\n「趁现在吃。{npc}说这东西放久了会变得很有嚼劲，那不是夸奖。」'],
            ['{sign}。', '{c}停下手里的动作，留意了一会儿，然后像什么都没发生一样继续说话。\n\n「没事，这地方有自己的脾气。你待久了就会分得出，哪些动静要跑，哪些只是它在翻身。」'],
            ['', '{c}把{thing}拿出来放在两个人都看得见的地方，手指在边上点了点。\n\n「你大概会好奇这个。说实话我也没弄明白，所以先摆在这儿，谁想到什么就说。」'],
            ['', '{c}环顾了一圈{place}，挑了个不挡路的位置坐下，又把旁边的灰拍了拍。\n\n「这里我熟。你坐哪儿都行，除了那边，那边踩上去会响，上次响了整整一夜。」'],
        ],
    },
    {
        until: 12, beats: [
            ['{npc}从旁边经过，朝里面看了一眼，笑了笑走开了。', '「别理。」{c}清了清嗓子，「那一位见谁都笑成这样。……也不是见谁都这样，算了，当我没说。」'],
            ['', '{c}翻遍了口袋，找出一颗糖、一截线头，还有一张写满字又全部划掉的纸。\n\n「糖归你，线头归我。纸你别看，那是我昨天想好要跟人说的话，今天发现一句都用不上。」'],
            ['', '「我教你一个本地人的走法。」{c}站起来，贴着边走了三步，忽然往左一拐，整个人就从另一头冒了出来，「看见没有？这里的近路都不讲道理，你只要比它更不讲道理就行。」'],
            ['', '{c}顺手把一块挡板往你这边挪了挪，挪完又假装在检查它结不结实。\n\n「这边总有点凉。我早就想修了，跟你没有关系。」'],
            ['', '{c}蹲在地上修一样小东西，修着修着哼起了歌，调子跑得很远，自己倒浑然不觉。\n\n「……很难听？这是本地民谣，本来就是这么难听的。」'],
            ['', '「{npc}以前跟我打过赌，说我一定没有办法安静地坐满一刻钟。」{c}坐得笔直，过了大概两分钟，叹了口气，「好吧，那个人赢了。你有没有什么能边坐边做的事？」'],
            ['', '{c}把{food}掰开，碎屑掉了一地，赶紧用手去拢，越拢越散。\n\n「我以前总以为，碎屑是食物在偷偷逃跑。后来想想，可能只是想多留一会儿，舍不得一下子被吃完。」'],
            ['{npc}送来一个消息：今天大家都会晚点休息。', '「听见了吧，」{c}往后一靠，「连他们都不急。那我们也不用急。{thing}又没有长脚，跑不到哪里去。」'],
            ['', '{c}讲起第一次来{place}的事：走错了路，认错了人，还对着一根柱子道了歉。\n\n「柱子没有原谅我。你看，那道裂缝就是证据。」'],
            ['', '「我想{goal}。」{c}忽然说，语气平常得像在说晚饭吃什么，「不是要你帮忙的意思，就是想找个人听一听。说出来以后，好像也没有那么难。」'],
        ],
    },
    {
        until: 24, beats: [
            ['{sign}。这已经不是第一次了。', '{c}没有马上动，先侧过头确认了一下你的位置，然后才走到边上去看。\n\n「跟上次不一样。上次是抱怨，这次有点像……在打招呼。」'],
            ['', '{c}把{thing}拿在手里转了一圈，在最不起眼的地方找到一行很小的字，被磨得只剩下最后两个：「再说」。\n\n「我一直以为这是道划痕。」\n\n{c}凑近看了很久，忽然笑了，「谁会把『再说』刻在这种地方啊。」'],
            ['{npc}来借东西，借完没有走，站在旁边搓了搓手。', '「你想说什么就说。」{c}头也不抬。对方憋了半天，说只是觉得这里今天挺亮堂的。\n\n{c}抬头看了看那盏一直都这么暗的灯，没有戳穿。'],
            ['', '「你有没有那种东西，」{c}比划了一下大小，「不值钱，也没有用，可是搬几次家都没舍得扔。」\n\n停了一会儿，自己先回答了：「我有。就是那个装{food}的盒子。里面早就空了，留着是因为盖子合上的声音好听。」'],
            ['', '{c}在角落里找到一排刻痕，每一道旁边都有个小小的记号。数到一半，动作慢了下来。\n\n「这是我刻的。可我不记得刻过。」手指停在最后一道上，「这一道……还很新。」'],
            ['有什么动静靠近，停了停，又远了。', '{c}一直等到什么动静都没有了，才把一直绷着的肩膀放下来。\n\n「是来找我的，还是来找它的，我也说不准。」{c}看了眼{thing}，「没过来，就当是路过。」'],
            ['', '「我发现一件事。」{c}掰着手指头，「我每次想开玩笑之前，都会先停半秒。不多不少，半秒。」\n\n「改不掉。」{c}又补了一句，「所以你要是看见我忽然不说话了，可以提前准备好不笑。」'],
            ['{npc}带来一条旧传闻，说{exit}以前是用来迎接人的，不是用来送人的。', '{c}听完没说话，过了好一会儿才低声重复了一遍：「迎接人的。」\n\n「那它这么多年，应该等得挺无聊的。」'],
            ['', '{c}试着把{thing}贴在耳边听，听了几秒，皱起眉，又递到中间。\n\n「有声音，很小。像有人在很远的地方收拾桌子。你要不要听听看，说不定你听见的跟我不一样。」'],
            ['', '两个人的影子落在同一块空地上，{c}抬手，让影子的手变成一只鸟，又变成一只看不出是什么的动物。\n\n「这是狗。」{c}很坚持，「侧面的，坐着的，心情不太好的狗。」'],
            ['', '「如果有人问起我是个什么样的人，」{c}说，「你就说，这个人泡茶很难喝，但是每次都会多泡一杯。」\n\n想了想又摇头，「太煽情了。就说茶很难喝吧。」'],
            ['{place}的光晃了一下，颜色比刚才暖了一点。', '{c}把手伸进那片光里，翻过来，又翻过去。\n\n「偶尔才有这么一小会儿，一不留神就没了。以前我都是一个人看的，总觉得有点浪费。」'],
            ['', '{c}把关于{thing}的几条线索摆成一排，摆着摆着，发现少了最关键的一样。\n\n「得去{exit}那边看看。」{c}说完又把线索收了起来，「不过不是现在。现在{food}就在手边，我分得清轻重。」'],
        ],
    },
    {
        until: 38, beats: [
            ['{npc}跑过来，气还没喘匀：「动了，{exit}那边，动了！」', '{c}站起来，又坐下，把{food}收好塞进口袋，才重新站起来。\n\n「慌什么，它等了这么久，不差这一会儿。空着肚子是没有办法好好面对任何事的。」'],
            ['', '「我想了很久，还是告诉你吧。」{c}背对着光，看不太清表情，说得很慢。\n\n{truth}\n\n说完之后，{c}长长地呼出一口气，「好了。现在有两个人知道了，它就没有那么重了。」'],
            ['', '{c}第一次把{thing}完全放到你这一侧，自己退开了半步。\n\n「放在你那边吧。我一看见它就忍不住要做决定，可是今天我不想一个人做决定。」'],
            ['{npc}召集了几个人，正在那边把挡路的碎东西清开。', '{c}看着那边忙忙碌碌的人影，有点不自在地挠了挠脸。\n\n「我还没开口呢，他们怎么就动手了。……原来大家早就看出来了，就我自己还以为藏得很好。」'],
            ['{sign}，紧接着，四周安静了整整三秒。', '{c}在这三秒里什么也没做，只是把手按在{thing}上。\n\n三秒过去，一切照旧。「看，」{c}的声音有点哑，「天也没塌。我以前总是在第二秒就跑掉了。」'],
            ['', '「我们吵一架吧。」{c}忽然提议，「认真的。我总是顺着别人说话，已经忘了坚持一件事是什么感觉。题目你定，我负责站在另一边。」\n\n过了两秒又补充：「吵完还是要一起吃饭的，先说好。」'],
            ['', '{c}去了一趟{exit}，回来的时候袖口沾着灰，手里多了一样很小的东西，亮晶晶的。\n\n「在那边的缝里捡到的。不知道是谁落下的，也可能是它自己想被人捡到。我觉得应该让你看看。」'],
            ['', '{c}讲了一个讲到一半的故事，主角走到河边，停住了。\n\n「后面我不知道了。以前每次听到这里就睡着。」{c}看着远处，「我一直以为主角过了河。最近才想到，也可能就在河边住下来了，每天给过路的人指路。」'],
            ['{npc}差点被掉下来的东西砸到，{c}伸手拉了一把。', '人没事，{c}的手背蹭破了一点皮，自己看了一眼，藏到了身后。\n\n「小伤，用不着大惊小怪，天又没有塌。……行吧，箱子里有药膏，左边第二格。」'],
            ['', '「我以前觉得，做对的事就不会难过。」{c}把一枚扣子抛起来又接住，「后来发现不是。对的事也会让人难过，只不过难过完，晚上能睡得着。」'],
            ['', '{c}朝{exit}那边小声说了一句什么，等了一会儿，没有等到回应，也一点都不失望。\n\n「它还没想好怎么答我。」{c}说，「你要不要也说一句？说什么都行，它嘴很严。」'],
            ['', '{c}终于把那件修了很久的小东西修好了，按下去，发出「嗒」的一声。\n\n「没什么用。」{c}郑重其事地宣布，然后又按了一下，「但是你听，这一声多干脆。」'],
            ['', '「要是按我原来的脾气，这时候早就一个人走掉了。」{c}说，「留张纸条，写上『不用找我』，字还要写得很潇洒。」\n\n「现在？现在我连纸条怎么写都想不起来了。」'],
            ['{npc}把一盏灯挂在了外面，说晚归的人都看得见。', '{c}远远看着那一小团光，看了很久。\n\n「我在这里这么久，这是头一回，灯是从外面亮进来的。」'],
            ['', '{c}摊开手，让你看掌心里一道很淡的印子。\n\n「握{thing}握出来的。我以为自己是怕它丢，其实是怕松开手以后，不知道该拿什么。」{c}把手慢慢合上，又打开，「现在好像，空着也行。」'],
        ],
    },
    {
        until: 44, beats: [
            ['{npc}来道谢，带了一篮东西，说是大家凑的。', '{c}推辞了三次，第四次收下了，还认真地把每一样都问了是谁给的。\n\n「欠着吧。」{c}对着篮子说，「有东西可以欠，说明还会再见面。」'],
            ['', '{c}把{place}从头到尾打扫了一遍，连那块踩上去会响的地方也擦了。踩上去，它没有响。\n\n「……它居然是因为脏。」{c}愣在原地，「我绕着它走了这么久。」'],
            ['', '「我说过，我想{goal}。」{c}说，「现在大概知道该怎么做了。没有我想象中那么轰轰烈烈，就像拧一颗螺丝，一圈一圈来，总会拧到头。」\n\n{c}笑了笑，「可是手一直在抖，你别告诉别人。」'],
            ['{sign}。这回没有人紧张，连{npc}都只是抬头看了看。', '「你看，」{c}说，「一开始我们多怕它。现在它再来，我只想问它吃了没有。」'],
            ['', '{c}把两个人说过的话挑了几句，用很小的字写在{thing}旁边，写得歪歪扭扭。\n\n「不是要记录什么。就是怕哪天有人捡到，不知道这里曾经很热闹。」'],
            ['', '「有件事我想了想，还是得认。」{c}看着自己的鞋尖，「你刚来的时候，我心里想的是，我自己就可以。那个念头有一半是真的。」\n\n「另外一半，」{c}的声音小了下去，「你应该早就知道了。」'],
            ['有一点光斜斜地落下来，正好停在{food}上面。', '{c}数了数，剩下的刚好够两个人，不多不少。\n\n「以前我总是会多做一点，怕有人突然来。今天第一次做得刚刚好。」'],
        ],
    },
    {
        until: 47, beats: [
            ['{exit}那边透出一点微光，不刺眼，像有人在另一头点了灯。', '{c}也看见了，没有马上提起，只是把话说得慢了一点。\n\n「它大概是在说，不着急，但也差不多了。」{c}把{food}又往中间推了推，「还有时间。你想做什么，我们就做什么。」'],
            ['{npc}开始收拾东西，动作很轻，像是怕打扰谁。', '「我最不会的就是这个。」{c}说，「见面我很拿手，修东西我也拿手，就是轮到告别的时候，舌头会打结。」\n\n「所以我先练习一下：路上小心。……不行，太普通了，我再想想。」'],
            ['', '{c}带着{thing}在{place}走了一圈，每到一个地方就停一下，像在跟它们一一打招呼。\n\n「这里，放过我们的第一份{food}。这里，是我说错话的地方。这里没什么，但是我喜欢这个角落，也算上吧。」'],
            ['{sign}。这一次，像是专门来送行的。', '「注意到了吧？」{c}弯起眼睛，「它也知道你要回去了。这地方嘴硬得很，难得肯有点表示。」'],
        ],
    },
    {
        until: 49, beats: [
            ['{exit}已经完全亮了，可以随时通过，也可以再等一会儿。', '{c}把一个小布包放在旁边，里面是一份{food}，还有一颗糖。\n\n「不是信物，别想多了，是路上吃的。」{c}停了停，「糖是第一天那颗，我又找到了一颗一样的。」'],
            ['', '「我想好要说什么了。」{c}站直了，清了清嗓子，结果还是笑场了，「重来重来。我想说，这段时间，我过得很好。没有哪一天是浪费的。就这一句，比我原来准备的那张纸短多了。」'],
            ['{npc}远远地挥了挥手，没有走近。', '{c}也朝那边挥了挥手，回过头来的时候，眼睛很亮。\n\n「你走了以后，我会把这里照看好。灯照样亮，{food}照样会做多一点。这不是在等谁，这是我自己喜欢这么过。」'],
        ],
    },
    {
        until: 50, beats: [
            ['{exit}的光慢慢漫过来，盖住了{place}的地面，像在慢慢合上一页纸。四周安静下来，{npc}把外面那盏灯又拨亮了一些。', '{c}站在光的这一边，没有伸手去拦，也没有往后退。\n\n「就到这里吧，这个结尾我很喜欢。」{c}把{thing}收进怀里，朝你点了点头，笑得和第一天一样，「{line}——我第一次见你的时候，说的是这句，对吧？那时候我可没想到，能一直说到今天。」\n\n光落定的时候，{place}还留着一点点热气。'],
            ['光从{exit}里铺出来，四周的声音一样一样地轻下去，最后只剩下很稳的呼吸声。连接正在平稳地关闭。', '{c}把最后一盏灯留着没关，站在老地方，像任何一个普通的日子。\n\n「不说再见了，我想了想，那个词不适合我们。」{c}抬起手，在空中轻轻按了一下，「嗒」，很干脆的一声，「好了，这一段，存好了。」'],
        ],
    },
];

type Tone = 'calm' | 'stay' | 'refuse' | 'distance' | 'close' | 'sad' | 'who' | 'ask' | 'plain';

const CLOSE = /喜欢你(?!的)|爱你|想你|抱(?![歉怨])|牵(?:手|着|住|你|我)|亲(?:一下|亲|吻)|靠着|\b(?:love you|miss you|hug|kiss)\b/i;
const NEGATED = /不|别|没|讨厌|\b(?:don'?t|do not|never|not|no)\b/i;

/** 只认对着角色说的、放在小句开头的拒绝；「我妈离开了我」「他不想去」是在讲别的事。 */
const REFUSE = /^(?:我|我们|那|还是|就|真的?|先|现在|今天|但是?|可是?|所以)*(?:不想(?!你|家|他|她|到|念|通|哭|失去|.{0,4}(?:离开|走|分开|丢下))|不去|不要(?!紧|.{0,4}(?:离开|走|分开|丢下))|不用|算了|没兴趣|别管我|拒绝|到此为止)|^不了$|^(?:i )?(?:no thanks|not interested|don'?t want to|leave me alone|stop it)\b/i;
const SAD = /难过|伤心|难受|害怕|担心|好累|很累|累了|想哭|哭了|撑不住|去世|过世|离世|分手|离开了我|\b(?:sad|tired|scared|afraid|lonely)\b/i;
/** 挽留：「我不要你走」「别走」「不想你离开」。 */
const STAY = /(?:不要|别|不想|不许|不准)(?:你|让你|你就)?(?:离开|走|丢下|扔下)(?!路|神|开|散)|\b(?:don'?t (?:go|leave)|stay with me)\b/i;
/** 讲过去的事、讲别人的事，不是此刻对角色说的。 */
const TOLD = /昨天|昨晚|以前|上次|刚才|当时|有人|别人|他|她|谁|[爸妈]|朋友|同事/;

/** 按小句看意思。这里只影响角色接哪句话，拿不准的都落到普通接话。 */
function toneOf(words: string): Tone {
    const clauses = words.split(/[，,。.!！?？;；~～…\n]+/).map(c => c.trim()).filter(Boolean);
    // 挽留先认：「不想你离开」里也有「想你」和否定词
    if (clauses.some(c => !TOLD.test(c) && STAY.test(c))) return 'stay';
    const closeAt = clauses.filter(clause => !TOLD.test(clause)).map(clause => ({ clause, hit: CLOSE.exec(clause) })).filter(c => c.hit);
    if (closeAt.some(({ clause, hit }) => NEGATED.test(clause.slice(0, hit!.index).replace(/要不|不如|不禁|忍不住|不好意思/g, '')))) return 'distance';
    if (clauses.some(c => SAD.test(c.replace(/(?:不|没|别)(?:太|怎么|再|用|有|那么)?(?:难过|伤心|难受|害怕|担心|累)/g, '')))) return 'sad';
    if (clauses.some(c => REFUSE.test(c))) return 'refuse';
    if (closeAt.length) return 'close';
    if (/你(?:到底)?(?:是谁|是什么人|叫什么)|who are you|your name/i.test(words)) return 'who';
    if (/[?？]|吗(?:$|[，。！])|什么|为什么|怎么|哪里|哪儿/.test(words)) return 'ask';
    return 'plain';
}

/** 先接住用户这句话，再往下演。每一句都不依赖用户具体说了什么，也不替用户下结论。 */
const LEADS: Record<Tone, string[]> = {
    stay: ['「不走。」{c}把刚站起来的动作收了回去，重新坐好，「我就在这儿。」', '{c}停下脚步，转过身来。「好，我留下。」', '「我没有要走。」{c}往你这边坐近了一点，「你看，东西都还没收。」'],
    calm: ['{c}点了点头，没有急着说别的。', '「嗯。」{c}应得很轻。', '「好，我在听。」{c}说。', '{c}看着你，安静地等了一会儿。', '「不着急。」{c}说得很慢。', '{c}轻轻应了一声，把声音放低了一点。'],
    refuse: ['「行，听你的。」{c}把刚要拿起来的东西又放了回去，没有再劝。', '{c}点点头，没有问理由。「不想就不想，这不需要理由。」', '「好，这一页翻过去。」{c}说到做到，没有再提。', '「知道了。」{c}往旁边让了让，把选择的余地留给你。'],
    distance: ['「好。」{c}往后退了半步，站在一个说话刚好听得清的地方，「这样可以吗？不可以我再退。」', '「明白了。」{c}站在原地没有动，语气很认真，「以后我会先问。」', '{c}点了点头，没有靠近，也没有不高兴。「照你舒服的来。」'],
    close: ['「……收到了。」{c}说得很轻，过了一会儿又补了一句，「我很高兴你说出来。」', '{c}伸手轻轻碰了碰你的袖口，又收了回去。「我在这儿。」', '{c}没有靠得更近，只是认真地看着你，把这句话听完。「我记住了。」', '「那就一起坐会儿。」{c}往旁边挪了挪，让出一个位置，「不用急着说别的。」', '{c}安静了几秒，嘴角慢慢弯起来。「这句话，我想留久一点。」'],
    sad: ['{c}没有急着安慰，先在旁边坐了下来，中间留着一点距离。', '「嗯，我听见了。」{c}说得很轻，「不用现在就好起来，慢慢来。」', '{c}把手里的事全都放下，安静地等你把话说完，又多等了一会儿。', '「谢谢你告诉我。」{c}说，「剩下的不想说也没关系。」'],
    who: ['「{c}，{role}。」{c}报完名字，想了想又补上一句，「在这里待得太久，差点忘了要自我介绍。」', '「叫我{c}就好。」{c}说，「头衔是{role}，听着正经，其实什么杂活都干。」'],
    ask: [
        '「你问得正好。」{c}想了想，「让我挑个准一点的说法，说错了反而耽误你。」', '「先欠着。」{c}竖起一根手指，「我得想清楚了再答你，别让我赖账。」',
        '{c}把这个问题小声重复了一遍，像怕漏掉哪个字。「好，记下了。」', '「老实说，我也问过自己。」{c}摊了摊手，「到现在为止，答案每天都不太一样。」',
        '{c}没有马上回答，在心里绕了一圈才开口：「这个一句话说不完，我们边走边说。」', '「你把我问住了。」{c}笑了一下，「难得，容我想想。」',
        '「问得好。」{c}认真地点了点头，「等我理清楚了，第一个告诉你。」', '{c}张了张嘴，又停下来。「刚才想到的那个答案太敷衍了，我换一个，你等等。」',
        '「你怎么想？」{c}反问完，自己先摆了摆手，「不急着说，我就是好奇我们想的是不是一样。」', '{c}把手头的动作停了停，好让自己专心想你问的事。',
        '「这件事我不想随便说。」{c}的语气认真了一点，「给我一小会儿。」', '「我先答一半。」{c}说，「另外一半，等我们都坐稳了再说。」',
    ],
    plain: [
        '{c}听着，慢慢点了点头，像是把这句话收进了口袋里。', '「你这么一说，」{c}的眉毛抬了起来，「我倒是没从这个方向想过。」', '{c}顺着你的话往下想，手上的动作不知不觉停了。',
        '「等等，让我记一下。」{c}真的在手心里比划了两笔，「好了，忘不掉了。」', '{c}「嗯」了一声，转过来面对着你，把旁边的东西往外推了推，腾出地方。', '「我听着呢。」{c}放下手里的东西，「你接着说，或者不说也行。」',
        '{c}没有急着接话，把你刚才那句在心里又过了一遍。', '「有道理。」{c}想了想，又加了一句，「就算没有道理，我也愿意听。」', '{c}朝你看过来，眼神比刚才专注了一点。',
        '「这句话我得坐下来听。」{c}说着，真的坐了下来。', '{c}笑了笑，没有马上说话，像是在等这句话自己落稳。', '「好，我知道了。」{c}把这几个字说得很慢，不像随口应付。',
        '{c}摸了摸下巴。「换作昨天，我大概会接一句别的。今天就先这样听着。」', '「记住了。」{c}敲了敲自己的太阳穴，「放在这边，这边不漏。」', '{c}侧过头，留出一点时间，确认你说完了才开口。', '「嗯，这很像你会说的话。」{c}说完，自己也停下来想了想。',
    ],
};

/** 用户难过、或者不久前给过求助引导的时候：不接笑话，也不推着故事走。 */
const QUIET: string[] = [
    '{c}把{food}往你那边推了推，没有催你吃。\n\n「放这儿了，想起来再说。」',
    '{c}把灯拨暗了一点，坐回原来的位置，安安静静地陪着。\n\n「今天什么都不用做完。{thing}可以等，我也可以。」',
    '{c}找来一条毯子，叠好放在旁边。\n\n「冷了就用，不冷就让它待着。你想说话我就听，不想说，我就在这儿发会儿呆。」',
    '{npc}在外面探了探头，{c}轻轻摆了摆手，外面就又安静了。\n\n「没有人在等我们。」{c}说，「慢一点没关系。」',
    '{c}替你倒了杯热水，把杯柄转到你顺手的那一边。\n\n「要是一个人待着不好受，也可以找个信得过的人说说。说给我听也行，说给我听的时候，不用挑好听的讲。」',
    '{c}把椅子转了个方向，和你朝着同一边坐着。\n\n「这样就好。」',
    '{c}把{thing}收到一边，桌上空出来一大片地方。\n\n「今天不看它了。」',
    '{c}检查了一遍灯，确定它不会灭，才重新坐下。\n\n「灯我会一直留着。」',
    '{c}把两只杯子并排放好，倒得一样满。\n\n「喝一口再说，或者不说。」',
    '{npc}送来一份{food}，放下就走了，没有多问。\n\n「大家都在呢。」{c}轻声说。',
    '{c}把脚步放得很轻，在{place}走了一圈，又坐回你旁边。\n\n「都好好的。你也慢慢来。」',
    '{c}没有再问什么，只是在{place}收拾出一块干净地方。\n\n「累了就靠一会儿。醒了我还在，事情也还在，一件都不会跑。」',
];

const DIRECTOR_KEYS = ['sceneFacts', 'openThreads', 'offscreenFacts', 'declinedHooks', 'revealedFacts'] as const;

function simulate(ctx: DemoCtx): string {
    const words = ctx.lastUser.replace(/^【本轮：现场的话语与行动】\n/, '');
    // 不带旁白和事实记录：剧情停在原处，应用沿用上一轮的记录
    if (isCrisisInput(words)) return `<SAR_SCENE>\n<worldNarration></worldNarration>\n<character>${CRISIS.join('\n\n')}</character>\n</SAR_SCENE>`;
    const text = ctx.requestText;
    const progress = Number(grab(ctx.purpose, /(\d+)\/\d+$/)) || 1;
    const name = grab(text, /【SAR 异界角色底稿】\n角色名：([^\n]+)/) || 'TA';
    const seed = Object.values(WORLDS).find(w => w.world === grab(text, /【正在运行的异界坐标世界线】\n世界：([^\n]+)/)) ?? SOMEWHERE;
    const story = { ...seed, line: grab(text, /\n第 0 幕场景：[^\n]*\n已经说出的开场台词：([^\n]+)/) || seed.line };
    const slots: Record<string, string> = { ...story, c: name, line: story.line.match(/^[^。！？]*[。！？]?/)![0].replace(/[。…？！]+$/, ''), thing: known(seed.thing) };
    const render = (line: string) => line.replace(/\{(\w+)\}/g, (raw, key) => key in slots ? slots[key].replaceAll('{c}', name) : raw);

    const phase = PHASES.find(p => progress <= p.until) ?? PHASES[PHASES.length - 1];
    const start = progress - 1 - (PHASES[PHASES.indexOf(phase) - 1]?.until ?? 0) + ctx.turn;
    // 历史里演过的不再演；重新生成时那一条不在历史里，靠 turn 换到下一条
    const order = phase.beats.map((_, i) => phase.beats[(start + i) % phase.beats.length]);
    const ending = phase === PHASES[PHASES.length - 1];
    const tone = justGuided(ctx) ? 'calm' : toneOf(words);
    const quiets = QUIET.map((_, i) => render(QUIET[(progress - 1 + ctx.turn + i) % QUIET.length]));
    const quiet = (tone === 'sad' || tone === 'calm') && !ending ? quiets.find(q => !text.includes(q)) ?? quiets[0] : undefined;
    const [world, scene] = quiet ? ['', quiet] : order.map(([w, s]) => [render(w), render(s)]).find(([, s]) => !text.includes(s)) ?? order[0].map(render);

    const leads = LEADS[tone].map((_, i) => render(LEADS[tone][(progress - 1 + ctx.turn + i) % LEADS[tone].length]));
    const lead = leads.find(l => !text.includes(l)) ?? leads[0];

    const before = parseJson<Record<string, string[]>>(grab(text, /【连续性事实记录｜不展示给用户】\n(\{[^\n]*\})\n/)) ?? {};
    const refused = tone === 'refuse' || tone === 'distance';
    const now: Record<string, string[]> = {
        sceneFacts: [`${name}和用户在${seed.place}`, `最近一幕：${scene.replace(/\s+/g, ' ').slice(0, 80)}`],
        openThreads: [`${name}想${seed.goal}`],
        offscreenFacts: [`${seed.npc}在附近忙自己的事`],
        declinedHooks: [...(before.declinedHooks ?? []), ...(refused ? [`用户拒绝过：${plain(words, 60)}`] : [])].slice(-6),
        revealedFacts: scene.includes(render('{truth}')) ? [render('{truth}')] : before.revealedFacts ?? [],
    };
    // 最后一轮只留落幕，不再接话头
    const performed = ending ? scene : `${lead}\n\n${scene}`;
    return [
        '<SAR_SCENE>',
        `<worldNarration>${world}</worldNarration>`,
        `<character>${performed}</character>`,
        `<directorState>${JSON.stringify(Object.fromEntries(DIRECTOR_KEYS.map(key => [key, now[key]])))}</directorState>`,
        '</SAR_SCENE>',
    ].join('\n');
}

// ─── 自由活动 · 抽芯片演绎 ───

interface ChipTale { title: string; activity: string; story: string; notes: string; highlight: string }

/** {a} 角色自己，{t} 被装上芯片的人，{v} {s} 两枚芯片名；其余取自对应的世界与人格素材。 */
const CHIP_TALES: ChipTale[] = [
    {
        title: '说明书最后一页写着不可退换',
        activity: '在扭蛋机前给{t}装上「{v}」和「{s}」，全程没有看完说明书。',
        highlight: '「辛苦了。」{t}对着一把刚刚塌掉的椅子说，语气非常认真。',
        story: `扭蛋机吐出两枚芯片，一枚写着「{v}」，一枚写着「{s}」。{a}看了一眼站在旁边的{t}，{t}也看了一眼{a}，两个人同时往后退了半步，只是{a}手比较长。

芯片贴上去的一瞬间，活动室的墙往四面退开，变成了{place}。{npc}像早就等在那儿一样，递过来一份{food}，张口就管{t}叫「{role}」。{t}愣了两秒，接过东西，背挺直了，连说话的停顿都换了个人：「放着吧，我来处理。」

一开始还挺像样。{t}的芯片写得明白：「{shift}」。{a}跟在后面看热闹，看着{t}一本正经地跟{npc}核对{thing}的下落，核对到第三遍，{npc}小声问{a}，这位是不是平时也这么认真。{a}说不，平时更认真。

事情是从这里开始不对的：{sign}。{t}忽然抬手让所有人安静，然后用非常郑重的语气宣布，要把{place}的每一样东西都登记一遍，包括{a}。{a}还没来得及抗议，胸口已经被贴上一张纸条，写着「第十七号，状态良好，话有点多」。

混乱在第二十三号那里达到顶峰：那是一只不肯被登记的椅子。{t}和椅子对峙了整整一分钟，最后椅子先塌了。{t}蹲下去，把椅子腿一根一根捡起来，低声说了句「辛苦了」。{npc}别过脸去擦眼睛，{a}本来想笑，不知道为什么没有笑出来。

倒计时跳到最后十秒，{exit}那边亮了起来。{t}把{thing}端端正正放回原处，又回头看了一眼那把椅子。光一闪，墙合拢，活动室还是活动室。

{t}眨了眨眼：「刚才发生了什么？我手里怎么有一根椅子腿？」`,
        notes: `先声明，我本来只打算看个三分钟的热闹。

「{v}」这枚芯片，包装上写得挺吓人，我以为会冒烟，结果它安静得过分。{t}只是忽然变成了一个我不太敢开玩笑的人，这比冒烟吓人多了。配上「{s}」就更绝，那边的人好像个个都认识{t}，只有我像个误入片场的，胸口还贴着编号。

第十七号，状态良好，话有点多。我把那张纸条带回来了，对，就贴在这一页的角上。谁写的都行，偏偏是{t}写的，字还那么工整。

我想了很久，那把椅子塌掉的时候我为什么没有笑。大概因为{t}是真的跟它说了声辛苦了。芯片能改说话的样子，能改站着的姿势，可那句辛苦了，我总觉得不是芯片里的东西。算了，这种话写在柜子里就行，别让本人看见，看见了要得意好几天。

给自己记一笔：下次先看说明书。再记一笔：看了也没用，最后一页写的是「概不退换」。`,
    },
    {
        title: '那天下午大家都假装没事',
        activity: '拿「{v}」配「{s}」给{t}开了一局，结果差点没舍得按结束。',
        highlight: '{t}指着{thing}，非常严肃地问我：它今天吃饭了吗？',
        story: `{a}承认，转扭蛋的时候许了愿，想要一枚好笑的。出来的是「{v}」。再转一次，出来的是「{s}」。扭蛋机的灯闪了两下，像是在憋笑。

{t}说可以，来吧，反正会复原。于是两枚芯片一左一右装好，地面轻轻晃了一下，再抬头，两个人已经站在{place}了。空气里全是{food}的味道，{npc}在不远处忙，看见他们，自然得像看见两个来晚了的熟人。

{t}的变化很明显。芯片背面写着「{patch}」，{t}也就真的照着这句话活了起来。走路不一样了，看人的眼神也不一样了，只有一点没变：路过台阶的时候，还是会下意识提醒后面的人小心。{a}踩空了，因为光顾着观察这个。

接着是整件事里最说不清楚的十分钟。{sign}，所有人都紧张起来，只有{t}蹲到{thing}旁边，看了半天，抬头问{a}：「它今天吃饭了吗？」没有人能回答。{npc}犹豫着掰下一小块{food}放过去，{t}满意地点了点头，宣布危机解除。更离谱的是，那点动静真的就停了。

消息传得飞快。不到一会儿就排起了长队，每个人手里都捧着一样需要被关心的东西：漏水的壶、不走的钟、写不出字的笔。{t}一个一个问过去，问得极其认真，{a}在旁边负责登记，写到手酸，字越来越潦草，最后一栏写的是「我，{a}，也没吃」。

{t}看见了，停下来，把剩下的半块{food}塞进{a}手里，才去问下一个。

结束的提示音响了三遍，{a}都假装没听见。第四遍，{exit}那边亮得晃眼。光照过来的时候，{t}正对着那支笔说「没关系，慢慢来」。

回到活动室，那支笔的墨水沾在{t}的袖口上，洗掉花了两天。`,
        notes: `我要把这篇放在柜子靠里的那一格，不是怕丢，是怕太容易翻到。

玩之前我以为重点是「{v}」，玩到一半以为重点是「{s}」，玩完才发现重点是那半块吃的。{t}当时根本不记得我是谁，芯片装着呢，在{t}眼里我就是个写字很丑的登记员。那也看见了，也停下来了。

我后来问{t}还记得多少，说只记得排了很长的队，还有就是手里一直暖暖的。我说是吗，那挺好。然后把话题岔开了，岔得很生硬，聊了一会儿天气。

关于那支写不出字的笔，我试过了，回来以后居然能写。这一页就是用它写的，所以墨色有点深浅不一，不是我心情的问题。

最后写一条评价：这一局事故不大，后劲不小。芯片说明书该加一行提醒，使用后可能会想对家里的水壶好一点。我已经给我的水壶道过歉了，它没有说话，应该是原谅我了。

结束键我多按晚了几遍这件事，就写到这里，不展开。`,
    },
    {
        title: '第一次有人跟影子握手',
        activity: '和{t}一起掉进「{s}」，亲眼看见「{v}」把一场大乱变成了合影。',
        highlight: '「别拍我，拍它。」{t}往旁边让了一步，把镜头留给了自己的影子。',
        story: `事情的起因是{a}说了一句「这次肯定很普通」。

扭蛋机听见了。两枚芯片滚出来，一枚「{v}」，一枚「{s}」，落地的声音都比平时响。{t}接过去看了看，说名字还挺好听的，就自己装上了，动作快得{a}连一声「等等」都没有说完。

{place}在他们脚下铺开。{npc}迎上来，看看{t}，又看看{t}身后，脸色变了：「你们是三个人来的？」

{a}回头。{t}的影子站起来了，正在拍自己膝盖上的灰。

之后的一切都乱得很有节奏。{t}被当成了{role}，影子也被当成了{role}，两个都坚持自己来管{thing}，还都管得头头是道。{t}说往左，影子就指右；{t}让大家坐下，影子已经在发{food}了。{a}夹在中间充当翻译，翻到后来发现，他们说的根本是同一件事，只是一个用嘴，一个用手。

最危险的一刻来得很突然。{sign}。还没等谁反应过来，四周一下子全黑了。没有光，就没有影子。{t}站在黑暗里，忽然很安静，问了一句：「它还在吗？」

{a}摸遍口袋，找到一只快没电的手电筒，拍了三下才亮。光柱晃过地面，影子还在原地，正保持着伸出手的姿势，好像一直就没有放下来过。{t}走过去，伸手贴上去，一大一小两个轮廓对得整整齐齐。

{npc}抹着眼角说要合影。相机举起来，{t}往旁边让了一步：「别拍我，拍它。」

快门响的同时，{exit}的光也亮了。等眼睛适应过来，活动室的地板干干净净，{t}的影子老老实实趴在脚边，和普通的影子没有两样。只是{t}抬手挥了挥，它慢了半拍才跟上。`,
        notes: `「这次肯定很普通」这句话，以后禁止在扭蛋机方圆三米之内说。我说的，我认。

先讲技术问题：「{v}」配「{s}」会不会让影子站起来？说明书里没有写。我又翻了一遍，确实没写，只有一行小字，「个别现象以现场为准」。好一个以现场为准。

再讲当时没说的。全黑的那几秒，我其实什么也看不见，可我听得出{t}在紧张。平时这个人紧张的时候会开玩笑，那天没有。所以我找手电筒的时候，手比我以为的要抖。拍到第三下才亮，前两下都拍在自己手背上了，现在还有点青。

照片洗出来了，放在这一页后面。构图很差，左边空了一大块，右边露出{t}的半只袖子，正中间是一个正在挥手的影子。我觉得这是我拍过最好的一张。

回来以后我偷偷观察了三天。{t}的影子一切正常，走路、坐下、喝水，都很标准。只有一次，{t}在前面走，我在后面跟着，它回头看了我一眼。

我冲它点了点头。这件事，就我们两个知道。`,
    },
];

function chipSlots(target: string, actor: string, variant: string, story: string): Record<string, string> {
    const w = WORLDS[story] ?? SOMEWHERE;
    const [, patch, , , shift] = VARIANTS[variant] ?? PLAIN_VARIANT;
    return { a: actor, t: target, v: variant || '无名芯片', s: story || '无名坐标', place: w.place, npc: w.npc, food: w.food, thing: known(w.thing), role: w.role, sign: w.sign, exit: w.exit, patch: fill(patch, target), shift };
}

const fillSlots = (text: string, slots: Record<string, string>) => text.replace(/\{(\w+)\}/g, (raw, key) => slots[key] ?? raw);

/** 求助引导之后抽到芯片：一段安静的记录，没有事故和笑点。 */
const CALM_TALE: ChipTale = {
    title: '两枚没有惊动谁的芯片', activity: '在活动室陪{t}用完了两枚芯片，安静地坐到了结束。', highlight: '「就坐一会儿。」{t}说。',
    story: `两枚芯片，一枚「{v}」，一枚「{s}」。{a}把它们放在手心里看了看，才递给{t}。装上的时候没有声音，活动室慢慢淡下去，两个人站在{place}。

{npc}在不远处忙自己的事，抬头看见他们，点了点头，又低下头去。{food}放在一边，还没有人动。

{t}没有走远，在边上找了个位置坐下。芯片让说话的样子有了一点变化，停顿长了些，声音低了些，其余的都还是原来的{t}。{a}在旁边坐下来，中间留着一个人的距离。

{sign}。两个人都看见了，谁也没有站起来。过了一会儿，一切又恢复原样。{t}伸手把{thing}往里挪了挪，免得碰掉。

「就坐一会儿。」{t}说。

「好。」{a}说。

后来{npc}过来收拾，顺手把{food}分成了三份。没有人问他们从哪里来，也没有人问他们什么时候走。三个人把东西吃完，把地方收拾干净，{t}还把歪了的坐垫一个一个摆正。

时间到的时候，{exit}那边亮起一点光。{t}先站起来，回头看了看，确认没有落下东西，才往那边走。{a}跟在后面，走得很慢。

活动室的灯还是原来的亮度。两枚芯片用完了，变成两片普通的薄片，{a}把它们收进盒子，盖上盖子。`,
    notes: `今天这一局没有什么好讲的，我还是想记下来。

「{v}」和「{s}」，名字听着都很大，用起来却很安静。{t}装上以后，话比平时少，坐的时间比平时长。我本来准备了几句话，后来一句都没有用上，发现不说也可以。

我记得的都是小事。{food}分成了三份，每份差不多大。坐垫歪了，{t}一个一个摆正。{thing}往里挪了一点，后来一直没有掉下来。

以前写随笔，我总想找出一件特别的事放在最前面。今天找了一圈，没有找到，那就按顺序写：我们去了，坐了一会儿，回来了。路上谁也没有催谁。

薄片我收在盒子里了，和以前的放在一起。盒子快满了，下次换一个大一点的。灯我走的时候没有关，留给后面来的人。

就写到这里。下次再来，也可以只是坐一会儿。`,
};

function cabinet(ctx: DemoCtx): string {
    const target = grab(ctx.lastUser, /并且已经把它们同时用在 (.+?) 身上：/) || '一位彼方玩家';
    // 随笔是第一人称，正文里的 {a} 只在第三人称的剧情里出现
    const actor = grab(ctx.lastUser, /\n请以“(.+?)真的亲手玩完了这一局”的立场/) || '我';
    const slots = chipSlots(target, actor, grab(ctx.lastUser, /异界异格芯片「(.+?)」/), grab(ctx.lastUser, /异界坐标芯片「(.+?)」/));
    const tale = justGuided(ctx) ? CALM_TALE : fresh(ctx, CHIP_TALES, t => t.title);
    return JSON.stringify({
        title: tale.title,
        activity: fillSlots(tale.activity, slots),
        story: DEMO_MARK + fillSlots(tale.story, slots),
        notes: DEMO_MARK + fillSlots(tale.notes, slots),
        highlight: fillSlots(tale.highlight, slots),
    });
}

// ─── 重写芯片随笔 ───

/** 只谈感受和已经写在剧情里的那句高光，不新增情节：同一段剧情换几种口气再写一遍。 */
const NOTE_REWRITES = [
    `上一稿写得太急，今天翻出来重写。

那天的芯片是「{v}」和「{s}」，对象是{t}。名字我现在还能背下来，倒不是因为它们有多特别，是因为按下启动键之后，我就一直在后悔没有先问一句「你准备好了吗」。{t}后来说，问了也没用，这种事谁会准备好。

最想留下来的还是这一处：{h}

第一次写的时候我把它写成了笑话。隔了几天再看，好笑还是好笑，可是我发现自己每次看到这里都会慢下来，前后两行读得飞快，就这一行，像路上有一块不太平的砖，脚会自己记住。

芯片到点就失效，这是规矩，我没有意见。我只是觉得，人在那种乱七八糟的时候露出来的样子，往往比平时坐得端端正正的时候更像自己。这话有点肉麻，写完我已经想划掉了，先留着，下次重写再划。

另外，那台扭蛋机我又去看过一次，灯还亮着。我没有投币。暂时没有。`,
    `重写的理由很简单：上一稿里我把自己写得太镇定了，这不诚实。

事实是，「{v}」装到{t}身上的那一刻，我的第一反应是找有没有撤销键。等到「{s}」把四周整个换掉，我的第二反应是站到{t}后面去。对，后面。写在这里，谁也不许拿出去说。

{h}

这一段我原样留着，一个字都没有改。别的地方都可以润色，唯独它，改了就不是那天了。当时没有人觉得自己在做什么了不起的事，大家只是手忙脚乱地应付眼前的一件，然后又应付下一件，可是现在回头看，刚好就拼成了一个下午。

如果有人问我好不好玩，我会说一般。如果追问，我会说还行。如果是{t}来问，那我就说，你欠我一次，下次换我来装，你负责在旁边写随笔，记得把我写得帅一点。

写完了。这一稿比上一稿短，也比上一稿真。柜子的门有点紧，关上的时候我多用了一点力气。`,
    `柜子里那篇我自己看了三遍，越看越像说明书，所以有了这一篇。

不讲经过了，经过都在前面写着。讲几件前面没写的小事。

第一件，「{v}」这几个字，我看了一整天之后开始不认识了，就是那种字看久了会散架的感觉。{t}说有一阵子看自己的手也是这样。

第二件，「{s}」结束以后，我们两个谁也没有先走，坐在活动室的地板上，把扭蛋的空壳一个一个扣回去。没有人说话，扣到最后多出来半个，找了很久，在我自己的口袋里。

第三件，我记性不太好，但是这一句我敢保证没有记错：{h}

我把它抄在这里，抄得很慢。有些话当场听是一个意思，过后自己写一遍，又是另一个意思。具体是什么意思，我就不写了，留一点给以后翻到这一页的我去猜。

以上。今天没有吐槽，下次补上。`,
];

function rewriteNote(ctx: DemoCtx): string {
    const source = parseJson<{ 对象?: string; 芯片?: string[]; 高光?: string; 上一稿?: string }>(ctx.lastUser.trim()) ?? {};
    const [variant = '那枚芯片', story = '那条坐标'] = source.芯片 ?? [];
    const slots = { v: variant, s: story, t: source.对象 || '那位搭档', h: source.高光?.trim() || '「先别按结束，再等一会儿。」' };
    return DEMO_MARK + fillSlots(fresh(ctx, NOTE_REWRITES, note => note.slice(0, 16)), slots);
}

// ─── 自由活动：按房间现场里的原句分开 ───

const ROOMS: Array<[mark: string, reply: (ctx: DemoCtx) => string]> = [
    ['你从书签处翻开了《', library],
    ['你戴上耳机走进听歌房', music],
    ['你的化身凑到留言墙前', guestbook],
    ['你的化身蹦进娱乐室', gym],
    ['你晃进剧院后台', theaterRoom],
    ['【SAR 活动空间｜角色的芯片随笔】', cabinet],
    ['你这次在彼方的 SAR 活动空间逛模块商店', moduleShop],
    ['你现在在彼方的水域钓鱼。', fishing],
    ['你在彼方内部布告板闲逛', board],
    ['来到 SAR 水域旁「恐龙箱庭」。', garden],
];

/** 邮局和信号坠落处不在 iOS 包里，走默认回复。只看开头几行，免得被书里的正文带偏。 */
const freeRoam = (ctx: DemoCtx) => {
    const head = ctx.lastUser.slice(0, 200);
    return ROOMS.find(([mark]) => head.includes(mark))?.[1](ctx) ?? null;
};

export const vr: DemoGroup = {
    replies: {
        自由活动: freeRoam,
        布告板路人来访: passersby,
        'SAR 异世界异格铸造': forge,
        'SAR 正式推演 *': simulate,
        重写芯片随笔: rewriteNote,
        剧院生成剧本: generatedScript,
        剧院润色剧本: polishedScript,
        剧院演员审本: actorReview,
        剧院批量审本: actorsBatch,
        剧院导演整合: director,
    },
    pending: [],
    skipped: {
        夜间剧场: '函数的默认标签，五处调用都传了自己的用途名',
    },
};
