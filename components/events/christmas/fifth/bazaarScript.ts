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
