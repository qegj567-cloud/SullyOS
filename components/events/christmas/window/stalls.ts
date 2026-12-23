import { localScene, encore, newSubject } from './stallStories';

export type Place = 'shop' | 'portrait' | 'cinema' | 'awards' | 'theatre';
export const places: Place[] = ['shop', 'portrait', 'cinema', 'awards', 'theatre'];
export type Voice = 'sully' | 'quiet' | 'grand' | 'friend';
export type Humor = 'gentle' | 'playful' | 'stage';
export const placeNames: Record<Place, string> = {
    shop: '圣诞百货', portrait: '双人肖像馆', cinema: '雪夜电影院', awards: '广场颁奖台', theatre: '街头木偶剧场',
};

export const portraitSlots = ['原型', '表情', '配饰', '手持物'];
export const pieces = [
    ['山兔', '花猫', '小雪鸮'], ['弯弯笑', '睁圆眼', '眨一下'],
    ['绒球帽', '纸王冠', '画家帽'], ['冒泡汽水', '一束冬青', '小喇叭'],
] as const;
export type Look = [number, number, number, number];
export const sitter: Record<Voice, Look> = {
    sully: [0, 2, 2, 0], quiet: [2, 0, 0, 1], grand: [1, 1, 1, 2], friend: [0, 0, 1, 1],
};
export const model: Record<Voice, Look> = {
    sully: [1, 1, 0, 2], quiet: [0, 1, 2, 0], grand: [2, 0, 2, 1], friend: [1, 2, 0, 0],
};

export type Rewrite = 'same' | 'early' | 'swap';
export type Choice = 'play' | 'correct' | 'drop';
export type Extra = 'list' | 'ask' | 'cut' | 'host' | 'decline' | 'accept';
export type Visit = {
    place: Place;
    lead: string;
    result: string;
    prop: string;
    event: string;
    choice: Choice;
    correction?: string;
    rewrite?: Rewrite;
    pair?: [Look, Look];
    frame?: number;
    line?: string;
    detail?: Extra;
};

export interface ShopContext {
    place: Place;
    user: string;
    name: string;
    voice: Voice;
    humor?: Humor;
    first?: Visit;
    previous?: Visit;
    script?: Record<string, string>;
}

export type Draft = {
    page?: number;
    editing?: boolean;
    text?: string;
    mine?: Look;
    changedSlot?: number;
    reason?: number;
    keep?: number;
    paused?: boolean;
    complaint?: number;
    guess?: number;
    split?: boolean;
    side?: number;
    finished?: { visit: Visit; reply: string; interlude: string };
};

export const counter: Record<Place, {
    open: string[]; tabs: string[]; edit: string; suggestion: string;
    early: string; swap: string;
}> = {
    shop: {
        open: ['拉开红绳上的折页', '翻到注意事项', '撕开买家短评的封条'],
        tabs: ['商品标签', '注意事项', '买家短评'], edit: '给商品换个名字',
        suggestion: '随身探店指南', early: '抢写第一条短评', swap: '换价签，把撰稿人列成配套',
    },
    portrait: {
        open: ['封好，一起揭晓'], tabs: ['双人肖像'], edit: '题个合你心意的画名',
        suggestion: '到此一游的两位客人', early: '猜一顶，抢先戴上', swap: '把那顶帽子扣给画家',
    },
    cinema: {
        open: ['沿着虚线撕票', '放映第二格', '放映最后一格'],
        tabs: ['第一格', '第二格', '第三格'], edit: '这幕应该怎么演',
        suggestion: '只拍街景就好', early: '在配音之前先开口', swap: '把镜头转向导演',
    },
    awards: {
        open: ['拆开第一封', '拆开第二封', '启封最后的特别奖'],
        tabs: ['第一封', '第二封', '特别奖'], edit: '亲自改奖名',
        suggestion: '今晚出来走走奖', early: '抢念获奖词', swap: '提前把奖杯交给主持人',
    },
    theatre: {
        open: ['拉开小幕', '看对方演你', '把角色换过来'],
        tabs: ['引子', '即兴戏仿', '轮到你了'], edit: '你希望纸偶怎么说',
        suggestion: '我有自己的演法', early: '先演一遍对方的反应', swap: '交换两只纸偶的位置',
    },
};

export const clean = (s: unknown, n = 44) => typeof s === 'string'
    ? Array.from(s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim()).slice(0, n).join('')
    : '';

export function validLook(v: unknown): v is Look {
    return Array.isArray(v) && v.length === 4 && v.every(i => i === 0 || i === 1 || i === 2);
}

export function isPair(value: unknown): value is [Look, Look] {
    return Array.isArray(value) && value.length === 2 && value.every(validLook);
}

export const firstReview = '买一份，撰稿人陪逛到打烊吗？';
export const secondPageFix = '撰稿人把这一页折了个角，在旁边添上「要不要都行」。';

export function ringBell({ voice, name }: ShopContext, page: number) {
    const fix = ['红笔圈起商品名，在旁边补了一行「仅供想象，请勿当真」。',
        secondPageFix,
        '买家短评下面添上了「本评语只代表买家，买家也可以改口」。'][page - 1];
    const reaction = {
        sully: '叮！尾巴跟着弹了一下。「啧，小满，你还真按啊。好好好，我加一句。」',
        quiet: '铜铃只响了一声。小铅笔已经削好了。「这儿？」',
        grand: '「投诉成立。现责令撰稿人当场修订，由我亲自监督我自己。」',
        friend: `叮！${name}把铜铃往你这边又推了推。「对，我也想说这条。」`,
    }[voice];
    return reaction + fix;
}

export function scene(ctx: ShopContext) {
    const local = localScene(ctx);
    const result = { ...local };
    if (!ctx.previous) {
        for (const k of Object.keys(local) as Array<keyof typeof local>) {
            result[k] = clean(ctx.script?.[k], k === 'title' ? 52 : 500) || local[k];
        }
    }
    return result;
}

export function lookOf(ctx: ShopContext, draft: Draft): [Look, Look] {
    const you: Look = [...sitter[ctx.voice]];
    const them: Look = [...(draft.mine ?? model[ctx.voice])];
    if (draft.changedSlot !== undefined) {
        const i = draft.changedSlot;
        you[i] = (you[i] + 1) % 3;
    }
    return [you, them];
}

export function portraitReason(look: Look, i: number) {
    return [
        ['柜子那么矮，非要有一双长耳朵从上头冒出来，才好找你。', '这张纸没有地方写名字。我想画个会自己蘸墨签名的尾巴。', '外头全是雪。我想让你藏进去，留两点眼睛给我找。'],
        ['画的时候想逗你笑，试了几次，先把画里的你逗笑了。', '正好能在眼睛里安下橱窗那两盏黄灯。', '合照总要有人眨一下眼，刚才我抽签，你抽中了。'],
        ['我试过了，走一步弹两下。隔着一条街都能看见那个球。', '做了三次才让它立稳。最早那顶被我折成了薯条盒。', '帽子大一点，塞得下画馆送的那支短铅笔。'],
        ['瓶里有一串气泡，仔细看，最上面那颗是方的。我故意的。', '要是两张画分开了，留一片叶子在我那边，就知道哪两张是一对。', '画里没声音。想跟你说话，得给你个能喊我回来的。'],
    ][i][look[i]];
}

export function stageLine(ctx: ShopContext, draft: Draft) {
    return clean(draft.text) || {
        sully: '喂，小满，看好了。这段我修……等下，谁把我也缝这儿了？',
        quiet: '线给我。你先演，我跟着。',
        grand: '请诸位移步后台，观赏一场罕见的现场抢修。',
        friend: '要不我来当那个坏掉的？这个我会。',
    }[ctx.voice];
}

export function partAt(s: ReturnType<typeof scene>, i: number) {
    return [s.part1, s.part2, s.part3][i];
}

function accepted(ctx: ShopContext, d: Draft, extra?: Extra): Visit {
    const { place, name } = ctx;
    const { title, lead, result } = scene(ctx);
    const base: Visit = { place, choice: 'play', lead, result, prop: '', event: '', ...(extra && { detail: extra }) };
    switch (place) {
        case 'shop':
            if (d.complaint) {
                const label = counter.shop.tabs[d.complaint - 1];
                return { ...base, prop: extra === 'list' ? '双人装吊牌' : `「${title}」标签`,
                    event: `你按响铜铃，投诉了${label}，${extra === 'list' ? '还把撰稿人列上了货架' : '最后收下了改过的标签'}` };
            }
            if (extra === 'accept') return { ...base, prop: `「${title}」标签`, event: '你确认了商品名，收下这枚吊牌' };
            return extra === 'list'
                ? { ...base, prop: '双人装吊牌', event: `你把撰稿人${name}也列上了货架` }
                : { ...base, prop: `「${title}」标签`, event: '你收下了这张标签，还当面找撰稿人理论了一回' };
        case 'portrait': {
            const pair = lookOf(ctx, d);
            const i = d.changedSlot;
            const event = i === undefined
                ? `你给${name}画了一只戴${pieces[2][pair[1][2]]}的${pieces[0][pair[1][0]]}`
                : `揭晓后，你把自己那张画的${portraitSlots[i]}换成了${pieces[i][pair[0][i]]}`;
            return { ...base, pair, prop: '一对袖珍肖像', event };
        }
        case 'cinema': {
            const keep = d.keep ?? 0;
            const frame = extra === 'cut' ? (keep + 1) % 3 : keep;
            const event = extra === 'cut' ? `你剪掉第${keep + 1}格，留下第${frame + 1}格` :
                `你${extra === 'ask' ? '追问了导演，又' : ''}留下了第${frame + 1}格胶片`;
            return { ...base, frame, line: partAt(scene(ctx), frame), prop: `《${title}》第${frame + 1}格胶片`, event };
        }
        case 'awards':
            if (extra === 'decline') return { ...base, prop: '空白绶带', event: '你婉拒领奖，带走一截没印字的绶带', lead: '主持人轻轻掀开绒盒。', result: '一截绶带安静地滑出盒子，奖章留在了台上。' };
            return extra === 'host'
                ? { ...base, prop: '临场发挥奖章', event: '你把临场发挥奖反颁给了主持人', line: '谢谢今天肯来听我念稿的这一位。' }
                : { ...base, prop: `「${title}」奖章`, event: '你拆完三封信，留下了最后一枚奖章', line: '谢谢颁奖的人，还给我留了个压轴。' };
        case 'theatre': {
            const line = stageLine(ctx, d);
            return { ...base, prop: '换了角色的纸偶', event: `你扮作${name}，在小舞台上接了一句戏`, line };
        }
    }
}

export function finish(ctx: ShopContext, d: Draft, choice: Choice, extra?: Extra): Draft {
    const { place, voice } = ctx;
    // Boundary transitions replace the whole draft. Never carry the rejected exhibit,
    // response, free input, or even a generated "drop" which could quote it.
    if (choice === 'drop') return { finished: newSubject(ctx) };
    if (choice === 'correct') {
        const correction = clean(d.text) || counter[place].suggestion;
        const { lead, result, prop, event, line } = [
            { lead: '改好的吊牌到了印台边。', result: '章落在新标签背面，正面只留你的字。', prop: '手写标签', event: '你亲自改了商品名' },
            { lead: '新题签放到了相框边。', result: '纸页展开，你起的画名沿着画框排成一道小拱门。', prop: '题名小像', event: '你给双人画重新题了名' },
            { lead: '改过的字幕条滑进了放映机。', result: '银幕上只出现了你写的那行字。', prop: '字幕胶片', event: '你重写了这一格的字幕' },
            { lead: '新奖名写好了，绒盒也打开了。', result: '刻字机照你的意思，逐字刻好一枚新奖章。', prop: '新奖章', event: '你改了颁奖词封面上的奖名', line: '今晚的奖，名字由我自己定。' },
            { lead: '新台词交给了提词员。', result: '小幕打开，这次一字不差，照着你写的演。', prop: '改过词的纸偶', event: '你亲自给纸偶换了台词' },
        ][places.indexOf(place)];
        const visit: Visit = { place, choice, correction, lead, result, prop: `${prop}「${correction}」`, event: `${event}「${correction}」`,
            ...(line && { line }), ...(place === 'portrait' && { pair: lookOf(ctx, d) }) };
        const reply = { sully: '嗯，我猜错了。小满，这次听你的。', quiet: '猜错了。按你的来。', grand: '更正生效。新稿照录。', friend: '好，我把刚才那份收走。就用你写的。' }[voice];
        return { finished: { visit, reply, interlude: localScene(ctx).interlude } };
    }
    const s = scene(ctx);
    const visit = accepted(ctx, d, extra);
    const reply = extra === 'accept' ? '「那就这么定了。」红绳绕在纸角，撰稿人悄悄多打了一个结。'
        : extra === 'list' ? `${ctx.name}撕来一张空签，挤进你的那格。纸架塌了一层。店员默默把「限重一位」翻成「两位请去底层」。`
        : extra === 'ask' ? `「刚才在看什么？在等你看过来。想知道这段好不好笑，结果光顾着看你，差点把下一卷放反。」${ctx.name}悄悄把倒过来的卷盘翻正了。`
        : extra === 'cut' ? '咔嚓。少掉的那格落进铁皮盒，放映员把紧接着的一格裁给了你。'
        : extra === 'host' ? `${ctx.name}端着奖盘绕了一圈，把盘子搁好，才腾出空来当获奖人。`
        : extra === 'decline' ? '「好，那就不颁。」台上的追光移开，照向远处飘起的雪。'
        : place === 'theatre' && clean(d.text) ? `${ctx.name}让自己的纸偶认认真真地照你写的念了一遍，碰到句尾，偷偷鞠了个躬。`
        : s.play;
    return { finished: { visit, reply, interlude: s.interlude } };
}

export function prediction(ctx: ShopContext) {
    const { previous, voice, place } = ctx;

    const plan = previous?.choice === 'drop' ? '先把灯打开' : {
        shop: '先写评语', portrait: '自己先戴一顶帽子', cinema: '抢在我前面说旁白',
        awards: '先念获奖词', theatre: '先来演我',
    }[place];
    return (previous?.choice === 'play' && clean(ctx.script?.guess, 145)) || {
        sully: `「小满，我猜你要${plan}。等下，我先扶稳这个，万一你真来呢。」`,
        grand: `「容我在此大胆预言，阁下要${plan}。猜错就罚我替门口的雪人报幕。」`,
        quiet: `「我猜，你要${plan}。」`,
        friend: `「我猜你打算${plan}。我先把地方给你空出来。」`,
    }[voice];
}

export function rewrite(ctx: ShopContext, d: Draft, change: Rewrite): Draft {
    const old = ctx.previous!;
    const { place, voice, name } = ctx;
    const early = change === 'early';
    const same = change === 'same';
    const blocked = old.choice === 'drop';
    const { lead, choice, correction } = old;
    const fromScript = (key: string) => choice === 'play' && clean(ctx.script?.[key], 320);
    const prior = { place, lead, choice, rewrite: change, ...(correction && { correction }) };
    let visit: Visit;
    if (same) {
        visit = { ...old, rewrite: change };
    } else if (blocked) {
        visit = { ...prior, prop: early ? '亮起的小灯' : '蓝灯罩',
            event: early ? '你先按亮了台灯' : '你替台灯换了个蓝罩子',
            result: early ? '你抢先按亮台灯。灯下多了两个挨在一起的影子。' : '你换上蓝罩子，满桌都泛起了浅蓝的光。' };
    } else {
        const text = clean(d.text);
        let prop = '', event = '', line = '', pair: Visit['pair'];
        switch (place) {
            case 'shop':
                line = early ? text || firstReview : '配套商品 · 撰稿人一个';
                prop = early ? '第一张手写短评' : '双人套装价签';
                event = early ? '你在盖章前抢到了第一条短评' : '你抢在盖章前把撰稿人也列成了配套商品';
                break;
            case 'portrait': {
                const [you, them] = isPair(old.pair) ? old.pair : lookOf(ctx, {});
                const hat = d.guess ?? 0;
                const mine: Look = [...you];
                const theirs: Look = [...them];
                if (early) {
                    mine[2] = hat;
                    event = `你抢先戴了${pieces[2][hat]}，画家选的是${pieces[2][you[2]]}`;
                    line = hat === you[2] ? '两顶一样的帽子摞到了一起，帽檐一下低了半截。' : '一揭开，两顶完全不一样的帽子挤在小相框里。';
                } else {
                    theirs[2] = hat;
                    mine[2] = them[2];
                    event = `你把${pieces[2][hat]}换给画家，自己戴上画家那顶${pieces[2][them[2]]}`;
                }
                pair = [mine, theirs];
                prop = early ? '抢先戴帽的肖像' : '换过帽子的双人画';
                break;
            }
            case 'cinema':
                prop = early ? '现场配音的胶片' : '导演特写';
                event = early ? '你抢在导演之前给电影配了音' : '你把镜头转向导演，留下了一张特写';
                line = early ? text || '请注意，画面外有一位导演正在偷偷看观众。' : '本片导演首次出镜';
                break;
            case 'awards':
                prop = early ? '附手写获奖词的奖章' : '主持人的奖杯';
                event = early ? '你抢在颁奖前念完了获奖词' : '你抢先把奖杯交到了主持人那边';
                line = early ? text || '感谢主持人，暂时还不知道我替谁领奖。' : '今天我也领了一次奖。';
                break;
            case 'theatre':
                prop = early ? '抢了开场的纸偶' : '互换位置的纸偶';
                event = early ? `你在开幕前先演了${name}` : '你把两只纸偶的位置对调了';
                line = early ? text || (choice === 'correct' ? '今天这场戏，请从我这边开始。' : stageLine(ctx, d)) : '这场戏，换边演。';
                break;
        }
        const result = fromScript(change) || encore(ctx, early);
        visit = { ...prior, event, prop, result, ...(line && { line }), ...(pair && { pair }) };
    }
    const reply = fromScript(early ? 'match' : 'miss') || (early ? {
        sully: '「我就说吧！等会儿，我刚才押的哪边？」', quiet: '「猜到了。」这次，声音里有点笑意。',
        grand: '「果然！请容我为阁下的先见之明鼓一次掌。」', friend: '「真来了。就等你这一下呢。」',
    } : {
        sully: '「草。小满，上一回那个我也没料到有这一手。」', quiet: '「猜错了。」停了一下。「挺好。」',
        grand: '「愿赌服输。门口那位戴萝卜的先生，请准备登场。」', friend: '「还以为我猜对了呢。再来一次我还得猜错。」',
    })[voice];
    const interlude = same ? fromScript('same') || `${name}特意等了一会儿，才说，「刚才有那么一小会儿，我还真以为你要动了。」` : '';
    return { finished: { visit, reply, interlude } };
}
