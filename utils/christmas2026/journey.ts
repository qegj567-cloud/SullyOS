/** 雪夜邮路。每夜三章，一次只翻一张；模型只写角色对白，路线和结算完全在本机。 */
export type Side = 0 | 1;
export type Meters = [number, number, number];
export const meterNames = ['灯火', '暖意', '铃声'] as const;
export const chapters = ['没有地址的信', '街角的岔路', '零点投递'] as const;

export const endings = {
    lights: ['一条星河', '信在街灯下展开。山坡上的窗一扇接一扇亮起，每家都往雪地里照出一小段路。你们走到街尾，回头看，脚印也连成了星河。'],
    lantern: ['口袋里的月亮', '信纸折出一盏小灯。你偷偷放进对方的口袋，走过两条街，自己的口袋却亮了。里面多了一张小纸条。「这一段换我送你。」'],
    feast: ['多一副碗筷', '信变成一张长桌布。每来一个人，桌布就多展开一截，连末班车的列车长也赶上了。最后一颗草莓切了两半，放进你们的盘子。'],
    cocoa: ['两杯半糖', '信背面写着热可可的方子。你们只放了一半糖。喝完，把纸一折，两个杯印正好挨在一起。一人添一只耳朵，画成了一只熊。'],
    choir: ['小镇合唱团', '信纸抖开，落下一串音符。第一遍全镇都跑了调。第二遍你们干脆跟着街角的小狗唱。它一停，整条街笑出了声。'],
    midnight: ['迟到一分钟', '信纸轻轻托住钟摆，小镇的时钟晚走了一分钟。你们用这分钟试了七种口气说「圣诞快乐」。第八种刚开口，谁也绷不住了。'],
    window: ['第十二扇窗', '第十三声很轻，像指尖叩了下玻璃。烛光穿过信纸，照出两种笔迹。你写的是「这边还有个位子」，另一行是「我也给你留了」。原来，你们一直在给彼此送信。'],
} as const;
export type Ending = keyof typeof endings;
export const ordinary = ['lights', 'lantern', 'feast', 'cocoa', 'choir', 'midnight'] as const;
export const clues = ['透明邮票上，灯芯画了两根。', '信纸对折，两个杯印才会碰在一起。', '第十二响之后，还要等一声回音。'] as const;
export const meterHints = ['让灯火最亮', '让暖意最高', '让铃声最响'] as const;
export interface ChristmasJourney {
    found: Ending[];
    path: Side[];
    ending: Ending;
    /** 收录已经读过的本局角色句子，旧档可缺省。 */
    lines?: string[];
}
export const collected = (raw: unknown): Ending[] => Array.isArray(raw)
    ? [...new Set(raw.filter((v): v is Ending => typeof v === 'string' && Object.prototype.hasOwnProperty.call(endings, v)))]
    : [];
export const hasClue = (found: Ending[], i: number) => found.includes(ordinary[2*i]) || found.includes(ordinary[2*i+1]);
export const canOpenWindow = (found: Ending[]) => clues.every((_, i) => hasClue(found, i));

export type Illustration = 'letter' | 'train' | 'sleigh' | 'bread' | 'star' | 'bell' | 'lamp' | 'tree' | 'cup' | 'window' | 'music' | 'mitten';
export type Choice = readonly [label: string, delta: Meters];
export interface NightCard {
    id: string;
    art: Illustration;
    title: string;
    scene: string;
    voice: string;
    choices: [Choice, Choice];
}
const card = (id: string, art: Illustration, title: string, scene: string, voice: string, left: Choice, right: Choice): NightCard =>
    ({ id, art, title, scene, voice, choices: [left, right] });

// +2 / −1 的取舍。终点的一张牌决定把礼物分给全镇，还是留给两个人。
const light: Meters = [2,-1,0], warm: Meters = [0,2,-1], ring: Meters = [-1,0,2];
const lamp: Meters = [2,0,-1], hug: Meters = [-1,2,0], song: Meters = [0,-1,2];
const start = card('letter','letter','没写地址的信','平安夜，门缝里滑进一封信。收件人栏只画了一扇窗。信封沾着面粉，邮戳却来自北站。','咱俩临时当一回邮差？',['去北站',ring],['去面包房',warm]);
const station = card('platform','train','末班车','北站就剩最后一班车。列车长瞧了瞧邮戳，递来一张车票。票背也画着那扇窗。','两个人一张票？那咱俩得挤挤。',['借灯照车票',light],['跳上末班车',song]);
const bakery = card('bakery','bread','第一炉星星','面包师一眼就认出了信封上的面粉。他把一盘星星饼干推过来，最小的那颗眨了眨眼。','刚才眨眼那颗，你也看见了吧？',['分给排队的人',hug],['带走发光那颗',lamp]);
const parcel = card('parcel','mitten','长椅下的包裹','车票透出一条虚线，直指站台长椅。椅子底下有双手套，一根红线连着两只，中间串了颗铃。','线好短啊。你迈左脚还是右脚？',['一人戴一只',warm],['摇响小铃铛',ring]);
const tunnel = card('tunnel','lamp','穿过隧道','末班车钻进隧道，前面传来三声哨响。列车长递来一根拉绳，又指指手里的信号灯。','三声。记住了没？短、短、长。',['拉响汽笛',ring],['闪三下信号灯',lamp]);
const tray = card('tray','cup','空掉的托盘','拿到最后一块饼干的小孩，回赠了一壶热可可。壶上刻着一行小字，壶嘴一个劲儿往杯子边蹭。','别急别急，杯子还没摆好呢。',['借街灯读小字',light],['先倒两杯',hug]);
const crumb = card('crumb','star','黄油星座','那颗小星星一路往外撒饼干屑。雪地上的光点连成一条路，怎么看都像一行五线谱。','它还知道在哪儿停一拍。',['沿着星屑走',lamp],['照着光点哼',song]);
export const actTwo = [
    card('music','music','雪人指挥家','雪人指挥家举着树枝，冻在了半空。','难怪他们一直唱「啊——」。',['接过指挥棒',ring],['替它暖暖手',warm]),
    card('tree','tree','树顶空了一格','圣诞树顶空了一格。孩子们托起一颗星和一只铜铃。','你来挑，我扶梯子。',['点一颗星',light],['系上铜铃',song]),
    card('bell','bell','屋檐上的回音','玩具店里，一列载着信的小火车冻在半路，车轮还在空转。','小声点。听，司机在按喇叭。',['哈气暖轨道',hug],['借路灯融雪',light]),
    card('lamp','lamp','巡夜人的邀请','巡夜人摘下最后一盏灯，问怎么给晚归的人引路。','雪这么大，得让人找得着。',['照亮巷口',lamp],['挂上报平安的铃',ring]),
    card('buns','bread','太长的围巾','面包师从楼上放下一条面包形的长围巾，围巾尾巴还在半空打着拍子。','这条够围半条街。咱俩先试试？',['裹着一起走',warm],['牵起大家唱歌',song]),
    card('ferry','sleigh','河边的雪橇','邮差的雪橇陷进雪堆里。驯鹿看了一眼你们的信，朝钟楼拱拱鼻子。','它倒是认路。可咱们怎么过去？',['帮忙推一把',hug],['举灯找条平路',lamp]),
    card('chorus','music','谁在接唱','河对岸的歌声从钟楼传来，偏偏空出最后一个高音。','这声我够不着。要不一起？',['一起接唱',ring],['用两盏灯应答',light]),
];
export const actThree = [
    card('lit','lamp','灯下的水印','灯一照，信封上透出一行水印。「给今夜还醒着的人。」','这地址写得也太大了。咱俩也算吧？',['点亮沿街的灯',lamp],['挨家敲门',warm]),
    card('steam','cup','热气里的字','可可摊的热气一熏，信封显出字来。「给今夜还醒着的人。」','两杯？你看还有多少家没睡。',['挨家分可可',hug],['敲响送餐铃',ring]),
    card('strike','bell','钟楼的密语','信封跟着钟摆一开一合，吐出几个字。「给今夜还醒着的人。」','嘘。好像有人也在跟着数。',['再敲一声',song],['照亮钟面',light]),
    card('blue','window','一扇蓝窗','街角的蓝窗结满了霜，窗框的缺口跟信封上画的一模一样。','等一下，别全擦掉。给我留一块。',['留下掌心印',warm],['挂一盏星灯',lamp]),
    card('red','window','一扇红窗','街角的红窗透出一支曲子。窗框上缺了一角，和信封上的画分毫不差。','这首我会。就是老忘最后一句。',['应和两声',ring],['靠窗坐一会儿',hug]),
    card('deliver','letter','最后一枚邮票','一枚透明邮票落在信封上。左边画着整条街，右边只有两个小小的背影。','最后一下，咱俩一起按。',['送给整座小镇',[0,0,0]],['留给我们两人',[0,0,0]]),
];
const last = card('secret','window','第十二声以后','邮票上浮出两根灯芯。把信纸对折，两个杯印正好圈住窗扣。第十二声钟响过去了。','别急着松手。你听，另一边……',['照常投递',[0,0,0]],['并排点灯，等回音',[0,0,0]]);
export function metersFor(path: Side[]): Meters {
    let value: Meters = [4,4,4];
    const history: Side[] = [];
    for (const pick of path.slice(0, 8)) {
        value = applyChoice(value, cardAt(history, value).choices[pick]);
        history.push(pick);
    }
    return value;
}
export function applyChoice(value: Meters, [,delta]: Choice): Meters {
    return value.map((n,i) => Math.max(0, Math.min(9, n + delta[i]))) as Meters;
}
// 同分优先本局最近一次主动增加的值。
export function leader(value: Meters, path: Side[]): number {
    const max = Math.max(...value);
    const candidates = value.map((v,i) => v === max ? i : -1).filter(i => i >= 0);
    if (candidates.length === 1) return candidates[0];
    for (let n = Math.min(path.length, 8)-1; n >= 0; n--) {
        const prev = path.slice(0,n);
        const raised = cardAt(prev, metersFor(prev)).choices[path[n]][1].findIndex(v => v > 0);
        if (candidates.includes(raised)) return raised;
    }
    return candidates[0];
}
// 同一处场景从不同路口进入时，首句保留上一步的结果。导出的原牌不会被改写。
const arrive = (next: NightCard, lead: string): NightCard => ({ ...next, scene: lead + next.scene });

const squareRoutes = [
    [[0, '你们同手同脚走到了广场。'], [1, '手套里的铃唤醒了一棵圣诞树。']],
    [[0, '汽笛一响，全车跟着唱起来。'], [1, '三下灯光，照出树顶的一架梯子。']],
    [[0, '壶上写着「送给广场上举手的那位」。'], [1, '两杯可可里都映着同一棵树。']],
    [[1, '星屑一路滚到梯子底下。'], [0, '哼到一半，广场上有人接了下去。']],
] as const;
const cornerRoutes = [
    [[2, '指挥棒一落，屋檐下响起一声短哨。'], [4, '雪人把暖过来的树枝往楼上一指。']],
    [[3, '星星亮了，街灯一盏盏跟着亮。'], [2, '铜铃的回音从橱窗里传了出来。']],
] as const;
const riverRoutes = [
    [[5, '小火车载着信，领你们来到河边。'], [6, '冰一化，车头吹起口哨。']],
    [[5, '巷口的灯照出一串蹄印。'], [6, '铃铛响了，有人在远处和声。']],
    [[5, '围巾把你们裹成一团，滚到了河边。'], [6, '大家牵着围巾一路唱到了河边。']],
] as const;
const towerLeads = [
    ['雪橇滑到钟楼下才刹住。', '驯鹿沿着灯光跑到了钟楼。'],
    ['你们唱破了音，钟楼倒是听懂了。', '钟楼也闪了两下。'],
] as const;
const windowRoutes = [
    [[3, '灯光绕过十一扇窗，停住了。'], [4, '敲到第十一家，隔壁传来一声轻响。']],
    [[3, '第十二杯的热气扑到了玻璃上。'], [4, '送餐铃刚停，街角就有了回音。']],
    [[4, '钟楼下面，有人慢半拍接上了。'], [3, '分针的影子指向第十二扇窗。']],
] as const;
const stampLeads = [
    ['掌心印里掉出一片亮晶晶的东西。', '星光把窗上的霜烫出一个小方框。'],
    ['最后一个音符从窗缝里跳了出来。', '刚坐稳，就有东西轻轻碰了碰肩。'],
] as const;

export function cardAt(path: Side[], value = metersFor(path)): NightCard {
    if (path.length === 0) return start;
    if (path.length === 1) return path[0] === 0 ? station : bakery;
    const route = path[0] * 2 + path[1];
    if (path.length === 2) return [parcel, tunnel, tray, crumb][route];

    const [square, wayIn] = squareRoutes[route][path[2]];
    if (path.length === 3) return arrive(actTwo[square], wayIn);
    const [corner, turn] = cornerRoutes[square][path[3]];
    if (path.length === 4) return arrive(actTwo[corner], turn);
    const [river, bank] = riverRoutes[corner - 2][path[4]];
    if (path.length === 5) return arrive(actTwo[river], bank);
    if (path.length === 6) return arrive(actThree[leader(value, path)], towerLeads[river - 5][path[5]]);

    if (path.length >= 9) return last;
    // 钟楼里看见的地址由前六次选择决定，之后数值改变也不改写这段经历。
    const beforeTower = path.slice(0, 6);
    const tower = leader(metersFor(beforeTower), beforeTower);
    const [windowIndex, knock] = windowRoutes[tower][path[6]];
    if (path.length === 7) return arrive(actThree[windowIndex], knock);
    return arrive(actThree[5], stampLeads[windowIndex - 3][path[7]]);
}
export const resolveEnding = (path: Side[], found: Ending[]): Ending | null => {
    if (path.length < 9 || (path.length === 9 && canOpenWindow(found))) return null;
    if (path[9] === 1 && canOpenWindow(found)) return 'window';
    return ordinary[leader(metersFor(path), path) * 2 + path[8]];
};
export function describePath(path: Side[]): string {
    return path.map((side,i) => {
        const c = cardAt(path.slice(0,i));
        return c.title + ' → ' + c.choices[side][0];
    }).join('，');
}
