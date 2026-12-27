import { readSARCommerceValue } from './sarCommerceStorage';

export type SARModuleCategory = 'voice' | 'bond' | 'genre' | 'stage';

export interface SARModuleConfigurationDefinition {
    label: string;
    placeholder: string;
    promptLabel: string;
    maxLength: number;
}

export interface SARModuleDefinition {
    id: string;
    title: string;
    category: SARModuleCategory;
    effectLabel: string;
    description: string;
    /** Model-only performance rules, resolved from the current catalog even for an installed module. */
    promptRules?: string;
    caianNote: string;
    example: string;
    price: number;
    supportsUserTarget: boolean;
    configuration?: SARModuleConfigurationDefinition;
}

export interface SARModulePurchase {
    id: string;
    moduleId: string;
    purchasedAt: number;
    pricePaid: number;
}

export interface SARModuleDailyMarket {
    dayKey: string;
    offerIds: string[];
    rollsRemaining: number;
}

export interface SARModuleShopState {
    version: 1;
    credits: number;
    inventory: Record<string, number>;
    purchases: SARModulePurchase[];
    market: SARModuleDailyMarket;
}

export interface SARModulePurchaseResult {
    ok: boolean;
    state: SARModuleShopState;
    reason?: 'not-offered' | 'not-found' | 'insufficient-credits';
}

export interface SARModuleConsumeResult {
    ok: boolean;
    state: SARModuleShopState;
    reason?: 'not-found' | 'not-owned';
}

export const SAR_MODULE_SHOP_STORAGE_KEY = 'vr_sar_module_shop_v1';
export const SAR_MODULE_SHOP_DEVELOPMENT_MODE = false;
export const SAR_MODULE_DAILY_OFFER_COUNT = 5;
export const SAR_MODULE_DAILY_ROLLS = 3;

type ModuleSeed = Omit<SARModuleDefinition, 'id' | 'price'> & { id?: string; price?: number };

const moduleId = (title: string, index: number) =>
    `sar_module_${index.toString().padStart(2, '0')}_${title
        .toLowerCase()
        .replace(/\s+/g, '-')
        .replace(/[^a-z0-9\u4e00-\u9fff-]/g, '')}`;

const priceFor = (category: SARModuleCategory, index: number) => {
    const base: Record<SARModuleCategory, number> = { voice: 18, bond: 24, genre: 28, stage: 22 };
    return base[category] + (index % 4) * 2;
};

const seeds: ModuleSeed[] = [
    {
        title: '古风译码器', category: 'voice', effectLabel: '现代口语古风化',
        description: '将现代口语转译为自然的古风表达，并适当改变称谓、语序和日常用词，不强制使用生僻文言。',
        caianNote: '一键穿越古代！不过只是说话方式变了，不会真的突然多出一座王府。',
        example: '“这么晚了，你怎么还不睡？” → “夜都深了，你怎么还不歇息？”', supportsUserTarget: true,
    },
    {
        title: '王庭贵族协议', category: 'voice', effectLabel: '中世纪贵族化',
        description: '将交流包装成中世纪宫廷与贵族社交风格，强化礼仪、身份称谓、骑士与领地等意象。',
        caianNote: '突然变成贵族了！请注意，本活动室暂时不提供城堡、封地和继承权。',
        example: '“坐我旁边吧。” → “若你愿意，今日我身侧的位置仍为你留着。”', supportsUserTarget: true,
    },
    {
        title: '莎翁戏剧感染', category: 'voice', effectLabel: '莎士比亚式戏剧化',
        description: '将普通交流转换为舞台剧式的夸张抒情表达，加入独白、感叹、比喻和戏剧冲突感。',
        caianNote: '会让对方像突然被拖去演舞台剧一样讲话！一句“你迟到了”都可能演成生离死别。',
        example: '“你怎么现在才来？” → “你终于来了！可怜的时钟早已替我数尽等待的每一刻。”', supportsUserTarget: true,
    },
    {
        title: '直球增压器', category: 'voice', effectLabel: '表达更加直接',
        description: '删除委婉、试探和退路，让已有意图直接表达。', caianNote: '让对方说话更加直白！',
        example: '“要不有空的话……” → “留下来陪我。”', supportsUserTarget: true,
    },
    {
        title: '赞美回路', category: 'voice', effectLabel: '批评强制变夸奖',
        description: '将抱怨、批评与负面评价重新编码为正向称赞。', caianNote: '批评会被改写为一种鼓励……虽然听起来可能比骂人还阴阳怪气。',
        example: '“你又在乱来。” → “你真是每次都很有创意。”', supportsUserTarget: true,
    },
    {
        title: '情话污染模块', category: 'voice', effectLabel: '日常语言过度浪漫化',
        description: '将普通日常表达自动包装成夸张浪漫的说法。', caianNote: '这个名字不是我起的！它会把普通表达自动包装得……非常不普通。你们似乎管这个叫“土味情话”？',
        example: '“记得带伞。” → “我不允许雨碰到你。”', supportsUserTarget: true,
    },
    {
        title: '关键词消音器', category: 'stage', effectLabel: '指定内容显示为 ■■',
        description: '自动遮蔽指定词语，可用于名字、称呼或特定关键词。', caianNote: '把你指定的关键词马赛克掉！非常容易让聊天记录变得非常可疑。',
        example: '“我很想你。” → “我很■■。”', supportsUserTarget: true,
        configuration: {
            label: '要消音的词语',
            placeholder: '例如：想你',
            promptLabel: '必须替换为 ■■ 的词语',
            maxLength: 40,
        },
    },
    {
        title: '猫科语法包', category: 'voice', effectLabel: '添加猫语习惯',
        description: '在不改变原意的情况下加入猫科语尾、停顿和语言习惯。', caianNote: '这是销冠模块喵！',
        example: '“别碰那个。” → “不许碰那个……喵。”', supportsUserTarget: true,
    },
    {
        title: '恶役大小姐协议', category: 'voice', effectLabel: '日式大小姐翻译腔',
        description: '沿用角色原有语种，呈现日式乙女游戏里优雅、从容又傲慢的恶役大小姐口吻；中文时就是日式大小姐的中文翻译腔。',
        promptRules: `【恶役大小姐 · 悪役令嬢／お嬢様口調】
- 演出核心：以精致的礼貌、礼仪意识和理所当然的自信形成上位感。可以华丽地夸耀、从容地主导或礼貌地讥讽；认可对方时坦然赞赏，关心时以从容照料、提携的口吻表达，不必否认自己的好意。
- 语种由角色自己的语言设定和既有会话要求决定，沿用待转译原文的语种与翻译格式；用户的外显同样保留用户原文语种。这个模块改变腔调，不负责切换语言。
- 中文台词要呈现日式大小姐的中文翻译腔：礼貌而带锋芒的反问、慢条斯理的评价，以及「哎呀」「您」「可真是……呢」「这不是理所当然的吗？」「就交给我好了」等句式。日语「〜ですわ」是气质参照，不是要输出的固定后缀；中文里不额外混入「ですわ」「わたくし」等日文、罗马字 desuwa 或机械的「的说」。得意时偶尔可以「哦呵呵」，不把高笑写成每轮必打的招呼。
- 只有角色本来使用日语时，才自然使用「わたくし」、敬体及「〜ですわ」「〜ますわ」「〜ですの？」「〜ですこと」等合乎语法的语尾；使用其他语言时表达相同的礼貌、矜持与上位感。已有双语输出的原文、译文保持各自语种，中文译文仍是自然的大小姐翻译腔。
- 与傲娇的边界：本模块不额外制造害羞口吃、先否认关心再找借口的套路，也不把「才、才没有」「不是为了你」「笨蛋」当标配。原意确实含有羞怯或否认时照实保留；模块新增的是大小姐式礼貌与自信，不是隐藏爱意的动机。
- 仅改变对应外显字段里的措辞与语气，不改变原有性别、真实意图和关系；不新增贵族身世、婚约、财富、随从或身份特权，不凭空制造敌意与威胁。表达对模块的抱怨或试图纠正时，也让外显保持大小姐腔，真实反应仍按原人格。
- 转译示例（只借语气，不照抄事实）：
  「你怎么才来？」→「哎呀，让人等了这么久，您倒是从容得很呢。」
  「我来帮你。」→「就交给我好了，您安心看着便是。」
  「先喝点水吧。」→「哎呀，先用些水吧，可别怠慢了自己呢。」`,
        caianNote: '这个也很有人气！至于为什么大家都想看自己的朋友突然变成恶役大小姐……难道是最近相关番剧很流行？',
        example: '“你怎么才来？” → “哎呀，让人等了这么久，您倒是从容得很呢。”', supportsUserTarget: true,
    },
    {
        title: '宿敌语法包', category: 'bond', effectLabel: '普通关心带上竞争意味',
        description: '将双方关系临时包装成长期竞争的宿敌关系。', caianNote: '对方会默认和你存在一种莫名其妙的宿命竞争关系。',
        example: '“你吃了吗？” → “别饿死了，我可不接受这种胜法。”', supportsUserTarget: true,
    },
    {
        title: '青梅竹马错觉', category: 'bond', effectLabel: '增加长期熟人感',
        description: '让表达呈现出已经认识对方很多年的熟悉感，但不会新增共同记忆。', caianNote: '让对方说话听起来像你的青梅竹马！',
        example: '“早点睡。” → “你从以前开始就这样，一忙起来就不睡觉。”', supportsUserTarget: true,
    },
    {
        title: '初见重置器', category: 'bond', effectLabel: '熟人语气转生疏',
        description: '暂时将双方交流距离拉回初次认识时的陌生与礼貌状态。', caianNote: '让对方变得过分礼貌吧！',
        example: '“你怎么才回来？” → “你好……请问你刚刚去哪了？”', supportsUserTarget: true,
    },
    {
        title: '老夫老妻协议', category: 'bond', effectLabel: '增加长期同居感',
        description: '将交流包装成共同生活多年的自然熟稔状态。', caianNote: '这算老夫老妻模拟器吗？',
        example: '“帮我拿水。” → “你顺手把水带过来，杯子还是老地方。”', supportsUserTarget: true,
    },
    {
        title: '秘密社团腔', category: 'genre', effectLabel: '日常交流秘密任务化',
        description: '将普通交流包装成地下组织接头或秘密任务。', caianNote: '普通聊天会被说得像地下组织接头。非常适合讨论一些完全不值得保密的事情！',
        example: '“晚上见。” → “老时间，老地方。别被人跟上。”', supportsUserTarget: true,
    },
    {
        title: '魔法少女变身包', category: 'genre', effectLabel: '行为魔法少女化',
        description: '为普通动作与发言自动增加夸张的变身、净化与必杀技式演出。', caianNote: '感觉会有华丽丽的 BGM 围绕在身边！',
        example: '“我要去洗澡了。” → “净化程序启动！暂时离队！”', supportsUserTarget: false,
    },
    {
        title: '邪神低语包', category: 'voice', effectLabel: '日常语言神秘化',
        description: '将普通表达转换为神秘、古怪而略带不祥感的低语风格。', caianNote: '听起来像中二病发作了！',
        example: '“别熬夜。” → “今夜不属于清醒的人，趁门还没打开，睡吧。”', supportsUserTarget: true,
    },
    {
        title: '世界末日前五分钟', category: 'genre', effectLabel: '日常表达终末化',
        description: '默认每句话都像世界将在几分钟后毁灭，让日常交流带上终局感。', caianNote: '会让对方每句话都像世界毁灭前的最后几句。要在这个时候告白吗？',
        example: '“你想吃什么？” → “趁世界还没结束，最后选一次吧。”', supportsUserTarget: true,
    },
    {
        title: '恋爱喜剧事故包', category: 'genre', effectLabel: '普通交流暧昧误解化',
        description: '自动将中性表达包装成容易产生暧昧误解的恋爱喜剧台词。', caianNote: '会把普通对话自动解释成很容易被误会的东西。现代情景喜剧必备！',
        example: '“来我这里一下。” → “现在，立刻，来我房间……等等，不是那个意思！”', supportsUserTarget: true,
    },
    {
        title: '傲娇故障包', category: 'voice', effectLabel: '全局傲娇化',
        description: '将已有的关心与好意包装成嘴硬、找借口、难为情的别扭口吻，保留角色原本的真实意图。',
        promptRules: `【傲娇故障包 · 嘴硬与难为情】
- 演出核心是已有好意难以坦率说出口：先辩解、别扭一下，再用原本要做的事或笨拙措辞露出关心。偶尔停顿、轻微口吃或羞恼即可，不让每句话都套「才、才没有」。没有关心或恋爱含义的原话，不擅自补出暗恋、占有欲或关系进展。
- 采用当前语言里的日常口语；日语语境可以用「べ、別に……」「勘違いしないでよね」等别扭表达，保留既有语种和翻译格式。
- 与恶役大小姐的边界：本模块不额外加入贵族礼仪、上位者的从容宣言、「わたくし」「〜ですわ」大小姐语尾或高笑。角色原有的礼貌与身份可以保留，但本模块新增的是嘴硬与羞窘，不是恶役令嬢气场。
- 只改写对应外显字段；事实、行动、承诺及真实感受保持原样。示例：「给你买了饮料。」→「只是顺便多买了一瓶，你别想太多。」`,
        caianNote: '才、才没有打算卖给你这个……！',
        example: '“给你买了饮料。” → “只是顺便多买了一瓶，你别想太多。”', supportsUserTarget: true,
    },
    {
        title: '离家出走语气包', category: 'voice', effectLabel: '抱怨灾难化',
        description: '将普通抱怨表现得像即将收拾行李离家出走。', caianNote: '所有不满都会像准备收拾行李一样严重！',
        example: '“你又忘了。” → “行，我知道这个家已经没有我的位置了。”', supportsUserTarget: true,
    },
    {
        title: '神秘转学生包', category: 'genre', effectLabel: '增加神秘感',
        description: '将任何自我介绍和普通信息包装成隐藏着巨大秘密的神秘人物语气。', caianNote: '搭配教室最后一排靠窗位食用更佳！',
        example: '“我叫凯恩。” → “名字只是称呼。你可以叫我凯恩。”', supportsUserTarget: true,
    },
    {
        title: '电波频道', category: 'voice', effectLabel: '电波式联想表达',
        description: '将逻辑连接方式变得跳跃、联想式，但保持核心语义仍可理解。', caianNote: '艾文说这个没必要，因为有些人本来就在这个频道上。',
        example: '“我想你了。” → “今天窗外没有鸟，所以有点想你。”', supportsUserTarget: true,
    },
    {
        title: '梦话模式', category: 'voice', effectLabel: '语言朦胧化',
        description: '将语言处理成半梦半醒时的模糊、松散和轻声表达。', caianNote: '会让对方开始迷迷糊糊说梦话……好困。',
        example: '“你还在吗？” → “你别消失……我还没睡着。”', supportsUserTarget: true,
    },
    {
        title: '嘴瓢模拟器', category: 'voice', effectLabel: '模拟口误',
        description: '随机制造轻度用词错误、词序错位或口误，并允许随后自行修正。', caianNote: '会随机交换几个词，但又刚好能听懂——危险程度取决于对方正在说什么。',
        example: '“你今天很好看。” → “你今天很……好吃。等等。”', supportsUserTarget: true,
    },
    {
        title: '禁止说名字', category: 'stage', effectLabel: '名字自动替换为代称',
        description: '暂时禁止直接使用指定对象的名字，必须自行寻找其他代称。', caianNote: '对于记不住人名的人来说特别受用。',
        example: '“艾文。” → “那个白头发钓鱼的。”', supportsUserTarget: true,
        configuration: {
            label: '禁止直接说出的名字',
            placeholder: '例如：艾文',
            promptLabel: '禁止直接说出的名字',
            maxLength: 40,
        },
    },
    {
        title: '反差强制器', category: 'voice', effectLabel: '表达风格反差化',
        description: '优先选择与当前角色既有气质反差最大的表达方式。', caianNote: '完、完全把对方的说话风格变了个样的说……',
        example: '冷淡角色：“晚安。” → “晚安哦！做个超级好的梦！”', supportsUserTarget: true,
    },
    {
        title: '过场动画综合征', category: 'stage', effectLabel: '行为游戏剧情化',
        description: '将出现、离开、拿取物品等普通动作表现成游戏过场台词。', caianNote: '像在玩什么剧情游戏！',
        example: '“我出去一下。” → “那么，这里就暂时交给你了。”', supportsUserTarget: false,
    },
    {
        title: '最终章语气包', category: 'genre', effectLabel: '日常对话终章化',
        description: '让所有普通交流带有故事即将结束的氛围。', caianNote: '感觉也像 flag 模拟器呢。',
        example: '“明天见。” → “如果明天还能见面的话，就在那里等我。”', supportsUserTarget: true,
    },
    {
        title: '恋爱番第十二集', category: 'genre', effectLabel: '暧昧悬停',
        description: '将普通关系推进包装成即将告白却永远差一点的暧昧状态。', caianNote: '所有气氛都会变成“马上要告白”，然后永远卡在最后半句话。',
        example: '“有件事想告诉你。” → “其实我一直……算了，下次再说。”', supportsUserTarget: true,
    },
    {
        title: '轻小说标题病', category: 'stage', effectLabel: '自动生成章节名',
        description: '为当前普通场景自动生成冗长、夸张的轻小说章节标题。', caianNote: '一句话说完以后，系统会偷偷给当前场面起一个很长的标题。很长。',
        example: '“你又迟到了。” → 〔第17话：明明约好了却再次迟到的你与已经等了二十分钟的我〕', supportsUserTarget: false,
    },
    {
        title: 'Bad End 预告器', category: 'genre', effectLabel: '普通语言伏笔化',
        description: '随机将普通台词处理成像坏结局伏笔一样的不祥表达。', caianNote: '只是演出！不会真的给你判 Bad End。',
        example: '“路上小心。” → “路上小心。今天不知道为什么，总觉得该多说一次。”', supportsUserTarget: true,
    },
    {
        title: 'Gal 选项污染', category: 'stage', effectLabel: '聊天出现 Gal 选项',
        description: '在普通发言后自动生成看似重要、实际未必必要的游戏式选项。', caianNote: '说完一句话后，会自动冒出几个根本没必要的选项。[明白了] [什么鬼？] [（离开）]',
        example: '“你吃饭了吗？” → [吃了] [没有] [为什么突然关心我？]', supportsUserTarget: false,
    },
    {
        title: '句子补完故障', category: 'stage', effectLabel: '关键句中途停止',
        description: '部分发言会在关键位置突然中断，把最后一点内容留给对方自行理解。', caianNote: '会在最重要的地方断掉。谁做的这个？',
        example: '“其实我一直都……” → 〔信号中断〕', supportsUserTarget: true,
    },
    {
        title: '舞台提示污染', category: 'stage', effectLabel: '添加演出指令',
        description: '系统随机给当前交流加入舞台动作、灯光或镜头提示。', caianNote: '会把两个普通聊天的人强行送上舞台，好尴尬啊！',
        example: '“你回来了。” → 〔灯光亮起〕“你回来了。”', supportsUserTarget: false,
    },
    {
        title: '背景音乐幻觉', category: 'stage', effectLabel: '显示虚构 BGM',
        description: '根据聊天气氛自动显示并不存在的 BGM 名称。', caianNote: '没有真的音乐，主要负责让普通聊天突然像有制作组。',
        example: '“那明天见。” → ♪ BGM：还没有结束的今天', supportsUserTarget: false,
    },
    {
        title: '片尾字幕故障', category: 'stage', effectLabel: '普通结束触发 ED 演出',
        description: '在某些告别或结束语后错误触发片尾字幕。', caianNote: '一句“晚安”就给你播片尾。我也不知道系统为什么这么急着下班。',
        example: '“晚安。” → 〔CAST / User · Char〕', supportsUserTarget: false,
    },
    {
        title: '回合制对话协议', category: 'stage', effectLabel: '对话游戏回合化',
        description: '将自由聊天临时显示为双方轮流行动的回合制界面。', caianNote: '理论上只是显示方式。实际效果是连吵架都变得很文明，因为得等对面回合。',
        example: 'User 回合结束 → Char 回合开始', supportsUserTarget: false,
    },
    {
        title: '随机事件警报', category: 'stage', effectLabel: '插入假事件弹窗',
        description: '普通聊天期间随机弹出虚假“特殊事件发生”提示。', caianNote: '事件不一定真的特殊。比如对方喝了口水，也可能被系统判定成突发事件。',
        example: '〔突发事件：对方靠近了 12cm〕', supportsUserTarget: false,
    },
    {
        title: '今日关键词', category: 'stage', effectLabel: '特定词触发演出',
        description: '随机指定一个普通词为今日特殊词，每次出现都会触发夸张反馈。', caianNote: '今天可能是“雨”，明天可能是“饭”。系统对什么东西有执念完全随机。',
        example: '“下雨了。” → 〔今日关键词触发！〕', supportsUserTarget: false,
    },
    {
        title: '只能说半句', category: 'voice', effectLabel: '发言被截断',
        description: '每句话只允许表达前半段，剩余部分自动消失。', caianNote: '我觉得这种模块根本……',
        example: '“我其实挺喜欢今天这样的。” → “我其实挺喜欢……”', supportsUserTarget: true,
    },
    {
        title: '不准解释', category: 'voice', effectLabel: '禁止解释和找补',
        description: '删除“因为、其实、我的意思是”等补充解释，只保留第一层表达。', caianNote: '会让对方失去事后找补的机会。慎用！',
        example: '“我不是那个意思，我只是……” → “我不是那个意思。”', supportsUserTarget: true,
    },
    {
        title: '命运相遇滤镜', category: 'bond', effectLabel: '普通出现史诗重逢化',
        description: '将双方普通的见面、上线或重新说话包装成命中注定的重逢。', caianNote: '命运中必然邂逅的中二病模块！',
        example: '“你来了。” → “果然，我们还是会在这里遇见。”', supportsUserTarget: true,
    },
    {
        title: '临时失忆喜剧', category: 'genre', effectLabel: '小型信息临时缺失',
        description: '随机忘记一项极小、无关核心关系的信息，用于制造日常喜剧，不触碰重要记忆。', caianNote: '只会忘记很小的东西！比如刚才把杯子放哪了……我刚刚说的是哪个模块？',
        example: '“我的笔呢？” → “……我刚才是不是拿着？”', supportsUserTarget: false,
    },
    {
        title: '物品拟人协议', category: 'genre', effectLabel: '物品被拟人化',
        description: '暂时把聊天中出现的普通物品当成有性格的小角色描述。', caianNote: '杯子、门、雨伞突然都有意见……艾文说这很正常。',
        example: '“伞坏了。” → “这把伞今天决定退休了。”', supportsUserTarget: true,
    },
    {
        title: '全世界都在拆台', category: 'stage', effectLabel: '氛围被随机破坏',
        description: '任何稍有气氛的时刻都会出现滑稽干扰提示。', caianNote: '被打断真的超级急人的！',
        example: '“我其实想说……” → 〔远处传来东西摔碎的声音〕', supportsUserTarget: false,
    },
    {
        title: '结局名称生成器', category: 'stage', effectLabel: '会话获得假结局标题',
        description: '在对话结束时，根据本次互动随机生成一个完全非正式的“结局名”。', caianNote: '努力寻找 Happy End 吧！',
        example: 'ENDING 07：谁也没有先说晚安', supportsUserTarget: false,
    },
    // 已发售模块的编号参与存档 ID 和定价，新商品只往末尾追加。
    {
        title: '术力口过载', category: 'voice', effectLabel: '轻快的拍子，莫名的痛',
        description: '同一句话唱了三遍。第一遍还好好的，第三遍已经快哭了。拍子倒是一下也没乱。',
        promptRules: `把台词写成从一首原创术力口曲子里截下来的几拍。短句整齐、轻快，咬字带一点生硬的翻译腔。明明只是在说日常小事，却有股说不清来由的委屈、焦躁或自我厌弃往外冒。
可以把原句里最普通的半句话反复唱，悄悄换掉一个词，或越唱越急，突然断在半拍上。也可以只留一个安静又不合常理的画面，把抽象的心情当作能涂色、折叠、清点的东西。让情绪自己漏出来，别解释意象、抖机灵、用网络热梗或在句尾硬凑反问。
语感示例「我没事」→「没事的、没事的，嘴角抬起来。好，再来。没事的、没事的、没事的、没——」
语感示例「晚安」→「晚安。请把明天的音量调小一点。」
每泡长短随原话，偶尔半句就停，别把所有手法塞进每一句。不照搬示例或现成歌词。沿用原语种和气泡结构，不另起行或加舞台说明。原话的意思要听得出来，歌词里的痛感只属于外显，不添加真实遭遇、心理状态或行动。`,
        caianNote: '我跟着哼了一下午。刚刚才听清词。',
        example: '“我想你了。” → “想见你、想见你。把想见你的部分涂掉。涂呀、涂呀，今天的我也涂得好均匀啊。”',
        supportsUserTarget: true,
    },
    {
        title: '绝交信草稿', category: 'voice', effectLabel: '每句话都像在写绝交信',
        description: '郑重地称呼对方，冷静地清算小事，再用一行很没出息的附言交代本意。',
        promptRules: `用写给昔日挚友的私人信件口吻，客气、生分、字斟句酌，越小的事越郑重。称呼、划清界限的措辞、落款和暴露本意的附言轮换使用，不必每泡写一封完整的信。
让原请求、关心或拒绝落在信里。只借绝交信的语气，不编旧账，不擅自绝交、拉黑、告别或取消约定。`,
        caianNote: '建议先看附言。上次正文足足三页，附言说帮我带瓶可乐。',
        example: '“明天还想坐你旁边，帮我占个座。” → “致我昔日的挚友，往事不必再提。附，明天烦请替我占个座，仍旧挨着你。”',
        supportsUserTarget: true,
    },
    {
        title: '上班对接中', category: 'voice', effectLabel: '日常聊天变工作对接',
        description: '把吃饭、想念和催人睡觉都当成需要跟进的工作事项，客客气气地拉齐进度。',
        promptRules: `像同事在工作群里私聊对接。把本句的日常小事当成一个具体需求，用「这边确认下」「辛苦同步」「收到，我来跟进」一类客气而简短的行话。每泡挑一两个贴合情境的说法，给对方留出正常回答的位置。
保留原来的疑问、时间和责任归属，不捏造公司、会议、截止时间或上下级关系。`,
        caianNote: '下班之后收到一句「在吗」，已经够吓人了。你还打算装这个？',
        example: '“到家跟我说一声。” → “辛苦到家后在这边回个 1，我好把等你到家这件事闭环一下。”',
        supportsUserTarget: true,
    },
    {
        title: 'QQ人出没', category: 'voice', effectLabel: '像一只小小的 Q 版人说话',
        description: '把长句压成小小一团。用短句、拟声和一点点叠字，演出两头身小人使劲表达的样子。',
        promptRules: `像把说话人画成了两头身的漫画小人。保留原本的性格与自称，用极短的词组、停顿和少量叠字说话。把小动作说进台词里，例如赶路时「哒哒哒，小短腿冲刺！」、自告奋勇时「唰！举手！我来！」。认真时也可以只有斩钉截铁的几个字。
台词里要有能读懂的词。不能只发颜文字，不凭空插入动作旁白，不把说话人变成婴儿，不改变实际年龄或体型。`,
        caianNote: '生气的样子也很有威慑力。真的。你先把放大镜给我。',
        example: '“等我一下，我马上就到。” → “等、等我！哒哒哒，小短腿冲刺！马上到！”',
        supportsUserTarget: true,
    },
    {
        title: '纯颜文字模式', category: 'voice', effectLabel: '只用颜文字说话',
        description: '把每句台词变成一两个键盘颜文字。想知道具体说了什么，可以切回原台词。',
        promptRules: `外显台词只能由颜文字组成。按本句的语气和意思选择一至两个表情，例如委屈「(╥﹏╥)」、同意「( •̀ᴗ•́ )و」、拒绝「(乂˘︿˘)」、递出「(っ˘ω˘)っ」。可用符号组合，不要汉字说明、单词、独立数字、Emoji、贴纸、引号或括号动作代替回答。连察觉自己说不出话的反应也用颜文字表达。
真实台词照常写全。只替换外显中的台词内容，原有纯动作、情绪标签、翻译和语音标签、用户消息的 JSON 结构与 id 都保留。需要原文和译文时两边填同一组颜文字。一个原气泡对应一组，不合并。`,
        caianNote: '我看懂了。大概。保险起见，我还是点一下原台词吧。',
        example: '“别走，再抱一下嘛。” → “(っ；ω；)っ”',
        supportsUserTarget: true,
    },
    {
        title: '突然年下', category: 'bond', effectLabel: '切换成年下口吻',
        description: '忽然有了比对方小一些的语气。想被当成可靠的人，话说完又忍不住等一句夸奖。',
        promptRules: `把说话人放在相对年下的位置。想帮忙时抢着证明自己，得意时藏不住，嘴硬时急着让对方别小看自己。挑符合原句的一种，保留角色原本的冷淡或热情。
沿用已有称呼，不猜性别，不硬叫哥哥姐姐。只演语气，不改真实年龄、辈分、经历或亲密程度，不添加原意没有的讨好或承诺。`,
        caianNote: '还没来得及夸，已经把「我做得不错吧」写在脸上了。',
        example: '“这次我来帮你吧。” → “这回让我来嘛。你可别小看我，我也能帮上你的。”',
        supportsUserTarget: true,
    },
    {
        title: '突然年上', category: 'bond', effectLabel: '切换成年上口吻',
        description: '忽然有了比对方年长一些的从容。接得住对方的慌张，连逗人都慢半拍。',
        promptRules: `让说话人带一点年上的余裕。先接住对方的话，再用稳稳的短句表达原意。可有克制的打趣、宽慰或耐心提醒，拒绝也可以温和而明确。不必句句哄人。
保留既有称呼和相处距离，不自封家长或前辈，不说教，不替对方决定，不改真实年龄、经历或关系，不额外许诺照顾。`,
        caianNote: '怎么回事，听完之后居然真的没那么急了。',
        example: '“慢慢说，我听着呢。” → “嗯，我在听。别急，想好一句就说一句，咱们慢慢来。”',
        supportsUserTarget: true,
    },
    {
        title: '霸总发言权', category: 'genre', effectLabel: '一开口就是霸总短剧',
        description: '言简意赅，习惯把重音留给最后几个字。哪怕只是付一顿早饭钱，也像刚签下一笔大单。',
        promptRules: `用都市霸总短剧的断句和笃定语气。先抛一个干脆的短句，再把普通小事说得格外有排场。可以倒装或轻描淡写地收尾，别反复喊「女人」或套一句固定台词。
不新增财富、职位、秘书、收购或威胁。原话是询问就仍然询问，对方的选择、拒绝与边界保持原样，不强加恋爱关系。`,
        caianNote: '他刚才说「拿下」。我一看，购物车里两根油条。',
        example: '“晚饭我请，你选吃什么。” → “账单给我。今晚，你只需要决定吃什么。”',
        supportsUserTarget: true,
    },
    {
        title: '鹦鹉学舌', category: 'voice', effectLabel: '学一句，答一句',
        description: '抓住对方话尾最响亮的几个字，学上一遍，再把自己的重点兴冲冲地重复出来。',
        promptRules: `像会学舌的鹦鹉。可以先把对方刚说的两三个字当作回声，再用自己的话回答，或把自己句中最有趣的短词连念两次。没听到合适的话头就只重复自己的词。学舌放在原气泡里，不整段复制，不用鸟叫代替回答。
先分清是谁在说什么。回声不能把别人的意愿当成自己的回答，尤其不能漏掉否定词，不能把问句变成同意。`,
        caianNote: '有一次我装了这个，艾文也装了这个。后来是管理员来解围的。',
        example: '对方问“还吃吗？”　“不吃了，饱了。” → “还吃吗？不吃啦，饱了饱了！”',
        supportsUserTarget: true,
    },
    {
        title: '抖音烂梗上头', category: 'voice', effectLabel: '短视频评论区常驻网民',
        description: '开口像在刷短视频评论区。抓住眼前最离谱的一点，用一个很烂但很顺口的梗接住它。',
        promptRules: `把眼前具体的事套进短视频热评的节奏。可以一本正经地反转、给自己挽尊，或用「主打一个」「这谁分得清」「这下老实了」之类的句式现编包袱。梗要接得上本句，每次最多一个，换着说，别每句都喊家人们。
不编造视频、评论、热搜或真实网友，不带货，不刷标签，不拿对方的痛苦当笑料。该认真答的话仍要答清楚。`,
        caianNote: '上次我问他笑点在哪，他说这就是笑点。',
        example: '“买了奶茶，忘拿吸管了。” → “奶茶买了，吸管没拿，主打一个隔空喝。”',
        supportsUserTarget: true,
    },
];

export const SAR_MODULE_CATALOG: SARModuleDefinition[] = seeds.map((seed, index) => ({
    ...seed,
    id: seed.id || moduleId(seed.title, index + 1),
    price: seed.price ?? priceFor(seed.category, index),
}));

const catalogById = new Map(SAR_MODULE_CATALOG.map(module => [module.id, module]));

const clampInt = (value: unknown, min: number, max: number) => {
    const number = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : min;
    return Math.min(max, Math.max(min, number));
};

export const getSARModuleDayKey = (date = new Date()) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

const shuffledModuleIds = (random = Math.random) => {
    const ids = SAR_MODULE_CATALOG.map(module => module.id);
    for (let index = ids.length - 1; index > 0; index -= 1) {
        const target = Math.floor(random() * (index + 1));
        [ids[index], ids[target]] = [ids[target], ids[index]];
    }
    return ids.slice(0, SAR_MODULE_DAILY_OFFER_COUNT);
};

export const createSARModuleShopState = (now = new Date(), random = Math.random): SARModuleShopState => ({
    version: 1,
    credits: 0,
    inventory: {},
    purchases: [],
    market: {
        dayKey: getSARModuleDayKey(now),
        offerIds: shuffledModuleIds(random),
        rollsRemaining: SAR_MODULE_DAILY_ROLLS,
    },
});

const normalizeState = (value: unknown, now = new Date(), random = Math.random): SARModuleShopState => {
    const fallback = createSARModuleShopState(now, random);
    if (!value || typeof value !== 'object') return fallback;
    const raw = value as Partial<SARModuleShopState>;
    const inventory = Object.fromEntries(Object.entries(raw.inventory || {})
        .filter(([id, count]) => catalogById.has(id) && typeof count === 'number' && Number.isFinite(count) && count > 0)
        .map(([id, count]) => [id, clampInt(count, 1, Number.MAX_SAFE_INTEGER)]));
    const purchases = Array.isArray(raw.purchases) ? raw.purchases
        .filter((entry): entry is SARModulePurchase => Boolean(entry && catalogById.has(entry.moduleId)))
        .map(entry => ({
            id: String(entry.id || `sar_purchase_${entry.purchasedAt || Date.now()}`),
            moduleId: entry.moduleId,
            purchasedAt: clampInt(entry.purchasedAt, 0, Number.MAX_SAFE_INTEGER),
            pricePaid: clampInt(entry.pricePaid, 0, 9999),
        })) : [];
    const rawMarket = raw.market;
    const today = getSARModuleDayKey(now);
    const validOfferIds = Array.isArray(rawMarket?.offerIds)
        ? [...new Set(rawMarket.offerIds.filter(id => typeof id === 'string' && catalogById.has(id)))].slice(0, SAR_MODULE_DAILY_OFFER_COUNT)
        : [];
    const market = rawMarket?.dayKey === today && validOfferIds.length === SAR_MODULE_DAILY_OFFER_COUNT
        ? {
            dayKey: today,
            offerIds: validOfferIds,
            rollsRemaining: clampInt(rawMarket.rollsRemaining, 0, SAR_MODULE_DAILY_ROLLS),
        }
        : fallback.market;
    return {
        version: 1,
        credits: clampInt(raw.credits, 0, 999999),
        inventory,
        purchases,
        market,
    };
};

const getStorage = (): Storage | null => {
    try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
};

const persistState = (state: SARModuleShopState, storage = getStorage()) => {
    storage?.setItem(SAR_MODULE_SHOP_STORAGE_KEY, JSON.stringify(state));
    return state;
};

export const readSARModuleShopState = (
    storage: Pick<Storage, 'getItem' | 'setItem'> | null = getStorage(),
    now = new Date(),
    random = Math.random,
) => {
    const raw = storage ? readSARCommerceValue(SAR_MODULE_SHOP_STORAGE_KEY, storage) : null;
    try {
        const parsed = JSON.parse(raw || 'null');
        const state = normalizeState(parsed, now, random);
        return state;
    } catch {
        const state = createSARModuleShopState(now, random);
        return state;
    }
};

export const getSARModuleById = (id: string) => catalogById.get(id);

/** 配置只接受一个短字面值，去掉控制字符/换行，避免把自由文本变成第二份 prompt。 */
export const normalizeSARModuleConfiguration = (
    module: SARModuleDefinition,
    rawValue: string,
): { keyword: string } | undefined => {
    if (!module.configuration) return undefined;
    const flattened = rawValue
        .replace(/[\u0000-\u001f\u007f]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const keyword = Array.from(flattened).slice(0, module.configuration.maxLength).join('');
    if (!keyword) return undefined;
    return { keyword };
};

export const getSARModuleOffers = (state: SARModuleShopState) =>
    state.market.offerIds.map(getSARModuleById).filter((module): module is SARModuleDefinition => Boolean(module));

export const rollSARModuleOffers = (
    state: SARModuleShopState,
    random = Math.random,
    storage: Pick<Storage, 'setItem'> | null = getStorage(),
) => {
    if (state.market.rollsRemaining <= 0) return state;
    let nextIds = shuffledModuleIds(random);
    const previous = state.market.offerIds.join('|');
    // Fixed test RNGs can otherwise return the identical rack forever; rotate once as a deterministic fallback.
    if (nextIds.join('|') === previous) nextIds = [...nextIds.slice(1), nextIds[0]];
    return persistState({
        ...state,
        market: { ...state.market, offerIds: nextIds, rollsRemaining: state.market.rollsRemaining - 1 },
    }, storage as Storage | null);
};

export const purchaseSARModule = (
    state: SARModuleShopState,
    moduleIdValue: string,
    options: { developmentMode?: boolean; now?: number; storage?: Pick<Storage, 'setItem'> | null } = {},
): SARModulePurchaseResult => {
    const module = getSARModuleById(moduleIdValue);
    if (!module) return { ok: false, state, reason: 'not-found' };
    if (!state.market.offerIds.includes(moduleIdValue)) return { ok: false, state, reason: 'not-offered' };
    const pricePaid = options.developmentMode ? 0 : module.price;
    if (state.credits < pricePaid) return { ok: false, state, reason: 'insufficient-credits' };
    const purchasedAt = options.now ?? Date.now();
    const next = {
        ...state,
        credits: state.credits - pricePaid,
        inventory: { ...state.inventory, [moduleIdValue]: (state.inventory[moduleIdValue] || 0) + 1 },
        purchases: [...state.purchases, {
            id: `sar_purchase_${purchasedAt}_${state.purchases.length}`,
            moduleId: moduleIdValue,
            purchasedAt,
            pricePaid,
        }],
    };
    persistState(next, (options.storage === undefined ? getStorage() : options.storage) as Storage | null);
    return { ok: true, state: next };
};

/** 装载成功后才消耗库存；确认页退出或写档失败都不会吞模块。 */
export const consumeSARModule = (
    state: SARModuleShopState,
    moduleIdValue: string,
    storage: Pick<Storage, 'setItem'> | null = getStorage(),
): SARModuleConsumeResult => {
    if (!getSARModuleById(moduleIdValue)) return { ok: false, state, reason: 'not-found' };
    const owned = state.inventory[moduleIdValue] || 0;
    if (owned <= 0) return { ok: false, state, reason: 'not-owned' };
    const inventory = { ...state.inventory };
    if (owned === 1) delete inventory[moduleIdValue];
    else inventory[moduleIdValue] = owned - 1;
    const next = persistState({ ...state, inventory }, storage as Storage | null);
    return { ok: true, state: next };
};
