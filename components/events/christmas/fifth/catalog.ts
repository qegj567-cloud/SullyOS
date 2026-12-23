import { bazaarPrompt, bazaarFields, parseBazaarExtras } from './bazaarScript';

export type Place = 'shop' | 'portrait' | 'cinema' | 'awards' | 'theatre';
export const places: Place[] = ['shop', 'portrait', 'cinema', 'awards', 'theatre'];
export const placeNames: Record<Place, string> = {
    shop: '圣诞百货', portrait: '人类观察研究所', cinema: '雪夜电影院', awards: '广场颁奖台', theatre: '街头木偶剧场',
};
export type StoreText = Record<string, string>;

// 旧票根沿用已有的画。新成稿按标题、场景、正文顺序找第一个图案，
// 没有命中也用成稿本身选图，同一场在收藏里重看时不会换图。
export function illustrationIndex(copy: string, patterns: readonly RegExp[], legacy = -1): number {
    if (legacy >= 0 && legacy < patterns.length) return legacy;
    let index = -1, first = Infinity;
    patterns.forEach((rule, i) => {
        const at = copy.search(rule);
        if (at >= 0 && at < first) { first = at; index = i; }
    });
    if (index >= 0) return index;
    let hash = 0;
    for (const c of copy) hash = (Math.imul(hash, 31) + c.codePointAt(0)!) >>> 0;
    return patterns.length ? hash % patterns.length : 0;
}

// One object per storefront. The caller owns the outer batch, character voice and authorized material.
const briefs = {
    shop: {
        pitch: '今晚你把你俩摆上了货架。跟这个人相处，哪一点让你特别想写在包装上提醒下一位买家？让商品自己就有这副脾气。买回家，放进再普通不过的生活里，看它会干出什么来。东西可以离谱，读完品名和第一句就能想象它的样子和动作。别卖抽象概念、发明一堆名词，或把旧事里的东西拿来改名。',
        fields: {
            title:'A 的品名，一听就知道卖的是什么，18字内', price:'简明标价，10字内', pitch:'一句招徕，说清 A 最像对方的一个举动',
            origin:'发明人手记。你最想保留它哪点小毛病，为什么？用你自己的口气说', manual:'给新手的实用提醒，哪种情况下它又有另一副样子',
            review:'匿名一星。买家本来图什么，到家后碰上了什么事？让买家亲口抱怨', reply:'商家回话，说点买家没交代的实情',
            appeal:'买家接着申诉的按钮，10字内', receipt:'这单最后怎么处理的，买家实际收到了什么',
        },
    },
    portrait: {
        pitch: '把对方当成林子里新发现的一种小动物。换个角度，挑一套你已经熟到能猜出下一步的日常习性。你蹲在旁边认真记，它可不知道有人在看。写得像一本小朋友也能读懂的动物图鉴。让读者从它找地方、忙活、出声的样子认出自己。研究员可以看走眼。别用术语给人分类、诊断或品评身体。',
        fields: {
            title:'叫得顺口的动物名，12字内', latin:'图鉴编号或别名，30字符内',
            find:'开篇就讲你亲眼看到它做的那件趣事，让对方马上认出自己的做派', habitat:'它爱窝在哪儿，那地方有什么讲究',
            behavior:'连着记下几个动作，能看出它在忙什么。别重复开篇', call:'它什么时候发出什么声音，你听着像在说什么',
            crisis:'你本来以为它会怎么做，哪次观察让你犯了难', dissent:'小动物亲自为刚才的行为辩解，直接写它的话',
            verdict:'调查通报。听了辩解再看，你又注意到了什么',
        },
    },
    cinema: {
        pitch: '你来导演，让对方当主角。给这个人一个从没干过的差事、一桩麻烦，或你想拍的别的事。你最想看主角在哪一步偏要按自己的办法来？用三个连得上的镜头拍出这个选择和它惹出来的后果。只看正片就能讲明白发生了什么，别靠影评解释隐喻。片中人物不需要知道你们的往事。',
        fields: {
            title:'好记的片名，14字内', genre:'类型与片长，18字内', tagline:'海报上一句话勾起好奇，别剧透',
            first:'主角是谁，正要干成什么，眼前卡在哪儿', second:'主角动了什么脑筋，具体做了什么', third:'接着拍事情最后变成了什么样，让观众亲眼看见',
            critic:'散场时一位观众最想吐槽哪一幕，直接写短评', alias:'另一位观众的署名，10字内', defense:'第二位观众跟他争一句，说说换自己会怎么办',
            expose:'跟帖，指出片中一个让争论更有意思的细节', rebuttal:'你以导演身份回帖，透露自己拍这场戏的一点私心',
        },
    },
    awards: {
        pitch: '对方平时做什么特别在行，偏偏从来没人觉得这也值得比赛？把那点本事办成一场正经大赛，你亲自主持。观众听一遍就能当裁判。再请两位真有可能赢的对手，让人看出同一件事还有不同的做法。用颁大奖的派头讲小事，别写表彰好人好事的套话。',
        fields: {
            title:'一听就知道比什么的奖名，16字内', rule:'一句大白话，怎么才算赢', entry:'首位选手是玩家，姓名已印好。现场演给大家看这人怎么比',
            rivalA:'第二位是谁，亮了什么绝活', rivalB:'第三位是谁，又是怎么比的',
            objection:'评委对场上哪一点有争议', excuse:'你当场怎么回，允许偏心', winner:'获奖者已印上玩家姓名，揭晓决定胜负的那个小动作或结果',
            reverse:'观众看完主持人的表现，反颁给你的奖名，14字内', speech:'你接过奖杯，第一反应会说什么',
        },
    },
    theatre: {
        pitch: '这回让台下看看你俩凑在一起有多好笑。两只纸偶临时碰上一件新鲜的小事，你先包办两个角色。想想对方一开口，你最容易跟着做出什么事，换了别人还会这样吗？台上三句就能听懂，像当面接茬。靠两人各自的算盘和默契认人，别搬聊天原话或靠昵称认人。',
        fields: {
            title:'剧名，14字内', scene:'一句舞台提示，让人看清两只偶在哪儿、正要办什么事',
            mimic:'第一只偶，你模仿玩家先开口。台词都直接写话，省掉说话人标签', retort:'第二只偶，你演自己，接住上句', encore:'第一只偶接回来，把你俩的事往前推一步',
            protest:'玩家嫌你学得不像，你当场怎么说', revised:'你当场重演一句，改出之前没演准的地方',
            swap:'紧接 caught，玩家反过来模仿你说的一句，戳中你的习惯', caught:'换手时先由你开口，看见玩家拿走纸偶你说什么。不依赖抗议分支',
            curtain:'换手这场戏怎么收场，写一个动作或声音',
        },
    },
} as const;

export const motifs = {
    portrait: ['长耳兔','尖耳狐','圆耳熊','雪鸮'],
    cinema: ['雨幕','末班车','星际','雪夜'],
    awards: ['星芒','雪晶','月牙','爱心'],
    theatre: ['红剧场','深海','星空','森林'],
};
const sides = {
    portrait: {
        baitA:'第一件随手可得的道具，10字内', baitB:'第二件道具，10字内',
        experimentA:'把第一件放到它面前，它怎么对付这东西',
        experimentB:'单独换成第二件，它有什么不同的反应', footnote:'你偷偷涂黑的那句私心话',
    },
    cinema: {
        outtake:'剪掉的一小场戏，单看也有趣', cutReason:'你为什么把它剪了', foley:'片里的一种声音，拟音师拿什么弄出来的',
        commentary:'你最喜欢演员哪一个小动作，为什么', endingB:'另一个结局，直接从第二格接起，让同一个选择带来不同后果',
    },
    awards: {
        evidenceA:'投给玩家后看到的现场特写', evidenceB:'第二位选手赛前做了什么准备', evidenceC:'第三位选手私下说了什么',
        appealNote:'当众查票发现的插曲，不猜玩家投了谁', backstage:'后台又有谁在干什么',
    },
    theatre: {
        prop:'台上看得见的道具，10字内', backstory:'打开道具会发现什么', aside:'你演到一半偷偷嘀咕的那句话',
        heckle:'前排起哄，台上接一句', finale:'加演一小场，给观众看看两人下台以后又干了什么',
    },
} as const;

export function shopPrompt(place: Place): string {
    const {pitch, fields} = briefs[place];
    return [
        '【' + place + ' · ' + placeNames[place] + '】' + pitch,
        place === 'shop' ? bazaarPrompt : '只看主体就能读懂，附加节目可以任意顺序打开，各自也要看得懂。',
        '该店的字段都在同一个扁平对象里，值为成稿字符串。优先写齐主体 ' + Object.keys(fields).join('、') + ' 和同行对话。' + (place === 'shop' ? '留够两款商品的篇幅，再写互评。' : '有余力再展开附加节目。'),
        JSON.stringify(place === 'shop' ? { ...fields, ...bazaarFields } :
            { ...fields, ...sides[place] }),
    ].join('\n');
}

export function parseShop(place: Place, value: unknown): StoreText | null {
    if (!value || typeof value !== 'object' || Array.isArray(value) || !places.includes(place)) return null;
    const out: StoreText = {};
    function read(field: string, limit: number) {
        if (!Object.prototype.hasOwnProperty.call(value, field)) return null;
        const raw = (value as StoreText)[field];
        if (typeof raw !== 'string' || raw.length > limit || !raw.trim() ||
            /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069<>]|(?:https?|data|javascript|file|blob):|\bsk-[a-z\d_-]{12}/i.test(raw)) return null;
        return raw.trim().replace(/\s+/gu, ' ');
    }
    for (const field of Object.keys(briefs[place].fields)) {
        const text = read(field, ['title','price','appeal','alias','reverse','genre','latin'].includes(field) ? 48 : 420);
        if (!text) return null;
        out[field] = text;
    }
    if (place === 'shop') return { ...out, ...parseBazaarExtras(read) };
    // Old records and shortened model replies can omit any of the extra attractions.
    for (const key of Object.keys(sides[place])) {
        const text = read(key, ['baitA','baitB','prop'].includes(key) ? 48 : 320);
        if (text) out[key] = text;
    }
    const art = read('art', 8);
    if (art && motifs[place].includes(art)) out.art = art;
    return out;
}
