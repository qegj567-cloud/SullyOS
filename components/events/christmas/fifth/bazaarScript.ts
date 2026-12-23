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

export const bazaarPrompt = `A 款像玩家，B 款像你。你想拿对方打趣，也让对方逮住机会笑你。想想自己有什么习惯，别人一指出来你就忍不住想狡辩。两件分开卖都能看出各自的性子，别把 B 做成专门解决 A 的麻烦的工具。
title 到 receipt 和 trial 属于 A，peer 开头的字段属于 B。每栏多让人看见一点新鲜事。互评区能直接打开，两件商品亲自开口，按 A、B、A、B 说四句，不加说话人标签。玩家最后能任选一款退回，两种回执分别成立。`;

export const bazaarFields = {
    trial:'当场试用 A，柜台上发生的一小段事',
    peerTitle:'B 的品名，一听就知道是什么，18字内', peerPrice:'B 的标价，10字内',
    peerPitch:'一句招徕，说清 B 干什么最像你', peerOrigin:'发明人手记。你为什么偏要把 B 做成这样',
    peerManual:'怎么用才能让 B 心甘情愿地干活', peerTrial:'当场试用 B，旁人都看见了什么',
    peerReview:'买家给 B 的一星评价，亲口说说哪一点实在受不了', peerReply:'商家替 B 辩解，给出新情况',
    peerAppeal:'买家继续申诉的按钮，10字内', peerReceipt:'B 这单最后怎么处理，写实际结果',
    roastA:'A 给 B 一星。亲口抱怨和它待在一起有多难', roastB:'B 也给 A 一星，B 有自己的委屈',
    comebackA:'当面对质，A 对 B 刚才那句有什么要说的', comebackB:'B 接话，说出自己真正在乎的那一点',
    verdictA:'退 A 时柜台上发生的事', verdictB:'如果退 B，场面又有什么不同',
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
