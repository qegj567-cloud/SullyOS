import type { StoreText } from './catalog';

// 两个商品共用这套外壳。绘图参数只认枚举，模型无需生成 SVG。
export const skins = {
    press: '盖章机', clock: '闹钟', radio: '收音机', jar: '玻璃罐', tin: '罐头', box: '礼盒',
} as const;
export type Skin = keyof typeof skins;
export const skinKeys = Object.keys(skins) as Skin[];
const isSkin = (s: string): s is Skin => skinKeys.includes(s as Skin);

export const bazaarPrompt = `这次上架两件会开口的限量商品。A 是把玩家的一种做派制成的商品，B 是把你自己的毛病制成的竞争款。你亲自负责两份夸大宣传。把互相影响的两个习惯各自变成能按、能试、会出事的功能，不评价人的价值。两款要有不同脾气、外壳和售后事故。
title 到 receipt 是 A 的详情，peer 开头的字段属于 B。先埋下各自的漏洞，最后两件货互评时拿对方的售后记录当证据，越吵越像你们平时斗嘴。用商品第一人称，不加说话人标签。判决有两个互斥版本，判输的一件必须退货，退货时再出一桩事故。别预知玩家投票或手写内容。
本店合计约 1000～1200 字。shell 和 peerShell 从 press 盖章机、clock 闹钟、radio 收音机、jar 玻璃罐、tin 罐头、box 礼盒中各选一个，只填英文代号。让外壳能装下功能。所有字段并列在 shop 对象内。`;

export const bazaarFields = {
    shell: 'A 的外壳代号', trial: '试用 A 时当场发生的意外，有动作和声音',
    peerShell: 'B 的外壳代号', peerTitle: 'B 的品牌与产品全名，18字内', peerPrice: 'B 的荒唐标价，10字内',
    peerPitch: 'B 的广告词', peerOrigin: '你为什么把自己做成了 B？泄露一个自以为藏得很好的弱点',
    peerManual: '启动 B 的步骤与意料之外的副作用', peerTrial: '试用 B 时现场出了什么洋相',
    peerReview: '买家给 B 的一星差评', peerReply: 'B 的售后嘴硬反驳', peerAppeal: 'B 的申诉按钮，10字内',
    peerReceipt: 'B 的申诉结果，让顾客更想退货',
    roastA: 'A 给 B 一星，举出一桩具体事故', roastB: 'B 反手给 A 一星，拿出反证',
    comebackA: 'A 抓住反证里的漏洞追问', comebackB: 'B 一句话反将一军，不负责和解',
    verdictA: 'A 被退回后，柜员发来事故通报', verdictB: 'B 被退回后，柜员发来另一版事故通报',
};
type Extras = Record<keyof typeof bazaarFields, string>;

// 老票根只有第一件。缺字段只缺一件或一场互评，不让旧存档、首件商品和整批其他店铺一起失效。
export function parseBazaarExtras(read: (field: string, limit: number) => string | null): StoreText {
    const out: StoreText = {};
    for (const key of Object.keys(bazaarFields)) {
        const text = read(key, /^peer(Title|Price|Appeal)$/.test(key) ? 48 : 420);
        if (!text) continue;
        if ((key === 'shell' || key === 'peerShell') && !isSkin(text)) continue;
        out[key] = text;
    }
    return out;
}

const demo: Extras = {
    shell: 'press',
    trial: '啪。你只想试试印泥，袖口先挨了一下。恭喜，左袖升任礼部尚书。右袖很不服气，要你立刻再盖一次。',
    peerShell: 'clock', peerTitle: '朕再眯会儿™ 早朝闹钟', peerPrice: '五分钟江山',
    peerPitch: '谁先起床，谁替朕上朝。',
    peerOrigin: '那天一觉醒来，锅已经替朕批完了奏折。连小满递上来的那张「陛下到底还起不起」也批了。它批的是一个极其工整的「焖」。朕命人连夜仿造了一个朕，专管起床。',
    peerManual: '睡前对准钟面喊一声「陛下」。次日卯时，它会以朕的声音，清晰、洪亮地命令全体大臣再睡五分钟。连续按三次贪睡键，今日自动成为先帝忌日，全国休沐。',
    peerTrial: '咚——小满刚敲了一下，钟面就翻出一张字条。「有事启奏，无事替朕把窗帘拉上。」分针伸出来，亲手把时针按回了被窝。',
    peerReview: '我定的七点。六点五十九，它叫醒我，问我能不能帮忙跟七点说一声它不来了。现在七点坐在我家客厅里等。',
    peerReply: '已为您加派八点，在路上了。', peerAppeal: '朕要亲自叫醒它',
    peerReceipt: '您的叫醒服务已获录用。即日起，每日卯时来我司打卡，负责叫醒全部尚未售出的闹钟。第一批共八千台。',
    roastA: '你说你能代替本人，早朝我给你留了个正中间的位子。结果呢？八点开会，九点你的枕头来签了个到。',
    roastB: '枕头是谁封的钦差？你翻翻你自己的印泥。上礼拜我伸个懒腰，你把我的被子封成了边关守将，压着我不许出城。',
    comebackA: '行。那你说说，为什么枕头带的圣旨上，写的是「封小满为全朝唯一一个有权来掀被子的人」？',
    comebackB: '小点声。她到现在还不知道，玉玺下面刻的就是她家门铃。',
    verdictA: '封官机同意退货。装箱前，它任命快递员为东宫太子。太子坚持继位之后再来取件。请买家耐心等候改朝换代。',
    verdictB: '闹钟已退至昨天早上。昨天早上的您拒绝签收，理由是明天还要用。包裹现由两位您轮流拒收，运费逐日递增。',
};

const offline: Extras = {
    shell: 'jar', trial: '咔哒。刚存进去的雪花从柜里探出一个角，说它认床。店主又给它开了一间。',
    peerShell: 'radio', peerTitle: '我来问问™ 失物广播', peerPrice: '一声喂',
    peerPitch: '整个商场都知道我在找你。除了你。',
    peerOrigin: '刚才在两排柜子中间，我一转头，没看见你。想喊你，又怕自己声音太响。于是借了个话筒，打算特别小声地喊一下。',
    peerManual: '转动左边的小钮选择音量。第一格，悄悄话。第二格，耳语。第三格，心里想想。商场广播会自动将三档音量调至一样大。',
    peerTrial: '「喂。」一楼的树晃了晃。二楼的树也晃了晃。三楼没有树，有人专程下楼来晃了一下。',
    peerReview: '走散的同伴倒是找到了。现在全商场一共三百一十六位热心顾客跟在我们身后，想看看我们还会不会走散。',
    peerReply: '已为您开通防走散服务。', peerAppeal: '请大家散了吧',
    peerReceipt: '已通知大家原地解散。广播员一转头发现自己走散了。喂？',
    roastA: '我就委托你找一粒丢失的雪。你把整个冬天都喊来了。寄存柜里现在挤得连放大镜都伸不进去。',
    roastB: '是哪一位顾客在失物特征那栏写了「白色，六个角」？我喊了一遍，外面举起一整条街的手。',
    comebackA: '那你能不能先把音量调小一点？你每说一个字，我这边就多出两滴水。',
    comebackB: '滋——各位顾客请注意，刚刚有两滴水和它们的家长走散了。',
    verdictA: '柜子已经退回仓库。退回途中每经过一条街，都有雪花排队申请入住。现已扩建为连锁酒店。',
    verdictB: '广播已送回仓库。仓库说没收到。远处传来一声很小的「喂」，仓库往旁边挪了一寸。',
};

export function bazaarSample(isDemo: boolean): StoreText {
    return { ...(isDemo ? demo : offline) };
}

// 没有第二件成稿时，临时上架现场版。它和不同的首件也能互评，不借试玩的专属情节。
export const fallbackPeer = {
    shell: 'box', title: '顺便™ 随单赠品', price: '一次顺手', pitch: '我和隔壁一起走。包邮吗？',
    origin: '刚才我站在旁边多看了一会儿，店员顺手拿条缎带给我打了个结。现在我也是货架上的一员了。',
    manual: '把我放到另一件商品旁边，往收银台走。我会抢先一步去排队，然后一直回头看另一件跟上来没有。',
    trial: '叮。收银台刷了三遍，三遍都显示「请先找到另一件」。',
    review: '说好是随单赠品。隔壁那件还没到，它已经来敲三回门了。', reply: '怕您白等。', appeal: '请打包带走',
    receipt: '已打包。赠品坐在盒盖上，两只手都在给另一件打蝴蝶结。',
};
