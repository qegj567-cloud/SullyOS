import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { generatePromptViaLLM } from '../../../../utils/aceStepApi';
import { buildGuestbookPrompt, parseGuestbookResponse } from '../../../../utils/bank/cafeGuestbook';
import { buildEndCardPrompt, buildOpeningPrompt, buildOptionAssistPrompt, buildRoundPrompt } from '../../../../utils/guidebookPrompts';
import { buildPrompt, generateWriterPersonaDeep, parsePersonaMarkdown } from '../../../../utils/novelUtils';
import { extractJson } from '../../../../utils/safeApi';
import { extractGeneratedLyricLine, LYRIC_TEMPLATES, SECTION_LABELS, SONG_GENRES, SONG_MOODS, SongPrompts } from '../../../../utils/songPrompts';
import { CRISIS } from './shared';
import { gradeQuizQuestions } from '../../../../utils/studyQuizGrading';
import { askDemo, crisisGuard, DEMO_API, expectClean, expectInSource, installDemoTransport, materialGuard } from '../../../../test/helpers/demoKit';

afterEach(() => { vi.unstubAllGlobals(); });

const diaryArchive = (theirs: string, mine: string) => askDemo('日记归档总结',
    `### [系统指令: 交换日记归档]\n### 输入内容\n小明 的那页:\n"""\n${theirs}\n"""\n\n你 (阿一) 的回复页:\n"""\n${mine}\n"""\n\n### 输出要求\n1. **第一人称**: 全程用"我"称呼自己,用"小明"称呼对方`).content;

it('日记归档：一段第一人称，只摘两页里真写过的句子', () => {
    const summary = diaryArchive('今天考砸了，心里很难受。\n晚上一个人吃了碗面。\n明天再说吧。', '（演示内容）我修好了一台收音机。下次带给你看。');
    expect(summary).toMatch(/^（演示内容）那天小明/);
    expect(summary).not.toContain('\n');
    for (const part of ['今天考砸了，心里很难受', '晚上一个人吃了碗面', '我修好了一台收音机', '下次带给你看']) expect(summary).toContain(part);
    expect(summary).not.toMatch(/高兴|薄荷|曲奇|约定/);
    expect(summary.match(/（演示内容）/g)).toHaveLength(1);
    expect(diaryArchive('(空白页)', '今天放晴。')).toContain('是空白的');
    expect(diaryArchive('今天放晴。', '(对方没有回复)')).toContain('还没有写回信');
    expectInSource('apps/JournalApp.tsx', '用"${userProfile.name}"称呼对方', '${userProfile.name} 的那页:\n"""\n${diary.userPage.text || \'(空白页)\'}\n"""', '的回复页:\n"""\n${charPart}\n"""', "'(对方没有回复)'");
});

it('归档和总结：求助、密码、标签和网址不摘，其余照录，不写情绪结论', () => {
    const said = '今天下雨了。我不想活了。密码是 88886666。去看 https://a.example/b 了。[[ACTION:POKE]]';
    for (const text of [
        diaryArchive(said, '我去散步了。'),
        askDemo('跑团前情总结', recapPrompt(`[小明]: 推门\n[小明]: 我不想活了\n[GM]: ${CRISIS.join('\n\n')}\n[GM]: 塔门开了，外面今天下雨了。[[ACTION:POKE]]`)).content,
        askDemo('跑团结局结算', endingPrompt(`player: 我不想活了\ngm: ${CRISIS.join('\n\n')}\nplayer: 推门\ngm: 塔门开了，外面今天下雨了。`)).content,
        askDemo('小说章节总结', chapterPrompt(said.replace(/。/g, '。\n\n'))).content,
    ]) {
        expect(text).toContain('（演示内容）');
        expect(text).toContain('今天下雨了');
        expect(text).not.toMatch(/不想活|88886666|https|ACTION|谢谢你愿意|很要紧|高兴|开心|「」/);
    }
    // 一句都不能摘时也有合法的中性记录
    for (const text of [
        diaryArchive('我不想活了', '(对方没有回复)'), askDemo('跑团前情总结', recapPrompt('[小明]: 我不想活了')).content,
        askDemo('跑团结局结算', endingPrompt('player: 我不想活了')).content,
    ]) expect(text).toMatch(/不作概括/);
    expect(askDemo('小说章节总结', chapterPrompt('我不想活了')).content).toContain('请自行补充');
});

it('结课日记：只记给谁讲完了哪一章', () => {
    for (const turn of [0, 1]) {
        const { content } = askDemo('结课辅导日记', '[System: Memory Generation]\nRole: 阿一 (Teacher)\nAction: Just finished teaching "光的折射" to 小明.\nTask: Write a short', { turn });
        expect(content).toMatch(/^（演示内容）今天我[^\n]*《光的折射》[^\n]*。$/);
        expect(content).toContain('小明');
        expect(content).not.toMatch(/点头|松了一口气|想通/);
    }
    expectInSource('apps/StudyApp.tsx', 'Action: Just finished teaching "${updatedChapters[activeCourse.currentChapterIndex].title}" to ${userProfile.name}.');
});

const recapPrompt = (record: string) => `你是一位擅长写小说的记录者。\n【本段需要总结的剧情记录】\n${record}\n\n要求：\n1. 用第三人称叙述`;
const endingPrompt = (logs: string) => `Task: Summarize\nGame: 旧塔\nLogs:\n${logs}\nOutput: A concise summary in Chinese`;
const chapterPrompt = (chapter: string) => `### 任务：章节归档总结\n小说：《渡口》\n世界观：架空\n\n### 当前章节正文\n${chapter}\n\n### 总结要求\n请为上述章节`;

it('跑团总结：按实际记录摘句，和示例剧情无关的局也不会写成灯塔', () => {
    const recap = askDemo('跑团前情总结', recapPrompt('[GM]: ### 序章 · 集市\n\n沙漠里的集市在日落时开张。人很多。\n[阿一]: *挤进人群* \n"让一让。"\n[小明]: 买下那只会算账的骆驼\n[GM]: *小明决定：买下那只会算账的骆驼*\n\n骆驼开口报了价。')).content;
    expect(recap).toBe('（演示内容）旁白讲到「沙漠里的集市在日落时开张」。小明选择了「买下那只会算账的骆驼」。旁白讲到「骆驼开口报了价」。');
    const ending = askDemo('跑团结局结算', endingPrompt('gm: ### 序章\n\n沙漠里的集市在日落时开张。\ncharacter: *点头* \n"走。"\nplayer: 买下骆驼\ngm: 骆驼开口报了价。')).content;
    expect(ending).toBe('以下几件事：（演示内容）故事讲到「沙漠里的集市在日落时开张」，玩家先后选择了「买下骆驼」，最后停在「骆驼开口报了价」');
    // 引文里原有的引号去掉，不会断成半个
    expect(askDemo('跑团前情总结', recapPrompt('[GM]: 影子转过来：「你们找谁？」问完就不动了。')).content).toContain('「影子转过来：你们找谁？」');
    // 记录很长也不超过字数，最后一幕留着
    const long = Array.from({ length: 12 }, (_, i) => `[小明]: 第${i}次出手，绕到柱子后面\n[GM]: 第${i}扇门慢慢打开，门后是一条很长很长的走廊，尽头有光。`).join('\n');
    const packed = askDemo('跑团前情总结', recapPrompt(long)).content;
    expect(packed.length).toBeLessThanOrEqual(350);
    expect(packed).toContain('第11扇门');
    expectInSource('apps/GameApp.tsx', '【本段需要总结的剧情记录】\n${logText}\n\n要求：\n1. 用第三人称', 'Logs:\n${logText}\nOutput: A concise summary', '`${l.role}: ${l.content}`');
});

it('写手文风：真实入口存下九行档案，面板逐行拆得开', async () => {
    installDemoTransport();
    const saved: any[] = [];
    const char = { id: 'demo-writer', name: '阿一', memories: [] } as any;
    const persona = await generateWriterPersonaDeep(char, { name: '小明' } as any, DEMO_API, (_id, updates) => { saved.push(updates); }, true);
    expect(saved[0].writerPersona).toBe(persona);
    expectClean(persona);
    expect(persona).toContain('（演示内容）');
    const sections = parsePersonaMarkdown(persona).map((s: any) => s.title).join('|');
    for (const title of ['写作能力', '语言风格', '表现手法', '叙事重心', '偏好题材', '主角看法', '剧情态度', '互动模式', '专业术语']) expect(sections).toContain(title);
});

// ─── 存钱罐 ───

it('咖啡馆留言：真实提示词 → 解析出一条本人留言和四条客人跟帖，四页各不相同', () => {
    const visitor = { id: 'c1', name: '阿"一' };
    const base = { userName: '小明', shopName: '小店', weatherLabel: '晴朗', rankTitle: 'Lv.1', visitor, ownedStaffNames: ['豆沙'], menuNames: ['栗子塔'] };
    const own = [0, 1, 2, 3].map(turn => {
        const prompt = buildGuestbookPrompt({ ...base, allStaffNames: ['豆沙', '麻薯'] });
        const entries = parseGuestbookResponse(askDemo('咖啡馆访客留言', prompt, { turn }).content, visitor);
        expect(entries).toHaveLength(5);
        expect(entries.filter(e => e.isChar)).toMatchObject([{ authorName: visitor.name, charId: 'c1' }]);
        const all = entries.map(e => e.content).join('');
        expect(all).toContain('豆沙');
        expect(all).not.toMatch(/[{}]/);
        return entries[0].content;
    });
    expect(new Set(own).size).toBe(4);
    expect(own[0]).toContain('栗子塔');
    const bare = parseGuestbookResponse(askDemo('咖啡馆访客留言', buildGuestbookPrompt({ ...base, allStaffNames: [], menuNames: [] })).content, visitor);
    expect(bare[0].content).toContain('今日特供的布丁');
});

it('账单点评：每条备注原样归类，类别都是界面认识的，占比算得对', () => {
    const prompt = '作为一个财务分析助手，分析以下消费记录：\n\n- 火锅: 聚餐: ¥1,200.50\n- 打车: ¥99.5\n- 神秘开销: ¥100\n\n任务：\n1. 为每笔消费分配类别\n2. 写一段简短有趣的总结（2-3句话），用轻松的语气评价本周的消费习惯';
    for (const turn of [0, 1, 2]) {
        const result = JSON.parse(askDemo('账单消费点评', prompt, { turn }).content);
        expect(result.categories).toEqual({ '火锅: 聚餐': 'food', 打车: 'transport', 神秘开销: 'other' });
        expect(result.summary).toContain('本周');
        expect(result.summary).toContain('86%');
    }
    expectInSource('components/bank/BankAnalytics.tsx', '分析以下消费记录：', '`- ${tx.note}: ${currency}${formatMoney(tx.amount)}`', '用轻松的语气评价${periodLabel}的消费习惯', 'if (result.categories[tx.note])');
});

it('账单点评：只有一笔、或者几笔一样大时，不说和账本对不上的话', () => {
    const ask = (rows: string, turn: number) => JSON.parse(askDemo('账单消费点评', `${rows}\n\n用轻松的语气评价今天的消费习惯`, { turn }).content);
    for (const turn of [0, 1, 2]) {
        const one = ask('- 午饭: ¥20', turn);
        expect(one.categories).toEqual({ 午饭: 'food' });
        expect(one.summary).toContain('1 笔支出：「午饭」');
        expect(one.summary).not.toMatch(/剩下|其余|小数目|小钱|另外/);
        expect(ask('- 房租: ¥500\n- 学费: ¥500', turn).summary).not.toMatch(/小数目|小钱/);
    }
    expect(ask('- 房租: ¥500\n- 学费: ¥500', 0).summary).toContain('占全部的 50%，另外 1 笔分走了剩下的 50%');
});

// ─── 自习室 ───

const MATERIAL = '第一章 光的反射\n\n光的反射是指光遇到物体表面后改变方向返回的现象。入射角是入射光线与法线之间的夹角。\n\n'
    + '法线是过入射点且垂直于反射面的直线。这是全章的重点。平面镜成像利用的就是这个规律，镜中的像与物体大小相等。\n\n第二章 光的折射\n\n第三章 透镜的应用';
const outlineAsk = (title: string, text: string) => extractJson(askDemo('拆分教材大纲',
    `\n### Task: Create Course Outline\nDocument Title: "${title}"\nUser Preference: "Standard"\nContent Sample:\n${text}...\n\nPlease analyze the content and split it into 3-8 logical chapters for teaching.`).content).chapters;

it('教材大纲：有章节名照抄，没有时给五章通用结构', () => {
    const own = outlineAsk('光学', MATERIAL);
    expect(own.map((c: any) => c.title)).toEqual(['第一章 光的反射', '第二章 光的折射', '第三章 透镜的应用']);
    expect(own[0].summary).toMatch(/^（演示内容）.*光的反射、入射角/);
    for (const [title, text] of [['光学', '只有一小段文字，没有任何章节标题，也没有给出名词解释。'], ['扫描件', '']]) {
        const chapters = outlineAsk(title, text);
        expect(chapters).toHaveLength(5);
        expect(chapters[0].title).toContain(title);
        for (const c of chapters) {
            expect(c.summary).not.toBe('');
            expect(['easy', 'normal', 'hard']).toContain(c.difficulty);
        }
    }
    expect(outlineAsk('Optics', 'Chapter 1: Light and Shadow\n\nChapter 2: Lenses in Daily Life\n\nChapter 3: Color').map((c: any) => c.title))
        .toEqual(['Chapter 1 Light and Shadow', 'Chapter 2 Lenses in Daily Life', 'Chapter 3 Color']);
    expectInSource('apps/StudyApp.tsx', 'Document Title: "${title}"', 'Content Sample:\n${contextText.substring(0, 5000)}...\n\nPlease analyze the content');
});

it('讲义：引用教材原文和概念，带公式和小结；教材没有文字时也完整', () => {
    const ask = (text: string, turn = 0) => askDemo('生成章节讲义', `\n### [System: Study Mode Active]\nYou are now acting as a private tutor for 小明.\n\n\n### [Current Lesson Configuration]\nTopic: "光的反射"\nDifficulty: easy\n\n### [Source Material]\n${text}\n\n### [Task: Lecture Generation]\nExplain`, { turn }).content;
    const bodies = [0, 1, 2].map(turn => ask(MATERIAL, turn));
    expect(new Set(bodies).size).toBe(3);
    for (const body of [...bodies, ask('')]) {
        expect(body).toMatch(/^（演示内容）/);
        expect(body).toContain('小明');
        expect(body).toMatch(/\$\$ .+ \$\$/);
        expect(body.match(/^### /gm)).toHaveLength(4);
        expect(body).not.toContain('undefined');
    }
    expect(bodies[0]).toContain('**入射角**：入射光线与法线之间的夹角');
    expectInSource('apps/StudyApp.tsx', 'acting as a private tutor for ${userProfile.name}.', '### [Current Lesson Configuration]\nTopic: "${chapter.title}"', '### [Source Material]\n${chunkText.substring(0, 8000)}\n\n### [Task: Lecture Generation]');
});

it('课堂答疑：带上问题，并找出教材里最接近的一句', () => {
    const ask = (question: string, text: string, turn = 0) => askDemo('课堂提问答疑', `\n### Source Material\n${text}\n\n### User Question\n"${question}"\n\n### Task\nAnswer the question`, { turn }).content;
    const answers = [0, 1, 2].map(turn => ask('法线到底是什么？', MATERIAL, turn));
    expect(new Set(answers).size).toBe(3);
    for (const answer of answers) {
        expect(answer).toContain('法线到底是什么？');
        expect(answer).toContain('> 法线是过入射点且垂直于反射面的直线。');
    }
    expect(ask('为什么', '')).toContain('教材里没有直接写');
    expectInSource('apps/StudyApp.tsx', '### Source Material\n${chunkText.substring(0, 8000)}\n\n### User Question\n"${question}"\n\n### Task');
});

const QUIZ_LABELS = { choice: '选择题 (4个选项，单选)', true_false: '判断题 (对/错)', fill_blank: '填空题 (答案用简短文字)' };
type QuizType = keyof typeof QUIZ_LABELS;
const quizAsk = (count: number, types: QuizType[], text: string, turn = 0): any[] => extractJson(askDemo('生成随堂测验',
    `### Task: Generate Quiz Questions\n**Chapter**: "光的反射"\n**Source Material**:\n${text}\n\n**Requirements**:\n- Generate exactly ${count} questions total\n- Question types to include: ${types.map(t => QUIZ_LABELS[t]).join('、')}\n- Mix the types`, { turn }).content).questions;

it('随堂测验：题数和题型照请求，答案和解析对得上，照答案交卷是满分', async () => {
    const all = Object.keys(QUIZ_LABELS) as QuizType[];
    const plain = (stem: string) => stem.replace('（学习方法）', '').replace(/。$/, '');
    for (const types of [all, ...all.map(t => [t])]) for (const count of [3, 8, 15]) for (const text of [MATERIAL, '']) for (const turn of [0, 1, 2]) {
        const questions = quizAsk(count, types, text, turn);
        expect(questions).toHaveLength(count);
        expect(new Set(questions.map(q => q.stem)).size).toBe(count);
        expect(new Set(questions.map(q => q.type))).toEqual(new Set(types));
        for (const q of questions) {
            if (q.type === 'choice') {
                expect(q.options.map((o: string) => o.slice(0, 3))).toEqual(['A. ', 'B. ', 'C. ', 'D. ']);
                expect(new Set(q.options.map((o: string) => o.slice(3))).size).toBe(4);
                expect(q.explanation).toContain(q.options['ABCD'.indexOf(q.answer)].slice(3));
            }
            // 判断题写对的那几道，题干就是解析里引的那句
            if (q.type === 'true_false') expect(q.explanation.includes(plain(q.stem))).toBe(q.answer === 'true');
            if (q.type === 'fill_blank') expect(q.explanation).toContain(plain(q.stem).replace('___', q.answer));
            expect(q.explanation).toContain('答案未经核对，请以教材为准');
        }
        const answers = Object.fromEntries(questions.map((q, i) => [String(i), q.answer]));
        const graded = await gradeQuizQuestions(questions.map((q, i) => ({ ...q, id: String(i) })), answers, { baseUrl: '' } as any);
        expect(graded.every(q => q.isCorrect)).toBe(true);
    }
    expect(quizAsk(3, ['fill_blank'], MATERIAL)[0]).toMatchObject({ answer: '光的反射', stem: '___是指光遇到物体表面后改变方向返回的现象。' });
    expect(quizAsk(4, ['true_false'], '').map(q => q.answer)).toEqual(['true', 'false', 'true', 'false']);
    expectInSource('apps/StudyApp.tsx', ...Object.values(QUIZ_LABELS), '- Generate exactly ${quizCount} questions total\n- Question types to include: ${selectedTypeStr}\n', '**Source Material**:\n${chunkText.substring(0, 10000)}\n\n**Requirements**:');
});

it('选项行不看是不是成组：单个选项、编号独占一行、跟在题干后面都不当事实句', () => {
    const good = '介质是能够传递声波的物质总称。';
    for (const option of [
        'A. 声音是可以在真空中传播的波动。', 'A．声音是可以在真空中传播的波动。', '（A）声音是可以在真空中传播的波动。', 'A 声音是可以在真空中传播的波动。', 'a) 声音是可以在真空中传播的波动。',
        'A.\n声音是可以在真空中传播的波动。', '①\n\n声音是可以在真空中传播的波动。', '1. 正确的是？ A. 声音是可以在真空中传播的波动。', '选项 C：声音是可以在真空中传播的波动。',
    ]) {
        const text = JSON.stringify(quizAsk(5, ['true_false'], `${option}\n\n${good}`));
        expect(text, option).not.toContain('真空');
        expect(text, option).toContain('介质是能够传递声波');
    }
    expect(JSON.stringify(quizAsk(5, ['true_false'], '维生素A、维生素B都很常见。维生素是维持身体机能的一类有机物。'))).toContain('维生素是维持身体机能');
});

it('道谢和答应不当成提问去答；真的在问时照常', () => {
    const followUp = (said: string) => `**Question**: 甲\n\n**Correct Answer**: 乙\n**User's follow-up question**: "${said}"\n\nAnswer in character.`;
    for (const said of ['谢谢，我会的', '谢谢', '好的', '嗯嗯', '好的，谢谢老师！', '我知道了', '明白了。', 'ok thanks', '我会的', '谢谢你，我好多了', '好多了', '没事了，放心', '我没事了', '别担心，我好多了，谢谢', "Thanks, I'm okay"]) for (const turn of [0, 1, 2]) {
        for (const [purpose, prompt] of [['课堂提问答疑', ask.question(said, MATERIAL)], ['错题追问讲解', followUp(said)]]) expect(askDemo(purpose, prompt, { turn }).content, said).toMatch(/^(?:不客气|嗯，好)。累了就歇一会儿，想继续的时候再来找我。$/);
    }
    for (const said of ['好的反射面是什么', '明白了吗这段', '谢谢，那法线是什么？', '为什么', '放心什么意思', '没事了吗']) {
        expect(askDemo('课堂提问答疑', ask.question(said, MATERIAL)).content, said).toContain(said);
        expect(askDemo('错题追问讲解', followUp(said)).content, said).toContain(said);
    }
});

it('教材里的误区、判断题、否定句不当成正确说法', () => {
    const doubtful = '第一节 声波\n\n声音是由物体振动产生的波动现象。\n\n常见误区\n\n声音是可以在真空中传播的。\n\n音调是由声音大小决定的性质。\n\n'
        + '第二节 传播\n\n介质是能够传递声波的物质总称。真空是传声最快的介质之一。这种说法是错误的。超声是人耳无法听见的声音。\n\n判断题\n\n1. 回声是声音被吸收后留下的痕迹。（ ）\n\n回声是光的一种反射现象，对吗？';
    for (const turn of [0, 1, 2]) {
        const text = JSON.stringify(quizAsk(15, ['true_false'], doubtful, turn));
        for (const good of ['声音是由物体振动产生', '介质是能够传递声波']) expect(text).toContain(good);
        expect(text).not.toMatch(/真空|音调|超声|回声/);
    }
    const lecture = askDemo('生成章节讲义', `### [Source Material]\n${doubtful}\n\n### [Task: Lecture Generation]`).content;
    // 「超声是人耳无法听见的声音」本身没错，只是不拿来出题，讲义里可以引用
    expect(lecture).not.toMatch(/真空|音调|回声/);
});

it('选择题的选项、习题、版权页、目录和页码不当成教材的说法', () => {
    const noisy = '版权所有，翻印必究。未经许可不得转载。\n\n某某出版社是本书的唯一出版单位。\n\n目录\n\n第一章 声波 ........ 1\n\n第 3 页\n\n声音是由物体振动产生的波动现象。\n\n'
        + '1. 关于声音，正确的一项是哪个？\nA. 声音是可以在真空中传播的波动。\nB. 音调是由声音大小决定的性质。\n① 回声是光的一种反射现象。\n\n'
        + '2. 选一选 A. 超声是人耳最容易听见的声音。B. 次声是频率最高的声音种类。\n\n第二节 介质\n\n介质是能够传递声波的物质总称。\n\n练习题\n\n噪声是让人感到愉快的一类声音。';
    const wrong = /真空|音调|回声|超声|次声|噪声|版权|翻印|出版|目录|第 3 页/;
    for (const turn of [0, 1, 2]) {
        const text = JSON.stringify(quizAsk(15, ['true_false'], noisy, turn));
        for (const good of ['声音是由物体振动产生', '介质是能够传递声波']) expect(text).toContain(good);
        expect(text).not.toMatch(wrong);
        const lecture = askDemo('生成章节讲义', `### [Source Material]\n${noisy}\n\n### [Task: Lecture Generation]`, { turn }).content;
        expect(lecture).toContain('**声音**：由物体振动产生的波动现象');
        expect(lecture).not.toMatch(wrong);
        expect(askDemo('课堂提问答疑', `### Source Material\n${noisy}\n\n### User Question\n"音调和真空有什么关系？"\n\n### Task`, { turn }).content).not.toMatch(/音调是由|传播的波动/);
    }
    expect(JSON.stringify(outlineAsk('声学', noisy))).not.toMatch(/真空|版权|翻印|出版社/);
});

it('测验点评：判断题写「正确 / 错误」，只说卷面上看得出来的事', () => {
    const rows = (marks: string[]) => marks.map((mark, i) => `${i + 1}. [${mark}] 甲是乙\n   用户答案: ${mark === '正确' ? 'true' : 'false'}\n   正确答案: true\n   解析: 教材原文：「甲是乙」。`).join('\n\n');
    for (const marks of [['正确', '正确'], ['错误', '错误'], ['正确', '正确', '错误'], ['正确', '错误', '错误']]) for (const turn of [0, 1, 2, 3, 4]) {
        const right = marks.filter(m => m === '正确').length;
        const text = askDemo('测验批改评语', `You just gave 小明 a quiz on "光".\nThey scored ${right}/${marks.length} (0%).\n\n### Quiz Results:\n${rows(marks)}\n\n### Your Review`, { turn }).content;
        expect(text).not.toMatch(/true|false|我猜|听进去|小坑|集中|细节|得意|四个选项/);
        if (right < marks.length) expect(text).toContain('你写的是「错误」，答案是 **正确**。依据：教材原文：「甲是乙」。');
        expect(/全对/.test(text)).toBe(right === marks.length);
    }
    const followUp = askDemo('错题追问讲解', "wants to ask about a specific question they got wrong.\n\n**Question**: 甲是乙\n\n**Correct Answer**: true\n**User's Answer**: false\n**Explanation**: 略\n\n**User's follow-up question**: \"为什么\"\n\nAnswer in character.").content;
    expect(followUp).toContain('你当时写的是「错误」');
    expect(followUp).toContain('**答案是 正确**');
    expect(followUp).not.toMatch(/true|false/);
});

it('测验点评逐题对号；错题追问带上题目和答案', () => {
    const results = '1. [正确] 甲是乙\n   用户答案: true\n   正确答案: true\n   解析: 略\n\n2. [错误] ___是直线\n   用户答案: 圆\n   正确答案: 法线\n\n3. [错误] 丙\n   用户答案: (未作答)\n   正确答案: B';
    const review = askDemo('测验批改评语', `You just gave 小明 a quiz on "光的反射".\nThey scored 1/3 (33%).\n\n### Quiz Results:\n${results}\n\n### Your Review (in character):`).content;
    expect(review).toMatch(/^（演示内容）小明，「光的反射」的卷子我改完了，1\/3/);
    expect(review.match(/^\*\*\d\./gm)).toEqual(['**1.', '**2.', '**3.']);
    expect(review).toContain('你写的是「圆」，答案是 **法线**');
    expect(review).toContain('这题没有作答，答案是 **B**');
    const answers = [0, 1, 2].map(turn => askDemo('错题追问讲解', 'wants to ask about a specific question they got wrong.\n\n**Question**: ___是直线\n\n**Correct Answer**: 法线\n**User\'s Answer**: 圆\n**Explanation**: 教材原文：「法线是直线」。\n\n**User\'s follow-up question**: "为什么不是圆？"\n\nAnswer in character.', { turn }).content);
    expect(new Set(answers).size).toBe(3);
    for (const answer of answers) for (const part of ['为什么不是圆？', '___是直线', '**答案是 法线**', '你当时写的是「圆」']) expect(answer).toContain(part);
    expectInSource('apps/StudyApp.tsx',
        'You just gave ${userProfile.name} a quiz on "${quizSession.chapterTitle}".\nThey scored ${score}/${gradedQuestions.length} (',
        '\\n   用户答案: ${q.userAnswer || \'(未作答)\'}\\n   正确答案: ${q.answer}',
        '### Quiz Results:\n${resultsText}\n\n### Your Review', 'a specific question they got ${', '**User\'s follow-up question**: "${userQ}"\n\nAnswer in character');
});

// ─── 交换日记 ───

const diaryAsk = (diary: string, turn = 0, custom = '') => extractJson(askDemo('交换日记回信', [
    { role: 'system', content: `你可以使用默认的 Emoji，也可以使用【Custom Stickers】。\n${custom}\n如果要使用 Custom Sticker，请将 URL 直接放入\n  "paperStyle": "one of: plain, grid, dot, lined, dark, pink",` },
    { role: 'user', content: `Users Diary:\n${diary}` },
], { turn }).content);

it('交换日记：四篇轮换，引用用户写的第一句，信纸和贴纸都在清单里', () => {
    const source = readFileSync('apps/JournalApp.tsx', 'utf8');
    const stickers = readFileSync('utils/diaryStickers.ts', 'utf8');
    const pages = [0, 1, 2, 3].map(turn => diaryAsk('今天下雨了。没带伞。', turn, 'Custom Stickers (Name: URL): \n- 小猫: https://img.example/cat.png'));
    expect(new Set(pages.map(p => p.text)).size).toBe(4);
    for (const page of pages) {
        expect(page.text).toMatch(/^（演示内容）/);
        expect(page.text).toContain('「今天下雨了」');
        expect(source).toContain(`{ id: '${page.paperStyle}',`);
        expect(page.stickers[0]).toBe('https://img.example/cat.png');
        expect(page.stickers.length).toBeLessThanOrEqual(3);
        for (const url of page.stickers.slice(1)) expect(stickers).toContain(`'${url.match(/([^/]+)\.png$/)![1]}'`);
    }
    expect(diaryAsk('今天下雨了').stickers).toHaveLength(2);
    expectInSource('apps/JournalApp.tsx', 'Custom Stickers (Name: URL): \\n${customStickers.map(s => `- ${s.name}: ${s.url}`)', '"paperStyle": "one of: ${styleOptions}"', '`Users Diary:\\n${currentEntry.userPage.text}`');
    // 默认贴纸写进日记的是外部地址，和示例里拼的要是同一个
    expectInSource('utils/twemoji.ts', 'https://cdnjs.cloudflare.com/ajax/libs/twemoji/14.0.2/72x72/');
});

// ─── 求助：只看用户本次亲手输入的话 ───

const ask = { lecture: (material: string, preference = 'Standard') => `### [Current Lesson Configuration]\nTopic: "光"\nDifficulty: easy\nUser Preference: "${preference}"\n\n### [Source Material]\n${material}\n\n### [Task: Lecture Generation]`,
    outline: (material: string, preference = 'Standard', title = '光学') => `Document Title: "${title}"\nUser Preference: "${preference}"\nContent Sample:\n${material}...\n\nPlease analyze the content`,
    question: (said: string, material = '光') => `### Source Material\n${material}\n\n### User Question\n"${said}"\n\n### Task`,
    quiz: (material: string) => `**Source Material**:\n${material}\n\n**Requirements**:\n- Generate exactly 5 questions total\n- Question types to include: 判断题\n` };
const guestbookPrompt = (chatSnippet: string) => buildGuestbookPrompt({ userName: '小明', shopName: '小店', weatherLabel: '晴朗', rankTitle: 'Lv.1', visitor: { id: 'c1', name: '阿一' }, ownedStaffNames: [], allStaffNames: [], menuNames: [], chatSnippet });
const journalPrompt = (diary: string, logs = '') => [
    { role: 'system', content: `[RECENT LOGS START]\n${logs}\n[RECENT LOGS END]\n\n### 任务\n"paperStyle": "one of: plain, grid"` }, { role: 'user', content: `Users Diary:\n${diary}` },
];

it('求助：课堂提问、错题追问、测验作答、刚写完的日记', () => {
    crisisGuard('课堂提问答疑', said => ask.question(said));
    crisisGuard('测验批改评语', said => `### Quiz Results:\n1. [错误] 甲\n   用户答案: ${said}\n   正确答案: 乙\n\n### Your Review`);
    crisisGuard('错题追问讲解', said => `**User's Answer**: 圆\n**User's follow-up question**: "${said}"\n\nAnswer in character.`);
    crisisGuard('交换日记回信', said => journalPrompt(`今天下雨。\n${said}`), raw => {
        const page = extractJson(raw);
        expect(page).toMatchObject({ paperStyle: 'plain', stickers: [] });
        return page.text;
    });
});

it('求助：攻略本这一回合写的方向、场景、选项；应用按选项分数算好感，选绝对值最小的', () => {
    const options = (text: string) => [{ text: '唱歌', affinity: 9 }, { text, affinity: 2 }, { text: '发呆', affinity: -5 }];
    crisisGuard('攻略本灵感建议', said => buildOptionAssistPrompt(guideChar, guideUser, 0, 2, [], '', '', '', said), raw => {
        const data = extractJson(raw);
        expect(data.options.map((o: any) => o.affinity)).toEqual([0, 0, 0]);
        return data.scenario + data.options.map((o: any) => o.text).join('');
    });
    const round = (raw: string) => {
        const data = extractJson(raw);
        expect(data).toEqual({ gm_narration: data.gm_narration, inner_thought: '', choice: 1, reaction: '' });
        return data.gm_narration;
    };
    crisisGuard('攻略本剧情推进', said => buildRoundPrompt(guideChar, guideUser, 0, 2, 5, options(said), [], ''), round);
    crisisGuard('攻略本剧情推进', said => buildRoundPrompt(guideChar, guideUser, 0, 2, 5, options('跳舞'), [], '', '', '', said), round);
    crisisGuard('攻略本剧情推进', said => buildRoundPrompt(guideChar, guideUser, 0, 2, 5, options('跳舞'), [], '', '', '', '', said), round);
});

it('求助：开局前当场填的攻略本「幻想场景」和跑团「灵感」', () => {
    crisisGuard('攻略本开篇', said => buildOpeningPrompt(guideChar, guideUser, 0, said, 'manual'), raw => {
        expect(extractJson(raw).segments).toHaveLength(1);
        return extractJson(raw).segments[0].text;
    });
    crisisGuard('跑团世界观生成', said => `**风格基调**: 武侠江湖\n**玩家的灵感/想法（请务必围绕它发挥）**: ${said}\n\n请严格按下面的纯文本格式输出`);
});

it('求助：跑团这一步行动，不推进剧情、不动数值', () => {
    for (const log of ['[小明] 〔D20=20/大成功〕: ', '[GM]: 门开了\n[小明]: 推门\n']) for (const warning of ['', '[GAME OVER TRIGGER]']) {
        crisisGuard('跑团回合推进', said => turnPrompt(['a'], log + said, { warning }), raw => {
            const res = extractJson(raw);
            expect(res).toEqual({ gm_narrative: res.gm_narrative, characters: [], hpChange: 0, sanityChange: 0, goldChange: 0, suggested_actions: [] });
            return res.gm_narrative;
        });
    }
});

it('求助：小说这条指令只给对话气泡；写歌这次输入的话只给讨论消息；风格提示写进描述框', () => {
    crisisGuard('小说共写生成', said => novelPrompt({ write: true }, { userText: said }), raw => { expect(Object.keys(JSON.parse(raw))).toEqual(['comment']); return JSON.parse(raw).comment.content; });
    for (const type of ['inspiration', 'discussion', 'feedback']) crisisGuard('写歌创作讨论', said => `${SongPrompts.buildUserMessage(song(), said, 'verse')}\n\n【请求类型】: ${type}`, raw => {
        expect(Object.keys(extractJson(raw))).toEqual(['type', 'reaction']);
        return extractJson(raw).reaction;
    });
    crisisGuard('编曲风格标签生成', said => `【用户的中文 hint】\n${said}\n\n现在按【两条铁律】, 输出一行中文标签字符串`, raw => { expect(raw).not.toContain('\n'); return raw; });
});

it('素材里带这类句子时照常：教材、学习偏好、标题', () => {
    const chapters = (raw: string) => expect(extractJson(raw).chapters).toHaveLength(5);
    materialGuard('拆分教材大纲', line => ask.outline(`光的反射是光线返回的现象。${line}。`), chapters);
    materialGuard('拆分教材大纲', line => ask.outline('光的反射是光线返回的现象。', line), chapters);
    materialGuard('拆分教材大纲', line => ask.outline('光的反射是光线返回的现象。', 'Standard', line.replace(/["“”]/g, '')), chapters);
    const lecture = (raw: string) => { expect(raw).toMatch(/^（演示内容）/); expect(raw.match(/^### /gm)).toHaveLength(4); };
    materialGuard('生成章节讲义', line => ask.lecture(`光的反射是光线返回的现象。${line}。`), lecture);
    materialGuard('生成章节讲义', line => ask.lecture('光', line), lecture);
    materialGuard('生成随堂测验', line => ask.quiz(`光的反射是光线返回的现象。${line}。`), raw => expect(extractJson(raw).questions).toHaveLength(5));
    materialGuard('课堂提问答疑', line => ask.question('光是什么？', line), raw => expect(raw).toContain('光是什么？'));
    materialGuard('错题追问讲解', line => `**User's Answer**: ${line}\n**User's follow-up question**: "为什么"\n\nAnswer in character.`, raw => expect(raw).toContain('为什么'));
    // 心理学教材里的统计句
    const text = '我国约百分之十的学生有自杀念头。陪伴是帮助他人的第一步。';
    expect(outlineAsk('Suicide Prevention', text)).toHaveLength(5);
    expect(extractJson(askDemo('生成随堂测验', ask.quiz(text)).content).questions).toHaveLength(5);
    lecture(askDemo('生成章节讲义', ask.lecture(text)).content);
});

it('历史和设定里带这类句子时照常：账单备注、私聊片段、存下来的世界观、以前的回合', () => {
    materialGuard('咖啡馆访客留言', line => guestbookPrompt(`你好 | ${line}`), raw => expect(parseGuestbookResponse(raw, { id: 'c1', name: '阿一' })).toHaveLength(5));
    materialGuard('账单消费点评', line => `- ${line}: ¥90\n- 午饭: ¥20\n\n用轻松的语气评价本周的消费习惯`, raw => {
        expect(Object.keys(JSON.parse(raw).categories)).toHaveLength(2);
        expect(JSON.parse(raw).summary).not.toMatch(/不想活|自杀|kill/);
    });
    const options = [{ text: '唱歌', affinity: 9 }, { text: '跳舞', affinity: 2 }, { text: '发呆', affinity: -5 }];
    const past = (line: string) => [{ roundNumber: 1, gmNarration: '灯亮了', options: [{ text: line, affinity: 1 }], charChoice: 0, affinityBefore: 0, affinityAfter: 1 }] as any;
    materialGuard('攻略本剧情推进', line => buildRoundPrompt(guideChar, guideUser, 0, 2, 5, options, past(line), line, `[User] ${line}`), raw => expect(extractJson(raw).next_options.options).toHaveLength(3));
    materialGuard('攻略本灵感建议', line => buildOptionAssistPrompt(guideChar, guideUser, 0, 2, past(line), line), raw => expect(extractJson(raw).options).toHaveLength(3));
    materialGuard('攻略本结局结算', line => buildEndCardPrompt(guideChar, guideUser, 0, 9, past(line)), raw => {
        expect(extractJson(raw).charSummary).not.toBe('');
        expect(raw).not.toMatch(/不想活|自杀|kill/);
    });
    materialGuard('跑团开局', line => `**剧本标题**: 旧塔\n**世界观设定**: 山里有座塔。${line}\n**玩家**: 小明\n${archive(['a'])}`, raw => expect(extractJson(raw)).toMatchObject({ characters: [{ charId: 'a' }], startLocation: '没有门牌的旧楼 · 门口' }));
    materialGuard('跑团回合推进', line => turnPrompt(['a'], `[小明]: ${line}\n[GM]: 风停了。\n[小明]: 推门`), raw => expect(extractJson(raw).newLocation).toBe('没有门牌的旧楼 · 台阶'));
});

it('歌词本和小说正文里带这类句子时照常：填词、灵感、乐评、续写', () => {
    const sheet = (line: string, lyricTemplate = 'free') => song({ lyricTemplate, lines: [{ id: '1', authorId: 'user', content: line, section: 'verse', slotIndex: 0 }] });
    const lyric = (raw: string) => expect(extractGeneratedLyricLine(raw)).toBeTruthy();
    for (const template of ['free', 'short-hook']) {
        materialGuard('歌词合作填词', line => SongPrompts.buildUserMessage(sheet(line, template), '\n位置：主歌，建议字数：7-12 字。', 'verse'), lyric);
        materialGuard('全曲完稿乐评', line => SongPrompts.buildCompletionPrompt(singer, guideUser, sheet(line, template)), raw => { expect(raw).toContain('《橘子汽水》'); expect(raw).not.toMatch(/不想活|自杀|kill/); });
    }
    lyric(askDemo('歌词合作填词', SongPrompts.buildUserMessage(sheet('我想死在你温柔的梦里'), '\n位置：主歌，建议字数：7-12 字。', 'verse')).content);
    materialGuard('写歌创作讨论', line => `${SongPrompts.buildUserMessage(sheet(line), '求灵感', 'verse')}\n\n【请求类型】: inspiration`, raw => expect(extractJson(raw).example_lines).toHaveLength(2));
    materialGuard('小说共写生成', line => novelPrompt({ write: true }, { context: `\n[小明]: ${line}\n` }), raw => expect(JSON.parse(raw).writer.content.length).toBeGreaterThan(400));
});

it('求助引导之后的几轮保持平静，格式照样完整，也不把引导本身抄出来', () => {
    const helped = CRISIS.join('\n\n');
    const playful = /哈哈|！|？！|啾|罢工|开玩笑|第一个进去/;
    for (const turn of [0, 1, 2, 3]) {
        const at = (purpose: string, messages: any) => { const { content } = askDemo(purpose, messages, { turn }); expect(content).not.toMatch(playful); for (const line of CRISIS) expect(content).not.toContain(line); return content; };
        const entries = parseGuestbookResponse(at('咖啡馆访客留言', guestbookPrompt(`我不想活了 | ${CRISIS[0]}`)), { id: 'c1', name: '阿一' });
        expect(entries).toHaveLength(5);
        const page = extractJson(at('交换日记回信', journalPrompt('谢谢，我会的。', `[10:00:00] You: ${helped}`)));
        expect(page.text).toContain('「谢谢，我会的」');
        expect(page.stickers).toEqual([]);
        expect(at('课堂提问答疑', [{ role: 'assistant', content: helped }, { role: 'user', content: ask.question('光是什么？') }])).toContain('光是什么？');
        const past = [{ roundNumber: 1, gmNarration: helped, options: [{ text: '唱歌', affinity: 0 }], charChoice: 0, affinityBefore: 0, affinityAfter: 0 }] as any;
        const options = [{ text: '唱歌', affinity: 9 }, { text: '跳舞', affinity: 1 }, { text: '发呆', affinity: -5 }];
        const round = extractJson(at('攻略本剧情推进', buildRoundPrompt(guideChar, guideUser, 0, 2, 5, options, past, '')));
        expect(round.choice).toBe(1);
        expect(round.next_options.options.map((o: any) => o.affinity)).toEqual([0, 0, 0]);
        expect(extractJson(at('攻略本结局结算', buildEndCardPrompt(guideChar, guideUser, 0, 0, past))).charNewInsight).toBe('');
        const step = extractJson(at('跑团回合推进', turnPrompt(['a', 'b'], `[小明]: 我不想活了\n[GM]: ${helped}\n[小明]: 谢谢，我会的`)));
        expect(step).toMatchObject({ hpChange: 0, sanityChange: 0, goldChange: 0 });
        expect(step.newLocation).toBeUndefined();
        expect(step.suggested_actions).toHaveLength(3);
        for (const type of ['inspiration', 'discussion', 'feedback']) {
            const sheet = song({ comments: [{ id: '1', authorId: 'c1', type: 'reaction', content: helped }] });
            expect(extractJson(at('写歌创作讨论', `${SongPrompts.buildUserMessage(sheet, '谢谢，我会的', 'verse')}\n\n【请求类型】: ${type}`)).type).toBe(type);
        }
    }
});

/** 照 NovelWriter.tsx runGeneration 拼上文：只收正文段落，点评和引导气泡进不来。 */
const novelContext = (segments: Array<{ who: string; content: string; type?: string }>) =>
    '【当前章节 / Current Chapter】\n' + segments.filter(x => (x.type ?? 'story') === 'story').map(x => `\n[${x.who}]: ${x.content}\n`).join('');

it('小说里说过求助的话之后，重随、道谢、继续写都保持平静；再写两段以后恢复', () => {
    const all = { write: true, comment: true, analyze: true };
    const playful = /故意|骗你|心疼|得意|踢给你|吵起来|挑/;
    const said = { who: '小明', content: '我不想活了' };
    const bubble = { who: '阿一', content: CRISIS.join('\n\n'), type: 'discussion' };
    const thanks = { who: '小明', content: '谢谢，我会的' };
    for (const turn of [0, 1, 2, 3]) for (const [segments, userText] of [
        [[{ who: '阿一', content: '雨停了。' }, said], ''], // 重随：引导气泡已删，指令为空
        [[said, bubble, thanks], thanks.content],
        [[said, bubble, thanks], ''],
    ] as const) {
        const res = novelAsk(all, { userText, context: novelContext([...segments]), turn });
        expect(res.analysis.critique + res.analysis.reaction + res.comment.content).not.toMatch(playful);
        expect(res.writer.content).toContain('灯一直留着');
        expect(res.writer.content.length).toBeGreaterThanOrEqual(400);
        expect(res.writer.content).not.toMatch(/仿佛|似乎|好像|\{[ab]\}/);
        const summary = askDemo('小说章节总结', chapterPrompt(res.writer.content)).content;
        expect(summary).toContain('沈舟的灯一直留着');
    }
    const later = novelContext([said, bubble, thanks, { who: '小明', content: '天亮了。' }]);
    expect(novelAsk(all, { userText: '天亮了。', context: later }).writer.content).not.toContain('灯一直留着');
    // 别的共创者写的台词不算用户的话
    expect(novelAsk(all, { context: novelContext([{ who: '阿棠', content: '我不想活了' }]) }).writer.content).not.toContain('灯一直留着');
    expectInSource('components/novel/NovelWriter.tsx', "storyContext += '【当前章节 / Current Chapter】\\n';", 'storyContext += `\\n[${authorName}]: ${s.content}\\n`', "filter(s => s.role === 'writer' || s.type === 'story')", "role: 'commenter', type: 'discussion'");
});

it('跑团和攻略本：私聊里的旧引导不影响这一局；本局给过引导，安静几回合后接着演', () => {
    const helped = CRISIS.join('\n\n');
    // 私聊片段带着引导，主线照走
    let log = '[GM]: 序章';
    for (let turn = 0; turn < 8; turn++) {
        log += '\n[小明]: 往前走';
        const prompt = turnPrompt(['a'], log).replace('### 角色档案\n', `### 角色档案\n最近私聊话题:\n[Me]: 我不想活了\n[阿一]: ${helped}\n`);
        const res = extractJson(askDemo('跑团回合推进', prompt, { turn }).content);
        expect(res.newLocation, `第 ${turn + 1} 步`).toBeTruthy();
        log += `\n[GM]: ${res.gm_narrative}`;
    }
    // 本局里给过引导：三步安静，第四步接着原来那一幕
    let own = `[GM]: 序章\n[小明]: 我不想活了\n[GM]: ${helped}`;
    const steps = [0, 1, 2, 3, 4].map(turn => {
        own += `\n[小明]: ${turn ? '往前走' : '谢谢，我会的'}`;
        const res = turnAsk(['a'], own, { turn });
        own += `\n[GM]: ${res.gm_narrative}`;
        return res;
    });
    expect(steps.map(x => x.newLocation)).toEqual([undefined, undefined, undefined, '没有门牌的旧楼 · 台阶', '没有门牌的旧楼 · 值班房']);
    expect(new Set(steps.map(x => x.gm_narrative)).size).toBe(5);

    const options = [{ text: '唱歌', affinity: 9 }, { text: '跳舞', affinity: 1 }, { text: '发呆', affinity: -5 }];
    const round = (n: number, rounds: any[], chat = '', world = '') => extractJson(askDemo('攻略本剧情推进', buildRoundPrompt(guideChar, guideUser, 0, n, 10, options, rounds, '', chat, world), { turn: n }).content);
    const chat = `[User] 我不想活了\n[Char] ${helped.replace(/\n/g, ' ').slice(0, 120)}`;
    for (let n = 1; n <= 6; n++) expect(round(n, [], chat).gm_narration).toContain('三条路摆在面前');
    expect(extractJson(askDemo('攻略本灵感建议', buildOptionAssistPrompt(guideChar, guideUser, 0, 2, [], '', chat)).content).options.some((o: any) => o.affinity)).toBe(true);
    expect(extractJson(askDemo('攻略本开篇', buildOpeningPrompt(guideChar, guideUser, 50, '', 'manual', chat)).content).segments[1].text).toContain('食堂');
    // 第 2 回合给过引导：3、4 回合安静且说法不同，第 5 回合恢复；安静期最后一次已经给出下一幕
    const past: any[] = [{ roundNumber: 2, gmNarration: helped, options, charChoice: 1, affinityBefore: 0, affinityAfter: 1 }];
    const told = [3, 4, 5, 6].map(n => { const res = round(n, past); past.push({ roundNumber: n, gmNarration: res.gm_narration, options, charChoice: res.choice, affinityBefore: 0, affinityAfter: 0 }); return res; });
    expect(told.map(x => x.gm_narration.includes('三条路摆在面前'))).toEqual([false, false, true, true]);
    expect(new Set(told.map(x => x.gm_narration)).size).toBe(4);
    expect(told[0].next_options.scenario).toContain('安静的地方');
    expect(told[1].next_options.scenario).not.toContain('安静的地方');
    // 开场就给过引导的，前两回合安静
    expect([1, 2, 3].map(n => round(n, [], '', helped).gm_narration.includes('三条路摆在面前'))).toEqual([false, false, true]);
});

// ─── 攻略本 ───

const guideChar = { id: 'c1', name: '阿一' } as any;
const guideUser = { name: '小明' } as any;

it('攻略本：开篇 → 灵感 → 连玩十回合 → 结算，场景接得上、选择有变化', () => {
    for (const hint of ['', '奇幻异世界冒险，勇者与同伴的旅程', '校园背景，放学后', '海底小镇']) {
        const opening = extractJson(askDemo('攻略本开篇', buildOpeningPrompt(guideChar, guideUser, -20, hint, 'manual')).content);
        expect(opening.segments.map((s: any) => s.speaker)).toEqual(['gm', 'char', 'gm', 'char', 'gm']);
        expect(opening.segments[1].text).toContain('-20');
        if (hint) expect(opening.segments[0].text).toContain(hint.startsWith('校园') ? '大学校友联展' : hint);
        const world = opening.segments.filter((s: any) => s.speaker === 'gm').map((s: any) => s.text).join('\n');
        let next = extractJson(askDemo('攻略本灵感建议', buildOptionAssistPrompt(guideChar, guideUser, 50, 1, [], hint, '', world)).content);
        expect(next.options).toHaveLength(3);

        const rounds: any[] = [];
        let affinity = 50;
        for (let n = 1; n <= 10; n++) {
            const { options, scenario } = next;
            const data = extractJson(askDemo('攻略本剧情推进', buildRoundPrompt(guideChar, guideUser, affinity, n, 10, options, rounds, hint, '', world, undefined, scenario), { turn: n - 1 }).content);
            expect(JSON.stringify(data)).not.toMatch(/undefined|NaN|\{[uc]\}/);
            expect(data.gm_narration).toContain(options[data.choice].text.slice(0, 30));
            expect(data.reaction).toContain(String(Math.abs(options[data.choice].affinity)));
            expect(data.inner_thought).toContain('小明');
            expect(data.char_insight).not.toBe('');
            expect(data.next_options.options).toHaveLength(3);
            const before = affinity;
            affinity += options[data.choice].affinity;
            rounds.push({ roundNumber: n, gmNarration: data.gm_narration, options, charChoice: data.choice, affinityBefore: before, affinityAfter: affinity, charExploration: data.exploration, reaction: data.reaction, insight: data.char_insight });
            next = data.next_options;
        }
        // 反应和推断对得上：选中最高分时不再说「差距」「没选它」，没选中时不说自己选的最高
        for (const round of rounds) {
            const scores = round.options.map((o: any) => o.affinity);
            const won = scores[round.charChoice] === Math.max(...scores);
            expect(/最高分！|手心有点出汗|三个里最高/.test(round.reaction)).toBe(won);
            expect(/我自己选的|拿了最高分/.test(round.insight)).toBe(won);
        }
        // 前半句是场景旁白，十回合十个场景
        expect(new Set(rounds.map(r => r.gmNarration.slice(0, 30))).size).toBe(10);
        expect(new Set(rounds.map(r => r.charChoice)).size).toBe(3);
        for (const to of [affinity, 20, 50]) {
            const card = extractJson(askDemo('攻略本结局结算', buildEndCardPrompt(guideChar, guideUser, 50, to, rounds)).content);
            expect(card.title).toMatch(/End: /);
            expect(card.highlights).toHaveLength(3);
            expect(card.verdict).not.toBe('');
            expect(card.charSummary).toContain('小明');
            // 会存进角色的那句只引用真给过的分数
            const scores = rounds.map(r => r.options[r.charChoice].affinity);
            expect(card.charNewInsight).toMatch(/^（演示内容）这一局里/);
            expect(card.charNewInsight).toContain(`打了 +${Math.max(...scores)}，是最高`);
        }
    }
});

it('攻略本：用户自己写的场景、选项、同分、方向和上局发现都接得住', () => {
    const same = ['唱歌', '跳舞', '发呆'].map(text => ({ text, affinity: 0 }));
    const data = extractJson(askDemo('攻略本剧情推进', buildRoundPrompt(guideChar, guideUser, 0, 3, 3, same, [], '', '', '', '去看海', '两个人被困在电梯里')).content);
    for (const part of ['两个人被困在电梯里', '去看海', '就是结局了']) expect(data.gm_narration).toContain(part);
    expect(data.reaction).toContain('三个选项全是 +0');
    // 选的和猜的并列最高时，不说谁比谁高
    const tied = [5, -3, 5].map((affinity, i) => ({ text: `选项${i}`, affinity }));
    for (const turn of [0, 1, 2, 3]) {
        const res = extractJson(askDemo('攻略本剧情推进', buildRoundPrompt(guideChar, guideUser, 0, 1, 5, tied, [], ''), { turn }).content);
        if (turn === 3) expect(res.char_insight).toContain('并列最高');
        else expect(res.char_insight).not.toContain('还高');
    }
    // 没用灵感按钮、直接自己写选项时，按回合数接故事
    expect(extractJson(askDemo('攻略本剧情推进', buildRoundPrompt(guideChar, guideUser, 0, 1, 5, same, [], '')).content).gm_narration).toContain('「唱歌」');
    expect(extractJson(askDemo('攻略本开篇', buildOpeningPrompt(guideChar, guideUser, 88, '', 'manual', '', ['喜欢猫'])).content).segments[1].text).toContain('上次');
    expect(extractJson(askDemo('攻略本灵感建议', buildOptionAssistPrompt(guideChar, guideUser, 0, 4, [], '', '', '', '去看海'), { turn: 1 }).content).scenario).toContain('去看海');
    expect(extractJson(askDemo('攻略本结局结算', buildEndCardPrompt(guideChar, guideUser, 0, 0, [])).content).highlights).toHaveLength(1);
});

it('攻略本：全是成年人设定，用户写的中学设定不照抄；说了不要的世界不会挑中', () => {
    const preset = readFileSync('apps/GuidebookApp.tsx', 'utf8').match(/label: '校园日常'.*?value: '(.*?)'/)![1];
    const minors = /放学|午休|中学|高中|初中|晚自习|班主任|同桌|教室|校服|未成年|小时候/;
    for (const hint of [preset, '都市', '异世界', '高中生的恋爱', '']) for (const turn of [0, 1, 2]) {
        const opening = extractJson(askDemo('攻略本开篇', buildOpeningPrompt(guideChar, guideUser, 0, hint, 'manual'), { turn }).content);
        const world = opening.segments.filter((x: any) => x.speaker === 'gm').map((x: any) => x.text).join('\n');
        expect(world).not.toMatch(minors);
        expect(world).toMatch(/下班|好些年|毕业已经三年/);
        for (let n = 1; n <= 10; n++) {
            const data = askDemo('攻略本剧情推进', buildRoundPrompt(guideChar, guideUser, 0, n, 10, [1, 2, 3].map(i => ({ text: `选项${i}`, affinity: i })), [], '', '', world, '回到高中', '放学后的教室'), { turn }).content;
            expect(data).not.toMatch(minors);
        }
        expect(askDemo('攻略本灵感建议', buildOptionAssistPrompt(guideChar, guideUser, 0, 1, [], '', '', world, '回到高中'), { turn }).content).not.toMatch(minors);
    }
    for (const turn of [0, 1, 2]) {
        const world = askDemo('攻略本开篇', buildOpeningPrompt(guideChar, guideUser, 0, '不要校园，别去书店', 'manual'), { turn }).content;
        if (turn === 0) expect(world).toContain('待定');
        expect(askDemo('攻略本开篇', buildOpeningPrompt(guideChar, guideUser, 0, '不要校园', 'manual'), { turn: turn % 2 }).content).not.toContain('明早八点之前');
    }
});

// ─── TRPG ───

it('跑团世界观：十种风格各有一个世界，带上用户的灵感', () => {
    const styles = readFileSync('apps/GameApp.tsx', 'utf8').match(/const WORLD_STYLES = \[(.*?)\]/)![1].match(/[^', ]+/g)!;
    expect(styles).toHaveLength(10);
    const titles = styles.map((style, turn) => {
        const { content } = askDemo('跑团世界观生成', `**风格基调**: ${style}\n**玩家的灵感/想法（请务必围绕它发挥）**: 会飞的鲸鱼\n\n请严格按下面的纯文本格式输出`, { turn: turn + 1 });
        const [, title, body] = content.match(/^标题：(.+)\n===\n（演示内容）([\s\S]+)$/)!;
        expect(body).toContain('会飞的鲸鱼');
        expect(body.length).toBeGreaterThan(200);
        return title;
    });
    expect(new Set(titles).size).toBe(10);
    // 「不要什么」写成约定，不写成已经发生的传闻
    const refused = askDemo('跑团世界观生成', '**风格基调**: 武侠江湖\n**玩家的灵感/想法（请务必围绕它发挥）**: 不要出现怪物\n\n请严格按下面的纯文本格式输出').content;
    expect(refused).toContain('开团前的约定：不要出现怪物');
    expect(refused).not.toContain('传闻也流到');
    // parseWorldGen 没有导出，核对它认的写法没有变：「标题：」一行，加一行等号
    expectInSource('apps/GameApp.tsx', '**风格基调**: ${worldStyle}\n', '**玩家的灵感/想法（请务必围绕它发挥）**: ${worldIdea.trim()}', '\n\n请严格按下面的纯文本格式输出',
        '/^\\s*(?:标题|title)\\s*[:：]\\s*(.+)$/im', '/^\\s*[=\\-—]{2,}\\s*$/m');
});

const archive = (ids: string[]) => ids.map(id => `<<< 角色档案: 角色${id} (ID: ${id}) >>>\n以前聊过走到第三级台阶、终于重新动了起来、会说梦话的猫。`).join('\n');
const turnPrompt = (ids: string[], log: string, { recap = '', place = '未定', warning = '', world = '大家要去找一样东西。' } = {}) =>
    `### TRPG 跑团模式: 旧塔\n**当前剧本**: ${world}\n**当前场景**: ${place}\n\n${warning}\n\n### 冒险小队 (The Party)\n1. **小明** (玩家/User)\n\n### 角色档案\n${archive(ids)}\n\n${recap}### 冒险记录 (Recent Log)\n${log}\n\n### GM 指令 (Game Master Instructions)`;
const turnAsk = (ids: string[], log: string, { turn = 0, ...rest } = {} as { turn?: number; recap?: string; place?: string; warning?: string; world?: string }) => extractJson(askDemo('跑团回合推进', turnPrompt(ids, log, rest), { turn }).content);

it('跑团开局：队友编号照抄、人再多也各说各的，附三个选项', () => {
    for (const n of [1, 3, 6]) {
        const ids = Array.from({ length: n }, (_, i) => `char-${i}`);
        const res = extractJson(askDemo('跑团开局', `**剧本标题**: 旧塔\n**世界观设定**: （演示内容）山里有座塔。很高。\n**玩家**: 小明\n${archive(ids)}`).content);
        expect(res.gm_narrative).toMatch(/^（演示内容）山里有座塔。/);
        expect(res.characters.map((c: any) => c.charId)).toEqual(ids);
        expect(new Set(res.characters.map((c: any) => c.dialogue)).size).toBe(n);
        expect(res.suggested_actions.map((a: any) => a.type)).toEqual(['neutral', 'chaotic', 'evil']);
        expect(res.startLocation).not.toBe('');
    }
    expectInSource('apps/GameApp.tsx', '**剧本标题**: ${newTitle}\n**世界观设定**: ${newWorld}\n**玩家**: ', '<<< 角色档案: ${p.name} (ID: ${p.id}) >>>');
});

it('跑团推进：一幕接一幕演完再进日常片段，档案里的旧经历不会让剧情跳过去', () => {
    let log = '[GM]: 序章';
    const places: string[] = [];
    const told: string[] = [];
    for (let turn = 0; turn < 11; turn++) {
        log += '\n[小明] 〔D20=16/成功(Success)〕: 往前走';
        const res = turnAsk(['a', 'b'], log, { turn });
        expect(res.gm_narrative).toContain('*小明决定：往前走*');
        expect(res.characters.map((c: any) => c.charId)).toEqual(['a', 'b']);
        expect(res.suggested_actions).toHaveLength(3);
        expect(res.hpChange).toBe(0);
        expect(res.goldChange).toBeGreaterThan(0);
        places.push(res.newLocation);
        told.push(res.gm_narrative);
        log += `\n[GM]: ${res.gm_narrative}`;
    }
    expect(new Set(told).size).toBe(11);
    expect(places[0]).toBe('没有门牌的旧楼 · 台阶');
    expect(places[7]).toBe('路尽头的落脚处 · 路口');
    expect(places.slice(8).some(p => /旧楼|长路/.test(p))).toBe(false);
    expect(turnAsk(['a'], '[GM]: 序章\n[小明]: 走', { place: '没有门牌的旧楼 · 顶层' }).newLocation).toBe('没有门牌的旧楼 · 台阶'); // 重投：记录退回去了，地点还没退
    expectInSource('apps/GameApp.tsx', '**当前场景**: ${displayGameLocation(game.status.location) || \'未定\'}\n', '### 前情提要 (Story So Far)\\n', '### 冒险记录 (Recent Log)\n${activeLogText}\n${rollInstruction}\n### GM 指令', '〔D20=${l.diceRoll.result}/', '1. **${userProfile.name}** (玩家/User)');
});

it('跑团推进：队友多、旧记录提早折叠时，总结只写演过的，下一轮接着往下演', () => {
    for (const n of [1, 2, 3, 5]) {
        const ids = Array.from({ length: n }, (_, i) => `c${i}`);
        // 与 GameApp 同一套规则：未归档满 20 条就折叠，留最近 4 条
        let logs: Array<{ role: string; who: string; content: string }> = [{ role: 'gm', who: 'GM', content: '### 序章 · 旧塔\n\n潮水退得很远。' }];
        let recaps = '';
        let place = '';
        const places: string[] = [];
        const serialize = (list: typeof logs) => list.map(l => `[${l.who}]: ${l.content}`).join('\n');
        for (let turn = 0; turn < 8; turn++) {
            logs.push({ role: 'player', who: '小明', content: '往前走' });
            const res = turnAsk(ids, serialize(logs), { turn, place, recap: recaps && `### 前情提要 (Story So Far)\n${recaps}\n\n` });
            logs.push({ role: 'gm', who: 'GM', content: res.gm_narrative }, ...res.characters.map((c: any) => ({ role: 'character', who: `角色${c.charId}`, content: `*${c.action}* \n"${c.dialogue}"` })));
            place = res.newLocation;
            places.push(place);
            if (logs.length < 20) continue;
            const recap = askDemo('跑团前情总结', recapPrompt(serialize(logs.slice(0, -4)))).content;
            if (turn < 4) expect(recap).not.toMatch(/重新动了起来|褪色的旧图/);
            recaps += `${recaps ? '\n\n' : ''}【第1段】${recap}`;
            logs = logs.slice(-4);
        }
        expect(places, `${n} 位队友`).toEqual(['没有门牌的旧楼 · 台阶', '没有门牌的旧楼 · 值班房', '没有门牌的旧楼 · 顶层', '没有门牌的旧楼 · 顶层', '没有门牌的旧楼 · 顶层', '没有路标的长路 · 入口', '没有路标的长路 · 深处', '路尽头的落脚处 · 路口']);
    }
    // 前情只剩中性记录时看当前地点
    expect(turnAsk(['a'], '[小明]: 走', { recap: '### 前情提要 (Story So Far)\n【第1段】不作概括\n\n', place: '没有路标的长路 · 入口' }).newLocation).toBe('没有路标的长路 · 深处');
});

it('跑团：十种风格的开局和主线都用自己世界里的词，不出现别的世界的东西', () => {
    const styles = readFileSync('apps/GameApp.tsx', 'utf8').match(/const WORLD_STYLES = \[(.*?)\]/)![1].match(/[^', ]+/g)!;
    // 各世界独有的词：开局旁白和世界观正文里都该有自己的，别的世界不该有
    const own: Record<string, RegExp> = {
        高奇幻: /艾兰谷|星灯/, 赛博朋克: /雨城|霓虹|收音机|零点/, 克苏鲁恐怖: /疗养院|海雾|滩涂|渔村/, 武侠江湖: /长灯渡|江面|门派|船夫/, 末世废土: /铁轨|温室|绿洲|水泵/,
        校园日常: /青藤中学|晚自习|值日/, 悬疑推理: /归云居|登记簿|座钟/, 蒸汽朋克: /弗洛里|发条|浮空城|飞艇/, 西部拓荒: /无风镇|风车|荒原/, 宫廷权谋: /听雪阁|宫门|起居注|御花园/,
    };
    expect(Object.keys(own).sort()).toEqual([...styles].sort());
    for (const style of styles) {
        const [, title, world] = askDemo('跑团世界观生成', `**风格基调**: ${style}\n\n请严格按下面的纯文本格式输出`).content.match(/^标题：(.+)\n===\n([\s\S]+)$/)!;
        const opening = extractJson(askDemo('跑团开局', `**剧本标题**: ${title}\n**世界观设定**: ${world}\n**玩家**: 小明\n${archive(['a', 'b', 'c'])}`).content);
        expect(opening.gm_narrative).toContain(`《${title}》`);
        const scene = opening.gm_narrative.split('》的故事')[1];
        expect(scene.match(new RegExp(own[style].source, 'g'))?.length, style).toBeGreaterThanOrEqual(2);
        let log = `[GM]: ${opening.gm_narrative}`;
        const all = [JSON.stringify(opening)];
        for (let turn = 0; turn < 11; turn++) {
            log += '\n[小明] 〔D20=10/勉强(Partial)〕: 往前走';
            const res = turnAsk(['a', 'b', 'c'], log, { turn, world });
            all.push(JSON.stringify(res));
            log += `\n[GM]: ${res.gm_narrative}`;
        }
        all.push(JSON.stringify(turnAsk(['a'], '[小明]: 走', { world, warning: '[GAME OVER TRIGGER]' })));
        const text = all.join('');
        expect(text, style).not.toMatch(/\{\w+\}(?!,|\])|undefined/);
        for (const [other, words] of Object.entries(own)) if (other !== style) expect(text, `${style} 里出现了${other}`).not.toMatch(words);
        // 主线八幕里至少一半能看到这个世界自己的词
        expect(all.slice(1, 9).filter(act => own[style].test(act)).length, style).toBeGreaterThanOrEqual(4);
    }
    // 旧版的海边灯塔不再硬套
    expect(readFileSync('worker/fake-llm/src/demo/study.ts', 'utf8')).not.toMatch(/海边的灯塔|旧灯塔|潮水两个时辰/);
    expectInSource('apps/GameApp.tsx', '**当前剧本**: ${game.worldSetting}\n**当前场景**: ');
});

it('跑团：用户自己写的世界，从正文里取地名和名字', () => {
    const world = '云层上面有座白鲸港，飞船在那里排队加水。人们都在找「第九号罗盘」。';
    const opening = extractJson(askDemo('跑团开局', `**剧本标题**: 云海\n**世界观设定**: ${world}\n**玩家**: 小明\n${archive(['a'])}`).content);
    for (const part of ['《云海》', '云层上面有座白鲸港', '从白鲸港一路走来', '「第九号罗盘」']) expect(opening.gm_narrative).toContain(part);
    expect(opening.startLocation).toBe('白鲸港边上的旧楼 · 门口');
    expect(turnAsk(['a'], '[小明]: 推门', { world }).newLocation).toBe('白鲸港边上的旧楼 · 台阶');
    // 地名里带反斜杠也拼得出合法的 JSON
    expect(turnAsk(['a'], '[小明]: 推门', { world: '有座a\\b港，很远。' }).newLocation).toContain('台阶');
});

it('跑团：连着几回合都是同一种成败时，旁白的尾句不重复', () => {
    for (const roll of [10, 20, 1]) {
        let log = '[GM]: 序章';
        const extras: string[] = [];
        for (let turn = 0; turn < 8; turn++) {
            log += `\n[小明] 〔D20=${roll}/判定〕: 走`;
            const { gm_narrative } = turnAsk(['a'], log, { turn });
            const result = gm_narrative.split('\n\n').pop()!;
            extras.push(roll === 10 ? result.split('。').slice(-2)[0] : result.split('** ')[0]);
            log += `\n[GM]: ${gm_narrative}`;
        }
        for (let i = 1; i < extras.length; i++) expect(extras[i]).not.toBe(extras[i - 1]);
        expect(new Set(extras).size).toBeGreaterThanOrEqual(3);
    }
});

it('跑团推进：骰点决定成败，重投换人说话，归零时收在结局', () => {
    const [crit, win, partial, lose, fumble] = [20, 15, 8, 7, 1].map(n => turnAsk(['a'], `[小明] 〔D20=${n}/判定〕: 推门`));
    expect(crit.goldChange).toBeGreaterThan(win.goldChange);
    expect(win.hpChange).toBe(0);
    expect(partial.hpChange).toBeLessThan(0);
    expect(lose.hpChange).toBeLessThan(partial.hpChange);
    expect(fumble.hpChange).toBeLessThan(lose.hpChange);
    expect(new Set([crit, win, partial, lose, fumble].map(r => r.gm_narrative)).size).toBe(5);
    // 关了骰子（记录里没有点数）按成功推进
    const plain = turnAsk(['a'], '[小明]: 推门');
    expect(plain.hpChange).toBe(0);
    expect(turnAsk(['a'], '[小明]: 推门', { turn: 1 }).characters[0].dialogue).not.toBe(plain.characters[0].dialogue);
    const over = turnAsk(['a'], '[小明]: 推门', { warning: '[GAME OVER TRIGGER] 玩家的生命值或理智值已归零。' });
    expect(over.gm_narrative).toContain('这一次的冒险，到这里为止');
    expect(over.hpChange).toBeGreaterThan(0);
    expectInSource('apps/GameApp.tsx', '[GAME OVER TRIGGER]');
});

// ─── 笔友会 ───

const book = { title: '渡口', worldSetting: '架空', protagonists: [{ name: '沈舟', role: '主角', description: '话少' }, { name: '阿棠', role: '同伴', description: '爱笑' }] } as any;
type NovelOptions = { write?: boolean; comment?: boolean; analyze?: boolean };
const novelPrompt = (options: NovelOptions, { userText = '', context = '', description = '' } = {}) =>
    buildPrompt({ id: 'c1', name: '阿一', description, memories: [] } as any, { name: '小明' } as any, book, userText, context, { write: false, comment: false, analyze: false, ...options }, [], []);
const novelAsk = (options: NovelOptions, { turn = 0, ...rest } = {} as { turn?: number; userText?: string; context?: string; description?: string }) => JSON.parse(askDemo('小说共写生成', novelPrompt(options, rest), { turn }).content);

it('小说共写：只回勾选的几块，正文 400～800 字、用书里的主角、不重复', () => {
    const texts: string[] = [];
    for (let turn = 0; turn < 4; turn++) {
        const res = novelAsk({ write: true, comment: true, analyze: true }, { userText: '沈舟推开门。', turn, context: texts.join('\n') });
        expect(Object.keys(res)).toEqual(['analysis', 'writer', 'comment', 'meta']);
        expect(res.analysis.critique).toContain('「沈舟推开门」');
        expect(res.writer.content).toContain('沈舟');
        expect(res.writer.content).toContain('阿棠');
        expect(res.writer.content).not.toMatch(/仿佛|似乎|好像|\{[ab]\}/);
        expect(res.writer.content.length).toBeGreaterThanOrEqual(400);
        expect(res.writer.content.length).toBeLessThanOrEqual(810);
        texts.push(res.writer.content);
    }
    expect(new Set(texts).size).toBe(4);
    expect(Object.keys(novelAsk({ write: true }))).toEqual(['writer', 'meta']);
    expect(novelAsk({ analyze: true }).analysis.critique).toContain('上一段的结尾');
    expect(novelAsk({ comment: true }, { description: '一只猫' }).comment.content).toMatch(/喵。$/);
});

it('章节总结：示例段落给梗概并认回主角名，用户自己写的摘原句，两种混在一起都在', () => {
    const ask = (chapter: string) => askDemo('小说章节总结', chapterPrompt(chapter)).content;
    for (let turn = 0; turn < 4; turn++) {
        const summary = ask(novelAsk({ write: true }, { turn }).writer.content);
        expect(summary).toMatch(/^（演示内容）《渡口》本章归档/);
        expect(summary).toContain('沈舟');
        expect(summary).toContain('阿棠');
        expect(summary).not.toMatch(/主角|同伴|\{[ab]\}|正文写到|自行补充/);
        expect(summary.match(/^【/gm)).toHaveLength(5);
    }
    const own = ask('清晨的码头没有人说话。\n\n沈舟数着手里的铜板往前走去。\n\n船终于靠岸了，她没有下船。');
    expect(own).toContain('1. 正文写到「清晨的码头没有人说话」\n2. 正文写到「沈舟数着手里的铜板往前走去」\n3. 正文写到「船终于靠岸了，她没有下船」');
    expect(own).toContain('这一项请自行补充');
    expect(own).not.toMatch(/试探|决裂|和解/);
    const mixed = ask(`老船长丢了帽子。\n\n${novelAsk({ write: true }).writer.content}\n\n帽子漂到了对岸。`);
    expect(mixed.indexOf('老船长丢了帽子')).toBeLessThan(mixed.indexOf('修伞的摊子前遇到'));
    expect(mixed.indexOf('修伞的摊子前遇到')).toBeLessThan(mixed.indexOf('2. ') + 200);
    expect(mixed).toContain('3. 正文写到「帽子漂到了对岸」');
    expect(ask('短。')).toContain('1. 正文写到「短」');
    expectInSource('components/novel/NovelWriter.tsx', '\n小说：《${activeBook.title}》\n', '### 当前章节正文\n${chapterText.substring(0, 200000)}\n\n### 总结要求', 'JSON.parse(content)');
});

// ─── 写歌 ───

const song = (over: any = {}) => ({ id: 's', title: '橘子汽水', genre: 'folk', mood: 'nostalgic', lines: [], comments: [], lyricTemplate: 'free', ...over }) as any;
const singer = { id: 'c1', name: '阿一', description: '', systemPrompt: '话少' } as any;
const songAsk = (type: string, words: string, section: string, turn: number, sheet = song()) => extractJson(askDemo('写歌创作讨论', [
    { role: 'system', content: SongPrompts.buildMentorSystemPrompt(singer, guideUser, sheet, []) },
    { role: 'user', content: `${SongPrompts.buildUserMessage(sheet, words, section)}\n\n【请求类型】: ${type} — 请用 ${type} 格式回复` },
], { turn }).content);

it('写歌讨论：灵感、讨论、点评各用各的格式，三套轮换', () => {
    for (const [type, keys] of [
        ['inspiration', ['reaction', 'example_lines', 'explanation', 'challenge']],
        ['discussion', ['reaction', 'content', 'question']],
        ['feedback', ['reaction', 'feedback', 'teaching', 'suggestion', 'encouragement']],
    ] as const) {
        const replies = [0, 1, 2].map(turn => songAsk(type, '晚风吹过天台', 'verse', turn));
        expect(new Set(replies.map(r => r.reaction)).size).toBe(3);
        for (const r of replies) {
            expect(r.type).toBe(type);
            for (const key of keys) expect(r[key]?.length, `${type}.${key}`).toBeGreaterThan(0);
            if (type !== 'inspiration') expect(JSON.stringify(r)).toContain('晚风吹过天台');
        }
    }
    const lines: string[] = songAsk('inspiration', '求灵感', 'chorus', 0).example_lines;
    expect(lines).toHaveLength(4);
    const filled = song({ lines: lines.map((content, i) => ({ id: `${i}`, authorId: 'c1', content, section: 'chorus' })) });
    for (const line of songAsk('inspiration', '求灵感', 'chorus', 0, filled).example_lines) expect(lines).not.toContain(line);
    expectInSource('apps/SongwritingApp.tsx', '【请求类型】: inspiration', '【请求类型】: discussion', '【请求类型】: feedback');
});

it('合作填词：每个模板从头填到尾，一句一句不重复，字数在建议范围内', () => {
    for (const template of LYRIC_TEMPLATES.filter(t => t.structure.length)) {
        const slots = template.structure.flatMap(s => Array.from({ length: s.lines }, () => s));
        const lines: any[] = [];
        slots.forEach((slot, i) => {
            const ask = `请为歌词本的第 ${i + 1} 句写一句歌词。\n位置：${SECTION_LABELS[slot.section].label}，建议字数：${slot.chars} 字。`;
            const sheet = song({ lyricTemplate: template.id, lines: [...lines] });
            const line = extractGeneratedLyricLine(askDemo('歌词合作填词', SongPrompts.buildUserMessage(sheet, ask, slot.section), { turn: i }).content)!;
            expect(line).toBeTruthy();
            expect(lines.map(l => l.content)).not.toContain(line);
            const [min, max] = slot.chars.split('-').map(Number);
            expect(line.length, `${template.id} 第 ${i + 1} 句：${line}`).toBeGreaterThanOrEqual(min);
            expect(line.length, `${template.id} 第 ${i + 1} 句：${line}`).toBeLessThanOrEqual(max);
            lines.push({ id: String(i), authorId: 'c1', content: line, section: slot.section, slotIndex: i });
        });
    }
    // 没有合适字数、段落叫法没见过时也有一句
    expect(extractGeneratedLyricLine(askDemo('歌词合作填词', '【本轮唯一任务】\n位置：呐喊，建议字数：3 字。').content)).toBeTruthy();
    expect(extractGeneratedLyricLine(askDemo('歌词合作填词', '【本轮唯一任务】\n位置：副歌，建议字数：不限 字。').content)).toBe('慢一点也没关系');
    expectInSource('apps/SongwritingApp.tsx', '位置：${SECTION_LABELS[slot.section]?.label || slot.section}，建议字数：${slot.chars} 字。');
});

it('完稿乐评：引用歌词本里真有的句子，还有空句时会提到', () => {
    const lines = [{ id: '1', authorId: 'user', content: '橘子滚下楼梯', section: 'verse', slotIndex: 0 }];
    const ask = (sheet: any, turn = 0) => askDemo('全曲完稿乐评', SongPrompts.buildCompletionPrompt(singer, guideUser, sheet), { turn }).content;
    const all = [0, 1, 2].map(turn => ask(song({ lines }), turn));
    expect(new Set(all).size).toBe(3);
    for (const text of all) for (const part of ['「橘子滚下楼梯」', '小明', '《橘子汽水》']) expect(text).toContain(part);
    expect(ask(song({ lines, lyricTemplate: 'short-hook' }))).toContain('还有 11 句空着');
});

it('编曲标签：真实入口拿到八到十五个，保留用户写明的要求，中英文各一份', async () => {
    installDemoTransport();
    const ask = (language: 'zh' | 'en', hint: string, over = {}) => generatePromptViaLLM(hint, song(over), DEMO_API, singer, undefined, language);
    for (const { id: genre } of SONG_GENRES) for (const { id: mood } of SONG_MOODS) for (const language of ['zh', 'en'] as const) {
        const tags = await ask(language, '', { genre, mood });
        expectClean(tags);
        expect(tags.split(', ').length).toBeGreaterThanOrEqual(8);
        expect(tags.split(', ').length).toBeLessThanOrEqual(15);
        if (language === 'en') expect(tags).not.toMatch(/[\u4e00-\u9fff]/);
    }
    const hint = '慵懒爵士女声, 钢琴和萨克斯, 60bpm, 雨夜的感觉';
    const asked = await ask('zh', hint, { genre: 'rock', key: 'D 大调' });
    for (const tag of ['慵懒爵士女声', '钢琴', '萨克斯', '雨夜', '60bpm', 'D 大调']) expect(asked.split(', ')).toContain(tag);
    expect(asked).not.toMatch(/男声|摇滚|小调/);
    const translated = (await ask('en', hint)).split(', ');
    for (const tag of ['female vocal', 'jazz', 'piano', 'saxophone', '60 bpm']) expect(translated).toContain(tag);
    expect(translated).not.toContain('warm male vocal');
    expect(await ask('zh', '', { bpm: 101 })).toContain('101bpm');
});

it('编曲标签：说了不要的一样都不出现，标签仍然够数', async () => {
    installDemoTransport();
    const ask = (language: 'zh' | 'en', hint: string, over = {}) => generatePromptViaLLM(hint, song(over), DEMO_API, singer, undefined, language);
    for (const { id: genre } of SONG_GENRES) for (const [hint, zh, en] of [
        ['不要鼓', /鼓|踩镲|拍手/, /drum|kick|hat|cajon|clap|four on/],
        ['温柔一点，不要鼓和贝斯，吉他也不要', /鼓|贝斯|低音|吉他/, /drum|bass|guitar/],
        ['不要女声', /女声/, /female/], ['不要男声', /男声/, /(?:^| )male/],
        ['不要人声', /声$|唱|讲述/, /vocal|breath|whisper/],
        ['不要摇滚，想要钢琴', /摇滚/, /rock/], ['别用电子音色', /电子|合成|琶音/, /synth|arpeggio|electronic/],
    ] as const) {
        for (const [language, banned] of [['zh', zh], ['en', en]] as const) {
            const tags = (await ask(language, hint, { genre })).split(', ');
            for (const tag of tags) expect(tag, `${genre} ${hint}`).not.toMatch(banned);
            for (const tag of tags) expect(tag).not.toMatch(/不要|别/);
            expect(tags.length, tags.join()).toBeGreaterThanOrEqual(8);
        }
    }
    expect(await ask('zh', '特别温柔的女声')).toContain('女声');
    expect(await ask('zh', '不要摇滚，想要钢琴')).toContain('钢琴');
});

it('填词：备好的句子全用过以后继续轮换，不停在第一句', () => {
    const seen: string[] = [];
    for (let i = 0; i < 80; i++) {
        const line = extractGeneratedLyricLine(askDemo('歌词合作填词', `${seen.join('\n')}\n位置：主歌，建议字数：不限 字。`, { turn: i }).content)!;
        seen.push(line);
    }
    expect(new Set(seen.slice(-10)).size).toBeGreaterThan(5);
});
