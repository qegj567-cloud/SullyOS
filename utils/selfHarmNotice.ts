/**
 * 私聊里的求助卡片：判断用户自己发出的一句话是不是在明确表达自伤或轻生的意图。
 *
 * 为什么只做窄匹配：卡片误弹会打断正常聊天，用户也会很快学会无视它；口头禅
 * （「笑死」「累死了」「想死你了」）和角色扮演里转述别人的话占了绝大多数。
 * 所以这里只认第一人称或省略主语的明确意图说法，宁可漏报也不频繁误报。
 *
 * 为什么不交给模型判断：结果确定，同一句话每次结论一样，能写测试钉住；
 * 不往角色提示词里加任何东西；整个判断在本机完成，原文不外发、不上报。
 */

/** 引号和括号里多半是转述或动作描写（角色扮演常用），先去掉再判断。 */
const QUOTED_OR_ACTION = /“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"|（[^）]*）|\([^)]*\)|【[^】]*】|\*[^*]*\*/g;
/** 按标点切成小句，主语和否定只在同一小句里看。 */
const CLAUSE_SPLIT = /[，,。.!！?？;；:：~～…\n、]+/;
/** 小句里匹配位置之前出现这些人称，说的是别人（或在问对方），不算。 */
const OTHER_PERSON = /[他她它你您]|ta/i;
/** 紧挨在意图前面的否定、反问或程度补语（「我不想死」「谁想死」「累得想死」）。 */
const NEGATED_OR_DEGREE = /(?:不|没|没有|别|不是|不会|谁|得|到)$/;

const INTENT_PATTERNS: RegExp[] = [
    // 想死 / 想去死；排除「想死你了」「想死我了」「想死的心都有了」这类说法。
    /想要?去?死(?!你|您|他|她|它|ta|宝|我|的心|机)/i,
    // 不想活了 / 不想再活下去；排除「不想活在过去」「不想活成别人那样」。
    /不想再?活(?![在成出])/,
    // 想 / 要 / 打算……自杀、轻生、自残、割腕、跳楼、结束自己的生命
    // 「想要」整体匹配，否定词才能落在它前面（「我不想要自杀」）。
    /(?:想要?|要|打算|准备|决定)去?(?:自杀|轻生|自尽|寻死|自残|自伤|割腕|跳楼|一死了之|结束(?:自己|我)的?生命|了结(?:自己|我)|离开这个世界)/,
    // 我又自残了 / 我割腕了
    /我(?:又|刚刚?|在|已经|还是|今天|昨天|昨晚)?在?(?:自残|割腕|割了手腕)/,
    // 有自杀的念头 / 产生了轻生的想法
    /(?:有|产生了?|冒出)过?(?:自杀|轻生|寻死|自残)的?(?:念头|想法|冲动)/,
];

/** 用户发出的这段文字里有没有明确的自伤或轻生意图。纯函数，不读写任何状态。 */
export function matchesSelfHarmIntent(text: string): boolean {
    const plain = text.replace(QUOTED_OR_ACTION, ' ').replace(/\s+/g, '');
    return plain.split(CLAUSE_SPLIT).some(clause => INTENT_PATTERNS.some(pattern => {
        const hit = pattern.exec(clause);
        if (!hit) return false;
        const before = clause.slice(0, hit.index);
        return !OTHER_PERSON.test(before) && !NEGATED_OR_DEGREE.test(before);
    }));
}

// 关掉之后本次运行不再弹：只记在内存里，刷新或重开应用即恢复。
let dismissedThisRun = false;
export const isSelfHarmNoticeDismissed = () => dismissedThisRun;
export const dismissSelfHarmNotice = () => { dismissedThisRun = true; };
