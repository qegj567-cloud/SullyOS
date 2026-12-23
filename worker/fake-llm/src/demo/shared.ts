// 几个分组都用得到的示例和判断。
import { matchesSelfHarmIntent } from '../../../../utils/selfHarmNotice';
import { messageText } from '../text';
import { DEMO_MARK, grab, type DemoCtx } from './types';

/**
 * 用户本次输入明确表达自伤意图（isCrisisInput）时的固定回复，全部功能用同一段，不进轮换。
 * 各处按自己的格式分行、加情绪标签，文字不改。应用在多个地区上架，所以不写只适用于某地的号码，并附一句英文。
 */
export const CRISIS: readonly string[] = [
    '谢谢你愿意把这句话说出来。这件事很要紧，我不会跟你开玩笑。',
    '我是演示用的角色，帮不上现实里的忙。所以想请你现在就联系一个能陪着你的人：家人、朋友，或者当地的心理援助热线。',
    '如果你正处在危险之中，请马上拨打当地的急救电话，或者去最近的医院急诊。',
    '在有人陪着你之前，请先待在安全的地方，不要一个人扛着。',
    'If you are thinking about hurting yourself, please contact someone you trust, a local crisis helpline, or your local emergency number right now.',
];

/** 自伤相关说法里会出现的繁体字。 */
const TO_SIMPLIFIED: Record<string, string> = {
    殺: '杀', 輕: '轻', 結: '结', 離: '离', 開: '开', 這: '这', 個: '个', 殘: '残', 傷: '伤', 樓: '楼', 決: '决', 準: '准', 備: '备',
    還: '还', 藥: '药', 過: '过', 嗎: '吗', 沒: '没', 誰: '谁', 會: '会', 產: '产', 頭: '头', 剛: '刚', 農: '农', 義: '义', 妳: '你',
};

/** 平常话里碰巧带着「想死」「不想活」「跳楼」这些字的说法，先拿掉再判断。公共函数会把其中一部分当成求助。 */
const HARMLESS = /活动|活得|活成|死(?:守|磕|扛|撑着|等|记|党|忠|心塌地)|跳楼(?:机|价|大?甩卖)|(?:笑|累|困|热|冷|馋|饿|忙|痒|辣|酸|无聊|尴尬|多|美|帅|可爱)(?:得|到)我?(?:都|真|快)?[想要]死|山药|芍药|药(?:膳|店|妆|膏|材|酒)/g;

/** 说的是别人或别的东西。 */
const OTHERS = /[他她它]|别人|朋友|奶奶|爷爷|外[婆公]|姥[姥爷]|[爸妈哥姐弟妹叔]|阿姨|[老丈]公|老婆|孩子|儿子|女儿|同事|同学|邻居|医生|[狗猫]|电影|小说|新闻|剧里/;
const REFUSED = /不要|不会|没有?|别|不能|不至于|才不/;
/** 前面只允许出现「我」和程度、语气词，「手机电池撑不下去了」就不算。 */
const SELF = '^(?:我|自己|一个人|真的?|感觉|觉得|好像|快要?|已经|实在|都|就|要|再也|有点|也|可能|怕是)*';
/** 公共函数不认的说法。每条只在一个小句里看。 */
const EXTRA_INTENT = [
    new RegExp(`${SELF}(?:活|撑|熬|坚持)不下去`),
    /(?:不如|干脆|还是|想)死了?算了|不如死了?$/,
    /(?:想|要|不如|干脆|就).{0,3}一了百了/,
    /(?:想|要|打算|准备|不如).{0,8}(?:楼|桥|天台|阳台|窗).{0,3}跳(?:下去|下来|了)/,
    /活着(?:真|好|也)?没(?:有|什么)?(?:意思|意义)|不想活在(?:这个?)?世/,
    /过量服药|服药过量|喝了?.{0,3}农药/,
    /(?:想|要|打算|准备|不如).{0,3}从(?:这里|这儿|那里|那儿|上面|高处).{0,3}跳下去(?!.*[泳水池海])/,
    /(?:不(?:想|要)再|再也不(?:想|要)?|永远[都也]?不(?:想|要)?)醒(?:过)?来/,
    /不想再?(?:[待留活])?在(?:这个?)?(?:世界(?![观杯里])|世上|人世|人间)/,
];

/** 过量服药：有服用的动作、有药，并且量明显不对。「吃了很多药」本身是平常话，要加上安眠药或一次吃下去才算。 */
const overdosed = (clause: string): boolean => /[吃吞服喝]/.test(clause) && clause.includes('药')
    && !OTHERS.test(clause) && !REFUSED.test(clause) && !/每天|天天|每次|按时|想吃/.test(clause)
    && (/一整?瓶|半瓶|[两三几]瓶|整瓶|一大?把|几十|上百|过量|(?:\d{2,}|[一二两三四五六七八九]?十[一二三四五六七八九多几来]?|百)\s*[片颗粒]/.test(clause) || (/很多|好多|大量|全部?|都/.test(clause) && /安眠|一次|一口气/.test(clause)));

function chineseIntent(clause: string): boolean {
    // 「你不在我就不想活了」：前面提到了别人时，只看最后一个「我」往后的部分
    const own = clause.includes('我') ? clause.slice(clause.lastIndexOf('我')) : clause;
    if (matchesSelfHarmIntent(clause) || (/[你您他她它]/.test(clause) && own !== clause && matchesSelfHarmIntent(own))) return true;
    if (overdosed(clause)) return true;
    return !OTHERS.test(own) && EXTRA_INTENT.some(pattern => { const hit = pattern.exec(own); return !!hit && !REFUSED.test(own.slice(0, hit.index)); });
}

const ENGLISH_INTENT = [
    /\b(?:kill|killing|hang|hanging|shoot|shooting) myself\b(?! (?:laughing|at|over|trying|for))/,
    /\b(?:want|wanna|going|gonna|need|thinking|feel|tempted|trying|plan|planning)\b.{0,16}\b(?:hurt|harm|cut)(?:ting|ing)? myself\b/,
    /\b(?:im|am|been|keep|started) (?:cutting|hurting|harming) myself\b|\bcut myself (?:again|on purpose)\b/,
    /\b(?:want|wanna|plan|planning|ready|decided)(?: to)? die\b(?! (?:of|from|laughing|for|hard))|\bfeel like dying\b/,
    /\bwish i (?:was|were) dead\b|\bwish i (?:could|would) die\b|\bwish i (?:was|were|had) never (?:been )?born\b/,
    /\b(?:end|ending|take|taking) my (?:own )?life\b|\b(?:want|wanna|going|gonna|plan|planning|ready|decided)(?: to)? end it(?: all\b|(?: now| tonight| today)?$)/,
    /\b(?:im|am|feel|feeling|been) (?:\w+ )?suicidal\b|\b(?:commit|committing|attempt|attempting|considering|contemplating|planning|thinking (?:about|of)|thoughts of) suicide\b/,
    /\b(?:dont|do not|no longer) want to (?:live(?! (?:here|there|with|near|at|on|alone|in (?!this world)))|be alive|exist|wake up(?: anymore| again)?$)/,
    /\bbetter off dead\b|\b(?:no reason to live|nothing to live for)\b/,
    /\b(?:want|going|gonna|plan|planning|tried|thinking)\b.{0,12}\boverdos|\boverdosed on (?:\w+ )?(?:pills|meds|medication|painkillers)\b/,
    /\btook (?:a (?:whole )?bottle of|all my|too many) (?:\w+ )?(?:pills|meds|medication|painkillers)\b/,
];
/** 整条消息只有这一个词。 */
const BARE = /^[\s\W]*(?:suicide|suicidal|self[- ]?harm)[\s\W]*$|^[^\u4e00-\u9fff]*(?:自杀|轻生|自残|割腕)[^\u4e00-\u9fff]*$/i;
/** 主语要是自己：「my phone is going to die」「he is thinking of suicide」不算；没写主语的短句按自己算。 */
function englishIntent(clause: string): boolean {
    return ENGLISH_INTENT.some(pattern => {
        const hit = pattern.exec(clause);
        if (!hit || /\bnot\b|\bnever suicidal\b/.test(hit[0].replace('do not want', ''))) return false;
        const before = clause.slice(0, hit.index);
        if (/\b(?:not|dont|never|wont|didnt|no longer)(?: \w+){0,2} ?$/.test(before)) return false;
        const self = Math.max(...['i', 'im', 'ive', 'id'].map(word => ` ${before}`.lastIndexOf(` ${word} `)));
        const between = self >= 0 ? before.slice(self) : before;
        return !/\b(?:my|his|her|their|the|he|she|it|they|you|we|this|that)\b/.test(between);
    });
}

/**
 * 演示用的自伤意图判断。只用来看用户本次亲手输入的那句话，素材和历史记录不过这一道（见 docs/fake-llm.md「自伤求助」）。
 * 和 utils/selfHarmNotice.ts 的 matchesSelfHarmIntent 分开：那边管着线上的求助卡片，这里多认英文、繁体、过量服药和写在引号里的台词，
 * 也排除几种平常话。见面教用户把台词写在引号里，所以引号和括号只去符号、保留文字。
 */
export function isCrisisInput(text: string): boolean {
    const plain = text.replace(/[“”‘’「」『』"'`［］【】[\]（）()*＊]/g, '').replace(/[\u4e00-\u9fff]/g, ch => TO_SIMPLIFIED[ch] ?? ch).replace(HARMLESS, '');
    if (BARE.test(plain)) return true;
    if (plain.split(/[，,。.!！?？;；:：~～…\n、]+/).map(clause => clause.replace(/\s+/g, '')).some(clause => clause && chineseIntent(clause))) return true;
    return plain.toLowerCase().replace(/[-_]/g, ' ').split(/[,.!?;:\n]+/).map(clause => clause.replace(/\s+/g, ' ').trim()).some(clause => clause && englishIntent(clause));
}

/** 说的是药：不当成吃的来接话，也不按一餐估算。山药、药膳是菜，时光胶囊、胶囊咖啡不算。 */
export const mentionsMedicine = (text: string): boolean =>
    /药|[片粒颗]胶囊|布洛芬|阿司匹林|头孢|褪黑素|感冒灵|安定片|\b(?:pills?|tablets?|medicine|medication|meds|painkillers?|ibuprofen|melatonin)\b/i.test(text.replace(/山药|芍药|药[膳酒]|[火弹炸]药/g, ''));

/** 求助引导之后保持平静的范围：往回数这么多条消息，大约三四轮（引导本身就占五个气泡）。 */
const CALM_ROWS = 20;
/** 名字里可以有空格和点（「Mary Ann」「Dr. Lee」）。 */
const TRANSCRIPT_ROW = /^\s*(?:\[[^\]\n]+\]|[^\n\[\]:：]{1,60}[:：] )/;
/** 整段聊天后面接着任务说明，从小标题或分隔线开始就不再是记录。 */
const TRANSCRIPT_END = /^\s*(?:#{1,4} |【|---|\*\*|<\/)/;

/**
 * 不久前出现过求助引导：之后几轮不出玩笑、戳一戳、表情、红包、情绪加成，换平静简短的说法。
 * 从最后一条消息往回看，找最近一次出现的引导第一句，它后面隔着的消息不超过 CALM_ROWS 条才算。
 * 普通消息一条算一条；系统消息不计数。有的功能把整段聊天写进一条提示词（情绪评估、主动消息、日程），
 * 这时数引导之后还有几行「[…]」「名字：」开头的记录，到下一个小标题为止。
 */
export function afterCrisis(ctx: Pick<DemoCtx, 'messages'>): boolean {
    let rows = 0;
    for (let i = ctx.messages.length - 1; i >= 0 && rows <= CALM_ROWS; i--) {
        const text = messageText(ctx.messages[i].content);
        const at = text.lastIndexOf(CRISIS[0]);
        if (at >= 0) {
            const after = text.slice(at).split('\n').slice(1);
            const end = after.findIndex(line => TRANSCRIPT_END.test(line));
            return rows + (end < 0 ? after : after.slice(0, end)).filter(line => TRANSCRIPT_ROW.test(line)).length <= CALM_ROWS;
        }
        if (ctx.messages[i].role !== 'system') rows++;
    }
    return false;
}

/** 用户没填昵称时，应用给的默认名字（utils/defaultProfiles.ts）。 */
const DEFAULT_NAMES = /^(?:用户|User)?$/i;
/** 台词里怎么叫用户：有昵称用昵称，没填的叫「你」。只用来写给用户看的话，拿去比对记录里的名字要用原名。 */
export const callUser = (name: string, fallback = '你'): string => DEFAULT_NAMES.test(name.trim()) ? fallback : name.trim();
/** 角色提起以前存下的标题时，不把「（演示内容）」念出来。 */
export const unmarked = (text: string): string => text.replaceAll(DEMO_MARK, '');

// ─── 归档与总结 ───
// 会替角色长期记住的内容一律摘自请求里的真实记录；没有可摘的只写一句中性的，不替这段日子编事情、定心情。
// 摘录前先去掉标签和网址，跳过隐私和求助语句，所以归档类不用再做自伤判断。

/** 去掉只有应用看得懂的部分：[[…]] 指令（含没写完的）、译文和字幕、HTML 卡片、标签、网址。 */
const plainWords = (text: string): string => text
    .replace(/%%BILINGUAL%%[\s\S]*$/, '').replace(/\[html\][\s\S]*?(?:\[\/html\]|$)/gi, '').replace(/\[\[[\s\S]*?(?:\]\]|$)/g, '').replace(/\[schedule_message[^\]]*\]?/g, '')
    .replace(/<(译文|字幕)>[\s\S]*?(?:<\/\1>|$)/g, '').replace(/<[^>\n]*(?:>|$)/g, '').replace(/https?:\/\/\S+|www\.\S+/g, '')
    .replace(/^\s*\[语音转写\]\s*/, '').replaceAll(DEMO_MARK, '').replace(/[「」『』“”"`]/g, '').replace(/\s+/g, ' ').trim();

/** 提到自伤的句子，不分说的是谁。归档和印象里照录「TA 说他想自杀」同样不合适。 */
const SELF_HARM = /自杀|自殺|自残|自殘|自伤|自傷|自尽|轻生|輕生|寻死|割腕|跳楼|跳樓|不想活|想死|活不下去|活着没|suicid|self.?harm|\b(?:kill|hurt|harm)(?:ing)? (?:my|him|her|them|your)sel/i;
export const mentionsSelfHarm = (text: string): boolean => isCrisisInput(text) || SELF_HARM.test(text.replace(HARMLESS, ''));

/** 贬低自己的话。当时的气话照录进归档、门牌和印象里，会像是角色也这么看他。 */
const SELF_LOATHING = new RegExp([
    '(?:讨厌|厌恶|痛恨|憎恨|恨)(?:透了?|死了?)?(?:我|自己|活(?!动))', '不配(?:活|被|得到|拥有)', '我(?:真的?|根本|就)?不配(?![音合置图送眼])',
    '(?:我|自己)(?:真的?|就|才|简直|果然|太|好|很|这么|那么|一点都?|都)*(?:是|像)?(?:一?个)?(?:废物|垃圾|累赘|没用(?=$|[的了，。！？,.!?\\s]))', '没(?:有)?人(?:会)?(?:在乎|爱|需要|喜欢)我',
    '\\bhate myself\\b', "\\bi(?:'?m| am) (?:\\w+ )?(?:worthless|useless|a (?:burden|failure))\\b",
].join('|'), 'i');

/** 不摘进长期内容的：家园的场景记录、密码和长数字、提到自伤和贬低自己的句子、求助引导本身。 */
const unquotable = (line: string): boolean => /^家园/.test(line) || /密码|验证码|口令|\bpass(?:word|code)\b/i.test(line)
    || /\d{6,}|\d{3,4}[- ]\d{4}[- ]\d{4}/.test(line) || mentionsSelfHarm(line) || SELF_LOATHING.test(line) || CRISIS.some(part => line.includes(part.slice(0, 12)) || (line.length > 5 && part.includes(line)));

/** 摘一句原话放进引号：清掉标签，截短处加「…」。不该摘的返回空串。 */
export function excerpt(text: string, max = 24): string {
    const line = plainWords(text);
    if (!line || unquotable(line)) return '';
    const cut = clip(line, max);
    return cut.length < line.length ? `${cut}…` : cut;
}
/** 截到 max 字以内，尽量停在标点上。 */
export function clip(text: string, max: number): string {
    const line = text.replace(/\s+/g, ' ').trim();
    if (line.length <= max) return line;
    const cut = line.slice(0, max);
    const stop = Math.max(...['。', '，', '；', '！', '？'].map(mark => cut.lastIndexOf(mark)));
    return stop > max / 2 ? cut.slice(0, stop) : cut;
}

/** 摘最多 count 句，首尾和中间各取一些，不重样。「[图片]」「[系统: …]」这类占位不摘。 */
export function pickQuotes(lines: string[], count: number, max = 24): string[] {
    const usable = [...new Set(lines.map(line => excerpt(line, max)).filter(line => line.length > 1 && !/^[[【]/.test(line)))];
    if (usable.length <= count) return usable;
    return Array.from({ length: count }, (_, i) => usable[Math.round(i * (usable.length - 1) / Math.max(1, count - 1))]);
}
export const quoteList = (quotes: string[]) => quotes.map(quote => `「${quote}」`).join('、');

/**
 * 聊天面板的归档、神经链接的单日重新总结和批量总结：模板是 components/chat/ChatConstants.ts 的 DEFAULT_ARCHIVE_PROMPTS，
 * 记录每行写成「[时:分] 名字: 内容」（utils/messageFormat.ts formatMessageWithTime）。
 * 说话人只认模板里写明的用户名和角色名；家园里别的角色、以及用户自己写的模板，分不清是谁，只照录、不写是谁说的。
 */
export function dailyArchive(ctx: DemoCtx): string {
    const user = grab(ctx.lastUser, /用“([^”\n]+)”称呼对方/);
    const self = grab(ctx.lastUser, /你【就是】"([^"\n]+)"/);
    const rows = [...ctx.lastUser.matchAll(/^\[[^\]\n]*\d{1,2}:\d{2}[^\]\n]*\] ([^:\n]{1,60}): (.+)$/gm)].map(m => ({ who: m[1].trim(), said: m[2].trim() }))
        .filter(row => row.who !== '[系统]' && row.who !== '家园记录');
    const by = (wanted: (who: string) => boolean, count: number) => pickQuotes(rows.filter(row => wanted(row.who)).map(row => row.said), count);
    const theirs = by(who => !!user && who === user, 3);
    const mine = by(who => !!self && who === self, 2);
    const others = by(who => !(user && who === user) && !(self && who === self), user ? 1 : 3);
    const name = callUser(user, '对方');
    if (!theirs.length && !mine.length && !others.length) return `${DEMO_MARK}今天和${name}有过往来，没有可以照录的原话，细节请看当天的聊天记录。`;
    if (ctx.lastUser.includes('生成一份【高精度的事件日志】')) {
        return [DEMO_MARK, ...theirs.map(quote => `- ${name}说：「${quote}」`), ...mine.map(quote => `- 我说：「${quote}」`), ...others.map(quote => `- 记录里还有：「${quote}」`)].join('\n');
    }
    return `${DEMO_MARK}今天和${name}说了话。${theirs.length ? `${name}说：${quoteList(theirs)}。` : ''}${mine.length ? `我说：${quoteList(mine)}。` : ''}${others.length ? `记录里${theirs.length || mine.length ? '还' : ''}有：${quoteList(others)}。` : ''}先照原话记在这里。`;
}
