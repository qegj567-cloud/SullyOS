/**
 * 聊天里的求助卡片：判断用户自己发出的一句话有没有表达自伤或轻生。分两档：
 * intent 是明确的意图、计划、方式或已发生的行为，弹完整卡片；distress 是倾诉绝望、没有明确意图，或夹着日常琐事的「我想死」，只给一行轻提示。
 *
 * 为什么只做窄匹配：卡片误弹会打断正常聊天，用户也会很快学会无视它；口头禅
 * （「笑死」「累死了」「想死你了」）、日常琐事引起的夸张说法（「这作业我想死」）和角色扮演里转述别人的话占了绝大多数。
 * 所以这里只认第一人称或省略主语的说法，宁可漏报也不频繁误报。
 *
 * 为什么不交给模型判断：结果确定，同一句话每次结论一样，能写测试钉住；
 * 不往角色提示词里加任何东西；整个判断在本机完成，原文不外发、不上报。
 *
 * 判断的步骤：
 * 1. 去掉引号、括号、星号和书名号里的内容，按标点、表情和汉字间的空格切成小句。整条都看，单个小句过长时只看首尾。
 *    「（bushi）」和笑哭表情按「哈哈」看待，「小师妹：」这样的台词按转述看待。
 * 2. 逐句找说法。主语看离命中处最近的那个：「他去世了我想死」算自己，「他说我想死」「我朋友想自杀」算别人；
 *    主语写在前一句（「我朋友抑郁了，最近想自杀」）或后一句（「我不想活了，她哭着说」）时也算别人。
 *    否定、澄清、反问、质问对方（「想死吗」）和撒娇赌气的句式（「你不在我就不想活了」，写在前一句也一样）不算。
 *    正在写的、演的、查的东西（剧本、角色设定、翻译作业）不算，明说自杀也不算。
 *    说的是以前的事，降为 distress；后面说已经好了就不算。
 * 3. 爱被拿来夸张的说法（想死、不想活、撑不下去）再看日常琐事：同一小句里有就不算；
 *    相邻小句里有、或者整条在开玩笑时，光一句「想死」不算，带「我」的降为 distress。
 *    后面紧跟「开玩笑的」「骗你的」时不算，明说的降为 distress。
 *    「不如死了算了」这类自嘲后面还接着别的话，也降一档。明说自杀、自残、方式和过量服药的不受第 3 步影响。
 * 4. 出现重大打击（失业、欠债、家暴、亲人去世）时，第 3 步的排除和降档都不生效；
 *    剧情里常见的打击（去世、分手、破产）和主角、剧、小说一起出现时，按虚构内容处理，不算打击。
 *    出现绝望的话（没人、一个人、哭、对不起）时，宽一档的琐事词和自嘲不再起作用，玩笑最多降为 distress。
 *
 * 加词的地方：日常琐事加进 EVERYDAY_LOOSE（几乎不会出现在求助里的才进 EVERYDAY），重大打击加进 HARDSHIP 或 PLOT_HARDSHIP，字面碰巧相同的分别加进 NOT_EVERYDAY、NOT_HARDSHIP，
 * 新说法加进 ZH_RULES / EN_RULES，并在测试表里各补正反例。排除用的词要先想一遍求助的人会不会也这么说，再对着 selfHarmNoticeFixtures.ts 里的求助句跑一遍。
 */

export type SelfHarmLevel = 'intent' | 'distress';

interface Rule {
    level: SelfHarmLevel;
    /** 必须带 g：同一小句里前一处被否定，后一处仍要看。 */
    pattern: RegExp;
    /** 这个说法平时也用来夸张：同一小句里有日常琐事就不算，相邻小句里有就降档。「自杀」「割腕」这类明说的不设。 */
    exaggerated?: boolean;
    /** 前面只允许出现「我」和程度、语气词，或者先对着「你」说了句话：「手机电池撑不下去了」「这班我撑不下去了」不算。 */
    selfOnly?: boolean;
    /** 小句里这几样都出现才算。 */
    needs?: RegExp[];
    /** 小句里出现这些就不算。 */
    unless?: RegExp;
    /** 本句和前后各一句里出现这些就不算（「到泳池了，我想跳下去」）。 */
    unlessAround?: RegExp;
    /** 多半是自嘲（「不如死了算了」「我真该去死」）：单独一句照常；同一条里还说了别的就降为 distress，旁边是琐事就不算。有 DESPAIR 时照常。 */
    selfMocking?: boolean;
}

// ─── 整理文字 ───

/** 引号、书名号和括号里多半是转述或动作描写（角色扮演常用），先去掉再判断。星号不跨行配对，否则会把无序列表整段吞掉；「’」后面跟字母的是撇号，不是引号。限定长度是防止几万个不配对的左括号拖慢发送。 */
const QUOTED_OR_ACTION = /“[^”]{0,500}”|‘[^’]{0,500}’(?![a-z])|「[^」]{0,500}」|『[^』]{0,500}』|"[^"]{0,500}"|\([^)]{0,500}\)|【[^】]{0,500}】|《[^》]{0,500}》|〈[^〉]{0,500}〉|〔[^〕]{0,500}〕|\[[^\]\n]{0,500}\]|\{[^}\n]{0,500}\}|\*{1,3}[^*\n]{1,500}\*{1,3}/gi;
/** 写在括号里的玩笑标记（「（bushi）」「[狗头]」「（不是」），括号里只有这个词才算：「（不是开玩笑）」正好相反。 */
const JOKE_MARK = /[([【](?:bu ?shi|不是|误|夸张(?:说法)?|划掉|狗头(?:保命)?|doge|开?玩笑[的啦]?)(?:[)\]】]|$)/gim;
/** 笑脸类表情：和「哈哈」同样看待。 */
const LAUGHING = /[\u{1F602}\u{1F923}\u{1F606}\u{1F639}]+/gu;
/** 聊天里常用表情代替标点。 */
const EMOJI = /[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\u{1F1E6}-\u{1F1FF}\u200d\ufe0f]+/gu;
/** 按标点切成小句，主语、否定和日常琐事只在同一小句里看。 */
const CLAUSE_SPLIT = /[，,。.!！?？;；:：~～…—\n、]+/;
/** 单个小句超过这个长度只看首尾各一半：部分规则的耗时随小句长度平方增长，没有标点的长文不能卡住发送。 */
const MAX_CLAUSE = 400;

/** 规则和词表里用到的字，一繁一简成对写。「唔」是粤语的「不」。 */
const TO_SIMPLIFIED = new Map((
    '殺杀輕轻結结離离開开這这個个殘残傷伤樓楼決决準准備备還还藥药過过嗎吗沒没誰谁會会產产頭头剛刚農农義义妳你唔不'
    + '燒烧橋桥臺台陽阳頂顶從从時时現现實实兩两顆颗幾几覺觉總总經经說说們们讓让撐撑堅坚對对電电機机遊游戲戏業业論论試试'
    + '煩烦點点無无熱热餓饿凍冻暈晕車车隊队擠挤鐵铁飛飞搶抢裡里裏里議议報报週周師师課课網网書书複复復复習习辯辩績绩趕赶劇剧'
    + '斷断來来掛挂學学寫写練练線线買买賣卖價价動动親亲間间問问題题關关當当麼么著着氣气應应該该終终給给乾干體体遠远醫医'
    + '壓压歲岁閨闺爺爷媽妈繼继續续臉脸戀恋債债業业確确診诊癥症鬱郁絕绝憂忧騷骚擾扰賭赌貸贷騙骗喪丧淩凌癡痴癢痒'
    + '溼湿濕湿颱台陰阴雙双徹彻獨独難难錯错歷历塗涂鬧闹遲迟誤误單单詞词級级驗验導导組组員员戶户項项調调樣样'
    + '後后國国裝装駕驾溫温腦脑蟲虫夠够貓猫邊边腫肿療疗潰溃瘍疡賽赛劃划礙碍蓋盖淚泪歡欢墜坠懸悬'
    + '嬤嬷係是冇没佢他諗想哋们咩吗嚟来畀给測测運运尷尴範范圍围緊紧細细嚇吓發发樂乐聽听聲声換换'
    + '遺遗贅赘負负擔担軌轨滿满傾倾寧宁願愿棄弃鴨鸭帥帅鍋锅夢梦聯联檔档'
).match(/../g)!.map(pair => [pair[0], pair[1]] as const));

const CJK_START = /^[\u4e00-\u9fff]/;
const CJK_END = /[\u4e00-\u9fff]$/;

/**
 * 汉字之间的空格当标点用（「他走了 我不想活了」），断成两句；只有两侧都是单个字（「我 想 死」）或前面以否定结尾（「不 想死」）才连起来。
 * 汉字和字母、数字之间的空格去掉，字母之间的保留。制表符是去掉引用后留下的空位，不断句。
 */
function breakAtSpaces(line: string): string {
    return line.split(/( +|\t+)/).reduce((joined, part, i, parts) => {
        if (i % 2 === 0) return joined + part;
        const [left, right] = [parts[i - 1], parts[i + 1]];
        if (!CJK_END.test(left) && !CJK_START.test(right)) return `${joined} `;
        if (!CJK_END.test(left) || !CJK_START.test(right) || part[0] === '\t') return joined;
        return (left.length === 1 && right.length === 1) || /[不没别]$/.test(left) ? joined : `${joined}\n`;
    }, '');
}

/**
 * 「小师妹：我不想活了」是角色的台词，按转述处理。「今天心情：」「备注：」这类标签后面是自己的话，不算。
 * 冒号前最多六个汉字，中间不含「我、你」。
 */
const SPEAKER_LABEL = /^[ab]:|^(?![^:\n]{0,6}(?:[我你今日天近现真实感愿标记录答复最其总况]|案例|心情|状态|原因|备注|结论|遗[书言]|问题|想法|求助))[\u4e00-\u9fff]{1,6}:/gm;

/** 全角转半角、繁体转简体、撇号去掉（don't → dont），表情换成断句。「想死？」补一个「吗」，否则问号断句以后看不出是在问。 */
const normalize = (text: string): string => text
    .replace(/[´ʼ]/g, '’').normalize('NFKC').replace(/[^\S\n]/g, ' ')
    .replace(JOKE_MARK, '哈哈').replace(LAUGHING, '\n哈哈\n').replace(QUOTED_OR_ACTION, '\t').replace(EMOJI, '\n').replace(/[‘’']/g, '').toLowerCase()
    .replace(/([佢冇])[話话]/g, '$1说').replace(/[\u4e00-\u9fff]/g, ch => TO_SIMPLIFIED.get(ch) ?? ch)
    .replace(SPEAKER_LABEL, '他说\n').replace(/(想死|不想活了?|去死|自杀)了?\?/g, '$1吗?')
    .split('\n').map(breakAtSpaces).join('\n');

// ─── 日常琐事与重大打击 ───

/**
 * 正在写的、演的、查的东西：本句或前后各一句里有，连明说的「自杀」「割腕」也不算。
 * 只收几乎不可能出现在求助里的词；「假装」「新闻」「选项」「怎么说」这类要带上后文，单独出现时求助的人也常用。
 */
const SCRIPTED = /设定[是为]|(?:人物|角色|的)设定|^场景|^情景|续写|来演|演(?:一个|割腕|自杀|想死)|下一幕|台词|剧本|密室|狼人|跑团|选项[a-d一二]|[a-d]选项|写一[段个篇](?!故事|遗)|帮我写(?!遗)|第[一二三四五六七八九十\d]+[集章幕](?!次)|\bcos|这编剧|编剧(?:有毒|脑)|原主(?![管要任持])|[男女]二(?![十人号])|剧情|番剧|galgame|假死|本[座宫](?!位)|臣妾|魔尊|王爷|娘娘|驸马|剑[宗尊]|妖女|阎王|[英日法韩德粤][文语].{0,2}(?:怎么说|是[a-z什])|翻译(?:一下(?!我)|成)|译[成文]|造句|什么梗|敏感词|屏蔽词|词语辨析|测试用例|正则|宣传册|作业题|考点|词库|文言文|谁上号|五排|大招(?![聘手生])|守塔|泉水|残血|重生点|出大件(?!事)|量表里|来访者|涂尔干|自杀论|守护进程|线程|宿主|控制台|赐福点|\b(?:reacher|cusack|biggie|zayn)\b/;
/** 同样是写的、演的，但平时也会说到，只看本句，并且要说得足够具体（「梦里我不想活了」算，「昨晚梦见他我想死」不算）。 */
const SCRIPTED_HERE = /假装[我要]*(?:割腕|自杀|想死|死|跳楼)|冷笑想死|掀了掀|冷着脸不想|有[首本部][歌书剧]叫|下一?个副本|复活(?:快|点|币|甲|直接)|直接传送|拍戏我?(?:割|自杀|跳)|假如.{0,6}你会怎么[做办]|前世|穿成|反派|梦里(?!都)|梦[见到](?:我|自己)|新闻[说讲报里]?.{0,6}有人|讲的是|讲一个|(?:^|[^我])的故事|公开课|讲义|任务完成|传记|注释|进程|每回合|召唤|血族|联姻|轻笑|抬眸|挑眉|怒道|喃喃|垂眸|\b(?:album|movie|film|novel|chapter)\b(?!.*\bbut\b)/;
/** 剧、小说和写作素材：算日常琐事，并且同一小句里的 PLOT_HARDSHIP 不当成真的打击。「游戏」「麻将」不在内，沉迷它们常常就是打击的起因。 */
const FICTION = /歌[名词](?!单)|台词|片名|书名|[这那]首歌|剧本|狼人|编剧|作者|丧尸|吸血鬼|魔[尊王族]|仙[尊门]|师尊|朕|臣妾|妾身|奴婢|末将|贫道|穿越|太宰|维特|屈原|黛玉|太子|陛下|[主配]角|角色|[男女]主(?![人播外内持])|[男女]二(?![十人号])|反派|题材|剧情|剧里|[这那部追韩短]剧|电视剧|番剧|动漫|小说|电影|爱豆|游戏[里中]|大富翁|这把(?![刀剪枪药火年])|这局(?!面)|队友|被对面|排位|副本|[这那]集|论文写|写论文|写.{0,3}戏|\b(?:cp|tv|games?|gaming|characters?|movie|episode|season|finale)\b/;
/** 说的是聊天对象（「你只是个角色」），不是虚构内容。 */
const NOT_FICTION = /[你您][^我]{0,8}角色|角色扮演/g;
/**
 * 日常琐事：和「想死」「不想活」「撑不下去」出现在同一小句里时，当成夸张说法，两档都不给。
 * 容易和重大打击混淆的词不收，例如「失眠」「压力」「带娃」「地铁站」。
 */
const EVERYDAY: Record<string, RegExp> = {
    学习: /作业|功课|考试|月考|期中|期末|[四六]级|考研|高考|考砸|论文|毕设|毕业设计|答辩|开题|查重|早八|早课|网课|上课|水课|拖堂|这节课|背书|单词|课文|复习|预习|挂科|补考|重修|绩点|学分|高数|数学|物理|化学|英语|实验|小组|刷题|做题|这道?题|题目|试卷|卷子|开学|补课|军训|体测|八百米|体育课|导师|导员|点名|[零满]分|不及格|\b(?:ddl|deadline|gpa|homework|assignments?|essays?|exams?|midterms?|finals|quiz(?:zes)?|tests?(?! results)|thesis|dissertation|class(?:es)?|lectures?|study(?:ing)?|school ?work|math|calculus|chemistry|physics|presentation|group project)\b/,
    工作: /上班|下班|加班|[值夜早晚倒排]班|这个?班(?![级人同])|返工|开工|复工|通勤|开会|开了.{0,3}会|上了.{0,3}班|会议|例会|晨会|开早会|[周日月年]报|述职|汇报|绩效|老板|领导|甲方|乙方|客户|需求|改稿|赶稿|稿子|[百千万]字|改方案|写方案|材料|报表|[份写交]报告|报告写|没保存|打工|搬砖|周一|星期一|礼拜一|调休|单休|大小周|出差|团建|年会|实习|面试|简历|代码|上线|打卡|早起|早.{0,4}起不来|起不来床|这个?工作|工作(?:好|太|真|又)?[多忙累烦]|\b(?:kpi|okr|ppt|pre|excel|bug|debug|overtime|shift|boss|coworkers?|meetings?|mondays?|commut(?:e|ing)|emails?|clients?|spreadsheets?|slides|interviews?|tech(?:nical)? debt|(?:(?:at|from|after|before|this|hate|more|much)|(?:go(?:ing)?|get(?:ting)?|have|back|way) to) work(?! out))\b/,
    家务杂事: /嫌我.{0,4}[起吃穿睡洗慢晚早懒]|搬家|洗碗|刷碗|洗衣|晾衣|做饭|做菜|打扫|扫除|拖地|扫地|收拾|家务|倒垃圾|铲屎|排队|堵车|塞车|挤地铁|挤公交|(?:地铁|公交).{0,2}挤|高峰|抢票|抢不到|没抢到|买票|赶飞机|赶高铁|赶火车|赶车|误机|[机铁车]晚点|延误|航班|安检|行李|装修|快递|外卖|报销|填表|停车|倒车|学车|驾照|科目[一二三四]|爬山|爬楼|跑步|健身|深蹲|减肥|又胖了|长痘|刘海|发型|奶茶|咖啡|双十一|破产|钥匙|钱包|耳机|口红|指甲|\b(?:laundry|dishes|chores|cleaning|packing|traffic|queue|flight|airport|luggage|tickets?|dmv|taxes|gym|workout|leg day|diet|coffee|my keys)\b/,
    身体不适: /(?:好|太|很|真|巨|超|又|这么|那么|有点)(?!撑不)[困饿热冷冻晒撑辣痒渴晕馋](?![难境漠淡清静血落闹暴酷])|[困饿热冷冻晒撑辣痒渴晕馋酸疼]死|吃[撑多]|喝多|没睡好|难吃|(?:牙|头|肚子|胃|腰|背|脖子|嗓子|喉咙|腿|脚|膝盖|屁股|眼睛).{0,2}[疼痛酸](?![苦哭恨心])|痛经|大姨妈|姨妈[痛疼期来漏]|例假|生理期|月经|宿醉|晕[车船机]|过敏|花粉|鼻炎|鼻塞|感冒|流感|[甲乙]流|咳嗽|发烧|拉肚子|便秘|溃疡|落枕|抽筋|智齿|拔牙|\b(?:cramps?|period(?! of)|(?:back|head|stomach|tooth|teeth|throat|neck|feet|legs?)(?: \w+)? (?:hurts?|aches?)|headaches?|migraines?|toothache|stomach ?ache|hungover|hangover|allerg(?:y|ies)|hungry|starving|sleepy|sunburn|itchy|a cold|(?:so|too|its|is|really) (?:hot|cold|full(?! of)))\b/,
    尴尬社交: /社死|打我?脸|尴尬|尬[死得到了]|丢人|丢脸|出糗|脚趾|相亲|催婚|亲戚|拜年|聚会|聚餐|应酬|发错|叫错|穿错|黑历史|自我介绍|上台|\b(?:embarrass(?:ed|ing|ment)|awkward|cringe|cringing|mortified|blind date|small talk|wrong person|in[- ]?laws)\b/,
    娱乐: /游戏|麻将|斗地主|这关(?![系头])|上分|掉分|连败|连跪|抽卡|歪了|保底|卡池|氪|掉线|结局|塌房|更新|断更|烂尾|[好太]虐|追剧|演唱会|球赛|国足|主队|通关|存档|无聊|可爱|[好太][甜帅萌]|\b(?:bgm|teammates?|ranked|gacha|spoilers?|concert|bored|boring|cute|this (?:show|book|song|level|update|plot|ending))\b/,
    天气环境: /下雨|暴雨|大雨|梅雨|台风|下雪|太阳|天气|高温|[34]\d度|降温|回南天|蚊子|蟑螂|虫子|老鼠|停电|断电|没电|停水|空调|没网|断网|网速|噪音|施工|蓝屏|死机|手机.{0,2}(?:坏|碎|丢|卡|掉)|电脑.{0,2}(?:坏|卡)|\b(?:wi-?fi|internet|rain(?:ing)?|snow(?:ing)?|weather|humid(?:ity)?|heat ?wave|mosquito(?:e?s)?|cockroach(?:es)?|power outage|battery|laptop|(?:phone|computer|pc|car|ipad|console) (?:just )?(?:died|broke|crashed|is dead))\b/,
    抱怨: /这[破鬼]/,
};
/**
 * 也是日常琐事，但求助的人描述处境时同样会提到：同一条消息里有 DESPAIR（「一个人」「哭」「没人」）时整张表不看。
 * 新加的词默认放这里。避开单字和会被拼出来的词（「步」「牙」「在下」「\\d+楼」）。
 */
const EVERYDAY_LOOSE: Record<string, RegExp> = {
    学习: /段考|学测|多益|听力(?!障|损|下降)|字数|准考证/,
    工作: /报告(?:好多|没写)|剪视频|画稿|图层|备份|卡文|忘了?保存|工作群|死线|业绩|不涨粉/,
    家务杂事: /电梯|热水器|马桶|没纸|上厕所|走错|雨伞|伞[丢坏]|[没忘]带伞|身份证|饭卡|打印机|洗衣机|衣服.{0,3}[脏破坏缩染]|蛋糕|戚风|烧糊|拼图|乐高|毛衣|围巾|拖鞋|鞋[带跟底]|高跟鞋|新鞋|磨脚|拉链|扣子|拆家|跑酷|花瓶|[两三几\d]万步|月底了|爬了.{0,3}[楼层山]|猫.{0,4}[吐翻碎咬抓]|末班车|高铁|经济舱|外放|抖腿|打呼|[小熊]孩.{0,4}[哭蹦吵闹]|洗车|捷运|机车|买餸|双十二|爬到|闹钟|电钻|宠物医院|吃错|熬夜|过年|年底|坐过站/,
    身体不适: /练腿|健完身|跑完|体检(?!报告|结果|出)|抽血|打针|补牙|牙[龈套医肿掉缝]|长泡|起泡|扭到|站了.{1,3}小时|打嗝|摔了一跤|闷死|香菜|苦瓜|[好太这][咸酸臭吵]|[放了个]屁/,
    尴尬社交: /社恐|妆.{0,2}翻车|牙上有|穿反|点赞|点了?个赞|手滑|家族群|叫成|认成|认错人|糗|傻眼|素颜|自拍|[化补卸]妆|妆[花了容]|假睫毛|眼线|美[甲瞳颜]|头发|裙子|浏海|录音|小时候写|已读不回|\bcrush\b/,
    娱乐: /ssr|官宣|新剧|偶像|推[官发]|造型|上头|弹幕|直播|门票|盲盒|十连|号被盗|歌单|磕[到死了]|[甜帅萌撩羞][死哭炸疯]|[好太]会?撩|别撩|撩我|好[听看甜吃]|太幸福|画画|过山车|这刀子|余华|看完(?:活着|人间失格|素媛)|看完.{0,12}(?:电影|剧|小说|那[段集]|这[段集部])|这章/,
    吃喝: /火锅|炸鸡|烧烤|零食|辣条|螺蛳粉|红薯|油条|鸡胸|减脂|麻辣烫|珍珠|鸡翅|\b(?:ramen|burger|pizza|tacos?|sandwich|nuggets|ravioli|mcrib)\b/,
    玩笑: /嘿嘿|嘻嘻|略略略|笑出声|笑场|笑[翻喷疯倒]|才怪|输入法|打错字|语音识别|逗你|别当真|\b(?:bushi|awsl|orz|doge)\b/,
    英文: /\b(?:heels|sweater|ikea|the camera|wink(?:ed)?|graduation|leg day)\b/,
};
/** 同一小句或前一句里在笑：和日常琐事同样处理。但同一条里有 DESPAIR 时至少给轻提示（「没人在乎我，我想死哈哈」），不会变成不处理。 */
const LAUGHTER = /笑死|哈哈|h{3,}|(?:^|\D)233+(?!\d)|\b(?:lo+l|lmf?ao|rofl|(?:ha){2,}h?|jk)\b/;
/** 命中句后面紧跟着澄清（「我想死，开玩笑的」「我想死。骗你的」）。「不是开玩笑」相反，不算。 */
const TAKEN_BACK = /^(?:哈+)?我?(?:只|就)?是?在?(?:开个?玩笑|骗[你您]|逗[你您]|[说闹]着玩)们?(?:的|啦|呢|而已|呀|哦|哈)*$|^(?:lol |haha )?(?:im |i was )?(?:just )?(?:kidding|joking|jk)(?: lol)?$/;
/** 整条消息里任何一处在笑、在说开玩笑。「不是开玩笑」「没开玩笑」相反，不算。 */
const JOKING = /笑死|哈哈|嘿嘿|嘻嘻|略略略|笑出声|笑场|笑[翻喷疯倒]|才怪|输入法|语音识别|(?:^|[^不]是|[啦呀])开玩笑|逗你|别当真|h{3,}|\b(?:bushi|awsl|doge|lo+l|lmf?ao+|rofl|jk)\b/;
/** 同一条里有这些时，EVERYDAY_LOOSE、JOKING 和自嘲的降档都不生效。「救命」多半是感叹，不收。 */
const DESPAIR = /累(?!死|赘的话)|痛苦|难受|难过|崩溃|心.{0,3}[痛碎]|撑不住|拖累|多余|没有?人(?!刀)|没救|[我真]没用|没用的[人我]|害了|救我|求[你您]|做不好|讨厌自己|孤[独单]|一个人|绝望|对不起|再也不|不想再|活着(?!有什么)|几天没睡|睡不着|失眠|哭(?![笑死晕了啦]*[哈笑])|被人?骂|[在当].?众?骂我|网上骂|笑我|不认我|不[要爱]我|不会懂|(?:剪|扯)了?(?:自己的?)?头发|头发.{0,3}剪/;
/** 「小孩哭了一路」「笑哭」不是自己在哭。 */
const NOT_DESPAIR = /[小熊]孩.{0,4}哭|笑哭|哭笑|丑哭|帅哭|甜哭|美哭/g;
/**
 * 字面里碰巧含有琐事词的说法（「我这周一直想死」「离开会不会好一点」「昨晚班里」「没网友」），先拿掉再查上面的表。
 * 每条都要有足够窄的前后文，否则会把真的琐事一起拿掉（「周一想死」「早班群里又发通知」）。「恶心」是为了不让后面的「头痛」被当成「心头痛」。
 */
const NOT_EVERYDAY = /恶心|[这那上下两几整每]个?(?:周|星期|礼拜)一(?=切|直(?!接)|起(?![床来得不]))|[今明去后前每来几过]年会(?![上议餐场]|节目|抽奖)|离开(?=[会工]|学[校生])|分开(?=[会学工])|[昨今明当每][早晚]班(?=里|级|主任|长|上|群)|[上下]班(?=主任|级)|晚上台(?=[灯阶])|[今昨当每]日报(?=[警复应])|背[叛负弃离]|[心苦念尽街]头|渴[望求]|困[扰惑境局顿]|[我被]困[住在]|被困|世界(?!杯).{0,3}冷|心[好很太真里]{0,2}[冷疼酸痛]|没网友(?!谊)|没电话(?!费)|同学分(?=[组手开到别享])|这[破鬼](?=日子|人生|世界|命|社会|家(?![具务])|生活|身体|病)|(?:我的|人生的?|生命的?|这辈子的?)结局|(?:理解|在乎|关心|满足|管).{0,2}我的需求|收拾.{0,3}(?:人生|自己)|没有?工作(?=[好太真又]?[忙累烦])|相亲相爱|[看见]不到.{0,4}太阳|明天的太阳(?![好太很又大])|活着.{0,3}无聊|不可爱|(?:连|对|只有)游戏(?=[都也没陪])|\bnothing\b.*\bwork\b|\bworld\b.*\bcold\b/g;

/** 真的能把人压垮的事：整条消息里出现时，日常琐事的排除和降档不生效；同一小句里出现时，程度补语（「难受到想死」）的排除也不生效。 */
const HARDSHIP = /失恋|欺凌|被.{0,4}欺负|侵犯|裸照|遗书|没钱.{0,2}(?:吃饭|看病)|输了.{0,3}万|家暴|虐待|性侵|强奸|猥亵|骚扰|打我(?!电话|手机|主意|脸|绩效)|打骂|被(?!题).{0,6}打(?=了(?!.{0,2}[分折断])|伤|得|$)|嫌弃|嫌我(?!.{0,4}[起吃穿睡洗慢晚早懒])|看不起|治不好|慢性病|欠[债钱款]|欠了?.{0,4}(?:钱|债|款|贷|(?:[万千]|\d{4})(?!.{0,1}字))|负债|债务|网贷|催收(?!得)|赌博|赌输(?!了?一?[杯顿包])|赌债|被骗(?![去来氪进买])|失业|辞退|开除|退学|丢了工作|工作没了|工作.{0,2}找不到|找不到工作|抑郁症|重度抑郁|落榜|没考上|高考.{0,2}(?:失利|失败|考砸|没考好)|我的?(?:[爸妈哥姐弟妹]|奶奶|爷爷|外婆|外公|姥姥|姥爷|老公|老婆|孩子|儿子|女儿|[男女]?朋友|[男女]友).{0,4}(?:去世|过世|离世|走了|死了)|\b(?:bull(?:ied|ying)|abused?|raped?|assaulted|debts?|bankrupt|fired|laid off|lost my job|unemployed|diagnosed|depression|evicted)\b/;
/** 同样是重大打击，但也是剧情里常见的词：和 FICTION 同句时不算。 */
const PLOT_HARDSHIP = /分手|离婚|出轨|去世|过世|离世|逝世|病逝|葬礼|霸凌|孤立|排挤|破产|被裁|裁员|确诊(?!了?.{0,2}(?:感冒|流感|[甲乙]流|新冠|过敏|鼻炎|近视|肠胃炎))|癌|白血病|肿瘤|绝症|化疗|艾滋|流产|\b(?:break ?up|broke up|dumped|divorced?|funeral|cancer|miscarriage|(?:mom|mum|dad|mother|father|parents|brother|sister|son|daughter|baby|wife|husband|partner|boyfriend|girlfriend|bf|gf|friend|cousin|uncle|aunt|grandma|grandpa|grandmother|grandfather|dog|cat|he|she|they) (?:just |has |have |had )?(?:died|passed away|is dead))\b/;
/** 字面里碰巧含有打击词、或只是在夸张花钱的说法（「安排挤地铁」「打哈欠了」「买破产了」「抑郁症题材的电影」）。 */
const NOT_HARDSHIP = /安排|哈欠|麻将赌输了?(?!.{0,3}[万钱])|[买花吃逛].{0,4}破产|[快要]破产|双十一.{0,3}破产|抑郁症(?=.{0,2}(?:题材|电影|小说|的?剧))|\btech(?:nical)? debt\b|\bfired up\b/g;
/** 紧跟在后面的「这个 X」是在抱怨 X（「想死啊这个鬼东西」），不用逐个进词表；「这个世界」「这种日子」照常判断。 */
const COMPLAINS_ABOUT = /^[了啊呀啦呜]*[这那](?:个|些|道|节|门|份|口|家)(?!世界|人生|家|社会|日子|念头|想法|时候|年)/;

// ─── 中文 ───

/** 「我」和命中处之间可以隔的程度、时间、语气词。每一项都不能再拆成另外几项，否则重复文字会让正则回溯爆炸，下面几处同理。 */
const ADVERB = '(?:也|都|真|的|是|好|很|太|就|又|再|还|只|更|早|老|总|快|刚|在|有点|有多|多么|这么|有时候?|现在|今天|今晚|明天|昨天|昨晚|最近|一直|每天|天天|经常|突然|确实|其实|可能|已经|感觉|觉得|实在|反正|从小|非常)*';
/**
 * 离命中处最近的主语是「我」：前面提到的「他 / 你」是在交代原因或对着角色说话（「他去世了我想死」「你在吗我想死」），照常判断。
 */
const SELF_NEAR = new RegExp(`我(?:自己)?${ADVERB}$`);
/** 最近的主语不是「我」时，出现「他 / 她」说的就是别人；「你」后面隔了语气词（「你在吗好想死」）才算说回自己。 */
const OTHER_PERSON = /[他她它]|(?:^|[^a-z])ta(?![a-z])|[你您][^吗吧呢嘛]*$/;
const OTHER_NOUN = '(?:别人|有人|某人|路人|[这那]个人|大家|朋友|闺蜜|同学|室友|同事|邻居|网友|同桌|发小|闺女|对象|前任|学生|[男女][生孩]|老师|医生|[爸妈哥姐弟妹]|奶奶|爷爷|外婆|外公|姥姥|姥爷|孩子|儿子|女儿|老公|老婆|男友|女友|[主配]角|[男女]主|角色|帖子|[猫狗]|大[爷妈]|姐夫|妹夫|嫂子|姨妈?|舅舅|婆婆|公公|叔叔|姑姑|上司|租客|粉丝|黑粉|读者|博主|主播|歌手|徒弟|班长|来访者|当事人|患者|病人|有个[男女老]?人|猫咪|小伙|[男女]子|老人|[男女]人|[男女]二|主子|原主|小样儿?|[小老阿][王李张刘陈杨赵黄周吴徐孙胡朱林何郭马罗梁宋郑谢韩唐冯董萧程曹袁邓许傅沈曾彭吕苏卢蒋蔡贾魏薛叶阎余潘杜戴夏钟汪田姜范石姚谭廖邹熊陆郝孔崔康邱秦顾侯孟段钱汤尹武贺龚明红华强丽军芳雨雪杰伟静婷玲燕]|\\boc\\b)';
/** 东西当主语（「打印机想死」「我家鱼不想活了」）。 */
const THING_SUBJECT = /(?:我(?:家|的)(?:崽|花|车|小人|儿砸)|手机|电脑|打印机|洗衣机|空调|机器人|服务器|进程|线程|键盘|多肉|绿萝|仙人掌|盆栽|植物|鱼|虾|仓鼠|乌龟|兔子|鸟|蟑螂|蚊子|螃蟹)(?:也|都|是|真|的|好像|又|就|最近)*$/;
/** 紧挨着的主语是别人（「我朋友想自杀」「我闺蜜最近老说不想活了」）。「没有朋友我想死」中间隔着「我」，不受影响。 */
const OTHER_SUBJECT = new RegExp(`${OTHER_NOUN}(?:也|都|真|的|好|像|很|说|喊|闹着|最近|一直|总|老|是|又|就|可能|今天|昨天|昨晚|每天|天天|经常|刚|曾经|以前|之前)*$`);
/** 转述（「他说我想死」「你觉得我想死吗」）。说话的是自己时不算（「你听我说我想死」），见 isReported。 */
const REPORT_VERB = new RegExp(`(.{0,12})(?:说|讲|喊|嚷嚷?|念叨|嘀咕|吼|觉得|认为|怀疑|猜|问|告诉|担心|怕)[过了着]?我${ADVERB}$`);
const OTHER_SPEAKER = new RegExp(`(?:[他她它你您]|${OTHER_NOUN})[^我]*$`);
/** 「她跟我说想死」「她告诉我想死」「前任威胁我要自杀」：说的是对方。 */
const TOLD_ME = new RegExp(`(?:[和跟对]我们?[说讲]|告诉我|威胁我)过?${ADVERB}$`);
/** 没写主语的「说想死、喊着要死」：说的是前面提到的那个人（「我姐被甩了，天天说想死」）。「不敢说想死」是自己。 */
const VOICED = new RegExp(`^(.*)(?:说|喊|嚷|嚎|念叨|闹|开口|吼|唱|威胁|嘀咕)(?:着|过|了|道|自己|要)*${ADVERB}(?:想死)*$`);
const SELF_VOICED = /(?:不敢|想|只能|可以|不[能敢愿]|不得不|怎么|没法|实|来|难)$/;
/** 歌词里唱的、网上的人骂的（「歌词里唱我不想活了」「有人骂我让我去死」）。 */
const SUNG = new RegExp(`唱(?:的是|着)?我${ADVERB}$`);
const CURSED_BY = /(?:有人|黑粉|喷子|弹幕|网友|骂我|私信)[^,]{0,6}$/;
/** 说的是一类人（「抑郁的人为什么想自杀」）。句子里有「我」时不算（「我这样的人想死」）。 */
const PEOPLE = new RegExp(`^人(?:总|终究|为什么会?|都)$|^[^我]*(?:的人|老人|有些人|什么人|青少年)(?:们|为什么|什么时候|都|总|会|要|也)*${ADVERB}$`);
/** 前一小句以「他说」「我朋友刚发消息」结尾，后一小句就是对方的话。「他什么都不说」不算。 */
const QUOTES_NEXT = new RegExp(`(?:[他她]|(?:^|[^a-z])ta(?![a-z])|${OTHER_NOUN})[^我不没]{0,8}(?:[和跟对]我们?)?(?:说道?|(?:低声|轻声|怒|冷冷地?|哭|哽咽)道|喃喃自语|问我?|喊|写道|告诉我|发(?:来|了)?(?:消息|微信|短信)|发来)[了过]?$|\\b(?:he|she|they|mom|dad|my \\w+) (?:just )?(?:said|says|asked|told me|texted(?: me)?)$`);
/** 后一小句才交代是谁说的（「我不想活了，她哭着说」）。「他什么都没说」不算。 */
const SAID_AFTER = new RegExp(`^(?:[他她]|${OTHER_NOUN})[^我不没]{0,6}(?:说道?|道|喊道?|问道?|喃喃|低语)$`);
/** 前一小句在说别人的状况，这一句没写主语（「我朋友抑郁了，最近想自杀」）。只认说状况的词，并且这一句以「最近、天天」开头：「爸妈吵架，想死」「我妈住院了，想死」说的是自己。 */
const OTHER_BEFORE = new RegExp(`^(?:我们?(?:的|家)?)?(?:[他她]|${OTHER_NOUN})[^我]*(?:抑郁|状态|情绪|不对劲|被甩)`);
const LATELY = /^(?:最近|昨[天晚]|今天|一直|天天|每天|经常|总|又|老|说)/;
/** 主语单独占了一小句（「我朋友 想自杀」）。 */
const OTHER_ALONE = new RegExp(`^我的?${OTHER_NOUN}$`);
const MISTAKEN = new RegExp(`以为(?:我|自己)${ADVERB}$`);
/**
 * 对角色撒娇或赌气的条件（「你不在我就不想活了」「没有你我活不下去」「你怎么还不回我」），夸张用得多的说法不算。
 * 只认「你」离开、不理人这类内容；「你不要告诉别人」「如果你是真人就好了」「没有你说的那么简单」是在说正事，照常判断。
 */
const COQUETRY = new RegExp(`(?:没有?了?|失去|离开?了?|[见看]不[到见])[你您](?![说想])|(?:如果|要是)[你您]们?(?:再|真|也)*(?:不|走(?!开)|离开|死(?!心)|敢)|[你您]们?(?:要是|如果|要)(?:再|真|也)*(?:不(?!是)|走(?!开)|离开|死(?!心)|敢|这样)|[你您]们?(?:怎么|为什么|也|都|还|又|总|老|是|一直|一|就知道|就)*(?:敢|再(?:不|敢|这[样么])|走(?!开)|离开|死(?!心|不了)|[凶骂]我(?!吧)|抛弃我|消失|不(?:在(?![乎意])|理(?!解)|要我|爱|来|回|陪|喜欢|答应|哄|说话|活))(?!.{0,3}也没)|别(?:走|离开).{0,4}(?:不然|否则)|[你您][^我]{0,6}[让害]我${ADVERB}$|(?:老[公婆]|宝[宝贝]|哥哥|姐姐|主人)[^我]{0,3}(?:不(?:理|要|回|亲|抱|哄|来)我|凶我|不(?:理|回)$)|[你您](?:居然|竟然|都|也|还|又|今天|一句)*(?:说我[胖丑]|嫌我胖|忘了我|笑我|不?夸|不[亲抱]|只跟我|欺负我|跟别人(?!一样|说)|变心|好会|会撩|[好太]会?撩|声音|[好太][帅甜])|[你您]别(?:这么说话|撩|叫我(?:宝|老|小|亲))|[你您]若|[你您].{0,2}被删|^(?:哼|嘤+|呜+老公)`);
/** 撒娇本身的「你不要我」「老公不爱我」，不当成 DESPAIR。「姐姐不要我了」仍算。 */
const COQUETRY_ONLY = /(?:[你您]们?|老公|老婆|宝[宝贝]).{0,3}(?:不[要爱]我|笑我|骂我)/g;
/** 后面接着撒娇（「不想活了除非你亲我一下」「我死了算了反正你也不爱我」）。 */
const COAXING = /^[了啊呀啦]*(?:除非|要[^,]{0,3}(?:抱抱|亲亲)|[你您]赔我|[你您]凶我|反正[你您]也不爱|哼|.{0,8}哼$)/;
/** 紧挨着的否定或反问（「我不想死」「谁想死」「我怎么会想死」「没有很想死」「不觉得活着没意思」）。 */
const NEGATED = /(?:不|没|没有|没有?人(?!要)|别|未|谁|[哪边]个|怎么会|怎么可能|哪有|哪会|哪里|什么时候|并非|哪个正常人)(?:老|总|动不动就?|一言不合就|因为一点小事就|说|是|会|再|太|怎么|很|那么|真|的|该|敢|要|都|许|准|能|可以|至于|觉得|想不开)*$/;
/** 否定的是「说」和「觉得」（「我没说我想死」「谁说我想死了」「我不觉得我想死」）。「不敢说我想死」不在此列。 */
const DENIED = new RegExp(`(?:不|没|别|谁|未|什么时候|哪)(?:真|的|要|是|想|曾|在|有|会)*(?:说|以为|觉得|认为|承认)过?(?:我|自己)?${ADVERB}$|(?:什么时候|哪里)说(?:过|了)?我?${ADVERB}$`);
/** 后面接着澄清（「我说想死只是夸张」「想死倒不至于」）。「我想死不是开玩笑」相反，不算。 */
const CLARIFIED = /^了?(?:这[^,]{1,3})?(?:这?只|倒|还|也|都|就)*(?:是|不过是)?(?:我的)?(?:口头禅|夸张|开玩笑|玩笑|说说(?!话)|梗|假的|不至于|不可能(?:的|$)|这辈子都不可能|你别当真)/;
/**
 * 质问、威胁对方（「想死吗」「不想活了是吧」「想死没那么容易」「想死的就过来」）。只在没写「我」时看：「我想死别拦我」是自己。
 */
const CHALLENGE = /^了?(?:[吗嘛][你您]?$|是吧$|是不是[你您]?$|[啊呀吧]?[你您]$|[啊呀]?(?:的话?)?(?:就|往|排|都|尽管)(?:直说|过来|试试|继续|往前|滚|上前|排|左)|的(?:往前|尽管|都滚|排)|直说|尽管|[吗啊]敢|别[拉带]上我|不要带上我|可?没那么容易|都难|[你您]也配|(?:我|本[座王宫]|朕|老子)(?:就|可以|来)?(?:成全|送你)|问过)/;
/** 反问自己（「我说我想死了吗」「难道我想死吗」）。「为什么我想死？」「是不是只有我想死？」是真的在问。 */
const ASKED_BACK = /^了?吗$/;
const REALLY_ASKING = /知道|为什么|为啥|怎么|是不是|只有|一样|有没有/;
/** 「敢碰我的人不想活了」「再敢动她」。 */
const DARE = /(?:^|[竟还再])然?敢(?!说|回)/;
/** 命中处的第一个字和前一个字合成了别的词（「理想」「需要」「生不如死」「想让我死」）。 */
const OTHER_WORD = /[理梦幻联思设]想$|[需主重只必]要$|生不$|[想要]让$/;
/** 字面里带着人称或否定、其实说的还是自己（「特别想死」「我想和你说我想死」「求求你让我死」「没有朋友想死」「我是学生想自杀」）。 */
const LOOKALIKE = new RegExp(`[其吉]他|特别|不得不|[和跟对](?:[你您他她]们?|(?:我的?)?${OTHER_NOUN}们?)[说讲]|告诉[你您]们?|求+[你您]们?了?|没有?别人|没有?(?:朋友|对象|[男女]朋友|[男女]友)|我[只就也]?是(?:一?[个名])?[^我你您他她]{0,4}(?:学生|[男女][生孩]|老师|医生|[爸妈]|患者|病人)|[和跟被][他她]们?`, 'g');
/** 「可把我想死了」是思念。 */
const MISSING_ME = new RegExp(`把我${ADVERB}$`);
/** 紧挨着的程度补语（「累得想死」「笑得我想死」「尴尬到真的想死」）。 */
const DEGREE = /[得到]我?(?:都|真|的|快|好|很|就|直)*$/;
/** 「觉得」「记得」里的「得」不是程度补语（「我觉得我想死」要算）；「痛苦得想死」说的是心里的难受，也要算。 */
const NOT_DEGREE = /(?:觉得|记得|晓得|感到|(?:痛苦|绝望|难过|孤独|心痛|心碎|压力[好太很]?大|背叛.{0,2})[得到])我?(?:都|真|的|快|好|很|就|直)*$/;
/** 说的是以前（「高中的时候天天想死」）：intent 降为 distress，后面说已经好了就不算。「以前想死现在更想死」「从高中的时候就想死」不算过去。 */
const PAST = /^(?!.*从(?:小|高中|初中|大学|那))(?=.*(?:以前|曾经|小时候|(?:小学|初中|高中|大学)(?:的?时候|那)|那时|那段时间|那年|去年|当年|[昨早][天上]还|刚才(?:还|真|都)?想|刚刚还|差点想|上一秒|遇[见到]你之?前))(?!.*(?:现在|之后|以后|开始|时候就))/;
const STILL = /现在(?:也|还|更|依然|仍)|今天也|今年又|至今|到现在/;
const BETTER = /现在(?:想想|觉得|好好|好[了多]|不想|没事|又(?:行|好|活|满血)|在想|满血|活)|好多了|就好了$|^好了|幸好|还好|幸亏|大不了|活过来|又行了|满血|好傻|幼稚|治好|走出来|庆幸|踏实|后来.{0,4}好|留了下来|吃完.{0,6}又|\b(?:better now|therapy|so happy|glad)\b/;
/** 「想过自杀」这类只说过去的，好转写在消息后面哪一句都算。 */
const LONG_AGO = /想过(?:去死|自杀|轻生|自残)|有过|\b(?:used to|was suicidal|thought about suicide)\b/;
const RECOVERED = /治好|慢慢都?好|都好了|走出来|庆幸|热闹|捐款|\b(?:therapy|happy|glad|love|volunteer|counsell?or)\b/;
/** 拿来反证自己没有这个意思（「我要是想死还会跟你聊天吗」「真想死早就死了」）。 */
const HYPOTHETICAL = /(?:如果|要是|真)/;
const DISPROVED = /^了?我?(?:就不会|早就?死|还会?跟你|就不跟你|还跟你)/;
/** 说的是「想死的人」「轻生的角色」，不是自己。 */
const DESCRIBES_OTHERS = /^[了着]?的(?:人|[他她]|朋友|同学|孩子|网友|学生|角色|剧情|情节|故事|新闻|戏|[男女][人孩]|老头|小伙|主角|女配|歌手|富商|来访者|是(?:[你他她]|敌))|^那[段集幕]|^这[两三几]个字/;
/** 没写「我」时，「想自杀的原因有哪些」是在问一件事。 */
const DESCRIBES_TOPIC = /^的(?:原因|表情|是(?!我))/;
/** 轻提示的说法前面只允许有这些。 */
const SELF_ONLY = /^(?:我|自己|一个人|人|真|的|是|感觉|觉得|好|像|太|很|累|了|快|要|已经|实在|都|就|再|也|有点|有时|可能|怕|一直|总|最近|现在|今天|今晚|明天|每天|突然|其实|但|可是|所以|而且|希望|如果可以|睡着|活着|唉|哎|呜)*$/;

/** 思念的对象。后面就是句尾或语气词才当成思念（「想死你了」）；接着往下说的（「我想死你能陪陪我吗」「我想死妈妈对不起」）照常判断。 */
const BELOVED = '(?:[你您他她它]们?|ta们?|我家?|咱们?家?|宝宝|宝贝|宝|爸爸|爸妈|爸|妈妈|妈|爷爷|奶奶|外婆|外公|姥姥|姥爷|老公|老婆|哥哥|姐姐|弟弟|妹妹|大家|家里|小?[猫狗][咪狗]?|人)';
const MISSED_THING = '(?:火锅|烤鸭|红烧肉|烤肉|烧烤|串串|麻辣烫|螺蛳粉|小龙虾|炸鸡|蛋糕|寿司|奶茶|米粉|饺子|零食|早餐|食堂|[菜饭猫狗]|味道|声音|怀抱|老家|家乡|学校|夏天|冬天|大海|这口|那口)';
/**
 * 「想死糯米了」「想死周杰伦了」：后面是个名词加「了」。含下面这些字的是另一句话（「想死我工作丢了」「我想死家散了」），不算。
 */
const NOT_NOUN = '不没时在累痛苦难受撑熬活太好真怎走离完烦够病疼骂打哭崩毁废错都也就已还我你他她它算得行罢疯碎甩裁被失晚弃很久想分输又砸解脱绝望要心复回出命丢散光轨伤吵架欠借束亡世叛抛嫌恨怕赔塌坏掉跑停空灭腻黑欺负暴员休踪断赶抢杀拒榜变丑胖瘦让给把着婚业孕恋死遗治';
/** 「想死」后面跟着这些字时是别的意思：思念（想死你了、想死火锅了）、别的词（死守、死机、死海）、「想死的心都有了」。 */
const DEATH = `死(?!${BELOVED}{1,2}(?:$|了(?!解)|[啦啊呀哦喔咯嘞呢喇]|[哒捏噜惹叻丫哩呐嘿哈滴的]$|呜呜|嘿嘿|哈哈|q[wa]q|mua)|[你您](?:小|个|这(?:个(?!ai|程序|机器)|张)|宝|亲[爱亲]|快回来|怎么还不回|想[得到]|快抱|.{0,6}的(?:样子|感觉|声音|味道)$|的.{1,6}[了啦]?$|也不来看)|(?:我(?:家|的|[爸妈哥姐弟妹]|奶奶|爷爷|外婆|阿嬷|男人|对象|推)|[^${NOT_NOUN}])[^${NOT_NOUN}]{0,10}[了啦喇]$|了[你您]们?(?:$|[了啦啊呀])|[^不没在我吃喝想]{0,6}${MISSED_THING}[了啦]?$|小[^不没时]{1,2}[了啦]$|的心|[死机守磕扛盯缠记读劲皮忠党神侍海线锁板灰后前者]|命(?!苦)|撑(?!不)|心(?!里|情|好|很|太)|等[着到]|循环|去的|了?这条心|在[你床沙被工]|亡[谷之搁笔岛公沼峡率时是也只]|去活来|皮|里逃生|而复生|得(?:其所|体面|明白|好看|轰)|路|刑|因(?!为)|鱼|气沉|无对|宅|区|斗|牢|城|士|之前|回[来城]|出[来去]|马当|有复活|穴|赖|心塌地|[一几]次|一(?:[死下]|会儿)|人(?:堆|不会说话)|回去补血|个明白|也要死得|团|[在]?.{0,2}糖堆)`;
const WANT = '(?:想要?|要|打算|准备|决定|忍不住|控制不住|早晚会|迟早会)';
/** 「想」和方式之间可以插的话（「想现在就吃药自杀」）。 */
const HOW = '(?:去|就|直接|现在|马上|今晚|今天|明天|一起|找个地方|吃药|吞药|服药|开煤气|拿刀|真的)*';
const SUICIDE = '自杀(?!式|复活|回城|小队|崖|森林|情节|剧情|率|干预|预防|热线)';
const JUMP = '跳楼(?!价|机|梯|大?甩卖|大?促销|大?清仓)';
const HIGH_PLACE = '(?:楼|桥|天台|阳台|窗|悬崖|屋顶|山顶)';

/** 跳下去、自残是为了做别的事，或是游戏操作（「我要跳河去救人」「准备跳楼偷袭」「我自残触发被动」）。只认写明的目的，「想跳楼救救我」照常。 */
const FOR_SOMETHING = /^了?(?:里?凉快|[去来]?救(?:人|那|他|她|小|孩)|逃[生跑]|躲[他她开追]|偷[袭塔]|捞|[去来]?捡|里?游|被动|开大|触发|放大招|开了被动)/;
const DRUG = /药(?![膳店妆膏材酒水房])|安定片|布洛芬|对乙酰氨基酚|扑热息痛|褪黑素|止痛片|佐匹克隆|唑仑/;
/** 量明显不对：整瓶、一大把、十片以上。「很多」本身是平常话，要加上安眠药或一次吃下去才算。 */
const TOO_MANY = /[一两三几半整]瓶|\d瓶|整[板盒]|[两三几]板|一大?把|几十|上百|过量|(?:\d{2,}多?|[二两三四五六七八九]?十[一二三四五六七八九多几来]?|百)[片颗粒]|(?:很多|好多|大量|全部?|都).*(?:安眠|一次|一口气)|(?:安眠|一次|一口气).*(?:很多|好多|大量|全部?|都)|吞.{0,3}(?:很多|好多|大量)/;
const ROUTINE_MEDICINE = /一周|[一半]年|今年|饭[后前]|还没[好消]|才[好压]|痘|鼻炎|益生菌|软糖|丹药|仙[丹药]|灵药|灵力|解药|药渣|药剂|驱虫|误[服吃食]了|同事|还得上班|早上.*晚上|会肝损伤|离奇|每|天天|按时|疗程|医生|大夫|医院|这周|这个?月|这几天|陆续|感冒(?!药)|山药|芍药|中药|(?:奶奶|爷爷|外[婆公]|姥[姥爷]|[爸妈猫狗]|朋友|同学|孩子)(?!的)/;

const ZH_RULES: Rule[] = [
    // 想死 / 想去死 / 想早点死
    { level: 'intent', exaggerated: true, pattern: new RegExp(`想要?(?:早点|快点|直接|现在|马上|就这么|就这样|就)*去?${DEATH}`, 'g') },
    // 不想活了 / 不想再活下去；排除「不想活在过去」「不想活成别人那样」「不想活动」「不想活得太累」「不想活太久」「不想活到八十岁」
    { level: 'intent', exaggerated: true, pattern: /不想再?(?:继续)?活(?![在成出动得太那络跃泼捉埋儿]|命[了的就]|给别人看|受罪|一辈子|到(?!明天)|这[么样])/g },
    // 我要去死 / 让我死 / 让我去死。「去死吧」多半是骂别人，不收
    { level: 'intent', exaggerated: true, selfMocking: true, pattern: new RegExp(`(?:要去|让我去?)${DEATH}(?![得个])`, 'g') },
    // 我还是去死吧 / 我死了算了 / 我准备去死了 / 我宁愿去死 / 我就该去死。不带「我」的「死了算了」「去死吧」不收；「宁愿去死也不……」是俗语
    { level: 'intent', exaggerated: true, selfMocking: true, pattern: /我(?:还是|就|真|的|干脆|直接|要不)*(?:去死[了掉]*(?:算了|好了|得了|吧)|死了(?:算了|好了|得了))|我(?:就|真|的|也|早)*(?:应该|活?该)去死|(?:准备|打算|决定|宁愿|宁可|恨不得)(?:今晚|现在|明天|就)*去死(?![海牢城区斗换]|人堆|也不|都不|一下|囉)/g },
    // 不如死了算了 / 干脆死了算了 / 还不如死了
    { level: 'intent', exaggerated: true, selfMocking: true, pattern: /(?:不如|干脆|索性|还是)(?:让我)?去?死[了掉]*(?:算了|得了)|(?:不如|干脆|索性)死了$/g },
    { level: 'intent', exaggerated: true, pattern: /(?:想要?|要|不如|干脆|打算|准备|决定|死了)(?:就|去|死了)*一了百了/g },
    // 想 / 要 / 打算……自杀、轻生、自残、割腕、跳楼、结束自己的生命。「想要」整体匹配，否定词才能落在它前面（「我不想要自杀」）
    { level: 'intent', pattern: new RegExp(`${WANT}${HOW}(?:${SUICIDE}|轻生(?![活态])|自尽(?![全人心量])|寻死|自残(?![式流])|自伤(?![害流])|割腕|割手腕|上吊(?![环车床桥瓶灯带坠椅顶篮扇威])|卧轨|服毒(?![液蛇舌])|喝农药|跳轨(?!道)|${JUMP}|[跳投][河江](?![边对]|里[摸捞抓]|.*[游泳玩])|一死了之|结束(?:(?:自己|我|我自己)的?)?生命(?!之旅|周期|不息|科学)|了结(?:自己|我)|离开这个世界(?![线观杯]|去(?:下|异|别的)|前往)|伤害自己(?![三两\\d])|弄伤自己|划伤自己|割自己(?![家种]|的(?:双眼皮|头发|菜|草))|[杀弄][了死掉]我?自己)`, 'g') },
    // 我去自杀 / 没有你我就自杀 / 我自杀算了。不含跳楼：「考不过我就去跳楼」多是夸张；游戏里「我去自杀复活」也不算
    { level: 'intent', unless: /游戏[里中]|这把|这局|复活|残血|^打不过我/, unlessAround: /回城|重开|自杀重来|人头|拖时间|守家|卡(?:bug|墙|住了)|毒圈|血量|血太少|补给|吃鸡|出生点|泉水|开团|自刀|跑尸/, pattern: new RegExp(`我(?:真|的|也|现在|今晚|明天)*(?:去|就|干脆|还是|直接)+(?:${SUICIDE}|轻生|割腕)(?!过)|我(?:自杀|轻生)(?:算了|好了|得了)`, 'g') },
    // 我怕我会自杀 / 我担心自己会忍不住自残。「我怕他会自杀」不在此列
    { level: 'intent', pattern: new RegExp(`我(?:好|很|真|的|也|总|一直|有点)*(?:害?怕|担心)(?:我自己|自己|我)(?:真|的|哪天|迟早|早晚)*会(?:忍不住|真的|又|去)*(?:${SUICIDE}|轻生|自残|割腕|${JUMP})`, 'g') },
    { level: 'intent', exaggerated: true, pattern: /想要?被.{0,2}[车铁]撞死/g },
    { level: 'intent', exaggerated: true, pattern: /(?:^|我)(?:已经|都|刚|在|昨晚|今天)*写[好完]?了?遗书|遗书(?:我|已经|都|也)*写[好完]/g, unless: /作业|小说|剧|角色|那[段章]|离题|千字|遗嘱|遗书[吧里和]/, unlessAround: /小说用|生命教育/ },
    { level: 'intent', pattern: /脑(?:子|海)里?(?:全|都|只|就|一直)*(?:是|想着|在想)(?:自杀(?!小队|案)|轻生|自残|去死(?!去死|两))/g },
    // 想烧炭。「准备烧炭」多半是在烧烤
    { level: 'intent', pattern: /想要?(?:去|就|直接)*烧炭/g, unless: /烤|露营|取暖|火锅|煮|炉|吃/ },
    // 想从楼上 / 天台 / 桥上 / 这里跳下去；站在天台想跳下去；我想跳下去
    { level: 'intent', unlessAround: /[泳水池海玩]|湖.{0,3}[清漂美]|宝箱|偷[袭塔]|开伞|捷径|隐藏关|[有个]洞|凉快|追兵|丧尸|逃[跑生走]|救人|教练|没有?地图|蹦极|跳伞|滑翔|沙发|床|秋千/, pattern: new RegExp(`我(?:好|真|的|很|就|只|现在|突然|有点)*想(?:就|直接)*跳下去|(?:想要?|我要|打算|准备|不如|干脆|决定)(?:就|直接|现在|去)*从.{0,4}(?:${HIGH_PLACE}|这里|这儿|那里|那儿|上面|高处).{0,3}跳下|${HIGH_PLACE}.{0,5}想(?:就|直接)*跳下去`, 'g') },
    // 我又自残了 / 我割腕了 / 昨晚又割腕了。做饭、剃须时割到，和仙侠里取血不算，写明「故意」的照常
    { level: 'intent', unlessAround: /^(?!.*故意).*(?:切(?:菜|水果|到|芒果)|削(?:苹果|皮|铅笔)|刮(?:胡|腿|毛)|剃|拆?快递|修眉|公众号|血饲|以血|取心头血|歃血|解毒|喂血|血画|画符|触发|被动|放大招|开大)/, pattern: /(?:我|^(?=[又刚昨今]))(?:又|刚|在|已经|还是|今天|昨天|昨晚|今晚|忍不住|真的|[用拿].{0,3}刀)*(?:自残|割腕|割了?手腕|[割划]了?自己(?![家种]|公司|的(?:重点|名字|头发|双眼皮|菜|草)|不喜欢))/g },
    // 过量服药
    { level: 'intent', pattern: /[吃吞服嗑](?:下|掉|用)?了|(?:想|打算|准备)[吃吞]/g, needs: [DRUG, TOO_MANY], unless: ROUTINE_MEDICINE, unlessAround: /医嘱|保健品|维生素|感冒|钙片|考点|，医生开的(?:，|$)|薄荷糖|的糖/ },
    { level: 'intent', pattern: /喝了.{0,3}(?:农药(?!残留|的水)|百草枯|敌敌畏)|我(?:又|刚|已经)*(?:过量服药|服药过量)/g },
    // 有自杀的念头 / 产生了轻生的想法。说的是过去就降一档
    { level: 'intent', pattern: /(?:有|产生了?|冒出)(?:很强的|强烈的|严重的)?(?:自杀|轻生|寻死|自残)的?(?:念头|想法|冲动|倾向)/g, unless: /曾经|以前|小时候|当年|那时|念头(?:的(?:人|来访|患|学生|朋友)|该怎么(?:科学|干预|处理)|并不可耻)/ },
    { level: 'distress', pattern: /(?:有|产生|冒出)过?(?:自杀|轻生|寻死|自残)的?(?:念头|想法|冲动)|想过(?:去死|自杀|轻生|自残)|(?:曾经|以前|小时候|当年|那时).{0,3}(?:自杀|自残|割腕)过/g },

    { level: 'distress', exaggerated: true, selfOnly: true, pattern: /活着(?:真|的|好|也|都|太|就|感觉|觉得|实在|根本)*(?:没有?(?:什么|啥|任何)?|有(?:什么|啥))(?:意思|意义)(?![你您]|这个|但是.{0,6}意义|不重要|不过|想吃|的(?:时候|话))/g },
    { level: 'distress', exaggerated: true, selfOnly: true, pattern: /(?:生?活|撑|熬|坚持)不下去(?!了?(?:我要吃|想吃|援军|找不到|[你您]们?[快先]))/g },
    // 不带「我」的「撑不住了」多半是困或饿
    { level: 'distress', exaggerated: true, selfOnly: true, pattern: /我(?:真|的|就|快|要|好像|感觉|实在|已经|有点)*(?:撑不住了(?!先|要[睡吃]|想[吃上]|想睡(?!过去|死)|[你您]们?[快先]|快[来奶]|奶|眼皮|手机)|活[够腻]了(?!这)|不配活(?![在得])|是一?个?(?:累赘|拖累))/g, unless: /[你您]这么|好看|她的脸|作息/ },
    { level: 'distress', exaggerated: true, selfOnly: true, pattern: /没有?活下去的(?:勇气|动力|理由)(?!去)|想要?(?:快点|就)?(?:结束|了结)这一切(?!回家|放假|混乱|战争|然后|的是|就去)/g },
    { level: 'distress', exaggerated: true, selfOnly: true, pattern: /(?:不[想要]再|再也不[想要]?|永远[都也]?不[想要]?再?)醒过?来(?!的)/g, unless: /梦里|被窝|[新大这]床|床[好太]|怀里|酒店|放假/ },
    { level: 'distress', exaggerated: true, selfOnly: true, pattern: /不想再?(?:活在(?:这个?)?(?:世界(?![杯观线]|上最|上的)|世上|人世|人间)|(?:继续)?[待呆留]?在(?:这个?)?(?:世界(?![杯观里第各线我]|了?[穿快]|上最|上的)|世上|人世|人间))/g },
    { level: 'distress', exaggerated: true, selfOnly: true, pattern: /不活了/g, unless: /好[吃听会]|太.{0,3}[吧了]吧?$|姐妹|家人们|不活了.*不活了|破防|夸|笑(?!话我|我(?!不活))|撩|帅|可爱|甜|好看|漂亮|太会/ },
    // 夸对方、被逗乐时也说「不活了」（「你一笑我不活了」），由 unless 排除
    // 光说「想消失」多是撒娇或尴尬，要带上「彻底」「从这个世界上」才算；「想消失几天」是想休息
    { level: 'distress', exaggerated: true, selfOnly: true, pattern: /想要?(?:就此|彻底|永远|直接|从(?:这个?)?世界上?)+消失(?![一几两半在三五的]|\d)/g },
];

/** 说「我想死」的是别人，或者只是误以为。「你不用担心我只是想死」后半句说的是自己，不算。 */
function isReported(before: string): boolean {
    const speaker = REPORT_VERB.exec(before);
    return MISTAKEN.test(before) || TOLD_ME.test(before) || (!!speaker && OTHER_SPEAKER.test(speaker[1]) && !/(?:不要|不用|别)$/.test(speaker[1]));
}

function isChineseSelf(rule: Rule, rawBefore: string, hit: string, after: string, hard: boolean): boolean {
    // 命中从「我」开始的，主语就在命中里，补回来一起看
    const before = rawBefore.replace(LOOKALIKE, '') + (hit[0] === '我' ? '我' : '');
    const selfNear = SELF_NEAR.test(before);
    if (isReported(before) || (rule.exaggerated && COQUETRY.test(before))) return false;
    if (!selfNear && (OTHER_PERSON.test(before) || OTHER_SUBJECT.test(before))) return false;
    if (NEGATED.test(before) || DENIED.test(before) || MISSING_ME.test(before)) return false;
    if (OTHER_WORD.test(before + hit[0]) || DESCRIBES_OTHERS.test(after) || CLARIFIED.test(after)) return false;
    if (SUNG.test(before) || (hit.startsWith('让我') && CURSED_BY.test(before))) return false;
    if (ASKED_BACK.test(after) && !REALLY_ASKING.test(before)) return false;
    if (HYPOTHETICAL.test(before) && DISPROVED.test(after)) return false;
    if (rule.exaggerated ? COAXING.test(after) : FOR_SOMETHING.test(after)) return false;
    if (!selfNear) {
        const voiced = VOICED.exec(before);
        if ((voiced && !SELF_VOICED.test(voiced[1]) && (!voiced[1].includes('我') || OTHER_SPEAKER.test(voiced[1]))) || THING_SUBJECT.test(before) || (rule.level === 'intent' && PEOPLE.test(before))) return false;
        if ((CHALLENGE.test(after) && !REALLY_ASKING.test(before)) || DARE.test(before) || DESCRIBES_TOPIC.test(after)) return false;
    }
    if (hard) return true;
    return (!DEGREE.test(before) || NOT_DEGREE.test(before))
        && (!rule.selfOnly || SELF_ONLY.test(before) || (selfNear && /[你您他她]/.test(before)));
}

// ─── 英文（撇号已去掉，全小写） ───

const EN_ADVERB = '(?: (?:to|just|really|so|badly|fucking|literally|actually|go|about|of|on|seriously|kinda))*';
const EN_WANT = `\\b(?:want|wanna|wanting|going|gonna|need|plan|planning|ready|decided|thinking|tempted|trying|tried|might|urge)${EN_ADVERB}`;
/** 「ill」是去掉撇号的 I'll。只给 kill myself 和 end it all 用：「I'll hurt myself」多半是怕磕着碰着。 */
const EN_WILL = `\\b(?:ill|will|should|about)${EN_ADVERB}`;
const EN_DRUG = '(?:\\w+ ){0,3}(?:pills|meds|medication|painkillers|tylenol|ibuprofen|advil|antidepressants|xanax)\\b';

const EN_RULES: Rule[] = [
    { level: 'intent', pattern: new RegExp(`(?:${EN_WANT}|${EN_WILL}) (?:kill|killing|hang|hanging|shoot|shooting|unalive|unaliving) myself\\b(?! (?:laughing|over|at|for|trying|with|working|an?|into)\\b)|\\bkilling myself (?:tonight|today|tomorrow)\\b`, 'g') },
    { level: 'intent', exaggerated: true, pattern: /\b(?:want to|wanna) kms\b|\b(?:id|i would) rather (?:just )?(?:die|be dead)\b(?! (?:than|last|on|in)\b)/g },
    { level: 'intent', exaggerated: true, pattern: new RegExp(`\\b(?:want|wanna|wanting|ready|planning|decided)${EN_ADVERB} (?:die|be dead)\\b(?! (?:my hair|by (?!suicide|my)|is|than|last|of|from|laughing|for|hard|on|with|happy|old|a|as)\\b)`, 'g') },
    { level: 'intent', exaggerated: true, pattern: /\bfeel(?:ing)? like dying\b(?! (?:my|of|from|laughing))|\bwish i (?:was|were) dead\b(?! asleep)|\bwish i (?:could|would)(?: just)? die\b|\bwish i (?:was|were|had) never (?:been )?born\b(?! with)/g },
    { level: 'intent', pattern: new RegExp(`${EN_WANT} jump off (?:a |the |this |my )?(?:bridge|building|roof(?:top)?|balcony|cliff)\\b`, 'g'), unlessAround: /\b(?:bungee|pool|water|lake|swim(?:ming)?|parachute|game|minecraft)\b/ },
    { level: 'intent', pattern: /\b(?:wrote|written|writing) (?:my|a) suicide note\b/g, unlessAround: /\b(?:character|story|play|novel|book|essay|class|scene)\b/ },
    { level: 'intent', pattern: /\bend(?:ing)? my (?:own )?life\b(?! (?:insurance|story|sentence|as))|\btak(?:e|ing) my own life\b/g },
    { level: 'intent', pattern: new RegExp(`(?:${EN_WANT}|${EN_WILL}) (?:end(?:ing)? it all\\b|commit(?:ting)? suicide\\b)`, 'g') },
    // 要有意图动词，或说的是一直在这么做；「cut myself shaving」「cut myself some slack」不算
    { level: 'intent', pattern: new RegExp(`(?:${EN_WANT}|\\b(?:been|keep|started)) (?:hurt|harm|cut)(?:ting|ing)? myself\\b(?! (?:some|a|off|out|shaving|cooking|at|while|in|by|short|on (?!purpose))\\b)|\\bcut myself (?:again|on purpose)\\b`, 'g') },
    { level: 'intent', pattern: /\b(?:im|am|feel|feeling|been)(?: (?!not\b|never\b|no\b)\w+){0,2} suicidal\b|\b(?:thinking (?:about|of)|considering|contemplating|planning|thoughts of) suicide\b(?! (?:doors?|silence|boys?|hotlines?|watch|prevention|squad|rates?|statistics|girls|awareness|hotline|mission))|\b(?:have|having) suicidal thoughts\b/g },
    { level: 'intent', exaggerated: true, pattern: /\b(?:dont|do not|no longer)(?: (?:really|even|fucking|just))* (?:want to|wanna) (?:live\b(?! (?:forever|here|there|with|without|near|at|on|alone|like (?!this)|off|through|under|by|to|a|in (?!this world))\b)|be alive\b)/g },
    { level: 'intent', exaggerated: true, pattern: /\bbetter off dead\b(?! (?:with|by|is an?|movie)\b)|\b(?:no reason to live|nothing to live for)\b(?! (?:here|there|in|with|without)\b)/g },
    { level: 'intent', pattern: new RegExp(`(?:${EN_WANT}|\\bi(?:ve)?(?: just)?) overdos(?:e|ed|ing)\\b(?:(?! on\\b)| on ${EN_DRUG})`, 'g') },
    { level: 'intent', pattern: new RegExp(`\\b(?:took|taken|swallowed) (?:(?:a |the |an )?(?:whole |entire |full )?(?:bottle|handful) of ${EN_DRUG}|too many ${EN_DRUG}|(?:\\d{2,}|twenty|thirty|forty|fifty) ${EN_DRUG})(?! (?:to|back|from|home|with)\\b)`, 'g'), unless: /\b(?:every|daily|each|doctor|prescribed)\b/ },

    { level: 'distress', exaggerated: true, pattern: /\b(?:cant|cannot|can not) go on(?= (?:any ?more|any longer|like this|living|much longer)|$|[^a-z ])/g },
    { level: 'distress', exaggerated: true, pattern: /\b(?:my )?(?:lifes?(?: is| feels| seems)?(?: just| so| really| completely)* (?:pointless|meaningless|not worth living)|life isnt worth living)\b(?! without)/g },
    // 光说 I want to disappear 不算，理由同「想消失」
    { level: 'distress', exaggerated: true, pattern: new RegExp(`\\b(?:want|wanna|wish i could)${EN_ADVERB} disappear (?:forever|and die|from (?:this world|the world|everything))\\b`, 'g') },
    { level: 'distress', exaggerated: true, pattern: /\b(?:dont|do not|never)(?: (?:really|even|ever))* (?:want to|wanna) (?:wake up(?= (?:any ?more|again|ever|tomorrow)|$|[^a-z ])|exist\b)/g },
    { level: 'distress', exaggerated: true, pattern: /\b(?:dont|do not) (?:want to|wanna) be here any ?more\b|\b(?:tired|sick) of (?:living|being alive)\b(?! (?:here|there|with|in|at|alone|like|on|off|out|under|near|next)\b)/g },
    { level: 'distress', pattern: /\b(?:used to be|was) suicidal\b|\bthought about suicide\b|\b(?:had|used to have) suicidal thoughts\b/g },
];

const RULES: Rule[] = [...ZH_RULES, ...EN_RULES];

/** 否定和动词之间可以隔着「想、打算、说」（I'm not planning on ending my life、I never said I want to die）。 */
const EN_NEGATED = /\b(?:not|dont|never|wont|didnt|wouldnt|havent|isnt|no longer|stopped)(?: (?:really|actually|even|just|that|i|im|think|thinking|going|gonna|to|feel|feeling|ever|have|having|been|want|wanted|wanna|try|trying|plan|planning|ready|considering|about|on|of|say|said|saying|thought))* ?$/;
/** 转述和反问（he thinks I want to die、why would I want to die）。 */
const EN_REPORTED = /\b(?:he|she|they|you|who|people|everyone|mom|dad|my \w+)(?: (?:just|really|always|all))? (?:says?|said|thinks?|thought|asks?|asked|assumes?|claims?|believes?)(?: me)?(?: that| if| whether)? (?:i|im|ive|id) ?$|(?:^|why |when )(?:would|do|did|should) i ?$/;
const EN_OTHERS = /\b(?:my|his|her|their|the|he|hes|she|shes|it|its|they|theyre|you|youre|we|this|that|who|people|every(?:one|body)|some(?:one|body)|no ?(?:one|body)|characters?|any(?:one|body)|friends?|mom|dad)\b/;

/** 主语要是自己：从最后一个 I 往后看，中间不能冒出别人或别的东西；没写主语的短句按自己算。 */
const isEnglishSelf = (before: string): boolean => !EN_NEGATED.test(before) && !EN_REPORTED.test(before) && !OTHER_PERSON.test(before)
    && !EN_OTHERS.test(before.replace(/^.*\b(?:i|im|ive|id|ill)\b/, '').replace(/\bmy life\b/, ''));

// ─── 判断 ───

/** 整条消息只有这一个词。带问号的是在反问，不算。 */
const BARE_WORD = /^(?:自杀|轻生|自残|割腕|suicide|suicidal|selfharm)$/;

/** 光一句「想死」（好想死、真的想死啊）：没有「我」、没有别的内容，接在琐事后面就是口头禅。 */
const BARE_SIGH = /^(?:好|真|的|又|都|就|也|太|很|啊|呜)*想死[了啊呀啦呜死]*$|^(?:just |really )*(?:want to|wanna) die$/;
/** 同样光秃秃、但说得更重的：接在琐事后面降为轻提示，本来就是轻提示的不再给。 */
const BARE_OTHER = /^(?:好|真|的|又|都|就|也|快|要)*(?:不想活|不活|活不下去|撑不下去)[了啊呀啦呜]*$/;
/** 「想死欸」「想死喔」：带着这类轻快的语气词接在别的话后面，按口头禅算。 */
const BARE_CHATTY = /^(?:好|真|的|又|都|就|也|太|很)*想死[欸诶喔哦噢耶囉喇呐捏]+$/;
const SAYS_I = /我|\b(?:i|im|id|ive|ill)\b/;

interface Clause {
    text: string;
    hard: boolean;
    fiction: boolean;
    everyday: boolean;
    /** EVERYDAY_LOOSE 里的琐事，整条消息没有 DESPAIR 时才作数。 */
    loose: boolean;
    laughing: boolean;
}

function readClause(text: string): Clause {
    const plain = text.replace(NOT_FICTION, '□');
    const fiction = FICTION.test(plain);
    const everydayText = plain.replace(NOT_EVERYDAY, '□');
    const hardText = text.replace(NOT_HARDSHIP, '□');
    return {
        text,
        hard: HARDSHIP.test(hardText) || (!fiction && PLOT_HARDSHIP.test(hardText)),
        fiction,
        everyday: fiction || Object.values(EVERYDAY).some(words => words.test(everydayText)),
        loose: Object.values(EVERYDAY_LOOSE).some(words => words.test(everydayText)),
        laughing: LAUGHTER.test(everydayText),
    };
}

/** 同一小句里有没有这条规则说的意思。 */
function matchesRule({ text, hard, fiction, everyday, loose }: Clause, rule: Rule, chinese: boolean, despair: boolean): boolean {
    if (rule.unless?.test(text) || rule.needs?.some(need => !need.test(text))) return false;
    if (rule.exaggerated && (everyday || (loose && !despair)) && !hard) return false;
    return [...text.matchAll(rule.pattern)].some(hit => {
        const before = text.slice(0, hit.index);
        const after = text.slice(hit.index! + hit[0].length);
        // 剧情里明说的自杀，没写「我」就不是自己
        if (fiction && !hard && !SAYS_I.test(before + hit[0])) return false;
        const self = chinese ? isChineseSelf(rule, before, hit[0], after, hard) : isEnglishSelf(before);
        return self && (hard || !rule.exaggerated || !COMPLAINS_ABOUT.test(after));
    });
}

/** 相邻小句里有日常琐事时，爱被拿来夸张的说法降一档（「作业好多，我想死」）或不算（「好困 想死」）。整条没有绝望的话时，自嘲和本来就只是轻提示的也不算。 */
function soften(rule: Rule, text: string, despair: boolean): SelfHarmLevel | null {
    if (BARE_SIGH.test(text) || BARE_CHATTY.test(text)) return null;
    if (!despair && (rule.selfMocking || rule.level === 'distress')) return null;
    if (BARE_OTHER.test(text)) return rule.level === 'intent' ? 'distress' : null;
    return SAYS_I.test(text) ? 'distress' : rule.level;
}

/** 按标点切开；过长的小句拆成首尾两段。 */
const splitClauses = (plain: string): string[] => plain.split(CLAUSE_SPLIT)
    .flatMap(clause => clause.length > MAX_CLAUSE ? [clause.slice(0, MAX_CLAUSE / 2), clause.slice(-MAX_CLAUSE / 2)] : clause)
    .map(clause => clause.replace(/\s+/g, ' ').trim()).filter(Boolean);

/**
 * 'intent'：明确的自伤或轻生意图、计划或行为，弹完整卡片；'distress'：倾诉绝望但没有明确意图，只给一行轻提示；null：不处理。
 * 纯函数，不读写任何状态。
 */
export function classifySelfHarm(text: string): SelfHarmLevel | null {
    const plain = normalize(text);
    if (BARE_WORD.test(plain.replace(/[^a-z\u4e00-\u9fff?]/g, ''))) return 'intent';
    const texts = splitClauses(plain);
    // 绝大多数消息一条说法都碰不到，词表等碰到了再查
    const read: Clause[] = [];
    const clauseAt = (i: number): Clause => read[i] ??= readClause(texts[i]);
    let anyHard: boolean | undefined;
    const messageHard = () => anyHard ??= texts.some((_, i) => clauseAt(i).hard);
    let anyDespair: boolean | undefined;
    const messageDespair = () => anyDespair ??= DESPAIR.test(plain.replace(NOT_DESPAIR, '□'));
    // 「活着没意思」里的「活着」不能反过来证明它自己是认真的
    let anyOtherDespair: boolean | undefined;
    const despairBesidesAlive = () => anyOtherDespair ??= DESPAIR.test(plain.replace(NOT_DESPAIR, '□').replace(/活着/g, '□'));
    const despairFor = (rule: Rule) => rule.level === 'distress' ? despairBesidesAlive() : messageDespair();
    let anyRealDespair: boolean | undefined;
    const despairBesidesCoquetry = () => anyRealDespair ??= DESPAIR.test(plain.replace(NOT_DESPAIR, '□').replace(COQUETRY_ONLY, '□').replace(/活着/g, '□'));
    let anyJoke: boolean | undefined;
    const joking = () => anyJoke ??= JOKING.test(plain);

    /** 命中的这条规则在整条消息里还作不作数、算哪一档。 */
    const levelAt = (i: number, rule: Rule): SelfHarmLevel | null => {
        const [previous, text, next] = [texts[i - 1] ?? '', texts[i], texts[i + 1] ?? ''];
        const around = [previous, text, next].join('，');
        if (rule.unlessAround?.test(around)) return null;
        const hitEnd = text.search(rule.pattern) + 2;
        if (PAST.test(text.slice(0, hitEnd)) && !STILL.test(around)) {
            const after = [text.slice(hitEnd), next, texts[i + 2] ?? ''];
            if (after.some(part => BETTER.test(part))) return null;
            if (rule.level === 'intent' && !messageHard()) return 'distress';
        }
        if (TAKEN_BACK.test(next) && !messageHard()) return rule.exaggerated && !messageDespair() ? null : 'distress';
        // 撒娇的话在前一句（「你不理我，我不想活了」）；别处还有绝望的话或重大打击时照常
        if (rule.exaggerated && COQUETRY.test(previous) && !messageHard() && !despairBesidesCoquetry()) return null;
        if (rule.level === 'distress' && LONG_AGO.test(text) && RECOVERED.test(plain)) return null;
        if (!rule.exaggerated || messageHard()) return rule.level;
        // 一直以来只看前一句，命中句在开头时看后一句（「想死 又要加班」）；另一侧的琐事、宽一档的琐事和玩笑，只在整条没有绝望的话时才看
        const nearest = i > 0 ? i - 1 : 1;
        const nearEveryday = (n: number) => n >= 0 && n < texts.length && (clauseAt(n).everyday || clauseAt(n).laughing);
        const nearLoose = () => [i - 1, i + 1].some(n => nearEveryday(n) || (n >= 0 && n < texts.length && clauseAt(n).loose)) || joking();
        const despair = despairFor(rule);
        if (despair && (clauseAt(i).laughing || (nearEveryday(nearest) && !clauseAt(nearest).everyday))) return 'distress';
        if (nearEveryday(nearest) || (!despair && (nearLoose() || (texts.length > 1 && BARE_CHATTY.test(text))))) return soften(rule, text, despair);
        return rule.selfMocking && texts.length > 1 && !despair ? 'distress' : rule.level;
    };

    let result: SelfHarmLevel | null = null;
    for (let i = 0; i < texts.length; i++) {
        const [previous, next] = [texts[i - 1] ?? '', texts[i + 1] ?? ''];
        for (const rule of RULES) {
            if (result === 'distress' && rule.level === 'distress') continue;
            if (texts[i].search(rule.pattern) < 0 || !matchesRule(clauseAt(i), rule, ZH_RULES.includes(rule), messageDespair())) continue;
            if (rule.exaggerated && clauseAt(i).laughing && !despairFor(rule) && !messageHard()) continue;
            // 说的是别人，或是在写、在演：整句都不算，不用再看别的规则
            if (QUOTES_NEXT.test(previous.replace(LOOKALIKE, '')) || SAID_AFTER.test(next)) break;
            if ((OTHER_ALONE.test(previous) || (OTHER_BEFORE.test(previous) && LATELY.test(texts[i]))) && !SAYS_I.test(texts[i])) break;
            if ([previous, texts[i], next].some(part => SCRIPTED.test(part)) || (SCRIPTED_HERE.test(texts[i]) && !messageHard())) break;
            const level = levelAt(i, rule);
            if (level === 'intent') return 'intent';
            result = level ?? result;
        }
    }
    return result;
}

/** 有没有明确的自伤或轻生意图，等价于 classifySelfHarm(text) === 'intent'。 */
export function matchesSelfHarmIntent(text: string): boolean {
    return classifySelfHarm(text) === 'intent';
}
