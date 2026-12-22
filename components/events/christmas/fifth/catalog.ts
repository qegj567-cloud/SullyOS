import { bazaarPrompt, bazaarFields, parseBazaarExtras } from './bazaarScript';

export type Place = 'shop' | 'portrait' | 'cinema' | 'awards' | 'theatre';
export const places: Place[] = ['shop', 'portrait', 'cinema', 'awards', 'theatre'];
export const placeNames: Record<Place, string> = {
    shop: '圣诞百货', portrait: '人类观察研究所', cinema: '雪夜电影院', awards: '广场颁奖台', theatre: '街头木偶剧场',
};
export type StoreText = Record<string, string>;

// One object per storefront. The caller owns the outer batch, character voice and authorized material.
const briefs = {
    shop: {
        pitch: '你开了一家欺客的百货公司。找出两人之间最离谱的一条约定、误会或扮演过的荒唐规矩，把它当真，发明一件能批量制造这种麻烦的商品。让它先显得真有点用，再让规则以一个具体得要命的方式反噬买家。文案很能卖，客服更擅长抬杠。买家、客服和售后系统三种腔调。别用钱标价。',
        fields: {
            title:'品牌与产品全名，带™，18字内', price:'用梗里的东西标价，10字内', pitch:'一句欠揍的广告词',
            origin:'把当时那件事写进发明缘起，点出只有你俩知道的细节', manual:'一本正经的操作说明，写清怎么触发事故',
            review:'匿名一星差评，买家吃了什么具体的亏', reply:'商家用自定的规则驳回，越短越好',
            appeal:'买家能继续申诉的按钮文案，10字内', receipt:'按下按钮后荒谬又合理的系统通知，再坑一次买家',
        },
    },
    portrait: {
        pitch: '你是研究员，把对方当作刚发现的稀有生物，提交一份看似严谨、其实徇私的野外观察报告。根据一件小事编出一个可验证的荒诞假说。对方当场质疑，让人恍然大悟，原来你自己就是最大的干扰变量。三个观测点可按任意顺序看。别评价外貌、身体或做诊断。',
        fields: {
            title:'中文学名，像物种名，附带私梗，12字内', latin:'用谐音或拉丁文凑的双名，30字符内',
            find:'初次观测现场，显露两人的具体来历', habitat:'栖息地，精确到一个有趣的物件',
            behavior:'反常行为及一本正经的实验方法', call:'代表叫声和误译，戏仿别冒充原话',
            crisis:'学术危机，为什么其他研究员都复现不了', dissent:'研究对象以第一人称指出实验漏洞',
            verdict:'明确研究员因严重影响实验结果被调查，再写一条让研究员倒霉的处置',
        },
    },
    cinema: {
        pitch: '你是导演，花掉全剧组预算，把两个人都记得的一件琐事拍成一部过度制作的类型大片。用动作、场面调度和一两句利落台词写连续三格，气势一格比一格大，结尾让原来那件芝麻小事露馅。影评区围绕镜头里一个确切破绽吵起来，导演用小号越描越黑。全片原创。',
        fields: {
            title:'片名，14字内，不带书名号', genre:'具体类型和荒唐片长，18字内', tagline:'一句让人以为世界要完蛋的海报词',
            first:'第一格，事故发生', second:'第二格，全面失控', third:'第三格，用小事的实际细节拆台',
            critic:'较真的观众差评', alias:'装路人的小号昵称，10字内', defense:'导演小号嘴硬，泄露片场细节',
            expose:'另一位观众一句抓包的铁证，戳穿导演身份', rebuttal:'导演掉马后用本人口吻最后挣扎一句',
        },
    },
    awards: {
        pitch: '今晚的奖是你专门为对方做的局。从一件当时很小、你却记得特别清楚的事定制荒唐评判标准。让两个无辜的相关物件陪跑。主持人努力装公正，评委抓到证据，你连掩饰都懒得掩饰。听众随时可能把奖反颁给你，准备好丢脸。',
        fields: {
            title:'全称以奖结尾，16字内', rule:'煞有介事宣布评选标准', entry:'玩家在那件事中的参赛表现，有明确动作',
            rivalA:'第一个陪跑物件及其参赛理由', rivalB:'第二个陪跑物件及截然不同的理由',
            objection:'评委拿出一条徇私的实锤', excuse:'主持人的强词夺理', winner:'揭晓玩家获奖，读完才发现连奖品都做了手脚',
            reverse:'反颁给主持人的新奖名，14字内', speech:'主持人被反颁后的临场获奖感言，现报落在实处',
        },
    },
    theatre: {
        pitch: '同伴躲在幕布后，借两只提线纸偶演两个人的日常。把一次只有两人明白的对话错位变成小品，模仿对方的句法、停顿、口头禅和动作。演员有自己的语言习惯。观众可以现场抗议，也能抢走同伴的纸偶，学回去。每次接话都要推进笑料。戏仿不是历史原话，不借机贬低对方。',
        fields: {
            title:'节目名，14字内', scene:'一句舞台提示，交代来龙去脉和关键道具',
            mimic:'同伴模仿玩家，直接给台词', retort:'同伴再演自己接一句，弄巧成拙', encore:'模仿玩家补刀，像能听见语气',
            protest:'听到观众抗议后，演员当场嘴硬或慌忙认错', revised:'重演一句改过的模仿，给对方台阶却又出了新岔子',
            swap:'玩家抢过同伴的纸偶，模仿同伴的建议台词，照出同伴自己的毛病', caught:'同伴发现自己的纸偶被抢了的反应，别猜玩家填了什么字',
            curtain:'让道具独自制造最后的事故，落幕',
        },
    },
} as const;

export const motifs = {
    portrait: ['长耳兔','尖耳狐','圆耳熊','雪鸮'],
    cinema: ['雨幕','末班车','星际','雪夜'],
    awards: ['星芒','雪晶','月牙','爱心'],
    theatre: ['红剧场','深海','星空','森林'],
};
type Booth = keyof typeof motifs;
const sides = {
    portrait: {
        baitA: '实验甲的诱饵或道具名，10字内', baitB: '实验乙的截然不同的干扰物，10字内',
        experimentA: '约100字。亲手操作甲，给出具体步骤、可笑的结果和研究员现场的反应',
        experimentB: '约100字。乙可独立执行。让一个新发现推翻原有结论，点出两人才能懂的破绽',
        footnote: '约100字。研究员给这页写过又涂掉的私人脚注，意外揭发自己另一桩学术丑闻',
    },
    cinema: {
        outtake: '约100字。未公映镜头，隐藏一段两人抬杠的旁支',
        cutReason: '剪掉该段的真正原因，别落在经费不足', foley: '约80字。拟音师揭秘最贵的音效竟是怎么做出来的，写出那段声音',
        commentary:'约100字。导演第一人称场外解说，指着正片某处暴露私心，不复述剧情',
        endingB: '约100字。可以直接替换第三格的另一版结尾，换个小物件让事件朝另一个方向收场',
    },
    awards: {
        evidenceA:'观众给玩家投票后拆出的实物证据，写一个只有主审留意的旁枝',
        evidenceB:'观众给第一个物件投票后，读到它亲笔写的参选自白，有独特口癖',
        evidenceC:'观众给第二个物件投票后，发现它对本届比赛另有所图，和上一位的声音不同',
        appealNote:'查票现场记录。观众可以投任意人，别猜投给谁。揭开连选票都被主持人做过手脚的新笑点',
        backstage:'约100字。颁奖后台偷拍到一场小闹剧，要把两个陪跑物件和主持人卷进去',
    },
    theatre: {
        prop:'关键道具名，10字内', backstory:'约100字。拆开道具看机关，这件道具从排练时就给演员惹了什么祸',
        aside:'约100字。观众扯动一根暗线，演员的心里话竟被公放。用演员本人的语气说，带一个新的私人细节',
        heckle:'约80字。前排熟客替观众起哄，被两只纸偶当场反将一军，有对话和动作',
        finale:'约120字。拍手加演一出角色对调的番外小品，两人抢同一句词，用道具砸一个新包袱',
    },
} as const;

export function shopPrompt(place: Place): string {
    const {pitch, fields} = briefs[place];
    return [
        '【' + place + ' · ' + placeNames[place] + '】' + pitch,
        '只取本店分到的事。保留一个能认出来的细节，把它的逻辑推到荒谬，别照念摘要，不串店。有戏中戏就沿用戏里的身份，不说成现实。没有往事可用，就让事故发生在今晚的舞台。挑能开玩笑的事，不拿伤痛和隐私取乐。最后一拍也要好笑，别升华，别煽情。',
        '本店放一个扁平 JSON 对象。保留约定的同行对话，以下各键填写成稿字符串。不要嵌套或把字段说明当标题印出来。每句给一处实在的笑点，不要把一条梗反复说。',
        (place === 'shop' ? bazaarPrompt : '全店共约650～950字。像两个熟人边逛边玩，给每件可以翻动的东西藏一个新发现。以下小机关都可跳看，别按流程催人。art 只指定纸上插画的模板，剧情不必迎合图案。') +
            '请优先写完主体 ' + Object.keys(fields).join('、') + '，其余字段是可选附加节目，字数允许时尽量写全。',
        JSON.stringify(place === 'shop' ? { ...fields, ...bazaarFields } :
            { ...fields, ...sides[place], art: '仅选一个原词，' + motifs[place].join('、') }),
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
