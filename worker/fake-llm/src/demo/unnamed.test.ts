// 没填昵称的用户，应用在提示词里叫他「用户」（旧资料是「User」）。台词照抄会变成「用户，情人节快乐」。
import { describe, expect, it } from 'vitest';
import { askDemo } from '../../../../test/helpers/demoKit';
import { DatePrompts } from '../../../../utils/datePrompts';
import { buildEndCardPrompt, buildOpeningPrompt, buildRoundPrompt } from '../../../../utils/guidebookPrompts';

describe.each(['用户', 'User'])('昵称是默认的「%s」', name => {
    const user = { name } as any;
    const char = (extra: object = {}) => ({ id: 'demo-unnamed', name: '阿一', systemPrompt: '话少', memories: [], ...extra }) as any;
    /** 每种问法各看几轮，台词里都不能出现默认名字。 */
    const quiet = (purpose: string, request: Parameters<typeof askDemo>[1], turns = 4) => {
        for (let turn = 0; turn < turns; turn++) expect(askDemo(purpose, request, { turn }).content, `${purpose} 第 ${turn} 次`).not.toMatch(/用户|User/);
    };

    it('见面：开场和接话', async () => {
        for (const dateVoice of [{}, { dateUserPerson: 'name' }, { datePov: 'third' }]) for (const openingMode of ['approach', 'invite'] as const) {
            quiet('见面开场', (await DatePrompts.buildPeekPayload({ char: char(dateVoice), userProfile: user, allMsgs: [], emojis: [], openingMode })).messages);
        }
        for (const text of ['今天有点累', '走吧，去逛逛', '你在做什么？']) {
            const rows = [{ id: 1, charId: 'demo-unnamed', role: 'user', type: 'text', content: text, timestamp: Date.now(), metadata: { source: 'date' } }] as any[];
            quiet('见面对话', (await DatePrompts.buildSessionPayload({ char: char(), userProfile: user, allMsgs: rows, emojis: [], userText: text, variant: 'send' })).messages);
        }
        // 设置成用名字称呼对方时，提示词里写的是默认名字
        quiet('见面开场', [{ role: 'system', content: `你是阿一\n提及对方时使用名字「${name}」` }, { role: 'user', content: '开场' }]);
        quiet('见面对话', [{ role: 'system', content: `称呼你自己为「阿一」，称呼对方为「${name}」` }, { role: 'user', content: '今天有点累' }]);
    });

    it('电话', () => {
        for (const said of ['在忙吗', '今天有点累', '我先挂了']) quiet('语音通话', [{ role: 'system', content: `你正在和${name}打电话` }, { role: 'user', content: `[2026/12/23 10:00:00] [通话] ${said}` }]);
    });

    it('日记回信、讲课、批改、写歌点评', () => {
        quiet('交换日记回信', [{ role: 'system', content: `互动对象: ${name}\n### 任务\n"paperStyle": "one of: plain, grid"` }, { role: 'user', content: 'Users Diary:\n今天下雨了，在家看书。' }]);
        quiet('生成章节讲义', `You are 阿一, acting as a private tutor for ${name}.\n### [Current Lesson Configuration]\nTopic: "光"\n### [Source Material]\n光沿直线传播。\n\n### [Task: Lecture Generation]`);
        quiet('测验批改评语', `You just gave ${name} a quiz on "光".\n### Quiz Results:\n1. [错误] 甲\n   用户答案: 圆\n   正确答案: 乙\n\n### Your Review`);
        quiet('全曲完稿乐评', `歌名：《雨》\n请你用阿一的口吻对${name}说3-4句话`);
    });

    it('攻略本', () => {
        const options = [{ text: '跳舞', affinity: 3 }, { text: '唱歌', affinity: 1 }, { text: '看书', affinity: -2 }];
        quiet('攻略本开篇', buildOpeningPrompt(char(), user, 0, '', 'manual'));
        quiet('攻略本剧情推进', buildRoundPrompt(char(), user, 0, 2, 5, options as any, [], ''));
        quiet('攻略本结局结算', buildEndCardPrompt(char(), user, 0, 12, [], '' as any));
    });

    it('节日活动', () => {
        quiet('情人节剧情生成', `你现在有机会对${name}说一段特别的话\n当前可用的表情：normal, happy, sad`);
        quiet('七夕重逢立约', `这一刻才第一次得到确认：果然是 ${name}。`);
    });
});
