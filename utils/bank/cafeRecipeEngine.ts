import type {
    BankPatisserieCreation,
    BankPatisserieOrder,
    BankShopState,
    BankTransaction,
    CharacterProfile,
} from '../../types';
import type { PatisserieCategorySpec, PatisserieSlotSpec } from '../bankPatisseriePsd';
import { deriveDrinkTags, savedMix } from './cafeDrinkMix';

type Dish = Pick<BankPatisserieCreation, 'layers' | 'category' | 'drinkCraft' | 'stirred' | 'stirAmount'> & { name?: string };
type Category = Dish['category'];
export const categoryNames = { cake: '圆鼓甜品', drink: '微弧冰饮', coffee: '黑猫咖啡' };

function stamp(id: string, name: string, category: Category, ...parts: string[]) {
    return { id, name, category, parts: parts.map((part) => category + '_s' + part.replace(':', '_p')) };
}
export const stamps = [
    stamp('forest', '黑森林午夜', 'cake', '01:01', '02:01', '08:01'),
    stamp('tiramisu', '提拉米苏猫步', 'cake', '02:00', '03:01', '06:06'),
    stamp('strawberry', '红丝带草莓信', 'cake', '04:00', '05:00', '08:02'),
    stamp('grape', '晴王花房', 'cake', '04:01', '08:03'),
    stamp('blueberry', '星冠蓝莓夜', 'cake', '04:02', '08:04'),
    stamp('lemon', '柠檬午后', 'cake', '01:02', '04:03', '06:02'),
    stamp('matcha', '抹茶庭院', 'cake', '01:05', '08:06'),
    stamp('snow', '初雪来信', 'cake', '04:05', '08:09'),
    stamp('cocoa', '可可榛果颂', 'cake', '02:03', '07:03', '09:02'),
    stamp('sakura', '樱花手帖', 'cake', '04:04', '08:08'),
    stamp('rainbow', '彩虹糖舞会', 'cake', '03:02', '08:10'),
    stamp('castle', '紫夜古堡', 'cake', '04:06', '06:04'),
    stamp('peach', '蜜桃猫爪', 'drink', '01:00', '04:00'),
    stamp('jasmine', '晴王茉莉', 'drink', '01:01', '06:01'),
    stamp('soda', '海盐气泡信', 'drink', '01:02', '04:02'),
    stamp('taro', '芋泥雪顶', 'drink', '01:03', '05:00'),
    stamp('berry', '双莓方冰', 'drink', '02:03', '03:02'),
    stamp('milk', '黑糖丝绒', 'drink', '02:01', '05:01'),
    stamp('cat', '店长本喵特调', 'coffee', '06:00', '04:01'),
    stamp('iced', '琥珀冰猫', 'coffee', '03:00', '06:01'),
    stamp('mocha', '云顶摩卡', 'coffee', '04:00', '05:00'),
    stamp('brew', '午夜手冲', 'coffee', '01:01', '05:01'),
    stamp('caramel', '焦糖海岸', 'coffee', '04:02', '06:03'),
    stamp('citrus', '迷迭香晨光', 'coffee', '05:02', '06:02'),
];

export const ingredientPackPrices = { cake: 150, drink: 80, coffee: 100 } as const;

export function partLocked(slot: PatisserieSlotSpec, id: string, packs: string[] = []) {
    const index = slot.items.findIndex((p) => p.id === id);
    return (
        index >= Math.ceil(slot.items.length * 0.65) &&
        !slot.items[index]?.defaultOn &&
        !packs.includes(slot.key.split('_')[0])
    );
}

const ingredients = {
    sweet: /糖|蜜|草莓|樱桃|焦糖|奶油|桃/,
    rich: /巧|可可|奶|乳|咖啡|榛果|芝士|烘/,
    fresh: /柠檬|果|茶|薄荷|冰|青提|蓝莓|气泡|抹茶/,
    photogenic: /花|星|缎|猫|蝴蝶|樱|渐变|彩虹|珍珠|雪/,
};
export function evaluateCreationStats(dish: Dish, spec: PatisserieCategorySpec) {
    const names = spec.slots.flatMap((slot) =>
        slot.items.filter((item) => item.id === dish.layers[slot.key]).map((item) => item.name),
    );
    const craft = dish.category !== 'cake' ? dish.drinkCraft : undefined;
    const mix = dish.category !== 'cake' ? savedMix(dish) : 0;

    const sweetShift =
        craft?.sweetness === 'zero' ? -14 : craft?.sweetness === 'light' ? -6 : craft?.sweetness === 'extra' ? 14 : 0;
    const freshShift =
        (craft?.ice === 'extra' ? 10 : craft?.ice === 'none' ? -4 : 0) + Math.round((craft?.fizz || 0) * 0.14);
    const richShift = craft?.technique === 'shaken' ? 8 : 0;
    const photoShift =
        (craft?.palette ? 12 : 0) +
        (mix >= 18 && mix <= 72 ? 10 : 0) +
        (craft?.latteArt && craft.latteArt !== 'none' ? 10 : 0);

    const clampStat = (n: number) => Math.max(0, Math.min(100, n));
    const measure = (pattern: RegExp, bonus = 0) =>
        clampStat(names.reduce((score, name) => score + (pattern.test(name) ? 18 : 2), 0) + bonus);

    const baseTags = [
        '草莓',
        '黑猫',
        '青提',
        '可可',
        '柠檬',
        '奶油',
        '冰',
        '抹茶',
        '咖啡',
        '蓝莓',
        '搅拌棒',
        '拉花',
    ].filter((tag) => {
        if (tag === '冰' && craft?.ice === 'none') return false;
        return names.some((n) => n.includes(tag));
    });

    const drinkTags =
        dish.category !== 'cake' ? deriveDrinkTags(dish.category, mix, craft, dish.layers) : [];
    const tags = [...new Set([...baseTags, ...drinkTags])];
    const parts = new Set(Object.values(dish.layers));
    return {
        sweet: measure(ingredients.sweet, sweetShift),
        rich: measure(ingredients.rich, richShift),
        fresh: measure(ingredients.fresh, freshShift),
        photogenic: measure(ingredients.photogenic, photoShift),
        tags,
        stamps: stamps
            .filter((s) => s.category === dish.category && s.parts.every((id) => parts.has(id)))
            .map((s) => s.id),
    };
}

const guests: ReadonlyArray<readonly [string, Category, string, string]> = [
    ['手账插画师', 'cake', '草莓', '我把窗边留给了草莓，想画一张今天的甜品速写。'],
    ['独立杂志主编', 'coffee', '黑猫', '校完最后一页了，能用那只墨镜黑猫杯吗？'],
    ['背痛包的少女', 'drink', '云纹挂壁', '等车前想拍一杯带吧匙挂壁云纹的果茶，给小挂件也合张影！'],
    ['夜场女贝斯手', 'cake', '可可', '排练后的第一口，想留给浓一点的可可。'],
    ['赶分镜的原画师', 'coffee', 'Dirty分层', '千万别搅散！我想看浓缩压在冰奶上的Dirty分界线，一口闷续命。'],
    ['刚撸完铁的教练', 'drink', '去冰', '今天严格控卡，麻烦调一杯去冰清爽的特调解解渴。'],
    ['追连载的高中生', 'drink', '气泡', '听说菜单背面有团子漫画？来一杯呲呲冒气泡的苏打边喝边等更！'],
    ['便装溜达的可颂小弟', 'cake', '奶油', '嘘……别告诉我们老大，我偷偷来买一盘奶油挤得最软的蛋糕。'],
    ['熬夜改Bug的程序员', 'coffee', '拉花', '代码终于跑通了，想要一杯带可爱拉花的拿铁庆祝一下。'],
    ['胶片相机摄影客', 'drink', '净澈分层', '阳光正好斜照在桌角，能给我倒一杯三段分层清清楚楚的冰饮吗？'],
    ['怕苦星人实习生', 'coffee', '雪克摇匀', '不敢喝太苦的分层浓缩，帮我雪克摇匀成丝滑奶咖吧！'],
    ['古早杂货铺店主', 'cake', '蓝莓', '午休偷个闲，想尝尝淋面和果粒搭配得最顺眼的蓝莓甜点。'],
];

export function generateDailyOrders(
    date: string,
    weather: string,
    txs: BankTransaction[],
    characters: Pick<CharacterProfile, 'id' | 'name'>[],
    extra = false,
    festive = false,
): BankPatisserieOrder[] {
    const day = Number(date.replace(/-/g, ''));
    const recent = txs
        .filter((t) => t.dateStr === date)
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, 3);
    return Array.from({ length: extra ? 5 : 4 }, (_, i) => {
        const [name, usualCategory, usualFlavor, line] = guests[(i * 3 + day) % guests.length];
        const recentTx = recent[i % Math.max(1, recent.length)];
        const request = (recentTx?.category || '') + ' ' + (recentTx?.note || '');
        let category: Category = usualCategory;
        let preference: string = usualFlavor;
        if (i === 4 && recentTx) {
            if (/奶茶|饮|交通|车票|transport/.test(request)) {
                category = 'drink';
                preference = /冰|汽水|苏打/.test(request) ? '气泡' : '云纹挂壁';
            } else if (/咖啡|工资|稿费/.test(request) || recentTx.type === 'income') {
                category = 'coffee';
                preference = '拉花';
            } else {
                category = 'cake';
                preference = /谷|周边|购物|shopping/.test(request) ? '草莓' : '奶油';
            }
        }
        const char = i === 0 && characters.length ? characters[day % characters.length] : undefined;
        if (char) {
            const charPrefs: Record<Category, string[]> = {
                cake: ['草莓', '奶油', '可可', '蓝莓'],
                drink: ['青提', '云纹挂壁', '气泡', '少冰'],
                coffee: ['拉花', 'Dirty分层', '黑猫', '雪克摇匀'],
            };
            const list = charPrefs[category];
            preference = list[day % list.length];
        }
        const storm = weather === 'storm_live' && i === 2;
        const critic = festive && i === 1;
        const note = recentTx?.note?.slice(0, 28);
        return {
            id: date + '-' + i,
            seatLabel: 'Seat 0' + (i + 1),
            guestName:
                char?.name ||
                (critic ? '带着银勺的试味客' : storm ? '深夜乐队贝斯手' : i === 4 ? '收银夹旁的邮差' : name),
            critic,
            charId: char?.id,
            isCharacter: !!char,
            category,
            preference,
            hintLabel: categoryNames[category] + ' · ' + preference,
            requestLine: critic
                ? '听说今天办庆功宴？我要' +
                  categoryNames[category] +
                  '，得做得出「' +
                  preference +
                  '」的讲究，两样都对我再添 8 币。'
                : storm
                  ? '雨声正好打拍子！来一份带「' + preference + '」灵魂的招牌，给今晚加个返场。'
                  : i === 4
                    ? '小票夹里' +
                      (note ? '有张写着「' + note + '」的票' : '多了一张票') +
                      '，给我配一份讲究「' +
                      preference +
                      '」的' +
                      categoryNames[category] +
                      '吧。'
                    : char
                      ? '今天想试试你亲手做的「' + preference + '」风味' + categoryNames[category] + '。'
                      : note
                        ? '看见小票上写着「' + note + '」。' + line
                        : line,
            rewardAp: storm ? 42 : 24,
            fulfilled: false,
        };
    });
}

function hashPick<T>(seed: string, list: readonly T[]): T {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
    return list[((h ^ (h >>> 15)) >>> 0) % list.length];
}

const GUEST_WRONG_CATEGORY_MELTDOWNS: Record<string, readonly string[]> = {
    赶分镜的原画师: [
        '我要的是续命咖啡不是这个啊！！凌晨四点交不出分镜稿，我就抱着数位板躺你们店门口哭给团子看！！',
        '救命啊店长！我现在血管里流的全是困意，没有咖啡因直接画成火柴人了，你是甲方派来的卧底吗？！',
    ],
    刚撸完铁的教练: [
        '我刚深蹲完两百个点杯去冰水，你端这个上来？！这是赤裸裸的热量暗杀！我的八块腹肌正在拉防空警报啊！！',
        '不是吧老板！欺负我刚练完腿站不起来是不是？这盘碳水炸弹端过来，我私教课的脸往哪搁！！',
    ],
    熬夜改Bug的程序员: [
        '404 Coffee Not Found！咖啡因注入失败！你端错这一盘直接导致我脑浆栈溢出了你知道吗？！',
        '需求文档写得明明白白要咖啡，你直接给我交付了一个跨物种产物——店长你以前是不是做产品经理的？！',
    ],
    便装溜达的可颂小弟: [
        '大哥大姐行行好！我瞒着教父溜出来偷吃口软奶油蛋糕，你给我整这出？！比我们帮派的家法还让人心碎啊！！',
        '完了完了，放风时间只剩五分钟，没吃到小蛋糕我回去怎么跟兄弟们吹牛啊！！',
    ],
    背痛包的少女: [
        '啊啊啊救命——我的自推吧唧和谷美立牌全按冰饮配色摆好阵了，你端这个上来让我怎么拍神图营业啊？！',
        '瞳孔地震！我连文案九宫格都打好草稿了，结果主角直接换物种了？！痛包里的玩偶都在替我流泪！！',
    ],
    带着银勺的试味客: [
        '啪嗒——祖传银勺当场惊掉在桌上！我点的是这个品类吗？！店长你是蒙着眼睛转盘子出餐的吗？！',
        '评审生涯滑铁卢！我写了半页纸的品鉴前摇全白写了，后厨那两只团子是不是把点单纸折成纸飞机扔了？！',
    ],
    手账插画师: [
        '等一下！我水彩盘里的草莓红都调好了，你给我端一杯喝的过来？！我画纸上的留白正在无声呐喊啊！！',
        '画笔悬在半空石化了三秒——店长你这是在考验我的临场改稿能力吗？！比催稿编辑还狠！！',
    ],
    独立杂志主编: [
        '校对了一整天错别字，没想到来喝杯黑猫咖啡都能遇到整盘错版！这期杂志的头版吐槽位留给你们店了！',
        '我眼镜都滑到鼻尖上了——说好的黑猫咖啡怎么大变活人了？后厨团子是不是拿错剧本了？！',
    ],
    夜场女贝斯手: [
        '喂喂喂！这节奏完全不对拍啊！我想吃口浓可可蛋糕垫肚子，你这端上来差点让我把拨片吞下去！',
        '排练完饿得前胸贴后背，结果端上来个完全不搭边的——今晚贝斯solo我要弹一整首怨念小调！！',
    ],
    追连载的高中生: [
        '不是吧！漫画最新话男主刚刀了我一脸血，连点杯气泡水压惊都能端错？！今天全世界都在针对我呜呜！！',
        '我零花钱精打细算点的快乐水呢？！怎么变成这个了，难道我穿越进平行宇宙的甜品屋了吗？！',
    ],
    胶片相机摄影客: [
        '快门按到一半硬生生憋回去了！我浪费格数等那道透光分层冰饮，结果等来一个完全不透光的物种？！',
        '最后一张昂贵的绝版胶片啊店长！！你看看桌角那束光，再看看你端上来的东西，良心不会痛吗？！',
    ],
    怕苦星人实习生: [
        '呜呜呜刚被主管训完话想喝口丝滑奶咖，怎么连点的品类都飞了？实习生连点单权都没有了吗！！',
        '救命，我怀疑自己加班加出幻觉了——我刚才勾的明明是咖啡，端上来的怎么完全长变样了？！',
    ],
    古早杂货铺店主: [
        '老花镜擦了三遍也没看懂——我点的是蓝莓蛋糕，你这端上来的是后厨团子随手抓的盲盒吗？！',
        '好家伙，我在街口开店三十年，头一回见识这种指鹿为马的洒脱出餐法，气得我胡子都翘起来了！',
    ],
};

const GENERAL_WRONG_CATEGORY_MELTDOWNS: readonly string[] = [
    '盯着盘子瞳孔地震足足五秒：虽然长得挺好看，但跟我的点单不能说一模一样，只能说毫无血缘关系吧？！',
    '老板你老实交代，是不是后厨那两只圆滚滚的糯米团子半路把我的单子偷吃进肚子里了？！',
    '我点的明明不是这个品类啊喂！店长你是按心情随机抓阄上菜的吗？看在团子鞠躬道歉的份上勉强留点安慰币！',
    '大脑宕机重连中……我是进错店了，还是你们菜单用的是加密摩斯密码？！气笑了我真是！',
    '拳头硬了三秒，看到吧台探出半颗无辜团子头又憋了回去——下次再端错品类我要在留言簿写三百字小作文了啊！！',
    '这波属于是跨物种强行投喂！要不是闻着还挺香，我今天非得跟后厨主厨理论三百回合不可！',
];

const MISSING_PREF_RANTS: Record<string, readonly string[]> = {
    Dirty分层: [
        '啊啊啊谁拿吧匙把我的 Dirty 搅成泥石流了？！我要的琥珀分界线呢！没有分层的 Dirty 就像没有高潮的电影啊！！',
        '救命！我千叮咛万嘱咐千万别搅散，结果端上来浑然一体——我的续命仪式感碎了一地！！',
    ],
    去冰: [
        '咔嚓咔嚓——听听这清脆响亮的冰块撞击声！！我点的「去冰」两个大字是被团子当糖霜舔掉了吗？！',
        '冻得我天灵盖一激灵！说好的去冰呢？这一杯冰块多得企鹅来了都能直接拎包入住啊！！',
    ],
    少冰: [
        '这冰量哪里少了？！吸管插下去全是冰山，泰坦尼克号开进来都得当场绕道走吧！！',
    ],
    气泡: [
        '一颗泡泡都没有！！这杯饮品安静得像我月底的银行卡余额一样死气沉沉，我的呲呲快乐汽水魂呢？！',
        '凑近听了十秒钟，平平无奇毫无波澜——说好的满杯气泡感呢？气都被团子路上偷喝光了吗？！',
    ],
    云纹挂壁: [
        '我要拍的是仙气飘飘的吧匙挂壁云纹，怎么端上来直愣愣一坨？！痛包小挂件表示拒绝和它合影！',
        '就差拿吧匙轻轻挑两下那一抹云纹灵魂啊！店长你是不是偷懒少划了两勺？！',
    ],
    净澈分层: [
        '说好的三段清清楚楚净澈分层呢？！全糊成一团保护色了，我的胶片镜头当场失去了梦想！',
        '哎呀，颜色全混一块儿啦！明明不搅拌就能出大片的分层，手太快搅散了太可惜啦！',
    ],
    雪克摇匀: [
        '咳咳咳——第一口直接吸到杯底纯浓缩苦得我灵魂出窍！！说好的帮我雪克摇匀呢，手腕省这点力气干嘛呀！！',
        '救命好苦！底下甜上面苦完全没摇开，我一张脸皱成了苦瓜干呜呜呜！',
    ],
    拉花: [
        '我期待半天的可爱拉花呢？！液面光秃秃一片白，让后厨团子一屁股坐上去印个爪印都比这有图案吧！！',
        '低头一看奶泡平得像刚批完灰的墙面——没有拉花的庆祝拿铁，快乐直接打了对折！',
    ],
    黑猫: [
        '猫呢？！我指名道姓要的墨镜黑猫杯呢？！没有黑猫镇场的咖啡，喝起来跟普通加班水有什么区别！！',
        '左翻右翻也没找着黑猫杯标——我是专门冲着镇店黑猫来的呀，换个素杯子我可不依！',
    ],
    草莓: [
        '把盘子转了三百六十度也没看见半片红草莓！没有草莓的蛋糕就像没有女主的少女漫，我画笔都抗议了！！',
        '说好的草莓C位呢？难道刚出厨房就被嘴馋的小团子精准摘走吃掉了吗？！',
    ],
    可可: [
        '不够浓！一点可可味都没尝出来！我排练完急需黑巧多巴胺轰炸，这盘甜得太清淡啦！',
        '我要的是醇厚可可魂，结果吃了一嘴别的口味，摇滚乐手的执念完全没被满足啊！',
    ],
    奶油: [
        '奶油呢？！我冒着被老大抓包的风险溜出来，结果连一口绵软厚奶油都没舔到，亏大发了！！',
    ],
    蓝莓: [
        '找了一圈没见着半颗蓝莓果粒！没有蓝莓酸甜破腻，总觉得嘴里少了一拍灵魂！',
    ],
    青提: [
        '我想念的清爽青提果香去哪儿啦？虽然底子不难喝，但没吃到青提总觉得心里空落落的！',
    ],
};

const GENERAL_GOOD_NITPICKS: readonly string[] = [
    '品类倒是没端错，但完全没做我点名的那个风味重点啊！给你留个及格分，下次认真看审题喂！',
    '挑着眉毛尝了一口：味道尚可，但离我点名要的灵魂手艺还差临门一脚，店长别想蒙混过关！',
    '一边吃一边碎碎念：好消息是没上错大类，坏消息是我心心念念的那个特色影子都没见着！',
    '勉强把盘子吃干净了，但眼神里写满了三分遗憾七分幽怨——下次把我的口令要求听进去就封神了！',
];

const PERFECT_RAVE_QUOTES: readonly string[] = [
    '捂住胸口倒吸一口凉气——这个细节！这个风味！主厨你是不是背着我们去甜品界霍格沃茨进修过了？！',
    '咔嚓咔嚓连拍二十张！今天谁也别拦我，我要把你们小店吹成整条街甜品爱好者的耶路撒冷！！',
    '第一口下去眼眶都亮了：精准踩中我所有审美与味蕾爽点，主厨特批红花章必须焊死在你们招牌上！',
    '天呐完全就是我脑海里幻想出来的神仙出品！宣布了，以后每周的快乐额度全部上交你们家！',
    '幸福得在座位上晃起了脚丫——连最刁钻的小要求都还原得一丝不苟，这是什么人间宝藏小店 ♡',
    '尝完第一口直接竖起大拇指沉默三秒：不愧是镇店招牌，今天这趟门推得太值了！！',
];

export function scoreServedCreation(order: BankPatisserieOrder, dish: Dish, spec: PatisserieCategorySpec) {
    const stats = evaluateCreationStats(dish, spec);
    const pref = order.preference || '';
    const meetsPreference = stats.tags.includes(pref);
    const grade = dish.category !== order.category ? 'cozy' : meetsPreference ? 'perfect' : 'good';
    const base = grade === 'perfect' ? 42 : grade === 'good' ? 32 : 24;
    const reward =
        (order.rewardAp === 42 ? Math.max(32, base) : base) + (order.critic && grade === 'perfect' ? 8 : 0);

    const seed = `${order.id}|${order.guestName}|${pref}|${dish.category}|${dish.name || ''}`;
    let quote: string;
    if (grade === 'perfect') {
        quote = order.critic
            ? '银勺轻敲瓷盘发出清脆回响：「连最挑剔的手法细节都分毫不差！满分特批，多添 8 枚赏金敬主厨！」'
            : hashPick(seed, PERFECT_RAVE_QUOTES);
    } else if (grade === 'good') {
        const prefPool = MISSING_PREF_RANTS[pref];
        quote = prefPool ? hashPick(seed, prefPool) : hashPick(seed, GENERAL_GOOD_NITPICKS);
    } else {
        const guestPool = GUEST_WRONG_CATEGORY_MELTDOWNS[order.guestName];
        quote = guestPool ? hashPick(seed, guestPool) : hashPick(seed, GENERAL_WRONG_CATEGORY_MELTDOWNS);
    }

    return {
        grade,
        reward,
        quote,
    } as const;
}

export function serveCreation(
    shop: BankShopState,
    orderId: string,
    dish: BankPatisserieCreation,
    spec: PatisserieCategorySpec,
    now: number,
) {
    const studio = shop.patisserieStudio;
    const order = studio?.orders?.find((o) => o.id === orderId);
    if (!studio || !order || order.fulfilled) return shop;
    const { grade, reward, quote } = scoreServedCreation(order, dish, spec);
    const favorites = { ...studio.charFavorites };
    if (order.charId) {
        const old = favorites[order.charId];
        favorites[order.charId] = {
            count: (old?.count || 0) + 1,
            lastDishName: dish.name,
            lastQuote: quote,
            updatedAt: now,
            chefSpecial: grade === 'perfect' ? dish.name : old?.chefSpecial,
        };
    }
    return {
        ...shop,
        actionPoints: shop.actionPoints + reward,
        staff: shop.staff.map((member) =>
            member.id === studio.dutyStaffId
                ? { ...member, fatigue: Math.min(member.maxFatigue, member.fatigue + 8) }
                : member,
        ),
        patisserieStudio: {
            ...studio,
            serviceCount: (studio.serviceCount || 0) + 1,
            charFavorites: favorites,
            orders: studio.orders!.map((o) =>
                o.id === order.id
                    ? { ...o, grade, quote, fulfilled: true, servedName: dish.name, rewardAp: reward }
                    : o,
            ),
        },
    };
}

export function cafeRank(shop: BankShopState) {
    const s = shop.patisserieStudio;
    const score =
        (s?.serviceCount || 0) * 12 +
        (s?.discoveredStamps?.length || 0) * 20 +
        (s?.menuCount ?? s?.savedCreations.length ?? 0) * 6;
    const level = 1 + [100, 250, 450, 700, 1000, 1350, 1750, 2200, 2700].filter((n) => score >= n).length;
    return {
        level,
        capacity: level === 10 ? 16 : 5 + level,
        title: [
            '街角新铺',
            '邻里茶座',
            '午后厨房',
            '甜点工房',
            '熟客会所',
            '星冠小馆',
            '城市名片',
            '金章茶席',
            '匠心名店',
            '十星老店',
        ][level - 1],
    };
}
