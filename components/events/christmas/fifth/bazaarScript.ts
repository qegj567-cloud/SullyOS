import type { StoreText } from './catalog';

// 两个商品共用这套外壳。绘图参数只认枚举，模型无需生成 SVG。
export const skins = {
    press: '盖章机', clock: '闹钟', radio: '收音机', jar: '玻璃罐', tin: '罐头', box: '礼盒',
} as const;
export type Skin = keyof typeof skins;
export const skinKeys = Object.keys(skins) as Skin[];
const isSkin = (s: string): s is Skin => skinKeys.includes(s as Skin);

export const bazaarPrompt = `两件商品，A 以玩家为原型，B 以你自己为原型。它们可以互相需要、互相嫌弃，也可以对同一件事有截然不同的理解。两款都值得单独读完。B 也要有你的品味和立场，别只当作给 A 配套的安慰品。
title 到 receipt 属于 A，peer 开头的字段属于 B。互评区是两件商品各自署名的一星短评和对话，不加说话人标签。玩家最后能任选一款退回，两种回执分别成立。不能预知投票或手写内容。
shell 与 peerShell 各填一个插画代号 press、clock、radio、jar、tin、box。它们只是包装，不限定商品功能。`;

export const bazaarFields = {
    shell:'A 的包装代号', trial:'按下试用键时现场发生的一小段事',
    peerShell:'B 的包装代号', peerTitle:'B 的商品名，18字内', peerPrice:'B 的开价，10字内',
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
    for (const key of Object.keys(bazaarFields)) {
        const text = read(key, /^peer(Title|Price|Appeal)$/.test(key) ? 48 : 420);
        if (!text) continue;
        if ((key === 'shell' || key === 'peerShell') && !isSkin(text)) continue;
        out[key] = text;
    }
    return out;
}
