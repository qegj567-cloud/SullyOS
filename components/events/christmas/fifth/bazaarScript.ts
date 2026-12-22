import type { StoreText } from './catalog';

// 插画按商品文案在本机匹配。旧票根仍可读取当时的外壳。
export const skins = {
    press: /盖章|印章|印泥|签字|签发|执照|证书|认证|审批|通行证|许可|封官|任命/,
    clock: /闹钟|钟表|时钟|秒表|计时|准时|迟到|时间|清晨|叫醒|起床|睡眠|早起|熬夜|明天|昨天/,
    radio: /广播|收音|电台|声|回音|收听|悄悄话|频道|调频|耳语|传话|音乐|唱片/,
    jar: /玻璃|瓶|密封|寄存|收藏|储存|保存|雪花|糖果|蜂蜜|星光/,
    tin: /罐头|易拉罐|拉环|保鲜|速食|开盖|汽水|开罐|午餐|咖啡/,
    box: /盒|礼物|礼品|礼券|快递|邮寄|包裹|惊喜|礼包|包邮|包办|拆封/,
} as const;
export type Skin = keyof typeof skins;
export const skinKeys = Object.keys(skins) as Skin[];
const isSkin = (s: string): s is Skin => skinKeys.includes(s as Skin);

export const bazaarPrompt = `两件商品，A 以玩家为原型，B 以你自己为原型。它们可以互相需要、互相嫌弃，也可以对同一件事有截然不同的理解。两款都值得单独读完。B 也要有你的品味和立场，别只当作给 A 配套的安慰品。
title 到 receipt 属于 A，peer 开头的字段属于 B。互评区是两件商品各自署名的一星短评和对话，不加说话人标签。玩家最后能任选一款退回，两种回执分别成立，别提前替玩家决定。`;

export const bazaarFields = {
    trial:'按下试用键时现场发生的一小段事',
    peerTitle:'B 的商品名，18字内', peerPrice:'B 的开价，10字内',
    peerPitch:'B 的橱窗承诺', peerOrigin:'你亲笔写的 B 款发明手记，允许自作主张',
    peerManual:'B 如何运作，有什么讲究', peerTrial:'按下 B 的试用键，现场可见的结果',
    peerReview:'另一位顾客给 B 的一星评价', peerReply:'B 的售后答复，给出顾客没说的情况',
    peerAppeal:'B 的申诉按钮，10字内', peerReceipt:'B 的处理回执',
    roastA:'商品 A 给 B 的一星短评', roastB:'商品 B 给 A 的一星短评，各有各的关切',
    comebackA:'当面对质，A 接过 B 的话', comebackB:'B 的回应，能看出它真正在乎什么',
    verdictA:'选退 A，柜台接下来怎样处理', verdictB:'改退 B 时的另一种后续',
};

// 老票根只有第一件。缺字段只缺一件或一场互评，不让旧存档、首件商品和整批其他店铺一起失效。
export function parseBazaarExtras(read: (field: string, limit: number) => string | null): StoreText {
    const out: StoreText = {};
    for (const key of ['shell', 'peerShell']) {
        const skin = read(key, 8);
        if (skin && isSkin(skin)) out[key] = skin;
    }
    for (const key of Object.keys(bazaarFields)) {
        const text = read(key, /^peer(Title|Price|Appeal)$/.test(key) ? 48 : 420);
        if (!text) continue;
        out[key] = text;
    }
    return out;
}
