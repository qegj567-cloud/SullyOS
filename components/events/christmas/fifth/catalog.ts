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
        pitch: '圣诞百货的买手是你。什么样的买卖会让你停下来，把对方也拽回橱窗前？大胆发明一门从未有过的生意。商品可以卖一种资格、一套风俗、一项很难讲清的服务，或者任何你真想卖的东西。让读者从实际交易里认出两个人各自的做派。别把记忆里的物件换个名字上架。',
        fields: {
            title:'A 的商品名，18字内，像能在货架上念出来的名字', price:'开价，10字内', pitch:'橱窗承诺，先让人想试试',
            origin:'你亲笔写的发明人手记。你为什么觉得这门生意值得做？', manual:'买家实际可以怎样用，交代一条广告没说的规则',
            review:'匿名一星。让一个有自己打算的顾客说说买回去以后发生了什么', reply:'售后掌握的另一面情况',
            appeal:'继续申诉的按钮，10字内', receipt:'受理后的实际处理结果，给这宗买卖添一笔新账',
        },
    },
    portrait: {
        pitch: '给自然志写一页野外笔记。凭你一双有偏好的眼睛，挑出一个旁人多半会略过的现象。把人类习以为常的行为当作陌生生态研究。想想在什么条件下它会完全变样。证据允许有好几种解释，研究对象也有发言权。观察到的事与研究员的猜想要分得开。不要做性格测评、诊断或品评身体。',
        fields: {
            title:'图鉴中文学名，12字内', latin:'第二学名或分类代号，30字符内',
            find:'这次虚构考察中，是什么迹象使你停下来', habitat:'栖息条件，有空间感',
            behavior:'可观察的动作或节律', call:'一种交流信号和你听出的意思，戏仿须可辨',
            crisis:'现有解释还解释不了的地方', dissent:'给观察对象的异议书台词，提出另一种理解',
            verdict:'调查通报，公布后续发现。结论可以悬而未决',
        },
    },
    cinema: {
        pitch: '导演有选镜头的权力。你愿意为对方把摄影机架在哪里？从你看见的一种取舍或两个人之间的张力出发，拍一部完全虚构的短片。可以换时代、换主角、换物理规律，留下属于这两个人的选择。三格之间有动作或声音接得上，观众单看正片就能看懂一件事，不必猜旧梗。',
        fields: {
            title:'片名，14字内', genre:'类型与片长，18字内', tagline:'海报上的一句话',
            first:'开场镜头，给观众看见一个处境', second:'另一个镜头，某个选择改变了局面', third:'最后留下的画面或声音',
            critic:'一位观众看到了什么', alias:'另一位观众的署名，10字内', defense:'这位观众从片中找到的不同解读',
            expose:'跟帖，引用一个被前两人忽略的镜头细节', rebuttal:'导演本人回帖，带出创作时的某个决定',
        },
    },
    awards: {
        pitch: '你亲自设一个此前无人想过要评的奖。选一件在你眼里值得郑重其事、别人却可能根本不在意的事，定出一条能区分高下的标准。让另外两位看似风马牛不相及的候选者也能堂堂正正争这个奖。读者看完三张选票，会明白为什么偏偏是你要设这个奖。',
        fields: {
            title:'奖的全称，16字内', rule:'本届的评判尺度', entry:'玩家的参赛作品或表现，虚构的参赛情景放在本届赛场内',
            rivalA:'第二位候选者与入围理由', rivalB:'第三位候选者的另一种赢法',
            objection:'评委具体在争什么', excuse:'你以主持人身份表态', winner:'信封上已有玩家姓名，写出左右最后决定的依据',
            reverse:'观众反过来给主持人颁的奖名，14字内', speech:'轮到你领奖时亲口说的话',
        },
    },
    theatre: {
        pitch: '你在幕后一人分饰两角。拿两个人平时作决定、说半句话、避开一个话题或接对方的茬的方式，演一件现实里从未发生过的小事。让两只纸偶各有所图，谁都可以临时改主意。想想哪一个动作或哪一句话下次真能被对方拿来跟你开玩笑。别复演聊天记录，也别靠口癖认人。',
        fields: {
            title:'剧名，14字内', scene:'舞台提示，交代眼下的事和台上的物件',
            mimic:'第一只偶，你演玩家，直接给台词', retort:'第二只偶，你演自己，接下去', encore:'第一只偶的下一句，局面有变化',
            protest:'观众质疑模仿时，演员如何回应', revised:'第一只偶重演，用另一种理解演出差别',
            swap:'纸偶换手后模仿你说的一句，听得出你的想法', caught:'纸偶刚换手时你的反应，给下一句模仿留个话头',
            curtain:'落幕前留给观众的最后一个动作或声音',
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
        baitA:'实验甲的器材，10字内', baitB:'实验乙的器材，10字内',
        experimentA:'怎样试的、记录到了什么，保留一个似乎无关的小细节',
        experimentB:'换一个条件重新观察，结果独立可读', footnote:'被涂黑的研究员私注，公文里容不下的话',
    },
    cinema: {
        outtake:'一截能独立成戏的废片', cutReason:'剪掉它的理由', foley:'拟音师的工作记录，让人听见片场',
        commentary:'你为何坚持留下某个镜头', endingB:'从第二格直接接出的另一种结局，改写这部片的意思',
    },
    awards: {
        evidenceA:'投给玩家后拆出的参赛物证', evidenceB:'投给第二位后才看见的参赛内幕', evidenceC:'投给第三位后才读到的自述',
        appealNote:'查票记录，适用于任意投票结果', backstage:'镜头转向后台，聚光灯外还在发生什么',
    },
    theatre: {
        prop:'舞台道具，10字内', backstory:'道具的来历或内部机关', aside:'扯动暗线传出来的演员心声',
        heckle:'前排起哄和台上即兴接招', finale:'加演一小场。原戏里未被认真对待的东西有了用武之地',
    },
} as const;

export function shopPrompt(place: Place): string {
    const {pitch, fields} = briefs[place];
    return [
        '【' + place + ' · ' + placeNames[place] + '】' + pitch,
        place === 'shop' ? bazaarPrompt : '附加节目可以任意顺序打开，各自要有独立看头。',
        '该店的字段都在同一个扁平对象里，值为成稿字符串。优先写齐主体 ' + Object.keys(fields).join('、') + ' 和同行对话。篇幅足够再展开可选节目，给值得读的部分多留些篇幅。',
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
